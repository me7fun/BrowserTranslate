# 字幕開始時在左上角標出這次用哪個引擎翻（影片字幕、直播字幕、影片語音字幕）

> 計畫由 Claude 撰寫：唯讀調查 origin/main c603424（程式 0.16.7、腳本 0.15.62）後整理。需求照使用者 A145 選 a，範圍不擴大。

## 審查後修訂（Codex 審計畫 3 條全採納；與下文衝突時以這一節為準）

- **H1 直播的引擎跟著「實際翻出來的那一句」走，不讀開始請求時的設定**：伺服器在每一句翻好的字幕項目上記下這句實際用的引擎（Claude 路線記 `live-claude.js` 執行當下真正用的模型 opus／sonnet／haiku；PLaMo 記 `plamo`；Google 記 `google`），取件（poll）回應裡對 0.15.63 以後的腳本帶出來（放在每個項目上或回應層級的「最近一句的引擎」，擇改動小的一種）。`/start` 的回應不帶引擎。因此 `live.js`（與 `live-claude.js` 回傳實際模型的那一小段）會動——計畫原寫「live.js 不動」作廢。舊腳本拿到的回應不變。測試：開始後、第一句之前把 `models.live` 從 haiku 改成 sonnet，提示顯示的是實際翻那一句的模型。
- **H2 直播提示在「第一句真的有譯文的字幕顯示時」才出現並開始計 5 秒**，不是 `ready`。被略過的句子（語氣詞、已是目標語言）、只有原文的暫定字幕、失敗的句子都不觸發。測試：`ready` 之後 10 秒才來第一句，提示在第一句出現時才顯示。
- **H3 提示與計時器跟會話綁在一起、所有停止路徑都清**：`off()` 的每一條路（含保留字幕層顯示停止原因、等 6 秒才卸載的那條）都立刻收掉引擎提示並取消計時器；新會話開始時先清舊的；計時器回呼先比對會話編號，不是同一個會話就不動。新會話走暫時改用別的引擎時，不能同時看到舊的引擎提示與備援提示。測試：提示顯示中按停止 → 立刻消失；停止後馬上重開 → 新提示不會被舊計時器提前收掉。
- Prime Video 的部分照原計畫（回應的 `engine` 欄位、每條字幕軌一次）。

## 目標
1. Prime Video 影片字幕、直播字幕（Twitch／YouTube 直播）、影片語音字幕（YouTube 一般影片、Twitch 錄影／精華片段）開始翻譯時，在畫面左上角顯示幾秒「這次用哪個引擎翻」，例如「字幕：Google 翻譯」「直播字幕：Claude（Haiku）」「影片語音字幕：本機模型（PLaMo）」。
2. 標的是**實際用的引擎**（伺服器這次真的拿去翻的那個），不是畫面上自己猜的設定值。
3. Claude 不能用、伺服器暫時改用別的引擎時，已經有「暫時用本機模型翻譯」的提示：這時不再多出引擎提示（不重複）。
4. 反白、輸入框、寫作輔助、網頁翻譯、圖片翻譯不加。不加設定開關。
5. 舊腳本配新伺服器、新腳本配舊伺服器都照常運作：舊的一方看不到提示，其他行為不變。

## 現況（實查，行號以 c603424 為準）

