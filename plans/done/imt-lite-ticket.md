# imt-lite 字幕翻譯「交件／取件分開」實作計畫（A32 a）

> 由 Claude 撰寫（Antigravity 規劃工具這次執行失敗：它執行期間另一個工作 commit 了檔案，被它的唯讀檢查擋下，照規則不重試）。
> 需經 Codex plan-review 後才作為實作依據。

## 機制筆記

- 系統與職責：油猴腳本（`imt-lite/userscript/translate.user.js`）把一集字幕切成約 12 段，交給本機伺服器（`imt-lite/server.js`）呼叫 `claude -p` 翻譯。腳本的排程器 `createScheduler` 決定先送哪一段、失敗怎麼重試；伺服器的 `TaskQueue` 決定同時跑幾個 `claude`（`config.concurrency`，預設 2）。
- 症狀所在：第一次看一整集要 5–6 分鐘才全部翻完，伺服器 log 的 `active` 一直是 1。
- 現況為何如此：Tampermonkey 5.5.1 的 `GM_xmlhttpRequest` 對本機伺服器一次只放行一筆請求（A27 實驗：11 種送法全部串行；只有網頁自己的 `fetch` 並行，但那要開 CORS、通行碼要從網頁環境送出，不採用）。現在每一筆翻譯請求要等 8–45 秒才回，所以後面的請求全卡在瀏覽器端。
- 改什麼、牽動誰：伺服器新增「交件」「取件」兩個端點與一張記憶體內的號碼牌表；腳本在排程器的 `send` 底下加一層傳輸層，把「交件＋取件」包成原本 `send` 的介面。排程器只加兩個小掛點（傳 `urgent`、呼叫 `promote`）。既有的同步端點 `POST /translate/subtitles`、快取鍵、`PROMPT_VERSION`、人名對照表流程都不變。下游：設定頁不變；舊腳本（0.3.x）照舊用同步端點。
- 怎麼驗整個系統：`cd imt-lite && npm test` 全過（含新測試）；真機量「整集首次翻譯總時間」「跳轉後多久出現中文」「伺服器 log 出現 `active=2`」「第二次看全走快取」「舊腳本對新伺服器照常運作」。

## 目標

1. 腳本送給伺服器的每一筆請求都很短（交件：毫秒級；取件：預設最多等 1 秒），讓伺服器能同時翻多段。
2. 快取命中時仍然一筆請求就拿到結果（第二次看不變慢）。
3. 跳轉到還沒翻的段落，等待時間不比現在差（現在實測約 13 秒）。
4. 出問題時可以只動伺服器就退回舊做法（不必等腳本更新）。

## 涉及檔案

- `imt-lite/tickets.js`（新）：號碼牌表（純邏輯，注入計時器與亂數，可單獨測）。
- `imt-lite/queue.js`：`enqueue(taskFn, { urgent })`、回傳物件加 `promote()`。
- `imt-lite/subtitles.js`：`translateSubtitles(body, deps, opts)` 接受 `opts.urgent`；回傳物件加 `promote()`。
- `imt-lite/server.js`：兩個新路由、關機時收尾、把「錯誤 → HTTP 狀態與內容」抽成可重用的函式。
- `imt-lite/config.js`：新增布林 `ticketMode`（**預設 `false`**，只在 `config.json`，設定頁不顯示）。
- `imt-lite/userscript/translate.user.js`：純邏輯段新增 `createTicketTransport`；排程器兩個掛點；瀏覽器段 `sendChunk` 改走傳輸層；版本升 `0.5.0`（`0.4.0` 給載入器；探針已併入載入器的診斷）。
- 測試：`test/tickets.test.js`（新）、`test/queue.test.js`、`test/subtitles.test.js`、`test/security-and-api.test.js`（或新檔 `test/tickets-route.test.js`）、`test/userscript-static.test.js`、`test/userscript-browser.test.js`、`test/config.test.js`；假瀏覽器環境的假伺服器要支援兩個新端點。

## 設計

### 1. 端點契約

兩個端點都要 `X-Token`、Host 檢查、JSON 內容型別，與現有翻譯端點相同；不加 CORS。`config.ticketMode === false` 時兩個端點都回 `404 NOT_FOUND`（與舊伺服器的反應相同，腳本因此退回同步送法）。

**交件 `POST /translate/subtitles/submit`**

