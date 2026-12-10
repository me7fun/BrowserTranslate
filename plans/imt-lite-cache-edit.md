# imt-lite：設定頁瀏覽與修改網頁翻譯快取

計畫由 Claude 撰寫（未用 Antigravity 草案）。使用者要求（2026-12-09）：「快取要能開啟編輯，避免翻譯不順想要調整」。使用者的決定：
- **在設定頁的列表改**（不在網頁上就地改）。
- **直接改快取檔**：改的是翻那段的那個模型的快取。
- **只做網頁翻譯**。

## 目標

設定頁「快取」區塊多一塊「瀏覽與修改網頁翻譯」：
- 列出原文 → 譯文，新的在上面。
- 可以搜尋、改譯文後儲存、刪掉一筆（下次重翻）。
- 存好之後，任何網頁翻到同一段，重新整理就會顯示改過的譯文。

## 現況（為什麼要先改）

- 快取檔是 `<cacheDir>/<sha256>.json`，內容 `{ task, model, promptVersion, createdAt, data: { text } }`：**只存譯文、沒存原文**，檔名是雜湊，反推不出原文。
- 所以：從現在起新寫入的網頁翻譯快取多存原文。舊的列不出來，頁面上寫明「只列得出這個版本之後翻的段落；之前的快取沒有記原文」。

## 涉及檔案

- `imt-lite/cache.js`：
  - `set` 多收一個選填的 `source`。
  - 新增 `list({ task, query, offset, limit })`、`update(key, mutate)`、`remove(key)`。
- `imt-lite/webpage.js`：
  - 寫網頁結果的兩處 `cache.set`（Claude 路徑、PLaMo 路徑）帶 `source`。（F 的 Google 路徑還不存在；F 落地時由 F 一起帶上。）
  - 新增 `validateEditedText(source, text)`：改過的譯文要通過的檢查。
- `imt-lite/server.js`：三支新 API（見步驟 3）。
- `imt-lite/settings.html`：列表、搜尋、修改、刪除；zh/en/ja 字串。
- 測試：`test/cache.test.js`、`test/webpage*.test.js`、新的 `test/cache-edit-http.test.js`、設定頁測試。

## 步驟

### 1. 快取檔多存原文

- `cache.set(key, { task, model, promptVersion, data, source })`：有給 `source` 才多一個 `source` 欄位；不給時檔案內容和現在逐字相同（字幕、圖片、反白都不變）。
- 網頁翻譯的 `source` ＝ `{ text, targetLang, marks?, keep?, kind?, frag?, thinking?, glossary? }`，和 `paragraphKey` 用的段落身分相同（`thinking: true` 只在思考開著時帶；`glossary: true` 只在 PLaMo 帶詞彙表指紋時帶，不存指紋本身）：
  - `text` 是送給模型的原文，含 `⟦k⟧` 標記。
  - 其他欄位只在段落有時才帶。
  - 這些是編輯器需要的：顯示原文、儲存時驗標記。
- 快取鍵不變，同一段照舊命中同一個檔。
- 另一個對話（imt-web2）的行內重排新格式也走同一個 `cache.set`：原文是帶 `⟦k⟧` 的 `text`，存同一個欄位。它的 `units` 等欄位等那邊落地時再加進 `source`。在那之前，`source` 帶有這個編輯器不認得的欄位的項目只列出、不能改。

### 2. `cache.js`：列出、修改、刪除

- `list({ task: 'webpage', query, offset = 0, limit = 50 })`（自審修訂：不按讀檔順序截斷——檔名是雜湊，會隨機漏掉最新的）：
  - 先對每個 `.json` 做 `stat`（不讀內容），**跳過超過大小上限的檔**（網頁段落的檔有上限，約 `MAX_ITEM_CHARS × 5 × 3` bytes＋外殼；字幕、圖片的大檔不讀），依 **mtime 新到舊**排序（修改會更新 mtime，正好是「最近翻或最近改」）。
  - 從新到舊依序讀內容，只留 `task` 相符且有 `source` 的項目；有 `query` 時對 `source.text` 與 `data.text` 做不分大小寫的子字串比對。
  - 最多讀最新的 5000 個候選檔；讀到上限還沒讀完 → 回 `truncated: true`（頁面寫「只搜尋最近翻的 5000 個段落」——是真的最近的 5000 個）。`total` 是讀過範圍內的符合數。
  - 切出 `offset..offset+limit`，回 `{ entries: [{ key, model, targetLang, source, text, createdAt, editedAt }], total, truncated }`。
  - 伺服器同一時間只跑一個 list：新的進來，舊的在下一個檔之間停下（不再回應舊請求）。
  - 毀損的檔略過、不刪（列出是唯讀動作）。
