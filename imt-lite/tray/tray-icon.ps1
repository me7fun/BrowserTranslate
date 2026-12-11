# 系統匣的狀態圖示（plans/yakuru-rename.md「圖示」）：imt-tray.ps1 點來源載入；測試與預覽也直接點來源呼叫（不啟動系統匣）。
# 一張狀態圖示＝底圖（assets\icon-<尺寸>.png）＋右下角一個狀態顏色的小圓點（外圈深色，任何工作列底色都分得出來）。
#   圓點的顏色部分直徑約邊長的 40%（$TrayBadgeRatio），少蓋一點底圖的「訳」字。
# 尺寸：依系統的小圖示尺寸（SystemInformation.SmallIconSize）從 16／20／24／32 挑最接近而不小於的（比 32 大就用 32，交給系統縮放）。
# 底圖讀不到（檔案不在、壞掉）→ 退回改版前的純色圓點（同樣六種狀態、原本的顏色），圖示不會因為少一個檔就不見。
# 讀底圖是先把整個檔讀進記憶體再解碼，不鎖住檔案（更新時要能刪掉舊版本資料夾）。

$TrayIconSizes = @(16, 20, 24, 32)

# 狀態小圓點的顏色（有底圖時）
$TrayBadgeColors = @{
  Running      = '#3ddc84'
  Starting     = '#ffd54a'
  Unresponsive = '#ff9f1a'
  Stopped      = '#9aa0a6'
  Crashed      = '#ff5252'
  External     = '#4aa3ff'
}
$TrayBadgeRing = '#1b1b1f'
$TrayBadgeRatio = 0.4   # 圓點顏色部分的直徑÷邊長（約略；實際依像素取整）

# 退回純色圓點時的顏色（改版前 New-DotIcon 用的）
$TrayDotColors = @{
  Starting     = 'Gold'
  Running      = 'LimeGreen'
  Unresponsive = 'DarkOrange'
  Stopped      = 'Gray'
  Crashed      = 'Red'
  External     = 'SteelBlue'
}

# 從候選尺寸挑最接近而不小於 $Want 的；都比它小就用最大的
function Select-TrayIconSize([int]$Want) {
  foreach ($s in $TrayIconSizes) { if ($s -ge $Want) { return $s } }
  return $TrayIconSizes[-1]
}

function Get-TrayIconSize {
  Add-Type -AssemblyName System.Windows.Forms
  $w = [System.Windows.Forms.SystemInformation]::SmallIconSize.Width
  if ($w -le 0) { $w = 16 }
  return Select-TrayIconSize $w
}

