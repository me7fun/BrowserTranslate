'use strict';
// 系統匣啟動器的核心（tray/ImtTray.cs）：用 Windows PowerShell 的 Add-Type 編譯後直接呼叫。
// 只在 Windows 跑（啟動器只做 Windows）。選單與圖示靠真機截圖驗收。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFile } = require('node:child_process');

const CS = path.join(__dirname, '..', 'tray', 'ImtTray.cs');
const win = process.platform === 'win32';

// 明確傳入的環境：拿掉開發者自己可能設著的 IMT_DATA_DIR 與 IMT_TEST_*（否則 Supervisor 會照資料位置規則去讀真的設定檔）；
// 需要的測試在腳本裡自己設 $env:…
function psEnv() {
  const env = { ...process.env };
  for (const k of Object.keys(env)) if (/^IMT_(DATA_DIR$|TEST_)/i.test(k)) delete env[k];
  return env;
}

function ps(script, timeoutMs = 120000) {
  return new Promise((resolve, reject) => {
    const full = `$ErrorActionPreference = 'Stop'\nAdd-Type -Path '${CS}' -ReferencedAssemblies 'System.Web.Extensions', 'System.IO.Compression'\n${script}`;
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', full], { env: psEnv(), windowsHide: true, timeout: timeoutMs, maxBuffer: 8 * 1024 * 1024 },
      (err, stdout, stderr) => {
        if (err) { reject(new Error(`${err.message}\n${stderr}`)); return; }
        resolve(String(stdout).trim());
      });
  });
}

let root;
test.before(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'yakuru-tray-test-')); });
test.after(() => { fs.rmSync(root, { recursive: true, force: true }); });

test('S4：ps() 不把開發者環境裡的 IMT_DATA_DIR、IMT_TEST_* 帶進 PowerShell（舊的 Supervisor 測試不會去讀真的設定檔、打真的連接埠）', { skip: !win, timeout: 120000 }, async () => {
  const saved = { IMT_DATA_DIR: process.env.IMT_DATA_DIR, IMT_TEST_MODE: process.env.IMT_TEST_MODE, IMT_TEST_CONFIG: process.env.IMT_TEST_CONFIG };
  process.env.IMT_DATA_DIR = 'C:\\dev-data';
  process.env.IMT_TEST_MODE = '1';
  process.env.IMT_TEST_CONFIG = 'C:\\dev-data\\config.json';
  try {
    const out = await ps('"[" + [string]$env:IMT_DATA_DIR + "|" + [string]$env:IMT_TEST_MODE + "|" + [string]$env:IMT_TEST_CONFIG + "]"');
    assert.equal(out, '[||]');
    // 需要的測試自己在腳本裡設（$env:IMT_DATA_DIR = …），照樣生效
    assert.equal(await ps("$env:IMT_DATA_DIR = 'D:\\x'; [string]$env:IMT_DATA_DIR"), 'D:\\x');
  } finally {
    for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  }
});

test('ImtTray.cs 是 UTF-8 BOM、imt-tray.ps1 是 UTF-8 BOM、imt-tray.vbs 只有 ASCII（Windows 的工具用系統字碼頁讀沒有 BOM 的檔）', () => {
  for (const f of ['ImtTray.cs', 'imt-tray.ps1']) {
    const b = fs.readFileSync(path.join(__dirname, '..', 'tray', f));
    assert.deepEqual([...b.subarray(0, 3)], [0xef, 0xbb, 0xbf], f);
  }
  const v = fs.readFileSync(path.join(__dirname, '..', 'tray', 'imt-tray.vbs'));
  assert.ok(v.every((x) => x < 0x80), 'vbs 只能有 ASCII');
});

test('Logic.Compute：五種狀態＋另一個伺服器', { skip: !win, timeout: 120000 }, async () => {
  const out = await ps(`
$c = @(
  [ImtTray.Logic]::Compute($false, $true,  $false, 0, 0, $false),
  [ImtTray.Logic]::Compute($false, $false, $true,  0, 0, $false),
  [ImtTray.Logic]::Compute($false, $true,  $false, 0, 0, $true),
  [ImtTray.Logic]::Compute($true,  $false, $false, 59999, 5, $false),
  [ImtTray.Logic]::Compute($true,  $false, $false, 60000, 0, $false),
  [ImtTray.Logic]::Compute($true,  $false, $true,  99999, 2, $false),
  [ImtTray.Logic]::Compute($true,  $false, $true,  99999, 3, $false)
)
($c | ForEach-Object { [string]$_ }) -join ','`);
  assert.equal(out, 'Stopped,Crashed,External,Starting,Unresponsive,Running,Unresponsive');
});

test('Logic.CanAutoRestart：10 分鐘內最多 3 次', { skip: !win, timeout: 120000 }, async () => {
  const out = await ps(`
$now = Get-Date
$h = New-Object 'System.Collections.Generic.List[datetime]'
$r = @([ImtTray.Logic]::CanAutoRestart($h, $now))
$h.Add($now.AddMinutes(-1)); $h.Add($now.AddMinutes(-2))
$r += [ImtTray.Logic]::CanAutoRestart($h, $now)
$h.Add($now.AddMinutes(-3))
$r += [ImtTray.Logic]::CanAutoRestart($h, $now)
$h.Clear(); $h.Add($now.AddMinutes(-11)); $h.Add($now.AddMinutes(-12)); $h.Add($now.AddMinutes(-13))
$r += [ImtTray.Logic]::CanAutoRestart($h, $now)
($r | ForEach-Object { [string]$_ }) -join ','`);
  assert.equal(out, 'True,True,False,True');
});

