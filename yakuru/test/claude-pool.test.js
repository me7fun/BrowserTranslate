'use strict';
// 預熱行程池（claude-pool.js）與 runClaudeJsonFast 帶 pool 的路徑（plans/imt-lite-speed.md 項目 D）。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const claude = require('../claude');
const { createWarmPool, MAX_SIZE } = require('../claude-pool');
const { fastKill, createPidWatch, pidExists } = require('../test-fixtures/process-check');

const FAKE = path.join(__dirname, '..', 'test-fixtures', 'fake-claude.js');
const CONFIG = Object.freeze({ claude: { command: process.execPath, argsPrefix: [FAKE] } });
const RESOLVED = claude.resolveClaudeCommand(CONFIG);
const CUES = [{ id: 'c1', text: 'こんにちは' }, { id: 'c2', text: 'さようなら' }];
const GOOD = { cues: [{ id: 'c1', text: '譯:こんにちは' }, { id: 'c2', text: '譯:さようなら' }] };

let root;
const procs = createPidWatch();
const allLogs = [];
test.before(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'yakuru-pool-test-')); });
test.after(async () => {
  for (let i = 0; i < 40; i++) {
    try { fs.rmSync(root, { recursive: true, force: true }); return; } catch { await sleep(100); }
  }
});

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const cwd = () => path.join(root, 'cwd');

async function until(fn, label, ms = 8000) {
  const end = Date.now() + ms;
  while (!(await fn())) { if (Date.now() > end) throw new Error(`等待逾時：${label}`); await sleep(20); }
}

function newLog() {
  const f = path.join(root, `log-${allLogs.length}.log`);
  allLogs.push(f);
  return f;
}
function rows(file) {
  if (!fs.existsSync(file)) return [];
  return procs.addRows(fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)));
}

function idlePids(pool) {
  return pool.idlePids().map((pid) => procs.add(pid, Date.now()));
}

function quietLog() {
  const lines = [];
  return { lines, log: { info: (m) => lines.push(String(m)), warn: (m) => lines.push(String(m)) } };
}

function validateCues(data) {
  if (!data || !Array.isArray(data.cues) || data.cues.length !== CUES.length) return { ok: false, message: 'cues 不符' };
  return { ok: true, data };
}

function makePool(extra = {}) {
  const { log, lines } = quietLog();
  const pool = createWarmPool({ getSize: () => 2, log, killTree: fastKill, ...extra });
  pool.setEnabled(true);
  return { pool, lines };
}

function run(pool, logFile, { env = {}, systemPrompt = '測試用系統提示', ...extra } = {}) {
  return claude.runClaudeJsonFast({
    prompt: `請翻譯\n<input>\n${JSON.stringify({ cues: CUES })}\n</input>`, model: 'haiku', timeoutMs: 15000, config: CONFIG,
    validate: validateCues, systemPrompt, log: quietLog().log, cwd: cwd(), killTree: fastKill, pool,
    env: { FAKE_CLAUDE_LOG: logFile, ...env }, ...extra,
  });
}

test('池子關著：take 回 null、不啟動任何行程；runClaudeJsonFast 帶它也走文字輸入（沒有 --input-format）', async () => {
  const { pool } = makePool();
  pool.setEnabled(false);
  const logFile = newLog();
  assert.equal(pool.take({ resolved: RESOLVED, args: ['-p'], env: {}, cwd: cwd() }), null);
  assert.equal(pool.idleCount(), 0);
  const res = await run(pool, logFile);
  assert.deepEqual(res.data, GOOD);
  const r = rows(logFile);
  assert.equal(r.filter((x) => x.kind === 'pool-spawn').length, 0);
  const json = r.find((x) => x.kind === 'json');
  assert.equal(json.argv.includes('--input-format'), false);
  await pool.close();
});

