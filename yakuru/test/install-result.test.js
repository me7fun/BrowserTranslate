'use strict';
// plans/yakuru-rename.md 包 3：setup.exe 與移除視窗共用的結果檔（install.ps1／uninstall.ps1／uninstall-entry.ps1 的 -ResultFile）、
// 移除視窗（uninstall-entry.ps1 -Gui）、移除視窗的入口 uninstall.vbs、「最後一步」頁。
// 隔離方式和 install.test.js 相同：LOCALAPPDATA 指到暫存資料夾、捷徑放暫存資料夾（-StartMenuDir）、開機啟動項讀不存在的登錄路徑（-RunKey）、
// 解除安裝登記寫到 HKCU:\Software\yakuru-test-<隨機>\…（-UninstallKey；測試結束整個刪掉）、一律 -NoStart、不下載。
// 「最後一步」頁：測試一律不開瀏覽器——直接執行腳本的測試都是不能互動（輸入被導向、-NonInteractive），auto 不開；
// 要看「會開」的一律注入 OpenUrl 替身、TEMP 指到暫存資料夾。移除視窗一律注入 Ui 替身，不跳出真的視窗。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFile, execFileSync } = require('node:child_process');

const win = process.platform === 'win32';
const IMT = path.join(__dirname, '..');
const SRC = (f) => path.join(IMT, f);
const FAKE_RUNKEY = 'HKCU:\\Software\\yakuru-test-does-not-exist-3b';
const KEY_ROOT_NAME = `yakuru-test-${crypto.randomBytes(6).toString('hex')}`;
const KEY_ROOT = `HKCU:\\Software\\${KEY_ROOT_NAME}`;
const SYS = process.env.SystemRoot || 'C:\\Windows';
const MENU_REMOVE = '移除 Yakuru.lnk';
const OPTIONAL = ['python', 'whisper-venv', 'plamo', 'models', 'components', 'downloads'];

function baseEnv(extra = {}) {
  const env = { ...process.env };
  for (const k of Object.keys(env)) if (/^IMT_/i.test(k)) delete env[k];
  return { ...env, ...extra };
}

function run(file, args, opts = {}) {
  return new Promise((resolve) => {
    execFile(file, args, { env: opts.env || baseEnv(), windowsHide: true, timeout: opts.timeout || 150000, maxBuffer: 8 * 1024 * 1024 }, (err, stdout, stderr) => {
      resolve({ code: err ? (typeof err.code === 'number' ? err.code : -1) : 0, stdout: String(stdout), stderr: String(stderr) });
    });
  });
}

// 點來源載入腳本的函式後執行 script，回標準輸出的最後一行
async function lib(file, script, env) {
  const full = `$ErrorActionPreference = 'Stop'\n[Console]::OutputEncoding = [Text.Encoding]::UTF8\n. '${file}'\n${script}`;
  const r = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', full], { env });
  if (r.code !== 0) throw new Error(`exit ${r.code}\n${r.stdout}\n${r.stderr}`);
  return r.stdout.trim().split(/\r?\n/).pop();
}

let root;
test.before(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'yakuru-result-test-')); });
test.after(() => {
  fs.rmSync(root, { recursive: true, force: true });
  try { execFileSync('reg.exe', ['delete', `HKCU\\Software\\${KEY_ROOT_NAME}`, '/f'], { stdio: 'ignore', windowsHide: true }); } catch { /* 沒有建過 */ }
});

function write(base, rel, content) {
  const p = path.join(base, ...rel.split('/'));
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, content);
}

// 假的 Release：真的安裝與移除腳本（含 uninstall.vbs，vbs: false 時不放）＋幾個假檔＋release.json
function fakeRelease(version = '1.2.3', { vbs = true, omit } = {}) {
  const dir = fs.mkdtempSync(path.join(root, 'rel-'));
  const files = ['install.ps1', 'uninstall.ps1', 'launch.vbs', 'register.ps1', 'uninstall-entry.ps1', 'uninstall.cmd'];
  if (vbs) files.push('uninstall.vbs');
  for (const f of files) fs.copyFileSync(SRC(f), path.join(dir, f));
  write(dir, 'server.js', '// fake server\n');
  write(dir, 'tray/imt-tray.vbs', "' fake\n");
  write(dir, 'assets/yakuru.ico', fs.readFileSync(SRC('assets/yakuru.ico')));
  const list = [];
  const walk = (d, pre) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const rel = pre ? `${pre}/${e.name}` : e.name;
      if (e.isDirectory()) walk(path.join(d, e.name), rel);
      else list.push({ path: rel, size: fs.statSync(path.join(d, e.name)).size });
    }
  };
  walk(dir, '');
  fs.writeFileSync(path.join(dir, 'release.json'), JSON.stringify({ schema: 1, version, updater: 1, files: list }, null, 2));
  if (omit) fs.rmSync(path.join(dir, ...omit.split('/')));
  return dir;
}

function newLocal() {
  const local = fs.mkdtempSync(path.join(root, 'local-'));
  const sm = fs.mkdtempSync(path.join(root, 'sm-'));
  const tmp = fs.mkdtempSync(path.join(root, 'tmp-'));
  return { local, sm, tmp, app: path.join(local, 'Yakuru', 'app'), key: `${KEY_ROOT}\\${path.basename(local)}\\Yakuru`, rf: path.join(tmp, 'result.json') };
}

const envFor = (L, extra = {}) => baseEnv({ LOCALAPPDATA: L.local, TEMP: L.tmp, TMP: L.tmp, ...extra });

function install(dir, L, args = [], envExtra = {}) {
  assert.ok(L.key.startsWith(KEY_ROOT + '\\'), L.key);
  return run('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', path.join(dir, 'install.ps1'),
    '-NoStart', '-StartMenuDir', L.sm, '-UninstallKey', L.key, ...args], { env: envFor(L, envExtra) });
}

function uninstallArgs(L) { assert.ok(L.key.startsWith(KEY_ROOT + '\\'), L.key); return ['-StartMenuDir', L.sm, '-RunKey', FAKE_RUNKEY, '-UninstallKey', L.key]; }

function uninstall(L, args = [], file = SRC('uninstall.ps1')) {
  return run('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', file, ...uninstallArgs(L), ...args], { env: envFor(L) });
}

// 結果檔：UTF-8 沒有 BOM、一個 JSON 物件；同資料夾不留暫存檔
function readResult(p) {
  const buf = fs.readFileSync(p);
  assert.notDeepEqual([...buf.subarray(0, 3)], [0xef, 0xbb, 0xbf], '沒有 BOM');
  assert.deepEqual(fs.readdirSync(path.dirname(p)).filter((n) => n.includes('.tmp-')), [], '不留暫存檔');
  return JSON.parse(buf.toString('utf8'));
}

async function ps(script, env) {
  const r = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `$ErrorActionPreference = 'Stop'\n[Console]::OutputEncoding = [Text.Encoding]::UTF8\n${script}`], { env });
  if (r.code !== 0) throw new Error(`exit ${r.code}\n${r.stdout}\n${r.stderr}`);
  return r.stdout.trim().split(/\r?\n/).pop();
}

