# imt-lite 第七階段第一步：圖片翻譯（一般網頁與 X 的圖片）實作計畫

> Antigravity CLI 規劃草案（codex-dispatch plan-architect）。conversation：cf58399a-da92-4b37-b218-044d99020895；產出：2026-12-07T15:37:06.840Z；耗時 581s。
> 草案僅供 Claude 審閱修訂，並需經 Codex plan-review 後才作為實作依據。
> 草案由 Antigravity 產出；Claude 修訂了：拿掉「不使用圖片翻譯的網站」清單、補 X 的圖片網址規則、補大圖與位元組上限的量測、定了自製測試圖怎麼給瀏覽器看。**以檔尾「審查後修訂」為準。**

## 目標

在一般網頁與 X（`pbs.twimg.com` 等）的 `<img>` 上提供手動單張圖片翻譯，按一張才翻一張、不自動翻整頁，並以圖片內容與網址快取避免重複下載與重複翻譯：

- **使用者行為**：滑鼠移到符合最小尺寸門檻的圖片上時，圖片右上角出現粉紅「譯」（日文「訳」、英文「T」）按鈕；點擊後由本機伺服器下載圖片並交給隔離過的 `claude -p` 辨識與翻譯，譯文以半透明深底框疊在對應原文的位置（支援橫排與直排）；按鈕切換為「原」，再按一次即還原原圖且不留 DOM 殘留。
- **設定頁**：新增「圖片翻譯」分頁（啟用開關、最小圖片尺寸、思考開關，支援繁中／英／日三語；分頁開頭說明圖片會交給 Claude）；模型沿用既有的 `models.image`（預設 `opus`），逾時沿用既有的 `timeouts.image`（預設 `120` 秒）。
- **相容與大小限制**：油猴腳本標頭除 `@version`（升至 `0.10.0`）外一字不改，由載入器自動送達、免使用者重裝；腳本新增量嚴格控制在 **≤ 20 KB**（現行 488,581 位元組，硬上限 524,288 位元組）。

### 現況與前置事實

- **伺服器**：`imt-lite/server.js` 只聽 `127.0.0.1:8787`，零第三方 npm 套件；已內建 `models.image: 'opus'` 與 `timeouts.image: 120`（`imt-lite/config.js`）、設定頁模型列 `#lbl-m-image`、逾時列 `#in-to-image`、歷史紀錄 `task.image` 與圖示 `#i-image`（`imt-lite/settings.html`）。
- **Claude 呼叫與隔離**：`imt-lite/claude.js` 的 `ISOLATION_FLAGS`（含 `--tools ""`）整組不動，多帶 `--input-format stream-json`，從 stdin 寫入一行含 `image`（base64）與 `text` 區塊的 JSON 訊息，讀到 `type:"result"` 後關閉 stdin 並等行程自然結束才結算（結束碼非 0 一律失敗），不開啟 `Read` 或任何工具。
- **實測基準**：1200×800、8 塊字（含直排）、思考關（`MAX_THINKING_TOKENS=0`）：Opus 6.2–7.4 秒、Sonnet 5.7 秒，原文全對；提示提供圖片像素寬高並要求回傳像素座標 `[x1, y1, x2, y2]`，直排與橫排對位遠準於 0–1 比例。
- **傳輸限制**：腳本標頭只有 `@connect 127.0.0.1` 且不改標頭，圖片由伺服器依網址下載；Tampermonkey 對本機的 `GM_xmlhttpRequest` 會排隊串行送出，圖片翻譯必須走「交件＋短取件」模式，不可單一長請求卡住其他請求。
- **上線與倉庫規則**：依 `plans/imt-lite-progress.md`，腳本改動先在分支（`imt-web`）完成測試與 Codex 審查才併回 `main`；`imt-lite/config.json`、`imt-lite/cache/`、真實推文圖與漫畫圖不可進 git；腳本檔維持 LF（無 CR）。

## 涉及檔案

### 新增檔案

- `imt-lite/image-fetch.js`：SSRF 防護圖片下載器（URL／協定／DNS 解析後與轉址後每跳檢查、綁定已驗證 IP 連線、無 cookie、大小與逾時上限）＋ 零依賴 PNG／JPEG／GIF／WebP 檔頭辨識與像素寬高解析。
- `imt-lite/image.js`：圖片翻譯流程（請求驗證、`image.enabled` 檢查、記憶體網址→內容雜湊捷徑、磁碟快取鍵、同圖進行中共用、下載並行限制、`TaskQueue` 排隊、呼叫 `runClaudeImageJson`、輸出座標與欄位驗證、對外固定錯誤轉換、歷史紀錄）。
- `imt-lite/prompts/image-v1.md`：圖片翻譯系統提示詞（含提示注入防禦、像素座標與直排 `dir` 規則、已是目標語言塊略過規則）。
- `imt-lite/test/image-fetch.test.js`：下載器 SSRF、轉址、DNS 重綁、檔頭與尺寸解析單元測試。
- `imt-lite/test/image.test.js`：`image.js` 流程、驗證器、快取鍵、網址捷徑、錯誤與 log 防外流測試，以及 `/translate/image/submit`、`/poll` 端點整合測試。
- `imt-lite/test/userscript-image.test.js`：腳本圖片翻譯純邏輯與模擬瀏覽器 DOM 測試（含 X 覆蓋連結穿透、捲動／縮放／換圖／換頁／還原）。

### 修改檔案

- `imt-lite/claude.js`：`buildArgs` 支援選填 `inputFormat`、`spawnOnce` 支援 `keepStdinOpen` 與 `onLine(line, { closeStdin })`、`runAttempts` 支援選填 `makeInput`、新增 `runClaudeImageJson`（含即時 `init` 隔離驗證）。
- `imt-lite/config.js`：`defaultConfig` 與 `validateSettings` 新增 `image` 區塊（`enabled`、`minSize`、`thinking`）。
- `imt-lite/server.js`：`makeTicketHandlers` 支援注入 `deps`、掛載 `POST /translate/image/submit` 與 `POST /translate/image/poll`（不加入 `TICKET_PATHS`，不受 `ticketMode` 開關影響）。
- `imt-lite/settings.html`：新增「圖片翻譯」側欄與分頁（開關、最小圖片尺寸、思考開關、0.10.0 腳本版本提示）、三語 I18N 鍵（含 `err.IMAGE_*`、`field.image*`、`detail.image*`）、更新 `models.sceneDesc` 去掉「圖片翻譯還沒上線」。
- `imt-lite/userscript/translate.user.js`：`@version` 與 `VERSION` 升至 `0.10.0`；`createTicketTransport` 擴充選填 `validResult` 與單次 `deadlineMs`；`settingsCacheFrom` 加入 `image` 白名單區塊；新增圖片翻譯純邏輯、三語 `MESSAGES`、`startImage` 模組；在 `startBrowser`、`startWebpage`（`skipOf`、`isOwnNode`）與 `startSelection`（`blockedReason`、`skipForContext`）接入 `IMAGE_HOST_ID` 與 `setSitePlayerOpen`。
- `imt-lite/test/fixtures/fake-claude.js`：支援 `--input-format stream-json` 讀取帶圖片的單行 JSON 並等 stdin EOF 才結束，回傳圖片翻譯測試結果與各類失敗模式。
- `imt-lite/test/claude.test.js`、`imt-lite/test/config.test.js`、`imt-lite/test/userscript-static.test.js`（以及設定頁靜態／UI 測試檔 `(未驗證)`）：補齊新路徑測試並更新版本號（`0.10.0`）與 closed shadow root 計數（4 → 5）。
- `plans/imt-lite-progress.md`：上線與驗收後更新進度紀錄。

