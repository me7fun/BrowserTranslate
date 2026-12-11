# imt-lite 字幕視窗可拖曳（直播字幕、影片字幕）計畫（imt-lite-subtitle-drag.md）

> 草案由 Claude（Opus 代理）讀程式後撰寫，主對話審閱。行號是撰寫當時的位置，實作前請用函式名重新定位。

> 主對話審閱後的處置：D1～D5 都先照各自的建議 a 動工（使用者不在；之後要改不牽動位置模型與儲存格式）。D4「點一下字幕不再暫停影片」列進決策報告的「要留意的」讓使用者知道。主工作目錄目前有別的對話未提交的改動：實作在獨立 worktree 做、推送用暫時 worktree。

## 目標

使用者原話整理：**字幕視窗可拖曳調位置（直播字幕、影片字幕）：按住拖曳、每個網站各自記住位置、雙擊回預設。**

- 語音辨識字幕（Twitch 直播、YouTube 直播、YouTube 一般影片；`startLive` 的字幕層）與 Prime Video 雙語字幕（`startPrimeVideo` 的字幕層）都能用滑鼠按住字幕框拖到播放器內任何位置。
- 放開時記下位置；同一個網站（主機名稱）之後重新整理、換片、全螢幕、劇院模式都照這個位置（照播放器大小換算）。
- 連按兩下字幕框回到預設位置（＝現在程式算的位置），並忘掉這個網站的紀錄。
- 拖曳、放開、連按兩下都**不能**讓播放器暫停／播放、進出全螢幕。
- 沒拖過的使用者畫面不變（例外見「需要使用者決定的事」D1）。
- 腳本升 0.15.49；不動載入器外殼、不加伺服器端點、`MIN_SCRIPT_VERSION` 維持 `0.15.46`。

## 現況（附依據）

### 1. 語音辨識字幕層（`startLive`，約 L8718 起）

- **掛在哪**：`mount(video)`（約 L8859）建一個 `div#imt-lite-live`（`LIVE_HOST_ID`），`attachShadow({ mode: 'closed' })`，掛到 `video.closest(site.sel) || video.parentNode`。`site.sel` 在 Twitch 是 `LIVE_PLAYER_SEL = '[data-a-target="video-player"]'`、在 YouTube 是 `YT_PLAYER_SEL = '#movie_player'`。沒有播放器（只顯示提示）時掛在 `body`、`position:fixed`。
- **宿主樣式**：`all:initial` 後 `position:absolute; inset:0; overflow:hidden; pointer-events:none; z-index:2147483640`（L8866–8867）。shadow 內樣式＝`LAYER_CSS`＋`.off`＋`.toast{pointer-events:none;cursor:auto;}`＋`LIVE_INTERIM_CSS`（L8869）。
- **預設位置**：`LAYER_CSS`（L5761）的 `.stack{position:absolute;left:4%;right:4%;bottom:0;...;align-items:center}`，`mount` 再把 `stackEl` 的 inline `bottom` 設成 `12%`（L8873）。也就是「字幕區塊底邊在宿主高度的 12%、水平置中、最寬 92%」。**沒有避開播放器控制列**（YouTube 的 `.ytp-chrome-bottom`、Twitch 的控制列都沒讀）。
- **宿主大小怎麼算**：`place(video)`（L8902）用 `liveClipRect(video 的矩形, clipsOf(video))`（L4779）＝影片元素矩形與「會裁切它的祖先」的交集，寫成宿主的 `top/left/width/height` 像素；算不出就 `inset:0`。
- **`clipsOf`（L8888）在做什麼**：從 video 往上找 `overflow` 不是 visible 的祖先（分 X／Y 軸），到 `document.fullscreenElement` 為止。原因是 Twitch 用 aspect-ratio 把影片撐高、再由外層裁切；交集＝畫面上真的看得到的影片範圍。**它跟避開聊天室無關**。
- **`place` 何時被呼叫**：`mount` 結尾；`ResizeObserver` 觀察 video 與所有裁切祖先（L8880–8883，劇院模式、全螢幕、視窗縮放都會觸發）；每次 `render(x)`（L8934–8936）。
- **全螢幕／劇院模式**：宿主在播放器盒子裡，全螢幕元素是播放器盒子的祖先時自然跟著進全螢幕；大小變化由上面的 `ResizeObserver` 處理。Twitch 與 YouTube 的全螢幕容器不同，但都不必搬宿主（宿主永遠在 `site.sel` 那一層）。
- **畫字幕**：`render(x)`（L8934）每次 `stackEl.textContent = ''` **清空重建**所有 `.cue`（定稿列）與 `.cue.interim`（暫定列），最後 `stackEl.className = ... 'stack on' | 'stack'`（會蓋掉 stack 上其他 class）。字級 `subtitleFontPx(宿主寬, pct)`（L2682，寬×2.6%×pct）。`x.view === 'align'` 時照影片時間挑句（`vodAlignLines`），否則照到達順序（`x.lines`）。暫定列太長時用 `liveTailFit(..., (w*0.92)/px - 1)` 只留結尾。
- **提示**：`toast(key)`（L8923），在 `.toasts`（`LAYER_CSS`：`top:6%` 置中），直播層把 `.toast` 設成 `pointer-events:none`。DOM 順序是 toasts 先、stack 後（L8871–8872），所以 stack 疊在提示上面。
- **滑鼠事件**：字幕層沒有任何滑鼠事件；整層 `pointer-events:none`，點字幕的位置等於點影片（YouTube／Twitch 的點擊暫停、連按兩下全螢幕都會生效）。
- **閒置監聽**：模組啟動時只在 `window` 捕獲階段聽 `keydown`（快捷鍵）、`pagehide`、YouTube 換頁事件（L9588–9591）。
- **出錯處理**：`g(fn, label)`（L8823）任何例外都會 `off('error')` 並讓整個直播字幕模組 `dead = true`。

### 2. Prime Video 字幕層（`startPrimeVideo`，約 L6834 起）

- **掛在哪**：`ensureHost()`（L8047）找 `SEL_SURFACE = '#dv-web-player .atvwebplayersdk-video-surface'`，找不到用播放器 `#dv-web-player`；`mountHost(container)`（L7993）建 `div#imt-lite-layer`（`LAYER_ID`），`attachShadow({ mode: 'open' })`。
- **宿主樣式**：`position:absolute; pointer-events:none; z-index:2; overflow:visible`（L7997–8001）。shadow 內只有 `LAYER_CSS`；`.root` 裡依序是 `.stack`、`.toasts`、`.status`（toasts 疊在 stack 上面）。
- **預設位置**：`updateLayout()`（L8063）用 `layerRect`（L2654）＝影片「實際畫面」（`pictureRect`，扣掉上下／左右黑邊）在容器裡的位置，寫成宿主的 left/top/width/height。字幕區塊底邊＝`stackBottomPx`（L2667）：畫面高×設定頁「離底部的距離」`bottomPercent`（0–40，預設 10）；**播放器控制列出現時**（`SEL_CONTROLS_TITLE` 存在）抬到進度條把手上方 `CONTROLS_GAP_PX = 24`px，最多抬到畫面高 80%（`STACK_MAX_RATIO`）；找不到把手就抬 30%。結果寫在 `stackEl.style.bottom`。`layout` 物件以 JSON 當鍵，沒變就不動 DOM。
- **何時重算**：`refresh()`（L8550）＝`ensureHost → updateLayout → updateAd → updateNative → applyOverlay → renderNow → updateStatus → flushIssueToast`。`refresh` 由 video 的 `ResizeObserver`（L7899）、`fullscreenchange`（L8678）、播放器 class／子樹的 MutationObserver（控制列出現與收起、L7817–7820）、video 事件等觸發。播放中 `renderNow` 每個 animation frame 跑，畫面鍵沒變就不動 DOM；變了用 `stackEl.replaceChildren(...)` 重建 `.cue`。
- **與播放器自己的字幕**：`setHideStyle`（L8333）只在我們的字幕區塊顯示時插入 `HIDE_CSS`（藏 `#dv-web-player p:has(.atvwebplayersdk-captions-text)`）；我們藏起來時原生字幕回來，位置由播放器自己決定。
- **「字幕對齊中…」**：是常駐狀態標籤 `.status`（`statusLabel` 回 `aligning`，L1994），位置 `top:3%; left:2%`，`pointer-events:none`；不是字幕區塊的一部分。
- **Alt＋逗號／句點微調**：`onKeyDown`（L7204）＋`showOffsetHint`（L8451），提示放在 `.toasts`；Prime Video 的 `.toast` 是 `pointer-events:auto`、點一下關掉（`makeToastEl`，L8415）。
- **滑鼠事件**：字幕區塊沒有；只有提示可點。
- **出錯處理**：`life.guard`（L6948）出錯會讓整頁 Prime Video 字幕收尾停用。

