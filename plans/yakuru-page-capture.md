# Yakuru：漫畫閱讀器「翻譯畫面這一頁」（程式 0.16.16／腳本 0.15.70）

來源：使用者決定 A139 a（做「翻譯畫面這一頁」：懸浮球面板或快速鍵把目前畫面上的內容拿去翻、譯圖疊在上面，翻頁後再按一次）。
基底：f7d39e6（0.16.15）。這份計畫只做「拿到圖、送出、蓋回去、翻頁拿掉」；翻譯品質（對話框、直書、擬聲不翻）由圖片翻譯兩段式另案處理，這裡不碰。

## 機制筆記
- 系統與職責：圖片翻譯＝腳本在網頁上找圖 → 交給本機伺服器（伺服器照網址下載、問 Claude、畫譯圖）→ 腳本把譯圖換回或疊回原處，原圖一變就拿掉。
- 症狀所在：漫畫閱讀器的頁面不是「一般網址的 `<img>`」，腳本找不到圖，沒有任何入口可以翻。
- 現況為何如此：`isEligibleImageUrl` 只收 http/https（腳本約 5266）；`findAt`／`scan` 只認 `IMG`、把 `CANVAS` 當遮擋物（約 11842–11866）；伺服器 `validateImageRequest` 只收 `url`（`image.js` 81–94），由伺服器照網址抓。當初只設計「網頁上的一般圖片」。
- 改什麼、牽動誰：伺服器多一條「直接收圖片內容」的交件方式（下載那一段略過，之後的辨識、快取、畫圖管線不變）；腳本的圖片模組多三種來源（canvas、`blob:` 的 `<img>`、`blob:` 的背景圖）與一個不靠游標的入口（快速鍵、選單、面板列）。既有「一般網址的 `<img>`＋游標按鈕」的行為、X 的背景兄弟、Prime Video 排除、同源大框架都不能變。
- 怎麼驗整個系統：伺服器與腳本的自動測試（新舊路徑都跑）＋在 Edge 逐站截圖（見「驗收」）；既有圖片翻譯在一般網站與 X 的回歸。

## Edge 盤點結果（12 站，每站截圖確認閱讀器有顯示漫畫頁）
| 放法 | 網站 | 腳本讀得到像素嗎 |
|---|---|---|
| canvas | heros-web（Comici；可見 2 張、DOM 3–5 張、翻頁會新增 canvas）、comic-walker（web-ace 也開它；整話 canvas 一次建好，沒畫的是空白）、viewer.bookwalker.jp（一張全視窗 canvas 畫左右兩頁，翻頁重畫同一張） | 讀得到 |
| canvas | shonenjumpplus（GigaViewer；canvas 被跨來源圖污染） | 讀不到（SecurityError） |
| `<img>`，`blob:` | comic-fuz、ganganonline、corocoro、mangadex（單一元素換圖）、zebrack、mangaz | 讀得到 |
| CSS 背景，`blob:`，`contain` | comic.pixiv.net（DIV 1275×1308） | 未實測 |
| `<img>`，https、別的網域、沒有 CORS | ac.qq.com（直向長條，DOM 同時 32 張） | 讀不到；既有的網址路徑可能可用（未測） |

沒看到把漫畫頁放在跨來源 iframe 的站。mangaplus 地區被擋沒查成。

## 設計

