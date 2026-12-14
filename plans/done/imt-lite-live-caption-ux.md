# imt-lite 語音字幕三件改善：拖出影片範圍、字的大小、翻譯引擎與模型併成一個下拉（imt-lite-live-caption-ux.md）

> 草案由 Claude（Opus 代理）讀程式後撰寫，主對話審閱。程式行號以 `origin/main`（aed177e，腳本 0.15.50、程式 0.15.51）為準，實作前請用函式名重新定位。
> 主對話修訂：①實作基準改成 `origin/main` 的 df00171（程式 0.15.52、腳本仍是 0.15.50）——另一個對話的設定頁改動（`#us-reload-banner`、`#gs-us-reload`、`#us-reload`、`us.reloadHint`、`hasUnsavedEdits()`）已在裡面，`settings.html` 的行號比下文多出幾十行，一律用 id／函式名定位；本計畫仍**不碰** `#gs-us-install`、`#us-install`、`#us-reload*`、`us.*`。②D1～D4 採建議的 a（見文末），D5 這一輪不做（包 1b 不在範圍）。③包 2 併入兩個設定頁小修（見包 2 末）。
> 使用者原話（2026-12-11）：
> 1.「T19 的拖動 現在好像會被限制在影片範圍內 可以優化成拖出影片範圍外嗎?」
> 2.「另外能不能跟影片字幕一樣可以設定字的大小 不然常常會顯示滿3行後 佔據了整個畫面一半」
> 3.「還有翻譯引擎跟模型容易搞混 能直接並在一起嗎? 還是說引擎跟模型是不同東西?」

## 機制筆記

1. **系統與職責**：語音字幕（Twitch 直播、YouTube 直播與一般影片；腳本 `startLive`）把播放器聲音送本機伺服器辨識＋翻譯，譯文畫在腳本自己的字幕層 `div#imt-lite-live`（closed shadow）。字幕層位置與字級由腳本算；設定頁 `settings.html` 的「直播字幕」分頁寫 `config.json` 的 `live.*` 與 `models.live`，伺服器 `config.js` 驗證，腳本在每次開字幕時讀 `/api/settings`。
2. **症狀所在**：①拖曳被 `createSubDrag` 夾在「字幕層＝畫面上看得到的影片範圍」內（`translate.user.js` L10108 `frame()` 沒給 `area`，L2753 預設 area＝整個字幕層；宿主 L9360 `overflow:hidden` 又掛在播放器盒子裡，播放器本身也會裁切）；②字級寫死：譯文 100%、原文 80%、暫定 90%（L9450–9460，`subtitleFontPx(宿主寬, pct)`＝寬×2.6%×pct），設定頁沒有欄位；③設定頁直播分頁有「翻譯引擎」（`live.engine`）與「翻譯模型」（`models.live`）兩列（`settings.html` L1498–1516）。
3. **現況為何如此**：①原計畫 `plans/imt-lite-subtitle-drag.md` 的目標就是「拖到播放器內任何位置」，直播的可停留範圍＝字幕層本身（該計畫設計 3「可放範圍」、修訂 1 R3），不跨出播放器是為了不搬宿主（全螢幕、劇院模式都跟著播放器走）；②直播字幕從 0.11 起只有「顯示行數」（`live.displayLines` 1–4，預設 3），字級沿用 Prime Video 的比例常數但沒接設定；③快速模式（`plans/imt-lite-live-fast.md`，0.13.0）先加了獨立的 `live.engine`；後來 `plans/imt-lite-plamo-all.md` 讓其他功能直接把 `models.<用途>` 設成 `'plamo'`，但直播保留 `live.engine`（`config.js` L12–13 註解：`models.live` 仍是 Claude 模型）。「模型」分頁的直播那一列早已併成一個下拉（`settings.html` L5857–5880 `modelValue`／`modelPatch`），只有直播分頁還是兩列。
4. **改什麼、牽動誰**：①直播字幕層在非全螢幕時改掛到頁面上的 fixed 層（跟著影片矩形走），可停留範圍放大到整個視窗、全螢幕時是整個播放器；位置照舊存成「相對影片矩形的比例」但放寬範圍；控制列那一條帶自動避開。牽動 `startLive` 的 `mount`／`place`／`unmount`／`render`、`createSubDrag` 的比例換算、`subPos` 儲存的範圍檢查、直播的假 DOM 測試。Prime Video 這次只加診斷（D2）。②新設定 `live.fontPercent`（50–200，預設 100）：`config.js` 預設值與驗證、設定頁一列與三語文字、腳本 `liveBlockOf`／`render`。③直播分頁兩列併成一列，重用「模型」分頁的 `modelOptions`／`modelValue`／`modelPatch`；底層鍵不變，伺服器與腳本都不改。
5. **怎麼驗整個系統**：每包先寫失敗測試；`cd imt-lite && npm test` 全過；設定頁三語在 Edge 截圖逐張看；YouTube 直播、一般影片、Twitch（使用者看）實際拖到播放器外、全螢幕、劇院模式、捲動頁面、縮放視窗，截圖看字幕位置、控制列、頁首與頁面其他部分；Prime Video 請使用者回報診斷。

## 目標

1. 語音字幕（Twitch、YouTube 直播、YouTube 一般影片）的字幕框可以拖到影片畫面以外：播放器的黑邊、播放器外面的頁面（例如影片正下方、旁邊），不擋畫面；全螢幕時可放在整個螢幕任何位置（含黑邊）。
2. 拖到播放器外的字幕跟著影片走：捲動頁面、劇院模式、縮放視窗、進出全螢幕都照「相對影片的位置」換算；看得到影片時一定看得到字幕（不會留在視窗外找不回來）；影片整個捲出視窗時字幕跟著藏起來。
3. 語音字幕的字級可以在設定頁調（跟影片字幕一樣用百分比），原文小字與暫定列照比例跟著縮放；預設值 100 ＝現在的大小。
4. 「顯示行數」的說法改清楚（它數的是「句」，每句雙語時有兩行、長句會換行、暫定列另算），讓使用者知道怎麼把字幕高度壓下來。
5. 直播分頁的「翻譯引擎」＋「翻譯模型」併成一個「翻譯模型」下拉：Opus／Sonnet／Haiku／PLaMo 3（本機），和「模型」分頁的直播那一列完全同一套；說明文字合併重寫。
6. 沒動過設定、沒拖過字幕的使用者畫面不變；舊設定值、舊腳本配新伺服器、新腳本配舊伺服器都照常運作。
7. 腳本升 0.15.51（`@version`＋`const VERSION`）；**不動 `imt-lite/package.json`**；不動外殼 `SHELL_VERSION`、標頭其他行；`MIN_SCRIPT_VERSION` 維持 `0.15.46`。

## 現況（附依據，行號為 origin/main）

### A. 拖曳範圍

- **字幕層掛在哪**：`mount(video)`（`translate.user.js` L9352）建 `div#imt-lite-live`（`LIVE_HOST_ID` L9193），`attachShadow({mode:'closed'})`，掛到 `video.closest(site.sel) || video.parentNode`（L9355）。`site.sel`：YouTube＝`YT_PLAYER_SEL = '#movie_player'`（L9202）、Twitch＝`LIVE_PLAYER_SEL = '[data-a-target="video-player"]'`（L9198）。沒有影片（只顯示提示）時掛 `body`、`position:fixed`（L9373）。
- **誰裁切**：宿主自己 `overflow:hidden`（L9360）；`place(video)`（L9396）把宿主設成 `liveClipRect(影片矩形, clipsOf(video))`（L4924、L9382）＝影片元素與「overflow 非 visible 的祖先」的交集（到 `document.fullscreenElement` 為止）。播放器盒子本身也會裁切（YouTube `#movie_player` 是 `overflow:hidden`；Twitch 用外層裁切 aspect-ratio 撐高的影片——以真機為準）。
- **拖曳夾在哪**：直播的 `createSubDrag` 設定（L10102–10118）`frame()` 只回宿主寬高、不給 `area`，所以 `subPosFrame`（L2748）的可停留範圍＝整個字幕層（L2753）；`minBottom: LIVE_SAFE_BOTTOM_PX`（56，L2697）；`subPosClamp`（L2762）把框整個留在範圍內、離邊 4px（`SUB_POS_EDGE_PX` L2695）。
  - 結果：**YouTube**：字幕層＝`<video>` 元素矩形；YouTube 的影片元素通常就是畫面大小、黑邊是 `#movie_player` 的底色（推定，真機量），所以連黑邊都拖不進去。**Twitch**：字幕層＝看得到的影片範圍，一般版面幾乎等於整個播放器，播放器外（下方的頻道資訊、右邊聊天室）拖不過去。
