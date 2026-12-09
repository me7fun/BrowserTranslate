# imt-lite 網頁翻譯：逐節點退路的片段可以留空（frag）

## 現象（真機，en.wikipedia.org/wiki/Electric_car，腳本 0.15.8）
一段帶連結與引用編號的段落，標記翻譯兩次都不合格 → 腳本退到逐節點（每個文字節點各送一筆純文字）→ 伺服器回 502 `SCHEMA_MISMATCH`（log：`schemaWhy=empty,empty`，已重試一次）→ 腳本 `action: skip` → 整段維持英文。

## 根因
- 逐節點送出的片段裡有「The」這種在中文沒有對應字的虛詞。模型對它回空字串是對的。
- 伺服器 `makeWebpageValidator` 規定「原文不空、譯文就不能空」，一筆空就整批丟（8 筆裡 1 筆空 → 8 筆全失敗）。
- 就算模型硬回了字（「A」「該」），腳本照寫，畫面就出現殘留的「A 自行車煞車」「該款車」。
- 屬於類型 1（句子被行內元素切開）的退路；不是單一網站的問題，任何語序不同的語言組合、任何被粗體／連結切開的句子退到逐節點都會遇到。

## 目標
逐節點退路裡，段落直屬的短片段回空字串時整批不再失敗，其他片段照常寫入；回空的那個片段保留原文（首版不從畫面拿掉任何字：逐節點時模型看不到整句，分不出「A bicycle brake」的冠詞和「A blood type」的 A）。不可空的片段（連結、粗體裡的字、長句）規則不變。只支援 Claude 路徑；PLaMo 路徑行為不變。

## 設計

### 協定：item 多一個選填欄位 `frag: true`
- 意思：這一筆是從句子裡切出來的短片段，模型回空字串不算格式錯誤。**伺服器只負責「不因它整批失敗」；空字串要不要寫到畫面上由腳本決定（見腳本第 3 點）。**
- 只有純文字 item 能帶（有 `marks` 時帶 `frag` → 400）；值只能是 `true`。
- 舊伺服器不認得 `frag` 會直接忽略（`validateWebpageRequest` 只取認得的欄位），行為和現在一樣，不會 400。

### 伺服器（imt-lite/webpage.js、prompts/）
1. `validateWebpageRequest`：收 `frag`（只能 `true`、不能和 `marks` 併用），正規化後留在 item 上。
2. 提示詞：**不改 `webpage-v3`、不換 `PROMPT_VERSION`**（換了會讓全部網頁翻譯快取失效，含帶標記的）。比照帶標記的做法新增一份附加提示 `prompts/webpage-frag-v1.md`（常數 `FRAG_VERSION = 'webpage-frag-v1'`）：這一次呼叫要翻的 item 裡有任何一筆帶 `frag` 時，系統提示＝一般提示＋這份附加提示（同時有帶標記的 item 時三份都接）。沒有 `frag` 的呼叫，系統提示和現在逐字相同。
   - 附加提示內容：「帶 `"frag": true` 的是從一個句子裡切出來的短片段。譯文語言裡不需要對應的字時（冠詞、介系詞、連接詞），`text` 回空字串；需要時照常翻。不要回原文。」
   - 預熱池（claude-pool.js，依系統提示分組、最多 2 組）：帶 `frag` 的呼叫是第三種系統提示。要求：不佔用也不擠掉既有兩組，走「不用池子、現開行程」；實作前先讀 claude-pool.js 確認，做不到就把這次呼叫的 `pool` 參數拿掉。
3. 快取鍵 `paragraphKey` 與去重鍵 `baseUidOf`：帶 `frag` 的多一個欄位 `frag: FRAG_VERSION`；不帶的鍵和現在逐字相同（舊快取照用）。同樣的字「The」當按鈕文字（不可空）與當片段（可空）是兩筆，互不命中。
4. `dedupeItems`、`promptItemOf`、以及內部的 `promptItemsOf`（它從 entries 重新組只有 id、text、kind、keep 的物件，同時給 `buildWebpagePrompt` 和 `makeWebpageValidator` 用）：三處都保留 `frag`，提示裡的 item 才看得到 `"frag": true`、驗證器才知道哪筆可空。
5. `makeWebpageValidator`（只有 Claude 路徑用）：`items[i].frag` 為真時允許空字串；其餘照舊。補翻（marker repair）那一次的驗證器不受影響（帶標記的 item 不會有 `frag`）。
6. 快取讀寫：
   - `readCachedText` 現在用 `!isBlank(hit.data.text)` 把空字串當成沒命中 → 改成「`entry.frag` 為真時，字串（含空字串）都算命中；其餘照舊拒絕空白」。
   - 寫入（`cache.set` 兩處）與回應組裝：確認空字串不會被當成「沒結果」（用 `Map.has` 而不是真值判斷）；有就改。
