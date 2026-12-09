# imt-lite 網頁翻譯：Google 翻譯當引擎選項（加速計畫項目 F）

計畫由 Claude 撰寫（未用 Antigravity 草案）。來源：plans/imt-lite-speed.md 項目 F。

## 目標

設定頁「模型」分頁的「網頁翻譯」下拉多一個選項「Google 翻譯（免費、送到 Google）」。選了之後網頁翻譯不經 Claude，由伺服器的 Node 直接送 Google 的免費端點；一批幾十段約 1 秒回來。只做網頁翻譯；反白、輸入框、字幕、直播不做。

## 實測（2026-12-09，scratchpad/f/probe.js）

- 端點：`POST https://translate.googleapis.com/translate_a/t?client=gtx&sl=auto&tl=<目標語言>`，body 是 `application/x-www-form-urlencoded`，每段一個 `q=`。
- 回應：`[["譯文","偵測到的來源語言"], ...]`，順序和 `q` 一致；只有一段時可能直接回 `["譯文","en"]` 或字串（要都處理）。
- 4 段約 0.9–1.4 秒。`⟦1⟧…⟦/1⟧` 標記原樣保留在譯文裡，**但順序會跟著語序重排**（probe2：ja 目標時 `⟦2⟧…⟦/2⟧ の⟦1⟧…⟦/1⟧`、`⟦2⟧…⟦3⟧…⟦1⟧`）。現有 `marksOk`／`splitMarked` 要求 1..n 依序 → 這種段落會 fallback、腳本改逐節點翻（品質較差）。另一個對話的行內重排（plans/imt-lite-web-inline-reorder.md）落地後再讓 Google 路徑用它；本計畫接受這個退化，log 記 markFail 數供驗收評估。
- 特殊字元（probe2）：`&`、`<b>`、換行都原樣回來，**沒有** HTML 實體編碼；ASCII 引號可能變成全形「“”」（正常譯文行為）。單段時回 `[["譯文","en"]]`。

## 涉及檔案

- 新模組 `imt-lite/google-translate.js`：送請求、解析、錯誤分類、併發上限。
- `imt-lite/webpage.js`：`translateWebpage` 開頭依 `models.webpage === 'google'` 分到新的 `translateWebpageGoogle`（照 `translateWebpagePlamo` 的樣子）；`PUBLIC_ERRORS` 加兩個代碼。
- `imt-lite/config.js`：`models.webpage` 的允許值多 `'google'`（只有 webpage；其他用途不變）。`GOOGLE_MODEL = 'google'` 在 config.js 定義並匯出（webpage.js、server.js 都用）。
- `imt-lite/server.js`：`/api/settings` 的 meta 多 `googleTasks: ['webpage']`；建立 `deps.google`（測試可注入替身）。
- `imt-lite/settings.html`：下拉選項、選了之後的一行說明、思考開關標「不適用」、zh/en/ja 字串。
- `imt-lite/userscript/translate.user.js`：`STOP_REASON_BY_CODE`、`webStopMessageKey`、`classifyError`、zh/en/ja 字串（見步驟 4）；版本號遞增（和另一個對話協調版本）。
- 測試：`test/google-translate.test.js`（新）、`test/webpage-google.test.js`（新）、`test/config.test.js`、`test/settings-*.test.js`（含 settings-i18n 鎖住 `mdl(s).webpage === 'plamo'` 寫法的 regex）、`test/security-and-api.test.js`（meta 整個 deepEqual）、`test/plamo-routes.test.js`（白名單：google 只對 webpage）、腳本的分類測試。

## 步驟

### 1. `google-translate.js`

