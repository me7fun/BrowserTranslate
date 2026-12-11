'use strict';
// 圖示（plans/yakuru-rename.md 包 1）：assets\ 的圖示檔、產生工具 tools/make-icon.ps1、系統匣的狀態圖示 tray/tray-icon.ps1、設定頁的標誌與紫色。
// 只在暫存資料夾裡寫檔；不啟動系統匣、不啟動伺服器（tray-icon.ps1 以點來源載入，只呼叫畫圖的函式）。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFile } = require('node:child_process');

const win = process.platform === 'win32';
const IMT = path.join(__dirname, '..');
const ASSETS = path.join(IMT, 'assets');
const MAKE_ICON = path.join(IMT, 'tools', 'make-icon.ps1');
const TRAY_ICON = path.join(IMT, 'tray', 'tray-icon.ps1');
const ICO_SIZES = [16, 20, 24, 32, 40, 48, 64, 256];
const PNG_SIZES = [16, 20, 24, 32, 64, 256];
const STATES = ['Starting', 'Running', 'Unresponsive', 'Stopped', 'Crashed', 'External'];
const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

let root;
test.before(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'imt-lite-icon-test-')); });
test.after(() => { fs.rmSync(root, { recursive: true, force: true }); });

function ps(script, { timeout = 120000 } = {}) {
  return new Promise((resolve) => {
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command',
      `$ErrorActionPreference = 'Stop'\n[Console]::OutputEncoding = [Text.Encoding]::UTF8\n${script}`],
    { windowsHide: true, timeout, maxBuffer: 8 * 1024 * 1024 }, (err, stdout, stderr) => {
      resolve({ code: err ? (typeof err.code === 'number' ? err.code : -1) : 0, stdout: String(stdout), stderr: String(stderr) });
    });
  });
}

function pngSize(buf) {
  assert.ok(buf.subarray(0, 8).equals(PNG_SIG), 'PNG 檔頭');
  assert.equal(buf.toString('latin1', 12, 16), 'IHDR');
  return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) };
}

// .ico：[{ w, h, bytes, offset, data }]
function readIco(buf) {
  assert.equal(buf.readUInt16LE(0), 0, 'reserved');
  assert.equal(buf.readUInt16LE(2), 1, '類型＝圖示');
  const n = buf.readUInt16LE(4);
  const out = [];
  for (let i = 0; i < n; i++) {
    const e = 6 + 16 * i;
    const w = buf[e] || 256;
    const h = buf[e + 1] || 256;
    const bytes = buf.readUInt32LE(e + 8);
    const offset = buf.readUInt32LE(e + 12);
    assert.equal(buf.readUInt16LE(e + 4), 1, 'planes');
    assert.equal(buf.readUInt16LE(e + 6), 32, '32 位元');
    assert.ok(offset + bytes <= buf.length, '資料在檔案範圍內');
    out.push({ w, h, bytes, offset, data: buf.subarray(offset, offset + bytes) });
  }
  return out;
}

// ---------------------------------------------------------------------------
// 圖示檔
// ---------------------------------------------------------------------------

test('assets/yakuru.ico：八個尺寸（16、20、24、32、40、48、64、256），每格的像素尺寸正確；256 是 PNG 壓縮格且和 icon-256.png 同一份，其他是 32 位元點陣格', () => {
  const buf = fs.readFileSync(path.join(ASSETS, 'yakuru.ico'));
  const frames = readIco(buf);
  assert.deepEqual(frames.map((f) => f.w), ICO_SIZES);
  assert.deepEqual(frames.map((f) => f.h), ICO_SIZES);
  for (const f of frames) {
    if (f.w === 256) {
      assert.deepEqual(pngSize(f.data), { w: 256, h: 256 });
      assert.ok(f.data.equals(fs.readFileSync(path.join(ASSETS, 'icon-256.png'))), '256 那一格＝icon-256.png');
    } else {
      assert.equal(f.data.readUInt32LE(0), 40, `${f.w}：BITMAPINFOHEADER`);
      assert.equal(f.data.readInt32LE(4), f.w, `${f.w}：寬`);
      assert.equal(f.data.readInt32LE(8), f.w * 2, `${f.w}：高（XOR＋AND 兩份）`);
      assert.equal(f.data.readUInt16LE(14), 32, `${f.w}：32 位元`);
      const mask = Math.ceil(f.w / 32) * 4 * f.w;
      assert.equal(f.bytes, 40 + f.w * f.w * 4 + mask, `${f.w}：資料長度`);
    }
  }
});

