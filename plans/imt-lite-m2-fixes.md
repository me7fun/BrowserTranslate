# imt-lite 第二階段（Prime Video 雙語字幕）真機驗收修正計畫

> Antigravity CLI 規劃草案（codex-dispatch plan-architect）。conversation：2afff9bc-12dd-4a61-85ca-2ac26be7d18e；產出：2026-12-06T13:56:20.358Z；耗時 310s。
> 草案僅供 Claude 審閱修訂，並需經 Codex plan-review 後才作為實作依據。
> 需求：imt-lite 第二階段（Prime Video 雙語字幕）真機驗收後的修正批，三件事，計畫檔寫繁體中文，格式：目標、涉及檔案、步驟、測試方式、不做什麼。背景：imt-lite/ 是本機 Node 翻譯伺服器（只用內建模組、不裝套件）＋ Tampermonkey 腳本 imt-lite/userscript/translate.user.js；既有計畫 plans/imt-lite-m2-pri…

> 草案由 Antigravity 產出；Claude 修訂：補機制筆記與真機量測數據、把 S3 對「伺服器排隊」的描述改成實測到的情況（瀏覽器端一次只送出一筆）、補「取消後下一筆是否立刻送出」的風險與退路、補真機驗收要順便補驗的項目。

## 機制筆記

- 系統與職責：imt-lite 的字幕翻譯鏈——腳本排程器決定「哪一段先送」，伺服器的 `translateSubtitles` 負責「一段只翻一次、翻過的走快取」，提示詞決定譯文內容的規則。
- 症狀所在：①句首括號裡的說話者標記有時沒出現在譯文（提示詞層）；②跳到還沒翻的段落要等很久（排程層）；③同一角色各段譯名不同（提示詞層，本批只做加強提示詞）。
- 現況為何如此：①`subtitles-v2.md` 只說「音效標記照原樣或在地化」，沒提說話者標記，模型自行取捨。②排程器設計成同時 2 個請求在飛，`seek` 只重排還沒送的；真機量到瀏覽器端對 `127.0.0.1` 只用一條連線，第 2 個請求其實在瀏覽器裡排隊（伺服器 log 每筆都是 `active=1 pending=0`；用 Node 直接送 2 筆則 `active=2`），所以跳轉後的目前段排在兩個「在飛」請求之後，實測等 46.6 秒。是 Tampermonkey 的送法還是瀏覽器網路層造成，未分辨。③各段獨立翻譯，互相看不到譯名。
- 改什麼、牽動誰：提示詞升版（快取鍵跟著變，舊快取全部失效＝每一集要重翻一次）；`translateSubtitles` 加「同鍵進行中共用」（牽動取消語意、history 筆數、佇列計數）；排程器 `seek` 加搶佔（牽動在飛計數、被取消請求的回呼、`chunk-reply` 診斷與 `S.chunkMeta`）；腳本升 0.3.1（使用者要再按一次更新）。
- 怎麼驗整個系統：自動測試全過（原 256 項＋新增）；真機：重啟伺服器後不重裝就能驗 S1、S2（說話者標記有保留、同一段不重複啟動 claude）；裝 0.3.1 後驗 S3（跳到沒翻的段落，等待約一段的時間）與整體回歸（換集、關字幕、快取）。

## 目標

針對 `imt-lite` 第二階段真機驗收發現的三個問題做最小範圍修正，並依測試先行（先寫會失敗的測試、再實作、再驗證）完成：

1. **S1 提示詞升級（`subtitles-v3`）**：修正模型偶爾丟掉句首全形括號說話者標記，以及同一角色跨分段譯名不一致的問題。新增 `imt-lite/prompts/subtitles-v3.md`（規定說話者標記與音效標記一律保留括號並翻譯括號內文字；人名採用作品在台灣通行的官方譯名，可依 `title` 判斷作品），將 `imt-lite/subtitles.js` 的 `PROMPT_VERSION` 升為 `'subtitles-v3'`（納入快取鍵使舊快取自動失效），刪除 `imt-lite/prompts/subtitles-v2.md`，同步更新引用版本字串的測試。
2. **S2 伺服器進行中工作共用（in-flight dedup）**：在 `imt-lite/subtitles.js` 的 `translateSubtitles` 中，對同一把快取鍵且正在排隊或執行中的工作共用同一個結果，不再啟動第二個 `claude` 子程序，同時維持既有的斷線取消語意、佇列上限、`history` 紀錄與設定快照隔離。
3. **S3 腳本排程器跳轉搶佔與版本升級**：修正 `imt-lite/userscript/translate.user.js` 的 `createScheduler.seek(currentChunk)`，使跳轉到尚未完成且不在飛的段（`pending`）時，將其他在飛請求 `abort` 並退回 `pending`（不算失敗、不消耗重試或退避額度），重排後優先送出新的目前段，且被 `abort` 的舊請求回呼透過 `req` 身分比對直接忽略；腳本版本升為 `0.3.1` 並同步相關測試。

