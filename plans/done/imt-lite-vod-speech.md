# imt-lite YouTube 一般影片的語音辨識字幕（腳本 0.15.48）

草案由 Claude（Opus 代理）讀程式後撰寫，主對話審閱。

> 主對話審閱後的處置：D1、D2、D3 先照各自的建議 a 動工（使用者不在；三者都只影響入口條件、提示與名稱，之後要改不牽動時間軸與伺服器端）。D1 另列進決策報告請使用者確認。包 0 的量測在動工前由主對話在 Edge 做，結果寫進文末「已實測前提」。

> 前提：`plans/imt-lite-live-interim.md`（暫定字幕，腳本 0.15.47）先合入；本計畫建立在它合入之後（與它衝突處以它的「修訂 2」為準）。下文引用的行號是**合入 interim 之前**的程式，實作時以函式名為準。
> 計畫內所有「（未驗證）」都列在文末清單，實作前或真機驗收時要逐項確認。

## 目標

YouTube 一般影片（不是直播；含直播結束後的回放）也能手動開「語音辨識字幕」：擷取播放器聲音 → 沿用直播字幕整條管線（`/translate/live/*` → worker 切句辨識 → 翻譯）→ 字幕疊在播放器上。和直播的差別：

- 一般影片有時間軸（`video.currentTime`）。辨識好的每句記下它在影片裡的起訖時間；**回看已聽過的段落時直接顯示已翻好的字幕，不重新辨識**。
- 暫停、拖曳進度、倍速、廣告、影片結束都不再把整個會話清掉（直播的做法），而是「停止送音、保留會話與已翻的字幕」，條件恢復時接著送。

不做 Twitch VOD、其他網站、整部影片預先轉寫（見「不做什麼」）。

## 現況（附依據）

### 1. 入口與選單

- 選單：`registerMenu()`（`translate.user.js` 約 6458–6489）在 `startLive()` 回傳非 null 時註冊一項 `t('liveTitle')`（「直播字幕／Live captions／ライブ字幕」），點了呼叫 `live.toggle('menu')`。選單文字註冊後改不了（同函式開頭註解）。
- 懸浮球小面板：`startWebpage` 面板（約 14347–14357）在 `live.available()` 為真時多一列「直播字幕」開關，下面附 `live.note()` 的提示。`available()` → `site.can()`；YouTube 的 `can`（約 8564）＝`youtubeRouteOf(網址)` 有值且（開著、或直播標記看得到、或廣告中）——**一般影片目前不顯示這一列**（測試 `userscript-live.test.js`「0.12.0 懸浮球小面板：…一般影片（直播標記看不到）、首頁沒有」）。
- 快捷鍵：`onKey()`（約 8986）比對 `Alt+L`／`Alt+Shift+L`（`matchLiveShortcut`，約 4788；預設 `DEFAULT_LIVE.shortcut`），關著時 `toggle('key', sc)` → `start()`。
- 「不是直播」的提示 `liveNotLive` 出現在三處：`start()` 拿不到身分（約 8718，YouTube 沒有可用路由）；`capture()` 的 `if (!p.live) return off('not-live', 'liveNotLive')`（約 8743）——**一般影片就是在這裡被擋**；直播結束（`site.still` 的標記消失 3 秒，約 8559；`onPoll` 的 `!site.still`，約 8887）。
- YouTube 怎麼判斷直播：`site.probe()`（約 8545）＝`.ytp-live-badge` 可見（`checkVisibility`）且影片沒 ended；不看 duration（直播 DVR 是有限值，`plans/imt-lite-m8-youtube.md` 已實測前提）。媒體就緒另外看 `readyState ≥ 2`（`capture` 約 8742、`later` 約 8774）。網址 `youtubeRouteOf()`（約 4745）只認 `www.youtube.com` 的 `/watch?v=`、`/live/<id>`、頻道 `/live`；shorts、music、m.、嵌入都不算。影片身分 `youtubeIdOf()`（約 4755）。
- **imt-lite 沒有 YouTube 影片字幕翻譯**：腳本裡的「影片字幕翻譯」只有 Prime Video（`isPrimeVideoPage` 約 261、`startPrimeVideo` 約 6600）；全檔搜不到 `timedtext`、`captionTracks`、`ytInitialPlayerResponse` 的讀取；`plans/imt-lite-m8-youtube.md`「不做什麼」第一條寫明「不做 YouTube 一般影片的字幕——那類影片多半有字幕軌，屬另一個功能」；README 的功能清單只有 Prime Video 字幕。所以需求裡「有字幕軌的影片照舊走影片字幕翻譯」在 imt-lite 裡**沒有對應的功能**——有字幕軌時使用者能用的是 YouTube 自己的字幕（與 YouTube 自己的自動翻譯）。這點影響「有字幕時要不要擋」，列入「需要使用者決定的事」D1。

### 2. 時間欄位

- `/poll` 回的項目（`live.js` 的 `pushItem` 約 299、`poll` 約 644）只有 `id, src, dst, lang, skipped, error, reason?, audioMs`。**沒有任何影片時間或音訊位置**。
- worker 的 `result`（`whisper_worker.py` 約 800）帶 `seq`，但那是「觸發切出這一段的那一塊」（`Segmenter.push` 的參數 `seq`；短段等待後單獨送時是 `hold_seq`，約 619、659），不是這一段開頭所在的塊；`audioMs` 是段長。
- `sentAt` 只存在於 Node → worker 的 `audio` 訊息（`live-whisper.js` 的 `sendAudio` 約 485，Node 的 `Date.now()`），只用來判斷落後（`LAG_DROP_MS`），不回給腳本。
- `utteranceLagMs` 目前不存在；是 interim 計畫要在 `interim` 訊息加的欄位（修訂 5 另加「語段第一塊／最後一塊的送出時間」），都是牆鐘時間，不是影片時間。
- 結論：**不夠**。要能把一句放回影片時間軸，需要「這一段從第幾塊的第幾毫秒到第幾塊的第幾毫秒」，再由腳本用它記下的「每塊開頭在影片的哪一秒、當時倍速」換算（設計 2）。

### 3. 播放操作的現有處理（直播）

- 擷取：`capture()`（約 8737）用 `video.captureStream()` → `MediaStreamSource` → `ScriptProcessor(4096)` → 增益 0 → destination；`createLiveChunker`（約 4795）降到 16 kHz、每 8000 樣本（0.5 秒）一塊。
- 暫停／`emptied`／`ended`（約 8766）→ `pause()`（約 8911）：`off('pause', 'livePaused', true)` 整個清掉並送 `/stop`，`playing` 時開新會話。
- 廣告：`site.hold()`（約 8538）＝`#movie_player.ad-showing` 或「網址的 ID 與播放器回報的不同」；`onAudio`／`pump` 看到就 `adWait()`（約 8787）：整個停掉、每 0.5 秒看一次，結束後 `start('ad-end')` 開新會話。
- 換頁：`yt-navigate-finish`（約 9000）與 video 的 `loadedmetadata`（約 8767）→ `checkId()`；`pump`、`onPoll` 每次比對 ID。換片一律 `off('nav')`（開關也關）。
- 背景分頁：沒有特別處理。
- 倍速、拖曳：沒有處理（直播不太會遇到；`seeking`／`ratechange` 沒有監聽）。

