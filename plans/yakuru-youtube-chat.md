# YouTube 實況與重播聊天室翻譯（P6）

> 草案由 Antigravity 產出。Claude 修訂：引擎改成在端點裡鎖死不可能走 Claude；固定 700ms 計時改成「上一批回來才送下一批」；捲動與捲動容器改用實測結果；整頁翻譯對聊天留言一律略過；@提及、笑聲、舊設定快取的規則寫死；處理器獨立成新檔。

## 既有知識
- 搜「聊天室／live_chat／節流／捲動位置」：沒有直接相關的頁，也沒有舊計畫。
- decisions/iframe-activation-scope：框架預設睡著，只放寬「同網域且佔一半以上」。沿用，只多開聊天室一種。
- pitfalls/page-element-replaced-while-awaiting：譯文回來要核對元素還在、內容沒換。沿用。
- pitfalls/injected-text-style-and-hiding-original：譯文字色跟著原文、不寫死顏色。沿用。
- pitfalls/userscript-requests-to-local-server-serialized：請求走 makeParallelXhr。沿用。
- pitfalls/userscript-gm-storage-lags-across-frames：框架讀到的設定快取可能慢一拍，關閉以伺服器 403 為準。沿用。
- pitfalls/heuristic-rules-under-adversarial-review：判斷規則先定安全方向與「已知不處理」。沿用，見下面「規則」。

## 原因（實測，獨立 Edge＋截圖）
- 聊天室是同源 iframe（實況 `/live_chat`、重播 `/live_chat_replay`），約佔畫面 15%，平常不啟動。
- 按整頁翻譯會叫醒它，但「人名＋零寬空白＋留言」整條被當成一段帶標記送出，標記檢查幾乎整批失敗、再逐塊重送：慢、人名也送翻、「www」變「萬維網」、2 萬字預算用完就停、而且蓋掉原文。所以不能只把整頁翻譯放寬進來，要獨立做。

## 目標
觀看頁裡的聊天室（實況與重播）自動翻看得到的留言，譯文接在原文後（第二輪起可只顯示譯文）。只用 Google 或本機 PLaMo，絕不用 Claude。可關。其他框架不變。

## 聊天室實測事實（實作照這個，不要另猜）
- 列：`#items.yt-live-chat-item-list-renderer` 的直接子元素；留言文字在 `#message`（文字節點＋表情 `img`），人名在 `yt-live-chat-author-chip`；沒有 shadow root。被刪除的列帶 `is-deleted`。
- 捲動容器 `#item-scroller`（overflow-anchor: none）；外層 `#item-offset` 的 height 由 YouTube 寫死；`#items` 是 absolute、貼底往上長。插入譯文時可視範圍位移 0，但 height 不會跟著變，要等下一則新留言 YouTube 才重算；送 resize 事件沒有用。
- 往上看時把 height 設成 `#items.offsetHeight`、再用錨點補 scrollTop：位移 0，9 秒後仍 0。YouTube 之後照樣自己重算 height，不衝突。
- 實況量到 242 則都沒有移除、沒有元素重用（上限沒量到）；重播跳轉時同一個清單整批換列（加 52、減 60），也沒有重用。元素重用仍要防（規格要求）。