# 讀底圖：回一張和檔案無關的 Bitmap（32 位元含透明度、尺寸＝$Size）；讀不到或尺寸不對回 $null
function Read-TrayBaseBitmap([string]$AssetsDir, [int]$Size) {
  if ([string]::IsNullOrEmpty($AssetsDir)) { return $null }
  $file = Join-Path $AssetsDir "icon-$Size.png"
  try {
    if (-not (Test-Path -LiteralPath $file -PathType Leaf)) { return $null }
    $ms = New-Object System.IO.MemoryStream (, [IO.File]::ReadAllBytes($file))
    try {
      $img = [System.Drawing.Image]::FromStream($ms)
      try {
        if ($img.Width -ne $Size -or $img.Height -ne $Size) { return $null }
        $bmp = New-Object System.Drawing.Bitmap $Size, $Size, ([System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
        $g = [System.Drawing.Graphics]::FromImage($bmp)
        try {
          $g.Clear([System.Drawing.Color]::Transparent)
          $g.DrawImage($img, 0, 0, $Size, $Size)
        } finally { $g.Dispose() }
        return $bmp
      } finally { $img.Dispose() }
    } finally { $ms.Dispose() }
  } catch { return $null }
}

# 改版前的純色圓點（16 像素時和以前一模一樣；其他尺寸等比例）
function New-TrayDotBitmap([string]$State, [int]$Size) {
  $bmp = New-Object System.Drawing.Bitmap $Size, $Size, ([System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  try {
    $g.SmoothingMode = 'AntiAlias'
    $g.Clear([System.Drawing.Color]::Transparent)
    $k = $Size / 16.0
    $color = [System.Drawing.Color]::FromName($TrayDotColors[$State])
    $g.FillEllipse((New-Object System.Drawing.SolidBrush $color), [single](1 * $k), [single](1 * $k), [single](14 * $k), [single](14 * $k))
    $pen = New-Object System.Drawing.Pen ([System.Drawing.Color]::FromArgb(160, 0, 0, 0)), ([single][Math]::Max(1, [Math]::Round($k)))
    $g.DrawEllipse($pen, [single](1 * $k), [single](1 * $k), [single](14 * $k), [single](14 * $k))
  } finally { $g.Dispose() }
  return $bmp
}

# 一張狀態圖示（Bitmap，呼叫的人負責 Dispose）。回傳物件多一個 NoteProperty：UsedBase（有沒有用到底圖）
#   $State：Starting／Running／Unresponsive／Stopped／Crashed／External；$AssetsDir：放 icon-<尺寸>.png 的資料夾
function New-TrayStateBitmap {
  param([Parameter(Mandatory)][string]$State, [int]$Size = 16, [string]$AssetsDir)
  if (-not $TrayBadgeColors.ContainsKey($State)) { throw "不認得的狀態：$State" }
  $bmp = Read-TrayBaseBitmap $AssetsDir $Size
  if ($null -eq $bmp) {
    $dot = New-TrayDotBitmap $State $Size
    $dot | Add-Member -NotePropertyName UsedBase -NotePropertyValue $false
    return $dot
  }
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  try {
    $g.SmoothingMode = 'AntiAlias'
    $g.PixelOffsetMode = 'HighQuality'
    # 圓點：顏色部分直徑約邊長的 40%、外圈約 1 像素（依尺寸縮放），貼齊右下角
    $ring = [Math]::Max(1, [Math]::Round($Size / 16.0))
    $outer = [Math]::Round($Size * $TrayBadgeRatio) + $ring
    $o = $Size - $outer
    $g.FillEllipse((New-Object System.Drawing.SolidBrush ([System.Drawing.ColorTranslator]::FromHtml($TrayBadgeRing))), [single]$o, [single]$o, [single]$outer, [single]$outer)
    $inner = $outer - 2 * $ring
    $g.FillEllipse((New-Object System.Drawing.SolidBrush ([System.Drawing.ColorTranslator]::FromHtml($TrayBadgeColors[$State]))), [single]($o + $ring), [single]($o + $ring), [single]$inner, [single]$inner)
  } finally { $g.Dispose() }
  $bmp | Add-Member -NotePropertyName UsedBase -NotePropertyValue $true
  return $bmp
}

# 系統匣用的 Icon（NotifyIcon.Icon）
function New-TrayStateIcon {
  param([Parameter(Mandatory)][string]$State, [int]$Size = 16, [string]$AssetsDir)
  $bmp = New-TrayStateBitmap -State $State -Size $Size -AssetsDir $AssetsDir
  try { return [System.Drawing.Icon]::FromHandle($bmp.GetHicon()) } finally { $bmp.Dispose() }
}

# 存成 PNG（測試與預覽用）；回 UsedBase
function Save-TrayStatePng {
  param([Parameter(Mandatory)][string]$State, [int]$Size = 16, [string]$AssetsDir, [Parameter(Mandatory)][string]$Path)
  $bmp = New-TrayStateBitmap -State $State -Size $Size -AssetsDir $AssetsDir
  try {
    $bmp.Save($Path, [System.Drawing.Imaging.ImageFormat]::Png)
    return [bool]$bmp.UsedBase
  } finally { $bmp.Dispose() }
}
