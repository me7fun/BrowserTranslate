# 產生 imt-lite 的圖示檔（plans/yakuru-rename.md「圖示」）。開發用工具，不進 Release 的 zip；產生的檔要 commit 進 git：
#   powershell -NoProfile -ExecutionPolicy Bypass -File tools\make-icon.ps1 [-OutDir <資料夾>]
# 輸出（預設 imt-lite\assets\）：
#   yakuru.ico：16、20、24、32、40、48、64、256 八個尺寸（256 用 PNG 壓縮格，其他是 32 位元含透明度的點陣格）
#   icon-16.png、icon-20.png、icon-24.png、icon-32.png（系統匣的底圖）、icon-64.png（設定頁的標誌與分頁小圖示）、icon-256.png
# 圖案：紫色漸層圓角方塊，後方淡紫方塊放「訳」字、前方白色方塊（左下角是尖角），白色方塊外有一圈間隙描邊。
# 「訳」用 HG創英角ポップ体（HGSoeiKakupoptai，Office 附帶的字型）畫成圖，只放圖、不放字型檔（授權見 repo 根目錄的 THIRD-PARTY.md）。
#   這台電腦沒有這個字型就報錯結束（結束代碼 1），不換別的字型。
# 24 像素以下（16、20、24）不放字；這三個尺寸另外用像素對齊的幾何重畫（直接縮小 256 的圖會糊成一團，看不出兩個方塊與尖角）。
# 32 以上用 256 畫布的幾何直接以向量縮放畫在目標尺寸上（不是把 256 的點陣縮小）。
# 每個檔先寫成同資料夾的暫存檔，全部畫完才一起改名；失敗時不留暫存檔，原本的檔不動。
param([string]$OutDir)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing

$FontName = 'HGSoeiKakupoptai'           # HG創英角ポップ体（英文名稱；InstalledFontCollection 用 GetName(1033) 比對）
$IcoSizes = @(16, 20, 24, 32, 40, 48, 64, 256)
$PngSizes = @(16, 20, 24, 32, 64, 256)

$TileFrom = '#9b6bff'; $TileTo = '#5b21b6'   # 外框漸層
$GapColor = '#7440e0'                        # 白色方塊外的間隙描邊
$BackColor = '#d9ccff'                       # 後方淡紫方塊
$InkColor = '#5b21b6'                        # 「訳」

function Get-Color([string]$Hex) { return [System.Drawing.ColorTranslator]::FromHtml($Hex) }

# 找字型：沒有就丟例外（不換字型）
function Get-IconFontFamily {
  $c = New-Object System.Drawing.Text.InstalledFontCollection
  foreach ($f in $c.Families) {
    if ($f.GetName(1033) -ceq $FontName) { return $f }
  }
  throw "這台電腦沒有安裝 HG創英角ポップ体（$FontName）：圖示的「訳」字一定要用這個字型畫，不換別的字型。請在有安裝 Office（附帶這個字型）的電腦上執行。"
}

function New-RoundRect([single]$X, [single]$Y, [single]$W, [single]$H, [single]$R) {
  return New-Corners $X $Y $W $H $R $R $R $R
}

# 四個角各自的半徑（0＝尖角）
function New-Corners([single]$X, [single]$Y, [single]$W, [single]$H, [single]$Tl, [single]$Tr, [single]$Br, [single]$Bl) {
  $p = New-Object System.Drawing.Drawing2D.GraphicsPath
  if ($Tl -gt 0) { $p.AddArc($X, $Y, $Tl * 2, $Tl * 2, 180, 90) } else { $p.AddLine($X, $Y, $X, $Y) }
  if ($Tr -gt 0) { $p.AddArc($X + $W - $Tr * 2, $Y, $Tr * 2, $Tr * 2, 270, 90) } else { $p.AddLine($X + $W, $Y, $X + $W, $Y) }
  if ($Br -gt 0) { $p.AddArc($X + $W - $Br * 2, $Y + $H - $Br * 2, $Br * 2, $Br * 2, 0, 90) } else { $p.AddLine($X + $W, $Y + $H, $X + $W, $Y + $H) }
  if ($Bl -gt 0) { $p.AddArc($X, $Y + $H - $Bl * 2, $Bl * 2, $Bl * 2, 90, 90) } else { $p.AddLine($X, $Y + $H, $X, $Y + $H) }
  $p.CloseFigure()
  return $p
}