### 腳本現在知不知道字幕、直播用哪個引擎——不知道
- Prime Video 讀設定用 `settingsView`（`userscript/translate.user.js:3002-3022`）：只取目標語言、顯示方式、字幕外觀、並行數，**沒有 `models.subtitles`**。而且一頁只讀一次（`loadSettings`，`:8733-8753`，`view` 有值就不再讀），使用者在設定頁改了模型，Prime 分頁手上的值不會跟著變。
- 直播讀設定用 `liveSettingsView`（`:5317-5323`，經 `liveBlockOf` `:5310-5315`）：只有開關、行數、快捷鍵與外觀，**沒有 `live.engine`、也沒有 `models.live`**。
- 設定快照 `settingsCacheFrom`（`:4336-4370`）的 `models` 只存 `webpage` 和 `write`，**沒有 subtitles、live**。
- 伺服器的回應：
  - 影片字幕：同步 `server.js:768-783` 回 `{ cues, fallback? }`；號碼牌交件當場結束 `server.js:1109`、取件 `server.js:1114`（`toPollResult`）回 `{ status:'done', cues, cached, fallback? }`。**沒有實際引擎欄位**；只有暫時改用別的引擎時才有 `fallback`（`fallbackOf`，`server.js:610`）。
  - 直播開始：`server.js:994-1001` `handleLiveStart` → `live.js:888-953` `start`，回 `{ sessionId, state, errorCode, whisperState, device, mode?, fallback? }`（`live.js:951-952`）。**也沒有實際引擎**。
  - `/api/settings` 的 meta 只有網頁翻譯的實際引擎（`webpageEngine`，`server.js:1244`），字幕、直播沒有。
- 伺服器那一端其實知道實際引擎：`engineFor(task)`（`server.js:581-588`）回 `{ engine, fallback }`，`engine` 就是這次會用的（設定值，或暫時改用的 PLaMo／Google）。影片字幕在 `runFeature`（`server.js:613-657`）的 `launch()` 裡算一次，和 `translateSubtitles` 讀 `settings.models.subtitles`（`subtitles.js:377-379`，`deps.engine || settings.models.subtitles`）是同一個同步段、同一份設定，所以兩邊一致；直播在 `handleLiveStart` 算一次、交給 `live.start` 固定在會話上（`live.js:895-896`）。Claude 時模型名是 `models.<用途>`（`'opus'｜'sonnet'｜'haiku'`，`config.js:11`）；直播 Claude 用 `models.live`（`live-claude.js:274`，預設 `'haiku'`，`config.js:78`）。
- Claude 不能用時的自動改用：`engineFor` → `claude-state.js` `effectiveEngine`，字幕與直播只會換成 PLaMo（`PLAMO_FALLBACK_TASKS`）；回應多 `fallback:'plamo'`。腳本這樣知道：
  - 影片字幕：`noteFallback(gen, res)`（`:8561-8564`）→ `fallbackNoteKey`（`:990-994`）→ `showToastOnce('fallbackPlamo')`，**同一個工作階段一次、出現在畫面上方正中**（`.toasts`）。呼叫點：號碼牌送法 `:8474`、同步送法 `:8589`；首幾句小段（`sendFirstLines`，`:8526-8546`）**沒有**呼叫。
  - 直播：`begin(x)` 讀 `j.fallback`（`:10591-10594`）記成 `x.fb`；`setState` 在第一次 `ready` 時設 `x.fbUntil = now + LIVE_FALLBACK_NOTICE_MS`（8 秒，`:5351`、`:10985`），之後每次狀態更新用 `liveFallbackKey(x)`（`:10992-10994`）決定還要不要顯示。