### A. 伺服器：交件可以直接帶圖片內容
1. `validateImageRequest`（`yakuru/image.js`）：`url` 與 `imageBase64` 二選一（兩個都有或都沒有＝400 `INVALID_REQUEST`）。帶內容時另需 `mediaType`（只收 `image/jpeg`、`image/png`）；`imageBase64` 必須是合法 base64（先用字元集與長度檢查，再用 `Buffer.from(s, 'base64')` 解，解完重新編碼要和原字串相同，擋掉被默默略過的壞字元）、解出來不超過既有的下載上限（3.5 MB，沿用 `image-fetch.js` 的常數，不另立數字）。`targetLang`、`pageOrigin`、`maxBlocks` 照舊。
2. `runImageJob`：帶內容時略過 `fetchImageFn`，直接 `Buffer.from(imageBase64, 'base64')` → 既有的 `parseImageHeader`（格式、單邊、總像素上限）→ 之後完全同一條管線（內容雜湊快取、Claude、render）。內容與宣告的 `mediaType` 不符、解不出標頭＝既有的圖片格式錯誤碼。
3. 進行中工作的去重鍵：帶內容時用 `sha256(內容)` 取代 `sha256(pageOrigin\nurl)`，其餘組成（模型、語言、思考）不變。
4. 請求本文上限：只有 `/translate/image/submit` 放寬到 6 MB（3.5 MB 的圖轉 base64 約 4.7 MB，加上其他欄位）；其他路徑維持 2 MB。`makeTicketHandlers` 多一個可選的 `bodyLimit`，沒給就是原本的預設。
5. 能力旗標：`/api/settings` 的 `meta` 多 `imageContent: true`（照既有能力旗標的寫法）。腳本看到旗標才提供新來源；舊伺服器＝新功能整個不出現，既有行為不變。
6. 紀錄與診斷：不記圖片內容、不記 base64 長度以外的東西；照既有 `image` 事件的欄位，多一個 `src: 'url' | 'content'`。

### B. 腳本：三種新來源
圖片模組的每筆紀錄（`ent`）多 `kind`：`'img'`（既有：一般網址）、`'blob'`（`<img>` 的網址是 `blob:`）、`'canvas'`、`'bg'`（元素的 `background-image` 是單一張 `blob:` 圖）。

**讀像素（共用）**：把來源畫到腳本自己新建的 canvas 再 `toBlob`。絕不對網頁的 canvas 呼叫 `getContext`（會搶走它的繪圖環境）。
- `canvas`：`drawImage(el)`，尺寸＝`el.width × el.height`。
- `blob`：`drawImage(img)`，尺寸＝`naturalWidth × naturalHeight`。
- `bg`：用獨立的 `Image` 載入那個 `blob:` 網址（不放進網頁），`decode()` 成功後照它的自然尺寸畫。
- **一次擷取、同一份畫面**：先把來源整張畫到自己的 canvas（這就是「擷取」），之後的來源簽章與要上傳的編碼都從這一份擷取算出來，不再回頭讀網頁的元素——簽章和送出去的圖保證是同一個畫面。
- 送出前縮到伺服器 render 收得下的範圍（單邊 ≤ 4096、總像素 ≤ 12M；常數與伺服器同值並註明出處），等比例縮。
- 編碼：JPEG 品質 0.92；超過內容上限就降到 0.8 再試一次；仍超過＝提示圖片太大（既有的訊息鍵）。
- 讀不到的三種情況分開：`SecurityError`（被跨來源保護）、取樣是一片同色（還沒畫或 WebGL 畫完即清）、`bg` 的圖載不進來。前兩種在「挑元素」時就判斷（見 C）。

**顯示**：
- `blob`：走既有的 `swapIn`／`applySwap`（換 `src`，被 CSP 擋就退到疊層），還原與「網站換圖」偵測都沿用（比 `currentSrc||src`）。
- `canvas`、`bg`：一律走既有的疊層（`swapCanvas`／`applyCanvas`／`placeOverlay`），不改網頁元素的任何屬性。**裝上譯圖之前再驗一次來源**：`swapCanvas` 的有效性檢查（現在只比 `urlOf(img)`）依 `kind` 分開——`canvas` 當場重新取樣和擷取時的簽章比、`bg` 比計算樣式字串、`blob` 比網址；不一致就不裝、照「原圖換了」處理。譯圖解碼是非同步的，解碼完成後、真正放上去之前再驗一次。`placeOverlay` 需要的自然尺寸：canvas 用 `el.width/height`、`bg` 用載入後的自然尺寸；`object-fit`／`object-position`：canvas 照它自己的計算樣式（canvas 也吃 `object-fit`），`bg` 把 `background-size: contain|cover|100% 100%` 對應成 `contain|cover|fill`、`background-position` 對應成 `object-position`。`bg` 的候選條件收緊到「背景的定位區、繪製區、內容區是同一個方框」才成立：只有一層背景、`no-repeat`、`background-attachment: scroll`、`background-size` 是這三種之一、四邊 padding 與 border 都是 0（這樣 `background-origin`／`background-clip` 取哪個值都一樣）。任何一條不符就不當成候選（不猜位置）。
- `applyCanvas` 的 `snap`（img 屬性快照）對 `canvas`／`bg` 不適用：這兩種不存 `snap`，改存「來源簽章」。

