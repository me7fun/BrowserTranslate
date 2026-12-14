# 各功能補上 Google 免費翻譯（反白、輸入框、影片字幕、直播字幕、寫作輔助的「翻譯」）

> 計畫由 Claude 撰寫：唯讀調查 origin/main 6771764（程式 0.16.6、腳本 0.15.61）後整理。範圍照主對話已定的 6 點，不擴大；實作細節 D1–D7 已定案，列在最後。

## 目標
1. 反白翻譯（selection）、輸入框翻譯（input）、影片字幕（subtitles）、直播字幕（live）可以選「Google 翻譯（免費，內容送到 Google）」。
2. 寫作輔助（write）也可以選 Google，但只有「翻譯」（action=translate）能用；潤飾（polish）、照要點寫或回覆（compose）在選 Google 時停用並說明原因（需要 Claude）。
3. 每個功能的回應格式不變；Google 給不出來的欄位照下面各節的規則補。
4. Google 失敗時回固定錯誤碼、畫面說清楚，**不靜默改用別的引擎**。
5. Claude 不能用時的自動備援規則不變：設定是 Claude 的反白、輸入框、字幕、直播**不會**被自動送去 Google；只有使用者自己選了 Google 才送。
6. README 的引擎表、隱私段、已知限制同步。

## 現況（實查，行號以 6771764 為準）

### 引擎選擇與分派（伺服器）
- 白名單：`config.js:15` `PLAMO_TASKS=['webpage','selection','input','subtitles']`、`config.js:17-18` `GOOGLE_MODEL='google'`、`GOOGLE_TASKS=['webpage']`；`config.js:412` 驗 `models.<用途>` 時，用途在 `PLAMO_TASKS`／`GOOGLE_TASKS` 才多收 `'plamo'`／`'google'`。直播字幕的引擎**不在** `models.live`，而是 `live.engine`：`config.js:46` `LIVE_ENGINES=['claude','plamo']`、`config.js:533` 驗證、預設 `config.js:167` `'claude'`。
- `server.js:571-575` `configuredEngine`：直播讀 `live.engine`（只認 `'plamo'`，其餘當 `'claude'`）；人名對照表（glossary）＝`models.subtitles`，字幕是 PLaMo 時改 `GLOSSARY_FALLBACK_MODEL`（`glossary.js:28` `'sonnet'`），**字幕是 Google 時會把 `'google'` 當 Claude 模型名**（`server.js:573`、`glossary.js:202`）。
- `server.js:577-584` `engineFor` → `claude-state.js:31-36` `effectiveEngine`：只有設定值是 Claude（`isClaude`，`claude-state.js:29`）且狀態是沒裝／沒登入才換；網頁換 Google、`PLAMO_FALLBACK_TASKS`（`claude-state.js:22`：反白、輸入框、字幕、直播）換 PLaMo。**設定值是 `'google'` 時 `isClaude` 為 false → 原樣回 `'google'`**，所以「使用者自己選 Google」與「備援」天然分開，這個檔不必改邏輯。
- `server.js:613-655` `runFeature`：只有備援時才塞 `deps.engine`；沒備援時各模組自己讀 `settings.models.<用途>`。
- 依賴：`server.js:664` `subtitleDeps` 有 `google: googleTranslator`（反白、字幕、網頁共用）；`server.js:666` `inputDeps` **沒有 google**；`server.js:668` `writeDeps` **沒有 google 也沒有 plamo**。`googleTranslator` 在 `server.js:521` 建立（`maxConcurrent` 用預設 4，全伺服器共用）。
- 對外錯誤：`server.js:156-161` `describeError` 只看 `err.status` 或 `STATUS_BY_CODE`（`server.js:52`，只有 3 個碼）；沒有 status 的錯誤一律 500 INTERNAL_ERROR。

### 各功能（處理函式 → 模組 → 格式 → 快取）
| 功能 | 處理函式 | 模組與分派點 | 回應格式 | 快取鍵含引擎？ |
|---|---|---|---|---|
| 反白 | `server.js:808-825` `handleTranslateSelection`；串流 `server.js:847-933` start／poll／cancel | `selection.js:421-505` `translateSelection`，`selection.js:431` 讀模型、`:434` PLaMo 分支 → `selection.js:522-580` | `{ kind:'text', translation }` 或 `{ kind:'word', translation, reading, senses[] }`（`selection.js:107-131`）；PLaMo 另加 `dictionary:false`；備援加 `fallback` | 是：`selection.js:79-83` `selectionCacheKey` → `makeKey({task, model, …})`（`cache.js:27-30`，model 進雜湊）。Claude 鍵含 context 雜湊、thinking；PLaMo 鍵不含 context、加詞彙表指紋 |
| 輸入框 | `server.js:937-955` `handleTranslateInput` | `input.js:150-235`，`input.js:160` 讀模型、`:164` PLaMo 分支 → `input.js:248-286` | `{ translation, sameLang }`（`input.js:85-98`）；PLaMo 的 sameLang＝譯文與原文相同（`input.js:266`） | **不快取、不記紀錄**（`input.js:5-6`，隱私規則） |
| 寫作 | `server.js:960-978` `handleWrite` | `write.js:160-…` `writeText`，`write.js:171` 直接讀 `settings.models.write`，**沒有 deps.engine、沒有任何非 Claude 分支** | `{ text }`（`write.js:105-112`） | 不快取、不記紀錄（`write.js:14-16`） |
| 影片字幕 | `server.js:760-779` 同步、`server.js:1154` 號碼牌（`makeTicketHandlers`，deps 預設 `subtitleDeps`） | `subtitles.js:370-…` `translateSubtitles`，`subtitles.js:379` 讀模型、`:383` PLaMo 分支 → `subtitles.js:507-621` | `{ cues:[{id,text}] }` 逐句對應（`subtitles.js:167-183` 驗證器） | 是：`subtitles.js:394` `makeKey({task, model, …, input: cacheInput})`；`cacheInput`（`subtitles.js:154-163`）含 cues、title、targetLang、context、glossary、thinking |
| 人名對照表 | `server.js:1168-1198` `handleTranslateGlossary`（Claude 沒裝／沒登入時回空表 `{entries:[]}`） | `glossary.js:194-…` | `{ entries }` | 含 model |
| 直播 | `server.js:991-998` `handleLiveStart`（會話開始時 `engineFor('live')`）；chunk／poll／stop 在 `server.js:999-1020` | `live.js:783-847` `start`：`live.js:790-791` 只認 `'plamo'｜'claude'`；`live.js:700-737` `pump`（Claude，常駐隔離 claude，`live-claude.js`）、`live.js:745-777` `pumpPlamo`（`live-plamo.js`）；`live.js:328-353` `publicState` | 會話狀態 `{ sessionId, state, errorCode, whisperState, device, fallback? }`；poll 項目 `{ src, dst, lang, skipped, reason?, error?, audioMs, … }` | 不快取、不記紀錄（`live.js:5`） |