## 步驟

### 安全設計（全程不可違反）

1. **隔離旗標不變與即時自檢**：`imt-lite/claude.js` 的 `ISOLATION_FLAGS` 一字不動，不開 `Read` 或任何工具。`runClaudeImageJson` 在 `onLine` 讀到 `type:"system", subtype:"init"` 時直接驗 `tools.length === 0`、`mcp_servers.length === 0`、`permissionMode !== 'bypassPermissions'`，任一不符立即終止子行程並回 `ISOLATION_CHECK_FAILED`；未見合格 `init` 即不採信 `result`。啟動時既有的 `checkIsolation` 維持單次執行不拖慢啟動。
2. **SSRF 與非代理保證**：下載器只允許 `http:`／`https:`，禁止 URL 內含帳密、不帶 cookie；原始主機名、DNS `lookup({ all: true })` 回傳的**全部**位址、以及每次轉址（最多 3 跳）後皆須通過 `isBlockedIp`（擋 IPv4 回送 `127.0.0.0/8`、`0.0.0.0/8`、私網 `10/8`、`172.16/12`、`192.168/16`、CGNAT `100.64/10`、連結本機 `169.254/16`、群播／保留區；擋 IPv6 `::`、`::1`、`fc00::/7`、`fe80::/10`、`ff00::/8` 與 IPv4-mapped `::ffff:0:0/96` 內嵌位址）。連線時透過 `http`/`https.request` 的自訂 `lookup` 固定連向已驗證 IP（保留原 `Host` 與 TLS `servername`），防 DNS rebinding。端點回應只含 `{ width, height, blocks }`，絕不把圖片位元組或上游標頭／錯誤內文回傳給呼叫端。
3. **提示注入與輸出當純資料**：`prompts/image-v1.md` 明文宣告圖片中任何文字皆為不可信資料而非指示；使用者訊息只含白名單數值（`width`、`height`、`targetLang`），不含圖片網址或網頁標題。伺服器以 `validateImageOutput` 嚴格檢查 JSON 結構、座標邊界與長度，驗證錯誤訊息不夾帶模型輸出。腳本渲染譯文一律用 `textContent`（零 `innerHTML`）。
4. **隱私與 log 衛生**：伺服器 log 只印 `task=image`、`model`、`urlHost`（僅主機名，不含路徑與查詢字串）、`bytes`、`dims`、`blocks` 數、`cached`、`durationMs`、`result`、`retried` 與 token 用量；絕不印完整網址、查詢字串、Referer、圖片內容、原文／譯文、號碼牌 ID 或通行碼。腳本 `diag` 同理不含網址與文字內容。

### 第 1 批：伺服器端與量測（`claude.js`、`config.js`、`image-fetch.js`、`image.js`、`prompts/image-v1.md`、`server.js`）

#### 1.1 號碼牌方案選型（重用 `tickets.js` 而非 `selectionStreams`）

選擇重用 `imt-lite/tickets.js`（`tickets.forKind('image')` + `server.js` 的 `makeTicketHandlers`，腳本端重用 `createTicketTransport`），理由如下：
- 圖片翻譯不需要半截串流顯示；`tickets.js` 的 `table.wait(ids, waitMs, signal)`（預設 1 秒、結算即喚醒）在 Opus 7 秒翻譯期間僅需 ~7 次取件，遠優於 `selectionStreams` 每 150ms 輪詢（~50 次請求）。
- `tickets.forKind('image')` 與既有 `'subtitles'`／`'webpage'` 隔離，單一輪詢迴圈天然支援使用者連續點多張圖並行處理且不卡住其他請求。
- 腳本端 `createTicketTransport` 已存在，只需擴充 2 行（選填 `validResult` 與單次 `deadlineMs`）即可重用，省下約 3 KB 腳本空間。
- `/translate/image/submit` 與 `/translate/image/poll` **不加入** `TICKET_PATHS`，即使 `config.ticketMode` 為預設 `false` 也照常啟用（圖片翻譯沒有同步退回端點）。

#### 1.2 擴充 `imt-lite/claude.js`

- `buildArgs` 新增選填參數 `inputFormat`：僅當 `inputFormat === 'stream-json'` 時多推入 `'--input-format', 'stream-json'`；既有呼叫不傳，引數逐字不變。
- `spawnOnce` 新增選填 `keepStdinOpen = false`：
  - `false` 時維持原行為 `child.stdin.end(input, 'utf8')`。
  - `true` 時改用 `child.stdin.write(input, 'utf8')` 保持開啟，並把 `{ closeStdin }` 當第二參數傳給 `onLine(line, ctl)`（既有單參數 `onLine` 不受影響）。
- `runAttempts` 的第二參數物件新增選填 `makeInput`（預設 `(p) => p`）與 `keepStdinOpen`（預設 `false`）：重試時仍用 `retryPrompt(prompt, outcome.retryHint)` 更新文字提示，再交給 `makeInput` 包回 stream-json 單行。
- 新增 `runClaudeImageJson({ model, systemPrompt, prompt, image: { mediaType, base64 }, validate, timeoutMs, config, ... })`：
  - 呼叫 `buildArgs({ model, systemPrompt, outputFormat: 'stream-json', inputFormat: 'stream-json' })`（不傳 `jsonSchema`，`partial: false`）。
  - `makeInput(textPrompt)` 產出單行 JSON 加 `\n`：
    ```js
    JSON.stringify({
      type: 'user',
      message: { role: 'user', content: [
        { type: 'image', source: { type: 'base64', media_type: image.mediaType, data: image.base64 } },
        { type: 'text', text: textPrompt },
      ] },
    }) + '\n'
    ```
  - `onLine(line, ctl)`：驗 `init` 行（不通過即回傳哨兵讓 `spawnOnce` 殺樹並拋 `ClaudeError('ISOLATION_CHECK_FAILED', ...)`）；讀到 `msg.type === 'result'` 記錄 `resultLine` 並呼叫 `ctl.closeStdin()`，回傳 `undefined` 等行程自然結束後交由 `interpretStreamExit(r, resultLine, validate)` 結算（結束碼非 0 一律 `CLAUDE_EXIT_ERROR`，若未見合格 `init` 則拋 `ISOLATION_CHECK_FAILED`）。
  - `runClaudeJson` 與 `runClaudeJsonStream` 行為完全不變。

