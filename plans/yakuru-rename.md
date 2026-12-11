# 改名 Yakuru（訳る）＋新圖示＋紫色＋setup.exe

> 規劃工具（Antigravity）逾時沒有產出草案，這份由 Claude 自己寫。

## 目標

1. 產品名稱從 imt-lite 改成 **Yakuru（訳る）**：畫面上、安裝位置、Windows 登記、瀏覽器腳本名稱、原始碼資料夾都改。
2. 新圖示（紫色圓角方塊、後面淡紫方塊放「訳」、前面白色方塊左下尖角），開始功能表、應用程式清單、右下角圖示、通知、設定頁、安裝程式用同一個。
3. 主題色從粉紅 `#ea4c89` 改成紫色：設定頁、懸浮球、「譯」按鈕、反白圖示、提示。
4. 安裝改成一個 `yakuru-setup-<版本>.exe`（Inno Setup），按兩下、有視窗精靈；移除也不再開黑色命令視窗。
5. 移除完成後自動開一頁「最後一步」，說明怎麼在 Tampermonkey 刪掉腳本。

## 已定的前提（使用者決定）

- 沒有外部使用者：**不做退場、不寫任何「從 imt-lite 搬過來」的程式**。新版不認舊安裝、不認舊腳本。
- 使用者自己兩台電腦的舊安裝與模型（約 5.5 GB）手動處理一次，順序寫在本檔最後。
- 圖示的字用 HG創英角ポップ体（Office 附帶）。リコー授權頁：成品本身不收費就不用付商用授權費；只放圖、不放字型檔。**Yakuru 之後若收費，要補買商用授權（每台、每書體 18,700 日圓）**——寫進 THIRD-PARTY.md。
- GitHub 儲存庫名稱 BrowserTranslate 不改。

## 命名規則（整個計畫照這一條）

| 用在哪 | 寫法 |
|---|---|
| 給人看的名稱、Windows 上看得到的名稱（安裝資料夾、開始功能表資料夾、登錄機碼、捷徑、腳本 `@name`） | `Yakuru` |
| 程式裡的識別字（網頁上的元素 id／class、事件名、mutex、暫存資料夾前綴、User-Agent、zip 檔名、`@namespace`、package.json 的 name） | `yakuru` |
| 短前綴 `imt-`、`IMT_`、`Imt`（`.imt-btn`、`IMT_DATA_DIR`、`imt-tray.ps1`、`ImtTray.cs`、`data-imt-userscript`、`X-Imt-Script`） | **不動** |

收尾時的檢查條件：`git grep -i "imt-lite"` 在 `plans/`、`docs/`、舊版腳本 fixture（`test-fixtures/translate-0.15.18.user.js`）以外，只剩 `plans/imt-lite-*.md` 這種指向舊計畫檔的路徑（計畫檔是歷史紀錄，不改名、不改內容）。

具體對照：

- 安裝位置 `%LOCALAPPDATA%\imt-lite\` → `%LOCALAPPDATA%\Yakuru\`（`app\`、`data\`、`logs\`、`run\`、可選元件）
- 登錄 `HKCU\...\Uninstall\imt-lite` → `...\Uninstall\Yakuru`；開機啟動名稱 `imt-lite-tray` → `yakuru-tray`（開發版帶雜湊的同理）
- 開始功能表 `Programs\imt-lite\{imt-lite.lnk, 移除 imt-lite.lnk}` → `Programs\Yakuru\{Yakuru.lnk, 移除 Yakuru.lnk}`
- mutex／事件 `Local\imt-lite-tray-*` → `Local\yakuru-tray-*`；測試用登錄前綴 `HKCU:\Software\imt-lite-test-` → `yakuru-test-`
- 發佈檔 `imt-lite-<版本>.zip` → `yakuru-<版本>.zip`（`make-release.js`、`update-check.js`、`ImtTray.cs` 的 `ZipName` 三處要一致），另加 `yakuru-setup-<版本>.exe`
- 腳本 `@name Yakuru`、`@namespace yakuru`；網頁上的 `imt-lite-*` id、`.imt-lite-tr`、`imt-lite:settings-saved`、`[imt-lite:diag]`、`imt-lite.installWait` → `yakuru-*`
- 原始碼資料夾 `imt-lite/` → `yakuru/`；commit 開頭 `imt-lite：` → `yakuru：`

## 色碼

| 用途 | 舊 | 新 |
|---|---|---|
| 強調色（按鈕、開關、懸浮球、「譯」按鈕、反白圖示、轉圈） | `#ea4c89` | `#7c3aed` |
| 強調色滑過 | `rgb(236,94,149)`／`#d63d78` | `#6d28d9` |
| 焦點外框 `--c-focus` | `#ff91bf` | `#c4b5fd` |
| 選中底色 `--c-active` | `#f1e8eb` | `#efeaff` |
| 圖示漸層 | — | `#9b6bff` → `#5b21b6` |
| 圖示後方方塊／字 | — | `#d9ccff`／`#5b21b6` |

