# imt-lite 系統匣圖示（plans/imt-lite-distribution.md 階段 1）。只用 Windows 內建元件，不安裝任何東西。
# 用 imt-tray.vbs 以隱藏視窗啟動；-ServerDir 指定要跑哪個 imt-lite 資料夾（預設本檔的上一層；worktree 驗收用）。
# 啟動器是伺服器的父行程：開圖示就啟動伺服器；結束圖示會先優雅關閉伺服器。
# 公開版（plans/imt-lite-dist-stage3.md 3b）由 app\launch.vbs 帶 -Node（安裝腳本下載的 app\node\node.exe，有才帶）與 -Launcher（launch.vbs 自己）啟動；
# -ApplyStaged、-ResumeUpdate 是 3d（更新交易）預留的開關，目前收下不做事。
param(
  [string]$ServerDir = (Join-Path $PSScriptRoot '..'),
  [string]$Node,
  [string]$Launcher,
  [switch]$ApplyStaged,
  [switch]$ResumeUpdate
)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing

$ServerDir = (Resolve-Path -LiteralPath $ServerDir).Path.TrimEnd('\')

Add-Type -Path (Join-Path $PSScriptRoot 'ImtTray.cs') -ReferencedAssemblies 'System.Web.Extensions'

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

# 同一個資料夾只開一個圖示（具名 mutex；git clone 不同資料夾各自一個，公開版不分版本只有一個）
$createdNew = $false
$mutex = New-Object System.Threading.Mutex($true, $id.MutexName, [ref]$createdNew)
if (-not $createdNew) { exit 0 }

# node：參數指定的（launch.vbs 傳來的 app\node\node.exe）→ PATH 上的
# （PowerShell 的變數名稱不分大小寫：選出來的路徑放 $nodeExe，不要叫 $node——那就是參數 $Node）
$pathNode = (Get-Command node.exe -ErrorAction SilentlyContinue | Select-Object -First 1).Source
$nodeExe = [ImtTray.Logic]::PickNode($Node, [bool]($Node -and (Test-Path -LiteralPath $Node -PathType Leaf)), $pathNode)
if (-not $nodeExe) {
  [System.Windows.Forms.MessageBox]::Show('找不到 node.exe（Node.js）。請先安裝 Node.js，再開一次 imt-lite 圖示。', 'imt-lite') | Out-Null
  exit 1
}

$logDir = Join-Path $env:LOCALAPPDATA 'imt-lite\logs'
$logPath = Join-Path $logDir $id.LogFileName
$sup = New-Object ImtTray.Supervisor($nodeExe, $ServerDir, $logPath)
$scriptVersion = $sup.ScriptVersion()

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
[void]$menu.Items.Add('-')
$miSettings = $menu.Items.Add('開設定頁')
$miStart = $menu.Items.Add('啟動')
$miStop = $menu.Items.Add('停止')
$miRestart = $menu.Items.Add('重新啟動')
$miLog = $menu.Items.Add('看紀錄')
$miTail = $menu.Items.Add('最後 20 行紀錄')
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

$script:lastSerial = 0
function Update-Ui {
  $s = $sup.Snap()
  $st = [string]$s.State
  $label = $stateText[$st]
  if ($s.Stopping) { $label += '（停止中…）' }
  $miStatus.Text = 'imt-lite：' + $label
  $detail = ''
  switch ($st) {
    'Running' {
      $parts = @()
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
  if ($script:exiting) { return }
  # 沒有自己啟動的伺服器（另一個伺服器、已停止、異常結束）時，結束只關圖示
  $miExit.Text = if ($alive -or $s.Stopping) { '結束（並停止伺服器）' } else { '結束圖示' }
  $miStart.Enabled = -not $alive -and -not $s.Stopping
  $miStop.Enabled = $alive -and -not $s.Stopping
  $miRestart.Enabled = $alive -and -not $s.Stopping
  $miSettings.Enabled = $st -in @('Running', 'External')
  if ($s.ExitSerial -ne $script:lastSerial) {
    $script:lastSerial = $s.ExitSerial
    if ($st -eq 'Crashed') {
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
[void]$sup.Start()
Update-Ui
$timer.Start()
[System.Windows.Forms.Application]::Run()
$notify.Dispose()
$mutex.ReleaseMutex()