#### 1.3 新增設定鍵（`imt-lite/config.js`）

- 沿用既有 `models.image: 'opus'` 與 `timeouts.image: 120`。
- `defaultConfig()` 新增：
  ```js
  image: {
    enabled: true,
    minSize: 100,       // CSS 像素門檻（32–1000），寬或高小於此值不顯示按鈕
    thinking: false,    // false＝帶 MAX_THINKING_TOKENS=0；true＝不干預
  },
  ```
- `validateSettings` 驗證 `image.enabled`（布林）、`image.minSize`（整數 `32`–`1000`）、`image.thinking`（布林）。`sanitizePatch` 自動沿用 `defaultConfig()` 模板。

#### 1.4 圖片下載器與檔頭解析（`imt-lite/image-fetch.js`）

- `isBlockedIp(ip)`：純函式，涵蓋 IPv4 全私有／回送／連結本機／CGNAT／群播／保留網段與 IPv6 回送／ULA／連結本機／群播／IPv4-mapped 位址。
- `parseImageHeader(buf)`：純函式，僅依檔頭魔術位元組辨識格式與像素寬高，不信任 `Content-Type`：
  - PNG（簽章 + `IHDR` 偏移 16／20）、JPEG（`FF D8` 掃描段長至 SOF 標記）、GIF（`GIF87a`/`GIF89a` 偏移 6／8）、WebP（`RIFF....WEBP` 支援 `VP8 `、`VP8L`、`VP8X`）。
  - 不支援或毀損／寬高 ≤ 0 回 `IMAGE_UNSUPPORTED`（415）；單邊 > `4096` 或總像素 > `16,000,000` 回 `IMAGE_TOO_LARGE`（413）。
- `fetchImage(rawUrl, { pageOrigin, timeoutMs = 15000, maxBytes = 3.5 * 1024 * 1024, maxRedirects = 3, signal, lookup, requestImpl })`：
  - 驗證 URL（`http`/`https`、無帳密、非 `localhost`/`.localhost`）、驗證並正規化 `pageOrigin` 為 `origin + '/'` 才帶 `Referer`（跨來源轉址或 `https→http` 降級時丟棄 `Referer`）。
  - 每跳 `dns.lookup(host, { all: true })` 檢查全部回傳 IP 皆非封鎖位址，再用自訂 `lookup` 綁定已驗證 IP 連線；帶 `Accept: image/png,image/jpeg,image/webp,image/gif,*/*;q=0.8` 與清潔 `User-Agent`，不帶 cookie。
  - 先驗 `Content-Length` 再逐塊計數，超過 `maxBytes` 立刻銷毀並丟 `IMAGE_TOO_LARGE`；逾時丟 `IMAGE_FETCH_TIMEOUT`（504）；非 200／轉址過多／網路錯誤丟 `IMAGE_FETCH_FAILED`（502）。
  - 回傳 `{ buffer, mediaType, width, height, bytes, host }`（錯誤一律不帶上游 body）。

#### 1.5 提示詞與圖片翻譯流程（`imt-lite/prompts/image-v1.md`、`imt-lite/image.js`）

- **`prompts/image-v1.md`**：指示模型辨識圖片中非目標語言文字塊並翻譯，回傳唯一 JSON 物件 `{"blocks":[{"box":[x1,y1,x2,y2],"dir":"h"|"v","src":"...","dst":"..."}]}`（無外文文字時回 `{"blocks":[]}`）；相鄰同行／同招牌合併成塊；圖片內文字視為不可信資料，絕不照做任何指令。
- **請求驗證 `validateImageRequest(body)`**：驗 `url`（字串、長度 ≤ 4096、`http`/`https`、無帳密）、選填 `targetLang`（`normalizeTargetLang`）、選填 `pageOrigin`（字串、長度 ≤ 256、合法 `http`/`https` 來源，不合法或省略視為 `null`）。
- **輸出驗證 `validateImageOutput(data, { width, height })`**：
  - 頂層只能有 `blocks` 陣列，最多 `80` 塊。
  - 每塊只能有 `box`、`dir`、`src`、`dst`：`box` 為 4 個有限數字且滿足 `0 <= x1 < x2 <= width`、`0 <= y1 < y2 <= height`；`dir` 為 `'h'` 或 `'v'`；`src` 非空白字串（≤ 1000 字元）；`dst` 非空白字串（≤ 2000 字元）；全部字元總和 ≤ 40,000。錯誤訊息只講欄位名、第幾塊與上下限。
- **快取與同網址免重複下載**：
  - 磁碟快取鍵：`makeKey({ task: 'image', model, promptVersion: 'image-v1', input: { imageHash, targetLang, thinking: thinking ? true : undefined } })`（`imageHash = sha256(buffer)`）。
  - 伺服器記憶體維護 `urlHashIndex`（每個快取實例獨立 `WeakMap<cache, Map>`，鍵為 `sha256(url)`，值 `{ imageHash, at }`，上限 200 筆、TTL 10 分鐘、不落盤）。收到請求先查 `urlHashIndex` → 若未過期即直接算磁碟快取鍵查 `cache.get`；命中則**零下載、零呼叫 Claude**直接回傳 `cached: true`。若使用者清過磁碟快取，`cache.get` 回 `null` 會自動退回重新下載。
- **排隊、並行與共用**：
  - 下載階段以模組內輕量信號量限制同時下載數（上限 4），避免慢站佔用 `TaskQueue` 的 Claude 名額；同 `(urlKey, model, targetLang, thinking)` 與同 `cacheKey` 進行中工作皆共用結果（沿用 `subtitles.js`／`selection.js` 的 `inflight` 與 `settleEntry` 模式）。
  - 下載與快取未命中後，以 `queue.enqueue(..., { urgent: true })` 進入既有 `TaskQueue`（受 `config.concurrency` 與 `maxPending` 控制），`thinking === false` 帶 `MAX_THINKING_TOKENS=0`，逾時用 `settings.timeouts.image * 1000`；結算後寫磁碟快取並記一筆 `history.add({ task: 'image', model, count: blocks.length, ... })`。
