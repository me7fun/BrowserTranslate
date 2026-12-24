'use strict';
/* claude.js 的計費來源：環境變數、API 錯誤分類、額度用完改月費重送、方案（plans/yakuru-api-credit.md）。
   斷言只比布林：這台電腦可能真的設了金鑰，失敗訊息不能把它印出來。 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const claude = require('../claude');
const { createWarmPool } = require('../claude-pool');

const FAKE = path.join(__dirname, '..', 'test-fixtures', 'fake-claude.js');
const CONFIG = Object.freeze({ claude: { command: process.execPath, argsPrefix: [FAKE] } });
const KEY = 'sk-ant-api03-FAKEQZKEY-0000-wxyz';
const CLI_TEXT = 'QZCLITEXT';
const quiet = { info: () => {}, warn: () => {} };

let root;
let seq = 0;
test.before(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'yakuru-billing-')); });
test.after(() => { fs.rmSync(root, { recursive: true, force: true }); });

const has = (env, name) => Object.keys(env).some((k) => k.toUpperCase() === name);

function fakeBilling({ credit = true, gen = 7, bare = false } = {}) {
  const calls = { lease: [], cost: [], exhausted: [], errors: [] };
  let on = credit;
  return {
    calls,
    lease(opts = {}) {
      calls.lease.push(opts.subscriptionOnly === true ? 'subscription-only' : 'any');
      if (!on || opts.subscriptionOnly === true) return { source: 'subscription', gen: null, env: { ANTHROPIC_AUTH_TOKEN: undefined } };
      return { source: 'credit', gen, env: { ANTHROPIC_API_KEY: KEY, CLAUDE_CODE_MAX_RETRIES: '1' }, ...(bare ? { bare } : {}) };
    },
    addCost(g, usd) { calls.cost.push([g, usd]); },
    exhausted(g, reason) { calls.exhausted.push([g, reason]); on = false; return true; },
    noteApiError(g, code) { calls.errors.push([g, code]); },
    reenable() { on = true; },
  };
}

function setup(keyResult, billing, extraEnv = {}, extra = {}) {
  const logFile = path.join(root, `log-${seq += 1}.log`);
  const opts = {
    prompt: '請翻譯\n<input>\n{"cues":[{"id":"1","text":"あ"}]}\n</input>', model: 'haiku', timeoutMs: 20000, config: CONFIG,
    systemPrompt: 'S', log: quiet, cwd: path.join(root, 'cwd'), billing,
    env: { FAKE_CLAUDE_LOG: logFile, FAKE_CLAUDE_KEY_RESULT: keyResult, FAKE_CLAUDE_COST: '0.01', ...extraEnv }, ...extra,
  };
  const rows = () => fs.readFileSync(logFile, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l))
    .filter((r) => r.kind === 'json' || r.kind === 'work-terms' || r.kind === 'work-title');
  return { opts, rows };
}

const IMAGE = { mediaType: 'image/png', base64: Buffer.from('x').toString('base64') };
const ROUTES = [
  ['runClaudeJson', (o) => claude.runClaudeJson(o)],
  ['runClaudeJsonStream', (o) => claude.runClaudeJsonStream(o)],
  ['runClaudeJsonFast', (o) => claude.runClaudeJsonFast(o)],
  ['runClaudeImageJson', (o) => claude.runClaudeImageJson({ ...o, prompt: 'width=100 height=100', image: IMAGE })],
  ['runClaudeSearchJson', (o) => claude.runClaudeSearchJson(o)],
];

test('childEnv：繼承來的 ANTHROPIC_API_KEY 不分大小寫一律拿掉；沒有金鑰模式時其他變數原樣保留', () => {
  const src = { anthropic_api_key: 'x', ANTHROPIC_API_KEY: 'y', Anthropic_Api_Key: 'z', ANTHROPIC_AUTH_TOKEN: 't', ANTHROPIC_BASE_URL: 'u', CLAUDE_CODE_USE_BEDROCK: '1', PATH: 'p' };
  const env = claude.childEnv({ EXTRA: '1' }, src);
  assert.equal(has(env, 'ANTHROPIC_API_KEY'), false);
  assert.deepEqual(env, { ANTHROPIC_AUTH_TOKEN: 't', ANTHROPIC_BASE_URL: 'u', CLAUDE_CODE_USE_BEDROCK: '1', PATH: 'p', EXTRA: '1' });
});

test('childEnv：帶金鑰時拿掉會搶先或改送別處的變數；CLAUDE_CONFIG_DIR 等保留', () => {
  const src = {
    anthropic_api_key: 'inherited', ANTHROPIC_AUTH_TOKEN: 't', Anthropic_Base_Url: 'u', ANTHROPIC_CUSTOM_HEADERS: 'h', ANTHROPIC_PROFILE: 'p',
    CLAUDE_CODE_OAUTH_TOKEN: 'o', CLAUDE_CODE_USE_BEDROCK: '1', claude_code_use_vertex: '1', CLAUDE_CODE_USE_SOMETHING_NEW: '1',
    CLAUDE_CONFIG_DIR: 'D:\\cfg', PATH: 'p',
  };
  const env = claude.childEnv({ ANTHROPIC_API_KEY: KEY }, src);
  assert.deepEqual(Object.keys(env).sort(), ['ANTHROPIC_API_KEY', 'CLAUDE_CONFIG_DIR', 'PATH']);
  assert.equal(env.ANTHROPIC_API_KEY === KEY, true);
});

test('childEnv：extra 的值是 undefined＝刪掉（不分大小寫），不會變成字串 "undefined"', () => {
  const env = claude.childEnv({ ANTHROPIC_AUTH_TOKEN: undefined, KEEP: 'k' }, { Anthropic_Auth_Token: 't', PATH: 'p' });
  assert.deepEqual(env, { PATH: 'p', KEEP: 'k' });
});

test('subscriptionEnv：列出要拿掉的其他計費來源（含萬用的 CLAUDE_CODE_USE_*），不碰登入用的 CLAUDE_CODE_OAUTH_TOKEN 與閘道網址', () => {
  const src = { CLAUDE_CODE_USE_BEDROCK: '1', claude_code_use_foundry: '1', ANTHROPIC_PROFILE: 'p', CLAUDE_CODE_OAUTH_TOKEN: 'o', ANTHROPIC_BASE_URL: 'u', PATH: 'p' };
  const env = claude.childEnv(claude.subscriptionEnv(src), src);
  assert.deepEqual(Object.keys(env).sort(), ['ANTHROPIC_BASE_URL', 'CLAUDE_CODE_OAUTH_TOKEN', 'PATH']);
});

test('classifyApiError：額度不足只認實測的開頭與官方那句；其他錯誤各有代碼；不是錯誤或看不出來 → null', () => {
  const e = (fields) => ({ type: 'result', subtype: 'success', is_error: true, result: '', ...fields });
  const cases = [
    [{ result: 'Credit balance is too low', api_error_status: 400 }, 'credit-exhausted'],
    [{ result: 'Credit balance too low · Add funds' }, 'credit-exhausted'],
    [{ result: 'API Error: 400 Your credit balance is too low to access the Anthropic API. Please go to Plans', api_error_status: 400 }, 'credit-exhausted'],
    [{ result: 'the words credit balance is too low appear here', api_error_status: 400 }, 'other'],
    [{ result: 'API Error: 400 You have reached your specified API usage limits.', api_error_status: 400, api_error_type: 'invalid_request_error' }, 'spend-limit'],
    [{ result: 'x', api_error_status: 402, api_error_type: 'billing_error' }, 'billing'],
    [{ result: 'x', api_error_status: 401 }, 'auth'],
    [{ result: 'x', api_error_status: 403 }, 'permission'],
    [{ result: 'x', api_error_status: 429 }, 'rate-limit'],
    [{ result: 'x', api_error_status: 529 }, 'overloaded'],
    [{ result: 'x', api_error_status: 500 }, 'server'],
    [{ result: 'x', api_error_status: null, api_error: 'connection_failed' }, 'connection'],
    [{ result: 'fake failure', subtype: 'error_during_execution' }, null],
  ];
  for (const [fields, want] of cases) assert.equal(claude.classifyApiError(e(fields)), want, JSON.stringify(fields));
  assert.equal(claude.classifyApiError(e({ is_error: false, result: 'Credit balance is too low' })), null, '譯文剛好是這句不算');
  for (const v of [null, undefined, 'x', []]) assert.equal(claude.classifyApiError(v), null);
});

test('interpretEnvelope（直播用）：錯誤附上代碼，訊息照舊逐字不變', () => {
  const o = claude.interpretEnvelope({ subtype: 'success', is_error: true, result: 'Credit balance is too low', api_error_status: 400 }, null);
  assert.deepEqual([o.ok, o.retryable, o.code, o.message, o.apiError],
    [false, false, 'CLAUDE_EXIT_ERROR', 'claude 回報錯誤（success）：Credit balance is too low', 'credit-exhausted']);
});

for (const [name, run] of ROUTES) {
  test(`${name}：額度用完 → 取消一次、同一批用月費重送一次成功；月費那次的費用不算`, async () => {
    const billing = fakeBilling();
    const { opts, rows } = setup('exhausted', billing, { FAKE_CLAUDE_KEY_ERROR_COST: '0.003' });
    const res = await run(opts);
    assert.equal(res.retried, false, '不佔格式重試');
    assert.deepEqual(rows().map((r) => r.apiKey), [true, false]);
    assert.equal(rows()[0].prompt, rows()[1].prompt, '同一份提示，不加重試說明');
    assert.deepEqual(billing.calls.exhausted, [[7, 'credit-exhausted']]);
    assert.deepEqual(billing.calls.lease, ['any', 'subscription-only']);
    assert.deepEqual(billing.calls.cost, [[7, 0.003]], '出錯那次也算');
  });

  test(`${name}：金鑰無效 → 不取消、不重送、固定訊息不含 CLI 原文與金鑰`, async () => {
    const billing = fakeBilling();
    const { opts, rows } = setup('auth', billing);
    const err = await run(opts).then(() => null, (e) => e);
    assert.equal(err.code, 'CLAUDE_EXIT_ERROR');
    assert.equal(err.message, claude.CREDIT_ERROR_MESSAGES.auth);
    const shown = JSON.stringify({ ...err, m: err.message, s: err.stack });
    assert.deepEqual([shown.includes(CLI_TEXT), shown.includes('QZKEY')], [false, false]);
    assert.equal(rows().length, 1);
    assert.deepEqual(billing.calls.exhausted, []);
    assert.deepEqual(billing.calls.errors, [[7, 'auth']]);
  });

  test(`${name}：金鑰模式成功 → 費用記一次、只啟動一次`, async () => {
    const billing = fakeBilling();
    const { opts, rows } = setup('ok', billing);
    await run(opts);
    assert.deepEqual(rows().map((r) => r.apiKey), [true]);
    assert.deepEqual(billing.calls.cost, [[7, 0.01]]);
  });
}

test('402、403、429、529、自設上限、連不上：都不取消、不重送，各有自己的固定訊息', async () => {
  const seen = new Set();
  for (const kind of ['billing', 'permission', 'rate-limit', 'overloaded', 'spend-limit', 'connection']) {
    const billing = fakeBilling();
    const { opts, rows } = setup(kind, billing);
    const err = await claude.runClaudeJson(opts).then(() => null, (e) => e);
    assert.equal(err.message, claude.CREDIT_ERROR_MESSAGES[kind], kind);
    assert.deepEqual([rows().length, billing.calls.exhausted.length, billing.calls.errors[0][1]], [1, 0, kind]);
    seen.add(err.message);
  }
  assert.equal(seen.size, 6);
});

test('金鑰模式的其他 CLI 失敗（結束碼、輸出不是外殼、is_error 沒有 API 代碼）：訊息固定、不放原文；逾時不取消', async () => {
  for (const mode of ['leak-stderr', 'leak-envelope', 'leak-result']) {
    const billing = fakeBilling();
    const { opts } = setup('ok', billing, { FAKE_CLAUDE_MODE: mode });
    const err = await claude.runClaudeJson({ ...opts, prompt: '<input>\n{"cues":[{"id":"1","text":"QZLEAK"}]}\n</input>' }).then(() => null, (e) => e);
    assert.equal(err.message.includes('QZLEAK'), false, mode);
    assert.equal(err.message, claude.CREDIT_ERROR_MESSAGES.unknown, mode);
  }
  const billing = fakeBilling();
  const { opts } = setup('ok', billing, { FAKE_CLAUDE_MODE: 'hang', FAKE_CLAUDE_MAX_LIFE_MS: '15000' });
  const err = await claude.runClaudeJson({ ...opts, timeoutMs: 1500 }).then(() => null, (e) => e);
  assert.equal(err.code, 'TIMEOUT');
  assert.deepEqual([billing.calls.exhausted.length, billing.calls.errors.length, billing.calls.cost.length], [0, 0, 0]);
});

test('格式重試：兩次都記費用、每次都重新拿計費來源', async () => {
  const billing = fakeBilling();
  const { opts } = setup('ok', billing, { FAKE_CLAUDE_MODE: 'bad-once' });
  const res = await claude.runClaudeJson(opts);
  assert.equal(res.retried, true);
  assert.deepEqual(billing.calls.cost, [[7, 0.01], [7, 0.01]]);
  assert.deepEqual(billing.calls.lease, ['any', 'any']);
});

test('用完改月費之後的格式重試也走月費，就算這時使用者又打勾', async () => {
  const billing = fakeBilling();
  const real = billing.exhausted;
  billing.exhausted = (...a) => { const r = real(...a); billing.reenable(); return r; };
  const { opts, rows } = setup('exhausted', billing, { FAKE_CLAUDE_MODE: 'bad-once' });
  const res = await claude.runClaudeJson(opts);
  assert.equal(res.retried, true);
  assert.deepEqual(rows().map((r) => r.apiKey), [true, false, false]);
  assert.deepEqual(billing.calls.lease, ['any', 'subscription-only', 'subscription-only']);
});

test('重送沿用同一個期限：額度不足回來時已經過了期限 → TIMEOUT，不再啟動', async () => {
  const billing = fakeBilling();
  const { opts, rows } = setup('exhausted', billing);
  const real = billing.exhausted;
  billing.exhausted = (...a) => { const end = Date.now() + 2600; while (Date.now() < end); return real(...a); };
  const err = await claude.runClaudeJson({ ...opts, timeoutMs: 2500 }).then(() => null, (e) => e);
  assert.equal(err.code, 'TIMEOUT');
  assert.equal(rows().length, 1);
});

test('改月費重送時月費沒登入 → CLAUDE_NOT_LOGGED_IN、onNotLoggedIn 叫一次（後面的備援照舊）', async () => {
  let calls = 0;
  const { opts, rows } = setup('exhausted', fakeBilling(), { FAKE_CLAUDE_AUTH: 'not-logged-in' });
  const err = await claude.runClaudeJson({ ...opts, onNotLoggedIn: () => { calls += 1; } }).then(() => null, (e) => e);
  assert.equal(err.code, 'CLAUDE_NOT_LOGGED_IN');
  assert.deepEqual([calls, rows().length], [1, 2]);
});

test('月費（lease 回月費）與沒傳 billing：錯誤訊息逐字和以前一樣、不記費用、不記錯誤', async () => {
  for (const billing of [undefined, fakeBilling({ credit: false })]) {
    const { opts, rows } = setup('ok', billing, { FAKE_CLAUDE_MODE: 'is-error' });
    const err = await claude.runClaudeJson(opts).then(() => null, (e) => e);
    assert.equal(err.message, 'claude 回報錯誤（error_during_execution）：fake failure');
    assert.deepEqual(rows().map((r) => r.apiKey), [false]);
    if (billing) assert.deepEqual([billing.calls.cost.length, billing.calls.errors.length], [0, 0]);
  }
});

test('預熱池：真的拿到預熱行程時也照這一次的計費來源；改月費重送不會拿到帶金鑰的行程', async () => {
  const pool = createWarmPool({ getSize: () => 1, log: quiet });
  pool.setEnabled(true);
  try {
    const seen = [];
    const spy = { enabled: () => true, take: (want) => { seen.push(want.env.ANTHROPIC_API_KEY !== undefined); return pool.take(want); } };
    const resultFile = path.join(root, 'key-result.txt');
    fs.writeFileSync(resultFile, 'ok');
    const billing = fakeBilling();
    const { opts, rows } = setup('ok', billing, { FAKE_CLAUDE_KEY_RESULT_FILE: resultFile });
    await claude.runClaudeJsonFast({ ...opts, pool: spy });
    assert.equal(pool.stats().taken, 0);
    fs.writeFileSync(resultFile, 'exhausted');
    const res = await claude.runClaudeJsonFast({ ...opts, pool: spy });
    assert.equal(res.data.cues.length, 1);
    assert.equal(pool.stats().taken, 1, '帶金鑰的那次用到預熱行程');
    assert.deepEqual(seen, [true, true, false]);
    assert.deepEqual(rows().map((r) => r.apiKey), [true, true, false]);
    assert.equal(billing.calls.exhausted.length, 1);
  } finally { await pool.close(); }
});

test('測試注入的 env 優先於計費環境', async () => {
  const billing = fakeBilling();
  let got = null;
  const pool = { enabled: () => true, take: (want) => { got = want.env.CLAUDE_CODE_MAX_RETRIES; return null; } };
  const { opts } = setup('ok', billing, { CLAUDE_CODE_MAX_RETRIES: '9' });
  await claude.runClaudeJsonFast({ ...opts, pool });
  assert.equal(got, '9');
});

test('checkLogin：登入時多回 plan；沒有方案欄位或形狀不對 → null', async () => {
  const base = { config: CONFIG, log: quiet, cwd: path.join(root, 'cwd') };
  assert.deepEqual((await claude.checkLogin({ ...base, env: { FAKE_CLAUDE_PLAN: 'max:max_20x' } })).plan, { subscriptionType: 'max', planTier: 'max_20x' });
  assert.deepEqual((await claude.checkLogin({ ...base, env: { FAKE_CLAUDE_PLAN: 'pro' } })).plan, { subscriptionType: 'pro', planTier: null });
  assert.equal((await claude.checkLogin({ ...base, env: {} })).plan, null);
  assert.equal((await claude.checkLogin({ ...base, env: { FAKE_CLAUDE_PLAN: `${'x'.repeat(200)}` } })).plan, null);
});

const isBare = (r) => r.argv.includes('--bare');
const hasFlags = (r, flags) => r.argv.join('\0').includes(flags.join('\0'));

for (const [name, run] of ROUTES) {
  const search = name === 'runClaudeSearchJson';
  test(`${name}：--bare ${search ? '從來不帶' : '只有用額度而且 lease 說可以時才帶'}；隔離旗標整組都在；改月費重送的那次不帶`, async () => {
    const flags = search ? claude.SEARCH_FLAGS : claude.ISOLATION_FLAGS;
    const seen = async (billing, result = 'ok', extra = {}) => {
      const { opts, rows } = setup(result, billing, extra);
      await run(opts);
      assert.equal(rows().every((r) => hasFlags(r, flags)), true, '整組隔離旗標');
      return rows().map(isBare);
    };
    assert.deepEqual(await seen(fakeBilling({ bare: true })), [!search], '額度＋自檢通過');
    assert.deepEqual(await seen(fakeBilling()), [false], '額度，還沒通過');
    assert.deepEqual(await seen(fakeBilling({ credit: false, bare: true })), [false], '月費');
    assert.deepEqual(await seen(undefined), [false], '沒有 billing');
    assert.deepEqual(await seen(fakeBilling({ bare: true }), 'exhausted'), [!search, false], '用完改月費');
  });
}

test('月費的 lease 就算帶了 bare 也不用 --bare（它不讀月費登入）；格式重試每次照當時的 lease 決定', async () => {
  const sub = { lease: () => ({ source: 'subscription', gen: null, env: {}, bare: true }) };
  const a = setup('ok', sub);
  await claude.runClaudeJson(a.opts);
  assert.deepEqual(a.rows().map(isBare), [false]);
  const billing = fakeBilling({ bare: true });
  let n = 0;
  const { lease } = billing;
  billing.lease = (o) => ({ ...lease(o), bare: (n += 1) === 1 });
  const b = setup('ok', billing, { FAKE_CLAUDE_MODE: 'bad-once' });
  await claude.runClaudeJson(b.opts);
  assert.deepEqual(b.rows().map(isBare), [true, false]);
});

test('預熱池：有沒有 --bare 分開放，不會互相拿到', async () => {
  const pool = createWarmPool({ getSize: () => 1, log: quiet });
  pool.setEnabled(true);
  try {
    const { opts, rows } = setup('ok', undefined);
    const go = (bare) => claude.runClaudeJsonFast({ ...opts, billing: fakeBilling({ bare }), pool });
    await go(false);
    await go(true);
    assert.equal(pool.stats().taken, 0, '帶 --bare 的那次不能拿沒帶的行程');
    await go(true);
    await go(false);
    assert.equal(pool.stats().taken, 2);
    assert.deepEqual(rows().map(isBare), [false, true, true, false]);
  } finally { await pool.close(); }
});

test('checkIsolation bare：兩種輸入都只比原本多 --bare；工具清單不空一樣不通過', async () => {
  const run = async (o, env = {}) => {
    const logFile = path.join(root, `check-${seq += 1}.log`);
    const res = await claude.checkIsolation({ config: CONFIG, log: quiet, cwd: path.join(root, 'cwd'), env: { FAKE_CLAUDE_LOG: logFile, ...env }, ...o });
    return { res, argv: JSON.parse(fs.readFileSync(logFile, 'utf8').split('\n')[0]).argv };
  };
  for (const [inputFormat, badInit] of [[undefined, 'FAKE_CLAUDE_BARE_INIT'], ['stream-json', 'FAKE_CLAUDE_BARE_POOL_INIT']]) {
    const plain = await run({ inputFormat });
    const bare = await run({ inputFormat, bare: true });
    assert.deepEqual([plain.res.ok, bare.res.ok], [true, true]);
    assert.equal(plain.argv.includes('--bare'), false);
    assert.equal(bare.argv.includes('--bare'), true);
    assert.deepEqual(bare.argv.filter((a) => a !== '--bare'), plain.argv);
    assert.equal((await run({ inputFormat, bare: true }, { [badInit]: '{"tools":["Read"]}' })).res.reasonCode, 'TOOLS_NOT_EMPTY');
  }
});