## 涉及檔案

新增：
- `imt-lite/prompts/subtitles-v3.md`：新版系統提示詞，延續 `subtitles-v2.md` 的 JSON／前文／不可信資料規則，補上說話者與音效標記保留括號並翻譯、人名採用台灣通行官方譯名（搭配 `title` 判斷作品）的規範。

刪除：
- `imt-lite/prompts/subtitles-v2.md`：由 `subtitles-v3.md` 取代（`imt-lite/prompts/subtitles-v1.md` 不動）。

修改：
- `imt-lite/subtitles.js`：
  - S1：`PROMPT_VERSION` 由 `'subtitles-v2'` 改為 `'subtitles-v3'`。
  - S2：在 `translateSubtitles` 加入以 `deps.queue` 為作用域（模組私有 `WeakMap<TaskQueue, Map<string, entry>>`，不開放從外部注入）的進行中工作表，處理同鍵合併、多等待者取消與完成後清理。
- `imt-lite/userscript/translate.user.js`：
  - S3：更新標頭 `@version` 與常數 `VERSION` 為 `0.3.1`；修改 `createScheduler` 內的 `seek(currentChunk)` 實作搶佔取消與重排；於 `sendChunk` 避免被 `abort` 的請求覆寫 `S.chunkMeta`。
- `imt-lite/test/subtitles.test.js`：
  - S1：更新 `PROMPT_VERSION`、`prompts/subtitles-v3.md` 內容與 `subtitles-v2.md` 已刪除之斷言，以及快取鍵版本字串。
  - S2：新增同鍵合併、排隊中部分／全部取消、執行中取消、失敗共用、設定快照變更分鍵、`maxPending` 佇列上限與 `history` 紀錄筆數等單元測試。
- `imt-lite/test/security-and-api.test.js`：
  - S1：更新第 194 行讀取 `prompts/subtitles-v3.md` 與第 483–484 行 `promptVersion: 'subtitles-v3'`。
  - S2：新增端對端 HTTP 測試（同請求並行只啟動一次 `fake-claude.js`、排隊中單方斷線不取消另一方、執行中斷線後新請求可共用結果）。
- `imt-lite/test/userscript-schedule.test.js`：
  - S3：更新既有 `seek` 測試並新增搶佔測試（跳轉到 `pending` 段 abort 非目前段並優先送出、不消耗 `retryUsed`／`backoffs`、被 abort 舊請求遲到 resolve／reject／abort 皆忽略、跳轉到 `done`／`inflight`／`waiting`／`failed` 不誤 abort）。
- `imt-lite/test/userscript-static.test.js`：
  - S3：第 66 行與第 133 行版本斷言由 `0.3.0` 更新為 `0.3.1`。
- `imt-lite/test/userscript-browser.test.js`：
  - S3：第 316 行設定頁自動配對的 `data-imt-userscript` 斷言由 `'0.3.0'` 更新為 `'0.3.1'`（既有測試硬編碼了版本號，若漏改會失敗）。

不修改但作為介面依據的檔案：
- `imt-lite/server.js`（`handleTranslateSubtitles`、`subtitleDeps`、`res.on('close')` 呼叫 `job.cancel()`、`X-Cache` 標頭與 `close()` 關機流程）
- `imt-lite/queue.js`（`TaskQueue.enqueue`、`_pump`、`cancel`、`shutdown`）
- `imt-lite/history.js`（`TranslationHistory`）
- `imt-lite/cache.js`（`makeKey`、`createCache`）