test('haiku＋關思考：預先開好、取用與補開的行程 argv 全部相同且帶 --effort low', async () => {
  const { pool } = makePool();
  const logFile = newLog();
  const env = { MAX_THINKING_TOKENS: '0' };
  await run(pool, logFile, { env });
  await until(() => pool.idleCount() === 2, '補滿 2 個');
  idlePids(pool);
  await run(pool, logFile, { env });
  assert.equal(pool.stats().taken, 1, '第二批用的是預先開好的行程');
  await until(() => pool.idleCount() === 2 && rows(logFile).filter((r) => r.kind === 'pool-spawn').length >= 4, '補回 2 個');
  idlePids(pool);
  const all = rows(logFile);
  for (const r of all) assert.deepEqual(r.argv, all[0].argv);
  assert.equal(all[0].argv[all[0].argv.indexOf('--effort') + 1], 'low');
  await pool.close();
});

test('第一批冷啟動（同一組 stream-json 引數）並補滿池子；第二批用的是預先開好的行程，用完再補滿', async () => {
  const { pool } = makePool();
  const logFile = newLog();
  const r1 = await run(pool, logFile);
  assert.deepEqual(r1.data, GOOD);
  let r = rows(logFile);
  const first = r.find((x) => x.kind === 'json');
  assert.equal(first.pooled, true);
  assert.deepEqual(first.argv.slice(0, 7), ['-p', '--output-format', 'stream-json', '--verbose', '--include-partial-messages', '--input-format', 'stream-json']);
  assert.ok(first.argv.includes('--strict-mcp-config'), '隔離旗標照帶');
  await until(() => pool.idleCount() === 2, '補滿 2 個');
  const idle = idlePids(pool);
  assert.equal(idle.includes(first.pid), false, '第一批是自己啟動的，不是池子裡的');
  await sleep(150);
  const t0 = Date.now();
  const r2 = await run(pool, logFile);
  assert.deepEqual(r2.data, GOOD);
  r = rows(logFile);
  const second = r.filter((x) => x.kind === 'json')[1];
  assert.equal(second.pid, idle[0], '用的是最早開好的那一個');
  const spawnRow = r.find((x) => x.kind === 'pool-spawn' && x.pid === second.pid);
  assert.ok(spawnRow.at < t0, '行程在這一批開始之前就啟動了');
  await until(() => pool.idleCount() === 2, '用掉一個後補回 2 個');
  assert.deepEqual(pool.stats().taken, 1);
  await pool.close();
});

test('兩份系統提示交替（一般／帶標記）：兩組各自保留、互不擠掉；第三組在兩組都剛用過時不用池子、自己啟動', async () => {
  const { pool } = makePool();
  const logFile = newLog();
  await run(pool, logFile, { systemPrompt: 'A' });
  await until(() => pool.idleCount() === 2, 'A 組補滿');
  const groupA = idlePids(pool);
  await run(pool, logFile, { systemPrompt: 'B' });
  await until(() => pool.idleCount() === 4, 'A、B 各 2 個');
  assert.equal(pool.groupCount(), 2);
  const groupB = pool.idlePids().filter((pid) => !groupA.includes(pid));
  assert.equal(groupB.length, 2);
  const r = await run(pool, logFile, { systemPrompt: 'A' });
  assert.deepEqual(r.data, GOOD);
  let json = rows(logFile).filter((x) => x.kind === 'json');
  assert.equal(json[2].pid, groupA[0], '回到 A 時用的是 A 組先開好的行程');
  await until(() => pool.idleCount() === 4, '補回');
  const before = pool.idlePids();
  const rc = await run(pool, logFile, { systemPrompt: 'C' });
  assert.deepEqual(rc.data, GOOD);
  json = rows(logFile).filter((x) => x.kind === 'json');
  assert.equal(before.includes(json[3].pid), false, 'C 是自己啟動的');
  assert.equal(json[3].pooled, true, '引數照樣是 stream-json 輸入（同一條路）');
  assert.equal(pool.groupCount(), 2);
  assert.equal(pool.stats().bypassed, 1);
  await sleep(200);
  assert.deepEqual(pool.idlePids().sort(), before.sort(), '沒有補開 C、也沒有結束 A、B');
  await pool.close();
});