// 假伺服器：server.js 讀 IMT_TRAY_CONTROL 與標準輸入的 stop、提供 /api/status（檢查 X-Token）；
// 環境 FAKE_MODE=crash-once：第一次啟動 1.5 秒後以代碼 4 結束（記在 marker 檔），之後正常。instance.js --cleanup 永遠回 0（或照 FAKE_CLEANUP 回）
function makeFakeServer(dir, port, token, { cleanupCode = 0, instance } = {}) {
  fs.mkdirSync(path.join(dir, 'userscript'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'config.json'), JSON.stringify({ port, token }));
  fs.writeFileSync(path.join(dir, 'userscript', 'translate.user.js'), '// ==UserScript==\n// @version      9.8.7\n// ==/UserScript==\n');
  // 兩個假程式都記下自己拿到哪些測試用環境變數（啟動器不可以把它們傳下來）：伺服器印在啟動那一行、清理寫進 cleanup-env.txt
  const testEnv = `Object.keys(process.env).filter((k) => /^IMT_(TEST_|RUN_DIR$)/i.test(k)).map((k) => k.toUpperCase()).sort().join(',') || 'none'`;
  fs.writeFileSync(path.join(dir, 'instance.js'), `require('fs').writeFileSync(__dirname + '/cleanup-env.txt', ${testEnv});\nprocess.stdout.write('{"ok":${cleanupCode === 0}}\\n'); process.exit(${cleanupCode});\n`);
  fs.writeFileSync(path.join(dir, 'server.js'), `
const http = require('http'); const fs = require('fs');
const testEnv = ${testEnv};
const mark = __dirname + '/crashed-once';
if (fs.existsSync(__dirname + '/crash-once') && !fs.existsSync(mark)) { fs.writeFileSync(mark, '1'); console.log('fake: will crash'); setTimeout(() => process.exit(4), 1500); }
const srv = http.createServer((req, res) => {
  if (req.headers['x-token'] !== ${JSON.stringify(token)}) { res.writeHead(401); res.end('{}'); return; }
  res.writeHead(200, { 'content-type': 'application/json' });
  res.end(JSON.stringify({ ok: true, plamo: { state: 'loaded' }, whisper: { state: 'stopped' }${instance === undefined ? '' : `, instance: ${JSON.stringify(instance)}`} }));
}).listen(${port}, '127.0.0.1', () => { console.log('fake: 伺服器已啟動 control=' + process.env.IMT_TRAY_CONTROL + ' env=' + testEnv); console.log('fake: data=' + (process.env.IMT_DATA_DIR ? 'set' : 'none')); });
process.stdin.on('data', (d) => { if (String(d).includes('stop')) { console.log('fake: got stop'); srv.close(); process.exit(0); } });
process.stdin.on('end', () => process.exit(0));
`);
}

function freePort() {
  return new Promise((resolve) => {
    const s = require('node:net').createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => resolve(p)); });
  });
}

// 等狀態（PowerShell 迴圈）：回傳一行 JSON
const waitState = (want, ms = 20000) => `
$t0 = Get-Date
while (((Get-Date) - $t0).TotalMilliseconds -lt ${ms}) { $s = $sup.Snap(); if ([string]$s.State -eq '${want}' -and -not $s.Stopping) { break }; Start-Sleep -Milliseconds 100 }
$s = $sup.Snap()
`;
const dump = `[pscustomobject]@{ state = [string]$s.State; plamo = $s.Plamo; whisper = $s.Whisper; code = $s.LastExitCode; serial = $s.ExitSerial; leftover = $s.Leftover; notice = $s.InstanceNotice; tail = ($s.Tail -join '|') } | ConvertTo-Json -Compress`;

test('Supervisor：啟動中 → 執行中（健康檢查帶通行碼）→ 停止送 stop、已停止；腳本版本從標頭讀', { skip: !win, timeout: 120000 }, async () => {
  const dir = fs.mkdtempSync(path.join(root, 's-'));
  const port = await freePort();
  makeFakeServer(dir, port, 'tok-123');
  const log = path.join(dir, 'logs', 'server.log');
  const out = await ps(`
$sup = New-Object ImtTray.Supervisor('${process.execPath}', '${dir}', '${log}')
$v = $sup.ScriptVersion()
$started = $sup.Start()
$first = [string]$sup.Snap().State
${waitState('Running')}
$run = ${dump}
$sup.Stop()
${waitState('Stopped')}
$stop = ${dump}
"$v;$started;$first;$run;$stop"`);
  const [v, started, first, run, stop] = out.split(';');
  assert.equal(v, '9.8.7');
  assert.equal(started, 'True');
  assert.equal(first, 'Starting');
  const r = JSON.parse(run);
  assert.equal(r.state, 'Running');
  assert.equal(r.plamo, 'loaded');
  assert.equal(r.whisper, 'stopped');
  assert.equal(r.notice, null, '回應沒有 instance 這一欄（舊伺服器）：選單不多那一列');
  assert.match(r.tail, /fake: 伺服器已啟動 control=1/);
  const s = JSON.parse(stop);
  assert.equal(s.state, 'Stopped');
  assert.equal(s.code, 0);
  assert.equal(s.serial, 0, '使用者停止不算異常結束');
  assert.match(s.tail, /fake: got stop/);
  assert.match(fs.readFileSync(log, 'utf8'), /伺服器已啟動/);
});

// 中文字串的比對都在 PowerShell 裡做完、只印 True／False（不靠主控台的字碼頁把中文帶回來）
test('Logic.InstanceNotice：沒有實例才有說明（兩種原因各一句、都叫人重新啟動；沒清乾淨那句還寫重啟後一樣時看紀錄）；實例正常、回應沒有這一欄 → 空', { skip: !win, timeout: 120000 }, async () => {
  const out = await ps(`
$a = [ImtTray.Logic]::InstanceNotice($true, $false, 'CLEANUP_INCOMPLETE')
$b = [ImtTray.Logic]::InstanceNotice($true, $false, 'INSTANCE_FILE')
$c = [ImtTray.Logic]::InstanceNotice($true, $false, $null)
$r = @(
  ($null -eq [ImtTray.Logic]::InstanceNotice($true, $true, $null)),
  ($null -eq [ImtTray.Logic]::InstanceNotice($false, $false, 'CLEANUP_INCOMPLETE')),
  ($a.Contains('沒清乾淨') -and $a.Contains('重新啟動') -and $a.Contains('語音辨識')),
  ($a.Contains('看紀錄')),
  ($b.Contains('執行紀錄檔') -and $b.Contains('重新啟動') -and $b.Contains('語音辨識')),
  ($a -ne $b),
  ($c -eq $b)
)
($r | ForEach-Object { [string]$_ }) -join ','`);
  assert.equal(out, 'True,True,True,True,True,True,True');
});