### 3. 懸浮球拖曳（`startWebpage` 裡，可借鏡的部分）

- `onBallDown`（L15126）：只認 `e.isTrusted === true` 且左鍵（`button === 0`）；記起點；在 `window` 捕獲階段**拖曳期間才**加 `pointermove`／`pointerup`／`pointercancel`（`listen(dragListeners, ...)`）。
- 起拖門檻：`isBallDrag(dx, dy)`（L3888）＝`Math.hypot(dx, dy) > BALL_DRAG_THRESHOLD_PX`（5，L2857）。**代表的狀態**：按下後位移超過 5px 才算「拖曳」，剛好 5px 以內是「點擊」（手抖範圍）。
- 點擊與拖曳的區分：`onBallUp`（L15146）拖過就設 `suppressClick = true`，`onBallClick`（L14889）看到就吞掉那一次 click。
- 位置：只存垂直百分比，`writeStored(BALL_KEY_TOP = 'ball.topPercent', pct)`（數字），放開時寫一次；`ballTopPx`／`ballPercentOf`（L3874–3885）夾在視窗上下各留 `BALL_EDGE_MARGIN_PX = 8`。
- 沒用 `setPointerCapture`；沒有連按兩下。
- **可共用的**：`isBallDrag`（門檻語意相同，直接重用）、「只認受信任的左鍵」「放開才寫一次」「拖過就吞下一次 click」的做法。**不能直接共用的**：球是 `position:fixed` 掛在 `documentElement`、自己的元素收事件；字幕在播放器裡、底下的播放器會收到冒泡上去的事件，要另外處理（見設計 2）。

### 4. GM 儲存與設定頁

- 標頭 `@grant` 只有 `GM_xmlhttpRequest`、`GM_getValue`、`GM_setValue`、`GM_registerMenuCommand`、`unsafeWindow`（L9–13）。**沒有** `GM_addValueChangeListener`、`GM_deleteValue`、`GM_listValues`；加 grant 要改標頭＝要重裝（知識庫 `pitfalls/userscript-loader-cannot-change-metadata`），本計畫不加。
- GM 儲存是「整個腳本一份」、不分網站：設定頁（`127.0.0.1/settings`）上的腳本 `startSettingsPage`（L6758）寫的 `serverOrigin`、`token`、`settingsCache`，各網站的腳本都讀得到（`pairedOrigin()`、`liveCacheView(stored(SETTINGS_CACHE_KEY))`）。所以「以網站為單位」要自己把主機名稱放進鍵。
- 既有的「多筆放一個鍵」前例：`OFFSET_STORE_KEY = 'subOffsets'`（L1783），值是 JSON 字串 `{ "鍵": { ms, at } }`，`writeStoredOffset`（L1944）讀改寫、超過上限丟最舊的。
- 設定頁 ↔ 腳本的管道：設定頁存檔後在 `document` 發 `imt-lite:settings-saved`（不帶資料），設定頁上的腳本聽到後重讀設定、改寫快照（L6791–6818）；腳本在 `<html>` 寫 `data-imt-userscript=版本` 讓設定頁知道腳本有跑（L6762）。

### 5. 測試環境

- `test/userscript-live.test.js`：`makeDom()`（L516）假 DOM；`makeTarget`（L467）的 `addEventListener` 記 capture 旗標，`fire(type, init)` 直接呼叫該物件上的監聽（**沒有冒泡、捕獲傳遞**），`init` 會合併進事件物件，所以可以塞 `composedPath`、`button`、`clientX`、`pointerId`、`preventDefault`、`stopImmediatePropagation`、`detail`。`makeEnv`（L713）的 `win` 是 `makeTarget`，`ResizeObserver` 可換成可觸發的版本（L1033 前例）。`document.elementsFromPoint` 有樁（回 `[]`），**沒有** `elementFromPoint`、`setPointerCapture`。
- `test/userscript-browser.test.js`（Prime Video）：另一套 `makeDom()`（L26）；`El.dispatch(type)` 只送 `{ type, target }`（L102），`win.addEventListener` 只按 type 記（L342），**要擴充成可帶 init**。
- `test/userscript-overlay.test.js`：Prime Video 字幕層的純函式（`pictureRect`、`layerRect`、`stackBottomPx`…）。
- `test/userscript-static.test.js`：純邏輯段（`// 純邏輯段` 到 `// 瀏覽器段`）不得出現 `window`、`document`、`GM_*`、`setTimeout` 等（L59–78）；`@version` 與 `VERSION` 一致（L87）。
- `test/userscript-live.test.js` L1570 的靜態檢查：直播字幕段（`// 直播字幕（Twitch` 到 `// 圖片翻譯（游標移到圖上`）只能有一個 closed shadow root；診斷事件名必須是 `live-*` 或 `vod-*`；診斷那一行不得出現 `src|dst|text|textContent|items|lines|pcm|pcmBase64|href|origin|json|body|settings|sid|sessionId` 這些字與 token／credential；不得出現 `innerHTML`、`unsafeWindow`、`pageWin`、`postMessage` 等。

## 機制筆記

1. **系統與職責**：腳本在播放器裡疊兩種字幕層（`startLive` 的 `#imt-lite-live`、`startPrimeVideo` 的 `#imt-lite-layer`），位置由程式每次重算；滑鼠事件全部穿透給播放器。
2. **症狀所在**：使用者無法改字幕位置；字幕擋到畫面重點時沒辦法挪。
3. **現況為何如此**：兩層都刻意 `pointer-events:none`，讓點影片暫停、連按兩下全螢幕不受影響；位置只由設定（Prime Video 的 `bottomPercent`）或寫死的 12% 決定。
4. **改什麼、牽動誰**：只讓 `.cue`（實際字幕框）收滑鼠；在 `window` 捕獲階段處理按下／移動／放開並吞掉該次的 click、dblclick；位置以「相對字幕層的比例」存在 GM `subPos`；牽動播放器的點擊行為（點在字幕框上的點擊不再傳給播放器）、控制列附近的點擊、`render`／`renderNow`／`place`／`updateLayout` 的位置計算。
5. **怎麼驗整個系統**：純函式測試（比例↔像素、夾限、儲存讀寫）＋兩套假 DOM 測試（事件吞噬、存讀、重設、拖曳中重畫）＋真機：Twitch／YouTube 在 Edge 截圖驗；Prime Video 請使用者看並回報 `pos-hit` 診斷。

## 設計

### 1. 命中區與事件要攔在哪一層

**建議**：字幕框本身（`.cue`，含暫定列 `.cue.interim`）可拖；只在**有字幕顯示**時能拖。