- `update(key, mutate)`：
  - 讀出項目，`mutate(entry)` 回新的項目；**前置條件（task、source）在 mutate 裡用剛讀出的 entry 檢查**，不合格丟 409，不在 handler 先另讀一次。
  - 原子寫入（同 `set` 的 tmp＋rename）。
  - 項目不存在 → `null`。
- `remove(key, check)`：讀出 → `check(entry)`（task 必須是 webpage）→ 刪掉，回有沒有刪。
- 同一個鍵的 `update`／`remove` 用行程內的每鍵鎖依序執行（避免「剛刪掉又被 rename 寫回來」）；`clear` 和網頁翻譯的 `set` 不進這把鎖——儲存的同時清除快取或翻譯寫入，以最後完成的為準（程式註明，接受）。
- 三個都用現有的 `KEY_RE`（64 個十六進位字元）驗 `key`，不可能拼出路徑。

### 3. `server.js`：API（授權都用 `apiAuth`；Content-Type 依方法分開：GET 不檢查（比照 `/api/status`）、PUT 與 DELETE 要 JSON（DELETE 比照 `/api/cache/clear`，前端固定送 `{}`））

- 路由：`handle()` 現在是 `routes[pathname]` 精確查表。`GET /api/cache/webpage` 進表；`/api/cache/webpage/<key>` 在查表失敗之後（Host 檢查之後）另加一個專用比對 `^/api/cache/webpage/([0-9a-f]{64})$`：只接 PUT／DELETE，其他方法回 405＋`Allow: PUT, DELETE`；不符格式的照舊 404。
- `GET /api/cache/webpage?q=&offset=&limit=`（handler 用 `new URL(req.url, 'http://x').searchParams` 解析；不合法 → 400）：
  - 上限：`q` 最多 200 字，`limit` 1–100，`offset` ≥ 0。
  - 回 `list` 的結果。
- `PUT /api/cache/webpage/<key>`，body `{ text }`：
  1. 項目要存在、`task === 'webpage'`、有 `source`（否則 404／409）。
  2. `validateEditedText(source, text)`：
     - 必須是字串，最多 `MAX_ITEM_CHARS` × 4 字。
     - 沒有 `frag` 時不能空白。
     - 有 `marks` 時要通過 `marksOk(source.text, text, marks, keep)`：標記數相同、成對閉合、keep 列的格不能空。
     - 不合格 → 400，固定訊息說是哪條規則不過，例如「⟦2⟧…⟦/2⟧ 不見了」：只用固定字串＋標記編號（整數），**不回填送出的文字**。
  3. 寫 `data.text = text`、`editedAt = 現在`、`edited = true`；`createdAt`、`model`、`promptVersion` 不動。
  - log 只記鍵的前幾碼與長度，不記原文與譯文。
- `DELETE /api/cache/webpage/<key>`：刪除（只刪 `task === 'webpage'` 的，檢查在 `remove` 的 check 裡）。

### 4. 設定頁

- 「快取」區塊底下新增一塊，預設收合（「瀏覽與修改網頁翻譯 ▸」），展開時才載入前 50 筆。
- 搜尋框：停止輸入 300 ms 後查詢。
- 每一列顯示：
  - 原文（最多 3 行）；
  - 譯文（最多 3 行）；
  - 模型標籤（照 `entry.model` 對應：Haiku／Sonnet／Opus／PLaMo；之後 F 落地多 Google）；思考開著的多標「思考」；
  - 目標語言；
  - 時間；
  - 改過的標「已修改」。
- 按「修改」→ 該列下方展開 textarea（完整譯文）＋完整原文（唯讀），按鈕：儲存、取消、刪除這筆（刪除要再確認）。
  - 有 `⟦k⟧` 的段落多一行提示：「⟦1⟧…⟦/1⟧ 是連結或粗體的位置，請保留，可以移動位置」。
  - 儲存失敗 → textarea 下方顯示伺服器的固定訊息，修改內容保留。
- 說明行：
  - 「只列得出這個版本之後翻的段落」。
  - 「修改只影響那個設定下的快取：換模型、切換思考、改 PLaMo 詞彙表或清除快取後會重新翻譯」。
  - 「快取現在會存網頁原文（才能在這裡顯示）；清除快取會一起清掉」。
  - 「改完要重新整理網頁才會看到（已開著的網頁有自己的記憶）」。
- 文字一律用 `textContent` 寫入，不經 `innerHTML`：網頁來的原文不能在設定頁變成標記。
- 「清除快取」照舊（改過的也會一起清掉；確認文字多一句說明）。
- 切頁：「載入更多」用 offset；儲存成功只就地更新那一列、不重排；前端依 key 去重（載入更多時順序因新寫入而位移，不會出現重複列；少數被跳過的項目重新搜尋即可）。

