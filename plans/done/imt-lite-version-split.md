# imt-lite 產品版本與腳本版本脫鉤及更新後腳本提示開啟設定頁計畫

> 草案由 Antigravity CLI 產出（codex-dispatch plan-architect，conversation 3ba2ddf7-91e7-4a3f-858d-2957a8ac600c），Claude 修訂了三處：
> ① 產品版本的起始號碼改成 `0.15.50`（這次改動本身就是「程式有變、腳本沒變」的一版，草案沿用 `0.15.49` 會和已經裝在使用者電腦上的那一份同號）；
> ② 草案留給使用者決定的三件事改成直接採用建議的做法（見「已採用的做法」），都是事後容易改的顯示與位置；
> ③ 補上真機驗收清單與和另一個對話的分工。

使用者的決定（2026-12-11）：伺服器（程式）的版本不要和油猴腳本的版本號綁在一起；更新完之後如果腳本有更新，和第一次安裝一樣跳到設定頁，讓使用者可以直接按更新或安裝。

## 目標

1. **需求 (A) 產品版本與腳本版本脫鉤**：讓產品（發佈）版本與 Tampermonkey 瀏覽器腳本版本（`@version`）各自獨立管理。
   - 產品版本每次發佈遞增，起始值 `0.15.50`（目前裝在使用者電腦上的是舊做法打包的 `0.15.49`）；決定 zip 檔名、`SHA256SUMS.txt` 內容、`release.json` 的 `version`、`versions\<版本>` 資料夾、`current.json`、Windows 解除安裝登記的 `DisplayVersion`，以及 GitHub Releases 的更新比較基準。
   - 腳本版本（`imt-lite/userscript/translate.user.js` 的 `@version` 與 `const VERSION`）維持現值 `0.15.49`，只在腳本內容變動時才遞增；繼續作為 `/userscript/latest`、腳本相容下限 `MIN_SCRIPT_VERSION`（`X-Imt-Script`）、設定頁腳本版本檢查與橘色落後橫幅的依據。
   - 系統匣選單、設定頁與伺服器 API 明確區分「程式版本」與「腳本版本」，不再混用同一個數字。
2. **需求 (B) 更新成功且腳本版本有變時自動開啟設定頁**：公開版透過系統匣完成更新交易（`Updater` 進入 `Committed` 且新伺服器通過健康檢查）後，若新版附帶的腳本版本與更新前那一版附帶的腳本版本不同，比照第一次安裝由預設瀏覽器開啟設定頁並直接落在使用者可立即點擊「安裝／更新腳本」的位置；腳本版本相同、更新失敗回復、或 `Committed` 後中斷再重開補做收尾時都不開啟。

### 產品版本來源評估與建議

| 方案 | 優點 | 缺點 |
| --- | --- | --- |
| **建議：`imt-lite/package.json` 的 `"version"`** | 檔案已存在、符合 Node 專案慣例；JSON 格式可直接由 Node（`make-release.js`、`server.js`）與 C#（`ImtTray.cs` 的 `JavaScriptSerializer`）讀取；**不需放進 Release zip**（維持現有不打包開發檔的規則，公開版仍以 `release.json` 的 `version` 為唯一來源）；不與另一位開發者改動重疊。 | 既有 `test/make-release.test.js` 的 `fakeRepo()` 將 `package.json` 寫成 `{}`，需補上 `"version"` 欄位；需在 `package.json` 的 `description` 與註解寫明用途，避免誤用 `npm version` 產出非預期 commit／tag。 |
| 備選：獨立版本檔（例如 `imt-lite/VERSION`） | 單一職責、純文字一行，不涉 npm 語意。 | 多維護一個新檔；若不進 zip 與 `package.json` 完全同構，若進 zip 則與 `release.json` 重複成為雙重來源；對 Node 專案開發者較不直覺。 |

本計畫採 **`imt-lite/package.json` 的 `"version"`** 為開發版與打包時的產品版本唯一來源；公開版（Release zip）以打包寫入的 `release.json` 為唯一來源（`package.json` 維持不進 zip）。

## 涉及檔案

修改：

