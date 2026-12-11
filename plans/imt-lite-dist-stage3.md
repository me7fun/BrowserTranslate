# imt-lite 安裝與發佈・階段 3 實作計畫：公開發佈（安裝腳本、資料位置、相容下限、更新、文件）

計畫由 Claude 撰寫（未用 Antigravity 草案）。設計依據是 `plans/imt-lite-distribution.md` 的「階段 3」（已經 Codex 審過三輪，更新交易第 1–10 點照那一份，不在這裡重寫）；本檔把它落到檔案、介面、分包與測試，動工前送 Codex 審一次。使用者決定：D2＝腳本自動換新版預設開（已在 main）、D3＝沒有 Node 時安裝腳本自動下載官方免安裝版、D4＝MIT、D5＝沿用現有的公開儲存庫。

## 目標

別人的 Windows 電腦上：下載一個 zip、執行一支安裝腳本，就有系統匣圖示、伺服器、設定頁的安裝引導；之後有新版時按一下更新，失敗會回到原本的版本。repo 補上 README、授權條款、第三方說明。

## 現況（已查證）

- `server.js` 的 `createServer` 預設 `configPath = <程式目錄>\config.json`、`cacheDir = <程式目錄>\cache`；只有測試模式（`IMT_TEST_MODE=1`）能用環境變數改。`live-plamo.js` 的 `PATH_BASE` 也是程式目錄（手寫的相對路徑以它為準）。
- 系統匣：`tray\imt-tray.vbs`（隱藏視窗）→ `imt-tray.ps1 -ServerDir <資料夾>` → `ImtTray.cs` 的 `Supervisor`。node 用 `Get-Command node.exe` 找。開機啟動寫在 `HKCU\…\Run`，值是 `wscript.exe "<…>\imt-tray.vbs" "<ServerDir>"`。單一實例的 mutex 與紀錄檔名都用 `ServerDir` 的雜湊。
- 伺服器異常結束的殘留清理、啟動器不見時伺服器自己收尾（標準輸入 EOF）已經有（階段 1）。
- 腳本版本只有一個來源：`userscript/translate.user.js` 的 `@version`／`VERSION`；`package.json` 沒有 `version`。伺服器 `/api/settings` 的 `meta.userscriptVersion` 回這個值。設定頁側欄另有寫死的 `0.1.0`。
- 腳本與伺服器之間目前沒有「腳本太舊」的機制（只有反方向：設定頁提示腳本比伺服器舊）。
- repo 沒有 README、LICENSE、`.github/`。追蹤的檔案裡沒有私人路徑與信箱（已掃）；`test/fixtures/render-dense-cards.png` 原本是從真實網頁圖片裁下來的，已換成授權明確的圖，另加一張自製的 `render-dense-cards-borders.png`（見 3e；其他樣本是自製的或沒確認）。
- Node：這台 v24.11.1；v24 是 LTS（維護期），最新 v24.24.0 的 Windows x64 免安裝 zip 與 SHA-256 已查到（`.claude/state/dist-stage2-sources.md`）。

## 發佈後的目錄（使用者層級，全部在 `%LOCALAPPDATA%\imt-lite\`）

```
app\
  launch.vbs            固定入口（捷徑、開機啟動都指向它；很少變動）
  current.json          { "version": "0.15.46", "dir": "0.15.46" }（先寫暫存檔再改名；dir＝versions 底下的資料夾名）
  update.lock           更新鎖（獨占開啟；安裝腳本與系統匣的更新共用）
  update.json           更新交易紀錄（有更新進行或沒收尾時才存在）
  versions\0.15.46\     一個版本一個資料夾＝Release zip 解開的內容（imt-lite 的執行檔案＋release.json）
  node\                 安裝腳本下載的 Node（電腦本來沒有 Node 時才有）
data\
  config.json、cache\   公開版的設定與翻譯快取
（既有的 run\、logs\、python\、whisper-venv\、plamo\、models\、components\、downloads\ 不變）
```

