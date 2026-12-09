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
  }
  class Text extends Node {
    constructor(v) { super(3); this._v = String(v); }
    get nodeValue() { return this._v; }
    set nodeValue(v) { this._v = String(v); notify({ type: 'characterData', target: this, addedNodes: [], removedNodes: [] }); }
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
    setProperty(k, v, p) { this.props[k] = String(v); this.prio[k] = p || ''; }
    getPropertyValue(k) { return this.props[k] || ''; }
    removeProperty(k) { delete this.props[k]; delete this.prio[k]; }
  }
  class El extends Node {
    constructor(tag) {
      super(1);
      this.tagName = String(tag).toUpperCase();
      this.attrs = {};
      this.classList = new ClassList();
      this.style = new Style();
      this.listeners = {};
      this.css = {};          // 假的計算後樣式（display／visibility／fontSize）
      this.rect = { top: 0, bottom: 20, left: 0, right: 100, width: 100, height: 20 };
      this.shadowRoot = null;
      this.host = null;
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
    removeAttribute(k) { if (k === 'class') this.classList.set.clear(); else delete this.attrs[k]; }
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
  return { El, Text, html, head, body, document, setHook: (fn) => { hook = fn; } };
}

// h('p', { lang: 'en' }, 'text', h('span', …))：字串變文字節點
function builder(dom) {
  return function h(tag, attrs, ...kids) {
    const el = new dom.El(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (k === 'css') Object.assign(el.css, v);
      else if (k === 'pseudo') el.pseudo = v;   // 假的偽元素計算後樣式：{ '::before': 'content 的值' }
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

function makeEnv({
  href = 'https://example.com/article', gmStore = {}, page, readyState = 'complete', iframe = false, host,
  evalBlocked = false, now, pageFetch, tickets = 'off', autoSettings, source = SOURCE,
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
  const win = { fetch: pageFetch, listeners: {}, innerHeight: 800, innerWidth: 1200, opened: [] };
  win.top = iframe ? {} : win;
  win.self = win;
  win.addEventListener = (type, fn) => { (win.listeners[type] = win.listeners[type] || []).push(fn); };
  win.removeEventListener = (type, fn) => { win.listeners[type] = (win.listeners[type] || []).filter((f) => f !== fn); };
  win.open = (...a) => { win.opened.push(a); return null; };
  win.fire = (type, ev = {}) => { for (const fn of [...(win.listeners[type] || [])]) fn({ type, target: win, ...ev }); };
  const isInside = (n, root) => { while (n) { if (n === root) return true; n = n.parentNode; } return false; };
  class MO {
    constructor(cb) { this.cb = cb; this.targets = []; mos.push(this); }
    observe(target, opts) { this.targets.push({ target: target === dom.document ? dom.html : target, opts }); }
    disconnect() { this.targets = []; }
  }
  dom.setHook((rec) => {
    for (const o of mos) {
      for (const { target, opts } of o.targets) {
        const inScope = rec.target === target || (opts.subtree && isInside(rec.target, target));
        if (!inScope) continue;
        if (rec.type === 'childList' && !opts.childList) continue;
        if (rec.type === 'characterData' && !opts.characterData) continue;
        queueMicrotask(() => { if (o.targets.length) o.cb([rec]); });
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
    getComputedStyle: (el, pseudo) => (pseudo ? { content: (el.pseudo && el.pseudo[pseudo]) || (pseudo === '::marker' ? 'normal' : 'none') } : ((b) => ({
      // css.displayWhenNext＝[class, display]：下一個兄弟元素有這個 class 時才套用的 display（模擬 h2:has(+ .edit-link)）
      display: (el.css.displayWhenNext && el.nextSibling && el.nextSibling.nodeType === 1 && el.nextSibling.classList.contains(el.css.displayWhenNext[0])
        ? el.css.displayWhenNext[1] : el.css.display) || (el.tagName === 'SUMMARY' ? 'list-item' : 'block'),
      visibility: el.css.visibility || 'visible',
      listStyleType: el.css.listStyleType || (el.tagName === 'SUMMARY' ? 'disclosure-closed' : ''), listStyleImage: el.css.listStyleImage || 'none',
      width: boxPx(el, sizeKey(el, 'width'), 'auto', b), height: boxPx(el, sizeKey(el, 'height'), 'auto', b),
      fontSize: fontSizeOf(el), lineHeight: el.css.lineHeight || '24px',
      // 文字樣式（外掛式譯文要沿用原文的）：沒設回空字串
      // 字色和真瀏覽器一樣會繼承（往上找第一個有設的，都沒有＝黑色）；其餘文字樣式沒設回空字串
      color: inheritedColor(el), fontWeight: el.css.fontWeight || '', textAlign: el.css.textAlign || '',
      letterSpacing: el.css.letterSpacing || '', fontFamily: el.css.fontFamily || '',
      backgroundColor: el.css.backgroundColor || 'rgba(0, 0, 0, 0)', backgroundImage: el.css.backgroundImage || 'none',
      maskImage: el.css.maskImage || 'none', webkitMaskImage: el.css.webkitMaskImage || 'none',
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
  };
  if (now) ctx.Date = class extends Date { static now() { return now(); } };
  // 號碼牌假伺服器（tickets: 'on'）：交件一律 202 發號碼牌；取件有結果（或 waitMs 0）才回，否則掛著等 ts.finish()
  const ts = { jobs: new Map(), held: [], dropped: [], seq: 0, maxPending: 0 };
  const pendingCount = () => [...ts.jobs.values()].filter((j) => j.state === 'pending').length;
  const answerPoll = (rec) => reply(rec, 200, { results: rec.body.tickets.map((ticket) => {
    const j = ts.jobs.get(ticket);
    if (!j || j.state === 'dropped') return { ticket, status: 'unknown' };
    if (j.state === 'done') return { ticket, status: 'done', items: echo({ body: j.body }).items, cached: false };
    return { ticket, status: 'pending' };
  }) });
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
    const ready = rec.body.tickets.some((t) => { const j = ts.jobs.get(t); return !j || j.state !== 'pending'; });
    if (rec.body.waitMs === 0 || ready) answerPoll(rec);
    else ts.held.push(rec);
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
  vm.createContext(ctx, evalBlocked ? { codeGeneration: { strings: false } } : undefined);
  const run = vm.runInContext(`(function (${GM_PARAMS.join(', ')}) {\n${source}\n})`, ctx, { filename: 'translate.user.js' });
  run(gm.GM_xmlhttpRequest, gm.GM_getValue, gm.GM_setValue, gm.GM_registerMenuCommand, undefined, win, host);
  const diags = () => logs.filter((a) => a[0] === '[imt-lite:diag]').map((a) => ({ event: a[2], data: JSON.parse(a[3]) }));
  const by = (e) => diags().filter((d) => d.event === e).map((d) => d.data);
  const fireLoad = () => win.fire('load');
  const syncs = () => requests.filter((r) => r.path === SYNC);
  const live = () => syncs().filter((r) => !r.aborted && !r.replied);
  return {
    ctx, win, dom, h, clock, logs, by, requests, updates, ticketReqs, menu, mos, ios, ioFire, gmStore, reads, fireLoad, syncs, live, loc, ts,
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
  },
  meta: {},
});

const paired = (extra = {}) => ({ serverOrigin: ORIGIN, token: SECRET, uiLang: 'en', ...extra });
const cacheOf = (patch) => JSON.stringify(us.settingsCacheFrom(SETTINGS(patch).settings));

const ballHost = (env) => env.dom.document.getElementById('imt-lite-ball');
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
  noLeak(env, 'First paragraph', 'example.com/article');
});

function overrideRecord(secret, version) {
  let code = SOURCE.replace(`// @version      ${BUILTIN}`, `// @version      ${version}`);
  code = code.replace(`const VERSION = '${BUILTIN}';`, `const VERSION = '${version}';`);
  assert.notEqual(code, SOURCE);
  const signature = crypto.createHmac('sha256', secret).update(code, 'utf8').digest('hex');
  return JSON.stringify({ schema: 1, version, code, signature, origin: ORIGIN, savedAt: 1 });
}

test('閒置（儲存區有覆蓋版）：通行碼只在啟動時讀 1 次（核對簽章），之後閒置不再讀、0 筆請求；CSP 擋動態執行時跑內建版也照常掛球', async () => {
  const env = makeEnv({ gmStore: paired({ 'loader.override': overrideRecord(SECRET, '0.14.10') }), page: articlePage });
  assert.deepEqual(env.by('loader-boot').map((b) => [b.mode, b.active]), [['override', '0.14.10']]);
  assert.equal(env.reads.token, 1, '啟動時讀 1 次');
  env.fireLoad();
  await settle(env);
  env.clock.runTimers();
  await settle(env);
  assert.equal(env.reads.token, 1, '之後不再讀');
  assert.equal(env.requests.length + env.updates.length + env.ticketReqs.length, 0);
  assert.ok(ballHost(env));

  const blocked = makeEnv({ gmStore: paired({ 'loader.override': overrideRecord(SECRET, '0.14.10') }), page: articlePage, evalBlocked: true });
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
  assert.equal(env.syncs().length, 1, '交件 404 → 同步端點');
  const req = env.syncs()[0];
  assert.deepEqual(Object.keys(req.body).sort(), ['items', 'targetLang'], '不送標題、網址');
  assert.deepEqual(Object.keys(env.ticketReqs[0].body).sort(), ['items', 'targetLang']);
  assert.equal(req.body.targetLang, 'zh-TW');
  const texts = req.body.items.map((it) => it.text);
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
  for (const it of req.body.items) assert.equal(typeof it.id, 'string');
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
  assert.equal(t1.className, 'imt-lite-tr');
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
  assert.ok(env.dom.document.getElementById('imt-lite-web-style'));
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

test('僅譯文模式：單純段落藏原文；帶巢狀清單的 LI、SUMMARY、有被跳過內容的段落維持雙語', async () => {
  const env = makeEnv({ gmStore: paired(), page: articlePage });
  await trigger(env, SETTINGS({ general: { displayMode: 'translation' } }));
  await answerAll(env);
  assert.equal(byId(env, 'p1').classList.contains('imt-lite-src-hidden'), true, '一般區塊：藏原文');
  assert.equal(byId(env, 'p2').classList.contains('imt-lite-src-hidden'), false, '有被跳過的子樹 → 雙語');
  assert.equal(byId(env, 'li1').getAttribute('data-imt-tr-only'), '1', '單純 LI：父層字級 0、譯文還原字級');
  assert.equal(trOf(byId(env, 'li1')).style.props['font-size'], '16px');
  assert.equal(byId(env, 'li2').getAttribute('data-imt-tr-only'), null, '帶巢狀清單的 LI 維持雙語');
  assert.equal(byId(env, 'li3').getAttribute('data-imt-tr-only'), '1');
  assert.equal(byId(env, 'sum').getAttribute('data-imt-tr-only'), null, 'SUMMARY 維持雙語');
  assert.ok(byId(env, 'li2').childNodes.some((c) => c.tagName === 'UL'), '巢狀清單還在');
  const before = byId(env, 'p1');
  click(env);
  assert.equal(before.classList.contains('imt-lite-src-hidden'), false);
  assert.equal(byId(env, 'li1').getAttribute('data-imt-tr-only'), null);
  assert.equal(env.dom.document.querySelectorAll('[data-imt-tr]').length, 0);
});

test('晚到的回應：節點被移除、文字被改 → 不寫入（文字被改的重翻）；已翻段落文字被改 → 拿掉舊譯文重翻', async () => {
  const env = makeEnv({ gmStore: paired(), page: articlePage });
  await trigger(env);
  const req = env.live()[0];
  const p1 = byId(env, 'p1');
  const li1 = byId(env, 'li1');
  p1.remove();
  li1.childNodes[0].nodeValue = 'Changed list item text';
  reply(req, 200, echo(req));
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
  const old = env.live()[0];
  const p1 = byId(env, 'p1');
  // 換頁（pushState 不發事件；下一次寫入前核對時發現）
  env.loc.href = 'https://example.com/next';
  env.loc.pathname = '/next';
  const main = env.dom.document.querySelector('main');
  main.appendChild(env.h('p', { id: 'np' }, 'Brand new page paragraph'));
  await settle(env);
  assert.equal(old.aborted, true, '舊頁的請求被取消');
  assert.equal(env.by('web-nav').length, 1);
  reply(old, 200, echo(old));
  await settle(env);
  assert.equal(nextTr(p1), null, '晚到的舊頁結果不寫入');
  const fresh = env.live();
  assert.equal(fresh.length, 1, '連續翻譯：新頁重新送');
  assert.ok(fresh[0].body.items.some((it) => it.text === 'Brand new page paragraph'));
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
  assert.deepEqual(env.by('web-batch').map((b) => [b.ok, b.via]), [[true, 'sync']]);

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
  assert.equal(bubbleText(down), "Can't reach the translation server. Make sure it's running.");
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

test('設定頁收到 imt-lite:settings-saved → 重讀設定、改寫設定快照（不含通行碼）；下一個頁面照新值（剛加進不顯示懸浮球的網站不再掛球）', async () => {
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
  env.dom.document.fire('imt-lite:settings-saved');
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
    const host = env.dom.html.children.find((c) => c.id === 'imt-lite-ball');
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
  const page = (h, dom) => {
    dom.html.setAttribute('lang', 'en');
    dom.body.appendChild(h('main', {},
      h('div', { id: 'lead' }, 'Article opening words ', h('nav', {}, 'ACCOUNT_MENU link')),
      h('div', { id: 'side' }, 'Paragraph with aside ', h('aside', {}, 'SIDEBAR_NOTE text')),
    ));
    // 沒有 sectioning 祖先的 header 是整頁頁首；在 article 裡的不是
    dom.body.appendChild(h('div', { id: 'top' }, 'Top level lead text ', h('header', {}, 'PAGE_HEADER words')));
    dom.body.appendChild(h('article', {}, h('div', { id: 'art' }, 'Article lead text ', h('header', {}, 'Article header words'))));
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
    dom.body.appendChild(h('div', {}, 'Top level lead text ', h('header', {}, 'PAGE_HEADER words')));
    dom.body.appendChild(h('article', {}, h('div', {}, 'Article lead text ', h('header', {}, 'Article header words'))));
    dom.body.appendChild(h('div', {}, 'Lead with sidebar ', h('aside', {}, 'Sidebar words')));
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

test('F1 外掛式譯文沿用原文量到的文字色、字級、粗細、行高、對齊（不帶字型與字距）；兩種顯示模式都一樣；透明色不帶；內嵌式不走這條；還原無殘留', async () => {
  for (const displayMode of ['dual', 'translation']) {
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
    assert.equal(head.classList.contains('imt-lite-src-hidden'), displayMode === 'translation');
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
    assert.equal(nextTr(same), null, `${displayMode}：外掛式不插譯文`);
    assert.equal(trOf(li), null, `${displayMode}：內嵌式不插譯文`);
    assert.equal(same.classList.contains('imt-lite-src-hidden'), false, '不藏原文');
    assert.equal(li.getAttribute('data-imt-tr-only'), null, '不藏原文');
    assert.equal(nextTr(byId(env, 'diff')).textContent, '譯:A normal sentence to translate', '其他段落照常');
    assert.equal(env.dom.document.querySelectorAll('[data-imt-tr]').length, 1);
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
    assert.ok(nextTr(byId(env, 'diff')), '其他段落立即重現');
    // 網頁之後把文字改掉：照常重翻並顯示
    byId(env, 'same').childNodes[0].nodeValue = 'Steam Deck OLED is now on sale';
    await settle(env);
    const re = env.live();
    assert.deepEqual(re.map((r) => r.body.items.map((it) => it.text)), [['Steam Deck OLED is now on sale']]);
    await answerAll(env, sameEcho);
    assert.equal(nextTr(byId(env, 'same')).textContent, '譯:Steam Deck OLED is now on sale');
    assert.equal(byId(env, 'same').classList.contains('imt-lite-src-hidden'), displayMode === 'translation');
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
function capcomForm(h, n) {
  return h('div', { css: { display: 'flex' } },
    h('form', {},
      h('input', { type: 'hidden', name: 'a' }), h('input', { type: 'hidden', name: 'b' }), h('input', { type: 'hidden', name: 'c' }),
      h('div', { id: `info${n}` }, `ダウンロード版の商品説明${n}`),
      h('button', { id: `btn${n}`, type: 'submit', disabled: '', css: { display: 'flex' } },
        h('span', {}, h('svg', {}, h('path', {}))),
        h('span', { css: { display: 'block' } }, 'カートに追加する')),
      h('input', { type: 'hidden', name: 'd' }), h('input', { type: 'hidden', name: 'e' })));
}

test('F2 表單按鈕：外層區塊因為同層有區塊文字而不收時，按鈕自己當一段（內嵌；僅譯文模式不把按鈕字級設 0、只藏按鈕裡帶字的子元素）；整段收的 <p> 裡的按鈕不另外收；還原無殘留', async () => {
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
    const texts = sentTexts(env);
    assert.deepEqual([env.by('web-scan')[0].found, env.by('web-scan')[0].skipped], [5, 0], `挑段落這一關就要挑到兩顆按鈕：${JSON.stringify(env.by('web-scan'))}`);
    assert.ok(texts.includes('ダウンロード版の商品説明1'), `對照：同層有文字的 DIV 照送：${JSON.stringify(texts)}`);
    assert.equal(texts.filter((t) => t === 'カートに追加する').length, 2, `兩顆按鈕的文字都送：${JSON.stringify(texts)}`);
    assert.equal(texts.filter((t) => /Save/.test(t)).length, 1, '行內按鈕只出現一次');
    assert.ok(texts.includes('Click Save to continue'), '行內按鈕的 <p> 維持整段一起翻');
    await answerAll(env);
    for (const n of [1, 2]) {
      const btn = byId(env, `btn${n}`);
      const t = trOf(btn);
      assert.ok(t, `${displayMode}：譯文放在按鈕裡`);
      assert.equal(t.tagName, 'SPAN');
      assert.equal(t.textContent, '譯:カートに追加する');
      assert.equal(btn.getAttribute('data-imt-tr-only'), null, '僅譯文模式也不把按鈕字級設 0');
      assert.equal(btn.classList.contains('imt-lite-src-hidden'), false, '不藏按鈕');
      const [icon, label] = btn.children;
      assert.equal(label.classList.contains('imt-lite-part-hidden'), displayMode === 'translation', `${displayMode}：只在僅譯文模式藏帶字的子元素`);
      assert.equal(icon.classList.contains('imt-lite-part-hidden'), false, '圖示不藏');
      assert.equal(t.classList.contains('imt-lite-part-hidden'), false, '譯文不藏');
      assert.equal(btn.classList.contains('imt-lite-part-hidden'), false, '按鈕本身不藏');
    }
    assert.equal(trOf(byId(env, 'save')), null, '行內按鈕不另外插譯文');
    assert.ok(nextTr(byId(env, 'inline')));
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
    for (let i = 0; i < 60; i++) main.appendChild(h('p', {}, `Paragraph ${String(i).padStart(2, '0')} ${'word '.repeat(388)}`));
    dom.body.appendChild(main);
  };
  const env = makeEnv({ gmStore: paired(), page });
  await trigger(env, SETTINGS({ webpage: { translateToBottom: true } }));
  const held = env.live()[0];
  assert.equal(held.body.items.length, 2, '前提：2 段一批');
  for (let i = 0; i < 50; i++) {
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
    for (let i = 0; i < 22; i++) main.appendChild(h('p', { id: `q${i}` }, i === 20 ? 'Short paragraph number 0 here' : `Short paragraph number ${i} here`));
    dom.body.appendChild(main);
  };
  const m = makeEnv({ gmStore: paired(), page });
  await trigger(m);
  const [a, b] = m.live();
  assert.deepEqual([a.body.items.length, b.body.items.length], [20, 2], '前提：20＋2 兩批，第二批的第一段和第一批的第一段同一句');
  byId(m, 'q20').childNodes[0].nodeValue = 'Changed text for paragraph twenty';
  await settle(m);
  reply(a, 200, echo(a));   // 對照表有了舊文字的譯文
  await settle(m);
  reply(b, 502, BAD_JSON);
  await settle(m);
  await answerAll(m);
  assert.equal(nextTr(byId(m, 'q20')).textContent, '譯:Changed text for paragraph twenty', '不是舊文字的譯文');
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
  for (const displayMode of ['dual', 'translation']) {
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
    dom.body.appendChild(h('main', {}, capcomForm(h, 1)));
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
    dom.body.appendChild(h('main', {}, capcomForm(h, 1)));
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
  for (const displayMode of ['dual', 'translation']) {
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
    name: 'A 內嵌式 DIV[flex]（黑字）、字在子元素 A（226、12px）；僅譯文模式（0.9.7：譯文放進連結裡，字級 0 設在連結上）',
    displayMode: 'translation',
    build: (h) => h('div', { css: { display: 'flex' } },
      h('div', { id: 'sh', css: { display: 'flex', color: 'rgb(0, 0, 0)' } }, h('a', { href: '#', css: { color: 'rgb(226, 226, 226)', fontSize: '12px', lineHeight: '18px' } }, 'Weather forecast for the weekend'))),
    check: (env, el) => {
      const a = el.children[0];
      const t = trOf(a);
      assert.ok(t, '譯文在連結裡');
      assert.equal(trOf(el), null, '不在連結外面');
      assert.equal(t.style.props.color, undefined, '沿用連結自己的字色（226）');
      assert.equal(env.ctx.getComputedStyle(t).color, 'rgb(226, 226, 226)');
      assert.equal(t.style.props['font-size'], '12px', '僅譯文：字級照帶字的元素');
      assert.equal(t.style.prio['font-size'], 'important');
      assert.equal(t.style.props['line-height'], '18px');
      assert.equal(a.getAttribute('data-imt-tr-only'), '1');
      assert.equal(el.getAttribute('data-imt-tr-only'), null, '外層不設字級 0');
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
    name: 'C 內嵌式 DIV[flex]（黑字）、字在多個 SPAN（249、16px）',
    build: (h) => h('div', { css: { display: 'flex' } },
      h('div', { id: 'sh', css: { display: 'flex', color: 'rgb(0, 0, 0)' } },
        h('span', { css: { color: 'rgb(249, 249, 249)' } }, 'Economy'), ' ', h('span', { css: { color: 'rgb(249, 249, 249)' } }, 'Markets close higher today'))),
    check: (env, el) => assert.ok(visibleOnBlack(trOf(el).style.props.color), JSON.stringify(trOf(el).style.props)),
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
    dom.body.appendChild(h('main', {}, capcomForm(h, 1)));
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
    dom.body.appendChild(h('main', {}, capcomForm(h, 1)));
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
// 0.9.3 G5：單獨成段的按鈕在「只顯示譯文」時藏掉帶字的子元素（imt-lite-part-hidden：畫面上看不到、掃描讀得到）
// ---------------------------------------------------------------------------

// CAPCOM 形狀的表單，按鈕換成指定的內容
function formWith(h, n, button) {
  return h('div', { css: { display: 'flex' } },
    h('form', {}, h('div', { id: `info${n}` }, `ダウンロード版の商品説明${n}`), button));
}
const TR_ONLY = SETTINGS({ general: { displayMode: 'translation' } });
const partHidden = (env) => env.dom.document.querySelectorAll('.imt-lite-part-hidden');

test('G5 樣式：imt-lite-part-hidden 用「畫面上看不到、但不是 display:none／visibility:hidden」的寫法（掃描的 isHiddenEl 照舊讀得到原文）', async () => {
  const env = makeEnv({ gmStore: paired(), page: (h, dom) => { dom.html.setAttribute('lang', 'ja'); dom.body.appendChild(h('main', {}, capcomForm(h, 1))); } });
  await trigger(env, TR_ONLY);
  const css = env.dom.document.getElementById('imt-lite-web-style').textContent;
  const rule = css.split('\n').find((l) => l.startsWith('.imt-lite-part-hidden{'));
  assert.ok(rule, css);
  assert.doesNotMatch(rule, /display\s*:\s*none|visibility\s*:\s*hidden|font-size\s*:\s*0/);
  for (const k of ['position:absolute', 'width:1px', 'height:1px', 'overflow:hidden', 'clip:rect(0 0 0 0)', 'white-space:nowrap']) assert.ok(rule.includes(k), k);
});

test('G5 直接文字節點的按鈕（文字就在按鈕裡）、帶字的子元素裡也有圖示：僅譯文模式都不藏（維持雙語）', async () => {
  const page = (h, dom) => {
    dom.html.setAttribute('lang', 'ja');
    dom.body.appendChild(h('main', {},
      formWith(h, 1, h('button', { id: 'direct', type: 'submit' }, 'カートに追加する')),
      formWith(h, 2, h('button', { id: 'iconin', type: 'submit', css: { display: 'flex' } },
        h('span', { id: 'lbl2' }, h('svg', {}, h('path', {})), '今すぐ購入する'))),
      formWith(h, 3, h('button', { id: 'imgin', type: 'submit' }, h('span', { id: 'lbl3' }, h('img', { src: 'x.png', alt: '' }), 'お気に入りに追加'))),
    ));
  };
  const env = makeEnv({ gmStore: paired(), page });
  const before = pageSnap(env);
  await trigger(env, TR_ONLY);
  await answerAll(env);
  for (const id of ['direct', 'iconin', 'imgin']) {
    const b = byId(env, id);
    assert.ok(trOf(b), `${id}：前提：譯文放在按鈕裡`);
    assert.equal(b.getAttribute('data-imt-tr-only'), null, id);
    assert.equal(b.classList.contains('imt-lite-src-hidden'), false, id);
  }
  assert.deepEqual(partHidden(env), [], '一個都不藏');
  click(env);
  await settle(env);
  assert.equal(pageSnap(env), before, '還原後和觸發前完全相同');
});

test('G5 套用後：按鈕裡其他節點變動觸發重掃 → 原文讀值不變、不重翻、帶字元素照樣藏著；網站之後自己把帶字元素設成 hidden → 照網站的（拿掉譯文與標記）', async () => {
  const page = (h, dom) => { dom.html.setAttribute('lang', 'ja'); dom.body.appendChild(h('main', {}, capcomForm(h, 1))); };
  const env = makeEnv({ gmStore: paired(), page });
  await trigger(env, TR_ONLY);
  await answerAll(env);
  const btn = byId(env, 'btn1');
  const [icon, label] = btn.children;
  assert.ok(label.classList.contains('imt-lite-part-hidden'), '前提：帶字元素藏著');
  const n = env.syncs().length;
  icon.appendChild(env.h('i', {}));   // 網站動了圖示（按鈕段落的重掃）
  await settle(env);
  env.ioFire();
  await settle(env);
  assert.equal(env.syncs().length, n, '不重翻');
  assert.equal(trOf(btn).textContent, '譯:カートに追加する', '譯文還在');
  assert.ok(label.classList.contains('imt-lite-part-hidden'), '照樣藏著');
  // 網站自己把帶字元素藏起來（hidden 屬性）再動一次：照網站的——這段沒有字了，譯文與標記拿掉
  label.setAttribute('hidden', '');
  icon.appendChild(env.h('i', {}));
  await settle(env);
  env.ioFire();
  await settle(env);
  assert.equal(trOf(btn), null, '譯文拿掉');
  assert.equal(label.classList.contains('imt-lite-part-hidden'), false, '標記拿掉');
  assert.equal(env.syncs().length, n, '沒有字：不送');
  assert.deepEqual(env.by('web-error'), []);
});

test('G5 按鈕段落被丟掉（外層收成一段）或收回（外層又變略過）時：imt-lite-part-hidden 零殘留／跟著譯文回來；還原後和觸發前完全相同', async () => {
  const page = (h, dom) => { dom.html.setAttribute('lang', 'ja'); dom.body.appendChild(h('main', {}, capcomForm(h, 1))); };
  const env = makeEnv({ gmStore: paired(), page });
  const before = pageSnap(env);
  await trigger(env, TR_ONLY);
  await answerAll(env);
  const btn = byId(env, 'btn1');
  const label = btn.children[1];
  assert.ok(label.classList.contains('imt-lite-part-hidden'), '前提：帶字元素藏著');
  const info = byId(env, 'info1');
  const form = info.parentNode;
  const span = env.h('span', {}, '数量限定の新しい説明');
  form.insertBefore(span, info);
  info.remove();
  const step = async () => { await settle(env); env.ioFire(); await settle(env); await answerAll(env); };
  await step();
  assert.equal(trOf(btn), null, '前提：外層收成一段、按鈕段落被丟');
  assert.equal(label.classList.contains('imt-lite-part-hidden'), false, '丟掉時標記一起拿掉');
  assert.deepEqual(partHidden(env), []);
  span.childNodes[0].nodeValue = 'かきく'.repeat(1400);   // 外層又變太長、略過 → 按鈕收回
  await step();
  assert.ok(trOf(btn), '前提：按鈕的譯文回來');
  assert.ok(label.classList.contains('imt-lite-part-hidden'), '收回時照樣藏帶字元素');
  assert.deepEqual(partHidden(env), [label]);
  // 還原：網頁自己換掉的部分換回原樣後比對（只看腳本有沒有留下東西）
  click(env);
  await settle(env);
  assert.deepEqual(partHidden(env), [], '還原零殘留');
  assert.equal(env.dom.document.querySelectorAll('[data-imt-tr]').length, 0);
  form.insertBefore(info, span);
  span.remove();
  assert.equal(pageSnap(env), before, '還原後和觸發前完全相同');
});

test('G5 一般段落的僅譯文行為不變：外掛式藏整段、內嵌式字級 0；重新掃描（新增段落）後照舊、不重翻、沒有 imt-lite-part-hidden', async () => {
  const env = makeEnv({ gmStore: paired(), page: articlePage });
  await trigger(env, TR_ONLY);
  await answerAll(env);
  const check = (tag) => {
    assert.equal(byId(env, 'p1').classList.contains('imt-lite-src-hidden'), true, `${tag}：一般區塊藏原文`);
    assert.equal(byId(env, 'p2').classList.contains('imt-lite-src-hidden'), false, `${tag}：有被跳過的子樹 → 雙語`);
    assert.equal(byId(env, 'li1').getAttribute('data-imt-tr-only'), '1', `${tag}：單純 LI`);
    assert.equal(byId(env, 'sum').getAttribute('data-imt-tr-only'), null, `${tag}：SUMMARY 雙語`);
    assert.deepEqual(partHidden(env), [], `${tag}：一般段落不用新標記`);
  };
  check('套用後');
  const n = env.syncs().length;
  byId(env, 'p1').parentNode.appendChild(env.h('p', { id: 'late' }, 'A paragraph added later by the page'));
  await settle(env);
  env.ioFire();
  await settle(env);
  const sent = env.syncs().slice(n).flatMap((r) => r.body.items.map((it) => it.text));
  assert.deepEqual(sent, ['A paragraph added later by the page'], '只送新段落');
  await answerAll(env);
  check('重掃後');
  assert.equal(byId(env, 'late').classList.contains('imt-lite-src-hidden'), true, '新段落照一般規則');
});

// ---------------------------------------------------------------------------
// 0.9.3 G5（Codex 審查後）：帶字元素被網站換掉、帶字元素自己用 CSS 畫圖示
// ---------------------------------------------------------------------------

test('G5 套用後網站把按鈕裡帶字的 span 換成同文字的新 span：標記移到新 span、舊的拿掉；不重翻、不重送、譯文節點不變；新 span 裡有圖示時只拿掉舊的；還原零殘留', async () => {
  const page = (h, dom) => { dom.html.setAttribute('lang', 'ja'); dom.body.appendChild(h('main', {}, capcomForm(h, 1), capcomForm(h, 2))); };
  const env = makeEnv({ gmStore: paired(), page });
  await trigger(env, TR_ONLY);
  await answerAll(env);
  const n = env.syncs().length;
  const swapLabel = (btn, extra) => {
    const old = btn.children[1];
    const next = env.h('span', { css: { display: 'block' } }, ...(extra ? [extra] : []), 'カートに追加する');
    btn.insertBefore(next, old);
    old.remove();
    return { old, next };
  };
  const b1 = byId(env, 'btn1');
  const b2 = byId(env, 'btn2');
  const tr1 = trOf(b1);
  assert.ok(b1.children[1].classList.contains('imt-lite-part-hidden'), '前提：帶字元素藏著');
  const s1 = swapLabel(b1);
  const s2 = swapLabel(b2, env.h('svg', {}, env.h('path', {})));
  await settle(env);
  env.ioFire();
  await settle(env);
  assert.ok(s1.next.classList.contains('imt-lite-part-hidden'), '新的帶字 span 藏起來');
  assert.equal(s1.old.classList.contains('imt-lite-part-hidden'), false, '離開文件的舊 span 不留標記');
  assert.equal(trOf(b1), tr1, '譯文節點還是同一個');
  assert.equal(b1.querySelectorAll('[data-imt-tr]').length, 1);
  assert.equal(s2.next.classList.contains('imt-lite-part-hidden'), false, '新 span 裡有圖示：不藏（維持雙語）');
  assert.equal(s2.old.classList.contains('imt-lite-part-hidden'), false, '舊的照樣拿掉');
  assert.ok(trOf(b2), '譯文還在');
  assert.equal(env.syncs().length, n, '不重翻、不重送');
  click(env);
  await settle(env);
  assert.deepEqual(partHidden(env), [], '還原零殘留');
  assert.equal(env.dom.document.querySelectorAll('[data-imt-tr]').length, 0);
  assert.deepEqual(env.by('web-error'), []);
});

test('G5 帶字的元素自己（或底下的元素）用 CSS 畫圖示（背景圖、::before／::after 的 content）：不藏、維持雙語；一般 span 照舊藏', async () => {
  const label = (n, attrs, kids) => (h0) => h0('button', { id: `b${n}`, type: 'submit', css: { display: 'flex' } }, h0('span', { id: `l${n}`, ...attrs }, ...kids(h0)));
  const cases = [
    [1, { css: { backgroundImage: 'url("cart.svg")' } }, () => ['カートに追加する'], false],
    [2, { pseudo: { '::before': '"\\e900"' } }, () => ['今すぐ購入する'], false],
    [3, { pseudo: { '::after': 'url("arrow.svg")' } }, () => ['詳しく見る'], false],
    [4, {}, (h0) => [h0('i', { pseudo: { '::before': '"★"' } }), 'お気に入りに追加'], false],
    [5, {}, (h0) => [h0('i', { css: { backgroundImage: 'url("x.png")' } }), '比較リストに追加'], false],
    [6, { pseudo: { '::before': 'none', '::after': 'normal' } }, () => ['予約する'], true],
    [7, {}, () => ['ダウンロードする'], true],
  ];
  const page = (h, dom) => {
    dom.html.setAttribute('lang', 'ja');
    dom.body.appendChild(h('main', {}, ...cases.map(([n, attrs, kids]) => formWith(h, n, label(n, attrs, kids)(h)))));
  };
  const env = makeEnv({ gmStore: paired(), page });
  await trigger(env, TR_ONLY);
  await answerAll(env);
  for (const [n, , , hide] of cases) {
    assert.ok(trOf(byId(env, `b${n}`)), `b${n}：前提：有譯文`);
    assert.equal(byId(env, `l${n}`).classList.contains('imt-lite-part-hidden'), hide, `b${n}`);
  }
});

test('G5 帶字元素用 CSS mask 畫圖示（mask-image／-webkit-mask-image）：底下有 mask 的空 span、自己帶 mask 都不藏；沒有 mask 的照舊藏', async () => {
  const cases = [
    [1, (h) => h('span', { id: 'l1' }, h('span', { css: { backgroundColor: 'rgb(0, 0, 0)', maskImage: 'url("cart.svg")' } }), 'カートに追加する'), false],
    [2, (h) => h('span', { id: 'l2' }, h('span', { css: { backgroundColor: 'rgb(0, 0, 0)', webkitMaskImage: 'url("cart.svg")' } }), '今すぐ購入する'), false],
    [3, (h) => h('span', { id: 'l3', css: { maskImage: 'url("arrow.svg")' } }, '詳しく見る'), false],
    [4, (h) => h('span', { id: 'l4', css: { webkitMaskImage: 'url("arrow.svg")' } }, 'お気に入りに追加'), false],
    [5, (h) => h('span', { id: 'l5' }, h('span', { css: { backgroundColor: 'rgb(0, 0, 0)' } }), '予約する'), true],
  ];
  const page = (h, dom) => {
    dom.html.setAttribute('lang', 'ja');
    dom.body.appendChild(h('main', {}, ...cases.map(([n, lbl]) => formWith(h, n, h('button', { id: `b${n}`, type: 'submit', css: { display: 'flex' } }, lbl(h))))));
  };
  const env = makeEnv({ gmStore: paired(), page });
  await trigger(env, TR_ONLY);
  await answerAll(env);
  for (const [n, , hide] of cases) {
    assert.ok(trOf(byId(env, `b${n}`)), `b${n}：前提：有譯文`);
    assert.equal(byId(env, `l${n}`).classList.contains('imt-lite-part-hidden'), hide, `b${n}`);
  }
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
  const other = env.h('div', { id: 'imt-lite-selection' });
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
    [(q) => q.opts.onerror({}), "Can't reach the translation server. Make sure it's running.", 0],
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
  assert.ok(nextTr(jp), '前提：一般段落已翻');
  assert.ok(trOf(byId(env, 'btn1')), '前提：按鈕段落已翻');
  assert.equal(jp.classList.contains('imt-lite-src-hidden'), false);
  assert.equal(partHidden(env).length, 0);
  const sent = env.syncs().length + env.ticketReqs.length;
  ballClick(env);
  tap(seg(env, 'mode', 'translation'));
  reply(lastQuick(env), 200, quickOk({ general: { displayMode: 'translation' } }));
  assert.equal(jp.classList.contains('imt-lite-src-hidden'), true, '一般段落：立刻藏原文');
  assert.equal(partHidden(env).length, 1, '按鈕段落：只藏帶字的子元素');
  assert.ok(nextTr(jp) && trOf(byId(env, 'btn1')), '譯文都在');
  await settle(env);
  assert.equal(env.syncs().length + env.ticketReqs.length, sent, '沒有翻譯請求');
  tap(seg(env, 'mode', 'dual'));
  reply(lastQuick(env), 200, quickOk());
  assert.equal(jp.classList.contains('imt-lite-src-hidden'), false, '切回雙語');
  assert.equal(partHidden(env).length, 0);
  assert.ok(nextTr(jp));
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
  assert.equal(msgText(down), "Can't reach the translation server. Make sure it's running.");
  tap(inPanel(down, 'open'));
  assert.deepEqual(down.win.opened, [[`${ORIGIN}/settings`, '_blank', 'noopener']], '已配對：開配對的伺服器的設定頁');
  ballClick(down);
  tap(inPanel(down, 'main'));
  settingsReqs(down).pop().opts.onerror({});
  assert.equal(bubbleText(down), "Can't reach the translation server. Make sure it's running.");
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
  assert.equal(msgText(slow), "Can't reach the translation server. Make sure it's running.");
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
  assert.equal(env.dom.document.querySelectorAll('[data-imt-tr]').length, n);
  assert.equal(env.dom.document.querySelectorAll('.imt-lite-src-hidden').length, n, '就地藏原文');
  assert.equal(env.by('web-restore').length, 0);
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
// 0.9.7：僅譯文模式下帶小圖示的段落（mixed）只藏「帶字的根」（收進來的文字節點的最近共同祖先），
// 譯文緊接在它後面（同一個父元素裡）；條件不成立的維持雙語。按鈕併進同一套規則。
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
  for (const [p, a, icon, label] of [['a1', 'la1', 'ia1', 'ta1'], ['b1', 'lb1', 'ib1', 'tb1'], ['c1', 'lc1', 'fc1', 'tc1']]) {
    const P = byId(env, p);
    const A = byId(env, a);
    const L = byId(env, label);
    const at = `${tag}／${p}`;
    assert.equal(P.classList.contains('imt-lite-src-hidden'), false, `${at}：段落不整段藏`);
    assert.equal(P.getAttribute('data-imt-tr-only'), null, `${at}：段落字級不設 0`);
    assert.equal(byId(env, icon).classList.contains('imt-lite-part-hidden'), false, `${at}：圖示那層不藏`);
    assert.equal(A.classList.contains('imt-lite-part-hidden'), false, `${at}：連結不藏`);
    const trs = allTr(env).filter((t) => within(t, P) || t === P.nextSibling);
    assert.equal(trs.length, 1, `${at}：一段一個譯文`);
    if (mode === 'translation') {
      assert.equal(L.classList.contains('imt-lite-part-hidden'), true, `${at}：帶字的 SPAN 藏起來`);
      assert.ok(isTr(L.nextSibling), `${at}：譯文緊接在帶字 SPAN 後面`);
      assert.equal(L.nextSibling.parentNode, A, `${at}：譯文在連結裡`);
      assert.equal(L.nextSibling.tagName, 'SPAN');
    } else {
      assert.equal(L.classList.contains('imt-lite-part-hidden'), false, `${at}：雙語不藏`);
      assert.equal(isTr(L.nextSibling), false, `${at}：雙語時位置照舊（不插在帶字 SPAN 後面）`);
      if (p === 'c1') assert.ok(nextTr(P), `${at}：外掛式照舊插在段落後面`);
      else assert.equal(P.childNodes[P.childNodes.length - 1], trOf(P), `${at}：內嵌式照舊在段落最後`);
    }
  }
}

test('0.9.7 帶小圖示的連結（三種商店形狀）：僅譯文只藏帶字的 SPAN、譯文緊接在它後面且在連結裡；雙語不藏、位置照舊；還原和觸發前完全相同', async () => {
  for (const displayMode of ['dual', 'translation']) {
    const env = makeEnv({ gmStore: paired(), page: iconLinkPage });
    const before = pageSnap(env);
    await trigger(env, SETTINGS({ general: { displayMode } }));
    assert.deepEqual(sentTexts(env).sort(), ['Check your order history', 'Limited edition bundle set', 'Open the user guide']);
    await answerAll(env);
    checkIconLinks(env, displayMode, displayMode);
    if (displayMode === 'translation') {
      // 譯文沿用帶字元素量到的字級、粗細、行高、字色（對比夠）；取代原文的位置：不留上邊距、不半透明
      const t = byId(env, 'ta1').nextSibling;
      assert.equal(t.textContent, '譯:Open the user guide');
      assert.equal(t.style.props['font-size'], '13px');
      assert.equal(t.style.props['font-weight'], '700');
      assert.equal(t.style.props['line-height'], '18px');
      assert.equal(t.style.props.color, 'rgb(150, 0, 0)');
      assert.equal(t.style.props['margin-top'], '0');
      assert.equal(t.style.props.opacity, '1');
    }
    click(env);
    await settle(env);
    assert.equal(pageSnap(env), before, `${displayMode}：還原後和觸發前完全相同`);
    assert.deepEqual(env.by('web-error'), []);
  }
});

test('0.9.7 文字分散在多個子元素：帶字的根是段落自己 → 不藏（雙語）；帶字的根是包住兩者的 SPAN → 藏那個 SPAN；按鈕也照帶字的根藏（不只藏字最多的那個）', async () => {
  const page = (h, dom) => {
    dom.html.setAttribute('lang', 'en');
    dom.body.appendChild(h('main', {},
      h('ul', {},
        h('li', { id: 'd1' }, h('svg', {}, h('path', {})), h('span', { id: 'd1s' }, 'Free shipping '), h('b', { id: 'd1b' }, 'on every order')),
        h('li', { id: 'd2' }, h('a', { id: 'd2a', href: '/x', css: { display: 'flex' } }, h('svg', {}, h('path', {})),
          h('span', { id: 'd2w' }, h('span', {}, 'Members get '), h('b', {}, 'early access to sales'))))),
      formWith(h, 1, h('button', { id: 'bw', type: 'submit', css: { display: 'flex' } },
        h('span', {}, h('svg', {}, h('path', {}))),
        h('span', { id: 'bwl' }, h('span', { id: 'bw1' }, 'Add to '), h('span', { id: 'bw2' }, 'wish list now'))))));
  };
  const env = makeEnv({ gmStore: paired(), page });
  const before = pageSnap(env);
  await trigger(env, TR_ONLY);
  await answerAll(env);
  const d1 = byId(env, 'd1');
  assert.ok(trOf(d1), 'd1：有譯文（照舊在段落裡）');
  for (const id of ['d1', 'd1s', 'd1b']) assert.equal(byId(env, id).classList.contains('imt-lite-part-hidden'), false, `${id}：根是段落自己 → 不藏`);
  assert.equal(d1.getAttribute('data-imt-tr-only'), null);
  const w = byId(env, 'd2w');
  assert.ok(w.classList.contains('imt-lite-part-hidden'), 'd2：藏包住兩者的 SPAN');
  assert.ok(isTr(w.nextSibling), 'd2：譯文緊接在它後面');
  assert.equal(w.nextSibling.parentNode, byId(env, 'd2a'));
  assert.equal(w.nextSibling.textContent, '譯:Members get early access to sales');
  const bwl = byId(env, 'bwl');
  assert.ok(bwl.classList.contains('imt-lite-part-hidden'), '按鈕：藏包住兩個帶字元素的 SPAN');
  for (const id of ['bw1', 'bw2']) assert.equal(byId(env, id).classList.contains('imt-lite-part-hidden'), false, `${id}：不另外標`);
  assert.ok(isTr(bwl.nextSibling), '按鈕：譯文緊接在帶字的根後面');
  assert.equal(trOf(byId(env, 'bw')), bwl.nextSibling, '按鈕：譯文仍在按鈕裡');
  assert.deepEqual(partHidden(env).map((e) => e.id).sort(), ['bwl', 'd2w']);
  click(env);
  await settle(env);
  assert.equal(pageSnap(env), before, '還原後和觸發前完全相同');
  assert.deepEqual(env.by('web-error'), []);
});

test('0.9.7 帶字的根裡有被跳過的內容或表單元件（輸入框、按鈕、不翻譯的字）：不藏（維持雙語）', async () => {
  const page = (h, dom) => {
    dom.html.setAttribute('lang', 'en');
    dom.body.appendChild(h('main', {}, h('ul', {},
      h('li', { id: 'e1' }, h('span', {}, h('svg', {}, h('path', {}))), h('label', { id: 'e1l' }, 'Quantity to order ', h('input', { type: 'number' }))),
      h('li', { id: 'e2' }, h('span', {}, h('svg', {}, h('path', {}))), h('span', { id: 'e2s' }, 'Read the ', h('span', { class: 'notranslate' }, 'Brandname'), ' review')),
      h('li', { id: 'e3' }, h('span', {}, h('svg', {}, h('path', {}))), h('span', { id: 'e3s' }, 'Press ', h('button', { type: 'button' }, 'here'), ' to continue')))));
  };
  const env = makeEnv({ gmStore: paired(), page });
  await trigger(env, TR_ONLY);
  await answerAll(env);
  for (const id of ['e1', 'e2', 'e3']) assert.ok(trOf(byId(env, id)), `${id}：有譯文、照舊在段落裡`);
  assert.deepEqual(partHidden(env), [], '一個都不藏');
  assert.deepEqual(env.by('web-error'), []);
});

test('0.9.7 SUMMARY 的字直接在自己身上（旁邊一個 display:none 的圖示）：維持雙語、不藏', async () => {
  const page = (h, dom) => {
    dom.html.setAttribute('lang', 'en');
    dom.body.appendChild(h('main', {}, h('details', {},
      h('summary', { id: 's1' }, 'Shipping and returns', h('span', { css: { display: 'none' } }, h('svg', {}, h('path', {})))),
      h('p', {}, 'Orders ship within two days'))));
  };
  const env = makeEnv({ gmStore: paired(), page });
  await trigger(env, TR_ONLY);
  await answerAll(env);
  const s = byId(env, 's1');
  assert.ok(trOf(s), '譯文在 SUMMARY 裡');
  assert.equal(s.getAttribute('data-imt-tr-only'), null);
  assert.equal(s.classList.contains('imt-lite-src-hidden'), false);
  assert.deepEqual(partHidden(env), []);
});

test('0.9.7 顯示方式就地切換：僅譯文 → 雙語 → 僅譯文都對、不重送；還原後沒有殘留（class、譯文、原文位置）', async () => {
  const env = makeEnv({ gmStore: paired(), page: iconLinkPage });
  const before = pageSnap(env);
  await trigger(env, TR_ONLY);
  await answerAll(env);
  const n = env.syncs().length;
  checkIconLinks(env, 'translation', '僅譯文');
  await switchMode(env, 'dual');
  checkIconLinks(env, 'dual', '切到雙語');
  assert.deepEqual(partHidden(env), []);
  await switchMode(env, 'translation');
  checkIconLinks(env, 'translation', '切回僅譯文');
  assert.equal(env.syncs().length, n, '切換不送請求');
  click(env);
  await settle(env);
  assert.deepEqual(partHidden(env), [], '還原零殘留');
  assert.equal(allTr(env).length, 0);
  assert.equal(pageSnap(env), before, '還原後和觸發前完全相同');
  assert.deepEqual(env.by('web-error'), []);
});

test('0.9.7 網站把連結裡帶字的 SPAN 換成同文字的新 SPAN（插在譯文後面）、或把整個連結換掉：標記與同一個譯文節點跟到新 SPAN 後面；不重送；還原零殘留', async () => {
  const env = makeEnv({ gmStore: paired(), page: iconLinkPage });
  await trigger(env, TR_ONLY);
  await answerAll(env);
  const n = env.syncs().length;
  const step = async () => { await settle(env); env.ioFire(); await settle(env); };
  // (1) A 裡的帶字 SPAN 換新、新的插在譯文後面
  const la1 = byId(env, 'la1');
  const old1 = byId(env, 'ta1');
  const tr1 = old1.nextSibling;
  assert.ok(isTr(tr1), '前提');
  const next1 = env.h('span', { css: { display: 'block' } }, 'Open the user guide');
  la1.appendChild(next1);
  old1.remove();
  await step();
  assert.equal(old1.classList.contains('imt-lite-part-hidden'), false, '舊 SPAN 不留標記');
  assert.ok(next1.classList.contains('imt-lite-part-hidden'), '新 SPAN 藏起來');
  assert.equal(next1.nextSibling, tr1, '同一個譯文節點搬到新 SPAN 後面');
  assert.equal(la1.querySelectorAll('[data-imt-tr]').length, 1);
  // (2) 整個連結換掉（舊譯文跟著舊連結離開）
  const li = byId(env, 'b1');
  const oldA = byId(env, 'lb1');
  const tr2 = byId(env, 'tb1').nextSibling;
  assert.ok(isTr(tr2), '前提');
  const label2 = env.h('span', { css: { display: 'block' } }, 'Check your order history');
  const newA = env.h('a', { href: '/orders', css: { display: 'flex' } }, env.h('span', {}, env.h('svg', {}, env.h('path', {}))), label2);
  li.insertBefore(newA, oldA);
  oldA.remove();
  await step();
  assert.ok(label2.classList.contains('imt-lite-part-hidden'), '新連結裡的帶字 SPAN 藏起來');
  assert.ok(isTr(label2.nextSibling), '譯文在新連結裡、緊接在帶字 SPAN 後面');
  assert.equal(label2.nextSibling.textContent, '譯:Check your order history');
  assert.equal(allTr(env).filter((t) => within(t, li)).length, 1);
  // (3) 整個連結換成帶字的 SPAN 裡也有圖示的新連結：不能單獨藏 → 拿掉標記、譯文回到雙語的一般位置（段落最後）
  const li3 = byId(env, 'a1');
  const oldA3 = byId(env, 'la1');
  const label3 = env.h('span', { css: { display: 'block' } }, env.h('svg', {}, env.h('path', {})), 'Open the user guide');
  li3.insertBefore(env.h('a', { href: '/guide', css: { display: 'flex' } }, label3), oldA3);
  oldA3.remove();
  await step();
  assert.equal(label3.classList.contains('imt-lite-part-hidden'), false, '新的帶字 SPAN 裡有圖示：不藏');
  assert.equal(next1.classList.contains('imt-lite-part-hidden'), false, '舊的標記拿掉');
  const trs3 = allTr(env).filter((t) => within(t, li3));
  assert.equal(trs3.length, 1, '一個譯文');
  assert.equal(li3.childNodes[li3.childNodes.length - 1], trs3[0], '譯文在段落最後（雙語的一般位置）');
  assert.equal(trs3[0].textContent, '譯:Open the user guide');
  assert.equal(trs3[0].style.props['margin-top'], undefined, '取代用的樣式不留');
  assert.deepEqual(partHidden(env), [label2, byId(env, 'tc1')], '其他段落照舊藏著');
  assert.equal(env.syncs().length, n, '不重翻、不重送');
  click(env);
  await settle(env);
  assert.deepEqual(partHidden(env), [], '還原零殘留');
  assert.equal(allTr(env).length, 0);
  assert.deepEqual(env.by('web-error'), []);
});

// ---------------------------------------------------------------------------
// 0.9.7 硬條件：僅譯文模式下，帶字的根在連結（a[href]）或按鈕裡時，譯文一定留在那個連結裡、點得到；
// 連結本身不藏、不因藏原文縮成 0（做不到就維持雙語）
// ---------------------------------------------------------------------------

const trOnlyEls = (env) => env.dom.document.querySelectorAll('[data-imt-tr-only]');
// 「點得到」：譯文在連結裡；連結和它的祖先都沒有被藏（part-hidden／src-hidden），祖先也沒有字級 0；
// 譯文到連結之間沒有被藏的元素；連結自己字級 0 時，譯文是它的直接子節點並用 important 還原成實際字級
function assertClickable(env, a, at) {
  const trs = allTr(env).filter((t) => within(t, a));
  assert.equal(trs.length, 1, `${at}：連結裡恰好一個譯文`);
  const t = trs[0];
  for (let n = a; n && n !== env.dom.body; n = n.parentNode) {
    assert.equal(n.classList.contains('imt-lite-part-hidden'), false, `${at}：${n.tagName} 沒有 part-hidden`);
    assert.equal(n.classList.contains('imt-lite-src-hidden'), false, `${at}：${n.tagName} 沒有 src-hidden`);
    if (n !== a) assert.equal(n.getAttribute('data-imt-tr-only'), null, `${at}：連結外層 ${n.tagName} 沒有字級 0`);
  }
  for (let n = t; n && n !== a; n = n.parentNode) {
    assert.equal(n.classList.contains('imt-lite-part-hidden'), false, `${at}：譯文這一路沒有被藏`);
    if (n !== t) assert.equal(n.getAttribute('data-imt-tr-only'), null, `${at}：譯文這一路沒有字級 0`);
  }
  if (a.getAttribute('data-imt-tr-only') !== null) {
    assert.equal(t.parentNode, a, `${at}：連結字級 0 時譯文是它的直接子節點`);
    assert.equal(t.style.prio['font-size'], 'important', `${at}：譯文還原字級`);
    assert.notEqual(parseFloat(t.style.props['font-size']), 0, `${at}：譯文字級不是 0`);
  }
  return t;
}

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

function checkLinkRule(env, mode, tag) {
  const tr = mode === 'translation';
  // L1 LI > svg + A(字)、L2 LI > A(字) + UL、L6 P > A(字)：字直接在連結上 → 連結字級 0、譯文放進連結；圖示不動
  for (const [id, aId] of [['l1', 'l1a'], ['l2', 'l2a'], ['l6', 'l6a']]) {
    const a = byId(env, aId);
    if (tr) {
      assertClickable(env, a, `${tag}／${id}`);
      assert.equal(a.getAttribute('data-imt-tr-only'), '1', `${tag}／${id}：字級 0 設在連結上`);
    }
  }
  if (tr) {
    // L3 A > svg + SPAN + B：藏兩個帶字的子元素、譯文接在後面（在連結裡）
    const t3 = assertClickable(env, byId(env, 'l3a'), `${tag}／L3`);
    assert.deepEqual(['l3s', 'l3b'].map((i) => byId(env, i).classList.contains('imt-lite-part-hidden')), [true, true]);
    assert.equal(byId(env, 'l3b').nextSibling, t3, 'L3：譯文接在最後一個帶字元素後面');
    assert.equal(byId(env, 'l3a').getAttribute('data-imt-tr-only'), null);
    // L5 LI > A[flex] > SPAN[block](字)（沒有圖示、原本整段藏）：藏 SPAN、譯文接在後面；LI 不設字級 0
    const t5 = assertClickable(env, byId(env, 'l5a'), `${tag}／L5`);
    assert.equal(byId(env, 'l5s').nextSibling, t5);
    assert.ok(byId(env, 'l5s').classList.contains('imt-lite-part-hidden'));
    assert.equal(byId(env, 'l5').getAttribute('data-imt-tr-only'), null, 'L5：LI 不設字級 0');
    // L6 P > A(字)（外掛式）：段落不整段藏
    assert.equal(byId(env, 'l6').classList.contains('imt-lite-src-hidden'), false, 'L6：段落不藏');
    assert.equal(nextTr(byId(env, 'l6')), null, 'L6：譯文不在段落後面');
    // L2 子清單照一般規則（單純 LI：字級 0）
    assert.equal(byId(env, 'l2c').getAttribute('data-imt-tr-only'), '1');
    assert.equal(byId(env, 'l2').getAttribute('data-imt-tr-only'), null, 'L2：外層 LI 不設字級 0');
  }
  // L4 A > svg + 字（字直接在連結上、連結裡有圖示）、L7 帶字的根裡有連結：做不到 → 雙語（什麼都不藏、譯文照舊在段落最後）
  for (const id of ['l4', 'l7']) {
    const li = byId(env, id);
    assert.equal(li.childNodes[li.childNodes.length - 1], trOf(li), `${tag}／${id}：譯文照舊在段落最後`);
    assert.equal(li.getAttribute('data-imt-tr-only'), null, `${tag}／${id}`);
    assert.equal([...li.descendants()].some((n) => n.classList.contains('imt-lite-part-hidden') || n.getAttribute('data-imt-tr-only') !== null), false, `${tag}／${id}：不藏`);
  }
  if (!tr) {
    assert.deepEqual(partHidden(env), [], `${tag}：雙語不藏`);
    assert.deepEqual(trOnlyEls(env), [], `${tag}：雙語沒有字級 0`);
    for (const id of ['l1', 'l2', 'l3', 'l5']) {
      const li = byId(env, id);
      const t = trOf(li);
      assert.ok(t, `${tag}／${id}：雙語照舊在段落裡`);
      if (id !== 'l2') assert.equal(li.childNodes[li.childNodes.length - 1], t, `${tag}／${id}：在段落最後`);
    }
    assert.ok(nextTr(byId(env, 'l6')), `${tag}／L6：雙語照舊接在段落後面`);
  }
}

test('0.9.7 連結硬條件：LI > svg + A(字)、LI > A(字) + UL、A > svg + SPAN + B、LI > A[flex] > SPAN(字)、P > A(字) 的譯文都在連結裡且點得到；A > svg + 字、根裡有連結的維持雙語；雙語不變；還原和觸發前完全相同', async () => {
  for (const displayMode of ['translation', 'dual']) {
    const env = makeEnv({ gmStore: paired(), page: linkRulePage });
    const before = pageSnap(env);
    await trigger(env, SETTINGS({ general: { displayMode } }));
    await answerAll(env);
    checkLinkRule(env, displayMode, displayMode);
    click(env);
    await settle(env);
    assert.equal(pageSnap(env), before, `${displayMode}：還原後和觸發前完全相同`);
    assert.deepEqual(env.by('web-error'), []);
  }
});

test('0.9.7 連結硬條件：僅譯文 → 雙語 → 僅譯文就地切換都對（切到雙語時連結沒有字級 0、沒有被藏的子元素）、不重送；還原零殘留', async () => {
  const env = makeEnv({ gmStore: paired(), page: linkRulePage });
  const before = pageSnap(env);
  await trigger(env, TR_ONLY);
  await answerAll(env);
  const n = env.syncs().length;
  checkLinkRule(env, 'translation', '僅譯文');
  await switchMode(env, 'dual');
  checkLinkRule(env, 'dual', '切到雙語');
  for (const id of ['l1a', 'l2a', 'l3a', 'l5a', 'l6a']) assert.equal(byId(env, id).getAttribute('data-imt-tr-only'), null, `${id}：切到雙語拿掉字級 0`);
  await switchMode(env, 'translation');
  checkLinkRule(env, 'translation', '切回僅譯文');
  assert.equal(env.syncs().length, n, '切換不送請求');
  click(env);
  await settle(env);
  assert.deepEqual(partHidden(env), []);
  assert.deepEqual(trOnlyEls(env), []);
  assert.equal(allTr(env).length, 0);
  assert.equal(pageSnap(env), before, '還原後和觸發前完全相同');
  assert.deepEqual(env.by('web-error'), []);
});

test('0.9.7 連結硬條件：字直接在連結上（連結字級 0）時網站把整個連結換成同文字的新連結 → 譯文跟到新連結裡、舊連結不留標記；不重送；還原零殘留', async () => {
  const env = makeEnv({ gmStore: paired(), page: linkRulePage });
  await trigger(env, TR_ONLY);
  await answerAll(env);
  const n = env.syncs().length;
  const li = byId(env, 'l1');
  const oldA = byId(env, 'l1a');
  assert.equal(oldA.getAttribute('data-imt-tr-only'), '1', '前提');
  const newA = env.h('a', { href: '/a' }, 'Download the latest manual');
  li.insertBefore(newA, oldA);
  oldA.remove();
  await settle(env);
  env.ioFire();
  await settle(env);
  assertClickable(env, newA, '換新後');
  assert.equal(newA.getAttribute('data-imt-tr-only'), '1');
  assert.equal(oldA.getAttribute('data-imt-tr-only'), null, '舊連結不留標記');
  assert.equal(allTr(env).filter((t) => within(t, li)).length, 1);
  assert.equal(env.syncs().length, n, '不重翻、不重送');
  click(env);
  await settle(env);
  assert.deepEqual(trOnlyEls(env), []);
  assert.deepEqual(partHidden(env), []);
  assert.equal(allTr(env).length, 0);
  assert.deepEqual(env.by('web-error'), []);
});

// ---------------------------------------------------------------------------
// 0.9.7 Codex 審查後
// ---------------------------------------------------------------------------

// 元素自己或祖先（到 body 為止）被藏：part-hidden／src-hidden／字級 0
const hiddenByUs = (env, n) => {
  for (let k = n; k && k !== env.dom.body; k = k.parentNode) {
    if (k.classList.contains('imt-lite-part-hidden') || k.classList.contains('imt-lite-src-hidden') || k.getAttribute('data-imt-tr-only') !== null) return true;
  }
  return false;
};

test('0.9.7 審查 #1：僅譯文時網站把只有字的連結換成「同樣文字＋圖示／輸入框」（文字沒變）→ 依當下內容重算藏法：新的圖示、輸入框不跟著藏；不重送', async () => {
  const page = (h, dom) => {
    dom.html.setAttribute('lang', 'en');
    dom.body.appendChild(h('main', {},
      h('p', { id: 'm1' }, h('a', { id: 'm1a', href: '/x' }, 'Track your delivery status')),
      h('p', { id: 'm2' }, h('a', { id: 'm2a', href: '/y' }, 'Choose the gift quantity'))));
  };
  const env = makeEnv({ gmStore: paired(), page });
  await trigger(env, TR_ONLY);
  await answerAll(env);
  const n = env.syncs().length;
  assert.equal(byId(env, 'm1a').getAttribute('data-imt-tr-only'), '1', '前提：字直接在連結上');
  const icon = env.h('svg', {}, env.h('path', {}));
  const input = env.h('input', { type: 'number' });
  const m1 = byId(env, 'm1');
  const m2 = byId(env, 'm2');
  m1.insertBefore(env.h('span', {}, 'Track your delivery status'), byId(env, 'm1a'));
  m1.insertBefore(icon, byId(env, 'm1a'));
  byId(env, 'm1a').remove();
  m2.insertBefore(env.h('span', {}, 'Choose the gift quantity'), byId(env, 'm2a'));
  m2.insertBefore(input, byId(env, 'm2a'));
  byId(env, 'm2a').remove();
  await settle(env);
  env.ioFire();
  await settle(env);
  assert.equal(hiddenByUs(env, icon), false, '新的圖示不藏');
  assert.equal(hiddenByUs(env, input), false, '新的輸入框不藏');
  for (const p of [m1, m2]) assert.equal(allTr(env).filter((t) => within(t, p) || t === p.nextSibling).length, 1, '譯文還在');
  assert.equal(env.syncs().length, n, '不重送');
  assert.deepEqual(env.by('web-error'), []);
});

test('0.9.7 審查 #2：帶字的根自己或裡面有可聚焦元素（tabindex ≥ 0）或互動角色（role=button 等）→ 不局部藏（雙語）；tabindex=-1 照常藏', async () => {
  const page = (h, dom) => {
    dom.html.setAttribute('lang', 'en');
    dom.body.appendChild(h('main', {}, h('ul', {},
      h('li', { id: 'r1' }, svg0(h), h('span', { id: 'r1s', role: 'button', tabindex: '0' }, 'Add to favourites')),
      h('li', { id: 'r2' }, svg0(h), h('span', { id: 'r2s' }, h('span', { tabindex: '0' }, 'Compare'), ' with similar items')),
      h('li', { id: 'r4' }, svg0(h), h('span', { id: 'r4s', role: 'switch' }, 'Notify me when available')),
      h('li', { id: 'r3' }, svg0(h), h('span', { id: 'r3s', tabindex: '-1' }, 'Shipping information')))));
  };
  const env = makeEnv({ gmStore: paired(), page });
  await trigger(env, TR_ONLY);
  await answerAll(env);
  for (const id of ['r1s', 'r2s', 'r4s']) assert.equal(byId(env, id).classList.contains('imt-lite-part-hidden'), false, `${id}：不藏`);
  for (const id of ['r1', 'r2', 'r4']) assert.ok(trOf(byId(env, id)), `${id}：雙語，譯文照舊在段落裡`);
  assert.ok(byId(env, 'r3s').classList.contains('imt-lite-part-hidden'), 'r3：tabindex=-1 照常藏');
  assert.deepEqual(env.by('web-error'), []);
});

test('0.9.7 審查 #3：字直接在連結上、連結的內距或最小寬高用 em 設（字級 0 會縮成 0）→ 不設字級 0、維持雙語；用 px 設的照常放進連結', async () => {
  const page = (h, dom) => {
    dom.html.setAttribute('lang', 'en');
    dom.body.appendChild(h('main', {},
      h('p', { id: 'e1' }, h('a', { id: 'e1a', href: '/a', css: { paddingLeft: '1em', paddingRight: '1em' } }, 'View all new arrivals')),
      h('p', { id: 'e3' }, h('a', { id: 'e3a', href: '/c', css: { minHeight: '2.5em' } }, 'Open the store locator')),
      h('p', { id: 'e2' }, h('a', { id: 'e2a', href: '/b', css: { paddingLeft: '8px', minHeight: '40px' } }, 'View all best sellers'))));
  };
  const env = makeEnv({ gmStore: paired(), page });
  const before = pageSnap(env);
  await trigger(env, TR_ONLY);
  await answerAll(env);
  for (const id of ['e1', 'e3']) {
    const a = byId(env, `${id}a`);
    assert.equal(a.getAttribute('data-imt-tr-only'), null, `${id}：連結不設字級 0`);
    assert.equal(env.ctx.getComputedStyle(a)[id === 'e1' ? 'paddingLeft' : 'minHeight'], id === 'e1' ? '16px' : '40px', `${id}：點擊範圍不變`);
    assert.ok(nextTr(byId(env, id)), `${id}：雙語，譯文照舊接在段落後面`);
    assert.equal(byId(env, id).classList.contains('imt-lite-src-hidden'), false);
  }
  assertClickable(env, byId(env, 'e2a'), 'e2');
  assert.equal(byId(env, 'e2a').getAttribute('data-imt-tr-only'), '1', 'e2：px 的照常');
  click(env);
  await settle(env);
  assert.equal(pageSnap(env), before, '還原後和觸發前完全相同');
  assert.deepEqual(env.by('web-error'), []);
});

test('0.9.7 審查 #4：網站把藏著的行內帶字元素換成同文字、樣式不同的區塊元素 → 同一個譯文節點搬過去並依新的元素重算 display／字級／粗細／字色；不重送', async () => {
  const page = (h, dom) => {
    dom.html.setAttribute('lang', 'en');
    dom.body.appendChild(h('main', {}, h('ul', {},
      h('li', { id: 'w1' }, h('a', { id: 'w1a', href: '/x', css: { display: 'flex' } }, svg0(h),
        h('span', { id: 'w1s', css: { display: 'inline', fontSize: '13px', fontWeight: '400', color: 'rgb(150, 0, 0)' } }, 'Weekly deals and offers'))))));
  };
  const env = makeEnv({ gmStore: paired(), page });
  await trigger(env, TR_ONLY);
  await answerAll(env);
  const n = env.syncs().length;
  const old = byId(env, 'w1s');
  const t = old.nextSibling;
  assert.ok(isTr(t), '前提');
  assert.deepEqual([t.style.props.display, t.style.props['font-size'], t.style.props.color], ['inline', '13px', 'rgb(150, 0, 0)'], '前提');
  const next = env.h('div', { css: { display: 'block', fontSize: '20px', fontWeight: '700', color: 'rgb(0, 90, 0)' } }, 'Weekly deals and offers');
  byId(env, 'w1a').appendChild(next);
  old.remove();
  await settle(env);
  env.ioFire();
  await settle(env);
  assert.ok(next.classList.contains('imt-lite-part-hidden'), '新的元素藏起來');
  assert.equal(next.nextSibling, t, '同一個譯文節點');
  assert.deepEqual([t.style.props.display, t.style.props['font-size'], t.style.props['font-weight'], t.style.props.color],
    ['block', '20px', '700', 'rgb(0, 90, 0)'], '依新的元素重算');
  assert.equal(t.style.props['margin-top'], '0');
  assert.equal(env.syncs().length, n, '不重送');
  assert.deepEqual(env.by('web-error'), []);
});

// ---------------------------------------------------------------------------
// 0.9.7 Codex 驗收後（變形）
// ---------------------------------------------------------------------------

test('0.9.7 驗收 #1：原本整段藏的段落（字直接在段落上＋連結），網站把連結換成同文字＋圖示／輸入框 → 重新評估藏法：新的圖示、輸入框不跟著藏；沿用現有譯文、不重送', async () => {
  const page = (h, dom) => {
    dom.html.setAttribute('lang', 'en');
    dom.body.appendChild(h('main', {},
      h('p', { id: 'z1' }, 'Please read our ', h('a', { id: 'z1a', href: '/r' }, 'return policy')),
      h('p', { id: 'z2' }, 'Please pick a ', h('a', { id: 'z2a', href: '/s' }, 'size option'))));
  };
  const env = makeEnv({ gmStore: paired(), page });
  await trigger(env, TR_ONLY);
  await answerAll(env);
  const n = env.syncs().length;
  const z1 = byId(env, 'z1');
  const z2 = byId(env, 'z2');
  assert.ok(z1.classList.contains('imt-lite-src-hidden'), '前提：整段藏');
  const icon = env.h('svg', {}, env.h('path', {}));
  const input = env.h('input', { type: 'text' });
  z1.insertBefore(env.h('span', {}, 'return policy'), byId(env, 'z1a'));
  z1.insertBefore(icon, byId(env, 'z1a'));
  byId(env, 'z1a').remove();
  z2.insertBefore(env.h('span', {}, 'size option'), byId(env, 'z2a'));
  z2.insertBefore(input, byId(env, 'z2a'));
  byId(env, 'z2a').remove();
  await settle(env);
  env.ioFire();
  await settle(env);
  assert.equal(hiddenByUs(env, icon), false, '新的圖示不藏');
  assert.equal(hiddenByUs(env, input), false, '新的輸入框不藏');
  for (const p of [z1, z2]) {
    assert.ok(nextTr(p), '譯文還在（雙語）');
    assert.equal(nextTr(p).textContent, `譯:${p === z1 ? 'Please read our return policy' : 'Please pick a size option'}`);
  }
  assert.equal(env.syncs().length, n, '不重送');
  assert.deepEqual(env.by('web-error'), []);
});

test('0.9.7 驗收 #3：連結有轉場時，試設字級 0 量內距不會讀到轉場起點的舊值（量的期間關掉轉場）；量完不留痕跡；字級 0 的樣式規則不永久關轉場', async () => {
  const page = (h, dom) => {
    dom.html.setAttribute('lang', 'en');
    dom.body.appendChild(h('main', {},
      h('p', { id: 't1' }, h('a', { id: 't1a', href: '/a', css: { paddingLeft: '1em', transition: 'padding 0.2s' } }, 'See every color option')),
      h('p', { id: 't2' }, h('a', { id: 't2a', href: '/b', css: { paddingLeft: '8px', transition: 'all 0.2s' } }, 'See every size option'))));
  };
  const env = makeEnv({ gmStore: paired(), page });
  const before = pageSnap(env);
  await trigger(env, TR_ONLY);
  await answerAll(env);
  const t1a = byId(env, 't1a');
  assert.equal(t1a.getAttribute('data-imt-tr-only'), null, 't1：em 內距＋轉場 → 不設字級 0');
  assert.ok(nextTr(byId(env, 't1')), 't1：雙語');
  assert.equal(t1a.style.props.transition, undefined, 't1：量完不留行內轉場');
  assert.equal(t1a.getAttribute('style'), null, 't1：不留 style 屬性');
  assert.equal(byId(env, 't2a').getAttribute('data-imt-tr-only'), '1', 't2：px 內距照常');
  assert.equal(byId(env, 't2a').style.props.transition, undefined, 't2：不留行內轉場');
  const css = env.dom.document.getElementById('imt-lite-web-style').textContent;
  assert.ok(css.split('\n').includes('[data-imt-tr-only]{font-size:0 !important;}'), css);
  assert.doesNotMatch(css, /transition/, '樣式表裡沒有永久的轉場覆寫');
  click(env);
  await settle(env);
  assert.equal(pageSnap(env), before, '還原後和觸發前完全相同');
  assert.deepEqual(env.by('web-error'), []);
});

test('0.9.7 驗收 #4：搬移譯文時先量新的帶字元素再插入（依兄弟位置的樣式，例如 :last-child，和第一次插入時量的一致）', async () => {
  const label = (h0, id) => h0('span', { id, css: { display: 'block', fontSize: '13px', lastChildFontSize: '20px' } }, 'Weekly deals and offers');
  const page = (h, dom) => {
    dom.html.setAttribute('lang', 'en');
    dom.body.appendChild(h('main', {}, h('ul', {},
      h('li', { id: 'v1' }, h('a', { id: 'v1a', href: '/x', css: { display: 'flex' } }, svg0(h), label(h, 'v1s'))))));
  };
  const env = makeEnv({ gmStore: paired(), page });
  await trigger(env, TR_ONLY);
  await answerAll(env);
  const old = byId(env, 'v1s');
  const t = old.nextSibling;
  assert.ok(isTr(t), '前提');
  assert.equal(t.style.props['font-size'], '20px', '前提：第一次插入時量的是插入前（帶字元素是最後一個子節點）');
  const next = label(env.h, 'v1n');
  byId(env, 'v1a').appendChild(next);   // 新的帶字元素在譯文後面、是最後一個子節點
  old.remove();
  await settle(env);
  env.ioFire();
  await settle(env);
  assert.equal(next.nextSibling, t, '同一個譯文節點搬到新元素後面');
  assert.equal(t.style.props['font-size'], '20px', '搬移時也是插入前量');
  assert.deepEqual(env.by('web-error'), []);
});

// ---------------------------------------------------------------------------
// 0.9.7 Codex 最後驗收後
// ---------------------------------------------------------------------------

// 段落相關的譯文（段落裡或緊接在段落後面）
const trsOf = (env, p) => allTr(env).filter((t) => within(t, p) || t === p.nextSibling);

test('0.9.7 終驗 #1：整段藏的段落（外掛式／內嵌式），網站把內容換成同文字的「連結（圖示＋帶字 SPAN）」或「只有字的連結」→ 舊的整段藏清乾淨、改成在連結裡藏；圖示看得到、譯文點得到；不重送', async () => {
  const page = (h, dom) => {
    dom.html.setAttribute('lang', 'en');
    dom.body.appendChild(h('main', {},
      h('p', { id: 'y1' }, 'Read the full buying guide'),
      h('ul', {}, h('li', { id: 'y2' }, 'Open your account settings')),
      h('p', { id: 'y4' }, 'Read our privacy policy')));
  };
  const env = makeEnv({ gmStore: paired(), page });
  const before = pageSnap(env);
  await trigger(env, TR_ONLY);
  await answerAll(env);
  const n = env.syncs().length;
  const [y1, y2, y4] = ['y1', 'y2', 'y4'].map((id) => byId(env, id));
  assert.ok(y1.classList.contains('imt-lite-src-hidden'), '前提：外掛式整段藏');
  assert.equal(y2.getAttribute('data-imt-tr-only'), '1', '前提：內嵌式整段藏');
  assert.ok(y4.classList.contains('imt-lite-src-hidden'), '前提');
  const swap = (p, a) => { const old = p.childNodes[0]; p.appendChild(a); old.remove(); };
  const icon1 = svg0(env.h);
  const s1 = env.h('span', {}, 'Read the full buying guide');
  const a1 = env.h('a', { href: '/g', css: { display: 'flex' } }, icon1, s1);
  const icon2 = svg0(env.h);
  const s2 = env.h('span', {}, 'Open your account settings');
  const a2 = env.h('a', { href: '/s', css: { display: 'flex' } }, icon2, s2);
  const a4 = env.h('a', { href: '/p' }, 'Read our privacy policy');
  swap(y1, a1);
  swap(y2, a2);
  swap(y4, a4);
  await settle(env);
  env.ioFire();
  await settle(env);
  assert.equal(y1.classList.contains('imt-lite-src-hidden'), false, 'y1：整段藏的 class 清掉');
  assert.equal(y2.getAttribute('data-imt-tr-only'), null, 'y2：段落的字級 0 清掉');
  assert.equal(y4.classList.contains('imt-lite-src-hidden'), false, 'y4：整段藏的 class 清掉');
  for (const [p, a, s, icon] of [[y1, a1, s1, icon1], [y2, a2, s2, icon2]]) {
    assert.equal(hiddenByUs(env, icon), false, `${p.id}：圖示看得到`);
    assert.ok(s.classList.contains('imt-lite-part-hidden'), `${p.id}：只藏帶字的 SPAN`);
    assert.equal(s.nextSibling, assertClickable(env, a, p.id), `${p.id}：譯文緊接在 SPAN 後面、點得到`);
    assert.equal(trsOf(env, p).length, 1, `${p.id}：只有一個譯文`);
  }
  assertClickable(env, a4, 'y4');
  assert.equal(a4.getAttribute('data-imt-tr-only'), '1', 'y4：字直接在連結上 → 連結字級 0');
  assert.equal(trsOf(env, y4).length, 1);
  assert.equal(env.syncs().length, n, '不重送');
  click(env);
  await settle(env);
  assert.deepEqual(partHidden(env), []);
  assert.deepEqual(trOnlyEls(env), []);
  assert.equal(env.dom.document.querySelectorAll('.imt-lite-src-hidden').length, 0);
  assert.equal(allTr(env).length, 0);
  assert.notEqual(pageSnap(env), before, '（網站自己換過內容，只比對沒有殘留）');
  assert.deepEqual(env.by('web-error'), []);
});

test('0.9.7 終驗 #1（反向）：局部藏的段落，網站把圖示拿掉（文字不變、變成可整段藏）→ 局部藏清乾淨、改成整段藏；不重送', async () => {
  const page = (h, dom) => {
    dom.html.setAttribute('lang', 'en');
    dom.body.appendChild(h('main', {}, h('ul', {}, h('li', { id: 'y3' }, h('span', { id: 'y3i' }, svg0(h)), h('span', { id: 'y3s' }, 'Shipping information details')))));
  };
  const env = makeEnv({ gmStore: paired(), page });
  await trigger(env, TR_ONLY);
  await answerAll(env);
  const n = env.syncs().length;
  const li = byId(env, 'y3');
  const s = byId(env, 'y3s');
  assert.ok(s.classList.contains('imt-lite-part-hidden'), '前提：局部藏');
  byId(env, 'y3i').remove();
  await settle(env);
  env.ioFire();
  await settle(env);
  assert.equal(s.classList.contains('imt-lite-part-hidden'), false, '局部藏的 class 清掉');
  assert.equal(li.getAttribute('data-imt-tr-only'), '1', '改成整段藏');
  assert.equal(trsOf(env, li).length, 1, '只有一個譯文');
  assert.equal(li.childNodes[li.childNodes.length - 1], trOf(li), '譯文在段落最後');
  assert.equal(trOf(li).style.props['margin-top'], undefined, '取代用的樣式不留');
  assert.equal(env.syncs().length, n, '不重送');
  assert.deepEqual(env.by('web-error'), []);
});

test('0.9.7 自查：整段藏的段落被網站用同樣文字整個重寫（譯文跟著被拿掉）→ 譯文用現有內容補回、不重送；不會留下「字級 0 卻沒有譯文」', async () => {
  const page = (h, dom) => {
    dom.html.setAttribute('lang', 'en');
    dom.body.appendChild(h('main', {}, h('ul', {}, h('li', { id: 'k1' }, 'Members save ten percent today')),
      h('p', { id: 'k2' }, 'Orders over fifty dollars ship free')));
  };
  const env = makeEnv({ gmStore: paired(), page });
  await trigger(env, TR_ONLY);
  await answerAll(env);
  const n = env.syncs().length;
  const li = byId(env, 'k1');
  const p = byId(env, 'k2');
  assert.equal(li.getAttribute('data-imt-tr-only'), '1', '前提：內嵌式整段藏');
  assert.ok(p.classList.contains('imt-lite-src-hidden'), '前提：外掛式整段藏');
  li.textContent = 'Members save ten percent today';   // 連同裡面的譯文一起換掉
  p.textContent = 'Orders over fifty dollars ship free';
  await settle(env);
  env.ioFire();
  await settle(env);
  assert.equal(li.getAttribute('data-imt-tr-only'), '1', 'k1：照舊整段藏');
  assert.ok(trOf(li), 'k1：譯文補回段落裡');
  assert.equal(trOf(li).textContent, '譯:Members save ten percent today');
  assert.equal(trsOf(env, li).length, 1);
  assert.ok(nextTr(p), 'k2：外掛式譯文還在段落後面');
  assert.equal(trsOf(env, p).length, 1);
  assert.equal(env.syncs().length, n, '不重送');
  assert.deepEqual(env.by('web-error'), []);
});

test('0.9.7 終驗 #3：不永久關網站的轉場——固定 px 內距、有底色轉場的連結翻譯後轉場仍在；整段藏的段落正式套用字級 0 時不播縮小動畫（套用那一刻關轉場），套用後轉場恢復；都不留 style 痕跡', async () => {
  const page = (h, dom) => {
    dom.html.setAttribute('lang', 'en');
    dom.body.appendChild(h('main', {},
      h('p', { id: 'u1' }, h('a', { id: 'u1a', href: '/a', css: { paddingLeft: '12px', transition: 'background-color 0.2s' } }, 'Browse the spring collection')),
      h('ul', {}, h('li', { id: 'u2', css: { paddingLeft: '1em', transition: 'padding 0.2s' } }, 'Free returns within thirty days'))));
  };
  const env = makeEnv({ gmStore: paired(), page });
  const before = pageSnap(env);
  await trigger(env, TR_ONLY);
  await answerAll(env);
  const css = env.dom.document.getElementById('imt-lite-web-style').textContent;
  assert.doesNotMatch(css, /transition/, '樣式表裡沒有永久的轉場覆寫');
  const a = byId(env, 'u1a');
  assert.equal(a.getAttribute('data-imt-tr-only'), '1', 'u1：前提：連結字級 0');
  assert.equal(env.ctx.getComputedStyle(a).transition, 'background-color 0.2s', 'u1：轉場仍在');
  const li = byId(env, 'u2');
  assert.equal(li.getAttribute('data-imt-tr-only'), '1', 'u2：前提：整段藏（內嵌式）');
  assert.equal(env.ctx.getComputedStyle(li).paddingLeft, '0px', 'u2：套用時沒有播縮小動畫（直接是新值）');
  assert.equal(env.ctx.getComputedStyle(li).transition, 'padding 0.2s', 'u2：套用後轉場恢復');
  for (const el of [a, li]) {
    assert.equal(el.style.props.transition, undefined, `${el.id}：不留行內轉場`);
    assert.equal(el.getAttribute('style'), null, `${el.id}：不留 style 屬性`);
  }
  // 切到雙語再切回來：同樣不留痕跡
  await switchMode(env, 'dual');
  await switchMode(env, 'translation');
  assert.equal(env.ctx.getComputedStyle(li).paddingLeft, '0px', 'u2：再套用一次也沒有動畫');
  for (const el of [a, li]) assert.equal(el.style.props.transition, undefined, `${el.id}：切換後不留行內轉場`);
  click(env);
  await settle(env);
  assert.equal(pageSnap(env), before, '還原後和觸發前完全相同');
  assert.deepEqual(env.by('web-error'), []);
});

// ---------------------------------------------------------------------------
// 0.9.8：SUMMARY 的字直接在自己身上、marker（三角形）不會顯示時，和「字直接在連結上」一樣設字級 0、譯文放進 SUMMARY；
// 試設前後內距、最小寬高、底下所有 svg／img 的寬高有變就維持雙語；marker 會顯示的維持雙語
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
// 僅譯文時 SUMMARY 走字級 0：SUMMARY 自己設字級 0、譯文是它的直接子節點並用 important 還原成實際字級；圖示那層沒被動到
function assertSummaryTrOnly(env, id, at) {
  const s = byId(env, id);
  assert.equal(s.getAttribute('data-imt-tr-only'), '1', `${at}：SUMMARY 字級 0`);
  const t = trOf(s);
  assert.ok(t, `${at}：譯文是 SUMMARY 的直接子節點`);
  assert.ok(t.textContent.startsWith(`譯:Menu section ${id} items`), t.textContent);
  assert.equal(t.style.prio['font-size'], 'important', `${at}：譯文還原字級`);
  assert.notEqual(parseFloat(t.style.props['font-size']), 0);
  assert.equal(s.classList.contains('imt-lite-src-hidden'), false);
  assert.equal(byId(env, `${id}i`).classList.contains('imt-lite-part-hidden'), false, `${at}：圖示那層不加標記`);
  assert.equal(s.getAttribute('style'), null, `${at}：不留 style 屬性`);
  assert.equal(allTr(env).filter((x) => within(x, s)).length, 1);
}
function assertSummaryDual(env, id, at) {
  const s = byId(env, id);
  assert.equal(s.getAttribute('data-imt-tr-only'), null, `${at}：SUMMARY 不設字級 0`);
  assert.ok(trOf(s), `${at}：雙語，譯文照舊在 SUMMARY 裡`);
  assert.equal([...s.descendants()].some((n) => n.classList.contains('imt-lite-part-hidden')), false, `${at}：不藏`);
  assert.equal(s.getAttribute('style'), null, `${at}：不留 style 屬性`);
  assert.equal(s.style.props.transition, undefined, `${at}：不留行內轉場`);
}

test('0.9.8 頁首選單 SUMMARY（字直接在 SUMMARY 上、marker 不顯示、旁邊 display:none 的 svg）：僅譯文設字級 0、譯文放進 SUMMARY；svg 尺寸不變；雙語不變；展開／收合不影響；還原和觸發前完全相同', async () => {
  for (const displayMode of ['translation', 'dual']) {
    const env = makeEnv({ gmStore: paired(), page: headerPage(...['m1', 'm2', 'm3'].map((id) => (h) => capSummary(h, id))) });
    const before = pageSnap(env);
    await trigger(env, ALL_SCOPE(displayMode));
    await answerAll(env);
    const n = env.syncs().length;
    for (const id of ['m1', 'm2', 'm3']) {
      if (displayMode === 'translation') assertSummaryTrOnly(env, id, `${displayMode}／${id}`);
      else {
        assertSummaryDual(env, id, `${displayMode}／${id}`);
        const s = byId(env, id);
        assert.equal(s.childNodes[s.childNodes.length - 1], trOf(s), '雙語：照舊在 SUMMARY 最後');
      }
      assert.equal(env.ctx.getComputedStyle(byId(env, `${id}v`)).width, '16px', `${displayMode}／${id}：svg 尺寸不變`);
    }
    // 展開／收合（open 屬性切換）：譯文與藏法不變、不重送
    const t1 = trOf(byId(env, 'm1'));
    byId(env, 'm1d').setAttribute('open', '');
    await settle(env);
    env.ioFire();
    await settle(env);
    assert.equal(trOf(byId(env, 'm1')), t1, `${displayMode}：展開後譯文節點不變`);
    assert.equal(byId(env, 'm1').getAttribute('data-imt-tr-only'), displayMode === 'translation' ? '1' : null);
    byId(env, 'm1d').removeAttribute('open');
    await settle(env);
    env.ioFire();
    await settle(env);
    assert.equal(trOf(byId(env, 'm1')), t1, `${displayMode}：收合後譯文節點不變`);
    assert.equal(env.syncs().length, n, '展開／收合不重送');
    click(env);
    await settle(env);
    assert.equal(pageSnap(env), before, `${displayMode}：還原後和觸發前完全相同`);
    assert.deepEqual(env.by('web-error'), []);
  }
});

test('0.9.8 SUMMARY 字級 0 會壓扁東西時維持雙語：底下 svg 用 em 定尺寸（含 display:none 的）、SUMMARY 內距或最小高度用 em；裡面有不翻譯的字或連結也維持雙語；都不留痕跡', async () => {
  const page = headerPage(
    (h) => capSummary(h, 'q1', { svgCss: { width: '1em', height: '1em' } }),
    (h) => capSummary(h, 'q2', { summaryCss: { paddingLeft: '1.5em' } }),
    (h) => capSummary(h, 'q3', { summaryCss: { minHeight: '3em' } }),
    (h) => capSummary(h, 'q4', { extra: [h('span', { class: 'notranslate' }, ' BrandX')] }),
    (h) => capSummary(h, 'q5', { extra: [' ', h('a', { href: '/all' }, 'see all')] }),
    (h) => capSummary(h, 'q6'));
  const env = makeEnv({ gmStore: paired(), page });
  const before = pageSnap(env);
  await trigger(env, ALL_SCOPE('translation'));
  await answerAll(env);
  for (const id of ['q1', 'q2', 'q3', 'q4', 'q5']) assertSummaryDual(env, id, id);
  assert.equal(env.ctx.getComputedStyle(byId(env, 'q1v')).width, '16px', 'q1：em 的 svg 沒被壓扁');
  assertSummaryTrOnly(env, 'q6', 'q6（對照：px 的照常）');
  click(env);
  await settle(env);
  assert.equal(pageSnap(env), before, '還原後和觸發前完全相同');
  assert.deepEqual(env.by('web-error'), []);
});

test('0.9.8 SUMMARY 的 marker 會顯示（list-item＋非 none 的 list-style-type＋::marker 有內容）時維持雙語；display 不是 list-item、或 ::marker 內容為空時照常設字級 0', async () => {
  const page = headerPage(
    (h) => capSummary(h, 'k1', { summaryCss: { listStyleType: 'disclosure-closed' } }),
    (h) => capSummary(h, 'k2', { summaryCss: { listStyleType: 'disclosure-closed' }, pseudo: { '::marker': 'normal' } }),
    (h) => capSummary(h, 'k3', { summaryCss: { display: 'block', listStyleType: 'disclosure-closed' } }),
    (h) => capSummary(h, 'k4', { summaryCss: { listStyleType: 'disclosure-closed' }, pseudo: { '::marker': '""' } }),
    (h) => capSummary(h, 'k5', { summaryCss: { display: 'flex', listStyleType: '' } }));
  const env = makeEnv({ gmStore: paired(), page });
  await trigger(env, ALL_SCOPE('translation'));
  await answerAll(env);
  for (const id of ['k1', 'k2']) assertSummaryDual(env, id, `${id}：marker 看得到`);
  for (const id of ['k3', 'k4', 'k5']) assertSummaryTrOnly(env, id, `${id}：marker 不會顯示`);
  assert.deepEqual(env.by('web-error'), []);
});

test('0.9.8 SUMMARY：僅譯文 → 雙語 → 僅譯文就地切換都對、不重送；還原零殘留', async () => {
  const env = makeEnv({ gmStore: paired(), page: headerPage((h) => capSummary(h, 'w1'), (h) => capSummary(h, 'w2', { svgCss: { width: '1em', height: '1em' } })) });
  const before = pageSnap(env);
  await trigger(env, ALL_SCOPE('translation'));
  await answerAll(env);
  const n = env.syncs().length;
  assertSummaryTrOnly(env, 'w1', '僅譯文');
  assertSummaryDual(env, 'w2', '僅譯文（em svg）');
  await switchMode(env, 'dual', { scope: 'all' });
  assert.equal(env.by('web-restore').length, 0, '前提：只換顯示方式、沒有重新開始');
  for (const id of ['w1', 'w2']) assertSummaryDual(env, id, `切到雙語／${id}`);
  assert.deepEqual(trOnlyEls(env), []);
  await switchMode(env, 'translation', { scope: 'all' });
  assertSummaryTrOnly(env, 'w1', '切回僅譯文');
  assertSummaryDual(env, 'w2', '切回僅譯文（em svg）');
  assert.equal(env.syncs().length, n, '切換不送請求');
  click(env);
  await settle(env);
  assert.deepEqual(trOnlyEls(env), []);
  assert.deepEqual(partHidden(env), []);
  assert.equal(allTr(env).length, 0);
  assert.equal(pageSnap(env), before, '還原後和觸發前完全相同');
  assert.deepEqual(env.by('web-error'), []);
});

// ---------------------------------------------------------------------------
// 0.9.8 Codex 審查後
// ---------------------------------------------------------------------------

test('0.9.8 審查 #1：字級 0 時有帶字的子孫自己用 px 定字級（字級 0 藏不掉）→ SUMMARY 維持雙語；沒自己定字級的照常；連結裡的這種子元素本來就另外藏（照常放進連結）', async () => {
  const page = (h, dom) => {
    dom.html.setAttribute('lang', 'en');
    dom.body.appendChild(h('header', {},
      capSummary(h, 'f1', { extra: [h('strong', { id: 'f1s', css: { fontSize: '14px' } }, ' settings panel')] }),
      capSummary(h, 'f3', { extra: [h('span', {}, h('strong', { css: { fontSize: '14px' } }, ' deep entry'))] }),
      capSummary(h, 'f2', { extra: [h('strong', {}, ' settings panel')] })));
    dom.body.appendChild(h('main', {}, h('p', { id: 'f4' }, h('a', { id: 'f4a', href: '/x' }, 'Account ', h('strong', { id: 'f4s', css: { fontSize: '14px' } }, 'settings page')))));
  };
  const env = makeEnv({ gmStore: paired(), page });
  const before = pageSnap(env);
  await trigger(env, ALL_SCOPE('translation'));
  await answerAll(env);
  assertSummaryDual(env, 'f1', 'f1：子元素自己 14px');
  assertSummaryDual(env, 'f3', 'f3：孫元素自己 14px');
  assertSummaryTrOnly(env, 'f2', 'f2：子元素沒自己定字級（繼承 0）');
  assert.equal(env.ctx.getComputedStyle(byId(env, 'f1s')).fontSize, '14px', '前提：f1 的子元素字級不受影響');
  const a = byId(env, 'f4a');
  assertClickable(env, a, 'f4');
  assert.equal(a.getAttribute('data-imt-tr-only'), '1', 'f4：連結照常字級 0');
  assert.ok(byId(env, 'f4s').classList.contains('imt-lite-part-hidden'), 'f4：自己定字級的子元素另外藏');
  click(env);
  await settle(env);
  assert.equal(pageSnap(env), before, '還原後和觸發前完全相同');
  assert.deepEqual(env.by('web-error'), []);
});

test('0.9.8 審查 #2：SUMMARY 自己（或底下）用 ::before／::after、背景圖畫箭頭 → 維持雙語（字級 0 會讓它消失）', async () => {
  const page = headerPage(
    (h) => capSummary(h, 'c1', { pseudo: { '::after': '"▸"' } }),
    (h) => capSummary(h, 'c2', { pseudo: { '::before': '"›"' } }),
    (h) => capSummary(h, 'c3', { summaryCss: { backgroundImage: 'url("arrow.svg")' } }),
    (h) => capSummary(h, 'c4'));
  const env = makeEnv({ gmStore: paired(), page });
  await trigger(env, ALL_SCOPE('translation'));
  await answerAll(env);
  for (const id of ['c1', 'c2', 'c3']) assertSummaryDual(env, id, id);
  assertSummaryTrOnly(env, 'c4', 'c4（對照）');
  assert.deepEqual(env.by('web-error'), []);
});

test('0.9.8 審查 #3：list-style-type:none 但 ::marker 明確給內容、或有 list-style-image → marker 會顯示 → 維持雙語；content 為 normal 且 none、沒有圖片的照常', async () => {
  const page = headerPage(
    (h) => capSummary(h, 'n1', { pseudo: { '::marker': '"▸"' } }),
    (h) => capSummary(h, 'n2', { summaryCss: { listStyleImage: 'url("tri.png")' } }),
    (h) => capSummary(h, 'n3'));
  const env = makeEnv({ gmStore: paired(), page });
  await trigger(env, ALL_SCOPE('translation'));
  await answerAll(env);
  assertSummaryDual(env, 'n1', 'n1：::marker 明確內容');
  assertSummaryDual(env, 'n2', 'n2：list-style-image');
  assertSummaryTrOnly(env, 'n3', 'n3（對照）');
  assert.deepEqual(env.by('web-error'), []);
});

test('0.9.8 審查 #4：展開（toggle）後才用 em 定尺寸的 svg：展開時重新評估 → 維持雙語、svg 不被壓扁；收合後又回到字級 0；沿用現有譯文、不重送；還原零殘留', async () => {
  const env = makeEnv({ gmStore: paired(), page: headerPage((h) => capSummary(h, 'g1', { svgCss: { width: '16px', height: '16px', openWidth: '1em', openHeight: '1em' } })) });
  const before = pageSnap(env);
  await trigger(env, ALL_SCOPE('translation'));
  await answerAll(env);
  const n = env.syncs().length;
  const d = byId(env, 'g1d');
  const svg = byId(env, 'g1v');
  assertSummaryTrOnly(env, 'g1', '收合時');
  const toggle = async (open) => {
    if (open) d.setAttribute('open', ''); else d.removeAttribute('open');
    env.dom.document.fire('toggle', { target: d });   // toggle 不冒泡：在 document 的捕獲階段接得到
    await settle(env);
  };
  await toggle(true);
  assertSummaryDual(env, 'g1', '展開後');
  assert.equal(env.ctx.getComputedStyle(svg).width, '16px', '展開後 svg 沒被壓扁（1em＝16px）');
  await toggle(false);
  assertSummaryTrOnly(env, 'g1', '收合後');
  assert.equal(env.syncs().length, n, '不重送');
  click(env);
  await settle(env);
  assert.equal(pageSnap(env), before, '還原後和觸發前完全相同');
  assert.deepEqual(env.by('web-error'), []);
});

// ---------------------------------------------------------------------------
// 0.9.8 Codex 驗收後
// ---------------------------------------------------------------------------

const fireToggle = async (env, d, open) => {
  if (open) d.setAttribute('open', ''); else d.removeAttribute('open');
  env.dom.document.fire('toggle', { target: d });
  await settle(env);
};
const toggleListeners = (env) => (env.dom.document.listeners.toggle || []).length;

test('0.9.8 驗收 A：翻譯因後續請求失敗停下（halt）後，頁面上已完成的 SUMMARY 仍是字級 0 → 展開／收合照樣重新評估（em 圖示不被壓扁）；只有還原原文才拿掉這個監聽', async () => {
  const page = (h, dom) => {
    dom.html.setAttribute('lang', 'en');
    dom.body.appendChild(h('header', {}, capSummary(h, 'h1', { svgCss: { width: '16px', height: '16px', openWidth: '1em', openHeight: '1em' } })));
    const main = h('main', {});
    for (let i = 0; i < 30; i++) main.appendChild(h('p', {}, `Short paragraph number ${i} here`));
    dom.body.appendChild(main);
  };
  const env = makeEnv({ gmStore: paired(), page });
  await trigger(env, ALL_SCOPE('translation'), 'key');
  const [a, b] = env.live();
  assert.ok(itemsOf(a).includes('Menu section h1 items'), `前提：第一批含 SUMMARY：${JSON.stringify(itemsOf(a))}`);
  reply(a, 200, echo(a));
  await settle(env);
  reply(b, 403, { error: { code: 'FORBIDDEN', message: 'x' } });
  await settle(env);
  assert.deepEqual(env.by('web-stop').map((d) => d.reason), ['auth'], '前提：已停下');
  assertSummaryTrOnly(env, 'h1', '停下後');
  assert.ok(toggleListeners(env) > 0, '停下後 toggle 監聽還在');
  const n = env.syncs().length;
  await fireToggle(env, byId(env, 'h1d'), true);
  assertSummaryDual(env, 'h1', '停下後展開');
  assert.equal(env.ctx.getComputedStyle(byId(env, 'h1v')).width, '16px', 'em 圖示沒被壓扁');
  await fireToggle(env, byId(env, 'h1d'), false);
  assertSummaryTrOnly(env, 'h1', '停下後收合');
  assert.equal(env.syncs().length, n, '不重送');
  click(env);   // 停下的頁面再點一下＝還原
  await settle(env);
  assert.equal(toggleListeners(env), 0, '還原原文後拿掉 toggle 監聽');
  assert.deepEqual(trOnlyEls(env), []);
  assert.equal(allTr(env).length, 0);
});

test('0.9.8 驗收 B：展開／收合後藏法沒變 → 不重建譯文節點（SUMMARY 與 details 裡的段落都保留原節點）；試設不留痕跡', async () => {
  const env = makeEnv({ gmStore: paired(), page: headerPage((h) => capSummary(h, 'p1')) });
  await trigger(env, ALL_SCOPE('translation'));
  await answerAll(env);
  const s = byId(env, 'p1');
  const d = byId(env, 'p1d');
  const li = d.querySelector('li');
  assertSummaryTrOnly(env, 'p1', '前提');
  assert.equal(li.getAttribute('data-imt-tr-only'), '1', '前提：details 裡的 LI 整段藏');
  const ts = trOf(s);
  const tl = trOf(li);
  for (const open of [true, false, true]) {
    await fireToggle(env, d, open);
    assert.equal(trOf(s), ts, `${open ? '展開' : '收合'}後 SUMMARY 的譯文節點不變`);
    assert.equal(trOf(li), tl, `${open ? '展開' : '收合'}後 LI 的譯文節點不變`);
    assertSummaryTrOnly(env, 'p1', open ? '展開後' : '收合後');
    assert.equal(li.getAttribute('data-imt-tr-only'), '1');
  }
  assert.deepEqual(env.by('web-error'), []);
});

// ---------------------------------------------------------------------------
// 0.9.9：維基百科（MediaWiki）
// ---------------------------------------------------------------------------

test('0.9.9 不會呈現的元素（STYLE、LINK、SCRIPT、META、TEMPLATE、NOSCRIPT）跳過但不算 mixed：引用模板插的 <style>／<link> 不讓段落維持雙語；一般 display:none 的元素照舊雙語；雙語不變', async () => {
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
    assert.ok(sentTexts(env).includes('Signboards are boards used for display[1] in many shops.'), JSON.stringify(sentTexts(env)));
    await answerAll(env);
    const wk1 = byId(env, 'wk1');
    assert.equal(wk1.classList.contains('imt-lite-src-hidden'), displayMode === 'translation', `${displayMode}：wk1 僅譯文整段藏`);
    assert.ok(nextTr(wk1), `${displayMode}：wk1 譯文接在段落後面`);
    assert.equal(byId(env, 'wk2').classList.contains('imt-lite-src-hidden'), false, `${displayMode}：wk2 有一般 display:none 的元素 → 照舊雙語`);
    click(env);
    await settle(env);
    assert.equal(pageSnap(env), before, `${displayMode}：還原後和觸發前完全相同`);
    assert.deepEqual(env.by('web-error'), []);
  }
});

test('0.9.9 標題整段藏（外掛式）時譯文沿用原文的計算後 display（inline 的 H2＋旁邊的 [編輯] 仍同一行）；block 的照舊；雙語不改', async () => {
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
    await trigger(env, SETTINGS({ general: { displayMode } }));
    await answerAll(env);
    for (const [id, disp] of [['hd1', 'inline'], ['hd2', 'inline-block'], ['hd3', 'block']]) {
      const hd = byId(env, id);
      const t = nextTr(hd);
      assert.ok(t, `${displayMode}／${id}：外掛式譯文接在標題後面`);
      assert.equal(hd.classList.contains('imt-lite-src-hidden'), displayMode === 'translation');
      if (displayMode === 'translation' && disp !== 'block') {
        assert.equal(t.style.props.display, disp, `${id}：譯文 display 和原文一致`);
        assert.equal(t.style.prio.display, 'important');
        assert.equal(t.style.props['margin-top'], '0', `${id}：不留上邊距`);
      } else {
        assert.equal(t.style.props.display, undefined, `${displayMode}／${id}：不改 display`);
      }
    }
    assert.equal(nextTr(byId(env, 'hd1')).nextSibling, byId(env, 'ed1'), `${displayMode}：[編輯] 緊接在譯文後面（同一個父元素）`);
    click(env);
    await settle(env);
    assert.equal(pageSnap(env), before, `${displayMode}：還原後和觸發前完全相同`);
    assert.deepEqual(env.by('web-error'), []);
  }
});

test('0.9.9 審查 #1：原文的 display 在插入譯文之前量（依兄弟的樣式，例如 h2:has(+ .edit-link)，插入後就不成立）', async () => {
  const page = (h, dom) => {
    dom.html.setAttribute('lang', 'en');
    dom.body.appendChild(h('main', {}, h('div', {},
      h('h2', { id: 'hs1', css: { displayWhenNext: ['edit-link', 'inline'] } }, 'Signboard lighting history'),
      h('span', { class: 'edit-link' }, h('a', { href: '?edit' }, 'edit')))));
  };
  const env = makeEnv({ gmStore: paired(), page });
  await trigger(env, TR_ONLY);
  await answerAll(env);
  const t = nextTr(byId(env, 'hs1'));
  assert.ok(t, '前提：外掛式譯文');
  assert.equal(t.style.props.display, 'inline', '用插入前量到的 display');
  assert.deepEqual(env.by('web-error'), []);
});

test('0.9.9 審查 #2：STYLE 等只有計算後 display 是 none 才不算 mixed；頁面把 STYLE 顯示出來（display:block）的照舊算 mixed（維持雙語）；內容一律不收進翻譯文字', async () => {
  const page = (h, dom) => {
    dom.html.setAttribute('lang', 'en');
    dom.body.appendChild(h('main', {},
      h('p', { id: 'sv1' }, 'Try editing this rule ', h('style', { css: { display: 'block' } }, '.demo{color:red}'), ' to see the change.'),
      h('p', { id: 'sv2' }, 'Hidden rules do not count ', h('style', { css: { display: 'none' } }, '.x{color:blue}'), ' here.')));
  };
  const env = makeEnv({ gmStore: paired(), page });
  await trigger(env, TR_ONLY);
  const texts = sentTexts(env);
  assert.ok(texts.includes('Try editing this rule to see the change.'), JSON.stringify(texts));
  assert.equal(texts.some((s) => /color/.test(s)), false, 'STYLE 的內容不收');
  await answerAll(env);
  assert.equal(byId(env, 'sv1').classList.contains('imt-lite-src-hidden'), false, 'sv1：顯示出來的 STYLE → mixed、雙語');
  assert.ok(nextTr(byId(env, 'sv1')));
  assert.ok(byId(env, 'sv2').classList.contains('imt-lite-src-hidden'), 'sv2：看不到的 STYLE → 照常整段藏');
  assert.deepEqual(env.by('web-error'), []);
});
