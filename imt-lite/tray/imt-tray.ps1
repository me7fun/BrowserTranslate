# imt-lite 系統匣圖示（plans/imt-lite-distribution.md 階段 1）。只用 Windows 內建元件，不安裝任何東西。
# 用 imt-tray.vbs 以隱藏視窗啟動；-ServerDir 指定要跑哪個 imt-lite 資料夾（預設本檔的上一層；worktree 驗收用）。
# 啟動器是伺服器的父行程：開圖示就啟動伺服器；結束圖示會先優雅關閉伺服器。
# 公開版（plans/imt-lite-dist-stage3.md 3b）由 app\launch.vbs 帶 -Node（安裝腳本下載的 app\node\node.exe，有才帶）與 -Launcher（launch.vbs 自己）啟動。
# 檢查更新與更新（3d；交易本身在 ImtTray.cs 的 Updater／UpdateController）：
#   -ApplyStaged：安裝腳本放好新版後叫的（圖示沒在跑 → 這一個套用；已經在跑 → 這一個只通知它、自己退出）
#   -ResumeUpdate：更新交接時由前一個啟動器經 launch.vbs 叫的（接手交易）。一般啟動也會先看交易紀錄，兩者走同一條路
#   -UpdateTest -UpdateTestSource <latest.json 的網址>：真機演練用的測試來源（只認 127.0.0.1／localhost；沒帶 -UpdateTest 時 -UpdateTestSource 不理會）
param(
  [string]$ServerDir = (Join-Path $PSScriptRoot '..'),
  [string]$Node,
  [string]$Launcher,
  [switch]$ApplyStaged,
  [switch]$ResumeUpdate,
  [string]$UpdateTestSource,
  [switch]$UpdateTest
)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing

