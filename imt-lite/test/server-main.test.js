'use strict';
// 直接執行 server.js（系統匣啟動器的用法）：實例檔、標準輸入的 stop 指令、標準輸入結束都走收尾並刪實例檔
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');

const SERVER = path.join(__dirname, '..', 'server.js');
const FAKE = path.join(__dirname, '..', 'test-fixtures', 'fake-claude.js');

let root;
test.before(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'imt-lite-main-test-')); });
test.after(() => { fs.rmSync(root, { recursive: true, force: true }); });
let n = 0;

function start(t, { control = true, prepare } = {}) {
  const dir = path.join(root, `s-${++n}`);
  const runDir = path.join(dir, 'run');
  fs.mkdirSync(dir, { recursive: true });
  const configPath = path.join(dir, 'config.json');
  // 3a 起通行碼缺了算錯（不自動補發），所以測試的設定檔自己帶一組
  fs.writeFileSync(configPath, JSON.stringify({ token: require('node:crypto').randomBytes(32).toString('hex'), claude: { command: FAKE, argsPrefix: [] } }));
  if (prepare) prepare(runDir);
  const child = spawn(process.execPath, [SERVER], {
    env: {
      ...process.env,
      // IMT_TEST_MODE=1 是測試總開關：少了它，下面幾個覆寫一個都不會生效（會去動正式的 config.json 與 8787，所以這裡一定要帶）
      IMT_TEST_MODE: '1',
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
  const waitFor = (re, what) => (async () => {
    const t0 = Date.now();
    while (!re.test(out)) {
      if (child.exitCode !== null || Date.now() - t0 > 30000) throw new Error(`${what}：${out}`);
      await new Promise((r) => setTimeout(r, 50));
    }
  })();
  const listening = waitFor(/伺服器已啟動：http:\/\/127\.0\.0\.1:(\d+)/, '沒有啟動');
  // 啟動時的兩輪隔離自檢（各開一個假 claude 子行程）都結束了。關機只等子行程 5 秒，整套測試負載重時
  // 自檢的子行程可能來不及結束 → 伺服器照設計保留實例檔（下次啟動清），刪檔的斷言就會失敗。所以先等自檢跑完再送 stop。
  const settled = async () => {
    await waitFor(/隔離自檢(通過|不通過)/, '主要隔離自檢沒有結束');
    await waitFor(/預熱池的隔離自檢/, '預熱池的隔離自檢沒有結束');
  };
  // 帶通行碼查 /api/status（通行碼由伺服器寫回暫存的 config.json）
  const status = async () => {
    const port = /伺服器已啟動：http:\/\/127\.0\.0\.1:(\d+)/.exec(out)[1];
    const { token } = JSON.parse(fs.readFileSync(configPath, 'utf8'));
    const res = await fetch(`http://127.0.0.1:${port}/api/status`, { headers: { 'X-Token': token } });
    assert.equal(res.status, 200);
    return res.json();
  };
  return { child, runDir, exited, listening, settled, status, out: () => out };
}

const files = (dir) => (fs.existsSync(dir) ? fs.readdirSync(dir) : []);

test('stop 指令：收尾、結束代碼 0、刪掉自己的實例檔', { timeout: 60000 }, async (t) => {
  const s = start(t);
  await s.listening;
  await s.settled();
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
  await s.settled();
  s.child.stdin.end();
  assert.equal(await s.exited, 0, s.out());
  assert.match(s.out(), /標準輸入結束/);
  assert.deepEqual(files(s.runDir), []);
});

test('測試用覆寫（IMT_TEST_CONFIG／CACHE／PORT）：沒有測試總開關 IMT_TEST_MODE=1 就一個都不認', () => {
  const { testOptionsFromEnv } = require('../server');
  const env = { IMT_TEST_CONFIG: 'C:\\t\\config.json', IMT_TEST_CACHE: 'C:\\t\\cache', IMT_TEST_PORT: '0' };
  assert.deepEqual(testOptionsFromEnv(env), {});
  assert.deepEqual(testOptionsFromEnv({ ...env, IMT_TEST_MODE: '' }), {});
  assert.deepEqual(testOptionsFromEnv({ ...env, IMT_TEST_MODE: 'true' }), {});
  assert.deepEqual(testOptionsFromEnv({ ...env, IMT_TEST_MODE: '1' }), { configPath: 'C:\\t\\config.json', cacheDir: 'C:\\t\\cache', port: 0 });
  assert.deepEqual(testOptionsFromEnv({ IMT_TEST_MODE: '1' }), {});
  // main() 真的走這個函式（不是另外自己讀環境變數）：main 用 startupPaths，startupPaths 最後疊 testOptionsFromEnv（測試覆寫最優先）
  const src = fs.readFileSync(SERVER, 'utf8');
  assert.equal(src.match(/process\.env\.IMT_TEST_/g), null);
  assert.match(src, /\.\.\.startupPaths\(process\.env\)/);
  assert.match(src, /return \{ \.\.\.dataOptionsFromEnv\(env\), \.\.\.testOptionsFromEnv\(env\) \};/);
});

test('一般啟動：/api/status 的 instance.ok 是 true', { timeout: 60000 }, async (t) => {
  const s = start(t);
  await s.listening;
  assert.deepEqual((await s.status()).instance, { ok: true, reasonCode: null, reason: null });
  await s.settled();
  s.child.stdin.write('stop\n');
  assert.equal(await s.exited, 0, s.out());
});

test('殘留沒清乾淨（這裡用讀不到的實例檔）：伺服器照常啟動，但不建立實例——log 與 /api/status 說明本機模型與語音辨識不會啟動', { timeout: 60000 }, async (t) => {
  // 拿資料夾當實例檔：讀取失敗（不是「不存在」也不是「內容壞掉」）→ 清理回 ok=false
  const s = start(t, { prepare: (runDir) => fs.mkdirSync(path.join(runDir, 'instance-aaaaaaaaaaaa.json'), { recursive: true }) });
  await s.listening;
  assert.match(s.out(), /上次留下的子行程沒清乾淨（READ_INSTANCE: instance-aaaaaaaaaaaa\.json \w+），這次不啟動本機模型與語音辨識/);
  assert.deepEqual(files(s.runDir), ['instance-aaaaaaaaaaaa.json'], '不寫新的實例檔、讀不到的那個不刪');
  const st = await s.status();
  assert.equal(st.instance.ok, false);
  assert.equal(st.instance.reasonCode, 'CLEANUP_INCOMPLETE');
  assert.match(st.instance.reason, /READ_INSTANCE: instance-aaaaaaaaaaaa\.json/);
  await s.settled();
  s.child.stdin.write('stop\n');
  assert.equal(await s.exited, 0, s.out());
  assert.deepEqual(files(s.runDir), ['instance-aaaaaaaaaaaa.json']);
});

test('不是由啟動器啟動（沒有 IMT_TRAY_CONTROL）：標準輸入結束不關機', { timeout: 60000 }, async (t) => {
  const s = start(t, { control: false });
  await s.listening;
  s.child.stdin.end();
  const r = await Promise.race([s.exited, new Promise((res) => setTimeout(() => res('running'), 1500))]);
  assert.equal(r, 'running');
  assert.equal(files(s.runDir).length, 1);
});
