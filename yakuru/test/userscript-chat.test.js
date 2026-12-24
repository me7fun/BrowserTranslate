'use strict';
// YouTube 聊天室翻譯的腳本端（plans/yakuru-youtube-chat.md）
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
const YT = 'https://www.youtube.com';
const CHAT = '/translate/chat';
const ROW_H = 20;
const TR_H = 16;
const VIEW_H = 100;

function makeDom() {
  let hook = () => {};
  class Node {
    constructor(type) { this.nodeType = type; this.parentNode = null; this.childNodes = []; }
    get nextSibling() { const p = this.parentNode; return p ? p.childNodes[p.childNodes.indexOf(this) + 1] || null : null; }
    get isConnected() { for (let n = this; n; n = n.parentNode) if (n === html) return true; return false; }
    remove() { if (this.parentNode) this.parentNode.removeChild(this); }
  }
  class Text extends Node {
    constructor(v) { super(3); this.v = String(v); }
    get nodeValue() { return this.v; }
    set nodeValue(v) { this.v = String(v); hook({ type: 'characterData', target: this, addedNodes: [], removedNodes: [] }); }
    get textContent() { return this.v; }
  }
  class El extends Node {
    constructor(tag) {
      super(1);
      this.tagName = tag.toUpperCase();
      this.attrs = {};
      this.css = {};
      const props = {};
      this.style = {
        props,
        setProperty: (k, v) => { props[k] = String(v); },
        get height() { return props.height || ''; },
        set height(v) { props.height = String(v); },
      };
      this.listeners = {};
    }
    get id() { return this.attrs.id || ''; }
    set id(v) { this.setAttribute('id', v); }
    get classList() { const set = (this.attrs.class || '').split(/\s+/); return { contains: (c) => set.includes(c) }; }
    get children() { return this.childNodes.filter((n) => n.nodeType === 1); }
    getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
    hasAttribute(k) { return k in this.attrs; }
    setAttribute(k, v) { this.attrs[k] = String(v); hook({ type: 'attributes', attributeName: k, target: this, addedNodes: [], removedNodes: [] }); }
    removeAttribute(k) { delete this.attrs[k]; hook({ type: 'attributes', attributeName: k, target: this, addedNodes: [], removedNodes: [] }); }
    insertBefore(c, ref) {
      if (c.parentNode) c.parentNode.removeChild(c);
      const i = ref ? this.childNodes.indexOf(ref) : -1;
      if (i < 0) this.childNodes.push(c); else this.childNodes.splice(i, 0, c);
      c.parentNode = this;
      hook({ type: 'childList', target: this, addedNodes: [c], removedNodes: [] });
      return c;
    }
    appendChild(c) { return this.insertBefore(c, null); }
    removeChild(c) {
      this.childNodes.splice(this.childNodes.indexOf(c), 1);
      c.parentNode = null;
      hook({ type: 'childList', target: this, addedNodes: [], removedNodes: [c] });
      return c;
    }
    get textContent() { return this.childNodes.map((c) => c.textContent).join(''); }
    set textContent(v) {
      for (const c of [...this.childNodes]) this.removeChild(c);
      if (v !== '') this.appendChild(new Text(v));
    }
    * descendants() { for (const c of this.children) { yield c; yield* c.descendants(); } }
    matches(sel) {
      const m = /^([\w-]+)?(?:#([\w-]+))?((?:\.[\w-]+)*)(?:\[([\w-]+)(?:="([^"]*)")?\])?$/.exec(sel);
      if (!m) throw new Error(`假 DOM 不支援：${sel}`);
      return (!m[1] || this.tagName === m[1].toUpperCase()) && (!m[2] || this.id === m[2])
        && m[3].split('.').filter(Boolean).every((c) => this.classList.contains(c))
        && (!m[4] || (this.hasAttribute(m[4]) && (m[5] === undefined || this.getAttribute(m[4]) === m[5])));
    }
    querySelectorAll(sel) { return [...this.descendants()].filter((e) => e.matches(sel)); }
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
    addEventListener(t, fn) { (this.listeners[t] = this.listeners[t] || []).push(fn); }
    removeEventListener(t, fn) { this.listeners[t] = (this.listeners[t] || []).filter((f) => f !== fn); }
    getBoundingClientRect() { return { top: 0, bottom: 0, left: 0, right: 0, width: 0, height: 0 }; }
    get offsetHeight() { return 0; }
  }
  const html = new El('html');
  const h = (tag, attrs, ...kids) => {
    const e = new El(tag);
    Object.assign(e.attrs, attrs || {});
    for (const k of kids) e.appendChild(typeof k === 'string' ? new Text(k) : k);
    return e;
  };
  const body = new El('body');
  html.appendChild(new El('head'));
  html.appendChild(body);
  return { html, body, h, Text, El, setHook: (fn) => { hook = fn; } };
}

function layout(root, items, offset, scroller) {
  const hidden = (r) => !!r.querySelector('[data-imt-chat-src]') && root.querySelectorAll('style').some((s) => s.textContent.includes('data-imt-chat-src'));
  const rowH = (r) => (r.collapsed ? 0 : ROW_H + (r.querySelector('[data-imt-tr="chat"]') && !hidden(r) ? TR_H : 0));
  const total = () => items.children.reduce((a, r) => a + rowH(r), 0);
  const offH = () => (offset.style.props.height ? parseFloat(offset.style.props.height) : 0);
  let top = 0;
  const max = () => Math.max(0, offH() - VIEW_H);
  Object.defineProperties(items, { offsetHeight: { get: total } });
  Object.defineProperties(scroller, {
    clientHeight: { get: () => VIEW_H },
    scrollHeight: { get: () => Math.max(VIEW_H, offH()) },
    scrollTop: { get: () => Math.min(top, max()), set: (v) => { top = Math.min(Math.max(0, v), max()); } },
  });
  scroller.getBoundingClientRect = () => ({ top: 0, bottom: VIEW_H, height: VIEW_H });
  const rectOf = (row) => {
    let y = offH() - total() - scroller.scrollTop;
    for (const r of items.children) { if (r === row) break; y += rowH(r); }
    return { top: y, bottom: y + rowH(row), height: rowH(row) };
  };
  return { rectOf, total, relayout: () => { offset.style.props.height = `${total()}px`; } };
}

const SETTINGS = (chat = { enabled: true, engine: 'google' }, general = {}) => ({
  general: { targetLang: 'zh-TW', uiLang: 'en', displayMode: 'dual', disabledSites: [], ...general },
  ...(chat ? { chat } : {}),
});
const cacheOf = (...a) => JSON.stringify(us.settingsCacheFrom(SETTINGS(...a)));

const flush = async () => { for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r)); };