## 步驟

### S1：提示詞升級 `subtitles-v3`

1. **先改測試確認失敗（紅燈）**：
   - 修改 `imt-lite/test/subtitles.test.js`：
     - 將原 v2 測試改為驗證 `PROMPT_VERSION === 'subtitles-v3'`、讀取 `prompts/subtitles-v3.md`、`!fs.existsSync(...'subtitles-v2.md')`、`fs.existsSync(...'subtitles-v1.md')`，並斷言 `subtitles-v3.md` 同時包含：前文不翻譯規則、說話者與音效標記保留括號並翻譯括號內文字、人名使用作品在台灣通行的官方譯名與 `title` 判斷作品。
     - 更新快取鍵測試中 `makeKey` 的 `promptVersion` 為 `'subtitles-v3'`。
   - 修改 `imt-lite/test/security-and-api.test.js` 第 194、483、484 行的 `subtitles-v2` 為 `subtitles-v3`。
   - 執行 `node --test test/subtitles.test.js test/security-and-api.test.js`，確認在未改程式前失敗。
2. **新增 `subtitles-v3.md`、更新 `subtitles.js`、刪除 `subtitles-v2.md`**：
   - 以 `imt-lite/prompts/subtitles-v2.md` 為基礎建立 `imt-lite/prompts/subtitles-v3.md`，調整三處：
     - `## 輸入` 的 `title` 說明補充：可用來判斷作品名稱與角色官方譯名，不要翻譯或輸出它。
     - `## 輸出規則` 第 5 條補充：句首或句中的說話者標記（例如 `（フリーレン）`）與音效／動作標記（例如 `（馬車の進行音）`、`（笑）`）一律保留括號並翻譯括號內文字，不可整段省略；純符號如 `♪` 照原樣保留。
     - `## 輸出規則` 第 6 條補充：人名與專有名詞優先採用該作品在台灣通行的官方譯名（可參考 `title` 判斷作品），且前後一致。
   - 修改 `imt-lite/subtitles.js` 第 13 行 `const PROMPT_VERSION = 'subtitles-v3';`（`PROMPT_FILE` 與 `makeKey` 皆自動使用 `PROMPT_VERSION`）。
   - 刪除 `imt-lite/prompts/subtitles-v2.md`。
3. **驗證 S1 通過（綠燈）**：
   - 執行 `node --test test/subtitles.test.js test/security-and-api.test.js` 確認全部通過。

### S2：伺服器 `translateSubtitles` 同鍵進行中工作共用

1. **先寫會失敗的測試（紅燈）**：
   - 在 `imt-lite/test/subtitles.test.js` 新增單元測試，覆蓋：
     - **基本共用**：兩筆相同輸入（含相同 `context`、`title`、`targetLang`）同時進入 `translateSubtitles`，`runClaude` 與 `cache.set` 只被呼叫 1 次，兩筆皆成功並各自取得對應 `cues`（`cached: false`），`history` 僅記 1 筆；完成後的第三筆命中磁碟快取（`cached: true`）。
     - **排隊中部分取消**：`concurrency=1`，先用另一把鍵卡住槽位；同一把鍵的 A、B 兩筆都在排隊（`queue.getStats().pending === 1`）。取消 A → A 立刻以 `CANCELLED` 拒絕、`A.cancel()` 回 `true`，佇列中工作不被取消；槽位釋放後 B 正常拿到譯文，`runClaude` 呼叫 1 次，`history` 記 1 筆成功。
     - **排隊中全部取消**：同上情境，A 與 B 接連取消 → 最後一個取消時真正取消佇列工作（`queue.getStats().pending === 0`），`runClaude` 0 次，`history` 0 筆，且 `inflight` 已清除（之後再送同鍵能正常執行）。
     - **執行中取消與新請求加入**：A 已開始執行 `runClaude` 後呼叫 `A.cancel()`（回 `false`，不中斷執行）；此時 B 送來同一把鍵 → 共用 A 的執行中工作，不啟動第二個 `claude`，完成後寫快取、B 拿到譯文、`history` 1 筆。
     - **失敗共用與清理**：共用的工作因 `TIMEOUT` 或排隊後 `ISOLATION_CHECK_FAILED` 失敗 → 兩筆都以相同錯誤拒絕，`history` 記 1 筆失敗，且 `inflight` 釋放（後續重送會重新執行）。
     - **佇列上限 `maxPending`**：`maxPending=1` 且佇列已滿時，與排隊中某筆「同鍵」的新請求仍可共用而不觸發 `QUEUE_FULL`；「不同鍵」的新請求仍回 `QUEUE_FULL`。
     - **設定快照隔離**：A（`sonnet`）進行中時將 `store` 模型改為 `haiku`，B 進來算出的快取鍵不同，不共用 A 的工作，各自以快照模型執行並寫入各自快取鍵與 `history`。
   - 在 `imt-lite/test/security-and-api.test.js` 新增端對端 HTTP 測試：兩筆相同 `POST /translate/subtitles` 並行送出時 `s.launches('json').length === 1`、回應皆 `200` 且 `X-Cache: MISS`、`history` 只有 1 筆；以及排隊中一方 `req.destroy()` 斷線不影響另一方拿到 `200`。
   - 執行 `node --test test/subtitles.test.js test/security-and-api.test.js`，確認新測試失敗。
