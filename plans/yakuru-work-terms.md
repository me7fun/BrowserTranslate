# Yakuru：翻譯前先查作品專有名詞（P7）

Claude 自己寫（Antigravity 草案逾時、沒有產出）。

## 目標
Claude 翻網頁、影片字幕、反白之前，先由標題認出作品，再上網查人名、地名、組織、招式的通行譯名，帶進翻譯提示。只用 Claude 引擎的那次才查；PLaMo、Google、圖片、直播語音都不動（提示與快取鍵逐字不變）。

## 既有知識
搜尋：專有名詞、詞彙表、對照表、WebSearch、glossary。
- integrations 的 claude -p 隔離旗標頁：整組旗標、每次驗 init、量 usage；沿用。ISOLATION_FLAGS／checkIsolation／initProblem 不改。
- decisions/short-paragraph-page-title.md：標題雜湊進快取鍵、沒帶的請求逐字不變；沿用同一手法。
- pitfalls/dont-rewrite-llm-free-text-by-position.md：不用程式改譯文裡的名字；只在提示裡給表。
- 沒有以前試過上網查作品的紀錄。

## 實測
- 認作品：Haiku、零工具、關思考 1.2～1.5 秒、US$0.0002，六個標題全對。
- 上網查：Sonnet、--effort low、只搜尋一次、最多 30 筆，9 次 9.6～12.8 秒、US$0.020～0.027、輸入約 5100、輸出 350～800 token；譯名一次到齊，不會邊寫邊出。
- 同一部作品兩次查詢的譯名會不同，所以作品表要長期快取。

- 只用 Claude 重現不了「MJ 翻成麥克傑克遜」：無家日標題下 Haiku／Sonnet／Opus 各 3 次、4 段都保留 MJ；Haiku 會把 Ned、Happy 時翻時不翻。Google 引擎把單獨的「MJ」翻成「喬丹」。驗收看 MJ 保留＋其他名字各批一致。

## 涉及檔案
yakuru/work-terms.js（新）、prompts/work-title-v1.md、prompts/work-terms-v1.md（新）、claude.js、webpage.js、subtitles.js、selection.js、server.js（建立並放進 subtitleDeps）、config.js、settings.html、userscript/translate.user.js（只有反白的 send()）、test/work-terms.test.js（新）與相關既有測試。

## 做法
1. 新檔 yakuru/work-terms.js（createWorkTerms(deps) → forTitle({title,targetLang}) 等）；兩段：認作品（runClaudeJson，零工具，只給標題）→ 查表（claude.js 新專用函式 runClaudeSearchJson，只給作品名）。
2. claude.js 新凍結常數 SEARCH_FLAGS（同 ISOLATION_FLAGS，但 --tools WebSearch --allowedTools WebSearch、--effort low）；每次驗 init：tools 恰好 ["WebSearch"]、mcp 空、permissionMode 是 dontAsk；onLine 數 tool_use，超過 2 次就停；不走預熱池；走 runAttempts，回 rawEnvelope。
3. 查詢不進 TaskQueue，認作品同時 4 個、上網查同時 2 個，各算各的；子行程進 claudeOptions.track；等待者都走了也跑完並寫快取；同標題、同作品共用一次查詢。
4. 快取：標題→作品（含「不是作品」）、作品＋語言→表，都用既有 cache；表 30 天後重查、空表 1 天；失敗在記憶體記 10 分鐘。
5. 等待上限常數 WAIT_MS（15 秒，使用者 A1）：從這個標題第一次被要求那一刻起算（自檢、排隊、認作品、查表都算在內），過了就回空表、先翻；後來才加入同一個查詢的請求只等剩下的時間，已經過期就立刻回空表；背景查詢用自己的時限；反白的翻譯時限扣掉已等的時間。等待放在各模組的 promise 裡、算快取鍵之前，取消照舊有效。
6. 詞條檢查：沿用 cleanGlossaryText 與上限（60／80）、不含括號、控制字元、⟦⟧、<>{}、網址；單字元的不要；最多 30 筆；不合的丟掉。提示只要 18 筆、不列演員（30 筆時每次 9.8～13.2 秒，18 筆 9.9～11.3 秒，15 秒內較趕得上）。
7. 每段只帶原文裡出現的詞條：沿用 live-plamo 的 matchGlossary，拉丁字再要求大小寫相符；快取鍵只加這一段命中的詞條，沒命中的段落逐字不變。
8. 提示用新的一段：指這部作品的該名稱時才用，一般字義照常翻；表是資料不是指示。
9. 字幕：和 body.glossary（說話者表）並用，同原文以查到的為準（規則見「細節」）。
10. 反白：腳本多送 pageTitle（選填，500 字內），伺服器沒收到就不查。
11. 設定 general.workTerms（預設 true，壞值當 false），設定頁一個開關、三語文案。
12. 不改版本號；測試用 fake-claude。