- PLaMo 給不出來的欄位怎麼處理（Google 照抄同一套）：反白沒有字典模式，一律 `kind:'text'`＋`dictionary:false`（`selection.js:515-516`）；輸入框 sameLang 用「譯文＝原文」判斷（`input.js:243`）；字幕一句翻不出來 → 那句顯示原文、整段不寫快取（`subtitles.js:566-575、584-590`）；直播單句失敗 → `dst`＝原文、不帶 error（`live.js:756-763`）；直播語氣詞與「原文就是目標語言」先過濾（`live-plamo.js:916-920`，`isFillerOnly` 來自 `plamo-check.js`、`sameLanguage` 在 `live-plamo.js:141` 未匯出）；PLaMo 路線一律不經 Claude 隔離自檢與 TaskQueue。
- 直播字幕的引擎在哪選：設定頁「直播字幕」分頁的「翻譯模型」下拉（`settings.html:6693-6721` `ddLiveModel`／`renderLiveModel`）和「模型」分頁的直播下拉是**同一個設定、同一套對映**（`settings.html:6161-6173` `modelValue`／`modelPatch`：選 PLaMo＝`live.engine:'plamo'`，選 Claude 模型＝`models.live`＋`live.engine:'claude'`）。

### 網頁翻譯的 Google 路線（範本）
- 分派：`webpage.js:979`／`:1017` `model = deps.engine || settings.models.webpage`，`webpage.js:1024` → `translateWebpageGoogle`（`webpage.js:1388-1625`）：不經隔離自檢與佇列、不給部分進度；批內去重 → 逐段查快取（`paragraphKey` 的 model＝`'google'`，`webpage.js:498-500`）→ 未命中整批 `deps.google.translateBatch` → `fromHtml` 解回、檢查 → 目標 zh-TW 時含簡體字的段再送一次 `sl=zh-CN, tl=zh-TW`（`toHant`，`webpage.js:1507-1567`，最多 `HANT_ROUNDS=3` 輪，失敗保留原譯文）→ 合格才寫快取；整批錯誤整個請求失敗。
- 錯誤表：`webpage.js:628-631` `GOOGLE_UNAVAILABLE`（502）、`GOOGLE_RATE_LIMITED`（503）、`GOOGLE_BAD_RESPONSE`（502），另有 `TIMEOUT`（504）、`CANCELLED`、`SHUTTING_DOWN`。**其他模組的 `PUBLIC_ERRORS`（`selection.js:237-253`、`input.js:102-118`、`write.js:115-…`）都沒有 GOOGLE_*；字幕的 `httpError`（`plamo-translate.js:79-89`）也沒有**。
- `google-translate.js` 介面：`createGoogleTranslator({ fetch, maxConcurrent=4, shutdownSignal, now, log })` → `{ translateBatch(texts, { targetLang, signal, timeoutMs, format:'text'|'html', sourceLang='auto', stats }) }`（`google-translate.js:139`、`:274-282`、`:293-306`）。
  - 切塊：每塊 ≤ 50 段、≤ 1800 字（`:31-32`、`chunkTexts :42-58`），塊與塊**依序**送；全伺服器同時最多 4 個請求在途（`acquire`／`release`，`:150-174`，先來先服務、沒有優先權）。
  - 端點：`format:'html'` 先送主端點 `translate-pa…/translateHtml`（網頁翻譯元件的公開金鑰），失敗用剩下時間退回免費端點 `translate_a/t?client=gtx` 一次；`format:'text'` **直接走免費端點**（主端點只收 html，`:7-9`）。
  - 冷卻：免費端點 429 → `GOOGLE_RATE_LIMITED`，之後 30 秒（`RATE_LIMIT_COOLDOWN_MS`，`:33`）要送免費端點的塊直接回這個碼；主端點的端點層級失敗也冷卻 30 秒（規則見 `:10-17`）。免費端點遇 `GOOGLE_UNAVAILABLE` 同一塊重試 1 次（`runChunk`，`:309-…`）。
  - 失敗時錯誤帶 `partial`（已翻好的塊）；log 只記代碼、段數、字數、毫秒。
  - 偵測到的原文語言：兩個端點的回應都有（主端點 `[[譯文…],[語言…]]`、免費端點 `[s, lang]`），但 `parsePaResponse`／`parseResponse`（`:76-104`）**丟掉了**，目前拿不到。
- html 轉換：`google-html.js:28` `toHtml`（跳脫 `& < >`、換行→`<br>`；`⟦k⟧` 會變標籤，所以本來就含 `⟦⟧` 的純文字要走 text 格式，`webpage.js:1454-1455` 同一規則）、`:98` `fromHtml`、`:159` `looksSimplified`。

