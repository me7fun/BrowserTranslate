'use strict';
// 安裝、移除腳本與固定入口（plans/imt-lite-dist-stage3.md 3b）：install.ps1、uninstall.ps1、launch.vbs。
// 一律在暫存資料夾裡做：LOCALAPPDATA 指到暫存資料夾（安裝根目錄＝%LOCALAPPDATA%\imt-lite）、捷徑放暫存資料夾（-StartMenuDir）、
// 移除時的開機啟動項讀一個不存在的登錄路徑（-RunKey）、解除安裝登記寫到 HKCU:\Software\imt-lite-test-<隨機>\…（-UninstallKey；
// 每個暫存的 LOCALAPPDATA 一個，測試結束整個刪掉）、不帶 -Autostart、一律 -NoStart；不下載任何東西
// （PATH 上有夠新的 node 就不下載；拿掉 PATH 的測試一定帶 -NodeZip 本機假檔）。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const http = require('node:http');
const net = require('node:net');
const { execFile, execFileSync, spawnSync } = require('node:child_process');

const win = process.platform === 'win32';
const IMT = path.join(__dirname, '..');
const INSTALL = path.join(IMT, 'install.ps1');
const UNINSTALL = path.join(IMT, 'uninstall.ps1');
const LAUNCH = path.join(IMT, 'launch.vbs');
const REGISTER = path.join(IMT, 'register.ps1');
const ENTRY = path.join(IMT, 'uninstall-entry.ps1');
const UNINSTALL_CMD = path.join(IMT, 'uninstall.cmd');
const ICO = path.join(IMT, 'assets', 'yakuru.ico');
const DATA_DIR_CASES = path.join(__dirname, 'fixtures', 'data-dir-cases.json');
const FAKE_RUNKEY = 'HKCU:\\Software\\imt-lite-test-does-not-exist-3b';
// 解除安裝登記的測試位置（絕不寫真的 HKCU\…\Uninstall\imt-lite）：newLocal() 給每個暫存安裝一個子機碼，test.after 整個刪掉
const KEY_ROOT_NAME = `imt-lite-test-${crypto.randomBytes(6).toString('hex')}`;
const KEY_ROOT = `HKCU:\\Software\\${KEY_ROOT_NAME}`;
const SYS = process.env.SystemRoot || 'C:\\Windows';
const MENU_REMOVE = '移除 imt-lite.lnk';

function baseEnv(extra = {}) {
  const env = { ...process.env };
  for (const k of Object.keys(env)) if (/^IMT_/i.test(k)) delete env[k];
  return { ...env, ...extra };
}

function run(file, args, opts = {}) {
  return new Promise((resolve) => {
    execFile(file, args, { env: opts.env || baseEnv(), windowsHide: true, timeout: opts.timeout || 120000, maxBuffer: 8 * 1024 * 1024 }, (err, stdout, stderr) => {
      resolve({ code: err ? (typeof err.code === 'number' ? err.code : -1) : 0, stdout: String(stdout), stderr: String(stderr) });
    });
  });
}

// 載入腳本裡的函式（點來源：腳本偵測到被點來源就只定義函式、不執行安裝）後執行 script，回標準輸出
async function lib(file, script, env) {
  const full = `$ErrorActionPreference = 'Stop'\n. '${file}'\n${script}`;
  const r = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', full], { env });
  if (r.code !== 0) throw new Error(`exit ${r.code}\n${r.stdout}\n${r.stderr}`);
  // 腳本的 Write-Host 訊息也在標準輸出：只取最後一行（測試腳本最後印的結果）
  return r.stdout.trim().split(/\r?\n/).pop();
}

let root;
test.before(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'imt-lite-install-test-')); });
test.after(() => {
  fs.rmSync(root, { recursive: true, force: true });
  try { execFileSync('reg.exe', ['delete', `HKCU\\Software\\${KEY_ROOT_NAME}`, '/f'], { stdio: 'ignore', windowsHide: true }); } catch { /* 沒有建過 */ }
});

function write(base, rel, content) {
  const p = path.join(base, ...rel.split('/'));
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, content);
}

// 假的 Release（解開 zip 後的資料夾）：真的 install.ps1／uninstall.ps1／launch.vbs＋幾個假檔＋release.json
// version＝release.json 的 version（程式版本）；scriptVersion 有給才放腳本 userscript/translate.user.js（@version＝它）並寫進 release.json 的 scriptVersion
// withIcon：放真的 assets/yakuru.ico（register.ps1 會把它放到 app\yakuru.ico）
function fakeRelease(version = '1.2.3', { omit, scriptVersion, withIcon } = {}) {
  const dir = fs.mkdtempSync(path.join(root, 'rel-'));
  fs.copyFileSync(INSTALL, path.join(dir, 'install.ps1'));
  fs.copyFileSync(UNINSTALL, path.join(dir, 'uninstall.ps1'));
  fs.copyFileSync(LAUNCH, path.join(dir, 'launch.vbs'));
  fs.copyFileSync(REGISTER, path.join(dir, 'register.ps1'));
  fs.copyFileSync(ENTRY, path.join(dir, 'uninstall-entry.ps1'));
  fs.copyFileSync(UNINSTALL_CMD, path.join(dir, 'uninstall.cmd'));
  write(dir, 'server.js', '// fake server\n');
  write(dir, 'tray/imt-tray.vbs', "' fake\n");
  write(dir, 'prompts/a-v1.md', '# a\n'.repeat(50));
  if (withIcon) write(dir, 'assets/yakuru.ico', fs.readFileSync(ICO));
  if (scriptVersion) write(dir, 'userscript/translate.user.js', `// ==UserScript==\n// @version      ${scriptVersion}\n// ==/UserScript==\nconst VERSION = '${scriptVersion}';\n`);
  const files = [];
  const walk = (d, pre) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const rel = pre ? `${pre}/${e.name}` : e.name;
      if (e.isDirectory()) walk(path.join(d, e.name), rel);
      else files.push({ path: rel, size: fs.statSync(path.join(d, e.name)).size });
    }
  };
  walk(dir, '');
  const manifest = scriptVersion ? { schema: 1, version, scriptVersion, updater: 1, files } : { schema: 1, version, updater: 1, files };
  fs.writeFileSync(path.join(dir, 'release.json'), JSON.stringify(manifest, null, 2));
  if (omit) fs.rmSync(path.join(dir, ...omit.split('/')));
  return { dir, files };
}

function newLocal() {
  const local = fs.mkdtempSync(path.join(root, 'local-'));
  const sm = fs.mkdtempSync(path.join(root, 'sm-'));
  return { local, sm, app: path.join(local, 'imt-lite', 'app'), key: `${KEY_ROOT}\\${path.basename(local)}\\imt-lite` };
}

function install(relDir, { local, sm, key }, args = [], envExtra = {}) {
  assert.ok(key && key.startsWith(KEY_ROOT + '\\'), `-UninstallKey 一定要是測試位置：${key}`);
  return run('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', path.join(relDir, 'install.ps1'),
    '-NoStart', '-StartMenuDir', sm, '-UninstallKey', key, ...args], { env: baseEnv({ LOCALAPPDATA: local, ...envExtra }) });
}

// 整棵樹的快照（路徑、大小、修改時間）：比對「沒有任何更動」
function snapshot(...dirs) {
  const out = [];
  const walk = (d) => {
    let ents = [];
    try { ents = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of ents) {
      const p = path.join(d, e.name);
      const st = fs.statSync(p);
      out.push(`${p}|${e.isDirectory() ? 'd' : st.size}|${e.isDirectory() ? '' : st.mtimeMs}`);
      if (e.isDirectory()) walk(p);
    }
  };
  for (const d of dirs) walk(d);
  return out.sort();
}

function assertInstalled(app, version, dirName, files) {
  const cur = JSON.parse(fs.readFileSync(path.join(app, 'current.json'), 'utf8'));
  assert.deepEqual(cur, { version, dir: dirName });
  for (const f of files) {
    assert.equal(fs.statSync(path.join(app, 'versions', dirName, ...f.path.split('/'))).size, f.size, f.path);
  }
  assert.ok(fs.existsSync(path.join(app, 'versions', dirName, 'release.json')));
  assert.equal(fs.readFileSync(path.join(app, 'launch.vbs'), 'utf8'), fs.readFileSync(LAUNCH, 'utf8'));
  assert.deepEqual(fs.readdirSync(path.join(app, 'versions')).filter((n) => n.startsWith('.')), [], '不留 .staging-*');
  assert.deepEqual(fs.readdirSync(app).filter((n) => n.startsWith('.')), [], '不留 .node-*');
}

// ---- 捷徑、登記的讀寫（register.ps1、uninstall.ps1、uninstall-entry.ps1 的測試用）----
async function ps(script, env) {
  const r = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `$ErrorActionPreference = 'Stop'\n[Console]::OutputEncoding = [Text.Encoding]::UTF8\n${script}`], { env });
  if (r.code !== 0) throw new Error(`exit ${r.code}\n${r.stdout}\n${r.stderr}`);
  return r.stdout.trim().split(/\r?\n/).pop();
}

// 捷徑的內容：{ target, args, workdir, style, desc, icon }；不存在回 null
async function lnkInfo(p) {
  if (!fs.existsSync(p)) return null;
  return JSON.parse(await ps(`$l = (New-Object -ComObject WScript.Shell).CreateShortcut('${p}')
[pscustomobject]@{ target = $l.TargetPath; args = $l.Arguments; workdir = $l.WorkingDirectory; style = $l.WindowStyle; desc = $l.Description; icon = $l.IconLocation } | ConvertTo-Json -Compress`));
}

async function makeLnk(p, args) {
  fs.mkdirSync(path.dirname(p), { recursive: true });
  await ps(`$l = (New-Object -ComObject WScript.Shell).CreateShortcut('${p}'); $l.TargetPath = Join-Path $env:SystemRoot 'System32\\wscript.exe'; $l.Arguments = '${args}'; $l.Save(); 'ok'`);
}

function assertTestKey(key) { assert.ok(key && key.startsWith(KEY_ROOT + '\\'), `登錄一定要是測試位置：${key}`); }

// 登記的所有值（名稱 → 值）；機碼不存在回 null
async function regGet(key) {
  assertTestKey(key);
  const out = await ps(`if (-not (Test-Path -LiteralPath '${key}')) { 'null' } else {
  $o = [ordered]@{}; $p = Get-ItemProperty -LiteralPath '${key}'
  foreach ($n in @((Get-Item -LiteralPath '${key}').Property)) { $o[$n] = $p.$n }
  [pscustomobject]$o | ConvertTo-Json -Compress }`);
  return JSON.parse(out);
}

// 建一個別人的登記（字串值）
async function regSet(key, values) {
  assertTestKey(key);
  const lines = Object.entries(values).map(([n, v]) => `New-ItemProperty -LiteralPath '${key}' -Name '${n}' -Value '${v}' -PropertyType String -Force | Out-Null`);
  await ps(`if (-not (Test-Path -LiteralPath '${key}')) { New-Item -Path '${key}' -Force | Out-Null }\n${lines.join('\n')}\n'ok'`);
}

const removeArgs = (app) => `/d /s /c ""${app}\\uninstall.cmd""`;