async function lnkInfo(p) {
  if (!fs.existsSync(p)) return null;
  return JSON.parse(await ps(`$l = (New-Object -ComObject WScript.Shell).CreateShortcut('${p}')
[pscustomobject]@{ target = $l.TargetPath; args = $l.Arguments; workdir = $l.WorkingDirectory } | ConvertTo-Json -Compress`));
}

async function makeLnk(p, target, args) {
  fs.mkdirSync(path.dirname(p), { recursive: true });
  await ps(`$l = (New-Object -ComObject WScript.Shell).CreateShortcut('${p}'); $l.TargetPath = '${target}'; $l.Arguments = '${args}'; $l.Save(); 'ok'`);
}

async function regGet(key) {
  assert.ok(key.startsWith(KEY_ROOT + '\\'), key);
  const out = await ps(`if (-not (Test-Path -LiteralPath '${key}')) { 'null' } else {
  $o = [ordered]@{}; $p = Get-ItemProperty -LiteralPath '${key}'
  foreach ($n in @((Get-Item -LiteralPath '${key}').Property)) { $o[$n] = $p.$n }
  [pscustomobject]$o | ConvertTo-Json -Compress }`);
  return JSON.parse(out);
}

// 別人的登記（InstallLocation 指向別處）：安裝時登記衝突、不覆寫 → Say-Warn
function seedForeignRegistration(key) {
  const k = key.replace(/^HKCU:\\/, 'HKCU\\');
  execFileSync('reg.exe', ['add', k, '/v', 'DisplayName', '/d', 'someone else', '/f'], { stdio: 'ignore', windowsHide: true });
  execFileSync('reg.exe', ['add', k, '/v', 'InstallLocation', '/d', 'C:\\Somewhere\\Else\\app', '/f'], { stdio: 'ignore', windowsHide: true });
}

function seedOptional(L) {
  const r = path.join(L.local, 'Yakuru');
  for (const d of OPTIONAL) write(r, `${d}/x.txt`, d);
  write(r, 'data/config.json', '{"token":"t"}');
  return r;
}

// ---------------------------------------------------------------------------
// 檔案格式
// ---------------------------------------------------------------------------

test('uninstall.vbs 只有 ASCII（wscript 用系統字碼頁讀）；installer/yakuru.iss 存在、帶 Uninstallable=no、CreateAppDir=no、PrivilegesRequired=lowest 與測試掛鉤 IMT_SETUP_TEST_ARGS', () => {
  assert.ok(fs.readFileSync(SRC('uninstall.vbs')).every((x) => x < 0x80), 'uninstall.vbs 只能有 ASCII');
  const iss = fs.readFileSync(SRC('installer/yakuru.iss'), 'utf8');
  for (const re of [/^Uninstallable=no$/m, /^CreateAppDir=no$/m, /^PrivilegesRequired=lowest$/m, /^SetupArchitecture=x64$/m, /ChineseTraditional\.isl/, /GetEnv\('IMT_SETUP_TEST_ARGS'\)/, /-ResultFile/, /SW_HIDE/]) assert.match(iss, re);
  assert.doesNotMatch(iss, /^\[(Icons|Registry|Run|UninstallRun)\]/m, '不用 Inno 自己的捷徑、登記、執行段');
  // 最後一頁的四種結果文字（plans/yakuru-rename.md），staged 不寫「更新完成」
  for (const s of ['安裝完成，設定頁已經打開。', '新版已經交給右下角的 Yakuru 圖示，接下來由它更新；完成或失敗都會在右下角通知。', '新版已經準備好，下次開啟 Yakuru 圖示時會套用。', '沒有拿到安裝結果']) assert.ok(iss.includes(s), s);
  assert.ok(!iss.includes('更新完成'), '不可以寫「更新完成」');
});

test('install.ps1、uninstall.ps1、uninstall-entry.ps1 仍是 UTF-8 BOM、LF、能被 Windows PowerShell 解析', { skip: !win, timeout: 60000 }, async () => {
  for (const f of ['install.ps1', 'uninstall.ps1', 'uninstall-entry.ps1', 'register.ps1']) {
    const b = fs.readFileSync(SRC(f));
    assert.deepEqual([...b.subarray(0, 3)], [0xef, 0xbb, 0xbf], f);
    assert.ok(!b.includes(0x0d), `${f} 用 LF`);
    const r = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
      `$e = $null; [void][System.Management.Automation.Language.Parser]::ParseFile('${SRC(f)}', [ref]$null, [ref]$e); ($e | ForEach-Object { $_.Message }) -join '|'`]);
    assert.equal(r.stdout.trim(), '', f);
  }
});

// ---------------------------------------------------------------------------
// 安裝的結果檔（install.ps1 -ResultFile）
// ---------------------------------------------------------------------------

test('安裝結果檔：第一次安裝（-NoStart）＝installed、settingsOpened false、warnings 空、error null；旁邊的 .txt 一行一項；結束代碼照舊 0', { skip: !win, timeout: 180000 }, async () => {
  const dir = fakeRelease();
  const L = newLocal();
  const r = await install(dir, L, ['-ResultFile', L.rf]);
  assert.equal(r.code, 0, r.stdout + r.stderr);
  assert.deepEqual(readResult(L.rf), { outcome: 'installed', warnings: [], error: null, settingsOpened: false });
  assert.equal(fs.readFileSync(`${L.rf}.txt`, 'utf8'), 'outcome=installed\nsettingsOpened=0\n');
  assert.ok(fs.existsSync(path.join(L.app, 'current.json')));
});

test('安裝結果檔：已經裝過再裝＝staged（不是 installed）；叫系統匣套用時出錯＝stagedNoTray，warnings 有那一句', { skip: !win, timeout: 240000 }, async () => {
  const L = newLocal();
  assert.equal((await install(fakeRelease('1.2.3'), L)).code, 0);
  const r = await install(fakeRelease('1.2.4'), L, ['-ResultFile', L.rf]);
  assert.equal(r.code, 0, r.stdout + r.stderr);
  assert.deepEqual(readResult(L.rf), { outcome: 'staged', warnings: [], error: null, settingsOpened: false });
  assert.match(fs.readFileSync(`${L.rf}.txt`, 'utf8'), /^outcome=staged\n/);

  const dir = fakeRelease('1.2.5');
  const rf2 = path.join(L.tmp, 'r2.json');
  const out = await lib(path.join(dir, 'install.ps1'), `
$c = Invoke-Install -SourceDir '${dir}' -NoStart -StartMenuDir '${L.sm}' -UninstallKey '${L.key}' -StartStaged { throw 'tray boom' }
Write-InstallResult '${rf2}' ([int]@($c)[-1])
[string]@($c)[-1]`, envFor(L));
  assert.equal(out, '0', '結束代碼照舊 0');
  const j = readResult(rf2);
  assert.equal(j.outcome, 'stagedNoTray');
  assert.equal(j.error, null);
  assert.equal(j.warnings.length, 1);
  assert.match(j.warnings[0], /叫 Yakuru 圖示套用時出錯.*tray boom/);
  assert.match(fs.readFileSync(`${rf2}.txt`, 'utf8'), /^outcome=stagedNoTray\nsettingsOpened=0\nwarning=叫 Yakuru 圖示套用時出錯/);
});

