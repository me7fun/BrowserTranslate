# Yakuru 固定移除入口（plans/imt-lite-startmenu-register.md）。register.ps1 把這個檔複製成 %LOCALAPPDATA%\Yakuru\app\uninstall.ps1
# （放在 versions\ 之外，換版後仍然有效）；開始功能表的「移除 Yakuru」與「設定 → 應用程式」的解除安裝都是執行同資料夾的 uninstall.cmd，再由它執行這個檔：
#   powershell -ExecutionPolicy Bypass -File app\uninstall.ps1 [-Yes] [-Components ask|keep|remove] [-Data ask|keep|remove] [-StartMenuDir …] [-RunKey …] [-UninstallKey …]
# 讀同資料夾的 current.json（和 install.ps1 的 Read-CurrentJson、launch.vbs、ImtTray.cs 的 UpdateLogic.IsSafeDirName 一樣的檢查），
#   執行目前版本的 versions\<dir>\uninstall.ps1：參數用具名參數原樣轉交（-Yes 這裡用掉、不轉交），結束代碼原樣傳回（0／1／2，見 uninstall.ps1）。
# 執行前先問一次「確定要移除 Yakuru 嗎？」：輸入 y 才繼續，直接按 Enter 或輸入其他字＝不移除（結束代碼 0）；帶 -Yes 不問；
#   不能互動（-NonInteractive、輸入被導向；和 uninstall.ps1 的 Test-CanAsk 同一個判斷）又沒帶 -Yes → 當成不移除。
# current.json 讀不懂、或目前版本的 uninstall.ps1 不在 → 說明改用 zip 裡的 uninstall.cmd，結束代碼 1。
# -ResultFile <路徑>：原樣轉交給 uninstall.ps1（結果由實際做移除的那一支寫）；這裡只在沒走到那一步時自己寫
#   （cancelled＝回答不移除或不能互動又沒帶 -Yes；failed＝找不到目標、或目標沒寫出結果就結束）。帶 -Yes 時另外轉交 -FinalPage skip（不開「最後一步」頁）。
# -Gui（開始功能表的「移除 Yakuru」與「設定 → 應用程式」經 app\uninstall.vbs 隱藏執行時帶）：不用命令視窗，改成一個視窗：
#   「確定要移除 Yakuru 嗎？」＋兩個預設不勾的選項（可選元件、設定與翻譯快取 → -Components／-Data 的 remove 或 keep）＋「移除」「取消」；
#   按移除後同一個視窗顯示「正在移除…」（目標 uninstall.ps1 在另一個隱藏的 PowerShell 跑，視窗不會卡住），結束後照結果檔顯示結果。
#   視窗做成可以替換的（Invoke-UninstallGui 的 -Ui），測試不會真的跳出視窗。
# 被點來源（. .\uninstall-entry.ps1）時只定義函式、不執行。
# 參數和 uninstall.ps1 同名、但都不給預設值：沒給的不會出現在 $PSBoundParameters，轉交後由 uninstall.ps1 用它自己的預設值。
# 不認得的參數（打錯字、這一版沒有的參數）：PowerShell 綁參數時就報錯（畫面寫出是哪一個），腳本完全不執行、什麼都不建，結束代碼 1（[CmdletBinding()]）。
[CmdletBinding()]
param(
  [switch]$Yes,
  [switch]$Gui,
  [string]$ResultFile,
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

function Get-BrokenHint([string]$AppDir) {
  return @(
    "Yakuru 的安裝資料不完整（$AppDir 裡的 current.json 讀不懂，或目前版本的移除程式不見了），這裡沒辦法移除。",
    '請到 GitHub 的 Releases 下載 Yakuru 的 zip，全部解壓縮後，按兩下解出來的資料夾裡的 uninstall.cmd 移除。'
  )
}

function Show-BrokenHint([string]$AppDir) { foreach ($l in (Get-BrokenHint $AppDir)) { Say $l } }

# ---- 結果檔（格式和 uninstall.ps1 的 Get-UninstallResult 相同：{ outcome, warnings, error }）----
function New-RandomName { return [guid]::NewGuid().ToString('N').Substring(0, 12) }

# 先寫暫存檔再改名（UTF-8 沒有 BOM）；和 install.ps1、uninstall.ps1 的 Write-FileAtomic 相同
function Write-FileAtomic([string]$Path, [string]$Text) {
  $tmp = "$Path.tmp-" + (New-RandomName)
  [IO.File]::WriteAllText($tmp, $Text, (New-Object Text.UTF8Encoding $false))
  if (Test-Path -LiteralPath $Path) { [IO.File]::Replace($tmp, $Path, [NullString]::Value) } else { [IO.File]::Move($tmp, $Path) }
}

# 入口自己寫的結果（沒走到 uninstall.ps1 那一步時）：沒給路徑就不寫；寫不成只印出來
function Write-EntryResult([string]$Path, [string]$Outcome, [string]$ErrorText) {
  if ([string]::IsNullOrEmpty($Path)) { return }
  $o = [ordered]@{ outcome = $Outcome; warnings = @(); error = $(if ($ErrorText) { $ErrorText } else { $null }) }
  try { Write-FileAtomic $Path (([pscustomobject]$o | ConvertTo-Json -Depth 3 -Compress) + "`n") } catch { Say ('寫不出結果檔：' + $_.Exception.Message) }
}

# 讀結果檔：讀不到或格式不對回 $null
function Read-UninstallResult([string]$Path) {
  try {
    if ([string]::IsNullOrEmpty($Path) -or -not (Test-Path -LiteralPath $Path -PathType Leaf)) { return $null }
    $r = Get-Content -Raw -Encoding UTF8 -LiteralPath $Path | ConvertFrom-Json
    if (-not ([string]$r.outcome -cin @('removed', 'cancelled', 'locked', 'failed'))) { return $null }
    return $r
  } catch { return $null }
}

# 目標腳本認得的參數名稱（讀它的 param 區塊，不執行）；讀不懂回 $null。
# 固定入口和目標可能不是同一版（系統匣換版後還沒同步、或回到舊版）：新版的腳本遇到不認得的參數會報錯，舊版（包 3 以前）認不得 -ResultFile、-FinalPage
function Get-ScriptParameterNames([string]$Path) {
  try {
    $e = $null
    $ast = [System.Management.Automation.Language.Parser]::ParseFile($Path, [ref]$null, [ref]$e)
    if ($e -and @($e).Count) { return $null }
    if ($null -eq $ast.ParamBlock) { return @() }
    return @($ast.ParamBlock.Parameters | ForEach-Object { $_.Name.VariablePath.UserPath })
  } catch { return $null }
}

# 只留目標認得的參數（讀不懂目標的參數區塊就原樣轉交）
function Select-KnownParameters([hashtable]$Forward, $Names) {
  if ($null -eq $Names) { return $Forward }
  $f = @{}
  foreach ($k in @($Forward.Keys)) { if ($Names -contains $k) { $f[$k] = $Forward[$k] } }
  return $f
}

# 目標不會寫結果檔（舊版）時，照結束代碼推：0＝removed、10＝removed（做完了但印過要使用者看的訊息；IMT_FROM_CMD=1 時舊版會回 10，訊息內容這裡拿不到）、
# 2＝locked、其他＝failed
function Write-ResultFromExitCode([string]$Path, [int]$Code) {
  switch ($Code) {
    0 { Write-EntryResult $Path 'removed' }
    10 { Write-EntryResult $Path 'removed' }
    2 { Write-EntryResult $Path 'locked' '另一個 Yakuru 的安裝、移除或更新正在進行，請等它結束再試一次。' }
    default { Write-EntryResult $Path 'failed' "移除沒有完成（結束代碼 $Code）。" }
  }
}

# 執行目標 uninstall.ps1（同一個行程）：回結束代碼。只轉交目標認得的參數；給了結果檔時先刪掉舊的，
# 目標認不得 -ResultFile → 照結束代碼寫；認得卻沒寫出來 → 寫 failed
function Invoke-UninstallTarget([string]$Target, [hashtable]$Forward) {
  $rf = [string]$Forward['ResultFile']
  $names = Get-ScriptParameterNames $Target
  $Forward = Select-KnownParameters $Forward $names
  if ($rf -and (Test-Path -LiteralPath $rf)) { Remove-Item -LiteralPath $rf -Force }
  $global:LASTEXITCODE = 0
  try {
    & $Target @Forward | Out-Null
    $code = [int]$LASTEXITCODE
  } catch {
    Say ('移除時出錯：' + $_.Exception.Message)
    $code = 1
  }
  if ($rf -and -not (Test-Path -LiteralPath $rf)) {
    if ($null -ne $names -and $names -notcontains 'ResultFile') { Write-ResultFromExitCode $rf $code }
    else { Write-EntryResult $rf 'failed' "移除程式沒有寫出結果（結束代碼 $code）。" }
  }
  return $code
}

# 回結束代碼。CanAsk／Ask 給測試注入（預設：Test-CanAsk、Read-Host）
function Invoke-UninstallEntry {
  param([string]$AppDir, [hashtable]$Forward = @{}, [switch]$Yes, [scriptblock]$CanAsk = { Test-CanAsk }, [scriptblock]$Ask = { param($q) Read-Host $q })
  $rf = [string]$Forward['ResultFile']
  # 問之前先檢查一次：安裝資料壞掉時提早說明，不必先回答確認
  if ($null -eq (Find-UninstallTarget $AppDir)) { Show-BrokenHint $AppDir; Write-EntryResult $rf 'failed' ((Get-BrokenHint $AppDir) -join "`n"); return 1 }
  if (-not $Yes) {
    if (-not (& $CanAsk)) { Say '沒辦法在這裡回答「確定要移除 Yakuru 嗎？」（不能互動），也沒有帶 -Yes：沒有移除。'; Write-EntryResult $rf 'cancelled'; return 0 }
    $ans = [string](& $Ask '確定要移除 Yakuru 嗎？（y＝移除，直接按 Enter＝不移除）')
    if (-not ($ans -match '^\s*y')) { Say '沒有移除。'; Write-EntryResult $rf 'cancelled'; return 0 }
  } else {
    # 帶 -Yes＝沒有人在看（排程、腳本）：不開「最後一步」頁
    $Forward = $Forward.Clone()
    $Forward['FinalPage'] = 'skip'
  }
  # 回答之後重新找一次再執行：停在確認畫面時可能有更新完成或失敗回復，current.json 改指別的版本、原本的版本資料夾被刪掉
  $target = Find-UninstallTarget $AppDir
  if ($null -eq $target) { Show-BrokenHint $AppDir; Write-EntryResult $rf 'failed' ((Get-BrokenHint $AppDir) -join "`n"); return 1 }
  return (Invoke-UninstallTarget $target $Forward)
}

# ---- -Gui：移除視窗 ----

# 視窗的選擇（{ confirmed, components, data }）→ 轉交給 uninstall.ps1 的參數：勾了＝remove、沒勾＝keep；
# 結果檔一定帶（視窗要讀）；FinalPage 預設 show（按了「移除」的人在看；測試給 skip）
function Get-GuiForward([hashtable]$Forward, $Choice, [string]$ResultFile, [string]$FinalPage = 'show') {
  $f = @{}
  foreach ($k in @($Forward.Keys)) { $f[$k] = $Forward[$k] }
  $f['Components'] = $(if ($Choice.components) { 'remove' } else { 'keep' })
  $f['Data'] = $(if ($Choice.data) { 'remove' } else { 'keep' })
  $f['ResultFile'] = $ResultFile
  $f['FinalPage'] = $FinalPage
  return $f
}

# 一個命令列引數（CommandLineToArgvW 的規則：有空白或引號才加引號；引號前與結尾的反斜線加倍）
function ConvertTo-CommandLineArg([string]$A) {
  if ($A -ne '' -and $A -notmatch '[\s"]') { return $A }
  $s = $A -replace '(\\*)"', '$1$1\"'
  $s = $s -replace '(\\+)$', '$1$1'
  return '"' + $s + '"'
}

# 執行目標 uninstall.ps1 的命令列（另一個 PowerShell；具名參數照 Forward，鍵排序讓結果固定）
function Get-GuiTargetArguments([string]$Target, [hashtable]$Forward) {
  $a = @('-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', (ConvertTo-CommandLineArg $Target))
  foreach ($k in @($Forward.Keys | Sort-Object)) { $a += '-' + $k; $a += (ConvertTo-CommandLineArg ([string]$Forward[$k])) }
  return ($a -join ' ')
}

# 在隱藏的 PowerShell 裡執行目標（視窗所在的行程不等它：視窗才不會卡住）。工作目錄放暫存資料夾（移除會刪掉 app\）
$DefaultStartTarget = {
  param([string]$Target, [hashtable]$Forward)
  $ps = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
  $p = Start-Process -FilePath $ps -ArgumentList (Get-GuiTargetArguments $Target $Forward) -WindowStyle Hidden -WorkingDirectory ([IO.Path]::GetTempPath()) -PassThru
  $null = $p.Handle   # 先拿著控制代碼，結束後才讀得到 ExitCode
  return $p
}

# 結果 → 視窗要顯示的內容 { text, closeNow }。cancelled＝直接關閉；拿不到結果＝說沒有拿到、附結束代碼（不當成成功）
function Get-UninstallResultView($Result, $ExitCode) {
  if ($null -eq $Result) { return [pscustomobject]@{ text = "沒有拿到移除結果（結束代碼 $ExitCode）。請到 GitHub 的 Releases 下載 Yakuru 的 zip，解壓縮後按兩下 uninstall.cmd 再移除一次。"; closeNow = $false } }
  $lines = @()
  switch ([string]$Result.outcome) {
    'cancelled' { return [pscustomobject]@{ text = ''; closeNow = $true } }
    'removed' { $lines += 'Yakuru 已經移除。' }
    'locked' { $lines += 'Yakuru 正在更新或安裝中，請稍後再試。' }
    default {
      $lines += '移除沒有全部完成，下面這些沒有刪掉或出了錯：'
      foreach ($l in @(([string]$Result.error) -split "`n" | Where-Object { $_ -ne '' })) { $lines += '・' + $l }
    }
  }
  $warn = @($Result.warnings | Where-Object { -not [string]::IsNullOrEmpty([string]$_) })
  if ($warn.Count) {
    $lines += ''
    $lines += '另外要注意：'
    foreach ($w in $warn) { $lines += '・' + $w }
  }
  return [pscustomobject]@{ text = ($lines -join "`r`n"); closeNow = $false }
}

# 預設的視窗（WinForms）：回 @{ Confirm; Busy; Result }，三段共用同一個視窗。
#   Confirm → { confirmed, components, data }；Busy $proc → 顯示「正在移除…」直到行程結束（一直處理視窗訊息，不卡住、不能關）；
#   Result $view → 顯示結果，按「關閉」或右上角的叉才返回（closeNow 直接關）。圖示用 app\yakuru.ico（讀成記憶體裡的一份，移除時刪掉檔案也不影響），讀不到就不設
function New-UninstallWindow([string]$AppDir) {
  Add-Type -AssemblyName System.Windows.Forms
  Add-Type -AssemblyName System.Drawing
  [Windows.Forms.Application]::EnableVisualStyles()
  $st = @{ clicked = $null; busy = $false }
  $font = New-Object Drawing.Font('Microsoft JhengHei UI', 10)
  $form = New-Object Windows.Forms.Form
  $form.Text = 'Yakuru'
  $form.Font = $font
  $form.FormBorderStyle = 'FixedDialog'
  $form.MaximizeBox = $false
  $form.MinimizeBox = $false
  $form.StartPosition = 'Manual'
  $form.AutoSize = $true
  $form.AutoSizeMode = 'GrowAndShrink'
  $form.Padding = New-Object Windows.Forms.Padding(18, 16, 18, 12)
  try {
    $bytes = [IO.File]::ReadAllBytes((Join-Path $AppDir 'yakuru.ico'))
    $form.Icon = New-Object Drawing.Icon((New-Object IO.MemoryStream(, $bytes)))
  } catch { }

  $tbl = New-Object Windows.Forms.TableLayoutPanel
  $tbl.AutoSize = $true
  $tbl.AutoSizeMode = 'GrowAndShrink'
  $tbl.ColumnCount = 1
  $tbl.Dock = 'Fill'
  $form.Controls.Add($tbl)

  $msg = New-Object Windows.Forms.Label
  $msg.AutoSize = $true
  $msg.MaximumSize = New-Object Drawing.Size(520, 0)
  $msg.MinimumSize = New-Object Drawing.Size(420, 0)
  $msg.Font = New-Object Drawing.Font('Microsoft JhengHei UI', 11)
  $msg.Margin = New-Object Windows.Forms.Padding(0, 0, 0, 12)
  $msg.Text = '確定要移除 Yakuru 嗎？'
  $chkComp = New-Object Windows.Forms.CheckBox
  $chkComp.AutoSize = $true
  $chkComp.Text = '一併刪除模型與 Python 環境等可選元件（約 5.5 GB，之後要用得重新下載）'
  $chkData = New-Object Windows.Forms.CheckBox
  $chkData.AutoSize = $true
  $chkData.Text = '一併刪除設定與翻譯快取'
  $chkData.Margin = New-Object Windows.Forms.Padding(3, 3, 3, 8)
  $bar = New-Object Windows.Forms.ProgressBar
  $bar.Style = 'Marquee'
  $bar.MarqueeAnimationSpeed = 30
  $bar.Height = 16
  $bar.Dock = 'Fill'   # 和上面的選項一樣寬
  $bar.Visible = $false
  $bar.Margin = New-Object Windows.Forms.Padding(0, 0, 0, 12)
  $buttons = New-Object Windows.Forms.FlowLayoutPanel
  $buttons.FlowDirection = 'RightToLeft'
  $buttons.AutoSize = $true
  $buttons.AutoSizeMode = 'GrowAndShrink'
  $buttons.Dock = 'Fill'
  $buttons.Margin = New-Object Windows.Forms.Padding(0, 8, 0, 0)
  $btnCancel = New-Object Windows.Forms.Button
  $btnCancel.Text = '取消'
  $btnCancel.AutoSize = $true
  $btnCancel.MinimumSize = New-Object Drawing.Size(96, 32)
  $btnRemove = New-Object Windows.Forms.Button
  $btnRemove.Text = '移除'
  $btnRemove.AutoSize = $true
  $btnRemove.MinimumSize = New-Object Drawing.Size(96, 32)
  $buttons.Controls.Add($btnCancel)
  $buttons.Controls.Add($btnRemove)
  foreach ($c in @($msg, $chkComp, $chkData, $bar, $buttons)) { $tbl.Controls.Add($c) }
  $form.AcceptButton = $btnRemove
  $form.CancelButton = $btnCancel

  $btnRemove.Add_Click({ $st.clicked = 'remove' }.GetNewClosure())
  $btnCancel.Add_Click({ $st.clicked = 'cancel' }.GetNewClosure())
  # 第一次顯示前（大小已經照內容算好）放到滑鼠所在螢幕的正中間；之後換內容時寬度不縮（不會往左上角縮成一小塊）
  $form.Add_Load({
    $wa = [Windows.Forms.Screen]::FromPoint([Windows.Forms.Cursor]::Position).WorkingArea
    $form.Location = New-Object Drawing.Point(($wa.X + [int](($wa.Width - $form.Width) / 2)), ($wa.Y + [int](($wa.Height - $form.Height) / 2)))
    $form.MinimumSize = New-Object Drawing.Size($form.Width, 0)
  }.GetNewClosure())
  $form.Add_FormClosing({ param($s, $e) if ($st.busy) { $e.Cancel = $true } elseif (-not $st.clicked) { $st.clicked = 'close' } }.GetNewClosure())

  # 注意：等待迴圈直接寫在三段裡面。在 GetNewClosure 做出來的區塊裡再做一個 GetNewClosure，裡面看不到外層捕捉的變數（$st 會是 $null）
  $show = { if (-not $form.Visible) { $form.Show(); $form.Activate() } }.GetNewClosure()

  return @{
    Confirm = {
      & $show
      $st.clicked = $null
      while ($null -eq $st.clicked) { [Windows.Forms.Application]::DoEvents(); Start-Sleep -Milliseconds 40 }
      if ($st.clicked -ne 'remove') { if ($form.Visible) { $form.Close() }; return @{ confirmed = $false; components = $false; data = $false } }
      return @{ confirmed = $true; components = [bool]$chkComp.Checked; data = [bool]$chkData.Checked }
    }.GetNewClosure()
    Busy = {
      param($proc)
      & $show
      $st.busy = $true
      $msg.Text = '正在移除…'
      $chkComp.Visible = $false
      $chkData.Visible = $false
      $buttons.Visible = $false
      $bar.Visible = $true
      while (-not $proc.HasExited) { [Windows.Forms.Application]::DoEvents(); Start-Sleep -Milliseconds 40 }
      $st.busy = $false
    }.GetNewClosure()
    Result = {
      param($view)
      if ($view.closeNow) { if ($form.Visible) { $form.Close() }; return }
      & $show
      $msg.Text = [string]$view.text
      $chkComp.Visible = $false
      $chkData.Visible = $false
      $bar.Visible = $false
      $btnRemove.Visible = $false
      $btnCancel.Text = '關閉'
      $buttons.Visible = $true
      $form.AcceptButton = $btnCancel
      [void]$btnCancel.Focus()
      $st.clicked = $null
      while ($null -eq $st.clicked) { [Windows.Forms.Application]::DoEvents(); Start-Sleep -Milliseconds 40 }
      if ($form.Visible) { $form.Close() }
    }.GetNewClosure()
  }
}

# -Gui 的流程：回結束代碼（取消＝0）。Ui＝視窗（預設 New-UninstallWindow；測試給替身），StartTarget＝執行目標的方式（預設另一個隱藏的 PowerShell）
function Invoke-UninstallGui {
  param([string]$AppDir, [hashtable]$Forward = @{}, [hashtable]$Ui, [scriptblock]$StartTarget = $DefaultStartTarget, [string]$FinalPage = 'show')
  if (-not $Ui) { $Ui = New-UninstallWindow $AppDir }
  $callerRf = [string]$Forward['ResultFile']
  $rf = $callerRf
  if (-not $rf) { $rf = Join-Path ([IO.Path]::GetTempPath()) ('yakuru-uninstall-' + (New-RandomName) + '.json') }
  try {
    $broken = [pscustomobject]@{ text = ((Get-BrokenHint $AppDir) -join "`r`n"); closeNow = $false }
    if ($null -eq (Find-UninstallTarget $AppDir)) { Write-EntryResult $callerRf 'failed' ((Get-BrokenHint $AppDir) -join "`n"); & $Ui.Result $broken; return 1 }
    $choice = & $Ui.Confirm
    if ($null -eq $choice -or -not $choice.confirmed) { Write-EntryResult $callerRf 'cancelled'; return 0 }
    # 按下之後重新找一次（停在確認畫面時可能換了版本，和主控台路線相同）
    $target = Find-UninstallTarget $AppDir
    if ($null -eq $target) { Write-EntryResult $callerRf 'failed' ((Get-BrokenHint $AppDir) -join "`n"); & $Ui.Result $broken; return 1 }
    if (Test-Path -LiteralPath $rf) { Remove-Item -LiteralPath $rf -Force }
    $code = 1
    $result = $null
    try {
      $names = Get-ScriptParameterNames $target
      $proc = & $StartTarget $target (Select-KnownParameters (Get-GuiForward $Forward $choice $rf $FinalPage) $names)
      & $Ui.Busy $proc
      $code = [int]$proc.ExitCode
      # 舊版的目標認不得 -ResultFile：照結束代碼推結果
      if ($null -ne $names -and $names -notcontains 'ResultFile') { Write-ResultFromExitCode $rf $code }
      $result = Read-UninstallResult $rf
    } catch { $result = [pscustomobject]@{ outcome = 'failed'; warnings = @(); error = ('沒辦法執行移除程式：' + $_.Exception.Message) } }
    if ($callerRf -and -not (Read-UninstallResult $callerRf)) { Write-EntryResult $callerRf 'failed' $(if ($result) { [string]$result.error } else { "移除程式沒有寫出結果（結束代碼 $code）。" }) }
    & $Ui.Result (Get-UninstallResultView $result $code)
    return $code
  } finally {
    if (-not $callerRf -and (Test-Path -LiteralPath $rf)) { Remove-Item -LiteralPath $rf -Force -ErrorAction SilentlyContinue }
  }
}

if ($MyInvocation.InvocationName -ne '.') {
  $fwd = @{}
  foreach ($k in @($PSBoundParameters.Keys)) { if ($k -ne 'Yes' -and $k -ne 'Gui') { $fwd[$k] = $PSBoundParameters[$k] } }
  if ($Gui) {
    # 隱藏執行（看不到命令視窗）：出乎意料的錯誤至少用對話框說一聲
    try { $code = Invoke-UninstallGui -AppDir $PSScriptRoot -Forward $fwd }
    catch {
      $code = 1
      try { Add-Type -AssemblyName System.Windows.Forms; [void][Windows.Forms.MessageBox]::Show('移除時出錯：' + $_.Exception.Message, 'Yakuru') } catch { }
    }
  }
  else { $code = Invoke-UninstallEntry -AppDir $PSScriptRoot -Forward $fwd -Yes:$Yes }
  exit ([int]@($code)[-1])
}