- 請求：與 `POST /translate/subtitles` 相同的內容，外加選填 `urgent`（布林）、選填 `drop`（號碼牌陣列）。
- 驗證（全部通過才做任何事，見「欄位驗證」）。
- 處理順序：
  1. 處理 `drop`（見號碼牌表）。
  2. **先向號碼牌表保留一個位置**（`reserve()` 只預留、不淘汰：「還在等的＋已預留的」達到上限就回 `503 QUEUE_FULL`；真正的淘汰延到 `issue()` 發號碼牌時才做，**此時不呼叫 `translateSubtitles`、不會啟動任何翻譯**）。
  3. 呼叫 `translateSubtitles(body, deps, { urgent })`，等這個工作最多 `SUBMIT_GRACE_MS = 100` 毫秒：
     - 這段時間內成功 → 釋放保留的位置，`200 { status: "done", cues: [...] }`，帶 `X-Cache: HIT|MISS`（快取命中走這條）。
     - 這段時間內失敗 → 釋放保留的位置，回與同步端點完全相同的錯誤回應（同一個狀態碼與 `error.code`，例如 `QUEUE_FULL` 503）。
     - 還沒結束 → 用保留的位置發號碼牌，`202 { status: "pending", ticket: "<24 個十六進位字元>", pollWaitMs: 1000 }`。
- 交件請求斷線：若斷線發生在發號碼牌之前，照同步端點的做法取消還在排隊的工作並釋放保留的位置；發了號碼牌之後不取消（沒人來領的由「沒人問就回收」處理）。

**取件 `POST /translate/subtitles/poll`**

- 請求：`{ tickets: [...], waitMs?: 整數 0–3000（預設 1000）, drop?: [...], urgent?: [...] }`。
- 處理順序（驗證全部通過之後）：`drop` → `urgent`（把這些號碼牌的工作升為優先，只對還沒開始的有效）→ 標記 `tickets` 都「被問過」→ 若其中任何一張已有結果就立刻回；否則等到「任何一張有結果」或「等滿 `waitMs`」或「這筆請求斷線」。
- 回應 `200 { results: [ ... ] }`，每張號碼牌一筆，順序同請求：
  - `{ ticket, status: "done", cues: [...], cached: true|false }`
  - `{ ticket, status: "error", httpStatus: 503, error: { code, message } }`（`httpStatus`／`code` 與同步端點會回的完全相同）
  - `{ ticket, status: "pending" }`
  - `{ ticket, status: "unknown" }`（伺服器不認得：重啟過、已過期、或被丟棄）
- 冪等：已有結果的號碼牌在保存期限內重領多少次都回同一份；取件請求中途被 abort 或逾時不會弄丟結果。例外：號碼牌表滿載時的淘汰（見號碼牌表），被淘汰的之後會回 `unknown`，腳本重新交件即可（結果已在快取）。

**欄位驗證（兩個端點共用）**

- `tickets`、`drop`、`urgent`（取件的）都必須是陣列、各最多 16 個、每個元素都是符合 `/^[0-9a-f]{24}$/` 的字串；`tickets` 在取件端點必填且至少 1 個。交件的 `urgent` 必須是布林。`waitMs` 必須是 0–3000 的整數。
- 任何一項不合 → `400 INVALID_REQUEST`，而且**不做任何副作用**（不 drop、不升級、不標記被問過、不啟動翻譯）：先驗完整份請求，再動號碼牌表。
- 不認得的號碼牌出現在 `drop`／`urgent` 裡不算錯，直接略過。

### 2. 號碼牌表（`tickets.js`）

`createTicketTable({ now, setTimer, clearTimer, randomId, limits })`，每張號碼牌：`{ id, state: 'pending'|'done'|'error', value|error, cancel, promote, createdAt, lastSeenAt, settledAt }`。

- `reserve()`：保留一個位置，回傳 `{ issue(job), release() }` 或 `null`（沒位置）。保留中的位置算進上限。
- `issue(job)`（保留物件上的方法）：登記一個 `{ promise, cancel, promote }`；`promise` 結束時轉成 `done`／`error` 並叫醒等待中的取件請求。
- `wait(ids, waitMs, signal)`：回 Promise；任何一張已結束、或之後結束、或逾時、或 `signal` 中止時 resolve。
- `drop(ids)`：呼叫各自的 `cancel()`（`translateSubtitles` 的 `cancel` 本來就只取消「還在排隊、而且沒有別人在等」的工作；執行中的照常跑完並寫快取），然後從表中移除。
- `promote(ids)`：呼叫各自的 `promote()`。
- 回收（每 10 秒掃一次，計時器 `unref`）：
  - 已結束的：`settledAt` 起 `RESULT_TTL_MS = 5 分鐘` 後移除。
  - 還在等的：超過 `ORPHAN_MS = 60 秒` 沒有任何取件請求問過（例如分頁關了）→ 當成 `drop`。（腳本端保證持有號碼牌時最慢約 20 秒就會問一次，見傳輸層規則 3。）
- 上限：`MAX_TICKETS = 64`（「還在等的＋保留中的」不超過這個數；已結束的都可被淘汰）。滿了依序淘汰：①已結束而且**已經被領過**（曾出現在某次取件回應裡）的，最舊的先；②已結束但還沒被領過的，最舊的先；還在等的不淘汰。沒有可淘汰的就拒絕（`reserve()` 回 `null`）。淘汰是「保存 5 分鐘」的例外，只在滿載時發生。
- 關機：`close()` 叫醒所有等待中的取件請求（它們照當時狀態回應）；佇列關閉時排隊中的工作會以 `SHUTTING_DOWN` 結束，號碼牌跟著變成 `error`。
- 號碼牌 id 用 `crypto.randomBytes(12)`；log 只印號碼牌數量，不印 id、不印字幕內文。

