# imt-lite 網頁翻譯（Google 引擎）：單獨短字被當一般字翻掉

> Claude 撰寫（plan-architect 這次因為工作區同時有別的改動而不採用其輸出）。調查依據：`.claude/state/short-words.md`。

## 目標

Google 引擎翻網頁時，單獨的短字沒有上下文，常被當成一般字翻掉。實際看到（括號是伺服器快取裡對到的 kind）：「NASA」→「在」（heading／nav／沒帶 kind）、「Run ❯」→「跑步 ❯」（button）、「Premium」→「優質的」（nav）、「Bookmarks」→「歷史記錄」。

這次修兩類：

1. **對照表認得帶箭頭的介面字**，並補三個字（Run、Bookmarks、Premium）。
2. **全大寫的單字原樣回傳**（NASA 這類縮寫、機構名）。

只動伺服器（`imt-lite/ui-words.js`、`imt-lite/webpage.js` 與測試）。腳本不動、不升版本號。伺服器要重啟才會載入新的表。

## 安全方向與已知不處理（規則式判斷，照 docs/knowledge/pitfalls/heuristic-rules-under-adversarial-review.md）

**安全方向：寧可不翻（留原文），不要翻錯。** 名稱翻錯資訊就沒了（NASA→在）；英文短字沒翻，讀者還看得懂。和現有「專有名稱回原文」、`movedOnly` 回原文一致。這句話要寫進兩個新函式的註解。

已知不處理——**往危險方向錯（照樣翻錯，和修改前一樣）**：
- 小寫或首字大寫的人名、品牌、產品名（jawed、Grok、Notion），除非在名稱集裡。
- 多字名稱（Elon Musk）、句子裡的專名與術語（state→州）。
- 帶數字或符號的大寫字（AT&T、COVID-19、F1、3D）。
- 單一字母（X）、超過 10 個字母的全大寫字。
- 不在表裡的介面字；heading 或沒帶 kind 的介面字（表不套）。
- 帶 units／marks／frag 的段落（兩條規則都不套）。
- 目標語言不是 zh-TW（兩條規則都不套）。
- 箭頭在中間的字串（Home > Docs）、頭尾是箭頭以外的符號（Save:、More...、More…、+ Add）。

已知不處理——**往安全方向錯（該翻沒翻，是這次新增的行為）**：
- 網頁原始碼本來就寫成全大寫的一般字：SALE、NEWS、ABOUT、SHOP、NOTE、WARNING、OK、YES、NO、NEW 等留英文不翻。（CSS `text-transform:uppercase` 做出來的大寫不受影響：腳本送的是原始碼的字。）
- heading 或沒帶 kind 時的 HOME、MENU、FAQ（表只套 nav／button／label）留英文。
- Premium 進名稱集後，定價頁的方案名「Premium」留英文。

審查請只報：清單以外的錯誤，或比修改前更差（原本翻對、現在翻錯；不是「原本翻了、現在留英文」）的情況。

## 涉及檔案

- `imt-lite/ui-words.js`
- `imt-lite/webpage.js`（`translateWebpageGoogle` 查表那一段與兩行摘要紀錄）
- `imt-lite/test/ui-words.test.js`
- `imt-lite/test/webpage-google.test.js`
- `plans/imt-lite-ui-words.md`（補一句：不收清單裡的 run 改成「只在 button 收」，連到本計畫；其餘不動）

## 步驟

### 1. `imt-lite/ui-words.js`：箭頭剝除、限定 kind 的字、加字

現況（已讀碼確認）：`lookupUiWord(text, kind, targetLang)` 只在 zh-TW、kind 是 nav／button／label 時查；`normalizeUiWord` 只做 NFKC、去頭尾空白、壓連續空白、轉小寫；名稱集 `UI_NAMES_EXACT`（LINE，區分大小寫）與 `UI_NAMES`（5 個，小寫鍵）命中時回 `keepText(text)`（原文只去頭尾空白、壓連續空白）；一般表 `UI_WORDS` 95 筆。

改動：

1. 新增箭頭字元集與拆解函式（匯出給測試）：
   - `UI_ARROWS`＝`❯ ❮ › ‹ » « → ← ▶ ◀ ▸ ◂ ➜ ➔ ⟩ ⟨ > <`（最後兩個是 ASCII）。不含 `: . … + × - | / ·` 等其他符號。
   - `splitUiArrows(s)`：輸入是已經 `keepText` 過的字串。回 `{ lead, core, trail }`：`lead`＝開頭連續的「箭頭或空白」，`trail`＝結尾連續的「箭頭或空白」，`core`＝中間。`lead`、`trail` 原樣保留（含空白）。`core` 是空字串（整段只有箭頭與空白）時回 null。`lead` 與 `trail` 都是空字串時也回 null（沒有箭頭，不用走這條路）。
