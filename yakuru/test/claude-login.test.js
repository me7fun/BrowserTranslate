'use strict';
// Claude Code 沒登入的判斷與登入狀態確認（plans/yakuru-claude-onboarding.md 步驟 0、1）：
// 只有「沒登入」的外殼字樣才判 CLAUDE_NOT_LOGGED_IN（json、stream-json、預熱池、圖片四條路），對外訊息不含原文；
// API key 無效、OAuth 401、額度、其他 is_error 照舊 CLAUDE_EXIT_ERROR；claude auth status 的三種結果；
// 找 claude 時會猜官方原生安裝位置 %USERPROFILE%\.local\bin\claude.exe。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const claude = require('../claude');

const FAKE = path.join(__dirname, '..', 'test-fixtures', 'fake-claude.js');
const CONFIG = Object.freeze({ claude: { command: process.execPath, argsPrefix: [FAKE] } });
const quiet = { info: () => {}, warn: () => {} };

let root;
test.before(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'yakuru-claude-login-')); });
test.after(() => { fs.rmSync(root, { recursive: true, force: true }); });

const NOT_LOGGED_IN = { type: 'result', subtype: 'success', is_error: true, result: 'Not logged in · Please run /login', api_error_status: null };

test('isNotLoggedIn：只認步驟 0 實測的字樣；API key 無效、OAuth 401、額度、其他錯誤、成功都不算', () => {
  assert.equal(claude.isNotLoggedIn(NOT_LOGGED_IN), true);
  assert.equal(claude.isNotLoggedIn({ ...NOT_LOGGED_IN, api_error_status: undefined }), true, '沒有 api_error_status 欄位也算');
  const no = [
    { ...NOT_LOGGED_IN, is_error: false },
    { ...NOT_LOGGED_IN, api_error_status: 401 },
    { ...NOT_LOGGED_IN, result: 'Invalid API key · Fix external API key', api_error_status: 401 },
    { ...NOT_LOGGED_IN, result: 'Failed to authenticate. API Error: 401 OAuth access token is invalid.', api_error_status: 401 },
    { ...NOT_LOGGED_IN, result: 'Claude AI usage limit reached|1760000000' },
    { ...NOT_LOGGED_IN, result: 'API Error: Connection error.' },
    { ...NOT_LOGGED_IN, result: 'Not logged in' },                   // 少了 /login
    { ...NOT_LOGGED_IN, result: 'Error: Not logged in · Please run /login' }, // 不在開頭
    { ...NOT_LOGGED_IN, result: 42 },
    null, 'Not logged in · Please run /login', [],
  ];
  for (const e of no) assert.equal(claude.isNotLoggedIn(e), false, JSON.stringify(e));
});

test('interpretEnvelope：沒登入 → CLAUDE_NOT_LOGGED_IN（不可重試、固定訊息不含原文）；其他 is_error 照舊 CLAUDE_EXIT_ERROR', () => {
  const o = claude.interpretEnvelope(NOT_LOGGED_IN, null);
  assert.deepEqual([o.ok, o.retryable, o.code, o.message], [false, false, 'CLAUDE_NOT_LOGGED_IN', claude.NOT_LOGGED_IN_MESSAGE]);
  assert.ok(!o.message.includes('Not logged in'));
  const q = claude.interpretEnvelope({ ...NOT_LOGGED_IN, result: 'Claude AI usage limit reached' }, null);
  assert.equal(q.code, 'CLAUDE_EXIT_ERROR');
  const k = claude.interpretEnvelope({ ...NOT_LOGGED_IN, result: 'Invalid API key · Fix external API key', api_error_status: 401 }, null);
  assert.equal(k.code, 'CLAUDE_EXIT_ERROR');
  assert.equal(claude.HTTP_STATUS.CLAUDE_NOT_LOGGED_IN, 503);
  assert.equal(claude.HTTP_STATUS.CLAUDE_NOT_FOUND, 503);
});

const json = (prompt = '請翻譯\n<input>\n{"cues":[{"id":"1","text":"あ"}]}\n</input>') => ({
  prompt, model: 'haiku', timeoutMs: 15000, config: CONFIG, systemPrompt: 'S', log: quiet, cwd: path.join(root, 'cwd'),
});

