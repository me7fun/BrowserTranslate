'use strict';
// 腳本 0.14.0：網頁、反白、輸入框、影片字幕選了本機 PLaMo 3 而本機模型無法使用時（伺服器回 PLAMO_MISSING／PLAMO_LOAD_FAILED／
// PLAMO_CRASHED，反白與輸入框另含 PLAMO_NOT_READY），顯示「本機翻譯模型無法使用」提示（plans/imt-lite-plamo-all.md 修訂 5）。
// 只測純函式；其他錯誤碼的分類不變。
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const us = require(path.join(__dirname, '..', 'userscript', 'translate.user.js'));

const http = (status, code) => ({ status, json: { error: { code, message: 'x' } } });

test('0.14.0 字幕／網頁：PLAMO_MISSING／LOAD_FAILED／CRASHED → 停下（stop，原因 plamo）並顯示 plamoUnavailable；PLAMO_NOT_READY、單段失敗照一般失敗；Claude 的錯誤碼分類不變', () => {
  for (const code of ['PLAMO_MISSING', 'PLAMO_LOAD_FAILED', 'PLAMO_CRASHED']) {
    const e = { kind: 'http', status: 503, code };
    assert.equal(us.stopReasonOf(e), 'plamo', code);
    assert.equal(us.classifyError(e), 'stop', code);
    assert.equal(us.webStopReasonOf(e), 'plamo', code);
  }
  assert.equal(us.toastKeyForStatus({ state: 'stopped', stopReason: 'plamo' }), 'plamoUnavailable');
  assert.equal(us.webStopMessageKey('plamo'), 'plamoUnavailable');
  assert.equal(us.classifyError({ kind: 'http', status: 503, code: 'PLAMO_NOT_READY' }), 'fail', '載入中逾時：一般失敗（不停下）');
  assert.equal(us.classifyError({ kind: 'http', status: 502, code: 'PLAMO_TRUNCATED' }), 'fail');
  assert.equal(us.classifyError({ kind: 'http', status: 504, code: 'TIMEOUT' }), 'retry', '整個請求逾時沿用 TIMEOUT');
  assert.equal(us.classifyError({ kind: 'http', status: 503, code: 'QUEUE_FULL' }), 'backoff', '本機排隊滿沿用 QUEUE_FULL');
  assert.equal(us.stopReasonOf({ kind: 'http', status: 503, code: 'ISOLATION_CHECK_FAILED' }), 'isolation');
  assert.equal(us.toastKeyForStatus({ state: 'stopped', stopReason: 'isolation' }), 'isolationFailed');
});

test('Google 翻譯引擎（plans/imt-lite-google.md）：GOOGLE_UNAVAILABLE／BAD_RESPONSE → 停下（原因 google）並顯示 googleUnavailable；GOOGLE_RATE_LIMITED → 退避', () => {
  for (const code of ['GOOGLE_UNAVAILABLE', 'GOOGLE_BAD_RESPONSE']) {
    const e = { kind: 'http', status: 502, code };
    assert.equal(us.stopReasonOf(e), 'google', code);
    assert.equal(us.classifyError(e), 'stop', code);
    assert.equal(us.webStopReasonOf(e), 'google', code);
  }
  assert.equal(us.webStopMessageKey('google'), 'googleUnavailable');
  assert.equal(us.classifyError({ kind: 'http', status: 503, code: 'GOOGLE_RATE_LIMITED' }), 'backoff');
});

test('0.14.0 反白、輸入框：PLAMO_MISSING／LOAD_FAILED／CRASHED／NOT_READY → plamoUnavailable；PLaMo 回的 dictionary:false 一般翻譯照常收', () => {
  for (const code of ['PLAMO_MISSING', 'PLAMO_LOAD_FAILED', 'PLAMO_CRASHED', 'PLAMO_NOT_READY']) {
    assert.deepEqual(us.selectionOutcome(http(503, code)), { ok: false, key: 'plamoUnavailable', status: 503, code }, code);
    assert.deepEqual(us.inputOutcome(http(503, code)), { ok: false, key: 'plamoUnavailable', status: 503, code }, code);
  }
  assert.equal(us.selectionOutcome(http(502, 'PLAMO_TRUNCATED')).key, 'selFailed');
  assert.equal(us.inputOutcome(http(504, 'TIMEOUT')).key, 'inpTimeout');
  const ok = us.selectionOutcome({ status: 200, json: { kind: 'text', translation: '譯', dictionary: false } });
  assert.deepEqual(ok, { ok: true, result: { kind: 'text', translation: '譯' }, cached: false });
});

test('Codex#1 matchWebItems：伺服器標 fallback:true 的段保留這個標記（其他段的形狀不變）', () => {
  const sent = [{ id: 'a', text: 'x' }, { id: 'b', text: 'y' }];
  assert.deepEqual(us.matchWebItems(sent, [{ id: 'a', text: 'x', fallback: true }, { id: 'b', text: '譯:y', fallback: 'yes' }]),
    [{ id: 'a', text: 'x', fallback: true }, { id: 'b', text: '譯:y' }]);
});

test('0.14.0 提示文字三語都有，寫明去設定頁「模型」分頁或改回 Claude；版本 0.14.5', () => {
  for (const lang of ['zh-TW', 'en', 'ja']) {
    const s = us.t('plamoUnavailable', lang);
    assert.ok(typeof s === 'string' && s.trim() && s !== 'plamoUnavailable', lang);
    assert.match(s, /Claude/, lang);
  }
  assert.match(us.t('plamoUnavailable', 'zh-TW'), /模型/);
  assert.match(us.t('plamoUnavailable', 'en'), /Models/);
  assert.match(us.t('plamoUnavailable', 'ja'), /モデル/);
  assert.equal(us.VERSION, '0.15.52');
});