### 既有提示在哪、顯示多久、會不會互相蓋掉
- **Prime Video**（字幕層 `mountHost`，`:9003-9045`）有兩種位置：
  - **左上角常駐狀態標籤** `.status`（CSS `:6350-6352`，`top:3%; left:2%`）。內容由純函式 `statusLabel`（`:2041-2058`）依固定優先順序決定，只顯示第一個成立的：已停用／播放器沒開 → 設定問題（連不上伺服器、沒配對、通行碼錯）→ 讀設定中 → 廣告中 → 等字幕 → 字幕讀不懂 → 字幕已是目標語言 → 原生字幕關著 → 停止原因（`toastKeyForStatus`，`:3066-3082`，含 Google／PLaMo 無法使用、Claude 沒登入）→ **目前段已翻好時：偏移不可信就「字幕對齊中…」，否則收起** → 翻譯中 n/m／這段翻譯中… → 部分失敗 → 準備中。輸入由 `statusInput`（`:9584-9610`）組，畫面由 `updateStatus`（`:9612-9645`）更新；**同一時間只有一句，優先的會蓋掉後面的**。「字幕已是…」用 `SKIP_NOTICE_MS`（5 秒，`:1817`）從它真的顯示的那一刻開始算、到期收起（`:9617-9626`）——這是這次可以照抄的做法。
  - **上方正中的一次性提示** `.toasts`（CSS `:6347-6349`）：`showToast` 顯示 `TOAST_MS`（5 秒，`:2695`）後淡出（`:9528-9535`）；`showToastOnce` 同一工作階段同一鍵一次（`:9538-9543`）。連不上伺服器、停止原因、「暫時用本機模型翻譯」都在這裡；多則會**疊成一欄**，不互相蓋。
  - 工作階段＝一條字幕軌：`acceptSubtitle`（`:8044-8060`）抓到新字幕軌才 `newGeneration` → `newSessionState`（`:7885-7929`，`toasts`、`skipNoticeDone` 都在裡面）。換集、換字幕語言＝新工作階段；廣告、跳轉、暫停都不換；重新整理是整個腳本重來。
- **直播／影片語音字幕**（字幕層 `mount`，`:10015-10035`，同樣套 `LAYER_CSS`）：
  - **只有一個提示格** `toastEl`，放在 `.toasts` 裡＝**畫面上方正中**，不是左上角；直播的字幕層現在**沒有** `.status` 元素。
  - 內容每次狀態更新（開始、每次取件、每次送音的回應）由 `setState`（`:10980-10989`）整格重寫：`toast(st.key || vodToastKey(x) || liveFallbackKey(x))`。`st.key` 來自 `liveStatusOf`（`:5640-5645`：載入中、重試中；`ready` 是 null）；`vodToastKey`（`:10750-10754`）是一般影片的廣告中／一次性提示。所以後面的鍵只有在前面都沒事時才看得到，**會被每一輪狀態更新蓋掉或收掉**。
  - 自動重開：廣告結束 `start('ad-end','',true)`（`:10571`）、恢復播放 `start('resume','',true)`（`:10790`、`:11020`）、播放器重綁 `start('rebind','',true)`（`:11037`）——第三個參數 `bound=true`；`SESSION_NOT_FOUND` 用同一個 `x` 再 `begin(x)`（`issue`，`:10998-11009`）。使用者自己開（快捷鍵、選單、懸浮球）時 `bound` 沒帶。`off(reason, key, keep)`（`:11048`）的 `keep` 也是用來分「自動重開」與「真的關掉」。
- 舊腳本的版本閘門範本：`CLAUDE_FALLBACK_SCRIPT_VERSION='0.15.61'`（`server.js:130`）＋`scriptTooOld`（`server.js:138-144`，沒帶標頭當太舊）＋`claudeCtx`（`server.js:590-593`）。功能請求都帶 `X-Imt-Script`（腳本 `:153-162`）。
- 會跟著動的既有測試：`test/live-http.test.js:829`、`test/live-interim.test.js:142`、`test/live-vod.test.js:115`／`:143` 鎖住直播開始回應的鍵；`test/security-and-api.test.js:199/216/256/940/969`、`test/tickets-route.test.js:186`、`test/claude-fallback-http.test.js:326` 用 `deepEqual` 鎖住字幕回應。它們都沒帶標頭或帶 `0.15.61`——**用版本閘門就一個都不用改**。腳本版本樣本：`userscript-browser.test.js:504`、`userscript-google.test.js:13-14`、`userscript-image.test.js:1037/1048`、`userscript-live.test.js:2331`、`userscript-plamo.test.js:67`、`userscript-script-gate.test.js:32/58`、`userscript-static.test.js:87`。

## 步驟

