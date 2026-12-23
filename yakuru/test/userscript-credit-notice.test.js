'use strict';
/* 腳本的 API 額度提示：請求標頭、回應標頭、畫提示、框架交給最上層（plans/yakuru-api-credit.md「做法」8） */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const FILE = path.join(__dirname, '..', 'userscript', 'translate.user.js');
const SOURCE = fs.readFileSync(FILE, 'utf8');
const us = require(FILE);
const { NOTICES } = require('../claude-credit');

const ORIGIN = 'http://127.0.0.1:8787';
const FEATURES = ['/translate/webpage', '/translate/webpage/poll', '/translate/selection/poll', '/translate/subtitles', '/translate/input', '/write', '/translate/image/poll', '/translate/live/poll'];

function sender({ visible = true } = {}) {
  const sent = [];
  const shown = [];
  const send = us.makeParallelXhr((d) => { sent.push(d); return {}; }, us.createScriptGate(), { claims: () => visible, show: (k) => shown.push(k) });
  const ask = (p, headers, extra = {}, status = 200) => {
    const got = [];
    const d = { method: 'POST', url: ORIGIN + p, headers: {}, onload: (r) => got.push(r.status), ...extra };
    send(d);
    if (d.onload) d.onload({ status, responseText: '{}', responseHeaders: headers || '' });
    return { d, got };
  };
  return { ask, shown };
}

test('功能請求：頁面可見才帶 X-Yakuru-Caps；設定 API、不讀回應的請求不帶', () => {
  const on = sender();
  for (const p of FEATURES) assert.equal(on.ask(p).d.headers['X-Yakuru-Caps'], 'credit-notice', p);
  for (const p of ['/api/settings', '/health', '/userscript/latest']) assert.equal('X-Yakuru-Caps' in on.ask(p).d.headers, false, p);
  assert.equal('X-Yakuru-Caps' in on.ask('/write', '', { onload: undefined }).d.headers, false);
  const off = sender({ visible: false });
  for (const p of FEATURES) assert.equal('X-Yakuru-Caps' in off.ask(p).d.headers, false, p);
});

test('回應標頭：三個代碼各顯示一次，不認得的忽略；呼叫端照常收到回應，錯誤狀態也讀', () => {
  const s = sender();
  assert.deepEqual([...NOTICES].sort(), Object.keys(us.CREDIT_NOTICE_KEYS).sort(), '伺服器的代碼腳本都認得');
  for (const code of NOTICES) assert.deepEqual(s.ask('/translate/webpage', `Content-Type: x\r\nx-yakuru-notice: ${code}\r\n`).got, [200]);
  assert.deepEqual(s.shown.sort(), ['creditExhausted', 'creditKeyInvalid', 'creditLow']);
  const failed = sender();
  assert.deepEqual(failed.ask('/translate/webpage', 'X-Yakuru-Notice: credit-key-invalid', {}, 502).got, [502]);
  assert.deepEqual(failed.shown, ['creditKeyInvalid']);
  for (const bad of ['other', 'toString', '__proto__', '<b>x</b>', '']) s.ask('/translate/webpage', `X-Yakuru-Notice: ${bad}`);
  s.ask('/api/settings', 'X-Yakuru-Notice: credit-low');
  assert.equal(s.shown.length, 3);
});

test('提示文字：三語都有，中文照定稿', () => {
  assert.deepEqual(['creditLow', 'creditExhausted', 'creditKeyInvalid'].map((k) => us.t(k, 'zh-TW')),
    ['API 額度估計剩不到一成', 'API 額度已用完，已改用月費', 'API 金鑰無效，請到設定頁檢查']);
  for (const lang of ['en', 'ja']) for (const k of Object.values(us.CREDIT_NOTICE_KEYS)) assert.ok(us.MESSAGES[lang][k], `${lang} ${k}`);
});

function fakeDoc(visibilityState = 'visible') {
  const listeners = new Set();
  class El {
    constructor(tag) {
      this.tag = tag; this.childNodes = []; this.attrs = {}; this.props = {}; this.parentNode = null;
      this.style = { setProperty: (k, v) => { this.props[k] = v; } };
    }
    get isConnected() { let n = this; while (n.parentNode) n = n.parentNode; return n === root; }
    appendChild(c) { c.remove(); c.parentNode = this; this.childNodes.push(c); return c; }
    remove() { if (this.parentNode) { this.parentNode.childNodes = this.parentNode.childNodes.filter((c) => c !== this); this.parentNode = null; } }
    setAttribute(k, v) { this.attrs[k] = v; }
    attachShadow(o) { this.mode = o.mode; this.shadow = new El('#shadow'); return this.shadow; }
    matches() { return this.open === true; }
    showPopover() { this.open = true; }
    hidePopover() { this.open = false; }
  }
  const root = new El('html');
  const doc = {
    visibilityState, documentElement: root, createElement: (tag) => new El(tag),
    addEventListener: (type, fn) => { if (type === 'visibilitychange') listeners.add(fn); },
    removeEventListener: (type, fn) => listeners.delete(fn),
    setVisible(v) { doc.visibilityState = v; for (const fn of [...listeners]) fn(); },
    host: () => root.childNodes.find((n) => n.id === 'yakuru-notice') || null,
    texts: () => (doc.host() ? doc.host().shadow.childNodes.find((n) => n.className === 'box').childNodes.map((n) => n.textContent) : []),
  };
  return doc;
}