### 設定頁（`settings.html`）
- 下拉選項：`modelOptions`（`settings.html:6181-6191`）＝Claude 模型＋（`plamoSelectable`）PLaMo＋（`meta.googleTasks` 含這個用途）`model.google`。所以**把用途加進 `GOOGLE_TASKS`，反白、輸入框、字幕、寫作的下拉就自動多出 Google**；直播要另外處理（值在 `live.engine`，`modelValue`／`modelPatch` 只認 plamo）。
- 三語鍵：`model.google`（`:2894`／`:3870`／`:4846`）、`models.googleNote`（`:2895`／`:3871`／`:4847`，寫死「網頁翻譯選了…」）、`google.thinkingNA`（`:2896`／`:3872`／`:4848`，寫死網頁）、`err.GOOGLE_*`（`:2543-2545` 等）。只對網頁顯示：`m-google-note`（`:1740`、`:6206`）、`wp-thinking-na-google`（`:907`、`:6508`）。思考開關的「不適用」只認 PLaMo：`markThinkingNA`（`:6258`；字幕 `:6436`、反白 `:6564`）；寫作的思考開關 `sw-wrt-thinking`（`:1246-1252`）沒有「不適用」說明。
- Claude 標示：`claudeOnlyTask`（`:8034-8037`，已看 googleTasks）、`renderClaudeMarks`（`:8040-8051`：`wrt-claude-gate` 沒裝就顯示、`live-claude-gate` 只排除 plamo）、`claudeUsesTask`（`:8259-8262`，已排除 google）。
- 寫死「只有網頁能選 Google」的文案：`claude.envNotice`／`claude.envNoticeRecheck`（`:2610`、`:2612`）、`claude.needLive`（`:2614`）、`gs.s4Desc`（`:2634`）、`gs.engineMissing`（`:2637`），英日文對應各一份。
- `/api/settings` 的 meta：`server.js:1228-1233` `plamoTasks`、`googleTasks`、`webpageModels`（`webpageModelsOf`，`server.js:1409-1417`）、`webpageEngine`。

### 腳本（`userscript/translate.user.js`）
- 懸浮球面板的「翻譯模型」下拉**只有網頁翻譯**（`WEB_MODEL_LIST`／`webModelsOf`，`:4243-4254`，讀 `meta.webpageModels`）；其他功能腳本不知道也不需要知道引擎。網頁用 Google 時的行內規則（`:14404` 單一單位也送、`:16377-16381` 不送分頁標題）只跟網頁有關，這次不動。
- 錯誤對應：`STOP_REASON_BY_CODE`（`:949-966`）已把 `GOOGLE_UNAVAILABLE`／`GOOGLE_BAD_RESPONSE` 當停止原因 `'google'`；`classifyError`（`:1001-1008`）把 `GOOGLE_RATE_LIMITED` 當 backoff。但：
  - 影片字幕的提示 `toastKeyForStatus`（`:3066-3080`）**沒有 `'google'`** → 字幕選 Google 而 Google 掛掉時會**停下卻不提示**。
  - 反白 `selectionOutcome`（`:4541-4566`）、輸入框 `inputOutcome`（`:4841-4866`）、寫作 `writeOutcome`（`:4963-4986`）都**不認 GOOGLE_***，只會顯示一般的「翻譯失敗」。
  - 直播 `LIVE_ERROR_KEYS`（`:5178-5190`）沒有 GOOGLE_*；`liveStatusOf`（`:5605-5611`）不認得的錯誤碼當「稍後自動重試」；帶 `error` 的項目不顯示（`:5594`）。
- 寫作面板：`writeSettingsView`（`:4897-4915`）**沒有讀 `models.write`**；設定快照 `settingsCacheFrom`（`:4317-4345`）的 models 只存 webpage；動作預設 `polish`／`compose`（`:12529`）。
- 提示字串：`googleUnavailable`（`:2112`／`:2297`／`:2474`）已有三語。
- 版本：`@version 0.15.61`（`:4`）、`VERSION`（`:27`）；外殼 `SHELL_VERSION=4`（`:5636`），這次不碰外殼。
- 腳本相容下限：`server.js:115` `MIN_SCRIPT_VERSION='0.15.46'`、`server.js:130` `CLAUDE_FALLBACK_SCRIPT_VERSION='0.15.61'`。

### 既有測試
- Google 替身：模組層直接給 `deps.google = { translateBatch }`（`test/webpage-google.test.js:15-37`）；HTTP 層用 `createServer({ googleFetch })`（`server.js:322`、`test/webpage-google-http.test.js:36-52`，回 `{ status, text() }`）；`test/google-translate.test.js` 測端點、分塊、冷卻。
- PLaMo 各功能路線的範本：`test/plamo-routes.test.js`（白名單 `:113`、反白 `:197`、輸入框 `:224`、字幕 `:234`、對照表 `:259`、錯誤碼 `:273`）；腳本端 `test/userscript-plamo.test.js`。
- 會跟著改的斷言：`test/security-and-api.test.js:321`（meta 的 `googleTasks: ['webpage']`）、`test/settings-i18n.test.js:2765-2772`（「其他用途沒有 Google」）、`:5573`、`:5896`；`test/claude-fallback-http.test.js:136`（沒登入時反白、輸入框、字幕回 CLAUDE_NOT_LOGGED_IN，不改 Google——**必須照舊通過**）。

### README
- `README.md:3`（英文摘要：Google 只有網頁）、`:12`、`:82-92` 引擎表（反白、輸入框、寫作、字幕、直播的 Google 欄都是「—」）、`:96`、`:103` 隱私段（「寫作輔助與圖片翻譯一律只用 Claude，不會改送 Google」「只有兩種情況會用」）、`:105`（直播轉出的文字交給 Claude 或 PLaMo）、`:127-129` 已知限制。

## 步驟

### 0. 動手前量測（結果寫進本計畫尾端再寫程式）
用 scratchpad 裡的一次性腳本（不進 repo）、固定的公開英日文例句，量 Google 兩個端點在「直播字幕的頻率」下會不會被擋：
- 主端點（html）與免費端點（text）各自：每 2 秒 1 句、連續 10 分鐘；再一次每 0.5 秒 1 句、連續 2 分鐘。記每次的 HTTP 狀態、毫秒、有沒有 429／403。
- 量到會被擋 → 回報主對話，調整下面 3.5 的節流常數後才動手；沒被擋就照下面的預設值。
- 不送任何使用者內容；不碰 8787。

