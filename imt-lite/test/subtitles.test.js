'use strict';
// 字幕翻譯流程的單元測試：store／cache／runClaude／ensureIsolation 都用替身，不啟動任何行程。
const test = require('node:test');
const assert = require('node:assert/strict');

const { translateSubtitles } = require('../subtitles');
const { TaskQueue } = require('../queue');
const { TranslationHistory } = require('../history');
const { defaultConfig } = require('../config');
const { ClaudeError } = require('../claude');

function deferred() {
  let resolve;
  const promise = new Promise((r) => { resolve = r; });
  return { promise, resolve };
}

async function until(cond, label, timeoutMs = 3000) {
  const end = Date.now() + timeoutMs;
  while (!cond()) {
    if (Date.now() > end) throw new Error(`等待逾時：${label}`);
    await new Promise((r) => setTimeout(r, 5));
  }
}

function makeDeps(overrides = {}) {
  const settings = Object.freeze({ ...defaultConfig(), token: 't'.repeat(64) });
  const logs = { info: [], warn: [] };
  const deps = {
    store: { get: () => settings },
    cache: { get: async () => null, set: async () => {} },
    queue: new TaskQueue({ maxConcurrency: 1, maxPending: 20 }),
    history: new TranslationHistory(20),
    log: { info: (m) => logs.info.push(String(m)), warn: (m) => logs.warn.push(String(m)) },
    ...overrides,
  };
  return { deps, logs };
}

// 照輸入產生合法輸出的 runClaude 替身
function okResult(prompt) {
  const m = prompt.match(/<input>\n([\s\S]*?)\n<\/input>/);
  const cues = JSON.parse(m[1]).cues.map((c) => ({ id: c.id, text: `譯:${c.text}` }));
  return { data: { cues }, rawEnvelope: { usage: {} }, retried: false, durationMs: 1 };
}

test('排隊期間隔離自檢變成不通過 → 排隊那筆不啟動 claude，回 ISOLATION_CHECK_FAILED，名額歸零', async () => {
  let isolationOk = true;
  const ensureIsolation = async () => {
    if (!isolationOk) throw new ClaudeError('ISOLATION_CHECK_FAILED', '隔離自檢不通過，暫停翻譯：測試');
  };
  const gate = deferred();
  const calls = [];
  const runClaude = async (opts) => {
    calls.push(opts.prompt);
    if (calls.length === 1) await gate.promise; // 第一筆卡住名額
    return okResult(opts.prompt);
  };
  const { deps } = makeDeps({ ensureIsolation, runClaude });

  const first = translateSubtitles({ cues: [{ id: '1', text: '一' }] }, deps);
  await until(() => calls.length === 1, '第一筆開始執行');
  const second = translateSubtitles({ cues: [{ id: '2', text: '二' }] }, deps);
  second.promise.catch(() => {});
  await until(() => deps.queue.getStats().pending === 1, '第二筆排隊中');

  isolationOk = false; // 例如 CLI 更新後重新自檢不通過
  gate.resolve();
  const r1 = await first.promise;
  assert.equal(r1.cues[0].text, '譯:一');
  await assert.rejects(second.promise, (e) => e.code === 'ISOLATION_CHECK_FAILED');
  assert.equal(calls.length, 1, '第二筆沒有啟動 claude');
  assert.deepEqual(deps.queue.getStats(), { active: 0, pending: 0, maxConcurrency: 1 });
  const h = deps.history.list();
  assert.equal(h.length, 2);
  assert.equal(h[0].ok, false);
  assert.equal(h[0].error.code, 'ISOLATION_CHECK_FAILED');
});

test('讀取快取失敗（例如 EBUSY）→ 記一行警告、當作未命中，翻譯照常成功', async () => {
  const calls = [];
  const runClaude = async (opts) => { calls.push(opts); return okResult(opts.prompt); };
  const cache = {
    get: async () => { const e = new Error('EBUSY: resource busy or locked, open \'x.json\''); e.code = 'EBUSY'; throw e; },
    set: async () => {},
  };
  const { deps, logs } = makeDeps({ cache, runClaude });
  const r = await translateSubtitles({ cues: [{ id: 'a', text: 'はい' }] }, deps).promise;
  assert.deepEqual(r.cues, [{ id: 'a', text: '譯:はい' }]);
  assert.equal(r.cached, false);
  assert.equal(calls.length, 1, 'runClaude 被呼叫一次');
  assert.equal(logs.warn.length, 1);
  assert.match(logs.warn[0], /警告：讀取快取失敗，當作沒有快取：EBUSY/);
  assert.equal(deps.history.list()[0].ok, true);
});
