# imt-lite 影片字幕「首幾句搶先翻譯」實作計畫（imt-lite-subtitle-first-lines）

> Antigravity CLI 規劃草案（codex-dispatch plan-architect）。conversation：6ed675cc-0747-46c5-9601-6d263b4e3d60；產出：2026-12-10T15:31:59.701Z；耗時 355s。
> 草案由 Antigravity 產出；Claude 修訂：①觸發判斷從 `ensureTranslating` 搬進 `sendChunk`（拿掉 `firstLinesChunk`），「用掉一次」改成小段實際送出才算——第一段命中快取、或第一次啟動時還在廣告中，之後第一次送出目前段且未命中時仍可觸發一次；②行號是 0.15.42 的位置，實作時一律用函式名找；③補「先命中快取、跳轉後才觸發」的測試。
> 需求：imt-lite 影片字幕翻譯（Prime Video 雙語字幕）：縮短「第一句譯文」的等待。寫一份計畫（檔名 imt-lite-subtitle-first-lines.md）。只動腳本 imt-lite/userscript/translate.user.js 的影片字幕排程與對應測試；伺服器不動。 背景（使用者的真機紀錄＋量測，都已確認）： - 片頭廣告結束後播放器才下載字幕；腳本一拿到字幕…

## 目標

縮短 Prime Video 雙語字幕開播（包含片頭廣告結束後剛下載字幕、以及一般開播／續看）時「第一句譯文出現」的等待時間：在號碼牌模式下，當目前播放位置的完整段（30 句）交件收到 HTTP 202（未命中快取）時，立即額外送出一個從目前播放位置起算、最多 6 句的 `urgent` 小段，讓開頭幾句譯文約 5.5 秒先顯示（相較原本 10.2–11.6 秒），同時**完全不改變既有切段邊界、快取鍵、伺服器程式與載入器外殼區段**。

核心設計決策：
1. **只在號碼牌模式啟用，同步模式不做**：號碼牌模式靠 `POST /translate/subtitles/submit` 的回應狀態（202 vs 200）精準區分未命中與命中快取；同步模式（`POST /translate/subtitles`）沒有中繼狀態，若靠計時器猜測會誤射快取請求且缺乏 `urgent` 優先權，維持原狀最乾淨安全。
2. **不看伺服器的 `concurrency`**：伺服器佇列（`imt-lite/queue.js` 的 `_pump`）對 `urgent` 工作的啟動條件是 `active < maxConcurrency + 1`——`urgent` 小段用的是臨時多出來的那一個名額，`concurrency = 1` 時也會和完整段並行，而且不佔一般段的名額（不延後其他段）。
3. **不覆蓋小段已填好的句子**：完整段回來寫入 `S.translations` 時，跳過已由小段填入的 cue id（避免畫面上正在顯示的譯文閃爍換字）；若完整段反而先回來，立刻作廢在途小段且小段絕不覆蓋完整段。完整段結果仍由伺服器以原本 30 句邊界寫入快取，下次重看直接 200 命中。
4. **每個工作階段（session）最多送一次小段**：小段實際送出才算用掉（`firstLinesArmed` 變 `false`）。還沒用掉時，每次送出「目前播放位置所在的那一段」（第一次啟動、跳轉、重試都算）且不在廣告中，都掛上觸發條件；該段回 200（命中快取）就不送、也不算用掉。用掉之後，同一個工作階段不論怎麼跳轉都不再送，連續拖曳進度條最多只多花一筆小段。
5. **解決 `userscript-browser.test.js` 512 KB 舊載入器測試的長期脆弱性**：將該測試模擬的「已存舊覆蓋版（0.11.4）」改為最小合法覆蓋版存根（約數百 bytes），取代每次靠正規表示式硬縮整份 `translate.user.js` 的做法，保護語意完全等價且日後不再因腳本增長爆掉。

## 涉及檔案

