# 沒裝／沒登入 Claude Code 的引導與暫時改用別的引擎（A140 b）

> 計畫由 Claude 撰寫（Antigravity 草案失敗，改由 Opus 代理唯讀調查 origin/main 0a73ae1 後整理）。使用者 2026-12-12 選 A140 b：補齊引導＋沒有可用的 Claude 時自動改用別的引擎（網頁改 Google、其他功能有裝本機模型就改本機），畫面標明，不改使用者設定。

## 目標
1. 伺服器分得出 Claude Code 的三種狀態：可用／沒裝／沒登入；登入或裝好後**不用重開伺服器**就恢復。
2. 設定頁、網頁上的每個功能失敗時都說清楚原因與做法（沒裝→官方安裝說明連結；沒登入→在終端機執行 `claude` 登入）。
3. Claude 不可用時暫時改用別的引擎，畫面標明「暫時用 Google／本機模型」；Claude 恢復後自動回去。不寫設定檔。

## 現況（實查，行號以 0a73ae1 為準）
- 找 claude：`claude.js:128-179` `resolveClaudeCommand` 依序 config→`CLAUDE_BIN`→`where.exe`→`%APPDATA%\npm\…\claude.exe`；**不找官方原生安裝位置 `%USERPROFILE%\.local\bin\claude.exe`**。只在 `createServer` 找一次（`server.js:343-360`），之後永不重找。
- 自檢：`server.js:398-431` `startIsolation` → `claude.checkIsolation`（`claude.js:1052-1096`）讀到 `system/init` 就結束——這時還沒驗登入，所以沒登入也會通過。只在啟動、版本字串變了、結果為 null 時重跑（`server.js:462-481`）。
- 錯誤：`interpretExit`／`interpretEnvelope`／`interpretStreamExit`（`claude.js:639-801`）一律 `CLAUDE_EXIT_ERROR`；各模組 `PUBLIC_ERRORS`（`webpage.js:611-651`、`input.js:102-137`、`write.js:122`、`selection.js:244`、`image.js:283`、`live-claude.js:49-59`）收成「claude 執行失敗」；`subtitles.js:239` 原樣帶 message（另記觀察，不在本計畫修）。程式與知識庫都沒有「沒登入」的判斷字樣。
- 引擎分派：`config.models.<用途>`；`webpage.js:1008-1019` `routeWebpage`（有 Google、PLaMo）、`selection.js:427-430`、`input.js:156-160`、`subtitles.js:378`（有 PLaMo）、`write.js:168`／`image.js:758`（只有 Claude）、`live.js:779`（會話開始讀 `live.engine`）。各 Claude 路線讀快取前先 `ensureIsolation()`。快取鍵含 model（`cache.js:27-30`），只要改呼叫既有的 PLaMo／Google 函式就不會污染 Claude 快取。
- PLaMo 可用：`server.js:1223-1233` `plamoFiles`（執行檔＋模型都在）＋有實例＋非維護中＋`plamoHost.status()` 不是 error；只常駐「設定選了 plamo」的功能（`plamo-host.js:42-51` `plamoWanted`）。
- 腳本：`STOP_REASON_BY_CODE`（`translate.user.js:950-963`）只認 `ISOLATION_CHECK_FAILED`／`SPAWN_ERROR`；網頁 `onBatchFail` 遇 fail 靜默（15673）；直播逐句錯誤略過（5527-5528）；反白／輸入框／寫作／圖片只說「失敗」。提示函式：網頁 `showBubble`（16770）、直播 `toast`（10047）、字幕 `showToast`（9414）、寫作 `showToast`（12411）、輸入框 `showTip`（19146）；三語 `MESSAGES`（2078 起）。
- 設定頁：第 4 步 `GS_ENGINE`／`guideEngineState`／`renderGuide`（`settings.html:5244-5250、7288-7320`），沒裝的文案（2624）無連結、沒登入顯示 `gs.engineOk`（2623）；環境分頁 `#env-recheck`（8687-8691）只重讀狀態，伺服器不重找也不重跑自檢。
- README 第 103 行承諾「Google 翻譯只有網頁翻譯選了 Google 時才用」，`webpage.js:13` 註解同義。