test('assets 的六張 PNG（16、20、24、32、64、256）尺寸正確', () => {
  for (const s of PNG_SIZES) assert.deepEqual(pngSize(fs.readFileSync(path.join(ASSETS, `icon-${s}.png`))), { w: s, h: s }, `icon-${s}.png`);
});

// .ico 點陣格（由下往上的 BGRA）裡「訳」的深紫色（#5b21b6，不透明）像素：回 [{ x, y }]（y 由上往下）
const INK = [0x5b, 0x21, 0xb6];
function inkPixels(frame) {
  const w = frame.w;
  const out = [];
  for (let y = 0; y < w; y++) {
    for (let x = 0; x < w; x++) {
      const p = 40 + ((w - 1 - y) * w + x) * 4;
      const [b, g, r, a] = frame.data.subarray(p, p + 4);
      if (a === 255 && Math.abs(r - INK[0]) <= 4 && Math.abs(g - INK[1]) <= 4 && Math.abs(b - INK[2]) <= 4) out.push({ x, y });
    }
  }
  return out;
}

// 後方淡紫方塊 [左, 上, 右, 下]（像素）：16／20／24 是預設（B）小尺寸專用版面的像素幾何；32 以上是 256 畫布 (92, 36)～(224, 168) 等比例縮小
const SMALL_BACK = { 16: [3, 1, 15, 13], 20: [4, 2, 18, 16], 24: [5, 2, 22, 19] };
function backRect(w) {
  if (SMALL_BACK[w]) return SMALL_BACK[w];
  const k = w / 256;
  return [92 * k, 36 * k, 224 * k, 168 * k];
}

test('yakuru.ico：每個尺寸（含 16、20、24）都有「訳」的深紫色像素，而且都在後方淡紫方塊的範圍裡（字沒有跑出方塊、外框漸層不會被誤算）', () => {
  const frames = readIco(fs.readFileSync(path.join(ASSETS, 'yakuru.ico'))).filter((f) => f.w < 256);
  for (const f of frames) {
    const ink = inkPixels(f);
    assert.ok(ink.length >= 10, `${f.w}：深紫色像素 ${ink.length} 個（至少 10 個）`);
    const [l, t, r, b] = backRect(f.w);   // 放寬 1 像素
    for (const { x, y } of ink) {
      assert.ok(x >= l - 1 && x <= r + 1 && y >= t - 1 && y <= b + 1, `${f.w}：(${x}, ${y}) 在淡紫方塊外`);
    }
  }
});

test('小尺寸（16、20、24）的「訳」放大：深紫色（不含反鋸齒的淡邊）像素的範圍高度至少是邊長的一半（A 的等比例小字只有 6～8 像素，過不了）', () => {
  for (const f of readIco(fs.readFileSync(path.join(ASSETS, 'yakuru.ico'))).filter((x) => x.w <= 24)) {
    const ys = inkPixels(f).map((p) => p.y);
    const h = Math.max(...ys) - Math.min(...ys) + 1;
    assert.ok(h >= f.w * 0.5, `${f.w}：字高 ${h} 像素`);
  }
});

