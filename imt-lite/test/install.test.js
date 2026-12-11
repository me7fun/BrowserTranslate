'use strict';
// 安裝、移除腳本與固定入口（plans/imt-lite-dist-stage3.md 3b）：install.ps1、uninstall.ps1、launch.vbs。
// 一律在暫存資料夾裡做：LOCALAPPDATA 指到暫存資料夾（安裝根目錄＝%LOCALAPPDATA%\imt-lite）、捷徑放暫存資料夾（-StartMenuDir）、
// 移除時的開機啟動項讀一個不存在的登錄路徑（-RunKey）、不帶 -Autostart、一律 -NoStart；不下載任何東西
// （PATH 上有夠新的 node 就不下載；拿掉 PATH 的測試一定帶 -NodeZip 本機假檔）。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const http = require('node:http');
const net = require('node:net');
const { execFile } = require('node:child_process');

const win = process.platform === 'win32';
const IMT = path.join(__dirname, '..');
const INSTALL = path.join(IMT, 'install.ps1');
const UNINSTALL = path.join(IMT, 'uninstall.ps1');
const LAUNCH = path.join(IMT, 'launch.vbs');
const DATA_DIR_CASES = path.join(__dirname, 'fixtures', 'data-dir-cases.json');
const FAKE_RUNKEY = 'HKCU:\\Software\\imt-lite-test-does-not-exist-3b';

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
test.after(() => { fs.rmSync(root, { recursive: true, force: true }); });

function write(base, rel, content) {
  const p = path.join(base, ...rel.split('/'));
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, content);
}

// 假的 Release（解開 zip 後的資料夾）：真的 install.ps1／uninstall.ps1／launch.vbs＋幾個假檔＋release.json
function fakeRelease(version = '1.2.3', { omit } = {}) {
  const dir = fs.mkdtempSync(path.join(root, 'rel-'));
  fs.copyFileSync(INSTALL, path.join(dir, 'install.ps1'));
  fs.copyFileSync(UNINSTALL, path.join(dir, 'uninstall.ps1'));
  fs.copyFileSync(LAUNCH, path.join(dir, 'launch.vbs'));
  write(dir, 'server.js', '// fake server\n');
  write(dir, 'tray/imt-tray.vbs', "' fake\n");
  write(dir, 'prompts/a-v1.md', '# a\n'.repeat(50));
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
  if (omit) fs.rmSync(path.join(dir, ...omit.split('/')));
  return { dir, files };
}

function newLocal() {
  const local = fs.mkdtempSync(path.join(root, 'local-'));
  const sm = fs.mkdtempSync(path.join(root, 'sm-'));
  return { local, sm, app: path.join(local, 'imt-lite', 'app') };
}

function install(relDir, { local, sm }, args = [], envExtra = {}) {
  return run('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', path.join(relDir, 'install.ps1'),
    '-NoStart', '-StartMenuDir', sm, ...args], { env: baseEnv({ LOCALAPPDATA: local, ...envExtra }) });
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

// ---------------------------------------------------------------------------
// 檔案格式
// ---------------------------------------------------------------------------

test('install.ps1、uninstall.ps1 是 UTF-8 BOM（Windows PowerShell 5.1 用系統字碼頁讀沒有 BOM 的檔）、launch.vbs 只有 ASCII', () => {
  for (const f of [INSTALL, UNINSTALL]) assert.deepEqual([...fs.readFileSync(f).subarray(0, 3)], [0xef, 0xbb, 0xbf], f);
  assert.ok(fs.readFileSync(LAUNCH).every((x) => x < 0x80), 'launch.vbs 只能有 ASCII');
});

test('install.ps1、uninstall.ps1 能被 Windows PowerShell 解析', { skip: !win, timeout: 60000 }, async () => {
  for (const file of [INSTALL, UNINSTALL]) {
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

test('第一次安裝：版本資料夾＝版本號、檔案清單完整、寫 launch.vbs 與 current.json、開始功能表捷徑指向 launch.vbs；不留暫存', { skip: !win, timeout: 180000 }, async () => {
  const { dir, files } = fakeRelease('1.2.3');
  const L = newLocal();
  const r = await install(dir, L);
  assert.equal(r.code, 0, r.stdout + r.stderr);
  assertInstalled(L.app, '1.2.3', '1.2.3', files);
  const lnk = path.join(L.sm, 'imt-lite.lnk');
  assert.ok(fs.existsSync(lnk), '捷徑');
  const info = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
    `$l = (New-Object -ComObject WScript.Shell).CreateShortcut('${lnk}'); $l.TargetPath + '|' + $l.Arguments`]);
  const [target, argsLine] = info.stdout.trim().split('|');
  assert.match(target, /\\wscript\.exe$/i);
  assert.equal(argsLine, `"${path.join(L.app, 'launch.vbs')}"`);
  assert.equal(fs.existsSync(path.join(L.app, 'node')), false, 'PATH 上有夠新的 node：不下載');
  assert.equal(fs.existsSync(path.join(L.local, 'imt-lite', 'data')), false, '沒帶 -ImportFrom 不建 data');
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
$code = Invoke-Install -SourceDir '${dir}' ${noStart ? '-NoStart' : ''} -StartMenuDir '${L.sm}' -StartStaged { param($launch, $noStart) $global:calls += ('start:' + $launch + ':' + $noStart) }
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
  return run('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', UNINSTALL,
    '-StartMenuDir', L.sm, '-RunKey', FAKE_RUNKEY, ...args], { env: baseEnv({ LOCALAPPDATA: L.local }) });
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
  assert.equal(fs.existsSync(path.join(L.sm, 'imt-lite.lnk')), false, '捷徑刪掉');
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
  const p = startPaused(UNINSTALL, `Invoke-Uninstall -Components remove -Data remove -StartMenuDir '${L.sm}' -RunKey '${FAKE_RUNKEY}'`, 'app-cleared', baseEnv({ LOCALAPPDATA: L.local }));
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
  const p = startPaused(path.join(dir, 'install.ps1'), `Invoke-Install -SourceDir '${dir}' -ImportFrom '${old}' -NoStart -StartMenuDir '${L.sm}'`, 'installed', baseEnv({ LOCALAPPDATA: L.local }));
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
  assert.ok(fs.existsSync(path.join(L.sm, 'imt-lite.lnk')));
});

// 整支 sha 計算的健全性（避免測試自己算錯而誤判）
test('測試輔助：Get-FileHash 與 Node 的 sha256 一致', { skip: !win, timeout: 60000 }, async () => {
  const f = path.join(root, 'h.bin');
  fs.writeFileSync(f, 'abc');
  const out = await lib(INSTALL, `[string](Test-FileSha256 '${f}' '${crypto.createHash('sha256').update('abc').digest('hex')}') + ',' + [string](Test-FileSha256 '${f}' ('0' * 64))`);
  assert.equal(out, 'True,False');
});