**原圖有沒有變（翻頁就拿掉譯圖）**：
- `blob`：既有的網址比對。
- `bg`：計算樣式的 `background-image` 字串變了。
- `canvas`：沒有任何事件可以聽，只能取樣。來源簽章＝把 canvas 畫成 32×32、取灰階。有疊層或請求進行中時，照既有每格的 `check`，但每 `PAGE_SIG_MS`（500 ms）才取樣一次，和送出當時的簽章比；平均差超過 `PAGE_SIG_TOL` 就當成換頁：進行中的請求作廢、疊層拿掉（原因 `swapped`）。canvas 的 `width/height` 變了也算。沒有任何疊層或請求時不取樣（閒置零成本）。不用 `setTimeout`（靜態測試限制圖片段的 `setTimeout` 數量；用既有的每格檢查加時間差）。
- 既有的全部作廢條件照舊：站內換頁（`pathname+search` 變）、全螢幕切換、站內播放器。

### C. 入口
1. **游標按鈕**：既有的「譯」按鈕多認 `blob:` 的 `<img>`（伺服器有 `imageContent` 才認）。canvas 與背景圖不出游標按鈕（地圖、圖表、遊戲的 canvas 到處都是，會太吵）。
2. **「翻譯畫面這一頁」**（新）：等於把現在畫面上看得到的每一張大圖各按一次「譯」。
   - 挑元素：在視窗裡取一組格點（例如 5×5），每一點用 `elementsFromPoint` 從上往下找，沿用既有 `scan` 的穿透規則（透明的操作層穿過去、不透明的東西擋住），第一個符合的就是候選：合格的一般 `<img>`（走既有的網址路徑）、`blob:` 的 `<img>`、`<canvas>`、`blob:` 背景圖的元素。候選要同時滿足：既有的最小尺寸、在視窗裡看得到的面積 ≥ 視窗面積的 `PAGE_MIN_VIEW`（10%）。照看得到的面積由大到小取前 `PAGE_MAX_ITEMS`（4）個。
   - canvas 候選先取簽章：`SecurityError`＝這一張標成「讀不到」；一片同色＝不算候選。
   - 每個候選建立和游標按鈕相同的紀錄並直接進入「翻譯中」，狀態框、逾時提示、失敗提示、還原方式都沿用。已經是譯圖狀態的那一張：再按一次＝還原（和按鈕的行為一致）；所以「翻譯畫面這一頁」是開關——畫面上有任何一張正在翻或已翻，就全部還原；否則全部開始翻。
   - 讀不到的候選：在那一張上顯示新訊息 `imgPageUnreadable`（三語：「這個網站把畫面保護起來，讀不到內容」），幾秒後收起（沿用既有狀態框的收起方式）。
   - 沒有任何候選：選單與面板觸發時顯示既有的小提示（新訊息 `imgPageNone`：「畫面上沒有找到可以翻的圖」）；快速鍵觸發時不攔、不提示（見下）。
