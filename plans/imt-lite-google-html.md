# imt-lite 網頁翻譯：Google 改送 HTML＋官方金鑰欄位（報告 A11＝b）

計畫由 Claude 撰寫（未用 Antigravity 草案）。前一份：plans/imt-lite-google.md（Google 引擎本體，已上線 0.15.18）。

## 目標

1. **連結多的段落不再退回**：現在 Google 路徑把 `⟦k⟧…⟦/k⟧` 當純文字送，Google 會照語序搬動標記，`marksOk` 要求 1..n 依序 → 不合格 → 退回逐節點翻（品質差，維基首段常見）。改成把標記換成 HTML 標籤、帶 `format=html` 送，Google 會把標籤搬到對的詞上；搭配另一個對話已上線的**行內重排（units）**，讓腳本照譯文語序重排連結。
2. **官方金鑰（選填）**：設定頁加一個 Google Cloud Translation API 金鑰欄位；有填就改走官方端點（同樣送 HTML），沒填照舊用免費端點。

## 實測（2026-12-09，scratchpad/ghtml/probe.js，只送公開測試句）

- 免費端點 `translate_a/t?client=gtx&...&format=html`：`<a i=k>…</a>` 原樣保留、**照語序搬到對的詞上**、內容對（zh-TW：「1953 年，捷豹汽車在`<a i=2>`勒芒`</a>`比賽中派出了三輛配備`<a i=1>`碟式煞車`</a>`的賽車」；ja 也是）。
- 巢狀 `<i i=1><a i=2>…</a></i>` 也保留；標籤之間的空白可能被吃掉或多一個。
- 原文的 `&amp;`、`&lt;` 照 HTML 解讀；**譯文裡的 `<`、`>`、`&` 以實體回來**（`&lt;標籤&gt;`）→ html 模式要先跳脫原文、回來全部解碼。

## 涉及檔案

- `imt-lite/google-translate.js`：`translateBatch` 多 `format`（'text'｜'html'）與 `apiKey`；官方端點；實體完整解碼。
- 新的純函式（放 `google-translate.js` 或新檔 `google-html.js`）：標記 ↔ HTML 互轉。
- `imt-lite/webpage.js`：`translateWebpageGoogle` 改送 HTML、支援 units；`translateWebpage`（webpage.js 約 772 行）的 `refuse` 拿掉 `GOOGLE_MODEL`（**這行是另一個對話寫的，動之前先通知**）。
- `imt-lite/config.js`：新區塊 `google: { apiKey: '' }`；**寫入限定**（見步驟 3）。
- `imt-lite/server.js`：translator 照舊建一個；金鑰不在建立時讀，由 webpage.js 每次請求從當下設定讀出來傳入（改金鑰不用重啟）。
- `imt-lite/settings.html`：「模型」分頁 Google 選項下方的金鑰欄位、zh/en/ja 字串。
- 測試：`google-translate.test.js`、`webpage-google.test.js`、`config.test.js`、`settings-i18n.test.js`、`security-and-api.test.js`（設定回應不含金鑰）。
- 腳本：**不改**（腳本已會送 units；伺服器不再回 noInline 就照新格式走）。

## 步驟

### 1. 標記 ↔ HTML（純函式）

