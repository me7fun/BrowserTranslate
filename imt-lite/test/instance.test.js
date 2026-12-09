'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn, execFileSync } = require('node:child_process');

const { cleanupStale, createInstance, prepareInstance, hasMarker, ownerAlive } = require('../instance');

let root;
test.before(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'imt-lite-instance-test-')); });
test.after(() => { fs.rmSync(root, { recursive: true, force: true }); });
let n = 0;
const newDir = () => path.join(root, `run-${++n}`);

function writeRec(dir, id, rec) {
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `instance-${id}.json`);
  fs.writeFileSync(file, JSON.stringify({ marker: `imt-inst-${id}`, ...rec }));
  return file;
}

test('hasMarker：整個字詞相符才算', () => {
  const m = 'imt-inst-0123456789ab';
  assert.equal(hasMarker(`llama-server.exe -m x --alias ${m}`, m), true);
  assert.equal(hasMarker(`python.exe w.py --imt-instance=${m}`, m), true);
  assert.equal(hasMarker(`python.exe w.py --imt-instance=${m}c`, m), false);
  assert.equal(hasMarker(`python.exe w.py --imt-instance=${m}c x ${m}`, m), true);
  assert.equal(hasMarker(null, m), false);
  assert.equal(hasMarker(`x ${m}`, 'imt-inst-bad'), false);   // marker 格式不對一律不比
});

test('ownerAlive：pid 在而且建立時間相符才算活著；拿不到建立時間當活著', () => {
  const rec = { pid: 10, startedAt: 1_000_000 };
  assert.equal(ownerAlive(rec, []), false);
  assert.equal(ownerAlive(rec, [{ pid: 10, createdAt: 1_002_000 }]), true);
  assert.equal(ownerAlive(rec, [{ pid: 10, createdAt: 1_900_000 }]), false);   // pid 被別的行程重用
  assert.equal(ownerAlive(rec, [{ pid: 10, createdAt: null }]), true);
});

test('createInstance：寫好實例檔、marker 格式、remove 刪檔', () => {
  const dir = newDir();
  const inst = createInstance({ runDir: dir, port: 8787 });
  assert.match(inst.marker, /^imt-inst-[0-9a-f]{12}$/);
  const rec = JSON.parse(fs.readFileSync(inst.file, 'utf8'));
  assert.equal(rec.pid, process.pid);
  assert.equal(rec.marker, inst.marker);
  assert.equal(rec.port, 8787);
  assert.ok(Math.abs(rec.startedAt - (Date.now() - process.uptime() * 1000)) < 2000);
  assert.deepEqual(fs.readdirSync(dir), [path.basename(inst.file)]);   // 沒留暫存檔
  inst.remove();
  assert.deepEqual(fs.readdirSync(dir), []);
});

test('createInstance：寫不進去 → 丟錯；prepareInstance 回 instance=null', async () => {
  const blocker = path.join(root, `blocker-${++n}`);
  fs.writeFileSync(blocker, 'x');   // 拿檔案當資料夾 → mkdir 失敗
  assert.throws(() => createInstance({ runDir: path.join(blocker, 'run') }));
  const r = await prepareInstance({ runDir: path.join(blocker, 'run'), listProcesses: async () => [] });
  assert.equal(r.instance, null);
  assert.ok(r.error);
});

test('cleanupStale：擁有者活著不碰；擁有者不在 → 殺帶 marker 的行程、刪檔；別人的 marker 不碰', async () => {
  const dir = newDir();
  const aliveFile = writeRec(dir, 'aaaaaaaaaaaa', { pid: 100, startedAt: 5000 });
  const deadFile = writeRec(dir, 'bbbbbbbbbbbb', { pid: 200, startedAt: 5000 });
  let procs = [
    { pid: 100, createdAt: 5500, commandLine: null },
    { pid: 101, createdAt: 6000, commandLine: 'llama-server --alias imt-inst-aaaaaaaaaaaa' },
    { pid: 201, createdAt: 6000, commandLine: 'llama-server --alias imt-inst-bbbbbbbbbbbb' },
    { pid: 202, createdAt: 6000, commandLine: 'python w.py --imt-instance=imt-inst-bbbbbbbbbbbb' },
  ];
  const killed = [];
  const r = await cleanupStale({
    runDir: dir,
    listProcesses: async () => procs,
    killProcess: async (pid) => { killed.push(pid); procs = procs.filter((p) => p.pid !== pid); },
    pollMs: 1,
  });
  assert.equal(r.ok, true);
  assert.deepEqual(killed.sort(), [201, 202]);
  assert.deepEqual(r.cleaned, [{ id: 'bbbbbbbbbbbb', killed: [201, 202] }]);
  assert.deepEqual(r.skipped, ['aaaaaaaaaaaa']);
  assert.ok(fs.existsSync(aliveFile));
  assert.ok(!fs.existsSync(deadFile));
});