### 4. 伺服器端

- 會話（`live.js` `start` 約 571）沒有模式的概念；`validateStartBody`（約 130）只取 `targetLang`，`validatePollBody`（約 163）只取 `sessionId, after, waitMs`，其他鍵忽略（新腳本多帶欄位給舊伺服器不會 400）。
- 落後丟舊只有 worker 的 `LAG_DROP_MS = 8000`（約 91；判斷在 `main()` 約 841–849：這塊從 Node 寫出到 worker 處理超過 8 秒 → 丟掉並清緩衝）。`stale()`（約 780）不是落後判斷，是「會話已被 reset」的地板，與本功能無關。另有兩道門：Node 端未確認音訊超過 `maxUnackedMs`（15 秒，`live-whisper.js` 約 56、479）→ `/chunk` 回 `dropped: true`；待翻句子超過 `claudeBacklog`（4，`live.js` 約 104、372）→ 丟最舊的一句（`error: 'LIVE_DROPPED'`）。
- 會話過期：`ttlMs` 30 秒沒有任何請求（`live.js` 約 99、327）。腳本閒時每 400 ms 取件一次（`pump` 約 839），所以只要 `run` 還在就不會過期。
- 腳本相容下限：`server.js` 約 108–133、1482。`MIN_SCRIPT_VERSION = '0.15.46'`；`FEATURE_PATHS` 已含四個 `/translate/live/*`；只有「請求格式不相容」才調高。本計畫不新增端點、只加選填欄位，維持 `0.15.46`。

## 機制筆記

- **系統與職責**：腳本 `startLive` 擷取播放器聲音、切 0.5 秒一塊、畫字幕；`live.js` 管會話與翻譯佇列；`live-whisper.js` 管 worker 行程；`whisper_worker.py` 的 `Segmenter` 用 VAD 切句、交給辨識引擎；翻譯在 `live-claude.js`／`live-plamo.js`。
- **症狀所在**：一般影片在腳本 `capture()` 的「不是直播」判斷就被擋掉（伺服器端沒有任何直播限定的檢查）；就算放行，暫停／拖曳／廣告會整個重開會話、字幕沒有影片時間、回看要重新辨識。
- **現況為何如此**：直播沒有可回看的時間軸，所以「晚就晚、暫停就清掉」最簡單；切句結果只帶觸發塊序號，因為直播用不到音訊位置。
- **改什麼、牽動誰**：worker 的 `Segmenter` 多記「每段的起訖塊與毫秒」與「切斷（flush）」；`live-whisper.js` 轉發；`live.js` 多一個會話模式（只在一般影片會話回位置、不丟舊、接受切斷）；腳本 `startLive` 多一個模式值，一般影片用「能不能送音」一個判斷式控制擷取，字幕分「跟著到達顯示」與「照影片時間顯示」兩種狀態。牽動 interim 剛改過的 `Segmenter`／`live.js` 項目欄位，兩邊要對齊。
- **怎麼驗整個系統**：自動測試覆蓋 worker 位置計算、切斷順序、相容矩陣、腳本純函式與假 DOM 的狀態轉換；真機在使用者的 Edge 開一部沒字幕的 YouTube 影片，截圖看字幕出現、暫停恢復、往回拖（對齊）、往前拖（重新辨識）、倍速、廣告，並用一部有 YouTube 字幕的影片同時開兩種字幕對照時間。

## 設計

### 1. 入口與選單

**建議**：

- 模式在 `capture()` 決定：`p.live` → `'live'`（照舊）；否則 YouTube 上符合「一般影片」條件 → `'vod'`；都不是 → 照舊 `off('not-live', …)`。一般影片條件＝`site.probe()` 新增的 `f.vod`：有主 video、`readyState ≥ 2`、直播標記看不到、不在廣告中、`duration` 是有限正數。Twitch 永遠是 `'live'`（`twitchChannelOf` 本來就不認 `/videos`）。
- 懸浮球面板：YouTube `site.can()` 改成「路由有值且（開著、或直播標記看得到、或廣告中、或 `f.vod`）」；這一列的文字照目前模式：直播 `liveTitle`、一般影片新鍵 `vodTitle`（還沒開時照 `probe` 判斷）。
- Tampermonkey 選單：文字註冊後不能改，YouTube 上改註冊新鍵 `liveMenuYt`（「直播／影片語音字幕」），Twitch 照舊 `liveTitle`（`registerMenu` 由 `live` 物件多提供一個 `menuKey()` 決定）。
- 快捷鍵 `Alt+L` 在一般影片上照樣開關（同一個 `toggle`）。
- YouTube 上「這頁沒有可以開的影片」（首頁、訂閱頁、沒有播放器）改用新鍵 `vodNoPlayer`；Twitch 照舊 `liveNotLive`。
- 有字幕軌時是否仍允許：見 D1，建議「一律允許、不偵測字幕軌」。
- 文案鍵（三語：`zh-TW`、`en`、`ja`，放在既有 `live*` 旁）：`vodTitle`、`liveMenuYt`、`vodNoPlayer`、`vodFast`（倍速提示，見設計 3）、`vodBehind`（辨識跟不上、有段落沒字幕）。若 D1 選 c 再加 `vodHasCaptions`。設定頁 `live.shortcutDesc`、`live.howDesc` 三語改寫成包含 YouTube 一般影片。

**否決**：另做一個獨立的「影片語音字幕」選單項與快捷鍵——兩個入口共用同一個控制器與同一個伺服器會話，分開只會多出「兩個都開」的狀態。

### 2. 時間軸

**建議：伺服器回「音訊位置」（塊序號＋毫秒），腳本換算成影片時間。**

- worker：`Segmenter` 記錄每塊在緩衝裡的起點（絕對樣本數＋`seq`），`_drop` 時推進基準；每個切出的段算出 `span = { startSeq, startMs, endSeq, endMs }`（段的第一個／最後一個樣本落在哪一塊、塊內第幾毫秒）。`result`、`error`、`transcribing` 都帶 `span`。interim 合入後 `Segmenter` 已有語段編號與首塊送出時間的記錄（interim 修訂 2、5）：實作前先讀合入後的 `Segmenter`，若已有逐塊記錄表就擴充它，不另建第二份。
- `live-whisper.js`：`result`／`item-error` 轉發驗證過的 `span`（四個非負整數）；崩潰時用 `transcribing` 記下的 `span`。
- `live.js`：只在一般影片會話，把 `span` 放進每個項目（成功、`LIVE_DROPPED`、辨識錯誤都帶）。直播會話的項目一個鍵都不多（回應與現在逐字相同）。
- 腳本：
  - 擷取時每次 `onaudioprocess` 讀 `video.currentTime` 與 `playbackRate`，把這個回呼的樣本對到影片時間（回呼結尾≈`currentTime − L`，往前依樣本數×倍速推）；`createLiveChunker` 改成每塊帶 `t0`（第一個樣本的影片時間）與 `rate`，另加 `drain()`（把累積到一半、至少 10 ms 的樣本當成一塊短塊交出）。`L`＝擷取管線延遲，先用 0，真機量出後定常數（未驗證）。
  - 送出時記 `x.chunkLog[seq] = { t0, rate }`；收到帶 `span` 的項目 → 純函式 `vodSpanToMedia(span, chunkLog)` 換成 `{ start, end }`（`t0 + 毫秒 ÷ 1000 × rate`）→ 放進「字幕庫」（設計 6）。
