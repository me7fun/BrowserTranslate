'use strict';
// 按兩下用的 install.cmd、uninstall.cmd：轉交給同資料夾的 install.ps1／uninstall.ps1，跑完停住（pause）、結束代碼照 PowerShell 的。
// 一律用 cmd.exe 實際執行、標準輸入接 NUL（pause 不會卡住）、LOCALAPPDATA 指到暫存資料夾、捷徑放暫存資料夾（-StartMenuDir）、
// 安裝一律 -NoStart、移除一律帶假的開機啟動項登錄路徑（-RunKey）；不下載任何東西（PATH 上有夠新的 node）。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');

const win = process.platform === 'win32';
const IMT = path.join(__dirname, '..');
const INSTALL_CMD = path.join(IMT, 'install.cmd');
const UNINSTALL_CMD = path.join(IMT, 'uninstall.cmd');
const FAKE_RUNKEY = 'HKCU:\\Software\\imt-lite-test-does-not-exist-3b';   // 和 install.test.js 相同
const UNZIP_HINT = '請先把 zip 全部解壓縮，再到解出來的資料夾按兩下';
// cmd 讀不到已經刪掉的批次檔時的訊息（英文、繁中、日文介面）
const BATCH_GONE = /batch file cannot be found|找不到批次檔|バッチ ファイルが見つかりません/i;

let root;
test.before(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'imt-lite-install-cmd-test-')); });
test.after(() => { fs.rmSync(root, { recursive: true, force: true }); });

function baseEnv(extra = {}) {
  const env = { ...process.env };
  for (const k of Object.keys(env)) if (/^IMT_/i.test(k)) delete env[k];
  return { ...env, ...extra };
}

function write(base, rel, content) {
  const p = path.join(base, ...rel.split('/'));
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, content);
}

// 用 cmd.exe /d /s /c "<"批次檔" 參數…>" 執行（/s：只拿掉最外層那一對引號，路徑與參數各自的引號原樣保留）。
// local：這次的 LOCALAPPDATA，一定要在暫存資料夾裡（絕不碰真的 %LOCALAPPDATA%）。pre：在批次檔之前先跑的指令（例如 chcp 950）
function runCmd(file, args, { local, cwd, pre, timeout = 180000 } = {}) {
  assert.ok(local && path.resolve(local).startsWith(root + path.sep), `LOCALAPPDATA 必須在暫存資料夾裡：${local}`);
  const q = (s) => (/[\s&()^!%,;=]/.test(s) || s === '' ? `"${s}"` : s);
  const inner = [`"${file}"`, ...args.map(q)].join(' ');
  const line = `/d /s /c "${pre ? `${pre} & ` : ''}${inner}"`;
  return new Promise((resolve) => {
    const child = spawn('cmd.exe', [line], {
      windowsVerbatimArguments: true, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
      env: baseEnv({ LOCALAPPDATA: local }), cwd: cwd || root,
    });
    const out = [];
    const err = [];
    child.stdout.on('data', (b) => out.push(b));
    child.stderr.on('data', (b) => err.push(b));
    const timer = setTimeout(() => child.kill(), timeout);
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({ code, stdout: Buffer.concat(out).toString('utf8'), stderr: Buffer.concat(err).toString('utf8') });
    });
  });
}

// 假的 Release（解開 zip 後的資料夾）：真的 install.ps1／uninstall.ps1／launch.vbs／install.cmd／uninstall.cmd＋幾個假檔＋release.json
function fakeRelease(version = '1.2.3', { parent = root, name } = {}) {
  const dir = name ? path.join(parent, name) : fs.mkdtempSync(path.join(parent, 'rel-'));
  fs.mkdirSync(dir, { recursive: true });
  for (const f of ['install.ps1', 'uninstall.ps1', 'launch.vbs', 'install.cmd', 'uninstall.cmd']) fs.copyFileSync(path.join(IMT, f), path.join(dir, f));
  write(dir, 'server.js', '// fake server\n');
  write(dir, 'tray/imt-tray.vbs', "' fake\n");
  write(dir, 'prompts/a-v1.md', '# a\n');
  const files = [];
  const walk = (d, pre) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const rel = pre ? `${pre}/${e.name}` : e.name;
      if (e.isDirectory()) walk(path.join(d, e.name), rel);
      else files.push({ path: rel, size: fs.statSync(path.join(d, e.name)).size });
    }
  };
  walk(dir, '');
  fs.writeFileSync(path.join(dir, 'release.json'), JSON.stringify({ schema: 1, version, updater: 1, files }, null, 2));
  return { dir, files };
}

