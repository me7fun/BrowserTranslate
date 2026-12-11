'use strict';
// 按兩下用的 install.cmd、uninstall.cmd：轉交給同資料夾的 install.ps1／uninstall.ps1，結束代碼照 PowerShell 的；
// 成功（0）時倒數 5 秒自己關（timeout；輸入被導向時它立刻失敗，要安靜、不改結束代碼），失敗時停住（pause）。
// 一律用 cmd.exe 實際執行、標準輸入接 NUL（pause、timeout 不會卡住）、LOCALAPPDATA 指到暫存資料夾、捷徑放暫存資料夾（-StartMenuDir）、
// 安裝一律 -NoStart、移除一律帶假的開機啟動項登錄路徑（-RunKey）、解除安裝登記一律寫到 HKCU:\Software\imt-lite-test-<隨機>\…
// （-UninstallKey；每個暫存的 LOCALAPPDATA 一個，測試結束整個刪掉）；不下載任何東西（PATH 上有夠新的 node）。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const crypto = require('node:crypto');
const path = require('node:path');
const { spawn, execFile, execFileSync } = require('node:child_process');

const win = process.platform === 'win32';
const IMT = path.join(__dirname, '..');
const INSTALL_CMD = path.join(IMT, 'install.cmd');
const UNINSTALL_CMD = path.join(IMT, 'uninstall.cmd');
const FAKE_RUNKEY = 'HKCU:\\Software\\imt-lite-test-does-not-exist-3b';   // 和 install.test.js 相同
// 解除安裝登記的測試位置（絕不寫真的 HKCU\…\Uninstall\imt-lite）：newLocal() 給每個暫存安裝一個子機碼，test.after 整個刪掉
const KEY_ROOT_NAME = `imt-lite-test-${crypto.randomBytes(6).toString('hex')}`;
const KEY_ROOT = `HKCU:\\Software\\${KEY_ROOT_NAME}`;
const MENU_REMOVE = '移除 imt-lite.lnk';
const UNZIP_HINT = '請先把 zip 全部解壓縮，再到解出來的資料夾按兩下';
// cmd 讀不到已經刪掉的批次檔時的訊息（英文、繁中、日文介面）
const BATCH_GONE = /batch file cannot be found|找不到批次檔|バッチ ファイルが見つかりません/i;
// pause 的提示（英文、繁中、日文介面）。結尾一定帶「 . . .」（中間有空白的三個點）：日文的 timeout 倒數也有「続行するには何かキーを押してください」，
// 但結尾是「...」，所以比對到結尾才不會把倒數誤認成 pause
const PAUSE_PROMPT = /(Press any key to continue|請按任意鍵繼續|続行するには何かキーを押してください) \. \. \./;
// timeout 在輸入被導向（測試一律接 NUL）時的錯誤（英文、繁中、日文介面），以及 PATH 上 Git 的 Unix timeout 或假的 timeout 被叫到時的輸出。
// 倒數本身的文字（例如繁中的「等候 5 秒後，請按任何一個鍵繼續 ...」）只有接真的主控台輸入才會出現，NUL 輸入下永遠看不到，所以這裡不比對；
// 「倒數有沒有真的執行」改由靜態檢查（兩個 .cmd 都用完整路徑叫系統的 timeout.exe）與手動開視窗實測把關
const TIMEOUT_TRACE = /Input redirection is not supported|不支援輸入重新導向|入力のリダイレクトはサポートされていません|timeout: |FAKE-TIMEOUT/i;
// 成功時倒數用的那一段（兩個 .cmd 一字不差）
const TIMEOUT_CALL = '"%SystemRoot%\\System32\\timeout.exe" /t 5';
// install.ps1／register.ps1 遇到「設定 → 應用程式」裡已經有別的安裝的同名登記時印的說明；uninstall.ps1 遇到不是這個安裝的捷徑時印的說明
const REG_CONFLICT = '已經有另一個同名的項目';
const LINK_NOT_OURS = /捷徑不是指向這個安裝，不刪|讀不到捷徑的內容，不刪/;