- 字幕晚到時的畫面——兩個顯示狀態（狀態條件決定，不靠延遲）：
  - **跟播（ROLL）**：正在擷取（第一次聽）時，照直播的方式「到了就顯示」（`liveLinesAfter`，最多 `displayLines` 句、15 秒後淡出），因為照影片時間顯示的話，晚 2–4 秒到的句子永遠排不上。暫停中維持 ROLL（畫面凍住、新到的句子照樣加上），不會因為按暫停就把正在讀的字幕收掉。
  - **對齊（ALIGN）**：播放頭落在「已送過」的範圍而且沒在擷取時（往回拖、重看、往前拖到聽過的地方），依影片時間顯示字幕庫裡 `start ≤ t < end + 2 秒` 的句子（最多 `displayLines` 句；「＋2 秒」＝句尾後留給短句讀完的時間），由 video 的 `timeupdate`、`seeked` 與每次取件觸發重畫。
  - 轉換：擷取開始 → ROLL；`seeked` 落在已送過的範圍 → ALIGN（清掉 ROLL 的行）；`seeked` 落在沒送過的範圍 → ROLL（清空），播放時開始擷取；ALIGN 中播到已送範圍的盡頭 → 開始擷取 → ROLL。
- 暫定字幕（interim）只在 ROLL 且正在擷取時畫；ALIGN 一律不畫暫定列。

**否決**：①腳本每塊送 `currentTime`、由伺服器算影片時間——伺服器要懂倍速與跳轉，狀態分散兩邊，而換算本身是腳本端可測的純函式；②只用現有 `seq＋audioMs` 推估——`seq` 是觸發塊（句尾靜音 0.35–1.5 秒不等、短段合併、等待後單獨送），誤差 0.5–1.5 秒，回看對不齊。

### 3. 播放操作（狀態條件→動作）

一般影片的核心是一個判斷式 **`canSend(x)`**＝正在播放（`!paused && !ended && !seeking`）、`!site.hold(id)`、倍速在允許範圍（D2）、目前位置不在「已送過」範圍、伺服器狀態可送（同現有 `onAudio` 的 `isolation-check`／`loading` 規則）。每次 `onaudioprocess`（約每 85 ms）與相關 video 事件都重算；`true→false` 時「收尾」，`false→true` 時「開新段」。

- **收尾（halt）**：`drain()` 交出半塊 → 排進佇列 → 設 `x.flushPending`；佇列送完後下一次取件帶 `flush: true`（伺服器叫 worker 把緩衝裡進行中的語音當成一段送辨識、清空緩衝，見設計 5）。會話、字幕庫、輪詢都保留。
- **開新段**：重置分塊器（丟掉前一段殘留）、記下新段起點；不需另外通知伺服器（收尾時已切斷）。
- **連續性檢查**（跳轉偵測的主要依據，不靠事件先後）：這次回呼算出的影片起點與上一次的影片終點差超過一個回呼長度（4096 樣本 ÷ 取樣率 × 倍速）→ 視為跳轉：先收尾再依 `canSend` 決定。

| 狀態條件 | 動作 |
|---|---|
| 暫停（`pause`） | 收尾；保留會話與字幕（ROLL 畫面凍住，新到的照加）；取件改長輪詢（下述）；不顯示 `livePaused`（YouTube 自己有暫停畫面）。 |
| 恢復播放（`playing`） | 重算 `canSend`；在已送範圍 → ALIGN、不送；否則開新段 → ROLL。 |
| 拖曳開始（`seeking`）／連續性檢查不符 | 收尾；回呼的音訊在 `seeked` 前一律丟掉。 |
| 拖曳結束（`seeked`），落在已送範圍 | ALIGN，不送；字幕照影片時間顯示；還在路上的結果到了照樣進字幕庫、時間到就顯示。 |
| `seeked` 落在沒送過的範圍（往前或往回都一樣） | 清空 ROLL；播放中就開新段。 |
| ALIGN 播到已送範圍盡頭 | 開新段 → ROLL。 |
| 擷取中播進一段已送範圍（往回拖到一個沒聽過的洞，往後播撞到聽過的） | 收尾 → ALIGN。 |
| 倍速改變（`ratechange`） | 收尾後依 `canSend` 重開（一段裡不混兩種倍速，換算才準）。倍速規則見 D2。 |
| 廣告（`site.hold` 為真；VOD 前置與中插廣告） | 收尾；**不關會話**、照常取件；顯示 `liveAd`；`hold` 解除且在播放 → 重算（連續性檢查會把廣告前後當成跳轉）。直播照舊走 `adWait`。 |
| 影片結束（`ended`） | 收尾；會話保留（使用者可能重看）。自動播下一部＝換片，走下一列。 |
| 換片（`yt-navigate-finish`、`loadedmetadata`、`pump`／`onPoll` 比對 ID） | 照舊 `off('nav')`（開關也關），並清掉字幕庫。 |
| `emptied` | 同元素、同影片 ID → 當跳轉收尾（未驗證：YouTube 拖到未緩衝處會不會發 `emptied`）；元素換了或 ID 變了 → 照舊 `rebind`／`off('nav')`。 |
| 播放器換了 `<video>`、音軌 `ended` | 照舊 `rebind`（字幕庫在控制器層，不跟 `run` 一起丟）。 |
| 分頁切到背景 | 擷取照常（同直播；有聲音的分頁不受計時器節流，未驗證於 Edge）；字幕不重畫，`visibilitychange` 回前景時重畫一次。 |
| 不在擷取（暫停、ALIGN、廣告、結束） | 取件改 `waitMs: 1500`（伺服器長輪詢上限 `maxPollWaitMs`），回應一到就接著發下一次、不經 `setTimeout`：請求鏈靠網路回呼推進，背景分頁的計時器節流拖不慢它，會話不會因 30 秒沒請求過期。擷取中照舊 `waitMs: 0`＋400 ms。 |
| 伺服器回 `/chunk` `dropped: true` | 這塊不算「已送過」；每段顯示一次 `vodBehind`。 |
| 收到 `LIVE_DROPPED` 或辨識錯誤的項目（帶 `span`） | 把那段從「已送過」移除（下次播到會重新辨識）。 |
| `SESSION_NOT_FOUND`（過期或伺服器重啟） | 一般影片：這個會話送出但還沒回結果的範圍改回「沒送過」；不在擷取 → 等下次 `canSend` 為真時才 `/start`（不計入「重開一次」的次數）；擷取中 → 照現有規則重開一次。 |

