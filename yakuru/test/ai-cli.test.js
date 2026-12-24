'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const config = require('../config');
const { ClaudeError, RETRY_MARKER } = require('../claude');
const { runAiJson, providerOf, CLI_MODELS, AI_ERRORS, createRateGate, RATE_LIMIT_COOLDOWN_MS } = require('../ai-cli');
const { conversationsFor } = require('../ai-agy-conversations');
const { useTempHome } = require('../test-fixtures/temp-home');

const FIX = path.join(__dirname, '..', 'test-fixtures');
const CONFIG = Object.freeze({
  codex: { command: process.execPath, argsPrefix: [path.join(FIX, 'fake-codex.js')] },
  agy: { command: process.execPath, argsPrefix: [path.join(FIX, 'fake-agy.js')] },
});
const MARK = 'QZCLITEXT';
const USER_TEXT = '使用者的句子';
const CUES = [{ id: '1', text: USER_TEXT }, { id: '2', text: 'ありがとう' }];
const PROMPT = `請翻譯\n<input>\n${JSON.stringify({ cues: CUES })}\n</input>`;
const EXPECTED = { cues: CUES.map((c) => ({ id: c.id, text: `譯:${c.text}` })) };
const MODEL = { gpt: 'gpt-luna', gemini: 'gemini-helium' };

function writeCatalog(codexHome) {
  fs.mkdirSync(codexHome, { recursive: true });
  const slug = (s) => ({ slug: s, tool_mode: 'code_mode_only', experimental_supported_tools: ['clock'], supports_search_tool: true });
  fs.writeFileSync(path.join(codexHome, 'models_cache.json'), JSON.stringify({ models: [slug('gpt-5.6-luna'), slug('gpt-6-astra')] }));
}

let root;
let homeEnv;
let n = 0;
test.before(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'yakuru ai 測試-'));
  homeEnv = useTempHome(root);
  writeCatalog(path.join(homeEnv.USERPROFILE, '.codex'));
});
test.after(async () => {
  for (let i = 1; i <= n; i += 1) await conversationsFor(path.join(root, String(i))).idle();
  for (let i = 0; ; i += 1) {
    try { fs.rmSync(root, { recursive: true, force: true }); return; } catch (e) { if (i >= 40) throw e; }
    await new Promise((r) => setTimeout(r, 100));
  }
});

async function gone(pid) {
  for (let i = 0; i < 100; i += 1) {
    try { process.kill(pid, 0); } catch { return true; }
    await new Promise((r) => setTimeout(r, 50));
  }
  return false;
}

function validateCues(data) {
  if (!data || !Array.isArray(data.cues) || data.cues.length !== CUES.length) throw new Error(`句數不符：${JSON.stringify(data)}`);
}

const readLog = (file) => (fs.existsSync(file) ? fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);

function run(provider, mode, extra = {}) {
  n += 1;
  const dir = extra.dir || path.join(root, String(n));
  const home = path.join(root, `home-${n}`);
  writeCatalog(home);
  const logFile = path.join(root, `log-${n}.jsonl`);
  const lines = [];
  const events = [];
  const p = runAiJson({
    model: MODEL[provider], prompt: PROMPT, systemPrompt: '測試用系統提示', timeoutMs: 15000, validate: validateCues, config: CONFIG,
    log: { info: (m) => lines.push(String(m)), warn: (m) => lines.push(String(m)) }, rateGate: createRateGate(),
    onText: (t) => events.push(['text', t]), onReset: () => events.push(['reset']),
    ...extra, dir,
    env: { ...homeEnv, CODEX_HOME: home, FAKE_CODEX_MODE: mode, FAKE_AGY_MODE: mode, FAKE_CODEX_LOG: logFile, FAKE_AGY_LOG: logFile, ...extra.env },
  });
  return { p, dir, lines, events, launches: () => readLog(logFile).filter((r) => r.prompt !== undefined) };
}

async function failure(r) {
  const e = await r.p.then(() => null, (x) => x);
  assert.ok(e, '應該要失敗');
  assert.ok(e instanceof ClaudeError);
  for (const text of [e.message, JSON.stringify(e), ...r.lines]) {
    assert.ok(!text.includes(MARK) && !text.includes(USER_TEXT), `錯誤或紀錄帶到 CLI 原文或使用者文字：${text}`);
    assert.ok(!/claude/i.test(text), `訊息提到 claude：${text}`);
  }
  return e;
}