# 各尺寸的幾何。Scale＝畫布單位換成像素的倍數；Tile／Back／Front 是 (x, y, 寬, 高, 半徑)，Front 的左下角固定是尖角。
#   32 以上：256 畫布的定案幾何（plans/yakuru-rename.md），Scale＝尺寸/256。
#   16／20／24：直接用像素寫（Scale＝1），邊緣對齊整數像素；描邊與圓角比等比例縮小的大，才看得出間隙與尖角。
function Get-Geometry([int]$Size) {
  switch ($Size) {
    16 { return @{ Scale = 1.0; Tile = @(0, 0, 16, 16, 3.5); Back = @(6, 2, 8, 8, 2); Front = @(2, 7, 7, 7, 2); Gap = 2; Char = $false } }
    20 { return @{ Scale = 1.0; Tile = @(1, 1, 18, 18, 4.5); Back = @(8, 3, 9, 9, 2.5); Front = @(3, 9, 8, 8, 2.5); Gap = 2; Char = $false } }
    24 { return @{ Scale = 1.0; Tile = @(1, 1, 22, 22, 5.5); Back = @(9, 3, 12, 12, 3); Front = @(3, 10, 11, 11, 3); Gap = 2.5; Char = $false } }
    default { return @{ Scale = $Size / 256.0; Tile = @(16, 16, 224, 224, 54); Back = @(92, 36, 132, 132, 30); Front = @(40, 108, 108, 108, 28); Gap = 14; Char = $true; CharPx = 92; CharCx = 168; CharCy = 92 } }
  }
}