test('Windows 讀得懂 yakuru.ico：System.Drawing.Icon 取 16、32、48 都拿到該尺寸', { skip: !win, timeout: 60000 }, async () => {
  const r = await ps(`Add-Type -AssemblyName System.Drawing
$p = '${path.join(ASSETS, 'yakuru.ico')}'
(@(16, 32, 48) | ForEach-Object { $i = New-Object System.Drawing.Icon $p, $_, $_; '{0}x{1}' -f $i.Width, $i.Height; $i.Dispose() }) -join ','`);
  assert.equal(r.code, 0, r.stdout + r.stderr);
  assert.equal(r.stdout.trim(), '16x16,32x32,48x48');
});

test('tools/make-icon.ps1、tray/tray-icon.ps1 是 UTF-8 BOM、LF 換行，能被 Windows PowerShell 解析', { timeout: 60000 }, async () => {
  for (const f of [MAKE_ICON, TRAY_ICON]) {
    const b = fs.readFileSync(f);
    assert.deepEqual([...b.subarray(0, 3)], [0xef, 0xbb, 0xbf], f);
    assert.ok(!b.includes(0x0d), `${f} 用 LF 換行`);
  }
  if (!win) return;
  for (const f of [MAKE_ICON, TRAY_ICON]) {
    const r = await ps(`$e = $null; [void][System.Management.Automation.Language.Parser]::ParseFile('${f}', [ref]$null, [ref]$e); ($e | ForEach-Object { $_.Message }) -join '|'`);
    assert.equal(r.stdout.trim(), '', f);
  }
});

// 這台有 HG創英角ポップ体才能重畫；沒有就跳過（產生的檔已經在 git 裡）
async function hasIconFont() {
  if (!win) return false;
  const r = await ps(`Add-Type -AssemblyName System.Drawing
$c = New-Object System.Drawing.Text.InstalledFontCollection
[bool]($c.Families | Where-Object { $_.GetName(1033) -ceq 'HGSoeiKakupoptai' })`);
  return r.stdout.trim() === 'True';
}

test('make-icon.ps1：重新產生的七個檔和 git 裡的一模一樣（assets 的檔確實是這支工具畫的）；輸出資料夾不留暫存檔', { skip: !win, timeout: 120000 }, async (t) => {
  if (!(await hasIconFont())) { t.skip('這台沒有 HG創英角ポップ体'); return; }
  const out = fs.mkdtempSync(path.join(root, 'make-'));
  const r = await ps(`& powershell.exe -NoProfile -ExecutionPolicy Bypass -File '${MAKE_ICON}' -OutDir '${out}'; exit $LASTEXITCODE`);
  assert.equal(r.code, 0, r.stdout + r.stderr);
  const names = ['yakuru.ico', ...PNG_SIZES.map((s) => `icon-${s}.png`)].sort();
  assert.deepEqual(fs.readdirSync(out).sort(), names);
  for (const n of names) assert.ok(fs.readFileSync(path.join(out, n)).equals(fs.readFileSync(path.join(ASSETS, n))), n);
});

test('make-icon.ps1 -SmallStyle A（和大尺寸同一個版面，只供比較、不提交）：16、20、24 和預設（B）不同且都有字，32 以上和預設一模一樣', { skip: !win, timeout: 120000 }, async (t) => {
  if (!(await hasIconFont())) { t.skip('這台沒有 HG創英角ポップ体'); return; }
  const out = fs.mkdtempSync(path.join(root, 'make-a-'));
  const r = await ps(`& powershell.exe -NoProfile -ExecutionPolicy Bypass -File '${MAKE_ICON}' -OutDir '${out}' -SmallStyle A; exit $LASTEXITCODE`);
  assert.equal(r.code, 0, r.stdout + r.stderr);
  for (const s of PNG_SIZES) {
    const same = fs.readFileSync(path.join(out, `icon-${s}.png`)).equals(fs.readFileSync(path.join(ASSETS, `icon-${s}.png`)));
    assert.equal(same, s > 24, `icon-${s}.png`);
  }
  for (const f of readIco(fs.readFileSync(path.join(out, 'yakuru.ico'))).filter((x) => x.w < 256)) {
    assert.ok(inkPixels(f).length >= 10, `${f.w}：有字`);
  }
});

