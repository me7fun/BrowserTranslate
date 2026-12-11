# imt-lite 移除腳本（plans/imt-lite-dist-stage3.md 3b）。移除的是 install.ps1 裝在 %LOCALAPPDATA%\imt-lite\ 的公開版：
#   powershell -ExecutionPolicy Bypass -File uninstall.ps1 [-Components ask|keep|remove] [-Data ask|keep|remove]
#
# 順序：拿更新鎖（拿不到＝安裝或更新在跑 → 停下、不動任何檔）→ 停止這個安裝的系統匣圖示與伺服器 →
#   移除開機啟動項（只移除指向這個安裝的 launch.vbs 的那一個）→ 清開始功能表的捷徑與「設定 → 應用程式」的登記（app\ 已經殘缺或被刪空也照樣清）→
#   刪 app\ 裡除了鎖檔以外的東西（程式、node\、launch.vbs、current.json、固定移除入口 uninstall.cmd／uninstall.ps1、捷徑用的圖示 yakuru.ico）→
#   刪公開版的伺服器紀錄檔（logs\server-release.log*；git clone 的紀錄檔不碰）→ 可選元件與 data\ → 最後才放鎖（鎖檔跟著消失）、刪空的 app\。
# 可選元件（python\、whisper-venv\、plamo\、models\、components\、downloads\）與 data\（設定與翻譯快取）各問一次才刪，預設保留；
#   -Components／-Data 給 keep 或 remove 就不問；不能互動時（-NonInteractive、輸入被導向）「ask」一律當成保留。
#   Python 是官方 NuGet 套件解開的（沒有安裝程式、不寫登錄檔），刪 python\ 資料夾就是移除。
#   注意：可選元件也給 git clone 的 imt-lite 用（同一個 %LOCALAPPDATA%\imt-lite），還在用 git clone 版就保留。
# 捷徑清三個位置：舊版的單一捷徑 <StartMenuDir>\imt-lite.lnk、新的資料夾 <StartMenuDir>\imt-lite\ 裡的 imt-lite.lnk 與 移除 imt-lite.lnk
#   （各自確認指向這個安裝的 launch.vbs／app\uninstall.cmd 才刪；資料夾空了就刪）。登記 HKCU\…\Uninstall\imt-lite 的 InstallLocation 是這個 app\ 才刪
#   （沒有 InstallLocation 的殘留：沒有 DisplayName 或 DisplayName 是 imt-lite 才刪，見 Test-OwnedRegistration）。
# -StartMenuDir：捷徑在哪個資料夾（預設開始功能表的「程式集」）；-RunKey：開機啟動項的登錄位置；-UninstallKey：解除安裝登記的登錄位置（後兩個測試用）。
# 從開始功能表或「設定 → 應用程式」移除時是經過固定移除入口 app\uninstall.ps1（uninstall-entry.ps1）先問一次確認再執行這支；直接執行這支不多問。
# 結束代碼：0＝完成、1＝有東西沒刪掉、2＝拿不到更新鎖。從 uninstall.cmd 執行（環境變數 IMT_FROM_CMD=1，經固定移除入口也會傳下來）時
#   另有 10＝移除完成、但印了需要使用者看的訊息（Say-Warn 印的：有不是這個安裝的捷徑或登記沒刪、讀不到捷徑、沒有找到安裝的程式），
#   uninstall.cmd 看到 10 會停住讓人看完、對外仍交出 0；直接執行這支時沒有 10。被點來源（. .\uninstall.ps1）時只定義函式、不執行。
param(
  [ValidateSet('ask', 'keep', 'remove')][string]$Components = 'ask',
  [ValidateSet('ask', 'keep', 'remove')][string]$Data = 'ask',
  [string]$StartMenuDir,
  [string]$RunKey = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run',
  [string]$UninstallKey = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\imt-lite'
)

$ErrorActionPreference = 'Stop'