- **全螢幕／劇院模式**：宿主在播放器盒子裡，全螢幕元素是它的祖先，所以自然跟進全螢幕；尺寸變化由 `ResizeObserver`（L9374–9377，觀察影片與裁切祖先）＋每次 `render` 的 `place`（L9431–9432）處理。直播段**沒有** `fullscreenchange`、`scroll` 監聽（不需要：宿主在播放器裡）。
- **儲存**：GM 鍵 `subPos`（`SUB_POS_STORE_KEY` L2692），`{"v":1,"sites":{"live|主機":{"x","b","at"}}}`；`subPosOf`（L2708）只收 `x∈[0,1]`、`b∈[-1,1]`；`writeSubPos`（L2727）順手丟掉不合格的筆數。直播的比例相對「可停留範圍」＝字幕層＝影片可見矩形（R3，`subPosRatio` L2780、`subPosPixels` L2788）。
- **救回**：連按兩下字幕框回預設（`onDbl` L7216）；拖不出範圍所以不會找不到。
- **Prime Video**：宿主 `#imt-lite-layer` 掛在 `SEL_SURFACE = '#dv-web-player .atvwebplayersdk-video-surface'`（L5910），找不到用 `#dv-web-player`（`ensureHost` L8502）；宿主＝實際畫面（`layerRect` L2654、`updateLayout` L8518），`overflow:visible`（L8453）。拖曳的可停留範圍**已經是容器（含黑邊）**（D2 a，`frame()` L9140–9147）。Prime Video 網頁播放器本身就蓋滿整個瀏覽器視窗（非全螢幕也是），「播放器外」沒有地方可放。拖曳中不抬升，但**放開時控制列還在（滑鼠剛動過）就抬到控制列上方**（`applyNow` L7096–7097、`liftNow` L8543），控制列收起才回到放下的位置——使用者可能因此覺得「拉不到下面」（推測，待使用者描述）。

### B. 字的大小與行數

- **影片字幕（Prime Video）怎麼設定字級**：設定頁「影片字幕」分頁的「字幕樣式」區塊（`settings.html` L1316–1396）：譯文組 `#in-sub-tr-font`（50–200、step 10）→ `subtitles.translation.fontPercent`（預設 100）；原文組 `#in-sub-src-font` → `subtitles.source.fontPercent`（預設 80）；欄位表 L4857–4859；預覽 `styleLine` L6099–6123。伺服器 `config.js` 預設 L86–87、驗證 `checkInt(…fontPercent, 50, 200)`（L286）。腳本 `settingsView`→`styleView`（L2831–2856）→`updateLayout` 的 `subtitleFontPx(畫面寬, fontPercent)`（L8549–8550）。
- **語音字幕現在**：`render(x)`（L9430）用 `w＝宿主寬`，譯文 `subtitleFontPx(w, 100)`、原文 80、暫定 `LIVE_INTERIM_FONT_PCT = 90`（L5198），下限 14px（L9439、L9459）；暫定列用 `liveTailFit(…, (w*0.92)/px - 1)` 只留結尾。設定、快取都沒有字級。
- **「最多顯示幾行」已經是設定**：`live.displayLines`（1–4，預設 3；`config.js` L152、驗證 L515；腳本 `DEFAULT_LIVE` L4873、`liveBlockOf` L4930；設定頁 `#in-live-lines` L1552–1558、欄位表 L4947）。但它數的是**句**：`liveLinesAfter(…, max)`（L5236）、一般影片 `vodCuesAt(…, displayLines)`（L5077）。雙語對照時每句有原文小字＋譯文兩行，長句會換行，暫定列另算一列（L9453–9462；測試 `userscript-live.test.js` L2575 鎖住「暫定不算進行數」）。
- **為什麼會佔半個畫面（估算）**：1280×720 的播放器，譯文 33px、原文 27px、行高 1.35，一句雙語約 96px；3 句約 300px，加暫定列約 45px、底邊 12%（86px），字幕頂端在離底約 430px＝畫面高 60%。長句換行更高。
- **生效時機**：腳本只在開字幕時讀 `/api/settings`（L9485–9496），所有直播設定都是「下次開啟生效」。

### C. 翻譯引擎與翻譯模型

- **兩個鍵各是什麼**：
  - `live.engine`：`'claude'｜'plamo'`（`config.js` L40–41、預設 L158、驗證 L518）。伺服器每個會話開始時讀一次並固定（`live.js` L779）：`claude`＝常駐的隔離 Claude Code（`live-claude.js`）；`plamo`＝本機 llama-server 跑 PLaMo 3 Translate（大小在「模型」分頁的 `plamo.size` 2B／8B）。
  - `models.live`：`'opus'｜'sonnet'｜'haiku'`（`config.js` L69、L390–399；直播不收 `plamo`）。只有 Claude 路徑讀它（`live-claude.js` L268 `cfg.models.live`）；選 PLaMo 時被忽略、但保留著（改回 Claude 用）。
  - 有意義的組合只有 4 種：Claude×Opus／Sonnet／Haiku、PLaMo（大小另選）。
- **設定頁現在**：直播分頁 `#row-live-engine`（L1498–1507，下拉 `ddLiveEngine` L6527、選項 `liveEngineOptions` L6538、畫面 `renderLiveFast` L6596）＋翻譯模型列（L1509–1516，`ddLiveModel` L6384 直接存 `models.live`，選項 L6405–6408 只有 Claude 三個）。說明 `live.modelDesc` 寫「只用在 Claude 引擎」。
- **「模型」分頁的直播那一列已經併好**：`modelValue('live')` 看 `live.engine === 'plamo'` 回 `'plamo'`（L5868–5871）；`modelPatch('live', v)` 選 PLaMo 送 `{live:{engine:'plamo'}}`、選 Claude 模型送 `{models:{live:v}, live:{engine:'claude'}}`（L5873–5880）；`modelOptions` 在 `plamoSelectable('live')`（有 `meta.plamoTasks` 且 `live.engine` 是字串）時多一個「PLaMo 3（本機）」，檔案不在時不列（已選就留著並標示找不到）（L5863–5897）。
- **其他分頁**：網頁翻譯、反白、輸入框、寫作、影片字幕、圖片都**沒有**「引擎＋模型」分兩列；它們只在「模型」分頁有一個下拉（`models.<用途>` 直接存 `'plamo'`／`'google'`），各自分頁只有思考開關會標「不適用」（L6129、L6198–6201、L6257）。
- **直播分頁另一組同樣結構**：「辨識引擎」（`live.asrEngine` Whisper／Haas-ja，L1517–1532）＋「語音辨識模型」（`live.whisperModel`，L1533–1541；選 Haas 時說明換成「用不到」）。這是**語音轉文字**那一段，和翻譯無關，但同樣是「引擎＋模型」兩列（見 D5）。
- **腳本**：Tampermonkey 選單（L6856–6882）與懸浮球面板沒有直播的引擎或模型選擇；面板的「翻譯模型」只管網頁翻譯，本來就是一個下拉（`WEB_MODEL_LIST` L4046、`PATCH /api/settings/quick` 的 `webpageModel`，`server.js` L214）。腳本的錯誤提示 `livePlamo`「請在設定頁改回 Claude」（L2217）不提「快速模式」，不用改。

## 設計

### A. 字幕拖出影片範圍（包 4、包 5；Prime Video 見包 6）

**掛載模式**（宿主仍是同一個 closed shadow host，只換掛的位置；直播段「只有一個 closed shadow root」的靜態測試照舊成立）：

| 模式 | 何時 | 宿主掛在 | 宿主定位 | 可停留範圍（夾限） |
|---|---|---|---|---|
| note | 沒有影片（只顯示提示） | `body` | fixed、`inset:0`（不變） | 不能拖（不變） |
| page | 有影片、非全螢幕 | `document.documentElement` | `position:fixed`，top/left/width/height＝影片可見矩形（視窗座標，`liveClipRect` 照舊）；`overflow:visible` | 整個視窗（`documentElement.clientWidth/Height`，不含捲軸） |
| player | 有影片、全螢幕 | `video.closest(site.sel)`（和現在一樣） | absolute、＝影片可見矩形（和現在一樣）；`overflow` 改 `visible` | 播放器盒子（∩全螢幕元素），含黑邊 |