### 3. 優先權：跳轉的那一段可以臨時多跑一個

問題：改成號碼牌後，腳本平常會同時持有 2 張號碼牌（伺服器 2 個名額都在跑）。使用者跳轉時，被放棄的 2 段在伺服器照常跑完，新的「目前這一段」得等其中一個結束才輪到——比現在慢。

做法（`queue.js`）：

- **只有跳轉的目標段是 `urgent`**；開播的第一段不是（開播時這個分頁沒有別的工作在跑，不需要插隊）。
- `enqueue(taskFn, { urgent })`：`urgent` 的工作排到等待清單最前面；啟動條件是 `active < maxConcurrency + 1`（一般工作仍是 `active < maxConcurrency`）。也就是「跳轉的那一段允許臨時多跑 1 個」。
- 插隊的範圍：腳本每次跳轉會放棄上一次的目標段（`drop` → 還沒開始的會被取消），所以一個分頁同一時間最多只有 1 個 `urgent` 在排隊；使用者不再跳轉後，一般工作照原本的順序開始。使用者連續不斷跳轉時，他自己背景的段會被延後，這是預期行為。多個分頁同時跳轉會各佔一個插隊位置，不另外設限（單一使用者的本機工具，不值得為此加機制）。
- 回傳物件加 `promote()`：工作還在排隊時把它改成 `urgent` 並移到最前面，然後 `_pump()`；已開始或已結束回 `false`。
- `_pump()`：先看最前面是不是 `urgent` 且 `active < maxConcurrency + 1`，是就啟動；否則照原規則。一般工作不會因為 `urgent` 名額空著而多跑。
- `subtitles.js`：`opts.urgent` 傳進 `queue.enqueue`；請求接上既有的共用工作（同一把鍵）而且帶 `urgent` 時，對那個工作呼叫 `promote()`。回傳物件的 `promote()` 同理。
- 同時執行的 `claude` 行程上限因此是 `concurrency + 1`（預設 3），只在跳轉後短暫出現。

### 4. 腳本傳輸層（純邏輯段 `createTicketTransport`）

`createTicketTransport({ request, setTimer, clearTimer, now, onDiag, pollWaitMs = 1000, deadlineMs = TRANSLATE_TIMEOUT_MS })`
`request(path, body, timeoutMs, cb)`：注入的單筆請求函式（瀏覽器段用 `gmRequest` 包；測試用假的），回傳可 `abort()` 的控制柄，`cb` 收到 `{ status, json, xCache, failure }`。

對外：`send(body, { urgent }) → { promise, abort, promote }`、`supported()`（`true`／`false`／`null`＝還不知道）、`reset()`（放棄所有號碼牌，不通知呼叫端）。

規則：

1. **同一時間只發一筆請求**（線上本來就只會有一筆；自己排清楚才能決定順序）。待發順序：`urgent` 的交件 → 其他交件 → 取件。**例外（不讓交件餓死取件）：手上有號碼牌時，連續發了 2 筆交件就必須先插一筆取件（這一筆 `waitMs: 0`，伺服器不等待、立刻回），再繼續發交件。** 交件逾時 10 秒，所以持有號碼牌時最慢約 20 秒會問一次，遠小於伺服器的 60 秒回收。
2. **交件**：`POST /translate/subtitles/submit`，逾時 10 秒。
   - `200 done` → resolve `{ cues, cached }`。
   - `202 pending` → 記下號碼牌，開始（或繼續）取件循環。
   - `404`（`NOT_FOUND`）→ 標記「這個伺服器不支援」（`supported() === false`）：這一筆、以及手上所有號碼牌與待發的交件，全部以 `{ kind: 'unsupported' }` reject；呼叫端（`sendChunk`）收到後在同一個控制柄內改用同步送法重送，之後整個頁面都走同步送法。**不論之前有沒有成功過都這樣處理**（伺服器端總開關中途關掉時，已經開著的分頁也會自動退回同步送法）。取件收到 404 同樣處理。
   - 其他失敗 → 以和同步送法相同形狀的錯誤 reject（`{ kind: 'network'|'timeout' }` 或 `{ kind: 'http', status, code }`），排程器既有的分類（停止／退避／重試一次／失敗）不變。
   - **交件在飛時被 `abort()`**：這一筆立刻以 `{ kind: 'abort' }` reject，並記下「已取消」；回應晚到時——`202` → 把那張號碼牌放進 `drop` 清單（不開始等它）；`200`／錯誤 → 丟棄。**交件在飛時被 `promote()`**：記下「要升級」；`202` 到了就把號碼牌放進 `urgent` 清單隨下一筆取件帶出。
