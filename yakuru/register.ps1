# Yakuru 把公開版的安裝登記到系統（plans/imt-lite-startmenu-register.md）。這是唯一一份實作：install.ps1 第一次安裝時、
# 系統匣更新確定成功時都執行這支（以腳本方式呼叫、帶具名參數，不點來源）：
#   powershell -NoProfile -ExecutionPolicy Bypass -File register.ps1 -AppDir <%LOCALAPPDATA%\Yakuru\app> -VersionDir <versions 底下的資料夾名> -Version <x.y.z>
#     [-StartMenuDir <資料夾>] [-UninstallKey <登錄位置>] [-ParentPid <行程編號>]
# 做三件事，每件都可以重複執行：
#   1. 固定移除入口（放在 versions\ 之外，換版後仍然有效）：versions\<VersionDir>\uninstall.cmd → app\uninstall.cmd、
#      versions\<VersionDir>\uninstall-entry.ps1 → app\uninstall.ps1、versions\<VersionDir>\uninstall.vbs → app\uninstall.vbs（先寫暫存檔再改名）。
#      uninstall.vbs 是移除視窗的入口（隱藏執行 app\uninstall.ps1 -Gui，不開命令視窗）：「移除 Yakuru」捷徑與登記的 UninstallString 都是
#      wscript.exe "<app>\uninstall.vbs"。這一版沒有 uninstall.vbs（改成視窗之前的版本）→ 兩者照舊用 cmd.exe 執行 app\uninstall.cmd。
#      圖示也照同一個做法放在固定位置：versions\<VersionDir>\assets\yakuru.ico → app\yakuru.ico；兩個捷徑的圖示與登記的 DisplayIcon 都指它。
#      圖示不算登記的一部分，放不成也不算失敗：這一版沒有圖示檔 → 捷徑與 DisplayIcon 退回 wscript.exe 的圖示（app\ 裡以前放的那份也不用）；
#      有圖示檔但這一次複製失敗 → 沿用 app\ 裡上一次放的那份，連那份也沒有才退回 wscript.exe。
#   2. 開始功能表資料夾 <StartMenuDir>\Yakuru\：Yakuru.lnk（啟動，和以前 install.ps1 建的單一捷徑相同）、移除 Yakuru.lnk
#      （wscript.exe 執行 app\uninstall.vbs；見上面）；舊的單一捷徑 <StartMenuDir>\Yakuru.lnk 指向這個安裝的 launch.vbs 才刪（指向別處的不動）。
#   3. 向 Windows 登記（「設定 → 應用程式」）：目前使用者的 HKCU\Software\Microsoft\Windows\CurrentVersion\Uninstall\Yakuru
#      （不寫 HKLM、不需要系統管理員）。InstallDate 已經有值就保留。
# 不覆寫別人的：同名捷徑已經存在而指向別處、或登記已經存在而 InstallLocation 不是這個 app\ → 那一項不寫、印出來並算失敗（其他項照做）。
#   移除捷徑指向這個安裝的 app\uninstall.vbs 或 app\uninstall.cmd 都算自己的（改成視窗之前做的捷徑會被換成新的）。
#   登記沒有 InstallLocation（寫到一半被中斷的殘留）：沒有 DisplayName 或 DisplayName 是 Yakuru 才接手（見 Test-OwnedRegistration）。
# 固定移除入口不在（這一次沒放成、以前也沒有）→ 不建移除捷徑、不寫登記（不讓它們指向不存在的檔）；啟動捷徑沒建成 → 不刪舊的單一捷徑。
# -StartMenuDir：預設開始功能表的「程式集」；-UninstallKey：預設上面那個登錄位置（兩個都是測試用）。
# -ParentPid：每做一件事之前先確認那個行程還在，不在就停下、不再改任何東西（系統匣呼叫時帶自己的行程編號）。
# 結束代碼：0＝三件都做完；1＝有任何一件失敗、衝突或停下（印出是哪一件）。被點來源（. .\register.ps1）時只定義函式、不執行。
# 不認得的參數（打錯字、這一版沒有的參數）：PowerShell 綁參數時就報錯（畫面寫出是哪一個），腳本完全不執行、什麼都不建，結束代碼 1（[CmdletBinding()]）。
[CmdletBinding()]
param(
  [string]$AppDir,
  [string]$VersionDir,
  [string]$Version,
  [string]$StartMenuDir,
  [string]$UninstallKey = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\Yakuru',
  [int]$ParentPid = 0
)

$ErrorActionPreference = 'Stop'