$ShortcutName = 'imt-lite.lnk'             # 舊版的單一捷徑，也是新資料夾裡啟動捷徑的檔名（和 register.ps1 相同）
$MenuFolderName = 'imt-lite'
$RemoveShortcutName = '移除 imt-lite.lnk'
$RunName = 'imt-lite-tray'   # 和 install.ps1、tray\ImtTray.cs 的 Logic.ReleaseRunName 相同
$OptionalDirs = @('python', 'whisper-venv', 'plamo', 'models', 'components', 'downloads')

function Say([string]$Text) { Write-Host $Text }

# 需要使用者看的訊息（做完了但有東西要注意）：印法和 Say 一樣，另外記下來，結束時從 uninstall.cmd 執行就回 10（見檔頭）
$script:NeedsAttention = $false
function Say-Warn([string]$Text) { $script:NeedsAttention = $true; Write-Host $Text }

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
  Say '停止 imt-lite 的系統匣圖示與伺服器…'
  foreach ($id in $sel.Tray) { Stop-Process -Id $id -Force -ErrorAction SilentlyContinue }
  $deadline = (Get-Date).AddSeconds(20)
  while ((Get-Date) -lt $deadline) {
    $alive = @($sel.Server | Where-Object { Get-Process -Id $_ -ErrorAction SilentlyContinue })
    if (-not $alive.Count) { break }
    Start-Sleep -Milliseconds 300
  }
  foreach ($id in $sel.Tree) { Stop-Process -Id $id -Force -ErrorAction SilentlyContinue }
}

# 捷徑的引數裡有加了引號的 $OwnerFile（這個安裝的 launch.vbs 或 app\uninstall.cmd）才刪；讀不到捷徑內容就不刪
function Remove-Shortcut([string]$LinkPath, [string]$OwnerFile) {
  if (-not (Test-Path -LiteralPath $LinkPath)) { return }
  try {
    $args0 = (New-Object -ComObject WScript.Shell).CreateShortcut($LinkPath).Arguments
  } catch { Say-Warn "讀不到捷徑的內容，不刪：$LinkPath"; return }
  if (-not (Test-OwnsRunValue $args0 $OwnerFile)) { Say-Warn "捷徑不是指向這個安裝，不刪：$LinkPath"; return }
  Remove-Item -LiteralPath $LinkPath -Force
  Say "已刪除捷徑：$LinkPath"
}