# 畫一個尺寸的圖示（透明底）。$Family＝「訳」的字型（不放字的尺寸用不到）
function New-IconBitmap([int]$Size, $Family) {
  $geo = Get-Geometry $Size
  $bmp = New-Object System.Drawing.Bitmap $Size, $Size, ([System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  try {
    $g.SmoothingMode = 'AntiAlias'
    $g.PixelOffsetMode = 'HighQuality'
    $g.CompositingQuality = 'HighQuality'
    $g.Clear([System.Drawing.Color]::Transparent)
    $g.ScaleTransform([single]$geo.Scale, [single]$geo.Scale)
    $t = $geo.Tile
    $tilePath = New-RoundRect $t[0] $t[1] $t[2] $t[3] $t[4]
    $grad = New-Object System.Drawing.Drawing2D.LinearGradientBrush (New-Object System.Drawing.PointF $t[0], $t[1]), (New-Object System.Drawing.PointF ($t[0] + $t[2]), ($t[1] + $t[3])), (Get-Color $TileFrom), (Get-Color $TileTo)
    $g.FillPath($grad, $tilePath)
    $b = $geo.Back
    $g.FillPath((New-Object System.Drawing.SolidBrush (Get-Color $BackColor)), (New-RoundRect $b[0] $b[1] $b[2] $b[3] $b[4]))
    if ($geo.Char) {
      $sf = New-Object System.Drawing.StringFormat
      $sf.Alignment = 'Center'; $sf.LineAlignment = 'Center'
      $cp = New-Object System.Drawing.Drawing2D.GraphicsPath
      $rect = New-Object System.Drawing.RectangleF ($geo.CharCx - 80), ($geo.CharCy - 70), 160, 140
      $cp.AddString('訳', $Family, [int][System.Drawing.FontStyle]::Regular, [single]$geo.CharPx, $rect, $sf)
      $g.FillPath((New-Object System.Drawing.SolidBrush (Get-Color $InkColor)), $cp)
    }
    $f = $geo.Front
    $front = New-Corners $f[0] $f[1] $f[2] $f[3] $f[4] $f[4] $f[4] 0
    $pen = New-Object System.Drawing.Pen (Get-Color $GapColor), ([single]$geo.Gap)
    $pen.LineJoin = 'Miter'   # 尖角那一個角的描邊也是尖的（圓角處跟著弧線走）
    $g.DrawPath($pen, $front)
    $g.FillPath((New-Object System.Drawing.SolidBrush (Get-Color '#ffffff')), $front)
  } finally { $g.Dispose() }
  return $bmp
}

function Get-PngBytes($Bitmap) {
  $ms = New-Object System.IO.MemoryStream
  try { $Bitmap.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png); return , $ms.ToArray() } finally { $ms.Dispose() }
}

# ICO 的點陣格：BITMAPINFOHEADER（高度是兩倍：XOR 圖＋AND 遮罩）＋由下往上的 BGRA 像素＋全 0 的 AND 遮罩（透明度看 alpha）
function Get-IcoDibBytes($Bitmap) {
  $s = $Bitmap.Width
  $rect = New-Object System.Drawing.Rectangle 0, 0, $s, $s
  $data = $Bitmap.LockBits($rect, [System.Drawing.Imaging.ImageLockMode]::ReadOnly, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  try {
    $stride = $data.Stride
    $raw = New-Object byte[] ($stride * $s)
    [System.Runtime.InteropServices.Marshal]::Copy($data.Scan0, $raw, 0, $raw.Length)
  } finally { $Bitmap.UnlockBits($data) }
  $maskRow = [int]([Math]::Ceiling($s / 32.0) * 4)
  $ms = New-Object System.IO.MemoryStream
  $w = New-Object System.IO.BinaryWriter $ms
  $w.Write([int]40); $w.Write([int]$s); $w.Write([int]($s * 2)); $w.Write([int16]1); $w.Write([int16]32)
  $w.Write([int]0); $w.Write([int]($s * $s * 4 + $maskRow * $s)); $w.Write([int]0); $w.Write([int]0); $w.Write([int]0); $w.Write([int]0)
  for ($y = $s - 1; $y -ge 0; $y--) { $w.Write($raw, $y * $stride, $s * 4) }
  $w.Write((New-Object byte[] ($maskRow * $s)))
  $w.Flush()
  return , $ms.ToArray()
}

# $Frames：@(@{ Size; Bytes }...)（已經照尺寸排好）
function Get-IcoBytes($Frames) {
  $ms = New-Object System.IO.MemoryStream
  $w = New-Object System.IO.BinaryWriter $ms
  $w.Write([int16]0); $w.Write([int16]1); $w.Write([int16]$Frames.Count)
  $offset = 6 + 16 * $Frames.Count
  foreach ($fr in $Frames) {
    $dim = if ($fr.Size -ge 256) { 0 } else { $fr.Size }
    $w.Write([byte]$dim); $w.Write([byte]$dim); $w.Write([byte]0); $w.Write([byte]0)
    $w.Write([int16]1); $w.Write([int16]32); $w.Write([int]$fr.Bytes.Length); $w.Write([int]$offset)
    $offset += $fr.Bytes.Length
  }
  foreach ($fr in $Frames) { $w.Write([byte[]]$fr.Bytes) }
  $w.Flush()
  return , $ms.ToArray()
}

function Invoke-MakeIcon([string]$OutDir) {
  $family = Get-IconFontFamily
  if (-not $OutDir) { $OutDir = Join-Path $PSScriptRoot '..\assets' }
  New-Item -ItemType Directory -Force -Path $OutDir | Out-Null
  $OutDir = (Resolve-Path -LiteralPath $OutDir).Path
  $outputs = [ordered]@{}
  $frames = @()
  foreach ($s in $IcoSizes) {
    $bmp = New-IconBitmap $s $family
    try {
      $png = Get-PngBytes $bmp
      if ($PngSizes -contains $s) { $outputs["icon-$s.png"] = $png }
      # 256 的格子直接放 icon-256.png 的位元組（同一份）
      $frames += @{ Size = $s; Bytes = $(if ($s -ge 256) { $png } else { Get-IcoDibBytes $bmp }) }
    } finally { $bmp.Dispose() }
  }
  $outputs['yakuru.ico'] = Get-IcoBytes $frames
  $tmps = @{}
  try {
    $tag = [guid]::NewGuid().ToString('N').Substring(0, 12)
    foreach ($n in $outputs.Keys) {
      $tmps[$n] = Join-Path $OutDir ".$n.tmp-$tag"
      [IO.File]::WriteAllBytes($tmps[$n], [byte[]]$outputs[$n])
    }
    foreach ($n in $outputs.Keys) { Move-Item -LiteralPath $tmps[$n] -Destination (Join-Path $OutDir $n) -Force }
  } finally {
    foreach ($t in $tmps.Values) { if (Test-Path -LiteralPath $t) { Remove-Item -LiteralPath $t -Force -ErrorAction SilentlyContinue } }
  }
  foreach ($n in $outputs.Keys) { Write-Host ("{0,8}  {1}" -f $outputs[$n].Length, (Join-Path $OutDir $n)) }
}

if ($MyInvocation.InvocationName -ne '.') {
  try { Invoke-MakeIcon $OutDir; exit 0 }
  catch { Write-Host ('產生圖示失敗：' + $_.Exception.Message); exit 1 }
}