### 1. 共用：Google 純文字翻譯小模組（新檔 `google-text.js`）
- 匯出 `GOOGLE_PUBLIC`（從 `webpage.js:628-631` 搬出：三個 GOOGLE_* 的 [狀態, 固定訊息]），`webpage.js` 改成 `...GOOGLE_PUBLIC`（內容逐字不變）。
- 匯出 `translatePlain(google, texts, { targetLang, signal, timeoutMs, urgent })` → 同順序的譯文陣列（空白或解不回來的位置是 `null`），規則：
  - 沒有 `⟦⟧` 的段 → `toHtml` 後用 `format:'html'`（走主端點，被擋的機會較低）；含 `⟦` 或 `⟧` 的段 → `format:'text'`（同網頁的規則）。**只有 html 那組的結果過 `fromHtml(dst, targetLang, src)`；text 那組的結果照網頁翻譯 text 分支的做法原樣使用、不過 `fromHtml`**（`fromHtml` 遇到文字裡的 `⟦⟧` 或 `<>` 會回 null，會把正常譯文弄丟）。兩組**依序**送、不同時送。測試：原文含 `⟦`、`<`、`&` 的句子譯文不是 null、符號還在。
  - 目標 zh-TW：含簡體字的段再送一次 `sl=zh-CN`（照 `webpage.js` `toHant` 的規則簡化成一輪；失敗保留原譯文；取消／關機往外丟）。
  - 錯誤原樣往外丟（GOOGLE_*、TIMEOUT、CANCELLED、SHUTTING_DOWN）。
- 匯出 `sameLanguage`（從 `live-plamo.js:141` 搬來或改由它匯出，兩邊共用）。
- `google-translate.js`：`translateBatch` 加選填 `urgent:true` → `acquire` 排隊時插到等待佇列最前面（直播、反白、輸入框、寫作用；網頁、字幕不帶）。其餘行為不變。

### 2. 設定白名單與 meta（`config.js`、`server.js`、`claude-state.js` 只改註解）
- `config.js:18` `GOOGLE_TASKS = ['webpage','selection','input','subtitles','write']`（`models.<用途>` 可設 `'google'`；`image`、`live` 不在內——`models.live` 仍只收 Claude 模型）。
- `config.js:46` `LIVE_ENGINES = ['claude','plamo','google']`；註解同步。
- `server.js:1229` meta 的 `googleTasks` 改送 `[...GOOGLE_TASKS, 'live']`（設定頁靠它決定直播下拉要不要列 Google；舊伺服器沒有 `'live'` → 不列）。
- `server.js:571-575` `configuredEngine('live')` 回 `cfg.live.engine`（`'claude'｜'plamo'｜'google'`，不認得當 `'claude'`）；`configuredEngine('glossary')` 在字幕是 Google 時回 `null`（見 2.1）。
- `server.js:666`、`:668`：`inputDeps`、`writeDeps` 加 `google: googleTranslator`。
- `claude-state.js`：邏輯不改（設定值是 `'google'` 本來就不會被換）；只把檔頭與 `:21` 的註解補一句「使用者自己選的 Google 不算備援，也不會因 Claude 不可用而換走」。

#### 2.1 人名對照表
- `server.js:1168` `handleTranslateGlossary`：`models.subtitles === 'google'` 時先驗請求、直接回 `{ entries: [] }`（同既有 `skip()`，不呼叫 claude、不寫快取）。理由：Google 用不到對照表，而且使用者選 Google 時不該把片名與人名送 Claude。
- `glossary.js:202` 防禦：模型是 `'google'` 時丟固定錯誤（不該走到）。

### 3. 各功能的 Google 分支（回應格式全部不變）

#### 3.1 反白（`selection.js`）
- `translateSelection`（`:434` PLaMo 分支後）加 `if (model === GOOGLE_MODEL) return translateSelectionGoogle(req, deps, { settings, timeoutMs, log })`。
- 新函式 `translateSelectionGoogle`（照 `translateSelectionPlamo` 的骨架）：
  - 不經 `ensureIsolation`、不進佇列、沒有同鍵共用；`progress()` 固定 `{ rev:0, text:null }`（串流 start／poll 一次回終結結果）。
  - 快取鍵：`selectionCacheKey({ model:'google', targetLang, text })`（不含 context、thinking、詞彙表）；讀快取用既有 `readCachedResult`，只收 `kind:'text'`。
  - 給不出來的欄位：沒有字典模式 → 一律 `{ kind:'text', translation, dictionary:false }`（`dictionary` 在回應時才加，快取只存 `{kind, translation}`，同 PLaMo）。context 不送。
  - `translatePlain(deps.google, [req.text], { urgent:true, timeoutMs })`；譯文空白 → `GOOGLE_BAD_RESPONSE`、不寫快取。
  - 紀錄（history）記一筆 model `'google'`。
- `PUBLIC_ERRORS`（`:237-253`）加 `...GOOGLE_PUBLIC`。

#### 3.2 輸入框（`input.js`）
- `translateInput`（`:164` 後）加 Google 分支 → 新函式 `translateInputGoogle`（照 `translateInputPlamo`）：不快取、不記紀錄（隱私規則照舊）；`sameLang`＝譯文 trim 後等於原文（同 PLaMo，已定案 D5）；`{ translation: sameLang ? 原文 : 譯文, sameLang }`。
- `PUBLIC_ERRORS`（`:102-118`）加 `...GOOGLE_PUBLIC`。

#### 3.3 寫作輔助（`write.js`）
- `writeText`（`:171` 讀到 model 之後、自檢之前）：
  - `model === 'google'` 且 `action !== 'translate'` → 同步丟 `HttpError(400, 'WRITE_ACTION_NEEDS_CLAUDE', '選了 Google 翻譯時只能用「翻譯」；潤飾、照要點寫需要 Claude')`（不送任何內容出去）。
  - `model === 'google'` 且 `action === 'translate'` → 新函式 `writeTranslateGoogle`：不經自檢與佇列、不快取、不記紀錄；只送 `text`（`reference`、`tone` 不適用、不送）；輸出語言：`targetLang` 不是 `auto` 就照它；是 `auto` 時照 `prompts/write-v1.md:25-29` 的規則「中文翻成英文，否則翻成繁中」，判斷方式已定案 D1；回 `{ result: { text } }`。
- `PUBLIC_ERRORS` 加 `...GOOGLE_PUBLIC` 與 `WRITE_ACTION_NEEDS_CLAUDE`。