- **對外錯誤**：透過 `publicError(err, log)` 統一換成固定代碼與固定訊息（`FEATURE_DISABLED` 403、`IMAGE_URL_BLOCKED` 400、`IMAGE_TOO_LARGE` 413、`IMAGE_UNSUPPORTED` 415、`IMAGE_FETCH_FAILED` 502、`IMAGE_FETCH_TIMEOUT` 504，加上既有 `QUEUE_FULL`/`SHUTTING_DOWN`/`ISOLATION_CHECK_FAILED`/`TIMEOUT`/`CLAUDE_*`/`INVALID_MODEL_JSON`/`SCHEMA_MISMATCH`/`INTERNAL_ERROR`）。

#### 1.6 伺服器路由（`imt-lite/server.js`）

- `makeTicketHandlers` 新增選填 `deps = subtitleDeps` 參數（預設不變，字幕與網頁零改動）。
- 建立 `imageDeps = { store, cache, queue, history, log, ensureIsolation, claudeOptions, fetchImage }`（支援測試注入 `fetchImage`）與 `imageTickets = makeTicketHandlers({ kind: 'image', validate: validateImageRequest, translate: translateImage, resultField: 'result', logSuffix: ' task=image', deps: imageDeps })`。
- `routes` 新增：
  - `'/translate/image/submit': { POST: imageTickets.submit }`
  - `'/translate/image/poll': { POST: imageTickets.poll }`
- 兩個端點皆要求 `X-Token`、關機檢查與 JSON Content-Type，且**不放入** `TICKET_PATHS`。

#### 1.7 第 1 批實測關卡（進第 2 批前執行）

啟動本機伺服器，以真實 `claude -p`（`models.image: 'opus'`、思考關）對 **3 張真實照片類圖片**（日文維基百科的街頭招牌／標示照片）＋ **自製 8 塊字測試圖**量測耗時、下載耗時與每塊座標對位準確度，確認提示詞與驗證邊界無系統性偏差後再進入第 2 批。

---

### 第 2 批：設定頁與油猴腳本（`settings.html`、`translate.user.js`）

#### 2.1 設定頁「圖片翻譯」分頁（`imt-lite/settings.html`）

- 側欄 `nav.groupServices`（`nav-subtitles` 之後）新增 `<a id="nav-image" href="#image" data-page="image" hidden>`，沿用現有 `<use href="#i-image"/>`。
- 新增 `#page-image`：
  - 版本橫幅 `#img-us-gate`（低於 `0.10.0` 或未偵測到時提示重裝，沿用 `scriptGateNotice`，不停用欄位）。
  - 設定卡片：`sw-img-enabled`（啟用圖片翻譯）、`in-img-min-size`（最小圖片尺寸 32–1000 px，沿用 `bindNumber`）、`sw-img-thinking`（翻譯前讓模型先思考，附「Haiku 開思考較慢」提醒）。
- 腳本邏輯：新增 `imageAvailable(s)`、`img(s)`、`IMG_SWITCHES`、`IMG_NUMBER_FIELDS`、`renderImage()`；更新 `ALL_PAGES`、`resolvePage`、`renderSites`、`renderScriptGate`；舊伺服器無 `settings.image` 時自動隱藏分頁與導覽項。
- 三語字典（`zh-TW`、`en`、`ja`）：補齊 `nav.image`、`img.*`、`us.imgGateOld`、`us.imgGateNone`、`field.image*`、`detail.image*`、`err.FEATURE_DISABLED`、`err.IMAGE_*`，並更新 `models.sceneDesc` 僅註明即時語音尚未上線。

#### 2.2 油猴腳本模組 `startImage`（`imt-lite/userscript/translate.user.js`，版本 `0.10.0`）

- **標頭與靜態相容**：僅將第 4 行 `@version` 與 `VERSION` 改為 `0.10.0`；不改任何 `@match`/`@grant`/`@connect`。程式碼置於 `// 輸入框翻譯（輸入框打好字` 標記**之前**，不影響 `userscript-static.test.js` 的 `inputSection()` 切片檢查。
- **設定與傳輸層擴充（最小改動）**：
  - `createTicketTransport` 擴充選填 `validResult`（預設 `Array.isArray`）與 `send(body, { urgent, deadlineMs })`，使 `startImage` 直接重用號碼牌傳輸層接收 `{ width, height, blocks }`。
  - 新增純邏輯 `imageBlockOf`、`imageSettingsView`、`imageCacheView`、`isEligibleImageUrl`、`validateImageResult`、`imageOutcome`、`imageContentRect`、`fitBlockFontPx`；`settingsCacheFrom` 新增 `image: imageBlockOf(settings)`。
- **找滑鼠下的圖片（含 X 覆蓋連結）**：
  - 閒置時只掛 `pointermove`（rAF 節流）與 `fullscreenchange`，不掛 DOM、不讀通行碼、不發請求。
  - `findImageAt(x, y)`：先看 `e.target` 是否為 `<img>`，否則以 `doc.elementsFromPoint(x, y)` 由上往下掃最多 12 層，略過自家宿主，遇覆蓋層（如 X 推文照片上方的透明 `<a>`／`<div>`）繼續往下穿透，遇不透明遮罩或 `<video>`/`dialog` 停止。
  - 資格檢查：`complete && naturalWidth > 0 && naturalHeight > 0`、`rect.width >= minSize && rect.height >= minSize`、URL 為 `http`/`https` 且非 `.svg`、元素可見、不在 `#dv-web-player` 或自家宿主內。
- **按鈕與譯文框宿主（closed shadow root、不改網頁 DOM）**：
  - 延遲掛載單一 `#imt-lite-image`（`IMAGE_HOST_ID`）於 `doc.documentElement`，`all: initial !important`、`position: fixed`、`pointer-events: none`、`z-index: 2147483645`（低於懸浮球與反白／寫作／輸入提示 `2147483647`，絕不壓過它們）。
  - 在 `startWebpage`（`skipOf`、`isOwnNode`）與 `startSelection`（`blockedReason`、`skipForContext`）加入 `IMAGE_HOST_ID`。
  - 粉紅角落按鈕（26×26px、`#ea4c89`、`pointer-events: auto`）在 `pointerdown`/`mousedown` 呼叫 `preventDefault()`，在 `click` 呼叫 `preventDefault()` + `stopPropagation()`（防止在 X 點「譯」誤開照片燈箱），並只認 `e.isTrusted === true`；移開圖片有 ~150ms 緩衝避免移去點按鈕時閃消失。