- `toHtml(text, kind)`：kind 是 'units' 或 'marks'（兩者都是 `⟦k⟧…⟦/k⟧`，不巢狀）。標記外與標記內的字先跳脫 `&`、`<`、`>`，再把 `⟦k⟧` 換成 `<a i=k>`、`⟦/k⟧` 換成 `</a>`。純文字段落只跳脫。
- `fromHtml(html)`：
  - 開標籤寬鬆比對 `<\s*a\s+i\s*=\s*"?(\d{1,3})"?\s*>`（Google 可能加引號、空白）；關標籤 `<\s*/\s*a\s*>` 對應最近一個沒關的開標籤（不巢狀；遇到巢狀或沒配對的 → 回 null）。
  - 其他標籤（Google 自己加的 `<b>`、`<br>` 之類）→ 回 null（不猜，退回）。
  - 換回 `⟦k⟧`／`⟦/k⟧` 後解碼所有實體（`&amp;` `&lt;` `&gt;` `&quot;` `&#39;` `&#NN;` `&#xHH;` `&nbsp;`→空白）。**html 模式只在這裡解碼一次**（先拆標籤、後解碼），`translateBatch` 在 html 模式原樣回傳、不跑 `decodeEntities`（否則原文字面上的 `&lt;a i=1&gt;` 會被解兩次變成假標籤）。
  - 解碼後若出現 `⟦`／`⟧` → 回 null（防禦用；腳本會把原文裡的 ⟦⟧ 換成 〚〛 再送，正常不會出現）。
  - **空白**：目標語言用空白分詞（en、ko 等，用腳本／伺服器現有的語言表判斷）時，標籤邊界兩側都是字母數字而中間沒空白 → 補一個空白（Google 會吃掉標籤旁的空白）；多出來的空白交給腳本既有的 trim。中文、日文不補。
- 驗證照舊：units 用 `inlineOk(text, out, units)`、marks 用 `marksOk(text, out, marks, keep)`；不合格 → `fallback:true`、不寫快取。
- `fromHtml`＋驗證放在 `accept()` 裡，成功路徑和失敗時的 `partial` 路徑共用（partial 也會寫快取，不能漏）。

### 2. `google-translate.js`

- `translateBatch(texts, { targetLang, signal, timeoutMs, format = 'text', apiKey = '' })`。
- 免費端點：html 時 URL 多 `&format=html`；其他（分塊、重試、冷卻、併發）不變。
- html 模式回傳 Google 原文（不解碼）；text 模式照舊用 `decodeEntities(dst, src)`。
- **官方端點**（`apiKey` 非空，只支援 html，網頁路徑也只會用 html）：`POST https://translation.googleapis.com/language/translate/v2`，header `X-goog-api-key: <金鑰>`（不放 URL，免得進任何 log）、`Content-Type: application/json`，body `{ q: [...], target, format: 'html'|'text' }`（不帶 source，自動偵測）。回應 `data.translations[i].translatedText`（原樣交給 `fromHtml`）。分塊照用免費端點的上限（50 段／1800 字），不另立常數。冷卻（`coolUntil`）兩個端點各一份，免費端點被限流不擋官方、反之亦然。
- 官方錯誤分類**看回應內容的原因欄**（`error.errors[0].reason`、`error.details[].reason`、`error.status`），不只看 HTTP 狀態：
  - 金鑰無效、API 沒啟用、帳單未設定（`keyInvalid`、`API_KEY_INVALID`、`accessNotConfigured`、`SERVICE_DISABLED`、`BILLING_DISABLED`、`PERMISSION_DENIED`…）→ `GOOGLE_UNAVAILABLE`，**不重試**，log 記 `reason=key`。
  - 限流／額度（429，或 403 帶 `rateLimitExceeded`／`userRateLimitExceeded`／`dailyLimitExceeded`／`RESOURCE_EXHAUSTED`）→ `GOOGLE_RATE_LIMITED`（官方端點自己的冷卻）。
  - 其他 → `GOOGLE_UNAVAILABLE`（重試一次）。
  - log 只記代碼、狀態、原因字串，**絕不記金鑰**。
- **不新增錯誤代碼**：腳本只認得固定幾個代碼，`GOOGLE_UNAVAILABLE` 已會停下並提示「Google 翻譯連不上」；新代碼會被腳本當一般失敗**默默略過**、每批照送（已查 translate.user.js `classifyError`）。伺服器也絕不回 401／403（腳本會當成通行碼錯誤）。金鑰錯誤要更清楚的提示 → 之後動腳本時再加（記進報告待辦）。

### 3. 金鑰：寫入限定，不回傳