- **資料位置的規則（伺服器和系統匣用同一條）**：`IMT_DATA_DIR`（絕對路徑；開發時用來模擬公開版）→ 程式目錄裡有 `release.json`（只有 Release zip 裡才有）就用 `%LOCALAPPDATA%\imt-lite\data\` → 都沒有（git clone 的開發環境）照舊用程式目錄。伺服器的測試模式三個變數照舊最優先。這條規則有兩份實作：`imt-lite/data-dir.js`（伺服器、`--check-config`、打包工具用）與 `ImtTray.cs`（`ReadConfig()` 現在固定讀 `<程式目錄>\config.json` 來拿通行碼與連接埠——要改成照這條規則找）；安裝腳本的匯入、更新前的設定備份也用同一條。兩份實作用同一張案例表測（同樣的輸入要得到同樣的路徑）。系統匣啟動伺服器時不再把 `IMT_DATA_DIR` 清掉（其餘測試用變數照舊清）。`live-plamo.js` 手寫相對路徑的基準不變（公開版本來就不該手寫相對路徑；README 寫明要用絕對路徑）。
- 不做自動搬家：git clone 的人繼續用程式目錄；公開版第一次啟動自己建新的 `config.json`。安裝腳本提供 `-ImportFrom <舊的 imt-lite 資料夾>`，把那裡的 `config.json` 與 `cache\` 複製到 `data\`（`data\config.json` 已存在就不覆蓋）。
- **版本只有一個來源**：Release 的版本＝腳本的 `@version`。`release.json`（`{ "version": … }`）由打包工具產生，打包時檢查和腳本一致。設定頁側欄寫死的 `0.1.0` 改成顯示這個版本。

## 分包（各自測試、各自送 Codex 審 diff、各自 commit）

### 3a 伺服器端的基礎（不影響現有安裝）

- 資料位置規則（上一節）。
- `node server.js --check-config`：只載入並驗證設定檔就結束（0＝讀得進去、非 0＝讀不進去並印原因；不啟動伺服器、不建立新設定檔、不改檔）。
- `loadOrCreateConfig` 放寬：不認得的鍵忽略（保留在檔裡、不刪）、值不合用預設並記一筆；通行碼缺或格式不對仍然算錯（不自動換通行碼）。
- 快取格式的規則寫進 `cache.js` 檔頭註解並加測試：不相容的格式變更必須用新的目錄或在鍵裡加格式版號；舊版讀到新版寫的檔不誤用、不刪。
- **相容下限**：伺服器常數 `MIN_SCRIPT_VERSION`（先設成引進這個機制的腳本版本）。腳本每個請求帶標頭 `X-Imt-Script: <版本>`。
  - **只管「功能端點」**：翻譯與各功能的請求（`/translate/*`、號碼牌的交件與取件、直播字幕、圖片、寫作、反白、輸入框——實作時從 `server.js` 的路由表列出完整清單寫進常數）。這些端點看到比下限低的版本 → 回 426、錯誤碼 `SCRIPT_TOO_OLD`（內文帶下限版本）；沒帶標頭 → 下限等於引進版本時放行（引進之前的舊腳本，行為照舊），下限調高之後當成太舊。
  - **明確不受限的端點**：`/api/*`（設定頁、系統匣的健康檢查 `/api/status`）、`/health`、`/settings`、`/userscript/*`（安裝與 `/userscript/latest`——太舊的腳本要靠它換新版）。設定頁若有呼叫功能端點（例如試翻），以 `security.authorizeApi` 既有的同源判斷認出來、不受限。
  - 腳本收到 `SCRIPT_TOO_OLD`：停止這一頁後續的功能請求，顯示「腳本太舊，請重新整理這一頁；還是一樣就到設定頁更新腳本」（三種語言）；查新版的請求照常。腳本升版號。
- 測試：資料位置三種情況（有 `release.json`、沒有、`IMT_DATA_DIR`），伺服器與系統匣兩份實作對同一張案例表；公開版配置下系統匣讀得到通行碼與自訂連接埠（健康檢查成功）；`--check-config` 的結束碼與不改檔；放寬後的設定讀取；快取新舊版互不破壞；下限（低於／等於／高於／沒帶標頭／格式不對的標頭當成沒帶）；**下限調高後**舊腳本的功能請求被拒，但系統匣的 `/api/status`、設定頁的 `/api/*`、`/userscript/latest` 與腳本安裝都照常；腳本收到 `SCRIPT_TOO_OLD` 的行為。

### 3b 打包與安裝腳本

- `imt-lite/tools/make-release.js`（開發用）：照**白名單**把執行需要的檔複製到暫存資料夾（伺服器的 `.js`、`settings.html`、`userscript\translate.user.js`、`tray\`、`render\`、`live\`、`components\` 與清單、`LICENSE`、`THIRD-PARTY.md`、`README.md`、`install.ps1`、`uninstall.ps1`、`launch.vbs`；不含 `test\`、`test-fixtures\`、`tools\`、`config.json`、`cache\`、`plans\`、`docs\`、`.claude\`），寫 `release.json`，用 Windows 內建的 `tar.exe` 壓成 `imt-lite-<版本>.zip`，再產生 `SHA256SUMS.txt`。打包前檢查：工作區沒有未提交的修改、腳本版本格式正確、白名單裡的檔都存在；打包後檢查 zip 內容清單與白名單完全一致、裡面沒有 `config.json`、沒有 `C:\Users\` 之類的私人路徑字串。
- `install.ps1`（放在 zip 根目錄；使用者解開 zip 後執行）：
  1. 找 Node：`PATH` 上有 `node.exe` 而且主版本夠新（寫死的下限）→ 用它。沒有 → 從 nodejs.org 下載寫死版本的 Windows x64 免安裝 zip、驗寫死的 SHA-256、解到 `app\node\`。雜湊不符就停、不安裝。
  2. 全程拿著更新鎖 `app\update.lock`（拿不到＝有更新或另一個安裝在跑 → 停下並說明）。先把自己所在的資料夾複製到 `app\versions\.staging-<隨機>\`，核對檔案清單（`release.json` 裡的清單與大小）完整，才改名成正式的資料夾。**不原地覆蓋任何已存在的版本資料夾。**
  3. **第一次安裝**（沒有 `current.json`）：資料夾名＝版本號；接著寫 `launch.vbs`、最後才寫 `current.json`；在開始功能表建捷徑（指向 `launch.vbs`）。中斷後重跑：清掉殘留的 `.staging-*`，從頭來。
  4. **已經裝過**（有 `current.json`）：不自己切換。新的那份放到 `versions\<版本>\`（同一版的修復則放 `versions\<版本>-<時間戳>\`），寫交易紀錄 `update.json`（`staged`，來源標成安裝腳本），放掉鎖，然後叫系統匣套用（`launch.vbs -ApplyStaged`；圖示沒在跑就啟動它）——之後的備份設定、切換、健康檢查、失敗回復全部走 3d 的同一套交易。目前安裝的版本沒有更新機制（它的 `release.json` 沒有 `updater`）時，只提示先移除再安裝，不做任何更動。
  5. 第一次安裝完成後啟動系統匣、開設定頁（設定頁的安裝引導接手）。
  6. 參數：`-ImportFrom`、`-NoStart`、`-Autostart`（順便開啟開機啟動；預設不開，由使用者在圖示選單勾）。
  - 不需要系統管理員權限；不改 `PATH`；不動登錄（開機啟動除外，而且只有使用者要求時）。
- `launch.vbs`：讀 `current.json` → 執行 `versions\<版本>\tray\imt-tray.vbs`，並把 `app\node\node.exe`（存在時）告訴啟動器。保持純 ASCII。
- `imt-tray.ps1`／`ImtTray.cs`：node 的找法改成「參數指定的路徑 → `PATH`」；開機啟動的登錄值在公開版指向 `launch.vbs`（不是某個版本資料夾裡的檔，更新後才不會失效）；mutex 與紀錄檔名在公開版用固定字串（不跟版本資料夾的路徑變）。git clone 的用法（直接跑 `tray\imt-tray.vbs`）行為不變。
- `uninstall.ps1`：停止伺服器與圖示 → 移除開機啟動、捷徑 → 刪 `app\`。可選元件（`python\`、`whisper-venv\`、`plamo\`、`models\`…）與 `data\`（設定與快取）各問一次才刪；預設都保留。Python 是官方 NuGet 套件解壓出來的（不寫登錄檔、沒有安裝程式），移除就是刪 `python\` 資料夾。
- `release.json` 另外帶檔案清單（相對路徑＋大小），安裝與更新解壓後用它核對完整。
- 測試：安裝腳本複製到一半中斷後重跑不留半套版本、已安裝時不原地覆蓋、拿不到更新鎖時不動任何檔；`make-release.js` 的白名單與檢查（多了不該有的檔、少了檔、有私人路徑字串都失敗）用暫存資料夾測；PowerShell 腳本把「決定要做什麼」的部分寫成可單獨呼叫的函式（找 Node 的判斷、路徑計算、要不要覆蓋），用 `test/tray.test.js` 現有的方式（呼叫 `powershell.exe` 跑函式）測；實際安裝靠真機。

### 3c 文件與設定頁的安裝引導

- `README.md`（repo 根目錄，繁體中文為主，附英文摘要）：這是什麼、需要什麼（Windows、Edge 或 Chrome＋Tampermonkey；Claude Code 可選；NVIDIA 顯示卡可選）、安裝步驟、每個功能要哪個引擎（表格）、文字會送到哪裡（Claude／Google／只在本機）、已知限制（X 上腳本只跑安裝版；Google 用的是非官方端點，可能限流或失效；沒有 Claude 也沒有顯示卡時只有網頁翻譯可用）、更新與移除、開發者怎麼從原始碼跑。
- `LICENSE`：MIT，著作權人寫 `imt-lite contributors`（不寫個人姓名）。
- `THIRD-PARTY.md`：本專案不散佈下列元件，只提供下載按鈕——Python、llama.cpp（MIT）、faster-whisper 與相關套件、Whisper 模型（MIT）、PLaMo 翻譯模型（PLaMo Community License：個人與非商業免費，商用要先向 PFN 登記；附連結）、Node。
- 設定頁的安裝引導（第一次開啟、或從側欄「開始使用」進入）：四步——裝 Tampermonkey、打開「允許使用者指令碼」、安裝腳本（現有的安裝按鈕）、選引擎（有沒有 Claude Code；沒有就帶到「模型」「環境」分頁）。這一頁也用一句話說明「腳本會自動換成和伺服器同一版，怎麼關」（D2）。三種語言。完成狀態存在瀏覽器的 `localStorage`，不進設定檔。
- 測試：`settings-i18n` 的鍵齊全；引導頁的顯示條件。真機截圖三種語言。

### 3d 檢查更新與更新（系統匣）

- 照 `plans/imt-lite-distribution.md` 階段 3 的更新流程第 1–8、10 點實作在 `ImtTray.cs`／`imt-tray.ps1`：更新鎖、下載到暫存並驗 `SHA256SUMS.txt`、解到 `versions\<新版>\` 並核對檔案清單、交易紀錄 `update.json`（`staged` → `switching` → `verifying` → `committed`／`rolledback`／`rollback-needs-restore`）、改 `current.json`、健康檢查、失敗回復（先停新版並清子行程，舊版也要過健康檢查才算回復）、每次更新前備份 `config.json`、回復時用舊版的 `--check-config` 檢查、啟動器重開時先看交易紀錄、保留前一版。安裝腳本放好的 `staged` 交易（`-ApplyStaged`）走同一段。
- **啟動器自己的交接（取代母計畫第 9 點的寫法）**：現有的啟動器在 mutex 已存在時直接退出、伺服器的標準輸入由舊啟動器持有（標準輸入一斷伺服器就自己收尾），所以「伺服器不停、換一個啟動器接手」做不到，也不做。改成：**切換時伺服器一定是停著的，由新版的啟動器重新啟動它**。順序——舊啟動器：停伺服器並確認子行程都不在 → 紀錄寫 `switching`、改 `current.json` → 放掉 mutex → 用 `launch.vbs -ResumeUpdate` 啟動新版啟動器 → 自己不退出，等新啟動器在 `update.json` 寫下「已接手」（它的 pid＋時間），上限 30 秒。新啟動器：拿到 mutex → 寫「已接手」→ 紀錄寫 `verifying` → 啟動新版伺服器、等健康檢查 → 成功寫 `committed`；失敗就停掉新版、把 `current.json` 改回去、用 `launch.vbs -ResumeUpdate` 啟動舊版啟動器（同樣等它「已接手」），由舊版啟動器啟動舊伺服器、過了健康檢查寫 `rolledback`。舊啟動器看到「已接手」才退出；等不到（新啟動器根本起不來）→ 自己把 `current.json` 改回去、重新拿 mutex、啟動舊伺服器、寫 `rolledback` 並提示「更新失敗，已回到 x.y.z」。任何一個啟動器啟動時看到沒收尾的交易，都照紀錄的階段接著做（這就是 `-ResumeUpdate` 與一般啟動共用的路徑），所以中途有人手動開圖示也不會亂。
- 查新版：只在使用者按「檢查更新」時連 `https://api.github.com/repos/<擁有者>/<儲存庫>/releases/latest`（寫死；只讀版本號、zip 與 `SHA256SUMS.txt` 的網址，網址的主機限定 github.com 與它的發佈檔主機）。不定期自動查、不靜默更新。
- 設定頁「伺服器」分頁加一列：目前版本、「檢查更新」（呼叫伺服器的 `POST /api/update/check`，伺服器去查同一個網址、回目前版本與最新版本）。有新版時顯示「到右下角的圖示先選『檢查更新』，再選出現的『更新到 x.y.z』」（圖示的更新項目要圖示自己查過才會出現）——換檔只由系統匣做，伺服器不碰自己的檔。
- git clone 的環境（沒有 `release.json`）：只提示有新版與 `git pull` 的說明，不換檔。
- 下載的 zip 沒有程式碼簽章：完整性靠 `SHA256SUMS.txt`（同一個 Release 上的檔），來源的真實性靠 GitHub 的 HTTPS 與儲存庫的擁有權——README 寫明。
- 測試：`ImtTray.cs` 裡把交易的每一步寫成可注入檔案系統與行程的函式，`test/tray.test.js` 測：每個階段中斷後重開都回到完整可用的版本（`staged`／`switching`／`verifying`）、啟動器交接（新啟動器接手成功、30 秒內沒接手由舊啟動器回復、交接途中兩邊都被關掉後重開能收尾）、安裝腳本放的 `staged` 與系統匣的更新同時發生時只有一個進行、新版健康檢查失敗回舊版、新版停不掉時回報「沒能回復」、設定讀不進去時停在 `rollback-needs-restore`、雜湊不符不解壓、zip 內有路徑逃逸拒絕、同時兩個更新只有一個拿到鎖。真機：用兩個測試版本的 zip（本機檔案伺服器當來源，測試開關只在啟動器的測試參數裡）跑一次成功的更新與一次故意失敗的更新。

### 3e 公開前檢查與第一個 Release

- 掃追蹤的檔：個人資訊、本機路徑、通行碼格式的字串（`make-release.js` 的檢查擴大到整個 repo 跑一次）。
- `test/fixtures/render-dense-cards.png`（原本是真實網頁圖片的裁切）換成授權允許再散布的圖：東京都新型コロナウイルス感染症対策サイト儲存庫（MIT）裡的一張統計卡片截圖，裁切左上角；對應測試的框與期望值跟著改，出處、授權與修改寫在 `THIRD-PARTY.md`。新圖沒有「字貼著細框線、框包到框線」的版面，那一類回歸（框線校正）改由第二張測試圖 `test/fixtures/render-dense-cards-borders.png` 涵蓋：本專案自製的合成圖（`tools/gen-fixture-dense-cards.py` 產生，版面照原本的實圖畫），測試另成一組。
- 在一台乾淨的環境（至少：新的 Windows 使用者帳號、沒有 Node）照 README 從 zip 裝到能翻譯網頁，逐步截圖。
- 建 tag、發 GitHub Release（附 zip 與 `SHA256SUMS.txt`）：**發佈前先問使用者**（這是公開發佈）。

## 不做什麼

- 不上瀏覽器商店、不做 Electron 類桌面程式、不做 macOS／Linux、不做靜默自動更新、不做程式碼簽章。
- 不搬動 git clone 環境的設定與快取位置。
- 不改腳本標頭（`@updateURL` 維持指向本機伺服器）。
- 可選元件的更新不跟著整包更新走（階段 2 的清單各自管）。

## 風險與未知

- PowerShell 執行原則：使用者下載的 `install.ps1` 可能被「來自網際網路」的標記擋下。README 給的指令用 `powershell -ExecutionPolicy Bypass -File install.ps1`；zip 解壓後檔案上的標記要不要先解除，真機確認。
- SmartScreen／防毒可能對沒有簽章的 PowerShell 與 vbs 啟動器提出警告，真機看到再寫進 README。
- 更新交易的程式在 C#（由 PowerShell 以 `Add-Type` 編譯）裡，自動測試只能測到可注入的函式；真機的兩次更新演練是必要的。
- 沒有乾淨的 Windows 機器時，「乾淨環境安裝」只能用新的使用者帳號近似（系統層級裝的 Node、Python 仍在）；Node 的自動下載用「暫時把 PATH 上的 node 藏起來」的方式驗。
- 相容下限引進之前的舊腳本不帶版本標頭：第一版只能放行；真正擋得住舊腳本要等下限第一次調高。

## 計畫審查紀錄

- Codex plan-review 第 1 次（needs-attention，4 high，全部採納）：①資料位置只改了伺服器，系統匣還是讀程式目錄的 `config.json` → 伺服器與系統匣共用同一條規則、同一張測試案例表；②「沒帶版本標頭一律拒絕」會擋掉系統匣健康檢查與設定頁 → 下限只管功能端點，列出不受限的端點並補測試；③啟動器交接的寫法和現有的 mutex、標準輸入機制衝突 → 改成切換時伺服器一定停著、新啟動器接手後才重啟，舊啟動器等「已接手」的紀錄、等不到就自己回復；④重跑安裝腳本會原地覆蓋、繞過更新交易 → 一律先放暫存再改名、不覆蓋既有版本，已安裝時交給同一套更新交易，共用更新鎖。
- 各分包的審查（實作後）：3a 由獨立的 Claude 代理審兩輪；3b 經 Codex 審 diff，另有獨立驗收；3c 經 Codex 審 diff，approve；3d 經 Codex 審 diff，另有獨立驗收。
