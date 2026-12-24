# Yakuru 移除腳本（plans/imt-lite-dist-stage3.md 3b）。移除的是 install.ps1 裝在 %LOCALAPPDATA%\Yakuru\ 的公開版：
#   powershell -ExecutionPolicy Bypass -File uninstall.ps1 [-Components ask|keep|remove] [-Data ask|keep|remove]
#
# 順序：拿更新鎖（拿不到＝安裝或更新在跑 → 停下、不動任何檔）→ 停止這個安裝的系統匣圖示與伺服器 →
#   移除開機啟動項（只移除指向這個安裝的 launch.vbs 的那一個）→ 清開始功能表的捷徑與「設定 → 應用程式」的登記（app\ 已經殘缺或被刪空也照樣清）→
#   刪 app\ 裡除了鎖檔以外的東西（程式、node\、launch.vbs、current.json、固定移除入口 uninstall.cmd／uninstall.ps1／uninstall.vbs、捷徑用的圖示 yakuru.ico）→
#   刪公開版的伺服器紀錄檔（logs\server-release.log*；git clone 的紀錄檔不碰）→ 可選元件與 data\ → 最後才放鎖（鎖檔跟著消失）、刪空的 app\。
# 可選元件（python\、whisper-venv\、plamo\、models\、components\、downloads\）與 data\（設定與翻譯快取）各問一次才刪，預設保留；
#   -Components／-Data 給 keep 或 remove 就不問；不能互動時（-NonInteractive、輸入被導向）「ask」一律當成保留。
#   Python 是官方 NuGet 套件解開的（沒有安裝程式、不寫登錄檔），刪 python\ 資料夾就是移除。
#   注意：可選元件也給 git clone 版的 Yakuru 用（同一個 %LOCALAPPDATA%\Yakuru），還在用 git clone 版就保留。
# 捷徑清三個位置：舊版的單一捷徑 <StartMenuDir>\Yakuru.lnk、新的資料夾 <StartMenuDir>\Yakuru\ 裡的 Yakuru.lnk 與 移除 Yakuru.lnk
#   （各自確認指向這個安裝的 launch.vbs／app\uninstall.vbs 或 app\uninstall.cmd 才刪；資料夾空了就刪）。登記 HKCU\…\Uninstall\Yakuru 的 InstallLocation 是這個 app\ 才刪
#   （沒有 InstallLocation 的殘留：沒有 DisplayName 或 DisplayName 是 Yakuru 才刪，見 Test-OwnedRegistration）。
# -StartMenuDir：捷徑在哪個資料夾（預設開始功能表的「程式集」）；-RunKey：開機啟動項的登錄位置；-UninstallKey：解除安裝登記的登錄位置（後兩個測試用）。
# 從開始功能表或「設定 → 應用程式」移除時是經過固定移除入口 app\uninstall.ps1（uninstall-entry.ps1）先問一次確認再執行這支；直接執行這支不多問。
# 結束代碼：0＝完成、1＝有東西沒刪掉、2＝拿不到更新鎖。從 uninstall.cmd 執行（環境變數 IMT_FROM_CMD=1，經固定移除入口也會傳下來）時
#   另有 10＝移除完成、但印了需要使用者看的訊息（Say-Warn 印的：有不是這個安裝的捷徑或登記沒刪、讀不到捷徑、沒有找到安裝的程式、換環境時保留的舊 Python 環境沒有刪），
#   uninstall.cmd 看到 10 會停住讓人看完、對外仍交出 0；直接執行這支時沒有 10。被點來源（. .\uninstall.ps1）時只定義函式、不執行。
# -ResultFile <路徑>：結束前另外寫一份結果（JSON；移除視窗用，見 Get-UninstallResult）：outcome＝removed（0）／failed（1，有東西沒刪掉）／
#   locked（2，拿不到更新鎖）、warnings＝Say-Warn 印過的每一條、error＝failed 時沒刪掉的東西與錯誤（一行一項）。沒帶就不寫；不影響結束代碼。
# 「最後一步」頁（plans/yakuru-rename.md）：移除成功（結束代碼 0）時把說明怎麼刪瀏覽器腳本的 HTML 寫到 %TEMP%\yakuru-removed.html、用預設瀏覽器開啟。
#   -FinalPage auto（預設：有人在看才開＝能互動，和 Test-CanAsk 同一個判斷；測試與輸入被導向時不開）／show（移除視窗用）／skip（固定入口帶 -Yes 時）。
# 不認得的參數（打錯字、這一版沒有的參數）：PowerShell 綁參數時就報錯（畫面寫出是哪一個），腳本完全不執行、什麼都不建，結束代碼 1（[CmdletBinding()]）。
[CmdletBinding()]
param(
  [ValidateSet('ask', 'keep', 'remove')][string]$Components = 'ask',
  [ValidateSet('ask', 'keep', 'remove')][string]$Data = 'ask',
  [string]$StartMenuDir,
  [string]$RunKey = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run',
  [string]$UninstallKey = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\Yakuru',
  [string]$ResultFile,
  [ValidateSet('auto', 'show', 'skip')][string]$FinalPage = 'auto'
)

