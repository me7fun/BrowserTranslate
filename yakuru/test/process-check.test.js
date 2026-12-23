'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');

const { fastKill, patientKillTree, killTreeFor, createPidWatch, pidExists, LIST_TIMEOUT_MS, CLOCK_SLACK_MS } = require('../test-fixtures/process-check');

const PID = 3999991;
const ALIVE_AT = Date.parse('2026-01-02T03:04:05Z');

function spawnSleeper(t) {
  const child = spawn(process.execPath, ['-e', 'setTimeout(()=>{}, 180000)'], { stdio: 'ignore', windowsHide: true });
  t.after(() => { child.kill(); });
  return child;
}

function fakeWatch({ rows = [], error = null, exists = () => true, complete = true } = {}) {
  const killed = [];
  let lists = 0;
  const watch = createPidWatch({
    exists, kill: (pid) => killed.push(pid), graceMs: 0, pollMs: 5,
    listProcesses: async () => { lists += 1; if (error) throw error; return complete ? [{ pid: process.pid, ppid: 4, name: 'node.exe', createdAt: ALIVE_AT }, ...rows] : rows; },
  });
  return { watch, killed, lists: () => lists };
}
const row = (createdAt, extra = {}) => ({ pid: PID, ppid: 4, name: 'conhost.exe', createdAt, ...extra });

test('真的沒殺的行程 → 判定殘留，訊息有編號、名稱、建立時間、父編號；killIfSame 認得是同一個、殺掉後 → 已結束', async (t) => {
  const child = spawnSleeper(t);
  const watch = createPidWatch();
  watch.add(child.pid, Date.now());
  await assert.rejects(watch.waitGone(child.pid, 600, '測試標籤'), (e) => {
    assert.match(e.message, /測試標籤/);
    assert.match(e.message, new RegExp(`pid ${child.pid}：node\\.exe，建立時間 \\d{4}-\\d\\d-\\d\\dT.*父編號 ${process.pid}`));
    return true;
  });
  assert.equal(await watch.isGoneNow(child.pid), false);
  await assert.rejects(watch.waitAllGone(100));
  assert.equal(await watch.killIfSame(child.pid), true);
  await watch.waitGone(child.pid);
  await watch.waitAllGone();
  assert.equal(await watch.isGoneNow(child.pid), true);
});

test('編號不存在 → 已結束，不列行程', async () => {
  const f = fakeWatch({ exists: () => false });
  f.watch.add(PID, ALIVE_AT);
  await f.watch.waitGone(PID, 50);
  assert.equal(f.lists(), 0);
});

test('編號還在、建立時間晚於 aliveAt → 編號被重用、原行程已結束；killIfSame 不碰它', async () => {
  const f = fakeWatch({ rows: [row(ALIVE_AT + 5000)] });
  f.watch.add(PID, ALIVE_AT);
  await f.watch.waitGone(PID, 2000);
  assert.equal(f.lists(), 1, '中途就認出來，不用等到期限');
  assert.equal(await f.watch.isGoneNow(PID), true);
  assert.equal(await f.watch.killIfSame(PID), false);
  assert.deepEqual(f.killed, []);
});

test('killIfSame：建立時間落在時鐘誤差內（分不清是不是同一個）→ 不殺；不晚於 aliveAt 才殺', async () => {
  for (const [late, kills] of [[1, []], [CLOCK_SLACK_MS, []], [0, [PID]], [-5, [PID]]]) {
    const f = fakeWatch({ rows: [row(ALIVE_AT + late)] });
    f.watch.add(PID, ALIVE_AT);
    assert.equal(await f.watch.killIfSame(PID), kills.length === 1, `晚 ${late} ms`);
    assert.deepEqual(f.killed, kills, `晚 ${late} ms`);
  }
});

test('同一個編號登記多次：以最晚的 aliveAt 為準', async () => {
  const f = fakeWatch({ rows: [row(ALIVE_AT + 5000)] });
  f.watch.addRows([{ pid: PID, aliveAt: ALIVE_AT + 9000 }, { pid: PID, aliveAt: ALIVE_AT }]);
  await assert.rejects(f.watch.waitGone(PID, 30), /conhost\.exe/);
});

for (const [name, opts, pattern] of [
  ['建立時間早於 aliveAt', { rows: [row(ALIVE_AT - 1000)] }, /conhost\.exe，建立時間 2026-01-02T03:04:04/],
  ['建立時間只晚了時鐘誤差以內', { rows: [row(ALIVE_AT + CLOCK_SLACK_MS)] }, /conhost\.exe/],
  ['讀不到建立時間（null）', { rows: [row(null)] }, /建立時間 讀不到/],
  ['讀不到建立時間（NaN）', { rows: [row(NaN)] }, /建立時間 讀不到/],
  ['清單不完整（連測試自己都沒有）', { rows: [row(ALIVE_AT + 5000, { pid: PID + 1 })], complete: false }, /清單不完整/],
  ['列行程失敗', { error: new Error('模擬列行程逾時') }, /列行程失敗（模擬列行程逾時）/],
]) {
  test(`編號還在、${name} → 不放行`, async () => {
    const f = fakeWatch(opts);
    f.watch.add(PID, ALIVE_AT);
    await assert.rejects(f.watch.waitGone(PID, 30), (e) => { assert.match(e.message, pattern); return true; });
    await assert.rejects(f.watch.waitAllGone(30), pattern);
    assert.equal(await f.watch.isGoneNow(PID), false);
  });
}