- `imt-lite/package.json`：新增 `"version": "0.15.50"`，更新 `"description"` 註明同時記錄產品版本。
- `imt-lite/tools/make-release.js`：新增讀取 `imt-lite/package.json` 的產品版本函式（`readProductVersion`）；保留 `readScriptVersion` 檢查腳本標頭與 `VERSION` 一致；zip 檔名與 `release.json.version` 改用產品版本，`release.json` 新增 `scriptVersion` 欄位；`package.json` 維持不納入白名單。
- `imt-lite/server.js`：**僅動以下 4 處非翻譯路徑段落**，完全不動翻譯處理器與 `live*.js` 呼叫：
  1. `MIN_SCRIPT_VERSION` 註解區（約 L101–L109）：補註僅比對腳本 `@version`（`X-Imt-Script`），不涉及產品版本（邏輯不動）。
  2. `createServer(options)` 選項解構（約 L316–L320）：與 `releaseJsonPath` 並列新增 `packageJsonPath = path.join(__dirname, 'package.json')`。
  3. `handleGetSettings` 與 `readCurrentVersion`（約 L1000–L1031）：`readCurrentVersion()` 在無 `release.json`（git clone）時改讀 `packageJsonPath` 的 `version`（不退回 `readUserscriptVersion()`）；`handleGetSettings` 的 `meta` 新增 `appVersion`（保留 `userscriptVersion`）。
  4. `handleStatus`（約 L1104–L1146）：回應新增 `appVersion` 與 `userscriptVersion` 兩個唯讀欄位。
- `imt-lite/settings.html`：**僅動以下 4 處段落**，不動任何翻譯分頁、模型、環境、快取編輯器：
  1. 側欄 `#brand-ver` 註解（約 L630–L631）：改註明顯示程式版本 `meta.appVersion`。
  2. `I18N` 三語字典（`zh-TW` 約 L2259–L2269、`en` 約 L3183–L3193、`ja` 約 L4107–L4117）：調整 `upd.current` 為明確的「程式版本」，新增 `upd.currentWithScript`（同時顯示程式版本與附帶腳本版本）；不動 `us.*` 鍵與橘色橫幅邏輯。
  3. `brandVersion()`（約 L6894–L6904）：優先讀 `meta.appVersion`，僅在舊伺服器完全沒送 `appVersion` 鍵時退回 `meta.userscriptVersion`。
  4. `renderUpdateRow()`（約 L6917–L6932）：在「伺服器 → 狀態 → 版本」列明確顯示程式版本與附帶腳本版本；維持 `renderOutdated()`、`renderUserscript()`、`renderGuide()` 繼續使用 `meta.userscriptVersion`。
- `imt-lite/tray/ImtTray.cs`：
  - `Supervisor` 新增 `AppVersion()`（公開版讀 `release.json.version`，git clone 讀 `package.json.version`，不退回腳本版本）；保留 `ScriptVersion()` 專讀 `userscript/translate.user.js`。
  - `UpdateLogic` 新增 `ReadScriptVersionFromDir(string dir)`（優先讀 `release.json.scriptVersion`，舊版缺少該欄位時退回讀 `userscript/translate.user.js` 的 `@version`）與 `ScriptVersionChanged(string fromDir, string toDir)`。
  - `UpdateController` 建構子改以產品版本為 `currentVersion`（不退回腳本版本）。
  - `UpdateHost` 新增 `SettingsUrl(int port)`、`OpenSettings`（可注入委派）與 `OpenBrowser`（`ForSupervisor` 測試注入用），`ForSupervisor` 在 `TestMode` 下不開真實瀏覽器。
  - `Updater.Forward` 在 `Committed` 且 `Finalize(t)` 刪完 `update.json` 後，若 `scriptChanged` 為真則呼叫 `OpenSettings`（失敗只記紀錄、不影響交易成功）；`Updater.Finalize` 不呼叫 `OpenSettings`。
- `imt-lite/tray/imt-tray.ps1`：改取 `$appVersion = $sup.AppVersion()` 與 `$scriptVersion = $sup.ScriptVersion()`；傳 `$appVersion` 給 `UpdateController`；`Update-Ui` 選單清楚分開顯示「程式 x.y.z」與「腳本 x.y.z」。
- `README.md`：「更新與移除」與「從原始碼執行（開發者）」補充產品版本與腳本版本獨立、更新後腳本版本有變才自動開啟設定頁的說明。
- 測試：`imt-lite/test/make-release.test.js`、`imt-lite/test/update-check.test.js`、`imt-lite/test/script-version-http.test.js`、`imt-lite/test/settings-i18n.test.js`、`imt-lite/test/tray.test.js`、`imt-lite/test/tray-update.test.js`、`imt-lite/test/install.test.js`。