test('安裝結果檔：失敗＝failed＋error（來源不完整、拿不到更新鎖、目前的版本不支援直接更新）；結束代碼照舊 1／2／3', { skip: !win, timeout: 240000 }, async () => {
  const L1 = newLocal();
  const r1 = await install(fakeRelease('1.2.3', { omit: 'server.js' }), L1, ['-ResultFile', L1.rf]);
  assert.equal(r1.code, 1, r1.stdout);
  const j1 = readResult(L1.rf);
  assert.equal(j1.outcome, 'failed');
  assert.match(j1.error, /不完整/);
  assert.match(fs.readFileSync(`${L1.rf}.txt`, 'utf8'), /^outcome=failed\nsettingsOpened=0\nerror=.*不完整/);

  const L2 = newLocal();
  fs.mkdirSync(L2.app, { recursive: true });
  const fd = fs.openSync(path.join(L2.app, 'update.lock'), 'w');
  try {
    const r2 = await install(fakeRelease(), L2, ['-ResultFile', L2.rf]);
    assert.equal(r2.code, 2, r2.stdout);
    assert.deepEqual(readResult(L2.rf), { outcome: 'failed', warnings: [], error: '另一個 Yakuru 的安裝、移除或更新正在進行，請等它結束再試一次。', settingsOpened: false });
  } finally { fs.closeSync(fd); }

  const L3 = newLocal();
  write(L3.app, 'current.json', '{"version":"1.2.3","dir":"1.2.3"}');
  write(L3.app, 'versions/1.2.3/release.json', JSON.stringify({ schema: 1, version: '1.2.3', files: [] }));
  const r3 = await install(fakeRelease('1.2.4'), L3, ['-ResultFile', L3.rf]);
  assert.equal(r3.code, 3, r3.stdout);
  const j3 = readResult(L3.rf);
  assert.equal(j3.outcome, 'failed');
  assert.match(j3.error, /不支援直接更新/);
});

test('安裝結果檔：Say-Warn 的訊息沒有 IMT_FROM_CMD 也照順序進 warnings（結束代碼仍是 0）；帶 IMT_FROM_CMD=1 時結束代碼 10、warnings 一樣；登記沒做好的警告附上 register.ps1 印的原因、主控台照舊', { skip: !win, timeout: 240000 }, async () => {
  const dir = fakeRelease();
  for (const [extra, want] of [[{}, 0], [{ IMT_FROM_CMD: '1' }, 10]]) {
    const L = newLocal();
    seedForeignRegistration(L.key);
    const r = await install(dir, L, ['-ResultFile', L.rf], extra);
    assert.equal(r.code, want, JSON.stringify(extra) + r.stdout);
    const j = readResult(L.rf);
    assert.equal(j.outcome, 'installed');
    assert.equal(j.warnings.length, 1, JSON.stringify(j));
    assert.match(j.warnings[0], /登記沒有全部做好/);
    // 結果檔的警告自己看得懂：不寫「見上面的訊息」（setup.exe 的畫面上沒有上面），改接 register.ps1 印的原因；做好了的那幾行不收
    assert.doesNotMatch(j.warnings[0], /見上面/);
    assert.match(j.warnings[0], /登記時的訊息：已經有另一個同名的項目（登記的名稱「someone else」、安裝位置「C:\\Somewhere\\Else\\app」，不是這個安裝），不覆寫：/);
    assert.doesNotMatch(j.warnings[0], /已建立|已放好|登記沒有全部完成/);
    // 主控台印的照舊
    assert.ok(r.stdout.includes('開始功能表的捷徑或「設定 → 應用程式」的登記沒有全部做好（見上面的訊息）；Yakuru 本身已經裝好。'), r.stdout);
    assert.ok(r.stdout.includes('已建立開始功能表的捷徑：'), 'register.ps1 印的行照樣印出來');
    assert.equal(j.error, null);
    assert.match(fs.readFileSync(`${L.rf}.txt`, 'utf8'), /\nwarning=開始功能表的捷徑或「設定 → 應用程式」的登記沒有全部做好/);
  }
});

test('Start-Installed 等到伺服器、打開設定頁 → settingsOpened true；等不到 → false 並記一條 warning（替身：不啟動、不開瀏覽器）', { skip: !win, timeout: 60000 }, async () => {
  const d = fs.mkdtempSync(path.join(root, 'data-'));
  const http = require('node:http');
  const token = 'tok-123';
  const srv = http.createServer((req, res) => { res.statusCode = req.headers['x-token'] === token ? 200 : 401; res.end('{}'); });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const port = srv.address().port;
  try {
    fs.writeFileSync(path.join(d, 'config.json'), JSON.stringify({ port, token }));
    const out = await lib(SRC('install.ps1'), `$script:InstallOutcome = 'installed'
Start-Installed -Paths ([pscustomobject]@{ Launch = 'x' }) -DataDir '${d}' -StartTray { } -OpenUrl { } -MaxWaitSec 5
$r = Get-InstallResult 0
[string]$r.settingsOpened + '|' + @($r.warnings).Count`);
    assert.equal(out, 'True|0');
    fs.writeFileSync(path.join(d, 'config.json'), JSON.stringify({ port, token: 'wrong' }));
    const out2 = await lib(SRC('install.ps1'), `$script:InstallOutcome = 'installed'
Start-Installed -Paths ([pscustomobject]@{ Launch = 'x' }) -DataDir '${d}' -StartTray { } -OpenUrl { throw 'should not open' } -MaxWaitSec 2
$r = Get-InstallResult 0
[string]$r.settingsOpened + '|' + @($r.warnings).Count + '|' + $r.outcome`);
    assert.equal(out2, 'False|1|installed');
  } finally { srv.close(); }
});

test('ConvertTo-ResultLines：值裡的換行換成空白；warning 照順序；error 只在有值時出現', { skip: !win, timeout: 60000 }, async () => {
  const out = await lib(SRC('install.ps1'), `$t = ConvertTo-ResultLines ([ordered]@{ outcome = 'failed'; warnings = @("a\`r\`nb", 'c'); error = "x\`ny"; settingsOpened = $true })
$t2 = ConvertTo-ResultLines ([ordered]@{ outcome = 'staged'; warnings = @(); error = $null; settingsOpened = $false })
($t + '#' + $t2) -replace "\`n", '|'`);
  assert.equal(out, 'outcome=failed|settingsOpened=1|warning=a b|warning=c|error=x y|#outcome=staged|settingsOpened=0|');
});

// ---------------------------------------------------------------------------
// 移除的結果檔（uninstall.ps1 -ResultFile）與「最後一步」頁
// ---------------------------------------------------------------------------