test('make-icon.ps1：找不到字型 → 丟出說明是 HG創英角ポップ体、不換字型，輸出資料夾裡一個檔都沒寫', { skip: !win, timeout: 120000 }, async () => {
  const out = fs.mkdtempSync(path.join(root, 'nofont-'));
  const r = await ps(`. '${MAKE_ICON}'
$FontName = 'No-Such-Font-For-Imt-Test'
try { Invoke-MakeIcon '${out}'; 'NO-ERROR' } catch { 'ERR:' + $_.Exception.Message }`);
  assert.equal(r.code, 0, r.stdout + r.stderr);
  const line = r.stdout.trim().split(/\r?\n/).pop();
  assert.match(line, /^ERR:.*HG創英角ポップ体/);
  assert.deepEqual(fs.readdirSync(out), []);
});

// ---------------------------------------------------------------------------
// 系統匣的狀態圖示（tray/tray-icon.ps1）
// ---------------------------------------------------------------------------

const BADGE = { Running: '3ddc84', Starting: 'ffd54a', Unresponsive: 'ff9f1a', Stopped: '9aa0a6', Crashed: 'ff5252', External: '4aa3ff' };

// 每種狀態、每個尺寸存一張 PNG，回 [{ state, size, used, w, h, badge（圓點中心的顏色）, corner（左上角往內的顏色）, center }]
async function renderStates(assetsDir, sizes) {
  const out = fs.mkdtempSync(path.join(root, 'tray-'));
  const r = await ps(`Add-Type -AssemblyName System.Drawing
. '${TRAY_ICON}'
$res = @()
foreach ($s in @(${sizes.join(',')})) {
  foreach ($st in @(${STATES.map((x) => `'${x}'`).join(',')})) {
    $p = Join-Path '${out}' "$st-$s.png"
    $used = Save-TrayStatePng -State $st -Size $s -AssetsDir '${assetsDir}' -Path $p
    $b = New-Object System.Drawing.Bitmap $p
    $ring = [Math]::Max(1, [Math]::Round($s / 16.0)); $outer = [Math]::Round($s * 0.4) + $ring; $c = [int]($s - $outer / 2)
    $hex = { param($px) '{0:x2}{1:x2}{2:x2}' -f $px.R, $px.G, $px.B }
    $res += [pscustomobject]@{ state = $st; size = $s; used = [bool]$used; w = $b.Width; h = $b.Height
      badge = (& $hex $b.GetPixel($c, $c)); corner = (& $hex $b.GetPixel([int]($s / 4), [int]($s / 4))); center = (& $hex $b.GetPixel([int]($s / 2), [int]($s / 2))) }
    $b.Dispose()
  }
}
$res | ConvertTo-Json -Compress`);
  assert.equal(r.code, 0, r.stdout + r.stderr);
  return { out, rows: JSON.parse(r.stdout.trim().split(/\r?\n/).pop()) };
}

test('系統匣：六種狀態在 16、20、24、32 都產得出圖示（底圖＋右下角圓點，圓點是該狀態的顏色、左上角仍是底圖）', { skip: !win, timeout: 120000 }, async () => {
  const { rows } = await renderStates(ASSETS, [16, 20, 24, 32]);
  assert.equal(rows.length, 24);
  for (const x of rows) {
    const tag = `${x.state}@${x.size}`;
    assert.equal(x.used, true, `${tag}：用到底圖`);
    assert.deepEqual([x.w, x.h], [x.size, x.size], tag);
    assert.equal(x.badge, BADGE[x.state], `${tag}：圓點顏色`);
    assert.notEqual(x.corner, BADGE[x.state], `${tag}：左上角不是圓點`);
  }
  // 左上角是底圖：各狀態同尺寸的左上角一樣
  for (const s of [16, 20, 24, 32]) assert.equal(new Set(rows.filter((x) => x.size === s).map((x) => x.corner)).size, 1, `${s}：左上角六種狀態相同`);
});