test('組數滿、最久沒用的那組已閒置 evictAfterMs 以上 → 新條件讓它讓位（例如改了模型）', async () => {
  const { pool } = makePool({ evictAfterMs: 300 });
  const logFile = newLog();
  await run(pool, logFile, { systemPrompt: 'A' });
  await until(() => pool.idleCount() === 2, 'A 組補滿');
  const groupA = idlePids(pool);
  await sleep(400);
  await run(pool, logFile, { systemPrompt: 'B' });
  await until(() => pool.idleCount() === 4, 'A、B 各 2 個');
  const groupB = pool.idlePids().filter((pid) => !groupA.includes(pid));
  await run(pool, logFile, { systemPrompt: 'C' });
  assert.equal(pool.stats().bypassed, 0);
  assert.equal(pool.groupCount(), 2);
  for (const pid of groupA) await procs.waitGone(pid, 5000, `A 組的 ${pid} 被結束`);
  for (const pid of groupB) assert.equal(pidExists(pid), true, `B 組的 ${pid} 留著`);
  await until(() => pool.idleCount() === 4, 'B、C 各 2 個');
  await pool.close();
});

test('閒置 idleMs 沒人拿：全部結束、不再補；下一次 take 才重新補', async () => {
  const opened = [];
  const spawnChild = (spec) => {
    const started = claude.spawnChild(spec);
    procs.add(started.child.pid, Date.now());
    opened.push(started.child);
    return started;
  };
  const { pool, lines } = makePool({ idleMs: 400, spawnChild });
  const logFile = newLog();
  await run(pool, logFile);
  assert.equal(opened.length, 2, '補滿 2 個');
  await until(() => pool.idleCount() === 0, '閒置收掉');
  assert.ok(lines.some((l) => l.includes('這組全部結束')), '是閒置到期收掉的');
  assert.equal(pool.stats().diedIdle, 0, '不是自己結束的');
  for (const child of opened) await procs.waitGone(child.pid);
  await sleep(200);
  assert.equal(opened.length, 2, '不會自己再補');
  assert.equal(pool.idleCount(), 0);
  await run(pool, logFile);
  assert.equal(opened.length, 4, '再次使用後補滿');
  await pool.close();
  for (const child of opened) await procs.waitGone(child.pid);
});

test('閒置中自己結束的行程：從池子移除、不立刻補（記一筆警告）', async () => {
  const { pool, lines } = makePool();
  const logFile = newLog();
  await run(pool, logFile, { env: { FAKE_CLAUDE_POOL_EXIT_MS: '300' } });
  await until(() => pool.stats().diedIdle === 2, '兩個都自己結束', 5000);
  assert.equal(pool.idleCount(), 0);
  await sleep(200);
  assert.equal(pool.idleCount(), 0, '不立刻補');
  assert.ok(lines.some((l) => l.includes('閒置中自己結束')));
  await pool.close();
});

test('close()：閒置的全部結束；之後 take 回 null、不再補', async () => {
  const { pool } = makePool();
  const logFile = newLog();
  await run(pool, logFile);
  await until(() => pool.idleCount() === 2, '補滿');
  const pids = idlePids(pool);
  await pool.close();
  for (const pid of pids) await procs.waitGone(pid);
  assert.equal(pool.enabled(), false);
  assert.equal(pool.take({ resolved: RESOLVED, args: ['-p'], env: {}, cwd: cwd() }), null);
  assert.equal(pool.idleCount(), 0);
});