倍速與擷取：`captureStream()` 擷取的是元素實際輸出的聲音，Chromium 在倍速時做保持音高的時間伸縮，所以**擷取到的是加速過的語音**（未驗證於這台 Edge，包 0 量）。每秒牆鐘時間仍是同樣的樣本數，辨識負擔不變；變的是語速（辨識品質下降）與每秒產生的句數（翻譯佇列更容易滿）。換算已用每塊的 `rate` 處理。要不要限制見 D2。

**否決**：沿用直播「暫停／廣告／拖曳就 `/stop` 再 `/start`」——每次 `/start` 都會 `translator.reset('session-start')`（`live.js` 約 606；`live-claude.js` 的 `reset` 收掉常駐 claude 行程），在途的句子也被作廢，一般影片常拖曳，會一直重暖機、丟句子。

### 4. 共用與分歧

`run` 物件多一個 `x.mode: 'live' | 'vod'`（`capture()` 決定、整個會話不變）。分歧只在以下幾處，其餘共用（`req`、`mount`／`place`／`clipsOf`、`render` 的畫行、`setState`、`issue`、`off`、`sendStop`、分塊器、`livePollView`、`liveLinesAfter`、interim 的顯示）：

1. `capture()`：決定模式；`vod` 時掛 `seeking`／`seeked`／`playing`／`ratechange`／`timeupdate`，`pause`／`ended` 改接收尾，不接 `pause(x)`。
2. `onAudio()`：`vod` 時先過 `canSend`＋連續性檢查，再交分塊器；分塊帶 `t0`／`rate`。
3. `pump()`：`site.hold` 在 `live` 走 `adWait`，在 `vod` 收尾並繼續取件；`vod` 不在擷取時長輪詢。
4. `begin()`：`vod` 時 `/start` 多帶 `mode: 'vod'`。
5. `send()`：`/chunk` 回應記錄「已送過」；取件依 `x.flushPending` 帶 `flush: true`。
6. `onPoll()`：`vod` 時把帶 `span` 的項目放進字幕庫；`site.still()` 只在 `live` 呼叫（`vod` 的結束由事件處理）。
7. `render()`：ROLL 照舊；ALIGN 用字幕庫。
8. `site.can()`、面板列文字、選單鍵。
9. `issue()`：`vod` 的 `SESSION_NOT_FOUND` 規則。

新增純函式（放純邏輯段、匯出給測試）：`vodSpanToMedia`、區間集合（`vodRangesAdd`／`vodRangesRemove`／`vodRangesHas`；相鄰小於半塊時間的縫視為相連——那是 `t0` 估算誤差）、`vodCuesAt(store, t, max)`、`livePollView` 解析選填 `span`（四個非負整數，否則略過該欄位，不讓整份回應作廢）、分塊器的 `t0`／`rate`／`drain`。

**否決**：複製一份 `startVod()`——廣告、換片、身分比對、字幕層定位、錯誤處理全都相同，複製後兩份會分歧。

### 5. 伺服器端

- `/start` 選填 `mode`：`undefined`／`'live'`／`'vod'`，其他值 400 `INVALID_REQUEST`。會話記 `s.mode`。只有 `vod` 時回應多帶 `mode: 'vod'`（腳本靠它知道伺服器支援；直播回應逐字不變）。`event=session-start` 只在 `vod` 時多 `mode=vod`。
- `vod` 會話的差異（只有三點）：
  1. **不丟舊**：`chunk()` 呼叫 `whisper.sendAudio(..., { vod: true })`，worker 的 `audio` 訊息帶 `vod: true` 時略過 `LAG_DROP_MS` 判斷。理由：一般影片使用者可以暫停讓它追上，丟掉的段落在回看時會是空白；直播是「晚了就沒意義」。上限仍有 Node 端的 `maxUnackedMs`（未確認音訊超過 15 秒就在門口拒收、回 `dropped: true`，腳本知道是哪一塊）。`claudeBacklog` 不分模式（4 句）；被丟的那句帶 `span` 回去，腳本把那段改回「沒送過」。
  2. **項目帶 `span`**（設計 2）。`pushItem` 的所有呼叫點（`pump`、`pumpPlamo`、待翻溢出、`item-error`）都經同一個 `spanOf(s, job)`，直播會話回空物件。
  3. **`/poll` 選填 `flush: true`**：`live.js` 呼叫 `whisper.flush(s.num)` → worker 收到 `{"type":"flush","session":N}`（依 stdin 順序排在之前的音訊後面；讀取執行緒照原樣放進 `inbox`）→ `Segmenter.flush_all()`：緩衝裡有語音就把「第一個語音片段開頭到緩衝結尾」當成一段（走 `_emit`，語段編號照 interim 修訂 2 的單調計數用掉一號），再清空緩衝（會話不變、不碰地板）；沒有語音就只清空。直播會話收到也照做（舊腳本不會送）。
- 與 interim 的交互：flush 切出的段是「進行中語段」的定稿，帶它的語段編號，interim 的「定稿取代暫定」規則自然清掉那個暫定；flush 之後緩衝是空的，`peek_interim()` 回 `None`。`vod` 不會設 `lagging`，interim 的「`not lagging`」條件在 `vod` 恆真，其他條件（`inbox` 空、預算）照舊。interim 修訂 5 的「首塊／末塊送出時間」與本計畫的 `span` 來自同一份逐塊記錄，兩者並存。
- `stale()` 不動（它是會話作廢的地板，不是落後）。
- 不新增端點、`FEATURE_PATHS` 不動、`MIN_SCRIPT_VERSION` 維持 `0.15.46`：新欄位全部選填，舊伺服器的三個 `validate*` 都忽略多的鍵（現況 4）。

**否決**：用 `/chunk` 帶 `cut: true` 表示切斷——暫停與影片結束時沒有下一塊可以帶，最後一句會卡在緩衝裡直到恢復播放；取件是一直在跑的控制通道，放在它上面才能在任何時候切。

### 6. 快取

**建議：只在同一次頁面存活期間、記憶體裡保留「目前這部影片」的字幕庫。**

- 控制器層（不在 `run` 裡）一份 `vodStore = { id, targetLang, cues: [...], sent: [...] }`。同一部影片關掉字幕再打開、會話過期重開都沿用；換到別部影片、目標語言變了、重新整理或關分頁就丟。最多 5000 句（約 3–4 小時的對話量），超過丟最早加入的。
- 不寫 GM 儲存、不寫伺服器快取。理由：①看過什麼影片、講了什麼是隱私，寫進磁碟要另外講清楚；②目標語言、翻譯引擎、辨識模型一換就過期，失效規則比功能本身複雜；③伺服器不知道影片 ID，伺服器端快取要新增協定欄位；④第一次需求是「沒字幕時能看」，重看同一部的頻率低。

**否決**：GM 儲存跨頁面保存——上述①②，而且大小沒上限保證。

## 涉及檔案與函式

