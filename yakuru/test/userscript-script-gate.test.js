'use strict';
// 腳本 0.15.46：伺服器的腳本相容下限（plans/imt-lite-dist-stage3.md 3a）。
// 每個請求帶 X-Imt-Script: <VERSION>；功能請求收到 426 SCRIPT_TOO_OLD → 這一頁之後的功能請求不再送出（直接回同一個 426），
// 各功能照錯誤碼顯示「腳本太舊，請重新整理這一頁；還是一樣就到設定頁更新腳本」。/api/*、查新版照常。
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const us = require(path.join(__dirname, '..', 'userscript', 'translate.user.js'));

const ORIGIN = 'http://127.0.0.1:8787';
const tooOldBody = (min = '0.15.50') => JSON.stringify({ error: { code: 'SCRIPT_TOO_OLD', message: 'x', minVersion: min } });
const flush = () => new Promise((r) => setImmediate(r));

function rawRecorder() {
  const sent = [];
  const raw = (d) => { sent.push(d); return { abort() { d.aborted = true; } }; };
  return { sent, raw };
}

function opts(pathname, extra = {}) {
  const o = Object.create(null);
  o.method = 'POST';
  o.url = ORIGIN + pathname;
  o.headers = Object.create(null);
  o.headers['X-Token'] = 't';
  Object.assign(o, extra);
  return o;
}

test('版本：VERSION 與標頭 0.15.54；標頭名稱 X-Imt-Script', () => {
  assert.equal(us.VERSION, '0.15.54');
  assert.equal(us.SCRIPT_VERSION_HEADER, 'X-Imt-Script');
  assert.equal(us.SCRIPT_TOO_OLD_CODE, 'SCRIPT_TOO_OLD');
});

test('isFeatureRequestUrl：/translate/* 與 /write 是功能請求；/api/*、/health、/userscript/*、/settings、壞網址不是', () => {
  for (const p of ['/translate/webpage', '/translate/webpage/submit?x=1', '/translate/live/chunk', '/translate/selection/poll', '/write', '/write?_r=1']) {
    assert.equal(us.isFeatureRequestUrl(ORIGIN + p), true, p);
  }
  for (const p of ['/api/settings', '/api/settings/quick', '/api/status', '/health', '/userscript/latest', '/userscript/translate.user.js', '/settings', '/writer', '/translate', '/x/translate/webpage']) {
    assert.equal(us.isFeatureRequestUrl(ORIGIN + p), false, p);
  }
  assert.equal(us.isFeatureRequestUrl('not a url'), false);
});

test('每個請求（功能與 /api）都帶 X-Imt-Script: VERSION；沒有標頭物件就建一個沒有原型的', () => {
  const { sent, raw } = rawRecorder();
  const send = us.makeParallelXhr(raw, us.createScriptGate());
  const a = opts('/translate/webpage');
  send(a);
  const b = opts('/api/settings', { method: 'GET' });
  send(b);
  const c = Object.create(null);
  c.method = 'GET'; c.url = `${ORIGIN}/api/status`;
  send(c);
  assert.equal(sent.length, 3);
  for (const d of sent) assert.equal(d.headers['X-Imt-Script'], '0.15.54');
  assert.equal(a.headers['X-Token'], 't', '原本的標頭照留');
  assert.equal(Object.getPrototypeOf(a.headers), null, '呼叫端的無原型物件照用');
  assert.equal(Object.getPrototypeOf(c.headers), null, '新建的標頭物件沒有原型');
});

test('功能請求收到 426 SCRIPT_TOO_OLD：呼叫端照常收到這個回應；之後這一頁的功能請求不再送出、直接回同一個 426；/api 照常送', async () => {
  const { sent, raw } = rawRecorder();
  const gate = us.createScriptGate();
  const send = us.makeParallelXhr(raw, gate);
  const got = [];
  const first = opts('/translate/selection', { onload: (r) => got.push(['first', r.status, r.responseText]) });
  send(first);
  assert.equal(gate.tripped(), false);
  sent[0].onload({ status: 426, responseText: tooOldBody(), responseHeaders: '' });
  assert.equal(gate.tripped(), true);
  assert.equal(gate.minVersion(), '0.15.50');
  assert.deepEqual(got, [['first', 426, tooOldBody()]], '原本的回應原樣交給呼叫端');

  // 之後的功能請求：不送出（raw 沒被呼叫），下一個微任務回 426（帶下限版本）
  const later = opts('/translate/webpage/submit', { onload: (r) => got.push(['later', r.status, JSON.parse(r.responseText)]) });
  send(later);
  assert.equal(sent.length, 1, '沒有送出');
  assert.equal(got.length, 1, '不是同步回呼');
  await flush();
  assert.deepEqual(got[1], ['later', 426, { error: { code: 'SCRIPT_TOO_OLD', message: 'script too old', minVersion: '0.15.50' } }]);

  // /api/* 與 /health 照常送（設定、懸浮球面板、健康檢查）
  send(opts('/api/settings', { method: 'GET' }));
  send(opts('/api/settings/quick', { method: 'PATCH' }));
  send(opts('/health', { method: 'GET' }));
  assert.deepEqual(sent.map((d) => new URL(d.url).pathname), ['/translate/selection', '/api/settings', '/api/settings/quick', '/health']);
});