不修改：

- `imt-lite/userscript/translate.user.js`、`imt-lite/live*.js`（包含 `live/whisper_worker.py`）、`imt-lite/update-check.js`、`imt-lite/install.ps1`、`imt-lite/register.ps1`、`imt-lite/uninstall.ps1`、`imt-lite/uninstall-entry.ps1`、`imt-lite/launch.vbs`、`imt-lite/tray/imt-tray.vbs`、`imt-lite/data-dir.js`。

## 步驟

### 包 1：產品版本來源、打包與 `release.json`

1. 在 `imt-lite/package.json` 新增 `"version": "0.15.50"` 並更新 `"description"`。腳本的 `@version` 不動（維持 `0.15.49`）。
2. 修改 `imt-lite/tools/make-release.js`：
   - 新增 `readProductVersion(text)`：解析 `imt-lite/package.json` 的 `version`，驗證符合 `VERSION_RE`（`^\d+\.\d+\.\d+$`）；缺失或格式錯誤時加入 `pre` 問題清單並中止打包。
   - 保留 `readScriptVersion(text)`：打包前同樣驗證 `userscript/translate.user.js` 的 `@version` 與 `const VERSION` 一致且符合 `VERSION_RE`，取得 `scriptVersion`。
   - `buildRelease()` 以產品版本命名 `imt-lite-${version}.zip` 與 `SHA256SUMS.txt` 內容；寫入 `release.json` 時維持 `schema: 1`、`updater: UPDATER_PROTOCOL` 並新增 `scriptVersion`：
     ```js
     const manifest = { schema: 1, version, scriptVersion, updater: UPDATER_PROTOCOL, files: manifestFiles };
     ```
   - 回傳物件增加 `scriptVersion`，CLI 輸出同步印出產品版本與附帶腳本版本；匯出 `readProductVersion`。
   - 確認 `imt-lite/package.json` 仍不在 `REQUIRED_FILES`／`GLOBS` 中（不進 zip）。
3. 確認 `install.ps1` 與 `register.ps1` 無需功能改動：`install.ps1` 的 `Read-ReleaseManifest` 讀 `release.json.version`（即產品版本）用於 `versions\<dir>`、`current.json`、`update.json` 與呼叫 `register.ps1 -Version`，因此 Windows 登記的 `DisplayVersion` 自動成為產品版本。
4. 更新 `imt-lite/test/make-release.test.js`（及 `imt-lite/test/install.test.js` 補測產品版本 ≠ 腳本版本時的 `DisplayVersion`）。

### 包 2：伺服器 API 與設定頁顯示

1. 修改 `imt-lite/server.js`（僅動上述 4 處，不碰翻譯路徑）：
   - `createServer(options)` 新增 `packageJsonPath = path.join(__dirname, 'package.json')`。
   - 修改 `readCurrentVersion()`，規則和系統匣完全相同：**`release.json` 存在就是公開版**——`version` 合法回 `{ current: v, isRelease: true }`，讀不懂、缺 `version` 或格式不對回 `{ current: null, isRelease: true }`（不改讀 `package.json`）；**`release.json` 不存在**才讀 `packageJsonPath` 的 `version`（合法回 `{ current: v, isRelease: false }`，否則 `{ current: null, isRelease: false }`）。任何情況都不退回 `readUserscriptVersion()`。
   - `handleGetSettings()`：取得 `cur = await readCurrentVersion()`，在 `meta` 新增 `appVersion: cur.current`；`userscriptVersion` 維持由 `readUserscriptVersion()` 讀取。
   - `handleStatus()`：回應新增 `appVersion: (await readCurrentVersion()).current` 與 `userscriptVersion: await readUserscriptVersion()`。
   - 確認 `handleUserscriptLatest()`（`/userscript/latest` 回的 `version`）與 `MIN_SCRIPT_VERSION`／`scriptTooOld()` 完全維持腳本版本語意；只在註解補明不混用產品版本。