### 設計決定（主對話交代的 5 題）
1. **來源：用回應欄位 `engine`**（伺服器把 `engineFor` 算出來、真的交給模組的那個值放進回應），不用設定快照、不用回應標頭。
   - 設定快照、`/api/settings` 都不行：Prime 一頁只讀一次設定，使用者中途改模型就會標錯；也看不到暫時改用。
   - 標頭不行：號碼牌取件一次回很多張號碼牌的結果，標頭只有一份；腳本的號碼牌傳輸層只讀 JSON。
   - 值：`'opus'｜'sonnet'｜'haiku'｜'plamo'｜'google'`（直播 Claude 時填 `models.live`）。腳本只認這五個（沿用 `WEB_MODEL_LIST`，`:4262`），其他值或沒有這個鍵＝不提示（舊伺服器自然不提示）。
   - **只對 0.15.63 以後的腳本帶**（新常數 `ENGINE_HINT_SCRIPT_VERSION`，照 `CLAUDE_FALLBACK_SCRIPT_VERSION` 的做法）：舊腳本收到的回應逐字不變，既有「回應形狀不變」的測試不用改。
2. **時機與次數**：
   - Prime：**每條字幕軌（工作階段）一次**，在第一筆成功的翻譯回應（號碼牌、同步、首幾句小段都算，命中快取也算）之後。換集＝新字幕軌，會再標一次；重新整理會再標一次；廣告結束、跳轉、暫停再播**不再標**。換字幕語言也是新字幕軌，會再標（接受，不另外處理）。
   - 直播／影片語音字幕：**使用者每開一次標一次**，在會話第一次 `ready`（真的開始出字）時。自動重開（廣告結束、恢復播放、播放器重綁、`SESSION_NOT_FOUND` 重開）**不再標**；使用者關掉再開、換片後再開會再標。
3. **和既有提示的關係**：
   - Prime：放進左上角狀態標籤，**排在最後**——只在「目前段已翻好、而且不在對齊中」時才顯示，其他狀態（連不上伺服器、讀設定、廣告中、原生字幕關著、停止原因、字幕對齊中…、翻譯中 n/m）一律優先、蓋過它。顯示幾秒**從真的出現在畫面上那一刻開始算**（照「字幕已是…」的做法），所以被別的狀態擋住時不會白白過期；到期後收起，之後不再出現。上方正中的一次性提示不受影響。
   - 直播：在直播字幕層**新加一個左上角標籤**（同一個 `.status` 樣式），和上方正中那個每輪被重寫的提示格分開，不會被「載入中」「重試中」蓋掉，也不會蓋掉它們。
   - 暫時改用別的引擎（回應帶 `fallback`）時：**不出引擎提示**，只留既有那句「Claude Code 目前無法使用，暫時用本機模型翻譯」（位置照舊在上方正中）。Prime 同一工作階段只要看到過 `fallback`，那一次的引擎提示就作廢；之後才出現 `fallback`（中途 Claude 掉線）時，引擎提示若已顯示過就算了，備援提示照舊會出。
4. **文字與秒數**：顯示 **5 秒**（新常數 `ENGINE_HINT_MS = 5000`，和 `TOAST_MS`、`SKIP_NOTICE_MS` 一致；Prime、直播共用）。三語：

   | 鍵 | zh-TW | en | ja |
   |---|---|---|---|
   | `engHintSubs` | 字幕：{engine} | Subtitles: {engine} | 字幕：{engine} |
   | `engHintLive` | 直播字幕：{engine} | Live captions: {engine} | ライブ字幕：{engine} |
   | `engHintVod` | 影片語音字幕：{engine} | Video speech captions: {engine} | 動画の音声字幕：{engine} |
   | `engClaude` | Claude（{model}） | Claude ({model}) | Claude（{model}） |
   | `engPlamo` | 本機模型（PLaMo） | local model (PLaMo) | ローカルモデル（PLaMo） |
   | Google | 沿用 `webModelGoogle`：Google 翻譯 | Google Translate | Google 翻訳 |

   `{model}` 用 `WEB_MODEL_NAMES`（`:4264`，Opus／Sonnet／Haiku 三語同名）。直播／一般影片照 `x.mode`（`'vod'` 用 `engHintVod`）。「直播字幕」「影片語音字幕」三語用字和既有的 `liveTitle`／`vodTitle`（`:2277/2294`、`:2458/2475`、`:2639/2656`）一致。