const WSCRIPT_ICON = `${SYS}\\System32\\wscript.exe,0`;
// 登記與捷徑都對：資料夾裡兩個捷徑（目標、引數、工作目錄、視窗、圖示）、固定移除入口兩個檔（和版本資料夾裡的一樣）、登記的每個值
// icon＝兩個捷徑的圖示與登記的 DisplayIcon（預設是版本資料夾裡沒有 assets\yakuru.ico 時退回的 wscript.exe）
async function assertRegistered(L, version, vdirName = version, icon = WSCRIPT_ICON) {
  const vdir = path.join(L.app, 'versions', vdirName);
  assert.ok(fs.readFileSync(path.join(L.app, 'uninstall.cmd')).equals(fs.readFileSync(path.join(vdir, 'uninstall.cmd'))), 'app\\uninstall.cmd＝版本資料夾的 uninstall.cmd');
  assert.ok(fs.readFileSync(path.join(L.app, 'uninstall.ps1')).equals(fs.readFileSync(path.join(vdir, 'uninstall-entry.ps1'))), 'app\\uninstall.ps1＝版本資料夾的 uninstall-entry.ps1');
  const launch = await lnkInfo(path.join(L.sm, 'imt-lite', 'imt-lite.lnk'));
  assert.ok(launch, '啟動捷徑');
  assert.match(launch.target, /\\wscript\.exe$/i);
  assert.equal(launch.args, `"${path.join(L.app, 'launch.vbs')}"`);
  assert.equal(launch.workdir, L.app);
  assert.equal(launch.icon.toLowerCase(), icon.toLowerCase(), '啟動捷徑的圖示');
  const rm = await lnkInfo(path.join(L.sm, 'imt-lite', MENU_REMOVE));
  assert.ok(rm, '移除捷徑');
  assert.equal(rm.target.toLowerCase(), path.join(SYS, 'System32', 'cmd.exe').toLowerCase());
  assert.equal(rm.args, removeArgs(L.app));
  assert.equal(rm.workdir, L.local, '工作目錄在 imt-lite 資料夾之外');
  assert.equal(rm.style, 1, '一般大小的視窗');
  assert.equal(rm.icon.toLowerCase(), icon.toLowerCase(), '移除捷徑的圖示');
  const reg = await regGet(L.key);
  assert.ok(reg, '登記');
  assert.match(String(reg.InstallDate), /^\d{8}$/);
  assert.ok(Number.isInteger(reg.EstimatedSize) && reg.EstimatedSize > 0, `EstimatedSize ${reg.EstimatedSize}`);
  const { InstallDate, EstimatedSize, ...rest } = reg;
  assert.deepEqual(rest, {
    DisplayName: 'imt-lite', DisplayVersion: version, Publisher: 'imt-lite contributors', InstallLocation: L.app,
    DisplayIcon: icon, UninstallString: `"${SYS}\\System32\\cmd.exe" ${removeArgs(L.app)}`,
    URLInfoAbout: 'https://github.com/me7fun/BrowserTranslate', NoModify: 1, NoRepair: 1,
  });
  return reg;
}

// 已經裝好的樣子（不跑 install.ps1）：versions\<dir>\ 放真的 register.ps1、uninstall-entry.ps1、uninstall.ps1、uninstall.cmd，app\ 放 launch.vbs 與 current.json
function fakeApp(L, dirName = '1.2.3', version = '1.2.3') {
  const vdir = path.join(L.app, 'versions', dirName);
  fs.mkdirSync(vdir, { recursive: true });
  for (const [src, name] of [[REGISTER, 'register.ps1'], [ENTRY, 'uninstall-entry.ps1'], [UNINSTALL, 'uninstall.ps1'], [UNINSTALL_CMD, 'uninstall.cmd'], [LAUNCH, 'launch.vbs']]) fs.copyFileSync(src, path.join(vdir, name));
  write(vdir, 'server.js', '// fake\n');
  fs.copyFileSync(LAUNCH, path.join(L.app, 'launch.vbs'));
  write(L.app, 'current.json', `{ "version": "${version}", "dir": "${dirName}" }\n`);
  return vdir;
}

function runRegister(L, { dirName = '1.2.3', version = '1.2.3', extra = [] } = {}) {
  assertTestKey(L.key);
  return run('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', path.join(L.app, 'versions', dirName, 'register.ps1'),
    '-AppDir', L.app, '-VersionDir', dirName, '-Version', version, '-StartMenuDir', L.sm, '-UninstallKey', L.key, ...extra], { env: baseEnv({ LOCALAPPDATA: L.local }) });
}

// ---------------------------------------------------------------------------
// 檔案格式
// ---------------------------------------------------------------------------

test('install.ps1、uninstall.ps1、register.ps1、uninstall-entry.ps1 是 UTF-8 BOM、LF 換行（Windows PowerShell 5.1 用系統字碼頁讀沒有 BOM 的檔）、launch.vbs 只有 ASCII', () => {
  for (const f of [INSTALL, UNINSTALL, REGISTER, ENTRY]) assert.ok(!fs.readFileSync(f).includes(0x0d), `${f} 用 LF 換行`);
  for (const f of [INSTALL, UNINSTALL, REGISTER, ENTRY]) assert.deepEqual([...fs.readFileSync(f).subarray(0, 3)], [0xef, 0xbb, 0xbf], f);
  assert.ok(fs.readFileSync(LAUNCH).every((x) => x < 0x80), 'launch.vbs 只能有 ASCII');
});

test('install.ps1、uninstall.ps1、register.ps1、uninstall-entry.ps1 能被 Windows PowerShell 解析', { skip: !win, timeout: 60000 }, async () => {
  for (const file of [INSTALL, UNINSTALL, REGISTER, ENTRY]) {
    const r = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
      `$e = $null; [void][System.Management.Automation.Language.Parser]::ParseFile('${file}', [ref]$null, [ref]$e); ($e | ForEach-Object { $_.Message }) -join '|'`]);
    assert.equal(r.stdout.trim(), '', file);
  }
});

test('install.ps1 寫死的 Node 是 v24.24.0 的 Windows x64 免安裝 zip（nodejs.org）與它的 SHA-256；主版本下限 24', () => {
  const s = fs.readFileSync(INSTALL, 'utf8');
  assert.match(s, /https:\/\/nodejs\.org\/dist\/v24\.24\.0\/node-v24\.24\.0-win-x64\.zip/);
  assert.match(s, /97cde0e6f2bfc44422cdb37ea507ca06f257b8bd70852ee532d44684e46561fc/);
  assert.match(s, /\$MinNodeMajor = 24\b/);
});

// ---------------------------------------------------------------------------
// install.ps1 的判斷函式
// ---------------------------------------------------------------------------

test('Get-NodeMajor／Select-NodePlan：PATH 上的 node 夠新就用；不夠新或沒有 → 看 app\\node；都不行才下載', { skip: !win, timeout: 60000 }, async () => {
  const out = await lib(INSTALL, `
@(
  (Get-NodeMajor 'v24.11.1'), (Get-NodeMajor 'v8.0.0'), [string]($null -eq (Get-NodeMajor 'garbage')), [string]($null -eq (Get-NodeMajor '')),
  (Select-NodePlan 'v24.11.1' '' 24), (Select-NodePlan 'v26.0.0' 'v24.24.0' 24),
  (Select-NodePlan 'v18.20.0' '' 24), (Select-NodePlan '' '' 24),
  (Select-NodePlan '' 'v24.24.0' 24), (Select-NodePlan 'v20.0.0' 'v24.24.0' 24),
  (Select-NodePlan '' 'v22.0.0' 24), (Select-NodePlan 'garbage' '' 24)
) -join ','`);
  assert.equal(out, '24,8,True,True,path,path,download,download,app,app,download,download');
});

test('Get-InstallPaths：全部在 %LOCALAPPDATA%\\imt-lite 底下（app、versions、current.json、update.lock、launch.vbs、node）', { skip: !win, timeout: 60000 }, async () => {
  const out = await lib(INSTALL, `
$p = Get-InstallPaths 'C:\\L\\imt-lite'
@($p.Root, $p.App, $p.Versions, $p.Current, $p.Lock, $p.Launch, $p.NodeDir, $p.NodeExe) -join '|'`);
  assert.equal(out, ['C:\\L\\imt-lite', 'C:\\L\\imt-lite\\app', 'C:\\L\\imt-lite\\app\\versions', 'C:\\L\\imt-lite\\app\\current.json',
    'C:\\L\\imt-lite\\app\\update.lock', 'C:\\L\\imt-lite\\app\\launch.vbs', 'C:\\L\\imt-lite\\app\\node', 'C:\\L\\imt-lite\\app\\node\\node.exe'].join('|'));
});

test('Resolve-DataDir：和 data-dir.js、ImtTray.cs 用同一張案例表，每一筆的 dir 與 source 都一樣', { skip: !win, timeout: 60000 }, async () => {
  const { cases } = JSON.parse(fs.readFileSync(DATA_DIR_CASES, 'utf8'));
  const out = await lib(INSTALL, `
$cases = (Get-Content -Raw -Encoding UTF8 '${DATA_DIR_CASES}' | ConvertFrom-Json).cases
$r = @()
foreach ($c in $cases) { $d = Resolve-DataDir $c.programDir $c.envDataDir ([bool]$c.releaseExists) $c.localAppData; $r += [pscustomobject]@{ dir = $d.dir; source = $d.source } }
ConvertTo-Json -InputObject @($r) -Compress`);
  const got = JSON.parse(out);
  cases.forEach((c, i) => assert.deepEqual(got[i], c.expect, c.name));
});

test('Select-VersionDir：資料夾不在 → 版本號；已經有了（不原地覆蓋）→ 版本號-時間戳，再撞到就加序號', { skip: !win, timeout: 60000 }, async () => {
  const v = fs.mkdtempSync(path.join(root, 'v-'));
  const out = await lib(INSTALL, `
$now = Get-Date -Year 2026 -Month 12 -Day 11 -Hour 9 -Minute 8 -Second 7
$a = Select-VersionDir '${v}' '1.2.3' $now
New-Item -ItemType Directory (Join-Path '${v}' '1.2.3') | Out-Null
$b = Select-VersionDir '${v}' '1.2.3' $now
New-Item -ItemType Directory (Join-Path '${v}' $b) | Out-Null
$c = Select-VersionDir '${v}' '1.2.3' $now
@($a, $b, $c) -join ','`);
  assert.equal(out, '1.2.3,1.2.3-20261211090807,1.2.3-20261211090807-2');
});

test('Read-ReleaseManifest／Test-ReleaseFiles：清單完整才算過；少檔、大小不符、路徑逃逸（..、絕對路徑）、版本格式不對都擋', { skip: !win, timeout: 60000 }, async () => {
  const { dir } = fakeRelease();
  const bad = (m) => { const d = fs.mkdtempSync(path.join(root, 'm-')); fs.writeFileSync(path.join(d, 'release.json'), JSON.stringify(m)); return d; };
  const esc = bad({ version: '1.2.3', files: [{ path: '../evil.js', size: 1 }] });
  const abs = bad({ version: '1.2.3', files: [{ path: 'C:/evil.js', size: 1 }] });
  const ver = bad({ version: '1.2', files: [{ path: 'a.js', size: 1 }] });
  fs.appendFileSync(path.join(dir, 'server.js'), 'x');
  const out = await lib(INSTALL, `
$ok = Read-ReleaseManifest '${dir}'
$p1 = @(Test-ReleaseFiles '${dir}' $ok)
Remove-Item -LiteralPath (Join-Path '${dir}' 'prompts\\a-v1.md')
$p2 = @(Test-ReleaseFiles '${dir}' $ok)
$e = @()
foreach ($d in @('${esc}', '${abs}', '${ver}')) { try { [void](Read-ReleaseManifest $d); $e += 'accepted' } catch { $e += 'rejected' } }
@($ok.Version, $p1.Count, ($p1 -join ';').Contains('server.js'), $p2.Count, ($p2 -join ';').Contains('a-v1.md'), ($e -join '/')) -join ','`);
  assert.equal(out, '1.2.3,1,True,2,True,rejected/rejected/rejected');
});

test('Open-UpdateLock：同一個鎖第二次拿不到；放掉之後拿得到', { skip: !win, timeout: 60000 }, async () => {
  const lock = path.join(fs.mkdtempSync(path.join(root, 'lk-')), 'update.lock');
  const out = await lib(INSTALL, `
$a = Open-UpdateLock '${lock}'
$b = Open-UpdateLock '${lock}'
$r1 = [string]($null -ne $a) + ',' + [string]($null -eq $b)
$a.Dispose()
$c = Open-UpdateLock '${lock}'
$r1 + ',' + [string]($null -ne $c)`);
  assert.equal(out, 'True,True,True');
});