2. **最小改動實作 `imt-lite/subtitles.js`**（共用工作的生命週期要**包住快取讀取**，否則「B 先讀到沒快取 → A 做完並清掉登記 → B 才繼續」會重複啟動 claude）：
   - 模組私有 `const inflightByQueue = new WeakMap();`，helper `getInflightMap(queue)` 依 `deps.queue` 取得／建立 `Map`（不改 `server.js`；各伺服器實例與各測試互不干擾）。
   - 快取鍵 `key` 改在取完設定快照後**同步**算好（它只用 `model`、`promptVersion`、`cacheInput(req)`，不需要等任何東西）。
   - 每一筆請求（等待者）的流程：
     1. `await ensureIsolation()`（維持現況：自檢不過連快取也不給）；`if (cancelled) throw cancelledError()`。
     2. **同一個同步區段內**查 `inflight.get(key)`：有 → 記一行 `翻譯共用進行中工作`、把自己加進 `entry.waiters`；沒有 → 建 `entry = { started: false, settled: false, waiters: new Set([waiter]), job: null }`、立刻 `inflight.set(key, entry)`、啟動「共用流程」。
     3. 等自己的 `waiter` 被結算（成功時把共用結果的 `data.cues[i].text` 配回自己的 `req.cues[i].id`）。
   - 共用流程（一個 entry 只跑一次，內部接住所有 rejection，不留未處理的拒絕）：
     1. `cache.get(key)`（讀取失敗照舊當成沒有快取）。命中且通過 `validate` → 以 `cached: true` 結算所有等待者、`history` 記一筆。
     2. 沒命中 → 若這時 `entry.waiters.size === 0`（全部在讀快取期間取消了）→ 直接收掉 entry，不進佇列、不記 `history`。否則 `entry.job = queue.enqueue(taskFn)`；`taskFn` 一開始設 `entry.started = true`，其餘（再確認自檢、`runClaude`、`cache.set`、log、成功或失敗各記一筆 `history`）照現有內容。
     3. 尚未進 `taskFn` 就被佇列拒絕（`QUEUE_FULL`／`SHUTTING_DOWN`）→ 記一筆失敗 `history`（`CANCELLED` 不記）。
     4. 結算一律走同一個出口：`entry.settled = true` → `inflight.get(key) === entry` 才 `delete` → 把結果或錯誤發給仍在 `entry.waiters` 裡的每一位。**`cache.set` 完成之後才收掉 entry**，所以後到的請求不是接上 entry，就是讀得到快取。
   - 個別請求的 `cancel()`（保留現有的重複取消防護，並確認呼叫者仍是有效等待者）：
     ```js
     if (cancelled) return false;                    // 同一筆取消第二次：不可再動共用工作
     if (!entry) { cancelled = true; return true; }  // 還在等自檢：進共用表前會檢查
     if (entry.settled || entry.started) return false;
     if (!entry.waiters.has(waiter)) return false;
     if (entry.waiters.size === 1 && entry.job && !entry.job.cancel()) return false;
     entry.waiters.delete(waiter);
     cancelled = true;
     waiter.reject(cancelledError());
     // 最後一位且已進佇列：佇列工作剛被取消，由共用流程的出口收掉 entry
     return true;
     ```
     - 執行中取消：`entry.started` 為 `true` → 回 `false`，工作照常跑完、寫快取、服務其他等待者（與現況相同）。
   - 補測試（接在步驟 1 的清單後）：
     - **快取讀取競態**：用可控制的 Promise 讓 B 的 `cache.get` 懸著；A 同鍵進來 → 兩筆最後都成功、`runClaude` 只 1 次。再做「A 整個做完並收掉 entry 之後 C 才進來」→ C 命中快取、`runClaude` 仍是 1 次。
     - **重複取消**：同鍵 A、B 都在排隊；A 連續取消兩次 → 第二次回 `false`，B 仍成功、`runClaude` 1 次。
     - **讀快取期間全部取消**：`cache.get` 懸著時唯一的等待者取消 → 放行 `cache.get`（沒命中）後 `queue.getStats().pending === 0`、`runClaude` 0 次、`history` 0 筆；之後同鍵再送能正常執行。
