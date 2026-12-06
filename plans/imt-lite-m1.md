# imt-lite 第一階段：本機伺服器骨架加設定頁實作計畫

> Antigravity CLI 規劃草案（codex-dispatch plan-architect）。conversation：86e0fbfb-1bc4-4a4a-b07c-9fcffc98909e；產出：2026-12-06T06:28:27.789Z；耗時 171s。
> 草案僅供 Claude 審閱修訂，並需經 Codex plan-review 後才作為實作依據。
> 需求：請為「imt-lite 第一階段：本機伺服器骨架加設定頁」寫一份實作計畫（繁體中文），格式：目標、涉及檔案、步驟（可依序實作、每步可獨立驗證）、測試方式、不做什麼、風險。 【背景】自製翻譯工具，取代沉浸式翻譯（Immersive Translate）的三個功能。架構：瀏覽器油猴腳本（之後階段才做）加本機 Node 伺服器；翻譯一律由伺服器以子程序呼叫 Claude Code 的非互動模式 clau…

> Claude 修訂：補上機制筆記與驗收對照表；`GET /settings` 改為只做 Host 檢查（頁面本身沒有機密，擋跨站導覽只會讓使用者從別處點連結時打不開）；逾時下限改為 1 秒；設定頁的 CSS 類別與屬性自行命名；補上翻譯紀錄的 log 行、快取檔內記用途、整集分批不在本階段；`claude` 啟動方式與輸出欄位改用實測結果（見「claude 啟動實測結果」一節）。

## 機制筆記

- 系統與職責：本機翻譯伺服器。職責是把瀏覽器端送來的翻譯請求，安全地（只限本機、只限持有通行碼者）轉成一次 `claude -p` 呼叫並回傳可解析的結果；同時提供一頁設定介面讀寫 `config.json`。
- 症狀所在：repo 目前沒有任何程式碼，這是從零新增。
- 現況為何如此：前一階段只做了規格與原版調查；使用者已確認第一階段範圍（F1–F9）與驗收方式（V1–V15）。
- 改什麼、牽動誰：新增 `imt-lite/` 整個資料夾與 `.gitignore` 三行。下游目前沒有使用者；之後的油猴腳本會依賴 `/health`、`/translate/*` 的請求回應格式與 `X-Token` 規則，設定頁依賴 `/api/*`。這些介面一旦定下，第二階段起就不能隨意改。
- 怎麼驗整個系統：`node:test` 全套通過；再用真實 `claude` 走一遍確認單的 V1–V13（啟動、通行碼、翻譯、快取、排隊、逾時、設定讀寫、來源擋下、設定頁長相與紀錄），每項留下實際輸出或截圖。

## 目標

在 repo 根目錄下建立 `imt-lite/`，實作零外部依賴（僅使用 Node v24 內建模組、CommonJS `.js` 檔、不需建置工具）的本機翻譯伺服器與單頁設定介面，完成第一階段功能 F1–F9：

- 僅監聽 `127.0.0.1`（預設 port `8787`），首次啟動自動產生含隨機 token 的 `imt-lite/config.json`。
- 建立防未授權存取、防 CSRF 與防 DNS rebinding 的安全中介層，保護 `/health`、`/translate/*`、`/settings` 與 `/api/*`。
- 封裝 `claude -p` 子程序呼叫（stdin 傳遞提示詞、JSON 輸出解析、失敗自動重試一次、逾時終止子程序樹），並將 Windows 啟動方式抽為單一可覆寫函式。
- 提供 SHA-256 磁碟快取、可調並行上限的 FIFO 佇列、記憶體環狀緩衝翻譯紀錄，以及首個翻譯端點 `POST /translate/subtitles`。
- 提供單一 HTML 檔設定頁 `imt-lite/settings.html`（深淺雙色票、三頁籤：基本設定／模型／伺服器），外觀還原 style-notes.md，文案參考 settingsV2.zh-TW.json。
- 以 `node:test` 與假 `claude` 替身完成自動化測試，不消耗實際訂閱用量。

## 涉及檔案

### 修改既有檔案

- .gitignore：新增忽略 `imt-lite/config.json`、`imt-lite/config.json.*.tmp`、`imt-lite/cache/`，避免 token 與快取進入 git。

### 新增檔案（皆位於 `imt-lite/`，模組切分與職責）

| 相對路徑 | 職責 |
|---|---|
| `imt-lite/config.js` | 定義預設設定、首次啟動產生 `config.json`（含 `crypto.randomBytes(32)` token）、設定值驗證、`ALLOWED_MODELS` 白名單、序列化原子寫檔（暫存檔 + rename）。 |
| `imt-lite/security.js` | 統一安全檢查：`Host` 白名單防 DNS rebinding、`crypto.timingSafeEqual` 驗證 `X-Token`、同源檢查（`Origin`／`Sec-Fetch-Site`）、`Content-Type: application/json` 檢查、請求體大小上限讀取、`/settings` 安全回應標頭。 |
| `imt-lite/cache.js` | 計算 `SHA-256(輸入 + 模型 + 提示詞版本)` 快取鍵；讀寫 `imt-lite/cache/<hash>.json`（原子寫入、毀損自動略過）；提供快取統計（檔案數與位元組數）與一鍵清除。 |
| `imt-lite/queue.js` | 實作 FIFO 並行佇列 `TaskQueue`，限制同時執行中的 `claude -p` 數量（預設 2），支援執行期動態調整上限與查詢 `active`／`pending`。 |
| `imt-lite/history.js` | 固定容量 20 筆的記憶體環狀緩衝 `TranslationHistory`，記錄每次翻譯的時間、用途、模型、耗時、是否命中快取與錯誤訊息（不落盤、重啟歸零）。 |
| `imt-lite/claude.js` | 封裝 `claude -p` 與 `claude --version`：含單一可覆寫的啟動解析函式 `resolveClaudeCommand`、stdin 寫入、逾時終止整個子程序樹、CLI JSON 外殼解析、模型 JSON 解析與 1 次附錯誤重試、錯誤分類 `ClaudeError`。 |
| `imt-lite/prompts/subtitles-v1.md` | 字幕翻譯提示詞範本（版本固定標記為 `subtitles-v1`），規定回傳嚴格 JSON 且保留所有 `id` 與數量。 |
| `imt-lite/subtitles.js` | 字幕翻譯流程協調：驗證輸入 `cues`、載入提示詞、查快取（命中直接回傳不佔佇列）、送入佇列呼叫 `claude.js` 並驗證輸出 `id`／數量一對一對應、寫回快取、寫入 `history.js`。 |
| `imt-lite/server.js` | HTTP 路由與伺服器工廠 `createServer(options)`（方便測試以 `port: 0` 與注入依賴啟動）；直接執行時載入設定、綁定 `127.0.0.1:<port>` 並處理 `SIGINT`／`SIGTERM`。 |
| `imt-lite/settings.html` | 單一自包含設定頁（內嵌 CSS 與原生 JS，不連外部資源），依 style-notes.md 實作深淺色票與三頁籤 UI。 |
| `imt-lite/test/fixtures/fake-claude.js` | 測試用假 `claude` 腳本，透過環境變數模擬正常 JSON、首次壞 JSON 重試成功、永遠壞 JSON、逾時、非 0 結束碼與 `--version`。 |
| `imt-lite/test/config.test.js` | 測試首次建檔、驗證規則、原子寫檔與 `token`／`claude` 欄位保護。 |
| `imt-lite/test/cache.test.js` | 測試快取鍵雜湊敏感度、存取、統計、清除與毀損檔容錯。 |
| `imt-lite/test/queue.test.js` | 測試並行上限、排隊順序、錯誤釋放名額與動態調整上限。 |
| `imt-lite/test/claude.test.js` | 測試 `resolveClaudeCommand` 覆寫、JSON 錯誤自動重試 1 次、結構驗證失敗重試、逾時殺子程序樹與錯誤分類。 |
| `imt-lite/test/security-and-api.test.js` | 端對端 HTTP 測試：所有安全規則、`/health`、`/translate/subtitles`、`/api/settings`、`/api/status`、`/api/cache/clear`、`/settings`。 |