test('預開數夾在 0～MAX_SIZE：getSize 回 99 也只開 MAX_SIZE 個；回 0 不開', async () => {
  const big = makePool({ getSize: () => 99 });
  const logFile = newLog();
  await run(big.pool, logFile);
  await until(() => big.pool.idleCount() === MAX_SIZE, `開到 ${MAX_SIZE}`);
  await sleep(200);
  assert.equal(big.pool.idleCount(), MAX_SIZE);
  await big.pool.close();
  const zero = makePool({ getSize: () => 0 });
  await run(zero.pool, newLog());
  await sleep(200);
  assert.equal(zero.pool.idleCount(), 0);
  await zero.pool.close();
});

test('每個行程各自驗 init：不合格（拿得到工具）或結果行先於 init → ISOLATION_CHECK_FAILED、不重試、不採用結果', async () => {
  for (const init of ['{"tools":["Read"]}', '{"mcp_servers":[{"name":"x"}]}', '{"permissionMode":"bypassPermissions"}', 'none']) {
    const { pool } = makePool({ getSize: () => 0 });
    const logFile = newLog();
    await assert.rejects(run(pool, logFile, { env: { FAKE_CLAUDE_POOL_INIT: init } }),
      (e) => e.code === 'ISOLATION_CHECK_FAILED' && e.retried === false, init);
    assert.equal(rows(logFile).filter((x) => x.kind === 'json').length, 1, `${init}：只啟動一次`);
    await pool.close();
  }
});

test('重試也走池子：格式錯一次 → 第一次冷啟動，重試拿第一次啟動時補進來的行程、帶重試提示', async () => {
  const { pool } = makePool();
  const logFile = newLog();
  const res = await run(pool, logFile, { env: { FAKE_CLAUDE_MODE: 'bad-once' } });
  assert.equal(res.retried, true);
  assert.deepEqual(res.data, GOOD);
  const json = rows(logFile).filter((x) => x.kind === 'json');
  assert.deepEqual(json.map((x) => x.retry), [false, true]);
  assert.ok(json.every((x) => x.pooled === true));
  assert.deepEqual([pool.stats().missed, pool.stats().taken], [1, 1]);
  await pool.close();
});

test('中止：已中止的請求不向池子拿行程（池子裡的行程原封不動）', async () => {
  const { pool } = makePool();
  const logFile = newLog();
  await run(pool, logFile);
  await until(() => pool.idleCount() === 2, '補滿');
  const before = pool.idlePids();
  const ctl = new AbortController();
  ctl.abort();
  await assert.rejects(run(pool, logFile, { signal: ctl.signal }), (e) => e.code === 'SHUTTING_DOWN');
  assert.deepEqual(pool.idlePids(), before);
  await pool.close();
});

test('checkIsolation（inputFormat: stream-json）：寫一則訊息後讀 init；合格 ok、拿得到工具 TOOLS_NOT_EMPTY', async () => {
  const logFile = newLog();
  const ok = await claude.checkIsolation({ config: CONFIG, cwd: cwd(), killTree: fastKill, inputFormat: 'stream-json', env: { FAKE_CLAUDE_LOG: logFile } });
  assert.equal(ok.ok, true, ok.reason);
  const r = rows(logFile);
  assert.ok(r.some((x) => x.kind === 'pool-check'));
  const spawn = r.find((x) => x.kind === 'pool-spawn');
  assert.ok(spawn.argv.includes('--input-format') && spawn.argv.includes('--include-partial-messages'));
  const bad = await claude.checkIsolation({ config: CONFIG, cwd: cwd(), killTree: fastKill, inputFormat: 'stream-json',
    env: { FAKE_CLAUDE_LOG: logFile, FAKE_CLAUDE_POOL_INIT: '{"tools":["Bash"]}' } });
  assert.equal(bad.ok, false);
  assert.equal(bad.reasonCode, 'TOOLS_NOT_EMPTY');
});