- 全螢幕不改掛到 `document.fullscreenElement`：沿用現在已驗過的「宿主在播放器盒子裡」（全螢幕元素是它的祖先）；全螢幕時播放器盒子幾乎就是整個螢幕，拖到黑邊已經夠用。這樣不必處理 top layer 與「全螢幕元素外的東西畫不出來」的問題（程式裡其他模組遇到全螢幕都是藏起來，沒有改掛的前例）。
- `fullscreenchange`（直播段新增監聽，註冊在 `doc`、包 `g()`）→ 重新判斷模式、搬宿主（`appendChild` 搬移不會丟 shadow 內容）、重綁 `ResizeObserver`、`place`。拖曳中搬宿主會失去指標抓取 → 既有的 `lostpointercapture` 取消路徑。
- page 模式的追蹤：`ResizeObserver`（照舊）＋`window` `resize`＋**`doc` 捕獲階段的 `scroll`**（`passive`；Twitch 的頁面捲動在內層容器，scroll 不冒泡但捕獲階段收得到）→ 用 `requestAnimationFrame` 合併成一次 `place`；每次 `render` 照舊先 `place`（站方移動播放器但沒觸發上述事件時，最晚下一次取件就修正）。這些監聽只在 page 模式掛著時存在，`unmount` 拿掉。
- **影片整個不在視窗內**（捲走了）→ 宿主 `visibility:hidden`；回到視窗內恢復。**影片元素被站方拿掉**（`!video.isConnected`）→ 宿主藏起來（page 模式宿主不會跟著播放器被拔掉，不能只 return），等 `render`／重綁拿到新影片再 `mount`（知識庫 `pitfalls/page-element-replaced-while-awaiting`）。
- **位置模型**（不升儲存版本，見相容）：
  - 直播的比例改成**相對影片可見矩形**（＝字幕層本身，和 v1 直播的錨點完全相同），不再相對可停留範圍：`x`＝字幕區塊中心距影片左緣÷影片寬，`b`＝字幕底邊距影片底緣÷影片高（往上為正）。
  - 範圍放寬（只限 `live|` 開頭的鍵）：`x`、`b` 只要是有限數字、絕對值 ≤ `LIVE_POS_RATIO_MAX`（100）就收。這個上限只用來擋壞值，不是位置限制：位置限制只有一個，就是放開當下「框在可停留範圍（視窗）內」的像素夾限；夾限後的像素換成比例照實存，不再對比例另外夾一次（影片上方 `b>1`、小播放器或只露出一條的影片比例很大，都要存得進去）。比例超過 100（影片可見矩形小到幾個像素才會發生）→ 這次不存、沿用原本的位置。`pv|` 的範圍不變。
  - 畫面上的位置＝存的比例換成像素 → 控制列帶避開（下一點，只在候選位置整個放得進可停留範圍時才移）→ `subPosClamp`（可停留範圍＝上表）**最後做**。夾限不改儲存值（照舊）：視窗暫時變小把字幕擠進來，放大回來回到原位。
  - 預設位置（沒有儲存值）：`bottom: max(12%, 56px)`、水平置中（`LIVE_STACK_BOTTOM` L9197）。**預設位置也要過視窗夾限**：`createSubDrag.applyNow()` 現在沒有拖曳、沒有儲存值就直接返回、不量也不夾；直播改成每次 `place`／`render` 都量預設位置的框——整個在可停留範圍內就維持原本的 CSS（像素和 0.15.50 相同）；有一部分在範圍外（影片只露出上半、下半捲出視窗）就改用像素定位夾回視窗內，回到範圍內再還原成預設 CSS。這個臨時夾限不寫進儲存。
  - **框比可停留範圍大**（句數多、字級大、視窗很矮）：`subPosClamp` 現在允許溢出。直播改成：高度放不下時框的**底邊**貼齊範圍底（離邊 4px）、頂端溢出（最新的句子與暫定列在最下面，優先看得到）；寬度放不下時水平置中。「看得到影片就看得到字幕」的保證寫成：框放得下就整個在視窗內；放不下時至少底部那幾行在視窗內。
- **控制列帶避開**（取代直播的 `minBottom`）：播放器底部 `LIVE_SAFE_BOTTOM_PX`（56）高、播放器寬的那一條帶子是控制列與進度條。字幕框和這條帶子左右有重疊、上下也重疊時，改放到較近的一邊：帶子上方（底邊＝播放器底＋56px 以上），或整個框在播放器下方（框頂＝播放器底＋4px 以下）。兩個候選各自檢查「整個框放不放得進可停留範圍」：只有一邊放得進就用那一邊；兩邊都放得進用較近的；**兩邊都放不進（播放器底貼近視窗頂、或框太高）就不避開**，留在視窗夾限後的位置——看得到字幕優先於不擋控制列。避開之後仍照上一點最後做一次視窗夾限。框在播放器左右兩側（左右不重疊）不受影響。帶子以「播放器盒子」（`site.sel` ∩ 裁切祖先）的底為準——YouTube 有黑邊時控制列在播放器底、不在影片底。
  - 結果：存「影片正下方」的位置，平常顯示在影片下方的頁面上；進全螢幕自動變成控制列正上方；退出全螢幕回到影片下方。同一筆紀錄兩種情形都合理。
- **看得到影片就看得到字幕**：可停留範圍是整個視窗，所以字幕框永遠整個在視窗內（影片部分捲出視窗時字幕會被推回視窗邊——寧可蓋到頁面，也不要找不到）；影片整個捲走就藏（上面）。連按兩下回預設照舊。
- **滑鼠事件**：`.cue` 仍是唯一 `pointer-events:auto`；從 `window` 捕獲看「路徑含宿主＝按在字幕框上」的不變式照舊（宿主搬到 `documentElement` 也一樣）。字幕框在播放器外時，點它本來就不會傳給播放器；拖曳控制器照舊吞掉接手的那次按壓。
- **網頁翻譯、反白等模組**：都用 `id === LIVE_HOST_ID` 排除（L12625、L14736、L16659、L16702），掛在哪都一樣。
- **診斷**（直播段，`live-subpos`，只有列舉值與數字）：`{action:'mode', to:'page'|'player'|'note'}`（模式變了才記）；掛上時記一次 `{action:'frame', fw, fh, pw, ph}`（影片可見矩形與播放器盒子的寬高，取整數）——用來在真機確認「YouTube 黑邊在不在影片元素裡」。欄位名不撞直播段的禁用字清單（`userscript-live.test.js` L3584 一帶的靜態檢查）。
- **被否決**：
  - 全部模式都掛到 `fullscreenElement`／`documentElement`：全螢幕改掛沒有前例、YouTube 全螢幕的元素是哪一個沒量過，風險大、收益只有「全螢幕時也能放到播放器外」（全螢幕沒有播放器外）。
  - 只放寬到播放器盒子（含黑邊）：改動最小（宿主 `overflow:visible`＋`area`＝播放器盒子），但 Twitch 一般版面幾乎沒有黑邊，使用者說的 T19（Twitch）等於沒改善。列為 D1 的 b。
  - 沒拖過的人留在舊掛法、拖到播放器外才改掛（混合）：兩條掛載路徑都要維護與測試，放開瞬間要搬宿主（失去抓取）；page 模式的預設位置和現在像素相同，沒必要保留舊路徑。
  - 升 `subPos` 到 v2：舊腳本看到 `v≠1` 會把**整份**（含 Prime Video 的位置）當成沒有，下次寫入時整份蓋掉；保留 v1 只放寬直播筆數的範圍，舊腳本最多丟掉那一筆超出範圍的直播位置。

**三站各自的限制**：

- **YouTube**（Claude in Chrome 可以進，主力驗收站）：
  - 一般版面：播放器右邊是推薦影片欄、下方是標題與說明，字幕可放在這些地方；頁首（masthead，fixed）在最上面——字幕層 z-index 比它高，被推到視窗頂時會蓋住頁首（使用者自己放的位置，可接受）。
  - 劇院模式：播放器滿寬，下方是標題；右邊沒有空間。
  - 全螢幕：player 模式，只能在播放器盒子內（含黑邊）；YouTube 全螢幕往下捲看留言時，播放器跟著往上，字幕在播放器裡跟著走。
  - 字幕框在播放器外時，滑鼠移到字幕上＝離開播放器，YouTube 會收起控制列（和現在「字幕在播放器裡」不同）。
  - 一般影片暫停時字幕凍住（0.15.48），照樣可拖。