3. **快速鍵 Alt+P**（固定，這一版不做成設定；既有的 Alt+A／I／K／U／W／J／L 都沒用到 P）：最上層與同源大框架都在捕獲階段聽；只認使用者親手按的、不是按住連發、焦點不在輸入框／寫作面板；圖片翻譯關掉或這個網站停用時不動作。找到候選才 `preventDefault` 並執行；沒有候選就放行，什麼都不做。
4. **Tampermonkey 選單項、懸浮球面板列**：晚註冊，照語音字幕通用網站的做法（`whenReady`）。觸發條件：圖片模組在既有的游標移動檢查裡，游標第一次經過「新來源的候選」（canvas／blob 圖／blob 背景，尺寸條件同上）時 `arm()`。沒有這類元素的網頁不多任何選單與面板列。面板列的文字帶「（Alt+P）」。面板在圖片模組之前啟動，改成晚綁定（面板開啟時才向圖片模組要介面）。
5. 框架：同源大框架裡 Alt+P 只處理框架自己的文件；最上層的選單與面板不進框架（這一版不做）。

### D. 設定頁與文字
- 設定頁圖片翻譯的說明（三語 `img.desc` 與用法）：補「漫畫閱讀器按 Alt+P 翻譯畫面上的頁面；這種情況是瀏覽器把畫面內容交給本機伺服器（不是伺服器去下載）」。
- 腳本三語新訊息：`imgPageUnreadable`、`imgPageNone`、選單與面板列的名稱 `menuTranslatePageImage`（「翻譯畫面上的圖」／“Translate images on screen”／「画面の画像を翻訳」）。

### E. 版本
- 腳本 0.15.70、程式 0.16.16；各測試裡的版本樣本順移一版。
- 不新增 `@grant`、不用新的 GM API → 外殼不動（`SHELL_VERSION` 仍是 4）。

## 涉及檔案
- `yakuru/image.js`（驗證、`runImageJob` 內容路徑、去重鍵）、`yakuru/server.js`（`makeTicketHandlers` 的 `bodyLimit`、`meta.imageContent`）、`yakuru/security.js`（只在需要時）。
- `yakuru/userscript/translate.user.js`（圖片模組、`registerMenu`、`openPanel`、三語訊息、版本）。
- `yakuru/settings.html`（三語說明）。
- `yakuru/package.json`。
- 測試：`yakuru/test/image.test.js`、`image-http.test.js`、`userscript-image.test.js`、`userscript-static.test.js`（需要時）、`settings-i18n.test.js`、各檔版本樣本。

## 步驟
1. 伺服器：先寫測試（內容交件成功、二選一、格式／大小／壞 base64、去重、本文上限只放寬這一條、旗標），再實作。
2. 腳本純函式：格點挑元素、簽章與比對、縮放與編碼策略、`bg` 樣式對應——先寫測試。
3. 腳本整合：`ent.kind`、讀像素、顯示、變更偵測、入口、晚註冊；假 DOM 補 `toBlob`／`getImageData`。
4. 設定頁文字、版本、整套測試。
5. Codex 審 diff → 修 → Edge 驗收。

## 測試方式
- 伺服器：新舊交件方式各一組；帶內容的成功案例用真的 PNG／JPEG 位元組（不是假字串），確認解出來的內容與原檔逐位元相同；帶內容的請求不呼叫 `fetchImage`；同一份內容連送兩次只跑一次；4 MB 本文在圖片交件可收、在其他路徑仍 413；舊欄位組合的回應逐位元不變。
- 腳本：
  - 既有 `userscript-image.test.js` 全部照過（一般 `<img>`、X、疊層、框架）。
  - 新：blob 圖出游標按鈕且送的是內容；沒有旗標時不出；Alt+P 挑到 canvas／blob／背景並各送一筆；超過 4 個只取最大的 4 個；被不透明元素擋住的不挑；空白 canvas 不挑；被污染的 canvas 顯示讀不到、不送請求；canvas 簽章變了 → 請求作廢／疊層拿掉；簽章沒變 → 疊層留著；`bg` 的樣式變了 → 拿掉；有 padding 或 border、多層背景、`repeat` 的背景圖不挑；擷取之後、回應回來之前 canvas 被重畫 → 譯圖不裝上去；譯圖解碼期間 canvas 被重畫 → 不裝上去；再按一次 Alt+P → 全部還原；沒有候選時 Alt+P 不 `preventDefault`；選單與面板列在游標經過候選之前不存在、之後存在；閒置（沒有疊層）時不取樣；絕不對網頁 canvas 呼叫 `getContext`（假 DOM 記錄呼叫，斷言為 0）；三語訊息齊全。
