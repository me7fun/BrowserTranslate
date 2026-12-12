'use strict';
// 瀏覽器段煙霧測試：在 vm 裡給假的 DOM／GM／計時器，跑「設定頁配對」與「Prime Video 攔字幕 → 翻譯 → 疊字幕 → 換集 → 出錯收尾」。
// 只驗流程走得通、狀態轉換與 console 診斷；真瀏覽器的版面與播放器行為由主對話驗。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const SOURCE = fs.readFileSync(path.join(__dirname, '..', 'userscript', 'translate.user.js'), 'utf8');

const SAMPLE = [
  '<?xml version="1.0" encoding="utf-8"?>',
  '<tt xmlns="http://www.w3.org/ns/ttml" ttp:version="2" xml:lang="jp">',
  '  <body><div>',
  '    <p begin="00:00:03.000" end="00:00:05.000">（テスト）<br/>こんにちは</p>',
  '    <p begin="00:00:06.000" end="00:00:07.500">二行目</p>',
  '  </div></body>',
  '</tt>',
].join('\n');

// ---------------------------------------------------------------------------
// 假 DOM（只實作腳本用到的部分）
// ---------------------------------------------------------------------------

function makeDom() {
  let mutationHook = () => {};
  class ClassList {
    constructor(el) { this.el = el; this.set = new Set(); }
    add(...c) { for (const x of c) this.set.add(x); this.el._attr('class'); }
    remove(...c) { for (const x of c) this.set.delete(x); this.el._attr('class'); }
    contains(c) { return this.set.has(c); }
    toString() { return [...this.set].join(' '); }
  }
  class Style {
    constructor() { this.props = {}; this.prio = {}; }
    setProperty(k, v, p) { this.props[k] = String(v); this.prio[k] = p || ''; }
    getPropertyValue(k) { return this.props[k] || ''; }
    removeProperty(k) { delete this.props[k]; delete this.prio[k]; }
  }
  class El {
    constructor(tag) {
      this.tagName = tag.toUpperCase();
      this.children = [];
      this.parentNode = null;
      this.attrs = {};
      this.style = new Style();
      this.classList = new ClassList(this);
      this.listeners = {};
      this._text = '';
      this.rect = { left: 0, top: 0, width: 0, height: 0 };
      this.clientLeft = 0;
      this.clientTop = 0;
      this.shadowRoot = null;
      this.host = null;
    }
    _attr(name) { mutationHook({ type: 'attributes', target: this, attributeName: name }); }
    get id() { return this.attrs.id || ''; }
    set id(v) { this.attrs.id = String(v); }
    get className() { return this.classList.toString(); }
    set className(v) { this.classList.set = new Set(String(v).split(/\s+/).filter(Boolean)); this._attr('class'); }
    setAttribute(k, v) { if (k === 'class') this.className = v; else this.attrs[k] = String(v); }
    getAttribute(k) { return k === 'class' ? this.className : (k in this.attrs ? this.attrs[k] : null); }
    appendChild(c) {
      if (c.parentNode) c.parentNode.removeChild(c);
      c.parentNode = this;
      this.children.push(c);
      mutationHook({ type: 'childList', target: this });
      return c;
    }
    removeChild(c) {
      const i = this.children.indexOf(c);
      if (i !== -1) { this.children.splice(i, 1); c.parentNode = null; mutationHook({ type: 'childList', target: this }); }
      return c;
    }
    remove() { if (this.parentNode) this.parentNode.removeChild(this); }
    replaceChildren(...cs) {
      for (const c of this.children) c.parentNode = null;
      this.children = [];
      for (const c of cs) this.appendChild(c);
    }
    get isConnected() {
      let n = this;
      while (n) {
        if (n.tagName === 'HTML' && n.isRoot) return true;
        n = n.parentNode || n.host;
      }
      return false;
    }
    get firstElementChild() { return this.children[0] || null; }
    set textContent(v) { this._text = String(v); for (const c of this.children) c.parentNode = null; this.children = []; }
    get textContent() { return this._text + this.children.map((c) => c.textContent).join(''); }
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
    // init 合併進事件物件（字幕可拖曳：button、detail、composedPath 等）
    dispatch(type, init = {}) { for (const fn of [...(this.listeners[type] || [])]) fn({ type, target: this, ...init }); }
    setPointerCapture(id) { (this.captures = this.captures || []).push(['set', id]); }
    releasePointerCapture(id) { (this.captures = this.captures || []).push(['release', id]); }
    getBoundingClientRect() { return { ...this.rect, right: this.rect.left + this.rect.width, bottom: this.rect.top + this.rect.height }; }
    matches(compound) {
      const m = compound.match(/^([a-z0-9]+)?(?:#([\w-]+))?((?:\.[\w-]+)*)(?:\[([\w-]+)="([^"]*)"\])?$/i);
      if (!m) throw new Error(`假 DOM 不支援的選擇器：${compound}`);
      if (m[1] && this.tagName !== m[1].toUpperCase()) return false;
      if (m[2] && this.id !== m[2]) return false;
      for (const c of (m[3] || '').split('.').filter(Boolean)) if (!this.classList.contains(c)) return false;
      if (m[4] && this.attrs[m[4]] !== m[5]) return false;
      return true;
    }
    *descendants() {
      for (const c of this.children) { yield c; yield* c.descendants(); }
    }
    querySelectorAll(sel) {
      const parts = sel.trim().split(/\s+/);
      const out = [];
      for (const el of this.descendants()) {
        if (!el.matches(parts[parts.length - 1])) continue;
        let k = parts.length - 2;
        let n = el.parentNode;
        while (k >= 0 && n) { if (n.matches && n.matches(parts[k])) k--; n = n.parentNode; }
        if (k < 0) out.push(el);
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
    documentElement: html, head, body, readyState: 'loading', title: '', listeners: {},
    createElement: (t) => new El(t),
    querySelector: (s) => html.querySelector(s),
    querySelectorAll: (s) => html.querySelectorAll(s),
    getElementById: (id) => [...html.descendants()].find((e) => e.id === id) || null,
    addEventListener(type, fn) { (this.listeners[type] = this.listeners[type] || []).push(fn); },
    removeEventListener(type, fn) { this.listeners[type] = (this.listeners[type] || []).filter((f) => f !== fn); },
  };
  return { El, html, head, body, document, setMutationHook: (fn) => { mutationHook = fn; } };
}

// 假計時器與畫格：測試手動推進
function makeClock() {
  let id = 1;
  const timers = new Map();
  const frames = new Map();
  return {
    timers, frames,
    setTimeout: (fn, ms) => { const h = id++; timers.set(h, { fn, ms }); return h; },
    clearTimeout: (h) => { timers.delete(h); },
    requestAnimationFrame: (fn) => { const h = id++; frames.set(h, fn); return h; },
    cancelAnimationFrame: (h) => { frames.delete(h); },
    // 只跑「目前已排定」且延遲 ≤ maxMs 的計時器（新排的留到下一輪）
    runTimers(maxMs = Infinity) {
      const list = [...timers.entries()].filter(([, t]) => t.ms <= maxMs);
      for (const [h] of list) timers.delete(h);
      for (const [, t] of list) t.fn();
      return list.length;
    },
    runFrames() {
      const list = [...frames.entries()];
      frames.clear();
      for (const [, fn] of list) fn(0);
      return list.length;
    },
    delays: () => [...timers.values()].map((t) => t.ms),
  };
}

const flush = () => new Promise((r) => setImmediate(r));

// quietAbort：abort() 只標記、不呼叫 onabort（模擬取消後底層仍遲到回呼 onload），測試可再對已取消的請求呼叫 reply()
// glossary：'auto'（預設）＝對照表請求在下一輪自動回 200（每個說話者一筆、譯名＝「譯」＋原名）；'manual'＝不自動回，由測試手動回；
//           'throw'＝對照表請求記下後同步拋例外（模擬 GM_xmlhttpRequest 送出時就失敗）
// gmInfo：模擬 Tampermonkey 提供的腳本資訊（沒給＝undefined）
// 載入器用的能力：
//   evalBlocked：這個頁面不准動態執行（new Function 丟 EvalError，相當於 CSP 沒有 unsafe-eval）
//   tt：模擬 YouTube 首頁的 Trusted Types（見 installTrustedTypes）——字串的 new Function／eval 丟 EvalError、
//       trustedTypes.createPolicy 可用、eval(TrustedScript) 照常求值；env.tt.policies 記下建了哪些政策（次數）
//   readyState：腳本啟動時的 document.readyState；env.fireLoad() 觸發 window 的 load 事件
//   gmThrow：{ get: [鍵…] | true, set: [鍵…] | true }，指定的 GM 儲存讀／寫丟例外
//   now：() => 毫秒，取代 Date.now（測背景更新的 10 分鐘節流）
//   fetchLocked：頁面的 fetch 換不掉（指定新值被忽略、不丟例外）
// 腳本和在 Tampermonkey 裡一樣包在函式裡執行：GM_* 與 unsafeWindow 是函式參數（閉包變數），不是全域；
// 所以覆蓋版（由 new Function 在全域範圍建立）只能靠載入器傳入的參數拿到它們。
// 載入器的 GET /userscript/latest 請求另外記在 env.updates（不混進 requests，既有測試照舊用 requests）。
// 字幕交件／取件（號碼牌）請求另外記在 env.tickets.reqs，由假伺服器 env.tickets 自動回應（見 makeTicketServer）：
//   tickets：'off'（預設）＝假伺服器不支援，兩個端點回 404（舊伺服器或 ticketMode 關著）→ 腳本退回同步送法，
//            既有測試因此照舊走 /translate/subtitles；'on'＝支援號碼牌。測試中途可改 env.tickets.mode。
const GM_PARAMS = ['GM_xmlhttpRequest', 'GM_getValue', 'GM_setValue', 'GM_registerMenuCommand', 'GM_info', 'unsafeWindow'];
const SUBMIT_PATH = '/translate/subtitles/submit';
const POLL_PATH = '/translate/subtitles/poll';
const TICKET_RE = /^[0-9a-f]{24}$/;

// 號碼牌端點的假伺服器（下一輪事件迴圈才回應，和真的一樣非同步）。
// - 交件：快取命中（同樣的 cues 翻過）→ 200 done＋X-Cache: HIT；否則 202 發號碼牌（pollWaitMs 1000），工作等測試 finish()。
// - 取件：有結果（done／不認得）或 waitMs 0 → 立刻回；否則掛著，直到 finish() 讓它有結果或 releasePolls()（等滿 waitMs）。
// - drop 的號碼牌之後回 unknown；記下收到的 drop／urgent 與每筆取件同時帶的號碼牌數。
// - 請求內容不合伺服器的欄位驗證 → 記進 invalid 並回 400（測試最後檢查 invalid 是空的）。
// - rejectToken：帶這個通行碼的請求回 401。paused：先不回（記在 parked），resume() 才處理。
function makeTicketServer(mode) {
  const ts = {
    mode, reqs: [], jobs: new Map(), cache: new Map(), held: [], dropped: [], promoted: [], invalid: [],
    maxTickets: 0, seq: 0, rejectToken: null, paused: false, parked: [], intercept: null,
  };
  const keyOf = (body) => JSON.stringify(body.cues);
  const translated = (body) => body.cues.map((c) => ({ id: c.id, text: `譯${c.id}` }));
  const isList = (v) => Array.isArray(v) && v.length <= 16 && v.every((x) => typeof x === 'string' && TICKET_RE.test(x));
  const ready = (t) => { const j = ts.jobs.get(t); return !j || j.state !== 'pending'; };
  function answerPoll(rec) {
    const results = rec.body.tickets.map((ticket) => {
      const j = ts.jobs.get(ticket);
      if (!j || j.state === 'dropped') return { ticket, status: 'unknown' };
      if (j.state === 'done') return { ticket, status: 'done', cues: j.cues, cached: false, ...(j.extra || {}) };   // extra：測試另外要帶的欄位（例如 engine）
      return { ticket, status: 'pending' };
    });
    reply(rec, 200, { results });
  }
  function invalid(rec, why) {
    ts.invalid.push(`${rec.path}: ${why}`);
    reply(rec, 400, { error: { code: 'INVALID_REQUEST', message: why } });
  }
  ts.handle = (rec) => {
    if (rec.aborted) return;
    if (ts.paused) { ts.parked.push(rec); return; }
    if (ts.intercept && ts.intercept(rec)) return;   // 測試自己處理這一筆（回 true）：例如只讓某一筆失敗或先不回

    if (ts.mode !== 'on') { reply(rec, 404, { error: { code: 'NOT_FOUND', message: '找不到這個網址' } }); return; }
    if (ts.rejectToken && rec.opts.headers['X-Token'] === ts.rejectToken) { reply(rec, 401, { error: { code: 'UNAUTHORIZED', message: 'x' } }); return; }
    const b = rec.body || {};
    if (b.drop !== undefined && !isList(b.drop)) { invalid(rec, 'drop'); return; }
    if (rec.path === SUBMIT_PATH) {
      if (b.urgent !== undefined && typeof b.urgent !== 'boolean') { invalid(rec, 'urgent'); return; }
      if (!Array.isArray(b.cues)) { invalid(rec, 'cues'); return; }
    } else {
      if (!isList(b.tickets) || b.tickets.length === 0) { invalid(rec, 'tickets'); return; }
      if (b.urgent !== undefined && !isList(b.urgent)) { invalid(rec, 'urgent'); return; }
      if (b.waitMs !== undefined && !(Number.isInteger(b.waitMs) && b.waitMs >= 0 && b.waitMs <= 3000)) { invalid(rec, 'waitMs'); return; }
    }
    for (const t of b.drop || []) {
      ts.dropped.push(t);
      const j = ts.jobs.get(t);
      if (j && j.state === 'pending') j.state = 'dropped';
    }
    if (rec.path === SUBMIT_PATH) {
      const { urgent, drop, ...body } = b;   // eslint-disable-line no-unused-vars
      const hit = ts.cache.get(keyOf(body));
      if (hit) { reply(rec, 200, { status: 'done', cues: hit }, 'X-Cache: HIT\r\n'); return; }
      const ticket = (++ts.seq).toString(16).padStart(24, '0');
      ts.jobs.set(ticket, { body, state: 'pending', cues: null, urgent: urgent === true });
      reply(rec, 202, { status: 'pending', ticket, pollWaitMs: 1000 });
      return;
    }
    for (const t of b.urgent || []) ts.promoted.push(t);
    ts.maxTickets = Math.max(ts.maxTickets, b.tickets.length);
    if (b.waitMs === 0 || b.tickets.some(ready)) answerPoll(rec);
    else ts.held.push(rec);
  };
  ts.pendingTickets = () => [...ts.jobs].filter(([, j]) => j.state === 'pending').map(([t]) => t);
  // 工作完成（寫進快取）；掛著的取件裡有這張的立刻回
  ts.finish = (...tickets) => {
    for (const t of tickets) {
      const j = ts.jobs.get(t);
      j.state = 'done';
      j.cues = translated(j.body);
      ts.cache.set(keyOf(j.body), j.cues);
    }
    const wake = ts.held.filter((rec) => rec.body.tickets.some(ready));
    ts.held = ts.held.filter((rec) => !wake.includes(rec));
    for (const rec of wake) if (!rec.aborted) answerPoll(rec);
  };
  ts.finishAll = () => ts.finish(...ts.pendingTickets());
  // 掛著的取件等滿 waitMs：照當下狀態回
  ts.releasePolls = () => {
    const list = ts.held;
    ts.held = [];
    for (const rec of list) if (!rec.aborted) answerPoll(rec);
  };
  ts.resume = () => {
    ts.paused = false;
    const list = ts.parked;
    ts.parked = [];
    for (const rec of list) ts.handle(rec);
  };
  ts.submits = () => ts.reqs.filter((r) => r.path === SUBMIT_PATH);
  ts.polls = () => ts.reqs.filter((r) => r.path === POLL_PATH);
  return ts;
}

// Trusted Types 的假環境（plans/imt-lite-loader-csp.md 的量測）：opts＝true 或
//   { block: false（字串的 new Function 照常可用＝直接開 /watch 那種）, policy: 'throw'（政策不准建）,
//     script: 'evalerror'（eval(TrustedScript) 也被擋）, onPolicy(ctx)（建政策當下呼叫：模擬外殼啟動之後頁面才動手腳）}。
// eval 換成假的：TrustedScript 在同一個環境裡當全域程式求值（和間接 eval 一樣回傳最後一個運算式的值）；字串一律 EvalError
function installTrustedTypes(ctx, opts, log) {
  const o = opts === true ? {} : opts;
  class TrustedScript {
    constructor(text) { this.text = text; }
    toString() { return this.text; }
  }
  ctx.trustedTypes = {
    createPolicy(name, rules) {
      log.policies.push(name);
      if (o.onPolicy) o.onPolicy(ctx);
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
  return o.block !== false;
}

function makeEnv({
  href, gmStore = {}, pageFetch, onRequest, navLang = 'zh-TW', quietAbort = false, glossary = 'auto', gmInfo,
  evalBlocked = false, readyState = 'loading', gmThrow = {}, now, fetchLocked = false, tickets = 'off', source = SOURCE, tt = null,
}) {
  const dom = makeDom();
  dom.document.readyState = readyState;
  const ticketServer = makeTicketServer(tickets);
  const clock = makeClock();
  const logs = [];
  const requests = [];
  const updates = [];
  const menu = [];
  const observers = [];
  const loc = new URL(href);
  const win = { fetch: pageFetch, listeners: {}, opened: [], promptAnswer: null };
  if (fetchLocked) Object.defineProperty(win, 'fetch', { get: () => pageFetch, set: () => {}, configurable: true });
  const throws = (op, k) => gmThrow[op] === true || (Array.isArray(gmThrow[op]) && gmThrow[op].includes(k));
  win.top = win;
  win.self = win;
  // capture：記下哪些監聽是捕獲階段（字幕可拖曳的監聽要在 window 捕獲階段）
  win.capture = new Map();
  win.addEventListener = (type, fn, opts) => {
    (win.listeners[type] = win.listeners[type] || []).push(fn);
    win.capture.set(fn, opts === true || !!(opts && opts.capture));
  };
  win.removeEventListener = (type, fn) => { win.listeners[type] = (win.listeners[type] || []).filter((f) => f !== fn); };
  win.open = (...a) => { win.opened.push(a); return null; };
  win.prompt = () => win.promptAnswer;
  class MO {
    constructor(cb) { this.cb = cb; this.target = null; this.opts = null; observers.push(this); }
    observe(target, opts) { this.target = target; this.opts = opts; }
    disconnect() { this.target = null; }
  }
  // 變動通知：照 observe 的範圍（attributes／childList、subtree）分派，非同步（和真的一樣在微任務）
  dom.setMutationHook((rec) => {
    for (const o of observers) {
      if (!o.target) continue;
      const t = o.target;
      const inScope = rec.target === t || (o.opts.subtree && isInside(rec.target, t === ctx.document ? dom.html : t));
      if (!inScope) continue;
      if (rec.type === 'attributes' && (!o.opts.attributes || (o.opts.attributeFilter && !o.opts.attributeFilter.includes(rec.attributeName)))) continue;
      if (rec.type === 'childList' && !o.opts.childList) continue;
      queueMicrotask(() => { if (o.target) o.cb([rec]); });
    }
  });
  function isInside(n, root) {
    while (n) { if (n === root) return true; n = n.parentNode; }
    return false;
  }
  class RO {
    constructor(cb) { this.cb = cb; observers.push(this); }
    observe() {}
    disconnect() {}
  }
  const ctx = {
    console: { info: (...a) => logs.push(a), log: () => {}, warn: () => {}, error: () => {} },
    performance, URL, Response, ReadableStream, TextDecoder, TextEncoder, Promise, Math, JSON,
    setTimeout: clock.setTimeout,
    clearTimeout: clock.clearTimeout,
    requestAnimationFrame: clock.requestAnimationFrame,
    cancelAnimationFrame: clock.cancelAnimationFrame,
    MutationObserver: MO,
    ResizeObserver: RO,
    location: { href, origin: loc.origin, protocol: loc.protocol, hostname: loc.hostname, pathname: loc.pathname },
    navigator: { language: navLang },
    document: dom.document,
    window: win,
    fetch: pageFetch,
    queueMicrotask,
  };
  if (now) ctx.Date = class extends Date { static now() { return now(); } };
  const gm = {
    GM_getValue: (k, d) => {
      if (throws('get', k)) throw new Error('storage read failed');
      return k in gmStore ? gmStore[k] : d;
    },
    GM_setValue: (k, v) => {
      if (throws('set', k)) throw new Error('storage write failed');
      gmStore[k] = v;
    },
    GM_registerMenuCommand: (label, fn) => { menu.push({ label, fn }); },
    GM_xmlhttpRequest: (opts) => {
      const rec = { opts, path: new URL(opts.url).pathname, aborted: false, body: opts.data ? JSON.parse(opts.data) : undefined };
      if (rec.path === '/userscript/latest') {
        updates.push(rec);
        return { abort: () => { rec.aborted = true; } };
      }
      if (rec.path === SUBMIT_PATH || rec.path === POLL_PATH) {
        ticketServer.reqs.push(rec);
        setImmediate(() => ticketServer.handle(rec));
        return { abort: () => { rec.aborted = true; if (opts.onabort && !quietAbort) opts.onabort({}); } };
      }
      requests.push(rec);
      if (glossary === 'throw' && rec.path === '/translate/glossary') throw new Error('dispatch failed');
      const ctl ={ abort: () => { rec.aborted = true; if (opts.onabort && !quietAbort) opts.onabort({}); } };
      if (onRequest) setImmediate(() => { if (!rec.aborted) onRequest(rec); });
      if (glossary === 'auto' && rec.path === '/translate/glossary') setImmediate(() => { if (!rec.aborted) reply(rec, 200, echoGlossary(rec), 'X-Cache: MISS\r\n'); });
      return ctl;
    },
  };
  const ttLog = { policies: [], evals: 0 };
  const ttBlocks = tt ? installTrustedTypes(ctx, tt, ttLog) : false;
  vm.createContext(ctx, evalBlocked || ttBlocks ? { codeGeneration: { strings: false } } : undefined);
  const run = vm.runInContext(`(function (${GM_PARAMS.join(', ')}) {\n${source}\n})`, ctx, { filename: 'translate.user.js' });
  run(gm.GM_xmlhttpRequest, gm.GM_getValue, gm.GM_setValue, gm.GM_registerMenuCommand, gmInfo, win);
  const diags = () => logs.filter((a) => a[0] === '[yakuru:diag]').map((a) => ({ t: a[1], event: a[2], data: JSON.parse(a[3]) }));
  const by = (e) => diags().filter((d) => d.event === e);
  const fireLoad = () => { for (const fn of [...(win.listeners.load || [])]) fn({ type: 'load' }); };
  return { ctx, win, dom, clock, logs, diags, by, requests, updates, menu, gmStore, fireLoad, tickets: ticketServer, tt: ttLog };
}

function reply(rec, status, json, headers = '') {
  rec.opts.onload({ status, responseText: JSON.stringify(json), responseHeaders: headers });
}

// 對照表請求的正常回應：每個說話者一筆、譯名＝「譯」＋原名
const echoGlossary = (rec) => ({ entries: rec.body.speakers.map((s) => ({ source: s, target: `譯${s}` })) });

const SETTINGS = (secret, patch = {}) => ({
  settings: {
    token: secret,
    general: { targetLang: 'zh-TW', uiLang: 'en', displayMode: 'dual', translationOrder: 'translation-first', disabledSites: [], ...(patch.general || {}) },
    subtitles: { primeVideo: true, skipIfTargetLang: true, offsetMs: 0, bottomPercent: 10,
      translation: { fontPercent: 100, color: '#ffffff', bgOpacity: 60 },
      source: { fontPercent: 80, color: '#d0d0d0', bgOpacity: 60 }, ...(patch.subtitles || {}) },
  },
  meta: {},
});

// 播放器：#dv-web-player > .atvwebplayersdk-video-surface > video（1600×900，影片 1440×1080 → 畫面 1200×900、左邊 200）
function buildPlayer(env, { title, readyState = 4 } = {}) {
  const { dom } = env;
  if (title) {
    const h1 = dom.document.createElement('h1');
    h1.setAttribute('data-automation-id', 'title');
    h1.textContent = title;
    dom.body.appendChild(h1);
  }
  const player = dom.document.createElement('div');
  player.id = 'dv-web-player';
  player.rect = { left: 0, top: 0, width: 1600, height: 900 };
  const surface = dom.document.createElement('div');
  surface.className = 'atvwebplayersdk-video-surface';
  surface.rect = { left: 0, top: 0, width: 1600, height: 900 };
  const video = dom.document.createElement('video');
  video.rect = { left: 0, top: 0, width: 1600, height: 900 };
  Object.assign(video, { currentTime: 0, paused: true, ended: false, seeking: false, readyState, videoWidth: 1440, videoHeight: 1080 });
  surface.appendChild(video);
  player.appendChild(surface);
  dom.body.appendChild(player);
  return { player, surface, video };
}

async function settle(env, rounds = 4) {
  for (let i = 0; i < rounds; i++) {
    await flush();
    env.clock.runFrames();
  }
}

function layerOf(env) {
  const host = env.dom.document.getElementById('yakuru-layer');
  return host ? { host, root: host.shadowRoot, stack: host.shadowRoot.querySelector('.stack'), toasts: host.shadowRoot.querySelector('.toasts') } : null;
}

const hideStyleOf = (env) => env.dom.document.getElementById('yakuru-hide-native');

// ---------------------------------------------------------------------------

test('瀏覽器段（假環境）：設定頁自動配對，寫入 GM 儲存（含 uiLang）與 <html> 標記，console 不含通行碼', async () => {
  const secret = 'f'.repeat(64);
  const pageFetch = async (u) => {
    assert.equal(u, '/api/settings');
    return new Response(JSON.stringify({ settings: { token: secret, general: { targetLang: 'zh-TW', uiLang: 'ja' } }, meta: {} }), { status: 200 });
  };
  const env = makeEnv({ href: 'http://127.0.0.1:9123/settings', pageFetch });
  for (let i = 0; i < 20 && !env.by('pair-result').length; i++) await flush();
  assert.equal(env.dom.html.attrs['data-imt-userscript'], '0.15.64');
  assert.equal(typeof env.by('loader-boot')[0].data.evalOk, 'boolean');
  assert.equal(env.gmStore.serverOrigin, 'http://127.0.0.1:9123');
  assert.equal(env.gmStore.token, secret);
  assert.equal(env.gmStore.uiLang, 'ja');
  assert.equal(env.by('pair-result')[0].data.ok, true);
  assert.equal(env.win.fetch, pageFetch, '設定頁不換 fetch');
  assert.ok(!JSON.stringify(env.logs).includes(secret));
  // 回應沒有 uiLang 也照常配對
  const env2 = makeEnv({
    href: 'http://127.0.0.1:9123/settings',
    pageFetch: async () => new Response(JSON.stringify({ settings: { token: secret } }), { status: 200 }),
  });
  for (let i = 0; i < 20 && !env2.by('pair-result').length; i++) await flush();
  assert.equal(env2.by('pair-result')[0].data.ok, true);
  assert.equal('uiLang' in env2.gmStore, false);
});

test('瀏覽器段（假環境）：載入器的啟動診斷照 GM_info 記自動更新狀態與沙箱模式——只有布林才記 willUpdate', async () => {
  const cases = [
    [{ scriptWillUpdate: true, sandboxMode: 'js' }, true, 'js'],
    [{ scriptWillUpdate: false }, false, null],
    [{ scriptWillUpdate: 'yes' }, null, null],
  ];
  for (const [gmInfo, willUpdate, sandboxMode] of cases) {
    const env = makeEnv({
      href: 'http://127.0.0.1:9123/settings', gmInfo,
      pageFetch: async () => new Response('{}', { status: 500 }),
    });
    for (let i = 0; i < 20 && !env.by('pair-result').length; i++) await flush();
    const data = env.by('loader-boot')[0].data;
    assert.equal(data.willUpdate, willUpdate, JSON.stringify(gmInfo));
    assert.equal(data.sandboxMode, sandboxMode, JSON.stringify(gmInfo));
    assert.equal(data.evalOk, true);
  }
});

test('瀏覽器段（假環境）：Prime Video 完整流程——設定 → 播放器開 → 攔字幕 → 送翻譯 → 疊字幕與隱藏樣式 → 換集清掉 → 出錯收尾', async () => {
  const secret = 'e'.repeat(64);
  const subUrl = 'https://cf-timedtext.aux.pv-cdn.net/a/b/0000-test.ttml2?sig=SECRETSIG';
  const pageFetch = async (input) => {
    const u = typeof input === 'string' ? input : input.url;
    if (u.includes('.ttml2')) return new Response(SAMPLE, { status: 200 });
    return new Response('{}', { status: 200 });
  };
  const env = makeEnv({
    href: 'https://www.primevideo.com/detail/xyz', pageFetch,
    gmStore: { serverOrigin: 'http://127.0.0.1:9123', token: secret, uiLang: 'en' },
  });
  const { by, clock, requests } = env;
  assert.notEqual(env.win.fetch, pageFetch, 'fetch 已被換掉');
  assert.equal(by('script-start')[0].data.fetchHooked, true);
  // 原本啟動探針的欄位併進載入器的 loader-boot（沒有覆蓋版 → 內建版）
  assert.deepEqual(by('loader-boot').map((d) => d.data.mode), ['builtin']);
  assert.equal(by('loader-boot')[0].data.evalOk, true);
  assert.ok('sandboxMode' in by('loader-boot')[0].data);
  assert.equal(by('loader-boot')[0].data.sandboxMode, null, '假環境沒有 GM_info');
  assert.equal(by('loader-boot')[0].data.willUpdate, null, '假環境沒有 GM_info');
  assert.equal('evalOk' in by('script-start')[0].data, false, '探針欄位不再出現在 script-start');
  // 原有 3 項在前，外層載入器的 1 項排最後
  assert.deepEqual(env.menu.map((m) => m.label), ['Open settings', 'Translation on/off (this tab)', 'Set access token', 'Disable server updates and clear downloaded code'], '選單文字依 GM 儲存的 uiLang');

  // 設定
  assert.equal(requests[0].path, '/api/settings');
  assert.equal(requests[0].opts.headers['X-Token'], secret);
  assert.equal(requests[0].opts.anonymous, true);
  reply(requests[0], 200, SETTINGS(secret));
  assert.deepEqual(by('settings-loaded')[0].data, { ok: true, status: 200, feature: 'on', reason: 'enabled', why: 'start' });

  // 播放器出現（還沒開）→ 開
  const { player, video } = buildPlayer(env, { title: 'テスト作品' });
  clock.runTimers(300);
  await settle(env);
  assert.equal(by('player').length, 1);
  assert.equal(layerOf(env), null, '播放器沒開不掛字幕層');
  player.classList.add('dv-player-fullscreen');
  await settle(env);
  assert.deepEqual(by('player-open').map((d) => d.data.open), [true]);
  const L = layerOf(env);
  assert.ok(L, '字幕層掛上');
  assert.equal(L.host.parentNode.className, 'atvwebplayersdk-video-surface');
  assert.equal(L.host.style.props.all, 'initial');
  assert.equal(L.host.style.prio.all, 'important');
  assert.equal(L.host.style.props['pointer-events'], 'none');
  assert.equal(L.host.style.props.left, '200px');
  assert.equal(L.host.style.props.width, '1200px');
  assert.equal(L.host.style.props.height, '900px');
  assert.equal(L.host._shadow.mode, 'open');
  const lay = by('layer').find((d) => d.data.action === 'layout').data;
  assert.deepEqual(lay.fontPx, { translation: 31.2, source: 25 });
  assert.equal(lay.bottomPx, 90);
  assert.equal(hideStyleOf(env), null, '還沒有字幕 → 不藏原生字幕');

  // 攔到字幕
  video.paused = false;
  video.dispatch('play');
  const res = await env.win.fetch(subUrl);
  assert.equal(await res.text(), SAMPLE, '播放器拿到原回應');
  await settle(env);
  const sn = by('session-new')[0].data;
  assert.equal(sn.cues, 2);
  assert.equal(sn.chunks, 1);
  assert.equal(sn.lang, 'ja');
  assert.equal(sn.skipped, false);
  assert.equal(sn.titleSource, 'h1');
  assert.match(sn.track, /^[0-9a-f]{8}$/);
  assert.equal(sn.speakers, 1, '說話者只記數量');
  // 有說話者 → 先要對照表（帶同一個作品名與目標語言），回來之後才送段落
  const gl = requests.filter((r) => r.path === '/translate/glossary');
  assert.equal(gl.length, 1);
  assert.equal(gl[0].opts.method, 'POST');
  assert.equal(gl[0].opts.timeout, 30 * 1000);
  assert.deepEqual(gl[0].body, { speakers: ['テスト'], targetLang: 'zh-TW', title: 'テスト作品' });
  const tr = requests.filter((r) => r.path === '/translate/subtitles');
  assert.equal(tr.length, 1);
  assert.ok(requests.indexOf(gl[0]) < requests.indexOf(tr[0]), '對照表請求在段落之前');
  // 假伺服器不支援號碼牌（預設）：這一段先交件、收到 404 → 同一段改用同步送法（內容相同）
  assert.deepEqual(env.tickets.reqs.map((r) => r.path), ['/translate/subtitles/submit']);
  assert.deepEqual(env.tickets.reqs[0].body, tr[0].body);
  assert.deepEqual(by('ticket').map((d) => [d.data.op, d.data.status]), [['submit', 404]]);
  assert.equal(tr[0].opts.method, 'POST');
  assert.equal(tr[0].opts.timeout, 10 * 60 * 1000);
  assert.deepEqual(tr[0].body, {
    cues: [{ id: 'c1', text: '（テスト）\nこんにちは' }, { id: 'c2', text: '二行目' }],
    targetLang: 'zh-TW',
    title: 'テスト作品',
    glossary: [{ source: 'テスト', target: '譯テスト' }],
  });

  // 譯文到達前：播到 c1 → 只顯示原文，原生字幕已藏
  video.currentTime = 3.5;
  video.dispatch('timeupdate');
  await settle(env);
  assert.ok(hideStyleOf(env), '字幕層顯示 → 插入隱藏樣式');
  assert.equal(hideStyleOf(env).parentNode, env.dom.head);
  let lines = L.stack.querySelectorAll('div').filter((d) => d.className === 'line');
  assert.deepEqual(lines.map((l) => l.attrs.lang), ['ja']);
  assert.equal(lines[0].style.fontSize, '25px');
  assert.match(lines[0].style.fontFamily, /^"Segoe UI", "Yu Gothic UI"/);

  // 譯文到達 → 立刻變雙語（譯文在上）
  reply(tr[0], 200, { cues: [{ id: 'c1', text: '（測試）你好' }, { id: 'c2', text: '第二行' }] }, 'X-Cache: MISS\r\n');
  await settle(env);
  const cd = by('chunk-done')[0].data;
  assert.equal(cd.ok, true);
  assert.equal(cd.xCache, 'MISS');
  assert.equal(cd.cues, 2);
  lines = L.stack.querySelectorAll('div').filter((d) => d.className === 'line');
  assert.deepEqual(lines.map((l) => l.attrs.lang), ['zh-Hant-TW', 'ja']);
  assert.equal(lines[0].style.fontSize, '31.2px');
  assert.equal(lines[0].firstElementChild.style.backgroundColor, 'rgba(0, 0, 0, 0.6)');
  assert.equal(lines[0].firstElementChild.textContent, '（測試）你好');
  const lastRender = by('render').pop().data;
  assert.deepEqual(lastRender.ids, ['c1']);
  assert.deepEqual(lastRender.translated, [1]);
  assert.equal(by('sched-status').pop().data.state, 'done');

  // 同一份字幕再下載 → 不重啟
  await (await env.win.fetch(subUrl)).text();
  await settle(env);
  assert.equal(by('subtitle-duplicate').length, 1);
  assert.equal(requests.filter((r) => r.path === '/translate/subtitles').length, 1);

  // 控制列出現 → 抬到把手上方；消失 → 放回
  const title = env.dom.document.createElement('div');
  title.className = 'atvwebplayersdk-title-text';
  const handle = env.dom.document.createElement('div');
  handle.className = 'atvwebplayersdk-progress-bar-handle';
  handle.rect = { left: 300, top: 800, width: 12, height: 12 };
  player.appendChild(title);
  player.appendChild(handle);
  await settle(env);
  assert.equal(L.stack.style.bottom, '124px');
  assert.equal(by('layer').pop().data.controls, true);
  title.remove();
  await settle(env);
  assert.equal(L.stack.style.bottom, '90px');

  // 原生字幕關了：在播、c1 已開始超過 1 秒、找不到原生節點 → 藏字幕層與隱藏樣式；節點出現 → 恢復
  video.currentTime = 4.6;
  video.dispatch('timeupdate');
  await settle(env);
  assert.equal(by('native-captions').pop().data.state, 'off');
  assert.equal(hideStyleOf(env), null);
  const nat = env.dom.document.createElement('span');
  nat.className = 'atvwebplayersdk-captions-text';
  const p = env.dom.document.createElement('p');
  p.appendChild(nat);
  player.appendChild(p);
  await settle(env);
  assert.equal(by('native-captions').pop().data.state, 'on');
  assert.ok(hideStyleOf(env));

  // 選單關翻譯 → 藏字幕層與隱藏樣式；再開 → 已翻好的不重送
  env.menu[1].fn();
  await settle(env);
  assert.deepEqual(by('menu-toggle').map((d) => d.data.enabled), [false]);
  assert.equal(hideStyleOf(env), null);
  assert.equal(L.stack.classList.contains('on'), false);
  env.menu[1].fn();
  await settle(env);
  assert.ok(hideStyleOf(env));
  assert.equal(requests.filter((r) => r.path === '/translate/subtitles').length, 1, '已翻好的段不重送');
  assert.equal(requests.filter((r) => r.path === '/translate/glossary').length, 1, '同一個工作階段不再要對照表');

  // 換集：emptied → 清字幕、移除隱藏樣式、世代加一
  video.dispatch('emptied');
  await settle(env);
  assert.equal(hideStyleOf(env), null);
  assert.equal(L.stack.children.length, 0);
  assert.equal(by('generation').pop().data.reason, 'emptied');

  // 新一集字幕 → 新工作階段 → 送翻譯；翻好後顯示
  await (await env.win.fetch(subUrl)).text();
  await settle(env);
  assert.equal(by('session-new').length, 2);
  const tr2 = requests.filter((r) => r.path === '/translate/subtitles');
  assert.equal(tr2.length, 2);
  assert.equal(env.tickets.reqs.length, 1, '已知不支援 → 之後整頁都直接走同步送法');
  assert.equal(requests.filter((r) => r.path === '/translate/glossary').length, 2, '新一集的工作階段要一次自己的對照表');
  reply(tr2[1], 200, { cues: [{ id: 'c1', text: '甲' }, { id: 'c2', text: '乙' }] }, 'X-Cache: HIT\r\n');
  video.currentTime = 3.2;
  video.dispatch('timeupdate');
  await settle(env);
  assert.ok(hideStyleOf(env));

  assert.deepEqual(by('error'), [], '正常流程沒有被 guard 接住的例外');
  assert.deepEqual(by('teardown'), []);
  // 回呼丟例外 → teardown('error')：隱藏樣式與字幕層移除、顯示錯誤提示、fetch 仍放行、之後不再處理
  Object.defineProperty(video, 'currentTime', { get() { throw new Error('boom'); }, configurable: true });
  video.dispatch('timeupdate');
  await settle(env);
  assert.equal(by('teardown')[0].data.reason, 'error');
  assert.equal(hideStyleOf(env), null);
  assert.equal(layerOf(env), null);
  const notice = env.dom.document.getElementById('yakuru-error-notice');
  assert.ok(notice, '錯誤提示');
  assert.match(notice.textContent, /reload/);
  assert.equal(notice.style.prio.all, 'important');
  const nCaptured = by('subtitle-captured').length;
  const r3 = await env.win.fetch(subUrl);
  assert.equal(await r3.text(), SAMPLE);
  await settle(env);
  assert.equal(by('subtitle-captured').length, nCaptured, '收尾後不再讀副本');
  video.dispatch('timeupdate');
  env.menu[1].fn();
  await settle(env);
  assert.equal(by('teardown').length, 1);
  assert.deepEqual(by('menu-toggle').pop().data, { enabled: null, ignored: 'after-teardown' }, '收尾後選單開關不再動作，只記一行');
  // 錯誤提示幾秒後自己移除（計時器不靠 guard）
  clock.runTimers();
  assert.equal(env.dom.document.getElementById('yakuru-error-notice'), null);

  // console：不含通行碼、簽章、字幕內文、譯文、作品名
  const all = JSON.stringify(env.logs);
  for (const bad of [secret, 'SECRETSIG', 'こんにちは', '二行目', '你好', '第二行', 'テスト', 'pv-cdn.net/a/b']) assert.ok(!all.includes(bad), bad);
});

test('瀏覽器段（假環境）：功能關閉（primeVideo=false）→ fetch 直接放行、不呼叫 clone；網域在停用清單也一樣', async () => {
  for (const patch of [{ subtitles: { primeVideo: false } }, { general: { disabledSites: ['https://www.primevideo.com/'] } }]) {
    const secret = 'd'.repeat(64);
    let clones = 0;
    const pageFetch = async () => {
      const r = new Response(SAMPLE, { status: 200 });
      const orig = r.clone.bind(r);
      r.clone = () => { clones++; return orig(); };
      return r;
    };
    const env = makeEnv({ href: 'https://www.primevideo.com/detail/xyz', pageFetch, gmStore: { serverOrigin: 'http://127.0.0.1:9123', token: secret } });
    reply(env.requests[0], 200, SETTINGS(secret, patch));
    assert.equal(env.by('settings-loaded')[0].data.feature, 'off');
    await (await env.win.fetch('https://h.example/x.ttml2')).text();
    await settle(env);
    assert.equal(clones, 0);
    assert.equal(env.by('subtitle-captured').length, 0);
  }
});

test('瀏覽器段（假環境）：設定讀到前攔到的字幕先暫存，讀到後才開始；沒配對 → notPaired、不送請求', async () => {
  const secret = 'c'.repeat(64);
  const env = makeEnv({
    href: 'https://www.primevideo.com/detail/xyz',
    pageFetch: async () => new Response(SAMPLE, { status: 200 }),
    gmStore: { serverOrigin: 'http://127.0.0.1:9123', token: secret },
  });
  const { player, video } = buildPlayer(env);
  env.clock.runTimers(300);
  player.classList.add('dv-player-fullscreen');
  await settle(env);
  video.paused = false;                         // 播放位置已知（計畫 4.5：位置未知時排程器先不啟動）
  video.dispatch('playing');
  await (await env.win.fetch('https://h.example/x.ttml2')).text();
  await settle(env);
  assert.equal(env.by('subtitle-stashed').length, 1);
  assert.equal(env.by('session-new').length, 0);
  reply(env.requests[0], 200, SETTINGS(secret));
  await settle(env);
  assert.equal(env.by('session-new').length, 1);
  assert.equal(env.requests.filter((r) => r.path === '/translate/subtitles').length, 1);
  assert.deepEqual(env.by('error'), []);

  const env2 = makeEnv({ href: 'https://www.primevideo.com/detail/xyz', pageFetch: async () => new Response(SAMPLE, { status: 200 }) });
  assert.equal(env2.requests.length, 0);
  assert.equal(env2.by('settings-loaded')[0].data.issue, 'notPaired');
  assert.ok(env2.clock.delays().includes(15000), '15 秒後再看有沒有通行碼');
  env2.clock.runTimers(15000);
  assert.equal(env2.requests.length, 0, '還是沒有通行碼 → 不送');
  // 之後配對了 → 下一輪讀設定
  env2.gmStore.token = secret;
  env2.clock.runTimers(15000);
  assert.equal(env2.requests.filter((r) => r.path === '/api/settings').length, 1);
});

test('瀏覽器段（假環境）：伺服器連不上 → 停止、不藏原生字幕、提示一次、15 秒問 /health，連上後接著翻', async () => {
  const secret = 'b'.repeat(64);
  const env = makeEnv({
    href: 'https://www.primevideo.com/detail/xyz',
    pageFetch: async () => new Response(SAMPLE, { status: 200 }),
    gmStore: { serverOrigin: 'http://127.0.0.1:9123', token: secret, uiLang: 'zh-TW' },
  });
  reply(env.requests[0], 200, SETTINGS(secret, { general: { uiLang: 'zh-TW' } }));
  const { player, video } = buildPlayer(env);
  env.clock.runTimers(300);
  player.classList.add('dv-player-fullscreen');
  await settle(env);
  video.paused = false;                         // 播放位置已知（計畫 4.5：位置未知時排程器先不啟動）
  video.dispatch('playing');
  await (await env.win.fetch('https://h.example/x.ttml2')).text();
  await settle(env);
  const tr = env.requests.filter((r) => r.path === '/translate/subtitles');
  tr[0].opts.onerror({});
  video.currentTime = 3.5;
  video.dispatch('timeupdate');
  await settle(env);
  const st = env.by('sched-status').pop().data;
  assert.equal(st.state, 'stopped');
  assert.equal(st.stopReason, 'unreachable');
  assert.equal(hideStyleOf(env), null, '停止且沒有譯文 → 不藏原生字幕');
  assert.equal(env.by('toast').filter((d) => d.data.key === 'serverDown').length, 1);
  assert.ok(env.clock.delays().includes(15000));
  // 第一次 /health 還沒好 → 再等 15 秒
  env.clock.runTimers(15000);
  let h = env.requests.filter((r) => r.path === '/health');
  assert.equal(h.length, 1);
  reply(h[0], 200, { ok: false, error: 'x' });
  await settle(env);
  assert.equal(env.by('health-poll').pop().data.ok, false);
  env.clock.runTimers(15000);
  h = env.requests.filter((r) => r.path === '/health');
  reply(h[1], 200, { ok: true });
  await settle(env);
  assert.equal(env.by('health-poll').pop().data.ok, true);
  assert.equal(env.requests.filter((r) => r.path === '/translate/subtitles').length, 2, '連上後接著翻');
  assert.equal(env.by('toast').filter((d) => d.data.key === 'serverDown').length, 1, '同一原因不重複提示');
  // 換集 → 輪詢計時器清掉
  env.requests.filter((r) => r.path === '/translate/subtitles')[1].opts.onerror({});
  await settle(env);
  assert.ok(env.clock.delays().includes(15000));
  video.dispatch('emptied');
  await settle(env);
  assert.ok(!env.clock.delays().includes(15000), 'emptied 清掉 /health 輪詢');
  assert.deepEqual(env.by('error'), []);
});

test('瀏覽器段（假環境）：修訂7 播放器開著還沒攔到字幕 → 狀態標籤「等待字幕」一直顯示到抓到字幕（取代 8 秒後一次性的提示）；選單設定通行碼存進 GM、診斷不含通行碼', async () => {
  const secret = 'a'.repeat(64);
  const env = makeEnv({
    href: 'https://www.primevideo.com/detail/xyz',
    pageFetch: async () => new Response('{}', { status: 200 }),
    gmStore: { serverOrigin: 'http://127.0.0.1:9123', token: secret },
  });
  reply(env.requests[0], 200, SETTINGS(secret));
  const { player, video } = buildPlayer(env);
  env.clock.runTimers(300);
  player.classList.add('dv-player-fullscreen');
  await settle(env);
  video.paused = false;
  video.dispatch('play');
  await settle(env);
  assert.equal(statusOf(env), 'Waiting for subtitles (turn them on in the player)');
  env.clock.runTimers(8000);
  video.dispatch('pause');
  video.dispatch('play');
  env.clock.runTimers(8000);
  await settle(env);
  assert.equal(statusOf(env), 'Waiting for subtitles (turn them on in the player)', '一直顯示，不淡出');
  assert.equal(env.by('toast').filter((d) => d.data.key === 'needSubtitles').length, 0, '不再另外冒一次性提示');
  // 抓到字幕（這份讀不懂）→ 等待字幕結束
  await (await env.win.fetch('https://h.example/x.ttml2')).text();
  await settle(env);
  assert.equal(statusOf(env), "Can't read this subtitle file");

  const fresh = '9'.repeat(64);
  env.win.promptAnswer = `  ${fresh}  `;
  env.menu[2].fn();
  assert.equal(env.gmStore.token, fresh);
  assert.equal(env.by('menu-passcode').pop().data.result, 'saved');
  env.win.promptAnswer = 'short';
  env.menu[2].fn();
  assert.equal(env.gmStore.token, fresh);
  assert.equal(env.by('menu-passcode').pop().data.result, 'invalid');
  env.menu[0].fn();
  assert.deepEqual(env.win.opened[0], ['http://127.0.0.1:9123/settings', '_blank', 'noopener']);
  const all = JSON.stringify(env.logs);
  assert.ok(!all.includes(fresh) && !all.includes(secret));
  assert.deepEqual(env.by('error'), []);
});

// 共用：設定讀到、播放器開著、影片在播
async function openPlaying(env, secret) {
  reply(env.requests[0], 200, SETTINGS(secret));
  const parts = buildPlayer(env);
  env.clock.runTimers(300);
  parts.player.classList.add('dv-player-fullscreen');
  await settle(env);
  parts.video.paused = false;
  parts.video.dispatch('play');
  await settle(env);
  return parts;
}

test('瀏覽器段（假環境）：攔到的不是 TTML → 「看不懂」提示一次、不疊字幕、不藏原生字幕，也不會再提示「請打開字幕」', async () => {
  const secret = '7'.repeat(64);
  const env = makeEnv({
    href: 'https://www.primevideo.com/detail/xyz',
    pageFetch: async () => new Response('<html><body>oops</body></html>', { status: 200 }),
    gmStore: { serverOrigin: 'http://127.0.0.1:9123', token: secret },
  });
  await openPlaying(env, secret);
  await (await env.win.fetch('https://h.example/x.ttml2')).text();
  await settle(env);
  assert.equal(env.by('subtitle-not-ttml').length, 1);
  assert.equal(env.by('session-new')[0].data.reason, 'unreadable');
  env.clock.runTimers(8000);
  assert.deepEqual(env.by('toast').map((d) => d.data.key), ['unreadable']);
  assert.equal(hideStyleOf(env), null);
  assert.equal(env.requests.filter((r) => r.path === '/translate/subtitles').length, 0);
  assert.deepEqual(env.by('error'), []);
});

test('瀏覽器段（假環境）：跳到一句的中間、還沒看到原生字幕 → 仍判定開著；跳轉後播超過 1 秒仍沒有 → 判定關了', async () => {
  const secret = '6'.repeat(64);
  const env = makeEnv({
    href: 'https://www.primevideo.com/detail/xyz',
    pageFetch: async () => new Response(SAMPLE, { status: 200 }),
    gmStore: { serverOrigin: 'http://127.0.0.1:9123', token: secret },
  });
  const { video } = await openPlaying(env, secret);
  await (await env.win.fetch('https://h.example/x.ttml2')).text();
  await settle(env);
  // c2 是 6.0–7.5 秒：跳到 7.2（這句已開始 1.2 秒）
  video.currentTime = 7.2;
  video.dispatch('seeking');
  video.dispatch('seeked');
  video.dispatch('timeupdate');
  await settle(env);
  assert.equal(env.by('native-captions').length, 0, '剛跳轉 → 不判定關閉');
  assert.ok(hideStyleOf(env), '字幕層照常顯示');
  // 從 6.2 開始播到 7.3（跳轉後 1.1 秒）都沒有原生字幕 → 關了
  video.currentTime = 6.2;
  video.dispatch('seeked');
  video.currentTime = 7.3;
  video.dispatch('timeupdate');
  await settle(env);
  assert.equal(env.by('native-captions').pop().data.state, 'off');
  assert.equal(hideStyleOf(env), null);
  assert.deepEqual(env.by('error'), []);
});

test('瀏覽器段（假環境）：步驟3 狀態標籤「翻譯中 n/m」原地更新，目前位置那段翻好就收起（其他段還在翻也一樣）；跳到還沒翻好的段 → 「這段翻譯中…」；不再冒一次性的「翻譯中」提示', async () => {
  const secret = '5'.repeat(64);
  const many = ['<tt xml:lang="ja"><body><div>'];
  for (let i = 0; i < 61; i++) many.push(`<p begin="${i}s" end="${i + 0.8}s">句${i}</p>`);
  many.push('</div></body></tt>');
  const env = makeEnv({
    href: 'https://www.primevideo.com/detail/xyz',
    pageFetch: async () => new Response(many.join(''), { status: 200 }),
    gmStore: { serverOrigin: 'http://127.0.0.1:9123', token: secret },
  });
  const { video } = await openPlaying(env, secret);
  await (await env.win.fetch('https://h.example/x.ttml2')).text();
  await settle(env);
  assert.equal(env.by('session-new')[0].data.chunks, 3);
  const L = layerOf(env);
  assert.equal(statusOf(env), 'Translating 0/3');
  const tr = () => env.requests.filter((r) => r.path === '/translate/subtitles');
  const ok = (rec) => reply(rec, 200, { cues: rec.body.cues.map((c) => ({ id: c.id, text: `譯${c.id}` })) });
  const chunkReq = (first) => tr().find((r) => !r.aborted && r.body.cues[0].id === first);
  ok(chunkReq('c31'));                 // 第 2 段先回來：目前（第 1 段）還沒好
  await settle(env);
  assert.equal(statusOf(env), 'Translating 1/3', '原地更新');
  ok(chunkReq('c1'));
  await settle(env);
  assert.equal(statusOf(env), '', '目前位置翻好 → 收起（第 3 段還沒翻）');
  // 跳到還沒翻好的第 3 段（60 秒）
  video.currentTime = 60.2;
  video.seeking = true;
  video.dispatch('seeking');
  video.seeking = false;
  video.dispatch('seeked');
  await settle(env);
  assert.equal(statusOf(env), 'Translating this part…');
  ok(chunkReq('c61'));
  await settle(env);
  assert.equal(statusOf(env), '');
  assert.equal(L.toasts.children.length, 0);
  assert.equal(env.by('toast').filter((d) => d.data.key === 'translating').length, 0);
  assert.deepEqual(env.by('error'), []);
});

// ---------------------------------------------------------------------------
// 0.14.3 自動對齊、廣告狀態、狀態標籤、Alt＋逗號／句點微調（plans/imt-lite-subtitle-sync.md 步驟 1–4、修訂 1–8；每條都先在原程式上失敗過）
// ---------------------------------------------------------------------------

// 100 句：第 i 句在 10+4i 秒開始、長 2 秒，文字「台詞i」→ 4 段（c1–c30 到 128 秒、c31–c60 到 248 秒、c61–c90、c91–c100）
const SYNC_TTML = (() => {
  const a = ['<tt xml:lang="ja"><body><div>'];
  for (let i = 0; i < 100; i++) a.push(`<p begin="${10 + 4 * i}s" end="${12 + 4 * i}s">台詞${i}</p>`);
  a.push('</div></body></tt>');
  return a.join('');
})();
const DETAIL = 'https://www.primevideo.com/detail/0J0SQMKFG51K9S3UTU9SDEMT7D';
function statusOf(env) {
  const L = layerOf(env);
  const el = L && L.root.querySelector('.status');
  return el && el.classList.contains('on') ? el.textContent : '';
}
function lastToast(env) {
  const ts = layerOf(env).toasts.children;
  return ts.length ? ts[ts.length - 1].textContent : '';
}
// 播放器在 rawSec 秒換成新的原生字幕（舊的先拿掉；text 為 null＝只拿掉）。同一個同步段換掉，靠節點變動通知觀察
async function nativeAt(env, player, video, rawSec, text) {
  for (const p of player.querySelectorAll('p')) p.remove();
  video.currentTime = rawSec;
  if (text !== null) nativeNode(env, player).firstElementChild.textContent = text;
  await settle(env);
}
// 只推進播放時間（不動原生字幕）
async function playTo(env, video, rawSec) {
  video.currentTime = rawSec;
  video.dispatch('timeupdate');
  await settle(env);
}
// 回傳三個事件各自有沒有被擋下（preventDefault＋stopImmediatePropagation 都叫了才算）
// o.types＝只送其中幾種事件；o.per[type]＝只蓋那一種事件的欄位（例如先放 Shift，keyup 的 key 就變了）
// 微調鍵：'<'＝Alt＋逗號（提早）、'>'＝Alt＋句點（延後）。預設送 Alt 有按、Shift 沒按；要送「單按 < >」用 PLAIN_LT／PLAIN_GT 蓋掉
const PLAIN_LT = { altKey: false, shiftKey: true, key: '<' };
const PLAIN_GT = { altKey: false, shiftKey: true, key: '>' };
function pressKey(env, key, o = {}) {
  const { types, per, ...rest } = o;
  const target = rest.target || env.dom.body;
  const comma = key === '<' || key === ',';
  const swallowed = {};
  for (const type of types || ['keydown', 'keypress', 'keyup']) {
    let prevented = false;
    let stopped = false;
    const ev = { type, key: comma ? ',' : '.', code: comma ? 'Comma' : 'Period', altKey: true, ctrlKey: false, metaKey: false, shiftKey: false, repeat: false, isComposing: false,
      keyCode: comma ? 188 : 190, target, composedPath: () => [target],
      preventDefault() { prevented = true; }, stopImmediatePropagation() { stopped = true; }, ...rest, ...((per && per[type]) || {}) };
    for (const fn of [...(env.dom.document.listeners[type] || [])]) fn(ev);
    swallowed[type] = prevented && stopped;
  }
  return swallowed;
}
async function openWith(env, secret, patch) {
  reply(env.requests[0], 200, SETTINGS(secret, patch));
  const parts = buildPlayer(env);
  env.clock.runTimers(300);
  parts.player.classList.add('dv-player-fullscreen');
  await settle(env);
  parts.video.paused = false;
  parts.video.dispatch('play');
  await settle(env);
  return parts;
}
const replyAll = (env) => { for (const r of trOf(env)) if (!r.aborted && !r.replied) { r.replied = true; okReply(r); } };

test('0.14.3 修訂2、3：廣告後播放時間比字幕檔晚 165 秒——新出現的原生字幕取樣、順序一致的連續 3 句確認才採用；譯文與翻譯排程優先段改用校正後位置', async () => {
  const secret = '1a'.repeat(32);
  const env = makeEnv({ href: DETAIL, gmStore: store(secret), pageFetch: async () => new Response(SYNC_TTML, { status: 200 }) });
  const { player, video } = await openPlaying(env, secret);
  video.currentTime = 174;   // 字幕檔時間＝174 − 165 = 9 秒（第一句之前）
  await (await env.win.fetch('https://h.example/sync.ttml2')).text();
  await settle(env);
  assert.equal(env.by('session-new')[0].data.chunks, 4);
  const firstIds = () => trOf(env).map((r) => r.body.cues[0].id);
  assert.ok(!firstIds().includes('c1'), '還沒對齊：照播放時間從第 2 段開始送');
  await nativeAt(env, player, video, 175.3, '台詞0');
  await nativeAt(env, player, video, 179.7, '台詞1');
  assert.equal(env.by('align').length, 0, '2 句不採用');
  await nativeAt(env, player, video, 183.5, '台詞2');
  const al = env.by('align');
  assert.equal(al.length, 1);
  assert.equal(al[0].data.autoMs, 165300, '三筆（165.3／165.7／165.5 秒）取最小值');
  assert.equal(al[0].data.why, 'confirm');
  assert.ok(firstIds().includes('c1'), '對齊後目前在第 1 段 → 改排它優先');
  // 譯文用校正後位置：播放 187.8 秒＝字幕檔 22.5 秒＝第 4 句
  await nativeAt(env, player, video, 187.8, '台詞3');
  assert.deepEqual(env.by('render').pop().data.ids, ['c4']);
  assert.deepEqual(env.by('error'), []);
  assert.ok(!JSON.stringify(env.logs).includes('台詞'), '診斷不含字幕文字');
});

test('0.14.3 修訂3：原生字幕缺失判定用「只扣自動偏移」的位置——對齊後關字幕會判 off；手動偏移（offsetMs 2500）不影響判定', async () => {
  const secret = '2b'.repeat(32);
  const env = makeEnv({ href: DETAIL, gmStore: store(secret), pageFetch: async () => new Response(SYNC_TTML, { status: 200 }) });
  const { player, video } = await openWith(env, secret, { subtitles: { offsetMs: 2500 } });
  video.currentTime = 609;   // 播放時間比字幕檔晚 600 秒（字幕檔只到 408 秒）
  await (await env.win.fetch('https://h.example/sync.ttml2')).text();
  await settle(env);
  await nativeAt(env, player, video, 610.3, '台詞0');
  await nativeAt(env, player, video, 614.3, '台詞1');
  await nativeAt(env, player, video, 618.3, '台詞2');
  assert.equal(env.by('align').pop()?.data.autoMs, 600300);
  // 關字幕：在第 4 句（字幕檔 22–24 秒）裡播超過 1 秒都沒有原生字幕 → off
  await nativeAt(env, player, video, 622.4, null);
  for (const t of [622.9, 623.4, 623.8]) await playTo(env, video, t);
  assert.equal(env.by('native-captions').pop()?.data.state, 'off');
  await nativeAt(env, player, video, 623.9, '（音楽）');
  assert.equal(env.by('native-captions').pop().data.state, 'on');
  // 只扣自動偏移時落在兩句之間（24–26 秒）、再扣手動偏移會落在第 4 句裡 → 不能判 off
  const nOff = env.by('native-captions').filter((d) => d.data.state === 'off').length;
  await nativeAt(env, player, video, 624.4, null);
  for (const t of [625.0, 625.6, 626.2]) await playTo(env, video, t);
  assert.equal(env.by('native-captions').filter((d) => d.data.state === 'off').length, nOff);
  assert.deepEqual(env.by('error'), []);
});

test('0.14.3 修訂2：初次觀察時已在顯示的字幕不取樣；跳轉時殘留的舊節點與跳轉後第一句不取、樣本清空；換字幕軌沿用偏移、換片（emptied）歸零', async () => {
  const secret = '3c'.repeat(32);
  const env = makeEnv({
    href: DETAIL, gmStore: store(secret),
    pageFetch: async (input) => new Response(urlOf(input).includes('/b.ttml2') ? SYNC_TTML.replace('台詞99', '台詞九十九') : SYNC_TTML, { status: 200 }),
  });
  const { player, video } = await openPlaying(env, secret);
  video.currentTime = 610.5;
  nativeNode(env, player).firstElementChild.textContent = '台詞0';   // 抓到字幕前就在顯示
  await settle(env);
  await (await env.win.fetch('https://h.example/a.ttml2')).text();
  await settle(env);
  await nativeAt(env, player, video, 614.3, '台詞1');
  await nativeAt(env, player, video, 618.3, '台詞2');
  assert.equal(env.by('align').length, 0, '台詞0 是初次觀察（不取樣）→ 只有 2 句');
  await nativeAt(env, player, video, 622.3, '台詞3');
  assert.equal(env.by('align').pop()?.data.autoMs, 600300);
  // 偏移變成 700.3 秒（沒有廣告標記的情況）：先取到 2 句，然後跳轉
  await nativeAt(env, player, video, 726.3, '台詞4');
  await nativeAt(env, player, video, 730.3, '台詞5');
  video.currentTime = 769;
  video.seeking = true;
  video.dispatch('seeking');                    // 台詞5 的節點還掛著
  await settle(env);
  video.seeking = false;
  video.dispatch('seeked');
  await settle(env);
  await nativeAt(env, player, video, 770.3, '台詞15');   // 跳轉後第一句：不取
  await nativeAt(env, player, video, 774.3, '台詞16');
  await nativeAt(env, player, video, 778.3, '台詞17');
  assert.equal(env.by('align').length, 1, '跳轉清空樣本：跳轉前的 2 句不算');
  await nativeAt(env, player, video, 782.3, '台詞18');
  assert.equal(env.by('align').length, 2);
  assert.equal(env.by('align').pop().data.autoMs, 700300);
  // 換字幕軌（同一個影片來源）：沿用 700.3 秒，不用重新取樣就對
  await (await env.win.fetch('https://h.example/b.ttml2')).text();
  await settle(env);
  assert.equal(env.by('generation').pop().data.reason, 'new-track');
  await playTo(env, video, 786.8);              // 字幕檔 86.5 秒＝第 20 句
  assert.deepEqual(env.by('render').pop().data.ids, ['c20']);
  // 換片：偏移歸零
  mediaEvent(video, 'emptied');
  await settle(env);
  await (await env.win.fetch('https://h.example/a.ttml2')).text();
  mediaEvent(video, 'loadedmetadata');
  mediaEvent(video, 'playing');
  await settle(env);
  await playTo(env, video, 22.5);
  assert.deepEqual(env.by('render').pop().data.ids, ['c4']);
  assert.deepEqual(env.by('error'), []);
});

test('0.14.3 修訂1、步驟2：真機確認的廣告標記（.atvwebplayersdk-ad-timer-remaining-time）出現 → 不顯示譯文、標籤「廣告中」、不判字幕關閉；消失 → 立刻用「舊偏移＋廣告長」的暫定偏移顯示；暫定期間譯文照常顯示、不掛「字幕對齊中…」', async () => {
  const secret = '4d'.repeat(32);
  const env = makeEnv({ href: DETAIL, gmStore: store(secret), pageFetch: async () => new Response(SYNC_TTML, { status: 200 }) });
  const { player, video } = await openPlaying(env, secret);
  video.currentTime = 174;
  await (await env.win.fetch('https://h.example/sync.ttml2')).text();
  await settle(env);
  await nativeAt(env, player, video, 175.3, '台詞0');
  await nativeAt(env, player, video, 179.3, '台詞1');
  await nativeAt(env, player, video, 183.3, '台詞2');
  assert.equal(env.by('align').pop()?.data.autoMs, 165300);
  replyAll(env);
  await settle(env);
  replyAll(env);
  await nativeAt(env, player, video, 187.5, '台詞3');
  assert.ok(hideStyleOf(env), '正片：顯示譯文');
  assert.equal(statusOf(env), '');
  // 廣告開始
  await nativeAt(env, player, video, 188, null);
  const ad = env.dom.document.createElement('span');
  ad.className = 'atvwebplayersdk-ad-timer-remaining-time';
  ad.textContent = '1:00';
  player.appendChild(ad);
  await settle(env);
  const on1 = env.by('ad').pop().data;
  assert.deepEqual([on1.on, on1.tMs, on1.baseAuto, on1.baseState], [true, 188000, 165300, 'confirmed']);
  assert.equal(hideStyleOf(env), null, '廣告中不顯示譯文');
  assert.equal(layerOf(env).stack.classList.contains('on'), false);
  assert.equal(statusOf(env), 'Ad playing');
  for (let t = 188.5; t < 248; t += 2.5) await playTo(env, video, t);
  assert.equal(env.by('native-captions').filter((d) => d.data.state === 'off').length, 0, '廣告中沒有原生字幕不算關了');
  // 廣告結束（60 秒），正片接著播：暫定偏移＝165.3＋60＝225.3 秒，當下就對到正片
  ad.remove();
  await playTo(env, video, 248);
  const off = env.by('ad').pop().data;
  assert.deepEqual([off.on, off.tMs, off.durMs, off.base, off.provisional, off.reason], [false, 248000, 60000, 'confirmed', true, 'applied']);
  const pa = env.by('align').pop().data;
  assert.deepEqual([pa.why, pa.source, pa.base, pa.autoMs, pa.from, pa.durMs], ['ad-provisional', 'ad', 'confirmed', 225300, 165300, 60000]);
  assert.ok(hideStyleOf(env), '廣告結束：顯示譯文');
  assert.deepEqual(env.by('render').pop().data.ids, ['c4'], '248 − 225.3 = 22.7 秒＝第 4 句（舊偏移會是 82.7 秒的第 19 句）');
  assert.equal(statusOf(env), '', '暫定：譯文照常顯示，不掛「對齊中」');
  await nativeAt(env, player, video, 251.3, '台詞4');   // 廣告後第一句：不取
  await nativeAt(env, player, video, 255.3, '台詞5');
  await nativeAt(env, player, video, 259.3, '台詞6');
  assert.equal(statusOf(env), '');
  await nativeAt(env, player, video, 263.3, '台詞7');
  const v = env.by('align').pop().data;
  assert.deepEqual([v.why, v.source, v.autoMs, v.from], ['verify', 'sample', 225300, 225300], '樣本證實暫定偏移');
  assert.equal(statusOf(env), '');
  assert.equal(env.by('native-captions').filter((d) => d.data.state === 'off').length, 0);
  assert.deepEqual(env.by('error'), []);
});

// 片中廣告後暫定偏移（plans/imt-lite-subtitle-ad-offset.md）共用：偏移 165.3 秒已確認、各段都翻好的工作階段
const offsOf = (env) => env.by('native-captions').filter((d) => d.data.state === 'off').length;
async function replyRounds(env, n = 6) {
  for (let i = 0; i < n; i++) { replyAll(env); await settle(env); }
}
function addAd(env, player) {
  const ad = env.dom.document.createElement('span');
  ad.className = 'atvwebplayersdk-ad-timer-remaining-time';
  player.appendChild(ad);
  return ad;
}
async function seekTo(env, video, rawSec) {
  video.currentTime = rawSec;
  video.seeking = true;
  video.dispatch('seeking');
  await settle(env);
  video.seeking = false;
  video.dispatch('seeked');
  await settle(env);
}
async function syncedAt165(secret, firstNative = 175.3, ttml = SYNC_TTML) {
  const env = makeEnv({ href: DETAIL, gmStore: store(secret), pageFetch: async () => new Response(ttml, { status: 200 }) });
  const { player, video } = await openPlaying(env, secret);
  video.currentTime = firstNative - 1.3;
  await (await env.win.fetch('https://h.example/sync.ttml2')).text();
  await settle(env);
  await nativeAt(env, player, video, 175.3, '台詞0');
  await nativeAt(env, player, video, 179.3, '台詞1');
  await nativeAt(env, player, video, 183.3, '台詞2');
  assert.equal(env.by('align').pop()?.data.autoMs, 165300);
  await replyRounds(env);
  return { env, player, video };
}

for (const order of ['same-tick', 'next-tick']) {
  test(`0.14.3 修訂2、6＋廣告後暫定偏移：點進度條跳過廣告標記 → 先播廣告、廣告結束時播放器才跳到點的位置（${order === 'same-tick' ? 'seeking 和廣告結束同一拍：跳轉包在廣告前後的播放時間差裡 → 第 2 句對得上錨定窗口就先暫定顯示、第 4 句證實' : '廣告結束先套暫定、下一拍才 seeking → 撤銷、不設錨，直到樣本確認'}）→ 偏移不可信：藏譯文、露出原生字幕、「字幕對齊中…」、不判字幕關閉`, async () => {
    const { env, player, video } = await syncedAt165(order === 'same-tick' ? '4e'.repeat(32) : '4f'.repeat(32));
    await nativeAt(env, player, video, 186, null);
    const ad = addAd(env, player);
    await settle(env);
    for (let t = 187; t < 290; t += 5) await playTo(env, video, t);
    // 廣告結束，播放器馬上跳到使用者點的位置（正片 100 秒 → 新偏移 200.3 秒）
    ad.remove();
    if (order === 'next-tick') {
      await playTo(env, video, 287.5);
      assert.equal(env.by('align').pop().data.why, 'ad-provisional');
      assert.equal(env.by('align').pop().data.autoMs, 266800, '165.3＋(287.5 − 186)');
    }
    await seekTo(env, video, 300);
    const off = env.by('ad').pop().data;
    if (order === 'same-tick') {
      assert.deepEqual([off.on, off.base, off.provisional, off.reason], [false, 'confirmed', false, 'seeked']);
      assert.notEqual(env.by('align').pop().data.why, 'ad-provisional');
    } else {
      assert.deepEqual([off.provisional, off.reason], [true, 'applied']);
      const inv = env.by('align').pop().data;
      assert.deepEqual([inv.why, inv.source, inv.base, inv.autoMs, inv.from], ['provisional-invalidated', 'seek', 'confirmed', 165300, 266800], '還原成廣告前確認過的偏移');
    }
    assert.equal(hideStyleOf(env), null, '偏移不可信：不顯示譯文，原生字幕露出來');
    assert.equal(layerOf(env).stack.classList.contains('on'), false);
    assert.equal(statusOf(env), 'Syncing subtitles…', '跳轉不結束「對齊中」');
    for (const t of [300.5, 301.0, 301.5, 302.0]) await playTo(env, video, t);
    assert.equal(offsOf(env), 0, '舊偏移算出的位置有台詞、原生字幕沒有 → 不算關了');
    await nativeAt(env, player, video, 302.3, '台詞23');   // 跳轉後第一句：不取
    await nativeAt(env, player, video, 306.3, '台詞24');
    if (order === 'same-tick') {
      // 廣告前後播放時間差 114 秒（含跳轉）→ 窗口 [164.1, 280.5] 秒；台詞24 只有一處、200.3 秒在窗口內 → 先暫定
      const a = env.by('align').pop().data;
      assert.deepEqual([a.why, a.source, a.autoMs, a.from], ['ad-anchor', 'sample', 200300, 165300]);
      assert.ok(hideStyleOf(env), '暫定：顯示譯文');
    }
    await nativeAt(env, player, video, 310.3, '台詞25');
    if (order === 'same-tick') assert.ok(hideStyleOf(env), '暫定：照常顯示');
    else assert.equal(hideStyleOf(env), null, '還沒確認：照樣藏著');
    await nativeAt(env, player, video, 314.3, '台詞26');
    const c = env.by('align').pop().data;
    assert.deepEqual([c.why, c.source, c.autoMs], [order === 'same-tick' ? 'verify' : 'confirm', 'sample', 200300]);
    assert.ok(hideStyleOf(env), '確認後恢復顯示譯文');
    assert.deepEqual(env.by('render').pop().data.ids, ['c27']);
    assert.equal(statusOf(env), '');
    assert.equal(offsOf(env), 0);
    assert.deepEqual(env.by('error'), []);
  });
}

test('廣告後暫定偏移：沒有片中廣告的正片先確認 0 偏移（不改值）→ 第一段片中廣告結束直接補成 0＋廣告長', async () => {
  const secret = '51'.repeat(32);
  const env = makeEnv({ href: DETAIL, gmStore: store(secret), pageFetch: async () => new Response(SYNC_TTML, { status: 200 }) });
  const { player, video } = await openPlaying(env, secret);
  video.currentTime = 9;
  await (await env.win.fetch('https://h.example/sync.ttml2')).text();
  await settle(env);
  await replyRounds(env);
  await nativeAt(env, player, video, 10.3, '台詞0');
  await nativeAt(env, player, video, 14.3, '台詞1');
  await nativeAt(env, player, video, 18.3, '台詞2');
  assert.equal(env.by('align').length, 0, '一般正片確認 0 偏移不發事件');
  await nativeAt(env, player, video, 19, null);
  const ad = addAd(env, player);
  await playTo(env, video, 19);
  const on1 = env.by('ad').pop().data;
  assert.deepEqual([on1.on, on1.baseAuto, on1.baseState], [true, 0, 'confirmed'], '0 偏移已被樣本確認');
  for (let t = 20; t < 51; t += 2) await playTo(env, video, t);
  ad.remove();
  await playTo(env, video, 51);
  const pa = env.by('align').pop().data;
  assert.deepEqual([pa.why, pa.base, pa.autoMs, pa.from, pa.durMs], ['ad-provisional', 'confirmed', 32000, null, 32000]);
  assert.deepEqual(env.by('render').pop().data.ids, ['c3'], '51 − 32 = 19 秒＝第 3 句（舊偏移會是第 11 句）');
  assert.ok(hideStyleOf(env));
  await nativeAt(env, player, video, 54.3, '台詞3');
  await nativeAt(env, player, video, 58.3, '台詞4');
  await nativeAt(env, player, video, 62.3, '台詞5');
  await nativeAt(env, player, video, 66.3, '台詞6');
  const v = env.by('align').pop().data;
  assert.deepEqual([v.why, v.source, v.autoMs], ['verify', 'sample', 32000]);
  assert.equal(statusOf(env), '');
  assert.deepEqual(env.by('error'), []);
});

test('廣告後暫定偏移：換影片來源——前一支確認過 +165.3 秒 → emptied 換片 → 新片確認 0 偏移（不改值）後用 0，不會撿回前一支的偏移；之後片中廣告補成 0＋廣告長', async () => {
  const { env, player, video } = await syncedAt165('52'.repeat(32));
  mediaEvent(video, 'emptied');
  await settle(env);
  await (await env.win.fetch('https://h.example/sync.ttml2')).text();
  mediaEvent(video, 'loadedmetadata');
  mediaEvent(video, 'playing');
  await settle(env);
  await replyRounds(env);
  const nAlign = env.by('align').length;
  await nativeAt(env, player, video, 10.3, '台詞0');
  await nativeAt(env, player, video, 14.3, '台詞1');
  await nativeAt(env, player, video, 18.3, '台詞2');
  assert.equal(env.by('align').length, nAlign, '0 偏移確認不改值、不發事件');
  await playTo(env, video, 22.5);
  assert.deepEqual(env.by('render').pop().data.ids, ['c4'], '用 0 偏移');
  await nativeAt(env, player, video, 19, null);
  const ad = addAd(env, player);
  await playTo(env, video, 19);
  const on1 = env.by('ad').pop().data;
  assert.deepEqual([on1.baseAuto, on1.baseState], [0, 'confirmed']);
  ad.remove();
  await playTo(env, video, 51);
  const pa = env.by('align').pop().data;
  assert.deepEqual([pa.why, pa.autoMs, pa.from], ['ad-provisional', 32000, null], '0＋32 秒，不是 165.3＋32 秒');
  assert.deepEqual(env.by('render').pop().data.ids, ['c3']);
  assert.deepEqual(env.by('error'), []);
});

test('廣告後暫定偏移：片頭廣告（同一個影片來源、沒有 emptied、沒有跳轉；真機：播放時間把片頭廣告算進去）→ 從 0 起算套暫定偏移，譯文立刻對到正片開頭；翻譯排程的目前段改回第 1 段；之後樣本證實', async () => {
  const secret = '53'.repeat(32);
  const env = makeEnv({ href: DETAIL, gmStore: store(secret), pageFetch: async () => new Response(SYNC_TTML, { status: 200 }) });
  const { player, video } = await openPlaying(env, secret);
  await playTo(env, video, 0.4);
  const ad = addAd(env, player);
  await playTo(env, video, 0.4);
  const on1 = env.by('ad').pop().data;
  assert.deepEqual([on1.on, on1.tMs, on1.baseAuto, on1.baseState], [true, 400, 0, 'none']);
  for (let t = 10; t <= 130; t += 10) await playTo(env, video, t);
  // 廣告中就抓到字幕：照播放時間（130 秒）從第 2 段開始送
  await (await env.win.fetch('https://h.example/sync.ttml2')).text();
  await settle(env);
  const firstIds = () => trOf(env).map((r) => r.body.cues[0].id);
  assert.ok(firstIds().length > 0);
  assert.ok(!firstIds().includes('c1'), '廣告中：照播放時間排在第 2 段之後');
  for (let t = 140; t <= 160; t += 10) await playTo(env, video, t);
  ad.remove();
  await playTo(env, video, 160.4);
  const off = env.by('ad').pop().data;
  assert.deepEqual([off.on, off.durMs, off.base, off.provisional, off.reason], [false, 160000, 'none', true, 'applied']);
  const pa = env.by('align').pop().data;
  assert.deepEqual([pa.why, pa.source, pa.base, pa.autoMs, pa.from, pa.durMs], ['ad-provisional', 'ad', 'none', 160000, null, 160000]);
  assert.ok(firstIds().includes('c1'), '偏移變了 → 目前段重算成第 1 段、改排它優先');
  await replyRounds(env);
  await playTo(env, video, 170.5);
  assert.deepEqual(env.by('render').pop().data.ids, ['c1'], '170.5 − 160 = 10.5 秒＝第 1 句（0 偏移會是第 41 句）');
  assert.ok(hideStyleOf(env));
  assert.equal(statusOf(env), '', '暫定（從 0 起算）：譯文照常顯示，不掛「對齊中」');
  await nativeAt(env, player, video, 170.7, '台詞0');   // 廣告後第一句：不取
  await nativeAt(env, player, video, 174.7, '台詞1');
  await nativeAt(env, player, video, 178.7, '台詞2');
  await nativeAt(env, player, video, 182.7, '台詞3');
  const v = env.by('align').pop().data;
  assert.deepEqual([v.why, v.source, v.autoMs], ['verify', 'sample', 160000]);
  assert.equal(statusOf(env), '');
  assert.equal(offsOf(env), 0);
  assert.deepEqual(env.by('error'), []);
});

test('廣告後暫定偏移：片頭廣告中跳轉過（沒有基準＋seeking）→ 不套、不藏譯文：照舊用 0 偏移顯示；譯文沒藏，不掛「字幕對齊中…」', async () => {
  const secret = '54'.repeat(32);
  const env = makeEnv({ href: DETAIL, gmStore: store(secret), pageFetch: async () => new Response(SYNC_TTML, { status: 200 }) });
  const { player, video } = await openPlaying(env, secret);
  video.currentTime = 0.2;
  await (await env.win.fetch('https://h.example/sync.ttml2')).text();
  await settle(env);
  await replyRounds(env);
  const ad = addAd(env, player);
  await playTo(env, video, 0.4);
  await seekTo(env, video, 5);
  for (let t = 10; t <= 60; t += 10) await playTo(env, video, t);
  ad.remove();
  await playTo(env, video, 60.4);
  const off = env.by('ad').pop().data;
  assert.deepEqual([off.base, off.provisional, off.reason], ['none', false, 'seeked']);
  assert.equal(env.by('align').length, 0, '偏移不動');
  assert.ok(hideStyleOf(env), '不藏譯文');
  await playTo(env, video, 62.5);
  assert.deepEqual(env.by('render').pop().data.ids, ['c14'], '照舊用 0 偏移');
  assert.equal(statusOf(env), '', '沒有偏移、譯文照常顯示：不掛「對齊中」');
  assert.deepEqual(env.by('error'), []);
});

test('廣告後暫定偏移：從 0 起算的暫定偏移（片頭廣告）被跳轉撤銷 → 回到 0 偏移、不藏譯文（不進「不可信」）', async () => {
  const secret = '55'.repeat(32);
  const env = makeEnv({ href: DETAIL, gmStore: store(secret), pageFetch: async () => new Response(SYNC_TTML, { status: 200 }) });
  const { player, video } = await openPlaying(env, secret);
  video.currentTime = 0.2;
  await (await env.win.fetch('https://h.example/sync.ttml2')).text();
  await settle(env);
  await replyRounds(env);
  const ad = addAd(env, player);
  await playTo(env, video, 0.4);
  for (let t = 10; t <= 30; t += 10) await playTo(env, video, t);
  ad.remove();
  await playTo(env, video, 30.4);
  assert.equal(env.by('align').pop().data.autoMs, 30000);
  await seekTo(env, video, 62.5);
  const inv = env.by('align').pop().data;
  assert.deepEqual([inv.why, inv.source, inv.base, inv.autoMs, inv.from], ['provisional-invalidated', 'seek', 'none', 0, 30000]);
  assert.ok(hideStyleOf(env), '不藏譯文');
  await playTo(env, video, 62.5);
  assert.deepEqual(env.by('render').pop().data.ids, ['c14'], '回到 0 偏移');
  assert.deepEqual(env.by('error'), []);
});

test('廣告後暫定偏移：片頭廣告結束伴隨 emptied（換影片來源）→ 廣告屬於上一個來源，不動偏移；新影片照常用 0 偏移顯示', async () => {
  const secret = '56'.repeat(32);
  const env = makeEnv({ href: DETAIL, gmStore: store(secret), pageFetch: async () => new Response(SYNC_TTML, { status: 200 }) });
  const { player, video } = await openPlaying(env, secret);
  const ad = addAd(env, player);
  await playTo(env, video, 0.4);
  for (let t = 10; t <= 30; t += 10) await playTo(env, video, t);
  mediaEvent(video, 'emptied');
  await settle(env);
  ad.remove();
  await settle(env);
  await playTo(env, video, 0);
  const off = env.by('ad').pop().data;
  assert.deepEqual([off.on, off.provisional, off.reason], [false, false, 'media-changed']);
  await (await env.win.fetch('https://h.example/sync.ttml2')).text();
  mediaEvent(video, 'loadedmetadata');
  mediaEvent(video, 'playing');
  await settle(env);
  await replyRounds(env);
  await playTo(env, video, 22.5);
  assert.deepEqual(env.by('render').pop().data.ids, ['c4']);
  assert.ok(hideStyleOf(env));
  assert.equal(statusOf(env), '');
  assert.equal(env.by('align').length, 0);
  assert.deepEqual(env.by('error'), []);
});

test('廣告後暫定偏移：片中廣告播放中跳轉過 → 不套廣告長度、進「不可信」：藏譯文、露出原生字幕；超過 20 秒沒樣本也不收「對齊中」、不判字幕關閉；第 2 句落在錨定窗口內就先暫定顯示、第 4 句證實', async () => {
  const { env, player, video } = await syncedAt165('57'.repeat(32));
  await nativeAt(env, player, video, 188, null);
  const ad = addAd(env, player);
  await playTo(env, video, 188);
  await playTo(env, video, 200);
  await seekTo(env, video, 220);
  for (let t = 225; t < 248; t += 5) await playTo(env, video, t);
  ad.remove();
  await playTo(env, video, 248);
  const off = env.by('ad').pop().data;
  assert.deepEqual([off.base, off.provisional, off.reason], ['confirmed', false, 'seeked']);
  assert.equal(hideStyleOf(env), null);
  assert.equal(statusOf(env), 'Syncing subtitles…');
  for (let t = 250; t <= 274; t += 2) await playTo(env, video, t);
  assert.equal(offsOf(env), 0, '舊偏移的位置有台詞也不判關閉');
  assert.equal(statusOf(env), 'Syncing subtitles…', '藏著譯文時「對齊中」掛到確認為止');
  await nativeAt(env, player, video, 275.6, '台詞10');   // 廣告後第一句：不取
  assert.equal(hideStyleOf(env), null);
  await nativeAt(env, player, video, 279.6, '台詞11');
  // 廣告前後播放時間差 60 秒（含跳轉）→ 窗口 [164.1, 226.5] 秒；225.6 秒在窗口內
  const a = env.by('align').pop().data;
  assert.deepEqual([a.why, a.source, a.autoMs, a.from], ['ad-anchor', 'sample', 225600, 165300]);
  assert.ok(hideStyleOf(env), '暫定：顯示譯文');
  await nativeAt(env, player, video, 283.6, '台詞12');
  await nativeAt(env, player, video, 287.6, '台詞13');
  const c = env.by('align').pop().data;
  assert.deepEqual([c.why, c.source, c.autoMs], ['verify', 'sample', 225600]);
  assert.ok(hideStyleOf(env));
  assert.equal(statusOf(env), '');
  assert.equal(offsOf(env), 0);
  assert.deepEqual(env.by('error'), []);
});

for (const [label, endSec] of [['播放時間倒退（≤ 0）', 180], ['超過 10 分鐘', 188 + 601]]) {
  test(`廣告後暫定偏移：廣告長度不合理（${label}）→ bad-duration、進「不可信」藏譯文，樣本確認後恢復`, async () => {
    const { env, player, video } = await syncedAt165(endSec === 180 ? '58'.repeat(32) : '59'.repeat(32));
    await nativeAt(env, player, video, 188, null);
    const ad = addAd(env, player);
    await playTo(env, video, 188);
    ad.remove();
    await playTo(env, video, endSec);
    const off = env.by('ad').pop().data;
    assert.deepEqual([off.base, off.provisional, off.reason, off.durMs], ['confirmed', false, 'bad-duration', Math.round((endSec - 188) * 1000)]);
    assert.equal(hideStyleOf(env), null);
    // 實際偏移 endSec − 21.7 秒（播放時間 endSec＝正片 21.7 秒）
    const shift = endSec - 22;
    await nativeAt(env, player, video, shift + 22.3, '台詞3');
    await nativeAt(env, player, video, shift + 26.3, '台詞4');
    await nativeAt(env, player, video, shift + 30.3, '台詞5');
    await nativeAt(env, player, video, shift + 34.3, '台詞6');
    const c = env.by('align').pop().data;
    assert.deepEqual([c.why, c.source, c.autoMs], ['confirm', 'sample', Math.round(shift * 1000) + 300]);
    assert.ok(hideStyleOf(env));
    assert.deepEqual(env.by('error'), []);
  });
}

test('廣告後暫定偏移：暫定期間「對齊中」到期（20 秒）後恢復判斷字幕關閉——暫定偏移下有台詞、一直沒有原生字幕 → 判 off（藏譯文、提示打開字幕）', async () => {
  const { env, player, video } = await syncedAt165('5a'.repeat(32));
  await nativeAt(env, player, video, 188, null);
  const ad = addAd(env, player);
  await playTo(env, video, 188);
  ad.remove();
  await playTo(env, video, 248);
  assert.equal(env.by('align').pop().data.autoMs, 225300);
  // 使用者關了播放器字幕：「對齊中」期間（到 268 秒）不判
  for (let t = 249; t <= 267; t += 1.5) await playTo(env, video, t);
  assert.equal(offsOf(env), 0, '「對齊中」期間不判關閉');
  assert.ok(hideStyleOf(env));
  // 到期後：暫定偏移下第 10 句在播放 271.3–273.3 秒，一直沒有原生字幕 → off
  for (const t of [268.5, 269.5, 270.5, 271.5, 272.0, 272.5, 273.0]) await playTo(env, video, t);
  assert.equal(env.by('native-captions').pop()?.data.state, 'off');
  assert.equal(hideStyleOf(env), null, '判 off：藏譯文');
  assert.equal(statusOf(env), 'Turn on subtitles in the player');
  assert.deepEqual(env.by('error'), []);
});

test('廣告後暫定偏移：暫定偏大 0.5 秒 → 樣本往下微調（refine）；「對齊中」到期後原生字幕照常出現 → 不誤判關閉', async () => {
  const { env, player, video } = await syncedAt165('5c'.repeat(32));
  await nativeAt(env, player, video, 188, null);
  const ad = addAd(env, player);
  await playTo(env, video, 188);
  ad.remove();
  await playTo(env, video, 248);
  assert.equal(env.by('align').pop().data.autoMs, 225300);
  // 實際偏移 224.8 秒（第 i 句在播放 234.8＋4i 秒）；廣告後前 18 秒剛好沒有原生字幕（「對齊中」期間）
  for (let t = 249; t <= 266; t += 1.5) await playTo(env, video, t);
  await nativeAt(env, player, video, 266.8, '台詞8');    // 廣告後第一句：不取
  for (const t of [268.5, 269.5, 270.5]) await playTo(env, video, t);
  assert.equal(statusOf(env), '', '超過 20 秒：「對齊中」收起');
  assert.ok(hideStyleOf(env), '暫定偏移：照常顯示');
  await nativeAt(env, player, video, 270.8, '台詞9');
  for (const t of [271.5, 272.5, 273.5]) await playTo(env, video, t);
  await nativeAt(env, player, video, 274.8, '台詞10');
  assert.equal(offsOf(env), 0, '原生字幕照常出現：不判關閉');
  await nativeAt(env, player, video, 278.8, '台詞11');
  const r = env.by('align').pop().data;
  assert.deepEqual([r.why, r.source, r.autoMs, r.from], ['refine', 'sample', 224800, 225300]);
  assert.equal(offsOf(env), 0);
  assert.ok(hideStyleOf(env));
  assert.deepEqual(env.by('error'), []);
});

test('廣告後暫定偏移：實際廣告比倒數多 5 秒 → 樣本推翻（confirm）改用新偏移', async () => {
  const { env, player, video } = await syncedAt165('5b'.repeat(32));
  await nativeAt(env, player, video, 188, null);
  const ad = addAd(env, player);
  await playTo(env, video, 188);
  ad.remove();
  await playTo(env, video, 248);
  assert.equal(env.by('align').pop().data.autoMs, 225300);
  // 實際偏移 230.3 秒
  await nativeAt(env, player, video, 252.3, '台詞3');
  await nativeAt(env, player, video, 256.3, '台詞4');
  await nativeAt(env, player, video, 260.3, '台詞5');
  await nativeAt(env, player, video, 264.3, '台詞6');
  const c = env.by('align').pop().data;
  assert.deepEqual([c.why, c.source, c.autoMs, c.from], ['confirm', 'sample', 230300, 225300]);
  assert.equal(statusOf(env), '');
  await playTo(env, video, 272.8);
  assert.deepEqual(env.by('render').pop().data.ids, ['c9'], '272.8 − 230.3 = 42.5 秒（暫定偏移會是 47.5 秒的第 10 句）');
  assert.deepEqual(env.by('error'), []);
});

// 片中廣告跳轉後的錨（plans/yakuru-prime-ad-anchor.md）共用：偏移 165.3 秒已確認 → 188 秒廣告開始 → 200 秒時 Prime 自己往前跳 7.9 秒
// （真機）→ 309 秒廣告結束：廣告前後播放時間差 121 秒（含跳轉）→ 窗口 [164.1, 287.5] 秒。jumpTo／endSec 可改成使用者拖進度條
async function adWithJump(secret, o = {}) {
  const { jumpTo = 207.9, endSec = 309, ttml = SYNC_TTML } = o;
  const { env, player, video } = await syncedAt165(secret, 175.3, ttml);
  await nativeAt(env, player, video, 188, null);
  const ad = addAd(env, player);
  await playTo(env, video, 188);
  await playTo(env, video, 200);
  await seekTo(env, video, jumpTo);
  for (let t = Math.ceil(jumpTo); t < endSec; t += 5) await playTo(env, video, t);
  ad.remove();
  await playTo(env, video, endSec);
  const off = env.by('ad').pop().data;
  assert.deepEqual([off.on, off.base, off.provisional, off.reason, off.durMs], [false, 'confirmed', false, 'seeked', Math.round((endSec - 188) * 1000)]);
  assert.equal(hideStyleOf(env), null, '廣告長度不可信：藏譯文');
  return { env, player, video };
}
const anchorsOf = (env) => env.by('align').filter((d) => d.data.why === 'ad-anchor');

test('片中廣告後的錨：廣告中 Prime 自己往前跳 7.9 秒（真機）→ 廣告長度不採用，但廣告後第 2 句只有一處、落在錨定窗口內 → 先暫定顯示譯文；第 4 句證實；暫定期間不掛「對齊中」，但到期前照舊不判字幕關閉', async () => {
  const { env, player, video } = await adWithJump('61'.repeat(32));
  // 實際偏移 165.3＋113.1＝278.4 秒（原生字幕晚 0.3 秒出現：第 i 句在播放 288.7＋4i 秒）
  await nativeAt(env, player, video, 312.7, '台詞6');   // 廣告後第一句：照舊不取
  assert.equal(anchorsOf(env).length, 0);
  assert.equal(hideStyleOf(env), null);
  await nativeAt(env, player, video, 316.7, '台詞7');
  const a = env.by('align').pop().data;
  assert.deepEqual([a.why, a.source, a.autoMs, a.from], ['ad-anchor', 'sample', 278700, 165300]);
  assert.ok(hideStyleOf(env), '第 2 句：顯示譯文');
  assert.deepEqual(env.by('render').pop().data.ids, ['c8'], '316.7 − 278.7 = 38 秒＝第 8 句');
  assert.equal(statusOf(env), '', '暫定：譯文顯示中，不掛「對齊中」（缺失判定仍照廣告結束後 20 秒暫停）');
  // 原生字幕拿掉 1.7 秒（暫定偏移下第 8 句還在講）：「對齊中」期間不判關閉
  await nativeAt(env, player, video, 317.0, null);
  for (const t of [317.5, 318.0, 318.5, 318.7]) await playTo(env, video, t);
  assert.equal(offsOf(env), 0);
  assert.ok(hideStyleOf(env));
  await nativeAt(env, player, video, 320.7, '台詞8');
  await nativeAt(env, player, video, 324.7, '台詞9');
  const v = env.by('align').pop().data;
  assert.deepEqual([v.why, v.source, v.autoMs, v.from], ['verify', 'sample', 278700, 278700], '暫定那句也算數：再 2 句就證實');
  assert.equal(statusOf(env), '');
  assert.ok(hideStyleOf(env));
  assert.equal(anchorsOf(env).length, 1);
  assert.equal(offsOf(env), 0);
  assert.deepEqual(env.by('error'), []);
});

for (const [label, ttml, firstAnchored] of [
  ['台詞7 在字幕檔裡另有一處（落在窗口外）', SYNC_TTML.replace('>台詞60<', '>台詞7<'), '台詞8'],
  ['台詞7 在字幕檔裡另有一處（也落在窗口內、和這處差 20 秒）', SYNC_TTML.replace('>台詞12<', '>台詞7<'), '台詞8'],
]) {
  test(`片中廣告後的錨：重複台詞——${label} → 這句不暫定（分不出是哪一處）、照樣藏著；下一句只有一處 → 暫定`, async () => {
    const { env, player, video } = await adWithJump(label.includes('窗口外') ? '62'.repeat(32) : '63'.repeat(32), { ttml });
    await nativeAt(env, player, video, 312.7, '台詞6');
    await nativeAt(env, player, video, 316.7, '台詞7');
    assert.equal(anchorsOf(env).length, 0, '有一處候選在窗口外、或窗口內兩處不一致：不採用');
    assert.equal(hideStyleOf(env), null, '照樣藏著');
    await nativeAt(env, player, video, 320.7, firstAnchored);
    const a = env.by('align').pop().data;
    assert.deepEqual([a.why, a.autoMs], ['ad-anchor', 278700]);
    assert.ok(hideStyleOf(env));
    await nativeAt(env, player, video, 324.7, '台詞9');
    await nativeAt(env, player, video, 328.7, '台詞10');
    assert.deepEqual([env.by('align').pop().data.why, env.by('align').pop().data.autoMs], ['verify', 278700]);
    assert.deepEqual(env.by('error'), []);
  });
}

test('片中廣告後的錨：正確偏移落在窗口外（Prime 退回廣告開始點之前）→ 每句都不暫定、照樣藏著，回到現行的連續 3 句確認', async () => {
  const { env, player, video } = await adWithJump('64'.repeat(32));
  // 實際偏移 150.3 秒（< 窗口下緣 164.1 秒）：第 i 句在播放 160.3＋4i 秒
  await nativeAt(env, player, video, 312.3, '台詞38');   // 不取
  await nativeAt(env, player, video, 316.3, '台詞39');
  await nativeAt(env, player, video, 320.3, '台詞40');
  assert.equal(anchorsOf(env).length, 0);
  assert.equal(hideStyleOf(env), null, '照樣藏著');
  await nativeAt(env, player, video, 324.3, '台詞41');
  const c = env.by('align').pop().data;
  assert.deepEqual([c.why, c.source, c.autoMs], ['confirm', 'sample', 150300]);
  assert.ok(hideStyleOf(env));
  assert.equal(anchorsOf(env).length, 0);
  assert.deepEqual(env.by('error'), []);
});

test('片中廣告後的錨：使用者在廣告中把進度條拖很遠（廣告前後播放時間差超過 10 分鐘）→ 不建窗口、不暫定；照舊第 4 句確認才顯示', async () => {
  const { env, player, video } = await adWithJump('65'.repeat(32), { jumpTo: 890, endSec: 900 });
  // 實際偏移 600.3 秒（就算建了窗口也會落在裡面：這支測的是上限）
  await nativeAt(env, player, video, 902.3, '台詞73');   // 不取
  await nativeAt(env, player, video, 906.3, '台詞74');
  await nativeAt(env, player, video, 910.3, '台詞75');
  assert.equal(anchorsOf(env).length, 0);
  assert.equal(hideStyleOf(env), null);
  await nativeAt(env, player, video, 914.3, '台詞76');
  const c = env.by('align').pop().data;
  assert.deepEqual([c.why, c.source, c.autoMs], ['confirm', 'sample', 600300]);
  assert.ok(hideStyleOf(env));
  assert.deepEqual(env.by('error'), []);
});

test('片中廣告後的錨：暫定後下一句和暫定偏移差超過 1.2 秒 → 推翻：藏回、標籤回「對齊中」、不再用窗口暫定；再來一句不一致的也不出錯；之後連續 3 句確認新偏移才顯示', async () => {
  const { env, player, video } = await adWithJump('66'.repeat(32));
  for (let t = 310; t <= 330; t += 2) await playTo(env, video, t);   // 廣告結束 21 秒都沒有原生字幕（「對齊中」照舊掛著）
  assert.equal(statusOf(env), 'Syncing subtitles…');
  await nativeAt(env, player, video, 332.7, '台詞11');   // 不取
  await nativeAt(env, player, video, 336.7, '台詞12');
  assert.deepEqual([env.by('align').pop().data.why, env.by('align').pop().data.autoMs], ['ad-anchor', 278700]);
  assert.ok(hideStyleOf(env));
  assert.equal(statusOf(env), '', '暫定：「對齊中」照廣告結束後 20 秒到期、不延長');
  // 下一句：偏移 281.7 秒（差 3 秒）→ 推翻
  await nativeAt(env, player, video, 343.7, '台詞13');
  const r = env.by('align').pop().data;
  assert.deepEqual([r.why, r.source, r.autoMs, r.from], ['anchor-rejected', 'sample', 165300, 278700], '還原成廣告前的偏移、不可信');
  assert.equal(hideStyleOf(env), null, '推翻：藏回');
  assert.equal(statusOf(env), 'Syncing subtitles…');
  // 再來一句不一致的（285.0 秒，仍在窗口內）：不再暫定、不出錯
  await nativeAt(env, player, video, 351.0, '台詞14');
  assert.equal(anchorsOf(env).length, 1, '推翻後不再用窗口暫定');
  assert.equal(env.by('align').pop().data.why, 'anchor-rejected');
  assert.equal(hideStyleOf(env), null);
  for (const t of [351.5, 352.5, 353.5]) await playTo(env, video, t);
  assert.equal(offsOf(env), 0, '不可信：不判關閉');
  // 新偏移 281.7 秒連續 3 句 → 確認（台詞15 剛好沒看到）
  await nativeAt(env, player, video, 355.7, '台詞16');
  await nativeAt(env, player, video, 359.7, '台詞17');
  assert.equal(hideStyleOf(env), null);
  await nativeAt(env, player, video, 363.7, '台詞18');
  const c = env.by('align').pop().data;
  assert.deepEqual([c.why, c.source, c.autoMs], ['confirm', 'sample', 281700]);
  assert.ok(hideStyleOf(env));
  assert.equal(statusOf(env), '');
  assert.deepEqual(env.by('error'), []);
});

test('片中廣告後的錨（Codex 審查）：暫定 165.8 秒、證實前一句 164.4 秒推翻 → 還原的 165.3 秒和三句都「接近」，但推翻那一拍不確認、照樣藏著；之後連續 3 句才確認', async () => {
  // 188 秒廣告開始、200 秒跳轉、210 秒結束 → 窗口 [164.1, 188.5] 秒
  const { env, player, video } = await adWithJump('6b'.repeat(32), { jumpTo: 200, endSec: 210 });
  await nativeAt(env, player, video, 211.8, '台詞9');    // 不取
  await nativeAt(env, player, video, 215.8, '台詞10');
  assert.deepEqual([env.by('align').pop().data.why, env.by('align').pop().data.autoMs], ['ad-anchor', 165800]);
  await nativeAt(env, player, video, 219.8, '台詞11');   // 一致：還沒證實
  assert.ok(hideStyleOf(env));
  await nativeAt(env, player, video, 222.4, '台詞12');   // 164.4 秒：和暫定差 1.4 秒 → 推翻
  const r = env.by('align').pop().data;
  assert.deepEqual([r.why, r.autoMs, r.from], ['anchor-rejected', 165300, 165800], '推翻那一拍不確認、不微調');
  assert.equal(hideStyleOf(env), null, '推翻：藏回');
  await nativeAt(env, player, video, 226.4, '台詞13');
  assert.equal(env.by('align').pop().data.why, 'anchor-rejected');
  assert.equal(hideStyleOf(env), null, '推翻那句＋1 句：還不夠 3 句');
  await nativeAt(env, player, video, 230.4, '台詞14');
  const c = env.by('align').pop().data;
  assert.ok(['confirm', 'refine'].includes(c.why), c.why);
  assert.equal(c.autoMs, 164400);
  assert.ok(hideStyleOf(env), '連續 3 句：確認後顯示');
  assert.deepEqual(env.by('error'), []);
});

test('片中廣告後的錨：暫定期間使用者跳轉 → 撤銷、還原廣告前的偏移並藏回；錨清掉，跳轉後不再用窗口暫定', async () => {
  const { env, player, video } = await adWithJump('67'.repeat(32));
  await nativeAt(env, player, video, 312.7, '台詞6');
  await nativeAt(env, player, video, 316.7, '台詞7');
  assert.equal(env.by('align').pop().data.why, 'ad-anchor');
  await seekTo(env, video, 330.7);   // 使用者往後跳 14 秒（偏移其實沒變）
  const inv = env.by('align').pop().data;
  assert.deepEqual([inv.why, inv.source, inv.base, inv.autoMs, inv.from], ['provisional-invalidated', 'seek', 'confirmed', 165300, 278700]);
  assert.equal(hideStyleOf(env), null);
  await nativeAt(env, player, video, 332.7, '台詞11');   // 跳轉後第一句：不取
  await nativeAt(env, player, video, 336.7, '台詞12');
  assert.equal(anchorsOf(env).length, 1, '錨已清掉：不再暫定');
  assert.equal(hideStyleOf(env), null);
  await nativeAt(env, player, video, 340.7, '台詞13');
  await nativeAt(env, player, video, 344.7, '台詞14');
  assert.deepEqual([env.by('align').pop().data.why, env.by('align').pop().data.autoMs], ['confirm', 278700]);
  assert.ok(hideStyleOf(env));
  assert.deepEqual(env.by('error'), []);
});

test('片中廣告後的錨：片頭廣告（沒有偏移）中跳轉 → reason seeked、不建窗口：照舊用 0 偏移顯示譯文、不暫定，3 句樣本確認', async () => {
  const secret = '68'.repeat(32);
  const env = makeEnv({ href: DETAIL, gmStore: store(secret), pageFetch: async () => new Response(SYNC_TTML, { status: 200 }) });
  const { player, video } = await openPlaying(env, secret);
  video.currentTime = 0.2;
  await (await env.win.fetch('https://h.example/sync.ttml2')).text();
  await settle(env);
  await replyRounds(env);
  const ad = addAd(env, player);
  await playTo(env, video, 0.4);
  await seekTo(env, video, 5);
  for (let t = 10; t <= 60; t += 10) await playTo(env, video, t);
  ad.remove();
  await playTo(env, video, 60.4);
  const off = env.by('ad').pop().data;
  assert.deepEqual([off.base, off.provisional, off.reason], ['none', false, 'seeked']);
  assert.ok(hideStyleOf(env), '不藏譯文');
  // 實際偏移 60.3 秒
  await nativeAt(env, player, video, 70.3, '台詞0');   // 不取
  await nativeAt(env, player, video, 74.3, '台詞1');
  assert.equal(anchorsOf(env).length, 0, '沒有窗口：不暫定');
  assert.equal(env.by('align').length, 0);
  assert.ok(hideStyleOf(env));
  await nativeAt(env, player, video, 78.3, '台詞2');
  await nativeAt(env, player, video, 82.3, '台詞3');
  assert.deepEqual([env.by('align').pop().data.why, env.by('align').pop().data.autoMs], ['confirm', 60300]);
  assert.equal(anchorsOf(env).length, 0);
  assert.deepEqual(env.by('error'), []);
});

test('片中廣告後的錨：片頭廣告的暫定偏移還沒確認就來片中廣告＋跳轉 → 錨定暫定 → 使用者跳轉撤銷時回到最早的回退點（沒有偏移、照常顯示），不是藏譯文', async () => {
  const secret = '69'.repeat(32);
  const env = makeEnv({ href: DETAIL, gmStore: store(secret), pageFetch: async () => new Response(SYNC_TTML, { status: 200 }) });
  const { player, video } = await openPlaying(env, secret);
  video.currentTime = 0.2;
  await (await env.win.fetch('https://h.example/sync.ttml2')).text();
  await settle(env);
  await replyRounds(env);
  const ad1 = addAd(env, player);
  await playTo(env, video, 0.4);
  for (let t = 10; t <= 30; t += 10) await playTo(env, video, t);
  ad1.remove();
  await playTo(env, video, 30.4);
  const pa = env.by('align').pop().data;
  assert.deepEqual([pa.why, pa.base, pa.autoMs], ['ad-provisional', 'none', 30000]);
  // 片中廣告（還沒有樣本確認）：60 秒開始、70 秒 Prime 往前跳 7.9 秒、181 秒結束 → 窗口 [28.8, 152.2] 秒
  const ad2 = addAd(env, player);
  await playTo(env, video, 60);
  await playTo(env, video, 70);
  await seekTo(env, video, 77.9);
  for (let t = 80; t < 181; t += 5) await playTo(env, video, t);
  ad2.remove();
  await playTo(env, video, 181);
  const off = env.by('ad').pop().data;
  assert.deepEqual([off.base, off.provisional, off.reason], ['provisional', false, 'seeked']);
  assert.equal(hideStyleOf(env), null);
  // 實際偏移 143.1 秒（原生字幕晚 0.3 秒）
  await nativeAt(env, player, video, 181.4, '台詞7');   // 不取
  await nativeAt(env, player, video, 185.4, '台詞8');
  assert.deepEqual([env.by('align').pop().data.why, env.by('align').pop().data.autoMs, env.by('align').pop().data.from], ['ad-anchor', 143400, 30000]);
  assert.ok(hideStyleOf(env));
  await seekTo(env, video, 250);
  const inv = env.by('align').pop().data;
  assert.deepEqual([inv.why, inv.source, inv.base, inv.autoMs], ['provisional-invalidated', 'seek', 'none', 0], '回到片頭廣告之前：沒有偏移');
  assert.ok(hideStyleOf(env), '不藏譯文（不是不可信）');
  assert.deepEqual(env.by('error'), []);
});

test('片中廣告後的錨：跳轉診斷 seek（seeking／seeked 各一行）只有世代、事件種類、播放時間、跳之前的播放時間、是否廣告中、對齊狀態，不含字幕文字', async () => {
  const { env } = await adWithJump('6a'.repeat(32));
  const sk = env.by('seek').map((d) => d.data);
  assert.ok(sk.length >= 2);
  const [a, b] = sk.slice(-2);
  assert.deepEqual(Object.keys(a).sort(), ['ad', 'gen', 'prevMs', 'state', 'tMs', 'type']);
  assert.deepEqual([a.type, a.tMs, a.prevMs, a.ad, a.state], ['seeking', 207900, 200000, true, 'confirmed']);
  assert.deepEqual([b.type, b.tMs, b.ad], ['seeked', 207900, true]);
  for (const d of sk) {
    assert.ok(['seeking', 'seeked'].includes(d.type));
    assert.ok(['none', 'confirmed', 'provisional', 'untrusted'].includes(d.state));
    assert.equal(typeof d.ad, 'boolean');
    for (const k of ['gen', 'tMs']) assert.ok(Number.isFinite(d[k]), k);
    assert.ok(d.prevMs === null || Number.isFinite(d.prevMs));
  }
  assert.ok(!JSON.stringify(env.logs).includes('台詞'), '診斷不含字幕文字');
  assert.deepEqual(env.by('error'), []);
});

// 「字幕對齊中…」只在偏移不可信（譯文藏著）時掛；暫定偏移譯文照常顯示，不掛（真機：廣告後譯文已對、標籤卻掛 12 秒）
const statusKeysSince = (env, n) => env.by('status').slice(n).map((d) => d.data.key);

test('「字幕對齊中…」只在不可信時掛：片中廣告結束套用暫定偏移 → 譯文顯示、標籤收著（status 診斷沒有 aligning）；暫定被跳轉撤銷 → 不可信、藏譯文、標籤「字幕對齊中…」到樣本確認', async () => {
  const { env, player, video } = await syncedAt165('6d'.repeat(32));
  await nativeAt(env, player, video, 188, null);
  const ad = addAd(env, player);
  await playTo(env, video, 188);
  assert.equal(statusOf(env), 'Ad playing');
  const nStatus = env.by('status').length;
  ad.remove();
  await playTo(env, video, 248);
  assert.deepEqual([env.by('align').pop().data.why, env.by('align').pop().data.autoMs], ['ad-provisional', 225300]);
  assert.ok(hideStyleOf(env), '暫定：顯示譯文');
  assert.equal(statusOf(env), '', '暫定：不掛「對齊中」');
  for (let t = 249; t <= 258; t += 1.5) await playTo(env, video, t);
  await nativeAt(env, player, video, 259.3, '台詞6');   // 廣告後第一句：不取
  assert.equal(statusOf(env), '');
  assert.ok(!statusKeysSince(env, nStatus).includes('aligning'), '暫定期間 status 診斷不出現 aligning');
  // 使用者往前跳：暫定撤銷 → 還原廣告前的偏移、不可信 → 藏譯文、掛「對齊中」
  await seekTo(env, video, 262);
  const inv = env.by('align').pop().data;
  assert.deepEqual([inv.why, inv.base, inv.autoMs, inv.from], ['provisional-invalidated', 'confirmed', 165300, 225300]);
  assert.equal(hideStyleOf(env), null, '不可信：藏譯文');
  assert.equal(statusOf(env), 'Syncing subtitles…');
  assert.equal(env.by('status').pop().data.key, 'aligning');
  // 實際偏移仍是 225.3 秒：台詞i 在播放 235.3＋4i 秒
  await nativeAt(env, player, video, 263.3, '台詞7');   // 跳轉後第一句：不取
  await nativeAt(env, player, video, 267.3, '台詞8');
  await nativeAt(env, player, video, 271.3, '台詞9');
  assert.equal(statusOf(env), 'Syncing subtitles…', '還沒確認：照樣掛著');
  await nativeAt(env, player, video, 275.3, '台詞10');
  assert.deepEqual([env.by('align').pop().data.why, env.by('align').pop().data.autoMs], ['confirm', 225300]);
  assert.ok(hideStyleOf(env));
  assert.equal(statusOf(env), '');
  assert.deepEqual(env.by('error'), []);
});

test('「字幕對齊中…」只在不可信時掛：片中廣告中跳轉、廣告後沒有句子落在錨定窗口內 → 不可信：標籤一直掛著（超過 20 秒也不收）到樣本確認；錨定暫定被推翻 → 回到不可信、標籤重新出現', async () => {
  // 沒窗口命中：實際偏移 150.3 秒（< 窗口下緣 164.1 秒），台詞i 在播放 160.3＋4i 秒
  {
    const { env, player, video } = await adWithJump('6e'.repeat(32));
    assert.equal(statusOf(env), 'Syncing subtitles…');
    assert.equal(env.by('status').pop().data.key, 'aligning');
    for (let t = 310; t <= 331; t += 3) await playTo(env, video, t);
    assert.equal(statusOf(env), 'Syncing subtitles…', '不可信：超過 20 秒照樣掛著');
    await nativeAt(env, player, video, 332.3, '台詞43');   // 不取
    await nativeAt(env, player, video, 336.3, '台詞44');
    await nativeAt(env, player, video, 340.3, '台詞45');
    assert.equal(anchorsOf(env).length, 0, '沒有窗口命中');
    assert.equal(hideStyleOf(env), null);
    assert.equal(statusOf(env), 'Syncing subtitles…');
    await nativeAt(env, player, video, 344.3, '台詞46');
    assert.deepEqual([env.by('align').pop().data.why, env.by('align').pop().data.autoMs], ['confirm', 150300]);
    assert.equal(statusOf(env), '');
    assert.deepEqual(env.by('error'), []);
  }
  // 錨定暫定 → 推翻：實際偏移先像 278.7 秒、下一句變 281.7 秒
  {
    const { env, player, video } = await adWithJump('7b'.repeat(32));
    assert.equal(statusOf(env), 'Syncing subtitles…');
    await nativeAt(env, player, video, 312.7, '台詞6');   // 不取
    await nativeAt(env, player, video, 316.7, '台詞7');
    assert.deepEqual([env.by('align').pop().data.why, env.by('align').pop().data.autoMs], ['ad-anchor', 278700]);
    assert.ok(hideStyleOf(env), '錨定暫定：顯示譯文');
    assert.equal(statusOf(env), '', '錨定暫定：不掛「對齊中」（廣告結束後 20 秒內也一樣）');
    assert.notEqual(env.by('status').pop().data.key, 'aligning');
    await nativeAt(env, player, video, 323.7, '台詞8');   // 281.7 秒：差 3 秒 → 推翻
    assert.equal(env.by('align').pop().data.why, 'anchor-rejected');
    assert.equal(hideStyleOf(env), null, '推翻：藏回');
    assert.equal(statusOf(env), 'Syncing subtitles…', '推翻：標籤重新出現');
    assert.equal(env.by('status').pop().data.key, 'aligning');
    assert.deepEqual(env.by('error'), []);
  }
});

test('0.14.3 修訂1：沒有廣告標記就不是廣告——沒有台詞的長靜默照常；對不到字幕檔的原生字幕只是不取樣（譯文照舊顯示）；關了字幕顯示「請打開播放器的字幕」', async () => {
  const secret = '5e'.repeat(32);
  const env = makeEnv({ href: DETAIL, gmStore: store(secret), pageFetch: async () => new Response(SYNC_TTML, { status: 200 }) });
  const { player, video } = await openPlaying(env, secret);
  video.currentTime = 9;
  await (await env.win.fetch('https://h.example/sync.ttml2')).text();
  await settle(env);
  replyAll(env);
  await settle(env);
  await nativeAt(env, player, video, 10.3, '台詞0');
  assert.ok(hideStyleOf(env));
  await nativeAt(env, player, video, 12.2, null);
  for (const t of [12.6, 13.0, 13.4, 13.8]) await playTo(env, video, t);
  assert.equal(env.by('ad').length, 0);
  assert.ok(hideStyleOf(env), '靜默：照常');
  assert.equal(statusOf(env), '');
  await nativeAt(env, player, video, 14.4, '（字幕檔裡沒有的字）');
  assert.ok(hideStyleOf(env));
  assert.deepEqual(env.by('render').pop().data.ids, ['c2']);
  assert.equal(statusOf(env), '');
  await nativeAt(env, player, video, 14.5, null);
  for (const t of [15.0, 15.4, 15.8]) await playTo(env, video, t);
  assert.equal(env.by('native-captions').pop()?.data.state, 'off');
  assert.equal(statusOf(env), 'Turn on subtitles in the player');
  assert.equal(env.by('ad').length, 0);
  assert.deepEqual(env.by('error'), []);
});

test('0.14.3 步驟4、修訂4、5：Alt＋逗號提早、Alt＋句點延後每次 0.5 秒、±10 秒；從目前生效的值（offsetMs 是全域預設）開始加減、存在 GM（作品＋字幕軌）；重新載入沿用、換字幕軌不帶過去；輸入框、輸入法、Ctrl／Meta、沒按 Alt（單按 < >）、還沒抓到字幕都略過', async () => {
  const secret = '6f'.repeat(32);
  const gm = store(secret);
  const mk = () => makeEnv({ href: DETAIL, gmStore: gm, pageFetch: async () => new Response(SYNC_TTML, { status: 200 }) });
  const env = mk();
  const { video } = await openWith(env, secret, { subtitles: { offsetMs: 2000 } });
  const NONE = { keydown: false, keypress: false, keyup: false };
  const ALL = { keydown: true, keypress: true, keyup: true };
  assert.deepEqual(pressKey(env, '>'), NONE, '還沒抓到字幕 → 不攔，播放器照常收到');
  await settle(env);
  assert.equal(env.by('offset-manual').length, 0, '還沒抓到字幕 → 略過');
  video.currentTime = 24.2;
  await (await env.win.fetch('https://cf.example/v/track-a.ttml2?sig=S1')).text();
  await settle(env);
  await playTo(env, video, 24.2);
  assert.deepEqual(env.by('render').pop().data.ids, ['c4'], 'offsetMs 2000 是預設：24.2 − 2 = 22.2 秒');
  assert.deepEqual(pressKey(env, '>'), ALL, '由我們處理的那次按鍵，三個事件都不往下傳');
  await settle(env);
  assert.equal(lastToast(env), 'Subtitles 0.5 s later (now +2.5 s)');
  assert.deepEqual(env.by('render').pop().data.ids, [], '24.2 − 2.5 = 21.7 秒（兩句之間）');
  const stored = JSON.parse(gm.subOffsets);
  const keys = Object.keys(stored);
  assert.equal(keys.length, 1);
  assert.match(keys[0], /^0J0SQMKFG51K9S3UTU9SDEMT7D\|[0-9a-f]{8}$/);
  assert.equal(stored[keys[0]].ms, 2500);
  pressKey(env, '<');
  pressKey(env, '<');
  await settle(env);
  assert.equal(lastToast(env), 'Subtitles 0.5 s earlier (now +1.5 s)');
  assert.equal(layerOf(env).toasts.children.length, 1, '提示原地更新');
  // 略過條件
  const input = env.dom.document.createElement('input');
  env.dom.body.appendChild(input);
  const n0 = env.by('offset-manual').length;
  assert.deepEqual(pressKey(env, '<', { target: input }), NONE, '游標在輸入框 → 不攔');
  assert.deepEqual(pressKey(env, '<', { isComposing: true }), NONE);
  assert.deepEqual(pressKey(env, '<', { keyCode: 229 }), NONE);
  for (const m of ['ctrlKey', 'metaKey']) assert.deepEqual(pressKey(env, '<', { [m]: true }), NONE, m);
  assert.deepEqual(pressKey(env, '<', PLAIN_LT), NONE, '沒按 Alt：單按 < 不歸我們，留給播放器調播放速度');
  assert.deepEqual(pressKey(env, '>', PLAIN_GT), NONE, '沒按 Alt：單按 > 也一樣');
  assert.deepEqual(pressKey(env, '>', { altKey: false }), NONE, '單按句點');
  assert.equal(env.by('offset-manual').length, n0);
  assert.equal(JSON.parse(gm.subOffsets)[keys[0]].ms, 1500);
  // 同一次按鍵用實體鍵認：先放 Alt 再放句點，keyup 已經沒有 Alt，照樣不給播放器
  const NO_ALT = { altKey: false };
  assert.deepEqual(pressKey(env, '>', { per: { keyup: NO_ALT } }), ALL, '按下時被我們吃掉 → 放開時 Alt 已經放掉也吃掉');
  assert.deepEqual(pressKey(env, '>', { types: ['keydown'], ...NO_ALT, repeat: true }), { keydown: false }, '放開之後就不記了：之後的連發不會被當成同一次按鍵');
  assert.deepEqual(pressKey(env, '>', NO_ALT), NONE, '單按句點照常給播放器');
  // keyup 沒收到（視窗失焦）→ 不留到下一次
  assert.deepEqual(pressKey(env, '>', { types: ['keydown'] }), { keydown: true });
  for (const fn of [...(env.win.listeners.blur || [])]) fn({ type: 'blur' });
  assert.deepEqual(pressKey(env, '>', { types: ['keyup'], ...NO_ALT }), { keyup: false }, '失焦後清掉');
  assert.deepEqual(pressKey(env, '>', { types: ['keydown'] }), { keydown: true });
  assert.deepEqual(pressKey(env, '>', NO_ALT), NONE, '沒失焦事件也一樣：下一次按下不歸我們，就整次放行');
  // 按下時不歸我們（游標在輸入框）→ 後兩個事件不因為是那顆鍵就被擋
  assert.deepEqual(pressKey(env, '>', { per: { keydown: { target: input, composedPath: () => [input] } } }), NONE);
  // 按住連發途中先放開 Alt：重複的 keydown 已經沒有 Alt，還是同一次按鍵 → 照樣擋、不再調整；
  // 帶 Shift 的按法放開 Alt 後字元是 >，漏出去播放器會變速
  const n1 = env.by('offset-manual').length;
  assert.deepEqual(pressKey(env, '>', { types: ['keydown'], shiftKey: true, key: '>' }), { keydown: true });
  assert.deepEqual(pressKey(env, '>', { types: ['keydown'], shiftKey: true, key: '>', repeat: true }), { keydown: true }, 'Alt 還按著的連發：照常再調一次');
  assert.equal(env.by('offset-manual').length, n1 + 2);
  assert.deepEqual(pressKey(env, '>', { types: ['keydown'], shiftKey: true, key: '>', repeat: true, ctrlKey: true }), { keydown: true }, 'Alt 還按著、但這一下不歸我們（多按了 Ctrl）：同一次按鍵照樣擋');
  assert.equal(env.by('offset-manual').length, n1 + 2, '不歸我們的那一下不調整');
  assert.deepEqual(pressKey(env, '>', { types: ['keydown'], ...PLAIN_GT, repeat: true }), { keydown: true }, '放開 Alt 後的連發：擋掉');
  assert.deepEqual(pressKey(env, '>', { types: ['keydown'], ...PLAIN_GT, repeat: true }), { keydown: true }, '連續幾個都擋');
  assert.equal(env.by('offset-manual').length, n1 + 2, '放開 Alt 後的連發不再調整');
  assert.deepEqual(pressKey(env, '>', { types: ['keyup'], ...PLAIN_GT }), { keyup: true }, '這次按鍵的 keyup 也擋');
  assert.deepEqual(pressKey(env, '>', { types: ['keydown'], ...PLAIN_GT, repeat: true }), { keydown: false }, '放開之後，別的連發不歸我們');
  for (let i = 0; i < 5; i++) pressKey(env, '<');
  await settle(env);
  assert.equal(JSON.parse(gm.subOffsets)[keys[0]].ms, 1500, '上面多按的五次延後用五次提早抵回');
  // 到頂
  for (let i = 0; i < 30; i++) pressKey(env, '<');
  await settle(env);
  assert.equal(lastToast(env), 'Reached the ±10 s limit (now −10.0 s)');
  assert.equal(JSON.parse(gm.subOffsets)[keys[0]].ms, -10000);
  assert.deepEqual(env.by('error'), []);
  // 重新載入：同一部、同一條字幕軌（簽名不同）→ 沿用 −10 秒
  const env2 = mk();
  const p2 = await openWith(env2, secret, { subtitles: { offsetMs: 2000 } });
  p2.video.currentTime = 12.5;
  await (await env2.win.fetch('https://cf.example/v/track-a.ttml2?sig=S2')).text();
  await settle(env2);
  await playTo(env2, p2.video, 12.5);
  assert.deepEqual(env2.by('render').pop().data.ids, ['c4'], '12.5 + 10 = 22.5 秒');
  // 換字幕軌：回到全域預設 2000
  await (await env2.win.fetch('https://cf.example/v/track-b.ttml2?sig=S3')).text();
  await settle(env2);
  await playTo(env2, p2.video, 24.2);
  assert.deepEqual(env2.by('render').pop().data.ids, ['c4']);
  assert.deepEqual(env2.by('error'), []);
});

test('0.14.3 修訂5：網址沒有作品 ID（識別未確定）→ Alt＋逗號／句點照樣生效但只存在這次（不寫 GM）', async () => {
  const secret = '7a'.repeat(32);
  const gm = store(secret);
  const env = makeEnv({ href: 'https://www.primevideo.com/storefront', gmStore: gm, pageFetch: async () => new Response(SYNC_TTML, { status: 200 }) });
  const { video } = await openPlaying(env, secret);
  video.currentTime = 22.2;
  await (await env.win.fetch('https://cf.example/v/track-a.ttml2')).text();
  await settle(env);
  await playTo(env, video, 22.2);
  assert.deepEqual(env.by('render').pop().data.ids, ['c4']);
  pressKey(env, '>');
  await settle(env);
  assert.deepEqual(env.by('render').pop().data.ids, [], '22.2 − 0.5 = 21.7 秒');
  assert.equal(gm.subOffsets, undefined);
  assert.equal(env.by('offset-manual').pop().data.stored, 'session');
  assert.deepEqual(env.by('error'), []);
});

test('0.14.3 步驟3、修訂7：狀態標籤——讀取設定中 → 等待字幕 → 準備翻譯（等人名對照表）→ 翻譯中 0/1 → 目前位置翻好就收起；連不上伺服器 → 錯誤文字；字幕已是目標語言 → 顯示 5 秒後收起', async () => {
  const secret = '8b'.repeat(32);
  const env = makeEnv({ href: PV, gmStore: store(secret), glossary: 'manual', pageFetch: async () => new Response(SAMPLE, { status: 200 }) });
  const { player, video } = buildPlayer(env);
  env.clock.runTimers(300);
  player.classList.add('dv-player-fullscreen');
  await settle(env);
  assert.equal(statusOf(env), '讀取設定中…', '設定還沒讀到：照瀏覽器語言');
  reply(env.requests[0], 200, SETTINGS(secret));
  await settle(env);
  assert.equal(statusOf(env), 'Waiting for subtitles (turn them on in the player)');
  video.paused = false;
  video.dispatch('playing');
  await (await env.win.fetch('https://h.example/x.ttml2')).text();
  await settle(env);
  assert.equal(statusOf(env), 'Getting ready to translate…');
  const gl = env.requests.find((r) => r.path === '/translate/glossary');
  reply(gl, 200, echoGlossary(gl));
  await settle(env);
  assert.equal(statusOf(env), 'Translating 0/1');
  okReply(trOf(env)[0]);
  await settle(env);
  assert.equal(statusOf(env), '');
  const keys = env.by('status').map((d) => d.data.key);
  assert.deepEqual(keys, ['loadingSettings', 'waitingSubtitles', 'preparing', 'translating', null]);
  assert.deepEqual(env.by('error'), []);

  // 連不上伺服器
  const env2 = makeEnv({ href: PV, gmStore: store(secret), pageFetch: async () => new Response(SAMPLE, { status: 200 }) });
  const p2 = await openPlaying(env2, secret);
  await (await env2.win.fetch('https://h.example/x.ttml2')).text();
  await settle(env2);
  trOf(env2)[0].opts.onerror({});
  await playTo(env2, p2.video, 3.5);
  assert.equal(statusOf(env2), "Can't reach the translation server. Make sure it's running. If you have uninstalled Yakuru, remove this script in Tampermonkey.");

  // 字幕已是目標語言
  const env3 = makeEnv({ href: PV, gmStore: store(secret), pageFetch: async () => new Response(SAMPLE, { status: 200 }) });
  reply(env3.requests[0], 200, SETTINGS(secret, { general: { targetLang: 'ja' } }));
  const p3 = buildPlayer(env3);
  env3.clock.runTimers(300);
  p3.player.classList.add('dv-player-fullscreen');
  await settle(env3);
  await (await env3.win.fetch('https://h.example/x.ttml2')).text();
  await settle(env3);
  assert.equal(statusOf(env3), 'Subtitles are already in Japanese; not translating');
  env3.clock.runTimers(5000);
  await settle(env3);
  assert.equal(statusOf(env3), '');
  assert.deepEqual(env3.by('error'), []);
});

// ---------------------------------------------------------------------------
// 審查後的七個邊角時序（每條都先在原程式上失敗過）
// ---------------------------------------------------------------------------

const SAMPLE_B = SAMPLE.replace('二行目', '別の行');
const urlOf = (input) => (typeof input === 'string' ? input : input.url);
const PV = 'https://www.primevideo.com/detail/xyz';
const store = (secret) => ({ serverOrigin: 'http://127.0.0.1:9123', token: secret });
const trOf = (env) => env.requests.filter((r) => r.path === '/translate/subtitles');
// 61 句（第 i 句 i～i+0.8 秒）→ 3 段：c1–c30（0–29.8 秒）、c31–c60、c61
const MANY = (() => {
  const a = ['<tt xml:lang="ja"><body><div>'];
  for (let i = 0; i < 61; i++) a.push(`<p begin="${i}s" end="${i + 0.8}s">句${i}</p>`);
  a.push('</div></body></tt>');
  return a.join('');
})();
const okReply = (rec) => reply(rec, 200, { cues: rec.body.cues.map((c) => ({ id: c.id, text: `譯${c.id}` })) });

test('問題1：只關這個分頁的翻譯時換字幕軌／換集 → 照常更新目前的字幕；再開翻譯送的是最新那一份，也不誤跳「請打開字幕」', async () => {
  const secret = '4'.repeat(64);
  const env = makeEnv({
    href: PV, gmStore: store(secret),
    pageFetch: async (input) => new Response(urlOf(input).includes('/b.ttml2') ? SAMPLE_B : SAMPLE, { status: 200 }),
  });
  const { video } = await openPlaying(env, secret);
  await (await env.win.fetch('https://h.example/a.ttml2')).text();
  await settle(env);
  okReply(trOf(env)[0]);
  await settle(env);
  // 關翻譯 → 換字幕軌（播放器不會有 emptied）
  env.menu[1].fn();
  await settle(env);
  await (await env.win.fetch('https://h.example/b.ttml2')).text();
  await settle(env);
  assert.equal(trOf(env).length, 1, '關著不送翻譯');
  assert.equal(hideStyleOf(env), null, '關著不藏原生字幕');
  assert.equal(env.by('session-new').length, 2, '關著也照常更新目前是哪一份字幕');
  env.menu[1].fn();
  await settle(env);
  assert.equal(trOf(env).length, 2, '再開 → 翻最新那一份');
  assert.deepEqual(trOf(env)[1].body.cues.map((c) => c.text), ['（テスト）\nこんにちは', '別の行']);
  // 關翻譯 → 換集（emptied）→ 新一集字幕在關著時下載 → 再開
  env.menu[1].fn();
  await settle(env);
  video.dispatch('emptied');
  await settle(env);
  await (await env.win.fetch('https://h.example/a.ttml2')).text();
  await settle(env);
  assert.equal(trOf(env).length, 2);
  env.menu[1].fn();
  await settle(env);
  assert.equal(trOf(env).length, 3, '再開 → 翻新一集');
  env.clock.runTimers(8000);
  assert.equal(env.by('toast').filter((d) => d.data.key === 'needSubtitles').length, 0, '字幕其實開著，不跳「請打開字幕」');
  assert.deepEqual(env.by('error'), []);

  // primeVideo=false 時就算使用者也關了翻譯，仍然不讀副本
  let clones = 0;
  const env2 = makeEnv({
    href: PV, gmStore: store(secret),
    pageFetch: async () => {
      const r = new Response(SAMPLE, { status: 200 });
      const orig = r.clone.bind(r);
      r.clone = () => { clones++; return orig(); };
      return r;
    },
  });
  reply(env2.requests[0], 200, SETTINGS(secret, { subtitles: { primeVideo: false } }));
  env2.menu[1].fn();
  await (await env2.win.fetch('https://h.example/x.ttml2')).text();
  await settle(env2);
  assert.equal(clones, 0);
});

test('問題2：上一集太晚到的字幕回應丟棄（以開始下載當下的影片來源序號為準）；設定還沒讀到時也不暫存', async () => {
  const secret = '3'.repeat(64);
  let release = null;
  const pageFetch = (input) => {
    if (urlOf(input).includes('/old.ttml2')) return new Promise((r) => { release = () => r(new Response(SAMPLE, { status: 200 })); });
    return Promise.resolve(new Response(SAMPLE_B, { status: 200 }));
  };
  const env = makeEnv({ href: PV, gmStore: store(secret), pageFetch });
  const { video } = await openPlaying(env, secret);
  const pOld = env.win.fetch('https://h.example/old.ttml2');
  video.dispatch('emptied');
  video.dispatch('emptied');
  await settle(env);
  release();
  await (await pOld).text();
  await settle(env);
  assert.equal(env.by('subtitle-stale').length, 1, '舊來源的回應丟棄');
  assert.equal(env.by('session-new').length, 0);
  assert.equal(trOf(env).length, 0);
  // 正常順序（emptied 之後才開始下載）照常收下
  await (await env.win.fetch('https://h.example/new.ttml2')).text();
  await settle(env);
  assert.equal(env.by('session-new').length, 1);
  assert.equal(env.by('subtitle-stale').length, 1);
  assert.deepEqual(env.by('error'), []);

  // 設定還沒讀到：舊來源晚到的那一份不能被暫存、之後也不能被拿來開工作階段
  const env2 = makeEnv({ href: PV, gmStore: store(secret), pageFetch });
  const p2 = buildPlayer(env2);
  env2.clock.runTimers(300);
  p2.player.classList.add('dv-player-fullscreen');
  await settle(env2);
  const pOld2 = env2.win.fetch('https://h.example/old.ttml2');
  p2.video.dispatch('emptied');
  await settle(env2);
  release();
  await (await pOld2).text();
  await settle(env2);
  assert.equal(env2.by('subtitle-stashed').length, 0);
  reply(env2.requests[0], 200, SETTINGS(secret));
  await settle(env2);
  assert.equal(env2.by('session-new').length, 0);
});

test('問題3：讀不懂的候選（不像 TTML、0 句）不取代正在用的工作階段，也不提示「看不懂」', async () => {
  const secret = '2'.repeat(64);
  const env = makeEnv({
    href: PV, gmStore: store(secret),
    pageFetch: async (input) => {
      const u = urlOf(input);
      if (u.includes('/bad.ttml2')) return new Response('<html><body>oops</body></html>', { status: 200 });
      if (u.includes('/empty.ttml2')) return new Response('<tt xml:lang="ja"><body><div></div></body></tt>', { status: 200 });
      return new Response(SAMPLE, { status: 200 });
    },
  });
  const { player, video } = await openPlaying(env, secret);
  nativeNode(env, player);                      // 原生字幕開著（這條驗的不是字幕開關）
  await (await env.win.fetch('https://h.example/a.ttml2')).text();
  await settle(env);
  okReply(trOf(env)[0]);
  video.currentTime = 3.5;
  video.dispatch('timeupdate');
  await settle(env);
  assert.ok(hideStyleOf(env));
  await (await env.win.fetch('https://h.example/bad.ttml2')).text();
  await (await env.win.fetch('https://h.example/empty.ttml2')).text();
  await settle(env);
  assert.equal(env.by('session-new').length, 1, '不開新世代');
  assert.equal(env.by('generation').filter((d) => d.data.reason === 'new-track').length, 1);
  assert.equal(env.by('subtitle-unusable').length, 2);
  assert.equal(env.by('toast').filter((d) => d.data.key === 'unreadable').length, 0);
  assert.ok(hideStyleOf(env), '我們的字幕照常顯示');
  video.currentTime = 5.5;                      // 兩句之間（真播放器約每 250 毫秒一次 timeupdate）
  video.dispatch('timeupdate');
  await settle(env);
  video.currentTime = 6.5;
  video.dispatch('timeupdate');
  await settle(env);
  assert.deepEqual(env.by('render').pop().data, { gen: env.by('render').pop().data.gen, ids: ['c2'], translated: [1], tMs: 6500 });
  assert.deepEqual(env.by('error'), []);
});

test('問題4：續看——播放位置還不知道就先不送；跳到續看位置後從那一段開始；一直停著 2 秒後也開始；emptied 清掉保險計時器', async () => {
  const secret = '1'.repeat(64);
  const mk = () => makeEnv({ href: PV, gmStore: store(secret), pageFetch: async () => new Response(MANY, { status: 200 }) });
  const openPaused = async (env) => {
    reply(env.requests[0], 200, SETTINGS(secret));
    const parts = buildPlayer(env, { readyState: 0 });
    env.clock.runTimers(300);
    parts.player.classList.add('dv-player-fullscreen');
    await settle(env);
    return parts;
  };
  const env = mk();
  const { video } = await openPaused(env);
  await (await env.win.fetch('https://h.example/x.ttml2')).text();
  await settle(env);
  assert.equal(env.by('session-new')[0].data.chunks, 3);
  assert.equal(trOf(env).length, 0, '播放位置還不知道 → 先不送');
  video.dispatch('timeupdate');                 // readyState 0 的 timeupdate 不算
  await settle(env);
  assert.equal(trOf(env).length, 0);
  // 播放器跳到上次看到的位置（45 秒，在第 1 段）
  video.readyState = 1;
  video.seeking = true;
  video.currentTime = 45;
  video.dispatch('seeking');
  video.dispatch('timeupdate');                 // 跳轉中的 timeupdate 不算
  await settle(env);
  assert.equal(trOf(env).length, 0);
  video.seeking = false;
  video.dispatch('seeked');
  await settle(env);
  assert.deepEqual(trOf(env).map((r) => r.body.cues[0].id), ['c31', 'c61'], '從續看位置那一段開始');
  assert.deepEqual(env.by('error'), []);

  // 一直停著不播：2 秒保險後從目前位置開始
  const env2 = mk();
  await openPaused(env2);
  await (await env2.win.fetch('https://h.example/x.ttml2')).text();
  await settle(env2);
  assert.equal(trOf(env2).length, 0);
  assert.ok(env2.clock.delays().includes(2000));
  env2.clock.runTimers(2000);
  await settle(env2);
  assert.deepEqual(trOf(env2).map((r) => r.body.cues[0].id), ['c1', 'c31']);

  // 等待中換集：保險計時器清掉
  const env3 = mk();
  const p3 = await openPaused(env3);
  await (await env3.win.fetch('https://h.example/x.ttml2')).text();
  await settle(env3);
  assert.ok(env3.clock.delays().includes(2000));
  p3.video.dispatch('emptied');
  await settle(env3);
  assert.ok(!env3.clock.delays().includes(2000), 'emptied 清掉 2 秒保險');

  // 等待中關翻譯／關播放器：保險計時器清掉；再開時重新等
  const env4 = mk();
  const p4 = await openPaused(env4);
  await (await env4.win.fetch('https://h.example/x.ttml2')).text();
  await settle(env4);
  assert.ok(env4.clock.delays().includes(2000));
  env4.menu[1].fn();
  await settle(env4);
  assert.ok(!env4.clock.delays().includes(2000), '關翻譯清掉 2 秒保險');
  env4.menu[1].fn();
  await settle(env4);
  assert.ok(env4.clock.delays().includes(2000), '再開 → 重新等');
  p4.player.classList.remove('dv-player-fullscreen');
  await settle(env4);
  assert.ok(!env4.clock.delays().includes(2000), '關播放器清掉 2 秒保險');
  assert.equal(trOf(env4).length, 0);
  assert.deepEqual(env4.by('error'), []);
});

test('問題5：斷線恢復後從目前播放位置那一段接著翻，不是斷線前的順序', async () => {
  const secret = '0'.repeat(64);
  const env = makeEnv({ href: PV, gmStore: store(secret), pageFetch: async () => new Response(MANY, { status: 200 }) });
  const { video } = await openPlaying(env, secret);
  await (await env.win.fetch('https://h.example/x.ttml2')).text();
  await settle(env);
  assert.deepEqual(trOf(env).map((r) => r.body.cues[0].id), ['c1', 'c31']);
  trOf(env)[0].opts.onerror({});
  await settle(env);
  assert.equal(env.by('sched-status').pop().data.stopReason, 'unreachable');
  video.currentTime = 60.5;                     // 斷線期間播到第 2 段
  video.dispatch('timeupdate');
  await settle(env);
  env.clock.runTimers(15000);
  const h = env.requests.filter((r) => r.path === '/health');
  assert.equal(h.length, 1);
  reply(h[0], 200, { ok: true });
  await settle(env);
  assert.equal(trOf(env)[2].body.cues[0].id, 'c61', '恢復後第一個送的是目前位置那一段');
  assert.deepEqual(env.by('error'), []);
});

test('問題6：通行碼不對而停止後，每 15 秒比對 GM 儲存的通行碼；沒換不送、換了就接著翻；emptied 清掉計時器', async () => {
  const secret = '8'.repeat(64);
  const fresh = 'a1'.repeat(32);
  const env = makeEnv({ href: PV, gmStore: store(secret), pageFetch: async () => new Response(SAMPLE, { status: 200 }) });
  const { video } = await openPlaying(env, secret);
  await (await env.win.fetch('https://h.example/x.ttml2')).text();
  await settle(env);
  reply(trOf(env)[0], 401, { error: { code: 'UNAUTHORIZED', message: 'x' } });
  await settle(env);
  assert.equal(env.by('sched-status').pop().data.stopReason, 'auth');
  assert.ok(env.clock.delays().includes(15000), '停在 auth → 15 秒後比對');
  const nReq = env.requests.length;
  env.clock.runTimers(15000);
  await settle(env);
  assert.equal(env.requests.length, nReq, '通行碼沒換 → 不打網路');
  assert.ok(env.clock.delays().includes(15000), '繼續等');
  env.gmStore.token = fresh;                    // 使用者照提示開設定頁重新配對
  env.clock.runTimers(15000);
  await settle(env);
  assert.equal(trOf(env).length, 2, '換了 → 接著翻');
  assert.equal(trOf(env)[1].opts.headers['X-Token'], fresh);
  reply(trOf(env)[1], 403, { error: { code: 'FORBIDDEN', message: 'x' } });
  await settle(env);
  assert.ok(env.clock.delays().includes(15000));
  video.dispatch('emptied');
  await settle(env);
  assert.ok(!env.clock.delays().includes(15000), 'emptied 清掉比對計時器');
  const all = JSON.stringify(env.logs);
  assert.ok(!all.includes(secret) && !all.includes(fresh));
  assert.deepEqual(env.by('error'), []);

  // 停在 auth 時關翻譯／關播放器也清掉比對計時器
  for (const how of ['toggle', 'player']) {
    const e2 = makeEnv({ href: PV, gmStore: store(secret), pageFetch: async () => new Response(SAMPLE, { status: 200 }) });
    const parts = await openPlaying(e2, secret);
    await (await e2.win.fetch('https://h.example/x.ttml2')).text();
    await settle(e2);
    reply(trOf(e2)[0], 401, { error: { code: 'UNAUTHORIZED', message: 'x' } });
    await settle(e2);
    assert.ok(e2.clock.delays().includes(15000), how);
    if (how === 'toggle') e2.menu[1].fn();
    else parts.player.classList.remove('dv-player-fullscreen');
    await settle(e2);
    assert.ok(!e2.clock.delays().includes(15000), `${how} 清掉比對計時器`);
  }
});

test('問題7：一連串不到 1 秒的短句期間在播放器關字幕 → 「有台詞卻沒有原生字幕」跨句累計，超過 1 秒就藏我們的字幕', async () => {
  const secret = '9'.repeat(64);
  const short = ['<tt xml:lang="ja"><body><div>'];
  // 每句 0.7 秒、句與句之間 33 毫秒的小空檔（真字幕常見）
  for (let i = 0; i < 10; i++) short.push(`<p begin="${i * 733}ms" end="${i * 733 + 700}ms">短${i}</p>`);
  short.push('</div></body></tt>');
  const env = makeEnv({ href: PV, gmStore: store(secret), pageFetch: async () => new Response(short.join(''), { status: 200 }) });
  const { player, video } = await openPlaying(env, secret);
  const nat = env.dom.document.createElement('span');
  nat.className = 'atvwebplayersdk-captions-text';
  const p = env.dom.document.createElement('p');
  p.appendChild(nat);
  player.appendChild(p);
  await (await env.win.fetch('https://h.example/x.ttml2')).text();
  await settle(env);
  okReply(trOf(env)[0]);
  video.currentTime = 0.3;
  video.dispatch('timeupdate');
  await settle(env);
  assert.ok(hideStyleOf(env), '原生字幕開著 → 我們的字幕顯示');
  p.remove();                                   // 使用者在播放器關了字幕
  await settle(env);
  for (const t of [0.5, 0.9, 1.3, 1.6, 2.0]) {  // 每次觀察都落在某一句裡（空檔沒被觀察到）
    video.currentTime = t;
    video.dispatch('timeupdate');
    await settle(env);
  }
  assert.equal(env.by('native-captions').pop()?.data.state, 'off');
  assert.equal(hideStyleOf(env), null);
  assert.deepEqual(env.by('error'), []);
});

// ---------------------------------------------------------------------------
// 驗收審查指出的五個問題（每條都先在原程式上失敗過）
// ---------------------------------------------------------------------------

// 共用：原生字幕節點（播放器的 .atvwebplayersdk-captions-text）
function nativeNode(env, player) {
  const nat = env.dom.document.createElement('span');
  nat.className = 'atvwebplayersdk-captions-text';
  const p = env.dom.document.createElement('p');
  p.appendChild(nat);
  player.appendChild(p);
  return p;
}

test('問題R1：同一個影片來源內，晚到的舊字幕軌回應不蓋掉後選的那一軌（翻譯開著、關著、設定還沒讀到都一樣）', async () => {
  const secret = 'ab'.repeat(32);
  const mk = () => {
    let release = null;
    const pageFetch = (input) => {
      if (urlOf(input).includes('/a.ttml2')) return new Promise((r) => { release = () => r(new Response(SAMPLE, { status: 200 })); });
      return Promise.resolve(new Response(SAMPLE_B, { status: 200 }));
    };
    return { env: makeEnv({ href: PV, gmStore: store(secret), pageFetch }), release: () => release() };
  };
  for (const off of [false, true]) {
    const { env, release } = mk();
    await openPlaying(env, secret);
    if (off) { env.menu[1].fn(); await settle(env); }
    const pA = env.win.fetch('https://h.example/a.ttml2');                 // 軌 A 開始下載，還沒回來
    await (await env.win.fetch('https://h.example/b.ttml2')).text();       // 換到軌 B，先讀完並被採用
    await settle(env);
    assert.equal(env.by('session-new').length, 1);
    release();                                                             // A 這時才回來（同一個影片來源）
    await (await pA).text();
    await settle(env);
    const tag = off ? '翻譯關著' : '翻譯開著';
    assert.equal(env.by('session-new').length, 1, `${tag}：舊軌 A 不取代 B`);
    assert.equal(env.by('subtitle-stale').pop()?.data.reason, 'older-download', tag);
    if (off) { env.menu[1].fn(); await settle(env); }
    assert.deepEqual(trOf(env).map((r) => r.body.cues[1].text), ['別の行'], `${tag}：翻的是 B`);
    assert.deepEqual(env.by('error'), []);
  }
  // B 採用中 → 換到 A（沒回來）→ 又換回 B（重複下載）→ A 才回來：重複下載也算採用，A 仍是比較舊的
  {
    const { env, release } = mk();
    await openPlaying(env, secret);
    await (await env.win.fetch('https://h.example/b.ttml2')).text();
    await settle(env);
    const pA = env.win.fetch('https://h.example/a.ttml2');
    await (await env.win.fetch('https://h.example/b.ttml2')).text();
    await settle(env);
    assert.equal(env.by('subtitle-duplicate').length, 1);
    release();
    await (await pA).text();
    await settle(env);
    assert.equal(env.by('session-new').length, 1, '重複下載之後晚到的 A 不取代 B');
    assert.equal(env.by('subtitle-stale').pop()?.data.reason, 'older-download');
    assert.deepEqual(env.by('error'), []);
  }
  // 設定還沒讀到：暫存的 B 不被晚到的 A 蓋掉
  const { env, release } = mk();
  const p = buildPlayer(env);
  env.clock.runTimers(300);
  p.player.classList.add('dv-player-fullscreen');
  await settle(env);
  p.video.paused = false;
  p.video.dispatch('playing');
  const pA = env.win.fetch('https://h.example/a.ttml2');
  await (await env.win.fetch('https://h.example/b.ttml2')).text();
  await settle(env);
  release();
  await (await pA).text();
  await settle(env);
  reply(env.requests[0], 200, SETTINGS(secret));
  await settle(env);
  assert.equal(env.by('session-new').length, 1);
  assert.deepEqual(trOf(env).map((r) => r.body.cues[1].text), ['別の行'], '暫存的是 B');
  assert.deepEqual(env.by('error'), []);
});

test('問題R2：<video> 被換掉後馬上下載字幕（DOM 掃描還沒重掛）→ 新元素的字幕照常採用，不被當成舊來源丟掉', async () => {
  const secret = 'cd'.repeat(32);
  let release = null;
  const pageFetch = (input) => (urlOf(input).includes('/new.ttml2')
    ? new Promise((r) => { release = () => r(new Response(SAMPLE, { status: 200 })); })
    : Promise.resolve(new Response('{}', { status: 200 })));
  const env = makeEnv({ href: PV, gmStore: store(secret), pageFetch });
  const { surface, video } = await openPlaying(env, secret);
  const mkVideo = () => {
    const v = env.dom.document.createElement('video');
    v.rect = { left: 0, top: 0, width: 1600, height: 900 };
    Object.assign(v, { currentTime: 0, paused: false, ended: false, seeking: false, readyState: 4, videoWidth: 1440, videoHeight: 1080 });
    return v;
  };
  surface.removeChild(video);
  surface.appendChild(mkVideo());                                    // 播放器插入新的 <video>
  const pNew = env.win.fetch('https://h.example/new.ttml2');         // 並馬上下載字幕
  await settle(env);
  env.clock.runTimers(300);                                          // 節流的 DOM 掃描這時才跑
  await settle(env);
  release();
  await (await pNew).text();
  await settle(env);
  assert.equal(env.by('subtitle-stale').length, 0, '新元素的字幕不是舊來源');
  assert.equal(env.by('session-new').length, 1);
  assert.equal(env.by('generation').pop().data.reason, 'new-track');
  assert.equal(env.by('generation').filter((d) => d.data.reason === 'video-replaced').length, 1, '只重掛一次');
  // 非字幕網址的 fetch 不查 DOM（不會當場重掛）
  const nVideo = env.by('video').length;
  surface.removeChild(surface.children.find((c) => c.tagName === 'VIDEO'));
  surface.appendChild(mkVideo());
  await (await env.win.fetch('https://h.example/x.json')).text();
  assert.equal(env.by('video').length, nVideo);
  assert.deepEqual(env.by('error'), []);
});

test('問題R3：請求還在飛時通行碼已經換了（另一個分頁重新配對）→ 收到 401 後直接用新的接著翻，不提示、不等 15 秒', async () => {
  const secret = 'ef'.repeat(32);
  const fresh = '12'.repeat(32);
  const env = makeEnv({ href: PV, gmStore: store(secret), pageFetch: async () => new Response(SAMPLE, { status: 200 }) });
  await openPlaying(env, secret);
  await (await env.win.fetch('https://h.example/x.ttml2')).text();
  await settle(env);
  assert.equal(trOf(env)[0].opts.headers['X-Token'], secret);
  env.gmStore.token = fresh;                                         // 請求還在飛，使用者已經重新配對
  reply(trOf(env)[0], 401, { error: { code: 'UNAUTHORIZED', message: 'x' } });
  await settle(env);
  assert.equal(trOf(env).length, 2, '一停下就比對：和被拒絕的那個不同 → 接著翻');
  assert.equal(trOf(env)[1].opts.headers['X-Token'], fresh);
  assert.equal(env.by('toast').filter((d) => d.data.key === 'badToken').length, 0, '接著翻了就不提示通行碼不對');
  assert.ok(!env.clock.delays().includes(15000), '不用等 15 秒');
  // 新的也被拒 → 基準換成新的那個，等它再換
  reply(trOf(env)[1], 401, { error: { code: 'UNAUTHORIZED', message: 'x' } });
  await settle(env);
  assert.equal(trOf(env).length, 2);
  assert.ok(env.clock.delays().includes(15000));
  env.clock.runTimers(15000);
  await settle(env);
  assert.equal(trOf(env).length, 2, '沒再換 → 不送');
  const all = JSON.stringify(env.logs);
  assert.ok(!all.includes(secret) && !all.includes(fresh));
  assert.deepEqual(env.by('error'), []);
});

test('問題R4：短句之間的空檔也被觀察到 → 累計凍結不歸零，關字幕仍判得出來；字幕開著、每句延遲 0.2 秒才出現節點 → 不誤判', async () => {
  const secret = '34'.repeat(32);
  const gapped = ['<tt xml:lang="ja"><body><div>'];
  // 每句 0.7 秒、句與句之間 0.3 秒空檔
  for (let i = 0; i < 12; i++) gapped.push(`<p begin="${i * 1000}ms" end="${i * 1000 + 700}ms">短${i}</p>`);
  gapped.push('</div></body></tt>');
  const mk = () => makeEnv({ href: PV, gmStore: store(secret), pageFetch: async () => new Response(gapped.join(''), { status: 200 }) });

  const env = mk();
  const { player, video } = await openPlaying(env, secret);
  const p = nativeNode(env, player);
  await (await env.win.fetch('https://h.example/x.ttml2')).text();
  await settle(env);
  okReply(trOf(env)[0]);
  video.currentTime = 0.3;
  video.dispatch('timeupdate');
  await settle(env);
  assert.ok(hideStyleOf(env), '原生字幕開著 → 我們的字幕顯示');
  p.remove();                                                        // 使用者在播放器關了字幕
  await settle(env);
  for (const t of [0.5, 0.8, 1.2, 1.5, 1.8, 2.2, 2.5]) {             // 0.8、1.8 落在空檔
    video.currentTime = t;
    video.dispatch('timeupdate');
    await settle(env);
  }
  assert.equal(env.by('native-captions').pop()?.data.state, 'off');
  assert.equal(hideStyleOf(env), null);
  assert.deepEqual(env.by('error'), []);

  // 字幕開著：每句開始 0.2 秒後節點才出現、句子結束（空檔）節點消失；每 0.1 秒觀察一次
  const env2 = mk();
  const parts = await openPlaying(env2, secret);
  await (await env2.win.fetch('https://h.example/x.ttml2')).text();
  await settle(env2);
  okReply(trOf(env2)[0]);
  let node = null;
  for (let k = 0; k <= 110; k++) {
    const t = k / 10;
    const into = t - Math.floor(t);
    const present = into >= 0.2 - 1e-9 && into < 0.7 - 1e-9;
    parts.video.currentTime = t;
    if (present && !node) node = nativeNode(env2, parts.player);
    if (!present && node) { node.remove(); node = null; }
    parts.video.dispatch('timeupdate');
    await settle(env2);
  }
  assert.equal(env2.by('native-captions').filter((d) => d.data.state === 'off').length, 0, '字幕開著不誤判成關了');
  assert.deepEqual(env2.by('error'), []);
});

test('問題R5：暫停中在播放器關字幕 → 我們的字幕跟著藏；暫停中跳到新位置、還沒看到節點 → 不判定；再看到節點 → 恢復', async () => {
  const secret = '56'.repeat(32);
  const env = makeEnv({ href: PV, gmStore: store(secret), pageFetch: async () => new Response(SAMPLE, { status: 200 }) });
  const { player, video } = await openPlaying(env, secret);
  const p = nativeNode(env, player);
  await (await env.win.fetch('https://h.example/x.ttml2')).text();
  await settle(env);
  okReply(trOf(env)[0]);
  video.currentTime = 3.5;
  video.dispatch('timeupdate');
  await settle(env);
  assert.ok(hideStyleOf(env));
  video.paused = true;                                               // 暫停：原生字幕節點留著
  video.dispatch('pause');
  await settle(env);
  assert.ok(hideStyleOf(env), '暫停本身不判定');
  p.remove();                                                        // 暫停中關字幕：節點立刻消失
  await settle(env);
  assert.equal(env.by('native-captions').pop()?.data.state, 'off');
  assert.equal(hideStyleOf(env), null);
  player.appendChild(p);                                             // 再開 → 看到節點 → 恢復
  await settle(env);
  assert.equal(env.by('native-captions').pop().data.state, 'on');
  assert.ok(hideStyleOf(env));
  // 暫停中跳轉：舊位置的節點在跳轉中被換掉；跳轉完成後還沒看到新位置的節點 → 不判定
  const nEvents = env.by('native-captions').length;
  video.seeking = true;
  video.currentTime = 6.2;
  video.dispatch('seeking');
  p.remove();
  await settle(env);
  video.seeking = false;
  video.dispatch('seeked');
  await settle(env);
  assert.equal(env.by('native-captions').length, nEvents, '跳到新位置、還沒看到節點 → 不判定');
  assert.ok(hideStyleOf(env));
  // 新位置那句的節點出現，之後被關掉 → off
  player.appendChild(p);
  await settle(env);
  p.remove();
  await settle(env);
  assert.equal(env.by('native-captions').pop().data.state, 'off');
  assert.deepEqual(env.by('error'), []);
});

test('問題R7：暫停中跳轉，seeked 時舊位置的節點還掛著 → 播放器拿掉舊節點、還沒畫新的那一瞬間不判成關了；新節點出現後關字幕仍判 off', async () => {
  const secret = '9a'.repeat(32);
  const env = makeEnv({ href: PV, gmStore: store(secret), pageFetch: async () => new Response(SAMPLE, { status: 200 }) });
  const { player, video } = await openPlaying(env, secret);
  const old = nativeNode(env, player);
  old.firstElementChild.textContent = 'こんにちは';
  await (await env.win.fetch('https://h.example/x.ttml2')).text();
  await settle(env);
  okReply(trOf(env)[0]);
  video.currentTime = 3.5;
  video.dispatch('timeupdate');
  await settle(env);
  video.paused = true;                                               // 在 c1 暫停
  video.dispatch('pause');
  await settle(env);
  assert.ok(hideStyleOf(env));
  const nEvents = env.by('native-captions').length;
  video.seeking = true;                                              // 暫停中跳到 c2（6.0–7.5 秒）
  video.currentTime = 6.2;
  video.dispatch('seeking');
  await settle(env);
  video.seeking = false;
  video.dispatch('seeked');                                          // 跳轉完成時舊位置那句的節點還掛著
  await settle(env);
  old.remove();                                                      // 播放器先拿掉舊節點……
  await settle(env);
  assert.equal(env.by('native-captions').length, nEvents, '換句的空檔不判成關了');
  assert.ok(hideStyleOf(env), '我們的字幕不消失');
  const fresh = nativeNode(env, player);                             // ……再畫新位置那句
  fresh.firstElementChild.textContent = '二行目';
  await settle(env);
  assert.equal(env.by('native-captions').length, nEvents);
  fresh.remove();                                                    // 之後在播放器關字幕 → off
  await settle(env);
  assert.equal(env.by('native-captions').pop()?.data.state, 'off');
  assert.equal(hideStyleOf(env), null);
  const all = JSON.stringify(env.logs);
  assert.ok(!all.includes('こんにちは') && !all.includes('二行目'), '診斷不含原生字幕內文');
  assert.deepEqual(env.by('error'), []);
});

test('問題R6：<video> 被換掉後馬上 fetch 一個重新導向到 .ttml2 的網址（請求網址不像字幕）→ 以回應時的影片來源為準，不被誤丟', async () => {
  const secret = '78'.repeat(32);
  // scanFirst：節流的 DOM 掃描先跑、回應後到；否則回應先到、掃描後跑
  for (const scanFirst of [true, false]) {
    const tag = scanFirst ? '掃描先跑' : '回應先到';
    let release = null;
    const pageFetch = (input) => (urlOf(input).includes('/redirect')
      ? new Promise((r) => {
        release = () => {
          const res = new Response(SAMPLE, { status: 200 });
          Object.defineProperty(res, 'url', { value: 'https://h.example/final.ttml2' });   // 重新導向後的最終網址
          r(res);
        };
      })
      : Promise.resolve(new Response('{}', { status: 200 })));
    const env = makeEnv({ href: PV, gmStore: store(secret), pageFetch });
    const { surface, video } = await openPlaying(env, secret);
    const v2 = env.dom.document.createElement('video');
    v2.rect = { left: 0, top: 0, width: 1600, height: 900 };
    Object.assign(v2, { currentTime: 0, paused: false, ended: false, seeking: false, readyState: 4, videoWidth: 1440, videoHeight: 1080 });
    surface.removeChild(video);
    surface.appendChild(v2);                                           // 播放器插入新的 <video>
    const pR = env.win.fetch('https://h.example/redirect?x=1');        // 並馬上 fetch（網址本身不含 .ttml2）
    await settle(env);
    if (scanFirst) { env.clock.runTimers(300); await settle(env); }
    release();
    await (await pR).text();
    await settle(env);
    if (!scanFirst) { env.clock.runTimers(300); await settle(env); }
    assert.equal(env.by('subtitle-stale').length, 0, `${tag}：新元素的字幕不是舊來源`);
    assert.equal(env.by('session-new').length, 1, tag);
    assert.equal(env.by('generation').pop().data.reason, 'new-track', `${tag}：之後的掃描不再清掉剛建好的工作階段`);
    assert.equal(env.by('generation').filter((d) => d.data.reason === 'video-replaced').length, 1, `${tag}：只重掛一次`);
    assert.equal(trOf(env).length, 1, tag);
    assert.deepEqual(env.by('error'), []);
  }
});

// ---------------------------------------------------------------------------
// 真瀏覽器量到的換來源事件順序（計畫第 2 節「換集」「關閉播放器」「關閉後再開同一集」）
// emptied 連發兩次、新字幕在兩次之間開始下載；只有「loadstart 之後的第一個 emptied」算換來源
// ---------------------------------------------------------------------------

// 影片事件連同元素狀態：emptied 時影片清空、loadedmetadata 有中繼資料、playing 開播（真播放器的樣子）
function mediaEvent(video, type) {
  if (type === 'emptied') Object.assign(video, { readyState: 0, paused: true, seeking: false, currentTime: 0 });
  if (type === 'loadedmetadata') video.readyState = 1;
  if (type === 'seeking') video.seeking = true;
  if (type === 'seeked') video.seeking = false;
  if (type === 'playing') Object.assign(video, { readyState: 4, paused: false, seeking: false });
  video.dispatch(type);
}
const SAMPLE_C = SAMPLE.replace('二行目', '三つ目');
const emptiedGens = (env) => env.by('generation').filter((d) => d.data.reason === 'emptied').length;

test('問題R8：換集——新一集字幕在兩次 emptied 之間開始下載、回應在第二次之後才到 → 照常採用，不當成舊來源丟掉', async () => {
  const secret = 'bc'.repeat(32);
  let release = null;
  const pageFetch = (input) => (urlOf(input).includes('/ep2.ttml2')
    ? new Promise((r) => { release = () => r(new Response(SAMPLE_B, { status: 200 })); })
    : Promise.resolve(new Response(SAMPLE, { status: 200 })));
  const env = makeEnv({ href: PV, gmStore: store(secret), pageFetch });
  const { video } = await openPlaying(env, secret);
  await (await env.win.fetch('https://h.example/ep1.ttml2')).text();
  await settle(env);
  assert.equal(env.by('session-new').length, 1);
  mediaEvent(video, 'emptied');
  await settle(env);
  const p2 = env.win.fetch('https://h.example/ep2.ttml2');           // 約 0.4 秒後開始下載新一集字幕
  mediaEvent(video, 'emptied');                                      // 約 10 毫秒後第二次 emptied
  mediaEvent(video, 'loadstart');
  await settle(env);
  release();                                                         // 約 40 毫秒後字幕回應到
  await (await p2).text();
  await settle(env);
  mediaEvent(video, 'loadedmetadata');
  video.currentTime = 0;
  mediaEvent(video, 'seeking');
  mediaEvent(video, 'seeked');
  mediaEvent(video, 'playing');
  await settle(env);
  assert.equal(env.by('subtitle-stale').length, 0, '第 2 集的字幕不是舊來源');
  assert.equal(env.by('session-new').length, 2, '第 2 集被採用');
  assert.deepEqual(trOf(env).map((r) => r.body.cues[1].text), ['二行目', '別の行'], '送出的是第 2 集的句子');
  assert.equal(emptiedGens(env), 1, '同一次換來源只開一次新世代');
  assert.equal(env.by('emptied-ignored').length, 1, '略過的第二個 emptied 留一行診斷');
  assert.deepEqual(env.by('error'), []);
});

test('問題R9：換集——字幕走快取、回應比第二次 emptied 還早到 → 第二次 emptied 不清掉剛建好的第 2 集工作階段', async () => {
  const secret = 'de'.repeat(32);
  const pageFetch = async (input) => new Response(urlOf(input).includes('/ep2.ttml2') ? SAMPLE_B : SAMPLE, { status: 200 });
  const env = makeEnv({ href: PV, gmStore: store(secret), pageFetch });
  const { video } = await openPlaying(env, secret);
  await (await env.win.fetch('https://h.example/ep1.ttml2')).text();
  await settle(env);
  okReply(trOf(env)[0]);
  await settle(env);
  mediaEvent(video, 'emptied');
  await settle(env);
  await (await env.win.fetch('https://h.example/ep2.ttml2')).text(); // 快取：3–9 毫秒就讀完
  await settle(env);
  assert.equal(env.by('session-new').length, 2, '第 2 集在第二次 emptied 之前就已採用');
  mediaEvent(video, 'emptied');
  await settle(env);
  assert.equal(env.by('generation').pop().data.reason, 'new-track', '第二次 emptied 不開新世代');
  mediaEvent(video, 'loadstart');
  mediaEvent(video, 'loadedmetadata');
  mediaEvent(video, 'seeking');
  mediaEvent(video, 'seeked');
  mediaEvent(video, 'playing');
  await settle(env);
  assert.equal(env.by('generation').pop().data.reason, 'new-track', '工作階段沒有被清掉');
  assert.deepEqual(trOf(env).map((r) => r.body.cues[1].text), ['二行目', '別の行'], '送出的是第 2 集的句子');
  assert.equal(trOf(env)[1].aborted, false, '第 2 集的翻譯請求沒有被取消');
  okReply(trOf(env)[1]);
  video.currentTime = 6.5;
  video.dispatch('timeupdate');
  await settle(env);
  const r = env.by('render').pop().data;
  assert.equal(r.gen, env.by('session-new')[1].data.gen, '畫的是第 2 集的工作階段');
  assert.deepEqual(r.ids, ['c2']);
  assert.deepEqual(r.translated, [1]);
  assert.equal(emptiedGens(env), 1);
  assert.deepEqual(env.by('error'), []);
});

test('問題R10：上一集在第一次 emptied 之前開始的下載，整個換來源結束後才讀完 → 仍然丟棄，不取代第 2 集', async () => {
  const secret = 'f0'.repeat(32);
  let release = null;
  const pageFetch = (input) => {
    const u = urlOf(input);
    if (u.includes('/old.ttml2')) return new Promise((r) => { release = () => r(new Response(SAMPLE_C, { status: 200 })); });
    return Promise.resolve(new Response(u.includes('/ep2.ttml2') ? SAMPLE_B : SAMPLE, { status: 200 }));
  };
  const env = makeEnv({ href: PV, gmStore: store(secret), pageFetch });
  const { video } = await openPlaying(env, secret);
  await (await env.win.fetch('https://h.example/ep1.ttml2')).text();
  await settle(env);
  const pOld = env.win.fetch('https://h.example/old.ttml2');         // 第 1 集的下載，還沒回來
  mediaEvent(video, 'emptied');
  await settle(env);
  const p2 = env.win.fetch('https://h.example/ep2.ttml2');
  mediaEvent(video, 'emptied');
  mediaEvent(video, 'loadstart');
  await (await p2).text();
  await settle(env);
  mediaEvent(video, 'loadedmetadata');
  mediaEvent(video, 'playing');
  await settle(env);
  release();                                                         // 第 1 集那份這時才讀完
  await (await pOld).text();
  await settle(env);
  const stale = env.by('subtitle-stale');
  assert.equal(stale.length, 1, '只有上一集那份被丟棄');
  assert.equal(stale[0].data.reason, 'media-changed');
  assert.equal(env.by('session-new').length, 2, '第 2 集被採用、沒被晚到的上一集取代');
  assert.equal(env.by('generation').pop().data.reason, 'new-track');
  assert.deepEqual(trOf(env).map((r) => r.body.cues[1].text), ['二行目', '別の行']);
  assert.deepEqual(env.by('error'), []);
});

test('問題R11：連續換兩次來源 → loadstart 重新武裝，第二輪的第一個 emptied 照樣開新世代、第二個不開', async () => {
  const secret = 'a9'.repeat(32);
  const pageFetch = async (input) => {
    const u = urlOf(input);
    return new Response(u.includes('/ep3.ttml2') ? SAMPLE_C : u.includes('/ep2.ttml2') ? SAMPLE_B : SAMPLE, { status: 200 });
  };
  const env = makeEnv({ href: PV, gmStore: store(secret), pageFetch });
  const { video } = await openPlaying(env, secret);
  await (await env.win.fetch('https://h.example/ep1.ttml2')).text();
  await settle(env);
  for (const ep of ['ep2', 'ep3']) {
    const before = env.by('session-new').length;
    mediaEvent(video, 'emptied');
    await settle(env);
    assert.equal(env.by('generation').pop().data.reason, 'emptied', `${ep}：第一個 emptied 開新世代`);
    const p = env.win.fetch(`https://h.example/${ep}.ttml2`);
    mediaEvent(video, 'emptied');
    mediaEvent(video, 'loadstart');
    await (await p).text();
    await settle(env);
    mediaEvent(video, 'loadedmetadata');
    mediaEvent(video, 'playing');
    await settle(env);
    assert.equal(env.by('session-new').length, before + 1, `${ep} 被採用`);
    assert.equal(env.by('generation').pop().data.reason, 'new-track', `${ep}：第二個 emptied 沒清掉工作階段`);
  }
  assert.equal(emptiedGens(env), 2, '兩次換來源各開一次新世代');
  assert.equal(env.by('emptied-ignored').length, 2);
  assert.equal(env.by('subtitle-stale').length, 0);
  assert.deepEqual(trOf(env).map((r) => r.body.cues[1].text), ['二行目', '別の行', '三つ目']);
  assert.deepEqual(env.by('error'), []);
});

test('問題R12：關閉播放器再開同一集 → 字幕下載前不顯示字幕層；打開字幕後那次下載（同一份、前後沒有 emptied）照常採用並開始翻譯', async () => {
  const secret = 'b7'.repeat(32);
  const env = makeEnv({ href: PV, gmStore: store(secret), pageFetch: async () => new Response(SAMPLE, { status: 200 }) });
  const { player, video } = await openPlaying(env, secret);
  nativeNode(env, player);
  await (await env.win.fetch('https://h.example/ep1.ttml2')).text();
  await settle(env);
  okReply(trOf(env)[0]);
  video.currentTime = 3.5;
  video.dispatch('timeupdate');
  await settle(env);
  assert.ok(hideStyleOf(env), '關閉前字幕層有在顯示');
  // 關閉播放器（左上 X）：class 拿掉 → emptied → emptied → loadstart → 預載到續看位置（沒有字幕下載）
  player.classList.remove('dv-player-fullscreen');
  await settle(env);
  mediaEvent(video, 'emptied');
  await settle(env);
  mediaEvent(video, 'emptied');
  mediaEvent(video, 'loadstart');
  mediaEvent(video, 'loadedmetadata');
  video.currentTime = 3.5;
  mediaEvent(video, 'seeking');
  mediaEvent(video, 'seeked');
  await settle(env);
  // 再開同一集：沒有 emptied、沒有 loadstart、沒有字幕下載；播放器字幕被重設成關
  player.classList.add('dv-player-fullscreen');
  await settle(env);
  mediaEvent(video, 'seeking');
  mediaEvent(video, 'seeked');
  mediaEvent(video, 'playing');
  video.dispatch('timeupdate');
  await settle(env);
  const L = layerOf(env);
  assert.equal(L.stack.children.length, 0, '字幕下載前不畫字幕');
  assert.equal(hideStyleOf(env), null, '字幕下載前不藏原生字幕');
  assert.equal(trOf(env).length, 1, '字幕下載前不送翻譯');
  // 使用者把字幕打開：才下載同一份字幕（前後沒有 emptied）
  const nSession = env.by('session-new').length;
  await (await env.win.fetch('https://h.example/ep1.ttml2')).text();
  await settle(env);
  assert.equal(env.by('subtitle-duplicate').length, 0, '不被當成重複下載而忽略');
  assert.equal(env.by('subtitle-stale').length, 0, '不被丟棄');
  assert.equal(env.by('session-new').length, nSession + 1, '開新的工作階段');
  assert.equal(trOf(env).length, 2, '開始翻譯');
  assert.equal(emptiedGens(env), 1, '關閉時的兩個 emptied 只算一次');
  assert.deepEqual(env.by('error'), []);
});

// ---------------------------------------------------------------------------
// 跳轉搶佔：跳到還沒翻的段 → 取消其他在飛的請求、目前段先送；被取消的舊請求遲到的回應不能改任何狀態
// （quietAbort：取消後底層仍遲到回呼 onload）
// ---------------------------------------------------------------------------

const okBody = (rec) => ({ cues: rec.body.cues.map((c) => ({ id: c.id, text: `譯${c.id}` })) });

async function openAndSeekToLast(env, secret, beforeSeek) {
  const parts = await openPlaying(env, secret);
  await (await env.win.fetch('https://h.example/x.ttml2')).text();
  await settle(env);
  assert.deepEqual(trOf(env).map((r) => r.body.cues[0].id), ['c1', 'c31']);
  if (beforeSeek) beforeSeek();
  parts.video.currentTime = 60.5;               // 跳到第 2 段（還沒送）
  parts.video.dispatch('seeking');
  parts.video.dispatch('seeked');
  await settle(env);
  const tr = trOf(env);
  assert.equal(tr[0].aborted, true, '在飛的段 0 被取消');
  assert.equal(tr[1].aborted, true, '在飛的段 1 被取消');
  assert.deepEqual(tr.map((r) => r.body.cues[0].id), ['c1', 'c31', 'c61', 'c1'], '目前段先送，被取消的段 0 接著重送');
  return parts;
}

test('跳轉搶佔：被取消的舊請求遲到成功 → 不覆寫 chunkMeta、不發 chunk-reply；遲到 401 → 不停在「通行碼不對」', async () => {
  const secret = '3c'.repeat(32);
  const env = makeEnv({ href: PV, gmStore: store(secret), pageFetch: async () => new Response(MANY, { status: 200 }), quietAbort: true });
  await openAndSeekToLast(env, secret);
  const [old0, old1, new2, new0] = trOf(env);
  // 新的段 0 先回（HIT），同一個同步段內舊的段 0 才遲到回（MISS）：排程器結算新的段 0 時讀到的 chunkMeta 要是新的
  reply(new0, 200, okBody(new0), 'X-Cache: HIT');
  reply(old0, 200, okBody(old0), 'X-Cache: MISS');
  await settle(env);
  const done0 = env.by('chunk-done').filter((d) => d.data.chunk === 0);
  assert.equal(done0.length, 1);
  assert.equal(done0[0].data.ok, true);
  assert.equal(done0[0].data.xCache, 'HIT', '舊請求不覆寫 chunkMeta');
  // 舊的段 1 遲到 401
  reply(old1, 401, { error: { code: 'UNAUTHORIZED', message: 'x' } });
  await settle(env);
  assert.ok(env.by('sched-status').every((d) => d.data.stopReason !== 'auth'), '不停在通行碼不對');
  assert.equal(env.by('toast').filter((d) => d.data.key === 'badToken').length, 0);
  assert.ok(!env.clock.delays().includes(15000));
  assert.deepEqual(env.by('chunk-reply').map((d) => [d.data.chunk, d.data.status]), [[0, 200]], '只有現役請求發 chunk-reply');
  // 其餘照常：段 2 完成、段 1 重送後完成
  okReply(new2);
  await settle(env);
  const tr = trOf(env);
  assert.equal(tr.length, 5);
  assert.equal(tr[4].body.cues[0].id, 'c31');
  okReply(tr[4]);
  await settle(env);
  assert.equal(env.by('sched-status').pop().data.state, 'done');
  assert.deepEqual(env.by('error'), []);
});

test('跳轉搶佔：停在 auth 之後，被取消的舊請求（舊通行碼）遲到 401 → 不改比對基準，15 秒後不會誤判「通行碼換了」而重送', async () => {
  const secret = '4d'.repeat(32);
  const fresh = '5e'.repeat(32);
  const env = makeEnv({ href: PV, gmStore: store(secret), pageFetch: async () => new Response(MANY, { status: 200 }), quietAbort: true });
  await openAndSeekToLast(env, secret, () => { env.gmStore.token = fresh; });  // 段 0、1 用舊的送出，之後重新配對
  const [, old1, new2] = trOf(env);
  assert.equal(new2.opts.headers['X-Token'], fresh);
  reply(new2, 401, { error: { code: 'UNAUTHORIZED', message: 'x' } });       // 新的也被拒 → 基準＝新的
  await settle(env);
  assert.equal(env.by('sched-status').pop().data.stopReason, 'auth');
  assert.ok(env.clock.delays().includes(15000));
  reply(old1, 401, { error: { code: 'UNAUTHORIZED', message: 'x' } });       // 舊通行碼的請求遲到被拒
  await settle(env);
  const n = trOf(env).length;
  env.clock.runTimers(15000);
  await settle(env);
  assert.equal(trOf(env).length, n, '通行碼沒再換 → 不送');
  assert.equal(env.by('auth-recheck').length, 0);
  assert.ok(env.clock.delays().includes(15000), '繼續等');
  const all = JSON.stringify(env.logs);
  assert.ok(!all.includes(secret) && !all.includes(fresh));
  assert.deepEqual(env.by('error'), []);
});

// ---------------------------------------------------------------------------
// 人名對照表：開始翻譯前先要一次、整個工作階段固定用同一份（名字與台詞都是自己編的）
// ---------------------------------------------------------------------------

const PURE = require('../userscript/translate.user.js');
// 62 句 → 3 段：c1–c30、c31–c60、c61–c62。偶數句以說話者開頭（三個名字輪流），最後一句是音效
const SPK_NAMES = ['アオイ', 'リク', 'ソラ'];
const SPK = (() => {
  const a = ['<tt xml:lang="ja"><body><div>'];
  for (let i = 0; i < 61; i++) {
    const text = i % 2 === 0 ? `（${SPK_NAMES[i % 3]}）<br/>台詞${i}` : `台詞${i}`;
    a.push(`<p begin="${i}s" end="${i + 0.8}s">${text}</p>`);
  }
  a.push('<p begin="70s" end="71s">（風の音）</p>');
  a.push('</div></body></tt>');
  return a.join('');
})();
const SPK_ORDER = ['アオイ', 'ソラ', 'リク'];                    // 首次出現順序
const SPK_TABLE = SPK_ORDER.map((s) => ({ source: s, target: `譯${s}` }));
const glOf = (env) => env.requests.filter((r) => r.path === '/translate/glossary');
const mkSpk = (secret, extra = {}) => makeEnv({ href: PV, gmStore: store(secret), pageFetch: async () => new Response(SPK, { status: 200 }), glossary: 'manual', ...extra });
const loadSub = async (env) => { await (await env.win.fetch('https://h.example/x.ttml2')).text(); await settle(env); };
const noGlossaryLeak = (env) => {
  const all = JSON.stringify(env.logs);
  for (const bad of [...SPK_NAMES, '譯', '台詞', '風の音', 'ほか']) assert.ok(!all.includes(bad), `console 不含 ${bad}`);
};
const errorToasts = (env) => env.by('toast').map((d) => d.data.key).filter((k) => !['translating', 'toggledOn', 'toggledOff', 'tokenSaved'].includes(k));

test('對照表：先送 /translate/glossary、回來之前不送段落；等待期間重開翻譯／重設通行碼／跳轉／位置就緒都不提早送、不再要第二次；成功後每段帶同一份', async () => {
  const secret = 'a7'.repeat(32);
  const fresh = 'b8'.repeat(32);
  const env = mkSpk(secret);
  const { video } = await openPlaying(env, secret);
  await loadSub(env);
  assert.equal(env.by('session-new')[0].data.speakers, 3);
  assert.equal(glOf(env).length, 1);
  const g = glOf(env)[0];
  assert.equal(g.opts.method, 'POST');
  assert.equal(g.opts.timeout, 30000);
  assert.equal(g.opts.headers['X-Token'], secret);
  assert.deepEqual(g.body, { speakers: SPK_ORDER, targetLang: 'zh-TW' }, '沒有作品名就不帶 title');
  assert.equal(trOf(env).length, 0, '對照表回來之前不送段落');
  // 等待期間：關翻譯再開
  env.menu[1].fn();
  await settle(env);
  env.menu[1].fn();
  await settle(env);
  // 重設通行碼
  env.win.promptAnswer = fresh;
  env.menu[2].fn();
  await settle(env);
  // 跳轉、播放位置就緒、2 秒保險
  video.currentTime = 45;
  video.dispatch('seeking');
  video.dispatch('seeked');
  video.dispatch('playing');
  video.dispatch('timeupdate');
  await settle(env);
  env.clock.runTimers(2000);
  await settle(env);
  assert.equal(trOf(env).length, 0, '等待期間任何路徑都不提早送段落');
  assert.equal(glOf(env).length, 1, '不再要第二次');
  assert.equal(g.aborted, false);
  // 回來 → 從目前位置那一段開始，每段都帶同一份
  reply(g, 200, echoGlossary(g), 'X-Cache: MISS\r\n');
  await settle(env);
  assert.deepEqual(trOf(env).map((r) => r.body.cues[0].id), ['c31', 'c61'], '以對照表回來時的位置開始');
  okReply(trOf(env)[0]);
  await settle(env);
  okReply(trOf(env)[1]);
  await settle(env);
  const tr = trOf(env);
  assert.deepEqual(tr.map((r) => r.body.cues[0].id), ['c31', 'c61', 'c1']);
  for (const r of tr) assert.deepEqual(r.body.glossary, SPK_TABLE, r.body.cues[0].id);
  assert.equal(tr[2].opts.headers['X-Token'], fresh);
  const d = env.by('glossary');
  assert.equal(d.length, 1);
  assert.deepEqual(d[0].data, { gen: env.by('session-new')[0].data.gen, ok: true, ms: d[0].data.ms, count: 3, xCache: 'MISS', status: 200, failure: null, hash: PURE.glossaryHash(SPK_TABLE) });
  assert.match(d[0].data.hash, /^[0-9a-f]{8}$/);
  assert.equal(glOf(env).length, 1);
  assert.deepEqual(errorToasts(env), []);
  noGlossaryLeak(env);
  assert.deepEqual(env.by('error'), []);
});

test('對照表：回 500／401／逾時／連不上／不是 JSON／格式不對 → 照常開始翻、各段不帶 glossary、沒有錯誤提示、翻譯不停', async () => {
  const variants = {
    500: (g) => reply(g, 500, { error: { code: 'INTERNAL', message: 'x' } }),
    401: (g) => reply(g, 401, { error: { code: 'UNAUTHORIZED', message: 'x' } }),
    逾時: (g) => g.opts.ontimeout({}),
    連不上: (g) => g.opts.onerror({}),
    不是JSON: (g) => g.opts.onload({ status: 200, responseText: 'oops', responseHeaders: '' }),
    沒有entries: (g) => reply(g, 200, {}),
    空物件: (g) => reply(g, 200, { entries: [{}] }),
    來源對不上: (g) => reply(g, 200, { entries: g.body.speakers.map((s, i) => ({ source: i === 0 ? 'ほか' : s, target: 'x' })) }),
    少一筆: (g) => reply(g, 200, { entries: echoGlossary(g).entries.slice(1) }),
    譯名含括號: (g) => reply(g, 200, { entries: g.body.speakers.map((s) => ({ source: s, target: `譯${s}（主角）` })) }),
    譯名多行: (g) => reply(g, 200, { entries: g.body.speakers.map((s) => ({ source: s, target: `譯\n${s}` })) }),
  };
  for (const [name, answer] of Object.entries(variants)) {
    const secret = 'c9'.repeat(32);
    const env = mkSpk(secret);
    await openPlaying(env, secret);
    await loadSub(env);
    assert.equal(trOf(env).length, 0, name);
    answer(glOf(env)[0]);
    await settle(env);
    assert.deepEqual(trOf(env).map((r) => r.body.cues[0].id), ['c1', 'c31'], `${name}：照常開始翻`);
    okReply(trOf(env)[0]);
    await settle(env);
    assert.equal(trOf(env).length, 3, name);
    for (const r of trOf(env)) assert.equal('glossary' in r.body, false, `${name}：不帶 glossary`);
    const d = env.by('glossary');
    assert.equal(d.length, 1, name);
    assert.equal(d[0].data.ok, false, name);
    assert.equal(d[0].data.count, 0, name);
    assert.equal(d[0].data.hash, null, name);
    assert.deepEqual(errorToasts(env), [], `${name}：對照表失敗不提示`);
    assert.ok(env.by('sched-status').every((s) => s.data.state !== 'stopped'), `${name}：翻譯沒停`);
    assert.equal(glOf(env).length, 1, `${name}：不重試`);
    noGlossaryLeak(env);
    assert.deepEqual(env.by('error'), [], name);
  }
});

test('對照表：送出時同步拋例外 → 不收掉字幕功能、照常開始翻且不帶 glossary、記一筆 dispatch 失敗、同一工作階段不再要', async () => {
  const secret = 'f3'.repeat(32);
  const env = mkSpk(secret, { glossary: 'throw' });
  const { video } = await openPlaying(env, secret);
  await loadSub(env);
  assert.equal(glOf(env).length, 1);
  assert.deepEqual(env.by('teardown'), [], '沒有收掉');
  assert.deepEqual(env.by('error'), []);
  assert.deepEqual(trOf(env).map((r) => r.body.cues[0].id), ['c1', 'c31'], '照常開始翻');
  const d = env.by('glossary');
  assert.equal(d.length, 1);
  assert.deepEqual(d[0].data, { gen: env.by('session-new')[0].data.gen, ok: false, ms: d[0].data.ms, count: 0, xCache: null, status: 0, failure: 'dispatch', hash: null });
  okReply(trOf(env)[0]);
  await settle(env);
  // 之後關翻譯再開、重設通行碼、跳轉 → 都不再要第二次
  env.menu[1].fn();
  await settle(env);
  env.menu[1].fn();
  await settle(env);
  env.win.promptAnswer = 'a1'.repeat(32);
  env.menu[2].fn();
  await settle(env);
  video.currentTime = 65;
  video.dispatch('seeking');
  video.dispatch('seeked');
  await settle(env);
  assert.equal(glOf(env).length, 1, '不再要第二次');
  assert.ok(trOf(env).length >= 3);
  for (const r of trOf(env)) assert.equal('glossary' in r.body, false, r.body.cues[0].id);
  assert.equal(env.by('glossary').length, 1);
  assert.deepEqual(errorToasts(env), []);
  assert.deepEqual(env.by('teardown'), []);
  assert.deepEqual(env.by('error'), []);
});

test('對照表：逾時後才到的成功回應不採用，後面的段落仍不帶 glossary', async () => {
  const secret = 'd1'.repeat(32);
  const env = mkSpk(secret);
  await openPlaying(env, secret);
  await loadSub(env);
  const g = glOf(env)[0];
  g.opts.ontimeout({});
  await settle(env);
  assert.equal(trOf(env).length, 2);
  reply(g, 200, echoGlossary(g), 'X-Cache: MISS\r\n');           // 遲到的成功
  await settle(env);
  okReply(trOf(env)[0]);
  okReply(trOf(env)[1]);
  await settle(env);
  const tr = trOf(env);
  assert.equal(tr.length, 3);
  for (const r of tr) assert.equal('glossary' in r.body, false, r.body.cues[0].id);
  assert.equal(env.by('glossary').length, 1, '遲到的回應不再記一次');
  assert.equal(env.by('glossary')[0].data.failure, 'timeout');
  assert.deepEqual(env.by('error'), []);
});

test('對照表：翻譯關著時載入字幕不送對照表；重新開啟才送一次；對照表在關著時回來 → 不送段落，再開才帶表送出', async () => {
  const secret = 'e2'.repeat(32);
  const env = mkSpk(secret);
  await openPlaying(env, secret);
  env.menu[1].fn();                                              // 關翻譯
  await settle(env);
  await loadSub(env);
  assert.equal(env.by('session-new').length, 1);
  assert.equal(glOf(env).length, 0, '關著不送作品名與說話者');
  assert.equal(trOf(env).length, 0);
  env.menu[1].fn();                                              // 再開
  await settle(env);
  assert.equal(glOf(env).length, 1, '再開才要一次');
  assert.equal(trOf(env).length, 0);
  const g = glOf(env)[0];
  env.menu[1].fn();                                              // 等待中又關掉
  await settle(env);
  reply(g, 200, echoGlossary(g));                                // 關著時回來
  await settle(env);
  assert.equal(trOf(env).length, 0, '關著不送段落');
  assert.equal(env.by('glossary')[0].data.ok, true);
  env.menu[1].fn();                                              // 再開
  await settle(env);
  assert.equal(trOf(env).length, 2);
  for (const r of trOf(env)) assert.deepEqual(r.body.glossary, SPK_TABLE);
  assert.equal(glOf(env).length, 1, '不再要第二次');
  assert.deepEqual(env.by('error'), []);
});

test('對照表：所有段落都被略過（字幕語言＝目標語言、每句都太長）或字幕沒有說話者 → 不送對照表請求', async () => {
  const secret = 'f3'.repeat(32);
  const zh = '<tt xml:lang="zh-TW"><body><div><p begin="1s" end="2s">（小明）<br/>你好</p></div></body></tt>';
  const long = `<tt xml:lang="ja"><body><div><p begin="1s" end="2s">（アオイ）${'あ'.repeat(2100)}</p></div></body></tt>`;
  for (const [name, doc] of [['目標語言', zh], ['每句都太長', long]]) {
    const env = makeEnv({ href: PV, gmStore: store(secret), pageFetch: async () => new Response(doc, { status: 200 }), glossary: 'manual' });
    await openPlaying(env, secret);
    await loadSub(env);
    assert.equal(env.by('session-new').length, 1, name);
    assert.equal(glOf(env).length, 0, name);
    assert.equal(trOf(env).length, 0, name);
    assert.deepEqual(env.by('error'), [], name);
  }
  // 沒有說話者：直接送段落，不帶 glossary
  const env = makeEnv({ href: PV, gmStore: store(secret), pageFetch: async () => new Response(MANY, { status: 200 }), glossary: 'manual' });
  await openPlaying(env, secret);
  await loadSub(env);
  assert.equal(env.by('session-new')[0].data.speakers, 0);
  assert.equal(glOf(env).length, 0);
  assert.equal(trOf(env).length, 2);
  for (const r of trOf(env)) assert.equal('glossary' in r.body, false);
  assert.equal(env.by('glossary').length, 0);
  assert.deepEqual(env.by('error'), []);
});

test('對照表：等待期間換集 → 舊請求被取消、不在舊工作階段啟動翻譯；遲到的舊回應不影響新工作階段（新的還在等時也一樣）', async () => {
  for (const quietAbort of [false, true]) {
    const tag = quietAbort ? '取消後仍遲到回呼' : '取消時同步回呼 onabort';
    const secret = 'a4'.repeat(32);
    const env = mkSpk(secret, { quietAbort });
    const { video } = await openPlaying(env, secret);
    await loadSub(env);
    const g1 = glOf(env)[0];
    video.dispatch('emptied');                                   // 換集
    await settle(env);
    assert.equal(g1.aborted, true, `${tag}：舊請求被取消`);
    assert.equal(trOf(env).length, 0, `${tag}：不在舊工作階段啟動翻譯`);
    await loadSub(env);                                          // 新一集
    assert.equal(env.by('session-new').length, 2, tag);
    const g2 = glOf(env)[1];
    assert.ok(g2 && !g2.aborted, `${tag}：新一集要自己的對照表`);
    if (quietAbort) {
      reply(g1, 200, { entries: [{ source: 'アオイ', target: '舊' }] });   // 舊的遲到成功
      await settle(env);
      assert.equal(trOf(env).length, 0, `${tag}：新的還在等，不被舊回應放行`);
      assert.equal(env.by('glossary').length, 0, `${tag}：舊回應不記`);
    }
    reply(g2, 200, echoGlossary(g2));
    await settle(env);
    assert.equal(trOf(env).length, 2, tag);
    for (const r of trOf(env)) assert.deepEqual(r.body.glossary, SPK_TABLE, tag);
    assert.equal(env.by('glossary').length, 1, tag);
    assert.equal(env.by('glossary')[0].data.gen, env.by('session-new')[1].data.gen, tag);
    assert.deepEqual(env.by('error'), [], tag);
  }
});

test('對照表：等待期間關播放器 → 取消請求、不送段落；同一個工作階段再開 → 重新要一次（共 2 筆）、回來後段落帶表；已定案（成功／失敗）的關了再開不再要；出錯收尾時也取消', async () => {
  const secret = 'b5'.repeat(32);
  for (const quietAbort of [false, true]) {
    const tag = quietAbort ? '取消後仍遲到回呼' : '取消時同步回呼 onabort';
    const env = mkSpk(secret, { quietAbort });
    const { player } = await openPlaying(env, secret);
    await loadSub(env);
    const g = glOf(env)[0];
    player.classList.remove('dv-player-fullscreen');
    await settle(env);
    assert.equal(g.aborted, true, `${tag}：關播放器取消對照表請求`);
    assert.equal(trOf(env).length, 0, `${tag}：不送段落`);
    if (quietAbort) {
      reply(g, 200, { entries: [{ source: 'アオイ', target: '舊' }] });   // 被取消的那筆遲到回來
      await settle(env);
      assert.equal(env.by('glossary').length, 0, `${tag}：遲到的回應不採用`);
    }
    player.classList.add('dv-player-fullscreen');
    await settle(env);
    assert.equal(glOf(env).length, 2, `${tag}：同一個工作階段再開 → 重新要一次`);
    assert.equal(trOf(env).length, 0, `${tag}：新的對照表回來之前不送段落`);
    const g2 = glOf(env)[1];
    assert.deepEqual(g2.body, g.body, `${tag}：送的是同一份說話者`);
    reply(g2, 200, echoGlossary(g2));
    await settle(env);
    assert.equal(trOf(env).length, 2, `${tag}：回來後開始翻`);
    for (const r of trOf(env)) assert.deepEqual(r.body.glossary, SPK_TABLE, tag);
    assert.equal(env.by('session-new').length, 1, `${tag}：沒有換工作階段`);
    // ready 之後再關、再開：不再要
    player.classList.remove('dv-player-fullscreen');
    await settle(env);
    player.classList.add('dv-player-fullscreen');
    await settle(env);
    assert.equal(glOf(env).length, 2, `${tag}：已定案（成功）不再要`);
    assert.deepEqual(env.by('error'), [], tag);
  }

  // 真的失敗之後關了再開：不再要、不帶表
  const envF = mkSpk(secret);
  const pF = await openPlaying(envF, secret);
  await loadSub(envF);
  reply(glOf(envF)[0], 500, { error: { code: 'INTERNAL', message: 'x' } });
  await settle(envF);
  assert.equal(trOf(envF).length, 2);
  pF.player.classList.remove('dv-player-fullscreen');
  await settle(envF);
  pF.player.classList.add('dv-player-fullscreen');
  await settle(envF);
  assert.equal(glOf(envF).length, 1, '已定案（失敗）不再要');
  for (const r of trOf(envF)) assert.equal('glossary' in r.body, false);
  assert.deepEqual(envF.by('error'), []);

  // 出錯收尾
  const env2 = mkSpk(secret);
  const p2 = await openPlaying(env2, secret);
  await loadSub(env2);
  const g2 = glOf(env2)[0];
  Object.defineProperty(p2.video, 'currentTime', { get() { throw new Error('boom'); }, configurable: true });
  p2.video.dispatch('timeupdate');
  await settle(env2);
  assert.equal(env2.by('teardown')[0].data.reason, 'error');
  assert.equal(g2.aborted, true, '收尾時取消對照表請求');
  assert.equal(trOf(env2).length, 0);
});

// ===========================================================================
// 油猴腳本載入器：外層啟動器（bootLoader）＋內建版；覆蓋版＝同一個檔的更新版本
// ===========================================================================

const crypto = require('node:crypto');
const BUILTIN = /const VERSION = '([^']+)';/.exec(SOURCE)[1];
const ORIGIN = 'http://127.0.0.1:9123';
const SETTINGS_URL = `${ORIGIN}/settings`;
const MENU_OFF = 'Disable server updates and clear downloaded code';
const MENU_ON = 'Re-enable server updates';
const sign = (key, text) => crypto.createHmac('sha256', key).update(text, 'utf8').digest('hex');

// 改寫一定要真的換到東西（避免改寫落空、測試白過）
function mustReplace(text, from, to) {
  assert.ok(text.includes(from), `覆蓋版改寫找不到：${from.slice(0, 60)}`);
  return text.replace(from, to);
}
// 覆蓋版程式＝這個檔換掉版本號（標頭與 VERSION），可再改寫內容
function overrideCode(version, edit) {
  let code = mustReplace(SOURCE, `// @version      ${BUILTIN}`, `// @version      ${version}`);
  code = mustReplace(code, `const VERSION = '${BUILTIN}';`, `const VERSION = '${version}';`);
  return edit ? edit(code) : code;
}
// GM 儲存裡的 loader.override 紀錄（簽章用 node:crypto）
function overrideRecord(secret, version = '0.15.65', { edit, origin = ORIGIN } = {}) {
  const code = overrideCode(version, edit);
  const signature = sign(secret, code);
  return { raw: JSON.stringify({ schema: 1, version, code, signature, origin, savedAt: 1 }), code, signature, version };
}
// 伺服器 GET /userscript/latest 的回應內容
function latestBody(secret, version, edit) {
  const code = overrideCode(version, edit);
  return { version, code, signature: sign(secret, code) };
}
const pvStore = (secret, extra = {}) => ({ serverOrigin: ORIGIN, token: secret, uiLang: 'en', ...extra });
const okPage = async (input) => new Response(urlOf(input).includes('.ttml2') ? SAMPLE : '{}', { status: 200 });
const failPage = async () => new Response('{}', { status: 500 });   // 設定頁讀不到設定（不配對、不寫 GM 儲存）
const bootOf = (env) => env.by('loader-boot').map((d) => d.data);
const startsOf = (env) => env.by('script-start').map((d) => d.data.version);
const fallbacksOf = (env) => env.by('loader-fallback').map((d) => d.data);
const updatesOf = (env) => env.by('loader-update').map((d) => d.data);
const jsonOf = (v) => (typeof v === 'string' && v !== '' ? JSON.parse(v) : v);
// loader.bad 是清單（新的在前）：取最新的一筆
const badOf = (store) => { const l = jsonOf(store['loader.bad']); assert.ok(Array.isArray(l), 'loader.bad 是清單'); return l[0]; };
// console 不可出現通行碼、簽章、程式內容
function noLeak(env, ...secrets) {
  const all = JSON.stringify(env.logs);
  for (const s of secrets) assert.ok(!all.includes(s), `console 洩漏：${String(s).slice(0, 12)}…`);
}
async function openPlayer(env) {
  const parts = buildPlayer(env);
  env.clock.runTimers(300);
  parts.player.classList.add('dv-player-fullscreen');
  await settle(env);
  return parts;
}

test('載入器：儲存裡有較新的合法覆蓋版 → Prime Video 執行覆蓋版（只有一份、沒有遞迴）；GM_* 只靠參數傳入也能運作', async () => {
  const secret = 'a7'.repeat(32);
  const ov = overrideRecord(secret, '0.15.65');
  const env = makeEnv({ href: PV, pageFetch: okPage, gmStore: pvStore(secret, { 'loader.override': ov.raw }) });
  assert.equal(env.ctx.GM_getValue, undefined, 'GM_* 不是全域（和 Tampermonkey 一樣是閉包變數）');
  assert.deepEqual(bootOf(env).map((b) => [b.mode, b.active, b.builtin, b.evalOk]), [['override', '0.15.65', BUILTIN, true]]);
  assert.deepEqual(startsOf(env), ['0.15.65'], '只啟動覆蓋版一次；內建版沒有被啟動');
  assert.deepEqual(fallbacksOf(env), []);
  assert.notEqual(env.win.fetch, okPage, 'fetch 由覆蓋版接手');
  assert.equal(env.by('script-start')[0].data.fetchHooked, true);
  assert.deepEqual(env.menu.map((m) => m.label), ['Open settings', 'Translation on/off (this tab)', 'Set access token', MENU_OFF],
    '原有 3 項＋外層 1 項');
  assert.equal(env.gmStore['loader.override'], ov.raw, '覆蓋版保留');
  assert.equal(env.gmStore['loader.bad'], undefined);
  // 覆蓋版用參數拿到的 GM_xmlhttpRequest 讀設定，流程照常
  assert.equal(env.requests[0].path, '/api/settings');
  assert.equal(env.requests[0].opts.headers['X-Token'], secret);
  reply(env.requests[0], 200, SETTINGS(secret));
  assert.equal(env.by('settings-loaded')[0].data.ok, true);
  // 播放器打開：覆蓋版經 loaderHost.notifyPlayerOpen 通知外層查新版
  await openPlayer(env);
  assert.deepEqual(env.by('player-open').map((d) => d.data.open), [true]);
  assert.equal(env.updates.length, 1);
  // 覆蓋版註冊的選單能動（GM_registerMenuCommand 也是參數）
  env.menu[1].fn();
  assert.deepEqual(env.by('menu-toggle').map((d) => d.data.enabled), [false]);
  assert.equal(env.by('loader-boot').length, 1, '沒有遞迴啟動');
  noLeak(env, secret, ov.signature);
});

test('載入器：覆蓋版語法錯誤 → 隔離該簽章、清掉，同一次載入改跑內建版（只有一份）', () => {
  const secret = 'a8'.repeat(32);
  const ov = overrideRecord(secret, '0.15.65', { edit: (c) => mustReplace(c, "'use strict';", "'use strict';\nconst = ;") });
  const env = makeEnv({ href: PV, pageFetch: okPage, gmStore: pvStore(secret, { 'loader.override': ov.raw }) });
  assert.deepEqual(fallbacksOf(env), [{ reason: 'compile-error', thisPage: 'builtin' }]);
  assert.deepEqual(bootOf(env).map((b) => [b.mode, b.active, b.reason]), [['builtin', BUILTIN, 'compile-error']]);
  assert.deepEqual(startsOf(env), [BUILTIN]);
  assert.equal(env.gmStore['loader.override'], '');
  assert.equal(jsonOf(env.gmStore['loader.bad']).length, 1);
  const bad = badOf(env.gmStore);
  assert.deepEqual([bad.signature, bad.version, bad.reason, typeof bad.at], [ov.signature, '0.15.65', 'compile-error', 'number']);
  assert.equal(env.menu.length, 4);
  assert.equal(env.menu[3].label, MENU_OFF);
  noLeak(env, secret, ov.signature, 'const = ;');
});

test('載入器（隔離清單）：A 被隔離 → B 被隔離 → 伺服器再提供 A：不下載、不執行；直接放進儲存也認得', () => {
  const secret = 'c6'.repeat(32);
  const crashBoot = (c) => mustReplace(c, 'function startBrowser(loaderHost) {', "function startBrowser(loaderHost) {\n  if (loaderHost && loaderHost.isOverride) throw new Error('boom');");
  const A = latestBody(secret, '0.15.65', crashBoot);
  const B = latestBody(secret, '0.15.66', crashBoot);
  const gmStore = pvStore(secret);
  // 下載 X → 下一次載入啟動失敗、被隔離
  const downloadThenQuarantine = (body) => {
    delete gmStore['loader.lastCheckAt'];   // 模擬過了 10 分鐘（各分頁共用的檢查間隔）
    const dl = makeEnv({ href: PV, pageFetch: okPage, gmStore });
    dl.fireLoad();
    reply(dl.updates[0], 200, body);
    assert.deepEqual(updatesOf(dl), [{ ok: true, version: body.version }]);
    const boot = makeEnv({ href: PV, pageFetch: okPage, gmStore });
    assert.deepEqual(fallbacksOf(boot), [{ reason: 'boot-threw', thisPage: 'no-script' }], body.version);
    assert.equal(gmStore['loader.override'], '');
  };
  downloadThenQuarantine(A);
  downloadThenQuarantine(B);
  assert.deepEqual(jsonOf(gmStore['loader.bad']).map((e) => [e.signature, e.version, e.reason]),
    [[B.signature, '0.15.66', 'boot-threw'], [A.signature, '0.15.65', 'boot-threw']], 'B 在前、A 沒被忘掉');
  // 伺服器再提供 A：不下載
  delete gmStore['loader.lastCheckAt'];   // 模擬過了 10 分鐘
  const again = makeEnv({ href: PV, pageFetch: okPage, gmStore });
  again.fireLoad();
  reply(again.updates[0], 200, A);
  assert.deepEqual(updatesOf(again), [{ ok: false, reason: 'quarantined' }]);
  assert.equal(gmStore['loader.override'], '');
  // A 直接出現在儲存裡（例如別的分頁在隔離前寫入）：不執行、清掉
  gmStore['loader.override'] = JSON.stringify({ schema: 1, version: A.version, code: A.code, signature: A.signature, origin: ORIGIN, savedAt: 1 });
  const boot = makeEnv({ href: PV, pageFetch: okPage, gmStore });
  assert.deepEqual(bootOf(boot).map((b) => [b.mode, b.reason]), [['builtin', 'quarantined']]);
  assert.deepEqual(startsOf(boot), [BUILTIN]);
  assert.equal(gmStore['loader.override'], '');
  noLeak(boot, secret, A.signature, B.signature);
});

test('載入器（隔離清單）：最多 8 筆，第 9 筆進來擠掉最舊的；舊格式單一物件當一筆保留', () => {
  const secret = 'c7'.repeat(32);
  const broken = overrideRecord(secret, '0.15.65', { edit: (c) => mustReplace(c, "'use strict';", "'use strict';\nconst = ;") });
  const old = (i) => ({ signature: i.toString(16).padStart(64, 'e'), version: '0.6.0', reason: 'boot-threw', at: i });
  const eight = [8, 7, 6, 5, 4, 3, 2, 1].map(old);
  const gmStore = pvStore(secret, { 'loader.override': broken.raw, 'loader.bad': JSON.stringify(eight) });
  makeEnv({ href: PV, pageFetch: okPage, gmStore });
  const list = jsonOf(gmStore['loader.bad']);
  assert.equal(list.length, 8);
  assert.deepEqual([list[0].signature, list[0].reason], [broken.signature, 'compile-error']);
  assert.deepEqual(list.slice(1).map((e) => e.at), [8, 7, 6, 5, 4, 3, 2], '最舊的 1 被擠掉');

  // 舊格式（單一物件）：被隔離的那一版仍認得，再隔離一版時保留成清單的第二筆
  const legacy = pvStore(secret, { 'loader.override': broken.raw, 'loader.bad': JSON.stringify(old(1)) });
  makeEnv({ href: PV, pageFetch: okPage, gmStore: legacy });
  assert.deepEqual(jsonOf(legacy['loader.bad']).map((e) => e.signature), [broken.signature, old(1).signature]);
  const good = overrideRecord(secret, '0.15.65');
  const legacy2 = pvStore(secret, { 'loader.override': good.raw, 'loader.bad': JSON.stringify({ signature: good.signature, version: '0.15.65', reason: 'boot-threw', at: 1 }) });
  const env = makeEnv({ href: PV, pageFetch: okPage, gmStore: legacy2 });
  assert.deepEqual(bootOf(env).map((b) => [b.mode, b.reason]), [['builtin', 'quarantined']]);
  // 壞資料當空清單：照常執行合法覆蓋版
  const junk = pvStore(secret, { 'loader.override': good.raw, 'loader.bad': '{broken' });
  assert.deepEqual(bootOf(makeEnv({ href: PV, pageFetch: okPage, gmStore: junk })).map((b) => b.mode), ['override']);
});

test('載入器：覆蓋版啟動丟例外／沒呼叫 bootOk（init 把生命週期收掉、fetch 沒換成）→ 隔離並清空、這一次不啟動內建版、外層選單照註冊；下一次跑內建版', () => {
  const secret = 'a9'.repeat(32);
  const variants = [
    ['boot-threw', (c) => mustReplace(c, 'function startBrowser(loaderHost) {', "function startBrowser(loaderHost) {\n  if (loaderHost && loaderHost.isOverride) throw new Error('boom');"), {}, [], 1],
    ['no-boot-ok', (c) => mustReplace(c, "loadSettings('start');", "throw new Error('init-boom');"), {}, ['0.15.65'], 4],
    ['no-boot-ok', undefined, { fetchLocked: true }, ['0.15.65'], 4],
  ];
  for (const [reason, edit, envOpts, starts, menuLen] of variants) {
    const ov = overrideRecord(secret, '0.15.65', { edit });
    const gmStore = pvStore(secret, { 'loader.override': ov.raw });
    const env = makeEnv({ href: PV, pageFetch: okPage, gmStore, ...envOpts });
    assert.deepEqual(fallbacksOf(env), [{ reason, thisPage: 'no-script' }], reason);
    assert.deepEqual(bootOf(env), [], '這一次沒有成功啟動任何一份');
    assert.deepEqual(startsOf(env), starts, '內建版沒有被啟動');
    assert.equal(env.gmStore['loader.override'], '');
    assert.equal(badOf(env.gmStore).signature, ov.signature);
    assert.equal(badOf(env.gmStore).reason, reason);
    assert.equal(env.gmStore['loader.fail'], undefined, '啟動期間的 teardown 不另外計數');
    assert.equal(env.menu.length, menuLen);
    assert.equal(env.menu[menuLen - 1].label, MENU_OFF, '外層選單項照註冊');
    if (reason === 'boot-threw') assert.equal(env.win.fetch, okPage);
    noLeak(env, secret, ov.signature);
    // 外層不印例外訊息（init 的錯誤則由腳本自己的 guard 照舊記錄，不屬於載入器）
    if (reason === 'boot-threw') noLeak(env, 'boom');
    const next = makeEnv({ href: PV, pageFetch: okPage, gmStore });
    assert.deepEqual(bootOf(next).map((b) => [b.mode, b.reason]), [['builtin', 'none']]);
    assert.deepEqual(startsOf(next), [BUILTIN]);
  }
});

test('載入器：頁面不准動態執行 → 用內建版、不清除也不隔離覆蓋版；沒有覆蓋版時 evalOk 照記', () => {
  const secret = 'b0'.repeat(32);
  const ov = overrideRecord(secret, '0.15.65');
  const env = makeEnv({ href: PV, pageFetch: okPage, gmStore: pvStore(secret, { 'loader.override': ov.raw }), evalBlocked: true });
  assert.deepEqual(fallbacksOf(env), [{ reason: 'eval-blocked', thisPage: 'builtin' }]);
  assert.deepEqual(bootOf(env).map((b) => [b.mode, b.reason, b.evalOk]), [['builtin', 'eval-blocked', false]]);
  assert.deepEqual(startsOf(env), [BUILTIN]);
  assert.equal(env.gmStore['loader.override'], ov.raw);
  assert.equal(env.gmStore['loader.bad'], undefined);
  const plain = makeEnv({ href: PV, pageFetch: okPage, gmStore: pvStore(secret), evalBlocked: true });
  assert.deepEqual(bootOf(plain).map((b) => [b.mode, b.reason, b.evalOk]), [['builtin', 'none', false]]);
  assert.deepEqual(fallbacksOf(plain), []);
});

// ---------------------------------------------------------------------------
// YouTube 的 Trusted Types（plans/imt-lite-loader-csp.md「自動測試」）：new Function 被擋時外殼改用具名政策＋間接 eval；
// 只限 youtube.com 與子網域。框架（聊天室）那一半在 userscript-webpage-browser.test.js
// ---------------------------------------------------------------------------

const YT = 'https://www.youtube.com/';
const LOADER_PARAM_NAMES = [.../const LOADER_PARAMS = \[([^\]]*)\];/.exec(SOURCE)[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
// tt-eval 的包裝（外殼核對原文用的那一份）
const ttWrapped = (code) => `function(${LOADER_PARAM_NAMES.join(',')}){\n${code}\n}`;
const badSyntax = (c) => mustReplace(c, "'use strict';", "'use strict';\nconst = ;");
const loaderStatusOf = (env) => env.by('loader-status').map((d) => d.data);
const ctxGet = (env, expr) => vm.runInContext(expr, env.ctx);

test('載入器 Trusted Types（1）：一般網站、直接開的 YouTube 網址 new Function 照常可用 → via function，有 trustedTypes 也不建政策', () => {
  const secret = 'd1'.repeat(32);
  for (const href of ['https://news.example.org/a', 'https://www.youtube.com/watch?v=abc', PV]) {
    const ov = overrideRecord(secret, '0.15.65');
    const env = makeEnv({ href, pageFetch: okPage, gmStore: pvStore(secret, { 'loader.override': ov.raw }), tt: { block: false } });
    assert.deepEqual(bootOf(env).map((b) => [b.mode, b.active, b.via, b.why, b.evalOk]), [['override', '0.15.65', 'function', null, true]], href);
    assert.deepEqual(env.tt.policies, [], `${href}：new Function 成功就不碰 Trusted Types`);
    assert.equal(env.tt.evals, 0, href);
    assert.deepEqual(fallbacksOf(env), [], href);
    noLeak(env, secret, ov.signature);
  }
  // 內建版的 loader-boot 也帶 via／why
  const none = makeEnv({ href: 'https://news.example.org/a', pageFetch: okPage, gmStore: pvStore(secret) });
  assert.deepEqual(bootOf(none).map((b) => [b.mode, b.reason, b.via, b.why]), [['builtin', 'none', 'builtin', null]]);
});

test('載入器 Trusted Types（2）：YouTube 首頁 new Function 被擋 → 具名政策＋eval 執行下載版（via tt-eval），政策只建一次；沒有可用的下載版時整個啟動不建政策', () => {
  const secret = 'd2'.repeat(32);
  const ov = overrideRecord(secret, '0.15.65');
  for (const href of [YT, 'https://m.youtube.com/', 'https://youtube.com/']) {
    const gmStore = pvStore(secret, { 'loader.override': ov.raw });
    const env = makeEnv({ href, pageFetch: okPage, gmStore, tt: true });
    assert.deepEqual(bootOf(env).map((b) => [b.mode, b.active, b.builtin, b.reason, b.via, b.why, b.evalOk]),
      [['override', '0.15.65', BUILTIN, 'valid', 'tt-eval', null, false]], href);
    assert.deepEqual(env.tt.policies, ['yakuru-loader'], `${href}：政策只建一次`);
    assert.equal(env.tt.evals, 1);
    assert.deepEqual(fallbacksOf(env), []);
    assert.equal(gmStore['loader.override'], ov.raw, '下載版保留');
    assert.equal(gmStore['loader.bad'], undefined);
    assert.equal(ctxGet(env, 'typeof GM_getValue'), 'undefined', 'GM_* 不是全域：下載版只靠參數拿到');
    assert.equal(env.menu[env.menu.length - 1].label, MENU_OFF);
    assert.equal(env.by('loader-boot').length, 1, '只啟動一份、沒有遞迴');
    noLeak(env, secret, ov.signature);
  }
  // 探測階段不建政策：沒有下載版、下載版不合格（簽章錯／已隔離／停用）→ createPolicy 一次都沒呼叫
  const cases = [
    ['沒有下載版', {}, 'none'],
    ['簽章錯', { 'loader.override': overrideRecord('ee'.repeat(32), '0.15.65').raw }, 'bad-signature'],
    ['已隔離', { 'loader.override': ov.raw, 'loader.bad': JSON.stringify([{ signature: ov.signature, version: '0.15.65', reason: 'boot-threw', at: 1 }]) }, 'quarantined'],
    ['停用', { 'loader.override': ov.raw, 'loader.disabled': true }, 'disabled'],
  ];
  for (const [label, extra, reason] of cases) {
    const env = makeEnv({ href: YT, pageFetch: okPage, gmStore: pvStore(secret, extra), tt: true });
    assert.deepEqual(bootOf(env).map((b) => [b.mode, b.reason, b.via, b.evalOk]), [['builtin', reason, 'builtin', false]], label);
    assert.deepEqual(env.tt.policies, [], `${label}：沒有要編譯的東西就不建政策`);
  }
});

test('載入器 Trusted Types（3）：不是 YouTube 的網站就算有 trustedTypes 也不走這條路——被擋 → 內建版，不隔離、不清除、不建政策', () => {
  const secret = 'd3'.repeat(32);
  const ov = overrideRecord(secret, '0.15.65');
  for (const href of [PV, 'https://x.com/home', 'https://notyoutube.com/', 'https://youtube.com.evil.example/', 'https://www.youtube-nocookie.com/embed/x']) {
    const gmStore = pvStore(secret, { 'loader.override': ov.raw });
    const env = makeEnv({ href, pageFetch: okPage, gmStore, tt: true });
    assert.deepEqual(fallbacksOf(env), [{ reason: 'eval-blocked', thisPage: 'builtin' }], href);
    assert.deepEqual(bootOf(env).map((b) => [b.mode, b.active, b.reason, b.via, b.evalOk]), [['builtin', BUILTIN, 'eval-blocked', 'builtin', false]], href);
    assert.deepEqual(env.tt.policies, [], href);
    assert.equal(env.tt.evals, 0, href);
    assert.equal(gmStore['loader.override'], ov.raw, `${href}：不清除`);
    assert.equal(gmStore['loader.bad'], undefined, `${href}：不隔離`);
  }
});

test('載入器 Trusted Types（4）：YouTube 上政策建不了、或 eval(TrustedScript) 仍丟 EvalError → 被擋：內建版一次，不隔離、不清除下載版', () => {
  const secret = 'd4'.repeat(32);
  const ov = overrideRecord(secret, '0.15.65');
  for (const tt of [{ policy: 'throw' }, { script: 'evalerror' }]) {
    const gmStore = pvStore(secret, { 'loader.override': ov.raw });
    const env = makeEnv({ href: YT, pageFetch: okPage, gmStore, tt, readyState: 'complete' });
    const label = JSON.stringify(tt);
    assert.deepEqual(fallbacksOf(env), [{ reason: 'eval-blocked', thisPage: 'builtin' }], label);
    assert.deepEqual(bootOf(env).map((b) => [b.mode, b.active, b.reason, b.via, b.why]), [['builtin', BUILTIN, 'eval-blocked', 'builtin', 'tt-blocked']], label);
    assert.deepEqual(env.tt.policies, ['yakuru-loader'], label);
    assert.equal(gmStore['loader.override'], ov.raw, `${label}：不清除`);
    assert.equal(gmStore['loader.bad'], undefined, `${label}：不隔離`);
    assert.deepEqual(loaderStatusOf(env), [{ mode: 'builtin', active: BUILTIN, builtin: BUILTIN, shell: 4, via: 'builtin', reason: 'eval-blocked', why: 'tt-blocked' }], label);
    // 下一次載入照樣再試（不是內容的錯）
    const next = makeEnv({ href: YT, pageFetch: okPage, gmStore, tt });
    assert.deepEqual(bootOf(next).map((b) => [b.mode, b.reason]), [['builtin', 'eval-blocked']], label);
  }
});

test('載入器 Trusted Types（5）：語法錯誤——new Function 路徑與 tt-eval 路徑都隔離並清除、同一次載入改跑內建版', () => {
  const secret = 'd5'.repeat(32);
  for (const [href, tt, via] of [['https://news.example.org/a', null, 'function'], [YT, true, 'tt-eval']]) {
    const ov = overrideRecord(secret, '0.15.65', { edit: badSyntax });
    const gmStore = pvStore(secret, { 'loader.override': ov.raw });
    const env = makeEnv({ href, pageFetch: okPage, gmStore, tt, readyState: 'complete' });
    assert.deepEqual(fallbacksOf(env), [{ reason: 'compile-error', thisPage: 'builtin' }], via);
    assert.deepEqual(bootOf(env).map((b) => [b.mode, b.active, b.reason, b.via, b.why]), [['builtin', BUILTIN, 'compile-error', 'builtin', 'syntax-error']], via);
    assert.equal(gmStore['loader.override'], '', `${via}：清掉`);
    assert.deepEqual([badOf(gmStore).signature, badOf(gmStore).reason], [ov.signature, 'compile-error'], via);
    assert.deepEqual(loaderStatusOf(env).map((s) => [s.mode, s.reason, s.why]), [['builtin', 'compile-error', 'syntax-error']], via);
    noLeak(env, secret, ov.signature, 'const = ;');
  }
});

test('載入器 Trusted Types（6）：拼字串的邊界——本體跳出包裝 → 原文核對不符、不呼叫、照 compile-error 隔離；跳出後丟例外（走不到核對）也隔離；尾端是單行註解照常執行', () => {
  const secret = 'd6'.repeat(32);
  // (a) 跳出函式：跳出去的那一段在 eval 當下已經執行（計畫寫明的限制），但下載版本身不被呼叫、拿不到 GM 函式
  const escape = overrideRecord(secret, '0.15.65', { edit: (c) => `${c}\n}); globalThis.__escaped = 1; (function(){` });
  const gmStore = pvStore(secret, { 'loader.override': escape.raw });
  const env = makeEnv({ href: YT, pageFetch: okPage, gmStore, tt: true, readyState: 'complete' });
  assert.equal(ctxGet(env, 'globalThis.__escaped'), 1, '前提：真的跳出去了');
  assert.deepEqual(fallbacksOf(env), [{ reason: 'compile-error', thisPage: 'builtin' }]);
  assert.deepEqual(bootOf(env).map((b) => [b.mode, b.active, b.reason, b.why]), [['builtin', BUILTIN, 'compile-error', 'shape-mismatch']]);
  assert.equal(env.by('loader-boot').length, 1, '下載版沒有被呼叫（它會另外記一行 loader-boot）');
  assert.equal(gmStore['loader.override'], '');
  assert.deepEqual([badOf(gmStore).signature, badOf(gmStore).reason], [escape.signature, 'compile-error']);
  // 下一次載入：紀錄已清；同一份又出現在儲存裡也被隔離清單擋下，不再求值
  gmStore['loader.override'] = escape.raw;
  const again = makeEnv({ href: YT, pageFetch: okPage, gmStore, tt: true });
  assert.deepEqual(bootOf(again).map((b) => [b.mode, b.reason]), [['builtin', 'quarantined']]);
  assert.equal(ctxGet(again, 'typeof globalThis.__escaped'), 'undefined', '不再執行它');
  assert.equal(again.tt.evals, 0);

  // (b) 跳出後丟例外：eval 丟的不是 EvalError → 當內容有問題隔離（不是當環境阻擋、每次重跑）
  const thrower = overrideRecord(secret, '0.15.65', { edit: (c) => `${c}\n}); throw new Error('x'); (function(){` });
  const store2 = pvStore(secret, { 'loader.override': thrower.raw });
  const env2 = makeEnv({ href: YT, pageFetch: okPage, gmStore: store2, tt: true });
  assert.deepEqual(fallbacksOf(env2), [{ reason: 'compile-error', thisPage: 'builtin' }]);
  assert.deepEqual(bootOf(env2).map((b) => [b.mode, b.reason, b.why]), [['builtin', 'compile-error', 'eval-threw']]);
  assert.equal(store2['loader.override'], '');
  assert.equal(badOf(store2).signature, thrower.signature);
  const next2 = makeEnv({ href: YT, pageFetch: okPage, gmStore: store2, tt: true });
  assert.deepEqual(bootOf(next2).map((b) => [b.mode, b.reason]), [['builtin', 'none']]);
  assert.equal(next2.tt.evals, 0, '下一次載入不再執行它');

  // (c) 尾端是單行註解：包裝有換行，照常執行
  const comment = overrideRecord(secret, '0.15.65', { edit: (c) => `${c}\n// x` });
  const env3 = makeEnv({ href: YT, pageFetch: okPage, gmStore: pvStore(secret, { 'loader.override': comment.raw }), tt: true });
  assert.deepEqual(bootOf(env3).map((b) => [b.mode, b.active, b.via]), [['override', '0.15.65', 'tt-eval']]);
  noLeak(env, secret, escape.signature, '__escaped');
  noLeak(env2, secret, thrower.signature);
});

test('載入器 Trusted Types（7）：頁面在外殼啟動之後換掉 Function.prototype.toString → 核對仍用外殼一開始存下的原生版本', () => {
  const secret = 'd7'.repeat(32);
  // 換成一律說「我就是包裝」的假 toString：外殼要是用當下的，跳出包裝的那一份會被當成合法而呼叫
  const escape = overrideRecord(secret, '0.15.65', { edit: (c) => `${c}\n}); globalThis.__escaped = 1; (function(){` });
  const liar = (text) => (ctx) => { vm.runInContext('Function.prototype', ctx).toString = function () { return text; }; };
  const gmStore = pvStore(secret, { 'loader.override': escape.raw });
  const env = makeEnv({ href: YT, pageFetch: okPage, gmStore, tt: { onPolicy: liar(ttWrapped(escape.code)) } });
  assert.equal(ctxGet(env, 'Function.prototype.toString.call(function a() {})'), ttWrapped(escape.code), '前提：頁面真的換掉了');
  assert.deepEqual(fallbacksOf(env), [{ reason: 'compile-error', thisPage: 'builtin' }]);
  assert.deepEqual(bootOf(env).map((b) => [b.mode, b.why]), [['builtin', 'shape-mismatch']]);
  assert.equal(badOf(gmStore).signature, escape.signature);
  // 反過來：一律回不相干字串的假 toString，合法的下載版照常執行
  const ov = overrideRecord(secret, '0.15.65');
  const ok = makeEnv({ href: YT, pageFetch: okPage, gmStore: pvStore(secret, { 'loader.override': ov.raw }), tt: { onPolicy: liar('nope') } });
  assert.deepEqual(bootOf(ok).map((b) => [b.mode, b.active, b.via]), [['override', '0.15.65', 'tt-eval']]);
});

test('載入器 Trusted Types（8）：設定頁有可用的下載版時照舊只跑內建版、不建政策；data-imt-shell 是 4', async () => {
  const secret = 'd8'.repeat(32);
  const ov = overrideRecord(secret, '0.15.65');
  const env = makeEnv({ href: SETTINGS_URL, pageFetch: failPage, readyState: 'complete', gmStore: pvStore(secret, { 'loader.override': ov.raw }), tt: true });
  await flush();
  assert.deepEqual(bootOf(env).map((b) => [b.mode, b.reason, b.via]), [['builtin', 'settings-page', 'builtin']]);
  assert.equal(env.dom.html.attrs['data-imt-shell'], '4');
  assert.equal(env.dom.html.attrs['data-imt-loader'], '0.15.65');
  assert.deepEqual(env.tt.policies, []);
  assert.deepEqual(loaderStatusOf(env), [{ mode: 'builtin', active: BUILTIN, builtin: BUILTIN, shell: 4, via: 'builtin', reason: 'settings-page', why: null }]);
});

test('載入器 Trusted Types（9）：loader-status——最上層 load 之後印一行（已載入完直接印），欄位齊全、不含通行碼／簽章／程式原文', () => {
  const secret = 'd9'.repeat(32);
  const ov = overrideRecord(secret, '0.15.65');
  const env = makeEnv({ href: YT, pageFetch: okPage, gmStore: pvStore(secret, { 'loader.override': ov.raw }), tt: true });
  assert.deepEqual(loaderStatusOf(env), [], 'load 之前不印');
  env.fireLoad();
  assert.deepEqual(loaderStatusOf(env), [{ mode: 'override', active: '0.15.65', builtin: BUILTIN, shell: 4, via: 'tt-eval', reason: 'valid', why: null }]);
  noLeak(env, secret, ov.signature, ov.code.slice(0, 200));
  // 直接開 /watch：via function
  const watch = makeEnv({ href: 'https://www.youtube.com/watch?v=abc', pageFetch: okPage, gmStore: pvStore(secret, { 'loader.override': ov.raw }), readyState: 'complete' });
  assert.deepEqual(loaderStatusOf(watch).map((s) => [s.mode, s.active, s.via]), [['override', '0.15.65', 'function']]);
  // 下載版啟動失敗（這一次不跑任何一份）
  const crash = overrideRecord(secret, '0.15.65', { edit: (c) => mustReplace(c, 'function startBrowser(loaderHost) {', "function startBrowser(loaderHost) {\n  if (loaderHost && loaderHost.isOverride) throw new Error('boom');") });
  const failed = makeEnv({ href: YT, pageFetch: okPage, gmStore: pvStore(secret, { 'loader.override': crash.raw }), tt: true, readyState: 'complete' });
  assert.deepEqual(loaderStatusOf(failed), [{ mode: 'none', active: null, builtin: BUILTIN, shell: 4, via: 'tt-eval', reason: 'boot-threw', why: null }]);
});

test('載入器（設定頁）：有合法覆蓋版也跑內建版、不動覆蓋版；<html> 標 data-imt-loader；選單原有 2 項＋外層 1 項；照樣背景更新', async () => {
  const secret = 'b1'.repeat(32);
  const ov = overrideRecord(secret, '0.15.65');
  const env = makeEnv({ href: SETTINGS_URL, pageFetch: failPage, readyState: 'complete', gmStore: pvStore(secret, { 'loader.override': ov.raw }) });
  await flush();
  assert.deepEqual(bootOf(env).map((b) => [b.mode, b.reason]), [['builtin', 'settings-page']]);
  assert.deepEqual(startsOf(env), [BUILTIN]);
  assert.equal(env.dom.html.attrs['data-imt-userscript'], BUILTIN);
  assert.equal(env.dom.html.attrs['data-imt-loader'], '0.15.65');
  assert.deepEqual(env.menu.map((m) => m.label), ['Open settings', 'Set access token', MENU_OFF]);
  assert.equal(env.gmStore['loader.override'], ov.raw);
  assert.deepEqual(fallbacksOf(env), []);
  env.clock.runTimers(0);
  assert.equal(env.updates.length, 1, '設定頁照樣背景更新');
  // 其他標記值：沒有／停用／壞掉
  const mark = (extra) => {
    const e = makeEnv({ href: SETTINGS_URL, pageFetch: failPage, gmStore: pvStore(secret, extra) });
    return e.dom.html.attrs['data-imt-loader'];
  };
  assert.equal(mark({}), 'none');
  assert.equal(mark({ 'loader.override': '' }), 'none');
  assert.equal(mark({ 'loader.override': ov.raw, 'loader.disabled': true }), 'off');
  assert.equal(mark({ 'loader.override': '{oops' }), 'invalid');
  assert.equal(mark({ 'loader.override': JSON.stringify({ version: '<b>' }) }), 'invalid');
  // 停用時設定頁也不清覆蓋版（設定頁一律不動）、也不背景更新
  const off = makeEnv({ href: SETTINGS_URL, pageFetch: failPage, readyState: 'complete', gmStore: pvStore(secret, { 'loader.override': ov.raw, 'loader.disabled': true }) });
  off.clock.runTimers(0);
  assert.equal(off.updates.length, 0);
  assert.equal(off.gmStore['loader.override'], ov.raw);
  assert.equal(off.menu[off.menu.length - 1].label, MENU_ON);
});

test('載入器：沒有通行碼 → 內建版、覆蓋版保留、不發更新請求（載入完成、開播放器都不發）；選單文字照介面語言', async () => {
  const old = 'b2'.repeat(32);
  const ov = overrideRecord(old, '0.15.65');
  const env = makeEnv({ href: PV, pageFetch: okPage, readyState: 'complete', gmStore: { serverOrigin: ORIGIN, 'loader.override': ov.raw } });
  assert.deepEqual(bootOf(env).map((b) => [b.mode, b.reason]), [['builtin', 'not-paired']]);
  assert.equal(env.gmStore['loader.override'], ov.raw);
  env.clock.runTimers(0);
  env.fireLoad();
  await openPlayer(env);
  assert.deepEqual(env.by('player-open').map((d) => d.data.open), [true]);
  assert.equal(env.updates.length, 0);
  assert.equal(env.menu[env.menu.length - 1].label, '停用伺服器更新並清除已下載的程式');
});

test('載入器：每一種 GM 儲存讀／寫丟例外 → 內建版或覆蓋版恰好啟動一次', () => {
  const secret = 'b3'.repeat(32);
  const good = overrideRecord(secret, '0.15.65');
  const broken = overrideRecord(secret, '0.15.65', { edit: (c) => mustReplace(c, "'use strict';", "'use strict';\nconst = ;") });
  const keys = ['loader.override', 'loader.disabled', 'loader.bad', 'loader.fail', 'token', 'serverOrigin', 'uiLang'];
  const specs = [...keys.map((k) => ({ get: [k] })), { get: true }, { set: true }, ...keys.map((k) => ({ set: [k] })), { get: true, set: true }];
  for (const gmThrow of specs) {
    for (const rec of [good.raw, broken.raw, '{oops', '']) {
      const env = makeEnv({ href: PV, pageFetch: okPage, gmStore: pvStore(secret, { 'loader.override': rec }), gmThrow, readyState: 'complete' });
      const label = `${JSON.stringify(gmThrow)} ${rec.slice(0, 10)}`;
      assert.equal(env.by('script-start').length, 1, label);
      assert.equal(env.by('loader-boot').length, 1, label);
      assert.ok(env.menu.length >= 1, label);
      env.clock.runTimers(0);
    }
  }
});

test('載入器：通行碼換過 → 舊覆蓋版被清掉；背景更新用新通行碼下載到新版（這一次不切換），下一次啟動生效', () => {
  const old = 'b4'.repeat(32);
  const fresh = 'b5'.repeat(32);
  const ov = overrideRecord(old, '0.15.65');
  const gmStore = pvStore(fresh, { 'loader.override': ov.raw });
  const env = makeEnv({ href: PV, pageFetch: okPage, gmStore });
  assert.deepEqual(bootOf(env).map((b) => [b.mode, b.reason]), [['builtin', 'bad-signature']]);
  assert.equal(gmStore['loader.override'], '');
  env.fireLoad();
  assert.equal(env.updates.length, 1);
  assert.equal(env.updates[0].opts.headers['X-Token'], fresh);
  const body = latestBody(fresh, '0.15.66');
  reply(env.updates[0], 200, body);
  assert.deepEqual(updatesOf(env), [{ ok: true, version: '0.15.66' }]);
  const saved = jsonOf(gmStore['loader.override']);
  assert.deepEqual([saved.schema, saved.version, saved.signature, saved.origin, typeof saved.savedAt], [1, '0.15.66', body.signature, ORIGIN, 'number']);
  assert.equal(saved.code, body.code);
  assert.deepEqual(startsOf(env), [BUILTIN], '這一次載入不切換');
  const next = makeEnv({ href: PV, pageFetch: okPage, gmStore });
  assert.deepEqual(bootOf(next).map((b) => [b.mode, b.active]), [['override', '0.15.66']]);
  assert.deepEqual(startsOf(next), ['0.15.66']);
  noLeak(env, old, fresh, ov.signature, body.signature);
});

test('載入器（背景更新）：readyState 已 complete 不等 load；loading 時等 load；請求帶通行碼、anonymous、10 秒逾時；寫入後清掉 loader.fail', () => {
  const secret = 'b6'.repeat(32);
  const env = makeEnv({ href: PV, pageFetch: okPage, readyState: 'complete', gmStore: pvStore(secret, { 'loader.fail': JSON.stringify({ signature: 'x', count: 1 }) }) });
  assert.equal(env.updates.length, 0, '啟動當下不發（排計時器）');
  assert.ok(env.clock.delays().includes(0));
  env.clock.runTimers(0);
  assert.equal(env.updates.length, 1);
  const u = env.updates[0].opts;
  assert.deepEqual([u.method, u.url, u.headers['X-Token'], u.anonymous, u.timeout], ['GET', `${ORIGIN}/userscript/latest`, secret, true, 10000]);
  reply(env.updates[0], 200, latestBody(secret, '0.15.65'));
  assert.equal(jsonOf(env.gmStore['loader.override']).version, '0.15.65');
  assert.equal(env.gmStore['loader.fail'], '', '新的一版重新計數');
  assert.deepEqual(startsOf(env), [BUILTIN]);

  const waiting = makeEnv({ href: PV, pageFetch: okPage, gmStore: pvStore(secret) });
  waiting.clock.runTimers(0);
  assert.equal(waiting.updates.length, 0, 'loading：還沒 load 不發');
  waiting.fireLoad();
  assert.equal(waiting.updates.length, 1);
});

test('載入器（背景更新）：拒絕錯簽章、版本沒比較新、太大、形狀不對、被隔離的簽章；其他 403／401／404／500／連不上不動已存的覆蓋版', () => {
  const secret = 'b7'.repeat(32);
  const cases = [
    ['bad-signature', () => ({ ...latestBody(secret, '0.15.66'), signature: sign('ff'.repeat(32), 'x') })],
    ['not-newer', () => latestBody(secret, BUILTIN)],
    ['not-newer-than-stored', () => latestBody(secret, '0.15.65')],
    ['too-large', () => latestBody(secret, '0.15.66', (c) => `${c}\n//${'x'.repeat(2 * 1024 * 1024)}`)],
    ['bad-shape', () => ({ version: '0.15.66' })],
  ];
  const existing = overrideRecord(secret, '0.15.65');
  for (const [reason, mk] of cases) {
    const env = makeEnv({ href: PV, pageFetch: okPage, gmStore: pvStore(secret, { 'loader.override': existing.raw }) });
    env.fireLoad();
    reply(env.updates[0], 200, mk());
    assert.deepEqual(updatesOf(env), [{ ok: false, reason }], reason);
    assert.equal(env.gmStore['loader.override'], existing.raw, reason);
  }
  // 被隔離的簽章不再下載
  const q = latestBody(secret, '0.15.66');
  const envQ = makeEnv({ href: PV, pageFetch: okPage, gmStore: pvStore(secret, { 'loader.bad': JSON.stringify({ signature: q.signature, version: '0.15.66', reason: 'boot-threw', at: 1 }) }) });
  envQ.fireLoad();
  reply(envQ.updates[0], 200, q);
  assert.deepEqual(updatesOf(envQ), [{ ok: false, reason: 'quarantined' }]);
  assert.equal(envQ.gmStore['loader.override'], undefined);
  // 錯誤碼不是 USERSCRIPT_UPDATE_DISABLED 的 403（例如 Host 檢查不過）／回應不是 JSON 的 403／401／舊伺服器／錯誤：不動已存的覆蓋版
  const nonJson = (rec, status) => rec.opts.onload({ status, responseText: '<html>forbidden</html>', responseHeaders: '' });
  const cases2 = [
    [403, 'http-status', (rec) => reply(rec, 403, { error: { code: 'FORBIDDEN', message: 'x' } })],
    [403, 'http-status', (rec) => reply(rec, 403, { error: { code: 'X', message: 'x' } })],
    [403, 'http-status', (rec) => nonJson(rec, 403)],
    [403, 'http-status', (rec) => rec.opts.onload({ status: 403, responseHeaders: '' })],
    [401, 'http-status', (rec) => reply(rec, 401, { error: { code: 'UNAUTHORIZED', message: 'x' } })],
    [404, 'server-missing', (rec) => reply(rec, 404, { error: { code: 'NOT_FOUND', message: 'x' } })],
    [500, 'http-status', (rec) => reply(rec, 500, { error: { code: 'X', message: 'x' } })],
  ];
  for (const [status, reason, send] of cases2) {
    const gmStore = pvStore(secret, { 'loader.override': existing.raw, 'loader.fail': JSON.stringify({ signature: existing.signature, count: 1 }) });
    const env = makeEnv({ href: PV, pageFetch: okPage, gmStore });
    env.fireLoad();
    send(env.updates[0]);
    assert.deepEqual(updatesOf(env), [{ ok: false, status, reason }], `${status} ${reason}`);
    assert.equal(gmStore['loader.override'], existing.raw, `${status}`);
    assert.deepEqual(jsonOf(gmStore['loader.fail']), { signature: existing.signature, count: 1 }, `${status}`);
    assert.deepEqual(startsOf(env), ['0.15.65'], '已存的覆蓋版照用');
    const next = makeEnv({ href: PV, pageFetch: okPage, gmStore });
    assert.deepEqual(bootOf(next).map((b) => [b.mode, b.active]), [['override', '0.15.65']], `${status}：下一次仍跑覆蓋版`);
  }
  // 連不上／逾時
  for (const [fire, reason] of [['onerror', 'network'], ['ontimeout', 'timeout']]) {
    const gmStore = pvStore(secret, { 'loader.override': existing.raw });
    const net = makeEnv({ href: PV, pageFetch: okPage, gmStore });
    net.fireLoad();
    net.updates[0].opts[fire]({});
    assert.deepEqual(updatesOf(net), [{ ok: false, reason }]);
    assert.equal(gmStore['loader.override'], existing.raw, reason);
  }
});

test('m8-youtube 修訂1 舊載入器（上限 512 KB，使用者還沒重裝）遇到超過 512 KB 的伺服器版：拒收（too-large）、不報錯；有已存的覆蓋版就照跑它，沒有就跑安裝版，下一次啟動也一樣', () => {
  const OLD = '0.11.3';
  const LIMIT = 'const LOADER_MAX_CODE_BYTES = 2 * 1024 * 1024;';
  let old = mustReplace(SOURCE, `// @version      ${BUILTIN}`, `// @version      ${OLD}`);
  old = mustReplace(old, `const VERSION = '${BUILTIN}';`, `const VERSION = '${OLD}';`);
  old = mustReplace(old, LIMIT, 'const LOADER_MAX_CODE_BYTES = 512 * 1024;');
  const secret = 'c9'.repeat(32);
  // 已存的覆蓋版＝舊上限內的一版：只要是合法覆蓋版（標頭版本相符、記 script-start、同步回報 bootOk）就夠，
  // 不必是整份腳本（整份硬縮進 512 KB 會隨腳本長大而失敗）
  const small = [
    '// ==UserScript==',
    '// @name         Yakuru',
    '// @version      0.11.4',
    '// ==/UserScript==',
    "'use strict';",
    "console.info('[yakuru:diag]', 0, 'script-start', JSON.stringify({ page: 'primevideo', version: '0.11.4' }));",
    "if (typeof __IMT_LOADER__ !== 'undefined' && __IMT_LOADER__) __IMT_LOADER__.bootOk('0.11.4');",
  ].join('\n');
  assert.ok(Buffer.byteLength(small, 'utf8') <= 512 * 1024, String(Buffer.byteLength(small, 'utf8')));
  const stored = JSON.stringify({ schema: 1, version: '0.11.4', code: small, signature: sign(secret, small), origin: ORIGIN, savedAt: 1 });
  // 伺服器上的新版：補到確定超過 512 KB（仍在新上限 2 MB 內）
  const big = latestBody(secret, '0.15.65', (c) => `${c}\n//${'x'.repeat(Math.max(0, 512 * 1024 + 4096 - Buffer.byteLength(c, 'utf8')))}`);
  assert.ok(Buffer.byteLength(big.code, 'utf8') > 512 * 1024 && Buffer.byteLength(big.code, 'utf8') < 2 * 1024 * 1024);
  for (const [label, extra, runs] of [['有已存的覆蓋版', { 'loader.override': stored }, '0.11.4'], ['沒有覆蓋版', {}, OLD]]) {
    const gmStore = pvStore(secret, extra);
    const env = makeEnv({ href: PV, pageFetch: okPage, gmStore, source: old });
    assert.deepEqual(startsOf(env), [runs], label);
    env.fireLoad();
    reply(env.updates[0], 200, big);
    assert.deepEqual(updatesOf(env), [{ ok: false, reason: 'too-large' }], label);
    assert.equal(gmStore['loader.override'], extra['loader.override'], `${label}：已存的不動`);
    assert.deepEqual(fallbacksOf(env), [], label);
    assert.deepEqual(env.by('startup-error'), [], label);
    const next = makeEnv({ href: PV, pageFetch: okPage, gmStore, source: old });
    assert.deepEqual(startsOf(next), [runs], `${label}：下一次啟動`);
    noLeak(env, secret, big.signature);
  }
});

test('載入器（背景更新）：伺服器把更新關掉（403＋USERSCRIPT_UPDATE_DISABLED）→ 清掉覆蓋版與 loader.fail、不隔離；這一次照跑、下一次內建版；重新打開後同一版可再下載並生效', () => {
  const secret = 'c4'.repeat(32);
  const disabledReply = (rec) => reply(rec, 403, { error: { code: 'USERSCRIPT_UPDATE_DISABLED', message: 'x' } });
  const ov = overrideRecord(secret, '0.15.65');
  const gmStore = pvStore(secret, { 'loader.override': ov.raw, 'loader.fail': JSON.stringify({ signature: ov.signature, count: 1 }) });
  const env = makeEnv({ href: PV, pageFetch: okPage, gmStore });
  assert.deepEqual(startsOf(env), ['0.15.65']);
  env.fireLoad();
  disabledReply(env.updates[0]);
  assert.deepEqual(updatesOf(env), [{ ok: false, reason: 'server-disabled', cleared: true }]);
  assert.equal(gmStore['loader.override'], '');
  assert.equal(gmStore['loader.fail'], '');
  assert.equal(gmStore['loader.bad'], undefined, '不是隔離：不寫 loader.bad');
  assert.deepEqual(startsOf(env), ['0.15.65'], '這一次載入不切換');
  assert.deepEqual(fallbacksOf(env), []);
  noLeak(env, secret, ov.signature);

  // 下一次載入：內建版
  const next = makeEnv({ href: PV, pageFetch: okPage, gmStore });
  assert.deepEqual(bootOf(next).map((b) => [b.mode, b.reason]), [['builtin', 'none']]);
  assert.deepEqual(startsOf(next), [BUILTIN]);
  // 伺服器重新打開：同一版可再下載，下一次載入生效
  delete gmStore['loader.lastCheckAt'];   // 模擬過了 10 分鐘（各分頁共用的檢查間隔）
  next.fireLoad();
  reply(next.updates[0], 200, { version: ov.version, code: ov.code, signature: ov.signature });
  assert.deepEqual(updatesOf(next), [{ ok: true, version: '0.15.65' }]);
  const third = makeEnv({ href: PV, pageFetch: okPage, gmStore });
  assert.deepEqual(bootOf(third).map((b) => [b.mode, b.active]), [['override', '0.15.65']]);
  assert.deepEqual(startsOf(third), ['0.15.65']);

  // 本來就沒有覆蓋版：不寫入、cleared=false（伺服器關著時，沒用覆蓋版的人每次檢查都會收到這個 403）
  const empty = pvStore(secret);
  const e2 = makeEnv({ href: PV, pageFetch: okPage, gmStore: empty });
  e2.fireLoad();
  disabledReply(e2.updates[0]);
  assert.deepEqual(updatesOf(e2), [{ ok: false, reason: 'server-disabled', cleared: false }]);
  assert.deepEqual([empty['loader.override'], empty['loader.fail'], empty['loader.bad']], [undefined, undefined, undefined]);

  // 回應回來時已重新配對到別的伺服器／已從選單停用 → 不清（照既有的重讀核對規則）
  for (const change of [(st) => { st.serverOrigin = 'http://127.0.0.1:9999'; }, (st) => { st['loader.disabled'] = true; }]) {
    const st = pvStore(secret, { 'loader.override': ov.raw });
    const e3 = makeEnv({ href: PV, pageFetch: okPage, gmStore: st });
    e3.fireLoad();
    change(st);
    disabledReply(e3.updates[0]);
    assert.deepEqual(updatesOf(e3), [{ ok: false, reason: 'server-disabled', cleared: false }]);
    assert.equal(st['loader.override'], ov.raw);
  }
});

test('載入器（背景更新）：403＋USERSCRIPT_UPDATE_DISABLED 晚到、這段時間別的分頁已存了另一份覆蓋版 → 不清它、不清 loader.fail（cleared=false）', () => {
  const secret = 'c5'.repeat(32);
  const disabledReply = (rec) => reply(rec, 403, { error: { code: 'USERSCRIPT_UPDATE_DISABLED', message: 'x' } });
  const x = overrideRecord(secret, '0.15.65');
  const y = overrideRecord(secret, '0.15.66');
  const yFail = JSON.stringify({ signature: y.signature, count: 1 });
  // 送出時是 X／送出時沒有覆蓋版 → 回應回來前別的分頁換成 Y（伺服器中途被打開）
  for (const [label, extra] of [['送出時是 X', { 'loader.override': x.raw }], ['送出時沒有覆蓋版', {}]]) {
    const st = pvStore(secret, extra);
    const env = makeEnv({ href: PV, pageFetch: okPage, gmStore: st });
    env.fireLoad();
    assert.equal(env.updates.length, 1, label);
    st['loader.override'] = y.raw;
    st['loader.fail'] = yFail;
    disabledReply(env.updates[0]);
    assert.deepEqual(updatesOf(env), [{ ok: false, reason: 'server-disabled', cleared: false }], label);
    assert.equal(st['loader.override'], y.raw, `${label}：Y 還在`);
    assert.equal(st['loader.fail'], yFail, `${label}：loader.fail 沒被清`);
    assert.equal(st['loader.bad'], undefined, label);
    noLeak(env, secret, x.signature, y.signature);
  }
  // 送出時是 X、回應回來時仍是 X → 照舊清除
  const st = pvStore(secret, { 'loader.override': x.raw, 'loader.fail': JSON.stringify({ signature: x.signature, count: 1 }) });
  const env = makeEnv({ href: PV, pageFetch: okPage, gmStore: st });
  env.fireLoad();
  disabledReply(env.updates[0]);
  assert.deepEqual(updatesOf(env), [{ ok: false, reason: 'server-disabled', cleared: true }]);
  assert.deepEqual([st['loader.override'], st['loader.fail']], ['', '']);
});

test('載入器（背景更新）：回應回來時別的分頁已存了更新的版本 → 不覆寫；送出後重新配對或換了通行碼 → 丟棄', () => {
  const secret = 'b8'.repeat(32);
  const env = makeEnv({ href: PV, pageFetch: okPage, gmStore: pvStore(secret) });
  env.fireLoad();
  const newer = overrideRecord(secret, '0.15.66');
  env.gmStore['loader.override'] = newer.raw;          // 別的分頁先存了 0.6.5
  reply(env.updates[0], 200, latestBody(secret, '0.15.66'));
  assert.deepEqual(updatesOf(env), [{ ok: false, reason: 'not-newer-than-stored' }]);
  assert.equal(env.gmStore['loader.override'], newer.raw);

  const env2 = makeEnv({ href: PV, pageFetch: okPage, gmStore: pvStore(secret) });
  env2.fireLoad();
  env2.gmStore.serverOrigin = 'http://127.0.0.1:9999';  // 中途重新配對到別的伺服器
  reply(env2.updates[0], 200, latestBody(secret, '0.15.66'));
  assert.deepEqual(updatesOf(env2), [{ ok: false, reason: 'origin-changed' }]);
  assert.equal(env2.gmStore['loader.override'], undefined);

  const env3 = makeEnv({ href: PV, pageFetch: okPage, gmStore: pvStore(secret) });
  env3.fireLoad();
  env3.gmStore.token = 'b9'.repeat(32);                 // 中途換了通行碼：舊通行碼簽的不收
  reply(env3.updates[0], 200, latestBody(secret, '0.15.66'));
  assert.deepEqual(updatesOf(env3), [{ ok: false, reason: 'bad-signature' }]);
  assert.equal(env3.gmStore['loader.override'], undefined);

  const env4 = makeEnv({ href: PV, pageFetch: okPage, gmStore: pvStore(secret) });
  env4.fireLoad();
  env4.gmStore['loader.disabled'] = true;               // 中途從選單停用
  reply(env4.updates[0], 200, latestBody(secret, '0.15.66'));
  assert.deepEqual(updatesOf(env4), [{ ok: false, reason: 'disabled' }]);
  assert.equal(env4.gmStore['loader.override'], undefined);
});

test('載入器（背景更新）：開播放器時再查；同時只有一筆、10 分鐘內不重複查，過了再查', async () => {
  const secret = 'c0'.repeat(32);
  let now = 5_000_000;
  const env = makeEnv({ href: PV, pageFetch: okPage, gmStore: pvStore(secret), now: () => now });
  reply(env.requests[0], 200, SETTINGS(secret));
  const { player } = await openPlayer(env);
  assert.equal(env.updates.length, 1, '開播放器時查一次');
  const reopen = async () => {
    player.classList.remove('dv-player-fullscreen');
    await settle(env);
    player.classList.add('dv-player-fullscreen');
    await settle(env);
  };
  await reopen();
  env.fireLoad();
  assert.equal(env.updates.length, 1, '還在等回應 → 不發第二筆');
  reply(env.updates[0], 404, { error: { code: 'NOT_FOUND', message: 'x' } });
  now += 9 * 60 * 1000;
  await reopen();
  assert.equal(env.updates.length, 1, '10 分鐘內不重複查');
  now += 2 * 60 * 1000;
  await reopen();
  assert.equal(env.updates.length, 2, '過了 10 分鐘再查');
  assert.deepEqual(env.by('error'), []);
});

test('載入器：覆蓋版執行中 teardown(error)——第一次只加計數、第二次才隔離並清空；儲存裡已換成別的簽章時不動它', () => {
  const secret = 'c1'.repeat(32);
  const crash = (c) => mustReplace(c, "const notify = guard((key) => { showToast(key); }, 'menu-notify');",
    "const notify = guard(() => { throw new Error('crash'); }, 'menu-notify');");
  const ov = overrideRecord(secret, '0.15.65', { edit: crash });
  const gmStore = pvStore(secret, { 'loader.override': ov.raw });
  const crashOnce = () => {
    const env = makeEnv({ href: PV, pageFetch: okPage, gmStore });
    assert.equal(bootOf(env)[0].mode, 'override');
    env.win.promptAnswer = 'short';
    env.menu[2].fn();          // 設定通行碼 → 不合法 → pv.notify 丟例外 → teardown('error')
    assert.deepEqual(env.by('teardown').map((d) => d.data.reason), ['error']);
    return env;
  };
  crashOnce();
  assert.deepEqual(jsonOf(gmStore['loader.fail']), { signature: ov.signature, count: 1 });
  assert.equal(gmStore['loader.override'], ov.raw, '第一次只計數');
  assert.equal(gmStore['loader.bad'], undefined);
  const second = crashOnce();
  assert.equal(jsonOf(gmStore['loader.fail']).count, 2);
  assert.equal(gmStore['loader.override'], '');
  assert.deepEqual([badOf(gmStore).signature, badOf(gmStore).reason], [ov.signature, 'runtime-crash']);
  assert.deepEqual(fallbacksOf(second), [{ reason: 'runtime-crash', thisPage: 'stopped', count: 2 }]);
  const third = makeEnv({ href: PV, pageFetch: okPage, gmStore });
  assert.deepEqual(bootOf(third).map((b) => [b.mode, b.reason]), [['builtin', 'none']]);

  // 別的分頁已把儲存換成新的一版：這個實例崩潰不動它
  const store2 = pvStore(secret, { 'loader.override': ov.raw });
  const env = makeEnv({ href: PV, pageFetch: okPage, gmStore: store2 });
  const other = overrideRecord(secret, '0.15.66');
  store2['loader.override'] = other.raw;
  env.win.promptAnswer = 'short';
  env.menu[2].fn();
  assert.equal(env.by('teardown').length, 1);
  assert.equal(store2['loader.override'], other.raw);
  assert.equal(store2['loader.fail'], undefined);
  assert.equal(store2['loader.bad'], undefined);
});

test('載入器（外層選單）：停用並清除 → 下一次跑內建版、不發更新請求；再點「重新啟用」恢復', () => {
  const secret = 'c2'.repeat(32);
  const ov = overrideRecord(secret, '0.15.65');
  const gmStore = pvStore(secret, {
    'loader.override': ov.raw,
    'loader.fail': JSON.stringify({ signature: ov.signature, count: 1 }),
    'loader.bad': JSON.stringify({ signature: 'e'.repeat(64), version: '0.6.0', reason: 'x', at: 1 }),
  });
  const env = makeEnv({ href: PV, pageFetch: okPage, gmStore });
  const item = env.menu[env.menu.length - 1];
  assert.equal(item.label, MENU_OFF);
  item.fn();
  assert.deepEqual([gmStore['loader.disabled'], gmStore['loader.override'], gmStore['loader.fail'], gmStore['loader.bad']], [true, '', '', '']);
  assert.deepEqual(env.by('loader-menu').map((d) => d.data), [{ disabled: true }]);
  env.fireLoad();
  assert.equal(env.updates.length, 0, '停用後這一頁也不再查');

  const off = makeEnv({ href: PV, pageFetch: okPage, gmStore, readyState: 'complete' });
  assert.deepEqual(bootOf(off).map((b) => [b.mode, b.reason]), [['builtin', 'disabled']]);
  off.clock.runTimers(0);
  off.fireLoad();
  assert.equal(off.updates.length, 0);
  const on = off.menu[off.menu.length - 1];
  assert.equal(on.label, MENU_ON);
  on.fn();
  assert.equal(gmStore['loader.disabled'], false);

  const back = makeEnv({ href: PV, pageFetch: okPage, gmStore, readyState: 'complete' });
  back.clock.runTimers(0);
  assert.equal(back.updates.length, 1);
});

test('載入器：頁面本來就沒有 fetch（環境問題，內建版也一樣）→ 覆蓋版仍算啟動成功，不隔離', () => {
  const secret = 'c3'.repeat(32);
  const ov = overrideRecord(secret, '0.15.65');
  const env = makeEnv({ href: PV, pageFetch: undefined, gmStore: pvStore(secret, { 'loader.override': ov.raw }) });
  assert.equal(env.by('script-start')[0].data.hookError, 'fetch-missing');
  assert.deepEqual(bootOf(env).map((b) => [b.mode, b.active]), [['override', '0.15.65']]);
  assert.deepEqual(fallbacksOf(env), []);
  assert.equal(env.gmStore['loader.override'], ov.raw);
  assert.equal(env.gmStore['loader.bad'], undefined);
});

// ===========================================================================
// 號碼牌（交件／取件）：假伺服器支援兩個新端點（tickets: 'on'）。計畫 imt-lite-ticket「測試方式」第 8、9 點
// ===========================================================================

const schedState = (env) => { const s = env.by('sched-status').pop(); return s ? s.data.state : null; };
// 首幾句搶先翻譯的小段交件（urgent、6 句）；其餘是完整段（切段不變）
const isFirstLines = (r) => r.body.urgent === true && r.body.cues.length === 6;
const fullSubmits = (ts) => ts.submits().filter((r) => !isFirstLines(r));
const smallSubmits = (ts) => ts.submits().filter(isFirstLines);

// 號碼牌模式：設定 → 播放器開、在播 → 攔到 MANY（3 段）
async function openTicketEnv(secret, extra = {}) {
  const env = makeEnv({ href: PV, gmStore: store(secret), pageFetch: async () => new Response(MANY, { status: 200 }), tickets: 'on', ...extra });
  const parts = await openPlaying(env, secret);
  await (await env.win.fetch('https://h.example/x.ttml2')).text();
  await settle(env, 8);   // 開播多一筆小段交件與一筆不等待的取件：等到取件掛著（之後不再有動靜）
  return { env, ...parts };
}

// 讓假伺服器把手上的工作都翻完，直到排程器 done（或輪數用完）
async function finishTickets(env, rounds = 12) {
  for (let k = 0; k < rounds && schedState(env) !== 'done'; k++) {
    env.tickets.finishAll();
    await settle(env);
  }
}

test('號碼牌：整集用交件／取件翻完——同時持有 2 段完整段的號碼牌（另加開播的首幾句小段）、不走同步端點、診斷不含號碼牌；第二次看全部 200 done、不發取件', async () => {
  const secret = '6f'.repeat(32);
  const { env, video } = await openTicketEnv(secret);
  const ts = env.tickets;
  // 開播第一段拿到號碼牌（沒命中快取）→ 緊接一筆 6 句的 urgent 小段，之後才是第二段
  assert.deepEqual(ts.submits().map((r) => [r.body.cues[0].id, r.body.cues.length, r.body.urgent === true]), [['c1', 30, false], ['c1', 6, true], ['c31', 30, false]]);
  assert.deepEqual(fullSubmits(ts).map((r) => r.body.cues[0].id), ['c1', 'c31'], '完整段照舊：在飛上限 2 段');
  const s0 = ts.submits()[0];
  assert.equal(s0.opts.method, 'POST');
  assert.equal(s0.opts.timeout, 10 * 1000);
  assert.equal(s0.opts.headers['X-Token'], secret);
  assert.equal(s0.opts.anonymous, true);
  assert.equal('urgent' in s0.body, false, '開播的第一段不是 urgent');
  // 手上有號碼牌時連續 2 筆交件（第一段＋小段）先插一筆不等待的取件，第二段交件後才是等待的取件
  assert.deepEqual(ts.polls().map((r) => [r.body.waitMs, r.body.tickets.length]), [[0, 2], [1000, 3]]);
  const lastPoll = ts.polls().slice(-1)[0];
  assert.equal(lastPoll.opts.timeout, 1000 + 8000);
  assert.equal(ts.maxTickets, 3, '同時持有 3 張號碼牌：2 段完整段（伺服器兩個名額）＋小段（urgent 的臨時名額）');
  await finishTickets(env);
  assert.deepEqual(env.by('first-lines-send').map((d) => [d.data.chunk, d.data.cues]), [[0, 6]]);
  assert.equal(schedState(env), 'done');
  assert.equal(trOf(env).length, 0, '不走同步端點');
  assert.deepEqual(env.by('chunk-done').map((d) => [d.data.chunk, d.data.ok, d.data.xCache]), [[0, true, 'MISS'], [1, true, 'MISS'], [2, true, 'MISS']]);
  assert.ok(env.by('chunk-reply').every((d) => d.data.via === 'ticket' && d.data.status === 200));
  const td = env.by('ticket');
  assert.ok(td.length >= 5);
  assert.ok(td.every((d) => Object.keys(d.data).sort().join() === 'held,ms,op,status'), '診斷只有數量與時間');
  const all = JSON.stringify(env.logs);
  for (const t of ts.jobs.keys()) assert.ok(!all.includes(t), '診斷不含號碼牌');
  assert.ok(!all.includes(secret));

  // 第二次看（換集後同一份字幕）：全部快取命中，一筆交件就拿到，不發取件
  const nPolls = ts.polls().length;
  const nSubmits = ts.submits().length;
  video.dispatch('emptied');
  await settle(env);
  await (await env.win.fetch('https://h.example/x.ttml2')).text();
  for (let k = 0; k < 6 && env.by('chunk-done').length < 6; k++) await settle(env);
  assert.equal(env.by('session-new').length, 2);
  assert.equal(schedState(env), 'done');
  assert.equal(ts.submits().length, nSubmits + 3);
  assert.equal(ts.polls().length, nPolls, '不發取件');
  assert.deepEqual(env.by('chunk-done').slice(-3).map((d) => d.data.xCache), ['HIT', 'HIT', 'HIT']);
  assert.equal(env.by('first-lines-send').length, 1, '命中快取 → 不送小段');
  assert.deepEqual(ts.invalid, []);
  assert.deepEqual(env.by('error'), []);
});

test('號碼牌：跳到已交件的段 → 取件帶 urgent、比它早交件的被放棄（drop）；跳到還沒送的段 → 它的交件帶 urgent、被放棄的號碼牌隨交件 drop', async () => {
  const secret = '7a'.repeat(32);
  const { env, video } = await openTicketEnv(secret);
  const ts = env.tickets;
  const [t1, tS, t2] = ts.pendingTickets();     // c1 → t1、開播的小段 → tS、c31 → t2
  assert.equal(isFirstLines(ts.submits()[1]), true);
  // 跳到段 1（已交件）
  video.currentTime = 30.5;
  video.dispatch('seeking');
  video.dispatch('seeked');
  await settle(env);
  assert.equal(ts.submits().length, 3, '在飛的取件不 abort，等它回來');
  assert.deepEqual(env.by('first-lines-abort').map((d) => [d.data.chunk, d.data.why]), [[0, 'seek']], '跳轉 → 在途小段作廢');
  ts.releasePolls();                            // 掛著的取件等滿 waitMs
  await settle(env);
  const s2 = ts.submits()[3];
  assert.equal(s2.body.cues[0].id, 'c61', '空出的名額補段 2');
  assert.equal('urgent' in s2.body, false);
  assert.deepEqual(s2.body.drop, [tS, t1], '作廢的小段與比目標段早交件的段 0 被放棄，號碼牌隨下一筆交件帶出');
  const p = ts.polls().pop();
  assert.deepEqual(p.body.urgent, [t2], '目標段已交件 → 取件帶 urgent');
  assert.deepEqual(ts.promoted, [t2]);
  const t3 = ts.pendingTickets().find((t) => t !== t2);
  // 跳到段 0（被放棄後還沒重送）
  video.currentTime = 0.5;
  video.dispatch('seeking');
  video.dispatch('seeked');
  await settle(env);
  ts.releasePolls();
  await settle(env);
  const s3 = ts.submits()[4];
  assert.equal(s3.body.cues[0].id, 'c1');
  assert.equal(s3.body.cues.length, 30);
  assert.equal(s3.body.urgent, true, '跳轉的目標段交件帶 urgent');
  assert.deepEqual(s3.body.drop, [t2, t3], '其他在飛的段被放棄');
  const s4 = ts.submits()[5];
  assert.equal(s4.body.cues[0].id, 'c31');
  assert.equal('urgent' in s4.body, false, '被放棄後重送的段不是 urgent');
  assert.deepEqual([...new Set(ts.dropped)].sort(), [t1, tS, t2, t3].sort());
  assert.equal(smallSubmits(ts).length, 1, '一個工作階段只送一次小段（跳轉後不再送）');
  await finishTickets(env);
  assert.equal(schedState(env), 'done');
  assert.equal(trOf(env).length, 0);
  assert.deepEqual(ts.invalid, []);
  assert.deepEqual(env.by('error'), []);
});

test('號碼牌：假伺服器不支援（404，開關關著）→ 只試一次交件，同一批段改用同步送法，整集照 0.3.x 的送法翻完', async () => {
  const secret = '8b'.repeat(32);
  const env = makeEnv({ href: PV, gmStore: store(secret), pageFetch: async () => new Response(MANY, { status: 200 }) });
  await openPlaying(env, secret);
  await (await env.win.fetch('https://h.example/x.ttml2')).text();
  await settle(env);
  const ts = env.tickets;
  assert.deepEqual(ts.reqs.map((r) => [r.path, r.body.cues[0].id]), [['/translate/subtitles/submit', 'c1']], '第二段排在第一筆交件後面，沒有送出');
  assert.deepEqual(env.by('ticket').map((d) => [d.data.op, d.data.status]), [['submit', 404]]);
  assert.deepEqual(trOf(env).map((r) => r.body.cues[0].id), ['c1', 'c31'], '照原本順序改用同步送法');
  for (let k = 0; k < 4 && schedState(env) !== 'done'; k++) {
    for (const r of trOf(env)) if (!r.answered) { r.answered = true; okReply(r); }
    await settle(env);
  }
  assert.equal(schedState(env), 'done');
  assert.equal(trOf(env).length, 3);
  assert.equal(ts.reqs.length, 1, '之後不再試號碼牌');
  assert.ok(env.by('chunk-reply').every((d) => d.data.via === 'sync'));
  assert.deepEqual(env.by('error'), []);
});

test('號碼牌：已用號碼牌翻了幾段後伺服器改回 404（開關中途關掉）→ 手上的段自動改用同步送法，整集仍然翻完', async () => {
  const secret = '9c'.repeat(32);
  const { env } = await openTicketEnv(secret);
  const ts = env.tickets;
  const [t1] = ts.pendingTickets();
  ts.finish(t1);
  await settle(env);
  assert.deepEqual(env.by('chunk-done').map((d) => [d.data.chunk, d.data.ok]), [[0, true]]);
  ts.mode = 'off';
  ts.releasePolls();                            // 已經在等的取件照常回；下一筆交件收到 404
  await settle(env);
  assert.equal(ts.reqs[ts.reqs.length - 1].path, '/translate/subtitles/submit');
  assert.deepEqual(trOf(env).map((r) => r.body.cues[0].id), ['c31', 'c61'], '手上的號碼牌與待發的交件都改用同步送法');
  for (const r of trOf(env)) okReply(r);
  await settle(env);
  assert.equal(schedState(env), 'done');
  assert.deepEqual(env.by('chunk-done').map((d) => d.data.ok), [true, true, true]);
  const n = ts.reqs.length;
  await settle(env);
  assert.equal(ts.reqs.length, n, '之後不再發號碼牌請求');
  assert.deepEqual(env.by('error'), []);
});

test('號碼牌：換集／關播放器後不再發取件；被放棄的號碼牌隨下一筆交件 drop', async () => {
  for (const how of ['emptied', 'close']) {
    const secret = 'ad'.repeat(32);
    const { env, video, player } = await openTicketEnv(secret);
    const ts = env.tickets;
    const tix = ts.pendingTickets();
    assert.equal(tix.length, 3, '2 段完整段＋開播的小段');
    if (how === 'emptied') video.dispatch('emptied');
    else player.classList.remove('dv-player-fullscreen');
    await settle(env);
    assert.deepEqual(env.by('first-lines-abort').map((d) => d.data.why), [how === 'emptied' ? 'emptied' : 'player-closed'], how);
    ts.releasePolls();                          // 在飛的取件回來
    await settle(env);
    const n = ts.reqs.length;
    for (let k = 0; k < 3; k++) {
      ts.releasePolls();
      ts.finishAll();
      await settle(env);
    }
    assert.equal(ts.reqs.length, n, `${how}：之後不再發取件或交件`);
    assert.equal(ts.polls().length, 2, `${how}：開播時那 2 筆取件之後沒有再發`);
    if (how === 'close') {
      player.classList.add('dv-player-fullscreen');
      await settle(env);
      const s = ts.submits()[3];
      assert.deepEqual([...s.body.drop].sort(), [...tix].sort(), '再開播放器 → 第一筆交件帶上被放棄的號碼牌（含作廢的小段）');
    }
    assert.deepEqual(ts.invalid, []);
    assert.deepEqual(env.by('error'), [], how);
  }
});

test('號碼牌：交件收到 401 → 停在「通行碼不對」，15 秒比對、沒換不送、換了用新的接著翻；請求在飛時已換通行碼 → 收到 401 直接接著翻', async () => {
  // 一般情況：通行碼不對 → 停止、提示、15 秒比對
  {
    const secret = 'b1'.repeat(32);
    const fresh = 'c2'.repeat(32);
    const env = makeEnv({ href: PV, gmStore: store(secret), pageFetch: async () => new Response(MANY, { status: 200 }), tickets: 'on' });
    env.tickets.rejectToken = secret;
    await openPlaying(env, secret);
    await (await env.win.fetch('https://h.example/x.ttml2')).text();
    await settle(env);
    const ts = env.tickets;
    assert.equal(env.by('sched-status').pop().data.stopReason, 'auth');
    assert.equal(env.by('toast').filter((d) => d.data.key === 'badToken').length, 1);
    assert.ok(env.clock.delays().includes(15000));
    const n = ts.reqs.length;
    env.clock.runTimers(15000);
    await settle(env);
    assert.equal(ts.reqs.length, n, '通行碼沒換 → 不打網路');
    env.gmStore.token = fresh;
    env.clock.runTimers(15000);
    await settle(env);
    const s = ts.submits().slice(-1)[0];
    assert.equal(s.opts.headers['X-Token'], fresh, '換了 → 用新的接著翻');
    await finishTickets(env);
    assert.equal(schedState(env), 'done');
    const all = JSON.stringify(env.logs);
    assert.ok(!all.includes(secret) && !all.includes(fresh));
    assert.deepEqual(env.by('error'), []);
  }
  // 請求在飛時另一個分頁重新配對：比對基準是「收到 401 的那一筆送出時」的通行碼 → 直接接著翻、不提示
  {
    const secret = 'd3'.repeat(32);
    const fresh = 'e4'.repeat(32);
    const env = makeEnv({ href: PV, gmStore: store(secret), pageFetch: async () => new Response(MANY, { status: 200 }), tickets: 'on' });
    const ts = env.tickets;
    ts.rejectToken = secret;
    ts.paused = true;                           // 交件先不回
    await openPlaying(env, secret);
    await (await env.win.fetch('https://h.example/x.ttml2')).text();
    await settle(env);
    assert.equal(ts.parked.length, 1);
    env.gmStore.token = fresh;
    ts.resume();
    await settle(env);
    assert.deepEqual(env.by('auth-recheck').map((d) => d.data.when), ['stop']);
    assert.equal(env.by('toast').filter((d) => d.data.key === 'badToken').length, 0);
    assert.equal(ts.submits().slice(-1)[0].opts.headers['X-Token'], fresh);
    await finishTickets(env);
    assert.equal(schedState(env), 'done');
    assert.deepEqual(env.by('error'), []);
  }
});

test('號碼牌：出錯收尾（teardown）→ 在飛的取件被 abort、之後不再發任何號碼牌請求', async () => {
  const secret = 'f5'.repeat(32);
  const { env, video } = await openTicketEnv(secret);
  const ts = env.tickets;
  const poll = ts.polls().slice(-1)[0];   // 在飛（掛著等）的那一筆取件
  assert.equal(poll.body.waitMs, 1000);
  Object.defineProperty(video, 'currentTime', { get() { throw new Error('boom'); }, configurable: true });
  video.dispatch('timeupdate');
  await settle(env);
  assert.equal(env.by('teardown')[0].data.reason, 'error');
  assert.equal(poll.aborted, true);
  assert.deepEqual(env.by('first-lines-abort').map((d) => d.data.why), ['teardown'], '在途小段也作廢');
  const n = ts.reqs.length;
  ts.finishAll();
  await settle(env);
  env.clock.runTimers();
  await settle(env);
  assert.equal(ts.reqs.length, n);
});

test('號碼牌：在飛上限用伺服器的 concurrency（號碼牌模式或還不知道支不支援）；已知不支援之後新建的排程器維持 2', async () => {
  const withConcurrency = (secret, n) => { const s = SETTINGS(secret); s.settings.concurrency = n; return s; };
  async function open(env, secret, n) {
    reply(env.requests[0], 200, withConcurrency(secret, n));
    const parts = buildPlayer(env);
    env.clock.runTimers(300);
    parts.player.classList.add('dv-player-fullscreen');
    await settle(env);
    parts.video.paused = false;
    parts.video.dispatch('play');
    await settle(env);
    await (await env.win.fetch('https://h.example/x.ttml2')).text();
    await settle(env);
    return parts;
  }
  // 號碼牌模式、concurrency 3 → 3 段都先交件，取件同時帶 3 張
  const secret = '1e'.repeat(32);
  const env = makeEnv({ href: PV, gmStore: store(secret), pageFetch: async () => new Response(MANY, { status: 200 }), tickets: 'on' });
  await open(env, secret, 3);
  await settle(env);
  assert.deepEqual(fullSubmits(env.tickets).map((r) => r.body.cues[0].id), ['c1', 'c31', 'c61'], '3 段完整段都在飛（沒等任何一段翻完）');
  assert.deepEqual(env.tickets.submits().map((r) => r.body.cues[0].id), ['c1', 'c1', 'c31', 'c61'], '第 2 筆是開播的小段（不佔完整段的名額）');
  // 手上有號碼牌時連續 2 筆交件就先插一筆不等待的取件，再交其餘兩段
  assert.deepEqual(env.tickets.polls().map((r) => [r.body.waitMs, r.body.tickets.length]), [[0, 2], [1000, 4]]);
  assert.equal(env.tickets.maxTickets, 4, '3 段完整段＋小段');
  // concurrency 超過 4 → 用 4（這裡只有 3 段，看不出差別，所以只驗不合法值退回 2）
  const env2 = makeEnv({ href: PV, gmStore: store(secret), pageFetch: async () => new Response(MANY, { status: 200 }), tickets: 'on' });
  await open(env2, secret, 'x');
  assert.deepEqual(fullSubmits(env2.tickets).map((r) => r.body.cues[0].id), ['c1', 'c31'], '不合法 → 2');
  // 不支援（404）：建立排程器時還不知道 → 用 3；這一集沿用。換集後已知不支援 → 2
  const env3 = makeEnv({ href: PV, gmStore: store(secret), pageFetch: async () => new Response(MANY, { status: 200 }) });
  const { video } = await open(env3, secret, 3);
  assert.deepEqual(trOf(env3).map((r) => r.body.cues[0].id), ['c1', 'c31', 'c61'], '這一集沿用建立時的 3');
  video.dispatch('emptied');
  await settle(env3);
  await (await env3.win.fetch('https://h.example/x.ttml2')).text();
  await settle(env3);
  assert.equal(env3.by('session-new').length, 2);
  assert.deepEqual(trOf(env3).slice(3).map((r) => r.body.cues[0].id), ['c1', 'c31'], '已知不支援 → 新的排程器維持 2');
  assert.equal(env3.tickets.reqs.length, 1);
  for (const e of [env, env2, env3]) assert.deepEqual(e.by('error'), []);
});

// ===========================================================================
// 首幾句搶先翻譯（plans/imt-lite-subtitle-first-lines.md「測試方式」）：目前段交件收到 202 → 另送從播放位置起最多 6 句的 urgent 小段
// ===========================================================================

// 121 句（第 i 句 i～i+0.8 秒、文字「句i」）→ 5 段：c1–c30、c31–c60、c61–c90、c91–c120、c121
const BIG = (() => {
  const a = ['<tt xml:lang="ja"><body><div>'];
  for (let i = 0; i < 121; i++) a.push(`<p begin="${i}s" end="${i + 0.8}s">句${i}</p>`);
  a.push('</div></body></tt>');
  return a.join('');
})();
// 假伺服器的快取先放第 k 段（0 起、30 句）的譯文：那一段交件直接 200 HIT
function seedCache(ts, k) {
  const cues = Array.from({ length: 30 }, (_, j) => ({ id: `c${k * 30 + j + 1}`, text: `句${k * 30 + j}` }));
  ts.cache.set(JSON.stringify(cues), cues.map((c) => ({ id: c.id, text: `譯${c.id}` })));
}
// 號碼牌模式開播：字幕、作品名、開播位置（秒）、concurrency 可指定；before(env) 在讀設定前跑（預先放快取、攔截交件）
async function openFirstLines(secret, { ttml = MANY, title, at = 0, concurrency, quietAbort = false, tickets = 'on', before } = {}) {
  const env = makeEnv({ href: PV, gmStore: store(secret), pageFetch: async () => new Response(ttml, { status: 200 }), tickets, quietAbort });
  if (before) before(env);
  const s = SETTINGS(secret);
  if (concurrency !== undefined) s.settings.concurrency = concurrency;
  reply(env.requests[0], 200, s);
  const parts = buildPlayer(env, { title });
  parts.video.currentTime = at;
  env.clock.runTimers(300);
  parts.player.classList.add('dv-player-fullscreen');
  await settle(env);
  parts.video.paused = false;
  parts.video.dispatch('play');
  await settle(env);
  await (await env.win.fetch('https://h.example/x.ttml2')).text();
  await settle(env, 10);
  return { env, ...parts };
}
const ticketsWhere = (ts, pred) => [...ts.jobs].filter(([, j]) => pred(j)).map(([t]) => t);
const smallTicket = (ts) => ticketsWhere(ts, (j) => j.urgent && j.body.cues.length === 6)[0];
const fullTicket = (ts, firstId) => ticketsWhere(ts, (j) => j.body.cues.length !== 6 && j.body.cues[0].id === firstId).pop();
// 工作完成、譯文＝prefix＋句子 id（和小段／完整段區分），叫醒掛著的取件
function finishWith(ts, ticket, prefix) {
  const j = ts.jobs.get(ticket);
  j.state = 'done';
  j.cues = j.body.cues.map((c) => ({ id: c.id, text: `${prefix}${c.id}` }));
  ts.finish();
}
const stackText = (env) => layerOf(env).stack.textContent;
const lastRender = (env) => { const r = env.by('render').pop(); return r ? r.data : null; };
// 只觸發延遲剛好 ms 的計時器（小段的 60 秒總期限）
function fireTimersOf(env, ms) {
  const list = [...env.clock.timers.entries()].filter(([, t]) => t.ms === ms);
  for (const [h] of list) env.clock.timers.delete(h);
  for (const [, t] of list) t.fn();
  return list.length;
}
const notStopped = (env) => env.by('sched-status').every((d) => d.data.state !== 'stopped');

test('首幾句：目前段交件收到 202（沒命中快取）→ 緊接送從播放位置起 6 句的 urgent 小段，前文是本段前面 5 句、同一份對照表與作品名；完整段的句子與邊界不變；診斷不含字幕與號碼牌', async () => {
  const secret = '2a'.repeat(32);
  const { env } = await openFirstLines(secret, { ttml: SPK, title: '作品A', at: 10.5 });
  const ts = env.tickets;
  assert.equal(glOf(env).length, 1, '有說話者：先要對照表，回來才送段落');
  const subs = ts.submits();
  assert.deepEqual(subs.slice(0, 3).map((r) => [r.body.cues[0].id, r.body.cues.length, r.body.urgent === true]),
    [['c1', 30, false], ['c11', 6, true], ['c31', 30, false]], '小段緊接在目前段之後、排在下一段之前');
  const [full, small] = subs;
  const parsed = PURE.parseTtml(SPK).cues;
  assert.deepEqual(full.body.cues, PURE.chunkCues(parsed).chunks[0].cues, '完整段＝原本的切段');
  assert.deepEqual(small.body.cues, full.body.cues.slice(10, 16), '從播放位置那句（第 11 句）起 6 句');
  assert.deepEqual(small.body.context, parsed.slice(5, 10).map((c) => ({ text: c.text })), '前文＝本段前面最近 5 句');
  assert.equal(small.body.title, '作品A');
  assert.equal(full.body.title, '作品A');
  assert.deepEqual(small.body.glossary, SPK_TABLE);
  assert.deepEqual(full.body.glossary, SPK_TABLE);
  assert.equal(small.body.targetLang, full.body.targetLang);
  assert.equal(small.opts.headers['X-Token'], secret);
  const gen = env.by('session-new')[0].data.gen;
  assert.deepEqual(env.by('first-lines-send').map((d) => d.data), [{ gen, chunk: 0, offset: 10, cues: 6, context: 5 }]);
  await finishTickets(env);
  assert.equal(schedState(env), 'done');
  assert.deepEqual(fullSubmits(ts).map((r) => r.body.cues[0].id), ['c1', 'c31', 'c61'], '完整段照常全部送出');
  assert.equal(smallSubmits(ts).length, 1);
  const done = env.by('first-lines-done').map((d) => d.data);
  assert.equal(done.length, 1);
  assert.ok(Number.isInteger(done[0].ms));
  assert.deepEqual({ ...done[0], ms: 0 }, { gen, chunk: 0, cues: 6, applied: 6, ms: 0, ok: true, status: 200, failure: null, code: null, xCache: 'MISS' });
  assert.deepEqual(env.by('chunk-done').map((d) => [d.data.chunk, d.data.cues, d.data.ok]), [[0, 30, true], [1, 30, true], [2, 2, true]]);
  const all = JSON.stringify(env.logs);
  for (const t of ts.jobs.keys()) assert.ok(!all.includes(t), '診斷不含號碼牌');
  assert.ok(!all.includes(secret));
  assert.ok(!all.includes('作品A'));
  noGlossaryLeak(env);
  assert.deepEqual(ts.invalid, []);
  assert.deepEqual(env.by('error'), []);
});

test('首幾句：小段先回 → 立刻顯示譯文、狀態標籤仍是「翻譯中」；完整段後回（譯文不同）→ 小段那 6 句不換字、其餘補上、目前段算翻好', async () => {
  const secret = '2b'.repeat(32);
  const { env, video } = await openFirstLines(secret, { at: 0.5 });
  const ts = env.tickets;
  const tS = smallTicket(ts);
  const t0 = fullTicket(ts, 'c1');
  assert.ok(tS && t0);
  assert.equal(statusOf(env), 'Translating 0/3');
  finishWith(ts, tS, '先');
  await settle(env);
  assert.deepEqual([lastRender(env).ids, lastRender(env).translated], [['c1'], [1]], '小段回來就顯示');
  assert.ok(stackText(env).includes('先c1'));
  assert.equal(statusOf(env), 'Translating 0/3', '目前段還沒翻好：標籤不收起');
  assert.equal(env.by('first-lines-done').pop().data.applied, 6);
  assert.deepEqual(env.by('chunk-done'), []);
  finishWith(ts, t0, '全');
  await settle(env);
  assert.deepEqual(env.by('chunk-done').map((d) => [d.data.chunk, d.data.ok]), [[0, true]]);
  assert.equal(statusOf(env), '', '目前段翻好 → 收起');
  assert.ok(stackText(env).includes('先c1') && !stackText(env).includes('全c1'), '畫面上的譯文不被完整段換掉');
  await playTo(env, video, 5.5);
  assert.deepEqual(lastRender(env).ids, ['c6']);
  assert.ok(stackText(env).includes('先c6'), '小段的最後一句也保留');
  await playTo(env, video, 6.5);
  assert.deepEqual(lastRender(env).ids, ['c7']);
  assert.ok(stackText(env).includes('全c7'), '小段以外的句子用完整段的譯文');
  assert.deepEqual(env.by('first-lines-abort'), []);
  assert.deepEqual(env.by('error'), []);
});

test('首幾句：完整段比小段先回 → 在途小段作廢（chunk-done）、號碼牌請伺服器丟掉；小段遲到不寫入、不蓋完整段', async () => {
  const secret = '2c'.repeat(32);
  const { env } = await openFirstLines(secret, { at: 0.5 });
  const ts = env.tickets;
  const tS = smallTicket(ts);
  finishWith(ts, fullTicket(ts, 'c1'), '全');
  await settle(env);
  const ab = env.by('first-lines-abort').map((d) => d.data);
  assert.deepEqual(ab.map((d) => [d.chunk, d.why]), [[0, 'chunk-done']]);
  assert.ok(Number.isInteger(ab[0].ms));
  assert.ok(stackText(env).includes('全c1'));
  finishWith(ts, tS, '先');   // 小段遲到
  ts.releasePolls();
  await settle(env);
  assert.deepEqual(env.by('first-lines-done'), [], '作廢後的結果不處理');
  assert.ok(stackText(env).includes('全c1') && !stackText(env).includes('先c1'));
  assert.ok(ts.dropped.includes(tS), '作廢的小段號碼牌隨下一筆請求帶 drop');
  await finishTickets(env);
  assert.equal(schedState(env), 'done');
  assert.deepEqual(ts.invalid, []);
  assert.deepEqual(env.by('error'), []);
});

test('首幾句：小段失敗（500／401／連不上／逾時／60 秒總期限／格式不對）→ 靜默放棄：只記 first-lines-done，不停止、不提示、不比對通行碼、不問 /health；完整段照常翻完', async () => {
  const cases = [
    ['500', (rec) => reply(rec, 500, { error: { code: 'INTERNAL', message: 'x' } }), { status: 500, failure: null, code: 'INTERNAL', xCache: null }],
    ['401', (rec) => reply(rec, 401, { error: { code: 'UNAUTHORIZED', message: 'x' } }), { status: 401, failure: null, code: 'UNAUTHORIZED', xCache: null }],
    ['network', (rec) => rec.opts.onerror({}), { status: 0, failure: 'network', code: null, xCache: null }],
    ['timeout', (rec) => rec.opts.ontimeout({}), { status: 0, failure: 'timeout', code: null, xCache: null }],
    ['deadline', null, { status: 0, failure: 'timeout', code: null, xCache: null }],
    ['schema', (rec) => reply(rec, 200, { status: 'done', cues: [{ id: 'zz', text: 'x' }] }), { status: 200, failure: 'schema', code: 'SCHEMA_MISMATCH', xCache: 'MISS' }],
  ];
  let n = 0;
  for (const [label, act, want] of cases) {
    const secret = (0x30 + n++).toString(16).repeat(32);
    const before = (e) => {
      if (!act) return;
      e.tickets.intercept = (rec) => {
        if (rec.path !== SUBMIT_PATH || !isFirstLines(rec)) return false;
        act(rec);
        return true;
      };
    };
    const { env } = await openFirstLines(secret, { at: 0.5, before });
    const ts = env.tickets;
    if (label === 'deadline') {
      assert.ok(smallTicket(ts), '小段拿到號碼牌、伺服器一直沒翻完');
      assert.equal(fireTimersOf(env, 60 * 1000), 1, '小段自己的總期限 60 秒');
      await settle(env);
    }
    const done = env.by('first-lines-done').map((d) => d.data);
    assert.equal(done.length, 1, label);
    assert.deepEqual({ ...done[0], ms: 0, gen: 0 }, { gen: 0, chunk: 0, cues: 6, applied: 0, ms: 0, ok: false, ...want }, label);
    assert.equal(schedState(env), 'translating', `${label}：排程狀態不變`);
    assert.ok(notStopped(env), label);
    assert.deepEqual(errorToasts(env), [], `${label}：不提示`);
    assert.ok(!env.clock.delays().includes(15000), `${label}：不比對通行碼、不問 /health`);
    assert.deepEqual(env.by('auth-recheck'), [], label);
    await finishTickets(env);
    assert.equal(schedState(env), 'done', `${label}：完整段照常翻完`);
    assert.deepEqual(env.by('chunk-done').map((d) => d.data.ok), [true, true, true], label);
    assert.ok(stackText(env).includes('譯c1'), label);
    assert.equal(env.requests.filter((r) => r.path === '/health').length, 0, label);
    assert.ok(!JSON.stringify(env.logs).includes(secret), label);
    assert.deepEqual(ts.invalid, [], label);
    assert.deepEqual(env.by('error'), [], label);
  }
});

test('首幾句：在途小段遇跳轉／換片（emptied）／偏移換段（recheck）→ 立刻作廢；遲到的回應（底層 abort 不回呼）不寫入譯文、也不進新世代', async () => {
  // 跳轉：段內跳到第 6 句
  {
    const secret = '3a'.repeat(32);
    const { env, video } = await openFirstLines(secret, { at: 0.5, quietAbort: true });
    const ts = env.tickets;
    const tS = smallTicket(ts);
    await seekTo(env, video, 5.5);
    assert.deepEqual(env.by('first-lines-abort').map((d) => [d.data.chunk, d.data.why]), [[0, 'seek']]);
    finishWith(ts, tS, '先');
    ts.releasePolls();
    await settle(env);
    assert.deepEqual(env.by('first-lines-done'), []);
    const r = lastRender(env);
    assert.ok(!r || r.translated.every((x) => x === 0), '遲到的小段不寫入');
    assert.ok(!stackText(env).includes('先'));
    await finishTickets(env);
    await playTo(env, video, 5.6);
    assert.ok(stackText(env).includes('譯c6') && !stackText(env).includes('先c6'));
    assert.equal(smallSubmits(ts).length, 1, '跳轉後不再送');
    assert.deepEqual(env.by('error'), []);
  }
  // 換片：emptied 開新世代
  {
    const secret = '3b'.repeat(32);
    const { env, video } = await openFirstLines(secret, { at: 0.5, quietAbort: true });
    const ts = env.tickets;
    const tS = smallTicket(ts);
    video.dispatch('emptied');
    await settle(env);
    assert.deepEqual(env.by('first-lines-abort').map((d) => [d.data.chunk, d.data.why]), [[0, 'emptied']]);
    finishWith(ts, tS, '先');
    ts.releasePolls();
    ts.finishAll();
    await settle(env);
    assert.deepEqual(env.by('first-lines-done'), []);
    assert.ok(!stackText(env).includes('先'));
    // 新一集：同一份字幕命中不了的段照樣有一次機會（新工作階段）
    await (await env.win.fetch('https://h.example/x.ttml2')).text();
    await settle(env, 10);
    assert.equal(env.by('session-new').length, 2);
    assert.deepEqual(env.by('error'), []);
  }
  // 偏移換段：段尾（29.5 秒，小段只剩第 30 句）按 Alt＋逗號提早 0.5 秒 → 校正後位置進第 2 段
  {
    const secret = '3c'.repeat(32);
    const { env } = await openFirstLines(secret, { at: 29.5, quietAbort: true });
    const ts = env.tickets;
    assert.deepEqual(env.by('first-lines-send').map((d) => [d.data.chunk, d.data.offset, d.data.cues, d.data.context]), [[0, 29, 1, 5]], '段尾不足 6 句：只送到段尾');
    const small = ts.submits()[1];
    assert.deepEqual([small.body.urgent, small.body.cues.map((c) => c.id)], [true, ['c30']]);
    const tS = ticketsWhere(ts, (j) => j.urgent && j.body.cues.length === 1)[0];
    pressKey(env, '<');
    await settle(env);
    assert.deepEqual(env.by('first-lines-abort').map((d) => [d.data.chunk, d.data.why]), [[0, 'recheck']]);
    finishWith(ts, tS, '先');
    ts.releasePolls();
    await settle(env);
    assert.deepEqual(env.by('first-lines-done'), []);
    assert.equal(env.by('first-lines-send').length, 1);
    assert.deepEqual(env.by('error'), []);
  }
});

test('首幾句：第一段命中快取 → 不送、機會保留；跳到沒命中的段（202）→ 送一次；再跳到另一個沒命中的段 → 不再送', async () => {
  const secret = '3d'.repeat(32);
  const { env, video } = await openFirstLines(secret, { ttml: BIG, concurrency: 1, before: (e) => seedCache(e.tickets, 0) });
  const ts = env.tickets;
  assert.deepEqual(env.by('chunk-done').map((d) => [d.data.chunk, d.data.xCache]), [[0, 'HIT']]);
  assert.deepEqual(ts.submits().map((r) => [r.body.cues[0].id, r.body.cues.length]), [['c1', 30], ['c31', 30]], '不是目前段的第 2 段拿到號碼牌也不送小段');
  assert.deepEqual(env.by('first-lines-send'), []);
  await seekTo(env, video, 90.5);   // 第 4 段（還沒送）
  ts.releasePolls();
  await settle(env, 8);
  assert.deepEqual(env.by('first-lines-send').map((d) => [d.data.chunk, d.data.offset, d.data.cues, d.data.context]), [[3, 0, 6, 5]]);
  assert.deepEqual(smallSubmits(ts).map((r) => r.body.cues.map((c) => c.id)), [['c91', 'c92', 'c93', 'c94', 'c95', 'c96']]);
  assert.deepEqual(smallSubmits(ts)[0].body.context.map((c) => c.text), ['句85', '句86', '句87', '句88', '句89'], '段首：前文＝段的前文');
  await seekTo(env, video, 60.5);   // 第 3 段（也還沒送）
  ts.releasePolls();
  await settle(env, 8);
  assert.deepEqual(env.by('first-lines-abort').map((d) => [d.data.chunk, d.data.why]), [[3, 'seek']]);
  assert.ok(fullSubmits(ts).some((r) => r.body.cues[0].id === 'c61' && r.body.urgent === true), '跳轉目標段照常帶 urgent 送出');
  assert.equal(env.by('first-lines-send').length, 1, '用掉之後不再送');
  await finishTickets(env, 30);
  assert.equal(schedState(env), 'done');
  assert.equal(smallSubmits(ts).length, 1);
  assert.deepEqual(ts.invalid, []);
  assert.deepEqual(env.by('error'), []);
});

test('首幾句：送出目前段後跳到已翻好的段（排程器留著原本在途的那段）→ 原段晚到的 202 不送小段、機會保留；之後跳到沒命中的段回 202 → 送小段', async () => {
  const secret = '3e'.repeat(32);
  let parked = null;
  const before = (e) => {
    seedCache(e.tickets, 1);
    e.tickets.intercept = (rec) => {
      if (parked || rec.path !== SUBMIT_PATH || rec.body.cues[0].id !== 'c91') return false;
      parked = rec;   // 第 4 段的交件先不回
      return true;
    };
  };
  const { env, video } = await openFirstLines(secret, { ttml: BIG, concurrency: 1, at: 30.5, before });
  const ts = env.tickets;
  assert.deepEqual(env.by('chunk-done').map((d) => [d.data.chunk, d.data.xCache]), [[1, 'HIT']], '第 2 段命中快取');
  await seekTo(env, video, 90.5);   // 第 4 段：送出（交件還沒回）
  ts.releasePolls();
  await settle(env, 8);
  assert.ok(parked, '第 4 段的交件在飛');
  assert.equal(parked.body.urgent, true);
  await seekTo(env, video, 30.5);   // 跳回已翻好的第 2 段：第 4 段留在飛
  assert.equal(parked.aborted, false);
  ts.intercept = null;
  ts.handle(parked);                // 晚到的 202
  await settle(env, 8);
  assert.ok(ts.pendingTickets().length >= 1);
  assert.deepEqual(env.by('first-lines-send'), [], '已經不是目前段 → 不送');
  await seekTo(env, video, 0.5);    // 第 1 段（還沒送）
  ts.releasePolls();
  await settle(env, 8);
  assert.deepEqual(env.by('first-lines-send').map((d) => [d.data.chunk, d.data.offset, d.data.cues]), [[0, 0, 6]], '機會還在');
  assert.deepEqual(smallSubmits(ts).map((r) => r.body.cues[0].id), ['c1']);
  await finishTickets(env, 30);
  assert.equal(schedState(env), 'done');
  assert.deepEqual(ts.invalid, []);
  assert.deepEqual(env.by('error'), []);
});

test('首幾句：片頭廣告中就抓到字幕 → 廣告中的目前段拿到號碼牌也不送（不算用掉）；廣告結束套暫定偏移、目前段換成第 1 段重送 → 回 202 送小段', async () => {
  const secret = '3f'.repeat(32);
  const env = makeEnv({ href: DETAIL, gmStore: store(secret), pageFetch: async () => new Response(SYNC_TTML, { status: 200 }), tickets: 'on' });
  const { player, video } = await openPlaying(env, secret);
  await playTo(env, video, 0.4);
  const ad = addAd(env, player);
  await playTo(env, video, 0.4);
  for (let t = 10; t <= 130; t += 10) await playTo(env, video, t);
  await (await env.win.fetch('https://h.example/sync.ttml2')).text();
  await settle(env, 8);
  const ts = env.tickets;
  assert.equal(ts.submits()[0].body.cues[0].id, 'c31', '廣告中：照播放時間從第 2 段送');
  assert.ok(env.by('ticket').some((d) => d.data.op === 'submit' && d.data.status === 202), '目前段拿到號碼牌');
  assert.deepEqual(env.by('first-lines-send'), [], '廣告中不送');
  assert.equal(smallSubmits(ts).length, 0);
  for (let t = 140; t <= 160; t += 10) await playTo(env, video, t);
  ad.remove();
  await playTo(env, video, 160.4);
  assert.equal(env.by('align').pop().data.why, 'ad-provisional');
  ts.releasePolls();
  await settle(env, 8);
  assert.deepEqual(env.by('first-lines-send').map((d) => [d.data.chunk, d.data.offset, d.data.cues, d.data.context]), [[0, 0, 6, 0]], '廣告結束後第一次送出目前段 → 送小段');
  assert.deepEqual(smallSubmits(ts).map((r) => r.body.cues.map((c) => c.id)), [['c1', 'c2', 'c3', 'c4', 'c5', 'c6']]);
  assert.deepEqual(env.by('error'), []);
});

test('首幾句：同步模式（伺服器不支援號碼牌，404）→ 不送小段；concurrency 1 → 完整段回 202 後照樣送小段（urgent 用伺服器的臨時名額）', async () => {
  {
    const secret = '4a'.repeat(32);
    const { env } = await openFirstLines(secret, { at: 0.5, tickets: 'off' });
    assert.deepEqual(env.tickets.reqs.map((r) => [r.path, r.body.cues.length]), [[SUBMIT_PATH, 30]]);
    for (let k = 0; k < 4 && schedState(env) !== 'done'; k++) {
      for (const r of trOf(env)) if (!r.answered) { r.answered = true; okReply(r); }
      await settle(env);
    }
    assert.equal(schedState(env), 'done');
    assert.deepEqual(trOf(env).map((r) => r.body.cues.length), [30, 30, 1], '同步端點只送完整段');
    assert.deepEqual(env.by('first-lines-send'), []);
    assert.deepEqual(env.by('error'), []);
  }
  {
    const secret = '4b'.repeat(32);
    const { env } = await openFirstLines(secret, { at: 0.5, concurrency: 1 });
    const ts = env.tickets;
    assert.deepEqual(ts.submits().map((r) => [r.body.cues[0].id, r.body.cues.length, r.body.urgent === true]), [['c1', 30, false], ['c1', 6, true]]);
    assert.deepEqual(fullSubmits(ts).map((r) => r.body.cues[0].id), ['c1'], '完整段在飛上限仍是 1');
    assert.equal(env.by('first-lines-send').length, 1);
    await finishTickets(env);
    assert.equal(schedState(env), 'done');
    assert.equal(env.by('first-lines-done').pop().data.ok, true);
    assert.deepEqual(ts.invalid, []);
    assert.deepEqual(env.by('error'), []);
  }
});

test('首幾句：concurrency 4、5 段 → 第 1 筆交件是完整段 0（不是 urgent）、202 後第 2 筆是 6 句小段（urgent，插在完整段 1–3 之前）；完整段 1–3 照常送出、全部翻完', async () => {
  const secret = '4c'.repeat(32);
  const { env } = await openFirstLines(secret, { ttml: BIG, concurrency: 4 });
  const ts = env.tickets;
  assert.deepEqual(ts.submits().map((r) => [r.body.cues[0].id, r.body.cues.length, r.body.urgent === true]),
    [['c1', 30, false], ['c1', 6, true], ['c31', 30, false], ['c61', 30, false], ['c91', 30, false]]);
  await finishTickets(env, 20);
  assert.equal(schedState(env), 'done');
  assert.deepEqual(env.by('chunk-done').map((d) => [d.data.chunk, d.data.ok]), [[0, true], [1, true], [2, true], [3, true], [4, true]]);
  assert.equal(env.by('first-lines-done').pop().data.applied, 6);
  assert.equal(smallSubmits(ts).length, 1);
  assert.deepEqual(ts.invalid, []);
  assert.deepEqual(env.by('error'), []);
});

test('懸浮球：Prime Video 播放器開著（dv-player-fullscreen，不是瀏覽器全螢幕）時隱藏、關掉或播放器被移除後恢復；瀏覽器全螢幕照舊；一般網頁沒有這條路徑', async () => {
  const secret = '5b'.repeat(32);
  const ballOf = (e) => e.dom.document.getElementById('yakuru-ball');
  const display = (e) => ballOf(e).style.props.display;
  const fireFs = (e, el) => {
    e.dom.document.fullscreenElement = el;
    for (const fn of [...(e.dom.document.listeners.fullscreenchange || [])]) fn({ type: 'fullscreenchange' });
  };
  const env = makeEnv({ href: PV, pageFetch: okPage, gmStore: pvStore(secret), readyState: 'complete' });
  assert.ok(ballOf(env), 'Prime Video 頁掛球');
  assert.equal(display(env), 'block');
  const { player } = buildPlayer(env);
  env.clock.runTimers(300);
  await settle(env);
  assert.equal(display(env), 'block', '播放器出現但還沒開：球照常顯示');
  player.classList.add('dv-player-fullscreen');
  await settle(env);
  assert.deepEqual(env.by('player-open').map((d) => d.data.open), [true]);
  assert.equal(env.dom.document.fullscreenElement, undefined, '不是瀏覽器全螢幕');
  assert.equal(display(env), 'none', '播放器開著：球藏起來');
  assert.equal(ballOf(env).style.prio.display, 'important');
  // 播放器開著時進出瀏覽器全螢幕：離開全螢幕後播放器還開著 → 仍然藏
  fireFs(env, player);
  assert.equal(display(env), 'none');
  fireFs(env, null);
  assert.equal(display(env), 'none', '離開全螢幕但播放器還開著');
  player.classList.remove('dv-player-fullscreen');
  await settle(env);
  assert.deepEqual(env.by('player-open').map((d) => d.data.open), [true, false]);
  assert.equal(display(env), 'block', '關播放器：球恢復');
  // 瀏覽器全螢幕單獨的行為不變
  fireFs(env, env.dom.body);
  assert.equal(display(env), 'none');
  fireFs(env, null);
  assert.equal(display(env), 'block');
  // 播放器開著時整個元素被移除 → 算關掉
  player.classList.add('dv-player-fullscreen');
  await settle(env);
  assert.equal(display(env), 'none');
  player.remove();
  await settle(env);
  env.clock.runTimers(300);
  await settle(env);
  assert.deepEqual(env.by('player-open').map((d) => d.data.open), [true, false, true, false]);
  assert.equal(display(env), 'block', '播放器被移除：球恢復');
  assert.deepEqual(env.by('error'), []);
  assert.deepEqual(env.by('web-error'), []);

  // 一般網頁：同名的元素與 class 不影響球（沒有字幕模組，也就沒有這條路徑）
  const web = makeEnv({ href: 'https://news.example.org/a', pageFetch: okPage, gmStore: pvStore(secret), readyState: 'complete' });
  assert.equal(display(web), 'block');
  const other = buildPlayer(web).player;
  other.classList.add('dv-player-fullscreen');
  web.clock.runTimers(300);
  await settle(web);
  assert.equal(web.by('player-open').length, 0);
  assert.equal(display(web), 'block', '一般網頁照常顯示');
  fireFs(web, web.dom.body);
  assert.equal(display(web), 'none', '一般網頁的瀏覽器全螢幕照舊');
  fireFs(web, null);
  assert.equal(display(web), 'block');
});

test('懸浮球：播放器開著時字幕模組被收掉（teardown）→ 補一次「關了」、球恢復（之後沒有人觀察播放器）；播放器沒開時收掉不送', async () => {
  const secret = '6c'.repeat(32);
  const display = (e) => e.dom.document.getElementById('yakuru-ball').style.props.display;
  const openEnv = async () => {
    const env = makeEnv({ href: PV, pageFetch: okPage, gmStore: pvStore(secret), readyState: 'complete' });
    const parts = buildPlayer(env);
    env.clock.runTimers(300);
    await settle(env);
    return { env, ...parts };
  };
  // 讓字幕模組的播放器 class 回呼丟例外 → guard 接住 → teardown('error')
  const crashPlayerClass = async (env, player) => {
    player.classList.contains = () => { throw new Error('boom'); };
    player.classList.add('x');
    await settle(env);
    assert.deepEqual(env.by('teardown').map((d) => d.data.reason), ['error']);
  };
  const { env, player } = await openEnv();
  player.classList.add('dv-player-fullscreen');
  await settle(env);
  assert.equal(display(env), 'none', '播放器開著：球藏起來');
  await crashPlayerClass(env, player);
  assert.equal(display(env), 'block', '字幕模組收掉：球恢復');
  assert.deepEqual(env.by('web-error'), []);
  // 收掉之後瀏覽器全螢幕照舊由網頁翻譯自己處理
  env.dom.document.fullscreenElement = env.dom.body;
  for (const fn of [...(env.dom.document.listeners.fullscreenchange || [])]) fn({ type: 'fullscreenchange' });
  assert.equal(display(env), 'none');
  env.dom.document.fullscreenElement = null;
  for (const fn of [...(env.dom.document.listeners.fullscreenchange || [])]) fn({ type: 'fullscreenchange' });
  assert.equal(display(env), 'block');

  // 播放器沒開時收掉：球本來就顯示，維持顯示
  const closed = await openEnv();
  assert.equal(display(closed.env), 'block');
  await crashPlayerClass(closed.env, closed.player);
  assert.equal(display(closed.env), 'block');
});

// ---------------------------------------------------------------------------
// 字幕可拖曳：Prime Video（plans/imt-lite-subtitle-drag.md 包 3、修訂 1 的 R1–R4）
// 播放器 1600×900、影片 1440×1080 → 字幕層（畫面）left 200、1200×900；可停留範圍＝容器（字幕層座標 -200～1400）
// ---------------------------------------------------------------------------

const PV_KEY = 'pv|www.primevideo.com';
const PV_DRAG_TYPES = ['pointerdown', 'pointermove', 'pointerup', 'pointercancel', 'lostpointercapture', 'mousedown', 'mouseup', 'click', 'dblclick', 'contextmenu', 'wheel'];
// 指標／滑鼠事件：照註冊順序送給 window 的監聽，stopImmediatePropagation 之後的收不到；回傳事件物件
function pvPtr(env, type, init = {}) {
  const { path = [], ...rest } = init;
  const ev = { type, isTrusted: true, button: 0, isPrimary: true, pointerType: 'mouse', pointerId: 1, clientX: 0, clientY: 0, detail: 1,
    target: path[0] || env.dom.body, prevented: false, stopped: false,
    composedPath() { return path.slice(); }, preventDefault() { this.prevented = true; }, stopImmediatePropagation() { this.stopped = true; }, stopPropagation() {},
    ...rest };
  for (const fn of [...(env.win.listeners[type] || [])]) {
    fn(ev);
    if (ev.stopped) break;
  }
  return ev;
}
function pvSpy(env) {
  const got = [];
  for (const t of PV_DRAG_TYPES) env.win.addEventListener(t, () => got.push(t), true);
  return got;
}
// 設定讀到、播放器開著在播（video：影片尺寸）、字幕框 400×60、原生字幕節點在（不判定關閉）；攔到字幕、翻好，播到 c1
async function pvShown(env, secret, { patch, video: vsize, box = { left: 400, top: 790, width: 400, height: 60 }, hit } = {}) {
  reply(env.requests[0], 200, SETTINGS(secret, patch));
  const parts = buildPlayer(env);
  if (vsize) Object.assign(parts.video, { videoWidth: vsize[0], videoHeight: vsize[1] });
  env.clock.runTimers(300);
  if (hit) env.dom.document.elementFromPoint = hit;
  parts.player.classList.add('dv-player-fullscreen');
  await settle(env);
  layerOf(env).stack.rect = box;
  parts.video.paused = false;
  parts.video.dispatch('play');
  await settle(env);
  nativeNode(env, parts.player);
  await (await env.win.fetch('https://pv-cdn.net/a/b.ttml2')).text();
  await settle(env);
  const tr = env.requests.find((r) => r.path === '/translate/subtitles');
  reply(tr, 200, { cues: [{ id: 'c1', text: '（測試）你好' }, { id: 'c2', text: '第二行' }] }, 'X-Cache: MISS\r\n');
  await settle(env);
  parts.video.currentTime = 3.5;
  parts.video.dispatch('timeupdate');
  await settle(env);
  return parts;
}
function pvEnv(secret, extra = {}) {
  return makeEnv({ href: 'https://www.primevideo.com/detail/xyz', pageFetch: async () => new Response(SAMPLE, { status: 200 }),
    gmStore: { serverOrigin: 'http://127.0.0.1:9123', token: secret, uiLang: 'en', ...extra } });
}
function pvCuePath(env) {
  const L = layerOf(env);
  const cue = L.stack.children[0];
  const line = cue.children[0];
  return [line.children[0], line, cue, L.stack, L.stack.parentNode, L.root, L.host, L.host.parentNode, L.host.parentNode.parentNode, env.dom.body, env.dom.html, env.dom.document, env.win];
}
function pvVideoPath(env, video) {
  return [video, video.parentNode, video.parentNode.parentNode, env.dom.body, env.dom.html, env.dom.document, env.win];
}
const pvStyle = (env) => { const s = layerOf(env).stack.style; return { left: s.left, bottom: s.bottom, transform: s.transform, width: s.width, maxWidth: s.maxWidth, right: s.right }; };
const pvStored = (env) => readSubPosOf(env.gmStore.subPos, PV_KEY);
function readSubPosOf(raw, key) {
  try { const o = JSON.parse(raw); const e = o && o.v === 1 && o.sites && Object.prototype.hasOwnProperty.call(o.sites, key) ? o.sites[key] : null; return e ? { x: e.x, b: e.b } : null; } catch (_) { return null; }
}
const pvSaved = (x, b) => JSON.stringify({ v: 1, sites: { [PV_KEY]: { x, b, at: 1 } } });
const pvOps = (env) => env.by('layer').map((d) => d.data).filter((d) => /^pos-/.test(d.action));
function pvDrag(env, from, to, id = 1) {
  pvPtr(env, 'pointerdown', { clientX: from[0], clientY: from[1], pointerId: id, path: pvCuePath(env) });
  pvPtr(env, 'pointermove', { clientX: to[0], clientY: to[1], pointerId: id });
  pvPtr(env, 'pointerup', { clientX: to[0], clientY: to[1], pointerId: id });
  return pvPtr(env, 'click', { path: pvCuePath(env).slice(6) });
}

test('Prime Video 字幕可拖曳：沒有儲存值時字幕位置和以前一樣（底邊照設定、沒有 left／transform／width）、宿主不收滑鼠；只有字幕框收滑鼠', async () => {
  const secret = 'a1'.repeat(32);
  const env = pvEnv(secret);
  await pvShown(env, secret);
  const L = layerOf(env);
  assert.ok(L.stack.classList.contains('on'), '前提：字幕顯示中');
  assert.deepEqual(pvStyle(env), { left: undefined, bottom: '90px', transform: undefined, width: undefined, maxWidth: undefined, right: undefined });
  assert.equal(L.host.style.props['pointer-events'], 'none');
  const css = L.root.children.filter((c) => c.tagName === 'STYLE').map((s) => s.textContent).join('\n');
  assert.ok(css.includes('.cue{pointer-events:auto;cursor:grab;user-select:none;-webkit-user-select:none;}'));
  assert.deepEqual(env.by('teardown'), []);
  assert.deepEqual(env.by('error'), []);
});

test('Prime Video 字幕可拖曳 1／2：路徑有宿主＋.cue 才起拖（只有提示不算，提示照樣能點掉）；拖完放開存 pv|www.primevideo.com；播放器收不到按下／移動／放開／click／dblclick', async () => {
  const secret = 'a2'.repeat(32);
  const env = pvEnv(secret);
  await pvShown(env, secret);
  const L = layerOf(env);
  // 提示（Alt＋逗號的微調提示，可點掉）：按在提示上不起拖、點一下照樣關掉、連按兩下也不吞
  pressKey(env, '<');
  const toast = L.toasts.children[0];
  assert.ok(toast, '前提：有提示');
  const toastPath = [toast, L.toasts, L.stack.parentNode, L.root, L.host, L.host.parentNode, env.dom.body, env.dom.html];
  for (const t of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click', 'dblclick']) {
    const ev = pvPtr(env, t, { path: toastPath });
    assert.ok(!ev.prevented && !ev.stopped, `提示上的 ${t} 不攔`);
  }
  toast.dispatch('click');
  assert.equal(toast.parentNode, null, '提示照樣點掉');
  const got = pvSpy(env);
  const down = pvPtr(env, 'pointerdown', { clientX: 600, clientY: 800, path: pvCuePath(env) });
  assert.ok(down.prevented && down.stopped);
  assert.deepEqual(L.host.captures, [['set', 1]]);
  pvPtr(env, 'pointermove', { clientX: 603, clientY: 804 });
  assert.equal(pvStyle(env).left, undefined, '5px 內不動');
  pvPtr(env, 'pointermove', { clientX: 400, clientY: 500 });
  assert.deepEqual(pvStyle(env), { left: '400px', bottom: '390px', transform: 'translateX(-50%)', width: 'max-content', maxWidth: '92%', right: 'auto' });
  assert.equal(L.host.style.props.cursor, 'grabbing');
  pvPtr(env, 'pointerup', { clientX: 400, clientY: 500 });
  assert.equal(L.host.style.props.cursor, undefined);
  assert.deepEqual(pvStored(env), { x: 0.375, b: 0.4333 }, '比例相對容器：(400＋200)／1600、390／900');
  const click = pvPtr(env, 'click', { path: pvCuePath(env).slice(6) });
  assert.ok(click.prevented && click.stopped);
  pvDrag(env, [400, 500], [500, 450]);
  const dbl = pvPtr(env, 'dblclick', { path: pvCuePath(env) });
  assert.ok(dbl.prevented && dbl.stopped, '兩次都是拖曳的 click 都吞了：dblclick 也不給播放器');
  assert.deepEqual(got, []);
  assert.deepEqual(pvOps(env).map((d) => d.action), ['pos-moved', 'pos-moved']);
  assert.deepEqual(pvOps(env)[0], { action: 'pos-moved', x: 0.375, b: 0.4333 });
  assert.deepEqual(env.by('teardown'), []);
  assert.deepEqual(env.by('error'), []);
});

test('Prime Video 字幕可拖曳 3：有自訂位置時設定頁的「離底部的距離」不影響；連按兩下 → 回到設定算的位置、紀錄刪掉、播放器收不到', async () => {
  const secret = 'a3'.repeat(32);
  const env = pvEnv(secret, { subPos: pvSaved(0.375, 0.4333) });
  await pvShown(env, secret, { patch: { subtitles: { bottomPercent: 25 } } });
  assert.deepEqual(pvStyle(env), { left: '400px', bottom: '390px', transform: 'translateX(-50%)', width: 'max-content', maxWidth: '92%', right: 'auto' });
  const got = pvSpy(env);
  for (let i = 0; i < 2; i++) {
    pvPtr(env, 'pointerdown', { clientX: 400, clientY: 500, path: pvCuePath(env) });
    pvPtr(env, 'pointerup', { clientX: 400, clientY: 500 });
    assert.ok(pvPtr(env, 'click', { path: pvCuePath(env) }).stopped);
  }
  const dbl = pvPtr(env, 'dblclick', { path: pvCuePath(env) });
  assert.ok(dbl.prevented && dbl.stopped);
  assert.deepEqual(got, []);
  assert.deepEqual(pvStyle(env), { left: '', bottom: '225px', transform: '', width: '', maxWidth: '', right: '' }, '回到 900×25%');
  assert.equal(pvStored(env), null);
  assert.deepEqual(pvOps(env).filter((d) => d.action === 'pos-reset'), [{ action: 'pos-reset' }]);
});

test('Prime Video 字幕可拖曳 4：有自訂位置時控制列出現 → 抬到把手上方、收起 → 回到自訂位置；拖曳中控制列出現不抬', async () => {
  const secret = 'a4'.repeat(32);
  const env = pvEnv(secret, { subPos: pvSaved(0.375, 0.05) });
  const { player } = await pvShown(env, secret);
  assert.equal(pvStyle(env).bottom, '45px');
  const title = env.dom.document.createElement('div');
  title.className = 'atvwebplayersdk-title-text';
  const handle = env.dom.document.createElement('div');
  handle.className = 'atvwebplayersdk-progress-bar-handle';
  handle.rect = { left: 300, top: 800, width: 12, height: 12 };
  player.appendChild(title);
  player.appendChild(handle);
  await settle(env);
  assert.equal(pvStyle(env).bottom, '124px', '900－800＋24');
  assert.equal(pvStyle(env).left, '400px');
  title.remove();
  await settle(env);
  assert.equal(pvStyle(env).bottom, '45px', '控制列收起：回到使用者放的位置');
  player.appendChild(title);
  await settle(env);
  assert.equal(pvStyle(env).bottom, '124px');
  // 拖曳中：從畫面上的位置（已抬升）起算，不套抬升
  pvPtr(env, 'pointerdown', { clientX: 600, clientY: 776, path: pvCuePath(env) });
  pvPtr(env, 'pointermove', { clientX: 600, clientY: 786 });
  assert.equal(pvStyle(env).bottom, '114px');
  title.remove();
  await settle(env);
  player.appendChild(title);
  await settle(env);
  assert.equal(pvStyle(env).bottom, '114px', '拖曳中重算版面也不跳');
  pvPtr(env, 'pointerup', { clientX: 600, clientY: 786 });
  assert.deepEqual(pvStored(env), { x: 0.375, b: 0.1267 });
  assert.equal(pvStyle(env).bottom, '124px', '放開時控制列還在：暫時抬到控制列上方（和預設位置一樣）');
  title.remove();
  await settle(env);
  assert.equal(pvStyle(env).bottom, '114px');
});

test('Prime Video 字幕可拖曳 5／D2／R3：上下黑邊可以拖進去（底邊為負、不出容器）；左右黑邊拖到最左，存的比例在 0–1、重新整理後位置還在', async () => {
  const secret = 'a5'.repeat(32);
  // 寬螢幕片（2400×1000）：畫面 1600×666.7、上下黑邊各 116.7
  const env = pvEnv(secret);
  await pvShown(env, secret, { video: [2400, 1000] });
  const L = layerOf(env);
  assert.equal(L.host.style.props.top, '116.7px');
  pvPtr(env, 'pointerdown', { clientX: 800, clientY: 750, path: pvCuePath(env) });
  pvPtr(env, 'pointermove', { clientX: 800, clientY: 1400 });
  assert.equal(pvStyle(env).bottom, '-112.6px', '拖進下方黑邊：離容器底 4px');
  pvPtr(env, 'pointerup', { clientX: 800, clientY: 1400 });
  const s1 = pvStored(env);
  assert.ok(s1.b >= 0 && s1.b < 0.01, JSON.stringify(s1));
  // 一般 4:3 片（1440×1080）：左右黑邊各 200
  const side = pvEnv(secret);
  await pvShown(side, secret);
  pvPtr(side, 'pointerdown', { clientX: 800, clientY: 800, path: pvCuePath(side) });
  pvPtr(side, 'pointermove', { clientX: -2000, clientY: 800 });
  assert.equal(pvStyle(side).left, '4px', '拖進左邊黑邊：中心＝-200＋200＋4');
  pvPtr(side, 'pointerup', { clientX: -2000, clientY: 800 });
  assert.deepEqual(pvStored(side), { x: 0.1275, b: 0.1 });
  const again = pvEnv(secret, { subPos: side.gmStore.subPos });
  await pvShown(again, secret);
  assert.deepEqual([pvStyle(again).left, pvStyle(again).bottom], ['4px', '90px'], '重新整理：位置還在（比例沒有被讀取拒收）');
});

test('Prime Video 字幕可拖曳 6：拖曳中字幕換句（renderNow 重建）、版面重算（refresh）→ 不跳回；放開存拖曳的位置', async () => {
  const secret = 'a6'.repeat(32);
  const env = pvEnv(secret);
  const { video } = await pvShown(env, secret);
  pvPtr(env, 'pointerdown', { clientX: 600, clientY: 800, path: pvCuePath(env) });
  pvPtr(env, 'pointermove', { clientX: 700, clientY: 400 });
  const during = pvStyle(env);
  assert.deepEqual([during.left, during.bottom], ['700px', '490px']);
  const before = env.by('render').length;
  video.currentTime = 6.5;
  video.dispatch('timeupdate');
  await settle(env);
  for (const fn of [...(env.win.listeners.resize || [])]) fn({ type: 'resize' });
  await settle(env);
  assert.ok(env.by('render').length > before, '前提：字幕換句了');
  assert.deepEqual(pvStyle(env), during);
  pvPtr(env, 'pointerup', { clientX: 700, clientY: 400 });
  assert.deepEqual(pvStored(env), { x: 0.5625, b: 0.5444 });
});

test('Prime Video 字幕可拖曳 7：拖曳的事件處理丟例外 → 控制器停用、layer pos-error，Prime Video 字幕沒有收尾', async () => {
  const secret = 'a7'.repeat(32);
  const env = pvEnv(secret);
  const { surface, video } = await pvShown(env, secret);
  const real = surface.getBoundingClientRect;
  surface.getBoundingClientRect = () => { throw new Error('boom'); };
  const down = pvPtr(env, 'pointerdown', { path: pvCuePath(env) });
  surface.getBoundingClientRect = real;
  assert.ok(!down.stopped);
  assert.deepEqual(pvOps(env).filter((d) => d.action === 'pos-error'), [{ action: 'pos-error', where: 'pointerdown', message: 'boom' }]);
  assert.deepEqual(env.by('teardown'), [], '沒有收尾');
  assert.ok(layerOf(env), '字幕層還在');
  video.currentTime = 6.5;
  video.dispatch('timeupdate');
  await settle(env);
  assert.deepEqual(env.by('render').pop().data.ids, ['c2'], '字幕照常');
  const got = pvSpy(env);
  for (const t of ['pointerdown', 'pointermove', 'pointerup', 'click', 'dblclick']) assert.ok(!pvPtr(env, t, { path: pvCuePath(env), clientX: 100 }).stopped, t);
  assert.deepEqual(got, ['pointerdown', 'pointermove', 'pointerup', 'click', 'dblclick']);
});

test('Prime Video 字幕可拖曳 8：拖曳的監聽在 window 捕獲階段；收尾（teardown）後全部拿掉；拖曳中字幕層被拿掉 → 取消、不寫入', async () => {
  const secret = 'a8'.repeat(32);
  const env = pvEnv(secret);
  const { video } = await pvShown(env, secret);
  const types = ['pointerdown', 'pointermove', 'pointerup', 'pointercancel', 'lostpointercapture', 'mousedown', 'mouseup', 'click', 'dblclick'];
  const count = () => Object.fromEntries([...types, 'blur'].map((t) => [t, (env.win.listeners[t] || []).length]));
  const before = count();
  for (const t of types) assert.ok((env.win.listeners[t] || []).some((fn) => env.win.capture.get(fn) === true), `${t} 有捕獲階段的監聽`);
  // 拖曳中播放器關掉（字幕層拿掉）
  pvPtr(env, 'pointerdown', { clientX: 600, clientY: 800, path: pvCuePath(env) });
  pvPtr(env, 'pointermove', { clientX: 700, clientY: 400 });
  const host = layerOf(env).host;
  const player = host.parentNode.parentNode;
  player.classList.remove('dv-player-fullscreen');
  await settle(env);
  assert.equal(layerOf(env), null);
  assert.equal(env.gmStore.subPos, undefined, '沒有寫入');
  assert.deepEqual(host.captures, [['set', 1], ['release', 1]]);
  assert.equal(host.style.props.cursor, undefined);
  assert.deepEqual(pvOps(env).filter((d) => d.action === 'pos-cancel'), [{ action: 'pos-cancel', why: 'player-closed' }]);
  assert.ok(!pvPtr(env, 'pointerup', {}).stopped);
  // 收尾
  player.classList.add('dv-player-fullscreen');
  await settle(env);
  Object.defineProperty(video, 'currentTime', { get() { throw new Error('boom'); }, configurable: true });
  video.dispatch('timeupdate');
  await settle(env);
  assert.equal(env.by('teardown')[0].data.reason, 'error');
  const after = count();
  for (const t of types) assert.equal(after[t], before[t] - 1, `${t} 拿掉一個`);
  assert.equal(after.blur, before.blur - 2, 'blur：拖曳控制器的與微調鍵原本的各拿掉一個');
});

test('Prime Video 字幕可拖曳 9：命中檢查——字幕第一次顯示時看字幕框中心點最上面是不是宿主（ours／other），每次掛上字幕層只記一次', async () => {
  const secret = 'a9'.repeat(32);
  const env = pvEnv(secret);
  let calls = 0;
  const { video } = await pvShown(env, secret, { hit: () => { calls++; return layerOf(env).host; } });
  video.currentTime = 6.5;
  video.dispatch('timeupdate');
  await settle(env);
  assert.deepEqual(pvOps(env).filter((d) => d.action === 'pos-hit'), [{ action: 'pos-hit', top: 'ours' }]);
  assert.equal(calls, 1);
  const other = pvEnv(secret);
  await pvShown(other, secret, { hit: () => null });
  assert.deepEqual(pvOps(other).filter((d) => d.action === 'pos-hit'), [{ action: 'pos-hit', top: 'other' }]);
});

test('Prime Video 診斷 pos-area（plans/imt-lite-live-caption-ux.md 包 6）：字幕第一次顯示時記一筆容器、畫面、視窗的寬高與畫面在容器裡的左上（整數），每次掛上字幕層只記一次；只有數字', async () => {
  const secret = 'a6'.repeat(32);
  const env = pvEnv(secret);
  Object.assign(env.win, { innerWidth: 1600, innerHeight: 900 });
  const { video } = await pvShown(env, secret);
  video.currentTime = 6.5;
  video.dispatch('timeupdate');
  await settle(env);
  const areas = env.by('pos-area').map((d) => d.data);
  // 播放器 1600×900、影片 1440×1080 → 畫面 1200×900、左右黑邊 200
  assert.deepEqual(areas, [{ cw: 1600, ch: 900, pw: 1200, ph: 900, vw: 1600, vh: 900, lx: 200, ly: 0 }]);
  for (const [k, v] of Object.entries(areas[0])) assert.equal(typeof v, 'number', k);
  assert.deepEqual(pvOps(env), [], 'layer 事件的 pos-*（拖曳控制器的動作）不受影響');
  // 沒有視窗大小（量不到）→ 記 null，不出錯
  const bare = pvEnv(secret);
  await pvShown(bare, secret);
  const a2 = bare.by('pos-area').map((d) => d.data);
  assert.equal(a2.length, 1);
  assert.equal(a2[0].vw, null);
});

test('Prime Video 字幕可拖曳 R1：renderNow／refresh 時量測丟例外 → 字幕照樣顯示在預設位置、之後照常更新、沒有收尾、pos-error（只有階段名）；同一次掛載不再套用儲存的位置', async () => {
  const secret = 'b1'.repeat(32);
  // render：字幕第一次顯示、量字幕框就丟例外
  const env = pvEnv(secret, { subPos: pvSaved(0.375, 0.4333) });
  reply(env.requests[0], 200, SETTINGS(secret));
  const parts = buildPlayer(env);
  env.clock.runTimers(300);
  parts.player.classList.add('dv-player-fullscreen');
  await settle(env);
  layerOf(env).stack.getBoundingClientRect = () => { throw new Error('measure'); };
  parts.video.paused = false;
  parts.video.dispatch('play');
  nativeNode(env, parts.player);
  await (await env.win.fetch('https://pv-cdn.net/a/b.ttml2')).text();
  await settle(env);
  reply(env.requests.find((r) => r.path === '/translate/subtitles'), 200, { cues: [{ id: 'c1', text: '甲' }, { id: 'c2', text: '乙' }] });
  parts.video.currentTime = 3.5;
  parts.video.dispatch('timeupdate');
  await settle(env);
  assert.ok(layerOf(env).stack.classList.contains('on'), '字幕照樣顯示');
  assert.deepEqual(pvOps(env).filter((d) => d.action === 'pos-error'), [{ action: 'pos-error', where: 'render' }]);
  assert.equal(pvStyle(env).bottom, '90px');
  assert.ok(!pvStyle(env).left && !pvStyle(env).transform, '退回預設位置');
  assert.deepEqual(env.by('teardown'), []);
  delete layerOf(env).stack.getBoundingClientRect;
  layerOf(env).stack.rect = { left: 400, top: 790, width: 400, height: 60 };
  parts.video.currentTime = 6.5;
  parts.video.dispatch('timeupdate');
  await settle(env);
  assert.deepEqual(env.by('render').pop().data.ids, ['c2'], '之後照常更新');
  assert.ok(!pvStyle(env).left, '同一次掛載不再套用儲存的位置');
  assert.ok(!pvPtr(env, 'pointerdown', { path: pvCuePath(env) }).stopped, '這次掛載不能拖');
  pvPtr(env, 'pointerup', {});
  // refresh：已經套用了儲存的位置，之後量測丟例外、版面重算（視窗縮放）
  const env2 = pvEnv(secret, { subPos: pvSaved(0.375, 0.4333) });
  await pvShown(env2, secret);
  assert.equal(pvStyle(env2).left, '400px');
  layerOf(env2).stack.getBoundingClientRect = () => { throw new Error('measure'); };
  for (const fn of [...(env2.win.listeners.resize || [])]) fn({ type: 'resize' });
  await settle(env2);
  assert.deepEqual(pvOps(env2).filter((d) => d.action === 'pos-error'), [{ action: 'pos-error', where: 'refresh' }]);
  assert.deepEqual([pvStyle(env2).left, pvStyle(env2).bottom], ['', '90px']);
  assert.deepEqual(env2.by('teardown'), []);
  assert.deepEqual(env2.by('error'), []);
});

test('Prime Video 字幕可拖曳 R2／R4：右鍵、中鍵、觸控、筆、不受信任的按壓不攔；拖曳中 pointercancel → 回原位、不寫入、下一次點影片照常給播放器', async () => {
  const secret = 'b2'.repeat(32);
  const env = pvEnv(secret, { subPos: pvSaved(0.375, 0.4333) });
  const { video } = await pvShown(env, secret);
  const got = pvSpy(env);
  for (const init of [{ button: 2 }, { button: 1 }, { pointerType: 'touch' }, { pointerType: 'pen' }, { isTrusted: false }]) {
    for (const t of ['pointerdown', 'mousedown', 'pointermove', 'pointerup', 'mouseup', 'contextmenu']) {
      const ev = pvPtr(env, t, { ...init, clientX: 100, clientY: 100, path: pvCuePath(env) });
      assert.ok(!ev.prevented && !ev.stopped, `${JSON.stringify(init)} ${t}`);
    }
  }
  assert.equal(got.length, 30);
  assert.equal(pvStyle(env).left, '400px', '位置不變');
  const before = pvStyle(env);
  const raw = env.gmStore.subPos;
  pvPtr(env, 'pointerdown', { clientX: 400, clientY: 500, path: pvCuePath(env) });
  pvPtr(env, 'pointermove', { clientX: 100, clientY: 100 });
  pvPtr(env, 'pointercancel', {});
  assert.deepEqual(pvStyle(env), before);
  assert.equal(env.gmStore.subPos, raw);
  got.length = 0;
  assert.ok(!pvPtr(env, 'pointerdown', { path: pvVideoPath(env, video) }).stopped);
  assert.ok(!pvPtr(env, 'click', { path: pvVideoPath(env, video) }).stopped);
  assert.deepEqual(got, ['pointerdown', 'click']);
});

test('Prime Video 字幕可拖曳（Codex 審查）：拖曳中廣告開始把字幕區塊藏起來 → 這次拖曳取消：之後的移動、放開、第一次點影片都交給播放器、不寫入；廣告結束字幕回到拖曳前的位置、還能再拖', async () => {
  const norm = (s) => Object.fromEntries(Object.entries(s).map(([k, v]) => [k, v || '']));
  for (const saved of [pvSaved(0.375, 0.4333), undefined]) {
    const secret = 'c1'.repeat(32);
    const env = pvEnv(secret, saved ? { subPos: saved } : {});
    const { player, video } = await pvShown(env, secret);
    const before = norm(pvStyle(env));
    pvPtr(env, 'pointerdown', { clientX: 600, clientY: 800, path: pvCuePath(env) });
    pvPtr(env, 'pointermove', { clientX: 300, clientY: 300 });
    assert.notDeepEqual(norm(pvStyle(env)), before);
    const ad = addAd(env, player);
    await settle(env);
    assert.ok(!layerOf(env).stack.classList.contains('on'), '前提：廣告中字幕區塊藏起來');
    const got = pvSpy(env);
    assert.ok(!pvPtr(env, 'pointermove', { clientX: 250, clientY: 250 }).stopped, '拖曳已取消：移動交給播放器');
    assert.ok(!pvPtr(env, 'pointerup', { clientX: 250, clientY: 250 }).stopped, '放開交給播放器');
    const click = pvPtr(env, 'click', { path: pvVideoPath(env, video) });
    assert.ok(!click.stopped && !click.prevented, '廣告開始後第一次點影片照常給播放器');
    assert.deepEqual(got, ['pointermove', 'pointerup', 'click']);
    assert.equal(env.gmStore.subPos, saved, '不寫入：儲存的位置維持拖曳前的值');
    assert.deepEqual(pvOps(env).filter((d) => d.action === 'pos-cancel'), [{ action: 'pos-cancel', why: 'hidden' }]);
    assert.equal(pvOps(env).filter((d) => d.action === 'pos-moved').length, 0);
    ad.remove();
    await settle(env);
    video.currentTime = 3.6;
    video.dispatch('timeupdate');
    await settle(env);
    assert.ok(layerOf(env).stack.classList.contains('on'), '前提：廣告結束字幕再出現');
    assert.deepEqual(norm(pvStyle(env)), before, '位置是拖曳前的（有存值用存值、沒有用預設）');
    pvDrag(env, [600, 800], [700, 700]);
    assert.ok(pvStored(env), '還能再拖');
    assert.equal(pvOps(env).filter((d) => d.action === 'pos-moved').length, 1);
  }
});

// ---- Claude Code 沒裝／沒登入（plans/yakuru-claude-onboarding.md 步驟 3）：字幕 ----
async function primeTranslating() {
  const secret = 'b'.repeat(64);
  const env = makeEnv({
    href: 'https://www.primevideo.com/detail/xyz',
    pageFetch: async () => new Response(SAMPLE, { status: 200 }),
    gmStore: { serverOrigin: 'http://127.0.0.1:9123', token: secret, uiLang: 'zh-TW' },
  });
  reply(env.requests[0], 200, SETTINGS(secret, { general: { uiLang: 'zh-TW' } }));
  const { player, video } = buildPlayer(env);
  env.clock.runTimers(300);
  player.classList.add('dv-player-fullscreen');
  await settle(env);
  video.paused = false;
  video.dispatch('playing');
  await (await env.win.fetch('https://h.example/x.ttml2')).text();
  await settle(env);
  return env;
}

test('0.15.61 字幕：回應帶 fallback:plamo（Claude Code 無法使用、暫時用本機模型）→ 譯文照用、提示一次；CLAUDE_NOT_LOGGED_IN → 停止並提示原因', async () => {
  const env = await primeTranslating();
  const subs = () => env.requests.filter((r) => r.path === '/translate/subtitles');
  for (let i = 0; i < 10 && subs().some((r) => !r.replied); i++) {
    for (const r of subs().filter((x) => !x.replied)) { r.replied = true; reply(r, 200, { ...okBody(r), fallback: 'plamo' }); }
    await settle(env);
  }
  assert.ok(subs().length >= 1);
  assert.equal(env.by('toast').filter((d) => d.data.key === 'fallbackPlamo').length, 1, '同一工作階段只提示一次');

  const bad = await primeTranslating();
  const r0 = bad.requests.filter((r) => r.path === '/translate/subtitles')[0];
  reply(r0, 503, { error: { code: 'CLAUDE_NOT_LOGGED_IN', message: 'x' } });
  await settle(bad);
  const st = bad.by('sched-status').pop().data;
  assert.equal(st.state, 'stopped');
  assert.equal(st.stopReason, 'claudeLogin');
  assert.equal(bad.by('toast').filter((d) => d.data.key === 'claudeNotLoggedIn').length, 1);
});

// ---- 字幕開始時提示用哪個引擎（plans/yakuru-engine-hint.md）：Prime Video 左上角狀態標籤 ----
async function primeEngineEnv(uiLang = 'zh-TW', { ttml = SAMPLE } = {}) {
  const secret = 'e'.repeat(64);
  const env = makeEnv({
    href: 'https://www.primevideo.com/detail/xyz',
    pageFetch: async (input) => new Response(urlOf(input).includes('/b.ttml2') ? SAMPLE_B : ttml, { status: 200 }),
    gmStore: { serverOrigin: 'http://127.0.0.1:9123', token: secret, uiLang },
  });
  reply(env.requests[0], 200, SETTINGS(secret, { general: { uiLang } }));
  const parts = buildPlayer(env);
  env.clock.runTimers(300);
  parts.player.classList.add('dv-player-fullscreen');
  await settle(env);
  parts.video.paused = false;
  parts.video.dispatch('playing');
  await (await env.win.fetch('https://h.example/x.ttml2')).text();
  await settle(env);
  return { env, ...parts };
}
const openSubs = (env) => env.requests.filter((r) => r.path === '/translate/subtitles' && !r.aborted && !r.replied);
// 把還沒回的字幕請求都回掉（extra 併進回應）
async function replySubs(env, extra = {}) {
  for (let i = 0; i < 10 && openSubs(env).length; i++) {
    for (const r of openSubs(env)) { r.replied = true; reply(r, 200, { ...okBody(r), ...extra }); }
    await settle(env);
  }
}
const engineHints = (env) => env.by('status').filter((d) => d.data.key === 'engHintSubs').length;

test('0.15.63 引擎提示（Prime）：回應帶 engine:google → 目前段翻好後左上角「字幕：Google 翻譯」，5 秒後收起；之後的回應不再出現', async () => {
  const { env } = await primeEngineEnv('zh-TW');
  assert.equal(statusOf(env), '翻譯中 0/1');
  await replySubs(env, { engine: 'google' });
  assert.equal(statusOf(env), '字幕：Google 翻譯');
  assert.deepEqual(env.by('engine-hint').map((d) => d.data.engine), ['google']);
  env.clock.runTimers(5000);
  await settle(env);
  assert.equal(statusOf(env), '');
  assert.equal(engineHints(env), 1);
  // 同一條字幕軌之後的回應（再送一次同一段）不再提示
  await replySubs(env, { engine: 'google' });
  assert.equal(statusOf(env), '');
  assert.equal(env.by('engine-hint').length, 1);
  assert.deepEqual(env.by('error'), []);
});

test('0.15.63 引擎提示（Prime）：三語與各引擎的文字', async () => {
  for (const [lang, engine, want] of [
    ['en', 'google', 'Subtitles: Google Translate'],
    ['ja', 'google', '字幕翻訳：Google 翻訳'],
    ['zh-TW', 'sonnet', '字幕：Claude（Sonnet）'],
    ['en', 'haiku', 'Subtitles: Claude (Haiku)'],
    ['ja', 'opus', '字幕翻訳：Claude Opus'],
    ['zh-TW', 'plamo', '字幕：本機模型（PLaMo）'],
    ['en', 'plamo', 'Subtitles: local model (PLaMo)'],
    ['ja', 'plamo', '字幕翻訳：ローカルモデル（PLaMo）'],
  ]) {
    const { env } = await primeEngineEnv(lang);
    await replySubs(env, { engine });
    assert.equal(statusOf(env), want, `${lang} ${engine}`);
  }
});

test('0.15.63 引擎提示（Prime）：回應帶 fallback:plamo（暫時改用別的引擎）→ 只有既有的備援提示，左上角沒有引擎提示；沒有 engine 或不認得的值 → 不提示', async () => {
  const { env } = await primeEngineEnv('zh-TW');
  await replySubs(env, { fallback: 'plamo', engine: 'plamo' });
  assert.equal(statusOf(env), '');
  assert.equal(engineHints(env), 0);
  assert.equal(env.by('toast').filter((d) => d.data.key === 'fallbackPlamo').length, 1);
  for (const extra of [{}, { engine: 'gpt' }, { engine: 1 }]) {
    const e = (await primeEngineEnv('zh-TW')).env;
    await replySubs(e, extra);
    assert.equal(statusOf(e), '', JSON.stringify(extra));
    assert.equal(engineHints(e), 0);
  }
});

test('0.15.63 引擎提示（Prime）：換字幕軌（新工作階段）→ 再提示一次（用新回應的引擎）', async () => {
  const { env } = await primeEngineEnv('en');
  await replySubs(env, { engine: 'google' });
  assert.equal(statusOf(env), 'Subtitles: Google Translate');
  env.clock.runTimers(5000);
  await settle(env);
  assert.equal(statusOf(env), '');
  await (await env.win.fetch('https://h.example/b.ttml2')).text();
  await settle(env);
  assert.equal(env.by('generation').pop().data.reason, 'new-track');
  await replySubs(env, { engine: 'sonnet' });
  assert.equal(statusOf(env), 'Subtitles: Claude (Sonnet)');
  assert.equal(env.by('engine-hint').length, 2);
});

test('0.15.63 引擎提示（Prime，號碼牌）：首幾句小段先回（帶 engine）也算；目前段還沒翻好時標籤照舊「翻譯中」、不開始計時；完整段回來後才出現、再 5 秒收起', async () => {
  const secret = '2c'.repeat(32);
  const { env } = await openFirstLines(secret, { at: 0.5 });
  const ts = env.tickets;
  const tS = smallTicket(ts);
  const t0 = fullTicket(ts, 'c1');
  ts.jobs.get(tS).extra = { engine: 'haiku' };
  finishWith(ts, tS, '先');
  await settle(env);
  assert.equal(statusOf(env), 'Translating 0/3', '被「翻譯中」擋住');
  assert.equal(env.by('engine-hint').length, 0, '還沒顯示：不計時');
  finishWith(ts, t0, '全');   // 完整段沒帶 engine：用小段記下的
  await settle(env);
  assert.equal(statusOf(env), 'Subtitles: Claude (Haiku)');
  assert.equal(env.by('engine-hint').length, 1);
  env.clock.runTimers(5000);
  await settle(env);
  assert.notEqual(statusOf(env), 'Subtitles: Claude (Haiku)');
  assert.deepEqual(ts.invalid, []);
});