test('編號還查得到、完整的清單裡卻沒有它 → 已結束', async () => {
  const f = fakeWatch({ rows: [row(ALIVE_AT, { pid: PID + 1 })] });
  f.watch.add(PID, ALIVE_AT);
  assert.equal(await f.watch.isGoneNow(PID), true);
  await f.watch.waitGone(PID, 30);
  await f.watch.waitAllGone(30);
});

test('清單在行程啟動之前就開始列、所以沒有它 → 不算已結束', async () => {
  const f = fakeWatch({ rows: [] });
  f.watch.add(PID, Date.now() + 60000);
  assert.equal(await f.watch.isGoneNow(PID), false);
  await assert.rejects(f.watch.waitGone(PID, 30), /清單.*沒有/);
});

test('killIfSame：讀不到建立時間、清單裡沒有、列行程失敗都不殺；確定是同一個才殺', async () => {
  for (const opts of [{ rows: [row(null)] }, { rows: [] }, { error: new Error('x') }]) {
    const f = fakeWatch(opts);
    f.watch.add(PID, ALIVE_AT);
    assert.equal(await f.watch.killIfSame(PID), false);
    assert.deepEqual(f.killed, []);
  }
  const same = fakeWatch({ rows: [row(ALIVE_AT - 1000)] });
  same.watch.add(PID, ALIVE_AT);
  assert.equal(await same.watch.killIfSame(PID), true);
  assert.deepEqual(same.killed, [PID]);
});

test('isGoneNow：問的當下原行程還活著、之後編號才被重用 → 不算已結束', async () => {
  const f = fakeWatch({ rows: [row(Date.now() + 60000)] });
  f.watch.add(PID, ALIVE_AT);
  assert.equal(await f.watch.isGoneNow(PID), false);
});

test('多個編號共用一次列行程', async () => {
  const pids = [PID, PID + 1, PID + 2];
  const f = fakeWatch({ rows: pids.map((pid) => row(ALIVE_AT + 5000, { pid })) });
  pids.forEach((pid) => f.watch.add(pid, ALIVE_AT));
  await f.watch.waitAllGone(2000);
  assert.equal(f.lists(), 1);
  await Promise.all(pids.map((pid) => f.watch.waitGone(pid, 2000)));
  assert.equal(f.lists(), 2);
});

test('沒有 aliveAt、編號不對、沒登記過 → 丟錯，不當成已結束', async () => {
  const { watch } = fakeWatch({ exists: () => false });
  assert.throws(() => watch.addRows([{ pid: PID }]), /沒有 aliveAt/);
  assert.throws(() => watch.add(0, ALIVE_AT), /編號不對/);
  await assert.rejects(watch.waitGone(PID), /沒有登記過/);
});

test('addPidFile：讀出每個編號，用檔案的修改時間當 aliveAt；空檔丟錯', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yakuru-process-check-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'x.pids');
  fs.writeFileSync(file, `${PID}\n${PID + 1}\n`);
  fs.utimesSync(file, ALIVE_AT / 1000, ALIVE_AT / 1000);
  const f = fakeWatch({ rows: [row(ALIVE_AT + 5000), row(ALIVE_AT - 5000, { pid: PID + 1 })] });
  assert.deepEqual(f.watch.addPidFile(file), [PID, PID + 1]);
  await f.watch.waitGone(PID, 2000);
  await assert.rejects(f.watch.waitGone(PID + 1, 30));
  fs.writeFileSync(file, '');
  assert.throws(() => f.watch.addPidFile(file), /編號不對/);
});

test('fastKill：等本體結束才回；patientKillTree：照傳 spawnedAt 等選項、列行程時限放寬；hang 會生孫行程所以選殺樹', async (t) => {
  const a = spawnSleeper(t);
  assert.deepEqual(await fastKill(a), { clean: true });
  assert.equal(pidExists(a.pid), false);
  assert.deepEqual(await fastKill(a), { clean: true }, '已結束的什麼都不做');

  const spawnedAt = Date.now();
  const b = spawnSleeper(t);
  const got = [];
  const r = await patientKillTree(b, { spawnedAt, log: { warn: (m) => got.push(m) }, listProcesses: async (o) => { got.push(o); return []; } });
  assert.deepEqual(r, { clean: true, descendants: 0 });
  assert.deepEqual(got, [{ timeoutMs: LIST_TIMEOUT_MS }]);
  assert.equal(killTreeFor({ FAKE_CLAUDE_MODE: 'hang' }), patientKillTree);
  assert.equal(killTreeFor({ FAKE_CLAUDE_MODE: 'ok' }), fastKill);
  assert.equal(killTreeFor(), fastKill);
});