function newLocal(parent = root) {
  const local = fs.mkdtempSync(path.join(parent, 'local-'));
  const sm = fs.mkdtempSync(path.join(parent, 'sm-'));
  return { local, sm, app: path.join(local, 'imt-lite', 'app') };
}

const installCmd = (dir, L, opts = {}) => runCmd(path.join(dir, 'install.cmd'), ['-NoStart', '-StartMenuDir', L.sm], { local: L.local, ...opts });
const uninstallArgs = (L) => ['-Components', 'keep', '-Data', 'keep', '-StartMenuDir', L.sm, '-RunKey', FAKE_RUNKEY];

function assertInstalled(L, version, files) {
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(L.app, 'current.json'), 'utf8')), { version, dir: version });
  const vdir = path.join(L.app, 'versions', version);
  for (const f of files) assert.equal(fs.statSync(path.join(vdir, ...f.path.split('/'))).size, f.size, f.path);
  assert.ok(fs.existsSync(path.join(vdir, 'uninstall.cmd')), '裝好的資料夾裡有 uninstall.cmd');
  assert.ok(fs.existsSync(path.join(L.sm, 'imt-lite.lnk')), '捷徑在暫存的開始功能表資料夾');
}

// ---------------------------------------------------------------------------
// 檔案格式
// ---------------------------------------------------------------------------

test('install.cmd、uninstall.cmd：CRLF 換行、沒有 BOM；中文只出現在 :noscript 之後（合法的 UTF-8），前面的指令全是 ASCII', () => {
  for (const f of [INSTALL_CMD, UNINSTALL_CMD]) {
    const b = fs.readFileSync(f);
    assert.notDeepEqual([...b.subarray(0, 3)], [0xef, 0xbb, 0xbf], `${f} 不可以有 BOM`);
    for (let i = 0; i < b.length; i++) if (b[i] === 0x0a) assert.equal(b[i - 1], 0x0d, `${f} 第 ${i} 個位元組的換行不是 CRLF`);
    assert.equal(b[b.length - 1], 0x0a, `${f} 最後要換行`);
    const label = b.indexOf(Buffer.from('\r\n:noscript\r\n'));
    assert.ok(label > 0, `${f} 要有 :noscript`);
    assert.ok(b.subarray(0, label).every((x) => x < 0x80), `${f} 在 :noscript 之前只能有 ASCII`);
    const text = b.toString('utf8');
    assert.equal(Buffer.from(text, 'utf8').compare(b), 0, `${f} 是合法的 UTF-8`);
    assert.ok(text.includes(UNZIP_HINT), f);
  }
});

// ---------------------------------------------------------------------------
// 同資料夾沒有 ps1（沒解壓縮、直接在 zip 預覽裡按兩下）
// ---------------------------------------------------------------------------

test('install.cmd、uninstall.cmd 單獨放在空資料夾：印出「請先把 zip 全部解壓縮」的說明（不是亂碼）、結束代碼非 0、不建任何東西', { skip: !win, timeout: 60000 }, async () => {
  for (const f of [INSTALL_CMD, UNINSTALL_CMD]) {
    const lonely = fs.mkdtempSync(path.join(root, 'lonely-'));
    const cmd = path.join(lonely, path.basename(f));
    fs.copyFileSync(f, cmd);
    const L = newLocal();
    const r = await runCmd(cmd, [], { local: L.local, cwd: lonely });
    assert.notEqual(r.code, 0, r.stdout + r.stderr);
    assert.ok(r.stdout.includes(UNZIP_HINT), `${path.basename(f)}：${r.stdout}`);
    assert.ok(r.stdout.includes(`找不到 ${path.basename(f).replace('.cmd', '.ps1')}`), r.stdout);
    assert.equal(r.stderr, '', r.stderr);
    assert.deepEqual(fs.readdirSync(L.local), [], '什麼都不建');
    assert.deepEqual(fs.readdirSync(lonely), [path.basename(f)]);
  }
});