let root;
test.before(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'imt-lite-install-cmd-test-')); });
test.after(() => {
  fs.rmSync(root, { recursive: true, force: true });
  try { execFileSync('reg.exe', ['delete', `HKCU\\Software\\${KEY_ROOT_NAME}`, '/f'], { stdio: 'ignore', windowsHide: true }); } catch { /* 沒有建過 */ }
});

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
// envExtra：額外的環境變數（例如在 PATH 最前面放一個假的 timeout）
function runCmd(file, args, { local, cwd, pre, envExtra = {}, timeout = 180000 } = {}) {
  assert.ok(local && path.resolve(local).startsWith(root + path.sep), `LOCALAPPDATA 必須在暫存資料夾裡：${local}`);
  const q = (s) => (/[\s&()^!%,;=]/.test(s) || s === '' ? `"${s}"` : s);
  const inner = [`"${file}"`, ...args.map(q)].join(' ');
  const line = `/d /s /c "${pre ? `${pre} & ` : ''}${inner}"`;
  return new Promise((resolve) => {
    const child = spawn('cmd.exe', [line], {
      windowsVerbatimArguments: true, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
      env: baseEnv({ ...envExtra, LOCALAPPDATA: local }), cwd: cwd || root,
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

// 假的 Release（解開 zip 後的資料夾）：真的 install.ps1／uninstall.ps1／launch.vbs／install.cmd／uninstall.cmd／register.ps1／uninstall-entry.ps1＋幾個假檔＋release.json
function fakeRelease(version = '1.2.3', { parent = root, name } = {}) {
  const dir = name ? path.join(parent, name) : fs.mkdtempSync(path.join(parent, 'rel-'));
  fs.mkdirSync(dir, { recursive: true });
  for (const f of ['install.ps1', 'uninstall.ps1', 'launch.vbs', 'install.cmd', 'uninstall.cmd', 'register.ps1', 'uninstall-entry.ps1']) fs.copyFileSync(path.join(IMT, f), path.join(dir, f));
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
  return { local, sm, app: path.join(local, 'imt-lite', 'app'), key: newKey(local) };
}

function newKey(local) { return `${KEY_ROOT}\\${crypto.createHash('sha1').update(local).digest('hex').slice(0, 12)}\\imt-lite`; }

function assertTestKey(key) { assert.ok(key && key.startsWith(KEY_ROOT + '\\'), `-UninstallKey 一定要是測試位置：${key}`); }

const installCmd = (dir, L, opts = {}) => { assertTestKey(L.key); return runCmd(path.join(dir, 'install.cmd'), ['-NoStart', '-StartMenuDir', L.sm, '-UninstallKey', L.key], { local: L.local, ...opts }); };
const uninstallArgs = (L) => { assertTestKey(L.key); return ['-Components', 'keep', '-Data', 'keep', '-StartMenuDir', L.sm, '-RunKey', FAKE_RUNKEY, '-UninstallKey', L.key]; };

// 登記的所有值（名稱 → 值）；機碼不存在回 null。輸出用 UTF-8（路徑有中文）
function regGet(key) {
  assertTestKey(key);
  const script = `[Console]::OutputEncoding = [Text.Encoding]::UTF8
if (-not (Test-Path -LiteralPath '${key}')) { 'null' } else {
  $o = [ordered]@{}; $p = Get-ItemProperty -LiteralPath '${key}'
  foreach ($n in @((Get-Item -LiteralPath '${key}').Property)) { $o[$n] = $p.$n }
  [pscustomobject]$o | ConvertTo-Json -Compress }`;
  return new Promise((resolve, reject) => {
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { windowsHide: true }, (err, stdout, stderr) => {
      if (err) reject(new Error(`${err.message}\n${stderr}`)); else resolve(JSON.parse(String(stdout).trim().split(/\r?\n/).pop()));
    });
  });
}

function assertInstalled(L, version, files) {
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(L.app, 'current.json'), 'utf8')), { version, dir: version });
  const vdir = path.join(L.app, 'versions', version);
  for (const f of files) assert.equal(fs.statSync(path.join(vdir, ...f.path.split('/'))).size, f.size, f.path);
  assert.ok(fs.existsSync(path.join(vdir, 'uninstall.cmd')), '裝好的資料夾裡有 uninstall.cmd');
  assert.ok(fs.existsSync(path.join(L.sm, 'imt-lite', 'imt-lite.lnk')), '啟動捷徑在暫存的開始功能表資料夾');
  assert.ok(fs.existsSync(path.join(L.sm, 'imt-lite', MENU_REMOVE)), '移除捷徑在暫存的開始功能表資料夾');
  assert.ok(fs.existsSync(path.join(L.app, 'uninstall.cmd')) && fs.existsSync(path.join(L.app, 'uninstall.ps1')), '固定移除入口');
}

// 成功（結束代碼 0）：走 timeout 倒數，不停住；輸入是 NUL 時 timeout 立刻失敗，但不能留下任何訊息
function assertAutoClose(r, label = '') {
  assert.doesNotMatch(r.stdout + r.stderr, PAUSE_PROMPT, `${label}成功時不停在「按任意鍵」：${r.stdout}`);
  assert.doesNotMatch(r.stdout + r.stderr, TIMEOUT_TRACE, `${label}沒有 timeout 的錯誤訊息：${r.stdout}${r.stderr}`);
}

// 失敗（結束代碼非 0）：停住（pause 的提示），不倒數
function assertWaits(r, label = '') {
  assert.match(r.stdout, PAUSE_PROMPT, `${label}失敗時停住讓人看說明：${r.stdout}`);
  assert.doesNotMatch(r.stdout + r.stderr, TIMEOUT_TRACE, `${label}失敗時不倒數：${r.stdout}${r.stderr}`);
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
  assertAutoClose(r);
});

