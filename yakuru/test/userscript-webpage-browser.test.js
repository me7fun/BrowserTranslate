'use strict';
// 網頁文字翻譯（第三階段第 5 批）的瀏覽器段煙霧測試：在 vm 裡給假的 DOM／GM／計時器／觀察器，
// 從 bootLoader()（或舊外層＋新內層的 __IMT_LOADER__）進入，驗閒置零請求、觸發、送出內容、插入與還原、
// 晚到的回應、連續翻譯、自動翻譯、每頁用量上限、設定快照與載入器查更新的時機。真瀏覽器的版面由主對話驗。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');

const SCRIPT = path.join(__dirname, '..', 'userscript', 'translate.user.js');
const SOURCE = fs.readFileSync(SCRIPT, 'utf8');
const BUILTIN = /const VERSION = '([^']+)';/.exec(SOURCE)[1];
const us = require(SCRIPT);

const ORIGIN = 'http://127.0.0.1:9123';
const SECRET = 'ab'.repeat(32);
const SYNC = '/translate/webpage';
const SUBMIT = '/translate/webpage/submit';
const POLL = '/translate/webpage/poll';

// ---------------------------------------------------------------------------
// 假 DOM：節點樹（元素＋文字節點）、屬性、classList、style、事件、shadow root、變動通知
// ---------------------------------------------------------------------------

function makeDom() {
  let hook = () => {};
  const notify = (rec) => hook(rec);
  class Node {
    constructor(type) { this.nodeType = type; this.parentNode = null; this.childNodes = []; }
    get nextSibling() {
      const p = this.parentNode;
      if (!p) return null;
      return p.childNodes[p.childNodes.indexOf(this) + 1] || null;
    }
    get isConnected() {
      let n = this;
      while (n) {
        if (n.isRoot) return true;
        n = n.parentNode || n.host || null;
      }
      return false;
    }
    remove() { if (this.parentNode) this.parentNode.removeChild(this); }
    // 0.15.29：節點所屬的文件。框架文件建的節點（frameDoc.createElement／h）記在 _doc，離開文件後也不變（和真瀏覽器一樣）；
    // 其餘往上找到框架文件就是它，找不到＝主文件
    get ownerDocument() {
      for (let n = this; n; n = n.parentNode || n.host || null) {
        if (n._doc) return n._doc;
        if (n.nodeType === 9) return n;
      }
      return document;
    }
    // 0.15.2：放進哪個 <slot>（宿主有 open shadow root、裡面有對得上 name 的 slot；closed 的和真瀏覽器一樣回 null）
    get assignedSlot() {
      const p = this.parentNode;
      if (!p || !p.shadowRoot) return null;
      const name = this.nodeType === 1 ? (this.getAttribute('slot') || '') : '';
      return [...p.shadowRoot.descendants()].find((e) => e.tagName === 'SLOT' && (e.getAttribute('name') || '') === name) || null;
    }
  }
  class Text extends Node {
    constructor(v) { super(3); this._v = String(v); }
    get nodeValue() { return this._v; }
    set nodeValue(v) { this._v = String(v); notify({ type: 'characterData', target: this, addedNodes: [], removedNodes: [] }); }
    get data() { return this._v; }
    get textContent() { return this._v; }
  }
  // 0.15.0：class／style／屬性變動和真瀏覽器一樣發 attributes 通知（含腳本自己的寫入）
  const attrRec = (target, attributeName, oldValue) => notify({ type: 'attributes', target, attributeName, oldValue, addedNodes: [], removedNodes: [] });
  class ClassList {
    constructor(owner) { this.set = new Set(); this.owner = owner; }
    add(...c) { const old = this.toString(); for (const x of c) this.set.add(x); if (this.owner && old !== this.toString()) attrRec(this.owner, 'class', old); }
    remove(...c) { const old = this.toString(); for (const x of c) this.set.delete(x); if (this.owner && old !== this.toString()) attrRec(this.owner, 'class', old); }
    contains(c) { return this.set.has(c); }
    toString() { return [...this.set].join(' '); }
  }
  class Style {
    constructor(owner) { this.props = {}; this.prio = {}; this.owner = owner; }
    setProperty(k, v, p) { this.props[k] = String(v); this.prio[k] = p || ''; if (this.owner) attrRec(this.owner, 'style', null); }
    getPropertyValue(k) { return this.props[k] || ''; }
    removeProperty(k) { const had = k in this.props; delete this.props[k]; delete this.prio[k]; if (had && this.owner) attrRec(this.owner, 'style', null); }
  }
  class El extends Node {
    constructor(tag) {
      super(1);
      this.tagName = String(tag).toUpperCase();
      this.attrs = {};
      this.classList = new ClassList(this);
      this.style = new Style(this);
      this.listeners = {};
      this.css = {};          // 假的計算後樣式（display／visibility／fontSize）
      this.rect = { top: 0, bottom: 20, left: 0, right: 100, width: 100, height: 20 };
      this.shadowRoot = null;
      this.host = null;
    }
    get children() { return this.childNodes.filter((n) => n.nodeType === 1); }
    get id() { return this.attrs.id || ''; }
    set id(v) { this.attrs.id = String(v); }
    // 0.15.2：<option>.value＝value 屬性，沒有就是它的文字（去頭尾、壓空白）；<select>.value＝選中選項（selected 屬性，沒有就第一個）的值。
    // 其他元素照舊：指定過才有值
    get value() {
      if ('_value' in this) return this._value;
      if (this.tagName === 'OPTION') {
        const a = this.getAttribute('value');
        return a !== null ? a : this.textContent.replace(/\s+/g, ' ').trim();
      }
      if (this.tagName === 'SELECT') {
        const opts = [...this.descendants()].filter((e) => e.tagName === 'OPTION');
        const sel = opts.find((o) => o.getAttribute('selected') !== null) || opts[0];
        return sel ? sel.value : '';
      }
      return undefined;
    }
    set value(v) { this._value = v; }
    // <slot>.assignedNodes()：宿主自己的子節點裡 slot 名稱對得上的（文字節點進預設 slot）；同名的只有第一個 slot 收得到
    assignedNodes() {
      let root = this;
      while (root.parentNode) root = root.parentNode;
      if (this.tagName !== 'SLOT' || root.nodeType !== 11 || !root.host) return [];
      return root.host.childNodes.filter((c) => c.assignedSlot === this);
    }
    get className() { return this.classList.toString(); }
    set className(v) { const old = this.className; this.classList.set = new Set(String(v).split(/\s+/).filter(Boolean)); attrRec(this, 'class', old); }
    setAttribute(k, v) {
      if (k === 'class') { this.className = v; return; }
      const old = this.getAttribute(k);
      this.attrs[k] = String(v);
      attrRec(this, k, old);
    }
    getAttribute(k) {
      if (k === 'class') return this.classList.set.size ? this.className : null;
      return Object.prototype.hasOwnProperty.call(this.attrs, k) ? this.attrs[k] : null;
    }
    removeAttribute(k) {
      const old = this.getAttribute(k);
      if (k === 'class') this.classList.set.clear(); else delete this.attrs[k];
      if (old !== null) attrRec(this, k, old);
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
        notify({ type: 'childList', target: this, addedNodes: [], removedNodes: [c] });
      }
      return c;
    }
    // 0.15.29：和真瀏覽器一樣只發一筆紀錄（同時有新增與移除）
    replaceChild(c, old) {
      const i = this.childNodes.indexOf(old);
      assert.ok(i !== -1, 'replaceChild：舊節點不在這裡');
      if (c.parentNode) c.parentNode.removeChild(c);
      this.childNodes.splice(this.childNodes.indexOf(old), 1, c);
      old.parentNode = null;
      c.parentNode = this;
      notify({ type: 'childList', target: this, addedNodes: [c], removedNodes: [old] });
      return old;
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
      r.nodeType = 11;   // 0.15.2：和真瀏覽器一樣是 DocumentFragment（parentNode 是 null、host 是宿主）
      r.host = this;
      r.mode = opts.mode;
      this.shadowRoot = opts.mode === 'open' ? r : null;
      this._shadow = r;
      return r;
    }
    addEventListener(type, fn) { (this.listeners[type] = this.listeners[type] || []).push(fn); }
    removeEventListener(type, fn) { this.listeners[type] = (this.listeners[type] || []).filter((f) => f !== fn); }
    fire(type, ev = {}) { for (const fn of [...(this.listeners[type] || [])]) fn({ type, target: this, ...ev }); }
    getBoundingClientRect() { return { ...this.rect }; }
    matches(sel) {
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
  const document = {
    nodeType: 9, documentElement: html, head, body, readyState: 'complete', listeners: {}, fullscreenElement: null, activeElement: body,
    // 0.15.50：分頁標題和真瀏覽器一樣讀寫 <head> 裡的 <title>（沒有＝空字串；寫入時沒有就建一個、換掉它的文字，發 childList 通知）
    get title() { const t = head.childNodes.find((c) => c.tagName === 'TITLE'); return t ? t.textContent : ''; },
    set title(v) {
      let t = head.childNodes.find((c) => c.tagName === 'TITLE');
      if (!t) { t = new El('title'); head.appendChild(t); }
      t.textContent = String(v);
    },
    createElement: (t) => new El(t),
    createTextNode: (v) => new Text(v),
    getElementById: (id) => [...html.descendants()].find((e) => e.id === id) || null,
    querySelector: (s) => html.querySelector(s),
    querySelectorAll: (s) => html.querySelectorAll(s),
    addEventListener(type, fn) { (this.listeners[type] = this.listeners[type] || []).push(fn); },
    removeEventListener(type, fn) { this.listeners[type] = (this.listeners[type] || []).filter((f) => f !== fn); },
    fire(type, ev = {}) { for (const fn of [...(this.listeners[type] || [])]) fn({ type, target: document, ...ev }); },
  };
  html.parentNode = null;
  // 0.15.29 沒有網址的同源框架：另一份文件（nodeType 9；<html> 的 parentNode 是它、節點的 ownerDocument 是它）。
  // 變動通知走同一個 hook（觀察器掛在這份文件上就收得到）。被丟棄之後裡面的節點照樣是 isConnected（和真瀏覽器一樣）。
  // fd.h(…)：在這份文件裡建節點；fd.rewrite()＝document.open()＋write()＋close()：同一個物件，內容清掉重寫（回新的 body）
  function makeFrameDoc() {
    const own = (n) => { n._doc = fd; return n; };
    const fd = {
      nodeType: 9, isRoot: true, parentNode: null, childNodes: [], readyState: 'complete', designMode: 'off', activeElement: null, defaultView: null, made: [],
      get documentElement() { return this.childNodes.find((c) => c.nodeType === 1) || null; },
      get head() { const r = this.documentElement; return (r && r.childNodes.find((c) => c.tagName === 'HEAD')) || null; },
      get body() { const r = this.documentElement; return (r && r.childNodes.find((c) => c.tagName === 'BODY')) || null; },
      createElement: (t) => { const e = own(new El(t)); fd.made.push(e); return e; },
      createTextNode: (v) => own(new Text(v)),
      getElementById(id) { const r = this.documentElement; return (r && [...r.descendants()].find((e) => e.id === id)) || null; },
      querySelectorAll(s) { const r = this.documentElement; return r ? r.querySelectorAll(s) : []; },
      querySelector(s) { return this.querySelectorAll(s)[0] || null; },
      h(tag, attrs, ...kids) {
        const el = own(new El(tag));
        for (const [k, v] of Object.entries(attrs || {})) {
          if (k === 'css') Object.assign(el.css, v);
          else if (k === 'rect') Object.assign(el.rect, v);
          else el.setAttribute(k, v);
        }
        for (const k of kids.flat()) el.appendChild(typeof k === 'string' ? own(new Text(k)) : k);
        return el;
      },
      rewrite(...kids) {
        const old = this.childNodes;
        for (const c of old) c.parentNode = null;
        this.childNodes = [];
        if (old.length) notify({ type: 'childList', target: this, addedNodes: [], removedNodes: old });
        const root = this.h('html', {}, this.h('head', {}), this.h('body', {}, ...kids));
        root.parentNode = this;
        this.childNodes.push(root);
        notify({ type: 'childList', target: this, addedNodes: [root], removedNodes: [] });
        return this.body;
      },
    };
    fd.rewrite();
    return fd;
  }
  return { El, Text, html, head, body, document, makeFrameDoc, setHook: (fn) => { hook = fn; } };
}

// h('p', { lang: 'en' }, 'text', h('span', …))：字串變文字節點
function builder(dom) {
  return function h(tag, attrs, ...kids) {
    const el = new dom.El(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (k === 'css') Object.assign(el.css, v);
      else if (k === 'rect') Object.assign(el.rect, v);   // 假的版面位置（getBoundingClientRect）
      // 假的偽元素計算後樣式：{ '::before': 'content 的值' } 或 { '::after': { content, width, height, fontSize, backgroundImage } }
      else if (k === 'pseudo') el.pseudo = v;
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
    env.clock.runTimers(250);   // 合併段落（80ms）與變動通知（250ms）；不跑到逾時、提示氣泡等長計時器
  }
}

// ---------------------------------------------------------------------------
// 假環境：從 bootLoader() 進入（或 host 指定時當覆蓋版由 __IMT_LOADER__ 進入）
// ---------------------------------------------------------------------------

const GM_PARAMS = ['GM_xmlhttpRequest', 'GM_getValue', 'GM_setValue', 'GM_registerMenuCommand', 'GM_info', 'unsafeWindow', '__IMT_LOADER__'];

// tt：模擬 YouTube 首頁的 Trusted Types（plans/imt-lite-loader-csp.md 的量測）——字串的 new Function／eval 丟 EvalError、
// trustedTypes.createPolicy 可用、eval(TrustedScript) 在同一個環境裡當全域程式求值。opts＝true 或
// { policy: 'throw'（政策不准建）, script: 'evalerror'（eval(TrustedScript) 也被擋）}；env.tt.policies 記下建了哪些政策
function installTrustedTypes(ctx, opts, log) {
  const o = opts === true ? {} : opts;
  class TrustedScript {
    constructor(text) { this.text = text; }
    toString() { return this.text; }
  }
  ctx.trustedTypes = {
    createPolicy(name, rules) {
      log.policies.push(name);
      if (o.policy === 'throw') throw new TypeError('policy refused');
      return { createScript: (s) => new TrustedScript(rules.createScript(s)) };
    },
  };
  ctx.eval = (x) => {
    if (!(x instanceof TrustedScript)) throw new EvalError('strings refused');
    log.evals += 1;
    if (o.script === 'evalerror') throw new EvalError('script refused');
    return vm.runInContext(x.text, ctx);
  };
}

function makeEnv({
  href = 'https://example.com/article', gmStore = {}, page, readyState = 'complete', iframe = false, host,
  evalBlocked = false, now, pageFetch, tickets = 'off', autoSettings, source = SOURCE, parent, size, unsafeTop, tt = null,
} = {}) {
  const dom = makeDom();
  dom.document.readyState = readyState;
  const h = builder(dom);
  if (page) page(h, dom);
  const clock = makeClock();
  const logs = [];
  const requests = [];
  const updates = [];
  const ticketReqs = [];
  const menu = [];
  const mos = [];
  const ios = [];
  const reads = {};
  const u = new URL(href);
  const loc = { href, origin: u.origin, protocol: u.protocol, hostname: u.hostname, pathname: u.pathname, search: u.search };
  const win = { fetch: pageFetch, listeners: {}, innerHeight: size ? size.h : 800, innerWidth: size ? size.w : 1200, opened: [], length: 0, closed: false };
  win.top = iframe ? {} : win;
  win.self = win;
  // 0.15.6 框架：parent＝{ env（最上層的假環境）, el（最上層文件裡的 <iframe>；省略＝最上層量不到的框架，例如框架裡的框架）}。
  // 兩邊互相只看得到「跨來源視窗」那幾樣（top／closed／length／postMessage）；postMessage 和真的一樣看 targetOrigin、
  // 事件帶 source 與 origin。msgs 記下所有訊息（方向、內容、指定的來源）
  const msgs = parent ? parent.env.msgs : [];
  if (parent) {
    const topWin = parent.env.win;
    const topOrigin = parent.env.loc.origin;
    const post = (target, targetOrigin, to, ev, dir) => {
      msgs.push({ dir, to, data: JSON.parse(JSON.stringify(ev.data)) });
      if (to !== '*' && to !== targetOrigin) return;
      queueMicrotask(() => target.fire('message', ev));
    };
    // 最上層看到的這個框架；parent.handle＝沿用前一份文件的（框架自己換頁：視窗物件不變、裡面換了一份文件和一份腳本）
    const handle = parent.handle || { top: topWin, closed: false, length: 0 };
    const topHandle = { postMessage: (data, to) => post(topWin, topOrigin, to, { data, source: handle, origin: loc.origin, isTrusted: true }, 'up') };
    handle.postMessage = (data, to) => post(win, loc.origin, to, { data, source: topHandle, origin: topOrigin, isTrusted: true }, 'down');
    // A126：和最上層同源的框架，兩邊另外看得到彼此的 location（最上層也看得到它的視窗大小與文件），和真瀏覽器一樣；跨來源的照舊讀不到
    if (loc.origin === topOrigin) {
      Object.defineProperty(topHandle, 'location', { get: () => parent.env.loc, configurable: true });
      Object.defineProperty(topHandle, 'innerWidth', { get: () => topWin.innerWidth, configurable: true });
      Object.defineProperty(topHandle, 'innerHeight', { get: () => topWin.innerHeight, configurable: true });
      topHandle.document = parent.env.dom.document;
      let handleLoc = null;   // 測試可以直接換掉（例如模擬框架換成 about:blank）
      Object.defineProperty(handle, 'location', { get: () => handleLoc || loc, set: (v) => { handleLoc = v; }, configurable: true });
    }
    win.top = topHandle;
    win.handle = handle;
    if (!parent.handle) {
      topWin[topWin.length] = handle;
      topWin.length += 1;
    }
    if (parent.el) parent.el.contentWindow = handle;
    loc.ancestorOrigins = [topOrigin];
  }
  win.addEventListener = (type, fn) => { (win.listeners[type] = win.listeners[type] || []).push(fn); };
  win.removeEventListener = (type, fn) => { win.listeners[type] = (win.listeners[type] || []).filter((f) => f !== fn); };
  win.open = (...a) => { win.opened.push(a); return null; };
  win.fire = (type, ev = {}) => { for (const fn of [...(win.listeners[type] || [])]) fn({ type, target: win, ...ev }); };
  const isInside = (n, root) => { while (n) { if (n === root) return true; n = n.parentNode; } return false; };
  class MO {
    constructor(cb) { this.cb = cb; this.targets = []; this.pending = []; mos.push(this); }
    observe(target, opts) { this.targets.push({ target: target === dom.document ? dom.html : target, opts }); }
    disconnect() { this.targets = []; this.pending = []; }
    // 0.15.22：和真瀏覽器一樣，還沒送出的紀錄可以先拿走（拿走的不會再進回呼）
    takeRecords() { return this.pending.splice(0); }
  }
  dom.setHook((rec) => {
    for (const o of mos) {
      for (const { target, opts } of o.targets) {
        const inScope = rec.target === target || (opts.subtree && isInside(rec.target, target));
        if (!inScope) continue;
        if (rec.type === 'childList' && !opts.childList) continue;
        if (rec.type === 'characterData' && !opts.characterData) continue;
        if (rec.type === 'attributes' && (!opts.attributes || (opts.attributeFilter && !opts.attributeFilter.includes(rec.attributeName)))) continue;
        o.pending.push(rec);
        queueMicrotask(() => {
          const at = o.pending.indexOf(rec);
          if (at === -1) return;   // 被 takeRecords 拿走了
          o.pending.splice(at, 1);
          if (o.targets.length) o.cb([rec]);
        });
        break;
      }
    }
  });
  class IO {
    constructor(cb, opts) { this.cb = cb; this.opts = opts; this.els = new Set(); ios.push(this); }
    observe(el) { this.els.add(el); }
    unobserve(el) { this.els.delete(el); }
    disconnect() { this.els.clear(); }
  }
  // 模擬捲動：對正在觀察、且 pick(el) 為真的元素回報「進入範圍」；rect 決定在不在可視範圍內
  const ioFire = (pick = () => true) => {
    for (const io of ios) {
      const entries = [...io.els].filter(pick).map((el) => ({ target: el, isIntersecting: true, boundingClientRect: el.getBoundingClientRect() }));
      if (entries.length) io.cb(entries);
    }
  };
  const inheritedColor = (el) => {
    for (let n = el; n && n.css; n = n.parentNode) if (n.css.color) return n.css.color;
    return 'rgb(0, 0, 0)';
  };
  // 換算 em 用的字級（自己被設 data-imt-tr-only＝字級 0 時是 0，和真瀏覽器一樣）。
  // 有轉場（css.transition）且沒有被行內 transition:none 關掉時，字級和上次算樣式時不同＝轉場中，讀到的是起點（上次的值）；
  // 轉場關著時算一次樣式就直接定在新值（之後轉場恢復也不會再播）
  // 字級會繼承：往上找第一個被設 data-imt-tr-only（字級 0）或自己有設字級的
  const emTarget = (el) => {
    for (let n = el; n && n.css; n = n.parentNode) {
      if (n.getAttribute('data-imt-tr-only') !== null) return 0;
      if (n.css.fontSize) return parseFloat(n.css.fontSize);
    }
    return 16;
  };
  const emBase = (el) => {
    const target = emTarget(el);
    const animating = !!el.css.transition && el.css.transition !== 'none' && el.style.props.transition !== 'none';
    if (animating && el._emBase !== undefined && el._emBase !== target) return el._emBase;
    el._emBase = target;
    return target;
  };
  // 內距與最小寬高：用 em 設的依 emBase 換算成 px
  const boxPx = (el, k, dflt, base) => {
    const v = el.css[k];
    if (!v) return dflt;
    if (!/em$/.test(v)) return v;
    return `${parseFloat(v) * base}px`;
  };
  // 計算後字級：自己被設 data-imt-tr-only＝0；自己有設（px，或 em＝父層的倍數）用自己的；沒設就繼承父層（頂層 16px）。
  // 依兄弟位置的樣式（模擬 :last-child）：css.lastChildFontSize＝自己是父元素最後一個子節點時的字級
  const fontPx = (el) => {
    if (el.getAttribute('data-imt-tr-only') !== null) return 0;
    const p = el.parentNode;
    const own = el.css.lastChildFontSize && p && p.childNodes[p.childNodes.length - 1] === el ? el.css.lastChildFontSize : el.css.fontSize;
    const inherited = () => (p && p.css ? fontPx(p) : 16);
    if (!own) return inherited();
    return /em$/.test(own) ? parseFloat(own) * inherited() : parseFloat(own);
  };
  const fontSizeOf = (el) => `${fontPx(el)}px`;
  // 只在 details[open] 底下才套用的寬高（模擬 details[open] svg{width:1em}）
  const inOpenDetails = (el) => { for (let n = el.parentNode; n && n.css; n = n.parentNode) if (n.tagName === 'DETAILS' && n.getAttribute('open') !== null) return true; return false; };
  const sizeKey = (el, k) => (el.css[`open${k[0].toUpperCase()}${k.slice(1)}`] && inOpenDetails(el) ? `open${k[0].toUpperCase()}${k.slice(1)}` : k);
  // 標籤預設的 display（只分到測試用得到的程度：行內標籤 inline、按鈕／輸入框 inline-block、SUMMARY list-item，其餘 block）
  const INLINE_TAGS = new Set(['A', 'SPAN', 'B', 'STRONG', 'EM', 'I', 'U', 'S', 'SMALL', 'CODE', 'ABBR', 'LABEL', 'MARK', 'SUB', 'SUP', 'Q',
    'CITE', 'TIME', 'FONT', 'KBD', 'VAR', 'SAMP', 'BDI', 'BDO', 'BR', 'DATA', 'DFN', 'INS', 'DEL', 'IMG', 'SVG', 'PATH', 'PICTURE', 'CANVAS', 'VIDEO', 'RUBY', 'RT', 'RP']);
  const defaultDisplay = (tag) => {
    if (tag === 'SUMMARY') return 'list-item';
    if (tag === 'BUTTON' || tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return 'inline-block';
    if (tag === 'SLOT') return 'contents';
    if (tag.includes('-')) return 'inline';   // 自訂元素沒有預設樣式
    return INLINE_TAGS.has(tag) ? 'inline' : 'block';
  };
  const pseudoStyle = (el, pseudo) => {
    const raw = el.pseudo && el.pseudo[pseudo];
    const o = typeof raw === 'string' ? { content: raw } : (raw || {});
    const content = o.content || (pseudo === '::marker' ? 'normal' : 'none');
    const fs = o.fontSize ? parseFloat(o.fontSize) : fontPx(el);
    // 百分比和真瀏覽器一樣回實際的 px：依宿主的寬（行內樣式釘住的寬優先；宿主字級 0 時沒有字、縮成只剩左右內距）
    const hostW = () => {
      if (el.style.props.width) return parseFloat(el.style.props.width);
      if (fontPx(el) === 0) return (parseFloat(el.css.paddingLeft) || 0) + (parseFloat(el.css.paddingRight) || 0);
      return el.rect.width;
    };
    const size = (v) => (!v ? 'auto' : (/em$/.test(v) ? `${parseFloat(v) * fs}px` : (/%$/.test(v) ? `${parseFloat(v) / 100 * hostW()}px` : v)));
    return { content, width: size(o.width), height: size(o.height), fontSize: `${fs}px`, backgroundImage: o.backgroundImage || 'none' };
  };
  const ctx = {
    console: { info: (...a) => logs.push(a), log: () => {}, warn: () => {}, error: () => {} },
    performance, URL, Response, TextDecoder, TextEncoder, Promise, Math, JSON,
    setTimeout: clock.setTimeout,
    clearTimeout: clock.clearTimeout,
    requestAnimationFrame: () => 0,
    cancelAnimationFrame: () => {},
    MutationObserver: MO,
    IntersectionObserver: IO,
    ResizeObserver: class { observe() {} disconnect() {} },
    // 第二個參數是偽元素（'::before'／'::after'／'::marker'）時只回 content（沒設＝none；::marker 沒設＝normal，和真瀏覽器一樣）。
    // SUMMARY 預設和真瀏覽器一樣是 list-item、disclosure-closed（三角形看得到）
    // 0.15.0：偽元素可給物件（content／width／height／fontSize／backgroundImage）；字級沒設就繼承元素的（字級 0 也跟著 0），em 寬高依偽元素字級換算
    getComputedStyle: (el, pseudo) => (pseudo ? pseudoStyle(el, pseudo) : el.nodeType !== 1 ? (() => { throw new TypeError('getComputedStyle：不是元素'); })() : ((b) => ({
      // css.displayWhenNext＝[class, display]：下一個兄弟元素有這個 class 時才套用的 display（模擬 h2:has(+ .edit-link)）。
      // 腳本自己的 .yakuru-src-hidden 和真瀏覽器一樣是 display:none；沒設 display 的照標籤預設（行內標籤是 inline、按鈕 inline-block）
      display: el.classList.contains('yakuru-src-hidden') ? 'none' : ((el.css.displayWhenNext && el.nextSibling && el.nextSibling.nodeType === 1 && el.nextSibling.classList.contains(el.css.displayWhenNext[0])
        ? el.css.displayWhenNext[1] : el.css.display) || defaultDisplay(el.tagName)),
      visibility: el.css.visibility || 'visible',
      // 腳本自己的 .yakuru-part-hidden（1px＋clip）也照真的樣式回
      position: el.classList.contains('yakuru-part-hidden') ? 'absolute' : (el.css.position || 'static'),
      overflow: el.classList.contains('yakuru-part-hidden') ? 'hidden' : (el.css.overflow || 'visible'),
      clip: el.classList.contains('yakuru-part-hidden') ? 'rect(0px, 0px, 0px, 0px)' : (el.css.clip || 'auto'),
      clipPath: el.css.clipPath || 'none',
      webkitLineClamp: el.css.webkitLineClamp || 'none',
      maxHeight: boxPx(el, 'maxHeight', 'none', b),
      listStyleType: el.css.listStyleType || (el.tagName === 'SUMMARY' ? 'disclosure-closed' : ''), listStyleImage: el.css.listStyleImage || 'none',
      width: el.classList.contains('yakuru-part-hidden') ? '1px' : boxPx(el, sizeKey(el, 'width'), 'auto', b),
      height: el.classList.contains('yakuru-part-hidden') ? '1px' : boxPx(el, sizeKey(el, 'height'), 'auto', b),
      fontSize: fontSizeOf(el), lineHeight: el.css.lineHeight || '24px',
      // 文字樣式（外掛式譯文要沿用原文的）：沒設回空字串
      // 字色和真瀏覽器一樣會繼承（往上找第一個有設的，都沒有＝黑色）；其餘文字樣式沒設回空字串
      color: inheritedColor(el), fontWeight: el.css.fontWeight || '', textAlign: el.css.textAlign || '',
      letterSpacing: el.css.letterSpacing || '', fontFamily: el.css.fontFamily || '',
      backgroundColor: el.css.backgroundColor || 'rgba(0, 0, 0, 0)', backgroundImage: el.css.backgroundImage || 'none',
      maskImage: el.css.maskImage || 'none', webkitMaskImage: el.css.webkitMaskImage || 'none',
      textDecorationLine: el.css.textDecorationLine || 'none',
      borderBottomWidth: el.css.borderBottomWidth || '0px', borderBottomStyle: el.css.borderBottomStyle || 'none',
      paddingTop: boxPx(el, 'paddingTop', '0px', b), paddingRight: boxPx(el, 'paddingRight', '0px', b),
      paddingBottom: boxPx(el, 'paddingBottom', '0px', b), paddingLeft: boxPx(el, 'paddingLeft', '0px', b),
      minWidth: boxPx(el, 'minWidth', 'auto', b), minHeight: boxPx(el, 'minHeight', 'auto', b),
      transition: el.style.props.transition === 'none' ? 'none' : (el.css.transition || 'all 0s ease 0s'),
    }))(emBase(el))),
    location: loc,
    navigator: { language: 'zh-TW' },
    document: dom.document,
    window: win,
    fetch: pageFetch,
    queueMicrotask,
    crypto: crypto.webcrypto,
  };
  if (now) ctx.Date = class extends Date { static now() { return now(); } };
  // 號碼牌假伺服器（tickets: 'on'）：交件一律 202 發號碼牌；取件有結果（或 waitMs 0）才回，否則掛著等 ts.finish()
  const ts = { jobs: new Map(), held: [], dropped: [], seq: 0, maxPending: 0 };
  const pendingCount = () => [...ts.jobs.values()].filter((j) => j.state === 'pending').length;
  const answerPoll = (rec) => reply(rec, 200, { results: rec.body.tickets.map((ticket) => {
    const j = ts.jobs.get(ticket);
    if (!j || j.state === 'dropped') return { ticket, status: 'unknown' };
    // 0.15.22：替身回的 noInline 放在那一張號碼牌的結果物件裡（同伺服器 toPollResult）
    if (j.state === 'done') { const o = (j.out || echo)({ body: j.body }); return { ticket, status: 'done', items: o.items, cached: false, ...(o.noInline === true ? { noInline: true } : {}) }; }
    if (j.state === 'error') return { ticket, status: 'error', httpStatus: j.error.httpStatus, error: { code: j.error.code, message: 'x' } };
    const seen = rec.body.seen;
    if (j.partial && seen && j.partial.version > (seen[ticket] || 0)) return { ticket, status: 'pending', partial: j.partial };
    return { ticket, status: 'pending' };
  }) });
  // 這筆取件現在就該回：有號碼牌有結果，或帶了 seen 而有比它新的進度
  const pollReady = (rec) => rec.body.tickets.some((t) => {
    const j = ts.jobs.get(t);
    if (!j || j.state !== 'pending') return true;
    const seen = rec.body.seen;
    return !!(j.partial && seen && j.partial.version > (seen[t] || 0));
  });
  const flushHeld = () => {
    const list = ts.held;
    ts.held = [];
    for (const rec of list) {
      if (rec.aborted) continue;
      if (pollReady(rec)) answerPoll(rec);
      else ts.held.push(rec);
    }
  };
  ts.handle = (rec) => {
    for (const t of rec.body.drop || []) {
      ts.dropped.push(t);
      const j = ts.jobs.get(t);
      if (j && j.state === 'pending') j.state = 'dropped';
    }
    if (rec.path === SUBMIT) {
      const ticket = (++ts.seq).toString(16).padStart(24, '0');
      const { urgent, drop, ...body } = rec.body;   // eslint-disable-line no-unused-vars
      ts.jobs.set(ticket, { body, state: 'pending' });
      ts.maxPending = Math.max(ts.maxPending, pendingCount());
      reply(rec, 202, { status: 'pending', ticket, pollWaitMs: 1000 });
      return;
    }
    if (rec.body.waitMs === 0 || pollReady(rec)) answerPoll(rec);
    else ts.held.push(rec);
  };
  // 部分進度：fn(job) → partial（{ attempt, version, items }）或 undefined（不變）；只給還在等的號碼牌
  ts.progress = (fn) => {
    for (const j of ts.jobs.values()) {
      if (j.state !== 'pending') continue;
      const p = fn(j);
      if (p !== undefined) j.partial = p;
    }
    flushHeld();
  };
  // 還在等的號碼牌全部以錯誤結束（{ httpStatus, code }）
  ts.fail = (error) => {
    for (const j of ts.jobs.values()) if (j.state === 'pending') { j.state = 'error'; j.error = error; }
    flushHeld();
  };
  ts.finish = () => {
    for (const j of ts.jobs.values()) if (j.state === 'pending') j.state = 'done';
    const list = ts.held;
    ts.held = [];
    for (const rec of list) if (!rec.aborted) answerPoll(rec);
  };
  const respondSettings = (rec) => {
    if (autoSettings && rec.path === '/api/settings') setImmediate(() => { if (!rec.aborted) reply(rec, 200, autoSettings); });
  };
  const gm = {
    GM_getValue: (k, d) => { reads[k] = (reads[k] || 0) + 1; return k in gmStore ? gmStore[k] : d; },
    GM_setValue: (k, v) => { gmStore[k] = v; },
    GM_registerMenuCommand: (label, fn) => { menu.push({ label, fn }); },
    GM_xmlhttpRequest: (opts) => {
      const rec = { opts, path: new URL(opts.url).pathname, aborted: false, body: opts.data ? JSON.parse(opts.data) : undefined };
      const ctl = { abort: () => { rec.aborted = true; if (opts.onabort) opts.onabort({}); } };
      if (rec.path === '/userscript/latest') { updates.push(rec); return ctl; }
      if (rec.path === SUBMIT || rec.path === POLL) {
        ticketReqs.push(rec);
        if (tickets === 'off') setImmediate(() => { if (!rec.aborted) reply(rec, 404, { error: { code: 'NOT_FOUND', message: 'x' } }); });
        else setImmediate(() => { if (!rec.aborted) ts.handle(rec); });
        return ctl;
      }
      requests.push(rec);
      respondSettings(rec);
      return ctl;
    },
  };
  const ttLog = { policies: [], evals: 0 };
  if (tt) installTrustedTypes(ctx, tt, ttLog);
  vm.createContext(ctx, evalBlocked || tt ? { codeGeneration: { strings: false } } : undefined);
  const run = vm.runInContext(`(function (${GM_PARAMS.join(', ')}) {\n${source}\n})`, ctx, { filename: 'translate.user.js' });
  // unsafeTop：頁面那一邊看到的最上層（和沙箱裡的 window.top 不是同一個物件）
  const pageWin = unsafeTop ? Object.assign(Object.create(win), { top: unsafeTop }) : win;
  run(gm.GM_xmlhttpRequest, gm.GM_getValue, gm.GM_setValue, gm.GM_registerMenuCommand, undefined, pageWin, host);
  // 診斷前綴與懸浮球的 id 照這次執行的那一份腳本讀（改名前的舊版樣本 0.15.18 用的是舊名字）
  const srcConst = (name, dflt) => (new RegExp(`^const ${name} = '([^']+)';$`, 'm').exec(source) || [])[1] || dflt;
  const diagPrefix = srcConst('DIAG_PREFIX', '[yakuru:diag]');
  const ballId = srcConst('BALL_ID', 'yakuru-ball');
  const diags = () => logs.filter((a) => a[0] === diagPrefix).map((a) => ({ event: a[2], data: JSON.parse(a[3]) }));
  const by = (e) => diags().filter((d) => d.event === e).map((d) => d.data);
  const fireLoad = () => win.fire('load');
  const syncs = () => requests.filter((r) => r.path === SYNC);
  const live = () => syncs().filter((r) => !r.aborted && !r.replied);
  return {
    ctx, win, dom, h, clock, logs, by, requests, updates, ticketReqs, menu, mos, ios, ioFire, gmStore, reads, fireLoad, syncs, live, loc, ts, msgs, tt: ttLog, ballId,
  };
}

function reply(rec, status, json, headers = '') {
  rec.replied = true;
  rec.opts.onload({ status, responseText: JSON.stringify(json), responseHeaders: headers });
}

// 伺服器的譯文：每段「譯:」＋原文
const echo = (rec) => ({ items: rec.body.items.map((it) => ({ id: it.id, text: `譯:${it.text}` })) });

const SETTINGS = (patch = {}) => ({
  settings: {
    token: SECRET,
    general: { targetLang: 'zh-TW', uiLang: 'en', displayMode: 'dual', disabledSites: [], ...(patch.general || {}) },
    concurrency: 2,
    webpage: { scope: 'main', continuous: true, autoTranslate: false, minChars: 2, immediateChars: 4999, translateToBottom: false, ...(patch.webpage || {}) },
    floatingBall: { enabled: true, side: 'right', opacity: 85, hiddenSites: [], ...(patch.floatingBall || {}) },
    ...(patch.models ? { models: patch.models } : {}),
  },
  meta: patch.meta || {},
});

const paired = (extra = {}) => ({ serverOrigin: ORIGIN, token: SECRET, uiLang: 'en', ...extra });
const cacheOf = (patch) => JSON.stringify(us.settingsCacheFrom(SETTINGS(patch).settings));

const ballHost = (env) => env.dom.document.getElementById(env.ballId || 'yakuru-ball');
const ballEl = (env) => ballHost(env)._shadow.children.find((c) => c.classList.contains('ball'));
const bubbleText = (env) => {
  const b = ballEl(env).children.find((c) => c.classList.contains('bubble'));
  return b.classList.contains('show') ? b.textContent : '';
};
// 0.9.4：點球只開／關小面板（在球的 closed shadow root 裡、球的兄弟節點）。
// 舊的「點球＝翻譯／還原／（暫停時）繼續」改成：點球 → 暫停中按面板的「繼續翻譯」，其餘按面板的主要按鈕
const panelOf = (env) => (ballHost(env) ? ballHost(env)._shadow.children.find((c) => c.classList.contains('panel')) || null : null);
const inPanel = (env, cls) => [...panelOf(env).descendants()].find((e) => e.classList.contains(cls)) || null;
const ballClick = (env, trusted = true) => ballEl(env).fire('click', { isTrusted: trusted });
const click = (env, trusted = true) => {
  ballClick(env, trusted);
  if (!panelOf(env)) return;
  const resume = inPanel(env, 'resume');
  (resume && !resume.hidden ? resume : inPanel(env, 'main')).fire('click', { isTrusted: true });
};
const altA = (env, { trusted = true, target } = {}) => env.win.fire('keydown', {
  isTrusted: trusted, altKey: true, ctrlKey: false, metaKey: false, shiftKey: false, code: 'KeyA', key: 'a',
  target: target || env.dom.body, preventDefault() {},
});
const settingsReqs = (env) => env.requests.filter((r) => r.path === '/api/settings');
const trOf = (el) => el.childNodes.find((c) => c.nodeType === 1 && c.getAttribute('data-imt-tr') === '1') || null;
const nextTr = (el) => {
  const n = el.nextSibling;
  return n && n.nodeType === 1 && n.getAttribute('data-imt-tr') === '1' ? n : null;
};

// DOM 快照（head＋body；不含懸浮球）：還原後要和觸發前一模一樣
function snap(node) {
  if (node.nodeType === 3) return JSON.stringify(node.nodeValue);
  const attrs = Object.keys(node.attrs).sort().map((k) => `${k}=${node.attrs[k]}`).join(',');
  const style = Object.keys(node.style.props).sort().map((k) => `${k}:${node.style.props[k]}`).join(';');
  return `<${node.tagName} ${attrs} .${node.className} {${style}}>${node.childNodes.map(snap).join('')}</${node.tagName}>`;
}
const pageSnap = (env) => snap(env.dom.head) + snap(env.dom.body);

// console 不可出現通行碼、段落文字、譯文、網址
function noLeak(env, ...secrets) {
  const all = JSON.stringify(env.logs);
  for (const s of [SECRET, ...secrets]) assert.ok(!all.includes(s), `console 洩漏：${String(s).slice(0, 20)}…`);
}

// 觸發並回應設定 → 跑到第一批送出
async function trigger(env, settings = SETTINGS(), how = 'click') {
  if (how === 'click') click(env);
  else if (how === 'key') altA(env);
  else how();
  const s = settingsReqs(env).filter((r) => !r.replied && !r.aborted);
  if (s.length) reply(s[s.length - 1], 200, settings);
  await settle(env);
}

async function answerAll(env, fn = echo) {
  for (let i = 0; i < 50 && env.live().length; i++) {
    for (const r of env.live()) reply(r, 200, fn(r));
    await settle(env);
  }
}

// 標準文章頁：<main> 裡有各種要翻、不要翻的內容
function articlePage(h, dom) {
  dom.html.setAttribute('lang', 'en');
  dom.body.appendChild(h('nav', {}, h('p', {}, 'Navigation menu item')));
  dom.body.appendChild(h('main', {},
    h('h1', {}, 'The article title here'),
    h('p', { id: 'p1' }, 'First paragraph with ', h('code', {}, 'inline()'), ' code and words.'),
    h('p', { id: 'p2' }, 'Second paragraph ', h('span', { contenteditable: 'true' }, 'EDITABLE_SECRET'), ' visible text ',
      h('span', { hidden: '' }, 'HIDDEN_ATTR'), h('span', { css: { display: 'none' } }, 'HIDDEN_CSS'),
      h('span', { translate: 'no' }, 'NO_TRANSLATE'), h('span', { class: 'notranslate' }, 'NOTRANSLATE_CLASS'), ' end.'),
    h('pre', {}, 'PRE_BLOCK code here'),
    h('p', {}, h('code', {}, 'onlyCodeHere()')),
    h('textarea', {}, 'TEXTAREA_TEXT'),
    h('div', { contenteditable: '' }, h('p', {}, 'EDITOR_PARAGRAPH text')),
    h('p', {}, '這是一段中文，不需要翻譯。'),
    h('p', {}, '42'),
    h('ul', {},
      h('li', { id: 'li1' }, 'Simple list item text'),
      h('li', { id: 'li2' }, 'Parent item text', h('ul', {}, h('li', { id: 'li3' }, 'Nested child item')))),
    h('details', {}, h('summary', { id: 'sum' }, 'Summary toggle text'), h('p', { id: 'dp' }, 'Details body text')),
    h('div', { id: 'flex', css: { display: 'flex' } }, h('p', { id: 'fp' }, 'Inside a flex container')),
    h('table', {}, h('tbody', {}, h('tr', {}, h('td', { id: 'td1' }, 'Table cell words')))),
    h('p', {}, h('ruby', {}, 'Kanji', h('rt', {}, 'RUBY_READING')), ' with reading'),
  ));
  dom.body.appendChild(h('footer', {}, h('p', {}, 'Footer copyright text')));
}

const byId = (env, id) => env.dom.document.getElementById(id);

// 僅譯文模式改成原地換字（plans/imt-lite-web-redesign.md）用的工具
const TRANSLATION = (patch = {}) => SETTINGS({ ...patch, general: { displayMode: 'translation', ...(patch.general || {}) } });
const MK = (n, s) => `⟦${n}⟧${s}⟦/${n}⟧`;
// 伺服器替身：帶標記的段落每對標記內各自加「譯:」；不帶的整段加「譯:」
const markEcho = (rec) => ({
  items: rec.body.items.map((it) => ({
    id: it.id,
    text: it.marks ? it.text.replace(/⟦(\d+)⟧([\s\S]*?)⟦\/\1⟧/g, (m, n, s) => MK(n, `譯:${s}`)) : `譯:${it.text}`,
  })),
});
const sentItems = (env) => env.syncs().flatMap((r) => r.body.items);
const itemOf = (env, pred) => sentItems(env).find(pred);
const stripMarks = (s) => String(s).replace(/\u27e6\/?\d+\u27e7/g, '');
// 版面形狀（標籤、屬性、class、行內樣式；不含文字）：原地換字前後要一模一樣
function shape(node) {
  if (node.nodeType === 3) return '#';
  const attrs = Object.keys(node.attrs).sort().map((k) => `${k}=${node.attrs[k]}`).join(',');
  const style = Object.keys(node.style.props).sort().map((k) => `${k}:${node.style.props[k]}`).join(';');
  return `<${node.tagName} ${attrs} .${node.className} {${style}}>${node.childNodes.map(shape).join('')}</${node.tagName}>`;
}
const textsUnder = (el) => {
  const out = [];
  const walk = (n) => { if (n.nodeType === 3) out.push(n.nodeValue); else n.childNodes.forEach(walk); };
  walk(el);
  return out;
};


// ===========================================================================

test('isPrimeVideoPage：和原本三條 @match 等價（只認 https；*.網域含網域本身；路徑＋查詢字串裡有 video）', () => {
  const yes = [
    'https://www.primevideo.com/detail/xyz', 'https://www.primevideo.com/', 'https://www.primevideo.com',
    'https://www.amazon.co.jp/gp/video/detail/x', 'https://amazon.co.jp/video', 'https://a.b.amazon.co.jp/x/video/y',
    'https://www.amazon.com/Prime-Video/b', 'https://amazon.com/gp/video/storefront', 'https://www.amazon.com/s?i=instant-video',
    'https://www.amazon.com/videos#x', 'https://WWW.AMAZON.COM/gp/video',
  ];
  const no = [
    'http://www.primevideo.com/detail/xyz', 'https://primevideo.com/detail', 'https://foo.primevideo.com/',
    'https://www.amazon.com/dp/B000', 'https://www.amazon.com/x#video', 'https://evilamazon.com/video',
    'https://amazon.com.evil.example/video', 'https://www.amazon.de/gp/video', 'https://example.com/video', 'not a url', '',
  ];
  for (const u of yes) assert.equal(us.isPrimeVideoPage(u), true, u);
  for (const u of no) assert.equal(us.isPrimeVideoPage(u), false, u);
});

test('閒置（從 bootLoader 進入、儲存區沒有覆蓋版）：只掛球；0 筆請求、通行碼讀 0 次、沒有觀察器與計時器；load 也不查更新', async () => {
  const env = makeEnv({ gmStore: paired(), page: articlePage });
  assert.ok(ballHost(env), '掛上懸浮球');
  assert.equal(ballHost(env).parentNode, env.dom.html, '球掛在 <html> 下');
  assert.equal(ballHost(env)._shadow.mode, 'closed');
  assert.equal(ballHost(env).style.props.all, 'initial');
  assert.equal(ballHost(env).style.props.right, '4px', '沒有快照：內建預設值（右側）');
  assert.equal(env.by('loader-boot')[0].mode, 'builtin');
  env.fireLoad();
  await settle(env);
  assert.equal(env.requests.length, 0);
  assert.equal(env.updates.length, 0, '一般網站 load 不查更新');
  assert.equal(env.ticketReqs.length, 0);
  assert.equal(env.reads.token || 0, 0, '通行碼讀 0 次');
  assert.equal(env.mos.length, 0, '閒置不掛 MutationObserver');
  assert.equal(env.ios.length, 0, '閒置不掛 IntersectionObserver');
  assert.equal(env.clock.timers.size, 0, '閒置不排計時器');
  assert.equal(env.win.fetch, undefined, '一般網站不換 fetch');
  assert.equal(env.by('script-start').length, 0, '沒有啟動 Prime Video');
  assert.deepEqual(env.menu.map((m) => m.label), ['Open settings', 'Translate this page / Show original', 'Set access token',
    'Disable server updates and clear downloaded code']);
  // 載入完才啟動（readyState 已是 complete）：loader-status 直接印一行，load 不再印
  assert.deepEqual(env.by('loader-status'), [{ mode: 'builtin', active: BUILTIN, builtin: BUILTIN, shell: us.SHELL_VERSION, via: 'builtin', reason: 'none', why: null }]);
  noLeak(env, 'First paragraph', 'example.com/article');
  // 還在載入：load 之後才印一行；不排計時器
  const early = makeEnv({ gmStore: paired(), page: articlePage, readyState: 'loading' });
  assert.deepEqual(early.by('loader-status'), [], 'load 之前不印');
  const timersBefore = early.clock.timers.size;
  early.fireLoad();
  assert.deepEqual(early.by('loader-status').map((s) => [s.mode, s.reason, s.via]), [['builtin', 'none', 'builtin']]);
  assert.equal(early.clock.timers.size, timersBefore, 'loader-status 不排計時器');
});

function overrideRecord(secret, version) {
  let code = SOURCE.replace(`// @version      ${BUILTIN}`, `// @version      ${version}`);
  code = code.replace(`const VERSION = '${BUILTIN}';`, `const VERSION = '${version}';`);
  assert.notEqual(code, SOURCE);
  const signature = crypto.createHmac('sha256', secret).update(code, 'utf8').digest('hex');
  return JSON.stringify({ schema: 1, version, code, signature, origin: ORIGIN, savedAt: 1 });
}

test('閒置（儲存區有覆蓋版）：通行碼只在啟動時讀（外殼核對簽章 1 次；這一版第一次發佈框架啟動片段再 1 次），之後閒置不再讀、0 筆請求；片段已發佈後每次啟動只讀 1 次；CSP 擋動態執行時跑內建版也照常掛球', async () => {
  const gmStore = paired({ 'loader.override': overrideRecord(SECRET, '0.15.77') });
  const env = makeEnv({ gmStore, page: articlePage });
  assert.deepEqual(env.by('loader-boot').map((b) => [b.mode, b.active]), [['override', '0.15.77']]);
  assert.equal(env.reads.token, 2, '啟動時讀 2 次：核對覆蓋版簽章、發佈片段時算簽章');
  assert.deepEqual(env.by('loader-frame-publish').map((d) => d.version), ['0.15.77']);
  env.fireLoad();
  await settle(env);
  env.clock.runTimers();
  await settle(env);
  assert.equal(env.reads.token, 2, '之後不再讀');
  assert.equal(env.requests.length + env.updates.length + env.ticketReqs.length, 0);
  assert.ok(ballHost(env));
  // 片段已經在儲存裡（同一版）：下一次啟動不再發佈，通行碼只讀核對簽章那 1 次
  const again = makeEnv({ gmStore, page: articlePage });
  assert.deepEqual(again.by('loader-boot').map((b) => [b.mode, b.active]), [['override', '0.15.77']]);
  assert.equal(again.reads.token, 1, '已發佈：只讀 1 次');
  assert.deepEqual(again.by('loader-frame-publish'), []);

  const blocked = makeEnv({ gmStore: paired({ 'loader.override': overrideRecord(SECRET, '0.15.77') }), page: articlePage, evalBlocked: true });
  assert.deepEqual(blocked.by('loader-fallback').map((d) => d.reason), ['eval-blocked']);
  assert.deepEqual(blocked.by('loader-boot').map((b) => b.mode), ['builtin']);
  assert.ok(ballHost(blocked), '內建版照常掛球');
  assert.equal(blocked.requests.length, 0);
});

test('isTrusted 為假的點擊與按鍵不觸發；Alt+A 在輸入框／可編輯區有焦點時不觸發；iframe 不掛球、不聽鍵', async () => {
  const env = makeEnv({ gmStore: paired(), page: articlePage });
  click(env, false);
  altA(env, { trusted: false });
  const ta = env.dom.document.querySelector('textarea');
  altA(env, { target: ta });
  const ed = env.dom.document.querySelector('main').children.find((c) => c.getAttribute('contenteditable') === '');
  altA(env, { target: ed.children[0] });
  env.dom.document.activeElement = ta;
  altA(env);
  await settle(env);
  assert.equal(env.requests.length, 0);
  assert.equal(env.by('web-trigger').length, 0);
  env.dom.document.activeElement = env.dom.body;
  altA(env);
  assert.equal(settingsReqs(env).length, 1, '焦點不在輸入框時 Alt+A 觸發');

  const frame = makeEnv({ gmStore: paired(), page: articlePage, iframe: true });
  assert.equal(ballHost(frame), null);
  assert.equal((frame.win.listeners.keydown || []).length, 0);
  altA(frame);
  assert.equal(frame.requests.length, 0);
  assert.equal(frame.by('loader-boot').length, 0, 'iframe 裡整支腳本不啟動');
});

test('disabledSites：不掛球、Alt+A 無效；hiddenSites：不掛球但 Alt+A 有效；沒有快照用內建預設值', async () => {
  const dis = makeEnv({ gmStore: paired({ settingsCache: cacheOf({ general: { disabledSites: ['example.com'] } }) }), page: articlePage });
  assert.equal(ballHost(dis), null);
  altA(dis);
  dis.menu.find((m) => m.label.startsWith('Translate')).fn();
  assert.equal(dis.requests.length, 0);
  const hid = makeEnv({ gmStore: paired({ settingsCache: cacheOf({ floatingBall: { hiddenSites: ['www.example.com', 'example.com'] } }) }), page: articlePage });
  assert.equal(ballHost(hid), null);
  altA(hid);
  assert.equal(settingsReqs(hid).length, 1, 'Alt+A 仍有效');
  const left = makeEnv({ gmStore: paired({ settingsCache: cacheOf({ floatingBall: { side: 'left', opacity: 40 } }), 'ball.topPercent': 25 }), page: articlePage });
  assert.equal(ballHost(left).style.props.left, '4px');
  assert.equal(ballHost(left).style.props.top, '200px', '25% × 800');
  assert.equal(ballEl(left).style.props.opacity, '0.4');
});

test('觸發 → 讀設定（寫回快照、不含通行碼）→ 實際送出的 items 不含可編輯區、隱藏節點、translate="no"、.notranslate、<pre>、<rt>；請求只有 items 與 targetLang', async () => {
  const gmStore = paired();
  const env = makeEnv({ gmStore, page: articlePage });
  click(env);
  assert.equal(settingsReqs(env).length, 1);
  const sreq = settingsReqs(env)[0];
  assert.equal(sreq.opts.headers['X-Token'], SECRET);
  assert.equal(Object.getPrototypeOf(sreq.opts), null, '請求選項是無原型物件');
  assert.equal(Object.getPrototypeOf(sreq.opts.headers), null, '標頭是無原型物件');
  assert.equal(env.by('web-trigger')[0].source, 'ball');
  reply(sreq, 200, SETTINGS());
  const cache = JSON.parse(gmStore.settingsCache);
  assert.ok(!JSON.stringify(cache).includes(SECRET), '快照不含通行碼');
  assert.equal(cache.schema, 1);
  await settle(env);
  assert.equal(env.ticketReqs.length, 1, '先試交件');
  assert.equal(env.syncs().length, 2, '交件 404 → 同步端點（11 段，每批 8 段 → 兩批）');
  const req = env.syncs()[0];
  assert.deepEqual(Object.keys(req.body).sort(), ['items', 'targetLang'], '沒有標題的頁面不帶 pageTitle（0.15.50）；不送網址');
  assert.deepEqual(Object.keys(env.ticketReqs[0].body).sort(), ['items', 'targetLang']);
  assert.equal(req.body.targetLang, 'zh-TW');
  const texts = env.syncs().flatMap((r) => r.body.items.map((it) => it.text));
  const all = texts.join('\n');
  for (const bad of ['EDITABLE_SECRET', 'HIDDEN_ATTR', 'HIDDEN_CSS', 'NO_TRANSLATE', 'NOTRANSLATE_CLASS', 'PRE_BLOCK', 'onlyCodeHere',
    'TEXTAREA_TEXT', 'EDITOR_PARAGRAPH', '中文', 'RUBY_READING', 'Navigation menu', 'Footer copyright']) {
    assert.ok(!all.includes(bad), `不該送出：${bad}`);
  }
  assert.ok(!all.includes('42'));
  assert.ok(texts.includes('First paragraph with inline() code and words.'), '行內 code 與文字的段落整段送');
  assert.ok(texts.includes('Second paragraph visible text end.'));
  assert.ok(texts.includes('Parent item text'), 'LI 只取巢狀清單前的文字');
  assert.ok(texts.includes('Nested child item'));
  assert.ok(texts.includes('Kanji with reading'));
  for (const it of env.syncs().flatMap((r) => r.body.items)) assert.equal(typeof it.id, 'string');
  assert.equal(env.by('web-start')[0].trigger, 'ball');
  noLeak(env, 'First paragraph', 'Second paragraph', 'example.com/article');
});

test('雙語插入（區塊後面／容器內部）、譯文只以純文字出現；還原完全無殘留；再點立即重現且不發請求；已翻完不會自己觸發新請求', async () => {
  const env = makeEnv({ gmStore: paired(), page: articlePage });
  const before = pageSnap(env);
  await trigger(env);
  const xss = '<img src=x onerror=alert(1)>';
  await answerAll(env, (r) => ({ items: r.body.items.map((it) => ({ id: it.id, text: it.text.startsWith('First') ? xss : `譯:${it.text}` })) }));
  const p1 = byId(env, 'p1');
  const t1 = nextTr(p1);
  assert.ok(t1, 'P 的譯文接在後面');
  assert.equal(t1.tagName, 'DIV');
  assert.equal(t1.className, 'yakuru-tr');
  assert.equal(t1.textContent, xss, '譯文原樣當純文字');
  assert.equal(t1.children.length, 0, '沒有被解析成元素');
  assert.equal(t1.getAttribute('lang'), 'zh-Hant-TW');
  assert.equal(trOf(byId(env, 'li1')).tagName, 'SPAN', 'LI：附掛在內部');
  const li2 = byId(env, 'li2');
  const t2 = trOf(li2);
  assert.equal(li2.childNodes.indexOf(t2), 1, 'LI 有巢狀清單：插在巢狀清單之前');
  assert.ok(trOf(byId(env, 'td1')), 'TD：內部');
  assert.ok(trOf(byId(env, 'fp')), 'flex 容器裡的元素：內部');
  assert.ok(trOf(byId(env, 'sum')), 'SUMMARY：內部');
  assert.ok(env.dom.document.getElementById('yakuru-web-style'));
  const sent = env.syncs().length;
  for (let i = 0; i < 5; i++) await settle(env);
  assert.equal(env.syncs().length, sent, '譯文寫進頁面引起的變動不會再觸發翻譯');
  assert.deepEqual(env.by('web-mutation'), [], '自己插入的節點不算變動');

  click(env);   // 還原
  await settle(env);
  assert.equal(pageSnap(env), before, '還原後 head／body 和觸發前完全相同');
  assert.equal(env.mos.every((m) => m.targets.length === 0), true, '觀察器都停了');
  assert.equal(JSON.parse(env.gmStore['web.activeSites'] || '{}')['https://example.com'], undefined, '親手還原 → 移出連續翻譯清單');

  const reqs = env.requests.length;
  click(env);   // 再點
  assert.ok(nextTr(byId(env, 'p1')), '立即重現（同步寫回）');
  await settle(env);
  assert.equal(env.requests.length, reqs, '不發任何請求（設定也不重讀）');
  assert.equal(env.ticketReqs.length, 1);
  noLeak(env, 'First paragraph', '譯:');
});

test('僅譯文模式（原地換字）：一般段落、帶巢狀清單的 LI（只換前置文字）、SUMMARY、夾著被跳過內容的段落都原地換字；被跳過的內容原樣；不插任何譯文元素；還原後完全相同', async () => {
  const env = makeEnv({ gmStore: paired(), page: articlePage });
  const before = pageSnap(env);
  await trigger(env, SETTINGS({ general: { displayMode: 'translation' } }));
  await answerAll(env, markEcho);
  assert.equal(byId(env, 'p1').childNodes[0].nodeValue, '譯:First paragraph with ', '一般段落：原地換字');
  // 0.15.33：替身把程式碼那一格也改了 → 標記作廢、這一段改逐節點送（程式碼節點不送）→ 程式碼原樣、其餘照換
  assert.equal(byId(env, 'p1').childNodes[1].childNodes[0].nodeValue, 'inline()', '行內 code 被改寫的結果不採用');
  assert.equal(byId(env, 'p1').childNodes[2].nodeValue, ' 譯:code and words.');
  assert.ok(env.by('web-mark').some((d) => d.fail >= 1), '記成標記不合格');
  const p2 = textsUnder(byId(env, 'p2'));
  for (const kept of ['EDITABLE_SECRET', 'HIDDEN_ATTR', 'HIDDEN_CSS', 'NO_TRANSLATE', 'NOTRANSLATE_CLASS']) assert.ok(p2.includes(kept), `被跳過的內容原樣：${kept}`);
  assert.equal(p2[0], '譯:Second paragraph ', '夾著被跳過內容的段落其餘照換');
  assert.equal(byId(env, 'li2').childNodes[0].nodeValue, '譯:Parent item text', '帶巢狀清單的 LI：前置文字');
  assert.equal(byId(env, 'li3').childNodes[0].nodeValue, '譯:Nested child item');
  assert.equal(byId(env, 'sum').childNodes[0].nodeValue, '譯:Summary toggle text', 'SUMMARY');
  assert.ok(byId(env, 'li2').childNodes.some((c) => c.tagName === 'UL'), '巢狀清單還在');
  assert.equal(env.dom.document.querySelectorAll('[data-imt-tr]').length, 0);
  click(env);
  await settle(env);
  assert.equal(pageSnap(env), before);
});

test('晚到的回應：節點被移除、文字被改 → 不寫入（文字被改的重翻）；已翻段落文字被改 → 拿掉舊譯文重翻', async () => {
  const env = makeEnv({ gmStore: paired(), page: articlePage });
  await trigger(env);
  const reqs = env.live();   // 11 段，每批 8 段 → 兩批
  const p1 = byId(env, 'p1');
  const li1 = byId(env, 'li1');
  p1.remove();
  li1.childNodes[0].nodeValue = 'Changed list item text';
  for (const req of reqs) reply(req, 200, echo(req));
  await settle(env);
  assert.equal(nextTr(p1), null, '被移除的節點不寫入');
  assert.equal(trOf(li1), null, '文字被改：舊結果不寫入');
  assert.ok(nextTr(byId(env, 'p2')), '其他段落照常寫入');
  const re = env.live();
  assert.equal(re.length, 1, '文字被改的段落重送');
  assert.deepEqual(re[0].body.items.map((it) => it.text), ['Changed list item text']);
  reply(re[0], 200, echo(re[0]));
  await settle(env);
  assert.equal(trOf(li1).textContent, '譯:Changed list item text');

  // 已翻的段落被網頁改字 → 舊譯文拿掉、重翻
  const p2 = byId(env, 'p2');
  p2.childNodes[0].nodeValue = 'Rewritten paragraph by the site ';
  await settle(env);
  assert.equal(nextTr(p2), null, '舊譯文拿掉');
  const again = env.live();
  assert.equal(again.length, 1);
  assert.equal(again[0].body.items[0].text, 'Rewritten paragraph by the site visible text end.');
  reply(again[0], 200, echo(again[0]));
  await settle(env);
  assert.equal(nextTr(p2).textContent, '譯:Rewritten paragraph by the site visible text end.');
});

test('站內換頁（SPA）：在飛的請求作廢、晚到不寫入；連續翻譯開 → 掃新頁接著翻；關 → 切回原文；動態新增的段落跟著翻', async () => {
  const env = makeEnv({ gmStore: paired(), page: articlePage });
  await trigger(env);
  const olds = env.live();   // 11 段，每批 8 段 → 兩批
  const p1 = byId(env, 'p1');
  // 換頁（pushState 不發事件；下一次寫入前核對時發現）
  env.loc.href = 'https://example.com/next';
  env.loc.pathname = '/next';
  const main = env.dom.document.querySelector('main');
  main.appendChild(env.h('p', { id: 'np' }, 'Brand new page paragraph'));
  await settle(env);
  assert.ok(olds.every((r) => r.aborted === true), '舊頁的請求被取消');
  assert.equal(env.by('web-nav').length, 1);
  for (const old of olds) reply(old, 200, echo(old));
  await settle(env);
  assert.equal(nextTr(p1), null, '晚到的舊頁結果不寫入');
  const fresh = env.live();
  assert.equal(fresh.length, 2, '連續翻譯：新頁重新送（12 段 → 兩批）');
  assert.ok(fresh.some((r) => r.body.items.some((it) => it.text === 'Brand new page paragraph')));
  await answerAll(env);
  assert.ok(nextTr(byId(env, 'np')));
  // 動態新增（無限捲動）
  main.appendChild(env.h('div', {}, env.h('p', { id: 'dyn' }, 'Dynamically appended paragraph')));
  await settle(env);
  assert.equal(env.live().length, 0, '新增的段落交給可視範圍觀察');
  env.ioFire((el) => el.id === 'dyn');   // 捲到
  await settle(env);
  const dyn = env.live();
  assert.deepEqual(dyn.map((r) => r.body.items.map((it) => it.text)), [['Dynamically appended paragraph']]);
  await answerAll(env);
  assert.ok(nextTr(byId(env, 'dyn')));

  // 連續翻譯關著：換頁 → 切回原文
  const off = makeEnv({ gmStore: paired(), page: articlePage });
  await trigger(off, SETTINGS({ webpage: { continuous: false } }));
  await answerAll(off);
  assert.ok(nextTr(byId(off, 'p1')));
  off.loc.href = 'https://example.com/other';
  off.loc.pathname = '/other';
  off.win.fire('popstate');
  await settle(off);
  assert.equal(off.dom.document.querySelectorAll('[data-imt-tr]').length, 0, '切回原文');
  assert.deepEqual(off.by('web-restore').map((d) => d.why), ['nav']);
  // 同頁 #錨點不算換頁
  const anchor = makeEnv({ gmStore: paired(), page: articlePage });
  await trigger(anchor);
  await answerAll(anchor);
  anchor.loc.href = 'https://example.com/article#section';
  anchor.win.fire('hashchange');
  await settle(anchor);
  assert.equal(anchor.by('web-nav').length, 0);
});

test('交件 404＋同步 200 → 走同步；交件 404＋同步 404（舊伺服器）→ 停止並提示「伺服器需要更新」、不重試', async () => {
  const env = makeEnv({ gmStore: paired(), page: articlePage });
  await trigger(env);
  await answerAll(env);
  assert.deepEqual(env.by('web-batch').map((b) => [b.ok, b.via]), [[true, 'sync'], [true, 'sync']], '11 段，每批 8 段 → 兩批');

  const old = makeEnv({ gmStore: paired(), page: (h, dom) => {
    articlePage(h, dom);
    const main = dom.body.children.find((c) => c.tagName === 'MAIN');
    for (let i = 0; i < 6; i++) main.appendChild(h('p', { class: 'lazy' }, `Lazy paragraph number ${i} below the fold`));
  } });
  await trigger(old, SETTINGS({ webpage: { immediateChars: 0 } }));
  old.ioFire((el) => el.tagName === 'H1');
  await settle(old);
  const r = old.live()[0];
  reply(r, 404, { error: { code: 'NOT_FOUND', message: 'x' } });
  await settle(old);
  assert.deepEqual(old.by('web-stop').map((d) => d.reason), ['outdated']);
  assert.equal(bubbleText(old), 'The local server needs an update (restart the server)');
  const n = old.syncs().length;
  old.ioFire();   // 捲動
  await settle(old);
  assert.equal(old.syncs().length, n, '停止後不再送');
  assert.equal(old.ticketReqs.length, 1, '交件也不重試');
});

test('沒配對／通行碼錯／伺服器沒開：不動頁面、球旁提示', async () => {
  const none = makeEnv({ gmStore: { uiLang: 'en' }, page: articlePage });
  const before = pageSnap(none);
  click(none);
  assert.equal(none.requests.length, 0);
  assert.equal(bubbleText(none), 'Not paired yet. Open the settings page once.');
  assert.equal(pageSnap(none), before);
  const bad = makeEnv({ gmStore: paired(), page: articlePage });
  click(bad);
  reply(settingsReqs(bad)[0], 401, { error: { code: 'UNAUTHORIZED', message: 'x' } });
  assert.equal(bubbleText(bad), 'Access token rejected. Open the settings page once to pair again.');
  assert.equal(pageSnap(bad), pageSnap(makeEnv({ gmStore: {}, page: articlePage })));
  const down = makeEnv({ gmStore: paired(), page: articlePage });
  click(down);
  settingsReqs(down)[0].opts.onerror({});
  assert.equal(bubbleText(down), "Can't reach the translation server. Make sure it's running. If you have uninstalled Yakuru, remove this script in Tampermonkey.");
  // 翻譯中途通行碼被拒：停止、保留已完成的譯文
  const mid = makeEnv({ gmStore: paired(), page: articlePage });
  await trigger(mid);
  reply(mid.live()[0], 403, { error: { code: 'FORBIDDEN', message: 'x' } });
  await settle(mid);
  assert.deepEqual(mid.by('web-stop').map((d) => d.reason), ['auth']);
});

test('可視範圍：immediateChars 0 時只送進入範圍的段落，畫面內的標成 urgent；捲到才送其他段落', async () => {
  const env = makeEnv({ gmStore: paired(), page: articlePage });
  await trigger(env, SETTINGS({ webpage: { immediateChars: 0 } }));
  assert.equal(env.syncs().length, 0, '還沒進入範圍：不送');
  assert.ok(env.ios[0].els.size > 5);
  assert.equal(env.ios[0].opts.rootMargin, '400px 0px 800px 0px');
  byId(env, 'p1').rect = { top: 1000, bottom: 1020 };   // 預讀緩衝區（畫面外）
  env.ioFire((el) => el.id === 'p1' || el.tagName === 'H1');
  await settle(env);
  assert.equal(env.ticketReqs[0].body.urgent, true, '畫面內的段落：urgent 批、排在前面');
  assert.deepEqual(env.syncs().map((r) => r.body.items.map((it) => it.text)),
    [['The article title here'], ['First paragraph with inline() code and words.']], '預讀緩衝區的段落另外一批（一般）');
  await answerAll(env);
  env.ioFire((el) => el.id === 'td1');
  await settle(env);
  assert.deepEqual(env.live()[0].body.items.map((it) => it.text), ['Table cell words']);
});

test('連續翻譯：親手觸發寫入 web.activeSites（以 origin 為鍵）；同 origin 換頁接著翻、別的 origin 不翻、過期不翻；還原後移除', async () => {
  const gmStore = paired();
  const env = makeEnv({ gmStore, page: articlePage });
  await trigger(env);
  await answerAll(env);
  const sites = JSON.parse(gmStore['web.activeSites']);
  assert.deepEqual(Object.keys(sites), ['https://example.com']);
  // 新頁面（同 origin）：不用點就接著翻
  delete gmStore['loader.lastCheckAt'];   // 模擬過了 10 分鐘（上一頁觸發時查過）
  const next = makeEnv({ gmStore, href: 'https://example.com/second', page: articlePage, autoSettings: SETTINGS() });
  await settle(next);
  assert.equal(next.by('web-trigger')[0].source, 'continuous');
  assert.ok(next.syncs().length >= 1, '接著翻');
  assert.equal(next.updates.length, 1, '觸發翻譯時載入器才查更新');
  // 別的 origin（http 與 https、不同連接埠都不同）
  for (const href of ['http://example.com/a', 'https://example.com:8443/a', 'https://sub.example.com/a']) {
    const other = makeEnv({ gmStore, href, page: articlePage, autoSettings: SETTINGS() });
    await settle(other);
    assert.equal(other.requests.length, 0, href);
  }
  // 過期
  const expired = paired({ 'web.activeSites': JSON.stringify({ 'https://example.com': { until: 1, hardUntil: 2 } }) });
  const ex = makeEnv({ gmStore: expired, page: articlePage, autoSettings: SETTINGS() });
  await settle(ex);
  assert.equal(ex.requests.length, 0, '過期不續翻');
  // 還原 → 移除
  await answerAll(next);
  click(next);
  assert.deepEqual(JSON.parse(gmStore['web.activeSites']), {});
  const after = makeEnv({ gmStore, href: 'https://example.com/third', page: articlePage, autoSettings: SETTINGS() });
  await settle(after);
  assert.equal(after.requests.length, 0, '還原後不再續翻');
});

test('總是自動翻譯：外文頁自動翻；中文頁 0 請求（抽前 10 段，過半已是目標語言）', async () => {
  const cache = cacheOf({ webpage: { autoTranslate: true } });
  const en = makeEnv({ gmStore: paired({ settingsCache: cache }), page: articlePage, autoSettings: SETTINGS({ webpage: { autoTranslate: true } }) });
  await settle(en);
  assert.deepEqual(en.by('web-auto').map((d) => d.translate), [true]);
  assert.equal(en.by('web-trigger')[0].source, 'auto');
  assert.ok(en.syncs().length >= 1);
  assert.equal(en.gmStore['web.activeSites'], undefined, '自動翻譯不寫連續翻譯清單');

  const zhPage = (h, dom) => {
    const main = h('main', {});
    for (let i = 0; i < 8; i++) main.appendChild(h('p', {}, `這是第${i}段中文內容，已經是目標語言了。`));
    main.appendChild(h('p', {}, 'One English sentence here.'));
    main.appendChild(h('p', {}, 'Another English sentence here.'));
    dom.body.appendChild(main);
  };
  const zh = makeEnv({ gmStore: paired({ settingsCache: cache }), page: zhPage, autoSettings: SETTINGS({ webpage: { autoTranslate: true } }) });
  await settle(zh);
  assert.deepEqual(zh.by('web-auto').map((d) => [d.sampled, d.target, d.translate]), [[10, 8, false]]);
  assert.equal(zh.requests.length + zh.ticketReqs.length + zh.updates.length, 0, '中文頁 0 請求');
  assert.equal(zh.reads.token || 0, 0);
});

test('每頁用量上限：累計送出超過 100000 字元就暫停並提示；親手再點才繼續', async () => {
  const big = (h, dom) => {
    const main = h('main', {});
    for (let i = 0; i < 30; i++) main.appendChild(h('p', {}, `Paragraph ${String(i).padStart(2, '0')} ${'word '.repeat(779)}`));
    dom.body.appendChild(main);
  };
  const env = makeEnv({ gmStore: paired(), page: big });
  await trigger(env, SETTINGS({ webpage: { translateToBottom: true } }));
  await answerAll(env);
  const sentChars = env.syncs().reduce((n, r) => n + r.body.items.reduce((m, it) => m + it.text.length, 0), 0);
  assert.ok(sentChars > 100000 && sentChars < 100000 + 8000, `送到剛超過上限就停（${sentChars}）`);
  assert.equal(env.by('web-budget')[0].paused, true);
  assert.equal(bubbleText(env), 'A lot of this page has been translated. Click again to continue.');
  const n = env.syncs().length;
  assert.ok(n < 30);
  click(env);   // 再點：繼續（不是還原）
  await answerAll(env);
  assert.equal(env.syncs().length, 30, '其餘段落接著送');
  assert.ok(env.dom.document.querySelectorAll('[data-imt-tr]').length === 30);
});

test('設定頁收到 yakuru:settings-saved → 重讀設定、改寫設定快照（不含通行碼）；下一個頁面照新值（剛加進不顯示懸浮球的網站不再掛球）', async () => {
  const gmStore = {};
  let current = SETTINGS();
  const pageFetch = async (u) => {
    assert.equal(u, '/api/settings');
    return new Response(JSON.stringify(current), { status: 200 });
  };
  const env = makeEnv({ href: `${ORIGIN}/settings`, gmStore, pageFetch });
  for (let i = 0; i < 20 && !env.by('pair-result').length; i++) await flush();
  assert.equal(env.by('pair-result')[0].cache, true, '配對時寫一次快照');
  assert.equal(ballHost(env), null, '設定頁不掛球');
  assert.ok(!env.menu.some((m) => m.label.startsWith('Translate')), '設定頁沒有網頁翻譯選單');
  assert.ok(!gmStore.settingsCache.includes(SECRET));
  const ball1 = makeEnv({ gmStore, page: articlePage });
  assert.ok(ballHost(ball1));
  current = SETTINGS({ floatingBall: { hiddenSites: ['example.com'] } });
  env.dom.document.fire('yakuru:settings-saved');
  for (let i = 0; i < 20 && !env.by('settings-cache').length; i++) await flush();
  assert.deepEqual(env.by('settings-cache').map((d) => d.ok), [true]);
  const cache = JSON.parse(gmStore.settingsCache);
  assert.deepEqual(cache.floatingBall.hiddenSites, ['example.com']);
  assert.ok(!JSON.stringify(cache).includes(SECRET), '快照不含通行碼');
  assert.equal(cache.token, undefined);
  const ball2 = makeEnv({ gmStore, page: articlePage });
  assert.equal(ballHost(ball2), null, '下一個頁面照新值');
});

test('載入器查更新：一般網站 load 不查；觸發翻譯才查；loader.lastCheckAt 讓兩個分頁共用 10 分鐘間隔', async () => {
  let now = 50_000_000;
  const gmStore = paired();
  const a = makeEnv({ gmStore, page: articlePage, now: () => now });
  a.fireLoad();
  assert.equal(a.updates.length, 0);
  click(a);
  assert.equal(a.updates.length, 1, '觸發翻譯時查');
  assert.equal(gmStore['loader.lastCheckAt'], now);
  reply(a.updates[0], 404, { error: { code: 'NOT_FOUND', message: 'x' } });
  now += 60 * 1000;
  const b = makeEnv({ gmStore, page: articlePage, now: () => now });
  click(b);
  assert.equal(b.updates.length, 0, '另一個分頁 10 分鐘內不再查');
  now += 10 * 60 * 1000;
  click(b);   // 還原（starting 中）
  click(b);   // 再觸發
  assert.equal(b.updates.length, 1, '過了 10 分鐘再查');
  // Prime Video 頁照舊在 load 時查
  const pv = makeEnv({ href: 'https://www.primevideo.com/detail/x', gmStore: paired(), pageFetch: async () => new Response('{}') });
  pv.clock.runTimers(0);   // 啟動時已 complete：排在下一輪
  assert.equal(pv.updates.length, 1, 'Prime Video 頁載入完照舊查');
});

test('Prime Video 頁：字幕功能照常啟動（換 fetch）且也掛球、選單維持原本項目；非 Prime 的 https 頁不換 fetch', async () => {
  const pageFetch = async () => new Response('{}');
  const pv = makeEnv({ href: 'https://www.amazon.co.jp/gp/video/detail/x', gmStore: paired(), pageFetch, page: articlePage });
  assert.notEqual(pv.win.fetch, pageFetch, 'Prime Video 頁換 fetch');
  assert.deepEqual(pv.by('script-start').map((d) => [d.page, d.fetchHooked]), [['primevideo', true]]);
  assert.ok(ballHost(pv), 'Prime Video 頁也掛球');
  assert.deepEqual(pv.menu.map((m) => m.label), ['Open settings', 'Translation on/off (this tab)', 'Set access token',
    'Disable server updates and clear downloaded code']);
  reply(pv.requests[0], 200, SETTINGS());
  assert.ok(JSON.parse(pv.gmStore.settingsCache), 'Prime Video 讀到設定時寫快照');
  assert.ok(!pv.gmStore.settingsCache.includes(SECRET));
  pv.dom.document.fullscreenElement = pv.dom.body;
  pv.dom.document.fire('fullscreenchange');
  assert.equal(ballHost(pv).style.props.display, 'none', '全螢幕時隱藏');
  pv.dom.document.fullscreenElement = null;
  pv.dom.document.fire('fullscreenchange');
  assert.equal(ballHost(pv).style.props.display, 'block');

  const other = makeEnv({ href: 'https://news.example.org/a', gmStore: paired(), pageFetch, page: articlePage });
  assert.equal(other.win.fetch, pageFetch, '非 Prime 的 https 頁不換 fetch');
  assert.equal(other.by('script-start').length, 0);
});

test('Prime Video 頁：腳本啟動時播放器已經開著（字幕模組比網頁翻譯先偵測到）→ 球一掛上就是隱藏的', async () => {
  const openPlayer = (h, dom) => { dom.body.appendChild(h('div', { id: 'dv-web-player', class: 'dv-player-fullscreen' })); };
  const pv = makeEnv({ href: 'https://www.primevideo.com/detail/x', gmStore: paired(), pageFetch: async () => new Response('{}'), page: openPlayer });
  assert.deepEqual(pv.by('player-open').map((d) => d.open), [true]);
  assert.ok(ballHost(pv), '球照樣掛上');
  assert.equal(pv.dom.document.fullscreenElement, null, '不是瀏覽器全螢幕');
  assert.equal(ballHost(pv).style.props.display, 'none');
  assert.deepEqual(pv.by('web-error'), []);
});

test('舊外層＋新內層：只有 { isOverride, bootOk, onRuntimeTeardown, notifyPlayerOpen } 的 host 也一切正常，bootOk 被呼叫；觸發翻譯經 notifyPlayerOpen 通知', async () => {
  const calls = [];
  const host = {
    isOverride: true,
    bootOk: (v) => calls.push(['bootOk', v]),
    onRuntimeTeardown: (r) => calls.push(['teardown', r]),
    notifyPlayerOpen: () => calls.push(['notify']),
  };
  const env = makeEnv({ gmStore: paired(), page: articlePage, host });
  assert.deepEqual(calls, [['bootOk', BUILTIN]]);
  assert.equal(env.by('loader-boot').length, 0, '當覆蓋版執行：不跑外層');
  assert.ok(ballHost(env));
  await trigger(env);
  assert.deepEqual(calls.slice(1), [['notify']]);
  await answerAll(env);
  assert.ok(nextTr(byId(env, 'p1')));
  // Prime Video 頁（舊標頭下覆蓋版只會在這裡和設定頁執行）
  const calls2 = [];
  const pv = makeEnv({ href: 'https://www.primevideo.com/detail/x', gmStore: paired(), page: articlePage, pageFetch: async () => new Response('{}'),
    host: { ...host, bootOk: (v) => calls2.push(v) } });
  assert.deepEqual(calls2, [BUILTIN]);
  assert.equal(pv.by('script-start')[0].fetchHooked, true);
  assert.ok(ballHost(pv));
});

test('網頁翻譯出錯：只收掉網頁翻譯（拿掉譯文與球、記一行），不呼叫 onRuntimeTeardown、不影響字幕', async () => {
  const calls = [];
  const host = { isOverride: true, bootOk: () => calls.push('ok'), onRuntimeTeardown: (r) => calls.push(`td:${r}`), notifyPlayerOpen() {} };
  const env = makeEnv({ gmStore: paired(), page: articlePage, host });
  await trigger(env);
  await answerAll(env);
  byId(env, 'p1').insertAdjacentElement = () => { throw new Error('boom'); };
  const p1 = byId(env, 'p1');
  p1.childNodes[0].nodeValue = 'Changed first paragraph ';
  await settle(env);
  await answerAll(env);
  assert.equal(env.by('web-error').length, 1);
  assert.equal(ballHost(env), null, '球拿掉');
  assert.equal(env.dom.document.querySelectorAll('[data-imt-tr]').length, 0, '譯文拿掉');
  assert.deepEqual(calls, ['ok'], '不算覆蓋版崩潰');
  assert.deepEqual(env.by('error'), []);
});

test('懸浮球：被網頁移除時最多補回 3 次；上下拖曳不觸發翻譯、放開後存位置', async () => {
  const env = makeEnv({ gmStore: paired(), page: articlePage });
  await trigger(env);
  await answerAll(env);
  for (let i = 0; i < 4; i++) {
    ballHost(env)?.remove();
    const host = env.dom.html.children.find((c) => c.id === 'yakuru-ball');
    assert.equal(host, undefined);
    env.dom.body.appendChild(env.h('i', {}));   // 讓觀察器跑一輪
    await settle(env);
  }
  assert.deepEqual(env.by('web-ball').filter((d) => d.action === 'readd').map((d) => d.count), [1, 2, 3]);
  assert.equal(ballHost(env), null, '第 4 次不再補');

  const d = makeEnv({ gmStore: paired(), page: articlePage });
  const ball = ballEl(d);
  ball.fire('pointerdown', { isTrusted: true, button: 0, clientX: 10, clientY: 400 });
  d.win.fire('pointermove', { isTrusted: true, clientX: 10, clientY: 300 });
  d.win.fire('pointerup', { isTrusted: true });
  ball.fire('click', { isTrusted: true });
  assert.equal(d.requests.length, 0, '拖曳後的 click 不觸發');
  assert.equal(d.gmStore['ball.topPercent'], 37.5, '(400-100)/800');
  assert.equal(ballHost(d).style.props.top, '300px');
  click(d);
  assert.equal(settingsReqs(d).length, 1, '之後的點擊照常觸發');
});

test('選單「翻譯這一頁／顯示原文」：一般網頁才有，點了切換翻譯', async () => {
  const env = makeEnv({ gmStore: paired(), page: articlePage });
  const item = env.menu.find((m) => m.label === 'Translate this page / Show original');
  item.fn();
  assert.equal(env.by('web-trigger')[0].source, 'menu');
  reply(settingsReqs(env)[0], 200, SETTINGS());
  await settle(env);
  await answerAll(env);
  assert.ok(nextTr(byId(env, 'p1')));
  item.fn();
  assert.equal(env.dom.document.querySelectorAll('[data-imt-tr]').length, 0);
});

test('startWebpage 啟動就丟例外：只記一行，Prime Video 的字幕功能照常、bootOk 照常回報', () => {
  const anchor = 'function startWebpage(diag, loaderHost, live) {';
  assert.ok(SOURCE.includes(anchor));
  const source = SOURCE.replace(anchor, `${anchor}\n  throw new Error('web-boom');`);
  const calls = [];
  const host = { isOverride: true, bootOk: (v) => calls.push(v), onRuntimeTeardown: () => calls.push('td'), notifyPlayerOpen() {} };
  const pageFetch = async () => new Response('{}');
  const pv = makeEnv({ href: 'https://www.primevideo.com/detail/x', gmStore: paired(), pageFetch, host, source });
  assert.deepEqual(calls, [BUILTIN]);
  assert.equal(pv.by('script-start')[0].fetchHooked, true);
  assert.deepEqual(pv.by('web-error').map((d) => d.where), ['start']);
  assert.equal(ballHost(pv), null);
  // 從 bootLoader 進入的一般網站：內建版照常註冊選單，只是沒有網頁翻譯
  const web = makeEnv({ gmStore: paired(), page: articlePage, source });
  assert.deepEqual(web.by('loader-boot').map((b) => b.mode), ['builtin']);
  assert.ok(!web.menu.some((m) => m.label.startsWith('Translate')));
});

const manyPage = (n) => (h, dom) => {
  const main = h('main', {});
  for (let i = 0; i < n; i++) main.appendChild(h('p', { id: `m${i}` }, `Short paragraph number ${i} here`));
  dom.body.appendChild(main);
};

test('號碼牌模式（使用者的伺服器 ticketMode 開著）：交件 202 → 取件拿到 items 寫回；同時手上的號碼牌不超過 min(concurrency, 4)；還原後下一筆請求帶 drop', async () => {
  const env = makeEnv({ gmStore: paired(), page: manyPage(100), tickets: 'on' });
  await trigger(env, SETTINGS({ webpage: { translateToBottom: true } }));
  assert.equal(env.syncs().length, 0, '不走同步端點');
  assert.ok(env.ticketReqs.some((r) => r.path === SUBMIT));
  for (let i = 0; i < 20 && env.dom.document.querySelectorAll('[data-imt-tr]').length < 100; i++) {
    env.ts.finish();
    await settle(env);
  }
  assert.equal(env.dom.document.querySelectorAll('[data-imt-tr]').length, 100, '全部寫回');
  assert.ok(env.by('web-batch').length >= 5);
  assert.ok(env.by('web-batch').every((b) => b.ok && b.via === 'ticket'));
  assert.ok(env.ts.maxPending <= 2, `手上的號碼牌最多 2（concurrency 2）：${env.ts.maxPending}`);
  assert.equal(nextTr(byId(env, 'm0')).textContent, '譯:Short paragraph number 0 here');

  // 翻譯中途還原：不寫入；下一次請求請伺服器丟掉那些號碼牌
  const mid = makeEnv({ gmStore: paired(), page: manyPage(30), tickets: 'on' });
  await trigger(mid);
  const held = [...mid.ts.jobs.keys()];
  assert.ok(held.length >= 1);
  click(mid);   // 還原
  mid.ts.finish();
  await settle(mid);
  assert.equal(mid.dom.document.querySelectorAll('[data-imt-tr]').length, 0, '還原後晚到的結果不寫入');
  const before = mid.ticketReqs.length;
  click(mid);   // 再翻
  await settle(mid);
  const next = mid.ticketReqs.slice(before)[0];
  assert.equal(next.path, SUBMIT);
  assert.ok(Array.isArray(next.body.drop), '下一筆交件帶 drop');
  assert.deepEqual(held.filter((t) => !next.body.drop.includes(t)), [], '被放棄的號碼牌都送去 drop');
});

// ---- 翻好一段先顯示（plans/imt-lite-stream-partial.md 第 7 點）----
// 每張號碼牌：前 n 段（照送出的順序）先給譯文
const firstN = (n, attempt = 1, version = 1, tr = (t) => `先:${t}`) => (j) => ({
  attempt, version, items: j.body.items.slice(0, n).map((it) => ({ id: it.id, text: tr(it.text) })),
});
const trCount = (env) => env.dom.document.querySelectorAll('[data-imt-tr]').length;

test('暫時顯示（雙語）：部分結果先插入譯文、取件帶 seen；最終結果取代（不重複插入）；暫時的不算完成', async () => {
  const env = makeEnv({ gmStore: paired(), page: manyPage(3), tickets: 'on' });
  await trigger(env);
  assert.equal(trCount(env), 0);
  env.ts.progress(firstN(1));
  await settle(env);
  assert.equal(nextTr(byId(env, 'm0')).textContent, '先:Short paragraph number 0 here', '第一段先顯示');
  assert.equal(nextTr(byId(env, 'm1')), null, '還沒給的段落不動');
  assert.ok(env.ticketReqs.some((r) => r.path === POLL && r.body.seen), '取件帶 seen');
  assert.equal(env.by('web-batch').length, 0, '暫時的不算這一批完成');
  env.ts.progress(firstN(2, 1, 2));
  await settle(env);
  assert.equal(nextTr(byId(env, 'm0')).textContent, '先:Short paragraph number 0 here', '同一嘗試只增不改');
  assert.equal(nextTr(byId(env, 'm1')).textContent, '先:Short paragraph number 1 here');
  env.ts.finish();
  await settle(env);
  assert.equal(trCount(env), 3, '每段只有一個譯文元素');
  for (let i = 0; i < 3; i++) assert.equal(nextTr(byId(env, `m${i}`)).textContent, `譯:Short paragraph number ${i} here`);
  assert.equal(env.by('web-batch')[0].written, 3);
});

test('暫時顯示：伺服器重寫（attempt 變大）→ 上一次的留著（不閃回原文），新的嘗試寫到同一段才換掉；最後照最終結果', async () => {
  for (const mode of ['dual', 'translation']) {
    const env = makeEnv({ gmStore: paired(), page: manyPage(3), tickets: 'on' });
    await trigger(env, mode === 'dual' ? SETTINGS() : TRANSLATION());
    const shown = (i) => (mode === 'dual' ? (nextTr(byId(env, `m${i}`)) || { textContent: null }).textContent : byId(env, `m${i}`).textContent);
    const orig = (i) => `Short paragraph number ${i} here`;
    env.ts.progress(firstN(2));
    await settle(env);
    assert.equal(shown(0), `先:${orig(0)}`, mode);
    assert.equal(shown(1), `先:${orig(1)}`, mode);
    env.ts.progress(firstN(0, 2, 2));
    await settle(env);
    assert.equal(shown(0), `先:${orig(0)}`, `${mode}：重寫還沒寫到 → 上一次的留著`);
    assert.equal(shown(1), `先:${orig(1)}`, mode);
    env.ts.progress(firstN(1, 2, 3, (t) => `再:${t}`));
    await settle(env);
    assert.equal(shown(0), `再:${orig(0)}`, `${mode}：新的嘗試寫到第一段 → 換掉`);
    assert.equal(shown(1), `先:${orig(1)}`, `${mode}：還沒寫到的第二段留著上一次的`);
    if (mode === 'dual') assert.equal(trCount(env), 2, '換掉不是多插一個');
    env.ts.progress(firstN(1, 2, 4, (t) => `又:${t}`));
    await settle(env);
    assert.equal(shown(0), `再:${orig(0)}`, `${mode}：同一嘗試只增不改`);
    env.ts.finish();
    await settle(env);
    for (let i = 0; i < 3; i++) assert.equal(shown(i), `譯:${orig(i)}`, mode);
    if (mode === 'dual') assert.equal(trCount(env), 3);
  }
});

test('暫時顯示：逾時重試（A7b）→ 等重試期間先顯示的留著；重送的新請求寫到同一段才換；新請求再失敗（略過）→ 收回', async () => {
  for (const mode of ['dual', 'translation']) {
    const env = makeEnv({ gmStore: paired(), page: manyPage(3), tickets: 'on' });
    await trigger(env, mode === 'dual' ? SETTINGS() : TRANSLATION());
    const shown = (i) => (mode === 'dual' ? (nextTr(byId(env, `m${i}`)) || { textContent: null }).textContent : byId(env, `m${i}`).textContent);
    const orig = (i) => `Short paragraph number ${i} here`;
    env.ts.progress(firstN(2));
    await settle(env);
    env.ts.fail({ httpStatus: 504, code: 'TIMEOUT' });
    await settle(env);
    assert.equal(env.by('web-batch').at(-1).action, 'retry');
    assert.equal(shown(0), `先:${orig(0)}`, `${mode}：等重試期間留著（不閃回原文）`);
    assert.equal(shown(1), `先:${orig(1)}`, mode);
    env.clock.runTimers(5000);   // 重試計時器到期 → 新的交件
    await settle(env);
    assert.equal(env.ts.jobs.size, 2, '重試送出新的號碼牌');
    const resent = [...env.ts.jobs.values()][1].body.items.map((it) => it.text);
    assert.deepEqual(resent, [0, 1, 2].map(orig), `${mode}：送出的是原文，不是畫面上的譯文`);
    assert.equal(shown(0), `先:${orig(0)}`, `${mode}：新請求還沒進度 → 舊的留著`);
    env.ts.progress(firstN(1, 1, 1, (t) => `新:${t}`));
    await settle(env);
    assert.equal(shown(0), `新:${orig(0)}`, `${mode}：新請求寫到第一段 → 換掉`);
    assert.equal(shown(1), `先:${orig(1)}`, mode);
    if (mode === 'dual') assert.equal(trCount(env), 2);
    env.ts.fail({ httpStatus: 500, code: 'CLAUDE_EXIT_ERROR' });
    await settle(env);
    for (let i = 0; i < 3; i++) assert.equal(shown(i), mode === 'dual' ? null : orig(i), `${mode}：略過 → 收回、保留原文`);
    assert.equal(trCount(env), 0);
  }
});

test('暫時顯示：整批不是 JSON 拆成單段重送（A7b）→ 拆批期間先顯示的留著、送出的是原文；單段結果回來換成最終譯文', async () => {
  for (const mode of ['dual', 'translation']) {
    const env = makeEnv({ gmStore: paired(), page: manyPage(3), tickets: 'on' });
    await trigger(env, mode === 'dual' ? SETTINGS() : TRANSLATION());
    const shown = (i) => (mode === 'dual' ? (nextTr(byId(env, `m${i}`)) || { textContent: null }).textContent : byId(env, `m${i}`).textContent);
    const orig = (i) => `Short paragraph number ${i} here`;
    env.ts.progress(firstN(2));
    await settle(env);
    env.ts.fail({ httpStatus: 502, code: 'INVALID_MODEL_JSON' });
    await settle(env);
    assert.deepEqual(env.by('web-batch').filter((b) => b.action === 'split').map((b) => b.splitCount), [3], mode);
    assert.equal(shown(0), `先:${orig(0)}`, `${mode}：拆批期間留著`);
    assert.equal(shown(1), `先:${orig(1)}`, mode);
    assert.equal(shown(2), mode === 'dual' ? null : orig(2), mode);
    const singles = () => [...env.ts.jobs.values()].slice(1).map((j) => j.body.items.map((it) => it.text));
    assert.deepEqual(singles(), [[orig(0)], [orig(1)]], `${mode}：單段送的是原文（同時最多 2 筆在途）`);
    env.ts.finish();
    await settle(env);
    env.ts.finish();
    await settle(env);
    assert.deepEqual(singles(), [[orig(0)], [orig(1)], [orig(2)]], mode);
    for (let i = 0; i < 3; i++) assert.equal(shown(i), `譯:${orig(i)}`, mode);
    if (mode === 'dual') assert.equal(trCount(env), 3, '每段只有一個譯文元素');
  }
});

test('暫時顯示：轉交中（等重試）遇到停止（401）、切換顯示方式、站內換頁 → 都收回', async () => {
  // 停止：重送的新請求回 401 → halt 收回（轉交過來的、已歸新請求的都收）
  const st = makeEnv({ gmStore: paired(), page: manyPage(3), tickets: 'on' });
  await trigger(st);
  st.ts.progress(firstN(2));
  await settle(st);
  st.ts.fail({ httpStatus: 504, code: 'TIMEOUT' });
  await settle(st);
  assert.equal(trCount(st), 2, '前提：轉交中');
  st.clock.runTimers(5000);
  await settle(st);
  st.ts.fail({ httpStatus: 401, code: 'UNAUTHORIZED' });
  await settle(st);
  assert.equal(st.by('web-stop').length, 1, '前提：停止');
  assert.equal(trCount(st), 0, '停止：轉交的譯文收回');

  // 切換顯示方式：等重試期間切到僅譯文 → 轉交的雙語譯文收回、原文不動
  const md = makeEnv({ gmStore: paired(), page: manyPage(3), tickets: 'on' });
  await trigger(md);
  md.ts.progress(firstN(2));
  await settle(md);
  md.ts.fail({ httpStatus: 504, code: 'TIMEOUT' });
  await settle(md);
  assert.equal(trCount(md), 2, '前提：轉交中');
  ballClick(md);
  tap(seg(md, 'mode', 'translation'));
  reply(lastQuick(md), 200, quickOk({ general: { displayMode: 'translation' } }));
  await settle(md);
  assert.equal(trCount(md), 0, '切換顯示方式：轉交的譯文收回');
  assert.equal(byId(md, 'm0').textContent, 'Short paragraph number 0 here', '原文不動（還沒有新的譯文）');

  // 站內換頁（連續翻譯關）：等重試期間 pushState 換頁 → 還原，轉交的收回
  const nv = makeEnv({ gmStore: paired(), page: manyPage(3), tickets: 'on' });
  const before = pageSnap(nv);
  await trigger(nv, SETTINGS({ webpage: { continuous: false } }));
  nv.ts.progress(firstN(2));
  await settle(nv);
  nv.ts.fail({ httpStatus: 504, code: 'TIMEOUT' });
  await settle(nv);
  assert.equal(trCount(nv), 2, '前提：轉交中');
  nv.loc.href = 'https://example.com/next';
  nv.loc.pathname = '/next';
  nv.clock.runTimers(5000);   // 重試送出（pushState 不發事件；結果回來寫入前核對時發現換頁）
  await settle(nv);
  nv.ts.finish();
  await settle(nv);
  assert.equal(nv.by('web-nav').length, 1, '前提：發現換頁');
  assert.equal(trCount(nv), 0, '換頁：轉交的譯文收回');
  assert.equal(pageSnap(nv), before, '頁面回到翻譯前');
});

test('暫時顯示：轉交中（僅譯文、原地換字）段落被移出頁面 → 原文放回、不留譯文；重試的那一筆不含它', async () => {
  const env = makeEnv({ gmStore: paired(), page: manyPage(3), tickets: 'on' });
  await trigger(env, TRANSLATION());
  env.ts.progress(firstN(2));
  await settle(env);
  env.ts.fail({ httpStatus: 504, code: 'TIMEOUT' });
  await settle(env);
  const p0 = byId(env, 'm0');
  assert.equal(p0.textContent, '先:Short paragraph number 0 here', '前提：轉交中、原地換字');
  const parent = p0.parentNode;
  parent.removeChild(p0);
  env.clock.runTimers(5000);   // 重試到期：m0 不在頁面上
  await settle(env);
  assert.equal(p0.textContent, 'Short paragraph number 0 here', '原文放回（不留未驗證的譯文）');
  const resent = [...env.ts.jobs.values()][1].body.items.map((it) => it.text);
  assert.ok(!resent.includes('Short paragraph number 0 here'), '重試的那一筆不含不在頁面上的段落');
  assert.ok(resent.includes('Short paragraph number 1 here'));
});

test('暫時顯示：A 批等重試（轉交中）時 B 批遇到 401 停止 → A 的轉交譯文也收回', async () => {
  const env = makeEnv({ gmStore: paired(), page: manyPage(10), tickets: 'on' });
  await trigger(env, SETTINGS({ webpage: { translateToBottom: true } }));
  const [a, b] = [...env.ts.jobs.values()];
  assert.ok(a && b, '前提：兩批');
  env.ts.progress(firstN(1));
  await settle(env);
  assert.equal(trCount(env), 2, '前提：兩批各先顯示一段');
  a.state = 'error';
  a.error = { httpStatus: 504, code: 'TIMEOUT' };
  env.ts.progress(() => undefined);
  await settle(env);
  assert.equal(trCount(env), 2, '前提：A 轉交中（等重試）');
  b.state = 'error';
  b.error = { httpStatus: 401, code: 'UNAUTHORIZED' };
  env.ts.progress(() => undefined);
  await settle(env);
  assert.equal(env.by('web-stop').length, 1, '前提：停止');
  assert.equal(trCount(env), 0, '停止：不在任何在途請求裡的轉交譯文也收回');
});

test('暫時顯示：轉交中按還原 → 收回、頁面和翻譯前一樣；拆批時網頁改了那段 → 送新的原文、舊譯文收掉', async () => {
  const env = makeEnv({ gmStore: paired(), page: manyPage(3), tickets: 'on' });
  const before = pageSnap(env);
  await trigger(env);
  env.ts.progress(firstN(2));
  await settle(env);
  env.ts.fail({ httpStatus: 504, code: 'TIMEOUT' });
  await settle(env);
  assert.equal(trCount(env), 2, '前提：轉交中');
  click(env);   // 還原
  await settle(env);
  assert.equal(trCount(env), 0);
  assert.equal(pageSnap(env), before, '還原後和觸發前一模一樣');

  const ch = makeEnv({ gmStore: paired(), page: manyPage(3), tickets: 'on' });
  await trigger(ch);
  ch.ts.progress(firstN(2));
  await settle(ch);
  byId(ch, 'm0').childNodes[0].nodeValue = 'Changed paragraph zero text';
  ch.ts.fail({ httpStatus: 502, code: 'INVALID_MODEL_JSON' });
  await settle(ch);
  assert.equal(nextTr(byId(ch, 'm0')), null, '內容變了：舊的暫時譯文收掉');
  assert.equal(nextTr(byId(ch, 'm1')).textContent, '先:Short paragraph number 1 here', '沒變的段落照樣轉交');
  for (let i = 0; i < 3; i++) { ch.ts.finish(); await settle(ch); }
  const sent = [...ch.ts.jobs.values()].slice(1).flatMap((j) => j.body.items.map((it) => it.text));
  assert.ok(sent.includes('Changed paragraph zero text'), '送新的原文');
  assert.ok(!sent.some((t) => t.startsWith('先:')), '不把譯文當原文送');
  assert.equal(nextTr(byId(ch, 'm0')).textContent, '譯:Changed paragraph zero text');
});

test('暫時顯示：退避中（轉交、計時器還沒到）遇到每頁用量暫停 → 也收回', async () => {
  const page = (h, dom) => {
    const main = h('main', {});
    for (let i = 0; i < 140; i++) main.appendChild(h('p', { id: `b${i}` }, `Paragraph ${String(i).padStart(3, '0')} ${'word '.repeat(150)}`));
    dom.body.appendChild(main);
  };
  const env = makeEnv({ gmStore: paired(), page, tickets: 'on' });
  await trigger(env, SETTINGS({ webpage: { translateToBottom: true } }));
  const first = [...env.ts.jobs.values()][0];
  env.ts.progress((j) => (j === first ? firstN(2)(j) : undefined));
  await settle(env);
  assert.ok(nextTr(byId(env, 'b0')), '前提：第一批先顯示了');
  first.state = 'error';
  first.error = { httpStatus: 503, code: 'QUEUE_FULL' };   // 退避（計時器不跑 → 一直在等）
  env.ts.progress(() => undefined);
  await settle(env);
  assert.equal(env.by('web-batch').at(-1).action, 'backoff');
  assert.ok(nextTr(byId(env, 'b0')), '前提：退避中轉交');
  for (let i = 0; i < 200 && !env.by('web-budget').length; i++) { env.ts.finish(); await settle(env); }
  assert.ok(env.by('web-budget').length, '前提：已暫停');
  assert.equal(nextTr(byId(env, 'b0')), null, '暫停：退避中的轉交譯文收回');
});

test('暫時顯示：轉交中遇到每頁用量暫停 → 收回（失敗請求留下的未驗證譯文不能看起來像翻完的）', async () => {
  const page = (h, dom) => {
    const main = h('main', {});
    for (let i = 0; i < 140; i++) main.appendChild(h('p', { id: `b${i}` }, `Paragraph ${String(i).padStart(3, '0')} ${'word '.repeat(150)}`));
    dom.body.appendChild(main);
  };
  const env = makeEnv({ gmStore: paired(), page, tickets: 'on' });
  await trigger(env, SETTINGS({ webpage: { translateToBottom: true } }));
  const first = [...env.ts.jobs.values()][0];
  assert.equal(first.body.items.length, 2, '前提：2 段一批');
  for (let i = 0; i < 200 && !env.by('web-budget').length; i++) {
    first.state = 'frozen';   // finish 只結束 pending 的；第一批的取件照舊回 pending
    env.ts.finish();
    first.state = 'pending';
    await settle(env);
  }
  assert.ok(env.by('web-budget').length, `前提：已暫停（jobs=${env.ts.jobs.size}）`);
  env.ts.progress((j) => (j === first ? firstN(2)(j) : undefined));
  await settle(env);
  assert.ok(nextTr(byId(env, 'b0')), '前提：第一批先顯示了');
  first.state = 'error';
  first.error = { httpStatus: 502, code: 'INVALID_MODEL_JSON' };
  env.ts.progress(() => undefined);
  await settle(env);
  assert.deepEqual(env.by('web-batch').filter((b) => b.action === 'split').map((b) => b.splitCount), [2]);
  assert.equal(nextTr(byId(env, 'b0')), null, '暫停中：拆出來的單段不送，轉交的譯文收回');
  assert.equal(nextTr(byId(env, 'b1')), null);
});

test('暫時顯示：號碼牌失效（unknown）重新交件 → 舊號碼牌先顯示的留著，新號碼牌寫到同一段才換', async () => {
  const env = makeEnv({ gmStore: paired(), page: manyPage(3), tickets: 'on' });
  await trigger(env);
  env.ts.progress(firstN(2));
  await settle(env);
  assert.equal(trCount(env), 2);
  for (const j of env.ts.jobs.values()) j.state = 'dropped';   // 伺服器忘了這張號碼牌（重啟、過期）
  env.ts.progress(() => undefined);   // 叫醒掛著的取件 → unknown
  await settle(env);
  assert.equal(env.ts.jobs.size, 2, '重新交件');
  assert.equal(trCount(env), 2, '舊號碼牌先顯示的留著（不閃回原文），等新號碼牌寫到同一段才換');
  env.ts.progress(firstN(1, 1, 1, (t) => `新:${t}`));
  await settle(env);
  assert.equal(trCount(env), 2);
  assert.equal(nextTr(byId(env, 'm0')).textContent, '新:Short paragraph number 0 here', '新號碼牌的嘗試編號不同 → 換掉');
  assert.equal(nextTr(byId(env, 'm1')).textContent, '先:Short paragraph number 1 here');
  env.ts.finish();
  await settle(env);
  assert.equal(trCount(env), 3);
});

test('暫時顯示：還原、切換顯示方式時收回；僅譯文模式原地換字、收回後原文放回', async () => {
  const env = makeEnv({ gmStore: paired(), page: manyPage(3), tickets: 'on' });
  const before = pageSnap(env);
  await trigger(env);
  env.ts.progress(firstN(2));
  await settle(env);
  assert.equal(trCount(env), 2);
  click(env);   // 還原
  await settle(env);
  assert.equal(trCount(env), 0);
  assert.equal(pageSnap(env), before, '還原後和觸發前一模一樣');

  const tr = makeEnv({ gmStore: paired(), page: manyPage(3), tickets: 'on' });
  const before2 = snap(tr.dom.body);
  await trigger(tr, TRANSLATION());
  tr.ts.progress(firstN(1));
  await settle(tr);
  assert.equal(byId(tr, 'm0').textContent, '先:Short paragraph number 0 here', '僅譯文：原地換字');
  tr.ts.fail({ httpStatus: 500, code: 'CLAUDE_EXIT_ERROR' });
  await settle(tr);
  assert.equal(byId(tr, 'm0').textContent, 'Short paragraph number 0 here', '失敗：原文放回');
  assert.equal(snap(tr.dom.body), before2, '正文和送出前一模一樣（樣式表留在 head）');
});

test('Google 翻譯引擎連不上（GOOGLE_UNAVAILABLE）→ 停下並提示可換回 Claude（不自動改用別的引擎）', async () => {
  const env = makeEnv({ gmStore: paired(), page: manyPage(3) });
  await trigger(env);
  reply(env.live()[0], 502, { error: { code: 'GOOGLE_UNAVAILABLE', message: 'x' } });
  await settle(env);
  assert.deepEqual(env.by('web-stop').map((d) => d.reason), ['google']);
  assert.equal(bubbleText(env), 'Google Translate is unavailable right now. You can switch back to Claude on the Models page in settings.');
  assert.equal(env.live().length, 0, '不再送');
});

test('伺服器回報逾時（504／TIMEOUT）重試 1 次；佇列滿（QUEUE_FULL）退避後重送；再失敗就跳過該批、保留原文', async () => {
  const env = makeEnv({ gmStore: paired(), page: manyPage(3) });
  await trigger(env);
  const r1 = env.live()[0];
  reply(r1, 504, { error: { code: 'TIMEOUT', message: 'x' } });
  await settle(env);
  assert.equal(env.live().length, 0, '等 3 秒再重試');
  env.clock.runTimers(3000);
  await settle(env);
  const r2 = env.live();
  assert.equal(r2.length, 1, '重送一次');
  assert.deepEqual(r2[0].body.items, r1.body.items);
  reply(r2[0], 504, { error: { code: 'TIMEOUT', message: 'x' } });
  await settle(env);
  env.clock.runTimers(60000);
  await settle(env);
  assert.equal(env.live().length, 0, '第二次逾時不再重試');
  assert.equal(env.dom.document.querySelectorAll('[data-imt-tr]').length, 0, '保留原文');
  assert.deepEqual(env.by('web-batch').map((b) => b.action), ['retry', 'skip']);

  const q = makeEnv({ gmStore: paired(), page: manyPage(3) });
  await trigger(q);
  reply(q.live()[0], 503, { error: { code: 'QUEUE_FULL', message: 'x' } });
  await settle(q);
  q.clock.runTimers(3000);
  await settle(q);
  assert.equal(q.live().length, 0, '退避至少 5 秒');
  q.clock.runTimers(6000);
  await settle(q);
  assert.equal(q.live().length, 1, '退避後重送');
  await answerAll(q);
  assert.equal(q.dom.document.querySelectorAll('[data-imt-tr]').length, 3);
});

test('每頁用量上限：剛好超過但已全部送完 → 點一下是還原（不是「繼續」）；停止後換頁不會自己重新開始', async () => {
  const page = (h, dom) => {
    const main = h('main', {});
    for (let i = 0; i < 26; i++) main.appendChild(h('p', {}, `Paragraph ${String(i).padStart(2, '0')} ${'word '.repeat(779)}`));
    dom.body.appendChild(main);
  };
  const env = makeEnv({ gmStore: paired(), page });
  await trigger(env, SETTINGS({ webpage: { translateToBottom: true } }));
  await answerAll(env);
  assert.equal(env.syncs().length, 26, '全部送完（最後一批讓累計超過上限）');
  assert.equal(env.by('web-budget').length, 0, '沒有段落被擋下來：不提示');
  click(env);
  assert.equal(env.dom.document.querySelectorAll('[data-imt-tr]').length, 0, '點一下＝還原');

  const old = makeEnv({ gmStore: paired(), page: articlePage });
  await trigger(old);
  reply(old.live()[0], 404, { error: { code: 'NOT_FOUND', message: 'x' } });
  await settle(old);
  assert.deepEqual(old.by('web-stop').map((d) => d.reason), ['outdated']);
  const n = old.requests.length + old.ticketReqs.length;
  old.loc.href = 'https://example.com/next';
  old.loc.pathname = '/next';
  old.win.fire('popstate');
  old.dom.document.querySelector('main').appendChild(old.h('p', {}, 'New page paragraph text'));
  await settle(old);
  assert.equal(old.requests.length + old.ticketReqs.length, n, '停止後換頁：0 筆新請求');
  assert.equal(old.by('web-nav').length, 0);
});

// ---------------------------------------------------------------------------
// 審查修正（5 條）：隱藏的 main、取文字也套地標排除、重試走排程器、純文字後續填入、Alt+A 自動重複
// ---------------------------------------------------------------------------

const sentTexts = (env) => env.syncs().flatMap((r) => r.body.items.map((it) => it.text));

test('findMain：藏起來的 main（自己 hidden／在 display:none 容器裡）跳過，取第一個看得到的 main；都藏起來就照「沒有 main」整頁掃', async () => {
  const page = (h, dom) => {
    dom.html.setAttribute('lang', 'en');
    dom.body.appendChild(h('div', { css: { display: 'none' } }, h('main', {}, h('p', {}, 'HIDDEN_MAIN_ONE text here'))));
    dom.body.appendChild(h('main', { hidden: '' }, h('p', {}, 'HIDDEN_MAIN_TWO text here')));
    dom.body.appendChild(h('main', {}, h('p', { id: 'vis' }, 'Visible main paragraph text')));
  };
  const env = makeEnv({ gmStore: paired(), page });
  await trigger(env);
  const all = sentTexts(env).join('\n');
  assert.ok(!all.includes('HIDDEN_MAIN'), `藏起來的 main 不送：${all}`);
  assert.deepEqual(sentTexts(env), ['Visible main paragraph text'], '只送看得到的 main');

  const none = makeEnv({ gmStore: paired(), page: (h, dom) => {
    dom.html.setAttribute('lang', 'en');
    dom.body.appendChild(h('main', { 'aria-hidden': 'true' }, h('p', {}, 'HIDDEN_MAIN_THREE text here')));
    dom.body.appendChild(h('div', {}, h('p', {}, 'Body level paragraph text')));
  } });
  await trigger(none);
  assert.deepEqual(sentTexts(none), ['Body level paragraph text'], '沒有合格的 main：整頁掃（仍跳過藏起來的）');
});

test('extractPara 也套地標排除：<div>文章開頭<nav>帳號選單</nav></div> 在主要內容範圍不送 nav 的字；「網頁全部區域」照該範圍規則整段送', async () => {
  // 0.15.0：地標元素設成 display:inline（區塊系 display 的兄弟會依步驟 6 各自成段，這裡只測地標排除）
  const IN = { css: { display: 'inline' } };
  const page = (h, dom) => {
    dom.html.setAttribute('lang', 'en');
    dom.body.appendChild(h('main', {},
      h('div', { id: 'lead' }, 'Article opening words ', h('nav', IN, 'ACCOUNT_MENU link')),
      h('div', { id: 'side' }, 'Paragraph with aside ', h('aside', IN, 'SIDEBAR_NOTE text')),
    ));
    // 沒有 sectioning 祖先的 header 是整頁頁首；在 article 裡的不是
    dom.body.appendChild(h('div', { id: 'top' }, 'Top level lead text ', h('header', IN, 'PAGE_HEADER words')));
    dom.body.appendChild(h('article', {}, h('div', { id: 'art' }, 'Article lead text ', h('header', IN, 'Article header words'))));
  };
  const env = makeEnv({ gmStore: paired(), page });
  await trigger(env);
  const texts = sentTexts(env);
  assert.ok(texts.includes('Article opening words'), `主要內容：nav 的字不取：${JSON.stringify(texts)}`);
  assert.ok(texts.includes('Paragraph with aside'), 'scope main：aside 的字不取');
  assert.ok(!texts.join('\n').includes('ACCOUNT_MENU') && !texts.join('\n').includes('SIDEBAR_NOTE'));
  await answerAll(env);
  assert.equal(nextTr(byId(env, 'lead')).textContent, '譯:Article opening words', '寫回前的核對用同一套規則（不會一直重翻）');
  assert.equal(env.syncs().length, 1, '沒有因核對不一致而重送');

  // 網頁全部區域：nav／header 都不是地標（照該範圍的規則）
  const all = makeEnv({ gmStore: paired(), page });
  await trigger(all, SETTINGS({ webpage: { scope: 'all' } }));
  const t2 = sentTexts(all);
  assert.ok(t2.includes('Article opening words ACCOUNT_MENU link'), JSON.stringify(t2));
  assert.ok(t2.includes('Top level lead text PAGE_HEADER words'));
  // 主要內容＋側欄（沒有 main 的頁面）：header 只有在 sectioning 祖先裡才取
  const side = makeEnv({ gmStore: paired(), page: (h, dom) => {
    dom.html.setAttribute('lang', 'en');
    dom.body.appendChild(h('div', {}, 'Top level lead text ', h('header', IN, 'PAGE_HEADER words')));
    dom.body.appendChild(h('article', {}, h('div', {}, 'Article lead text ', h('header', IN, 'Article header words'))));
    dom.body.appendChild(h('div', {}, 'Lead with sidebar ', h('aside', IN, 'Sidebar words')));
  } });
  await trigger(side, SETTINGS({ webpage: { scope: 'main-and-sidebar' } }));
  const t3 = sentTexts(side);
  assert.ok(t3.includes('Top level lead text'), `整頁頁首不取：${JSON.stringify(t3)}`);
  assert.ok(t3.includes('Article lead text Article header words'), 'article 裡的 header 照取');
  assert.ok(t3.includes('Lead with sidebar Sidebar words'), '含側欄：aside 照取');
});

test('重試走排程器 (a)：一批逾時待重試、期間其他批補滿在飛上限 → 重試到期不超過上限，有空位才送；重試次數保留', async () => {
  const env = makeEnv({ gmStore: paired(), page: manyPage(80) });
  await trigger(env);
  let live = env.live();
  assert.equal(live.length, 2, '同步送法：在飛上限 2');
  const [a, b] = live;
  reply(a, 504, { error: { code: 'TIMEOUT', message: 'x' } });
  await settle(env);
  reply(b, 200, echo(b));   // 這批回來 → pump 補滿兩個空位
  await settle(env);
  live = env.live();
  assert.equal(live.length, 2, '其他批補滿在飛上限');
  env.clock.runTimers(3000);   // 重試到期
  await settle(env);
  assert.ok(env.live().length <= 2, `重試到期不超過上限：在飛 ${env.live().length}`);
  assert.ok(!env.live().some((r) => r.body.items[0].id === a.body.items[0].id), '還沒有空位：重試還沒送');
  reply(live[0], 200, echo(live[0]));   // 空出一個位子
  await settle(env);
  const retried = env.live().filter((r) => r.body.items[0].id === a.body.items[0].id);
  assert.equal(retried.length, 1, '有空位才送重試');
  assert.deepEqual(retried[0].body.items, a.body.items);
  assert.ok(env.live().length <= 2);
  reply(retried[0], 504, { error: { code: 'TIMEOUT', message: 'x' } });   // 已重試過一次：不再重試
  await settle(env);
  assert.deepEqual(env.by('web-batch').filter((d) => d.ok === false).map((d) => d.action), ['retry', 'skip']);
});

test('重試走排程器 (b)：每頁用量上限暫停期間重試不送出；使用者再點繼續後才送', async () => {
  const big = (h, dom) => {
    const main = h('main', {});
    for (let i = 0; i < 30; i++) main.appendChild(h('p', {}, `Paragraph ${String(i).padStart(2, '0')} ${'word '.repeat(779)}`));
    dom.body.appendChild(main);
  };
  const env = makeEnv({ gmStore: paired(), page: big });
  await trigger(env, SETTINGS({ webpage: { translateToBottom: true } }));
  const failed = env.live()[0];
  reply(failed, 504, { error: { code: 'TIMEOUT', message: 'x' } });
  await settle(env);
  await answerAll(env);   // 其他批送到用量上限暫停
  assert.equal(env.by('web-budget')[0].paused, true, '已暫停');
  const n = env.syncs().length;
  env.clock.runTimers(3000);   // 重試到期
  await settle(env);
  assert.equal(env.syncs().length, n, '暫停期間重試不送出');
  click(env);   // 繼續
  await settle(env);
  const next = env.live();
  assert.ok(next.length >= 1, '繼續後送出');
  assert.deepEqual(next[0].body.items, failed.body.items, '重試的那批先送');
});

test('純文字的後續填入：原本空的 <p> 被 textContent 填上外文 → 送去翻並插入；改既有空白文字節點也算；被排除區域（nav）裡的不送', async () => {
  const page = (h, dom) => {
    dom.html.setAttribute('lang', 'en');
    dom.body.appendChild(h('main', {},
      h('p', { id: 'p0' }, 'Existing paragraph text here'),
      h('p', { id: 'empty' }),
      h('p', { id: 'ws' }, '   '),
      h('nav', {}, h('p', { id: 'navp' })),
    ));
  };
  const env = makeEnv({ gmStore: paired(), page });
  await trigger(env);
  await answerAll(env);
  const n = env.syncs().length;
  byId(env, 'empty').textContent = 'Filled in later by the site';
  byId(env, 'ws').childNodes[0].nodeValue = 'Whitespace node replaced later';
  byId(env, 'navp').textContent = 'NAV_FILLED account menu';
  await settle(env);
  env.ioFire();   // 捲到
  await settle(env);
  const texts = env.syncs().slice(n).flatMap((r) => r.body.items.map((it) => it.text));
  assert.ok(texts.includes('Filled in later by the site'), `填入的 <p> 送去翻：${JSON.stringify(texts)}`);
  assert.ok(texts.includes('Whitespace node replaced later'), '改既有文字節點也送');
  assert.ok(!texts.join('\n').includes('NAV_FILLED'), '被排除區域不送');
  await answerAll(env);
  assert.equal(nextTr(byId(env, 'empty')).textContent, '譯:Filled in later by the site');
  assert.ok(nextTr(byId(env, 'ws')));
  assert.equal(nextTr(byId(env, 'navp')), null);
});

test('按住 Alt+A（鍵盤自動重複 repeat: true）只切換一次', async () => {
  const env = makeEnv({ gmStore: paired(), page: articlePage });
  const key = (repeat) => env.win.fire('keydown', {
    isTrusted: true, altKey: true, ctrlKey: false, metaKey: false, shiftKey: false, code: 'KeyA', key: 'a', repeat,
    target: env.dom.body, preventDefault() {},
  });
  key(false);
  for (let i = 0; i < 4; i++) key(true);
  assert.equal(env.by('web-trigger').length, 1, '只觸發一次');
  assert.equal(settingsReqs(env).length, 1);
  assert.deepEqual(env.by('web-restore'), [], '沒有被重複鍵切回原文');
  reply(settingsReqs(env)[0], 200, SETTINGS());
  await settle(env);
  await answerAll(env);
  assert.ok(nextTr(byId(env, 'p1')), '照常翻譯');
  for (let i = 0; i < 3; i++) key(true);
  assert.ok(nextTr(byId(env, 'p1')), '翻好後的重複鍵也不切換');
});

// ---------------------------------------------------------------------------
// 驗收修正（2 條）：body／<html> 本身被藏起來、排隊中的重試在段落被移除後送出
// ---------------------------------------------------------------------------

test('body 或 <html> 本身被藏起來（display:none／hidden／aria-hidden）：有 main、沒有 main 都不送任何段落；兩者正常時照常送', async () => {
  const withMain = (hide) => (h, dom) => {
    dom.html.setAttribute('lang', 'en');
    hide(dom);
    dom.body.appendChild(h('main', {}, h('p', {}, 'HIDDEN_PAGE main paragraph text')));
  };
  const noMain = (hide) => (h, dom) => {
    dom.html.setAttribute('lang', 'en');
    hide(dom);
    dom.body.appendChild(h('div', {}, h('p', {}, 'HIDDEN_PAGE body paragraph text')));
  };
  const hides = {
    'body display:none': (dom) => { dom.body.css.display = 'none'; },
    'body hidden': (dom) => { dom.body.setAttribute('hidden', ''); },
    'html display:none': (dom) => { dom.html.css.display = 'none'; },
    'html aria-hidden': (dom) => { dom.html.setAttribute('aria-hidden', 'true'); },
  };
  for (const [name, hide] of Object.entries(hides)) {
    for (const [kind, page] of [['有 main', withMain(hide)], ['沒有 main', noMain(hide)]]) {
      const env = makeEnv({ gmStore: paired(), page });
      await trigger(env);
      assert.deepEqual(sentTexts(env), [], `${name}／${kind}：不送任何段落`);
      assert.equal(env.ticketReqs.length, 0, `${name}／${kind}：也沒有交件請求`);
    }
  }
  // 兩者都正常：照常送（有 main、沒有 main 都一樣）
  const okMain = makeEnv({ gmStore: paired(), page: withMain(() => {}) });
  await trigger(okMain);
  assert.deepEqual(sentTexts(okMain), ['HIDDEN_PAGE main paragraph text']);
  const okBody = makeEnv({ gmStore: paired(), page: noMain(() => {}) });
  await trigger(okBody);
  assert.deepEqual(sentTexts(okBody), ['HIDDEN_PAGE body paragraph text']);
  // 只擋「看不到」：<html translate="no"> 的頁面維持原本的行為（照常送）
  const noTr = makeEnv({ gmStore: paired(), page: withMain((dom) => { dom.html.setAttribute('translate', 'no'); }) });
  await trigger(noTr);
  assert.deepEqual(sentTexts(noTr), ['HIDDEN_PAGE main paragraph text']);
});

test('排隊中的重試：重試到期時名額全滿 → 段落被移除 → 在飛請求先完成（變動合併 250ms 之前）→ 被移除段落的字不送，同批其他段落照送', async () => {
  const env = makeEnv({ gmStore: paired(), page: manyPage(80) });
  await trigger(env);
  let live = env.live();
  assert.equal(live.length, 2, '同步送法：在飛上限 2');
  const [a, b] = live;
  assert.ok(a.body.items.length >= 2, `重試批至少 2 段：${a.body.items.length}`);
  reply(a, 504, { error: { code: 'TIMEOUT', message: 'x' } });
  await settle(env);
  reply(b, 200, echo(b));   // 其他批補滿在飛上限
  await settle(env);
  live = env.live();
  assert.equal(live.length, 2, '名額全滿');
  env.clock.runTimers(3000);   // 重試到期：名額滿，回到佇列
  await settle(env);
  assert.ok(!env.live().some((r) => r.body.items[0].id === a.body.items[0].id), '重試還在佇列');
  const [gone, ...kept] = a.body.items;
  const n = /number (\d+) here/.exec(gone.text)[1];
  byId(env, `m${n}`).remove();   // 段落被移除；變動通知要等 250ms 合併
  reply(live[0], 200, echo(live[0]));   // 在飛請求先完成 → pump 取出重試批
  await flush();
  await flush();
  assert.ok([...env.clock.timers.values()].some((t) => t.ms === 250), '變動合併（250ms）還沒跑');
  const retried = env.live().filter((r) => r.body.items.some((it) => kept.some((k) => k.id === it.id)));
  assert.equal(retried.length, 1, '同批還在頁面上的段落照常送出');
  assert.deepEqual(retried[0].body.items.map((it) => it.text), kept.map((it) => it.text));
  const all = env.syncs().slice(2).flatMap((r) => r.body.items.map((it) => it.text));
  assert.ok(!all.includes(gone.text), `被移除段落的字不送：${gone.text}`);
});

// ---------------------------------------------------------------------------
// 最後驗收修正（2 點）：整頁被藏不被別的排除原因蓋掉、被拿掉又放回的段落不卡在排隊中
// ---------------------------------------------------------------------------

test('body／<html> 同時有 translate="no"（或 .notranslate）和「藏起來」：仍不送任何段落；只標 translate="no" 沒藏的照常送', async () => {
  const page = (mark) => (h, dom) => {
    dom.html.setAttribute('lang', 'en');
    mark(dom);
    dom.body.appendChild(h('main', {}, h('p', {}, 'MASKED_HIDDEN main paragraph text')));
  };
  const cases = {
    'html translate=no＋display:none': (dom) => { dom.html.setAttribute('translate', 'no'); dom.html.css.display = 'none'; },
    'html .notranslate＋visibility:hidden': (dom) => { dom.html.classList.add('notranslate'); dom.html.css.visibility = 'hidden'; },
    'body translate=no＋hidden': (dom) => { dom.body.setAttribute('translate', 'no'); dom.body.setAttribute('hidden', ''); },
    'body .notranslate＋aria-hidden': (dom) => { dom.body.classList.add('notranslate'); dom.body.setAttribute('aria-hidden', 'true'); },
  };
  for (const [name, mark] of Object.entries(cases)) {
    const env = makeEnv({ gmStore: paired(), page: page(mark) });
    await trigger(env);
    assert.deepEqual(sentTexts(env), [], `${name}：不送任何段落`);
  }
  for (const mark of [(dom) => dom.html.setAttribute('translate', 'no'), (dom) => dom.body.classList.add('notranslate')]) {
    const env = makeEnv({ gmStore: paired(), page: page(mark) });
    await trigger(env);
    assert.deepEqual(sentTexts(env), ['MASKED_HIDDEN main paragraph text'], '只標不翻譯、沒藏：照常送');
  }
});

test('被 pump 濾掉的段落在變動合併前被原樣放回：之後捲到仍會送去翻並寫回（不卡在排隊中）', async () => {
  const env = makeEnv({ gmStore: paired(), page: manyPage(80) });
  await trigger(env);
  let live = env.live();
  const [a, b] = live;
  reply(a, 504, { error: { code: 'TIMEOUT', message: 'x' } });
  await settle(env);
  reply(b, 200, echo(b));
  await settle(env);
  live = env.live();
  assert.equal(live.length, 2, '名額全滿');
  env.clock.runTimers(3000);   // 重試到期：回到佇列
  await settle(env);
  const gone = a.body.items[0];
  const el = byId(env, `m${/number (\d+) here/.exec(gone.text)[1]}`);
  const parent = el.parentNode;
  const next = el.nextSibling;
  el.remove();
  reply(live[0], 200, echo(live[0]));   // pump 取出重試批：這段不在頁面上，被濾掉
  await flush();
  await flush();
  assert.ok(!env.syncs().some((r) => r.body.items.some((it) => it.text === gone.text && r !== a)), '不在頁面上時不送');
  parent.insertBefore(el, next);   // 250ms 合併之前原樣放回（文字沒變）
  assert.ok([...env.clock.timers.values()].some((t) => t.ms === 250), '變動合併還沒跑');
  await settle(env);   // 變動合併
  env.ioFire((x) => x === el);   // 捲到
  await settle(env);
  await answerAll(env);   // 在飛名額空出來後送出
  const sent = env.syncs().filter((r) => r !== a && r.body.items.some((it) => it.text === gone.text));
  assert.equal(sent.length, 1, `放回的段落再送一次：${sent.length}`);
  assert.equal(nextTr(el) && nextTr(el).textContent, `譯:${gone.text}`, '寫回譯文');
});

test('重試計時器到期那一刻段落不在頁面上、在變動合併前被原樣放回：之後捲到仍會送去翻並寫回（不卡在等待重試）', async () => {
  const env = makeEnv({ gmStore: paired(), page: manyPage(80) });
  await trigger(env);
  const [a] = env.live();
  reply(a, 504, { error: { code: 'TIMEOUT', message: 'x' } });
  await settle(env);
  const gone = a.body.items[0];
  const el = byId(env, `m${/number (\d+) here/.exec(gone.text)[1]}`);
  const parent = el.parentNode;
  const next = el.nextSibling;
  el.remove();
  env.clock.runTimers(3000);   // 重試到期：這段不在頁面上（變動通知的 250ms 計時器要等微任務後才設）
  parent.insertBefore(el, next);   // 原樣放回
  await settle(env);
  env.ioFire((x) => x === el);   // 捲到
  await settle(env);
  await answerAll(env);
  const sent = env.syncs().filter((r) => r !== a && r.body.items.some((it) => it.text === gone.text));
  assert.equal(sent.length, 1, `放回的段落再送一次：${sent.length}`);
  assert.equal(nextTr(el) && nextTr(el).textContent, `譯:${gone.text}`, '寫回譯文');
});

// ---------------------------------------------------------------------------
// 「不在頁面上」改成保留登記、狀態改回閒置：有登記的祖先不擋
// ---------------------------------------------------------------------------

test('巢狀清單裡的段落被 pump 濾掉後原樣放回：外層 <li> 有登記也不擋，捲到仍會送去翻並寫回', async () => {
  const page = (h, dom) => {
    dom.html.setAttribute('lang', 'en');
    const main = h('main', {},
      h('ul', {}, h('li', { id: 'outer' }, 'Outer list lead text', h('ul', {}, h('li', { id: 'inner' }, 'Nested inner item text')))));
    for (let i = 0; i < 80; i++) main.appendChild(h('p', { id: `m${i}` }, `Short paragraph number ${i} here`));
    dom.body.appendChild(main);
  };
  const env = makeEnv({ gmStore: paired(), page });
  await trigger(env);
  let live = env.live();
  const [a, b] = live;
  assert.ok(a.body.items.some((it) => it.text === 'Nested inner item text'), '巢狀段落在第一批');
  assert.ok(a.body.items.some((it) => it.text === 'Outer list lead text'), '外層 <li> 也登記成段落（只取開頭文字）');
  reply(a, 504, { error: { code: 'TIMEOUT', message: 'x' } });
  await settle(env);
  reply(b, 200, echo(b));
  await settle(env);
  live = env.live();
  env.clock.runTimers(3000);   // 重試到期：名額滿，回到佇列
  await settle(env);
  const el = byId(env, 'inner');
  const parent = el.parentNode;
  el.remove();
  reply(live[0], 200, echo(live[0]));   // pump 取出重試批：巢狀段落不在頁面上，被濾掉
  await flush();
  await flush();
  parent.appendChild(el);   // 變動合併前原樣放回
  await settle(env);
  env.ioFire((x) => x === el);   // 捲到
  await settle(env);
  await answerAll(env);
  const sent = env.syncs().filter((r) => r !== a && r.body.items.some((it) => it.text === 'Nested inner item text'));
  assert.equal(sent.length, 1, `放回的巢狀段落再送一次：${sent.length}`);
  assert.ok(trOf(el), '巢狀段落寫回譯文');
});

test('被 pump 改回閒置的段落：沒放回 → 變動合併後清掉、捲動也不送；離開期間文字被改再放回 → 寫回前核對後以新文字重翻', async () => {
  const setup = async () => {
    const env = makeEnv({ gmStore: paired(), page: manyPage(80) });
    await trigger(env);
    let live = env.live();
    const [a, b] = live;
    reply(a, 504, { error: { code: 'TIMEOUT', message: 'x' } });
    await settle(env);
    reply(b, 200, echo(b));
    await settle(env);
    live = env.live();
    env.clock.runTimers(3000);
    await settle(env);
    const gone = a.body.items[0];
    const el = byId(env, `m${/number (\d+) here/.exec(gone.text)[1]}`);
    const parent = el.parentNode;
    const next = el.nextSibling;
    el.remove();
    reply(live[0], 200, echo(live[0]));   // pump 濾掉這段、改回閒置
    await flush();
    await flush();
    return { env, a, gone, el, parent, next };
  };
  // 沒放回
  const s1 = await setup();
  await settle(s1.env);   // 變動合併：清掉
  assert.ok(s1.env.by('web-mutation').some((d) => d.pruned >= 1), '變動合併清掉不在頁面上的段落');
  s1.env.ioFire();
  await settle(s1.env);
  await answerAll(s1.env);
  assert.ok(!s1.env.syncs().some((r) => r !== s1.a && r.body.items.some((it) => it.text === s1.gone.text)), '沒放回的段落文字不送');
  // 離開期間文字被改
  const s2 = await setup();
  s2.el.childNodes[0].nodeValue = 'Changed while detached text';
  s2.parent.insertBefore(s2.el, s2.next);
  await settle(s2.env);
  s2.env.ioFire((x) => x === s2.el);
  await settle(s2.env);
  await answerAll(s2.env);
  assert.equal(nextTr(s2.el) && nextTr(s2.el).textContent, '譯:Changed while detached text', '最後寫回的是新文字的譯文');
});

// ---------------------------------------------------------------------------
// 其他網站實測的修正：F1 外掛式譯文沿用原文的文字樣式、F3 譯文和原文相同不顯示、
// F2 表單按鈕文字（同層有區塊）、F4(b) INVALID_MODEL_JSON 拆成單段重送
// ---------------------------------------------------------------------------

// NHK 首頁的形狀：body 黑底黑字；頭條 <p> 自己設近白、22px、700，父層 <a> 是黑色 16px 400
function nhkPage(h, dom) {
  dom.html.setAttribute('lang', 'en');
  dom.body.css.color = 'rgb(0, 0, 0)';
  dom.body.css.backgroundColor = 'rgb(0, 0, 0)';
  dom.body.appendChild(h('main', {},
    h('a', { href: '#', css: { color: 'rgb(0, 0, 0)', fontSize: '16px', fontWeight: '400' } },
      h('p', { id: 'head', css: { color: 'rgb(240, 240, 240)', fontSize: '22px', fontWeight: '700', lineHeight: '27.5px', textAlign: 'center',
        letterSpacing: '-0.05em', fontFamily: '"NHK Sans", sans-serif' } }, 'Headline of the top news story')),
    h('p', { id: 'grad', css: { color: 'rgba(0, 0, 0, 0)', fontSize: '30px', fontWeight: '800' } }, 'Gradient text headline here'),
    h('p', { id: 'clear', css: { color: 'transparent' } }, 'Another transparent headline'),
    h('ul', {}, h('li', { id: 'nli', css: { color: 'rgb(250, 250, 250)', fontWeight: '700' } }, 'List item headline text')),
  ));
}

test('F1 外掛式譯文沿用原文量到的文字色、字級、粗細、行高、對齊（不帶字型與字距）；透明色不帶；內嵌式不走這條；還原無殘留；僅譯文模式原地換字、不寫任何樣式', async () => {
  const tenv = makeEnv({ gmStore: paired(), page: nhkPage });
  const shapeBefore = shape(tenv.dom.body);
  await trigger(tenv, SETTINGS({ general: { displayMode: 'translation' } }));
  await answerAll(tenv, markEcho);
  assert.match(byId(tenv, 'head').childNodes[0].nodeValue, /^譯:/);
  assert.equal(shape(tenv.dom.body), shapeBefore, '僅譯文：沒有譯文元素、沒有寫樣式');
  for (const displayMode of ['dual']) {
    const env = makeEnv({ gmStore: paired(), page: nhkPage });
    const before = pageSnap(env);
    await trigger(env, SETTINGS({ general: { displayMode } }));
    await answerAll(env);
    const head = byId(env, 'head');
    const t = nextTr(head);
    assert.ok(t, `${displayMode}：譯文接在 <p> 後面`);
    const s = t.style.props;
    assert.deepEqual([s.color, s['font-size'], s['font-weight'], s['line-height'], s['text-align']],
      ['rgb(240, 240, 240)', '22px', '700', '27.5px', 'center'], `${displayMode}：${JSON.stringify(s)}`);
    assert.equal(s['font-family'], undefined, '不帶原文字型');
    assert.equal(s['letter-spacing'], undefined, '不帶字距');
    // 透明色（漸層字常見寫法）：不帶 color，其餘照帶
    for (const id of ['grad', 'clear']) {
      const g = nextTr(byId(env, id)).style.props;
      assert.equal(g.color, undefined, `${id}：透明色不帶`);
      assert.equal(g['font-size'], id === 'grad' ? '30px' : '16px');
    }
    // 內嵌式（LI）：不帶文字色與粗細（樣式本來就繼承 LI）
    const li = trOf(byId(env, 'nli')).style.props;
    assert.equal(li.color, undefined);
    assert.equal(li['font-weight'], undefined);
    click(env);   // 還原
    await settle(env);
    assert.equal(pageSnap(env), before, `${displayMode}：還原後和觸發前完全相同`);
  }
  // 目標語言日文：日文字型照設、不被蓋掉，同時拿到文字色
  const ja = makeEnv({ gmStore: paired(), page: nhkPage });
  await trigger(ja, SETTINGS({ general: { targetLang: 'ja' } }));
  await answerAll(ja);
  const jt = nextTr(byId(ja, 'head')).style.props;
  assert.equal(jt['font-family'], us.fontFamilyFor('ja'));
  assert.equal(jt.color, 'rgb(240, 240, 240)');
});

// 譯文和原文相同（品牌名、縮寫）：伺服器原樣回傳（前後可能多空白）
const sameEcho = (rec) => ({ items: rec.body.items.map((it) => ({ id: it.id, text: /^(Steam Deck OLED|Monster Hunter Wilds)$/.test(it.text) ? `  ${it.text}  ` : `譯:${it.text}` })) });

test('F3 譯文和原文相同：不插譯文、不藏原文（外掛式與內嵌式、兩種顯示模式）；對照表照寫，還原再點不重送；之後文字被改照常重翻並顯示', async () => {
  const page = (h, dom) => {
    dom.html.setAttribute('lang', 'en');
    dom.body.appendChild(h('main', {},
      h('p', { id: 'same' }, 'Steam Deck OLED'),
      h('ul', {}, h('li', { id: 'sameli' }, 'Monster Hunter Wilds')),
      h('p', { id: 'diff' }, 'A normal sentence to translate'),
    ));
  };
  for (const displayMode of ['dual', 'translation']) {
    const env = makeEnv({ gmStore: paired(), page });
    await trigger(env, SETTINGS({ general: { displayMode } }));
    assert.deepEqual(sentTexts(env).sort(), ['A normal sentence to translate', 'Monster Hunter Wilds', 'Steam Deck OLED'], '前提：三段都有送出');
    await answerAll(env, sameEcho);
    const same = byId(env, 'same');
    const li = byId(env, 'sameli');
    const tm = displayMode === 'translation';
    assert.equal(nextTr(same), null, `${displayMode}：外掛式不插譯文`);
    assert.equal(trOf(li), null, `${displayMode}：內嵌式不插譯文`);
    assert.equal(same.childNodes[0].nodeValue, 'Steam Deck OLED', '原文不動（不換成多了空白的同一串字）');
    assert.equal(li.childNodes[0].nodeValue, 'Monster Hunter Wilds');
    if (tm) assert.equal(byId(env, 'diff').childNodes[0].nodeValue, '譯:A normal sentence to translate', '其他段落照常（原地換字）');
    else assert.equal(nextTr(byId(env, 'diff')).textContent, '譯:A normal sentence to translate', '其他段落照常');
    assert.equal(env.dom.document.querySelectorAll('[data-imt-tr]').length, tm ? 0 : 1);
    assert.deepEqual(env.by('web-batch').map((b) => [b.ok, b.items, b.written]), [[true, 3, 1]], '寫進頁面的只算 1 段');
    // 不會再排進待翻：捲動、變動合併都不重送
    const n = env.syncs().length;
    env.ioFire();
    for (let i = 0; i < 3; i++) await settle(env);
    assert.equal(env.syncs().length, n, '標成完成、不再送');
    // 還原再點：對照表立即重現，不發請求、仍不插譯文
    click(env);
    await settle(env);
    click(env);
    await settle(env);
    assert.equal(env.syncs().length, n, '還原再點不重送');
    assert.equal(nextTr(byId(env, 'same')), null);
    if (tm) assert.equal(byId(env, 'diff').childNodes[0].nodeValue, '譯:A normal sentence to translate', '其他段落立即重現');
    else assert.ok(nextTr(byId(env, 'diff')), '其他段落立即重現');
    // 網頁之後把文字改掉：照常重翻並顯示
    byId(env, 'same').childNodes[0].nodeValue = 'Steam Deck OLED is now on sale';
    await settle(env);
    const re = env.live();
    assert.deepEqual(re.map((r) => r.body.items.map((it) => it.text)), [['Steam Deck OLED is now on sale']]);
    await answerAll(env, sameEcho);
    if (tm) assert.equal(byId(env, 'same').childNodes[0].nodeValue, '譯:Steam Deck OLED is now on sale');
    else assert.equal(nextTr(byId(env, 'same')).textContent, '譯:Steam Deck OLED is now on sale');
  }
});

test('Codex#1 PLaMo：伺服器標 fallback 的段（本機模型翻不出來、退回原文）不記進對照表、不插譯文；同分頁還原再點只重送那段，其他段從對照表立即重現', async () => {
  const page = (h, dom) => {
    dom.html.setAttribute('lang', 'en');
    dom.body.appendChild(h('main', {},
      h('p', { id: 'bad' }, 'A sentence the local model failed'),
      h('p', { id: 'ok' }, 'A normal sentence to translate'),
    ));
  };
  const fb = (rec) => ({ items: rec.body.items.map((it) => (/failed/.test(it.text) ? { id: it.id, text: it.text, fallback: true } : { id: it.id, text: `譯:${it.text}` })) });
  const env = makeEnv({ gmStore: paired(), page });
  await trigger(env, SETTINGS());
  await answerAll(env, fb);
  assert.equal(nextTr(byId(env, 'bad')), null, '退回原文的段不插譯文');
  assert.equal(nextTr(byId(env, 'ok')).textContent, '譯:A normal sentence to translate');
  click(env);
  await settle(env);
  click(env);
  await settle(env);
  assert.deepEqual(env.live().map((r) => r.body.items.map((it) => it.text)), [['A sentence the local model failed']], '只重送退回原文的那段');
  assert.ok(nextTr(byId(env, 'ok')), '其他段立即重現');
  await answerAll(env);
  assert.equal(nextTr(byId(env, 'bad')).textContent, '譯:A sentence the local model failed', '這次翻好了照常顯示');
});

// CAPCOM 商店首頁的按鈕形狀（37 顆裡 32 顆）：外層 flex DIV 只有 FORM；FORM 裡同層有一個有文字的 DIV；
// 按鈕文字在 BUTTON 裡的 SPAN（不是 BUTTON 的直接文字節點）
// btnDisplay：0.15.0 起 display:flex（區塊層級）的按鈕和旁邊的行內字依步驟 6 本來就各自成段；
// 要測「外層收成一整段（按鈕併進去）」的測試傳 'inline-flex'
function capcomForm(h, n, btnDisplay = 'flex') {
  return h('div', { css: { display: 'flex' } },
    h('form', {},
      h('input', { type: 'hidden', name: 'a' }), h('input', { type: 'hidden', name: 'b' }), h('input', { type: 'hidden', name: 'c' }),
      h('div', { id: `info${n}` }, `ダウンロード版の商品説明${n}`),
      h('button', { id: `btn${n}`, type: 'submit', disabled: '', css: { display: btnDisplay } },
        h('span', {}, h('svg', {}, h('path', {}))),
        h('span', { css: { display: 'block' } }, 'カートに追加する')),
      h('input', { type: 'hidden', name: 'd' }), h('input', { type: 'hidden', name: 'e' })));
}

test('F2 表單按鈕：外層區塊因為同層有區塊文字而不收時，按鈕自己當一段（雙語內嵌；僅譯文原地換按鈕裡的字、圖示不動）；整段收的 <p> 裡的按鈕不另外收；還原無殘留', async () => {
  const page = (h, dom) => {
    dom.html.setAttribute('lang', 'ja');
    dom.body.appendChild(h('main', {},
      capcomForm(h, 1),
      capcomForm(h, 2),
      h('p', { id: 'inline', lang: 'en' }, 'Click ', h('button', { id: 'save' }, 'Save'), ' to continue'),
    ));
  };
  for (const displayMode of ['dual', 'translation']) {
    const env = makeEnv({ gmStore: paired(), page });
    const before = pageSnap(env);
    await trigger(env, SETTINGS({ general: { displayMode } }));
    const texts = sentTexts(env).map(stripMarks);
    assert.deepEqual([env.by('web-scan')[0].found, env.by('web-scan')[0].skipped], [5, 0], `挑段落這一關就要挑到兩顆按鈕：${JSON.stringify(env.by('web-scan'))}`);
    assert.ok(texts.includes('ダウンロード版の商品説明1'), `對照：同層有文字的 DIV 照送：${JSON.stringify(texts)}`);
    assert.equal(texts.filter((t) => t === 'カートに追加する').length, 2, `兩顆按鈕的文字都送：${JSON.stringify(texts)}`);
    assert.equal(texts.filter((t) => /Save/.test(t)).length, 1, '行內按鈕只出現一次');
    assert.ok(texts.includes('Click Save to continue'), '行內按鈕的 <p> 維持整段一起翻');
    await answerAll(env, markEcho);
    for (const n of [1, 2]) {
      const btn = byId(env, `btn${n}`);
      const [icon, label] = btn.children;
      if (displayMode === 'translation') {
        assert.equal(trOf(btn), null, '僅譯文：不插譯文元素');
        assert.equal(label.childNodes[0].nodeValue, '譯:カートに追加する', '按鈕裡的字原地換');
        assert.ok(icon.querySelector('svg'), '圖示不動');
        continue;
      }
      const t = trOf(btn);
      assert.ok(t, `${displayMode}：譯文放在按鈕裡`);
      assert.equal(t.tagName, 'SPAN');
      assert.equal(t.textContent, '譯:カートに追加する');
    }
    assert.equal(trOf(byId(env, 'save')), null, '行內按鈕不另外插譯文');
    if (displayMode === 'translation') assert.deepEqual(textsUnder(byId(env, 'inline')), ['譯:Click ', '譯:Save', ' 譯:to continue'], '段落和裡面的按鈕各節點原地換');
    else assert.ok(nextTr(byId(env, 'inline')));
    click(env);   // 還原
    await settle(env);
    assert.equal(pageSnap(env), before, `${displayMode}：還原後和觸發前完全相同`);
  }
});

const BAD_JSON = { error: { code: 'INVALID_MODEL_JSON', message: 'x' } };
const itemsOf = (r) => r.body.items.map((it) => it.text);

test('F4(b) 一批多段回 INVALID_MODEL_JSON → 拆成單段各自重送（遵守在飛上限）；拆出來的單段再回 INVALID_MODEL_JSON 就略過、不再拆；其餘照常寫入', async () => {
  const env = makeEnv({ gmStore: paired(), page: manyPage(3) });
  await trigger(env);
  const [whole] = env.live();
  assert.equal(whole.body.items.length, 3, '前提：3 段一批');
  reply(whole, 502, BAD_JSON);
  await settle(env);
  let live = env.live();
  assert.equal(live.length, 2, '在飛上限 2：先送 2 段');
  assert.deepEqual(live.map(itemsOf), [[whole.body.items[0].text], [whole.body.items[1].text]], '依原順序、各一段');
  assert.deepEqual(env.by('web-batch').map((b) => [b.action, b.splitCount, b.code]), [['split', 3, 'INVALID_MODEL_JSON']]);
  reply(live[0], 200, echo(live[0]));
  reply(live[1], 502, BAD_JSON);
  await settle(env);
  live = env.live();
  assert.deepEqual(live.map(itemsOf), [[whole.body.items[2].text]], '第 3 段有空位才送；失敗的單段不重送');
  reply(live[0], 200, echo(live[0]));
  await settle(env);
  for (let i = 0; i < 3; i++) await settle(env);
  assert.equal(env.syncs().length, 4, '1 批＋3 段，沒有多送');
  assert.ok(nextTr(byId(env, 'm0')));
  assert.equal(nextTr(byId(env, 'm1')), null, '再失敗的那段保留原文');
  assert.ok(nextTr(byId(env, 'm2')));
  assert.deepEqual(env.by('web-batch').map((b) => b.action || (b.ok ? 'ok' : '')), ['split', 'ok', 'skip', 'ok']);

  // 原本就是 1 段：不拆、不重送
  const one = makeEnv({ gmStore: paired(), page: manyPage(1) });
  await trigger(one);
  reply(one.live()[0], 502, BAD_JSON);
  for (let i = 0; i < 3; i++) await settle(one);
  assert.equal(one.syncs().length, 1);
  assert.deepEqual(one.by('web-batch').map((b) => b.action), ['skip']);

  // SCHEMA_MISMATCH（3 段一批）：不拆
  const sm = makeEnv({ gmStore: paired(), page: manyPage(3) });
  await trigger(sm);
  reply(sm.live()[0], 502, { error: { code: 'SCHEMA_MISMATCH', message: 'x' } });
  for (let i = 0; i < 3; i++) await settle(sm);
  assert.equal(sm.syncs().length, 1);
  assert.deepEqual(sm.by('web-batch').map((b) => b.action), ['skip']);
});

test('F4(b) 拆出來的單段：逾時照既有規則重試 1 次，之後回 INVALID_MODEL_JSON 略過、不再拆；拆批進行中按還原 → 在飛的取消、排隊的不送、晚到不寫入', async () => {
  const env = makeEnv({ gmStore: paired(), page: manyPage(2) });
  await trigger(env);
  reply(env.live()[0], 502, BAD_JSON);
  await settle(env);
  let live = env.live();
  assert.equal(live.length, 2);
  reply(live[0], 504, { error: { code: 'TIMEOUT', message: 'x' } });
  reply(live[1], 200, echo(live[1]));
  await settle(env);
  env.clock.runTimers(3000);
  await settle(env);
  live = env.live();
  assert.equal(live.length, 1, '逾時的單段重試 1 次');
  assert.equal(live[0].body.items.length, 1);
  reply(live[0], 502, BAD_JSON);
  for (let i = 0; i < 3; i++) await settle(env);
  assert.equal(env.live().length, 0, '不再拆、不再重問');
  assert.deepEqual(env.by('web-batch').map((b) => b.action || 'ok'), ['split', 'retry', 'ok', 'skip']);

  // 拆批進行中按還原
  const r = makeEnv({ gmStore: paired(), page: manyPage(3) });
  const before = pageSnap(r);
  await trigger(r);
  reply(r.live()[0], 502, BAD_JSON);
  await settle(r);
  const inflight = r.live();
  assert.equal(inflight.length, 2);
  click(r);   // 還原
  await settle(r);
  assert.ok(inflight.every((x) => x.aborted), '在飛的單段被取消');
  const n = r.syncs().length;
  for (let i = 0; i < 3; i++) await settle(r);
  assert.equal(r.syncs().length, n, '排隊中的單段不送');
  assert.equal(pageSnap(r), before);
});

test('F4(b) 換頁之後舊批次才回 INVALID_MODEL_JSON：先照換頁處理，不拆、不送任何舊頁段落', async () => {
  for (const continuous of [false, true]) {
    const env = makeEnv({ gmStore: paired(), page: manyPage(3) });
    await trigger(env, SETTINGS({ webpage: { continuous } }));
    const [old] = env.live();
    // pushState 換頁：不發事件、不動 DOM、不跑計時器，直接讓舊批次回來（拆批分支是第一個發現換頁的地方）
    env.loc.href = 'https://example.com/next';
    env.loc.pathname = '/next';
    reply(old, 502, BAD_JSON);
    await flush();
    await flush();
    assert.equal(env.by('web-nav').length, 1, `${continuous}：拆批前先發現換頁`);
    assert.ok(!env.by('web-batch').some((b) => b.action === 'split'), '不拆');
    await settle(env);
    if (!continuous) {
      assert.equal(env.syncs().length, 1, '連續翻譯關：切回原文，不送任何段落');
      assert.deepEqual(env.by('web-restore').map((d) => d.why), ['nav']);
    } else {
      const fresh = env.syncs().slice(1);
      assert.deepEqual(fresh.map((x) => x.body.items.length), [3], '連續翻譯開：新頁重新掃描、整批送一次（不是舊批次拆出來的單段）');
    }
  }
});

test('F4(b) 每頁用量上限暫停期間才回 INVALID_MODEL_JSON：拆出來的單段不送出；使用者再點繼續後先送這些單段', async () => {
  const page = (h, dom) => {
    const main = h('main', {});
    // 每段約 760 字：每批 1600 字裝 2 段；140 段合計約 10.7 萬字，超過每頁用量上限（10 萬）
    for (let i = 0; i < 140; i++) main.appendChild(h('p', {}, `Paragraph ${String(i).padStart(3, '0')} ${'word '.repeat(150)}`));
    dom.body.appendChild(main);
  };
  const env = makeEnv({ gmStore: paired(), page });
  await trigger(env, SETTINGS({ webpage: { translateToBottom: true } }));
  const held = env.live()[0];
  assert.equal(held.body.items.length, 2, '前提：2 段一批');
  for (let i = 0; i < 100; i++) {
    const others = env.live().filter((r) => r !== held);
    if (!others.length) break;
    for (const r of others) reply(r, 200, echo(r));
    await settle(env);
  }
  assert.equal(env.by('web-budget')[0].paused, true, '已暫停');
  const n = env.syncs().length;
  reply(held, 502, BAD_JSON);
  await settle(env);
  assert.deepEqual(env.by('web-batch').filter((b) => b.action === 'split').map((b) => b.splitCount), [2]);
  assert.equal(env.syncs().length, n, '暫停期間拆出來的單段不送出');
  click(env);   // 繼續
  await settle(env);
  const next = env.live();
  assert.deepEqual(next.slice(0, 2).map(itemsOf), held.body.items.map((it) => [it.text]), '繼續後先送拆出來的單段');
});

// ---------------------------------------------------------------------------
// Codex 審查 5 點：#1 拆批前核對文字、#2 原文自己有背景不帶字色、#3 容器接手後丟掉按鈕段落
// ---------------------------------------------------------------------------

test('審查 #1 拆批時段落文字已被網頁改掉：不送舊文字、不拿舊文字查對照表；照「內容已變」重翻新文字', async () => {
  // (a) 沒命中對照表：舊文字不重送
  const env = makeEnv({ gmStore: paired(), page: manyPage(3) });
  await trigger(env);
  const [whole] = env.live();
  const oldText = whole.body.items[1].text;
  byId(env, 'm1').childNodes[0].nodeValue = 'Rewritten by the site while sending';
  await settle(env);   // 變動合併：送出中的段落先跳過
  reply(whole, 502, BAD_JSON);
  await settle(env);
  await answerAll(env);
  const after = env.syncs().slice(1).flatMap(itemsOf);
  assert.ok(!after.includes(oldText), `舊文字不重送：${JSON.stringify(after)}`);
  assert.ok(after.includes('Rewritten by the site while sending'), '新文字照送');
  assert.equal(nextTr(byId(env, 'm1')).textContent, '譯:Rewritten by the site while sending');
});

test('審查 #1 (b) 拆批時段落文字已被改、舊文字在對照表裡（另一批剛翻好同一句）：不貼舊文字的譯文', async () => {
  const page = (h, dom) => {
    const main = h('main', {});
    for (let i = 0; i < 10; i++) main.appendChild(h('p', { id: `q${i}` }, i === 8 ? 'Short paragraph number 0 here' : `Short paragraph number ${i} here`));
    dom.body.appendChild(main);
  };
  const m = makeEnv({ gmStore: paired(), page });
  await trigger(m);
  const [a, b] = m.live();
  assert.deepEqual([a.body.items.length, b.body.items.length], [8, 2], '前提：8＋2 兩批，第二批的第一段和第一批的第一段同一句');
  byId(m, 'q8').childNodes[0].nodeValue = 'Changed text for paragraph twenty';
  await settle(m);
  reply(a, 200, echo(a));   // 對照表有了舊文字的譯文
  await settle(m);
  reply(b, 502, BAD_JSON);
  await settle(m);
  await answerAll(m);
  assert.equal(nextTr(byId(m, 'q8')).textContent, '譯:Changed text for paragraph twenty', '不是舊文字的譯文');
});

test('審查 #2 原文段落自己有背景（不透明底色或背景圖）：外掛式譯文不帶字色（照父層），其餘四項照帶；透明底色照帶字色', async () => {
  const page = (h, dom) => {
    dom.html.setAttribute('lang', 'en');
    dom.body.appendChild(h('main', {},
      h('p', { id: 'dark', css: { backgroundColor: 'rgb(0, 0, 80)', color: 'rgb(255, 255, 255)', fontSize: '20px', fontWeight: '700' } }, 'White text on its own dark box'),
      h('p', { id: 'img', css: { backgroundImage: 'linear-gradient(red, blue)', color: 'rgb(255, 255, 255)', fontSize: '18px' } }, 'White text on a gradient image'),
      h('p', { id: 'clearbg', css: { backgroundColor: 'rgba(0, 0, 80, 0)', color: 'rgb(200, 0, 0)' } }, 'Red text without own background'),
    ));
  };
  // 只有雙語有譯文元素（僅譯文原地換字，字色就是網站自己的）
  for (const displayMode of ['dual']) {
    const env = makeEnv({ gmStore: paired(), page });
    await trigger(env, SETTINGS({ general: { displayMode } }));
    await answerAll(env);
    const d = nextTr(byId(env, 'dark')).style.props;
    assert.equal(d.color, undefined, `${displayMode}：有底色 → 不帶白字`);
    assert.deepEqual([d['font-size'], d['font-weight']], ['20px', '700'], '其餘照帶');
    const i = nextTr(byId(env, 'img')).style.props;
    assert.equal(i.color, undefined, `${displayMode}：有背景圖 → 不帶白字`);
    assert.equal(i['font-size'], '18px');
    assert.equal(nextTr(byId(env, 'clearbg')).style.props.color, 'rgb(200, 0, 0)', '透明底色：照帶字色');
  }
});

test('審查 #3 按鈕已單獨成段後，網頁把同層的區塊換成行內文字、外層區塊被收成一段：丟掉按鈕段落與它的譯文，按鈕文字只翻一次', async () => {
  const page = (h, dom) => {
    dom.html.setAttribute('lang', 'ja');
    dom.body.appendChild(h('main', {}, capcomForm(h, 1, 'inline-flex')));
  };
  const env = makeEnv({ gmStore: paired(), page });
  await trigger(env);
  await answerAll(env);
  const btn = byId(env, 'btn1');
  assert.ok(trOf(btn), '前提：按鈕先單獨翻好');
  // 網頁把有文字的 DIV 換成行內 SPAN（按鈕留著）→ 外層 flex DIV 變成「有文字、沒有區塊」
  const info = byId(env, 'info1');
  const form = info.parentNode;
  form.insertBefore(env.h('span', { id: 'inl' }, '数量限定の新しい説明'), info);
  info.remove();
  await settle(env);
  env.ioFire();
  await settle(env);
  await answerAll(env);
  const outer = form.parentNode;
  assert.ok(nextTr(outer) || trOf(outer), '外層區塊收成一段、有譯文');
  assert.equal(trOf(btn), null, '舊的按鈕譯文拿掉');
  const trs = env.dom.document.querySelectorAll('[data-imt-tr]').map((t) => t.textContent);
  assert.equal(trs.filter((t) => t.includes('カートに追加する')).length, 1, `按鈕文字只出現在一段譯文裡：${JSON.stringify(trs)}`);
  // 之後按鈕文字被改：不會再把按鈕單獨送出
  const n = env.syncs().length;
  btn.children[1].childNodes[0].nodeValue = '予約する';
  await settle(env);
  env.ioFire();
  await settle(env);
  const sent = env.syncs().slice(n).flatMap(itemsOf);
  assert.ok(!sent.includes('予約する'), `按鈕不再單獨送：${JSON.stringify(sent)}`);
});

// ---------------------------------------------------------------------------
// Codex 驗收 2 點：外層被略過時不丟按鈕段落；父層字色透明時有背景仍帶字色
// ---------------------------------------------------------------------------

test('驗收 #1 外層區塊被收成一段但被略過（太長）：不丟底下已翻好的按鈕段落與譯文', async () => {
  const page = (h, dom) => {
    dom.html.setAttribute('lang', 'ja');
    dom.body.appendChild(h('main', {}, capcomForm(h, 1, 'inline-flex')));
  };
  const env = makeEnv({ gmStore: paired(), page });
  await trigger(env);
  await answerAll(env);
  const btn = byId(env, 'btn1');
  assert.ok(trOf(btn), '前提：按鈕先單獨翻好');
  const info = byId(env, 'info1');
  const form = info.parentNode;
  form.insertBefore(env.h('span', {}, 'あいう'.repeat(1400)), info);   // 換成超過 4000 字的行內文字
  info.remove();
  await settle(env);
  env.ioFire();
  await settle(env);
  await answerAll(env);
  assert.equal(nextTr(form.parentNode), null, '前提：外層太長、不翻');
  assert.ok(trOf(btn), '按鈕的譯文還在');
  assert.equal(trOf(btn).textContent, '譯:カートに追加する');
});

test('驗收 #2 原文自己有背景、父層字色透明：仍帶原文的字色（不沿用透明色）；父層字色不透明時照舊不帶', async () => {
  const page = (h, dom) => {
    dom.html.setAttribute('lang', 'en');
    dom.body.appendChild(h('main', {},
      h('div', { css: { color: 'transparent' } },
        h('p', { id: 'tp', css: { color: 'rgb(0, 0, 0)', backgroundColor: 'rgb(230, 230, 230)', fontSize: '18px' } }, 'Black text on light box, clear parent')),
      h('div', { css: { color: 'rgb(20, 20, 20)' } },
        h('p', { id: 'op', css: { color: 'rgb(255, 255, 255)', backgroundColor: 'rgb(0, 0, 80)' } }, 'White text on dark box, opaque parent')),
    ));
  };
  // 只有雙語有譯文元素（僅譯文原地換字，字色就是網站自己的）
  for (const displayMode of ['dual']) {
    const env = makeEnv({ gmStore: paired(), page });
    await trigger(env, SETTINGS({ general: { displayMode } }));
    await answerAll(env);
    const t = nextTr(byId(env, 'tp')).style.props;
    assert.equal(t.color, 'rgb(0, 0, 0)', `${displayMode}：父層透明 → 帶原文字色`);
    assert.equal(t['font-size'], '18px');
    assert.equal(nextTr(byId(env, 'op')).style.props.color, undefined, `${displayMode}：父層不透明 → 照舊不帶`);
  }
});

// ---------------------------------------------------------------------------
// 0.9.2：NHK 首頁實機量到的 6 個黑字黑底形狀（body 黑底、body 字色也是黑）——
// 樣式來源改成「實際帶字的元素」、內嵌式也帶字色、字色用對比決定
// ---------------------------------------------------------------------------

const lum = (c) => {
  const m = /rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(String(c));
  return m ? [m[1], m[2], m[3]].map(Number) : null;
};
// 在黑底上看得到：字色是亮色（三個值都 ≥ 200）
const visibleOnBlack = (c) => { const v = lum(c); return !!v && v.every((x) => x >= 200); };

function nhkShell(dom) {
  dom.html.setAttribute('lang', 'en');
  dom.body.css.color = 'rgb(0, 0, 0)';
  dom.body.css.backgroundColor = 'rgb(0, 0, 0)';
}

const NHK_SHAPES = [
  {
    name: 'A 內嵌式 DIV[flex]（黑字）、字在子元素 A（226、12px）；僅譯文模式（原地換字：字色、字級就是連結自己的）',
    displayMode: 'translation',
    build: (h) => h('div', { css: { display: 'flex' } },
      h('div', { id: 'sh', css: { display: 'flex', color: 'rgb(0, 0, 0)' } }, h('a', { href: '#', css: { color: 'rgb(226, 226, 226)', fontSize: '12px', lineHeight: '18px' } }, 'Weather forecast for the weekend'))),
    check: (env, el) => {
      const a = el.children[0];
      assert.equal(trOf(a), null, '不插譯文元素');
      assert.equal(a.childNodes[0].nodeValue, '譯:Weather forecast for the weekend', '連結裡的字原地換（字色、字級照連結自己的）');
      assert.equal(env.ctx.getComputedStyle(a).color, 'rgb(226, 226, 226)');
      assert.deepEqual(a.style.props, {}, '沒有寫樣式');
    },
  },
  {
    name: 'B 外掛式 DIV[block]（黑字、16px）、字在子元素 SPAN（249、14px、700）',
    build: (h) => h('div', { css: { color: 'rgb(0, 0, 0)' } },
      h('div', { id: 'sh', css: { color: 'rgb(0, 0, 0)', fontSize: '16px' } }, h('span', { css: { color: 'rgb(249, 249, 249)', fontSize: '14px', fontWeight: '700' } }, 'Breaking news headline text'))),
    check: (env, el) => {
      const s = nextTr(el).style.props;
      assert.deepEqual([s.color, s['font-size'], s['font-weight']], ['rgb(249, 249, 249)', '14px', '700']);
    },
  },
  {
    // 0.15.0（步驟 6／修訂 5）：flex 容器的兩個子項各自成段、譯文在各自的 SPAN 裡（沿用 SPAN 的字色）
    name: 'C 內嵌式 DIV[flex]（黑字）、字在多個 SPAN（249、16px）',
    build: (h) => h('div', { css: { display: 'flex' } },
      h('div', { id: 'sh', css: { display: 'flex', color: 'rgb(0, 0, 0)' } },
        h('span', { css: { color: 'rgb(249, 249, 249)' } }, 'Economy'), ' ', h('span', { css: { color: 'rgb(249, 249, 249)' } }, 'Markets close higher today'))),
    check: (env, el) => {
      assert.equal(trOf(el), null, '不合成一段');
      for (const s of el.children) {
        const t = trOf(s);
        assert.ok(t, `${s.textContent}：譯文在 SPAN 裡`);
        assert.ok(visibleOnBlack(env.ctx.getComputedStyle(t).color), JSON.stringify(t.style.props));
      }
    },
  },
  {
    name: 'D 內嵌式 LI[grid]（黑字）、字在 SPAN（249、16px）',
    build: (h) => h('ul', {}, h('li', { id: 'sh', css: { display: 'grid', color: 'rgb(0, 0, 0)' } }, h('span', { css: { color: 'rgb(249, 249, 249)' } }, 'Sports results roundup'))),
    check: (env, el) => assert.equal(trOf(el).style.props.color, 'rgb(249, 249, 249)'),
  },
  {
    name: 'E 外掛式 H3（自己 249、22px、700、自己有背景）、父層黑字、頁面黑底',
    build: (h) => h('div', { css: { color: 'rgb(0, 0, 0)' } },
      h('h3', { id: 'sh', css: { color: 'rgb(249, 249, 249)', fontSize: '22px', fontWeight: '700', backgroundColor: 'rgb(30, 30, 30)' } }, 'Special report section title')),
    check: (env, el) => {
      const s = nextTr(el).style.props;
      assert.deepEqual([s.color, s['font-size'], s['font-weight']], ['rgb(249, 249, 249)', '22px', '700']);
    },
  },
  {
    name: 'F 外掛式 DIV（黑字、16px）、字在多個 A（226、12px）',
    build: (h) => h('div', { css: { color: 'rgb(0, 0, 0)' } },
      h('div', { id: 'sh', css: { color: 'rgb(0, 0, 0)', fontSize: '16px' } },
        h('a', { href: '#', css: { color: 'rgb(226, 226, 226)', fontSize: '12px' } }, 'Politics'), ' ',
        h('a', { href: '#', css: { color: 'rgb(226, 226, 226)', fontSize: '12px' } }, 'Parliament passes new budget bill'))),
    check: (env, el) => {
      const s = nextTr(el).style.props;
      assert.deepEqual([s.color, s['font-size']], ['rgb(226, 226, 226)', '12px']);
    },
  },
];

for (const shape of NHK_SHAPES) {
  test(`0.9.2 NHK 形狀 ${shape.name}：譯文看得到；還原無殘留`, async () => {
    const page = (h, dom) => { nhkShell(dom); dom.body.appendChild(h('main', {}, shape.build(h))); };
    const env = makeEnv({ gmStore: paired(), page });
    const before = pageSnap(env);
    await trigger(env, SETTINGS({ general: { displayMode: shape.displayMode || 'dual' } }));
    await answerAll(env);
    const el = byId(env, 'sh');
    shape.check(env, el);
    click(env);   // 還原
    await settle(env);
    assert.equal(pageSnap(env), before);
  });
}

test('0.9.2 按鈕被翻兩次的剩餘情況：外層因太長被略過、之後網頁縮短變成可翻 → 重新分類時丟掉底下的按鈕段落與譯文，按鈕文字只翻一次', async () => {
  const page = (h, dom) => {
    dom.html.setAttribute('lang', 'ja');
    dom.body.appendChild(h('main', {}, capcomForm(h, 1, 'inline-flex')));
  };
  const env = makeEnv({ gmStore: paired(), page });
  await trigger(env);
  await answerAll(env);
  const btn = byId(env, 'btn1');
  const info = byId(env, 'info1');
  const form = info.parentNode;
  const long = env.h('span', {}, 'あいう'.repeat(1400));
  form.insertBefore(long, info);
  info.remove();
  await settle(env);
  env.ioFire();
  await settle(env);
  await answerAll(env);
  assert.ok(trOf(btn), '前提：外層太長被略過，按鈕譯文留著');
  long.childNodes[0].nodeValue = '数量限定の新しい説明';   // 網頁縮短
  await settle(env);
  env.ioFire();
  await settle(env);
  await answerAll(env);
  const outer = form.parentNode;
  assert.ok(nextTr(outer) || trOf(outer), '外層變成可翻、有譯文');
  assert.equal(trOf(btn), null, '按鈕的舊譯文拿掉');
  const trs = env.dom.document.querySelectorAll('[data-imt-tr]').map((t) => t.textContent);
  assert.equal(trs.filter((t) => t.includes('カートに追加する')).length, 1, JSON.stringify(trs));
});

// ---------------------------------------------------------------------------
// 0.9.2 審查 3 點：半透明底色疊起來算、底色不知道時自己有背景就不帶字色、外層再變略過時按鈕收回來
// ---------------------------------------------------------------------------

test('0.9.2 審查 #1 半透明的外層（rgba(0,0,0,0.05)）疊在白底上算成近白：段落自己深底白字時，雙語譯文不帶白字', async () => {
  const page = (h, dom) => {
    dom.html.setAttribute('lang', 'en');
    dom.body.appendChild(h('main', {},
      h('div', { css: { backgroundColor: 'rgba(0, 0, 0, 0.05)' } },
        h('p', { id: 'dark', css: { backgroundColor: 'rgb(0, 0, 80)', color: 'rgb(255, 255, 255)' } }, 'White text on its own dark box'),
        h('p', { id: 'plain', css: { color: 'rgb(200, 0, 0)' } }, 'Red text on the faint layer')),
      h('div', { css: { backgroundColor: 'rgba(0, 0, 0, 0.5)' } },
        h('div', { css: { backgroundColor: 'rgba(0, 0, 0, 0.5)' } },
          h('p', { id: 'deep', css: { color: 'rgb(255, 255, 255)' } }, 'White text on two stacked dark layers'))),
    ));
  };
  const env = makeEnv({ gmStore: paired(), page });
  await trigger(env);
  await answerAll(env);
  assert.equal(nextTr(byId(env, 'dark')).style.props.color, undefined, '近白的底：不帶白字（沿用黑字）');
  assert.equal(nextTr(byId(env, 'plain')).style.props.color, 'rgb(200, 0, 0)', '對比夠的照帶');
  assert.equal(nextTr(byId(env, 'deep')).style.props.color, 'rgb(255, 255, 255)', '兩層 0.5 黑疊成深灰（64）：白字照帶');
});

test('0.9.2 審查 #2 底色不知道（外層有背景圖）或顏色讀不懂：帶字元素到段落之間有自己的背景 → 不帶字色（除非沿用的是透明）；沒有自己的背景 → 照帶', async () => {
  const page = (h, dom) => {
    dom.html.setAttribute('lang', 'en');
    dom.body.appendChild(h('main', {},
      h('div', { css: { backgroundImage: 'linear-gradient(white, #eee)' } },
        h('p', { id: 'own', css: { backgroundColor: 'rgb(0, 0, 80)', color: 'rgb(255, 255, 255)' } }, 'White text on own box over gradient'),
        h('p', { id: 'span', css: { color: 'rgb(0, 0, 0)' } }, h('span', { css: { backgroundColor: 'rgb(0, 0, 80)', color: 'rgb(255, 255, 255)' } }, 'Badge text with own box')),
        h('p', { id: 'nobg', css: { color: 'rgb(255, 255, 255)' } }, 'White text without own box')),
      h('div', { css: { backgroundImage: 'linear-gradient(white, #eee)', color: 'transparent' } },
        h('p', { id: 'clear', css: { backgroundColor: 'rgb(230, 230, 230)', color: 'rgb(0, 0, 0)' } }, 'Black text, parent colour transparent')),
      h('p', { id: 'ok', css: { backgroundColor: 'rgb(0, 0, 80)', color: 'oklch(0.98 0 0)' } }, 'Unreadable colour format on own box'),
      h('ul', {}, h('li', { id: 'li', css: { color: 'rgb(0, 0, 0)', backgroundImage: 'linear-gradient(white, #eee)' } },
        h('span', { css: { backgroundColor: 'rgb(0, 0, 80)', color: 'rgb(255, 255, 255)' } }, 'Inside badge over gradient'))),
    ));
  };
  const env = makeEnv({ gmStore: paired(), page });
  await trigger(env);
  await answerAll(env);
  assert.equal(nextTr(byId(env, 'own')).style.props.color, undefined, '段落自己有背景：沿用父層黑字');
  assert.equal(nextTr(byId(env, 'span')).style.props.color, undefined, '帶字的 SPAN 自己有背景：不帶');
  assert.equal(nextTr(byId(env, 'nobg')).style.props.color, 'rgb(255, 255, 255)', '沒有自己的背景：照舊帶');
  assert.equal(nextTr(byId(env, 'clear')).style.props.color, 'rgb(0, 0, 0)', '沿用的字色是透明：照帶');
  assert.equal(nextTr(byId(env, 'ok')).style.props.color, undefined, '讀不懂的字色＋自己有背景：不帶');
  assert.equal(trOf(byId(env, 'li')).style.props.color, undefined, '內嵌式：帶字的 SPAN 自己有背景 → 不帶');
});

test('0.9.2 審查 #3 長 → 短 → 再變長：外層再度變成略過時，按鈕重新收成一段、譯文回來', async () => {
  const page = (h, dom) => {
    dom.html.setAttribute('lang', 'ja');
    dom.body.appendChild(h('main', {}, capcomForm(h, 1, 'inline-flex')));
  };
  const env = makeEnv({ gmStore: paired(), page });
  await trigger(env);
  await answerAll(env);
  const btn = byId(env, 'btn1');
  const info = byId(env, 'info1');
  const form = info.parentNode;
  const span = env.h('span', {}, 'あいう'.repeat(1400));
  form.insertBefore(span, info);
  info.remove();
  const step = async () => { await settle(env); env.ioFire(); await settle(env); await answerAll(env); };
  await step();
  span.childNodes[0].nodeValue = '数量限定の新しい説明';
  await step();
  assert.equal(trOf(btn), null, '前提：外層變可翻、按鈕段落被丟');
  span.childNodes[0].nodeValue = 'かきく'.repeat(1400);
  await step();
  const outer = form.parentNode;
  assert.equal(nextTr(outer) || trOf(outer), null, '外層再變長：略過、譯文拿掉');
  assert.ok(trOf(btn), '按鈕的譯文回來');
  assert.equal(trOf(btn).textContent, '譯:カートに追加する');
});

// ---------------------------------------------------------------------------
// 0.9.3 G5：單獨成段的按鈕在「只顯示譯文」時的呈現（原地換字後：只換文字節點）
// ---------------------------------------------------------------------------

// CAPCOM 形狀的表單，按鈕換成指定的內容
function formWith(h, n, button) {
  return h('div', { css: { display: 'flex' } },
    h('form', {}, h('div', { id: `info${n}` }, `ダウンロード版の商品説明${n}`), button));
}
const TR_ONLY = SETTINGS({ general: { displayMode: 'translation' } });

// 原地換字之後（plans/imt-lite-web-redesign.md）：按鈕不再藏帶字的子元素，一律原地換字；圖示（svg、img、CSS 背景圖、
// 字型圖示 ::before、mask）原封不動。以下取代原本 G5 的藏法測試
test('G5→原地換字：直接文字的按鈕、帶字子元素裡有 svg／img、CSS 背景圖／字型圖示／mask 畫的圖示 → 都只換文字節點，圖示與按鈕的樣式、class 不動；還原後和觸發前完全相同', async () => {
  const page = (h, dom) => {
    dom.html.setAttribute('lang', 'ja');
    dom.body.appendChild(h('main', {},
      formWith(h, 1, h('button', { id: 'direct', type: 'submit' }, 'カートに追加する')),
      formWith(h, 2, h('button', { id: 'iconin', type: 'submit', css: { display: 'flex' } }, h('span', { id: 'lbl2' }, h('svg', {}, h('path', {})), '今すぐ購入する'))),
      formWith(h, 3, h('button', { id: 'imgin', type: 'submit' }, h('span', { id: 'lbl3' }, h('img', { src: 'x.png', alt: '' }), 'お気に入りに追加'))),
      formWith(h, 4, h('button', { id: 'bg', type: 'submit' }, h('span', { id: 'lbl4', css: { backgroundImage: 'url("cart.svg")' } }, '比較リストに追加'))),
      formWith(h, 5, h('button', { id: 'font', type: 'submit' }, h('span', { id: 'lbl5', pseudo: { '::before': '"\\e900"' } }, '詳しく見る'))),
      formWith(h, 6, h('button', { id: 'mask', type: 'submit' }, h('span', { id: 'lbl6' }, h('span', { css: { maskImage: 'url("cart.svg")' } }), '予約する'))),
    ));
  };
  const env = makeEnv({ gmStore: paired(), page });
  const before = pageSnap(env);
  const shapeBefore = shape(env.dom.body);
  await trigger(env, TR_ONLY);
  await answerAll(env, markEcho);
  const want = { direct: '譯:カートに追加する', lbl2: '譯:今すぐ購入する', lbl3: '譯:お気に入りに追加', lbl4: '譯:比較リストに追加', lbl5: '譯:詳しく見る', lbl6: '譯:予約する' };
  for (const [id, text] of Object.entries(want)) {
    const el = byId(env, id);
    const t = el.childNodes.find((c) => c.nodeType === 3);
    assert.equal(t.nodeValue, text, id);
  }
  assert.ok(byId(env, 'lbl2').querySelector('svg') && byId(env, 'lbl3').querySelector('img'), '圖示元素原封不動');
  assert.equal(shape(env.dom.body), shapeBefore, '沒有插入、藏任何元素，沒有改 class／樣式');
  click(env);
  await settle(env);
  assert.equal(pageSnap(env), before, '還原後和觸發前完全相同');
});

test('G5→原地換字：按鈕裡其他節點變動觸發重掃 → 原文讀值不變、不重翻；網站之後自己把帶字元素設成 hidden → 照網站的（那段沒有字、放回原文、不送）', async () => {
  const page = (h, dom) => { dom.html.setAttribute('lang', 'ja'); dom.body.appendChild(h('main', {}, capcomForm(h, 1))); };
  const env = makeEnv({ gmStore: paired(), page });
  await trigger(env, TR_ONLY);
  await answerAll(env, markEcho);
  const btn = byId(env, 'btn1');
  const [icon, label] = btn.children;
  assert.equal(label.childNodes[0].nodeValue, '譯:カートに追加する', '前提：原地換字');
  const n = env.syncs().length;
  icon.appendChild(env.h('i', {}));   // 網站動了圖示（按鈕段落的重掃）
  await settle(env);
  env.ioFire();
  await settle(env);
  assert.equal(env.syncs().length, n, '不重翻');
  assert.equal(label.childNodes[0].nodeValue, '譯:カートに追加する', '譯文還在');
  label.setAttribute('hidden', '');
  icon.appendChild(env.h('i', {}));
  await settle(env);
  env.ioFire();
  await settle(env);
  assert.equal(label.childNodes[0].nodeValue, 'カートに追加する', '這段沒有字了：放回原文');
  assert.equal(env.syncs().length, n, '沒有字：不送');
  assert.deepEqual(env.by('web-error'), []);
});

test('G5→原地換字：按鈕段落被丟掉（外層收成一段）或收回（外層又變略過）時按鈕的字只換一次、不會把譯文當原文送；還原後和觸發前完全相同', async () => {
  const page = (h, dom) => { dom.html.setAttribute('lang', 'ja'); dom.body.appendChild(h('main', {}, capcomForm(h, 1, 'inline-flex'))); };
  const env = makeEnv({ gmStore: paired(), page });
  const before = pageSnap(env);
  await trigger(env, TR_ONLY);
  await answerAll(env, markEcho);
  const btn = byId(env, 'btn1');
  const label = btn.children[1];
  assert.equal(label.childNodes[0].nodeValue, '譯:カートに追加する');
  const info = byId(env, 'info1');
  const form = info.parentNode;
  const span = env.h('span', {}, '数量限定の新しい説明');
  form.insertBefore(span, info);
  info.remove();
  const step = async () => { await settle(env); env.ioFire(); await settle(env); await answerAll(env, markEcho); };
  await step();
  assert.equal(label.childNodes[0].nodeValue, '譯:カートに追加する', '外層收成一段：按鈕的字由外層這段換、只換一次');
  span.childNodes[0].nodeValue = 'かきく'.repeat(1400);   // 外層又變太長、略過 → 按鈕收回
  await step();
  assert.equal(label.childNodes[0].nodeValue, '譯:カートに追加する', '收回：按鈕自己一段（對照表）');
  assert.ok(!sentItems(env).some((it) => /譯:/.test(it.text)), '送出的都是原文');
  click(env);
  await settle(env);
  assert.equal(env.dom.document.querySelectorAll('[data-imt-tr]').length, 0);
  form.insertBefore(info, span);
  span.remove();
  assert.equal(pageSnap(env), before, '還原後和觸發前完全相同');
});

test('G5→原地換字：網站把按鈕裡帶字的 span 換成同文字的新 span（含新 span 裡多了圖示）→ 新 span 的字照對照表換、不重送；離開文件的舊 span 不動；還原零殘留', async () => {
  const page = (h, dom) => { dom.html.setAttribute('lang', 'ja'); dom.body.appendChild(h('main', {}, capcomForm(h, 1), capcomForm(h, 2))); };
  const env = makeEnv({ gmStore: paired(), page });
  await trigger(env, TR_ONLY);
  await answerAll(env, markEcho);
  const n = env.syncs().length;
  const swapLabel = (btn, extra) => {
    const old = btn.children[1];
    const next = env.h('span', { css: { display: 'block' } }, ...(extra ? [extra] : []), 'カートに追加する');
    btn.insertBefore(next, old);
    old.remove();
    return { old, next };
  };
  const s1 = swapLabel(byId(env, 'btn1'));
  const s2 = swapLabel(byId(env, 'btn2'), env.h('svg', {}, env.h('path', {})));
  await settle(env);
  env.ioFire();
  await settle(env);
  assert.equal(s1.next.childNodes[0].nodeValue, '譯:カートに追加する');
  assert.equal(s2.next.childNodes[1].nodeValue, '譯:カートに追加する');
  assert.ok(s2.next.querySelector('svg'), '圖示原封不動');
  assert.equal(env.syncs().length, n, '不重翻、不重送');
  click(env);
  await settle(env);
  assert.equal(s1.next.childNodes[0].nodeValue, 'カートに追加する', '還原：新 span 放回原文');
  assert.deepEqual(env.by('web-error'), []);
});

// ---------------------------------------------------------------------------
// 0.9.4 懸浮球小面板（plans/imt-lite-ball-panel.md「審查後修訂」C：瀏覽器）
// ---------------------------------------------------------------------------

const QUICK = '/api/settings/quick';
const quickReqs = (env) => env.requests.filter((r) => r.path === QUICK);
const lastQuick = (env) => quickReqs(env)[quickReqs(env).length - 1];
// 伺服器 PATCH 的成功回應：settings 和 GET 的形狀相同、沒有通行碼、沒有 meta
const quickOk = (patch) => {
  const { token, ...settings } = SETTINGS(patch).settings; // eslint-disable-line no-unused-vars
  return { ok: true, settings };
};
const seg = (env, cls, v) => inPanel(env, cls).children.find((b) => b.getAttribute('data-v') === v);
const pressed = (env, cls) => inPanel(env, cls).children.filter((b) => b.getAttribute('aria-pressed') === 'true').map((b) => b.getAttribute('data-v'));
const tap = (el, trusted = true) => el.fire('click', { isTrusted: trusted });
const pickLang = (env, v, trusted = true) => { const s = inPanel(env, 'lang'); s.value = v; s.fire('change', { isTrusted: trusted }); };
const msgText = (env) => (inPanel(env, 'msg').hidden ? '' : inPanel(env, 'msg').textContent);
const noteText = (env) => (inPanel(env, 'note').hidden ? '' : inPanel(env, 'note').textContent);
// 開面板並回應背景讀取
async function openReady(env, settings = SETTINGS()) {
  ballClick(env);
  const s = settingsReqs(env).filter((r) => !r.replied && !r.aborted);
  if (s.length) reply(s[s.length - 1], 200, settings);
  await settle(env);
}

test('0.9.4 C1：點球只開面板、沒有翻譯請求；按主要按鈕才翻；重新開面板後按鈕變「顯示原文」；按了還原（三語的按鈕文字）', async () => {
  const env = makeEnv({ gmStore: paired(), page: articlePage });
  const before = pageSnap(env);
  ballClick(env);
  const p = panelOf(env);
  assert.ok(p, '面板開了');
  assert.equal(p.parentNode, ballHost(env)._shadow, '在球的 closed shadow root 裡（球的兄弟節點，不在 .ball 裡）');
  assert.equal(ballEl(env).childNodes.includes(p), false);
  assert.equal(env.by('web-trigger').length, 0, '沒有開始翻譯');
  assert.equal(settingsReqs(env).length, 1, '背景讀一次設定');
  const sel = inPanel(env, 'lang');
  assert.equal(sel.tagName, 'SELECT');
  assert.deepEqual(sel.children.map((o) => o.value), ['zh-TW', 'zh-CN', 'en', 'ja', 'ko'], '選項與設定頁一致');
  assert.deepEqual(sel.children.map((o) => o.textContent), ['Traditional Chinese', 'Simplified Chinese', 'English', 'Japanese', 'Korean']);
  assert.equal(sel.value, 'zh-TW');
  assert.deepEqual(inPanel(env, 'mode').children.map((b) => [b.getAttribute('data-v'), b.textContent]), [['dual', 'Bilingual'], ['translation', 'Translation only']]);
  assert.deepEqual(inPanel(env, 'scope').children.map((b) => [b.getAttribute('data-v'), b.textContent]), [['main', 'Main content'], ['all', 'Entire page']]);
  assert.deepEqual(pressed(env, 'mode'), ['dual']);
  assert.deepEqual(pressed(env, 'scope'), ['main']);
  assert.equal(inPanel(env, 'main').textContent, 'Translate this page (Alt+A)');
  assert.equal(inPanel(env, 'resume').hidden, true);
  assert.equal(inPanel(env, 'sw').getAttribute('role'), 'switch');
  assert.equal(inPanel(env, 'sw').getAttribute('aria-checked'), 'false');
  assert.equal(inPanel(env, 'open').textContent, 'Open settings');
  reply(settingsReqs(env)[0], 200, SETTINGS());
  await settle(env);
  assert.equal(env.syncs().length + env.ticketReqs.length, 0, '讀完設定也不翻');
  tap(inPanel(env, 'main'), false);
  assert.ok(panelOf(env), '假的點擊不算');
  tap(inPanel(env, 'main'));
  assert.equal(panelOf(env), null, '按了主要按鈕就關面板');
  assert.equal(env.by('web-trigger')[0].source, 'ball', '和以前點球同一條路');
  await settle(env);
  assert.equal(env.ticketReqs.length, 1);
  await answerAll(env);
  assert.ok(nextTr(byId(env, 'p1')));
  const reads = env.reads.token;
  ballClick(env);
  assert.equal(settingsReqs(env).length, 1, '這一頁讀過設定：再開面板不重讀');
  assert.equal(env.reads.token, reads, '沒有要送出就不讀通行碼');
  assert.equal(inPanel(env, 'main').textContent, 'Show original');
  tap(inPanel(env, 'main'));
  await settle(env);
  assert.equal(pageSnap(env), before, '還原後和觸發前完全相同');
  assert.deepEqual(env.by('web-restore').map((d) => d.why), ['user']);
  assert.deepEqual(env.by('web-panel').map((d) => d.action), ['open', 'read', 'close', 'open', 'close']);
  // 三語
  for (const [lang, text] of [['zh-TW', '翻譯這一頁（Alt+A）'], ['ja', 'このページを翻訳（Alt+A）']]) {
    const e = makeEnv({ gmStore: paired({ uiLang: lang }), page: articlePage });
    ballClick(e);
    assert.equal(inPanel(e, 'main').textContent, text, lang);
    assert.equal(inPanel(e, 'lang').children[0].textContent, us.MESSAGES[lang].wrtLangZhTW, lang);
  }
  noLeak(env, 'First paragraph');
});

test('0.9.4 C1b：全域範圍是設定頁才能選的「主要內容與側邊欄」時兩顆都不亮；按其中一顆照常送出', async () => {
  const env = makeEnv({ gmStore: paired({ settingsCache: cacheOf({ webpage: { scope: 'main-and-sidebar' } }) }), page: articlePage });
  await openReady(env, SETTINGS({ webpage: { scope: 'main-and-sidebar' } }));
  assert.deepEqual(pressed(env, 'scope'), []);
  tap(seg(env, 'scope', 'main'));
  assert.deepEqual(lastQuick(env).body, { scope: 'main' });
  reply(lastQuick(env), 200, quickOk());
  assert.deepEqual(pressed(env, 'scope'), ['main']);
});

test('0.9.4 C2：再點球、Esc、點外面（腳本自己的其他浮層也算）、開始拖曳都會關；拖曳後不會誤開；全螢幕與播放器打開時球與面板一起藏', async () => {
  const env = makeEnv({ gmStore: paired(), page: articlePage });
  ballClick(env);
  assert.ok(panelOf(env));
  ballClick(env);
  assert.equal(panelOf(env), null, '再點球');
  ballClick(env);
  env.win.fire('keydown', { isTrusted: false, key: 'Escape' });
  assert.ok(panelOf(env), '假的 Esc 不算');
  env.win.fire('keydown', { isTrusted: true, key: 'Escape', altKey: false });
  assert.equal(panelOf(env), null, 'Esc');
  ballClick(env);
  env.win.fire('pointerdown', { isTrusted: true, target: ballHost(env) });   // 點在球或面板上：closed shadow root 外看到的目標是宿主
  env.win.fire('pointerdown', { isTrusted: true, target: seg(env, 'mode', 'dual') });
  assert.ok(panelOf(env), '點在面板裡不關');
  env.win.fire('pointerdown', { isTrusted: false, target: env.dom.body });
  assert.ok(panelOf(env), '假的不算');
  env.win.fire('pointerdown', { isTrusted: true, target: byId(env, 'p1') });
  assert.equal(panelOf(env), null, '點外面');
  const other = env.h('div', { id: 'yakuru-selection' });
  env.dom.html.appendChild(other);
  ballClick(env);
  env.win.fire('pointerdown', { isTrusted: true, target: other });
  assert.equal(panelOf(env), null, '腳本自己的其他浮層也算外面');
  // 開始拖曳就關；放開後那一下 click 不會誤開
  ballClick(env);
  const ball = ballEl(env);
  env.win.fire('pointerdown', { isTrusted: true, target: ballHost(env) });
  ball.fire('pointerdown', { isTrusted: true, button: 0, clientX: 10, clientY: 400 });
  env.win.fire('pointermove', { isTrusted: true, clientX: 10, clientY: 398 });
  assert.ok(panelOf(env), '還沒超過拖曳門檻');
  env.win.fire('pointermove', { isTrusted: true, clientX: 10, clientY: 300 });
  assert.equal(panelOf(env), null, '開始拖曳就關');
  env.win.fire('pointerup', { isTrusted: true });
  ball.fire('click', { isTrusted: true });
  assert.equal(panelOf(env), null, '拖曳後的 click 不會誤開');
  ballClick(env);
  assert.ok(panelOf(env), '之後照常開');
  // 視窗大小改變：重算位置（假 DOM 的球矩形固定，改視窗高度讓夾限生效）
  const top0 = panelOf(env).style.props.top;
  ballEl(env).rect = { top: 700, bottom: 740, left: 1156, right: 1196, width: 40, height: 40 };
  env.win.innerHeight = 300;
  env.win.fire('resize');
  assert.notEqual(panelOf(env).style.props.top, top0, '重算位置');
  env.win.innerHeight = 800;
  // 全螢幕：球與面板一起藏、面板關掉
  env.dom.document.fullscreenElement = env.dom.body;
  env.dom.document.fire('fullscreenchange');
  assert.equal(ballHost(env).style.props.display, 'none');
  assert.equal(panelOf(env), null);
  env.dom.document.fullscreenElement = null;
  env.dom.document.fire('fullscreenchange');
  assert.equal(ballHost(env).style.props.display, 'block');
  assert.deepEqual(env.by('web-panel').filter((d) => d.action === 'close').map((d) => d.why), ['ball', 'esc', 'outside', 'outside', 'drag', 'fullscreen']);
  assert.equal(env.requests.filter((r) => r.path !== '/api/settings').length + env.ticketReqs.length, 0, '開關面板不翻譯');
  // 站內播放器（Prime Video）開著時同樣藏起來並關面板
  const pv = makeEnv({ href: 'https://www.primevideo.com/detail/x', gmStore: paired(), pageFetch: async () => new Response('{}'), page: articlePage });
  ballClick(pv);
  assert.ok(panelOf(pv));
  pv.dom.body.appendChild(pv.h('div', { id: 'dv-web-player', class: 'dv-player-fullscreen' }));
  for (let i = 0; i < 3; i++) { pv.clock.runTimers(1000); await settle(pv); }
  assert.deepEqual(pv.by('player-open').map((d) => d.open), [true], '前提：播放器打開');
  assert.equal(ballHost(pv).style.props.display, 'none');
  assert.equal(panelOf(pv), null);
  assert.deepEqual(pv.by('web-panel').filter((d) => d.action === 'close').map((d) => d.why), ['player']);
});

test('0.9.4 C3：Alt+A 不經過面板，翻譯與還原照舊；面板開著時按 Alt+A 照常翻、面板的按鈕跟著變', async () => {
  const env = makeEnv({ gmStore: paired(), page: articlePage });
  await trigger(env, SETTINGS(), 'key');
  assert.equal(panelOf(env), null);
  assert.equal(env.by('web-trigger')[0].source, 'key');
  await answerAll(env);
  assert.ok(nextTr(byId(env, 'p1')));
  altA(env);
  assert.equal(env.dom.document.querySelectorAll('[data-imt-tr]').length, 0, 'Alt+A 還原');
  assert.equal(env.by('web-panel').length, 0, '沒有開過面板');
  ballClick(env);
  assert.equal(inPanel(env, 'main').textContent, 'Translate this page (Alt+A)');
  altA(env);
  assert.ok(panelOf(env), '面板留著');
  assert.equal(inPanel(env, 'main').textContent, 'Show original', '按鈕跟著變');
  assert.ok(nextTr(byId(env, 'p1')), '對照表立即重現');
});

test('0.9.4 C4：用量上限暫停時——面板的「顯示原文」是還原、「繼續翻譯」是繼續；Alt+A 照舊是繼續', async () => {
  const big = (h, dom) => {
    const main = h('main', {});
    for (let i = 0; i < 30; i++) main.appendChild(h('p', {}, `Paragraph ${String(i).padStart(2, '0')} ${'word '.repeat(779)}`));
    dom.body.appendChild(main);
  };
  const paused = async () => {
    const env = makeEnv({ gmStore: paired(), page: big });
    await trigger(env, SETTINGS({ webpage: { translateToBottom: true } }), 'key');
    await answerAll(env);
    assert.equal(env.by('web-budget')[0].paused, true, '前提：已暫停');
    return env;
  };
  const a = await paused();
  ballClick(a);
  assert.equal(inPanel(a, 'resume').hidden, false, '暫停中多一顆「繼續翻譯」');
  assert.equal(inPanel(a, 'resume').textContent, 'Continue translating');
  assert.equal(inPanel(a, 'main').textContent, 'Show original');
  tap(inPanel(a, 'main'));
  assert.equal(a.dom.document.querySelectorAll('[data-imt-tr]').length, 0, '顯示原文＝還原（不是繼續）');
  assert.deepEqual(a.by('web-restore').map((d) => d.why), ['user']);
  const n = a.syncs().length;
  await settle(a);
  assert.equal(a.syncs().length, n, '沒有繼續送');

  const b = await paused();
  ballClick(b);
  tap(inPanel(b, 'resume'));
  assert.equal(panelOf(b), null);
  await answerAll(b);
  assert.equal(b.syncs().length, 30, '繼續翻譯：其餘段落接著送');

  const c = await paused();
  altA(c);
  await answerAll(c);
  assert.equal(c.syncs().length, 30, 'Alt+A 在暫停時照舊是繼續');
  assert.equal(c.by('web-restore').length, 0);
});

test('0.9.4 C5：四種設定各自送出 PATCH /api/settings/quick（帶通行碼、只有那一個鍵、無原型物件）；不是使用者親手的事件不送', async () => {
  const env = makeEnv({ gmStore: paired(), page: articlePage });
  await openReady(env);
  pickLang(env, 'ja', false);
  tap(seg(env, 'mode', 'translation'), false);
  tap(seg(env, 'scope', 'all'), false);
  tap(inPanel(env, 'sw'), false);
  assert.equal(quickReqs(env).length, 0, '假事件都不送');
  const steps = [
    [() => pickLang(env, 'ja'), { targetLang: 'ja' }, { general: { targetLang: 'ja' } }],
    [() => tap(seg(env, 'mode', 'translation')), { displayMode: 'translation' }, { general: { targetLang: 'ja', displayMode: 'translation' } }],
    [() => tap(seg(env, 'scope', 'all')), { scope: 'all' }, { general: { targetLang: 'ja', displayMode: 'translation' }, webpage: { scope: 'all' } }],
    [() => tap(inPanel(env, 'sw')), { autoTranslateSite: { host: 'example.com', enabled: true } },
      { general: { targetLang: 'ja', displayMode: 'translation' }, webpage: { scope: 'all', autoTranslateSites: ['example.com'] } }],
  ];
  for (const [act, body, after] of steps) {
    const n = quickReqs(env).length;
    act();
    assert.equal(quickReqs(env).length, n + 1, JSON.stringify(body));
    const q = lastQuick(env);
    assert.equal(q.opts.method, 'PATCH');
    assert.equal(new URL(q.opts.url).pathname, QUICK);
    assert.deepEqual(q.body, body);
    assert.equal(q.opts.headers['X-Token'], SECRET);
    assert.equal(q.opts.headers['Content-Type'], 'application/json');
    assert.equal(Object.getPrototypeOf(q.opts), null);
    assert.equal(Object.getPrototypeOf(q.opts.headers), null);
    assert.equal(q.opts.anonymous, true);
    assert.ok(q.opts.timeout > 0, '明確的逾時');
    reply(q, 200, quickOk(after));
  }
  assert.equal(inPanel(env, 'lang').value, 'ja');
  assert.deepEqual(pressed(env, 'mode'), ['translation']);
  assert.deepEqual(pressed(env, 'scope'), ['all']);
  assert.equal(inPanel(env, 'sw').getAttribute('aria-checked'), 'true');
  assert.deepEqual(env.by('web-quick'), ['targetLang', 'displayMode', 'scope', 'autoTranslateSite'].map((key) => ({ ok: true, status: 200, key })));
  assert.equal(env.syncs().length + env.ticketReqs.length, 0, '這一頁沒在翻：只存設定');
  assert.ok(!env.requests.some((r) => r.opts.method === 'PUT'), '腳本不送 PUT /api/settings');
  noLeak(env, 'example.com/article');
  assert.ok(!JSON.stringify(env.by('web-quick')).includes('example.com'), '診斷不含主機名稱');
});

// 介面語言跟著預設目標語言（plans/yakuru-ui-lang-follow.md D3）：伺服器回的 uiLang 已是算好的語言，腳本不自己算
const ballLabel = (env) => ballEl(env).children.find((c) => c.tagName === 'SPAN').textContent;
test('介面語言跟著預設目標語言：面板改目標語言、回應的 uiLang 變了 → 面板照新語言重開、球上的字換、GM uiLang 更新；語言沒變不重開', async () => {
  const env = makeEnv({ gmStore: paired({ uiLang: 'zh-TW' }), page: articlePage });
  await openReady(env, SETTINGS({ general: { uiLang: 'zh-TW' } }));
  assert.equal(ballLabel(env), '譯');
  assert.equal(inPanel(env, 'main').textContent, '翻譯這一頁（Alt+A）');
  const first = panelOf(env);
  // 目標改英文 → 伺服器回 uiLang en
  pickLang(env, 'en');
  reply(lastQuick(env), 200, quickOk({ general: { targetLang: 'en', uiLang: 'en' } }));
  await settle(env);
  assert.notEqual(panelOf(env), first, '面板重建');
  assert.ok(panelOf(env), '面板照樣開著');
  assert.equal(inPanel(env, 'main').textContent, 'Translate this page (Alt+A)');
  assert.equal(panelOf(env).getAttribute('aria-label'), us.MESSAGES.en.webBallTitle, '面板標題換新語言');
  assert.equal(inPanel(env, 'lang').value, 'en');
  assert.equal(ballLabel(env), 'T', '球上的字換');
  assert.equal(ballEl(env).getAttribute('title'), us.MESSAGES.en.webBallTitle, '滑過的說明換');
  assert.equal(env.gmStore.uiLang, 'en', '選單讀的 GM uiLang 更新');
  assert.deepEqual(env.by('web-ball').filter((d) => d.action === 'lang'), [{ action: 'lang', from: 'zh-TW', to: 'en', reopen: true }]);
  // 重開時背景重讀：回應一樣 → 不再重開
  const again = settingsReqs(env).filter((r) => !r.replied && !r.aborted);
  for (const r of again) reply(r, 200, SETTINGS({ general: { targetLang: 'en', uiLang: 'en' } }));
  await settle(env);
  const second = panelOf(env);
  // 目標改日文 → ja
  pickLang(env, 'ja');
  reply(lastQuick(env), 200, quickOk({ general: { targetLang: 'ja', uiLang: 'ja' } }));
  await settle(env);
  assert.notEqual(panelOf(env), second);
  assert.equal(ballLabel(env), '訳');
  assert.equal(inPanel(env, 'main').textContent, 'このページを翻訳（Alt+A）');
  assert.equal(env.gmStore.uiLang, 'ja');
  for (const r of settingsReqs(env).filter((x) => !x.replied && !x.aborted)) reply(r, 200, SETTINGS({ general: { targetLang: 'ja', uiLang: 'ja' } }));
  await settle(env);
  // 介面語言固定（伺服器回的 uiLang 沒變）：改目標語言不重開
  const third = panelOf(env);
  const nLang = env.by('web-ball').filter((d) => d.action === 'lang').length;
  pickLang(env, 'ko');
  reply(lastQuick(env), 200, quickOk({ general: { targetLang: 'ko', uiLang: 'ja' } }));
  await settle(env);
  assert.equal(panelOf(env), third, '語言沒變不重建');
  assert.equal(inPanel(env, 'lang').value, 'ko');
  assert.equal(env.by('web-ball').filter((d) => d.action === 'lang').length, nLang);
  assert.equal(env.gmStore.uiLang, 'ja');
});

test('介面語言跟著預設目標語言：面板關著時（別處改了、讀設定才知道）只換球上的字與 GM uiLang；回應沒有認得的語言不寫 GM', async () => {
  const env = makeEnv({ gmStore: paired({ uiLang: 'en' }), page: articlePage });
  assert.equal(ballLabel(env), 'T');
  ballClick(env);
  ballClick(env);   // 開了又關：背景讀取還在路上
  assert.equal(panelOf(env), null);
  reply(settingsReqs(env)[0], 200, SETTINGS({ general: { targetLang: 'ja', uiLang: 'ja' } }));
  await settle(env);
  assert.equal(panelOf(env), null, '面板關著就不開');
  assert.equal(ballLabel(env), '訳');
  assert.equal(env.gmStore.uiLang, 'ja');
  assert.deepEqual(env.by('web-ball').filter((d) => d.action === 'lang'), [{ action: 'lang', from: 'en', to: 'ja', reopen: false }]);
  // 純函式：回應裡的語言不認得 → 不寫；和已存的相同 → 不寫
  assert.equal(us.uiLangToStore({ general: { uiLang: 'fr' } }, 'ja'), '');
  assert.equal(us.uiLangToStore({ general: { uiLang: 'ja' } }, 'ja'), '');
  assert.equal(us.uiLangToStore({ general: { uiLang: 'en' } }, 'ja'), 'en');
  assert.equal(us.uiLangToStore(null, ''), '');
});

test('0.9.4 C6：送出後到回應前控制項停用（主要按鈕、開設定頁不受影響）；晚到的舊背景讀取不會蓋掉新設定', async () => {
  const env = makeEnv({ gmStore: paired(), page: articlePage });
  ballClick(env);
  const bg = settingsReqs(env)[0];
  pickLang(env, 'ja');
  assert.equal(quickReqs(env).length, 1);
  assert.equal(inPanel(env, 'lang').disabled, true);
  for (const b of [...inPanel(env, 'mode').children, ...inPanel(env, 'scope').children]) assert.equal(b.disabled, true);
  assert.equal(inPanel(env, 'sw').disabled, true);
  assert.notEqual(inPanel(env, 'main').disabled, true);
  assert.notEqual(inPanel(env, 'open').disabled, true);
  // 停用中（假 DOM 不擋 disabled）：處理函式自己也不送
  tap(seg(env, 'mode', 'translation'));
  pickLang(env, 'ko');
  tap(inPanel(env, 'sw'));
  assert.equal(quickReqs(env).length, 1, '一次只送一筆');
  assert.equal(inPanel(env, 'lang').value, 'ja', '畫面照送出的值');
  reply(quickReqs(env)[0], 200, quickOk({ general: { targetLang: 'ja' } }));
  assert.equal(inPanel(env, 'lang').disabled, false);
  assert.equal(inPanel(env, 'lang').value, 'ja');
  reply(bg, 200, SETTINGS());   // 開面板時送出的背景讀取（舊的 zh-TW）晚到
  await settle(env);
  assert.equal(inPanel(env, 'lang').value, 'ja', '晚到的舊讀取不蓋掉');
  assert.equal(JSON.parse(env.gmStore.settingsCache).general.targetLang, 'ja');
  assert.deepEqual(env.by('web-panel').filter((d) => d.action === 'read').map((d) => d.stale), [true]);
  // 之後按主要按鈕：用新設定翻
  tap(inPanel(env, 'main'));
  await settle(env);
  assert.equal(env.syncs()[0].body.targetLang, 'ja');
});

test('0.9.4 C7：成功後設定快照更新；新建的腳本實例——開了「這個網站總是翻譯」下一次載入會自動翻，關了不會', async () => {
  const gmStore = paired();
  const env = makeEnv({ gmStore, page: articlePage });
  await openReady(env);
  tap(inPanel(env, 'sw'));
  assert.deepEqual(lastQuick(env).body, { autoTranslateSite: { host: 'example.com', enabled: true } });
  reply(lastQuick(env), 200, quickOk({ webpage: { autoTranslateSites: ['example.com'] } }));
  assert.equal(inPanel(env, 'sw').getAttribute('aria-checked'), 'true');
  const cache = JSON.parse(gmStore.settingsCache);
  assert.deepEqual(cache.webpage.autoTranslateSites, ['example.com']);
  assert.ok(!gmStore.settingsCache.includes(SECRET));
  await settle(env);
  assert.equal(env.syncs().length + env.ticketReqs.length, 0, '這一頁不動');
  const on = makeEnv({ gmStore, href: 'https://example.com/other', page: articlePage, autoSettings: SETTINGS({ webpage: { autoTranslateSites: ['example.com'] } }) });
  await settle(on);
  assert.deepEqual(on.by('web-auto').map((d) => d.translate), [true]);
  assert.equal(on.by('web-trigger')[0].source, 'auto');
  assert.ok(on.syncs().length >= 1, '下一次載入自動翻');
  assert.equal(gmStore['web.activeSites'], undefined, '自動翻譯不寫連續翻譯清單');
  // 關掉
  tap(inPanel(env, 'sw'));
  assert.deepEqual(lastQuick(env).body, { autoTranslateSite: { host: 'example.com', enabled: false } });
  reply(lastQuick(env), 200, quickOk());
  assert.equal(inPanel(env, 'sw').getAttribute('aria-checked'), 'false');
  assert.deepEqual(JSON.parse(gmStore.settingsCache).webpage.autoTranslateSites, []);
  const off = makeEnv({ gmStore, href: 'https://example.com/third', page: articlePage, autoSettings: SETTINGS() });
  await settle(off);
  assert.equal(off.by('web-auto').length, 0);
  assert.equal(off.requests.length + off.ticketReqs.length, 0, '關了不自動翻');
});

test('0.9.4 C8：明確失敗回到原狀並顯示訊息；逾時重讀設定並照讀到的畫', async () => {
  const cases = [
    [(q) => reply(q, 401, { error: { code: 'UNAUTHORIZED', message: 'x' } }), 'Access token rejected. Open the settings page once to pair again.', 401],
    [(q) => reply(q, 403, { error: { code: 'FORBIDDEN', message: 'x' } }), "Couldn't save. Try again in a moment.", 403],
    [(q) => reply(q, 404, { error: { code: 'NOT_FOUND', message: 'x' } }), "Couldn't save. Try again in a moment.", 404],
    [(q) => reply(q, 405, { error: { code: 'METHOD_NOT_ALLOWED', message: 'x' } }), "Couldn't save. Try again in a moment.", 405],
    [(q) => reply(q, 400, { error: { code: 'INVALID_SETTINGS', message: 'x' } }), "Couldn't save. Try again in a moment.", 400],
    [(q) => reply(q, 500, { error: { code: 'CONFIG_WRITE_FAILED', message: 'x' } }), "Couldn't save. Try again in a moment.", 500],
    [(q) => q.opts.onerror({}), "Can't reach the translation server. Make sure it's running. If you have uninstalled Yakuru, remove this script in Tampermonkey.", 0],
  ];
  for (const [fail, text, status] of cases) {
    const env = makeEnv({ gmStore: paired(), page: articlePage });
    await openReady(env);
    tap(seg(env, 'mode', 'translation'));
    assert.deepEqual(pressed(env, 'mode'), ['translation'], '送出中先照新值畫');
    fail(lastQuick(env));
    assert.deepEqual(pressed(env, 'mode'), ['dual'], `${status}：回到原狀`);
    assert.equal(inPanel(env, 'lang').disabled, false);
    assert.equal(msgText(env), text, String(status));
    assert.deepEqual(env.by('web-quick').map((d) => [d.ok, d.status, d.key]), [[false, status, 'displayMode']]);
    assert.equal(JSON.parse(env.gmStore.settingsCache).general.displayMode, 'dual');
    // 下一個操作清掉訊息
    tap(seg(env, 'scope', 'all'));
    assert.equal(msgText(env), '');
  }
  // 逾時：不回滾、重讀設定照讀到的畫（讀完前控制項維持停用）
  for (const [server, want] of [[SETTINGS({ webpage: { scope: 'all' } }), ['all']], [SETTINGS(), ['main']]]) {
    const env = makeEnv({ gmStore: paired(), page: articlePage });
    await openReady(env);
    tap(seg(env, 'scope', 'all'));
    const n = settingsReqs(env).length;
    lastQuick(env).opts.ontimeout();
    assert.equal(settingsReqs(env).length, n + 1, '重讀一次設定');
    assert.deepEqual(pressed(env, 'scope'), ['all'], '不直接回滾');
    assert.equal(inPanel(env, 'lang').disabled, true, '讀完前維持停用');
    reply(settingsReqs(env)[n], 200, server);
    assert.deepEqual(pressed(env, 'scope'), want);
    assert.equal(inPanel(env, 'lang').disabled, false);
    assert.equal(msgText(env), '');
    assert.equal(JSON.parse(env.gmStore.settingsCache).webpage.scope, want[0]);
    assert.deepEqual(env.by('web-quick').map((d) => [d.ok, d.key, d.failure]), [[null, 'scope', 'timeout']]);
  }
  // 逾時後重讀也失敗：回到手上的設定、顯示沒有存成功
  const env = makeEnv({ gmStore: paired(), page: articlePage });
  await openReady(env);
  tap(seg(env, 'scope', 'all'));
  lastQuick(env).opts.ontimeout();
  settingsReqs(env).pop().opts.onerror({});
  assert.deepEqual(pressed(env, 'scope'), ['main']);
  assert.equal(msgText(env), "Couldn't save. Try again in a moment.");
});

test('0.9.4 C9：已翻譯時切顯示方式——畫面立刻變、沒有翻譯請求、不重新開始（一般段落與按鈕段落各一）', async () => {
  const page = (h, dom) => {
    dom.html.setAttribute('lang', 'ja');
    dom.body.appendChild(h('main', {}, h('p', { id: 'jp' }, 'これは日本語の段落です。'), capcomForm(h, 1)));
  };
  const env = makeEnv({ gmStore: paired(), page });
  await trigger(env, SETTINGS(), 'key');
  await answerAll(env);
  const jp = byId(env, 'jp');
  const label = byId(env, 'btn1').children[1];
  assert.ok(nextTr(jp), '前提：一般段落已翻');
  assert.ok(trOf(byId(env, 'btn1')), '前提：按鈕段落已翻');
  const sent = env.syncs().length + env.ticketReqs.length;
  ballClick(env);
  tap(seg(env, 'mode', 'translation'));
  reply(lastQuick(env), 200, quickOk({ general: { displayMode: 'translation' } }));
  assert.equal(jp.childNodes[0].nodeValue, '譯:これは日本語の段落です。', '一般段落：立刻原地換字');
  assert.equal(label.childNodes[0].nodeValue, '譯:カートに追加する', '按鈕段落：立刻原地換字');
  assert.equal(env.dom.document.querySelectorAll('[data-imt-tr]').length, 0, '譯文元素拿掉');
  await settle(env);
  assert.equal(env.syncs().length + env.ticketReqs.length, sent, '沒有翻譯請求');
  tap(seg(env, 'mode', 'dual'));
  reply(lastQuick(env), 200, quickOk());
  assert.equal(jp.childNodes[0].nodeValue, 'これは日本語の段落です。', '切回雙語：原文放回');
  assert.equal(label.childNodes[0].nodeValue, 'カートに追加する');
  assert.ok(nextTr(jp) && trOf(byId(env, 'btn1')), '譯文元素回來');
  await settle(env);
  assert.equal(env.syncs().length + env.ticketReqs.length, sent);
  assert.equal(env.by('web-restore').length, 0, '不重新開始');
  assert.equal(env.by('web-start').length, 1);
  assert.deepEqual(env.by('web-error'), []);
});

test('0.9.4 C10：已翻譯時改語言／範圍會重新開始（原本的啟動方式；已翻過的直接用記住的譯文）；連續翻譯的記錄不新增也不延長；翻到一半改也不出錯', async () => {
  // 親手（Alt+A）啟動：改語言 → 還原後用新語言重新開始；改回原語言用記住的譯文
  let now = 10_000_000;
  const gmStore = paired();
  const env = makeEnv({ gmStore, page: articlePage, now: () => now });
  await trigger(env, SETTINGS(), 'key');
  await answerAll(env);
  const rec0 = gmStore['web.activeSites'];
  assert.ok(JSON.parse(rec0)['https://example.com'], '前提：親手啟動寫了連續翻譯清單');
  now += 60 * 1000;
  ballClick(env);
  pickLang(env, 'ja');
  reply(lastQuick(env), 200, quickOk({ general: { targetLang: 'ja' } }));
  assert.deepEqual(env.by('web-restore').map((d) => d.why), ['settings']);
  assert.deepEqual(env.by('web-start').map((d) => d.trigger), ['key', 'key'], '照原本的啟動方式');
  assert.equal(gmStore['web.activeSites'], rec0, '重新開始不新增、不延長連續翻譯的期限');
  await settle(env);
  const re = env.live();
  assert.ok(re.length >= 1);
  assert.equal(re[0].body.targetLang, 'ja');
  await answerAll(env);
  assert.equal(nextTr(byId(env, 'p1')).getAttribute('lang'), 'ja');
  assert.equal(JSON.parse(gmStore['web.activeSites'])['https://example.com'].hardUntil, JSON.parse(rec0)['https://example.com'].hardUntil,
    '12 小時硬上限不變（批次完成時的往後延是既有規則：只在還有效時延 until）');
  const n1 = env.syncs().length;
  pickLang(env, 'zh-TW');
  reply(lastQuick(env), 200, quickOk());
  await settle(env);
  assert.equal(env.syncs().length, n1, '改回原語言：用記住的譯文，不送請求');
  assert.equal(nextTr(byId(env, 'p1')).getAttribute('lang'), 'zh-Hant-TW');
  // 範圍：main → all 補翻選單與頁尾（主文用記住的）；all → main 拿掉且零請求
  tap(seg(env, 'scope', 'all'));
  reply(lastQuick(env), 200, quickOk({ webpage: { scope: 'all' } }));
  await settle(env);
  const added = env.live().flatMap((r) => r.body.items.map((it) => it.text));
  assert.ok(added.includes('Navigation menu item') && added.includes('Footer copyright text'), added.join('|'));
  assert.ok(!added.some((s) => s.startsWith('First paragraph')), '主文用記住的譯文');
  await answerAll(env);
  assert.ok(nextTr(env.dom.document.querySelector('nav p')));
  const n2 = env.syncs().length;
  tap(seg(env, 'scope', 'main'));
  reply(lastQuick(env), 200, quickOk());
  await settle(env);
  assert.equal(env.syncs().length, n2, '切回主要內容：零請求');
  assert.equal(nextTr(env.dom.document.querySelector('nav p')), null, '選單的譯文拿掉');
  assert.ok(nextTr(byId(env, 'p1')));

  // 自動啟動的頁面：改語言後照自動的語義重新開始，連續翻譯清單沒有被新增
  const auto = makeEnv({ gmStore: paired({ settingsCache: cacheOf({ webpage: { autoTranslate: true } }) }), page: articlePage, autoSettings: SETTINGS({ webpage: { autoTranslate: true } }) });
  await settle(auto);
  await answerAll(auto);
  assert.equal(auto.by('web-trigger')[0].source, 'auto');
  ballClick(auto);
  pickLang(auto, 'ja');
  reply(lastQuick(auto), 200, quickOk({ general: { targetLang: 'ja' }, webpage: { autoTranslate: true } }));
  assert.deepEqual(auto.by('web-start').map((d) => d.trigger), ['auto', 'auto']);
  await answerAll(auto);
  assert.equal(auto.gmStore['web.activeSites'], undefined, '自動啟動：沒有新增連續翻譯的記錄');

  // 翻到一半改語言：在飛的請求取消、不出錯，新語言照常翻完
  const mid = makeEnv({ gmStore: paired(), page: manyPage(30) });
  await trigger(mid, SETTINGS(), 'key');
  const inflight = mid.live();
  assert.ok(inflight.length >= 1);
  ballClick(mid);
  pickLang(mid, 'ko');
  reply(lastQuick(mid), 200, quickOk({ general: { targetLang: 'ko' } }));
  assert.ok(inflight.every((r) => r.aborted), '舊語言的請求取消');
  await settle(mid);
  await answerAll(mid);
  assert.equal(mid.dom.document.querySelectorAll('[data-imt-tr]').length, 30);
  assert.ok(mid.syncs().slice(inflight.length).every((r) => r.body.targetLang === 'ko'));
  assert.deepEqual(mid.by('web-error'), []);

  // 這一頁沒在翻：只存設定
  const idle = makeEnv({ gmStore: paired(), page: articlePage });
  await openReady(idle);
  pickLang(idle, 'ja');
  reply(lastQuick(idle), 200, quickOk({ general: { targetLang: 'ja' } }));
  tap(seg(idle, 'scope', 'all'));
  reply(lastQuick(idle), 200, quickOk({ general: { targetLang: 'ja' }, webpage: { scope: 'all' } }));
  await settle(idle);
  assert.equal(idle.syncs().length + idle.ticketReqs.length, 0);
  assert.equal(idle.by('web-start').length, 0);
});

test('0.9.4 C11：「這個網站總是翻譯」開關的顯示狀態（全域開著、上層網域涵蓋、清單有、清單沒有、主機名稱不能用）', async () => {
  const open = (patch, href = 'https://example.com/article') => {
    const env = makeEnv({ gmStore: paired({ settingsCache: cacheOf(patch) }), href, page: articlePage });
    ballClick(env);
    return env;
  };
  const sw = (env) => inPanel(env, 'sw');
  // 全域開著：顯示開、不能按、說明
  const all = open({ webpage: { autoTranslate: true } });
  assert.equal(sw(all).getAttribute('aria-checked'), 'true');
  assert.equal(sw(all).disabled, true);
  assert.equal(noteText(all), 'All sites are translated automatically. Change this on the settings page.');
  tap(sw(all));
  assert.equal(quickReqs(all).length, 0);
  // 只被上層網域涵蓋：顯示開、說明直接顯示、按了不送
  const parent = open({ webpage: { autoTranslateSites: ['example.com'] } }, 'https://shop.example.com/a');
  assert.equal(sw(parent).getAttribute('aria-checked'), 'true');
  assert.notEqual(sw(parent).disabled, true);
  assert.equal(noteText(parent), 'A parent domain rule covers this site. Change it on the settings page.', '說明一畫出來就顯示');
  tap(sw(parent));
  assert.equal(quickReqs(parent).length, 0, '不送');
  // 清單有（設定頁加的網址形式也算）：顯示開，按了送「移除」
  const on = open({ webpage: { autoTranslateSites: ['https://Example.com/'] } });
  assert.equal(sw(on).getAttribute('aria-checked'), 'true');
  assert.equal(noteText(on), '');
  tap(sw(on));
  assert.deepEqual(lastQuick(on).body, { autoTranslateSite: { host: 'example.com', enabled: false } });
  // 清單沒有：顯示關，按了送「加入」（host 只從網址的主機名稱取、已正規化）
  const off = open({}, 'https://WWW.Example.com:8443/a?b#c');
  assert.equal(sw(off).getAttribute('aria-checked'), 'false');
  tap(sw(off));
  assert.deepEqual(lastQuick(off).body, { autoTranslateSite: { host: 'www.example.com', enabled: true } });
  // 主機名稱算不出來（IPv6）：不能按、說明、不送
  const v6 = open({}, 'http://[::1]:8080/x');
  assert.equal(sw(v6).getAttribute('aria-checked'), 'false');
  assert.equal(sw(v6).disabled, true);
  assert.equal(noteText(v6), "This address isn't a regular domain name, so it can't be added.");
  tap(sw(v6));
  assert.equal(quickReqs(v6).length, 0);
  // （「在停用的網站清單裡」那一種：停用網站不掛球，面板打不開；狀態判斷由純函式測試涵蓋）
});

test('0.9.4 C12：沒配對／伺服器沒開／通行碼錯：面板照開、訊息正確、主要按鈕照現有流程不卡', async () => {
  const none = makeEnv({ gmStore: { uiLang: 'en' }, page: articlePage });
  ballClick(none);
  assert.ok(panelOf(none));
  assert.equal(msgText(none), 'Not paired yet. Open the settings page once.');
  assert.equal(none.requests.length, 0, '沒配對不讀設定');
  tap(seg(none, 'mode', 'translation'));
  assert.equal(none.requests.length, 0, '控制項一按只提示、不送');
  assert.deepEqual(pressed(none, 'mode'), ['dual']);
  assert.equal(msgText(none), 'Not paired yet. Open the settings page once.');
  tap(inPanel(none, 'open'));
  assert.deepEqual(none.win.opened, [['http://127.0.0.1:8787/settings', '_blank', 'noopener']], '沒配對：開預設位址的設定頁');
  ballClick(none);
  tap(inPanel(none, 'main'));
  assert.equal(bubbleText(none), 'Not paired yet. Open the settings page once.', '主要按鈕：現有的提示');
  assert.equal(none.requests.length, 0);

  const down = makeEnv({ gmStore: paired(), page: articlePage });
  ballClick(down);
  settingsReqs(down)[0].opts.onerror({});
  assert.equal(msgText(down), "Can't reach the translation server. Make sure it's running. If you have uninstalled Yakuru, remove this script in Tampermonkey.");
  tap(inPanel(down, 'open'));
  assert.deepEqual(down.win.opened, [[`${ORIGIN}/settings`, '_blank', 'noopener']], '已配對：開配對的伺服器的設定頁');
  ballClick(down);
  tap(inPanel(down, 'main'));
  settingsReqs(down).pop().opts.onerror({});
  assert.equal(bubbleText(down), "Can't reach the translation server. Make sure it's running. If you have uninstalled Yakuru, remove this script in Tampermonkey.");
  assert.equal(down.dom.document.querySelectorAll('[data-imt-tr]').length, 0);
  ballClick(down);
  assert.ok(panelOf(down), '之後照樣打得開');

  const bad = makeEnv({ gmStore: paired(), page: articlePage });
  ballClick(bad);
  reply(settingsReqs(bad)[0], 401, { error: { code: 'UNAUTHORIZED', message: 'x' } });
  assert.equal(msgText(bad), 'Access token rejected. Open the settings page once to pair again.');
  const slow = makeEnv({ gmStore: paired(), page: articlePage });
  ballClick(slow);
  settingsReqs(slow)[0].opts.ontimeout();
  assert.equal(msgText(slow), "Can't reach the translation server. Make sure it's running. If you have uninstalled Yakuru, remove this script in Tampermonkey.");
  for (const e of [none, down, bad, slow]) assert.deepEqual(e.by('web-error'), []);
});

test('0.9.4 C13：網頁輸入框有焦點時按面板的按鈕與開關，焦點還在輸入框（按下時擋掉預設動作；下拉選單例外）', async () => {
  const env = makeEnv({ gmStore: paired(), page: (h, dom) => { articlePage(h, dom); dom.body.appendChild(h('input', { id: 'q' })); } });
  const input = byId(env, 'q');
  env.dom.document.activeElement = input;
  await openReady(env);
  const p = panelOf(env);
  const ctls = [seg(env, 'mode', 'translation'), seg(env, 'scope', 'all'), inPanel(env, 'sw'), inPanel(env, 'main'), inPanel(env, 'open'), p];
  for (const target of ctls) {
    for (const type of ['pointerdown', 'mousedown']) {
      let prevented = false;
      p.fire(type, { isTrusted: true, target, preventDefault() { prevented = true; } });   // 真瀏覽器裡由控制項冒泡到面板
      assert.equal(prevented, true, `${type} ${target.className || target.tagName}`);
    }
  }
  for (const target of [inPanel(env, 'lang'), inPanel(env, 'lang').children[0]]) {
    let prevented = false;
    p.fire('mousedown', { isTrusted: true, target, preventDefault() { prevented = true; } });
    assert.equal(prevented, false, '下拉選單照常拿焦點');
  }
  tap(seg(env, 'mode', 'translation'));
  reply(lastQuick(env), 200, quickOk({ general: { displayMode: 'translation' } }));
  tap(inPanel(env, 'sw'));
  reply(lastQuick(env), 200, quickOk({ general: { displayMode: 'translation' }, webpage: { autoTranslateSites: ['example.com'] } }));
  assert.equal(env.dom.document.activeElement, input, '焦點還在輸入框');
});

test('0.9.4 審查 #1：已停止（halted）的頁面改語言或範圍 → 存成功後還原成原文、不自動重新開始；改顯示方式照舊就地切換', async () => {
  const halted = async () => {
    const env = makeEnv({ gmStore: paired(), page: manyPage(30) });
    await trigger(env, SETTINGS(), 'key');
    const [a, b] = env.live();
    reply(a, 200, echo(a));
    await settle(env);
    reply(b, 403, { error: { code: 'FORBIDDEN', message: 'x' } });
    await settle(env);
    assert.deepEqual(env.by('web-stop').map((d) => d.reason), ['auth'], '前提：已停止');
    assert.ok(env.dom.document.querySelectorAll('[data-imt-tr]').length > 0, '前提：留著部分譯文');
    return env;
  };
  for (const [act, after] of [
    [(env) => pickLang(env, 'ja'), { general: { targetLang: 'ja' } }],
    [(env) => tap(seg(env, 'scope', 'all')), { webpage: { scope: 'all' } }],
  ]) {
    const env = await halted();
    const sent = env.syncs().length + env.ticketReqs.length;
    ballClick(env);
    act(env);
    reply(lastQuick(env), 200, quickOk(after));
    assert.equal(env.dom.document.querySelectorAll('[data-imt-tr]').length, 0, '譯文清掉');
    assert.deepEqual(env.by('web-restore').map((d) => d.why), ['settings']);
    assert.equal(inPanel(env, 'main').textContent, 'Translate this page (Alt+A)', '回到沒在翻');
    await settle(env);
    assert.equal(env.syncs().length + env.ticketReqs.length, sent, '不自動重新開始、沒有新的翻譯請求');
    assert.equal(env.by('web-start').length, 1);
  }
  // 改顯示方式：照舊就地切換，不還原
  const env = await halted();
  const n = env.dom.document.querySelectorAll('[data-imt-tr]').length;
  ballClick(env);
  tap(seg(env, 'mode', 'translation'));
  reply(lastQuick(env), 200, quickOk({ general: { displayMode: 'translation' } }));
  assert.equal(env.dom.document.querySelectorAll('[data-imt-tr]').length, 0, '譯文元素拿掉');
  assert.equal(textsUnder(env.dom.body).filter((s) => /^譯:/.test(s)).length, n, '已翻的段落就地換字');
  assert.equal(env.by('web-restore').length, 0);
});

// ---- A12 懸浮球面板換網頁模型（plans/imt-lite-ball-model.md「定案設計」） ----
const ALL_MODELS = ['opus', 'sonnet', 'haiku', 'plamo', 'google'];
const MS = (model, list = ALL_MODELS, patch = {}) => SETTINGS({ ...patch, models: { webpage: model }, meta: list === null ? {} : { webpageModels: list } });
const pickModel = (env, v, trusted = true) => { const s = inPanel(env, 'model'); s.value = v; s.fire('change', { isTrusted: trusted }); };
const modelOpts = (env) => inPanel(env, 'model').children.map((o) => [o.value, o.textContent]);
const mnoteText = (env) => (inPanel(env, 'mnote').hidden ? '' : inPanel(env, 'mnote').textContent);
const closePanelEsc = (env) => env.win.fire('keydown', { isTrusted: true, key: 'Escape', altKey: false });

test('A12 面板的翻譯模型下拉：選項照伺服器清單（英文介面的名稱）、目前的值選中；選了送 PATCH {webpageModel}（只有這個鍵）、寫入中停用；假事件、同值不送', async () => {
  const env = makeEnv({ gmStore: paired(), page: articlePage });
  await openReady(env, MS('google', ['opus', 'sonnet', 'haiku', 'google']));
  assert.deepEqual(modelOpts(env), [['opus', 'Opus'], ['sonnet', 'Sonnet'], ['haiku', 'Haiku'], ['google', 'Google Translate']], '沒有 PLaMo 檔：不列');
  assert.equal(inPanel(env, 'model').value, 'google');
  assert.notEqual(inPanel(env, 'model').disabled, true);
  assert.equal(mnoteText(env), '');
  pickModel(env, 'haiku', false);
  pickModel(env, 'google');
  assert.equal(quickReqs(env).length, 0, '假事件、同值都不送');
  pickModel(env, 'haiku');
  assert.equal(quickReqs(env).length, 1);
  assert.deepEqual(lastQuick(env).body, { webpageModel: 'haiku' });
  assert.equal(inPanel(env, 'model').disabled, true, '寫入中停用');
  assert.equal(inPanel(env, 'model').value, 'haiku', '寫入中顯示送出的值');
  reply(lastQuick(env), 200, quickOk({ models: { webpage: 'haiku' } }));
  await settle(env);
  assert.equal(inPanel(env, 'model').value, 'haiku');
  assert.notEqual(inPanel(env, 'model').disabled, true);
  assert.deepEqual(env.by('web-quick'), [{ ok: true, status: 200, key: 'webpageModel' }]);
  assert.deepEqual(env.by('web-model').map((d) => [d.from, d.to]), [['google', 'haiku']]);
  assert.equal(env.syncs().length + env.ticketReqs.length, 0, '這一頁沒在翻：只存設定');
  // 不在清單的值不送（例如網頁改了下拉的值）
  pickModel(env, 'plamo');
  assert.equal(quickReqs(env).length, 1, 'plamo 不在清單：不送');
  noLeak(env, 'example.com/article');
});

test('A12 目前的值不在清單（PLaMo 檔案被刪）→ 照樣列出並標「找不到」；中文、日文介面的名稱照設定頁', async () => {
  const env = makeEnv({ gmStore: paired(), page: articlePage });
  await openReady(env, MS('plamo', ['opus', 'sonnet', 'haiku', 'google']));
  assert.deepEqual(modelOpts(env).map((o) => o[0]), ['opus', 'sonnet', 'haiku', 'google', 'plamo']);
  assert.equal(modelOpts(env)[4][1], 'PLaMo 3 (local) (not found)');
  assert.equal(inPanel(env, 'model').value, 'plamo');
  assert.equal(quickReqs(env).length, 0);
  for (const [lang, plamo, google] of [['zh-TW', 'PLaMo 3（本機）', 'Google 翻譯'], ['ja', 'PLaMo 3（ローカル）', 'Google 翻訳']]) {
    const e = makeEnv({ gmStore: paired({ uiLang: lang }), page: articlePage });
    await openReady(e, MS('google', ALL_MODELS, { general: { uiLang: lang } }));
    assert.deepEqual(modelOpts(e).slice(3), [['plamo', plamo], ['google', google]], lang);
  }
});

test('A12 清單三種狀態：還沒讀到 → 只列目前的值、不能選；舊伺服器（沒有 meta.webpageModels）→ 不能選＋說明、之後開面板不再重讀；有清單 → 每次開面板都重讀', async () => {
  // 還沒讀到：快照裡的值先畫出來
  const env = makeEnv({ gmStore: paired({ settingsCache: cacheOf({ models: { webpage: 'haiku' } }) }), page: articlePage });
  ballClick(env);
  assert.deepEqual(modelOpts(env), [['haiku', 'Haiku']]);
  assert.equal(inPanel(env, 'model').disabled, true);
  assert.equal(mnoteText(env), '', '還不知道是不是舊伺服器：不顯示說明');
  reply(settingsReqs(env)[0], 200, MS('haiku', null));
  await settle(env);
  assert.deepEqual(modelOpts(env), [['haiku', 'Haiku']]);
  assert.equal(inPanel(env, 'model').disabled, true, '舊伺服器：不能切換');
  assert.equal(mnoteText(env), 'Update (restart) the server to switch here');
  closePanelEsc(env);
  ballClick(env);
  assert.equal(settingsReqs(env).length, 1, '舊伺服器：開面板不再重讀');
  // 有清單：每次開都重讀（別的分頁改了也看得到）
  const env2 = makeEnv({ gmStore: paired(), page: articlePage });
  await openReady(env2, MS('google'));
  closePanelEsc(env2);
  await openReady(env2, MS('sonnet', ['opus', 'sonnet', 'haiku', 'google']));
  assert.equal(settingsReqs(env2).length, 2, '第二次開也讀');
  assert.equal(inPanel(env2, 'model').value, 'sonnet', '讀到別處改過的值');
  assert.deepEqual(modelOpts(env2).map((o) => o[0]), ['opus', 'sonnet', 'haiku', 'google'], 'PLaMo 不見了也跟著更新');
});

test('A12 換模型＝整頁重翻：翻譯中換 → 記住的譯文丟掉、整頁重新送（不從對照表拿）；已停下的頁面換 → 也重翻；沒在翻時換 → 下次翻全部重送；只改顯示方式不丟對照表', async () => {
  const N = 6;
  // 翻譯中
  const env = makeEnv({ gmStore: paired(), page: manyPage(N) });
  await trigger(env, MS('google'), 'key');
  await answerAll(env);
  assert.equal(sentTexts(env).length, N, '前提：全部翻完');
  ballClick(env);
  const bg = settingsReqs(env).filter((r) => !r.replied && !r.aborted);
  if (bg.length) reply(bg[bg.length - 1], 200, MS('google'));
  await settle(env);
  pickModel(env, 'haiku');
  reply(lastQuick(env), 200, quickOk({ models: { webpage: 'haiku' } }));
  await settle(env);
  assert.deepEqual(env.by('web-restore').map((d) => d.why), ['settings']);
  assert.equal(env.by('web-start').length, 2, '重新開始');
  await answerAll(env);
  assert.equal(sentTexts(env).length, 2 * N, '每段都用新模型重送一次');

  // 已停下（Google 出錯停下）
  const h = makeEnv({ gmStore: paired(), page: manyPage(30) });
  await trigger(h, MS('google'), 'key');
  const [a, b] = h.live();
  reply(a, 200, echo(a));
  await settle(h);
  reply(b, 503, { error: { code: 'GOOGLE_UNAVAILABLE', message: 'x' } });
  await settle(h);
  assert.equal(h.by('web-stop').length, 1, '前提：已停下');
  ballClick(h);
  const hb = settingsReqs(h).filter((r) => !r.replied && !r.aborted);
  if (hb.length) reply(hb[hb.length - 1], 200, MS('google'));
  await settle(h);
  const sentBefore = sentTexts(h).length;
  pickModel(h, 'haiku');
  reply(lastQuick(h), 200, quickOk({ models: { webpage: 'haiku' } }));
  await settle(h);
  assert.equal(h.by('web-start').length, 2, '停下的頁面也重新開始');
  assert.ok(h.live().length > 0 && sentTexts(h).length > sentBefore, '真的送出新的請求');

  // 沒在翻：只改顯示方式 → 對照表保留（再翻不送）；換模型 → 再翻全部重送
  const o = makeEnv({ gmStore: paired(), page: manyPage(N) });
  await trigger(o, MS('google'), 'key');
  await answerAll(o);
  click(o);   // 還原
  assert.deepEqual(o.by('web-restore').map((d) => d.why), ['user']);
  await openReady(o, MS('google'));
  tap(seg(o, 'mode', 'translation'));
  reply(lastQuick(o), 200, quickOk({ general: { displayMode: 'translation' }, models: { webpage: 'google' } }));
  await settle(o);
  closePanelEsc(o);
  altA(o);
  await settle(o);
  assert.equal(sentTexts(o).length, N, '沒換模型：用記住的譯文、不送');
  altA(o);   // 還原
  await openReady(o, MS('google'));
  pickModel(o, 'sonnet');
  reply(lastQuick(o), 200, quickOk({ general: { displayMode: 'translation' }, models: { webpage: 'sonnet' } }));
  await settle(o);
  assert.equal(o.by('web-start').length, 2, '沒在翻：換模型不自動開始');
  closePanelEsc(o);
  altA(o);
  await settle(o);
  await answerAll(o);
  assert.equal(sentTexts(o).length, 2 * N, '換了模型：全部重送');
});

test('0.9.4 審查 #2：清單同時有這個主機與上層網域 → 關掉後只剩上層網域：開關是開、說明一畫出來就顯示；再按不送請求', async () => {
  const sites = ['a.example.com', 'example.com'];
  const env = makeEnv({ gmStore: paired({ settingsCache: cacheOf({ webpage: { autoTranslateSites: sites } }) }), href: 'https://a.example.com/x', page: articlePage });
  await openReady(env, SETTINGS({ webpage: { autoTranslateSites: sites } }));
  assert.equal(inPanel(env, 'sw').getAttribute('aria-checked'), 'true');
  assert.equal(noteText(env), '', '清單裡有這個主機：沒有說明');
  tap(inPanel(env, 'sw'));
  assert.deepEqual(lastQuick(env).body, { autoTranslateSite: { host: 'a.example.com', enabled: false } });
  reply(lastQuick(env), 200, quickOk({ webpage: { autoTranslateSites: ['example.com'] } }));
  assert.equal(inPanel(env, 'sw').getAttribute('aria-checked'), 'true', '仍被上層網域涵蓋');
  assert.equal(noteText(env), 'A parent domain rule covers this site. Change it on the settings page.', '說明直接顯示');
  const n = quickReqs(env).length;
  tap(inPanel(env, 'sw'));
  assert.equal(quickReqs(env).length, n, '再按不送');
});

// ---------------------------------------------------------------------------
// 0.9.7：帶小圖示的段落、連結硬條件（譯文要在連結裡、點得到）。原地換字之後（plans/imt-lite-web-redesign.md）
// 僅譯文模式不再有藏法：每個文字節點原地換字，連結、按鈕、圖示都是原本的元素；雙語的插入位置照舊
// ---------------------------------------------------------------------------

const isTr = (n) => !!n && n.nodeType === 1 && n.getAttribute('data-imt-tr') === '1';
const allTr = (env) => env.dom.document.querySelectorAll('[data-imt-tr]');
const within = (n, anc) => { for (let k = n; k; k = k.parentNode) if (k === anc) return true; return false; };
async function switchMode(env, mode, webpage) {
  ballClick(env);
  tap(seg(env, 'mode', mode));
  reply(lastQuick(env), 200, quickOk({ general: { displayMode: mode }, ...(webpage ? { webpage } : {}) }));
  ballClick(env);   // 關面板
  await settle(env);
}

// 三種商店連結形狀：LI > A[flex] > (SPAN[flex](svg) + SPAN[block](字))、
// LI > A[flex] > (SPAN[block](SPAN(svg)) + SPAN[block](字))、DIV > A[flex] > (SPAN[display:none](SPAN(1 字)) + FIGURE(img) + SPAN[block](字))
function iconLinkPage(h, dom) {
  dom.html.setAttribute('lang', 'en');
  dom.body.appendChild(h('main', {},
    h('ul', {},
      h('li', { id: 'a1' }, h('a', { id: 'la1', href: '/guide', css: { display: 'flex' } },
        h('span', { id: 'ia1', css: { display: 'flex' } }, h('svg', {}, h('path', {}))),
        h('span', { id: 'ta1', css: { display: 'block', fontSize: '13px', fontWeight: '700', lineHeight: '18px', color: 'rgb(150, 0, 0)' } }, 'Open the user guide'))),
      h('li', { id: 'b1' }, h('a', { id: 'lb1', href: '/orders', css: { display: 'flex' } },
        h('span', { id: 'ib1', css: { display: 'block' } }, h('span', {}, h('svg', {}, h('path', {})))),
        h('span', { id: 'tb1', css: { display: 'block' } }, 'Check your order history')))),
    h('div', { id: 'c1' }, h('a', { id: 'lc1', href: '/bundle', css: { display: 'flex' } },
      h('span', { css: { display: 'none' } }, h('span', {}, 'N')),
      h('figure', { id: 'fc1' }, h('img', { src: 'x.png', alt: '' })),
      h('span', { id: 'tc1', css: { display: 'block' } }, 'Limited edition bundle set')))));
}

function checkIconLinks(env, mode, tag) {
  for (const [p, label] of [['a1', 'ta1'], ['b1', 'tb1'], ['c1', 'tc1']]) {
    const P = byId(env, p);
    const L = byId(env, label);
    const at = `${tag}／${p}`;
    if (mode === 'translation') {
      assert.equal(L.childNodes[0].nodeValue, `譯:${L.childNodes[0].nodeValue.replace(/^譯:/, '')}`, `${at}：帶字的 SPAN 原地換字`);
      assert.match(L.childNodes[0].nodeValue, /^譯:/, at);
      assert.equal(allTr(env).filter((t) => within(t, P) || t === P.nextSibling).length, 0, `${at}：沒有譯文元素`);
    } else {
      const trs = allTr(env).filter((t) => within(t, P) || t === P.nextSibling);
      assert.equal(trs.length, 1, `${at}：一段一個譯文`);
      assert.equal(isTr(L.nextSibling), false, `${at}：雙語時位置照舊（不插在帶字 SPAN 後面）`);
      if (p === 'c1') assert.ok(nextTr(P), `${at}：外掛式照舊插在段落後面`);
      else assert.equal(P.childNodes[P.childNodes.length - 1], trOf(P), `${at}：內嵌式照舊在段落最後`);
    }
  }
}

test('0.9.7→原地換字 帶小圖示的連結（三種商店形狀）：僅譯文只換帶字 SPAN 裡的文字、圖示與連結原封不動；雙語位置照舊；還原和觸發前完全相同', async () => {
  for (const displayMode of ['dual', 'translation']) {
    const env = makeEnv({ gmStore: paired(), page: iconLinkPage });
    const before = pageSnap(env);
    const shapeBefore = shape(env.dom.body);
    await trigger(env, SETTINGS({ general: { displayMode } }));
    assert.deepEqual(sentTexts(env).sort(), ['Check your order history', 'Limited edition bundle set', 'Open the user guide']);
    await answerAll(env);
    checkIconLinks(env, displayMode, displayMode);
    if (displayMode === 'translation') assert.equal(shape(env.dom.body), shapeBefore, '版面形狀不變');
    click(env);
    await settle(env);
    assert.equal(pageSnap(env), before, `${displayMode}：還原後和觸發前完全相同`);
    assert.deepEqual(env.by('web-error'), []);
  }
});

test('0.9.7→原地換字 文字分散在多個子元素、帶字的根裡有被跳過的內容或表單元件、SUMMARY 旁有藏著的圖示：每個文字節點各自換字；被跳過的內容、輸入框原樣；按鈕在段落裡也照換', async () => {
  const page = (h, dom) => {
    dom.html.setAttribute('lang', 'en');
    dom.body.appendChild(h('main', {},
      h('ul', {},
        h('li', { id: 'd1' }, h('svg', {}, h('path', {})), h('span', { id: 'd1s' }, 'Free shipping '), h('b', { id: 'd1b' }, 'on every order')),
        h('li', { id: 'd2' }, h('a', { id: 'd2a', href: '/x', css: { display: 'flex' } }, h('svg', {}, h('path', {})),
          h('span', { id: 'd2w' }, h('span', {}, 'Members get '), h('b', {}, 'early access to sales')))),
        h('li', { id: 'e1' }, h('span', {}, h('svg', {}, h('path', {}))), h('label', { id: 'e1l' }, 'Quantity to order ', h('input', { type: 'number' }))),
        h('li', { id: 'e2' }, h('span', {}, h('svg', {}, h('path', {}))), h('span', { id: 'e2s' }, 'Read the ', h('span', { class: 'notranslate' }, 'Brandname'), ' review')),
        h('li', { id: 'e3' }, h('span', {}, h('svg', {}, h('path', {}))), h('span', { id: 'e3s' }, 'Press ', h('button', { type: 'button' }, 'here'), ' to continue'))),
      h('details', {}, h('summary', { id: 's1' }, 'Shipping and returns', h('span', { css: { display: 'none' } }, h('svg', {}, h('path', {})))),
        h('p', {}, 'Orders ship within two days'))));
  };
  const env = makeEnv({ gmStore: paired(), page });
  const before = pageSnap(env);
  await trigger(env, TR_ONLY);
  await answerAll(env, markEcho);
  assert.deepEqual(textsUnder(byId(env, 'd1')), ['譯:Free shipping ', '譯:on every order']);
  assert.deepEqual(textsUnder(byId(env, 'd2a')), ['譯:Members get ', '譯:early access to sales'], '連結裡的兩個節點各自換、連結還是原本的元素');
  assert.deepEqual(textsUnder(byId(env, 'e1l')), ['譯:Quantity to order ']);
  assert.ok(byId(env, 'e1l').querySelector('input'), '輸入框原樣');
  assert.deepEqual(textsUnder(byId(env, 'e2s')), ['譯:Read the ', 'Brandname', ' 譯:review'], '不翻譯的字原樣');
  assert.deepEqual(textsUnder(byId(env, 'e3s')), ['譯:Press ', '譯:here', ' 譯:to continue']);
  assert.deepEqual(textsUnder(byId(env, 's1')), ['譯:Shipping and returns'], 'SUMMARY：藏著的圖示不動');
  assert.equal(allTr(env).length, 0);
  click(env);
  await settle(env);
  assert.equal(pageSnap(env), before, '還原後和觸發前完全相同');
  assert.deepEqual(env.by('web-error'), []);
});

const svg0 = (h) => h('svg', {}, h('path', {}));
function linkRulePage(h, dom) {
  dom.html.setAttribute('lang', 'en');
  dom.body.appendChild(h('main', {},
    h('ul', {},
      h('li', { id: 'l1' }, svg0(h), h('a', { id: 'l1a', href: '/a' }, 'Download the latest manual')),
      h('li', { id: 'l2' }, h('a', { id: 'l2a', href: '/b' }, 'Account settings overview'),
        h('ul', {}, h('li', { id: 'l2c' }, 'Change your password here'))),
      h('li', { id: 'l3' }, h('a', { id: 'l3a', href: '/c', css: { display: 'flex' } },
        svg0(h), h('span', { id: 'l3s' }, 'Spring sale '), h('b', { id: 'l3b' }, 'starts this week'))),
      h('li', { id: 'l4' }, h('a', { id: 'l4a', href: '/d' }, svg0(h), 'Contact customer support')),
      h('li', { id: 'l5' }, h('a', { id: 'l5a', href: '/e', css: { display: 'flex' } },
        h('span', { id: 'l5s', css: { display: 'block' } }, 'Privacy policy statement'))),
      h('li', { id: 'l7' }, svg0(h), h('span', { id: 'l7s' }, 'Read ', h('a', { id: 'l7a', href: '/g' }, 'the full guide'), ' before ordering'))),
    h('p', { id: 'l6' }, h('a', { id: 'l6a', href: '/f' }, 'Read the full announcement'))));
}

// 雙語：插入位置照舊（段落最後／段落後面）；僅譯文：每個連結裡的字原地換、譯文就在連結裡（點得到）
function checkLinkRule(env, mode, tag) {
  if (mode === 'translation') {
    const want = {
      l1a: ['譯:Download the latest manual'], l2a: ['譯:Account settings overview'], l2c: ['譯:Change your password here'],
      l3a: ['譯:Spring sale ', '譯:starts this week'], l4a: ['譯:Contact customer support'], l5a: ['譯:Privacy policy statement'],
      l6a: ['譯:Read the full announcement'], l7s: ['譯:Read ', '譯:the full guide', ' 譯:before ordering'],
    };
    for (const [id, texts] of Object.entries(want)) assert.deepEqual(textsUnder(byId(env, id)), texts, `${tag}／${id}`);
    assert.equal(allTr(env).length, 0, `${tag}：沒有譯文元素`);
    return;
  }
  for (const id of ['l1', 'l2', 'l3', 'l4', 'l5', 'l7']) {
    const li = byId(env, id);
    const t = trOf(li);
    assert.ok(t, `${tag}／${id}：雙語照舊在段落裡`);
    if (id !== 'l2') assert.equal(li.childNodes[li.childNodes.length - 1], t, `${tag}／${id}：在段落最後`);
  }
  assert.ok(nextTr(byId(env, 'l6')), `${tag}／L6：雙語照舊接在段落後面`);
}

test('0.9.7→原地換字 連結硬條件：各種連結形狀（LI > svg + A、A > svg + SPAN + B、A[flex] > SPAN、P > A、段落裡夾連結）僅譯文都在連結裡原地換字；雙語位置照舊；還原和觸發前完全相同', async () => {
  for (const displayMode of ['translation', 'dual']) {
    const env = makeEnv({ gmStore: paired(), page: linkRulePage });
    const before = pageSnap(env);
    let clicks = 0;
    byId(env, 'l1a').addEventListener('click', () => { clicks++; });
    await trigger(env, SETTINGS({ general: { displayMode } }));
    await answerAll(env, markEcho);
    checkLinkRule(env, displayMode, displayMode);
    byId(env, 'l1a').fire('click');
    assert.equal(clicks, 1, '連結還是原本的元素、點得到');
    click(env);
    await settle(env);
    assert.equal(pageSnap(env), before, `${displayMode}：還原後和觸發前完全相同`);
    assert.deepEqual(env.by('web-error'), []);
  }
});

test('0.9.7→原地換字 顯示方式就地切換：僅譯文 → 雙語 → 僅譯文都對、不重送；還原零殘留', async () => {
  for (const page of [iconLinkPage, linkRulePage]) {
    const env = makeEnv({ gmStore: paired(), page });
    const before = pageSnap(env);
    await trigger(env, TR_ONLY);
    await answerAll(env, markEcho);
    const n = env.syncs().length;
    const check = page === iconLinkPage ? checkIconLinks : checkLinkRule;
    check(env, 'translation', '僅譯文');
    await switchMode(env, 'dual');
    check(env, 'dual', '切到雙語');
    await switchMode(env, 'translation');
    check(env, 'translation', '切回僅譯文');
    assert.equal(env.syncs().length, n, '切換不送請求');
    click(env);
    await settle(env);
    assert.equal(allTr(env).length, 0);
    assert.equal(pageSnap(env), before, '還原後和觸發前完全相同');
    assert.deepEqual(env.by('web-error'), []);
  }
});

test('0.9.7→原地換字 網站把連結裡帶字的 SPAN 換成同文字的新 SPAN、把整個連結換成同文字的新連結（含帶圖示的）→ 新節點照對照表換字、不重送；還原零殘留', async () => {
  const env = makeEnv({ gmStore: paired(), page: iconLinkPage });
  await trigger(env, TR_ONLY);
  await answerAll(env, markEcho);
  const n = env.syncs().length;
  const step = async () => { await settle(env); env.ioFire(); await settle(env); };
  const la1 = byId(env, 'la1');
  const old1 = byId(env, 'ta1');
  const next1 = env.h('span', { css: { display: 'block' } }, 'Open the user guide');
  la1.appendChild(next1);
  old1.remove();
  await step();
  assert.deepEqual(textsUnder(next1), ['譯:Open the user guide'], '新 SPAN 換字');
  const li = byId(env, 'b1');
  const oldA = byId(env, 'lb1');
  const label2 = env.h('span', { css: { display: 'block' } }, 'Check your order history');
  li.insertBefore(env.h('a', { href: '/orders', css: { display: 'flex' } }, env.h('span', {}, env.h('svg', {}, env.h('path', {}))), label2), oldA);
  oldA.remove();
  await step();
  assert.deepEqual(textsUnder(label2), ['譯:Check your order history'], '新連結裡的字換好');
  const li3 = byId(env, 'a1');
  const label3 = env.h('span', { css: { display: 'block' } }, env.h('svg', {}, env.h('path', {})), 'Open the user guide');
  li3.insertBefore(env.h('a', { href: '/guide', css: { display: 'flex' } }, label3), la1);
  la1.remove();
  await step();
  assert.deepEqual(textsUnder(label3), ['譯:Open the user guide'], '帶圖示的新 SPAN：只換字');
  assert.equal(env.syncs().length, n, '不重翻、不重送');
  assert.equal(allTr(env).length, 0);
  click(env);
  await settle(env);
  assert.deepEqual(textsUnder(label3), ['Open the user guide'], '還原：放回原文');
  assert.deepEqual(textsUnder(label2), ['Check your order history']);
  assert.deepEqual(env.by('web-error'), []);
});

// ---------------------------------------------------------------------------
// 0.9.8：頁首選單 SUMMARY。原地換字之後（plans/imt-lite-web-redesign.md）不再設字級 0：SUMMARY 裡的文字節點原地換，
// marker、::before／::after 箭頭、背景圖、em 尺寸的 svg 都不受影響（不用再量、不用維持雙語）
// ---------------------------------------------------------------------------

const ALL_SCOPE = (displayMode) => SETTINGS({ general: { displayMode }, webpage: { scope: 'all' } });
// CAPCOM 頁首選單：SUMMARY{list-item; list-style-type:none; padding:0} > [字, SPAN{display:none}(svg)]，在 header 裡
function capSummary(h, id, { summaryCss = {}, svgCss = { width: '16px', height: '16px' }, pseudo, extra = [] } = {}) {
  return h('details', { id: `${id}d` },
    h('summary', { id, css: { display: 'list-item', listStyleType: 'none', paddingLeft: '0px', ...summaryCss }, ...(pseudo ? { pseudo } : {}) },
      `Menu section ${id} items`, ...extra,
      h('span', { id: `${id}i`, css: { display: 'none' } }, h('svg', { id: `${id}v`, css: svgCss }, h('path', {})))),
    h('ul', {}, h('li', {}, `Submenu entry for ${id}`)));
}
const headerPage = (...builds) => (h, dom) => {
  dom.html.setAttribute('lang', 'en');
  dom.body.appendChild(h('header', {}, ...builds.map((b) => b(h))));
};
// 僅譯文：SUMMARY 的第一個文字節點原地換、沒有譯文元素、沒有寫樣式或屬性
function assertSummaryInPlace(env, id, at) {
  const s = byId(env, id);
  assert.equal(s.childNodes[0].nodeValue, `譯:Menu section ${id} items`, `${at}：原地換字`);
  assert.equal(allTr(env).filter((x) => within(x, s)).length, 0, `${at}：沒有譯文元素`);
  assert.equal(s.getAttribute('style'), null, `${at}：不留 style 屬性`);
  assert.equal(s.getAttribute('data-imt-tr-only'), null, `${at}：沒有字級 0`);
}
function assertSummaryDual(env, id, at) {
  const s = byId(env, id);
  assert.ok(trOf(s), `${at}：雙語，譯文照舊在 SUMMARY 裡`);
  assert.equal(s.childNodes[0].nodeValue, `Menu section ${id} items`, `${at}：原文不動`);
  assert.equal(s.getAttribute('style'), null, `${at}：不留 style 屬性`);
}

test('0.9.8→原地換字 頁首選單 SUMMARY 各種形狀（marker 顯示與否、em 的 svg、em 內距、::before／::after 箭頭、背景圖、裡面有不翻譯的字或連結、子元素自己定字級）：僅譯文都原地換字、圖示尺寸不變；雙語照舊；展開／收合不影響、不重送；還原和觸發前完全相同', async () => {
  const builds = [
    (h) => capSummary(h, 'm1'),
    (h) => capSummary(h, 'q1', { svgCss: { width: '1em', height: '1em' } }),
    (h) => capSummary(h, 'q2', { summaryCss: { paddingLeft: '1.5em' } }),
    (h) => capSummary(h, 'q4', { extra: [h('span', { class: 'notranslate' }, ' BrandX')] }),
    (h) => capSummary(h, 'q5', { extra: [' ', h('a', { href: '/all' }, 'see all')] }),
    (h) => capSummary(h, 'k1', { summaryCss: { listStyleType: 'disclosure-closed' } }),
    (h) => capSummary(h, 'c1', { pseudo: { '::after': '"▸"' } }),
    (h) => capSummary(h, 'c3', { summaryCss: { backgroundImage: 'url("arrow.svg")' } }),
    (h) => capSummary(h, 'f1', { extra: [h('strong', { id: 'f1s', css: { fontSize: '14px' } }, ' settings panel')] }),
  ];
  const ids = ['m1', 'q1', 'q2', 'q4', 'q5', 'k1', 'c1', 'c3', 'f1'];
  for (const displayMode of ['translation', 'dual']) {
    const env = makeEnv({ gmStore: paired(), page: headerPage(...builds) });
    const before = pageSnap(env);
    await trigger(env, ALL_SCOPE(displayMode));
    await answerAll(env, markEcho);
    const n = env.syncs().length;
    for (const id of ids) {
      if (displayMode === 'translation') assertSummaryInPlace(env, id, `${displayMode}／${id}`);
      else assertSummaryDual(env, id, `${displayMode}／${id}`);
    }
    assert.equal(env.ctx.getComputedStyle(byId(env, 'q1v')).width, '16px', 'em 的 svg 不被壓扁');
    if (displayMode === 'translation') {
      assert.deepEqual(textsUnder(byId(env, 'q4')).slice(0, 2), ['譯:Menu section q4 items', ' BrandX'], '不翻譯的字原樣');
      assert.deepEqual(textsUnder(byId(env, 'q5')).slice(0, 3), ['譯:Menu section q5 items', ' ', '譯:see all'], 'SUMMARY 裡的連結也原地換');
      assert.deepEqual(textsUnder(byId(env, 'f1s')), [' 譯:settings panel']);
    }
    // 展開／收合（open 屬性切換）：不影響、不重送
    const first = byId(env, 'm1').childNodes[0].nodeValue;
    byId(env, 'm1d').setAttribute('open', '');
    env.dom.document.fire('toggle', { target: byId(env, 'm1d') });
    await settle(env);
    env.ioFire();
    await settle(env);
    byId(env, 'm1d').removeAttribute('open');
    env.dom.document.fire('toggle', { target: byId(env, 'm1d') });
    await settle(env);
    assert.equal(byId(env, 'm1').childNodes[0].nodeValue, first, `${displayMode}：展開／收合後不變`);
    assert.ok(env.syncs().length >= n, '前提');
    assert.ok(!env.syncs().slice(n).flatMap((r) => r.body.items).some((it) => /Menu section/.test(it.text)), '展開／收合不重送 SUMMARY');
    await answerAll(env, markEcho);
    click(env);
    await settle(env);
    assert.equal(pageSnap(env), before, `${displayMode}：還原後和觸發前完全相同`);
    assert.deepEqual(env.by('web-error'), []);
  }
});

test('0.9.8→原地換字 SUMMARY：僅譯文 → 雙語 → 僅譯文就地切換都對、不重送；還原零殘留', async () => {
  const env = makeEnv({ gmStore: paired(), page: headerPage((h) => capSummary(h, 'w1'), (h) => capSummary(h, 'w2', { svgCss: { width: '1em', height: '1em' } })) });
  const before = pageSnap(env);
  await trigger(env, ALL_SCOPE('translation'));
  await answerAll(env, markEcho);
  const n = env.syncs().length;
  for (const id of ['w1', 'w2']) assertSummaryInPlace(env, id, '僅譯文');
  await switchMode(env, 'dual', { scope: 'all' });
  assert.equal(env.by('web-restore').length, 0, '前提：只換顯示方式、沒有重新開始');
  for (const id of ['w1', 'w2']) assertSummaryDual(env, id, `切到雙語／${id}`);
  await switchMode(env, 'translation', { scope: 'all' });
  for (const id of ['w1', 'w2']) assertSummaryInPlace(env, id, '切回僅譯文');
  assert.equal(env.syncs().length, n, '切換不送請求');
  click(env);
  await settle(env);
  assert.equal(allTr(env).length, 0);
  assert.equal(pageSnap(env), before, '還原後和觸發前完全相同');
  assert.deepEqual(env.by('web-error'), []);
});

const toggleListeners = (env) => (env.dom.document.listeners.toggle || []).length;

test('0.9.8→原地換字 翻譯因後續請求失敗停下（halt）後：已換的字留著、展開／收合不出錯也不重送；再點一下還原成原文並拿掉監聽', async () => {
  const page = (h, dom) => {
    dom.html.setAttribute('lang', 'en');
    dom.body.appendChild(h('header', {}, capSummary(h, 'h1', { svgCss: { width: '16px', height: '16px', openWidth: '1em', openHeight: '1em' } })));
    const main = h('main', {});
    for (let i = 0; i < 30; i++) main.appendChild(h('p', {}, `Short paragraph number ${i} here`));
    dom.body.appendChild(main);
  };
  const env = makeEnv({ gmStore: paired(), page });
  const before = pageSnap(env);
  await trigger(env, ALL_SCOPE('translation'), 'key');
  const [a, b] = env.live();
  assert.ok(itemsOf(a).includes('Menu section h1 items'), `前提：第一批含 SUMMARY：${JSON.stringify(itemsOf(a))}`);
  reply(a, 200, markEcho(a));
  await settle(env);
  reply(b, 403, { error: { code: 'FORBIDDEN', message: 'x' } });
  await settle(env);
  assert.deepEqual(env.by('web-stop').map((d) => d.reason), ['auth'], '前提：已停下');
  assertSummaryInPlace(env, 'h1', '停下後');
  const n = env.syncs().length;
  const d = byId(env, 'h1d');
  for (const open of [true, false]) {
    if (open) d.setAttribute('open', ''); else d.removeAttribute('open');
    env.dom.document.fire('toggle', { target: d });
    await settle(env);
  }
  assertSummaryInPlace(env, 'h1', '停下後展開／收合');
  assert.equal(env.syncs().length, n, '不重送');
  click(env);   // 停下的頁面再點一下＝還原
  await settle(env);
  assert.equal(toggleListeners(env), 0, '還原原文後拿掉 toggle 監聽');
  assert.equal(pageSnap(env), before);
});

// ---------------------------------------------------------------------------
// 0.9.9：維基百科（MediaWiki）
// ---------------------------------------------------------------------------

test('0.9.9 不會呈現的元素（STYLE、LINK、SCRIPT、META、TEMPLATE、NOSCRIPT）跳過、內容不收；僅譯文只換段落裡的文字節點（這些元素與一般 display:none 的元素原樣）；雙語不變', async () => {
  const page = (h, dom) => {
    dom.html.setAttribute('lang', 'en');
    dom.body.appendChild(h('main', {},
      h('p', { id: 'wk1' }, 'Signboards are ', h('a', { href: '/wiki/Board' }, 'boards'), ' used for display',
        h('sup', { class: 'reference' }, h('a', { href: '#cite-1' }, '[1]')),
        h('style', { css: { display: 'none' } }, '.mw-ref{color:red}'),
        h('link', { rel: 'mw-deduplicated-inline-style', css: { display: 'none' } }),
        h('script', { css: { display: 'none' } }, 'var x = 1;'), h('meta', { css: { display: 'none' } }),
        h('template', { css: { display: 'none' } }, 'tpl'), h('noscript', { css: { display: 'none' } }, 'ns'),
        ' in many shops.'),
      h('p', { id: 'wk2' }, 'Shop signs come in many sizes', h('span', { css: { display: 'none' } }, 'hidden note'), ' and colors.')));
  };
  for (const displayMode of ['translation', 'dual']) {
    const env = makeEnv({ gmStore: paired(), page });
    const before = pageSnap(env);
    await trigger(env, SETTINGS({ general: { displayMode } }));
    const texts = sentTexts(env).map(stripMarks);
    assert.ok(texts.includes('Signboards are boards used for display[1] in many shops.'), JSON.stringify(texts));
    await answerAll(env, markEcho);
    const wk1 = byId(env, 'wk1');
    if (displayMode === 'translation') {
      const t = textsUnder(wk1);
      assert.deepEqual([t[0], t[1], t[2], t[3]], ['譯:Signboards are ', '譯:boards', ' 譯:used for display', '譯:[1]']);
      assert.ok(t.includes('.mw-ref{color:red}') && t.includes('var x = 1;'), 'STYLE／SCRIPT 的內容原樣');
      assert.equal(t[t.length - 1], ' 譯:in many shops.');
      assert.deepEqual(textsUnder(byId(env, 'wk2')), ['譯:Shop signs come in many sizes', 'hidden note', ' 譯:and colors.'], 'wk2：藏著的元素原樣、其餘照換');
      assert.equal(allTr(env).length, 0);
    } else {
      assert.ok(nextTr(wk1), `${displayMode}：wk1 譯文接在段落後面`);
    }
    click(env);
    await settle(env);
    assert.equal(pageSnap(env), before, `${displayMode}：還原後和觸發前完全相同`);
    assert.deepEqual(env.by('web-error'), []);
  }
});

test('0.9.9 標題（inline 的 H2＋旁邊的 [編輯]）：雙語外掛式譯文接在標題後面、不改 display；僅譯文原地換字、[編輯] 照樣在同一行', async () => {
  const page = (h, dom) => {
    dom.html.setAttribute('lang', 'en');
    dom.body.appendChild(h('main', {},
      h('div', { class: 'mw-heading mw-heading2' }, h('h2', { id: 'hd1', css: { display: 'inline' } }, 'History of signboards'),
        h('span', { id: 'ed1', class: 'mw-editsection' }, '[ ', h('a', { href: '?action=edit' }, 'edit'), ' ]')),
      h('div', {}, h('h2', { id: 'hd2', css: { display: 'inline-block' } }, 'Materials and making')),
      h('h2', { id: 'hd3' }, 'Regional differences')));
  };
  for (const displayMode of ['translation', 'dual']) {
    const env = makeEnv({ gmStore: paired(), page });
    const before = pageSnap(env);
    const shapeBefore = shape(env.dom.body);
    await trigger(env, SETTINGS({ general: { displayMode } }));
    await answerAll(env, markEcho);
    for (const id of ['hd1', 'hd2', 'hd3']) {
      const hd = byId(env, id);
      if (displayMode === 'translation') {
        assert.match(hd.childNodes[0].nodeValue, /^譯:/, `${id}：原地換字`);
        continue;
      }
      const t = nextTr(hd);
      assert.ok(t, `${displayMode}／${id}：外掛式譯文接在標題後面`);
      assert.equal(t.style.props.display, undefined, `${displayMode}／${id}：不改 display`);
    }
    if (displayMode === 'translation') {
      assert.equal(byId(env, 'hd1').nextSibling, byId(env, 'ed1'), '[編輯] 緊接在標題後面（沒有插東西）');
      assert.equal(shape(env.dom.body), shapeBefore);
    } else {
      assert.equal(nextTr(byId(env, 'hd1')).nextSibling, byId(env, 'ed1'), `${displayMode}：[編輯] 緊接在譯文後面（同一個父元素）`);
    }
    click(env);
    await settle(env);
    assert.equal(pageSnap(env), before, `${displayMode}：還原後和觸發前完全相同`);
    assert.deepEqual(env.by('web-error'), []);
  }
});

test('0.9.9 審查 #2：STYLE 的內容一律不收進翻譯文字（顯示出來的也一樣）；僅譯文只換文字節點、STYLE 原樣', async () => {
  const page = (h, dom) => {
    dom.html.setAttribute('lang', 'en');
    dom.body.appendChild(h('main', {},
      h('p', { id: 'sv1' }, 'Try editing this rule ', h('style', { css: { display: 'block' } }, '.demo{color:red}'), ' to see the change.'),
      h('p', { id: 'sv2' }, 'Hidden rules do not count ', h('style', { css: { display: 'none' } }, '.x{color:blue}'), ' here.')));
  };
  const env = makeEnv({ gmStore: paired(), page });
  await trigger(env, TR_ONLY);
  const texts = sentTexts(env).map(stripMarks);
  assert.ok(texts.includes('Try editing this rule to see the change.'), JSON.stringify(texts));
  assert.equal(texts.some((s) => /color/.test(s)), false, 'STYLE 的內容不收');
  await answerAll(env, markEcho);
  assert.deepEqual(textsUnder(byId(env, 'sv1')), ['譯:Try editing this rule ', '.demo{color:red}', ' 譯:to see the change.']);
  assert.deepEqual(textsUnder(byId(env, 'sv2')), ['譯:Hidden rules do not count ', '.x{color:blue}', ' 譯:here.']);
  assert.deepEqual(env.by('web-error'), []);
});

// ===========================================================================
// 0.15.0 網頁翻譯修正第二批（plans/imt-lite-web-fixes2.md 步驟 1–9，以「審查後修訂」1–7 為準）
// ===========================================================================

const step = async (env) => { await settle(env); env.ioFire(); await settle(env); await answerAll(env); };
const sentSince = (env, n) => env.syncs().slice(n).flatMap((r) => r.body.items.map((it) => it.text));
const trTexts = (env) => allTr(env).map((t) => t.textContent);

test('0.15.0 步驟5→原地換字：已翻段落所在的容器被網站動到（加了空的小標記）→ 重掃不重複成段、不重送、按鈕的字不重複換', async () => {
  const page = (h, dom) => {
    dom.html.setAttribute('lang', 'ja');
    dom.body.appendChild(h('main', {}, h('div', { id: 'box' },
      h('h3', { id: 'hd' }, '期間限定のセール商品'),
      h('button', { id: 'buy', type: 'button' }, '今すぐ注文する'))));
  };
  const env = makeEnv({ gmStore: paired(), page });
  await trigger(env, TR_ONLY);
  await answerAll(env);
  assert.deepEqual(textsUnder(byId(env, 'box')), ['譯:期間限定のセール商品', '譯:今すぐ注文する'], '前提：原地換字');
  const n = env.syncs().length;
  byId(env, 'box').appendChild(env.h('span', { id: 'badge' }));   // 網站在容器裡加了一個空的小標記
  await step(env);
  assert.deepEqual(sentSince(env, n), [], '沒有新段落要送');
  assert.deepEqual(textsUnder(byId(env, 'box')), ['譯:期間限定のセール商品', '譯:今すぐ注文する'], '不重複換、不重複成段');
  assert.equal(allTr(env).length, 0);
  assert.deepEqual(env.by('web-error'), []);
});

test('0.15.0 修訂2：同一容器同時有既有段落的文字更新與新加的未翻文字 → 既有段落照更新流程重翻、新加的連結自成一段（譯文在連結裡）、沒改的段落不重送、容器不成段', async () => {
  const page = (h, dom) => {
    dom.html.setAttribute('lang', 'en');
    dom.body.appendChild(h('main', {}, h('div', { id: 'box' },
      h('h3', { id: 'hd' }, 'Weekly featured products'),
      h('p', { id: 'body' }, 'Hand made in small batches every week'))));
  };
  for (const displayMode of ['dual', 'translation']) {
    const env = makeEnv({ gmStore: paired(), page });
    await trigger(env, SETTINGS({ general: { displayMode } }));
    await answerAll(env);
    const n = env.syncs().length;
    byId(env, 'hd').childNodes[0].nodeValue = 'Monthly featured products';
    const a = env.h('a', { id: 'more', href: '/new' }, 'See the new arrivals');
    byId(env, 'box').appendChild(a);
    await step(env);
    assert.deepEqual(sentSince(env, n).sort(), ['Monthly featured products', 'See the new arrivals'], `${displayMode}：只送改過的標題與新連結`);
    if (displayMode === 'translation') {
      assert.deepEqual(textsUnder(byId(env, 'box')), ['譯:Monthly featured products', '譯:Hand made in small batches every week', '譯:See the new arrivals'],
        '標題換成新譯文、新連結在連結裡換字、沒改的段落不重複');
      assert.equal(allTr(env).length, 0);
    } else {
      assert.equal(nextTr(byId(env, 'hd')).textContent, '譯:Monthly featured products', `${displayMode}：標題譯文更新`);
      assert.ok(trOf(a), `${displayMode}：新連結的譯文在連結裡`);
      assert.equal(trOf(a).textContent, '譯:See the new arrivals');
      assert.equal(nextTr(byId(env, 'box')), null, `${displayMode}：容器後面沒有自己的譯文`);
      assert.deepEqual(allTr(env).filter((t) => t.parentNode === byId(env, 'box')).map((t) => t.textContent).sort(),
        ['譯:Hand made in small batches every week', '譯:Monthly featured products'], `${displayMode}：容器裡只有兩段的譯文`);
      assert.equal(trTexts(env).filter((t) => t.includes('Hand made')).length, 1, `${displayMode}：沒改的段落不重複`);
    }
    assert.deepEqual(env.by('web-error'), []);
  }
});

// 只給讀屏的文字（三種常見寫法）
const SR_CLIP = { position: 'absolute', width: '1px', height: '1px', overflow: 'hidden', clip: 'rect(0px, 0px, 0px, 0px)' };
const SR_CLIP_PATH = { position: 'absolute', width: '1px', height: '1px', clipPath: 'inset(50%)' };
const SR_OVERFLOW = { position: 'absolute', width: '1px', height: '1px', overflow: 'hidden' };

test('0.15.0 步驟7：讀屏專用文字（1px＋clip、clip-path、absolute＋overflow:hidden）不翻、保持原樣；段落裡夾一段讀屏文字時其餘照翻；正常大小的同樣寫法照翻', async () => {
  const page = (h, dom) => {
    dom.html.setAttribute('lang', 'en');
    dom.body.appendChild(h('main', {},
      h('div', { id: 'logo' }, h('a', { id: 'home', href: '/' }, h('svg', {}, h('path', {})), h('span', { id: 'sr1', class: 'sr-only', css: SR_CLIP }, 'Ars Technica home'))),
      h('div', { id: 'dlg' }, h('button', { id: 'close', type: 'button' }, h('svg', {}, h('path', {})), h('span', { id: 'sr2', css: SR_CLIP_PATH }, 'Close dialog'))),
      h('div', { id: 'srch' }, h('a', { href: '/search' }, h('span', { id: 'sr3', css: SR_OVERFLOW }, 'Open the search box'))),
      h('p', { id: 'price' }, 'Price is now lower ', h('span', { css: SR_CLIP }, '(screen reader note)'), ' for members'),
      h('p', { id: 'big' }, h('span', { css: { position: 'absolute', width: '200px', height: '20px', overflow: 'hidden', clip: 'auto' } }, 'Normal sized absolute label'))));
  };
  for (const displayMode of ['dual', 'translation']) {
    const env = makeEnv({ gmStore: paired(), page });
    const before = pageSnap(env);
    await trigger(env, SETTINGS({ general: { displayMode } }));
    assert.deepEqual(sentTexts(env).map(stripMarks).sort(), ['Normal sized absolute label', 'Price is now lower for members'], `${displayMode}：讀屏文字不送`);
    await answerAll(env, markEcho);
    for (const id of ['sr1', 'sr2', 'sr3']) assert.equal(byId(env, id).textContent.includes('譯:'), false, `${displayMode}／${id}：不動`);
    assert.equal(byId(env, 'close').querySelectorAll('[data-imt-tr]').length, 0, `${displayMode}：按鈕裡沒有譯文`);
    if (displayMode === 'translation') assert.deepEqual(textsUnder(byId(env, 'price')), ['譯:Price is now lower ', '(screen reader note)', ' 譯:for members'], '僅譯文：讀屏文字原樣、其餘照換');
    click(env);
    await settle(env);
    assert.equal(pageSnap(env), before, `${displayMode}：還原後和觸發前完全相同`);
    assert.deepEqual(env.by('web-error'), []);
  }
});

// ---- 步驟 1／修訂 1：藏著時略過的元素記下來，之後變看得到就補翻 ----

const MODES = ['dual', 'translation'];
// 這個元素目前顯示的譯文：雙語＝它裡面或後面的譯文元素；僅譯文＝它底下換過字的文字接起來（沒有 → null）
function shownTr(env, el, mode) {
  if (mode === 'translation') {
    const t = textsUnder(el).filter((s) => /譯:/.test(s));
    return t.length ? t.join('') : null;
  }
  const t = trOf(el) || nextTr(el);
  return t ? t.textContent : null;
}

test('0.15.0 步驟1：<details> 大選單（沒展開時網站 CSS 讓內容 display:none）→ 展開（open 屬性）後補翻選單內容；收合再展開不重送；兩種顯示模式', async () => {
  const page = (h, dom) => {
    dom.html.setAttribute('lang', 'en');
    dom.body.appendChild(h('main', {},
      h('p', {}, 'Always visible intro text'),
      h('details', { id: 'menu' }, h('summary', {}, 'Shop by category'),
        h('div', { id: 'panel', css: { display: 'none' } },
          h('ul', {}, h('li', { id: 'm1' }, 'Leather wallets and cases'), h('li', { id: 'm2' }, 'Canvas tote bags'))))));
  };
  for (const displayMode of MODES) {
    const env = makeEnv({ gmStore: paired(), page });
    await trigger(env, SETTINGS({ general: { displayMode } }));
    await answerAll(env);
    assert.equal(sentTexts(env).some((t) => /wallets|tote/.test(t)), false, `${displayMode}：前提：藏著時不送`);
    const n = env.syncs().length;
    const d = byId(env, 'menu');
    byId(env, 'panel').css.display = 'block';   // details[open] .panel{display:block}
    d.setAttribute('open', '');
    await step(env);
    assert.deepEqual(sentSince(env, n).sort(), ['Canvas tote bags', 'Leather wallets and cases'], `${displayMode}：展開後補翻`);
    assert.equal(shownTr(env, byId(env, 'm1'), displayMode), '譯:Leather wallets and cases', `${displayMode}：選單項目有譯文`);
    const m = env.syncs().length;
    byId(env, 'panel').css.display = 'none';
    d.removeAttribute('open');
    await step(env);
    byId(env, 'panel').css.display = 'block';
    d.setAttribute('open', '');
    env.dom.document.fire('toggle', { target: d });
    await step(env);
    assert.equal(env.syncs().length, m, `${displayMode}：收合再展開不重送`);
    assert.equal(shownTr(env, byId(env, 'm1'), displayMode), '譯:Leather wallets and cases', `${displayMode}：不重複`);
    assert.deepEqual(env.by('web-error'), []);
  }
});

test('0.15.0 修訂1：外部按鈕控制的面板（只改按鈕的 aria-expanded，面板靠 CSS 兄弟選擇器顯示）、祖先 class 控制的大選單 → 變看得到就補翻；兩種顯示模式', async () => {
  const page = (h, dom) => {
    dom.html.setAttribute('lang', 'en');
    dom.body.appendChild(h('header', { id: 'hdr' },
      h('div', { id: 'mega', css: { display: 'none' } }, h('h3', {}, 'New arrivals for spring'), h('p', {}, 'Lightweight running shoes'))));
    dom.body.appendChild(h('main', {},
      h('div', {}, h('button', { id: 'cat', type: 'button', 'aria-expanded': 'false' }, 'All product categories'),
        h('div', { id: 'catp', css: { display: 'none' } }, h('ul', {}, h('li', {}, 'Sofas and armchairs'), h('li', {}, 'Dining tables'))))));
  };
  for (const displayMode of MODES) {
    const env = makeEnv({ gmStore: paired(), page });
    await trigger(env, SETTINGS({ general: { displayMode }, webpage: { scope: 'all' } }));
    await answerAll(env);
    assert.equal(sentTexts(env).some((t) => /Sofas|spring|running/.test(t)), false, `${displayMode}：前提：藏著時不送`);
    let n = env.syncs().length;
    byId(env, 'catp').css.display = 'block';            // [aria-expanded=true] + div{display:block}
    byId(env, 'cat').setAttribute('aria-expanded', 'true');
    await step(env);
    assert.deepEqual(sentSince(env, n).sort(), ['Dining tables', 'Sofas and armchairs'], `${displayMode}：外部按鈕控制的面板補翻`);
    n = env.syncs().length;
    byId(env, 'mega').css.display = 'block';            // header.menu-open #mega{display:block}
    byId(env, 'hdr').classList.add('menu-open');
    await step(env);
    assert.deepEqual(sentSince(env, n).sort(), ['Lightweight running shoes', 'New arrivals for spring'], `${displayMode}：祖先 class 控制的大選單補翻`);
    assert.deepEqual(env.by('web-error'), []);
  }
});

test('0.15.0 修訂1：網站在藏著的容器裡新增內容（祖先藏著被排除）→ 之後容器變看得到就補翻；visibility:hidden 變 visible 也算；display:contents 的容器不算藏著', async () => {
  const page = (h, dom) => {
    dom.html.setAttribute('lang', 'en');
    dom.body.appendChild(h('main', {},
      h('div', { id: 'drawer', css: { display: 'none' } }),
      h('div', { id: 'pop', css: { visibility: 'hidden' } }, h('p', { id: 'popp' }, 'Subscribe to our newsletter')),
      h('div', { id: 'cont', css: { display: 'contents' } }, h('p', { id: 'contp' }, 'Inside a display contents wrapper'))));
  };
  const env = makeEnv({ gmStore: paired(), page });
  await trigger(env, TR_ONLY);
  await answerAll(env);
  assert.deepEqual(sentTexts(env), ['Inside a display contents wrapper'], 'display:contents 照翻；其餘藏著不送');
  const n = env.syncs().length;
  byId(env, 'drawer').appendChild(env.h('p', { id: 'late' }, 'Your shopping cart is empty'));
  await step(env);
  assert.deepEqual(sentSince(env, n), [], '前提：藏著的容器裡新增的不送');
  byId(env, 'drawer').css.display = 'block';
  byId(env, 'drawer').classList.add('open');
  byId(env, 'pop').css.visibility = 'visible';
  byId(env, 'pop').setAttribute('style', 'visibility: visible');
  await step(env);
  assert.deepEqual(sentSince(env, n).sort(), ['Subscribe to our newsletter', 'Your shopping cart is empty']);
  assert.deepEqual(textsUnder(byId(env, 'late')), ['譯:Your shopping cart is empty'], '補翻的照僅譯文規則原地換字');
  assert.deepEqual(env.by('web-error'), []);
});

test('0.15.0 修訂1：段落裡藏著的行內字變看得到 → 照「文字已變」重翻整段（不另外成段）；輪播（class 每次換一張）來回切換不重複翻、不重複換字', async () => {
  const page = (h, dom) => {
    dom.html.setAttribute('lang', 'en');
    dom.body.appendChild(h('main', {},
      h('p', { id: 'pp' }, 'Free shipping on orders ', h('span', { id: 'extra', css: { display: 'none' } }, 'over fifty dollars'), ' this week'),
      h('div', { id: 'car' },
        h('div', { id: 's1', class: 'slide active' }, h('p', {}, 'First slide headline text')),
        h('div', { id: 's2', class: 'slide', css: { display: 'none' } }, h('p', {}, 'Second slide headline text')))));
  };
  const env = makeEnv({ gmStore: paired(), page });
  const stepM = async () => { await settle(env); env.ioFire(); await settle(env); await answerAll(env, markEcho); };
  await trigger(env, TR_ONLY);
  await answerAll(env, markEcho);
  let n = env.syncs().length;
  byId(env, 'extra').css.display = 'inline';
  byId(env, 'extra').classList.add('shown');
  await stepM();
  assert.deepEqual(sentSince(env, n).map(stripMarks), ['Free shipping on orders over fifty dollars this week'], '整段用新文字重翻');
  assert.deepEqual(textsUnder(byId(env, 'pp')), ['譯:Free shipping on orders ', '譯:over fifty dollars', ' 譯:this week'], '只換一次');
  const show = (a, b) => {
    byId(env, a).css.display = 'none'; byId(env, a).classList.remove('active');
    byId(env, b).css.display = 'block'; byId(env, b).classList.add('active');
  };
  n = env.syncs().length;
  show('s1', 's2');
  await stepM();
  assert.deepEqual(sentSince(env, n), ['Second slide headline text'], '第二張第一次出現時補翻');
  const m = env.syncs().length;
  for (let i = 0; i < 4; i++) {
    show('s2', 's1');
    byId(env, 'car').appendChild(env.h('span', {}));   // 輪播順便動 DOM（觸發容器重掃）
    await stepM();
    show('s1', 's2');
    await stepM();
  }
  assert.equal(env.syncs().length, m, '來回切換不重送');
  assert.deepEqual(textsUnder(byId(env, 's1')), ['譯:First slide headline text']);
  assert.deepEqual(textsUnder(byId(env, 's2')), ['譯:Second slide headline text']);
  assert.deepEqual(env.by('web-error'), []);
});

test('0.15.0 修訂1：腳本自己的寫入（雙語插譯文、僅譯文換字）不會造成重掃迴圈——翻完後多等幾輪：不送請求、譯文不變、沒有新的 web-mutation', async () => {
  for (const displayMode of MODES) {
    const env = makeEnv({ gmStore: paired(), page: iconLinkPage });
    await trigger(env, SETTINGS({ general: { displayMode } }));
    await answerAll(env);
    await step(env);
    const n = env.syncs().length;
    const trs = allTr(env);
    const texts = textsUnder(env.dom.body);
    const muts = env.by('web-mutation').length;
    for (let i = 0; i < 5; i++) await step(env);
    assert.equal(env.syncs().length, n, `${displayMode}：不送`);
    assert.deepEqual(allTr(env), trs, `${displayMode}：譯文節點不變`);
    assert.deepEqual(textsUnder(env.dom.body), texts, `${displayMode}：文字不變`);
    assert.equal(env.by('web-mutation').length, muts, `${displayMode}：沒有新的變動處理`);
    assert.deepEqual(env.by('web-error'), []);
  }
});

test('0.15.0 修訂1：純 CSS :hover／:focus 才出現的選單（沒有任何屬性變動）→ 使用者移過去或 Tab 到時重新檢查、補翻；網頁自己發的假事件不算', async () => {
  const page = (h, dom) => {
    dom.html.setAttribute('lang', 'en');
    dom.body.appendChild(h('main', {}, h('div', {}, h('a', { href: '/m' }, 'Account menu'),
      h('div', { id: 'dd', css: { display: 'none' } }, h('p', {}, 'Order history and returns')))));
  };
  const env = makeEnv({ gmStore: paired(), page });
  await trigger(env);
  await answerAll(env);
  const n = env.syncs().length;
  byId(env, 'dd').css.display = 'block';   // .menu:hover #dd{display:block}
  env.dom.document.fire('mouseover', { isTrusted: false });
  await step(env);
  assert.deepEqual(sentSince(env, n), [], '假事件不算');
  env.dom.document.fire('mouseover', { isTrusted: true });
  await step(env);
  assert.deepEqual(sentSince(env, n), ['Order history and returns']);
  assert.deepEqual(env.by('web-error'), []);
});

test('0.15.0 修訂1：整頁一開始藏著（body display:none）→ 之後顯示出來就照常掃描翻譯', async () => {
  const page = (h, dom) => {
    dom.html.setAttribute('lang', 'en');
    dom.body.css.display = 'none';
    dom.body.appendChild(h('main', {}, h('p', {}, 'Content revealed after the loader')));
  };
  const env = makeEnv({ gmStore: paired(), page });
  await trigger(env);
  assert.deepEqual(sentTexts(env), [], '前提：整頁藏著不送');
  env.dom.body.css.display = 'block';
  env.dom.body.classList.add('loaded');
  await step(env);
  assert.deepEqual(sentTexts(env), ['Content revealed after the loader']);
  assert.deepEqual(env.by('web-error'), []);
});

test('0.15.0 修訂1：整頁藏在 <html> 上（<html class="loading"> display:none）→ 只拿掉 <html> 的 class、沒有別的變動或操作，也照常掃描翻譯', async () => {
  const page = (h, dom) => {
    dom.html.setAttribute('lang', 'en');
    dom.html.css.display = 'none';
    dom.html.classList.add('loading');
    dom.body.appendChild(h('main', {}, h('p', {}, 'Content revealed when html is shown')));
  };
  const env = makeEnv({ gmStore: paired(), page });
  await trigger(env);
  assert.deepEqual(sentTexts(env), [], '前提：整頁藏著不送');
  env.dom.html.css.display = 'block';
  env.dom.html.classList.remove('loading');
  await step(env);
  assert.deepEqual(sentTexts(env), ['Content revealed when html is shown']);
  assert.deepEqual(env.by('web-error'), []);
});

// ---- 步驟 2、6／修訂 5：混合容器的行內段、看實際 display 分段 ----

test('0.15.0 步驟2：區塊旁的行內連結（gaahleri 分類列 <p>…</p><a>New product</a>）自成一段；雙語譯文在連結裡、僅譯文連結裡原地換字；還原和觸發前完全相同', async () => {
  const page = (h, dom) => {
    dom.html.setAttribute('lang', 'en');
    dom.body.appendChild(h('main', {}, h('div', { id: 'cat' }, h('p', { id: 'cp' }, 'Leather goods made by hand'), h('a', { id: 'newp', href: '/new' }, 'New product'))));
  };
  for (const displayMode of MODES) {
    const env = makeEnv({ gmStore: paired(), page });
    const before = pageSnap(env);
    await trigger(env, SETTINGS({ general: { displayMode } }));
    assert.deepEqual(sentTexts(env).sort(), ['Leather goods made by hand', 'New product'], displayMode);
    await answerAll(env);
    const a = byId(env, 'newp');
    if (displayMode === 'translation') assert.deepEqual(textsUnder(a), ['譯:New product'], '僅譯文：連結裡原地換字');
    else {
      assert.ok(trOf(a), `${displayMode}：譯文在連結裡`);
      assert.equal(trOf(a).textContent, '譯:New product');
    }
    click(env);
    await settle(env);
    assert.equal(pageSnap(env), before, `${displayMode}：還原後和觸發前完全相同`);
    assert.deepEqual(env.by('web-error'), []);
  }
});

test('0.15.0 修訂5：混合容器裡「文字＋兩個連結」→ 每個連結各自成段；純文字片段各自一段（雙語譯文接在片段原位；僅譯文原地換字）；網站的文字節點不被搬走', async () => {
  const page = (h, dom) => {
    dom.html.setAttribute('lang', 'en');
    dom.body.appendChild(h('main', {}, h('div', { id: 'ft' },
      h('h4', {}, 'Customer care center'),
      'Questions? ', h('a', { id: 'l1', href: '/contact' }, 'Contact us'), ' any time, or ', h('a', { id: 'l2', href: '/faq' }, 'read the FAQ'))));
  };
  for (const displayMode of MODES) {
    const env = makeEnv({ gmStore: paired(), page });
    const before = pageSnap(env);
    const ft = byId(env, 'ft');
    const textNodes = ft.childNodes.filter((c) => c.nodeType === 3);
    await trigger(env, SETTINGS({ general: { displayMode } }));
    assert.deepEqual(sentTexts(env).sort(), ['Contact us', 'Customer care center', 'Questions?', 'any time, or', 'read the FAQ'], displayMode);
    await answerAll(env);
    if (displayMode === 'translation') {
      assert.deepEqual(textNodes.map((t) => t.nodeValue), ['譯:Questions? ', ' 譯:any time, or '], '片段原地換字（頭尾空白照原文）');
      assert.deepEqual([textsUnder(byId(env, 'l1')), textsUnder(byId(env, 'l2'))], [['譯:Contact us'], ['譯:read the FAQ']]);
      assert.equal(allTr(env).length, 0);
    } else {
      for (const id of ['l1', 'l2']) assert.ok(trOf(byId(env, id)), `${displayMode}／${id}：譯文在連結裡`);
      const kids = ft.childNodes;
      const iq = kids.indexOf(textNodes[0]);
      assert.ok(isTr(kids[iq + 1]) && kids[iq + 1].textContent === '譯:Questions?', `${displayMode}：片段譯文接在片段後面`);
      assert.ok(isTr(byId(env, 'l1').nextSibling.nextSibling), `${displayMode}：第二個片段的譯文接在它後面`);
      assert.equal(byId(env, 'l1').nextSibling.nextSibling.textContent, '譯:any time, or');
    }
    for (const t of textNodes) assert.equal(t.parentNode, ft, `${displayMode}：網站的文字節點沒有被搬走`);
    click(env);
    await settle(env);
    assert.equal(pageSnap(env), before, `${displayMode}：還原後和觸發前完全相同`);
    assert.deepEqual(env.by('web-error'), []);
  }
});

test('0.15.0 修訂5：混合容器裡只有元素的片段（小標 SPAN、SPAN＋B）→ 一個元素自成一段；多個元素合成一段（雙語譯文接在後面；僅譯文各元素原地換字）', async () => {
  const page = (h, dom) => {
    dom.html.setAttribute('lang', 'en');
    dom.body.appendChild(h('main', {}, h('div', { id: 'col' },
      h('span', { id: 'hd' }, 'More from the newsroom'),
      h('ul', {}, h('li', {}, 'Science coverage index')),
      h('span', { id: 'g1' }, 'Free shipping'), ' ', h('b', { id: 'g2' }, 'on every order'))));
  };
  for (const displayMode of MODES) {
    const env = makeEnv({ gmStore: paired(), page });
    const before = pageSnap(env);
    await trigger(env, SETTINGS({ general: { displayMode } }));
    assert.deepEqual(sentTexts(env).map(stripMarks).sort(), ['Free shipping on every order', 'More from the newsroom', 'Science coverage index'], displayMode);
    await answerAll(env, markEcho);
    if (displayMode === 'translation') {
      assert.deepEqual(textsUnder(byId(env, 'hd')), ['譯:More from the newsroom']);
      assert.deepEqual([textsUnder(byId(env, 'g1')), textsUnder(byId(env, 'g2'))], [['譯:Free shipping'], ['譯:on every order']], '片段的兩個元素各自換字');
      assert.equal(allTr(env).length, 0);
    } else {
      assert.ok(nextTr(byId(env, 'hd')), `${displayMode}：小標的譯文接在後面`);
      assert.ok(nextTr(byId(env, 'g2')), `${displayMode}：兩個元素的片段譯文接在最後一個後面`);
      assert.equal(nextTr(byId(env, 'g2')).textContent, '譯:Free shipping on every order');
    }
    click(env);
    await settle(env);
    assert.equal(pageSnap(env), before, `${displayMode}：還原後和觸發前完全相同`);
    assert.deepEqual(env.by('web-error'), []);
  }
});

test('0.15.0 步驟6／修訂5：flex 容器裡的連結列（allbirds 頁首導覽 4 項 display:block、頁尾連結列）每項各自成段、譯文在各自連結裡；只有一個子項的 flex 容器照舊整段', async () => {
  const page = (h, dom) => {
    dom.html.setAttribute('lang', 'en');
    dom.body.appendChild(h('header', {}, h('div', { id: 'hn', css: { display: 'flex' } },
      ...['Men', 'Women', 'Socks', 'Sale'].map((t, i) => h('a', { id: `n${i}`, href: `/${t}`, css: { display: 'block' } }, t)))));
    dom.body.appendChild(h('main', {},
      h('div', { id: 'row', css: { display: 'flex' } }, h('a', { href: '/p' }, 'Privacy policy'), h('a', { href: '/t' }, 'Terms of use')),
      h('div', { id: 'one', css: { display: 'flex' } }, h('a', { href: '/w' }, 'Weather forecast for the weekend'))));
  };
  for (const displayMode of MODES) {
    const env = makeEnv({ gmStore: paired(), page });
    await trigger(env, SETTINGS({ general: { displayMode }, webpage: { scope: 'all' } }));
    assert.deepEqual(sentTexts(env).sort(), ['Men', 'Privacy policy', 'Sale', 'Socks', 'Terms of use', 'Weather forecast for the weekend', 'Women'], displayMode);
    await answerAll(env);
    const one = byId(env, 'one');
    if (displayMode === 'translation') {
      for (let i = 0; i < 4; i++) assert.match(byId(env, `n${i}`).childNodes[0].nodeValue, /^譯:/, `導覽第 ${i + 1} 項原地換字`);
      assert.deepEqual(textsUnder(one), ['譯:Weather forecast for the weekend']);
      assert.equal(allTr(env).length, 0);
    } else {
      for (let i = 0; i < 4; i++) assert.ok(trOf(byId(env, `n${i}`)), `${displayMode}：導覽第 ${i + 1} 項的譯文在連結裡`);
      assert.equal(trOf(byId(env, 'hn')), null, '導覽列容器沒有合併的譯文');
      assert.ok(nextTr(one), '單一子項：照舊整段（外掛式接在容器後面）');
    }
    assert.deepEqual(env.by('web-error'), []);
  }
});

test('0.15.0 步驟6：沒有 flex 的同層 display:block 兄弟各自成段；inline-flex 按鈕裡的 block 子元素用空白分隔（不黏字）、不拆成兩段', async () => {
  const page = (h, dom) => {
    dom.html.setAttribute('lang', 'en');
    dom.body.appendChild(h('main', {},
      h('div', { id: 'bs' }, h('span', { id: 'b1', css: { display: 'block' } }, 'First line label'), h('span', { id: 'b2', css: { display: 'block' } }, 'Second line label')),
      h('div', {}, h('h3', {}, 'Limited edition sneakers'),
        h('button', { id: 'atc', type: 'button', css: { display: 'inline-flex' } }, h('span', { css: { display: 'block' } }, 'Add to'), h('span', { css: { display: 'block' } }, 'cart')))));
  };
  const env = makeEnv({ gmStore: paired(), page });
  await trigger(env);
  assert.deepEqual(sentTexts(env).sort(), ['Add to cart', 'First line label', 'Limited edition sneakers', 'Second line label']);
  await answerAll(env);
  assert.ok(nextTr(byId(env, 'b1')) || trOf(byId(env, 'b1')), 'b1 自己一段');
  assert.ok(trOf(byId(env, 'atc')), '按鈕的譯文在按鈕裡');
  assert.deepEqual(env.by('web-error'), []);
});

test('0.15.0 修訂5：混合容器裡 inline-flex 的連結（svg＋字）算行內、自成一段，裡面的 flex 子項不拆；雙語譯文在連結裡、僅譯文只換字（svg 不動）', async () => {
  const page = (h, dom) => {
    dom.html.setAttribute('lang', 'en');
    dom.body.appendChild(h('main', {}, h('div', {}, h('p', {}, 'Need help with an order'),
      h('a', { id: 'trk', href: '/track', css: { display: 'inline-flex' } }, h('svg', {}, h('path', {})), h('span', { id: 'trks' }, 'Track your order')))));
  };
  for (const displayMode of MODES) {
    const env = makeEnv({ gmStore: paired(), page });
    await trigger(env, SETTINGS({ general: { displayMode } }));
    assert.deepEqual(sentTexts(env).sort(), ['Need help with an order', 'Track your order'], displayMode);
    await answerAll(env);
    const a = byId(env, 'trk');
    if (displayMode === 'translation') {
      assert.deepEqual(textsUnder(byId(env, 'trks')), ['譯:Track your order']);
      assert.ok(a.querySelector('svg'));
    } else assert.equal(a.querySelectorAll('[data-imt-tr]').length, 1, `${displayMode}：連結裡一個譯文`);
    assert.deepEqual(env.by('web-error'), []);
  }
});

test('0.15.0 修訂5：已登記的整段被網站插入區塊（變成混合容器）→ 舊的整段丟掉、改成行內片段＋連結＋新段；反過來區塊被拿掉 → 收回成一整段、行內段丟掉；譯文都只有一份', async () => {
  const page = (h, dom) => {
    dom.html.setAttribute('lang', 'en');
    dom.body.appendChild(h('main', {}, h('div', { id: 'w' }, 'Shipping information ', h('a', { id: 'wl', href: '/s' }, 'and details'))));
  };
  for (const displayMode of MODES) {
    const env = makeEnv({ gmStore: paired(), page });
    const stepM = async () => { await settle(env); env.ioFire(); await settle(env); await answerAll(env, markEcho); };
    await trigger(env, SETTINGS({ general: { displayMode } }));
    assert.deepEqual(sentTexts(env).map(stripMarks), ['Shipping information and details']);
    await answerAll(env, markEcho);
    const w = byId(env, 'w');
    let n = env.syncs().length;
    const p = env.h('p', { id: 'np' }, 'Orders ship within two days');
    w.appendChild(p);
    await stepM();
    assert.deepEqual(sentSince(env, n).sort(), ['Orders ship within two days', 'Shipping information', 'and details'], `${displayMode}：拆開重翻`);
    if (displayMode === 'translation') {
      assert.deepEqual(textsUnder(w), ['譯:Shipping information ', '譯:and details', '譯:Orders ship within two days'], '各段換字、沒有重複');
    } else {
      assert.equal(trTexts(env).filter((t) => t.includes('Shipping information and details')).length, 0, `${displayMode}：舊的整段譯文拿掉`);
      assert.ok(trOf(byId(env, 'wl')), `${displayMode}：連結的譯文在連結裡`);
    }
    n = env.syncs().length;
    p.remove();
    await stepM();
    assert.deepEqual(sentSince(env, n), [], `${displayMode}：收回成一整段（對照表有譯文、不重送）`);
    if (displayMode === 'translation') assert.deepEqual(textsUnder(w), ['譯:Shipping information ', '譯:and details'], '收回後仍各節點換字（整段的對照表）');
    else assert.deepEqual(trTexts(env), ['譯:Shipping information and details'], `${displayMode}：只剩整段的一份譯文`);
    assert.deepEqual(env.by('web-error'), []);
  }
});

// ---- 步驟 3／修訂 4：按鈕（原地換字之後：按鈕本身、屬性、事件都不動，只換文字節點） ----

test('0.15.0 步驟3／修訂4：純文字按鈕（單獨成段、包在段落裡）：僅譯文原地換字（按鈕本身、屬性、事件不變；不新增 aria-label；input[type=submit] 不動）；雙語譯文在按鈕裡；還原後 textContent 完全相同', async () => {
  const page = (h, dom) => {
    dom.html.setAttribute('lang', 'en');
    dom.body.appendChild(h('main', {},
      h('div', { id: 'box' }, h('h3', {}, 'Limited time offer for members'),
        h('button', { id: 'b1', type: 'button' }, 'Add to cart'),
        h('button', { id: 'b2', type: 'button', 'aria-label': 'Add this item to your wish list' }, 'Save for later')),
      h('form', { id: 'f' }, h('p', {}, 'Join our newsletter today'),
        h('button', { id: 'b3', type: 'submit' }, 'Subscribe now'),
        h('input', { id: 'in', type: 'submit', value: 'Send message' })),
      h('ul', {}, h('li', { id: 'li' }, h('button', { id: 'b4', type: 'button' }, 'Show more results')))));
  };
  for (const displayMode of MODES) {
    const env = makeEnv({ gmStore: paired(), page });
    const before = pageSnap(env);
    const btns = ['b1', 'b2', 'b3', 'b4'].map((id) => byId(env, id));
    const texts = btns.map((b) => b.textContent);
    const fired = [];
    for (const b of btns) for (const type of ['click', 'keydown']) b.addEventListener(type, (e) => fired.push(`${b.id}:${e.type}:${e.key || ''}`));
    byId(env, 'f').addEventListener('submit', () => fired.push('f:submit'));
    await trigger(env, SETTINGS({ general: { displayMode } }));
    assert.ok(!sentTexts(env).includes('Send message'), `${displayMode}：input 的值不送`);
    await answerAll(env);
    for (const b of btns) {
      if (displayMode === 'translation') { assert.equal(b.textContent, `譯:${texts[btns.indexOf(b)]}`, `${b.id}：按鈕的字原地換`); continue; }
      // 雙語時 LI 裡唯一的按鈕照舊是 LI 一整段（譯文在 LI 最後）
      if (b.id === 'b4') { assert.ok(trOf(byId(env, 'li')), 'dual／b4：照舊在 LI 裡'); continue; }
      assert.equal(b.querySelectorAll('[data-imt-tr]').length, 1, `${displayMode}／${b.id}：譯文在按鈕裡`);
    }
    assert.equal(byId(env, 'b1').getAttribute('aria-label'), null, '原本沒有 aria-label：不新增');
    assert.equal(byId(env, 'b2').getAttribute('aria-label'), 'Add this item to your wish list', '原本有的不動');
    assert.equal(byId(env, 'b3').getAttribute('type'), 'submit', '表單按鈕的 type 不變');
    assert.equal(byId(env, 'in').getAttribute('value'), 'Send message', 'input[type=submit] 不動');
    assert.equal(byId(env, 'b3').parentNode, byId(env, 'f'), '按鈕還在原本的表單裡');
    for (const b of btns) { b.fire('click'); b.fire('keydown', { key: 'Enter' }); b.fire('keydown', { key: ' ' }); }
    byId(env, 'f').fire('submit');
    assert.deepEqual(fired, [...btns.flatMap((b) => [`${b.id}:click:`, `${b.id}:keydown:Enter`, `${b.id}:keydown: `]), 'f:submit'], `${displayMode}：網站的事件照常`);
    click(env);
    await settle(env);
    assert.deepEqual(btns.map((b) => b.textContent), texts, `${displayMode}：還原後 textContent 和原本完全相同`);
    assert.equal(pageSnap(env), before, `${displayMode}：還原後和觸發前完全相同`);
    assert.deepEqual(env.by('web-error'), []);
  }
});

test('0.15.0 修訂4→原地換字：按鈕裡有輸入元件、可聚焦的子元素、內距用 em；段落中間夾按鈕（Click [Save] to continue）→ 都只換文字節點（輸入元件、可聚焦元素、樣式不動）', async () => {
  const page = (h, dom) => {
    dom.html.setAttribute('lang', 'en');
    dom.body.appendChild(h('main', {}, h('div', {}, h('h3', {}, 'Product options and sizes'),
      h('button', { id: 'q', type: 'button' }, 'Quantity ', h('input', { type: 'number' })),
      h('button', { id: 'f', type: 'button' }, 'Open menu ', h('span', { tabindex: '0' }, 'more')),
      h('button', { id: 'em', type: 'button', css: { paddingLeft: '1em', paddingRight: '1em' } }, 'Checkout securely')),
      h('p', { id: 'inl' }, 'Click ', h('button', { id: 'sv', type: 'button' }, 'Save'), ' to continue editing')));
  };
  const env = makeEnv({ gmStore: paired(), page });
  const shapeBefore = shape(env.dom.body);
  await trigger(env, TR_ONLY);
  await answerAll(env, markEcho);
  assert.deepEqual(textsUnder(byId(env, 'q')), ['譯:Quantity ']);
  assert.ok(byId(env, 'q').querySelector('input'), '輸入元件不動');
  assert.deepEqual(textsUnder(byId(env, 'f')), ['譯:Open menu ', '譯:more']);
  assert.deepEqual(textsUnder(byId(env, 'em')), ['譯:Checkout securely']);
  assert.deepEqual(textsUnder(byId(env, 'inl')), ['譯:Click ', '譯:Save', ' 譯:to continue editing'], '夾按鈕的段落：各節點換字、按鈕還在');
  assert.equal(shape(env.dom.body), shapeBefore);
  assert.deepEqual(env.by('web-error'), []);
});

test('B13 回歸（plans/yakuru-backlog-batch2.md；鎖現況）：勾選框標籤的 6 種結構（flex 的 label、一般 label、label 直接帶字、label[for]、彈窗裡的 flex 表單、::before 畫的勾選框）→ 僅譯文時標籤的字都換成譯文、按鈕也翻；勾選框是同一個節點、屬性不變、沒被寫字；還原後和翻譯前完全相同', async () => {
  const LABELS = [['l1', '次回から表示しない'], ['l2', 'ログイン状態を保持する'], ['l3', '利用規約に同意します'], ['l4', 'メールマガジンを受け取る'], ['l5', '次回から表示しない'], ['l6', '今後表示しない']];
  const page = (h, dom) => {
    dom.html.setAttribute('lang', 'ja');
    dom.body.appendChild(h('main', {},
      h('div', {}, h('label', { css: { display: 'flex' } }, h('input', { type: 'checkbox', id: 'c1' }), h('span', { id: 'l1' }, '次回から表示しない'))),
      h('div', {}, h('label', {}, h('input', { type: 'checkbox', id: 'c2' }), h('span', { id: 'l2' }, 'ログイン状態を保持する'))),
      h('div', {}, h('label', { id: 'l3' }, h('input', { type: 'checkbox', id: 'c3' }), ' 利用規約に同意します')),
      h('div', {}, h('input', { type: 'checkbox', id: 'c' }), h('label', { for: 'c', id: 'l4' }, 'メールマガジンを受け取る')),
      h('div', { role: 'dialog', 'aria-modal': 'true', css: { position: 'fixed' } },
        h('form', {}, h('div', { css: { display: 'flex' } },
          h('label', { css: { display: 'flex' } }, h('input', { type: 'checkbox', id: 'c5' }), h('span', { id: 'l5' }, '次回から表示しない')),
          h('button', { type: 'button', id: 'close' }, '閉じる')))),
      h('div', {}, h('label', {}, h('input', { type: 'checkbox', id: 'c6', css: { display: 'none' } }),
        h('span', { id: 'l6', pseudo: { '::before': '""' } }, '今後表示しない')))));
  };
  const env = makeEnv({ gmStore: paired(), page });
  const inputs = env.dom.document.querySelectorAll('input');
  assert.equal(inputs.length, 6, '前提：6 個勾選框');
  const attrsBefore = inputs.map((n) => JSON.stringify(n.attrs));
  const before = pageSnap(env);
  await trigger(env, TRANSLATION());
  await answerAll(env, markEcho);
  for (const [id, txt] of LABELS) {
    const all = textsUnder(byId(env, id)).join('');
    assert.ok(all.includes(`譯:${txt}`), `${id}：${JSON.stringify(textsUnder(byId(env, id)))}`);
    assert.ok(!all.replace(`譯:${txt}`, '').includes(txt), `${id} 不留原文`);
  }
  assert.deepEqual(textsUnder(byId(env, 'close')), ['譯:閉じる'], '彈窗的按鈕也翻');
  const after = env.dom.document.querySelectorAll('input');
  assert.equal(after.length, 6);
  inputs.forEach((n, i) => {
    assert.equal(after[i], n, `勾選框 ${i + 1} 是同一個節點`);
    assert.equal(JSON.stringify(n.attrs), attrsBefore[i], `勾選框 ${i + 1} 屬性不變`);
    assert.equal(n.childNodes.length, 0, `勾選框 ${i + 1} 沒被寫字`);
  });
  assert.deepEqual(env.by('web-error'), []);
  click(env);
  await settle(env);
  assert.equal(pageSnap(env), before, '還原後和翻譯前完全相同');
});

// ---- 步驟 4／修訂 3：圖示（原地換字之後不用量：圖示元素、偽元素都不受影響） ----

test('0.15.0 步驟4／修訂3→原地換字：連結的 ::after（空字串、em 寬度）、px／em 尺寸的 svg、帶尺寸或背景圖的 ::before、kao 式圖示容器 → 只換文字節點；圖示原位不動、字色是網站自己的；還原和觸發前完全相同', async () => {
  const page = (h, dom) => {
    dom.html.setAttribute('lang', 'ja');
    dom.body.appendChild(h('main', {},
      h('div', {}, h('p', {}, '期間限定のセールを開催中です'),
        h('a', { id: 'hdt', href: '/buy', class: 'hdt-btn', rect: { width: 160 }, css: { display: 'inline-block', paddingLeft: '18px', paddingRight: '18px' },
          pseudo: { '::after': { content: '""', width: '100%', height: '2px' } } }, '今すぐ注文する'),
        h('a', { id: 'ul', href: '/u', pseudo: { '::after': { content: '""', width: '1em', height: '1px' } } }, '詳しくはこちら'),
        h('a', { id: 'ic', href: '/i' }, h('svg', { css: { width: '16px', height: '16px' } }, h('path', {})), 'お問い合わせ'),
        h('a', { id: 'icem', href: '/e' }, h('svg', { css: { width: '1em', height: '1em' } }, h('path', {})), 'よくある質問')),
      h('ul', {},
        h('li', {}, h('a', { href: '/2', css: { display: 'flex' } }, h('svg', {}, h('path', {})), h('span', { id: 's2', pseudo: { '::before': { content: '""', width: '12px', height: '12px' } } }, '店舗検索'))),
        h('li', { id: 'k1' }, h('a', { id: 'ka', href: '/k', css: { color: 'rgb(0, 0, 238)' } },
          h('span', { id: 'kw', class: 'icon-wrap' }, h('svg', { css: { width: '12px', height: '12px' } }, h('path', {})),
            h('span', { id: 'kl', css: { color: 'rgb(51, 51, 51)' } }, '製品情報'), h('span', { css: { color: 'rgb(51, 51, 51)' } }, 'を見る')))))));
  };
  const env = makeEnv({ gmStore: paired(), page });
  const before = pageSnap(env);
  const shapeBefore = shape(env.dom.body);
  await trigger(env, TR_ONLY);
  await answerAll(env, markEcho);
  for (const [id, want] of [['hdt', ['譯:今すぐ注文する']], ['ul', ['譯:詳しくはこちら']], ['ic', ['譯:お問い合わせ']], ['icem', ['譯:よくある質問']], ['s2', ['譯:店舗検索']], ['kw', ['譯:製品情報', '譯:を見る']]]) {
    assert.deepEqual(textsUnder(byId(env, id)), want, id);
  }
  assert.equal(byId(env, 'ic').querySelector('svg').parentNode, byId(env, 'ic'), 'svg 留在原位');
  assert.equal(env.ctx.getComputedStyle(byId(env, 'kl')).color, 'rgb(51, 51, 51)', '字色是網站自己的（不變成連結的藍）');
  assert.equal(shape(env.dom.body), shapeBefore, '沒有藏任何元素、沒有寫樣式');
  click(env);
  await settle(env);
  assert.equal(pageSnap(env), before, '還原後和觸發前完全相同');
  assert.deepEqual(env.by('web-error'), []);
});

// ---- 步驟 8／修訂 6：文字畫在 <img> 上 ----

test('0.15.0 步驟8／修訂6：橫幅文字畫在定位的 <img>／<picture> 上（gaahleri 綠／紅橫幅：白字、外層深色字）→ 雙語量不到底色、譯文用原文的白字；圖片沒蓋住文字框、沒有定位、或段落自己有底色時照舊；僅譯文原地換字（字色本來就是網站的）', async () => {
  // 每組放在不同高度（y＝第幾組 × 1000），圖只會蓋住同一組的文字
  const at = (y, r) => ({ ...r, top: r.top + y, bottom: r.bottom + y });
  const BIG = { top: 0, bottom: 300, left: 0, right: 1000, width: 1000, height: 300 };
  const TXT = { top: 100, bottom: 130, left: 100, right: 600, width: 500, height: 30 };
  const SMALL = { top: 100, bottom: 116, left: 80, right: 96, width: 16, height: 16 };
  const page = (h, dom) => {
    dom.html.setAttribute('lang', 'en');
    dom.body.css.color = 'rgb(51, 51, 51)';
    dom.body.appendChild(h('main', {},
      h('div', { id: 'g1', css: { position: 'relative' } }, h('img', { src: 'green.jpg', css: { position: 'absolute' }, rect: at(0, BIG) }),
        h('div', {}, h('p', { id: 't1', css: { color: 'rgb(255, 255, 255)' }, rect: at(0, TXT) }, 'Free shipping on all spring orders'))),
      h('div', { id: 'g2' }, h('picture', { css: { position: 'absolute' } }, h('img', { src: 'red.jpg', rect: at(1000, BIG) })),
        h('div', { css: { position: 'absolute' } }, h('p', { id: 't2', css: { color: 'rgb(255, 255, 255)' }, rect: at(1000, TXT) }, 'Members get early access today'))),
      h('div', {}, h('img', { src: 'icon.png', css: { position: 'absolute' }, rect: at(2000, SMALL) }),
        h('div', {}, h('p', { id: 't3', css: { color: 'rgb(255, 255, 255)' }, rect: at(2000, TXT) }, 'Small icon next to the text'))),
      h('div', {}, h('img', { src: 'flow.jpg', rect: at(3000, BIG) }),
        h('div', {}, h('p', { id: 't4', css: { color: 'rgb(255, 255, 255)' }, rect: at(3000, TXT) }, 'Image in normal flow above'))),
      h('div', { css: { position: 'relative' } }, h('img', { src: 'green.jpg', css: { position: 'absolute' }, rect: at(4000, BIG) }),
        h('div', {}, h('p', { id: 't5', css: { color: 'rgb(255, 255, 255)', backgroundColor: 'rgb(255, 255, 255)' }, rect: at(4000, TXT) }, 'Paragraph with its own white box')))));
  };
  const env = makeEnv({ gmStore: paired(), page });
  await trigger(env, SETTINGS({ general: { displayMode: 'dual' } }));
  await answerAll(env);
  const col = (id) => nextTr(byId(env, id)).style.props.color;
  assert.equal(col('t1'), 'rgb(255, 255, 255)', '定位的 img 蓋住文字 → 白字');
  assert.equal(col('t2'), 'rgb(255, 255, 255)', 'picture 裡的 img、文字那層定位 → 白字');
  assert.equal(col('t3'), undefined, '小圖示沒蓋住文字框 → 照舊（白底算法，不帶白字）');
  assert.equal(col('t4'), undefined, '沒有定位的圖片 → 照舊');
  assert.equal(col('t5'), undefined, '段落自己有底色 → 照舊');
  assert.deepEqual(env.by('web-error'), []);
  const tenv = makeEnv({ gmStore: paired(), page });
  await trigger(tenv, TR_ONLY);
  await answerAll(tenv);
  for (const id of ['t1', 't2', 't3', 't4', 't5']) {
    assert.match(byId(tenv, id).childNodes[0].nodeValue, /^譯:/, `${id}：原地換字`);
    assert.equal(byId(tenv, id).style.props.color, undefined, `${id}：不寫字色`);
  }
});

// ===========================================================================
// 僅譯文模式改成原地換字（plans/imt-lite-web-redesign.md 核心 1–5、審查後修訂 1–6）：
// 每個文字節點的原文存在記憶體、直接改 nodeValue；不插元素、不藏元素；還原放回原文。
// ===========================================================================

function inplacePage(h, dom) {
  dom.html.setAttribute('lang', 'en');
  dom.body.appendChild(h('main', {},
    h('p', { id: 'a' }, 'Hello world paragraph'),
    h('p', { id: 'b' }, 'Click ', h('a', { href: '/x', id: 'lnk' }, 'this link'), ' to continue.'),
    h('div', { id: 'box' }, h('p', {}, 'Block sibling text'), h('button', { id: 'btn' }, 'Save changes')),
    h('form', { id: 'f' }, h('input', { type: 'submit', value: 'Send it', id: 'sub' })),
  ));
}

test('原地換字 核心1：僅譯文模式直接改文字節點（同一個節點物件）、不插元素不藏元素、版面形狀不變；連結與按鈕仍是原本的元素（點擊、送出照常）；input[type=submit] 不動；還原後和觸發前完全相同', async () => {
  const env = makeEnv({ gmStore: paired(), page: inplacePage });
  const before = pageSnap(env);
  const shapeBefore = shape(env.dom.body);
  const a0 = byId(env, 'a').childNodes[0];
  const [b0, , b2] = byId(env, 'b').childNodes;
  const l0 = byId(env, 'lnk').childNodes[0];
  let clicks = 0;
  let submits = 0;
  byId(env, 'lnk').addEventListener('click', () => { clicks++; });
  byId(env, 'f').addEventListener('submit', () => { submits++; });
  await trigger(env, TRANSLATION());
  await answerAll(env, markEcho);
  assert.equal(byId(env, 'a').childNodes[0], a0, '同一個文字節點');
  assert.equal(a0.nodeValue, '譯:Hello world paragraph');
  assert.deepEqual([b0.nodeValue, l0.nodeValue, b2.nodeValue], ['譯:Click ', '譯:this link', ' 譯:to continue.'], '每個文字節點各自換字、頭尾空白照原文');
  assert.equal(byId(env, 'btn').childNodes[0].nodeValue, '譯:Save changes', '按鈕裡的字原地換');
  assert.equal(byId(env, 'sub').getAttribute('value'), 'Send it', 'input[type=submit] 不動');
  assert.equal(env.dom.document.querySelectorAll('[data-imt-tr]').length, 0, '沒有插入任何譯文元素');
  assert.equal(shape(env.dom.body), shapeBefore, '標籤、屬性、class、行內樣式都沒變（沒有藏任何元素）');
  byId(env, 'lnk').fire('click');
  byId(env, 'f').fire('submit');
  assert.deepEqual([clicks, submits], [1, 1], '連結點擊與表單送出照常');
  const sent = env.syncs().length;
  for (let i = 0; i < 5; i++) await settle(env);
  assert.equal(env.syncs().length, sent, '自己改的字不會再觸發翻譯');
  assert.deepEqual(env.by('web-mutation'), [], '自己改的字不算網站變動');
  click(env);   // 還原
  await settle(env);
  assert.equal(pageSnap(env), before, '還原後 head／body 和觸發前完全相同');
  noLeak(env, 'Hello world', '譯:');
});

test('原地換字（真機 Ars Technica）：譯文是中文時，節點交界的英文詞間空白不留（任一側全形標點、或兩側都是中文字）；有一側是英數字就留；還原後和觸發前完全相同', async () => {
  const page = (h, dom) => {
    dom.html.setAttribute('lang', 'en');
    dom.body.appendChild(h('main', {},
      h('p', { id: 'b' }, 'Release of the ', h('a', { href: '/x', id: 'lnk' }, 'first modern electric car'), ' aimed at a broad market.'),
      h('p', { id: 'c' }, 'Made by ', h('a', { href: '/y', id: 'l2' }, 'EV1 maker'), ' in 1996 for sale.'),
    ));
  };
  const env = makeEnv({ gmStore: paired(), page });
  const before = pageSnap(env);
  const [b0, , b2] = byId(env, 'b').childNodes;
  const l0 = byId(env, 'lnk').childNodes[0];
  const [c0, , c2] = byId(env, 'c').childNodes;
  const l2 = byId(env, 'l2').childNodes[0];
  const tr = {
    'Release of the': '推出的', 'first modern electric car': '第一台現代電動汽車', 'aimed at a broad market.': '，針對廣泛的市場。',
    'Made by': '製造商是', 'EV1 maker': 'EV1 廠商', 'in 1996 for sale.': '1996 年開賣。',
  };
  await trigger(env, TRANSLATION());
  await answerAll(env, (rec) => ({
    items: rec.body.items.map((it) => ({ id: it.id, text: it.text.replace(/⟦(\d+)⟧([\s\S]*?)⟦\/\1⟧/g, (m, n, s) => MK(n, tr[s])) })),
  }));
  assert.deepEqual([b0.nodeValue, l0.nodeValue, b2.nodeValue], ['推出的', '第一台現代電動汽車', '，針對廣泛的市場。'], '中文接中文、中文接全形標點：不留空白');
  assert.deepEqual([c0.nodeValue, l2.nodeValue, c2.nodeValue], ['製造商是 ', 'EV1 廠商', ' 1996 年開賣。'], '有一側是英數字：空白照原文');
  click(env);   // 還原
  await settle(env);
  assert.equal(pageSnap(env), before, '還原後 head／body 和觸發前完全相同');
});

test('原地換字（真機維基百科「電 動汽車」）：段落元素自己底下的虛詞節點（An、is an）譯文可以是空的 → 節點清掉、不留原文也不拆字；行內元素裡的字變空 → 標記不合格、改逐節點翻；還原後和觸發前完全相同', async () => {
  const page = (h, dom) => {
    dom.html.setAttribute('lang', 'en');
    dom.body.appendChild(h('main', {},
      h('p', { id: 'w' }, 'An ', h('b', { id: 'wb' }, 'electric car'), ' is an ', h('a', { href: '/a', id: 'wa' }, 'automobile'), ' powered by motors.'),
      h('p', { id: 'x' }, 'Read the ', h('a', { href: '/b', id: 'xa' }, 'full story'), ' right here now.'),
      h('p', { id: 'y' }, 'Do not take this medicine with alcohol. ', h('a', { href: '/c', id: 'ya' }, 'Learn more')),
    ));
  };
  const env = makeEnv({ gmStore: paired(), page });
  const before = pageSnap(env);
  const [w0, , w2, , w4] = byId(env, 'w').childNodes;
  const wb = byId(env, 'wb').childNodes[0];
  const wa = byId(env, 'wa').childNodes[0];
  const [x0, , x2] = byId(env, 'x').childNodes;
  const xa = byId(env, 'xa').childNodes[0];
  const tr = {
    An: '', 'electric car': '電動汽車', 'is an': '是一種', automobile: '汽車', 'powered by motors.': '，由馬達驅動。',
    'Read the': '在這裡閱讀', 'full story': '', 'right here now.': '完整報導。',
    'Do not take this medicine with alcohol.': '', 'Learn more': '瞭解更多',
  };
  await trigger(env, TRANSLATION());
  await answerAll(env, (rec) => ({
    items: rec.body.items.map((it) => ({
      id: it.id,
      text: it.marks ? it.text.replace(/⟦(\d+)⟧([\s\S]*?)⟦\/\1⟧/g, (m, n, s) => MK(n, tr[s])) : `譯:${it.text}`,
    })),
  }));
  assert.deepEqual([w0.nodeValue, wb.nodeValue, w2.nodeValue, wa.nodeValue, w4.nodeValue], ['', '電動汽車', '是一種', '汽車', '，由馬達驅動。'], '虛詞節點清掉、其餘各自換字');
  assert.deepEqual([x0.nodeValue, xa.nodeValue, x2.nodeValue], ['譯:Read the ', '譯:full story', ' 譯:right here now.'], '連結裡的字變空 → 不合格 → 逐節點翻（連結有字）');
  assert.deepEqual([byId(env, 'y').childNodes[0].nodeValue, byId(env, 'ya').childNodes[0].nodeValue], ['譯:Do not take this medicine with alcohol. ', '譯:Learn more'], 'Codex：整句（警語）不可被清空 → 不合格 → 逐節點翻');
  click(env);   // 還原
  await settle(env);
  assert.equal(pageSnap(env), before, '還原後 head／body 和觸發前完全相同');
});

test('原地換字 修訂2：多個文字節點的段落每個節點一個標記（⟦1⟧…⟦/1⟧，含換行、圖示兩側）、送出時帶 marks；只有一個文字節點的段落照舊送純文字（不帶 marks）', async () => {
  const page = (h, dom) => {
    dom.html.setAttribute('lang', 'en');
    dom.body.appendChild(h('main', {},
      h('p', { id: 'b' }, 'Click ', h('a', { href: '/x' }, 'this link'), ' to continue.'),
      h('p', { id: 'br' }, 'First line', h('br', {}), 'second line'),
      h('p', { id: 'ic' }, h('a', { href: '/i' }, h('svg', {}, h('path', {})), 'Contact us'), ' anytime here'),
      h('p', { id: 'one' }, 'Only one text node here'),
    ));
  };
  const env = makeEnv({ gmStore: paired(), page });
  await trigger(env, TRANSLATION());
  const items = env.live().flatMap((r) => r.body.items);
  const by = (re) => items.find((it) => re.test(it.text));
  assert.deepEqual(by(/Click/), { id: by(/Click/).id, text: `${MK(1, 'Click')} ${MK(2, 'this link')} ${MK(3, 'to continue.')}`, marks: 3, keep: [2, 3] });
  assert.deepEqual([by(/First/).text, by(/First/).marks], [`${MK(1, 'First line')} ${MK(2, 'second line')}`, 2], '<br> 兩側各一個標記');
  assert.deepEqual([by(/Contact/).text, by(/Contact/).marks], [`${MK(1, 'Contact us')} ${MK(2, 'anytime here')}`, 2], 'svg 不算文字');
  assert.deepEqual(by(/Only one/), { id: by(/Only one/).id, text: 'Only one text node here' }, '單一文字節點：純文字、沒有 marks');
  await answerAll(env, markEcho);
  assert.deepEqual(textsUnder(byId(env, 'br')), ['譯:First line', '譯:second line']);
  assert.deepEqual(textsUnder(byId(env, 'ic')), ['譯:Contact us', ' 譯:anytime here']);
  assert.ok(byId(env, 'ic').querySelector('svg'), '圖示原封不動');
});

test('原地換字 修訂2：原文裡有 ⟦／⟧ 先跳脫成 〚〛 再送、譯文回來換回；跳脫不了（同段也有 〚〛）→ 直接逐節點翻', async () => {
  const page = (h, dom) => {
    dom.html.setAttribute('lang', 'en');
    dom.body.appendChild(h('main', {},
      h('p', { id: 'e' }, 'Use ⟦x⟧ syntax ', h('b', {}, 'carefully')),
      h('p', { id: 'n' }, 'Both ⟦y⟧ and 〚z〛 ', h('b', {}, 'appear here')),
    ));
  };
  const env = makeEnv({ gmStore: paired(), page });
  await trigger(env, TRANSLATION());
  const items = env.live().flatMap((r) => r.body.items);
  const e = items.find((it) => /Use/.test(it.text));
  assert.equal(e.text, `${MK(1, 'Use 〚x〛 syntax')} ${MK(2, 'carefully')}`);
  assert.equal(e.marks, 2);
  const n = items.filter((it) => /Both|appear/.test(it.text));
  assert.deepEqual(n.map((it) => [it.text, it.marks]), [['Both ⟦y⟧ and 〚z〛', undefined], ['appear here', undefined]], '逐節點、不帶標記');
  await answerAll(env, markEcho);
  assert.deepEqual(textsUnder(byId(env, 'e')), ['譯:Use ⟦x⟧ syntax ', '譯:carefully'], '換回原本的符號');
  assert.deepEqual(textsUnder(byId(env, 'n')), ['譯:Both ⟦y⟧ and 〚z〛', '譯:appear here'], '全形括號後面的節點交界不留空白（webTightEdge）');
});

test('原地換字 修訂3：標記不合格（模型弄丟標記、或伺服器回 fallback）→ 改成每個文字節點各自翻譯重試一次（短文字、無標記）；逐節點也失敗 → 保留原文不動、記 log；不會把整段塞進第一個節點', async () => {
  const env = makeEnv({ gmStore: paired(), page: inplacePage });
  await trigger(env, TRANSLATION());
  const first = env.live();
  for (const r of first) {
    reply(r, 200, { items: r.body.items.map((it) => (it.marks ? { id: it.id, text: '整段塞在一起沒有標記' } : { id: it.id, text: `譯:${it.text}` })) });
  }
  await settle(env);
  const retry = env.live();
  assert.equal(retry.length, 1, '標記不合格的段落另送一次');
  const pid = itemOf(env, (it) => it.marks).id;
  assert.deepEqual(retry[0].body.items, [
    { id: `${pid}.0`, text: 'Click', frag: true }, { id: `${pid}.1`, text: 'this link' }, { id: `${pid}.2`, text: 'to continue.' },
  ], '逐節點、不帶標記；段落直屬的短片段帶 frag（0.15.11），連結裡的字、有句點的不帶');
  assert.deepEqual(textsUnder(byId(env, 'b')), ['Click ', 'this link', ' to continue.'], '等逐節點結果時原文不動（不塞進第一個節點）');
  reply(retry[0], 200, markEcho(retry[0]));
  await settle(env);
  assert.deepEqual(textsUnder(byId(env, 'b')), ['譯:Click ', '譯:this link', ' 譯:to continue.']);
  assert.equal(env.by('web-mark').reduce((n, d) => n + d.fail, 0), 1, '記一筆（只有數量）');

  // 伺服器回 fallback（標記不合格、PLaMo 翻不出來）→ 同樣逐節點；逐節點有一段 fallback → 整段保留原文
  const env2 = makeEnv({ gmStore: paired(), page: inplacePage });
  await trigger(env2, TRANSLATION());
  for (const r of env2.live()) reply(r, 200, { items: r.body.items.map((it) => (it.marks ? { id: it.id, text: it.text, fallback: true } : { id: it.id, text: `譯:${it.text}` })) });
  await settle(env2);
  const r2 = env2.live();
  assert.equal(r2.length, 1);
  reply(r2[0], 200, { items: r2[0].body.items.map((it, i) => (i === 1 ? { id: it.id, text: it.text, fallback: true } : { id: it.id, text: `譯:${it.text}` })) });
  await settle(env2);
  assert.deepEqual(textsUnder(byId(env2, 'b')), ['Click ', 'this link', ' to continue.'], '逐節點也失敗：保留原文');
  assert.equal(byId(env2, 'a').childNodes[0].nodeValue, '譯:Hello world paragraph', '其他段落照常');
  assert.ok(env2.by('web-mark').some((d) => d.nodesFail === 1));
  await settle(env2);
  assert.equal(env2.live().length, 0, '不再重送');
  noLeak(env2, 'Click', 'this link');
});

test('原地換字 修訂1：套用前逐項確認——在途時網站改了節點的字、換掉節點、切換顯示方式 → 丟棄這次結果、該段重新排程；其他段照常套用', async () => {
  // 網站改字（第三種文字）
  const env = makeEnv({ gmStore: paired(), page: inplacePage });
  await trigger(env, TRANSLATION());
  const req = env.live()[0];
  const b0 = byId(env, 'b').childNodes[0];
  b0.nodeValue = 'Press ';
  reply(req, 200, markEcho(req));
  await settle(env);
  assert.equal(b0.nodeValue, 'Press ', '舊結果不寫入');
  assert.equal(byId(env, 'lnk').childNodes[0].nodeValue, 'this link', '同段其他節點也不寫');
  assert.equal(byId(env, 'a').childNodes[0].nodeValue, '譯:Hello world paragraph', '其他段照常');
  const re = env.live();
  assert.equal(re.length, 1);
  assert.equal(re[0].body.items[0].text, `${MK(1, 'Press')} ${MK(2, 'this link')} ${MK(3, 'to continue.')}`);
  reply(re[0], 200, markEcho(re[0]));
  await settle(env);
  assert.equal(b0.nodeValue, '譯:Press ');

  // 網站把連結裡的文字節點換成同文字的新節點：舊節點不寫；新節點拿到譯文（對照表已有，不再送）
  const env2 = makeEnv({ gmStore: paired(), page: inplacePage });
  await trigger(env2, TRANSLATION());
  const req2 = env2.live()[0];
  const lnk = byId(env2, 'lnk');
  const old = lnk.childNodes[0];
  const fresh = env2.dom.document.createTextNode('this link');
  lnk.removeChild(old);
  lnk.appendChild(fresh);
  reply(req2, 200, markEcho(req2));
  await settle(env2);
  assert.equal(old.nodeValue, 'this link', '離開文件的舊節點不寫');
  assert.equal(fresh.nodeValue, '譯:this link', '新節點照對照表換字');
  assert.equal(env2.live().length, 0, '不再送');

  // 在途時切換顯示方式（僅譯文 → 雙語）：結果作廢，照雙語重新送（純文字）
  const env3 = makeEnv({ gmStore: paired(), page: inplacePage });
  await trigger(env3, TRANSLATION());
  const req3 = env3.live()[0];
  ballClick(env3);
  tap(seg(env3, 'mode', 'dual'));
  reply(lastQuick(env3), 200, quickOk());
  reply(req3, 200, markEcho(req3));
  await settle(env3);
  assert.deepEqual(textsUnder(byId(env3, 'b')).slice(0, 3), ['Click ', 'this link', ' to continue.'], '僅譯文的結果不寫進雙語模式');
  const re3 = env3.live();
  assert.ok(re3.length >= 1);
  assert.ok(re3.flatMap((r) => r.body.items).some((it) => it.text === 'Click this link to continue.' && it.marks === undefined), '照雙語重送整段純文字');
  await answerAll(env3);
  assert.equal(nextTr(byId(env3, 'b')).textContent, '譯:Click this link to continue.');
});

test('原地換字 核心3：網站改字三種情況——寫成我們的譯文 → 不理；寫回原文 → 重新寫入譯文，同一節點短時間內寫回 3 次就放棄該段、恢復原文並記 log；寫成新的字 → 當原文更新、重新送翻', async () => {
  const env = makeEnv({ gmStore: paired(), page: inplacePage });
  await trigger(env, TRANSLATION());
  await answerAll(env, markEcho);
  const a0 = byId(env, 'a').childNodes[0];
  const sent = env.syncs().length;
  // 1) 網站把同一個值再寫一次
  a0.nodeValue = '譯:Hello world paragraph';
  await settle(env);
  assert.equal(env.syncs().length, sent);
  assert.equal(a0.nodeValue, '譯:Hello world paragraph');
  // 2) 寫回原文（框架重繪）：重新寫入譯文
  a0.nodeValue = 'Hello world paragraph';
  await settle(env);
  assert.equal(a0.nodeValue, '譯:Hello world paragraph', '第一次寫回：重新寫入');
  a0.nodeValue = 'Hello world paragraph';
  await settle(env);
  assert.equal(a0.nodeValue, '譯:Hello world paragraph', '第二次寫回：重新寫入');
  a0.nodeValue = 'Hello world paragraph';
  await settle(env);
  assert.equal(a0.nodeValue, 'Hello world paragraph', '第三次：放棄、保留網站的原文');
  assert.equal(env.by('web-fight').length, 1, '記一筆');
  a0.nodeValue = 'Hello world paragraph';
  await settle(env);
  assert.equal(a0.nodeValue, 'Hello world paragraph', '放棄後不再拉鋸');
  assert.equal(env.syncs().length, sent, '拉鋸期間沒有翻譯請求');
  // 3) 寫成新的字：重新送翻（同段其他節點先恢復原文）
  const b0 = byId(env, 'b').childNodes[0];
  b0.nodeValue = 'Tap ';
  await settle(env);
  assert.deepEqual(textsUnder(byId(env, 'b')), ['Tap ', 'this link', ' to continue.']);
  const re = env.live();
  assert.equal(re.length, 1);
  assert.equal(re[0].body.items[0].text, `${MK(1, 'Tap')} ${MK(2, 'this link')} ${MK(3, 'to continue.')}`);
  reply(re[0], 200, markEcho(re[0]));
  await settle(env);
  assert.deepEqual(textsUnder(byId(env, 'b')), ['譯:Tap ', '譯:this link', ' 譯:to continue.']);
  // 還原：只還原目前值仍是我們寫的節點；網站改寫過的保留網站的值
  byId(env, 'lnk').childNodes[0].nodeValue = 'SITE OWN TEXT';
  click(env);
  await settle(env);
  assert.deepEqual(textsUnder(byId(env, 'b')), ['Tap ', 'SITE OWN TEXT', ' to continue.'], '還原成網站最後自己的文字');
  assert.equal(a0.nodeValue, 'Hello world paragraph');
  noLeak(env, 'Hello world', 'Tap');
});

test('原地換字 核心3：框架一再把文字節點換成原文的新節點（React 式重繪）→ 每次都補上譯文，同一段短時間內 3 次就放棄、恢復原文並記 log；之後同一段不再換字', async () => {
  const env = makeEnv({ gmStore: paired(), page: inplacePage });
  await trigger(env, TRANSLATION());
  await answerAll(env, markEcho);
  const p = byId(env, 'a');
  const rerender = () => { p.textContent = 'Hello world paragraph'; };
  rerender();
  await settle(env);
  assert.equal(p.childNodes[0].nodeValue, '譯:Hello world paragraph', '重繪後補上（對照表，不送）');
  rerender();
  await settle(env);
  assert.equal(p.childNodes[0].nodeValue, '譯:Hello world paragraph');
  rerender();
  await settle(env);
  assert.equal(p.childNodes[0].nodeValue, 'Hello world paragraph', '第三次：放棄');
  assert.equal(env.by('web-fight').length, 1);
  rerender();
  await settle(env);
  assert.equal(p.childNodes[0].nodeValue, 'Hello world paragraph', '放棄後不再補');
  assert.equal(env.live().length, 0);
});

test('原地換字 修訂4：段落子節點增減、分段邊界改變 → 作廢並重建受影響的段（仍擁有的節點用記憶體裡的原文組回）；不重複翻、沒有殘留', async () => {
  const page = (h, dom) => {
    dom.html.setAttribute('lang', 'en');
    dom.body.appendChild(h('main', {}, h('div', { id: 'd' }, 'Intro text of the box ', h('a', { href: '/m' }, 'More details'))));
  };
  const env = makeEnv({ gmStore: paired(), page });
  const before = pageSnap(env);
  await trigger(env, TRANSLATION());
  await answerAll(env, markEcho);
  const d = byId(env, 'd');
  assert.deepEqual(textsUnder(d), ['譯:Intro text of the box ', '譯:More details']);
  // 網站在段落裡插入一個區塊：變成混合容器 → 原段落作廢、照新的分段重翻
  d.appendChild(env.h('p', {}, 'Inserted block paragraph'));
  await settle(env);
  env.ioFire();
  await settle(env);
  const items = env.live().flatMap((r) => r.body.items);
  assert.ok(items.some((it) => it.text === 'Inserted block paragraph'), '新區塊成段');
  assert.ok(!items.some((it) => /譯:/.test(it.text)), '送出的是原文（用記憶體裡的原文組回，不會把譯文當原文送）');
  await answerAll(env, markEcho);
  const texts = textsUnder(d);
  assert.equal(texts.filter((t) => /譯:譯:/.test(t)).length, 0, '沒有重複翻');
  assert.equal(texts[texts.length - 1], '譯:Inserted block paragraph');
  d.removeChild(d.childNodes[d.childNodes.length - 1]);
  await settle(env);
  await answerAll(env, markEcho);
  click(env);
  await settle(env);
  assert.equal(pageSnap(env), before, '還原後和觸發前相同');
});

test('原地換字：顯示方式就地切換——單一文字節點的段落兩個方向都不送請求；多節點段落僅譯文 → 雙語用接起來的譯文、再切回僅譯文沿用各節點譯文（都不送）', async () => {
  const env = makeEnv({ gmStore: paired(), page: inplacePage });
  await trigger(env, TRANSLATION());
  await answerAll(env, markEcho);
  const sent = env.syncs().length + env.ticketReqs.length;
  ballClick(env);
  tap(seg(env, 'mode', 'dual'));
  reply(lastQuick(env), 200, quickOk());
  assert.equal(byId(env, 'a').childNodes[0].nodeValue, 'Hello world paragraph', '雙語：原文放回');
  assert.equal(nextTr(byId(env, 'a')).textContent, '譯:Hello world paragraph');
  assert.deepEqual(textsUnder(byId(env, 'b')).slice(0, 3), ['Click ', 'this link', ' to continue.']);
  assert.equal(nextTr(byId(env, 'b')).textContent, '譯:Click 譯:this link 譯:to continue.', '多節點：各節點譯文依原本的空白接起來');
  tap(seg(env, 'mode', 'translation'));
  reply(lastQuick(env), 200, quickOk({ general: { displayMode: 'translation' } }));
  assert.equal(env.dom.document.querySelectorAll('[data-imt-tr]').length, 0, '譯文元素拿掉');
  assert.deepEqual(textsUnder(byId(env, 'b')), ['譯:Click ', '譯:this link', ' 譯:to continue.']);
  await settle(env);
  assert.equal(env.syncs().length + env.ticketReqs.length, sent, '沒有翻譯請求');
  assert.deepEqual(env.by('web-error'), []);
});

test('原地換字：雙語翻好後切到僅譯文——單一文字節點的段落直接換字；多節點段落要逐節點譯文 → 另送一次帶標記的請求（對照表有就不送）', async () => {
  const env = makeEnv({ gmStore: paired(), page: inplacePage });
  await trigger(env);
  await answerAll(env);
  const sent = env.syncs().length;
  ballClick(env);
  tap(seg(env, 'mode', 'translation'));
  reply(lastQuick(env), 200, quickOk({ general: { displayMode: 'translation' } }));
  assert.equal(byId(env, 'a').childNodes[0].nodeValue, '譯:Hello world paragraph');
  assert.equal(nextTr(byId(env, 'a')), null);
  await settle(env);
  const re = env.syncs().slice(sent);
  assert.equal(re.length, 1);
  assert.deepEqual(re[0].body.items.map((it) => it.marks), [3], '只送多節點的那一段');
  await answerAll(env, markEcho);
  assert.deepEqual(textsUnder(byId(env, 'b')), ['譯:Click ', '譯:this link', ' 譯:to continue.']);
});

test('原地換字 修訂6／各內容類型：導覽列（flex）、details 大選單展開補翻、帶 svg／::after 的連結、可聚焦 line-clamp 簡介＋更多、商品卡、讀屏文字、圖片上的字——畫面上看不到原文（讀屏文字除外）、圖示原封不動、沒有插入或藏任何元素', async () => {
  const page = (h, dom) => {
    dom.html.setAttribute('lang', 'ja');
    dom.body.appendChild(h('header', {},
      h('nav', { css: { display: 'flex' } },
        h('a', { href: '/1', id: 'n1' }, '新着商品'), h('a', { href: '/2', id: 'n2', pseudo: { '::after': '""' } }, 'ランキング'),
        h('a', { href: '/3', id: 'n3' }, h('svg', { css: { width: '16px', height: '16px' } }, h('path', {})), 'お問い合わせ')),
      h('details', { id: 'menu' }, h('summary', { id: 'sm' }, 'カテゴリ'),
        h('div', { id: 'panel', css: { display: 'none' } }, h('a', { href: '/c', id: 'c1' }, 'ソファ'), h('a', { href: '/d', id: 'c2' }, 'ベッド')))));
    dom.body.appendChild(h('main', {},
      h('div', { id: 'syn', tabindex: '0', role: 'button', css: { webkitLineClamp: '3' } }, '主人公が旅に出る物語です。', h('span', { id: 'more' }, 'もっと見る')),
      h('ul', { css: { display: 'grid' } },
        h('li', { id: 'card' }, h('img', { src: '/p.jpg' }), h('p', { id: 'cn' }, 'ウールのスニーカー'), h('p', { id: 'cp' }, '税込 価格です'))),
      h('p', { id: 'sr' }, h('span', { id: 'srs', css: { width: '1px', height: '1px', clip: 'rect(0px, 0px, 0px, 0px)', position: 'absolute' } }, 'ホームページへ移動'), '見える文字です'),
      h('div', { id: 'hero', css: { position: 'relative' } }, h('img', { src: '/h.jpg', css: { position: 'absolute' } }), h('p', { id: 'ht', css: { color: 'rgb(255, 255, 255)' } }, '期間限定のセールを開催中')),
    ));
  };
  const env = makeEnv({ gmStore: paired(), page });
  const before = pageSnap(env);
  const shapeBefore = shape(env.dom.body);
  await trigger(env, TRANSLATION({ webpage: { scope: 'all' } }));
  await answerAll(env, markEcho);
  const t = (id) => textsUnder(byId(env, id));
  assert.deepEqual([t('n1'), t('n2'), t('n3')], [['譯:新着商品'], ['譯:ランキング'], ['譯:お問い合わせ']], '導覽列：每個連結各自換字');
  assert.ok(byId(env, 'n3').querySelector('svg'), 'svg 圖示原封不動');
  assert.deepEqual(t('sm'), ['譯:カテゴリ'], 'SUMMARY 原地換字（marker 不受影響）');
  assert.deepEqual(t('syn'), ['譯:主人公が旅に出る物語です。', '譯:もっと見る'], '可聚焦簡介＋更多：各節點換字（不在框外撐開）');
  assert.deepEqual([t('cn'), t('cp')], [['譯:ウールのスニーカー'], ['譯:税込 価格です']], '商品卡：每個欄位分開');
  assert.deepEqual(t('srs'), ['ホームページへ移動'], '讀屏文字保持原樣');
  assert.deepEqual(t('sr').slice(1), ['譯:見える文字です']);
  assert.deepEqual(t('ht'), ['譯:期間限定のセールを開催中'], '圖片上的字：原地換字（字色沿用網站的）');
  assert.equal(byId(env, 'ht').style.props.color, undefined, '不寫字色');
  assert.equal(shape(env.dom.body), shapeBefore, '沒有插入或藏任何元素、沒有改 class／樣式');
  // 展開大選單：補翻
  byId(env, 'panel').css.display = 'block';
  byId(env, 'menu').setAttribute('open', '');
  await settle(env);
  env.ioFire();
  await settle(env);
  await answerAll(env, markEcho);
  assert.deepEqual([t('c1'), t('c2')], [['譯:ソファ'], ['譯:ベッド']], '展開後補翻');
  assert.equal(env.dom.document.querySelectorAll('[data-imt-tr]').length, 0);
  click(env);
  await settle(env);
  byId(env, 'menu').removeAttribute('open');
  byId(env, 'panel').css.display = 'none';
  assert.equal(pageSnap(env), before);
});

test('原地換字 修訂6：React 式元件把原文寫回（值相同）時補回譯文；表單送出按鈕 input 不動、button 照換；送出事件照常', async () => {
  const page = (h, dom) => {
    dom.html.setAttribute('lang', 'en');
    dom.body.appendChild(h('main', {},
      h('div', { id: 'cmp' }, h('h2', { id: 'h' }, 'Product details'), h('p', { id: 'desc' }, 'Soft wool runners for everyday wear')),
      h('form', { id: 'f' }, h('label', {}, 'Your email address'), h('input', { type: 'button', value: 'Check it' }), h('button', { type: 'submit', id: 'go' }, 'Subscribe now'))));
  };
  const env = makeEnv({ gmStore: paired(), page });
  let submits = 0;
  byId(env, 'f').addEventListener('submit', () => { submits++; });
  await trigger(env, TRANSLATION());
  await answerAll(env, markEcho);
  assert.deepEqual(textsUnder(byId(env, 'go')), ['譯:Subscribe now']);
  assert.equal(byId(env, 'f').querySelector('input').getAttribute('value'), 'Check it');
  byId(env, 'desc').childNodes[0].nodeValue = 'Soft wool runners for everyday wear';   // 元件重繪寫回原文
  await settle(env);
  assert.deepEqual(textsUnder(byId(env, 'desc')), ['譯:Soft wool runners for everyday wear']);
  byId(env, 'go').fire('click');
  byId(env, 'f').fire('submit');
  assert.equal(submits, 1);
});

test('原地換字：外層區塊收成一整段時，底下先前單獨成段的按鈕（含包在幾層行內元素裡的）丟掉、只翻一次；按鈕的字由外層這段換', async () => {
  const page = (h, dom) => {
    dom.html.setAttribute('lang', 'en');
    dom.body.appendChild(h('main', {}, h('div', { id: 'o' },
      h('p', { id: 'blk' }, 'Block paragraph inside'),
      h('span', {}, h('em', {}, h('button', { id: 'deep' }, 'Deep button label'))))));
  };
  const env = makeEnv({ gmStore: paired(), page });
  await trigger(env, TRANSLATION());
  await answerAll(env, markEcho);
  assert.deepEqual(textsUnder(byId(env, 'deep')), ['譯:Deep button label'], '前提：按鈕單獨成段');
  // 網站把區塊換成一段行內文字 → 外層 div 只剩行內內容、收成一整段（外層登記時要把包在 span > em 裡的按鈕段丟掉）
  const o = byId(env, 'o');
  o.insertBefore(env.dom.document.createTextNode('Now inline intro text '), byId(env, 'blk'));
  o.removeChild(byId(env, 'blk'));
  await settle(env);
  env.ioFire();
  await settle(env);
  const outer = sentItems(env).find((it) => /Now inline intro text/.test(it.text));
  assert.ok(outer && outer.marks === 2, '外層收成一整段、帶標記（兩個文字節點）');
  await answerAll(env, markEcho);
  assert.deepEqual(textsUnder(byId(env, 'deep')), ['譯:Deep button label'], '只翻一次、不重複「譯:譯:」');
  assert.equal(o.childNodes[0].nodeValue, '譯:Now inline intro text ');
  const sentDeep = sentItems(env).filter((it) => /Deep button label/.test(it.text));
  assert.ok(sentDeep.every((it) => !/譯:/.test(it.text)), '送的都是原文');
});

// ---------------------------------------------------------------------------
// 短字串的位置類別（kind）：麵包屑、按鈕、欄位名稱、標題的短字送出時帶 kind；內文與長段落不帶
// ---------------------------------------------------------------------------

const KIND_LONG = 'この商品は天然素材を使用しており、毎日の暮らしに寄り添う丈夫で長持ちする設計になっています。';
function kindPage(h, dom) {
  dom.html.setAttribute('lang', 'ja');
  dom.body.appendChild(h('main', {},
    h('ol', { class: 'c-breadcrumb KIND_CLASS_SECRET', 'aria-label': 'KIND_ARIA_SECRET' },
      h('li', { id: 'crumb' }, h('a', { href: '/KIND_HREF_SECRET' }, 'ホーム'))),
    h('h2', { id: 'hd' }, '商品説明'),
    h('p', { id: 'long' }, KIND_LONG),
    h('p', { id: 'short' }, 'ホーム'),
    h('dl', {}, h('dt', { id: 'qty' }, '数量'), h('dd', { id: 'qtyv' }, '１個から注文できます')),
    h('div', { id: 'longlabel' }, h('label', {}, `${KIND_LONG}（必須）`)),
    h('div', { id: 'buywrap' }, h('button', { id: 'buy', type: 'button' }, 'カートに入れる')),
    h('div', { id: 'twowrap' }, h('button', { id: 'two', type: 'button' }, h('span', {}, 'お気に入りに'), h('span', {}, '追加'))),
  ));
}
// 伺服器替身：帶 kind 的段落譯文前面是「類別:」，不帶的是「譯:」（看得出送出時有沒有帶、帶哪一種）
const kindEcho = (rec) => ({
  items: rec.body.items.map((it) => {
    const tag = it.kind ? `${it.kind}:` : '譯:';
    const o = { id: it.id, text: it.marks || it.units ? it.text.replace(/⟦(\d+)⟧([\s\S]*?)⟦\/\1⟧/g, (m, n, s) => MK(n, `${tag}${s}`)) : `${tag}${it.text}` };
    if (it.units) o.inline = true;   // 認得 units 的伺服器
    return o;
  }),
});

test('位置類別：麵包屑連結、按鈕、欄位名稱、標題的短字送出時帶 kind，內文與長段落不帶；只送類別字樣；譯文照常套用；對照表依 kind 分開', async () => {
  for (const displayMode of ['dual', 'translation']) {
    const env = makeEnv({ gmStore: paired(), page: kindPage });
    const before = pageSnap(env);
    await trigger(env, SETTINGS({ general: { displayMode } }));
    const items = sentItems(env);
    const plain = (it) => stripMarks(it.text);
    const kindsOf = (text) => items.filter((it) => plain(it) === text).map((it) => it.kind).sort((a, b) => String(a).localeCompare(String(b)));
    assert.deepEqual(kindsOf('ホーム'), ['nav', undefined], `${displayMode}：麵包屑的「ホーム」帶 nav、內文的「ホーム」不帶：${JSON.stringify(items)}`);
    assert.deepEqual(kindsOf('カートに入れる'), ['button']);
    assert.deepEqual(kindsOf('数量'), ['label']);
    assert.deepEqual(kindsOf('商品説明'), ['heading']);
    assert.deepEqual(kindsOf('１個から注文できます'), [undefined], '內文的短字不帶');
    const two = items.find((it) => plain(it) === 'お気に入りに追加');
    assert.equal(two.kind, 'button', '多個文字節點的按鈕');
    // 外殼裡的兩個 <span>（<div><button><span>…</span><span>…</span></button></div>）：往按鈕裡走一層 → 行內重排（units）
    assert.equal(two.units, displayMode === 'translation' ? 2 : undefined, '僅譯文：帶標記的段落也帶 kind（長度量不含標記的文字）');
    assert.equal(two.marks, undefined);
    for (const text of [KIND_LONG, `${KIND_LONG}（必須）`]) {
      const it = items.find((x) => plain(x) === text);
      assert.ok(it, `長段落照送：${text.slice(0, 8)}`);
      assert.equal(Object.prototype.hasOwnProperty.call(it, 'kind'), false, '長段落（就算在 label 裡）沒有 kind 這個鍵');
    }
    // 送出去的只有 id／text／marks／keep／kind／frag；kind 只會是四個字樣；class、aria-label、href 的內容不出現在任何請求裡
    for (const it of items) {
      for (const k of Object.keys(it)) assert.ok(['id', 'text', 'marks', 'keep', 'kind', 'frag', 'units'].includes(k), `多送了欄位：${k}`);
      keepShape(it);
      fragShape(it);
      if ('kind' in it) assert.ok(['nav', 'button', 'label', 'heading'].includes(it.kind), String(it.kind));
    }
    for (const r of [...env.syncs(), ...env.ticketReqs]) {
      assert.deepEqual(Object.keys(r.body).sort(), ['items', 'targetLang']);
      const raw = JSON.stringify(r.body);
      for (const s of ['KIND_CLASS_SECRET', 'KIND_ARIA_SECRET', 'KIND_HREF_SECRET', 'breadcrumb', 'example.com']) assert.ok(!raw.includes(s), `不該送出：${s}`);
    }

    // 譯文照常套用（替身依 kind 給不同的譯文）
    await answerAll(env, kindEcho);
    const shown = () => (displayMode === 'translation'
      ? {
        crumb: textsUnder(byId(env, 'crumb')).join(''), short: textsUnder(byId(env, 'short')).join(''), buy: textsUnder(byId(env, 'buy')).join(''),
        two: textsUnder(byId(env, 'two')).join('|'), qty: textsUnder(byId(env, 'qty')).join(''), long: textsUnder(byId(env, 'long')).join(''),
      }
      : {
        crumb: trOf(byId(env, 'crumb')).textContent, short: nextTr(byId(env, 'short')).textContent, buy: nextTr(byId(env, 'buywrap')).textContent,
        two: nextTr(byId(env, 'twowrap')).textContent, qty: trOf(byId(env, 'qty')).textContent, long: nextTr(byId(env, 'long')).textContent,
      });
    const want = {
      crumb: 'nav:ホーム', short: '譯:ホーム', buy: 'button:カートに入れる',
      two: displayMode === 'translation' ? 'button:お気に入りに|button:追加' : 'button:お気に入りに追加', qty: 'label:数量', long: `譯:${KIND_LONG}`,
    };
    assert.deepEqual(shown(), want, `${displayMode}：譯文寫回頁面`);

    // 還原再點：從對照表立即重現、不發請求；同樣是「ホーム」，麵包屑和內文各用各的譯文（對照表的鍵含 kind）
    click(env);
    await settle(env);
    assert.equal(pageSnap(env), before, `${displayMode}：還原後和觸發前完全相同`);
    const reqs = env.requests.length;
    click(env);
    await settle(env);
    assert.equal(env.requests.length, reqs, '再點不發請求');
    assert.deepEqual(shown(), want, `${displayMode}：對照表重現的譯文和第一次相同`);
    noLeak(env, 'ホーム', 'KIND_CLASS_SECRET', 'KIND_ARIA_SECRET', 'KIND_HREF_SECRET');
  }
});

// ---------------------------------------------------------------------------
// 0.15.2：主文件以外的文字——下拉選單選項、輸入框提示字、open shadow DOM（plans/imt-lite-web-embedded.md 第 1–3 項）
// ---------------------------------------------------------------------------

// 連 shadow root（open、closed 都看）一起的快照：snap 不進 shadow root
function deepSnap(node) {
  if (node.nodeType === 3) return JSON.stringify(node.nodeValue);
  const attrs = Object.keys(node.attrs).sort().map((k) => `${k}=${node.attrs[k]}`).join(',');
  const style = Object.keys(node.style.props).sort().map((k) => `${k}:${node.style.props[k]}`).join(';');
  const sh = node._shadow ? `#shadow[${node._shadow.childNodes.map(deepSnap).join('')}]` : '';
  return `<${node.tagName} ${attrs} .${node.className} {${style}}>${sh}${node.childNodes.map(deepSnap).join('')}</${node.tagName}>`;
}
const deepPage = (env) => deepSnap(env.dom.head) + deepSnap(env.dom.body);
const sentTextsOf = (env) => sentItems(env).map((it) => it.text);
// 網頁翻譯的變動觀察器（有在看 body 的那一個）
const webMo = (env) => env.mos.find((m) => m.targets.some((t) => t.target === env.dom.body)) || null;
// keep（不可留空的格號）：只有帶 marks 的才有、而且一定有；內容只會是 1..marks、由小到大、不重複的整數
function keepShape(it) {
  const has = Object.prototype.hasOwnProperty.call(it, 'keep');
  assert.equal(has, !!it.marks, 'keep 只跟著 marks');
  if (has) assert.ok(Array.isArray(it.keep) && it.keep.every((k, j) => Number.isInteger(k) && k >= 1 && k <= it.marks && (j === 0 || k > it.keep[j - 1])), JSON.stringify(it.keep));
}
// frag（逐節點退路裡可以留空的片段）：只有不帶 marks 的 item 能帶、值只能是 true（伺服器：其他值、和 marks 併用都是 400）
function fragShape(it) {
  if (!Object.prototype.hasOwnProperty.call(it, 'frag')) return;
  assert.equal(it.frag, true, 'frag 的值只能是 true');
  assert.ok(!Object.prototype.hasOwnProperty.call(it, 'marks') && !Object.prototype.hasOwnProperty.call(it, 'keep'), 'frag 只能出現在沒有 marks 的 item');
}
// 送出的每一筆只有 id／text／marks／keep／kind／frag；請求本體只有 items 與 targetLang；secrets 不出現在任何請求裡
function onlyTextSent(env, ...secrets) {
  for (const it of sentItems(env)) {
    for (const k of Object.keys(it)) assert.ok(['id', 'text', 'marks', 'keep', 'kind', 'frag'].includes(k), `多送了欄位：${k}`);
    keepShape(it);
    fragShape(it);
    if ('kind' in it) assert.ok(['nav', 'button', 'label', 'heading'].includes(it.kind), String(it.kind));
  }
  for (const r of [...env.syncs(), ...env.ticketReqs]) {
    assert.deepEqual(Object.keys(r.body).sort(), ['items', 'targetLang']);
    const raw = JSON.stringify(r.body);
    for (const s of secrets) assert.ok(!raw.includes(s), `不該送出：${s}`);
  }
}
// 翻完後多等幾輪：腳本自己的寫入（換字、改屬性、插樣式）不會再觸發翻譯或重掃
async function quiet(env, label) {
  const n = env.syncs().length;
  const m = env.by('web-mutation').length;
  for (let i = 0; i < 4; i++) await settle(env);
  assert.equal(env.syncs().length, n, `${label}：自己的寫入不會再觸發翻譯`);
  assert.equal(env.by('web-mutation').length, m, `${label}：沒有新的 web-mutation（不重掃）`);
}

function selectPage(h, dom) {
  dom.html.setAttribute('lang', 'en');
  dom.body.appendChild(h('main', {},
    h('p', { id: 'intro' }, 'Choose how to split the donation.'),
    h('form', { id: 'f' },
      h('label', { id: 'lab' }, 'Split the donation between ',
        h('select', { id: 'sel', name: 'split_field_name' },
          h('option', { id: 'o0', value: '', hidden: '', disabled: '' }, 'Please choose one option'),   // 選中時照樣顯示在收合的選單上
          h('option', { id: 'o1' }, 'nonprofits to split donations'),
          h('option', { id: 'o2', selected: '' }, '  Two nonprofits\n  chosen by you  '),
          h('option', { id: 'o3', value: 'three_value' }, 'Three nonprofits'),
          h('optgroup', { id: 'og', label: 'More choices here' }, h('option', { id: 'o4' }, 'Let the shop decide for me')),
          h('option', { id: 'o5' }, '42'),
          h('option', { id: 'o6' }, '已經是中文的選項'))))));
}
const OPT_IDS = ['o0', 'o1', 'o2', 'o3', 'o4', 'o5', 'o6'];
const optValues = (env) => OPT_IDS.map((id) => byId(env, id).value);

test('0.15.2 選項：僅譯文模式每個 <option> 一段、原地換字、短的帶 kind=label；<select> 自己不成段、<optgroup label> 不動；沒有 value 的選項換字前釘住 value、還原時拿掉——翻譯前／後／還原後 select.value 與各選項的送出值相同', async () => {
  const env = makeEnv({ gmStore: paired(), page: selectPage });
  const before = pageSnap(env);
  const sel = byId(env, 'sel');
  const v0 = sel.value;
  const vals0 = optValues(env);
  assert.equal(v0, 'Two nonprofits chosen by you', '前提：選中的是沒有 value 屬性的選項，送出值＝它的文字');
  await trigger(env, TRANSLATION());
  await answerAll(env, markEcho);
  const texts = sentTextsOf(env);
  for (const t of ['Choose how to split the donation.', 'Split the donation between', 'nonprofits to split donations', 'Two nonprofits chosen by you',
    'Three nonprofits', 'Let the shop decide for me', 'Please choose one option']) assert.ok(texts.includes(t), `要送：${t}（實際：${JSON.stringify(texts)}）`);
  assert.equal(texts.length, 7, `每個選項各一筆、沒有把整個選單黏成一段：${JSON.stringify(texts)}`);
  for (const t of ['nonprofits to split donations', 'Two nonprofits chosen by you', 'Three nonprofits', 'Let the shop decide for me']) {
    assert.equal(itemOf(env, (it) => it.text === t).kind, 'label', `選項的短字帶 kind=label：${t}`);
  }
  onlyTextSent(env, 'More choices here', 'three_value', 'split_field_name', '已經是中文');
  assert.deepEqual(env.by('web-scan')[0].opt, 7, '診斷只記數量');

  // 原地換字（同一個文字節點）、不插元素；屬性只多了釘上去的 value
  assert.equal(byId(env, 'o1').childNodes[0].nodeValue, '譯:nonprofits to split donations');
  assert.equal(byId(env, 'o0').childNodes[0].nodeValue, '譯:Please choose one option', '標了 hidden 的預設選項照翻');
  assert.equal(byId(env, 'o0').getAttribute('value'), '', '原本就有 value（空字串）的不動');
  assert.equal(byId(env, 'o2').childNodes[0].nodeValue, '  譯:Two nonprofits chosen by you  ', '頭尾空白照原文');
  assert.equal(byId(env, 'o3').childNodes[0].nodeValue, '譯:Three nonprofits');
  assert.equal(byId(env, 'o4').childNodes[0].nodeValue, '譯:Let the shop decide for me', '<optgroup> 裡的選項照翻');
  assert.equal(byId(env, 'o5').childNodes[0].nodeValue, '42');
  assert.equal(byId(env, 'o6').childNodes[0].nodeValue, '已經是中文的選項');
  assert.equal(byId(env, 'og').getAttribute('label'), 'More choices here', '<optgroup label> 不動');
  assert.equal(byId(env, 'lab').childNodes[0].nodeValue, '譯:Split the donation between ', '選單旁的說明文字自成一段照翻');
  assert.equal(allTr(env).length, 0);
  assert.equal(sel.childNodes.length, 7, '選單的子節點沒有增減');
  assert.equal(byId(env, 'o1').getAttribute('value'), 'nonprofits to split donations', '沒有 value 的選項：釘成原文');
  assert.equal(byId(env, 'o2').getAttribute('value'), 'Two nonprofits chosen by you', '釘的是送出值（去頭尾、壓空白後的原文）');
  assert.equal(byId(env, 'o3').getAttribute('value'), 'three_value', '原本就有 value 的不動');
  assert.equal(byId(env, 'o5').getAttribute('value'), null, '沒換字的選項不釘');
  assert.equal(byId(env, 'o6').getAttribute('value'), null);
  assert.equal(sel.value, v0, '翻譯後 select.value 不變');
  assert.deepEqual(optValues(env), vals0, '翻譯後每個選項的送出值不變');
  await quiet(env, '選項');

  // 網站自己把選項的字換掉：照新的字重翻，釘的值跟著換成新的原文
  byId(env, 'o1').childNodes[0].nodeValue = 'charities to share the gift';
  await settle(env);
  const re = env.live();
  assert.deepEqual(re.flatMap(itemsOf), ['charities to share the gift']);
  assert.equal(byId(env, 'o1').value, 'charities to share the gift', '重翻回來之前：送出值已是網站的新字');
  reply(re[0], 200, markEcho(re[0]));
  await settle(env);
  assert.equal(byId(env, 'o1').childNodes[0].nodeValue, '譯:charities to share the gift');
  assert.equal(byId(env, 'o1').value, 'charities to share the gift');
  byId(env, 'o1').childNodes[0].nodeValue = 'nonprofits to split donations';   // 網站改回去（對照表有，不送）
  await settle(env);
  assert.equal(byId(env, 'o1').childNodes[0].nodeValue, '譯:nonprofits to split donations');

  click(env);   // 還原
  await settle(env);
  assert.equal(pageSnap(env), before, '還原後和觸發前完全相同（釘上去的 value 也拿掉）');
  assert.equal(sel.value, v0, '還原後 select.value 不變');
  assert.deepEqual(optValues(env), vals0);
  noLeak(env, 'nonprofits', 'Three nonprofits', 'charities');
});

test('0.15.2 選項：選項自己沒有版面框 → 可視範圍看的是 <select>，它進入範圍時整個選單的選項才送；雙語模式不翻選項（選單原樣）', async () => {
  const env = makeEnv({ gmStore: paired(), page: selectPage });
  await trigger(env, TRANSLATION({ webpage: { immediateChars: 0 } }));
  assert.deepEqual(sentTextsOf(env), ['Split the donation between'], '還沒進入範圍：選項不送（選單旁的行內片段沒有可視範圍觀察，照舊直接送）');
  const sel = byId(env, 'sel');
  assert.ok(env.ios[0].els.has(sel), '觀察 <select>');
  assert.ok(![...env.ios[0].els].some((el) => el.tagName === 'OPTION'), '不觀察 <option>');
  env.ioFire((el) => el === sel);
  await settle(env);
  assert.deepEqual(sentTextsOf(env).slice(1).sort(), ['Let the shop decide for me', 'Please choose one option', 'Three nonprofits', 'Two nonprofits chosen by you', 'nonprofits to split donations']);
  await answerAll(env, markEcho);
  assert.equal(byId(env, 'o4').childNodes[0].nodeValue, '譯:Let the shop decide for me');
  assert.equal(byId(env, 'intro').childNodes[0].nodeValue, 'Choose how to split the donation.', '還沒進入範圍的段落照舊不送');

  const dual = makeEnv({ gmStore: paired(), page: selectPage });
  const before = snap(byId(dual, 'sel'));
  await trigger(dual);
  await answerAll(dual);
  assert.deepEqual(sentTextsOf(dual).sort(), ['Choose how to split the donation.', 'Split the donation between'], '雙語：選項不送');
  assert.equal(snap(byId(dual, 'sel')), before, '雙語：選單裡什麼都沒動（不插譯文元素、不釘 value）');
  assert.equal(dual.by('web-scan')[0].opt, 0);
});

function fieldPage(h, dom) {
  dom.html.setAttribute('lang', 'en');
  dom.body.appendChild(h('main', {},
    h('p', { id: 'intro' }, 'Sign up for our newsletter today.'),
    h('form', { id: 'f' },
      h('select', { id: 'sel' }, h('option', { id: 'o1' }, 'Monthly product updates'), h('option', { id: 'o2', value: 'w' }, 'Weekly digest email')),
      h('input', { id: 'email', type: 'email', name: 'contact[email]', class: 'FIELD_CLASS_SECRET', placeholder: 'Enter your email address', value: 'me@example.com' }),
      h('textarea', { id: 'msg', name: 'note_field', placeholder: 'Tell us what you would like to read about in future issues' }, 'DRAFT_TEXT'),
      h('input', { id: 'pw', type: 'password', placeholder: 'Choose something memorable' }),
      h('input', { id: 'hid', type: 'hidden', placeholder: 'Hidden field hint text' }),
      h('input', { id: 'otp', type: 'text', name: 'otp_code', placeholder: 'Six digits from the app' }),
      h('input', { id: 'card', type: 'text', autocomplete: 'cc-number', placeholder: 'Number on the front side' }),
      h('input', { id: 'nt', type: 'text', translate: 'no', placeholder: 'Brand name stays as is' }),
      h('input', { id: 'gone', type: 'text', css: { display: 'none' }, placeholder: 'Invisible field hint text' }),
      h('input', { id: 'zh', type: 'text', placeholder: '請輸入電子郵件地址' }),
      h('input', { id: 'chk', type: 'checkbox', placeholder: 'Checkbox hint never shown' }),
      h('input', { id: 'bare', type: 'text' }),
      h('p', { id: 'gop' }, h('button', { id: 'go', type: 'submit' }, 'Subscribe now')))));
}
const PH_EMAIL = 'Enter your email address';
const PH_MSG = 'Tell us what you would like to read about in future issues';
const ph = (env, id) => byId(env, id).getAttribute('placeholder');

test('0.15.2 提示字：僅譯文模式 <input>／<textarea> 的 placeholder 各當一段送翻（一律 kind=label）、回來改屬性；value 與輸入中的文字不碰；密碼、隱藏、名稱敏感、信用卡、標了不翻譯、藏著、已是目標語言的不送；自己的寫入不造成重掃；還原後完全相同', async () => {
  const env = makeEnv({ gmStore: paired(), page: fieldPage });
  const before = pageSnap(env);
  await trigger(env, TRANSLATION());
  await answerAll(env, markEcho);
  const texts = sentTextsOf(env);
  assert.deepEqual(texts.slice().sort(), [PH_EMAIL, 'Monthly product updates', 'Sign up for our newsletter today.', 'Subscribe now', PH_MSG, 'Weekly digest email'].sort());
  assert.equal(itemOf(env, (it) => it.text === PH_EMAIL).kind, 'label');
  assert.equal(itemOf(env, (it) => it.text === PH_MSG).kind, 'label', '超過 30 字的提示字也帶 kind=label');
  assert.equal(itemOf(env, (it) => it.text === PH_MSG).marks, undefined);
  onlyTextSent(env, 'me@example.com', 'DRAFT_TEXT', 'contact[email]', 'note_field', 'otp_code', 'cc-number', 'FIELD_CLASS_SECRET',
    'memorable', 'Hidden field', 'Six digits', 'Number on the front', 'Brand name', 'Invisible field', '請輸入', 'Checkbox hint');
  assert.equal(env.by('web-scan')[0].ph, 3, '診斷只記數量（收進來的提示字段落：兩個要翻的＋一個已是目標語言被略過的）');

  assert.equal(ph(env, 'email'), `譯:${PH_EMAIL}`);
  assert.equal(ph(env, 'msg'), `譯:${PH_MSG}`);
  assert.equal(byId(env, 'email').getAttribute('value'), 'me@example.com', 'value 不碰');
  assert.equal(byId(env, 'msg').textContent, 'DRAFT_TEXT', 'textarea 裡的文字不碰');
  assert.deepEqual(['pw', 'hid', 'otp', 'card', 'nt', 'gone', 'zh', 'chk'].map((id) => ph(env, id)),
    ['Choose something memorable', 'Hidden field hint text', 'Six digits from the app', 'Number on the front side', 'Brand name stays as is',
      'Invisible field hint text', '請輸入電子郵件地址', 'Checkbox hint never shown'], '不該碰的欄位原樣');
  assert.equal(ph(env, 'bare'), null);
  assert.equal(allTr(env).length, 0);
  await quiet(env, '提示字');

  click(env);
  await settle(env);
  assert.equal(pageSnap(env), before, '還原後和觸發前完全相同');
  const reqs = env.requests.length;
  click(env);   // 再點：對照表立即重現
  await settle(env);
  assert.equal(env.requests.length, reqs, '再點不發請求');
  assert.equal(ph(env, 'email'), `譯:${PH_EMAIL}`);
  noLeak(env, 'Enter your email', 'Tell us what', 'me@example.com');
});

test('0.15.2 提示字：網站自己改 placeholder——寫成我們的譯文 → 不理；寫成新的字 → 當新原文重送；寫回原文 → 重新寫入譯文，同一欄位短時間內第 3 次就放棄、留網站的值並記一筆；還原時只放回目前值仍是我們寫的', async () => {
  const env = makeEnv({ gmStore: paired(), page: fieldPage });
  await trigger(env, TRANSLATION());
  await answerAll(env, markEcho);
  const email = byId(env, 'email');
  const msg = byId(env, 'msg');
  const sent = env.syncs().length;
  // 1) 同一個值再寫一次
  email.setAttribute('placeholder', `譯:${PH_EMAIL}`);
  await settle(env);
  assert.equal(env.syncs().length, sent);
  // 2) 新的字：重送、套用
  email.setAttribute('placeholder', 'Your work email please');
  await settle(env);
  const re = env.live();
  assert.deepEqual(re.flatMap((r) => r.body.items.map((it) => [it.text, it.kind])), [['Your work email please', 'label']]);
  reply(re[0], 200, markEcho(re[0]));
  await settle(env);
  assert.equal(ph(env, 'email'), '譯:Your work email please');
  // 3) 框架一再寫回原文：前兩次補回譯文，第三次放棄
  const n = env.syncs().length;
  msg.setAttribute('placeholder', PH_MSG);
  await settle(env);
  assert.equal(ph(env, 'msg'), `譯:${PH_MSG}`, '第一次寫回：重新寫入');
  msg.setAttribute('placeholder', PH_MSG);
  await settle(env);
  assert.equal(ph(env, 'msg'), `譯:${PH_MSG}`, '第二次寫回：重新寫入');
  msg.setAttribute('placeholder', PH_MSG);
  await settle(env);
  assert.equal(ph(env, 'msg'), PH_MSG, '第三次：放棄、留網站的原文');
  assert.deepEqual(env.by('web-fight'), [{ nodes: 0 }], '記一筆（只有數量）');
  msg.setAttribute('placeholder', 'Another hint from the site');
  await settle(env);
  assert.equal(ph(env, 'msg'), 'Another hint from the site', '放棄後不再碰這個欄位');
  assert.equal(env.syncs().length, n, '拉鋸與放棄之後都沒有翻譯請求');
  // 4) 打字機式輪播的提示字（一直換新的字）：同樣第 3 次放棄，不會每換一次送一次
  const bare = byId(env, 'bare');
  bare.setAttribute('placeholder', 'Search for running shoes');
  await settle(env);
  bare.setAttribute('placeholder', 'Search for rain jackets');
  await settle(env);
  bare.setAttribute('placeholder', 'Search for wool socks');
  await settle(env);
  bare.setAttribute('placeholder', 'Search for trail maps');
  await settle(env);
  bare.setAttribute('placeholder', 'Search for water bottles');
  await settle(env);
  const typed = env.syncs().slice(n).flatMap(itemsOf);
  assert.ok(typed.length >= 1 && typed.length <= 3, `輪播的提示字最多送到放棄為止：${JSON.stringify(typed)}`);
  assert.equal(ph(env, 'bare'), 'Search for water bottles', '放棄後留網站的值');
  for (const r of env.live()) reply(r, 200, markEcho(r));
  await settle(env);
  assert.equal(ph(env, 'bare'), 'Search for water bottles', '晚到的譯文不寫');
  // 還原：網站改寫過的保留網站的值
  email.setAttribute('placeholder', 'SITE OWN HINT');
  click(env);
  await settle(env);
  assert.equal(ph(env, 'email'), 'SITE OWN HINT');
  assert.equal(ph(env, 'msg'), 'Another hint from the site');
  assert.equal(byId(env, 'o1').childNodes[0].nodeValue, 'Monthly product updates');
  assert.deepEqual(env.by('web-error'), []);
});

test('0.15.2 提示字：之後才出現的也補翻——新欄位插進已翻的段落裡、既有欄位之後才加上 placeholder、藏著的欄位變看得到', async () => {
  const env = makeEnv({ gmStore: paired(), page: fieldPage });
  await trigger(env, TRANSLATION());
  await answerAll(env, markEcho);
  const step = async () => { await settle(env); env.ioFire(); await settle(env); await answerAll(env, markEcho); };
  const q = env.h('input', { id: 'q', type: 'search', placeholder: 'Search the whole site' });
  byId(env, 'intro').appendChild(q);
  await step();
  assert.equal(ph(env, 'q'), '譯:Search the whole site', '插進已翻段落裡的新欄位');
  assert.equal(byId(env, 'intro').childNodes[0].nodeValue, '譯:Sign up for our newsletter today.', '段落本身不受影響');
  byId(env, 'bare').setAttribute('placeholder', 'Type a city name');
  await step();
  assert.equal(ph(env, 'bare'), '譯:Type a city name', '之後才加上的 placeholder');
  const gone = byId(env, 'gone');
  gone.css.display = 'inline-block';
  gone.setAttribute('class', 'shown');
  await step();
  assert.equal(ph(env, 'gone'), '譯:Invisible field hint text', '藏著的欄位變看得到');
  assert.equal(sentTextsOf(env).filter((t) => t === 'Sign up for our newsletter today.').length, 1, '既有段落不重送');
  await quiet(env, '補翻之後');
  assert.deepEqual(env.by('web-error'), []);
});

test('0.15.2 選項與提示字只在僅譯文模式：雙語不送、不動；就地切到僅譯文 → 補翻；切回雙語 → 選項的字、釘的 value、placeholder 都放回原樣；還原零殘留', async () => {
  const env = makeEnv({ gmStore: paired(), page: fieldPage });
  const before = pageSnap(env);
  const formBefore = snap(byId(env, 'f'));
  await trigger(env);
  await answerAll(env);
  assert.deepEqual(sentTextsOf(env).sort(), ['Sign up for our newsletter today.', 'Subscribe now'], '雙語：選項與提示字都不送');
  assert.equal(ph(env, 'email'), PH_EMAIL);
  assert.equal(snap(byId(env, 'sel')), '<SELECT id=sel . {}><OPTION id=o1 . {}>"Monthly product updates"</OPTION><OPTION id=o2,value=w . {}>"Weekly digest email"</OPTION></SELECT>');
  assert.deepEqual([env.by('web-scan')[0].opt, env.by('web-scan')[0].ph], [0, 0]);

  await switchMode(env, 'translation');
  env.ioFire();
  await settle(env);
  await answerAll(env, markEcho);
  assert.equal(byId(env, 'o1').childNodes[0].nodeValue, '譯:Monthly product updates', '切到僅譯文：選項補翻');
  assert.equal(byId(env, 'o1').getAttribute('value'), 'Monthly product updates');
  assert.equal(ph(env, 'email'), `譯:${PH_EMAIL}`, '切到僅譯文：提示字補翻');
  assert.equal(byId(env, 'intro').childNodes[0].nodeValue, '譯:Sign up for our newsletter today.');
  assert.equal(allTr(env).length, 0);

  await switchMode(env, 'dual');
  assert.equal(byId(env, 'o1').childNodes[0].nodeValue, 'Monthly product updates', '切回雙語：選項放回原文');
  assert.equal(byId(env, 'o1').getAttribute('value'), null, '釘的 value 拿掉');
  assert.equal(ph(env, 'email'), PH_EMAIL, '提示字放回原文');
  assert.equal(ph(env, 'msg'), PH_MSG);
  assert.equal(byId(env, 'sel').childNodes.length, 2, '選單裡不插譯文元素');
  assert.ok(nextTr(byId(env, 'intro')), '一般段落照雙語顯示');
  byId(env, 'email').setAttribute('placeholder', 'Changed while in dual mode');
  await settle(env);
  assert.equal(ph(env, 'email'), 'Changed while in dual mode', '雙語模式下網站改 placeholder：不理');
  byId(env, 'email').setAttribute('placeholder', PH_EMAIL);
  await settle(env);

  click(env);
  await settle(env);
  assert.equal(pageSnap(env), before, '還原後和觸發前完全相同');
  assert.equal(snap(byId(env, 'f')), formBefore);
  assert.deepEqual(env.by('web-error'), []);
});

// open shadow DOM 的測試頁：refs 收 shadow root 裡的節點（getElementById 找不到）
function shadowPage(h, dom) {
  dom.html.setAttribute('lang', 'en');
  const refs = {};
  dom.refs = refs;
  // 1) GAAHLERI 的 <shop-follow-button>：open shadow root 裡一顆帶圖示的按鈕
  const follow = h('shop-follow-button', { id: 'follow' });
  refs.fr = follow.attachShadow({ mode: 'open' });
  refs.fstyle = refs.fr.appendChild(h('style', {}, '.btn{color:red} /* SITE_STYLE_TEXT */'));
  refs.fbtn = refs.fr.appendChild(h('button', { class: 'btn' }, h('svg', {}, h('path', {})), h('span', {}, 'Follow on Shop')));
  // 2) 區塊段落＋行內片段（文字直接放在 shadow root 底下）＋連結
  const card = h('info-card', { id: 'card', css: { display: 'block' } });
  refs.cr = card.attachShadow({ mode: 'open' });
  refs.cp = refs.cr.appendChild(h('p', {}, 'Shipping is free over fifty dollars.'));
  refs.ctext = refs.cr.appendChild(new dom.Text('Questions about an order? '));
  refs.ca = refs.cr.appendChild(h('a', { href: '/help' }, 'Contact support'));
  // 3) slot：字在宿主自己的子節點、經 slot 畫出來；沒放進 slot 的（slot="nope"）畫不出來
  const badge = h('x-badge', { id: 'badge' }, 'Limited edition release', h('b', { slot: 'nope' }, 'UNSLOTTED_TEXT here'));
  refs.br = badge.attachShadow({ mode: 'open' });
  refs.br.appendChild(h('span', {}, h('slot', {})));
  // 4) flex 容器裡的兩個宿主：各自成段（譯文要放進各自的 shadow root）
  const row = h('div', { id: 'row', css: { display: 'flex' } });
  refs.tags = [];
  for (const [id, text] of [['t1', 'Sale ends on Sunday night'], ['t2', 'New colors arrive in March']]) {
    const host = h('price-tag', { id });
    const r = host.attachShadow({ mode: 'open' });
    refs.tags.push({ host, root: r, span: r.appendChild(h('span', {}, text)) });
    row.appendChild(host);
  }
  // 5) closed shadow root：讀不到，不處理
  const chat = h('chat-widget', { id: 'chat' });
  refs.closed = chat.attachShadow({ mode: 'closed' });
  refs.closed.appendChild(h('p', {}, 'CLOSED_ROOT_TEXT stays as is'));
  // 6) 掃描時還沒升級的自訂元素
  const late = h('late-panel', { id: 'late', css: { display: 'block' } });
  dom.body.appendChild(h('main', {},
    h('h1', { id: 'title' }, 'Product page title here'),
    follow, card, h('p', { id: 'bp' }, badge), row, chat, late));
}
const R = (env) => env.dom.refs;

test('0.15.2 open shadow DOM（僅譯文）：shadow root 裡的按鈕、區塊段落、行內片段、連結、slot 進來的字都原地換字；closed 的不碰；每個走到的 root 掛同一組變動觀察、root 裡之後的新增與改字照樣處理；還原後連 shadow root 都和觸發前相同', async () => {
  const env = makeEnv({ gmStore: paired(), page: shadowPage });
  const before = deepPage(env);
  const r = R(env);
  await trigger(env, TRANSLATION());
  await answerAll(env, markEcho);
  const texts = sentTextsOf(env);
  assert.deepEqual(texts.slice().sort(), ['Product page title here', 'Follow on Shop', 'Shipping is free over fifty dollars.', 'Questions about an order?',
    'Contact support', 'Limited edition release', 'Sale ends on Sunday night', 'New colors arrive in March'].sort());
  onlyTextSent(env, 'CLOSED_ROOT_TEXT', 'UNSLOTTED_TEXT', 'SITE_STYLE_TEXT', '/help', 'shop-follow-button');
  assert.equal(itemOf(env, (it) => it.text === 'Follow on Shop').kind, 'button', 'shadow root 裡的按鈕照樣帶位置類別');
  assert.deepEqual(textsUnder(r.fbtn), ['譯:Follow on Shop'], 'shop-follow-button 的按鈕');
  assert.equal(r.fbtn.childNodes[0].tagName, 'SVG', '圖示原位不動');
  assert.deepEqual(textsUnder(r.cp), ['譯:Shipping is free over fifty dollars.'], '區塊段落');
  assert.equal(r.ctext.nodeValue, '譯:Questions about an order? ', '行內片段（同一個文字節點）');
  assert.deepEqual(textsUnder(r.ca), ['譯:Contact support'], '連結');
  assert.equal(byId(env, 'badge').childNodes[0].nodeValue, '譯:Limited edition release', 'slot 進來的字');
  assert.deepEqual(textsUnder(byId(env, 'badge').childNodes[1]), ['UNSLOTTED_TEXT here'], '沒放進 slot 的不碰');
  assert.deepEqual(r.tags.map((t) => textsUnder(t.span)), [['譯:Sale ends on Sunday night'], ['譯:New colors arrive in March']]);
  assert.deepEqual(textsUnder(r.closed), ['CLOSED_ROOT_TEXT stays as is'], 'closed shadow root 不碰');
  assert.equal(r.fstyle.textContent, '.btn{color:red} /* SITE_STYLE_TEXT */');
  for (const root of [r.fr, r.cr, r.br, r.tags[0].root, r.tags[1].root]) {
    assert.equal(root.querySelectorAll('[data-imt-tr]').length, 0);
    assert.equal(root.children.filter((c) => c.id === 'yakuru-web-style').length, 0, '僅譯文不放樣式');
  }

  // 變動觀察：五個 open root 各掛一次、設定和 body 相同；closed 的沒有
  const mo = webMo(env);
  const bodyOpts = mo.targets.find((t) => t.target === env.dom.body).opts;
  assert.ok(bodyOpts.attributeFilter.includes('placeholder') && bodyOpts.attributeFilter.includes('class'));
  for (const root of [r.fr, r.cr, r.br, r.tags[0].root, r.tags[1].root]) {
    const hits = mo.targets.filter((t) => t.target === root);
    assert.equal(hits.length, 1, '每個 root 只掛一次');
    assert.deepEqual(hits[0].opts, bodyOpts, '設定同主文件');
  }
  assert.ok(!mo.targets.some((t) => t.target === r.closed));
  assert.equal(env.by('web-scan')[0].shadow, 5, '診斷只記數量');
  await quiet(env, 'shadow root 裡換字');

  // root 裡之後新增的段落、網站改掉換過字的節點
  const added = env.h('p', {}, 'Newly added shadow paragraph');
  r.cr.appendChild(added);
  r.cp.childNodes[0].nodeValue = 'Shipping now takes two days.';
  await settle(env);
  env.ioFire();
  await settle(env);
  assert.deepEqual(env.live().flatMap(itemsOf).sort(), ['Newly added shadow paragraph', 'Shipping now takes two days.']);
  await answerAll(env, markEcho);
  assert.deepEqual(textsUnder(added), ['譯:Newly added shadow paragraph']);
  assert.deepEqual(textsUnder(r.cp), ['譯:Shipping now takes two days.']);
  // 網站把原文寫回（框架重繪）：補回譯文、不送
  const n = env.syncs().length;
  r.ctext.nodeValue = 'Questions about an order? ';
  await settle(env);
  assert.equal(r.ctext.nodeValue, '譯:Questions about an order? ');
  assert.equal(env.syncs().length, n);

  added.remove();
  r.cp.childNodes[0].nodeValue = 'Shipping is free over fifty dollars.';
  await settle(env);
  click(env);   // 還原
  await settle(env);
  assert.equal(deepPage(env), before, '還原後連 shadow root 裡都和觸發前完全相同');
  assert.equal(env.mos.every((m) => m.targets.length === 0), true, '觀察器（含 shadow root 的）都停了');
  noLeak(env, 'Follow on Shop', 'Shipping is free', 'Limited edition');
  assert.deepEqual(env.by('web-error'), []);
});

test('0.15.2 open shadow DOM（雙語，修訂 4）：第一次在某個 shadow root 插譯文元素時放一份 WEB_PAGE_CSS 的 <style>（每個 root 一份、掃描略過）；區塊段落的譯文接在後面、行內片段與連結的譯文在原位；還原時樣式與譯文都拿掉', async () => {
  const env = makeEnv({ gmStore: paired(), page: shadowPage });
  const before = deepPage(env);
  const r = R(env);
  await trigger(env);
  await answerAll(env);
  const styleOf = (root) => root.children.filter((c) => c.tagName === 'STYLE' && c.id === 'yakuru-web-style');
  const trIn = (root) => root.querySelectorAll('[data-imt-tr]');
  // 區塊段落：譯文是 root 裡接在 <p> 後面的 DIV
  const blockTr = nextTr(r.cp);
  assert.ok(blockTr, '區塊段落的譯文接在後面（在 shadow root 裡）');
  assert.deepEqual([blockTr.tagName, blockTr.className, blockTr.textContent, blockTr.parentNode === r.cr], ['DIV', 'yakuru-tr', '譯:Shipping is free over fifty dollars.', true]);
  // 行內片段：譯文是接在那個文字節點後面的 SPAN；連結的譯文在連結裡
  const fragTr = r.ctext.nextSibling;
  assert.deepEqual([fragTr.tagName, fragTr.getAttribute('data-imt-tr'), fragTr.textContent, fragTr.parentNode === r.cr], ['SPAN', '1', '譯:Questions about an order?', true]);
  assert.equal(r.ctext.nodeValue, 'Questions about an order? ', '網站的文字節點不動');
  assert.equal(trOf(r.ca).textContent, '譯:Contact support');
  assert.equal(trOf(r.fbtn).textContent, '譯:Follow on Shop', '按鈕：譯文在按鈕裡');
  // 宿主自己是一段（flex 子項）：譯文放進它的 shadow root，不是畫不出來的宿主子節點
  for (const t of r.tags) {
    assert.equal(t.host.childNodes.length, 0, '宿主自己的子節點沒有增加');
    assert.equal(trIn(t.root).length, 1);
    assert.equal(trIn(t.root)[0].parentNode, t.root);
  }
  // slot 進來的字：段落是外層的 <p>，譯文接在它後面（主文件裡，用主文件的樣式）
  assert.equal(nextTr(byId(env, 'bp')).textContent, '譯:Limited edition release');
  // 樣式：插過譯文的 root 各一份、內容同主文件；沒插譯文的 root 與 closed root 沒有
  for (const root of [r.fr, r.cr, r.tags[0].root, r.tags[1].root]) {
    assert.equal(styleOf(root).length, 1, '每個 root 一份樣式');
    assert.equal(styleOf(root)[0].textContent, env.dom.document.getElementById('yakuru-web-style').textContent, '內容同主文件的樣式');
    assert.ok(styleOf(root)[0].textContent.includes('.yakuru-tr{display:block'));
  }
  assert.equal(styleOf(r.br).length, 0, '沒有在裡面插譯文的 root 不放');
  assert.equal(r.closed.children.length, 1);
  assert.equal(r.cr.children.filter((c) => c.tagName === 'STYLE').length, 1);
  await quiet(env, '雙語插入 shadow root');

  // 之後這個 root 重掃（新增段落）：樣式的內容不會被送去翻、也不會放第二份
  const added = env.h('p', {}, 'Newly added shadow paragraph');
  r.cr.appendChild(added);
  await settle(env);
  env.ioFire();
  await settle(env);
  await answerAll(env);
  assert.equal(nextTr(added).textContent, '譯:Newly added shadow paragraph');
  assert.equal(styleOf(r.cr).length, 1);
  onlyTextSent(env, 'yakuru-tr', 'display:block', 'SITE_STYLE_TEXT', 'CLOSED_ROOT_TEXT', 'UNSLOTTED_TEXT');
  assert.equal(sentTextsOf(env).filter((t) => t === 'Shipping is free over fifty dollars.').length, 1, '已翻的段落不重送');

  // 就地切到僅譯文再切回雙語：都對、不重送
  const n = env.syncs().length;
  await switchMode(env, 'translation');
  assert.deepEqual(textsUnder(r.cp), ['譯:Shipping is free over fifty dollars.']);
  assert.equal(trIn(r.cr).length, 0, '僅譯文：root 裡的譯文元素拿掉');
  await switchMode(env, 'dual');
  assert.deepEqual(textsUnder(r.cp), ['Shipping is free over fifty dollars.']);
  assert.equal(nextTr(r.cp).textContent, '譯:Shipping is free over fifty dollars.');
  assert.equal(styleOf(r.cr).length, 1);
  assert.equal(env.syncs().length, n, '切換不送請求');

  added.remove();
  await settle(env);
  click(env);   // 還原
  await settle(env);
  assert.equal(deepPage(env), before, '還原後連 shadow root 裡都和觸發前完全相同（樣式、譯文元素都拿掉）');
  for (const root of [r.fr, r.cr, r.br, r.tags[0].root, r.tags[1].root]) assert.equal(styleOf(root).length, 0);
  assert.deepEqual(env.by('web-error'), []);
});

test('0.15.2 open shadow DOM：掃描時還沒有 shadow root 的自訂元素之後才升級（attachShadow 沒有變動通知）→ 使用者移過去或頁面有別的變動時補掃；shadow root 裡的選項與提示字也照翻、還原', async () => {
  const env = makeEnv({ gmStore: paired(), page: shadowPage });
  const before = deepPage(env);
  await trigger(env, TRANSLATION());
  await answerAll(env, markEcho);
  const late = byId(env, 'late');
  const lr = late.attachShadow({ mode: 'open' });
  const lp = lr.appendChild(env.h('p', {}, 'Loaded after the first scan'));
  const sel = lr.appendChild(env.h('select', {}, env.h('option', {}, 'Ship to my home address'), env.h('option', { value: 'store' }, 'Pick up in store')));
  const input = lr.appendChild(env.h('input', { type: 'email', placeholder: 'Email for the receipt' }));
  await settle(env);
  assert.equal(env.live().length, 0, 'attachShadow 本身沒有任何通知');
  env.dom.document.fire('mouseover', { isTrusted: true, target: env.dom.body });
  await settle(env);
  env.ioFire();
  await settle(env);
  assert.deepEqual(env.live().flatMap(itemsOf).sort(), ['Email for the receipt', 'Loaded after the first scan', 'Pick up in store', 'Ship to my home address']);
  await answerAll(env, markEcho);
  assert.deepEqual(textsUnder(lp), ['譯:Loaded after the first scan']);
  assert.deepEqual(textsUnder(sel), ['譯:Ship to my home address', '譯:Pick up in store']);
  assert.equal(sel.value, 'Ship to my home address', 'shadow root 裡的選項：送出值不變');
  assert.equal(input.getAttribute('placeholder'), '譯:Email for the receipt');
  assert.ok(webMo(env).targets.some((t) => t.target === lr), '補掃到的 root 也掛變動觀察');
  // root 裡的 placeholder 被網站改掉：照新的字重送（root 的觀察也看 placeholder）
  input.setAttribute('placeholder', 'Where should we send it');
  await settle(env);
  await answerAll(env, markEcho);
  assert.equal(input.getAttribute('placeholder'), '譯:Where should we send it');
  click(env);
  await settle(env);
  assert.deepEqual(textsUnder(lp), ['Loaded after the first scan']);
  assert.deepEqual(textsUnder(sel), ['Ship to my home address', 'Pick up in store']);
  assert.equal(sel.childNodes[0].getAttribute('value'), null, '釘的 value 拿掉');
  assert.equal(input.getAttribute('placeholder'), 'Where should we send it', '還原成網站最後自己的提示字');
  lp.remove(); sel.remove(); input.remove();
  late._shadow = null;
  late.shadowRoot = null;
  assert.equal(deepPage(env), before, '其餘部分和觸發前完全相同');
  assert.deepEqual(env.by('web-error'), []);
});

test('0.15.2 halt（後續請求失敗停下）：已換的選項、提示字、shadow root 裡的字留著，觀察器（含 shadow root 的）全部解除、之後網站改字不再處理；再點一下還原乾淨', async () => {
  const page = (h, dom) => {
    shadowPage(h, dom);
    const main = dom.body.children.find((c) => c.tagName === 'MAIN');
    main.insertBefore(h('form', { id: 'f' },
      h('select', { id: 'sel' }, h('option', { id: 'o1' }, 'Monthly product updates')),
      h('input', { id: 'email', type: 'email', placeholder: 'Enter your email address' })), main.childNodes[0]);
    for (let i = 0; i < 30; i++) main.appendChild(h('p', {}, `Short paragraph number ${i} here`));
  };
  const env = makeEnv({ gmStore: paired(), page });
  const before = deepPage(env);
  const r = R(env);
  await trigger(env, TRANSLATION(), 'key');
  const [a, b] = env.live();
  for (const t of ['Monthly product updates', 'Enter your email address', 'Follow on Shop', 'Shipping is free over fifty dollars.']) {
    assert.ok(itemsOf(a).includes(t), `前提：第一批含 ${t}：${JSON.stringify(itemsOf(a))}`);
  }
  reply(a, 200, markEcho(a));
  await settle(env);
  reply(b, 403, { error: { code: 'FORBIDDEN', message: 'x' } });
  await settle(env);
  assert.deepEqual(env.by('web-stop').map((d) => d.reason), ['auth'], '前提：已停下');
  const kept = () => [byId(env, 'o1').childNodes[0].nodeValue, byId(env, 'o1').getAttribute('value'), ph(env, 'email'), textsUnder(r.fbtn).join(''), textsUnder(r.cp).join('')];
  assert.deepEqual(kept(), ['譯:Monthly product updates', 'Monthly product updates', '譯:Enter your email address', '譯:Follow on Shop', '譯:Shipping is free over fifty dollars.'], '已完成的譯文留著');
  assert.equal(env.mos.every((m) => m.targets.length === 0), true, '觀察器（含 shadow root 的）都解除了');
  const n = env.requests.length;
  byId(env, 'email').setAttribute('placeholder', 'Enter your email address');
  r.cr.appendChild(env.h('p', { id: 'x' }, 'Added after the stop'));
  await settle(env);
  assert.equal(ph(env, 'email'), 'Enter your email address', '停下後不再和網站搶');
  assert.equal(env.requests.length, n, '停下後不送');
  byId(env, 'email').setAttribute('placeholder', '譯:Enter your email address');
  r.cr.childNodes[r.cr.childNodes.length - 1].remove();
  click(env);   // 停下的頁面再點一下＝還原
  await settle(env);
  assert.equal(deepPage(env), before, '還原後連 shadow root、選項、提示字都和觸發前完全相同');
  assert.deepEqual(env.by('web-error'), []);
});

// ---------------------------------------------------------------------------
// 0.15.3（Codex 審查）：具名 slot——雙語譯文要跟來源元素進同一個 slot；slot 重新指派要補翻、原本的段落要失效重來
// ---------------------------------------------------------------------------

// <tab-box>：shadow root 裡只有 <slot name="content">（沒有預設 slot）；宿主的子節點靠 slot 屬性決定畫不畫得出來
function slotPage(h, dom) {
  dom.html.setAttribute('lang', 'en');
  const refs = {};
  dom.refs = refs;
  const box = h('tab-box', { id: 'box', css: { display: 'block' } },
    h('p', { id: 'a', slot: 'content' }, 'Visible panel text here'),
    h('span', { id: 's1', slot: 'content' }, 'Alpha words inline'), h('b', { id: 's2', slot: 'content' }, 'Beta words inline'),
    h('p', { id: 'b', slot: 'unused' }, 'Hidden until it is assigned'));
  refs.root = box.attachShadow({ mode: 'open' });
  refs.slot = h('slot', { name: 'content' });
  refs.root.appendChild(h('div', {}, refs.slot));
  dom.body.appendChild(h('main', {}, h('h1', { id: 'title' }, 'Tabbed product details'), box));
}
const slotStep = async (env, fn = echo) => { await settle(env); env.ioFire(); await settle(env); await answerAll(env, fn); };
const slotListeners = (env) => (R(env).root.listeners.slotchange || []).length;

test('0.15.3 Codex#1 具名 slot（雙語）：放進 <slot name> 的段落，譯文元素帶同一個 slot 屬性、進同一個 slot（沒有預設 slot 也畫得出來）；行內片段的譯文也一樣；還原零殘留', async () => {
  const env = makeEnv({ gmStore: paired(), page: slotPage });
  const before = deepPage(env);
  const r = R(env);
  await trigger(env);
  await answerAll(env);
  assert.deepEqual(sentTextsOf(env).slice().sort(), ['Alpha words inlineBeta words inline', 'Tabbed product details', 'Visible panel text here'], '沒放進 slot 的段落不送');
  // 區塊段落：譯文是宿主子節點裡接在 <p> 後面的 DIV，要和 <p> 進同一個 slot 才畫得出來
  const tr = nextTr(byId(env, 'a'));
  assert.ok(tr, '譯文接在放進 slot 的段落後面');
  assert.equal(tr.textContent, '譯:Visible panel text here');
  assert.equal(tr.getAttribute('slot'), 'content', '帶上來源元素的 slot 屬性');
  assert.equal(tr.assignedSlot, r.slot, '和來源元素進同一個 slot（不然沒有預設 slot 就畫不出來）');
  // 行內片段（兩個都放進 slot 的行內元素）：譯文接在最後一個後面，同樣要進那個 slot
  const ftr = nextTr(byId(env, 's2'));
  assert.ok(ftr, '行內片段的譯文接在最後一個元素後面');
  assert.equal(ftr.textContent, '譯:Alpha words inlineBeta words inline');
  assert.equal(ftr.assignedSlot, r.slot, '行內片段的譯文也進同一個 slot');
  assert.deepEqual(r.slot.assignedNodes().map((n) => n.id || n.getAttribute('data-imt-tr')), ['a', '1', 's1', 's2', '1'], 'slot 裡的順序：原文後面接各自的譯文');
  assert.equal(nextTr(byId(env, 'b')), null, '沒放進 slot 的段落不插譯文');
  await quiet(env, '具名 slot 插譯文');

  // 就地切到僅譯文再切回雙語：譯文元素拿掉、放回來都對
  await switchMode(env, 'translation');
  await answerAll(env, markEcho);   // 行內片段有兩個文字節點：僅譯文要逐節點的譯文，另送一次（既有行為）
  assert.equal(nextTr(byId(env, 'a')), null);
  assert.equal(nextTr(byId(env, 's2')), null);
  assert.deepEqual(textsUnder(byId(env, 'a')), ['譯:Visible panel text here']);
  assert.equal(r.slot.assignedNodes().length, 3, '僅譯文：slot 裡沒有譯文元素');
  await switchMode(env, 'dual');
  assert.equal(nextTr(byId(env, 'a')).assignedSlot, r.slot);
  assert.equal(nextTr(byId(env, 's2')).assignedSlot, r.slot);
  assert.deepEqual(textsUnder(byId(env, 'a')), ['Visible panel text here']);
  assert.equal(sentTextsOf(env).filter((t) => t === 'Visible panel text here').length, 1, '單一文字節點的段落切換不重送');

  click(env);   // 還原
  await settle(env);
  assert.equal(deepPage(env), before, '還原後和觸發前完全相同（帶 slot 屬性的譯文元素也拿掉）');
  assert.deepEqual(env.by('web-error'), []);
});

for (const mode of ['translation', 'dual']) {
  test(`0.15.3 Codex#2 slot 重新指派（${mode}，屬性觀察）：既有的宿主子節點從 slot="unused" 改成 slot="content" → 變看得到就補翻；原本看得到的改成放不進去 → 譯文拿掉；再放回來 → 對照表重現不重送；改 <slot> 的 name 也一樣`, async () => {
    const env = makeEnv({ gmStore: paired(), page: slotPage });
    const r = R(env);
    const fn = mode === 'translation' ? markEcho : echo;
    await trigger(env, mode === 'translation' ? TRANSLATION() : SETTINGS());
    await answerAll(env, fn);
    const a = byId(env, 'a');
    const b = byId(env, 'b');
    // 這一段現在有沒有譯文（僅譯文：字被換掉；雙語：後面接著譯文元素）
    const shown = (el, text) => (mode === 'translation' ? textsUnder(el).join('') === `譯:${text}` : (textsUnder(el).join('') === text && !!nextTr(el) && nextTr(el).textContent === `譯:${text}`));
    const plain = (el, text) => textsUnder(el).join('') === text && nextTr(el) === null;
    assert.ok(shown(a, 'Visible panel text here'), '前提：放進 slot 的段落已翻');
    assert.ok(plain(b, 'Hidden until it is assigned'), '前提：沒放進 slot 的段落沒動');

    // 1) 既有內容重新指派：沒有子節點或文字變動，只有 slot 屬性變了
    b.setAttribute('slot', 'content');
    await slotStep(env, fn);
    assert.ok(sentTextsOf(env).includes('Hidden until it is assigned'), '變看得到的段落送去翻');
    assert.ok(shown(b, 'Hidden until it is assigned'), '變看得到的段落補翻');
    if (mode === 'dual') assert.equal(nextTr(b).assignedSlot, r.slot, '新的譯文元素也進同一個 slot');
    assert.ok(shown(a, 'Visible panel text here'), '原本的段落不受影響');
    assert.equal(sentTextsOf(env).filter((t) => t === 'Visible panel text here').length, 1, '原本的段落不重送');
    assert.ok(webMo(env).targets.find((t) => t.target === env.dom.body).opts.attributeFilter.includes('slot'), '觀察的屬性含 slot');
    assert.ok(webMo(env).targets.find((t) => t.target === r.root).opts.attributeFilter.includes('name'), '觀察的屬性含 name（<slot name>）');

    // 2) 原本看得到的改成放不進任何 slot：譯文拿掉（原文放回、譯文元素不留在 slot 裡）
    a.setAttribute('slot', 'unused');
    await slotStep(env, fn);
    assert.ok(plain(a, 'Visible panel text here'), '放不進 slot 的段落：譯文拿掉');
    assert.ok(!r.slot.assignedNodes().some((n) => n.nodeType === 1 && n.textContent === '譯:Visible panel text here'), 'slot 裡不留孤兒譯文');

    // 3) 再放回來：對照表立即重現、不重送
    const n = env.syncs().length;
    a.setAttribute('slot', 'content');
    await slotStep(env, fn);
    assert.ok(shown(a, 'Visible panel text here'), '放回來：譯文重現');
    assert.equal(env.syncs().length, n, '放回來不重送（對照表）');

    // 4) 改 <slot> 的 name：整組指派換掉（原本放進去的都出來）
    r.slot.setAttribute('name', 'other');
    await slotStep(env, fn);
    assert.ok(plain(a, 'Visible panel text here') && plain(b, 'Hidden until it is assigned'), '改了 slot 的 name：出來的段落譯文都拿掉');
    r.slot.setAttribute('name', 'content');
    await slotStep(env, fn);
    assert.ok(shown(a, 'Visible panel text here') && shown(b, 'Hidden until it is assigned'), 'name 改回來：重現');
    assert.equal(env.syncs().length, n, '都不重送');
    await quiet(env, 'slot 重新指派之後');

    click(env);   // 還原
    await settle(env);
    assert.ok(plain(a, 'Visible panel text here') && plain(b, 'Hidden until it is assigned'));
    assert.equal(env.dom.document.querySelectorAll('[data-imt-tr]').length, 0);
    assert.equal(slotListeners(env), 0, '還原後 slotchange 監聽拿掉');
    assert.deepEqual(env.by('web-error'), []);
  });
}

test('0.15.3 Codex#2 slot 重新指派（slotchange 事件）：指派變了但沒有任何屬性通知（程式指派）→ 靠 shadow root 上的 slotchange 補翻；自己插的譯文引起的 slotchange 不會重掃；halt 後監聽解除', async () => {
  const env = makeEnv({ gmStore: paired(), page: slotPage });
  const r = R(env);
  await trigger(env);
  await answerAll(env);
  assert.equal(slotListeners(env), 1, '觀察中的 shadow root 聽 slotchange（一個 root 一個）');
  const b = byId(env, 'b');
  // 自己插的譯文元素也會讓瀏覽器發 slotchange：指派的網站節點沒變 → 不理
  r.root.fire('slotchange', { target: r.slot, isTrusted: true });
  await quiet(env, '自己插譯文引起的 slotchange');
  // 指派變了、沒有屬性通知（直接改假 DOM 的屬性表，模擬 slot.assign()）
  b.attrs.slot = 'content';
  await settle(env);
  assert.equal(nextTr(b), null, '前提：沒有任何通知時不會自己發現');
  r.root.fire('slotchange', { target: r.slot, isTrusted: true });
  await slotStep(env);
  assert.ok(nextTr(b), 'slotchange 之後補翻');
  assert.equal(nextTr(b).textContent, '譯:Hidden until it is assigned');
  assert.equal(nextTr(b).assignedSlot, r.slot);
  r.root.fire('slotchange', { target: r.slot, isTrusted: true });
  await quiet(env, '補翻後再來一次 slotchange');
  // 程式把它移出去：譯文拿掉
  delete b.attrs.slot;
  r.root.fire('slotchange', { target: r.slot, isTrusted: true });
  await slotStep(env);
  assert.equal(nextTr(b), null, '移出 slot：譯文拿掉');
  assert.ok(!byId(env, 'box').childNodes.some((c) => c.nodeType === 1 && c.textContent === '譯:Hidden until it is assigned'), '不留孤兒譯文');

  // halt：監聽跟著解除，之後的 slotchange 不處理
  const page = (h, dom) => {
    slotPage(h, dom);
    const main = dom.body.children.find((c) => c.tagName === 'MAIN');
    for (let i = 0; i < 30; i++) main.appendChild(h('p', {}, `Short paragraph number ${i} here`));
  };
  const env2 = makeEnv({ gmStore: paired(), page });
  await trigger(env2, SETTINGS(), 'key');
  const [first, second] = env2.live();
  reply(first, 200, echo(first));
  await settle(env2);
  assert.equal(slotListeners(env2), 1);
  reply(second, 403, { error: { code: 'FORBIDDEN', message: 'x' } });
  await settle(env2);
  assert.deepEqual(env2.by('web-stop').map((d) => d.reason), ['auth'], '前提：已停下');
  assert.equal(slotListeners(env2), 0, 'halt 後 slotchange 監聽解除');
  const reqs = env2.requests.length;
  byId(env2, 'b').setAttribute('slot', 'content');
  R(env2).root.fire('slotchange', { target: R(env2).slot, isTrusted: true });
  await settle(env2);
  assert.equal(env2.requests.length, reqs, '停下後不處理');
  assert.deepEqual(env2.by('web-error'), []);
});

test('0.15.3 slotchange 監聽的清單不會一直長：聽的 shadow root 到 200 個時，宿主已離開文件的不再聽；宿主放回來再走到時重新掛', async () => {
  const hosts = [];
  const page = (h, dom) => {
    dom.html.setAttribute('lang', 'en');
    const main = h('main', { id: 'm' }, h('h1', {}, 'Many small widgets'));
    for (let i = 0; i < 200; i++) {
      const x = h('x-item', { css: { display: 'block' } });
      x.attachShadow({ mode: 'open' }).appendChild(h('slot', {}));
      hosts.push(x);
      main.appendChild(x);
    }
    dom.body.appendChild(main);
  };
  const env = makeEnv({ gmStore: paired(), page });
  const count = (x) => (x.shadowRoot.listeners.slotchange || []).length;
  await trigger(env);
  await answerAll(env);
  assert.equal(hosts.filter((x) => count(x) === 1).length, 200, '前提：200 個 root 各聽一個');
  const main = byId(env, 'm');
  const gone = hosts.slice(0, 150);
  for (const x of gone) main.removeChild(x);
  await settle(env);
  assert.equal(gone.filter((x) => count(x) === 1).length, 150, '還沒到清的時候：先留著');
  // 再走到一個新的 root：清掉宿主已離開文件的
  const fresh = env.dom.document.createElement('x-item');
  fresh.css.display = 'block';
  fresh.attachShadow({ mode: 'open' }).appendChild(env.dom.document.createElement('slot'));
  main.appendChild(fresh);
  await settle(env);
  assert.equal(count(fresh), 1, '新的 root 有聽');
  assert.equal(gone.filter((x) => count(x) !== 0).length, 0, '宿主已離開文件的 root 不再聽');
  assert.equal(hosts.slice(150).filter((x) => count(x) === 1).length, 50, '還在文件裡的照舊');
  // 放回來：再走到時重新掛（一個 root 還是只有一個）
  main.appendChild(gone[0]);
  await settle(env);
  assert.equal(count(gone[0]), 1, '放回來的重新掛');
  click(env);   // 還原
  await settle(env);
  assert.equal([fresh, ...hosts].filter((x) => count(x) !== 0).length, 0, '還原後全部解除');
  assert.deepEqual(env.by('web-error'), []);
});

// ---------------------------------------------------------------------------
// 0.15.5（Codex 審查）：具名 slot 的來源全部被拿掉 → slot 自己的預設內容變看得到，要補翻
// ---------------------------------------------------------------------------

// <tab-box>：<slot name="content"> 有自己的預設內容（<p id="fb">）；宿主有兩個放進這個 slot 的段落
function fallbackPage(h, dom) {
  dom.html.setAttribute('lang', 'en');
  const refs = {};
  dom.refs = refs;
  const box = h('tab-box', { id: 'box', css: { display: 'block' } },
    h('p', { id: 'a', slot: 'content' }, 'Visible panel text here'),
    h('p', { id: 'a2', slot: 'content' }, 'Second panel text here'));
  refs.root = box.attachShadow({ mode: 'open' });
  refs.fb = h('p', { id: 'fb' }, 'Default panel text shown');
  refs.slot = h('slot', { name: 'content' }, refs.fb);
  refs.root.appendChild(h('div', {}, refs.slot));
  dom.body.appendChild(h('main', {}, h('h1', { id: 'title' }, 'Tabbed product details'), box));
}

for (const mode of ['dual', 'translation']) {
  for (const events of [true, false]) {
    test(`0.15.5 Codex 具名 slot 的來源全部拿掉（${mode}，${events ? '照瀏覽器發 slotchange' : '只有子節點變動通知'}）：slot 的預設內容變看得到 → 補翻（譯文元素清掉之後才看得到也一樣）；來源放回來 → 預設內容的譯文拿掉、來源照對照表重現`, async () => {
      const env = makeEnv({ gmStore: paired(), page: fallbackPage });
      const r = R(env);
      const fn = mode === 'translation' ? markEcho : echo;
      const box = byId(env, 'box');
      const a = byId(env, 'a');
      const a2 = byId(env, 'a2');
      const shown = (el, text) => (mode === 'translation' ? textsUnder(el).join('') === `譯:${text}` : (textsUnder(el).join('') === text && !!nextTr(el) && nextTr(el).textContent === `譯:${text}`));
      const plain = (el, text) => textsUnder(el).join('') === text && nextTr(el) === null;
      const slotEvent = () => { if (events) r.root.fire('slotchange', { target: r.slot, isTrusted: true }); };
      await trigger(env, mode === 'translation' ? TRANSLATION() : SETTINGS());
      await answerAll(env, fn);
      assert.ok(shown(a, 'Visible panel text here') && shown(a2, 'Second panel text here'), '前提：放進 slot 的段落已翻');
      assert.ok(plain(r.fb, 'Default panel text shown'), '前提：有東西放進 slot 時，它的預設內容不畫、不翻');
      assert.ok(!sentTextsOf(env).includes('Default panel text shown'), '前提：預設內容沒送');

      // 來源全部拿掉：瀏覽器先為「來源離開」發一次 slotchange；我們的譯文元素清掉時再發一次
      box.removeChild(a);
      box.removeChild(a2);
      slotEvent();
      await settle(env);
      assert.equal(box.childNodes.length, 0, '來源拿掉後，接在後面的譯文元素也清掉（不留在 slot 裡）');
      slotEvent();
      await slotStep(env, fn);
      assert.ok(sentTextsOf(env).includes('Default panel text shown'), '變看得到的預設內容送去翻');
      assert.ok(shown(r.fb, 'Default panel text shown'), '預設內容補翻');
      slotEvent();   // 再來一次也不會壞、不重送
      const n = env.syncs().length;
      await slotStep(env, fn);
      assert.ok(shown(r.fb, 'Default panel text shown'));
      assert.equal(env.syncs().length, n, '再來一次 slotchange 不重送');

      // 來源放回來：預設內容又不畫了 → 它的譯文拿掉；來源照對照表重現
      box.appendChild(a);
      slotEvent();
      await slotStep(env, fn);
      assert.ok(plain(r.fb, 'Default panel text shown'), '預設內容不畫了：譯文拿掉');
      assert.ok(shown(a, 'Visible panel text here'), '放回來的來源：譯文重現');
      if (mode === 'dual') assert.equal(nextTr(a).assignedSlot, r.slot);
      assert.equal(env.syncs().length, n, '放回來不重送（對照表）');
      await quiet(env, '來源放回來之後');

      click(env);   // 還原
      await settle(env);
      assert.ok(plain(a, 'Visible panel text here') && plain(r.fb, 'Default panel text shown'));
      assert.ok(!deepPage(env).includes('譯:'), '還原零殘留');
      assert.deepEqual(env.by('web-error'), []);
    });
  }
}

// ---------------------------------------------------------------------------
// 0.15.6：框架（iframe）裡的字（plans/imt-lite-web-embedded.md 第 4 項、修訂 2、3、5）
// 最上層和每個框架各跑一份腳本（各一個假環境，共用同一份 GM 儲存與時鐘）；握手走假的 postMessage
// ---------------------------------------------------------------------------

const FRAME_T0 = 1750000000000;
// 載入器瘦身（plans/imt-lite-loader-thin.md）：框架裡的握手流程有兩種跑法——外殼內建的退路，或 GM 儲存裡驗過簽章、比安裝版新的
// 「框架啟動片段」（同一份程式的原始碼）。握手的既有測試兩種各跑一次（frameTest），結果要相同。
const SNIPPET_VERSION = '0.15.77';   // 比內建版新
const frameBootRecord = (secret = SECRET, version = SNIPPET_VERSION, { code = us.frameBootSource(), origin = ORIGIN } = {}) => {
  const signature = crypto.createHmac('sha256', secret).update(`${version}\n${code}`, 'utf8').digest('hex');
  return { raw: JSON.stringify({ schema: 1, version, code, signature, origin, savedAt: 1 }), code, signature, version };
};
let frameMode = 'builtin';
function frameTest(title, fn) {
  for (const mode of ['builtin', 'snippet']) {
    test(`${title}〔框架啟動流程：${mode === 'builtin' ? '內建退路' : '片段'}〕`, async () => {
      frameMode = mode;
      try { await fn(mode); } finally { frameMode = 'builtin'; }
    });
  }
}
const seedFrameBoot = (store) => {
  if (frameMode === 'snippet' && store['loader.frameBoot'] === undefined) store['loader.frameBoot'] = frameBootRecord().raw;
  return store;
};
// 框架這一份實際跑的是哪一種（外殼的診斷）
const frameModeOf = (f) => f.by('loader-frame').map((d) => [d.mode, d.version, d.reason]);
const frameClock = () => { const c = { t: FRAME_T0 }; c.now = () => c.t; return c; };
// 最上層：一段正文＋rects.length 個 <iframe>（rect＝它在最上層的寬高）
const frameHost = (rects) => (h, dom) => {
  dom.html.setAttribute('lang', 'en');
  const refs = { frames: rects.map((r) => h('iframe', { rect: { width: r[0], height: r[1] } })) };
  dom.refs = refs;
  dom.body.appendChild(h('main', {}, h('h1', {}, 'Product page title'), h('p', { id: 'tp' }, 'Top level paragraph text'), ...refs.frames));
};
// 框架裡的文件：lines 段英文
const frameDoc = (lines = ['Pledged towards charity today', 'Second line inside the frame']) => (h, dom) => {
  dom.html.setAttribute('lang', 'en');
  dom.body.appendChild(h('main', {}, lines.map((s, i) => h('p', { id: `fp${i + 1}` }, s))));
};
const makeTop = (clk, rects, extra = {}) => makeEnv({ page: frameHost(rects), now: clk.now, ...extra, gmStore: seedFrameBoot(extra.gmStore || paired()) });
// i：最上層的第幾個 <iframe>（null＝最上層量不到的框架）
const makeFrame = (top, clk, i, { href = 'https://widgets.example.net/embed', size = { w: 300, h: 150 }, lines, gmStore, handle } = {}) => {
  const f = makeEnv({
    href, gmStore: seedFrameBoot(gmStore || top.gmStore), page: frameDoc(lines), now: clk.now, size,
    parent: { env: top, el: i === null ? undefined : top.dom.refs.frames[i], handle },
  });
  assert.deepEqual(frameModeOf(f), [frameMode === 'snippet' ? ['snippet', SNIPPET_VERSION, 'valid'] : ['builtin', BUILTIN, 'none']], '框架跑的是這一輪指定的啟動流程');
  assert.deepEqual(f.by('loader-frame-fail'), []);
  return f;
};
async function settleAll(envs, rounds = 6) {
  for (let i = 0; i < rounds; i++) {
    await flush();
    for (const e of envs) e.clock.runTimers(250);
  }
}
// 框架的每秒輪詢、最上層的每 5 秒檢查（各跑一輪）
async function frameTicks(top, frames) {
  for (const f of frames) f.clock.runTimers(1000);
  await settleAll([top, ...frames]);
}
async function topBeat(top, frames) {
  top.clock.runTimers(5000);
  await settleAll([top, ...frames]);
}
// 框架自己讀設定、送翻：都回掉
async function serveFrames(top, frames, settings = SETTINGS(), fn = echo) {
  for (let i = 0; i < 40; i++) {
    await settleAll([top, ...frames]);
    let did = false;
    for (const f of frames) {
      for (const r of settingsReqs(f).filter((x) => !x.replied && !x.aborted)) { reply(r, 200, settings); did = true; }
      for (const r of f.live()) { reply(r, 200, fn(r)); did = true; }
    }
    if (!did) break;
  }
  await settleAll([top, ...frames]);
}
const frameKeys = (store) => Object.keys(store).filter((k) => k.startsWith('webFrame'));
const sessOf = (top) => {
  const k = Object.keys(top.gmStore).find((x) => x.startsWith('webFrameSess:') && top.gmStore[x] !== '');
  return k ? { sid: k.slice('webFrameSess:'.length), ...JSON.parse(top.gmStore[k]) } : null;
};
const statOf = (top, sid, n) => { const v = top.gmStore[`webFrameStat:${sid}:${n}`]; return v ? JSON.parse(v) : null; };
const booted = (f) => f.by('loader-boot').length > 0;
const pollTimers = (f) => [...f.clock.timers.values()].filter((t) => t.ms === 1000).length;
// 訊息只有這幾種形狀（v 永遠是 1；caps＝這一版會的選配能力）；不帶通行碼
function msgsClean(top) {
  for (const m of top.msgs) {
    const keys = Object.keys(m.data).sort().join(',');
    assert.ok(['caps,imtLite,v', 'caps,imtLite,n,sid,v', 'caps,imtLite,nonce,v'].includes(keys), `訊息欄位：${keys}`);
    assert.equal(m.data.v, 1, 'v 永遠是 1');
    assert.deepEqual(m.data.caps, ['caps', 'toggle']);
  }
  assert.ok(!JSON.stringify(top.msgs).includes(SECRET), '訊息不帶通行碼');
  for (const k of frameKeys(top.gmStore)) assert.ok(!String(top.gmStore[k]).includes(SECRET), '框架紀錄不帶通行碼');
}

frameTest('0.15.6 框架握手：最上層沒在翻時框架只打一聲招呼、其他什麼都不做；最上層開始翻譯 → 框架拿到 sid、讀到開著的紀錄才啟動，自己讀設定、自己送翻；框架模式不掛球、按鍵、選單、其他功能', async (mode) => {
  const clk = frameClock();
  const top = makeTop(clk, [[760, 125]]);
  const frame = makeFrame(top, clk, 0);
  await settleAll([top, frame]);
  // 閒置：框架打了招呼，最上層沒在翻 → 不回；框架沒啟動任何東西
  assert.deepEqual(top.msgs.map((m) => [m.dir, m.data.imtLite]), [['up', 'frame-hello']]);
  assert.equal(booted(frame), false, '還沒啟動（沒跑載入器的決策）');
  assert.equal(frame.requests.length, 0);
  assert.equal(frame.clock.timers.size, 0, '沒有任何計時器（不輪詢）');
  assert.equal(frame.mos.length, 0);
  assert.deepEqual(frameKeys(top.gmStore), [], '沒在翻：不寫任何框架紀錄');
  assert.equal(frame.reads.token || 0, mode === 'snippet' ? 1 : 0, '閒置不讀通行碼（儲存裡有較新的片段時只為了驗簽讀 1 次）');
  assert.equal(frame.reads.settingsCache || 0, 0);

  // 最上層開始翻譯：請框架再打招呼 → 回 sid（只送到框架的來源）→ 框架啟動
  await trigger(top);
  await answerAll(top);
  await settleAll([top, frame]);
  const sess = sessOf(top);
  assert.ok(sess, '工作階段紀錄寫好了');
  assert.match(sess.sid, /^[0-9a-f]{32}$/);
  assert.deepEqual([sess.origin, sess.on, sess.mode], ['https://example.com', true, 'dual']);
  assert.equal(sess.ts, FRAME_T0);
  assert.deepEqual(top.msgs.slice(1).map((m) => [m.dir, m.data.imtLite, m.to]), [
    ['down', 'frame-ping', '*'], ['up', 'frame-hello', '*'], ['down', 'frame-sid', 'https://widgets.example.net'],
  ]);
  assert.deepEqual(top.msgs[3].data, { imtLite: 'frame-sid', v: 1, sid: sess.sid, n: 1, caps: ['caps', 'toggle'] });
  assert.deepEqual(frame.by('loader-boot').map((b) => b.mode), ['builtin']);
  assert.deepEqual(frame.by('web-init').map((d) => d.frame), [true]);
  assert.deepEqual(frame.by('web-trigger').map((d) => d.source), ['frame']);
  await serveFrames(top, [frame]);
  // 框架自己送：只有文字、目標語言
  assert.deepEqual(sentTextsOf(frame), ['Pledged towards charity today', 'Second line inside the frame']);
  assert.equal(nextTr(byId(frame, 'fp1')).textContent, '譯:Pledged towards charity today');
  assert.equal(nextTr(byId(frame, 'fp2')).textContent, '譯:Second line inside the frame');
  assert.deepEqual(sentTextsOf(top).filter((t) => /frame|charity/i.test(t)), [], '最上層不代送框架的字');
  assert.equal(frame.syncs()[0].opts.headers['X-Token'], SECRET, '框架用同一份通行碼向本機伺服器送');
  // 狀態：序號 1、開著、累計字數
  const st = statOf(top, sess.sid, 1);
  assert.deepEqual([st.st, st.code, st.used], ['on', '', 'Pledged towards charity today'.length + 'Second line inside the frame'.length]);
  assert.match(st.id, /^[0-9a-f]{32}$/);
  // 框架模式不掛其他東西
  assert.equal(ballHost(frame), null, '沒有懸浮球');
  assert.equal((frame.win.listeners.keydown || []).length, 0, '不聽按鍵');
  assert.equal(frame.menu.length, 0, '不註冊選單');
  assert.equal(frame.updates.length, 0, '不查新版');
  for (const ev of ['sel-init', 'inp-init', 'wrt-init', 'img-init', 'live-init', 'script-start']) assert.deepEqual(frame.by(ev), [], `${ev}：框架裡不啟動`);
  // resize 是外層（載入器）掛的：太小沒打到招呼的框架變大時補打（0.15.12）；內層沒有多掛
  assert.deepEqual(Object.keys(frame.win.listeners).filter((k) => (frame.win.listeners[k] || []).length).sort(), ['hashchange', 'message', 'popstate', 'resize']);
  assert.equal(frame.win.listeners.resize.length, 1);
  assert.equal(frame.gmStore.webActiveSites, undefined, '框架不寫連續翻譯清單');
  altA(frame);
  assert.equal(settingsReqs(frame).length, 1, '框架裡按 Alt+A 沒有作用');
  msgsClean(top);
  noLeak(top, 'Pledged towards charity today');
  noLeak(frame, 'Pledged towards charity today', sess.sid);
  assert.deepEqual(top.by('web-error'), []);
  assert.deepEqual(frame.by('web-error'), []);
});

frameTest('0.15.6 框架跟著最上層：顯示原文 → 框架還原、停止輪詢；再翻一次 → 框架照對照表重現、不重送；切換顯示方式 → 框架就地切換', async (mode) => {
  const clk = frameClock();
  const top = makeTop(clk, [[760, 125]]);
  const frame = makeFrame(top, clk, 0);
  const before = pageSnap(frame);
  await trigger(top);
  await answerAll(top);
  await serveFrames(top, [frame]);
  assert.ok(nextTr(byId(frame, 'fp1')), '前提：框架翻好了');
  assert.equal(pollTimers(frame), 1, '跟著工作階段時每秒讀一次紀錄');
  const sid = sessOf(top).sid;

  // 最上層顯示原文：紀錄寫成關著 → 框架下一次讀到就還原、不再輪詢
  click(top);
  await settleAll([top, frame]);
  assert.deepEqual([sessOf(top).on, sessOf(top).seq], [false, 2]);
  assert.ok(nextTr(byId(frame, 'fp1')), '還沒輪到讀紀錄');
  await frameTicks(top, [frame]);
  assert.equal(pageSnap(frame), before, '框架還原成原文');
  assert.equal(pollTimers(frame), 0, '還原後不輪詢');
  assert.equal(frame.clock.timers.size, 0);
  assert.equal(frame.mos.every((m) => m.targets.length === 0), true, '觀察器解除');
  assert.equal(statOf(top, sid, 1).st, 'off');
  assert.deepEqual(frame.by('web-frame').filter((d) => d.follow === false).map((d) => d.why), ['off']);

  // 再翻一次：同一個 sid、新的一輪 → 框架重新佔位、重讀設定、對照表立即重現
  const sent = frame.syncs().length;
  await trigger(top);
  await settleAll([top, frame]);
  assert.equal(sessOf(top).sid, sid, '同一個分頁同一個 sid');
  await serveFrames(top, [frame]);
  assert.equal(nextTr(byId(frame, 'fp1')).textContent, '譯:Pledged towards charity today');
  assert.equal(frame.syncs().length, sent, '框架的對照表還在：不重送');
  assert.equal(settingsReqs(frame).length, 2, '每一輪重讀設定');
  assert.equal(statOf(top, sid, 1).used, 0, '新的一輪字數預算歸零');

  // 切換顯示方式（最上層的小面板）：紀錄的 mode 換了 → 框架就地切換
  await switchMode(top, 'translation');
  assert.equal(sessOf(top).mode, 'translation');
  await frameTicks(top, [frame]);
  assert.equal(nextTr(byId(frame, 'fp1')), null, '僅譯文：沒有譯文元素');
  assert.deepEqual(textsUnder(byId(frame, 'fp1')), ['譯:Pledged towards charity today']);
  assert.equal(frame.syncs().length, sent, '切換不送請求');
  await switchMode(top, 'dual');
  await frameTicks(top, [frame]);
  assert.deepEqual(textsUnder(byId(frame, 'fp1')), ['Pledged towards charity today']);
  assert.equal(nextTr(byId(frame, 'fp1')).textContent, '譯:Pledged towards charity today');

  // 最上層離開這一頁：紀錄清掉 → 框架還原
  top.win.fire('pagehide', {});
  assert.deepEqual(frameKeys(top.gmStore).filter((k) => top.gmStore[k] !== ''), [], '離開時紀錄、狀態、索引都清掉');
  await frameTicks(top, [frame]);
  assert.equal(pageSnap(frame), before);
  assert.equal(pollTimers(frame), 0);
  msgsClean(top);
  assert.deepEqual(frame.by('web-error'), []);
  assert.deepEqual(top.by('web-error'), []);
});

frameTest('A12 框架：換了網頁模型後的下一輪，框架重讀到新模型 → 丟掉對照表、整段重送（框架每輪清掉手上的設定，仍要認得模型換了）', async (mode) => {
  const clk = frameClock();
  const top = makeTop(clk, [[760, 125]]);
  const frame = makeFrame(top, clk, 0);
  await trigger(top, MS('google'));
  await answerAll(top);
  await serveFrames(top, [frame], MS('google'));
  assert.ok(nextTr(byId(frame, 'fp1')), '前提：框架翻好了');
  const sent = sentTextsOf(frame).length;
  click(top);
  await settleAll([top, frame]);
  await frameTicks(top, [frame]);
  // 別處把網頁模型改成 haiku，再翻一次
  await trigger(top, MS('haiku'));
  await answerAll(top);
  await settleAll([top, frame]);
  await serveFrames(top, [frame], MS('haiku'));
  assert.equal(sentTextsOf(frame).length, 2 * sent, '框架用新模型重送每一段');
  assert.deepEqual(frame.by('web-model').map((d) => [d.from, d.to]), [['google', 'haiku']]);
  assert.equal(nextTr(byId(frame, 'fp1')).textContent, '譯:Pledged towards charity today');
});

frameTest('0.15.6 框架上限：一頁 8 個夠大的框架只啟動 6 個（依打招呼先後）；0×0、1×1 的不啟動（框架自己量、最上層也量）；每個框架同時最多 1 個請求；最上層還原後全部停止', async (mode) => {
  const clk = frameClock();
  // 0：最上層量到 1×1（框架自己以為夠大）；1–8：夠大；9：0×0；10：1×1
  const rects = [[1, 1], ...Array(8).fill([300, 150]), [0, 0], [1, 1]];
  const top = makeTop(clk, rects);
  const lines = Array.from({ length: 30 }, (_, i) => `Frame paragraph number ${i} with several words inside it`);
  const lying = makeFrame(top, clk, 0, { href: 'https://lying.example.net/x' });
  const big = rects.slice(1, 9).map((_, i) => makeFrame(top, clk, i + 1, { href: `https://w${i}.example.net/embed`, lines }));
  const zero = makeFrame(top, clk, 9, { href: 'https://zero.example.net/x', size: { w: 0, h: 0 } });
  const pixel = makeFrame(top, clk, 10, { href: 'https://pixel.example.net/x', size: { w: 1, h: 1 } });
  const all = [...big, lying, zero, pixel];
  await settleAll([top, ...all]);
  assert.equal(top.msgs.filter((m) => m.data.imtLite === 'frame-hello').length, 9, '太小的框架連招呼都不打');
  await trigger(top);
  await answerAll(top);
  await settleAll([top, ...all]);
  assert.deepEqual(big.map(booted), [true, true, true, true, true, true, false, false], '只有前 6 個啟動');
  assert.deepEqual([lying, zero, pixel].map(booted), [false, false, false], '太小的不啟動');
  assert.deepEqual(top.msgs.filter((m) => m.data.imtLite === 'frame-sid').map((m) => m.data.n), [1, 2, 3, 4, 5, 6]);
  assert.equal(top.by('web-frame').filter((d) => d.grant === true).length, 6);
  assert.ok(top.by('web-frame').some((d) => d.grant === false && d.full === true), '滿了：記一筆（只有旗標）');
  assert.ok(top.by('web-frame').some((d) => d.grant === false && d.full === false), '太小：記一筆');
  // 每個框架同時最多 1 個請求（設定的並行數是 2）
  let maxLive = 0;
  for (let i = 0; i < 60; i++) {
    let did = false;
    for (const f of big) {
      for (const r of settingsReqs(f).filter((x) => !x.replied && !x.aborted)) { reply(r, 200, SETTINGS({ webpage: { immediateChars: 99999 } })); did = true; }
    }
    await settleAll([top, ...all]);
    for (const f of big) maxLive = Math.max(maxLive, f.live().length);
    for (const f of big) for (const r of f.live()) { reply(r, 200, echo(r)); did = true; }
    await settleAll([top, ...all]);
    if (!did) break;
  }
  assert.equal(maxLive, 1, '每個框架同時最多 1 個請求');
  assert.ok(big.slice(0, 6).every((f) => f.syncs().length >= 2), '前提：每個框架分了不只一批');
  assert.ok(big.slice(0, 6).every((f) => nextTr(byId(f, 'fp30'))), '6 個框架都翻完');
  assert.ok(big.slice(6).every((f) => f.requests.length === 0 && f.clock.timers.size === 0), '第 7、8 個什麼都沒做');
  // 最上層還原：全部停止
  click(top);
  await settleAll([top, ...all]);
  await frameTicks(top, all);
  assert.ok(big.every((f) => !nextTr(byId(f, 'fp1')) && !nextTr(byId(f, 'fp30'))), '全部還原');
  assert.ok(all.every((f) => f.clock.timers.size === 0), '全部停止輪詢');
  // 框架離開（視窗關了）讓出序號：下一輪第 7 個補上
  big[0].win.handle.closed = true;
  await trigger(top);
  await settleAll([top, ...all]);
  assert.equal(booted(big[6]), true, '有框架離開後，下一輪後面的框架補上');
  assert.equal(booted(big[7]), false);
  msgsClean(top);
  for (const f of [top, ...all]) assert.deepEqual(f.by('web-error'), []);
});

frameTest('0.15.6 框架存活：最上層翻譯期間每 30 秒更新 ts，框架一直跟著；最上層不再更新（分頁關了）→ 框架 2 分鐘後自己還原、停止', async (mode) => {
  const clk = frameClock();
  const top = makeTop(clk, [[760, 125]]);
  const frame = makeFrame(top, clk, 0);
  const before = pageSnap(frame);
  await trigger(top);
  await answerAll(top);
  await serveFrames(top, [frame]);
  assert.ok(nextTr(byId(frame, 'fp1')));
  // 最上層還在：每 5 秒檢查一次，滿 30 秒才寫 ts
  for (let i = 0; i < 12; i++) {
    clk.t += 25 * 1000;
    await topBeat(top, [frame]);
    await frameTicks(top, [frame]);
    assert.ok(nextTr(byId(frame, 'fp1')), `第 ${i} 輪：還跟著`);
  }
  assert.equal(sessOf(top).ts, clk.t - 25 * 1000 * 0 >= FRAME_T0 ? sessOf(top).ts : 0);
  assert.ok(clk.t - sessOf(top).ts <= 30 * 1000, 'ts 一直在更新');
  assert.equal(sessOf(top).seq, 1, '只更新 ts，seq 不變');
  // 最上層不見了（不再跑它的計時器）：1 分 59 秒還在、超過 2 分鐘就還原
  const last = sessOf(top).ts;
  clk.t = last + 119 * 1000;
  await frameTicks(top, [frame]);
  assert.ok(nextTr(byId(frame, 'fp1')), '還沒滿 2 分鐘');
  clk.t = last + 121 * 1000;
  await frameTicks(top, [frame]);
  assert.equal(pageSnap(frame), before, '超過 2 分鐘沒更新：框架自己還原');
  assert.equal(frame.clock.timers.size, 0, '停止輪詢');
  assert.deepEqual(frame.by('web-frame').filter((d) => d.follow === false).map((d) => d.why), ['stale']);
  assert.deepEqual(frame.by('web-error'), []);
});

frameTest('0.15.6 框架安全：假的 sid、別的來源的紀錄、不是最上層送的訊息、過期的紀錄都不會讓框架啟動；最上層只回自己底下的框架、沒在翻就不回', async (mode) => {
  const clk = frameClock();
  const top = makeTop(clk, [[760, 125]]);
  const frame = makeFrame(top, clk, 0);
  await settleAll([top, frame]);
  const topHandle = frame.win.top;
  const sid = (c) => c.repeat(32);
  const sidMsg = (s, n = 1) => ({ imtLite: 'frame-sid', v: 1, sid: s, n });
  const idle = (label) => {
    assert.equal(booted(frame), false, label);
    assert.equal(frame.requests.length, 0, label);
    assert.equal(frame.clock.timers.size, 0, label);
  };
  // 1) 網頁自己從最上層發的假 sid：查不到紀錄
  frame.win.fire('message', { data: sidMsg(sid('a')), source: topHandle, origin: 'https://example.com' });
  idle('查不到紀錄的 sid');
  // 2) 紀錄存在但來源不是這個框架的最上層（別的網站的分頁）
  top.gmStore[`webFrameSess:${sid('b')}`] = JSON.stringify({ origin: 'https://other.example', on: true, mode: 'dual', seq: 1, ts: FRAME_T0 });
  frame.win.fire('message', { data: sidMsg(sid('b')), source: topHandle, origin: 'https://example.com' });
  idle('別的來源的紀錄');
  // 3) 紀錄對、但訊息不是最上層視窗送的（別的框架、別的視窗）
  top.gmStore[`webFrameSess:${sid('c')}`] = JSON.stringify({ origin: 'https://example.com', on: true, mode: 'dual', seq: 1, ts: FRAME_T0 });
  frame.win.fire('message', { data: sidMsg(sid('c')), source: { postMessage() {} }, origin: 'https://example.com' });
  frame.win.fire('message', { data: sidMsg(sid('c')), source: null, origin: 'https://example.com' });
  idle('不是最上層送的');
  // 4) 訊息的 origin 和 ancestorOrigins 的最上層不同
  frame.win.fire('message', { data: sidMsg(sid('c')), source: topHandle, origin: 'https://other.example' });
  idle('origin 對不上');
  // 5) 紀錄關著、過期、格式不對、序號超出範圍
  top.gmStore[`webFrameSess:${sid('d')}`] = JSON.stringify({ origin: 'https://example.com', on: false, mode: 'dual', seq: 1, ts: FRAME_T0 });
  top.gmStore[`webFrameSess:${sid('e')}`] = JSON.stringify({ origin: 'https://example.com', on: true, mode: 'dual', seq: 1, ts: FRAME_T0 - 121 * 1000 });
  for (const s of [sid('d'), sid('e')]) frame.win.fire('message', { data: sidMsg(s), source: topHandle, origin: 'https://example.com' });
  frame.win.fire('message', { data: sidMsg(sid('c'), 7), source: topHandle, origin: 'https://example.com' });
  frame.win.fire('message', { data: sidMsg('../token'), source: topHandle, origin: 'https://example.com' });
  frame.win.fire('message', { data: { imtLite: 'frame-sid', sid: sid('c'), n: 1 }, source: topHandle, origin: 'https://example.com' });
  frame.win.fire('message', { data: 'frame-sid', source: topHandle, origin: 'https://example.com' });
  idle('關著／過期／格式不對');
  assert.equal(frame.reads.token || 0, mode === 'snippet' ? 1 : 0, '全程沒讀通行碼（片段驗簽那 1 次除外）');

  // 最上層：沒在翻不回招呼；翻譯中也只回自己底下的框架
  const n0 = top.msgs.length;
  topHandle.postMessage(us.frameMsg('hello'), '*');
  await settleAll([top, frame]);
  assert.equal(top.msgs.length, n0 + 1, '沒在翻：不回');
  await trigger(top);
  await answerAll(top);
  await settleAll([top, frame]);
  const sids = () => top.msgs.filter((m) => m.data.imtLite === 'frame-sid').length;
  assert.equal(sids(), 1, '前提：真的框架拿到 sid');
  const sess = { sid: top.msgs.find((m) => m.data.imtLite === 'frame-sid').data.sid };   // 儲存裡還有上面放的假紀錄，從訊息拿真的 sid
  const got = [];
  const stranger = { top: {}, closed: false, postMessage: (d) => got.push(d) };          // 別的分頁的視窗
  const self = { top: top.win, closed: false, postMessage: (d) => got.push(d) };
  top.win.fire('message', { data: { imtLite: 'frame-hello', v: 1 }, source: stranger, origin: 'https://evil.example' });
  top.win.fire('message', { data: { imtLite: 'frame-hello', v: 1 }, source: top.win, origin: 'https://example.com' });   // 網頁對自己發
  top.win.fire('message', { data: { imtLite: 'frame-hello', v: 1 }, source: null, origin: 'https://example.com' });
  top.win.fire('message', { data: { imtLite: 'frame-hello', v: 1 }, source: { ...self, closed: true }, origin: 'https://x.example' });
  top.win.fire('message', { data: { imtLite: 'frame-hello' }, source: self, origin: 'https://x.example' });
  top.win.fire('message', { data: { imtLite: 'frame-sid', v: 1, sid: sess.sid, n: 1 }, source: self, origin: 'https://x.example' });
  await settleAll([top, frame]);
  assert.deepEqual(got, [], '不是自己底下的框架、格式不對：都不回');
  assert.equal(sids(), 1);
  // 真的框架啟動後，假訊息也不能把它帶去別的工作階段
  await serveFrames(top, [frame]);
  assert.ok(nextTr(byId(frame, 'fp1')));
  frame.win.fire('message', { data: sidMsg(sid('b')), source: topHandle, origin: 'https://example.com' });
  frame.win.fire('message', { data: sidMsg(sid('c')), source: { postMessage() {} }, origin: 'https://example.com' });
  await frameTicks(top, [frame]);
  assert.ok(nextTr(byId(frame, 'fp1')), '照舊跟著原本的工作階段');
  assert.equal(statOf(top, sess.sid, 1).st, 'on');
  // 另一個框架拿同一個序號來佔（偽造的 sid 訊息）：同一個序號同時只有一個在翻
  const thief = makeFrame(top, clk, null, { href: 'https://thief.example.net/x' });
  thief.win.fire('message', { data: sidMsg(sess.sid, 1), source: thief.win.top, origin: 'https://example.com' });
  await serveFrames(top, [frame, thief]);
  await frameTicks(top, [frame, thief]);
  await serveFrames(top, [frame, thief]);
  const active = [frame, thief].filter((f) => nextTr(byId(f, 'fp1')));
  assert.equal(active.length, 1, '序號 1 只有一個框架留著譯文');
  assert.deepEqual(frame.by('web-frame').filter((d) => d.follow === false).map((d) => d.why), ['replaced']);
  msgsClean(top);
  for (const f of [top, frame, thief]) assert.deepEqual(f.by('web-error'), []);
});

frameTest('0.15.6 框架字數預算：每個序號每一輪 2 萬字，超過就停在已翻的部分、回報給最上層（懸浮球提示「部分內嵌區塊沒翻完」）；同一個序號換了文件接著算；框架讀不到伺服器也回報', async (mode) => {
  const clk = frameClock();
  const top = makeTop(clk, [[760, 125], [300, 150]]);
  const para = 'word '.repeat(240).trim();   // 約 1200 字
  const lines = Array.from({ length: 30 }, (_, i) => `${i} ${para}`);
  const frame = makeFrame(top, clk, 0, { lines });
  await trigger(top);
  await answerAll(top);
  await serveFrames(top, [frame]);
  frame.ioFire();   // 其餘段落捲進可視範圍
  await serveFrames(top, [frame]);
  const sess = sessOf(top);
  const st = statOf(top, sess.sid, 1);
  assert.equal(st.st, 'paused');
  assert.ok(st.used > 20000 && st.used < 20000 + 6000, `累計 ${st.used}：超過 2 萬字的那一批送完就停`);
  const done = lines.filter((_, i) => nextTr(byId(frame, `fp${i + 1}`))).length;
  assert.ok(done > 0 && done < 30, `停在已翻的部分（${done}／30）`);
  assert.deepEqual(frame.by('web-budget').map((d) => d.paused), [true]);
  const sent = frame.syncs().length;
  await frameTicks(top, [frame]);
  await serveFrames(top, [frame]);
  assert.equal(frame.syncs().length, sent, '停下後不再送');
  // 最上層每 5 秒看一次：提示一次（只有序號與狀態）
  assert.equal(bubbleText(top), '');
  await topBeat(top, [frame]);
  assert.equal(bubbleText(top), 'Some embedded sections were not fully translated.');
  assert.deepEqual(top.by('web-frame').filter((d) => d.st).map((d) => [d.n, d.st, d.code]), [[1, 'paused', '']]);
  await topBeat(top, [frame]);
  assert.equal(top.by('web-frame').filter((d) => d.st).length, 1, '同一輪只提示一次');
  // 同一個序號換了文件（框架自己換頁＝新的腳本實例）：接著算，不會重新拿到 2 萬字
  const next = makeFrame(top, clk, 0, { lines: ['Fresh document after navigation here'], handle: frame.win.handle });
  await settleAll([top, frame, next]);
  assert.deepEqual(top.msgs.filter((m) => m.data.imtLite === 'frame-sid').slice(-1)[0].data.n, 1, '同一個 <iframe> 拿回同一個序號');
  await serveFrames(top, [next]);
  assert.equal(booted(next), true);
  assert.equal(next.syncs().length, 0, '預算已用完：新文件不送');
  assert.equal(statOf(top, sess.sid, 1).st, 'paused');
  assert.ok(statOf(top, sess.sid, 1).used >= st.used);

  // 第二個框架沒配對到伺服器的回應（設定讀不到）：回報 halted，不每秒重試
  const bad = makeFrame(top, clk, 1, { href: 'https://bad.example.net/x' });
  await settleAll([top, bad]);
  assert.equal(booted(bad), true);
  for (const r of settingsReqs(bad)) reply(r, 403, { error: { code: 'FORBIDDEN', message: 'x' } });
  await settleAll([top, bad]);
  assert.equal(statOf(top, sess.sid, 2).st, 'halted');
  assert.equal(bad.clock.timers.size, 0, '不重試、不輪詢');
  assert.equal(settingsReqs(bad).length, 1);
  noLeak(top, para);
  for (const f of [top, frame, next, bad]) assert.deepEqual(f.by('web-error'), []);
});

frameTest('0.15.6 非框架行為不變：沒有框架的網頁翻譯時不產生 sid、不寫框架紀錄、不發訊息；開新工作階段時清掉超過 1 天的舊紀錄；晚載入的框架打招呼就直接開始', async (mode) => {
  const clk = frameClock();
  const plain = makeEnv({ gmStore: paired(), page: articlePage, now: clk.now });
  await trigger(plain);
  await answerAll(plain);
  plain.clock.runTimers(5000);
  click(plain);
  await settle(plain);
  plain.win.fire('pagehide', {});
  assert.deepEqual(frameKeys(plain.gmStore), [], '沒有框架：不寫任何框架紀錄');
  assert.deepEqual(plain.msgs, []);
  assert.deepEqual(plain.by('web-frame'), []);

  // 舊紀錄：2 天前的工作階段留下的（分頁當掉、沒清到）；另一個還在更新的不清
  const old = 'f'.repeat(32);
  const alive = 'e'.repeat(32);
  const gmStore = paired({
    webFrameIdx: JSON.stringify([{ sid: old, ts: FRAME_T0 - 2 * 86400000 }, { sid: alive, ts: FRAME_T0 - 2 * 86400000 }]),
    [`webFrameSess:${old}`]: JSON.stringify({ origin: 'https://old.example', on: true, mode: 'dual', seq: 3, ts: FRAME_T0 - 2 * 86400000 }),
    [`webFrameStat:${old}:2`]: JSON.stringify({ id: 'x'.repeat(32), st: 'on', code: '', used: 5, ts: 1 }),
    [`webFrameSess:${alive}`]: JSON.stringify({ origin: 'https://alive.example', on: true, mode: 'dual', seq: 9, ts: FRAME_T0 - 1000 }),
  });
  const top = makeTop(clk, [[760, 125]], { gmStore });
  await trigger(top);
  await answerAll(top);
  assert.ok(gmStore[`webFrameSess:${old}`] !== '', '還沒有框架打招呼：不動儲存');
  // 晚載入的框架：最上層已經在翻 → 一打招呼就拿到 sid、直接開始
  const late = makeFrame(top, clk, 0);
  await settleAll([top, late]);
  assert.equal(booted(late), true);
  await serveFrames(top, [late]);
  assert.ok(nextTr(byId(late, 'fp1')), '晚載入的框架直接開始');
  assert.equal(gmStore[`webFrameSess:${old}`], '', '超過 1 天的舊紀錄清掉');
  assert.equal(gmStore[`webFrameStat:${old}:2`], '');
  assert.ok(gmStore[`webFrameSess:${alive}`] !== '', '還在更新的工作階段不清');
  const sid = sessOf({ gmStore: Object.fromEntries(Object.entries(gmStore).filter(([k]) => !k.includes(alive))) }).sid;
  assert.deepEqual(JSON.parse(gmStore.webFrameIdx).map((e) => e.sid).sort(), [alive, sid].sort());
  for (const f of [plain, top, late]) assert.deepEqual(f.by('web-error'), []);
});

test('0.15.6 框架由覆蓋版啟動（外層交來 host.frame）：照樣只啟動網頁翻譯、回報 bootOk；host 沒帶 frame（或格式不對）就什麼都不做', async () => {
  const clk = frameClock();
  const top = makeTop(clk, [[760, 125]]);
  const sid = '1'.repeat(32);
  top.gmStore[`webFrameSess:${sid}`] = JSON.stringify({ origin: 'https://example.com', on: true, mode: 'translation', seq: 1, ts: FRAME_T0 });
  const calls = [];
  const hostOf = (frame) => ({ isOverride: true, bootOk: (v) => calls.push(v), onRuntimeTeardown() {}, notifyPlayerOpen: () => calls.push('check'), frame });
  const mk = (frame) => makeEnv({
    href: 'https://widgets.example.net/embed', gmStore: top.gmStore, page: frameDoc(), now: clk.now, size: { w: 300, h: 150 },
    parent: { env: top, el: top.dom.refs.frames[0] }, host: hostOf(frame),
  });
  for (const bad of [undefined, null, {}, { sid: 'x', n: 1, origin: 'https://example.com' }, { sid, n: 0, origin: 'https://example.com' }, { sid, n: 1, origin: 'javascript:1' }]) {
    const f = mk(bad);
    await settleAll([top, f]);
    assert.deepEqual(f.by('web-init'), [], '沒有合格的 frame：不啟動');
    assert.equal(f.requests.length, 0);
    assert.equal(f.clock.timers.size, 0);
  }
  assert.deepEqual(calls, []);
  const f = mk({ sid, n: 2, origin: 'https://example.com' });
  await settleAll([top, f]);
  assert.deepEqual(calls.filter((c) => c !== 'check'), [BUILTIN], 'bootOk 照常回報');
  await serveFrames(top, [f], TRANSLATION(), markEcho);
  assert.deepEqual(textsUnder(byId(f, 'fp1')), ['譯:Pledged towards charity today'], '顯示方式照最上層紀錄的（僅譯文）');
  assert.equal(statOf(top, sid, 2).st, 'on');
  assert.equal(ballHost(f), null);
  assert.equal(f.menu.length, 0);
  assert.deepEqual(f.by('web-error'), []);
});

// ---------------------------------------------------------------------------
// 0.15.7：圖示字型的連字（Material Icons 的 <i class="material-icons">search</i>：字是圖示名稱，翻掉圖示就壞了）
// ---------------------------------------------------------------------------

function iconPage(h, dom) {
  dom.html.setAttribute('lang', 'en');
  const icon = (font) => ({ css: { fontFamily: font } });
  dom.body.appendChild(h('main', {},
    h('h1', {}, 'Game catalog and news'),
    // 真實例子（capcom-games.com 的搜尋鈕）：整個鈕只有一個圖示
    h('div', { id: 'sbtn', class: 'search-btn-ic' }, h('i', { id: 'ico', class: 'material-icons SearchKeywordClick' }, 'search')),
    h('p', { id: 'plain' }, 'search'),                                                       // 旁邊正常的英文字樣
    h('button', { id: 'back' }, h('span', { id: 'sym', class: 'material-symbols-outlined' }, 'arrow_back'), ' Back to list'),
    h('p', { id: 'famOnly' }, h('span', { id: 'famIcon', ...icon('"Material Icons"') }, 'menu')),          // 沒有 class，字型命中
    h('p', { id: 'mix' }, h('i', { id: 'moon', ...icon('icomoon, sans-serif') }, 'cart'), ' Shopping cart items'),
    h('p', { id: 'faOnly' }, h('span', { id: 'fa', ...icon("'Font Awesome 6 Free'") }, 'bars')),
    // 不該誤傷
    h('p', { id: 'normal', ...icon('Roboto, "Material Icons"') }, 'home'),                                // 圖示字型不是第一個字族
    h('div', { id: 'wrap', class: 'material-icons' }, h('span', { id: 'inner', ...icon('Roboto') }, 'Normal words inside')),   // 祖先有圖示 class，字不是它直接帶的
    h('p', { id: 'long', ...icon('"Material Icons"') }, 'This sentence is far longer than any icon name could be'),
    h('p', { id: 'punct', ...icon('Ionicons') }, 'Hello, world!'),
  ));
}
const ICON_SENT = ['Back to list', 'Game catalog and news', 'Hello, world!', 'Normal words inside', 'Shopping cart items',
  'This sentence is far longer than any icon name could be', 'home', 'search'];

for (const mode of ['translation', 'dual']) {
  test(`0.15.7 圖示字型（${mode}）：material-icons／material-symbols 的圖示名稱不送翻、不換字（整段只有圖示的記成略過）；同段的其他字照翻；font-family 命中也一樣；旁邊正常的 search、長句、有標點的字、子元素裡的字照翻`, async () => {
    const env = makeEnv({ gmStore: paired(), page: iconPage });
    const before = pageSnap(env);
    const fn = mode === 'translation' ? markEcho : echo;
    await trigger(env, (mode === 'translation' ? TRANSLATION : SETTINGS)({ webpage: { immediateChars: 99999 } }));
    await answerAll(env, fn);
    assert.deepEqual(sentItems(env).map((it) => stripMarks(it.text)).sort(), ICON_SENT, '圖示名稱（search／arrow_back／menu／cart／bars）都沒送');
    assert.ok(!JSON.stringify(env.syncs().map((r) => r.body)).includes('arrow_back'));
    // 圖示元素的字原封不動
    for (const [id, name] of [['ico', 'search'], ['sym', 'arrow_back'], ['famIcon', 'menu'], ['moon', 'cart'], ['fa', 'bars']]) {
      assert.deepEqual(textsUnder(byId(env, id)), [name], `${id}：圖示名稱不換字`);
      assert.equal(trOf(byId(env, id)), null, `${id}：圖示裡不插譯文`);
    }
    for (const id of ['sbtn', 'famOnly', 'faOnly']) {
      assert.equal(nextTr(byId(env, id)), null, `${id}：只有圖示的段落不插譯文`);
      assert.equal(trOf(byId(env, id)), null);
    }
    // 整段只有圖示：記成略過（web-scan 只有數量）
    const scan = env.by('web-scan')[0];
    assert.equal(scan.skipped, 3, '只有圖示的 3 段算進 skipped');
    // 同段的其他字照翻、正常的字照翻
    if (mode === 'translation') {
      assert.deepEqual(textsUnder(byId(env, 'back')), ['arrow_back', ' 譯:Back to list']);
      assert.deepEqual(textsUnder(byId(env, 'mix')), ['cart', ' 譯:Shopping cart items']);
      assert.deepEqual(textsUnder(byId(env, 'plain')), ['譯:search'], '正常的 search 照翻');
      assert.deepEqual(textsUnder(byId(env, 'normal')), ['譯:home']);
      assert.deepEqual(textsUnder(byId(env, 'inner')), ['譯:Normal words inside']);
      assert.deepEqual(textsUnder(byId(env, 'long')), ['譯:This sentence is far longer than any icon name could be']);
      assert.deepEqual(textsUnder(byId(env, 'punct')), ['譯:Hello, world!']);
    } else {
      assert.equal(trOf(byId(env, 'back')).textContent, '譯:Back to list');
      assert.equal(nextTr(byId(env, 'mix')).textContent, '譯:Shopping cart items');
      assert.equal(nextTr(byId(env, 'plain')).textContent, '譯:search', '正常的 search 照翻');
      assert.equal(nextTr(byId(env, 'normal')).textContent, '譯:home');
      assert.equal(nextTr(byId(env, 'long')).textContent, '譯:This sentence is far longer than any icon name could be');
      assert.equal(nextTr(byId(env, 'punct')).textContent, '譯:Hello, world!');
      assert.ok(deepPage(env).includes('譯:Normal words inside'));
    }
    await quiet(env, '圖示字型');
    click(env);   // 還原
    await settle(env);
    assert.equal(pageSnap(env), before, '還原後和觸發前完全相同');
    noLeak(env, 'arrow_back', 'Shopping cart items');
    assert.deepEqual(env.by('web-error'), []);
  });
}

test('0.15.7 圖示字型（動態）：之後才加進來的圖示鈕也不翻；圖示換了名字（網站自己改）不會被當成新原文送出', async () => {
  const env = makeEnv({ gmStore: paired(), page: iconPage });
  await trigger(env, TRANSLATION({ webpage: { immediateChars: 99999 } }));
  await answerAll(env, markEcho);
  const n = env.syncs().length;
  const main = env.dom.body.children.find((c) => c.tagName === 'MAIN');
  const btn = env.h('div', { id: 'late' }, env.h('i', { id: 'lateIcon', class: 'material-icons' }, 'favorite'));
  main.appendChild(btn);
  await settle(env);
  env.ioFire();
  await settle(env);
  byId(env, 'ico').childNodes[0].nodeValue = 'close';   // 搜尋鈕變成關閉鈕
  await settle(env);
  env.ioFire();
  await settle(env);
  assert.equal(env.syncs().length, n, '圖示都不送');
  assert.deepEqual(textsUnder(byId(env, 'lateIcon')), ['favorite']);
  assert.deepEqual(textsUnder(byId(env, 'ico')), ['close']);
  assert.deepEqual(env.by('web-error'), []);
});

// ---------------------------------------------------------------------------
// 0.15.8：帶標記的段落多帶 keep（不可留空的格號；plans/imt-lite-web-marks-keep.md A3）
// 真機：en.wikipedia.org/wiki/Bicycle_brake 導言 `A <b>bicycle brake</b> reduces…`，模型把名稱放進冠詞那格、粗體那格留空
// ---------------------------------------------------------------------------

function keepPage(h, dom) {
  dom.html.setAttribute('lang', 'en');
  dom.body.appendChild(h('main', {},
    h('p', { id: 'w' }, 'A ', h('b', {}, 'bicycle brake'), ' reduces the speed of a bicycle.'),
    h('p', { id: 'l' }, 'Read the ', h('a', { href: '/s' }, 'full story'), ' of the ', h('i', {}, 'new model'), ' right now'),
    h('p', { id: 'long' }, 'This long warning text has many words ', h('a', { href: '/d' }, 'details')),
    h('p', { id: 'br' }, 'First line', h('br', {}), 'second line'),
    h('p', { id: 'deep' }, h('span', {}, h('b', {}, 'An')), ' apple'),
    h('p', { id: 'one' }, 'Only one text node here'),
    h('p', { id: 'n' }, 'Both ⟦y⟧ and 〚z〛 ', h('b', {}, 'appear here')),
    h('p', { id: 'ref' }, 'The ', h('a', { href: '/m' }, 'Model Y'), ' became the top seller.', h('sup', {}, '[27]'), ' It passed ', h('b', {}, '1,000,000'), ' units sold worldwide.'),
  ));
}
const hasKey = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

test('0.15.8 keep：帶標記的 item 多帶 keep（1 起算的格號）——連結／粗體裡的格、長句與有句尾標點的格在裡面，段落直屬的短虛詞格不在；全部可丟時是空陣列；純文字與逐節點的 item 沒有 keep 鍵', async () => {
  const env = makeEnv({ gmStore: paired(), page: keepPage });
  await trigger(env, TRANSLATION({ webpage: { immediateChars: 99999, inlineReorder: false } }));   // 0.15.22：有兩個以上行內元素的段落預設改走行內重排；這裡驗的是現行格式（總開關關著時 payload 和以前逐字相同）
  const first = env.live();
  const items = first.flatMap((r) => r.body.items);
  const by = (re) => items.find((it) => re.test(it.text));
  assert.deepEqual(by(/bicycle brake/), {
    id: by(/bicycle brake/).id, text: `${MK(1, 'A')} ${MK(2, 'bicycle brake')} ${MK(3, 'reduces the speed of a bicycle.')}`, marks: 3, keep: [2, 3],
  }, '冠詞那格可丟；粗體裡的名稱、有句點的那格不可空');
  assert.deepEqual([by(/full story/).marks, by(/full story/).keep], [5, [2, 4]], '連結與斜體裡的格；Read the／of the／right now 是段落直屬的短片段');
  assert.deepEqual([by(/long warning/).marks, by(/long warning/).keep], [2, [1, 2]], '超過 4 個詞的直屬文字是實質內容');
  assert.deepEqual([by(/First line/).marks, by(/First line/).keep], [2, []], '兩格都可丟：空陣列（鍵還是帶著）');
  assert.ok(hasKey(by(/First line/), 'keep'));
  assert.deepEqual([by(/apple/).marks, by(/apple/).keep], [2, [1]], '行內元素裡（不管幾層）的短字也不可空');
  assert.deepEqual(by(/Only one/), { id: by(/Only one/).id, text: 'Only one text node here' }, '純文字：沒有 marks、沒有 keep');
  // 0.15.9：原文沒有字母的格（[27]、1,000,000）就算在行內元素裡也不列進 keep——套用時本來就不要求這種格非空，伺服器不能比腳本嚴
  assert.deepEqual([by(/Model Y/).marks, by(/Model Y/).keep], [7, [2, 3, 7]], 'The、It passed 可丟；[27] 與 1,000,000 沒有字母');
  const nodes = items.filter((it) => /Both|appear/.test(it.text));
  assert.equal(nodes.length, 2);
  // 0.15.11：逐節點時段落直屬的短片段多帶 frag:true（可以留空），粗體裡的字不帶
  assert.deepEqual(nodes.map((it) => Object.keys(it).sort()), [['frag', 'id', 'text'], ['id', 'text']], '逐節點（跳脫不了）：沒有 marks、沒有 keep');
  // keep 的格式：伺服器只收 1..marks、由小到大、不重複的整數；沒有 marks 就不能帶。frag：只有不帶 marks 的、值只能是 true
  for (const it of items) { keepShape(it); fragShape(it); }
  // 送出的 keep 和套用時驗的是同一個判斷：不在 keep 裡的格留空 → 合格、照套；keep 裡的格留空 → 不合格、改逐節點（逐節點不帶 keep）
  const lid = by(/full story/).id;
  const emptied = (it, drop) => it.text.replace(/⟦(\d+)⟧([\s\S]*?)⟦\/\1⟧/g, (m, n, s) => MK(n, drop(Number(n)) ? '' : `譯:${s}`));
  for (const r of first) {
    reply(r, 200, {
      items: r.body.items.map((it) => {
        if (!it.marks) return { id: it.id, text: `譯:${it.text}` };
        if (it.id === lid) return { id: it.id, text: emptied(it, (n) => n === 2) };              // 連結那格空了
        if (!it.keep.length) return { id: it.id, text: emptied(it, () => false) };
        return { id: it.id, text: emptied(it, (n) => !it.keep.includes(n)) };                    // 可丟的格全部留空
      }),
    });
  }
  await settle(env);
  assert.deepEqual(textsUnder(byId(env, 'w')).map((s) => s.trim()), ['', '譯:bicycle brake', '譯:reduces the speed of a bicycle.'], '冠詞清掉、不留「A 自行車煞車」');
  assert.deepEqual(textsUnder(byId(env, 'deep')).map((s) => s.trim()), ['譯:An', '']);
  assert.deepEqual(textsUnder(byId(env, 'long')).map((s) => s.trim()), ['譯:This long warning text has many words', '譯:details']);
  assert.equal(env.by('web-mark').reduce((n, d) => n + d.fail, 0), 1, '只有連結那格空了的那一段不合格');
  const retry = env.live();
  assert.equal(retry.length, 1);
  assert.deepEqual(retry[0].body.items, ['Read the', 'full story', 'of the', 'new model', 'right now'].map((text, i) => (i % 2 ? { id: `${lid}.${i}`, text } : { id: `${lid}.${i}`, text, frag: true })),
    '逐節點：id 與 text；段落直屬的短片段（Read the／of the／right now）另帶 frag（0.15.11），連結與斜體裡的不帶');
  reply(retry[0], 200, markEcho(retry[0]));
  await settle(env);
  assert.deepEqual(textsUnder(byId(env, 'l')).map((s) => s.trim()), ['譯:Read the', '譯:full story', '譯:of the', '譯:new model', '譯:right now']);
  onlyTextSent(env, '/s', '/d');
  // 和伺服器的請求驗證對得上（webpage.js：keep 只能跟著 marks、1..marks、由小到大；不合法會 400），而且 keep 原樣留著
  const { validateWebpageRequest } = require('../webpage.js');
  for (const r of env.syncs()) {
    const body = JSON.parse(JSON.stringify(r.body));
    assert.deepEqual(validateWebpageRequest(body).items.map((it) => it.keep), body.items.map((it) => it.keep));
  }
  assert.deepEqual(env.by('web-error'), []);
});

test('0.15.8 keep：雙語模式整段送純文字，沒有任何 item 帶 marks 或 keep', async () => {
  const env = makeEnv({ gmStore: paired(), page: keepPage });
  await trigger(env, SETTINGS({ webpage: { immediateChars: 99999 } }));
  const items = env.live().flatMap((r) => r.body.items);
  assert.ok(items.some((it) => it.text === 'A bicycle brake reduces the speed of a bicycle.'));
  for (const it of items) assert.deepEqual(Object.keys(it).sort(), ['id', 'text'], it.text);
  await answerAll(env, echo);
  assert.deepEqual(env.by('web-error'), []);
});

test('0.15.8 keep：對照表不跨 keep 共用——同樣的帶標記文字、結構不同（不可空的格不同）要另外送；結構相同的照舊立即重現不發請求；還原再點都從對照表重現', async () => {
  const page = (h, dom) => {
    dom.html.setAttribute('lang', 'en');
    dom.body.appendChild(h('main', { id: 'm' }, h('p', { id: 'p1' }, h('b', {}, 'Open'), ' ', h('b', {}, 'the menu'))));
  };
  const env = makeEnv({ gmStore: paired(), page });
  await trigger(env, TRANSLATION({ webpage: { immediateChars: 99999, inlineReorder: false } }));   // 0.15.22：有兩個以上行內元素的段落預設改走行內重排；這裡驗的是現行格式（總開關關著時 payload 和以前逐字相同）
  const TEXT = `${MK(1, 'Open')} ${MK(2, 'the menu')}`;
  assert.deepEqual(sentItems(env).map((it) => [it.text, it.marks, it.keep]), [[TEXT, 2, [1, 2]]]);
  await answerAll(env, markEcho);
  assert.deepEqual(textsUnder(byId(env, 'p1')).map((s) => s.trim()).filter(Boolean), ['譯:Open', '譯:the menu']);
  const n = env.syncs().length;
  // 同樣的文字、兩格都是段落直屬（都可丟）：keep 不同 → 不拿前一段的譯文，另外送
  const p2 = env.h('p', { id: 'p2' }, 'Open', env.h('br', {}), 'the menu');
  byId(env, 'm').appendChild(p2);
  await settle(env);
  env.ioFire();
  await settle(env);
  assert.equal(env.syncs().length, n + 1, '結構不同：另外送一次');
  const again = env.syncs()[n].body.items;
  assert.deepEqual(again.map((it) => [it.text, it.marks, it.keep]), [[TEXT, 2, []]], '文字與標記數一樣、keep 不同');
  assert.deepEqual(textsUnder(p2), ['Open', 'the menu'], '還沒回來：不拿別的結構的譯文');
  await answerAll(env, (rec) => ({ items: rec.body.items.map((it) => ({ id: it.id, text: `${MK(1, '打開')}${MK(2, '選單')}` })) }));
  assert.deepEqual(textsUnder(p2), ['打開', '選單']);
  // 結構和第一段相同：對照表立即重現、不發請求
  const p3 = env.h('p', { id: 'p3' }, env.h('b', {}, 'Open'), ' ', env.h('b', {}, 'the menu'));
  byId(env, 'm').appendChild(p3);
  await settle(env);
  env.ioFire();
  await settle(env);
  assert.equal(env.syncs().length, n + 1, '同文字、同 keep：不發請求');
  assert.deepEqual(textsUnder(p3).map((s) => s.trim()).filter(Boolean), ['譯:Open', '譯:the menu']);
  // 還原再點：各自從自己的鍵重現
  click(env);
  await settle(env);
  assert.deepEqual(textsUnder(p2), ['Open', 'the menu']);
  click(env);
  await settle(env);
  assert.equal(env.syncs().length, n + 1, '還原再點不重送');
  assert.deepEqual(textsUnder(byId(env, 'p1')).map((s) => s.trim()).filter(Boolean), ['譯:Open', '譯:the menu']);
  assert.deepEqual(textsUnder(p2), ['打開', '選單']);
  assert.deepEqual(env.by('web-error'), []);
});

// ---------------------------------------------------------------------------
// 0.15.11：逐節點退路的片段帶 frag（plans/imt-lite-web-frag-empty.md）
// 真機：en.wikipedia.org/wiki/Electric_car 一段退到逐節點，「The」模型回空字串 → 伺服器整批 SCHEMA_MISMATCH → 整段維持英文
// ---------------------------------------------------------------------------

const webpageServer = require('../webpage.js');
// 伺服器替身（照真的規則）：請求先過 validateWebpageRequest，「模型」的輸出再過 makeWebpageValidator；
// 不合格回 502 SCHEMA_MISMATCH（真的伺服器就是這樣整批失敗）。回 true＝這批有回譯文
function serverLike(rec, modelText) {
  const req = webpageServer.validateWebpageRequest(JSON.parse(JSON.stringify(rec.body)));
  const items = req.items.map((it) => ({ id: it.id, text: modelText(it) }));
  try {
    webpageServer.makeWebpageValidator(req.items)({ items });
  } catch (_) {
    reply(rec, 502, { error: { code: 'SCHEMA_MISMATCH', message: 'x' } });
    return false;
  }
  reply(rec, 200, { items });
  return true;
}
// 帶標記的那一輪一律退回（fallback:true）：段落改成逐節點各自送
const markFallback = (rec) => ({ items: rec.body.items.map((it) => (it.marks ? { id: it.id, text: it.text, fallback: true } : { id: it.id, text: `譯:${it.text}` })) });
function fragPage(h, dom) {
  dom.html.setAttribute('lang', 'en');
  dom.body.appendChild(h('main', { id: 'm' },
    h('p', { id: 'd' }, 'Do not ', h('a', { href: '/x' }, 'delete files')),
    h('p', { id: 'b' }, 'A ', h('a', { href: '/b' }, 'blood type')),
    h('p', { id: 'ref' }, 'The ', h('a', { href: '/m' }, 'Model Y'), ' became the top seller.', h('sup', {}, '[27]'), ' It passed ', h('b', {}, 'An'), ' of the ', h('i', {}, 'electric cars')),
    h('p', { id: 'one' }, 'Read more'),
  ));
}

test('0.15.11 frag：逐節點請求裡只有段落直屬的短片段帶 frag:true（連結／粗體裡的字、有句尾標點的不帶；帶標記與整段純文字的 item 不帶）；帶 frag 的片段模型回空 → 伺服器不再整批失敗，那個節點保留原文、同段其他片段照寫', async () => {
  const env = makeEnv({ gmStore: paired(), page: fragPage });
  await trigger(env, TRANSLATION({ webpage: { immediateChars: 99999, inlineReorder: false } }));   // 0.15.22：有兩個以上行內元素的段落預設改走行內重排；這裡驗的是現行格式（總開關關著時 payload 和以前逐字相同）
  // 第一輪：帶標記的段落與整段純文字——沒有任何 item 帶 frag
  const first = env.live();
  const firstItems = first.flatMap((r) => r.body.items);
  assert.equal(firstItems.filter((it) => it.marks).length, 3);
  assert.deepEqual(firstItems.find((it) => it.text === 'Read more'), { id: firstItems.find((it) => it.text === 'Read more').id, text: 'Read more' }, '整段純文字（就算很短）不帶 frag');
  for (const it of firstItems) assert.ok(!hasKey(it, 'frag'), `第一輪不該帶 frag：${it.text}`);
  for (const r of first) reply(r, 200, markFallback(r));
  await settle(env);
  // 第二輪：逐節點。攔到的是實際送出的 payload
  const second = env.live();
  assert.ok(second.length >= 1);
  const nodes = second.flatMap((r) => r.body.items);
  const fragOf = (text) => { const it = nodes.find((x) => x.text === text); assert.ok(it, `沒送：${text}`); return hasKey(it, 'frag') ? it.frag : undefined; };
  for (const text of ['Do not', 'A', 'The', 'It passed', 'of the']) assert.equal(fragOf(text), true, `段落直屬的短片段要帶 frag：${text}`);
  for (const text of ['delete files', 'blood type', 'Model Y', 'An', 'electric cars']) assert.equal(fragOf(text), undefined, `連結／粗體／斜體裡的字不帶：${text}`);
  assert.equal(fragOf('became the top seller.'), undefined, '有句尾標點的是實質內容，不帶');
  assert.ok(!nodes.some((it) => it.text === '[27]'), '沒有字母的節點照舊不送');
  for (const it of nodes) {
    assert.ok(!hasKey(it, 'marks') && !hasKey(it, 'keep'));
    assert.deepEqual(Object.keys(it).filter((k) => k !== 'frag').sort(), ['id', 'text'], '逐節點：id、text，可空的片段另帶 frag');
    fragShape(it);
  }
  // 「模型」對虛詞回空字串（The、A、of the、Do not）：真的伺服器規則下，帶 frag 的空結果合格、整批不失敗
  const empties = new Set(['Do not', 'A', 'The', 'of the']);
  for (const r of second) assert.equal(serverLike(r, (it) => (empties.has(it.text) ? '' : `譯:${it.text}`)), true, '伺服器不該整批 SCHEMA_MISMATCH');
  await settle(env);
  assert.deepEqual(textsUnder(byId(env, 'd')), ['Do not ', '譯:delete files'], '回空的片段保留原文（連空白都不動），不丟字');
  assert.deepEqual(textsUnder(byId(env, 'b')), ['A ', '譯:blood type']);
  assert.deepEqual(textsUnder(byId(env, 'ref')).map((s) => s.trim()), ['The', '譯:Model Y', '譯:became the top seller.', '[27]', '譯:It passed', '譯:An', 'of the', '譯:electric cars']);
  assert.equal(env.live().length, 0);
  assert.deepEqual(env.by('web-error'), []);
  assert.ok(!env.by('web-mark').some((d) => d.nodesFail), '逐節點沒有失敗');
  onlyTextSent(env, '/x', '/b', '/m');
  // 送出的每一筆請求都通過伺服器的請求驗證，而且 frag 原樣留著
  for (const r of env.syncs()) {
    const body = JSON.parse(JSON.stringify(r.body));
    assert.deepEqual(webpageServer.validateWebpageRequest(body).items.map((it) => it.frag), body.items.map((it) => it.frag));
  }
});

test('0.15.11 frag：不可空的片段（連結裡的字）模型回空 → 伺服器照舊整批失敗（規則不變）；腳本不把它當完成', async () => {
  const page = (h, dom) => {
    dom.html.setAttribute('lang', 'en');
    dom.body.appendChild(h('main', {}, h('p', { id: 'b' }, 'A ', h('a', { href: '/b' }, 'blood type'))));
  };
  const env = makeEnv({ gmStore: paired(), page });
  await trigger(env, TRANSLATION({ webpage: { immediateChars: 99999 } }));
  for (const r of env.live()) reply(r, 200, markFallback(r));
  await settle(env);
  const live = env.live();
  assert.equal(live.length, 1);
  assert.equal(serverLike(live[0], (it) => (it.text === 'blood type' ? '' : `譯:${it.text}`)), false);
  await settle(env);
  assert.deepEqual(textsUnder(byId(env, 'b')), ['A ', 'blood type'], '整批失敗：這一段維持原文');
});

test('0.15.11 frag：對照表不跨 frag 共用——同樣的字當片段（可空、回了空字串）與當粗體裡的字（不可空）各記各的；同結構的照舊從對照表重現（空字串也算有記）、不發請求', async () => {
  const page = (h, dom) => {
    dom.html.setAttribute('lang', 'en');
    dom.body.appendChild(h('main', { id: 'm' }, h('p', { id: 'p1' }, 'A ', h('a', { href: '/b' }, 'blood type'))));
  };
  const env = makeEnv({ gmStore: paired(), page });
  await trigger(env, TRANSLATION({ webpage: { immediateChars: 99999, inlineReorder: false } }));   // 0.15.22：有兩個以上行內元素的段落預設改走行內重排；這裡驗的是現行格式（總開關關著時 payload 和以前逐字相同）
  // 帶標記的那一輪退回 → 逐節點
  const nodeRound = async () => {
    for (const r of env.live()) { assert.ok(r.body.items.every((it) => it.marks)); reply(r, 200, markFallback(r)); }
    await settle(env);
  };
  const add = async (el) => {
    byId(env, 'm').appendChild(el);
    await settle(env);
    env.ioFire();
    await settle(env);
  };
  await nodeRound();
  let live = env.live();
  assert.equal(live.length, 1);
  assert.deepEqual(live[0].body.items.map((it) => [it.text, it.frag]), [['A', true], ['blood type', undefined]]);
  reply(live[0], 200, { items: live[0].body.items.map((it) => ({ id: it.id, text: it.frag ? '' : `譯:${it.text}` })) });
  await settle(env);
  assert.deepEqual(textsUnder(byId(env, 'p1')), ['A ', '譯:blood type']);

  // 同樣的字、「A」在粗體裡（不可空）：不拿片段那一筆的空字串，另外送、不帶 frag
  const p2 = env.h('p', { id: 'p2' }, env.h('b', {}, 'A'), ' ', env.h('a', { href: '/b' }, 'blood type'));
  await add(p2);
  await nodeRound();
  live = env.live();
  assert.equal(live.length, 1, '粗體裡的「A」沒有記過：要送');
  assert.deepEqual(live[0].body.items.map((it) => [it.text, hasKey(it, 'frag')]), [['A', false], ['blood type', false]]);
  assert.deepEqual(textsUnder(p2).map((s) => s.trim()).filter(Boolean), ['A', 'blood type'], '還沒回來：不拿片段的結果');
  reply(live[0], 200, { items: live[0].body.items.map((it) => ({ id: it.id, text: it.text === 'A' ? '甲型' : `譯:${it.text}` })) });
  await settle(env);
  assert.deepEqual(textsUnder(p2).map((s) => s.trim()).filter(Boolean), ['甲型', '譯:blood type']);
  assert.deepEqual(textsUnder(byId(env, 'p1')), ['A ', '譯:blood type'], '片段那一段不受影響');

  // 和第一段同結構：逐節點全部從對照表重現（片段的空字串也算有記）→ 不發逐節點請求、保留原文
  const p3 = env.h('p', { id: 'p3' }, 'A ', env.h('a', { href: '/b' }, 'blood type'));
  await add(p3);
  await nodeRound();
  assert.equal(env.live().length, 0, '片段的空字串記在對照表裡：不重送');
  assert.deepEqual(textsUnder(p3), ['A ', '譯:blood type']);
  // 和第二段同結構：拿粗體那一筆
  const p4 = env.h('p', { id: 'p4' }, env.h('b', {}, 'A'), ' ', env.h('a', { href: '/b' }, 'blood type'));
  await add(p4);
  await nodeRound();
  assert.equal(env.live().length, 0);
  assert.deepEqual(textsUnder(p4).map((s) => s.trim()).filter(Boolean), ['甲型', '譯:blood type']);
  for (const it of sentItems(env)) fragShape(it);
  assert.deepEqual(env.by('web-error'), []);
});

// ---------------------------------------------------------------------------
// 0.15.12：框架補握手（plans/imt-lite-web-embedded.md 實作紀錄；Codex 審查 2 條）
// 1. 一開始太小的框架後來變大 → 補打一次招呼；2. 最上層的心跳中斷過 → 恢復後請框架再打一次招呼
// ---------------------------------------------------------------------------

const frameHellos = (top) => top.msgs.filter((m) => m.data.imtLite === 'frame-hello').length;
const framePings = (top) => top.msgs.filter((m) => m.data.imtLite === 'frame-ping').length;
const frameSids = (top) => top.msgs.filter((m) => m.data.imtLite === 'frame-sid').map((m) => m.data.n);
// 框架視窗換大小（i＝最上層的第幾個 <iframe>：它量到的寬高也跟著換），觸發 resize
function frameResize(top, f, w, h, i) {
  f.win.innerWidth = w;
  f.win.innerHeight = h;
  if (i !== undefined) Object.assign(top.dom.refs.frames[i].rect, { width: w, height: h });
  f.win.fire('resize');
}

frameTest('0.15.12 框架變大補握手：已載入的 0×0 框架放大（resize）→ 補打一次招呼、拿到 sid 就啟動；一直很小的不打；已打過招呼的、已啟動的 resize 不重送；連續 resize 只補一次', async (mode) => {
  const clk = frameClock();
  const top = makeTop(clk, [[0, 0], [1, 1], [300, 150]]);
  const grow = makeFrame(top, clk, 0, { href: 'https://grow.example.net/x', size: { w: 0, h: 0 } });
  const tiny = makeFrame(top, clk, 1, { href: 'https://tiny.example.net/x', size: { w: 1, h: 1 } });
  const big = makeFrame(top, clk, 2, { href: 'https://big.example.net/x' });
  const all = [grow, tiny, big];
  await settleAll([top, ...all]);
  assert.equal(frameHellos(top), 1, '只有夠大的那個打招呼');
  // 最上層還沒在翻：已打過招呼的框架 resize 不重送（最上層開始翻譯時會請它再打）
  frameResize(top, big, 320, 160, 2);
  await settleAll([top, ...all]);
  assert.equal(frameHellos(top), 1);
  assert.equal(big.clock.timers.size, 0);

  await trigger(top);
  await answerAll(top);
  await serveFrames(top, all);
  assert.deepEqual(all.map(booted), [false, false, true], '前提：太小的兩個沒啟動');
  assert.ok(nextTr(byId(big, 'fp1')));
  const n0 = frameHellos(top);
  // 已啟動的 resize 不重送；一直很小的 resize 不送、不留計時器
  frameResize(top, big, 300, 150, 2);
  frameResize(top, tiny, 2, 2, 1);
  frameResize(top, tiny, 39, 400, 1);
  await settleAll([top, ...all]);
  assert.equal(frameHellos(top), n0);
  assert.deepEqual([booted(tiny), tiny.requests.length, tiny.clock.timers.size], [false, 0, 0]);
  assert.equal(pollTimers(big), 1, '已啟動的照常每秒讀紀錄');

  // Codex 的重現：已載入的 0×0 框架放大成 300×150、觸發 resize（連續幾次）
  assert.deepEqual([booted(grow), grow.requests.length, grow.clock.timers.size], [false, 0, 0]);
  frameResize(top, grow, 150, 100, 0);
  frameResize(top, grow, 300, 150, 0);
  frameResize(top, grow, 300, 150, 0);
  await settleAll([top, ...all]);
  assert.equal(frameHellos(top), n0 + 1, '補打一次招呼（連續 resize 只一次）');
  assert.equal(booted(grow), true, '拿到 sid、讀到開著的紀錄 → 啟動');
  assert.deepEqual(top.msgs.filter((m) => m.data.imtLite === 'frame-sid').map((m) => [m.data.n, m.to]).slice(-1), [[2, 'https://grow.example.net']]);
  await serveFrames(top, all);
  assert.equal(nextTr(byId(grow, 'fp1')).textContent, '譯:Pledged towards charity today');
  assert.ok(grow.syncs().length >= 1, '框架自己送翻');
  // 啟動之後再 resize：不重送
  frameResize(top, grow, 310, 160, 0);
  await settleAll([top, ...all]);
  assert.equal(frameHellos(top), n0 + 1);
  assert.equal(top.by('web-frame').filter((d) => d.grant === true).length, 2);
  msgsClean(top);
  for (const f of [top, ...all]) assert.deepEqual(f.by('web-error'), []);
});

frameTest('0.15.12 框架變大補握手：最上層請它打招呼時剛好太小（收合中）→ 之後變大補打；最上層沒在翻時補打的招呼不會有回覆、框架照舊不啟動', async (mode) => {
  const clk = frameClock();
  const top = makeTop(clk, [[300, 150], [0, 0]]);
  const fold = makeFrame(top, clk, 0, { href: 'https://fold.example.net/x' });
  const idle = makeFrame(top, clk, 1, { href: 'https://idle.example.net/x', size: { w: 0, h: 0 } });
  await settleAll([top, fold, idle]);
  assert.equal(frameHellos(top), 1);
  // 最上層沒在翻：0×0 的框架變大 → 補打一次（沒有回覆）；之後再 resize 不重送
  frameResize(top, idle, 300, 150, 1);
  await settleAll([top, fold, idle]);
  assert.equal(frameHellos(top), 2);
  frameResize(top, idle, 320, 150, 1);
  await settleAll([top, fold, idle]);
  assert.equal(frameHellos(top), 2);
  assert.deepEqual([booted(idle), idle.requests.length, idle.clock.timers.size], [false, 0, 0], '沒在翻：什麼都不啟動');
  assert.deepEqual(frameKeys(top.gmStore), []);
  // 收合成 0×0 之後最上層才開始翻譯：ping 來的時候太小、不打
  frameResize(top, fold, 0, 0, 0);
  await settleAll([top, fold, idle]);
  assert.equal(frameHellos(top), 2, '變小不打招呼');
  await trigger(top);
  await answerAll(top);
  await serveFrames(top, [fold, idle]);
  assert.deepEqual([booted(fold), booted(idle)], [false, true]);
  const n0 = frameHellos(top);
  // 展開：補打、啟動
  frameResize(top, fold, 300, 150, 0);
  await settleAll([top, fold, idle]);
  assert.equal(frameHellos(top), n0 + 1);
  assert.equal(booted(fold), true);
  await serveFrames(top, [fold, idle]);
  assert.ok(nextTr(byId(fold, 'fp1')));
  msgsClean(top);
  for (const f of [top, fold, idle]) assert.deepEqual(f.by('web-error'), []);
});

frameTest('0.15.12 框架心跳中斷後接回：計時器晚了超過 2 分鐘、框架先讀到過期的 ts 自己還原 → 最上層恢復後補發一次 ping，框架重新跟上、照對照表重現（不重送）；心跳正常時不多發 ping', async (mode) => {
  const clk = frameClock();
  const top = makeTop(clk, [[760, 125]]);
  const frame = makeFrame(top, clk, 0);
  const before = pageSnap(frame);
  await trigger(top);
  await answerAll(top);
  await serveFrames(top, [frame]);
  assert.ok(nextTr(byId(frame, 'fp1')), '前提：框架翻好了');
  const sid = sessOf(top).sid;
  const p0 = framePings(top);
  const s0 = frameSids(top).length;
  // 心跳正常（每 30 秒寫一次 ts）：不發 ping
  for (let i = 0; i < 4; i++) {
    clk.t += 31 * 1000;
    await topBeat(top, [frame]);
    await frameTicks(top, [frame]);
  }
  assert.equal(framePings(top), p0, '心跳正常：不發 ping');
  assert.ok(nextTr(byId(frame, 'fp1')));
  // Codex 的重現：兩邊的計時器都晚了 121 秒，框架的輪詢先跑
  const sent = frame.syncs().length;
  const settings = settingsReqs(frame).length;
  clk.t += 121 * 1000;
  await frameTicks(top, [frame]);
  assert.equal(pageSnap(frame), before, '框架讀到過期的 ts：自己還原');
  assert.equal(pollTimers(frame), 0, '停止輪詢');
  // 最上層的心跳恢復：寫新的 ts，並請框架再打一次招呼
  await topBeat(top, [frame]);
  assert.equal(sessOf(top).ts, clk.t);
  assert.equal(framePings(top), p0 + 1, '心跳中斷過：補發一次 ping');
  await serveFrames(top, [frame]);
  assert.equal(nextTr(byId(frame, 'fp1')).textContent, '譯:Pledged towards charity today', '框架重新翻譯');
  assert.equal(nextTr(byId(frame, 'fp2')).textContent, '譯:Second line inside the frame');
  assert.equal(pollTimers(frame), 1, '重新每秒讀紀錄');
  assert.equal(frame.syncs().length, sent, '對照表還在：不重送');
  assert.equal(settingsReqs(frame).length, settings + 1, '重新跟上時重讀設定');
  assert.deepEqual([sessOf(top).sid, sessOf(top).seq], [sid, 1], '同一個工作階段、不是新的一輪');
  assert.deepEqual(frameSids(top).slice(s0), [1, 1, 1, 1], '回一次 sid、隔一下再送 3 次（0.15.15），都是同一個序號');
  assert.equal(statOf(top, sid, 1).st, 'on');
  assert.deepEqual(frame.by('web-frame').filter((d) => d.follow !== undefined).map((d) => (d.follow ? 'follow' : d.why)), ['follow', 'stale', 'follow']);
  // 之後心跳正常：不再發
  clk.t += 31 * 1000;
  await topBeat(top, [frame]);
  await frameTicks(top, [frame]);
  assert.equal(framePings(top), p0 + 1);
  assert.ok(nextTr(byId(frame, 'fp1')));
  msgsClean(top);
  assert.deepEqual(top.by('web-error'), []);
  assert.deepEqual(frame.by('web-error'), []);
});

frameTest('0.15.12 框架心跳中斷後接回：最上層已經顯示原文時不發 ping，框架維持還原、不會自己翻回來（不留計時器、不送請求）', async (mode) => {
  const clk = frameClock();
  const top = makeTop(clk, [[760, 125]]);
  const frame = makeFrame(top, clk, 0);
  const before = pageSnap(frame);
  await trigger(top);
  await answerAll(top);
  await serveFrames(top, [frame]);
  assert.ok(nextTr(byId(frame, 'fp1')));
  const p0 = framePings(top);
  const h0 = frameHellos(top);
  // 框架因為過期自己還原；最上層恢復之前使用者按了顯示原文
  clk.t += 121 * 1000;
  await frameTicks(top, [frame]);
  assert.equal(pageSnap(frame), before);
  const reqs = frame.requests.length;
  click(top);
  await settleAll([top, frame]);
  assert.equal(sessOf(top).on, false);
  for (let i = 0; i < 3; i++) {
    clk.t += 200 * 1000;
    await topBeat(top, [frame]);
    await frameTicks(top, [frame]);
  }
  assert.equal(framePings(top), p0, '工作階段結束了：不發 ping');
  assert.equal(frameHellos(top), h0);
  assert.equal(pageSnap(frame), before, '框架維持還原');
  assert.equal(frame.clock.timers.size, 0, '框架沒有任何計時器');
  assert.equal(frame.requests.length, reqs, '框架不送任何請求');
  // 框架視窗這時 resize：不欠招呼，不打
  frameResize(top, frame, 320, 160, 0);
  await settleAll([top, frame]);
  assert.equal(frameHellos(top), h0);
  assert.equal(pageSnap(frame), before);
  assert.deepEqual(top.by('web-error'), []);
  assert.deepEqual(frame.by('web-error'), []);
});

frameTest('0.15.15 框架讀工作階段紀錄慢一拍：收到 sid 時紀錄還沒傳到就不啟動 → 最上層隔一下重送同一個 sid，紀錄到了就啟動並翻譯', async (mode) => {
  const clk = frameClock();
  const top = makeTop(clk, [[300, 150]]);
  const lag = { ...top.gmStore };   // 框架這邊看到的儲存：配對資料有了，最上層剛寫的工作階段紀錄還沒傳到
  const frame = makeFrame(top, clk, 0, { gmStore: lag });
  await settleAll([top, frame]);
  await trigger(top);
  await answerAll(top);
  await settleAll([top, frame]);
  const sess = sessOf(top);
  assert.ok(sess && sess.on, '最上層的紀錄寫好了');
  assert.ok(frameSids(top).length >= 1, 'sid 送出去了');
  assert.equal(booted(frame), false, '框架讀不到紀錄：不啟動');
  // 紀錄傳到框架這邊了；最上層的重送還沒送完 → 下一次重送框架就啟動
  Object.assign(lag, top.gmStore);
  top.clock.runTimers(4000);
  await serveFrames(top, [frame]);
  assert.equal(booted(frame), true, '重送的 sid 讓框架啟動');
  assert.equal(nextTr(byId(frame, 'fp1')).textContent, '譯:Pledged towards charity today');
  assert.deepEqual([...new Set(frameSids(top))], [1], '重送的是同一個序號');
  assert.ok(frameSids(top).length <= 4, '最多送 1＋3 次');
  assert.deepEqual(top.by('web-error'), []);
  assert.deepEqual(frame.by('web-error'), []);
});

// ---------------------------------------------------------------------------
// A126（plans/yakuru-frame-features.md）：同源大框架（和最上層同源、佔最上層視窗一半以上；例：鋼彈卡片站點卡片開的 fancybox 詳細頁）
// 不等最上層翻譯就啟動：反白、輸入框、寫作、圖片都有（沒有懸浮球、選單）；框架裡按 Alt+A 轉給最上層切換整頁翻譯，框架照 sid 跟著翻。
// 跨網域、小於一半的框架行為不變
// ---------------------------------------------------------------------------

const SAME_HREF = 'https://example.com/cards/detail.php?id=1';
const CARD_LINES = ['Card name Strike Gundam', 'Card effect text here'];
const makeBig = (top, clk, i, opts = {}) => makeFrame(top, clk, i, { href: SAME_HREF, size: { w: 1200, h: 800 }, lines: CARD_LINES, ...opts });
const topIdOf = (top) => top.dom.html.getAttribute('data-yakuru-top');
const toggleMsgs = (top) => top.msgs.filter((m) => m.data.imtLite === 'frame-toggle');
const EXTRAS = ['sel-init', 'inp-init', 'wrt-init', 'img-init'];
const extrasOf = (f) => EXTRAS.filter((e) => f.by(e).length > 0);
const keyListeners = (f) => (f.win.listeners.keydown || []).length;
// 框架裡的網頁自己發 frame-toggle（偽造）：從框架視窗送到最上層
const forgeToggle = (top, f, nonce, origin = f.loc.origin) => {
  const data = { imtLite: 'frame-toggle', v: 1, nonce, caps: [] };
  top.msgs.push({ dir: 'up', to: '*', data, forged: true });
  queueMicrotask(() => top.win.fire('message', { data, source: f.win.handle, origin, isTrusted: true }));
};
// 框架裡按 Alt+A，最上層讀設定、送翻、框架跟著翻完
async function frameAltA(top, frames, f, opts) {
  altA(f, opts);
  await settleAll([top, ...frames]);
  const s = settingsReqs(top).filter((r) => !r.replied && !r.aborted);
  if (s.length) reply(s[s.length - 1], 200, SETTINGS());
  await settleAll([top, ...frames]);
  await answerAll(top);
  await serveFrames(top, frames);
}

frameTest('A126 同源大框架：最上層沒在翻也啟動——反白、輸入框、寫作、圖片都在（沒有懸浮球、選單、不查新版），閒置不連線、不讀通行碼；最上層 <html> 標上 topId。同源小框架、跨網域的大框架照舊睡著', async (mode) => {
  const clk = frameClock();
  const top = makeTop(clk, [[1200, 800], [300, 150], [1200, 800]]);
  const big = makeBig(top, clk, 0);
  const small = makeFrame(top, clk, 1, { href: 'https://example.com/widget', size: { w: 300, h: 150 } });
  const cross = makeFrame(top, clk, 2, { href: 'https://ads.example.net/slot', size: { w: 1200, h: 800 } });
  await settleAll([top, big, small, cross]);
  assert.equal(booted(big), true, '同源大框架：不等 sid 就啟動');
  assert.deepEqual(big.by('loader-boot').map((b) => b.mode), ['builtin']);
  assert.deepEqual(big.by('web-init').map((d) => d.frame), [true]);
  assert.deepEqual(extrasOf(big), EXTRAS, '反白、輸入框、寫作、圖片都啟動');
  assert.deepEqual(big.by('web-frame').filter((d) => d.large), [{ large: true }]);
  assert.equal(ballHost(big), null, '沒有懸浮球');
  assert.equal(big.menu.length, 0, '不註冊選單');
  assert.equal(big.updates.length, 0, '不查新版');
  assert.equal(big.requests.length, 0, '閒置不連線');
  assert.equal(big.reads.token || 0, mode === 'snippet' ? 1 : 0, '閒置不讀通行碼（片段驗簽那 1 次除外）');
  assert.equal(pollTimers(big), 0, '沒有工作階段：不輪詢');
  assert.deepEqual(big.by('web-frame').filter((d) => d.follow !== undefined), [], '沒有跟著任何工作階段');
  assert.ok(keyListeners(big) >= 1, '聽按鍵（Alt+A 轉給最上層；反白、輸入框、寫作也各有自己的）');
  assert.deepEqual(frameKeys(top.gmStore), [], '不寫任何框架紀錄');
  assert.match(topIdOf(top), /^[0-9a-f]{32}$/, '同源框架打過招呼：最上層 <html> 標上 topId');
  // 同源小框架、跨網域大框架：和以前一樣
  for (const f of [small, cross]) {
    assert.equal(booted(f), false);
    assert.deepEqual(extrasOf(f), []);
    assert.equal(f.requests.length, 0);
    assert.equal(f.reads.settingsCache || 0, 0, '不讀設定快照');
    assert.equal(keyListeners(f), 0);
  }
  for (const ev of ['live-init', 'script-start']) assert.deepEqual(big.by(ev), [], `${ev}：框架裡不啟動`);
  assert.deepEqual(top.by('web-error'), []);
  assert.deepEqual(big.by('web-error'), []);
  // 只有跨網域框架的頁面：最上層不標
  const clk2 = frameClock();
  const top2 = makeTop(clk2, [[1200, 800]]);
  const cross2 = makeFrame(top2, clk2, 0, { href: 'https://ads.example.net/slot', size: { w: 1200, h: 800 } });
  await settleAll([top2, cross2]);
  assert.equal(topIdOf(top2), null, '沒有同源框架：<html> 不加標記');
  assert.equal(booted(cross2), false);
});

frameTest('A126 同源大框架裡按 Alt+A：轉給最上層開始整頁翻譯，框架拿到 sid 跟著翻（同一個工作階段、不重複送）；再按一次一起還原；憑證用過就清掉', async (mode) => {
  const clk = frameClock();
  const top = makeTop(clk, [[1200, 800]]);
  const big = makeBig(top, clk, 0);
  await settleAll([top, big]);
  const before = pageSnap(big);
  const topBefore = pageSnap(top);
  await frameAltA(top, [big], big);
  assert.equal(toggleMsgs(top).length, 1);
  assert.deepEqual(Object.keys(toggleMsgs(top)[0].data).sort(), ['caps', 'imtLite', 'nonce', 'v'], 'frame-toggle 只帶一次性號碼');
  assert.equal(toggleMsgs(top)[0].to, 'https://example.com', '只送給同源的最上層');
  assert.deepEqual(top.by('web-trigger').map((d) => d.source), ['key'], '最上層照自己的 Alt+A 開始');
  assert.equal(nextTr(byId(top, 'tp')).textContent, '譯:Top level paragraph text', '最上層翻了');
  assert.equal(nextTr(byId(big, 'fp1')).textContent, `譯:${CARD_LINES[0]}`, '框架跟著翻');
  assert.deepEqual(sentTextsOf(big), CARD_LINES, '框架的字只送一次');
  assert.deepEqual(sentTextsOf(top).filter((t) => /Card/.test(t)), [], '最上層不代送框架的字');
  assert.equal(new Set(frameSids(top)).size, 1);
  const k = `webFrameToggle:${topIdOf(top)}`;
  assert.equal(top.gmStore[k], '', '憑證用過就清掉');
  // 再按一次：一起還原
  altA(big);
  await settleAll([top, big]);
  await frameTicks(top, [big]);
  assert.equal(pageSnap(top), topBefore, '最上層還原');
  assert.equal(pageSnap(big), before, '框架還原');
  assert.equal(toggleMsgs(top).length, 2);
  assert.equal(top.gmStore[k], '');
  noLeak(top, CARD_LINES[0]);
  noLeak(big, CARD_LINES[0]);
  assert.ok(!JSON.stringify(top.msgs).includes(SECRET));
  assert.deepEqual(top.by('web-error'), []);
  assert.deepEqual(big.by('web-error'), []);
});

frameTest('A126 Alt+A 轉送防偽造：網頁自己發的 frame-toggle（沒有憑證）、別的分頁的憑證（topId 不同）、<html> 標記被網頁改掉（以記憶體為準）、網址對不上、重放用過的號碼、跨網域與小框架送的，一律不切換；框架裡不是親手按的、在輸入框裡按的、按住連發的不攔', async (mode) => {
  const clk = frameClock();
  const top = makeTop(clk, [[1200, 800], [300, 150], [1200, 800]]);
  const big = makeBig(top, clk, 0);
  const small = makeFrame(top, clk, 1, { href: 'https://example.com/widget', size: { w: 300, h: 150 } });
  const cross = makeFrame(top, clk, 2, { href: 'https://ads.example.net/slot', size: { w: 1200, h: 800 } });
  const all = [top, big, small, cross];
  await settleAll(all);
  const id = topIdOf(top);
  const key = `webFrameToggle:${id}`;
  const nonce = (c) => c.repeat(32);
  const untouched = async (why) => {
    await settleAll(all);
    top.clock.runTimers(4000);
    await settleAll(all);
    assert.deepEqual(top.by('web-trigger'), [], `${why}：最上層沒有切換`);
    assert.equal(settingsReqs(top).length, 0, `${why}：沒讀設定`);
  };
  // 1) 沒有憑證
  forgeToggle(top, big, nonce('1'));
  await untouched('沒有憑證');
  // 2) 別的分頁的框架寫的憑證：鍵和 topId 都是別人的
  const other = 'ee'.repeat(16);
  top.gmStore[`webFrameToggle:${other}`] = JSON.stringify({ nonce: nonce('2'), topId: other, frameHref: SAME_HREF, ts: clk.t });
  forgeToggle(top, big, nonce('2'));
  await untouched('別的分頁的憑證');
  // 2b) 寫在自己的鍵、topId 卻是別人的
  top.gmStore[key] = JSON.stringify({ nonce: nonce('3'), topId: other, frameHref: SAME_HREF, ts: clk.t });
  forgeToggle(top, big, nonce('3'));
  await untouched('topId 不符');
  // 3) 網址對不上（憑證是別的框架頁面寫的）
  top.gmStore[key] = JSON.stringify({ nonce: nonce('4'), topId: id, frameHref: 'https://example.com/cards/detail.php?id=999', ts: clk.t });
  forgeToggle(top, big, nonce('4'));
  await untouched('網址不符');
  // 4) 跨網域框架送的（就算有對得上的憑證）、同源小框架送的
  top.gmStore[key] = JSON.stringify({ nonce: nonce('5'), topId: id, frameHref: 'https://ads.example.net/slot', ts: clk.t });
  forgeToggle(top, cross, nonce('5'));
  await untouched('跨網域框架');
  top.gmStore[key] = JSON.stringify({ nonce: nonce('6'), topId: id, frameHref: 'https://example.com/widget', ts: clk.t });
  forgeToggle(top, small, nonce('6'));
  await untouched('小框架');
  // 訊息帶的 origin 不是同源
  top.gmStore[key] = JSON.stringify({ nonce: nonce('7'), topId: id, frameHref: SAME_HREF, ts: clk.t });
  forgeToggle(top, big, nonce('7'), 'https://evil.example');
  await untouched('origin 不符');
  top.gmStore[key] = '';
  // 5) 框架裡不是親手按的、在輸入框裡按的、按住連發、多按了 Ctrl：不攔、不送
  const sent0 = toggleMsgs(top).length;
  altA(big, { trusted: false });
  const input = big.h('input', {});
  big.dom.body.appendChild(input);
  altA(big, { target: input });
  big.win.fire('keydown', { isTrusted: true, altKey: true, code: 'KeyA', key: 'a', repeat: true, target: big.dom.body, preventDefault() {} });
  big.win.fire('keydown', { isTrusted: true, altKey: true, ctrlKey: true, code: 'KeyA', key: 'a', target: big.dom.body, preventDefault() {} });
  await untouched('框架裡不該攔的按鍵');
  assert.equal(toggleMsgs(top).length, sent0, '一則都沒送');
  // 6) <html> 標記被網頁改成別的 id：框架照著寫到別的鍵，最上層照記憶體讀自己的鍵 → 不認
  top.dom.html.setAttribute('data-yakuru-top', other);
  altA(big);
  await untouched('標記被竄改');
  assert.equal(toggleMsgs(top).length, sent0 + 1, '框架照樣送了');
  assert.ok(String(top.gmStore[`webFrameToggle:${other}`]).includes(SAME_HREF), '憑證寫到被竄改的那個鍵');
  assert.ok(top.by('web-frame').some((d) => d.why === 'no-proof'));
  // 標記改回來，真的按 → 切換；再重放剛才那則訊息 → 不認
  top.dom.html.setAttribute('data-yakuru-top', id);
  altA(big);
  await settleAll(all);
  assert.deepEqual(top.by('web-trigger').map((d) => d.source), ['key'], '真的按：切換');
  const used = toggleMsgs(top).at(-1).data.nonce;
  const t0 = top.by('web-trigger').length;
  top.gmStore[key] = JSON.stringify({ nonce: used, topId: id, frameHref: SAME_HREF, ts: clk.t });   // 就算憑證又出現
  forgeToggle(top, big, used);
  await settleAll(all);
  top.clock.runTimers(4000);
  await settleAll(all);
  assert.equal(top.by('web-trigger').length, t0, '重放用過的號碼：不認');
  assert.ok(top.by('web-frame').some((d) => d.why === 'replay'));
  assert.deepEqual(top.by('web-error'), []);
  assert.deepEqual(big.by('web-error'), []);
});

frameTest('A126 Alt+A 過期的憑證永遠不認（Codex 審查 #1）：憑證比重讀窗口還晚才傳到、留在儲存裡；網頁抓到原本那則 frame-toggle 的號碼，先灌 32 個不同的假號碼把它擠出「收過的號碼」清單，再重放原號碼 → 不切換，殘留的憑證被清掉', async (mode) => {
  const clk = frameClock();
  const top = makeTop(clk, [[1200, 800]]);
  const lag = { ...top.gmStore };   // 框架那邊的儲存：寫了最上層不會馬上看到
  const big = makeBig(top, clk, 0, { gmStore: lag });
  await settleAll([top, big]);
  const key = `webFrameToggle:${topIdOf(top)}`;
  altA(big);
  await settleAll([top, big]);
  const orig = toggleMsgs(top).at(-1).data.nonce;
  // 重讀窗口內一直沒傳到 → 放棄
  for (const ms of [400, 1100, 2500]) { clk.t += ms; top.clock.runTimers(ms); await settleAll([top, big]); }
  assert.ok(top.by('web-frame').some((d) => d.why === 'no-proof'));
  // 之後才傳到（GM 同步比 4 秒還慢：請求過期後 1 秒，落在 4000–5900ms 的空檔裡）
  clk.t += 1000;
  top.gmStore[key] = lag[key];
  // 灌 32 個不同的假號碼（每個都過得了來源檢查）
  for (let i = 0; i < 32; i++) forgeToggle(top, big, i.toString(16).padStart(32, 'a'));
  await settleAll([top, big]);
  // 重放原號碼
  forgeToggle(top, big, orig);
  await settleAll([top, big]);
  for (const ms of [400, 1100, 2500]) { top.clock.runTimers(ms); await settleAll([top, big]); }
  assert.deepEqual(top.by('web-trigger'), [], '沒有人按鍵：不切換');
  assert.equal(settingsReqs(top).length, 0);
  assert.ok(!top.gmStore[key], '過期的憑證被清掉');
  // 正常按（憑證新鮮）照樣切換
  altA(big);
  top.gmStore[key] = lag[key];
  await settleAll([top, big]);
  top.clock.runTimers(400);
  await settleAll([top, big]);
  assert.deepEqual(top.by('web-trigger').map((d) => d.source), ['key'], '新鮮的憑證：切換');
  assert.deepEqual(top.by('web-error'), []);
  // 邊界：憑證寫了剛好 4000ms（請求過期的時間點）還認；多 1ms 就不認——「請求過期」和「憑證不再算數」是同一個時間點
  for (const [age, want] of [[4000, 1], [4001, 0]]) {
    const c2 = frameClock();
    const t2 = makeTop(c2, [[1200, 800]]);
    const lag2 = { ...t2.gmStore };
    const b2 = makeBig(t2, c2, 0, { gmStore: lag2 });
    await settleAll([t2, b2]);
    const k2 = `webFrameToggle:${topIdOf(t2)}`;
    altA(b2);
    await settleAll([t2, b2]);
    c2.t += age;
    t2.gmStore[k2] = lag2[k2];
    t2.clock.runTimers(400);
    await settleAll([t2, b2]);
    assert.equal(t2.by('web-trigger').length, want, `憑證寫了 ${age}ms`);
  }
});

frameTest('A126 Alt+A 憑證慢一拍：最上層收到 frame-toggle 時框架剛寫的憑證還沒傳到 → 照交 sid 的重送間隔再讀，傳到就切換；一直沒傳到就放棄（不留計時器、晚到的憑證配重放也不認）', async (mode) => {
  const clk = frameClock();
  const top = makeTop(clk, [[1200, 800]]);
  const lag = { ...top.gmStore };   // 框架那邊的儲存：寫了最上層不會馬上看到
  const big = makeBig(top, clk, 0, { gmStore: lag });
  await settleAll([top, big]);
  const key = `webFrameToggle:${topIdOf(top)}`;
  altA(big);
  await settleAll([top, big]);
  assert.ok(lag[key], '框架寫好憑證');
  assert.equal(top.gmStore[key], undefined, '最上層還看不到');
  assert.deepEqual(top.by('web-trigger'), []);
  assert.equal([...top.clock.timers.values()].filter((t) => t.ms === 400).length, 1, '排一個重讀（交 sid 的第一個重送間隔）');
  // 傳到了
  top.gmStore[key] = lag[key];
  top.clock.runTimers(400);
  await settleAll([top, big]);
  assert.deepEqual(top.by('web-trigger').map((d) => d.source), ['key'], '重讀到憑證：切換');
  assert.equal(top.gmStore[key], '');
  for (const r of settingsReqs(top).filter((x) => !x.replied)) reply(r, 200, SETTINGS());
  await answerAll(top);
  await settleAll([top, big]);
  // 一直沒傳到：重讀到最後一次就放棄
  const n0 = top.by('web-trigger').length;
  altA(big);
  await settleAll([top, big]);
  for (const ms of [400, 1100, 2500]) { top.clock.runTimers(ms); await settleAll([top, big]); }
  assert.equal(top.by('web-trigger').length, n0, '沒傳到：不切換');
  assert.ok(top.by('web-frame').some((d) => d.why === 'no-proof'));
  // 憑證之後才到、重放那則訊息：已經收過的號碼不認
  top.gmStore[key] = lag[key];
  forgeToggle(top, big, toggleMsgs(top).at(-1).data.nonce);
  await settleAll([top, big]);
  top.clock.runTimers(4000);
  await settleAll([top, big]);
  assert.equal(top.by('web-trigger').length, n0, '晚到的憑證配重放的訊息：不認');
  assert.deepEqual(top.by('web-error'), []);
});

frameTest('A126 最上層正在翻時才放大的同源框架：靠 sid 以小框架啟動（只跟著翻）→ 放大到一半以上補啟動反白、輸入框、寫作、圖片與 Alt+A；之後再變小不收回', async (mode) => {
  const clk = frameClock();
  const top = makeTop(clk, [[300, 150]]);
  await trigger(top);
  await answerAll(top);
  const f = makeFrame(top, clk, 0, { href: SAME_HREF, size: { w: 300, h: 150 }, lines: CARD_LINES });
  await serveFrames(top, [f]);
  assert.equal(booted(f), true, '靠 sid 啟動');
  assert.equal(nextTr(byId(f, 'fp1')).textContent, `譯:${CARD_LINES[0]}`, '跟著翻');
  assert.deepEqual(extrasOf(f), [], '還小：只有網頁翻譯');
  assert.equal(keyListeners(f), 0);
  frameResize(top, f, 800, 500, 0);
  await settleAll([top, f]);
  assert.deepEqual(extrasOf(f), [], '800×500 還不到 1200×800 的一半');
  frameResize(top, f, 1000, 700, 0);
  await settleAll([top, f]);
  assert.deepEqual(extrasOf(f), EXTRAS, '放大到一半以上：補啟動');
  const keys = keyListeners(f);
  assert.ok(keys >= 1, 'Alt+A 轉送與各功能的按鍵也開了');
  const resizeN = (f.win.listeners.resize || []).length;
  frameResize(top, f, 1100, 750, 0);
  frameResize(top, f, 300, 150, 0);
  await settleAll([top, f]);
  assert.equal((f.win.listeners.resize || []).length, resizeN, '補啟動後不再聽（只聽一次）');
  assert.deepEqual(EXTRAS.map((e) => f.by(e).length), [1, 1, 1, 1], '不重複啟動');
  assert.equal(keyListeners(f), keys, '變小不收回');
  // 變大後按 Alt+A：最上層還原，框架跟著還原
  frameResize(top, f, 1000, 700, 0);
  altA(f);
  await settleAll([top, f]);
  await frameTicks(top, [f]);
  assert.equal(nextTr(byId(f, 'fp1')), null, '一起還原');
  assert.deepEqual(top.by('web-error'), []);
  assert.deepEqual(f.by('web-error'), []);
});

frameTest('A126 最上層已經在翻時開啟同源大框架：立刻啟動四個功能並自動跟著翻；fancybox 關掉（移除框架）再開新的，連開 8 張都能跟著翻（序號回收）；最上層還原時框架還原', async (mode) => {
  const clk = frameClock();
  const top = makeTop(clk, []);
  await trigger(top);
  await answerAll(top);
  let last = null;
  for (let i = 1; i <= 8; i++) {
    const el = top.h('iframe', { rect: { width: 1200, height: 800 } });
    top.dom.refs.frames.push(el);
    top.dom.body.appendChild(el);
    const f = makeBig(top, clk, top.dom.refs.frames.length - 1, { href: `https://example.com/cards/detail.php?id=${i}`, lines: [`Card number ${i} name`, `Card number ${i} effect`] });
    await serveFrames(top, [f]);
    assert.deepEqual(extrasOf(f), EXTRAS, `第 ${i} 張：四個功能`);
    assert.equal(nextTr(byId(f, 'fp1')).textContent, `譯:Card number ${i} name`, `第 ${i} 張：跟著翻`);
    if (i < 8) {
      // 關掉：框架元素移除、視窗關了
      el.remove();
      f.win.handle.closed = true;
      await frameTicks(top, [f]);
    }
    last = f;
  }
  assert.ok(Math.max(...frameSids(top)) <= 6, '序號沒有超過上限（關掉的讓出來）');
  click(top);
  await settleAll([top, last]);
  await frameTicks(top, [last]);
  assert.equal(nextTr(byId(last, 'fp1')), null, '最上層還原 → 框架還原');
  assert.deepEqual(top.by('web-error'), []);
  assert.deepEqual(last.by('web-error'), []);
});

frameTest('A126 多個同源大框架：任一個按 Alt+A，最上層和所有大框架一起翻、一起還原', async (mode) => {
  const clk = frameClock();
  const top = makeTop(clk, [[1200, 800], [1200, 800]]);
  const a = makeBig(top, clk, 0, { lines: ['Alpha card name', 'Alpha card effect'] });
  const b = makeBig(top, clk, 1, { href: 'https://example.com/cards/detail.php?id=2', lines: ['Beta card name', 'Beta card effect'] });
  await settleAll([top, a, b]);
  assert.deepEqual([extrasOf(a), extrasOf(b)], [EXTRAS, EXTRAS]);
  await frameAltA(top, [a, b], b);
  assert.equal(nextTr(byId(a, 'fp1')).textContent, '譯:Alpha card name');
  assert.equal(nextTr(byId(b, 'fp1')).textContent, '譯:Beta card name');
  assert.deepEqual([...new Set(frameSids(top))].sort(), [1, 2], '各拿一個序號');
  altA(a);
  await settleAll([top, a, b]);
  await frameTicks(top, [a, b]);
  assert.equal(nextTr(byId(a, 'fp1')), null);
  assert.equal(nextTr(byId(b, 'fp1')), null);
  assert.deepEqual(top.by('web-error'), []);
});

// 新片段（0.15.62，會以「同源大框架」不帶工作階段啟動）配舊內層（0.15.53 內建版：框架分支只認 sid、沒有附加功能）——
// 覆蓋版被隔離退回內建版時會遇到。舊內層收下 FRAME_NULL_SID 只會待命；最上層開始翻譯時照舊收 sid 跟著翻
const oldInner = () => {
  const swap = (src, from, to) => { assert.ok(src.includes(from), from.slice(0, 60)); return src.replace(from, to); };
  let src = swap(SOURCE, `const VERSION = '${BUILTIN}';`, "const VERSION = '0.15.53';");
  src = swap(src, `// @version      ${BUILTIN}`, '// @version      0.15.53');
  src = swap(src, `    let fweb = null;
    try {
      fweb = startWebpage(fdiag, host, null);
    } catch (e) {
      fdiag('web-error', { where: 'start', message: errMsg(e) });
    }
    try {
      startFrameExtras(fdiag, host, fweb);
    } catch (e) {
      fdiag('web-error', { where: 'frame-extras', message: errMsg(e) });
    }`, `    try {
      startWebpage(fdiag, host, null);
    } catch (e) {
      fdiag('web-error', { where: 'start', message: errMsg(e) });
    }`);
  src = swap(src, "    if (frame.sid !== FRAME_NULL_SID) g(() => frameFollow(frame.sid, frame.n, frame.origin), 'web-frame-start')();",
    "    g(() => frameFollow(frame.sid, frame.n, frame.origin), 'web-frame-start')();");
  return src;
};

test('A126 新片段＋舊內層（0.15.53 內建版）：同源大框架以「沒有工作階段」啟動，舊內層只會待命（不連線、不輪詢、沒有附加功能）；最上層開始翻譯時框架照舊拿 sid 跟著翻', async () => {
  frameMode = 'snippet';
  try {
    const clk = frameClock();
    const top = makeTop(clk, [[1200, 800]]);
    const f = makeEnv({
      href: SAME_HREF, gmStore: top.gmStore, page: frameDoc(CARD_LINES), now: clk.now, size: { w: 1200, h: 800 },
      parent: { env: top, el: top.dom.refs.frames[0] }, source: oldInner(),
    });
    assert.deepEqual(frameModeOf(f), [['snippet', SNIPPET_VERSION, 'valid']], '框架跑的是新片段');
    await settleAll([top, f]);
    assert.deepEqual(f.by('loader-boot').map((b) => b.active), ['0.15.53'], '新片段直接啟動了舊內層');
    assert.deepEqual(extrasOf(f), [], '舊內層沒有附加功能');
    assert.equal(f.requests.length, 0, '不連線');
    assert.equal(pollTimers(f), 0, '不輪詢');
    assert.deepEqual(frameKeys(top.gmStore), [], '不寫框架紀錄');
    // 最上層開始翻譯 → ping → 招呼 → sid → 舊內層跟著翻
    await trigger(top);
    await answerAll(top);
    await serveFrames(top, [f]);
    assert.equal(nextTr(byId(f, 'fp1')).textContent, `譯:${CARD_LINES[0]}`, '照舊跟著翻');
    click(top);
    await settleAll([top, f]);
    await frameTicks(top, [f]);
    assert.equal(nextTr(byId(f, 'fp1')), null, '照舊跟著還原');
    assert.deepEqual(f.by('web-error'), []);
    assert.deepEqual(f.by('loader-frame-fail'), []);
  } finally { frameMode = 'builtin'; }
});

test('A126 新版同源大框架配 0.15.18 舊最上層：最上層沒有 topId 標記 → 框架裡按 Alt+A 不攔、不送、不報錯；最上層手動翻譯時照舊握手跟著翻', async () => {
  const clk = frameClock();
  const top = makeTop(clk, [[1200, 800]], { source: OLD_SOURCE });
  const f = makeBig(top, clk, 0);
  await settleAll([top, f]);
  assert.deepEqual(extrasOf(f), EXTRAS, '框架自己的功能照樣有');
  assert.equal(topIdOf(top), null);
  altA(f);
  await settleAll([top, f]);
  assert.deepEqual(toggleMsgs(top), [], '舊最上層聽不懂：不送');
  assert.deepEqual(f.by('web-frame').filter((d) => d.toggle !== undefined), []);
  await trigger(top);
  await answerAll(top);
  await serveFrames(top, [f]);
  assert.equal(nextTr(byId(f, 'fp1')).textContent, `譯:${CARD_LINES[0]}`, '舊最上層手動翻譯：框架照舊跟著翻');
  assert.deepEqual(f.by('web-error'), []);
});

// ---------------------------------------------------------------------------
// 0.15.22：行內元素重排（plans/imt-lite-web-inline-reorder.md 階段 2）
// 句中有兩個以上可翻的行內元素（連結、粗體）的段落：只標行內元素（units）、譯文回來照標記的先後在同一個父元素裡搬元素
// 純函式（編碼、解碼、分批）另見 userscript-webpage-inline.test.js
// ---------------------------------------------------------------------------

const INL = (patch = {}) => TRANSLATION({ ...patch, webpage: { immediateChars: 99999, ...(patch.webpage || {}) } });
// 伺服器替身：帶 units 的段落回 fn(it)——字串＝合格的譯文（帶 inline:true），物件＝原樣當那一筆的回應；其餘照 markEcho
const inlineServer = (fn) => (rec) => ({
  items: rec.body.items.map((it) => {
    if (!it.units) return markEcho({ body: { items: [it] } }).items[0];
    const o = fn(it);
    return typeof o === 'string' ? { id: it.id, text: o, inline: true } : { id: it.id, ...o };
  }),
});
// 段落元素的子節點由左到右：文字節點＝它的字、元素＝<id>＋它的字
const kidsText = (el) => el.childNodes.map((c) => (c.nodeType === 3 ? c.nodeValue : `<${c.id || c.tagName}>${c.textContent}`));
const inlineDiag = (env, key) => env.by('web-inline').filter((d) => d[key] !== undefined);
const skipTotals = (env) => {
  const out = {};
  for (const d of inlineDiag(env, 'skip')) for (const [k, v] of Object.entries(d.skip)) out[k] = (out[k] || 0) + v;
  return out;
};
const formsOf = (reqs) => reqs.map((r) => r.body.items.map((it) => [it.marks, hasKey(it, 'units')]));

// 真機：en.wikipedia.org/wiki/Drum_brake 歷史節（三個連結＋引用編號；引用是三個文字節點）
function jaguarPage(h, dom) {
  dom.html.setAttribute('lang', 'en');
  dom.body.appendChild(h('main', { id: 'm' },
    h('p', { id: 'j' },
      h('a', { href: '/jc', id: 'a1' }, 'Jaguar Cars'), ' fielded three cars equipped with ', h('a', { href: '/db', id: 'a2' }, 'disc brakes'),
      ' at ', h('a', { href: '/lm', id: 'a3' }, 'Le Mans'), ' in 1953, where they won.',
      h('sup', { id: 'ref' }, h('a', { href: '#c17' }, h('span', {}, '['), '17', h('span', {}, ']'))), ' This spelled the end.'),
  ));
}
const JAG_SRC = `${MK(1, 'Jaguar Cars')} fielded three cars equipped with ${MK(2, 'disc brakes')} at ${MK(3, 'Le Mans')} in 1953, where they won.${MK(4, '[17]')} This spelled the end.`;
const JAG_OUT = `${MK(1, '捷豹汽車')}於 1953 年在${MK(3, '勒芒')}派出三輛配備${MK(2, '碟式煞車')}的賽車並獲勝。${MK(4, '[17]')}這宣告了終結。`;
const JAG_KIDS = ['<a1>捷豹汽車', '於 1953 年在', '<a3>勒芒', '派出三輛配備', '<a2>碟式煞車', '的賽車並獲勝。', '<ref>[17]', '這宣告了終結。'];
const JAG_MARKS = 10;   // 現行格式：每個文字節點一格

test('0.15.22 行內重排：符合條件的段落送 units（只包行內元素）；譯文換了先後 → 元素照譯文排、每個連結是自己的字、引用編號原樣跟著搬、網站的節點一個都沒少；套用後不會自己重翻；還原後和觸發前完全相同；再點從對照表重現', async () => {
  const env = makeEnv({ gmStore: paired(), page: jaguarPage });
  const p = byId(env, 'j');
  const before = pageSnap(env);
  const kids0 = [...p.childNodes];
  await trigger(env, INL());
  assert.deepEqual(sentItems(env), [{ id: sentItems(env)[0].id, text: JAG_SRC, units: 4, asIs: [4] }], '只送文字、單位數與原樣單位的編號（沒有 marks、keep；引用編號 [17] 是原樣單位）');
  await answerAll(env, inlineServer(() => JAG_OUT));
  assert.deepEqual(kidsText(p), JAG_KIDS);
  assert.equal(p.childNodes.length, kids0.length, '沒有新建節點');
  assert.deepEqual(new Set(p.childNodes), new Set(kids0), '網站的節點一個都沒被移除');
  assert.deepEqual(textsUnder(byId(env, 'ref')), ['[', '17', ']'], '引用編號的三個文字節點沒被改');
  assert.deepEqual(['a1', 'a2', 'a3'].map((id) => byId(env, id).getAttribute('href')), ['/jc', '/db', '/lm'], '連結還是原本的元素');
  assert.deepEqual(inlineDiag(env, 'send'), [{ send: 1, units: 4, skip: {} }]);
  assert.deepEqual(inlineDiag(env, 'use'), [{ use: 1, units: 4, moved: 2, made: 0 }]);
  // 搬動後跑幾輪變動處理：沒有新的請求、沒有被當成網頁變動
  const n = env.syncs().length;
  await settle(env);
  await settle(env);
  assert.equal(env.syncs().length, n, '自己搬的不會觸發重翻');
  // 還原：先後與每個節點的字都回到翻譯前
  click(env);
  await settle(env);
  assert.equal(pageSnap(env), before, '還原後和觸發前完全相同');
  assert.deepEqual([...p.childNodes], kids0, '子節點的先後和翻譯前逐一相同');
  // 再翻一次：對照表命中、不發請求、結果和第一次相同
  click(env);
  await settle(env);
  assert.deepEqual(kidsText(p), JAG_KIDS);
  assert.equal(env.syncs().length, n, '再點不重送');
  click(env);
  await settle(env);
  assert.equal(pageSnap(env), before);
  assert.deepEqual(env.by('web-error'), []);
  noLeak(env, 'Jaguar', '捷豹', 'disc brakes');
});

function inlineNoPage(h, dom) {
  dom.html.setAttribute('lang', 'en');
  const A = (t, extra = {}) => h('a', { href: '/x', ...extra }, t);
  const card = h('article-card', { id: 'card' });
  card.attachShadow({ mode: 'open' }).appendChild(h('p', { id: 'sp' }, A('Shadow link'), ' joins ', A('another link'), ' inside the card.'));
  dom.body.appendChild(h('main', { id: 'm' },
    h('p', { id: 'one' }, 'Only ', A('one link'), ' in this sentence here.'),
    h('p', { id: 'ref1' }, A('Model Y'), ' became the top seller.', h('sup', {}, '[27]'), ' It grew fast.'),
    h('p', { id: 'br' }, A('First link'), ' and then', h('br', {}), A('second link'), ' after a break.'),
    h('p', { id: 'nest' }, h('a', { href: '/n' }, h('b', {}, 'Jaguar'), ' Cars'), ' raced at ', A('Le Mans'), ' in spring.'),
    h('p', { id: 'emb' }, h('a', { href: '/v' }, 'Watch video', h('iframe', {})), ' or read ', A('the article'), ' instead.'),
    h('p', { id: 'cust' }, h('x-chip', {}, 'Chip label'), ' sits beside ', A('plain link'), ' in a row.'),
    h('p', { id: 'foc' }, A('Focused link', { id: 'fa' }), ' stays near ', A('other link'), ' on the page.'),
    card,
  ));
}

test('0.15.22 行內重排：不符合條件的段落照現行格式送（沒有 units）——只有一個可翻的行內元素、<br> 在中間、元素裡有兩段可翻的字、單位裡有 iframe、自訂元素、焦點在連結上、shadow root 裡的段落；總開關關著時整頁都照現行；雙語不受影響', async () => {
  const env = makeEnv({ gmStore: paired(), page: inlineNoPage });
  env.dom.document.activeElement = byId(env, 'fa');
  await trigger(env, INL());
  const items = sentItems(env);
  for (const it of items) assert.ok(!hasKey(it, 'units'), `不該帶 units：${it.text.slice(0, 30)}`);
  const one = items.find((it) => /one link/.test(it.text));
  assert.deepEqual(one, { id: one.id, text: `${MK(1, 'Only')} ${MK(2, 'one link')} ${MK(3, 'in this sentence here.')}`, marks: 3, keep: [2, 3] }, 'payload 和改動前逐字相同（marks＋keep）');
  assert.deepEqual(skipTotals(env), { few: 2, gap: 1, nested: 1, embed: 1, custom: 1, focus: 1, shadow: 1 }, '沒用的原因（只有分類字樣與數量）');
  assert.deepEqual(inlineDiag(env, 'send').filter((d) => d.send), [], '沒有任何段落用行內重排');
  await answerAll(env, markEcho);
  assert.deepEqual(textsUnder(byId(env, 'one')), ['譯:Only ', '譯:one link', ' 譯:in this sentence here.']);

  // 總開關（webpage.inlineReorder）關著：符合條件的段落也照現行格式
  const off = makeEnv({ gmStore: paired(), page: jaguarPage });
  await trigger(off, INL({ webpage: { inlineReorder: false } }));
  assert.deepEqual(formsOf(off.syncs()), [[[JAG_MARKS, false]]]);
  assert.deepEqual(skipTotals(off), { setting: 1 });

  // 雙語模式不受影響：整段純文字
  const dual = makeEnv({ gmStore: paired(), page: jaguarPage });
  await trigger(dual, SETTINGS({ webpage: { immediateChars: 99999 } }));
  assert.deepEqual(sentItems(dual).map((it) => Object.keys(it).sort()), [['id', 'text']]);
  assert.deepEqual(dual.by('web-inline'), []);
  for (const e of [env, off, dual]) assert.deepEqual(e.by('web-error'), []);
});

// 0.15.30：只有一個可翻行內元素的段落（plans/imt-lite-web-inline-single.md）
function inlineOnePage(h, dom) {
  dom.html.setAttribute('lang', 'en');
  const A = (t, extra = {}) => h('a', { href: '/x', ...extra }, t);
  dom.body.appendChild(h('main', { id: 'm' },
    h('p', { id: 'one' }, 'Teapots are essential to make ', A('Moroccan mint tea', { id: 'o1' }), ' in Morocco.'),
    h('p', { id: 'ref1' }, A('Model Y', { id: 'r1' }), ' became the top seller.', h('sup', { id: 'rs' }, '[27]'), ' It grew fast.'),
  ));
}
const ONE_SRC = `Teapots are essential to make ${MK(1, 'Moroccan mint tea')} in Morocco.`;
const ONE_OUT = `${MK(1, '摩洛哥薄荷茶')}在摩洛哥少不了茶壺。`;
const REF1_SRC = `${MK(1, 'Model Y')} became the top seller.${MK(2, '[27]')} It grew fast.`;
const REF1_OUT = `最暢銷的是${MK(1, 'Model Y')}。${MK(2, '[27]')}成長很快。`;
const INL_M = (model, meta, patch = {}) => INL({ ...patch, models: { webpage: model }, meta });

test('0.15.30 只有一個可翻行內元素的段落：Google／PLaMo 而且伺服器說收 1 個單位（meta.inlineMinUnits＝1）→ 送 units（1 個、或 1 個＋引用編號）；譯文把連結搬到句首 → 元素照搬、網站的節點沒少；還原後和觸發前相同', async () => {
  for (const model of ['google', 'plamo']) {
    const env = makeEnv({ gmStore: paired(), page: inlineOnePage });
    const before = pageSnap(env);
    const kids0 = [...byId(env, 'one').childNodes];
    await trigger(env, INL_M(model, { inlineMinUnits: 1 }));
    const items = sentItems(env);
    assert.deepEqual(items.map((it) => [it.text, it.units, hasKey(it, 'marks')]), [[ONE_SRC, 1, false], [REF1_SRC, 2, false]], model);
    assert.deepEqual(skipTotals(env), {}, '沒有被擋下的段落');
    await answerAll(env, inlineServer((it) => (it.units === 1 ? ONE_OUT : REF1_OUT)));
    assert.deepEqual(kidsText(byId(env, 'one')), ['<o1>摩洛哥薄荷茶', '在摩洛哥少不了茶壺。', ''], '連結搬到句首、是它自己的字');
    assert.deepEqual(new Set(byId(env, 'one').childNodes), new Set(kids0), '網站的節點一個都沒被移除');
    assert.equal(byId(env, 'o1').getAttribute('href'), '/x');
    assert.deepEqual(kidsText(byId(env, 'ref1')), ['最暢銷的是', '<r1>Model Y', '。', '<rs>[27]', '成長很快。']);
    click(env);
    await settle(env);
    assert.equal(pageSnap(env), before, '還原後和觸發前完全相同');
    assert.deepEqual(env.by('web-error'), []);
    noLeak(env, 'Moroccan', '摩洛哥', 'Model Y');
  }
});

test('0.15.30 只有一個可翻行內元素的段落：舊伺服器（meta 沒有 inlineMinUnits）、值不是 1、Claude 模型 → 照現行格式（marks），原因記 few', async () => {
  const cases = [
    ['google', {}],                        // 舊伺服器：送 units:1 會被 400
    ['google', { inlineMinUnits: 2 }],
    ['google', { inlineMinUnits: '1' }],   // 只認數字 1
    ['plamo', {}],
    ['haiku', { inlineMinUnits: 1 }],      // Claude 照順序寫得好：不變（快取鍵、預熱池都不動）
    [undefined, { inlineMinUnits: 1 }],    // 沒帶模型（舊伺服器的設定）
  ];
  for (const [model, meta] of cases) {
    const env = makeEnv({ gmStore: paired(), page: inlineOnePage });
    await trigger(env, model ? INL_M(model, meta) : INL({ meta }));
    const items = sentItems(env);
    const tag = `${model}／${JSON.stringify(meta)}`;
    for (const it of items) assert.ok(!hasKey(it, 'units'), `不該帶 units：${tag}`);
    const one = items.find((it) => /Moroccan/.test(it.text));
    assert.deepEqual(one, { id: one.id, text: `${MK(1, 'Teapots are essential to make')} ${MK(2, 'Moroccan mint tea')} ${MK(3, 'in Morocco.')}`, marks: 3, keep: [1, 2, 3] }, `payload 和改動前逐字相同：${tag}`);
    assert.deepEqual(skipTotals(env), { few: 2 }, tag);
    assert.deepEqual(env.by('web-error'), []);
  }
});

// 0.15.31：帶字的引用標記拆成好幾個文字節點（日文維基的 [注釈 1]）
function citeMarkPage(h, dom) {
  dom.html.setAttribute('lang', 'en');
  const A = (t, extra = {}) => h('a', { href: '/x', ...extra }, t);
  dom.body.appendChild(h('main', { id: 'm' },
    h('p', { id: 'note' }, A('Jaguar Cars', { id: 'n1' }), ' raced with ', A('disc brakes', { id: 'n2' }), ' in 1953.',
      h('sup', { id: 'ns' }, h('a', { href: '#n1' }, '[', h('span', {}, 'note'), ' 1', ']')), ' This spelled the end.'),
    // 沒有編號的說明（[citation needed]）要翻：不算引用標記 → 照舊（nested）
    h('p', { id: 'cn' }, A('Model Y'), ' became the ', A('top seller'), ' quickly.', h('sup', {}, '[', h('i', {}, A('citation needed')), ']'), ' It grew fast.'),
    // 不是 <sup> 的不算
    h('p', { id: 'sp' }, A('Red cars'), ' met ', A('blue vans'), ' today.', h('span', {}, '[', h('b', {}, 'note'), ' 2', ']'), ' They left.'),
  ));
}
const NOTE_SRC = `${MK(1, 'Jaguar Cars')} raced with ${MK(2, 'disc brakes')} in 1953.${MK(3, '[note 1]')} This spelled the end.`;
const NOTE_OUT = `1953 年，${MK(1, '捷豹汽車')}用${MK(2, '碟式煞車')}參賽。${MK(3, '[註 1]')}這宣告了終結。`;

test('0.15.31 帶字的引用標記（<sup> 裡是「[字＋數字]」、拆成好幾個文字節點）當原樣單位：段落照樣走行內重排、標記不翻（模型改了它也不寫）、整個跟著搬；[citation needed]、不是 <sup> 的照舊（nested）', async () => {
  const env = makeEnv({ gmStore: paired(), page: citeMarkPage });
  const before = pageSnap(env);
  await trigger(env, INL());
  const items = sentItems(env);
  const note = items.find((it) => /Jaguar/.test(it.text));
  assert.deepEqual(note, { id: note.id, text: NOTE_SRC, units: 3, asIs: [3] }, '帶字的引用標記是原樣單位');
  for (const it of items.filter((x) => x !== note)) assert.ok(!hasKey(it, 'units'), `不該帶 units：${it.text.slice(0, 30)}`);
  assert.deepEqual(skipTotals(env), { nested: 2 });
  await answerAll(env, (rec) => (rec.body.items.some((it) => it.units) ? inlineServer(() => NOTE_OUT)(rec) : markEcho(rec)));
  assert.deepEqual(kidsText(byId(env, 'note')), ['1953 年，', '<n1>捷豹汽車', '用', '<n2>碟式煞車', '參賽。', '<ns>[note 1]', '這宣告了終結。']);
  assert.deepEqual(textsUnder(byId(env, 'ns')), ['[', 'note', ' 1', ']'], '引用標記的文字節點沒被改');
  click(env);
  await settle(env);
  assert.equal(pageSnap(env), before, '還原後和觸發前完全相同');
  assert.deepEqual(env.by('web-error'), []);
  // 純函式
  const cite = us.webCiteMark;
  for (const [tag, texts, want] of [
    ['SUP', ['[', '注釈', ' 1', ']'], true], ['sup', ['[', 'note', '2', ']'], true], ['SUP', ['[nb 12]'], true], ['SUP', ['[', '17', ']'], true],
    ['SUP', ['[', 'citation needed', ']'], false], ['SUP', ['[', 'a', ']'], false], ['SPAN', ['[', 'note', ' 1', ']'], false], ['A', ['[1]'], false],
    ['SUP', ['note 1'], false], ['SUP', ['[', 'x'.repeat(21), '1', ']'], false], ['SUP', ['[a][1]'], false], ['SUP', null, false], ['SUP', [], false],
  ]) assert.equal(cite(tag, texts), want, `${tag} ${JSON.stringify(texts)}`);
});

// 0.15.32：段落中間夾著不帶字的元素（plans/imt-lite-web-inline-filler.md）
// 真機：en.wikipedia.org/wiki/Teapot 的 <span typeof="mw:Entity">&nbsp;</span> 與段落裡的 <link>（TemplateStyles，display:none）
function fillerPage(h, dom) {
  dom.html.setAttribute('lang', 'en');
  const A = (t, extra = {}) => h('a', { href: '/x', ...extra }, t);
  dom.body.appendChild(h('main', { id: 'm' },
    h('p', { id: 'nb' }, A('Steel teapots', { id: 'b1' }), ' hold 1', h('span', { id: 'sp', typeof: 'mw:Entity' }, ' '), 'litre and make ', A('mint tea', { id: 'b2' }), ' daily.'),
    h('p', { id: 'lk' }, A('Red cars', { id: 'k1' }), h('link', { id: 'ln', rel: 'x', css: { display: 'none' } }), ' met ', A('blue vans', { id: 'k2' }), ' today.'),
    // 照舊算 gap：用 ::before 畫的圖示、完全沒有字的空元素、inline-block 的空白盒子、看得到的 <link>（樣式被網站改過）
    h('p', { id: 'ic' }, A('Open menu'), h('span', { pseudo: { '::before': '"\\e900"' } }, ' '), ' or ', A('close it'), ' now.'),
    h('p', { id: 'em' }, A('First part'), h('span', {}), ' and ', A('second part'), ' here.'),
    h('p', { id: 'ib' }, A('Left side'), h('span', { css: { display: 'inline-block' } }, ' '), ' and ', A('right side'), ' there.'),
    h('p', { id: 'vl' }, A('Top row'), h('link', { rel: 'x', css: { display: 'inline' } }), ' and ', A('bottom row'), ' again.'),
  ));
}
// 0.15.38：空白上畫了東西（底線、背景、邊框）的不算填充；藏著但搬動有副作用的（框架、自訂元素，或裡面有）也不算 → 都照舊算 gap
function fillerGapPage(h, dom) {
  dom.html.setAttribute('lang', 'en');
  const A = (t) => h('a', { href: '/x' }, t);
  const P = (id, mid) => h('p', { id }, A('Paris city'), ' is the capital of ', mid, ' and of ', A('good food'), ' too.');
  dom.body.appendChild(h('main', { id: 'm' },
    // 對照（放第一個：units 和 marks 不同批，先送的是它）：透明背景、沒有裝飾的空白 → 照樣是填充
    P('ok', h('span', { css: { backgroundColor: 'rgba(0, 0, 0, 0)' } }, ' ')),
    P('ul', h('u', { css: { textDecorationLine: 'underline' } }, '    ')),
    P('bg', h('span', { css: { backgroundColor: 'rgb(255, 255, 0)' } }, ' ')),
    P('im', h('span', { css: { backgroundImage: 'url("i.png")' } }, ' ')),
    P('bd', h('span', { css: { borderBottomWidth: '1px', borderBottomStyle: 'solid' } }, ' ')),
    P('hf', h('iframe', { css: { display: 'none' } })),
    P('hc', h('x-widget', { css: { display: 'none' } })),
    P('hi', h('span', { css: { display: 'none' } }, h('audio', {}))),
  ));
}

test('0.15.38 填充元素：空白上有底線／背景色／背景圖／邊框的，藏著的框架、自訂元素、裡面有影音的 → 照舊算 gap（不搬）；沒有裝飾的空白照樣走行內重排', async () => {
  const env = makeEnv({ gmStore: paired(), page: fillerGapPage });
  await trigger(env, INL());
  const server = (rec) => (rec.body.items.some((it) => it.units) ? inlineServer((it) => it.text.replace('is the capital of', '是首都'))(rec) : markEcho(rec));
  for (let i = 0; i < 4; i++) { await answerAll(env, server); await settle(env); }
  assert.deepEqual(skipTotals(env), { gap: 7 }, JSON.stringify(env.by('web-inline')));
  assert.deepEqual(sentItems(env).filter((it) => it.units).map((it) => it.units), [2], `只有對照那一段送 units：${JSON.stringify(sentItems(env).map((it) => [it.units || 0, it.marks || 0]))}`);
});
const NB_SRC = `${MK(1, 'Steel teapots')} hold 1 litre and make ${MK(2, 'mint tea')} daily.`;
const NB_OUT = `每天用${MK(1, '不鏽鋼茶壺')}（容量 1 公升）泡${MK(2, '薄荷茶')}。`;
const LK_SRC = `${MK(1, 'Red cars')} met ${MK(2, 'blue vans')} today.`;
const LK_OUT = `今天${MK(2, '藍色廂型車')}遇到${MK(1, '紅色汽車')}。`;

test('0.15.32 段落中間夾著不帶字的元素：只裝空白的行內元素（&nbsp;）→ 照樣走行內重排、它排到這段範圍的最後、字沒被改；display:none 的元素（<link>）→ 留在原本的位置；兩種都沒被移除、還原後和觸發前相同。::before 圖示、空元素、inline-block、看得到的 <link> 照舊算 gap', async () => {
  const env = makeEnv({ gmStore: paired(), page: fillerPage });
  const before = pageSnap(env);
  const nb = byId(env, 'nb');
  const lk = byId(env, 'lk');
  const nb0 = [...nb.childNodes];
  const lk0 = [...lk.childNodes];
  await trigger(env, INL());
  const items = sentItems(env);
  assert.deepEqual(items.filter((it) => it.units).map((it) => [it.text, it.units]), [[NB_SRC, 2], [LK_SRC, 2]]);
  assert.deepEqual(skipTotals(env), { gap: 4 });
  await answerAll(env, (rec) => (rec.body.items.some((it) => it.units) ? inlineServer((it) => (/Steel/.test(it.text) ? NB_OUT : LK_OUT))(rec) : markEcho(rec)));
  assert.deepEqual(kidsText(nb), ['每天用', '<b1>不鏽鋼茶壺', '（容量 1 公升）泡', '<b2>薄荷茶', '。', '<sp> '], '空白元素排到最後');
  assert.deepEqual(new Set(nb.childNodes), new Set(nb0), '網站的節點一個都沒被移除（也沒有新建）');
  assert.deepEqual(textsUnder(byId(env, 'sp')), [' '], '空白元素裡的字沒被改');
  assert.deepEqual(kidsText(lk), ['今天', '<ln>', '<k2>藍色廂型車', '遇到', '<k1>紅色汽車', '。'], '<link> 還在第 2 個位置');
  assert.equal(lk.childNodes[1], lk0[1], '<link> 是原本那個元素');
  for (const c of lk0) assert.ok(lk.childNodes.includes(c), '網站的節點一個都沒被移除（句首多一個新建的文字節點）');
  const n = env.syncs().length;
  await settle(env);
  await settle(env);
  assert.equal(env.syncs().length, n, '自己搬的不會觸發重翻');
  click(env);
  await settle(env);
  assert.equal(pageSnap(env), before, '還原後和觸發前完全相同');
  assert.deepEqual([...nb.childNodes], nb0);
  assert.deepEqual([...lk.childNodes], lk0);
  assert.deepEqual(env.by('web-error'), []);
});

// 0.15.33：只有原樣單位（行內程式碼、引用編號）的段落（plans/imt-lite-web-inline-code.md）
// 真機：developer.mozilla.org「Using the Fetch API」——舊格式下 Google 把字挪進程式碼那一格（`body` 變「正文」、`fetch()` 被拆開）
function codeOnlyPage(h, dom) {
  dom.html.setAttribute('lang', 'en');
  dom.body.appendChild(h('main', { id: 'm' },
    h('p', { id: 'cd' }, 'The ', h('code', { id: 'c1' }, 'fetch()'), ' function rejects on errors like ', h('a', { href: '/404', id: 'c2' }, h('code', {}, '404')), ' so check it.'),
    h('p', { id: 'rf' }, 'Model Y became the top seller.', h('sup', { id: 'rs' }, '[27]'), ' It grew fast.'),
    h('p', { id: 'pl' }, 'Plain text only', h('br', {}), 'second line here'),
  ));
}
const CD_SRC = `The ${MK(1, 'fetch()')} function rejects on errors like ${MK(2, '404')} so check it.`;
const CD_OUT = `遇到像 ${MK(2, '４０４')} 這樣的錯誤時，${MK(1, 'fetch ()')} 函式會拒絕，所以要檢查。`;
const RF_SRC = `Model Y became the top seller.${MK(1, '[27]')} It grew fast.`;
const RF_OUT = `Model Y 成為最暢銷車款。${MK(1, '[27]')}成長很快。`;

test('0.15.33 只有原樣單位的段落：Google／PLaMo（伺服器收 1 個單位）→ 送 units；模型在程式碼單位裡多寫了空白也不寫進網頁（程式碼原樣）、單位照譯文的先後搬；只有引用編號的段落同樣；沒有任何行內元素的段落照舊；Claude 不變（few）', async () => {
  for (const model of ['google', 'plamo']) {
    const env = makeEnv({ gmStore: paired(), page: codeOnlyPage });
    const before = pageSnap(env);
    await trigger(env, INL_M(model, { inlineMinUnits: 1 }));
    const items = sentItems(env);
    assert.deepEqual(items.filter((it) => it.units).map((it) => [it.text, it.units]), [[CD_SRC, 2], [RF_SRC, 1]], model);
    assert.deepEqual(skipTotals(env), { few: 1 }, '沒有行內元素的段落照舊');
    await answerAll(env, (rec) => (rec.body.items.some((it) => it.units) ? inlineServer((it) => (/fetch/.test(it.text) ? CD_OUT : RF_OUT))(rec) : markEcho(rec)));
    assert.deepEqual(kidsText(byId(env, 'cd')), ['遇到像 ', '<c2>404', ' 這樣的錯誤時，', '<c1>fetch()', ' 函式會拒絕，所以要檢查。'], '程式碼原樣、先後照譯文');
    assert.deepEqual(kidsText(byId(env, 'rf')), ['Model Y 成為最暢銷車款。', '<rs>[27]', '成長很快。']);
    click(env);
    await settle(env);
    assert.equal(pageSnap(env), before, '還原後和觸發前完全相同');
    assert.deepEqual(env.by('web-error'), []);
  }
  const claude = makeEnv({ gmStore: paired(), page: codeOnlyPage });
  await trigger(claude, INL_M('haiku', { inlineMinUnits: 1 }));
  for (const it of sentItems(claude)) assert.ok(!hasKey(it, 'units'), 'Claude：不帶 units');
  assert.deepEqual(skipTotals(claude), { few: 3 });
});

test('0.15.33 舊格式（每個文字節點一格）的譯文把程式碼那一格改了 → 不採用、改逐節點送（程式碼節點不送、原樣留著）；程式碼那一格沒被改的照常採用', async () => {
  const page = (h, dom) => {
    dom.html.setAttribute('lang', 'en');
    dom.body.appendChild(h('main', {},
      h('p', { id: 'bad' }, 'Pass it as the ', h('code', { id: 'k1' }, 'body'), ' option here.'),
      h('p', { id: 'ok' }, 'Call the ', h('code', { id: 'k2' }, 'json()'), ' method now.')));
  };
  const env = makeEnv({ gmStore: paired(), page });
  await trigger(env, INL());
  const server = (rec) => ({
    items: rec.body.items.map((it) => {
      if (!it.marks) return { id: it.id, text: `譯:${it.text}` };
      if (/body/.test(it.text)) return { id: it.id, text: `${MK(1, '請將它當作')}${MK(2, '正文')}${MK(3, '選項傳入。')}` };
      return { id: it.id, text: `${MK(1, '現在呼叫')}${MK(2, 'json()')}${MK(3, '方法。')}` };
    }),
  });
  await answerAll(env, server);
  assert.deepEqual(textsUnder(byId(env, 'ok')), ['現在呼叫 ', 'json()', ' 方法。'], '程式碼沒被改：照常採用（節點頭尾原有的空白留著）');
  assert.equal(byId(env, 'k1').textContent, 'body', '程式碼被改寫的結果不採用');
  assert.deepEqual(textsUnder(byId(env, 'bad')), ['譯:Pass it as the ', 'body', ' 譯:option here.'], '改逐節點送：程式碼節點沒送、其餘照翻');
  const nodeItems = sentItems(env).filter((it) => !it.marks && /Pass it|option here/.test(it.text));
  assert.equal(nodeItems.length, 2, '逐節點只送兩段文字');
  assert.ok(sentItems(env).every((it) => it.marks || it.text !== 'body'), '程式碼節點沒有單獨送出');
  assert.deepEqual(env.by('web-error'), []);
});

// 0.15.34：句子裡的按鍵／範例輸出／變數（行內的 <kbd>／<samp>／<var>）當程式碼收進句子（plans/imt-lite-web-inline-literal.md）
function literalPage(h, dom) {
  dom.html.setAttribute('lang', 'en');
  dom.body.appendChild(h('main', { id: 'm' },
    h('p', { id: 'kb' }, 'Press ', h('kbd', { id: 'k1' }, 'Ctrl'), ' and ', h('kbd', { id: 'k2' }, 'S'), ' to save the file.'),
    // 照舊整個略過：區塊樣式的、藏著的、可編輯的
    h('p', { id: 'blk' }, 'Type ', h('kbd', { css: { display: 'block' } }, 'BLOCKKEY'), ' then wait here.'),
    h('p', { id: 'hid' }, 'Output is ', h('samp', { hidden: '' }, 'HIDDENOUT'), ' shown below here.'),
    h('p', { id: 'ed' }, 'Value of ', h('var', { contenteditable: 'true' }, 'EDITVAR'), ' goes right here.'),
    // 程式碼以外沒有字母：整段不送
    h('p', { id: 'keys' }, h('kbd', {}, 'Ctrl'), '+', h('kbd', {}, 'C')),
    h('p', { id: 'sum' }, h('code', {}, 'alpha'), ' + ', h('code', {}, 'beta'), ' = 42'),
  ));
}
const KB_SRC = `Press ${MK(1, 'Ctrl')} and ${MK(2, 'S')} to save the file.`;
const KB_OUT = `要儲存檔案，請按 ${MK(1, 'Ctrl 鍵')} 和 ${MK(2, 'S')}。`;

test('0.15.34 句子裡的 <kbd>／<samp>／<var> 當程式碼收進句子：Google（伺服器收 1 個單位）→ 送 units、按鍵是原樣單位（模型在標記裡多寫的字移到標記外、按鍵不改）、跟著譯文搬；Claude → 舊格式、句子含按鍵名；區塊樣式／藏著／可編輯的照舊不送；程式碼以外沒有字母的段落整段不送', async () => {
  const env = makeEnv({ gmStore: paired(), page: literalPage });
  const before = pageSnap(env);
  await trigger(env, INL_M('google', { inlineMinUnits: 1 }));
  const items = sentItems(env);
  assert.deepEqual(items.filter((it) => it.units).map((it) => [it.text, it.units]), [[KB_SRC, 2]]);
  const all = items.map((it) => it.text).join('\n');
  for (const bad of ['BLOCKKEY', 'HIDDENOUT', 'EDITVAR', 'alpha', 'beta', '42']) assert.ok(!all.includes(bad), `不該送出：${bad}`);
  assert.ok(!/Ctrl\s*\+/.test(all), '只有按鍵和符號的段落不送');
  assert.deepEqual(skipTotals(env), { few: 3 });
  await answerAll(env, (rec) => (rec.body.items.some((it) => it.units) ? inlineServer(() => KB_OUT)(rec) : markEcho(rec)));
  assert.deepEqual(kidsText(byId(env, 'kb')), ['要儲存檔案，請按 ', '<k1>Ctrl', ' 鍵 和 ', '<k2>S', '。'], '按鍵原樣、多寫的字移到標記外、先後照譯文');
  assert.equal(byId(env, 'keys').textContent, 'Ctrl+C');
  assert.equal(byId(env, 'sum').textContent, 'alpha + beta = 42');
  click(env);
  await settle(env);
  assert.equal(pageSnap(env), before, '還原後和觸發前完全相同');
  assert.deepEqual(env.by('web-error'), []);

  const claude = makeEnv({ gmStore: paired(), page: literalPage });
  await trigger(claude, INL_M('haiku', { inlineMinUnits: 1 }));
  const kb = sentItems(claude).find((it) => /Press/.test(it.text));
  assert.equal(kb.text, `${MK(1, 'Press')} ${MK(2, 'Ctrl')} ${MK(3, 'and')} ${MK(4, 'S')} ${MK(5, 'to save the file.')}`, 'Claude：舊格式，句子含按鍵名');
  assert.equal(kb.marks, 5);
  for (const it of sentItems(claude)) assert.ok(!hasKey(it, 'units'), 'Claude：不帶 units');
});

// 0.15.40：原樣單位的編號 asIs 一起送（plans/imt-lite-web-inline-keep.md）——Google 路徑的伺服器照它送 translate="no"、用它驗
function asIsPage(h, dom) {
  dom.html.setAttribute('lang', 'en');
  dom.body.appendChild(h('main', { id: 'm' },
    h('p', { id: 'mx' }, 'The ', h('code', { id: 'x1' }, 'for'), ' statement walks ', h('a', { href: '/seq', id: 'x2' }, 'sequences'), ' until you press ',
      h('kbd', { id: 'x3' }, 'Ctrl'), ' to stop it.', h('sup', { id: 'x4' }, '[17]'), ' It is simple.'),
    h('p', { id: 'lk' }, h('a', { href: '/r', id: 'l1' }, 'Red cars'), ' met ', h('a', { href: '/b', id: 'l2' }, 'blue vans'), ' today.'),
  ));
}
const AS_SRC = `The ${MK(1, 'for')} statement walks ${MK(2, 'sequences')} until you press ${MK(3, 'Ctrl')} to stop it.${MK(4, '[17]')} It is simple.`;
const AS_OUT = `${MK(1, 'for')}語句會走訪${MK(2, '序列')}，直到你按下${MK(3, 'Ctrl')}為止。${MK(4, '[17]')}很簡單。`;

test('0.15.40 asIs：行內重排的 item 帶原樣單位的編號（程式碼、按鍵、引用編號；1 起算，等於 keep 為真的位置）、真的伺服器驗證收得下；只有可翻連結的段落不帶 asIs 鍵；Claude 照舊不走行內重排', async () => {
  const { validateWebpageRequest } = require('../webpage.js');
  const env = makeEnv({ gmStore: paired(), page: asIsPage });
  const before = pageSnap(env);
  await trigger(env, INL_M('google', { inlineMinUnits: 1 }));
  const items = sentItems(env);
  const mx = items.find((it) => /statement/.test(it.text));
  const lk = items.find((it) => /Red cars/.test(it.text));
  assert.deepEqual(mx, { id: mx.id, text: AS_SRC, units: 4, asIs: [1, 3, 4] });
  assert.deepEqual(lk, { id: lk.id, text: LK_SRC, units: 2 }, '沒有原樣單位：不帶 asIs');
  for (const r of env.syncs()) {
    const norm = validateWebpageRequest(JSON.parse(JSON.stringify(r.body)));
    assert.deepEqual(norm.items.map((it) => it.asIs), r.body.items.map((it) => it.asIs), '伺服器正規化後 asIs 不變');
  }
  // 送出的 asIs 和解碼時的 keep 是同一份：原樣單位（1、3、4）照原文顯示，可翻單位（2）用譯文
  const keep = [true, false, true, true];
  assert.deepEqual(keep.flatMap((k, i) => (k ? [i + 1] : [])), mx.asIs);
  assert.deepEqual(us.webInlineDecode(AS_OUT, AS_SRC, false, keep).units, ['for', '序列', 'Ctrl', '[17]']);
  await answerAll(env, (rec) => (rec.body.items.some((it) => it.units) ? inlineServer((it) => (/statement/.test(it.text) ? AS_OUT : LK_OUT))(rec) : markEcho(rec)));
  assert.deepEqual(kidsText(byId(env, 'mx')).filter((t) => t !== ''), ['<x1>for', '語句會走訪', '<x2>序列', '，直到你按下', '<x3>Ctrl', '為止。', '<x4>[17]', '很簡單。']);
  click(env);
  await settle(env);
  assert.equal(pageSnap(env), before, '還原後和觸發前完全相同');
  assert.deepEqual(env.by('web-error'), []);
  const claude = makeEnv({ gmStore: paired(), page: asIsPage });
  await trigger(claude, INL_M('haiku', { inlineMinUnits: 1 }));
  for (const it of sentItems(claude)) assert.ok(!hasKey(it, 'asIs'), 'Claude：舊格式、不帶 asIs');
});

// 0.15.35：標了不翻譯的行內程式碼（plans/imt-lite-web-inline-literal.md 第二筆）
// 真機：docs.python.org/3/tutorial/controlflow.html（Sphinx：<a><code class="… notranslate"><span class="pre">range()</span></code></a>）
function sphinxPage(h, dom) {
  dom.html.setAttribute('lang', 'en');
  const lit = (id, t) => h('a', { href: '/x', id }, h('code', { class: 'docutils literal notranslate' }, h('span', { class: 'pre' }, t)));
  dom.body.appendChild(h('main', { id: 'm' },
    h('p', { id: 'sx' }, 'To iterate, you can combine ', lit('s1', 'range()'), ' and ', lit('s2', 'len()'), ' as follows:'),
    h('p', { id: 'tn' }, 'Use ', h('code', { id: 't1', translate: 'no' }, 'pip'), ' to install packages.'),
    h('p', { id: 'kn' }, 'Hit ', h('kbd', { id: 'n1', class: 'notranslate' }, 'Esc'), ' to close the dialog.'),
    // 照舊整個略過：一般元素上的不翻譯標記、藏著的程式碼、區塊樣式的
    h('p', { id: 'br' }, 'Read the ', h('span', { class: 'notranslate' }, 'BRANDNAME'), ' review today.'),
    h('p', { id: 'hc' }, 'Call ', h('code', { class: 'notranslate', css: { display: 'none' } }, 'HIDDENCODE'), ' right now please.'),
    h('p', { id: 'bc' }, 'Run ', h('code', { class: 'notranslate', css: { display: 'block' } }, 'BLOCKCODE'), ' and wait here.'),
  ));
}
const SX_SRC = `To iterate, you can combine ${MK(1, 'range()')} and ${MK(2, 'len()')} as follows:`;
const SX_OUT = `要走訪序列的索引，可以把 ${MK(2, 'len()')} 和 ${MK(1, 'range( )')} 合起來用：`;
const TN_SRC = `Use ${MK(1, 'pip')} to install packages.`;
const KN_SRC = `Hit ${MK(1, 'Esc')} to close the dialog.`;

test('0.15.35 標了不翻譯（.notranslate／translate="no"）的行內程式碼（<code>、<kbd>）收進句子當原樣單位：送出的句子含程式碼、譯文裡「and」有翻、程式碼原樣跟著搬；一般元素的不翻譯標記、藏著的、區塊樣式的照舊不送', async () => {
  const env = makeEnv({ gmStore: paired(), page: sphinxPage });
  const before = pageSnap(env);
  await trigger(env, INL_M('google', { inlineMinUnits: 1 }));
  const items = sentItems(env);
  assert.deepEqual(items.filter((it) => it.units).map((it) => [it.text, it.units]), [[SX_SRC, 2], [TN_SRC, 1], [KN_SRC, 1]]);
  const all = items.map((it) => it.text).join('\n');
  for (const bad of ['BRANDNAME', 'HIDDENCODE', 'BLOCKCODE']) assert.ok(!all.includes(bad), `不該送出：${bad}`);
  assert.deepEqual(skipTotals(env), { few: 3 });
  const outOf = (it) => (/iterate/.test(it.text) ? SX_OUT : /pip/.test(it.text) ? `用 ${MK(1, 'pip')} 安裝套件。` : `按 ${MK(1, 'Esc')} 關閉對話框。`);
  await answerAll(env, (rec) => (rec.body.items.some((it) => it.units) ? inlineServer(outOf)(rec) : markEcho(rec)));
  assert.deepEqual(kidsText(byId(env, 'sx')), ['要走訪序列的索引，可以把 ', '<s2>len()', ' 和 ', '<s1>range()', ' 合起來用：'], '程式碼原樣、先後照譯文');
  assert.deepEqual(kidsText(byId(env, 'tn')), ['用 ', '<t1>pip', ' 安裝套件。']);
  assert.deepEqual(kidsText(byId(env, 'kn')), ['按 ', '<n1>Esc', ' 關閉對話框。']);
  click(env);
  await settle(env);
  assert.equal(pageSnap(env), before, '還原後和觸發前完全相同');
  assert.deepEqual(env.by('web-error'), []);
});

// 程式文件的方法簽名（plans/imt-lite-code-signature.md）：簽名容器（Sphinx 的 sig-object／sig-name…、javadoc 的 member-signature、
// rustdoc 的 code-header）裡的字當程式碼。真機：docs.python.org/3/tutorial/datastructures.html（Google 把 list.pop 翻成「列表。流行音樂」）
function sigPage(h, dom) {
  dom.html.setAttribute('lang', 'en');
  const S = (cls, ...kids) => h('span', { class: cls }, ...kids);
  const pre = (t) => S('pre', t);
  const sphinx4 = (id, name, param, ...tail) => h('dt', { class: 'sig sig-object py', id },
    S('sig-prename descclassname', pre('list.')), S('sig-name descname', pre(name)), S('sig-paren', '('),
    h('em', { class: 'sig-param' }, S('n', pre(param))), S('sig-paren', ')'), ...tail, h('a', { class: 'headerlink', href: `#${id}` }, '¶'));
  dom.body.appendChild(h('main', { id: 'm' },
    // 1. Sphinx 4 以後
    h('dl', { class: 'py method' }, sphinx4('list.append', 'append', 'x'),
      h('dd', {}, h('p', { id: 'd1' }, 'Add an item to the end of the sequence.'))),
    // 2. Sphinx 3：<code class="sig-name descname">、<em class="sig-param">；dt 自己沒有 class
    h('dl', { class: 'method' }, h('dt', { id: 'list.pop' }, h('code', { class: 'sig-prename descclassname' }, 'list.'), h('code', { class: 'sig-name descname' }, 'pop'),
      S('sig-paren', '('), S('optional', '['), h('em', { class: 'sig-param' }, 'i'), S('optional', ']'), S('sig-paren', ')')),
    h('dd', {}, h('p', { id: 'd2' }, 'Remove the item at the given position and return it.'))),
    // 3. 詞彙表（dt 沒有簽名 class）
    h('dl', { class: 'glossary simple' }, h('dt', { id: 'term-argument' }, 'argument', h('a', { class: 'headerlink', href: '#term-argument' }, '¶')),
      h('dd', {}, h('p', { id: 'd3' }, 'A value passed to a function when calling it.'))),
    // 4. 欄位清單
    h('dl', { class: 'field-list simple' }, h('dt', { class: 'field-odd', id: 'fl' }, 'Parameters', S('colon', ':')),
      h('dd', { class: 'field-odd' }, h('p', { id: 'd4' }, h('strong', {}, 'x'), ' – the value to add to the sequence'))),
    // 5. dt 裡簽名後面接說明
    h('dl', {}, h('dt', { id: 'f5' }, h('span', { class: 'sig-name descname', id: 'f5n' }, 'Foo'), ' — a helper class for bars')),
    // 6. javadoc（JDK 16 以後）
    h('section', { class: 'detail' }, h('div', { class: 'member-signature', id: 'j6' }, S('modifiers', 'public'), ' ', S('return-type', 'int'), ' ', S('element-name', 'size'), '()'),
      h('div', { class: 'block', id: 'd6' }, 'Returns the number of elements in this collection.')),
    // 7. rustdoc（docs.rs）
    h('section', { class: 'method', id: 'method.len' }, h('h4', { class: 'code-header', id: 'r7' }, 'pub fn ', h('a', { href: '#method.len', class: 'fn' }, 'len'), '(&self) -> ',
      h('a', { class: 'primitive', href: '/u' }, 'usize'))),
    h('div', { class: 'docblock' }, h('p', { id: 'd7' }, 'Returns how many elements the vector holds.')),
    // 8. 帶「[source]」的 dt.sig（往安全方向錯：連結字跟著留原文）
    h('dl', { class: 'py method' }, sphinx4('list.extend', 'extend', 'iterable', h('a', { class: 'reference internal', href: '/src' }, S('viewcode-link', pre('[source]')))),
      h('dd', {}, h('p', { id: 'd8' }, 'Grow the sequence by adding every item from the input.'))),
    // 9. 被切成子段落的簽名容器：子元素是區塊、各自成段，子段落的根元素自己沒有簽名 class
    h('div', { class: 'member-signature', id: 'j9' }, h('div', { class: 'modifiers', id: 'j9a' }, 'public static'),
      h('div', { class: 'decl', id: 'j9b' }, 'int ', S('element-name', 'max'), '(int a, int b)')),
    // 10. 不是簽名容器：論壇簽名檔、<tt> 包的一般文字
    h('div', { class: 'sig', id: 'g1' }, 'Posted from my phone, have a nice day'),
    h('div', { class: 'signature', id: 'g2' }, 'Best regards to everyone here'),
    h('p', { id: 'g3' }, h('tt', { css: { display: 'inline' } }, 'This sentence is ordinary prose in a tt tag')),
  ));
}
const SIG_EL_IDS = ['list.append', 'list.pop', 'j6', 'r7', 'list.extend', 'j9'];
const SIG_TR_IDS = ['d1', 'd2', 'term-argument', 'd3', 'fl', 'd4', 'd6', 'd7', 'd8', 'g1', 'g2', 'g3'];
// 簽名的識別字都沒送出（整字比對：說明裡的 length 之類不算）
const SIG_LEAK_RE = /append|list\.|extend|pub fn|\[source\]|\b(?:pop|size|len|usize|public|static|max|int|iterable)\b/;

test('程式文件的方法簽名：簽名容器（Sphinx 4／3、javadoc、rustdoc，含被切成子段落的）不送、DOM 不動；說明、詞彙表、欄位清單、論壇簽名檔、<tt> 一般文字照翻；dt 裡簽名後面的說明照翻、簽名是原樣單位；Google（行內重排）／Claude／雙語一致；還原相同', async () => {
  const cases = [
    ['google', INL_M('google', { inlineMinUnits: 1 })],
    ['haiku', INL_M('haiku', { inlineMinUnits: 1 })],
    ['dual', SETTINGS({ webpage: { immediateChars: 99999 } })],
  ];
  const skips = [];
  for (const [tag, settings] of cases) {
    const env = makeEnv({ gmStore: paired(), page: sigPage });
    const before = pageSnap(env);
    const sig0 = SIG_EL_IDS.map((id) => snap(byId(env, id)));
    await trigger(env, settings);
    const first = sentItems(env);
    await answerAll(env, inlineServer((it) => `譯:${it.text}`));
    await settle(env);
    const items = sentItems(env);
    const all = items.map((it) => stripMarks(it.text)).join('\n');
    assert.ok(!SIG_LEAK_RE.test(all), `${tag}：簽名的字不該送出：${(all.match(SIG_LEAK_RE) || [])[0]}`);
    for (const want of ['Add an item to the end', 'Remove the item at the given position', 'argument', 'A value passed to a function', 'Parameters',
      'the value to add', 'Returns the number of elements', 'Returns how many elements', 'Grow the sequence by adding',
      'Posted from my phone, have a nice day', 'Best regards to everyone here', 'This sentence is ordinary prose in a tt tag', 'a helper class for bars']) {
      assert.ok(all.includes(want), `${tag}：該送出：${want}`);
    }
    SIG_EL_IDS.forEach((id, i) => {
      assert.equal(snap(byId(env, id)), sig0[i], `${tag}：簽名元素 DOM 不變：${id}`);
      assert.equal(nextTr(byId(env, id)), null, `${tag}：簽名後面沒有譯文行：${id}`);
    });
    for (const id of ['j9a', 'j9b']) assert.equal(nextTr(byId(env, id)), null, `${tag}：被切開的簽名子段落沒有譯文行：${id}`);
    for (const id of SIG_TR_IDS) {
      const el = byId(env, id);
      const tr = nextTr(el);
      assert.ok(el.textContent.includes('譯:') || (tr && tr.textContent.includes('譯:')), `${tag}：有寫回譯文：${id}`);
    }
    // 5：簽名後面的說明照翻、簽名本身不改
    assert.equal(byId(env, 'f5n').textContent, 'Foo', `${tag}：dt 裡的簽名原樣`);
    assert.ok(byId(env, 'f5').textContent.includes('譯:'), `${tag}：dt 裡簽名後面的說明有譯文`);
    if (tag === 'google') {
      const f5 = first.find((it) => /helper class/.test(it.text));
      assert.deepEqual(f5, { id: f5.id, text: `${MK(1, 'Foo')} — a helper class for bars`, units: 1, asIs: [1], kind: 'label' }, 'Google：簽名是原樣單位（dt 照舊是 label）');
    }
    skips.push(env.by('web-scan')[0].skipped);
    click(env);
    await settle(env);
    assert.equal(pageSnap(env), before, `${tag}：還原後和觸發前完全相同`);
    assert.deepEqual(env.by('web-error'), []);
  }
  // 略過的段落（都是 code）：1、2、8 的 dt，6 的 member-signature，7 的 code-header，9 被切開的兩段（三種模式相同）
  assert.deepEqual(skips, [7, 7, 7], JSON.stringify(skips));
});

// 0.15.36：外殼（plans/imt-lite-web-inline-box.md）——段落元素底下只有一個帶字的子元素、行內元素夾在它裡面
// 真機：docs.python.org 側欄目錄 <li><a>4.3. The <code>range()</code> Function</a></li>
function boxPage(h, dom) {
  dom.html.setAttribute('lang', 'en');
  const A = (t, extra = {}) => h('a', { href: '/x', ...extra }, t);
  dom.body.appendChild(h('main', { id: 'm' },
    h('ul', {}, h('li', { id: 'toc' }, h('a', { id: 'ta', href: '/r' }, '4.3. The ', h('code', { id: 'tc' }, 'range()'), ' Function'))),
    // 一層外殼＋旁邊不帶字的節點；語序會變
    h('p', { id: 'w' }, h('span', { id: 'ws' }, 'Read ', A('the guide', { id: 'w1' }), ' before ', h('b', { id: 'w2' }, 'ordering parts'), ' today.'), h('i', { id: 'wi' })),
    // 兩層外殼
    h('ul', {}, h('li', { id: 'd' }, h('span', { id: 'ds' }, h('em', { id: 'de' }, 'See ', A('this note', { id: 'd1' }), ' and ', A('that page', { id: 'd2' }), ' now.')))),
    // 不往裡走：外殼旁邊還有帶字的節點（照舊 nested）
    h('p', { id: 'mix' }, 'Note: ', h('span', {}, 'open ', A('the menu'), ' and ', A('pick one'), ' first.')),
  ));
}
const TOC_SRC = `4.3. The ${MK(1, 'range()')} Function`;
const W_SRC = `Read ${MK(1, 'the guide')} before ${MK(2, 'ordering parts')} today.`;
const W_OUT = `今天${MK(2, '訂購零件')}之前先讀${MK(1, '指南')}。`;
const D_SRC = `See ${MK(1, 'this note')} and ${MK(2, 'that page')} now.`;
const D_OUT = `現在看${MK(2, '那一頁')}和${MK(1, '這則說明')}。`;

test('0.15.36 外殼：段落元素底下只有一個帶字的子元素（<li><a>字<code>…</code>字</a></li>、<p><span>…</span></p>）→ 往裡走、在外殼裡做行內重排（最多三層）；外殼本身與旁邊的節點不動；還原相同。外殼旁邊還有帶字的節點的照舊', async () => {
  const env = makeEnv({ gmStore: paired(), page: boxPage });
  const before = pageSnap(env);
  const kids0 = Object.fromEntries(['toc', 'w', 'd', 'ds'].map((id) => [id, [...byId(env, id).childNodes]]));
  await trigger(env, INL_M('google', { inlineMinUnits: 1 }));
  const items = sentItems(env);
  assert.deepEqual(items.filter((it) => it.units).map((it) => [it.text, it.units]), [[TOC_SRC, 1], [W_SRC, 2], [D_SRC, 2]]);
  assert.deepEqual(skipTotals(env), { nested: 1 });
  const outOf = (it) => (/range/.test(it.text) ? `4.3. ${MK(1, 'range()')} 函式` : /guide/.test(it.text) ? W_OUT : D_OUT);
  await answerAll(env, (rec) => (rec.body.items.some((it) => it.units) ? inlineServer(outOf)(rec) : markEcho(rec)));
  assert.deepEqual(kidsText(byId(env, 'ta')), ['4.3. ', '<tc>range()', ' 函式']);
  assert.deepEqual(kidsText(byId(env, 'ws')), ['今天', '<w2>訂購零件', '之前先讀', '<w1>指南', '。'], '在外殼裡照譯文的先後搬');
  assert.deepEqual(kidsText(byId(env, 'de')), ['現在看', '<d2>那一頁', '和', '<d1>這則說明', '。'], '兩層外殼');
  for (const id of ['toc', 'w', 'd', 'ds']) assert.deepEqual([...byId(env, id).childNodes], kids0[id], `外殼外面的節點不動：${id}`);
  const n = env.syncs().length;
  await settle(env);
  await settle(env);
  assert.equal(env.syncs().length, n, '自己搬的不會觸發重翻');
  click(env);
  await settle(env);
  assert.equal(pageSnap(env), before, '還原後和觸發前完全相同');
  assert.deepEqual(env.by('web-error'), []);
});

test('0.15.36 外殼：搬過之後網站把外殼裡的順序改回去 → 放回原文重來（看的是外殼的子節點，不是段落元素的）', async () => {
  const env = makeEnv({ gmStore: paired(), page: boxPage });
  await trigger(env, INL_M('google', { inlineMinUnits: 1 }));
  const outOf = (it) => (/range/.test(it.text) ? `4.3. ${MK(1, 'range()')} 函式` : /guide/.test(it.text) ? W_OUT : D_OUT);
  const server = (rec) => (rec.body.items.some((it) => it.units) ? inlineServer(outOf)(rec) : markEcho(rec));
  await answerAll(env, server);
  const ws = byId(env, 'ws');
  assert.deepEqual(kidsText(ws).slice(0, 2), ['今天', '<w2>訂購零件']);
  // 網站把 <b> 搬回 <a> 後面（React 重繪那種）
  ws.insertBefore(byId(env, 'w1'), byId(env, 'w2'));
  await settle(env);
  await answerAll(env, server);
  await settle(env);
  assert.deepEqual(kidsText(ws), ['今天', '<w2>訂購零件', '之前先讀', '<w1>指南', '。'], '重新套上譯文的順序');
  click(env);
  await settle(env);
  assert.deepEqual(kidsText(ws), ['Read ', '<w1>the guide', ' before ', '<w2>ordering parts', ' today.']);
  assert.deepEqual(env.by('web-error'), []);
});

// 0.15.65：行內單位裡又夾格式（plans/yakuru-inline-nested-unit.md）——Google／PLaMo 時，安全的 nested 單位整個當一個可翻單位：
// 主節點寫整個單位的譯文、單位裡其他文字節點清空。每段都有直屬文字或第二個單位（外殼路走不通）
// 真機：英文維基 Matcha 的「(祖母昔; lit. 'grandmother's old days')」、Teapot 參考文獻「Chow & Kramer 1990, p. 66.」
const NU_LONG = 'alpha beta gamma delta '.repeat(10);   // 230 字：超過 PLaMo 的單位上限（200）
function nestedUnitPage(h, dom) {
  dom.html.setAttribute('lang', 'en');
  const A = (t, extra = {}) => h('a', { href: '/x', ...extra }, t);
  dom.body.appendChild(h('main', { id: 'm' },
    // 合併的
    h('p', { id: 'g' }, 'The brand ', h('span', { id: 'gb' }, h('i', {}, 'Baba Mukashi')), ' ',
      h('span', { id: 'gl' }, '(', h('span', { lang: 'ja' }, '祖母昔'), '; ', h('abbr', { title: 'literal translation', id: 'gla' }, 'lit.'), " '",
        h('span', { id: 'gt' }, "grandmother's old days"), "')"), ' was first.'),
    h('p', { id: 'r' }, h('span', { id: 'rr' }, h('a', { href: '/c', id: 'rl' }, 'Chow ', h('span', {}, '&'), ' Kramer 1990'), ', p. 66.'), ' and ', A('more'), '.'),
    h('p', { id: 'k' }, h('a', { href: '/k', id: 'ka' }, h('i', { id: 'ki' }, 'Kissa'), ' Yōjōki'), ' was written by ', A('Eisai', { href: '/e' }), ' in 1211.'),
    h('p', { id: 'b' }, 'A ', h('span', { id: 'bs' }, '[', h('i', { id: 'bi' }, 'needs update'), ']'), ' note and ', A('link'), '.'),
    // 沒有 href 的 <a>（錨點）不算連結（isLinkEl）：照一般行內元素算，可以合併
    h('p', { id: 'an' }, 'Say ', h('span', { id: 'ans' }, 'one ', h('a', { name: 'x', id: 'ana' }, 'anchor'), ' two'), ' and ', A('more'), '.'),
    // 真的不畫的子樹（display:none）留在原位也看不到：不擋合併（Codex review 1）
    h('p', { id: 'dn' }, 'Keep ', h('span', { id: 'dns' }, 'the ', h('span', { css: { display: 'none' } }, 'secret'), ' words here'), ' and ', A('go'), '.'),
    // 照舊 nested 的
    h('p', { id: 's' }, 'See ', h('b', {}, 'Word', h('sup', {}, h('a', { href: '/n' }, '[a]')), ' here'), ' and ', A('this'), '.'),
    h('p', { id: 'n' }, 'It is ', h('span', {}, 'about 1.5×10', h('sup', {}, '6'), ' km away'), ' from ', A('here'), '.'),
    h('p', { id: 'f' }, 'Try ', h('span', {}, 'the ', h('span', { css: { borderBottomWidth: '1px', borderBottomStyle: 'solid' } }, 'boxed'), ' label text'), ' and ', A('go'), '.'),
    h('p', { id: 'c' }, 'See ', h('b', {}, 'press ', h('kbd', {}, 'Ctrl+S'), ' now'), ' and ', A('this'), '.'),
    h('p', { id: 'two' }, 'Read ', h('span', {}, 'the ', A('A'), ' and ', A('B'), ' notes'), ' today.'),
    h('p', { id: 'long' }, 'Big ', h('span', { id: 'ls' }, NU_LONG, h('i', {}, 'tail'), ' end'), ' and ', A('go'), '.'),
    h('p', { id: 'no' }, 'Pick ', h('span', {}, 'first ', h('span', { translate: 'no' }, 'Brand'), ' second'), ' and ', A('go'), '.'),
    h('p', { id: 'ru' }, 'Read ', h('span', {}, 'the ', h('ruby', {}, '漢', h('rt', {}, 'かん')), ' sign'), ' and ', A('go'), '.'),
    h('p', { id: 'ic' }, 'Tap ', h('span', {}, 'the ', h('i', { class: 'material-icons' }, 'search'), ' icon'), ' and ', A('go'), '.'),
    h('p', { id: 'br' }, 'Use ', h('span', {}, 'line one', h('br', {}), 'line two'), ' and ', A('go'), '.'),
    // aria-hidden 只對讀屏藏、畫面上看得到：和 translate="no" 一樣算「看得到但不在 P.tn」（Codex review 1）
    h('p', { id: 'ah' }, 'Mind ', h('span', {}, 'the important ', h('span', { 'aria-hidden': 'true' }, 'Brand'), ' carefully'), ' and ', A('go'), '.'),
    // 內層連結（有 href）的字母沒過半：合併的話主節點在連結外、連結會被清空（沒有可點的地方）→ 照舊 nested（Codex review 2）
    h('p', { id: 'lk' }, 'Say ', h('span', { id: 'lks' }, 'one ', h('a', { href: '/x', id: 'lka' }, 'link'), ' two'), ' and ', A('more'), '.'),
  ));
}
const NU_SRC = {
  g: `The brand ${MK(1, 'Baba Mukashi')} ${MK(2, "(祖母昔; lit. 'grandmother's old days')")} was first.`,
  r: `${MK(1, 'Chow & Kramer 1990, p. 66.')} and ${MK(2, 'more')}.`,
  k: `${MK(1, 'Kissa Yōjōki')} was written by ${MK(2, 'Eisai')} in 1211.`,
  b: `A ${MK(1, '[needs update]')} note and ${MK(2, 'link')}.`,
  an: `Say ${MK(1, 'one anchor two')} and ${MK(2, 'more')}.`,
  dn: `Keep ${MK(1, 'the words here')} and ${MK(2, 'go')}.`,
  long: `Big ${MK(1, `${NU_LONG.trim()} tail end`)} and ${MK(2, 'go')}.`,
};
const NU_OUT = {
  g: `品牌${MK(1, '婆婆昔日')}${MK(2, '（祖母昔；字面意思「祖母的往昔」）')}最早出現。`,
  r: `${MK(1, 'Chow 與 Kramer 1990，第 66 頁。')}和${MK(2, '更多')}。`,
  k: `${MK(2, '榮西')}於 1211 年寫了${MK(1, '喫茶養生記')}。`,
  b: `一則${MK(1, '[需要更新]')}註記和${MK(2, '連結')}。`,
  an: `說${MK(1, '一個錨點兩個')}和${MK(2, '更多')}。`,
  dn: `保留${MK(1, '這些字')}和${MK(2, '走')}。`,
  long: `大段${MK(1, '很長的說明')}和${MK(2, '走')}。`,
};
// Claude 的 #g（改動前的 payload，逐字）
const NU_CLAUDE_G = (id) => ({ id, text: `${MK(1, 'The brand')} ${MK(2, 'Baba Mukashi')} ${MK(3, '(')}${MK(4, '祖母昔')}${MK(5, ';')} ${MK(6, 'lit.')} ${MK(7, "'")}${MK(8, "grandmother's old days")}${MK(9, "')")} ${MK(10, 'was first.')}`, marks: 10, keep: [2, 4, 6, 8, 10] });
const nuKey = (text) => Object.keys(NU_SRC).find((k) => NU_SRC[k] === text);
const nuServer = (out = (k) => NU_OUT[k]) => (rec) => (rec.body.items.some((it) => it.units) ? inlineServer((it) => out(nuKey(it.text), it))(rec) : markEcho(rec));
const NU_IDS = ['g', 'r', 'k', 'b', 'an', 'dn', 's', 'n', 'f', 'c', 'two', 'long', 'no', 'ru', 'ic', 'br', 'ah', 'lk'];
// #lk 照舊 nested 時的 payload（和改動前相同）
const NU_LK_MARKS = `${MK(1, 'Say')} ${MK(2, 'one')} ${MK(3, 'link')} ${MK(4, 'two')} ${MK(5, 'and')} ${MK(6, 'more')}${MK(7, '.')}`;
const nuTexts = (env) => Object.fromEntries(NU_IDS.map((id) => [id, textsUnder(byId(env, id))]));

test('0.15.65 行內單位裡又夾格式：PLaMo／Google 時安全的 nested 單位整個當一個可翻單位——主節點寫整個單位的譯文（內層連結過半放進連結；沒有 href 的錨點不算連結）、其他文字節點清空（[需要更新] 不會變 [[需要更新]]）、display:none 的子樹不擋；上下標、帶數字的節點、非主節點有框、程式碼、兩個內層連結、連結占少數、PLaMo 太長、translate="no"、aria-hidden、ruby、圖示、內部 <br> 照舊 nested；還原相同', async () => {
  for (const model of ['plamo', 'google']) {
    const env = makeEnv({ gmStore: paired(), page: nestedUnitPage });
    const before = pageSnap(env);
    const texts0 = nuTexts(env);
    await trigger(env, INL_M(model, { inlineMinUnits: 1 }));
    await answerAll(env, nuServer());
    const items = sentItems(env);
    const want = model === 'plamo' ? ['g', 'r', 'k', 'b', 'an', 'dn'] : ['g', 'r', 'k', 'b', 'an', 'dn', 'long'];
    assert.deepEqual(items.filter((it) => it.units).map((it) => [it.text, it.units, hasKey(it, 'asIs')]), want.map((k) => [NU_SRC[k], 2, false]), `${model}：合併的單位送 units（可翻單位，沒有 asIs）`);
    assert.deepEqual(skipTotals(env), { nested: model === 'plamo' ? 12 : 11 }, `${model}：其餘照舊 nested`);
    const lk = items.find((it) => /Say/.test(it.text) && /link/.test(it.text));
    assert.deepEqual([lk.text, lk.marks, hasKey(lk, 'units')], [NU_LK_MARKS, 7, false], `${model}：連結占少數的 #lk 照舊送 marks（和改動前相同）`);
    const t = nuTexts(env);
    assert.deepEqual(textsUnder(byId(env, 'gl')), ['', '', '', '', '', '（祖母昔；字面意思「祖母的往昔」）', ''], `${model}：說明的譯文寫進字母最多的 #gt（不寫進「lit.」縮寫）；標點節點都清空`);
    assert.deepEqual(textsUnder(byId(env, 'gb')), ['婆婆昔日']);
    assert.deepEqual(textsUnder(byId(env, 'rr')), ['', '', 'Chow 與 Kramer 1990，第 66 頁。', ''], `${model}：連結占過半 → 放進連結裡字母最多的節點`);
    assert.equal(byId(env, 'rl').getAttribute('href'), '/c', '連結還在');
    assert.deepEqual(textsUnder(byId(env, 'ka')), ['', '喫茶養生記'], `${model}：單位本身是連結：放進字母最多的 Yōjōki`);
    assert.deepEqual(textsUnder(byId(env, 'bs')), ['', '[需要更新]', ''], `${model}：方括號節點清空`);
    assert.equal(byId(env, 'bs').textContent, '[需要更新]', '不是 [[需要更新]]');
    assert.deepEqual(textsUnder(byId(env, 'ans')), ['', '一個錨點兩個', ''], `${model}：沒有 href 的錨點不算連結：放進字母最多的節點`);
    assert.deepEqual(textsUnder(byId(env, 'lks')), ['譯:one ', '譯:link', ' 譯:two'], `${model}：連結占少數 → 照舊 marks、每個節點各自寫回`);
    assert.notEqual(byId(env, 'lka').textContent, '', '內層連結沒被清空、還點得到');
    if (model === 'google') assert.deepEqual(textsUnder(byId(env, 'ls')), ['很長的說明', '', '']);
    else assert.ok(t.long.every((s) => /^譯:/.test(s.trim())), 'PLaMo：太長的照舊 marks');
    assert.deepEqual(textsUnder(byId(env, 'dns')), ['', 'secret', '這些字'], `${model}：display:none 的字不在 P.tn、原樣留著（看不到）`);
    for (const id of ['s', 'n', 'f', 'c', 'two', 'no', 'ru', 'ic', 'br', 'ah', 'lk']) {
      assert.equal(t[id].length, texts0[id].length, `${id}：照舊 marks、節點數不變`);
      assert.ok(t[id].some((s) => /^\s*譯:/.test(s)), `${id}：照舊 marks 寫回`);
    }
    assert.deepEqual(textsUnder(byId(env, 'no')).filter((s) => s === 'Brand'), ['Brand'], 'translate="no" 的字原樣');
    assert.deepEqual(textsUnder(byId(env, 'ah')).filter((s) => s === 'Brand'), ['Brand'], 'aria-hidden 的字原樣、位置不變');
    const n = env.syncs().length;
    await settle(env);
    await settle(env);
    assert.equal(env.syncs().length, n, `${model}：清空的節點不會被當成網頁變動而重翻`);
    click(env);
    await settle(env);
    assert.equal(pageSnap(env), before, `${model}：還原後和觸發前完全相同（清空的節點都放回原文）`);
    assert.deepEqual(nuTexts(env), texts0);
    assert.deepEqual(env.by('web-error'), []);
    noLeak(env, 'Kramer', 'grandmother', '祖母');
  }
});

test('0.15.65 行內單位裡又夾格式：模型把合併的單位原樣回傳（PLaMo 常把外來詞留英文）→ 整個單位都不寫、斜體還在；其他單位照常', async () => {
  const env = makeEnv({ gmStore: paired(), page: nestedUnitPage });
  const ka0 = textsUnder(byId(env, 'ka'));
  const ki = byId(env, 'ki');
  await trigger(env, INL_M('plamo', { inlineMinUnits: 1 }));
  await answerAll(env, nuServer((k) => (k === 'k' ? `${MK(2, '榮西')}於 1211 年寫了${MK(1, 'Kissa  Yōjōki')}。` : NU_OUT[k])));
  assert.deepEqual(textsUnder(byId(env, 'ka')), ka0, '每個文字節點的值與翻譯前完全相同');
  assert.equal(byId(env, 'ka').childNodes[0], ki, '<i> 還在');
  assert.ok(textsUnder(byId(env, 'k')).some((s) => s.includes('榮西')), '同段的其他單位照常');
  assert.deepEqual(textsUnder(byId(env, 'bs')), ['', '[需要更新]', ''], '其他段照常');
  assert.deepEqual(env.by('web-error'), []);
});

// 切換顯示方式（模型照舊是 PLaMo：switchMode 的設定沒帶模型，會被當成換了引擎而重送）
async function nuSwitch(env, mode) {
  ballClick(env);
  tap(seg(env, 'mode', mode));
  reply(lastQuick(env), 200, quickOk({ general: { displayMode: mode }, models: { webpage: 'plamo' }, webpage: { immediateChars: 99999 } }));
  ballClick(env);
  await settle(env);
}

test('0.15.65 行內單位裡又夾格式：僅譯文 → 雙語（原文節點全部放回、不留空字串，譯文整段插入）→ 僅譯文（和第一次相同），來回不重送；網站改了被清空的節點 → 當新原文重送', async () => {
  const env = makeEnv({ gmStore: paired(), page: nestedUnitPage });
  const texts0 = nuTexts(env);
  await trigger(env, INL_M('plamo', { inlineMinUnits: 1 }));
  await answerAll(env, nuServer());
  const first = nuTexts(env);
  const n = env.syncs().length;
  await nuSwitch(env, 'dual');
  assert.deepEqual(nuTexts(env), texts0, '雙語：原文節點全部放回（沒有空字串）');
  const trG = trOf(byId(env, 'g')) || nextTr(byId(env, 'g'));
  assert.ok(trG, '雙語：#g 有譯文');
  assert.equal(trG.textContent, '品牌婆婆昔日（祖母昔；字面意思「祖母的往昔」）最早出現。');
  await nuSwitch(env, 'translation');
  assert.deepEqual(nuTexts(env), first, '切回僅譯文：和第一次相同');
  assert.equal(allTr(env).length, 0);
  assert.equal(env.syncs().length, n, '來回都不重送');
  // 網站把被清空的節點（連結裡的「Chow 」）改成新的字 → 當新原文重送（主節點照新原文的譯文寫）
  byId(env, 'rl').childNodes[0].nodeValue = 'Chou ';
  await settle(env);
  const resent = sentItems(env).slice(-1)[0];
  assert.equal(resent.text, `${MK(1, 'Chou & Kramer 1990, p. 66.')} and ${MK(2, 'more')}.`);
  await answerAll(env, nuServer((k, it) => (it.text.includes('Chou') ? `${MK(1, '周與 Kramer 1990，第 66 頁。')}和${MK(2, '更多')}。` : NU_OUT[k])));
  assert.deepEqual(textsUnder(byId(env, 'rr')), ['', '', '周與 Kramer 1990，第 66 頁。', '']);
  click(env);
  await settle(env);
  assert.deepEqual(textsUnder(byId(env, 'rr')), ['Chou ', '&', ' Kramer 1990', ', p. 66.'], '還原：放回網站改過的新原文');
  assert.deepEqual(env.by('web-error'), []);
});

test('0.15.65 行內單位裡又夾格式：Claude 照舊——全部 nested、payload 是 marks（和改動前逐字相同）', async () => {
  const env = makeEnv({ gmStore: paired(), page: nestedUnitPage });
  await trigger(env, INL());
  await answerAll(env, markEcho);
  const items = sentItems(env);
  for (const it of items) assert.ok(!hasKey(it, 'units'), `不帶 units：${it.text.slice(0, 30)}`);
  assert.equal(items.filter((it) => it.marks > 1).length, 18, '18 段都送 marks（#c 的程式碼被替身改掉、之後照舊逐節點重送）');
  assert.deepEqual(skipTotals(env), { nested: 18 });
  const g = items.find((it) => /Baba/.test(it.text));
  assert.deepEqual(g, NU_CLAUDE_G(g.id));
  assert.deepEqual(env.by('web-error'), []);
});

test('0.15.65 WEB_PLAMO_UNIT_MAX 是伺服器 PLaMo 網頁切片長度（CALLER_LIMITS.webpage.maxChunkChars）的一半', () => {
  const { CALLER_LIMITS } = require('../plamo-translate');
  assert.equal(us.WEB_PLAMO_UNIT_MAX * 2, CALLER_LIMITS.webpage.maxChunkChars);
});

// ---- 0.15.66 超過 60 個文字節點的段落（plans/yakuru-backlog-batch4.md 問題 2）----
// 真機：英文維基 Avogadro constant 首段（Parsoid HTML 數起來 73 個文字節點：引用編號的 [ 1 ]、上下標、texhtml）
const NB66 = ' ';
function avogadroPage(h, dom) {
  dom.html.setAttribute('lang', 'en');
  const cite = (n) => h('sup', { class: 'reference' }, h('a', { href: `#c${n}` }, h('span', { class: 'cite-bracket' }, '['), String(n), h('span', { class: 'cite-bracket' }, ']')));
  const link = () => h('link', { rel: 'mw-deduplicated-inline-style', href: 'mw-data:x', css: { display: 'none' } });
  const a = (t, id) => h('a', { href: `/wiki/${t.replace(/ /g, '_')}`, ...(id ? { id } : {}) }, t);
  dom.body.appendChild(h('main', { id: 'm' },
    h('p', { id: 'av' },
      'In ', a('chemistry', 'av-chem'), ', the ', h('b', {}, 'Avogadro constant'), ', commonly denoted ', link(),
      h('span', { class: 'texhtml' }, h('b', {}, h('i', { id: 'av-n' }, 'N'), h('sub', { id: 'av-sub' }, 'A'))), ',', cite(1), cite(2),
      ' is a conversion constant or ratio between an ', a('amount of substance'), ' and the number of particles that it contains. The particles in question are any designated elementary entity, such as ',
      a('molecules'), ', ', a('atoms'), ', ', a('ions'), ', or ', a('ion pairs'), '.  It is an ', a('SI defining constant'), ' with the exact value ',
      h('span', { class: 'nowrap' }, h('span', { 'data-sort-value': '7023602214076000000♠' }), '6.022', h('span', { css: { marginLeft: '.25em' } }, '140'),
        h('span', { css: { marginLeft: '.25em' } }, '76'), h('span', { css: { marginLeft: '0.25em', marginRight: '0.15em' } }, '×'), '10', h('sup', { id: 'av-exp' }, '23'), `${NB66}mol`, h('sup', {}, '−1')),
      ' (', a('reciprocal mole'), ').', cite(3), cite(4),
      ' The numerical value of this constant when expressed in terms of the mole is known as the ', h('b', {}, 'Avogadro number'), ', commonly denoted ', link(),
      h('span', { class: 'texhtml' }, h('i', {}, 'N'), h('sub', {}, '0')), '.', cite(5), cite(6),
      ' The Avogadro ', h('i', {}, 'number'), ' is an exact number equal to the number of constituent particles in one mole of any substance (by definition of the ', a('mole'),
      `), historically derived from the experimental determination of the number of atoms in 12${NB66}`, a('grams'), ' of ', a('carbon-12'), ' (', h('sup', {}, '12'),
      'C) before the ', a('2019 revision of the SI'), ', i.e. the gram-to-', a('dalton'), ' ratio, g/Da. Both the constant and the number are named after the Italian physicist and chemist ',
      a('Amedeo Avogadro', 'av-last'), '.'),
    h('p', { id: 'av2' }, 'The Avogadro constant is used as a proportionality factor in chemistry.'),
  ));
}
// 超過 60 個文字節點、但新格式合格：22 組「字＋連結＋引用編號」（110 個節點；單位 44 個；逐節點要送的 44 個）
function manyRefsPage(h, dom) {
  dom.html.setAttribute('lang', 'en');
  const kids = [];
  for (let n = 1; n <= 22; n++) kids.push(` words number ${n} near `, h('a', { href: `/l${n}` }, `link ${n}`), h('sup', { class: 'reference' }, h('a', { href: `#r${n}` }, h('span', {}, '['), String(n), h('span', {}, ']'))));
  dom.body.appendChild(h('main', { id: 'm' }, h('p', { id: 'mr' }, ...kids, ' end.')));
}
// 逐節點要送的也超過 60：70 個連結
function tooManyPage(h, dom) {
  dom.html.setAttribute('lang', 'en');
  const kids = [];
  for (let n = 1; n <= 70; n++) kids.push(h('a', { href: `/t${n}` }, `term ${n}`), n < 70 ? ' and ' : '.');
  dom.body.appendChild(h('main', { id: 'm' }, h('p', { id: 'tm' }, ...kids), h('p', { id: 'tm2' }, 'Another short paragraph here.')));
}
const AV_PLAMO = () => INL_M('plamo', {});
const AV_GOOGLE = () => INL_M('google', {});
const AV_CLAUDE = () => INL();
// 首段送出的筆（逐節點的 id 是「段落 id.節點序號」；句段 1 用新格式時開頭是 In ⟦1⟧chemistry）
const avItems = (env, pid) => sentItems(env).filter((it) => String(it.id) === pid || String(it.id).startsWith(`${pid}.`));
const pidOf = (env, text) => { const it = sentItems(env).find((x) => x.text.startsWith(text)); return it ? String(it.id).split('.')[0] : null; };

// ---- 0.15.67 超過 60 個文字節點的段落照句子切成句段（plans/yakuru-web-sentence-split.md）----
// 僅譯文模式下，整段送出去會落到逐節點時（新格式不合格、伺服器退回過、要送的節點超過 60），在排隊那一刻照句尾切成幾個句段，各自送
// 句段的送法照現行順序（新格式 → 舊格式 → 逐節點）；純函式另見 userscript-web-pieces.test.js
// 0.15.68：PLaMo 的句段套公式規則（N_A、6.022…×10²³ mol⁻¹、N₀ 是原樣單位），Avogadro 首段的句段 1、2 與 twoInlinePage 的 C 在 PLaMo 下也走新格式；
// 超過 60 個文字節點的段落整段判斷時不套公式規則（一筆太大、模型慢時會逾時），照舊先切句。Google／Claude 的句段照舊（句段 1、2 舊格式）
const pieceEcho = inlineServer((it) => it.text.replace(/⟦(\d+)⟧([\s\S]*?)⟦\/\1⟧/g, (m, n, s) => ((it.asIs || []).includes(Number(n)) ? m : MK(n, `譯:${s}`))));
const avReqItems = (reqs) => reqs.flatMap((r) => r.body.items).filter((it) => /⟦2⟧chemistry|^In chemistry|^In ⟦1⟧chemistry|The numerical value|Amedeo Avogadro/.test(it.text));
const pieceDiag = (env) => env.by('web-piece');

test('0.15.67 超過 60 個文字節點（Avogadro 首段 73 個）：僅譯文切成 3 個句段送——Google／Claude：句段 1、2 舊格式（44、12 格），句段 3 新格式（8 個單位、<sup>12</sup> 原樣）；PLaMo：句段的公式單位當原樣，句段 1 也新格式（15 個單位；0.15.68）、句段 2 舊格式（可翻的單位不到 inlineMinUnits）、句段 3 新格式；沒有逐節點、沒有超過 60 格；寫回後連結與上下標節點不變；還原和觸發前相同；再點從對照表重現', async () => {
  for (const [name, settings] of [['plamo', AV_PLAMO], ['google', AV_GOOGLE], ['claude', AV_CLAUDE]]) {
    const env = makeEnv({ gmStore: paired(), page: avogadroPage });
    const p = byId(env, 'av');
    assert.equal(textsUnder(p).length, 73, '前提：73 個文字節點');
    const before = pageSnap(env);
    const kids0 = [...p.childNodes];
    const sub = byId(env, 'av-sub');
    const subText = sub.childNodes[0];
    await trigger(env, settings());
    await answerAll(env, pieceEcho);
    const items = avReqItems(env.syncs());
    assert.equal(items.length, 3, `${name}：3 筆（每個句段一筆）`);
    assert.ok(stripMarks(items[0].text).startsWith('In chemistry') && stripMarks(items[0].text).endsWith('(reciprocal mole).[3][4]'), `${name}：句段 1 到 .[3][4]`);
    assert.ok(stripMarks(items[1].text).startsWith('The numerical value') && stripMarks(items[1].text).endsWith('.[5][6]'), name);
    assert.ok(items[2].text.startsWith('The Avogadro'), name);
    assert.deepEqual(pieceDiag(env), [{ paras: 1, pieces: 3, soft: 0, gap: 0 }], `${name}：診斷只記數量`);
    if (name === 'plamo') {
      // 0.15.68：句段 1 的 N_A、6.022…×10²³ mol⁻¹ 當原樣單位 → 句段 1 也走新格式。句段 2 的 N₀ 也是公式單位，但可翻的單位只剩
      // Avogadro number 1 個、不到預設的 inlineMinUnits → 照舊舊格式（12 格；實際伺服器帶 inlineMinUnits:1 時見 0.15.68 那組）
      assert.deepEqual(items.map((it) => [it.marks, it.units]), [[undefined, 15], [12, undefined], [undefined, 8]], name);
      assert.deepEqual([items[0].asIs, items[2].asIs], [[3, 4, 5, 12, 14, 15], [5]], `${name}：公式單位與引用編號、<sup>12</sup> 是原樣單位`);
      assert.ok(textsUnder(p).includes('譯:Avogadro number'), `${name}：句段 2 的單位寫回`);
    } else {
      assert.deepEqual(items.map((it) => [it.marks, it.units]), [[44, undefined], [12, undefined], [undefined, 8]], name);
      assert.ok(items[0].text.startsWith(`${MK(1, 'In')} ${MK(2, 'chemistry')}`), name);
      assert.deepEqual(items[2].asIs, [5], `${name}：句段 3 的 <sup>12</sup> 是原樣單位`);
      assert.ok(textsUnder(p).some((t) => t.includes('譯:The numerical value of this constant when expressed in terms of the mole is known as the')), `${name}：句段 2`);
    }
    for (const r of env.syncs()) for (const it of r.body.items) assert.ok(!(it.marks > 60), `${name}：沒有超過 60 格`);
    assert.equal(byId(env, 'av-chem').childNodes[0].nodeValue, '譯:chemistry', `${name}：句段 1`);
    assert.equal(byId(env, 'av-last').childNodes[0].nodeValue, '譯:Amedeo Avogadro', `${name}：句段 3`);
    assert.equal(byId(env, 'av-sub'), sub, `${name}：下標元素還在`);
    assert.equal(sub.childNodes[0], subText, `${name}：下標的文字節點是同一個`);
    assert.deepEqual(new Set(p.childNodes), new Set(kids0), `${name}：網站的節點一個都沒少`);
    assert.equal(env.by('web-scan').reduce((n, d) => n + d.skipped, 0), 0, `${name}：沒有略過的段落`);
    const n = env.syncs().length;
    await settle(env);
    assert.equal(env.syncs().length, n, `${name}：寫回後不會自己重翻`);
    click(env);
    await settle(env);
    assert.equal(pageSnap(env), before, `${name}：還原`);
    assert.deepEqual([...p.childNodes], kids0, `${name}：子節點先後還原`);
    click(env);
    await settle(env);
    assert.equal(env.syncs().length, n, `${name}：再點從對照表重現、不送`);
    assert.equal(byId(env, 'av-last').childNodes[0].nodeValue, '譯:Amedeo Avogadro', name);
    assert.deepEqual(env.by('web-error'), [], name);
  }
});

test('0.15.67 句段 3 的新格式被伺服器退回 → 只有句段 3 改送舊格式（17 格）；句段 1、2 照常寫回', async () => {
  const env = makeEnv({ gmStore: paired(), page: avogadroPage });
  await trigger(env, AV_PLAMO());
  // PLaMo 下句段 1 也是新格式（0.15.68）：伺服器只退回句段 3
  const echoUnits = (it) => it.text.replace(/⟦(\d+)⟧([\s\S]*?)⟦\/\1⟧/g, (m, n, x) => ((it.asIs || []).includes(Number(n)) ? m : MK(n, `譯:${x}`)));
  await answerAll(env, inlineServer((it) => (it.text.startsWith('The Avogadro') ? { text: 'x', fallback: true } : echoUnits(it))));
  const items = avReqItems(env.syncs());
  assert.deepEqual(items.map((it) => [it.marks, it.units]), [[undefined, 15], [12, undefined], [undefined, 8], [17, undefined]], '只有句段 3 重送、改舊格式');
  assert.equal(byId(env, 'av-last').childNodes[0].nodeValue, '譯:Amedeo Avogadro');
  assert.equal(byId(env, 'av-chem').childNodes[0].nodeValue, '譯:chemistry');
});

test('0.15.67 超過 60 個文字節點但整段新格式合格（22 組連結＋引用編號，111 個節點）→ 先送整段新格式；伺服器退回 → 切成句段（空白切點）各自送新格式；沒有任何一筆超過 60 格、沒有整段逐節點', async () => {
  const env = makeEnv({ gmStore: paired(), page: manyRefsPage });
  assert.equal(textsUnder(byId(env, 'mr')).length, 111, '前提');
  await trigger(env, AV_PLAMO());
  let live = env.live();
  assert.equal(live.length, 1);
  assert.equal(live[0].body.items[0].units, 44, '先送整段新格式');
  reply(live[0], 200, inlineServer((it) => ({ text: it.text, fallback: true }))(live[0]));
  await settle(env);
  live = env.live();
  const items = live.flatMap((r) => r.body.items);
  assert.ok(items.length >= 2, `切成句段：${items.length} 筆`);
  for (const it of items) assert.ok(hasKey(it, 'units') && it.units <= 60, '每個句段各自新格式');
  assert.ok(!items.some((it) => /^link \d+$/.test(it.text)), '沒有逐節點');
  assert.deepEqual(pieceDiag(env).map((d) => [d.paras, d.gap > 0]), [[1, true]], '用到空白切點');
  await answerAll(env, pieceEcho);
  assert.equal(textsUnder(byId(env, 'mr'))[1], '譯:link 1');
  assert.equal(textsUnder(byId(env, 'mr')).filter((t) => /^譯:link \d+$/.test(t)).length, 22, '22 個連結都寫回');
  for (const r of env.syncs()) for (const it of r.body.items) assert.ok(!(it.marks > 60));
});

// 整段新格式合格、但沒有任何切點（直屬子節點之間沒有空白、也沒有句尾）
function noCutPage(h, dom) {
  dom.html.setAttribute('lang', 'en');
  const kids = [];
  for (let n = 1; n <= 22; n++) kids.push(h('a', { href: `/n${n}` }, `item ${n}`), h('sup', { class: 'reference' }, h('a', { href: `#n${n}` }, h('span', {}, '['), String(n), h('span', {}, ']'))));
  dom.body.appendChild(h('main', { id: 'm' }, h('p', { id: 'nc' }, ...kids)));
}

test('0.15.67 整段新格式被伺服器退回、但切不出句段 → 照 0.16.12 整段逐節點（記 web-piece fail）；之後不會再送整段新格式', async () => {
  const env = makeEnv({ gmStore: paired(), page: noCutPage });
  assert.equal(textsUnder(byId(env, 'nc')).length, 88, '前提');
  await trigger(env, AV_PLAMO());
  let live = env.live();
  assert.equal(live[0].body.items[0].units, 44, '先送整段新格式');
  reply(live[0], 200, inlineServer((it) => ({ text: it.text, fallback: true }))(live[0]));
  await settle(env);
  live = env.live();
  const items = live.flatMap((r) => r.body.items);
  assert.equal(items.length, 22, '逐節點：22 個連結各一筆');
  for (const it of items) assert.ok(!hasKey(it, 'marks') && !hasKey(it, 'units'));
  assert.deepEqual(pieceDiag(env), [{ fail: 1 }]);
  await answerAll(env, pieceEcho);
  assert.equal(textsUnder(byId(env, 'nc'))[0], '譯:item 1');
  assert.equal(env.syncs().flatMap((r) => r.body.items).filter((it) => hasKey(it, 'units')).length, 1, '整段新格式只送過一次');
});

test('0.15.67 要送的節點超過 60（70 個連結、一句話）：不再整段略過——用空白切點切成每段 ≤ 60 個節點的句段送；切到雙語整段照送；切回僅譯文又切成句段', async () => {
  const env = makeEnv({ gmStore: paired(), page: tooManyPage });
  const tm = byId(env, 'tm');
  const texts0 = textsUnder(tm);
  assert.equal(texts0.length, 140, '前提');
  await trigger(env, AV_PLAMO());
  await answerAll(env, pieceEcho);
  const items = sentItems(env).filter((it) => /term \d+/.test(it.text));
  assert.deepEqual(items.map((it) => it.units), [30, 30, 10], '切成 3 個句段、各自新格式');
  assert.deepEqual(pieceDiag(env), [{ paras: 1, pieces: 3, soft: 0, gap: 2 }], '用到 2 個空白切點');
  assert.equal(env.by('web-scan').reduce((n, d) => n + d.skipped, 0), 0, '沒有略過');
  assert.equal(textsUnder(tm).filter((t) => /^譯:term \d+$/.test(t)).length, 70, '70 個連結都寫回');
  ballClick(env);
  tap(seg(env, 'mode', 'dual'));
  reply(lastQuick(env), 200, quickOk({ general: { displayMode: 'dual' }, models: { webpage: 'plamo' }, webpage: { immediateChars: 99999 } }));
  await settle(env);
  env.ioFire();
  await settle(env);
  await answerAll(env);
  assert.deepEqual(textsUnder(tm).filter((t) => !/^譯:/.test(t)).length >= 140, true, '原文節點全部放回');
  const dual = sentItems(env).find((it) => it.text.startsWith('term 1 and term 2'));
  assert.ok(dual && !hasKey(dual, 'marks') && !hasKey(dual, 'units'), '雙語：整段純文字');
  assert.equal(allTr(env).filter((t) => t.textContent.startsWith('譯:term 1 and')).length, 1, '雙語：整段一個譯文');
  const n = env.syncs().length;
  tap(seg(env, 'mode', 'translation'));
  reply(lastQuick(env), 200, quickOk({ general: { displayMode: 'translation' }, models: { webpage: 'plamo' }, webpage: { immediateChars: 99999 } }));
  await settle(env);
  await answerAll(env, pieceEcho);
  assert.ok(!env.syncs().slice(n).some((r) => r.body.items.some((it) => /^term 1 and term 2/.test(it.text))), '切回僅譯文：句段從對照表重現，不整段送');
  assert.equal(textsUnder(tm).filter((t) => /^譯:term \d+$/.test(t)).length, 70);
  assert.equal(allTr(env).length, 0, '沒有雙語譯文殘留');
});

// 完全沒有可用切點：70 個連結全包在同一個直屬元素裡
function oneBoxPage(h, dom) {
  dom.html.setAttribute('lang', 'en');
  const kids = [];
  for (let n = 1; n <= 70; n++) kids.push(h('a', { href: `/t${n}` }, `term ${n}`), n < 70 ? ' and ' : '.');
  dom.body.appendChild(h('main', { id: 'm' }, h('p', { id: 'ob' }, h('span', { id: 'obs' }, ...kids)), h('p', { id: 'ob2' }, 'Another short paragraph here.')));
}

test('0.15.67 完全沒有可用切點（70 個連結包在同一個直屬元素裡、要送的超過 60）→ 照 0.16.12 略過、沒有請求', async () => {
  const env = makeEnv({ gmStore: paired(), page: oneBoxPage });
  const texts0 = textsUnder(byId(env, 'ob'));
  await trigger(env, AV_PLAMO());
  await answerAll(env, pieceEcho);
  assert.ok(!sentItems(env).some((it) => /term 1\b/.test(it.text)), '沒送');
  assert.deepEqual(textsUnder(byId(env, 'ob')), texts0);
  assert.ok(env.by('web-scan').some((d) => d.skipped >= 1));
  assert.equal(textsUnder(byId(env, 'ob2'))[0], '譯:Another short paragraph here.', '別的段落照翻');
});

test('0.15.67 雙語：Avogadro 首段整段純文字送（和 0.16.12 相同）；雙語 → 僅譯文：整段丟掉、改成 3 個句段送；僅譯文 → 雙語：句段丟掉、整段譯文從對照表重現', async () => {
  const env = makeEnv({ gmStore: paired(), page: avogadroPage });
  const p = byId(env, 'av');
  const before = pageSnap(env);
  await trigger(env, INL_M('plamo', {}, { general: { displayMode: 'dual' } }));
  await answerAll(env);
  const whole = sentItems(env).filter((it) => it.text.startsWith('In chemistry'));
  assert.equal(whole.length, 1);
  assert.ok(!hasKey(whole[0], 'marks') && !hasKey(whole[0], 'units'), '雙語：整段純文字');
  assert.deepEqual(pieceDiag(env), [], '雙語不切');
  const n = env.syncs().length;
  ballClick(env);
  tap(seg(env, 'mode', 'translation'));
  reply(lastQuick(env), 200, quickOk({ general: { displayMode: 'translation' }, models: { webpage: 'plamo' }, webpage: { immediateChars: 99999 } }));
  await settle(env);
  await answerAll(env, pieceEcho);
  const after = avReqItems(env.syncs().slice(n));
  assert.deepEqual(after.map((it) => [it.marks, it.units]), [[undefined, 15], [12, undefined], [undefined, 8]], '僅譯文：3 個句段（PLaMo 句段 1 套公式規則、新格式）');
  assert.equal(byId(env, 'av-chem').childNodes[0].nodeValue, '譯:chemistry');
  assert.equal(trOf(p), null, '沒有雙語譯文殘留');
  const m = env.syncs().length;
  tap(seg(env, 'mode', 'dual'));
  reply(lastQuick(env), 200, quickOk({ general: { displayMode: 'dual' }, models: { webpage: 'plamo' }, webpage: { immediateChars: 99999 } }));
  await settle(env);
  env.ioFire();
  await settle(env);
  await answerAll(env);
  assert.equal(env.syncs().length, m, '切回雙語：整段從對照表重現、不送');
  assert.equal(byId(env, 'av-chem').childNodes[0].nodeValue, 'chemistry', '原文節點放回');
  assert.ok(nextTr(p) || trOf(p), '雙語譯文接回來');
  closePanelEsc(env);
  click(env);
  await settle(env);
  assert.equal(pageSnap(env), before, '還原');
});

test('0.15.67 可視範圍：首段在畫面外（立即翻譯 0 字、翻到頁尾關著）→ 重掃 3 次都不切、不送；進入範圍時 3 個句段一起送', async () => {
  const env = makeEnv({ gmStore: paired(), page: avogadroPage });
  await trigger(env, INL_M('plamo', {}, { webpage: { immediateChars: 0 } }));
  assert.deepEqual(avReqItems(env.syncs()), [], '畫面外：沒送');
  const main = byId(env, 'm');
  for (let i = 0; i < 3; i++) {
    main.appendChild(env.dom.document.createTextNode(' '));   // 網站在容器裡加東西 → 重掃這一塊（含首段）
    await settle(env);
    await answerAll(env, pieceEcho);
  }
  assert.deepEqual(avReqItems(env.syncs()), [], '重掃之後還是沒送');
  assert.deepEqual(pieceDiag(env), [], '也還沒切');
  env.ioFire((el) => el.id === 'av');
  await settle(env);
  assert.deepEqual(pieceDiag(env), [{ paras: 1, pieces: 3, soft: 0, gap: 0 }], '進入範圍才切');
  await answerAll(env, pieceEcho);
  assert.deepEqual(avReqItems(env.syncs()).map((it) => [it.marks, it.units]), [[undefined, 15], [12, undefined], [undefined, 8]], '3 個句段都送（PLaMo：句段 1 新格式）');
});

test('0.15.67 網頁變動：網站改了句段 2 的字 → 只有句段 2 重送；網站在段落最後加了一句 → 句段丟掉、整段重新切，只有新的那句送出（其他句段從對照表）', async () => {
  const env = makeEnv({ gmStore: paired(), page: avogadroPage });
  const p = byId(env, 'av');
  await trigger(env, AV_PLAMO());
  await answerAll(env, pieceEcho);
  const node = p.childNodes.find((c) => c.nodeType === 3 && /譯:The numerical value/.test(c.nodeValue));
  assert.ok(node);
  let n = env.syncs().length;
  node.nodeValue = ' The numeric value changed by the site is known as the ';
  await settle(env);
  await settle(env);
  let items = env.syncs().slice(n).flatMap((r) => r.body.items);
  assert.equal(items.length, 1, '只送一筆');
  assert.equal(items[0].marks, 12, '句段 2（舊格式 12 格）');
  assert.ok(stripMarks(items[0].text).startsWith('The numeric value changed'));
  await answerAll(env, pieceEcho);
  assert.equal(node.nodeValue, ' 譯:The numeric value changed by the site is known as the ');
  assert.equal(byId(env, 'av-chem').childNodes[0].nodeValue, '譯:chemistry', '句段 1 沒動');
  n = env.syncs().length;
  p.appendChild(env.h('span', { id: 'added' }, ' Inserted words here.'));
  await settle(env);
  await settle(env);
  env.ioFire((el) => el.id === 'av');
  await settle(env);
  items = env.syncs().slice(n).flatMap((r) => r.body.items);
  assert.deepEqual(items.map((it) => it.text), ['Inserted words here.'], '只有新的那句送出');
  await answerAll(env, pieceEcho);
  assert.equal(byId(env, 'added').childNodes[0].nodeValue, ' 譯:Inserted words here.');
  assert.equal(byId(env, 'av-chem').childNodes[0].nodeValue, '譯:chemistry', '其他句段從對照表重現');
  assert.equal(byId(env, 'av-last').childNodes[0].nodeValue, '譯:Amedeo Avogadro');
});

// 同一段裡兩個新格式句段（A、B）＋一個句段 C（上下標的 N_A：Google／Claude 讓 C 走舊格式；PLaMo 當公式單位、C 也走新格式）；63 個文字節點
function twoInlinePage(h, dom) {
  dom.html.setAttribute('lang', 'en');
  const cites = (from) => [1, 2, 3, 4, 5].map((k) => h('sup', { class: 'reference' }, h('a', { href: `#c${from + k}` }, h('span', {}, '['), String(from + k), h('span', {}, ']'))));
  dom.body.appendChild(h('main', { id: 'm' }, h('p', { id: 'ti' },
    'Alpha ', h('a', { href: '/1', id: 'a1' }, 'one'), ' and ', h('a', { href: '/2', id: 'a2' }, 'two'), ' here.', ...cites(0),
    ' Beta ', h('a', { href: '/3', id: 'b1' }, 'uno'), ' and ', h('a', { href: '/4', id: 'b2' }, 'dos'), ' there.', ...cites(5),
    ' Gamma ', h('span', { class: 'texhtml' }, h('i', {}, 'N'), h('sub', {}, 'A')), ' is ', h('a', { href: '/5', id: 'c1' }, 'three'), ' and ',
    h('a', { href: '/6', id: 'c2' }, 'four'), ' end.', ...cites(10))));
}
// 新格式譯文（A、B）：swap＝把單位 1、2 對調（要搬元素）；其餘照原順序（不用搬）。引用編號照原樣接在最後；C（PLaMo 下單位 1 是原樣的公式單位）照 pieceEcho
const twoServer = (swapWhich) => inlineServer((it) => {
  if (!/^(Alpha|Beta) /.test(it.text)) return it.text.replace(/⟦(\d+)⟧([\s\S]*?)⟦\/\1⟧/g, (m, n, x) => ((it.asIs || []).includes(Number(n)) ? m : MK(n, `譯:${x}`)));
  const ms = [...it.text.matchAll(/⟦(\d+)⟧([\s\S]*?)⟦\/\1⟧/g)];
  const t = (k) => ms.find((m) => m[1] === String(k))[2];
  const rest = ms.filter((m) => Number(m[1]) > 2).map((m) => m[0]).join('');
  const swap = swapWhich.some((w) => it.text.startsWith(w));
  return swap ? `前${MK(2, `譯:${t(2)}`)}和${MK(1, `譯:${t(1)}`)}這裡。${rest}` : `前${MK(1, `譯:${t(1)}`)}和${MK(2, `譯:${t(2)}`)}這裡。${rest}`;
});
const idsIn = (el) => el.childNodes.filter((c) => c.nodeType === 1 && c.id).map((c) => c.id);

test('0.15.67 同一段的句段：第一個句段搬了元素、後面的句段不用搬 → 後面的照樣用新格式寫（只改字）；兩個都要搬 → 後面的改舊格式；還原後子節點順序與字都和觸發前相同', async () => {
  for (const [label, swaps, bMarks] of [['只有 A 搬', ['Alpha'], false], ['A、B 都搬', ['Alpha', 'Beta'], true]]) {
    const env = makeEnv({ gmStore: paired(), page: twoInlinePage });
    const p = byId(env, 'ti');
    assert.equal(textsUnder(p).length, 63, '前提');
    const before = pageSnap(env);
    const kids0 = [...p.childNodes];
    await trigger(env, AV_PLAMO());
    await answerAll(env, twoServer(swaps));
    const all = env.syncs().flatMap((r) => r.body.items);
    assert.deepEqual(all.filter((it) => /Alpha|Gamma/.test(it.text)).map((it) => [it.marks, it.units]), [[undefined, 7], [undefined, 8]], `${label}：A、C 都新格式（PLaMo：C 的 N_A 是公式單位；0.15.68）`);
    assert.deepEqual(idsIn(p).slice(0, 2), ['a2', 'a1'], `${label}：A 的連結照譯文對調`);
    assert.deepEqual([byId(env, 'b1').childNodes[0].nodeValue, byId(env, 'b2').childNodes[0].nodeValue], ['譯:uno', '譯:dos'], `${label}：B 寫回`);
    const bItems = env.syncs().flatMap((r) => r.body.items).filter((it) => /uno/.test(it.text));
    if (bMarks) {
      assert.deepEqual(bItems.map((it) => [it.marks, it.units]), [[undefined, 7], [20, undefined]], `${label}：B 遇到別人的搬動紀錄 → 改舊格式重送`);
      assert.deepEqual(idsIn(p).slice(2, 4), ['b1', 'b2'], `${label}：B 沒搬`);
    } else {
      assert.deepEqual(bItems.map((it) => [it.marks, it.units]), [[undefined, 7]], `${label}：B 只送一次新格式`);
      assert.deepEqual(inlineDiag(env, 'use').filter((d) => d.shared).length, 2, `${label}：B、C 是別人持有紀錄時照樣寫的（PLaMo 下 C 也是新格式；0.15.68）`);
    }
    assert.equal(byId(env, 'c1').childNodes[0].nodeValue, '譯:three', `${label}：C 寫回`);
    click(env);
    await settle(env);
    assert.equal(pageSnap(env), before, `${label}：還原`);
    assert.deepEqual([...p.childNodes], kids0, `${label}：子節點先後逐一相同`);
    assert.deepEqual(env.by('web-error'), [], label);
  }
});

// 句段組（pieceGroups）的生命週期：腳本內部狀態，從原始碼掛一個唯讀的探針看（不改行為）
const PG_ANCHOR = 'const pieceGroups = new Map();';
const PG_SOURCE = SOURCE.replace(PG_ANCHOR, `${PG_ANCHOR} globalThis.__pieceGroups = pieceGroups;`);
// 另做一份 Avogadro 首段（新的元素與節點，字相同）
const freshAv = (env) => {
  const box = env.h('div', {});
  avogadroPage(env.h, { html: env.h('div', {}), body: box });
  return box.childNodes[0].childNodes[0];
};

test('0.15.67 審查：網站反覆把切過的段落換成新的（字相同）→ 每次從對照表重現；舊段落的句段組不留著（只剩目前文件裡那一個）', async () => {
  assert.ok(SOURCE.includes(PG_ANCHOR));
  const env = makeEnv({ gmStore: paired(), page: avogadroPage, source: PG_SOURCE });
  const pg = env.ctx.__pieceGroups;
  await trigger(env, AV_PLAMO());
  await answerAll(env, pieceEcho);
  assert.equal(pg.size, 1, '前提：切了一組');
  const n = env.syncs().length;
  for (let i = 0; i < 3; i++) {
    const old = byId(env, 'av');
    old.parentNode.replaceChild(freshAv(env), old);
    await settle(env);
    env.ioFire((el) => el.id === 'av');
    await settle(env);
    await answerAll(env, pieceEcho);
    assert.equal(byId(env, 'av-last').childNodes[0].nodeValue, '譯:Amedeo Avogadro', `第 ${i + 1} 次：新段落從對照表重現`);
  }
  assert.equal(env.syncs().length, n, '都從對照表、不送');
  assert.equal(pg.size, 1, '只剩一組');
  assert.equal([...pg.keys()][0], byId(env, 'av'), '是目前文件裡的那一段');
  assert.deepEqual(env.by('web-error'), []);
});

test('0.15.67 審查：網站在譯文寫回後把句段 1 的連結搬到句段 3 → 句段組重建（重新切、改了字的句段重送）；搬動之後的字照新位置', async () => {
  const env = makeEnv({ gmStore: paired(), page: avogadroPage });
  const p = byId(env, 'av');
  await trigger(env, AV_PLAMO());
  await answerAll(env, pieceEcho);
  const chem = byId(env, 'av-chem');
  assert.equal(chem.childNodes[0].nodeValue, '譯:chemistry', '前提：寫回了');
  const n = env.syncs().length;
  p.insertBefore(chem, byId(env, 'av-last'));   // 成員不變，只有順序變了
  await settle(env);
  await settle(env);
  env.ioFire((el) => el.id === 'av');
  await settle(env);
  const items = env.syncs().slice(n).flatMap((r) => r.body.items);
  assert.ok(items.some((it) => stripMarks(it.text).startsWith('In , the')), '句段 1 少了那個連結 → 重送');
  assert.ok(items.some((it) => /chemistry/.test(it.text) && /Amedeo Avogadro/.test(it.text)), '句段 3 多了那個連結 → 重送');
  assert.ok(!items.some((it) => /^The numerical value/.test(stripMarks(it.text))), '句段 2 沒變 → 對照表');
  assert.equal(pieceDiag(env).length, 2, '重新切了一次');
  await answerAll(env, pieceEcho);
  assert.equal(chem.childNodes[0].nodeValue, '譯:chemistry');
  assert.equal(byId(env, 'av-last').childNodes[0].nodeValue, '譯:Amedeo Avogadro');
  assert.deepEqual(env.by('web-error'), []);
});

test('0.15.67 審查：腳本自己照譯文搬了句段裡的元素 → 之後重掃不算網站改順序（不重切、不重送、搬過的順序留著）', async () => {
  const env = makeEnv({ gmStore: paired(), page: twoInlinePage });
  const p = byId(env, 'ti');
  await trigger(env, AV_PLAMO());
  await answerAll(env, twoServer(['Alpha']));
  assert.deepEqual(idsIn(p).slice(0, 2), ['a2', 'a1'], '前提：A 的連結照譯文對調');
  const n = env.syncs().length;
  const main = byId(env, 'm');
  for (let i = 0; i < 3; i++) {
    main.appendChild(env.dom.document.createTextNode(' '));   // 網站在容器裡加東西 → 重掃這一塊（含這一段）
    await settle(env);
    env.ioFire((el) => el.id === 'ti');
    await settle(env);
    await answerAll(env, twoServer(['Alpha']));
  }
  assert.equal(env.syncs().length, n, '不重送');
  assert.equal(pieceDiag(env).length, 1, '不重切');
  assert.deepEqual(idsIn(p).slice(0, 2), ['a2', 'a1'], '搬過的順序留著');
  assert.equal(byId(env, 'a1').childNodes[0].nodeValue, '譯:one');
  assert.deepEqual(env.by('web-error'), []);
});

// ---- 0.15.68 公式樣的行內單位當原樣單位（plans/yakuru-formula-units.md）----
// PLaMo、僅譯文：單位裡有上下標或數字節點、字母像符號（O₂、N_A、10²³ mol⁻¹、[a]）→ 不翻、不寫、整個跟著搬；段落因此能用新格式
// 純函式另見 userscript-web-formula.test.js
// 對照組：同一份腳本把這條規則關掉（Google／Claude／雙語／不算公式的情況，送出的請求要和它逐字相同）
const FM_ANCHOR = 'webFormulaUnit(formulaNodes(';
const NO_FORMULA_SOURCE = SOURCE.replace(FM_ANCHOR, `false && ${FM_ANCHOR}`);
const FM_PLAMO = () => INL_M('plamo', { inlineMinUnits: 1 });
const FM_GOOGLE = () => INL_M('google', { inlineMinUnits: 1 });
const FM_CLAUDE = () => INL();
function oxygenPage(h, dom) {
  dom.html.setAttribute('lang', 'en');
  dom.body.appendChild(h('main', { id: 'm' },
    h('p', { id: 'ox' }, 'Oxygen (', h('span', { class: 'chemf', id: 'oxf' }, 'O', h('sub', { id: 'oxs' }, '2')), ') is a ', h('a', { href: '/gas', id: 'oxg' }, 'gas'),
      ' at room temperature.'),
  ));
}
const OX_SRC = `Oxygen (${MK(1, 'O2')}) is a ${MK(2, 'gas')} at room temperature.`;
const OX_OUT = `${MK(2, '氣體')}是室溫下的氧（${MK(1, 'O2')}）。`;
// 同一頁、同一份設定，送出的請求（觸發後到全部答完）
async function fmRequests(page, settings, source, server = pieceEcho) {
  const env = makeEnv({ gmStore: paired(), page, ...(source ? { source } : {}) });
  await trigger(env, settings);
  await answerAll(env, server);
  return { env, items: sentItems(env).map((it) => ({ ...it, id: undefined })) };
}

test('0.15.68 PLaMo 僅譯文：Oxygen (O₂) → 送新格式（units 2、公式單位在 asIs）；譯文把公式單位搬到後面 → <sub> 還是同一個元素、內容仍是 2、跟著 span 一起搬；web-inline 記 formula:1；還原和觸發前相同', async () => {
  const env = makeEnv({ gmStore: paired(), page: oxygenPage });
  const p = byId(env, 'ox');
  const before = pageSnap(env);
  const kids0 = [...p.childNodes];
  const sub = byId(env, 'oxs');
  const subText = sub.childNodes[0];
  await trigger(env, FM_PLAMO());
  const items = sentItems(env);
  assert.deepEqual(items.map((it) => [it.text, it.units, it.asIs, hasKey(it, 'marks')]), [[OX_SRC, 2, [1], false]], '新格式、公式單位是原樣單位');
  assert.deepEqual(inlineDiag(env, 'send'), [{ send: 1, units: 2, skip: {}, formula: 1 }], '診斷只記數量');
  await answerAll(env, inlineServer(() => OX_OUT));
  assert.deepEqual(kidsText(p), ['<oxg>氣體', '是室溫下的氧（', '<oxf>O2', '）。', ''], '照譯文搬：公式單位整個跟著搬、字不動（多的文字節點寫成空字串）');
  assert.equal(byId(env, 'oxs'), sub, '<sub> 還在');
  assert.equal(sub.parentNode, byId(env, 'oxf'), '<sub> 還在 span 裡');
  assert.equal(sub.childNodes[0], subText, '下標的文字節點是同一個');
  assert.equal(subText.nodeValue, '2', '下標的字不變');
  assert.equal(byId(env, 'oxf').childNodes[0].nodeValue, 'O', '公式單位的字不寫');
  assert.deepEqual(new Set(p.childNodes), new Set(kids0), '網站的節點一個都沒少');
  const n = env.syncs().length;
  await settle(env);
  assert.equal(env.syncs().length, n, '寫回後不會自己重翻');
  click(env);
  await settle(env);
  assert.equal(pageSnap(env), before, '還原');
  assert.deepEqual([...p.childNodes], kids0, '子節點先後還原');
  assert.deepEqual(env.by('web-error'), []);
});

test('0.15.68 Google／Claude：Oxygen (O₂) 送出的請求和關掉這條規則時逐字相同（仍是 nested → 舊格式），web-inline 沒有 formula 欄位', async () => {
  assert.ok(SOURCE.includes(FM_ANCHOR), '前提：對照組的錨點在腳本裡');
  for (const [name, settings] of [['google', FM_GOOGLE], ['claude', FM_CLAUDE]]) {
    const now = await fmRequests(oxygenPage, settings());
    const off = await fmRequests(oxygenPage, settings(), NO_FORMULA_SOURCE);
    assert.deepEqual(now.items, off.items, `${name}：請求相同`);
    assert.ok(now.items.length === 1 && now.items[0].marks > 1 && !hasKey(now.items[0], 'units'), `${name}：舊格式`);
    assert.deepEqual(skipTotals(now.env), { nested: 1 }, name);
    assert.deepEqual(now.env.by('web-inline'), off.env.by('web-inline'), `${name}：診斷相同`);
    assert.ok(!now.env.by('web-inline').some((d) => hasKey(d, 'formula')), `${name}：沒有 formula 欄位`);
  }
});

test('0.15.68 雙語（PLaMo）：Oxygen (O₂) 照雙語送整段純文字，和關掉這條規則時逐字相同', async () => {
  assert.ok(SOURCE.includes(FM_ANCHOR));
  const dual = () => INL_M('plamo', { inlineMinUnits: 1 }, { general: { displayMode: 'dual' } });
  const now = await fmRequests(oxygenPage, dual(), undefined, echo);
  const off = await fmRequests(oxygenPage, dual(), NO_FORMULA_SOURCE, echo);
  assert.deepEqual(now.items, off.items);
  assert.deepEqual(now.items.map((it) => Object.keys(it).filter((k) => it[k] !== undefined).sort()), [['text']], '整段純文字');
  assert.deepEqual(now.env.by('web-inline'), []);
});

// 不算公式的：每段另有一個連結，照舊由 nestedHost 決定（PLaMo 下送出的請求和關掉這條規則時逐字相同）
function notFormulaPage(h, dom) {
  dom.html.setAttribute('lang', 'en');
  const A = (t) => h('a', { href: '/x' }, t);
  dom.body.appendChild(h('main', { id: 'm' },
    h('p', { id: 'ad' }, 'Caffeine blocks ', h('a', { href: '/ad' }, 'adenosine A', h('sub', {}, '2A'), ' receptors'), ' in the ', A('brain'), '.'),
    h('p', { id: 'io' }, 'Read ', h('a', { href: '/io' }, 'the ', h('i', {}, 'Ion')), ' and ', A('more'), '.'),
    h('p', { id: 'bu' }, 'Deal: ', h('a', { href: '/bu' }, 'buy ', h('b', {}, 'one'), ' for ', h('sub', {}, '2')), ' and ', A('more'), '.'),
    h('p', { id: 'ca' }, 'See ', h('a', { href: '/ca' }, 'car', h('i', {}, 'bon'), h('sub', {}, '2')), ' and ', A('more'), '.'),
    h('p', { id: 'co' }, 'Gas ', h('a', { href: '/co' }, 'CO', h('sub', {}, '2'), ' is a'), ' big ', A('problem'), '.'),
    h('p', { id: 'cj' }, 'Water ', h('span', {}, '水', h('sub', {}, '2')), ' and ', A('more'), '.'),
    h('p', { id: 'lo' }, 'Long ', h('span', {}, `X${'1'.repeat(50)}`, h('sub', {}, '2')), ' and ', A('more'), '.'),
    h('p', { id: 'cn' }, 'Claim', h('sup', {}, '[', h('i', {}, 'citation needed'), ']'), ' and ', A('more'), '.'),
    h('p', { id: 'bg' }, 'Deal: ', h('a', { href: '/bg' }, 'Buy ', h('b', {}, '1'), ' Get ', h('b', {}, '2')), ' and ', A('more'), '.'),
    h('p', { id: 'my' }, 'Sale on ', h('a', { href: '/my' }, 'May ', h('b', {}, '1')), ' and ', A('more'), '.'),
    h('p', { id: 'bo' }, 'Deal: ', h('span', {}, 'BUY ONE GET ONE', h('sup', {}, '1')), ' and ', A('more'), '.'),
    h('p', { id: 'by' }, 'Deal: ', h('b', {}, 'Buy', h('sup', {}, '1')), ' and ', A('more'), '.'),
    h('p', { id: 'bz' }, 'Deal: ', h('span', {}, 'BUY', h('sup', {}, '1')), ' and ', A('more'), '.'),
    h('p', { id: 'uk' }, 'Made in the ', h('span', {}, 'UK', h('sup', {}, '1')), ' and ', A('more'), '.'),
  ));
}

test('0.15.68 PLaMo：不算公式的單位（adenosine A₂A receptors、the Ion、buy one for 2、car|bon|2、CO₂ is a、水₂、太長、[citation needed]、Buy 1 Get 2、May 1、BUY ONE GET ONE¹、Buy¹、BUY¹、UK¹）→ 送出的請求和關掉這條規則時逐字相同；沒有 formula 欄位', async () => {
  assert.ok(SOURCE.includes(FM_ANCHOR));
  const now = await fmRequests(notFormulaPage, FM_PLAMO());
  const off = await fmRequests(notFormulaPage, FM_PLAMO(), NO_FORMULA_SOURCE);
  assert.equal(now.items.length, 14, '前提：14 段都送了');
  assert.deepEqual(now.items, off.items);
  assert.ok(!now.env.by('web-inline').some((d) => hasKey(d, 'formula')));
  assert.deepEqual(now.env.by('web-inline'), off.env.by('web-inline'));
});

// 字母註腳：維基的 [a]（<sup class="reference"><a><span>[</span>a<span>]</span></a></sup>）
function letterNotePage(h, dom) {
  dom.html.setAttribute('lang', 'en');
  const note = (cls, id) => h('sup', { ...(cls ? { class: cls } : {}), id }, h('a', { href: '#n' }, h('span', {}, '['), 'a', h('span', {}, ']')));
  dom.body.appendChild(h('main', { id: 'm' },
    h('p', { id: 'na' }, 'The value is fixed', note('reference', 'nas'), ' by ', h('a', { href: '/x', id: 'nal' }, 'definition'), '.'),
    h('p', { id: 'nb' }, 'The value is exact', note('', 'nbs'), ' by ', h('a', { href: '/y' }, 'agreement'), '.'),
  ));
}

test('0.15.68 PLaMo：字母註腳 [a]（有沒有 reference class 都一樣）當原樣單位、段落走新格式；寫回後註腳的三個文字節點不變', async () => {
  const env = makeEnv({ gmStore: paired(), page: letterNotePage });
  await trigger(env, FM_PLAMO());
  const items = sentItems(env);
  assert.deepEqual(items.map((it) => [it.text, it.units, it.asIs]), [
    [`The value is fixed${MK(1, '[a]')} by ${MK(2, 'definition')}.`, 2, [1]],
    [`The value is exact${MK(1, '[a]')} by ${MK(2, 'agreement')}.`, 2, [1]],
  ]);
  assert.deepEqual(inlineDiag(env, 'send'), [{ send: 2, units: 4, skip: {}, formula: 2 }]);
  await answerAll(env, inlineServer((it) => it.text.replace(/⟦2⟧([\s\S]*?)⟦\/2⟧/, (m, s) => MK(2, `譯:${s}`))));
  assert.deepEqual(textsUnder(byId(env, 'nas')), ['[', 'a', ']']);
  assert.deepEqual(textsUnder(byId(env, 'nbs')), ['[', 'a', ']']);
  assert.equal(byId(env, 'nal').childNodes[0].nodeValue, '譯:definition');
  assert.deepEqual(env.by('web-error'), []);
});

test('0.15.68 PLaMo：超過 60 個文字節點的段落（Avogadro 首段 73 個）→ 整段判斷不套公式規則、不整段送，照 0.16.13 先切成 3 個句段；每個句段新格式、公式單位（N_A、數值、N₀）是原樣單位；伺服器退回句段 2 → 只有句段 2 照既有的路改送舊格式', async () => {
  const env = makeEnv({ gmStore: paired(), page: avogadroPage });
  const p = byId(env, 'av');
  assert.equal(textsUnder(p).length, 73, '前提');
  const before = pageSnap(env);
  const sub = byId(env, 'av-sub');
  await trigger(env, FM_PLAMO());   // 實際的伺服器帶 inlineMinUnits:1
  const first = avReqItems(env.live());
  assert.deepEqual(first.map((it) => [it.marks, it.units]), [[undefined, 15], [undefined, 4], [undefined, 8]], '3 個句段、都是新格式；沒有整段一筆');
  assert.ok(stripMarks(first[0].text).startsWith('In chemistry') && stripMarks(first[0].text).endsWith('(reciprocal mole).[3][4]'), '句段 1 到 .[3][4]');
  assert.ok(first[0].text.includes(MK(3, 'NA')) && first[0].text.includes(MK(12, '6.02214076×1023 mol−1')), '句段 1 的 N_A、數值各是一個單位');
  assert.ok(first[1].text.includes(MK(2, 'N0')), '句段 2 的 N₀ 是一個單位');
  assert.deepEqual(first.map((it) => it.asIs), [[3, 4, 5, 12, 14, 15], [2, 3, 4], [5]], '公式單位與引用編號、<sup>12</sup> 都是原樣單位');
  assert.deepEqual(pieceDiag(env), [{ paras: 1, pieces: 3, soft: 0, gap: 0 }], '一開始就切');
  assert.equal(inlineDiag(env, 'send').reduce((n, d) => n + (d.formula || 0), 0), 3, '句段合計 3 個公式單位');
  const echoUnits = (it) => it.text.replace(/⟦(\d+)⟧([\s\S]*?)⟦\/\1⟧/g, (m, n, x) => ((it.asIs || []).includes(Number(n)) ? m : MK(n, `譯:${x}`)));
  await answerAll(env, inlineServer((it) => (it.text.startsWith('The numerical value') ? { text: 'x', fallback: true } : echoUnits(it))));
  assert.deepEqual(avReqItems(env.syncs()).map((it) => [it.marks, it.units]), [[undefined, 15], [undefined, 4], [undefined, 8], [12, undefined]], '只有句段 2 重送、改舊格式（12 格）');
  assert.ok(textsUnder(p).some((t) => t.includes('譯:The numerical value of this constant')), '句段 2 舊格式寫回');
  assert.equal(byId(env, 'av-chem').childNodes[0].nodeValue, '譯:chemistry');
  assert.equal(byId(env, 'av-last').childNodes[0].nodeValue, '譯:Amedeo Avogadro');
  assert.equal(byId(env, 'av-sub'), sub, '下標元素還在');
  assert.equal(sub.childNodes[0].nodeValue, 'A', '下標的字不變');
  click(env);
  await settle(env);
  assert.equal(pageSnap(env), before, '還原');
  assert.deepEqual(env.by('web-error'), []);
});

// 文字節點剛好 60 個（cites＝17）與 63 個（cites＝18）的段落：Water (H₂O) 一個公式單位＋連結的一句，再一句連結＋一串引用編號
function waterManyPage(cites) {
  return (h, dom) => {
    dom.html.setAttribute('lang', 'en');
    const refs = [];
    for (let n = 1; n <= cites; n++) refs.push(h('sup', { class: 'reference' }, h('a', { href: `#w${n}` }, h('span', {}, '['), String(n), h('span', {}, ']'))));
    dom.body.appendChild(h('main', { id: 'm' }, h('p', { id: 'wm' },
      'Water ', h('span', { class: 'chemf', id: 'wf' }, 'H', h('sub', {}, '2'), 'O'), ' is a ', h('a', { href: '/mol' }, 'molecule'), ' found here.',
      ' Also ', h('a', { href: '/ice', id: 'wi' }, 'ice'), ...refs)));
  };
}

test('0.15.68 PLaMo：60 個文字節點以內、含公式單位的段落 → 整段一筆新格式（公式單位是原樣單位、沒有 web-piece）；63 個的同結構段落 → 先切句段', async () => {
  const env = makeEnv({ gmStore: paired(), page: waterManyPage(17) });
  assert.equal(textsUnder(byId(env, 'wm')).length, 60, '前提：60 個');
  await trigger(env, FM_PLAMO());
  const items = sentItems(env).filter((it) => /Water/.test(it.text));
  assert.equal(items.length, 1, '整段一筆');
  assert.equal(items[0].units, 20, '公式單位＋2 個連結＋17 個引用編號');
  assert.ok(items[0].text.startsWith(`Water ${MK(1, 'H2O')} is a ${MK(2, 'molecule')}`));
  assert.equal(items[0].asIs[0], 1, '公式單位是原樣單位');
  assert.deepEqual(pieceDiag(env), [], '沒有切');
  assert.deepEqual(inlineDiag(env, 'send').map((d) => d.formula), [1]);
  await answerAll(env, pieceEcho);
  assert.equal(byId(env, 'wi').childNodes[0].nodeValue, '譯:ice');
  assert.deepEqual(textsUnder(byId(env, 'wf')), ['H', '2', 'O'], '公式單位的字不寫');
  const big = makeEnv({ gmStore: paired(), page: waterManyPage(18) });
  assert.equal(textsUnder(byId(big, 'wm')).length, 63, '前提：63 個');
  await trigger(big, FM_PLAMO());
  assert.deepEqual(pieceDiag(big), [{ paras: 1, pieces: 2, soft: 0, gap: 0 }], '超過 60 個：先切句段');
  const pieces = sentItems(big).filter((it) => /Water|ice/.test(it.text));
  assert.deepEqual(pieces.map((it) => [it.units, it.asIs && it.asIs[0]]), [[2, 1], [19, 2]], '兩個句段都新格式；句段 1 的公式單位一樣是原樣單位');
  assert.ok(pieces[0].text.startsWith(`Water ${MK(1, 'H2O')} is a ${MK(2, 'molecule')}`));
  assert.deepEqual(env.by('web-error'), []);
});

function inlineCountPage(h, dom) {
  dom.html.setAttribute('lang', 'en');
  dom.body.appendChild(h('main', { id: 'm' },
    h('p', { id: 'more' }, h('a', { href: '/1', id: 'm1' }, 'Alpha one'), ' ', h('a', { href: '/2', id: 'm2' }, 'Beta two')),
    h('p', { id: 'less' }, h('a', { href: '/3', id: 'l1' }, 'Red cars'), ' met ', h('a', { href: '/4', id: 'l2' }, 'blue vans'), ' near ',
      h('a', { href: '/5', id: 'l3' }, 'green hills'), ' today.'),
  ));
}
const countServer = inlineServer((it) => (/Alpha/.test(it.text)
  ? `先看${MK(2, '乙')}再看${MK(1, '甲')}就好`
  : `${MK(3, '綠丘')}${MK(1, '紅車')}${MK(2, '藍車')}今天相遇。`));
const MORE_KIDS = ['先看', '<m2>乙', '再看', '<m1>甲', '就好'];

test('0.15.37 行內重排：網站把搬過的子節點（含腳本新建的文字節點）整批搬進新的元素 → 新建的節點拿掉、不被當成原文送出；重翻後還原只剩網站的節點與原文', async () => {
  const env = makeEnv({ gmStore: paired(), page: inlineCountPage });
  const more = byId(env, 'more');
  const more0 = [...more.childNodes];
  await trigger(env, INL());
  await answerAll(env, countServer);
  assert.deepEqual(kidsText(more).filter((s) => s !== ''), MORE_KIDS);
  const made = more.childNodes.filter((c) => !more0.includes(c));
  assert.ok(made.length >= 2);
  // 網站重繪：包一層新的 <span>，把目前的子節點全搬進去
  const wrap = env.h('span', { id: 'wrap' });
  for (const k of [...more.childNodes]) wrap.appendChild(k);
  more.appendChild(wrap);
  const sent0 = sentItems(env).length;
  await settle(env);
  await answerAll(env, countServer);
  await settle(env);
  for (const t of made) assert.equal(t.parentNode, null, '腳本新建的文字節點不留在頁面上');
  for (const it of sentItems(env).slice(sent0)) assert.ok(!/先看|再看|就好/.test(it.text), `譯文片段不當成原文送出：${it.text}`);
  click(env);
  await settle(env);
  // 順序是網站搬進新元素時的順序（腳本沒有新元素搬動前的紀錄，不去猜）；成員與字要是網站原本的
  assert.deepEqual(new Set(wrap.childNodes), new Set(more0), '還原後新元素裡只有網站原本的節點');
  assert.deepEqual(kidsText(wrap).sort(), [' ', '<m1>Alpha one', '<m2>Beta two']);
  assert.deepEqual(env.by('web-error'), []);
});

test('0.15.37 雙語：譯文行的樣式不取自句子裡的程式碼（程式碼的字比句子多也一樣；<code>、<kbd>、標了不翻譯的 <code>）', async () => {
  const codeCss = { color: 'rgb(200, 0, 0)', fontSize: '12px', fontWeight: '700' };
  const pCss = { color: 'rgb(10, 10, 10)', fontSize: '16px', fontWeight: '400' };
  const page = (h, dom) => {
    dom.html.setAttribute('lang', 'en');
    dom.body.appendChild(h('main', {},
      h('p', { id: 'sc', css: pCss }, 'See ', h('code', { css: codeCss }, 'importlib.metadata.entry_points()'), ' now.'),
      h('p', { id: 'sk', css: pCss }, 'Press ', h('kbd', { css: codeCss }, 'Ctrl+Shift+Alt+P'), ' here.'),
      h('p', { id: 'sn', css: pCss }, 'Call ', h('code', { className: 'notranslate', css: codeCss }, h('span', { css: codeCss }, 'collections.OrderedDict()')), ' twice.'),
    ));
  };
  const env = makeEnv({ gmStore: paired(), page });
  await trigger(env, SETTINGS({ general: { displayMode: 'dual' } }));
  await answerAll(env);
  for (const id of ['sc', 'sk', 'sn']) {
    const el = byId(env, id);
    const t = trOf(el) || nextTr(el);
    assert.ok(t, `${id}：有譯文`);
    const s = t.style.props;
    assert.deepEqual([s.color, s['font-size'], s['font-weight']], ['rgb(10, 10, 10)', '16px', '400'], id);
  }
});

test('0.15.22 行內重排：標記外的字比原有的文字節點多 → 新建文字節點承載；比原有的少 → 多的節點寫成空字串；還原後新建的不見、先後與字都回來', async () => {
  const env = makeEnv({ gmStore: paired(), page: inlineCountPage });
  const more = byId(env, 'more');
  const less = byId(env, 'less');
  const before = pageSnap(env);
  const more0 = [...more.childNodes];
  const less0 = [...less.childNodes];
  await trigger(env, INL());
  assert.deepEqual(sentItems(env).map((it) => [it.text, it.units]), [
    [`${MK(1, 'Alpha one')} ${MK(2, 'Beta two')}`, 2],
    [`${MK(1, 'Red cars')} met ${MK(2, 'blue vans')} near ${MK(3, 'green hills')} today.`, 3],
  ]);
  await answerAll(env, countServer);
  assert.deepEqual(kidsText(more).filter((s) => s !== ''), MORE_KIDS);
  for (const k of more0) assert.equal(k.parentNode, more, '原有的節點都還在');
  const made = more.childNodes.filter((c) => !more0.includes(c));
  assert.ok(made.length >= 2 && made.every((c) => c.nodeType === 3), '多出來的字由新建的文字節點承載');
  assert.deepEqual(kidsText(less).filter((s) => s !== ''), ['<l3>綠丘', '<l1>紅車', '<l2>藍車', '今天相遇。']);
  assert.deepEqual(new Set(less.childNodes), new Set(less0), '比原有的少：不新建、不移除');
  assert.equal(less.childNodes.filter((c) => c.nodeType === 3 && c.nodeValue === '').length, 2, '用不到的兩個文字節點寫成空字串');
  assert.deepEqual(inlineDiag(env, 'use').map((d) => [d.units, d.made]).sort(), [[2, made.length], [3, 0]]);
  const n = env.syncs().length;
  await settle(env);
  await settle(env);
  assert.equal(env.syncs().length, n, '新建的節點不會被當成網頁變動');
  click(env);
  await settle(env);
  assert.equal(pageSnap(env), before, '還原後和觸發前完全相同（新建的節點不見、空白節點的值回來）');
  assert.deepEqual([...more.childNodes], more0);
  assert.deepEqual([...less.childNodes], less0);
  click(env);
  await settle(env);
  assert.deepEqual(kidsText(more).filter((s) => s !== ''), MORE_KIDS, '再點：結果和第一次相同');
  assert.equal(env.syncs().length, n);
  assert.deepEqual(env.by('web-error'), []);
});

test('0.15.22 行內重排（Codex 第 2 輪）：瀏覽器有 moveBefore 而且對還沒接上文件的節點會丟 HierarchyRequestError → 新建的節點一律 insertBefore、既有的節點用 moveBefore，套用成功', async () => {
  const calls = { move: [], insert: [] };
  const env = makeEnv({ gmStore: paired(), page: inlineCountPage });
  const more = byId(env, 'more');
  const more0 = [...more.childNodes];
  const real = more.insertBefore.bind(more);
  more.insertBefore = (c, ref) => { calls.insert.push(c); return real(c, ref); };
  more.moveBefore = (c, ref) => {
    if (c.parentNode !== more) throw Object.assign(new Error('node is not connected'), { name: 'HierarchyRequestError' });
    calls.move.push(c);
    return real(c, ref);
  };
  await trigger(env, INL());
  await answerAll(env, countServer);
  assert.deepEqual(kidsText(more).filter((s) => s !== ''), MORE_KIDS);
  assert.deepEqual(inlineDiag(env, 'abort'), [], '沒有因為 moveBefore 丟例外而放棄');
  assert.ok(calls.insert.length >= 2 && calls.insert.every((c) => c.nodeType === 3 && !more0.includes(c)), '新建的節點都用 insertBefore');
  assert.ok(calls.move.length > 0 && calls.move.every((c) => more0.includes(c)), '既有的節點用 moveBefore');
  click(env);
  await settle(env);
  assert.deepEqual([...more.childNodes], more0, '還原後先後相同、新建的不見');
  assert.deepEqual(env.by('web-error'), []);
});

test('0.15.22 行內重排（Codex 第 2 輪）：搬到一半丟例外 → 整個復原（先後與字回到翻譯前、沒有殘留新建節點），這一段改用現行格式翻完', async () => {
  const env = makeEnv({ gmStore: paired(), page: jaguarPage });
  const p = byId(env, 'j');
  const kids0 = [...p.childNodes];
  const real = p.insertBefore.bind(p);
  let n = 0;
  let armed = true;
  p.insertBefore = (c, ref) => {
    if (armed && ++n === 2) { armed = false; throw Object.assign(new Error('boom'), { name: 'HierarchyRequestError' }); }
    return real(c, ref);
  };
  await trigger(env, INL());
  const mid = pageSnap(env);
  const first = env.live()[0];
  reply(first, 200, inlineServer(() => JAG_OUT)(first));
  await settle(env);
  assert.deepEqual(inlineDiag(env, 'abort'), [{ abort: 1, err: 'HierarchyRequestError' }]);
  assert.deepEqual([...p.childNodes], kids0, '子節點的先後回到翻譯前、沒有多出來的節點');
  assert.equal(pageSnap(env), mid, '寫過的字都放回原文');
  // 改用現行格式重送
  assert.deepEqual(formsOf(env.live()), [[[JAG_MARKS, false]]]);
  await answerAll(env, markEcho);
  assert.deepEqual([...p.childNodes], kids0, '現行格式不搬元素');
  assert.equal(byId(env, 'a2').textContent, '譯:disc brakes');
  assert.deepEqual(env.by('web-fight'), []);
  assert.deepEqual(env.by('web-error'), []);
});

test('0.15.22 行內重排（Codex 第 2 輪）：譯文在路上時網站在單位之間插了圖片／把段落改成 flex／使用者把焦點移到連結 → 這份結果不套用（一個節點都不動），改送現行格式', async () => {
  const cases = [
    ['gap', (env, p) => p.insertBefore(env.h('img', {}), byId(env, 'a2'))],
    ['flex', (env, p) => { p.css.display = 'flex'; }],
    ['focus', (env) => { env.dom.document.activeElement = byId(env, 'a2'); }],
  ];
  for (const [why, change] of cases) {
    const env = makeEnv({ gmStore: paired(), page: jaguarPage });
    const p = byId(env, 'j');
    await trigger(env, INL());
    const first = env.live()[0];
    assert.equal(first.body.items[0].units, 4, why);
    change(env, p);
    await settle(env);
    const kids1 = [...p.childNodes];
    const texts1 = textsUnder(p);
    reply(first, 200, inlineServer(() => JAG_OUT)(first));
    await settle(env);
    assert.deepEqual([...p.childNodes], kids1, `${why}：節點的先後不變`);
    assert.deepEqual(inlineDiag(env, 'use'), [], why);
    // 兩道關卡擇一擋下：送出後段落的送法變了（批次那邊判過期、重送時記 skip）或寫入前重驗資格（stale）
    assert.ok([...inlineDiag(env, 'stale').map((d) => d.why), ...Object.keys(skipTotals(env))].includes(why), `${why}：沒套用的原因有記下來`);
    assert.ok(env.syncs().every((r, i) => i === 0 || r.body.items.every((it) => !hasKey(it, 'units'))), `${why}：之後不再送 units`);
    await answerAll(env, markEcho);
    await answerAll(env, markEcho);
    assert.equal(byId(env, 'a2').textContent, '譯:disc brakes', `${why}：照現行格式翻完`);
    assert.deepEqual([...p.childNodes], kids1, why);
    assert.deepEqual(texts1.length, textsUnder(p).length, why);
    assert.deepEqual(env.by('web-error'), [], why);
  }
});

test('0.15.22 行內重排的退路：伺服器退回（fallback）→ 現行格式 → 再退回 → 逐節點；回應沒有 inline:true（舊伺服器）→ 結果丟掉、整頁關掉、重送現行格式；noInline（同步的在最外層、號碼牌的在那一張的結果裡）→ 整頁關掉', async () => {
  // 1) 新格式失敗 → 現行固定格 → 逐節點
  const env = makeEnv({ gmStore: paired(), page: jaguarPage });
  const p = byId(env, 'j');
  const kids0 = [...p.childNodes];
  await trigger(env, INL());
  let live = env.live();
  assert.equal(live[0].body.items[0].units, 4);
  reply(live[0], 200, inlineServer((it) => ({ text: it.text, fallback: true }))(live[0]));
  await settle(env);
  assert.deepEqual(inlineDiag(env, 'fail'), [{ fail: 1 }]);
  assert.deepEqual(inlineDiag(env, 'inlineOff'), [], '只有這一段關，不是整頁');
  live = env.live();
  assert.deepEqual(formsOf(live), [[[JAG_MARKS, false]]], '照現行格式重送');
  reply(live[0], 200, markFallback(live[0]));
  await settle(env);
  live = env.live();
  assert.ok(live[0].body.items.length > 1 && live[0].body.items.every((it) => !it.marks && !it.units), '再不過 → 逐節點');
  await answerAll(env);
  assert.equal(byId(env, 'a2').textContent, '譯:disc brakes');
  assert.deepEqual([...p.childNodes], kids0);

  // 2) 舊伺服器：不認得 units，當純文字翻了、回應沒有 inline:true
  const old = makeEnv({ gmStore: paired(), page: jaguarPage });
  const po = byId(old, 'j');
  const texts0 = textsUnder(po);
  await trigger(old, INL());
  live = old.live();
  reply(live[0], 200, inlineServer((it) => ({ text: `譯:${it.text}` }))(live[0]));
  await settle(old);
  assert.deepEqual(textsUnder(po), texts0, '這份結果丟掉不用');
  assert.deepEqual(inlineDiag(old, 'inlineOff'), [{ inlineOff: 'old-server' }]);
  assert.deepEqual(formsOf(old.live()), [[[JAG_MARKS, false]]]);
  await answerAll(old, markEcho);
  assert.equal(byId(old, 'a2').textContent, '譯:disc brakes');
  // 之後新出現的段落直接送現行格式（同一頁只浪費一批）
  byId(old, 'm').appendChild(old.h('p', { id: 'late' }, old.h('a', { href: '/a' }, 'Later link'), ' meets ', old.h('a', { href: '/b' }, 'last link'), ' at the end.'));
  await settle(old);
  old.ioFire();
  await settle(old);
  assert.deepEqual(formsOf(old.live()), [[[4, false]]]);
  assert.equal(skipTotals(old).off, 2, '重送的那一段＋新段落：原因都是整頁已關');
  await answerAll(old, markEcho);

  // 3) noInline（同步端點：回應最外層）
  const pl = makeEnv({ gmStore: paired(), page: jaguarPage });
  await trigger(pl, INL());
  live = pl.live();
  reply(live[0], 200, { ...inlineServer((it) => ({ text: it.text, fallback: true }))(live[0]), noInline: true });
  await settle(pl);
  assert.deepEqual(inlineDiag(pl, 'inlineOff'), [{ inlineOff: 'server' }]);
  assert.deepEqual(formsOf(pl.live()), [[[JAG_MARKS, false]]]);
  await answerAll(pl, markEcho);
  assert.equal(byId(pl, 'a2').textContent, '譯:disc brakes');

  // 4) noInline（號碼牌：那一張的結果物件裡）
  const tk = makeEnv({ gmStore: paired(), page: jaguarPage, tickets: 'on' });
  await trigger(tk, INL());
  const jobs = [...tk.ts.jobs.values()];
  assert.equal(jobs.length, 1);
  assert.equal(jobs[0].body.items[0].units, 4);
  jobs[0].out = (rec) => ({ ...inlineServer((it) => ({ text: it.text, fallback: true }))(rec), noInline: true });
  tk.ts.finish();
  await settle(tk);
  assert.deepEqual(inlineDiag(tk, 'inlineOff'), [{ inlineOff: 'server' }]);
  const again = [...tk.ts.jobs.values()];
  assert.equal(again.length, 2, '照現行格式重送');
  assert.deepEqual(again[1].body.items.map((it) => [it.marks, hasKey(it, 'units')]), [[JAG_MARKS, false]]);
  again[1].out = markEcho;
  tk.ts.finish();
  await settle(tk);
  assert.equal(byId(tk, 'a2').textContent, '譯:disc brakes');
  for (const e of [env, old, pl, tk]) assert.deepEqual(e.by('web-error'), []);
});

test('0.15.22 行內重排：網站在搬過的段落裡加子節點 → 還原後重來（對照表命中、不重送）；同一段連續 3 次 → 這一段改用現行格式（照樣翻，不再搬）', async () => {
  const env = makeEnv({ gmStore: paired(), page: jaguarPage });
  const p = byId(env, 'j');
  const kids0 = [...p.childNodes];
  await trigger(env, INL());
  await answerAll(env, inlineServer(() => JAG_OUT));
  const n = env.syncs().length;
  const added = [];
  for (let i = 0; i < 2; i++) {
    const extra = env.h('i', { id: `x${i}` });
    added.push(extra);
    p.appendChild(extra);
    await settle(env);
    assert.deepEqual(kidsText(p), [...JAG_KIDS, ...added.map((e) => `<${e.id}>`)], `第 ${i + 1} 次：還原後照對照表重新套用`);
    assert.equal(env.syncs().length, n, '不重送');
  }
  const third = env.h('i', { id: 'x2' });
  p.appendChild(third);
  await settle(env);
  assert.deepEqual(inlineDiag(env, 'fight'), [{ fight: 1 }]);
  assert.deepEqual([...p.childNodes], [...kids0, ...added, third], '第 3 次：放回原本的順序');
  assert.deepEqual(formsOf(env.live()), [[[JAG_MARKS, false]]], '改用現行格式送');
  await answerAll(env, markEcho);
  assert.equal(byId(env, 'a2').textContent, '譯:disc brakes', '照樣有譯文');
  assert.deepEqual([...p.childNodes], [...kids0, ...added, third], '不再搬');
  assert.deepEqual(env.by('web-fight'), [], '不是整段放棄');
  assert.deepEqual(env.by('web-error'), []);
});

test('0.15.22 行內重排（Codex 第 1 輪）：網站只把既有節點搬回原本的先後（不增不減、文字沒變）→ 偵測得到、還原後重來；連續達門檻 → 改用現行格式繼續翻', async () => {
  const env = makeEnv({ gmStore: paired(), page: jaguarPage });
  const p = byId(env, 'j');
  const kids0 = [...p.childNodes];
  await trigger(env, INL());
  await answerAll(env, inlineServer(() => JAG_OUT));
  const n = env.syncs().length;
  const putBack = async () => {
    for (const k of kids0) p.appendChild(k);   // 網站（框架重繪）照自己記得的順序重排：成員相同、先後不同
    await settle(env);
  };
  await putBack();
  assert.deepEqual(kidsText(p), JAG_KIDS, '第 1 次：重新照譯文排');
  await putBack();
  assert.deepEqual(kidsText(p), JAG_KIDS, '第 2 次');
  assert.equal(env.syncs().length, n);
  await putBack();
  assert.deepEqual(inlineDiag(env, 'fight'), [{ fight: 1 }]);
  assert.deepEqual(formsOf(env.live()), [[[JAG_MARKS, false]]]);
  await answerAll(env, markEcho);
  assert.deepEqual([...p.childNodes], kids0, '順序留給網站');
  assert.equal(byId(env, 'a3').textContent, '譯:Le Mans', '段落最後有譯文');
  assert.deepEqual(env.by('web-fight'), [], '不是整段放棄');
  assert.deepEqual(env.by('web-error'), []);
});

function adjacentPage(h, dom) {
  dom.html.setAttribute('lang', 'ja');
  dom.body.appendChild(h('main', { id: 'm' },
    h('p', { id: 'adj' }, h('a', { href: '/t', id: 'k1' }, '東京都'), ' ', h('a', { href: '/o', id: 'k2' }, '大阪府'), 'の話です。'),
    h('p', { id: 'sp' }, h('a', { href: '/h', id: 's1' }, 'Hello'), h('a', { href: '/w', id: 's2' }, '世界'), 'です'),
  ));
}
const EN = (patch = {}) => INL({ ...patch, general: { targetLang: 'en', ...(patch.general || {}) } });

test('0.15.22 行內重排（Codex 第 1、3 輪）：兩個相鄰連結之間只有一個空白、目標語言英文 → 套用後兩個連結之間仍有一個空白（有節點承載）；空白寫在標記裡也一樣；單位的譯文和原文相同時不寫字但空白照樣處理', async () => {
  const env = makeEnv({ gmStore: paired(), page: adjacentPage });
  const adj = byId(env, 'adj');
  const sp = byId(env, 'sp');
  const before = pageSnap(env);
  const blank = adj.childNodes[1];
  const helloNode = byId(env, 's1').childNodes[0];
  await trigger(env, EN());
  assert.deepEqual(sentItems(env).map((it) => [it.text, it.units]), [[`${MK(1, '東京都')} ${MK(2, '大阪府')}の話です。`, 2], [`${MK(1, 'Hello')}${MK(2, '世界')}です`, 2]]);
  await answerAll(env, inlineServer((it) => (/東京/.test(it.text) ? `About ${MK(2, 'Osaka')} ${MK(1, 'Tokyo')}.` : `${MK(1, 'Hello ')}${MK(2, 'world')}`)));
  assert.deepEqual(kidsText(adj).filter((s) => s !== ''), ['About ', '<k2>Osaka', ' ', '<k1>Tokyo', '.']);
  assert.ok(adj.childNodes.includes(blank), '原本那個只有空白的節點還在');
  assert.deepEqual(kidsText(sp).filter((s) => s !== ''), ['<s1>Hello', ' ', '<s2>world'], '標記裡的空白移到兩個連結之間');
  assert.equal(byId(env, 's1').childNodes[0], helloNode, '譯文和原文相同的連結：節點與字都沒動');
  click(env);
  await settle(env);
  assert.equal(pageSnap(env), before, '還原後空白節點的值和翻譯前相同');
  assert.equal(adj.childNodes[1], blank);
  assert.deepEqual(env.by('web-error'), []);
});

test('0.15.22 行內重排：切換顯示方式——僅譯文 → 雙語（順序放回、譯文＝整段接起來的字）→ 僅譯文（照譯文重排），來回都不重送', async () => {
  const env = makeEnv({ gmStore: paired(), page: jaguarPage });
  const p = byId(env, 'j');
  const before = pageSnap(env);
  const kids0 = [...p.childNodes];
  await trigger(env, INL());
  await answerAll(env, inlineServer(() => JAG_OUT));
  const n = env.syncs().length;
  await switchMode(env, 'dual', { immediateChars: 99999 });
  assert.deepEqual([...p.childNodes].filter((c) => kids0.includes(c)), kids0, '雙語：元素放回原本的順序');
  assert.equal(byId(env, 'a2').textContent, 'disc brakes', '原文放回');
  assert.equal(allTr(env).length, 1);
  assert.equal(allTr(env)[0].textContent, '捷豹汽車於 1953 年在勒芒派出三輛配備碟式煞車的賽車並獲勝。[17]這宣告了終結。');
  await switchMode(env, 'translation', { immediateChars: 99999 });
  assert.deepEqual(kidsText(p), JAG_KIDS, '切回僅譯文：照譯文重排');
  assert.equal(allTr(env).length, 0);
  assert.equal(env.syncs().length, n, '來回都不重送');
  click(env);
  await settle(env);
  assert.equal(pageSnap(env), before);
  assert.deepEqual(env.by('web-error'), []);
});

test('0.15.22 行內重排：同一筆請求不同時有帶 marks 與帶 units 的段落（伺服器會回 400）；純文字可以和任一種同批', async () => {
  const page = (h, dom) => {
    dom.html.setAttribute('lang', 'en');
    const A = (t) => h('a', { href: '/x' }, t);
    dom.body.appendChild(h('main', { id: 'm' },
      h('p', {}, 'Plain paragraph number one here'),
      h('p', {}, A('First link'), ' joins ', A('second link'), ' in a line.'),
      h('p', {}, 'Just ', A('single link'), ' in this one.'),
      h('p', {}, A('Third link'), ' meets ', A('fourth link'), ' right here.'),
      h('p', {}, 'Plain paragraph number two here'),
    ));
  };
  const env = makeEnv({ gmStore: paired(), page });
  await trigger(env, INL());
  const seen = [];
  const done = new Set();
  for (let i = 0; i < 20 && env.live().length; i++) {
    for (const r of env.live()) {
      if (done.has(r)) continue;
      done.add(r);
      const kinds = r.body.items.map((it) => (it.units ? 'u' : it.marks ? 'm' : 't'));
      seen.push(kinds.join(''));
      assert.ok(!(kinds.includes('u') && kinds.includes('m')), `同一筆混了兩種：${kinds.join('')}`);
      reply(r, 200, inlineServer((it) => it.text.replace(/⟦(\d+)⟧([\s\S]*?)⟦\/\1⟧/g, (m, k, s) => MK(k, `譯:${s}`)))(r));
    }
    await settle(env);
  }
  const all = seen.join('');
  assert.equal(all.replace(/[^u]/g, '').length, 2, `兩段用行內重排：${seen.join('|')}`);
  assert.equal(all.replace(/[^m]/g, '').length, 1, '一段照現行格式');
  assert.equal(all.replace(/[^t]/g, '').length, 2);
  assert.deepEqual(env.by('web-error'), []);
});

// ---------------------------------------------------------------------------
// 載入器瘦身（plans/imt-lite-loader-thin.md）階段 1：外殼在框架裡選片段還是內建退路、片段失敗怎麼收拾、
// 發佈與伺服器關閉自動更新、協定相容（兩邊都是整份腳本，對手是改版前 0.15.18 的原檔）、host.configure、設定頁提示。
// 片段本身在乾淨環境的測試、禁用名稱檢查、外殼雜湊在 userscript-loader-thin.test.js
// ---------------------------------------------------------------------------

// 改版前的實際腳本（git 取出的 0.15.18 原檔）：握手程式還在安裝版那一層、訊息不帶 caps、外殼沒有版本號
const OLD_SOURCE = fs.readFileSync(path.join(__dirname, '..', 'test-fixtures', 'translate-0.15.18.user.js'), 'utf8');
const SNIPPET = us.frameBootSource();
const badListOf = (store) => (store['loader.bad'] ? JSON.parse(store['loader.bad']) : []);
const mustEdit = (text, from, to) => { assert.ok(text.includes(from), `改寫找不到：${from.slice(0, 60)}`); return text.replace(from, to); };
// 一個框架（不經 makeFrame：紀錄由各測試自己放、跑哪一種自己看）
const rawFrame = (top, clk, i, extra = {}) => makeEnv({
  href: 'https://widgets.example.net/embed', gmStore: top.gmStore, page: frameDoc(), now: clk.now, size: { w: 300, h: 150 },
  parent: { env: top, el: top.dom.refs.frames[i] }, ...extra,
});
// 最上層開始翻譯、框架完成握手並翻好
async function handshake(top, frames) {
  await trigger(top);
  await answerAll(top);
  await serveFrames(top, frames);
}
const frameFails = (f) => f.by('loader-frame-fail').map((d) => [d.mode, d.phase, d.name]);
// 覆蓋版紀錄（可改寫內容）；簽章＝HMAC(通行碼, 程式)
function overrideWith(version, edit) {
  let code = mustEdit(SOURCE, `// @version      ${BUILTIN}`, `// @version      ${version}`);
  code = mustEdit(code, `const VERSION = '${BUILTIN}';`, `const VERSION = '${version}';`);
  if (edit) code = edit(code);
  const signature = crypto.createHmac('sha256', SECRET).update(code, 'utf8').digest('hex');
  return { raw: JSON.stringify({ schema: 1, version, code, signature, origin: ORIGIN, savedAt: 1 }), code, signature, version };
}
const storedFrameBoot = (store) => (store['loader.frameBoot'] ? JSON.parse(store['loader.frameBoot']) : null);

test('載入器瘦身 外殼在框架裡：有合法且比安裝版新的片段 → 跑片段；沒有／版本不比安裝版新／簽章錯／來源不合／停用／伺服器已關閉／簽章在隔離清單裡／頁面不准動態執行 → 跑內建退路，握手照樣成功', async () => {
  const good = frameBootRecord();
  const quarantined = JSON.stringify([{ signature: good.signature, version: good.version, reason: 'frame-init', at: 1 }]);
  // [說明, 儲存裡多放的, 框架環境的選項, 跑哪一種, 原因, 紀錄之後的樣子（'same'＝原樣；''＝被清掉；undefined＝本來就沒有）, 通行碼讀幾次]
  const cases = [
    ['合法且較新', { 'loader.frameBoot': good.raw }, {}, 'snippet', 'valid', 'same', 1],
    ['沒有紀錄', {}, {}, 'builtin', 'none', undefined, 0],
    ['紀錄是空字串（清掉過）', { 'loader.frameBoot': '' }, {}, 'builtin', 'none', 'same', 0],
    ['版本和安裝版一樣（剛重裝完）', { 'loader.frameBoot': frameBootRecord(SECRET, BUILTIN).raw }, {}, 'builtin', 'not-newer', 'same', 0],
    ['版本比安裝版舊', { 'loader.frameBoot': frameBootRecord(SECRET, '0.15.1').raw }, {}, 'builtin', 'not-newer', 'same', 0],
    ['簽章錯（別把通行碼簽的）', { 'loader.frameBoot': frameBootRecord('ee'.repeat(32)).raw }, {}, 'builtin', 'bad-signature', '', 1],
    ['程式被改過', { 'loader.frameBoot': JSON.stringify({ ...JSON.parse(good.raw), code: `${good.code}\n` }) }, {}, 'builtin', 'bad-signature', '', 1],
    ['來源不是目前配對的伺服器', { 'loader.frameBoot': frameBootRecord(SECRET, SNIPPET_VERSION, { origin: 'http://127.0.0.1:9999' }).raw }, {}, 'builtin', 'origin-mismatch', '', 1],
    ['不是 JSON', { 'loader.frameBoot': '{oops' }, {}, 'builtin', 'bad-json', '', 1],
    ['超過 64 KB', { 'loader.frameBoot': frameBootRecord(SECRET, SNIPPET_VERSION, { code: `${good.code}\n//${'x'.repeat(64 * 1024)}` }).raw }, {}, 'builtin', 'too-large', '', 1],
    ['選單停用了自動更新', { 'loader.frameBoot': good.raw, 'loader.disabled': true }, {}, 'builtin', 'disabled', 'same', 0],
    ['伺服器回報自動更新已關閉', { 'loader.frameBoot': good.raw, 'loader.serverOff': true }, {}, 'builtin', 'server-off', 'same', 0],
    ['簽章在隔離清單裡', { 'loader.frameBoot': good.raw, 'loader.bad': quarantined }, {}, 'builtin', 'quarantined', '', 1],
    ['頁面不准動態執行', { 'loader.frameBoot': good.raw }, { evalBlocked: true }, 'builtin', 'eval-blocked', 'same', 1],
  ];
  for (const [label, extra, envOpts, mode, reason, after, tokenReads] of cases) {
    const clk = frameClock();
    const top = makeEnv({ gmStore: paired(extra), page: frameHost([[760, 125]]), now: clk.now });
    const before = top.gmStore['loader.frameBoot'];
    const frame = rawFrame(top, clk, 0, envOpts);
    await settleAll([top, frame]);
    assert.deepEqual(frameModeOf(frame), [[mode, mode === 'snippet' ? SNIPPET_VERSION : BUILTIN, reason]], label);
    assert.deepEqual(frameFails(frame), [], label);
    assert.equal(top.gmStore['loader.frameBoot'], after === 'same' ? before : after, `${label}：紀錄`);
    assert.equal(frame.reads.token || 0, tokenReads, `${label}：通行碼只在要驗「比安裝版新」的片段時讀`);
    assert.equal(booted(frame), false, `${label}：握手前不啟動`);
    assert.equal(frame.requests.length + frame.clock.timers.size + frame.mos.length, 0, `${label}：閒置什麼都不做`);
    assert.deepEqual(top.msgs.map((m) => [m.dir, m.data.imtLite]), [['up', 'frame-hello']], label);
    // 不論哪一種，握手照樣成功、框架自己翻
    await handshake(top, [frame]);
    assert.equal(booted(frame), true, label);
    assert.equal(nextTr(byId(frame, 'fp1')).textContent, '譯:Pledged towards charity today', label);
    assert.equal(frame.by('loader-boot').length, 1, label);
    noLeak(frame, good.signature, SNIPPET.slice(0, 60));
    for (const f of [top, frame]) assert.deepEqual(f.by('web-error'), [], label);
  }
  // 還沒配對（沒有通行碼）：驗不了簽章 → 內建退路，紀錄留著（可能只是還沒讀到）
  const clk = frameClock();
  const top = makeEnv({ gmStore: { serverOrigin: ORIGIN, uiLang: 'en', 'loader.frameBoot': good.raw }, page: frameHost([[760, 125]]), now: clk.now });
  const frame = rawFrame(top, clk, 0);
  assert.deepEqual(frameModeOf(frame), [['builtin', BUILTIN, 'not-paired']]);
  assert.equal(top.gmStore['loader.frameBoot'], good.raw);
  // 簽章錯的紀錄：清之前重讀，儲存裡已經換成別的就不清
  const swapClk = frameClock();
  const swapTop = makeEnv({ gmStore: paired({ 'loader.frameBoot': frameBootRecord('ee'.repeat(32)).raw }), page: frameHost([[760, 125]]), now: swapClk.now });
  const realGet = swapTop.gmStore;
  let reads = 0;
  const racing = new Proxy(realGet, {
    get(target, key) {
      // 第二次讀片段紀錄（清之前的重讀）時，別的分頁已經放了新的
      if (key === 'loader.frameBoot' && ++reads === 2) target[key] = good.raw;
      return target[key];
    },
  });
  const racer = rawFrame(swapTop, swapClk, 0, { gmStore: racing });
  assert.deepEqual(frameModeOf(racer), [['builtin', BUILTIN, 'bad-signature']]);
  assert.equal(realGet['loader.frameBoot'], good.raw, '別的分頁剛放的新紀錄不被清掉');
});

// YouTube 的 Trusted Types（plans/imt-lite-loader-csp.md「自動測試」2、4、5 的框架那一半；最上層那一半在 userscript-browser.test.js）
test('載入器 Trusted Types（框架）：YouTube 聊天室框架 new Function 被擋 → 片段與握手後的下載版都走 tt-eval、政策只建一次；沒有可編的東西不建政策；政策建不了 → 內建退路、不隔離不清除；tt-eval 的語法錯誤隔離；不是 YouTube 的框架不走這條路', async () => {
  const YT_TOP = 'https://www.youtube.com/';
  const frameAt = (top, clk, href, extra = {}) => makeEnv({
    href, gmStore: top.gmStore, page: frameDoc(), now: clk.now, size: { w: 300, h: 150 },
    parent: { env: top, el: top.dom.refs.frames[0] }, tt: true, ...extra,
  });
  const CHAT = 'https://www.youtube.com/live_chat?v=abc';
  const viaOf = (f) => f.by('loader-frame').map((d) => [d.mode, d.via, d.why]);
  const good = frameBootRecord();

  // (a) 片段＋下載版都在：主頁與聊天室框架是同一版，都走 tt-eval
  {
    const clk = frameClock();
    const ov = overrideWith(SNIPPET_VERSION);
    const top = makeEnv({ href: YT_TOP, gmStore: paired({ 'loader.frameBoot': good.raw, 'loader.override': ov.raw }), page: frameHost([[760, 125]]), now: clk.now, tt: true });
    assert.deepEqual(top.by('loader-boot').map((b) => [b.mode, b.active, b.via]), [['override', SNIPPET_VERSION, 'tt-eval']]);
    const frame = frameAt(top, clk, CHAT);
    await settleAll([top, frame]);
    assert.deepEqual(frameModeOf(frame), [['snippet', SNIPPET_VERSION, 'valid']]);
    assert.deepEqual(viaOf(frame), [['snippet', 'tt-eval', null]]);
    assert.deepEqual(frame.tt.policies, ['yakuru-loader']);
    await handshake(top, [frame]);
    assert.deepEqual(frame.by('loader-boot').map((b) => [b.mode, b.active, b.via, b.evalOk]), [['override', SNIPPET_VERSION, 'tt-eval', false]], '握手後框架也跑下載版');
    assert.deepEqual(frame.tt.policies, ['yakuru-loader'], '同一個框架編兩次，政策只建一次');
    assert.equal(frame.tt.evals, 2);
    assert.equal(nextTr(byId(frame, 'fp1')).textContent, '譯:Pledged towards charity today');
    assert.deepEqual(frame.by('loader-status'), [], '框架不印 loader-status');
    assert.equal(top.gmStore['loader.frameBoot'], good.raw);
    assert.deepEqual(badListOf(top.gmStore), []);
    noLeak(frame, good.signature, ov.signature, SNIPPET.slice(0, 60));
    for (const f of [top, frame]) assert.deepEqual(f.by('web-error'), []);
  }
  // (b) 沒有片段、沒有下載版：整個框架啟動（含握手後）不建政策
  {
    const clk = frameClock();
    const top = makeEnv({ href: YT_TOP, gmStore: paired(), page: frameHost([[760, 125]]), now: clk.now });
    const frame = frameAt(top, clk, CHAT);
    await settleAll([top, frame]);
    assert.deepEqual(frameModeOf(frame), [['builtin', BUILTIN, 'none']]);
    await handshake(top, [frame]);
    assert.deepEqual(frame.by('loader-boot').map((b) => [b.mode, b.reason]), [['builtin', 'none']]);
    assert.deepEqual(frame.tt.policies, []);
  }
  // (c) 政策建不了／eval(TrustedScript) 也被擋：內建退路，不隔離、不清除片段
  for (const tt of [{ policy: 'throw' }, { script: 'evalerror' }]) {
    const clk = frameClock();
    const top = makeEnv({ href: YT_TOP, gmStore: paired({ 'loader.frameBoot': good.raw }), page: frameHost([[760, 125]]), now: clk.now });
    const frame = frameAt(top, clk, CHAT, { tt });
    await settleAll([top, frame]);
    const label = JSON.stringify(tt);
    assert.deepEqual(frameModeOf(frame), [['builtin', BUILTIN, 'eval-blocked']], label);
    assert.deepEqual(viaOf(frame), [['builtin', 'builtin', 'tt-blocked']], label);
    assert.deepEqual(frameFails(frame), [], label);
    assert.equal(top.gmStore['loader.frameBoot'], good.raw, `${label}：不清除`);
    assert.deepEqual(badListOf(top.gmStore), [], `${label}：不隔離`);
    await handshake(top, [frame]);
    assert.equal(nextTr(byId(frame, 'fp1')).textContent, '譯:Pledged towards charity today', `${label}：握手照樣成功`);
  }
  // (d) tt-eval 路徑的語法錯誤：隔離、清掉、同一次載入改跑內建退路
  {
    const broken = frameBootRecord(SECRET, SNIPPET_VERSION, { code: `${SNIPPET}\nconst = ;` });
    const clk = frameClock();
    const top = makeEnv({ href: YT_TOP, gmStore: paired({ 'loader.frameBoot': broken.raw }), page: frameHost([[760, 125]]), now: clk.now });
    const frame = frameAt(top, clk, CHAT);
    await settleAll([top, frame]);
    assert.deepEqual(frameModeOf(frame), [['builtin', BUILTIN, 'compile-error']]);
    assert.deepEqual(viaOf(frame), [['builtin', 'builtin', 'syntax-error']]);
    assert.deepEqual(frameFails(frame), [['snippet', 'compile', 'SyntaxError']]);
    assert.deepEqual(badListOf(top.gmStore).map((e) => [e.signature, e.reason]), [[broken.signature, 'frame-compile']]);
    assert.equal(top.gmStore['loader.frameBoot'], '');
    noLeak(frame, broken.signature, 'const = ;');
  }
  // (e) 跳出包裝的片段：原文核對不符 → 不呼叫、隔離
  {
    const escape = frameBootRecord(SECRET, SNIPPET_VERSION, { code: `${SNIPPET}\n}); globalThis.__escaped = 1; (function(){` });
    const clk = frameClock();
    const top = makeEnv({ href: YT_TOP, gmStore: paired({ 'loader.frameBoot': escape.raw }), page: frameHost([[760, 125]]), now: clk.now });
    const frame = frameAt(top, clk, CHAT);
    await settleAll([top, frame]);
    assert.deepEqual(frameModeOf(frame), [['builtin', BUILTIN, 'compile-error']]);
    assert.deepEqual(viaOf(frame), [['builtin', 'builtin', 'shape-mismatch']]);
    assert.deepEqual(badListOf(top.gmStore).map((e) => [e.signature, e.reason]), [[escape.signature, 'frame-compile']]);
    assert.equal(top.msgs.filter((m) => m.data.imtLite === 'frame-hello').length, 1, '片段沒被呼叫：只有內建退路打的一次招呼');
  }
  // (f) 不是 YouTube 的框架：有 trustedTypes 也不走這條路
  {
    const clk = frameClock();
    const top = makeEnv({ gmStore: paired({ 'loader.frameBoot': good.raw }), page: frameHost([[760, 125]]), now: clk.now });
    const frame = frameAt(top, clk, 'https://widgets.example.net/embed');
    await settleAll([top, frame]);
    assert.deepEqual(frameModeOf(frame), [['builtin', BUILTIN, 'eval-blocked']]);
    assert.deepEqual(viaOf(frame), [['builtin', 'builtin', null]]);
    assert.deepEqual(frame.tt.policies, []);
    assert.equal(top.gmStore['loader.frameBoot'], good.raw);
  }
});

test('載入器瘦身 realTop：外殼把 unsafeWindow.top 交給片段——訊息來源是沙箱的 window.top 或真正的最上層都接受，別的視窗不理（片段與內建退路都一樣）', async () => {
  for (const mode of ['builtin', 'snippet']) {
    const clk = frameClock();
    const top = makeEnv({ gmStore: paired(mode === 'snippet' ? { 'loader.frameBoot': frameBootRecord().raw } : {}), page: frameHost([[760, 125]]), now: clk.now });
    const realTop = { postMessage() {} };   // 頁面那一邊看到的最上層（和沙箱裡包過一層的不是同一個物件）
    const frame = rawFrame(top, clk, 0, { unsafeTop: realTop });
    await settleAll([top, frame]);
    assert.equal(frameModeOf(frame)[0][0], mode);
    const sid = 'c'.repeat(32);
    top.gmStore[`webFrameSess:${sid}`] = JSON.stringify({ origin: 'https://example.com', on: true, mode: 'dual', seq: 1, ts: FRAME_T0 });
    const hellos = () => top.msgs.filter((m) => m.data.imtLite === 'frame-hello').length;
    const h0 = hellos();
    frame.win.fire('message', { data: us.frameMsg('ping'), source: { postMessage() {} }, origin: 'https://example.com' });
    assert.equal(hellos(), h0, `${mode}：別的視窗送的 ping 不回`);
    frame.win.fire('message', { data: us.frameMsg('ping'), source: realTop, origin: 'https://example.com' });
    assert.equal(hellos(), h0 + 1, `${mode}：真正的最上層送的 ping 有回`);
    frame.win.fire('message', { data: us.frameMsg('ping'), source: frame.win.top, origin: 'https://example.com' });
    assert.equal(hellos(), h0 + 2, `${mode}：沙箱的 window.top 送的也回`);
    frame.win.fire('message', { data: us.frameMsg('sid', sid, 1), source: { postMessage() {} }, origin: 'https://example.com' });
    assert.equal(booted(frame), false, `${mode}：別的視窗送的 sid 不理`);
    frame.win.fire('message', { data: us.frameMsg('sid', sid, 1), source: realTop, origin: 'https://example.com' });
    assert.equal(booted(frame), true, `${mode}：真正的最上層送的 sid 讓它啟動`);
  }
});

test('載入器瘦身 片段編不過（語法錯誤）：隔離、清掉紀錄、同一次載入改跑內建退路，握手照樣成功；診斷只記例外型別', async () => {
  const broken = frameBootRecord(SECRET, SNIPPET_VERSION, { code: `${SNIPPET}\nconst = ;` });
  const clk = frameClock();
  const top = makeEnv({ gmStore: paired({ 'loader.frameBoot': broken.raw }), page: frameHost([[760, 125]]), now: clk.now });
  const frame = rawFrame(top, clk, 0);
  await settleAll([top, frame]);
  assert.deepEqual(frameModeOf(frame), [['builtin', BUILTIN, 'compile-error']], '還沒有任何副作用就改跑內建退路');
  assert.deepEqual(frameFails(frame), [['snippet', 'compile', 'SyntaxError']]);
  assert.deepEqual(badListOf(top.gmStore).map((e) => [e.signature, e.version, e.reason, typeof e.at]), [[broken.signature, SNIPPET_VERSION, 'frame-compile', 'number']]);
  assert.equal(top.gmStore['loader.frameBoot'], '', '壞紀錄清掉');
  assert.equal((frame.win.listeners.message || []).length, 1, '只有內建退路掛的那一個');
  await handshake(top, [frame]);
  assert.equal(booted(frame), true);
  assert.equal(nextTr(byId(frame, 'fp1')).textContent, '譯:Pledged towards charity today');
  noLeak(frame, broken.signature, 'const = ;');
  // 下一個框架：紀錄已清 → 內建退路（原因是沒有紀錄）；紀錄要是又出現（別的分頁還留著同一份）→ 隔離清單擋下
  const next = rawFrame(top, clk, 0, { parent: { env: top } });
  assert.deepEqual(frameModeOf(next), [['builtin', BUILTIN, 'none']]);
  top.gmStore['loader.frameBoot'] = broken.raw;
  const again = rawFrame(top, clk, 0, { parent: { env: top } });
  assert.deepEqual(frameModeOf(again), [['builtin', BUILTIN, 'quarantined']]);
  assert.deepEqual(frameFails(again), [], '不再試著編那一份');
  assert.equal(top.gmStore['loader.frameBoot'], '');
});

test('載入器瘦身 片段初始化到一半丟例外：它掛的事件與計時器全部解除、隔離、內建退路接手（重新掛、重新打招呼），boot 只生效一次', async () => {
  // 掛了一個事件、排了一個計時器之後才丟例外
  const half = frameBootRecord(SECRET, SNIPPET_VERSION, {
    code: "host.on(window, 'message', function () { host.diag('snippet-msg', {}); });\nhost.timer(function () { host.diag('snippet-timer', {}); }, 50);\nthrow new TypeError('init boom');",
  });
  // 整段流程都跑完（招呼打了、事件掛了）才丟例外
  const late = frameBootRecord(SECRET, '0.15.78', { code: `${SNIPPET};\nthrow new TypeError('late boom');` });
  for (const [label, rec, hellosBefore] of [['掛到一半', half, 1], ['整段跑完才丟', late, 2]]) {
    const clk = frameClock();
    const top = makeEnv({ gmStore: paired({ 'loader.frameBoot': rec.raw }), page: frameHost([[760, 125]]), now: clk.now });
    const frame = rawFrame(top, clk, 0);
    await settleAll([top, frame]);
    assert.deepEqual(frameModeOf(frame), [['snippet', rec.version, 'valid'], ['builtin', BUILTIN, 'init-error']], label);
    assert.deepEqual(frameFails(frame), [['snippet', 'init', 'TypeError']], label);
    assert.deepEqual(badListOf(top.gmStore).map((e) => [e.signature, e.version, e.reason]), [[rec.signature, rec.version, 'frame-init']], label);
    assert.equal(top.gmStore['loader.frameBoot'], '', label);
    // 片段掛的都解除了：只剩內建退路的（message、resize 各一個），沒有計時器
    assert.deepEqual([(frame.win.listeners.message || []).length, (frame.win.listeners.resize || []).length], [1, 1], label);
    assert.equal(frame.clock.timers.size, 0, `${label}：片段排的計時器被清掉`);
    assert.equal(top.msgs.filter((m) => m.data.imtLite === 'frame-hello').length, hellosBefore, `${label}：內建退路重新打招呼（最上層容忍重複的招呼）`);
    frame.clock.runTimers(1000);
    await handshake(top, [frame]);
    assert.deepEqual(frame.by('snippet-msg').concat(frame.by('snippet-timer')), [], `${label}：失效的片段不再有任何回呼被執行`);
    assert.equal(frame.by('loader-boot').length, 1, `${label}：只啟動一次`);
    assert.equal(nextTr(byId(frame, 'fp1')).textContent, '譯:Pledged towards charity today', label);
    noLeak(frame, rec.signature, 'boom');
    for (const f of [top, frame]) assert.deepEqual(f.by('web-error'), [], label);
  }
  // 片段對同一個 sid 呼叫兩次 host.boot：整個框架只生效一次
  const twice = frameBootRecord(SECRET, SNIPPET_VERSION, {
    code: mustEdit(SNIPPET, '    host.boot({ sid: m.sid, n: m.n, origin, caps: peerCaps.slice() });',
      '    host.boot({ sid: m.sid, n: m.n, origin, caps: peerCaps.slice() });\n    host.boot({ sid: m.sid, n: m.n, origin, caps: peerCaps.slice() });'),
  });
  const clk = frameClock();
  const top = makeEnv({ gmStore: paired({ 'loader.frameBoot': twice.raw }), page: frameHost([[760, 125]]), now: clk.now });
  const frame = rawFrame(top, clk, 0);
  await handshake(top, [frame]);
  assert.deepEqual(frameModeOf(frame), [['snippet', SNIPPET_VERSION, 'valid']]);
  assert.equal(frame.by('loader-boot').length, 1, 'boot 第二次呼叫沒有作用');
  assert.deepEqual(frame.by('web-init').map((d) => d.frame), [true]);
});

test('載入器瘦身 片段的事件回呼／計時器回呼丟例外：解除、隔離、內建退路接手並完成握手；boot 已經生效過就不再啟動第二次', async () => {
  // (a) 事件回呼：最上層來 ping 時丟例外（這時還沒啟動）→ 內建退路接手、自己打招呼、拿到 sid 啟動
  const onPing = frameBootRecord(SECRET, SNIPPET_VERSION, {
    code: mustEdit(SNIPPET, "    if (m.type === 'ping') { hello(); return; }", "    if (m.type === 'ping') { throw new RangeError('ping boom'); }"),
  });
  {
    const clk = frameClock();
    const top = makeEnv({ gmStore: paired({ 'loader.frameBoot': onPing.raw }), page: frameHost([[760, 125]]), now: clk.now });
    const frame = rawFrame(top, clk, 0);
    await settleAll([top, frame]);
    assert.deepEqual(frameModeOf(frame), [['snippet', SNIPPET_VERSION, 'valid']], '初始化沒問題');
    assert.deepEqual(badListOf(top.gmStore), []);
    await handshake(top, [frame]);
    assert.deepEqual(frameModeOf(frame), [['snippet', SNIPPET_VERSION, 'valid'], ['builtin', BUILTIN, 'callback-error']]);
    assert.deepEqual(frameFails(frame), [['snippet', 'callback', 'RangeError']]);
    assert.deepEqual(badListOf(top.gmStore).map((e) => [e.signature, e.reason]), [[onPing.signature, 'frame-callback']]);
    assert.equal(top.gmStore['loader.frameBoot'], '');
    assert.equal(frame.by('loader-boot').length, 1);
    assert.equal(nextTr(byId(frame, 'fp1')).textContent, '譯:Pledged towards charity today', '內建退路完成握手');
    // 握手用的事件只剩內建退路的那一份（另一個 message 是內層框架模式自己的）
    assert.deepEqual([frame.win.listeners.message.length, frame.win.listeners.resize.length], [2, 1]);
    noLeak(frame, onPing.signature, 'ping boom');
    for (const f of [top, frame]) assert.deepEqual(f.by('web-error'), []);
  }
  // (b) 計時器回呼：太小欠著、變大後排的計時器裡丟例外 → 內建退路接手（這時已經夠大，直接打招呼）
  const onTimer = frameBootRecord(SECRET, SNIPPET_VERSION, {
    code: mustEdit(SNIPPET, '      if (owed) hello();\n      tryLarge();\n    }, FRAME_RESIZE_MS);', "      throw new EvalError('timer boom');\n    }, FRAME_RESIZE_MS);"),
  });
  {
    const clk = frameClock();
    const top = makeEnv({ gmStore: paired({ 'loader.frameBoot': onTimer.raw }), page: frameHost([[0, 0]]), now: clk.now });
    const frame = rawFrame(top, clk, 0, { size: { w: 0, h: 0 } });
    await trigger(top);
    await answerAll(top);
    await settleAll([top, frame]);
    assert.equal(frameHellos(top), 0, '太小：沒打招呼');
    frameResize(top, frame, 300, 150, 0);
    assert.equal(frame.clock.timers.size, 1, '片段排了補打招呼的計時器');
    await serveFrames(top, [frame]);
    assert.deepEqual(frameModeOf(frame), [['snippet', SNIPPET_VERSION, 'valid'], ['builtin', BUILTIN, 'callback-error']]);
    assert.deepEqual(frameFails(frame), [['snippet', 'callback', 'EvalError']]);
    assert.deepEqual(badListOf(top.gmStore).map((e) => e.reason), ['frame-callback']);
    assert.equal(frame.by('loader-boot').length, 1);
    assert.equal(nextTr(byId(frame, 'fp1')).textContent, '譯:Pledged towards charity today');
    for (const f of [top, frame]) assert.deepEqual(f.by('web-error'), []);
  }
  // (c) boot 已經生效過之後回呼才丟例外：照樣解除、隔離，但不重新啟動、也不改跑內建退路；已經在翻的照常
  const afterBoot = frameBootRecord(SECRET, SNIPPET_VERSION, {
    code: mustEdit(SNIPPET, "    if (m.type === 'ping') { hello(); return; }", "    if (m.type === 'ping') { if (booted) throw new RangeError('after boot'); hello(); return; }"),
  });
  {
    const clk = frameClock();
    const top = makeEnv({ gmStore: paired({ 'loader.frameBoot': afterBoot.raw }), page: frameHost([[760, 125]]), now: clk.now });
    const frame = rawFrame(top, clk, 0);
    await handshake(top, [frame]);
    assert.deepEqual(frameModeOf(frame), [['snippet', SNIPPET_VERSION, 'valid']]);
    assert.equal(frame.by('loader-boot').length, 1);
    assert.ok(nextTr(byId(frame, 'fp1')), '前提：片段完成握手、框架翻好了');
    const listeners = () => [frame.win.listeners.message.length, frame.win.listeners.resize.length];
    assert.deepEqual(listeners(), [2, 1]);
    const h0 = frameHellos(top);
    frame.win.fire('message', { data: us.frameMsg('ping'), source: frame.win.top, origin: 'https://example.com' });
    await settleAll([top, frame]);
    assert.deepEqual(frameFails(frame), [['snippet', 'callback', 'RangeError']]);
    assert.deepEqual(badListOf(top.gmStore).map((e) => [e.signature, e.reason]), [[afterBoot.signature, 'frame-callback']]);
    assert.equal(top.gmStore['loader.frameBoot'], '');
    assert.deepEqual(frameModeOf(frame), [['snippet', SNIPPET_VERSION, 'valid']], '不改跑內建退路');
    assert.equal(frame.by('loader-boot').length, 1, '不重新啟動');
    assert.deepEqual(listeners(), [1, 0], '片段掛的解除了，只剩內層框架模式自己的 message');
    frame.win.fire('message', { data: us.frameMsg('ping'), source: frame.win.top, origin: 'https://example.com' });
    await settleAll([top, frame]);
    assert.equal(frameHellos(top), h0, '失效的片段不再回應');
    assert.equal(frameFails(frame).length, 1);
    await frameTicks(top, [frame]);
    assert.ok(nextTr(byId(frame, 'fp1')), '已經在翻的照常跟著工作階段');
    for (const f of [top, frame]) assert.deepEqual(f.by('web-error'), []);
  }
});

test('載入器瘦身 失敗之後：同一份片段不會被重新發佈（隔離清單擋下）；失敗的當下儲存裡已被別的分頁換成更新的紀錄 → 不清掉那份新的', async () => {
  // 新版（覆蓋版 0.15.25）的框架啟動流程有錯：最上層來 ping 時丟例外
  const breakPing = (c) => mustEdit(c, "    if (m.type === 'ping') { hello(); return; }", "    if (m.type === 'ping') { throw new RangeError('ping boom'); }");
  const ov = overrideWith('0.15.77', breakPing);
  const clk = frameClock();
  const gmStore = paired({ 'loader.override': ov.raw });
  const top = makeEnv({ gmStore, page: frameHost([[760, 125]]), now: clk.now });
  assert.deepEqual(top.by('loader-boot').map((b) => [b.mode, b.active]), [['override', '0.15.77']]);
  assert.deepEqual(top.by('loader-frame-publish').map((d) => d.version), ['0.15.77'], '最上層啟動成功後發佈');
  const published = storedFrameBoot(gmStore);
  assert.deepEqual([published.schema, published.version, published.origin, typeof published.savedAt], [1, '0.15.77', ORIGIN, 'number']);
  assert.equal(published.signature, crypto.createHmac('sha256', SECRET).update(`0.15.77\n${published.code}`, 'utf8').digest('hex'), '簽章＝HMAC(通行碼, 版本＋換行＋程式)');
  assert.ok(published.code.includes("throw new RangeError('ping boom')"), '發佈的是這一版自己的流程');
  noLeak(top, published.signature);
  // 安裝版（0.15.24 的外殼）在框架裡用了它 → 出錯 → 隔離、內建退路接手
  const frame = rawFrame(top, clk, 0);
  assert.deepEqual(frameModeOf(frame), [['snippet', '0.15.77', 'valid']]);
  await handshake(top, [frame]);
  assert.deepEqual(frameFails(frame), [['snippet', 'callback', 'RangeError']]);
  assert.equal(gmStore['loader.frameBoot'], '');
  assert.deepEqual(badListOf(gmStore).map((e) => [e.signature, e.version, e.reason]), [[published.signature, '0.15.77', 'frame-callback']]);
  assert.equal(nextTr(byId(frame, 'fp1')).textContent, '譯:Pledged towards charity today');
  // 之後同一版再啟動（別的分頁、重新整理）：不重新發佈
  const again = makeEnv({ gmStore, page: frameHost([[760, 125]]), now: clk.now });
  assert.deepEqual(again.by('loader-boot').map((b) => [b.mode, b.active]), [['override', '0.15.77']], '覆蓋版本身沒被隔離（壞的只是片段）');
  assert.deepEqual(again.by('loader-frame-publish'), []);
  assert.equal(gmStore['loader.frameBoot'], '');
  // 更新的一版（0.15.26，修好了）照常發佈、框架改用它
  gmStore['loader.override'] = overrideWith('0.15.78').raw;
  const fixed = makeEnv({ gmStore, page: frameHost([[760, 125]]), now: clk.now });
  assert.deepEqual(fixed.by('loader-frame-publish').map((d) => d.version), ['0.15.78']);
  const fixedFrame = rawFrame(fixed, clk, 0);
  assert.deepEqual(frameModeOf(fixedFrame), [['snippet', '0.15.78', 'valid']]);
  // 已經有同版或更新的紀錄：不覆寫（0.15.25 的分頁不會把 0.15.26 的蓋掉；同一版也不重寫）
  const kept = gmStore['loader.frameBoot'];
  gmStore['loader.bad'] = '';
  gmStore['loader.override'] = overrideWith('0.15.77').raw;
  const older = makeEnv({ gmStore, page: frameHost([[760, 125]]), now: clk.now });
  assert.deepEqual(older.by('loader-boot').map((b) => b.active), ['0.15.77']);
  assert.deepEqual(older.by('loader-frame-publish'), []);
  assert.equal(gmStore['loader.frameBoot'], kept);

  // 失敗的當下，儲存裡已被別的分頁換成更新的紀錄：照樣隔離失敗的那一份，但不清人家的
  const bad = frameBootRecord(SECRET, '0.15.77', { code: breakPing(SNIPPET) });
  const newer = frameBootRecord(SECRET, '0.15.78');
  const clk2 = frameClock();
  const top2 = makeEnv({ gmStore: paired({ 'loader.frameBoot': bad.raw }), page: frameHost([[760, 125]]), now: clk2.now });
  const frame2 = rawFrame(top2, clk2, 0);
  assert.deepEqual(frameModeOf(frame2), [['snippet', '0.15.77', 'valid']]);
  top2.gmStore['loader.frameBoot'] = newer.raw;
  await handshake(top2, [frame2]);
  assert.deepEqual(frameFails(frame2), [['snippet', 'callback', 'RangeError']]);
  assert.deepEqual(badListOf(top2.gmStore).map((e) => e.signature), [bad.signature]);
  assert.equal(top2.gmStore['loader.frameBoot'], newer.raw, '更新的紀錄還在');
  assert.equal(booted(frame2), true);
});

test('載入器瘦身 發佈條件：只有以覆蓋版執行的最上層才發佈（安裝版自己那一份不發佈、閒置不為此讀通行碼）；停用、伺服器已關閉、沒配對、框架裡都不發佈', async () => {
  const builtin = makeEnv({ gmStore: paired(), page: articlePage });
  assert.deepEqual(builtin.by('loader-frame-publish'), []);
  assert.equal(builtin.gmStore['loader.frameBoot'], undefined, '安裝版自己帶的流程永遠不會比外殼新：不發佈');
  assert.equal(builtin.reads.token || 0, 0, '閒置不讀通行碼');
  const ov = overrideWith('0.15.77');
  for (const [label, extra, publishes] of [
    ['一般', {}, true],
    ['伺服器回報自動更新已關閉', { 'loader.serverOff': true }, false],
    ['同一版的片段被隔離過（簽章不同也算：通行碼換過）', { 'loader.bad': JSON.stringify([{ signature: 'ab'.repeat(32), version: '0.15.77', reason: 'frame-init', at: 1 }]) }, false],
    ['隔離清單裡是別的東西（覆蓋版、別的版本的片段）', { 'loader.bad': JSON.stringify([{ signature: 'ab'.repeat(32), version: '0.15.77', reason: 'boot-threw', at: 1 }, { signature: 'cd'.repeat(32), version: '0.15.1', reason: 'frame-init', at: 1 }]) }, true],
    ['已有較舊的紀錄', { 'loader.frameBoot': frameBootRecord(SECRET, '0.15.1').raw }, true],
    ['已有壞掉的紀錄', { 'loader.frameBoot': '{oops' }, true],
    ['已有更新的紀錄', { 'loader.frameBoot': frameBootRecord(SECRET, '0.15.78').raw }, false],
  ]) {
    const gmStore = paired({ 'loader.override': ov.raw, ...extra });
    const before = gmStore['loader.frameBoot'];
    const env = makeEnv({ gmStore, page: articlePage });
    assert.deepEqual(env.by('loader-boot').map((b) => b.mode), ['override'], label);
    assert.deepEqual(env.by('loader-frame-publish').map((d) => d.version), publishes ? ['0.15.77'] : [], label);
    if (publishes) assert.equal(storedFrameBoot(gmStore).version, '0.15.77', label);
    else assert.equal(gmStore['loader.frameBoot'], before, label);
    assert.deepEqual(env.by('loader-error'), [], label);
  }
  // 舊外殼（沒有 shell／configure／片段）帶著新版跑：新版照常啟動、照常發佈（舊外殼不會去讀，無妨），記一行外殼較舊
  const calls = [];
  const oldShell = { isOverride: true, bootOk: (v) => calls.push(v), onRuntimeTeardown() {}, notifyPlayerOpen() {} };
  const gmStore = paired();
  const under = makeEnv({ gmStore, page: articlePage, host: oldShell });
  assert.deepEqual(calls, [BUILTIN], '照常啟動並回報 bootOk');
  assert.ok(ballHost(under), '懸浮球照掛');
  assert.deepEqual(under.by('loader-shell-old'), us.SHELL_NEEDED > 1 ? [{ shell: 1, needed: us.SHELL_NEEDED }] : [], '只有這一版非新外殼不可時才記外殼較舊');
  assert.equal(storedFrameBoot(gmStore).version, BUILTIN);
  assert.deepEqual(under.by('startup-error').concat(under.by('loader-error')), []);
  // 夠新的外殼：不記
  const fresh = makeEnv({ gmStore: paired(), page: articlePage, host: { ...oldShell, shell: us.SHELL_VERSION, configure() {} } });
  assert.deepEqual(fresh.by('loader-shell-old'), []);
  assert.deepEqual(builtin.by('loader-shell-old'), [], '安裝版自己跑：外殼一定夠新');
});

test('載入器瘦身 協定相容（整份腳本實際握手）：新版最上層 × 0.15.18 的框架、0.15.18 的最上層 × 新版框架（內建退路與片段）都握手成功並翻譯；新版彼此才知道對方的選配能力；新版送出的每則訊息 v 都是 1', async () => {
  assert.match(OLD_SOURCE, /^const VERSION = '0\.15\.18';$/m);
  const oldFrameOn = (top, clk, i) => rawFrame(top, clk, i, { source: OLD_SOURCE });
  // (a) 新版最上層 × 舊框架（舊外殼的握手、舊解析器收下帶 caps 的 sid）
  {
    const clk = frameClock();
    const top = makeEnv({ gmStore: paired(), page: frameHost([[760, 125], [300, 150]]), now: clk.now });
    const oldFrame = oldFrameOn(top, clk, 0);
    const newFrame = rawFrame(top, clk, 1, { href: 'https://new.example.net/embed' });
    await handshake(top, [oldFrame, newFrame]);
    assert.deepEqual(oldFrame.by('loader-frame'), [], '舊外殼沒有這個診斷');
    assert.deepEqual(oldFrame.by('loader-boot').map((b) => [b.mode, b.active]), [['builtin', '0.15.18']]);
    assert.equal(nextTr(byId(oldFrame, 'fp1')).textContent, '譯:Pledged towards charity today', '舊框架握手成功、自己翻');
    assert.equal(nextTr(byId(newFrame, 'fp1')).textContent, '譯:Pledged towards charity today');
    // 訊息：舊框架的招呼不帶 caps、新的帶；最上層回的 sid 都帶 caps、v 都是 1
    const up = top.msgs.filter((m) => m.dir === 'up');
    assert.ok(up.some((m) => m.data.caps === undefined) && up.some((m) => JSON.stringify(m.data.caps) === '["caps","toggle"]'));
    for (const m of top.msgs) assert.equal(m.data.v, 1);
    for (const m of top.msgs.filter((x) => x.dir === 'down')) assert.deepEqual(m.data.caps, ['caps', 'toggle'], '新版最上層送的每一則都帶 caps');
    // (c) 最上層只把「招呼裡宣告過」的框架當成會選配能力
    assert.deepEqual(top.by('web-frame').filter((d) => d.grant === true).map((d) => [d.n, d.caps]), [[1, false], [2, true]]);
    for (const f of [top, oldFrame, newFrame]) assert.deepEqual(f.by('web-error'), []);
  }
  // (b) 舊最上層 × 新版框架：內建退路與片段各一次（舊最上層的解析器收下帶 caps 的招呼；它回的 sid 不帶 caps 也能啟動）
  for (const mode of ['builtin', 'snippet']) {
    const clk = frameClock();
    const gmStore = paired(mode === 'snippet' ? { 'loader.frameBoot': frameBootRecord().raw } : {});
    const top = makeEnv({ gmStore, page: frameHost([[760, 125]]), now: clk.now, source: OLD_SOURCE });
    assert.deepEqual(top.by('loader-boot').map((b) => b.active), ['0.15.18']);
    const frame = rawFrame(top, clk, 0);
    await handshake(top, [frame]);
    assert.equal(frameModeOf(frame)[0][0], mode);
    assert.deepEqual(frameFails(frame), [], mode);
    assert.equal(booted(frame), true, `${mode}：只靠基線就完成握手`);
    assert.equal(nextTr(byId(frame, 'fp1')).textContent, '譯:Pledged towards charity today', mode);
    assert.equal(nextTr(byId(top, 'tp')).textContent, '譯:Top level paragraph text', mode);
    const down = top.msgs.filter((m) => m.dir === 'down');
    assert.ok(down.length >= 2 && down.every((m) => m.data.caps === undefined), `${mode}：舊最上層的訊息不帶 caps`);
    assert.ok(top.msgs.filter((m) => m.dir === 'up').every((m) => m.data.v === 1 && JSON.stringify(m.data.caps) === '["caps","toggle"]'), mode);
    assert.equal(top.by('web-frame').filter((d) => d.grant === true).length, 1, `${mode}：舊最上層收下帶 caps 的招呼、照常給序號`);
    for (const f of [top, frame]) assert.deepEqual(f.by('web-error'), [], mode);
  }
});

test('載入器瘦身 停用選單：「停用伺服器更新並清除」同時清掉框架啟動片段；之後的框架跑內建退路、新版也不再發佈', async () => {
  const ov = overrideWith('0.15.77');
  const gmStore = paired({ 'loader.override': ov.raw });
  const env = makeEnv({ gmStore, page: articlePage });
  assert.equal(storedFrameBoot(gmStore).version, '0.15.77', '前提：片段已發佈');
  const item = env.menu.find((m) => m.label === 'Disable server updates and clear downloaded code');
  item.fn();
  assert.deepEqual([gmStore['loader.disabled'], gmStore['loader.override'], gmStore['loader.frameBoot'], gmStore['loader.bad'], gmStore['loader.fail']], [true, '', '', '', '']);
  // 還開著的新版分頁之後就算重新啟動流程也不發佈（紀錄先放回去模擬：停用時照樣不用）
  gmStore['loader.frameBoot'] = frameBootRecord().raw;
  const clk = frameClock();
  const top = makeEnv({ gmStore, page: frameHost([[760, 125]]), now: clk.now });
  assert.deepEqual(top.by('loader-boot').map((b) => [b.mode, b.reason]), [['builtin', 'disabled']]);
  const frame = rawFrame(top, clk, 0);
  assert.deepEqual(frameModeOf(frame), [['builtin', BUILTIN, 'disabled']]);
  assert.equal(frame.reads.token || 0, 0);
});

test('載入器瘦身 伺服器把自動更新關掉（查新版收到 403 USERSCRIPT_UPDATE_DISABLED）：已存的片段清掉、記下 loader.serverOff，框架改跑內建退路、還在跑新版的分頁不再發佈；查新版回 200 後恢復發佈', async () => {
  const disabledReply = (rec) => reply(rec, 403, { error: { code: 'USERSCRIPT_UPDATE_DISABLED', message: 'x' } });
  const PV_URL = 'https://www.primevideo.com/detail/x';
  const pvFetch = async () => new Response('{}');
  let now = 80_000_000;
  const ov = overrideWith('0.15.77');
  const gmStore = paired({ 'loader.override': ov.raw });
  // 新版在最上層啟動、發佈片段；框架用它
  const clk = { now: () => now };
  const first = makeEnv({ gmStore, page: frameHost([[760, 125]]), now: clk.now });
  assert.equal(storedFrameBoot(gmStore).version, '0.15.77');
  assert.deepEqual(frameModeOf(rawFrame(first, clk, 0)), [['snippet', '0.15.77', 'valid']]);
  const publishedSig = storedFrameBoot(gmStore).signature;
  // Prime Video 頁載入完查新版 → 伺服器回「已關閉」
  const pv = makeEnv({ href: PV_URL, gmStore, pageFetch: pvFetch, now: clk.now });
  pv.clock.runTimers(0);
  assert.equal(pv.updates.length, 1);
  disabledReply(pv.updates[0]);
  assert.deepEqual(pv.by('loader-update'), [{ ok: false, reason: 'server-disabled', cleared: true }]);
  assert.deepEqual([gmStore['loader.override'], gmStore['loader.frameBoot'], gmStore['loader.serverOff']], ['', '', true], '覆蓋版與片段都清掉、記下伺服器已關閉');
  assert.equal(gmStore['loader.bad'], undefined, '不是隔離');
  noLeak(pv, publishedSig);
  // 新的框架：內建退路
  const second = makeEnv({ gmStore, page: frameHost([[760, 125]]), now: clk.now });
  assert.deepEqual(frameModeOf(rawFrame(second, clk, 0)), [['builtin', BUILTIN, 'none']]);
  // 別的分頁在這段時間又放了片段與覆蓋版（還開著的新版、晚到的寫入）：框架照樣不用、新版啟動也不再發佈
  const leftover = frameBootRecord(SECRET, '0.15.77').raw;
  gmStore['loader.frameBoot'] = leftover;
  const clkF = frameClock();
  const third = makeEnv({ gmStore, page: frameHost([[760, 125]]), now: clkF.now });
  const offFrame = rawFrame(third, clkF, 0);
  assert.deepEqual(frameModeOf(offFrame), [['builtin', BUILTIN, 'server-off']]);
  assert.equal(offFrame.reads.token || 0, 0);
  await handshake(third, [offFrame]);
  assert.equal(nextTr(byId(offFrame, 'fp1')).textContent, '譯:Pledged towards charity today', '內建退路照樣握手、翻譯');
  gmStore['loader.frameBoot'] = '';
  gmStore['loader.override'] = ov.raw;
  const stillNew = makeEnv({ gmStore, page: articlePage, now: clk.now });
  assert.deepEqual(stillNew.by('loader-boot').map((b) => [b.mode, b.active]), [['override', '0.15.77']]);
  assert.deepEqual(stillNew.by('loader-frame-publish'), [], '伺服器關閉期間不發佈');
  assert.equal(gmStore['loader.frameBoot'], '');
  // 再查一次還是關著：片段要是又出現（送出時就有的那一份）照樣清掉
  gmStore['loader.frameBoot'] = leftover;
  now += 11 * 60 * 1000;
  const pv2 = makeEnv({ href: PV_URL, gmStore, pageFetch: pvFetch, now: clk.now });
  pv2.clock.runTimers(0);
  disabledReply(pv2.updates[0]);
  assert.deepEqual([gmStore['loader.override'], gmStore['loader.frameBoot'], gmStore['loader.serverOff']], ['', '', true]);
  // 送出後別的分頁才換上去的片段不清（照「先重讀確認仍是送出時那一份」）；記號照記
  now += 11 * 60 * 1000;
  delete gmStore['loader.serverOff'];
  const pv3 = makeEnv({ href: PV_URL, gmStore, pageFetch: pvFetch, now: clk.now });
  pv3.clock.runTimers(0);
  gmStore['loader.frameBoot'] = leftover;
  disabledReply(pv3.updates[0]);
  assert.deepEqual([gmStore['loader.frameBoot'], gmStore['loader.serverOff']], [leftover, true]);
  gmStore['loader.frameBoot'] = '';

  // 伺服器重新開放：查新版回 200（就算這一版不比現有的新）→ 解除記號 → 新版啟動時恢復發佈、框架恢復用片段
  now += 11 * 60 * 1000;
  const pv4 = makeEnv({ href: PV_URL, gmStore, pageFetch: pvFetch, now: clk.now });
  pv4.clock.runTimers(0);
  reply(pv4.updates[0], 200, { version: ov.version, code: ov.code, signature: ov.signature });
  assert.deepEqual(pv4.by('loader-update'), [{ ok: true, version: '0.15.77' }]);
  assert.equal(gmStore['loader.serverOff'], false);
  const back = makeEnv({ gmStore, page: frameHost([[760, 125]]), now: clk.now });
  assert.deepEqual(back.by('loader-frame-publish').map((d) => d.version), ['0.15.77'], '恢復發佈');
  assert.deepEqual(frameModeOf(rawFrame(back, clk, 0)), [['snippet', '0.15.77', 'valid']]);
  // 200 但內容不合格（例如不比現有的新）也算「伺服器開著」
  gmStore['loader.serverOff'] = true;
  now += 11 * 60 * 1000;
  const pv5 = makeEnv({ href: PV_URL, gmStore, pageFetch: pvFetch, now: clk.now });
  pv5.clock.runTimers(0);
  reply(pv5.updates[0], 200, { version: ov.version, code: ov.code, signature: ov.signature });
  assert.deepEqual(pv5.by('loader-update'), [{ ok: false, reason: 'not-newer-than-stored' }]);
  assert.equal(gmStore['loader.serverOff'], false);
  // 其他錯誤（404、500、401）不動記號
  for (const status of [404, 500, 401]) {
    gmStore['loader.serverOff'] = true;
    now += 11 * 60 * 1000;
    const e = makeEnv({ href: PV_URL, gmStore, pageFetch: pvFetch, now: clk.now });
    e.clock.runTimers(0);
    reply(e.updates[0], status, { error: { code: 'X', message: 'x' } });
    assert.equal(gmStore['loader.serverOff'], true, String(status));
  }
});

test('載入器瘦身 host.configure：新版啟動時可調查新版的間隔與逾時一次，外殼夾在安全範圍內（間隔 1 分鐘～24 小時、逾時 3～30 秒）；沒調就是預設（10 分鐘、10 秒）', async () => {
  const PV_URL = 'https://www.primevideo.com/detail/x';
  const pvFetch = async () => new Response('{}');
  const tuned = (tuning) => overrideWith('0.15.77', (c) => mustEdit(c, 'const LOADER_TUNING = null;', `const LOADER_TUNING = ${tuning};`));
  // [新版要的值, 外殼採用的間隔, 逾時]
  const cases = [
    ['{ checkGapMs: 5, timeoutMs: 999999 }', 60 * 1000, 30 * 1000],
    ['{ checkGapMs: 7 * 24 * 60 * 60 * 1000, timeoutMs: 1 }', 24 * 60 * 60 * 1000, 3 * 1000],
    ['{ checkGapMs: 120000.4, timeoutMs: 5000 }', 120000, 5000],
    ['{ checkGapMs: 2 * 60 * 1000 }', 2 * 60 * 1000, 10 * 1000],
    ['{ timeoutMs: 20000 }', 10 * 60 * 1000, 20000],
    ["{ checkGapMs: 'soon', timeoutMs: NaN }", 10 * 60 * 1000, 10 * 1000],
  ];
  for (const [tuning, gap, timeout] of cases) {
    let now = 90_000_000;
    const gmStore = paired({ 'loader.override': tuned(tuning).raw });
    const env = makeEnv({ href: PV_URL, gmStore, pageFetch: pvFetch, now: () => now });
    assert.deepEqual(env.by('loader-boot').map((b) => b.mode), ['override'], tuning);
    assert.deepEqual(env.by('loader-configure'), [{ checkGapMs: gap, timeoutMs: timeout }], tuning);
    env.clock.runTimers(0);
    assert.equal(env.updates.length, 1, tuning);
    assert.equal(env.updates[0].opts.timeout, timeout, `${tuning}：逾時`);
    reply(env.updates[0], 404, { error: { code: 'NOT_FOUND', message: 'x' } });
    // 間隔：差 1 秒不查、到了就查（各分頁共用的上次檢查時間也照這個間隔）
    const again = () => { const e = makeEnv({ href: PV_URL, gmStore, pageFetch: pvFetch, now: () => now }); e.clock.runTimers(0); return e.updates.length; };
    now += gap - 1000;
    assert.equal(again(), 0, `${tuning}：還沒到間隔`);
    now += 1000;
    assert.equal(again(), 1, `${tuning}：到了間隔`);
  }
  // 沒調（LOADER_TUNING 是 null，現在的預設）：不呼叫 configure，10 分鐘、10 秒
  const plain = makeEnv({ href: PV_URL, gmStore: paired({ 'loader.override': overrideWith('0.15.77').raw }), pageFetch: pvFetch });
  assert.deepEqual(plain.by('loader-configure'), []);
  plain.clock.runTimers(0);
  assert.equal(plain.updates[0].opts.timeout, 10000);
  // 只收第一次；不是物件的不算
  const twice = overrideWith('0.15.77', (c) => mustEdit(c, "  if (LOADER_TUNING) callHost(host, 'configure', LOADER_TUNING);",
    "  callHost(host, 'configure', 'fast');\n  callHost(host, 'configure', { timeoutMs: 4000 });\n  callHost(host, 'configure', { timeoutMs: 25000 });"));
  const env2 = makeEnv({ href: PV_URL, gmStore: paired({ 'loader.override': twice.raw }), pageFetch: pvFetch });
  assert.deepEqual(env2.by('loader-configure'), [{ checkGapMs: 10 * 60 * 1000, timeoutMs: 4000 }]);
  env2.clock.runTimers(0);
  assert.equal(env2.updates[0].opts.timeout, 4000);
  // 安裝版自己跑（內建版）也拿得到同一個介面
  const builtinTuned = mustEdit(SOURCE, 'const LOADER_TUNING = null;', 'const LOADER_TUNING = { timeoutMs: 15000 };');
  const env3 = makeEnv({ href: PV_URL, gmStore: paired(), pageFetch: pvFetch, source: builtinTuned });
  assert.deepEqual(env3.by('loader-configure'), [{ checkGapMs: 10 * 60 * 1000, timeoutMs: 15000 }]);
});

// 設定頁（settings.html）裡的函式：抽出原始碼、配假物件執行
const SETTINGS_HTML = fs.readFileSync(path.join(__dirname, '..', 'settings.html'), 'utf8');
function settingsFn(name) {
  const found = [`\n  function ${name}(`, `\n  async function ${name}(`].filter((x) => SETTINGS_HTML.includes(x));
  assert.equal(found.length, 1, `settings.html 裡找不到唯一的 ${name}()`);
  const a = SETTINGS_HTML.indexOf(found[0]);
  assert.equal(SETTINGS_HTML.indexOf(found[0], a + 1), -1, `settings.html 裡 ${name}() 不只一個`);
  const b = SETTINGS_HTML.indexOf('\n  }\n', a + 1);
  return SETTINGS_HTML.slice(a + 1, b + 4);
}
// attrs＝<html> 上的屬性；needed＝伺服器回報的 shellNeeded（null＝還不知道）。回提示文字（沒顯示＝null）
function shellGateOn(attrs, needed) {
  const nodes = { 'wp-shell-gate': { hidden: true }, 'wp-shell-gate-text': { textContent: '' } };
  const ctx = {
    state: { shellNeeded: needed },
    document: { documentElement: { getAttribute: (k) => (Object.prototype.hasOwnProperty.call(attrs, k) ? attrs[k] : null) } },
    $: (id) => nodes[id], t: (k) => k, tk: (k) => k,
  };
  vm.runInNewContext(`${['validScriptVersion', 'shellOutdated', 'renderShellGate'].map(settingsFn).join('\n')}\nrenderShellGate();`, ctx);
  return nodes['wp-shell-gate'].hidden ? null : nodes['wp-shell-gate-text'].textContent;
}

test('載入器瘦身 設定頁提示：改版前（0.15.18）的實際腳本在設定頁只標 data-imt-userscript、沒有 data-imt-shell → 當外殼第 1 版，提示「請重新安裝腳本」；這一版標 data-imt-shell＝2 → 不提示；沒裝腳本不出這個提示', async () => {
  const SETTINGS_URL = `${ORIGIN}/settings`;
  const pageFetch = async () => new Response('{}', { status: 500 });   // 設定頁讀不到設定（不配對）：標記照寫
  const attrsOf = (env) => ({ ...env.dom.html.attrs });
  // 舊安裝版
  const oldEnv = makeEnv({ href: SETTINGS_URL, gmStore: paired(), pageFetch, source: OLD_SOURCE });
  await flush();
  const oldAttrs = attrsOf(oldEnv);
  assert.equal(oldAttrs['data-imt-userscript'], '0.15.18');
  assert.equal(oldAttrs['data-imt-shell'], undefined, '舊安裝版沒有這個屬性');
  assert.equal(shellGateOn(oldAttrs, 2), 'us.shellOld', '伺服器上那一版要第 2 版外殼：提示重新安裝');
  assert.equal(shellGateOn(oldAttrs, 1), null, '伺服器上那一版只要第 1 版（只升片段／內層的版本）：不提示');
  assert.equal(shellGateOn(oldAttrs, null), null, '還不知道伺服器要第幾版：不下結論');
  // 這一版
  const newEnv = makeEnv({ href: SETTINGS_URL, gmStore: paired(), pageFetch });
  await flush();
  const newAttrs = attrsOf(newEnv);
  assert.equal(newAttrs['data-imt-userscript'], BUILTIN);
  assert.equal(newAttrs['data-imt-shell'], String(us.SHELL_VERSION));
  assert.equal(newAttrs['data-imt-loader'], 'none');
  assert.equal(shellGateOn(newAttrs, us.SHELL_NEEDED), null, '重裝後提示消失');
  assert.equal(shellGateOn(newAttrs, us.SHELL_VERSION + 1), 'us.shellOld', '之後外殼再升版、伺服器上的新版需要它：再提示一次');
  // 屬性是腳本稍後才加的：兩個都還沒有（或根本沒裝）不出這個提示——沒裝另有未安裝的提示
  assert.equal(shellGateOn({}, 2), null);
  assert.equal(shellGateOn({ 'data-imt-loader': 'none' }, 2), null);
  // 外來字串：格式不對的當沒偵測到／當第 1 版
  assert.equal(shellGateOn({ 'data-imt-userscript': '<b>' }, 2), null);
  assert.equal(shellGateOn({ 'data-imt-userscript': '0.15.40', 'data-imt-shell': 'x' }, 2), 'us.shellOld');
  assert.equal(shellGateOn({ 'data-imt-userscript': '0.15.40', 'data-imt-shell': '2' }, 2), null);
  for (const junk of ['2', NaN, 0, -1, undefined, Infinity]) assert.equal(shellGateOn(oldAttrs, junk), null, String(junk));
  // 一般網站不標這些（只有設定頁）
  const site = makeEnv({ gmStore: paired(), page: articlePage });
  assert.equal(site.dom.html.attrs['data-imt-shell'], undefined);
  // 設定頁的寫法：提示在「網頁翻譯」區、跟著同一組屬性重畫、shellNeeded 取自 /userscript/latest
  const sec = SETTINGS_HTML.slice(SETTINGS_HTML.indexOf('id="sec-webpage"'), SETTINGS_HTML.indexOf('id="lbl-wp-scope"'));
  assert.ok(sec.includes('id="wp-shell-gate"') && sec.includes('id="wp-shell-gate-text"'), '提示放在網頁翻譯區');
  assert.match(settingsFn('renderUserscript'), /renderShellGate\(\);/);
  assert.match(settingsFn('loadShellNeeded'), /api\('GET', '\/userscript\/latest', undefined, LOAD_TIMEOUT_MS, \{ 'X-Token': cfg\.token \}\)/);
  assert.match(settingsFn('loadShellNeeded'), /cfg\.userscriptAutoUpdate === true/);
  assert.ok(SETTINGS_HTML.includes('"us.shellOld": "安裝的腳本外殼較舊，請按「重新安裝腳本」。"'));
});

// ---------------------------------------------------------------------------
// 0.15.29：沒有網址的同源內嵌框架（about:blank／srcdoc；plans/imt-lite-web-blank-frames.md）
// 油猴不會注入這種框架，裡面的字由最上層那一份腳本直接掃（框架文件當成另一個根）
// ---------------------------------------------------------------------------

// 在最上層文件建一個 <iframe>、配一份框架文件。回 { el, doc, win }；win.styleCalls＝用框架視窗量樣式的次數（wireFrame 之後才算）
function blankFrame(dom, h, { href = 'about:blank', rect = { width: 372, height: 602 }, attrs = {} } = {}) {
  const el = h('iframe', { rect, ...attrs });
  const fd = dom.makeFrameDoc();
  const win = { location: { href }, frameElement: el, styleCalls: 0 };
  fd.defaultView = win;
  el.contentDocument = fd;
  el.contentWindow = win;
  return { el, doc: fd, win };
}
const wireFrame = (env, fr) => { fr.win.getComputedStyle = (el, p) => { fr.win.styleCalls++; return env.ctx.getComputedStyle(el, p); }; return fr; };
// 客服面板的內容：兩段字＋一顆按鈕
function chatInto(fr, tag = '') {
  const d = fr.doc;
  return {
    hi: d.body.appendChild(d.h('p', { id: 'hi' }, `Hello and welcome to support${tag}`)),
    ask: d.body.appendChild(d.h('p', { id: 'ask' }, `Ask us anything about your order${tag}`)),
    btn: d.body.appendChild(d.h('button', { id: 'go' }, `Start a new chat${tag}`)),
  };
}
// 最上層：<main> 裡一個標題＋放框架的 <div id="wrap">。make(h, dom) 回 refs（frames＝要放進去的框架；outside＝放在 <main> 外面）
function framePage(make) {
  return (h, dom) => {
    dom.html.setAttribute('lang', 'en');
    const refs = make(h, dom);
    dom.refs = refs;
    const wrap = h('div', { id: 'wrap' }, ...(refs.frames || [refs.fr]).map((f) => f.el));
    dom.body.appendChild(h('main', {}, h('h1', { id: 'title' }, 'Product page title here'), ...(refs.outside ? [] : [wrap])));
    if (refs.outside) dom.body.appendChild(wrap);
  };
}
const chatPage = (opts) => framePage((h, dom) => { const fr = blankFrame(dom, h, opts); return { fr, ...chatInto(fr) }; });
const frameStyles = (fd) => (fd.documentElement ? [...fd.documentElement.descendants()].filter((e) => e.id === 'yakuru-web-style') : []);
const frameTrs = (fd) => fd.querySelectorAll('[data-imt-tr]');
const frameSnap = (fd) => fd.childNodes.map(deepSnap).join('');
const loadListeners = (el) => (el.listeners.load || []).length;
const blankDiag = (env) => env.by('web-blank-frame');
const CHAT_TEXTS = ['Hello and welcome to support', 'Ask us anything about your order', 'Start a new chat'];
// 捲到看得到（之後才出現的段落交給可視範圍觀察）→ 全部回完
async function scrollAndAnswer(env, fn = echo) {
  await settle(env);
  env.ioFire();
  await settle(env);
  await answerAll(env, fn);
}

test('0.15.29 沒有網址的同源框架（雙語）：框架文件裡的段落照樣送出、譯文元素用框架文件建並插在框架裡、樣式放進框架文件的 head、量樣式用框架視窗的；變動觀察掛在框架的 Document 上（設定同主文件）；還原後框架文件和觸發前完全相同、監聽與觀察都解除', async () => {
  const env = makeEnv({ gmStore: paired(), page: chatPage() });
  const r = R(env);
  wireFrame(env, r.fr);
  const fd = r.fr.doc;
  const before = [pageSnap(env), frameSnap(fd)];
  const resizeBase = (env.win.listeners.resize || []).length;
  await trigger(env);
  await answerAll(env);
  assert.deepEqual(sentTextsOf(env).slice().sort(), ['Product page title here', ...CHAT_TEXTS].sort());
  onlyTextSent(env, 'about:blank');
  assert.equal((env.win.listeners.resize || []).length, resizeBase + 1, '頁面上有這種框架才多聽一個 resize');
  // 譯文在框架文件裡：段落的譯文接在 <p> 後面、按鈕的在按鈕裡；節點是框架文件建的
  const tr = nextTr(r.hi);
  assert.deepEqual([tr.tagName, tr.className, tr.textContent, tr.parentNode === fd.body], ['DIV', 'yakuru-tr', '譯:Hello and welcome to support', true]);
  assert.equal(nextTr(r.ask).textContent, '譯:Ask us anything about your order');
  assert.equal(trOf(r.btn).textContent, '譯:Start a new chat');
  for (const el of frameTrs(fd)) assert.ok(fd.made.includes(el) && el.ownerDocument === fd, '譯文元素用框架文件的 createElement 建');
  assert.equal(frameTrs(fd).length, 3);
  assert.equal(nextTr(byId(env, 'title')).textContent, '譯:Product page title here', '主文件照常');
  assert.equal(nextTr(byId(env, 'wrap')), null, '框架外面沒有多出譯文');
  assert.equal(env.dom.document.querySelectorAll('[data-imt-tr]').length, 1, '主文件裡只有標題那一份');
  // 樣式：框架文件的 head 一份（框架文件建的、內容同主文件）
  const st = frameStyles(fd);
  assert.equal(st.length, 1);
  assert.deepEqual([st[0].parentNode === fd.head, st[0].ownerDocument === fd, fd.made.includes(st[0])], [true, true, true]);
  assert.equal(st[0].textContent, env.dom.document.getElementById('yakuru-web-style').textContent);
  assert.ok(r.fr.win.styleCalls > 0, '框架裡的元素用框架視窗的 getComputedStyle 量');
  // 變動觀察：掛在框架的 Document 節點本身、一次、設定同主文件
  const mo = webMo(env);
  const hits = mo.targets.filter((t) => t.target === fd);
  assert.equal(hits.length, 1);
  assert.deepEqual(hits[0].opts, mo.targets.find((t) => t.target === env.dom.body).opts);
  assert.ok(!mo.targets.some((t) => t.target === fd.body), '不是掛在 body');
  assert.equal(loadListeners(r.fr.el), 1, '聽框架的 load');
  assert.equal(env.by('web-scan')[0].bf, 1, '診斷只記數量');
  assert.deepEqual(blankDiag(env), [{ add: 1, n: 1 }]);
  await quiet(env, '框架裡插譯文');

  // 就地切到僅譯文再切回：框架裡的也跟著、不重送
  const n = env.syncs().length;
  await switchMode(env, 'translation');
  assert.deepEqual(textsUnder(r.hi), ['譯:Hello and welcome to support']);
  assert.equal(frameTrs(fd).length, 0);
  await switchMode(env, 'dual');
  assert.deepEqual(textsUnder(r.hi), ['Hello and welcome to support']);
  assert.equal(nextTr(r.hi).textContent, '譯:Hello and welcome to support');
  assert.equal(frameStyles(fd).length, 1, '樣式不重放');
  assert.equal(env.syncs().length, n, '切換不送請求');

  click(env);   // 還原
  await settle(env);
  assert.deepEqual([pageSnap(env), frameSnap(fd)], before, '還原後主文件與框架文件都和觸發前完全相同');
  assert.equal(frameStyles(fd).length, 0);
  assert.equal(loadListeners(r.fr.el), 0, 'load 監聽解除');
  assert.equal((env.win.listeners.resize || []).length, resizeBase, 'resize 監聽解除');
  assert.equal(env.mos.every((m) => m.targets.length === 0), true, '觀察器都停了');
  noLeak(env, 'Hello and welcome', 'Ask us anything', 'Start a new chat');
  assert.deepEqual(env.by('web-error'), []);
});

test('0.15.29 沒有網址的同源框架（僅譯文）：框架裡原地換字（不插元素、不放樣式）；網站把原文寫回 → 補回譯文；框架裡之後新增的段落照樣翻；還原後放回原文', async () => {
  const env = makeEnv({ gmStore: paired(), page: chatPage() });
  const r = R(env);
  const fd = r.fr.doc;
  const before = frameSnap(fd);
  await trigger(env, TRANSLATION());
  await answerAll(env, markEcho);
  assert.deepEqual([textsUnder(r.hi), textsUnder(r.ask), textsUnder(r.btn)], [['譯:Hello and welcome to support'], ['譯:Ask us anything about your order'], ['譯:Start a new chat']]);
  assert.equal(frameTrs(fd).length, 0);
  assert.equal(frameStyles(fd).length, 0, '僅譯文不放樣式');
  assert.equal(itemOf(env, (it) => it.text === 'Start a new chat').kind, 'button', '框架裡的按鈕照樣帶位置類別');
  await quiet(env, '框架裡換字');
  // 網站把原文寫回（重繪）：補回譯文、不送
  const n = env.syncs().length;
  r.hi.childNodes[0].nodeValue = 'Hello and welcome to support';
  await settle(env);
  assert.equal(r.hi.childNodes[0].nodeValue, '譯:Hello and welcome to support');
  assert.equal(env.syncs().length, n);
  // 新增訊息（觀察器在框架文件上）
  const msg = fd.body.appendChild(fd.h('p', {}, 'An agent just joined the chat'));
  await scrollAndAnswer(env, markEcho);
  assert.deepEqual(textsUnder(msg), ['譯:An agent just joined the chat']);
  msg.remove();
  await settle(env);
  click(env);
  await settle(env);
  assert.equal(frameSnap(fd), before, '還原後框架文件和觸發前完全相同');
  assert.deepEqual(env.by('web-error'), []);
});

test('0.15.29 不收的框架：有 http 網址的同源框架（留給握手那條路）、讀 contentDocument 丟例外的、blob: 網址的、太小的、藏著的——裡面的字都不送、內容不動、不掛觀察；主文件照常。document.open() 重寫過的空白框架（網址變成這一頁的、沒有 src）照收，有 src 的不收', async () => {
  const page = framePage((h, dom) => {
    const mk = (opts, text) => { const fr = blankFrame(dom, h, opts); fr.p = fr.doc.body.appendChild(fr.doc.h('p', {}, text)); return fr; };
    const http = mk({ href: 'https://example.com/widget' }, 'HTTP_FRAME_TEXT stays as is');
    const blob = mk({ href: 'blob:https://example.com/1234' }, 'BLOB_FRAME_TEXT stays as is');
    const tiny = mk({ rect: { width: 30, height: 600 } }, 'TINY_FRAME_TEXT stays as is');
    const hidden = mk({ attrs: { css: { display: 'none' } } }, 'HIDDEN_FRAME_TEXT stays as is');
    const cross = mk({}, 'CROSS_FRAME_TEXT stays as is');
    Object.defineProperty(cross.el, 'contentDocument', { get() { throw new Error('SecurityError'); } });
    const opened = mk({ href: 'https://example.com/article#top' }, 'Rewritten by document open');
    const selfRef = mk({ href: 'https://example.com/article', attrs: { src: '/article' } }, 'SELF_FRAME_TEXT stays as is');
    return { frames: [http, blob, tiny, hidden, cross, opened, selfRef], http, blob, tiny, hidden, cross, opened, selfRef };
  });
  const env = makeEnv({ gmStore: paired(), page });
  const r = R(env);
  await trigger(env);
  await answerAll(env);
  assert.deepEqual(sentTextsOf(env).slice().sort(), ['Product page title here', 'Rewritten by document open'].sort());
  onlyTextSent(env, 'HTTP_FRAME_TEXT', 'BLOB_FRAME_TEXT', 'TINY_FRAME_TEXT', 'HIDDEN_FRAME_TEXT', 'CROSS_FRAME_TEXT', 'SELF_FRAME_TEXT');
  const mo = webMo(env);
  for (const k of ['http', 'blob', 'tiny', 'hidden', 'cross', 'selfRef']) {
    assert.deepEqual(textsUnder(r[k].doc.body), [r[k].p.childNodes[0].nodeValue], k);
    assert.equal(frameTrs(r[k].doc).length + frameStyles(r[k].doc).length, 0, k);
    assert.ok(!mo.targets.some((t) => t.target === r[k].doc), `${k}：不掛觀察`);
  }
  // 候選（同源、about: 網址，只是現在太小／藏著）才聽 load；有網址的、讀不到的完全不碰
  assert.deepEqual(['http', 'blob', 'tiny', 'hidden', 'cross', 'opened', 'selfRef'].map((k) => loadListeners(r[k].el)), [0, 0, 1, 1, 0, 1, 0]);
  assert.equal(nextTr(r.opened.p).textContent, '譯:Rewritten by document open');
  assert.equal(env.by('web-scan')[0].bf, 1);
  click(env);
  await settle(env);
  assert.deepEqual(['tiny', 'hidden', 'opened'].map((k) => loadListeners(r[k].el)), [0, 0, 0], '還原後候選的監聽也解除');
  assert.deepEqual(env.by('web-error'), []);
});

test('0.15.29 同一頁最多收 8 份框架文件：第 9 份以後不掃（不多花額度）；診斷的 bf 記數量', async () => {
  const page = framePage((h, dom) => {
    const frames = [];
    for (let i = 1; i <= 10; i++) { const fr = blankFrame(dom, h); fr.p = fr.doc.body.appendChild(fr.doc.h('p', {}, `Panel number ${i} says hello`)); frames.push(fr); }
    return { frames };
  });
  const env = makeEnv({ gmStore: paired(), page });
  const r = R(env);
  await trigger(env);
  await answerAll(env);
  const want = r.frames.slice(0, 8).map((f, i) => `Panel number ${i + 1} says hello`);
  assert.match(SOURCE, /const WEB_BLANK_FRAME_MAX = 8;/);
  assert.deepEqual(sentTextsOf(env).slice().sort(), ['Product page title here', ...want].sort());
  assert.deepEqual(r.frames.map((f) => frameTrs(f.doc).length), [1, 1, 1, 1, 1, 1, 1, 1, 0, 0]);
  assert.equal(env.by('web-scan')[0].bf, 8);
  assert.equal(webMo(env).targets.filter((t) => r.frames.some((f) => f.doc === t.target)).length, 8);
  // 收進來的其中一個離開文件：讓出名額，下一輪變動處理時補收一個
  r.frames[0].el.remove();
  await scrollAndAnswer(env);
  assert.equal(frameTrs(r.frames[8].doc).length, 1, '第 9 個補進來');
  assert.equal(frameTrs(r.frames[9].doc).length, 0);
  assert.deepEqual(env.by('web-error'), []);
});

test('0.15.29 翻譯範圍「主要內容」而框架在 <main> 外面 → 不翻、不收；範圍「全部」才翻', async () => {
  const page = framePage((h, dom) => { const fr = blankFrame(dom, h); return { fr, outside: true, ...chatInto(fr) }; });
  const env = makeEnv({ gmStore: paired(), page });
  const r = R(env);
  await trigger(env);
  await answerAll(env);
  assert.deepEqual(sentTextsOf(env), ['Product page title here']);
  assert.equal(frameTrs(r.fr.doc).length, 0);
  assert.equal(env.by('web-scan')[0].bf, 0);
  assert.ok(!webMo(env).targets.some((t) => t.target === r.fr.doc));
  const all = makeEnv({ gmStore: paired(), page });
  await trigger(all, SETTINGS({ webpage: { scope: 'all' } }));
  await answerAll(all);
  assert.deepEqual(sentTextsOf(all).slice().sort(), ['Product page title here', ...CHAT_TEXTS].sort());
  assert.equal(all.by('web-scan')[0].bf, 1);
});

test('0.15.29 框架後來才出現（GAAHLERI 的客服面板：點了按鈕才插進 DOM、內容再晚一點才寫入）：插入時是空的也收進來掛觀察，內容寫入後被翻；框架裡之後新增的訊息也被翻', async () => {
  const env = makeEnv({ gmStore: paired(), page: framePage(() => ({ frames: [] })) });
  await trigger(env);
  await answerAll(env);
  const fr = blankFrame(env.dom, env.h);
  byId(env, 'wrap').appendChild(fr.el);
  await settle(env);
  assert.ok(webMo(env).targets.some((t) => t.target === fr.doc), '空的框架文件也掛觀察');
  assert.deepEqual(blankDiag(env), [{ add: 1, n: 1 }]);
  const c = chatInto(fr);
  await scrollAndAnswer(env);
  assert.equal(nextTr(c.hi).textContent, '譯:Hello and welcome to support');
  assert.equal(trOf(c.btn).textContent, '譯:Start a new chat');
  const msg = fr.doc.body.appendChild(fr.doc.h('p', {}, 'An agent just joined the chat'));
  await scrollAndAnswer(env);
  assert.equal(nextTr(msg).textContent, '譯:An agent just joined the chat');
  assert.equal(sentTextsOf(env).filter((t) => t === 'Hello and welcome to support').length, 1, '已翻的不重送');
  assert.deepEqual(env.by('web-error'), []);
});

test('0.15.29 框架 load（換了一份文件）：舊文件裡的段落全部作廢（譯文與樣式拿掉、在途的結果不寫）、新文件掛觀察、新內容被翻；之後變成有網址 → 不再當根', async () => {
  const env = makeEnv({ gmStore: paired(), page: chatPage() });
  const r = R(env);
  const old = r.fr.doc;
  await trigger(env);
  await answerAll(env);
  assert.equal(frameTrs(old).length, 3);
  // 舊文件裡有一段還在路上
  const late = old.body.appendChild(old.h('p', {}, 'Still waiting for an answer'));
  await settle(env);
  env.ioFire();
  await settle(env);
  assert.deepEqual(env.live().flatMap(itemsOf), ['Still waiting for an answer']);
  // 換文件（改 src／srcdoc、重新載入）：同一個 <iframe>、另一份 Document
  const nd = env.dom.makeFrameDoc();
  nd.defaultView = { location: { href: 'about:srcdoc' }, frameElement: r.fr.el };
  const np = nd.body.appendChild(nd.h('p', {}, 'Brand new document text'));
  r.fr.el.contentDocument = nd;
  r.fr.el.contentWindow = nd.defaultView;
  r.fr.el.fire('load');
  await settle(env);
  assert.equal(frameTrs(old).length + frameStyles(old).length, 0, '舊文件裡的譯文與樣式都拿掉');
  await answerAll(env);   // 舊段落的回應晚到
  assert.deepEqual(textsUnder(late), ['Still waiting for an answer']);
  assert.equal(frameTrs(old).length, 0, '在途的結果不寫進舊文件');
  await scrollAndAnswer(env);
  assert.equal(nextTr(np).textContent, '譯:Brand new document text');
  assert.equal(frameStyles(nd).length, 1);
  assert.ok(webMo(env).targets.some((t) => t.target === nd), '新文件掛觀察');
  assert.deepEqual(blankDiag(env).filter((d) => d.reset), [{ reset: 'doc', dropped: 4, n: 1 }]);
  // 新文件裡之後的新增照樣翻
  const more = nd.body.appendChild(nd.h('p', {}, 'One more line arrives'));
  await scrollAndAnswer(env);
  assert.equal(nextTr(more).textContent, '譯:One more line arrives');
  // 這一頁站內換頁（網址變了）之後，已經收進來的那份文件照樣算（document.open() 重寫過的框架網址停在當時那一頁）
  nd.defaultView.location.href = 'https://example.com/article';
  env.loc.href = 'https://example.com/article?page=2';
  const kept = nd.body.appendChild(nd.h('p', {}, 'Kept after the page address changed'));
  await scrollAndAnswer(env);
  assert.equal(nextTr(kept).textContent, '譯:Kept after the page address changed');
  // 框架換頁到有網址的文件（之後由握手那條路管）：不再當根、上一份文件裡的譯文拿掉、新文件的內容不送
  const ud = env.dom.makeFrameDoc();
  ud.defaultView = { location: { href: 'https://example.com/chat' }, frameElement: r.fr.el };
  ud.body.appendChild(ud.h('p', {}, 'URL_FRAME_TEXT after navigation'));
  r.fr.el.contentDocument = ud;
  r.fr.el.contentWindow = ud.defaultView;
  r.fr.el.fire('load');
  await settle(env);
  assert.equal(frameTrs(nd).length + frameStyles(nd).length, 0);
  ud.body.appendChild(ud.h('p', {}, 'URL_FRAME_TEXT second paragraph'));
  await scrollAndAnswer(env);
  onlyTextSent(env, 'URL_FRAME_TEXT');
  assert.equal(frameTrs(ud).length, 0);
  assert.ok(!webMo(env).targets.some((t) => t.target === ud), '有網址的文件不掛觀察');
  assert.equal(loadListeners(r.fr.el), 0, '不再聽它的 load');
  assert.deepEqual(env.by('web-error'), []);
});

test('0.15.29 框架元素被網站移除（僅譯文）：裡面的段落作廢、在途的結果不寫、換過字的節點不再佔用（網站再改它不會被寫回）；框架裡的節點對已丟棄的文件仍是 isConnected 也判得出來', async () => {
  const env = makeEnv({ gmStore: paired(), page: chatPage() });
  const r = R(env);
  const fd = r.fr.doc;
  await trigger(env, TRANSLATION());
  await answerAll(env, markEcho);
  const node = r.hi.childNodes[0];
  assert.equal(node.nodeValue, '譯:Hello and welcome to support');
  const late = fd.body.appendChild(fd.h('p', {}, 'Still waiting for an answer'));
  await settle(env);
  env.ioFire();
  await settle(env);
  assert.deepEqual(env.live().flatMap(itemsOf), ['Still waiting for an answer']);
  r.fr.el.remove();
  assert.equal(node.isConnected, true, '前提：節點對那份文件仍是 isConnected');
  await settle(env);
  await answerAll(env, markEcho);
  assert.deepEqual(textsUnder(late), ['Still waiting for an answer'], '在途的結果不寫');
  assert.equal(loadListeners(r.fr.el), 0);
  // 不再佔用：網站把原文寫回、或寫成別的字，都不會被改回譯文，也不送
  const n = env.syncs().length;
  node.nodeValue = 'Hello and welcome to support';
  await settle(env);
  assert.equal(node.nodeValue, 'Hello and welcome to support');
  r.ask.childNodes[0].nodeValue = 'DETACHED_TEXT changed later';
  await settle(env);
  env.ioFire();
  await settle(env);
  assert.equal(env.syncs().length, n, '已離開的框架不再送');
  assert.ok(env.by('web-mutation').some((d) => d.pruned >= 3), '段落從表裡拿掉');
  click(env);
  await settle(env);
  assert.deepEqual(env.by('web-error'), []);
});

test('0.15.29 框架文件被重寫（document.open／write／close：同一個 Document 物件）：舊段落作廢、新內容被翻、之後再加一段也被翻（觀察還在）、舊段落不再被寫入；直接換掉 body 也一樣，head 裡的樣式留著不重放；連續換兩次 body 之後還原，框架文件裡沒有樣式殘留也沒有重複', async () => {
  const env = makeEnv({ gmStore: paired(), page: chatPage() });
  const r = R(env);
  const fd = r.fr.doc;
  await trigger(env);
  await answerAll(env);
  const oldHi = r.hi;
  const oldTr = nextTr(oldHi);
  const late = fd.body.appendChild(fd.h('p', {}, 'Still waiting for an answer'));
  await settle(env);
  env.ioFire();
  await settle(env);
  assert.deepEqual(env.live().flatMap(itemsOf), ['Still waiting for an answer']);
  // document.open()＋write()＋close()
  const p1 = fd.h('p', {}, 'Rewritten panel greeting');
  fd.rewrite(p1);
  await settle(env);
  await answerAll(env);   // 舊段落的回應晚到
  assert.equal(nextTr(late), null, '舊段落不再被寫入');
  assert.deepEqual(textsUnder(late), ['Still waiting for an answer']);
  assert.equal(oldTr.parentNode, null, '舊段落的譯文拿掉');
  await scrollAndAnswer(env);
  assert.equal(nextTr(p1).textContent, '譯:Rewritten panel greeting');
  assert.equal(frameStyles(fd).length, 1, '舊的 head 連樣式一起沒了：新的 head 再放一份');
  assert.equal(webMo(env).targets.filter((t) => t.target === fd).length, 1, '觀察還是掛在同一個 Document 上、沒有重複掛');
  const p2 = fd.body.appendChild(fd.h('p', {}, 'A second line after the rewrite'));
  await scrollAndAnswer(env);
  assert.equal(nextTr(p2).textContent, '譯:A second line after the rewrite');
  assert.deepEqual(blankDiag(env).filter((d) => d.reset).map((d) => d.reset), ['body']);

  // 直接換掉 body（沒有 load、Document 也沒換）
  for (const [i, text] of [[1, 'Body swapped the first time'], [2, 'Body swapped the second time']]) {
    const nb = fd.h('body', {}, fd.h('p', { id: `swap${i}` }, text));
    fd.documentElement.replaceChild(nb, fd.body);
    await scrollAndAnswer(env);
    assert.equal(nextTr(fd.getElementById(`swap${i}`)).textContent, `譯:${text}`);
    assert.equal(frameStyles(fd).length, 1, 'head 裡的樣式還在：不重放');
    assert.equal(frameTrs(fd).length, 1, '舊 body 的譯文跟著舊 body 走了');
    const extra = fd.body.appendChild(fd.h('p', {}, `Extra line after swap ${i}`));
    await scrollAndAnswer(env);
    assert.equal(nextTr(extra).textContent, `譯:Extra line after swap ${i}`, '換過 body 之後的新增照樣翻');
  }
  assert.deepEqual(blankDiag(env).filter((d) => d.reset).map((d) => d.reset), ['body', 'body', 'body']);
  assert.equal(sentTextsOf(env).filter((t) => t === 'Rewritten panel greeting').length, 1);
  click(env);
  await settle(env);
  assert.equal(frameStyles(fd).length, 0, '還原後沒有樣式殘留');
  assert.equal(frameTrs(fd).length, 0);
  assert.deepEqual(env.by('web-error'), []);
});

test('0.15.29 編輯區不翻：designMode 的框架文件、body 是 contenteditable 的框架文件——裡面的字不送、內容不動、不收；翻譯途中才切成 designMode → 結果不寫入、之後也不再送；主文件開著 designMode 時整頁不翻', async () => {
  const page = framePage((h, dom) => {
    const mk = (text) => { const fr = blankFrame(dom, h); fr.p = fr.doc.body.appendChild(fr.doc.h('p', {}, text)); return fr; };
    const design = mk('DESIGN_MODE_DRAFT stays as is');
    design.doc.designMode = 'on';
    const edit = mk('EDITABLE_BODY_DRAFT stays as is');
    edit.doc.body.setAttribute('contenteditable', 'true');
    const later = mk('Editor turns on while waiting');
    return { frames: [design, edit, later], design, edit, later };
  });
  const env = makeEnv({ gmStore: paired(), page });
  const r = R(env);
  await trigger(env);
  assert.deepEqual(env.live().flatMap(itemsOf).sort(), ['Editor turns on while waiting', 'Product page title here']);
  r.later.doc.designMode = 'on';   // 編輯器在載入後才打開編輯模式
  await answerAll(env);
  onlyTextSent(env, 'DESIGN_MODE_DRAFT', 'EDITABLE_BODY_DRAFT');
  for (const k of ['design', 'edit', 'later']) {
    assert.deepEqual(textsUnder(r[k].doc.body), [r[k].p.childNodes[0].nodeValue], `${k}：內容沒被改`);
    assert.equal(frameTrs(r[k].doc).length + frameStyles(r[k].doc).length, 0, k);
  }
  assert.equal(nextTr(byId(env, 'title')).textContent, '譯:Product page title here');
  assert.ok(blankDiag(env).some((d) => d.locked === 1), '記一筆（只有數量）');
  assert.equal(env.by('web-scan')[0].bf, 1, '編輯區的兩份不收');
  // 使用者在編輯區打字：不送、不改
  const n = env.syncs().length;
  r.later.p.childNodes[0].nodeValue = 'USER_DRAFT typed in the editor';
  r.later.doc.body.appendChild(r.later.doc.h('p', {}, 'USER_DRAFT second paragraph'));
  await scrollAndAnswer(env);
  assert.equal(env.syncs().length, n);
  onlyTextSent(env, 'USER_DRAFT');
  // 掃到、還在等捲到看得到的段落，之後才打開 designMode（沒有任何變動通知）：送出前再查一次，草稿不送
  const q = makeEnv({ gmStore: paired(), page: chatPage() });
  const qr = R(q);
  await trigger(q);
  await answerAll(q);
  const draft = qr.fr.doc.body.appendChild(qr.fr.doc.h('p', {}, 'PRIVATE_DRAFT typed before the scroll'));
  await settle(q);
  qr.fr.doc.designMode = 'on';
  q.ioFire();
  await settle(q);
  await answerAll(q);
  onlyTextSent(q, 'PRIVATE_DRAFT');
  assert.equal(nextTr(draft), null);
  // 段落本身不是編輯區、但排隊之後裡面的子元素改成 contenteditable（不在觀察的屬性裡）：送出前重新取文字，編輯區裡的字不送
  const n2 = makeEnv({ gmStore: paired(), page: (h, dom) => {
    dom.html.setAttribute('lang', 'en');
    dom.body.appendChild(h('main', {}, h('h1', {}, 'Product page title here')));
  } });
  await trigger(n2);
  await answerAll(n2);
  const span = n2.h('span', {}, 'NESTED_DRAFT typed by the user');
  const np2 = n2.h('p', {}, 'Paragraph around a late editor: ', span, ' and the rest.');
  n2.dom.body.childNodes[0].appendChild(np2);
  await settle(n2);
  span.setAttribute('contenteditable', 'true');
  n2.ioFire();
  await settle(n2);
  await answerAll(n2);
  onlyTextSent(n2, 'NESTED_DRAFT');
  assert.deepEqual(textsUnder(span), ['NESTED_DRAFT typed by the user']);
  assert.equal(nextTr(np2).textContent, '譯:Paragraph around a late editor: and the rest.', '編輯區以外的字照翻');
  // 等回應的期間，網站把外層改成 contenteditable（局部編輯區；框架裡、主文件裡都一樣）：譯文不寫進編輯區
  const part = (h, dom) => {
    dom.html.setAttribute('lang', 'en');
    const fr = blankFrame(dom, h);
    const box = fr.doc.body.appendChild(fr.doc.h('div', { id: 'box' }, fr.doc.h('p', { id: 'fp' }, 'Frame paragraph inside a late editor')));
    dom.refs = { fr, box };
    dom.body.appendChild(h('main', {}, h('div', { id: 'mbox' }, h('p', { id: 'mp' }, 'Main paragraph inside a late editor')), h('p', { id: 'ok' }, 'Plain paragraph stays translatable'), fr.el));
  };
  const pe = makeEnv({ gmStore: paired(), page: part });
  await trigger(pe);
  assert.equal(pe.live().flatMap(itemsOf).length, 3, '前提：三段都送出了');
  R(pe).box.setAttribute('contenteditable', 'true');
  byId(pe, 'mbox').setAttribute('contenteditable', 'true');
  await answerAll(pe);
  assert.equal(frameTrs(R(pe).fr.doc).length, 0, '框架裡的編輯區沒有被插入譯文');
  assert.equal(nextTr(byId(pe, 'mp')), null, '主文件裡的編輯區也沒有');
  assert.equal(nextTr(byId(pe, 'ok')).textContent, '譯:Plain paragraph stays translatable');
  assert.deepEqual([textsUnder(R(pe).box), textsUnder(byId(pe, 'mbox'))], [['Frame paragraph inside a late editor'], ['Main paragraph inside a late editor']]);
  // 主文件 designMode：整頁不翻
  const whole = makeEnv({ gmStore: paired(), page: chatPage() });
  whole.dom.document.designMode = 'on';
  await trigger(whole);
  await answerAll(whole);
  assert.deepEqual(sentTextsOf(whole), []);
  for (const e of [env, q, n2, pe, whole]) assert.deepEqual(e.by('web-error'), []);
});

test('0.15.29 一開始就在、但藏著或太小的框架：之後只改樣式讓它顯示（沒有插入、沒有 load）→ 被翻；太小的在視窗換大小後夠大了 → 被翻', async () => {
  const page = framePage((h, dom) => {
    const hidden = blankFrame(dom, h, { attrs: { css: { display: 'none' } } });
    hidden.p = hidden.doc.body.appendChild(hidden.doc.h('p', {}, 'Panel shown after a click'));
    const tiny = blankFrame(dom, h, { rect: { width: 372, height: 10 } });
    tiny.p = tiny.doc.body.appendChild(tiny.doc.h('p', {}, 'Panel grows after a resize'));
    return { frames: [hidden, tiny], hidden, tiny };
  });
  const env = makeEnv({ gmStore: paired(), page });
  const r = R(env);
  const resizeBase = (env.win.listeners.resize || []).length;
  await trigger(env);
  await answerAll(env);
  assert.deepEqual(sentTextsOf(env), ['Product page title here']);
  assert.deepEqual([loadListeners(r.hidden.el), loadListeners(r.tiny.el)], [1, 1], '登記成候選');
  assert.equal((env.win.listeners.resize || []).length, resizeBase + 1, '有候選就聽 resize');
  assert.deepEqual(blankDiag(env), []);
  // 只改樣式（class／style 屬性變動＝「顯示出來」訊號）
  r.hidden.el.css.display = 'block';
  r.hidden.el.style.setProperty('display', 'block');
  await scrollAndAnswer(env);
  assert.equal(nextTr(r.hidden.p).textContent, '譯:Panel shown after a click');
  assert.equal(frameTrs(r.tiny.doc).length, 0, '太小的還是不收');
  // 視窗換大小
  Object.assign(r.tiny.el.rect, { height: 400 });
  env.win.fire('resize');
  await scrollAndAnswer(env);
  assert.equal(nextTr(r.tiny.p).textContent, '譯:Panel grows after a resize');
  assert.deepEqual(blankDiag(env), [{ add: 1, n: 1 }, { add: 1, n: 2 }]);
  // 又藏起來再顯示：裡面新增的內容在顯示後補翻
  r.hidden.el.css.display = 'none';
  r.hidden.el.style.setProperty('display', 'none');
  await settle(env);
  const added = r.hidden.doc.body.appendChild(r.hidden.doc.h('p', {}, 'Added while the panel was closed'));
  await scrollAndAnswer(env);
  assert.equal(nextTr(added), null, '藏著的時候不翻');
  r.hidden.el.css.display = 'block';
  r.hidden.el.style.setProperty('display', 'block');
  await scrollAndAnswer(env);
  assert.equal(nextTr(added).textContent, '譯:Added while the panel was closed');
  assert.deepEqual(env.by('web-error'), []);
});

test('0.15.29 候選名單滿了也找得到該翻的框架：先有 18 個長期藏著的空白框架把名單占滿（面板早就被擠出名單），面板顯示時（沒有插入、沒有 load）靠有上限的重看找回來；名單不會無限長', async () => {
  const page = framePage((h, dom) => {
    const panel = blankFrame(dom, h, { attrs: { css: { display: 'none' } } });
    panel.p = panel.doc.body.appendChild(panel.doc.h('p', {}, 'Support panel opened at last'));
    const ads = [];
    for (let i = 0; i < 18; i++) { const fr = blankFrame(dom, h, { attrs: { css: { display: 'none' } } }); fr.doc.body.appendChild(fr.doc.h('p', {}, `AD_FRAME_TEXT ${i}`)); ads.push(fr); }
    return { frames: [panel, ...ads], panel, ads };
  });
  const env = makeEnv({ gmStore: paired(), page });
  const r = R(env);
  await trigger(env);
  await answerAll(env);
  const listening = () => [r.panel, ...r.ads].filter((f) => loadListeners(f.el) > 0).length;
  assert.match(SOURCE, /const WEB_FRAME_CAND_MAX = WEB_BLANK_FRAME_MAX \* 2;/);
  assert.equal(listening(), 16, '候選名單有上限');
  assert.equal(loadListeners(r.panel.el), 0, '前提：面板已被擠出名單');
  r.panel.el.css.display = 'block';
  r.panel.el.style.setProperty('display', 'block');
  await scrollAndAnswer(env);
  assert.equal(nextTr(r.panel.p).textContent, '譯:Support panel opened at last');
  assert.ok(listening() <= 17, '名單仍有上限（面板轉正另計）');
  onlyTextSent(env, 'AD_FRAME_TEXT');
  click(env);
  await settle(env);
  assert.equal(listening(), 0, '還原後監聽全部解除');
  assert.deepEqual(env.by('web-error'), []);
});

test('0.15.29 來打過招呼、拿到序號的框架（它自己那份腳本在翻）不當成沒有網址的同源框架：先前收進來的放掉、譯文拿掉，同一個框架不會被兩邊各翻一次', async () => {
  const clk = frameClock();
  const top = makeTop(clk, [[300, 150]]);
  const el = top.dom.refs.frames[0];
  const frame = makeFrame(top, clk, 0, { href: 'https://example.com/embed' });
  // 最上層看這個框架：同源讀得到、網址是 about:blank（會在空白框架裡注入腳本的油猴管理器：框架自己那份腳本照握手那條路翻）
  const fd = top.dom.makeFrameDoc();
  el.contentWindow.location = { href: 'about:blank' };
  el.contentWindow.frameElement = el;
  fd.defaultView = el.contentWindow;
  fd.body.appendChild(fd.h('p', {}, 'Greeted frame paragraph text'));
  el.contentDocument = fd;
  await handshake(top, [frame]);
  await settleAll([top, frame]);
  await answerAll(top);
  await settleAll([top, frame]);
  assert.equal(top.by('web-frame').filter((d) => d.grant === true).length, 1, '前提：框架拿到序號');
  assert.equal(nextTr(byId(frame, 'fp1')).textContent, '譯:Pledged towards charity today', '框架自己那份腳本翻它自己');
  assert.equal(frameTrs(fd).length + frameStyles(fd).length, 0, '最上層沒有在同一個框架裡留下譯文');
  assert.equal(loadListeners(el), 0, '不當候選、不聽 load');
  // 之後框架裡再有變動：最上層不送
  const n = top.syncs().length;
  fd.body.appendChild(fd.h('p', {}, 'Greeted frame later paragraph'));
  await settleAll([top, frame]);
  top.ioFire();
  await settleAll([top, frame]);
  assert.equal(top.syncs().length, n);
  assert.equal(nextTr(top.dom.document.getElementById('tp')).textContent, '譯:Top level paragraph text', '主文件照常');
  for (const e of [top, frame]) assert.deepEqual(e.by('web-error'), []);
});

test('0.15.29 段落不跨框架邊界：框架夾在一段文字中間 → 外層那一段照舊是一整段（不含框架裡的字）、框架裡的段落各自成段；框架的 body 直接帶字 → body 自己是一段、譯文放在 body 裡', async () => {
  const page = (h, dom) => {
    dom.html.setAttribute('lang', 'en');
    const fr = blankFrame(dom, h);
    const inner = fr.doc.body.appendChild(fr.doc.h('p', {}, 'Inner frame paragraph text'));
    const bare = blankFrame(dom, h);
    bare.doc.body.appendChild(bare.doc.createTextNode('Bare text right in the body'));
    dom.refs = { fr, inner, bare };
    dom.body.appendChild(h('main', {}, h('p', { id: 'outer' }, 'Words before the frame ', fr.el, ' and words after it.'), h('div', { id: 'box' }, bare.el)));
  };
  const env = makeEnv({ gmStore: paired(), page });
  const r = R(env);
  await trigger(env);
  await answerAll(env);
  assert.deepEqual(sentTextsOf(env).slice().sort(), ['Words before the frame and words after it.', 'Inner frame paragraph text', 'Bare text right in the body'].sort());
  assert.equal(nextTr(byId(env, 'outer')).textContent, '譯:Words before the frame and words after it.');
  assert.equal(nextTr(r.inner).textContent, '譯:Inner frame paragraph text');
  const bt = trOf(r.bare.doc.body);
  assert.deepEqual([bt.tagName, bt.textContent], ['SPAN', '譯:Bare text right in the body'], 'body 自己是一段：譯文在 body 裡（不是接在 body 後面）');
  assert.equal(r.bare.doc.documentElement.childNodes.length, 2, '<html> 底下沒有多出東西');
  await quiet(env, '框架邊界');
  // 框架裡的字變了：只重翻框架裡那一段，外層那一段不動
  const n = sentTextsOf(env).length;
  r.inner.childNodes[0].nodeValue = 'Inner frame paragraph changed';
  await scrollAndAnswer(env);
  assert.deepEqual(sentTextsOf(env).slice(n), ['Inner frame paragraph changed']);
  assert.equal(nextTr(byId(env, 'outer')).textContent, '譯:Words before the frame and words after it.');
  click(env);
  await settle(env);
  assert.equal(frameTrs(r.fr.doc).length + frameTrs(r.bare.doc).length + env.dom.document.querySelectorAll('[data-imt-tr]').length, 0);
  assert.deepEqual(env.by('web-error'), []);
});

// ---------------------------------------------------------------------------
// 0.15.50 頁面標題（plans/imt-lite-web-page-title-context.md，A121＝a）：最上層頁送出當下的分頁標題（pageTitle）；
// 對照表記在送出時的標題下；標題變了（站內換頁沿用同一個元素、網站晚設標題）→ 仍留著的短純文字段落改用新標題重送（不閃回原文、有輪數上限）
// ---------------------------------------------------------------------------

const T_LONG = 'このマスコットは全部で九種類あり、どれが届くかはお楽しみです。';
function titlePage(h, dom) {
  dom.html.setAttribute('lang', 'ja');
  dom.body.appendChild(h('main', {},
    h('ol', { class: 'c-breadcrumb' }, h('li', { id: 'crumb' }, h('a', { href: '/home' }, 'ホーム'))),
    h('p', { id: 's1' }, 'ハチワレ／い'),
    h('p', { id: 's2' }, 'うさぎ／は'),
    h('p', { id: 'lp' }, T_LONG),
  ));
}
const titledPage = (title) => (h, dom) => { titlePage(h, dom); if (title !== undefined) dom.document.title = title; };
// 伺服器替身：譯文帶上送出的標題（看得出用哪個標題翻的）
const titleEcho = (rec) => ({ items: rec.body.items.map((it) => ({ id: it.id, text: `譯[${rec.body.pageTitle || ''}]:${it.text}` })) });
const setTitle = async (env, t) => { env.dom.document.title = t; await flush(); };
// 標題穩定下來（去抖動 1.5 秒）→ 檢查、重排 → 送出
const settleTitle = async (env) => { env.clock.runTimers(1500); await settle(env); };
const shown = (env, id, mode = 'dual') => (mode === 'dual' ? (nextTr(byId(env, id)) || { textContent: null }).textContent : byId(env, id).textContent);
const shortReqs = (env) => env.syncs().filter((r) => r.body.items.some((it) => it.text === 'ハチワレ／い'));

test('0.15.50 頁面標題：最上層頁送出的 body 多一個 pageTitle（同步與交件都是）；仍然不送網址；標題是空白 → 不帶這個鍵', async () => {
  const env = makeEnv({ gmStore: paired(), page: titledPage('Shop – Item') });
  await trigger(env);
  const req = env.syncs()[0];
  assert.deepEqual(Object.keys(req.body).sort(), ['items', 'pageTitle', 'targetLang']);
  assert.equal(req.body.pageTitle, 'Shop – Item');
  assert.deepEqual(Object.keys(env.ticketReqs[0].body).sort(), ['items', 'pageTitle', 'targetLang'], '交件 404 前那一筆也帶');
  assert.ok(!JSON.stringify(env.syncs().map((r) => r.body)).includes('example.com'), '不送網址');
  // 交件端點（號碼牌開著）
  const tk = makeEnv({ gmStore: paired(), page: titledPage(' (3)  Shop　–  Item ') , tickets: 'on' });
  await trigger(tk);
  const sub = tk.ticketReqs.find((r) => r.path === SUBMIT);
  const { urgent, drop, ...subBody } = sub.body;   // eslint-disable-line no-unused-vars
  assert.deepEqual(Object.keys(subBody).sort(), ['items', 'pageTitle', 'targetLang']);
  assert.equal(subBody.pageTitle, 'Shop – Item', '送出前正規化（去開頭未讀數、壓空白）');
  // 標題只有空白 → 不帶
  const blank = makeEnv({ gmStore: paired(), page: titledPage('  　 ') });
  await trigger(blank);
  assert.deepEqual(Object.keys(blank.syncs()[0].body).sort(), ['items', 'targetLang']);
});

test('0.15.50 頁面標題：送出的是送出當下的標題（網站的程式在讀完設定之後、送出之前才設好標題）；之後不會因此重送', async () => {
  const env = makeEnv({ gmStore: paired(), page: titledPage('ちいかわマーケット') });
  click(env);
  reply(settingsReqs(env)[0], 200, SETTINGS());
  await setTitle(env, 'ないぞういろいろマスコット｜ちいかわくじ');
  await settle(env);
  assert.equal(env.syncs()[0].body.pageTitle, 'ないぞういろいろマスコット｜ちいかわくじ');
  await answerAll(env, titleEcho);
  const n = env.syncs().length;
  await settleTitle(env);
  assert.equal(env.syncs().length, n, '已經用新標題翻的段落不重送');
  assert.deepEqual(env.by('web-title-resend'), []);
});

test('0.15.50 頁面標題：pushState 換頁並改標題 → 下一批帶新標題；換頁前送出、換頁後才回來的那批記在舊標題下（新頁同一個短字不套用、會送出）', async () => {
  const env = makeEnv({ gmStore: paired(), page: titledPage('Page A') });
  await trigger(env);
  const olds = env.live();
  assert.ok(olds.every((r) => r.body.pageTitle === 'Page A'));
  env.loc.href = 'https://example.com/next';
  env.loc.pathname = '/next';
  await setTitle(env, 'Page B');
  env.dom.document.querySelector('main').appendChild(env.h('p', { id: 'np' }, 'まったく新しいページの段落です'));
  await settle(env);
  assert.equal(env.by('web-nav').length, 1);
  const fresh = env.live();
  assert.ok(fresh.length >= 1 && fresh.every((r) => r.body.pageTitle === 'Page B'), '換頁後送的帶新標題');
  for (const r of olds) reply(r, 200, titleEcho(r));   // 晚到：只留在對照表（記在 Page A 底下）
  await settle(env);
  const n = env.syncs().length;
  env.dom.document.querySelector('main').appendChild(env.h('p', { id: 'dyn' }, 'ハチワレ／い'));
  await settle(env);
  env.ioFire((el) => el.id === 'dyn');
  await settle(env);
  const after = env.syncs().slice(n);
  assert.equal(after.length, 1, '新頁的同一個短字沒有套用舊頁的譯文、送出了');
  assert.deepEqual(after[0].body.items.map((it) => it.text), ['ハチワレ／い']);
  assert.equal(after[0].body.pageTitle, 'Page B');
});

test('0.15.50 頁面標題：對照表——同一個短純文字在換標題後重新出現 → 送出；長段落、帶 kind 的短字 → 照舊從對照表套用；同一頁還原後再點 → 立即重現、不發請求', async () => {
  const env = makeEnv({ gmStore: paired(), page: titledPage('Page A') });
  await trigger(env);
  await answerAll(env, titleEcho);
  assert.equal(shown(env, 's1'), '譯[Page A]:ハチワレ／い');
  const n0 = env.syncs().length;
  click(env);   // 還原
  await settle(env);
  assert.equal(nextTr(byId(env, 's1')), null);
  click(env);   // 再點：對照表立即重現
  await trigger(env, SETTINGS(), () => {});
  assert.equal(env.syncs().length, n0, '同一頁還原後再點不發請求');
  assert.equal(shown(env, 's1'), '譯[Page A]:ハチワレ／い');
  assert.equal(shown(env, 'lp'), `譯[Page A]:${T_LONG}`);
  // 換標題（不跑標題檢查的計時器）後新出現的三段
  await setTitle(env, 'Page B');
  const main = env.dom.document.querySelector('main');
  main.appendChild(env.h('p', { id: 'd1' }, 'ハチワレ／い'));
  main.appendChild(env.h('p', { id: 'd2' }, T_LONG));
  main.appendChild(env.h('ol', { class: 'c-breadcrumb' }, env.h('li', { id: 'd3' }, env.h('a', { href: '/x' }, 'ホーム'))));
  await settle(env);
  env.ioFire((el) => ['d1', 'd2', 'd3'].includes(el.id));
  await settle(env);
  const texts = env.syncs().slice(n0).flatMap((r) => r.body.items.map((it) => it.text));
  assert.deepEqual(texts, ['ハチワレ／い'], '只有短純文字送出');
  assert.equal(shown(env, 'd2'), `譯[Page A]:${T_LONG}`, '長段落照舊套用');
  const d3tr = [...byId(env, 'd3').descendants()].find((e) => e.nodeType === 1 && e.getAttribute('data-imt-tr') === '1');
  assert.equal(d3tr && d3tr.textContent, '譯[Page A]:ホーム', '帶 kind 的短字照舊套用');
});

test('0.15.50 頁面標題：框架裡的頁不送 pageTitle（最上層照送）', async () => {
  const clk = frameClock();
  const top = makeTop(clk, [[760, 125]]);
  top.dom.document.title = 'Top page title';
  const frame = makeFrame(top, clk, 0);
  frame.dom.document.title = 'Frame own title';
  await settleAll([top, frame]);
  await trigger(top);
  await answerAll(top);
  await settleAll([top, frame]);
  await serveFrames(top, [frame]);
  assert.ok(frame.syncs().length >= 1, '框架自己送了');
  for (const r of frame.syncs()) assert.deepEqual(Object.keys(r.body).sort(), ['items', 'targetLang'], '框架不帶標題');
  assert.ok(top.syncs().every((r) => r.body.pageTitle === 'Top page title'));
  assert.deepEqual(frame.by('web-title'), []);
});

test('0.15.50 頁面標題：Google、PLaMo 引擎 → body 沒有 pageTitle；改標題不觸發重送；對照表鍵不分標題', async () => {
  for (const model of ['google', 'plamo']) {
    const env = makeEnv({ gmStore: paired(), page: titledPage('Page A') });
    await trigger(env, SETTINGS({ models: { webpage: model } }));
    for (const r of env.syncs()) assert.deepEqual(Object.keys(r.body).sort(), ['items', 'targetLang'], model);
    await answerAll(env, titleEcho);
    const n = env.syncs().length;
    await setTitle(env, 'Page B');
    await settleTitle(env);
    assert.equal(env.syncs().length, n, `${model}：改標題不重送`);
    env.dom.document.querySelector('main').appendChild(env.h('p', { id: 'd1' }, 'ハチワレ／い'));
    await settle(env);
    env.ioFire((el) => el.id === 'd1');
    await settle(env);
    assert.equal(env.syncs().length, n, `${model}：同一個短字照舊從對照表套用`);
    assert.deepEqual(env.by('web-title'), []);
  }
});

for (const mode of ['dual', 'translation']) {
  test(`0.15.50 頁面標題（${mode}）：站內換頁沿用同一個元素、原文沒變 → 1.5 秒後短純文字段落帶新標題重送；重送期間顯示舊譯文（不閃回原文），新譯文回來換上；長段落、帶 kind 的不重送`, async () => {
    const env = makeEnv({ gmStore: paired(), page: titledPage('Page A') });
    await trigger(env, SETTINGS({ general: { displayMode: mode } }));
    await answerAll(env, titleEcho);
    assert.equal(shown(env, 's1', mode), '譯[Page A]:ハチワレ／い');
    const n = env.syncs().length;
    env.loc.href = 'https://example.com/clinic';
    env.loc.pathname = '/clinic';
    await setTitle(env, 'Page B');
    env.win.fire('popstate');
    await settle(env);
    assert.equal(env.by('web-nav').length, 1);
    assert.equal(env.syncs().length, n, '還沒穩定：不送');
    await settleTitle(env);
    const re = env.syncs().slice(n);
    assert.equal(re.length, 1);
    assert.equal(re[0].body.pageTitle, 'Page B');
    assert.deepEqual(re[0].body.items.map((it) => it.text).sort(), ['うさぎ／は', 'ハチワレ／い'].sort(), '只重送短純文字');
    assert.deepEqual(env.by('web-title-resend').map((d) => [d.round, d.paras]), [[1, 2]]);
    // 回應還沒回來：舊譯文留在畫面上
    assert.equal(shown(env, 's1', mode), '譯[Page A]:ハチワレ／い');
    assert.equal(shown(env, 's2', mode), '譯[Page A]:うさぎ／は');
    reply(re[0], 200, titleEcho(re[0]));
    await settle(env);
    assert.equal(shown(env, 's1', mode), '譯[Page B]:ハチワレ／い');
    assert.equal(shown(env, 's2', mode), '譯[Page B]:うさぎ／は');
    assert.equal(shown(env, 'lp', mode), `譯[Page A]:${T_LONG}`, '長段落不重送');
    assert.equal(env.live().length, 0);
    if (mode === 'dual') assert.equal(env.dom.document.querySelectorAll('[data-imt-tr]').length, 4, '沒有多出或留下譯文元素');
    // 重送失敗（模型回覆對不上，502 SCHEMA_MISMATCH → 這一批跳過）：保留目前的譯文（計畫：失敗方向一律是保留目前的譯文）
    await setTitle(env, 'Page C');
    await settleTitle(env);
    const bad = env.live();
    assert.equal(bad.length, 1);
    assert.equal(shown(env, 's1', mode), '譯[Page B]:ハチワレ／い', '重送期間仍是舊譯文');
    reply(bad[0], 502, { error: { code: 'SCHEMA_MISMATCH', message: 'x' } });
    await settle(env);
    assert.equal(shown(env, 's1', mode), '譯[Page B]:ハチワレ／い', '失敗後仍顯示原本那份譯文');
    assert.equal(shown(env, 's2', mode), '譯[Page B]:うさぎ／は');
    if (mode === 'dual') assert.equal(env.dom.document.querySelectorAll('[data-imt-tr]').length, 4, '譯文元素一個都沒少');
    assert.deepEqual(env.by('web-error'), []);
  });
}

// 重送失敗的各種情形：都要保留原本那份譯文（不打回原文），之後標題再變仍會再試
const titleFailEnv = async (mode = 'dual') => {
  const env = makeEnv({ gmStore: paired(), page: titledPage('Page A') });
  await trigger(env, SETTINGS({ general: { displayMode: mode } }));
  await answerAll(env, titleEcho);
  await setTitle(env, 'Page B');
  await settleTitle(env);
  const re = env.live();
  assert.equal(re.length, 1, '前提：觸發了重送');
  assert.equal(re[0].body.pageTitle, 'Page B');
  return { env, re: re[0] };
};
const keptA = (env, mode = 'dual') => {
  assert.equal(shown(env, 's1', mode), '譯[Page A]:ハチワレ／い', `${mode}：s1 保留原本的譯文`);
  assert.equal(shown(env, 's2', mode), '譯[Page A]:うさぎ／は', `${mode}：s2 保留原本的譯文`);
  assert.equal(shown(env, 'lp', mode), `譯[Page A]:${T_LONG}`);
};

for (const mode of ['dual', 'translation']) {
  test(`0.15.50 頁面標題重送失敗（${mode}）：502 SCHEMA_MISMATCH → 保留 Page A 的譯文；之後標題再變（Page C）會再試、成功就換上`, async () => {
    const { env, re } = await titleFailEnv(mode);
    reply(re, 502, { error: { code: 'SCHEMA_MISMATCH', message: 'x' } });
    await settle(env);
    keptA(env, mode);
    await setTitle(env, 'Page C');
    await settleTitle(env);
    const again = env.live();
    assert.equal(again.length, 1, '失敗後標題再變：再試');
    assert.equal(again[0].body.pageTitle, 'Page C');
    assert.deepEqual(again[0].body.items.map((it) => it.text).sort(), ['うさぎ／は', 'ハチワレ／い'].sort());
    reply(again[0], 200, titleEcho(again[0]));
    await settle(env);
    assert.equal(shown(env, 's1', mode), '譯[Page C]:ハチワレ／い');
  });
}

test('0.15.50 頁面標題重送失敗：504 逾時兩次（重試用完）→ 保留原本的譯文', async () => {
  const { env, re } = await titleFailEnv();
  reply(re, 504, { error: { code: 'TIMEOUT', message: 'x' } });
  await settle(env);
  keptA(env);
  env.clock.runTimers(3000);
  await settle(env);
  const r2 = env.live();
  assert.equal(r2.length, 1, '重試一次');
  keptA(env);
  reply(r2[0], 504, { error: { code: 'TIMEOUT', message: 'x' } });
  await settle(env);
  env.clock.runTimers(60000);
  await settle(env);
  assert.equal(env.live().length, 0);
  keptA(env);
});

test('0.15.50 頁面標題重送失敗：停止（401 通行碼不對、連不上伺服器）→ 保留原本的譯文', async () => {
  {
    const { env, re } = await titleFailEnv();
    reply(re, 401, { error: { code: 'UNAUTHORIZED', message: 'x' } });
    await settle(env);
    assert.deepEqual(env.by('web-stop').map((d) => d.reason), ['auth']);
    keptA(env);
  }
  {
    const { env, re } = await titleFailEnv();
    re.opts.onerror({});
    await settle(env);
    assert.deepEqual(env.by('web-stop').map((d) => d.reason), ['unreachable']);
    keptA(env);
  }
});

test('0.15.50 頁面標題重送：不佔每頁用量、不觸發「這頁翻了很多」的暫停與提示（快到上限的頁面改標題 → 短字全部照常重送換上）', async () => {
  const near = (h, dom) => {
    dom.html.setAttribute('lang', 'ja');
    const main = h('main', {});
    for (let i = 0; i < 80; i++) main.appendChild(h('p', { id: `k${i}` }, `ハチワレ／い${i}`));
    for (let i = 0; i < 25; i++) main.appendChild(h('p', {}, `Paragraph ${String(i).padStart(2, '0')} ${'word '.repeat(789)}`));
    dom.body.appendChild(main);
    dom.document.title = 'Page A';
  };
  const env = makeEnv({ gmStore: paired(), page: near });
  await trigger(env, SETTINGS({ webpage: { translateToBottom: true } }));
  await answerAll(env, titleEcho);
  const sentChars = env.syncs().reduce((n, r) => n + r.body.items.reduce((m, it) => m + it.text.length, 0), 0);
  const shortChars = env.syncs().flatMap((r) => r.body.items).filter((it) => it.text.startsWith('ハチワレ')).reduce((n, it) => n + it.text.length, 0);
  assert.ok(sentChars <= 100000 && sentChars + shortChars > 100000, `前提：第一次沒到上限、再送一次短字就會超過（${sentChars}＋${shortChars}）`);
  assert.deepEqual(env.by('web-budget'), [], '前提：沒有暫停');
  await setTitle(env, 'Page B');
  await settleTitle(env);
  await answerAll(env, titleEcho);
  assert.deepEqual(env.by('web-budget'), [], '重送不觸發暫停');
  assert.equal(bubbleText(env), '', '不跳用量提示');
  for (let i = 0; i < 80; i++) assert.equal(shown(env, `k${i}`), `譯[Page B]:ハチワレ／い${i}`, `k${i}`);
});

test('0.15.50 頁面標題：用量暫停中標題變了不重送（保留譯文）；使用者按「繼續」之後補排一次標題檢查、照新標題重送', async () => {
  const big = (h, dom) => {
    dom.html.setAttribute('lang', 'ja');
    const main = h('main', {}, h('p', { id: 's1' }, 'ハチワレ／い'), h('p', { id: 's2' }, 'うさぎ／は'));
    for (let i = 0; i < 30; i++) main.appendChild(h('p', {}, `Paragraph ${String(i).padStart(2, '0')} ${'word '.repeat(779)}`));
    dom.body.appendChild(main);
    dom.document.title = 'Page A';
  };
  const env = makeEnv({ gmStore: paired(), page: big });
  await trigger(env, SETTINGS({ webpage: { translateToBottom: true } }));
  await answerAll(env, titleEcho);
  assert.equal(env.by('web-budget')[0].paused, true, '前提：已暫停');
  assert.equal(shown(env, 's1'), '譯[Page A]:ハチワレ／い');
  const n = env.syncs().length;
  await setTitle(env, 'Page B');
  await settleTitle(env);
  assert.equal(env.syncs().length, n, '暫停中不重送');
  assert.equal(shown(env, 's1'), '譯[Page A]:ハチワレ／い', '暫停中保留譯文');
  click(env);   // 繼續
  await answerAll(env, titleEcho);
  await settleTitle(env);
  await answerAll(env, titleEcho);
  assert.equal(shown(env, 's1'), '譯[Page B]:ハチワレ／い', '繼續之後照新標題重送');
  assert.equal(shown(env, 's2'), '譯[Page B]:うさぎ／は');
});

test('0.15.50 頁面標題：標題短暫變一下又變回來（聊天網站閃「New message!」）→ 那段時間用暫時標題翻的短字，標題回復穩定後改用原標題重送', async () => {
  const env = makeEnv({ gmStore: paired(), page: titledPage('Page A') });
  await trigger(env);
  await answerAll(env, titleEcho);
  await setTitle(env, 'New message! Page A');
  env.dom.document.querySelector('main').appendChild(env.h('p', { id: 'nou' }, 'のう'));
  await settle(env);
  env.ioFire((el) => el.id === 'nou');
  await settle(env);
  const r = env.live();
  assert.equal(r.length, 1);
  assert.equal(r[0].body.pageTitle, 'New message! Page A', '前提：用暫時的標題送出');
  reply(r[0], 200, titleEcho(r[0]));
  await settle(env);
  assert.equal(shown(env, 'nou'), '譯[New message! Page A]:のう');
  await setTitle(env, 'Page A');   // 1.5 秒內變回來
  await settleTitle(env);
  env.clock.runTimers(5000);
  await settle(env);
  const fix = env.live();
  assert.equal(fix.length, 1, '標題回復後重送用暫時標題翻的那段');
  assert.deepEqual(fix[0].body.items.map((it) => it.text), ['のう']);
  assert.equal(fix[0].body.pageTitle, 'Page A');
  reply(fix[0], 200, titleEcho(fix[0]));
  await settle(env);
  assert.equal(shown(env, 'nou'), '譯[Page A]:のう');
  assert.equal(shown(env, 's1'), '譯[Page A]:ハチワレ／い', '一直是 Page A 翻的不重送');
});

test('0.15.50 頁面標題：標題晚設（不換頁）→ 1.5 秒後重送；標題在 1.5 秒內一直變 → 不觸發，停下 1.5 秒後才觸發一次；只差開頭未讀數 → 不重送', async () => {
  const env = makeEnv({ gmStore: paired(), page: titledPage('ちいかわマーケット　ちいかわくじ') });
  await trigger(env);
  await answerAll(env, titleEcho);
  const n = env.syncs().length;
  // 一直變（每 200 毫秒改一次）：去抖動計時器一直被重排
  for (let i = 0; i < 6; i++) {
    await setTitle(env, `カウントダウン ${i}`);
    env.clock.runTimers(200);
    await flush();
  }
  assert.equal(env.syncs().length, n, '還在變：不重送');
  assert.equal([...env.clock.timers.values()].filter((t) => t.ms === 1500).length, 1, '只留一個去抖動計時器');
  await settleTitle(env);
  const re = env.syncs().slice(n);
  assert.equal(re.length, 1, '停下之後只觸發一次');
  assert.equal(re[0].body.pageTitle, 'カウントダウン 5');
  await answerAll(env, titleEcho);
  assert.equal(shown(env, 's1'), '譯[カウントダウン 5]:ハチワレ／い');
  // 未讀數：(3) → (4) 不算變
  const n2 = env.syncs().length;
  await setTitle(env, '(3) カウントダウン 5');
  await settleTitle(env);
  await setTitle(env, '(4) カウントダウン 5');
  await settleTitle(env);
  assert.equal(env.syncs().length, n2, '只差開頭的未讀數不重送');
});

test('0.15.50 頁面標題：送出時沒有標題 → 標題後來出現 → 適用段落重送（沒有標題也算一種標題）', async () => {
  const env = makeEnv({ gmStore: paired(), page: titledPage(undefined) });
  await trigger(env);
  assert.ok(env.syncs().every((r) => !('pageTitle' in r.body)));
  await answerAll(env, titleEcho);
  const n = env.syncs().length;
  await setTitle(env, 'Late title');
  await settleTitle(env);
  const re = env.syncs().slice(n);
  assert.equal(re.length, 1);
  assert.equal(re[0].body.pageTitle, 'Late title');
  assert.deepEqual(re[0].body.items.map((it) => it.text).sort(), ['うさぎ／は', 'ハチワレ／い'].sort());
});

test('0.15.50 頁面標題：每頁最多重送 3 輪，第 4 次記 web-title-cap、保留目前的譯文；換頁後歸零可以再重送；診斷只有長度與輪數', async () => {
  const env = makeEnv({ gmStore: paired(), page: titledPage('Title 0') });
  await trigger(env);
  await answerAll(env, titleEcho);
  for (let i = 1; i <= 4; i++) {
    await setTitle(env, `Title ${i}`);
    await settleTitle(env);
    await answerAll(env, titleEcho);
  }
  assert.equal(shortReqs(env).length, 4, '第一次＋三輪重送');
  assert.deepEqual(env.by('web-title-resend').map((d) => d.round), [1, 2, 3]);
  assert.deepEqual(env.by('web-title-cap'), [{ rounds: 3 }]);
  assert.equal(shown(env, 's1'), '譯[Title 3]:ハチワレ／い', '到上限：保留最後一次的譯文');
  // 換頁（沿用元素）→ 歸零
  env.loc.href = 'https://example.com/other';
  env.loc.pathname = '/other';
  await setTitle(env, 'Title 5');
  env.win.fire('popstate');
  await settle(env);
  await settleTitle(env);
  await answerAll(env, titleEcho);
  assert.equal(shortReqs(env).length, 5, '換頁後可以再重送');
  assert.equal(shown(env, 's1'), '譯[Title 5]:ハチワレ／い');
  // 診斷：只有數字
  for (const d of [...env.by('web-title'), ...env.by('web-title-cap'), ...env.by('web-title-resend')]) {
    for (const v of Object.values(d)) assert.ok(typeof v === 'number' || typeof v === 'boolean', JSON.stringify(d));
  }
  assert.ok(env.by('web-title').length >= 1);
  assert.ok(env.by('web-title').every((d) => Object.keys(d).join() === 'len'));
  noLeak(env, 'Title 0', 'Title 3', 'Title 5', 'ハチワレ');
});

test('0.15.50 頁面標題：重送途中還原 → 畫面完全回到原文、晚到的結果不寫；重送途中又換頁 → 在途的結果作廢', async () => {
  const env = makeEnv({ gmStore: paired(), page: titledPage('Page A') });
  const before = pageSnap(env);
  await trigger(env);
  await answerAll(env, titleEcho);
  await setTitle(env, 'Page B');
  await settleTitle(env);
  const re = env.live();
  assert.equal(re.length, 1);
  click(env);   // 還原
  await settle(env);
  assert.equal(env.dom.document.querySelectorAll('[data-imt-tr]').length, 0);
  reply(re[0], 200, titleEcho(re[0]));
  await settle(env);
  assert.equal(env.dom.document.querySelectorAll('[data-imt-tr]').length, 0, '晚到的不寫');
  env.dom.document.title = 'Page A';   // 快照比對用：標題放回觸發前的
  assert.equal(pageSnap(env), before);
  // 換頁作廢
  const nav = makeEnv({ gmStore: paired(), page: titledPage('Page A') });
  await trigger(nav);
  await answerAll(nav, titleEcho);
  await setTitle(nav, 'Page B');
  await settleTitle(nav);
  const inflight = nav.live();
  assert.equal(inflight.length, 1);
  nav.loc.href = 'https://example.com/next';
  nav.loc.pathname = '/next';
  nav.win.fire('popstate');
  await settle(nav);
  assert.equal(inflight[0].aborted, true, '在途的重送被取消');
  reply(inflight[0], 200, titleEcho(inflight[0]));
  await settle(nav);
  assert.equal(shown(nav, 's1'), '譯[Page A]:ハチワレ／い', '作廢的結果不寫；在途的重送被取消時保留原本的譯文');
  await answerAll(nav, titleEcho);
  await settleTitle(nav);   // 換頁後排的標題檢查：留著的段落用的還是 Page A
  await answerAll(nav, titleEcho);
  assert.equal(shown(nav, 's1'), '譯[Page B]:ハチワレ／い', '換頁後照新頁重送');
  assert.deepEqual(nav.by('web-error'), []);
});

// ---- Claude Code 沒裝／沒登入時暫時改用 Google（plans/yakuru-claude-onboarding.md 步驟 3：引擎世代）----
const FB = (engine, model = 'haiku') => SETTINGS({ models: { webpage: model }, meta: { webpageModels: ALL_MODELS, webpageEngine: engine } });
const gEcho = (rec) => ({ items: rec.body.items.map((it) => ({ id: it.id, text: `G:${it.text}` })), fallback: 'google' });
const cEcho = (rec) => ({ items: rec.body.items.map((it) => ({ id: it.id, text: `C:${it.text}` })) });

test('0.15.61 引擎世代：伺服器暫時改用 Google（meta.webpageEngine＝google）→ 不送標題、氣泡提示一次；還原再點先重讀設定，引擎仍是 Google → 對照表立即重現不送翻；Claude 恢復（webpageEngine 變回 haiku）→ 清掉對照表、整頁重送拿 Claude 的譯文', async () => {
  const N = 4;
  const env = makeEnv({ gmStore: paired(), page: manyPage(N) });
  env.dom.document.title = 'Some page title';
  await trigger(env, FB('google'), 'key');
  assert.equal(env.live().every((r) => r.body.pageTitle === undefined), true, '照 Google：不送頁面標題');
  await answerAll(env, gEcho);
  assert.equal(sentTexts(env).length, N, '前提：全部翻完');
  assert.equal(bubbleText(env), us.MESSAGES.en.fallbackGoogle, '氣泡提示暫時用 Google');
  assert.deepEqual(env.by('web-fallback'), [{ engine: 'google' }], '每頁只提示一次');
  assert.deepEqual(env.by('web-engine'), [], '一開始就知道是 Google：不算換世代');

  // 還原再點：對照表是 Google 翻的 → 先重讀設定；伺服器仍說 Google → 立即重現、不送翻
  altA(env);
  await settle(env);
  const settingsBefore = settingsReqs(env).length;
  altA(env);
  assert.equal(settingsReqs(env).length, settingsBefore + 1, '先重讀設定');
  assert.ok(settingsReqs(env)[settingsReqs(env).length - 1].opts.url.includes('/api/settings?claude=fresh&'), '請伺服器先確認 Claude 狀態再回');
  assert.ok(!settingsReqs(env)[0].opts.url.includes('claude=fresh'), '第一次開始（對照表是空的）不帶');
  reply(settingsReqs(env)[settingsReqs(env).length - 1], 200, FB('google'));
  await settle(env);
  assert.equal(env.live().length, 0, '從對照表重現、沒有送翻');
  assert.equal(sentTexts(env).length, N);
  assert.ok(env.dom.document.querySelectorAll('[data-imt-tr]').some((e) => e.textContent.startsWith('G:')));

  // Claude 恢復：還原再點 → 重讀設定拿到 haiku → 清掉對照表、整頁重送
  altA(env);
  await settle(env);
  altA(env);
  reply(settingsReqs(env)[settingsReqs(env).length - 1], 200, FB('haiku'));
  await settle(env);
  assert.deepEqual(env.by('web-engine').map((d) => [d.from, d.to, d.why]), [['google', 'haiku', 'settings']]);
  assert.ok(env.live().length > 0, '整頁重送');
  assert.ok(env.live().some((r) => r.body.pageTitle === 'Some page title'), '回到 Claude：送頁面標題');
  await answerAll(env, cEcho);
  assert.equal(sentTexts(env).length, 2 * N, '每段都重送一次');
  const trs = env.dom.document.querySelectorAll('[data-imt-tr]');
  assert.ok(trs.length > 0 && trs.every((e) => e.textContent.startsWith('C:')), '畫面上都是 Claude 的譯文');

  // 之後還原再點：對照表是設定的模型翻的 → 照以前立即重現、不重讀設定也不送翻
  altA(env);
  await settle(env);
  const reqs = env.requests.length;
  altA(env);
  await settle(env);
  assert.equal(env.requests.length, reqs, '不發任何請求');
});

test('0.15.61 引擎世代：設定讀到的是 Claude、批次回應卻帶 fallback:google（伺服器剛發現沒登入、同一個請求改走 Google）→ 換世代清對照表、譯文照常套用並記住；還原再點先重讀設定', async () => {
  const N = 3;
  const env = makeEnv({ gmStore: paired(), page: manyPage(N) });
  await trigger(env, FB('haiku'), 'key');
  await answerAll(env, gEcho);
  assert.deepEqual(env.by('web-engine').map((d) => [d.from, d.to, d.why]), [['haiku', 'google', 'batch']]);
  assert.equal(bubbleText(env), us.MESSAGES.en.fallbackGoogle);
  const trs = env.dom.document.querySelectorAll('[data-imt-tr]');
  assert.ok(trs.length > 0 && trs.every((e) => e.textContent.startsWith('G:')), 'Google 的譯文照常顯示');
  altA(env);
  await settle(env);
  const before = settingsReqs(env).length;
  altA(env);
  assert.equal(settingsReqs(env).length, before + 1, '對照表是 Google 翻的：先重讀設定');
  assert.ok(settingsReqs(env)[settingsReqs(env).length - 1].opts.url.includes('/api/settings?claude=fresh&'));
  reply(settingsReqs(env)[settingsReqs(env).length - 1], 200, FB('google'));
  await settle(env);
  assert.equal(env.live().length, 0, '仍是 Google：從對照表重現（批次的譯文有記住）');
});

test('0.15.61 新錯誤碼：網頁翻譯收到 CLAUDE_NOT_LOGGED_IN／CLAUDE_NOT_FOUND → 停下並提示原因（不再靜默）', async () => {
  for (const [code, key] of [['CLAUDE_NOT_LOGGED_IN', 'claudeNotLoggedIn'], ['CLAUDE_NOT_FOUND', 'claudeMissing']]) {
    const env = makeEnv({ gmStore: paired(), page: manyPage(3) });
    await trigger(env, FB('haiku'), 'key');
    const [r] = env.live();
    reply(r, 503, { error: { code, message: 'x' } });
    await settle(env);
    assert.equal(env.by('web-stop').length, 1, code);
    assert.equal(bubbleText(env), us.MESSAGES.en[key], code);
  }
});