- `imt-lite/live/whisper_worker.py`：`Segmenter`（逐塊記錄、`_emit` 算 `span`、`_drop` 推進基準、`flush_all`、`clear`）；`main()`（`audio` 的 `vod` 略過 `LAG_DROP_MS`、`flush` 訊息、`transcribe_pieces` 的 `transcribing`／`result`／`error` 帶 `span`）；檔頭協定註解。
- `imt-lite/live-whisper.js`：`sendAudio`（選填 `{ vod }`）、新增 `flush(session)`、`handleMessage` 的 `transcribing`／`result`／`error` 轉發 `span`、`onCrash` 用 `busy.span`。
- `imt-lite/live.js`：`validateStartBody`（`mode`）、`validatePollBody`（`flush`）、`start`（`s.mode`、回應 `mode`）、`chunk`（`vod` 旗標）、`poll`（`flush`）、`whisper.events.on('result')`／`on('item-error')`、`pump`、`pumpPlamo`、`pushItem` 呼叫點（`spanOf`）；檔頭註解。
- `imt-lite/userscript/translate.user.js`（不動標頭其他行與 `[shell-begin]`～`[shell-end]`）：`@version`／`VERSION` → `0.15.48`；純邏輯段 `createLiveChunker`、`livePollView`、新增 `vod*` 純函式與匯出；`I18N` 三語新鍵；`startLive` 的 `site`（`probe`、`can`）、`capture`、`onAudio`、`pump`、`begin`、`send`、`onPoll`、`render`、`issue`、`off`（清字幕庫的時機）、回傳物件（`menuKey`、面板列文字）；`registerMenu`；面板那一列（約 14348）。
- `imt-lite/settings.html`：三語 `live.shortcutDesc`、`live.howDesc`。
- `README.md`：功能表「直播字幕」那列與限制段補一句 YouTube 一般影片（包 6，可與使用者確認是否要改）。
- `imt-lite/server.js`：**不改**（只確認 `FEATURE_PATHS`／`MIN_SCRIPT_VERSION` 的測試照過）。

## 分包步驟

每包先寫失敗測試、再實作、指名跑該包測試檔，最後整套 `npm test`（`imt-lite` 目錄）。以下測試檔都已確認存在：`test/live-worker.test.js`、`test/fixtures/worker_segment_check.py`、`test/live-whisper.test.js`、`test-fixtures/fake-whisper.js`、`test/live.test.js`、`test/live-fast.test.js`、`test/live-http.test.js`、`test/script-version-http.test.js`、`test/userscript-live.test.js`、`test/userscript-static.test.js`、`test/settings-i18n.test.js`。

### 包 0：真機量測（不改程式；主對話在使用者的 Edge 做，結果寫回本計畫「已實測前提」）

1. 一部 YouTube 一般影片：`video.html5-main-video` 的 `captureStream()` 有音軌（同直播）。
2. 倍速 1.5／2：擷取到的語音是否加速（用目前直播管線的辨識結果對照影片字幕涵蓋的時間範圍）。
3. 拖曳進度條、鍵盤左右鍵、章節跳轉時 video 事件的順序：`pause`／`seeking`／`seeked`／`playing`／`emptied` 各發不發。
4. 一般影片的廣告是否同一個 `video.html5-main-video`、`#movie_player.ad-showing`；廣告結束回到正片時 `currentTime` 怎麼變。
5. 擷取延遲 `L`：用有字幕的影片，比對同一句的字幕出現時間與擷取音訊的語音起點。
6. 字幕軌偵測（只在 D1 選 b／c 時需要）：`#movie_player` 上 `getPlayerResponse()`／`getOption('captions','tracklist')` 拿不拿得到、`.ytp-subtitles-button` 在有／無字幕時的狀態。

### 包 1：worker 的位置、切斷、不丟舊（`whisper_worker.py`）

- 先寫失敗測試（`test/live-worker.test.js` 透過 `worker_segment_check.py`）：
  - 一般切段、短段合併、等待後單獨送（`flush_stale`）、到上限硬切、`MAX_BUFFER_SAMPLES` 截斷、`clear` 之後，每段的 `span` 都等於「用輸入塊算出的真實起訖」（容許 0 誤差：樣本數是精確的）。
  - 中間有塊被丟（模擬 Node 端拒收、`seq` 不連續）時 `span` 仍對到正確的 `seq`。
  - `flush_all`：講到一半 → 切出「語音開頭到緩衝結尾」一段並清空；沒有語音 → 只清空；語段編號單調、不重設（interim 修訂 2）；之後的 `peek_interim()` 回 `None`。
  - `audio` 帶 `vod: true` 時 `sentAt` 超過 `LAG_DROP_MS` 也不丟、不發 `dropped`；不帶時照舊丟。
  - `flush` 訊息排在之前的 `audio` 後面處理（順序）。
  - 直播（不帶 `vod`、沒有 `flush`）的 `result` 除了多 `span` 之外其他欄位不變。
- 實作：照設計 2、5。

### 包 2：管理器轉發（`live-whisper.js`）

- 先寫失敗測試（`test/live-whisper.test.js`；`test-fixtures/fake-whisper.js` 支援回 `span`、收 `flush`）：`result`／`item-error` 帶驗證過的 `span`（不合法就不帶）；崩潰時的 `item-error` 帶 `transcribing` 的 `span`；`sendAudio(..., { vod: true })` 才寫 `vod: true`；`flush(session)` 寫出一行 `flush`；沒帶選項時寫出的 JSON 與現在逐字相同。
- 實作。

### 包 3：會話模式（`live.js`）

- 先寫失敗測試（`test/live.test.js`、`test/live-fast.test.js`、`test/live-http.test.js`）：
  - `/start` 不帶 `mode`／帶 `'live'` → 回應與現在逐字相同、項目沒有 `span`；帶 `'vod'` → 回應 `mode: 'vod'`、項目帶 `span`（Claude 與 PLaMo 兩條路、`LIVE_DROPPED`、辨識錯誤都帶）；帶其他值 → 400。
  - `vod` 會話的 `chunk` 以 `{ vod: true }` 呼叫 `sendAudio`；直播不帶。
  - `/poll` `flush: true` → 呼叫 `whisper.flush(s.num)` 一次；不帶不呼叫。
  - interim 開著時：`vod` 會話 flush 切出的定稿清掉同語段的暫定（`interimRev` 加一）。
  - `test/script-version-http.test.js` 不改即全過。
- 實作。

### 包 4：腳本純邏輯（`translate.user.js` 純邏輯段）

- 先寫失敗測試（`test/userscript-live.test.js`）：
  - 分塊器：每塊的 `t0`／`rate` 照回呼的 `currentTime` 與樣本數推得；`drain()` 交出不足 0.5 秒的尾巴（少於 10 ms 不交）；現有降頻與增益測試不變。
  - `vodSpanToMedia`：跨塊、倍速 1.5、塊不存在（回 null）。
  - 區間集合：加入相鄰、縫小於半塊視為相連、移除中間一段、`has` 的邊界（`a ≤ t < b`）。
  - `vodCuesAt`：`start ≤ t < end + 2 秒`、最多 `max` 句、依開始時間排序。
  - `livePollView`：`span` 合法才帶、不合法只丟該欄位、舊回應（沒有 `span`）照舊。
- 實作。

### 包 5：腳本瀏覽器段（`startLive`、選單、面板、文案、升版）