3. **驗證 S2 通過（綠燈）**：
   - 執行 `node --test test/subtitles.test.js test/security-and-api.test.js` 確認全部通過。

### S3：腳本排程器 `seek` 搶佔與版本升為 `0.3.1`

1. **先寫／更新測試確認失敗（紅燈）**：
   - 修改 `imt-lite/test/userscript-schedule.test.js`：
     - 更新原第 289 行 `seek` 測試並補齊案例：
       - **跳轉到 `pending` 段**：`start(mkChunks(6), 0)` 後 `[0, 1]` 在飛；`seek(4)` → `sent[0]` 與 `sent[1]` 皆被 `abort`（`aborted === 1`）、狀態退回 `pending`、立刻送出 `[4, 5]`（`order()` 為 `[0, 1, 4, 5]`，且 `4` 先送）、`queued` 為 `[0, 1, 2, 3]`。
       - **被 `abort` 的舊請求回呼不可當錯誤**：對已被 `abort` 的 `sent[0]` 觸發 `reject({ kind: 'abort' })`、`sent[1]` 觸發 `reject(E.auth)` 或遲到 `resolve(...)`（含 `0` 已重新送出並有新 `req` 的情況）→ 不觸發 `onChunk` 失敗、不觸發 `halt('auth')`、不打亂 `inFlight` 計數、不影響新送出的請求。
       - **不消耗重試／退避額度**：被 `seek` `abort` 退回 `pending` 的段再次送出後，遇到 `E.srvTimeout` 仍享有 1 次 3 秒重試，遇到 `E.queueFull` 仍享有完整 6 次退避。
       - **不誤搶佔**：`seek` 目標段為 `'inflight'`、`'done'`、`'waiting'` 或 `'failed'` 時，不 `abort` 目前在飛的請求，只依新位置重排 `pending`。
   - 修改 `imt-lite/test/userscript-static.test.js` 第 66、133 行版本斷言為 `0.3.1`。
   - 修改 `imt-lite/test/userscript-browser.test.js` 第 316 行 `data-imt-userscript` 斷言為 `'0.3.1'`。
   - 執行 `node --test test/userscript-schedule.test.js test/userscript-static.test.js test/userscript-browser.test.js`，確認新測試失敗。
