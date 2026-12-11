# imt-lite 固定移除入口（plans/imt-lite-startmenu-register.md）。register.ps1 把這個檔複製成 %LOCALAPPDATA%\imt-lite\app\uninstall.ps1
# （放在 versions\ 之外，換版後仍然有效）；開始功能表的「移除 imt-lite」與「設定 → 應用程式」的解除安裝都是執行同資料夾的 uninstall.cmd，再由它執行這個檔：
#   powershell -ExecutionPolicy Bypass -File app\uninstall.ps1 [-Yes] [-Components ask|keep|remove] [-Data ask|keep|remove] [-StartMenuDir …] [-RunKey …] [-UninstallKey …]
# 讀同資料夾的 current.json（和 install.ps1 的 Read-CurrentJson、launch.vbs、ImtTray.cs 的 UpdateLogic.IsSafeDirName 一樣的檢查），
#   執行目前版本的 versions\<dir>\uninstall.ps1：參數用具名參數原樣轉交（-Yes 這裡用掉、不轉交），結束代碼原樣傳回（0／1／2，見 uninstall.ps1）。
# 執行前先問一次「確定要移除 imt-lite 嗎？」：輸入 y 才繼續，直接按 Enter 或輸入其他字＝不移除（結束代碼 0）；帶 -Yes 不問；
#   不能互動（-NonInteractive、輸入被導向；和 uninstall.ps1 的 Test-CanAsk 同一個判斷）又沒帶 -Yes → 當成不移除。
# current.json 讀不懂、或目前版本的 uninstall.ps1 不在 → 說明改用 zip 裡的 uninstall.cmd，結束代碼 1。
# 被點來源（. .\uninstall-entry.ps1）時只定義函式、不執行。
# 參數和 uninstall.ps1 同名、但都不給預設值：沒給的不會出現在 $PSBoundParameters，轉交後由 uninstall.ps1 用它自己的預設值。
param(
  [switch]$Yes,
  [ValidateSet('ask', 'keep', 'remove')][string]$Components,
  [ValidateSet('ask', 'keep', 'remove')][string]$Data,
  [string]$StartMenuDir,
  [string]$RunKey,
  [string]$UninstallKey
)

$ErrorActionPreference = 'Stop'

function Say([string]$Text) { Write-Host $Text }

# 和 install.ps1 的 Read-CurrentJson 相同：current.json → { version, dir }；讀不懂回 $null
function Read-CurrentJson([string]$Path) {
  try {
    $c = Get-Content -Raw -Encoding UTF8 -LiteralPath $Path | ConvertFrom-Json
    if (([string]$c.version -cmatch '^\d+\.\d+\.\d+$') -and ([string]$c.dir -cmatch '^[A-Za-z0-9][A-Za-z0-9._+-]*$') -and -not ([string]$c.dir).Contains('..')) {
      return [pscustomobject]@{ version = [string]$c.version; dir = [string]$c.dir }
    }
  } catch { }
  return $null
}

# 和 uninstall.ps1 的 Test-CanAsk 相同
function Test-CanAsk {
  if ([Console]::IsInputRedirected) { return $false }
  foreach ($a in [Environment]::GetCommandLineArgs()) { if ($a -match '^-noni') { return $false } }
  return $true
}

# 照 current.json 找目前版本的 uninstall.ps1：找不到（current.json 讀不懂、或那個檔不在）回 $null
function Find-UninstallTarget([string]$AppDir) {
  $cur = Read-CurrentJson (Join-Path $AppDir 'current.json')
  if ($null -eq $cur) { return $null }
  $target = Join-Path (Join-Path (Join-Path $AppDir 'versions') $cur.dir) 'uninstall.ps1'
  if (-not (Test-Path -LiteralPath $target -PathType Leaf)) { return $null }
  return $target
}

function Show-BrokenHint([string]$AppDir) {
  Say "imt-lite 的安裝資料不完整（$AppDir 裡的 current.json 讀不懂，或目前版本的移除程式不見了），這裡沒辦法移除。"
  Say '請到 GitHub 的 Releases 下載 imt-lite 的 zip，全部解壓縮後，按兩下解出來的資料夾裡的 uninstall.cmd 移除。'
}

# 回結束代碼。CanAsk／Ask 給測試注入（預設：Test-CanAsk、Read-Host）
function Invoke-UninstallEntry {
  param([string]$AppDir, [hashtable]$Forward = @{}, [switch]$Yes, [scriptblock]$CanAsk = { Test-CanAsk }, [scriptblock]$Ask = { param($q) Read-Host $q })
  # 問之前先檢查一次：安裝資料壞掉時提早說明，不必先回答確認
  if ($null -eq (Find-UninstallTarget $AppDir)) { Show-BrokenHint $AppDir; return 1 }
  if (-not $Yes) {
    if (-not (& $CanAsk)) { Say '沒辦法在這裡回答「確定要移除 imt-lite 嗎？」（不能互動），也沒有帶 -Yes：沒有移除。'; return 0 }
    $ans = [string](& $Ask '確定要移除 imt-lite 嗎？（y＝移除，直接按 Enter＝不移除）')
    if (-not ($ans -match '^\s*y')) { Say '沒有移除。'; return 0 }
  }
  # 回答之後重新找一次再執行：停在確認畫面時可能有更新完成或失敗回復，current.json 改指別的版本、原本的版本資料夾被刪掉
  $target = Find-UninstallTarget $AppDir
  if ($null -eq $target) { Show-BrokenHint $AppDir; return 1 }
  $global:LASTEXITCODE = 0
  try {
    & $target @Forward | Out-Null
    return [int]$LASTEXITCODE
  } catch {
    Say ('移除時出錯：' + $_.Exception.Message)
    return 1
  }
}

if ($MyInvocation.InvocationName -ne '.') {
  $fwd = @{}
  foreach ($k in @($PSBoundParameters.Keys)) { if ($k -ne 'Yes') { $fwd[$k] = $PSBoundParameters[$k] } }
  $code = Invoke-UninstallEntry -AppDir $PSScriptRoot -Forward $fwd -Yes:$Yes
  exit ([int]@($code)[-1])
}