2. 修改 `imt-lite/settings.html`（僅動上述 4 處）：
   - `brandVersion(meta)` 改讀 `meta.appVersion`（僅當 `!hasOwn(meta, 'appVersion')`＝連到舊伺服器時退回 `meta.userscriptVersion`；`appVersion` 為 `null` 則回 `''` 隱藏 `#brand-ver`）。
   - `I18N` 三語調整 `upd.current` 為明確的程式版本文案（如 `程式版本 {v}`／`App version {v}`／`アプリバージョン {v}`），新增 `upd.currentWithScript`（如 `程式版本 {v}・瀏覽器腳本 {script}` 對應三語）並確認佔位符三語一致、無未使用鍵、無殘留硬編碼中日韓字元。
   - `renderUpdateRow()` 以 `brandVersion(state.meta)` 與 `validScriptVersion(state.meta.userscriptVersion)` 畫 `#upd-current`，清楚區分程式版本與伺服器附帶腳本版本。
   - 維持 `renderUserscript()`、`renderOutdated()`（橘色橫幅 `#us-outdated`）、`renderGuide()` 與各功能腳本門檻全數使用 `meta.userscriptVersion`。
3. 更新 `imt-lite/test/update-check.test.js`、`imt-lite/test/script-version-http.test.js` 與 `imt-lite/test/settings-i18n.test.js`。

### 包 3：系統匣版本解耦與顯示

1. 修改 `imt-lite/tray/ImtTray.cs`（維持 UTF-8 BOM 與 C# 5 語法）：
   - `UpdateLogic` 新增純靜態輔助：
     - `ReadAppVersion(string dir, bool isRelease)`：`isRelease` 為真時讀 `release.json` 的 `version`，為假時讀 `package.json` 的 `version`，均經 `UpdateLogic.IsVersion` 驗證；讀不到回 `null`。
     - `ReadScriptVersionFromFile(string userscriptPath)`：從 `// ==UserScript==` 標頭讀 `@version` 並以 `UpdateLogic.IsVersion` 驗證。
     - `ReadScriptVersionFromDir(string dir)`：先讀 `dir\release.json` 的 `scriptVersion`（通過 `IsVersion` 即回傳），否則退回讀 `dir\userscript\translate.user.js` 的 `@version`（相容舊版無 `scriptVersion` 欄位的 `release.json`）；皆無效回 `null`。
     - `ScriptVersionChanged(string fromDir, string toDir)`：僅當兩邊皆取得合法 `x.y.z` 且 `CompareVersions(fromV, toV) != 0` 時回 `true`。
   - `Supervisor` 新增 `AppVersion()`（呼叫 `UpdateLogic.ReadAppVersion(serverDir, File.Exists(Path.Combine(serverDir, "release.json")))`）；`ScriptVersion()` 維持讀 `userscript\translate.user.js`。
   - `UpdateController` 建構子第 6 參數語意改為 `appVersion`（相容既有測試傳入字串）：`isRelease` 時讀 `release.json.version`（失敗才用合法的 `appVersion`）；非 `isRelease` 時優先用合法的 `appVersion`，若為空再讀 `package.json.version`，絕不混入腳本版本。
2. 修改 `imt-lite/tray/imt-tray.ps1`（維持 UTF-8 BOM）：
   - 啟動時同時取得 `$appVersion = $sup.AppVersion()` 與 `$scriptVersion = $sup.ScriptVersion()`。
   - 建立 `UpdateController` 時傳入 `$appVersion`。
   - `Update-Ui` 的 `Running` 詳情列（`$miDetail`）清楚區分顯示：`程式 $appVersion`（有值時）與 `腳本 $scriptVersion`（有值時），其後接 PLaMo／語音辨識狀態。
3. 更新 `imt-lite/test/tray.test.js` 與 `imt-lite/test/tray-update.test.js`（涵蓋 `package.json` 開發版、`release.json` 公開版與腳本版本不同時的比對與顯示）。

### 包 4：更新成功且腳本版本變更時自動開啟設定頁