白字放在 `#7c3aed` 上對比約 5.7，符合一般文字的要求。設定頁若有深色主題的另一組變數，同一包一起對過。

## 圖示

- 幾何（256 畫布）照已定案的 F8：外框 `RoundRect(16,16,224,224,r54)` 漸層；後方淡紫 `RoundRect(92,36,132,132,r30)`；「訳」約 92–96px、中心 (168,92)；前方白色 `(40,108,108,108)` 左下角直角（尖角）、其餘 r28；白框外描一圈 `#7440e0` 寬 14 的間隙。24 像素以下不放字。
- 產生工具 `tools/make-icon.ps1`（PowerShell＋System.Drawing，需要這台裝有 HG創英角ポップ体；沒有就報錯結束，不換字型）。輸出進 git：
  - `assets/yakuru.ico`（16、20、24、32、40、48、64、256）
  - `assets/icon-16.png`、`-20`、`-24`、`-32`、`-64`、`-256`
- 用到的地方：
  - **開始功能表捷徑、應用程式清單**：`register.ps1` 每次同步時把 `yakuru.ico` 複製到 `app\yakuru.ico`（版本資料夾外的固定位置，和固定移除入口同一個做法），兩個捷徑的圖示與 `DisplayIcon` 都指它（取代現在的 `wscript.exe,0`）。
  - **右下角圖示**：`imt-tray.ps1` 的 `New-DotIcon` 改成「載入底圖（依系統小圖示尺寸挑 16／20／24／32）＋右下角畫狀態小圓點」；圓點直徑約圖示的 50%、外圈 `#1b1b1f`；顏色：執行中 `#3ddc84`、啟動中 `#ffd54a`、沒回應 `#ff9f1a`、已停止 `#9aa0a6`、異常 `#ff5252`、別人啟動的（External）`#4aa3ff`。底圖讀不到時退回現在的純色圓點（圖示不能因為少一個檔就不見）。
  - **通知**：沿用右下角圖示，不另外處理。
  - **設定頁**：左上角標誌與 favicon 改用 `icon-64.png` 的 data URI 直接寫在 `settings.html`（不新增伺服器路由）；加一條測試比對 data URI 和 `assets/icon-64.png` 是同一份。
  - **setup.exe**：`SetupIconFile=assets\yakuru.ico`。
- `make-release.js` 白名單加 `assets/yakuru.ico` 與右下角要用的 PNG。

## setup.exe（Inno Setup 7）

**做法：setup.exe 只是外殼，安裝邏輯仍然只有 `install.ps1` 一份。**

- `installer/yakuru.iss`：把 zip 的內容包進去，執行時解到 Inno 的暫存資料夾，再以隱藏視窗執行 `install.ps1 -ResultFile <暫存檔>`，精靈頁顯示「正在安裝…」，結束後**讀結果檔**（格式見下面「結果檔」）決定最後一頁寫什麼，不看結束代碼、不看 `IMT_FROM_CMD`。
- 最後一頁依結果分四種，不可以混用：
  - `installed`（第一次安裝，伺服器已啟動）：「安裝完成，設定頁已經打開」。
  - `staged`（電腦上已經裝過）：「新版已經交給右下角的 Yakuru 圖示，接下來由它更新；完成或失敗都會在右下角通知」。**不寫「更新完成」**——`install.ps1` 在這個分支只寫入待套用的交易就返回，真正的切換、健康檢查、失敗回復都在之後由圖示做。
  - `stagedNoTray`（已裝過，但叫圖示套用時出錯）：「新版已經準備好，下次開啟 Yakuru 圖示時會套用」。
  - `failed`：顯示結果檔裡的錯誤訊息。
  - 任何一種只要 `warnings` 不是空的，就在同一頁把每一條列出來（例如伺服器 60 秒沒回應、登記沒做好、開機啟動沒設成）。