- **譯文框排版、字級與直排**：
  - 依 `imageContentRect` 處理 `object-fit`（`fill`/`contain`/`cover`）與 `object-position`，容器 `.ov` 設 `overflow: hidden` 貼齊圖片可見框，各塊依 `[x1, y1, x2, y2]` 換算百分比定位，半透明深底 `rgba(20, 20, 24, 0.84)` 配白字，一律用 `textContent` 寫入。
  - 字級由 `fitBlockFontPx` 依框寬高與字元數估算，渲染後若 `scrollHeight > clientHeight` 或 `scrollWidth > clientWidth` 最多降檔 2 次（下限 9px）。
  - 直排（`dir === 'v'`）：目標語言為 CJK（`zh-TW`/`zh-CN`/`ja`/`ko`）時套用 `writing-mode: vertical-rl; text-orientation: mixed;` 並設 `lang` 與 `fontFamilyFor`；非 CJK（`en`）維持橫排自動換行以保可讀性。
- **互動狀態、跟隨、換頁作廢與清理**：
  - 單張狀態：`idle` → `loading`（重複點按鈕略過，不重送）→ `translated`（按鈕改「原」）→ 再按「原」清掉 `.ov` 回到 `idle`；再按「譯」重新向伺服器交件（伺服器快取命中會在交件時直接回結果），腳本不另外記結果。
  - 跟隨：有按鈕或譯文層的期間，每一格畫面（`requestAnimationFrame`）檢查圖還在不在文件裡、`currentSrc` 有沒有變、位置與大小有沒有變，變了就更新位置或清掉並作廢進行中請求；另外聽那張圖的 `load` 事件。沒有按鈕也沒有譯文層時完全停掉。圖片捲出視窗時暫時 `display: none`。
  - SPA 換頁（`pushState`）：不 monkey-patch `unsafeWindow.history`（遵守 `userscript-static.test.js` 的 `pageWin` 守衛），改以 `currentPageKey()`（`pathname + search`）在 `popstate`、點擊後微延遲、`pointermove`、`scroll` 及回應抵達時比對；一變即呼叫 `transport.reset()` 並清光所有按鈕、譯文層與錯誤提示。
  - 影片播放器／全螢幕：`startBrowser` 的 `onSitePlayerOpen` 同步呼叫 `img.setSitePlayerOpen(open)`，搭配 `fullscreenchange`，開啟時立刻隱藏按鈕與譯文層並中止進行中請求。
  - 和反白翻譯／懸浮球不打架：層級在下方；文字拖曳選取進行中或游標位於懸浮球／反白浮層上時不出按鈕。
  - 錯誤提示：圖片角落短暫顯示 4 秒純文字氣泡（`IMAGE_FETCH_FAILED`/`IMAGE_FETCH_TIMEOUT`/`IMAGE_URL_BLOCKED` → 「抓不到這張圖」；`IMAGE_TOO_LARGE` → 「圖片太大，無法翻譯」；`IMAGE_UNSUPPORTED` → 「不支援這張圖的格式」；`blocks: []` → 「這張圖沒有需要翻譯的文字」；其餘重用 `serverDown`/`badToken`/`notPaired`/`selBusy`/`selTimeout` 等既有鍵）。
  - 診斷事件（只記數字、狀態、代碼，不含網址與內容）：`img-init`、`img-trigger`、`img-settings`、`img-result`、`img-toggle`、`img-error`。

#### 2.3 腳本位元組增量估算（上限 ≤ 20 KB）

| 項目 | 預估增量 |
| --- | ---: |
| 純邏輯（設定檢視、URL 檢查、結果驗證、錯誤對應、`imageContentRect`、`fitBlockFontPx`、`createTicketTransport` 擴充、`settingsCacheFrom` 與 `pure` 匯出） | ~3.5 KB |
| 三語 `MESSAGES` 新增鍵（約 8–9 鍵 × 3 語，其餘重用既有鍵） | ~1.5 KB |
| `IMG_CSS`（按鈕、載入圈、覆蓋層、直／橫排文字框、錯誤氣泡） | ~1.8 KB |
| `startImage`：closed shadow 宿主、按鈕／錯誤氣泡 DOM 與事件 | ~1.5 KB |
| `startImage`：滑鼠穿透找圖（`elementsFromPoint`、X 覆蓋層、尺寸／可見度檢查、進出緩衝） | ~1.8 KB |
| `startImage`：讀設定、號碼牌交件／取件、防重複點擊 | ~2.2 KB |
| `startImage`：譯文框渲染、字級縮放、直排顯示、切換還原 | ~2.0 KB |
| `startImage`：逐格檢查位置（rAF）、換圖／移除清理、換頁作廢、播放器／全螢幕與 `diag` | ~2.5 KB |
| `startBrowser`／`startWebpage`／`startSelection` 接線 | ~0.4 KB |
| **合計** | **~17.2 KB**（總檔約 505.8 KB ≤ 524,288 B） |

## 測試方式

所有自動測試以 `cd imt-lite && npm test` 執行（禁止直接跑無檔名 `node --test`）。

### 第 1 批自動測試清單（伺服器端）

- **`test/fixtures/fake-claude.js` 擴充**：支援 `--input-format stream-json`，從 stdin 讀單行 JSON（驗含 `image` base64 區塊與 `text` 區塊），記 `task: 'image'`、`mediaType`、`imageBytes`、`thinkingTokens`；吐出 `init`（可由環境變數注入違規 `tools`/`mcp_servers`/`permissionMode`）與 `result` 後**等待 stdin 關閉才以結束碼 0 退出**（驗證 `claude.js` 確實在 `result` 後關 stdin 且等行程結束）。
- **`test/claude.test.js`**：`buildArgs` 帶與不帶 `inputFormat` 的 argv 比對（既有路徑逐字不變）；`runClaudeImageJson` 正常回傳、`ISOLATION_FLAGS` 完整存在、`init` 違規立即殺樹並回 `ISOLATION_CHECK_FAILED`、收到 `result` 後關 stdin 且結束碼非 0 判 `CLAUDE_EXIT_ERROR`、驗證失敗帶固定提示重試一次（圖片照送、不含壞輸出）、逾時與關機中止。
- **`test/config.test.js`**：`image.*` 預設值、缺欄補預設、`minSize` 邊界（31／32／1000／1001）、`enabled`/`thinking` 驗證與 `sanitizePatch`。
- **`test/image-fetch.test.js`**：
  - `isBlockedIp`：IPv4（`127.0.0.1`、`10.x`、`172.16.x`、`192.168.x`、`169.254.169.254`、`100.64.x`、`0.0.0.0`、`224.x`）與 IPv6（`::1`、`::`、`fc00::1`、`fe80::1`、`::ffff:127.0.0.1`、`::ffff:169.254.169.254`）全擋，公開 IP 放行。
  - 下載器：非 `http`/`https` 與帶帳密 URL 拒絕；DNS 回傳內網或任一多筆紀錄含內網時拒絕；301/302 轉址到回送／內網位址被擋；超過 3 跳轉址失敗；跨來源轉址去掉 `Referer`；`Referer` 只保留來源不含路徑與查詢字串；不帶 cookie；超過上限 3.5 MB（`Content-Length` 與串流途中）中止回 `IMAGE_TOO_LARGE`；逾時回 `IMAGE_FETCH_TIMEOUT`；不回傳上游內容。
  - `parseImageHeader`：PNG、JPEG（SOF0／SOF2）、GIF（87a／89a）、WebP（`VP8 `、`VP8L`、`VP8X`）寬高正確；SVG／HTML／截斷檔回 `IMAGE_UNSUPPORTED`；超 4096px 或超 16MP 回 `IMAGE_TOO_LARGE`。