## 範圍決定（照 A140 b 的字面，不擴大）
| 功能 | 設定是 Claude、Claude 不可用時 |
|---|---|
| 網頁翻譯 | 改用 Google（既有 `translateWebpageGoogle`） |
| 反白、輸入框、影片字幕（Prime 等字幕檔） | 本機模型可用 → 改用 PLaMo（既有路線）；不可用 → 回新錯誤碼、畫面說明原因 |
| 直播字幕 | 會話**開始時**判斷：本機可用 → 這次會話用 PLaMo；否則照舊回錯誤並說明原因。會話中途不切換 |
| 寫作輔助、圖片翻譯 | 沒有替代引擎，回新錯誤碼、畫面說明原因 |
| 人名對照表（字幕用） | Claude 不可用時跳過，不呼叫 |
不做：反白／輸入框／直播的新 Google 路線；額度用完、網路斷線時改用別的引擎（只有「沒裝」「沒登入」才改）。

## 步驟
### 0. 實測（先做，結果寫進本計畫尾端再寫程式）
用 `CLAUDE_CONFIG_DIR=<空暫存資料夾>`、沒有 `ANTHROPIC_API_KEY` 的環境，對真的 claude 跑三種呼叫：`-p --output-format json`、`--output-format stream-json`、預熱池用的參數，各記結束碼、外殼的 `is_error`／`subtype`／`result`、stderr。另查目前 CLI 有沒有不花額度的登入狀態指令（如 `claude auth status`），記輸出與結束碼。**不得碰使用者真實的 `%USERPROFILE%\.claude`**。

### 1. 伺服器：Claude 狀態（`claude.js`、`server.js`）
- `resolveClaudeCommand` 在 npm 猜測前加 `%USERPROFILE%\.local\bin\claude.exe`（用注入的 `env`／`exists`，可測）。
- 新錯誤碼 `CLAUDE_NOT_LOGGED_IN`：三個 interpret 函式依步驟 0 的字樣白名單判斷（比對要窄；不符合的照舊 `CLAUDE_EXIT_ERROR`）。對外訊息固定、不帶 stderr／result。HTTP 狀態 503。加進各模組 `PUBLIC_ERRORS` 與 `live-claude.js` 的對照。
- `server.js` 新增 `claudeState`：**最後確認的狀態**與**探測中旗標**分開存：`{ state: 'ok'|'missing'|'not-logged-in'|'unusable', since, probing: bool }`。
  - 終態規則：找不到執行檔 → `missing`；任何路線或探測回 `CLAUDE_NOT_LOGGED_IN` → `not-logged-in`；自檢與登入確認都過 → `ok`；其他失敗（自檢不過、啟動失敗、探測逾時、網路或額度錯誤）→ `unusable`（行為同現在：不備援，回既有 `ISOLATION_CHECK_FAILED` 等錯誤）。
  - 探測：重新解析執行檔→重跑自檢→確認登入（有步驟 0 找到的免費指令就用它；沒有就用最小的 haiku 呼叫）。逾時 30 秒；同時到來的自動／手動探測合併成一次；**探測中的請求照最後確認的狀態分派**，不因探測而改走 Claude。
  - 自動重試：狀態是 `missing`／`not-logged-in`／`unusable` 時，**有請求進來且距上次探測超過 60 秒**才探測一次；沒請求不輪詢。
  - 新端點 `POST /api/claude/recheck`（同設定頁的權限檢查）：立即探測（合併規則同上），等結果回新狀態。
- `/api/status` 加 `claude: { state, since, fallback: { webpage, selection, input, subtitles, live } }`（值＝這個功能現在實際會用的備援引擎或 null）。