test('路徑有空白、中文、& 與 ! 時也對：install.cmd 從別的資料夾用完整路徑執行；再到已安裝的資料夾（LOCALAPPDATA 的路徑也有這些字元）執行 uninstall.cmd', { skip: !win, timeout: 240000 }, async () => {
  const parent = fs.mkdtempSync(path.join(root, 'sp-'));
  const { dir, files } = fakeRelease('1.2.3', { parent, name: 'imt lite 解壓縮 R&D!x' });
  const local = path.join(parent, 'Local App 資料 A&B!');
  const sm = path.join(parent, 'Start Menu 捷徑');
  fs.mkdirSync(local);
  fs.mkdirSync(sm);
  const L = { local, sm, app: path.join(local, 'imt-lite', 'app'), key: newKey(local) };
  const r = await installCmd(dir, L, { cwd: root });
  assert.equal(r.code, 0, r.stdout + r.stderr);
  assertInstalled(L, '1.2.3', files);
  assertAutoClose(r, 'install.cmd：');
  const vdir = path.join(L.app, 'versions', '1.2.3');
  const u = await runCmd(path.join(vdir, 'uninstall.cmd'), uninstallArgs(L), { local: L.local, cwd: vdir });
  assert.equal(u.code, 0, u.stdout + u.stderr);
  assert.doesNotMatch(u.stdout + u.stderr, BATCH_GONE);
  assertAutoClose(u, 'uninstall.cmd：');
  assert.equal(fs.existsSync(path.join(L.local, 'imt-lite')), false);
  assert.deepEqual(fs.readdirSync(L.sm), [], '捷徑與 imt-lite 資料夾刪掉');
  assert.equal(await regGet(L.key), null, '登記刪掉');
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
  assert.deepEqual(fs.readdirSync(L.sm), [], '捷徑與 imt-lite 資料夾刪掉');
  assert.equal(await regGet(L.key), null, '登記刪掉');
  assert.ok(fs.existsSync(path.join(L.local, 'imt-lite', 'data', 'config.json')), '-Data keep：設定保留');
  assertAutoClose(r);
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
  assertAutoClose(r);
});

test('成功時的倒數用系統內建的 timeout（完整路徑）：PATH 最前面與目前資料夾都放一個假的 timeout，install.cmd、uninstall.cmd 都不會叫到它，結束代碼 0、沒有任何 timeout 訊息', { skip: !win, timeout: 240000 }, async () => {
  const fake = fs.mkdtempSync(path.join(root, 'fake-timeout-'));
  for (const n of ['timeout.cmd', 'timeout.bat']) fs.writeFileSync(path.join(fake, n), '@echo FAKE-TIMEOUT\r\n@exit /b 7\r\n');
  const envExtra = { PATH: `${fake};${process.env.PATH}` };
  const { dir } = fakeRelease('1.2.3');
  const L = newLocal();
  const i = await installCmd(dir, L, { cwd: fake, envExtra });
  assert.equal(i.code, 0, i.stdout + i.stderr);
  assertAutoClose(i, 'install.cmd：');
  const u = await runCmd(path.join(dir, 'uninstall.cmd'), uninstallArgs(L), { local: L.local, cwd: fake, envExtra });
  assert.equal(u.code, 0, u.stdout + u.stderr);
  assertAutoClose(u, 'uninstall.cmd：');
  assert.equal(fs.existsSync(path.join(L.local, 'imt-lite')), false);
});