- `Uninstallable=no`、不建立 Inno 自己的移除項目、不寫 Inno 的登記：登記（開始功能表、應用程式清單、移除入口）仍由 `register.ps1` 負責。原因：之後的更新是右下角圖示自己換版本資料夾，Inno 的移除紀錄不會知道，兩套登記會互相打架。
- `PrivilegesRequired=lowest`（裝在使用者自己的資料夾，不跳系統管理員確認）。
- 已經裝過再跑一次 setup.exe＝更新到這一版（`install.ps1` 現有行為），畫面一樣是按兩下。
- 精靈語言：繁體中文（Inno Setup 7.1.1 內附 `Languages\ChineseTraditional.isl`，不用另外下載）。編譯器裝在 `%LOCALAPPDATA%\Programs\Inno Setup 7\ISCC.exe`（只裝給目前使用者）。
- 打包：`make-release.js` 加 `--setup`：先照舊做 zip，再呼叫 `ISCC.exe`（找不到就報錯、說明要先裝 Inno Setup；不帶 `--setup` 時行為不變）。`SHA256SUMS.txt` 兩個檔都列。
- zip 照樣發佈：右下角圖示的更新只認 zip；zip 裡的 `install.cmd`／`install.ps1` 留著當手動路線，README 改成以 setup.exe 為主。
- **沒簽章**：從網路下載的 setup.exe 第一次執行會跳 SmartScreen「Windows 已保護您的電腦」，要按「其他資訊 → 仍要執行」。已和使用者談過（憑證要錢），README 寫明。

### 移除不開命令視窗