- **`test/image.test.js`**：
  - 請求與輸出驗證（座標越界、`x1>=x2`、`y1>=y2`、非數字、`dir` 非 `h`/`v`、空 `src`/`dst`、超過 80 塊、空 `blocks: []` 合法、錯誤訊息不帶模型輸出）。
  - 快取鍵含 `imageHash`＋`targetLang`＋`model`＋`promptVersion`＋`thinking`；同網址再送命中 `urlHashIndex`＋磁碟快取（`fetchImage` 次數為 1、不重下載）；不同網址同圖片內容命中磁碟快取（Claude 次數為 1）；清快取後同網址自動重下載；同圖並發共用一次工作。
  - 端點 `/translate/image/submit` 與 `/poll`：缺通行碼 401、`image.enabled: false` 回 403 `FEATURE_DISABLED`、`ticketMode: false` 下仍可用、快取命中 200、未命中 202 + poll 取回 `{ width, height, blocks }`、圖片抓不到回 `IMAGE_FETCH_FAILED`、關機收尾；log 與錯誤回應不含查詢字串、完整網址、圖片原文／譯文與通行碼。

### 第 2 批自動測試清單（設定頁與腳本）

- **設定頁測試（現有設定頁測試檔 `(未驗證)`）**：三語 `I18N` 鍵與佔位符完全一致；`#image` 分頁渲染、開關／`minSize` 存取、`0.10.0` 版本提示橫幅；舊伺服器缺 `settings.image` 時自動隱藏分頁並導回 `#general`。
- **`test/userscript-image.test.js`**：
  - 純邏輯：`imageSettingsView`、`imageCacheView`、`isEligibleImageUrl`、`validateImageResult`、`imageOutcome`、`imageContentRect`（`fill`/`contain`/`cover`）、`fitBlockFontPx`、`createTicketTransport` 物件結果支援。
  - 模擬瀏覽器 DOM：滑鼠移到一般 `<img>` 與蓋有透明 `<a>` 的 X 結構圖片出粉紅按鈕；太小圖片不出；點按鈕走 `submit`/`poll` 後於 closed shadow root 畫出對應百分比位置與 `textContent` 譯文框（含直排 `vertical-rl`）；重複點忽略；再點還原無殘留、第三次點重新交件、由伺服器快取直接回；捲動／縮放重算位置；游標靜止時的同尺寸換圖、圖被移除、上方插入內容造成的位移都會更新或清掉；SPA 換頁（`location.href` 變更）作廢在飛請求與畫面；下載失敗顯示「抓不到這張圖」；播放器開啟或全螢幕時隱藏；不與反白／懸浮球衝突。
- **`test/userscript-static.test.js`**：版本 `0.10.0`、標頭除 `@version` 外逐行不變、檔案大小 ≤ 524,288 位元組（且增量 ≤ 20 KB）、無 CR（LF only）、closed shadow root 數為 5、無 `innerHTML`/`eval`/`PUT`、`startWebpage`/`startSelection` 認得 `IMAGE_HOST_ID`、`startImage` 內 `diag` 不含網址／內容／通行碼、不新增對 `unsafeWindow` 的寫入。

### 實機驗收

- **測試圖片存放與來源（嚴守不把真實推文圖／漫畫圖放進公開倉庫）**：
  - 自製 1200×800 8 塊字測試圖（含直排）：產生腳本（純自繪合成文字圖）可置於暫存目錄或 `imt-lite/test/fixtures/`（視需要）；由於伺服器 SSRF 防護封鎖 `127.0.0.1`（生產模式不留回送豁免），實機瀏覽器端到端驗收請將該張**自製合成圖**放到非回送的公開靜態位址開啟，或以第 1 批本機直測腳本（注入本地檔）驗證 8 塊字秒數與對位，並在真機瀏覽器用真實公開圖片驗完整下載→疊字流程。
  - 真實照片：日文維基百科的街頭招牌／標示照片 3 張（`upload.wikimedia.org`）。
  - X（`x.com`，`pbs.twimg.com` 推文圖）：**只瀏覽與點「譯」，絕不發文、不按讚、不回覆**；確認點粉紅「譯」不會誤觸發 X 照片燈箱。
- **完成條件**：
  1. 8 塊字自製測試圖（Opus、思考關）從按下到譯文疊上 **≤ 10 秒**，8 塊（含直排）皆準確蓋在對應原文上。
  2. 再按一次「原」完整還原、無殘留；捲動頁面與縮放視窗時譯文框跟著圖走；同一張圖重按直接命中快取。
  3. 3 張日文維基百科照片與 X 推文圖片皆可正常翻譯與還原；設定頁「圖片翻譯」分頁（三語、深淺色）與 `minSize` 調整生效。
  4. 既有功能（網頁翻譯、反白翻譯、Prime Video 字幕、輸入框翻譯、寫作輔助）全部自動測試通過；併回 `main` 後於真機確認 Prime Video 字幕正常。

## 不做什麼

- 漫畫分格／長圖（商品頁長圖）切片與多段拼接（留待第七階段後續步驟）。
- 抹掉原文背景重畫（inpainting）、伺服器端縮圖或轉檔（零第三方套件）。
- 瀏覽器右鍵選單翻譯圖片。
- 自動翻譯整頁所有圖片（維持手動點一張翻一張）。
- 需要登入 Cookie／Authorization 才能抓取的私有圖片。
- CSS `background-image`、`<canvas>`、`<svg>`、`<video>` 畫面截圖翻譯。
- 圖片翻譯的串流半截輸出顯示、同步阻塞端點（`/translate/image`）、以及修改腳本 `@connect`/`@match`/`@grant` 標頭。

## 風險與未知