- `imt-lite/userscript/translate.user.js`
  - 純邏輯段：新增小段切分純函式與常數、`createTicketTransport` 支援 `onPending` 回呼、匯出到 `pure`。
  - 瀏覽器段（`startPrimeVideo`）：工作階段狀態、觸發邏輯、小段送出／寫入／不覆蓋／靜默失敗／作廢、`first-lines-*` 診斷事件。
  - 版本號：`@version`（L4）與 `VERSION`（L27）由 `0.15.43` 升至 `0.15.44`。
- `imt-lite/test/userscript-schedule.test.js`
  - 補小段切分純函式與 `context` 組裝的單元測試。
- `imt-lite/test/userscript-transport.test.js`
  - 補 `createTicketTransport` 的 `onPending`（202 觸發、200／404／錯誤不觸發、重交件不重複觸發、`urgent` 插隊）單元測試。
- `imt-lite/test/userscript-browser.test.js`
  - 調整既有號碼牌整合測試（L3680–3952）以相容開播 202 時多送的一筆 6 句小段。
  - 新增首幾句小段的完整整合測試（快取命中、202 觸發、先回先顯示與不覆蓋、完整段先回作廢、失敗／逾時靜默、seek／換片／對齊偏移作廢、同步模式、`concurrency=1`、晚到的 202、並行名額）。
  - 改寫舊載入器 512 KB 測試（L3406–3435）的 `small` 產生方式。
  - 更新內建版斷言（L462）與所有比內建版新的樣本版本號（L3054–3651：`0.15.44`/`0.15.45`/`0.15.46` → `0.15.45`/`0.15.46`/`0.15.47`）。
- `imt-lite/test/userscript-static.test.js`
  - 更新三處版本斷言（L87、L235、L236），並確認新匯出與新 `diag('first-lines-*', ...)` 通過靜態守衛。
- `imt-lite/test/userscript-plamo.test.js`
  - 更新 `us.VERSION` 斷言（L67：`0.15.43` → `0.15.44`）。
- `imt-lite/test/userscript-live.test.js`
  - 更新 `us.VERSION` 斷言（L2037：`0.15.43` → `0.15.44`）。
- `imt-lite/test/userscript-webpage-browser.test.js`
  - 將所有比內建版新的樣本版本號順移一號（L848–866、L6462 `SNIPPET_VERSION`、L8782、L8900–9179：`0.15.44`/`0.15.45` → `0.15.45`/`0.15.46`）。

（`imt-lite/test/userscript-loader-thin.test.js` 動態讀取 `us.VERSION` 且本次不碰 `[shell-begin]`…`[shell-end]` 區段，無需修改。）

## 步驟

### 1. 純邏輯段：新增小段切分函式與常數（`imt-lite/userscript/translate.user.js`）

1. 在 `CHUNK_MAX_CUES = 30`（約 L757）附近新增常數：
   - `const FIRST_LINES_MAX_CUES = 6;`
   - `const FIRST_LINES_TIMEOUT_MS = 60 * 1000;`（小段獨立總期限，避免異常卡住無用號碼牌；遠大於實測 5.5 秒且不依賴 10 分鐘 `TRANSLATE_TIMEOUT_MS`）。
2. 在 `chunkIndexAt`（約 L818）之後新增純函式 `buildFirstLinesChunk(cues, chunk, tMs, maxCues)`，**不修改 `chunkCues` 本身與輸入陣列**：
   - 確認 `chunk && Array.isArray(chunk.cues)`，且 `chunk.cues.length > limit`（預設 `limit = FIRST_LINES_MAX_CUES`）；若整段本來就 `<= limit` 句，直接回 `null`（完整段已夠小，不重複送）。
   - 以 `cues`（`parseTtml` 產出的含 `begin`/`end` 清單）建立 `id -> end` 查詢（或依序掃描），找出 `chunk.cues` 中第一個 `end > tMs` 的位置 `startIdx`（若 `tMs` 非有限數則取 `0`；若段內所有句都 `end <= tMs` 則回 `null`）。
   - 取 `slice = chunk.cues.slice(startIdx, startIdx + limit)`；若 `slice.length === 0`（或與整段完全相同）回 `null`。
   - 組裝與 `chunkCues` 規則完全一致的 `context`：將 `(chunk.context || []).map((c) => c.text)` 接上 `chunk.cues.slice(0, startIdx).map((c) => c.text)`，傳入既有 `buildContext(...)`（自動截成最近最多 5 句且合計 `<= 1000` 字元）。
   - 回傳 `{ index: chunk.index, startOffset: startIdx, cues: slice, context }`（形狀與 `chunkBody` 相容）。