## 做法
### 伺服器
1. 新檔 `yakuru/chat.js`：`chatEngine(settings)` 只回 `google` 或 `plamo`，其他值（含沒有 chat 區塊）一律 `google`；`translateChat(body, deps)`：`chat.enabled !== true` → 403 FEATURE_DISABLED；否則 `translateWebpage(body, {...deps, engine: chatEngine(...), cache: 不落地, history: 不落地})`。不經 runFeature／engineFor（那條有 Claude 路線）。cache／history 不落地的原因：磁碟快取一段一檔、不會清，留言會無限堆積。
2. `server.js`：FEATURE_PATHS 加 `/translate/chat`、路由一行、handler（結構同 handleTranslateWebpage：通行碼、關機、JSON、斷線取消），只加不改別段。
3. `config.js`：`chat: { enabled: true, engine: 'google' }`、驗證（引擎只收 google、plamo）、CONSERVATIVE_KEYS 補 `chat.enabled: false`。加設定鍵的檢查表照 commit 61cb3be（圖片翻譯 follow）碰過的地方。
4. `plamo-host.js` 的 plamoWanted 加 chat.engine（只看引擎不看開關，照現有規則）。
### 腳本（不碰外殼區段、不改版本號）
5. `frameProto` 加 `isChatPath(host, pathname)`：只有 `www.youtube.com` 的 `/live_chat`、`/live_chat_replay` 完全相符。`frameBootMain`：父層就是同源最上層且 isChatPath → `host.boot({ sid: FRAME_NULL_SID, n: 1, origin, chat: true, caps })`。
6. `startBrowser` 框架分支：`f.chat` → 啟動 `startChat`，startWebpage 照舊待命。在聊天室框架裡，startWebpage 對留言列（`#items` 的子元素）**一律**略過，聊天翻譯關著也略過（那條路已證實會亂翻人名又洗請求）；聊天室其他文字照舊跟整頁翻譯。sweepPage 不刪 `data-imt-tr="chat"`。
7. `settingsCacheFrom` 加 chat 區塊。快取沒有 chat 區塊（升級前寫的，或伺服器太舊）→ 當成關，先不翻；已配對時背景讀一次 `/api/settings` 補上。端點回 404（舊伺服器）→ 這一頁停用。遵守 `general.disabledSites`。
8. `startChat`：
   - MutationObserver 掛在聊天室 body（childList、subtree、characterData、`is-deleted`），只收 `#message` 相關變動；IntersectionObserver 只把看得到的放進佇列，離開可視範圍、被移除、被刪除就出佇列。佇列因此最多就是看得到的那幾十則。
   - 每則 `#message` 用 WeakMap 記 `{ 列的 id＋原文, 譯文元素 }`；列 id 或原文變了 → 拿掉舊譯文、重新判斷。
   - 送出：在途最多 1 批，上一批回來才送下一批（每批最多 20 則）；新的先翻。不用固定計時器。`document.hidden` 時不送，回到前景再繼續。
   - 設定世代：停用、換目標語言、換引擎時世代加一、取消在途請求；回應回來先核對世代與啟用狀態，不符就整批丟掉（不插、也不寫進記憶）。
   - 被刪除：列出現 `is-deleted` → 出佇列、在途結果作廢、已插的譯文立刻拿掉。
   - 頁內記憶（原文→譯文，上限 500）：同一句不重送；目標語言或引擎變了就清掉。
   - 失敗：429、5xx、連不上 → 退避（2、4、8…最多 60 秒）；401、403、404 → 停。每次送出前重讀設定快取；關掉 → 停止並移除所有聊天譯文；切回前景時重讀，能重新打開。
   - 回填：核對元素還在、沒被刪、列 id 與原文沒變，才在 `#message` 後面插 `<span data-imt-tr="chat">`；字色繼承、只略淡，原文與表情完全不動。
   - 捲動：插入、替換、移除譯文（含關閉時全部移除、刪除留言）都走同一個函式，一批一起改。改之前記「是否貼底」與可視範圍第一列的位置；改完把 `#item-offset` height 設成 `#items.offsetHeight`；貼底 → 捲到底；往上看 → 補 scrollTop 讓那一列位移 0。找不到這兩個元素就只插譯文、不碰捲動。
### 設定頁
9. 「基本設定」的「網頁翻譯」卡片下面加一張「YouTube 聊天室翻譯」：開關＋引擎（Google 翻譯、PLaMo），三語；說明寫明選 Google 時留言會送到 Google。獨立 renderChat，不改 renderWebpage；vramEstimate 算進 chat.engine。舊伺服器沒有 settings.chat → 整張不顯示。

## 規則（不確定時的方向：寧可不翻，只留原文）
- 送出的文字＝`#message` 的文字節點；表情 img 換成一個空白、去零寬字、去掉開頭的 @提及（原文本來就看得到）。
- 不送：空的、沒有任何字母文字（純符號、數字、表情字元）、純網址、整句只有 w／ｗ／草、已是目標語言（isTargetLanguageText）。
- 句尾連續的 w／ｗ（前面不是英文字母）拿掉再送，譯文後面照原樣接回。
- 譯文與原文相同 → 不插。
- 已知不處理：只有漢字的日文短句被當成中文而不翻；句子中間的 @名字可能被翻動；俚語、縮寫（草生える、888、GG、NASA）照引擎翻，可能翻錯（Google 把單獨的 NASA 翻成「在」），原文都還在；一則混多語言只看整句；置頂留言與系統公告不翻。