3. **取件循環**：手上有號碼牌、而且沒有待發的交件（或輪到規則 1 的例外）時才發取件；一張號碼牌都沒有就完全不發請求。每筆帶目前所有號碼牌（最多 16 張）、`waitMs`、以及累積的 `drop`／`urgent` 清單；逾時 `waitMs + 8 秒`。`waitMs` 用最近一次交件回應裡的 `pollWaitMs`（限制在 200–3000，沒有就用 1000），所以這個值之後只改伺服器就能調。
   - `drop`／`urgent` 清單先去重；每筆請求各最多帶 16 個，帶不完的留到下一筆。已送達（請求成功回來）的才從清單移除。
   - 進行中的取件遇到新的交件：不 abort，等它回來再發交件，換來不必處理 abort 的各種時序。**跳轉的交件因此會多等多久**：通常是「取件剩下的等待時間」，上限＝`pollWaitMs`（預設 1 秒，平均約半秒）；另外若正好有一筆普通交件在飛，再加它的往返時間（一般是毫秒級，最多 100 毫秒的等待再加傳輸）。只有伺服器卡住不回時才會等到請求逾時（那時已是「連不上伺服器」的情況）。這個數字真機要量。
   - `done` → 該筆 resolve；`error` → 以 `{ kind: 'http', status: httpStatus, code }` reject；`pending` → 繼續。
   - `unknown` → 這一筆自動重新交件一次（每筆 `send` 只允許一次）；再遇到 `unknown` → 以 `{ kind: 'http', status: 410, code: 'TICKET_UNKNOWN' }` reject（排程器歸類為失敗，不停止整體）。
   - 取件請求本身失敗：`network` → 手上所有號碼牌都以 `{ kind: 'network' }` reject（排程器會停在「連不上伺服器」，既有的健康檢查恢復後 `retryFailed` 重新交件，會命中快取或接上還在跑的同一份工作）；`timeout` → 重發取件，連續 2 次仍逾時就同 `network` 處理；`401`／`403` → 全部以 `{ kind: 'http', status }` reject（排程器停在通行碼錯誤）；其他非 200 → 全部以 `{ kind: 'http', status, code }` reject。
   - **總期限**：每一筆 `send` 從呼叫起算 `deadlineMs`（沿用現有常數 `TRANSLATE_TIMEOUT_MS`＝10 分鐘，與同步送法的請求逾時相同）。到期還沒有結果 → 以 `{ kind: 'timeout' }` reject（排程器歸類為失敗，與現在的逾時相同），號碼牌放進 `drop` 清單。伺服器端 `timeouts.subtitles` 只管 `claude` 執行那一段，不管排隊，所以需要這個總期限來保證「伺服器一直回 `pending`」時也會結束。
4. **`abort()`**（排程器跳轉或停止時呼叫）：該筆以 `{ kind: 'abort' }` reject；若還在待發清單就直接拿掉；若交件在飛，照規則 2；若已有號碼牌就放進 `drop` 清單，隨下一筆交件或取件帶給伺服器（不另外發請求；之後沒有任何請求可帶也沒關係，伺服器 60 秒沒人問會自己回收）。
5. **`promote()`**：若還沒送出就改成 `urgent`；若交件在飛，照規則 2；若已有號碼牌就放進 `urgent` 清單隨下一筆取件帶出。
6. **取件循環不靠計時器接續**：下一筆取件由上一筆請求的回呼直接發出（分頁在背景時瀏覽器會把計時器壓到很慢，可能慢到和伺服器的 60 秒回收同一個量級）。計時器只用在總期限。
7. **`reset()`**：世代加一、清掉所有計時器與清單、abort 在飛的請求；舊世代的回呼一律丟棄（不 resolve／reject 任何東西、不重啟取件循環、不發診斷以外的任何動作）。
8. 診斷：`onDiag('ticket', { op: 'submit'|'poll', status, held, ms })`，只有數量與時間，不含號碼牌、不含字幕。

### 5. 排程器與瀏覽器段的改動

- `createScheduler`：
  - `seek()` 在重排之前記下 `urgentIndex = current`（只在真的 seek 時設定）；`dispatch(i)` 改成 `send(chunks[i], { urgent: i === urgentIndex })`，送出目標段後把 `urgentIndex` 清掉。`start`／`retryFailed` 不設 `urgentIndex`，所以只有「跳轉的目標段」是 `urgent`；開播的第一段與正常往後翻的段都不是。
  - `req` 多記 `promote: handle.promote`；`seek()` 裡目標段已經在飛（`inflight`）時，呼叫 `target.req.promote()`（有才叫）。其餘跳轉邏輯不動：目標段還沒送時照舊取消其他在飛的（號碼牌模式下取消＝放棄號碼牌，那幾段之後重新交件會命中快取或接上同一份工作）。