1. 在 `imt-lite/tray/ImtTray.cs` 的 `UpdateHost` 新增（沿用 `SyncRegistration` 的可注入＋測試模式保護架構）：
   - `public static string SettingsUrl(int port)`：回傳 `"http://127.0.0.1:" + port + "/settings#start"`（預設落於「開始使用」分頁：無需捲動即可同時看見頂端橘色落後橫幅 `#us-outdated` 與主要按鈕 `#gs-us-install`「安裝／更新腳本」，且 `resolvePage('#start', s)` 不受 `localStorage` 已按過「完成」影響）。
   - `public Action<string> OpenSettings;`（參數為新版腳本版本；`null` 表示不開）與 `public Action<string> OpenBrowser;`（測試注入用，避免開啟真實瀏覽器）。
   - `UpdateHost.ForSupervisor` 在 `!string.IsNullOrEmpty(launcher)` 時設定 `h.OpenSettings`，由 `RunOpenSettings(h, sup.Snap().Port, scriptVer)` 執行：組出 `url = SettingsUrl(port)` → 若 `h.OpenBrowser != null` 則呼叫之 → 若 `h.TestMode` 則只記紀錄並返回（絕不開真實瀏覽器）→ 正式模式才以 `Process.Start(new ProcessStartInfo(url) { UseShellExecute = true })` 開啟瀏覽器並記紀錄。
2. 在 `imt-lite/tray/ImtTray.cs` 的 `Updater.Forward` 接線：
   - 確認新伺服器健康後、寫入 `Committed` 前先計算 `toScript` 與 `bool scriptChanged = UpdateLogic.ScriptVersionChanged(DirPath(t.From.Dir), DirPath(t.To.Dir));`。
   - `t.Phase = UpdateTxn.Committed; Save(t); Step("committed"); Finalize(t);`。`Finalize` 是盡力收尾：清舊版、同步登記、刪 `update.json` 各自失敗都只記紀錄，返回不代表每一項都成功；同步登記最多會等 60 秒。
   - 開啟設定頁的條件＝「交易已經是 `Committed`」而且「現在伺服器還有回應」：`Finalize` 返回後、開啟之前再做一次健康檢查（用 `UpdateHost` 既有的健康檢查動作），沒有回應就不開、記一行紀錄。不以 `update.json` 有沒有刪掉、登記有沒有成功當條件。
   - 若 `scriptChanged` 為真，呼叫 `OpenSettingsSafe(toScript)`（`try/catch` 捕捉非 `SimulatedCrash` 例外並只記紀錄，不影響交易結果）。
   - `Updater.Finalize` **不呼叫** `OpenSettings`：`Committed` 後中斷、重開時由 `Resume` 補做 `Finalize` 的那一次不開瀏覽器（避免重複開；那時伺服器也可能還沒啟動）。
3. 在 `imt-lite/test/tray-update.test.js` 補齊完整自動測試（見下節）。

### 包 5：相容與遷移、文件

1. **已安裝舊版相容與遷移路徑**：
   - 舊版（如 `0.15.49`）的 `release.json` 僅有 `{ schema: 1, version: "0.15.49", updater: 1, files: [...] }`（無 `scriptVersion`）。
   - 舊版系統匣下載新版（如產品 `0.15.50`、腳本 `0.15.49` 或 `0.15.50`）時，舊版 `Stager.VerifyRelease` 只檢查 `version` 與 `files`，自動忽略新增的 `scriptVersion` 欄位並放行交接。
   - 交接後由**新版**系統匣執行 `Forward`：`ReadScriptVersionFromDir(fromDir)` 在舊版 `release.json` 找不到 `scriptVersion` 時，自動退回讀取舊版目錄的 `userscript\translate.user.js` 標頭 `@version`（每一版舊 zip 皆含此檔），準確比對新舊腳本版本決定是否開設定頁。
   - 新版 `install.ps1` 面對已安裝舊版，依舊檢查舊版 `release.json.updater >= 1` 後寫入 `staged` 交給舊版圖示交接，流程完全無縫。
   - 舊版 `settings.html` 連新版伺服器會忽略多出的 `meta.appVersion`；新版 `settings.html` 連舊版伺服器因無 `appVersion` 鍵會退回 `meta.userscriptVersion`。
2. 更新 `README.md`：
   - 「更新與移除」說明程式版本與腳本版本分開管理，以及透過系統匣更新（或新版 zip 的 `install.cmd` 更新）成功後，只有腳本版本有變更時會自動開啟設定頁方便更新腳本，沒變則不開。
   - 「從原始碼執行（開發者）」簡述產品版本位於 `imt-lite/package.json`、腳本版本位於 `imt-lite/userscript/translate.user.js`。