# 開始功能表的三個位置：舊版的單一捷徑、新資料夾裡的啟動與移除捷徑；資料夾空了就刪
function Remove-ImtShortcuts([string]$StartMenuDir, $Paths) {
  $folder = Join-Path $StartMenuDir $MenuFolderName
  Remove-Shortcut (Join-Path $StartMenuDir $ShortcutName) $Paths.Launch
  Remove-Shortcut (Join-Path $folder $ShortcutName) $Paths.Launch
  Remove-Shortcut (Join-Path $folder $RemoveShortcutName) (Join-Path $Paths.App 'uninstall.cmd')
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
#   InstallLocation 有值 → 是這個 app\ 才算；沒有 InstallLocation（登記寫到一半被中斷的殘留）→ 沒有 DisplayName、或 DisplayName 是 imt-lite 才算
function Test-OwnedRegistration([string]$Key, [string]$AppDir) {
  $p = Get-ItemProperty -LiteralPath $Key -ErrorAction SilentlyContinue
  $loc = [string]$p.InstallLocation
  if (-not [string]::IsNullOrEmpty($loc)) { return (Test-SamePath $loc $AppDir) }
  $names = @((Get-Item -LiteralPath $Key).Property)
  return ($names -notcontains 'DisplayName') -or ([string]$p.DisplayName -ceq 'imt-lite')
}

# 「設定 → 應用程式」的登記：是這個安裝的（Test-OwnedRegistration）才刪
function Remove-Registration([string]$Key, [string]$AppDir) {
  if ([string]::IsNullOrEmpty($Key) -or -not (Test-Path -LiteralPath $Key)) { return }
  if (-not (Test-OwnedRegistration $Key $AppDir)) {
    $p = Get-ItemProperty -LiteralPath $Key -ErrorAction SilentlyContinue
    Say-Warn "「設定 → 應用程式」裡的 imt-lite 登記不是這個安裝的（名稱「$([string]$p.DisplayName)」、安裝位置「$([string]$p.InstallLocation)」），不刪：$Key"
    return
  }
  Remove-Item -LiteralPath $Key -Recurse -Force
  Say '已從「設定 → 應用程式」移除 imt-lite 的登記'
}

function Remove-Dir([string]$Path) {
  if (-not (Test-Path -LiteralPath $Path)) { return $true }
  for ($i = 0; $i -lt 3; $i++) {
    try { Remove-Item -LiteralPath $Path -Recurse -Force; return $true } catch { Start-Sleep -Seconds 2 }
  }
  Say "刪不掉（可能有檔案還在使用中）：$Path"
  return $false
}

function Invoke-Uninstall {
  param([string]$Components = 'ask', [string]$Data = 'ask', [string]$StartMenuDir, [string]$RunKey, [string]$UninstallKey, [scriptblock]$OnPhase)
  if ([string]::IsNullOrEmpty($env:LOCALAPPDATA)) { Say '找不到 LOCALAPPDATA 環境變數。'; return 1 }
  $paths = Get-InstallPaths (Join-Path $env:LOCALAPPDATA 'imt-lite')
  if (-not $StartMenuDir) { $StartMenuDir = [Environment]::GetFolderPath('Programs') }
  $ok = $true

  # 整段破壞性動作都拿著更新鎖（鎖檔在 app\ 裡：先清掉 app\ 裡除了鎖檔以外的東西，可選元件與 data\ 處理完才放鎖；
  # 鎖用「關閉時刪除」開，放鎖的同時鎖檔就不見，接著再刪空的 app\）
  $hadApp = Test-Path -LiteralPath $paths.App
  New-Item -ItemType Directory -Force -Path $paths.App | Out-Null
  $lock = Open-UninstallLock $paths.Lock
  if ($null -eq $lock) { Say '另一個 imt-lite 的安裝、移除或更新正在進行，請等它結束再試一次。'; return 2 }
  $logs = Join-Path $paths.Root 'logs'
  try {
    $installed = $hadApp -and @(Get-ChildItem -LiteralPath $paths.App -Force | Where-Object { $_.Name -ne 'update.lock' }).Count -gt 0
    if ($installed) {
      Stop-ImtProcesses $paths.App
      $v = (Get-ItemProperty -Path $RunKey -Name $RunName -ErrorAction SilentlyContinue).$RunName
      if (Test-OwnsRunValue $v $paths.Launch) { Remove-ItemProperty -Path $RunKey -Name $RunName; Say '已移除開機自動啟動' }
    }
    # 捷徑與登記：app\ 已經殘缺或被刪空也照樣清（各自確認是這個安裝的才刪）；刪不掉只算「有東西沒刪掉」，其他照做
    try { Remove-ImtShortcuts $StartMenuDir $paths } catch { Say ('刪除開始功能表的捷徑失敗：' + $_.Exception.Message); $ok = $false }
    try { Remove-Registration $UninstallKey $paths.App } catch { Say ('移除「設定 → 應用程式」的登記失敗：' + $_.Exception.Message); $ok = $false }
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
      $c = Resolve-Choice $Components ('要一起刪除可選元件嗎？（' + ($present -join '、') + '；git clone 版的 imt-lite 也會用到）')
      if ($c -eq 'remove') {
        foreach ($d in $present) { if (-not (Remove-Dir (Join-Path $paths.Root $d))) { $ok = $false } }
        Say '已刪除可選元件'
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
  if ($ok) { Say 'imt-lite 已移除。'; return 0 }
  return 1
}

if ($MyInvocation.InvocationName -ne '.') {
  $code = Invoke-Uninstall -Components $Components -Data $Data -StartMenuDir $StartMenuDir -RunKey $RunKey -UninstallKey $UninstallKey
  $code = [int]@($code)[-1]
  if ($code -eq 0 -and $script:NeedsAttention -and $env:IMT_FROM_CMD -eq '1') { $code = 10 }   # 從 uninstall.cmd 執行：讓它停住（見檔頭）
  exit $code
}