#### 3.4 影片字幕（`subtitles.js`）
- `translateSubtitles`（`:383` 後）加 `if (model === 'google' && req.cues.length) return translateSubtitlesGoogle(...)`（延遲載入 `google-text.js`，同 PLaMo 避免循環引用）。
- 新函式 `translateSubtitlesGoogle`（照 `translateSubtitlesPlamo`）：
  - 快取鍵：`makeKey({ task, model:'google', promptVersion: PROMPT_VERSION, input: { cues: req.cues, targetLang } })`——不含 title、context、glossary、thinking（Google 都用不到）；cues 含 id（讀快取用既有 `makeOutputValidator` 驗 id 與句數）。
  - 空白句原樣；其餘整段一次 `translatePlain(..., { timeoutMs: timeouts.subtitles*1000 })`（不帶 urgent；號碼牌的 `promote()` 回 false）。
  - 給不出來的：前文、人名對照表、思考 → 不用。某句譯文空白 → 那句顯示原文、整段不寫快取（同 PLaMo）。
  - 整批錯誤 → 帶 status 的錯誤：新增 `googleHttpError(err)`（GOOGLE_* 用 `GOOGLE_PUBLIC`，TIMEOUT／QUEUE_FULL／SHUTTING_DOWN 用 `plamo-translate.js:78` 同一張表，CANCELLED 不帶 status）。不改用其他引擎。
  - 紀錄記一筆 model `'google'`。

#### 3.5 直播字幕（`live.js`、`server.js`）
- `server.js:991-998` `handleLiveStart`：`engineFor('live')` 已會回 `'google'`（步驟 2），原樣交給 `liveService.start`。
- `live.js:790-791` `start`：`configured` 與 `ctx.engine` 都多認 `'google'`；Google 會話 `iso:'ok'`（不等 Claude 自檢、不暖機）；`maintenance(engine)` 照舊只看 Whisper。
- `live.js:328-353` `publicState`：Google 會話＝Whisper 的狀態（ready／loading／standby／error 同 Claude 路線的後半段）。
- `live.js:700` `pump`：`s.engine === 'google'` → 新函式 `pumpGoogle(s)`：
  - **一次只有一批在途**；在途時新來的句子留在既有的 `claudeQueue`（上限 `claudeBacklog` 4 句，溢出照舊丟最舊、回 `LIVE_DROPPED`）。下一輪把佇列裡的句子**併成一批**送（`translatePlain(..., { urgent:true, signal, timeoutMs: LIVE_GOOGLE_TIMEOUT_MS })`，預設 8 秒）。
  - **一批不等於一個 HTTP 請求**：一批可能因為分塊、主端點失敗改走免費端點、重試、html／text 兩組、簡轉繁而送出多個請求。直播一批最多 4 句短句，正常是 1 個請求（有簡體再多 1 個）；`translatePlain` 內部各組依序送，所以同一個會話同時最多 1 個 HTTP 請求在途。批與批之間至少隔 `LIVE_GOOGLE_MIN_GAP_MS`（預設 500 ms，步驟 0 量完再定）——這是「批」的間隔，不保證每個 HTTP 請求之間的間隔；步驟 0 與 log 都以實際 HTTP 請求數計（`googleReqs=`）。
  - **會話結束要取消**：會話多一個 `s.googleAbort`（`AbortController`）與間隔計時器的把手；`invalidate()`（`:442`）除了清 `claudeQueue`，也 `abort('CANCELLED')` 並清計時器；`translatePlain` 帶這個 `signal`（排隊等名額時被取消就不送）。`await` 回來先看 `s.valid`，不成立就不 `pushItem`。測試：停止／停用／被新會話取代之後，替身 Google 不再收到請求，等名額中的那批也不送。
  - **一般影片的進度**：在途的那批放在 `s.curBatch`（陣列，送出前設、結束後清空）；`settledOf()`（`:410-413`）改成看 `[s.curJob, ...s.curBatch, ...s.claudeQueue]`，翻譯中的句子照舊卡住 settled。測試：vod 模式下一批在途時 settled 不超過那批最早一句的位置。
  - 先過濾：語氣詞（`isFillerOnly`）→ `skipped`、`reason:'noise'`；Whisper 判的語言等於目標語言（`sameLanguage`，zh→zh-TW 例外照 PLaMo）→ `skipped`、`reason:'target-lang'`。
  - 成功：`pushItem(s, { src, dst, lang, skipped:false, audioMs, …span })`，格式同 PLaMo。
  - 單句譯文是 `null` 或空白：那一句 `dst`＝原文（不出空字幕）。
  - 失敗的批＝丟出 GOOGLE_*／`TIMEOUT`／`QUEUE_FULL`，或送出去的句子全部是 `null`：這批每一句 `dst`＝原文（同 PLaMo，不帶 error），連續失敗數＋1；有任何一句翻出來就歸零。`CANCELLED`／`SHUTTING_DOWN` 不算失敗、不出字幕。
  - 結束條件（已定案 D2）：連續 3 批失敗，或收到 `GOOGLE_RATE_LIMITED` → `s.errorCode` 設成最後一次的 GOOGLE_* 碼；最後一次不是 GOOGLE_*（逾時、全部 null）就設 `GOOGLE_UNAVAILABLE`——**不沿用 `TIMEOUT`**（腳本對 `TIMEOUT` 是自動重開，會繞過結束）。會話結束並提示；**不改用 Claude 或 PLaMo**。
  - 暫定字幕：Google 會話只出原文（同 Claude 路線，不送暫定翻譯，避免請求數倍增）。
  - log：`event=sentence engine=google result=… googleMs=… batch=<句數>`，不記文字。