test('Supervisor：/api/status 的 instance.ok=false → Snapshot 帶說明（照原因代碼）；ok=true → 沒有說明', { skip: !win, timeout: 120000 }, async () => {
  const cases = [
    { instance: { ok: false, reasonCode: 'CLEANUP_INCOMPLETE', reason: 'x' }, want: `[ImtTray.Logic]::InstanceNotice($true, $false, 'CLEANUP_INCOMPLETE')` },
    { instance: { ok: false, reasonCode: 'INSTANCE_FILE', reason: 'x' }, want: `[ImtTray.Logic]::InstanceNotice($true, $false, 'INSTANCE_FILE')` },
    { instance: { ok: true, reasonCode: null, reason: null }, want: '$null' },
  ];
  let script = '$r = @()\n';
  for (const c of cases) {
    const dir = fs.mkdtempSync(path.join(root, 'n-'));
    const port = await freePort();
    makeFakeServer(dir, port, 'tok-n', { instance: c.instance });
    script += `
$sup = New-Object ImtTray.Supervisor('${process.execPath}', '${dir}', '${path.join(dir, 'logs', 'server.log')}')
[void]$sup.Start()
${waitState('Running')}
$want = ${c.want}
$r += ([string]$s.State + ':' + [string]($s.InstanceNotice -eq $want) + ':' + [string]($null -eq $s.InstanceNotice))
$sup.Stop()
${waitState('Stopped')}
`;
  }
  const out = await ps(`${script}\n$r -join ','`);
  assert.equal(out, 'Running:True:False,Running:True:False,Running:True:True');
});

test('imt-tray.ps1 讀的 Snapshot 欄位都是 ImtTray.cs 宣告過的（PowerShell 讀到打錯的屬性名只會安靜拿到空值）', () => {
  const cs = fs.readFileSync(CS, 'utf8');
  const cls = /public class Snapshot\s*\{([\s\S]*?)\n {4}\}/.exec(cs);
  assert.ok(cls, '找不到 Snapshot 類別');
  const fields = new Set([...cls[1].matchAll(/public\s+[\w.<>?[\]]+\s+(\w+)\s*;/g)].map((m) => m[1]));
  assert.ok(fields.has('State') && fields.has('InstanceNotice'), [...fields].join(','));
  const ps1 = fs.readFileSync(path.join(__dirname, '..', 'tray', 'imt-tray.ps1'), 'utf8');
  // $s.Stop() 這類後面接括號的是方法呼叫（背景工作裡 $s 是 Supervisor），不算欄位
  // 另一種讀法是直接接在 $sup.Snap() 後面
  const used = new Set([...ps1.matchAll(/(?:\$s|\.Snap\(\))\.(\w+)(?!\w|\()/g)].map((m) => m[1]));
  assert.ok(used.has('InstanceNotice'), '選單要讀 InstanceNotice');
  assert.ok(used.has('Port'), '要認得 $sup.Snap().Port 這種讀法');
  for (const name of used) assert.ok(fields.has(name), `imt-tray.ps1 讀了 ${name}，Snapshot 沒有這個欄位`);
});

test('Supervisor：連接埠已被別人占用 → 不啟動、狀態是另一個伺服器', { skip: !win, timeout: 120000 }, async () => {
  const dir = fs.mkdtempSync(path.join(root, 's-'));
  const blocker = require('node:net').createServer();
  await new Promise((r) => blocker.listen(0, '127.0.0.1', r));
  const port = blocker.address().port;
  makeFakeServer(dir, port, 't');
  try {
    const out = await ps(`
$sup = New-Object ImtTray.Supervisor('${process.execPath}', '${dir}', '${path.join(dir, 'l.log')}')
$started = $sup.Start()
"$started;" + [string]$sup.Snap().State`);
    assert.equal(out, 'False;External');
  } finally { blocker.close(); }
});

test('Supervisor：異常結束 → 異常結束（代碼）→ 清理通過後自動重啟回到執行中', { skip: !win, timeout: 120000 }, async () => {
  const dir = fs.mkdtempSync(path.join(root, 's-'));
  const port = await freePort();
  makeFakeServer(dir, port, 'tok');
  fs.writeFileSync(path.join(dir, 'crash-once'), '1');
  const out = await ps(`
$sup = New-Object ImtTray.Supervisor('${process.execPath}', '${dir}', '${path.join(dir, 'l.log')}')
[void]$sup.Start()
${waitState('Running')}
$t0 = Get-Date
while (((Get-Date) - $t0).TotalMilliseconds -lt 20000) { $s = $sup.Snap(); if ($s.ExitSerial -ge 1 -and [string]$s.State -eq 'Running') { break }; Start-Sleep -Milliseconds 100 }
$s = $sup.Snap()
$after = ${dump}
$sup.Stop()
$after`);
  const a = JSON.parse(out);
  assert.equal(a.serial, 1);
  assert.equal(a.code, 4);
  assert.equal(a.state, 'Running', a.tail);
  assert.match(a.tail, /自動重啟/);
});

test('Supervisor：啟動伺服器與跑清理時，不把測試用環境變數（IMT_TEST_*、IMT_RUN_DIR）傳下去', { skip: !win, timeout: 120000 }, async () => {
  const dir = fs.mkdtempSync(path.join(root, 's-'));
  const port = await freePort();
  makeFakeServer(dir, port, 'tok');
  fs.writeFileSync(path.join(dir, 'crash-once'), '1');   // 異常結束一次 → 啟動器會跑一次清理再自動重啟
  const out = await ps(`
$env:IMT_TEST_MODE = '1'; $env:IMT_TEST_CONFIG = 'C:\\nowhere\\config.json'; $env:IMT_TEST_CACHE = 'C:\\nowhere\\cache'; $env:IMT_TEST_PORT = '1'; $env:IMT_RUN_DIR = 'C:\\nowhere\\run'
$sup = New-Object ImtTray.Supervisor('${process.execPath}', '${dir}', '${path.join(dir, 'l.log')}')
[void]$sup.Start()
$t0 = Get-Date
while (((Get-Date) - $t0).TotalMilliseconds -lt 40000) {
  $s = $sup.Snap()
  # 伺服器的輸出是非同步讀進來的：等到兩次啟動的那一行都進了紀錄才往下
  if ($s.ExitSerial -ge 1 -and [string]$s.State -eq 'Running' -and @($s.Tail | Where-Object { $_ -like '*fake: *control=*' }).Count -ge 2) { break }
  Start-Sleep -Milliseconds 100
}
$s = $sup.Snap()
$after = ${dump}
$sup.Stop()
$after`);
  const a = JSON.parse(out);
  assert.equal(a.state, 'Running', a.tail);
  const lines = a.tail.split('|').filter((l) => /fake: 伺服器已啟動/.test(l));
  assert.equal(lines.length, 2, a.tail);   // 第一次啟動＋自動重啟
  for (const l of lines) assert.match(l, /control=1 env=none$/);
  assert.equal(fs.readFileSync(path.join(dir, 'cleanup-env.txt'), 'utf8'), 'none');
});

test('Supervisor：異常結束後清理沒通過 → 不自動重啟、狀態留在異常結束並帶殘留說明', { skip: !win, timeout: 120000 }, async () => {
  const dir = fs.mkdtempSync(path.join(root, 's-'));
  const port = await freePort();
  makeFakeServer(dir, port, 'tok', { cleanupCode: 2 });
  fs.writeFileSync(path.join(dir, 'crash-once'), '1');
  const out = await ps(`
$sup = New-Object ImtTray.Supervisor('${process.execPath}', '${dir}', '${path.join(dir, 'l.log')}')
[void]$sup.Start()
$t0 = Get-Date
while (((Get-Date) - $t0).TotalMilliseconds -lt 20000) { $s = $sup.Snap(); if ($s.Leftover) { break }; Start-Sleep -Milliseconds 100 }
Start-Sleep -Milliseconds 500
$s = $sup.Snap()
${dump}`);
  const a = JSON.parse(out);
  assert.equal(a.state, 'Crashed');
  assert.equal(a.code, 4);
  assert.match(a.leftover, /"ok":false/);
});

test('imt-tray.ps1 能被 Windows PowerShell 解析（沒有語法錯誤）', { skip: !win, timeout: 60000 }, async () => {
  const file = path.join(__dirname, '..', 'tray', 'imt-tray.ps1');
  const out = await new Promise((resolve, reject) => {
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
      `$e = $null; [void][System.Management.Automation.Language.Parser]::ParseFile('${file}', [ref]$null, [ref]$e); ($e | ForEach-Object { $_.Message }) -join '|'`],
    { windowsHide: true }, (err, stdout) => (err ? reject(err) : resolve(String(stdout).trim())));
  });
  assert.equal(out, '');
});