- 新增常數 `SUB_DRAG_CSS = '.cue{pointer-events:auto;cursor:grab;user-select:none;-webkit-user-select:none;}'`，接在兩層各自的 `<style>` 後面；**不改 `LAYER_CSS`**（同 `LIVE_INTERIM_CSS` 的前例）。`.stack`、`.root`、宿主維持 `pointer-events:none`，所以只有字的那一塊（各行寬度的外框＋行距 4px）收事件；`.stack` 左右空白、字幕以外的整個播放器照舊穿透。
  - `.cue` 是 `.stack`（`align-items:center`）裡的 flex 子項，寬度＝內容寬；`.line` 也是內容寬。實作時用真機截圖確認命中框真的只有字那一塊。
- 不變式（測試要守）：直播層 shadow 樣式裡**只有 `.cue` 是 `pointer-events:auto`**（`.toast` 已是 none）。這樣從 `window` 看到「事件路徑含直播宿主」就等於「按在字幕框上」（closed shadow root 從外面拿 `composedPath()` 看不到內部節點，只看得到宿主）。
- Prime Video 的 shadow 是 open，路徑裡看得到內部節點；而且它的 `.toast` 是可點的。所以 Prime Video 要判斷「路徑含宿主**且**含 class 有 `cue` 的元素」，按在提示上不算。

**被否決**：
- 滑鼠移到播放器上時出現小把手（沒有字幕也能調）——要在播放器上多一個常駐可點元素，跟 YouTube／Twitch／Prime Video 的「滑鼠移動就顯示控制列」互相干擾，還要多一套顯示／隱藏邏輯；字幕本來就常出現，一般影片暫停時字幕還會凍住（0.15.48），停下來拖就好。
- 整個 `.stack` 收事件——`.stack` 寬 92%，會擋掉一整條橫帶的點擊。

### 2. 拖曳互動與吞事件

**建議**：一個共用的拖曳控制器 `createSubDrag(opts)`，放在瀏覽器段、`startPrimeVideo` 之前（不在直播字幕段，避開該段的診斷命名檢查；它自己不呼叫 `diag`，由呼叫端給的 `report(action, data)` 記）。兩個模組啟動時（document-start）就各建一個。

- **註冊位置與時機**：在 `window` **捕獲階段**、**模組啟動時**就註冊 `pointerdown`、`pointermove`、`pointerup`、`pointercancel`、`click`、`dblclick`、`mousedown`、`mouseup`，常駐不拿掉（沒有宿主或沒在拖時第一行就 return）。
  - 理由：`window` 捕獲是事件路徑的第一站；腳本在 document-start 執行，先於網頁腳本註冊，所以我們的監聽排在網頁任何監聽之前（同一個前提讓 Prime Video 換 `fetch` 能成功，見 `startPrimeVideo` 開頭）。拖曳開始才註冊的話，網頁先註冊的 `window` 捕獲監聽會先看到事件。
  - 被否決：監聽掛在 shadow 裡的 `.cue`／`.stack` 上再 `stopPropagation`——擋得到網頁在冒泡階段的監聽，擋不到網頁在 `document`／`window` 捕獲階段的監聽。
- **按下（pointerdown）**：`isTrusted === true`、`button === 0`、`isPrimary !== false`、沒有正在拖、拖曳沒被停用、`isGrip(e.composedPath())` 成立 → `preventDefault()`＋`stopImmediatePropagation()`；記 `{ pointerId, x0, y0, 起點位置（像素）, moved:false }`，`owned = true`。
  - `preventDefault()` 讓瀏覽器不再送這次按壓的相容 `mousedown`／`mousemove`／`mouseup`（click 仍會送，下面另外吞）。
  - 盡力呼叫 `hostEl.setPointerCapture(pointerId)`（try/catch，失敗照樣拖；之後 `pointerup`／`lostpointercapture` 釋放）。用宿主而不是 `.cue`：直播的 `render` 每次清空重建 `.cue`，抓在 `.cue` 上會在下一次字幕更新時丟掉。拖曳狀態也都存在控制器裡，不存在 `.cue` 上。
- **移動（pointermove）**：`pointerId` 相符才處理，並 `stopImmediatePropagation()`（拖曳中網頁不必看到移動；沒按在字幕上的移動一律放行，YouTube／Twitch 的「滑鼠動了就顯示控制列」照舊）。還沒超過門檻（`isBallDrag`，5px）就只 return；超過後 `moved = true`，算新位置、夾限、直接改 `.stack` 的 inline 樣式（不重畫字幕）。
- **放開（pointerup）**：`pointerId` 相符 → `stopImmediatePropagation()`；拖過就把像素換成比例、寫入儲存、`report('moved', { x, b })`；不論拖過沒有都設 `swallowClick = true`（這次按壓之後的 click 不給網頁）。
- **取消（pointercancel、lostpointercapture、宿主被拿掉、模組關掉）**：回到按下前的位置、不寫入，`report('cancel')`。
- **click**：`swallowClick` 為真 → `preventDefault()`＋`stopImmediatePropagation()`，清掉旗標；這次按壓沒拖過 → `ourClicks++`，拖過 → `ourClicks = 0`。
  - 為什麼用旗標不看路徑：按下在字幕、放開在影片上時，click 的目標是兩者的共同祖先（例如 `#movie_player`），路徑裡不一定有我們的宿主。
- **dblclick**：路徑含宿主，或 `ourClicks >= 2` → `preventDefault()`＋`stopImmediatePropagation()`；`ourClicks >= 2`（前兩次點擊都是按在字幕上、都沒拖）→ 回預設（見設計 4 的重設）、`report('reset')`；最後 `ourClicks = 0`。
  - 播放器自己的「連按兩下全螢幕」不會觸發：兩次 click 和 dblclick 都被吞了。YouTube 若是自己用兩次 click 的間隔判斷連按兩下，也收不到 click。
- **mousedown／mouseup**：路徑含宿主 → `stopImmediatePropagation()`。正常情況瀏覽器不會送（pointerdown 已取消），只是保險。
- **不是我們的 pointerdown**：`ourClicks = 0`、`swallowClick = false`（避免上一次按壓留下的旗標吞掉使用者之後點影片的 click）。
- **右鍵、中鍵**：不處理，照舊給網頁（YouTube 的右鍵選單照常）。
- **游標**：`.cue` 是 `grab`；拖曳中對宿主 `setImportant({ cursor: 'grabbing' })`，結束時拿掉（指標被抓在宿主上時游標看宿主）。拖曳中的 class 不能放在 `.stack` 上（直播 `render` 會用 `className =` 蓋掉），放宿主的 inline 樣式。
- **不選到文字**：`.cue` 的 `user-select:none`；從 `user-select:none` 的元素開始的拖曳不會建立頁面選取。
- **出錯**：控制器每個處理函式自己 try/catch；出錯就把控制器停用（之後事件一律放行）並 `report('error', { where, message })`。**不包在** `g()`／`life.guard()` 裡——那兩個出錯會關掉整個字幕功能，拖曳出錯不該連字幕一起關。
- **點一下字幕不再暫停影片**：這是收事件的必然結果（見「需要使用者決定的事」D4）。

### 3. 位置模型

**建議**：錨在字幕區塊的**底邊中點**，存「相對字幕層」的比例。

- `x`＝字幕區塊水平中心 ÷ 字幕層寬（0–1）。
- `b`＝字幕區塊底邊到字幕層底邊的距離 ÷ 字幕層高（Prime Video 可以是負的＝拖進畫面下方的黑邊，見 D2）。
- 字幕層：直播＝宿主（`place` 算出的可見影片範圍）；Prime Video＝宿主（實際畫面範圍）。
- 列數變多（`displayLines`、雙語兩行、暫定列出現）往上長；暫定列出現時定稿列往上推，和現在一樣。
- **套用自訂位置時 `.stack` 的 inline 樣式**：`left:<中心 px>; right:auto; width:max-content; max-width:92%; transform:translateX(-50%); bottom:<px>`。
  - `width:max-content` 是為了讓換行點不受「離右邊多遠」影響（只設 `left`、不設寬度時，靠右的字幕可用寬度會變窄、提早換行）；`max-width:92%` 和現在 `left:4%;right:4%` 的最寬一樣，`liveTailFit` 用的 `w*0.92` 不必改。