test('cleanupStale：殺不掉 → ok=false、列出殘留、實例檔留著', async () => {
  const dir = newDir();
  const file = writeRec(dir, 'cccccccccccc', { pid: 300, startedAt: 5000 });
  const procs = [{ pid: 301, createdAt: 1, commandLine: 'x --alias imt-inst-cccccccccccc' }];
  const r = await cleanupStale({ runDir: dir, listProcesses: async () => procs, killProcess: async () => {}, killWaitMs: 20, pollMs: 5 });
  assert.equal(r.ok, false);
  assert.deepEqual(r.leftover, [{ id: 'cccccccccccc', pids: [301] }]);
  assert.ok(fs.existsSync(file));
});

test('cleanupStale：列不出行程 → ok=false、什麼都不刪；沒有實例檔時不列行程', async () => {
  const dir = newDir();
  const file = writeRec(dir, 'dddddddddddd', { pid: 400, startedAt: 5000 });
  const r = await cleanupStale({ runDir: dir, listProcesses: async () => { throw new Error('boom'); } });
  assert.equal(r.ok, false);
  assert.match(r.error, /LIST_PROCESSES/);
  assert.ok(fs.existsSync(file));
  let called = false;
  const r2 = await cleanupStale({ runDir: newDir(), listProcesses: async () => { called = true; return []; } });
  assert.equal(r2.ok, true);
  assert.equal(called, false);
});

test('cleanupStale：壞檔與 marker 不符的檔直接刪', async () => {
  const dir = newDir();
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'instance-eeeeeeeeeeee.json'), '{bad');
  writeRec(dir, 'ffffffffffff', { pid: 1, startedAt: 1, marker: 'imt-inst-000000000000' });
  fs.writeFileSync(path.join(dir, 'other.txt'), 'keep');
  const r = await cleanupStale({ runDir: dir, listProcesses: async () => [] });
  assert.equal(r.ok, true);
  assert.deepEqual(fs.readdirSync(dir), ['other.txt']);
});

// 真的行程：擁有者已不在的實例留下一個帶 marker 的行程（這裡用 detached 的 node 模擬「Node 死了、子行程還在」），清理要找得到並結束它
test('cleanupStale（真行程）：找到帶 marker 的行程並結束；不在清單上的行程不受影響', { timeout: 60000 }, async () => {
  const dir = newDir();
  const id = '0f0f0f0f0f0f';
  const marker = `imt-inst-${id}`;
  const victim = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)', '--', `--imt-instance=${marker}`], { detached: true, stdio: 'ignore', windowsHide: true });
  const bystander = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)', '--', `--imt-instance=${marker}0`], { detached: true, stdio: 'ignore', windowsHide: true });
  victim.unref(); bystander.unref();
  const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
  try {
    writeRec(dir, id, { pid: 999999, startedAt: 1 });   // 擁有者不存在
    const r = await cleanupStale({ runDir: dir });
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.deepEqual(r.cleaned.map((c) => c.killed), [[victim.pid]]);
    assert.equal(alive(victim.pid), false);
    assert.equal(alive(bystander.pid), true);
    assert.deepEqual(fs.readdirSync(dir), []);
  } finally {
    for (const p of [victim, bystander]) {
      try { if (process.platform === 'win32') execFileSync('taskkill', ['/PID', String(p.pid), '/F'], { stdio: 'ignore' }); else process.kill(p.pid, 'SIGKILL'); } catch { /* 已不在 */ }
    }
  }
});