- 先寫失敗測試（`test/userscript-live.test.js` 的假 DOM：`youtubePage({ live: false, duration: 600 })`，video 的 `currentTime`／`playbackRate`／`paused` 可設、事件用既有 `fire`）：
  - 一般影片按選單／快捷鍵 → `/start` 帶 `mode: 'vod'`；直播照舊不帶。
  - 面板：一般影片有這一列、文字是 `vodTitle`；直播是 `liveTitle`；首頁沒有（改寫既有「一般影片沒有」的測試）。
  - 既有「標記看不到 → 提示不是直播」的測試改成：一般影片開成 `vod`；沒有播放器 → `vodNoPlayer`。
  - 暫停：不送 `/stop`、不關 AudioContext；佇列送完後下一次取件帶 `flush: true`；暫停中取件 `waitMs: 1500` 且不排 `setTimeout`；恢復 → 新段的第一塊照常送。
  - 拖曳：`seeking` 後的回呼不送音；`seeked` 到已送範圍 → 不送、畫 ALIGN（字幕庫的句子在對的時間出現、時間過了消失）；到沒送範圍 → 送。連續性檢查（不發事件、`currentTime` 直接跳）同樣收尾。
  - 廣告：`ad-showing` → 收尾、不 `/stop`、照常取件、顯示 `liveAd`；結束 → 新段。
  - `ratechange` → 收尾再開；`dropped: true` 的塊不算已送；`LIVE_DROPPED` 項目的範圍改回沒送過；`SESSION_NOT_FOUND` 在暫停中 → 不立刻 `/start`，播放時才 `/start`。
  - 換片 → `off('nav')`、字幕庫清空；同一部關掉再開 → 字幕庫沿用（回看照樣 ALIGN）。
  - 舊伺服器（`/start` 回應沒有 `mode`）：一般影片照樣能開，只有 ROLL、回看會重新辨識，不報錯。
  - interim：ALIGN 時不畫 `.cue.interim`；ROLL 照 interim 計畫。
  - Twitch、YouTube 直播既有測試全過（行為不變）。
  - 文案：新鍵三語都有（既有「提示文字：直播字幕用到的鍵三語都有」測試擴充）；診斷不印文字與影片 ID（新診斷事件 `live-mode`、`vod-state`〈from／to／why〉、`vod-cut`〈why〉只帶列舉值與數字）。
- 實作；`@version`、`VERSION` → `0.15.48`，測試裡寫死的版本加一（實作時搜 `0.15.47`；至少 `userscript-static`、`userscript-live`，並搜 `userscript-plamo`、`userscript-route`）。外殼雜湊測試不得變。

### 包 6：設定頁與說明

- 先寫失敗測試（`test/settings-i18n.test.js` 既有的三語鍵一致檢查會涵蓋；若有檢查說明文字內容的斷言就更新）。
- `settings.html` 三語 `live.shortcutDesc`、`live.howDesc` 加上「YouTube 一般影片：暫停、拖曳保留已翻的字幕，往回拖直接顯示，不重新辨識」。`README.md` 的對應段落（與使用者確認）。

## 相容性矩陣

「舊伺服器」＝合入 interim、沒有本計畫的伺服器；更舊（沒有 interim）的伺服器在本表的行為相同，只是沒有暫定字幕。

| 腳本 | 伺服器 | 情境 | 結果 |
|---|---|---|---|
| 舊（≤ 0.15.47） | 新 | 直播 | 不帶 `mode` → 直播會話；回應、項目、worker 輸入與現在相同（`span` 只在 `vod` 會話出現；worker 的 `result` 多 `span` 但 `live.js` 不轉）。 |
| 舊 | 新 | 一般影片 | 舊腳本在 `capture()` 就擋掉（照舊提示不是直播）。 |
| 新（0.15.48） | 舊 | 直播 | 與 0.15.47 相同。 |
| 新 | 舊 | 一般影片 | 舊伺服器忽略 `mode`、`flush`；回應沒有 `mode` → 腳本只用 ROLL、不記「已送過」（回看重新辨識）、暫停時最後一句要等恢復播放才切出；落後照舊丟。能用、不報錯。 |
| 新 | 新 | 直播 | 與 0.15.47 相同（測試鎖住回應逐字相同）。 |
| 新 | 新 | 一般影片 | 本計畫的完整行為。 |
| 新 | 新 | 一般影片＋`live.interim` 開 | 擷取中（ROLL）有暫定列；ALIGN 不畫；flush 的定稿取代暫定。 |
| 新 | 新 | 一般影片＋`live.interim` 關 | 同上但沒有暫定列；`/poll` 沒有 `interim` 鍵（interim 計畫的規則）。 |
| 任一 | 任一 | `X-Imt-Script` | `MIN_SCRIPT_VERSION` 仍 `0.15.46`，0.15.46 以上都放行。 |
| 新設定頁 | 舊伺服器 | — | 只有說明文字不同，不影響。 |

## 真機驗收

**前提**

- 伺服器跑新版；腳本 0.15.48 要在 YouTube 上真的生效。這台 Edge 的 YouTube 目前跑安裝版（`plans/imt-lite-loader-csp.md`：外殼 3 之前，從首頁點進影片的單頁導覽只跑安裝版）。做法依序：①請使用者在 Tampermonkey 重新安裝腳本一次（裝成外殼 3）；②開 YouTube 首頁，讀主控台 `[imt-lite:diag]` 的 `loader-status`，`active` 是 `0.15.48` 才往下。沒重裝前若要先驗，可直接開 `/watch?v=…` 網址（直接開本來就不擋 `new Function`）並確認 `loader-boot` 的 `active`；看不到就記「還沒驗」，不硬做。
- 包 0 的量測已完成，`L` 已定。
- 影片：A＝沒有任何字幕軌的日文或英文一般影片（找小頻道、確認 CC 按鈕不可用）；B＝有 YouTube 字幕的一般影片（對照時間、確認不受影響）；C＝有中插廣告的一般影片（有就驗，沒遇到記「沒遇到廣告」）；D＝YouTube 直播或 Twitch 直播（回歸）。

**截圖逐張看（頁首、播放器、字幕、控制列、選單都看；畫面怪就算沒過）**

1. 影片 A：懸浮球面板的「影片語音字幕」列；Tampermonkey 選單的「直播／影片語音字幕」。
2. 影片 A 開啟：載入提示 → 第一句字幕出現（一般、劇院、全螢幕各一張）。
3. 暫停：字幕不消失、沒有多餘提示框；暫停前最後一句在幾秒內補上。恢復後繼續出字。
4. 往回拖 30 秒（聽過的段落）：字幕在對應的話出現時出現（與聲音對照），而且伺服器紀錄沒有新的 `event=sentence`（沒重新辨識）。
5. 往前拖到沒聽過的地方：舊字幕清掉、新字幕在幾秒後出現。
6. 倍速 1.5 與 2：字幕照常（或 D2 決定的提示）。
7. 影片 B：同時開 YouTube 字幕與本功能，往回拖到聽過的段落截圖：兩種字幕出現的時間差在 0.5 秒內；YouTube 字幕本身照常顯示、不被遮住到看不見（若重疊，記下來交主對話判斷版面）。
8. 影片 C：廣告中顯示「廣告中」提示、廣告後恢復出字。
9. 換到另一部影片：字幕層與提示消失。
10. 影片 D：直播字幕與 0.15.47 相同（interim 開著時暫定列照舊）。