test('Supervisor：重新啟動回到執行中（新的 pid）；停止進行中再按一次停止會等它做完才回來', { skip: !win, timeout: 120000 }, async () => {
  const dir = fs.mkdtempSync(path.join(root, 's-'));
  const port = await freePort();
  makeFakeServer(dir, port, 'tok');
  const out = await ps(`
$sup = New-Object ImtTray.Supervisor('${process.execPath}', '${dir}', '${path.join(dir, 'l.log')}')
[void]$sup.Start()
${waitState('Running')}
$sup.Restart()
${waitState('Running')}
$r = [string]$s.State
$bg = [PowerShell]::Create(); [void]$bg.AddScript({ param($x) $x.Stop() }).AddArgument($sup); $h = $bg.BeginInvoke()
$t0 = Get-Date; while (-not $sup.Snap().Stopping -and ((Get-Date) - $t0).TotalSeconds -lt 5) { Start-Sleep -Milliseconds 5 }
$sup.Stop()
$after = [string]$sup.Snap().State
[void]$bg.EndInvoke($h)
"$r;$after;" + (($sup.Snap().Tail | Where-Object { $_ -like '*已啟動伺服器*' }).Count)`);
  const [r, after, starts] = out.split(';');
  assert.equal(r, 'Running');
  assert.equal(after, 'Stopped', '第二次 Stop 回來時已經停好');
  assert.equal(starts, '2');
});

// ---------------------------------------------------------------------------
// 資料位置（plans/imt-lite-dist-stage3.md 3a）：和 data-dir.js 同一條規則、同一張案例表
// ---------------------------------------------------------------------------

const DATA_DIR_CASES = path.join(__dirname, 'fixtures', 'data-dir-cases.json');

test('Logic.ResolveDataDir：共用案例表（test/fixtures/data-dir-cases.json）每一筆都和 data-dir.js 得到同樣的 dir 與 source', { skip: !win, timeout: 120000 }, async () => {
  const { cases } = JSON.parse(fs.readFileSync(DATA_DIR_CASES, 'utf8'));
  const out = await ps(`
$cases = (Get-Content -Raw -Encoding UTF8 '${DATA_DIR_CASES}' | ConvertFrom-Json).cases
$r = @()
foreach ($c in $cases) {
  $src = $null
  $dir = [ImtTray.Logic]::ResolveDataDir($c.programDir, $c.envDataDir, [bool]$c.releaseExists, $c.localAppData, [ref]$src)
  $r += [pscustomobject]@{ dir = $dir; source = $src }
}
ConvertTo-Json -InputObject @($r) -Compress`);
  const got = JSON.parse(out);
  assert.equal(got.length, cases.length);
  const { resolveDataDir } = require('../data-dir');
  cases.forEach((c, i) => {
    assert.deepEqual(got[i], c.expect, `C#：${c.name}`);
    assert.deepEqual(resolveDataDir(c), got[i], `兩份實作一致：${c.name}`);
  });
});

