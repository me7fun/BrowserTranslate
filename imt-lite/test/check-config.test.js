'use strict';
// node server.js --check-config（plans/imt-lite-dist-stage3.md 3a）：只載入並驗證設定檔就結束。
// 0＝讀得進去；1＝讀不進去（印原因）；2＝找不到設定檔。不啟動伺服器、不建立新設定檔、不改任何檔、不印通行碼。
// 更新失敗回復時，系統匣用舊版的這個參數檢查「現在的設定舊版讀不讀得進去」（3d）。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFile } = require('node:child_process');

const SERVER = path.join(__dirname, '..', 'server.js');
const TOKEN = '0123456789abcdef'.repeat(4);

let root;
test.before(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'imt-lite-check-config-')); });
test.after(() => { fs.rmSync(root, { recursive: true, force: true }); });

// 乾淨的環境：拿掉會影響位置的變數，LOCALAPPDATA 指到暫存（萬一誤寫實例檔、紀錄也不碰真的資料夾）
function run(extraEnv, args = ['--check-config']) {
  const env = { ...process.env };
  for (const k of Object.keys(env)) if (/^IMT_/i.test(k)) delete env[k];
  env.LOCALAPPDATA = path.join(root, 'localappdata');
  Object.assign(env, extraEnv);
  return new Promise((resolve) => {
    execFile(process.execPath, [SERVER, ...args], { env, timeout: 20000, windowsHide: true }, (err, stdout, stderr) => {
      resolve({ code: err ? (typeof err.code === 'number' ? err.code : -1) : 0, out: `${stdout}\n${stderr}`, killed: !!(err && err.killed) });
    });
  });
}

function snapshot(dir) {
  const out = {};
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else { const st = fs.statSync(p); out[path.relative(dir, p)] = `${st.size}:${st.mtimeMs}:${fs.readFileSync(p, 'hex')}`; }
    }
  };
  if (fs.existsSync(dir)) walk(dir);
  return out;
}

function noTokenIn(text) {
  for (let i = 0; i + 8 <= TOKEN.length; i++) assert.ok(!text.includes(TOKEN.slice(i, i + 8)), '輸出含通行碼片段');
}

test('合法的設定檔 → 結束碼 0、說明讀的是哪個檔；不印通行碼、不改檔、不建檔、不寫實例檔', async () => {
  const dir = fs.mkdtempSync(path.join(root, 'ok-'));
  fs.writeFileSync(path.join(dir, 'config.json'), JSON.stringify({ token: TOKEN, port: 9123, futureKey: 1 }));
  const before = snapshot(dir);
  const r = await run({ IMT_DATA_DIR: dir });
  assert.equal(r.code, 0, r.out);
  assert.ok(r.out.includes(path.join(dir, 'config.json')), r.out);
  noTokenIn(r.out);
  assert.deepEqual(snapshot(dir), before, '不改檔、不建檔（沒有 cache 資料夾、沒有暫存檔）');
  assert.equal(fs.existsSync(path.join(root, 'localappdata')), false, '不寫實例檔、不碰 LOCALAPPDATA');
});

test('值不合的鍵 → 仍然 0（改用預設值），每個鍵印一行；檔案不改', async () => {
  const dir = fs.mkdtempSync(path.join(root, 'warn-'));
  fs.writeFileSync(path.join(dir, 'config.json'), JSON.stringify({ token: TOKEN, concurrency: 99, general: { theme: 'neon' } }));
  const before = snapshot(dir);
  const r = await run({ IMT_DATA_DIR: dir });
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /concurrency/);
  assert.match(r.out, /general\.theme/);
  noTokenIn(r.out);
  assert.deepEqual(snapshot(dir), before);
});

test('S2：輸出分得出哪些鍵退到保守值（關掉／off）、哪些清單丟掉了不合的項目、哪些改用預設值', async () => {
  const dir = fs.mkdtempSync(path.join(root, 'conservative-'));
  fs.writeFileSync(path.join(dir, 'config.json'), JSON.stringify({
    token: TOKEN, userscriptAutoUpdate: 'false', image: { enabled: 'false' }, selection: { blockedSites: ['a.com', ''] }, general: { theme: 'neon' },
  }));
  const r = await run({ IMT_DATA_DIR: dir });
  assert.equal(r.code, 0, r.out);
  const line = (key) => r.out.split(/\r?\n/).find((l) => l.includes(` ${key} `)) || '';
  assert.match(line('userscriptAutoUpdate'), /保守值/, r.out);
  assert.match(line('image.enabled'), /保守值/, r.out);
  assert.match(line('selection.blockedSites'), /不合的項目/, r.out);
  assert.match(line('general.theme'), /預設值/, r.out);
  assert.doesNotMatch(line('general.theme'), /保守值/);
});