**只有程式驗的**

- `span` 計算、flush 順序、`vod` 不丟舊、相容矩陣每一列（自動測試）。
- 回應逐字相同（直播會話）、`MIN_SCRIPT_VERSION`／`FEATURE_PATHS` 不變。
- 診斷不含文字與影片 ID；字幕庫上限 5000 句。
- 背景分頁暫停 5 分鐘以上會話不過期：真機掛著看伺服器紀錄有無 `event=session-end reason=expired`（能做就做，做不到記「只有程式驗」）。

回報分開寫「截圖看過的」和「只有程式驗的」。

## 不做什麼

- Twitch VOD／剪輯、其他網站、m.youtube.com、YouTube Music、嵌入播放器、shorts（`youtubeRouteOf` 本來就不認）。
- 離線預先轉寫整部影片、下載音訊、跳到前面先辨識（只辨識實際播放到的聲音）。
- 跨頁面或跨影片的字幕快取、寫入翻譯紀錄。
- 自動播下一部時自動接著開（每部影片都要使用者自己開，避免不知情地用掉 Claude 額度）。
- YouTube 字幕軌的讀取或翻譯（D1 選 b／c 時只「偵測有沒有」，不讀內容）。
- 載入器外殼：`SHELL_VERSION`、`SHELL_NEEDED`、`[shell-begin]`～`[shell-end]` 內的函式、`@version` 以外的標頭行都不動。
- 不新增端點、不調高 `MIN_SCRIPT_VERSION`、不新增設定項（沿用 `live.enabled` 與 `disabledSites`）。
- 不改 interim 的規則；只在兩邊交界處對齊（設計 5）。

## 未驗證的假設

1. 一般影片的 `video.html5-main-video` 也能 `captureStream()` 取得音軌（直播已實測，一般影片沒測）。
2. 倍速時擷取到的是保持音高、加速過的語音；Whisper／Haas 在 1.5、2 倍語速下的品質。
3. YouTube 拖曳進度條時的事件順序（會不會先 `pause` 再 `playing`、會不會發 `emptied`）；章節跳轉、鍵盤快轉是否一定發 `seeking`。設計以連續性檢查為主，事件只是加速。
4. 一般影片的廣告用同一個 video 元素並加 `ad-showing`；廣告結束回到正片時 `currentTime` 的變化。
5. 擷取延遲 `L` 的大小（推測 0.1–0.2 秒）與是否穩定。
6. Edge 背景分頁：有聲音的分頁不受計時器強力節流；`GM_xmlhttpRequest` 回呼不受節流（長輪詢請求鏈靠它）。
7. 字幕軌偵測的可行性（只在 D1 選 b／c 時需要）。
8. interim 合入後 `Segmenter._emit` 的回傳形狀與逐塊記錄的實際樣子（本計畫的包 1 要依合入後的程式調整）。
9. 換段落後翻譯上下文（`live-claude.js`／`live-plamo.js` 的最近幾句）沿用前一段的內容，對譯文品質無害。
10. 從首頁單頁導覽進影片時，外殼 3 確實讓 YouTube 跑下載版（`plans/imt-lite-loader-csp.md` 的量測在另一台電腦）。

## 需要使用者決定的事

**D1　有字幕軌的影片要不要也能開語音字幕？**（前提：imt-lite 目前沒有 YouTube 字幕翻譯，見現況 1）

- a. 一律能開，不偵測字幕軌。最簡單、不依賴 YouTube 內部介面；有字幕的影片使用者自己選要看哪種。
- b. 只有沒字幕軌時才能開。要偵測字幕軌（YouTube 內部介面，改版會壞）；而 YouTube 大多數日文、英文影片有自動產生的字幕，若自動字幕也算「有字幕」，這個功能幾乎用不到。
- c. 一律能開，但偵測到字幕軌時開啟後顯示一次提示「這部影片有字幕，也可以用 YouTube 的字幕」。
- 建議 **a**（之後若要 c，偵測做成只影響提示、壞了不影響功能）。若選 b，還要決定「自動產生的字幕算不算有字幕」。

**D2　倍速怎麼處理？**

- a. 照常辨識；倍速超過 1.5 時顯示一次 `vodFast`「倍速較快，辨識可能不準」。
- b. 倍速超過 1.5 時停止送音並提示，回到 1.5 以下自動恢復。
- c. 不限制、不提示。
- 建議 **a**；包 0 量到 2 倍時辨識明顯變差，再改成 b。

**D3　選單與面板的名稱**

- a. YouTube 的 Tampermonkey 選單改成「直播／影片語音字幕」、面板列依模式顯示「直播字幕」或「影片語音字幕」；Twitch 與設定頁分頁名維持「直播字幕」。
- b. 全部改名「語音字幕」（含 Twitch、設定頁、README）。
- c. 全部維持「直播字幕」。
- 建議 **a**（只動 YouTube 上會看到的地方，設定頁分頁名不動、只改說明文字）。

## 已實測前提（包 0；使用者的 Edge、一部 3 分半有字幕的 YouTube 一般影片，頁面內用 JS 量）

- **擷取**：`video.html5-main-video` 的 `captureStream()` 有 1 條音軌（`live`），接上 `AudioContext`（48 kHz）量得到聲音。**把影片靜音（`muted`）後擷取到的聲音照常**；暫停時是全零。
- **拖曳**（`#movie_player.seekTo()` 往前到 100 秒、直接設 `currentTime` 往回到 30 秒、往前到 200 秒）：三次的事件順序都是 `seeking` → `waiting` → `seeked` → `canplay` → `playing`，各在 15–130 毫秒內完成；**沒有 `pause`、沒有 `emptied`**。所以「狀態表」的 `emptied` 那一列在一般拖曳不會遇到（保留當防呆）。暫停中拖曳：只有 `seeking`／`seeked`，仍是暫停。
- **倍速**：`setPlaybackRate(2)` 只發 `ratechange`；2 秒牆鐘時間影片前進 3.9 秒；擷取到的聲音不是零；`preservesPitch` 是 `true`。語速加倍後的辨識品質還沒量（要等功能做好）。
- **字幕軌偵測**：`#movie_player.getOption('captions','tracklist')` 在這部影片回 5 條軌；`.ytp-subtitles-button` 看得到。D1 選 a 用不到。
- **沒量到**：廣告（這次沒出現廣告）、擷取延遲 `L`、章節跳轉與鍵盤快轉、背景分頁的節流、沒有任何字幕軌的影片。

## 修訂 1（Codex 審計畫後；與前文衝突處以本節為準）

### R1　切段用「段號」保證順序，不用一個布林值（取代設計 3 的 `flushPending`、設計 5 的 `flush: true`）