$ErrorActionPreference = 'Stop'

$ShortcutName = 'Yakuru.lnk'             # 舊版的單一捷徑，也是新資料夾裡啟動捷徑的檔名（和 register.ps1 相同）
$MenuFolderName = 'Yakuru'
$RemoveShortcutName = '移除 Yakuru.lnk'
$RunName = 'yakuru-tray'   # 和 install.ps1、tray\ImtTray.cs 的 Logic.ReleaseRunName 相同
$OptionalDirs = @('python', 'whisper-venv', 'plamo', 'models', 'components', 'downloads')

function Say([string]$Text) { Write-Host $Text }

# 需要使用者看的訊息（做完了但有東西要注意）：印法和 Say 一樣，另外記下來，結束時從 uninstall.cmd 執行就回 10（見檔頭）
$script:NeedsAttention = $false
$script:Warnings = New-Object System.Collections.Generic.List[string]
function Say-Warn([string]$Text) { $script:NeedsAttention = $true; $script:Warnings.Add($Text); Write-Host $Text }

# 沒刪掉的東西與錯誤（結束代碼 1 的原因）：印法和 Say 一樣，另外照順序記下來給 -ResultFile 的 error
$script:Failures = New-Object System.Collections.Generic.List[string]
function Say-Fail([string]$Text) { $script:Failures.Add($Text); Write-Host $Text }

# 和 install.ps1 的 Get-InstallPaths 相同（不點來源 install.ps1：兩支的參數名稱會互相蓋掉）
function Get-InstallPaths([string]$Root) {
  $app = Join-Path $Root 'app'
  return [pscustomobject]@{
    Root    = $Root
    App     = $app
    Current = Join-Path $app 'current.json'
    Lock    = Join-Path $app 'update.lock'
    Launch  = Join-Path $app 'launch.vbs'
  }
}

# 移除用的鎖：和 install.ps1 的 Open-UpdateLock 一樣獨占（同一個 app\update.lock），另外「關閉時刪除」——放鎖的同時鎖檔就消失（之後才刪空的 app\）
function Open-UninstallLock([string]$LockPath) {
  try { return New-Object IO.FileStream($LockPath, [IO.FileMode]::OpenOrCreate, [IO.FileAccess]::ReadWrite, [IO.FileShare]::None, 4096, [IO.FileOptions]::DeleteOnClose) } catch { return $null }
}