function makeEnv({ rows = [], cache = cacheOf(), store = {}, href = `${YT}/live_chat?v=x`, topOrigin = YT, nested = false, noScroller = false, hidden = false, size = [300, 600], build } = {}) {
  const dom = makeDom();
  const { h } = dom;
  const env = { dom, requests: [], mos: [], ios: [], logs: [], timers: new Map(), now: Date.now() };
  const gm = { serverOrigin: ORIGIN, token: SECRET, uiLang: 'en', ...(cache === null ? {} : { settingsCache: cache }), ...store };
  env.gm = gm;
  let rowSeq = 0;
  env.row = (msg, { id = `row${++rowSeq}`, tag = 'yt-live-chat-text-message-renderer', author = 'Alice' } = {}) => {
    const parts = Array.isArray(msg) ? msg : [msg];
    const row = h(tag, { id }, h('div', { id: 'content' }, h('yt-live-chat-author-chip', {}, h('span', { id: 'author-name' }, author)), h('span', { id: 'message' }, ...parts)));
    if (env.geo) row.getBoundingClientRect = () => env.geo.rectOf(row);
    return row;
  };
  env.emoji = () => h('img', { alt: ':smile:' });
  const items = h('div', { id: 'items', class: 'style-scope yt-live-chat-item-list-renderer' });
  const offset = h('div', { id: noScroller ? 'x1' : 'item-offset' }, items);
  const scroller = h('div', { id: noScroller ? 'x2' : 'item-scroller' }, offset);
  dom.body.appendChild(scroller);
  env.items = items;
  env.scroller = scroller;
  env.offset = offset;
  env.geo = layout(dom.html, items, offset, scroller);
  env.add = (msg, o) => { const r = env.row(msg, o); items.appendChild(r); return r; };
  env.rows = rows.map((m) => env.add(m));
  env.geo.relayout();
  scroller.scrollTop = 1e9;
  if (build) build(env);

  const u = new URL(href);
  const loc = { href, origin: u.origin, protocol: u.protocol, hostname: u.hostname, pathname: u.pathname, search: u.search, ancestorOrigins: [topOrigin] };
  const doc = {
    nodeType: 9, documentElement: dom.html, body: dom.body, head: dom.html.children[0], readyState: 'complete', hidden, listeners: {}, activeElement: dom.body,
    get visibilityState() { return this.hidden ? 'hidden' : 'visible'; },
    createElement: (t) => new dom.El(t), createTextNode: (v) => new dom.Text(v),
    getElementById: (id) => dom.html.querySelector(`#${id}`), querySelector: (s) => dom.html.querySelector(s), querySelectorAll: (s) => dom.html.querySelectorAll(s),
    addEventListener(t, fn) { (this.listeners[t] = this.listeners[t] || []).push(fn); },
    removeEventListener(t, fn) { this.listeners[t] = (this.listeners[t] || []).filter((f) => f !== fn); },
  };
  env.doc = doc;
  const win = { listeners: {}, innerWidth: size[0], innerHeight: size[1], length: 0 };
  win.addEventListener = doc.addEventListener;
  win.removeEventListener = doc.removeEventListener;
  win.self = win;
  win.top = { innerWidth: 1600, innerHeight: 900, postMessage: () => {}, document: { documentElement: { getAttribute: () => null } } };
  Object.defineProperty(win.top, 'location', { get: () => { if (topOrigin !== loc.origin) throw new Error('cross-origin'); return { origin: topOrigin }; } });
  win.parent = nested ? { postMessage: () => {} } : win.top;

  const inside = (n, root) => { for (; n; n = n.parentNode) if (n === root) return true; return false; };
  class MO {
    constructor(cb) { this.cb = cb; this.targets = []; this.pending = []; env.mos.push(this); }
    observe(target, opts) { this.targets.push({ target, opts }); }
    disconnect() { this.targets = []; this.pending = []; }
    takeRecords() { return this.pending.splice(0); }
  }
  dom.setHook((rec) => {
    for (const o of env.mos) {
      const hit = o.targets.some(({ target, opts }) => (rec.target === target || (opts.subtree && inside(rec.target, target)))
        && (rec.type !== 'childList' || opts.childList) && (rec.type !== 'characterData' || opts.characterData)
        && (rec.type !== 'attributes' || (opts.attributes && (!opts.attributeFilter || opts.attributeFilter.includes(rec.attributeName)))));
      if (!hit) continue;
      o.pending.push(rec);
      if (o.pending.length === 1) queueMicrotask(() => { if (o.pending.length) o.cb(o.pending.splice(0)); });
    }
  });
  class IO {
    constructor(cb) { this.cb = cb; this.els = new Set(); env.ios.push(this); }
    observe(el) { this.els.add(el); }
    unobserve(el) { this.els.delete(el); }
    disconnect() { this.els.clear(); }
  }
  let timerId = 0;
  const ctx = {
    Date: class extends Date { static now() { return env.now; } },
    console: { info: (...a) => env.logs.push(a), log() {}, warn() {}, error() {} },
    performance, URL, TextEncoder, TextDecoder, Response, queueMicrotask, crypto: globalThis.crypto,
    setTimeout: (fn, ms) => { env.timers.set(++timerId, { fn, ms: Number(ms) || 0 }); return timerId; },
    clearTimeout: (id) => { env.timers.delete(id); },
    requestAnimationFrame: () => 0, cancelAnimationFrame() {},
    MutationObserver: MO, IntersectionObserver: IO, ResizeObserver: class { observe() {} disconnect() {} },
    getComputedStyle: (el) => ({ color: el.css.color || 'rgb(1, 2, 3)', display: 'block', visibility: 'visible' }),
    location: loc, navigator: { language: 'zh-TW' }, document: doc, window: win,
  };
  vm.createContext(ctx);
  const params = ['GM_xmlhttpRequest', 'GM_getValue', 'GM_setValue', 'GM_registerMenuCommand', 'GM_info', 'unsafeWindow', '__IMT_LOADER__'];
  const run = vm.runInContext(`(function (${params.join(',')}) {\n${SOURCE}\n})`, ctx);
  run((opts) => {
    const rec = { opts, path: new URL(opts.url).pathname, url: opts.url, body: opts.data ? JSON.parse(opts.data) : undefined, aborted: false, replied: false };
    env.requests.push(rec);
    return { abort: () => { rec.aborted = true; if (opts.onabort) opts.onabort({}); } };
  }, (k, d) => (k in gm ? gm[k] : d), (k, v) => { gm[k] = v; }, () => {}, undefined, win, undefined);

  env.chats = () => env.requests.filter((r) => r.path === CHAT);
  env.live = () => env.chats().filter((r) => !r.aborted && !r.replied);
  env.see = async (...list) => { for (const io of env.ios) { const e = list.filter((x) => io.els.has(x)).map((target) => ({ target, isIntersecting: true })); if (e.length) io.cb(e); } await flush(); };
  env.unsee = async (...list) => { for (const io of env.ios) { const e = list.filter((x) => io.els.has(x)).map((target) => ({ target, isIntersecting: false })); if (e.length) io.cb(e); } await flush(); };
  env.reply = async (rec, status = 200, json = { items: rec.body.items.map((it) => ({ id: it.id, text: `譯:${it.text}` })) }) => {
    rec.replied = true;
    rec.opts.onload({ status, responseText: JSON.stringify(json), responseHeaders: '' });
    await flush();
  };
  env.tick = async (ms = Infinity) => { for (const [id, x] of [...env.timers]) if (x.ms <= ms) { env.timers.delete(id); x.fn(); } await flush(); };
  env.visible = async (on) => { doc.hidden = !on; for (const fn of doc.listeners.visibilitychange || []) fn({ type: 'visibilitychange' }); await flush(); };
  env.waits = () => [...env.timers.values()].filter((x) => x.fn.name !== 'check').map((x) => x.ms);
  env.reads = () => env.requests.filter((r) => r.path === '/api/settings');
  env.notify = async ({ source = win.top, origin = YT, data = us.frameMsg('ping') } = {}) => { for (const fn of win.listeners.message || []) fn({ type: 'message', source, origin, data }); await flush(); };
  env.sent = (rec) => rec.body.items.map((i) => i.text);
  return env;
}
const msgOf = (row) => row.querySelector('#message');
const trOf = (row) => { const n = msgOf(row).nextSibling; return n && n.getAttribute('data-imt-tr') === 'chat' ? n.textContent : null; };
const allTr = (env) => env.dom.html.querySelectorAll('[data-imt-tr="chat"]').length;