- **Twitch**（使用者看）：
  - 一般版面：播放器下方是頻道名稱與資訊、右邊是聊天室（字幕可以蓋到聊天室，使用者自己的選擇）；頁面捲動在內層容器（scroll 捕獲監聽處理）。
  - 劇院模式：播放器幾乎滿高，下方沒空間，右邊是聊天室。
  - 全螢幕：player 模式；全螢幕元素是播放器盒子的祖先（現況推定成立）。
  - 廣告、畫質切換若換掉 `<video>`：宿主先藏、拿到新影片再接上（既有 `rebind` 流程）。
- **Prime Video**（使用者看）：
  - 網頁播放器本身蓋滿瀏覽器視窗，「播放器外」不存在；可停留範圍已經是容器（含黑邊）。
  - 這次**不改範圍**，只在包 6 加診斷看容器是不是比畫面大（有沒有黑邊空間），並請使用者描述「被限制」的實際情形（是被夾在畫面內，還是放開後被控制列抬上去）。之後要不要改，看回報再開一包（D2）。

### B. 字的大小與行數（包 2、包 3）

- **新設定 `live.fontPercent`**（D3 a）：整數 50–200、設定頁 step 10、預設 100。一個百分比同時縮放：譯文 `fontPercent`、原文小字 `fontPercent×0.8`、暫定列 `fontPercent×0.9`（`subtitleFontPx(w, 100 × f/100)` 等）。下限 14px 不變（小播放器上 50% 可能被下限吃掉，寫進說明「播放器很小時有最小字級」）。暫定列的 `liveTailFit` 預算本來就用暫定字級算，不用改。
  - 和影片字幕同一種做法（百分比、50–200、step 10、數字輸入框），但**不共用** `subtitles.*.fontPercent`：那是 Prime Video 分頁的設定，兩邊的畫面大小與用途不同，共用會讓改一邊動到另一邊。
  - 生效時機：照其他直播設定，下次開啟字幕生效（說明寫明）。即時生效要讓直播段監聽設定變化，不在本計畫內。
  - 設定頁不做預覽（直播分頁沒有預覽框；做預覽是另一包）。
- **「顯示行數」改說法**（D4 a，只改文字）：標題「最多顯示幾句」、說明「畫面上最多保留幾句（1 到 4）。雙語對照時每句有原文小字和譯文兩行，長句會換行；下方的暫定字幕另佔一行。字幕太高可以減少句數、調小字級、改成僅顯示譯文、關掉暫定字幕，或把字幕拖到影片外」。三語。設定鍵與範圍不變。
- **字幕高度上限**（D4 b，可選，預設不做）：`render` 畫完量 `.stack` 高度，超過影片高 40% 就從最舊的句子丟到放得下（至少留最新一句＋暫定列）。行為會「自動吃掉句子」，使用者可能沒看完就被丟；有了字級、拖到影片外、既有的句數設定之後再看需不需要。

### C. 翻譯引擎與翻譯模型併成一個下拉（包 1；包 1b 可選）

- **直播分頁**：拿掉 `#row-live-engine`，「翻譯模型」那一列改成合併下拉：
  - 選項＝`modelOptions('live', modelValue('live', s), plamoFound(), meta)`（和「模型」分頁同一個函式：Opus／Sonnet／Haiku，再加 PLaMo 3（本機）；本機檔案確定不在時不列，已選就留著並標示找不到）。
  - 值＝`modelValue('live', s)`；選了送 `save('live', modelPatch('live', v, state.settings))`。
  - 本機檔案不在的那一行說明（原 `#live-engine-note`）搬進這一列，文字改成「找不到本機翻譯模型（要放在 %LOCALAPPDATA%\imt-lite\plamo\），PLaMo 3（本機）不能選」。
  - 舊伺服器沒有 `live.engine`：`plamoSelectable` 不成立 → 只列 Claude 三個、只存 `models.live`（和「模型」分頁相同）。
- **說明合併重寫**（`live.modelDesc`，三語）：「翻譯辨識出來的文字用哪個模型。Opus、Sonnet、Haiku 是 Claude（譯得最好，俚語、梗也懂，每句約 1 秒，會用 Claude 額度；直播建議 Haiku，最快）。PLaMo 3（本機）用這台電腦上的本機翻譯模型：每句不到 0.1 秒、不用 Claude 額度，但直播用語和俚語可能翻錯；選了之後本機模型會一直載入在顯示卡，要等沒有任何功能選用 PLaMo、進行中的字幕也結束之後才會釋放（釋放前等幾秒在下面的「釋放秒數」設定），大小在「模型」分頁選。（依據：`plamo-host.js` 只在沒有任何功能選 PLaMo 時才開始釋放、還有佔用就延後；`live.js` 的會話引擎開始時就固定。實作時照現有 `live.engineDesc`／釋放秒數列的說法對齊，不寫死「1 分鐘」。）和「模型」分頁的「直播字幕」是同一個設定，下次開始直播字幕時生效。」
- **「模型」分頁的直播那一列**：已經是合併下拉、同一套對映，不用改；兩邊存檔後都由伺服器值重畫，保持一致。
- **連帶改字**（只改字、不改鍵名）：`live.interimDesc`（「翻譯引擎選 Claude 時…選快速模式時…」→「翻譯模型選 Claude（Opus／Sonnet／Haiku）時…選 PLaMo 3（本機）時…」）、`live.desc`（「（或快速模式的本機翻譯模型）」→「（或本機翻譯模型 PLaMo 3）」）、`claude.needLive`（「翻譯引擎…改成快速模式」→「翻譯模型…改成 PLaMo 3（本機）」）、`plamo.glDesc`（「直播字幕的快速模式」→「直播字幕」）。README 功能表「設定頁稱為『快速模式』」改掉。
- **刪掉的鍵**（三語）：`live.engineTitle`、`live.engineDesc`、`live.engineClaude`、`live.enginePlamo`、`live.enginePlamoMissingLabel`（「字典沒有用不到的鍵」測試會抓）。`live.enginePlamoMissing` 保留鍵名、改文字（少動測試）。`field.live.engine`／`detail.live.engine` 保留（合併下拉仍會送 `live.engine`，驗證錯誤要有字）。
- **設定頁程式**：刪 `ddLiveEngine`、`liveEngineOptions`、`LIVE_ENGINES`（若測試不再用）與 `renderLiveFast` 裡畫引擎下拉的部分（釋放秒數列照舊）；`renderLiveOptions` 不再自己組 Claude 選項；`renderLive` 改 `ddLiveModel.setValue(modelValue('live', s))`；`refreshLiveStatus`（L6484）讀完狀態後也要重畫直播分頁的合併下拉（檔案在不在會改選項）。`renderClaudeMarks`（L7537）的直播判斷 `lv(s).engine !== 'plamo'` 不變。
- **包 1b（D5）**：同樣把「辨識引擎＋語音辨識模型」併成「語音辨識」一個下拉：Whisper large-v3-turbo（多國語言）／Whisper large-v3／Whisper medium／Whisper small／Haas-ja（只有日文，較快）。選 Whisper 某個大小送 `{live:{asrEngine:'whisper', whisperModel:v}}`、選 Haas 送 `{live:{asrEngine:'haas'}}`（`whisperModel` 保留，切回用）；舊伺服器沒有 `asrEngine` → 只列 Whisper 四個、只送 `whisperModel`。Haas 的注意事項、服務狀態、唯讀位址三行照舊掛在這一列下面；「選 Haas 時用不到」那句說明（`live.whisperDescHaas`）刪掉。

## 相容

