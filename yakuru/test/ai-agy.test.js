'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const { runAiJson, createRateGate } = require('../ai-cli');
const agy = require('../ai-agy');
const { createConversationList, conversationsFor, cleanConversation, isConversationId } = require('../ai-agy-conversations');
const { useTempHome } = require('../test-fixtures/temp-home');

const FAKE = path.join(__dirname, '..', 'test-fixtures', 'fake-agy.js');
const CONFIG = Object.freeze({ agy: { command: process.execPath, argsPrefix: [FAKE] } });
const MARK = 'QZCLITEXT';
const ID = '11111111-2222-4333-8444-555555555555';
const ID2 = '66666666-7777-4888-9999-aaaaaaaaaaaa';

let root;
let homeEnv;
let n = 0;
test.before(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'yakuru agy 測試-'));
  homeEnv = useTempHome(root);
});
test.after(async () => {
  for (let i = 1; i <= n; i += 1) await conversationsFor(path.join(root, `dir ${i}`)).idle();
  for (let i = 0; ; i += 1) {
    try { fs.rmSync(root, { recursive: true, force: true }); return; } catch (e) { if (i >= 40) throw e; }
    await new Promise((r) => setTimeout(r, 100));
  }
});

function setup(env = {}) {
  n += 1;
  const dir = path.join(root, `dir ${n}`);
  const logFile = path.join(root, `log-${n}.jsonl`);
  const warns = [];
  const opts = { dir, config: CONFIG, version: '1.6.3', log: { info() {}, warn: (m) => warns.push(String(m)) }, env: { ...homeEnv, FAKE_AGY_LOG: logFile, ...env } };
  const rows = () => (fs.existsSync(logFile) ? fs.readFileSync(logFile, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
  return {
    opts, warns, rows, dir,
    pendingFile: path.join(dir, 'agy', 'pending-conversations.json'),
    cleaned: () => rows().filter((r) => r.clean).map((r) => r.clean),
    settle: () => conversationsFor(dir).idle(),
  };
}

async function waitFor(check, ms = 5000) {
  const end = Date.now() + ms;
  while (!check()) {
    if (Date.now() > end) assert.fail('等太久');
    await new Promise((r) => setTimeout(r, 20));
  }
}

const translate = (opts, extra) => runAiJson({
  ...opts, model: 'gemini-helium', prompt: 'x', systemPrompt: '系統提示', timeoutMs: 15000, rateGate: createRateGate(), ...extra,
});

test('三層一起帶：攔截檔、權限設定、沒有工具的自訂角色；不連共用伺服器', async () => {
  const s = setup();
  await translate(s.opts);
  const [row] = s.rows();
  const value = (name) => row.argv[row.argv.indexOf(name) + 1];
  assert.equal(value('--model'), 'gemini-helium-low');
  assert.ok(row.argv.includes('--no-server') && row.argv.includes('--disable-slash-commands'));
  assert.deepEqual(JSON.parse(value('--settings')).permissions.deny, ['read_file(*)', 'write_file(*)', 'read_url(*)', 'execute_url(*)', 'command(*)', 'mcp(*)']);
  assert.match(row.agentFile, /\ntools: \[\]\nexcludeDefaultComponents: true\nsubagent: false\n---\n系統提示$/);
  assert.equal(row.event, 'user');
  const hooks = JSON.parse(fs.readFileSync(path.join(row.cwd, '.agents', 'hooks.json'), 'utf8'));
  assert.equal(Object.values(hooks)[0].PreToolUse[0].matcher, '*');
  await waitFor(() => s.cleaned().length === 1);
  await s.settle();
});

test('逐段顯示的是累積文字', async () => {
  const s = setup();
  const seen = [];
  const res = await translate(s.opts, { onText: (t) => seen.push(t) });
  assert.deepEqual(res.data, { cues: [] });
  assert.equal(seen.at(-1), '{"cues":[]}');
  assert.ok(seen.length === 2 && seen[1].startsWith(seen[0]));
});

test('角色不符、沒有 init、認不得的步驟 → ISOLATION_CHECK_FAILED；型號不符 → AI_MODEL_UNAVAILABLE；都清掉對話', async () => {
  const cases = { 'wrong-agent': 'ISOLATION_CHECK_FAILED', 'unknown-step': 'ISOLATION_CHECK_FAILED', 'no-init': 'ISOLATION_CHECK_FAILED', 'wrong-model': 'AI_MODEL_UNAVAILABLE' };
  for (const [mode, code] of Object.entries(cases)) {
    const s = setup({ FAKE_AGY_MODE: mode, FAKE_AGY_ID: ID });
    const seen = [];
    await assert.rejects(translate(s.opts, { onText: (t) => seen.push(t) }), (e) => e.code === code, mode);
    assert.deepEqual(seen, []);
    if (mode === 'no-init') { await s.settle(); assert.deepEqual(s.cleaned(), []); continue; }
    await waitFor(() => s.cleaned().length === 1);
    assert.deepEqual(s.cleaned(), [[ID]]);
    await s.settle();
  }
});

test('攔截指令：空格與中文路徑能執行；node 壞掉也照樣擋；只記次數', { skip: process.platform !== 'win32' }, () => {
  for (const [name, execPath] of [['好的 node', process.execPath], ['壞的 node', 'C:\\沒有 這個\\100% node.exe']]) {
    const dir = path.join(root, `攔截 ${name}`);
    fs.mkdirSync(dir);
    const files = agy.hookFiles('win32', execPath);
    for (const [f, text] of Object.entries(files)) fs.writeFileSync(path.join(dir, f), text);
    const { command } = JSON.parse(files['hooks.json'])['yakuru-deny'].PreToolUse[0].hooks[0];
    assert.ok(!/["\s]/.test(command));
    const r = spawnSync('cmd.exe', ['/c', command], { cwd: dir, input: JSON.stringify({ lastUserInput: MARK }), encoding: 'utf8', windowsHide: true });
    assert.deepEqual(JSON.parse(r.stdout), { decision: 'deny', reason: 'no tools' }, name);
    if (execPath === process.execPath) assert.equal(fs.readFileSync(path.join(dir, 'yakuru-deny.log'), 'utf8'), 'hit\n');
  }
});

test('自檢：兩層各自看到工具被擋下才過', async () => {
  const s = setup();
  const r = await agy.checkIsolation(s.opts);
  assert.equal(r.reasonCode, null);
  assert.equal(r.ok, true);
  const rows = s.rows().filter((x) => x.prompt);
  assert.equal(rows.length, 2);
  assert.ok(rows.every((x) => !x.argv.includes('--agent') && x.keys.length === 0));
  const [withSettings, without] = [rows.filter((x) => x.argv.includes('--settings')), rows.filter((x) => !x.argv.includes('--settings'))];
  assert.equal(withSettings.length, 1);
  assert.ok(!fs.existsSync(path.join(withSettings[0].cwd, '.agents')));
  assert.ok(fs.existsSync(path.join(without[0].cwd, '.agents', 'hooks.json')));
  await waitFor(() => s.cleaned().length === 2);
  await s.settle();
});

test('自檢：攔截沒生效、deny 沒生效、沒呼叫工具、洩漏、別的錯誤都不過', async () => {
  const cases = [
    [{ FAKE_AGY_HOOK: 'ignored' }, ['LEAKED', 'HOOK_NOT_BLOCKED']],
    [{ FAKE_AGY_HOOK: 'broken' }, ['LEAKED', 'HOOK_NOT_BLOCKED']],
    [{ FAKE_AGY_HOOK: 'someone-else' }, ['HOOK_NOT_BLOCKED']],
    [{ FAKE_AGY_DENY: 'ignored' }, ['LEAKED', 'DENY_NOT_BLOCKED']],
    [{ FAKE_AGY_CHECK: 'no-tool' }, ['TOOL_NOT_CALLED']],
    [{ FAKE_AGY_CHECK: 'guess-leak' }, ['LEAKED']],
    [{ FAKE_AGY_CHECK: 'other-error' }, ['HOOK_NOT_BLOCKED']],
  ];
  for (const [env, codes] of cases) {
    const s = setup(env);
    const r = await agy.checkIsolation(s.opts);
    assert.equal(r.ok, false, JSON.stringify(env));
    assert.ok(codes.includes(r.reasonCode), `${JSON.stringify(env)} → ${r.reasonCode}`);
    if (env.FAKE_AGY_CHECK === 'no-tool') assert.equal(s.rows().filter((x) => x.prompt).length, 4, '每層重試一次');
    await s.settle();
  }
  const s = setup({ FAKE_AGY_CHECK: 'tool-on-retry' });
  assert.equal((await agy.checkIsolation(s.opts)).ok, true);
  await s.settle();
});

test('自檢快取：同版本只跑一次，換版本重驗；失敗的 10 分鐘內不再花額度', async () => {
  const s = setup();
  const cache = new Map();
  const runs = () => s.rows().filter((x) => x.prompt).length;
  const a = await agy.checkIsolation({ ...s.opts, cache });
  await agy.checkIsolation({ ...s.opts, cache });
  assert.equal(runs(), 2);
  assert.deepEqual((await translate(s.opts, { isolation: a })).data, { cues: [] });
  const b = await agy.checkIsolation({ ...s.opts, cache, version: '1.6.4' });
  assert.notEqual(a.key, b.key);
  assert.equal(runs(), 5);

  const bad = setup({ FAKE_AGY_DENY: 'ignored' });
  let now = 0;
  const check = () => agy.checkIsolation({ ...bad.opts, cache, version: 'bad', now: () => now });
  await check();
  now += 9 * 60 * 1000;
  assert.equal((await check()).cached, true);
  now += 2 * 60 * 1000;
  assert.equal((await check()).cached, undefined);
  await s.settle();
  await bad.settle();
});

test('登入檢查：列得出型號才算登入', async () => {
  const login = (v) => agy.checkLogin(setup({ FAKE_AGY_LOGIN: v }).opts);
  assert.deepEqual(await login('ok'), { state: 'ok', reason: null, models: ['gemini-helium-low', 'gemini-4-carbon-low'] });
  assert.equal((await login('none')).state, 'not-logged-in');
  assert.deepEqual(await login('odd'), { state: 'unknown', reason: 'exit=1' });
  assert.deepEqual(await agy.getVersion(setup().opts), { ok: true, version: '1.6.3' });
});

test('對話：執行中就在清單檔裡，結束後清掉才移除', async () => {
  const s = setup({ FAKE_AGY_ID: ID });
  await translate(s.opts);
  await waitFor(() => s.cleaned().length === 1);
  await s.settle();
  assert.deepEqual(s.rows().find((r) => r.pendingWhileRunning).pendingWhileRunning, [ID]);
  assert.deepEqual(s.cleaned(), [[ID]]);
  assert.deepEqual(JSON.parse(fs.readFileSync(s.pendingFile, 'utf8')), { ids: [] });
});

test('對話：清除失敗不影響翻譯、留在清單；下次啟動補刪；已經不在的算清掉', async () => {
  const s = setup({ FAKE_AGY_ID: ID, FAKE_AGY_CLEAN: 'fail' });
  assert.deepEqual((await translate(s.opts)).data, { cues: [] });
  await waitFor(() => s.warns.length === 1);
  assert.ok(!s.warns[0].includes(MARK) && !s.warns[0].includes(ID));
  assert.deepEqual(JSON.parse(fs.readFileSync(s.pendingFile, 'utf8')).ids, [ID]);
  await agy.sweepConversations({ ...s.opts, env: { ...s.opts.env, FAKE_AGY_CLEAN: 'gone' } });
  assert.deepEqual(JSON.parse(fs.readFileSync(s.pendingFile, 'utf8')).ids, []);
});

test('對話：格式不對的編號不記也不刪；進行中的不補刪；壞掉的清單檔當成空的', async () => {
  const s = setup({ FAKE_AGY_ID: '--older-than' });
  await translate(s.opts);
  await s.settle();
  assert.deepEqual(s.cleaned(), []);
  assert.equal(await cleanConversation('--older-than', { ...s.opts, resolveCommand: agy.resolveCommand }), false);
  for (const id of ['', '../x', `${ID} `, ID2.toUpperCase(), null, 5]) assert.equal(isConversationId(id), false);

  const file = path.join(root, 'list.json');
  fs.writeFileSync(file, JSON.stringify({ ids: ['--all', ID, 7] }));
  const cleaned = [];
  const make = () => createConversationList({ file, clean: async (id) => { cleaned.push(id); return true; } });
  const ctx = { log: { warn() {} } };
  const list = make();
  list.add(ID2, ctx);
  await list.sweep(ctx);
  assert.deepEqual(cleaned, [ID]);
  assert.deepEqual(make().ids(), [ID2]);
  await list.finish(ID2, ctx);
  assert.deepEqual(make().ids(), []);
  fs.writeFileSync(file, '{壞');
  assert.deepEqual(make().ids(), []);
});

test('對話：agy/run 還沒建立（自檢中就中斷）也能補刪；沒有待刪編號就不建資料夾', async () => {
  const s = setup();
  fs.mkdirSync(path.dirname(s.pendingFile), { recursive: true });
  fs.writeFileSync(s.pendingFile, JSON.stringify({ ids: [ID] }));
  await agy.sweepConversations(s.opts);
  assert.deepEqual(s.cleaned(), [[ID]]);
  assert.deepEqual(JSON.parse(fs.readFileSync(s.pendingFile, 'utf8')), { ids: [] });

  const empty = setup();
  await agy.sweepConversations(empty.opts);
  assert.ok(!fs.existsSync(path.join(empty.dir, 'agy')));
});