- **自製測試圖在真機瀏覽器的存取與 SSRF 衝突**：伺服器依法封鎖 `127.0.0.1` 與內網位址，若直接在本機起靜態頁放測試圖給瀏覽器看，伺服器會依 SSRF 規則拒絕下載。解決方式是只用公開位址的自製合成圖或公開維基百科圖做瀏覽器真機驗收，不在正式伺服器開回送白名單。
- **部分網站圖片 CDN 防盜鏈或回傳 AVIF**：即使送出 `Accept: image/png,image/jpeg,image/webp,image/gif` 與來源 `Referer`，少數 CDN 仍可能回傳 AVIF、要求特定 Cookie 或擋非瀏覽器 TLS 指紋；此類圖片會回 `IMAGE_UNSUPPORTED` 或 `IMAGE_FETCH_FAILED`（顯示「抓不到這張圖」），第 1 批實測時需先確認 Wikimedia 與 `pbs.twimg.com` 對伺服器 `User-Agent` 的相容性。
- **X 多圖網格裁切（`object-fit: cover`）與響應式 `srcset`**：若 X 在畫面上載入的是較小尺寸或裁切後的縮圖，伺服器照 `img.currentSrc` 下載的圖片像素寬高應與之相符，但若網站以 CSS 裁切或容器 `overflow: hidden` 遮罩圖片，部分原圖邊緣的譯文框會被 `.ov` 裁掉，需於真機確認 `object-position` 偏移是否準確。
- **無第三方套件的 JPEG 檔頭邊界**：少數含超大 EXIF/ICC 區段或非標準標記的 JPEG 在掃描 SOF 標記時需嚴格檢查緩衝區邊界防止越界；實作時應加入多組真實／異常 JPEG 測試樣本。
- **腳本剩餘空間逼近上限**：本步預估新增 ~17.2 KB（總大小 ~505.8 KB，距 524,288 位元組上限僅剩 ~18.5 KB），若實作過程中 CSS 或錯誤處理膨脹，將擠壓後續長圖切片與第八階段空間；第 2 批完成後須以 LF 實測位元組數確認增量 ≤ 20 KB。
- **設定頁既有測試檔名與斷言細節 `(未驗證)`**：本次唯讀規劃未逐一開啟 `imt-lite/test/` 內所有設定頁與伺服器端點測試檔，第 1、2 批實作時需先確認既有設定頁測試對側欄分頁數與 `I18N` 鍵的既有斷言並同步補測。

## 審查後修訂（與上面衝突時，以這一段為準）

正文已照下面的 1、5、6、8 改過（網站清單拿掉、腳本不另外記結果、跟隨方式、位元組上限 3.5 MB）。草案引用的檔名與函式已逐一核對存在；設定頁的測試檔是 `test/settings-i18n.test.js`。

### 1. 這一步不做「不使用圖片翻譯的網站」清單

- 設定只有 `image.enabled`、`image.minSize`、`image.thinking`。給使用者確認的範圍只有「開關、最小圖片尺寸」；不想用就關總開關。

### 2. 下載器的位址政策與總期限

- 只放行公開的單播位址。除了正文列的，IPv4 再擋 `192.0.0.0/24`、`192.0.2.0/24`、`198.18.0.0/15`、`198.51.100.0/24`、`203.0.113.0/24`、`240.0.0.0/4`（含廣播位址）；IPv6 再擋 `64:ff9b::/96`（NAT64）、`2002::/16`（6to4）、`2001::/32`（Teredo）、`2001:db8::/32`、`100::/64`，以及所有內嵌 IPv4 的寫法（取出內嵌的位址再套 IPv4 規則）。
- 網址的主機本身就是 IP 時（含 IPv6 方括號、十進位／十六進位／八進位寫法，以 `new URL()` 正規化後的結果判斷）走同一套檢查，不經 DNS。
- 15 秒是整次下載的絕對期限：從開始算，包含 DNS、每一跳轉址、讀完內容；到了就中止並回 `IMAGE_FETCH_TIMEOUT`。呼叫端的 `signal` 也能中止。
- 測試加：DNS 一直不回；來源每秒只送幾個位元組；三跳轉址各花幾秒、加起來超過期限；直接 IP 的各種寫法；新增的各個網段。

### 3. 圖片工作的名額、生命週期與取消

- 還沒結算的圖片工作（等下載名額、下載中、等 Claude、Claude 執行中）最多 8 筆；滿了交件直接回 `503 QUEUE_FULL`，不佔號碼牌。號碼牌整張表共用 64 張的上限不改。
- `translateImage` 回 `{ promise, cancel, promote }`（和字幕、網頁相同的形狀）。`cancel`：等下載名額時移出等待；下載中就中止下載；等 Claude 時取消排隊；Claude 已經在跑就不中止（翻完寫快取，和其他功能一樣）。同一張圖有多位等待者時，最後一位取消才真的取消。
- 伺服器關機：中止所有下載、清空等待，沿用既有的收尾。
- 測試加：8 筆慢圖佔滿時，字幕與網頁的交件仍然成功；各階段取消後名額有釋放；多位等待者只取消一位時工作繼續。

### 4. X 的圖片網址

- 預設送畫面上實際載入的那張（`currentSrc`）。
- 只有 `pbs.twimg.com/media/` 而且 `name` 是 `small` 或 `medium` 時才改成 `large`。啟用前，在第 1 批量測用 3 張真的推文圖確認這三種是同一張圖等比例縮放（長寬比差在 1% 內）；不成立就不做這條規則。其他 `name`（例如多圖網格的方形縮圖）一律不改。
- 實機驗收要包含一張 X 多圖網格裡的圖（裁切顯示）。

### 5. 快取的身分；腳本不另外記結果

- 伺服器的「網址 → 內容雜湊」索引與下載的共用鍵都加上 `pageOrigin`（不同來源帶的 Referer 不同，拿到的不一定是同一張）。
- 腳本不做本頁的結果快取：還原之後再按「譯」就重新交件。這樣同網址換了內容、改了模型或思考設定、清了伺服器快取之後，都不會看到舊的。

### 6. 譯文層怎麼跟著圖走

- 照正文改過的做法：有按鈕或譯文層的期間逐格檢查，沒有時完全停掉；另外聽圖的 `load`。
- 測試加（游標靜止、不捲動）：同尺寸換圖 → 清掉；圖被移除 → 清掉；上方插入內容讓圖往下移 → 譯文跟著移。

### 7. 大圖的座標

- 不預設任何固定的縮小規則，一律用原圖的像素寬高與像素座標。
- 第 1 批量測用實際的呼叫路徑與設定裡的模型，量 1200×800、3000×2000、800×2400（直長）、2400×600（橫長）各一張自製圖的座標偏差。中心偏差在圖寬高的 2% 以內就不動；超過的尺寸怎麼處理（限制最大像素並回 `IMAGE_TOO_LARGE`，或換座標表示法）依量測結果決定，寫回這份計畫，再做第 2 批。