3. 將 `FIRST_LINES_MAX_CUES`、`FIRST_LINES_TIMEOUT_MS`、`buildFirstLinesChunk` 匯出到 `pure`（約 L5078 附近）。

### 2. 純邏輯段：`createTicketTransport` 支援 `onPending` 回呼（`imt-lite/userscript/translate.user.js`）

1. 在 `createTicketTransport` 的 `send(body, opts)`（約 L1485）於 `job` 物件新增：
   - `onPending: opts && typeof opts.onPending === 'function' ? opts.onPending : null`
   - `pendingNotified: false`
2. 在 `sendSubmit` 處理 HTTP 202（約 L1382–1391）將 `job` 設為 `held` 並放入 `held.set(json.ticket, job)` 之後、回傳前加入：
   ```js
   if (job.onPending && !job.pendingNotified) {
     job.pendingNotified = true;
     try { job.onPending(); } catch (_) { /* 不影響傳輸 */ }
   }
   ```
3. 關鍵效果：
   - 200（命中快取）、404（不支援）、錯誤、或交件前已 `abort`（`job.settled`）都不會觸發 `onPending`。
   - `unknown` 自動重交件再次拿到 202 時因 `pendingNotified === true` 不重複觸發。
   - `onPending` 在 `dispatch` 呼叫下一次 `pump()` **之前**同步執行；在回呼內呼叫 `transport.send(smallBody, { urgent: true })` 時，`enqueue` 會把小段排在待發的非 `urgent` 完整段（段 1、2、3）之前，緊接在完整段 0 之後第二筆送出，絕不延後完整段 0。

### 3. 瀏覽器段：`startPrimeVideo` 接入小段排程、不覆蓋、靜默失敗與作廢（`imt-lite/userscript/translate.user.js`）

1. **工作階段狀態（`newSessionState(gen)`）** 新增三個欄位：
   - `firstLinesArmed: true`（本工作階段還沒送過小段）
   - `firstLinesReq: null`（在途小段控制柄 `{ dead, ctrl, chunk, t1 }`）
   - `firstLinesIds: new Set()`（已由小段填入的 cue id，完整段回來時不覆蓋）
2. **觸發點（只改 `sendChunk` 的號碼牌分支；`ensureTranslating`、`sendChunkSync` 不動）**：
   - 進 `sendChunk(chunk, gen, opts)` 後、`transport.send` 之前算：
     ```js
     const wantFirstLines = S.gen === gen && S.firstLinesArmed && !S.firstLinesReq && !adOn
       && chunk.cues.length > FIRST_LINES_MAX_CUES && chunk.index === currentChunk();
     ```
   - `transport.send(body, { urgent: !!(opts && opts.urgent), onPending })`，其中：
     ```js
     onPending: wantFirstLines ? guard(() => {
       // 收到 202 的當下再確認一次：跳轉後被排程器留下的在途段晚到 202 時，它已經不是目前段
       if (!dead && S.gen === gen && S.firstLinesArmed && !adOn && chunk.index === currentChunk()) sendFirstLines(chunk, gen);
     }, 'first-lines') : undefined,
     ```
   - `firstLinesArmed` 只在 `sendFirstLines` 真的送出小段時才設成 `false`（見下）。該段回 200、404、錯誤時 `onPending` 不會被呼叫；回 202 時已經不是目前段也不送。兩種情況機會都保留給之後的目前段。