- 瀏覽器段：
  - `sendChunk(chunk, gen, opts)`：傳輸層 `supported() !== false` 時走 `transport.send(body, opts)`；收到 `{ kind: 'unsupported' }` 時在同一個 `handle` 內改用現有的同步 `gmRequest('POST', '/translate/subtitles', …)`（現有程式碼保留為 `sendChunkSync`）。`dead` 旗標、`S.chunkMeta`、`chunk-reply` 診斷、通行碼錯誤時記 `authKeyHash` 的行為都保留；`authKeyHash` 記的是「收到 401／403 的那一筆請求送出時」的通行碼雜湊（傳輸層的 `request` 包裝在送出時記下，隨結果帶回）。
  - `makeScheduler`：建立排程器時若 `transport.supported() !== false`，`maxInFlight` 用伺服器設定的 `concurrency`（`/api/settings` 的回應已有這個欄位；腳本整理設定的函式要把它留下來並驗證是 1–16 的整數，再限制在 1–4；讀不到或不合法用 2）；已知不支援時維持 2。排程器建立後才退回同步送法的那一集，沿用建立時的值到這一集結束（多出來的在飛請求只是在瀏覽器端排隊，跳轉邏輯本來就會取消排在目標段前面的請求，行為正確）。
  - 傳輸層的生命週期跟著頁面（不是跟著每一集）：換集／關播放器時排程器會 `stop()` → 各筆 `abort()` → 號碼牌進 `drop` 清單。`teardown` 時 `transport.reset()`。
  - 人名對照表 `/translate/glossary` 不動（開播只送一次、約 6 秒、當下沒有其他翻譯請求）。健康檢查、`/api/settings` 等短請求照舊直接用 `gmRequest`（它們和傳輸層共用瀏覽器端那條隊伍，但每筆都很短）。
- 版本：標頭 `@version` 與 `VERSION` 升 `0.5.0`；`@grant`／`@match`／`@connect` 不變（避免 Tampermonkey 更新時要求確認）。

### 6. 伺服器端總開關

`config.ticketMode`（布林，**預設 `false`＝先關著**）。`false` 時兩個新端點回 404，新腳本自動退回同步送法：已經開著的分頁在下一筆交件或取件收到 404 時就退回（手上的段改用同步送法重送，不用重新整理）。用途有兩個：①新腳本可能在沒人看著的時候被 Tampermonkey 自動裝上，預設關著時它的第一筆交件收到 404 就走同步送法，行為和現在完全一樣；②真機驗收時才打開，量完、確認沒問題再決定要不要改成預設開（屆時另列一件請使用者決定）。出問題時關回去也不必等腳本更新。設定頁不加開關、不加文字。

操作方式二選一：
- **立即生效**：帶通行碼 `PUT /api/settings`，內容 `{ "ticketMode": false }`（伺服器每筆請求都讀記憶體裡的設定，不用重啟）。
- **改檔案**：改 `imt-lite/config.json` 的 `ticketMode` 後**必須重啟伺服器**（伺服器只在啟動時讀這個檔）。

## 分批（各自測試、各自送 Codex 審、各自 commit）

- **第一批：只做伺服器**（`tickets.js`、`queue.js`、`subtitles.js`、`server.js`、`config.js` 與對應測試）。在主工作目錄做（執行中的伺服器不會重讀這些檔）。commit 後重啟伺服器，立刻驗「舊腳本對新伺服器」。
- **第二批：腳本**（傳輸層、排程器掛點、`sendChunk`、版本 0.5.0 與對應測試）。**在獨立的 git worktree 裡做**：伺服器每次請求都從主工作目錄的磁碟讀 `translate.user.js` 給 Tampermonkey 檢查更新，改到一半的檔不能出現在那裡。測試與 Codex 審查都過了才併回 `main`。

## 失敗情境

| 情境 | 結果 |
|---|---|
| 取件請求被瀏覽器取消或逾時 | 結果還在號碼牌表，下一筆取件領得到 |
| 伺服器重啟 | 取件先遇到 `network`（走既有的連不上流程）；若剛好接上新伺服器則拿到 `unknown` → 自動重新交件一次，命中快取或重翻 |
| 號碼牌過期（結果超過 5 分鐘沒領） | `unknown` → 重新交件（命中快取） |
| 分頁關掉 | 60 秒沒人問 → 還在排隊的取消，執行中的跑完寫快取 |
| 伺服器佇列滿 | 交件當場回 `QUEUE_FULL`，或號碼牌變成 `error`（`QUEUE_FULL`）→ 排程器既有的退避 |
| 翻譯失敗（逾時、輸出格式不符…） | 號碼牌 `error`，`httpStatus`／`code` 與同步端點相同 → 排程器既有分類 |
| 通行碼更換 | 交件或取件收到 401 → 排程器停在通行碼錯誤，既有的重新配對偵測照舊 |
| 新腳本＋舊伺服器（或 `ticketMode=false`） | 第一筆交件 404 → 改用同步送法，行為同 0.3.x |
| 舊腳本＋新伺服器 | 只用同步端點，不受影響 |
| 連續跳轉 | 每次的目標段都是 `urgent`；臨時名額被前一次的目標段佔住時，要等任何一個執行中的工作結束（與現在「連續跳轉要多等」同級，不更差） |