// ---------------------------------------------------------------------------
// 結束代碼照 PowerShell 的
// ---------------------------------------------------------------------------

test('結束代碼傳回來、失敗時停住不倒數：更新鎖被佔住時 install.cmd 與（已安裝位置的）uninstall.cmd 都回 2、不動檔；來源不完整時 install.cmd 回 1', { skip: !win, timeout: 240000 }, async () => {
  const { dir } = fakeRelease('1.2.3');
  const L = newLocal();
  assert.equal((await installCmd(dir, L, { cwd: dir })).code, 0);
  const vdir = path.join(L.app, 'versions', '1.2.3');
  const fd = fs.openSync(path.join(L.app, 'update.lock'), 'r+');
  try {
    const i = await installCmd(dir, L, { cwd: dir });
    assert.equal(i.code, 2, i.stdout + i.stderr);
    assertWaits(i, 'install.cmd：');
    const u = await runCmd(path.join(vdir, 'uninstall.cmd'), uninstallArgs(L), { local: L.local, cwd: vdir });
    assert.equal(u.code, 2, u.stdout + u.stderr);
    assert.doesNotMatch(u.stdout + u.stderr, BATCH_GONE);
    assertWaits(u, 'uninstall.cmd：');
    assert.ok(fs.existsSync(path.join(vdir, 'uninstall.cmd')), '拿不到鎖：什麼都不刪');
    assert.ok(fs.existsSync(path.join(L.app, 'current.json')));
  } finally { fs.closeSync(fd); }

  const broken = fakeRelease('1.2.3');
  fs.rmSync(path.join(broken.dir, 'prompts', 'a-v1.md'));
  const L2 = newLocal();
  const b = await installCmd(broken.dir, L2, { cwd: broken.dir });
  assert.equal(b.code, 1, b.stdout + b.stderr);
  assertWaits(b, '來源不完整：');
  assert.equal(fs.existsSync(path.join(L2.app, 'current.json')), false);
});

// ---------------------------------------------------------------------------
// 固定移除入口 app\uninstall.cmd → app\uninstall.ps1（uninstall-entry.ps1）→ versions\<版本>\uninstall.ps1（plans/imt-lite-startmenu-register.md 包 1）
// ---------------------------------------------------------------------------

test('從固定移除入口移除（app\\uninstall.cmd -Yes …）：路徑含空白、中文、&、! 各一次 → 結束代碼 0、app\\ 整個不見、捷徑與登記都清掉、沒有「找不到批次檔」', { skip: !win, timeout: 600000 }, async () => {
  for (const name of ['Local App Data', 'Local 資料夾', 'Local A&B', 'Local A!B']) {
    const parent = fs.mkdtempSync(path.join(root, 'fx-'));
    const local = path.join(parent, name);
    const sm = path.join(parent, 'sm');
    fs.mkdirSync(local);
    fs.mkdirSync(sm);
    const L = { local, sm, app: path.join(local, 'imt-lite', 'app'), key: newKey(local) };
    const { dir } = fakeRelease('1.2.3');
    const i = await installCmd(dir, L, { cwd: dir });
    assert.equal(i.code, 0, `${name}: ${i.stdout}${i.stderr}`);
    assert.ok(await regGet(L.key), `${name}：登記在`);
    fs.rmSync(dir, { recursive: true, force: true });   // 解壓縮的資料夾已經刪掉
    const u = await runCmd(path.join(L.app, 'uninstall.cmd'), ['-Yes', ...uninstallArgs(L)], { local: L.local, cwd: L.local });
    assert.equal(u.code, 0, `${name}: ${u.stdout}${u.stderr}`);
    assert.doesNotMatch(u.stdout + u.stderr, BATCH_GONE, name);
    assertAutoClose(u, `${name}：`);
    assert.equal(fs.existsSync(path.join(L.local, 'imt-lite')), false, `${name}：app\\ 整個不見`);
    assert.deepEqual(fs.readdirSync(L.sm), [], `${name}：捷徑與 imt-lite 資料夾刪掉`);
    assert.equal(await regGet(L.key), null, `${name}：登記刪掉`);
  }
});