3. **小段送出與回應處理（`sendFirstLines(chunk, gen)`，新增於 `sendChunk` 附近）**：
   - 若 `S.gen !== gen || life.isDead() || !S.firstLinesArmed || S.firstLinesReq || S.doneChunks.has(chunk.index) || transport.supported() === false` 直接返回。
   - 呼叫 `const small = buildFirstLinesChunk(S.cues, chunk, mediaTimeMs());`；若 `!small` 直接返回（不算用掉）。確定要送之後才 `S.firstLinesArmed = false;`。
   - 用現有 `chunkBody(small)` 組請求體（自動帶同一份 `S.title`、`S.glossary`、`view.targetLang` 與小段自己的 `context`）。
   - 記下 `sess = S`、`t1 = performance.now()`，建立 `req = { dead: false, ctrl: null, chunk: small.index, t1 }` 存入 `sess.firstLinesReq = req`。
   - 記診斷：`diag('first-lines-send', { gen, chunk: small.index, offset: small.startOffset, cues: small.cues.length, context: small.context.length })`。
   - 以 `transport.send(body, { urgent: true, deadlineMs: FIRST_LINES_TIMEOUT_MS })` 送出並存到 `req.ctrl`（不經過 `createScheduler`，不佔 `maxInFlight`，不呼叫 `onSchedStatus`）。
   - 成功回呼（`guard(..., 'first-lines-done')`）：
     - 若 `req.dead || S !== sess || S.gen !== gen` 直接忽略。
     - 清 `sess.firstLinesReq = null`，用既有 `matchTranslated(small, res)` 驗證逐句對應。
     - 驗證通過：逐句寫入 `if (!sess.translations.has(c.id)) { sess.translations.set(c.id, c.text); sess.firstLinesIds.add(c.id); applied++; }`（不覆蓋已存在的完整段譯文，也不加入 `S.doneChunks`）。
     - 記診斷 `diag('first-lines-done', { gen, chunk: small.index, cues: small.cues.length, applied, ms, ok: !!cues, status: 200, failure: cues ? null : 'schema', code: cues ? null : 'SCHEMA_MISMATCH', xCache: res.cached ? 'HIT' : 'MISS' })`。
     - 若 `applied > 0` 呼叫 `refresh()` 立即重畫雙語字幕。
   - 失敗回呼（`guard(..., 'first-lines-fail')`）：
     - 若 `req.dead || S !== sess || S.gen !== gen` 直接忽略。
     - 清 `sess.firstLinesReq = null`。
     - 靜默放棄：**不動 `S.schedStatus`、`authKeyHash`、toast、`healthPoll`、`authWatch`**；非 `abort` 時記一筆 `diag('first-lines-done', { gen, chunk: small.index, cues: small.cues.length, applied: 0, ms, ok: false, status, failure, code, xCache: null })`。
4. **完整段不覆蓋與先回作廢（`onChunkDone(i, r)`，約 L7073）**：
   - `if (r.ok)` 時：
     - 寫入譯文改為 `for (const c of r.cues) if (!S.firstLinesIds.has(c.id)) S.translations.set(c.id, c.text);`。
     - 若 `S.firstLinesReq && S.firstLinesReq.chunk === i`，呼叫 `abortFirstLines(S, 'chunk-done')`。
5. **作廢共用函式 `abortFirstLines(sess, why)`（比照 `abortGlossary`，約 L6872）**：
   - 若 `!sess || !sess.firstLinesReq` 回 `false`。
   - 先 `const req = sess.firstLinesReq; sess.firstLinesReq = null; req.dead = true;` 再 `try { if (req.ctrl && typeof req.ctrl.abort === 'function') req.ctrl.abort(); } catch (_) {}`。
   - 記診斷 `diag('first-lines-abort', { gen: sess.gen, chunk: req.chunk, why, ms: Math.round(performance.now() - req.t1) })`。
   - 接入全部 6 處作廢時機：
     1. `newGeneration(reason)`（約 L6612）：`abortFirstLines(old, reason)`（換片 `emptied`、`video-replaced`、換軌 `new-track`）。
     2. `stopTranslating(reason)`（約 L6913）：`abortFirstLines(S, reason)`（`player-closed`、`user-off`）。
     3. `onSeeked()`（約 L7407）：`abortFirstLines(S, 'seek')`。
     4. `recheckChunk(before)`（約 L6804）：`if (now !== before) { abortFirstLines(S, 'recheck'); S.scheduler.seek(now); }`。
     5. `onChunkDone(i, r)`（約 L7073）：完整段先回時 `abortFirstLines(S, 'chunk-done')`。
     6. `onTeardown(reason)`（約 L8075）：於 `transport.reset()` 前呼叫 `abortFirstLines(S, 'teardown')`。