5. **不加關掉的設定**：只顯示 5 秒、每次開始一次，不擋畫面；要加開關得動設定頁、config 驗證、三語文案，違反「改動要小」。

### 1. 伺服器（`server.js`）
- 新常數 `ENGINE_HINT_SCRIPT_VERSION = '0.15.63'`（放在 `CLAUDE_FALLBACK_SCRIPT_VERSION` 旁，註解說明用途）。
- `claudeCtx`（`:590-593`）多回 `engineHint: !scriptTooOld(req.headers['x-imt-script'], ENGINE_HINT_SCRIPT_VERSION)`。
- `runFeature`（`:613-657`）：`launch()` 多記下 `engine`；多一個選填參數 `opts.tagEngine`，為真時成功值多一個 `engine`（`{ ...value, engine: cur.engine }`；有 `fallback` 時兩個都帶）。只有影片字幕（同步與號碼牌）傳 `tagEngine:true`，網頁、反白、輸入框、寫作、圖片的值不變。
- 新的小函式 `engineOf(value, want)`：`want` 為真、`value.engine` 是字串才回 `{ engine }`，否則 `{}`。
  - 同步字幕 `:782`：`{ cues, ...fallbackOf(out), ...engineOf(out, ctx.engineHint) }`。
  - 號碼牌：`makeTicketHandlers`（`:1039`）的 `runFeature` 呼叫（`:1077`）在 `task === 'subtitles'` 時帶 `tagEngine`；交件當場結束（`:1109`）看交件請求的 `ctx.engineHint`；取件 `poll`（`:1128-`）用取件請求的標頭算一次 `engineHint`，傳給 `toPollResult`（`:1113-1114`）決定帶不帶。
- `handleLiveStart`（`:994-1001`）：`ctx.engineHint` 為真而且回應有 `sessionId` 時，回應多 `engine`：`engine === 'claude' ? store.get().models.live : engine`。`live.js` 不動（模組測試不受影響）。

### 2. 腳本（`userscript/translate.user.js`）→ 0.15.63
- 純函式（放在 `fallbackEngineOf` 旁，並匯出給測試）：
  - `engineNameOf(v)`：`v.engine` 在 `WEB_MODEL_LIST` 裡就回它，否則 `''`。
  - `engineLabel(engine, lang)`：Claude 三個 → `t('engClaude', lang, { model: WEB_MODEL_NAMES[engine] })`；`plamo` → `engPlamo`；`google` → `webModelGoogle`；其他 `''`。
- 號碼牌傳輸層 `resultOf`（`:1382-1388`）：回應有認得的 `engine` 才多 `engine` 鍵（同 `fallback` 的寫法；沒有就形狀不變）。
- **Prime Video**：
  - `newSessionState` 多 `engineHint: ''`、`engineHintDone: false`、`engineHintTimer: false`。
  - 新函式 `noteEngine(gen, res)`（放在 `noteFallback` 旁）：舊世代不理；`res` 有 `fallback` → `engineHintDone = true`；否則還沒記過、`engineNameOf(res)` 有值 → 記下並 `refresh()`。呼叫點：`:8474`、`:8589`（緊接 `noteFallback`）、`sendFirstLines` 成功處（`:8526` 之後）。同步送法傳 `r.json`。
  - `statusInput` 多 `engineHint: S.engineHintDone ? '' : S.engineHint`；`statusLabel` 的 `currentReady` 那一行改成：對齊中 → `aligning`；否則有 `engineHint` → `{ key: 'engHintSubs' }`；否則 null。其他順序不動。
  - `updateStatus`：`key === 'engHintSubs'` 時 `params = { engine: engineLabel(S.engineHint, lang) }`；第一次顯示時起 `ENGINE_HINT_MS` 計時，到期設 `engineHintDone = true` 並 `refresh()`（照 `alreadyTarget` 的寫法，`S !== sess` 就不理）。
