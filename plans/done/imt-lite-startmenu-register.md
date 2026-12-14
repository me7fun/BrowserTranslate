# imt-lite 公開版：開始功能表資料夾、固定移除入口、向 Windows 登記

> 草案由 Antigravity CLI 產出（codex-dispatch plan-architect，conversation 67498474-7694-4946-b160-425c90bb2e20），Claude 修訂了四處：
> ① 捷徑與登記的寫入只留一份實作（新檔 `register.ps1`，安裝腳本與系統匣都呼叫它），拿掉草案在 `ImtTray.cs` 另寫一份 C# 版的做法；
> ② 系統匣只在更新「確定成功」時同步，拿掉回復時的同步（登記只在成功時才改，回復時本來就沒變）；
> ③ 不動 `app\launch.vbs`（草案順手要在更新時覆寫它，和這次的需求無關）；
> ④ 從開始功能表或「設定 → 應用程式」移除時先問一次確認（現在的移除一執行就刪程式，捷徑放在啟動捷徑旁邊容易誤按）。

使用者的決定（2026-12-11）：維持 zip 發佈；安裝後開始功能表要有 imt-lite 資料夾，裡面放啟動與移除；另外要出現在 Windows「設定 → 應用程式」並能從那裡移除。不做 .exe 安裝程式、不簽章。

## 目標