test('U3：案例表裡被接受、含 . 或 .. 段的 IMT_DATA_DIR，Node（path.win32.resolve）與 .NET（Path.GetFullPath）解析成同一個路徑', { skip: !win, timeout: 120000 }, async () => {
  const { cases } = JSON.parse(fs.readFileSync(DATA_DIR_CASES, 'utf8'));
  const dotted = cases.filter((c) => c.expect.source === 'env' && c.envDataDir.split(/[\\/]/).some((s) => s === '.' || s === '..'));
  assert.ok(dotted.length >= 2, '案例表要有含 . 與 .. 段且被接受的列');
  const list = path.join(root, 'dotted.json');
  fs.writeFileSync(list, JSON.stringify(dotted.map((c) => c.envDataDir)));
  const out = await ps(`
$items = Get-Content -Raw -Encoding UTF8 '${list}' | ConvertFrom-Json
ConvertTo-Json -InputObject @($items | ForEach-Object { [System.IO.Path]::GetFullPath($_) }) -Compress`);
  assert.deepEqual(JSON.parse(out), dotted.map((c) => path.win32.resolve(c.envDataDir)));
});

test('S5：Logic.EnvDataDirRejected 和 data-dir.js 的 envDataDirRejected 對案例表每一筆結果相同', { skip: !win, timeout: 120000 }, async () => {
  const { cases } = JSON.parse(fs.readFileSync(DATA_DIR_CASES, 'utf8'));
  const out = await ps(`
$cases = (Get-Content -Raw -Encoding UTF8 '${DATA_DIR_CASES}' | ConvertFrom-Json).cases
(@($cases | ForEach-Object { [string][ImtTray.Logic]::EnvDataDirRejected($_.envDataDir) })) -join ','`);
  const { envDataDirRejected } = require('../data-dir');
  assert.deepEqual(out.split(','), cases.map((c) => (c.envRejected === true ? 'True' : 'False')));
  assert.deepEqual(cases.map((c) => envDataDirRejected(c.envDataDir)), cases.map((c) => c.envRejected === true));
});

test('Logic.PortFromConfig：和伺服器一樣只收 1024–65535 的整數，不合用 8787；JSON 的 9000.0、9e3（Decimal／Double）也算整數', { skip: !win, timeout: 120000 }, async () => {
  const out = await ps(`
$js = New-Object System.Web.Script.Serialization.JavaScriptSerializer
$r = @(
  [ImtTray.Logic]::PortFromConfig(9000), [ImtTray.Logic]::PortFromConfig(1024), [ImtTray.Logic]::PortFromConfig(65535),
  [ImtTray.Logic]::PortFromConfig(80), [ImtTray.Logic]::PortFromConfig(70000), [ImtTray.Logic]::PortFromConfig('9000'), [ImtTray.Logic]::PortFromConfig($null),
  [ImtTray.Logic]::PortFromConfig($js.DeserializeObject('{"port":9000.0}')['port']),
  [ImtTray.Logic]::PortFromConfig($js.DeserializeObject('{"port":9e3}')['port']),
  [ImtTray.Logic]::PortFromConfig([long]9001), [ImtTray.Logic]::PortFromConfig([decimal]9002), [ImtTray.Logic]::PortFromConfig([double]9003),
  [ImtTray.Logic]::PortFromConfig($js.DeserializeObject('{"port":9000.5}')['port']), [ImtTray.Logic]::PortFromConfig([double]::NaN), [ImtTray.Logic]::PortFromConfig([double]1e300)
)
$r -join ','`);
  assert.equal(out, '9000,1024,65535,8787,8787,8787,8787,9000,9000,9001,9002,9003,8787,8787,8787');
  // 伺服器那邊同一份 JSON 讀成同一個埠
  assert.equal(JSON.parse('{"port":9000.0}').port, 9000);
  assert.equal(JSON.parse('{"port":9e3}').port, 9000);
});

test('S5：Supervisor：IMT_DATA_DIR 有設但不認 → 紀錄一行警告（帶那個路徑），照下一條規則讀程式目錄的設定', { skip: !win, timeout: 120000 }, async () => {
  const dir = fs.mkdtempSync(path.join(root, 'rej-'));
  const port = await freePort();
  makeFakeServer(dir, port, 'tok-rej');
  const out = await ps(`
$env:IMT_DATA_DIR = 'relative-data'
$sup = New-Object ImtTray.Supervisor('${process.execPath}', '${dir}', '${path.join(dir, 'l.log')}')
[void]$sup.Start()
${waitState('Running')}
$r = ${dump}
$sup.Stop()
$r`);
  const r = JSON.parse(out);
  assert.equal(r.state, 'Running', r.tail);
  assert.match(r.tail, /IMT_DATA_DIR[^|]*relative-data/);
});

// 公開版的配置：程式目錄有 release.json，設定檔在 %LOCALAPPDATA%\Yakuru\data\config.json（自訂連接埠＋通行碼）。
// 程式目錄另放一份「誘餌」config.json（別的連接埠與通行碼）：系統匣讀錯檔的話健康檢查就過不了
test('Supervisor：公開版配置（release.json）→ 從 %LOCALAPPDATA%\\Yakuru\\data 讀到通行碼與自訂連接埠，健康檢查成功', { skip: !win, timeout: 120000 }, async () => {
  const dir = fs.mkdtempSync(path.join(root, 'rel-'));
  const local = fs.mkdtempSync(path.join(root, 'local-'));
  const port = await freePort();
  makeFakeServer(dir, port, 'tok-release');
  fs.writeFileSync(path.join(dir, 'config.json'), JSON.stringify({ port: await freePort(), token: 'decoy-token' }));
  fs.writeFileSync(path.join(dir, 'release.json'), JSON.stringify({ version: '0.15.46' }));
  fs.mkdirSync(path.join(local, 'Yakuru', 'data'), { recursive: true });
  fs.writeFileSync(path.join(local, 'Yakuru', 'data', 'config.json'), JSON.stringify({ port, token: 'tok-release' }));
  const out = await ps(`
$env:LOCALAPPDATA = '${local}'
Remove-Item Env:IMT_DATA_DIR -ErrorAction SilentlyContinue
$sup = New-Object ImtTray.Supervisor('${process.execPath}', '${dir}', '${path.join(dir, 'l.log')}')
[void]$sup.Start()
${waitState('Running')}
$port = $s.Port
$r = ${dump}
$sup.Stop()
"$port;$r"`);
  const [p, json] = [out.slice(0, out.indexOf(';')), out.slice(out.indexOf(';') + 1)];
  const r = JSON.parse(json);
  assert.equal(r.state, 'Running', r.tail);
  assert.equal(Number(p), port, '用的是資料位置裡的自訂連接埠');
});