## 測試（先寫、先看它失敗）
- `test/chat-http.test.js`（新）：chatEngine 對沒有區塊或壞值回 google；translateChat 實際拿到沒有 chat 區塊的設定 → 403、所有引擎 0 次；models.webpage=haiku 的舊設定檔（沒有 chat）經 config 載入補成開＋google → 走 Google、假 Claude 0 次；plamo 走 PLaMo；關閉 403；不寫快取檔、不記歷史；通行碼與 Content-Type。
- `test/userscript-chat.test.js`（新）：isChatPath 正反例；文字規則每條正反例；佇列（離開可視、移除、刪除、元素重用、等待中換內容）；在途 1 批；記憶上限；退避；關閉後清除、重新打開；沒有 chat 區塊當成關；捲動貼底與往上看位移 0（插入與移除都測，含沒有新留言時關閉）；等待中關閉／換語言／換引擎時舊回應作廢；翻完後才被刪除時譯文消失；找不到捲動元素時不出錯。
- 擴充：config、plamo-host、script-version-http、settings-i18n、userscript-loader-thin（外殼雜湊不變；其他同源小框與跨源框照舊睡著）、userscript-webpage-browser（聊天留言列被略過、還原不刪聊天譯文）。
- `npm run lint`（新檔的註解要附計畫連結）；整套測試收尾跑一次。
- 實看（獨立 Edge 截圖）：實況、重播＋跳轉、往上看時、關閉再打開、按整頁翻譯再還原、深淺主題、非聊天室的小框不啟動、一般網站不變；忙碌直播跑數分鐘，數伺服器紀錄的 Google 冷卻行數、確認佇列與記憶不增長。使用者自己的 Edge＋Tampermonkey 要裝新版才驗得到，寫成 T。

## 不做什麼
- 彈出成獨立視窗的聊天室（最上層頁，不是 iframe；行為照舊）、youtube.com 以外的網站、聊天室輸入框翻譯、Claude 引擎、改版本號、改外殼、重構現有段落。

## 風險與未知
- YouTube 改版會讓選擇器失效：失效時只是不翻，不影響聊天室。
- Google 限流是所有功能共用：聊天量大時可能連帶讓網頁翻譯進冷卻；靠「只翻看得到的、在途 1 批、記憶」壓低，實測數字寫進報告。
- 選 PLaMo 時會跟直播字幕搶同一個模型；預設 Google。
- config.js、server.js、settings.html、腳本同時有 P3、P7 的未合併改動：這幾個檔只加少量行，合併時仍可能要手動對。

## 第二輪：畫面上的開關、顯示方式（使用者試 0.16.23 後的要求）
使用者原話：「功能有了翻譯正常 但似乎沒有關閉雙語模式 也沒有要不要翻譯的開關 目前總是翻譯無法關閉」。

既有知識：decisions/settings-live-apply（存檔後哪些立刻換；聊天室切顯示方式不會重送，因為譯文在頁內記憶，所以可以立刻換）、pitfalls/injected-text-style-and-hiding-original（藏原文用「看不到」的寫法、帶圖示的不能整個藏）、pitfalls/userscript-gm-storage-lags-across-frames（剛寫的儲存值，別的框架可能讀到舊的）。

### 使用者看到的
1. 懸浮球面板多一列「聊天室翻譯」開關，只在 www.youtube.com 且頁面上有聊天室框時出現。按下立刻生效並記住：關 → 留言還原成原樣、不再送翻譯；開 → 看得到的留言重新翻。值就是設定頁的 `chat.enabled`。
2. 聊天室跟著「閱讀方式」：僅顯示譯文時，留言換成譯文；雙語時照現在接在原文後。懸浮球面板切換閱讀方式，聊天室立刻跟著變，不重送翻譯。
3. 設定頁「YouTube 聊天室翻譯」卡片多一列「顯示方式」：跟著閱讀方式（預設）、雙語、只顯示譯文。卡片說明補一句「看直播時也能在懸浮球面板開關」。
4. 三語文字都短。