## 測試方式

所有測試在 `imt-lite/` 以 `npm test`（或單獨 `node --test test/<檔名>.test.js`）執行；**全程不連真實 GitHub、不開真實瀏覽器、不碰真實開始功能表與真實 HKCU 解除安裝登錄**。

- **包 1（`test/make-release.test.js`、`test/install.test.js`）**：
  - `package.json` 版本（如 `2.0.0`）與 `translate.user.js` 版本（如 `1.2.3`）不同時：zip 檔名為 `imt-lite-2.0.0.zip`、`SHA256SUMS.txt` 對應 `imt-lite-2.0.0.zip`、`release.json` 含 `version: "2.0.0"` 與 `scriptVersion: "1.2.3"`、zip 內不含 `package.json`。
  - `package.json` 缺少 `version` 或格式非法（如 `1.2`、`1.2.3-beta`）→ 打包前失敗且不產出 zip。
  - `install.ps1` 安裝產品 `2.0.0`／腳本 `1.2.3` 的假 Release（暫存 `LOCALAPPDATA`、`-StartMenuDir`、`-UninstallKey`）→ `versions\2.0.0`、`current.json.version === '2.0.0'`、暫存登錄 `DisplayVersion === '2.0.0'`。
- **包 2（`test/update-check.test.js`、`test/script-version-http.test.js`、`test/settings-i18n.test.js`）**：
  - `release.json` 存在但內容壞掉、缺 `version`、`version` 格式不對，而 `package.json` 的版本合法 → 伺服器回 `current: null`、`isRelease: true`（不讀 `package.json`）；系統匣的 `AppVersion()` 同樣回 `null`。兩邊各測這三種。
  - `POST /api/update/check`：公開版用 `release.json.version`（忽略不同的腳本 `@version`）；git clone 用 `package.json.version`（忽略不同的腳本 `@version`）；`package.json` 缺版本時 `current: null`、`hasUpdate: true`（不誤讀腳本版本）。
  - `GET /api/settings` 回 `meta.appVersion` 與 `meta.userscriptVersion` 各自獨立；`GET /api/status` 回 `appVersion` 與 `userscriptVersion`；`GET /userscript/latest` 的 `version` 仍為腳本版本。
  - `MIN_SCRIPT_VERSION`／`X-Imt-Script`：產品版本調高或調低完全不影響 426 門檻判定。
  - `settings.html` 靜態測試：三語鍵與佔位符完整、無未使用鍵、無 CJK 殘留；`brandVersion()` 測試新伺服器（`appVersion` 優先、`appVersion: null` 回空字串）與舊伺服器退回；`renderUpdateRow()` 顯示程式版本與附帶腳本版本；`renderOutdated()` 橘色橫幅維持以 `meta.userscriptVersion` 判斷。
- **包 3（`test/tray.test.js`、`test/tray-update.test.js`）**：
  - `Supervisor.AppVersion()`：公開版讀 `release.json.version`、git clone 讀 `package.json.version`，皆不受 `translate.user.js` `@version` 影響；`Supervisor.ScriptVersion()` 仍讀 `@version`。
  - `UpdateController.BeginCheck()`：git clone 產品 `1.0.0`／腳本 `9.9.9` 對照測試伺服器 `1.1.0` 仍判有新版；公開版產品 `1.1.0`／腳本 `0.9.0` 對照 `1.1.0` 判已最新。
  - `imt-tray.ps1` 語法解析、BOM 檢查、`Snapshot`／`UpdateController` 成員對應測試全數通過。