### 5. 安全與一致性

- **網頁文字進設定頁**：原文與譯文都來自網頁，設定頁一律 `textContent`（見上）。設定頁的 CSP 允許 inline script、而且拿得到通行碼，所以加一個**靜態測試**：`settings.html` 不得出現 `innerHTML`、`outerHTML`、`insertAdjacentHTML`、`document.write`（目前就沒有，防日後改壞）。
- **改過的譯文上網頁**：腳本顯示譯文的方式和模型寫的一樣。實作時確認：
  - `applyTranslation`／`webMarkDecode` 都經由文字節點寫入，不解析 HTML；
  - 標記只對回原本的元素，改譯文加不出新元素。
- **覆寫競賽**：儲存的同時若有網頁正在用同一個模型翻同一段（快取沒命中、在途），之後的 `cache.set` 會蓋掉修改。很少見（改過的項目平常是命中、不會重翻）；接受，程式裡註明。
- **命中時的 `readCachedText`**：既有檢查照舊（帶標記的再驗一次 `marksOk`、空白當沒命中）。儲存時通過檢查的修改，命中時也會通過（規則相同）。例外：Google 引擎讀快取時，帶 units、字沒翻而單位順序被換的譯文會回原文（主端點對程式碼樣段落只打亂標籤，見 `plans/imt-lite-google-pa.md` 審查紀錄）。另一個例外：Google 引擎命中介面字對照表（`ui-words.js`，見 `plans/imt-lite-ui-words.md`）的那一筆，讀的時候用表、不用快取——在設定頁改了存得進去，但顯示的是表的譯文。

## 測試方式

- `cache.test`：
  - 帶 `source` 時項目多這個欄位；不帶時逐字相同；
  - `list` 的篩選、搜尋、排序、切頁、略過毀損檔、`truncated`；
  - `update`／`remove` 拒絕格式不對的鍵、處理不存在的項目。
- `webpage*.test`：Claude、PLaMo 兩條路徑都寫入 `source`（marks／keep／kind／frag 各只在段落有時才帶）。
- `cache-edit-http.test`：
  - 沒授權 → 401；
  - `q`／`limit`／`offset` 驗證；
  - 修改合格 → 寫入，下一次 `translateWebpage` 命中用改過的譯文；
  - 空白／標記不見／keep 列的格變空 → 400、檔案不變；
  - 別的用途的項目 → 404／409；
  - DELETE 之後那段會重翻；
  - log 不含原文與譯文。
- 設定頁（現有的測試框架）：
  - 展開才載入、搜尋送 `q`；
  - 儲存成功更新那一列；
  - 儲存失敗保留修改並顯示訊息；
  - 刪除要確認；
  - 靜態測試：settings.html 沒有 innerHTML／outerHTML／insertAdjacentHTML／document.write；400 回應不含送出的譯文；
  - 網頁來的文字不被當 HTML 解析（測試項目含 `<img onerror>`）。
- 真機驗收（必做）：Edge 翻一個網頁 → 打開設定頁找到那段 → 修改、儲存 → 重新整理網頁看到改過的譯文（截圖看頁首、正文、頁尾、選單）；設定頁列表的版面也截圖看。回報分開寫「截圖看過的」和「只有程式驗的」。

## 不做什麼

- 字幕、反白、圖片、直播。
- 網頁上就地修改（使用者選了設定頁）。
- 跨模型共用的「我改過的」另存（使用者選了直接改快取檔）。之後要再另開計畫。
- 列出舊快取（沒有原文）。
- 批次尋找取代。

## 和另一個對話（imt-web2）的分工

- 我改：`cache.js`；`webpage.js` 兩處 `cache.set` 的 `source` 參數；新的 `validateEditedText`；`server.js`；設定頁。
- 對方改：`validateWebpageRequest`、`paragraphKey`、`readCachedText`、提示選擇。新格式落地時由對方把 `units` 加進 `source`，修改驗證補上對應的檢查（在那之前那種項目唯讀）。

## 審查紀錄

- Claude 自審（Codex 額度用完，使用者選自審；needs-attention，11 條全部採納）：列表改成按 mtime 取最新、跳過大檔、同時只跑一個；source 補記 thinking／詞彙表變體與說明文字；動態路由與各方法的 Content-Type 寫明；靜態測試禁止 innerHTML 類；400 不回填輸入；每鍵鎖、前置條件移進 mutate；隱私說明（快取存原文）；切頁就地更新；Google 路徑改成「F 落地時帶」、模型標籤含 Opus。