// 假的 Node zip：node-v24.24.0-win-x64\node.exe（內容是假的）
function fakeNodeZip() {
  const d = fs.mkdtempSync(path.join(root, 'nz-'));
  write(d, 'src/node-v24.24.0-win-x64/node.exe', 'fake node');
  write(d, 'src/node-v24.24.0-win-x64/LICENSE', 'x');
  const zip = path.join(d, 'node.zip');
  return { d, zip, src: path.join(d, 'src') };
}

test('Install-Node：注入的下載函式拿到的檔雜湊相符 → 解到 app\\node；雜湊不符 → 停下、不留 app\\node 也不留下載檔', { skip: !win, timeout: 120000 }, async () => {
  const { zip, src } = fakeNodeZip();
  const { app } = newLocal();
  fs.mkdirSync(app, { recursive: true });
  const out = await lib(INSTALL, `
Add-Type -AssemblyName System.IO.Compression.FileSystem
[IO.Compression.ZipFile]::CreateFromDirectory('${src}', '${zip}')
$sha = (Get-FileHash -Algorithm SHA256 -LiteralPath '${zip}').Hash.ToLowerInvariant()
$p = Get-InstallPaths (Split-Path '${app}' -Parent)
$dl = { param($url, $dest) Copy-Item -LiteralPath '${zip}' -Destination $dest }
$bad = 'no'
try { Install-Node -Paths $p -Downloader $dl -Url 'https://example.invalid/node.zip' -Sha256 ('0' * 64) } catch { $bad = 'stopped' }
$afterBad = [string](Test-Path -LiteralPath $p.NodeDir) + '/' + (@(Get-ChildItem -LiteralPath $p.App -Force | Where-Object { $_.Name -like '.node-*' }).Count)
Install-Node -Paths $p -Downloader $dl -Url 'https://example.invalid/node.zip' -Sha256 $sha
$good = (Get-Content -Raw -LiteralPath $p.NodeExe)
$left = @(Get-ChildItem -LiteralPath $p.App -Force | Where-Object { $_.Name -like '.node-*' }).Count
@($bad, $afterBad, $good, $left) -join ','`);
  assert.equal(out, 'stopped,False/0,fake node,0');
});

test('Get-AutostartEntry：名稱與指令和系統匣（ImtTray.cs 的 Logic.Identity）公開版寫的一樣（兩邊開關同一個登錄值）', { skip: !win, timeout: 120000 }, async () => {
  const cs = path.join(IMT, 'tray', 'ImtTray.cs');
  const out = await lib(INSTALL, `
Add-Type -Path '${cs}' -ReferencedAssemblies 'System.Web.Extensions', 'System.IO.Compression'
$launch = 'C:\\L\\imt-lite\\app\\launch.vbs'
$e = Get-AutostartEntry $launch
$id = [ImtTray.Logic]::Identity('C:\\L\\imt-lite\\app\\versions\\1.2.3', $true, 'C:\\L\\imt-lite\\app\\versions\\1.2.3\\tray\\imt-tray.vbs', $launch)
@($e.Name, $e.Command, [string]($e.Name -eq $id.RunName -and $e.Command -eq $id.RunCommand)) -join '|'`);
  assert.equal(out, 'imt-lite-tray|wscript.exe "C:\\L\\imt-lite\\app\\launch.vbs"|True');
});

// 假的 imt-lite 伺服器（隨機埠）：/api/status 帶對 X-Token 回 200，其他一律 401（和 security.js 一樣，沒帶通行碼不放行）
function fakeStatusServer(token) {
  const hits = [];
  const srv = http.createServer((req, res) => {
    hits.push(`${req.url}|${req.headers['x-token'] || ''}`);
    const ok = req.url === '/api/status' && req.headers['x-token'] === token;
    res.writeHead(ok ? 200 : 401, { 'content-type': 'application/json' });
    res.end(ok ? '{"ok":true}' : '{"error":"UNAUTHORIZED"}');
  });
  return new Promise((resolve) => srv.listen(0, '127.0.0.1', () => resolve({ srv, port: srv.address().port, hits })));
}

// 一個現在沒人聽的埠（先聽再關）
function unusedPort() {
  return new Promise((resolve) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => resolve(p)); }); });
}

function dataDirWith(config) {
  const d = fs.mkdtempSync(path.join(root, 'data-'));
  if (config !== undefined) write(d, 'config.json', typeof config === 'string' ? config : JSON.stringify(config));
  return d;
}

test('Test-ServerUp：帶 config.json 的通行碼查 /api/status，200 才算起來；通行碼錯、config.json 不在或沒有 token、埠沒人聽都回 False 且不丟例外', { skip: !win, timeout: 60000 }, async () => {
  const token = 'tok-' + crypto.randomBytes(12).toString('hex');
  const { srv, port, hits } = await fakeStatusServer(token);
  const closed = await unusedPort();
  try {
    const good = dataDirWith({ token, port });
    const wrong = dataDirWith({ token: 'wrong-token-0123456789abcdef', port });
    const missing = dataDirWith();
    const noToken = dataDirWith({ port });
    const garbage = dataDirWith('');
    const out = await lib(INSTALL, `
@(
  (Test-ServerUp ${port} '${good}'), (Test-ServerUp ${port} '${wrong}'), (Test-ServerUp ${port} '${missing}'),
  (Test-ServerUp ${port} '${noToken}'), (Test-ServerUp ${port} '${garbage}'), (Test-ServerUp ${closed} '${good}')
) -join ','`);
    assert.equal(out, 'True,False,False,False,False,False');
    // 讀不到通行碼時根本不送請求；送出的都是 /api/status 並帶 config.json 裡的通行碼
    assert.deepEqual(hits, [`/api/status|${token}`, '/api/status|wrong-token-0123456789abcdef']);
  } finally { srv.close(); }
});

test('Start-Installed：啟動圖示後用 Test-ServerUp 等伺服器，起來就開 http://127.0.0.1:<config 的 port>/settings；等不到就印「沒有回應」、不開設定頁', { skip: !win, timeout: 60000 }, async () => {
  const token = 'tok-' + crypto.randomBytes(12).toString('hex');
  const { srv, port } = await fakeStatusServer(token);
  try {
    const good = dataDirWith({ token, port });
    const wrong = dataDirWith({ token: 'wrong-token-0123456789abcdef', port });
    const out = await lib(INSTALL, `
$global:calls = @()
$p = [pscustomobject]@{ Launch = 'C:\\L\\imt-lite\\app\\launch.vbs' }
$tray = { param($l) $global:calls += ('tray:' + $l) }
$open = { param($u) $global:calls += ('open:' + $u) }
$m1 = (Start-Installed $p '${good}' -StartTray $tray -OpenUrl $open -MaxWaitSec 5 6>&1) -join ''
$global:calls += '--'
$m2 = (Start-Installed $p '${wrong}' -StartTray $tray -OpenUrl $open -MaxWaitSec 2 6>&1) -join ''
@(($global:calls -join ';'), [string]$m1.Contains('沒有回應'), [string]$m2.Contains('60 秒內沒有回應')) -join '|'`);
    assert.equal(out, `tray:C:\\L\\imt-lite\\app\\launch.vbs;open:http://127.0.0.1:${port}/settings;--;tray:C:\\L\\imt-lite\\app\\launch.vbs|False|True`);
  } finally { srv.close(); }
});

// ---------------------------------------------------------------------------
// install.ps1 整支跑（暫存的 LOCALAPPDATA）
// ---------------------------------------------------------------------------

test('第一次安裝：版本資料夾＝版本號、檔案清單完整、寫 launch.vbs 與 current.json；開始功能表的 imt-lite 資料夾有啟動與移除兩個捷徑、固定移除入口與登記都在、沒有單一捷徑；不留暫存', { skip: !win, timeout: 180000 }, async () => {
  const { dir, files } = fakeRelease('1.2.3');
  const L = newLocal();
  const r = await install(dir, L);
  assert.equal(r.code, 0, r.stdout + r.stderr);
  assertInstalled(L.app, '1.2.3', '1.2.3', files);
  await assertRegistered(L, '1.2.3');
  assert.deepEqual(fs.readdirSync(L.sm), ['imt-lite'], '只有 imt-lite 資料夾（沒有單一捷徑 imt-lite.lnk）');
  assert.equal(fs.existsSync(path.join(L.app, 'node')), false, 'PATH 上有夠新的 node：不下載');
  assert.equal(fs.existsSync(path.join(L.local, 'imt-lite', 'data')), false, '沒帶 -ImportFrom 不建 data');
});

// plans/imt-lite-version-split.md 包 1：release.json 的 version 是程式版本，和附的腳本版本（scriptVersion、@version）不同時，安裝只看 version
test('程式版本 2.0.0、腳本 1.2.3 的 Release：第一次安裝放到 versions\\2.0.0、current.json 與 Windows 登記的 DisplayVersion 都是 2.0.0，裝好的 release.json 保留 scriptVersion', { skip: !win, timeout: 180000 }, async () => {
  const { dir, files } = fakeRelease('2.0.0', { scriptVersion: '1.2.3' });
  assert.ok(files.some((f) => f.path === 'userscript/translate.user.js'), '假 Release 帶了腳本');
  const L = newLocal();
  const r = await install(dir, L);
  assert.equal(r.code, 0, r.stdout + r.stderr);
  assertInstalled(L.app, '2.0.0', '2.0.0', files);
  assert.deepEqual(fs.readdirSync(path.join(L.app, 'versions')), ['2.0.0'], '沒有用腳本版本命名的資料夾');
  const reg = await assertRegistered(L, '2.0.0');
  assert.equal(reg.DisplayVersion, '2.0.0');
  const m = JSON.parse(fs.readFileSync(path.join(L.app, 'versions', '2.0.0', 'release.json'), 'utf8'));
  assert.equal(m.version, '2.0.0');
  assert.equal(m.scriptVersion, '1.2.3', '裝好的 release.json 保留 scriptVersion');
});

test('複製到一半中斷後重跑：殘留的 .staging-*、.node-* 清掉，裝出完整的一份', { skip: !win, timeout: 180000 }, async () => {
  const { dir, files } = fakeRelease('1.2.3');
  const L = newLocal();
  write(L.app, 'versions/.staging-abc123/server.js', '// half');
  write(L.app, 'versions/.staging-abc123/tray/imt-tray.vbs', '');
  write(L.app, '.node-download-abc123.zip', 'partial');
  write(L.app, '.node-staging-abc123/node-v24.24.0-win-x64/node.exe', 'half');
  const r = await install(dir, L);
  assert.equal(r.code, 0, r.stdout + r.stderr);
  assertInstalled(L.app, '1.2.3', '1.2.3', files);
});

test('改名成正式資料夾之後、寫 current.json 之前中斷：重跑不覆蓋那個資料夾，放到 版本號-時間戳 並指過去', { skip: !win, timeout: 180000 }, async () => {
  const { dir, files } = fakeRelease('1.2.3');
  const L = newLocal();
  write(L.app, 'versions/1.2.3/server.js', '// orphan');
  write(L.app, 'launch.vbs', "' old launch\n");
  const before = fs.statSync(path.join(L.app, 'versions', '1.2.3', 'server.js')).mtimeMs;
  const r = await install(dir, L);
  assert.equal(r.code, 0, r.stdout + r.stderr);
  const cur = JSON.parse(fs.readFileSync(path.join(L.app, 'current.json'), 'utf8'));
  assert.match(cur.dir, /^1\.2\.3-\d{14}$/);
  assertInstalled(L.app, '1.2.3', cur.dir, files);
  assert.equal(fs.readFileSync(path.join(L.app, 'versions', '1.2.3', 'server.js'), 'utf8'), '// orphan', '舊資料夾原封不動');
  assert.equal(fs.statSync(path.join(L.app, 'versions', '1.2.3', 'server.js')).mtimeMs, before);
});