- 整套 `node --test` 全過。

## 驗收（Edge，截圖逐張看）
測試伺服器（另開埠、假 Claude 回固定文字框；驗完配回 8787 再停）＋最後用真的圖片翻譯各看一頁：
- canvas：viewer.bookwalker.jp（一張畫兩頁）、comic-walker、heros-web。
- blob 圖：comic-fuz 或 zebrack（游標按鈕與 Alt+P 各一次）。
- 背景圖：comic.pixiv.net。
- 一般網址長條：ac.qq.com（Alt+P 走既有路徑）。
- 讀不到：shonenjumpplus（看提示文字）。
- 每站都看：譯圖位置與大小對齊原頁、翻頁後譯圖消失、再按一次還原、選單與面板列出現的時機。
- 回歸：一般網站的圖（游標「譯」）、X 的圖、沒有任何大圖的網頁按 Alt+P 沒反應、選單沒有多一項。

## 不做什麼
- 讀不到畫面的網站（shonenjumpplus 這類）改用瀏覽器「分享分頁」取得畫面——使用者決定 A158 之後另案。
- 自動翻下一頁、翻頁後自動重翻。
- 全螢幕時顯示譯圖（既有限制：圖片翻譯在全螢幕時全部收掉）。
- 跨來源 iframe、shadow root 裡的頁面；最上層的選單／面板進同源框架。
- canvas 與背景圖的游標按鈕；一般網址（http/https）的背景圖（X 的既有結構除外）。
- 快速鍵做成設定。
- 翻譯品質（兩段式另案）。

## 已知風險
- `GM_xmlhttpRequest` 送數 MB 的本文沒有先例：實作時先用假伺服器量一次 4.7 MB 本文的交件時間，超過既有的交件逾時（10 秒）就把內容上限往下調並記在這裡。
- 號碼牌失效時會整份重送一次（既有行為）。
- canvas 重新編碼的位元組不一定每次相同，內容雜湊快取可能不命中（同一頁還原再翻會重問一次 Claude）。
- 會動的 canvas（動畫、遊戲）按了之後譯圖會馬上被拿掉——符合「內容變了就拿掉」。
- 「翻譯畫面這一頁」挑到的來源是 `pointer-events:none`（命中清單裡沒有原圖）時，疊層的遮擋取樣分不出網站的元素在原圖上面還是後面，那些點一律不算擋、整張畫：網站蓋在這種 canvas 上面的介面（翻頁鈕、工具列）會被譯圖蓋住，還原就恢復。

## 審查紀錄
- Codex plan-review（needs-attention，3 條，全採納）：①`Buffer.from(base64)` 不會解 base64 → 改成帶 `'base64'` 並加嚴格檢查與真圖成功測試 ②canvas 的擷取與裝上譯圖之間缺來源再驗 → 一次擷取同時產生簽章與上傳內容；裝上之前與解碼之後各再驗一次 ③背景圖的定位／裁切區和 `<img>` 的內容區不同 → 候選條件收緊到沒有 padding／border、單層、不重複、不固定。

