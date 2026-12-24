'use strict';
// claude-state.js（plans/yakuru-claude-onboarding.md 步驟 1、2）：effectiveEngine 純函式表格；狀態機——
const test = require('node:test');
const assert = require('node:assert/strict');

const { effectiveEngine, createClaudeState, FALLBACK_TASKS } = require('../claude-state');

const quiet = { info: () => {}, warn: () => {} };

test('effectiveEngine：只有設定是 Claude、而且沒裝／沒登入才換；網頁 → Google；反白／輸入框／字幕／直播 → 本機可用才 PLaMo；圖片 → 本機那一套可用才 Google；寫作／對照表不換', () => {
  const rows = [
    ['webpage', 'sonnet', 'missing', false, 'google'],
    ['webpage', 'haiku', 'not-logged-in', true, 'google'],
    ['webpage', 'sonnet', 'ok', true, 'sonnet'],
    ['webpage', 'sonnet', 'unusable', true, 'sonnet'],
    ['webpage', 'sonnet', null, true, 'sonnet'],
    ['webpage', 'google', 'missing', true, 'google'],
    ['webpage', 'plamo', 'not-logged-in', false, 'plamo'],
    ['selection', 'opus', 'not-logged-in', true, 'plamo'],
    ['selection', 'opus', 'not-logged-in', false, 'opus'],
    ['input', 'haiku', 'missing', true, 'plamo'],
    ['subtitles', 'sonnet', 'missing', true, 'plamo'],
    ['subtitles', 'sonnet', 'unusable', true, 'sonnet'],
    ['live', 'claude', 'not-logged-in', true, 'plamo'],
    ['live', 'claude', 'not-logged-in', false, 'claude'],
    ['live', 'plamo', 'ok', true, 'plamo'],
    ['write', 'sonnet', 'not-logged-in', true, 'sonnet'],
    ['image', 'opus', 'missing', true, 'google'],
    ['image', 'opus', 'not-logged-in', true, 'google'],
    ['image', 'opus', 'not-logged-in', false, 'opus'],
    ['image', 'opus', 'ok', true, 'opus'],
    ['image', 'opus', 'unusable', true, 'opus'],
    ['image', 'opus', null, true, 'opus'],
    ['image', 'plamo', 'missing', true, 'plamo'],
    ['image', 'google', 'missing', true, 'google'],
    ['glossary', 'haiku', 'missing', true, 'haiku'],
  ];
  for (const [task, configured, state, ready, expected] of rows) {
    assert.equal(effectiveEngine(task, configured, state, ready), expected, `${task} ${configured} ${state} ${ready}`);
  }
  assert.deepEqual([...FALLBACK_TASKS], ['webpage', 'selection', 'input', 'subtitles', 'live', 'image']);
});

function deferred() {
  let resolve;
  const p = new Promise((r) => { resolve = r; });
  return { p, resolve };
}

test('狀態機：啟動探測 → 結果；探測中照最後確認的狀態（probing:true）；同時兩個 recheck 只探測一次', async () => {
  let calls = 0;
  let d = deferred();
  const st = createClaudeState({ log: quiet, probe: () => { calls += 1; return d.p; } });
  assert.deepEqual([st.get().state, st.get().probing], [null, false]);
  const p0 = st.start();
  assert.equal(st.get().probing, true);
  d.resolve('not-logged-in');
  await p0;
  assert.deepEqual([st.get().state, st.get().probing, calls], ['not-logged-in', false, 1]);

  d = deferred();
  const a = st.recheck();
  const b = st.recheck();
  assert.equal(st.get().state, 'not-logged-in', '探測中仍是最後確認的狀態');
  assert.equal(st.get().probing, true);
  d.resolve('ok');
  const [ra, rb] = await Promise.all([a, b]);
  assert.equal(calls, 2, '兩個 recheck 合併成一次');
  assert.deepEqual([ra.state, rb.state], ['ok', 'ok']);
});

test('狀態機：探測逾時、丟例外、回不認得的值 → unusable；之後再探測可回 ok', async () => {
  let mode = 'hang';
  const st = createClaudeState({
    log: quiet, probeTimeoutMs: 50,
    probe: () => (mode === 'hang' ? new Promise(() => {}) : mode === 'throw' ? Promise.reject(new Error('x')) : mode === 'weird' ? 'huh' : 'ok'),
  });
  assert.equal((await st.recheck()).state, 'unusable');
  mode = 'ok';
  assert.equal((await st.recheck()).state, 'ok');
  mode = 'throw';
  assert.equal((await st.recheck()).state, 'unusable');
  mode = 'weird';
  st.markNotLoggedIn();
  assert.equal(st.get().state, 'not-logged-in');
  assert.equal((await st.recheck()).state, 'unusable');
  mode = 'ok';
  assert.equal((await st.recheck()).state, 'ok');
});

test('狀態機：touch 只在狀態不是 ok／未確認、距上次探測超過 retryAfterMs 才探測；沒請求不輪詢', async () => {
  let now = 1000;
  let calls = 0;
  let next = 'not-logged-in';
  const st = createClaudeState({ log: quiet, now: () => now, retryAfterMs: 60000, probe: async () => { calls += 1; return next; } });
  st.touch();
  assert.equal(calls, 0, '還沒確認過：不探測（啟動流程會做）');
  await st.start();
  assert.equal(calls, 1);
  now += 30000;
  st.touch();
  assert.equal(calls, 1, '60 秒內不重複確認');
  now += 31000;
  next = 'ok';
  st.touch();
  assert.ok(st.pending(), '超過 60 秒、有請求 → 開始探測');
  st.touch();
  await st.pending();
  assert.equal(calls, 2, '探測一次（探測中再 touch 不重複）');
  assert.equal(st.get().state, 'ok');
  now += 120000;
  st.touch();
  assert.equal(calls, 2, 'ok 時不探測');
  st.markNotLoggedIn();
  now += 10 * 60000;
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(calls, 2);
});

test('狀態機：onChange 只在狀態真的改變時叫；since 跟著改；close 之後不再改狀態', async () => {
  let now = 5;
  const changes = [];
  const st = createClaudeState({ log: quiet, now: () => now, initial: 'missing', probe: async () => 'ok', onChange: (n, p) => changes.push([p, n]) });
  assert.deepEqual([st.get().state, st.get().since], ['missing', 5]);
  now = 9;
  await st.recheck();
  assert.deepEqual([st.get().state, st.get().since], ['ok', 9]);
  await st.recheck();
  assert.deepEqual(changes, [['missing', 'ok']]);
  st.close();
  st.markNotLoggedIn();
  assert.equal(st.get().state, 'ok');
});