### 4. 腳本（`userscript/translate.user.js`）→ 0.15.62
- 新提示鍵三語：`googleRateLimited`（「Google 翻譯暫時限制了請求次數，請稍後再試」）、`wrtGoogleOnlyTranslate`（「寫作輔助選了 Google 翻譯：只能用「翻譯」，潤飾與照要點寫需要 Claude。」）、`liveGoogle`（「Google 翻譯無法使用或被限流，直播字幕已停止；可到設定頁換回 Claude 或本機模型」）。沿用既有 `googleUnavailable`。
- `selectionOutcome`（`:4562` 附近）、`inputOutcome`（`:4862` 附近）、`writeOutcome`（`:4981` 附近）：`GOOGLE_UNAVAILABLE`／`GOOGLE_BAD_RESPONSE` → `googleUnavailable`；`GOOGLE_RATE_LIMITED` → `googleRateLimited`；寫作另加 `WRITE_ACTION_NEEDS_CLAUDE` → `wrtGoogleOnlyTranslate`。
- `toastKeyForStatus`（`:3066-3080`）：`stopReason === 'google'` → `googleUnavailable`（修掉字幕停下不提示）。
- `LIVE_ERROR_KEYS`（`:5178-5190`）加三個 GOOGLE_* → `liveGoogle`（終止、不自動重開）。
- 寫作面板：`writeSettingsView` 多回 `model`（`models.write`）；`settingsCacheFrom` 的 `models` 多存 `write`（舊分頁讀快照會忽略多的鍵）。叫出面板或讀到最新設定時，model 是 `'google'` → 潤飾、照要點寫兩個按鈕 `disabled`、動作固定 `translate`、面板狀態列顯示 `wrtGoogleOnlyTranslate`；語氣下拉與參考內容照樣顯示但不影響結果（已定案 D4）。
- 懸浮球面板的「翻譯模型」下拉不動（只管網頁）。網頁的 Google 行內規則不動。外殼不動（`SHELL_VERSION` 不變）。
- `@version`／`VERSION` → 0.15.62。**不調 `MIN_SCRIPT_VERSION`**：請求與回應格式沒變，舊腳本遇到 Google 錯誤只是顯示一般的「翻譯失敗」，舊腳本的寫作面板按潤飾會收到 400 並顯示一般失敗——都不會送錯地方，所以不必擋舊腳本。

### 5. 設定頁（`settings.html`）
- 下拉：反白、輸入框、字幕、寫作靠 `meta.googleTasks` 自動多出 Google（不改 `modelOptions`）。直播：`modelValue`（`:6161-6164`）在 `live.engine === 'google'` 時回 `'google'`；`modelPatch`（`:6166-6173`）選 `'google'` → `{ live: { engine: 'google' } }`；`modelOptions` 對 `'live'` 看 `meta.googleTasks` 有沒有 `'live'`（舊伺服器沒有 → 不列）。
- 說明：
  - `models.googleNote` 改成通用句＋清單：「這些功能選了「Google 翻譯」：{list}。內容會送到 Google 翻譯（…原有的端點、限流、代理說明…）。詞彙表與思考開關不適用。」顯示條件改成「任何一個用途的值是 google」。另加 `models.googleLimits`：「反白翻譯沒有字典式讀音與詞義；影片字幕不用人名對照表；寫作輔助只能用「翻譯」。」（同一段落下方，有選才列對應那一句）。
  - `google.thinkingNA` 改成通用句「這個功能選了「Google 翻譯」，思考開關不適用。」；`markThinkingNA` 改吃引擎（plamo／google 各用各的鍵）；反白、字幕、寫作的思考列各加一個 `-na-google` 說明元素（網頁照舊）。
  - 寫作分頁：`wrt-claude-gate`（`:1211`）在寫作選 Google 時不顯示，改顯示 `wrtGoogleOnlyTranslate` 同義的一行說明。
  - 直播分頁：`live-claude-gate` 的條件（`:8048`）改成 `engine` 不是 plamo 也不是 google；`claude.needLive` 文案加「或 Google 翻譯」。
  - `claude.envNotice`、`claude.envNoticeRecheck`、`gs.s4Desc`、`gs.engineMissing`：「網頁翻譯可以改用 Google 翻譯」改成「網頁、反白、輸入框、影片字幕、直播字幕與寫作輔助的「翻譯」可以改用 Google 翻譯」；「寫作輔助與圖片翻譯一定要 Claude Code」改成「圖片翻譯與寫作輔助的潤飾、照要點寫一定要 Claude Code」。
- 以上每個鍵三語（zh-TW、en、ja）都補，照 `settings-i18n.test.js` 的規則。

### 6. 文件與版本
- README：`:3`、`:12` 引擎說明；`:82-92` 引擎表的 Google 欄：反白「可（沒有字典式讀音與詞義）」、輸入框「可」、寫作「只有「翻譯」」、字幕「可（不用人名對照表）」、直播「可」、圖片「—」；`:96`、`:128`「沒有 Claude Code 也沒有顯示卡時」改列可用功能；`:103` 隱私段改寫成：Google 只在「某個功能選了 Google」或「網頁翻譯選 Claude 但 Claude Code 沒裝／沒登入時暫時改用」時才用；**反白、輸入框、字幕、直播、寫作不會因為 Claude 不能用而被自動送到 Google**；圖片翻譯一律只用 Claude；寫作只有選了 Google 且按「翻譯」時送；輸入框與寫作送 Google 時伺服器照樣不存快取、不記紀錄；`:105` 直播的引擎加 Google；`:127` 已知限制改成「各功能都能選 Google（圖片翻譯除外）」。
- 程式註解：`webpage.js:13-14`、`config.js:16`、`claude-state.js` 檔頭同步。
- `package.json` version 0.16.6 → 0.16.7。

## 涉及檔案
- 新增：`yakuru/google-text.js`；測試 `yakuru/test/google-routes.test.js`、`yakuru/test/google-text.test.js`、`yakuru/test/live-google.test.js`、`yakuru/test/userscript-google.test.js`。
- 修改：`yakuru/config.js`、`yakuru/server.js`、`yakuru/claude-state.js`（註解）、`yakuru/google-translate.js`、`yakuru/webpage.js`、`yakuru/selection.js`、`yakuru/input.js`、`yakuru/write.js`、`yakuru/subtitles.js`、`yakuru/glossary.js`、`yakuru/live.js`、`yakuru/live-plamo.js`（匯出或改用共用的 `sameLanguage`）、`yakuru/settings.html`、`yakuru/userscript/translate.user.js`、`yakuru/package.json`、`README.md`；既有測試 `security-and-api.test.js`、`settings-i18n.test.js`、`config.test.js`、`claude-fallback-http.test.js`（加斷言）、腳本版本樣本相關測試。