### 關鍵設計規格摘要

#### 1. `imt-lite/config.json` 結構與預設值

| 欄位路徑 | 型別 | 預設值 | 驗證與生效規則 |
|---|---|---|---|
| `port` | integer | `8787` | 範圍 `1024`–`65535`。修改後寫入檔案，**不會熱重綁，必須重啟 `node server.js` 生效**；`PUT /api/settings` 回傳 `restartRequired: true`。 |
| `token` | string | 首次啟動 `crypto.randomBytes(32).toString('hex')` | 唯讀欄位，`PUT /api/settings` 忽略或拒絕修改，防止誤清空。 |
| `concurrency` | integer | `2` | 範圍 `1`–`16`，修改後立即呼叫 `queue.setConcurrency()` 生效。 |
| `timeouts.subtitles` | integer | `180` | 單位秒，正整數 `1`–`3600`，立即生效。 |
| `timeouts.image` | integer | `120` | 單位秒，正整數 `1`–`3600`，立即生效。 |
| `timeouts.live` | integer | `60` | 單位秒，正整數 `1`–`3600`，立即生效（預留即時語音用途）。 |
| `models.subtitles` | string | `"sonnet"` | 須在 `ALLOWED_MODELS`（`["sonnet", "opus", "haiku"]`）內，立即生效。 |
| `models.image` | string | `"opus"` | 須在 `ALLOWED_MODELS` 內，立即生效。 |
| `models.live` | string | `"haiku"` | 須在 `ALLOWED_MODELS` 內，立即生效。 |
| `general.targetLang` | string | `"zh-TW"` | 非空字串且在支援語言清單內（如 `zh-TW`、`zh-CN`、`en`、`ja`、`ko`）。第一階段只存不用。 |
| `general.theme` | string | `"auto"` | `"auto"` \| `"light"` \| `"dark"`，設定頁即時套用。 |
| `general.displayMode` | string | `"dual"` | `"dual"` \| `"translation"`。第一階段只存不用。 |
| `general.translationOrder` | string | `"translation-first"` | `"translation-first"`（譯文在上，預設）\| `"source-first"`。第一階段只存不用。 |
| `general.learningMode` | boolean | `false` | 布林值。第一階段只存不用。 |
| `general.disabledSites` | string[] | `[]` | 非空字串陣列（trim 並去重，單項長度 ≤ 256，上限 500 筆）。第一階段只存不用。 |
| `claude.command` | string | `"auto"` | **僅限手動編輯 `config.json` 或測試注入**，`PUT /api/settings` 不可覆寫（避免網頁端改寫本機可執行檔路徑）。 |
| `claude.argsPrefix` | string[] | `[]` | 同上，附加於 `claude` 參數前的固定參數（例如測試指向 `node` + `fake-claude.js`）。 |

#### 2. HTTP 端點、請求／回應與統一錯誤格式

所有錯誤回應統一使用 JSON：`{ "error": { "code": "...", "message": "...", "details": [...] } }`（`details` 選填）。

| 端點 | 請求格式 | 成功回應（200） | 主要錯誤碼 |
|---|---|---|---|
| `GET /health` | 必帶 `X-Token` | `{ "ok": true, "claudeVersion": "..." }`（CLI 不可用時 `ok: false, claudeVersion: null, error: "..."`） | `401`、`403` |
| `POST /translate/subtitles` | 必帶 `X-Token`、`Content-Type: application/json`；Body: `{ "cues": [{ "id": "1", "text": "..." }], "title"?: "...", "targetLang": "zh-TW" }` | `{ "cues": [{ "id": "1", "text": "..." }] }`；附標頭 `X-Cache: HIT\|MISS` | `400`、`401`、`403`、`413`、`415`、`502`、`503`（`QUEUE_FULL`／`SHUTTING_DOWN`／`ISOLATION_CHECK_FAILED`）、`504` |
| `GET /settings` | 任何通過 `Host` 檢查的請求 | `text/html; charset=utf-8`（`settings.html`，不含任何機密） | `403` |
| `GET /api/settings` | 同源（設定頁）或帶 `X-Token` | `{ "settings": <公開設定含 token，不含 claude 內部欄位>, "meta": { "listeningPort": 8787, "restartRequired": false, "allowedModels": [...], "targetLangs": ["zh-TW","zh-CN","en","ja","ko"] } }` | `401`、`403` |
| `PUT /api/settings` | 同源或帶 `X-Token`、`Content-Type: application/json`；Body 為完整或區塊設定物件 | `{ "ok": true, "settings": <更新後設定>, "restartRequired": <boolean> }` | `400`、`401`、`403`、`413`、`415` |
| `GET /api/status` | 同源或帶 `X-Token` | `{ "ok": true, "listeningPort": 8787, "configuredPort": 8787, "restartRequired": false, "claudeVersion": "...", "queue": { "active": 0, "pending": 0, "maxConcurrency": 2 }, "cache": { "files": 0, "bytes": 0 }, "isolation": { "ok": true, "reason": null, "checkedVersion": "...", "tools": 0, "mcpServers": 0, "permissionMode": "dontAsk" }, "history": [...] }`（自檢還在跑時 `isolation.ok` 為 `null`） | `401`、`403` |
| `POST /api/cache/clear` | 同源或帶 `X-Token`、`Content-Type: application/json`；Body: `{}` | `{ "ok": true, "removedFiles": 0, "freedBytes": 0 }` | `401`、`403`、`415` |

#### 3. 安全檢查精確規則（`security.js`）

1. **全域 `Host` 檢查（防 DNS rebinding）**：所有端點先驗 `req.headers.host`（小寫化）必須精確等於 `127.0.0.1:<listeningPort>`；不符合（含 `localhost`、外部網域、無 Host）一律回 `403 FORBIDDEN`。不發送任何寬鬆 CORS 標頭（不回 `Access-Control-Allow-Origin`）。
2. **`/health` 與 `/translate/*`**：必須帶 `X-Token`，與 `config.token` 以長度檢查 + `crypto.timingSafeEqual` 比對；缺少或錯誤一律回 `401 UNAUTHORIZED`（不接受同源豁免）。
3. **`GET /settings`**：只需通過 `Host` 檢查，不檢查 `Origin`／`Sec-Fetch-Site`／token。理由：HTML 本身不含通行碼或任何設定值（全部由頁面載入後呼叫 `/api/*` 取得，那裡才有同源檢查），而使用者會從別的頁面（例如報告裡的連結、油猴選單）點進來，擋跨站導覽只會造成打不開。`Host` 不符時回 `403` 並附一句白話提示「請改用 http://127.0.0.1:<port>/settings」。回應必帶 `X-Frame-Options: DENY`、`Content-Security-Policy: default-src 'self'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'`、`Referrer-Policy: no-referrer`、`X-Content-Type-Options: nosniff`、`Cache-Control: no-store`。HTML 內不得以伺服器端插值的方式嵌入 token。
4. **`/api/settings`、`/api/status`、`/api/cache/clear`**：
   - 若帶正確 `X-Token`，直接放行。
   - 否則走同源規則：`Sec-Fetch-Site` 必須精確為 `same-origin`；且對 `PUT`／`POST` 額外強制 `Origin` 必須存在並精確等於 `http://127.0.0.1:<listeningPort>`（`GET` 若有 `Origin` 亦須精確相等）。跨站請求回 `403`，缺少 token 且非同源瀏覽器請求（如未帶 token 的本機 CLI 呼叫）回 `401`。
