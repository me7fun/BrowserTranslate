# Twitch 錄影與精華片段的語音字幕（沿用一般影片模式）

> 草案由 Claude 的唯讀規劃代理（Opus）撰寫（Antigravity 這次沒有產出）；Claude 修訂：補上 Edge 實測的「包 0」結果、片段跨來源音訊的處理、`clips.twitch.tv` 會轉址，並把 D1／D2 定為建議選項。

## 目標
使用者回報「Twitch 非直播沒有翻譯」。讓 Twitch 錄影（`twitch.tv/videos/<數字>`）與精華片段（`twitch.tv/<頻道>/clip/<slug>`）也能開語音字幕，**完全沿用 YouTube 一般影片模式**（`plans/imt-lite-vod-speech.md`：mode `'vod'`、`vodKeeps`、照時間顯示、跟播、拖曳、暫停、倍速、字幕庫、伺服器 vod 會話）。Twitch 直播與 YouTube 的行為不變；外殼範圍、`SHELL_VERSION`、`shell-hash.json`、標頭不動；版本號另外處理；伺服器程式不改。

## 已實測前提（包 0，2026-12-12 在使用者的 Edge）
- **錄影頁**：播放器 `[data-a-target="video-player"]` 裡有唯一一個 `<video>`；`readyState` 4、`duration` 有限（例如 22162 秒）、`currentSrc` 是 `blob:`（MSE）；`captureStream()` 有 1 條音軌。
- **頻道正在直播時，錄影頁上也找得到 `LIVE_BADGE_SEL`**（整頁找）→ 一定要用網址決定模式，不能用直播標記。
- **單頁換頁**（錄影→另一部錄影）：沿用同一個 `<video>` 元素；網址先變，之後依序 `pause`→`emptied`→`loadstart`→`loadedmetadata`→`seeking`→`playing`。
- **精華片段**（`www.twitch.tv/<頻道>/clip/<slug>`）：同一個播放器選擇器、唯一一個 `<video>`；`duration` 約 30 秒、`loop` false；`currentSrc` 是 CloudFront 上的 MP4（跨來源）。**直接 `captureStream()` 丟 `SecurityError`（cross-origin data）**。用 `fetch(src, {mode:'cors'})` 測，伺服器有給 CORS（`type:'cors'`、200）。把 `video.crossOrigin='anonymous'` 後重新指定同一個 `src`、回到原時間再播放 → `captureStream()` 有音軌、播放正常（截圖看過）。
- **實測更正（2026-12-12，實作後在使用者的 Edge）**：上一條的 `crossOrigin='anonymous'` 重載不成立——片段 CDN（`…cloudfront.net/nauth/…?token=…&sig=…`）對媒體元素的匿名請求一律失敗（video error code 4；換片段、首次載入、加快取破壞參數、離屏 video 都一樣），失敗後 Twitch 自己把 `src` 清空並顯示「無法觀看（#4000）」，播放器救不回來。可行的是 `fetch(currentSrc, {mode:'cors'})`（不加 Range，加了會觸發預檢而失敗）→ 200、12 MB 不到 1 秒 → `src = URL.createObjectURL(blob)` → 還原時間後 `play()`，`captureStream()` 有音軌、畫面正常（截圖看過）；換來源時 Twitch 只看到 abort／emptied／loadstart，不會重設播放器。
- **`clips.twitch.tv/<slug>` 會轉址到 `www.twitch.tv/<頻道>/clip/<slug>`** → 不另外處理 `clips.twitch.tv` 網域（路由函式可以認它，但實際到不了那裡）。
- slug 實例長度 57 字元（含 `-`、`_`），大小寫混合。
- 廣告：這次沒遇到（帳號狀態未知），**未驗證**。