- **沒有儲存值**：把上面這些 inline 樣式全部拿掉（直播 `bottom` 回 `12%`；Prime Video 回 `updateLayout` 算的值），**完全照現有邏輯**。
- **夾限（純函式 `subPosClamp`）**：輸入字幕層寬高 `W/H`、可放範圍 `area`（以字幕層座標表示的 `{left, top, right, bottom}`）、字幕區塊實際寬高 `boxW/boxH`、底邊下限 `minBottom`、邊距 `SUB_POS_EDGE_PX`。
  - 水平：中心夾在 `[area.left + boxW/2 + m, area.right - boxW/2 - m]`；框比範圍寬就放範圍正中。
  - 垂直：底邊距離夾在 `[max(minBottom, (H - area.bottom) + m), H - area.top - boxH - m]`；上限小於下限（框比範圍高）就用下限。
  - `SUB_POS_EDGE_PX = 4`：**狀態條件**＝字幕框整個留在可放範圍內、離邊至少 4px（不允許「露一部分」：直播宿主 `overflow:hidden`，露一半就是被切掉）。
  - 夾限只影響畫面，**不改儲存值**；儲存值只在放開時改。所以播放器暫時變小把字幕擠進來，變回原大小時字幕回到使用者放的位置。
- **可放範圍**：直播＝字幕層本身（`{0, 0, W, H}`，已是可見影片範圍，`clipsOf` 裁掉的部分拖不進去）；Prime Video＝見 D2。
- **何時重算**：
  - 直播：`render(x)` 畫完、`place(video)` 改完宿主大小之後各呼叫一次 `applyPos()`（要先設好寬度相關樣式、讀 `stackEl.getBoundingClientRect()` 量框的大小、再設 `left/bottom`）。`.stack` 沒有 `on`（沒字幕）時不量、不動。
  - Prime Video：`updateLayout()` 算底邊時改用自訂位置（下面），`renderNow()` 換完內容、`refresh()` 結尾各呼叫一次 `applyPos()`（水平夾限要量寬度，內容一換寬度就變）。`layout` 的 JSON 鍵要含自訂位置，否則位置變了不會重套。
  - 拖曳中：`applyPos()` 用拖曳中的位置，不用儲存值（直播字幕在拖曳中被 `render` 重建、Prime Video 被 `refresh` 重算都不會跳回去）。
- **拖過之後要不要避開控制列**：
  - Prime Video：**要**，沿用現行規則。控制列出現時底邊＝`max(b*H, min(抬升量, H*STACK_MAX_RATIO))`，收起回到 `b*H`。把 `stackBottomPx` 裡算抬升量的部分抽成純函式 `controlsLiftPx(o)`，`stackBottomPx` 改成呼叫它（行為不變，`userscript-overlay.test.js` 既有測試要全過）。拖曳中不套抬升（滑鼠一動控制列就出現，套了字幕會跳）；放開時如果控制列還在，字幕會暫時抬到控制列上方——跟預設位置的行為一致。
  - 直播：現在就沒有偵測控制列，不新增偵測；改用固定的底邊下限（D1）。
- **純函式（放純邏輯段，不得出現 window／document）**：
  - `subPosKeyOf(kind, hostname)` → `'live|www.twitch.tv'`、`'pv|www.primevideo.com'`；kind 不是 `live`／`pv` 或主機名稱不合法回 `''`。
  - `readSubPos(raw, key)` → `{ x, b }` 或 `null`（壞值、版本不對、超出範圍、不是有限數字都回 `null`＝預設位置）。
  - `writeSubPos(raw, key, pos, now)` → 新的 JSON 字串；`pos === null` 刪掉那一筆；壞掉的舊筆數順手丟掉；超過上限丟 `at` 最舊的。
  - `subPosClamp(o)` → `{ cx, bottom }`（像素）。
  - `subPosRatio(cx, bottom, W, H)` → `{ x, b }`（四捨五入到小數 4 位；`W` 或 `H` 不是正數回 `null`）。小數 4 位的狀態條件：萬分之一的播放器大小在 4K 全螢幕也不到 1px，再多位數沒有意義。
  - `controlsLiftPx(o)`（從 `stackBottomPx` 抽出）。
  - 起拖門檻直接用既有的 `isBallDrag`。

**被否決**：
- 存像素——播放器大小一變（劇院模式、全螢幕）位置就不對。
- 錨在左上角——列數變多會往下長、壓到控制列，跟現在「底邊固定、往上長」的習慣不同。

### 4. 儲存

**建議**：

- **鍵**：一個 GM 鍵 `SUB_POS_STORE_KEY = 'subPos'`，值是 JSON 字串（照 `subOffsets` 的前例）：
  `{"v":1,"sites":{"live|www.twitch.tv":{"x":0.5,"b":0.31,"at":1765400000000},"pv|www.primevideo.com":{...}}}`
  - 以主機名稱（`location.hostname` 小寫）為單位：`www.twitch.tv` 和 `m.twitch.tv` 分開；`www.amazon.com`、`www.amazon.co.jp`、`www.primevideo.com` 分開。
  - 前綴 `live|`／`pv|` 區分兩種字幕層。同一個主機實際上只會有一種，但鍵分開，日後就算同一網站兩種都有也不會互相蓋。YouTube 直播與一般影片同一層、同一筆。
  - `SUB_POS_MAX = 20`：**狀態條件**＝最多記 20 個網站，超過丟最舊的；實際支援的主機不到 10 個，這只是「不會無限長大」的保險。
  - `v` 不是 1 → 整份當成沒有（全部預設），下次寫入時換成 v1 格式。
  - 範圍：`x ∈ [0, 1]`、`b ∈ [-1, 1]`；超出、`NaN`、不是數字 → 那一筆當沒有。鍵用 `hasOwnKey` 讀，JSON 解析後的物件不得讓 `__proto__` 之類的鍵生效（照 `parseOffsetStore`／`storedObjectOf` 的寫法）。
- **寫入時機**：只在「拖過的放開」與「連按兩下重設」時寫，各一次；寫之前**重新** `GM_getValue` 再改寫（讀改寫），減少多分頁互相蓋掉。
- **讀取時機**：字幕層掛上時（直播 `mount`、Prime Video `mountHost`）讀一次放在記憶體；拖曳開始時再讀一次（別的分頁可能改過）。
- **多分頁**：沒有 `GM_addValueChangeListener`（不加 grant），已開的其他分頁不會即時跟著動，下次掛字幕層時才讀到；同時在兩個分頁放開，以後放開的為準。GM 值跨分頁／框架可能有延遲（知識庫 `pitfalls/userscript-gm-storage-lags-across-frames`），最壞是另一個網站剛存的位置被蓋回舊值，只影響位置，可接受。
- **重設**：刪掉那一筆（寫回不含它的 JSON；沒有 `GM_deleteValue` 也做得到）。
- **設定頁「重設字幕位置」**：**做得到**——設定頁上也跑同一支腳本（`startSettingsPage`），GM 儲存是整支腳本共用的，設定頁上的腳本可以直接把 `subPos` 寫成空的；觸發方式可照 `imt-lite:settings-saved` 的前例由設定頁在 `document` 發一個約定的事件。但要改 `settings.html`（三語文字、要判斷腳本版本夠新才顯示按鈕），範圍多一包。**建議這一版只提供連按兩下回預設**（D3）。