2. 新增限定 kind 的表（凍結、無原型）：`UI_WORDS_BY_KIND = { button: { run: '執行' } }`。只在該 kind 才命中；`run` 不進一般表（nav 的 Run 可能是運動分類）。
3. 加字：`EN_WORDS` 加 `bookmarks: '書籤'`；`UI_NAMES` 加 `'premium'`。
4. `lookupUiWord` 的流程改成：
   1. 條件檢查照舊（zh-TW、kind 在集合裡、是字串、正規化後非空）。
   2. **先照現在的方式查整段**（名稱集 → 一般表 → 新增：`UI_WORDS_BY_KIND[kind]`）。命中就回，結果和修改前逐字相同（限定 kind 的表是新增的命中）。
   3. 沒命中 → `splitUiArrows(keepText(text))`；回 null 就回 null。
   4. 用 `core` 再查一次（同樣的順序：`UI_NAMES_EXACT` 比 NFKC 後的 `core`、`UI_NAMES`／`UI_WORDS`／`UI_WORDS_BY_KIND[kind]` 比 NFKC＋小寫的 `core`）。命中：名稱 → 回 `keepText(text)`（整段原文）；譯名 → 回 `lead + 譯文 + trail`。沒命中回 null。
5. 檔頭註解補：箭頭規則、限定 kind 的表、安全方向一句。匯出新增的 `UI_ARROWS`、`splitUiArrows`、`UI_WORDS_BY_KIND`。

不做：部分字串替換、正規式模糊比對、剝箭頭以外的符號（`plans/imt-lite-ui-words.md` 的「不做什麼」維持）。

### 2. `imt-lite/ui-words.js`：全大寫單字判斷

新增並匯出 `keepCapsWord(text, targetLang)`：
- `targetLang !== 'zh-TW'` 或不是字串 → null。
- `text.normalize('NFKC').trim()` 符合 `/^[A-Z]{2,10}$/` → 回 `keepText(text)`（原文，不改全形半形）；否則 null。
- 註解寫明：安全方向（寧可不翻）、已知會把原始碼本來就大寫的一般字（SALE、NEWS、OK…）留英文、帶數字符號與單一字母不管。

評估過的問題：
- **要不要排除常見的全大寫一般字**：不排除。排除清單本身就是另一張要維護的表，而且照安全方向，SALE／NEWS 留英文可以接受。
- **長度上限 10**：涵蓋 NASA、UNESCO、JAVASCRIPT 這類；更長的全大寫字多半是標語或標題，交給 Google。
- **其他目標語言**：不套。對照表只有 zh-TW，其他語言沒有「查表優先」保護，HOME／MENU 會從「翻對」變成「不翻」。

### 3. `imt-lite/webpage.js`：在查表之後、讀快取之前套用

現況（約 1320–1328 行）：對每個不重複的文字 `u`，`!e.units && !e.marks && e.frag !== true` 時 `lookupUiWord(e.text, e.kind, req.targetLang)`，命中放進 `uiFixed`；`ui = uiFixed.size`；`cacheTexts` 是沒命中的；`translations = new Map(uiFixed)`（約 1350）。摘要行在約 1540（成功）與 1546（失敗）帶 `ui=N`。

改動：
- 同一個迴圈裡，`lookupUiWord` 回 null 而且同樣是純文字段時，再呼叫 `keepCapsWord(e.text, req.targetLang)`；命中也放進 `uiFixed`（值是原文），另外計數 `caps`。`ui` 維持只算對照表命中的筆數（`ui = uiFixed.size - caps`），不改既有欄位的意義。
- 兩行摘要紀錄在 `ui=N` 後面加 `caps=N`（`caps` 是 0 時不印，和 `ui` 同樣寫法）。
- 命中的不讀快取、不送 Google、不寫快取（沿用 `uiFixed` 既有路徑）——快取裡「NASA→在」的舊譯因此不再被讀到。
- 讀快取那段附近的註解補一句「全大寫單字也在這之前攔下」。
- 只改 Google 路徑；Claude、PLaMo 路徑不 require、不呼叫這兩個函式。

同一段文字用不同 kind 送來（`texts` 的去重鍵是否含 kind）要照現有 `lookupUiWord` 的做法處理，實作時讀清楚 `e`、`u` 的對應再接，不要改去重方式。

### 4. 測試