test('登記的 UninstallString（和「移除 imt-lite」捷徑同一個命令列）照原樣執行：找得到 app\\uninstall.cmd、先問確認；不能互動（輸入是 NUL）→ 不移除、結束代碼 0、app\\ 還在', { skip: !win, timeout: 240000 }, async () => {
  const parent = fs.mkdtempSync(path.join(root, 'us-'));
  const local = path.join(parent, 'Local 資料 A&B!');
  const sm = path.join(parent, 'sm');
  fs.mkdirSync(local);
  fs.mkdirSync(sm);
  const L = { local, sm, app: path.join(local, 'imt-lite', 'app'), key: newKey(local) };
  const { dir } = fakeRelease('1.2.3');
  assert.equal((await installCmd(dir, L, { cwd: dir })).code, 0);
  const reg = await regGet(L.key);
  const m = /^"([^"]+)" (.*)$/.exec(reg.UninstallString);
  assert.ok(m, reg.UninstallString);
  assert.match(m[1], /\\System32\\cmd\.exe$/i);
  const r = await new Promise((resolve) => {
    const child = spawn(m[1], [m[2]], { windowsVerbatimArguments: true, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], env: baseEnv({ LOCALAPPDATA: L.local }), cwd: L.local });
    const out = [];
    const err = [];
    child.stdout.on('data', (b) => out.push(b));
    child.stderr.on('data', (b) => err.push(b));
    child.on('close', (code) => resolve({ code, stdout: Buffer.concat(out).toString('utf8'), stderr: Buffer.concat(err).toString('utf8') }));
  });
  assert.equal(r.code, 0, r.stdout + r.stderr);
  assert.ok(r.stdout.includes('沒有移除'), r.stdout);
  assert.doesNotMatch(r.stdout + r.stderr, BATCH_GONE);
  assertAutoClose(r, '不移除（結束代碼 0）：');
  assert.ok(fs.existsSync(path.join(L.app, 'current.json')), 'app\\ 還在');
  assert.ok(fs.existsSync(path.join(L.sm, 'imt-lite', MENU_REMOVE)), '捷徑還在');
  assert.ok(await regGet(L.key), '登記還在');
});

test('從固定移除入口移除、拿不到更新鎖 → 結束代碼 2、什麼都沒動（固定入口、捷徑、登記、current.json 都還在）', { skip: !win, timeout: 240000 }, async () => {
  const { dir } = fakeRelease('1.2.3');
  const L = newLocal();
  assert.equal((await installCmd(dir, L, { cwd: dir })).code, 0);
  const regBefore = await regGet(L.key);
  const fd = fs.openSync(path.join(L.app, 'update.lock'), 'r+');
  try {
    const u = await runCmd(path.join(L.app, 'uninstall.cmd'), ['-Yes', ...uninstallArgs(L)], { local: L.local, cwd: L.local });
    assert.equal(u.code, 2, u.stdout + u.stderr);
    assert.doesNotMatch(u.stdout + u.stderr, BATCH_GONE);
    assertWaits(u);
    for (const f of ['uninstall.cmd', 'uninstall.ps1', 'current.json', 'launch.vbs']) assert.ok(fs.existsSync(path.join(L.app, f)), f);
    assert.deepEqual(fs.readdirSync(path.join(L.sm, 'imt-lite')).sort(), ['imt-lite.lnk', MENU_REMOVE].sort());
    assert.deepEqual(await regGet(L.key), regBefore);
  } finally { fs.closeSync(fd); }
});

// ---------------------------------------------------------------------------
// 做完了但有需要使用者看的訊息（結束代碼 0 但印了警告）：從 .cmd 執行時 ps1 回 10，.cmd 停住、對外交出 0；直接執行 ps1 結束代碼不變
// ---------------------------------------------------------------------------

function runPs1(file, args, L, envExtra = {}) {
  assert.ok(L.local && path.resolve(L.local).startsWith(root + path.sep), `LOCALAPPDATA 必須在暫存資料夾裡：${L.local}`);
  return new Promise((resolve) => {
    const child = spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', file, ...args], {
      windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], env: baseEnv({ ...envExtra, LOCALAPPDATA: L.local }), cwd: root,
    });
    const out = [];
    child.stdout.on('data', (b) => out.push(b));
    child.stderr.on('data', (b) => out.push(b));
    child.on('close', (code) => resolve({ code, stdout: Buffer.concat(out).toString('utf8'), stderr: '' }));
  });
}