test('移除結果檔：removed（warnings 空）；有不是這個安裝的舊捷徑 → removed＋warnings；拿不到更新鎖 → locked（結束代碼 2）；直接執行（不能互動）不開「最後一步」頁', { skip: !win, timeout: 300000 }, async () => {
  const dir = fakeRelease();
  const L1 = newLocal();
  assert.equal((await install(dir, L1)).code, 0);
  const u1 = await uninstall(L1, ['-Components', 'keep', '-Data', 'keep', '-ResultFile', L1.rf]);
  assert.equal(u1.code, 0, u1.stdout + u1.stderr);
  assert.deepEqual(readResult(L1.rf), { outcome: 'removed', warnings: [], error: null });
  assert.equal(fs.existsSync(path.join(L1.tmp, 'yakuru-removed.html')), false, '測試（不能互動）不開最後一步頁');

  const L2 = newLocal();
  assert.equal((await install(dir, L2)).code, 0);
  await makeLnk(path.join(L2.sm, 'Yakuru.lnk'), `${SYS}\\System32\\notepad.exe`, '"C:\\Somewhere\\Else\\launch.vbs"');
  const u2 = await uninstall(L2, ['-Components', 'keep', '-Data', 'keep', '-ResultFile', L2.rf]);
  assert.equal(u2.code, 0, u2.stdout);
  const j2 = readResult(L2.rf);
  assert.equal(j2.outcome, 'removed');
  assert.equal(j2.warnings.length, 1);
  assert.match(j2.warnings[0], /捷徑不是指向這個安裝/);

  const L3 = newLocal();
  assert.equal((await install(dir, L3)).code, 0);
  const fd = fs.openSync(path.join(L3.app, 'update.lock'), 'r+');
  try {
    const u3 = await uninstall(L3, ['-Components', 'keep', '-Data', 'keep', '-ResultFile', L3.rf]);
    assert.equal(u3.code, 2, u3.stdout);
    const j3 = readResult(L3.rf);
    assert.equal(j3.outcome, 'locked');
    assert.deepEqual(j3.warnings, []);
  } finally { fs.closeSync(fd); }
  assert.ok(fs.existsSync(path.join(L3.app, 'current.json')), 'locked：什麼都沒刪');
});

test('移除結果檔：有東西刪不掉 → failed，error 列出刪不掉的位置（結束代碼 1）；Complete-Uninstall 不開最後一步頁', { skip: !win, timeout: 180000 }, async () => {
  const L = newLocal();
  assert.equal((await install(fakeRelease(), L)).code, 0);
  const held = path.join(L.app, 'versions', '1.2.3', 'server.js');
  const out = await lib(SRC('uninstall.ps1'), `$h = [IO.File]::Open('${held}', 'Open', 'Read', 'None')
try { $c = Invoke-Uninstall -Components keep -Data keep -StartMenuDir '${L.sm}' -RunKey '${FAKE_RUNKEY}' -UninstallKey '${L.key}' } finally { $h.Dispose() }
$global:opened = 0
$o = Complete-Uninstall -Code ([int]@($c)[-1]) -ResultFile '${L.rf}' -FinalPage show -OpenUrl { $global:opened++ }
[string]@($c)[-1] + '|' + $o + '|' + $global:opened`, envFor(L));
  assert.equal(out, '1|False|0');
  const j = readResult(L.rf);
  assert.equal(j.outcome, 'failed');
  assert.match(j.error, /刪不掉/);
  assert.ok(j.error.includes(path.join(L.app, 'versions')), j.error);
});

test('「最後一步」頁：只有 removed 才開——show 一定開、skip 不開、auto 只在能互動時開；failed（1）／locked（2）都不開', { skip: !win, timeout: 60000 }, async () => {
  const out = await lib(SRC('uninstall.ps1'), `$r = @()
foreach ($code in 0, 1, 2) { foreach ($m in 'show', 'skip', 'auto') { foreach ($ask in $true, $false) {
  $r += ('{0}{1}{2}={3}' -f $code, $m, [int]$ask, [int](Test-ShowRemovedPage $code $m { $ask }.GetNewClosure()))
} } }
$r -join ','`);
  const got = Object.fromEntries(out.split(',').map((s) => s.split('=')));
  for (const [k, v] of Object.entries(got)) {
    const want = k === '0show1' || k === '0show0' || k === '0auto1' ? '1' : '0';
    assert.equal(v, want, k);
  }
  assert.equal(Object.keys(got).length, 18);
});

test('「最後一步」頁：Complete-Uninstall（removed、show）寫 %TEMP%\\yakuru-removed.html 再用注入的 OpenUrl 開它；內容是繁體中文說明、紫色標題、不引用外部資源', { skip: !win, timeout: 60000 }, async () => {
  const L = newLocal();
  const out = await lib(SRC('uninstall.ps1'), `$global:urls = @()
$o = Complete-Uninstall -Code 0 -ResultFile '${L.rf}' -FinalPage show -OpenUrl { param($u) $global:urls += $u }
[string]$o + '|' + ($global:urls -join ';')`, envFor(L));
  const page = path.join(L.tmp, 'yakuru-removed.html');
  assert.equal(out, `True|${page}`);
  assert.equal(readResult(L.rf).outcome, 'removed');
  const html = fs.readFileSync(page, 'utf8');
  for (const s of ['Yakuru 已經移除——還剩最後一步', 'Tampermonkey', '管理面板', '垃圾桶', '不刪的話，腳本會留在瀏覽器裡但連不到伺服器，不會有作用', '#7c3aed', 'lang="zh-Hant"', 'charset="utf-8"']) assert.ok(html.includes(s), s);
  assert.doesNotMatch(html, /(src|href)\s*=|@import|url\(/i, '不引用任何外部資源');
  // removed 但 auto 而不能互動、或 skip → 不寫也不開
  const L2 = newLocal();
  const out2 = await lib(SRC('uninstall.ps1'), `$global:n = 0
$a = Complete-Uninstall -Code 0 -FinalPage auto -CanAsk { $false } -OpenUrl { $global:n++ }
$b = Complete-Uninstall -Code 0 -FinalPage skip -CanAsk { $true } -OpenUrl { $global:n++ }
[string]$a + '|' + $b + '|' + $global:n`, envFor(L2));
  assert.equal(out2, 'False|False|0');
  assert.equal(fs.existsSync(path.join(L2.tmp, 'yakuru-removed.html')), false);
});

// ---------------------------------------------------------------------------
// 固定入口（uninstall-entry.ps1）：結果檔、-Yes 不開最後一步頁
// ---------------------------------------------------------------------------

// 假的目標 uninstall.ps1（參數和真的一樣、不認得的參數會報錯）：記下收到的具名參數（排序後）；有 ResultFile 時寫 removed、沒有時不寫；結束代碼 0
const RECORD_TARGET = `[CmdletBinding()]
param([string]$Components, [string]$Data, [string]$StartMenuDir, [string]$RunKey, [string]$UninstallKey, [string]$ResultFile, [string]$FinalPage)
$o = $PSBoundParameters
(@($o.Keys) | Sort-Object | ForEach-Object { $_ + '=' + $o[$_] }) -join ';' | Set-Content -Encoding UTF8 -LiteralPath (Join-Path $PSScriptRoot 'called.txt')
if ($ResultFile -and -not $env:NO_RESULT) { '{"outcome":"removed","warnings":[],"error":null}' | Set-Content -Encoding ASCII -LiteralPath $ResultFile }
exit 0
`;
// 舊版的目標（包 3 以前的參數，但不認得的參數會報錯——最嚴格的情形）：不認得 -ResultFile、-FinalPage；結束代碼取環境變數 OLD_CODE（預設 0）
const OLD_TARGET = `[CmdletBinding()]
param([string]$Components, [string]$Data, [string]$StartMenuDir, [string]$RunKey, [string]$UninstallKey)
$o = $PSBoundParameters
(@($o.Keys) | Sort-Object | ForEach-Object { $_ + '=' + $o[$_] }) -join ';' | Set-Content -Encoding UTF8 -LiteralPath (Join-Path $PSScriptRoot 'called.txt')
exit ([int]$(if ($env:OLD_CODE) { $env:OLD_CODE } else { 0 }))
`;

function entryApp(current = '{ "version": "1.2.3", "dir": "1.2.3" }', target = RECORD_TARGET) {
  const L = newLocal();
  fs.mkdirSync(L.app, { recursive: true });
  fs.copyFileSync(SRC('uninstall-entry.ps1'), path.join(L.app, 'uninstall.ps1'));
  if (current !== null) fs.writeFileSync(path.join(L.app, 'current.json'), current);
  write(L.app, 'versions/1.2.3/uninstall.ps1', target);
  return L;
}
const called = (L) => fs.readFileSync(path.join(L.app, 'versions', '1.2.3', 'called.txt'), 'utf8').replace(/^\uFEFF/, '').trim();
const runEntry = (L, args, extra = {}) => run('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', path.join(L.app, 'uninstall.ps1'), ...args], { env: envFor(L, extra) });