test('Supervisor：IMT_DATA_DIR → 從那裡讀設定，並把 IMT_DATA_DIR 傳給伺服器（不像測試用變數那樣清掉）', { skip: !win, timeout: 120000 }, async () => {
  const dir = fs.mkdtempSync(path.join(root, 'env-'));
  const data = fs.mkdtempSync(path.join(root, 'data-'));
  const port = await freePort();
  makeFakeServer(dir, port, 'tok-env');
  fs.writeFileSync(path.join(dir, 'config.json'), JSON.stringify({ port: await freePort(), token: 'decoy-token' }));
  fs.writeFileSync(path.join(data, 'config.json'), JSON.stringify({ port, token: 'tok-env' }));
  const out = await ps(`
$env:IMT_DATA_DIR = '${data}'
$sup = New-Object ImtTray.Supervisor('${process.execPath}', '${dir}', '${path.join(dir, 'l.log')}')
[void]$sup.Start()
$t0 = Get-Date
while (((Get-Date) - $t0).TotalMilliseconds -lt 20000) { $s = $sup.Snap(); if ([string]$s.State -eq 'Running' -and @($s.Tail | Where-Object { $_ -like 'fake: data=*' }).Count -ge 1) { break }; Start-Sleep -Milliseconds 100 }
$s = $sup.Snap()
$r = ${dump}
$sup.Stop()
$r`);
  const r = JSON.parse(out);
  assert.equal(r.state, 'Running', r.tail);
  assert.match(r.tail, /fake: data=set/);
});

test('Supervisor：開發環境（沒有 release.json、沒設 IMT_DATA_DIR）照舊讀程式目錄的 config.json，LOCALAPPDATA 裡有設定檔也不看', { skip: !win, timeout: 120000 }, async () => {
  const dir = fs.mkdtempSync(path.join(root, 'dev-'));
  const local = fs.mkdtempSync(path.join(root, 'local-'));
  const port = await freePort();
  makeFakeServer(dir, port, 'tok-dev');
  fs.mkdirSync(path.join(local, 'Yakuru', 'data'), { recursive: true });
  fs.writeFileSync(path.join(local, 'Yakuru', 'data', 'config.json'), JSON.stringify({ port: await freePort(), token: 'decoy-token' }));
  const out = await ps(`
$env:LOCALAPPDATA = '${local}'
Remove-Item Env:IMT_DATA_DIR -ErrorAction SilentlyContinue
$sup = New-Object ImtTray.Supervisor('${process.execPath}', '${dir}', '${path.join(dir, 'l.log')}')
[void]$sup.Start()
${waitState('Running')}
$r = ${dump}
$sup.Stop()
$r`);
  const r = JSON.parse(out);
  assert.equal(r.state, 'Running', r.tail);
  assert.match(r.tail, /fake: data=none/);
});

// ---------------------------------------------------------------------------
// 公開版的啟動器身分與 node 的找法（plans/imt-lite-dist-stage3.md 3b）。
// git clone 的用法（直接跑 tray\imt-tray.vbs）每一個字串都要和改之前一樣
// ---------------------------------------------------------------------------

// 改之前 imt-tray.ps1 自己算的雜湊（ServerDir 轉小寫、UTF-8、SHA1 的前 6 個位元組）
const OLD_HASH_PS = (dirVar) => `-join ([System.Security.Cryptography.SHA1]::Create().ComputeHash([Text.Encoding]::UTF8.GetBytes(${dirVar}.ToLowerInvariant()))[0..5] | ForEach-Object { $_.ToString('x2') })`;

test('Logic.DirHash：和改之前 imt-tray.ps1 算的雜湊一樣（含中文與大小寫不同的路徑）', { skip: !win, timeout: 120000 }, async () => {
  const out = await ps(`
$dirs = @('C:\\Work\\yakuru', 'c:\\work\\YAKURU', ('D:\\' + [char]0x6E2C + [char]0x8A66 + '\\yakuru'))
(@($dirs | ForEach-Object { $d = $_; [string](([ImtTray.Logic]::DirHash($d)) -eq (${OLD_HASH_PS('$d')})) + ':' + [ImtTray.Logic]::DirHash($d).Length })) -join ','`);
  assert.equal(out, 'True:12,True:12,True:12');
});

test('Logic.Identity：git clone（沒有 release.json）的 mutex、紀錄檔名、開機啟動的名稱與指令都和改之前一樣', { skip: !win, timeout: 120000 }, async () => {
  const out = await ps(`
$dir = 'C:\\Work\\Some Dir\\yakuru'
$vbs = 'C:\\Work\\Some Dir\\yakuru\\tray\\imt-tray.vbs'
$hash = ${OLD_HASH_PS('$dir')}
$id = [ImtTray.Logic]::Identity($dir, $false, $vbs, 'C:\\x\\launch.vbs')
@(
  [string]($id.Release -eq $false),
  [string]($id.MutexName -eq "Local\\yakuru-tray-$hash"),
  [string]($id.LogFileName -eq "server-$hash.log"),
  [string]($id.RunName -eq "yakuru-tray-$hash"),
  [string]($id.RunCommand -eq ('wscript.exe "' + $vbs + '" "' + $dir + '"'))
) -join ','`);
  assert.equal(out, 'True,True,True,True,True');
});