// ---------------------------------------------------------------------------
// 已經安裝（有 current.json）：不自己切換，放好新版、寫 update.json（staged，來源＝安裝腳本）、放掉鎖，交給系統匣套用（3d）
// ---------------------------------------------------------------------------

// updater：目前裝著的那一版 release.json 的 updater 欄位（1＝那一版的圖示會處理 staged 交易；null＝不寫這個欄位，例如 3b 版；'none'＝連 release.json 都沒有）
function installed(L, version = '1.2.3', { updater = 1 } = {}) {
  write(L.app, 'current.json', `{"version":"${version}","dir":"${version}"}`);
  write(L.app, `versions/${version}/server.js`, '// installed');
  if (updater !== 'none') {
    const m = { schema: 1, version, files: [{ path: 'server.js', size: 13 }] };
    if (updater !== null) m.updater = updater;
    write(L.app, `versions/${version}/release.json`, JSON.stringify(m));
  }
  write(L.app, 'launch.vbs', "' installed\n");
}

test('W1：目前裝著的版本的圖示不會處理 staged 交易（release.json 沒有 updater 欄位、或讀不到）→ 不放檔、不寫交易、結束代碼 3，說明要先移除（設定與可選元件可以保留）再安裝；整棵資料夾樹前後不變', { skip: !win, timeout: 240000 }, async () => {
  const { dir } = fakeRelease('1.2.4');
  for (const updater of [null, 'none']) {
    const L = newLocal();
    installed(L, '1.2.3', { updater });
    const before = snapshot(L.local, L.sm);
    const r = await install(dir, L);
    assert.equal(r.code, 3, `${updater}: ${r.stdout}${r.stderr}`);
    assert.deepEqual(snapshot(L.local, L.sm), before, `${updater}：不動任何檔（連更新鎖都不建）`);
  }
  const msg = await lib(INSTALL, `$m = Get-InstallMessage 'NoUpdater'; [string]($m.Contains('不支援直接更新') -and $m.Contains('uninstall.ps1') -and $m.Contains('保留'))`);
  assert.equal(msg, 'True');
});

test('已經安裝、裝新版：放到 versions\\<新版>、寫 update.json（staged、來源 install、from＝目前版）；不改 current.json 與 launch.vbs、不切換；結束代碼 0、鎖已放掉', { skip: !win, timeout: 180000 }, async () => {
  const { dir, files } = fakeRelease('1.2.4');
  const L = newLocal();
  installed(L);
  const r = await install(dir, L);
  assert.equal(r.code, 0, r.stdout + r.stderr);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(L.app, 'current.json'), 'utf8')), { version: '1.2.3', dir: '1.2.3' }, '不改 current.json');
  assert.equal(fs.readFileSync(path.join(L.app, 'launch.vbs'), 'utf8'), "' installed\n");
  for (const f of files) assert.equal(fs.statSync(path.join(L.app, 'versions', '1.2.4', ...f.path.split('/'))).size, f.size, f.path);
  const t = JSON.parse(fs.readFileSync(path.join(L.app, 'update.json'), 'utf8'));
  assert.equal(t.phase, 'staged');
  assert.equal(t.source, 'install');
  assert.deepEqual(t.from, { version: '1.2.3', dir: '1.2.3' });
  assert.deepEqual(t.to, { version: '1.2.4', dir: '1.2.4' });
  assert.equal(t.handoff, null);
  assert.equal(t.rollingBack, false);
  assert.ok(fs.readFileSync(path.join(L.app, 'versions', '1.2.3', 'server.js'), 'utf8') === '// installed', '目前版原封不動');
  assert.deepEqual(fs.readdirSync(path.join(L.app, 'versions')).filter((n) => n.startsWith('.')), [], '不留 .staging-*');
  // 鎖已經放掉：馬上拿得到
  const lk = await lib(INSTALL, `$l = Open-UpdateLock '${path.join(L.app, 'update.lock')}'; [string]($null -ne $l)`);
  assert.equal(lk, 'True');
});

test('已經安裝、裝同一版（修復）：放到 <版本>-<時間戳>，不覆蓋原本的資料夾；update.json 的 to 指那個資料夾', { skip: !win, timeout: 180000 }, async () => {
  const { dir } = fakeRelease('1.2.3');
  const L = newLocal();
  installed(L, '1.2.3');
  const r = await install(dir, L);
  assert.equal(r.code, 0, r.stdout + r.stderr);
  const t = JSON.parse(fs.readFileSync(path.join(L.app, 'update.json'), 'utf8'));
  assert.match(t.to.dir, /^1\.2\.3-\d{14}$/);
  assert.equal(t.to.version, '1.2.3');
  assert.equal(fs.readFileSync(path.join(L.app, 'versions', '1.2.3', 'server.js'), 'utf8'), '// installed');
  assert.ok(fs.existsSync(path.join(L.app, 'versions', t.to.dir, 'release.json')));
});

test('已經安裝、上一次的更新還沒收尾（switching／verifying／rollback-needs-restore）：不放新版、不動任何檔、結束代碼 2 並說明；staged／committed／rolledback 的舊紀錄可以覆蓋', { skip: !win, timeout: 240000 }, async () => {
  const { dir } = fakeRelease('1.2.4');
  for (const phase of ['switching', 'verifying', 'rollback-needs-restore']) {
    const L = newLocal();
    installed(L);
    write(L.app, 'update.json', JSON.stringify({ schema: 1, phase, source: 'tray', from: { version: '1.2.3', dir: '1.2.3' }, to: { version: '1.2.9', dir: '1.2.9' } }));
    const before = snapshot(L.local, L.sm);
    const r = await install(dir, L);
    assert.equal(r.code, 2, `${phase}: ${r.stdout}${r.stderr}`);
    // 鎖檔是第一次拿鎖時建的；除此之外不動任何檔
    assert.deepEqual(snapshot(L.local, L.sm).filter((s) => !s.includes('update.lock')), before, phase);
  }
  const L = newLocal();
  installed(L);
  write(L.app, 'update.json', JSON.stringify({ schema: 1, phase: 'staged', source: 'install', from: { version: '1.2.3', dir: '1.2.3' }, to: { version: '1.2.9', dir: '1.2.9' } }));
  const r = await install(dir, L);
  assert.equal(r.code, 0, r.stdout + r.stderr);
  assert.equal(JSON.parse(fs.readFileSync(path.join(L.app, 'update.json'), 'utf8')).to.version, '1.2.4');
  const msg = await lib(INSTALL, `[string]((Get-InstallMessage 'UpdatePending').Contains('上一次的更新還沒收尾'))`);
  assert.equal(msg, 'True');
});

test('已經安裝：放好之後叫系統匣套用——沒帶 -NoStart 執行 launch.vbs -ApplyStaged（圖示沒在跑就啟動它）；帶 -NoStart 只通知已經在跑的圖示、不啟動任何東西', { skip: !win, timeout: 240000 }, async () => {
  const { dir } = fakeRelease('1.2.4');
  const run1 = async (noStart) => {
    const L = newLocal();
    installed(L);
    const out = await lib(path.join(dir, 'install.ps1'), `
$global:calls = @()
$code = Invoke-Install -SourceDir '${dir}' ${noStart ? '-NoStart' : ''} -StartMenuDir '${L.sm}' -UninstallKey '${L.key}' -StartStaged { param($launch, $noStart) $global:calls += ('start:' + $launch + ':' + $noStart) }
[string]@($code)[-1] + '|' + ($global:calls -join ';')`, baseEnv({ LOCALAPPDATA: L.local }));
    return { out, L };
  };
  const a = await run1(false);
  assert.equal(a.out, `0|start:${path.join(a.L.app, 'launch.vbs')}:False`);
  const b = await run1(true);
  assert.equal(b.out, `0|start:${path.join(b.L.app, 'launch.vbs')}:True`);
  // 預設的做法：沒帶 -NoStart → wscript launch.vbs -ApplyStaged；帶 -NoStart → 只開已存在的通知（不建立）
  const s = fs.readFileSync(INSTALL, 'utf8');
  assert.match(s, /-ApplyStaged/);
  assert.match(s, /EventWaitHandle\]::TryOpenExisting\('Local\\imt-lite-tray-release-apply'/);
  const cs = fs.readFileSync(path.join(IMT, 'tray', 'ImtTray.cs'), 'utf8');
  assert.match(cs, /ApplyEventName = "Local\\\\imt-lite-tray-release-apply"/, '和系統匣同一個通知名稱');
});

test('拿不到更新鎖（另一個安裝或更新在跑）：結束代碼 2、不動任何檔', { skip: !win, timeout: 180000 }, async () => {
  const { dir } = fakeRelease('1.2.3');
  const L = newLocal();
  write(L.app, 'versions/.staging-old/server.js', 'x');
  const lockPath = path.join(L.app, 'update.lock');
  const fd = fs.openSync(lockPath, 'w');
  try {
    const before = snapshot(L.local, L.sm);
    const r = await install(dir, L);
    assert.equal(r.code, 2, r.stdout + r.stderr);
    assert.deepEqual(snapshot(L.local, L.sm), before);
  } finally { fs.closeSync(fd); }
});

test('來源不完整（release.json 列的檔不在）：結束代碼 1、什麼都不建', { skip: !win, timeout: 180000 }, async () => {
  const { dir } = fakeRelease('1.2.3', { omit: 'prompts/a-v1.md' });
  const L = newLocal();
  const r = await install(dir, L);
  assert.equal(r.code, 1, r.stdout + r.stderr);
  assert.deepEqual(snapshot(L.local, L.sm), []);
});

test('PATH 上沒有 node、給的 Node zip 雜湊和寫死的不符：停下、不安裝（沒有版本資料夾、current.json、launch.vbs、app\\node）', { skip: !win, timeout: 180000 }, async () => {
  const { dir } = fakeRelease('1.2.3');
  const L = newLocal();
  const { zip, src } = fakeNodeZip();
  await lib(INSTALL, `Add-Type -AssemblyName System.IO.Compression.FileSystem; [IO.Compression.ZipFile]::CreateFromDirectory('${src}', '${zip}')`);
  const sys = process.env.SystemRoot || 'C:\\Windows';
  const r = await install(dir, L, ['-NodeZip', zip], { PATH: `${sys}\\System32;${sys}\\System32\\WindowsPowerShell\\v1.0` });
  assert.equal(r.code, 1, r.stdout + r.stderr);
  for (const p of ['current.json', 'launch.vbs', 'node']) assert.equal(fs.existsSync(path.join(L.app, p)), false, p);
  assert.deepEqual(fs.existsSync(path.join(L.app, 'versions')) ? fs.readdirSync(path.join(L.app, 'versions')) : [], []);
  assert.deepEqual(fs.readdirSync(L.app).filter((n) => n.startsWith('.')), []);
  assert.deepEqual(fs.readdirSync(L.sm), []);
});

test('-ImportFrom：把舊資料夾的 config.json 與 cache\\ 複製到 data\\；data\\config.json 已經有就不覆蓋', { skip: !win, timeout: 180000 }, async () => {
  const { dir } = fakeRelease('1.2.3');
  const old = fs.mkdtempSync(path.join(root, 'old-'));
  write(old, 'config.json', '{"token":"old-token-abc","port":9001}');
  write(old, 'cache/webpage/aa.json', '{"a":1}');
  const L1 = newLocal();
  const r1 = await install(dir, L1, ['-ImportFrom', old]);
  assert.equal(r1.code, 0, r1.stdout + r1.stderr);
  const data1 = path.join(L1.local, 'imt-lite', 'data');
  assert.equal(fs.readFileSync(path.join(data1, 'config.json'), 'utf8'), '{"token":"old-token-abc","port":9001}');
  assert.equal(fs.readFileSync(path.join(data1, 'cache', 'webpage', 'aa.json'), 'utf8'), '{"a":1}');

  const L2 = newLocal();
  write(path.join(L2.local, 'imt-lite', 'data'), 'config.json', '{"token":"keep-me"}');
  write(path.join(L2.local, 'imt-lite', 'data'), 'cache/webpage/aa.json', '{"mine":1}');
  const r2 = await install(dir, L2, ['-ImportFrom', old]);
  assert.equal(r2.code, 0, r2.stdout + r2.stderr);
  const data2 = path.join(L2.local, 'imt-lite', 'data');
  assert.equal(fs.readFileSync(path.join(data2, 'config.json'), 'utf8'), '{"token":"keep-me"}');
  assert.equal(fs.readFileSync(path.join(data2, 'cache', 'webpage', 'aa.json'), 'utf8'), '{"mine":1}', '快取也不覆蓋');
});