// ---------------------------------------------------------------------------

test('isChatPath：只有 www.youtube.com 的 /live_chat、/live_chat_replay 完全相符', () => {
  for (const p of ['/live_chat', '/live_chat_replay']) assert.equal(us.isChatPath('www.youtube.com', p), true, p);
  for (const [host, p] of [['www.youtube.com', '/live_chat/'], ['www.youtube.com', '/live_chatx'], ['www.youtube.com', '/watch'], ['www.youtube.com', '/x/live_chat'],
    ['www.youtube.com', '/LIVE_CHAT'], ['m.youtube.com', '/live_chat'], ['youtube.com', '/live_chat'], ['studio.youtube.com', '/live_chat'],
    ['www.youtube.com.evil.example', '/live_chat'], ['evil.example', '/live_chat'], [undefined, undefined]]) {
    assert.equal(us.isChatPath(host, p), false, `${host}${p}`);
  }
});

test('文字規則 chatTextPlan：要送的（空白、零寬字、開頭 @提及、句尾 w）', () => {
  const plan = (s, lang = 'zh-TW') => us.chatTextPlan(s, lang);
  assert.deepEqual(plan('Hello there'), { text: 'Hello there', tail: '' });
  assert.deepEqual(plan('\u200b Hello \n\u200b there\ufeff '), { text: 'Hello there', tail: '' });
  assert.deepEqual(plan('@bob-1 hello'), { text: 'hello', tail: '' });
  assert.deepEqual(plan('@bob, @ann_2 hello @bob'), { text: 'hello @bob', tail: '' });
  assert.deepEqual(plan('すごいwww'), { text: 'すごい', tail: 'www' });
  assert.deepEqual(plan('すごいｗｗｗ'), { text: 'すごい', tail: 'ｗｗｗ' });
  assert.deepEqual(plan('すごい www'), { text: 'すごい', tail: ' www' });
  assert.deepEqual(plan('new'), { text: 'new', tail: '' });
  assert.deepEqual(plan('awww'), { text: 'awww', tail: '' }, '前面是英文字母');
  assert.deepEqual(plan('www すごい'), { text: 'www すごい', tail: '' }, '不在句尾');
  assert.deepEqual(plan('草生える'), { text: '草生える', tail: '' });
  assert.deepEqual(plan('see https://a.example/x'), { text: 'see https://a.example/x', tail: '' });
  assert.deepEqual(plan('你好', 'en'), { text: '你好', tail: '' });
});

test('文字規則 chatTextPlan：不送的', () => {
  for (const s of ['', '   ', '\u200b', '@bob', '@bob @ann', '888', '!!!', '？？', '😂😂', '👨\u200d👩\u200d👧', '❤️ 100', 'https://a.example/x', 'www.example.com/a',
    'https://a.example https://b.example', 'w', 'www', 'ｗｗｗｗ', '草', '草草草', '草www', 'w ｗ', '你好嗎', '你好www', '！！www']) {
    assert.equal(us.chatTextPlan(s, 'zh-TW'), null, JSON.stringify(s));
  }
  assert.equal(us.chatTextPlan('hello there', 'en'), null, '已是目標語言');
  assert.equal(us.chatTextPlan(undefined, 'zh-TW'), null);
});

test('設定快取：settingsCacheFrom 帶 chat 區塊；沒有區塊 → known=false 當成關；壞引擎當 google；enabled 只認 true', () => {
  const view = (s) => us.chatCacheView(JSON.stringify(us.settingsCacheFrom(s)));
  assert.deepEqual(us.settingsCacheFrom(SETTINGS()).chat, { enabled: true, engine: 'google', display: 'follow' });
  assert.equal(us.settingsCacheFrom({ general: {} }).chat, null);
  assert.deepEqual(view(SETTINGS({ enabled: true, engine: 'plamo' }, { targetLang: 'ja', disabledSites: ['a.com'] })), { known: true, enabled: true, engine: 'plamo', display: 'follow', mode: 'dual', targetLang: 'ja', disabledSites: ['a.com'] });
  assert.deepEqual(view(SETTINGS(null)), { known: false, enabled: false, engine: 'google', display: 'follow', mode: 'dual', targetLang: 'zh-TW', disabledSites: [] });
  assert.equal(us.chatCacheView('').known, false);
  assert.equal(view(SETTINGS({ enabled: 'yes', engine: 'haiku' })).enabled, false);
  assert.equal(view(SETTINGS({ enabled: true, engine: 'haiku' })).engine, 'google');
});