- **直播／影片語音字幕**：
  - `mount` 多建一個左上角標籤 `statusEl = mk('div', 'status', wrap)`（`LAYER_CSS` 已有 `.status`／`.status.on`）；`unmount` 一併清掉並清計時器。
  - 模組層多一個 `engArmed`：`start(trigger, sc, bound)`（`:10214`）在 `!bound`（使用者自己開）時設成 true。
  - `begin(x)`（`:10580-10599`）：記 `x.eng = engineNameOf(j)`；`x.fb` 有值 → `engArmed = false`（只留備援提示）。
  - `setState`：`state === 'ready' && engArmed && x.eng && statusEl` → 顯示（文字照 `x.mode` 選 `engHintLive`／`engHintVod`，介面語言與字型照 `toast()` 的寫法），`engArmed = false`，`ENGINE_HINT_MS` 後收起。字幕層還沒掛上時等下一次 `setState`。
  - 上方正中的 `toast()` 與 `liveFallbackKey` 不動。
- 三語字串：上表 5 個新鍵 × 3 語。
- `@version`／`VERSION` → 0.15.63。改動都在外殼範圍外：`SHELL_VERSION` 不變、`shell-hash.json` 不動；`MIN_SCRIPT_VERSION` 不調。

### 3. 版本
- `yakuru/package.json` 0.16.7 → 0.16.8。

## 涉及檔案
- 修改：`yakuru/server.js`、`yakuru/userscript/translate.user.js`、`yakuru/package.json`。
- 不動：`live.js`、`subtitles.js`、`config.js`、`settings.html`、README、外殼。
- 測試：新增 `yakuru/test/engine-hint-http.test.js`；修改 `yakuru/test/userscript-browser.test.js`（Prime）、`yakuru/test/userscript-live.test.js`（直播）、`yakuru/test/claude-fallback-http.test.js`（備援時兩個欄位都在）、腳本版本樣本（上面列的 7 個檔）。純函式的測試放進 `userscript-browser.test.js` 或新檔 `userscript-engine-hint.test.js`（看哪邊比較順，實作時定）。

## 測試方式（先寫、先確認會失敗）
- `engine-hint-http.test.js`（伺服器，fake-claude＋`googleFetch` 替身，照 `google-routes.test.js` 的架子）：
  - 影片字幕同步：標頭 `0.15.63` → `json.engine === 'sonnet'`（預設）；`models.subtitles='google'` → `'google'`；命中快取的第二次照樣帶。標頭 `0.15.62`、沒帶標頭 → 回應 `deepEqual { cues }`（沒有 `engine`）。
  - 號碼牌：交件當場結束、取件 done 都帶 `engine`（新標頭）；舊標頭都不帶；新舊標頭混用時以「這一個請求」的標頭為準。
  - 直播開始：新標頭 → Claude 時 `engine` 是 `models.live`（改成 `'sonnet'` 也跟著變）、`live.engine='google'` → `'google'`；舊標頭 → 鍵集合同 `live-http.test.js:829`。
  - 網頁、反白、輸入框、寫作的回應不因新標頭多出 `engine`。