test('沒有 ps1 的說明：主控台字碼頁是 950（繁中）、437（英文）、932（日文）時一樣印得出正確的中文，印完把字碼頁換回原本的', { skip: !win, timeout: 60000 }, async () => {
  const lonely = fs.mkdtempSync(path.join(root, 'lonely-cp-'));
  for (const f of [INSTALL_CMD, UNINSTALL_CMD]) fs.copyFileSync(f, path.join(lonely, path.basename(f)));
  const L = newLocal();
  for (const name of ['install.cmd', 'uninstall.cmd']) {
    for (const cp of ['950', '437', '932']) {
      // 先把主控台設成那個字碼頁再執行批次檔（輸出導向時 cmd 照當時的字碼頁編碼；說明那一句是切到 65001 才印的）
      const r = await runCmd(path.join(lonely, name), [], { local: L.local, cwd: lonely, pre: `chcp ${cp} >nul` });
      assert.ok(r.stdout.includes(UNZIP_HINT), `${name} @${cp}：${r.stdout}`);
      assert.equal(r.stderr, '', `${name} @${cp}：${r.stderr}`);
    }
  }
  // 字碼頁換回原本的：批次檔之後在同一個 cmd 裡再跑 chcp，看到的要是一開始設的 950
  const r = await new Promise((resolve) => {
    const child = spawn('cmd.exe', [`/d /s /c "chcp 950 >nul & "${path.join(lonely, 'install.cmd')}" & chcp"`], {
      windowsVerbatimArguments: true, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], env: baseEnv({ LOCALAPPDATA: L.local }), cwd: lonely,
    });
    const out = [];
    child.stdout.on('data', (b) => out.push(b));
    child.on('close', () => resolve(Buffer.concat(out).toString('latin1')));
  });
  assert.match(r.trim().split(/\r?\n/).pop(), /\b950\b/, `執行後字碼頁要回到 950：${r}`);
});

// ---------------------------------------------------------------------------
// 從解壓縮的資料夾安裝、從兩個位置移除
// ---------------------------------------------------------------------------

test('install.cmd：在解壓縮的資料夾按兩下（目前目錄＝那個資料夾）→ 裝進暫存的 LOCALAPPDATA，版本資料夾裡有 uninstall.cmd、結束代碼 0；參數原樣轉交（-NoStart、-StartMenuDir）', { skip: !win, timeout: 180000 }, async () => {
  const { dir, files } = fakeRelease('1.2.3');
  const L = newLocal();
  const r = await installCmd(dir, L, { cwd: dir });
  assert.equal(r.code, 0, r.stdout + r.stderr);
  assertInstalled(L, '1.2.3', files);
  assert.match(r.stdout, /Press any key|請按任意鍵|続行するには何かキーを押してください/, '跑完有 pause');
});

test('路徑有空白、中文、& 與 ! 時也對：install.cmd 從別的資料夾用完整路徑執行；再到已安裝的資料夾（LOCALAPPDATA 的路徑也有這些字元）執行 uninstall.cmd', { skip: !win, timeout: 240000 }, async () => {
  const parent = fs.mkdtempSync(path.join(root, 'sp-'));
  const { dir, files } = fakeRelease('1.2.3', { parent, name: 'imt lite 解壓縮 R&D!x' });
  const local = path.join(parent, 'Local App 資料 A&B!');
  const sm = path.join(parent, 'Start Menu 捷徑');
  fs.mkdirSync(local);
  fs.mkdirSync(sm);
  const L = { local, sm, app: path.join(local, 'imt-lite', 'app') };
  const r = await installCmd(dir, L, { cwd: root });
  assert.equal(r.code, 0, r.stdout + r.stderr);
  assertInstalled(L, '1.2.3', files);
  const vdir = path.join(L.app, 'versions', '1.2.3');
  const u = await runCmd(path.join(vdir, 'uninstall.cmd'), uninstallArgs(L), { local: L.local, cwd: vdir });
  assert.equal(u.code, 0, u.stdout + u.stderr);
  assert.doesNotMatch(u.stdout + u.stderr, BATCH_GONE);
  assert.equal(fs.existsSync(path.join(L.local, 'imt-lite')), false);
  assert.equal(fs.existsSync(path.join(L.sm, 'imt-lite.lnk')), false);
});