- `config.json` 存 `google.apiKey`（字串，最多 200 字、只允許可見 ASCII）。
- **`GET /api/settings`、`PUT` 的回應、`PATCH /api/settings/quick` 的回應都不含金鑰**，改回 `google: { apiKeySet: true|false }`（腳本也讀 GET /api/settings，金鑰不能流到網頁那一端）。
- `PUT /api/settings` 收 `google.apiKey`：字串＝設定（空字串＝清除）；沒帶這個鍵＝不動。`sanitizePatch` 的範本要特別處理（範本來自 `toPublicSettings`，那裡是 `apiKeySet`）；`apiKeySet` 本身送進來 → 忽略。
- 設定頁：Google 選項下方一個密碼型輸入框（`type=password`、`autocomplete=off`），顯示「已設定」或「未設定」；「儲存」「清除」兩個按鈕各自送一次 PUT（不和其他設定一起存，避免每次存設定都把空字串送出去清掉金鑰）。說明文字：「填了就改用 Google 官方 Cloud Translation API（需要 Google Cloud 帳號與帳單，每月前 50 萬字免費）；金鑰只存在這台電腦的 config.json，不會傳給網頁裡的腳本」。
- 只有網頁翻譯選 Google 時金鑰才會被用到；沒選 Google 時欄位照樣可以填（灰字說明「網頁翻譯選 Google 時才會用」）。

### 4. `webpage.js`：`translateWebpageGoogle`

- **帶 units 或 marks 的段**用 `format: 'html'` 送；**純文字段與 frag 照舊用文字模式**另送一個請求（html 模式會把換行與連續空白壓成一個，純文字段不必冒這個險，行為完全不變）。兩個請求並行。有金鑰時官方端點只支援 html → 純文字段也走 html，但先把 `\n` 換成 `<br>`、回來換回（`fromHtml` 接受 `<br>`、`<br/>`）。
- units 段：`toHtml` → 送 → `fromHtml` → `inlineOk` → 合格寫快取（鍵照 `paragraphKey`，已含 units），回應 item 帶 `inline: true`（`assembleItems` 已依身分處理）。
- marks 段：同樣送 HTML；Google 若重排順序仍會 `marksOk` 不合格 → 照舊 fallback（腳本關掉行內重排時才會送 marks）。
- frag：照舊（空白 → fallback）。
- `translateWebpage`：`refuse` 改成 `model === PLAMO_MODEL || inlineReorder === false`（Google 收 units）。
- 快取：鍵不變（model 'google'）；以前用純文字模式翻好的 marks／純文字快取照樣命中（譯文一樣可用）。
- 每次請求讀 `settings.google.apiKey` 傳給 `translateBatch`；改金鑰不用重開。

### 5. Honey bee「External links」那條清單項

- 對方查到：Google 路徑標記失敗後，腳本逐節點補翻也沒寫上。改送 HTML＋units 之後這條會走 units；驗收時用同一頁確認。若仍沒翻，再查腳本逐節點退路（另一個對話的範圍，結果交給它）。

## 測試方式

- 純函式：`toHtml`／`fromHtml` 來回；跳脫與解碼（`&`、`<`、數字實體、`&nbsp;`；原文字面就是 `&lt;`、`&amp;amp;`、`<a i=1>` 時來回不變、不變成假標籤）；en 目標標籤旁空白被吃掉 → 補回、zh 不補；`<br>` 來回；含 〚〛 的段；Google 加引號／空白的標籤；巢狀、沒配對、多出別的標籤 → null；解碼後出現 ⟦ → null。
- `google-translate.test.js`（替身 fetch）：html 時 URL 帶 `format=html`；有金鑰走官方端點、header 帶金鑰、URL 與 body 不含金鑰、body 形狀；官方金鑰類原因 → GOOGLE_UNAVAILABLE 不重試、403＋額度原因 → RATE_LIMITED、429 冷卻且不擋免費端點、500 重試一次；html 模式不解碼；log 不含金鑰。
- `webpage-google.test.js`：units 段送 HTML、重排後合格 → inline:true、寫快取；不合格 → fallback；partial 路徑同樣驗證；純文字段仍走文字模式（另一個請求）；marks 照舊；Google 不再回 noInline；inlineReorder 關著仍 refuse；金鑰從設定傳到 translator。
- config／API：`google.apiKey` 寫得進去、讀回只有 `apiKeySet`；GET／PUT／quick 回應都不含金鑰；長度與字元限制；沒帶鍵不動、空字串清除。
- 設定頁 i18n 測試。
- **真機（必做）**：Edge 選 Google（免費端點）翻維基 Drum_brake、Electric_car 首段、Honey_bee（含 External links 清單項），截圖看頁首、正文、頁尾、選單；記錄 fallback 比例和改之前比（之前 Honey_bee 46/490）。官方金鑰：使用者沒有金鑰就不驗真機，只有程式驗（回報寫明）。