6. **確認靜態規則合規**：
   - 所有新增 `diag('first-lines-*', ...)` 只記數字、狀態碼、布林與原因鍵，不出現 `token`/`credential`/`glossary`/`speakers`/`entries` 或任何字幕原文／譯文／號碼牌。
   - 不觸碰任何 `[shell-begin]`…`[shell-end]` 區段（L4802–5036、L5539–6089、L16640–16651）。

### 4. 改寫舊載入器 512 KB 上限測試為長期穩定版本（`imt-lite/test/userscript-browser.test.js`）

1. 檢視 `L3406–3435`（`m8-youtube 修訂1 舊載入器（上限 512 KB…）`）：
   - **原本在保護什麼**：已安裝舊外殼（`LOADER_MAX_CODE_BYTES = 512 * 1024`）的使用者向伺服器查更新收到超過 512 KB 的新版（`big`）時，必須拒收 `too-large`、不報錯、保留原本已存的舊覆蓋版（`0.11.4`）或續跑安裝版（`0.11.3`），下一次啟動也維持一致。
   - **為何會爆**：原本的 `small`（`0.11.4`）把不斷長大的整份 `translate.user.js` 用正規表示式刪註解與空白硬塞進 512 KB，餘裕只剩約 900 bytes，實際上該測試並不需要 `small` 包含全部最新功能。
2. **長期做法**：將 `L3414–3415` 的 `small` 改為最小合法覆蓋版存根（約 300 bytes，同時帶有 `@version 0.11.4` 標頭、呼叫 `__IMT_LOADER__.bootOk('0.11.4')` 並輸出 `script-start` 診斷），其餘對真實舊外殼 `old`（`LOADER_MAX_CODE_BYTES = 512 * 1024`）與超過 512 KB 的真實新版 `big` 的全部斷言（`too-large`、不覆寫 `loader.override`、無 `loader-fallback`/`startup-error`、兩次啟動各跑 `0.11.4`／`0.11.3`、`noLeak`）維持一字不改：
   ```js
   const small = [
     '// ==UserScript==',
     '// @name         imt-lite',
     '// @version      0.11.4',
     '// ==/UserScript==',
     "'use strict';",
     "console.info('[imt-lite:diag]', 0, 'script-start', JSON.stringify({ page: 'primevideo', version: '0.11.4' }));",
     "if (typeof __IMT_LOADER__ !== 'undefined' && __IMT_LOADER__) __IMT_LOADER__.bootOk('0.11.4');",
   ].join('\n');
   ```
   （註：不採用 `imt-lite/test-fixtures/translate-0.15.18.user.js`，因為該檔大小（未驗證）屬 0.15 時期且另建 0.11.x 快照會平白增加 ~450 KB 測試檔。）

### 5. 補齊單元與整合測試（`userscript-schedule`／`userscript-transport`／`userscript-browser`）