test('退避：2、4、8…最多 60 秒', () => {
  assert.deepEqual([1, 2, 3, 4, 5, 6, 7, 50].map(us.chatBackoffMs), [2000, 4000, 8000, 16000, 32000, 60000, 60000, 60000]);
});

// ---------------------------------------------------------------------------

test('啟動：聊天室小框直接啟動；觀看頁的其他小框、父層不是最上層、跨源最上層都照舊睡著（不讀設定、不觀察、不連線）', async () => {
  const on = makeEnv({ rows: ['Hello there'] });
  assert.equal(on.ios.length, 1);
  await on.see(...on.rows);
  assert.equal(on.live().length, 1);
  assert.equal(makeEnv({ href: `${YT}/live_chat_replay?c=1` }).ios.length, 1);
  for (const [label, o] of [['其他路徑', { href: `${YT}/embed/x` }], ['不是最上層的直接子框', { nested: true }], ['最上層不同源', { topOrigin: 'https://blog.example' }]]) {
    const e = makeEnv({ rows: ['Hello there'], ...o });
    await flush();
    assert.deepEqual([e.ios.length, e.mos.length, e.requests.length], [0, 0, 0], label);
  }
});

test('只送看得到的留言：文字節點＋表情換空白，人名不送；譯文插在 #message 後面、原文與表情不動；字色跟留言一樣', async () => {
  const e = makeEnv({ rows: ['Hello there', 'Second one'] });
  const r = e.add(['Nice', e.emoji(), 'play']);
  await flush();
  assert.equal(e.chats().length, 0, '還沒看到');
  await e.see(r);
  assert.deepEqual(e.live()[0].body, { items: [{ id: '0', text: 'Nice play' }], targetLang: 'zh-TW' });
  assert.ok(!JSON.stringify(e.live()[0].body).includes('Alice'));
  assert.equal(e.live()[0].opts.headers['X-Token'], SECRET);
  assert.match(e.live()[0].url, /[?&]_r=/, '走 makeParallelXhr');
  msgOf(r).css.color = 'rgb(9, 9, 9)';
  await e.reply(e.live()[0]);
  assert.equal(trOf(r), '譯:Nice play');
  assert.equal(msgOf(r).childNodes.length, 3);
  assert.equal(msgOf(r).nextSibling.style.props.color, 'rgb(9, 9, 9)');
  assert.equal(allTr(e), 1);
  assert.ok(!JSON.stringify(e.logs).includes('Nice'), '診斷不印留言');
  assert.ok(!JSON.stringify(e.logs).includes(SECRET));
});

test('在途最多 1 批、每批最多 20 則、新的先翻；這批回來才送下一批', async () => {
  const e = makeEnv({ rows: Array.from({ length: 30 }, (_, i) => `Message number ${i}`) });
  await e.see(...e.rows);
  assert.equal(e.live().length, 1);
  assert.deepEqual(e.sent(e.live()[0]), Array.from({ length: 20 }, (_, i) => `Message number ${29 - i}`));
  const late = e.add('Newest message');
  await flush();
  await e.see(late);
  assert.equal(e.live().length, 1, '還在途就不送');
  await e.reply(e.live()[0]);
  assert.equal(e.live().length, 1);
  assert.equal(e.sent(e.live()[0])[0], 'Newest message');
  assert.equal(e.sent(e.live()[0]).length, 11);
  await e.reply(e.live()[0]);
  assert.equal(allTr(e), 31);
  assert.equal(e.live().length, 0);
});

test('佇列：離開可視範圍、被移除、被刪除的不送；回來時內容換了、元素被重用、列被刪除或移除都不插', async () => {
  const e = makeEnv({ rows: ['First message', 'Goes away', 'Gets removed', 'Gets deleted'] });
  const [first, away, removed, deleted] = e.rows;
  await e.see(first);
  await e.see(away, removed, deleted);
  await e.unsee(away);
  removed.remove();
  deleted.setAttribute('is-deleted', '');
  await flush();
  await e.reply(e.live()[0]);
  assert.equal(trOf(first), '譯:First message');
  assert.equal(e.chats().length, 1, '佇列空了');

  const swap = e.add('Old text here');
  const reuse = e.add('Reused text');
  const gone = e.add('Deleted while waiting');
  const out = e.add('Removed while waiting');
  await flush();
  await e.see(swap, reuse, gone, out);
  const req = e.live()[0];
  assert.equal(req.body.items.length, 4);
  msgOf(swap).childNodes[0].nodeValue = 'Brand new text';
  reuse.setAttribute('id', 'another');
  msgOf(reuse).textContent = 'Other content';
  gone.setAttribute('is-deleted', '');
  out.remove();
  await flush();
  await e.reply(req);
  for (const r of [swap, reuse, gone, out]) assert.equal(trOf(r), null);
  assert.deepEqual(e.sent(e.live()[0]).sort(), ['Brand new text', 'Other content']);
  await e.reply(e.live()[0]);
  assert.equal(trOf(swap), '譯:Brand new text');
  assert.equal(trOf(reuse), '譯:Other content');
});

test('翻完之後：元素被重用換成別則 → 拿掉舊譯文重翻；被刪除 → 譯文立刻消失；同一列只會有一個譯文', async () => {
  const e = makeEnv({ rows: ['Hello there', 'Bye now'] });
  await e.see(...e.rows);
  await e.reply(e.live()[0]);
  assert.equal(allTr(e), 2);
  e.rows[0].setAttribute('id', 'zzz');
  msgOf(e.rows[0]).textContent = 'Something else';
  e.rows[1].setAttribute('is-deleted', '');
  await flush();
  assert.equal(allTr(e), 0);
  await e.reply(e.live()[0]);
  assert.equal(trOf(e.rows[0]), '譯:Something else');
  assert.equal(allTr(e), 1);
});

