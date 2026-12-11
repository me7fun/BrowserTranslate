# Yakuru 安裝腳本（plans/imt-lite-dist-stage3.md 3b）。放在 Release zip 的根目錄：解開 zip 後執行
#   powershell -ExecutionPolicy Bypass -File install.ps1 [-ImportFrom <舊的 imt-lite 資料夾>] [-NoStart] [-Autostart]
#
# 裝到 %LOCALAPPDATA%\Yakuru\app\（不需要系統管理員權限、不改 PATH）。登錄只寫目前使用者（HKCU）的兩個位置：
#   第一次安裝時的解除安裝登記 HKCU\Software\Microsoft\Windows\CurrentVersion\Uninstall\Yakuru（出現在 Windows「設定 → 應用程式」），
#   與 -Autostart 時的開機啟動項 HKCU\Software\Microsoft\Windows\CurrentVersion\Run 的 yakuru-tray。
#   versions\<版本>\  這個 zip 的內容（先放 versions\.staging-<隨機>\、照 release.json 的清單核對完整才改名；不原地覆蓋任何已存在的資料夾）
#   launch.vbs        固定入口（捷徑、開機啟動都指向它）；current.json 最後才寫（{ version, dir }）
#   uninstall.cmd、uninstall.ps1  固定移除入口（versions\<版本>\ 的 uninstall.cmd、uninstall-entry.ps1；開始功能表的「移除 Yakuru」與登記都指向它）
#   node\             電腦上沒有夠新的 Node 時才下載官方免安裝版（寫死版本與 SHA-256，雜湊不符就停、不安裝）
#   update.lock       整個安裝過程都拿著（拿不到＝另一個安裝、移除或更新在跑 → 停下、不動任何檔）
# 第一次安裝裝好後執行裝好的那一版的 register.ps1（plans/imt-lite-startmenu-register.md）：放固定移除入口、建開始功能表的 Yakuru 資料夾
#   （Yakuru.lnk 啟動、移除 Yakuru.lnk）、刪舊版的單一捷徑、寫上面的解除安裝登記；失敗只提示，不算安裝失敗。
# 已經安裝過（有 current.json；plans/imt-lite-dist-stage3.md 3b 第 4 點、3d）：不自己切換。新的那份一樣先放暫存、核對完整，
#   改名成 versions\<版本>\（同一版的修復放 versions\<版本>-<時間戳>\），寫交易紀錄 update.json（staged，來源標成 install），
#   放掉鎖，然後叫系統匣套用（launch.vbs -ApplyStaged：圖示沒在跑就啟動它；已經在跑就由新開的那一個通知它）——
#   之後的備份設定、停伺服器、切換、健康檢查、失敗回復全部由系統匣的更新交易做（tray\ImtTray.cs 的 Updater）。
#   這時不執行 register.ps1、不動開始功能表與登記（新版確定能跑之後才由系統匣同步）。
#   -NoStart：不啟動任何東西，只通知已經在跑的圖示；圖示沒在跑時，下次開啟圖示會先套用。
#   上一次的更新還沒收尾（update.json 停在 switching／verifying／rollback-needs-restore）：不放新版，請先開圖示讓它處理完。
#   目前裝著的那一版的 release.json 沒有 updater 欄位（那一版的圖示不會套用 staged）：不放新版、不動任何檔，請先移除再安裝（結束代碼 3）。
# -ImportFrom：把舊資料夾（git clone 的 imt-lite）的 config.json 與 cache\ 複製到資料位置（%LOCALAPPDATA%\Yakuru\data\；已經有的檔不覆蓋）。
# -NodeZip：用已經下載好的 Node zip（離線安裝；一樣驗寫死的 SHA-256）。-StartMenuDir：開始功能表的 Yakuru 資料夾建在哪個資料夾底下
#   （預設開始功能表的「程式集」）。-UninstallKey：解除安裝登記的登錄位置（測試用，預設上面那個 HKCU 位置）。
# 結束代碼：0＝完成（第一次安裝裝好、或已安裝時新版放好並交給系統匣）、1＝失敗（沒有裝上）、2＝拿不到更新鎖或上一次的更新還沒收尾、
#   3＝目前安裝的版本不支援直接更新（要先移除）。
#   從 install.cmd 執行（環境變數 IMT_FROM_CMD=1）時另有 10＝做完了、但印了需要使用者看的訊息（Say-Warn 印的：伺服器沒有回應、
#   匯入、開始功能表與登記、開機啟動、啟動、通知圖示沒做好），install.cmd 看到 10 會停住讓人看完、對外仍交出 0；直接執行這支時沒有 10。
# -ResultFile <路徑>：結束前另外寫一份結果（JSON，見檔尾的 Get-InstallResult；setup.exe 隱藏執行這支，靠它決定最後一頁寫什麼），
#   旁邊再放一份同名加 .txt 的純文字版給 setup.exe 直接顯示。沒帶就不寫；帶不帶都不影響結束代碼與 IMT_FROM_CMD 的行為。
# 被點來源（. .\install.ps1）時只定義函式、不執行（test/install.test.js 用）。
# 不認得的參數（打錯字、這一版沒有的參數）：PowerShell 綁參數時就報錯（畫面寫出是哪一個），腳本完全不執行、什麼都不建，結束代碼 1（[CmdletBinding()]）。
[CmdletBinding()]
param(
  [string]$ImportFrom,
  [switch]$NoStart,
  [switch]$Autostart,
  [string]$NodeZip,
  [string]$StartMenuDir,
  [string]$UninstallKey = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\Yakuru',
  [string]$ResultFile
)