test('Logic.Identity：公開版（有 release.json）用固定的 mutex 與紀錄檔名（不跟版本資料夾變），開機啟動指向 launch.vbs；沒有 launch.vbs 時退回啟動器自己的 vbs', { skip: !win, timeout: 120000 }, async () => {
  const out = await ps(`
$a = [ImtTray.Logic]::Identity('C:\\L\\Yakuru\\app\\versions\\0.15.46', $true, 'C:\\L\\Yakuru\\app\\versions\\0.15.46\\tray\\imt-tray.vbs', 'C:\\L\\Yakuru\\app\\launch.vbs')
$b = [ImtTray.Logic]::Identity('C:\\L\\Yakuru\\app\\versions\\0.15.47', $true, 'C:\\L\\Yakuru\\app\\versions\\0.15.47\\tray\\imt-tray.vbs', 'C:\\L\\Yakuru\\app\\launch.vbs')
$c = [ImtTray.Logic]::Identity('C:\\Z\\yakuru-0.15.46', $true, 'C:\\Z\\yakuru-0.15.46\\tray\\imt-tray.vbs', $null)
@($a.Release, $a.MutexName, $a.LogFileName, $a.RunName, $a.RunCommand,
  ($a.MutexName -eq $b.MutexName -and $a.LogFileName -eq $b.LogFileName -and $a.RunName -eq $b.RunName -and $a.RunCommand -eq $b.RunCommand),
  $c.MutexName, $c.RunName, $c.RunCommand) -join '|'`);
  assert.equal(out, [
    'True', 'Local\\yakuru-tray-release', 'server-release.log', 'yakuru-tray', 'wscript.exe "C:\\L\\Yakuru\\app\\launch.vbs"',
    'True',
    'Local\\yakuru-tray-release', 'yakuru-tray', 'wscript.exe "C:\\Z\\yakuru-0.15.46\\tray\\imt-tray.vbs" "C:\\Z\\yakuru-0.15.46"',
  ].join('|'));
});

test('Logic.PickNode：參數指定而且檔案存在 → 用它；沒指定或檔案不在 → PATH 上的；都沒有 → 空', { skip: !win, timeout: 120000 }, async () => {
  const out = await ps(`
@(
  [ImtTray.Logic]::PickNode('C:\\app\\node\\node.exe', $true, 'C:\\p\\node.exe'),
  [ImtTray.Logic]::PickNode('C:\\app\\node\\node.exe', $false, 'C:\\p\\node.exe'),
  [ImtTray.Logic]::PickNode('', $false, 'C:\\p\\node.exe'),
  [ImtTray.Logic]::PickNode($null, $false, 'C:\\p\\node.exe'),
  [string]($null -eq [ImtTray.Logic]::PickNode($null, $false, $null)),
  [string]($null -eq [ImtTray.Logic]::PickNode('C:\\gone\\node.exe', $false, ''))
) -join '|'`);
  assert.equal(out, 'C:\\app\\node\\node.exe|C:\\p\\node.exe|C:\\p\\node.exe|C:\\p\\node.exe|True|True');
});

test('imt-tray.ps1：單一實例（mutex）、紀錄檔名、開機啟動都改用 Logic.Identity；node 用 Logic.PickNode（參數 -Node → PATH）；收 -Node、-Launcher 與 3d 的 -ApplyStaged、-ResumeUpdate', () => {
  const ps1 = fs.readFileSync(path.join(__dirname, '..', 'tray', 'imt-tray.ps1'), 'utf8');
  const param = /param\(([\s\S]*?)\)\s*\n/.exec(ps1)[1];
  for (const p of ['$ServerDir', '$Node', '$Launcher', '$ApplyStaged', '$ResumeUpdate']) assert.ok(param.includes(p), `param 少了 ${p}`);
  assert.match(ps1, /\[ImtTray\.Logic\]::Identity\(/);
  assert.match(ps1, /\[ImtTray\.Logic\]::PickNode\(/);
  assert.match(ps1, /New-Object ImtTray\.InstanceLock\(\$id\.MutexName\)/);
  assert.match(ps1, /\$id\.LogFileName/);
  assert.match(ps1, /\$id\.RunName/);
  assert.match(ps1, /\$id\.RunCommand/);
  assert.doesNotMatch(ps1, /\$hash/, '雜湊只在 Logic.DirHash 算一次');
  // Add-Type 要在用到 [ImtTray.Logic] 之前
  assert.ok(ps1.indexOf("Add-Type -Path (Join-Path $PSScriptRoot 'ImtTray.cs')") < ps1.indexOf('[ImtTray.Logic]::Identity('));
});

// imt-tray.vbs 的參數組法：IMT_LAUNCH_DRYRUN=1 時只印出要執行的指令（cscript 印到標準輸出）
function cscript(vbs, args, extraEnv = {}) {
  const env = { ...psEnv(), IMT_LAUNCH_DRYRUN: '1', ...extraEnv };
  return new Promise((resolve, reject) => {
    execFile('cscript.exe', ['//nologo', vbs, ...args], { env, windowsHide: true, timeout: 30000 }, (err, stdout, stderr) => {
      if (err) { reject(new Error(`${err.message}\n${stdout}\n${stderr}`)); return; }
      resolve(String(stdout).trim());
    });
  });
}

test('imt-tray.vbs：沒有參數、只有資料夾（git clone 與舊的開機啟動項）的指令和改之前一樣；公開版多帶的 -Node、-Launcher 與其他開關原樣往下傳（路徑加引號）', { skip: !win, timeout: 60000 }, async () => {
  const vbs = path.join(__dirname, '..', 'tray', 'imt-tray.vbs');
  const trayDir = path.dirname(vbs);
  const base = `powershell.exe -NoProfile -STA -ExecutionPolicy Bypass -WindowStyle Hidden -File "${trayDir}\\imt-tray.ps1"`;
  assert.equal(await cscript(vbs, []), base);
  assert.equal(await cscript(vbs, ['C:\\Some Dir\\yakuru']), `${base} -ServerDir "C:\\Some Dir\\yakuru"`);
  assert.equal(await cscript(vbs, ['C:\\A\\versions\\1.0.0', '-Node', 'C:\\A b\\node\\node.exe', '-Launcher', 'C:\\A\\launch.vbs', '-ApplyStaged']),
    `${base} -ServerDir "C:\\A\\versions\\1.0.0" -Node "C:\\A b\\node\\node.exe" -Launcher "C:\\A\\launch.vbs" -ApplyStaged`);
});

// ---------------------------------------------------------------------------
// 程式版本與腳本版本脫鉤（plans/imt-lite-version-split.md 包 3）：Supervisor.AppVersion() 只看 release.json／package.json 的 version，
// 不退回腳本的 @version；規則和伺服器的 readCurrentVersion() 相同（release.json 是檔案就是公開版，無效回 null、不改讀 package.json）
// ---------------------------------------------------------------------------

const REAL_SCRIPT = fs.readFileSync(path.join(__dirname, '..', 'userscript', 'translate.user.js'), 'utf8');
const REAL_SCRIPT_VERSION = /^const VERSION = '([^']+)';$/m.exec(REAL_SCRIPT)[1];
const userscript = (v) => `// ==UserScript==\n// @name         Yakuru\n// @version      ${v}\n// ==/UserScript==\nconst VERSION = '${v}';\n`;