test('固定入口：-Yes 時把 -ResultFile 原樣轉交、另外帶 -FinalPage skip（不開最後一步頁）；結果由目標寫；目標沒寫出結果 → 入口寫 failed', { skip: !win, timeout: 120000 }, async () => {
  const L = entryApp();
  const r = await runEntry(L, ['-Yes', '-Components', 'keep', '-ResultFile', L.rf]);
  assert.equal(r.code, 0, r.stdout + r.stderr);
  assert.equal(called(L), `Components=keep;FinalPage=skip;ResultFile=${L.rf}`);
  assert.equal(readResult(L.rf).outcome, 'removed');

  const L2 = entryApp();
  const r2 = await runEntry(L2, ['-Yes', '-ResultFile', L2.rf], { NO_RESULT: '1' });
  assert.equal(r2.code, 0);
  const j2 = readResult(L2.rf);
  assert.equal(j2.outcome, 'failed');
  assert.match(j2.error, /沒有寫出結果/);
});

test('固定入口：不能互動又沒帶 -Yes、回答不移除 → cancelled（結束代碼 0、沒執行目標）；回答 y（沒帶 -Yes）→ 不轉交 FinalPage（目標自己照 auto 判斷）', { skip: !win, timeout: 120000 }, async () => {
  const L = entryApp();
  const r = await runEntry(L, ['-ResultFile', L.rf]);
  assert.equal(r.code, 0);
  assert.deepEqual(readResult(L.rf), { outcome: 'cancelled', warnings: [], error: null });
  assert.equal(fs.existsSync(path.join(L.app, 'versions', '1.2.3', 'called.txt')), false);

  const L2 = entryApp();
  const out = await lib(path.join(L2.app, 'uninstall.ps1'), `$c = Invoke-UninstallEntry -AppDir '${L2.app}' -Forward @{ ResultFile = '${L2.rf}' } -CanAsk { $true } -Ask { 'n' }; [string]$c`, envFor(L2));
  assert.equal(out, '0');
  assert.equal(readResult(L2.rf).outcome, 'cancelled');

  const L3 = entryApp();
  const out3 = await lib(path.join(L3.app, 'uninstall.ps1'), `$c = Invoke-UninstallEntry -AppDir '${L3.app}' -Forward @{ Data = 'keep' } -CanAsk { $true } -Ask { 'y' }; [string]$c`, envFor(L3));
  assert.equal(out3, '0');
  assert.equal(called(L3), 'Data=keep');
});

test('固定入口：找不到目標（current.json 壞掉）→ failed＋說明改用 zip 裡的 uninstall.cmd（結束代碼 1）', { skip: !win, timeout: 120000 }, async () => {
  const L = entryApp('garbage');
  const r = await runEntry(L, ['-Yes', '-ResultFile', L.rf]);
  assert.equal(r.code, 1);
  const j = readResult(L.rf);
  assert.equal(j.outcome, 'failed');
  assert.match(j.error, /uninstall\.cmd/);
});

// ---------------------------------------------------------------------------
// 移除視窗（uninstall-entry.ps1 -Gui）：Ui 替身
// ---------------------------------------------------------------------------

test('-Gui 的選項 → 轉交給 uninstall.ps1 的參數：勾＝remove、不勾＝keep；一定帶結果檔，FinalPage 預設 show；原本的參數照轉', { skip: !win, timeout: 60000 }, async () => {
  const out = await lib(SRC('uninstall-entry.ps1'), `$r = @()
foreach ($c in $true, $false) { foreach ($d in $true, $false) {
  $f = Get-GuiForward @{ StartMenuDir = 'S'; Components = 'ask' } @{ confirmed = $true; components = $c; data = $d } 'R.json'
  $r += (($f.Keys | Sort-Object | ForEach-Object { $_ + '=' + $f[$_] }) -join ';')
} }
$f2 = Get-GuiForward @{} @{ confirmed = $true; components = $false; data = $false } 'R.json' 'skip'
$r += $f2['FinalPage']
$r -join '#'`);
  assert.deepEqual(out.split('#'), [
    'Components=remove;Data=remove;FinalPage=show;ResultFile=R.json;StartMenuDir=S',
    'Components=remove;Data=keep;FinalPage=show;ResultFile=R.json;StartMenuDir=S',
    'Components=keep;Data=remove;FinalPage=show;ResultFile=R.json;StartMenuDir=S',
    'Components=keep;Data=keep;FinalPage=show;ResultFile=R.json;StartMenuDir=S',
    'skip',
  ]);
});

test('-Gui 執行目標的命令列：-NonInteractive、-File 目標、參數照字母排；有空白、結尾反斜線、引號的值都正確加引號', { skip: !win, timeout: 60000 }, async () => {
  const out = await lib(SRC('uninstall-entry.ps1'), `(Get-GuiTargetArguments 'C:\\A B\\uninstall.ps1' @{ StartMenuDir = 'C:\\x y\\'; Data = 'keep'; UninstallKey = 'HKCU:\\Software\\k'; RunKey = 'a"b' })`);
  assert.equal(out, '-NoProfile -NonInteractive -ExecutionPolicy Bypass -File "C:\\A B\\uninstall.ps1" -Data keep -RunKey "a\\"b" -StartMenuDir "C:\\x y\\\\" -UninstallKey HKCU:\\Software\\k');
});