**被否決**：
- 每個網站一個 GM 鍵（`subPos.<主機>`）——不同網站之間沒有讀改寫的競爭，但沒有 `GM_listValues` 就列不出有哪些鍵，日後設定頁要「全部重設」得寫死主機清單。
- 存成 GM 物件而不是 JSON 字串——既有程式一律存字串，照前例。

### 5. Prime Video 特有

- **與原生字幕**：不變。我們的字幕顯示時原生字幕被 `HIDE_CSS` 藏起來；我們的字幕藏起來時（還沒有譯文、廣告中、偏移不可信等）原生字幕露出，位置由播放器決定，**拖曳不會移動原生字幕**。
- **「字幕對齊中…」與其他提示**：`.status` 在左上、`.toasts` 在上方置中，都**不跟著字幕移動**。字幕被拖到上方時可能和提示重疊：Prime Video 的 `.toasts` 在 `.stack` 後面（疊在字幕上面），提示是暫時的，可接受。按在提示上不會起拖（`isGrip` 要求路徑含 `.cue`），點提示照舊關掉提示。
- **控制列出現時**：照設計 3，底邊抬到控制列上方，控制列收起回到使用者的位置。
- **最大未知數——Prime Video 收不收得到事件**：我們的宿主在 `.atvwebplayersdk-video-surface` 裡、`z-index:2`。如果播放器在它上方另有一層蓋滿畫面的透明層（用來接「點一下暫停」），滑鼠事件根本到不了 `.cue`，拖曳不會發生；這時行為和現在一樣（點擊照舊給播放器），**不會變差**，只是拖不動。
  - 為了知道是哪一種，加一個一次性的命中檢查：字幕第一次顯示時，對第一個 `.cue` 中心點呼叫 `document.elementFromPoint`，回傳的是我們的宿主就是 `ours`，否則 `other`（只記列舉值，不記對方元素的任何資訊），`diag('layer', { action: 'pos-hit', top })`。直播層同樣檢查，記 `diag('live-subpos', { action: 'hit', top })`。
  - 若使用者回報 `other`：另開一包決定要不要把宿主改掛到更上層（會影響字幕和播放器選單的上下關係，要使用者看），**不在本計畫內**。
- **這台的瀏覽器工具進不了 Prime Video**：Prime Video 的接線獨立成包 3，真機只能請使用者看（清單見「真機驗收」）。

### 6. 與既有功能的交互

- **`clipsOf`／`place`**：不改。可放範圍＝`place` 算出的宿主，`clipsOf` 裁掉的地方本來就看不到，也拖不進去。`place` 結尾加呼叫 `applyPos()`。
- **暫定列**：`.cue.interim` 也是 `.cue`，一樣能按住拖（拖的是整個字幕區塊）。暫定列出現／消失時區塊高度改變，底邊固定、往上長，和現在一樣；`applyPos` 在 `render` 結尾重新夾限。
- **廣告提示／其他提示**：直播的提示在上方 `.toasts`、`pointer-events:none`，不動；字幕拖到上方時直播的 stack 疊在提示上面（DOM 順序），可接受。
- **YouTube 一般影片的 ALIGN／ROLL**：只決定畫哪些句子，與位置無關。暫停時字幕凍住（0.15.48），正好可以停下來拖。
- **字級設定、`displayLines`**：字級跟宿主寬度走（`subtitleFontPx`），比例模型跟著播放器大小走，不必特別處理；`displayLines` 只影響區塊高度。
- **全螢幕容器**：Twitch 與 YouTube 都不必搬宿主（現況說明 1）；`ResizeObserver` → `place` → `applyPos` 讓位置照比例換算。
- **關掉字幕／換台／離開**（`off`、`unmount`）：拖曳中被關 → 當成取消（不寫入），拿掉宿主的 `cursor` 樣式，釋放指標。
- **其他模組**：我們在 `window` 捕獲階段吞掉按在字幕上的 `pointerdown`，反白翻譯（`startSelection` 也在 `window` 捕獲聽 `pointerdown`，但比 `startLive` 晚註冊）就看不到這一下按壓——按在字幕上本來就不該觸發反白翻譯，網頁翻譯與反白翻譯也已經排除 `LIVE_HOST_ID`／`LAYER_ID`。

### 7. 相容與版本

- `@version`、`VERSION` → `0.15.49`；`SHELL_VERSION`、`SHELL_NEEDED`、三段 `[shell-begin]`～`[shell-end]`、`@version` 以外的標頭行一律不動。
- 不新增伺服器端點、不改伺服器；`MIN_SCRIPT_VERSION` 維持 `0.15.46`。
- 診斷：
  - 直播段：`diag('live-subpos', { action, x, b })`，`action ∈ moved｜reset｜cancel｜hit｜error`，`hit` 帶 `top: 'ours'|'other'`，`error` 帶 `where`、`message: errMsg(e)`。名稱符合 `live-*` 規則；欄位名不撞禁用字（`x`、`b`、`top`、`action`、`where`、`message` 都不在清單內）。
  - Prime Video 段：沿用既有的 `diag('layer', { action: 'pos-moved'|'pos-reset'|'pos-cancel'|'pos-hit'|'pos-error', ... })`。
  - 只有列舉值與數字，不含原文、譯文、網址、主機名稱（儲存鍵裡有主機名稱，但不進診斷）。
- 舊版腳本讀不到 `subPos`，不受影響；降版也不會壞（舊版根本不讀這個鍵）。
- **行為改變**（要寫進 README 已知限制）：點一下字幕框不會再暫停影片；字幕框剛好蓋在播放器的按鈕或進度條上時，蓋住的那一小塊點不到（把字幕拖開即可）。

### 8. 測試與真機

見「分包步驟」與「真機驗收」。

## 涉及檔案與函式

- `imt-lite/userscript/translate.user.js`
  - 純邏輯段：新常數 `SUB_POS_STORE_KEY`、`SUB_POS_SCHEMA`、`SUB_POS_MAX`、`SUB_POS_EDGE_PX`、（D1 a 時）`LIVE_SAFE_BOTTOM_PX`；新函式 `subPosKeyOf`、`readSubPos`、`writeSubPos`、`subPosClamp`、`subPosRatio`、`controlsLiftPx`；`stackBottomPx` 改呼叫 `controlsLiftPx`；`pure` 匯出清單加這些名稱。
  - 瀏覽器段（`LAYER_CSS` 附近）：`SUB_DRAG_CSS`；`startPrimeVideo` 之前：`createSubDrag(opts)`。
  - `startPrimeVideo`：`mountHost`（加樣式、讀儲存）、`updateLayout`（自訂底邊與抬升、`layout` 鍵）、`renderNow`（換完內容後 `applyPos`）、`refresh`（結尾 `applyPos`）、`unmountHost`（取消拖曳）、生命週期收尾清單（拿掉 `window` 監聽）。
  - `startLive`：`mount`（加樣式、讀儲存）、`place`、`render`（結尾 `applyPos`）、`unmount`（取消拖曳）、模組啟動處建控制器。
  - 檔頭 `@version`、`VERSION`。
