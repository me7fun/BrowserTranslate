'use strict';
// 直接執行 server.js（系統匣啟動器的用法）：實例檔、標準輸入的 stop 指令、標準輸入結束都走收尾並刪實例檔
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');

const SERVER = path.join(__dirname, '..', 'server.js');
const FAKE = path.join(__dirname, 'fixtures', 'fake-claude.js');

let root;
test.before(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'imt-lite-main-test-')); });
test.after(() => { fs.rmSync(root, { recursive: true, force: true }); });
let n = 0;

function start(t, { control = true } = {}) {
  const dir = path.join(root, `s-${++n}`);
  const runDir = path.join(dir, 'run');
  fs.mkdirSync(dir, { recursive: true });
  const configPath = path.join(dir, 'config.json');
  fs.writeFileSync(configPath, JSON.stringify({ claude: { command: FAKE, argsPrefix: [] } }));
  const child = spawn(process.execPath, [SERVER], {
    env: {
      ...process.env,
      IMT_RUN_DIR: runDir, IMT_TEST_CONFIG: configPath, IMT_TEST_CACHE: path.join(dir, 'cache'), IMT_TEST_PORT: '0',
      ...(control ? { IMT_TRAY_CONTROL: '1' } : { IMT_TRAY_CONTROL: '' }),
    },
    stdio: ['pipe', 'pipe', 'pipe'],
    windowsHide: true,
  });
  let out = '';
  child.stdout.on('data', (d) => { out += d; });
  child.stderr.on('data', (d) => { out += d; });
  const exited = new Promise((r) => child.once('exit', (code) => r(code)));
  t.after(() => { if (child.exitCode === null) child.kill(); });
  const listening = (async () => {
    const t0 = Date.now();
    while (!/伺服器已啟動：http:\/\/127\.0\.0\.1:(\d+)/.test(out)) {
      if (child.exitCode !== null || Date.now() - t0 > 20000) throw new Error(`沒有啟動：${out}`);
      await new Promise((r) => setTimeout(r, 50));
    }
  })();
  return { child, runDir, exited, listening, out: () => out };
}

const files = (dir) => (fs.existsSync(dir) ? fs.readdirSync(dir) : []);

test('stop 指令：收尾、結束代碼 0、刪掉自己的實例檔', { timeout: 60000 }, async (t) => {
  const s = start(t);
  await s.listening;
  const f = files(s.runDir);
  assert.equal(f.length, 1);
  assert.match(f[0], /^instance-[0-9a-f]{12}\.json$/);
  const rec = JSON.parse(fs.readFileSync(path.join(s.runDir, f[0]), 'utf8'));
  assert.equal(rec.pid, s.child.pid);
  s.child.stdin.write('ignored\nstop\n');
  assert.equal(await s.exited, 0, s.out());
  assert.match(s.out(), /啟動器的停止指令/);
  assert.deepEqual(files(s.runDir), []);
});

test('標準輸入結束（啟動器不見了）：同樣收尾、結束代碼 0', { timeout: 60000 }, async (t) => {
  const s = start(t);
  await s.listening;
  s.child.stdin.end();
  assert.equal(await s.exited, 0, s.out());
  assert.match(s.out(), /標準輸入結束/);
  assert.deepEqual(files(s.runDir), []);
});

test('不是由啟動器啟動（沒有 IMT_TRAY_CONTROL）：標準輸入結束不關機', { timeout: 60000 }, async (t) => {
  const s = start(t, { control: false });
  await s.listening;
  s.child.stdin.end();
  const r = await Promise.race([s.exited, new Promise((res) => setTimeout(() => res('running'), 1500))]);
  assert.equal(r, 'running');
  assert.equal(files(s.runDir).length, 1);
});