test('整批換列（重播跳轉）：移除的不再觀察，新的一列照常；清單整個換掉也接得上', async () => {
  const e = makeEnv({ rows: ['One message', 'Two message'] });
  await e.see(...e.rows);
  await e.reply(e.live()[0]);
  for (const r of [...e.rows]) r.remove();
  const n = e.add('After the jump');
  await flush();
  assert.deepEqual([...e.ios.at(-1).els], [n]);
  await e.see(n);
  await e.reply(e.live()[0]);
  assert.equal(trOf(n), '譯:After the jump');

  const other = e.dom.h('div', { id: 'items', class: 'yt-live-chat-item-list-renderer' });
  const r2 = e.row('In the new list');
  other.appendChild(r2);
  e.items.remove();
  e.offset.appendChild(other);
  await flush();
  await e.see(r2);
  assert.deepEqual(e.sent(e.live()[0]), ['In the new list']);
});

test('同一句：同批只送一次、之後用頁內記憶不重送；譯文與原文相同、退回原文的不插也不重送；系統公告不翻', async () => {
  const e = makeEnv({ rows: ['Same words', 'Same words', 'Nintendo', 'Broken one'] });
  const notice = e.add('Welcome to live chat', { tag: 'yt-live-chat-viewer-engagement-message-renderer' });
  await flush();
  await e.see(...e.rows, notice);
  const req = e.live()[0];
  assert.deepEqual(e.sent(req).sort(), ['Broken one', 'Nintendo', 'Same words']);
  await e.reply(req, 200, { items: req.body.items.map((it) => (it.text === 'Same words' ? { id: it.id, text: '同一句' } : { id: it.id, text: it.text, ...(it.text === 'Broken one' ? { fallback: true } : {}) })) });
  assert.deepEqual(e.rows.map(trOf), ['同一句', '同一句', null, null]);
  const more = [e.add('Same words'), e.add('Nintendo'), e.add('Broken one'), e.add('Same wordswww')];
  await flush();
  await e.see(...more);
  assert.equal(trOf(more[0]), '同一句');
  assert.equal(e.chats().length, 1 + (us.chatTextPlan('Same wordswww', 'zh-TW').text === 'Same words' ? 0 : 1));
});

test('句尾的 w 拿掉再送、譯文後面照原樣接回', async () => {
  const e = makeEnv({ rows: ['すごいｗｗｗ'] });
  await e.see(...e.rows);
  assert.deepEqual(e.sent(e.live()[0]), ['すごい']);
  await e.reply(e.live()[0], 200, { items: [{ id: '0', text: '好厲害' }] });
  assert.equal(trOf(e.rows[0]), '好厲害ｗｗｗ');
});

test('頁內記憶最多 500 句：最舊的被擠掉後要重送，最近的不用', async () => {
  const e = makeEnv();
  const send = async (text) => {
    const r = e.add(text);
    await flush();
    await e.see(r);
    const live = e.live()[0];
    if (live) await e.reply(live);
    r.remove();
    await flush();
    return !!live;
  };
  for (let i = 0; i < 501; i++) assert.equal(await send(`Line number ${i}`), true);
  assert.equal(await send('Line number 500'), false);
  assert.equal(await send('Line number 0'), true);
});

test('失敗：429、5xx、連不上 → 2、4 秒後再送，成功後歸零；等待中不送新的', async () => {
  const e = makeEnv({ rows: ['Hello there'] });
  await e.see(...e.rows);
  await e.reply(e.live()[0], 503, { error: { code: 'GOOGLE_RATE_LIMITED' } });
  assert.deepEqual(e.waits(), [2000]);
  const r = e.add('Another line');
  await flush();
  await e.see(r);
  assert.equal(e.live().length, 0, '退避中');
  await e.tick();
  e.live()[0].replied = true;
  e.chats().at(-1).opts.onerror({});
  await flush();
  assert.deepEqual(e.waits(), [4000]);
  await e.tick();
  await e.reply(e.live()[0]);
  assert.equal(allTr(e), 2);
  const r3 = e.add('Third line');
  await flush();
  await e.see(r3);
  await e.reply(e.live()[0], 429, {});
  assert.deepEqual(e.waits(), [2000], '成功過就從頭算');
});

test('400：那一批放棄、不重送，後面照常', async () => {
  const e = makeEnv({ rows: ['Bad line'] });
  await e.see(...e.rows);
  await e.reply(e.live()[0], 400, { error: { code: 'INVALID_REQUEST' } });
  assert.equal(e.live().length, 0);
  assert.deepEqual(e.waits(), []);
  const r = e.add('Good line');
  await flush();
  await e.see(r);
  assert.deepEqual(e.sent(e.live()[0]), ['Good line']);
});

test('403：停止並移除所有譯文（設定快取慢一拍時以伺服器為準），切回前景才再試；404：這一頁不再試；401：停', async () => {
  for (const [status, retry] of [[403, 1], [401, 1], [404, 0]]) {
    const e = makeEnv({ rows: ['Hello there', 'Next line'] });
    await e.see(e.rows[0]);
    await e.reply(e.live()[0]);
    assert.equal(allTr(e), 1);
    await e.see(e.rows[1]);
    await e.reply(e.live()[0], status, { error: { code: 'X' } });
    assert.equal(allTr(e), 0, String(status));
    e.add('More to say');
    await flush();
    assert.equal(e.live().length, 0);
    await e.visible(false);
    await e.visible(true);
    await e.see(...e.items.children);
    assert.equal(e.live().length, retry, String(status));
  }
});

test('關掉：下次送出前讀到就停、移除所有譯文；切回前景讀到打開 → 重新翻', async () => {
  const e = makeEnv({ rows: ['Hello there'] });
  await e.see(...e.rows);
  await e.reply(e.live()[0]);
  e.gm.settingsCache = cacheOf({ enabled: false, engine: 'google' });
  const r = e.add('Another line');
  await flush();
  await e.see(r);
  assert.equal(e.live().length, 0);
  assert.equal(allTr(e), 0);
  assert.ok(e.mos.every((m) => m.targets.length === 0) && e.ios.every((i) => i.els.size === 0), '觀察器都拆掉');
  e.gm.settingsCache = cacheOf();
  await e.visible(true);
  await e.see(...e.items.children);
  assert.deepEqual(e.sent(e.live()[0]), ['Another line'], '第一句還在記憶裡');
  assert.equal(trOf(e.rows[0]), '譯:Hello there');
});

test('切回前景時讀到關掉：不等新留言，譯文立刻移除；停用的網站同樣', async () => {
  for (const cache of [cacheOf({ enabled: false, engine: 'google' }), cacheOf(undefined, { disabledSites: ['youtube.com'] })]) {
    const e = makeEnv({ rows: ['Hello there'] });
    await e.see(...e.rows);
    await e.reply(e.live()[0]);
    e.gm.settingsCache = cache;
    await e.visible(true);
    assert.equal(allTr(e), 0);
  }
  const off = makeEnv({ rows: ['Hello there'], cache: cacheOf(undefined, { disabledSites: ['youtube.com'] }) });
  assert.equal(off.ios.length, 0);
});