- `createGoogleTranslator({ fetch = globalThis.fetch, maxConcurrent = 4, log })` → `{ translateBatch(texts, { targetLang, signal, timeoutMs }) }`。
- `targetLang` 直接當 `tl` 送（`TARGET_LANGS` 本身就是 Google 接受的代碼）；只保留白名單檢查。
- 分塊：一次最多 50 段、`q` 合計最多 1800 字（一段超過 1800 字就自己一塊）。塊與塊依序送（同一批），整個伺服器同時最多 `maxConcurrent` 個請求在途（排隊用簡單的計數器＋等待佇列；取消時從佇列拿掉）。
- 每個請求：`AbortSignal.any([signal, shutdownSignal, AbortSignal.timeout(剩餘時間)])`（`shutdownSignal` 由 server 建立 translator 時傳入 `shutdownCtl.signal`；送每個塊之前檢查，關閉中丟 `SHUTTING_DOWN`）；不帶 cookie、不帶任何使用者資料以外的欄位；User-Agent 用 Node 預設（不偽裝瀏覽器、不帶使用者資訊）。
- 回應驗證（依段數 n 分支）：HTTP 200、能解析成 JSON。
  - n === 1：接受 `[[s, lang]]`、`[s, lang]`（兩個都是字串）、`"s"` 三種形狀。
  - n > 1：必須是長度 n 的陣列，每項是 `[s, lang]` 或字串。
  - 不合 → `GOOGLE_BAD_RESPONSE`（整批失敗）。
  - 譯文裡如果出現 `&amp;`、`&lt;`、`&gt;`、`&quot;`、`&#39;` 這五個實體 → 解回字元（防禦性；實測沒有出現）。
- 錯誤分類：429 → `GOOGLE_RATE_LIMITED`（之後 30 秒內新的請求直接回這個代碼、不再送出，避免一直撞限流）；其他非 200、連線失敗、DNS → 先在伺服器端重試 1 次（同一塊、剩餘時間夠才重試），仍失敗 → `GOOGLE_UNAVAILABLE`；逾時 → `TIMEOUT`；取消 → `CANCELLED`。Node 的 fetch 不吃 `HTTP_PROXY`：公司網路只會得到 UNAVAILABLE，設定頁說明寫一句。log 只記代碼、HTTP 狀態、段數、字數、毫秒，不記原文與譯文。

### 2. `webpage.js`：`translateWebpageGoogle`

- 和 PLaMo 那條同樣的骨架：`dedupeItems` 去重 → 每段 `paragraphKey({ model: 'google', targetLang, text, marks, kind, keep, frag })`（沒有思考開關、沒有詞彙表）→ `readCachedText` 查快取 → 未命中的送 `deps.google.translateBatch`。
- 不進 Claude 的佇列（`queue`）、不跑 Claude 隔離自檢。逾時用 `settings.timeouts.webpage`。
- 每段的結果：
  - 純文字段落：譯文是空白 → 退回原文、`fallback:true`、不寫快取；否則寫快取。
  - **帶標記的段落（marks）**：照樣整段送（Google 實測保留 `⟦k⟧`）；回來用 `marksOk(text, dst, marks, keep)` 檢查，不合格 → 退回原文、`fallback:true`、不寫快取（腳本收到 fallback 後改成逐節點各自翻，和 PLaMo 那條一樣）。
  - **frag 段落**：照樣送；回空白 → 退回原文、`fallback:true`、不寫快取（Google 不懂「可以留空」的規則，空白一律當沒翻成）。
  - **kind**：Google 不看（只送原文），鍵照樣帶（和 Claude 路徑同一套身分）。
  - **之後的 units（另一個對話的行內重排）**：這條路徑不支援 → 整段 fallback；在另一個對話的計畫落地時由它補上這一條（我在程式裡留註解，不先寫）。
- 整批錯誤（`GOOGLE_*`、`TIMEOUT`、`CANCELLED`）→ 整個請求失敗（固定代碼），已翻好的塊照樣寫快取。
- 不提供部分進度（`progress`／`onProgress` 不給；一批本來就約 1 秒）。腳本端已處理「沒有 onProgress 的 job」。
- `history.add({ task, model: 'google', ... })`；結束 log 和 PLaMo 那條同格式。
- `PUBLIC_ERRORS`：`GOOGLE_UNAVAILABLE: [502, 'Google 翻譯目前無法使用']`、`GOOGLE_RATE_LIMITED: [503, 'Google 翻譯限制了請求次數，請稍後再試']`、`GOOGLE_BAD_RESPONSE: [502, 'Google 翻譯的回應格式不正確']`。

### 3. 設定與設定頁

- `config.js`：`checkEnum` 對 `models.webpage` 多允許 `'google'`；其他用途送 `'google'` 照舊 400。
- 設定頁：`meta.googleTasks` 有 `webpage` 才列這個選項（舊伺服器不列）。選了之後在下拉下方顯示一行：「網頁內容會送到 Google 翻譯（非官方免費端點，可能被限流或失效；詞彙表、思考開關不適用；自動翻譯的網站也會送過去；需要代理伺服器的網路連不上）」。
- 思考開關的「不適用」：現有說明 `plamo.thinkingNA` 寫死 PLaMo → 新增 `google.thinkingNA`（zh/en/ja），`markThinkingNA` 改成可指定說明鍵；同步更新 settings-i18n 的 regex 測試。
- `webpage.js` 檔頭「不讓網頁內容外流」的原則註解補上例外：使用者選了 Google 引擎時，段落文字送到 Google。
- 不加 API 金鑰欄位（官方 Cloud Translation API 之後另議）；**不使用任何別人產品內嵌的金鑰**。