test('包 3：Supervisor.AppVersion()：公開版讀 release.json、git clone 讀 package.json，都不受腳本 @version 影響；release.json 在但壞掉／缺 version／格式不對 → null（不改讀合法的 package.json）；ScriptVersion() 照舊讀 @version', { skip: !win, timeout: 120000 }, async () => {
  const cases = {
    gitOk: { pkg: '{"name":"yakuru","version":"1.0.0"}', script: '9.9.9', want: '1.0.0' },
    gitBom: { pkg: '\ufeff{"version":"1.2.0"}', script: '9.9.9', want: '1.2.0' },
    gitNoPkg: { script: '9.9.9', want: null },
    gitNoVer: { pkg: '{"name":"yakuru"}', script: '9.9.9', want: null },
    gitShort: { pkg: '{"version":"1.2"}', script: '9.9.9', want: null },
    gitBeta: { pkg: '{"version":"1.2.3-beta"}', script: '9.9.9', want: null },
    gitNumber: { pkg: '{"version":1}', script: '9.9.9', want: null },
    relOk: { rel: '{"schema":1,"version":"1.1.0","scriptVersion":"0.9.0"}', pkg: '{"version":"2.0.0"}', script: '0.9.0', want: '1.1.0' },
    relBroken: { rel: '{not json', pkg: '{"version":"2.0.0"}', script: '0.9.0', want: null },
    relNoVer: { rel: '{"schema":1,"updater":1}', pkg: '{"version":"2.0.0"}', script: '0.9.0', want: null },
    relBadVer: { rel: '{"version":"1.2"}', pkg: '{"version":"2.0.0"}', script: '0.9.0', want: null },
    relIsDir: { relDir: true, pkg: '{"version":"2.0.0"}', script: '0.9.0', want: '2.0.0' },
    // 真的腳本檔：標頭有 @name:xx 與很長的 @icon／@icon64 兩行，ScriptVersion() 仍讀到 @version
    realScript: { pkg: '{"version":"1.0.0"}', raw: REAL_SCRIPT, script: REAL_SCRIPT_VERSION, want: '1.0.0' },
  };
  const dirs = {};
  for (const [k, c] of Object.entries(cases)) {
    const d = fs.mkdtempSync(path.join(root, `av-${k}-`));
    fs.mkdirSync(path.join(d, 'userscript'), { recursive: true });
    fs.writeFileSync(path.join(d, 'userscript', 'translate.user.js'), c.raw != null ? c.raw : userscript(c.script));
    if (c.pkg != null) fs.writeFileSync(path.join(d, 'package.json'), c.pkg);
    if (c.rel != null) fs.writeFileSync(path.join(d, 'release.json'), c.rel);
    if (c.relDir) fs.mkdirSync(path.join(d, 'release.json'));
    dirs[k] = d;
  }
  const out = await ps(`
$r = [ordered]@{}
${Object.entries(dirs).map(([k, d]) => `$sup = New-Object ImtTray.Supervisor('${process.execPath}', '${d}', '${path.join(d, 'logs', 'l.log')}'); $r['${k}'] = @{ app = $sup.AppVersion(); script = $sup.ScriptVersion() }`).join('\n')}
$r | ConvertTo-Json -Compress`);
  const got = JSON.parse(out);
  for (const [k, c] of Object.entries(cases)) {
    assert.equal(got[k].app, c.want, `${k}：AppVersion`);
    assert.equal(got[k].script, c.script, `${k}：ScriptVersion 照舊讀 @version`);
  }
});

test('包 3：imt-tray.ps1 取 $sup.AppVersion() 當程式版本傳給 UpdateController（不再傳腳本版本）；選單執行中那一行實際算出「程式 x.y.z・腳本 a.b.c」（各自有值才列）', { skip: !win, timeout: 120000 }, async () => {
  const ps1 = fs.readFileSync(path.join(__dirname, '..', 'tray', 'imt-tray.ps1'), 'utf8');
  assert.match(ps1, /\$appVersion = \$sup\.AppVersion\(\)/);
  assert.match(ps1, /\$scriptVersion = \$sup\.ScriptVersion\(\)/);
  assert.match(ps1, /New-Object ImtTray\.UpdateController\(\$sup, \$inst, \$launcherPath, \$nodeExe, \$releaseExists, \$appVersion, \$testSource\)/);
  // 把 ps1 裡執行中那一段（switch 的 'Running' 區塊）原樣拿出來跑
  const block = /\n {4}'Running' \{\n([\s\S]*?)\n {4}\}\n/.exec(ps1);
  assert.ok(block, '找不到 Update-Ui 的 Running 區塊');
  const modelText = /^\$modelText = .*$/m.exec(ps1);
  assert.ok(modelText, '找不到 $modelText');
  const file = path.join(root, 'menu-line.json');
  await ps(`
${modelText[0]}
function Get-Detail($appVersion, $scriptVersion, $s) {
${block[1]}
  return $detail
}
$r = @(
  (Get-Detail '0.15.50' '0.15.49' ([pscustomobject]@{ Plamo = 'loaded'; Whisper = 'stopped' })),
  (Get-Detail $null '0.15.49' ([pscustomobject]@{ Plamo = $null; Whisper = $null })),
  (Get-Detail '0.15.50' $null ([pscustomobject]@{ Plamo = 'loading'; Whisper = $null }))
)
[IO.File]::WriteAllText('${file}', (ConvertTo-Json -InputObject $r -Compress), (New-Object Text.UTF8Encoding $false))`);
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), [
    '程式 0.15.50・腳本 0.15.49・PLaMo 已載入・語音辨識 未載入',
    '腳本 0.15.49',
    '程式 0.15.50・PLaMo 載入中',
  ]);
});