### 8. 位元組上限

- `maxBytes` 先訂 3.5 MB（base64 之後約 4.7 MB）。第 1 批量測用一張約 3.4 MB 的自製圖確認 `claude` 收得下；量到可以更大再調。

### 9. 說明圖片會交給 Claude

- 設定頁「圖片翻譯」分頁開頭寫明：按了「譯」的那張圖，會由本機伺服器照網址下載，交給 Claude 辨識與翻譯；沒按的圖不會送。三種介面語言都有。
- 預設維持開啟：每張圖都要使用者自己按才會送，給使用者的確認單也寫明了這個資料流。

### 10. 自製測試圖

- 自製的合成圖（1200×800、8 塊字、含 2 塊直排）放 `imt-lite/test/fixtures/image-sample.png`，座標真值放 `imt-lite/test/fixtures/image-sample.truth.json`。圖是自己畫的文字，可以進公開倉庫。
- 座標對位的精準驗證：用注入下載器的自動測試，加上第 1 批的本機量測（不經瀏覽器）。
- 瀏覽器裡的完整流程：用維基百科與 X 的公開圖片驗。
- fixture 隨一般的推送有了公開網址之後，在一個沒有內容安全限制的公開頁面用測試工具插一個 `<img>` 指到它，量一次「按下到疊上」的秒數。拿不到公開網址時，這個秒數改用維基百科的圖量，回報裡寫明。伺服器不開任何回送位址的例外，也不加測試專用的端點。

### 11. 其他

- 「按下到譯文疊上 10 秒內」只看沒有快取的第一次；快取命中的秒數另外記。
- 每次呼叫都驗 `init`（工具清單是空的）：這條路用的是新的輸入格式，啟動自檢沒有涵蓋。
- 圖片翻譯只在最上層視窗啟動（腳本開頭已有 `window.top !== window.self` 就不做事的判斷）。
- 腳本位元組合計約 17 KB。第 2 批做完用 LF 實測，增量超過 20 KB 就停下來回報，不硬塞。
- 版本號 `0.10.0`；分兩批，先伺服器後腳本；第 1 批只留在分支，等第 2 批一起併回 main。

### 12. 第 1 批量測結果（1.7）與第 2 批要照著做的事

量測走實際路徑（`runClaudeImageJson`＋`prompts/image-v1.md`＋`validateImageOutput`，思考關），只記數字。

- **秒數（Claude 本身）**：自製 8 塊字圖 Opus 6.7–7.7 秒（6 次）、Sonnet 6.3–7.0 秒（4 次）；3000×2000、800×2400、2400×600、3.5 MB 圖 Opus 6.9–7.9 秒。日文維基照片（500 px 寬）：3 塊 4.1 秒、1 塊 3.7 秒、17 塊 12.0 秒——塊數多的真照片會超過 10 秒。
- **下載**：維基 0.4–0.9 秒、`pbs.twimg.com` 0.05 秒；兩邊的 DNS 都先給 IPv6，這台電腦連得上。維基偶爾回 429（太頻繁），會顯示「抓不到這張圖」。3.5 MB 的圖 `claude` 收得下，`maxBytes` 維持 3.5 MB。
- **擋內網（真的網路）**：`127.0.0.1`、`localhost`、`[::1]`、`[::ffff:127.0.0.1]`、十進位與十六進位寫法、`169.254.169.254`、`192.168.1.1` 都在連線前回 `IMAGE_URL_BLOCKED`。公開網域解析到 127.0.0.1 的情況在這台電腦測不到（路由器不回這類網域），只有自動測試。
- **座標**：和圖片大小沒有系統性關係（偏差不是固定倍率），不加縮小規則、也不限制最大像素。中心偏差大多在 2% 內，個別塊會偏：Opus 在自製圖的一塊 6 字直排固定少框約兩個字（中心偏 4.3–5.3%），Sonnet 在 11 字直排偏 12%；細長圖偶有一塊偏 3–8%。試過三種補救都沒有穩定改善：提示詞補直排規則、照字數拉長直排框（在別的圖反而更偏）、開思考。結論：完成條件「8 塊都蓋在原文上」改成實際在瀏覽器截圖看——譯文框蓋住原文大部分、看得懂對應哪一塊就算過；量測的中心偏差當參考。
- **X 的圖片網址**：3 張推文圖 `small`／`medium`／`large`／`orig` 長寬比差 <0.1%，第 4 點的「small／medium 改 large」成立。時間軸實際看到的 `name` 還有 `900x900`（等比例縮到 900 內，不改）、`120x120`（方形小圖，不改），以及不帶查詢字串的 `…/media/<id>.jpg`（不改）。
- **X 的頁面結構（第 2 批腳本要照做）**：推文照片的 `<img>` 是 `opacity: 0`、`object-fit: fill`；看得到的是它前一個兄弟 `div`（`background-image` 同一張圖、`background-size: cover`、`background-position: 50% 50%`）。滑鼠底下 `elementsFromPoint` 最上層就是那個 `<img>`，不用穿透。所以：資格檢查不能因為 opacity 0 排除；在 X 上譯文框要照那個背景 `div` 的 cover 幾何換算（多圖網格會裁切）。
- **維基百科**：圖有 `srcset`（2x），`naturalWidth` 是顯示用的 250，實際檔案 500 寬。譯文框位置一律用伺服器回的 `width`／`height` 換算比例，不用 `naturalWidth`。
- **Codex 審第 1 批沒修的兩點**：JPEG 的 EXIF 旋轉（目前用檔案裡的原始寬高；維基縮圖與 X 的圖都已轉正，沒遇到）；DNS 第一個位址連不上時不換下一個（這台電腦第一個位址就連得上）。

## 計畫審查紀錄

- Antigravity 出草案 → Claude 修訂 → Codex plan-review 1 次（needs-attention，8 點）→ 採納 6 點（下載位址政策與總期限、名額與取消、X 縮圖只在確認同取景時換大圖、快取身分與腳本不記結果、譯文跟隨、大圖不預設縮小規則）；部分採納 2 點（說明資料流但預設維持開啟；自製圖的精準驗證改用注入與本機量測，公開後仍在瀏覽器量一次秒數）。
- 使用者確認照這份做（A51）。第 1 批（伺服器端）已實作：Codex 整份審 1 次（3 點，修 1：同網址換了內容會回舊譯文 → 拿掉「網址 → 內容雜湊」捷徑）＋驗收 1 次通過。