test('-ImportFrom 指到沒有 config.json 也沒有 cache 的資料夾：開始前就停下、什麼都不建', { skip: !win, timeout: 180000 }, async () => {
  const { dir } = fakeRelease('1.2.3');
  const L = newLocal();
  const empty = fs.mkdtempSync(path.join(root, 'empty-'));
  const r = await install(dir, L, ['-ImportFrom', empty]);
  assert.equal(r.code, 1, r.stdout + r.stderr);
  assert.deepEqual(snapshot(L.local, L.sm), []);
});

// ---------------------------------------------------------------------------
// launch.vbs（IMT_LAUNCH_DRYRUN=1 時只印出指令；cscript 印到標準輸出）
// ---------------------------------------------------------------------------

function appLayout({ node = false, current = '{ "version": "1.2.3", "dir": "1.2.3" }' } = {}) {
  const app = path.join(fs.mkdtempSync(path.join(root, 'la-')), 'app');
  fs.mkdirSync(app, { recursive: true });
  fs.copyFileSync(LAUNCH, path.join(app, 'launch.vbs'));
  if (current !== null) fs.writeFileSync(path.join(app, 'current.json'), current);
  write(app, 'versions/1.2.3/tray/imt-tray.vbs', "' fake\n");
  if (node) write(app, 'node/node.exe', 'fake');
  return app;
}

const launchDry = (app, args = []) => run('cscript.exe', ['//nologo', path.join(app, 'launch.vbs'), ...args], { env: baseEnv({ IMT_LAUNCH_DRYRUN: '1' }), timeout: 30000 });

test('launch.vbs：照 current.json 執行那一版的 tray\\imt-tray.vbs，帶版本資料夾與 -Launcher；有 app\\node\\node.exe 才帶 -Node；其他參數原樣往下傳', { skip: !win, timeout: 60000 }, async () => {
  const a = appLayout();
  const vdir = path.join(a, 'versions', '1.2.3');
  const r1 = await launchDry(a);
  assert.equal(r1.code, 0, r1.stdout);
  assert.equal(r1.stdout.trim(), `wscript.exe "${vdir}\\tray\\imt-tray.vbs" "${vdir}" -Launcher "${a}\\launch.vbs"`);
  const b = appLayout({ node: true });
  const bdir = path.join(b, 'versions', '1.2.3');
  const r2 = await launchDry(b, ['-ApplyStaged']);
  assert.equal(r2.stdout.trim(), `wscript.exe "${bdir}\\tray\\imt-tray.vbs" "${bdir}" -Node "${b}\\node\\node.exe" -Launcher "${b}\\launch.vbs" -ApplyStaged`);
  // 更新交接（3d）：系統匣用 launch.vbs -ResumeUpdate 啟動那一版的啟動器；真機演練時另外帶測試來源（值加引號原樣往下傳）
  const r3 = await launchDry(a, ['-ResumeUpdate', '-UpdateTest', '-UpdateTestSource', 'http://127.0.0.1:9/latest.json']);
  assert.equal(r3.stdout.trim(), `wscript.exe "${vdir}\\tray\\imt-tray.vbs" "${vdir}" -Launcher "${a}\\launch.vbs" -ResumeUpdate -UpdateTest -UpdateTestSource "http://127.0.0.1:9/latest.json"`);
});

test('launch.vbs：沒有 current.json、dir 有 .. 或斜線、那一版沒有 imt-tray.vbs → 不執行任何東西、結束代碼非 0', { skip: !win, timeout: 60000 }, async () => {
  for (const current of [null, '{ "version": "1.2.3", "dir": "..\\\\..\\\\x" }', '{ "version": "1.2.3", "dir": "a/b" }', '{ "version": "1.2.3", "dir": "9.9.9" }', 'garbage']) {
    const r = await launchDry(appLayout({ current }));
    assert.notEqual(r.code, 0, `${current} → ${r.stdout}`);
    assert.doesNotMatch(r.stdout, /wscript\.exe "/, String(current));
  }
});

// ---------------------------------------------------------------------------
// uninstall.ps1
// ---------------------------------------------------------------------------

test('Select-ImtProcesses：只挑這個安裝的系統匣（命令列在 app\\versions\\ 底下的 powershell）、它的 node 子行程與子孫、app\\node 的 node；git clone 的圖示與伺服器不碰', { skip: !win, timeout: 60000 }, async () => {
  const out = await lib(UNINSTALL, `
$app = 'C:\\L\\imt-lite\\app'
$procs = @(
  [pscustomobject]@{ ProcessId = 10; ParentProcessId = 1; Name = 'powershell.exe'; CommandLine = 'powershell.exe -File "C:\\L\\imt-lite\\app\\versions\\1.2.3\\tray\\imt-tray.ps1" -ServerDir "C:\\L\\imt-lite\\app\\versions\\1.2.3"'; ExecutablePath = 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe' },
  [pscustomobject]@{ ProcessId = 11; ParentProcessId = 10; Name = 'node.exe'; CommandLine = '"C:\\p\\node.exe" server.js'; ExecutablePath = 'C:\\p\\node.exe' },
  [pscustomobject]@{ ProcessId = 12; ParentProcessId = 11; Name = 'llama-server.exe'; CommandLine = 'llama-server'; ExecutablePath = 'C:\\L\\imt-lite\\plamo\\llama-server.exe' },
  [pscustomobject]@{ ProcessId = 13; ParentProcessId = 12; Name = 'conhost.exe'; CommandLine = ''; ExecutablePath = 'C:\\Windows\\System32\\conhost.exe' },
  [pscustomobject]@{ ProcessId = 20; ParentProcessId = 1; Name = 'powershell.exe'; CommandLine = 'powershell.exe -File "C:\\Work\\imt-lite\\tray\\imt-tray.ps1"'; ExecutablePath = 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe' },
  [pscustomobject]@{ ProcessId = 21; ParentProcessId = 20; Name = 'node.exe'; CommandLine = '"C:\\p\\node.exe" server.js'; ExecutablePath = 'C:\\p\\node.exe' },
  [pscustomobject]@{ ProcessId = 30; ParentProcessId = 1; Name = 'node.exe'; CommandLine = '"C:\\L\\imt-lite\\app\\node\\node.exe" server.js'; ExecutablePath = 'C:\\L\\IMT-LITE\\app\\node\\node.exe' },
  [pscustomobject]@{ ProcessId = 40; ParentProcessId = 1; Name = 'powershell.exe'; CommandLine = 'powershell.exe -File "C:\\L\\imt-lite\\app-other\\versions\\x\\tray\\imt-tray.ps1"'; ExecutablePath = '' }
)
$s = Select-ImtProcesses $procs $app
@((($s.Tray | Sort-Object) -join ' '), (($s.Server | Sort-Object) -join ' '), (($s.Tree | Sort-Object) -join ' ')) -join '|'`);
  assert.equal(out, '10|11 30|11 12 13 30');
});

test('Test-OwnsRunValue：只認指向這個安裝的 launch.vbs 的開機啟動項', { skip: !win, timeout: 60000 }, async () => {
  const out = await lib(UNINSTALL, `
$l = 'C:\\L\\imt-lite\\app\\launch.vbs'
@(
  (Test-OwnsRunValue 'wscript.exe "C:\\L\\imt-lite\\app\\launch.vbs"' $l),
  (Test-OwnsRunValue 'wscript.exe "c:\\l\\IMT-LITE\\app\\launch.vbs"' $l),
  (Test-OwnsRunValue 'wscript.exe "C:\\Other\\imt-lite\\app\\launch.vbs"' $l),
  (Test-OwnsRunValue 'wscript.exe "C:\\Work\\imt-lite\\tray\\imt-tray.vbs" "C:\\Work\\imt-lite"' $l),
  (Test-OwnsRunValue $null $l)
) -join ','`);
  assert.equal(out, 'True,True,False,False,False');
});

function uninstall(L, args = []) {
  assert.ok(L.key && L.key.startsWith(KEY_ROOT + '\\'), `-UninstallKey 一定要是測試位置：${L.key}`);
  return run('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', UNINSTALL,
    '-StartMenuDir', L.sm, '-RunKey', FAKE_RUNKEY, '-UninstallKey', L.key, ...args], { env: baseEnv({ LOCALAPPDATA: L.local }) });
}

function seedOptional(L) {
  const r = path.join(L.local, 'imt-lite');
  for (const d of ['python', 'whisper-venv', 'plamo', 'models', 'components', 'downloads']) write(r, `${d}/x.txt`, d);
  write(r, 'data/config.json', '{"token":"t"}');
  write(r, 'data/cache/a.json', '{}');
  write(r, 'logs/server-release.log', 'log');
  write(r, 'logs/server-0123456789ab.log', 'git clone log');
  return r;
}

test('移除：刪 app\\ 與捷徑、公開版的紀錄檔；可選元件與 data\\ 預設保留（不互動時「問」等於保留），git clone 的紀錄檔不碰', { skip: !win, timeout: 180000 }, async () => {
  const { dir } = fakeRelease('1.2.3');
  const L = newLocal();
  assert.equal((await install(dir, L)).code, 0);
  const r = seedOptional(L);
  const u = await uninstall(L);
  assert.equal(u.code, 0, u.stdout + u.stderr);
  assert.equal(fs.existsSync(path.join(r, 'app')), false, 'app 刪掉');
  assert.deepEqual(fs.readdirSync(L.sm), [], '捷徑與 imt-lite 資料夾刪掉');
  assert.equal(await regGet(L.key), null, '登記刪掉');
  for (const d of ['python', 'whisper-venv', 'plamo', 'models', 'components', 'downloads', 'data']) assert.ok(fs.existsSync(path.join(r, d)), `${d} 預設保留`);
  assert.equal(fs.existsSync(path.join(r, 'logs', 'server-release.log')), false);
  assert.ok(fs.existsSync(path.join(r, 'logs', 'server-0123456789ab.log')), 'git clone 的紀錄檔不碰');
});

test('移除：-Components remove -Data remove → 可選元件與 data\\ 也刪', { skip: !win, timeout: 180000 }, async () => {
  const { dir } = fakeRelease('1.2.3');
  const L = newLocal();
  assert.equal((await install(dir, L)).code, 0);
  const r = seedOptional(L);
  const u = await uninstall(L, ['-Components', 'remove', '-Data', 'remove']);
  assert.equal(u.code, 0, u.stdout + u.stderr);
  for (const d of ['app', 'python', 'whisper-venv', 'plamo', 'models', 'components', 'downloads', 'data']) assert.equal(fs.existsSync(path.join(r, d)), false, d);
  assert.ok(fs.existsSync(path.join(r, 'logs', 'server-0123456789ab.log')));
});

test('移除：-Components remove -Data keep → 只刪可選元件', { skip: !win, timeout: 180000 }, async () => {
  const L = newLocal();
  const r = seedOptional(L);
  const u = await uninstall(L, ['-Components', 'remove', '-Data', 'keep']);
  assert.equal(u.code, 0, u.stdout + u.stderr);
  assert.equal(fs.existsSync(path.join(r, 'python')), false);
  assert.ok(fs.existsSync(path.join(r, 'data', 'config.json')));
});