for (const [name, run] of [
  ['runClaudeJson（json）', (o) => claude.runClaudeJson(o)],
  ['runClaudeJsonStream（stream-json）', (o) => claude.runClaudeJsonStream(o)],
  ['runClaudeJsonFast（stream-json 提早結算）', (o) => claude.runClaudeJsonFast(o)],
]) {
  test(`${name}：假 claude 沒登入 → CLAUDE_NOT_LOGGED_IN、不重試、onNotLoggedIn 被叫一次；訊息不含原文`, async () => {
    const logFile = path.join(root, `${name.replace(/\W/g, '')}-${Date.now()}.log`);
    let calls = 0;
    const err = await run({ ...json(), env: { FAKE_CLAUDE_AUTH: 'not-logged-in', FAKE_CLAUDE_LOG: logFile }, onNotLoggedIn: () => { calls += 1; } })
      .then(() => null, (e) => e);
    assert.ok(err, '應該失敗');
    assert.equal(err.code, 'CLAUDE_NOT_LOGGED_IN');
    assert.equal(err.status, 503);
    assert.equal(err.retried, false);
    assert.ok(!/Not logged in/.test(err.message));
    assert.equal(calls, 1);
    const rows = fs.readFileSync(logFile, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)).filter((r) => r.kind === 'json');
    assert.equal(rows.length, 1, '只啟動一次（不重試）');
  });
}

test('runClaudeJson：其他 is_error（fake is-error 模式）照舊 CLAUDE_EXIT_ERROR、不叫 onNotLoggedIn', async () => {
  let calls = 0;
  const err = await claude.runClaudeJson({ ...json(), env: { FAKE_CLAUDE_MODE: 'is-error' }, onNotLoggedIn: () => { calls += 1; } }).then(() => null, (e) => e);
  assert.equal(err.code, 'CLAUDE_EXIT_ERROR');
  assert.equal(calls, 0);
});

test('runClaudeImageJson：沒登入（init 正常、結果行是沒登入、結束碼 1）→ CLAUDE_NOT_LOGGED_IN', async () => {
  const err = await claude.runClaudeImageJson({
    ...json('辨識 width=100, height=100'), image: { mediaType: 'image/png', base64: Buffer.from('x').toString('base64') },
    env: { FAKE_CLAUDE_AUTH: 'not-logged-in' },
  }).then(() => null, (e) => e);
  assert.equal(err && err.code, 'CLAUDE_NOT_LOGGED_IN');
});

test('checkLogin：claude auth status → ok／not-logged-in／unknown（看不懂）／error（逾時、找不到）', async () => {
  const base = { config: CONFIG, log: quiet, cwd: path.join(root, 'cwd') };
  assert.equal((await claude.checkLogin({ ...base, env: { FAKE_CLAUDE_AUTH: 'ok' } })).state, 'ok');
  assert.equal((await claude.checkLogin({ ...base, env: { FAKE_CLAUDE_AUTH: 'not-logged-in' } })).state, 'not-logged-in');
  assert.equal((await claude.checkLogin({ ...base, env: { FAKE_CLAUDE_AUTH: 'unknown' } })).state, 'unknown');
  assert.equal((await claude.checkLogin({ ...base, env: { FAKE_CLAUDE_AUTH: 'hang' }, timeoutMs: 500 })).state, 'error');
  const missing = await claude.checkLogin({ ...base, resolveCommand: () => { throw new claude.ClaudeError('SPAWN_ERROR', 'x', { notFound: true }); } });
  assert.deepEqual(missing, { state: 'error', reason: 'not-found' });
  // 旗標檔：不重啟就能切換
  const flag = path.join(root, 'auth.flag');
  fs.writeFileSync(flag, 'not-logged-in');
  assert.equal((await claude.checkLogin({ ...base, env: { FAKE_CLAUDE_AUTH_FILE: flag } })).state, 'not-logged-in');
  fs.writeFileSync(flag, 'ok');
  assert.equal((await claude.checkLogin({ ...base, env: { FAKE_CLAUDE_AUTH_FILE: flag } })).state, 'ok');
});

test('resolveClaudeCommand：where 找不到時猜 %USERPROFILE%\\.local\\bin\\claude.exe（在 npm 位置之前）；非 Windows 不猜', () => {
  const auto = { claude: { command: 'auto', argsPrefix: [] } };
  const local = 'C:\\Users\\u\\.local\\bin\\claude.exe';
  const npm = 'C:\\Users\\u\\AppData\\Roaming\\npm\\node_modules\\@anthropic-ai\\claude-code\\bin\\claude.exe';
  const base = { platform: 'win32', execPath: 'NODE', findCandidates: () => [], readFile: () => '' };
  const env = { USERPROFILE: 'C:\\Users\\u', APPDATA: 'C:\\Users\\u\\AppData\\Roaming' };
  assert.equal(claude.resolveClaudeCommand(auto, { ...base, env, exists: (p) => p === local || p === npm }).command, local, '兩個都在：先用原生安裝位置');
  assert.equal(claude.resolveClaudeCommand(auto, { ...base, env, exists: (p) => p === npm }).command, npm);
  assert.throws(() => claude.resolveClaudeCommand(auto, { ...base, env: { USERPROFILE: 'C:\\Users\\u' }, exists: () => false }), (e) => e.notFound === true);
  assert.throws(() => claude.resolveClaudeCommand(auto, { ...base, platform: 'linux', env: { USERPROFILE: 'C:\\Users\\u' }, exists: (p) => p === local }), (e) => e.notFound === true);
});