5. **`Content-Type` 與請求體上限**：所有 `PUT`／`POST` 端點強制 `Content-Type` 媒體型別為 `application/json`（忽略 `; charset=utf-8` 參數），否則回 `415 UNSUPPORTED_MEDIA_TYPE`；請求體超過 2 MB 立即中斷並回 `413 PAYLOAD_TOO_LARGE`。
6. **所有 `/api/*` 與 `/health` 回應都帶 `Cache-Control: no-store`**（`GET /api/settings` 的內容含通行碼）。

**信任範圍（這套規則在防誰）**：要防的是「瀏覽器裡的網頁」——惡意網頁想讀通行碼、改設定、或借這台伺服器燒訂閱額度。網頁沒辦法偽造 `Host`、`Origin`、`Sec-Fetch-Site`，也拿不到存在油猴儲存區的通行碼，所以上面的規則擋得住。**同一個使用者帳號下的本機程式不在防護範圍內**：它本來就能直接讀 `config.json` 拿到通行碼，也能自己偽造這些標頭，多一層驗證擋不住它。也因此不把通行碼拆成「只能翻譯」與「可以改設定」兩種權限（之後油猴腳本也需要用通行碼讀基本設定）。

#### 4. `claude.js` 介面與錯誤分類

- 啟動解析單一函式：`resolveClaudeCommand(config)` 回傳 `{ command, prefixArgs }`，伺服器啟動時解析一次並記住。`config.claude.command !== 'auto'` 時直接採用設定值（`.js` 結尾就用 `process.execPath` 執行它）與 `argsPrefix`；為 `'auto'` 時照下方「claude 啟動實測結果」的順序找。找不到就讓 `/health` 回 `ok:false` 並附白話原因，伺服器照常啟動（設定頁仍可開）。
- **一律不經 shell**（不用 `shell:true`、不 spawn `.cmd`／`.ps1`）：實測經 shell 時空字串引數會消失、引號被拆開，而且 `&` 之後的文字會被 cmd 當指令執行。
- 固定旗標（寫成一個常數陣列，**不提供任何由設定追加旗標的途徑**）：`-p --output-format json --model <model> --setting-sources "" --safe-mode --strict-mcp-config --tools "" --permission-mode dontAsk --no-session-persistence --system-prompt <該用途的系統提示>`；字幕另加 `--json-schema <schema>`。這組旗標要當成「一整組」看待：實測是整組一起才達到隔離（見第 5 節），不能因為某一支看起來多餘就拿掉。
- **隔離自檢（確認不了就不翻譯）**：伺服器開始監聽後，在背景用同一組旗標、但把輸出改成 `--output-format stream-json --verbose` 啟動一次 `claude`，讀到第一筆 `{"type":"system","subtype":"init"}` 就殺掉整個子程序樹（實測約 1.2 秒，模型還沒回話）。必須同時成立才算通過：`tools` 是空陣列、`mcp_servers` 是空陣列、`permissionMode` 不是 `bypassPermissions`。5 秒內讀不到 init、或任何一項不成立＝不通過。
  - 不通過時：`/health` 回 `ok:false` 並附白話原因，`/translate/*` 回 `503 ISOLATION_CHECK_FAILED`；設定頁與 `/api/*` 照常可用，伺服器分頁顯示這個狀態。
  - 自檢還沒跑完時進來的翻譯請求，先等自檢結果再決定放行或拒絕。
  - 之後 `getClaudeVersion` 取到的版本字串和上次自檢時不同（CLI 自動更新了），就重新自檢一次。
  - 介面：`checkIsolation({ config, resolveCommand, killTree })` → `{ ok, reason, checkedVersion, init: { tools, mcp_servers, permissionMode } }`，結果放進 `/api/status`。