## 不做什麼

- 不改腳本、不改 Claude／PLaMo 路徑、不改快取鍵規則。
- 不做金鑰的「測試連線」按鈕（之後有需要再加）。
- 不把金鑰給腳本、不寫進 log、不放 URL。

## 和另一個對話的分工

- 動 `routeWebpage` 的 `refuse` 那一行（它寫的）與 `config.js`／設定頁「模型」分頁之前，先把範圍告訴它。
- 腳本不改，所以不佔版本號。

## 審查紀錄

- 2026-12-09 Codex 額度用完 → Claude 自審（Explore）1 輪：12 條，全部對照程式確認後採納——新錯誤代碼會被腳本默默略過（改回用 GOOGLE_UNAVAILABLE）、html 模式重複解碼、官方 400/403 依原因欄分類、en/ko 標籤旁空白、純文字段改 html 會壓換行（純文字段維持文字模式）、refuse 在 translateWebpage、⟦⟧ 實際是換成 〚〛、partial 路徑共用驗證、冷卻分端點、官方只做 html、分塊沿用。額度恢復後可再送 Codex。

## 後續：簡體轉繁體（報告 A13＝a）

- 問題：目標 zh-TW 時 Google 偶爾整句回簡體（實測文字模式更常見，html 也有）。
- 做法：伺服器拿到 Google 譯文後，目標是 zh-TW 時檢查每段有沒有「只在簡體出現」的字（固定一張常用簡體字表，例如 这、们、个、过、还、进、动、从、实、现、经、种、应、开、关、头、机、带、尽、离、让、说、国、会、对、发、为、车、来、时、刹、着…；兩岸都用的字（后、里、台、干、系、只）不收）。
  有的段 → 再送一次 Google：`sl=zh-CN&tl=zh-TW`，格式和原請求相同（html 段標籤原樣保留，實測可行；用詞也會換成台灣說法，例 刹车→煞車）。
- 轉換失敗（任何錯誤、逾時）→ 保留原譯文、log 一行，不讓整個請求失敗。
- 後來補的（轉換偶爾只轉前半句：真機看過轉換那一次回來的字串後半仍是簡體、檢查照過；單獨重送就轉得完整，原因未知）：第一輪的結果還有簡體字、而且和送進去的不同才再轉，最多共 3 輪（`HANT_ROUNDS`）；再轉的結果要合格、而且簡體字比上一輪少才採用，否則留上一輪的；再轉的各輪共用第一輪起算的同一個時限；那次呼叫失敗留上一輪的，取消／關機照舊讓整個請求結束。摘要行多 `hantAgain`（送去再轉過的筆數）、`hantLeft`（第一輪轉成功但最後仍有簡體字的筆數），非 0 才印。轉完仍有簡體字的譯文照樣寫快取（沒改）。
- `translateBatch` 多 `sourceLang`（預設 'auto'；免費端點 `sl=`，官方端點帶 `source`）。
- 只對 Google 路徑、只對 zh-TW；成功的段照常驗證、寫快取（快取存的是轉好的繁體）。
- 測試：字表偵測（繁體句不誤判、簡體句判得出）；webpage-google 替身：zh-TW 時含簡體的段多送一次且 sourceLang zh-CN、格式一致；轉換失敗保留原文；zh-CN 目標不轉。
- 不做：不引入 OpenCC 之類的套件（不下載新相依）；已在快取裡的簡體譯文不回頭修（使用者可在快取編輯器刪掉，或清快取）。