test('-Gui 的結果畫面：removed＝「Yakuru 已經移除。」；locked＝「正在更新或安裝中，請稍後再試」；failed 列出 error 每一行；cancelled 直接關；沒有結果＝「沒有拿到移除結果」＋結束代碼；warnings 逐條列出', { skip: !win, timeout: 60000 }, async () => {
  const out = await lib(SRC('uninstall-entry.ps1'), `$v = @(
  (Get-UninstallResultView ([pscustomobject]@{ outcome = 'removed'; warnings = @(); error = $null }) 0),
  (Get-UninstallResultView ([pscustomobject]@{ outcome = 'removed'; warnings = @('w1', 'w2'); error = $null }) 0),
  (Get-UninstallResultView ([pscustomobject]@{ outcome = 'locked'; warnings = @(); error = 'x' }) 2),
  (Get-UninstallResultView ([pscustomobject]@{ outcome = 'failed'; warnings = @(); error = "e1\`ne2" }) 1),
  (Get-UninstallResultView ([pscustomobject]@{ outcome = 'cancelled'; warnings = @(); error = $null }) 0),
  (Get-UninstallResultView $null 7)
)
($v | ForEach-Object { ([string]$_.closeNow) + ':' + ($_.text -replace "\`r\`n", '/') }) -join '#'`);
  const v = out.split('#');
  assert.equal(v[0], 'False:Yakuru 已經移除。');
  assert.equal(v[1], 'False:Yakuru 已經移除。//另外要注意：/・w1/・w2');
  assert.equal(v[2], 'False:Yakuru 正在更新或安裝中，請稍後再試。');
  assert.equal(v[3], 'False:移除沒有全部完成，下面這些沒有刪掉或出了錯：/・e1/・e2');
  assert.equal(v[4], 'True:');
  assert.match(v[5], /^False:沒有拿到移除結果（結束代碼 7）/);
});

test('-Gui 整段流程（Ui 替身、真的在另一個隱藏的 PowerShell 跑 uninstall.ps1）：勾可選元件、不勾設定 → 可選元件刪掉、data 留著、app\\ 與捷徑都不見；畫面顯示「Yakuru 已經移除。」；結果檔是 removed', { skip: !win, timeout: 240000 }, async () => {
  const L = newLocal();
  assert.equal((await install(fakeRelease(), L)).code, 0);
  const r = seedOptional(L);
  const out = await lib(path.join(L.app, 'uninstall.ps1'), `$global:log = @()
$ui = @{
  Confirm = { $global:log += 'confirm'; @{ confirmed = $true; components = $true; data = $false } }
  Busy = { param($p) $global:log += 'busy'; $p.WaitForExit() }
  Result = { param($v) $global:log += ('result:' + $v.text) }
}
$c = Invoke-UninstallGui -AppDir '${L.app}' -Forward @{ StartMenuDir = '${L.sm}'; RunKey = '${FAKE_RUNKEY}'; UninstallKey = '${L.key}'; ResultFile = '${L.rf}' } -Ui $ui -FinalPage skip
[string]$c + '|' + ($global:log -join ';')`, envFor(L));
  assert.equal(out, '0|confirm;busy;result:Yakuru 已經移除。');
  for (const d of OPTIONAL) assert.equal(fs.existsSync(path.join(r, d)), false, `${d} 刪掉`);
  assert.ok(fs.existsSync(path.join(r, 'data', 'config.json')), 'data 留著');
  assert.equal(fs.existsSync(L.app), false, 'app\\ 不見');
  assert.deepEqual(fs.readdirSync(L.sm), [], '捷徑與資料夾都不見');
  assert.equal(await regGet(L.key), null);
  assert.deepEqual(readResult(L.rf), { outcome: 'removed', warnings: [], error: null });
  assert.equal(fs.existsSync(path.join(L.tmp, 'yakuru-removed.html')), false, 'FinalPage skip：沒開最後一步頁');
  assert.deepEqual(fs.readdirSync(L.tmp).filter((n) => n.startsWith('yakuru-uninstall-')), [], '有給結果檔就不另外建暫存結果檔');
});

test('-Gui 按取消（或關掉視窗）→ 什麼都不刪、不執行目標、結果檔 cancelled、結束代碼 0；拿不到更新鎖 → 畫面顯示「正在更新或安裝中」', { skip: !win, timeout: 240000 }, async () => {
  const L = newLocal();
  assert.equal((await install(fakeRelease(), L)).code, 0);
  const out = await lib(path.join(L.app, 'uninstall.ps1'), `$global:log = @()
$ui = @{ Confirm = { @{ confirmed = $false } }; Busy = { $global:log += 'busy' }; Result = { param($v) $global:log += 'result' } }
$c = Invoke-UninstallGui -AppDir '${L.app}' -Forward @{ ResultFile = '${L.rf}' } -Ui $ui -StartTarget { throw 'should not run' }
[string]$c + '|' + ($global:log -join ';')`, envFor(L));
  assert.equal(out, '0|');
  assert.equal(readResult(L.rf).outcome, 'cancelled');
  assert.ok(fs.existsSync(path.join(L.app, 'current.json')));

  const fd = fs.openSync(path.join(L.app, 'update.lock'), 'r+');
  try {
    const out2 = await lib(path.join(L.app, 'uninstall.ps1'), `$global:log = @()
$ui = @{ Confirm = { @{ confirmed = $true; components = $true; data = $true } }; Busy = { param($p) $p.WaitForExit() }; Result = { param($v) $global:log += $v.text } }
$c = Invoke-UninstallGui -AppDir '${L.app}' -Forward @{ StartMenuDir = '${L.sm}'; RunKey = '${FAKE_RUNKEY}'; UninstallKey = '${L.key}' } -Ui $ui -FinalPage skip
[string]$c + '|' + ($global:log -join ';')`, envFor(L));
    assert.equal(out2, '2|Yakuru 正在更新或安裝中，請稍後再試。');
  } finally { fs.closeSync(fd); }
  assert.ok(fs.existsSync(path.join(L.app, 'current.json')), 'locked：什麼都沒刪');
  assert.deepEqual(fs.readdirSync(L.tmp).filter((n) => n.startsWith('yakuru-uninstall-')), [], '沒給結果檔時用的暫存結果檔用完就刪');
});

test('-Gui 找不到目標（current.json 壞掉）→ 不問確認、直接顯示說明（改用 zip 裡的 uninstall.cmd）、結束代碼 1', { skip: !win, timeout: 60000 }, async () => {
  const L = entryApp('garbage');
  const out = await lib(path.join(L.app, 'uninstall.ps1'), `$global:log = @()
$ui = @{ Confirm = { $global:log += 'confirm'; @{ confirmed = $true } }; Busy = { }; Result = { param($v) $global:log += $v.text } }
$c = Invoke-UninstallGui -AppDir '${L.app}' -Ui $ui
[string]$c + '|' + (($global:log -join ';') -replace "\`r\`n", '/')`, envFor(L));
  assert.match(out, /^1\|Yakuru 的安裝資料不完整.*uninstall\.cmd/);
  assert.ok(!out.includes('confirm'));
});

// ---------------------------------------------------------------------------
// uninstall.vbs、register.ps1 的第三個固定入口檔、捷徑的所有權
// ---------------------------------------------------------------------------