test('移除：拿不到更新鎖 → 結束代碼 2、不動任何檔', { skip: !win, timeout: 180000 }, async () => {
  const { dir } = fakeRelease('1.2.3');
  const L = newLocal();
  assert.equal((await install(dir, L)).code, 0);
  seedOptional(L);
  const fd = fs.openSync(path.join(L.app, 'update.lock'), 'r+');
  try {
    const before = snapshot(L.local, L.sm);
    const u = await uninstall(L, ['-Components', 'remove', '-Data', 'remove']);
    assert.equal(u.code, 2, u.stdout + u.stderr);
    assert.deepEqual(snapshot(L.local, L.sm), before);
  } finally { fs.closeSync(fd); }
});

test('安裝→移除→再安裝：移除後可以重新安裝（current.json 不殘留）', { skip: !win, timeout: 180000 }, async () => {
  const { dir, files } = fakeRelease('1.2.3');
  const L = newLocal();
  assert.equal((await install(dir, L)).code, 0);
  assert.equal((await uninstall(L)).code, 0);
  const r = await install(dir, L);
  assert.equal(r.code, 0, r.stdout + r.stderr);
  assertInstalled(L.app, '1.2.3', '1.2.3', files);
});

// ---------------------------------------------------------------------------
// V1：安裝與移除的破壞性動作從頭到尾都拿著更新鎖。用 -OnPhase（主流程函式的參數，不是腳本參數）停在中途，
// 這時另一個安裝／移除要拿不到鎖（結束代碼 2）或因已安裝而停下（3），而且不動任何檔
// ---------------------------------------------------------------------------