- 腳本每次「開新段」把 `x.seg` 加一（整個頁面存活期間單調遞增，不因會話重開歸零）。每一塊音訊帶它所屬的 `seg`；`chunkLog[seq]` 多記 `seg`。
- `/chunk` 選填 `seg`（非負整數；放哪裡照現有 `/chunk` 帶 `seq` 的方式，實作前先讀 `validateChunkBody`——未驗證）。`live.js` 原樣轉給 `sendAudio`，worker 的 `audio` 訊息帶 `seg`。**worker 看到這一塊的 `seg` 和上一塊不同，就先 `flush_all()` 再放進緩衝**——所以不管切斷指令有沒有到、先到後到，兩段的音訊都不會被接成一句，`span` 也不會跨段。
- 暫停、影片結束這類「後面沒有下一塊」的情況才需要主動切：`/poll` 選填 `flushSeg: N`（取代 `flush: true`）。worker 只在「目前緩衝屬於段 N」時切；已經換段（N 比目前的小）就什麼都不做。重複送、晚到都無害。
- 腳本端：收尾時把「要切的段號」記成 `x.cutSeg = 該段的 seg`（數值，不是布林；後一次收尾覆蓋前一次也沒關係，因為前一段在換段時已被 worker 切掉）。送出規則：這一段的塊全部送完（含 `drain()` 的半塊）之後的下一次取件帶 `flushSeg`；伺服器回應裡帶 `flushed: N` 才清掉 `x.cutSeg`（沒回就下次再帶）。
- 測試（包 1、3、5 各補）：新段的塊比切斷指令先到 → 仍是兩句、各自的 `span` 不跨段；連續三次快速收尾／開新段 → 三段各自成句；`flushSeg` 晚到（已換段）→ 不切、不清緩衝；暫停後沒有新塊 → `flushSeg` 把最後一句切出來。

### R2　「已送過」分成「等結果」與「已定案」，會話一結束就把等結果的撤回（取代設計 6 的單一 `sent`）

- 兩個區間集合：`pending`（伺服器收下了、結果還沒定案；屬於目前這個 `run`）與 `done`（已定案；屬於字幕庫，跨 `run` 保留）。
- 定案的依據由伺服器給：`vod` 會話的 `/poll` 回應多帶 `settled: { seq, ms }`＝「這個位置之前的音訊都已經有結果（成句並翻完、或確定是靜音／被丟）」。算法：worker 每次處理完一塊回報緩衝的基準位置（`_drop` 之後的第一個還留著的樣本）；`live.js` 取「worker 回報的位置」與「還在辨識或翻譯中的最早一句的 `span` 起點」兩者較早的那個。直播會話不帶這個鍵。
- 腳本：`settled` 之前的 `pending` 搬到 `done`；`LIVE_DROPPED`／辨識錯誤的項目帶 `span`，那一段從兩個集合都移除；`/chunk` 回 `dropped: true` 的塊不進 `pending`。
- **任何 `run` 結束**（`off()`：手動關、換片以外的各種結束；`rebind()`；`SESSION_NOT_FOUND`）→ 清空 `pending`（`done` 與字幕保留）。之後播到那些位置會重新送音。
- `canSend` 的「不在已送過範圍」＝不在 `done` 也不在目前 `run` 的 `pending`。ALIGN 只在 `done` 範圍內成立；落在 `pending`（結果還在路上）時不送音、畫面先空著，結果到了照影片時間顯示。
- 測試：辨識中關掉再打開 → 那段不在 `done`、重播時重新送音；`rebind` 同理；`settled` 推進後 `pending`→`done`；靜音段也會定案（重播不重送）；翻譯中的句子卡住 `settled` 不前進。

### R3　ROLL 只顯示「目前這一段」的結果

- 項目帶 `span` → `chunkLog[span.startSeq].seg`。**只有 `seg === x.seg`（目前正在擷取的那一段）的項目才進 ROLL 畫面**；其他一律只進字幕庫（之後 ALIGN 才會顯示）。`chunkLog` 找不到（極舊的塊已被清掉）→ 只進字幕庫或丟棄，不畫。
- 暫定字幕：`vod` 會話的 `interim` 多帶 `startSeq`（語段第一塊的序號；interim 計畫已有逐塊記錄），腳本用同一條規則過濾；不屬於目前段的暫定不畫。
- 暫停中（沒有在擷取）維持 ROLL 的那一段＝最後擷取的那一段，它晚到的句子照樣加上。
- 測試：跳轉前送出的句子在跳轉後才回來 → 不出現在新段的畫面、但在字幕庫裡；往回拖到那裡 → ALIGN 顯示它。

### R4　字幕庫淘汰時同步撤回範圍

- 超過上限淘汰最早加入的句子時，`done` 同步扣掉「被淘汰的句子的起點，到同一個連續範圍裡下一句還留著的句子的起點（沒有下一句就到範圍結尾）」。被淘汰的地方重播時會重新辨識。
- 測試：塞到上限以上 → 最早的句子不見、對應範圍不在 `done`；留著的句子與範圍不受影響。

### R5　舊伺服器（`/start` 回應沒有 `mode: 'vod'`）一律照直播的做法

- 取代相容矩陣「新腳本＋舊伺服器＋一般影片」那一列：腳本看到回應沒有 `mode`，這個 `run` 就**不保留會話**——暫停、拖曳、倍速改變、廣告都照現在直播的流程結束會話（`/stop`），條件恢復時開新會話；只有 ROLL、沒有字幕庫與 ALIGN、不送 `seg`／`flushSeg`。這樣舊伺服器的緩衝不會把跳轉前後的聲音接成一句（`/stop` 會清掉）。代價：暫停前最後半句會被丟（和現在直播暫停相同）。
- 測試：假伺服器不回 `mode` → 暫停送 `/stop`、恢復 `/start`；跳轉同；不出現 `flushSeg`。

### 連帶調整

- 包 1 增加 `audio` 的 `seg`（換段先切）、`flush` 訊息改成 `{"type":"flush","session":N,"seg":M}`、每塊處理完回報緩衝基準位置（放在既有回給 Node 的確認訊息裡；沒有合適的既有訊息就新增 `{"type":"settled",...}`，直播不發）。包 2 轉發這三樣。包 3 加 `settled` 的計算與 `flushed`。包 4 的區間集合改成 `pending`／`done` 兩份與淘汰規則。包 5 加 R1–R5 的測試。
- 相容：新增的請求欄位（`mode`、`seg`、`flushSeg`）與回應欄位（`mode`、`span`、`settled`、`flushed`、`interim.startSeq`）全部只在 `vod` 會話出現；直播會話的請求與回應逐字不變。

## 計畫審查紀錄

- Codex plan-review 第 1 次（needs-attention，3 high＋2 medium，全部採納，寫成修訂 1）：①`flushPending` 布林值保證不了新舊段的切斷順序 → 每塊帶段號、worker 換段先切、切斷指令帶段號（R1）；②關閉或 `rebind` 後沿用「已送過」會留下永遠沒有字幕的範圍 → 分成等結果／已定案，伺服器回 `settled`，會話結束撤回等結果的（R2）；③跳轉後晚到的舊段結果會出現在新段 → ROLL 只收目前這一段的項目（R3）；④字幕淘汰沒同步撤回範圍（R4）；⑤舊伺服器忽略切斷、會把跳轉前後的聲音接成一句 → 舊伺服器一律照直播流程結束會話（R5）。
