# 整套測試偶發失敗（P14）

> 草案由 Antigravity 產出、Claude 修訂：pid 的界線改用「行程自己寫檔的時間」而不是「測試讀到的時間」；關機測試維持嚴格斷言、改成注入關機時限；殺樹測試保留的範圍與列行程時限改依實測；加上負向驗證與驗收次數。

## 既有知識
- wiki-search 搜「偶發 pid 測試埠 殘留行程 負載 逾時 並行」沒有本題結論，`plans/` 沒有同主題舊計畫。
- 命中 `docs/knowledge/pitfalls/windows-taskkill-tree.md`：Windows 會重用行程編號，認行程要用編號加建立時間；不用 `taskkill /T`。沿用。那頁寫「自動測試幾乎遇不到編號重用」，這次證明整套平行跑時常遇到（知識更新另外提案）。

## 目標
整套 `npm test` 在電腦忙碌時也穩定。只改 `yakuru/test/`、`yakuru/test-fixtures/`；不改產品程式、版本號、平行度。真的有殘留行程仍要失敗。

## 證據（修改前 faf6eb4：整套 2 輪、單檔加負載 2 輪）
| 失敗 | 根因 |
|---|---|
| claude「收尾」2/2 輪、security-and-api「收尾」1/2、claude「隔離自檢 reasonCode」1/2 | 只用 `process.kill(pid, 0)`。取樣顯示那些編號後來是 conhost／bash／powershell，不是假替身 |
| 關機類（selection-stream-http、webpage-http、write-http）`children.size` 1 !== 0 | 關機最多等 5 秒（`SHUTDOWN_WAIT_MS`），殺樹裡列行程也最多 5 秒；列行程一慢，關機先到時限 |
| claude「listProcesses」每輪 | 負載下列一次行程實測 3.8～6.2 秒（10 次），產品上限 5 秒。這筆驗的是解析，不是速度 |
| claude-pool「閒置 idleMs」1/2 | 400 ms 計時器從第二次 `take` 起算，`run()` 本身超過 400 ms，池子補滿又被收掉，測試才開始看 |
| 放大以上全部 | 一輪開約 1,170 次列行程的 powershell；多數來自 HTTP 測試每次 `startServer` 的自檢與關機 |

## 步驟
1. **`test-fixtures/fake-claude.js`**：`logLaunch` 加 `aliveAt: Date.now()`（行程自己寫，證明那一刻還活著）。`MAX_LIFE_MS` 預設 60 秒 → 180 秒：要長於「殺樹 37 秒＋殘留檢查 30 秒＋檢查裡再列一次 30 秒」，否則沒殺掉的假替身會自己退出，檢查就誤過。pid 檔格式不變，用檔案的修改時間當 `aliveAt`（寫檔時本體與孫行程都已建立）。
2. **新增 `test-fixtures/process-check.js`**
   - `fastKill(child)`：只結束本體。給不會生孫行程的假替身用，live-http 等檔已有同樣做法。
   - `patientKillTree(child, opts)`：產品的 `killTree`，`listTimeoutMs` 給 30 秒（實測最慢 6.2 秒的約 5 倍；只是上限，正常不會等到）。
   - `createPidWatch()`：記 `pid → 最晚的 aliveAt`；`addRows`、`addPidFile`、`add(pid, aliveAt)`；`waitGone(pid, ms)`、`waitAllGone(ms)`；`killIfSame(pid)`。
   - 判定：編號不存在 → 結束了。還存在 → 列一次行程；建立時間晚於 `aliveAt` → 編號被重用、原行程已結束；否則（含讀不到建立時間、列行程失敗）→ 當作還活著，等到期限後失敗，訊息印編號、名稱、建立時間、父編號。
3. **殘留檢查改用它**：claude、security-and-api、claude-pool、webpage-http、live-claude、image-manga、image-render、live-http（含收拾時 `process.kill(pid)`，改成確認是同一個行程才殺）。`tasklistHas` 一併換掉。
4. **減少不必要的列行程**：不測殺樹的 HTTP 測試注入 `killTree: fastKill`；`FAKE_CLAUDE_MODE: 'hang'`（會生孫行程）一律用 `patientKillTree`。security-and-api 的「排隊滿了…close()」與「逾時」走真的殺樹。claude.test.js 的 hang 與 killTree 測試維持真的殺樹；`isolation()` 除「init 正常」外用 `fastKill`。
5. **關機測試**：保留 `await close()` 之後立刻 `children.size === 0` 的嚴格斷言，注入 `shutdownWaitMs: 60000`，讓 `close()` 等「清完」這個狀態，不是等時間。各階段上限加起來要小於它：等本體 5＋列行程 30＋確認後代 2＝37 秒。
6. **listProcesses 測試**：傳 `timeoutMs: 30000`。這是唯一純調時限的一筆，依據是上面的實測。
7. **claude-pool 閒置測試**：用注入的 `spawnChild` 記下池子開過的行程，改驗累計啟動數（2 → 仍 2 → 4）與這些行程確實結束。
8. **`userscript-header-parsers.test.js`**：設定沒指到假替身，裝了 Claude 的電腦會真的啟動 claude 做自檢；改指到 fake-claude。
9. todo.md 列的其他偶發失敗：各自加負載重現；重現才修，沒重現寫「N 輪未重現」，不猜著改。

## 測試方式
- helper 自己的測試：真的不殺一個 sleeper → 判定殘留；殺掉 → 結束；建立時間晚於 `aliveAt` → 重用；讀不到建立時間、列行程失敗 → 不放行。
- 負向驗證：暫時讓殺樹什麼都不做，claude、security-and-api、claude-pool 的檢查要失敗並印出 node.exe（列行程另外拖慢時也一樣，證明不是靠假替身自己退出而過）；還原。
- 關機：注入拖 5.1 秒的列行程，修改前穩定失敗、修改後通過；再用拖 25 秒的跑一次，確認沒有新的期限競爭。
- 相關檔單跑、加負載跑；整套連跑 3 輪，加 CPU 負載再跑 2 輪。

## 不做什麼
不改 `claude.js`／`server.js` 的 5 秒；不加重試；不降平行度；不整理無關測試。

## 風險與未知
- 負載夠重時，其他短時限測試仍可能失敗，由驗收輪找出來，照步驟 9 處理。
- `server-main.test.js` 直接啟動伺服器，無法注入，照舊走真的殺樹。

## 計畫審查紀錄
- Codex 審計畫 1 次（2 條，都採納）：假替身 60 秒會自己退出，可能掩蓋沒殺掉 → 壽命改 180 秒並加負向案例；列行程與關機上限同為 60 秒仍會競爭 → 分成 30 與 60 秒。
- Codex 審程式：整份 1 次（1 條，收拾殘留時可能殺錯行程，已修）、驗收 1 次通過；後續的工具修正另審 1 次，沒有意見。

## 結果
- 最後版本整套 3 輪全過（各 4,079 筆過，CPU 52%、58%、83%）；加 16 個燒 CPU 的行程再跑 2 輪也全過（CPU 99%、100%）。
- 驗收途中另外查出並修好 4 處：instance 真行程測試只比編號、PLaMo 並行上限的算法、已結束的行程編號還查得到、圖片隔離測試假設 100 毫秒內做不完。
- 步驟 9 列的其他舊失敗，加負載 2 輪與每次整套都沒重現，沒有改。