### 4. 腳本

- `STOP_REASON_BY_CODE`：`GOOGLE_UNAVAILABLE`、`GOOGLE_BAD_RESPONSE` → `'google'`（伺服器已重試過 1 次才回這兩個，所以腳本直接停）。
- `webStopMessageKey`：`'google' → 'googleUnavailable'`（zh/en/ja：「Google 翻譯目前無法使用，可到設定頁換回 Claude」）；不加的話 halt 會顯示「伺服器連不上」。不自動改用別的引擎。
- `classifyError`：`GOOGLE_RATE_LIMITED` 明確歸 backoff（現在 503 非 QUEUE_FULL 會落到 fail、靜默失敗）。
- 其他不變：fallback 段落照現有流程（marked → 逐節點；其餘標 failed）。

## 測試方式

- `google-translate.test.js`（替身 fetch，不連網）：分塊邊界（50 段、1800 字、單段超長）；n=1 的三種形狀、n=2 回兩個字串；長度不符／不是陣列 → BAD_RESPONSE；五個實體解回；429（之後 30 秒不再送）、500 重試一次後成功／仍失敗、連線錯誤、逾時、取消、關機中；併發上限（第 5 個請求等前面的結束）；請求 body 只有 `q`、URL 參數只有 client/sl/tl；log 不含原文。
- `webpage-google.test.js`：快取命中不送；未命中送、寫快取（鍵 model 'google'）；去重；marks 合格／不合格（fallback、不寫快取）；frag 空白 fallback；整批錯誤代碼對外固定訊息；和 Claude 的快取不互相命中；不進 Claude 佇列。
- config／設定頁：`models.webpage: 'google'` 存得進去、其他用途 400；meta 有 googleTasks 才列選項；說明行顯示。
- 腳本：GOOGLE_UNAVAILABLE → 停止＋顯示 googleUnavailable 提示（斷言提示鍵）；RATE_LIMITED → 退避。
- 真機（必做）：Edge 選 Google 翻幾個網頁（Wikipedia、新聞），截圖看頁首、正文、頁尾、選單；量整頁翻完時間；記錄帶標記段落的 fallback 比例（log 的 fallback 數）；換回 Claude 確認快取不混用。回報分開寫截圖看過的與只有程式驗的。

## 不做什麼

- 不做 Bing、不做官方 API 金鑰、不用別人內嵌的金鑰。
- 不做反白、輸入框、字幕、直播、圖片的 Google 選項。
- Google 失敗不自動改用 Claude（使用者要知道是哪個引擎翻的）。
- 不給部分進度、不進預熱池。

## 和另一個對話（imt-web2）的分工

- 我改：`webpage.js` 新增 `translateWebpageGoogle` 與分派那一行、`PUBLIC_ERRORS`；新檔 `google-translate.js`；`config.js` 的 webpage 允許值；`server.js` meta 與 deps；設定頁選項；腳本 `STOP_REASON_BY_CODE`。
- 對方改（行內重排）：`validateWebpageRequest`、`paragraphKey`、`readCachedText`、`runSharedJob` 的提示選擇。我不動這些；`translateWebpageGoogle` 呼叫 `paragraphKey`／`readCachedText` 的方式和 PLaMo 那條一致，對方改簽名時一起改。
- 誰先動碼誰先通知，小步 commit 進 main，另一邊動之前先合併。

## 審查紀錄

- Claude 自審（Codex 額度用完，使用者選自審；needs-attention，11 條：10 條採納、1 條改寫）：單段回應依段數分支解析；webStopMessageKey 對照與提示字串；RATE_LIMITED 歸 backoff＋伺服器 30 秒冷卻；Google 專用的思考不適用說明；實測特殊字元（沒有實體編碼，仍加防禦性解碼）；標記會依語序重排 → 接受退化並記 fallback 比例，等行內重排落地；UNAVAILABLE 先伺服器端重試一次；接上關機訊號；隱私說明補自動翻譯與代理；測試清單補 security-and-api 與路由白名單；targetLang 直接送。
