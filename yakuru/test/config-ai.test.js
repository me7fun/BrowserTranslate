'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const {
  AI_PROVIDERS, AI_TASKS, AI_MODELS, AI_DEFAULT_MODEL, AI_DISABLED_MODEL, ALLOWED_MODELS,
  providerOfModel, aiTaskState, defaultConfig, sanitizePatch, validateSettings, toResponseSettings,
  loadOrCreateConfig, createConfigStore, describeFallback, ConfigError,
} = require('../config');

let root;
test.before(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'yakuru-config-ai-test-')); });
test.after(() => { fs.rmSync(root, { recursive: true, force: true }); });

const TOKEN = 'a'.repeat(64);
const freshPath = () => path.join(fs.mkdtempSync(path.join(root, 'c-')), 'config.json');
const readDisk = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));

async function open(content) {
  const p = freshPath();
  if (content) fs.writeFileSync(p, JSON.stringify({ token: TOKEN, ...content }));
  const r = await loadOrCreateConfig(p);
  return { p, r, store: createConfigStore(p, r.config, { preserved: r.preserved }) };
}

const tasksOf = (cfg) => Object.fromEntries(AI_TASKS.map((t) => [t, cfg.models[t]]));
const allTasks = (model) => Object.fromEntries(AI_TASKS.map((t) => [t, model]));
const CLAUDE_DEFAULT = Object.fromEntries(AI_TASKS.map((t) => [t, defaultConfig().models[t]]));
const DEFAULT_AI = { provider: 'claude', accepted: { gpt: false, gemini: false }, saved: { claude: {}, gpt: {}, gemini: {} } };

test('常數、預設值與 providerOfModel', () => {
  assert.deepEqual([...AI_PROVIDERS], ['claude', 'gpt', 'gemini']);
  assert.deepEqual([...AI_TASKS], ['webpage', 'selection', 'input', 'write', 'subtitles']);
  assert.deepEqual([...AI_MODELS.gpt], ['gpt-luna', 'gpt-astra']);
  assert.deepEqual([...AI_MODELS.gemini], ['gemini-helium', 'gemini-carbon', 'gemini-neon']);
  assert.deepEqual({ ...AI_DEFAULT_MODEL }, { gpt: 'gpt-astra', gemini: 'gemini-helium' });
  assert.deepEqual([...ALLOWED_MODELS], ['opus', 'sonnet', 'haiku']);
  assert.deepEqual(defaultConfig().ai, DEFAULT_AI);
  for (const [v, want] of [['haiku', 'claude'], ['gpt-luna', 'gpt'], ['gemini-neon', 'gemini'], ['google', null], ['plamo', null], [AI_DISABLED_MODEL, null], ['gpt', null], [undefined, null]]) {
    assert.equal(providerOfModel(v), want, String(v));
  }
});

test('舊設定檔沒有 ai：照常載入、不改檔、沒有警告', async () => {
  const p = freshPath();
  const text = JSON.stringify({ token: TOKEN, models: { webpage: 'opus', selection: 'google' } });
  fs.writeFileSync(p, text);
  const r = await loadOrCreateConfig(p);
  assert.deepEqual(r.config.ai, DEFAULT_AI);
  assert.equal(r.config.models.webpage, 'opus');
  assert.deepEqual(r.warnings, []);
  assert.equal(fs.readFileSync(p, 'utf8'), text);
});

test('PUT 的 patch 不能改 ai 的任何欄位', () => {
  for (const ai of [{ provider: 'gpt' }, { accepted: { gpt: true } }, { saved: {} }, {}, null]) {
    const { errors, patch } = sanitizePatch({ ai });
    assert.equal(patch, null, JSON.stringify(ai));
    assert.deepEqual(errors, [{ path: 'ai', message: '不認得的欄位' }]);
  }
});

test('update／mutate 帶 ai 不會生效', async () => {
  const { p, store } = await open();
  await store.update({ ai: { provider: 'gpt', accepted: { gpt: true } } });
  await store.mutate(() => ({ ai: { accepted: { gemini: true } } }));
  assert.deepEqual(store.get().ai, DEFAULT_AI);
  assert.deepEqual(readDisk(p).ai, DEFAULT_AI);
});

test('沒同意就換 AI → 錯誤，記憶體與檔案都不變', async () => {
  const { p, store } = await open();
  const before = fs.readFileSync(p);
  const mem = store.get();
  for (const provider of ['gpt', 'gemini']) {
    for (const opts of [undefined, {}, { accept: false }, { accept: 'true' }]) {
      await assert.rejects(store.switchAi(provider, opts), (e) => e instanceof ConfigError && e.code === 'INVALID_SETTINGS' && e.details[0].path === `ai.accepted.${provider}`);
    }
  }
  await assert.rejects(store.switchAi('xyz', { accept: true }), (e) => e.details[0].path === 'ai.provider');
  assert.equal(store.get(), mem);
  assert.deepEqual(fs.readFileSync(p), before);
});

