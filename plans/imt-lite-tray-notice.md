# imt-lite：拆命令列照 Windows 規則（A93）＋沒有實例時系統匣選單與語音辨識列說明原因（A94 後半）

計畫由 Claude 撰寫（沒有用 Antigravity 草案）。

## 目標
1. A93：`instance.js` 認「這個行程是不是我們的子行程」時，命令列照 Windows 實際的規則拆，不再用自己的簡化版。
2. A94 後半：伺服器這次沒有實例（`/api/status` 的 `instance.ok=false`）時，系統匣選單多一列說明原因與做法；設定頁「直播字幕」分頁的語音辨識狀態列顯示和「模型」分頁同一句。

## 機制
- 伺服器啟動時 `prepareInstance()` 先清上次留下的子行程（靠命令列裡的 marker 認），清乾淨才寫實例檔；沒有實例時本機模型（llama-server）與語音辨識（Python 子行程，Whisper 與 Haas 共用）都不啟動。
- 認 marker 的地方只有 `instance.js` 的 `hasMarker()` 一處。漏認＝殘留清不到卻回報乾淨；誤認＝結束別人的行程。
- Windows 有兩套拆法：C 執行庫給程式的 argv、`CommandLineToArgvW`。只差在「引號裡緊接著的第二個雙引號」之後還算不算在引號裡；程式名另有規則。
- 系統匣（`tray/ImtTray.cs`＋`tray/imt-tray.ps1`）每 10 秒帶通行碼查 `/api/status`；現在只讀 plamo／whisper 的狀態，沒讀 `instance`。
- 設定頁「模型」分頁已經會顯示原因（`plamoBlockedKey()`）；直播分頁的語音辨識列還是寫「未載入」或「載入失敗」。

## 涉及檔案
- `imt-lite/instance.js`：`splitArgs(commandLine, rule)`（`crt`／`argvw`）、`hasMarker` 兩套都拆得出 marker 參數才算、匯出 `splitArgs`。
- `imt-lite/test/win-argv-truth.json`（新）：在 Windows 上實測的對照表。
- `imt-lite/test/instance.test.js`：對照表測試、連續雙引號的 hasMarker 案例、和這台 Windows 實際拆法再對一次、真的 spawn（兩種帶法，含帶空白的路徑、結尾反斜線、空字串參數）。
- `imt-lite/tray/ImtTray.cs`：`Logic.InstanceNotice(reasonCode)` 純函式回說明文字；`Snapshot.InstanceNotice`；`HealthTick` 讀 `instance`。
- `imt-lite/tray/imt-tray.ps1`：選單在細節列下面多一列（不能按），有字才顯示。
- `imt-lite/settings.html`：`renderLiveWhisper()` 在 `plamoBlockedKey()` 有值時改顯示那一句。
- `imt-lite/test/tray.test.js`、`imt-lite/test/settings-i18n.test.js`：對應測試。

## 步驟
1. 先寫會失敗的測試（對照表、`tool.exe "x""" --alias m` 這類兩套拆法結果不同的命令列）→ 改 `splitArgs`／`hasMarker` → 全過。
2. 用正在跑的真 llama-server 命令列確認新的 `hasMarker` 認得（唯讀）。
3. 系統匣：文字與判斷放 C#（純函式＋假伺服器測三種回應：`ok=false` 帶代碼、`ok=true`、沒有 `instance` 欄位）；ps1 只留「有字就顯示」。加一個文字測試：ps1 用到的 `$s.Xxx` 都是 `Snapshot` 宣告過的欄位（PowerShell 讀打錯的屬性名會安靜回空值）。兩個檔保持 UTF-8 BOM。
4. 設定頁：語音辨識列沿用既有兩句（主詞已含「本機模型與語音辨識」），不加新字典鍵。
5. 整套測試；設定頁直播分頁在真瀏覽器截圖驗。

## 測試方式
- `node --test test/instance.test.js test/tray.test.js test/settings-i18n.test.js`，再跑整套。
- 真機：放一個殘留的實例檔讓伺服器進入「沒有實例」，截設定頁直播分頁；測完移除、重啟、確認恢復。

## 不做什麼
- 不動 `server.js`（`/api/status` 已經有 `instance`）、不動腳本、不動 `webpage.js`。
- 腳本裡直播字幕在沒有實例時的錯誤提示（仍是一般的載入失敗）不在這次範圍。
- 系統匣選單那一列只有伺服器由系統匣啟動時才看得到，自動測試驗不到畫面，要人親手看。