## 測試方式
- `google-text.test.js`（替身 `translateBatch`）：html／text 分流（含 `⟦⟧` 走 text）、`fromHtml` 解回（`& < >`、換行）、zh-TW 簡轉繁再送一次且失敗保留原譯文、空白回 null、錯誤原樣丟、`urgent` 參數有帶到。
- `google-translate.test.js` 加：`urgent` 的請求在名額滿時排到最前面；不帶時順序照舊。
- `google-routes.test.js`（HTTP，`googleFetch` 替身，照 `plamo-routes.test.js`）：
  - 白名單：反白、輸入框、字幕、寫作的 `models.<用途>` 收 `'google'`；`models.image`、`models.live` 不收；`live.engine` 收 `'google'`；meta 的 `googleTasks` 含 `'live'`。
  - 反白：一般與單字都回 `{ kind:'text', translation, dictionary:false }`；串流 start／poll 一次回終結結果；快取鍵 model `'google'`、不含 context／thinking；**同一段文字先用 Claude（fake-claude）翻、再切 Google 翻，兩份快取不互相命中**。
  - 輸入框：`{ translation, sameLang }`；不寫快取、不記紀錄；譯文等於原文 → `sameLang:true`。
  - 寫作：`translate` 回 `{ text }`、不寫快取不記紀錄、不送 reference；`polish`／`compose` 回 400 `WRITE_ACTION_NEEDS_CLAUDE` 而且**沒有任何 Google 或 claude 請求**；`targetLang:'auto'` 依 D1 定案的規則選語言。
  - 字幕：cues 逐句對應；空白句原樣；一句空白 → 顯示原文、不寫快取；號碼牌交件／取件照常；人名對照表回空表且不呼叫 claude。
  - 錯誤：Google 回 500×2 → 各功能 502 `GOOGLE_UNAVAILABLE`；429 → 503 `GOOGLE_RATE_LIMITED`；壞 JSON → 502 `GOOGLE_BAD_RESPONSE`；逾時 504；**每種失敗都沒有 claude 呼叫、沒有 PLaMo 呼叫**（fake-claude log 與 fake llama-server 計數為 0）。
  - Claude 隔離自檢不過時：選 Google 的反白、輸入框、字幕、寫作「翻譯」照常翻。
- `claude-fallback-http.test.js` 加：網頁選 Google、反白／輸入框／字幕／直播選 Claude 且 Claude 沒登入、沒有本機模型 → 反白等照舊回 `CLAUDE_NOT_LOGGED_IN`、googleFetch 計數不增加（規則 5）。
- `live-google.test.js`（照 `live-fast.test.js` 的假 Whisper）：會話開始不跑 Claude 自檢、state 跟 Whisper；一次只有一個在途請求、在途期間進來的句子下一輪併成一批；最小間隔；語氣詞與同語言略過；單批失敗句子顯示原文；連續失敗依 D2 結束會話（errorCode GOOGLE_*）；暫定只出原文、不呼叫 Google；不呼叫 live-claude、不 hold PLaMo。
- `userscript-google.test.js`（純函式）：三個 outcome 函式與 `toastKeyForStatus`、`LIVE_ERROR_KEYS`、`liveStatusOf` 的 GOOGLE_* 對應；寫作設定 view 帶 model；新提示鍵三語都有。寫作面板的按鈕停用另加一個 JSDOM 測試（照 `userscript-write-browser.test.js`）。
- `settings-i18n.test.js`：各用途下拉有 Google（image 沒有）、直播下拉選 Google 送 `live.engine:'google'`、舊伺服器（`googleTasks` 沒有 `'live'`）直播不列；googleNote 清單；思考「不適用」說明；寫作與直播的 Claude 提示條件；新改的文案三語齊全。
- 既有斷言更新：`security-and-api.test.js:321`、`settings-i18n.test.js:2765-2772`。
- `npm test` 全過。

## 驗收方式
照專案規則：會改畫面的功能用 Claude in Chrome 在使用者的 Edge 實際操作、**逐張截圖看**（頁首、正文、頁尾、選單都看），畫面怪就不算過；自動測試與 DOM 查詢只當輔助。回報分開寫「截圖看過的」與「只有程式驗的」。
- 伺服器：用這個分支起測試伺服器（另一個埠，例如 18791；只停自己起的那個行程的 PID，**不殺 node、不碰 8787**）。Google 失敗的畫面用 scratchpad 裡的啟動腳本：`createServer({ googleFetch })` 注入回 500／429 的替身（不進 repo）。Edge 腳本指向測試埠的做法照 `plans/yakuru-claude-onboarding.md` 的驗收，結束後重新配對回 8787。
- 每個功能要截的畫面：
  1. **設定頁「模型」分頁**：反白、輸入框、寫作、影片字幕、直播的下拉**展開**時各一張（看得到「Google 翻譯（免費，內容送到 Google）」、圖片翻譯的下拉沒有）；選了幾個 Google 之後整頁一張（說明清單、限制句）；切 en、ja 介面各一張（長文字有沒有擠爆）。
  2. **設定頁各功能分頁**：反白、字幕、寫作分頁的思考開關變灰＋說明；寫作分頁的說明（不再顯示「需要 Claude Code」）；直播分頁「翻譯模型」下拉展開＋選了 Google 後。
  3. **設定頁「環境」分頁與「開始使用」**：模擬找不到 Claude 時，選 Google 的用途沒有「需要 Claude Code」小標、新文案。
  4. **反白**：英文頁選一個單字、選一句話各一張（彈出框的標題列、譯文、底部按鈕都要入鏡）；Google 回 500 一張（顯示「Google 翻譯目前無法使用」）、429 一張。
  5. **輸入框**：在一般網頁的文字框打英文按 Alt+I，換字前後各一張；打目標語言的字一張（「已經是目標語言」提示）；失敗一張。
  6. **寫作輔助**：Alt+W 面板一張（潤飾、照要點寫變灰＋說明）；按「翻譯」後結果一張；`auto` 時中文、英文草稿各一張（看輸出語言對不對）。
  7. **影片字幕**：需要使用者在 Prime Video 播一段有字幕的片（主對話先問使用者方不方便）；播放中字幕框一張（雙語、位置正常）；Google 失敗時的提示一張。
  8. **直播字幕**：Twitch 直播或 YouTube 一般影片開 Alt+L，連續出字幕時一張、字幕框與狀態提示各一張；注入 429 時的停止提示一張。
  9. **規則 5**：反白設成 Claude、模擬 Claude 沒登入（fake claude 旗標檔），反白顯示「沒登入」原因、**沒有** Google 譯文——一張，並從 log 確認沒有送 Google。