test('等待中關掉／換目標語言／換引擎：舊回應整批丟掉（不插、不進記憶）；換了就用新的重送', async () => {
  for (const [label, cache, lang] of [['關掉', cacheOf({ enabled: false, engine: 'google' }), null], ['換語言', cacheOf(undefined, { targetLang: 'ko' }), 'ko'], ['換引擎', cacheOf({ enabled: true, engine: 'plamo' }), 'zh-TW']]) {
    const e = makeEnv({ rows: ['Hello there'] });
    await e.see(...e.rows);
    const old = e.live()[0];
    e.gm.settingsCache = cache;
    await e.reply(old);
    assert.equal(allTr(e), 0, label);
    if (lang === null) { assert.equal(e.live().length, 0); continue; }
    assert.equal(e.live().length, 1, label);
    assert.equal(e.live()[0].body.targetLang, lang);
    assert.deepEqual(e.sent(e.live()[0]), ['Hello there'], '沒進記憶');
  }
  const e = makeEnv({ rows: ['Hello there'] });
  await e.see(...e.rows);
  const old = e.live()[0];
  e.gm.settingsCache = cacheOf(undefined, { targetLang: 'ko' });
  await e.visible(true);
  assert.equal(old.aborted, true, '在途請求取消');
  assert.equal(e.live()[0].body.targetLang, 'ko');
  await e.reply(old);
  assert.equal(allTr(e), 0);
});

test('翻好之後換目標語言：舊譯文拿掉、記憶清掉、看得到的重翻', async () => {
  const e = makeEnv({ rows: ['Hello there'] });
  await e.see(...e.rows);
  await e.reply(e.live()[0]);
  e.gm.settingsCache = cacheOf(undefined, { targetLang: 'ja' });
  await e.visible(true);
  assert.equal(allTr(e), 0);
  assert.deepEqual(e.live()[0].body, { items: [{ id: '0', text: 'Hello there' }], targetLang: 'ja' });
});

test('分頁在背景：不送；回到前景再繼續', async () => {
  const e = makeEnv({ rows: ['Hello there'], hidden: true });
  await e.see(...e.rows);
  assert.equal(e.live().length, 0);
  await e.visible(true);
  assert.equal(e.live().length, 1);
});

test('快取沒有 chat 區塊：先當成關；讀一次 /api/settings 補上就開始；伺服器也沒有 → 不翻、不再問；沒配對 → 不連線', async () => {
  const e = makeEnv({ rows: ['Hello there'], cache: cacheOf(null) });
  await flush();
  assert.equal(e.ios.length, 0);
  assert.deepEqual(e.requests.map((r) => r.path), ['/api/settings']);
  await e.reply(e.requests[0], 200, { settings: SETTINGS() });
  assert.deepEqual(JSON.parse(e.gm.settingsCache).chat, { enabled: true, engine: 'google', display: 'follow' });
  await e.see(...e.rows);
  assert.equal(e.live().length, 1);

  const old = makeEnv({ rows: ['Hello there'], cache: cacheOf(null) });
  await old.reply(old.requests[0], 200, { settings: SETTINGS(null) });
  await old.visible(true);
  assert.equal(old.requests.length, 1);
  assert.equal(old.ios.length, 0);

  for (const store of [{ token: '' }, { serverOrigin: '' }]) {
    for (const cache of [cacheOf(null), cacheOf()]) {
      const none = makeEnv({ rows: ['Hello there'], cache, store });
      await none.see(...none.rows);
      assert.equal(none.requests.length, 0);
    }
  }
});

// ---------------------------------------------------------------------------

const many = (n) => Array.from({ length: n }, (_, i) => `Message number ${i}`);

test('捲動（貼底）：插入、刪除留言、關閉（沒有新留言）之後都還貼底，外層高度等於清單高度', async () => {
  const e = makeEnv({ rows: many(12) });
  const bottom = () => {
    assert.equal(parseFloat(e.offset.style.props.height), e.geo.total());
    assert.equal(e.scroller.scrollTop, e.scroller.scrollHeight - VIEW_H);
  };
  await e.see(...e.rows.slice(7));
  await e.reply(e.live()[0]);
  assert.equal(allTr(e), 5);
  bottom();
  e.rows[10].setAttribute('is-deleted', '');
  await flush();
  assert.equal(allTr(e), 4);
  bottom();
  e.gm.settingsCache = cacheOf({ enabled: false, engine: 'google' });
  await e.visible(true);
  assert.equal(allTr(e), 0);
  bottom();
});

test('捲動（往上看）：插入、刪除留言、關閉之後，可視範圍第一列的位移是 0', async () => {
  const e = makeEnv({ rows: many(40) });
  e.scroller.scrollTop = 310;
  const firstVisible = () => e.rows.find((r) => r.getBoundingClientRect().bottom > 0);
  const anchor = firstVisible();
  const y0 = anchor.getBoundingClientRect().top;
  const still = (label) => {
    assert.equal(anchor.getBoundingClientRect().top, y0, label);
    assert.equal(parseFloat(e.offset.style.props.height), e.geo.total(), label);
  };
  const at = e.rows.indexOf(anchor);
  await e.see(...e.rows.slice(at - 5, at + 5));
  await e.reply(e.live()[0]);
  assert.equal(allTr(e), 10);
  still('插入');
  e.rows[at - 2].setAttribute('is-deleted', '');
  await flush();
  assert.equal(allTr(e), 9);
  still('刪除');
  e.gm.settingsCache = cacheOf({ enabled: false, engine: 'google' });
  await e.visible(true);
  assert.equal(allTr(e), 0);
  still('關閉');
});

test('找不到捲動元素：照樣插譯文、不碰高度、不出錯；沒有留言清單時也不出錯，清單後來才出現就接上', async () => {
  const e = makeEnv({ rows: ['Hello there'], noScroller: true });
  const before = e.offset.style.props.height;
  await e.see(...e.rows);
  await e.reply(e.live()[0]);
  assert.equal(trOf(e.rows[0]), '譯:Hello there');
  assert.equal(e.offset.style.props.height, before);
  assert.ok(!e.logs.some((l) => /error/.test(l[2])), JSON.stringify(e.logs));

  const late = makeEnv({ build: (x) => { x.items.remove(); } });
  await flush();
  const r = late.row('Late arrival');
  late.items.appendChild(r);
  late.offset.appendChild(late.items);
  await flush();
  await late.see(r);
  assert.deepEqual(late.sent(late.live()[0]), ['Late arrival']);
});