## 現況（行號為 origin/main bbbcc0f 的 `yakuru/userscript/translate.user.js`）
- `twitchChannelOf`（約 5119）只認單段路徑；`TWITCH_RESERVED_RE`（約 5106）；`twitchIsLive`（約 5125）。
- Twitch site 物件（約 9809–9823）：`id = twitchChannelOf`、`ad`／`hold` 固定 false、`probe` 只回 `live`、`can = !!twitchChannelOf`、`tags: true`。
- YouTube site 物件（約 9771–9808）的 `probe` 多算 `f.vod`（有 video、readyState ≥ 2、沒直播標記、不在廣告、duration 有限正數），`can` 看 `f.vod`。
- `start()`（約 10068）、`capture()`（約 10101–10106）、等音軌（約 10113）、`loadedmetadata→checkId`（約 10138）、`onPoll` 比對 id（約 10528）都寫死 `yt`。其餘 vod 邏輯與網站無關。
- 伺服器 `live.js`／`server.js` 不看網站、不收影片 id（腳本的 `x.id` 從不送伺服器）→ 不改。
- 選單 `menuKey`（約 10738）只註冊一次；面板列 `rowKey`（約 10732）、面板（約 16517）。三語文案 `vodTitle`、`liveMenuYt`、`vodNoPlayer` 都已存在。
- 外殼範圍三段（約 5537–5773、6374–7025、19241–19252）都不在本次改動內。

## 步驟
### 包 1：`twitchRouteOf(href)`（純函式，放 `twitchChannelOf` 旁、加進匯出）
- 回 `{ kind:'channel'|'video'|'clip', id } | null`：
  - channel：`id = twitchChannelOf(href)`（逐字相同）。
  - video：`^https://(?:www\.|m\.)?twitch\.tv/videos/(\d{1,12})(?:[/?#]|$)` → `twitch:v:<數字>`。
  - clip：`^https://(?:www\.|m\.)?twitch\.tv/(\w{2,25})/clip/([\w-]{1,100})(?:[/?#]|$)`，以及 `^https://clips\.twitch\.tv/([\w-]{1,100})(?:[/?#]|$)`（排除 `embed`、`create`）→ `twitch:clip:<slug>`（保留大小寫）。
  - 其他（`player.twitch.tv`、`/videos`、`/<頻道>/videos`、`/<頻道>/clips`、http、其他網域）→ null。
- `twitchChannelOf`、`TWITCH_RESERVED_RE`、`twitchIsLive` 不改。

### 包 2：Twitch site 物件照路由分兩種頁
- `id` ＝ 路由的 id（頻道頁不變）。`ad`／`hold` 維持 false（見包 5）。
- `probe()`：播放器裡的 `video`；vod 頁 `ready` 門檻 `readyState >= 2`（直播頁維持 1）；`f.vodPage`；`f.vod = vodPage && video && ready && duration 有限正數`；回 `{ video, f, live: !vodPage && video && twitchIsLive(f), vod: f.vod }`。**錄影／片段頁 `live` 一律 false，頻道頁 `vod` 一律 false。**
- `can: () => !!route()`；新增 `noKey()`：vod 頁 `'vodNoPlayer'`、其他 `'liveNotLive'`；YouTube site 也加 `noKey: () => 'vodNoPlayer'`。
- `still`、`tags` 不變。

### 包 3：控制器的通用化（把只看 `yt` 的地方改成「YouTube，或 vod 頁／vod 模式」）
1. `start()`：提示改用 `site.noKey()`。
2. `capture()`：等媒體就緒的條件改成 `(yt || p.f.vodPage)`；`if (!(yt && p.vod))` 改成 `if (!p.vod)`，提示 `site.noKey()`。
3. 等音軌：`(yt || x.mode === 'vod') && !audio.length`。
4. `loadedmetadata → checkId`：`if (yt || x.mode === 'vod')`。
5. `onPoll` 的 id 比對：`(yt || x.mode === 'vod') && …`。
6. `onAudioVod` 開頭：Twitch 才加 `if (!yt && site.id(true) !== x.id) { off('nav'); return; }`（實測網址先變、元素沿用，這樣換片後第一個音訊回呼就收掉，不會把新片的聲音當舊片送）。
7. 不新增閒置時的監聽（Twitch 閒置照舊只聽快捷鍵與 `pagehide`）。
8. `rowKey`：Twitch 在 vod 會話或 vod 頁 → `'vodTitle'`，否則 `'liveTitle'`。
9. `menuKey`：**D1 定 a**——Twitch 也用 `'liveMenuYt'`（「直播／影片語音字幕」，和 YouTube 一致）；改兩個既有斷言。
10. 註解從「YouTube 一般影片」改成「一般影片（YouTube、Twitch 錄影／精華片段）」。`diag('live-mode')` 不加欄位。