2. **最小改動實作 `imt-lite/userscript/translate.user.js`**：
   - 第 4 行 `// @version      0.3.1`、第 32 行 `const VERSION = '0.3.1';`。
   - 修改 `createScheduler` 中的 `seek(currentChunk)`（約第 997–1002 行）：
     - 若 `!started || halted || chunks.length === 0` 直接返回。
     - `current = clampIndex(currentChunk, chunks.length);`
     - 若 `info[current] && info[current].status === 'pending'`：先將所有 `i !== current && info[i].status === 'inflight'` 的段解除綁定（`req = null`、`status = 'pending'`、`inFlight--`，保留 `retryUsed` 與 `backoffs`），收集舊 `req` 後再逐一 `try { r.abort(); } catch (e) { report(e); }`，並在每次呼叫後檢查 `if (myGen !== gen || halted) return;` 防重入。
     - 接著呼叫 `requeue(); pump();`（`planOrder` 保證 `current` 排首位並先送出）。
   - 確認 `settle(i, myGen, req, ok, payload)` 第 954 行 `if (!x || x.req !== req) return;` 保持以物件身分比對 `req`（每次 `dispatch` 建立新 `req` 物件，確保已解除綁定的舊回呼無論同步或非同步到達都會直接丟棄）。
   - 在 `sendChunk`（約第 2194–2228 行）加「這次傳輸已作廢」旗標：`let dead = false;`；回傳的 `abort()` **先**設 `dead = true` 再呼叫底層 `ctrl.abort()`；`gmRequest` 的回呼一進來先看 `if (dead) { reject({ kind: 'abort' }); return; }`，在這之前不寫 `S.chunkMeta`、不寫 `authKeyHash`、不發 `chunk-reply` 診斷。原因：搶佔不換 `S.gen`，被取消的舊請求若遲到成功或遲到 401，會在排程器的身分比對之前就先改到這兩個狀態。
   - 補測試（`imt-lite/test/userscript-browser.test.js`，用既有的瀏覽器替身）：同一段被搶佔後重送，舊請求遲到的成功回應與遲到的 401 都不改 `S.chunkMeta`、不讓腳本停在「通行碼不對」。
3. **驗證 S3 與全套件通過（綠燈）**：
   - 執行 `node --test test/userscript-schedule.test.js test/userscript-static.test.js test/userscript-browser.test.js`，再執行完整測試 `cd imt-lite && npm test`。

## 測試方式

1. **分項紅燈／綠燈驗證**（均在 `imt-lite/` 目錄下執行）：
   - S1：`node --test test/subtitles.test.js test/security-and-api.test.js`
   - S2：`node --test test/subtitles.test.js test/security-and-api.test.js`
   - S3：`node --test test/userscript-schedule.test.js test/userscript-static.test.js test/userscript-browser.test.js`
2. **完整自動測試套件**：
   - `cd imt-lite && npm test`（執行 `node --test test/*.test.js`），既有 256 項（未驗證：唯讀規劃階段未實際執行測試）加上本批新增測試全部通過，且無殘留假替身子行程或未處理拒絕。
3. **靜態與回歸檢查重點**：
   - `test/userscript-static.test.js` 確認純邏輯段不碰瀏覽器全域、標頭與 `VERSION` 均為 `0.3.1` 且檔內僅此兩處出現。
   - `test/userscript-route.test.js` 與 `test/security-and-api.test.js` 確認 `GET /userscript/translate.user.js` 與 `meta.userscriptVersion` 正常讀到新版本。
4. **真機驗收建議（非自動測試，未驗證）**：
   - 在 Edge 透過設定頁更新腳本至 `0.3.1` 後播放 Prime Video：
     - 檢查含句首全形括號說話者與音效標記的句子是否保留括號並翻譯內文，且跨段角色譯名一致。
     - 順便補驗上一批沒在真機遇到的情境：暫停中把 `currentTime` 設到另一句，確認我們的字幕跟著換、console 沒有 `native-captions` 的 `off`。
     - 跳轉分兩種情境各量一次，記下「跳轉時刻、腳本送出、伺服器收件（log 的翻譯開始）、字幕出現」四個時間：
       - **伺服器有空槽**（只跳一次）：預期新的目前段馬上被伺服器收下，等待約一段的翻譯時間。
       - **槽位被佔滿**（短時間連跳兩三次）：預期要多等一筆舊翻譯做完，這是已知限制，不算失敗；只確認沒有卡死、最後有字幕。
     - 若再跳回先前已開始執行的段，伺服器 log 顯示共用進行中工作或命中快取、不重複啟動 `claude`。
     - 「瀏覽器端一次只送一筆」目前只是從伺服器 log 推的假設（每筆都是 `active=1`），這次用上面四個時間確認或推翻，結果照實寫進報告。

## 不做什麼