7. PLaMo 路徑（`translateWebpagePlamo`，直接呼叫 `session.translate`、不經 `makeWebpageValidator`／`promptItemOf`，空譯文轉 fallback）：**這次不支援 `frag`**，行為維持現狀——帶 `frag` 的 item 照常送翻，回空就照舊 fallback（腳本保留原文）。鍵照樣帶 `frag` 欄位（避免和 Claude 路徑的空結果互相命中）。測試明列這個行為。
8. log：`網頁翻譯` 行多 `frags=N`（只記數量）。

### 腳本（imt-lite/userscript/translate.user.js）
1. 逐節點路徑 `formOf`：片段是「段落直屬、`webMayDrop` 為真、而且有字母」時帶 `frag: true`（和 `mustOf`／keep 同一個判斷的反面）。
2. `sendBatch`：它會重新組每筆請求物件（現在只複製 id、text、marks、keep、kind）→ 加上 `frag`（只在純文字 item、值為 true 時）。
3. `resultOf` 逐節點那一段：不改寫入規則——空的譯文照舊保留原文（帶不帶 `frag` 都一樣）。差別只在帶 `frag` 的空結果現在會從伺服器回來，同一段的其他片段因此能寫入。
4. 對照表鍵 `memoKey` 納入 `frag`。
5. 版本升一號（接在分批調整 0.15.10 之後 → 0.15.11）。

## 不做
- PLaMo 的 `frag` 支援。
- 逐節點批次失敗後的再拆批重試（不可空的片段回空仍會整批失敗）。先看上線後 `schemaWhy=empty` 還剩多少再決定。
- 標記路徑的格子位移偵測（另案，靠小批）。

## 測試
- 伺服器：以 `translateWebpage` 的整合測試攔截 `runClaude` 的**實際 prompt**（看得到 `"frag": true`），並呼叫它拿到的 `validate` 確認帶 `frag` 的空結果通過、不帶的不通過；`frag` 驗證（非 true、和 marks 併用 → 400）；帶 `frag` 的空譯文合格、不帶的仍不合格；鍵分開、不帶 `frag` 的鍵與改動前相同（用固定輸入比對雜湊）；空字串存得進、**第二次相同請求直接命中快取且不呼叫模型**；有 `frag` 時系統提示含附加提示、沒有時與改動前逐字相同；提示裡的 item 看得到 `frag`；PLaMo 路徑帶 `frag` 回空 → 照舊 fallback。
- 腳本：攔截 `sender.send` 的**實際 payload**，逐節點請求裡只有段落直屬的短虛詞帶 `frag`、帶標記與一般純文字的 item 沒有；帶 `frag` 的片段（The、Do not）模型回空 → 那個節點保留原文、同段其他片段照寫（`<p>Do not <a>delete files</a></p>`、`<p>A <a>blood type</a></p>` 各一例）；對照表不跨 `frag` 共用；送出的請求通過伺服器的 `validateWebpageRequest` 且 `frag` 原樣留著。
- 真機（類型 1、2 的代表頁）：維基 Bicycle_brake、Electric_car 首段與有引用編號的段落；log 沒有 `schemaWhy=empty` 造成的整段未翻；另看類型 3、4、5、7 各一頁確認沒被影響。

## 風險
- 畫面仍可能留一個沒翻的英文短詞（A、The、of the）：這是首版刻意的取捨，不會少字或反意。要拿掉冠詞得讓模型看得到整句（例如逐節點請求附上整句當上下文），另案。
- 另一個 session 同時在改分批（腳本的批次常數與分批函式）：本計畫只動 `sendBatch` 組請求物件的那幾行，後 commit 的一方 merge。

## 審查紀錄
- Codex 審計畫第 3 輪 needs-attention（只剩 1 條中等）：英文冠詞白名單分不出「A blood type」的 A → 採納，首版完全不丟字（拿掉 `webIsArticle` 與全空保護），只解決整批失敗。已達審計畫輪數上限，照此實作。
- Codex 審計畫第 2 輪 needs-attention，2 條全採納：`promptItemsOf` 也要傳 `frag`（列入修改＋整合測試看實際 prompt 與 validate）；可丟的範圍太寬會丟掉否定語意（改成伺服器只負責不整批失敗、腳本只對英文冠詞寫空，其餘保留原文，加 Do not 的測試）。
- Codex 審計畫第 1 輪 needs-attention，5 條全採納：PLaMo 不走共用驗證器（改成明列不支援）；`sendBatch` 會丟欄位（列入修改＋測實際 payload）；`readCachedText` 拒絕空字串（列入修改＋測第二次命中）；全空保護以段落為單位；提示詞版本只留一個方案（附加提示、不換版）。