test('U2：整塊被替換、裡面的開關被關掉 → 輸出寫「整塊改用預設值，其中的開關已關閉」', async () => {
  const dir = fs.mkdtempSync(path.join(root, 'block-'));
  fs.writeFileSync(path.join(dir, 'config.json'), JSON.stringify({ token: TOKEN, input: [] }));
  const r = await run({ IMT_DATA_DIR: dir });
  assert.equal(r.code, 0, r.out);
  const line = r.out.split(/\r?\n/).find((l) => l.includes(' input ')) || '';
  assert.match(line, /整塊改用預設值/, r.out);
  assert.match(line, /開關已關閉/, r.out);
});

test('讀不進去（語法錯、通行碼缺或格式不對、內容不是物件）→ 結束碼 1 並印原因；不印通行碼、不改檔', async () => {
  const cases = [
    ['syntax', `{ "port": 8787, "token": "${TOKEN}" x }`, /不是合法的 JSON/],
    ['no-token', JSON.stringify({ port: 9000 }), /通行碼/],
    ['short-token', JSON.stringify({ token: 'abc' }), /通行碼/],
    ['array', '[1,2]', /必須是物件/],
  ];
  for (const [name, text, re] of cases) {
    const dir = fs.mkdtempSync(path.join(root, `bad-${name}-`));
    fs.writeFileSync(path.join(dir, 'config.json'), text);
    const before = snapshot(dir);
    const r = await run({ IMT_DATA_DIR: dir });
    assert.equal(r.code, 1, `${name}：${r.out}`);
    assert.match(r.out, re, name);
    noTokenIn(r.out);
    assert.deepEqual(snapshot(dir), before, `${name}：不改檔`);
  }
});

test('找不到設定檔 → 結束碼 2、不建立新的設定檔', async () => {
  const dir = fs.mkdtempSync(path.join(root, 'missing-'));
  const r = await run({ IMT_DATA_DIR: dir });
  assert.equal(r.code, 2, r.out);
  assert.match(r.out, /找不到設定檔/);
  assert.deepEqual(fs.readdirSync(dir), []);
});

test('不啟動伺服器：設定的連接埠沒有被占用，行程自己很快結束', async () => {
  const dir = fs.mkdtempSync(path.join(root, 'nolisten-'));
  const net = require('node:net');
  const port = await new Promise((resolve) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => resolve(p)); }); });
  // 先把埠占住：真的啟動伺服器的話會因為埠被占用而失敗（結束碼 1、印「已被占用」）
  const blocker = net.createServer();
  await new Promise((r) => blocker.listen(port, '127.0.0.1', r));
  try {
    fs.writeFileSync(path.join(dir, 'config.json'), JSON.stringify({ token: TOKEN, port }));
    const t0 = Date.now();
    const r = await run({ IMT_DATA_DIR: dir });
    assert.equal(r.code, 0, r.out);
    assert.ok(!/已被占用|伺服器已啟動/.test(r.out), r.out);
    assert.ok(Date.now() - t0 < 15000);
  } finally { blocker.close(); }
});

test('S5：IMT_DATA_DIR 有設但不認（\\\\?\\ 前綴）→ 印一行警告（帶那個路徑），照下一條規則找設定檔', async () => {
  // 設定檔用測試模式指到暫存（不去讀程式目錄裡可能存在的真設定檔）
  const dir = fs.mkdtempSync(path.join(root, 'rejected-'));
  fs.writeFileSync(path.join(dir, 'c.json'), JSON.stringify({ token: TOKEN }));
  const r = await run({ IMT_DATA_DIR: '\\\\?\\C:\\nowhere-imt', IMT_TEST_MODE: '1', IMT_TEST_CONFIG: path.join(dir, 'c.json') });
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /IMT_DATA_DIR/);
  assert.ok(r.out.includes('\\\\?\\C:\\nowhere-imt'), r.out);
  assert.match(r.out, /資料位置（program）/, '照下一條規則（這裡是開發環境 → 程式目錄）');
  noTokenIn(r.out);
});

test('位置規則和正式啟動相同：測試模式的 IMT_TEST_CONFIG 優先於 IMT_DATA_DIR', async () => {
  const data = fs.mkdtempSync(path.join(root, 'data-'));
  const other = fs.mkdtempSync(path.join(root, 'other-'));
  fs.writeFileSync(path.join(data, 'config.json'), '{ broken');
  fs.writeFileSync(path.join(other, 'cfg.json'), JSON.stringify({ token: TOKEN }));
  const r = await run({ IMT_DATA_DIR: data, IMT_TEST_MODE: '1', IMT_TEST_CONFIG: path.join(other, 'cfg.json') });
  assert.equal(r.code, 0, r.out);
  assert.ok(r.out.includes(path.join(other, 'cfg.json')), r.out);
  // 沒有測試總開關：IMT_TEST_CONFIG 不認，讀的是 IMT_DATA_DIR 那份（壞的）
  const r2 = await run({ IMT_DATA_DIR: data, IMT_TEST_CONFIG: path.join(other, 'cfg.json') });
  assert.equal(r2.code, 1, r2.out);
});