test('uninstall.vbs（IMT_LAUNCH_DRYRUN=1）：隱藏執行同資料夾的 uninstall.ps1 -Gui（完整路徑的 powershell、-STA、-WindowStyle Hidden），其他參數原樣往下傳、值加引號', { skip: !win, timeout: 60000 }, async () => {
  const d = path.join(fs.mkdtempSync(path.join(root, 'vbs-')), 'A B');
  fs.mkdirSync(d);
  fs.copyFileSync(SRC('uninstall.vbs'), path.join(d, 'uninstall.vbs'));
  const r = await run('cscript.exe', ['//nologo', path.join(d, 'uninstall.vbs'), '-StartMenuDir', 'C:\\x y', '-UninstallKey', 'HKCU:\\Software\\k'], { env: baseEnv({ IMT_LAUNCH_DRYRUN: '1' }) });
  assert.equal(r.code, 0, r.stdout + r.stderr);
  assert.equal(r.stdout.trim(), `"${SYS}\\System32\\WindowsPowerShell\\v1.0\\powershell.exe" -NoProfile -STA -ExecutionPolicy Bypass -WindowStyle Hidden -File "${path.join(d, 'uninstall.ps1')}" -Gui -StartMenuDir "C:\\x y" -UninstallKey "HKCU:\\Software\\k"`);
});

test('安裝帶 uninstall.vbs 的版本：register.ps1 放好 app\\uninstall.vbs（和版本資料夾的一樣）；「移除 Yakuru」捷徑與 UninstallString 都是 wscript.exe "<app>\\uninstall.vbs"；app\\uninstall.cmd 也還在', { skip: !win, timeout: 180000 }, async () => {
  const L = newLocal();
  assert.equal((await install(fakeRelease(), L)).code, 0);
  assert.ok(fs.readFileSync(path.join(L.app, 'uninstall.vbs')).equals(fs.readFileSync(SRC('uninstall.vbs'))));
  assert.ok(fs.existsSync(path.join(L.app, 'uninstall.cmd')) && fs.existsSync(path.join(L.app, 'uninstall.ps1')));
  const rm = await lnkInfo(path.join(L.sm, 'Yakuru', MENU_REMOVE));
  assert.equal(rm.target.toLowerCase(), `${SYS}\\System32\\wscript.exe`.toLowerCase());
  assert.equal(rm.args, `"${path.join(L.app, 'uninstall.vbs')}"`);
  assert.equal(rm.workdir, L.local, '工作目錄在 Yakuru 資料夾之外');
  const reg = await regGet(L.key);
  assert.equal(reg.UninstallString, `"${SYS}\\System32\\wscript.exe" "${path.join(L.app, 'uninstall.vbs')}"`);
  assert.equal(reg.QuietUninstallString, undefined, '沒有 QuietUninstallString');
});

test('版本資料夾沒有 uninstall.vbs（改成視窗之前的版本）→ 照舊：捷徑與 UninstallString 用 cmd.exe 執行 app\\uninstall.cmd，不放 app\\uninstall.vbs、結束代碼 0', { skip: !win, timeout: 180000 }, async () => {
  const L = newLocal();
  const r = await install(fakeRelease('1.2.3', { vbs: false }), L, ['-ResultFile', L.rf]);
  assert.equal(r.code, 0, r.stdout);
  assert.deepEqual(readResult(L.rf).warnings, [], '不算登記失敗');
  assert.equal(fs.existsSync(path.join(L.app, 'uninstall.vbs')), false);
  const rm = await lnkInfo(path.join(L.sm, 'Yakuru', MENU_REMOVE));
  assert.match(rm.target, /\\cmd\.exe$/i);
  assert.equal(rm.args, `/d /s /c ""${path.join(L.app, 'uninstall.cmd')}""`);
  assert.equal((await regGet(L.key)).UninstallString, `"${SYS}\\System32\\cmd.exe" /d /s /c ""${path.join(L.app, 'uninstall.cmd')}""`);
});

test('改成視窗之前做的移除捷徑（指向 app\\uninstall.cmd）算這個安裝的：新版的 register.ps1 換成 uninstall.vbs 的捷徑（不當成別人的、結束代碼 0）', { skip: !win, timeout: 180000 }, async () => {
  const L = newLocal();
  assert.equal((await install(fakeRelease('1.2.3', { vbs: false }), L)).code, 0);
  const vdir = path.join(L.app, 'versions', '1.2.3');
  fs.copyFileSync(SRC('uninstall.vbs'), path.join(vdir, 'uninstall.vbs'));
  const r = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', path.join(vdir, 'register.ps1'),
    '-AppDir', L.app, '-VersionDir', '1.2.3', '-Version', '1.2.3', '-StartMenuDir', L.sm, '-UninstallKey', L.key], { env: envFor(L) });
  assert.equal(r.code, 0, r.stdout);
  const rm = await lnkInfo(path.join(L.sm, 'Yakuru', MENU_REMOVE));
  assert.equal(rm.args, `"${path.join(L.app, 'uninstall.vbs')}"`);
  assert.match((await regGet(L.key)).UninstallString, /wscript\.exe" ".*\\uninstall\.vbs"$/);
});

test('用新捷徑（uninstall.vbs）登記後移除：「移除 Yakuru」捷徑、資料夾、app\\uninstall.vbs、登記都刪掉（不會被判成別人的、沒有警告）；指向 app\\uninstall.cmd 的舊捷徑也一樣刪掉', { skip: !win, timeout: 240000 }, async () => {
  const L = newLocal();
  assert.equal((await install(fakeRelease(), L)).code, 0);
  const u = await uninstall(L, ['-Components', 'keep', '-Data', 'keep', '-ResultFile', L.rf]);
  assert.equal(u.code, 0, u.stdout);
  assert.deepEqual(readResult(L.rf), { outcome: 'removed', warnings: [], error: null });
  assert.deepEqual(fs.readdirSync(L.sm), [], '捷徑與 Yakuru 資料夾都刪掉');
  assert.equal(fs.existsSync(path.join(L.local, 'Yakuru')), false, 'app\\（含 uninstall.vbs）整個不見');
  assert.equal(await regGet(L.key), null);

  const L2 = newLocal();
  assert.equal((await install(fakeRelease(), L2)).code, 0);
  const lnk = path.join(L2.sm, 'Yakuru', MENU_REMOVE);
  fs.rmSync(lnk);
  await makeLnk(lnk, `${SYS}\\System32\\cmd.exe`, `/d /s /c ""${path.join(L2.app, 'uninstall.cmd')}""`);
  const u2 = await uninstall(L2, ['-Components', 'keep', '-Data', 'keep', '-ResultFile', L2.rf]);
  assert.equal(u2.code, 0, u2.stdout);
  assert.deepEqual(readResult(L2.rf).warnings, []);
  assert.deepEqual(fs.readdirSync(L2.sm), []);
});

// ---------------------------------------------------------------------------
// 不認得的參數：四支腳本都在綁參數時就報錯（[CmdletBinding()]），什麼都不建；新舊版本的入口與目標互相呼叫不會因此報錯
// ---------------------------------------------------------------------------

const BOGUS = /Bogus/;

test('install.ps1 帶不認得的參數 → 結束代碼非 0、畫面寫出是哪個參數；暫存的 LOCALAPPDATA、開始功能表、測試機碼、結果檔都沒有東西', { skip: !win, timeout: 120000 }, async () => {
  const L = newLocal();
  const r = await install(fakeRelease(), L, ['-ResultFile', L.rf, '-Bogus', 'x']);
  assert.notEqual(r.code, 0);
  assert.match(r.stdout + r.stderr, BOGUS);
  assert.deepEqual(fs.readdirSync(L.local), [], 'LOCALAPPDATA 沒有東西');
  assert.deepEqual(fs.readdirSync(L.sm), [], '開始功能表沒有東西');
  assert.equal(await regGet(L.key), null, '沒有登記');
  assert.deepEqual(fs.readdirSync(L.tmp), [], '沒有結果檔');
});