// 翻好一段先顯示（plans/imt-lite-stream-partial.md 第 1 點）：runClaudeJsonFast 的 onText／onReset
test('onText／onReset：池子與文字輸入兩條路都把累積文字交出去；重試前 onReset；init 不合格時一個字都不交', async () => {
  for (const enabled of [true, false]) {
    const { pool } = makePool();
    pool.setEnabled(enabled);
    const logFile = newLog();
    const texts = [];
    let resets = 0;
    const res = await run(pool, logFile, { onText: (t) => texts.push(t), onReset: () => { resets += 1; texts.push(null); } });
    assert.deepEqual(res.data, GOOD);
    assert.ok(texts.length >= 2, `${enabled}：onText 次數 ${texts.length}`);
    for (let i = 1; i < texts.length; i++) assert.ok(texts[i].startsWith(texts[i - 1]), '每次都是下一次的前綴');
    assert.equal(texts.at(-1), JSON.stringify(GOOD));
    assert.equal(resets, 0);
    const again = [];
    let r2 = 0;
    const res2 = await run(pool, logFile, { env: { FAKE_CLAUDE_MODE: 'bad-once' }, onText: (t) => again.push(t), onReset: () => { r2 += 1; again.push(null); } });
    assert.equal(res2.retried, true);
    assert.equal(r2, 1);
    const at = again.indexOf(null);
    assert.ok(at > 0 && again[at - 1] === '這不是 JSON {', '第一次的文字在 reset 之前');
    assert.equal(again.at(-1), JSON.stringify(GOOD));
    await pool.close();
  }
  for (const init of ['{"tools":["Read"]}', 'none']) {
    const { pool } = makePool({ getSize: () => 0 });
    const texts = [];
    await assert.rejects(run(pool, newLog(), { env: { FAKE_CLAUDE_POOL_INIT: init }, onText: (t) => texts.push(t) }),
      (e) => e.code === 'ISOLATION_CHECK_FAILED');
    assert.deepEqual(texts, [], `${init}：合格的 init 出現前不交出任何文字`);
    await pool.close();
  }
});

test('onText／onReset 丟例外不影響結果', async () => {
  const { pool } = makePool();
  const res = await run(pool, newLog(), { env: { FAKE_CLAUDE_MODE: 'bad-once' }, onText: () => { throw new Error('boom'); }, onReset: () => { throw new Error('boom'); } });
  assert.deepEqual(res.data, GOOD);
  await pool.close();
});

test('dropIdle（plans/yakuru-api-credit.md）：閒置的全部收掉、池子照樣開著；正在用的不動；之後補的行程用新環境，不會用清空前那組留下的', async () => {
  const specs = [];
  const { pool } = makePool({ getSize: () => 1, spawnChild: (spec) => { specs.push(spec.env); return claude.spawnChild(spec); } });
  const logFile = newLog();
  const want = (env) => ({ resolved: RESOLVED, args: claude.buildArgs({ model: 'haiku', systemPrompt: 'S', outputFormat: 'stream-json', partial: true, inputFormat: 'stream-json' }), env: { FAKE_CLAUDE_LOG: logFile, ...env }, cwd: cwd() });
  assert.equal(pool.take(want({})), null);
  const used = pool.take(want({}));
  assert.ok(used, '第二次拿到預熱行程');
  const idle = idlePids(pool);
  assert.equal(idle.length, 1);
  pool.dropIdle();
  assert.deepEqual([pool.idleCount(), pool.groupCount(), pool.enabled()], [0, 0, true]);
  await procs.waitGone(idle[0]);
  assert.equal(pidExists(used.child.pid), true, '已經拿走的照跑');
  assert.equal(pool.take(want({ ANTHROPIC_AUTH_TOKEN: undefined })), null);
  assert.equal('ANTHROPIC_AUTH_TOKEN' in specs.at(-1), true, '補進來的是新環境（分組的鍵看不出這個差別）');
  await fastKill(used.child);
  await pool.close();
  assert.doesNotThrow(() => pool.dropIdle());
});

test('收尾：所有假替身都已結束', async () => {
  for (const f of allLogs) rows(f);
  assert.ok(procs.size() > 5);
  await procs.waitAllGone(15000, '所有假替身都已結束');
});