### 做法
- `config.js`：`chat.display`＝`follow`（預設）｜`dual`｜`translation`，加驗證；舊設定檔缺這鍵補 `follow`。
- `server.js` 的 PATCH `/api/settings/quick`：QUICK_KEYS 加 `chatEnabled`（布林，錯的型別 400）→ `chat.enabled`。其他不變。
- 腳本 `chatBlockOf`／`chatCacheView` 帶 `display`（缺或不認得＝follow），算出 `mode`：follow → general.displayMode。
- 面板：`syncPanel`、`saveQuick`、`onQuickDone` 照現有開關（autoTranslateSite）的寫法加 `chatEnabled`；設定沒有 chat 區塊（舊伺服器）或頁面沒有聊天室框 → 不顯示。存 `chatEnabled` 不得觸發整頁重翻。
- 通知聊天室框：面板存檔成功（任何一鍵）後，頁面上有聊天室框時叫一次現有的 `pingFrames()`（框架握手的 ping，不帶值），不新增頁面訊息的種類或收發處（userscript-static 的白名單不動）。聊天室框在 startWebpage 現有的框架訊息處理收到最上層來的 ping，就向伺服器讀一次 `/api/settings`（讀伺服器而不讀儲存值，避開儲存值慢一拍），寫進快取並套用；兩次讀取至少隔 1 秒，間隔內再收到只留一次尾端讀取，讀失敗不自動重試（2 秒一次的 watchSettings 會補上）；第一次立刻讀，所以按開關是即時的。網頁偽造 ping 最多讓它每秒重讀一次設定，不會改設定、不會送翻譯。
- 聊天室框從背景回到前景：同樣讀一次伺服器設定，並接上現有的 `watchSettings`。`dead`（舊伺服器）時不讀。
- 套用：只有顯示方式變 → 不清記憶、不取消在途請求，把已顯示的改排一次；語言或引擎變 → 照原本清掉重來；關 → 還原。
- 只顯示譯文：`#message` 加標記屬性，用一段 style 把它的字級設成 0（文字看不到、不佔寬，程式照樣讀得到），裡面的貼圖 img 不動、不複製，所以貼圖換了或晚載入都由 YouTube 自己處理。譯文正常字級、不縮排、不變淡；留言的貼圖在文字之後（最常見）→ 譯文插在 `#message` 前面，貼圖在文字之前或沒有貼圖 → 插在後面。開頭的 @提及放在譯文最前面。貼圖尺寸若跟著字級縮小，就在 style 裡補回原尺寸（截圖確認）。沒有譯文的留言（笑聲、貼圖、已是目標語言、失敗、還沒翻好）保持原文。
- 還原：譯文移除、標記拿掉、style 拿掉；元素重用、留言被刪、關閉、換語言都走同一個還原函式。高度與捲動沿用 keepScroll。
### 測試（先紅後綠）
quick 端點收 chatEnabled、拒絕非布林；config 三個值與補值；面板在有聊天室框時顯示、沒有或舊伺服器時不顯示、按下送 chatEnabled 且不重翻整頁；存檔成功會通知聊天室框；聊天室框收到通知讀伺服器並關閉（留言原樣、之後 0 次請求）、再開會翻；非父層或跨源的訊息不理；連續灌 100 則通知，讀取次數仍受每秒 1 次限制，而且最後一次設定有讀到；切顯示方式不多送請求、進行中的請求不作廢；只顯示譯文時原文看不到但讀得到、貼圖與 @提及在、沒譯文的留言照舊；同文字換貼圖時畫面上是新貼圖；還原後標記與節點歸零；設定頁三語。
### 不做
彈出視窗的聊天室、版本號、外殼。

## 計畫審查紀錄
- 2026-12-24 Codex plan-review（第二輪）：2 條（通知要有讀取頻率上限、複製貼圖會過期）都採納；貼圖改成不複製。
- 2026-12-24 Codex diff review（第二輪）：1 條（切成雙語時先拿掉樣式才量位置，實測跳 124px）已修，驗收通過、實測位移 0。
- 2026-12-23 Codex 審 diff：整份 1 次（全大寫短句被略過，已修）＋驗收 1 次通過。
- 2026-12-23 Codex plan-review：4 條（在途回應的設定世代、刪除後清譯文、移除譯文也要修高度、缺 chat 區塊的測試預期矛盾）全部採納並已寫入。