| 情形 | A 拖曳 | B 字級 | C 合併下拉 |
|---|---|---|---|
| 舊設定檔（沒有新鍵） | — | 讀檔時缺的鍵補預設 100（`config.js` 既有規則） | 鍵不變 |
| 舊值不合（例如 `fontPercent: 300`） | — | 退回預設 100（不在 `CONSERVATIVE_KEYS`），原值記在 preserved | — |
| 舊 `subPos`（v1） | 直播筆數的錨點本來就是影片可見矩形，原值照用、位置不變；Prime Video 筆數不變 | — | — |
| 舊腳本（0.15.50 以前）＋新伺服器 | 讀到新腳本存的超出 [0,1] 的直播位置 → 當成沒有（預設位置）；舊腳本自己存檔時會丟掉那一筆（只在新舊腳本混用的過渡期） | 不認得 `live.fontPercent`、照舊 100%；設定頁改了沒效果直到腳本更新（腳本會自動更新） | 無影響（伺服器、腳本都沒改） |
| 新腳本＋舊伺服器 | 無伺服器依賴 | 回應沒有 `live.fontPercent` → `liveBlockOf` 用預設 100 | 無影響 |
| 設定頁＋伺服器 | 設定頁由伺服器提供，永遠同一版；照既有寫法「回應沒有這個鍵就藏那一列」（`typeof lv(s).fontPercent === 'number'`） | 同左 | 同左（`plamoSelectable` 既有判斷） |
| 設定快照 `settingsCache` | — | `liveBlockOf` 多一欄、schema 不變；舊腳本讀新快照忽略、新腳本讀舊快照用預設 | — |

- 不新增 `@grant`、不動外殼與標頭其他行（知識庫 `pitfalls/userscript-loader-cannot-change-metadata`），使用者**不必重裝**腳本；伺服器只多一個設定鍵、沒有新端點。

## 涉及檔案

- `imt-lite/userscript/translate.user.js`
  - 純邏輯段：`subPosOf`／`readSubPos`／`writeSubPos` 依鍵前綴用不同範圍；新函式（名稱實作時定）：相對錨點（影片矩形）的比例↔像素、控制列帶避開、「影片在不在視窗內」；`DEFAULT_LIVE` 加 `fontPercent: 100`；`liveBlockOf` 加 `fontPercent: intIn(x.fontPercent, 50, 200, 100)`；`pure` 匯出清單。
  - 瀏覽器段：`createSubDrag` 支援「比例相對 frame、夾限用 area、底邊用帶避開」的選項（Prime Video 的呼叫不變）。
  - `startLive`：`mount`（模式判斷、掛 `documentElement` 或播放器盒子、`overflow:visible`）、`place`（fixed 視窗座標或 absolute、藏／顯）、`unmount`（拿掉 scroll／resize 監聽）、`render`（字級乘 `view.fontPercent`）、新增 `fullscreenchange`／`scroll`／`resize` 監聽、直播的 `createSubDrag` 設定（`frame`／`area`／帶）、`live-subpos` 診斷。
  - （包 6）`startPrimeVideo`：`layer` 診斷多一個 `pos-area`。
  - 檔頭 `@version`、`VERSION` → 0.15.51（包 7）。
- `imt-lite/config.js`：`defaultConfig().live.fontPercent = 100`、`validateSettings` 加 `checkInt(errors, 'live.fontPercent', lv.fontPercent, 50, 200)`。
- `imt-lite/settings.html`（範圍見下節）。
- `imt-lite/test/userscript-live.test.js`、`userscript-overlay.test.js`（純函式）、`userscript-browser.test.js`（Prime Video 診斷；版本樣本順移）、`settings-i18n.test.js`、`config.test.js`、`live-http.test.js`、版本斷言檔（`userscript-static`、`userscript-script-gate`、`userscript-plamo`、`userscript-image`、`userscript-webpage-browser`）。
- `README.md`（根目錄；包 8）。

### settings.html 改動範圍（只碰這些）

- **HTML，`#page-live` 的卡片內**：刪 `#row-live-engine`（L1498–1507）；改翻譯模型列（L1509–1516，加 `id="row-live-model"`、把原 `#live-engine-note` 移進來）；在顯示行數列（L1552–1558）之後加 `#row-live-font`（`#lbl-live-font`、`#in-live-font` `min=50 max=200 step=10`，預設 `hidden`）。包 1b：改 `#row-live-asr`（L1517–1532）、刪語音辨識模型列（L1533–1541）。
- **JS**：`LIVE_NUMBER_FIELDS` 附近新增 `LIVE_FONT_FIELD`（照 `LIVE_FAST_NUMBER_FIELDS` 的寫法 bind／sync，`section: 'live'`）；`ddLiveModel`（L6384）、`renderLiveOptions`（L6405）、`renderLive`（L6453）、`ddLiveEngine`／`liveEngineOptions`／`renderLiveFast`（L6527–6613）、`refreshLiveStatus`（L6484）；包 1b 另動 `ddLiveAsr`／`ddLiveWhisper`／`renderLiveAsr`（L6388–6443）。
- **i18n（zh-TW／en／ja 三份字典各自同一批鍵）**：
  - 新增：`live.fontTitle`、`live.fontDesc`、`field.live.fontPercent`、`detail.live.fontPercent`。
  - 改文字：`live.modelTitle`、`live.modelDesc`、`live.enginePlamoMissing`、`live.linesTitle`、`live.linesDesc`、`live.interimDesc`、`live.desc`、`claude.needLive`、`plamo.glDesc`；包 1b 再加 `live.asrTitle`、`live.asrDesc`、`live.asrWhisper`（或新鍵 `live.asrWhisperSize`）。
  - 刪除：`live.engineTitle`、`live.engineDesc`、`live.engineClaude`、`live.enginePlamo`、`live.enginePlamoMissingLabel`；包 1b 再刪 `live.whisperTitle`、`live.whisperDesc`、`live.whisperDescHaas`（若不再用）。
- **不碰**：`#gs-us-install`、`#us-install`、`#us-help`、`#live-us-gate`（它用 `us.*` 鍵）、任何 `us.*` 鍵、`renderLiveGate`／`renderUserscript`／`scriptStatus`／`scriptGateNotice`。字級那一列**不加**腳本版本門檻提示（門檻提示要用 `us.*` 鍵；舊腳本只是忽略這個設定，不會壞）。

## 分包步驟

每包可獨立提交、`cd imt-lite && npm test` 全過；每包先寫測試、跑一次看它失敗、再實作。腳本的包在包 7 之前提交時 commit 訊息寫「腳本仍是 0.15.50」。

| 包 | 內容 | 動到 | 估計行數（程式／測試） | 依賴 |
|---|---|---|---|---|
| 1 | C：直播分頁翻譯引擎＋模型併成一個下拉、連帶改字 | settings.html、settings-i18n.test.js | −60＋40／±120 | 無 |
| 1b（可選，D5） | 辨識引擎＋語音辨識模型併成「語音辨識」 | 同上 | −40＋35／±100 | 包 1 |
| 2 | B：`live.fontPercent` 伺服器預設與驗證＋設定頁一列＋三語＋「顯示行數」改說法 | config.js、settings.html、config.test.js、live-http.test.js、settings-i18n.test.js | ＋35／＋90 | 無 |
| 3 | B：腳本讀 `live.fontPercent` 並套到譯文、原文、暫定列 | translate.user.js、userscript-live.test.js | ＋10／＋70 | 無（包 2 之前提交也可以，伺服器沒有鍵就用 100） |
| 4 | A：純函式（範圍依前綴、相對錨點的比例、控制列帶、在不在視窗內） | translate.user.js、userscript-overlay.test.js | ＋70／＋160 | 無 |
| 5 | A：直播字幕層 page／player 模式、捲動與全螢幕追蹤、拖曳設定接新函式、診斷 | translate.user.js、userscript-live.test.js | ＋130／＋350（含既有測試改寫） | 包 4 |
| 6（D2） | A：Prime Video 只加 `pos-area` 診斷 | translate.user.js、userscript-browser.test.js | ＋15／＋40 | 無 |
| 7 | 腳本 0.15.51＋版本樣本順移 | translate.user.js、版本斷言測試 | ＋2／±200 | 3、5、6 |
| 8 | README 說明 | README.md | ±8 | 1、2、5 |

建議順序：1 →（1b）→ 2 → 3 → 4 → 5 → 6 → 7 → 8。包 1、2 不動腳本，可以先單獨給使用者看設定頁；A 最大、風險最高，放在後面，必要時 A 可以整組延到下一版（包 3＋7 先發字級）。

### 包 1：翻譯模型合併下拉

