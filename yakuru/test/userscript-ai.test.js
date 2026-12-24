'use strict';
// 腳本認得 GPT／Gemini（plans/yakuru-other-ai.md「使用者看到的」）：模型名、錯誤碼、暫時改用的提示、反白的等待提示用的模型
const test = require('node:test');
const assert = require('node:assert/strict');
const us = require('../userscript/translate.user.js');
const config = require('../config');

const AI = { 'gpt-luna': 'GPT 5.6 Luna', 'gpt-astra': 'GPT 6 Astra', 'gemini-helium': 'Gemini Helium', 'gemini-carbon': 'Gemini Carbon', 'gemini-neon': 'Gemini Neon' };
const http = (code, status = 503) => ({ kind: 'http', status, code });

test('模型代號和伺服器的清單一致；引擎名稱不寫成 Claude；面板清單與設定都認得', () => {
  assert.deepEqual(Object.keys(AI).sort(), Object.values(config.AI_MODELS).flat().sort());
  for (const [m, name] of Object.entries(AI)) {
    for (const lang of ['zh-TW', 'en', 'ja']) assert.equal(us.engineLabel(m, lang), name);
    assert.equal(us.engineNameOf({ engine: m }), m);
    assert.equal(us.webSettingsView({ models: { webpage: m } }).webpageModel, m);
  }
  assert.deepEqual(us.webModelsOf({ webpageModels: ['gpt-luna', 'gpt-astra', 'gpt-9', 'google'] }), ['gpt-luna', 'gpt-astra', 'google']);
  assert.equal(us.webSettingsView({ models: { webpage: 'ai-disabled' } }).webpageModel, null, '停用的不當成別的模型');
});

test('錯誤碼：三語都有短句；沒裝、沒登入、額度、限流等停下不自動重送；AI_FAILED 只算這一批失敗', () => {
  const stops = { AI_NOT_FOUND: 'aiNotFound', AI_NOT_LOGGED_IN: 'aiNotLoggedIn', AI_MODEL_UNAVAILABLE: 'aiModel', AI_QUOTA: 'aiQuota', AI_RATE_LIMITED: 'aiRateLimited', AI_NOT_ACCEPTED: 'aiNotAccepted', AI_DISABLED: 'aiDisabled' };
  for (const [code, key] of Object.entries(stops)) {
    assert.equal(us.classifyError(http(code, code === 'AI_RATE_LIMITED' ? 429 : 503)), 'stop', code);
    assert.equal(us.stopReasonOf(http(code)), key);
    assert.equal(us.webStopMessageKey(key), key);
    assert.equal(us.toastKeyForStatus({ state: 'stopped', stopReason: key }), key);
  }
  assert.equal(us.classifyError(http('AI_FAILED', 502)), 'fail');
  for (const [code, key] of [...Object.entries(stops), ['AI_FAILED', 'aiFailed']]) {
    for (const lang of ['zh-TW', 'en', 'ja']) assert.ok(us.MESSAGES[lang][key], `${lang} ${key}`);
    const r = { status: 503, json: { error: { code, message: 'x' } } };
    for (const fn of ['selectionOutcome', 'inputOutcome', 'writeOutcome']) assert.equal(us[fn](r).key, key, `${fn} ${code}`);
  }
  for (const v of ['CLAUDE_NOT_FOUND', 'constructor', '', null]) assert.equal(us.aiIssueKey(v), null);
});

test('暫時改用的提示：Claude 照舊；GPT、Gemini 換成名字；拿不到模型就不指名', () => {
  assert.equal(us.fallbackNoteKey('google', 'haiku'), 'fallbackGoogle');
  assert.match(us.t(us.fallbackNoteKey('google', 'gpt-astra'), 'zh-TW'), /^GPT 目前無法使用/);
  assert.match(us.t(us.fallbackNoteKey('plamo', 'gemini-neon'), 'zh-TW'), /^Gemini 目前無法使用/);
  assert.match(us.t(us.fallbackNoteKey('plamo', ''), 'zh-TW'), /^選的 AI 目前無法使用/);
  assert.equal(us.fallbackNoteKey('', 'gpt-astra'), null);
  for (const m of ['gpt-luna', 'gemini-helium', '']) for (const e of ['google', 'plamo']) for (const lang of ['zh-TW', 'en', 'ja']) assert.ok(us.MESSAGES[lang][us.fallbackNoteKey(e, m)]);
});

test('各功能的設定帶自己的模型', () => {
  const s = { models: { selection: 'gpt-luna', input: 'gemini-neon', subtitles: 'gpt-astra' } };
  assert.equal(us.selectionSettingsView(s).model, 'gpt-luna');
  assert.equal(us.inputSettingsView(s).model, 'gemini-neon');
  assert.equal(us.taskModelOf(s, 'subtitles'), 'gpt-astra');
  assert.equal(us.selectionSettingsView({}).model, '');
  assert.deepEqual(['gpt-luna', 'gemini-neon', 'haiku', 'gpt', null].map(us.aiOfModel), ['gpt', 'gemini', '', '', '']);
});

test('隔離檢查沒過的提示不指名 Claude（GPT、Gemini 也會遇到）', () => {
  for (const lang of ['zh-TW', 'en', 'ja']) {
    assert.match(us.MESSAGES[lang].isolationFailed, /AI/);
    assert.doesNotMatch(us.MESSAGES[lang].isolationFailed, /Claude/);
  }
});