test('系統匣：狀態圓點只占右下角約 40%（和底圖不同的像素都在右下角邊長 40%＋外圈的方塊裡，16 像素時是 7×7），左上的「訳」不被蓋到', { skip: !win, timeout: 120000 }, async () => {
  const r = await ps(`Add-Type -AssemblyName System.Drawing
. '${TRAY_ICON}'
$res = @()
foreach ($s in @(16, 20, 24, 32)) {
  $base = Read-TrayBaseBitmap '${ASSETS}' $s
  foreach ($st in @(${STATES.map((x) => `'${x}'`).join(',')})) {
    $b = New-TrayStateBitmap -State $st -Size $s -AssetsDir '${ASSETS}'
    $minX = $s; $minY = $s; $n = 0
    for ($y = 0; $y -lt $s; $y++) { for ($x = 0; $x -lt $s; $x++) {
      if ($b.GetPixel($x, $y).ToArgb() -ne $base.GetPixel($x, $y).ToArgb()) { $n++; if ($x -lt $minX) { $minX = $x }; if ($y -lt $minY) { $minY = $y } } } }
    $res += [pscustomobject]@{ state = $st; size = $s; n = $n; minX = $minX; minY = $minY }
    $b.Dispose()
  }
  $base.Dispose()
}
$res | ConvertTo-Json -Compress`);
  assert.equal(r.code, 0, r.stdout + r.stderr);
  const rows = JSON.parse(r.stdout.trim().split(/\r?\n/).pop());
  assert.equal(rows.length, 24);
  for (const x of rows) {
    const tag = `${x.state}@${x.size}`;
    const ring = Math.max(1, Math.round(x.size / 16));
    const box = Math.round(x.size * 0.4) + ring;   // 圓點外徑（含外圈）
    assert.ok(box <= x.size * 0.5, `${tag}：圓點外徑 ${box} 不到邊長一半`);
    assert.ok(x.n > 0, `${tag}：有畫圓點`);
    assert.ok(x.minX >= x.size - box && x.minY >= x.size - box, `${tag}：改到的像素從 (${x.minX}, ${x.minY}) 起，超出右下角 ${box}×${box}`);
  }
});

test('系統匣：底圖讀不到（資料夾沒有 PNG、PNG 壞掉、沒給資料夾）→ 退回改版前的純色圓點（原本的六個顏色），不丟錯', { skip: !win, timeout: 120000 }, async () => {
  const OLD = { Starting: 'ffd700', Running: '32cd32', Unresponsive: 'ff8c00', Stopped: '808080', Crashed: 'ff0000', External: '4682b4' };   // Gold、LimeGreen、DarkOrange、Gray、Red、SteelBlue
  const empty = fs.mkdtempSync(path.join(root, 'noassets-'));
  const broken = fs.mkdtempSync(path.join(root, 'broken-'));
  for (const s of [16, 24]) fs.writeFileSync(path.join(broken, `icon-${s}.png`), 'not a png');
  for (const dir of [empty, broken, '']) {
    const { rows } = await renderStates(dir, [16, 24]);
    for (const x of rows) {
      const tag = `${dir || '(沒給)'} ${x.state}@${x.size}`;
      assert.equal(x.used, false, `${tag}：沒用到底圖`);
      assert.deepEqual([x.w, x.h], [x.size, x.size], tag);
      assert.equal(x.center, OLD[x.state], `${tag}：純色圓點`);
    }
  }
});

test('系統匣：讀底圖不鎖檔（畫完馬上可以刪掉，更新時要能刪舊版本資料夾）；New-TrayStateIcon 回 16×16 的 Icon', { skip: !win, timeout: 120000 }, async () => {
  const dir = fs.mkdtempSync(path.join(root, 'lock-'));
  fs.copyFileSync(path.join(ASSETS, 'icon-16.png'), path.join(dir, 'icon-16.png'));
  const r = await ps(`Add-Type -AssemblyName System.Drawing
. '${TRAY_ICON}'
$i = New-TrayStateIcon -State Running -Size 16 -AssetsDir '${dir}'
Remove-Item -LiteralPath (Join-Path '${dir}' 'icon-16.png')
'{0}x{1}' -f $i.Width, $i.Height`);
  assert.equal(r.code, 0, r.stdout + r.stderr);
  assert.equal(r.stdout.trim().split(/\r?\n/).pop(), '16x16');
  assert.equal(fs.existsSync(path.join(dir, 'icon-16.png')), false);
});