test('換 AI：存回與載入各用途；Google／PLaMo 不動、也不被存進 saved；image、live 不受影響', async () => {
  const { p, store } = await open({ models: { webpage: 'opus', selection: 'google', input: 'plamo' } });
  const r = await store.switchAi('gpt', { accept: true });
  assert.equal(r.previous.ai.provider, 'claude');
  assert.equal(r.settings, store.get());
  assert.deepEqual(tasksOf(r.settings), { webpage: 'gpt-astra', selection: 'google', input: 'plamo', write: 'gpt-astra', subtitles: 'gpt-astra' });
  assert.deepEqual(r.settings.ai.saved.claude, { webpage: 'opus', write: 'sonnet', subtitles: 'sonnet' });
  assert.deepEqual(r.settings.ai.accepted, { gpt: true, gemini: false });
  assert.equal(r.settings.models.image, 'opus');
  assert.equal(r.settings.models.live, 'haiku');
  assert.deepEqual(readDisk(p), JSON.parse(JSON.stringify(store.get())));

  await store.update({ models: { webpage: 'gpt-luna' } });
  await store.switchAi('gemini', { accept: true });
  assert.deepEqual(tasksOf(store.get()), { webpage: 'gemini-helium', selection: 'google', input: 'plamo', write: 'gemini-helium', subtitles: 'gemini-helium' });
  await store.switchAi('gpt');
  assert.equal(store.get().models.webpage, 'gpt-luna');
  await store.switchAi('claude');
  assert.deepEqual(tasksOf(store.get()), { webpage: 'opus', selection: 'google', input: 'plamo', write: 'sonnet', subtitles: 'sonnet' });
});

test('換到沒存過的 claude 用原本的預設；換到現在的 AI 不改模型', async () => {
  const { store } = await open({ ai: { provider: 'gpt', accepted: { gpt: true } }, models: allTasks('gpt-luna') });
  await store.switchAi('gpt');
  assert.deepEqual(tasksOf(store.get()), allTasks('gpt-luna'));
  await store.switchAi('claude');
  assert.deepEqual(tasksOf(store.get()), CLAUDE_DEFAULT);
});

test('驗證：GPT／Gemini 的值要是現在的 AI、已同意、而且是 AI_TASKS；非 claude 時不收 Claude 型號', async () => {
  const { store } = await open();
  const rejects = (models) => assert.rejects(store.update({ models }), (e) => e.details[0].path === `models.${Object.keys(models)[0]}`);
  await rejects({ webpage: 'gpt-astra' });
  await rejects({ webpage: AI_DISABLED_MODEL + 'x' });
  await store.switchAi('gpt', { accept: true });
  await rejects({ webpage: 'gemini-helium' });
  await rejects({ webpage: 'haiku' });
  await rejects({ image: 'gpt-astra' });
  await rejects({ live: 'gpt-luna' });
  await store.update({ models: { webpage: 'google', selection: 'plamo', image: 'sonnet', live: 'opus' } });
  await store.update({ models: { webpage: 'gpt-luna' } });
  assert.equal(store.get().models.webpage, 'gpt-luna');
});

test('PUT 不能把用途設成停用值', () => {
  const { errors } = sanitizePatch({ models: { webpage: AI_DISABLED_MODEL } });
  assert.equal(errors[0].path, 'models.webpage');
});

test('載入不合組合、該 AI 已同意 → 同一個 AI 的預設，檔案不改', async () => {
  const { r, p } = await open({ ai: { provider: 'gemini', accepted: { gemini: true } }, models: { webpage: 'haiku', selection: 'gpt-luna', input: 'google', write: 'nonsense', image: 'gpt-astra' } });
  assert.deepEqual(tasksOf(r.config), { webpage: 'gemini-helium', selection: 'gemini-helium', input: 'google', write: 'gemini-helium', subtitles: 'gemini-helium' });
  assert.equal(r.config.models.image, 'opus');
  assert.equal(readDisk(p).models.selection, 'gpt-luna');
});

