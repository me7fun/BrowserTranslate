'use strict';
// 系統匣的檢查更新與更新交易（plans/imt-lite-dist-stage3.md 3d；tray/ImtTray.cs 的 UpdateLogic、Stager、Updater、UpdateController…）。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const crypto = require('node:crypto');
const { execFile } = require('node:child_process');

const IMT = path.join(__dirname, '..');
const CS = path.join(IMT, 'tray', 'ImtTray.cs');
const INSTALL = path.join(IMT, 'install.ps1');
const win = process.platform === 'win32';

function psEnv(extra = {}) {
  const env = { ...process.env };
  for (const k of Object.keys(env)) if (/^IMT_/i.test(k)) delete env[k];
  return { ...env, ...extra };
}

function ps(script, { timeoutMs = 150000, env } = {}) {
  return new Promise((resolve, reject) => {
    const full = `$ErrorActionPreference = 'Stop'\nAdd-Type -Path '${CS}' -ReferencedAssemblies 'System.Web.Extensions', 'System.IO.Compression'\n${script}`;
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', full], { env: env || psEnv(), windowsHide: true, timeout: timeoutMs, maxBuffer: 8 * 1024 * 1024 },
      (err, stdout, stderr) => {
        if (err) { reject(new Error(`${err.message}\n${stdout}\n${stderr}`)); return; }
        resolve(String(stdout).trim());
      });
  });
}

let root;
test.before(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'yakuru-tray-update-')); });
test.after(() => { fs.rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); });

function write(base, rel, content) {
  const p = path.join(base, ...rel.split('/'));
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, content);
}

function releaseFiles(version) {
  return { 'server.js': `// fake server ${version}\n`, 'tray/imt-tray.vbs': "' fake\n", 'prompts/a-v1.md': `# ${version}\n`.repeat(20) };
}
function writeRelease(dir, version, { files = releaseFiles(version), manifestVersion = version, tamper, extra = {} } = {}) {
  const list = [];
  for (const [rel, content] of Object.entries(files)) {
    write(dir, rel, content);
    list.push({ path: rel, size: Buffer.byteLength(content) });
  }
  if (tamper) tamper(list);
  fs.writeFileSync(path.join(dir, 'release.json'), JSON.stringify({ schema: 1, version: manifestVersion, ...extra, updater: 1, files: list }, null, 2));
}

const REAL_SCRIPT = fs.readFileSync(path.join(__dirname, '..', 'userscript', 'translate.user.js'), 'utf8');
const userscriptText = (v) => `// ==UserScript==\n// @name         Yakuru\n// @version      ${v}\n// ==/UserScript==\nconst VERSION = '${v}';\n`;
// 附腳本的版本內容（plans/imt-lite-version-split.md 包 4）：userscript＝zip 裡 userscript/translate.user.js 的 @version（沒給＝沒有這個檔）；
function scriptReleaseOpts(version, { userscript, scriptVersion } = {}) {
  const files = { ...releaseFiles(version) };
  if (userscript) files['userscript/translate.user.js'] = userscriptText(userscript);
  return { files, extra: scriptVersion ? { scriptVersion } : {} };
}
function scriptRelease(L, dir, opts) {
  writeRelease(path.join(L.app, 'versions', dir), dir.replace(/-.*/, ''), scriptReleaseOpts(dir.replace(/-.*/, ''), opts));
}

function layout({ current = '1.0.0', versions = ['1.0.0'], prefix = 'L-' } = {}) {
  const base = fs.mkdtempSync(path.join(root, prefix));
  const app = path.join(base, 'app');
  const data = path.join(base, 'data');
  for (const v of versions) writeRelease(path.join(app, 'versions', v), v.replace(/-.*/, ''));
  fs.writeFileSync(path.join(app, 'current.json'), JSON.stringify({ version: current.replace(/-.*/, ''), dir: current }));
  fs.writeFileSync(path.join(app, 'launch.vbs'), "' launch\n");
  write(data, 'config.json', JSON.stringify({ port: 8790, token: 'SECRET-TOKEN-should-not-leak-123' }));
  return { base, app, data };
}

const readJson = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
const exists = (p) => fs.existsSync(p);
const listDir = (p) => (exists(p) ? fs.readdirSync(p).sort() : []);

function stagedTxn(L, { from = '1.0.0', to = '1.1.0', toDir = to, source = 'install' } = {}) {
  fs.writeFileSync(path.join(L.app, 'update.json'), JSON.stringify({
    schema: 1, id: 'test', source, phase: 'staged',
    from: { version: from.replace(/-.*/, ''), dir: from }, to: { version: to, dir: toDir },
    backup: null, rollingBack: false, handoff: null, failReason: null, recoverError: null,
  }));
}

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------
const SIM = (L) => `
$paths = [ImtTray.UpdatePaths]::For('${L.app}', '${L.data}')
$global:S = @{ mutex = $null; running = $null; stopFails = @{}; unhealthy = @{}; cfgBad = @{}; crash = @{}; noLaunch = $false; sync = $null; open = $null
  log = New-Object System.Collections.ArrayList; results = New-Object System.Collections.ArrayList; msgs = New-Object System.Collections.ArrayList
  opens = New-Object System.Collections.ArrayList }
function New-Host([string]$dir, [int]$procId) {
  $h = New-Object ImtTray.UpdateHost
  $h.Pid = $procId; $h.HandoffTimeoutMs = 700; $h.LockWaitMs = 700; $h.PollMs = 20
  $st = $global:S; $d = $dir; $me = "L$procId"
  # msgs＝Updater 的紀錄；sync＝committed 收尾時的同步登記（包 2；沒設＝不同步）
  $h.Log = [Action[string]]{ param($m) [void]$st.msgs.Add($m) }.GetNewClosure()
  if ($st.sync) { $h.SyncRegistration = $st.sync }
  # open＝更新後開設定頁（版本脫鉤包 4；沒設＝不開，和改之前一樣）；伺服器有沒有回應＝這一版的伺服器在跑而且健康
  if ($st.open) { $h.OpenSettings = $st.open }
  $h.ServerHealthy = [Func[bool]]{ [void]$st.log.Add("health:$d"); return ($st.running -eq $d) -and -not $st.unhealthy[$d] }.GetNewClosure()
  $h.StopServer = [Func[bool]]{ [void]$st.log.Add("stop:$d"); if ($st.stopFails[$d]) { return $false }; $st.running = $null; return $true }.GetNewClosure()
  $h.StartAndWaitHealthy = [Func[bool]]{ [void]$st.log.Add("start:$d"); $st.running = $d; return -not $st.unhealthy[$d] }.GetNewClosure()
  $h.CheckConfig = [Func[string,int]]{ param($full) $leaf = Split-Path $full -Leaf; [void]$st.log.Add("check:$leaf"); if ($st.cfgBad[$leaf]) { return 1 }; return 0 }.GetNewClosure()
  $h.AcquireInstance = [Func[int,bool]]{ param($ms) if ($null -eq $st.mutex -or $st.mutex -eq $me) { $st.mutex = $me; return $true }; return $false }.GetNewClosure()
  $h.ReleaseInstance = [Action]{ if ($st.mutex -eq $me) { $st.mutex = $null } }.GetNewClosure()
  $h.LaunchResume = [Action]{
    [void]$st.log.Add("launch-resume")
    if ($st.noLaunch) { return }
    try { [void](Start-Launcher -Resume) } catch { [void]$st.log.Add('crashed'); $st.mutex = $null; $st.running = $null }
  }.GetNewClosure()
  $h.Step = [Func[string,bool]]{ param($n) if ($st.crash[$n]) { $st.crash.Remove($n); [void]$st.log.Add("crash-at:$n"); return $true }; return $false }.GetNewClosure()
  return $h
}
$global:nextPid = 100
function Start-Launcher([switch]$Resume, [switch]$ApplyStaged) {
  $cur = Get-Content -Raw -LiteralPath (Join-Path $paths.App 'current.json') | ConvertFrom-Json
  $global:nextPid++; $procId = $global:nextPid
  $h = New-Host $cur.dir $procId
  if (-not $h.AcquireInstance.Invoke(0)) { [void]$global:S.log.Add("exit-dup:L$procId"); return $null }
  $u = New-Object ImtTray.Updater($paths, $cur.dir, $h)
  $r = $u.Resume([bool]$Resume, [bool]$ApplyStaged)
  [void]$global:S.results.Add("L$procId(" + $cur.dir + "):" + [string]$r.Outcome)
  if ($r.StartServer) { $global:S.running = $cur.dir; [void]$global:S.log.Add("start:" + $cur.dir) }
  if ($r.Exit) { $h.ReleaseInstance.Invoke() }
  return $r
}
# 「舊啟動器」A：拿著單一實例、伺服器在跑
function New-Running([string]$dir) {
  $h = New-Host $dir 1
  [void]$h.AcquireInstance.Invoke(0)
  $global:S.running = $dir
  return @{ host = $h; upd = (New-Object ImtTray.Updater($paths, $dir, $h)) }
}
# 兩個啟動器都死掉（伺服器讀到標準輸入結束也跟著收尾）
function Kill-All { $global:S.mutex = $null; $global:S.running = $null }
# 開設定頁換成只記錄的替身：opens 每次記「腳本版本|呼叫當時 update.json 在不在|當時哪一版的伺服器在跑」
function Use-Open {
  $st = $global:S; $txn = Join-Path $paths.App 'update.json'
  $global:S.open = [Action[string]]{ param($v) [void]$st.opens.Add($v + '|txn=' + [string](Test-Path -LiteralPath $txn) + '|running=' + $st.running) }.GetNewClosure()
}
function Out-Result($obj, [string]$file) { [IO.File]::WriteAllText($file, ($obj | ConvertTo-Json -Depth 5 -Compress), (New-Object Text.UTF8Encoding $false)) }
`;

async function sim(L, body) {
  const out = path.join(L.base, `out-${crypto.randomBytes(4).toString('hex')}.json`);
  await ps(`${SIM(L)}\n${body}\nOut-Result $R '${out}'`);
  return readJson(out);
}

const R = (r) => `@{ outcome = [string]${r}.Outcome; message = ${r}.Message; start = ${r}.StartServer; exit = ${r}.Exit; version = ${r}.Version }`;

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------

test('UpdateLogic.CompareVersions：數字逐段比（不是字串比）；格式不對丟例外', { skip: !win, timeout: 150000 }, async () => {
  const out = await ps(`
$r = @(
  [ImtTray.UpdateLogic]::CompareVersions('1.10.0', '1.9.0'), [ImtTray.UpdateLogic]::CompareVersions('0.15.100', '0.15.46'),
  [ImtTray.UpdateLogic]::CompareVersions('2.0.0', '10.0.0'), [ImtTray.UpdateLogic]::CompareVersions('1.2.3', '1.2.3'),
  [ImtTray.UpdateLogic]::CompareVersions('0.0.1', '0.1.0')
)
$bad = @('1.2', 'v1.2.3', '1.2.3-beta', '', '1.2.3.4') | ForEach-Object { try { [void][ImtTray.UpdateLogic]::CompareVersions($_, '1.0.0'); 'accepted' } catch { 'rejected' } }
($r -join ',') + '|' + ($bad -join ',') + '|' + [ImtTray.UpdateLogic]::VersionFromTag('v0.15.47') + ',' + [ImtTray.UpdateLogic]::VersionFromTag('0.15.47') + ',' + [string]($null -eq [ImtTray.UpdateLogic]::VersionFromTag('release-1'))`);
  assert.equal(out, '1,1,-1,0,-1|rejected,rejected,rejected,rejected,rejected|0.15.47,0.15.47,True');
});

test('UpdateLogic：查新版的網址寫死成 GitHub 的公開儲存庫；主機規則（正式只認 api.github.com 與 github.com 的發佈檔主機、一律 https；測試來源只認本機）', { skip: !win, timeout: 150000 }, async () => {
  const out = await ps(`
$U = [ImtTray.UpdateLogic]
$cases = @(
  @('https://api.github.com/repos/x/y/releases/latest', 'api', $false),
  @('https://github.com/x/y/releases/latest', 'api', $false),
  @('http://api.github.com/repos/x/y/releases/latest', 'api', $false),
  @('https://github.com/a/b/releases/download/v1/x.zip', 'download', $false),
  @('https://objects.githubusercontent.com/x', 'download', $false),
  @('https://release-assets.githubusercontent.com/x', 'download', $false),
  @('https://evil.example/x.zip', 'download', $false),
  @('https://github.com.evil.example/x.zip', 'download', $false),
  @('https://user:pw@github.com/x.zip', 'download', $false),
  @('https://github.com:8443/x.zip', 'download', $false),
  @('http://github.com/x.zip', 'download', $false),
  @('http://127.0.0.1:9/x.zip', 'download', $false),
  @('http://127.0.0.1:9/x.zip', 'download', $true),
  @('http://localhost:9/latest.json', 'api', $true),
  @('https://github.com/x.zip', 'download', $true),
  @('http://127.0.0.2:9/x.zip', 'download', $true)
)
$U::LatestUrl + '|' + (($cases | ForEach-Object { [string]$U::UrlAllowed($_[0], $_[1], $_[2]) }) -join ',')`);
  const [url, flags] = out.split('|');
  assert.equal(url, 'https://api.github.com/repos/me7fun/BrowserTranslate/releases/latest');
  assert.equal(flags, 'True,False,False,True,True,True,False,False,False,False,False,False,True,True,False,False');
});

function latestJson(version, { zipUrl, sumsUrl, tag = `v${version}`, omit } = {}) {
  const assets = [
    { name: `yakuru-${version}.zip`, browser_download_url: zipUrl || `https://github.com/me7fun/BrowserTranslate/releases/download/v${version}/yakuru-${version}.zip` },
    { name: 'SHA256SUMS.txt', browser_download_url: sumsUrl || `https://github.com/me7fun/BrowserTranslate/releases/download/v${version}/SHA256SUMS.txt` },
    { name: 'other.txt', browser_download_url: 'https://evil.example/other.txt' },
  ].filter((a) => a.name !== omit);
  return JSON.stringify({ tag_name: tag, name: `Yakuru ${version}`, body: 'notes', assets });
}