- 新檔 `uninstall.vbs`：以隱藏視窗啟動同資料夾的 `uninstall.ps1 -Gui`（做法同 `launch.vbs`）。它是固定移除入口的第三個檔，要一路接完：
  - `make-release.js` 白名單加 `uninstall.vbs`（白名單是逐檔列的，不會自動收新的 vbs）。
  - `register.ps1`：和 `uninstall.cmd`、`uninstall-entry.ps1`（裝成 `app\uninstall.ps1`）一樣，每次同步複製成 `app\uninstall.vbs`；「移除 Yakuru」捷徑與 `UninstallString` 改成 `wscript.exe "<app>\uninstall.vbs"`。
  - **所有權判斷跟著改**：`uninstall.ps1` 的 `Remove-ImtShortcuts` 與 `register.ps1` 的 `Test-OwnedRegistration` 現在用「引數裡有加了引號的 `app\uninstall.cmd`」認移除捷徑；改成 `app\uninstall.vbs` 或 `app\uninstall.cmd` 任一個都算這個安裝的（過渡期做出來的捷徑也認得）。不改的話移除時會把新捷徑判成別人的、留下失效捷徑。
  - `uninstall.ps1` 清 `app\` 時把 `uninstall.vbs` 一起刪。
- `-Gui` 時三個問題改成一個視窗：「確定要移除 Yakuru 嗎？」＋兩個預設不勾的選項（一併刪除模型元件／一併刪除設定與翻譯快取）＋「移除」「取消」。之後顯示「正在移除…」，結束時依結果檔顯示（見下面「結果檔」）。
- 主控台路線（`uninstall.cmd`、直接跑 ps1、`-Yes`）行為不變，測試照舊注入 `Ask`／`CanAsk`。
- **最後一步頁**：只有結果是 `removed` 時才開（`-Gui` 與主控台都一樣；`cancelled`、`failed`、`locked`、`-Yes`、測試都不開）。把一份靜態 HTML 寫到 `%TEMP%\yakuru-removed.html` 並用預設瀏覽器開啟：說明點 Tampermonkey 圖示 → 管理面板 → Yakuru 那一列的垃圾桶；開啟動作做成可注入的 scriptblock（`OpenUrl`，和 `install.ps1` 一樣），測試不會真的開瀏覽器。

### 結果檔（setup 與移除視窗共用的契約）

現況：需要使用者看的訊息（`Say-Warn`）只有在 `IMT_FROM_CMD=1` 時才會變成結束代碼 10，直接執行 ps1 時是 0；`uninstall-entry.ps1` 在使用者取消或不能互動時也回 0。所以**隱藏執行不能靠結束代碼**。

- `install.ps1`、`uninstall-entry.ps1`、`uninstall.ps1` 各加 `-ResultFile <路徑>`（沒帶就不寫，現有行為完全不變）。結束前寫一份 UTF-8 JSON（先寫暫存檔再改名）：
  - `outcome`：安裝＝`installed`／`staged`／`stagedNoTray`／`failed`；移除＝`removed`／`cancelled`（使用者按取消，或不能互動又沒帶 `-Yes`）／`locked`（拿不到更新鎖）／`failed`（有東西沒刪掉）。
  - `warnings`：`Say-Warn` 印過的每一條（陣列）。
  - `error`：`failed` 時的訊息。
- 經固定入口移除時，`uninstall-entry.ps1` 把 `-ResultFile` 傳給它呼叫的 `uninstall.ps1`；最後的檔案以實際做移除的那一支寫的為準，入口自己只在沒走到那一步（取消、找不到目標）時寫。
- 結果檔沒出現或讀不進去（PowerShell 被擋、被強制結束）→ 視窗顯示「沒有拿到結果」並附結束代碼，不可以當成成功。
- 結束代碼與 `IMT_FROM_CMD` 的行為不動（`.cmd` 路線照舊）。

## 分包與順序

每一包：先機制筆記 → 派 agent 實作（brief 附「先讀 docs/knowledge/index.md 與相關頁」）→ 跑測試 → 送審（Codex 額度沒恢復就開獨立代理）→ 截圖驗收 → commit。

| 包 | 內容 | 動到的主要檔案 | 碰腳本？ |
|---|---|---|---|
| 1 | 圖示檔＋產生工具；設定頁換紫色、換標誌與 favicon；右下角圖示＋狀態圓點；捷徑與應用程式清單圖示 | `tools/make-icon.ps1`、`assets/*`、`settings.html`、`tray/imt-tray.ps1`、`register.ps1`、`make-release.js`、`THIRD-PARTY.md` | 否 |
| 2 | 改名（腳本以外）：顯示名稱、安裝位置、登記、mutex、zip 檔名、訊息、README；對應測試 | `server.js`、`data-dir.js`、`component-paths.js`、`instance.js`、`update-check.js`、`config.js`（註解與訊息）、`tray/*`、`install*.`、`uninstall*.`、`register.ps1`、`launch.vbs`、`settings.html`（文字與路徑）、`make-release.js`、`README.md`、`THIRD-PARTY.md`、`.gitignore`、相關測試 | 否 |
| 3 | setup.exe＋移除視窗＋最後一步頁 | `installer/yakuru.iss`、`make-release.js`、`install.ps1`、`uninstall-entry.ps1`、`uninstall.ps1`、`register.ps1`、新的小 vbs、`README.md`、測試 | 否 |
| 4 | **凍結視窗**：腳本（`@name`／`@namespace`、紫色、`imt-lite-*` 識別字、訊息裡的路徑、連不到伺服器時加一句「已移除請到 Tampermonkey 刪腳本」、腳本版本＋1）；設定頁與腳本共用的事件名；其餘測試；`git mv imt-lite yakuru`；`.gitignore`／`.gitattributes`／`make-release.js` 的路徑；package.json 的 name；程式版本 → `0.16.0` | 幾乎全部 | 是 |

- 包 1–3 不動 `userscript/translate.user.js`，可以和另一個對話（正在做腳本 0.15.51）並行；`settings.html` 它也會動（直播字幕區塊與 `live.*` 鍵），我每包開工前先 `git pull`、只改自己的區塊、小步提交。
- **包 2、3 做完先留在分支上（`yakuru-pkg2`、`yakuru-pkg3`），和包 4 一起進 main。** 原因：使用者這段期間用的是過渡版 0.15.53（包 1），另一個對話還會在舊名稱上出修正版；main 若先變成「程式叫 Yakuru、腳本還叫 imt-lite」，那些修正版就打包不出來。真機驗收等包 4。
- 改名後，圖片翻譯與語音辨識的真機測試預設找 `%LOCALAPPDATA%\Yakuru\whisper-venv`；資料夾還沒搬之前用 `IMT_TEST_PYTHON=<舊位置的 python.exe>` 跑，否則約 92 支會被跳過。
- 包 4 要另一個對話先把手上的東西推完並暫停；我一個 commit 做完、推上去，它再 pull。`.claude/worktrees/` 底下有二十個左右的代理工作區（多半是做完沒清的），資料夾改名不影響它們，但之後若有人要從那些分支合併，要靠 git 的改名偵測；包 4 開工前列給使用者確認可不可以清。
- 包 4 之後 `.claude/settings.json` 裡若有寫死 `imt-lite/` 路徑的權限規則會失效；那個檔不是我的，只回報、不改。

## 測試方式

- 自動：`npm test`（`node --test test/*.test.js`）每包前後各跑一次，比對通過數。安全限制不變——測試與代理**不可以碰**真的 `%LOCALAPPDATA%\Yakuru\`（以及還沒移除的 `%LOCALAPPDATA%\imt-lite\`）、真的開始功能表、真的 `HKCU\...\Uninstall\Yakuru`，不在 8787 啟動伺服器。
- 新增的測試：
  - 命名一致：`make-release.js`、`update-check.js`、`ImtTray.cs` 三處的 zip 檔名同一個樣式。
  - 收尾檢查：受版控的程式檔裡沒有 `imt-lite`（排除清單如「命名規則」）。
  - 圖示：`.ico` 含八個尺寸；右下角六種狀態都產得出圖示；底圖缺檔時退回純色圓點。
  - 設定頁的 data URI 與 `assets/icon-64.png` 相同。
  - 移除：`-Gui` 的選項對應到原本三個問題的答案；結果檔在 `removed`／`cancelled`／`locked`／`failed` 與「有警告」各情形內容正確；最後一步頁只在 `removed` 且不是 `-Yes` 時開（取消時不開）。
  - 移除入口三個檔：打包出來的 zip 有 `uninstall.vbs`；`register.ps1` 同步後 `app\uninstall.vbs` 存在、捷徑與 `UninstallString` 指向它；用新捷徑裝好再移除，捷徑與資料夾都被刪掉（不會被判成別人的）。
  - 安裝結果檔：第一次安裝＝`installed`；已裝過＝`staged`（不是 `installed`）；叫圖示套用失敗＝`stagedNoTray`；失敗＝`failed`；`Say-Warn` 的訊息在沒有 `IMT_FROM_CMD` 時也進 `warnings`。
  - setup：`make-release.js --setup` 在沒有 ISCC 時報錯、不留半成品。
- 截圖驗收（Claude in Chrome／桌面截圖，逐張看）：
  - 設定頁每個分頁：標誌、favicon、按鈕、開關、選項、進度條都是紫色，沒有殘留粉紅。
  - 網頁上：懸浮球（淺色與深色網站各一）、反白圖示、輸入框「譯」按鈕、轉圈、錯誤提示。
  - 開始功能表資料夾、應用程式清單、右下角六種狀態（至少執行中、啟動中、已停止三種真的看到）、通知。
  - setup.exe 精靈每一頁、SmartScreen 那一頁、裝完設定頁自己打開。
  - 移除視窗、最後一步頁。
- 真機（使用者）：照最後一節的順序在兩台電腦各做一次。

## 不做什麼

- 不寫舊安裝／舊腳本的偵測、搬遷、提示。
- 不改 `plans/`、`docs/` 既有內容與檔名（知識庫裡描述現況的路徑，收尾時另外用「Wiki 建議」提案）。
- 不改短前綴 `imt-`／`IMT_`／`Imt`，不改 `imt-tray.ps1`、`ImtTray.cs` 的檔名。
- 不改 GitHub 儲存庫名稱、不買簽章憑證、不把右下角圖示改成自己的 .exe（通知來源仍顯示 Windows PowerShell；A3 另案）。
- 不用 Inno Setup 的移除與登記功能。
- 不發佈第一個 GitHub Release（另外決定）。

## 風險與已知問題

- **搬模型後 Python 環境可能壞掉**：`whisper-venv\pyvenv.cfg` 的 `home` 寫的是舊的絕對路徑（`...\imt-lite\python`）。搬完要改這一行並實測語音辨識與譯圖；改不好就重裝那個元件（要重新下載）。`components\` 的狀態檔若記了絕對路徑也一樣要看。包 4 之前先在暫存資料夾複製一份小的環境實測改法。
- 紫色在深色網站上不如粉紅顯眼：懸浮球要在深色網站截圖確認看得到；不夠就加淺色外框，不換色。
- Inno Setup 7 的細節（隱藏執行、進度頁、結束代碼處理）實作前先查官方文件，不靠記憶。
- 包 2 改 mutex／開機啟動名稱後，開發版圖示與舊名稱的開機啟動項互不認得：這台的開發版開機啟動項已經移除，另一台動手前先查。
- 資料夾改名（包 4）之後，舊 commit 的路徑用 `git log --follow` 才追得到。
- **新舊腳本並存**：`@namespace` 改了又不偵測舊腳本，舊的 imt-lite 腳本沒刪之前，兩支會同時跑（兩顆懸浮球、同一段翻兩次、字幕疊兩層）。不寫程式處理（使用者決定不做退場），靠順序：切換步驟裡**先刪舊腳本再裝新版**。
- 和另一個對話的協調（2026-12-11）：它的設定頁／腳本 0.15.51 還在兩個代理工作區，推完會通知；包 2 動 `settings.html` 的文字與路徑要等它推完再 rebase；包 4 的腳本部分由這邊在同一個 commit 做完，它會明講「可以開凍結視窗」。

## 使用者兩台電腦的切換順序（包 4 完成、setup.exe 打包好之後）

0. （有用過開發版的電腦）先在開發版的右下角圖示把「開機自動啟動」關掉——資料夾改名後舊的啟動項會指向不存在的檔、圖示選單也關不掉它。拉下新的 main 之後，把原始碼資料夾裡留下的 `imt-lite\config.json`、`imt-lite\cache\` 搬進 `yakuru\`，再刪掉空的 `imt-lite\`（這兩個是本機資料、不在 git 裡，`.gitignore` 改名後不再遮住舊位置，不搬的話 `git add -A` 會把通行碼一起加進去）。
1. 開始功能表 → imt-lite → 移除 imt-lite，回答 `y`；兩個「要不要一起刪」都保留。
2. 把 `%LOCALAPPDATA%\imt-lite` 整個資料夾改名成 `%LOCALAPPDATA%\Yakuru`（模型、Python 環境、設定、快取一次帶過去）。
3. 檢查 `whisper-venv\pyvenv.cfg` 的 `home`：指向安裝資料夾外面（例如 Microsoft Store 的 Python）就不用改；指向 `...\imt-lite\python` 才要改成 `...\Yakuru\python`。家裡這台（2026-12-11 唯讀查過）是前者，整個資料夾改名就能用；`activate*` 腳本裡的舊路徑用不到，不用管。另一台動手前同樣先查。
4. 在 Tampermonkey 刪掉舊的 imt-lite 腳本。
5. 執行 `yakuru-setup-0.16.0.exe`；設定頁自己打開後按安裝腳本。
6. 驗：網頁翻譯、語音辨識（直播字幕）、圖片翻譯各跑一次。

## 審查紀錄

- 實作審查：包 1、包 2、包 3、圖示小尺寸各由 Codex 審整份 1 次（包 3 的 1 條修正後由獨立代理驗收；「拒絕不認得的參數」另由 Codex 審 1 次、1 條已修）。包 4 送審時 Codex 額度用完，改由獨立代理審：5 條——本機開發資料失去 `.gitignore` 保護（寫進切換順序第 0 步，這台由合併時一併搬）、Prime Video 狀態提示被截斷（改成換行）、舊腳本並存（已知、靠順序）、開發版開機啟動項變孤兒（寫進第 0 步）、本計畫檔沒提交（隨包 4 提交）。
- Codex 審計畫 1 次（3 條，全部採納）：①已裝過時 `install.ps1` 只排入待套用就返回，setup 不可以寫「更新完成」→ 最後一頁分四種結果；②新的移除 vbs 要接上打包白名單、固定入口複製、捷徑所有權判斷 → 補上；③隱藏執行不能靠結束代碼（警告與取消都會變成 0）→ 新增結果檔契約。