## 測試方式

### 自動測試（`cd imt-lite && npm test`，先寫會失敗的測試再實作）

1. `tickets.test.js`：發號碼牌／結束後狀態；`wait` 在已結束時立刻回、之後結束時被叫醒、逾時回、`signal` 中止回；重領同一份；`drop` 呼叫 `cancel` 並移除；`promote`；結果 5 分鐘後回收；60 秒沒人問的回收（有人問就不回收）；`reserve()`／`release()` 與上限 64（保留中的位置算進上限）；滿載淘汰順序（先淘汰領過的、再淘汰沒領過的、還在等的不淘汰），被淘汰的之後回 `unknown`；`close()`。全部用假計時器。
2. `queue.test.js`：`urgent` 在 `active === maxConcurrency` 時仍啟動、`active === maxConcurrency + 1` 時不啟動；一般工作不佔用臨時名額；`promote()` 對排隊中／已開始／已結束的回傳值與效果；`setConcurrency`、`shutdown`、`cancel` 既有行為不變。
3. `subtitles.test.js`：`opts.urgent` 傳到佇列；`urgent` 請求接上既有排隊中的共用工作時該工作被升級；回傳物件的 `promote()`；快取鍵與既有共用行為不變（既有測試不改就要過）。
4. 路由（假 `claude`）：交件——快取命中 `200 done`＋`X-Cache: HIT`；未命中 `202`＋號碼牌；當場失敗回同步端點相同的狀態碼與代碼；沒通行碼 401、Host 不對 403、`ticketMode=false` 404。取件——等到結果被叫醒（回應時間遠小於 `waitMs`）、等滿 `waitMs` 回 `pending`、重領、`unknown`、`drop` 取消排隊中的工作（假 `claude` 沒被啟動）、`urgent` 升級、輸入驗證 400。**並行證據**：連續交件兩段後，假 `claude` 同時有 2 個在跑（log 出現 `active=2` 或假替身的同時執行數為 2）。關機時等待中的取件會回應、不留懸掛的請求。log 不含號碼牌 id、通行碼、字幕內文。
5. `config.test.js`：`ticketMode` 預設 `false`、舊設定檔自動補 `false`、非布林被拒、可經 `PUT /api/settings` 即時切換（切換後不重啟，兩個端點就從 404 變成可用，反之亦然）。號碼牌相關的路由測試一律在測試設定裡明確設 `ticketMode: true`。
6. `userscript-static.test.js`：版本斷言 `0.5.0`；純邏輯段仍不碰瀏覽器／GM 全域；診斷行不含通行碼。（不檢查端點路徑字串出現幾次；實際發出的請求由假瀏覽器環境的測試確認。）
7. 傳輸層單元測試（Node 直接 `require` 純邏輯段，假 `request`、假計時器）：同一時間只有一筆請求；`urgent` 交件插隊；有號碼牌才取件、沒有就不發；`done`／`error`／`pending`／`unknown`（自動重交一次、第二次失敗）；取件 `network` → 全部 reject；取件逾時兩次 → 全部 reject；401；`abort` 的三種時機（待發、交件在飛、已有號碼牌）與 `drop` 隨下一筆帶出；`promote` 的兩種時機；404 → `unsupported` 且之後 `supported() === false`。
8. `userscript-browser.test.js`（假瀏覽器環境）：假伺服器加兩個新端點——整集翻完且同時持有的號碼牌數達到 2；跳轉時目標段的交件帶 `urgent`、被放棄的號碼牌出現在 `drop`；第二次看全部 `200 done`、不發取件；假伺服器不支援（404）時退回同步送法且整集翻完；換集／關播放器後不再發取件；通行碼錯誤時的停止與恢復行為與現在相同。既有測試（同步送法）改成在「假伺服器不支援」的設定下繼續跑，確保退路一直有測試。