- 不實作人名對照表／專有名詞詞彙表機制（另有決策）。
- 不修改 `createScheduler` 的預設 `maxInFlight`（維持 `2`）。
- 不修改伺服器預設並行數 `config.concurrency`（維持 `2`）或佇列 `DEFAULT_MAX_PENDING`（維持 `20`）。
- 不修改 `imt-lite/queue.js`、`imt-lite/history.js`、`imt-lite/cache.js`、`imt-lite/settings.html` 與 `imt-lite/prompts/subtitles-v1.md`。
- 不清除既有磁碟快取檔（`subtitles-v3` 納入快取鍵後舊 `subtitles-v2` 快取自然失效）。
- 不修改 `imt-lite/test/cache.test.js` 與 `imt-lite/test/settings-i18n.test.js` 中僅作為示範字串的 `'subtitles-v2'`／`'0.3.0'`。
- 不做歷史計畫檔 `plans/imt-lite-m2-primevideo.md` 的重寫。

## 風險與未知

- **S1 提示詞效果屬模型行為（未驗證）**：單元測試只能驗證提示詞文字與快取鍵升版，實際說話者括號保留率與台灣官方譯名一致性須以真機字幕實測確認；若作品 `title` 在 Prime Video 上為日文以外的譯名或抓不到 `title`，模型仍可能無法推斷官方譯名。
- **S2 進行中設定變動（僅改 `timeouts.subtitles`）**：目前快取鍵不含 `timeoutMs`，若第一筆正在執行時使用者只調整了 `timeouts.subtitles` 而未改模型，第二筆同鍵請求會共用第一筆（沿用第一筆的逾時設定），此屬預期取捨；若改動 `models.subtitles`，快取鍵不同則自然分開執行。
- **S2 與 S3 的交互作用（依實測情況）**：瀏覽器端一次只有一筆真的送到伺服器，所以跳轉當下伺服器最多只有 1 個 `claude` 在跑。`seek` 取消後，那一筆在伺服器照常跑完並寫快取（佔 1 個槽位），新的目前段送到時還有 1 個空槽位，會立刻開始 → 預期等待約一段的翻譯時間（實測單段 9–39 秒）。短時間內連續跳轉第二次時，兩個槽位都被前兩筆佔住，第三筆要等其中一筆做完。若使用者跳回剛被取消的那一段，S2 讓它直接接上還在跑的那一筆，不重跑。實際數字要真機複測。
- **取消後下一筆是否立刻送出（未驗證，S3 成敗關鍵）**：S3 假設 `GM_xmlhttpRequest` 的 `abort()` 會讓瀏覽器端排隊的下一筆馬上送出。若真機上取消後下一筆仍卡住（例如 Tampermonkey 內部要等前一筆的連線收尾），S3 無效。退路：把腳本的同時在飛數改成 1（跳轉時最多只排在 1 筆之後），屆時回報使用者再決定，不在本批自行加做。
- **S3 目標段處於 `waiting`（退避／重試冷卻中）**：本計畫保守設定僅在目標段為 `pending` 時才搶佔取消在飛請求，避免 `QUEUE_FULL` 退避期間因跳轉反覆取消並重送而加重伺服器負擔；若未來真機遇到使用者剛好跳到 `TIMEOUT` 等待 3 秒中的段落，該段會等 3 秒計時結束才排回佇列首位。
- **現有測試總數與環境基線（未驗證）**：因本輪為唯讀規劃、未執行 shell 指令，現有 256 項測試的實跑結果與耗時待實作階段執行 `cd imt-lite && npm test` 確認。

## 計畫審查紀錄
- Codex plan-review 一次（needs-attention，6 點）。採納 5 點：①共用工作的生命週期包住快取讀取（原設計在「讀到沒快取」與「前一筆收尾」之間會重複啟動 claude）②`cancel()` 保留重複取消防護並確認呼叫者仍是有效等待者 ③`sendChunk` 加作廢旗標，舊回呼不得寫 `S.chunkMeta`／`authKeyHash` ④真機驗收分「有空槽」「槽位佔滿」兩種情境，連線數列為待驗證假設 ⑤拿掉選填的 `deps.inflight`。
- 未採納 1 點：「同鍵等待者數量沒有上限、執行中斷線仍掛著等待者」。理由：伺服器只聽本機且要通行碼，等待者只多掛一份請求資料，翻譯結束（最長到逾時）就釋放；正常使用下數量＝使用者在一段翻譯時間內來回跳的次數。維持現有語意（執行中取消回 `false`），不加上限。