### 包 4：精華片段的跨來源音訊（Claude 修訂新增）
- 擷取前：vod 頁、`captureStream()` 丟 `SecurityError`，而且 `video.currentSrc` 是 `https:` 且不是 `blob:`、`video.crossOrigin` 還沒設 → 執行一次「切成匿名跨來源」：記下 `currentTime`、`paused`、`playbackRate`，設 `video.crossOrigin = 'anonymous'`，`video.src = currentSrc`，等 `loadedmetadata` 後還原時間（與倍速），原本在播就 `play()`；之後重試一次 `captureStream()`。
- 每個 video 元素最多試一次（`WeakSet` 記住）；重試仍失敗或載入出錯（`video.error`、逾時 10 秒）→ 走既有的 `off('no-audio','liveNoAudio')`，不再重試。
- 只在使用者按下開啟語音字幕時才做（閒置不碰播放器）；直播頁與 MSE（`blob:`）不走這條。
- 已知副作用：重新載入會有不到 1 秒的停頓；這是使用者主動開字幕時才發生。
- **實測更正（取代上面「切成匿名跨來源」的做法，原因見「已實測前提」的更正）**：改成先 `fetch(currentSrc, {mode:'cors', credentials:'omit'})` 下載整個片段（20 秒逾時、200 MB 上限；下載中播放器完全不碰；下載失敗只提示 `liveNoAudio`），下載完 `src` 換成 `blob:`、`loadedmetadata` 後還原時間倍速、原本在播就續播，再擷取；載入出錯或 10 秒逾時 → `src` 設回原網址並還原（下面「失敗要把播放器還原」改成這個，不再有 `crossOrigin` 要拿掉）。下載中關字幕 → 中止下載、不碰播放器；換了來源後關掉的還原、關掉又開的接手、身分檢查照下兩條。blob 在播放器換成別的來源時收回，成功後保留。（Codex 審 diff）下載遇到網路錯或逾時不算試過，使用者下一次手動開啟會重新下載（不自己重試）；非 2xx、超過上限、建不出 blob 與換成 blob 後仍失敗照舊只試一次。網站把持有 blob 的 `<video>` 整個移除而沒換來源時，在下一次開始切換、會話關掉（含播放器重綁）時檢查持有者 `isConnected`，不在頁面上就收回（不用計時器輪詢）。
- **身分檢查（Codex 審計畫第 1 條）**：切換開始時記下 `{ run: x, id: x.id, video, src: 原 currentSrc }`。`loadedmetadata`、逾時、`error` 的每個回呼一開始都檢查：`run === x`（會話還是同一個）、`site.id(true) === x.id`（網址還是同一個片段）、`video.currentSrc` 仍是剛設的那個 src；任何一項不符 → 只清掉自己的監聽與計時器，**不還原時間、不 play()、不重試擷取、也不呼叫 off()**（不能把新的會話關掉）。使用者在等待中關掉字幕 → `off()` 先清掉這些監聽與計時器。
- **失敗要把播放器還原（Codex 審計畫第 2 條）**：切換失敗（`error`、10 秒逾時、重試擷取仍丟錯）而且身分檢查仍成立 → 先把 `crossOrigin` 移除（`removeAttribute('crossorigin')`），`src` 設回原 currentSrc、還原時間、倍速，原本在播就 `play()`；確認還原後再 `off('no-audio','liveNoAudio')`。身分檢查不成立就不碰播放器（那時已是別的片段）。成功時保留 `crossOrigin='anonymous'`（關字幕後也不改回：同一個 src 在匿名模式下照常播放，再改回反而又要重載）。

### 包 5：廣告（保守）
- **未驗證**：錄影廣告是否在同一個 `<video>`。Twitch 的 `hold` 回 false，靠既有 vod 模式的時間連續性與事件處理；寫進 README 限制「Twitch 錄影的廣告偵測不到，廣告的聲音可能也會被辨識」。不猜 DOM 標記（猜錯會讓字幕永遠不出）。

