# imt-lite 網頁翻譯：一批裡翻好一段就先顯示一段（加速計畫項目 E）

> 由 Claude 依 `plans/imt-lite-speed.md` 項目 E（已經 Codex 審過的原則）與目前程式碼（main 915e368：預熱池、每批 8 段、標記補翻、keep、kind）細化。未用 Antigravity：需要對照的程式細節太多，草案工具看不到最新分支。

## 目標

號碼牌模式下，一批 8 段裡先翻好的段落先顯示，不等整批結束。實測（冷啟動、每段約 150 字、8 段一批）：第一段在 2.6–3.5 秒就完整，整批要 4.6–5.6 秒；每批第一段約早 2 秒出現，最後一段不變。快取命中的段落也一起提早顯示（現在要等同一批未命中的翻完才回）。

## 原則（沿用 imt-lite-speed.md 項目 E，不改）

- 只有號碼牌模式（同步送法一個請求只能回一次）。
- 部分結果是**暫時的**：不寫快取、不進腳本的對照表、段落不算完成；整批驗證通過才換成最終譯文。
- 部分結果帶「第幾次嘗試」；嘗試編號一變，新的嘗試寫到同一段才換掉，還沒寫到的留著上一次的（使用者選 A7 a）。最終失敗、取消、號碼牌最終過期（第一次不認得會重新交件，先顯示的留著；重交後仍不認得才算失敗）、換頁、還原：收回所有暫時顯示的段落。
- 部分進度存在**共用工作層、以段落身分（uid）為單位**，取件時替每個等待者對應回它自己的原始 id（去重、快取命中、不同順序的請求共用同一份工作都對得上）。

## 一、伺服器

### 1. `claude.js`：`runClaudeJsonFast` 多 `onText`／`onReset`
- 和 `runClaudeJsonStream` 同樣的語意：每個 `text_delta` 呼叫 `onText(本次嘗試累積的文字)`；第二次嘗試開始前呼叫 `onReset()`。丟例外不影響翻譯。
- 預熱池路徑：init 合格之前不呼叫 `onText`（隔離規則：合格的 init 出現前不發布任何部分結果）。文字輸入路徑本來就由啟動自檢涵蓋。
- 已經帶 `--include-partial-messages`，引數不變。