- `claude-fallback-http.test.js` 加：Claude 沒登入、本機模型可用、新標頭 → 字幕與直播開始的回應同時有 `fallback:'plamo'` 與 `engine:'plamo'`。
- `userscript-browser.test.js`（Prime，用既有的假播放器環境）：
  - 回應帶 `engine:'google'` → 目前段翻好後左上角標籤是「Subtitles: Google Translate」（en 介面），zh-TW、ja 各驗一次文字；推進 5 秒後標籤收起；之後的段落回應不再出現。
  - 標籤被擋時不計時：偏移不可信（對齊中）期間標籤是「字幕對齊中…」，對齊解除後才出現引擎提示、再 5 秒收起。連不上伺服器、翻譯中 n/m 時同理。
  - 回應帶 `fallback:'plamo'` → 只有既有的 `fallbackPlamo` 一次性提示，標籤沒有引擎提示。
  - 回應沒有 `engine`（舊伺服器）或值不認得 → 不提示。
  - 換字幕軌（新工作階段）→ 再提示一次；廣告結束不再提示。
  - 首幾句小段先回來（帶 `engine`）也算。
- `userscript-live.test.js`（照 `:5029-5058` 備援提示那個測試的寫法）：
  - 開始回 `engine:'google'`、載入中 → 上方提示格照舊「載入中」、左上角沒東西；`ready` → 左上角「Live captions: Google Translate」，上方提示格照舊（空）；5 秒後收起。
  - 一般影片模式（回 `mode:'vod'`）→ `engHintVod` 的文字。
  - 廣告結束自動重開（`bound`）→ 不再提示；使用者關掉再開 → 再提示一次。
  - 開始回 `fallback:'plamo'`＋`engine:'plamo'` → 只有既有的 `fallbackPlamo`，左上角沒有引擎提示。
  - 沒有 `engine` → 不提示。
- 純函式：`engineNameOf`（五個值、怪值、非物件）、`engineLabel` 三語、`statusLabel` 的優先順序（引擎提示在 `aligning`、`stopKey`、`settingsIssue`、翻譯中之後）、號碼牌 `resultOf` 帶不帶 `engine`。
- 三語齊全：照既有檢查 MESSAGES 三語鍵一致的測試（新鍵三語都要有）。
- 版本樣本順移一版；`npm test` 全過。

## 驗收方式
照專案規則：會改畫面的功能用 Claude in Chrome 在使用者的 Edge 實際操作、**逐張截圖看**（頁首、正文、頁尾、選單都看），畫面怪就不算過；自動測試與 DOM 查詢只當輔助。回報分開寫「截圖看過的」與「只有程式驗的」。
- 伺服器：用這個分支起測試伺服器（另一個埠，例如 18791；只停自己起的那個行程的 PID，**不殺 node、不碰 8787**），Edge 的腳本指向測試埠的做法照 `plans/yakuru-claude-onboarding.md` 的驗收，結束後重新配對回 8787。備援畫面用 fake claude 的「沒登入」旗標檔＋本機模型（或在 scratchpad 的啟動腳本裡讓 `engineFor` 走備援的替身，不進 repo）。
- 主對話用 Edge 截圖（每張都要看得到整個播放器：左上角、上方正中、字幕框）：
  1. **YouTube 一般影片 Alt+L、直播字幕選 Google**：載入中一張（上方正中「載入中」、左上角沒東西）；開始出字一張（左上角「影片語音字幕：Google 翻譯」、字幕框正常）；6 秒後一張（左上角收起）。滑鼠移到播放器上、YouTube 自己的左上角標題列出現時一張（看會不會疊在一起、看不看得清）。全螢幕一張。
  2. **同上，引擎換成 Claude**（Haiku 或 Sonnet）：出字時一張，看「Claude（Haiku）」。
  3. **頁面捲動讓影片只剩一部分在畫面上**（page 模式）：一張，看左上角提示跟著影片、沒有跑到頁面左上角。
  4. **Twitch 直播**（若當下有可用的直播）：出字時一張，看「直播字幕：…」。
  5. **YouTube 插播廣告後自動恢復**：恢復出字時一張（左上角**沒有**再出現提示）。
  6. **關掉再按 Alt+L**：再出現一次，一張。
  7. **備援**：Claude 沒登入＋本機模型可用時開直播字幕：一張（只有上方正中「暫時用本機模型翻譯」，左上角沒有引擎提示）。
  8. **介面語言 en、ja**：各一張（長字串會不會被截、換行是否正常）。