### 包 6：說明文字（三語）
- `settings.html`：`live.desc`、`live.shortcutDesc`、`live.howDesc` 加上 Twitch 錄影與精華片段；`us.liveGateAuto` 的「回到直播頁」改成「直播或影片頁」。
- `README.md`：拿掉「不含 Twitch 的錄影」，補上 Twitch 錄影／片段與廣告限制。
- **D2 定 a**：Twitch 非影片頁（目錄、首頁）按快捷鍵的提示照舊。

## 測試方式
- `userscript-live.test.js`：
  - `twitchRouteOf` 純函式：頻道頁與 `twitchChannelOf` 相同；`/videos/<n>`（www／m／無前綴、`?t=`、`#`、結尾斜線）；clip 兩種網址同一個 id、保留大小寫；各種 null 情況。
  - 錄影開啟：`/start` body 帶 `mode:'vod'`、`live-mode` 診斷、`seg`、字幕層掛在播放器；同測試的 Twitch 直播頁照舊不帶 mode。
  - **錄影頁同時有整頁直播標記**（實測情境）→ 仍走 vod；**錄影頁 duration Infinity** → 不開、`vodNoPlayer`；**頻道頁 duration 有限** → 照舊不開、`liveNotLive`。
  - 片段：`captureStream` 第一次丟 SecurityError → 設 `crossOrigin`、重設 src、還原時間、第二次成功並開成 vod；第二次仍失敗 → `liveNoAudio`、不無限重試；`blob:` 來源不走這條。
  - 片段切換的身分與還原：等待中關掉字幕 → 之後的 `loadedmetadata` 不 seek、不 play、不開會話；等待中換到另一個片段（網址與 src 變了）→ 舊回呼不碰新片段、不關新會話；等待中又開了新會話 → 舊的逾時不會 off 新會話；載入出錯或逾時 → `crossOrigin` 被移除、src 與時間還原、原本在播的繼續播，然後才 `liveNoAudio`。
  - 媒體未就緒等待、沒有播放器、暫停／拖回聽過的段落／倍速抽樣、舊伺服器流程、換頁（同一元素、網址先變 → 下一個音訊回呼 `off('nav')`、新片聲音不送）、面板列文字、選單文字（D1 a）、診斷不含影片 id／slug、閒置 0 請求 0 計時器。
  - 既有 `twitchChannelOf`／`twitchIsLive` 測試不改；既有「VOD 網址連快捷鍵都不讀設定」改寫成 `/directory`。
- `settings-i18n.test.js`：三語說明的正規表示式跟著改；新增三語都提到錄影／片段。
- 伺服器測試不改、照過。`npm test` 全過（大寫 `C:\`）；外殼雜湊測試不變。
- 真機（主對話，Edge 截圖逐張看）：錄影開啟出字（一般／劇院／全螢幕）、暫停恢復、拖回聽過段落、拖到沒聽過的地方、換另一部錄影字幕層消失；片段出字；回歸 Twitch 直播、YouTube 直播、YouTube 一般影片。

## 不做什麼
- 不改外殼、標頭、版本號、伺服器程式、`twitchChannelOf`／`TWITCH_RESERVED_RE`／`twitchIsLive`；不加新文案鍵。
- 不做 Twitch 廣告偵測、嵌入播放器（`player.twitch.tv`）、舊式 `/<頻道>/v/<id>` 網址、小視窗播放器。
- 不加 Twitch 閒置時的換頁監聽。

## 風險與未知
1. 錄影廣告（未驗證）：若在同一元素播，廣告的字幕可能寫進字幕庫；換頁或關分頁即清掉；README 寫明。
2. 片段的 CloudFront 網址若帶會過期的簽章：重設同一個 src 是在使用者按下時立刻做，應在有效期內；失敗就走 `liveNoAudio`。
3. Twitch 改版選擇器：回 `vodNoPlayer`，不會誤擷取別的 video。
4. 倍速時擷取的語音是否加速（YouTube 已實測，Twitch 未測）：沿用既有連續性檢查。

## 計畫審查紀錄
- 2026-12-12 Codex plan-review：2 條全採納——片段重載的非同步等待要檢查會話、網址、src 身分，舊回呼不碰新會話與新片段；切換失敗要把 crossOrigin、src、時間、播放狀態還原後才結束。