function bind({ document = fakeDoc(), frame = null, sameTop = null, uiLang = 'zh-TW' } = {}) {
  const pick = (re) => { const m = re.exec(SOURCE); assert.ok(m, String(re)); return m[0]; };
  const src = [pick(/^const NOTICE_HOST_ID = .*$/m), pick(/^const NOTICE_CSS = [\s\S]*?';$/m), pick(/^function bindCreditNotice\([\s\S]*?\n\}$/m)].join('\n');
  const self = {};
  const store = {};
  const timers = [];
  const hook = {};
  const env = {
    window: { self, top: frame ? {} : self }, document, isObj: (v) => !!v && typeof v === 'object', isFrameSid: us.isFrameSid, FRAME_NULL_SID: us.FRAME_NULL_SID,
    frameSameTop: () => (sameTop ? { win: { document: sameTop } } : null), setImportant: (el, props) => Object.assign(el.props, props), ERROR_NOTICE_MS: 8000,
    pickUiLang: us.pickUiLang, inputCacheView: () => ({ uiLang }), safeGet: (k, d) => d, SETTINGS_CACHE_KEY: 'x', navigatorLang: () => 'en',
    langTagFor: us.langTagFor, fontFamilyFor: us.fontFamilyFor, t: us.t, GM_setValue: (k, v) => { store[k] = v; }, FRAME_NOTICE_PREFIX: us.FRAME_NOTICE_PREFIX,
    errMsg: String, CREDIT_NOTICE: hook, setTimeout: (fn, ms) => timers.push({ fn, ms }),
  };
  const names = Object.keys(env);
  new Function(...names, `${src}\nbindCreditNotice(() => {}, ${JSON.stringify({ frame })});`)(...names.map((k) => env[k]));
  return { hook, document, store, timers };
}

test('最上層：畫一次、用介面語言、放到最上層（全螢幕也看得到）、時間到收掉；兩則疊著都看得到', () => {
  const b = bind({ uiLang: 'ja' });
  assert.equal(b.hook.claims(), true);
  b.hook.show('creditLow');
  b.hook.show('creditExhausted');
  assert.deepEqual(b.document.texts(), [us.t('creditLow', 'ja'), us.t('creditExhausted', 'ja')]);
  assert.equal(b.document.host().open, true);
  assert.equal(b.document.host().mode, 'closed');
  for (const t of b.timers) t.fn();
  assert.equal(b.document.host(), null);
  b.hook.show('creditKeyInvalid');
  assert.deepEqual(b.document.texts(), [us.t('creditKeyInvalid', 'ja')]);
});

test('分頁不可見：不領通知；回應到時已經切走，回到這一頁才顯示一次', () => {
  const b = bind();
  b.document.setVisible('hidden');
  assert.equal(b.hook.claims(), false);
  b.hook.show('creditExhausted');
  assert.deepEqual(b.document.texts(), []);
  b.document.setVisible('visible');
  b.document.setVisible('hidden');
  b.document.setVisible('visible');
  assert.deepEqual(b.document.texts(), ['API 額度已用完，已改用月費']);
});

test('框架：同網域畫在最上層那一頁；跨網域交給最上層；兩條路都沒有就不領', () => {
  const top = fakeDoc();
  const same = bind({ frame: { sid: us.FRAME_NULL_SID, large: true }, sameTop: top });
  assert.equal(same.hook.claims(), true);
  same.hook.show('creditLow');
  assert.deepEqual([top.texts(), same.document.texts()], [['API 額度估計剩不到一成'], []]);

  const sid = 'ab'.repeat(16);
  const cross = bind({ frame: { sid } });
  assert.equal(cross.hook.claims(), true);
  cross.hook.show('creditExhausted');
  assert.equal(JSON.parse(cross.store[us.FRAME_NOTICE_PREFIX + sid]).key, 'creditExhausted');
  assert.deepEqual(cross.document.texts(), []);

  assert.equal(bind({ frame: { sid: us.FRAME_NULL_SID } }).hook.claims(), false);
});

test('靜態：每次啟動都先接上提示，最上層與框架各一處；提示不用 innerHTML；腳本裡沒有金鑰與末四碼', () => {
  const start = /^function startBrowser\([\s\S]*?\n\}$/m.exec(SOURCE)[0];
  assert.equal((start.match(/bindCreditNotice\(/g) || []).length, 2);
  assert.ok(start.indexOf('bindCreditNotice(fdiag, host)') < start.indexOf('startWebpage(fdiag'));
  assert.ok(start.indexOf('bindCreditNotice(diag, host)') < start.indexOf('startPrimeVideo(diag'));
  assert.doesNotMatch(SOURCE, /innerHTML|sk-ant|last4|claude-credit['"`/]/);
});
