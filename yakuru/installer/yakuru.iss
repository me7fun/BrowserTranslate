; Yakuru 安裝精靈（setup.exe；plans/yakuru-rename.md「setup.exe（Inno Setup 7）」）。這個檔不進 zip。
;
; setup.exe 只是外殼，安裝邏輯仍然只有 install.ps1 一份：
;   1. 把打包好的 zip 內容（tools/make-release.js 準備好的資料夾，/DSrcDir=<資料夾>）整包解到 Inno 的暫存資料夾 {tmp}\yakuru；
;   2. 以隱藏視窗執行 powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File {tmp}\yakuru\install.ps1 -ResultFile {tmp}\install-result.json，
;      這段時間精靈停在「正在安裝」頁（跑馬燈進度列；Exec 等待時精靈照樣處理視窗訊息，不會變成沒有回應）；
;   3. 讀結果檔決定最後一頁寫什麼（不看結束代碼）：install.ps1 在 JSON 旁邊另寫一份 install-result.json.txt（一行一項：outcome=、settingsOpened=、
;      warning=、error=），因為 Pascal Script 沒有 JSON 解析；兩個檔都在才算拿到結果。拿不到＝「沒有拿到安裝結果」＋結束代碼，不當成成功。
; 不建立 Inno 自己的移除項目、捷徑或登記（CreateAppDir=no、Uninstallable=no）：開始功能表、「設定 → 應用程式」、移除入口都由 install.ps1 呼叫的
;   register.ps1 負責；之後的更新是右下角圖示自己換版本資料夾，Inno 的紀錄不會知道，兩套登記會互相打架。
;   結束代碼（GetCustomSetupExitCode；靜默安裝 /VERYSILENT 或別的程式呼叫時看這個）：installed／staged／stagedNoTray（有沒有 warnings 都一樣）＝0、
;   failed＝20、沒有拿到結果＝21。Inno 自己的結束代碼（1～8，例如按取消＝2）照舊；20、21 避開它們，也和 install.ps1 的 10 分開。
;   /VERYSILENT 時不顯示任何一頁（最後一頁的文字也不顯示），只靠結束代碼。
; 測試掛鉤：環境變數 IMT_SETUP_TEST_ARGS 有值時，原樣接在 install.ps1 的參數後面（例如 -NoStart -StartMenuDir <暫存> -UninstallKey HKCU:\Software\yakuru-test-…）；
;   沒設時行為不受影響。
; 編譯（make-release.js --setup 會做）：ISCC.exe /Q /DAppVersion=<x.y.z> /DSrcDir=<zip 內容的資料夾> /O<輸出資料夾> /F<檔名> installer\yakuru.iss
; 指令與函式以 Inno Setup 7.1.1 的說明檔為準：
;   - 7 版預設做 32 位元的 setup（{sys} 會是 SysWOW64）：SetupArchitecture=x64 才是 64 位元，{sys} 才是真的 System32（執行 64 位元的 PowerShell）。
;   - CreateAppDir=no 時 {app} 等於 {win}：檔案一律放 {tmp}，不用 {app}。
;   - DisableReadyPage=yes 不會自動把前一頁的按鈕改成「安裝」，要自己改（CurPageChanged）。
;   - LoadStringsFromFile 讀得懂 UTF-8（有沒有 BOM 都可以）。

#ifndef AppVersion
  #error 要用 /DAppVersion=<x.y.z> 指定版本
#endif
#ifndef SrcDir
  #error 要用 /DSrcDir=<資料夾> 指定 zip 內容所在的資料夾（make-release.js 的暫存區）
#endif
#define AssetsDir AddBackslash(SourcePath) + "..\assets"