### 2. 分派（webpage、selection、input、subtitles、live、write、image、glossary）
- 共用一個 `effectiveEngine(task, configured, claudeState, plamoReady)`（純函式、可測）：只有 configured 是 Claude 且 state 是 `missing`／`not-logged-in` 時才換，規則照上表。
- 換的時候直接呼叫既有的 Google／PLaMo 路線函式（快取鍵自然分開）；Claude 路線前的 `ensureIsolation()` 照舊。
- **沒有替代引擎時**（寫作、圖片、沒本機模型的反白／輸入框／字幕、直播）：在 `ensureIsolation()` 之前依狀態直接丟公開錯誤 `CLAUDE_NOT_FOUND`（新）或 `CLAUDE_NOT_LOGGED_IN`，不再被 `ensureIsolation` 改成一般的 `ISOLATION_CHECK_FAILED`；同步回應、號碼牌取件、直播事件都保留這個錯誤碼。`unusable` 照舊走 `ensureIsolation`。
- **舊腳本相容**：只有請求帶的 `X-Imt-Script` ≥ 0.15.61（會顯示備援提示的版本）才備援與回新錯誤碼；更舊的腳本照現在的行為收到 `ISOLATION_CHECK_FAILED`（舊腳本會說「伺服器的 Claude 檢查沒過，請看設定頁」），不會在沒提示的情況下被送去 Google。MIN_SCRIPT_VERSION 不調。
- 備援期間 `plamoWanted` 把正在備援的功能算進去，避免每次冷啟動（狀態回 ok 後照原規則釋放）。
- 同步回應與號碼牌結果（`server.js` 的白名單欄位，含 `toPollResult`）加 `fallback: 'google'|'plamo'`；沒換就不帶。
- Claude 路線第一次回 `CLAUDE_NOT_LOGGED_IN` 的那個請求：狀態改成 not-logged-in 後，**同一個請求**照新規則改走備援一次（網頁那批就改 Google），使用者不用再按一次。

### 3. 腳本（`userscript/translate.user.js`）
- `MESSAGES` 三語新增：`claudeNotLoggedIn`（請在終端機執行 claude 登入，登入後自動恢復）、`claudeMissing`（找不到 Claude Code，請看設定頁的安裝說明）、`fallbackGoogle`（Claude Code 無法使用，暫時用 Google 翻譯）、`fallbackPlamo`（…暫時用本機模型）。
- `STOP_REASON_BY_CODE` 認 `CLAUDE_NOT_LOGGED_IN`；`SPAWN_ERROR` 帶 notFound 時提示 `claudeMissing`。
- 網頁：回應帶 `fallback` 時懸浮球氣泡提示一次（每頁一次）；`onBatchFail` 遇到新錯誤碼提示一次，不再靜默。
- **頁內對照表的世代**：伺服器在 `/api/settings` 的 `meta` 加 `webpageEngine`（網頁翻譯目前實際會用的引擎：設定值或備援值）。腳本在**開始／重新翻譯、使用對照表（applyMemo）之前**先讀到它，和設定的 `webpageModel` 一起當「引擎世代」；世代改變就清掉頁內對照表（和換模型同一套，`translate.user.js:16591-16598`），舊世代的在途結果丟棄不套用。批次回應的 `fallback` 和目前世代不符時也觸發同樣的清除，下次翻譯照新世代。這樣 Claude 恢復後重新翻譯，整頁會重送、拿到 Claude 譯文。fallback 是 Google 時照 Google 的行內規則、不送頁面標題。
- 直播：逐句錯誤是新錯誤碼時 toast 一次；會話開始回 fallback 時提示一次。
- 反白、輸入框、字幕、寫作、圖片：新錯誤碼顯示對應的原因文字；帶 fallback 的成功結果在原本的提示位置附一行「暫時用…」。
- 腳本版本 0.15.60 → 0.15.61（`@version` 與 `VERSION`）。只動功能段，不碰外殼（SHELL_VERSION 不變）；不調 MIN_SCRIPT_VERSION（只加欄位）。