- **包 4（`test/tray-update.test.js`，沿用模擬啟動器＋`UpdateHost.OpenSettings`／`OpenBrowser` 注入＋`TestMode`）**：
  - **圖示「更新到 x.y.z」（`UpdateFrom`）**：腳本版本不同（`0.15.49` → `0.15.50`）→ `Committed` 後呼叫 `OpenSettings` 一次；腳本版本相同（產品 `0.15.49` → `0.15.50`，腳本皆 `0.15.49`）→ 不呼叫。
  - **新版 zip 的 `install.ps1` 更新（`staged` → `ApplyStagedNow`／`Resume`）**：腳本有變 → 開一次；腳本沒變 → 不開。
  - **已安裝舊版相容**：舊版 `release.json` 無 `scriptVersion`、僅有 `userscript/translate.user.js` `@version 0.15.49`，更新到新版 `scriptVersion: "0.15.49"` 不開、更新到 `scriptVersion: "0.15.50"` 開一次。
  - **同一版修復（`1.0.0` → `1.0.0-<timestamp>`）**：腳本相同 → 不開；腳本不同 → 開一次。
  - **收尾不順利時**：同步登記失敗（丟例外或回非 0）、`update.json` 刪不掉 → 腳本有變時照樣開一次；`Finalize` 期間伺服器退出（開啟前的健康檢查失敗）→ 不開、紀錄有一行說明，交易結果仍是成功。
  - **`ForSupervisor` 預設實作與防呆**：`TestMode = true` 未注入 `OpenBrowser` 時不開真實瀏覽器並記紀錄；注入 `OpenBrowser` 配自訂 port（如 `9123`）驗證收到 `http://127.0.0.1:9123/settings#start`；git clone（`launcher = null`）不設 `OpenSettings`。

### 失敗情境

| 情境 | 預期行為 | 測試驗證 |
| --- | --- | --- |
| 更新失敗回復（新版健康檢查失敗、交接逾時、停不掉新版進入 `NotRecovered`、舊版 `--check-config` 失敗進入 `NeedsRestore`、套用前 `Aborted`） | 絕不進入 `Committed`，不呼叫 `OpenSettings`，不開瀏覽器。 | `tray-update.test.js` 模擬各失敗路徑，斷言 `openCalls.Count === 0`。 |
| `Committed` 寫完後於 `Step("committed")` 或 `SyncRegistration` 中斷，下次開啟圖示由 `Resume` 補做 `Finalize` | `Resume` 僅補做 `Prune`、`SyncRegistration` 與刪除 `update.json`，**不呼叫 `OpenSettings`**（避免重複開，也避免伺服器未啟動前開空頁）。 | `tray-update.test.js` 注入 `crash['committed'] = $true` 後 `Start-Launcher`，斷言 `openCalls.Count === 0` 且收尾完成。 |
| `OpenSettings` 拋出例外（例如系統無預設瀏覽器） | 例外被捕捉並記進圖示紀錄，交易結果仍為 `Committed`、`update.json` 已刪、氣泡仍顯示已更新。 | `tray-update.test.js` 注入會 `throw` 的 `OpenSettings`，斷言 `Outcome === 'Committed'` 且紀錄含錯誤說明。 |
| 舊版或新版目錄缺少 `scriptVersion` 且讀不到 `translate.user.js`（或 `@version` 格式非法） | `ReadScriptVersionFromDir` 回 `null`，`ScriptVersionChanged` 保守回 `false`（不開瀏覽器並記紀錄），不誤用產品版本替代。 | `tray-update.test.js` 測 `ReadScriptVersionFromDir`／`ScriptVersionChanged` 純函式與交易。 |
| 開發版 `package.json` 缺失或 `version` 非法 | `server.js` 與 `ImtTray.cs` 均回 `null`（不退回腳本版本）；設定頁顯示「目前版本不明」，不誤判「已是最新版」。 | `update-check.test.js`、`tray.test.js` 單元測試。 |

## 不做什麼

- 不改 `imt-lite/userscript/translate.user.js`、`imt-lite/live*.js` 與 `imt-lite/server.js` 的任何翻譯路徑（避免與另一位開發者衝突）。
- 不新增背景自動檢查更新（維持僅在使用者手動按「檢查更新」時才連 GitHub）。
- 不把 `imt-lite/package.json` 打包進 Release zip，也不變更 `release.json` 的 `schema: 1` 或 `updater: 1` 協議版本。
- 不修改 `update.json`、`current.json` 格式，不修改 `install.ps1`／`register.ps1`／`uninstall.ps1`／`launch.vbs` 的安裝與登記流程。
- 不在「開始使用」或設定頁強制彈出額外對話框或自動觸發 Tampermonkey 下載（使用者仍自行點按鈕確認安裝）。

## 風險與未知