test('被擋的請求在回覆前 abort → 改回 onabort、不回 onload', async () => {
  const { raw } = rawRecorder();
  const gate = us.createScriptGate();
  gate.trip('0.15.50');
  const send = us.makeParallelXhr(raw, gate);
  const calls = [];
  const h = send(opts('/write', { onload: () => calls.push('load'), onabort: () => calls.push('abort') }));
  h.abort();
  h.abort();
  await flush();
  assert.deepEqual(calls, ['abort']);
});

test('不會誤觸：426 但錯誤碼不是 SCRIPT_TOO_OLD、其他狀態碼、/api 收到 SCRIPT_TOO_OLD、內容不是 JSON → 不停止', () => {
  const { sent, raw } = rawRecorder();
  const gate = us.createScriptGate();
  const send = us.makeParallelXhr(raw, gate);
  const cases = [
    ['/translate/webpage', 426, JSON.stringify({ error: { code: 'OTHER' } })],
    ['/translate/webpage', 400, tooOldBody()],
    ['/api/settings', 426, tooOldBody()],
    ['/translate/webpage', 426, 'not json'],
  ];
  for (const [p, status, text] of cases) {
    send(opts(p, { onload() {} }));
    sent[sent.length - 1].onload({ status, responseText: text, responseHeaders: '' });
    assert.equal(gate.tripped(), false, `${p} ${status} ${text}`);
  }
});

test('下限版本格式不對（或沒有）也照樣停止，只是不帶 minVersion', async () => {
  const { sent, raw } = rawRecorder();
  const gate = us.createScriptGate();
  const send = us.makeParallelXhr(raw, gate);
  send(opts('/translate/input', { onload() {} }));
  sent[0].onload({ status: 426, responseText: JSON.stringify({ error: { code: 'SCRIPT_TOO_OLD', minVersion: '<b>' } }) });
  assert.equal(gate.tripped(), true);
  assert.equal(gate.minVersion(), null);
  let body = null;
  send(opts('/translate/input', { onload: (r) => { body = JSON.parse(r.responseText); } }));
  await flush();
  assert.deepEqual(body, { error: { code: 'SCRIPT_TOO_OLD', message: 'script too old' } });
});

test('各功能把 SCRIPT_TOO_OLD 換成「腳本太舊」的提示：字幕與網頁翻譯停下（stop），反白、輸入框、寫作、圖片、直播字幕顯示同一句', () => {
  const raw = { status: 426, json: { error: { code: 'SCRIPT_TOO_OLD', message: 'x', minVersion: '0.15.50' } } };
  const err = { kind: 'http', status: 426, code: 'SCRIPT_TOO_OLD' };
  assert.equal(us.stopReasonOf(err), 'scriptOld');
  assert.equal(us.classifyError(err), 'stop');
  assert.equal(us.classifyWebError(err), 'stop');
  assert.equal(us.toastKeyForStatus({ state: 'stopped', stopReason: 'scriptOld' }), 'scriptTooOld');
  assert.equal(us.webStopMessageKey('scriptOld'), 'scriptTooOld');
  assert.equal(us.selectionOutcome(raw).key, 'scriptTooOld');
  assert.equal(us.inputOutcome(raw).key, 'scriptTooOld');
  assert.equal(us.writeOutcome(raw).key, 'scriptTooOld');
  assert.equal(us.imageOutcome(err), 'scriptTooOld');
  assert.deepEqual(us.liveIssueOf(raw), { key: 'scriptTooOld', act: 'stop', code: 'SCRIPT_TOO_OLD' });
});

test('提示文字：繁中、英、日三種語言都有 scriptTooOld（繁中照計畫原文）', () => {
  assert.equal(us.MESSAGES['zh-TW'].scriptTooOld, '腳本太舊，請重新整理這一頁；還是一樣就到設定頁更新腳本');
  assert.match(us.MESSAGES.en.scriptTooOld, /too old/i);
  assert.match(us.MESSAGES.en.scriptTooOld, /settings page/);
  assert.match(us.MESSAGES.ja.scriptTooOld, /古/);
  assert.match(us.MESSAGES.ja.scriptTooOld, /設定ページ/);
  for (const lang of ['zh-TW', 'en', 'ja']) assert.equal(us.t('scriptTooOld', lang), us.MESSAGES[lang].scriptTooOld);
});