// ---------------------------------------------------------------------------
// 第二輪：開關與顯示方式（plans/yakuru-youtube-chat.md）

const MARK = 'data-imt-chat-src';
const ON = { enabled: true, engine: 'google' };
const TR_ONLY = cacheOf(ON, { displayMode: 'translation' });
const marks = (env) => env.dom.html.querySelectorAll(`[${MARK}]`).length;
const styles = (env) => env.dom.html.querySelectorAll('style').map((s) => s.textContent);
const line = (row) => row.querySelector('#content').children.filter((n) => n.tagName !== 'YT-LIVE-CHAT-AUTHOR-CHIP')
  .map((n) => (n.id === 'message' ? (n.hasAttribute(MARK) ? '(藏)' : '原文') : n.textContent));
const saved = (chat, general) => ({ settings: SETTINGS(chat, general) });

test('顯示方式：follow 跟著閱讀方式；dual、translation 自己決定；缺或不認得＝follow', () => {
  const mode = (display, displayMode) => us.chatCacheView(cacheOf({ ...ON, display }, { displayMode })).mode;
  for (const d of [undefined, 'follow', 'x', null]) assert.deepEqual([mode(d, 'dual'), mode(d, 'translation')], ['dual', 'translation'], String(d));
  assert.deepEqual([mode('dual', 'translation'), mode('translation', 'dual')], ['dual', 'translation']);
});

test('只顯示譯文：原文用字級 0 藏起來但讀得到、貼圖不動；貼圖在文字後 → 譯文在前，在文字前或沒有 → 譯文在後；@提及在最前；沒有譯文的照原樣；譯文不縮排不變淡', async () => {
  const e = makeEnv({ cache: TR_ONLY });
  const img = e.emoji();
  const after = e.add(['Nice play', img]);
  const before = e.add([e.emoji(), 'Good one']);
  const plain = e.add('@bob, @ann hello there');
  const both = e.add(['@bob ', e.emoji(), 'Third here']);
  const none = [e.add('www'), e.add([e.emoji()]), e.add('你好嗎'), e.add('Nintendo')];
  await flush();
  await e.see(after, before, plain, both, ...none);
  assert.equal(marks(e), 0, '還沒翻好＝原文');
  const req = e.live()[0];
  await e.reply(req, 200, { items: req.body.items.map((it) => ({ id: it.id, text: it.text === 'Nintendo' ? it.text : `譯:${it.text}` })) });
  assert.deepEqual(line(after), ['譯:Nice play', '(藏)']);
  assert.deepEqual(line(before), ['(藏)', '譯:Good one']);
  assert.deepEqual(line(plain), ['(藏)', '@bob, @ann 譯:hello there']);
  assert.deepEqual(line(both), ['(藏)', '@bob 譯:Third here']);
  for (const r of none) assert.deepEqual(line(r), ['原文']);
  assert.equal(msgOf(after).textContent, 'Nice play');
  assert.equal(msgOf(after).childNodes[1], img, '貼圖還是原來那個');
  assert.equal(styles(e).length, 1);
  assert.match(styles(e)[0], new RegExp(`\\[${MARK}\\].*font-size:0`));
  const css = msgOf(before).nextSibling.style.props;
  assert.deepEqual([css['margin-left'], css.opacity], [undefined, undefined]);
  assert.equal(us.chatCacheView(cacheOf()).mode, 'dual');
});

test('只顯示譯文：同一句文字換了貼圖 → 畫面上是新貼圖，不重送、譯文不動', async () => {
  const e = makeEnv({ cache: TR_ONLY });
  const r = e.add(['Nice play', e.emoji()]);
  await flush();
  await e.see(r);
  await e.reply(e.live()[0]);
  msgOf(r).childNodes[1].remove();
  const fresh = e.emoji();
  msgOf(r).appendChild(fresh);
  await flush();
  assert.deepEqual(line(r), ['譯:Nice play', '(藏)']);
  assert.equal(msgOf(r).childNodes[1], fresh);
  assert.equal(e.chats().length, 1);
});

test('只顯示譯文的還原：刪除、元素重用、換掉 #message、譯文被網站拿掉、換語言、關閉，標記與節點都歸零（原文不會變空白）', async () => {
  const e = makeEnv({ rows: ['Line one', 'Line two', 'Line three', 'Line four'], cache: TR_ONLY });
  await e.see(...e.rows);
  await e.reply(e.live()[0]);
  assert.deepEqual([allTr(e), marks(e)], [4, 4]);
  e.rows[0].setAttribute('is-deleted', '');
  e.rows[1].setAttribute('id', 'zzz');
  msgOf(e.rows[1]).textContent = 'Something else';
  const old = msgOf(e.rows[2]);
  e.rows[2].querySelector('#content').insertBefore(e.dom.h('span', { id: 'message' }, 'Brand new'), old);
  old.remove();
  await flush();
  for (const r of e.rows.slice(0, 3)) assert.deepEqual(line(r), ['原文']);
  await e.unsee(e.rows[3]);
  msgOf(e.rows[3]).nextSibling.remove();
  await flush();
  assert.deepEqual(line(e.rows[3]), ['原文'], '譯文不見了就露出原文');
  await e.see(e.rows[3]);
  assert.deepEqual(line(e.rows[3]), ['(藏)', '譯:Line four'], '看得到就用記憶補回');
  e.gm.settingsCache = cacheOf(ON, { displayMode: 'translation', targetLang: 'ja' });
  await e.visible(true);
  assert.deepEqual([allTr(e), marks(e)], [0, 0], '換語言');
  await e.reply(e.live()[0]);
  assert.ok(marks(e) > 0);
  e.gm.settingsCache = cacheOf({ ...ON, enabled: false });
  await e.visible(true);
  assert.deepEqual([allTr(e), marks(e), styles(e).length], [0, 0, 0], '關閉');
});