- `imt-lite/test/userscript-overlay.test.js`（已確認存在）：純函式測試。
- `imt-lite/test/userscript-live.test.js`（已確認存在）：直播假 DOM 測試、靜態檢查補充、`us.VERSION` 斷言（L2213）。
- `imt-lite/test/userscript-browser.test.js`（已確認存在）：Prime Video 假 DOM 測試；`data-imt-userscript` 版本斷言（L495）；載入器測試把 `0.15.49` 當「比內建版新」的樣本（`overrideRecord` 預設值 L3087 起多處，還有 `0.15.50`、`0.15.51`）——內建版變成 0.15.49 後要整批順移到 `0.15.50`／`0.15.51`／`0.15.52`。
- `imt-lite/test/userscript-webpage-browser.test.js`（已確認存在）：`SNIPPET_VERSION = '0.15.49'`（L6497，「比內建版新」）與 L883 起、L9033 起的 `0.15.49`／`0.15.50`／`0.15.51` 樣本要順移。
- `imt-lite/test/userscript-static.test.js`（L87）、`userscript-script-gate.test.js`（L31–58）、`userscript-plamo.test.js`（L67）、`userscript-image.test.js`（L990、L1001）：版本號斷言改 `0.15.49`。`minVersion: '0.15.50'` 當「比目前新」的樣本仍然成立，不用改（實作時再全文搜一次 `0.15.4[89]`、`0.15.5[0-2]`）。
- `imt-lite/README.md`：功能表與已知限制（包 5）。
- （可選，包 5）`imt-lite/settings.html`＋`imt-lite/test/settings-i18n.test.js`（已確認存在）：用法說明三語各加一行。

## 分包步驟

每包先寫失敗測試、看它失敗、再實作；每包結束跑 `imt-lite` 的完整測試。

### 包 1：純函式

- 改什麼：純邏輯段的常數與六個函式、`stackBottomPx` 重構、`pure` 匯出。
- 先寫的失敗測試（`test/userscript-overlay.test.js`）：
  - `subPosKeyOf`：`live`／`pv`＋主機名稱（轉小寫）；其他 kind、空主機名稱、含 `|` 或空白的主機名稱回 `''`。
  - `readSubPos`：`undefined`、`''`、不是 JSON、`v` 不是 1、`sites` 不是物件、那一筆缺 `x` 或 `b`、`NaN`、字串數字、`x = 1.01`、`b = -1.01` 都回 `null`；`__proto__` 鍵不生效；合法值原樣回傳。
  - `writeSubPos`：新增、覆蓋、`null` 刪除；別的網站的筆數保留；壞掉的筆數被丟掉；第 21 筆丟 `at` 最舊的；輸出能被 `readSubPos` 讀回。
  - `subPosClamp`：窄框照中心；框貼左右邊時被推進 4px；框比範圍寬放正中；底邊下限（`minBottom`）；頂邊不超出；框比範圍高用下限；Prime Video 的範圍大於字幕層（黑邊）時 `bottom` 可以是負的。
  - `subPosRatio`：像素→比例→像素誤差 < 1px；`W`／`H` 是 0、`NaN` 回 `null`；小數 4 位。
  - `controlsLiftPx`／`stackBottomPx`：既有 `stackBottomPx` 測試全部照過（行為不變）。
- 靜態：`userscript-static.test.js` L59 的匯出名稱檢查若有名單，補上新名稱（實作時確認那個測試的寫法）。

### 包 2：共用拖曳控制器＋直播字幕接上

- 改什麼：`SUB_DRAG_CSS`、`createSubDrag`、`startLive` 的 `mount`／`place`／`render`／`unmount`／啟動處、`live-subpos` 診斷、命中檢查。
- 測試環境擴充（`test/userscript-live.test.js`）：`El` 加 `setPointerCapture`／`releasePointerCapture` 樁（記錄呼叫）；`document.elementFromPoint` 樁（可設定回傳）；一個 `press(env, type, init)` 輔助，在 `env.win` 上 `fire`，並帶 `composedPath()`、`button: 0`、`isPrimary: true`、`pointerId: 1`、`clientX/Y`、`detail`，以及記錄 `preventDefault`／`stopImmediatePropagation` 有沒有被呼叫的函式。`.stack` 的 `getBoundingClientRect` 要能設定（模擬字幕框大小）。
- 先寫的失敗測試：
  1. 開字幕、有一句字幕時，路徑含宿主的 `pointerdown` 被 `preventDefault`＋`stopImmediatePropagation`；移動 5px 時 `.stack` 樣式不變，移動 6px 起 `left`／`bottom` 開始變。
  2. 放開後 GM `subPos` 有 `live|www.twitch.tv` 一筆，`x`、`b` 在合法範圍；接著的 `click`、`dblclick` 被吞；`diag live-subpos moved` 只有數字欄位。
  3. 路徑不含宿主的 `pointerdown`／`click`／`dblclick` 一律不吞（播放器收得到）；上一次按在字幕上、這一次按在影片上 → 這一次的 click 不被吞。
  4. 同一個 `gmStore` 重建環境、開字幕、出字幕 → `.stack` 用存的位置（`left`、`bottom` 像素、`transform`、`width:max-content`）。
  5. 兩次沒拖的點擊＋`dblclick` → 那一筆被刪、`.stack` 回到 `bottom:12%` 且拿掉 `left`／`transform`／`width`；`diag reset`；`dblclick` 被吞。
  6. 拖曳中來一次 `render`（新字幕到）→ `.stack` 留在拖曳中的位置；放開存的是拖曳位置。
  7. `pointercancel` → 回到按下前的位置、`subPos` 沒寫入、`diag cancel`。
  8. `isTrusted: false`、右鍵、`isPrimary: false` 都不處理、不吞。
  9. 閒置（沒有宿主）時所有事件第一行就放行、什麼都不吞。
  10. `subPos` 是壞值 → 預設位置；別的網站的筆數在寫入後還在。
  11. 拖曳處理丟例外（例如把 `stackEl.getBoundingClientRect` 換成會丟例外的）→ 控制器停用、`diag live-subpos error`、字幕照常、直播字幕**沒有**被關（沒有 `live-stop reason:error`）。
  12. 拖曳中 `off('user')` → 當成取消、不寫入、宿主的 `cursor` 拿掉。
  13. 縮小播放器（改宿主矩形＋觸發 `ResizeObserver`）→ 字幕被夾在範圍內，`subPos` 不變；放大回來位置回到原處。
  14. （D1 a 時）預設位置與拖曳位置的底邊都不低於 `LIVE_SAFE_BOTTOM_PX`。
  15. 靜態：直播層 shadow 樣式裡只有 `.cue` 是 `pointer-events:auto`；直播段新診斷符合 `live-*` 與禁用字規則（既有 L1570 的測試會自動涵蓋，確認它真的掃到新行）。

### 包 3：Prime Video 接上

- 改什麼：`mountHost`、`updateLayout`、`renderNow`、`refresh`、`unmountHost`、生命週期收尾、`layer` 的 `pos-*` 診斷、命中檢查；可放範圍照 D2。
- 測試環境擴充（`test/userscript-browser.test.js`）：`El.dispatch(type, init)` 合併 `init`；`win.addEventListener` 記 capture 旗標；同樣的 `press` 輔助。
- 先寫的失敗測試：
  1. 字幕顯示時，路徑含宿主＋`.cue` 的按下 → 起拖；路徑含宿主但只有 `.toast` → 不起拖、提示照樣能點掉。
  2. 拖完放開 → `subPos` 有 `pv|www.primevideo.com`（或測試用的主機）一筆；`click`／`dblclick` 被吞。
  3. 有自訂位置時，設定頁的 `bottomPercent` 改了也不影響字幕位置；連按兩下 → 回到 `bottomPercent` 算的位置。
  4. 有自訂位置、控制列出現（加 `SEL_CONTROLS_TITLE` 節點＋把手）→ 底邊抬到把手上方；控制列拿掉 → 回到自訂位置。拖曳中控制列出現不抬。
  5. （D2 a 時）畫面有上下黑邊時可以拖到畫面下方（`bottom` 為負）但不超出容器。
  6. 拖曳中 `renderNow` 換內容、`refresh` 重算 → 不跳回。
  7. 拖曳處理丟例外 → 控制器停用、`layer pos-error`，Prime Video 字幕**沒有**收尾（`life.isDead()` 仍是 false）。
  8. 收尾（teardown）後 `window` 上的拖曳監聽都拿掉。
  9. `pos-hit`：`elementFromPoint` 回宿主 → `ours`；回別的 → `other`；每次掛上字幕層只記一次。