1. **`imt-lite/test/userscript-schedule.test.js`**：新增 `buildFirstLinesChunk` 測試，覆蓋：從段首與段中 `tMs` 切最多 6 句、不超出段尾、段長 `<= 6` 回 `null`、超過段尾回 `null`、`context` 與 `chunkCues` 規則一致（跨前段＋本段前幾句，上限 5 句／1000 字元）、不改動原始 `chunks`。
2. **`imt-lite/test/userscript-transport.test.js`**：新增 `onPending` 測試，覆蓋：202 觸發一次、200／404／錯誤／已 abort 不觸發、`unknown` 重交件不重複觸發、`onPending` 同步送出 `urgent: true` 插在待發非 urgent 交件之前、`onPending` 丟例外不影響原號碼牌。
3. **`imt-lite/test/userscript-browser.test.js`**：
   - 更新既有號碼牌測試（L3680、L3723、L3787、L3810、L3894、L3912）的請求次數／`submits()`／`pendingTickets()`／`maxTickets` 斷言，區分完整段與開播 202 觸發的 6 句小段，並保留原測試所有核心不變量（如第二次看快取命中不發取件也不送小段）。
   - 新增首幾句小段整合測試，逐一涵蓋需求第 7 點全部 8 項情境（見「測試方式」）。

### 6. 腳本升版號（`0.15.43` → `0.15.44`）與版本斷言同步

1. `imt-lite/userscript/translate.user.js`：L4 `@version` 與 L27 `VERSION` 改為 `0.15.44`（確認檔案維持 LF 換行，無 CR）。
2. 更新測試版本斷言與樣本版本號（順移時先改較大版本號再改較小版本號，避免誤替換）：
   - `imt-lite/test/userscript-static.test.js`：L87（`0.15.44`）、L235（`/0\.15\.44\b/g`）、L236（`/0\.15\.43\b/g`）。
   - `imt-lite/test/userscript-plamo.test.js`：L67（`0.15.44`）。
   - `imt-lite/test/userscript-live.test.js`：L2037（`0.15.44`）。
   - `imt-lite/test/userscript-browser.test.js`：L462（`0.15.44`）；L3054–3651 的 `0.15.46` → `0.15.47`、`0.15.45` → `0.15.46`、`0.15.44` → `0.15.45`。
   - `imt-lite/test/userscript-webpage-browser.test.js`：L848–866、L6462（`SNIPPET_VERSION`）、L8782、L8900–9179 的 `0.15.45` → `0.15.46`、`0.15.44` → `0.15.45`。
3. 確認 `imt-lite/test/userscript-loader-thin.test.js` 未修改且外殼雜湊比對通過。

## 測試方式

### 自動化測試

在 `imt-lite` 目錄執行：
1. 先跑針對性測試確認修改點：
   - `node --test test/userscript-schedule.test.js`
   - `node --test test/userscript-transport.test.js`
   - `node --test test/userscript-browser.test.js`
   - `node --test test/userscript-static.test.js test/userscript-loader-thin.test.js test/userscript-plamo.test.js test/userscript-live.test.js test/userscript-webpage-browser.test.js`
2. 最後執行全套回歸測試：
   - `npm test`