9. 計畫審查後追加的測試（對應審查紀錄各點）：
   - 路由：號碼牌表滿載、而且佇列還有空位時交件 → 回 `503 QUEUE_FULL`，假 `claude` 沒有被啟動、也沒有新的共用工作。
   - 路由：`drop`／`urgent`／`waitMs`／`tickets` 任何一項不合法 → `400`，而且同一筆請求裡合法的 `drop` 沒有被執行（無副作用）。
   - 佇列：`urgent` 不再進來之後，排隊中的一般工作照原順序開始；一般工作不會用到臨時名額。
   - 傳輸層：手上有號碼牌時連續來 5 筆交件 → 每 2 筆交件之間插了一筆 `waitMs: 0` 的取件，已完成的號碼牌在交件還沒發完時就被領到。
   - 傳輸層：伺服器永遠回 `pending` → 到 `deadlineMs` 時以 `{ kind: 'timeout' }` reject，號碼牌進 `drop`。
   - 傳輸層：交件在飛時 `abort()` → 立刻 reject；晚到的 `202` 讓號碼牌進 `drop`、不開始等它。交件在飛時 `promote()` → 晚到的 `202` 讓號碼牌進 `urgent`。
   - 傳輸層：`reset()` 之後舊請求的回呼到達 → 沒有任何 resolve／reject、不發新請求。
   - 傳輸層：累積 40 張 `drop` → 分成每筆最多 16 張帶出，不重複、不遺漏；請求失敗的那一批會再帶一次。
   - 傳輸層＋假瀏覽器環境：已成功用號碼牌翻了幾段之後，伺服器改回 404 → 手上的段自動改用同步送法，整集仍然翻完。
   - 排程器：只有 `seek()` 的目標段帶 `urgent`；`start()` 的第一段與 `retryFailed()` 不帶。
   - 傳輸層：連續兩筆取件之間沒有經過 `setTimer`（上一筆的回呼直接發下一筆）。
   - 假瀏覽器環境：假伺服器的號碼牌端點回 404（開關關著）時，新腳本整集用同步送法翻完，行為與 0.3.x 的既有測試相同。

### 真機驗收（Edge＋Tampermonkey 5.5.1；新腳本裝上之前只能驗第 1 項）

1. **舊腳本對新伺服器**（重啟伺服器後馬上可驗，不用等腳本更新）：目前裝的 0.3.x 播一段沒翻過的內容，翻譯照常、log 仍是 `active=1`。
1b. **新腳本、開關關著**（新腳本裝上後、打開開關之前）：第一筆交件收到 404、之後全走同步送法，翻譯照常，行為與 0.3.x 相同。
2. **整集首次翻譯總時間**：挑一集沒翻過的，量從第一段開始到最後一段結束；預期明顯短於 4 分 50 秒～6 分鐘，log 出現 `active=2`。照實記數字，不預設門檻。
3. **跳轉**：開播後跳到還沒翻的地方，量跳轉到出現中文的時間；預期不比 13.3 秒差太多（這一段本身的翻譯時間＋交件多等的時間），log 可看到跳轉後 `active=3`。另外量三個數字：跳轉到「目標段的交件送達伺服器」的時間（預期通常 1 秒內）、連續跳兩次時第二次的等待、目標段原本就已交件（排隊中）時跳過去的等待。
4. **第二次看**：全部走快取，1–2 秒內全部回來，沒有取件請求。
5. **總開關**：驗收開始時用 `PUT /api/settings` 把 `ticketMode` 設成 `true`（第 2–4、6–7 項都在開著的狀態下量）；量完設回 `false`、重新整理頁面，確認退回同步送法（log 回到 `active=1`）。驗收結束後維持 `false`，等使用者決定。
6. **伺服器重啟中途恢復**：翻到一半重啟伺服器，確認出現「連不上」提示、恢復後自動接著翻。
7. **翻譯途中停用**：翻到一半用 `PUT /api/settings` 把 `ticketMode` 設成 `false`，不重新整理頁面，確認剩下的段改用同步送法翻完；測完設回 `true`。

## 不做什麼

- 不改用網頁 `fetch`、不加 CORS、不動通行碼機制。
- 不動人名對照表的請求方式、提示詞、`PROMPT_VERSION`、快取鍵（舊快取全部繼續有效）。
- 不做串流回應、不做 WebSocket。
- 不在設定頁加任何新欄位。
- 不改預設 `concurrency`（維持 2；臨時名額 +1 寫死）。
- 不把其他工作（之後的網頁翻譯等）接上號碼牌；這次只做字幕，但 `tickets.js` 與傳輸層寫成不綁字幕的形狀，之後可重用。

## 風險與未知

- **新腳本要等 Tampermonkey 更新才會生效**（自動更新是否靜默，探針版 0.3.4 正在驗）。在那之前真機只能驗「舊腳本對新伺服器」。
- **跳轉時多跑一個 `claude`**：同時 3 個行程，對 Claude 用量上限的影響未量；真機驗收時看 log 有沒有被限流的錯誤。
- **取件 1 秒的等待**是折衷：太長會拖慢下一筆交件，太短請求數變多。真機量過再調（伺服器回應的 `pollWaitMs` 可以不改腳本就調整）。
- **`abort` 之後 Tampermonkey 多久放行下一筆**沒有再量；這個設計刻意不 abort 取件請求來避開它。
- Windows 上連不到的埠要約 2 秒才回錯誤；伺服器沒開時取件會走既有的「連不上」流程，行為與現在相同。

## 計畫審查紀錄