### 包 4：版本

- 改什麼：`@version`、`VERSION` → `0.15.49`；上面列的各測試檔的版本斷言；載入器測試的「比內建版新」樣本順移一版。
- 先寫的失敗測試：先把 `userscript-static.test.js` L87、`userscript-script-gate.test.js` L31–32 的期望改成 `0.15.49`（會失敗），再改腳本。
- 確認：全文搜 `0.15.48`（應只剩說明性註解與歷史測試名稱）、`0.15.49`（樣本都已順移）。

### 包 5：說明

- `imt-lite/README.md`：功能表加「字幕可拖曳（每個網站記住、連按兩下回預設）」；已知限制加「點字幕不會暫停」「字幕蓋住的按鈕要先把字幕拖開」「Prime Video 能不能拖要看播放器（見包 3 的 `pos-hit`）」。
- （建議做，範圍小）`imt-lite/settings.html`：直播字幕分頁的用法說明與字幕樣式區「離底部的距離」旁，三語各加一句「在播放器上按住字幕可拖曳，每個網站各自記住；連按兩下字幕回到這裡的設定」。測試：`test/settings-i18n.test.js` 照既有寫法檢查三語都有、沒有漏翻。

## 相容性

- 不動外殼、標頭其他行、伺服器、`MIN_SCRIPT_VERSION`。不加 `@grant`（所以沒有跨分頁即時同步）。
- 新 GM 鍵 `subPos`；舊鍵都不動。
- YouTube：若這台已照 `plans/imt-lite-loader-csp.md` 重裝成外殼 3，YouTube 會自動換成 0.15.49；還沒重裝的話 YouTube 只跑安裝版，要先重裝才看得到（設定頁有「外殼較舊，請重新安裝」提示可以判斷）。
- 行為改變：見設計 7。

## 真機驗收

依專案規定：會改網頁畫面的功能要用 Claude in Chrome 在使用者的 Edge 實際操作、逐張看截圖（播放器上方、字幕、控制列、頁面其他部分都看）；畫面怪就算沒過。回報分開寫「截圖看過的」和「只有程式驗的」。

### 能截圖驗的（Twitch 直播；YouTube 在外殼 3 的前提下）

1. 沒拖過：字幕位置和 0.15.48 一樣（D1 a 時小播放器例外，字幕底邊在控制列上方）；截圖確認字幕沒有蓋到進度條。
2. 字幕出現時按住拖到畫面上方、放開：字幕留在那裡；隔幾秒再截一張，影片時間有在走（沒暫停）；沒有進全螢幕；Twitch／YouTube 沒跳出選單。
3. 拖到左右兩側、拖出播放器外放開：字幕被夾在播放器內、離邊有空隙、沒有被切掉。
4. 重新整理、重開字幕：位置還在。
5. 劇院模式、全螢幕、縮放視窗：位置照比例跟著；全螢幕下拖曳一次、退出全螢幕位置照比例。
6. 連按兩下字幕：回到預設位置；沒暫停、沒全螢幕。
7. 字幕附近的控制列（播放、音量、進度條、全螢幕鈕）沒被字幕蓋到時都照常可點。
8. YouTube 一般影片：暫停時拖曳（字幕凍住）、往回拖進度條時字幕照影片時間顯示在新位置。
9. 頁面其他部分（聊天室、頁首、留言區）不受影響；點影片字幕以外的地方照常暫停／播放。

前提未驗證：Claude in Chrome 的拖曳動作產生的是不是受信任的指標事件（`isTrusted`）。如果不是，第 2、3、5、6 項請使用者親手拖、我們截圖看結果。

### 只能程式驗的

- 事件吞噬的細節（`pointerdown` 取消後相容滑鼠事件不發、click／dblclick 吞的時機、放開在影片上時 click 的目標）、`pointercancel` 回原位、儲存格式與壞值、上限淘汰、別的網站的筆數保留、拖曳出錯只停用拖曳、診斷內容只有列舉值與數字、夾限數學。

### 要使用者看的（Prime Video；這台的瀏覽器工具進不了）

請使用者在 Prime Video 播一部有雙語字幕的片：

1. 滑鼠移到字幕上，游標變成手掌嗎？
2. 按住字幕拖到畫面上方放開：字幕留在那裡嗎？影片有沒有暫停、有沒有進出全螢幕、播放器有沒有跳出選單？
3. 動一下滑鼠讓控制列出現：字幕若在控制列附近，會暫時抬到控制列上方，控制列收起後回到剛放的位置嗎？
4. 連按兩下字幕：回到原本的位置（設定頁「離底部的距離」那個位置）嗎？影片有沒有暫停或全螢幕？
5. 重新整理、換一集：位置還在嗎？
6. （D2 a 時）有上下黑邊的片：能把字幕拖到下方黑邊嗎？
7. 「字幕對齊中…」、Alt＋逗號／句點的微調提示照舊出現在左上／上方嗎？
8. 按 F12 → Console，篩選 `pos-hit`，告訴我們 `top` 是 `ours` 還是 `other`（`other`＝字幕上面有播放器的透明層蓋著，拖不動是預期的，要另外處理）。

## 不做什麼

- 觸控拖曳（`isPrimary`／`pointerType` 不是滑鼠的照舊放行；`m.twitch.tv` 雖然也記位置，但不保證觸控可用）。
- 鍵盤移動字幕、Esc 取消拖曳。
- 調整字幕框大小、改字級。
- 沒有字幕時的把手或預覽字幕。
- 其他網站（Netflix、一般網頁的影片）。
- 移動提示（`.toasts`、`.status`）或 Prime Video 的原生字幕。
- 設定頁「重設字幕位置」按鈕（D3 選 b 才做）。
- Prime Video 被播放器透明層蓋住時的改掛位置（`pos-hit` 回報 `other` 再另開計畫）。
- 跨分頁即時同步（要加 `@grant`）。

## 未驗證的假設

1. Tampermonkey 的 document-start 腳本先於網頁腳本執行，所以我們在 `window` 捕獲階段的監聽排在網頁前面（間接依據：Prime Video 換 `fetch` 有效）。若 YouTube／Twitch 在我們之前於 `window` 捕獲註冊了點擊處理，吞不到。
2. Edge（Chromium）在 `pointerdown` 被取消後不送相容的 `mousedown`／`mouseup`、但照送 `click`；`click.detail`、`dblclick` 照常。
3. 對 `pointer-events:none` 的宿主呼叫 `setPointerCapture` 可行；指標被抓住時游標照宿主的 `cursor`。不可行時拖曳照樣能做（`window` 監聽不依賴它），只是游標可能在拖曳中變回別的。
4. 從 `window` 呼叫 `composedPath()` 時，closed shadow root 裡的事件路徑包含宿主（規格如此；假 DOM 驗不到）。
5. 直播字幕預設 `bottom:12%` 在小播放器（高度約 470px 以下）會壓到 YouTube 的進度條——是推算（YouTube 控制列約 48px＋進度條），沒有實測；Twitch 控制列高度也沒量。`LIVE_SAFE_BOTTOM_PX` 的值要真機量（先暫定 56：**狀態條件**＝「字幕框底邊低於這條線就可能蓋到控制列或進度條」）。
6. Prime Video 的字幕層上方有沒有蓋滿畫面的透明層（很可能有）——靠 `pos-hit` 回報。
7. YouTube 全螢幕閒置時會藏游標；字幕框設了 `cursor:grab`，游標停在字幕上時可能不會被藏。
8. 字幕層 `z-index:2147483640` 在 YouTube 控制列與設定選單之上（現況就是如此）；字幕框蓋在打開的設定選單上時，蓋住的選項點不到。
9. Twitch 的全螢幕元素是播放器盒子的祖先（現況字幕在全螢幕看得到，推定成立）。
10. 這台電腦有沒有已經重裝成外殼 3（決定 YouTube 能不能直接驗）。
11. Claude in Chrome 的拖曳動作是否產生 `isTrusted` 的指標事件。
12. 多分頁時 GM 值的新鮮度（知識庫 pitfall 提到跨框架會延遲；跨分頁沒實測）。