test('uninstall.cmd：解壓縮的資料夾已經刪掉、到已安裝的 versions\\<版本>\\ 按兩下（目前目錄＝那個資料夾）→ app\\ 刪乾淨、結束代碼 0、沒有「找不到批次檔」', { skip: !win, timeout: 180000 }, async () => {
  const { dir } = fakeRelease('1.2.3');
  const L = newLocal();
  assert.equal((await installCmd(dir, L, { cwd: dir })).code, 0);
  fs.rmSync(dir, { recursive: true, force: true });
  write(path.join(L.local, 'imt-lite'), 'data/config.json', '{"token":"t"}');
  const vdir = path.join(L.app, 'versions', '1.2.3');
  const r = await runCmd(path.join(vdir, 'uninstall.cmd'), uninstallArgs(L), { local: L.local, cwd: vdir });
  assert.equal(r.code, 0, r.stdout + r.stderr);
  assert.doesNotMatch(r.stdout + r.stderr, BATCH_GONE);
  assert.equal(fs.existsSync(L.app), false, 'app\\ 連同 versions 都刪掉');
  assert.equal(fs.existsSync(path.join(L.sm, 'imt-lite.lnk')), false, '捷徑刪掉');
  assert.ok(fs.existsSync(path.join(L.local, 'imt-lite', 'data', 'config.json')), '-Data keep：設定保留');
  assert.match(r.stdout, /Press any key|請按任意鍵|続行するには何かキーを押してください/, '跑完有 pause');
});

test('uninstall.cmd：在解壓縮的資料夾執行也能移除（結束代碼 0、app\\ 刪乾淨，解壓縮的資料夾不動）', { skip: !win, timeout: 180000 }, async () => {
  const { dir } = fakeRelease('1.2.3');
  const L = newLocal();
  assert.equal((await installCmd(dir, L, { cwd: dir })).code, 0);
  const r = await runCmd(path.join(dir, 'uninstall.cmd'), uninstallArgs(L), { local: L.local, cwd: dir });
  assert.equal(r.code, 0, r.stdout + r.stderr);
  assert.doesNotMatch(r.stdout + r.stderr, BATCH_GONE);
  assert.equal(fs.existsSync(path.join(L.local, 'imt-lite')), false);
  assert.ok(fs.existsSync(path.join(dir, 'uninstall.ps1')));
});

// ---------------------------------------------------------------------------
// 結束代碼照 PowerShell 的
// ---------------------------------------------------------------------------

test('結束代碼傳回來：更新鎖被佔住時 install.cmd 與（已安裝位置的）uninstall.cmd 都回 2、不動檔；來源不完整時 install.cmd 回 1', { skip: !win, timeout: 240000 }, async () => {
  const { dir } = fakeRelease('1.2.3');
  const L = newLocal();
  assert.equal((await installCmd(dir, L, { cwd: dir })).code, 0);
  const vdir = path.join(L.app, 'versions', '1.2.3');
  const fd = fs.openSync(path.join(L.app, 'update.lock'), 'r+');
  try {
    const i = await installCmd(dir, L, { cwd: dir });
    assert.equal(i.code, 2, i.stdout + i.stderr);
    const u = await runCmd(path.join(vdir, 'uninstall.cmd'), uninstallArgs(L), { local: L.local, cwd: vdir });
    assert.equal(u.code, 2, u.stdout + u.stderr);
    assert.doesNotMatch(u.stdout + u.stderr, BATCH_GONE);
    assert.ok(fs.existsSync(path.join(vdir, 'uninstall.cmd')), '拿不到鎖：什麼都不刪');
    assert.ok(fs.existsSync(path.join(L.app, 'current.json')));
  } finally { fs.closeSync(fd); }

  const broken = fakeRelease('1.2.3');
  fs.rmSync(path.join(broken.dir, 'prompts', 'a-v1.md'));
  const L2 = newLocal();
  const b = await installCmd(broken.dir, L2, { cwd: broken.dir });
  assert.equal(b.code, 1, b.stdout + b.stderr);
  assert.equal(fs.existsSync(path.join(L2.app, 'current.json')), false);
});