- Codex plan-review（一次）：結論「需要修訂」，提 10 點，全部採納或部分採納，已改進上文：
  1. 號碼牌表滿載時不該先啟動翻譯 → 交件改成先保留位置（`reserve()`）再呼叫翻譯。
  2. 交件優先會餓死取件與保活 → 連續 2 筆交件就插一筆不等待的取件；回收時間由 30 秒放寬到 60 秒。
  3. 伺服器的翻譯逾時不涵蓋排隊 → 傳輸層每一筆加 10 分鐘總期限。
  4. 交件在飛時的取消與升級沒定義 → 補上晚到 `202` 的處理與 `reset()` 後舊回呼的處理。
  5. 臨時名額可能被長期佔用 → 改成只有跳轉的目標段是 `urgent`（開播第一段不是）；另寫明一個分頁同時最多一個 `urgent` 在排隊。**部分採納**：沒有另外加「限制連續插隊次數」的機制（單一使用者的本機工具，多分頁同時跳轉的情況不值得加機制），以測試確認插隊停止後一般工作照常開始。
  6. 「跳轉最多多等 1.5 秒」說得不準 → 改寫成實際的組成（取件剩餘等待＋在飛交件的往返），預設取件等待改為 1 秒，並列入真機量測。**沒有採納「為跳轉 abort 取件」**：abort 之後 Tampermonkey 多久放行下一筆沒有量過。
  7. 回退操作漏了「改檔要重啟」、已開著的分頁會失敗 → 寫明兩種操作方式；404 不論何時出現都自動退回同步送法。
  8. `drop`／`urgent`／`waitMs` 的驗證與分批沒定義 → 補上欄位驗證（先驗完再動狀態）與每筆最多 16 個的分批。
  9. 「保存 5 分鐘」與滿載淘汰矛盾 → 寫明淘汰是例外，先淘汰已領過的。
  10. 端點字串出現次數的靜態斷言沒有意義 → 移除。
- 顧問複核（動工前）：採納 4 點——`ticketMode` 預設改成關（新腳本可能在沒人看著時被自動裝上）；分兩批、腳本那一批在 worktree 做；取件循環不靠計時器接續；新腳本併回後要重排定期檢查。
  另依 Codex「下一步」補上：腳本整理設定時保留並驗證 `concurrency`；排程器建立後才退回同步送法時沿用原本的同時筆數。
- 實作後的修訂（伺服器批）：Codex 審 diff 兩輪共 3 個不同的點。修 2 點——①urgent 等待者取消後，還沒開始的共用工作降回原本的到達順序（`queue.js` 的 `demote()`、`subtitles.js` 的 `urgentWaiters`）；②`reserve()` 改成只預留，淘汰延到 `issue()`（表滿時交件若是快取命中或當場失敗，不再白丟一筆還沒領的結果），已經 Codex 驗收。不修 1 點——「回應還沒送到就被標成已領過」：實測 Node 在寫入失敗時照樣發 `finish`，伺服器端拿不到送達訊號，改用 `finish` 無效；影響限於表滿時的淘汰順序，被淘汰後重新交件會直接命中快取。
- 順序調整：載入器（`plans/imt-lite-loader.md`，腳本 `0.4.0`）先做；本計畫的腳本批改成 `0.5.0`，在載入器裝上之後做、經載入器送上去，仍在 git worktree 裡開發。
- 實作後的修訂（腳本批，0.5.0）：自動測試 464 項全過（新增 32 項）。Codex 審 diff 一次，結論可上線，提 3 點，都不修：
  1. 「停止播放後，被放棄的號碼牌沒有另外通知伺服器」——照本計畫第 4 節規則 4（不另外發請求，伺服器 60 秒沒人問自己回收）。腳本同時持有的號碼牌數等於伺服器的同時執行數，被放棄的通常已在執行（本來就取消不了、跑完會寫快取）；最壞是多翻一段，結果留在快取。
  2. 「取件請求收到 500 時，手上所有號碼牌一起失敗」——照規則 3（其他非 200 → 全部 reject）。取件端點沒有已知會回 500 的路徑；關機回 503 `SHUTTING_DOWN`（走既有的停止與恢復）、佇列滿是個別號碼牌的 `QUEUE_FULL`（走退避）。
  3. 「已開著的頁面收到 404 後，要重新整理才會再試號碼牌」——照規則 2 與第 6 節（404 後整個頁面走同步送法）；總開關很少動，重新整理即可。
  與伺服器程式的實際差異（照程式做）：交件 `200 done` 的快取狀態只在 `X-Cache` 標頭；被取消的工作取件時回 `unknown`（腳本會重新交件一次）；關機中整筆回 503 `SHUTTING_DOWN`。規格外的小改動：`chunk-reply` 診斷多一個 `via` 欄位（`ticket`／`sync`）。
- 上線順序：本批只 commit 在分支 `imt-ticket`；等載入器（0.4.0）在真機驗過換版之後才併回 `main`（`main` 的腳本檔同時是 Tampermonkey 與載入器的來源，併回就等於上線）。