$ErrorActionPreference = 'Stop'

# ---- 寫死的 Node（nodejs.org 官方 Windows x64 免安裝 zip；v24 LTS）----
$NodeVersion = '24.24.0'
$NodeUrl = 'https://nodejs.org/dist/v24.24.0/node-v24.24.0-win-x64.zip'
$NodeSha256 = '97cde0e6f2bfc44422cdb37ea507ca06f257b8bd70852ee532d44684e46561fc'
$NodeInnerDir = 'node-v24.24.0-win-x64'
$MinNodeMajor = 24

$DefaultUninstallKey = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\Yakuru'   # 和 register.ps1、uninstall.ps1 相同
$RunKeyPath = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run'
$RunName = 'yakuru-tray'   # 和 tray\ImtTray.cs 的 Logic.ReleaseRunName 相同（系統匣選單的「開機自動啟動」開關同一個值）

function Get-InstallMessage([string]$Key) {
  switch ($Key) {
    'LockBusy' { return '另一個 Yakuru 的安裝、移除或更新正在進行，請等它結束再試一次。' }
    'UpdatePending' { return '上一次的更新還沒收尾：請先開啟 Yakuru 圖示（開始功能表的 Yakuru），讓它把上一次的更新處理完，再執行一次安裝。' }
    'Staged' { return '已經放好新版，交給右下角的 Yakuru 圖示套用：它會停止伺服器、換成新版、確認正常；不正常會自動回到原本的版本。結果會顯示在圖示的通知。' }
    'StagedNoStart' { return '已經放好新版（-NoStart：沒有啟動任何東西）。圖示已經在跑就會馬上套用；沒在跑的話，下次開啟 Yakuru 圖示時套用。' }
    'BrokenCurrent' { return '安裝資料不完整（current.json 讀不懂）：請先執行 uninstall.ps1 移除，再重新安裝。' }
    'NoUpdater' { return '目前安裝的版本不支援直接更新：請先執行 uninstall.ps1 移除（設定與可選元件可以保留），再執行這一份的 install.ps1 安裝。' }
  }
  return $Key
}

function Say([string]$Text) { Write-Host $Text }

# 需要使用者看的訊息（做完了但有東西沒做好）：印法和 Say 一樣，另外記下來，結束時從 install.cmd 執行就回 10（見檔頭）；
# 每一條也照順序留著，給 -ResultFile 的 warnings（不管是不是從 install.cmd 執行都記）。
# $Recorded：結果檔裡改記這一句（主控台印的「見上面的訊息」在 setup.exe 的畫面上看不到，結果檔要自己看得懂）；沒給就記 $Text
$script:NeedsAttention = $false
$script:Warnings = New-Object System.Collections.Generic.List[string]
function Say-Warn([string]$Text, [string]$Recorded) {
  $script:NeedsAttention = $true
  $script:Warnings.Add($(if ($Recorded) { $Recorded } else { $Text }))
  Write-Host $Text
}

# 沒有裝上的原因（結束代碼不是 0 之前印的那一句）：印法和 Say 一樣，另外記下來給 -ResultFile 的 error
$script:InstallError = $null
function Say-Error([string]$Text) { $script:InstallError = $Text; Write-Host $Text }

# 這一次的結果（給 -ResultFile）：installed＝第一次安裝裝好；staged＝已安裝、新版交給系統匣；stagedNoTray＝已安裝、新版放好但叫系統匣套用時出錯。
# 結束代碼不是 0 時一律當成 failed（見 Get-InstallResult）。SettingsOpened＝第一次安裝等到伺服器、打開了設定頁
$script:InstallOutcome = $null
$script:SettingsOpened = $false

# ---- Node ----
# 'v24.11.1' → 24；認不得 → $null
function Get-NodeMajor([string]$VersionText) {
  if ($VersionText -cmatch '^\s*v?(\d+)\.\d+\.\d+') { return [int]$Matches[1] }
  return $null
}

# 回 'path'（用 PATH 上的）／'app'（用 app\node 裡已經有的）／'download'
function Select-NodePlan([string]$PathNodeVersion, [string]$AppNodeVersion, [int]$MinMajor) {
  $p = Get-NodeMajor $PathNodeVersion
  if ($null -ne $p -and $p -ge $MinMajor) { return 'path' }
  $a = Get-NodeMajor $AppNodeVersion
  if ($null -ne $a -and $a -ge $MinMajor) { return 'app' }
  return 'download'
}

function Get-NodeVersionText([string]$Exe) {
  if (-not $Exe -or -not (Test-Path -LiteralPath $Exe -PathType Leaf)) { return '' }
  try { return [string](& $Exe --version 2>$null) } catch { return '' }
}

function Test-FileSha256([string]$Path, [string]$Expected) {
  $h = (Get-FileHash -Algorithm SHA256 -LiteralPath $Path).Hash
  return $h.ToLowerInvariant() -eq $Expected.ToLowerInvariant()
}