test('載入沒同意的組合 → 停用，不換成別家；其他存檔照常、檔案保留原值', async () => {
  const { r, p, store } = await open({ ai: { provider: 'gpt' }, models: { webpage: 'gpt-luna', selection: 'google', input: 'haiku' } });
  assert.deepEqual(tasksOf(r.config), { webpage: AI_DISABLED_MODEL, selection: 'google', input: AI_DISABLED_MODEL, write: AI_DISABLED_MODEL, subtitles: AI_DISABLED_MODEL });
  assert.equal(r.config.models.image, 'opus');
  assert.deepEqual(aiTaskState(r.config, 'webpage'), { provider: 'gpt', model: null, disabled: true, reason: 'AI_NOT_ACCEPTED' });
  assert.equal(toResponseSettings(r.config).models.webpage, AI_DISABLED_MODEL);
  assert.match(describeFallback(r.warnings.find((w) => w.path === 'models.webpage')), /停用/);
  await store.update({ general: { theme: 'dark' } });
  assert.equal(readDisk(p).models.webpage, 'gpt-luna');
  await assert.rejects(store.update({ models: { webpage: 'gpt-astra' } }), ConfigError);

  await store.switchAi('gpt', { accept: true });
  assert.deepEqual(tasksOf(store.get()), { webpage: 'gpt-luna', selection: 'google', input: 'gpt-astra', write: 'gpt-astra', subtitles: 'gpt-astra' });
  const again = await loadOrCreateConfig(p);
  assert.deepEqual(again.config, JSON.parse(JSON.stringify(store.get())));
  assert.deepEqual(again.warnings, []);
});

test('停用時換回 claude：原本的 GPT 選擇記進 saved，停用值不會被存下來', async () => {
  const { store } = await open({ ai: { provider: 'gpt' }, models: { webpage: 'gpt-luna' } });
  await store.switchAi('claude');
  assert.deepEqual(tasksOf(store.get()), CLAUDE_DEFAULT);
  assert.deepEqual(store.get().ai.saved, { claude: {}, gpt: { webpage: 'gpt-luna' }, gemini: {} });
});

test('provider 是 claude 卻讀到 GPT 值（手改或 ai 壞掉）→ 停用，不默默改送 Claude', async () => {
  for (const ai of [undefined, 'broken', { provider: 'xyz' }, { provider: 'claude', accepted: { gpt: true } }]) {
    const { r, p } = await open({ ...(ai === undefined ? {} : { ai }), models: { webpage: 'gpt-astra' } });
    assert.equal(r.config.ai.provider, 'claude', JSON.stringify(ai));
    assert.equal(r.config.models.webpage, AI_DISABLED_MODEL);
    assert.equal(r.config.models.selection, 'haiku');
    assert.equal(aiTaskState(r.config, 'webpage').reason, 'AI_MODEL_MISMATCH');
    assert.equal(readDisk(p).models.webpage, 'gpt-astra');
  }
});

test('ai 壞掉或缺欄位用預設，不讓整份設定失效；saved 只留合法的項目', async () => {
  for (const ai of [null, [], 5, 'x', { provider: 1, accepted: 'yes', saved: 'no' }]) {
    const { r } = await open({ ai, port: 9001 });
    assert.deepEqual(r.config.ai, DEFAULT_AI, JSON.stringify(ai));
    assert.equal(r.config.port, 9001);
  }
  const { r } = await open({ ai: { accepted: { gpt: 'true', gemini: true }, saved: {
    claude: { webpage: 'opus', selection: 'google', image: 'opus', input: 'gpt-luna' },
    gpt: { webpage: 'gpt-luna', write: 'gemini-neon', live: 'gpt-astra' }, gemini: [], other: { webpage: 'x' },
  } } });
  assert.deepEqual(r.config.ai.accepted, { gpt: false, gemini: true });
  assert.deepEqual(r.config.ai.saved, { claude: { webpage: 'opus' }, gpt: { webpage: 'gpt-luna' }, gemini: {} });
});

test('aiTaskState：正常值、非 AI 用途與沒有 ai 的物件；沒經過載入修正的值也擋', () => {
  const cfg = defaultConfig();
  assert.deepEqual(aiTaskState(cfg, 'write'), { provider: 'claude', model: 'sonnet', disabled: false, reason: null });
  cfg.models.webpage = 'google';
  assert.deepEqual(aiTaskState(cfg, 'webpage'), { provider: null, model: 'google', disabled: false, reason: null });
  cfg.models.webpage = 'gpt-astra';
  assert.equal(aiTaskState(cfg, 'webpage').disabled, true);
  cfg.ai.provider = 'gpt';
  assert.equal(aiTaskState(cfg, 'webpage').reason, 'AI_NOT_ACCEPTED');
  cfg.ai.accepted.gpt = true;
  assert.deepEqual(aiTaskState(cfg, 'webpage'), { provider: 'gpt', model: 'gpt-astra', disabled: false, reason: null });
  assert.deepEqual(aiTaskState(cfg, 'image'), { provider: 'claude', model: 'opus', disabled: false, reason: null });
  delete cfg.ai;
  assert.equal(aiTaskState(cfg, 'webpage').disabled, true);
  assert.equal(aiTaskState({}, 'webpage').disabled, true);
});

test('validateSettings 直接收到沒有 ai 的設定：補預設，不報錯', () => {
  const c = { ...defaultConfig(), token: TOKEN };
  delete c.ai;
  const { errors, value } = validateSettings(c);
  assert.deepEqual(errors, []);
  assert.deepEqual(value.ai, DEFAULT_AI);
});