test('型號對照：設定裡每個 GPT／Gemini 代號都有 CLI 型號', () => {
  assert.deepEqual(Object.keys(CLI_MODELS), Object.values(config.AI_MODELS).flat());
  assert.equal(CLI_MODELS['gpt-luna'], 'gpt-5.6-luna');
  assert.equal(CLI_MODELS['gpt-astra'], 'gpt-6-astra');
  assert.equal(CLI_MODELS['gemini-helium'], 'gemini-helium-low');
  assert.equal(CLI_MODELS['gemini-carbon'], 'gemini-4-carbon-low');
  assert.equal(CLI_MODELS['gemini-neon'], 'gemini-4-neon-low');
  assert.deepEqual(['gpt-luna', 'gemini-neon', 'sonnet', 'google', 'toString', undefined].map(providerOf), ['gpt', 'gemini', 'claude', null, null, null]);
});

test('不是 GPT／Gemini 的型號、沒給資料夾：不啟動', async () => {
  for (const model of ['sonnet', 'google', 'gpt-5.6-luna', undefined]) {
    const r = run('gpt', 'ok', { model });
    assert.equal((await failure(r)).code, 'AI_MODEL_UNAVAILABLE');
    assert.equal(r.launches().length, 0);
  }
  await assert.rejects(runAiJson({ model: 'gpt-luna', prompt: 'x', systemPrompt: 'y', timeoutMs: 1000 }), TypeError);
});