$DefaultDownloader = {
  param([string]$Url, [string]$Dest)
  [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
  $old = $ProgressPreference
  $ProgressPreference = 'SilentlyContinue'   # 進度列會讓 Invoke-WebRequest 慢好幾倍
  try { Invoke-WebRequest -Uri $Url -OutFile $Dest -UseBasicParsing } finally { $ProgressPreference = $old }
}

function New-RandomName { return [guid]::NewGuid().ToString('N').Substring(0, 12) }

# 下載（或用 -NodeZip 給的檔）→ 驗 SHA-256 → 解到 app\.node-staging-<隨機>\ → 搬成 app\node\。任何一步失敗都丟例外、不留半套
function Install-Node {
  param($Paths, [string]$LocalZip, [scriptblock]$Downloader = $DefaultDownloader, [string]$Url = $NodeUrl, [string]$Sha256 = $NodeSha256, [string]$InnerDir = $NodeInnerDir)
  $rand = New-RandomName
  $download = $null
  $stage = Join-Path $Paths.App ".node-staging-$rand"
  try {
    if ($LocalZip) {
      $zip = (Resolve-Path -LiteralPath $LocalZip).Path
    } else {
      $download = Join-Path $Paths.App ".node-download-$rand.zip"
      Say "下載 Node.js $NodeVersion（約 38 MB）：$Url"
      & $Downloader $Url $download
      $zip = $download
    }
    if (-not (Test-FileSha256 $zip $Sha256)) { throw "Node.js 的 zip 雜湊和預期的不符（預期 SHA-256 $Sha256），不安裝。" }
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    [IO.Compression.ZipFile]::ExtractToDirectory($zip, $stage)
    $inner = Join-Path $stage $InnerDir
    if (-not (Test-Path -LiteralPath (Join-Path $inner 'node.exe') -PathType Leaf)) { throw "Node.js 的 zip 裡找不到 $InnerDir\node.exe。" }
    if (Test-Path -LiteralPath $Paths.NodeDir) {
      $old = Join-Path $Paths.App ".node-old-$rand"
      Move-Item -LiteralPath $Paths.NodeDir -Destination $old
      Remove-Item -LiteralPath $old -Recurse -Force
    }
    Move-Item -LiteralPath $inner -Destination $Paths.NodeDir
  } finally {
    if (Test-Path -LiteralPath $stage) { Remove-Item -LiteralPath $stage -Recurse -Force -ErrorAction SilentlyContinue }
    if ($download -and (Test-Path -LiteralPath $download)) { Remove-Item -LiteralPath $download -Force -ErrorAction SilentlyContinue }
  }
}

# ---- 路徑 ----
function Get-InstallPaths([string]$Root) {
  $app = Join-Path $Root 'app'
  $nodeDir = Join-Path $app 'node'
  return [pscustomobject]@{
    Root     = $Root
    App      = $app
    Versions = Join-Path $app 'versions'
    Current  = Join-Path $app 'current.json'
    Lock     = Join-Path $app 'update.lock'
    Txn      = Join-Path $app 'update.json'
    Launch   = Join-Path $app 'launch.vbs'
    NodeDir  = $nodeDir
    NodeExe  = Join-Path $nodeDir 'node.exe'
  }
}

# 資料位置規則：和 data-dir.js 的 resolveDataDir、tray\ImtTray.cs 的 Logic.ResolveDataDir 相同（test/fixtures/data-dir-cases.json 三邊共用）
function Test-AbsoluteDataDir([string]$P) {
  if ([string]::IsNullOrEmpty($P)) { return $false }
  if (-not ($P -cmatch '^[A-Za-z]:[\\/]' -or $P -cmatch '^[\\/]{2}[^\\/]')) { return $false }
  if ($P -cmatch '^[\\/]{2}[?.][\\/]') { return $false }
  foreach ($seg in ($P -split '[\\/]')) {
    if ($seg -ne '' -and $seg -ne '.' -and $seg -ne '..' -and $seg -cmatch '[. ]$') { return $false }
  }
  return $true
}

function Resolve-DataDir([string]$ProgramDir, [string]$EnvDataDir, [bool]$ReleaseExists, [string]$LocalAppData) {
  if (Test-AbsoluteDataDir $EnvDataDir) { return [pscustomobject]@{ dir = $EnvDataDir; source = 'env' } }
  if ($ReleaseExists) {
    if (-not [string]::IsNullOrEmpty($LocalAppData)) { return [pscustomobject]@{ dir = ($LocalAppData -replace '[\\/]+$', '') + '\Yakuru\data'; source = 'release' } }
    return [pscustomobject]@{ dir = $ProgramDir; source = 'release-no-localappdata' }
  }
  return [pscustomobject]@{ dir = $ProgramDir; source = 'program' }
}

# ---- release.json ----
# 相對路徑：/ 分隔、每一段是一般檔名（不含 ..、反斜線、冒號，不以 / 開頭）
function Test-SafeRelPath([string]$P) {
  if ([string]::IsNullOrEmpty($P) -or $P.Length -gt 200) { return $false }
  if ($P -cmatch '[\\:]' -or $P.StartsWith('/')) { return $false }
  foreach ($seg in $P.Split('/')) {
    if ($seg -eq '.' -or $seg -eq '..' -or -not ($seg -cmatch '^[A-Za-z0-9_][A-Za-z0-9._+-]{0,127}$')) { return $false }
  }
  return $true
}

# 讀並驗證 release.json：回 { Version, Files = @({ Path, Size }) }；不合就丟例外
function Read-ReleaseManifest([string]$Dir) {
  $f = Join-Path $Dir 'release.json'
  if (-not (Test-Path -LiteralPath $f -PathType Leaf)) { throw "找不到 release.json：請先把 Release 的 zip 整個解開，再執行解開後資料夾裡的 install.ps1（git clone 的資料夾不能用這支腳本安裝）。" }
  $m = Get-Content -Raw -Encoding UTF8 -LiteralPath $f | ConvertFrom-Json
  if (-not ([string]$m.version -cmatch '^\d+\.\d+\.\d+$')) { throw "release.json 的版本格式不對：$($m.version)" }
  $files = @()
  $seen = @{}
  foreach ($e in @($m.files)) {
    $p = [string]$e.path
    if (-not (Test-SafeRelPath $p) -or $p -eq 'release.json') { throw "release.json 的檔案清單有不合的路徑：$p" }
    if ($seen.ContainsKey($p.ToLowerInvariant())) { throw "release.json 的檔案清單有重複的路徑：$p" }
    $seen[$p.ToLowerInvariant()] = $true
    $size = $e.size
    if (-not ($size -is [int] -or $size -is [long]) -or $size -lt 0) { throw "release.json 的檔案大小不合：$p" }
    $files += [pscustomobject]@{ Path = $p; Size = [long]$size }
  }
  if ($files.Count -eq 0) { throw 'release.json 的檔案清單是空的' }
  return [pscustomobject]@{ Version = [string]$m.version; Files = $files }
}

# 照清單核對資料夾：回問題清單（空＝完整）
function Test-ReleaseFiles([string]$Dir, $Manifest) {
  $problems = @()
  foreach ($f in $Manifest.Files) {
    $p = Join-Path $Dir ($f.Path -replace '/', '\')
    if (-not (Test-Path -LiteralPath $p -PathType Leaf)) { $problems += "少了 $($f.Path)"; continue }
    $len = (Get-Item -LiteralPath $p).Length
    if ($len -ne $f.Size) { $problems += "大小不符 $($f.Path)（$len，清單 $($f.Size)）" }
  }
  return $problems
}

# 版本資料夾的名稱：不在 → 版本號；已經有了（不原地覆蓋）→ 版本號-時間戳，再撞到加 -2、-3…
function Select-VersionDir([string]$VersionsDir, [string]$Version, [datetime]$Now) {
  if (-not (Test-Path -LiteralPath (Join-Path $VersionsDir $Version))) { return $Version }
  $base = $Version + '-' + $Now.ToString('yyyyMMddHHmmss')
  $name = $base
  $n = 2
  while (Test-Path -LiteralPath (Join-Path $VersionsDir $name)) { $name = "$base-$n"; $n++ }
  return $name
}

# ---- 更新鎖：獨占開啟（拿不到回 $null）；用完 Dispose ----
function Open-UpdateLock([string]$LockPath) {
  try { return [IO.File]::Open($LockPath, [IO.FileMode]::OpenOrCreate, [IO.FileAccess]::ReadWrite, [IO.FileShare]::None) } catch { return $null }
}

# 上次中斷留下的暫存（versions\.staging-*、app\.node-*）
function Remove-Leftovers($Paths) {
  if (Test-Path -LiteralPath $Paths.Versions) {
    Get-ChildItem -LiteralPath $Paths.Versions -Force -Directory -Filter '.staging-*' | ForEach-Object { Remove-Item -LiteralPath $_.FullName -Recurse -Force }
  }
  Get-ChildItem -LiteralPath $Paths.App -Force -Filter '.node-*' | ForEach-Object { Remove-Item -LiteralPath $_.FullName -Recurse -Force }
  Get-ChildItem -LiteralPath $Paths.App -Force -File -Filter '*.tmp-*' | ForEach-Object { Remove-Item -LiteralPath $_.FullName -Force }
}

# 先寫暫存檔再改名（UTF-8 沒有 BOM）
function Write-FileAtomic([string]$Path, [string]$Text) {
  $tmp = "$Path.tmp-" + (New-RandomName)
  [IO.File]::WriteAllText($tmp, $Text, (New-Object Text.UTF8Encoding $false))
  Move-FileReplace $tmp $Path
}

function Move-FileReplace([string]$From, [string]$To) {
  if (Test-Path -LiteralPath $To) { [IO.File]::Replace($From, $To, [NullString]::Value) } else { [IO.File]::Move($From, $To) }
}

# ---- 已安裝時：current.json 與交易紀錄 update.json（格式和 tray\ImtTray.cs 的 CurrentStore、UpdateTxn 相同）----
# current.json → { version, dir }；讀不懂回 $null
function Read-CurrentJson([string]$Path) {
  try {
    $c = Get-Content -Raw -Encoding UTF8 -LiteralPath $Path | ConvertFrom-Json
    if (([string]$c.version -cmatch '^\d+\.\d+\.\d+$') -and ([string]$c.dir -cmatch '^[A-Za-z0-9][A-Za-z0-9._+-]*$') -and -not ([string]$c.dir).Contains('..')) {
      return [pscustomobject]@{ version = [string]$c.version; dir = [string]$c.dir }
    }
  } catch { }
  return $null
}

# update.json 的階段：沒有 → $null；讀不懂 → 'unreadable'（系統匣也當成沒有交易，可以覆蓋）
function Get-TxnPhase([string]$Path) {
  if (-not (Test-Path -LiteralPath $Path -PathType Leaf)) { return $null }
  try { return [string](Get-Content -Raw -Encoding UTF8 -LiteralPath $Path | ConvertFrom-Json).phase } catch { return 'unreadable' }
}

# 目前裝著的那一版（current.json 指到的資料夾）的圖示會不會處理 staged 交易：它的 release.json 有 updater（1 以上的整數）才算會。
# 讀不到、沒有這個欄位（例如 3b 的版本：-ApplyStaged 只收下不做事）→ $false：放了新版也永遠停在 staged，所以不走更新
function Test-InstalledUpdater($Paths, $Current) {
  try {
    $m = Get-Content -Raw -Encoding UTF8 -LiteralPath (Join-Path (Join-Path $Paths.Versions $Current.dir) 'release.json') | ConvertFrom-Json
    $u = $m.updater
    return (($u -is [int] -or $u -is [long]) -and $u -ge 1)
  } catch { return $false }
}

# 這些階段的紀錄還在進行或等使用者回答，不可以覆蓋
function Test-TxnPending([string]$Phase) { return $Phase -in @('switching', 'verifying', 'rollback-needs-restore') }

function New-StagedTxnJson($From, [string]$Version, [string]$Dir) {
  $o = [ordered]@{
    schema = 1; id = (New-RandomName); source = 'install'; phase = 'staged'
    from = [ordered]@{ version = $From.version; dir = $From.dir }
    to = [ordered]@{ version = $Version; dir = $Dir }
    backup = $null; rollingBack = $false; handoff = $null; failReason = $null; recoverError = $null
    updatedAt = (Get-Date).ToString('o')
  }
  return ($o | ConvertTo-Json -Depth 4 -Compress) + "`n"
}

# 叫系統匣套用 staged：沒帶 -NoStart → wscript launch.vbs -ApplyStaged（圖示沒在跑就啟動；已經在跑時新開的那一個只通知它）；
# 帶 -NoStart → 只通知已經在跑的圖示（開不到通知＝圖示沒在跑：什麼都不做，下次開啟圖示時套用）。
# 通知的名稱和 tray\ImtTray.cs 的 UpdateController.ApplyEventName 相同
$DefaultStartStaged = {
  param([string]$LaunchVbs, [bool]$NoStart)
  if (-not $NoStart) {
    Start-Process -FilePath (Join-Path $env:SystemRoot 'System32\wscript.exe') -ArgumentList ('"' + $LaunchVbs + '" -ApplyStaged')
    return
  }
  $ev = $null
  if ([System.Threading.EventWaitHandle]::TryOpenExisting('Local\yakuru-tray-release-apply', [ref]$ev)) { [void]$ev.Set(); $ev.Dispose() }
}

function Get-AutostartEntry([string]$LaunchVbs) {
  return [pscustomobject]@{ Name = $RunName; Command = 'wscript.exe "' + $LaunchVbs + '"' }
}

# 第一次安裝：執行裝好的那一版的 register.ps1（固定移除入口、開始功能表的 Yakuru 資料夾、解除安裝登記）。
# 用呼叫運算子執行那個檔、帶具名參數（不點來源：它有自己的參數區塊）；它只用 Write-Host 印訊息，結束代碼在 $LASTEXITCODE。
# 它印的每一行照樣印出來（主控台看到的不變），同時照順序留在 $script:RegisterLines（登記沒做好時，結果檔的警告要寫出原因）
$script:RegisterLines = @()
function Invoke-RegisterScript([string]$VersionPath, $Paths, [string]$VersionDir, [string]$Version, [string]$StartMenuDir, [string]$UninstallKey) {
  $reg = Join-Path $VersionPath 'register.ps1'
  if (-not (Test-Path -LiteralPath $reg -PathType Leaf)) { throw "這一版沒有 register.ps1（$reg）" }
  $script:RegisterLines = @()
  $global:LASTEXITCODE = 0
  & $reg -AppDir $Paths.App -VersionDir $VersionDir -Version $Version -StartMenuDir $StartMenuDir -UninstallKey $UninstallKey 6>&1 | ForEach-Object {
    if ($_ -is [System.Management.Automation.InformationRecord]) { $t = [string]$_.MessageData; Write-Host $t; $script:RegisterLines += $t }
  }
  return [int]$LASTEXITCODE
}

# register.ps1 印的行裡，說明「哪裡沒做好」的那幾行（去掉做好了的「已放好／已建立／已登記／已刪除…」與最後一句總結）
function Get-RegisterProblems([string[]]$Lines) {
  return @($Lines | Where-Object { -not [string]::IsNullOrWhiteSpace($_) -and $_ -notmatch '^(已放好|已建立|已登記|已刪除|登記沒有全部完成)' })
}

# 舊資料夾的 config.json 與 cache\ → 資料位置（已經有的檔不覆蓋）
function Copy-ImportData([string]$From, [string]$DataDir) {
  New-Item -ItemType Directory -Force -Path $DataDir | Out-Null
  $cfg = Join-Path $From 'config.json'
  $dstCfg = Join-Path $DataDir 'config.json'
  if (Test-Path -LiteralPath $cfg -PathType Leaf) {
    if (Test-Path -LiteralPath $dstCfg) { Say "資料位置已經有 config.json，不覆蓋：$dstCfg" }
    else { Copy-Item -LiteralPath $cfg -Destination $dstCfg; Say "已匯入設定：$dstCfg" }
  }
  $cache = Join-Path $From 'cache'
  if (Test-Path -LiteralPath $cache -PathType Container) {
    $base = (Resolve-Path -LiteralPath $cache).Path.TrimEnd('\')
    $n = 0
    Get-ChildItem -LiteralPath $base -Recurse -File -Force | ForEach-Object {
      $rel = $_.FullName.Substring($base.Length + 1)
      $dst = Join-Path (Join-Path $DataDir 'cache') $rel
      if (-not (Test-Path -LiteralPath $dst)) {
        New-Item -ItemType Directory -Force -Path (Split-Path $dst -Parent) | Out-Null
        Copy-Item -LiteralPath $_.FullName -Destination $dst
        $n++
      }
    }
    Say "已匯入翻譯快取 $n 個檔（已經有的不覆蓋）"
  }
}

function Get-ConfiguredPort([string]$DataDir) {
  try {
    $c = Get-Content -Raw -Encoding UTF8 -LiteralPath (Join-Path $DataDir 'config.json') | ConvertFrom-Json
    $p = $c.port
    if (($p -is [int] -or $p -is [long]) -and $p -ge 1024 -and $p -le 65535) { return [int]$p }
  } catch { }
  return 8787
}

# 伺服器起來了沒：和系統匣的健康檢查（tray\ImtTray.cs 的 HealthTick）一樣，帶通行碼（X-Token）查 /api/status，200 才算
# （/health、/api/status 沒帶通行碼一律 401，見 security.js）。通行碼每次都從 <DataDir>\config.json 重新讀：全新安裝時這個檔是
# 伺服器第一次啟動才寫出來的，讀不到或沒有 token → 這一次回 $false（不丟例外），呼叫端下一秒再試。不走系統代理、每次逾時 2 秒
function Test-ServerUp([int]$Port, [string]$DataDir, [int]$TimeoutMs = 2000) {
  $token = $null
  try { $token = (Get-Content -Raw -Encoding UTF8 -LiteralPath (Join-Path $DataDir 'config.json') -ErrorAction Stop | ConvertFrom-Json -ErrorAction Stop).token } catch { return $false }
  if (-not ($token -is [string]) -or $token.Length -eq 0) { return $false }
  $res = $null
  try {
    $req = [Net.HttpWebRequest][Net.WebRequest]::Create("http://127.0.0.1:$Port/api/status")
    $req.Proxy = $null
    $req.Timeout = $TimeoutMs
    $req.ReadWriteTimeout = $TimeoutMs
    $req.Headers['X-Token'] = $token
    $res = [Net.HttpWebResponse]$req.GetResponse()
    return $res.StatusCode -eq [Net.HttpStatusCode]::OK
  } catch { return $false } finally { if ($null -ne $res) { $res.Close() } }
}

$DefaultStartTray = { param([string]$LaunchVbs) Start-Process -FilePath (Join-Path $env:SystemRoot 'System32\wscript.exe') -ArgumentList ('"' + $LaunchVbs + '"') }
$DefaultOpenUrl = { param([string]$Url) Start-Process $Url }

# 啟動系統匣、等伺服器回應（最多 60 秒）後開設定頁。StartTray／OpenUrl／MaxWaitSec 給測試注入（不真的啟動 wscript、不開瀏覽器）
function Start-Installed {
  param($Paths, [string]$DataDir, [scriptblock]$StartTray = $DefaultStartTray, [scriptblock]$OpenUrl = $DefaultOpenUrl, [int]$MaxWaitSec = 60)
  & $StartTray $Paths.Launch
  $port = Get-ConfiguredPort $DataDir
  Say "已啟動 Yakuru 的系統匣圖示，等伺服器啟動（連接埠 $port）…"
  $ok = $false
  for ($i = 0; $i -lt $MaxWaitSec -and -not $ok; $i++) {
    Start-Sleep -Seconds 1
    $ok = Test-ServerUp $port $DataDir
  }
  if ($ok) { & $OpenUrl "http://127.0.0.1:$port/settings"; $script:SettingsOpened = $true }
  else { Say-Warn '伺服器 60 秒內沒有回應：請看右下角的 Yakuru 圖示（右鍵 →「看紀錄」）。' }
}

# ---- 主流程：回結束代碼 ----
function Invoke-Install {
  param([string]$SourceDir, [string]$ImportFrom, [switch]$NoStart, [switch]$Autostart, [string]$NodeZip, [string]$StartMenuDir, [scriptblock]$Downloader = $DefaultDownloader, [scriptblock]$OnPhase,
    [scriptblock]$StartStaged = $DefaultStartStaged, [string]$UninstallKey = $DefaultUninstallKey)

  $script:InstallOutcome = $null; $script:InstallError = $null; $script:SettingsOpened = $false; $script:Warnings.Clear()
  # 1. 只讀的檢查（任何一項不過：什麼都不建）
  if ([string]::IsNullOrEmpty($env:LOCALAPPDATA)) { Say-Error '找不到 LOCALAPPDATA 環境變數，無法決定安裝位置。'; return 1 }
  $paths = Get-InstallPaths (Join-Path $env:LOCALAPPDATA 'Yakuru')
  try {
    $manifest = Read-ReleaseManifest $SourceDir
    $bad = @(Test-ReleaseFiles $SourceDir $manifest)
    if ($bad.Count) { throw ("解開的檔案不完整（請重新解開 zip）：" + ($bad -join '；')) }
  } catch { Say-Error $_.Exception.Message; return 1 }
  if ($ImportFrom) {
    if (-not (Test-Path -LiteralPath $ImportFrom -PathType Container) -or
        -not ((Test-Path -LiteralPath (Join-Path $ImportFrom 'config.json') -PathType Leaf) -or (Test-Path -LiteralPath (Join-Path $ImportFrom 'cache') -PathType Container))) {
      Say-Error "-ImportFrom 指的資料夾裡沒有 config.json 也沒有 cache\：$ImportFrom"
      return 1
    }
    $ImportFrom = (Resolve-Path -LiteralPath $ImportFrom).Path
  }
  if (-not $StartMenuDir) { $StartMenuDir = [Environment]::GetFolderPath('Programs') }
  # 已經安裝、但目前那一版的圖示不會套用 staged 交易 → 什麼都不建（連更新鎖都不開），請使用者先移除再安裝
  if (Test-Path -LiteralPath $paths.Current) {
    $cur0 = Read-CurrentJson $paths.Current
    if ($null -ne $cur0 -and -not (Test-InstalledUpdater $paths $cur0)) { Say-Error (Get-InstallMessage 'NoUpdater'); return 3 }
  }

  # 2. 拿更新鎖（整個安裝過程都拿著；已安裝時放好新版、寫完交易紀錄就放掉，交給系統匣）
  New-Item -ItemType Directory -Force -Path $paths.App | Out-Null
  $lock = Open-UpdateLock $paths.Lock
  if ($null -eq $lock) { Say-Error (Get-InstallMessage 'LockBusy'); return 2 }
  $staging = $null
  $staged = $null
  try {
    # 已經安裝（有 current.json）→ 走更新：上一次的更新還沒收尾就停下（不動任何檔）
    $from = $null
    if (Test-Path -LiteralPath $paths.Current) {
      $from = Read-CurrentJson $paths.Current
      if ($null -eq $from) { Say-Error (Get-InstallMessage 'BrokenCurrent'); return 1 }
      if (-not (Test-InstalledUpdater $paths $from)) { Say-Error (Get-InstallMessage 'NoUpdater'); return 3 }
      if (Test-TxnPending (Get-TxnPhase $paths.Txn)) { Say-Error (Get-InstallMessage 'UpdatePending'); return 2 }
    }
    Remove-Leftovers $paths

    # 3. Node
    $pathNode = (Get-Command node.exe -ErrorAction SilentlyContinue | Select-Object -First 1).Source
    $plan = Select-NodePlan (Get-NodeVersionText $pathNode) (Get-NodeVersionText $paths.NodeExe) $MinNodeMajor
    switch ($plan) {
      'path' { Say "使用電腦上已經有的 Node.js：$pathNode" }
      'app' { Say "使用之前下載的 Node.js：$($paths.NodeExe)" }
      'download' {
        Say "電腦上沒有 Node.js $MinNodeMajor 以上的版本：安裝官方免安裝版 $NodeVersion 到 $($paths.NodeDir)"
        Install-Node -Paths $paths -LocalZip $NodeZip -Downloader $Downloader
      }
    }

    # 4. 複製到 versions\.staging-<隨機>\、核對清單、改名成正式的資料夾（不覆蓋已存在的）
    New-Item -ItemType Directory -Force -Path $paths.Versions | Out-Null
    $staging = Join-Path $paths.Versions ('.staging-' + (New-RandomName))
    New-Item -ItemType Directory -Path $staging | Out-Null
    foreach ($f in @($manifest.Files) + @([pscustomobject]@{ Path = 'release.json' })) {
      $rel = $f.Path -replace '/', '\'
      $dst = Join-Path $staging $rel
      New-Item -ItemType Directory -Force -Path (Split-Path $dst -Parent) | Out-Null
      [IO.File]::Copy((Join-Path $SourceDir $rel), $dst)
    }
    $bad = @(Test-ReleaseFiles $staging $manifest)
    if ($bad.Count) { throw ("複製後核對不完整：" + ($bad -join '；')) }
    Get-ChildItem -LiteralPath $staging -Recurse -File | Unblock-File   # 解開下載的 zip 會帶「來自網際網路」的標記
    $dirName = Select-VersionDir $paths.Versions $manifest.Version (Get-Date)
    $final = Join-Path $paths.Versions $dirName
    [IO.Directory]::Move($staging, $final)
    $staging = $null
    Say "已放好 $final"

    if ($null -ne $from) {
      # 5'. 已經安裝：寫交易紀錄（staged，來源 install）就結束這一段；切換由系統匣做（不改 current.json、launch.vbs）
      Write-FileAtomic $paths.Txn (New-StagedTxnJson $from $manifest.Version $dirName)
      $staged = [pscustomobject]@{ From = $from.version; To = $manifest.Version; Dir = $dirName }
      Say "已準備從 $($from.version) 更新到 $($manifest.Version)（$dirName）"
      if ($OnPhase) { & $OnPhase 'staged' }   # 測試用：停在這裡時鎖還拿著
    } else {
      # 5. 第一次安裝：launch.vbs → current.json（最後才寫）
      $tmp = $paths.Launch + '.tmp-' + (New-RandomName)
      [IO.File]::Copy((Join-Path $final 'launch.vbs'), $tmp)
      Move-FileReplace $tmp $paths.Launch
      Write-FileAtomic $paths.Current ('{ "version": "' + $manifest.Version + '", "dir": "' + $dirName + '" }' + "`n")
      Say "已安裝 Yakuru $($manifest.Version)"
      if ($OnPhase) { & $OnPhase 'installed' }   # 測試用：停在這裡時鎖還拿著
    }

    # 6. 裝好之後的附帶工作（匯入資料、開始功能表與登記、開機啟動）也在鎖內做完：失敗只提示，不算安裝失敗。
    #    開始功能表與登記只在第一次安裝時做；已安裝（staged）時不動，由系統匣在新版確定成功時同步
    $dataDir = (Resolve-DataDir $final $env:IMT_DATA_DIR $true $env:LOCALAPPDATA).dir
    if ($ImportFrom) {
      try { Copy-ImportData $ImportFrom $dataDir } catch { Say-Warn ("匯入舊資料失敗（可以之後手動把 config.json 與 cache 複製到 $dataDir）：" + $_.Exception.Message) }
    }
    if ($null -eq $from) {
      try {
        $rc = Invoke-RegisterScript $final $paths $dirName $manifest.Version $StartMenuDir $UninstallKey
        if ($rc -ne 0) {
          $why = @(Get-RegisterProblems $script:RegisterLines)
          $rec = '開始功能表的捷徑或「設定 → 應用程式」的登記沒有全部做好；Yakuru 本身已經裝好。' + $(if ($why.Count) { '登記時的訊息：' + ($why -join '；') } else { '' })
          Say-Warn '開始功能表的捷徑或「設定 → 應用程式」的登記沒有全部做好（見上面的訊息）；Yakuru 本身已經裝好。' $rec
        }
      } catch { Say-Warn ('建立開始功能表的捷徑與登記失敗（Yakuru 本身已經裝好）：' + $_.Exception.Message) }
    }
    if ($Autostart) {
      try {
        $e = Get-AutostartEntry $paths.Launch
        New-ItemProperty -Path $RunKeyPath -Name $e.Name -Value $e.Command -PropertyType String -Force | Out-Null
        Say '已開啟開機自動啟動（之後可以在圖示的右鍵選單關掉）'
      } catch { Say-Warn ('開啟開機自動啟動失敗：' + $_.Exception.Message) }
    }
  } catch {
    Say-Error ('安裝失敗：' + $_.Exception.Message)
    return 1
  } finally {
    if ($staging -and (Test-Path -LiteralPath $staging)) { Remove-Item -LiteralPath $staging -Recurse -Force -ErrorAction SilentlyContinue }
    $lock.Dispose()
  }

  # 7'. 已經安裝：放掉鎖之後叫系統匣套用（之後全部走系統匣的更新交易）
  if ($staged) {
    $script:InstallOutcome = 'staged'
    try { & $StartStaged $paths.Launch ([bool]$NoStart) } catch {
      $script:InstallOutcome = 'stagedNoTray'
      Say-Warn ('叫 Yakuru 圖示套用時出錯（下次開啟圖示時會套用）：' + $_.Exception.Message)
    }
    Say (Get-InstallMessage $(if ($NoStart) { 'StagedNoStart' } else { 'Staged' }))
    return 0
  }

  # 7. 啟動（放掉鎖之後：只啟動、不改檔）。-NoStart（測試用）也一樣是 installed，只是沒有打開設定頁（SettingsOpened 是 false）
  $script:InstallOutcome = 'installed'
  if (-not $NoStart) {
    try { Start-Installed $paths $dataDir } catch { Say-Warn ('啟動失敗：' + $_.Exception.Message) }
  }
  return 0
}

# ---- -ResultFile（setup.exe 用；plans/yakuru-rename.md「結果檔」）----
# 隱藏執行時看不到畫面、結束代碼也分不出「完成」與「完成但有警告」，所以另外寫一份結果：
#   { outcome: installed|staged|stagedNoTray|failed, warnings: [Say-Warn 印過的每一條], error: failed 時的訊息（其他是 null）, settingsOpened: true|false }
# 結束代碼不是 0 一律是 failed（沒有記到原因時 error 寫結束代碼）
function Get-InstallResult([int]$Code) {
  $outcome = if ($Code -eq 0 -and $script:InstallOutcome) { $script:InstallOutcome } else { 'failed' }
  $err = $null
  if ($outcome -eq 'failed') { $err = if ($script:InstallError) { $script:InstallError } else { "安裝沒有完成（結束代碼 $Code）。" } }
  return [ordered]@{ outcome = $outcome; warnings = @($script:Warnings); error = $err; settingsOpened = [bool]$script:SettingsOpened }
}

# 外殼（installer\yakuru.iss）直接讀的純文字版（Pascal Script 沒有 JSON 解析）：<結果檔>.txt，UTF-8 無 BOM，一行一項
#   outcome=<…>、settingsOpened=0|1、warning=<…>（每條一行）、error=<…>；值裡的換行換成空白。正式契約是 JSON，這份只給畫面用
function ConvertTo-ResultLines($Result) {
  $one = { param($t) ([string]$t) -replace '[\r\n]+', ' ' }
  $lines = @(('outcome=' + $Result.outcome), ('settingsOpened=' + $(if ($Result.settingsOpened) { '1' } else { '0' })))
  foreach ($w in @($Result.warnings)) { $lines += 'warning=' + (& $one $w) }
  if ($null -ne $Result.error) { $lines += 'error=' + (& $one $Result.error) }
  return ($lines -join "`n") + "`n"
}

# 寫結果檔（JSON，先寫暫存檔再改名）與給外殼的 .txt。寫不成只印出來，不改結束代碼（外殼拿不到結果檔會說「沒有拿到安裝結果」）
function Write-InstallResult([string]$Path, [int]$Code) {
  if ([string]::IsNullOrEmpty($Path)) { return }
  try {
    $r = Get-InstallResult $Code
    Write-FileAtomic $Path (([pscustomobject]$r | ConvertTo-Json -Depth 3 -Compress) + "`n")
    Write-FileAtomic ($Path + '.txt') (ConvertTo-ResultLines $r)
  } catch { Write-Host ('寫不出結果檔：' + $_.Exception.Message) }
}

if ($MyInvocation.InvocationName -ne '.') {
  try {
    $code = Invoke-Install -SourceDir $PSScriptRoot -ImportFrom $ImportFrom -NoStart:$NoStart -Autostart:$Autostart -NodeZip $NodeZip -StartMenuDir $StartMenuDir -UninstallKey $UninstallKey
    $code = [int]@($code)[-1]
  } catch { Say-Error ('安裝失敗：' + $_.Exception.Message); $code = 1 }
  Write-InstallResult $ResultFile $code
  if ($code -eq 0 -and $script:NeedsAttention -and $env:IMT_FROM_CMD -eq '1') { $code = 10 }   # 從 install.cmd 執行：讓它停住（見檔頭）
  exit $code
}
