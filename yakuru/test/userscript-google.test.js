'use strict';
// 腳本 0.15.62：各功能可選 Google 翻譯（plans/yakuru-google-all-tasks.md 步驟 4）——反白、輸入框、寫作輔助的錯誤提示、
// 影片字幕停下時的提示、直播字幕的終止錯誤、寫作設定帶 model、設定快照多存 models.write、新提示鍵三語都有。只測純函式；
// 寫作面板選 Google 時的按鈕停用在 userscript-write-browser.test.js。
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const us = require(path.join(__dirname, '..', 'userscript', 'translate.user.js'));

const http = (status, code) => ({ status, json: { error: { code, message: 'x' } } });

test('版本 0.15.62', () => {
  assert.equal(us.VERSION, '0.15.62');
});

test('反白、輸入框、寫作：GOOGLE_UNAVAILABLE／GOOGLE_BAD_RESPONSE → googleUnavailable；GOOGLE_RATE_LIMITED → googleRateLimited', () => {
  for (const fn of [us.selectionOutcome, us.inputOutcome, us.writeOutcome]) {
    assert.equal(fn(http(502, 'GOOGLE_UNAVAILABLE')).key, 'googleUnavailable', fn.name);
    assert.equal(fn(http(502, 'GOOGLE_BAD_RESPONSE')).key, 'googleUnavailable', fn.name);
    assert.equal(fn(http(503, 'GOOGLE_RATE_LIMITED')).key, 'googleRateLimited', fn.name);
    assert.equal(fn(http(503, 'GOOGLE_RATE_LIMITED')).code, 'GOOGLE_RATE_LIMITED', fn.name);
  }
  // 其他照舊
  assert.equal(us.selectionOutcome(http(504, 'TIMEOUT')).key, 'selTimeout');
  assert.equal(us.inputOutcome(http(503, 'QUEUE_FULL')).key, 'inpBusy');
  assert.equal(us.writeOutcome(http(502, 'CLAUDE_EXIT_ERROR')).key, 'wrtFailed');
});

test('寫作：WRITE_ACTION_NEEDS_CLAUDE（400）→ wrtGoogleOnlyTranslate', () => {
  const o = us.writeOutcome(http(400, 'WRITE_ACTION_NEEDS_CLAUDE'));
  assert.deepEqual([o.ok, o.key, o.status, o.code], [false, 'wrtGoogleOnlyTranslate', 400, 'WRITE_ACTION_NEEDS_CLAUDE']);
  assert.equal(us.writeOutcome(http(400, 'INVALID_REQUEST')).key, 'wrtFailed', '其他 400 照舊');
});

test('影片字幕：停止原因 google → googleUnavailable（以前停下卻不提示）', () => {
  assert.equal(us.toastKeyForStatus({ state: 'stopped', stopReason: 'google' }), 'googleUnavailable');
  assert.equal(us.stopReasonOf({ kind: 'http', status: 502, code: 'GOOGLE_UNAVAILABLE' }), 'google');
  assert.equal(us.toastKeyForStatus({ state: 'stopped', stopReason: 'plamo' }), 'plamoUnavailable', '其他照舊');
});

test('直播字幕：三個 GOOGLE_* 是終止錯誤（liveGoogle，不自動重開）；請求回這些碼也停止', () => {
  for (const code of ['GOOGLE_UNAVAILABLE', 'GOOGLE_RATE_LIMITED', 'GOOGLE_BAD_RESPONSE']) {
    assert.equal(us.LIVE_ERROR_KEYS[code], 'liveGoogle', code);
    assert.deepEqual(us.liveStatusOf('error', code), { key: 'liveGoogle', fatal: true }, code);
    assert.deepEqual(us.liveIssueOf(http(502, code)), { key: 'liveGoogle', act: 'stop', code });
  }
  assert.deepEqual(us.liveStatusOf('error', 'SOMETHING_NEW'), { key: 'liveRetry', fatal: false }, '不認得的照舊稍後重試');
});

test('寫作設定 view 帶 model（models.write）；設定快照多存 models.write，讀回來一樣；舊快照沒有 → 空字串', () => {
  const settings = { general: { targetLang: 'zh-TW', uiLang: 'en' }, models: { webpage: 'sonnet', write: 'google' }, write: { enabled: true, shortcut: 'Alt+W', targetLang: 'auto', tone: 'neutral', blockedSites: [] } };
  assert.equal(us.writeSettingsView(settings).model, 'google');
  const snap = us.settingsCacheFrom(settings);
  assert.equal(snap.models.write, 'google');
  assert.equal(snap.models.webpage, 'sonnet');
  assert.equal(us.writeCacheView(JSON.stringify(snap)).model, 'google');
  assert.equal(us.writeSettingsView({ ...settings, models: { webpage: 'sonnet' } }).model, '');
  assert.equal(us.writeSettingsView({ ...settings, models: { write: 'bogus<x>' } }).model, '', '不認得的值不收');
  assert.equal(us.writeSettingsView(null).model, '');
});

test('新提示鍵三語都有：googleRateLimited、wrtGoogleOnlyTranslate、liveGoogle、wrtActTranslateGoogle', () => {
  for (const lang of ['zh-TW', 'en', 'ja']) {
    for (const k of ['googleRateLimited', 'wrtGoogleOnlyTranslate', 'liveGoogle', 'wrtActTranslateGoogle', 'googleUnavailable']) {
      assert.equal(typeof us.MESSAGES[lang][k], 'string', `${lang} ${k}`);
      assert.ok(us.MESSAGES[lang][k].trim(), `${lang} ${k}`);
    }
  }
  assert.match(us.t('wrtGoogleOnlyTranslate', 'zh-TW'), /Google/);
  // D4：參考內容可以貼但不送出，面板狀態列（也是 WRITE_ACTION_NEEDS_CLAUDE 的提示）要說明
  assert.match(us.t('wrtGoogleOnlyTranslate', 'zh-TW'), /只能用「翻譯」.*需要 Claude；參考內容不會送出。$/);
  assert.match(us.t('wrtGoogleOnlyTranslate', 'en'), /Reference text isn't sent\.$/);
  assert.match(us.t('wrtGoogleOnlyTranslate', 'ja'), /参考内容は送られません。$/);
  assert.match(us.t('liveGoogle', 'en'), /Google/);
});