自動化測試必須涵蓋以下情境：
- **命中快取不送小段**：第 0 段 30 句在假伺服器已命中快取（200 `X-Cache: HIT`）→ 無 `first-lines-send`、無額外 6 句交件、不發取件。
- **202 才送小段**：未命中回 202 → 緊接送出從目前位置起最多 6 句的 `urgent: true` 交件，帶正確 `context`（測試從段中某句開播時帶前 5 句）、同一份 `glossary` 與 `title`；完整段 0 的 `cues` 與邊界完全不變。
- **小段先回 → 先顯示，完整段回來不覆蓋**：小段先完成 → `render` 立刻顯示小段譯文（`translated: [1]`）、狀態標籤仍維持「翻譯中」不誤收起；完整段後回（不同譯文）→ 小段 6 句維持原譯文、其餘 24 句補上完整段譯文、`doneChunks` 加入段 0、狀態標籤收起。
- **完整段先回 → 作廢在途小段**：完整段比小段更早完成 → 觸發 `first-lines-abort`（`why: 'chunk-done'`），小段遲到不覆蓋完整段譯文。
- **小段失敗／逾時靜默放棄**：小段遇 500、401、network、timeout、SCHEMA_MISMATCH → 記 `first-lines-done`（`ok: false`），不改變 `schedStatus`、不停在 `auth`、不彈 toast、不影響完整段完成。
- **跳轉／換片／對齊偏移作廢**：在途小段遇 `seeked`、`emptied`、`recheckChunk`（對齊偏移切換目前段）→ 立即 abort 並記 `first-lines-abort`（`why` 分別為 `'seek'`／`'emptied'`／`'recheck'`），遲到回應（含 `quietAbort: true`）不寫入 `S.translations` 或新世代。
- **先命中快取、跳轉後才觸發，且只一次**：第 0 段命中快取（200）→ 不送小段；跳到未命中的段（202）→ 送一次小段；再跳到另一個未命中的段 → 不再送。
- **廣告中啟動不算用掉**：`adOn` 時啟動 → 不送小段；廣告結束、跳轉後送出目前段回 202 → 送小段。
- **同步模式**：`tickets: 'off'`（404 退回 `/translate/subtitles`）→ 不送小段。
- **`concurrency=1`**：`tickets: 'on'`、`concurrency: 1` → 完整段回 202 後照樣送小段（`urgent: true`）。
- **跳轉後晚到的 202 不送錯段**：送出目前段（未回應）→ 跳到已完成的段（排程器保留原本在途的那一段）→ 原段晚到 202 → 不送小段、`firstLinesArmed` 仍是 `true`；之後跳到另一個未命中的段回 202 → 送小段。
- **並行名額與不延後完整段**：`concurrency = 4`配 4 段以上字幕 → 第 1 筆交件是完整段 0（非 `urgent`），202 後第 2 筆是 6 句小段（`urgent: true` 插在完整段 1–3 之前），完整段 1–3 仍照常送出並全部完成。
- **舊載入器 512 KB 測試＋外殼雜湊守衛**：`userscript-browser.test.js` 的 512 KB 測試與 `userscript-loader-thin.test.js` 的外殼雜湊檢查全數通過。

### 真機驗收（Prime Video，由使用者確認）

開啟 Prime Video 任一**尚未看過（未命中快取）**的影片，開啟 DevTools Console 過濾 `[imt-lite:diag]`，確認：
1. **版本確認**：`script-start` 或 `loader-boot` 顯示版本 `0.15.44`。
2. **首次開播／片頭廣告結束後**：
   - `session-new` 後（若有說話者，等 `glossary` 回來）出現第一筆 `ticket` `{"op":"submit","status":202,...}`。
   - 同一時間出現 `first-lines-send`（在 console 裡會排在那筆 202 的 `ticket` 紀錄**前面**：小段在處理 202 的途中就送出，`ticket` 診斷在處理完才記） `{"gen":...,"chunk":0,"offset":...,"cues":6,"context":...}`。
   - 約 5–6 秒後出現 `first-lines-done` `{"gen":...,"chunk":0,"cues":6,"applied":6,"ms":~5500,"ok":true,...}`，同時出現 `render`（`translated` 含 `1`）且畫面立刻顯示雙語字幕。
   - 再約 5–6 秒後出現 `chunk-done` `{"gen":...,"chunk":0,"cues":30,"ms":~11500,"ok":true,...}`，畫面上正在顯示的前 6 句字幕不閃爍換字。
   - 比較 `first-lines-done` 與 `chunk-done` 前方的時間戳（毫秒）與各自 `ms`，確認首句譯文確實提早約 5–6 秒出現。
3. **重播同一集（命中快取）**：重新整理或重開同一集 → `chunk-done` 的 `xCache` 為 `"HIT"`，且整個 console **不出現** `first-lines-send`。
4. **開播剛送出時立刻跳轉或換集**：console 出現 `first-lines-abort`（`why: "seek"` 或 `"emptied"`），沒有錯誤診斷（無 `error` 事件）。
5. **隱私檢查**：console 任何一行都不含通行碼、金鑰、號碼牌、字幕原文或譯文。

## 不做什麼