[Setup]
AppName=Yakuru
AppId=Yakuru
AppVersion={#AppVersion}
AppVerName=Yakuru {#AppVersion}
AppPublisher=Yakuru contributors
AppPublisherURL=https://github.com/me7fun/BrowserTranslate
VersionInfoVersion={#AppVersion}
VersionInfoProductName=Yakuru
VersionInfoDescription=Yakuru 安裝程式
SetupArchitecture=x64
PrivilegesRequired=lowest
CreateAppDir=no
Uninstallable=no
DisableWelcomePage=no
DisableReadyPage=yes
DisableProgramGroupPage=yes
DisableDirPage=yes
CloseApplications=no
RestartApplications=no
ShowLanguageDialog=no
WizardStyle=modern
SetupIconFile={#AssetsDir}\yakuru.ico
; 歡迎頁與最後一頁左邊的圖：installer\wizard-image.png（404x772，淺紫底＋assets\icon-256.png 置中；比例和說明檔講的 164:314 相同，
; 照預設縮放）。右上角的小圖用 assets\icon-64.png
WizardImageFile=wizard-image.png
WizardSmallImageFile={#AssetsDir}\icon-64.png
Compression=lzma2
SolidCompression=yes
OutputDir=..\..\dist
OutputBaseFilename=yakuru-setup-{#AppVersion}

[Languages]
Name: "zh_tw"; MessagesFile: "compiler:Languages\ChineseTraditional.isl"

[Messages]
SetupWindowTitle=Yakuru {#AppVersion} 安裝程式
WelcomeLabel1=安裝 Yakuru {#AppVersion}
WelcomeLabel2=Yakuru 會裝在你自己的帳號底下，不需要系統管理員權限。%n%n電腦上已經裝過 Yakuru 的話，會更新成這一版，設定與翻譯快取都會保留。%n%n第一次安裝可能要下載 Node.js（約 38 MB）。
ClickNext=按「安裝」開始，或按「取消」離開。
WizardInstalling=正在安裝
InstallingLabel=請稍候，正在安裝 Yakuru。

[Files]
Source: "{#SrcDir}\*"; DestDir: "{tmp}\yakuru"; Flags: ignoreversion recursesubdirs createallsubdirs

[Code]
const
  ExitInstallFailed = 20;   // 結果是 failed（install.ps1 說沒裝上）
  ExitNoResult = 21;        // 沒有拿到結果（PowerShell 沒執行起來、結果檔不在或讀不懂）

var
  ResultMemo: TNewMemo;
  ExecStarted: Boolean;
  ExecCode: Integer;
  GotResult: Boolean;
  Outcome, ErrText, WarnText: String;
  SettingsOpened: Boolean;

function ResultJsonPath: String;
begin
  Result := ExpandConstant('{tmp}\install-result.json');
end;

// 讀 install.ps1 寫的結果（JSON 與旁邊的 .txt 都要在；畫面用 .txt）。outcome 不是四種之一＝沒拿到
function ReadInstallResult: Boolean;
var
  Lines: TArrayOfString;
  I: Integer;
  L: String;
begin
  Result := False;
  Outcome := '';
  ErrText := '';
  WarnText := '';
  SettingsOpened := False;
  if not FileExists(ResultJsonPath) then Exit;
  if not LoadStringsFromFile(ResultJsonPath + '.txt', Lines) then Exit;
  for I := 0 to GetArrayLength(Lines) - 1 do
  begin
    L := Lines[I];
    if Copy(L, 1, 8) = 'outcome=' then Outcome := Copy(L, 9, Length(L))
    else if L = 'settingsOpened=1' then SettingsOpened := True
    else if Copy(L, 1, 8) = 'warning=' then WarnText := WarnText + '・' + Copy(L, 9, Length(L)) + #13#10
    else if Copy(L, 1, 6) = 'error=' then ErrText := Copy(L, 7, Length(L));
  end;
  Result := (Outcome = 'installed') or (Outcome = 'staged') or (Outcome = 'stagedNoTray') or (Outcome = 'failed');
end;

procedure RunInstallScript;
var
  Params, WorkDir, TestArgs: String;
begin
  WizardForm.StatusLabel.Caption := '正在安裝…（第一次安裝可能要下載 Node.js、等伺服器啟動，最久要一兩分鐘）';
  WizardForm.FilenameLabel.Caption := '';
  WizardForm.ProgressGauge.Style := npbstMarquee;
  WizardForm.CancelButton.Enabled := False;
  Params := '-NoProfile -NonInteractive -ExecutionPolicy Bypass -File "' + ExpandConstant('{tmp}\yakuru\install.ps1') + '" -ResultFile "' + ResultJsonPath + '"';
  TestArgs := GetEnv('IMT_SETUP_TEST_ARGS');
  if TestArgs <> '' then Params := Params + ' ' + TestArgs;
  // 工作目錄不放 {tmp}：install.ps1 啟動的系統匣會沿用它，放在 {tmp} 裡的話 setup 結束時刪不掉暫存資料夾
  WorkDir := GetEnv('TEMP');
  if (WorkDir = '') or not DirExists(WorkDir) then WorkDir := ExpandConstant('{win}');
  ExecStarted := Exec(ExpandConstant('{sys}\WindowsPowerShell\v1.0\powershell.exe'), Params, WorkDir, SW_HIDE, ewWaitUntilTerminated, ExecCode);
  WizardForm.ProgressGauge.Style := npbstNormal;
  WizardForm.ProgressGauge.Position := WizardForm.ProgressGauge.Max;
  GotResult := ExecStarted and ReadInstallResult;
end;

// 安裝跑完（Inno 本來要回 0）時才會呼叫：沒裝上就回非 0（說明檔：Pascal Scripting 的 Event Functions、Setup Exit Codes）
function GetCustomSetupExitCode: Integer;
begin
  Result := 0;
  if not GotResult then Result := ExitNoResult
  else if Outcome = 'failed' then Result := ExitInstallFailed;
end;

procedure CurStepChanged(CurStep: TSetupStep);
begin
  if CurStep = ssPostInstall then RunInstallScript;
end;

procedure InitializeWizard;
begin
  ResultMemo := TNewMemo.Create(WizardForm);
  ResultMemo.Parent := WizardForm.FinishedPage;
  ResultMemo.ReadOnly := True;
  ResultMemo.ScrollBars := ssVertical;
  ResultMemo.WordWrap := True;
  ResultMemo.Visible := False;
end;

procedure ShowFinished;
var
  Heading, Msg, Details: String;
begin
  Details := '';
  if not GotResult then
  begin
    Heading := '安裝沒有完成';
    if ExecStarted then
      Msg := '沒有拿到安裝結果（結束代碼 ' + IntToStr(ExecCode) + '）。請重新執行一次 setup.exe；還是不行的話，改用 zip 裡的 install.cmd 安裝，可以看到詳細的訊息。'
    else
      Msg := '沒有拿到安裝結果（沒辦法執行 PowerShell：' + SysErrorMessage(ExecCode) + '）。';
  end
  else if Outcome = 'installed' then
  begin
    Heading := 'Yakuru 安裝完成';
    if SettingsOpened then Msg := '安裝完成，設定頁已經打開。' else Msg := '安裝完成。';
  end
  else if Outcome = 'staged' then
  begin
    Heading := 'Yakuru 新版已經準備好';
    Msg := '新版已經交給右下角的 Yakuru 圖示，接下來由它更新；完成或失敗都會在右下角通知。';
  end
  else if Outcome = 'stagedNoTray' then
  begin
    Heading := 'Yakuru 新版已經準備好';
    Msg := '新版已經準備好，下次開啟 Yakuru 圖示時會套用。';
  end
  else
  begin
    Heading := '安裝沒有完成';
    Msg := '沒有裝上，原因如下：';
    Details := ErrText + #13#10;
  end;
  if GotResult and (WarnText <> '') then
  begin
    if Details <> '' then Details := Details + #13#10;
    Details := Details + '另外要注意：' + #13#10 + WarnText;
  end;
  WizardForm.FinishedHeadingLabel.Caption := Heading;
  WizardForm.AdjustLabelHeight(WizardForm.FinishedHeadingLabel);
  WizardForm.FinishedLabel.Top := WizardForm.FinishedHeadingLabel.Top + WizardForm.FinishedHeadingLabel.Height + ScaleY(12);
  WizardForm.FinishedLabel.Caption := Msg;
  WizardForm.AdjustLabelHeight(WizardForm.FinishedLabel);
  if Details <> '' then
  begin
    ResultMemo.Left := WizardForm.FinishedLabel.Left;
    ResultMemo.Width := WizardForm.FinishedLabel.Width;
    ResultMemo.Top := WizardForm.FinishedLabel.Top + WizardForm.FinishedLabel.Height + ScaleY(12);
    ResultMemo.Height := WizardForm.FinishedPage.ClientHeight - ResultMemo.Top - ScaleY(16);
    ResultMemo.Text := Details;
    ResultMemo.Visible := True;
  end;
end;

procedure CurPageChanged(CurPageID: Integer);
begin
  if CurPageID = wpWelcome then WizardForm.NextButton.Caption := SetupMessage(msgButtonInstall)
  else if CurPageID = wpFinished then ShowFinished;
end;