公開版（Release zip 裝在 `%LOCALAPPDATA%\imt-lite\app\`）安裝完之後，使用者不需要知道安裝位置在哪，也不需要保留解壓縮的資料夾：

1. 開始功能表從單一捷徑 `Programs\imt-lite.lnk` 改成資料夾 `Programs\imt-lite\`，裡面有：
   - `imt-lite.lnk`：啟動（和現在一樣指向 `app\launch.vbs`）。
   - `移除 imt-lite.lnk`：執行固定移除入口 `app\uninstall.cmd`。
2. 固定移除入口放在 `versions\` 之外，更新換版後仍然有效：`app\uninstall.cmd`＋`app\uninstall.ps1`，照 `app\current.json` 找到目前版本的 `versions\<dir>\uninstall.ps1` 來執行。
3. 向 Windows 登記：寫 `HKCU\Software\Microsoft\Windows\CurrentVersion\Uninstall\imt-lite`，讓 imt-lite 出現在「設定 → 應用程式」，按「解除安裝」就執行固定移除入口。只寫目前使用者，不需要系統管理員。
4. 每一種安裝狀態都一致：第一次安裝、用新版 zip 更新、系統匣「更新到 x.y.z」、同一版修復、舊版（只有單一捷徑、沒有登記）更新上來、移除。

現況（實作前要知道的）：

- `install.ps1` 第一次安裝時建立 `Programs\imt-lite.lnk`，檔頭註解寫明「不動登錄（只有 -Autostart 寫開機啟動項）」——這個原則這次由使用者決定改掉，檔頭要跟著改。
- 已安裝時 `install.ps1` 不自己切換：把新版放到 `versions\` 並寫 `update.json`（staged），交給系統匣的 `Updater` 套用。
- 更新交易有「啟動器交接」：舊版的圖示停伺服器、改 `current.json` 之後，交給**新版**的圖示（`launch.vbs -ResumeUpdate`）；健康檢查與確定成功（`Updater.Finalize` 的 `Committed`）是新版的程式在跑。失敗回復時交回舊版的圖示。
- `uninstall.cmd`（zip 根目錄）已經處理好「移除時會刪掉自己」的問題：先切到 `%TEMP%`、用 `(goto) 2>nul` 結束批次檔再執行同資料夾的 `uninstall.ps1`。
- `uninstall.ps1` 一執行就停止程式並刪除，沒有先問「確定嗎」；之後才問可選元件與資料要不要刪。

## 涉及檔案

新增：

- `imt-lite/register.ps1`：唯一一份「把這個安裝登記到系統」的實作。以腳本方式被呼叫（不是點來源），參數：`-AppDir`、`-VersionDir`（`versions\` 底下的資料夾名）、`-Version`、`-StartMenuDir`（預設開始功能表的「程式集」）、`-UninstallKey`（預設上面那個 HKCU 路徑）。做三件事，每件都可重複執行：
  1. 固定移除入口：把 `versions\<VersionDir>\uninstall.cmd` 複製成 `app\uninstall.cmd`、`versions\<VersionDir>\uninstall-entry.ps1` 複製成 `app\uninstall.ps1`（先寫暫存檔再改名）。
  2. 開始功能表：建立 `<StartMenuDir>\imt-lite\imt-lite.lnk` 與 `<StartMenuDir>\imt-lite\移除 imt-lite.lnk`；舊的 `<StartMenuDir>\imt-lite.lnk` 存在而且指向這個安裝的 `app\launch.vbs` 才刪（指向別處的不動）。
  3. 登記：寫 `DisplayName`、`DisplayVersion`、`Publisher`、`InstallLocation`、`InstallDate`（已經有值就保留）、`DisplayIcon`、`UninstallString`、`URLInfoAbout`、`NoModify=1`、`NoRepair=1`、`EstimatedSize`（`app\` 的大小，KB）。
  覆寫之前先確認是自己的：資料夾裡已經有同名的捷徑而且指向別處、或登記已經存在而 `InstallLocation` 不是這個安裝的 `app\` → 那一項不覆寫，印出「已經有另一個同名的項目」並算失敗（其他項照做）。指向這個安裝的、或不存在的才寫。
  另有選用參數 `-ParentPid`：給了的話，每做一件事之前先確認那個行程還在，不在就停下不做（系統匣呼叫時帶自己的行程編號，圖示被關掉後這支腳本不會在沒有更新鎖的情況下繼續改東西）。
  結束代碼：0＝三件都做完；1＝有任何一件失敗或衝突（印出是哪一件）。
- `imt-lite/uninstall-entry.ps1`：固定移除入口的本體（安裝後叫 `app\uninstall.ps1`）。讀同資料夾的 `current.json`，`dir` 要通過和 `install.ps1` 的 `Read-CurrentJson`、`launch.vbs`、`UpdateLogic.IsSafeDirName` 相同的檢查，再執行 `versions\<dir>\uninstall.ps1` 並把參數轉交、結束代碼原樣傳回。
  - 執行前先問一次：「確定要移除 imt-lite 嗎？」輸入 `y` 才繼續，直接按 Enter 或輸入其他字就結束（印「沒有移除」，結束代碼 0）。帶 `-Yes` 不問。不能互動（輸入被導向）又沒帶 `-Yes` → 當成不移除。
  - `current.json` 讀不懂或目標不存在 → 印白話說明（安裝資料不完整，請下載 zip 解壓縮後執行裡面的 `uninstall.cmd`），結束代碼 1。

修改：

- `imt-lite/install.ps1`：檔頭說明；新增 `-UninstallKey` 參數（測試用，預設真的路徑）；第一次安裝時，原本建立單一捷徑的那一步改成呼叫 `register.ps1`（失敗只提示、不算安裝失敗，和現在捷徑建立失敗的處理一致）。已安裝（staged）時不呼叫——交給系統匣在確定成功時做。
- `imt-lite/uninstall.ps1`：新增 `-UninstallKey`；移除捷徑的那一步改成清三個位置（舊的單一捷徑、新資料夾裡的兩個捷徑；資料夾空了就刪），每個捷徑都先確認指向這個安裝才刪；刪登記（`InstallLocation` 是這個安裝的 `app\` 才刪）。`app\` 已經殘缺（沒有 `current.json`）時也照樣清捷徑與登記。`app\uninstall.cmd`、`app\uninstall.ps1` 會被現有「刪 `app\` 裡除了鎖檔以外的東西」那一步一起刪掉，不用另外處理。
- `imt-lite/tray/ImtTray.cs`：`UpdateHost` 多一個可注入的動作 `SyncRegistration`（參數：確定成功的那一版）。`Updater.Finalize` 在 `Committed` 的收尾（清掉更舊的版本之後、刪 `update.json` 之前）呼叫它；失敗只記一行紀錄，不影響交易結果。`UpdateHost.ForSupervisor` 的預設實作：隱藏視窗執行 `powershell -NoProfile -ExecutionPolicy Bypass -File "<app>\versions\<dir>\register.ps1" …`，等它結束（上限 60 秒），結束代碼不是 0 就記紀錄。逾時 → 結束那個行程本體（用啟動它的行程物件結束；`register.ps1` 不啟動子行程，不用 `taskkill /T`，原因見 `docs/knowledge/pitfalls/windows-taskkill-tree.md`）並等到它確實不在了才返回；`Finalize` 返回之後才會放更新鎖，所以登記的行程不會和之後的移除或下一次更新同時跑。呼叫時帶 `-ParentPid <圖示自己的行程編號>`。
  - 這個檔已經有測試用的開關（測試來源、`DropTestEnv`）。預設實作在測試模式下，沒有明確給暫存的開始功能表位置與登錄路徑就**不執行**；實作時照現有開關的寫法做，並加一個測試確認既有的測試路徑不會碰真的開始功能表與登錄。
- `imt-lite/tools/make-release.js`：白名單加 `register.ps1`、`uninstall-entry.ps1`。
- `README.md`：「安裝」與「更新與移除」兩節。
- 測試：`imt-lite/test/install.test.js`、`install-cmd.test.js`、`make-release.test.js`、`tray-update.test.js`。

不改：`uninstall.cmd`、`install.cmd`、`launch.vbs`、`imt-tray.ps1`、伺服器、設定頁、腳本。

## 步驟

前置：這一輪已完成的改動（安裝後等伺服器的修正、檢查更新的顯示、`install.cmd`／`uninstall.cmd`）先提交，這份計畫的實作從乾淨的工作區開始。

### 包 1：登記腳本、固定移除入口、安裝與移除

1. 寫 `register.ps1` 與 `uninstall-entry.ps1`（UTF-8 有 BOM、換行照 repo 的規則；PowerShell 5.1）。
   - 兩個捷徑的寫法：
     - 啟動：和現在 `install.ps1` 建的那個完全相同（目標、引數、工作目錄照搬）。
     - 移除：目標 `%SystemRoot%\System32\cmd.exe`，引數 `/d /s /c ""<app>\uninstall.cmd""`，工作目錄設在 `app\` 之外（例如 `%LOCALAPPDATA%`），視窗一般大小（要看得到問題）。
   - `UninstallString` 和移除捷徑用同一個命令列（同一個函式組出來）。
   - `Publisher` 照 `LICENSE` 的著作權人寫法；`URLInfoAbout` 用 README 已經寫的 Releases 所在的儲存庫網址；`DisplayIcon` 用系統的 `wscript.exe,0`（不新增圖示檔）。
   - `uninstall-entry.ps1` 轉交參數時用具名參數（宣告和 `uninstall.ps1` 相同的參數再 `@PSBoundParameters`，`-Yes` 自己吃掉不轉交），不要用 `@args`（PowerShell 5.1 `-File` 下會把參數名當成位置字串）。
2. `install.ps1`：第一次安裝改呼叫 `register.ps1`（用呼叫運算子執行這個檔、帶參數；不要點來源——它有自己的參數區塊）。檔頭「不動登錄」那句改成實際會寫哪兩個登錄位置。
3. `uninstall.ps1`：清三個捷徑位置與登記，各自確認是這個安裝的才刪。
4. `make-release.js` 白名單與 `make-release.test.js`。
5. 測試見下面「包 1」。

### 包 2：系統匣在更新成功時同步（含舊版更新上來的搬遷）

1. `UpdateHost.SyncRegistration`、`ForSupervisor` 的預設實作、`Updater.Finalize` 的呼叫點。
2. 舊版更新上來：舊版的圖示把交易交給新版的圖示，新版在 `Committed` 收尾時執行新版資料夾裡的 `register.ps1`，於是補上固定移除入口、把單一捷徑換成資料夾、補登記。不需要另外寫搬遷的程式。
3. 回復（更新失敗回到舊版）不同步：登記與捷徑只在確定成功時才改，回復時它們還是舊版的樣子。
4. `Committed` 寫完、收尾之前圖示被關掉：下次開啟時 `Resume` 會再走一次 `Finalize`，同步跟著補做（`register.ps1` 可重複執行）。實作時確認 `Resume` 對 `Committed` 階段確實會呼叫 `Finalize`；不是的話在計畫審查紀錄補一筆再調整。
5. 測試見下面「包 2」。

### 包 3：文件與真機驗收

1. README「安裝」：裝好後開始功能表有 imt-lite 資料夾（啟動、移除），並且列在 Windows 的「設定 → 應用程式」；解壓縮的資料夾與 zip 裝完可以刪。
2. README「更新與移除」的移除：依序寫三種做法——「設定 → 應用程式」找 imt-lite 按解除安裝；開始功能表 imt-lite 資料夾的「移除 imt-lite」；解壓縮資料夾的 `uninstall.cmd`（原本的內容，含 `-Components`／`-Data` 參數與 PowerShell 的做法，保留）。寫明前兩種會先問一次確認。
3. 真機驗收清單（見「測試方式」最後一段）交給使用者。

## 測試方式

一律用暫存的 `LOCALAPPDATA`、`-StartMenuDir` 指到暫存資料夾、`-UninstallKey` 指到 `HKCU:\Software\imt-lite-test-<隨機>\…`（測試結束時刪掉）、`-RunKey` 照現有的假路徑。任何測試都不可以碰真的開始功能表與真的 `Uninstall\imt-lite`。現有每一個會執行 `install.ps1`／`uninstall.ps1` 的測試都要補上暫存的 `-UninstallKey`（從共用的輔助函式加，避免漏掉）。

包 1（`install.test.js`、`install-cmd.test.js`、`make-release.test.js`）：

- `register.ps1`：三件事都做對（兩個捷徑的目標與引數、固定入口兩個檔、登記的每個值）；再執行一次結果相同、`InstallDate` 不變；舊的單一捷徑指向這個安裝 → 被刪，指向別處 → 留著；版本資料夾裡缺檔 → 結束代碼 1、說明缺哪個；資料夾裡已有指向別處的同名捷徑、或登記的 `InstallLocation` 是別處 → 不覆寫、結束代碼 1，原本的內容一個字都沒變；`-ParentPid` 給一個不存在的行程 → 什麼都不做。
- `uninstall-entry.ps1`：正常版本與同一版修復（`<版本>-<時間戳>`）都找得到目標；`current.json` 不存在、內容壞掉、`dir` 帶 `..` 或斜線、目標檔不存在 → 結束代碼 1；沒帶 `-Yes` 而輸入被導向 → 不移除、結束代碼 0、`app\` 還在；輸入 `y` → 移除。
- 第一次安裝（整支 `install.ps1`）：固定入口、資料夾裡兩個捷徑、登記都在；單一捷徑不存在。
- 已安裝再執行新版的 `install.ps1`（staged）：捷徑、固定入口、登記的 `DisplayVersion` 都沒有被動到。
- 移除：新舊三個捷徑與登記都清掉、空的資料夾刪掉；指向別處的同名捷徑、`InstallLocation` 是別處的登記 → 不刪；`app\` 已被手動刪空 → 仍清掉屬於這個安裝的捷徑與登記。
- 從固定入口移除（`cmd.exe /d /s /c ""…\app\uninstall.cmd" -Yes -Components keep -Data keep …"`，路徑含空白、中文、`&`、`!` 各測一次）：結束代碼 0、`app\` 整個不見、輸出沒有「找不到批次檔」之類的錯誤；拿不到更新鎖 → 結束代碼 2、什麼都沒動。
- 打包：兩個新檔在 zip 與 `release.json` 裡。

包 2（`tray-update.test.js`，`SyncRegistration` 接到指向暫存位置的實作）：

- 更新成功 → 登記的 `DisplayVersion` 變成新版、固定入口與捷徑存在。
- 從「只有單一捷徑、沒有登記、沒有固定入口」的狀態更新成功 → 單一捷徑不見、資料夾兩個捷徑與登記補上。
- 更新失敗回復 → 登記與捷徑和更新前一樣。
- 同一版修復成功 → 固定入口換成修復那一份、登記照舊正確。
- `Committed` 之後、收尾之前中斷，重新開啟 → 同步有補做。
- `SyncRegistration` 丟例外或 `register.ps1` 回非 0 → 交易結果仍是成功，紀錄有一行說明。
- 登記的行程逾時（測試把上限調短、用一支會卡住的假腳本）→ 行程被結束、`Finalize` 返回時它已經不在；接著執行移除，捷徑與登記不會被晚到的行程寫回來。
- 測試模式下沒給暫存位置 → 預設實作不執行（不碰真的位置）。
- git clone 的圖示（不是安裝版）→ 完全不呼叫。

真機驗收（自動測試做不到，使用者在這台電腦看）：

- 用 zip 的 `install.cmd` 安裝後：開始功能表有 imt-lite 資料夾與兩個捷徑；「設定 → 應用程式 → 已安裝的應用程式」有 imt-lite，版本、發行者、大小看起來正常。
- 開始功能表的「移除 imt-lite」：跳出視窗先問確認，按 Enter 不移除；再開一次輸入 `y`，接著問可選元件與資料，結束後資料夾、登記、`app\` 都不見。
- 重新安裝後從「設定 → 應用程式」按解除安裝：同樣的視窗與問題，結束後清單裡的 imt-lite 消失。
- 先裝目前這一版（沒有這些功能），再用新版的 zip 更新：更新成功後單一捷徑變成資料夾、登記出現。

## 不做什麼

- 不做 .exe／.msi 安裝程式、不做程式碼簽章。
- 不寫 `HKLM`、不改 `PATH`、不需要系統管理員權限。
- 不新增圖示檔（「設定 → 應用程式」裡的圖示先用系統的）。
- 不改 `app\launch.vbs` 的更新方式、不改更新交易的流程與階段。
- 不改 zip 根目錄的 `uninstall.cmd`／`uninstall.ps1` 的互動（直接執行它們時不多問那一次確認）。
- 不動 git clone 執行的開發版（啟動、資料位置、開機啟動、移除都不變；它不登記、不建資料夾）。
- 不做背景自動檢查更新。

## 風險與未知

- 「設定 → 應用程式」怎麼執行 `UninstallString`（引號、路徑含空白或 `&`）沒有實測過，只能真機確認；不行的話退路是把 `UninstallString` 改成不帶巢狀引號的寫法（例如先切到 `app\` 的上層再用相對路徑），在包 3 處理。
- 固定入口多了一層（`app\uninstall.cmd` → `app\uninstall.ps1` → `versions\<dir>\uninstall.ps1`），最後一層會把前兩層的檔刪掉。PowerShell 會先把腳本讀進記憶體，預期不會卡住，但要靠測試實跑確認，包含結束代碼 0／1／2 能不能一路傳回。
- 系統匣從背景執行 `powershell` 來登記：圖示本身就是 PowerShell 在跑，預期不會多出防毒的問題，但沒有驗過。
- 舊版用新版 zip 加 `-NoStart` 更新時，在圖示下次開啟前，捷徑與登記維持舊的樣子；這是刻意的（新版還沒確認能跑之前不改移除的路徑）。
- 開始功能表搜尋「imt-lite」會同時出現啟動與移除兩個結果，所以移除入口加了一次確認。

## 計畫審查紀錄

- 2026-12-11 Codex plan-review（needs-attention，2 條，都採納）：① 登記的行程逾時要結束並等它確實不在才放更新鎖、圖示被關掉時不能留下還在寫的行程 → 加上逾時處理、`-ParentPid` 與對應測試；② 寫入捷徑與登記之前也要確認是自己的（原本只有刪除時確認）→ 加上不覆寫別人的項目與對應測試。