test('切顯示方式：已顯示的立刻改排、不多送請求；進行中的請求不作廢；切回雙語全部還原；捲動位置不動', async () => {
  const e = makeEnv({ rows: many(40) });
  e.scroller.scrollTop = 310;
  const at = e.rows.findIndex((r) => r.getBoundingClientRect().bottom > 0);
  const y0 = e.rows[at].getBoundingClientRect().top;
  await e.see(...e.rows.slice(at, at + 5));
  await e.reply(e.live()[0]);
  await e.see(e.rows[at + 5]);
  const pending = e.live()[0];
  e.gm.settingsCache = TR_ONLY;
  await e.tick(2000);
  assert.deepEqual([allTr(e), marks(e)], [5, 5]);
  assert.equal(pending.aborted, false);
  await e.reply(pending);
  assert.deepEqual([allTr(e), marks(e)], [6, 6]);
  e.gm.settingsCache = cacheOf(ON);
  await e.tick(2000);
  assert.deepEqual([allTr(e), marks(e), styles(e).length], [6, 0, 0]);
  assert.equal(msgOf(e.rows[at]).nextSibling.style.props.opacity, '.8');
  assert.equal(e.chats().length, 2);
  assert.equal(e.rows[at].getBoundingClientRect().top, y0);
});

test('往上看時從「僅顯示譯文」切成雙語：原文一露出來列就變高，可視範圍第一列的位移仍是 0', async () => {
  const e = makeEnv({ rows: many(40), cache: TR_ONLY });
  e.scroller.scrollTop = 310;
  const at = e.rows.findIndex((r) => r.getBoundingClientRect().bottom > 0);
  await e.see(...e.rows.slice(at - 5, at + 5));
  await e.reply(e.live()[0]);
  assert.deepEqual([allTr(e), marks(e), styles(e).length], [10, 10, 1]);
  const y0 = e.rows[at].getBoundingClientRect().top;
  e.gm.settingsCache = cacheOf(ON);
  await e.tick(2000);
  assert.deepEqual([allTr(e), marks(e), styles(e).length], [10, 0, 0]);
  assert.equal(e.rows[at].getBoundingClientRect().top, y0);
});

test('還沒有任何譯文時切顯示方式：藏原文的樣式照樣掛上、拿掉', async () => {
  const e = makeEnv({ rows: ['Hello there'] });
  await flush();
  e.gm.settingsCache = TR_ONLY;
  await e.tick(2000);
  assert.equal(styles(e).length, 1);
  e.gm.settingsCache = cacheOf(ON);
  await e.tick(2000);
  assert.equal(styles(e).length, 0);
});

test('收到最上層的「設定變了」：立刻向伺服器讀一次（儲存值還是舊的也沒關係）；關 → 原樣、之後 0 次請求；再開 → 重新翻', async () => {
  const e = makeEnv({ rows: ['Hello there'] });
  await e.see(...e.rows);
  await e.reply(e.live()[0]);
  const sent = e.chats().length;
  await e.notify();
  assert.equal(e.reads().length, 1);
  await e.reply(e.reads()[0], 200, saved({ ...ON, enabled: false }));
  assert.equal(allTr(e), 0);
  assert.equal(JSON.parse(e.gm.settingsCache).chat.enabled, false);
  const r = e.add('Another line');
  await flush();
  await e.see(r);
  assert.equal(e.chats().length, sent);
  e.now += 5000;
  await e.notify();
  await e.reply(e.reads()[1], 200, saved(ON));
  await e.see(...e.items.children);
  assert.deepEqual(e.sent(e.live()[0]), ['Another line']);
  assert.equal(allTr(e), 1);
});

test('不是最上層、不同源、內容不對的訊息不理；沒配對、舊伺服器（404 或沒有 chat）不讀', async () => {
  const e = makeEnv({ rows: ['Hello there'] });
  for (const m of [{ source: {} }, { source: null }, { origin: 'https://evil.example' }, { data: null }, { data: 'frame-ping' }, { data: { imtLite: 'frame-ping', v: 2 } }, { data: { imtLite: 'chat-settings', v: 1 } }, { data: us.frameMsg('hello') }]) await e.notify(m);
  assert.equal(e.reads().length, 0);
  const none = makeEnv({ store: { token: '' } });
  await none.notify();
  assert.equal(none.requests.length, 0);
  await e.see(...e.rows);
  await e.reply(e.live()[0], 404, {});
  await e.notify();
  await e.visible(true);
  assert.equal(e.reads().length, 0);
  const old = makeEnv({ rows: ['Hello there'] });
  await old.see(...old.rows);
  await old.reply(old.live()[0]);
  await old.notify();
  await old.reply(old.reads()[0], 200, saved(null));
  assert.equal(allTr(old), 0);
  old.now += 5000;
  await old.notify();
  assert.equal(old.reads().length, 1);
});

test('連續灌 100 則通知：每秒最多讀 1 次、最後一次設定有讀到；讀到一半又被通知 → 那份可能是舊的，不套用；讀失敗不自動重試', async () => {
  const e = makeEnv({ rows: ['Hello there'] });
  await e.see(...e.rows);
  await e.reply(e.live()[0]);
  for (let i = 0; i < 100; i++) await e.notify();
  assert.equal(e.reads().length, 1);
  await e.reply(e.reads()[0], 200, saved({ ...ON, enabled: false }));
  assert.equal(allTr(e), 1, '中途的舊回應不套用');
  for (let i = 0; i < 100; i++) await e.notify();
  assert.equal(e.reads().length, 1);
  assert.deepEqual(e.waits(), [1000]);
  e.now += 1000;
  await e.tick(1000);
  assert.equal(e.reads().length, 2);
  await e.reply(e.reads()[1], 200, saved(ON, { displayMode: 'translation' }));
  assert.equal(marks(e), 1, '最後一次有套用');
  assert.deepEqual(e.waits(), []);
  e.now += 5000;
  await e.notify();
  await e.reply(e.reads()[2], 500, {});
  assert.deepEqual([e.waits(), e.reads().length, allTr(e)], [[], 3, 1]);
});

test('從背景回到前景：讀一次伺服器設定；設定頁存檔（儲存值變了）→ 2 秒內套用，不用等新留言', async () => {
  const e = makeEnv({ rows: ['Hello there'] });
  await e.see(...e.rows);
  await e.reply(e.live()[0]);
  await e.visible(false);
  assert.equal(e.reads().length, 0);
  await e.visible(true);
  assert.equal(e.reads().length, 1);
  await e.reply(e.reads()[0], 200, saved(ON));
  assert.equal(allTr(e), 1);
  e.gm.settingsCache = cacheOf({ ...ON, enabled: false });
  await e.tick(2000);
  assert.equal(allTr(e), 0);
});
