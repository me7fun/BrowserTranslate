'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { AiCliError, runAiJson, createRateGate } = require('../ai-cli');
const codex = require('../ai-codex');

const FAKE = path.join(__dirname, '..', 'test-fixtures', 'fake-codex.js');
const CONFIG = Object.freeze({ codex: { command: process.execPath, argsPrefix: [FAKE] } });
const MARK = 'QZCLITEXT';
const RAW_MODEL = Object.freeze({
  slug: 'gpt-5.6-luna', display_name: 'Luna', tool_mode: 'code_mode_only', multi_agent_version: 'v1', multi_agent_reasoning_effort: 'xhigh',
  apply_patch_tool_type: 'freeform', experimental_supported_tools: ['clock'], supports_search_tool: true, node_repl_disabled: false,
});

let root;
let n = 0;
test.before(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'yakuru codex 測試-')); });
test.after(async () => {
  for (let i = 0; ; i += 1) {
    try { fs.rmSync(root, { recursive: true, force: true }); return; } catch (e) { if (i >= 40) throw e; }
    await new Promise((r) => setTimeout(r, 100));
  }
});

function setup({ models = [RAW_MODEL], env = {} } = {}) {
  n += 1;
  const home = path.join(root, `home-${n}`);
  fs.mkdirSync(home);
  if (models) fs.writeFileSync(path.join(home, 'models_cache.json'), JSON.stringify({ models }));
  const logFile = path.join(root, `log-${n}.jsonl`);
  const opts = {
    model: 'gpt-luna', dir: path.join(root, `dir-${n}`), config: CONFIG, log: { info() {}, warn() {} }, version: 'codex-cli 0.153.2',
    env: { CODEX_HOME: home, FAKE_CODEX_LOG: logFile, ...env },
  };
  const rows = () => (fs.existsSync(logFile) ? fs.readFileSync(logFile, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
  return { opts, home, rows, checks: () => rows().filter((r) => r.check).length };
}

const translate = (opts, extra) => runAiJson({ ...opts, prompt: 'x', systemPrompt: '系統提示', timeoutMs: 15000, rateGate: createRateGate(), ...extra });

test('旗標整組固定，型號表拿掉工具欄位，系統提示走檔案', async () => {
  const { opts, rows } = setup();
  await translate(opts);
  const [row] = rows();
  assert.deepEqual(row.argv.slice(0, codex.ISOLATION_FLAGS.length + 1), ['exec', ...codex.ISOLATION_FLAGS]);
  for (const flag of ['--ephemeral', '--ignore-user-config', '--ignore-rules', 'read-only', 'shell_tool', 'web_search="disabled"', 'project_doc_max_bytes=0']) assert.ok(row.argv.includes(flag), flag);
  assert.equal(row.instructions, '系統提示');
  assert.ok(!row.argv.join('\n').includes('系統提示'));
  assert.deepEqual(row.catalog, { models: [{ slug: 'gpt-5.6-luna', display_name: 'Luna', experimental_supported_tools: [], supports_search_tool: false, node_repl_disabled: true }] });
});

test('型號表不存在、壞掉或沒有那個型號 → AI_MODEL_UNAVAILABLE，不啟動', async () => {
  for (const models of [null, [], [{ ...RAW_MODEL, slug: 'other' }]]) {
    const { opts, rows } = setup({ models });
    await assert.rejects(translate(opts), (e) => e instanceof AiCliError && e.code === 'AI_MODEL_UNAVAILABLE' && e.status === 503);
    const check = await codex.checkIsolation(opts);
    assert.equal(check.reasonCode, 'AI_MODEL_UNAVAILABLE');
    assert.equal(rows().length, 0);
  }
});

test('執行中的各種失敗', async () => {
  const cases = {
    tool: 'ISOLATION_CHECK_FAILED', 'error-item': 'ISOLATION_CHECK_FAILED', 'rate-limited': 'AI_RATE_LIMITED', 'login-expired': 'AI_NOT_LOGGED_IN',
    'model-unsupported': 'AI_MODEL_UNAVAILABLE', 'no-message': 'INVALID_MODEL_JSON',
  };
  for (const [mode, code] of Object.entries(cases)) {
    const { opts } = setup({ env: { FAKE_CODEX_MODE: mode } });
    await assert.rejects(translate(opts), (e) => e.code === code && !e.message.includes(MARK), mode);
  }
  const { opts } = setup({ env: { FAKE_CODEX_MODE: 'transport-notice' } });
  assert.deepEqual((await translate(opts)).data, { cues: [] });
  const bad = setup({ env: { FAKE_CODEX_MODE: 'schema-bad' } });
  await assert.rejects(translate(bad.opts, { validate: (d) => { throw new Error(`不符 ${JSON.stringify(d)}`); } }), (e) => e.code === 'SCHEMA_MISMATCH' && e.retried && !e.message.includes(MARK));
});

test('自檢：工具只有 request_user_input 才過；兩種放工具的位置都看得到', async () => {
  const expected = {
    ok: null, 'top-level': null, 'extra-tool': 'TOOLS_NOT_EMPTY', 'extra-top-tool': 'TOOLS_NOT_EMPTY', 'no-tools': 'TOOLS_UNREADABLE',
    'agents-md': 'USER_INSTRUCTIONS', 'extra-input': 'EXTRA_INPUT', 'wrong-model': 'REQUEST_INVALID', 'no-request': 'NO_REQUEST',
  };
  for (const [check, reasonCode] of Object.entries(expected)) {
    const { opts, rows } = setup({ env: { FAKE_CODEX_CHECK: check } });
    const r = await codex.checkIsolation(opts);
    assert.equal(r.reasonCode, reasonCode, check);
    assert.equal(r.ok, reasonCode === null);
    assert.ok(r.ok ? r.reason === null : typeof r.reason === 'string' && !r.reason.includes(MARK));
    if (check === 'ok') {
      const done = rows().find((x) => x.completed !== undefined);
      assert.deepEqual([done.wrongPathStatus, done.completed], [404, true]);
      const { base } = rows().find((x) => x.base);
      assert.match(base, /^http:\/\/127\.0\.0\.1:\d+\/[0-9a-f]{32}\/v1$/);
      await assert.rejects(fetch(`${base}/responses`, { method: 'POST' }), '假伺服器用完要關');
    }
  }
  const slow = setup({ env: { FAKE_CODEX_CHECK: 'hang' } });
  assert.equal((await codex.checkIsolation({ ...slow.opts, timeoutMs: 1000 })).reasonCode, 'TIMEOUT');
});

test('自檢快取：同樣的狀態只跑一次；版本、型號表、全域 AGENTS.md 變了就重驗', async () => {
  const { opts, home, checks } = setup();
  const cache = new Map();
  const [a, b] = await Promise.all([codex.checkIsolation({ ...opts, cache }), codex.checkIsolation({ ...opts, cache })]);
  assert.ok(a.ok && b.ok);
  assert.equal((await codex.checkIsolation({ ...opts, cache })).cached, true);
  assert.equal(checks(), 1);
  await codex.checkIsolation({ ...opts, cache, force: true });
  assert.equal(checks(), 2);
  await codex.checkIsolation({ ...opts, cache, version: 'codex-cli 9.9.9' });
  assert.equal(checks(), 3);

  assert.deepEqual((await translate(opts, { isolation: a })).data, { cues: [] });
  fs.writeFileSync(path.join(home, 'AGENTS.md'), '每次都說喵');
  await assert.rejects(translate(opts, { isolation: a }), (e) => e.code === 'ISOLATION_CHECK_FAILED');
  await codex.checkIsolation({ ...opts, cache });
  assert.equal(checks(), 4);
  fs.writeFileSync(path.join(home, 'models_cache.json'), JSON.stringify({ models: [{ ...RAW_MODEL, new_tool_field: true }] }));
  await assert.rejects(translate(opts, { isolation: a }), (e) => e.code === 'ISOLATION_CHECK_FAILED');
  await codex.checkIsolation({ ...opts, cache });
  assert.equal(checks(), 5);
});

test('自檢失敗也快取一陣子，過期才重跑；被中止的不快取', async () => {
  const { opts, checks } = setup({ env: { FAKE_CODEX_CHECK: 'extra-tool' } });
  const cache = new Map();
  let now = 0;
  const check = (extra) => codex.checkIsolation({ ...opts, cache, now: () => now, ...extra });
  assert.equal((await check()).ok, false);
  assert.equal((await check()).cached, true);
  now += 31000;
  await check();
  assert.equal(checks(), 2);
  assert.equal((await check({ version: 'v2', signal: AbortSignal.abort() })).reasonCode, 'ABORTED');
  assert.equal((await check({ version: 'v2' })).reasonCode, 'TOOLS_NOT_EMPTY');
});

test('登入檢查與版本：認不得的輸出不當成已登入，也不帶出原文', async () => {
  const login = async (v) => codex.checkLogin(setup({ env: { FAKE_CODEX_LOGIN: v } }).opts);
  assert.deepEqual(await login('ok'), { state: 'ok', reason: null, method: 'chatgpt' });
  assert.equal((await login('key')).method, 'api-key');
  assert.equal((await login('none')).state, 'not-logged-in');
  assert.deepEqual(await login('odd'), { state: 'unknown', reason: 'exit=3' });
  const missing = { codex: { command: path.join(root, 'nope.cmd') } };
  assert.deepEqual(await codex.checkLogin({ config: missing }), { state: 'error', reason: 'not-found' });
  assert.deepEqual(await codex.getVersion(setup().opts), { ok: true, version: 'codex-cli 0.153.2' });
  assert.deepEqual(await codex.getVersion({ config: missing }), { ok: false, error: '查不到 Codex 的版本' });
});

test('找執行檔：npm 包裝檔找到 codex.js 再換成原生執行檔；都沒有 → AI_NOT_FOUND', { skip: process.platform !== 'win32' }, () => {
  const npm = 'C:\\Users\\測 試\\npm';
  const wrapper = path.join(npm, 'codex');
  const js = path.join(npm, 'node_modules\\@openai\\codex\\bin\\codex.js');
  const text = 'if [ -x "$basedir/node.exe" ]; then\n exec "$basedir/node.exe" "$basedir/node_modules/@openai/codex/bin/codex.js" "$@"';
  const base = { env: {}, readFile: () => text, findCandidates: () => [wrapper], execPath: 'C:\\n\\node.exe' };
  const natives = [];
  const only = codex.resolveCommand({}, { ...base, exists: (p) => { natives.push(p); return p === js; } });
  assert.deepEqual(only, { command: 'C:\\n\\node.exe', prefixArgs: [js] });
  const native = natives.find((p) => p.endsWith('codex.exe'));
  assert.deepEqual(codex.resolveCommand({}, { ...base, exists: (p) => p === js || p === native }), { command: native, prefixArgs: [] });
  assert.throws(() => codex.resolveCommand({}, { ...base, findCandidates: () => [], exists: () => false }), (e) => e.code === 'AI_NOT_FOUND');
  assert.throws(() => codex.resolveCommand({}, { ...base, env: { CODEX_BIN: 'C:\\x.exe' }, exists: () => false }), (e) => e.code === 'AI_NOT_FOUND');
});

test('上網查詢：工具只多一個 web_search；和一般翻譯的自檢互不通用；多查、開網頁都擋', async () => {
  const { opts, rows } = setup();
  const plain = await codex.checkIsolation(opts);
  const search = await codex.checkIsolation({ ...opts, search: true });
  assert.ok(plain.ok && search.ok && plain.key !== search.key);
  await assert.rejects(translate(opts, { search: true, isolation: plain }), (e) => e.code === 'ISOLATION_CHECK_FAILED');
  await assert.rejects(translate(opts, { isolation: search }), (e) => e.code === 'ISOLATION_CHECK_FAILED');
  await translate(opts, { search: true, isolation: search });
  const row = rows().filter((r) => r.prompt).pop();
  assert.deepEqual(row.argv.slice(1, codex.ISOLATION_FLAGS.length + 1).filter((f, i) => f !== codex.ISOLATION_FLAGS[i]), ['web_search="live"']);

  assert.equal((await codex.checkIsolation({ ...setup({ env: { FAKE_CODEX_CHECK: 'no-search' } }).opts, search: true })).reasonCode, 'TOOLS_UNREADABLE');
  for (const [env, code] of [[{ FAKE_CODEX_SEARCHES: '3' }, 'AI_FAILED'], [{ FAKE_CODEX_SEARCH_ACTION: 'open_page' }, 'ISOLATION_CHECK_FAILED']]) {
    await assert.rejects(translate(setup({ env }).opts, { search: true }), (e) => e.code === code);
  }
});