## Edge 驗收後的修正
- **命中測試找不到的來源**：有些閱讀器（Comici、GigaViewer）把頁面 canvas 和祖先都設成 `pointer-events:none`，`elementsFromPoint` 的清單裡沒有它，格點永遠挑不到。挑候選時除了格點，另外列舉文件裡的 `canvas` 與 `img`（不進 shadow root），照同一組條件篩：最小尺寸、在視窗裡看得到的面積 ≥ `PAGE_MIN_VIEW`、`checkVisibility`（連 visibility、opacity）、來源資格。元素在自己可見中心點的命中清單裡 → 照格點的穿透／遮擋規則；不在清單裡而且計算樣式的 `pointer-events` 是 `none` → 判斷不了遮擋，直接當候選；其他（不在清單裡但會被命中測試）不挑。不為了命中測試改網頁元素的樣式或屬性。
- **疊層的遮擋取樣**：只對「來源本身命中不到」的紀錄（挑候選時就知道 `pointer-events` 是 `none`，記在紀錄上）——某一點的命中清單裡沒有原圖，就分不出哪些元素在它上面，這一點不算擋（不挖洞、不因此藏起整張）。其他紀錄（游標按鈕的 `<img>`、格點命中的來源）的遮擋判斷不變：原圖在那一點被祖先裁掉、別的不透明元素露出來，照舊挖洞或藏。
- **晚註冊的另一個觸發**：游標經過不到這種候選，所以 Alt+P 挑到新來源時 `arm()`；懸浮球面板打開時也挑一次候選（只挑、不讀像素），有新來源就出那一列。
- **「畫面上已翻」只算看得到的**：Alt+P 的開關看「畫面上有沒有在翻或已翻的」；已翻但疊層藏著的（來源被網站藏起來、被另一張 canvas 蓋住——翻頁時換到另一張的閱讀器）不算，按 Alt+P 直接翻看得到的那張，不會先被當成還原。同一個元素換內容（canvas 重畫、blob 圖換網址、背景圖換網址）時紀錄已經收掉，下一次 Alt+P 本來就直接開始翻。
- **伺服器能力旗標記著「不收」時**：使用者動手（Alt+P、選單、面板列、游標第一次經過新來源）仍照「收」挑候選並重讀設定；讀到收就改回、照常翻，仍不收才在圖上提示伺服器太舊。閒置不發請求；游標經過的重讀每頁最多一次。
- **背景圖的位置**：`background-position` 必須是 object-position 解析解得出來的寫法（一、兩個值）才當候選；三、四個值的寫法不收（不猜位置）。
- **canvas 換頁判斷**：除了 32×32 灰階的平均差（`PAGE_SIG_TOL`），差超過 `PAGE_SIG_CELL_TOL`（64）的格子達到 `PAGE_SIG_CELLS`（16）個也算換頁——局部大改（一格分鏡、一個對話框）平均差不大，但會有一塊格子差很多；同一張重畫的誤差是個位數，碰不到。

## 審查與驗收紀錄（收尾）
- Codex 審程式第一輪：整份 approve＋3 條（能力旗標記成不支援後不會恢復、四個值的 background-position 被收、簽章只看平均差）都先重現再修，驗收通過。
- Edge 第一輪（測試伺服器、假的翻譯結果）找到兩條：pointer-events:none 的畫布挑不到；已翻好但譯圖藏著的紀錄被算成「畫面上已翻」。修正後 Codex 第二輪：整份 approve＋1 條（被祖先裁掉的候選佔名額）→ 修；驗收再指出 will-change 的包含塊 → 修；最後指出 container-type 不該算包含塊 → Edge 實測確認後拿掉（這一處在 Codex 次數用完之後，沒有再送審，依據是 Edge 實測）。
- Edge 截圖看過：comic-walker、viewer-trial.bookwalker.jp、heros-web、zebrack、comic.pixiv.net、ac.qq.com（Alt+P、對齊、翻頁後消失、再按還原）；shonenjumpplus 顯示讀不到；懸浮球面板那一列；設定頁繁中文字；一般圖片的游標「譯」；comic-walker 用真的 Claude 翻兩頁。
- 沒看：Tampermonkey 選單（擴充功能的選單截不到）、X、設定頁英日文、全螢幕。
- 觀察：頁面上沒有候選時不攔 Alt+P，網站自己的 Alt+P（例如維基百科的列印）照常觸發。