// 在測試用的登錄位置先放一筆別的安裝的登記（InstallLocation 指向別處）：安裝時登記會衝突、不覆寫，安裝照樣算完成
function seedForeignRegistration(key) {
  assertTestKey(key);
  const k = key.replace(/^HKCU:\\/, 'HKCU\\');
  execFileSync('reg.exe', ['add', k, '/v', 'DisplayName', '/d', 'someone else', '/f'], { stdio: 'ignore', windowsHide: true });
  execFileSync('reg.exe', ['add', k, '/v', 'InstallLocation', '/d', 'C:\\Somewhere\\Else\\app', '/f'], { stdio: 'ignore', windowsHide: true });
}

// 在暫存的開始功能表資料夾放一個舊位置的同名捷徑（指向別處）：移除時不刪它、說明一句，移除照樣算完成
function seedForeignShortcut(sm) {
  assert.ok(path.resolve(sm).startsWith(root + path.sep), sm);
  const lnk = path.join(sm, 'imt-lite.lnk');
  execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
    `$l = (New-Object -ComObject WScript.Shell).CreateShortcut('${lnk}'); $l.TargetPath = "$env:SystemRoot\\System32\\notepad.exe"; $l.Arguments = '"C:\\Somewhere\\Else\\launch.vbs"'; $l.Save()`], { windowsHide: true });
  assert.ok(fs.existsSync(lnk));
  return lnk;
}

test('安裝成功但有警告（「設定 → 應用程式」已經有別的安裝的同名登記）：經 install.cmd → 印出衝突說明、停住（pause）、cmd 結束代碼 0；直接跑 install.ps1 → 結束代碼 0；直接跑但帶 IMT_FROM_CMD=1 → 10', { skip: !win, timeout: 300000 }, async () => {
  const { dir } = fakeRelease('1.2.3');
  const L = newLocal();
  seedForeignRegistration(L.key);
  const r = await installCmd(dir, L, { cwd: dir });
  assert.equal(r.code, 0, r.stdout + r.stderr);
  assert.ok(r.stdout.includes(REG_CONFLICT), r.stdout);
  assertWaits(r, '有警告：');
  assert.ok(fs.existsSync(path.join(L.app, 'current.json')), '安裝本身完成');

  for (const [envExtra, want] of [[{}, 0], [{ IMT_FROM_CMD: '1' }, 10]]) {
    const L2 = newLocal();
    seedForeignRegistration(L2.key);
    const d = await runPs1(path.join(dir, 'install.ps1'), ['-NoStart', '-StartMenuDir', L2.sm, '-UninstallKey', L2.key], L2, envExtra);
    assert.equal(d.code, want, `${JSON.stringify(envExtra)}: ${d.stdout}`);
    assert.ok(d.stdout.includes(REG_CONFLICT), d.stdout);
  }
});

test('移除成功但有警告（開始功能表舊位置有一個不是這個安裝的同名捷徑）：版本資料夾的 uninstall.cmd、固定移除入口 app\\uninstall.cmd -Yes 都停住（pause）、結束代碼 0；直接跑 uninstall.ps1 → 結束代碼 0', { skip: !win, timeout: 300000 }, async () => {
  const { dir } = fakeRelease('1.2.3');
  for (const via of ['versions', 'entry', 'direct']) {
    const L = newLocal();
    assert.equal((await installCmd(dir, L, { cwd: dir })).code, 0, via);
    const lnk = seedForeignShortcut(L.sm);
    const vdir = path.join(L.app, 'versions', '1.2.3');
    let r;
    if (via === 'versions') r = await runCmd(path.join(vdir, 'uninstall.cmd'), uninstallArgs(L), { local: L.local, cwd: vdir });
    else if (via === 'entry') r = await runCmd(path.join(L.app, 'uninstall.cmd'), ['-Yes', ...uninstallArgs(L)], { local: L.local, cwd: L.local });
    else r = await runPs1(path.join(vdir, 'uninstall.ps1'), uninstallArgs(L), L);
    assert.equal(r.code, 0, `${via}: ${r.stdout}${r.stderr}`);
    assert.match(r.stdout, LINK_NOT_OURS, via);
    assert.doesNotMatch(r.stdout + r.stderr, BATCH_GONE, via);
    if (via !== 'direct') assertWaits(r, `${via}：`);
    assert.equal(fs.existsSync(path.join(L.local, 'imt-lite')), false, `${via}：移除本身完成`);
    assert.ok(fs.existsSync(lnk), `${via}：別人的捷徑不動`);
  }
});