test('UpdateLogic.ParseLatest：只讀版本號、zip 與 SHA256SUMS.txt 的網址；網址主機不對 → UPDATE_UNEXPECTED_HOST；少了附件或版本號看不懂 → UPDATE_BAD_RESPONSE', { skip: !win, timeout: 150000 }, async () => {
  const dir = fs.mkdtempSync(path.join(root, 'pl-'));
  const cases = {
    good: [latestJson('1.2.3'), false],
    evilZip: [latestJson('1.2.3', { zipUrl: 'https://evil.example/yakuru-1.2.3.zip' }), false],
    otherRepo: [latestJson('1.2.3', { zipUrl: 'https://github.com/someone/else/releases/download/v1.2.3/yakuru-1.2.3.zip' }), false],
    noSums: [latestJson('1.2.3', { omit: 'SHA256SUMS.txt' }), false],
    badTag: [latestJson('1.2.3', { tag: 'nightly' }), false],
    garbage: ['<html>', false],
    loopbackProd: [latestJson('1.2.3', { zipUrl: 'http://127.0.0.1:1/yakuru-1.2.3.zip', sumsUrl: 'http://127.0.0.1:1/SHA256SUMS.txt' }), false],
    loopbackTest: [latestJson('1.2.3', { zipUrl: 'http://127.0.0.1:1/yakuru-1.2.3.zip', sumsUrl: 'http://127.0.0.1:1/SHA256SUMS.txt' }), true],
  };
  for (const [k, [json]] of Object.entries(cases)) fs.writeFileSync(path.join(dir, `${k}.json`), json);
  const out = await ps(`
$r = @()
foreach ($c in @(${Object.entries(cases).map(([k, [, t]]) => `@('${k}', $${t})`).join(', ')})) {
  $json = [IO.File]::ReadAllText((Join-Path '${dir}' ($c[0] + '.json')))
  try { $i = [ImtTray.UpdateLogic]::ParseLatest($json, $c[1]); $r += ($c[0] + '=' + $i.Version + ';' + $i.ZipName + ';' + $i.ZipUrl + ';' + $i.SumsUrl) }
  catch { $e = $_.Exception; while ($e.InnerException -and -not ($e -is [ImtTray.UpdateError])) { $e = $e.InnerException }; $r += ($c[0] + '=' + $e.Code) }
}
$r -join '|'`);
  const got = Object.fromEntries(out.split('|').map((s) => s.split('=')));
  assert.equal(got.good, '1.2.3;yakuru-1.2.3.zip;https://github.com/me7fun/BrowserTranslate/releases/download/v1.2.3/yakuru-1.2.3.zip;https://github.com/me7fun/BrowserTranslate/releases/download/v1.2.3/SHA256SUMS.txt');
  assert.equal(got.evilZip, 'UPDATE_UNEXPECTED_HOST');
  assert.equal(got.otherRepo, 'UPDATE_UNEXPECTED_HOST');
  assert.equal(got.noSums, 'UPDATE_BAD_RESPONSE');
  assert.equal(got.badTag, 'UPDATE_BAD_RESPONSE');
  assert.equal(got.garbage, 'UPDATE_BAD_RESPONSE');
  assert.equal(got.loopbackProd, 'UPDATE_UNEXPECTED_HOST', '正式模式不接受本機網址');
  assert.match(got.loopbackTest, /^1\.2\.3;yakuru-1\.2\.3\.zip;http:\/\/127\.0\.0\.1:1\//);
});

test('UpdateLogic.FindSha256：SHA256SUMS.txt 裡找同一個檔名那一行（兩個空格或 * 開頭的寫法）；沒有就回空', { skip: !win, timeout: 150000 }, async () => {
  const a = 'a'.repeat(64);
  const b = 'B'.repeat(64);
  const out = await ps(`
$t = "${a}  yakuru-1.2.3.zip\`n${b} *other.zip\`r\`n"
@([ImtTray.UpdateLogic]::FindSha256($t, 'yakuru-1.2.3.zip'), [ImtTray.UpdateLogic]::FindSha256($t, 'other.zip'), [string]($null -eq [ImtTray.UpdateLogic]::FindSha256($t, 'yakuru-1.2.zip')), [string]($null -eq [ImtTray.UpdateLogic]::FindSha256('garbage', 'x'))) -join ','`);
  assert.equal(out, `${a},${'b'.repeat(64)},True,True`);
});

test('InstanceLock：單一實例在另一個執行緒拿著時拿不到；放掉之後拿得到；放掉可以從別的執行緒呼叫（更新在背景執行緒做）', { skip: !win, timeout: 150000 }, async () => {
  const name = `Local\\yakuru-test-${crypto.randomBytes(6).toString('hex')}`;
  const out = await ps(`
$a = New-Object ImtTray.InstanceLock('${name}')
$b = New-Object ImtTray.InstanceLock('${name}')
$r = @($a.TryAcquire(0), $b.TryAcquire(0))
$bg = [PowerShell]::Create(); [void]$bg.AddScript({ param($x) $x.Release() }).AddArgument($a); [void]$bg.Invoke()
$r += $b.TryAcquire(0)
$r += $a.TryAcquire(0)
$b.Release()
$r += $a.TryAcquire(0)
$a.Release(); $a.Dispose(); $b.Dispose()
($r | ForEach-Object { [string]$_ }) -join ','`);
  assert.equal(out, 'True,False,True,False,True');
});

test('UpdateLock：同一個 update.lock 同時只有一個拿得到；移除腳本那種「關閉時刪除」的開法拿著時也拿不到', { skip: !win, timeout: 150000 }, async () => {
  const dir = fs.mkdtempSync(path.join(root, 'lk-'));
  const lock = path.join(dir, 'update.lock');
  const out = await ps(`
$a = [ImtTray.UpdateLock]::TryOpen('${lock}')
$b = [ImtTray.UpdateLock]::TryOpen('${lock}')
$r = @(($null -ne $a), ($null -eq $b))
$a.Dispose()
$u = New-Object IO.FileStream('${lock}', [IO.FileMode]::OpenOrCreate, [IO.FileAccess]::ReadWrite, [IO.FileShare]::None, 4096, [IO.FileOptions]::DeleteOnClose)
$r += ($null -eq [ImtTray.UpdateLock]::TryOpen('${lock}'))
$u.Dispose()
$c = [ImtTray.UpdateLock]::TryOpen('${lock}')
$r += ($null -ne $c); $c.Dispose()
($r | ForEach-Object { [string]$_ }) -join ','`);
  assert.equal(out, 'True,True,True,True');
});

const MAKE_ZIP = `
function New-Zip([string]$zipPath, [hashtable]$entries) {
  Add-Type -AssemblyName System.IO.Compression
  $fs = [IO.File]::Open($zipPath, [IO.FileMode]::Create)
  $z = New-Object IO.Compression.ZipArchive($fs, [IO.Compression.ZipArchiveMode]::Create)
  foreach ($k in $entries.Keys) { $e = $z.CreateEntry($k); $w = New-Object IO.StreamWriter($e.Open(), (New-Object Text.UTF8Encoding $false)); $w.Write([string]$entries[$k]); $w.Dispose() }
  $z.Dispose(); $fs.Dispose()
}
function New-ReleaseZip([string]$zipPath, [string]$version, [string]$srcDir) {
  $map = @{}
  Get-ChildItem -LiteralPath $srcDir -Recurse -File | ForEach-Object { $map[$_.FullName.Substring($srcDir.Length + 1).Replace('\\', '/')] = [IO.File]::ReadAllText($_.FullName) }
  New-Zip $zipPath $map
}
`;

test('Stager.ExtractZip：zip 裡有路徑逃逸（..、絕對路徑、磁碟代號、反斜線）就整個拒絕，一個檔都不寫', { skip: !win, timeout: 150000 }, async () => {
  const dir = fs.mkdtempSync(path.join(root, 'esc-'));
  const out = await ps(`${MAKE_ZIP}
$r = @()
$bad = @('../evil.txt', 'a/../../evil.txt', '/abs.txt', 'C:/evil.txt', 'a\\..\\..\\evil.txt', 'a/./b.txt')
$i = 0
foreach ($name in $bad) {
  $i++
  $zip = Join-Path '${dir}' "bad$i.zip"; $dest = Join-Path '${dir}' "dest$i"
  New-Zip $zip @{ 'server.js' = 'ok'; $name = 'evil' }
  New-Item -ItemType Directory $dest | Out-Null
  try { [ImtTray.Stager]::ExtractZip($zip, $dest); $r += 'accepted' } catch { $e = $_.Exception; while ($e.InnerException -and -not ($e -is [ImtTray.UpdateError])) { $e = $e.InnerException }; $r += $e.Code }
  $r += @(Get-ChildItem -LiteralPath $dest -Recurse -Force).Count
}
$zip = Join-Path '${dir}' 'good.zip'; $dest = Join-Path '${dir}' 'good'
New-Zip $zip @{ 'server.js' = 'ok'; 'tray/x.vbs' = 'v' }
New-Item -ItemType Directory $dest | Out-Null
[ImtTray.Stager]::ExtractZip($zip, $dest)
$r += [IO.File]::ReadAllText((Join-Path $dest 'tray\\x.vbs'))
$r -join ','`);
  assert.equal(out, 'UPDATE_UNSAFE_ZIP,0,UPDATE_UNSAFE_ZIP,0,UPDATE_UNSAFE_ZIP,0,UPDATE_UNSAFE_ZIP,0,UPDATE_UNSAFE_ZIP,0,UPDATE_UNSAFE_ZIP,0,v');
  assert.equal(exists(path.join(dir, 'evil.txt')), false);
  assert.equal(exists(path.join(root, 'evil.txt')), false);
});

test('Stager.Stage：解到 versions\\.staging-* 再改名成 versions\\<版本>；同版已經有了 → <版本>-<時間戳>；清單不符、版本不對 → 拒絕且不留暫存', { skip: !win, timeout: 150000 }, async () => {
  const L = layout();
  const src = fs.mkdtempSync(path.join(root, 'src-'));
  writeRelease(path.join(src, 'good'), '1.1.0');
  writeRelease(path.join(src, 'size'), '1.1.0', { tamper: (list) => { list[0].size += 1; } });
  writeRelease(path.join(src, 'ver'), '1.1.0', { manifestVersion: '1.1.1' });
  const out = await ps(`${MAKE_ZIP}
$paths = [ImtTray.UpdatePaths]::For('${L.app}', '${L.data}')
$now = Get-Date -Year 2026 -Month 12 -Day 11 -Hour 9 -Minute 8 -Second 7
$r = @()
foreach ($k in @('good', 'good', 'size', 'ver')) {
  $zip = Join-Path '${src}' "$k.zip"; New-ReleaseZip $zip '1.1.0' (Join-Path '${src}' $k)
  try { $r += [ImtTray.Stager]::Stage($paths, $zip, '1.1.0', $now, $null) } catch { $e = $_.Exception; while ($e.InnerException -and -not ($e -is [ImtTray.UpdateError])) { $e = $e.InnerException }; $r += $e.Code }
}
$r -join ','`);
  assert.equal(out, '1.1.0,1.1.0-20261211090807,UPDATE_INCOMPLETE,UPDATE_INCOMPLETE');
  assert.deepEqual(listDir(path.join(L.app, 'versions')), ['1.0.0', '1.1.0', '1.1.0-20261211090807'], '不留 .staging-*');
  assert.equal(readJson(path.join(L.app, 'versions', '1.1.0', 'release.json')).version, '1.1.0');
});

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------

test('交接成功：舊啟動器停伺服器 → switching、改 current.json → 放掉單一實例 → launch.vbs -ResumeUpdate；新啟動器寫「已接手」→ verifying → 健康 → committed；舊啟動器看到已接手才退出', { skip: !win, timeout: 150000 }, async () => {
  const L = layout({ current: '1.0.0', versions: ['0.9.0', '1.0.0', '1.1.0'] });
  write(L.app, 'versions/.staging-old/x.txt', 'half');
  write(L.app, '.download-old/x.zip', 'half');
  stagedTxn(L, { source: 'install' });
  const r = await sim(L, `
$A = New-Running '1.0.0'
$res = $A.upd.ApplyStagedNow()
$R = @{ a = ${R('$res')}; log = @($global:S.log); results = @($global:S.results); mutex = $global:S.mutex; running = $global:S.running }`);
  assert.equal(r.a.outcome, 'HandedOff', JSON.stringify(r));
  assert.equal(r.a.exit, true, '舊啟動器退出');
  assert.deepEqual(r.results, ['L101(1.1.0):Committed']);
  assert.equal(r.running, '1.1.0');
  assert.equal(r.mutex, 'L101', '新啟動器拿著單一實例');
  assert.ok(r.log.indexOf('stop:1.0.0') < r.log.indexOf('launch-resume') && r.log.indexOf('launch-resume') < r.log.indexOf('start:1.1.0'), r.log.join(' '));
  assert.deepEqual(readJson(path.join(L.app, 'current.json')), { version: '1.1.0', dir: '1.1.0' });
  assert.equal(exists(path.join(L.app, 'update.json')), false, 'committed 之後交易紀錄刪掉');
  assert.deepEqual(listDir(path.join(L.app, 'versions')), ['1.0.0', '1.1.0'], '保留前一版；更早的版本與 .staging-* 清掉');
  assert.equal(exists(path.join(L.app, '.download-old')), false);
  const backups = listDir(L.data).filter((n) => n.startsWith('config.backup-'));
  assert.equal(backups.length, 1, '更新前備份 config.json');
  assert.match(backups[0], /^config\.backup-1\.0\.0-\d{14}\.json$/);
  assert.equal(fs.readFileSync(path.join(L.data, backups[0]), 'utf8'), fs.readFileSync(path.join(L.data, 'config.json'), 'utf8'));
});

test('新版健康檢查沒過：新啟動器停掉新版、current.json 改回去、交給舊版的啟動器；舊版過了 --check-config 與健康檢查才寫 rolledback；新版資料夾清掉', { skip: !win, timeout: 150000 }, async () => {
  const L = layout({ versions: ['1.0.0', '1.1.0'] });
  stagedTxn(L);
  const r = await sim(L, `
$global:S.unhealthy['1.1.0'] = $true
$A = New-Running '1.0.0'
$res = $A.upd.ApplyStagedNow()
$R = @{ a = ${R('$res')}; log = @($global:S.log); results = @($global:S.results); running = $global:S.running; mutex = $global:S.mutex }`);
  assert.equal(r.a.outcome, 'HandedOff');
  assert.deepEqual(r.results, ['L102(1.0.0):RolledBack', 'L101(1.1.0):HandedOff'], r.log.join(' '));
  assert.equal(r.running, '1.0.0');
  const i = (k) => r.log.indexOf(k);
  assert.ok(i('start:1.1.0') < i('stop:1.1.0') && i('stop:1.1.0') < i('check:1.0.0') && i('check:1.0.0') < r.log.lastIndexOf('start:1.0.0'), r.log.join(' '));
  assert.deepEqual(readJson(path.join(L.app, 'current.json')), { version: '1.0.0', dir: '1.0.0' });
  assert.equal(exists(path.join(L.app, 'update.json')), false);
  assert.deepEqual(listDir(path.join(L.app, 'versions')), ['1.0.0']);
});

test('新版的啟動器上限內沒接手（launch.vbs 起不來）：舊啟動器把 current.json 改回去、重新拿單一實例、啟動舊伺服器、寫 rolledback 並提示「更新失敗，已回到 x.y.z」', { skip: !win, timeout: 150000 }, async () => {
  const L = layout({ versions: ['1.0.0', '1.1.0'] });
  stagedTxn(L);
  const r = await sim(L, `
$global:S.noLaunch = $true
$A = New-Running '1.0.0'
$t0 = Get-Date
$res = $A.upd.ApplyStagedNow()
$ms = ((Get-Date) - $t0).TotalMilliseconds
$ok = $res.Message.Contains('更新失敗，已回到 1.0.0')
$R = @{ a = ${R('$res')}; ok = $ok; ms = $ms; running = $global:S.running; mutex = $global:S.mutex }`);
  assert.equal(r.a.outcome, 'RolledBack', JSON.stringify(r));
  assert.equal(r.ok, true, r.a.message);
  assert.equal(r.a.exit, false);
  assert.ok(r.ms >= 600, `等到上限（注入 700ms）才自己回復：${r.ms}`);
  assert.equal(r.running, '1.0.0');
  assert.equal(r.mutex, 'L1', '舊啟動器重新拿回單一實例');
  assert.deepEqual(readJson(path.join(L.app, 'current.json')), { version: '1.0.0', dir: '1.0.0' });
  assert.equal(exists(path.join(L.app, 'update.json')), false);
});

test('交接途中兩邊都被關掉（舊啟動器已啟動新啟動器、新的還沒起來）：重開（照 current.json 是新版）→ 照紀錄回復、交給舊版 → rolledback', { skip: !win, timeout: 150000 }, async () => {
  const L = layout({ versions: ['1.0.0', '1.1.0'] });
  stagedTxn(L);
  const r = await sim(L, `
$global:S.noLaunch = $true
$global:S.crash['launched'] = $true
$A = New-Running '1.0.0'
$crashed = $false
try { [void]$A.upd.ApplyStagedNow() } catch { $crashed = $true }
Kill-All
$mid = Get-Content -Raw (Join-Path $paths.App 'update.json') | ConvertFrom-Json
$midCurrent = (Get-Content -Raw (Join-Path $paths.App 'current.json') | ConvertFrom-Json).dir
$global:S.noLaunch = $false
$res = Start-Launcher
$R = @{ crashed = $crashed; midPhase = $mid.phase; midCurrent = $midCurrent; u = ${R('$res')}; results = @($global:S.results); running = $global:S.running; log = @($global:S.log) }`);
  assert.equal(r.crashed, true);
  assert.equal(r.midPhase, 'switching');
  assert.equal(r.midCurrent, '1.1.0');
  assert.deepEqual(r.results, ['L102(1.0.0):RolledBack', 'L101(1.1.0):HandedOff'], r.log.join(' '));
  assert.equal(r.running, '1.0.0');
  assert.deepEqual(readJson(path.join(L.app, 'current.json')), { version: '1.0.0', dir: '1.0.0' });
  assert.equal(exists(path.join(L.app, 'update.json')), false);
  assert.ok(!r.log.includes('start:1.1.0'), '沒有 -ResumeUpdate 的重開不往前走（不啟動新版）');
});

test('中斷在 switching（還沒改 current.json）：重開的是舊版 → 直接回復（檢查設定、啟動舊版）→ rolledback', { skip: !win, timeout: 150000 }, async () => {
  const L = layout({ versions: ['1.0.0', '1.1.0'] });
  stagedTxn(L);
  const r = await sim(L, `
$global:S.crash['switching'] = $true
$A = New-Running '1.0.0'
try { [void]$A.upd.ApplyStagedNow() } catch { }
Kill-All
$res = Start-Launcher
$R = @{ u = ${R('$res')}; results = @($global:S.results); running = $global:S.running; log = @($global:S.log) }`);
  assert.deepEqual(r.results, ['L101(1.0.0):RolledBack'], r.log.join(' '));
  assert.equal(r.running, '1.0.0');
  assert.ok(r.log.includes('check:1.0.0'));
  assert.equal(exists(path.join(L.app, 'update.json')), false);
  assert.deepEqual(listDir(path.join(L.app, 'versions')), ['1.0.0']);
});

test('中斷在 verifying（新版啟動中、新啟動器死掉）：重開（新版）→ 回復、交給舊版 → rolledback；current.json 回到舊版', { skip: !win, timeout: 150000 }, async () => {
  const L = layout({ versions: ['1.0.0', '1.1.0'] });
  stagedTxn(L);
  const r = await sim(L, `
$global:S.crash['verifying'] = $true
$A = New-Running '1.0.0'
$a = $A.upd.ApplyStagedNow()
Kill-All
$mid = (Get-Content -Raw (Join-Path $paths.App 'update.json') | ConvertFrom-Json).phase
$res = Start-Launcher
$R = @{ a = [string]$a.Outcome; mid = $mid; results = @($global:S.results); running = $global:S.running; log = @($global:S.log) }`);
  assert.equal(r.a, 'HandedOff', '新啟動器已經寫了「已接手」才死');
  assert.equal(r.mid, 'verifying');
  assert.deepEqual(r.results, ['L103(1.0.0):RolledBack', 'L102(1.1.0):HandedOff'], r.log.join(' '));
  assert.equal(r.running, '1.0.0');
  assert.deepEqual(readJson(path.join(L.app, 'current.json')), { version: '1.0.0', dir: '1.0.0' });
});

test('中斷在 staged：系統匣自己放的 → 重開當作沒更新過（刪掉新版資料夾與紀錄、照常啟動舊版）；安裝腳本放的 → 重開時照樣套用', { skip: !win, timeout: 150000 }, async () => {
  const L1 = layout({ versions: ['1.0.0', '1.1.0'] });
  stagedTxn(L1, { source: 'tray' });
  const r1 = await sim(L1, `
$res = Start-Launcher
$R = @{ u = ${R('$res')}; running = $global:S.running }`);
  assert.equal(r1.u.outcome, 'NoTransaction');
  assert.equal(r1.u.start, true);
  assert.equal(r1.running, '1.0.0');
  assert.deepEqual(listDir(path.join(L1.app, 'versions')), ['1.0.0']);
  assert.equal(exists(path.join(L1.app, 'update.json')), false);

  const L2 = layout({ versions: ['1.0.0', '1.1.0'] });
  stagedTxn(L2, { source: 'install' });
  const r2 = await sim(L2, `
$res = Start-Launcher
$R = @{ u = ${R('$res')}; results = @($global:S.results); running = $global:S.running }`);
  assert.deepEqual(r2.results, ['L102(1.1.0):Committed', 'L101(1.0.0):HandedOff']);
  assert.equal(r2.running, '1.1.0');
});

test('-ApplyStaged：圖示沒在跑時由舊版的啟動器套用（同一套交易）；系統匣放的 staged 帶 -ApplyStaged 也套用', { skip: !win, timeout: 150000 }, async () => {
  const L = layout({ versions: ['1.0.0', '1.1.0'] });
  stagedTxn(L, { source: 'tray' });
  const r = await sim(L, `
$res = Start-Launcher -ApplyStaged
$R = @{ results = @($global:S.results); running = $global:S.running }`);
  assert.deepEqual(r.results, ['L102(1.1.0):Committed', 'L101(1.0.0):HandedOff']);
  assert.equal(r.running, '1.1.0');
});

test('新版停不掉：回報「沒能回復」（不假裝成功）、交易紀錄留著；下次啟動照紀錄再回復一次', { skip: !win, timeout: 150000 }, async () => {
  const L = layout({ versions: ['1.0.0', '1.1.0'] });
  stagedTxn(L);
  const r = await sim(L, `
$global:S.unhealthy['1.1.0'] = $true
$global:S.stopFails['1.1.0'] = $true
$A = New-Running '1.0.0'
[void]$A.upd.ApplyStagedNow()
$txn = Get-Content -Raw (Join-Path $paths.App 'update.json') | ConvertFrom-Json
$b = $global:S.results[0]
Kill-All
$global:S.stopFails['1.1.0'] = $false
$res = Start-Launcher
$R = @{ b = $b; txnPhase = $txn.phase; rolling = $txn.rollingBack; hasRecover = [bool]$txn.recoverError; results = @($global:S.results); running = $global:S.running }`);
  assert.equal(r.b, 'L101(1.1.0):NotRecovered');
  assert.equal(r.txnPhase, 'verifying');
  assert.equal(r.rolling, true);
  assert.equal(r.hasRecover, true);
  assert.deepEqual(r.results.slice(1), ['L103(1.0.0):RolledBack', 'L102(1.1.0):HandedOff']);
  assert.equal(r.running, '1.0.0');
});

test('「沒能回復」的訊息：寫明沒能回復與原因；設定頁與氣泡共用的文字都不含通行碼', { skip: !win, timeout: 150000 }, async () => {
  const L = layout({ versions: ['1.0.0', '1.1.0'] });
  stagedTxn(L);
  const r = await sim(L, `
$global:S.unhealthy['1.1.0'] = $true
$global:S.stopFails['1.1.0'] = $true
$A = New-Running '1.0.0'
$A.host.LaunchResume = [Action]{ $global:nr = Start-Launcher -Resume }
[void]$A.upd.ApplyStagedNow()
$m = $global:nr.Message
$R = @{ ok = ($m.Contains('沒能回復') -and $m.Contains('停不掉新版')); leak = $m.Contains('SECRET-TOKEN') }`);
  assert.equal(r.ok, true);
  assert.equal(r.leak, false);
  assert.doesNotMatch(fs.readFileSync(path.join(L.app, 'update.json'), 'utf8'), /SECRET-TOKEN/);
});

test('回復時舊版讀不進現在的設定（--check-config 非 0）：停在 rollback-needs-restore、不啟動伺服器、提示怎麼還原；使用者同意還原 → 換回備份、留下更新後的設定、啟動舊版 → rolledback', { skip: !win, timeout: 150000 }, async () => {
  const L = layout({ versions: ['1.0.0', '1.1.0'] });
  stagedTxn(L);
  const r = await sim(L, `
$global:S.unhealthy['1.1.0'] = $true
$global:S.cfgBad['1.0.0'] = $true
$A = New-Running '1.0.0'
[void]$A.upd.ApplyStagedNow()
$txn = Get-Content -Raw (Join-Path $paths.App 'update.json') | ConvertFrom-Json
$nr = $global:S.results
$runningAfter = $global:S.running
# 重開圖示也一樣停著（不自動覆蓋設定）
Kill-All
$again = Start-Launcher
# 使用者在選單選「還原更新前的設定」
[IO.File]::WriteAllText((Join-Path '${L.data}' 'config.json'), '{"port":8790,"token":"SECRET-TOKEN-should-not-leak-123","newKey":1}')
$global:S.cfgBad['1.0.0'] = $false
$h = New-Host '1.0.0' 500; [void]$h.AcquireInstance.Invoke(0)
$u = New-Object ImtTray.Updater($paths, '1.0.0', $h)
$res = $u.RestoreConfig()
$m = $again.Message
$R = @{ phase = $txn.phase; results = @($nr); runningAfter = $runningAfter; again = ${R('$again')}; res = ${R('$res')}; running = $global:S.running
  hint = ($m.Contains('還原更新前的設定') -and $m.Contains('config.backup-1.0.0-')); leak = $m.Contains('SECRET-TOKEN') }`);
  assert.equal(r.phase, 'rollback-needs-restore');
  assert.deepEqual(r.results.slice(0, 2), ['L102(1.0.0):NeedsRestore', 'L101(1.1.0):HandedOff']);
  assert.equal(r.runningAfter, null, '停在這裡時不啟動伺服器');
  assert.equal(r.again.outcome, 'NeedsRestore');
  assert.equal(r.again.start, false);
  assert.equal(r.hint, true, `提示怎麼還原、備份檔名：${r.again.message}`);
  assert.equal(r.leak, false);
  assert.equal(r.res.outcome, 'RolledBack', JSON.stringify(r.res));
  assert.equal(r.running, '1.0.0');
  assert.equal(exists(path.join(L.app, 'update.json')), false);
  const cfg = readJson(path.join(L.data, 'config.json'));
  assert.equal(cfg.newKey, undefined, '換回更新前的備份');
  const after = listDir(L.data).filter((n) => n.startsWith('config.after-update-'));
  assert.equal(after.length, 1, '更新後的設定另外留一份');
  assert.equal(readJson(path.join(L.data, after[0])).newKey, 1);
});

test('套用前停不掉目前的伺服器：更新沒有進行（不切換），舊版照常啟動、新版資料夾與紀錄清掉', { skip: !win, timeout: 150000 }, async () => {
  const L = layout({ versions: ['1.0.0', '1.1.0'] });
  stagedTxn(L);
  const r = await sim(L, `
$global:S.stopFails['1.0.0'] = $true
$A = New-Running '1.0.0'
$res = $A.upd.ApplyStagedNow()
$R = @{ a = ${R('$res')}; log = @($global:S.log) }`);
  assert.equal(r.a.outcome, 'Aborted');
  assert.equal(r.a.start, true, '舊伺服器照常啟動');
  assert.ok(!r.log.includes('launch-resume'));
  assert.deepEqual(readJson(path.join(L.app, 'current.json')), { version: '1.0.0', dir: '1.0.0' });
  assert.equal(exists(path.join(L.app, 'update.json')), false);
  assert.deepEqual(listDir(path.join(L.app, 'versions')), ['1.0.0']);
});

test('committed 之後沒來得及收尾就被關掉：重開時清掉更舊的版本與紀錄、照常啟動', { skip: !win, timeout: 150000 }, async () => {
  const L = layout({ current: '1.1.0', versions: ['0.9.0', '1.0.0', '1.1.0'] });
  stagedTxn(L);
  const t = readJson(path.join(L.app, 'update.json'));
  t.phase = 'committed';
  fs.writeFileSync(path.join(L.app, 'update.json'), JSON.stringify(t));
  const r = await sim(L, `
$res = Start-Launcher
$R = @{ u = ${R('$res')} }`);
  assert.equal(r.u.outcome, 'NoTransaction');
  assert.equal(r.u.start, true);
  assert.deepEqual(listDir(path.join(L.app, 'versions')), ['1.0.0', '1.1.0']);
  assert.equal(exists(path.join(L.app, 'update.json')), false);
});

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------

const TREE = `
function Get-Tree {
  $out = @()
  foreach ($base in @($paths.App, $paths.DataDir)) {
    Get-ChildItem -LiteralPath $base -Recurse -Force | Where-Object { $_.Name -ne 'update.lock' } | Sort-Object FullName | ForEach-Object {
      if ($_.PSIsContainer) { $out += $_.FullName + '|d' } else { $out += $_.FullName + '|' + (Get-FileHash -Algorithm SHA256 -LiteralPath $_.FullName).Hash }
    }
  }
  return ($out -join "\`n")
}
function Lock-ByOther { New-Object IO.FileStream((Join-Path $paths.App 'update.lock'), [IO.FileMode]::OpenOrCreate, [IO.FileAccess]::ReadWrite, [IO.FileShare]::None, 4096, [IO.FileOptions]::DeleteOnClose) }
`;

test('W2：啟動時（Resume）拿不到更新鎖：照紀錄該回復的也不動任何檔、不啟動伺服器，提示等安裝或移除結束後重新開啟圖示（圖示退出）；鎖放掉後重開照常回復', { skip: !win, timeout: 150000 }, async () => {
  const L = layout({ current: '1.1.0', versions: ['1.0.0', '1.1.0'] });
  stagedTxn(L);
  const t = readJson(path.join(L.app, 'update.json'));
  t.phase = 'verifying';
  t.handoff = { token: 'tok1', pid: 0, at: null };
  fs.writeFileSync(path.join(L.app, 'update.json'), JSON.stringify(t));
  const r = await sim(L, `${TREE}
$before = Get-Tree
$u = Lock-ByOther
$res = Start-Launcher -Resume
$after = Get-Tree
$logBusy = @($global:S.log)
$u.Dispose()
$again = Start-Launcher
$R = @{ same = ($before -eq $after); res = ${R('$res')}; ok = $res.Message.Contains('另一個安裝、移除或更新正在進行') -and $res.Message.Contains('重新開啟圖示'); logBusy = $logBusy; results = @($global:S.results) }`);
  assert.equal(r.same, true, '拿不到鎖時 current.json、update.json、設定、版本資料夾都不變（連「已接手」都不寫）');
  assert.equal(r.res.outcome, 'Skipped');
  assert.equal(r.res.start, false, '不啟動伺服器');
  assert.equal(r.res.exit, true, '圖示退出，等使用者重新開啟');
  assert.equal(r.ok, true, r.res.message);
  assert.deepEqual(r.logBusy.filter((x) => /^(stop|start|check|launch-resume)/.test(x)), [], '拿不到鎖時不停、不啟動、不檢查、不交接');
  assert.deepEqual(r.results.slice(-2), ['L103(1.0.0):RolledBack', 'L102(1.1.0):HandedOff'], '鎖放掉後重開照常回復');
});

test('W2：還原設定（RestoreConfig）時拿不到更新鎖：不換設定檔、不動紀錄與版本資料夾、不啟動伺服器，圖示不退出，提示等它結束後再按一次「還原更新前的設定…」', { skip: !win, timeout: 150000 }, async () => {
  const L = layout({ versions: ['1.0.0', '1.1.0'] });
  stagedTxn(L);
  const t = readJson(path.join(L.app, 'update.json'));
  t.phase = 'rollback-needs-restore';
  t.rollingBack = true;
  t.backup = 'config.backup-1.0.0-20261211000000.json';
  fs.writeFileSync(path.join(L.app, 'update.json'), JSON.stringify(t));
  write(L.data, t.backup, JSON.stringify({ port: 8790, token: 'SECRET-TOKEN-should-not-leak-123', old: 1 }));
  const r = await sim(L, `${TREE}
$before = Get-Tree
$u = Lock-ByOther
$h = New-Host '1.0.0' 500; [void]$h.AcquireInstance.Invoke(0)
$res = (New-Object ImtTray.Updater($paths, '1.0.0', $h)).RestoreConfig()
$after = Get-Tree
$u.Dispose()
$R = @{ same = ($before -eq $after); res = ${R('$res')}; ok = $res.Message.Contains('另一個安裝、移除或更新正在進行'); log = @($global:S.log) }`);
  assert.equal(r.same, true);
  assert.equal(r.res.outcome, 'Skipped');
  assert.equal(r.res.start, false);
  assert.equal(r.res.exit, false, '圖示不退出：選單的還原項目還在');
  assert.equal(r.ok, true, r.res.message);
  assert.match(r.res.message, /再按一次「還原更新前的設定/, r.res.message);
  assert.doesNotMatch(r.res.message, /重新開啟圖示/, r.res.message);
  assert.ok(!r.log.some((x) => /^(start|check):/.test(x)), r.log.join(' '));
});

test('W2：交接逾時、舊啟動器要自己回復時拿不到更新鎖：不改回 current.json、不動紀錄與版本資料夾、不啟動伺服器，提示等它結束後重新開啟圖示（圖示退出）', { skip: !win, timeout: 150000 }, async () => {
  const L = layout({ versions: ['1.0.0', '1.1.0'] });
  stagedTxn(L);
  const r = await sim(L, `${TREE}
$A = New-Running '1.0.0'
# 新版的圖示起不來；交出去之後（舊啟動器已放掉更新鎖）移除腳本拿走了更新鎖
$A.host.LaunchResume = [Action]{ $global:u = Lock-ByOther; $global:before = Get-Tree }
$res = $A.upd.ApplyStagedNow()
$after = Get-Tree
$global:u.Dispose()
$R = @{ same = ($global:before -eq $after); res = ${R('$res')}; ok = $res.Message.Contains('另一個安裝、移除或更新正在進行') -and $res.Message.Contains('重新開啟圖示')
  cur = (Get-Content -Raw (Join-Path $paths.App 'current.json') | ConvertFrom-Json).dir; phase = (Get-Content -Raw (Join-Path $paths.App 'update.json') | ConvertFrom-Json).phase; running = $global:S.running }`);
  assert.equal(r.same, true);
  assert.equal(r.res.outcome, 'Skipped');
  assert.equal(r.res.exit, true);
  assert.equal(r.res.start, false);
  assert.equal(r.ok, true, r.res.message);
  assert.equal(r.cur, '1.1.0', 'current.json 留在交接時的樣子，下次開啟照紀錄回復');
  assert.equal(r.phase, 'switching');
  assert.equal(r.running, null, '不啟動伺服器');
});

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------

async function fileServer(dir) {
  const hits = [];
  const srv = http.createServer((req, res) => {
    hits.push(req.url);
    const f = path.join(dir, decodeURIComponent(req.url.split('?')[0]).replace(/^\/+/, ''));
    if (!f.startsWith(dir) || !exists(f)) { res.writeHead(404); res.end(); return; }
    const buf = fs.readFileSync(f);
    res.writeHead(200, { 'Content-Length': buf.length });
    res.end(buf);
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  return { port: srv.address().port, hits, close: () => new Promise((r) => srv.close(r)) };
}

async function publish(srvDir, version, port, { hashOverride, zipEntries, release } = {}) {
  const src = fs.mkdtempSync(path.join(root, 'pub-'));
  writeRelease(src, version, release);
  const zip = path.join(srvDir, `yakuru-${version}.zip`);
  await ps(`${MAKE_ZIP}
${zipEntries ? `New-Zip '${zip}' (ConvertFrom-Json '${JSON.stringify(zipEntries)}' | ForEach-Object { $h = @{}; $_.PSObject.Properties | ForEach-Object { $h[$_.Name] = $_.Value }; $h })` : `New-ReleaseZip '${zip}' '${version}' '${src}'`}`);
  const sha = crypto.createHash('sha256').update(fs.readFileSync(zip)).digest('hex');
  fs.writeFileSync(path.join(srvDir, 'SHA256SUMS.txt'), `${hashOverride || sha}  yakuru-${version}.zip\n`);
  fs.writeFileSync(path.join(srvDir, 'latest.json'), latestJson(version, {
    zipUrl: `http://127.0.0.1:${port}/yakuru-${version}.zip`, sumsUrl: `http://127.0.0.1:${port}/SHA256SUMS.txt`,
  }));
}

const UPDATE_FROM = (port) => `
$f = New-Object ImtTray.HttpFetcher; $f.Test = $true
$info = [ImtTray.UpdateLogic]::ParseLatest($f.GetText('http://127.0.0.1:${port}/latest.json', 'api', 1048576), $true)
$A = New-Running '1.0.0'
`;

test('更新到 x.y.z（下載）：下載 SHA256SUMS.txt 與 zip → 驗雜湊 → 解到 versions\\<新版> 並核對清單 → staged → 同一套交接 → committed', { skip: !win, timeout: 150000 }, async () => {
  const srvDir = fs.mkdtempSync(path.join(root, 'srv-'));
  const fsrv = await fileServer(srvDir);
  try {
    await publish(srvDir, '1.1.0', fsrv.port);
    const L = layout();
    write(L.app, 'versions/.staging-half/x.txt', 'half');
    const r = await sim(L, `${UPDATE_FROM(fsrv.port)}
$res = $A.upd.UpdateFrom($info, $f)
$R = @{ a = ${R('$res')}; results = @($global:S.results); running = $global:S.running }`);
    assert.equal(r.a.outcome, 'HandedOff', JSON.stringify(r));
    assert.deepEqual(r.results, ['L101(1.1.0):Committed']);
    assert.equal(r.running, '1.1.0');
    assert.deepEqual(readJson(path.join(L.app, 'current.json')), { version: '1.1.0', dir: '1.1.0' });
    assert.equal(fs.readFileSync(path.join(L.app, 'versions', '1.1.0', 'server.js'), 'utf8'), '// fake server 1.1.0\n');
    assert.deepEqual(listDir(path.join(L.app, 'versions')), ['1.0.0', '1.1.0']);
    assert.deepEqual(listDir(L.app).filter((n) => n.startsWith('.')), [], '不留 .download-*');
  } finally { await fsrv.close(); }
});

test('下載一半、解壓一半時圖示被關掉：沒有交易紀錄、current.json 不變，重開照常啟動舊版；下一次更新先清掉殘留的 .download-*／.staging-* 再做', { skip: !win, timeout: 180000 }, async () => {
  const srvDir = fs.mkdtempSync(path.join(root, 'srv-'));
  const fsrv = await fileServer(srvDir);
  try {
    await publish(srvDir, '1.1.0', fsrv.port);
    for (const at of ['downloaded', 'extracted']) {
      const L = layout();
      const r = await sim(L, `${UPDATE_FROM(fsrv.port)}
$global:S.crash['${at}'] = $true
$crashed = $false
try { [void]$A.upd.UpdateFrom($info, $f) } catch { $crashed = $true }
Kill-All
$left = @(Get-ChildItem -LiteralPath $paths.App -Force -Directory -Filter '.download-*').Count + @(Get-ChildItem -LiteralPath $paths.Versions -Force -Directory -Filter '.staging-*').Count
$hasTxn = Test-Path (Join-Path $paths.App 'update.json')
$restart = Start-Launcher
Kill-All
$A2 = New-Running '1.0.0'
$again = $A2.upd.UpdateFrom($info, $f)
$R = @{ crashed = $crashed; left = $left; hasTxn = $hasTxn; restart = ${R('$restart')}; again = [string]$again.Outcome; results = @($global:S.results) }`);
      assert.equal(r.crashed, true, at);
      assert.ok(r.left >= 1, `${at}：留下暫存（和行程死掉一樣）`);
      assert.equal(r.hasTxn, false, `${at}：還沒寫交易紀錄`);
      assert.equal(r.restart.outcome, 'NoTransaction');
      assert.equal(r.restart.start, true, '重開照常啟動舊版');
      assert.equal(r.again, 'HandedOff');
      assert.deepEqual(r.results.slice(-1), ['L102(1.1.0):Committed']);
      assert.deepEqual(listDir(path.join(L.app, 'versions')), ['1.0.0', '1.1.0'], `${at}：殘留清掉`);
      assert.deepEqual(listDir(L.app).filter((n) => n.startsWith('.')), []);
    }
  } finally { await fsrv.close(); }
});

test('雜湊不符：不解壓（沒有新的版本資料夾、沒有 .staging-*）、不停伺服器、不寫交易紀錄；提示「沒有解壓」', { skip: !win, timeout: 150000 }, async () => {
  const srvDir = fs.mkdtempSync(path.join(root, 'srv-'));
  const fsrv = await fileServer(srvDir);
  try {
    await publish(srvDir, '1.1.0', fsrv.port, { hashOverride: '0'.repeat(64) });
    const L = layout();
    const r = await sim(L, `${UPDATE_FROM(fsrv.port)}
$res = $A.upd.UpdateFrom($info, $f)
$R = @{ a = ${R('$res')}; ok = $res.Message.Contains('雜湊不符') -and $res.Message.Contains('沒有解壓'); log = @($global:S.log) }`);
    assert.equal(r.a.outcome, 'Aborted');
    assert.equal(r.ok, true, r.a.message);
    assert.equal(r.a.start, false, '伺服器沒停過，不用重啟');
    assert.ok(!r.log.some((x) => x.startsWith('stop:')), r.log.join(' '));
    assert.deepEqual(listDir(path.join(L.app, 'versions')), ['1.0.0']);
    assert.equal(exists(path.join(L.app, 'update.json')), false);
    assert.deepEqual(listDir(L.app).filter((n) => n.startsWith('.')), []);
  } finally { await fsrv.close(); }
});

test('zip 裡有路徑逃逸：拒絕（不寫任何檔、不切換）', { skip: !win, timeout: 150000 }, async () => {
  const srvDir = fs.mkdtempSync(path.join(root, 'srv-'));
  const fsrv = await fileServer(srvDir);
  try {
    await publish(srvDir, '1.1.0', fsrv.port, { zipEntries: { 'server.js': 'x', '../../escaped.txt': 'evil' } });
    const L = layout();
    const r = await sim(L, `${UPDATE_FROM(fsrv.port)}
$res = $A.upd.UpdateFrom($info, $f)
$R = @{ a = ${R('$res')} }`);
    assert.equal(r.a.outcome, 'Aborted');
    assert.equal(exists(path.join(L.app, 'escaped.txt')), false);
    assert.equal(exists(path.join(L.base, 'escaped.txt')), false);
    assert.deepEqual(listDir(path.join(L.app, 'versions')), ['1.0.0']);
    assert.equal(exists(path.join(L.app, 'update.json')), false);
  } finally { await fsrv.close(); }
});

test('更新鎖被移除腳本拿著（關閉時刪除的開法）：「更新」這一輪略過並提示，不下載、不動任何檔', { skip: !win, timeout: 150000 }, async () => {
  const srvDir = fs.mkdtempSync(path.join(root, 'srv-'));
  const fsrv = await fileServer(srvDir);
  try {
    await publish(srvDir, '1.1.0', fsrv.port);
    const L = layout();
    const r = await sim(L, `${UPDATE_FROM(fsrv.port)}
$u = New-Object IO.FileStream((Join-Path $paths.App 'update.lock'), [IO.FileMode]::OpenOrCreate, [IO.FileAccess]::ReadWrite, [IO.FileShare]::None, 4096, [IO.FileOptions]::DeleteOnClose)
$res = $A.upd.UpdateFrom($info, $f)
$u.Dispose()
$R = @{ a = ${R('$res')}; ok = $res.Message.Contains('另一個安裝、移除或更新正在進行'); log = @($global:S.log) }`);
    assert.equal(r.a.outcome, 'Skipped');
    assert.equal(r.ok, true, r.a.message);
    assert.deepEqual(fsrv.hits.filter((h) => h !== '/latest.json'), [], '沒有下載');
    assert.ok(!r.log.some((x) => x.startsWith('stop:')));
    assert.deepEqual(listDir(path.join(L.app, 'versions')), ['1.0.0']);
  } finally { await fsrv.close(); }
});

test('同時兩個更新只有一個拿到鎖：第一個在下載途中，第二個（另一個圖示的更新、或安裝腳本）略過；安裝腳本放好的 staged 還沒套用時，系統匣的更新也略過', { skip: !win, timeout: 180000 }, async () => {
  const srvDir = fs.mkdtempSync(path.join(root, 'srv-'));
  const fsrv = await fileServer(srvDir);
  try {
    await publish(srvDir, '1.1.0', fsrv.port);
    const L = layout();
    const r = await sim(L, `${UPDATE_FROM(fsrv.port)}
# 第一個更新走到「下載好了」時：另一個圖示的更新、安裝腳本各試一次
$A.host.Step = [Func[string,bool]]{ param($n)
  if ($n -eq 'downloaded' -and -not $global:probed) {
    $global:probed = $true
    $B2 = New-Object ImtTray.Updater($paths, '1.0.0', (New-Host '1.0.0' 2))
    $global:second = $B2.UpdateFrom($info, $f)
  }
  return $false }
$res = $A.upd.UpdateFrom($info, $f)
$second = $global:second
# 安裝腳本放好的 staged（還沒套用）＋系統匣按更新
Kill-All
$cur = Get-Content -Raw (Join-Path $paths.App 'current.json') | ConvertFrom-Json
$txn = @{ schema = 1; id = 'x'; source = 'install'; phase = 'staged'; from = @{ version = $cur.version; dir = $cur.dir }; to = @{ version = '1.0.0'; dir = '1.0.0' } }
[IO.File]::WriteAllText((Join-Path $paths.App 'update.json'), ($txn | ConvertTo-Json -Compress))
$C = New-Running $cur.dir
$third = $C.upd.UpdateFrom($info, $f)
$R = @{ first = [string]$res.Outcome; second = ${R('$second')}; third = ${R('$third')}; secOk = $second.Message.Contains('另一個安裝、移除或更新正在進行'); thirdOk = $third.Message.Contains('上一次的更新還沒收尾') }`);
    assert.equal(r.first, 'HandedOff');
    assert.equal(r.second.outcome, 'Skipped');
    assert.equal(r.secOk, true, r.second.message);
    assert.equal(r.third.outcome, 'Skipped');
    assert.equal(r.thirdOk, true, r.third.message);
  } finally { await fsrv.close(); }
});

const cleanupKeys = [];
test.after(() => {
  for (const k of cleanupKeys) { try { require('node:child_process').execFileSync('reg.exe', ['delete', `HKCU\\Software\\${k}`, '/f'], { stdio: 'ignore', windowsHide: true }); } catch { } }
});

test('安裝腳本與系統匣的更新同時發生：系統匣拿著更新鎖（下載途中）時執行 install.ps1 → 結束代碼 2、不動任何檔；之後只有系統匣那一個更新完成', { skip: !win, timeout: 240000 }, async () => {
  const srvDir = fs.mkdtempSync(path.join(root, 'srv-'));
  const fsrv = await fileServer(srvDir);
  try {
    await publish(srvDir, '1.1.0', fsrv.port);
    const local = fs.mkdtempSync(path.join(root, 'local-'));
    const base = path.join(local, 'Yakuru');
    fs.mkdirSync(base, { recursive: true });
    const L0 = layout();
    fs.cpSync(L0.app, path.join(base, 'app'), { recursive: true });
    fs.cpSync(L0.data, path.join(base, 'data'), { recursive: true });
    const L = { base, app: path.join(base, 'app'), data: path.join(base, 'data') };
    const rel = fs.mkdtempSync(path.join(root, 'rel-'));
    fs.copyFileSync(INSTALL, path.join(rel, 'install.ps1'));
    writeRelease(rel, '1.2.0', { files: { ...releaseFiles('1.2.0'), 'install.ps1': fs.readFileSync(INSTALL, 'utf8') } });
    const sm = fs.mkdtempSync(path.join(root, 'sm-'));
    const keyRoot = `yakuru-test-${crypto.randomBytes(6).toString('hex')}`;
    cleanupKeys.push(keyRoot);
    const r = await sim(L, `${UPDATE_FROM(fsrv.port)}
$A.host.Step = [Func[string,bool]]{ param($n)
  if ($n -eq 'downloaded' -and $null -eq $global:installCode) {
    $env:LOCALAPPDATA = '${local}'
    & powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File '${path.join(rel, 'install.ps1')}' -NoStart -StartMenuDir '${sm}' -UninstallKey 'HKCU:\Software\${keyRoot}\Yakuru' | Out-Null
    $global:installCode = $LASTEXITCODE
    $global:afterInstall = @(Get-ChildItem -LiteralPath (Join-Path $paths.App 'versions') -Force | ForEach-Object { $_.Name }) -join ','
  }
  return $false }
$res = $A.upd.UpdateFrom($info, $f)
$R = @{ first = [string]$res.Outcome; code = $global:installCode; after = $global:afterInstall; results = @($global:S.results) }`);
    assert.equal(r.code, 2, '安裝腳本拿不到更新鎖');
    assert.equal(r.after, '1.0.0', '安裝腳本沒放任何東西');
    assert.equal(r.first, 'HandedOff');
    assert.deepEqual(r.results, ['L101(1.1.0):Committed']);
    assert.deepEqual(readJson(path.join(L.app, 'current.json')), { version: '1.1.0', dir: '1.1.0' });
  } finally { await fsrv.close(); }
});

test('HttpFetcher：轉址後的主機也要檢查（轉到不允許的主機 → UPDATE_UNEXPECTED_HOST、沒有發出那個請求）；轉址次數有上限', { skip: !win, timeout: 150000 }, async () => {
  let loops = 0;
  const srv = http.createServer((req, res) => {
    if (req.url === '/evil') { res.writeHead(302, { Location: 'http://127.0.0.2:1/x' }); res.end(); return; }
    if (req.url.startsWith('/loop')) { loops++; res.writeHead(302, { Location: `/loop${loops}` }); res.end(); return; }
    if (req.url === '/hop') { res.writeHead(302, { Location: '/ok' }); res.end(); return; }
    if (req.url === '/ok') { res.writeHead(200); res.end('fine'); return; }
    res.writeHead(404); res.end();
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const port = srv.address().port;
  try {
    const out = await ps(`
$f = New-Object ImtTray.HttpFetcher; $f.Test = $true
$r = @()
foreach ($p in @('/hop', '/evil', '/loop', '/missing')) {
  try { $r += $f.GetText("http://127.0.0.1:${port}$p", 'download', 1000) } catch { $e = $_.Exception; while ($e.InnerException -and -not ($e -is [ImtTray.UpdateError])) { $e = $e.InnerException }; $r += $e.Code }
}
$r -join ','`);
    assert.equal(out, 'fine,UPDATE_UNEXPECTED_HOST,UPDATE_DOWNLOAD_FAILED,UPDATE_DOWNLOAD_FAILED');
    assert.ok(loops <= 6, `轉址上限：${loops}`);
  } finally { await new Promise((r) => srv.close(r)); }
});

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------

async function checkRuns(mode, responses, { prepare, appVersion = "'1.0.0'" } = {}) {
  const queue = responses.slice();
  const srv = http.createServer((req, res) => {
    const r = queue.length > 1 ? queue.shift() : queue[0];
    setTimeout(() => {
      res.writeHead(r.status, { 'Content-Type': 'application/json' });
      res.end(r.body || '');
    }, r.delayMs || 0);
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const port = srv.address().port;
  try {
    const L = layout();
    const serverDir = path.join(L.app, 'versions', '1.0.0');
    const log = path.join(L.base, 'logs', 'tray.log');
    const launcher = mode === 'installed' ? `'${path.join(L.app, 'launch.vbs')}'` : '$null';
    const isRelease = mode === 'git' ? '$false' : '$true';
    const out = path.join(L.base, 'check.json');
    if (prepare) prepare(serverDir);
    await ps(`
$env:LOCALAPPDATA = '${L.base}'
$sup = New-Object ImtTray.Supervisor('${process.execPath}', '${serverDir}', '${log}')
$upd = New-Object ImtTray.UpdateController($sup, $null, ${launcher}, '${process.execPath}', ${isRelease}, ${appVersion}, 'http://127.0.0.1:${port}/latest.json')
$runs = New-Object System.Collections.ArrayList
for ($i = 0; $i -lt ${responses.length}; $i++) {
  if (-not $upd.BeginCheck()) { throw 'BeginCheck 沒有開始' }
  $busyMenu = $upd.MenuLine
  $t0 = Get-Date; while ($upd.Busy -and ((Get-Date) - $t0).TotalSeconds -lt 30) { Start-Sleep -Milliseconds 50 }
  $balloons = New-Object System.Collections.ArrayList
  while ($b = $upd.TakeBalloon()) { [void]$balloons.Add(@{ title = $b[0]; text = $b[1]; level = $b[2] }) }
  [void]$runs.Add(@{ note = $upd.CheckNote; menu = $upd.MenuLine; busyMenu = $busyMenu; git = $upd.GitNotice; ver = $upd.UpdateVersion; installed = $upd.Installed; balloons = @($balloons) })
}
$R = @{ runs = @($runs); current = $upd.CurrentVersion; log = $(if (Test-Path -LiteralPath '${log}') { [IO.File]::ReadAllText('${log}') } else { '' }) }
[IO.File]::WriteAllText('${out}', ($R | ConvertTo-Json -Depth 6 -Compress), (New-Object Text.UTF8Encoding $false))`);
    return readJson(out);
  } finally { await new Promise((r) => srv.close(r)); }
}
const okLatest = (version) => ({ status: 200, body: latestJson(version, { zipUrl: `http://127.0.0.1:1/yakuru-${version}.zip`, sumsUrl: 'http://127.0.0.1:1/SHA256SUMS.txt' }) });
const AT = '（\\d{2}:\\d{2} 檢查）';
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

test('檢查更新：GitHub 回 404（還沒有發佈任何版本）→ 當成沒有新版（不是失敗）：氣泡 Info、選單 CheckNote 同一句＋檢查時間、紀錄一行', { skip: !win, timeout: 150000 }, async () => {
  const r = await checkRuns('installed', [{ status: 404 }]);
  const [run] = r.runs;
  const text = '目前沒有新版：GitHub 上還沒有發佈任何版本（目前是 1.0.0）。';
  assert.equal(run.installed, true, '安裝版的目錄配置');
  assert.match(run.note, new RegExp(`^${esc('目前沒有新版：GitHub 上還沒有發佈任何版本（目前是 1.0.0）')}${AT}$`), JSON.stringify(run));
  assert.doesNotMatch(run.note, /失敗/);
  assert.deepEqual(run.balloons, [{ title: 'Yakuru', text, level: 'Info' }]);
  assert.equal(run.ver, null);
  assert.ok(r.log.includes(`[更新] 檢查更新：${text}`), r.log);
  assert.doesNotMatch(r.log, /失敗/);
});

test('檢查更新：真正的錯誤（GitHub 回 500）→「檢查更新失敗：…」：氣泡 Warning、選單 CheckNote 同一句＋檢查時間、紀錄一行', { skip: !win, timeout: 150000 }, async () => {
  const r = await checkRuns('installed', [{ status: 500 }]);
  const [run] = r.runs;
  const text = '檢查更新失敗：伺服器回應 HTTP 500';
  assert.match(run.note, new RegExp(`^${esc(text)}${AT}$`), JSON.stringify(run));
  assert.deepEqual(run.balloons, [{ title: 'Yakuru', text, level: 'Warning' }]);
  assert.ok(r.log.includes(`[更新] 檢查更新：${text}`), r.log);
});

test('檢查更新：已是最新 → CheckNote 是「已經是最新版（x.y.z）」＋檢查時間；安裝版有新版 → 「有新版 x.y.z」＋檢查時間、UpdateVersion 照舊有值', { skip: !win, timeout: 150000 }, async () => {
  const same = await checkRuns('installed', [okLatest('1.0.0')]);
  assert.match(same.runs[0].note, new RegExp(`^${esc('已經是最新版（1.0.0）')}${AT}$`), JSON.stringify(same.runs[0]));
  assert.deepEqual(same.runs[0].balloons, [{ title: 'Yakuru', text: '已經是最新版（1.0.0）。', level: 'Info' }]);
  assert.ok(same.log.includes('[更新] 檢查更新：已經是最新版（1.0.0）。'), same.log);

  const newer = await checkRuns('installed', [okLatest('1.1.0')]);
  const run = newer.runs[0];
  assert.match(run.note, new RegExp(`^有新版 1\\.1\\.0${AT}$`), JSON.stringify(run));
  assert.equal(run.ver, '1.1.0');
  assert.equal(run.balloons.length, 1);
  assert.match(run.balloons[0].text, /有新版 1\.1\.0.*「更新到 1\.1\.0」/, '氣泡照舊是長的那句');
  assert.ok(newer.log.includes(`[更新] 檢查更新：${run.balloons[0].text}`), newer.log);
});

test('檢查更新：不是安裝腳本裝的公開版有新版 → CheckNote 是下載 zip 那句＋時間；git clone 有新版 → CheckNote 是 null、GitNotice 照舊、紀錄照樣一行', { skip: !win, timeout: 150000 }, async () => {
  const zip = await checkRuns('zip', [okLatest('1.1.0')]);
  assert.equal(zip.runs[0].installed, false);
  assert.match(zip.runs[0].note, new RegExp(`^有新版 1\\.1\\.0：這份不是用安裝腳本裝的.*install\\.ps1${AT}$`), JSON.stringify(zip.runs[0]));
  assert.equal(zip.runs[0].ver, null);

  const git = await checkRuns('git', [okLatest('1.1.0')]);
  const run = git.runs[0];
  assert.equal(run.note, null, JSON.stringify(run));
  assert.equal(run.git, '有新版 1.1.0，請用 git pull 更新');
  assert.equal(run.balloons.length, 1);
  assert.match(run.balloons[0].text, /git pull/);
  assert.ok(git.log.includes(`[更新] 檢查更新：${run.balloons[0].text}`), git.log);
});

test('檢查更新：先失敗再成功 → CheckNote 換成新的結果（不殘留失敗的那句）；每次各記一行', { skip: !win, timeout: 150000 }, async () => {
  const r = await checkRuns('installed', [{ status: 500 }, okLatest('1.0.0')]);
  assert.match(r.runs[0].note, /^檢查更新失敗：/);
  assert.match(r.runs[1].note, new RegExp(`^${esc('已經是最新版（1.0.0）')}${AT}$`), JSON.stringify(r.runs[1]));
  assert.deepEqual(r.runs[1].balloons.map((b) => b.level), ['Info']);
  assert.equal((r.log.match(/\[更新\] 檢查更新：/g) || []).length, 2, r.log);
});

test('選單那一行（MenuLine）：git clone 先查到新版 → git 提示；再查失敗 → 顯示這次的失敗（GitNotice 仍留著）；再查到新版 → 回到 git 提示；檢查進行中顯示「檢查更新中…」', { skip: !win, timeout: 150000 }, async () => {
  const gitLine = '有新版 1.1.0，請用 git pull 更新';
  const r = await checkRuns('git', [{ ...okLatest('1.1.0'), delayMs: 1500 }, { status: 500 }, okLatest('1.1.0')]);
  const [first, failed, again] = r.runs;
  assert.equal(first.busyMenu, '檢查更新中…', '進行中排第一');
  assert.equal(first.menu, gitLine, JSON.stringify(first));
  assert.match(failed.menu, new RegExp(`^${esc('檢查更新失敗：伺服器回應 HTTP 500')}${AT}$`), JSON.stringify(failed));
  assert.equal(failed.git, gitLine, '失敗時不清掉之前的 git 新版提示');
  assert.equal(again.menu, gitLine, JSON.stringify(again));
  assert.equal(again.note, null);
});

// 包 3（plans/imt-lite-version-split.md）：檢查更新的比較基準是程式版本（和 imt-tray.ps1 一樣傳 $sup.AppVersion()），不是腳本的 @version
const gitClone = ({ pkg, script }) => (dir) => {
  fs.rmSync(path.join(dir, 'release.json'));
  if (pkg != null) fs.writeFileSync(path.join(dir, 'package.json'), pkg);
  write(dir, 'userscript/translate.user.js', userscriptText(script));
};

test('包 3：檢查更新：git clone 程式 1.0.0／腳本 9.9.9 對照 GitHub 1.1.0 → 有新版（不拿腳本版本比）；package.json 沒有 version → 目前版本不明、當成有新版（不誤用腳本的 9.9.9）', { skip: !win, timeout: 150000 }, async () => {
  const r = await checkRuns('git', [okLatest('1.1.0')], { prepare: gitClone({ pkg: '{"name":"yakuru","version":"1.0.0"}', script: '9.9.9' }), appVersion: '$sup.AppVersion()' });
  assert.equal(r.current, '1.0.0');
  assert.equal(r.runs[0].git, '有新版 1.1.0，請用 git pull 更新', JSON.stringify(r.runs[0]));

  const none = await checkRuns('git', [okLatest('1.0.0')], { prepare: gitClone({ pkg: '{"name":"yakuru"}', script: '9.9.9' }), appVersion: '$sup.AppVersion()' });
  assert.equal(none.current, null);
  assert.equal(none.runs[0].git, '有新版 1.0.0，請用 git pull 更新', JSON.stringify(none.runs[0]));
});

test('包 3：檢查更新：公開版程式 1.1.0／腳本 0.9.0 對照 GitHub 1.1.0 → 已經是最新版（1.1.0）；release.json 壞掉而 package.json 合法 → 目前版本不明（不讀 package.json），當成有新版', { skip: !win, timeout: 150000 }, async () => {
  const same = await checkRuns('installed', [okLatest('1.1.0')], {
    prepare: (dir) => {
      fs.writeFileSync(path.join(dir, 'release.json'), JSON.stringify({ schema: 1, version: '1.1.0', scriptVersion: '0.9.0', updater: 1, files: [] }));
      write(dir, 'userscript/translate.user.js', userscriptText('0.9.0'));
    },
    appVersion: '$sup.AppVersion()',
  });
  assert.equal(same.current, '1.1.0');
  assert.match(same.runs[0].note, new RegExp(`^${esc('已經是最新版（1.1.0）')}${AT}$`), JSON.stringify(same.runs[0]));
  assert.equal(same.runs[0].ver, null);

  const broken = await checkRuns('zip', [okLatest('1.0.0')], {
    prepare: (dir) => {
      fs.writeFileSync(path.join(dir, 'release.json'), '{not json');
      fs.writeFileSync(path.join(dir, 'package.json'), '{"version":"2.0.0"}');
      write(dir, 'userscript/translate.user.js', userscriptText('9.9.9'));
    },
    appVersion: '$sup.AppVersion()',
  });
  assert.equal(broken.current, null, '不改讀 package.json、不用腳本版本');
  assert.match(broken.runs[0].note, /^有新版 1\.0\.0：這份不是用安裝腳本裝的/, JSON.stringify(broken.runs[0]));
});

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------

function freePort() {
  return new Promise((resolve) => {
    const s = require('node:net').createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => resolve(p)); });
  });
}

function fakeVersion(dir, version, { bad = false, checkCode = 0, port, token, userscript } = {}) {
  const files = {
    'instance.js': "process.stdout.write('{\"ok\":true}\\n'); process.exit(0);\n",
    'server.js': fakeServerJs(version, { bad, checkCode, port, token }),
  };
  if (userscript) files['userscript/translate.user.js'] = userscriptText(userscript);
  writeRelease(dir, version, { files });
}
function fakeServerJs(version, { bad, checkCode, port, token }) {
  return `
if (process.argv.includes('--check-config')) { console.log('check ${version}'); process.exit(${checkCode}); }
${bad ? "console.log('fake: bad version'); process.exit(3);" : ''}
const http = require('http');
const srv = http.createServer((req, res) => {
  if (req.headers['x-token'] !== ${JSON.stringify(token)}) { res.writeHead(401); res.end('{}'); return; }
  res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ ok: true, version: '${version}' }));
}).listen(${port}, '127.0.0.1', () => console.log('fake: ${version} up'));
process.stdin.on('data', (d) => { if (String(d).includes('stop')) { srv.close(); process.exit(0); } });
process.stdin.on('end', () => process.exit(0));
`;
}

test('真的 Supervisor：成功的更新（舊版停掉並確認、新版過健康檢查）；新版馬上結束 → 回到舊版（舊版 --check-config 與健康檢查都過）', { skip: !win, timeout: 240000 }, async () => {
  for (const bad of [false, true]) {
    const port = await freePort();
    const token = 'tok-real-supervisor';
    const local = fs.mkdtempSync(path.join(root, 'rl-'));
    const app = path.join(local, 'Yakuru', 'app');
    const data = path.join(local, 'Yakuru', 'data');
    fakeVersion(path.join(app, 'versions', '1.0.0'), '1.0.0', { port, token });
    fakeVersion(path.join(app, 'versions', '1.1.0'), '1.1.0', { port, token, bad });
    fs.writeFileSync(path.join(app, 'current.json'), JSON.stringify({ version: '1.0.0', dir: '1.0.0' }));
    write(data, 'config.json', JSON.stringify({ port, token }));
    const L = { base: local, app, data };
    stagedTxn(L);
    const out = path.join(local, 'out.json');
    await ps(`
$env:LOCALAPPDATA = '${local}'
$paths = [ImtTray.UpdatePaths]::For('${app}', '${data}')
function New-Real([string]$dir, [int]$procId) {
  $sup = New-Object ImtTray.Supervisor('${process.execPath}', (Join-Path '${app}\\versions' $dir), (Join-Path '${local}' "l-$dir-$procId.log"))
  $h = [ImtTray.UpdateHost]::ForSupervisor($sup, $null, $null, '${process.execPath}')
  $h.Pid = $procId; $h.HandoffTimeoutMs = 5000; $h.LockWaitMs = 5000; $h.PollMs = 50
  $h.AcquireInstance = [Func[int,bool]]{ param($ms) $true }
  $h.ReleaseInstance = [Action]{ }
  return @{ sup = $sup; host = $h }
}
$global:sups = New-Object System.Collections.ArrayList
$A = New-Real '1.0.0' 1
[void]$global:sups.Add($A.sup)
[void]$A.sup.Start()
$t0 = Get-Date; while ([string]$A.sup.Snap().State -ne 'Running' -and ((Get-Date) - $t0).TotalSeconds -lt 20) { Start-Sleep -Milliseconds 100 }
$global:pidN = 10
$launch = [Action]{
  $cur = Get-Content -Raw (Join-Path '${app}' 'current.json') | ConvertFrom-Json
  $global:pidN++
  $X = New-Real $cur.dir $global:pidN
  [void]$global:sups.Add($X.sup)
  $X.host.LaunchResume = $launch
  $u = New-Object ImtTray.Updater($paths, $cur.dir, $X.host)
  $r = $u.Resume($true, $false)
  [void]$global:res.Add($cur.dir + ':' + [string]$r.Outcome)
}
$global:res = New-Object System.Collections.ArrayList
$A.host.LaunchResume = $launch
$uA = New-Object ImtTray.Updater($paths, '1.0.0', $A.host)
$a = $uA.ApplyStagedNow()
$states = @($global:sups | ForEach-Object { [IO.Path]::GetFileName($_.ServerDir) + '=' + [string]$_.Snap().State })
$tails = @($global:sups | ForEach-Object { ($_.Snap().Tail -join '|') }) -join '#'
foreach ($s in $global:sups) { $s.Stop() }
[IO.File]::WriteAllText('${out}', (@{ a = [string]$a.Outcome; res = @($global:res); states = $states; tails = $tails } | ConvertTo-Json -Compress), (New-Object Text.UTF8Encoding $false))`, { timeoutMs: 200000 });
    const r = readJson(out);
    if (!bad) {
      assert.equal(r.a, 'HandedOff', JSON.stringify(r));
      assert.deepEqual(r.res, ['1.1.0:Committed'], r.tails);
      assert.deepEqual(r.states, ['1.0.0=Stopped', '1.1.0=Running'], r.tails);
      assert.deepEqual(readJson(path.join(app, 'current.json')).dir, '1.1.0');
    } else {
      assert.deepEqual(r.res, ['1.0.0:RolledBack', '1.1.0:HandedOff'], r.tails);
      assert.deepEqual(r.states, ['1.0.0=Stopped', '1.1.0=Stopped', '1.0.0=Running'], r.tails);
      assert.match(r.tails, /伺服器已結束，代碼 3（異常結束）/);
      assert.match(r.tails, /更新進行中，不自動重啟/, '新版異常結束時不自動重啟');
      assert.deepEqual(readJson(path.join(app, 'current.json')).dir, '1.0.0');
    }
    assert.equal(exists(path.join(app, 'update.json')), false);
  }
});

test('UpdateHost.ForSupervisor 的 CheckConfig：跑那一版資料夾的 node server.js --check-config，回它的結束碼', { skip: !win, timeout: 150000 }, async () => {
  const d = fs.mkdtempSync(path.join(root, 'cc-'));
  fakeVersion(path.join(d, 'a'), '1.0.0', { checkCode: 0, port: 1, token: 't' });
  fakeVersion(path.join(d, 'b'), '1.0.0', { checkCode: 1, port: 1, token: 't' });
  const out = await ps(`
$sup = New-Object ImtTray.Supervisor('${process.execPath}', '${d}', '${path.join(d, 'l.log')}')
$h = [ImtTray.UpdateHost]::ForSupervisor($sup, $null, $null, '${process.execPath}')
@($h.CheckConfig.Invoke('${path.join(d, 'a')}'), $h.CheckConfig.Invoke('${path.join(d, 'b')}'), $h.CheckConfig.Invoke('${path.join(d, 'missing')}')) -join ','`);
  assert.equal(out, '0,1,-1');
});

// ---------------------------------------------------------------------------
// 包 2（plans/imt-lite-startmenu-register.md）：更新確定成功（committed 收尾）時同步開始功能表、固定移除入口、Windows 的登記。
// ---------------------------------------------------------------------------

function withRegister(L, dir, { entryExtra = '', registerSource, userscript, scriptVersion } = {}) {
  const v = dir.replace(/-.*/, '');
  const { files, extra } = scriptReleaseOpts(v, { userscript, scriptVersion });
  for (const f of ['register.ps1', 'uninstall-entry.ps1', 'uninstall.cmd']) files[f] = fs.readFileSync(path.join(IMT, f));
  if (entryExtra) files['uninstall-entry.ps1'] = Buffer.concat([files['uninstall-entry.ps1'], Buffer.from(entryExtra)]);
  if (registerSource != null) files['register.ps1'] = Buffer.from(`\ufeff${registerSource}`);
  writeRelease(path.join(L.app, 'versions', dir), v, { files, extra });
}

function regTargets() {
  const sm = fs.mkdtempSync(path.join(root, 'sm-'));
  const keyRoot = `yakuru-test-${crypto.randomBytes(6).toString('hex')}`;
  cleanupKeys.push(keyRoot);
  return { sm, key: `HKCU:\\Software\\${keyRoot}\\Yakuru` };
}

const REAL_SYNC = (L, { sm, key, timeoutMs, testMode = true, extraArgs = null, log = 'msgs' } = {}) => `
$supLog = Join-Path '${L.base}' 'tray-sync.log'
$regSup = New-Object ImtTray.Supervisor('${process.execPath}', (Join-Path '${L.app}' 'versions\\1.0.0'), $supLog)
$regHost = [ImtTray.UpdateHost]::ForSupervisor($regSup, $null, '${path.join(L.app, 'launch.vbs')}', '${process.execPath}', ${extraArgs == null ? '$null' : `'${extraArgs}'`})
${testMode ? '$regHost.TestMode = $true' : ''}
${sm ? `$regHost.RegisterStartMenuDir = '${sm}'` : ''}
${key ? `$regHost.RegisterUninstallKey = '${key}'` : ''}
${timeoutMs ? `$regHost.RegisterTimeoutMs = ${timeoutMs}` : ''}
${log === 'msgs' ? `$regHost.Log = [Action[string]]{ param($m) [void]$global:S.msgs.Add('sync: ' + $m + ' | txn=' + [string](Test-Path -LiteralPath (Join-Path $paths.App 'update.json'))) }` : ''}
$global:S.sync = $regHost.SyncRegistration
function Get-Reg([string]$key) {
  if (-not (Test-Path -LiteralPath $key)) { return $null }
  $p = Get-ItemProperty -LiteralPath $key
  return @{ ver = [string]$p.DisplayVersion; loc = [string]$p.InstallLocation; date = [string]$p.InstallDate; un = [string]$p.UninstallString; name = [string]$p.DisplayName }
}
function Get-Menu([string]$sm) {
  $f = Join-Path $sm 'Yakuru'
  return @{ old = (Test-Path -LiteralPath (Join-Path $sm 'Yakuru.lnk')); folder = @(if (Test-Path -LiteralPath $f) { Get-ChildItem -LiteralPath $f | ForEach-Object { $_.Name } | Sort-Object }) }
}
function Get-Entry {
  $o = @{}
  foreach ($n in @('uninstall.cmd', 'uninstall.ps1')) { $p = Join-Path $paths.App $n; $o[$n] = $(if (Test-Path -LiteralPath $p) { (Get-FileHash -Algorithm SHA256 -LiteralPath $p).Hash } else { $null }) }
  return $o
}
function Hash-Of([string]$rel) { return (Get-FileHash -Algorithm SHA256 -LiteralPath (Join-Path $paths.App $rel)).Hash }
# 先用某一版的 register.ps1 登記（模擬第一次安裝），InstallDate 改成固定值（之後要確認沒被改掉）
function Register-As([string]$dir, [string]$version) {
  & powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File (Join-Path $paths.App "versions\\$dir\\register.ps1") -AppDir $paths.App -VersionDir $dir -Version $version -StartMenuDir '${sm || ''}' -UninstallKey '${key || ''}' | Out-Null
  if ($LASTEXITCODE -ne 0) { throw "預先登記失敗：$LASTEXITCODE" }
  Set-ItemProperty -LiteralPath '${key || ''}' -Name InstallDate -Value '20200101'
}
`;

const SYNC_OK = (v) => `sync: 已同步開始功能表、固定移除入口與 Windows 的登記（${v}） | txn=True`;

test('包 2：更新成功 → 新版的 register.ps1 在清掉更舊的版本之後、刪 update.json 之前執行：登記的 DisplayVersion 變成新版（InstallDate 不變）、固定入口換成新版那份、資料夾兩個捷徑在', { skip: !win, timeout: 180000 }, async () => {
  const L = layout({ current: '1.0.0', versions: ['0.9.0', '1.0.0', '1.1.0'] });
  withRegister(L, '1.0.0');
  withRegister(L, '1.1.0', { entryExtra: '# 1.1.0\n' });
  const { sm, key } = regTargets();
  stagedTxn(L);
  const r = await sim(L, `${REAL_SYNC(L, { sm, key })}
Register-As '1.0.0' '1.0.0'
$before = @{ reg = Get-Reg '${key}'; entry = Get-Entry }
$A = New-Running '1.0.0'
$res = $A.upd.ApplyStagedNow()
$R = @{ a = ${R('$res')}; results = @($global:S.results); msgs = @($global:S.msgs); before = $before; reg = Get-Reg '${key}'; menu = Get-Menu '${sm}'; entry = Get-Entry; newEntry = Hash-Of 'versions\\1.1.0\\uninstall-entry.ps1'; newCmd = Hash-Of 'versions\\1.1.0\\uninstall.cmd' }`);
  assert.deepEqual(r.results, ['L101(1.1.0):Committed'], JSON.stringify(r));
  assert.equal(r.before.reg.ver, '1.0.0');
  assert.equal(r.reg.ver, '1.1.0', JSON.stringify(r.msgs));
  assert.equal(r.reg.date, '20200101', 'InstallDate 保留');
  assert.equal(r.reg.loc.toLowerCase(), L.app.toLowerCase());
  assert.equal(r.reg.name, 'Yakuru');
  assert.deepEqual(r.menu, { old: false, folder: ['Yakuru.lnk', '移除 Yakuru.lnk'] });
  assert.notEqual(r.before.entry['uninstall.ps1'], r.entry['uninstall.ps1']);
  assert.equal(r.entry['uninstall.ps1'], r.newEntry, '固定入口換成新版的 uninstall-entry.ps1');
  assert.equal(r.entry['uninstall.cmd'], r.newCmd);
  const i = (s) => r.msgs.findIndex((m) => m.startsWith(s));
  assert.ok(i('清掉更舊的版本：0.9.0') >= 0 && i('清掉更舊的版本：0.9.0') < r.msgs.indexOf(SYNC_OK('1.1.0')), r.msgs.join('\n'));
  assert.ok(r.msgs.includes(SYNC_OK('1.1.0')), '同步時 update.json 還在（刪紀錄之前）');
  assert.equal(exists(path.join(L.app, 'update.json')), false);
  assert.deepEqual(listDir(path.join(L.app, 'versions')), ['1.0.0', '1.1.0']);
});

test('包 2：舊版（只有單一捷徑、沒有登記、沒有固定入口）更新上來 → 單一捷徑不見、資料夾兩個捷徑與登記、固定入口都補上', { skip: !win, timeout: 180000 }, async () => {
  const L = layout({ versions: ['1.0.0', '1.1.0'] });
  withRegister(L, '1.1.0');
  const { sm, key } = regTargets();
  stagedTxn(L);
  const r = await sim(L, `${REAL_SYNC(L, { sm, key })}
$l = (New-Object -ComObject WScript.Shell).CreateShortcut((Join-Path '${sm}' 'Yakuru.lnk'))
$l.TargetPath = "$env:SystemRoot\\System32\\wscript.exe"; $l.Arguments = '"' + (Join-Path $paths.App 'launch.vbs') + '"'; $l.WorkingDirectory = $paths.App; $l.Save()
$before = @{ reg = Get-Reg '${key}'; menu = Get-Menu '${sm}'; entry = Get-Entry }
$A = New-Running '1.0.0'
$res = $A.upd.ApplyStagedNow()
$R = @{ results = @($global:S.results); msgs = @($global:S.msgs); before = $before; reg = Get-Reg '${key}'; menu = Get-Menu '${sm}'; entry = Get-Entry }`);
  assert.deepEqual(r.results, ['L101(1.1.0):Committed'], JSON.stringify(r));
  assert.equal(r.before.reg, null);
  assert.deepEqual(r.before.menu, { old: true, folder: [] });
  assert.deepEqual(r.before.entry, { 'uninstall.cmd': null, 'uninstall.ps1': null });
  assert.deepEqual(r.menu, { old: false, folder: ['Yakuru.lnk', '移除 Yakuru.lnk'] }, r.msgs.join('\n'));
  assert.equal(r.reg.ver, '1.1.0');
  assert.match(r.reg.un, /cmd\.exe" \/d \/s \/c ""[^"]+\\app\\uninstall\.cmd""$/);
  assert.ok(r.entry['uninstall.cmd'] && r.entry['uninstall.ps1']);
  assert.ok(r.msgs.includes(SYNC_OK('1.1.0')), r.msgs.join('\n'));
});

test('包 2：更新失敗回復 → 不同步，登記、捷徑、固定入口都和更新前一樣', { skip: !win, timeout: 180000 }, async () => {
  const L = layout({ versions: ['1.0.0', '1.1.0'] });
  withRegister(L, '1.0.0');
  withRegister(L, '1.1.0', { entryExtra: '# 1.1.0\n' });
  const { sm, key } = regTargets();
  stagedTxn(L);
  const r = await sim(L, `${REAL_SYNC(L, { sm, key })}
Register-As '1.0.0' '1.0.0'
$before = @{ reg = Get-Reg '${key}'; menu = Get-Menu '${sm}'; entry = Get-Entry }
$global:S.unhealthy['1.1.0'] = $true
$A = New-Running '1.0.0'
$res = $A.upd.ApplyStagedNow()
$R = @{ results = @($global:S.results); msgs = @($global:S.msgs); before = $before; after = @{ reg = Get-Reg '${key}'; menu = Get-Menu '${sm}'; entry = Get-Entry } }`);
  assert.deepEqual(r.results, ['L102(1.0.0):RolledBack', 'L101(1.1.0):HandedOff'], JSON.stringify(r));
  assert.deepEqual(r.after, r.before);
  assert.equal(r.after.reg.ver, '1.0.0');
  assert.ok(!r.msgs.some((m) => m.startsWith('sync:')), r.msgs.join('\n'));
});

test('包 2：同一版修復成功 → 固定入口換成修復那一份（versions\\<版本>-<時間戳>）、登記照舊正確', { skip: !win, timeout: 180000 }, async () => {
  const fix = '1.0.0-20261211090807';
  const L = layout({ versions: ['1.0.0', fix] });
  withRegister(L, '1.0.0');
  withRegister(L, fix, { entryExtra: '# repair\n' });
  const { sm, key } = regTargets();
  stagedTxn(L, { from: '1.0.0', to: '1.0.0', toDir: fix });
  const r = await sim(L, `${REAL_SYNC(L, { sm, key })}
Register-As '1.0.0' '1.0.0'
$before = @{ reg = Get-Reg '${key}'; entry = Get-Entry }
$A = New-Running '1.0.0'
$res = $A.upd.ApplyStagedNow()
$R = @{ results = @($global:S.results); msgs = @($global:S.msgs); before = $before; reg = Get-Reg '${key}'; menu = Get-Menu '${sm}'; entry = Get-Entry; fixEntry = Hash-Of 'versions\\${fix}\\uninstall-entry.ps1' }`);
  assert.deepEqual(r.results, [`L101(${fix}):Committed`], JSON.stringify(r));
  assert.deepEqual(readJson(path.join(L.app, 'current.json')), { version: '1.0.0', dir: fix });
  assert.notEqual(r.before.entry['uninstall.ps1'], r.fixEntry);
  assert.equal(r.entry['uninstall.ps1'], r.fixEntry, '固定入口換成修復那一份');
  assert.deepEqual(r.reg, r.before.reg, '登記的值照舊（版本、位置、InstallDate、移除命令）');
  assert.equal(r.reg.ver, '1.0.0');
  assert.deepEqual(r.menu, { old: false, folder: ['Yakuru.lnk', '移除 Yakuru.lnk'] });
  assert.ok(r.msgs.includes(SYNC_OK('1.0.0')), r.msgs.join('\n'));
});

test('包 2：committed 寫完、收尾之前被關掉 → 重開時 Resume 再走 Finalize，同步有補做', { skip: !win, timeout: 180000 }, async () => {
  const L = layout({ versions: ['1.0.0', '1.1.0'] });
  withRegister(L, '1.1.0');
  const { sm, key } = regTargets();
  stagedTxn(L);
  const r = await sim(L, `${REAL_SYNC(L, { sm, key })}
$global:S.crash['committed'] = $true
$A = New-Running '1.0.0'
try { [void]$A.upd.ApplyStagedNow() } catch { }
Kill-All
$midPhase = (Get-Content -Raw (Join-Path $paths.App 'update.json') | ConvertFrom-Json).phase
$mid = @{ reg = Get-Reg '${key}'; menu = Get-Menu '${sm}' }
$res = Start-Launcher
$R = @{ u = ${R('$res')}; midPhase = $midPhase; mid = $mid; results = @($global:S.results); msgs = @($global:S.msgs); log = @($global:S.log); reg = Get-Reg '${key}'; menu = Get-Menu '${sm}' }`);
  assert.equal(r.midPhase, 'committed', JSON.stringify(r));
  assert.equal(r.mid.reg, null, '中斷時還沒同步');
  assert.deepEqual(r.mid.menu.folder, []);
  assert.equal(r.u.outcome, 'NoTransaction');
  assert.equal(r.u.start, true);
  assert.equal(r.reg.ver, '1.1.0', r.msgs.join('\n'));
  assert.deepEqual(r.menu, { old: false, folder: ['Yakuru.lnk', '移除 Yakuru.lnk'] });
  assert.ok(r.msgs.includes(SYNC_OK('1.1.0')), r.msgs.join('\n'));
  assert.equal(exists(path.join(L.app, 'update.json')), false);
});

test('包 2：SyncRegistration 丟例外 → 交易結果仍是成功（收尾照做），紀錄一行說明', { skip: !win, timeout: 150000 }, async () => {
  const L = layout({ versions: ['0.9.0', '1.0.0', '1.1.0'] });
  stagedTxn(L);
  const r = await sim(L, `
$global:S.sync = [Action[ImtTray.VersionRef]]{ param($v) throw ('boom-' + $v.Version + '-' + $v.Dir) }
$A = New-Running '1.0.0'
$res = $A.upd.ApplyStagedNow()
$R = @{ a = ${R('$res')}; results = @($global:S.results); msgs = @($global:S.msgs); running = $global:S.running }`);
  assert.deepEqual(r.results, ['L101(1.1.0):Committed'], JSON.stringify(r));
  assert.equal(r.running, '1.1.0');
  const line = r.msgs.filter((m) => m.startsWith('同步開始功能表與 Windows 的登記出錯（更新照樣算成功）：'));
  assert.equal(line.length, 1, r.msgs.join('\n'));
  assert.match(line[0], /boom-1\.1\.0-1\.1\.0/);
  assert.equal(exists(path.join(L.app, 'update.json')), false);
  assert.deepEqual(listDir(path.join(L.app, 'versions')), ['1.0.0', '1.1.0']);
});

test('包 2：register.ps1 回非 0（登記已經被別的安裝占用）→ 交易結果仍是成功；圖示的紀錄檔有一行（結束代碼與 register.ps1 的說明）；別人的登記一個字都沒變', { skip: !win, timeout: 180000 }, async () => {
  const L = layout({ versions: ['1.0.0', '1.1.0'] });
  withRegister(L, '1.1.0');
  const { sm, key } = regTargets();
  stagedTxn(L);
  const r = await sim(L, `${REAL_SYNC(L, { sm, key, log: 'file' })}
New-Item -Path '${key}' -Force | Out-Null
New-ItemProperty -LiteralPath '${key}' -Name InstallLocation -Value 'C:\\somewhere-else\\app' -PropertyType String | Out-Null
New-ItemProperty -LiteralPath '${key}' -Name DisplayVersion -Value '9.9.9' -PropertyType String | Out-Null
$A = New-Running '1.0.0'
$res = $A.upd.ApplyStagedNow()
$R = @{ results = @($global:S.results); reg = Get-Reg '${key}'; menu = Get-Menu '${sm}'; log = [IO.File]::ReadAllText($supLog) }`);
  assert.deepEqual(r.results, ['L101(1.1.0):Committed'], JSON.stringify(r));
  assert.equal(r.reg.loc, 'C:\\somewhere-else\\app');
  assert.equal(r.reg.ver, '9.9.9');
  const lines = r.log.split(/\r?\n/).filter((s) => s.includes('[更新] 同步開始功能表與 Windows 的登記沒有全部完成（register.ps1 結束代碼 1）'));
  assert.equal(lines.length, 1, r.log);
  assert.match(lines[0], /已經有另一個同名的項目/, '帶 register.ps1 印的說明（中文沒有變亂碼）');
  assert.equal(exists(path.join(L.app, 'update.json')), false);
});

test('包 2：register.ps1 逾時（上限調短、假腳本卡住）→ 結束本體、Finalize 返回時它已經不在；接著移除，捷徑與登記不會被晚到的行程寫回來', { skip: !win, timeout: 180000 }, async () => {
  const L = layout({ versions: ['1.0.0', '1.1.0'] });
  const hang = `param([string]$AppDir, [string]$VersionDir, [string]$Version, [string]$StartMenuDir, [string]$UninstallKey, [int]$ParentPid)
[IO.File]::WriteAllText((Join-Path $AppDir 'reg-pid.txt'), "$PID")
Start-Sleep -Seconds 8
New-Item -ItemType Directory -Force -Path (Join-Path $StartMenuDir 'Yakuru') | Out-Null
New-Item -Path $UninstallKey -Force | Out-Null
[IO.File]::WriteAllText((Join-Path $AppDir 'reg-late.txt'), 'late')
exit 0
`;
  withRegister(L, '1.1.0', { registerSource: hang });
  const { sm, key } = regTargets();
  stagedTxn(L);
  const r = await sim(L, `${REAL_SYNC(L, { sm, key, timeoutMs: 4000 })}
$A = New-Running '1.0.0'
$t0 = Get-Date
$res = $A.upd.ApplyStagedNow()
$ms = ((Get-Date) - $t0).TotalMilliseconds
$bodyPid = [int]([IO.File]::ReadAllText((Join-Path $paths.App 'reg-pid.txt'))).Trim()
$bodyAlive = $null -ne (Get-Process -Id $bodyPid -ErrorAction SilentlyContinue)
# 接著移除（照 uninstall.ps1 清的位置：開始功能表的 Yakuru 資料夾與登記），再等過假腳本原本要寫的時間
if (Test-Path -LiteralPath (Join-Path '${sm}' 'Yakuru')) { Remove-Item -LiteralPath (Join-Path '${sm}' 'Yakuru') -Recurse -Force }
if (Test-Path -LiteralPath '${key}') { Remove-Item -LiteralPath '${key}' -Recurse -Force }
Start-Sleep -Seconds 9
$R = @{ results = @($global:S.results); msgs = @($global:S.msgs); ms = $ms; bodyAlive = $bodyAlive
  late = (Test-Path -LiteralPath (Join-Path $paths.App 'reg-late.txt')); menuDir = (Test-Path -LiteralPath (Join-Path '${sm}' 'Yakuru')); reg = (Test-Path -LiteralPath '${key}') }`);
  assert.deepEqual(r.results, ['L101(1.1.0):Committed'], JSON.stringify(r));
  assert.equal(r.bodyAlive, false, 'Finalize 返回時 register.ps1 的行程已經不在');
  assert.ok(r.ms >= 3500 && r.ms < 60000, `等到上限（4 秒）才結束它：${r.ms}`);
  assert.equal(r.late, false, '晚到的寫入沒有發生');
  assert.equal(r.menuDir, false);
  assert.equal(r.reg, false);
  assert.ok(r.msgs.some((m) => m.startsWith('sync: 同步開始功能表與 Windows 的登記：register.ps1 超過 4 秒沒有結束，已結束它；')), r.msgs.join('\n'));
  assert.equal(exists(path.join(L.app, 'update.json')), false);
});

test('包 2：測試模式（帶測試來源 -UpdateTest）下沒給暫存位置、或給的是真的開始功能表／不在 yakuru-test-… 底下的登錄 → 預設實作不執行 register.ps1；給了暫存位置才執行，命令列帶齊參數（路徑含空白、中文、&、!）', { skip: !win, timeout: 180000 }, async () => {
  const L = layout({ versions: ['1.0.0', '1.1.0'], prefix: 'L 中文 & ! -' });
  const probe = `param([string]$AppDir, [string]$VersionDir, [string]$Version, [string]$StartMenuDir, [string]$UninstallKey, [int]$ParentPid)
$n = @(Get-ChildItem -LiteralPath $AppDir -Filter 'reg-ran-*.json').Count
[IO.File]::WriteAllText((Join-Path $AppDir "reg-ran-$n.json"), (@{ app = $AppDir; dir = $VersionDir; ver = $Version; sm = $StartMenuDir; key = $UninstallKey; parent = $ParentPid } | ConvertTo-Json -Compress), (New-Object Text.UTF8Encoding $false))
exit 0
`;
  withRegister(L, '1.1.0', { registerSource: probe });
  const { sm, key } = regTargets();
  stagedTxn(L);
  const r = await sim(L, `${REAL_SYNC(L, { testMode: false, extraArgs: ' -UpdateTest -UpdateTestSource "http://127.0.0.1:1/latest.json"' })}
$testModeFromFlag = $regHost.TestMode
$A = New-Running '1.0.0'
$res = $A.upd.ApplyStagedNow()
$afterUpdate = @(Get-ChildItem -LiteralPath $paths.App -Filter 'reg-ran-*.json').Count
$v = New-Object ImtTray.VersionRef('1.1.0', '1.1.0')
$regHost.RegisterStartMenuDir = '${sm}'; $regHost.RegisterUninstallKey = $null; $regHost.SyncRegistration.Invoke($v)
$regHost.RegisterUninstallKey = 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\Yakuru'; $regHost.SyncRegistration.Invoke($v)
$regHost.RegisterStartMenuDir = Join-Path ([Environment]::GetFolderPath('Programs')) 'yakuru-test'; $regHost.RegisterUninstallKey = '${key}'; $regHost.SyncRegistration.Invoke($v)
$refused = @(Get-ChildItem -LiteralPath $paths.App -Filter 'reg-ran-*.json').Count
$regHost.RegisterStartMenuDir = '${sm}'; $regHost.RegisterUninstallKey = '${key}'; $regHost.SyncRegistration.Invoke($v)
$ran = Get-Content -Raw -Encoding UTF8 -LiteralPath (Join-Path $paths.App 'reg-ran-0.json') | ConvertFrom-Json
$R = @{ results = @($global:S.results); msgs = @($global:S.msgs); testModeFromFlag = $testModeFromFlag; afterUpdate = $afterUpdate; refused = $refused; ran = $ran; me = $PID }`);
  assert.equal(r.testModeFromFlag, true, '帶了測試來源（-UpdateTest）就是測試模式');
  assert.deepEqual(r.results, ['L101(1.1.0):Committed'], JSON.stringify(r));
  assert.equal(r.afterUpdate, 0, '測試模式沒給暫存位置：更新成功時也不執行');
  assert.equal(r.refused, 0, '只給一個、登錄不在 yakuru-test-… 底下、開始功能表是真的：都不執行');
  const skipped = r.msgs.filter((m) => m.startsWith('sync: 測試模式：'));
  assert.equal(skipped.length, 4, r.msgs.join('\n'));
  assert.match(skipped[0], /沒有指定暫存的開始功能表位置與登錄路徑，不執行 register\.ps1/);
  assert.match(skipped[2], /不在 HKCU:\\Software\\yakuru-test-… 底下/);
  assert.match(skipped[3], /是真的開始功能表/);
  assert.equal(r.ran.app.toLowerCase(), L.app.toLowerCase(), '路徑含空白、中文、&、! 照樣傳到');
  assert.equal(r.ran.dir, '1.1.0');
  assert.equal(r.ran.ver, '1.1.0');
  assert.equal(r.ran.sm, sm);
  assert.equal(r.ran.key, key);
  assert.equal(r.ran.parent, r.me, '-ParentPid 是圖示自己的行程編號（不是 UpdateHost.Pid）');
});

test('包 2：git clone 的圖示（沒有 launch.vbs）→ SyncRegistration 不設、完全不呼叫；正式的命令列（不帶 -StartMenuDir／-UninstallKey）', { skip: !win, timeout: 150000 }, async () => {
  const d = fs.mkdtempSync(path.join(root, 'git-'));
  const out = path.join(d, 'out.json');
  await ps(`
$sup = New-Object ImtTray.Supervisor('${process.execPath}', '${d}', '${path.join(d, 'l.log')}')
$a = [ImtTray.UpdateHost]::ForSupervisor($sup, $null, $null, '${process.execPath}')
$b = [ImtTray.UpdateHost]::ForSupervisor($sup, $null, '', '${process.execPath}', ' -UpdateTest')
$c = New-Object ImtTray.UpdateController($sup, $null, $null, '${process.execPath}', $false, '1.0.0', $null)
$v = New-Object ImtTray.VersionRef('0.15.49', '0.15.49-20261211090807')
$args1 = [ImtTray.UpdateHost]::RegisterArguments('C:\\Users\\u\\AppData\\Local\\Yakuru\\app\\versions\\0.15.49-20261211090807\\register.ps1', 'C:\\Users\\u\\AppData\\Local\\Yakuru\\app', $v, 4321, $null, $null)
$args2 = [ImtTray.UpdateHost]::RegisterArguments('C:\\a b\\register.ps1', 'C:\\a b\\app\\', $v, 1, 'C:\\t\\sm', 'HKCU:\\Software\\yakuru-test-x\\Yakuru')
[IO.File]::WriteAllText('${out}', (@{ a = ($null -eq $a.SyncRegistration); b = ($null -eq $b.SyncRegistration); aTest = $a.TestMode; installed = $c.Installed; args1 = $args1; args2 = $args2 } | ConvertTo-Json -Compress), (New-Object Text.UTF8Encoding $false))`);
  const r = readJson(out);
  assert.equal(r.a, true, 'git clone（launcher 是 null）：不設');
  assert.equal(r.b, true, 'launcher 是空字串：不設');
  assert.equal(r.aTest, false);
  assert.equal(r.installed, false, 'git clone 的圖示沒有 Updater，走不到 Finalize');
  assert.equal(r.args1, '-NoProfile -NonInteractive -ExecutionPolicy Bypass -File "C:\\Users\\u\\AppData\\Local\\Yakuru\\app\\versions\\0.15.49-20261211090807\\register.ps1" -AppDir "C:\\Users\\u\\AppData\\Local\\Yakuru\\app" -VersionDir "0.15.49-20261211090807" -Version "0.15.49" -ParentPid 4321');
  assert.equal(r.args2, '-NoProfile -NonInteractive -ExecutionPolicy Bypass -File "C:\\a b\\register.ps1" -AppDir "C:\\a b\\app\\\\" -VersionDir "0.15.49-20261211090807" -Version "0.15.49" -ParentPid 1 -StartMenuDir "C:\\t\\sm" -UninstallKey "HKCU:\\Software\\yakuru-test-x\\Yakuru"');
});

// ---------------------------------------------------------------------------
// 版本脫鉤 包 4（plans/imt-lite-version-split.md）：更新成功（這次交易走到 committed、Finalize 返回）而且新版附的腳本版本和更新前不同、
// ---------------------------------------------------------------------------

test('包 4：UpdateLogic.ReadScriptVersionFromDir 先看 release.json 的 scriptVersion，沒有（舊版）或格式不對才讀 userscript\\translate.user.js 標頭的 @version；ScriptVersionChanged 兩邊都讀得到而且不同才是 true；ReadAppVersion 只看 release.json／package.json', { skip: !win, timeout: 150000 }, async () => {
  const base = fs.mkdtempSync(path.join(root, 'sv-'));
  const mk = (name, { rel, script, raw }) => {
    const d = path.join(base, name);
    fs.mkdirSync(d, { recursive: true });
    if (rel !== undefined) fs.writeFileSync(path.join(d, 'release.json'), typeof rel === 'string' ? rel : JSON.stringify(rel));
    if (script) write(d, 'userscript/translate.user.js', userscriptText(script));
    if (raw) write(d, 'userscript/translate.user.js', raw);
    return d;
  };
  const d = {
    newBoth: mk('newBoth', { rel: { schema: 1, version: '2.0.0', scriptVersion: '0.15.50', updater: 1 }, script: '0.15.49' }),
    oldFile: mk('oldFile', { rel: { schema: 1, version: '0.15.49', updater: 1 }, script: '0.15.49' }),
    oldFile2: mk('oldFile2', { rel: { schema: 1, version: '0.15.50', updater: 1 }, script: '0.15.49' }),
    badField: mk('badField', { rel: { version: '1.0.0', scriptVersion: '0.15' }, script: '0.15.48' }),
    brokenRel: mk('brokenRel', { rel: '{not json', script: '1.2.3' }),
    nothing: mk('nothing', { rel: { version: '1.0.0' } }),
    badFile: mk('badFile', { rel: { version: '1.0.0' }, script: '0.15.49-beta' }),
    noHeader: mk('noHeader', { rel: { version: '1.0.0' }, raw: '// @version      1.0.0\nconst x = 1;\n' }),
    crlf: mk('crlf', { raw: '// ==UserScript==\r\n// @name Yakuru\r\n// @version   3.2.1  \r\n// ==/UserScript==\r\n' }),
    afterHeader: mk('afterHeader', { raw: '// ==UserScript==\n// @name Yakuru\n// ==/UserScript==\n// @version 1.0.0\n' }),
    realScript: mk('realScript', { rel: { version: '1.0.0' }, raw: REAL_SCRIPT }),
  };
  const out = await ps(`
$U = [ImtTray.UpdateLogic]
$r = [ordered]@{}
${Object.entries(d).map(([k, p]) => `$r['${k}'] = $U::ReadScriptVersionFromDir('${p}')`).join('\n')}
$r['chg'] = @(
  $U::ScriptVersionChanged('${d.oldFile}', '${d.newBoth}'),
  $U::ScriptVersionChanged('${d.oldFile}', '${d.oldFile2}'),
  $U::ScriptVersionChanged('${d.nothing}', '${d.newBoth}'),
  $U::ScriptVersionChanged('${d.newBoth}', '${d.badFile}'),
  $U::ScriptVersionChanged('${d.newBoth}', '${d.oldFile}')
)
$r['app'] = @($U::ReadAppVersion('${d.newBoth}', $true), $U::ReadAppVersion('${d.newBoth}', $false), $U::ReadAppVersion('${d.brokenRel}', $true))
$r | ConvertTo-Json -Compress`);
  const r = JSON.parse(out);
  assert.equal(r.newBoth, '0.15.50', 'release.json 的 scriptVersion 優先');
  assert.equal(r.oldFile, '0.15.49', '舊版沒有 scriptVersion：讀 @version');
  assert.equal(r.badField, '0.15.48', 'scriptVersion 格式不對：退回讀 @version');
  assert.equal(r.brokenRel, '1.2.3', 'release.json 讀不懂：退回讀 @version');
  assert.equal(r.nothing, null);
  assert.equal(r.badFile, null, '@version 不是 x.y.z → null');
  assert.equal(r.noHeader, null, '沒有 ==UserScript== 標頭 → null');
  assert.equal(r.crlf, '3.2.1', 'CRLF、尾端空白照樣讀');
  assert.equal(r.afterHeader, null, '標頭外面的 @version 不算');
  assert.equal(r.realScript, /^const VERSION = '([^']+)';$/m.exec(REAL_SCRIPT)[1], '真的腳本檔（有 @name:xx、@icon）照樣讀到 @version');
  assert.deepEqual(r.chg, [true, false, false, false, true]);
  assert.deepEqual(r.app, ['2.0.0', null, null], 'ReadAppVersion 不拿腳本版本代替');
});

const SCRIPT_FROM = { userscript: '0.15.49', scriptVersion: '0.15.49' };
const scriptTo = (v) => ({ userscript: v, scriptVersion: v });
const OPENED = (v, running = '1.1.0') => `${v}|txn=False|running=${running}`;

test('包 4：圖示「更新到 x.y.z」（下載）：腳本 0.15.49 → 0.15.50 → committed、收尾（update.json 已刪）之後開一次設定頁（開之前查過伺服器）；腳本沒變（程式 1.0.0 → 1.1.0、腳本都是 0.15.49）→ 不開、也不查', { skip: !win, timeout: 240000 }, async () => {
  for (const [toScript, opened] of [['0.15.50', true], ['0.15.49', false]]) {
    const srvDir = fs.mkdtempSync(path.join(root, 'srv-'));
    const fsrv = await fileServer(srvDir);
    try {
      await publish(srvDir, '1.1.0', fsrv.port, { release: scriptReleaseOpts('1.1.0', scriptTo(toScript)) });
      const L = layout();
      scriptRelease(L, '1.0.0', SCRIPT_FROM);
      const r = await sim(L, `Use-Open
${UPDATE_FROM(fsrv.port)}
$res = $A.upd.UpdateFrom($info, $f)
$R = @{ a = ${R('$res')}; results = @($global:S.results); opens = @($global:S.opens); msgs = @($global:S.msgs); log = @($global:S.log) }`);
      assert.equal(r.a.outcome, 'HandedOff', JSON.stringify(r));
      assert.deepEqual(r.results, ['L101(1.1.0):Committed'], JSON.stringify(r));
      assert.equal(readJson(path.join(L.app, 'versions', '1.1.0', 'release.json')).scriptVersion, toScript, '下載的新版帶 scriptVersion');
      if (opened) {
        assert.deepEqual(r.opens, [OPENED('0.15.50')], r.msgs.join('\n'));
        assert.ok(r.log.includes('health:1.1.0'), '開之前查過伺服器');
        assert.ok(r.msgs.includes('腳本有新版（0.15.49 → 0.15.50），開設定頁'), r.msgs.join('\n'));
      } else {
        assert.deepEqual(r.opens, [], r.msgs.join('\n'));
        assert.ok(!r.log.some((x) => x.startsWith('health:')), r.log.join(' '));
      }
    } finally { await fsrv.close(); }
  }
});

test('包 4：新版 zip 的 install.ps1 放好 staged（圖示在跑 → ApplyStagedNow；圖示沒在跑 → 帶 -ApplyStaged 開啟走 Resume）：腳本有變 → 開一次；沒變 → 不開', { skip: !win, timeout: 240000 }, async () => {
  for (const how of ['apply', 'resume']) {
    for (const [toScript, opened] of [['0.15.50', true], ['0.15.49', false]]) {
      const L = layout({ versions: ['1.0.0', '1.1.0'] });
      scriptRelease(L, '1.0.0', SCRIPT_FROM);
      scriptRelease(L, '1.1.0', scriptTo(toScript));
      stagedTxn(L, { source: 'install' });
      const body = how === 'apply' ? `$A = New-Running '1.0.0'\n[void]$A.upd.ApplyStagedNow()` : '[void](Start-Launcher -ApplyStaged)';
      const r = await sim(L, `Use-Open
${body}
$R = @{ results = @($global:S.results); opens = @($global:S.opens); msgs = @($global:S.msgs) }`);
      const label = `${how} ${toScript}`;
      assert.ok(r.results.includes('L' + (how === 'apply' ? '101' : '102') + '(1.1.0):Committed'), `${label}：${JSON.stringify(r.results)}`);
      assert.deepEqual(r.opens, opened ? [OPENED('0.15.50')] : [], `${label}：${r.msgs.join('\n')}`);
      assert.equal(exists(path.join(L.app, 'update.json')), false);
    }
  }
});

test('包 4：已安裝的舊版（release.json 沒有 scriptVersion、只有 userscript @version 0.15.49）更新到新版：新版 scriptVersion 0.15.49 → 不開；0.15.50 → 開一次', { skip: !win, timeout: 180000 }, async () => {
  for (const [toScript, opened] of [['0.15.49', false], ['0.15.50', true]]) {
    const L = layout({ versions: ['1.0.0', '1.1.0'] });
    scriptRelease(L, '1.0.0', { userscript: '0.15.49' });
    scriptRelease(L, '1.1.0', scriptTo(toScript));
    assert.equal(readJson(path.join(L.app, 'versions', '1.0.0', 'release.json')).scriptVersion, undefined, '舊版的 release.json 沒有 scriptVersion');
    stagedTxn(L);
    const r = await sim(L, `Use-Open
$A = New-Running '1.0.0'
[void]$A.upd.ApplyStagedNow()
$R = @{ results = @($global:S.results); opens = @($global:S.opens); msgs = @($global:S.msgs) }`);
    assert.deepEqual(r.results, ['L101(1.1.0):Committed'], JSON.stringify(r));
    assert.deepEqual(r.opens, opened ? [OPENED('0.15.50')] : [], r.msgs.join('\n'));
  }
});

test('包 4：同一版修復（1.0.0 → 1.0.0-<時間戳>）：腳本相同 → 不開；腳本不同 → 開一次', { skip: !win, timeout: 180000 }, async () => {
  const fix = '1.0.0-20261211090807';
  for (const [toScript, opened] of [['0.15.49', false], ['0.15.50', true]]) {
    const L = layout({ versions: ['1.0.0', fix] });
    scriptRelease(L, '1.0.0', SCRIPT_FROM);
    scriptRelease(L, fix, scriptTo(toScript));
    stagedTxn(L, { from: '1.0.0', to: '1.0.0', toDir: fix });
    const r = await sim(L, `Use-Open
$A = New-Running '1.0.0'
[void]$A.upd.ApplyStagedNow()
$R = @{ results = @($global:S.results); opens = @($global:S.opens); msgs = @($global:S.msgs) }`);
    assert.deepEqual(r.results, [`L101(${fix}):Committed`], JSON.stringify(r));
    assert.deepEqual(r.opens, opened ? [OPENED('0.15.50', fix)] : [], r.msgs.join('\n'));
  }
});

function scriptChangedLayout(extra = {}) {
  const L = layout({ versions: ['1.0.0', '1.1.0'], ...extra });
  scriptRelease(L, '1.0.0', SCRIPT_FROM);
  scriptRelease(L, '1.1.0', scriptTo('0.15.50'));
  stagedTxn(L);
  return L;
}

test('包 4：收尾不順利（同步登記丟例外、update.json 刪不掉）→ 腳本有變照樣開一次；update.json 留著的那一次，下次開啟補做收尾時不再開', { skip: !win, timeout: 180000 }, async () => {
  const L1 = scriptChangedLayout();
  const r1 = await sim(L1, `Use-Open
$global:S.sync = [Action[ImtTray.VersionRef]]{ param($v) throw 'boom-sync' }
$A = New-Running '1.0.0'
[void]$A.upd.ApplyStagedNow()
$R = @{ results = @($global:S.results); opens = @($global:S.opens); msgs = @($global:S.msgs) }`);
  assert.deepEqual(r1.results, ['L101(1.1.0):Committed'], JSON.stringify(r1));
  assert.ok(r1.msgs.some((m) => m.startsWith('同步開始功能表與 Windows 的登記出錯（更新照樣算成功）：') && m.includes('boom-sync')), r1.msgs.join('\n'));
  assert.deepEqual(r1.opens, [OPENED('0.15.50')], r1.msgs.join('\n'));

  const L2 = scriptChangedLayout();
  const r2 = await sim(L2, `Use-Open
# 收尾的同步登記那一步拿著 update.json（不允許刪除），之後的刪紀錄會失敗
$global:S.sync = [Action[ImtTray.VersionRef]]{ param($v) $global:hold = [IO.File]::Open((Join-Path $paths.App 'update.json'), [IO.FileMode]::Open, [IO.FileAccess]::Read, [IO.FileShare]::Read) }
$A = New-Running '1.0.0'
[void]$A.upd.ApplyStagedNow()
$global:hold.Dispose()
$left = (Get-Content -Raw (Join-Path $paths.App 'update.json') | ConvertFrom-Json).phase
$opensAfterUpdate = @($global:S.opens)
# 圖示重開：Resume 看到 committed → 補做收尾，不再開設定頁
Kill-All
$global:S.sync = $null
$res = Start-Launcher
$R = @{ results = @($global:S.results); left = $left; opensAfterUpdate = $opensAfterUpdate; opens = @($global:S.opens); msgs = @($global:S.msgs); u = ${R('$res')} }`);
  assert.equal(r2.results[0], 'L101(1.1.0):Committed', JSON.stringify(r2));
  assert.equal(r2.left, 'committed', 'update.json 刪不掉、留在 committed');
  assert.ok(r2.msgs.some((m) => m.startsWith('刪不掉 ') && m.includes('update.json')), r2.msgs.join('\n'));
  assert.deepEqual(r2.opensAfterUpdate, ['0.15.50|txn=True|running=1.1.0'], '刪不掉紀錄照樣開一次');
  assert.equal(r2.u.outcome, 'NoTransaction');
  assert.deepEqual(r2.opens, r2.opensAfterUpdate, '補做收尾時不再開');
  assert.equal(exists(path.join(L2.app, 'update.json')), false, '補做收尾刪掉了紀錄');
});

test('包 4：收尾不順利（register.ps1 回非 0：登記被別的安裝占用）→ 交易成功、腳本有變照樣開一次', { skip: !win, timeout: 180000 }, async () => {
  const L = layout({ versions: ['1.0.0', '1.1.0'] });
  scriptRelease(L, '1.0.0', SCRIPT_FROM);
  withRegister(L, '1.1.0', scriptTo('0.15.50'));
  const { sm, key } = regTargets();
  stagedTxn(L);
  const r = await sim(L, `${REAL_SYNC(L, { sm, key })}
Use-Open
New-Item -Path '${key}' -Force | Out-Null
New-ItemProperty -LiteralPath '${key}' -Name InstallLocation -Value 'C:\\somewhere-else\\app' -PropertyType String | Out-Null
$A = New-Running '1.0.0'
[void]$A.upd.ApplyStagedNow()
$R = @{ results = @($global:S.results); opens = @($global:S.opens); msgs = @($global:S.msgs); reg = Get-Reg '${key}' }`);
  assert.deepEqual(r.results, ['L101(1.1.0):Committed'], JSON.stringify(r));
  assert.ok(r.msgs.some((m) => m.startsWith('sync: 同步開始功能表與 Windows 的登記沒有全部完成（register.ps1 結束代碼 1）')), r.msgs.join('\n'));
  assert.equal(r.reg.loc, 'C:\\somewhere-else\\app', '別人的登記沒變');
  assert.deepEqual(r.opens, [OPENED('0.15.50')], r.msgs.join('\n'));
});

test('包 4：Finalize 期間伺服器退出（開之前再查一次沒有回應）→ 不開、紀錄一行說明；交易結果仍是成功', { skip: !win, timeout: 150000 }, async () => {
  const L = scriptChangedLayout();
  const r = await sim(L, `Use-Open
$global:S.sync = [Action[ImtTray.VersionRef]]{ param($v) $global:S.running = $null }
$A = New-Running '1.0.0'
[void]$A.upd.ApplyStagedNow()
$R = @{ results = @($global:S.results); opens = @($global:S.opens); msgs = @($global:S.msgs); log = @($global:S.log) }`);
  assert.deepEqual(r.results, ['L101(1.1.0):Committed'], JSON.stringify(r));
  assert.deepEqual(r.opens, []);
  assert.ok(r.log.includes('health:1.1.0'), r.log.join(' '));
  const lines = r.msgs.filter((m) => m.includes('伺服器現在沒有回應，不開設定頁'));
  assert.deepEqual(lines, ['腳本有新版（0.15.49 → 0.15.50），但伺服器現在沒有回應，不開設定頁'], r.msgs.join('\n'));
  assert.equal(exists(path.join(L.app, 'update.json')), false);
});

test('包 4：committed 寫完就被關掉（收尾之前）→ 重開由 Resume 補做收尾，不開設定頁', { skip: !win, timeout: 150000 }, async () => {
  const L = scriptChangedLayout();
  const r = await sim(L, `Use-Open
$global:S.crash['committed'] = $true
$A = New-Running '1.0.0'
try { [void]$A.upd.ApplyStagedNow() } catch { }
Kill-All
$mid = (Get-Content -Raw (Join-Path $paths.App 'update.json') | ConvertFrom-Json).phase
$res = Start-Launcher
$R = @{ mid = $mid; u = ${R('$res')}; opens = @($global:S.opens); log = @($global:S.log); msgs = @($global:S.msgs) }`);
  assert.equal(r.mid, 'committed', JSON.stringify(r));
  assert.equal(r.u.outcome, 'NoTransaction');
  assert.equal(r.u.start, true);
  assert.deepEqual(r.opens, [], r.msgs.join('\n'));
  assert.ok(!r.log.some((x) => x.startsWith('health:')), r.log.join(' '));
  assert.equal(exists(path.join(L.app, 'update.json')), false, '收尾完成');
  assert.deepEqual(listDir(path.join(L.app, 'versions')), ['1.0.0', '1.1.0']);
});

test('包 4：開設定頁丟例外（例如沒有預設瀏覽器）→ 紀錄一行、交易結果仍是 Committed、update.json 已刪', { skip: !win, timeout: 150000 }, async () => {
  const L = scriptChangedLayout();
  const r = await sim(L, `
$global:S.open = [Action[string]]{ param($v) throw ('boom-open-' + $v) }
$A = New-Running '1.0.0'
[void]$A.upd.ApplyStagedNow()
$R = @{ results = @($global:S.results); msgs = @($global:S.msgs); running = $global:S.running }`);
  assert.deepEqual(r.results, ['L101(1.1.0):Committed'], JSON.stringify(r));
  assert.equal(r.running, '1.1.0');
  const line = r.msgs.filter((m) => m.startsWith('開設定頁出錯（更新照樣算成功）：'));
  assert.equal(line.length, 1, r.msgs.join('\n'));
  assert.match(line[0], /boom-open-0\.15\.50/);
  assert.equal(exists(path.join(L.app, 'update.json')), false);
});

test('包 4：更新失敗回復（新版健康檢查沒過、停不掉新版、舊版讀不進設定、新版的圖示沒接手、套用前停不掉舊版）→ 都不開設定頁、也不查', { skip: !win, timeout: 240000 }, async () => {
  const cases = {
    unhealthy: { setup: "$global:S.unhealthy['1.1.0'] = $true", want: 'RolledBack' },
    notRecovered: { setup: "$global:S.unhealthy['1.1.0'] = $true; $global:S.stopFails['1.1.0'] = $true", want: 'NotRecovered' },
    needsRestore: { setup: "$global:S.unhealthy['1.1.0'] = $true; $global:S.cfgBad['1.0.0'] = $true", want: 'NeedsRestore' },
    handoffTimeout: { setup: '$global:S.noLaunch = $true', want: 'RolledBack' },
    aborted: { setup: "$global:S.stopFails['1.0.0'] = $true", want: 'Aborted' },
  };
  for (const [k, c] of Object.entries(cases)) {
    const L = scriptChangedLayout();
    const r = await sim(L, `Use-Open
${c.setup}
$A = New-Running '1.0.0'
$a = $A.upd.ApplyStagedNow()
$R = @{ a = [string]$a.Outcome; results = @($global:S.results); opens = @($global:S.opens); log = @($global:S.log) }`);
    const outcomes = [r.a, ...r.results.map((x) => x.replace(/^.*:/, ''))];
    assert.ok(outcomes.includes(c.want), `${k}：${JSON.stringify(r)}`);
    assert.ok(!outcomes.includes('Committed'), `${k}：沒有走到 committed`);
    assert.deepEqual(r.opens, [], `${k}：不開`);
    assert.ok(!r.log.some((x) => x.startsWith('health:')), `${k}：${r.log.join(' ')}`);
  }
});

test('包 4：讀不到更新前或新版附的腳本版本 → 保守不開，紀錄一行（不拿程式版本代替）', { skip: !win, timeout: 150000 }, async () => {
  for (const [side, want] of [['from', '讀不到更新前附的腳本版本，不開設定頁'], ['to', '讀不到新版附的腳本版本，不開設定頁']]) {
    const L = layout({ versions: ['1.0.0', '1.1.0'] });
    if (side === 'from') scriptRelease(L, '1.1.0', scriptTo('0.15.50'));
    else scriptRelease(L, '1.0.0', SCRIPT_FROM);
    stagedTxn(L);
    const r = await sim(L, `Use-Open
$A = New-Running '1.0.0'
[void]$A.upd.ApplyStagedNow()
$R = @{ results = @($global:S.results); opens = @($global:S.opens); msgs = @($global:S.msgs) }`);
    assert.deepEqual(r.results, ['L101(1.1.0):Committed'], JSON.stringify(r));
    assert.deepEqual(r.opens, [], side);
    assert.deepEqual(r.msgs.filter((m) => m.startsWith('讀不到')), [want], r.msgs.join('\n'));
  }
});

test('包 4：ForSupervisor 的預設實作：測試模式沒注入 OpenBrowser → 只記紀錄、不開瀏覽器；注入 OpenBrowser → 收到 SettingsUrl；git clone（沒有 launch.vbs）→ OpenSettings 不設；ServerHealthy 看 Supervisor 的狀態', { skip: !win, timeout: 150000 }, async () => {
  const d = fs.mkdtempSync(path.join(root, 'os-'));
  const out = path.join(d, 'out.json');
  await ps(`
$sup = New-Object ImtTray.Supervisor('${process.execPath}', '${d}', '${path.join(d, 'l.log')}')
$msgs = New-Object System.Collections.ArrayList
$urls = New-Object System.Collections.ArrayList
# 測試模式（帶了測試來源）、沒注入 OpenBrowser
$t = [ImtTray.UpdateHost]::ForSupervisor($sup, $null, '${path.join(d, 'launch.vbs')}', '${process.execPath}', ' -UpdateTest')
$t.Log = [Action[string]]{ param($m) [void]$msgs.Add($m) }
$t.OpenSettings.Invoke('0.15.50')
# 注入 OpenBrowser（不是測試模式也一樣交給它，不開真的瀏覽器）
$p = [ImtTray.UpdateHost]::ForSupervisor($sup, $null, '${path.join(d, 'launch.vbs')}', '${process.execPath}')
$p.Log = [Action[string]]{ param($m) [void]$msgs.Add($m) }
$p.OpenBrowser = [Action[string]]{ param($u) [void]$urls.Add($u) }
$p.OpenSettings.Invoke('0.15.50')
$g1 = [ImtTray.UpdateHost]::ForSupervisor($sup, $null, $null, '${process.execPath}')
$g2 = [ImtTray.UpdateHost]::ForSupervisor($sup, $null, '', '${process.execPath}', ' -UpdateTest')
$R = @{ tTest = $t.TestMode; pTest = $p.TestMode; msgs = @($msgs); urls = @($urls); g1 = ($null -eq $g1.OpenSettings); g2 = ($null -eq $g2.OpenSettings)
  healthSet = ($null -ne $g1.ServerHealthy); healthNotRunning = $t.ServerHealthy.Invoke(); url = [ImtTray.UpdateHost]::SettingsUrl(9123) }
[IO.File]::WriteAllText('${out}', ($R | ConvertTo-Json -Compress), (New-Object Text.UTF8Encoding $false))`);
  const r = readJson(out);
  assert.equal(r.tTest, true);
  assert.equal(r.pTest, false);
  assert.deepEqual(r.msgs, [
    '測試模式：不開真的瀏覽器（本來要開 http://127.0.0.1:8787/settings#start）',
    '已交給注入的開頁動作：http://127.0.0.1:8787/settings#start',
  ], '伺服器沒啟動過：連接埠是預設的 8787（Snap().Port）');
  assert.deepEqual(r.urls, ['http://127.0.0.1:8787/settings#start']);
  assert.equal(r.g1, true, 'git clone（launcher 是 null）：不設');
  assert.equal(r.g2, true, 'launcher 是空字串：不設');
  assert.equal(r.healthSet, true);
  assert.equal(r.healthNotRunning, false, '伺服器沒在跑 → 沒有回應');
  assert.equal(r.url, 'http://127.0.0.1:9123/settings#start');
});

test('包 4：真的 Supervisor＋ForSupervisor 的預設接線（測試模式、注入 OpenBrowser）：自訂連接埠的更新成功、腳本有變 → 開一次 http://127.0.0.1:<設定的連接埠>/settings#start；腳本沒變 → 不開', { skip: !win, timeout: 300000 }, async () => {
  for (const [toScript, opened] of [['0.15.50', true], ['0.15.49', false]]) {
    const port = await freePort();
    const token = 'tok-open-settings';
    const local = fs.mkdtempSync(path.join(root, 'ro-'));
    const app = path.join(local, 'Yakuru', 'app');
    const data = path.join(local, 'Yakuru', 'data');
    fakeVersion(path.join(app, 'versions', '1.0.0'), '1.0.0', { port, token, userscript: '0.15.49' });
    fakeVersion(path.join(app, 'versions', '1.1.0'), '1.1.0', { port, token, userscript: toScript });
    fs.writeFileSync(path.join(app, 'current.json'), JSON.stringify({ version: '1.0.0', dir: '1.0.0' }));
    fs.writeFileSync(path.join(app, 'launch.vbs'), "' launch\n");
    write(data, 'config.json', JSON.stringify({ port, token }));
    stagedTxn({ base: local, app, data });
    const out = path.join(local, 'out.json');
    await ps(`
$env:LOCALAPPDATA = '${local}'
$paths = [ImtTray.UpdatePaths]::For('${app}', '${data}')
$global:urls = New-Object System.Collections.ArrayList
function New-Real([string]$dir, [int]$procId) {
  $sup = New-Object ImtTray.Supervisor('${process.execPath}', (Join-Path '${app}\\versions' $dir), (Join-Path '${local}' "l-$dir-$procId.log"))
  # 帶 launch.vbs（安裝版的接線）＋測試來源（測試模式）；開瀏覽器換成只記錄
  $h = [ImtTray.UpdateHost]::ForSupervisor($sup, $null, '${path.join(app, 'launch.vbs')}', '${process.execPath}', ' -UpdateTest')
  $h.TestMode = $true
  $h.OpenBrowser = [Action[string]]{ param($u) [void]$global:urls.Add($u) }
  $h.Pid = $procId; $h.HandoffTimeoutMs = 5000; $h.LockWaitMs = 5000; $h.PollMs = 50
  $h.AcquireInstance = [Func[int,bool]]{ param($ms) $true }
  $h.ReleaseInstance = [Action]{ }
  return @{ sup = $sup; host = $h }
}
$global:sups = New-Object System.Collections.ArrayList
$A = New-Real '1.0.0' 1
[void]$global:sups.Add($A.sup)
[void]$A.sup.Start()
$t0 = Get-Date; while ([string]$A.sup.Snap().State -ne 'Running' -and ((Get-Date) - $t0).TotalSeconds -lt 20) { Start-Sleep -Milliseconds 100 }
$global:pidN = 10
$launch = [Action]{
  $cur = Get-Content -Raw (Join-Path '${app}' 'current.json') | ConvertFrom-Json
  $global:pidN++
  $X = New-Real $cur.dir $global:pidN
  [void]$global:sups.Add($X.sup)
  $X.host.LaunchResume = $launch
  $u = New-Object ImtTray.Updater($paths, $cur.dir, $X.host)
  $r = $u.Resume($true, $false)
  [void]$global:res.Add($cur.dir + ':' + [string]$r.Outcome)
}
$global:res = New-Object System.Collections.ArrayList
$A.host.LaunchResume = $launch
$a = (New-Object ImtTray.Updater($paths, '1.0.0', $A.host)).ApplyStagedNow()
$tails = @($global:sups | ForEach-Object { ($_.Snap().Tail -join '|') }) -join '#'
foreach ($s in $global:sups) { $s.Stop() }
[IO.File]::WriteAllText('${out}', (@{ a = [string]$a.Outcome; res = @($global:res); urls = @($global:urls); tails = $tails } | ConvertTo-Json -Compress), (New-Object Text.UTF8Encoding $false))`, { timeoutMs: 240000 });
    const r = readJson(out);
    assert.equal(r.a, 'HandedOff', JSON.stringify(r));
    assert.deepEqual(r.res, ['1.1.0:Committed'], r.tails);
    if (opened) {
      assert.deepEqual(r.urls, [`http://127.0.0.1:${port}/settings#start`], r.tails);
      assert.match(r.tails, /\[更新\] 腳本有新版（0\.15\.49 → 0\.15\.50），開設定頁/);
      assert.match(r.tails, /\[更新\] 已交給注入的開頁動作：/);
    } else {
      assert.deepEqual(r.urls, [], r.tails);
    }
    assert.match(r.tails, /測試模式：沒有指定暫存的開始功能表位置與登錄路徑|找不到 .*register\.ps1/, '同步登記也沒碰真的系統位置');
    assert.equal(exists(path.join(app, 'update.json')), false);
  }
});

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------

test('UpdateText：選單與氣泡提示的文字（成功、失敗已回到舊版、沒能回復＋怎麼辦、git clone 只提示 git pull）', { skip: !win, timeout: 150000 }, async () => {
  const out = path.join(root, 'texts.json');
  await ps(`
$T = [ImtTray.UpdateText]
$o = [ordered]@{
  check = $T::MenuCheck; checking = $T::MenuChecking; updateTo = $T::MenuUpdateTo('1.2.3'); restore = $T::MenuRestore('1.0.0')
  upToDate = $T::UpToDate('1.0.0'); available = $T::Available('1.2.3'); gitAvailable = $T::GitAvailable('1.2.3'); zipAvailable = $T::ZipAvailable('1.2.3')
  committed = $T::Committed('1.2.3'); rolledBack = $T::RolledBack('1.0.0', '新版的伺服器沒有通過健康檢查')
  notRecovered = $T::NotRecovered('停不掉新版的伺服器'); lockBusy = $T::LockBusy; pending = $T::Pending
}
[IO.File]::WriteAllText('${out}', ($o | ConvertTo-Json -Compress), (New-Object Text.UTF8Encoding $false))`);
  const t = readJson(out);
  assert.equal(t.check, '檢查更新');
  assert.equal(t.updateTo, '更新到 1.2.3');
  assert.match(t.available, /有新版 1\.2\.3.*「更新到 1\.2\.3」/);
  assert.match(t.gitAvailable, /有新版 1\.2\.3.*git pull/);
  assert.match(t.committed, /已更新到 1\.2\.3/);
  assert.match(t.rolledBack, /更新失敗，已回到 1\.0\.0/);
  assert.match(t.notRecovered, /更新失敗，而且沒能回復/);
  assert.match(t.notRecovered, /停不掉新版的伺服器/);
  assert.match(t.notRecovered, /看紀錄/, '寫明接下來怎麼辦');
  assert.match(t.lockBusy, /另一個安裝、移除或更新正在進行/);
  assert.match(t.restore, /還原更新前的設定/);
});

test('imt-tray.ps1：單一實例改用 InstanceLock（更新時要從背景執行緒放掉、再拿回來）；收 -ApplyStaged、-ResumeUpdate、測試用的 -UpdateTestSource（只有帶 -UpdateTest 才接受）；選單有「檢查更新」、更新項、還原設定項', () => {
  const ps1 = fs.readFileSync(path.join(IMT, 'tray', 'imt-tray.ps1'), 'utf8');
  const param = /param\(([\s\S]*?)\)\s*\n/.exec(ps1)[1];
  for (const p of ['$ApplyStaged', '$ResumeUpdate', '$UpdateTestSource', '$UpdateTest']) assert.ok(param.includes(p), `param 少了 ${p}`);
  assert.match(ps1, /New-Object ImtTray\.InstanceLock\(\$id\.MutexName\)/);
  assert.doesNotMatch(ps1, /System\.Threading\.Mutex/);
  assert.match(ps1, /New-Object ImtTray\.UpdateController\(/);
  assert.match(ps1, /\[ImtTray\.UpdateText\]::MenuCheck/);
  assert.match(ps1, /\$UpdateTest\b[\s\S]{0,200}\$UpdateTestSource/, '測試來源只有帶測試旗標時才用');
  assert.match(ps1, /BeginStartup\(\[bool\]\$ApplyStaged, \[bool\]\$ResumeUpdate\)/);
  assert.match(ps1, /SignalApply\(\)/, '圖示已經在跑時，-ApplyStaged 通知它套用');
  assert.match(ps1, /'System\.Web\.Extensions', 'System\.IO\.Compression'/);
  assert.doesNotMatch(ps1, /\$env:IMT_UPDATE/i);
  assert.doesNotMatch(fs.readFileSync(CS, 'utf8'), /GetEnvironmentVariable\("IMT_UPDATE/i);
});

test('imt-tray.ps1 讀的 UpdateController 成員都是 ImtTray.cs 宣告過的公開成員', () => {
  const cs = fs.readFileSync(CS, 'utf8');
  const cls = /public class UpdateController\s*\{([\s\S]*?)\n {4}\}\n/.exec(cs);
  assert.ok(cls, '找不到 UpdateController');
  const members = new Set([...cls[1].matchAll(/public\s+(?:static\s+)?[\w.<>[\]]+\s+(\w+)\s*[({;]/g)].map((m) => m[1]));
  const ps1 = fs.readFileSync(path.join(IMT, 'tray', 'imt-tray.ps1'), 'utf8');
  const used = new Set([...ps1.matchAll(/\$upd\.(\w+)/g)].map((m) => m[1]));
  assert.ok(used.size >= 8, [...used].join(','));
  for (const u of used) assert.ok(members.has(u), `imt-tray.ps1 用了 $upd.${u}，UpdateController 沒有這個公開成員`);
});

const bak = (v, stamp) => `config.backup-${v}-${stamp}.json`;
const OLD_BACKUPS = [
  bak('9.9.9', '20190101000000'),
  bak('9.0.0', '20200101000000'),
  bak('8.0.0', '20210101000000'),
  bak('1.0.0', '20220101000000'),
  bak('0.3.0', '20230101000000'),
  bak('0.2.0', '20240101000000'),
  bak('0.1.0', '20250101000000'),
];
const backupLayout = (names) => {
  const L = layout({ versions: ['1.0.0', '1.1.0'] });
  stagedTxn(L);
  for (const n of names) write(L.data, n, '{}');
  return L;
};
const APPLY = `
$A = New-Running '1.0.0'
[void]$A.upd.ApplyStagedNow()
$R = @{ results = @($global:S.results); msgs = @($global:S.msgs) }`;
const thisBackup = (L, known) => listDir(L.data).filter((n) => /^config\.backup-1\.0\.0-\d{14}\.json$/.test(n) && !known.includes(n));

test('設定備份清理：更新成功後只留最近 5 份（照檔名裡的時間、含這次的）；檔名不完全符合的與資料夾不動', { skip: !win, timeout: 150000 }, async () => {
  const L = backupLayout(OLD_BACKUPS);
  const others = [
    'config.backup-x.json',
    `${bak('1.0.0', '20180101000000')}.bak`,
    'config.backup-1.0.0-20180101000000-2.json',
    'Config.Backup-1.0.0-20180102000000.JSON',
  ];
  for (const n of others) write(L.data, n, '{}');
  const folder = bak('1.0.0', '20180103000000');
  write(L.data, `${folder}/inner.txt`, 'keep');
  const r = await sim(L, APPLY);
  assert.deepEqual(r.results, ['L101(1.1.0):Committed'], JSON.stringify(r));
  const mine = thisBackup(L, [...OLD_BACKUPS, ...others, folder]);
  assert.equal(mine.length, 1, listDir(L.data).join(' '));
  assert.deepEqual(listDir(L.data), ['config.json', ...others, folder, ...OLD_BACKUPS.slice(3), ...mine].sort());
  assert.equal(exists(path.join(L.data, folder, 'inner.txt')), true);
  assert.ok(!r.msgs.join('\n').includes('SECRET-TOKEN'));
});

test('設定備份清理：這次交易的備份一定保留，就算其他備份檔名裡的時間比它新', { skip: !win, timeout: 150000 }, async () => {
  const future = [1, 2, 3, 4, 5, 6].map((y) => bak('1.0.0', `209${y}0101000000`));
  const L = backupLayout(future);
  const r = await sim(L, APPLY);
  assert.deepEqual(r.results, ['L101(1.1.0):Committed'], JSON.stringify(r));
  const mine = thisBackup(L, future);
  assert.equal(mine.length, 1, listDir(L.data).join(' '));
  assert.deepEqual(listDir(L.data), ['config.json', ...mine, ...future.slice(2)].sort());
});

test('設定備份清理：某份刪不掉 → 更新照樣成功、其他照刪、紀錄寫檔名', { skip: !win, timeout: 150000 }, async () => {
  const L = backupLayout(OLD_BACKUPS);
  const held = OLD_BACKUPS[0];
  const r = await sim(L, `
$f = New-Object IO.FileStream((Join-Path $paths.DataDir '${held}'), [IO.FileMode]::Open, [IO.FileAccess]::Read, [IO.FileShare]::None)
try {
  $A = New-Running '1.0.0'
  [void]$A.upd.ApplyStagedNow()
} finally { $f.Dispose() }
$R = @{ results = @($global:S.results); msgs = @($global:S.msgs) }`);
  assert.deepEqual(r.results, ['L101(1.1.0):Committed'], JSON.stringify(r));
  const mine = thisBackup(L, OLD_BACKUPS);
  assert.deepEqual(listDir(L.data), ['config.json', held, ...OLD_BACKUPS.slice(3), ...mine].sort());
  const line = r.msgs.filter((m) => m.includes(held));
  assert.equal(line.length, 1, r.msgs.join('\n'));
  assert.ok(!line[0].includes(L.data), line[0]);
});

test('設定備份清理：更新失敗回復時一份都不刪', { skip: !win, timeout: 150000 }, async () => {
  const L = backupLayout(OLD_BACKUPS);
  const r = await sim(L, `$global:S.unhealthy['1.1.0'] = $true\n${APPLY}`);
  assert.deepEqual(r.results, ['L102(1.0.0):RolledBack', 'L101(1.1.0):HandedOff'], JSON.stringify(r));
  const mine = thisBackup(L, OLD_BACKUPS);
  assert.equal(mine.length, 1);
  assert.deepEqual(listDir(L.data), ['config.json', ...OLD_BACKUPS, ...mine].sort());
});