- 先寫的失敗測試（`test/settings-i18n.test.js`；改寫既有的 L3352、L3379、L3428、L4102、L4817、L5506 相關斷言）：
  1. 直播分頁沒有 `#row-live-engine`、沒有 `#slot-live-engine`；`#row-live-model` 在啟用開關之後、辨識引擎之前，裡面有 `#live-engine-note`（預設隱藏）。
  2. 直播分頁的翻譯模型選項：有 `meta.plamoTasks` 且 `live.engine` 是字串 → Opus／Sonnet／Haiku／PLaMo 3（本機）（照 `meta.allowedModels` 順序，PLaMo 在最後）；`/api/status` 說檔案不在 → 不列 PLaMo，但 `live.engine === 'plamo'` 時留著並顯示「找不到模型」的標籤與說明行；讀不到狀態不擋；舊伺服器（沒有 `live.engine`）只有三個 Claude。
  3. 值：`live.engine === 'plamo'` 顯示 PLaMo；否則顯示 `models.live`。
  4. 送出：選 PLaMo → `{ live: { engine: 'plamo' } }`；選 Haiku → `{ models: { live: 'haiku' }, live: { engine: 'claude' } }`；舊伺服器 → `{ models: { live: 'haiku' } }`；三種都過得了 `config.js` 的驗證。
  5. 直播分頁與「模型」分頁的直播下拉，對同一份設定畫出相同的選項與值（拿兩個下拉的 options／value 比）。
  6. 讀完 `/api/status` 後直播分頁的下拉跟著更新（檔案從在變成不在）。
  7. 字典：刪掉的 5 個鍵三語都不存在、也沒有程式用到；`live.modelDesc` 三語寫到 Claude 三個模型、PLaMo 3（本機）、Claude 額度、俚語可能錯、顯示卡、「模型」分頁、下次開始時生效；`live.interimDesc`／`live.desc`／`claude.needLive`／`plamo.glDesc` 三語不再出現「快速模式／fast mode／高速モード」與「翻譯引擎」（`claude.needLive` 改成「翻譯模型」）。
- 實作：照「設計 C」。
- README 不在這包（包 8 一起改）。

### 包 1b（可選）：語音辨識合併下拉

- 先寫的失敗測試（改寫 L4102、L4130、L4175 一帶）：選項＝Whisper 四個大小＋（有 `live.asrEngine` 時）Haas-ja；值＝`asrEngine === 'haas'` 顯示 Haas、否則 `whisperModel`；送出內容如設計；選 Haas 時三行注意事項／狀態／唯讀位址照舊顯示；舊伺服器只有 Whisper 四個、只送 `whisperModel`；`haasUrl`／`haasModel` 照舊任何寫法都不送。
- 實作：照「設計 C 包 1b」。

### 包 2：字級設定（伺服器＋設定頁）

- 先寫的失敗測試：
  1. `test/config.test.js`：預設 `live.fontPercent === 100`；49、201、1.5、`'100'` 被拒（path `live.fontPercent`）；50、200 通過；舊設定檔沒有這個鍵 → 補 100、不記警告；值不合 → 用 100 並記 preserved。
  2. `test/live-http.test.js`（或既有的設定 HTTP 測試）：`PUT /api/settings` 帶 `{ live: { fontPercent: 120 } }` 存得進去、`GET` 讀得回來；`300` 回 400 並指到 `live.fontPercent`。
  3. `test/settings-i18n.test.js`：`#row-live-font` 在顯示行數列之後、預設隱藏，`#in-live-font` 的 min／max／step＝50／200／10；回應有數字 `live.fontPercent` 才顯示並畫上值；送出 `{ live: { fontPercent: n } }` 過得了驗證，超出一格被拒並還原；三語有 `live.fontTitle`／`live.fontDesc`、`field.live.fontPercent`／`detail.live.fontPercent`（既有「設定頁看得到的 live.* 每個都有 field.* 與 detail.*」測試會自動抓）；`live.fontDesc` 寫到原文與暫定跟著縮放、下次開啟生效；`live.linesTitle`／`live.linesDesc` 三語寫到「句」、雙語兩行、暫定另一行。
- 實作：`config.js` 兩處；`settings.html` 照「settings.html 改動範圍」。
- 新欄位 `#in-live-font` 用 `class="imt-num"`、`type="number"`，並照其他數字欄位寫 `dataset.synced`：`hasUnsavedEdits()`（df00171）靠它判斷「有沒有還沒存的輸入」，`settings-i18n.test.js` 另有一個照實際標記數的測試（每個 `imt-num` 都是 `type=number`）。
- 併入的小修 1：`live.desc` 三語——「只支援 Twitch 與 YouTube 直播頁」改成也包含 YouTube 一般影片（0.15.48 起一般影片也能開語音字幕；Prime Video 不適用），先寫測試鎖住三語都提到一般影片。
- 併入的小修 2：快取列表的「頁面：標題」（`.imt-ce-page`，0.15.50）太長時換行、第二行只剩兩個字（Edge 截圖看到）。改成這一段單行、放不下用「…」收尾（CSS `overflow:hidden; text-overflow:ellipsis; white-space:nowrap`，必要時配合那一行的排版），`title` 屬性的完整標題照舊；`CE_PAGE_MAX` 不變。先寫測試鎖住樣式規則存在、`title` 屬性仍在。這一處不在另一個對話的保留範圍內。

### 包 3：腳本套用字級

- 先寫的失敗測試（`test/userscript-live.test.js`）：
  1. 純函式：`liveBlockOf({ live: { fontPercent: 150 } }).fontPercent === 150`；缺、49、201、1.5 → 100；`liveCacheView` 讀舊快照（沒有這一欄）→ 100。
  2. 設定 `fontPercent: 150` 開字幕 → 譯文行 `font-size`＝`max(14, 寬×2.6%×1.5)`、原文行＝×1.2、暫定列＝×1.35；`fontPercent: 50` 在小播放器被 14px 下限擋住。
  3. 伺服器回應沒有 `fontPercent`（舊伺服器）→ 和現在逐字相同的字級（既有字級斷言照過）。
  4. 暫定列太長時，`liveTailFit` 的預算用放大後的字級算（字越大留的字越少）。
- 實作：`DEFAULT_LIVE`、`liveBlockOf`、`render` 的三處字級。

### 包 4：拖曳的純函式

- 先寫的失敗測試（`test/userscript-overlay.test.js`）：
  1. `readSubPos`：`live|` 鍵收 `x∈[-1,2]`、`b∈[-2,1]`，超出、`NaN`、字串 → `null`；`pv|` 鍵照舊 `x∈[0,1]`、`b∈[-1,1]`（既有測試全過）；`__proto__` 照舊不生效。
  2. `writeSubPos`：`live|` 筆數在新範圍內的保留、超出的丟掉；`pv|` 照舊；其他網站的筆數保留；上限 20 照舊。
  3. 相對錨點的比例：像素 → 比例（超出範圍時夾到邊界、小數 4 位）→ 像素，在範圍內誤差 < 1px；錨點寬高 0／`NaN` 回 `null`。v1 的直播值（`x∈[0,1]`、`b∈[0,1]`）換出來的像素和現在的 `subPosPixels`（沒給 area）完全相同。
  4. 性質測試（照修訂 1 R3 的寫法）：隨機的錨點、可停留範圍（比錨點大）、框大小與拖曳終點 → 夾限 → 比例 → `readSubPos` → 換回像素 → 再夾限，和放開時畫上去的位置一致（誤差 1px 內）；終點超出存檔範圍時，換回來的位置在範圍邊界上。
  5. 控制列帶：框和帶子左右重疊、上下重疊 → 放到較近的一邊；下方放不進可停留範圍 → 上方；上方放不進 → 下方；**兩邊都放不進 → 不移**（播放器底在視窗頂附近的案例）；避開後的結果一定在可停留範圍內；左右不重疊 → 不動；框已在帶子上方或整個在播放器下方 → 不動；播放器底比影片底低（黑邊）時用播放器底。
  6. 影片在不在視窗內：完全在外（上、下、左、右）→ false；部分在內 → true；寬高 0 → false。
  7. `live|` 鍵的存檔範圍：`b=1.4`（影片上方）、`x=-3`、`b=-12`（只露出一條的影片）都收；`101`、`Infinity`、`NaN`、字串 → `null`。放在視窗內任何位置（影片上方、左右、下方；小播放器 320×180 配 1920×1080 視窗）→ 存 → 讀 → 換回像素，和放開時的位置差 1px 內，不會跳回影片附近。
  8. 框比可停留範圍高 → 底邊貼齊範圍底、頂端溢出；比範圍寬 → 水平置中。