$DefaultUninstallKey = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\Yakuru'
$MenuFolderName = 'Yakuru'
$LaunchShortcutName = 'Yakuru.lnk'          # 也是舊版的單一捷徑的檔名（<StartMenuDir>\Yakuru.lnk）
$RemoveShortcutName = '移除 Yakuru.lnk'      # 和 uninstall.ps1 相同
$DisplayName = 'Yakuru'
$Publisher = 'Yakuru contributors'           # LICENSE 的著作權人
$AboutUrl = 'https://github.com/me7fun/BrowserTranslate'   # README 的 Releases 所在的儲存庫

function Say([string]$Text) { Write-Host $Text }

# versions\ 底下的資料夾名：和 install.ps1 的 Read-CurrentJson、launch.vbs、ImtTray.cs 的 UpdateLogic.IsSafeDirName 相同
function Test-SafeDirName([string]$D) { return ($D -cmatch '^[A-Za-z0-9][A-Za-z0-9._+-]*$') -and -not $D.Contains('..') }

function Get-NormPath([string]$P) { return [IO.Path]::GetFullPath($P).TrimEnd('\') }

function Test-SamePath([string]$A, [string]$B) {
  if ([string]::IsNullOrEmpty($A) -or [string]::IsNullOrEmpty($B)) { return $false }
  try { return (Get-NormPath $A) -ieq (Get-NormPath $B) } catch { return $false }
}

# 移除用的命令列：開始功能表的「移除 Yakuru」與登記的 UninstallString 都用這一個。
#   $UseVbs（app\uninstall.vbs 可用）→ wscript.exe "<app>\uninstall.vbs"（移除視窗）；否則 cmd.exe /d /s /c ""<app>\uninstall.cmd""（/s：cmd 只拿掉最外層那一對引號）
function Get-UninstallCommand([string]$AppDir, [bool]$UseVbs = $false) {
  if ($UseVbs) {
    $exe = Join-Path $env:SystemRoot 'System32\wscript.exe'
    $a = '"' + (Join-Path $AppDir 'uninstall.vbs') + '"'
  } else {
    $exe = Join-Path $env:SystemRoot 'System32\cmd.exe'
    $a = '/d /s /c ""' + (Join-Path $AppDir 'uninstall.cmd') + '""'
  }
  return [pscustomobject]@{ Exe = $exe; Arguments = $a; CommandLine = '"' + $exe + '" ' + $a }
}

# 移除捷徑屬於這個安裝的判斷用的檔：app\uninstall.vbs 或 app\uninstall.cmd（和 uninstall.ps1 的 Remove-ImtShortcuts 相同）
function Get-RemoveOwners([string]$AppDir) { return @((Join-Path $AppDir 'uninstall.vbs'), (Join-Path $AppDir 'uninstall.cmd')) }

# 捷徑是不是指向這個安裝：引數裡有加了引號的那個檔（給好幾個時任一個）的完整路徑（和 uninstall.ps1 的 Remove-Shortcut／Test-OwnsRunValue 同一個判斷）。讀不到＝不是
function Test-LinkPointsTo([string]$LinkPath, [string[]]$File) {
  try { $a = [string](New-Object -ComObject WScript.Shell).CreateShortcut($LinkPath).Arguments } catch { return $false }
  if ([string]::IsNullOrEmpty($a)) { return $false }
  foreach ($f in $File) { if ($a.ToLowerInvariant().Contains(('"' + $f + '"').ToLowerInvariant())) { return $true } }
  return $false
}

# 建立或更新捷徑（WScript.Shell，和以前 install.ps1 的 New-Shortcut 同一種寫法）。同名的捷徑已經存在而不是指向 $Owner（其中一個）→ 不覆寫、回 $false
function Set-OwnShortcut {
  param([string]$LinkPath, [string[]]$Owner, [string]$Target, [string]$Arguments, [string]$WorkDir, [string]$Description, [string]$IconLocation)
  if ((Test-Path -LiteralPath $LinkPath) -and -not (Test-LinkPointsTo $LinkPath $Owner)) {
    Say "已經有另一個同名的項目（不是指向這個安裝），不覆寫：$LinkPath"
    return $false
  }
  $lnk = (New-Object -ComObject WScript.Shell).CreateShortcut($LinkPath)
  $lnk.TargetPath = $Target
  $lnk.Arguments = $Arguments
  $lnk.WorkingDirectory = $WorkDir
  $lnk.Description = $Description
  $lnk.WindowStyle = 1   # 一般大小的視窗（移除時要看得到問題）
  if ($IconLocation) { $lnk.IconLocation = $IconLocation }
  $lnk.Save()
  return $true
}

# 捷徑與登記用的圖示（「<檔案>,<索引>」）。$UseIco＝這一版有圖示檔（versions\<VersionDir>\assets\yakuru.ico）：
#   有而且 app\yakuru.ico 在（這一次放好的；這一次複製失敗時是上一次放的那份）→ 用它；否則用 wscript.exe 的圖示（改版前的樣子）
function Get-IconLocation([string]$AppDir, [bool]$UseIco) {
  $ico = Join-Path $AppDir 'yakuru.ico'
  if ($UseIco -and (Test-Path -LiteralPath $ico -PathType Leaf)) { return $ico + ',0' }
  return (Join-Path $env:SystemRoot 'System32\wscript.exe') + ',0'
}

function New-RandomName { return [guid]::NewGuid().ToString('N').Substring(0, 12) }

# 先複製成同資料夾的暫存檔再改名（暫存檔名 <檔名>.tmp-<隨機>：install.ps1 的 Remove-Leftovers 會清掉上次中斷留下的）
function Copy-FileAtomic([string]$From, [string]$To) {
  $tmp = "$To.tmp-" + (New-RandomName)
  try {
    [IO.File]::Copy($From, $tmp)
    if (Test-Path -LiteralPath $To) { [IO.File]::Replace($tmp, $To, [NullString]::Value) } else { [IO.File]::Move($tmp, $To) }
  } finally {
    if (Test-Path -LiteralPath $tmp) { Remove-Item -LiteralPath $tmp -Force -ErrorAction SilentlyContinue }
  }
}

# 資料夾裡所有檔的大小（KB，無條件進位；登記的 EstimatedSize 是 DWORD，超過就封頂）
function Get-DirSizeKB([string]$Dir) {
  $sum = [long]0
  foreach ($f in @(Get-ChildItem -LiteralPath $Dir -Recurse -File -Force -ErrorAction SilentlyContinue)) { $sum += $f.Length }
  $kb = [long][Math]::Ceiling($sum / 1024.0)
  if ($kb -gt [int]::MaxValue) { $kb = [int]::MaxValue }
  return [int]$kb
}

# 已經存在的登記是不是這個安裝的（可以覆寫或刪除）。規則和 uninstall.ps1 的 Test-OwnedRegistration 相同（兩邊要一起改）：
#   InstallLocation 有值 → 是這個 app\ 才算；沒有 InstallLocation（登記寫到一半被中斷的殘留）→ 沒有 DisplayName、或 DisplayName 是 Yakuru 才算
function Test-OwnedRegistration([string]$Key, [string]$AppDir) {
  $p = Get-ItemProperty -LiteralPath $Key -ErrorAction SilentlyContinue
  $loc = [string]$p.InstallLocation
  if (-not [string]::IsNullOrEmpty($loc)) { return (Test-SamePath $loc $AppDir) }
  $names = @((Get-Item -LiteralPath $Key).Property)
  return ($names -notcontains 'DisplayName') -or ([string]$p.DisplayName -ceq $DisplayName)
}

# 寫登記。已經存在而不是這個安裝的（Test-OwnedRegistration）→ 不覆寫、回 $false。
# 機碼一建立（或接手殘留）就先寫 InstallLocation，縮短「機碼在、卻認不出是誰的」的時間
function Set-Registration([string]$Key, [string]$AppDir, [string]$Version, [string]$IconLocation, [bool]$UseVbs = $false) {
  if ([string]::IsNullOrEmpty($IconLocation)) { $IconLocation = (Join-Path $env:SystemRoot 'System32\wscript.exe') + ',0' }
  if (Test-Path -LiteralPath $Key) {
    if (-not (Test-OwnedRegistration $Key $AppDir)) {
      $p = Get-ItemProperty -LiteralPath $Key -ErrorAction SilentlyContinue
      Say "已經有另一個同名的項目（登記的名稱「$([string]$p.DisplayName)」、安裝位置「$([string]$p.InstallLocation)」，不是這個安裝），不覆寫：$Key"
      return $false
    }
  } else {
    New-Item -Path $Key -Force | Out-Null   # 只在不存在時建（對已存在的機碼用 -Force 會清掉它的值）
  }
  New-ItemProperty -LiteralPath $Key -Name InstallLocation -Value $AppDir -PropertyType String -Force | Out-Null
  $date = [string](Get-ItemProperty -LiteralPath $Key -Name InstallDate -ErrorAction SilentlyContinue).InstallDate
  if ([string]::IsNullOrEmpty($date)) { $date = (Get-Date).ToString('yyyyMMdd') }
  $cmd = Get-UninstallCommand $AppDir $UseVbs
  $strings = [ordered]@{
    DisplayName     = $DisplayName
    DisplayVersion  = $Version
    Publisher       = $Publisher
    InstallLocation = $AppDir
    InstallDate     = $date
    DisplayIcon     = $IconLocation
    UninstallString = $cmd.CommandLine
    URLInfoAbout    = $AboutUrl
  }
  foreach ($n in $strings.Keys) { New-ItemProperty -LiteralPath $Key -Name $n -Value $strings[$n] -PropertyType String -Force | Out-Null }
  $dwords = [ordered]@{ NoModify = 1; NoRepair = 1; EstimatedSize = (Get-DirSizeKB $AppDir) }
  foreach ($n in $dwords.Keys) { New-ItemProperty -LiteralPath $Key -Name $n -Value $dwords[$n] -PropertyType DWord -Force | Out-Null }
  return $true
}

function Test-ParentAlive([int]$ParentPid) {
  if ($ParentPid -le 0) { return $true }
  return $null -ne (Get-Process -Id $ParentPid -ErrorAction SilentlyContinue)
}

# ---- 主流程：回結束代碼 ----
function Invoke-Register {
  param([string]$AppDir, [string]$VersionDir, [string]$Version, [string]$StartMenuDir, [string]$UninstallKey, [int]$ParentPid = 0)
  if ([string]::IsNullOrEmpty($AppDir) -or -not (Test-SafeDirName $VersionDir) -or -not ($Version -cmatch '^\d+\.\d+\.\d+$')) {
    Say "登記的參數不對（-AppDir「$AppDir」、-VersionDir「$VersionDir」、-Version「$Version」）。"
    return 1
  }
  $AppDir = Get-NormPath $AppDir
  $vdir = Join-Path (Join-Path $AppDir 'versions') $VersionDir
  if (-not (Test-Path -LiteralPath $vdir -PathType Container)) { Say "找不到版本資料夾：$vdir"; return 1 }
  if ([string]::IsNullOrEmpty($StartMenuDir)) { $StartMenuDir = [Environment]::GetFolderPath('Programs') }
  if ([string]::IsNullOrEmpty($UninstallKey)) { $UninstallKey = $DefaultUninstallKey }
  $stopMsg = "呼叫這支登記的程式（行程 $ParentPid）已經結束，停下不做"
  $failed = @()
  $entryCmd = Join-Path $AppDir 'uninstall.cmd'
  $entryPs = Join-Path $AppDir 'uninstall.ps1'
  $entryVbs = Join-Path $AppDir 'uninstall.vbs'

  # 1. 固定移除入口
  if (-not (Test-ParentAlive $ParentPid)) { Say "$stopMsg（固定移除入口、開始功能表、登記都沒有動）。"; return 1 }
  try {
    $srcCmd = Join-Path $vdir 'uninstall.cmd'
    $srcPs = Join-Path $vdir 'uninstall-entry.ps1'
    $miss = @(@($srcCmd, $srcPs) | Where-Object { -not (Test-Path -LiteralPath $_ -PathType Leaf) } | ForEach-Object { Split-Path $_ -Leaf })
    if ($miss.Count) {
      Say ("固定移除入口沒有放：版本資料夾裡少了 " + ($miss -join '、') + "（$vdir）")
      $failed += '固定移除入口'
    } else {
      Copy-FileAtomic $srcCmd $entryCmd
      Copy-FileAtomic $srcPs $entryPs
      Say "已放好固定移除入口：$entryCmd"
    }
  } catch { Say ('放固定移除入口失敗：' + $_.Exception.Message); $failed += '固定移除入口' }
  $entryOk = (Test-Path -LiteralPath $entryCmd -PathType Leaf) -and (Test-Path -LiteralPath $entryPs -PathType Leaf)
  # 移除視窗的入口（第三個檔）：這一版有 uninstall.vbs 才放；放不成算固定移除入口失敗，捷徑與登記退回 uninstall.cmd（app\ 裡以前放的那份照舊可以用時才用它）
  $srcVbs = Join-Path $vdir 'uninstall.vbs'
  $hasVbs = Test-Path -LiteralPath $srcVbs -PathType Leaf
  if ($hasVbs -and $entryOk) {
    try { Copy-FileAtomic $srcVbs $entryVbs }
    catch { Say ('放移除視窗的入口 uninstall.vbs 失敗：' + $_.Exception.Message); $failed += '固定移除入口' }
  }
  $useVbs = $hasVbs -and $entryOk -and (Test-Path -LiteralPath $entryVbs -PathType Leaf)
  # 圖示（同一個做法放在固定位置；放不成不算失敗，見檔頭）
  $srcIco = Join-Path $vdir 'assets\yakuru.ico'
  $hasIco = Test-Path -LiteralPath $srcIco -PathType Leaf
  if ($hasIco) {
    try { Copy-FileAtomic $srcIco (Join-Path $AppDir 'yakuru.ico') }
    catch { Say ('放圖示檔失敗（捷徑與登記改用上一次放的圖示或 wscript.exe 的圖示）：' + $_.Exception.Message) }
  } else { Say "這一版沒有圖示檔（$srcIco）：捷徑與登記用 wscript.exe 的圖示。" }
  $iconLocation = Get-IconLocation $AppDir $hasIco

  # 2. 開始功能表資料夾
  if (-not (Test-ParentAlive $ParentPid)) { Say "$stopMsg（開始功能表、登記沒有動）。"; return 1 }
  try {
    if ([string]::IsNullOrEmpty($StartMenuDir)) { throw '找不到開始功能表的「程式集」資料夾' }
    $folder = Join-Path $StartMenuDir $MenuFolderName
    New-Item -ItemType Directory -Force -Path $folder | Out-Null
    $launch = Join-Path $AppDir 'launch.vbs'
    $launchLink = Join-Path $folder $LaunchShortcutName
    $launchOk = Set-OwnShortcut -LinkPath $launchLink -Owner $launch -Target (Join-Path $env:SystemRoot 'System32\wscript.exe') `
      -Arguments ('"' + $launch + '"') -WorkDir $AppDir -Description 'Yakuru' -IconLocation $iconLocation
    if ($launchOk) { Say "已建立開始功能表的捷徑：$launchLink" }
    $removeOk = $false
    if ($entryOk) {
      $cmd = Get-UninstallCommand $AppDir $useVbs
      $removeLink = Join-Path $folder $RemoveShortcutName
      # 工作目錄放在 Yakuru 資料夾之外（移除會刪掉 app\ 與空的 Yakuru\）
      $removeOk = Set-OwnShortcut -LinkPath $removeLink -Owner (Get-RemoveOwners $AppDir) -Target $cmd.Exe -Arguments $cmd.Arguments `
        -WorkDir (Split-Path (Split-Path $AppDir -Parent) -Parent) -Description '移除 Yakuru' -IconLocation $iconLocation
      if ($removeOk) { Say "已建立開始功能表的捷徑：$removeLink" }
    } else { Say '固定移除入口不在：沒有建立「移除 Yakuru」捷徑。' }
    $old = Join-Path $StartMenuDir $LaunchShortcutName
    if ($launchOk -and (Test-Path -LiteralPath $old -PathType Leaf)) {
      if (Test-LinkPointsTo $old $launch) { Remove-Item -LiteralPath $old -Force; Say "已刪除舊的捷徑：$old" }
      else { Say "舊位置的捷徑不是指向這個安裝，不刪：$old" }
    }
    if (-not ($launchOk -and $removeOk)) { $failed += '開始功能表' }
  } catch { Say ('建立開始功能表的捷徑失敗：' + $_.Exception.Message); $failed += '開始功能表' }

  # 3. 向 Windows 登記
  if (-not (Test-ParentAlive $ParentPid)) { Say "$stopMsg（登記沒有動）。"; return 1 }
  try {
    if (-not $entryOk) { Say '固定移除入口不在：沒有向 Windows 登記。'; $failed += '登記' }
    elseif (Set-Registration $UninstallKey $AppDir $Version $iconLocation $useVbs) { Say "已登記到 Windows 的「設定 → 應用程式」：$UninstallKey" }
    else { $failed += '登記' }
  } catch { Say ('向 Windows 登記失敗：' + $_.Exception.Message); $failed += '登記' }

  if ($failed.Count) { Say ('登記沒有全部完成：' + ($failed -join '、') + '沒有做好。'); return 1 }
  return 0
}

if ($MyInvocation.InvocationName -ne '.') {
  $code = Invoke-Register -AppDir $AppDir -VersionDir $VersionDir -Version $Version -StartMenuDir $StartMenuDir -UninstallKey $UninstallKey -ParentPid $ParentPid
  exit ([int]@($code)[-1])
}