$ServerDir = (Resolve-Path -LiteralPath $ServerDir).Path.TrimEnd('\')

Add-Type -Path (Join-Path $PSScriptRoot 'ImtTray.cs') -ReferencedAssemblies 'System.Web.Extensions', 'System.IO.Compression'

# 啟動器的身分（Logic.Identity）：git clone 照舊帶程式目錄的雜湊；公開版（有 release.json）用固定字串，開機啟動指向 launch.vbs
$releaseExists = Test-Path -LiteralPath (Join-Path $ServerDir 'release.json') -PathType Leaf
$launcherPath = $null
if ($releaseExists) {
  # 沒帶 -Launcher 時照公開版的目錄結構找：app\versions\<版本>\ 的上兩層就是 app\
  $cand = if ($Launcher) { $Launcher } else { Join-Path $ServerDir '..\..\launch.vbs' }
  if (Test-Path -LiteralPath $cand -PathType Leaf) { $launcherPath = (Resolve-Path -LiteralPath $cand).Path }
}
$vbs = Join-Path $PSScriptRoot 'imt-tray.vbs'
$id = [ImtTray.Logic]::Identity($ServerDir, $releaseExists, $vbs, $launcherPath)

# 同一個資料夾只開一個圖示（具名 mutex；git clone 不同資料夾各自一個，公開版不分版本只有一個）。
# InstanceLock 由專用的執行緒持有 mutex：更新時要從背景執行緒放掉、交接失敗時再拿回來。
# -ResumeUpdate：交出來的啟動器剛放掉單一實例，多等一下；拿不到時，-ApplyStaged 只通知已經在跑的圖示套用
$inst = New-Object ImtTray.InstanceLock($id.MutexName)
if (-not $inst.TryAcquire($(if ($ResumeUpdate) { 5000 } else { 0 }))) {
  if ($ApplyStaged -and $releaseExists) { [void][ImtTray.UpdateController]::SignalApply() }
  $inst.Dispose()
  exit 0
}

# node：參數指定的（launch.vbs 傳來的 app\node\node.exe）→ PATH 上的
# （PowerShell 的變數名稱不分大小寫：選出來的路徑放 $nodeExe，不要叫 $node——那就是參數 $Node）
$pathNode = (Get-Command node.exe -ErrorAction SilentlyContinue | Select-Object -First 1).Source
$nodeExe = [ImtTray.Logic]::PickNode($Node, [bool]($Node -and (Test-Path -LiteralPath $Node -PathType Leaf)), $pathNode)
if (-not $nodeExe) {
  [System.Windows.Forms.MessageBox]::Show('找不到 node.exe（Node.js）。請先安裝 Node.js，再開一次 imt-lite 圖示。', 'imt-lite') | Out-Null
  $inst.Dispose()
  exit 1
}

$logDir = Join-Path $env:LOCALAPPDATA 'imt-lite\logs'
$logPath = Join-Path $logDir $id.LogFileName
$sup = New-Object ImtTray.Supervisor($nodeExe, $ServerDir, $logPath)
# 程式（發佈）版本與瀏覽器腳本版本各自獨立（plans/imt-lite-version-split.md 包 3）：檢查更新只比程式版本；選單兩個都列
$appVersion = $sup.AppVersion()
$scriptVersion = $sup.ScriptVersion()

# 檢查更新與更新。查新版的網址寫死在 ImtTray.cs（UpdateLogic.LatestUrl）；測試來源只有帶 -UpdateTest 才用（正式路徑不讀環境變數）
$testSource = $null
if ($UpdateTest -and $UpdateTestSource) { $testSource = $UpdateTestSource }
elseif ($UpdateTestSource) { $sup.Note('沒有帶 -UpdateTest，不理會 -UpdateTestSource') }
$upd = New-Object ImtTray.UpdateController($sup, $inst, $launcherPath, $nodeExe, $releaseExists, $appVersion, $testSource)

# ---- 圖示：每個狀態一個顏色的圓點 ----
function New-DotIcon([System.Drawing.Color]$color) {
  $bmp = New-Object System.Drawing.Bitmap 16, 16
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = 'AntiAlias'
  $g.Clear([System.Drawing.Color]::Transparent)
  $brush = New-Object System.Drawing.SolidBrush $color
  $g.FillEllipse($brush, 1, 1, 14, 14)
  $pen = New-Object System.Drawing.Pen ([System.Drawing.Color]::FromArgb(160, 0, 0, 0)), 1
  $g.DrawEllipse($pen, 1, 1, 14, 14)
  $g.Dispose()
  [System.Drawing.Icon]::FromHandle($bmp.GetHicon())
}
$icons = @{
  Starting     = New-DotIcon ([System.Drawing.Color]::Gold)
  Running      = New-DotIcon ([System.Drawing.Color]::LimeGreen)
  Unresponsive = New-DotIcon ([System.Drawing.Color]::DarkOrange)
  Stopped      = New-DotIcon ([System.Drawing.Color]::Gray)
  Crashed      = New-DotIcon ([System.Drawing.Color]::Red)
  External     = New-DotIcon ([System.Drawing.Color]::SteelBlue)
}
$stateText = @{
  Starting     = '啟動中'
  Running      = '執行中'
  Unresponsive = '無回應'
  Stopped      = '已停止'
  Crashed      = '異常結束'
  External     = '已有另一個伺服器在執行（不是由圖示啟動，無法控制）'
}
$modelText = @{ loaded = '已載入'; loading = '載入中'; releasing = '倒數釋放'; stopped = '未載入'; error = '錯誤'; stopping = '釋放中' }

# ---- 開機自動啟動（目前使用者的啟動項，不需要系統管理員權限）----
$runKey = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run'
$runName = $id.RunName
function Get-Autostart { $null -ne (Get-ItemProperty -Path $runKey -Name $runName -ErrorAction SilentlyContinue) }
function Set-Autostart([bool]$on) {
  if ($on) {
    $cmd = $id.RunCommand
    New-ItemProperty -Path $runKey -Name $runName -Value $cmd -PropertyType String -Force | Out-Null
  } else {
    Remove-ItemProperty -Path $runKey -Name $runName -ErrorAction SilentlyContinue
  }
}

# ---- 背景執行（停止最多等 15 秒、清理要叫 node，不卡住選單）----
function Invoke-Background([scriptblock]$action) {
  $ps = [PowerShell]::Create()
  [void]$ps.AddScript($action).AddArgument($sup)
  [void]$ps.BeginInvoke()
}

# ---- 選單 ----
$notify = New-Object System.Windows.Forms.NotifyIcon
$notify.Icon = $icons.Stopped
$notify.Text = 'imt-lite'
$menu = New-Object System.Windows.Forms.ContextMenuStrip
$miStatus = $menu.Items.Add('imt-lite')
$miStatus.Enabled = $false
$miDetail = $menu.Items.Add('')
$miDetail.Enabled = $false
# 伺服器這次沒有實例（本機模型與語音辨識不會啟動）時的說明；有字才顯示
$miNotice = $menu.Items.Add('')
$miNotice.Enabled = $false
$miNotice.Visible = $false
# 更新的進度、git clone 的新版提示、需要還原設定的說明、上一次檢查更新的結果；有字才顯示
$miUpdStatus = $menu.Items.Add('')
$miUpdStatus.Enabled = $false
$miUpdStatus.Visible = $false
[void]$menu.Items.Add('-')
$miSettings = $menu.Items.Add('開設定頁')
$miStart = $menu.Items.Add('啟動')
$miStop = $menu.Items.Add('停止')
$miRestart = $menu.Items.Add('重新啟動')
$miLog = $menu.Items.Add('看紀錄')
$miTail = $menu.Items.Add('最後 20 行紀錄')
[void]$menu.Items.Add('-')
$miCheck = $menu.Items.Add([ImtTray.UpdateText]::MenuCheck)
# 有新版（而且是用安裝腳本裝的）才出現：「更新到 x.y.z」
$miUpdate = $menu.Items.Add('')
$miUpdate.Visible = $false
# 更新失敗、舊版讀不進現在的設定時才出現：「還原更新前的設定並啟動 x.y.z」
$miRestore = $menu.Items.Add('')
$miRestore.Visible = $false
[void]$menu.Items.Add('-')
$miAuto = New-Object System.Windows.Forms.ToolStripMenuItem '開機自動啟動'
$miAuto.Checked = Get-Autostart
[void]$menu.Items.Add($miAuto)
[void]$menu.Items.Add('-')
$miExit = $menu.Items.Add('結束（並停止伺服器）')
$notify.ContextMenuStrip = $menu

$miSettings.add_Click({ Start-Process ('http://127.0.0.1:' + $sup.Snap().Port + '/settings') })
$miStart.add_Click({ Invoke-Background { param($s) [void]$s.Start() } })
$miStop.add_Click({ Invoke-Background { param($s) $s.Stop() } })
$miRestart.add_Click({ Invoke-Background { param($s) $s.Restart() } })
$miLog.add_Click({ if (Test-Path -LiteralPath $logPath) { Start-Process notepad.exe -ArgumentList ('"' + $logPath + '"') } })
$miTail.add_Click({
  $t = $sup.Snap().Tail
  $last = if ($t.Length -gt 20) { $t[($t.Length - 20)..($t.Length - 1)] } else { $t }
  [System.Windows.Forms.MessageBox]::Show(($last -join "`r`n"), 'imt-lite：最後 20 行紀錄') | Out-Null
})
$miAuto.add_Click({
  try { Set-Autostart (-not (Get-Autostart)) } catch { [System.Windows.Forms.MessageBox]::Show('無法變更開機自動啟動：' + $_.Exception.Message, 'imt-lite') | Out-Null }
  $miAuto.Checked = Get-Autostart
})
$notify.add_MouseDoubleClick({ $miSettings.PerformClick() })
# 檢查更新：只在使用者按的時候連一次（不定期自動查、不靜默更新）
$miCheck.add_Click({ [void]$upd.BeginCheck() })
$miUpdate.add_Click({
  $v = $upd.UpdateVersion
  if (-not $v) { return }
  $q = "要更新到 $v 嗎？`r`n`r`n會先停止伺服器（進行中的翻譯會中斷）、換成新版並確認正常；不正常會自動回到 " + $upd.CurrentVersion + '。'
  if ([System.Windows.Forms.MessageBox]::Show($q, 'imt-lite：更新', 'OKCancel', 'Question') -eq 'OK') { [void]$upd.BeginUpdate() }
})
$miRestore.add_Click({
  $from = $upd.NeedsRestoreFrom
  if (-not $from) { return }
  $q = "要還原更新前的設定並啟動 $from 嗎？`r`n`r`n更新之後改的設定會不見（現在的設定會另存一份 config.after-update-….json）。"
  if ([System.Windows.Forms.MessageBox]::Show($q, 'imt-lite：還原設定', 'YesNo', 'Warning') -eq 'Yes') { [void]$upd.BeginRestore() }
})

$script:lastSerial = 0
function Update-Ui {
  # 更新已交給另一個圖示（或交接失敗、要讓下次開啟的接手）：伺服器已經停了，直接關掉這個圖示
  if ($upd.ExitRequested -and -not $script:handedOff) {
    $script:handedOff = $true
    $script:exiting = $true
    $timer.Stop()
    $m = $upd.ExitMessage
    if ($m) { [System.Windows.Forms.MessageBox]::Show($m, 'imt-lite') | Out-Null }
    $notify.Visible = $false
    [System.Windows.Forms.Application]::Exit()
    return
  }
  $s = $sup.Snap()
  $st = [string]$s.State
  $label = $stateText[$st]
  if ($s.Stopping) { $label += '（停止中…）' }
  $miStatus.Text = 'imt-lite：' + $label
  $detail = ''
  switch ($st) {
    'Running' {
      $parts = @()
      # 「程式 x.y.z・腳本 a.b.c」：各自有值才列
      if ($appVersion) { $parts += '程式 ' + $appVersion }
      if ($scriptVersion) { $parts += '腳本 ' + $scriptVersion }
      if ($s.Plamo) { $parts += 'PLaMo ' + $(if ($modelText[$s.Plamo]) { $modelText[$s.Plamo] } else { $s.Plamo }) }
      if ($s.Whisper) { $parts += '語音辨識 ' + $(if ($modelText[$s.Whisper]) { $modelText[$s.Whisper] } else { $s.Whisper }) }
      $detail = $parts -join '・'
    }
    'Unresponsive' {
      # DateTime? 到了 PowerShell 會變成一般的 [datetime] 或 $null（沒有 .Value）
      $ok = if ($null -ne $s.LastOk) { ([datetime]$s.LastOk).ToString('HH:mm:ss') } else { '從未' }
      $detail = '最後一次回應 ' + $ok + '・原因 ' + $(if ($s.LastFailReason) { $s.LastFailReason } else { '還在啟動' })
    }
    'Crashed' {
      $at = if ($null -ne $s.LastExitAt) { ([datetime]$s.LastExitAt).ToString('HH:mm:ss') } else { '' }
      $detail = '代碼 ' + $(if ($null -ne $s.LastExitCode) { $s.LastExitCode } else { '（沒能啟動）' }) + '・' + $at
      if ($s.Leftover) { $detail += '・有殘留行程，沒有自動重啟' }
      elseif ($s.RestartLimited) { $detail += '・自動重啟次數已用完' }
    }
    'Stopped' { if ($s.ForcedKill) { $detail = '強制結束，可能留下子行程' } }
  }
  $miDetail.Text = $detail
  $miDetail.Visible = [bool]$detail
  $notice = if ($st -eq 'Running') { [string]$s.InstanceNotice } else { '' }
  $miNotice.Text = $notice
  $miNotice.Visible = [bool]$notice
  $notify.Icon = $icons[$st]
  $tip = 'imt-lite：' + $label
  if ($tip.Length -gt 63) { $tip = $tip.Substring(0, 63) }
  $notify.Text = $tip
  $alive = $st -in @('Starting', 'Running', 'Unresponsive')

  # ---- 更新 ----
  $busy = $upd.Busy
  $ust = $upd.StatusText
  $restoreFrom = $upd.NeedsRestoreFrom
  $updText = [string]$upd.MenuLine
  $miUpdStatus.Text = $updText
  $miUpdStatus.Visible = [bool]$updText
  # 進行中顯示狀態、不能重複按
  $miCheck.Text = if ($busy -and $ust -eq [ImtTray.UpdateText]::MenuChecking) { [ImtTray.UpdateText]::MenuChecking } else { [ImtTray.UpdateText]::MenuCheck }
  $miCheck.Enabled = -not $busy
  $uv = $upd.UpdateVersion
  if ($uv) { $miUpdate.Text = [ImtTray.UpdateText]::MenuUpdateTo($uv) }
  $miUpdate.Visible = [bool]$uv
  $miUpdate.Enabled = -not $busy
  if ($restoreFrom) { $miRestore.Text = [ImtTray.UpdateText]::MenuRestore($restoreFrom) }
  $miRestore.Visible = [bool]$restoreFrom
  $miRestore.Enabled = -not $busy
  # 結果用氣泡提示（每秒最多一則）
  $b = $upd.TakeBalloon()
  if ($b) { $notify.ShowBalloonTip(10000, $b[0], $b[1], ([System.Windows.Forms.ToolTipIcon]$b[2])) }

  if ($script:exiting) { return }
  # 沒有自己啟動的伺服器（另一個伺服器、已停止、異常結束）時，結束只關圖示；更新進行中不能啟動、停止、結束
  $miExit.Text = if ($alive -or $s.Stopping) { '結束（並停止伺服器）' } else { '結束圖示' }
  $miExit.Enabled = -not $busy
  $miStart.Enabled = -not $alive -and -not $s.Stopping -and -not $busy
  $miStop.Enabled = $alive -and -not $s.Stopping -and -not $busy
  $miRestart.Enabled = $alive -and -not $s.Stopping -and -not $busy
  $miSettings.Enabled = $st -in @('Running', 'External')
  if ($s.ExitSerial -ne $script:lastSerial) {
    $script:lastSerial = $s.ExitSerial
    # 更新進行中的異常結束（新版起不來）由更新流程處理並另外提示
    if ($st -eq 'Crashed' -and -not $busy) {
      $notify.ShowBalloonTip(8000, 'imt-lite 伺服器異常結束', $detail, [System.Windows.Forms.ToolTipIcon]::Warning)
    }
  }
}

$timer = New-Object System.Windows.Forms.Timer
$timer.Interval = 1000
# 一次更新出錯不能讓圖示整個結束（結束了伺服器也會跟著收尾）
$timer.add_Tick({ try { Update-Ui } catch { $miDetail.Text = '介面更新錯誤：' + $_.Exception.Message; $miDetail.Visible = $true } })

# 結束：停止在背景做（最多 15 秒＋強制結束），介面照常回應；停完才關掉圖示
$script:exiting = $false
$exitTimer = New-Object System.Windows.Forms.Timer
$exitTimer.Interval = 300
$exitTimer.add_Tick({
  $s = $sup.Snap()
  if (-not $s.Stopping -and [string]$s.State -notin @('Starting', 'Running', 'Unresponsive')) {
    $exitTimer.Stop()
    $timer.Stop()
    $notify.Visible = $false
    [System.Windows.Forms.Application]::Exit()
  }
})
$miExit.add_Click({
  if ($script:exiting) { return }
  $script:exiting = $true
  foreach ($mi in @($miStart, $miStop, $miRestart, $miExit)) { $mi.Enabled = $false }
  $notify.Text = 'imt-lite：正在停止伺服器…'
  Invoke-Background { param($s) $s.Stop() }
  $exitTimer.Start()
})

$notify.Visible = $true
# 公開版先照交易紀錄接著做（沒收尾的更新），沒有交易才照常啟動伺服器；git clone 直接啟動
$upd.BeginStartup([bool]$ApplyStaged, [bool]$ResumeUpdate)
Update-Ui
$timer.Start()
[System.Windows.Forms.Application]::Run()
$notify.Dispose()
$inst.Dispose()
