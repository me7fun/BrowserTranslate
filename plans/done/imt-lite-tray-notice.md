# imt-lite：拆命令列照 Windows 規則（A93）＋沒有實例時系統匣選單與語音辨識列說明原因（A94 後半）

計畫由 Claude 撰寫（沒有用 Antigravity 草案）。

## 目標
1. A93：`instance.js` 認「這個行程是不是我們的子行程」時，命令列照 Windows 實際的規則拆，不再用自己的簡化版。
2. A94 後半：伺服器這次沒有實例（`/api/status` 的 `instance.ok=false`）時，系統匣選單多一列說明原因與做法；設定頁「直播字幕」分頁的語音辨識狀態列顯示和「模型」分頁同一句。

## 機制
- 伺服器啟動時 `prepareInstance()` 先清上次留下的子行程（靠命令列裡的 marker 認），清乾淨才寫實例檔；沒有實例時本機模型（llama-server）與語音辨識（Python 子行程，Whisper 與 Haas 共用）都不啟動。
- 認 marker 分兩關：列行程時先只帶回命令列含 marker 前綴字串的（`defaultListProcesses`，全部帶回太大），再由 `instance.js` 的 `hasMarker()` 判定。漏認＝殘留清不到卻回報乾淨；誤認＝結束別人的行程。
- Windows 常見的拆法有兩套：C 執行庫給程式的 argv、`CommandLineToArgvW`。只差在「引號裡緊接著的第二個雙引號」之後還算不算在引號裡；程式名另有規則。已知限制：程式可以自己拆命令列，用別種拆法的外人行程不在這兩套保證之內（要剛好帶同一個 12 碼 marker 才會碰到）。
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
2. 用正在跑的真行程命令列確認新的 `hasMarker` 認得（唯讀）：llama-server（`--alias <marker>`），以及語音辨識的 Python 子行程（`--imt-instance=<marker>`；venv 的 python.exe 和它再啟動的那一層都要看）。當下沒有語音辨識行程就先載入一次再看。
3. 系統匣：文字與判斷放 C#（純函式＋假伺服器測三種回應：`ok=false` 帶代碼、`ok=true`、沒有 `instance` 欄位）；ps1 只留「有字就顯示」。「沒清乾淨」那句和設定頁一樣補上重啟後還是一樣時的做法（按「看紀錄」）——有些原因（實例檔讀不了、刻意不刪）重啟也是同樣結果。代碼不是 `CLEANUP_INCOMPLETE` 的一律用「寫不了執行紀錄檔」那句，和設定頁、`server.js` 的預設代碼一致。加一個文字測試：ps1 讀的 Snapshot 欄位（`$s.Xxx` 後面不接括號的，和 `.Snap().Xxx`）都是 `Snapshot` 宣告過的（PowerShell 讀打錯的屬性名會安靜回空值；`$s.Start()` 這類接括號的是背景工作裡 Supervisor 的方法，不算）。兩個檔保持 UTF-8 BOM。
4. 設定頁：語音辨識列沿用既有兩句（主詞已含「本機模型與語音辨識」），不加新字典鍵。
5. 整套測試；設定頁直播分頁在真瀏覽器截圖驗。

## 測試方式
- `node --test test/instance.test.js test/tray.test.js test/settings-i18n.test.js`，再跑整套。
- 真機（設定頁，驗的是 `CLEANUP_INCOMPLETE` 那一句）：一般的殘留實例檔沒有用——擁有者已死、又沒有帶它 marker 的行程時會被當成清乾淨而刪掉。做法是在執行紀錄目錄放一個名字像實例檔（`instance-<12 碼十六進位>.json`）的**資料夾**：讀不了 → 沒有實例。設定頁配對的是固定連接埠上那一個伺服器，所以用真的執行紀錄目錄、重啟那一個伺服器；截設定頁直播分頁；測完刪掉資料夾、重啟、確認實例正常、本機模型載得起來。`INSTANCE_FILE` 那一句要執行紀錄目錄寫不進去才會出現，只有程式驗。
- 真機（系統匣選單那一列，要人親手做，沒做就在報告記「沒驗」）：同樣放資料夾 → 用系統匣啟動伺服器 → 選單在細節列下面多一列說明 → 刪掉資料夾、按「重新啟動」→ 那一列消失。

## 不做什麼
- 不動 `server.js`（`/api/status` 已經有 `instance`）、不動腳本、不動 `webpage.js`。
- 腳本裡直播字幕在沒有實例時的錯誤提示（仍是一般的載入失敗）不在這次範圍。
- 系統匣選單那一列只有伺服器由系統匣啟動時才看得到，自動測試驗不到畫面，要人親手看。

## 審查紀錄
- 計畫由獨立的 Claude 代理審過一次（Codex 的額度檢查卡住、送不出去）：6 條意見。採納：真機做法寫實、補系統匣選單的人工步驟、系統匣「沒清乾淨」那句補上看紀錄、唯讀確認加上語音辨識的 Python 行程、欄位測試的規則寫精確並多認一種讀法、兩處說法改精確。不採納：不認得的原因代碼改用中性句子（設定頁與伺服器的預設代碼都是歸到「寫不了執行紀錄檔」，系統匣照同一套）。