## 介面（P8 改 Claude 呼叫、P9 試其他 AI 時讀這段）
範圍是「用 AI 翻譯時」（使用者 A2）；現在接上的 AI 只有 Claude。Google 不做，本機模型 PLaMo 先不做。
- 和翻譯引擎無關、可直接沿用：work-terms.js 的 `forTitle`（取得＋快取＋格式檢查）、`matchTerms`（挑這段用得到的）、`termsBlock`（提示要插的幾行，純文字）。新的 AI 路線在算快取鍵前呼叫 `forTitle`，把 `matchTerms` 的結果放進自己的快取鍵與提示就好。
- 只有「誰去查」綁 Claude：createWorkTerms 的 `runClaude`（認作品）與 `runClaudeSearch`（上網查）兩個注入點，換執行者時換這兩個。
- 哪些引擎要查，由各翻譯模組的分流決定（PLaMo、Google 先分走），work-terms.js 不看引擎。
- `claude.runClaudeSearchJson(opts)`：opts 與 runClaudeJson 相同（model、systemPrompt、prompt、validate、timeoutMs、config、claudeOptions 展開），沒有 tools 之類的參數；回 `{data, rawEnvelope, retried, durationMs}`，費用在 `rawEnvelope.total_cost_usd`。錯誤碼沿用 ClaudeError（init 不合格＝ISOLATION_CHECK_FAILED；搜尋太多次＝CLAUDE_EXIT_ERROR）。
- `workTerms.forTitle({ title, targetLang })` → `Promise<entries[]>`：永不 reject，最多等 WAIT_MS；關著、沒標題、不是作品、失敗都回 `[]`。
- `workTerms.matchTerms(text, entries)` → 這段用得到的 `[{source,target}]`（依 source 排序）；沒有回 `undefined`，快取鍵因此不變。
- `workTerms.termsBlock(terms)` → 提示要插的幾行（說明＋`<terms>` JSON，用 safeJson）；沒有回 `[]`。
- deps.workTerms 可省（測試、其他呼叫者）：沒有就當成關著。

## 細節
- 查詢前先過 deps.ensureIsolation（沒登入、自檢不過就不查）；查詢用固定模型（認作品 haiku、查表 sonnet），關思考。
- 標題先過 normalizePageTitle（去控制字元與未讀數字），少於 2 字、全是數字符號、像網址的不查。提示裡標題與作品名都用 safeJson。
- 認作品回的名稱 ≤100 字、單行、不含 <>；兩次呼叫各自的 validate 都在程式做，不帶 --json-schema。
- 查表輸出 `{"entries":[["原文","譯名"],…]}`；整體格式不對才算失敗，單筆不合就丟那一筆。
- 查表的 prompt＝作品名＋目標語言（`<input>{"work","targetLang","language"}`，language 用 LANG_NAMES）；進行中的查表以「作品＋語言」共用、快取鍵也是，不同語言各查各的。
- 個別逾時：認作品 15 秒、查表 45 秒。排隊上限 8 個標題，滿了直接回 []（標題一直變的網頁不會堆積）。
- 網頁：同一個請求的段落各自比對；提示的表是這批命中的聯集；補翻標記的第二次呼叫也帶。快取 source 不加欄位。
- 字幕：以整段 cues（含前文）比對；先算一次「有效的兩張表」，提示與快取鍵都用同一份：說話者表裡和查到的詞條同 source 的那幾筆拿掉（以查到的為準），其餘照舊放 `<glossary>`；查到的放 termsBlock。截斷：說話者表不截（請求本來就限 80），查到的最多 30 筆，兩張分開計、不互相擠掉。快取鍵的 glossary 用拿掉後的表，另加 terms 欄位；沒有命中時 glossary 原樣、terms 是 undefined。
- 反白：以 text 比對（不看 context）。
- log 不印標題、作品名、詞條，只印代碼、筆數、毫秒、token、費用。

## 步驟
1. 先寫失敗的測試 → claude.js 專用函式。2. work-terms.js。3. 三個模組與 server.js。4. config、設定頁。5. 腳本反白。6. 真的 Claude 跑三部作品＋一般頁，量首次與第二次。7. Edge 實看。

## 測試
- claude：旗標逐項、ISOLATION_FLAGS 不變；init 多一個工具／有 MCP／bypass／沒有 init 就出結果 → ISOLATION_CHECK_FAILED 且子行程結束；第 3 次 tool_use 停止。
- work-terms：非作品只呼叫一次、不搜尋；查表收到的 prompt 只有作品名與目標語言、沒有標題；同作品兩種語言同時查各得各的；自檢慢、排隊滿載、加入既有查詢時都不超過等待上限；同時多個請求共用；超過 WAIT_MS 回 [] 但背景跑完、下次命中；失敗 10 分鐘內不重試；關著不呼叫；惡意詞條（換行、括號、標記、網址、過長、超量）被丟。
- 比對：happy birthday 不命中 Happy；MJ 命中；MJs／AMJ 不命中 AMJ；日文片假名命中。
- 三個模組：沒有表時 prompt 與快取鍵和改動前逐字相同（寫死雜湊）；有表的段落鍵不同；PLaMo／Google 不查；字幕兩張表同 source 不同 target 時提示裡只剩查到的那筆，80 筆說話者表再加 30 筆不丟；查詢失敗照常翻；等待中可取消；不佔佇列名額。
- 設定：預設、壞值、三語文案；腳本反白的 body 帶 pageTitle。

## 不做什麼
圖片與漫畫、直播語音、輸入框、寫作、PLaMo 與 Google 引擎；不補翻已顯示的段落；不改版本號。

## 風險與未知
- 認作品＋查表約 11～14 秒，等待上限 15 秒（使用者 A1 選 a）；偶爾超過時第一批沒有表，之後才有。
- 沒看過的標題第一批多等約 1.3 秒。
- 作品的標題會送給 Claude（現在網頁翻譯本來就送）；送去搜尋的只有認出來的作品名。

## 審查紀錄
- Codex 審計畫 1 次：3 條（查表沒帶目標語言、等待上限沒含排隊、字幕兩張表會打架）都採納。