### 2. 新模組 `imt-lite/partial-json.js`：從還沒寫完的輸出裡挑出寫完的段落
- `extractItems(text)` → `[{ id, text }]`：只認 `"items"` 陣列裡**已經完整閉合**的物件（掃描時追蹤字串、跳脫、大括號深度；容許前面有 ```` ```json ```` 圍欄）。每個物件用 `JSON.parse` 解析，必須剛好是 `{ id: 字串, text: 字串 }`，否則停止（不猜）。
- 只回「從第一個開始連續、id 依序是 p0、p1…」的那一段前綴；遇到順序不對或形狀不對就停在那裡。之後整批驗證仍照 `makeWebpageValidator`，部分結果不取代它。
- 純函式，好測。

### 3. `webpage.js`：共用工作記部分進度
- `entry.partial = { attempt: 1, version: 0, texts: Map<uid, 譯文> }`；`entry.subscribers`：進度變了要叫醒的回呼。
- `runSharedJob` 給 `runClaude` 的 `onText`：用 `extractItems` 取已完成的段落，對應回 `todo[i]` 的 uid，**逐段過同一套單段檢查**才收進 `partial.texts`：
  - 原文有字、譯文是空白 → 不收（frag 段落之後由 frag 的規則決定，見「不做什麼」）。
  - 帶標記的段落：`marksOk` 不過 → 不收（之後可能補翻或回 fallback，那是最終結果的事）。
  - 只增不改：同一嘗試裡同一段已收過就不再改。
- `onReset`（重試）：`attempt += 1`、清空 `texts`、`version += 1`、叫醒。
- 標記補翻（第二次呼叫）不給部分結果：補翻的段落只等最終結果（避免兩個來源互蓋）。
- 共用工作開始時，快取命中的段落（translateWebpage 第一次讀快取命中的）不在共用工作裡，由每筆請求自己加在進度裡（見 4）。
- 結算（成功或失敗）後 `partial` 不再變；之後的取件照最終結果回。

### 4. `translateWebpage` 的回傳多 `progress()`／`onProgress(fn)`
- `progress()` → `{ attempt, version, items: [{ id, text }] }`：這一筆請求自己的原始 id，內容＝快取命中的段落（第一次讀快取就有，attempt 0 也算）＋共用工作 `partial.texts` 裡有的段落；同一段在請求裡出現多次就每個 id 都給。空白段落不給。
- `version` 由「快取命中數＋共用工作的 attempt／version」組成，只增不減。
- 全部命中（不建共用工作）時不需要進度：交件 100 毫秒內就回 done。
- `onProgress(fn)`：進度變了叫 `fn`（給號碼牌表叫醒取件）。
- 同步端點與字幕、圖片不受影響（它們不讀這兩個欄位）。

### 5. `tickets.js`＋`server.js` 取件
- 號碼牌記下 job 的 `progress`／`onProgress`（有才記；字幕、圖片沒有）。
- 每個等待中的取件記下自己的 `seen`。進度變了時**逐個取件判斷**：只叫醒「帶了 seen、而且這張號碼牌的進度版本 > 它的 seen」的取件；沒帶 seen 的舊取件、已經看過這個版本的取件都不叫醒（現有的 `wake(id)` 只在有結果時用，不拿來叫進度）。
- 取件請求多一個選填 `seen: { <ticket>: <version> }`（驗證：物件、鍵是號碼牌 id 格式、值是 0 以上整數、最多跟 tickets 一樣多）。帶了 `seen` 的取件，只要有一張「進度版本 > seen」也算「有結果」立刻回（`wait` 多一個條件；進度變了時 `wake`）。
- 回應：還在等的號碼牌，若有進度且版本 > seen，回 `{ ticket, status: 'pending', partial: { attempt, version, items } }`；沒帶 `seen` 的舊腳本拿到的回應和現在逐字相同（不帶 partial）。
- log 不印段落；取件 log 多 `partial=N`（有部分結果的號碼牌數）。

## 二、腳本（`translate.user.js`）

### 6. 傳輸層 `createTicketTransport`
- `send(body, { urgent, onProgress })`：記下每張號碼牌的 `seen` 版本；取件時一起送 `seen`。收到 `pending`＋`partial` → 版本較新才呼叫 `onProgress(partial)`，更新 seen。
- 字幕不傳 `onProgress`，取件內容不帶 `seen`，行為不變。

### 7. 網頁翻譯：暫時顯示與收回
- `sendBatch` 傳 `onProgress`：`partial.items` 依 id 對回 `rec.sent` 的段落（只處理 plain 與 marked；逐節點（nodes）的段落一段送多筆，等最終結果）。對每段：
  - 段落仍在這一批（`P.batch === rec`、`P.state === 'sending'`）、文字與節點和送出時相同（同 onBatchDone 的檢查）才套用。
  - 套用＝`applyTranslation(P, tr)` 之後把狀態改回 `'sending'`、`P.batch` 留著、記 `P.provisional = { rec, attempt }`；不進對照表、不延長連續翻譯、不算 written。
  - `attempt` 比這段記的新 → 換成新的；新的嘗試還沒寫到這段 → 上一次的留著（使用者選 A7 a：不閃回原文），這一批不是成功結束才收回。
- 收回＝把這段恢復成送出前的樣子（雙語：拿掉譯文元素；僅譯文：還原原文）。用現有的單段還原（`removeTr`／`restoreOwned` 一類），不寫新的還原邏輯；狀態維持 `'sending'`（還在等這一批）。
- `onBatchDone`：照現在的流程；暫時顯示的段落直接被最終譯文取代（`applyTranslation` 本來就會先拿掉舊的）。最終結果該段是 fallback、標記不合格、或 stale → 先收回暫時的，再照現有分支處理。
- **收回以請求為單位**：`P.provisional = { rec, attempt }`。這一筆請求（rec）只要不是成功結束——`onBatchFail` 的每一個分支（重試、退避、拆批、停止）、`failBatch`、mismatch——一進來就先收回所有 `provisional.rec === rec` 的段落，再走原本的分支。新的請求只認它自己 rec 的部分結果（伺服器的 attempt 每筆請求重新從 1 數，不能只比 attempt）。
- 換頁、還原（restore）、切換顯示方式：所有 `P.provisional` 先收回。
- 版本號照慣例遞增（和另一個對話協調）。

## 三、測試

- `partial-json`：完整物件、半個物件、字串裡有 `}`／`"`／跳脫、圍欄、順序錯、形狀錯、空輸入。
- `claude.test`：runClaudeJsonFast 的 onText／onReset（重試時 reset；預熱池路徑 init 前不呼叫）。
- `webpage.test`：部分進度（只收通過單段檢查的；帶標記的不合格不收；空白不收）；重試換 attempt 清空；快取命中先給；去重與兩筆不同順序請求共用工作時各自對應原始 id；中途加入共用工作拿到現有進度；部分結果不寫快取；結算後不再變。
- `tickets`／HTTP：帶 seen 的取件在進度變了時提早回、不帶 seen 的回應逐字不變；seen 驗證（400）；log 不含段落。
- 腳本：暫時顯示（雙語、僅譯文）→ 最終取代；attempt 變了收回；失敗收回（含逾時重試、INVALID_MODEL_JSON 拆批、退避，新請求不吃舊請求的部分結果）；換頁、還原收回；逐節點段落不暫時顯示；暫時的不進對照表。
- tickets：進度變了只叫醒帶 seen 且看過的版本較舊的取件；舊取件（沒帶 seen）照舊等到有結果或時間到。
- 真機（必做）：Edge 截圖逐張看（頁首、正文、頁尾、選單），量「第一段出現」時間；回報分開寫截圖看過的與只有程式驗的。

## 四、不做什麼

- 同步送法不做；字幕、圖片、反白不做。
- 標記補翻那一次不給部分結果。
- 逐節點（nodes）段落不暫時顯示。
- frag 段落（另一個對話正在做）：部分結果裡一律不收空譯文；frag 段落的空譯文只走最終結果。
- 不改輸出格式（維持 JSON，不改成 `[[p0]]` 行標記）、不換提示詞版本。

## 五、和另一個對話（imt-web2）的分工

- 我改：`claude.js`、新檔 `partial-json.js`、`webpage.js` 的 `runSharedJob`（onText／onReset 與 entry.partial）與 `translateWebpage` 回傳物件、`tickets.js`、`server.js` 取件、腳本的 `createTicketTransport` 與 `sendBatch`／`onBatchDone`／`failBatch` 裡收回暫時顯示的那幾處。
- 對方改：webpage.js 的驗證、身分、快取鍵、promptItemOf、validator、readCachedText（frag）；腳本的 formOf／resultOf／memoKey 與 iframe。動工前互相通知，以先 commit 的為準、後者合併時處理衝突。

## 審查紀錄

- Codex 審計畫（needs-attention，2 條全部採納）：腳本收回改成以請求為單位、涵蓋 onBatchFail 所有分支；號碼牌表的進度叫醒改成逐個取件判斷 seen。