# 從行程清單（ProcessId、ParentProcessId、Name、CommandLine、ExecutablePath）挑出這個安裝的：
#   Tray＝命令列裡有 <app>\versions\ 的 powershell（系統匣）；Server＝Tray 的 node 子行程，或執行檔在 <app>\node\ 的 node；
#   Tree＝Server 加上它們的所有子孫（模型、語音辨識的子行程）。git clone 的圖示與伺服器（路徑不在 app\ 底下）不會被挑到
function Select-ImtProcesses($Procs, [string]$AppDir) {
  $base = $AppDir.TrimEnd('\').ToLowerInvariant()
  $verPrefix = $base + '\versions\'
  $nodePrefix = $base + '\node\'
  $tray = @()
  foreach ($p in $Procs) {
    $cl = ([string]$p.CommandLine).ToLowerInvariant()
    if (([string]$p.Name) -ieq 'powershell.exe' -and $cl.Contains($verPrefix) -and $cl.Contains('imt-tray.ps1')) { $tray += [int]$p.ProcessId }
  }
  $server = @()
  foreach ($p in $Procs) {
    if (([string]$p.Name) -ine 'node.exe') { continue }
    $exe = ([string]$p.ExecutablePath).ToLowerInvariant()
    if ($tray -contains [int]$p.ParentProcessId -or $exe.StartsWith($nodePrefix)) { $server += [int]$p.ProcessId }
  }
  $tree = @($server)
  $grew = $true
  while ($grew) {
    $grew = $false
    foreach ($p in $Procs) {
      $id = [int]$p.ProcessId
      if ($tree -notcontains $id -and $tree -contains [int]$p.ParentProcessId -and $tray -notcontains $id) { $tree += $id; $grew = $true }
    }
  }
  return [pscustomobject]@{ Tray = $tray; Server = $server; Tree = $tree }
}

# 開機啟動項的值是不是指向這個安裝的 launch.vbs
function Test-OwnsRunValue([string]$Value, [string]$LaunchVbs) {
  if ([string]::IsNullOrEmpty($Value)) { return $false }
  return $Value.ToLowerInvariant().Contains(('"' + $LaunchVbs + '"').ToLowerInvariant())
}

function Test-CanAsk {
  if ([Console]::IsInputRedirected) { return $false }
  foreach ($a in [Environment]::GetCommandLineArgs()) { if ($a -match '^-noni') { return $false } }
  return $true
}

# 回 'keep' 或 'remove'
function Resolve-Choice([string]$Mode, [string]$Question) {
  if ($Mode -ne 'ask') { return $Mode }
  if (-not (Test-CanAsk)) { return 'keep' }
  $ans = Read-Host ($Question + '（y＝刪除，直接按 Enter＝保留）')
  if ($ans -match '^\s*y') { return 'remove' }
  return 'keep'
}

# 停止這個安裝的系統匣與伺服器：結束系統匣 → 伺服器讀到標準輸入結束會自己收尾（最多等 20 秒）→ 還在的才強制結束（連同子孫）
function Stop-ImtProcesses([string]$AppDir) {
  $procs = @(Get-CimInstance Win32_Process | Select-Object ProcessId, ParentProcessId, Name, CommandLine, ExecutablePath)
  $sel = Select-ImtProcesses $procs $AppDir
  if (-not $sel.Tray.Count -and -not $sel.Tree.Count) { return }
  Say '停止 Yakuru 的系統匣圖示與伺服器…'
  foreach ($id in $sel.Tray) { Stop-Process -Id $id -Force -ErrorAction SilentlyContinue }
  $deadline = (Get-Date).AddSeconds(20)
  while ((Get-Date) -lt $deadline) {
    $alive = @($sel.Server | Where-Object { Get-Process -Id $_ -ErrorAction SilentlyContinue })
    if (-not $alive.Count) { break }
    Start-Sleep -Milliseconds 300
  }
  foreach ($id in $sel.Tree) { Stop-Process -Id $id -Force -ErrorAction SilentlyContinue }
}

# 捷徑的引數裡有加了引號的 $OwnerFile 其中一個（這個安裝的 launch.vbs；移除捷徑是 app\uninstall.vbs 或 app\uninstall.cmd）才刪；讀不到捷徑內容就不刪
function Remove-Shortcut([string]$LinkPath, [string[]]$OwnerFile) {
  if (-not (Test-Path -LiteralPath $LinkPath)) { return }
  try {
    $args0 = (New-Object -ComObject WScript.Shell).CreateShortcut($LinkPath).Arguments
  } catch { Say-Warn "讀不到捷徑的內容，不刪：$LinkPath"; return }
  if (-not @($OwnerFile | Where-Object { Test-OwnsRunValue $args0 $_ }).Count) { Say-Warn "捷徑不是指向這個安裝，不刪：$LinkPath"; return }
  Remove-Item -LiteralPath $LinkPath -Force
  Say "已刪除捷徑：$LinkPath"
}

# 開始功能表的三個位置：舊版的單一捷徑、新資料夾裡的啟動與移除捷徑；資料夾空了就刪。
# 移除捷徑指向 app\uninstall.vbs（移除視窗）或 app\uninstall.cmd（改成視窗之前做的捷徑）都算這個安裝的；和 register.ps1 的 Get-RemoveOwners 相同
function Remove-ImtShortcuts([string]$StartMenuDir, $Paths) {
  $folder = Join-Path $StartMenuDir $MenuFolderName
  Remove-Shortcut (Join-Path $StartMenuDir $ShortcutName) $Paths.Launch
  Remove-Shortcut (Join-Path $folder $ShortcutName) $Paths.Launch
  Remove-Shortcut (Join-Path $folder $RemoveShortcutName) @((Join-Path $Paths.App 'uninstall.vbs'), (Join-Path $Paths.App 'uninstall.cmd'))
  if ((Test-Path -LiteralPath $folder -PathType Container) -and -not (Get-ChildItem -LiteralPath $folder -Force | Select-Object -First 1)) {
    Remove-Item -LiteralPath $folder -Force
    Say "已刪除開始功能表的資料夾：$folder"
  }
}

function Test-SamePath([string]$A, [string]$B) {
  if ([string]::IsNullOrEmpty($A) -or [string]::IsNullOrEmpty($B)) { return $false }
  try { return [IO.Path]::GetFullPath($A).TrimEnd('\') -ieq [IO.Path]::GetFullPath($B).TrimEnd('\') } catch { return $false }
}

# 已經存在的登記是不是這個安裝的。規則和 register.ps1 的 Test-OwnedRegistration 相同（兩邊要一起改）：
#   InstallLocation 有值 → 是這個 app\ 才算；沒有 InstallLocation（登記寫到一半被中斷的殘留）→ 沒有 DisplayName、或 DisplayName 是 Yakuru 才算
function Test-OwnedRegistration([string]$Key, [string]$AppDir) {
  $p = Get-ItemProperty -LiteralPath $Key -ErrorAction SilentlyContinue
  $loc = [string]$p.InstallLocation
  if (-not [string]::IsNullOrEmpty($loc)) { return (Test-SamePath $loc $AppDir) }
  $names = @((Get-Item -LiteralPath $Key).Property)
  return ($names -notcontains 'DisplayName') -or ([string]$p.DisplayName -ceq 'Yakuru')
}

# 「設定 → 應用程式」的登記：是這個安裝的（Test-OwnedRegistration）才刪
function Remove-Registration([string]$Key, [string]$AppDir) {
  if ([string]::IsNullOrEmpty($Key) -or -not (Test-Path -LiteralPath $Key)) { return }
  if (-not (Test-OwnedRegistration $Key $AppDir)) {
    $p = Get-ItemProperty -LiteralPath $Key -ErrorAction SilentlyContinue
    Say-Warn "「設定 → 應用程式」裡的 Yakuru 登記不是這個安裝的（名稱「$([string]$p.DisplayName)」、安裝位置「$([string]$p.InstallLocation)」），不刪：$Key"
    return
  }
  Remove-Item -LiteralPath $Key -Recurse -Force
  Say '已從「設定 → 應用程式」移除 Yakuru 的登記'
}

function Remove-Dir([string]$Path) {
  if (-not (Test-Path -LiteralPath $Path)) { return $true }
  for ($i = 0; $i -lt 3; $i++) {
    try { Remove-Item -LiteralPath $Path -Recurse -Force; return $true } catch { Start-Sleep -Seconds 2 }
  }
  Say-Fail "刪不掉（可能有檔案還在使用中）：$Path"
  return $false
}

function Invoke-Uninstall {
  param([string]$Components = 'ask', [string]$Data = 'ask', [string]$StartMenuDir, [string]$RunKey, [string]$UninstallKey, [scriptblock]$OnPhase)
  $script:Warnings.Clear(); $script:Failures.Clear()
  if ([string]::IsNullOrEmpty($env:LOCALAPPDATA)) { Say-Fail '找不到 LOCALAPPDATA 環境變數。'; return 1 }
  $paths = Get-InstallPaths (Join-Path $env:LOCALAPPDATA 'Yakuru')
  if (-not $StartMenuDir) { $StartMenuDir = [Environment]::GetFolderPath('Programs') }
  $ok = $true

  # 整段破壞性動作都拿著更新鎖（鎖檔在 app\ 裡：先清掉 app\ 裡除了鎖檔以外的東西，可選元件與 data\ 處理完才放鎖；
  # 鎖用「關閉時刪除」開，放鎖的同時鎖檔就不見，接著再刪空的 app\）
  $hadApp = Test-Path -LiteralPath $paths.App
  New-Item -ItemType Directory -Force -Path $paths.App | Out-Null
  $lock = Open-UninstallLock $paths.Lock
  if ($null -eq $lock) { Say '另一個 Yakuru 的安裝、移除或更新正在進行，請等它結束再試一次。'; return 2 }
  $logs = Join-Path $paths.Root 'logs'
  try {
    $installed = $hadApp -and @(Get-ChildItem -LiteralPath $paths.App -Force | Where-Object { $_.Name -ne 'update.lock' }).Count -gt 0
    if ($installed) {
      Stop-ImtProcesses $paths.App
      $v = (Get-ItemProperty -Path $RunKey -Name $RunName -ErrorAction SilentlyContinue).$RunName
      if (Test-OwnsRunValue $v $paths.Launch) { Remove-ItemProperty -Path $RunKey -Name $RunName; Say '已移除開機自動啟動' }
    }
    # 捷徑與登記：app\ 已經殘缺或被刪空也照樣清（各自確認是這個安裝的才刪）；刪不掉只算「有東西沒刪掉」，其他照做
    try { Remove-ImtShortcuts $StartMenuDir $paths } catch { Say-Fail ('刪除開始功能表的捷徑失敗：' + $_.Exception.Message); $ok = $false }
    try { Remove-Registration $UninstallKey $paths.App } catch { Say-Fail ('移除「設定 → 應用程式」的登記失敗：' + $_.Exception.Message); $ok = $false }
    if ($installed) {
      Set-Location -LiteralPath $env:LOCALAPPDATA   # 目前目錄在 app\ 裡面時刪不掉
      $left = 0
      foreach ($item in @(Get-ChildItem -LiteralPath $paths.App -Force | Where-Object { $_.Name -ne 'update.lock' })) {
        if (-not (Remove-Dir $item.FullName)) { $left++ }
      }
      if ($left -eq 0) { Say "已刪除程式：$($paths.App)" } else { $ok = $false }
    } else {
      Say-Warn "沒有找到安裝的程式（$($paths.App)）。"
    }
    if ($OnPhase) { & $OnPhase 'app-cleared' }   # 測試用：停在這裡時鎖還拿著
    foreach ($n in @('server-release.log', 'server-release.log.1')) {
      $f = Join-Path $logs $n
      if (Test-Path -LiteralPath $f) { Remove-Item -LiteralPath $f -Force -ErrorAction SilentlyContinue }
    }

    $present = @($OptionalDirs | Where-Object { Test-Path -LiteralPath (Join-Path $paths.Root $_) })
    if ($present.Count) {
      $c = Resolve-Choice $Components ('要一起刪除可選元件嗎？（' + ($present -join '、') + '；git clone 版的 Yakuru 也會用到）')
      if ($c -eq 'remove') {
        foreach ($d in $present) { if (-not (Remove-Dir (Join-Path $paths.Root $d))) { $ok = $false } }
        Say '已刪除可選元件'
        foreach ($d in @(Get-ChildItem -LiteralPath $paths.Root -Directory -Filter 'whisper-venv.old-*')) {
          Say-Warn "換環境時保留的舊 Python 環境沒有刪，不需要的話可以自己刪除：$($d.FullName)"
        }
      } else { Say ('保留可選元件：' + ($present -join '、')) }
    }
    $dataDir = Join-Path $paths.Root 'data'
    if (Test-Path -LiteralPath $dataDir) {
      $c = Resolve-Choice $Data "要一起刪除設定與翻譯快取嗎？（$dataDir）"
      if ($c -eq 'remove') { if (Remove-Dir $dataDir) { Say '已刪除設定與翻譯快取' } else { $ok = $false } }
      else { Say "保留設定與翻譯快取：$dataDir" }
    }
  } finally { $lock.Dispose() }
  foreach ($d in @($paths.App, $logs, $paths.Root)) {
    if ((Test-Path -LiteralPath $d) -and -not (Get-ChildItem -LiteralPath $d -Force | Select-Object -First 1)) { Remove-Item -LiteralPath $d -Force -ErrorAction SilentlyContinue }
  }
  if ($ok) { Say 'Yakuru 已移除。'; return 0 }
  return 1
}

# ---- -ResultFile 與「最後一步」頁 ----
function New-RandomName { return [guid]::NewGuid().ToString('N').Substring(0, 12) }

# 先寫暫存檔再改名（UTF-8 沒有 BOM）；和 install.ps1 的 Write-FileAtomic 相同
function Write-FileAtomic([string]$Path, [string]$Text) {
  $tmp = "$Path.tmp-" + (New-RandomName)
  [IO.File]::WriteAllText($tmp, $Text, (New-Object Text.UTF8Encoding $false))
  if (Test-Path -LiteralPath $Path) { [IO.File]::Replace($tmp, $Path, [NullString]::Value) } else { [IO.File]::Move($tmp, $Path) }
}

# 結束代碼 → 結果：0＝removed、2＝locked、其他＝failed（error＝Say-Fail 記下的每一條，一行一項；沒記到就寫結束代碼）
function Get-UninstallResult([int]$Code) {
  $outcome = switch ($Code) { 0 { 'removed' } 2 { 'locked' } default { 'failed' } }
  $err = $null
  if ($outcome -eq 'failed') { $err = if ($script:Failures.Count) { @($script:Failures) -join "`n" } else { "移除沒有完成（結束代碼 $Code）。" } }
  if ($outcome -eq 'locked') { $err = '另一個 Yakuru 的安裝、移除或更新正在進行，請等它結束再試一次。' }
  return [ordered]@{ outcome = $outcome; warnings = @($script:Warnings); error = $err }
}

function Write-UninstallResult([string]$Path, [int]$Code) {
  if ([string]::IsNullOrEmpty($Path)) { return }
  try { Write-FileAtomic $Path (([pscustomobject](Get-UninstallResult $Code) | ConvertTo-Json -Depth 3 -Compress) + "`n") }
  catch { Write-Host ('寫不出結果檔：' + $_.Exception.Message) }
}

# 「最後一步」頁的內容：靜態 HTML，不引用任何外部資源（寫在這支裡：移除時版本資料夾會被刪掉，不另外讀檔）
function Get-RemovedPageHtml {
  return @'
<!DOCTYPE html>
<html lang="zh-Hant">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Yakuru 已經移除——還剩最後一步</title>
<style>
  body { margin: 0; background: #f6f5fb; color: #1f1d2b; font: 16px/1.7 "Segoe UI", "Microsoft JhengHei UI", "Microsoft JhengHei", sans-serif; }
  main { max-width: 720px; margin: 48px auto; padding: 32px 40px; background: #fff; border-radius: 12px; box-shadow: 0 1px 4px rgba(0,0,0,.08); }
  h1 { margin: 0 0 16px; color: #7c3aed; font-size: 26px; line-height: 1.4; }
  ol { padding-left: 1.6em; }
  li { margin: 10px 0; }
  b { color: #5b21b6; }
  .note { margin-top: 24px; padding: 12px 16px; background: #f3efff; border-radius: 8px; color: #3b3552; }
  @media (prefers-color-scheme: dark) {
    body { background: #18161f; color: #e8e6f0; }
    main { background: #221f2c; box-shadow: none; }
    h1 { color: #b9a2ff; }
    b { color: #c4b5fd; }
    .note { background: #2e2350; color: #ddd6f3; }
  }
</style>
</head>
<body>
<main>
<h1>Yakuru 已經移除——還剩最後一步</h1>
<p>電腦上的 Yakuru 程式已經移除，但瀏覽器裡的 Yakuru 腳本還在，要自己手動刪掉：</p>
<ol>
  <li>點瀏覽器右上角的 <b>Tampermonkey</b> 圖示 →「<b>管理面板</b>」。</li>
  <li>找到 <b>Yakuru</b> 那一列，按最右邊的<b>垃圾桶</b>。</li>
  <li>到「<b>垃圾桶</b>」分頁可以永久刪除（不做也沒關係）。</li>
</ol>
<p class="note">不刪的話，腳本會留在瀏覽器裡但連不到伺服器，不會有作用。</p>
</main>
</body>
</html>
'@
}

# 開啟的動作（測試注入替身，不真的開瀏覽器）；和 install.ps1 的 $DefaultOpenUrl 同一個做法
$DefaultOpenUrl = { param([string]$Url) Start-Process $Url }

# 要不要開「最後一步」頁：只有 removed（結束代碼 0）；show＝一定開、skip＝不開、auto＝能互動才開（CanAsk 給測試注入）
function Test-ShowRemovedPage([int]$Code, [string]$FinalPage, [scriptblock]$CanAsk = { Test-CanAsk }) {
  if ($Code -ne 0 -or $FinalPage -eq 'skip') { return $false }
  if ($FinalPage -eq 'show') { return $true }
  return [bool](& $CanAsk)
}

# 寫 %TEMP%\yakuru-removed.html 並開啟；回寫出的路徑。失敗只印出來（移除本身已經完成）
function Show-RemovedPage([scriptblock]$OpenUrl = $DefaultOpenUrl) {
  try {
    $f = Join-Path ([IO.Path]::GetTempPath()) 'yakuru-removed.html'
    Write-FileAtomic $f (Get-RemovedPageHtml)
    & $OpenUrl $f
    return $f
  } catch { Write-Host ('打不開「最後一步」的說明頁：' + $_.Exception.Message); return $null }
}

# 移除做完之後：寫結果檔、需要時開「最後一步」頁。回 $true＝開了頁
function Complete-Uninstall {
  param([int]$Code, [string]$ResultFile, [string]$FinalPage = 'auto', [scriptblock]$CanAsk = { Test-CanAsk }, [scriptblock]$OpenUrl = $DefaultOpenUrl)
  Write-UninstallResult $ResultFile $Code
  if (Test-ShowRemovedPage $Code $FinalPage $CanAsk) { return ($null -ne (Show-RemovedPage $OpenUrl)) }
  return $false
}

if ($MyInvocation.InvocationName -ne '.') {
  try {
    $code = Invoke-Uninstall -Components $Components -Data $Data -StartMenuDir $StartMenuDir -RunKey $RunKey -UninstallKey $UninstallKey
    $code = [int]@($code)[-1]
  } catch { Say-Fail ('移除時出錯：' + $_.Exception.Message); $code = 1 }
  [void](Complete-Uninstall -Code $code -ResultFile $ResultFile -FinalPage $FinalPage)
  if ($code -eq 0 -and $script:NeedsAttention -and $env:IMT_FROM_CMD -eq '1') { $code = 10 }   # 從 uninstall.cmd 執行：讓它停住（見檔頭）
  exit $code
}