### 4. 設定頁（`settings.html`）
- 第 4 步三種狀態：可用（綠）／沒登入（橘：在終端機執行 `claude`，照提示登入，然後按「重新檢查」）／沒裝（橘：官方安裝說明連結＋「也可以改用 Google 或本機模型」）。連結用 Anthropic 官方 Claude Code 安裝文件網址（實作時查證目前網址）。
- 環境分頁的「重新檢查」改呼叫 `POST /api/claude/recheck`；Claude 不可用時顯示一列「目前暫時改用：網頁→Google、反白→本機模型…」（讀 `/api/status` 的 fallback）。
- 三語字串照 `settings-i18n.test.js` 規則補齊。

### 5. 文件與版本
- README 隱私段改成：Google 只在「網頁翻譯選了 Google」或「Claude Code 沒裝／沒登入時網頁翻譯暫時改用」時才用；寫作輔助與圖片翻譯仍只用 Claude。`webpage.js:13` 註解同步。
- 程式版本 0.16.5 → 0.16.6（手改 `package.json`）。

## 測試方式
- `fake-claude.js` 加 `not-logged-in` 模式（init 正常、翻譯時回步驟 0 實測的外殼與結束碼），涵蓋 json、stream、預熱池、圖片、直播路線。
- `claude.test.js`：登入失敗分類（只有白名單字樣才判、對外訊息不含原文）、`.local\bin` 猜測。
- 新 `claude-fallback-http.test.js`：沒裝／沒登入時網頁走 Google（googleFetch 替身）、反白走 PLaMo（fake-llama-server）、沒 PLaMo 時回新錯誤碼、寫作／圖片回新錯誤碼、Google 譯文不寫進 Claude 快取鍵、recheck 後回 Claude、沒請求時不重新確認、60 秒內不重複確認。
- `effectiveEngine` 純函式表格測試；狀態機測試：探測中有翻譯請求照最後確認的狀態分派、同時兩個 recheck 只探測一次、探測逾時與網路錯誤落在 `unusable`、之後再次探測可回到 `ok`。
- 沒有替代引擎時對外錯誤碼是 `CLAUDE_NOT_FOUND`／`CLAUDE_NOT_LOGGED_IN`（同步、號碼牌取件、直播三條路都測）。
- 舊腳本相容：`X-Imt-Script: 0.15.60` 的請求在沒登入時不備援、收到 `ISOLATION_CHECK_FAILED`。
- 網頁世代：整頁已命中 Google 對照表 → Claude 恢復（meta 的 webpageEngine 變回 Claude）→ 重新翻譯會清表重送；舊世代在途結果不套用（腳本純函式／JSDOM 測試）。
- `fake-claude.js` 的登入狀態可在**不重啟伺服器**的情況下切換（讀一個旗標檔），供自動測試與 Edge 驗收「重新檢查後恢復」。
- `settings-i18n.test.js`：第 4 步三狀態三語、fallback 列。腳本新提示鍵三語存在、`STOP_REASON_BY_CODE` 對應。
- 既有 `security-and-api.test.js:613-635` 依新語意更新（沒裝時網頁不再是 503）。
- `npm test` 全過。
- **Edge 截圖驗收**（主對話做）：用 0a73ae1 之後的程式起測試伺服器（18791；只停自己的 PID），模擬沒裝（PATH 去掉 `.local\bin`、`USERPROFILE`／`APPDATA` 指到空資料夾、清 `CLAUDE_BIN`）與沒登入（`CLAUDE_CONFIG_DIR` 空資料夾）：設定頁第 4 步、環境分頁、網頁翻譯（Google 備援＋提示）、反白（PLaMo 備援或原因提示）、圖片「譯」的原因提示；「重新檢查後恢復」用 fake claude 的旗標檔切換登入狀態來驗（不重啟伺服器）；真的 CLI 只驗「沒登入」與「沒裝」的顯示（移除父 shell 的環境變數不會影響已啟動的伺服器，不拿來驗恢復）。結束後 Edge 重新配對回 8787。

## 不做什麼
- 不改使用者設定檔、不新增設定開關；不做反白／輸入框／直播的 Google 路線；不在額度用完、網路斷線時改用別的引擎。
- 不改 `subtitles.js:239` 的原文訊息（另記觀察）。
- 不碰使用者真實的 Claude 登入資料夾；不動 8787 伺服器與它的 PLaMo。