- 只用程式驗的：快取鍵分開、各功能沒有 claude／PLaMo 呼叫、log 不含文字、直播的批次與節流時間點。

## 不做什麼
- **圖片翻譯不加 Google**：Google 不會讀圖，要等另一條線的本機讀字（OCR）做好再談；`models.image` 照舊只收 Claude 模型。
- 不改 Claude 不能用時的自動備援（`claude-state.js` 的規則）：反白、輸入框、字幕、直播、寫作不會被自動送到 Google。
- 不做寫作輔助的潤飾、照要點寫的 Google 版本；不把 reference、tone 送 Google。
- 不做 Google 的字典模式（讀音、詞義）、人名對照表、詞彙表、思考開關。
- 不在懸浮球面板加其他功能的引擎下拉；不動網頁翻譯的 Google 路線與行內規則（只把錯誤表搬到共用模組，內容不變）。
- 不調 `MIN_SCRIPT_VERSION`；不動外殼；不加官方付費 API 或使用者自填金鑰。
- 不在 Google 失敗時改用別的引擎。

## 風險與未知
- **頻率限制（最大未知）**：直播每 1–3 秒一句、字幕一段最多 600 句（約 34 塊依序送）。免費端點被 429 後 30 秒內要走它的塊都直接失敗；主端點是網頁翻譯元件的公開金鑰，也可能被輪換或限流。對策：純文字一律走 html 讓主端點先接；直播一次只有一個在途請求、排隊的句子併批、最小間隔；步驟 0 先量。量不出長期（幾小時）的行為，真機遇到再調。
- **共用名額**：全伺服器 4 個名額，網頁翻譯同時開很多批時，直播與反白可能排隊——用 `urgent` 插隊緩解，但正在跑的那 4 個不會被打斷。
- **品質**：使用者說品質不管；但反白單字沒有詞義、字幕沒有人名統一、直播短句沒有上下文，畫面上可能比 Claude 差很多。
- **隱私**：輸入框（可能是私訊）、寫作草稿、直播辨識文字會送到 Google。只在使用者明確選了 Google 時發生；設定頁說明與 README 要寫清楚。
- **簡轉繁**：Google 偶爾整句回簡體；共用模組只轉一輪（網頁是最多三輪），直播多一次請求只在偵測到簡體時發生。
- **舊腳本**：0.15.61 以前的腳本遇到 Google 錯誤只顯示一般失敗、字幕停下不提示；伺服器附的新腳本多數網站會自動換上，X 等網站要重裝。
- **`meta.googleTasks` 多了 `'live'`**：語意變成「可以選 Google 的用途」（直播的值存在 `live.engine`），和 `plamoTasks`（不含 live）不對稱；設定頁與測試要照新語意寫，避免之後有人把 `'live'` 加進 `GOOGLE_TASKS` 讓 `models.live` 收 `'google'`。

## 估計改動量
- 程式約 16 個檔、約 750 行（含 settings.html 三語字串約 150 行、腳本約 90 行、新模組約 120 行、各功能分支合計約 350 行）。
- 測試新增 4 個檔、修改 4–5 個，約 800 行。

## 已定案的細節（原「待決定」D1–D7，主對話照建議定案）
- **D1 寫作「翻譯」＋輸出語言 auto 時判斷原文是不是中文**：本機用字元判斷（有假名→日文、有諺文→韓文、漢字佔字母類字元一半以上→中文），不多送請求、不改端點層。混雜中英文的草稿可能判錯，使用者可以手動選輸出語言。
- **D2 直播 Google 連續失敗**：連續 3 批失敗，或收到 `GOOGLE_RATE_LIMITED`，就結束會話並提示（使用者重開即可）；不改用別的引擎。
- **D3 直播單批失敗的句子**：顯示原文（同 PLaMo）。
- **D4 寫作面板選 Google 時**：按鈕改名「翻譯」、語氣下拉變灰、參考內容照樣可貼但不送出，旁邊說明不適用。
- **D5 輸入框的「已經是目標語言」判斷**：譯文 trim 後等於原文才算（同 PLaMo）。
- **D6 影片字幕選 Google 時的人名對照表**：跳過（不呼叫 Claude）。
- **D7 直播的 Google 選項**：「直播字幕」分頁的翻譯模型下拉也列出 Google（兩個下拉是同一個設定）。

## 計畫審查紀錄
- Codex 審計畫 1 次，5 條全採納：①text 那組的結果不過 `fromHtml`；②會話結束取消 Google 的在途與等待中的批；③`settledOf()` 看得到在途的批；④間隔是批的間隔、不是 HTTP 請求的間隔，各組依序送；⑤逾時與 `null` 譯文的處理、結束碼不用 `TIMEOUT`。

## 步驟 0 量測結果
- 方法（主對話指定的縮短版）：每個端點先「每 2 秒 1 句、3 分鐘」，再「每 0.5 秒 1 句、1 分鐘」；只送 8 句固定公開例句（英文、日文）輪流，目標 zh-TW；一次性腳本放在 scratchpad，不進 repo。耗時只算 HTTP 200 的請求。

| 端點 | 間隔 | 時長 | 請求數 | 結果 | 最短／中位／p95／最長（毫秒） |
| --- | --- | --- | --- | --- | --- |
| 主端點（translate-pa，公開金鑰） | 2 秒 | 180 秒 | 91 | 200×84、502×7 | 56／103／273／520 |
| 主端點（translate-pa，公開金鑰） | 0.5 秒 | 60 秒 | 121 | 200×118、502×3 | 55／86／182／523 |
| 免費端點（translate_a/t，gtx） | 2 秒 | 180 秒 | 91 | 200×91 | 62／72／187／2289 |
| 免費端點（translate_a/t，gtx） | 0.5 秒 | 60 秒 | 121 | 200×121 | 60／69／129／174 |

- 兩個端點都沒有 429、403。主端點零星回 502（2 秒間隔約 8%、0.5 秒間隔約 2%；量測腳本沒記時間分布），既有的「主端點失敗→退回免費端點」會接住。
- 結論：直播的批間最小間隔維持預設 500 毫秒（`googleMinGapMs`），不調高。量不到的：幾小時的長期行為、多人共用出口 IP 時的限流。