- 靜態：新函式放純邏輯段（不出現 `window`、`document`；`userscript-static.test.js` 的檢查）。

### 包 5：直播字幕層改掛與追蹤

- 測試環境擴充（`test/userscript-live.test.js` 的 `makeDom` L516／`makeEnv` L717）：`documentElement` 能 `appendChild` 並回傳矩形、`clientWidth/Height` 可設定；`doc.addEventListener` 記 capture 旗標且可 `fire('scroll')`／`fire('fullscreenchange')`；`requestAnimationFrame` 樁（同步或可手動推進）；`window.innerWidth/innerHeight`。
- 先寫的失敗測試：
  1. 非全螢幕開字幕 → 宿主掛在 `documentElement`、`position:fixed`、top/left/width/height＝影片可見矩形（視窗座標）、`overflow:visible`；預設位置的 `.stack` 樣式和現在相同（`bottom: max(12%, 56px)`、沒有 left／transform）；`diag live-subpos mode to:page`、`frame` 只有數字。
  2. 全螢幕（`fullscreenElement`＝播放器的祖先）時開字幕 → 宿主在播放器盒子裡（和現在一樣，但 `overflow:visible`）；`fullscreenchange` 進出 → 宿主在兩個位置之間搬、shadow 內容與存的位置不變、`ResizeObserver` 重綁到新的觀察對象。
  3. 拖到影片下方（播放器外、視窗內）放開 → 存 `live|www.twitch.tv`，`b < 0`；重新整理（同一份 GM 儲存）→ 出現在同一個位置；播放器的 click／dblclick 照舊收不到這次按壓。
  4. 拖到視窗外放開 → 框被夾在視窗內、離邊 4px；存的是夾限後的位置。拖到影片**上方**（`b>1`）放開、重新整理 → 還在影片上方。
  4b. 沒拖過（預設位置）、影片下半捲出視窗（只露出上半）→ 字幕被夾回視窗內、看得到；捲回來 → 回到預設 CSS（`bottom: max(12%, 56px)`、沒有 left／transform），儲存裡沒有多出紀錄。
  4c. 播放器底貼近視窗頂（影片只剩底部一條在視窗內）且存的位置壓在控制列帶上 → 字幕留在視窗內（不避開），不會被推到視窗外。
  5. 存的位置在影片下方，進全螢幕 → 字幕在控制列帶上方（底邊 ≥ 56px）；退出全螢幕 → 回到影片下方。
  6. 拖到控制列帶上（和帶子重疊）放開 → 放到較近的一邊；在播放器左右兩側 → 不受帶子影響。
  7. 捲動（`doc` 的 `scroll`）→ 下一個畫面框位置跟著影片矩形改；影片整個捲出視窗 → 宿主 `visibility:hidden`；捲回來恢復。
  8. 影片元素被拿掉（`isConnected` false）→ 宿主藏起來；新影片接上後回到相對位置。
  9. `unmount`／`off` 之後，`scroll`、`resize`、`fullscreenchange` 的監聽都拿掉（或閒置時第一行就返回），沒有殘留的 fixed 宿主。
  10. 舊的 v1 直播位置（`x:0.5,b:0.31`）→ 畫在和 0.15.50 相同的像素位置（錨點相同）。
  11. 既有的「字幕可拖曳」測試（L3257–L3716）照新掛法改寫後全過：吞事件、R1（量測丟例外退回預設）、R2（只收滑鼠）、R4（所有權）、廣告與 ALIGN／ROLL 期間取消或照常拖。L1082（宿主＝影片矩形）、L3499（播放器縮小被夾）、L3515（D1 的 56px 下限）改寫成新語意：下限只在和控制列帶重疊時作用。
  12. 靜態：直播段仍只有一個 closed shadow root；新診斷符合 `live-*` 與禁用字規則；拖曳控制器仍不包在 `g()` 裡。
- 實作：照「設計 A」。`createSubDrag` 加選項（例如 `rel: 'frame'`、`band()`），Prime Video 的呼叫不傳就和現在一樣（`userscript-browser.test.js` 的 Prime Video 拖曳測試不改、照過）。

### 包 6：Prime Video 診斷（D2 a）

- 先寫的失敗測試（`test/userscript-browser.test.js`）：字幕第一次顯示時記一筆 `diag('layer', { action: 'pos-area', cw, ch, pw, ph, vw, vh, lx, ly })`（容器、畫面、視窗的寬高與畫面在容器裡的左上，取整數）；每次掛載只記一次；沒有任何文字欄位。
- 實作：在 `subDrag` 的命中檢查同一個時機（或 `updateLayout` 第一次成功時）記。範圍、夾限、抬升都不改。

### 包 7：版本

- 先把 `userscript-static.test.js`、`userscript-script-gate.test.js`、`userscript-plamo.test.js`、`userscript-image.test.js`、`userscript-live.test.js` 的版本期望改成 `0.15.51`（會失敗），再改 `@version`／`VERSION`。
- 載入器測試（`userscript-browser.test.js`、`userscript-webpage-browser.test.js`）把 `0.15.51` 當「比內建版新」的樣本 → 整批順移一版（`0.15.51→0.15.52`、`0.15.52→0.15.53`…；照 42c620b 的做法）。
- 確認：全文搜 `0.15.50`（只剩說明性註解與歷史測試名稱）、`0.15.5[1-3]`（樣本都已順移）。`imt-lite/package.json` 不動。

### 包 8：README

- 功能表直播那一列「設定頁稱為『快速模式』」改成「設定頁選『PLaMo 3（本機）』」。
- 第 84 行「拖到播放器內任何位置」改成：影片字幕（Prime Video）可拖到播放器內任何位置；直播／影片語音字幕還能拖到播放器外（例如影片下方），全螢幕時自動移到控制列上方。
- 已知限制：語音字幕放在播放器外時，滑鼠移到字幕上 YouTube 會收起控制列；影片捲出視窗時字幕跟著藏起來；語音字幕的字級與句數在設定頁直播分頁調，下次開啟生效。

## 測試方式

- 每包：`cd imt-lite && npm test` 全過（含版本、靜態、i18n 檢查）。
- 真機驗收（專案規定：會改畫面的功能用 Claude in Chrome 在使用者的 Edge 實際操作、逐張看截圖；頁首、正文、頁尾、選單都看；畫面怪就算沒過。回報分開寫「截圖看過的」和「只有程式驗的」）。

### 我看得到的（Edge＋Claude in Chrome）

設定頁（包 1、1b、2）：

1. 直播分頁三種介面語言各截一張：只剩一個「翻譯模型」下拉，選項順序 Opus／Sonnet／Haiku／PLaMo 3（本機）；說明文字完整、沒有截斷或溢出；字級列與「最多顯示幾句」的說明；暫定字幕說明不再出現「快速模式」。
2. 在直播分頁選 PLaMo → 切到「模型」分頁看直播那一列也是 PLaMo；反過來在「模型」分頁選 Sonnet → 直播分頁顯示 Sonnet。存檔狀態列顯示成功。
3. 字級填 49、201 → 紅字並還原；填 120 存檔成功、重新整理還在。
4. （1b）語音辨識合併下拉三語截圖；選 Haas 時注意事項與狀態三行顯示。
5. 頁首、側欄、其他分頁（影片字幕、模型、環境）畫面沒變怪。

YouTube（包 3、5；前提：這台已是外殼 3、YouTube 會自動換新版腳本，否則先重裝）：

6. 沒拖過：字幕位置與大小和 0.15.50 相同（直播與一般影片各截一張，含控制列）。
7. 字級 70 與 150 各開一次：譯文、原文、暫定列都跟著縮放；控制列沒被蓋。
8. 一般版面把字幕拖到影片正下方（標題區）、放開：字幕留在影片下方的頁面上；影片沒暫停、沒全螢幕；頁面其他部分（標題、說明、推薦欄）照常可點。
9. 捲動頁面：字幕跟著影片走；影片捲出視窗時字幕消失、捲回來出現。
10. 劇院模式：字幕在影片下方（劇院模式下方的標題區）；縮放視窗：位置照比例。
11. 全螢幕：字幕移到控制列正上方、沒蓋到進度條；全螢幕中拖到黑邊（若有）；退出全螢幕回到影片下方。
12. 拖到頁首附近：字幕被夾在視窗內、可見；連按兩下回預設位置。
13. 重新整理、重開字幕：位置還在。
14. Console 篩 `live-subpos`：`mode`、`frame` 的數字（確認 YouTube 黑邊在不在影片元素裡），截圖。