function startPaused(file, invoke, phase, env) {
  const d = fs.mkdtempSync(path.join(root, 'pause-'));
  const ready = path.join(d, 'ready');
  const go = path.join(d, 'go');
  const script = `$ErrorActionPreference = 'Stop'
. '${file}'
$pause = { param($p) if ($p -eq '${phase}') { New-Item -ItemType File -Path '${ready}' | Out-Null; while (-not (Test-Path -LiteralPath '${go}')) { Start-Sleep -Milliseconds 100 } } }
$code = ${invoke} -OnPhase $pause
exit ([int]@($code)[-1])`;
  let exited = null;
  const done = run('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script], { env, timeout: 170000 })
    .then((r) => { exited = r; return r; });
  const waitReady = async () => {
    const t0 = Date.now();
    while (Date.now() - t0 < 90000) {
      if (fs.existsSync(ready)) return;
      if (exited) throw new Error(`沒有停在 ${phase} 就結束了：exit ${exited.code}\n${exited.stdout}\n${exited.stderr}`);
      await new Promise((r) => setTimeout(r, 100));
    }
    throw new Error(`等不到 ${phase}`);
  };
  return { done, waitReady, release: () => fs.writeFileSync(go, '1') };
}

test('V1：移除進行到「app 已清、還沒處理可選元件與 data」時仍拿著鎖：另一個安裝、另一個移除都拿不到鎖（結束代碼 2）、不動任何檔；之後第一個移除做完並清掉鎖檔與空的 app', { skip: !win, timeout: 180000 }, async () => {
  const { dir } = fakeRelease('1.2.3');
  const L = newLocal();
  assert.equal((await install(dir, L)).code, 0);
  const r = seedOptional(L);
  const p = startPaused(UNINSTALL, `Invoke-Uninstall -Components remove -Data remove -StartMenuDir '${L.sm}' -RunKey '${FAKE_RUNKEY}' -UninstallKey '${L.key}'`, 'app-cleared', baseEnv({ LOCALAPPDATA: L.local }));
  try {
    await p.waitReady();
    assert.deepEqual(fs.readdirSync(L.app), ['update.lock'], 'app 裡只剩鎖檔');
    assert.ok(fs.existsSync(path.join(r, 'data', 'config.json')), '還沒處理 data');
    const before = snapshot(L.local, L.sm);
    const i2 = await install(dir, L);
    assert.equal(i2.code, 2, `另一個安裝：${i2.stdout}${i2.stderr}`);
    const u2 = await uninstall(L, ['-Components', 'remove', '-Data', 'remove']);
    assert.equal(u2.code, 2, `另一個移除：${u2.stdout}${u2.stderr}`);
    assert.deepEqual(snapshot(L.local, L.sm), before, '不動任何檔');
  } finally { p.release(); }
  const first = await p.done;
  assert.equal(first.code, 0, first.stdout + first.stderr);
  assert.equal(fs.existsSync(L.app), false, '鎖檔與空的 app 最後也清掉');
  assert.equal(fs.existsSync(path.join(r, 'data')), false);
  assert.equal(fs.existsSync(path.join(r, 'python')), false);
});

test('V1：安裝在寫好 current.json、還沒匯入資料與建捷徑時仍拿著鎖：移除拿不到鎖（2）、再安裝也拿不到鎖（2），都不動任何檔；之後匯入與捷徑在鎖內做完', { skip: !win, timeout: 180000 }, async () => {
  const { dir } = fakeRelease('1.2.3');
  const L = newLocal();
  const old = fs.mkdtempSync(path.join(root, 'old-'));
  write(old, 'config.json', '{"token":"old-token-v1"}');
  const p = startPaused(path.join(dir, 'install.ps1'), `Invoke-Install -SourceDir '${dir}' -ImportFrom '${old}' -NoStart -StartMenuDir '${L.sm}' -UninstallKey '${L.key}'`, 'installed', baseEnv({ LOCALAPPDATA: L.local }));
  try {
    await p.waitReady();
    assert.ok(fs.existsSync(path.join(L.app, 'current.json')), '已寫 current.json');
    assert.equal(fs.existsSync(path.join(L.local, 'imt-lite', 'data')), false, '還沒匯入');
    assert.deepEqual(fs.readdirSync(L.sm), [], '還沒建捷徑');
    const before = snapshot(L.local, L.sm);
    const u2 = await uninstall(L, ['-Components', 'remove', '-Data', 'remove']);
    assert.equal(u2.code, 2, `移除：${u2.stdout}${u2.stderr}`);
    const i2 = await install(dir, L);
    assert.equal(i2.code, 2, `再安裝（拿不到鎖）：${i2.stdout}${i2.stderr}`);
    assert.deepEqual(snapshot(L.local, L.sm), before, '不動任何檔');
  } finally { p.release(); }
  const first = await p.done;
  assert.equal(first.code, 0, first.stdout + first.stderr);
  assert.equal(fs.readFileSync(path.join(L.local, 'imt-lite', 'data', 'config.json'), 'utf8'), '{"token":"old-token-v1"}');
  assert.ok(fs.existsSync(path.join(L.sm, 'imt-lite', 'imt-lite.lnk')));
  assert.ok(fs.existsSync(path.join(L.sm, 'imt-lite', MENU_REMOVE)));
});

// ---------------------------------------------------------------------------
// register.ps1（plans/imt-lite-startmenu-register.md 包 1）：固定移除入口、開始功能表資料夾、解除安裝登記
// ---------------------------------------------------------------------------

// 一個已經結束的行程編號
function deadPid() { return spawnSync('cmd.exe', ['/d', '/c', 'exit'], { windowsHide: true }).pid; }

test('register.ps1：三件事都做對（兩個捷徑、固定移除入口兩個檔、登記的每個值）；再執行一次結果相同、InstallDate 保留；-ParentPid 給還在的行程照做', { skip: !win, timeout: 120000 }, async () => {
  const L = newLocal();
  fakeApp(L);
  const r1 = await runRegister(L, { extra: ['-ParentPid', String(process.pid)] });
  assert.equal(r1.code, 0, r1.stdout + r1.stderr);
  const reg1 = await assertRegistered(L, '1.2.3');
  assert.ok(reg1);
  // InstallDate 已經有值就保留：先改成一個舊日期再執行一次
  await ps(`Set-ItemProperty -LiteralPath '${L.key}' -Name InstallDate -Value '20200102'; 'ok'`);
  const r2 = await runRegister(L);
  assert.equal(r2.code, 0, r2.stdout + r2.stderr);
  const reg2 = await assertRegistered(L, '1.2.3');
  assert.equal(reg2.InstallDate, '20200102', 'InstallDate 不變');
  assert.deepEqual(fs.readdirSync(path.join(L.sm, 'imt-lite')).sort(), ['imt-lite.lnk', MENU_REMOVE].sort());
  assert.deepEqual(fs.readdirSync(L.app).filter((n) => n.includes('.tmp-')), [], '不留暫存檔');
});

test('register.ps1：舊的單一捷徑指向這個安裝 → 刪掉；指向別處 → 留著（內容不變）', { skip: !win, timeout: 120000 }, async () => {
  const L1 = newLocal();
  fakeApp(L1);
  await makeLnk(path.join(L1.sm, 'imt-lite.lnk'), `"${path.join(L1.app, 'launch.vbs')}"`);
  const r1 = await runRegister(L1);
  assert.equal(r1.code, 0, r1.stdout + r1.stderr);
  assert.equal(fs.existsSync(path.join(L1.sm, 'imt-lite.lnk')), false, '指向這個安裝的單一捷徑刪掉');
  await assertRegistered(L1, '1.2.3');

  const L2 = newLocal();
  fakeApp(L2);
  const other = path.join(L2.sm, 'imt-lite.lnk');
  await makeLnk(other, '"C:\\Other\\imt-lite\\app\\launch.vbs"');
  const before = fs.readFileSync(other);
  const r2 = await runRegister(L2);
  assert.equal(r2.code, 0, r2.stdout + r2.stderr);
  assert.ok(fs.readFileSync(other).equals(before), '指向別處的單一捷徑留著、內容不變');
  await assertRegistered(L2, '1.2.3');
});

test('register.ps1：版本資料夾裡缺 uninstall-entry.ps1 或 uninstall.cmd → 結束代碼 1、說明缺哪個；不放固定入口、不建移除捷徑、不寫登記（啟動捷徑照建）', { skip: !win, timeout: 120000 }, async () => {
  for (const missing of ['uninstall-entry.ps1', 'uninstall.cmd']) {
    const L = newLocal();
    const vdir = fakeApp(L);
    fs.rmSync(path.join(vdir, missing));
    const r = await runRegister(L);
    assert.equal(r.code, 1, r.stdout + r.stderr);
    assert.ok(r.stdout.includes(missing), `說明缺 ${missing}：${r.stdout}`);
    assert.equal(fs.existsSync(path.join(L.app, 'uninstall.cmd')), false);
    assert.equal(fs.existsSync(path.join(L.app, 'uninstall.ps1')), false);
    assert.ok(fs.existsSync(path.join(L.sm, 'imt-lite', 'imt-lite.lnk')), '啟動捷徑照建');
    assert.equal(fs.existsSync(path.join(L.sm, 'imt-lite', MENU_REMOVE)), false, '不建指向不存在的檔的移除捷徑');
    assert.equal(await regGet(L.key), null, '不寫登記');
  }
});

test('register.ps1：資料夾裡已經有指向別處的同名捷徑、或登記的 InstallLocation 是別處 → 那一項不覆寫（內容一個字都沒變）、結束代碼 1；其他項照做', { skip: !win, timeout: 120000 }, async () => {
  const L1 = newLocal();
  fakeApp(L1);
  const foreign = path.join(L1.sm, 'imt-lite', 'imt-lite.lnk');
  await makeLnk(foreign, '"C:\\Other\\imt-lite\\app\\launch.vbs"');
  const before = fs.readFileSync(foreign);
  const r1 = await runRegister(L1);
  assert.equal(r1.code, 1, r1.stdout + r1.stderr);
  assert.ok(r1.stdout.includes('已經有另一個同名的項目'), r1.stdout);
  assert.ok(fs.readFileSync(foreign).equals(before), '別人的捷徑一個位元組都沒變');
  assert.ok(fs.existsSync(path.join(L1.sm, 'imt-lite', MENU_REMOVE)), '移除捷徑照建');
  assert.equal((await regGet(L1.key)).DisplayVersion, '1.2.3', '登記照寫');
  assert.ok(fs.existsSync(path.join(L1.app, 'uninstall.cmd')), '固定入口照放');

  const L2 = newLocal();
  fakeApp(L2);
  await regSet(L2.key, { DisplayName: 'imt-lite', DisplayVersion: '9.9.9', InstallLocation: 'C:\\Other\\imt-lite\\app', UninstallString: 'other.exe' });
  const regBefore = await regGet(L2.key);
  const r2 = await runRegister(L2);
  assert.equal(r2.code, 1, r2.stdout + r2.stderr);
  assert.ok(r2.stdout.includes('已經有另一個同名的項目'), r2.stdout);
  assert.deepEqual(await regGet(L2.key), regBefore, '別人的登記一個值都沒變');
  assert.ok(fs.existsSync(path.join(L2.sm, 'imt-lite', 'imt-lite.lnk')) && fs.existsSync(path.join(L2.sm, 'imt-lite', MENU_REMOVE)), '捷徑照建');
  assert.ok(fs.existsSync(path.join(L2.app, 'uninstall.ps1')), '固定入口照放');
});

test('register.ps1：登記寫到一半中斷留下的殘留（空的機碼、只有 DisplayName=imt-lite 沒有 InstallLocation）→ 接手寫齊、結束代碼 0；DisplayName 是別的名字、沒有 InstallLocation → 不覆寫（一個值都沒變）、結束代碼 1', { skip: !win, timeout: 120000 }, async () => {
  for (const leftover of [{}, { DisplayName: 'imt-lite' }]) {
    const L = newLocal();
    fakeApp(L);
    await regSet(L.key, leftover);
    const r = await runRegister(L);
    assert.equal(r.code, 0, `${JSON.stringify(leftover)}: ${r.stdout}${r.stderr}`);
    await assertRegistered(L, '1.2.3');
  }
  const L = newLocal();
  fakeApp(L);
  await regSet(L.key, { DisplayName: 'Some Other App', DisplayVersion: '9.9.9' });
  const before = await regGet(L.key);
  const r = await runRegister(L);
  assert.equal(r.code, 1, r.stdout + r.stderr);
  assert.deepEqual(await regGet(L.key), before, '別人的登記一個值都沒變');
});

test('移除：登記的殘留（空的機碼、只有 DisplayName=imt-lite 沒有 InstallLocation）→ 刪掉；InstallLocation 是別處、或 DisplayName 是別的名字而沒有 InstallLocation → 不刪', { skip: !win, timeout: 180000 }, async () => {
  const cases = [
    [{}, true], [{ DisplayName: 'imt-lite' }, true],
    [{ DisplayName: 'imt-lite', InstallLocation: 'C:\\Other\\imt-lite\\app' }, false], [{ DisplayName: 'Some Other App' }, false],
  ];
  for (const [values, removed] of cases) {
    const L = newLocal();
    await regSet(L.key, values);
    const before = await regGet(L.key);
    const u = await uninstall(L, ['-Components', 'keep', '-Data', 'keep']);
    assert.equal(u.code, 0, `${JSON.stringify(values)}: ${u.stdout}${u.stderr}`);
    if (removed) assert.equal(await regGet(L.key), null, `${JSON.stringify(values)}：刪掉`);
    else assert.deepEqual(await regGet(L.key), before, `${JSON.stringify(values)}：不刪`);
  }
});

test('register.ps1：-ParentPid 給一個不存在的行程 → 什麼都不做（沒有固定入口、捷徑、登記）、結束代碼 1', { skip: !win, timeout: 120000 }, async () => {
  const L = newLocal();
  fakeApp(L);
  const before = snapshot(L.local, L.sm);
  const r = await runRegister(L, { extra: ['-ParentPid', String(deadPid())] });
  assert.equal(r.code, 1, r.stdout + r.stderr);
  assert.deepEqual(snapshot(L.local, L.sm), before, '不動任何檔');
  assert.equal(await regGet(L.key), null);
});

// 圖示（plans/yakuru-rename.md 包 1）：版本資料夾的 assets\yakuru.ico 放到 app\yakuru.ico，兩個捷徑與 DisplayIcon 指它；沒有就退回 wscript.exe
test('register.ps1：版本資料夾有 assets\\yakuru.ico → 複製成 app\\yakuru.ico（同一份、不留暫存檔），兩個捷徑的圖示與登記的 DisplayIcon 都指它；再執行一次結果相同', { skip: !win, timeout: 120000 }, async () => {
  const L = newLocal();
  const vdir = fakeApp(L);
  write(vdir, 'assets/yakuru.ico', fs.readFileSync(ICO));
  const want = `${path.join(L.app, 'yakuru.ico')},0`;
  for (let i = 0; i < 2; i++) {
    const r = await runRegister(L);
    assert.equal(r.code, 0, r.stdout + r.stderr);
    assert.ok(fs.readFileSync(path.join(L.app, 'yakuru.ico')).equals(fs.readFileSync(ICO)), 'app\\yakuru.ico＝版本資料夾的那份');
    await assertRegistered(L, '1.2.3', '1.2.3', want);
    assert.deepEqual(fs.readdirSync(L.app).filter((n) => n.includes('.tmp-')), [], '不留暫存檔');
  }
});

test('register.ps1：版本資料夾沒有圖示檔 → 結束代碼仍是 0、捷徑與 DisplayIcon 退回 wscript.exe；app\\ 裡上一版留下的 yakuru.ico 也不用', { skip: !win, timeout: 120000 }, async () => {
  const L = newLocal();
  fakeApp(L);
  const r1 = await runRegister(L);
  assert.equal(r1.code, 0, r1.stdout + r1.stderr);
  assert.equal(fs.existsSync(path.join(L.app, 'yakuru.ico')), false);
  await assertRegistered(L, '1.2.3', '1.2.3', WSCRIPT_ICON);
  // 先用有圖示的版本登記過（捷徑與登記指向 app\yakuru.ico），換成沒有圖示的版本 → 改回 wscript.exe
  const L2 = newLocal();
  const v1 = fakeApp(L2, '1.0.0', '1.0.0');
  write(v1, 'assets/yakuru.ico', fs.readFileSync(ICO));
  assert.equal((await runRegister(L2, { dirName: '1.0.0', version: '1.0.0' })).code, 0);
  await assertRegistered(L2, '1.0.0', '1.0.0', `${path.join(L2.app, 'yakuru.ico')},0`);
  fakeApp(L2, '1.1.0', '1.1.0');
  const r2 = await runRegister(L2, { dirName: '1.1.0', version: '1.1.0' });
  assert.equal(r2.code, 0, r2.stdout + r2.stderr);
  assert.ok(r2.stdout.includes('yakuru.ico'), `說明這一版沒有圖示檔：${r2.stdout}`);
  await assertRegistered(L2, '1.1.0', '1.1.0', WSCRIPT_ICON);
});

test('安裝帶圖示的版本 → 捷徑與 DisplayIcon 指向 app\\yakuru.ico；移除後 app\\yakuru.ico、捷徑、登記、imt-lite 資料夾都不留', { skip: !win, timeout: 240000 }, async () => {
  const { dir } = fakeRelease('1.2.3', { withIcon: true });
  const L = newLocal();
  const r = await install(dir, L);
  assert.equal(r.code, 0, r.stdout + r.stderr);
  assert.ok(fs.readFileSync(path.join(L.app, 'yakuru.ico')).equals(fs.readFileSync(ICO)));
  await assertRegistered(L, '1.2.3', '1.2.3', `${path.join(L.app, 'yakuru.ico')},0`);
  const u = await uninstall(L, ['-Components', 'keep', '-Data', 'keep']);
  assert.equal(u.code, 0, u.stdout + u.stderr);
  assert.equal(fs.existsSync(path.join(L.app, 'yakuru.ico')), false, 'app\\yakuru.ico 刪掉');
  assert.deepEqual(fs.readdirSync(L.sm), [], '捷徑與 imt-lite 資料夾都刪掉');
  assert.equal(await regGet(L.key), null, '登記刪掉');
  assert.equal(fs.existsSync(path.join(L.local, 'imt-lite')), false, 'imt-lite 資料夾不留');
});

test('第一次安裝時 register.ps1 失敗（這一版沒有 register.ps1）：只提示、安裝照樣成功（結束代碼 0、current.json 寫好）', { skip: !win, timeout: 180000 }, async () => {
  const { dir, files } = fakeRelease('1.2.3', { omit: 'register.ps1' });
  // omit 會讓清單核對失敗：重寫一份不含 register.ps1 的清單
  const m = JSON.parse(fs.readFileSync(path.join(dir, 'release.json'), 'utf8'));
  m.files = m.files.filter((f) => f.path !== 'register.ps1');
  fs.writeFileSync(path.join(dir, 'release.json'), JSON.stringify(m));
  const L = newLocal();
  const r = await install(dir, L);
  assert.equal(r.code, 0, r.stdout + r.stderr);
  assertInstalled(L.app, '1.2.3', '1.2.3', files.filter((f) => f.path !== 'register.ps1'));
  assert.ok(r.stdout.includes('register.ps1'), r.stdout);
  assert.equal(await regGet(L.key), null);
});

test('已經安裝、再執行新版的 install.ps1（staged）：不執行 register.ps1——捷徑、固定移除入口、登記（含 DisplayVersion）都沒有被動到', { skip: !win, timeout: 240000 }, async () => {
  const L = newLocal();
  const a = fakeRelease('1.2.3');
  assert.equal((await install(a.dir, L)).code, 0);
  const regBefore = await regGet(L.key);
  assert.equal(regBefore.DisplayVersion, '1.2.3');
  const smBefore = snapshot(L.sm);
  const entryBefore = ['uninstall.cmd', 'uninstall.ps1'].map((n) => `${n}|${fs.statSync(path.join(L.app, n)).mtimeMs}|${fs.readFileSync(path.join(L.app, n)).toString('base64')}`);
  const b = fakeRelease('1.2.4');
  const r = await install(b.dir, L);
  assert.equal(r.code, 0, r.stdout + r.stderr);
  assert.equal(JSON.parse(fs.readFileSync(path.join(L.app, 'update.json'), 'utf8')).phase, 'staged');
  assert.deepEqual(await regGet(L.key), regBefore, '登記沒動（DisplayVersion 還是 1.2.3）');
  assert.deepEqual(snapshot(L.sm), smBefore, '捷徑沒動');
  assert.deepEqual(['uninstall.cmd', 'uninstall.ps1'].map((n) => `${n}|${fs.statSync(path.join(L.app, n)).mtimeMs}|${fs.readFileSync(path.join(L.app, n)).toString('base64')}`), entryBefore, '固定入口沒動');
});

// ---------------------------------------------------------------------------
// 移除：新舊三個捷徑與登記
// ---------------------------------------------------------------------------

test('移除：新舊三個捷徑（舊的單一捷徑、資料夾裡的啟動與移除）與登記都清掉、空的資料夾刪掉', { skip: !win, timeout: 180000 }, async () => {
  const { dir } = fakeRelease('1.2.3');
  const L = newLocal();
  assert.equal((await install(dir, L)).code, 0);
  await makeLnk(path.join(L.sm, 'imt-lite.lnk'), `"${path.join(L.app, 'launch.vbs')}"`);   // 舊版留下的單一捷徑
  assert.ok(await regGet(L.key));
  const u = await uninstall(L, ['-Components', 'keep', '-Data', 'keep']);
  assert.equal(u.code, 0, u.stdout + u.stderr);
  assert.deepEqual(fs.readdirSync(L.sm), [], '三個捷徑與 imt-lite 資料夾都刪掉');
  assert.equal(await regGet(L.key), null, '登記刪掉');
  assert.equal(fs.existsSync(path.join(L.local, 'imt-lite')), false);
});

test('移除：指向別處的同名捷徑、InstallLocation 是別處的登記 → 不刪（資料夾裡還有別人的捷徑就留著資料夾）', { skip: !win, timeout: 180000 }, async () => {
  const { dir } = fakeRelease('1.2.3');
  const L = newLocal();
  assert.equal((await install(dir, L)).code, 0);
  const otherOld = path.join(L.sm, 'imt-lite.lnk');
  const otherNew = path.join(L.sm, 'imt-lite', 'imt-lite.lnk');
  fs.rmSync(otherNew);
  await makeLnk(otherOld, '"C:\\Other\\imt-lite\\app\\launch.vbs"');
  await makeLnk(otherNew, '"C:\\Other\\imt-lite\\app\\launch.vbs"');
  await ps(`Set-ItemProperty -LiteralPath '${L.key}' -Name InstallLocation -Value 'C:\\Other\\imt-lite\\app'; 'ok'`);
  const regBefore = await regGet(L.key);
  const u = await uninstall(L, ['-Components', 'keep', '-Data', 'keep']);
  assert.equal(u.code, 0, u.stdout + u.stderr);
  assert.ok(fs.existsSync(otherOld), '別人的單一捷徑留著');
  assert.ok(fs.existsSync(otherNew), '別人的同名捷徑留著');
  assert.equal(fs.existsSync(path.join(L.sm, 'imt-lite', MENU_REMOVE)), false, '這個安裝的移除捷徑刪掉');
  assert.deepEqual(await regGet(L.key), regBefore, '別人的登記不刪');
  assert.equal(fs.existsSync(L.app), false, '程式照樣刪掉');
});

test('移除：app\\ 已經被手動刪掉 → 仍清掉屬於這個安裝的捷徑與登記', { skip: !win, timeout: 180000 }, async () => {
  const { dir } = fakeRelease('1.2.3');
  const L = newLocal();
  assert.equal((await install(dir, L)).code, 0);
  fs.rmSync(L.app, { recursive: true, force: true });
  const u = await uninstall(L, ['-Components', 'keep', '-Data', 'keep']);
  assert.equal(u.code, 0, u.stdout + u.stderr);
  assert.deepEqual(fs.readdirSync(L.sm), [], '捷徑與資料夾刪掉');
  assert.equal(await regGet(L.key), null, '登記刪掉');
});

// ---------------------------------------------------------------------------
// uninstall-entry.ps1（固定移除入口，安裝後叫 app\uninstall.ps1）
// ---------------------------------------------------------------------------

// 假的目標 uninstall.ps1：記下收到的參數（具名、沒給的用它自己的預設值）、結束代碼 5
const FAKE_TARGET = `param([string]$Components = 'ask', [string]$Data = 'ask', [string]$StartMenuDir = 'def', [string]$RunKey = 'def', [string]$UninstallKey = 'def')
"Components=$Components;Data=$Data;StartMenuDir=$StartMenuDir;RunKey=$RunKey;UninstallKey=$UninstallKey" | Set-Content -Encoding UTF8 -LiteralPath (Join-Path $PSScriptRoot 'called.txt')
exit 5
`;

function entryApp(current, dirs = ['1.2.3']) {
  const L = newLocal();
  fs.mkdirSync(L.app, { recursive: true });
  fs.copyFileSync(ENTRY, path.join(L.app, 'uninstall.ps1'));
  if (current !== null) fs.writeFileSync(path.join(L.app, 'current.json'), current);
  for (const d of dirs) write(L.app, `versions/${d}/uninstall.ps1`, FAKE_TARGET);
  return L;
}

const runEntry = (L, args) => run('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', path.join(L.app, 'uninstall.ps1'), ...args], { env: baseEnv({ LOCALAPPDATA: L.local }) });