// ---------------------------------------------------------------------------
// 倒數真的會執行（靜態）、各種結束代碼的對應（假的 ps1）
// ---------------------------------------------------------------------------

test('兩個 .cmd 成功時都用完整路徑叫系統的 timeout.exe 倒數 5 秒（一字不差），而且這台的 %SystemRoot%\\System32\\timeout.exe 存在', () => {
  for (const f of [INSTALL_CMD, UNINSTALL_CMD]) {
    const text = fs.readFileSync(f, 'utf8');
    assert.ok(text.includes(TIMEOUT_CALL), `${f} 要有 ${TIMEOUT_CALL}`);
    assert.ok(text.includes('set "IMT_FROM_CMD=1"'), `${f} 要在呼叫 PowerShell 前設 IMT_FROM_CMD=1`);
  }
  if (win) assert.ok(fs.existsSync(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'timeout.exe')), 'timeout.exe');
});

test('結束代碼對應（旁邊放只有 exit 的假 ps1）：-5 → 停住、原樣傳回；10（只有 .cmd 設了 IMT_FROM_CMD=1 才回）→ 停住、交出 0；11 → 停住、交出 11；0 → 不停住、交出 0', { skip: !win, timeout: 120000 }, async () => {
  const L = newLocal();
  for (const name of ['install', 'uninstall']) {
    for (const [script, want] of [
      ['exit -5', 4294967291],
      ["if ($env:IMT_FROM_CMD -eq '1') { exit 10 } else { exit 99 }", 0],
      ['exit 11', 11],
      ["if ($env:IMT_FROM_CMD -eq '1') { exit 0 } else { exit 99 }", 0],
    ]) {
      const d = fs.mkdtempSync(path.join(root, 'fake-ps1-'));
      fs.copyFileSync(path.join(IMT, `${name}.cmd`), path.join(d, `${name}.cmd`));
      fs.writeFileSync(path.join(d, `${name}.ps1`), `${script}\r\n`);
      const r = await runCmd(path.join(d, `${name}.cmd`), [], { local: L.local, cwd: d });
      const label = `${name}.cmd / ${script}：`;
      assert.equal(r.code, want, label + r.stdout + r.stderr);
      assert.doesNotMatch(r.stdout + r.stderr, BATCH_GONE, label);
      if (script.includes('exit 0')) assertAutoClose(r, label); else assertWaits(r, label);
    }
  }
});

// 最後檢查（只讀）：真的 HKCU\…\Uninstall\imt-lite（若存在）與真的開始功能表的 imt-lite 捷徑都不是指向測試的暫存資料夾
test('防呆（只讀）：真的解除安裝登記與真的開始功能表沒有被測試寫到', { skip: !win, timeout: 60000 }, async () => {
  const script = `[Console]::OutputEncoding = [Text.Encoding]::UTF8
$r = @()
$k = 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\imt-lite'
if (Test-Path -LiteralPath $k) { $r += 'reg:' + [string](Get-ItemProperty -LiteralPath $k).InstallLocation }
$pg = [Environment]::GetFolderPath('Programs')
foreach ($l in @((Join-Path $pg 'imt-lite.lnk')) + @(Get-ChildItem -LiteralPath (Join-Path $pg 'imt-lite') -Filter *.lnk -ErrorAction SilentlyContinue | ForEach-Object { $_.FullName })) {
  if (Test-Path -LiteralPath $l) { $r += 'lnk:' + (New-Object -ComObject WScript.Shell).CreateShortcut($l).Arguments }
}
ConvertTo-Json -InputObject @($r) -Compress`;
  const out = await new Promise((resolve) => execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { windowsHide: true }, (e, so) => resolve(String(so))));
  for (const e of JSON.parse(out.trim().split(/\r?\n/).pop())) assert.ok(!/imt-lite-install(-cmd)?-test-/i.test(e) && !e.includes(os.tmpdir()), `真的位置被測試寫到：${e}`);
});