前提未驗證：Claude in Chrome 的拖曳是否產生受信任（`isTrusted`）的指標事件（原計畫的未驗證假設 11）。不是的話第 8、11、12 項請使用者親手拖、我截圖看結果。

### 要使用者看的（Twitch、Prime Video：這台的瀏覽器工具進不去）

Twitch（直播）：

1. 沒拖過時字幕和以前一樣；字級設 70／150 有變。
2. 一般版面把字幕拖到播放器下方（頻道資訊那一塊）放開：留在那裡嗎？影片有沒有暫停？聊天室、頻道資訊照常可點嗎？
3. 往下捲頁面：字幕有跟著播放器走、播放器捲走時字幕消失嗎？
4. 劇院模式、全螢幕：字幕有沒有自動回到播放器裡的控制列上方？退出後回到下方嗎？
5. 拖到聊天室上：可以放嗎（預期可以）？連按兩下回到預設位置嗎？
6. 換台、廣告後：字幕位置正常、沒有殘留在頁面上的字幕框。

Prime Video：

1. 請描述 T19「被限制在影片範圍內」是哪一種：拖不到黑邊？還是放開後字幕被往上推（滑鼠一動控制列出現，字幕抬到進度條上方，控制列收起後才回到放的位置）？
2. 播一部有上下或左右黑邊的片，F12 → Console 篩 `pos-area`，把那一行的數字告訴我們（容器、畫面、視窗大小）。
3. 語音字幕沒有用在 Prime Video，字級設定不影響 Prime Video 的雙語字幕（那邊照舊用「影片字幕」分頁的字級）。

### 只有程式驗的

- 儲存範圍與壞值、`pv|` 筆數不受影響、舊腳本讀新值的行為、比例↔像素誤差、控制列帶的分支、事件吞噬細節、監聽在收尾時拿掉、設定驗證與預設值補齊、i18n 鍵完整與沒有用不到的鍵、兩個模型下拉對同一份設定畫出相同結果。

## 不做什麼

- 全螢幕時把字幕放到播放器外（全螢幕沒有播放器外）；全螢幕改掛到 `fullscreenElement`。
- Prime Video 的可停留範圍與掛載位置（這次只加診斷，D2）。
- 字幕高度自動上限（D4 b 才做）；「最多顯示幾句」的範圍（仍是 1–4）。
- 字級即時生效（照舊下次開啟生效）；直播分頁的字級預覽框；譯文、原文分開兩個字級。
- 把 `live.engine` 併進 `models.live`（改儲存格式要動伺服器、腳本與舊設定遷移；UI 對映就夠了）。
- 懸浮球面板或 Tampermonkey 選單加直播模型選擇、加「重設字幕位置」（看得到影片就看得到字幕，連按兩下即可）。
- 觸控拖曳、鍵盤移動字幕。
- `settings.html` 的 `#gs-us-install`、`#us-install`、`us.*`（另一個對話在改）；`imt-lite/package.json`；外殼與標頭其他行。

## 已知不處理與風險

1. **最大風險：page 模式把宿主搬出播放器**。站方的版面（Twitch 內層捲動容器、YouTube 劇院／一般版面切換、單頁換頁、播放器被換掉）可能有沒想到的位置變化路徑，字幕框會短暫和影片錯位（最晚下一次取件約 0.4 秒修正）；若 `html` 或祖先有 `transform`／`filter`，`position:fixed` 會失準（YouTube、Twitch 目前沒有，真機確認）。緩解：模式切換與 `frame` 診斷、真機逐站驗；必要時可把 A 整組延後，先發字級與合併下拉。
2. 字幕層 z-index 2147483640 在頁面上會蓋過 YouTube 頁首、Twitch 聊天室等（使用者自己放的位置）；被推到視窗邊時可能蓋到頁面按鈕，拖開或連按兩下即可。
3. 字幕框在播放器外時，YouTube 會把「滑鼠移到字幕上」當成離開播放器而收起控制列；Twitch 類似。
4. 舊腳本與新腳本混用的過渡期，舊腳本存檔會丟掉新腳本存的「播放器外」直播位置（只丟那一筆，回到預設位置）。
5. 字級下限 14px：小播放器上調小可能看不出差別。
6. 字級與句數都是下次開啟生效；使用者在直播中改了設定看不到變化（說明寫明）。
7. Prime Video 的「被限制」原因未確認；這版不改，靠回報決定。
8. YouTube 影片元素是否包含黑邊、Twitch 播放器外框的實際尺寸、`LIVE_SAFE_BOTTOM_PX`＝56 是否剛好蓋住兩站的控制列，都還是推定，要靠 `frame` 診斷與截圖量。
9. 測試的假 DOM 驗不到真正的 fixed 定位、捲動與全螢幕（知識庫 `pitfalls/verify-on-real-sites-not-own-fixtures`），A 的通過必須以真機截圖為準。

## 需要使用者決定的事

> 主對話裁定：D1＝a（使用者原話就是「拖出影片範圍外」）、D2＝a、D3＝a、D4＝a。D5 這一輪不做（使用者只問翻譯那一組；另外在報告上問）。包 1b 不實作。

- **D1　語音字幕可以拖到哪裡**
  - a）播放器外、視窗內任何位置（影片下方、旁邊、黑邊）；全螢幕時在整個播放器內（含黑邊）；壓到控制列那一條會自動移開。**建議 a**：使用者在 Twitch 試的，Twitch 一般版面沒有黑邊，只放寬到播放器等於沒改善。
  - b）只放寬到播放器範圍（含黑邊），不出播放器：改動小、風險低，但 Twitch 幾乎沒差。
- **D2　Prime Video 這次怎麼處理**
  - a）不改範圍，只加 `pos-area` 診斷，請使用者描述「被限制」是哪一種再決定。**建議 a**：Prime Video 播放器本來就蓋滿視窗、可停留範圍已含黑邊，沒有「播放器外」；最可能的「限制」是放開後被控制列抬升，要先確認。
  - b）把可停留範圍放大到整個 `#dv-web-player`、或宿主改掛播放器根元素：牽動字幕和播放器控制列、透明點擊層的上下關係，沒有實測依據，不建議盲改。
- **D3　字級的形式**
  - a）一個百分比 `live.fontPercent`（50–200，step 10，預設 100），原文、暫定照比例。**建議 a**：和影片字幕的欄位同一種、一列就好。
  - b）譯文、原文各一個百分比（和影片字幕分組一樣）：兩列、多一個鍵。
  - c）和影片字幕共用 `subtitles.*.fontPercent`：不用加鍵，但改一邊會動到 Prime Video。
- **D4　「最多行數」**
  - a）不新增設定，只把「顯示行數」改說法（它數的是句，雙語兩行、暫定另一行），並在說明列出壓低字幕的方法。**建議 a**：句數本來就能設 1–4，加上字級與拖到影片外應該就夠。
  - b）另外加「字幕最高佔影片高 40%，超過丟最舊的句子」（固定值，不做成設定）：會自動吃掉還沒看完的句子。
- **D5　直播分頁的「辨識引擎＋語音辨識模型」也併成一個下拉嗎**
  - a）這次只併翻譯那一組。
  - b）一起併成「語音辨識」一個下拉（包 1b，可單獨拿掉）。**建議 b**：併完翻譯之後，同一頁緊接著就是同樣「引擎＋模型」兩列的結構，使用者的困惑會原樣留著；改動只在設定頁、底層鍵不變。

（不需要決定、已用預設的：「模型」分頁的直播那一列已經是合併下拉，不改；其他分頁沒有「引擎＋模型」分兩列的地方，不用統一；字級下次開啟生效；不做字級預覽。）

## 審查紀錄

- Codex 審計畫（needs-attention，4 條，全部採納）：①預設位置沒經過視窗夾限 → 直播的預設位置也量、超出才夾；②比例存檔範圍 [-1,2]／[-2,1] 放不到影片上方與小播放器的視窗邊 → 改成只擋壞值（絕對值 ≤ 100），位置限制只剩像素夾限；③避開控制列可能把框推出視窗、框比範圍大時沒定義 → 候選位置放不進就不避開、最後一律再夾一次、過高時底邊貼齊；④「改回 Claude 1 分鐘後釋放」與共用模型的實際釋放條件不符 → 改寫說明。