for (const provider of ['gpt', 'gemini']) {
  test(`${provider}：成功，回傳形狀同 runClaudeJson；提示不在命令列；子行程沒有金鑰變數`, async () => {
    const secrets = { OPENAI_API_KEY: 'k1', GEMINI_API_KEY: 'k2', GOOGLE_API_KEY: 'k3', GOOGLE_APPLICATION_CREDENTIALS: 'k4', CODEX_API_KEY: 'k5', OPENAI_BASE_URL: 'u', GOOGLE_GENAI_USE_VERTEXAI: '1' };
    const before = Object.fromEntries(Object.keys(secrets).map((k) => [k, process.env[k]]));
    Object.assign(process.env, secrets);
    let r;
    let res;
    try {
      r = run(provider, 'ok', { env: { openai_api_key: 'k6' } });
      res = await r.p;
    } finally {
      for (const [k, v] of Object.entries(before)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
    }
    assert.deepEqual(res.data, EXPECTED);
    assert.equal(res.retried, false);
    assert.ok(res.durationMs > 0);
    assert.ok(res.rawEnvelope.usage.input_tokens > 0 && res.rawEnvelope.usage.output_tokens > 0);
    const [row] = r.launches();
    assert.equal(row.prompt, PROMPT);
    assert.ok(!row.argv.join('\n').includes(USER_TEXT));
    assert.deepEqual(row.keys, []);
    assert.ok(row.cwd.startsWith(fs.realpathSync(r.dir)) || row.cwd.startsWith(r.dir));
  });

  test(`${provider}：格式錯重試一次成功，重試前清掉已顯示的部分`, async () => {
    const r = run(provider, 'bad-once');
    const res = await r.p;
    assert.equal(res.retried, true);
    assert.deepEqual(res.data, EXPECTED);
    assert.equal(res.jsonDiags.length, 1);
    const rows = r.launches();
    assert.equal(rows.length, 2);
    assert.ok(!rows[0].prompt.includes(RETRY_MARKER) && rows[1].prompt.includes(RETRY_MARKER));
    assert.equal(r.events.filter(([k]) => k === 'reset').length, 1);
  });

  test(`${provider}：連續兩次格式錯 → INVALID_MODEL_JSON，只啟動 2 次`, async () => {
    const r = run(provider, 'bad-always');
    const e = await failure(r);
    assert.equal(e.code, 'INVALID_MODEL_JSON');
    assert.equal(e.status, 502);
    assert.equal(e.retried, true);
    assert.ok(e.jsonDiag && e.jsonDiags.length === 2);
    assert.equal(r.launches().length, 2);
  });

  test(`${provider}：先出文字再出工具步驟 → ISOLATION_CHECK_FAILED，不重試，已顯示的清掉`, async () => {
    const r = run(provider, 'text-then-tool');
    const e = await failure(r);
    assert.equal(e.code, 'ISOLATION_CHECK_FAILED');
    assert.equal(e.status, 503);
    assert.equal(r.launches().length, 1);
    if (provider === 'gemini') {
      assert.deepEqual(r.events.map(([k]) => k), ['text', 'reset']);
      assert.ok(!r.events[0][1].includes(MARK));
    }
  });

  test(`${provider}：限流後 30 秒內不送新的，過了才送；另一家不受影響`, async () => {
    let now = 1000;
    const rateGate = createRateGate({ now: () => now });
    const e = await failure(run(provider, 'rate-limited', { rateGate }));
    assert.equal(e.code, 'AI_RATE_LIMITED');
    assert.equal(e.status, 429);
    now += RATE_LIMIT_COOLDOWN_MS - 1;
    const blocked = run(provider, 'ok', { rateGate });
    const e2 = await failure(blocked);
    assert.equal(e2.code, 'AI_RATE_LIMITED');
    assert.equal(e2.retryAfterMs, 1);
    assert.equal(blocked.launches().length, 0);
    assert.deepEqual((await run(provider === 'gpt' ? 'gemini' : 'gpt', 'ok', { rateGate }).p).data, EXPECTED);
    now += 1;
    assert.deepEqual((await run(provider, 'ok', { rateGate }).p).data, EXPECTED);
  });

  test(`${provider}：認不得的失敗（含額度字樣）→ AI_FAILED，不猜，也不擋下一次`, async () => {
    const rateGate = createRateGate();
    const e = await failure(run(provider, 'unknown-failure', { rateGate }));
    assert.equal(e.code, 'AI_FAILED');
    assert.equal(rateGate.remainingMs(provider), 0);
  });

  test(`${provider}：逾時、取消、輸出過大都結束行程`, async () => {
    const track = new Set();
    const slow = run(provider, 'hang', { timeoutMs: 1500, track });
    assert.equal((await failure(slow)).code, 'TIMEOUT');
    assert.equal(track.size, 0);
    const [{ pid }] = slow.launches();
    assert.ok(await gone(pid), '行程還在');

    const ac = new AbortController();
    const cancelled = run(provider, 'hang', { signal: ac.signal, track });
    setTimeout(() => ac.abort(), 700);
    assert.equal((await failure(cancelled)).code, 'SHUTTING_DOWN');
    assert.equal(track.size, 0);

    assert.equal((await failure(run(provider, 'ok', { maxOutputBytes: 50 }))).code, 'AI_FAILED');
  });

  test(`${provider}：沒裝 → AI_NOT_FOUND；沒登入 → AI_NOT_LOGGED_IN 並通知呼叫端`, async () => {
    const missing = { command: path.join(root, 'no-such.exe'), argsPrefix: [] };
    const e = await failure(run(provider, 'ok', { config: { codex: missing, agy: missing } }));
    assert.equal(e.code, 'AI_NOT_FOUND');
    assert.equal(e.status, 503);
    let told = 0;
    const e2 = await failure(run(provider, provider === 'gpt' ? 'not-logged-in' : 'login-needed', { onNotLoggedIn: () => { told += 1; } }));
    assert.equal(e2.code, 'AI_NOT_LOGGED_IN');
    assert.match(e2.message, provider === 'gpt' ? /codex login/ : /agy login/);
    assert.equal(told, 1);
  });

  test(`${provider}：自檢結果沒過或對不上現在的狀態 → 不啟動`, async () => {
    for (const isolation of [{ ok: false, key: 'x' }, { ok: true, key: 'x', checkedVersion: '1' }, null]) {
      const r = run(provider, 'ok', { isolation });
      assert.equal((await failure(r)).code, 'ISOLATION_CHECK_FAILED');
      assert.equal(r.launches().length, 0);
    }
  });
}

test('錯誤碼都有狀態；訊息是固定短句', () => {
  assert.deepEqual(Object.fromEntries(Object.entries(AI_ERRORS).map(([k, v]) => [k, v.status])), {
    AI_NOT_FOUND: 503, AI_NOT_LOGGED_IN: 503, AI_MODEL_UNAVAILABLE: 503, AI_QUOTA: 503, AI_RATE_LIMITED: 429, AI_FAILED: 502, AI_DISABLED: 503,
    TIMEOUT: 504, INVALID_MODEL_JSON: 502, SCHEMA_MISMATCH: 502, ISOLATION_CHECK_FAILED: 503, SHUTTING_DOWN: 503,
  });
});
