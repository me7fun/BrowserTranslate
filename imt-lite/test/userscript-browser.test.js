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
    dispatch(type) { for (const fn of [...(this.listeners[type] || [])]) fn({ type, target: this }); }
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
// gmInfo：有給才在全域放 GM_info（模擬 Tampermonkey 提供的腳本資訊）
function makeEnv({ href, gmStore = {}, pageFetch, onRequest, navLang = 'zh-TW', quietAbort = false, glossary = 'auto', gmInfo }) {
  const dom = makeDom();
  const clock = makeClock();
  const logs = [];
  const requests = [];
  const menu = [];
  const observers = [];
  const loc = new URL(href);
  const win = { fetch: pageFetch, listeners: {}, opened: [], promptAnswer: null };
  win.top = win;
  win.self = win;
  win.addEventListener = (type, fn) => { (win.listeners[type] = win.listeners[type] || []).push(fn); };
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
    unsafeWindow: win,
    fetch: pageFetch,
    queueMicrotask,
    GM_getValue: (k, d) => (k in gmStore ? gmStore[k] : d),
    GM_setValue: (k, v) => { gmStore[k] = v; },
    GM_registerMenuCommand: (label, fn) => { menu.push({ label, fn }); },
    GM_xmlhttpRequest: (opts) => {
      const rec = { opts, path: new URL(opts.url).pathname, aborted: false, body: opts.data ? JSON.parse(opts.data) : undefined };
      requests.push(rec);
      if (glossary === 'throw' && rec.path === '/translate/glossary') throw new Error('dispatch failed');
      const ctl ={ abort: () => { rec.aborted = true; if (opts.onabort && !quietAbort) opts.onabort({}); } };
      if (onRequest) setImmediate(() => { if (!rec.aborted) onRequest(rec); });
      if (glossary === 'auto' && rec.path === '/translate/glossary') setImmediate(() => { if (!rec.aborted) reply(rec, 200, echoGlossary(rec), 'X-Cache: MISS\r\n'); });
      return ctl;
    },
  };
  if (gmInfo !== undefined) ctx.GM_info = gmInfo;
  vm.createContext(ctx);
  vm.runInContext(SOURCE, ctx, { filename: 'translate.user.js' });
  const diags = () => logs.filter((a) => a[0] === '[imt-lite:diag]').map((a) => ({ t: a[1], event: a[2], data: JSON.parse(a[3]) }));
  const by = (e) => diags().filter((d) => d.event === e);
  return { ctx, win, dom, clock, logs, diags, by, requests, menu, gmStore };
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
  const host = env.dom.document.getElementById('imt-lite-layer');
  return host ? { host, root: host.shadowRoot, stack: host.shadowRoot.querySelector('.stack'), toasts: host.shadowRoot.querySelector('.toasts') } : null;
}

const hideStyleOf = (env) => env.dom.document.getElementById('imt-lite-hide-native');

// ---------------------------------------------------------------------------

test('瀏覽器段（假環境）：設定頁自動配對，寫入 GM 儲存（含 uiLang）與 <html> 標記，console 不含通行碼', async () => {
  const secret = 'f'.repeat(64);
  const pageFetch = async (u) => {
    assert.equal(u, '/api/settings');
    return new Response(JSON.stringify({ settings: { token: secret, general: { targetLang: 'zh-TW', uiLang: 'ja' } }, meta: {} }), { status: 200 });
  };
  const env = makeEnv({ href: 'http://127.0.0.1:9123/settings', pageFetch });
  for (let i = 0; i < 20 && !env.by('pair-result').length; i++) await flush();
  assert.equal(env.dom.html.attrs['data-imt-userscript'], '0.3.4');
  assert.equal(typeof env.by('script-start')[0].data.evalOk, 'boolean');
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

test('瀏覽器段（假環境）：啟動探針照 GM_info 記自動更新狀態與沙箱模式——只有布林才記 willUpdate', async () => {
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
    const data = env.by('script-start')[0].data;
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
  assert.equal(by('script-start')[0].data.evalOk, true);
  assert.equal(by('script-start')[0].data.evalError, null);
  assert.ok('sandboxMode' in by('script-start')[0].data);
  assert.equal(by('script-start')[0].data.sandboxMode, null, '假環境沒有 GM_info');
  assert.equal(by('script-start')[0].data.willUpdate, null, '假環境沒有 GM_info');
  assert.deepEqual(env.menu.map((m) => m.label), ['Open settings', 'Translation on/off (this tab)', 'Set access token'], '選單文字依 GM 儲存的 uiLang');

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
  const notice = env.dom.document.getElementById('imt-lite-error-notice');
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
  assert.equal(env.dom.document.getElementById('imt-lite-error-notice'), null);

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

test('瀏覽器段（假環境）：播放中 8 秒沒攔到字幕 → 提示一次；選單設定通行碼存進 GM、診斷不含通行碼', async () => {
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
  assert.ok(env.clock.delays().includes(8000));
  env.clock.runTimers(8000);
  assert.deepEqual(env.by('toast').map((d) => d.data.key), ['needSubtitles']);
  video.dispatch('pause');
  video.dispatch('play');
  env.clock.runTimers(8000);
  assert.equal(env.by('toast').filter((d) => d.data.key === 'needSubtitles').length, 1, '一個工作階段最多一次');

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

test('瀏覽器段（假環境）：「翻譯中 n/m」原地更新；淡出後這個工作階段不再出現', async () => {
  const secret = '5'.repeat(64);
  const many = ['<tt xml:lang="ja"><body><div>'];
  for (let i = 0; i < 61; i++) many.push(`<p begin="${i}s" end="${i + 0.8}s">句${i}</p>`);
  many.push('</div></body></tt>');
  const env = makeEnv({
    href: 'https://www.primevideo.com/detail/xyz',
    pageFetch: async () => new Response(many.join(''), { status: 200 }),
    gmStore: { serverOrigin: 'http://127.0.0.1:9123', token: secret },
  });
  await openPlaying(env, secret);
  await (await env.win.fetch('https://h.example/x.ttml2')).text();
  await settle(env);
  assert.equal(env.by('session-new')[0].data.chunks, 3);
  const L = layerOf(env);
  const progress = () => L.toasts.children.filter((c) => !c.classList.contains('out'));
  assert.equal(progress().length, 1);
  assert.match(progress()[0].textContent, /0\/3/);
  const tr = () => env.requests.filter((r) => r.path === '/translate/subtitles');
  const ok = (rec) => reply(rec, 200, { cues: rec.body.cues.map((c) => ({ id: c.id, text: `譯${c.id}` })) });
  ok(tr()[0]);
  await settle(env);
  assert.equal(progress().length, 1, '原地更新，不另外冒一個');
  assert.match(progress()[0].textContent, /1\/3/);
  env.clock.runTimers(5000);           // 淡出
  env.clock.runTimers(450);
  assert.equal(L.toasts.children.length, 0);
  ok(tr()[1]);
  await settle(env);
  assert.equal(L.toasts.children.length, 0, '淡出後不再出現');
  assert.equal(env.by('toast').filter((d) => d.data.key === 'translating').length, 1);
  assert.deepEqual(env.by('error'), []);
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