test('uninstall-entry.ps1：照 current.json 找到目前版本的 uninstall.ps1（一般版本與同一版修復 <版本>-<時間戳> 都找得到）、參數用具名轉交（-Yes 不轉、沒給的不轉）、結束代碼原樣傳回', { skip: !win, timeout: 120000 }, async () => {
  for (const d of ['1.2.3', '1.2.3-20261211090807']) {
    const L = entryApp(`{ "version": "1.2.3", "dir": "${d}" }`, ['1.2.3', '1.2.3-20261211090807']);
    const r = await runEntry(L, ['-Yes', '-Components', 'keep', '-RunKey', 'HKCU:\\Software\\x y']);
    assert.equal(r.code, 5, `${d}: ${r.stdout}${r.stderr}`);
    const called = fs.readFileSync(path.join(L.app, 'versions', d, 'called.txt'), 'utf8').replace(/^\uFEFF/, '').trim();
    assert.equal(called, 'Components=keep;Data=ask;StartMenuDir=def;RunKey=HKCU:\\Software\\x y;UninstallKey=def');
    const otherDir = d === '1.2.3' ? '1.2.3-20261211090807' : '1.2.3';
    assert.equal(fs.existsSync(path.join(L.app, 'versions', otherDir, 'called.txt')), false, '只執行 current.json 指的那一版');
  }
});

test('uninstall-entry.ps1：current.json 不存在、內容壞掉、dir 帶 .. 或斜線、目標檔不存在 → 結束代碼 1、說明改用 zip 裡的 uninstall.cmd（帶 -Yes 也一樣）', { skip: !win, timeout: 120000 }, async () => {
  for (const current of [null, 'garbage', '{ "version": "1.2.3", "dir": "..\\\\..\\\\x" }', '{ "version": "1.2.3", "dir": "a/b" }', '{ "version": "1.2.3", "dir": "9.9.9" }']) {
    const L = entryApp(current);
    const r = await runEntry(L, ['-Yes']);
    assert.equal(r.code, 1, `${current}: ${r.stdout}${r.stderr}`);
    assert.ok(r.stdout.includes('uninstall.cmd') && r.stdout.includes('zip'), r.stdout);
    assert.equal(fs.existsSync(path.join(L.app, 'versions', '1.2.3', 'called.txt')), false, String(current));
  }
});

test('uninstall-entry.ps1：沒帶 -Yes 而輸入被導向（不能互動）→ 不移除、結束代碼 0、app\\ 還在', { skip: !win, timeout: 120000 }, async () => {
  const L = entryApp('{ "version": "1.2.3", "dir": "1.2.3" }');
  const r = await runEntry(L, ['-Components', 'keep']);
  assert.equal(r.code, 0, r.stdout + r.stderr);
  assert.ok(r.stdout.includes('沒有移除'), r.stdout);
  assert.equal(fs.existsSync(path.join(L.app, 'versions', '1.2.3', 'called.txt')), false, '沒有執行移除');
  assert.ok(fs.existsSync(path.join(L.app, 'current.json')));
});

test('uninstall-entry.ps1：回答 y 之後重新照 current.json 找目標——回答的當下 current.json 改指另一個版本資料夾、原本的被刪 → 執行新指到的那一份；目標被刪而 current.json 不變 → 結束代碼 1 與說明', { skip: !win, timeout: 120000 }, async () => {
  const L1 = entryApp('{ "version": "1.2.3", "dir": "1.2.3" }', ['1.2.3', '1.2.4']);
  const cur = path.join(L1.app, 'current.json');
  const out1 = await lib(path.join(L1.app, 'uninstall.ps1'), `$c = Invoke-UninstallEntry -AppDir '${L1.app}' -Forward @{ Components = 'keep' } -CanAsk { $true } -Ask {
  Set-Content -LiteralPath '${cur}' -Value '{ "version": "1.2.4", "dir": "1.2.4" }'
  Remove-Item -LiteralPath '${path.join(L1.app, 'versions', '1.2.3')}' -Recurse -Force
  'y' }
[string]$c`, baseEnv({ LOCALAPPDATA: L1.local }));
  assert.equal(out1, '5', '執行了新指到的那一份（假的 uninstall.ps1 回 5）');
  assert.ok(fs.existsSync(path.join(L1.app, 'versions', '1.2.4', 'called.txt')), '1.2.4 的 uninstall.ps1 被執行');

  const L2 = entryApp('{ "version": "1.2.3", "dir": "1.2.3" }');
  const r2 = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `$ErrorActionPreference = 'Stop'
. '${path.join(L2.app, 'uninstall.ps1')}'
$c = Invoke-UninstallEntry -AppDir '${L2.app}' -CanAsk { $true } -Ask { Remove-Item -LiteralPath '${path.join(L2.app, 'versions', '1.2.3', 'uninstall.ps1')}' -Force; 'y' }
exit ([int]@($c)[-1])`], { env: baseEnv({ LOCALAPPDATA: L2.local }) });
  assert.equal(r2.code, 1, r2.stdout + r2.stderr);
  assert.ok(r2.stdout.includes('uninstall.cmd') && r2.stdout.includes('zip'), r2.stdout);
});

test('uninstall-entry.ps1：問「確定要移除 imt-lite 嗎？」——直接按 Enter、輸入 n → 不移除（0）；輸入 y → 真的移除（app\\、捷徑、登記都不見）', { skip: !win, timeout: 180000 }, async () => {
  const { dir } = fakeRelease('1.2.3');
  const L = newLocal();
  assert.equal((await install(dir, L)).code, 0);
  const entry = path.join(L.app, 'uninstall.ps1');
  const fwd = `@{ Components = 'keep'; Data = 'keep'; StartMenuDir = '${L.sm}'; RunKey = '${FAKE_RUNKEY}'; UninstallKey = '${L.key}' }`;
  const env = baseEnv({ LOCALAPPDATA: L.local });
  for (const ans of ['', 'n']) {
    const out = await lib(entry, `[Console]::OutputEncoding = [Text.Encoding]::UTF8; $global:q = ''; $c = Invoke-UninstallEntry -AppDir '${L.app}' -Forward ${fwd} -CanAsk { $true } -Ask { param($q) $global:q = $q; '${ans}' }; [string]$c + '|' + $global:q`, env);
    assert.equal(out, '0|確定要移除 imt-lite 嗎？（y＝移除，直接按 Enter＝不移除）', `回答「${ans}」`);
    assert.ok(fs.existsSync(path.join(L.app, 'current.json')), `回答「${ans}」：app\\ 還在`);
  }
  const out = await lib(entry, `$c = Invoke-UninstallEntry -AppDir '${L.app}' -Forward ${fwd} -CanAsk { $true } -Ask { 'y' }; [string]$c`, env);
  assert.equal(out, '0');
  assert.equal(fs.existsSync(path.join(L.local, 'imt-lite')), false, 'app\\ 整個不見');
  assert.deepEqual(fs.readdirSync(L.sm), []);
  assert.equal(await regGet(L.key), null);
});

// 整支 sha 計算的健全性（避免測試自己算錯而誤判）
test('測試輔助：Get-FileHash 與 Node 的 sha256 一致', { skip: !win, timeout: 60000 }, async () => {
  const f = path.join(root, 'h.bin');
  fs.writeFileSync(f, 'abc');
  const out = await lib(INSTALL, `[string](Test-FileSha256 '${f}' '${crypto.createHash('sha256').update('abc').digest('hex')}') + ',' + [string](Test-FileSha256 '${f}' ('0' * 64))`);
  assert.equal(out, 'True,False');
});

// 最後檢查（只讀）：這次測試沒有寫到真的位置——真的 HKCU\…\Uninstall\imt-lite（若存在）與真的開始功能表的 imt-lite 捷徑都不是指向測試的暫存資料夾
test('防呆（只讀）：真的解除安裝登記與真的開始功能表沒有被測試寫到', { skip: !win, timeout: 60000 }, async () => {
  const out = await ps(`$r = @()
$k = 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\imt-lite'
if (Test-Path -LiteralPath $k) { $r += 'reg:' + [string](Get-ItemProperty -LiteralPath $k).InstallLocation }
$pg = [Environment]::GetFolderPath('Programs')
foreach ($l in @((Join-Path $pg 'imt-lite.lnk')) + @(Get-ChildItem -LiteralPath (Join-Path $pg 'imt-lite') -Filter *.lnk -ErrorAction SilentlyContinue | ForEach-Object { $_.FullName })) {
  if (Test-Path -LiteralPath $l) { $r += 'lnk:' + (New-Object -ComObject WScript.Shell).CreateShortcut($l).Arguments }
}
ConvertTo-Json -InputObject @($r) -Compress`);
  for (const e of JSON.parse(out)) assert.ok(!/imt-lite-install(-cmd)?-test-/i.test(e) && !e.includes(os.tmpdir()), `真的位置被測試寫到：${e}`);
});