## 風險
- 登入失敗字樣判錯 → 有登入的人被換成 Google。對策：白名單要窄、測試涵蓋「額度用完」「is_error 其他原因」不會被判成沒登入。
- PLaMo 冷啟動 30 秒以上，第一次備援的反白可能逾時 → 照既有 `PLAMO_NOT_READY` 提示。
- 恢復確認若沒有免費指令，要花一次最小呼叫的額度；只在有請求且間隔 60 秒以上時發生。
- 直播會話中途 Claude 失效不切換（使用者要關掉字幕再開）。

## 計畫審查紀錄
- 2026-12-12 Codex plan-review（needs-attention，5 條全部採納）：頁內對照表改用「引擎世代」（meta 的 webpageEngine）在 applyMemo 前判斷並丟棄舊世代在途結果；沒有替代引擎時在 ensureIsolation 前回 CLAUDE_NOT_FOUND／CLAUDE_NOT_LOGGED_IN 並保留到同步、取件、直播；狀態機拆成最後確認狀態＋探測中旗標，加 unusable 終態、逾時與合併探測；舊腳本（< 0.15.61）不備援、照舊回 ISOLATION_CHECK_FAILED；恢復驗收改用可切換登入狀態的 fake claude。

## 步驟 0 實測結果（2026-12-12，claude 2.1.267，`CLAUDE_CONFIG_DIR`＝空暫存資料夾、移除所有 `CLAUDE*`／`ANTHROPIC*` 環境變數）
| 呼叫 | 結束碼 | 外殼／輸出 | stderr |
|---|---|---|---|
| `-p --output-format json`（旗標整組＋haiku） | 1 | `is_error:true`、`subtype:"success"`、`result:"Not logged in · Please run /login"`、`terminal_reason:"api_error"`、`api_error_status:null` | 空 |
| `--output-format stream-json --verbose --include-partial-messages` | 1 | 先有正常的 `system/init`（tools、mcp_servers 空、`apiKeySource:"none"`）→ `assistant` 訊息（`error:"authentication_failed"`、文字同上）→ 結果行同 json | 空 |
| 預熱池引數（再加 `--input-format stream-json`） | 1 | 同 stream-json（init 正常） | 空 |
| 圖片引數（stream-json 輸入、不帶 partial） | 1 | 同上 | 空 |
| `claude auth status`（＝`--json`） | 1 | `{"loggedIn":false,"authMethod":"none",...}`，約 0.25 秒、不連網 | 空 |
| `claude auth status --text` | 1 | `Not logged in. Run claude auth login to authenticate.` | 空 |

對照（不是「沒登入」，不能判成沒登入）：假的 `ANTHROPIC_API_KEY` → `auth status` 結束碼 0、`loggedIn:true, authMethod:"api_key"`；翻譯呼叫結束碼 1、`result:"Invalid API key · Fix external API key"`、`api_error_status:401`。假的 `CLAUDE_CODE_OAUTH_TOKEN` → `auth status` 0／`loggedIn:true`；翻譯 `result:"Failed to authenticate. API Error: 401 OAuth access token is invalid."`、401。

結論：
- 自檢（只讀 init）在沒登入時照樣通過，要另外確認登入。
- 「沒登入」白名單：外殼 `is_error:true` 且 `result` 以 `Not logged in` 開頭並含 `/login`、`api_error_status` 不是數字（null／缺）。結束碼 0 或 1 都認（json、stream-json 兩條路字樣相同）。其餘（API key 無效、OAuth 401、額度、網路）照舊 `CLAUDE_EXIT_ERROR`。
- 有免費的登入狀態指令：`claude auth status` 回 JSON，`loggedIn:true`＋結束碼 0 ＝已登入，`loggedIn:false` ＝沒登入；其他（讀不到 JSON、逾時）＝無法確認（unusable）。恢復確認用它，不花額度。