test('系統匣：尺寸從 16／20／24／32 挑最接近而不小於系統小圖示尺寸的（比 32 大用 32）；不認得的狀態丟錯', { skip: !win, timeout: 60000 }, async () => {
  const r = await ps(`. '${TRAY_ICON}'
$a = @(16, 17, 20, 21, 24, 25, 32, 40, 64) | ForEach-Object { Select-TrayIconSize $_ }
$bad = try { [void](New-TrayStateBitmap -State 'Nope' -Size 16 -AssetsDir ''); 'no' } catch { 'threw' }
($a -join ',') + '|' + $bad`);
  assert.equal(r.code, 0, r.stdout + r.stderr);
  assert.equal(r.stdout.trim().split(/\r?\n/).pop(), '16,20,20,24,24,32,32,32,32|threw');
});

test('imt-tray.ps1 用 tray-icon.ps1 做六種狀態的圖示（底圖在程式目錄的 assets\\），不再有自己的 New-DotIcon', () => {
  const ps1 = fs.readFileSync(path.join(IMT, 'tray', 'imt-tray.ps1'), 'utf8');
  assert.match(ps1, /\. \(Join-Path \$PSScriptRoot 'tray-icon\.ps1'\)/);
  assert.match(ps1, /Get-TrayIconSize/);
  assert.match(ps1, /Join-Path \$PSScriptRoot '\.\.\\assets'/);
  for (const s of STATES) assert.ok(ps1.includes(`'${s}'`), s);
  assert.doesNotMatch(ps1, /New-DotIcon/);
});

// ---------------------------------------------------------------------------
// 設定頁
// ---------------------------------------------------------------------------

test('settings.html：左上角標誌與分頁小圖示（favicon）都是 icon-64.png 的 data URI，解出來和 assets/icon-64.png 位元組相同', () => {
  const html = fs.readFileSync(path.join(IMT, 'settings.html'), 'utf8');
  const want = fs.readFileSync(path.join(ASSETS, 'icon-64.png'));
  const logo = /<img class="imt-brand-logo" src="data:image\/png;base64,([A-Za-z0-9+/=]+)"/.exec(html);
  assert.ok(logo, '找不到標誌的 <img>');
  assert.ok(Buffer.from(logo[1], 'base64').equals(want), '標誌＝icon-64.png');
  const head = html.slice(0, html.indexOf('</head>'));
  const fav = /<link rel="icon" type="image\/png" href="data:image\/png;base64,([A-Za-z0-9+/=]+)">/.exec(head);
  assert.ok(fav, '<head> 裡找不到 favicon');
  assert.ok(Buffer.from(fav[1], 'base64').equals(want), 'favicon＝icon-64.png');
  assert.doesNotMatch(html, /<svg class="imt-brand-logo"/, '舊的行內 SVG 標誌拿掉了');
});

test('settings.html：強調色換成紫色，舊的粉紅一個都不剩', () => {
  const html = fs.readFileSync(path.join(IMT, 'settings.html'), 'utf8');
  for (const old of [/ea4c89/i, /ff91bf/i, /f1e8eb/i, /c5276c/i, /4a2d3b/i, /236,\s*94,\s*149/]) assert.doesNotMatch(html, old);
  assert.match(html, /--c-accent: #7c3aed;/);
  assert.match(html, /--c-accent-hover: #6d28d9;/);
  assert.match(html, /--c-focus: #c4b5fd;/);
  assert.match(html, /--c-active: #efeaff;/);
});