`imt-lite/test/ui-words.test.js`：
- `splitUiArrows`：`'Run ❯'`→`{lead:'', core:'Run', trail:' ❯'}`；`'‹ Back'`；`'» More «'`；只有箭頭 → null；沒有箭頭 → null；中間有箭頭（`'Home > Docs'`）→ 頭尾都空 → null。
- 箭頭查表：`('Run ❯','button')`→`'執行 ❯'`；`('Run ❯','nav')`→null；`('Run','button')`→`'執行'`；`('Run','nav')`、`('Run','label')`→null；`('Home ›','nav')`→`'首頁 ›'`；`('YouTube ›','nav')`→`'YouTube ›'`（名稱回整段原文）；`('LINE →','nav')`→原文、`('Line →','nav')`→null。
- 照舊回 null：`'Save:'`、`'More...'`、`'More…'`、`'Learn more ›'`（核心詞不在表）、`'❯'`。
- 加字：`('Bookmarks','nav')`→`'書籤'`；`('Premium','nav')`→`'Premium'`；`('premium','nav')`→`'premium'`。
- 更新筆數斷言（英文 63、合計 96、名稱 1＋6）並新增 `UI_WORDS_BY_KIND` 的斷言。
- `keepCapsWord`：`'NASA'`、`' NASA '`、全形 `'ＮＡＳＡ'`（回原文）、`'OK'`、10 個字母 → 回原文；`'Nasa'`、`'nasa'`、`'N'`、11 個字母、`'AT&T'`、`'COVID-19'`、`'F1'`、`'NASA is here'`、`'NASA TV'`、空字串、非字串、目標語言 `'ja'`／`'zh-CN'` → null。
- 既有測試全部照舊通過（整段命中的結果不變）。

`imt-lite/test/webpage-google.test.js`（接在對照表相關測試後面，約 689–778 行那一組）：
- 一批裡有 `NASA`（heading）、`NASA`（nav）、`NASA`（沒帶 kind）：都回原文、不送 Google（假 Google 沒收到這些字）、摘要行有 `caps=`，欄位順序 `… ui=N caps=N …`。
- 快取裡預先放「NASA→在」：結果仍是 `NASA`，快取檔沒被讀成結果、也沒被改寫。
- 查表優先：`HOME`（nav）→「首頁」算在 `ui`；`HOME`（沒帶 kind）→ `HOME` 算在 `caps`。
- 不套用：`'NASA is here'`、`'Nasa'`、帶 units／marks／frag 的 `NASA`、目標語言 `ja` → 照舊送 Google。
- `Run ❯`（button）→「執行 ❯」、`Premium`（nav）→ `Premium`，都不送 Google；快取裡的「跑步 ❯」「優質的」不被讀到。
- Claude（haiku）與 PLaMo 路徑收到 `NASA` 照舊送模型（規則只在 Google 路徑）。

### 5. 新舊差異驗收（實作者做，結果寫進回報）

寫一支暫時的腳本（放 scratchpad，不進 repo）：把 `imt-lite/cache` 裡 Google 網頁翻譯快取的「原文＋kind」（只取純文字段）拿出來，各跑一次修改前（`git stash` 不可用——改用 `git show HEAD:imt-lite/ui-words.js` 存到暫存檔再 require）與修改後的判斷，列出「結果不同」的全部項目：應該只有 (1) 帶箭頭而核心詞在表裡的、(2) Bookmarks／Premium／button 的 Run、(3) 全大寫 2–10 字母的單字。逐筆看有沒有清單以外的。不印通行碼、金鑰；只印原文、kind、舊結果、新結果。

## 測試方式

在 `imt-lite/` 下：
1. `node --test test/ui-words.test.js test/webpage-google.test.js`
2. `npm test` 全過（改動前基準：main 上 2363 項；工作區另有影片字幕的改動在進行，以實作當下的基準為準）。
3. 真機（Claude 在使用者的 Edge 截圖看，Google 引擎）：重啟伺服器後，X 個人頁的顯示名 NASA 不再變「在」；w3schools 的「Run ❯」是「執行 ❯」；X 側欄 Premium 留英文；同頁其他導覽字（Home、Explore…）照舊；隨機一個日本購物站的全大寫選單（確認留英文、版面正常）。

## 不做什麼

- 不動腳本、不升腳本版本號。
- 不在腳本端辨認帳號名節點（等於按網站寫選擇器，違反「按類型修、不按網站修」；X、YouTube 又只跑安裝版）。
- 不換端點、不把短字拼進句子帶上下文送。
- 不清快取、不改快取鍵。
- 不處理 jawed、Grok 這類小寫或首字大寫的名字（已知不處理）；名稱集只收「在實際網頁上看到被翻錯、而且是產品或服務名」的字，這次只加 Premium。

## 風險與未知

- 全大寫規則會讓一些本來翻對的全大寫一般字留英文（已列在安全方向那組）。真機看日本網站的英文選單時留意觀感。
- 「Bookmarks→歷史記錄」在快取裡查不到對應的請求，原因未確認；加進表後只在 nav／button／label 生效。
- 已經開著的分頁要重新整理才會拿到新結果（腳本每頁有一份原文→譯文的記憶）。

## 計畫審查紀錄
- Codex plan-review：approve，0 條。