## 需要使用者決定的事

- **D1　直播字幕的底邊下限（避開控制列）**
  - a）直播字幕框的底邊至少離播放器底 `LIVE_SAFE_BOTTOM_PX`（暫定 56px，真機量），預設位置與拖曳位置都套。大播放器（12% 已經高於這條線）預設位置不變；小播放器的預設字幕會稍微往上。**建議 a**：字幕框現在會收滑鼠，壓在進度條上就會擋住進度條。
  - b）只限制拖曳後的位置，預設位置維持 12%：沒拖過的人畫面完全不變，但小播放器上預設字幕若壓到進度條，那一塊點不到。
  - c）都不限制。
- **D2　Prime Video 能不能把字幕拖進畫面上下的黑邊**
  - a）可以：可放範圍＝播放器容器（宿主的父元素），比例仍相對實際畫面，`b` 可以是負的。**建議 a**：寬螢幕電影常有黑邊，把字幕放在黑邊不擋畫面是常見需求；直播字幕本來就包含影片元素裡的黑邊。
  - b）只能在實際畫面內。
- **D3　設定頁要不要有「重設所有字幕位置」**
  - a）不做，只提供連按兩下回預設。**建議 a**（範圍小；做得到，之後要再加一包）。
  - b）做：設定頁加按鈕（三語）、設定頁發約定事件、設定頁上的腳本清空 `subPos`、腳本版本夠新才顯示按鈕。
- **D4　點一下字幕框的行為**
  - a）點字幕框不做任何事（不暫停）。**建議 a**：連按兩下要回預設，單擊若照舊傳給播放器，連按兩下會先暫停再播放；而且 YouTube 的連按兩下全螢幕也會被觸發。
  - b）單擊照舊暫停：要自己合成一個點擊送給播放器，網站可能不認不受信任的事件，不建議。
- **D5　Prime Video 那包要不要和直播字幕同一版發**
  - a）同一版發。**建議 a**：就算被播放器的透明層蓋住，也只是拖不動（行為和現在一樣），不會擋到播放器；`pos-hit` 診斷能告訴我們是哪一種。
  - b）先只發直播字幕，Prime Video 等使用者看過再發。

## 修訂 1（Codex 審計畫後；與前文衝突處以本節為準）

### R1　套用位置出錯不能連字幕一起關掉（補上版面路徑的隔離）

- 前文只保護了拖曳控制器的事件處理；但 `applyPos` 也會從 `place`、`render`、`updateLayout`、`refresh` 這些版面路徑被呼叫，而它們本來就跑在 `g()`／生命週期的保護裡——在那裡丟例外會把整個字幕功能關掉。
- 做法：所有呼叫點一律經過同一個 `safeApplyPos(...)`：內部 `try/catch`，出錯時（1）這次改用「沒有儲存值」的既有預設定位、（2）把這次掛載的拖曳停用（狀態旗標，不再嘗試套用儲存的位置）、（3）記一筆診斷（`pos-error`，只帶列舉的階段名），**不往外丟**。量測回傳非有限數（NaN、0 寬高）當成「這次不套用」，不算錯。
- 測試：讓位置量測在 `place`／`render`（直播）與 `updateLayout`／`refresh`（Prime Video）各丟一次例外 → 字幕照樣顯示在預設位置、之後的字幕照常更新、模組沒有被關掉、診斷有 `pos-error`；之後同一次掛載不再套用儲存的位置。

### R2　只接受滑鼠

- 起拖條件加上 `pointerType === 'mouse'`（`isPrimary` 只代表「同一種裝置裡的主要指標」，觸控與筆的第一個接觸點也會是 true）。觸控、筆一律不攔、不取消預設、原樣交給播放器。
- 測試：`pointerType` 是 `touch`、`pen` 的按下／移動／放開 → 控制器不接手、事件沒有被取消或停止傳遞、位置不變。

### R3　存的比例和夾限用同一個範圍，拖得到的位置一定存得回來

- 前文的 D2 讓 Prime Video 的字幕可以拖進黑邊（整個容器），但比例卻是相對於較窄的畫面矩形，於是拖到側邊黑邊時 `x` 會小於 0 或大於 1，而 `readSubPos` 只收 [0,1]——拖完看起來正常，重新掛載或重新整理後位置不見。
- 改成：**比例一律相對於「可停留範圍」**（也就是夾限用的那個矩形）：直播＝畫面上看得到的影片範圍（`clipsOf` 算出的那個）；Prime Video＝容器（含黑邊）。這樣任何拖得到的位置，`x`、`b` 都在 [0,1]，`readSubPos` 的範圍檢查不變。可停留範圍的寬高是 0 或量不到時不換算、不寫入。
- 測試（純函式的性質測試）：隨機的可停留範圍、字幕框大小與拖曳終點 → 「夾限後的像素位置 → 比例 → 經 `readSubPos` 解析 → 同一個範圍換回像素」和夾限後的位置一致（誤差在 1 像素內）；Prime Video 有左右黑邊時拖到最左／最右，重新掛載後位置還在。

### R4　備援的滑鼠事件處理只吞「控制器自己接手的那一次」

- 前文「路徑裡有宿主的 mousedown／mouseup 一律停掉」太寬：右鍵、中鍵會被吞（和「右鍵中鍵照常交給播放器」矛盾），Prime Video 的提示（不能拖的那些）上的滑鼠事件也會被吞。
- 改成用「所有權」判斷：控制器在 `pointerdown` 接手（左鍵、滑鼠、目標是 `.cue`）時記下 `owned = { pointerId, 按鍵 }`；之後只吞**同一次按壓**對應的 `mousedown`／`mouseup`／`click`（左鍵、發生在 `owned` 期間或它放開後緊接的那一次 click），其餘一律不碰。`dblclick` 只在「這兩次點擊都由控制器接手（都點在 `.cue` 上、都沒拖）」時才處理並吞掉；點在提示或宿主其他地方的連按兩下原樣交給播放器。`owned` 在放開、取消（`pointercancel`）、失去抓取（`lostpointercapture`）、視窗失焦時清掉——狀態條件，不用計時器。
- 測試：在字幕上按右鍵／中鍵 → 事件沒被取消、播放器收得到；在 Prime Video 的提示上點一下、連按兩下 → 都沒被吞；在字幕上連按兩下 → 回預設而且播放器收不到 dblclick；拖曳中 `pointercancel` → `owned` 清掉、下一次在影片上的點擊照常交給播放器。

## 計畫審查紀錄

- Codex plan-review 第 1 次（needs-attention，1 high＋3 medium，全部採納，寫成修訂 1）：①套用位置的例外會經版面路徑把整個字幕功能關掉 → 一律經 `safeApplyPos`，出錯退回預設定位並停用這次掛載的拖曳（R1）；②起拖條件沒看 `pointerType`，觸控與筆也會被攔 → 只接受滑鼠（R2）；③可以拖進黑邊但比例相對於畫面矩形，存下來的值會被解析拒收 → 比例改成相對於可停留範圍（R3）；④備援的 mousedown／mouseup／dblclick 處理會吞掉不屬於控制器的事件 → 改用所有權判斷（R4）。