- **不動伺服器端任何程式或測試**（`imt-lite/server.js`、`imt-lite/subtitles.js`、`imt-lite/tickets.js`、`imt-lite/queue.js` 等皆不修改）。
- **不改既有切段規則（`chunkCues`）與快取鍵**，確保已看過影片的 30 句快取命中率 100% 維持。
- **不處理人名對照表（`/translate/glossary`）的等待時間**（見「風險與未知」）。
- **不在片頭廣告期間提前下載或預翻字幕**。
- **不在同步模式（`POST /translate/subtitles`）做小段或計時器猜測**。
- **不在每次 `seek` 跳轉都送小段**（一個工作階段只送一次）。
- **不動外殼區段（`[shell-begin]`…`[shell-end]`）、`SHELL_VERSION`、`SHELL_NEEDED`、`test/fixtures/shell-hash.json`**，不要求使用者重新安裝油猴腳本。
- **不在 commit 訊息加入署名行**，不列印任何通行碼或金鑰。

## 風險與未知

1. **人名對照表仍佔約 3.9 秒前置等待（本次不處理）**：當字幕含有說話者括號時，`ensureTranslating` 會先送 `/translate/glossary` 並等到對照表回來（或逾時 30 秒）才啟動排程器送出第一段。本次小段是在對照表就緒、完整段 0 回 202 後才送出，因此使用者端看到的「從下載字幕到第一句譯文」總體感時間約為 `glossary (~3.9s) + 小段 (~5.5s) ≈ 9.4s`（原本約 `3.9s + 11s ≈ 15s`），未來的進一步加速需要另案處理對照表等待。
2. **同時多跑一個翻譯程序**：小段用伺服器給 `urgent` 的臨時名額，不延後其他段；代價是那幾秒內伺服器同時跑的翻譯程序比 `concurrency` 多 1 個（跳轉時的 `urgent` 段本來就會這樣）。若那個臨時名額正被別的 `urgent` 工作佔著，小段要排隊，可能不比完整段早回——這時完整段先回會作廢小段，結果不會錯。
3. **小段譯文與完整段快取譯文的措辭差異**：小段只看 6 句（加前文），完整段看 30 句，兩者翻譯措辭可能略有不同；採「不覆蓋」策略可避免當次觀看換字，但使用者若之後重播同一集，命中完整段快取時前 6 句會變成完整段版本（屬可接受取捨）。
4. **既有測試的時序連動**：`userscript-browser.test.js` 的號碼牌測試大多使用 61 句的 `MANY` 樣本，啟用小段後 `ts.submits()` 與 `ts.pendingTickets()` 順序會多出一筆 6 句 `urgent` 交件，實作時需逐一核對 L3680–3952 的斷言，避免只改數字而漏掉原本測的 drop／promote／concurrency 契約。
5. **自動對齊與片頭廣告的邊角時序**：若播放器在極少數影片中於片頭廣告**結束前**就下載字幕，廣告中不送小段、也不算用掉；廣告結束後目前段有變（`recheckChunk` → `scheduler.seek`）會重送並觸發，目前段沒變（完整段已在途、沒掛觸發條件）就不會補發；此情況與使用者已確認的真機行為（「片頭廣告結束後播放器才下載字幕」）不同，若未來真機遇到「廣告中先下字幕」再評估是否於 `adOn` 轉 `false` 時補觸發一次。
6. **無法於本環境執行 Prime Video 真機驗證**：本機自動化測試使用假 DOM 與假號碼牌伺服器，真機網路延遲、Tampermonkey 沙箱與 Prime Video 播放器事件時序需由使用者依上述 console 診斷步驟實測確認。

## 計畫審查紀錄
- Codex plan-review 第 1 次（needs-attention，2 條，都採納）：①`concurrency = 1` 不該停用——伺服器給 `urgent` 多一個臨時名額（`queue.js` 的 `_pump`），拿掉 `concurrency >= 2` 條件並補測試；②收到 202 時要再確認這一段還是目前段（跳轉後被保留的在途段晚到 202 會送錯段、用掉唯一一次），`onPending` 補檢查並補測試。
- Codex 審 diff（approve，沒有 findings）：`npm test` 2406 項全過。真機（Prime Video）待使用者驗。