- **既有測試對 `/api/status` 與 `/api/settings` 的嚴格比對 (未驗證)**：目前尚未逐一讀完 `imt-lite/test/` 目錄下的全部測試檔（本次唯讀限制且無目錄列舉工具，僅驗證了 `make-release.test.js`、`install.test.js`、`tray.test.js`、`tray-update.test.js`、`update-check.test.js`、`script-version-http.test.js`、`settings-i18n.test.js`、`data-dir.test.js`）。若有其他未檢視的測試對 `/api/status` 或 `GET /api/settings` 的 `meta` 做整包 `assert.deepEqual`，新增 `appVersion`／`userscriptVersion` 欄位後需順帶調整該測試斷言。
- **與另一位開發者的合併點**：`server.js` 只動非翻譯段落、`settings.html` 只動版本列與 I18N 字典，衝突面已縮到最小；惟 `settings.html` 的 `I18N` JSON 區段與 `server.js` 的 `createServer` 選項區若對方同時新增設定鍵，合併時需留意相鄰行。
- **`Committed` 瞬間斷電的單次遺漏取捨**：將 `OpenSettings` 放在 `Forward` 呼叫 `Finalize(t)` 之後、並在開啟前再查一次伺服器，可以做到「不重複開」，開啟時伺服器大致是就緒的（查完到瀏覽器真的連上之間仍有極短的空檔）；代價是若剛好在寫完 `committed` 後到 `Finalize` 完成前的極短視窗內整個行程被殺，下次重開補做收尾時不會補開瀏覽器（此時設定頁頂端的橘色落後提示與腳本自動更新機制仍會生效）。
- **已開啟設定頁分頁時的行為**：更新後系統匣呼叫預設瀏覽器開啟 `/settings#start` 會開出新分頁，不會偵測或重用已開啟的舊設定頁分頁（與首次安裝 `Start-Installed` 一致）。

### 已採用的做法（事後容易改）

1. 產品版本放在 `imt-lite/package.json` 的 `"version"`；不打包進 zip，公開版以 `release.json` 為準。
2. 更新後開啟的網址是 `http://127.0.0.1:<port>/settings#start`（和第一次安裝看到的是同一頁，「安裝／更新腳本」按鈕不用捲動就看得到）。
3. 系統匣選單在執行中的那一行並列顯示「程式 x.y.z・腳本 a.b.c」。

### 之後的版本怎麼遞增

- 腳本內容有改 → 只改腳本的 `@version` 與 `const VERSION`（照現在的做法），不動 `package.json`。
- 要發佈（或要給使用者一份可以和上一份區分的 zip）→ 改 `package.json` 的 `version`。腳本沒變就不動腳本的版本。
- 另一個對話正在改腳本與翻譯路徑：這份計畫實作時不碰 `translate.user.js`、`live*.js` 與 `server.js` 的翻譯路徑；實作前先通知它這份計畫會動的檔與段落，實作完再通知它新的遞增規則。

### 真機驗收（自動測試做不到，使用者看）

- 用新 zip（程式 `0.15.50`、腳本 `0.15.49`）更新：更新成功的通知出現、**設定頁不會自己打開**（腳本沒變）；「設定 → 應用程式」的版本變成 `0.15.50`；圖示選單顯示「程式 0.15.50・腳本 0.15.49」；設定頁「伺服器」分頁的版本列分開顯示程式版本與腳本版本；設定頁沒有出現「安裝的腳本比較舊」的橘色提示（已安裝 `0.15.49` 的話）。
- 之後第一次拿到「腳本有升版」的 zip 更新時：更新成功後設定頁自己打開，停在有「安裝／更新腳本」按鈕的那一頁。這一項要等腳本下一次升版才看得到。

## 計畫審查紀錄
- 2026-12-11 Codex plan-review（needs-attention，2 條，都採納）：① `Finalize` 返回不代表清理、登記、刪交易檔都成功，登記還可能等到 60 秒 → 開啟條件改成「已 `Committed`＋開啟前再查一次伺服器有回應」，拿掉絕對保證的說法並補三個測試；② `release.json` 存在但無效時，伺服器與系統匣判定不一致 → 兩邊統一成「存在就是公開版、無效回版本不明，不讀 `package.json`」並補測試。