- **Prime Video（主對話的工具進不去，請使用者看）**——請使用者各截一張或描述：
  1. 開一集有字幕的片，翻譯開始後左上角先「翻譯中 n/m」、接著「字幕：…（這次的引擎）」約 5 秒後消失；字幕本身正常。
  2. 設定頁把影片字幕換成 Google 再開下一集：左上角變「字幕：Google 翻譯」。
  3. 片中廣告結束後：左上角若出現「字幕對齊中…」照舊，**不會**再出現引擎提示。
  4. 換下一集：再出現一次。
  5. 左上角提示有沒有擋到 Prime 自己的返回鍵或標題（之前「連不上伺服器」那句已經在同一個位置）。
- 只用程式驗的：舊腳本（標頭 0.15.62）拿到的回應逐字不變；舊伺服器配新腳本不提示；號碼牌取件多張時每張各自帶；命中快取時照樣帶；計時從真的顯示時開始算。

## 不做什麼
- 不在反白、輸入框、寫作輔助、網頁翻譯、圖片翻譯加引擎提示。
- 不加設定開關；不改設定頁、config、README。
- 不改「暫時改用別的引擎」的提示（文字、位置、時間都照舊）。
- 同一個工作階段／會話中途改了設定（例如看到一半去設定頁換模型）不再提示新的引擎；直播 Claude 中途改 `models.live` 也不提示。
- 不記住「這支影片已經提示過」跨重新整理（重新整理會再提示一次）。
- 不調 `MIN_SCRIPT_VERSION`；不動外殼；`live.js`、`subtitles.js` 不動。

## 風險與未知
- **位置與網站自己的介面重疊**：YouTube 滑過播放器時左上角有自己的標題列、Twitch 有頻道資訊；我們的提示只出 5 秒，但可能疊在一起。Prime 的左上角狀態標籤已在用，應該沒問題，但沒辦法自己截圖確認，要靠使用者。若 YouTube 疊得太難看，退路是直播改用上方正中那一格（`liveFallbackKey` 的同一套寫法，改動更小，但不是使用者選的「左上角」）——那就要回頭問使用者。
- **直播字幕層新加的 `.status`**：直播字幕層用的是 `LAYER_CSS` 同一份樣式，`.status` 的 `max-width:60%`、字級 13px 在小播放器（YouTube 迷你播放器、Twitch 側邊小視窗）上可能換兩行；只出 5 秒，接受。note 模式（沒有影片）不會走到（要 `ready` 才顯示）。
- **「實際引擎」的精度**：伺服器在 `runFeature` 啟動那一刻記下的引擎，和模組讀設定是同一個同步段，所以一致；中途改用備援（Claude 回 `CLAUDE_NOT_LOGGED_IN` 後同一個請求重跑）時 `cur` 也換了，會帶新的引擎（同時帶 `fallback`，腳本只出備援提示）。
- **Prime 的提示要等「目前段翻好」**：Claude 一段要十幾秒時，引擎提示會在「翻譯中 n/m」之後才出現——這是刻意的（不蓋掉進度），但使用者若在等字幕時就想知道用什麼翻，會晚一點看到。
- **換字幕語言也會再提示一次**：Prime 換字幕軌就是新工作階段；不另外處理。

## 估計改動量
- 程式 3 個檔、約 110 行：`server.js` 約 25 行、`translate.user.js` 約 85 行（其中三語字串 15 行）、`package.json` 1 行。
- 測試：新增 1 個（約 130 行）、修改 3 個（約 200 行）、版本樣本 7 個檔各 1–2 行；合計約 340 行。

## 計畫審查紀錄
- Codex 審計畫 1 次，3 條全採納，寫在開頭「審查後修訂」：H1 直播引擎跟著實際翻出來的那一句、H2 第一句有譯文的字幕顯示時才提示、H3 所有停止路徑都清提示與計時器。