- 單次輸出上限：子程序的 stdout 加 stderr 累計超過 8 MB 就殺樹，回 `CLAUDE_ENVELOPE_ERROR`（訊息寫明是輸出過大）。
- 子程序工作目錄：專用的空資料夾 `path.join(os.tmpdir(), 'imt-lite-claude-cwd')`（啟動時建立），不用專案資料夾。
- 子程序環境變數：沿用 `process.env`，但移除「在 Claude Code 工作階段內啟動才會有」的標記（`CLAUDECODE`、`CLAUDE_CODE_ENTRYPOINT`、`CLAUDE_CODE_SESSION_ID`、`CLAUDE_CODE_CHILD_SESSION`、`CLAUDE_CODE_MESSAGING_SOCKET`、`CLAUDE_CODE_MESSAGING_TOKEN`、`CLAUDE_PID`、`CLAUDE_CODE_EXECPATH`、`CLAUDE_EFFORT`、`CLAUDE_AGENT_SDK_VERSION`、`CLAUDE_PLUGIN_DATA`、`CLAUDE_CODE_CHILD_NOTES_DIR`、`CLAUDE_CODE_SESSION_ATTENDED`、`CLAUDE_CODE_EMIT_STARTUP_TIMING`、`CLAUDE_CODE_STARTUP_FAILURE_RESULTS`、`CLAUDE_CODE_STARTER_READS_FOLDER_SETTINGS`）；使用者自己設的其他 `CLAUDE_*`／`ANTHROPIC_*` 保留。
- stdin：`child.stdin.end(prompt, 'utf8')`，並掛 `stdin.on('error')` 避免子程序提早結束時丟未處理的例外。stdout／stderr 以 Buffer 收集後一次 `toString('utf8')`（不要逐塊轉字串，會切壞多位元組字元）。
- 外殼解析：stdout 整段 `JSON.parse`；`is_error === true` 或 `subtype !== 'success'` 視為失敗。結果優先取 `structured_output`（有 `--json-schema` 時是物件）；沒有就取 `result` 字串，先去掉頭尾的 ```json 圍欄再 `JSON.parse`。同時回傳 `duration_ms`、`total_cost_usd`、`usage` 供紀錄。
- 呼叫介面：

```js
runClaudeJson({
  prompt, model, timeoutMs, config,
  validate, // (parsed) => void | throw Error('原因')
  resolveCommand = resolveClaudeCommand,
}) // => Promise<{ data, rawEnvelope, retried, durationMs }>
```

- 殺樹函式 `killTree(child)`（可注入，測試時換成假的）：
  - 子程序已經結束（`child.exitCode !== null` 或 `child.signalCode !== null`）就什麼都不做——避免 PID 被系統重用後殺到別人。
  - **Windows 上不可以用 `taskkill /T`**（原本的做法，實測後改掉，原因見第 5 節「殺行程樹的實測」）：Windows 會重複使用行程編號，`/T` 只看「父行程編號」不看建立時間，會把編號撞到的無關行程當成子行程一起殺。
  - Windows 做法：①`child.kill()` 立刻結束 claude 本體（Node 握有行程控制代碼，不會殺錯）②等它的 `close`（最多 5 秒）③用一次 PowerShell（`Get-CimInstance Win32_Process`，最多 5 秒）列出全部行程的「編號、父編號、建立時間、名稱」，交給純函式 `selectDescendants(list, { rootPid, spawnedAt, killedAt })` 挑出真正的後代 ④對仍活著的後代逐一 `process.kill(pid)`，再確認消失。
  - `selectDescendants` 的規則：第一層＝父編號等於 `rootPid` 且建立時間落在「啟動時間前 2 秒」到「結束時間後 2 秒」之間；更深層＝父編號等於某個已選中的行程、且建立時間不早於那個父行程。建立時間對不上的一律不算（那是編號重用造成的假關係）。
  - 回傳 `{ clean }`：本體沒在時限內結束、後代清不掉、或列行程失敗（無法確認）都是 `clean:false`，並印一行警告 log（含 pid 與原因）。
  - **佇列名額要等清理完成才釋放**，不能一逾時就放下一筆進來。
  - 非 Windows 以 `detached: true` + `process.kill(-child.pid, 'SIGTERM')`（逾 1 秒補 `SIGKILL`）；非 Windows 路徑本階段只寫不驗（使用者環境是 Windows）。
- 逾時的定義：`timeouts.<用途>` 是「一筆請求從開始執行到結束」的總時限，**含重試**（重試只拿剩下的時間；剩不到 1 秒就不重試，直接回 `TIMEOUT`）。排隊等待的時間不算在內，改由「等待筆數上限」與「斷線取消」控制（見步驟 2、5）。
- 關機流程（收到 `SIGINT`／`SIGTERM`）：①不再接新的翻譯請求（回 `503 SHUTTING_DOWN`）②還在排隊的全部以 `503 SHUTTING_DOWN` 結束 ③對所有執行中的子程序呼叫 `killTree` ④最多等 5 秒，印出還沒清掉的 pid（有的話）後結束。
- 自動重試一次：僅在「模型回覆非合法 JSON」或「`validate(parsed)` 拋錯（如字幕 `id`／數量不符）」時觸發，將具體解析／驗證錯誤訊息附於原提示詞末尾重呼一次；重試仍失敗即回報錯誤。
- 錯誤分類（`ClaudeError.code` → HTTP 狀態碼）：
  - `SPAWN_ERROR`（找不到指令或無法啟動）→ `502`
  - `TIMEOUT`（逾時並終止子程序樹）→ `504`
  - `CLAUDE_EXIT_ERROR`（非 0 結束碼或 CLI 回報 `is_error`）→ `502`
  - `CLAUDE_ENVELOPE_ERROR`（CLI stdout 非預期 JSON 外殼）→ `502`
  - `INVALID_MODEL_JSON`（重試後模型輸出仍非合法 JSON）→ `502`
  - `SCHEMA_MISMATCH`（重試後輸出結構／cue ID 仍不符）→ `502`
  - `ISOLATION_CHECK_FAILED`（隔離自檢不通過）→ `503`
  - 佇列層另有 `QUEUE_FULL`、`SHUTTING_DOWN` → `503`；`CANCELLED`（排隊中斷線被取消，沒有對象可回）只記 log。

#### 5. claude 啟動實測結果（2026-12-06，Windows 11、Node v24.10.0、Claude CLI 2.1.231）

探針腳本與原始輸出留在當次工作階段的暫存資料夾，不進 repo；以下是結論。

- `claude` 背後是原生程式 `%APPDATA%\npm\node_modules\@anthropic-ai\claude-code\bin\claude.exe`（npm 的 `claude`／`claude.cmd`／`claude.ps1` 三個包裝檔都轉呼叫它），不是 JS 入口。
- `spawn('claude')` → `ENOENT`；`spawn('claude.cmd')` → `EINVAL`；`shell:true` 可跑但引數不跳脫（實測注入成功）；**直接 spawn `claude.exe` 絕對路徑成功**。
- `'auto'` 的尋找順序：①環境變數 `CLAUDE_BIN` ②`where.exe claude` 的每個結果：`.exe` 直接用；包裝檔（無副檔名、`.cmd`、`.ps1`）就讀內容，用正規式 `(?:%dp0%|\$basedir)[\\/]+([^"\s]+?\.(?:exe|js|cjs|mjs))` 取出相對目標，接在包裝檔所在資料夾後面，存在才採用 ③猜 `%APPDATA%\npm\node_modules\@anthropic-ai\claude-code\bin\claude.exe` ④都沒有就回報找不到。
- stdin 送含日文、中文、雙引號、反斜線、換行的 87 字元文字，回來逐字相同。
- 外殼欄位：`result`（文字）、`structured_output`（用 `--json-schema` 時）、`is_error`、`subtype`、`duration_ms`、`total_cost_usd`（訂閱制下只是名目金額）、`usage`、`num_turns`、`session_id`。
- 5 句日文字幕（sonnet）：總耗時約 5.3–5.7 秒，合法 JSON、5 句、id 對應。沒有清理設定來源時，模型曾無視指示包上 ```json 圍欄，所以去圍欄的容錯要保留。
- 逾時終止：合成的「子→孫」行程測試中 `child.kill()` 留下孫行程，`taskkill /T /F` 清乾淨。
- 隔離狀況（看 `stream-json` 第一筆 init 訊息，同一天補測）：

  | 旗標組合 | `tools` | `mcp_servers` | `permissionMode` | 外掛／輸出風格 |
  |---|---|---|---|---|
  | 什麼都不加 | 41 個（含 Bash、Write、MCP 工具） | 4 個 | `bypassPermissions` | 都載入 |
  | `--safe-mode --strict-mcp-config --tools ""`（沒有 `--setting-sources ""`） | 空 | 空 | **仍是 `bypassPermissions`** | **仍載入** |
  | 完整一組（不含 `--permission-mode`） | 空 | 空 | `default` | 沒有 |
  | 完整一組＋`--permission-mode dontAsk` | 空 | 空 | `dontAsk` | 沒有 |
  | 沒有 `--setting-sources ""`，但加 `--permission-mode dontAsk` | 空 | 空 | `dontAsk`（蓋得過使用者預設） | 仍載入 |

  結論：①真正的防線是「`tools` 與 `mcp_servers` 都是空的」，自檢就驗這個。②`--safe-mode` 的說明寫它會停用外掛與輸出風格，實測單靠它做不到，要整組一起。③`--permission-mode dontAsk` 是第二層：它確實蓋得過使用者預設的略過權限確認，**但不會擋唯讀指令**（故意開放 Bash 測試時，`echo` 仍被執行），所以不能拿它當主要防線。
- 讀到 init 就殺掉：從啟動到讀到 init 約 0.85 秒，整個過程約 1.2 秒，沒有產生模型回覆。
- **殺行程樹的實測（實作後用真的 claude 驗證時發現）**：
  - `taskkill /PID <claude> /T /F` 連跑 4 次有 1 次結束碼 128，錯誤輸出顯示它嘗試結束好幾個不屬於這棵樹的行程（那次剛好都被系統拒絕）。成因是行程編號重用：系統裡有舊行程記錄的「父行程編號」剛好等於新 claude 的編號。**所以 `taskkill /T` 有機會殺到無關的程式，不能用。**（先前「子→孫」合成測試看不出這點。）
  - 隔離旗標下，真的 `claude.exe` 只有一個子行程 `conhost.exe`（主控台宿主）；只結束本體後 1.5 秒內它自己消失，沒有殘留。

## 步驟

### 步驟 1：更新 `.gitignore` 與建立設定管理模組（`imt-lite/config.js`）

- 修改 .gitignore，新增 `imt-lite/config.json`、`imt-lite/config.json.*.tmp`、`imt-lite/cache/`。
- 建立 `imt-lite/config.js`：實作預設設定工廠、`loadOrCreateConfig(configPath)`（不存在時以 `crypto.randomBytes(32).toString('hex')` 建檔並原子寫入）、`validateSettings(input)`（逐欄檢查型別與範圍，回傳所有錯誤明細）與設定儲存器 `createConfigStore(configPath)`：
  - `store.get()` 回傳目前記憶體裡的設定（凍結的物件，呼叫端不能改）。
  - `store.update(patch)`：**「讀最新設定 → 合併 patch → 驗證 → 寫暫存檔再 `rename` → 換掉記憶體裡的設定」整段排進同一條 Promise 鏈**，一次只跑一筆。不能只把寫檔那一步排隊——兩個請求各自拿舊設定合併再依序寫，後寫的會蓋掉先寫的欄位。
  - 驗證失敗或寫檔失敗：記憶體與磁碟都維持原樣，錯誤回給這一筆的呼叫端，**鏈不能斷**（下一筆 `update` 仍要能成功）。
- 建立 `imt-lite/test/config.test.js`，測試自動建檔、合法更新、各種非法輸入（port 越界、concurrency < 1、timeout ≤ 0、非白名單模型）不寫檔、保護 `token`／`claude`；**同時發出兩筆改不同欄位的 `update`，兩個欄位都要留下**；**一筆寫檔失敗後，下一筆仍能成功**。
- **驗證指令**：`node --test imt-lite/test/config.test.js`

### 步驟 2：實作快取（`imt-lite/cache.js`）、佇列（`imt-lite/queue.js`）與紀錄（`imt-lite/history.js`）

- 建立 `imt-lite/cache.js`：將 `{ task, model, promptVersion, input }` 經鍵排序序列化後以 `crypto.createHash('sha256')` 產生檔名，存於 `imt-lite/cache/<hash>.json`；實作 `get`、`set`（原子寫檔）、`getStats`（檔案數與總 bytes）、`clear`。
- 建立 `imt-lite/queue.js`：實作 `TaskQueue({ maxConcurrency, maxPending })`，確保同時執行數不超過上限、例外時仍正確釋放槽位並啟動下一筆，支援 `setConcurrency(n)` 與 `getStats()`。另外：
  - **等待筆數上限** `maxPending`（常數 20，不放進設定頁）：排隊中的筆數已滿時，`enqueue` 立刻以 `QUEUE_FULL` 拒絕，不收下。
  - `enqueue(taskFn)` 回傳 `{ promise, cancel }`。`cancel()` 只對**還在排隊**的工作有效（移出佇列、以 `CANCELLED` 結束）；已經開始執行的不受影響。
  - `shutdown()`：之後的 `enqueue` 一律以 `SHUTTING_DOWN` 拒絕，排隊中的全部以 `SHUTTING_DOWN` 結束；回傳一個等所有執行中工作結束的 Promise。
  - 名額在 `taskFn` 回傳的 Promise 結束後才釋放（`claude.js` 會等殺樹清理完才結束，所以名額不會提早放出）。
- 建立 `imt-lite/history.js`：實作固定上限 20 筆的記憶體環狀緩衝，每筆含 `{ id, timestamp, task, model, durationMs, cached, ok, error }`，`list()` 回傳新到舊陣列。
- 建立 `imt-lite/test/cache.test.js` 與 `imt-lite/test/queue.test.js`。
- **驗證指令**：`node --test imt-lite/test/cache.test.js imt-lite/test/queue.test.js`

### 步驟 3：實作 `claude -p` 封裝（`imt-lite/claude.js`）與測試替身

- 建立 `imt-lite/test/fixtures/fake-claude.js`：支援 `--version`、從 stdin 讀取提示詞、依環境變數輸出合法 `--output-format json` 外殼、首次壞 JSON 重試成功（判斷 stdin 是否包含重試錯誤標記）、永遠壞 JSON、延遲掛起（含孫子程序以驗證殺樹）、非 0 結束碼、輸出超大量資料；收到 `--output-format stream-json` 時先印一筆 init 訊息（`tools`／`mcp_servers`／`permissionMode` 的內容由環境變數控制）然後掛著不結束；每次被啟動就在指定的檔案加一行（讓測試能數「到底被啟動幾次」）。
- 建立 `imt-lite/claude.js`：實作 `resolveClaudeCommand`、`getClaudeVersion`（含短逾時與結果快取）、`killTree`、`checkIsolation`、`runClaudeJson`（stdin 傳送、固定旗標、總時限含重試、逾時殺程序樹並等清理完成、輸出上限、JSON 解析與 1 次帶錯誤重試、`ClaudeError` 分類）。
- 建立 `imt-lite/test/claude.test.js`，完整覆蓋正常解析、重試成功、重試仍失敗、schema 驗證重試、逾時殺樹、非 0 結束碼與 `getClaudeVersion`；另外：
  - 實際傳給子程序的引數裡有完整的固定旗標（含 `--tools` 後面的空字串、`--permission-mode dontAsk`），而且沒有任何來自設定的額外旗標。
  - 隔離自檢：init 正常 → 通過；`tools` 非空、`mcp_servers` 非空、`permissionMode` 為 `bypassPermissions`、遲遲沒有 init，四種各自 → 不通過並帶原因；自檢結束後假替身的行程已不存在。
  - 注入一個「一定失敗」的 `killTree` 替身：逾時仍回 `TIMEOUT`、有警告 log、最後子程序確實被清掉（測試自己收尾）。
  - 輸出超過上限 → 殺樹並回 `CLAUDE_ENVELOPE_ERROR`。
  - 總時限：第一次回壞 JSON 且已用掉大半時限 → 不重試，直接 `TIMEOUT`，假替身只被啟動 1 次。
- **驗證指令**：`node --test imt-lite/test/claude.test.js`

### 步驟 4：實作安全檢查模組（`imt-lite/security.js`）與字幕翻譯模組（`imt-lite/subtitles.js`）

- 建立 `imt-lite/security.js`：實作規格第 3 節的所有規則（`checkHost`、`verifyToken`、`authorizeApiOrSettings`、`requireJsonContentType`、`readJsonBody` 含 2 MB 上限、`applySettingsSecurityHeaders`）。
- 建立 `imt-lite/prompts/subtitles-v1.md`：撰寫明確的系統／任務指示，要求只回傳 `{"cues":[{"id":...,"text":...}]}`，禁止合併、拆分、遺漏或更改 `id`。
- 建立 `imt-lite/subtitles.js`：驗證請求（`cues` 陣列、`id` 唯一性、`text` 字串、`targetLang`；空陣列直接回 `{ cues: [] }`）、組裝提示詞、先查快取、未命中才進佇列呼叫 `claude.js` 並驗證回傳 `cues` 數量與 `id` 順序完全一致、寫入快取並記錄至 `history.js`。
  - **一筆請求只取一次設定**：進入 `translateSubtitles` 的第一步就從 `store.get()` 取出這筆要用的 `{ model, promptVersion, timeoutMs }`，之後查快取、算快取鍵、執行、重試、寫回快取、寫紀錄全部用這一份。不能在排隊結束後再去讀一次設定——排隊期間使用者改了模型的話，新模型的譯文會被寫進舊模型的快取鍵。
  - 回傳 `{ promise, cancel }`，`cancel` 就是佇列給的那個（只對排隊中的有效）。
- **驗證指令**：`node -e "const s = require('./imt-lite/subtitles'); console.log(typeof s.translateSubtitles, s.PROMPT_VERSION);"`（完整行為於步驟 5 併入整合測試驗證）

### 步驟 5：建立 HTTP 伺服器骨架（`imt-lite/server.js`）與 API 整合測試

- 建立 `imt-lite/server.js`：實作 `createServer(options)` 與全部端點路由（`GET /health`、`POST /translate/subtitles`、`GET /settings`、`GET /api/settings`、`PUT /api/settings`、`GET /api/status`、`POST /api/cache/clear`），綁定 `127.0.0.1`。
- 處理 `port` 變更邏輯：記錄啟動當下的 `listeningPort`，`PUT /api/settings` 僅更新磁碟與記憶體設定但不重綁，當 `config.port !== listeningPort` 時回傳 `restartRequired: true`。
- **斷線取消**：翻譯請求掛 `res.on('close', ...)`，觸發時若 `res.writableFinished` 為 `false`（回應還沒送完，代表對方先斷了）就呼叫該筆的 `cancel()`。不要用 `req.on('close')`——請求本文讀完後它就會觸發，會把正常的請求也取消掉。已經開始執行的翻譯不取消：讓它跑完並寫進快取，對方重送時直接命中。
- 開始監聽後在背景啟動隔離自檢；`/health` 與 `/api/status` 回報自檢狀態；`/translate/*` 依自檢結果放行或回 `503`。
- 關機流程照第 4 節；`createServer` 回傳的物件要有 `close()`，做同一套流程（測試用）。
- 建立 `imt-lite/test/security-and-api.test.js`：啟動臨時伺服器（`port: 0`、注入 `fake-claude.js` 與暫存目錄），測試所有安全矩陣（缺/錯 token、DNS rebinding `Host`、跨站 `Origin`/`Sec-Fetch-Site`、非 JSON `Content-Type`）、`/health`、`/translate/subtitles` 快取命中與紀錄寫入、`/api/settings` 驗證與 `restartRequired`、`/api/cache/clear`；另外：
  - `/api/*` 與 `/health` 的回應有 `Cache-Control: no-store`。
  - 同時發兩筆改不同欄位的 `PUT /api/settings`，之後 `GET` 兩個欄位都是新值。
  - 並行上限 1、讓第一筆掛住，再送第二筆並在排隊中由用戶端中斷連線 → 第一筆結束後，假替身的啟動次數仍是 1。
  - 排隊筆數滿了之後再送一筆 → `503 QUEUE_FULL`。
  - 排隊期間用 `PUT` 把字幕模型從 sonnet 改成 haiku → 排隊那筆仍以 sonnet 執行（看假替身收到的 `--model`），快取檔也記在 sonnet 的鍵下。
  - 自檢不通過時 `/translate/subtitles` 回 `503 ISOLATION_CHECK_FAILED`、`/health` 回 `ok:false`，而 `/settings` 與 `/api/settings` 仍正常。
  - 有排隊與執行中的工作時呼叫 `close()` → 排隊的拿到 `503 SHUTTING_DOWN`，執行中的子程序被清掉。
- **驗證指令**：`node --test imt-lite/test/security-and-api.test.js`

### 步驟 6：實作單頁設定頁（`imt-lite/settings.html`）

- 參照 style-notes.md 建立內嵌 CSS：完整納入深色與淺色兩套色票（數值照筆記）、強調色 `#ea4c89`、兩欄版面（210px sticky 側欄 + 置中 732px 主區）、卡片（圓角 16px、0.5px 框線）、精簡型下拉、開關（30×18px）、選項卡與停用淡化次層區塊、可收合 `<details>` 場景分配卡、網址清單與狀態文字。**CSS 與 HTML 自己寫**：類別名用自己的前綴（例如 `imt-`）、變數名用自己的命名（例如 `--c-text`），不照抄原版樣式表的選擇器或規則；還原的是「量到的數值與版面」，不是它的程式碼。
- 下拉選單用自製元件（按鈕＋彈出清單，照筆記的圓角 16px、陰影、hover 底色），不用原生 `<select>` 的外觀；要支援鍵盤操作（Enter／空白鍵開啟、上下鍵移動、Esc 關閉）與點外面關閉。
- 側欄：品牌列（名稱用「imt-lite」，不使用原版的商標圖示與名稱）、版本號、分組小標與項目；不做搜尋框、不做底部兩個外部連結。分組：「基礎功能」放基本設定，「服務與功能」放模型，「更多」放伺服器。
- 參照 settingsV2.zh-TW.json 撰寫繁體中文文案，僅顯示三個分頁（以 `#general`、`#models`、`#server` hash 切換）：
  - **基本設定**：目標語言、外觀（跟隨系統／淺色／深色，即時切換 `<html data-theme>`；跟隨系統時用 `prefers-color-scheme`）、閱讀方式選項卡（雙語對照／僅顯示譯文）與次層區塊（原譯文順序預設譯文在上、開啟學習模式，選「僅顯示譯文」時淡化）、停用的網站清單（新增／刪除）。
  - **模型**：可收合卡片「場景服務分配」，內含影片字幕／圖片翻譯／即時語音三列，各對應 `sonnet`／`opus`／`haiku` 下拉。
  - **伺服器**：頂部狀態卡片（執行狀態、監聽 port、若需重啟的提示橫幅、`claude` 版本、手動重新整理、最近 20 筆翻譯紀錄含用途／耗時／是否命中快取／錯誤訊息）；下方設定卡片（port 並標註變更後需重啟、token 遮罩切換與一鍵複製、同時執行數、各用途逾時秒數）；快取卡片（快取檔案數與大小、一鍵清除快取並確認）。
- 原生 JS 串接 `GET /api/settings`、`PUT /api/settings`、`GET /api/status`、`POST /api/cache/clear`，錯誤時顯示於狀態區且不遺失畫面狀態。
- **驗證指令**：執行 `node imt-lite/server.js` 後於瀏覽器開啟 `http://127.0.0.1:8787/settings`，確認三頁籤、深淺主題切換、儲存設定、複製 token、清除快取與錯誤提示正常，並於 DevTools Network 確認零外部請求。

### 步驟 7：全套自動化測試與實機煙霧驗證

- 執行全部 `node:test` 測試套件，確認零失敗、無殘留子程序或暫存檔。
- 驗證 `git status` 確認 `imt-lite/config.json` 與 `imt-lite/cache/` 被 `.gitignore` 正確忽略。
- **驗證指令**：`node --test imt-lite/test/*.test.js` 與 `git status --short`

## 測試方式

### 自動化測試（`node:test`，不呼叫真實 Claude CLI）

- 執行指令：`node --test imt-lite/test/*.test.js`
- 覆蓋範圍：
  1. **快取鍵與快取層**（`cache.test.js`）：相同輸入同鍵；變更 `cues`、`title`、`targetLang`、`model`、`promptVersion` 任一項皆產生不同 SHA-256；寫入／讀取／統計／清除／損毀 JSON 容錯。
  2. **佇列並行上限**（`queue.test.js`）：設定上限 2、同時丟入 5 個延遲任務，斷言同時執行峰值恆 ≤ 2、**任務依入隊順序「開始」**（完成順序不斷言：故意讓先開始的那筆跑比較久，確認後開始的可以先完成）、其中一筆失敗不卡死後續任務、`setConcurrency` 動態生效；`maxPending` 滿了回 `QUEUE_FULL`；`cancel()` 對排隊中的有效、對執行中的無效；`shutdown()` 後排隊中的全部以 `SHUTTING_DOWN` 結束。
  3. **JSON 解析、重試與逾時殺樹**（`claude.test.js`）：正常解析；第一次回非 JSON 觸發重試且第二次 prompt 附帶解析錯誤；回傳合法 JSON 但缺少或錯改 cue `id` 觸發重試；連續兩次失敗回傳 `INVALID_MODEL_JSON`／`SCHEMA_MISMATCH`；逾時後子程序與其衍生程序皆被終止並回傳 `TIMEOUT`。
  4. **Token 與來源安全檢查**（`security-and-api.test.js`）：`/health` 與 `/translate/subtitles` 缺 token／錯 token 回 `401`、正確 token 回 `200`；偽造 `Host: evil.com:8787` 與 `Host: localhost:8787` 回 `403`；`/api/settings` 跨站 `Origin`／`Sec-Fetch-Site: cross-site` 回 `403`、無 token 且無同源標頭回 `401`、同源瀏覽器請求與帶 token 請求皆回 `200`；`PUT /api/settings` 帶 `text/plain` 回 `415`。
  5. **設定驗證與原子寫入**（`config.test.js`、`security-and-api.test.js`）：無效 port、並行數 0 或負數、逾時非正數、非白名單模型皆回 `400` 附原因且 `config.json` 內容不變；改 port 回 `restartRequired: true`；嘗試覆寫 `token` 或 `claude.command` 不生效。

### 手動驗證清單（實機）

- 首次啟動 `node imt-lite/server.js`：確認自動建立 `imt-lite/config.json` 並印出監聽網址 `http://127.0.0.1:8787/settings`。
- 開啟設定頁檢查：深／淺／跟隨系統色票對照 style-notes.md、三頁籤切換、修改各項設定重整頁面後仍保留、改 port 後出現需重啟提示、一鍵複製 token 與一鍵清除快取正常。
- 以 PowerShell `Invoke-RestMethod` 帶 `X-Token` 呼叫 `GET /health` 與 `POST /translate/subtitles`，用真實的 `claude` 走一遍（對照下表 V3–V7）。

### 伺服器 log（驗收時當證據用）

每次翻譯印兩行到 stdout，含 ISO 時間：開始（用途、模型、cue 數、是否命中快取、當下 `active`／`pending`）與結束（耗時毫秒、成功或錯誤碼、是否重試過）。快取命中只印一行。啟動時印監聽位址與設定頁網址，不印 token。

### 對應確認單的驗收項（實作完成後由另一個 agent 逐項實跑、留證據）

| 確認單 | 怎麼跑 | 通過標準 |
|---|---|---|
| V1 | `node imt-lite/server.js` 後查 8787 的監聽位址（`Get-NetTCPConnection -LocalPort 8787`） | 只有 `127.0.0.1`；`config.json` 自動產生且有 token |
| V2 | 對 `/health`、`/translate/subtitles` 各送不帶／帶錯／帶對 `X-Token` | 401、401、200 |
| V3 | `/health`；再看 `/api/status` 的隔離自檢結果 | `ok:true`，版本與 `claude --version` 一致；自檢通過，且 `tools`、`mcp_servers` 為空、`permissionMode` 不是 `bypassPermissions` |
| V4 | 真實 `claude`：送 5 句日文字幕 | 回 5 句、id 對應、繁體中文；記耗時 |
| V5 | 同一批再送 | 1 秒內、`X-Cache: HIT`、log 無新的 claude 啟動 |
| V6 | 同時送 4 批不同字幕 | log 的 `active` 最大值為 2，4 批都成功 |
| V7 | `timeouts.subtitles` 設 1 再送一批沒快取的 | 回 504 `TIMEOUT`；之後查不到殘留的 claude 子程序；測完把逾時改回 180 |
| V8 | `node:test` 以假替身測 | 壞一次→重試成功；壞兩次→回錯誤且只呼叫 2 次 |
| V9 | 設定頁改模型 → 看 `config.json` → 重新整理 → 重啟伺服器 | 三處都是新值 |
| V10 | `PUT /api/settings` 送 port `"abc"`、concurrency `0` | 400 附原因；`config.json` 位元組不變 |
| V11 | 以 `Origin: https://evil.example`、`Sec-Fetch-Site: cross-site`、不帶 token 對 `/api/settings` 做 GET 與 PUT；再偽造 `Host` | 全部 403，`config.json` 不變；設定頁本身操作成功 |
| V12 | 在 Edge 開設定頁，量側欄、卡片、設定列、開關、下拉、按鈕、選項卡的顏色／圓角／字級／間距，對 style-notes.md | 顏色相同、尺寸差 1px 內；附與原版並排截圖 |
| V13 | 跑完 V4–V7 後看伺服器分頁 | 狀態正常、版本正確、紀錄列出各筆的用途／耗時／快取／錯誤 |
| V14 | `node --test "imt-lite/test/*.test.js"`（不能只給資料夾：Node 會把資料夾當成單一檔案載入而失敗） | 全過，附輸出 |
| V15 | `review --json` 送 Codex | 有證據的 finding 全修並驗收 |

## 不做什麼

- 整集字幕（數百句）要不要分批送、每批幾句，留到第二階段依實測的耗時與用量決定；本階段端點對收到的 cues 一次送出，另設單次上限（例如 600 句、總字元 60,000），超過回 `413`。
- 快取只做「一鍵全清」；但每個快取檔內要記 `task`（用途），之後才做得出「依用途清除」。
- 快取不設容量上限、不做自動淘汰：每個快取檔是幾 KB 的文字，設定頁會顯示總大小並有一鍵清除。
- 通行碼不拆成多種權限（理由見第 3 節「信任範圍」）。
- 執行中的翻譯不因用戶端斷線而中止（只取消還在排隊的）。
- 設定頁的外觀依據（`docs/wip/imt-reference/live-modern/style-notes.md` 與截圖、`settingsV2.zh-TW.json`）**刻意只放在這台電腦、不進 git**：內容取自閉源商業產品的頁面，只供自用還原。實作與驗收都在這台電腦做，派工時給絕對路徑；不把這些內容抄進會進 git 的檔案。
- 不實作瀏覽器油猴腳本（Tampermonkey / Violentmonkey）。
- 不實作 Prime Video 字幕攔截、渲染與播放器整合。
- 不實作圖片翻譯端點（`/translate/image`）與 Twitch 即時語音功能。
- 設定頁不製作「影片字幕」、「圖片翻譯」、「提示詞」、「快速鍵」四個分頁，亦不製作原版的帳戶登入、側欄搜尋框、舊版設定頁連結與翻譯服務清單。
- 不安裝任何 npm 套件、不建立 `package.json` 外部依賴或建置流程。
- 不搬移或複製沉浸式翻譯原始碼，亦不讀取 `docs/wip/imt-reference/immersive-translate-1.36.1.user.js.txt`。
- 基本設定頁的「目標語言、顯示模式、原譯文順序、學習模式、停用網站」在第一階段僅存取驗證，不接入翻譯流程。
- 不支援改 port 後熱重綁（明示需重啟伺服器）；翻譯紀錄不寫入磁碟持久化。

## 風險與未知

- **隔離靠的是一整組旗標，而且只在 Claude CLI 2.1.231 上實測過**：其中 `--setting-sources ""`（空字串）的行為 `claude --help` 沒有寫明，卻是把權限模式從「略過確認」拉回 `default`、並讓外掛不載入的關鍵；`--safe-mode` 單獨用達不到說明所寫的效果。CLI 升級後這些都可能改變。緩解：旗標集中成一個常數且不開放追加；**每次啟動（以及偵測到 CLI 版本變了）都做隔離自檢，不通過就不翻譯**；`/api/status` 顯示 CLI 版本與自檢結果；紀錄每筆翻譯的 `usage` 上下文大小，異常變大（例如從數百變成數萬 token）就是設定又滲進來的訊號。
- **不加這組旗標的後果（已實測，必須避免）**：使用者層級的輸出風格、語言設定、外掛 hook、advisor、thinking 會全部進到子程序，一句話帶約 4.6 萬 token 上下文、耗時從 2 秒變 19 秒；子程序拿得到 41 個工具（含執行指令、寫檔）且權限模式是略過確認，而字幕文字是不可信輸入。
- **`--permission-mode dontAsk` 只是第二層**：它不擋唯讀指令（實測）。萬一哪天工具清單不是空的，它擋不住全部；所以自檢驗的是工具清單，不是權限模式的名字。
- **自檢是「啟動當下」的檢查**：之後 CLI 在背景自動更新、而版本字串還沒被重新讀到的那段時間（`getClaudeVersion` 快取最長 10 分鐘）內，跑的是沒重新檢過的版本。可接受：版本一變就會重檢。
- **`--bare` 不能用**：它只吃 API key、不讀訂閱登入，實測回「Not logged in」。
- **`claude --version` 啟動耗時**：每次 spawn 約 1 秒以上；`getClaudeVersion` 以記憶體快取（成功後 TTL 10 分鐘、失敗 TTL 30 秒）避免拖慢 `/health` 與設定頁。
- **每次呼叫固定開銷約 1.3–1.5 秒**（行程啟動），所以字幕一律整批送，不逐句呼叫。耗時數據都只有單次樣本。
- **Windows 原子改名與防毒軟體鎖檔**：Windows 上短時間內密集呼叫 `fs.promises.rename` 覆蓋 `config.json` 偶發會遇 `EPERM`/`EBUSY`（例如防毒軟體掃描暫存檔）；`saveConfigAtomic` 需加上序列化寫入鎖與極短重試（最多 2–3 次、間隔 20–50ms）降低偶發寫檔失敗機率。
- **同源保護與本機環境邊界**：`Sec-Fetch-Site` 依賴現代瀏覽器（Edge/Chrome/Firefox 皆支援於 `127.0.0.1`），若使用者以極舊瀏覽器或特殊代理開啟設定頁可能未送此標頭；此為有意的安全取捨，遇到時可改用 `X-Token` 存取 API。

## 計畫審查紀錄

- 2026-12-06 Codex plan-review（1 次，verdict：needs-attention，10 條）。處置：
  1. 「`--tools ""` 只停用內建工具、權限模式沒處理」→ **採納**。補測後確認完整旗標下工具與 MCP 都是空的、權限模式是 `default`；加上 `--permission-mode dontAsk` 與啟動隔離自檢（不通過就不翻譯）。
  2. 「等待中的請求、子程序輸出、快取沒有上限」→ **部分採納**。加等待筆數上限、排隊中斷線取消、輸出 8 MB 上限、逾時定義為含重試的總時限。快取容量上限不採納（快取檔是幾 KB 的文字，設定頁有大小顯示與一鍵清除）。
  3. 「殺程序失敗時可能留下後代、關機流程沒定義」→ **採納**。
  4. 「設定更新可能互相覆蓋」→ **採納**（讀、合併、驗證、寫、換記憶體整段排隊）。
  5. 「同源判斷只約束瀏覽器、通行碼權限太大」→ **部分採納**。寫明信任範圍、`/api/*` 加 `no-store`。通行碼拆權限不採納（同帳號的本機程式本來就讀得到 `config.json`，拆了也擋不住；油猴腳本之後也要讀設定）。
  6. 「排隊期間改模型，快取鍵與實際模型可能不一致」→ **採納**（一筆請求只取一次設定）。
  7. 「V14 的指令跑不到測試」→ **採納**。
  8. 「設定頁參考資料不在 git」→ **不採納**。那些資料取自閉源產品頁面，刻意不進 git；實作與驗收都在同一台電腦，已在「不做什麼」寫明。
  9. 「FIFO 測試把開始順序寫成完成順序」→ **採納**。
  10. 「`extraArgs` 讓安全旗標組合守不住」→ **採納**，移除。

## 改動審查紀錄

- Codex 審 diff（整份 1 次＋驗收 1 次，驗收通過、無新問題）共 7 條：
  - **已修**：排隊期間自檢結果改變時，輪到執行前要再確認一次（`subtitles.js`）；快取讀取失敗當成未命中、不讓翻譯失敗（`subtitles.js`）。兩條都有回歸測試（`test/subtitles.test.js`）。
  - **不修（已知殘餘風險）**：清後代行程時「列行程→結束」之間的編號重用空窗；本體已結束但後代仍握著輸出管線時逾時清理會跳過。依據：實測一筆真翻譯全程，`claude.exe` 底下只有 `conhost.exe`（另一次按 pid 實測，本體結束後它會消失）與啟動約 0.4 秒時一閃而過、本體還活著時就不見的 `where.exe`；正常結束是等 `close`（輸出管線全關）才結案，7 筆真翻譯都在本體結束後立刻結案，代表沒有後代握著管線。日後若開放工具或 CLI 行為改變要重看；修第二條時後代的建立時間上限要改用本體結束時間，不能只拿掉 `killTree` 開頭的提早返回。
  - **不修（設計取捨）**：版本探測失敗時沿用上次自檢結果（見「風險」段，改成拒絕會讓忙碌時的翻譯被誤擋）。
  - **不修（觀察）**：清快取遇到刪不掉的檔只回報實際刪掉的數量；數字設定在存檔的幾毫秒內又改回原值會存到前一個值（鍵盤最快速度實測做不出來）。