test('uninstall.ps1 帶不認得的參數 → 結束代碼非 0、畫面寫出是哪個參數；程式、捷徑、登記都還在', { skip: !win, timeout: 180000 }, async () => {
  const L = newLocal();
  assert.equal((await install(fakeRelease(), L)).code, 0);
  const regBefore = await regGet(L.key);
  const u = await uninstall(L, ['-Components', 'remove', '-Data', 'remove', '-ResultFile', L.rf, '-Bogus']);
  assert.notEqual(u.code, 0);
  assert.match(u.stdout + u.stderr, BOGUS);
  assert.ok(fs.existsSync(path.join(L.app, 'current.json')));
  assert.deepEqual(fs.readdirSync(path.join(L.sm, 'Yakuru')).sort(), ['Yakuru.lnk', MENU_REMOVE].sort());
  assert.deepEqual(await regGet(L.key), regBefore);
  assert.equal(fs.existsSync(L.rf), false);
});

test('uninstall-entry.ps1（app\\uninstall.ps1）帶不認得的參數 → 結束代碼非 0、沒有執行目標、沒有結果檔', { skip: !win, timeout: 120000 }, async () => {
  const L = entryApp();
  const r = await runEntry(L, ['-Yes', '-ResultFile', L.rf, '-Bogus']);
  assert.notEqual(r.code, 0);
  assert.match(r.stdout + r.stderr, BOGUS);
  assert.equal(fs.existsSync(path.join(L.app, 'versions', '1.2.3', 'called.txt')), false);
  assert.equal(fs.existsSync(L.rf), false);
});

test('register.ps1 帶不認得的參數 → 結束代碼非 0、畫面寫出是哪個參數；沒有固定移除入口、捷徑、登記', { skip: !win, timeout: 120000 }, async () => {
  const L = newLocal();
  const vdir = path.join(L.app, 'versions', '1.2.3');
  fs.mkdirSync(vdir, { recursive: true });
  for (const f of ['register.ps1', 'uninstall-entry.ps1', 'uninstall.cmd', 'uninstall.vbs']) fs.copyFileSync(SRC(f), path.join(vdir, f));
  const r = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', path.join(vdir, 'register.ps1'),
    '-AppDir', L.app, '-VersionDir', '1.2.3', '-Version', '1.2.3', '-StartMenuDir', L.sm, '-UninstallKey', L.key, '-Bogus', '1'], { env: envFor(L) });
  assert.notEqual(r.code, 0);
  assert.match(r.stdout + r.stderr, BOGUS);
  assert.deepEqual(fs.readdirSync(L.app).sort(), ['versions'], 'app\\ 裡沒有放固定移除入口');
  assert.deepEqual(fs.readdirSync(L.sm), []);
  assert.equal(await regGet(L.key), null);
  // 系統匣（ImtTray.cs 的 RegisterArguments）帶的參數照樣認得
  const r2 = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', path.join(vdir, 'register.ps1'),
    '-AppDir', L.app, '-VersionDir', '1.2.3', '-Version', '1.2.3', '-ParentPid', String(process.pid), '-StartMenuDir', L.sm, '-UninstallKey', L.key], { env: envFor(L) });
  assert.equal(r2.code, 0, r2.stdout + r2.stderr);
});

test('新入口＋舊目標：目標認不得 -ResultFile、-FinalPage（而且會拒絕不認得的參數）→ 入口只轉交它認得的、不報錯；結果照結束代碼推（0＝removed、2＝locked、其他＝failed）', { skip: !win, timeout: 180000 }, async () => {
  for (const [oldCode, want] of [['0', 'removed'], ['10', 'removed'], ['2', 'locked'], ['1', 'failed']]) {
    const L = entryApp(undefined, OLD_TARGET);
    const r = await runEntry(L, ['-Yes', '-Components', 'keep', '-ResultFile', L.rf], { OLD_CODE: oldCode });
    assert.equal(String(r.code), oldCode, r.stdout + r.stderr);
    assert.equal(called(L), 'Components=keep', '沒有轉交 ResultFile、FinalPage');
    assert.equal(readResult(L.rf).outcome, want, oldCode);
  }
  // 移除視窗：一樣只轉交認得的，結果照結束代碼推（畫面不會說「沒有拿到移除結果」）
  const L = entryApp(undefined, OLD_TARGET);
  const out = await lib(path.join(L.app, 'uninstall.ps1'), `$global:log = @()
$ui = @{ Confirm = { @{ confirmed = $true; components = $true; data = $false } }; Busy = { param($p) $p.WaitForExit() }; Result = { param($v) $global:log += $v.text } }
$c = Invoke-UninstallGui -AppDir '${L.app}' -Forward @{ UninstallKey = '${L.key}' } -Ui $ui -FinalPage skip
[string]$c + '|' + ($global:log -join ';')`, envFor(L));
  assert.equal(out, '0|Yakuru 已經移除。');
  assert.equal(called(L), `Components=remove;Data=keep;UninstallKey=${L.key}`);
});

test('舊入口＋新目標：包 3 以前的入口轉交的參數（Components、Data、StartMenuDir、RunKey、UninstallKey）新版的 uninstall.ps1 都認得', { skip: !win, timeout: 60000 }, async () => {
  const out = await lib(SRC('uninstall-entry.ps1'), `(Get-ScriptParameterNames '${SRC('uninstall.ps1')}') -join ','`);
  for (const n of ['Components', 'Data', 'StartMenuDir', 'RunKey', 'UninstallKey', 'ResultFile', 'FinalPage']) assert.ok(out.split(',').includes(n), `${n}：${out}`);
  const reg = await lib(SRC('uninstall-entry.ps1'), `(Get-ScriptParameterNames '${SRC('register.ps1')}') -join ','`);
  for (const n of ['AppDir', 'VersionDir', 'Version', 'ParentPid', 'StartMenuDir', 'UninstallKey']) assert.ok(reg.split(',').includes(n), `register.ps1 認得 ${n}（系統匣帶的）`);
});

test('防呆（只讀）：真的解除安裝登記、真的開始功能表沒有被這個檔的測試寫到', { skip: !win, timeout: 60000 }, async () => {
  const out = await ps(`$r = @()
$k = 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\Yakuru'
if (Test-Path -LiteralPath $k) { $r += 'reg:' + [string](Get-ItemProperty -LiteralPath $k).InstallLocation }
$pg = [Environment]::GetFolderPath('Programs')
foreach ($l in @(Get-ChildItem -LiteralPath (Join-Path $pg 'Yakuru') -Filter *.lnk -ErrorAction SilentlyContinue | ForEach-Object { $_.FullName })) { $r += 'lnk:' + (New-Object -ComObject WScript.Shell).CreateShortcut($l).Arguments }
ConvertTo-Json -InputObject @($r) -Compress`);
  for (const e of JSON.parse(out)) assert.ok(!/yakuru-result-test-/i.test(e), `真的位置被測試寫到：${e}`);
});
