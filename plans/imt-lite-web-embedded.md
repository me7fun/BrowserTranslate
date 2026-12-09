# imt-lite 網頁翻譯：補上主文件以外的文字（iframe、open shadow DOM、下拉選項、placeholder）

對象：接手實作的人。前置：`plans/imt-lite-web-redesign.md`（僅譯文原地換字，腳本 0.15.0，分支 `imt-web2`）。

## 為什麼做

真機驗收（GAAHLERI Japan 商品頁）翻完後畫面上還留著原文，使用者不接受「iframe 不做」。那一條是前一版計畫自己寫的範圍限制，不是使用者的決定。實際查到的結構：

| 畫面上沒翻到的 | 結構 | 現況為什麼沒翻 |
|---|---|---|
| 捐款橫幅「Pledged Towards Charity…」 | 跨來源 iframe（`www.pledge.to`） | `startBrowser` 第一行 `window.top !== window.self` 就 return，框架裡整支腳本不啟動 |
| 「Shop でフォロー」按鈕 | open shadow root（`<shop-follow-button>`） | 掃描只走 `childNodes`，不進 `shadowRoot` |
| 下拉選單選項「nonprofits to split donations」 | 主文件的 `<option>` | `WEB_SKIP_FORM` 含 `OPTION`、`SELECT` |
| 輸入框提示字「メールアドレスを入力してください」 | `placeholder` 屬性 | 只處理文字節點 |
| 客服按鈕、Shop Pay 按鈕 | 查不到 open shadow root 也不是看得到的 iframe，推測是 closed shadow root | 讀不到 |

## 做什麼

### 1. `<option>` 文字（最小）
- `OPTION` 從略過清單拿掉，當成一個控制項一段、原地換字（文字節點照現有流程）；`SELECT` 自己不成段，只讓掃描走進去。`<optgroup label>` 不動。
- 不改 `value` 屬性，表單送出的值不變。
- 只在「僅顯示譯文」模式做；雙語模式維持不翻（選項裡插不了譯文元素）。

### 2. `placeholder`
- 僅譯文模式：`<input>`／`<textarea>` 的 `placeholder` 當成一段送翻，回來後改屬性；記憶體存原值（WeakMap：元素→{orig, written}），還原時目前值仍等於我們寫的才放回。
- 不碰 `value`、不碰 `type=password|hidden`、沿用 `looksSensitiveName` 的敏感欄位判斷（名稱敏感的欄位連 placeholder 都不送）。
- 網站自己改 placeholder（屬性觀察）→ 視為新原文重送，規則比照文字節點的「網站改字」。
- 雙語模式：不做。

### 3. open shadow DOM
- 掃描、`extractPara`、可見性判斷遇到有 `shadowRoot`（open）的元素時，把 shadow root 的子節點接在該元素的子節點位置一起走；段落的區塊元素可以在 shadow root 裡。
- 每個走到的 shadow root 掛一個 MutationObserver（同主文件的設定），隨 `halt()` 一起解除；用 WeakSet 避免重複掛。
- 樣式查詢用 `getComputedStyle`（對 shadow 內元素照常可用）；`closest()` 跨不出 shadow root 的地方改用往上走 `parentNode || host` 的小工具。
- closed shadow root 不處理（不 hook `attachShadow`：要在頁面環境改原生函式，風險大、和 Prime Video 的 fetch 包裝同一層級，這次不做）。雙語模式同樣走進 open shadow root（插入譯文元素在 shadow 內沒有我們的樣式表 → 譯文元素改用行內樣式已是現況，確認即可）。

### 4. iframe
- 腳本的 `@match` 本來就涵蓋所有 http／https，Tampermonkey 會注入每個框架；現在是自己在非最上層直接 return。
- 改成：非最上層框架啟動「框架模式」——只啟動網頁翻譯模組的掃描／換字／還原，不啟動懸浮球、快捷鍵、反白、輸入框、寫作、圖片、字幕、設定頁、選單。載入器（自動更新）在框架裡不做更新檢查，只用已存的版本。
- 小於 40×40 的框架、`about:blank`／`srcdoc`（Tampermonkey 不注入）不處理；同來源且腳本沒被注入的 `about:blank` 框架由上層直接走進 `contentDocument` 掃（和 shadow root 同一套「接進來走」的做法）。
- **上層通知框架開始／還原**：用 GM 儲存當信號，不用 `postMessage`（頁面可以偽造 postMessage 叫框架送翻，白耗使用者的 Claude 額度）。上層開始／還原時 `GM_setValue('webFrameSig', { origin: <上層 origin>, on, mode, ts })`；框架每秒 `GM_getValue` 一次（或加 `@grant GM_addValueChangeListener`），`location.ancestorOrigins` 的最上層 origin 相符、`ts` 在 10 分鐘內才跟著做。已知代價：同一個網站開兩個分頁，另一個分頁的框架也會跟著翻（只影響框架，不影響該分頁主文件）。
- 框架自己向本機伺服器送翻（`GM_xmlhttpRequest` 在框架裡可用），沿用同一份通行碼與設定；每個框架有自己的佇列，上層不代送。
- 「連續翻譯」「總是自動翻譯」只看上層的判斷，框架不自己判斷。

## 不做什麼
- closed shadow root、`<canvas>`、圖片內文字（圖片翻譯是另一個功能）。
- 框架裡的懸浮球與其他功能。
- 雙語模式的 option／placeholder。

## 順序與驗收
1. option → 2. placeholder → 3. open shadow → 4. iframe；每步補假 DOM 測試，整套 `node --test test/*.test.js` 全過。
2. 真機（使用者 Edge、截圖）：GAAHLERI Japan 商品頁——捐款橫幅、Shop でフォロー、下拉選項、頁尾訂閱輸入框提示字都變成中文；「顯示原文」後全部回到原文；表單（訂閱、加入購物車數量）照常可用。再回頭看 Ars Technica、維基百科沒有退步。
3. 腳本版本 0.15.0 不變（還沒發佈）。

## 風險
- 框架模式多跑一份腳本：每個廣告框架都會啟動載入器。要確認框架模式在收到信號前不掃描、不連線、不掛觀察器，只留一個輪詢。
- shadow root 內的樣式隔離讓可見性／版面判斷和主文件不一致。
- placeholder 改屬性會觸發網站自己的屬性觀察（表單框架），拉鋸時比照文字節點的 3 次上限放棄。

## 審查後修訂（與上文衝突時以這段為準）

1. **option 的送出值**：沒有 `value` 屬性的 `<option>`，送出值就是它的文字，換字會改到表單送出值。做法：換字前先 `setAttribute('value', 原文)` 釘住，還原時移除這個屬性（原本就有 `value` 的不動）。測試：翻譯前、翻譯後、還原後的 `select.value` 與 `FormData` 三者相同。
2. **框架信號改成每個分頁一個工作階段**（原本的單一 `webFrameSig` 會被別的分頁蓋掉、指令遺失）：
   - 上層啟動時產生隨機 `sid`。狀態存 GM 儲存 `webFrameSess:<sid>` ＝ `{ origin, on, mode, seq, ts }`，只有上層的腳本寫得到。
   - `sid` 只是位址，用 `postMessage` 交給框架：框架啟動時向 `window.top` 發 `frame-hello`，上層回 `sid` 給 `event.source`；上層開始翻譯時也主動發給現有框架。偽造的 `postMessage` 只能給框架一個假 `sid`，查不到 `on:true` 的紀錄就不會動；框架另外核對紀錄的 `origin` 等於 `location.ancestorOrigins` 的最上層。
   - 框架每秒讀自己 `sid` 的紀錄，`seq` 變了才動作（開始／切換顯示方式／還原）。
3. **存活與晚到的框架**：上層翻譯期間每 30 秒更新 `ts`；框架看到 `ts` 超過 2 分鐘沒更新（上層分頁關閉或換頁）→ 還原並停止。上層還原、`halt()`、`pagehide` 時寫 `on:false`，`pagehide` 另外刪掉紀錄；啟動時順手清掉超過 1 天的舊紀錄。晚載入的框架走 `frame-hello` 拿 `sid`，讀到 `on:true` 就直接開始，不受時間限制。
4. **shadow root 裡的雙語樣式**：譯文元素的基本樣式（`display:block`、`margin-top`、`opacity`、`line-height`）來自文件的樣式表，進不了 shadow root。第一次在某個 shadow root 插入譯文元素時，在該 root 裡放一份 `WEB_PAGE_CSS` 的 `<style>`（標記成自己的、掃描時略過），還原時移除。測試：shadow root 內的區塊段落與行內段落各一。
5. **整頁的用量上限**：一個工作階段最多 6 個框架（依 `frame-hello` 先後、寬高都 ≥ 40px 才給 `sid`）；框架模式同時只送 1 批、每個框架的字數預算 2 萬字，超過就停在已翻的部分。框架把狀態（暫停、錯誤代碼，不含內文）寫到 `webFrameStat:<sid>:<框架序號>`，上層輪詢後用現有的懸浮球錯誤提示顯示「部分內嵌區塊沒翻完」。測試：一頁 8 個框架只啟動 6 個、每個框架同時最多 1 個請求、上層還原後全部停止。

## 計畫審查紀錄
- Claude 撰寫 → Codex plan-review 1 次（needs-attention，5 點）→ 全部採納（修訂 1–5）。

## 實作紀錄（第 1–3 項，腳本 0.15.2；第 4 項 iframe 還沒做）

做法和上文不同的地方：
- **shadow DOM 照「畫面上的樹」走，不是把 shadow root 的子節點和宿主的子節點接在一起**：有 open shadow root 的元素只走 shadow root 的子節點，宿主自己的子節點從 `<slot>`（`assignedNodes()`）走到；往上找祖先用 `assignedSlot` → 宿主 → `parentNode`（`kidsOf`／`upOf`）。原因：字放在宿主子節點、經 slot 畫出來的元件很常見，只接 shadow root 會漏翻原本翻得到的字；沒放進 slot 的子節點畫不出來，不該送。
- **晚升級的自訂元素**：掃到時還沒有 shadow root 的自訂元素（標籤名含 `-`）記下來（最多 300 個），之後頁面有變動、或使用者移過去／Tab 到時再看一次，有了 open shadow root 就補掃。`attachShadow` 本身沒有任何通知，也不 hook。
- **選項的可視範圍**：收合的下拉選單裡，選項沒有版面框、觀察不到 → 改觀察 `<select>`，它進入範圍時整個選單的選項一起排隊。
- **標了 `hidden` 的選項照翻**（「請選擇」那種預設項選中時照樣顯示在收合的選單上）；選項看不看得到只看它的 `<select>`。
- **選項的 value 釘子**：網站之後自己改了選項的字 → 先拿掉釘子、照新的字重翻時再釘新的值（送出值跟著網站走）。
- **提示字的拉鋸**：同一個欄位 10 秒內被網站改第 3 次就放棄（不分「寫回原文」或「換成新的字」），避免打字機式輪播的提示字每換一個字送一次。放棄後留網站的值。
- **提示字的 input 類型**：除了 `password`、`hidden`，沒有文字框的類型（checkbox、radio、file、submit、button、reset、image、range、color、日期時間類）也不收；`autocomplete` 是密碼／信用卡／一次性驗證碼的也不收。
- **提示字的紀錄**照計畫用 WeakMap，所以沒有「掃漏網之魚」那一步；還原靠段落表逐段放回（每個丟段落的路徑都會先放回）。
- **切換顯示方式**：切到雙語時選項與提示字的段落直接丟掉（字、value、placeholder 放回）；切到僅譯文時整頁重掃一次把它們收進來。
- **slot 指派（0.15.3，Codex 審查後補）**：雙語譯文插成宿主子節點（原文的兄弟）時帶上原文的 `slot` 名字，才會進同一個 slot。指派之後變了（子節點的 `slot` 屬性、`<slot>` 的 `name` 屬性、每個觀察中的 shadow root 上的 `slotchange`）→ 核對那個宿主的子節點：放不進任何 slot 的，底下的段落作廢（譯文拿掉）；新放進來或換了 slot 的重掃（換 slot 的先作廢再重掃，對照表有就直接套、不重送）；原本待的 slot 所在的容器重新分段。宿主底下沒放進 slot 的子節點，之後有新增內容也不掃。來源全部被拿掉、slot 空了（0.15.5）：記下那個 slot（`slotchange` 的對象、被拿掉的來源原本待的 slot），等一輪變動處理把作廢段落的譯文元素清掉之後再看，真的空了就重掃它自己的預設內容。

已知限制：
- closed shadow root 不處理；shadow root 裡的 `<main>` 不會被當成主要內容範圍（仍以主文件的 `<main>` 為準）。
- 段落是 `<slot>` 自己、又在 flex／grid 容器裡時，雙語譯文接在 slot 後面（不是 slot 裡面）。
- 雙語模式下才切到僅譯文的頁面，含下拉選單的容器分段和一開始就用僅譯文不同（原本的整段留著，選單旁的文字不會重複翻）。
- 選項很多的選單（國家清單）每個選項各一筆，沒有另外設上限，只受每頁用量上限管。
- 有 `label` 屬性的 `<option>` 畫面顯示的是 `label`，不是它的文字；`label` 屬性不翻。

## 實作紀錄（第 4 項 iframe，腳本 0.15.6）

做法（和上文、修訂 2、3、5 不同或補充的地方）：
- **框架平常完全不動**：框架裡的載入器只向最上層發一則 `frame-hello`、聽最上層的回覆，不讀設定、不連線、不掛觀察器、不輪詢、也不決定跑哪一版（不驗覆蓋版簽章）。最上層「正在翻譯」才回 `frame-sid`；框架收到後先核對 GM 儲存裡那筆紀錄（`on`、來源＝訊息的 origin＝`ancestorOrigins` 的最上層、`ts` 在 2 分鐘內）才啟動內層。啟動後每秒讀紀錄；最上層還原／停下／過期 → 框架還原並停止輪詢，回到只聽訊息。最上層再開始翻譯時對所有框架（含框架裡的框架，最多 60 個、3 層）發 `frame-ping`，框架重新打招呼。
- **沒有框架的網頁不產生 sid、不寫任何框架紀錄**：有合格的框架打招呼、而且這一頁正在翻，才產生 sid 並寫紀錄。
- **紀錄**：`webFrameSess:<sid>`＝`{ origin, on, mode, seq, ts }`（JSON 字串，最上層寫；每 5 秒看一次、滿 30 秒更新 `ts`）。`webFrameStat:<sid>:<序號>`＝`{ id, st, code, used, ts }`（框架寫；`st`＝on｜paused｜halted｜error｜off）。另有一筆索引 `webFrameIdx`（`[{ sid, ts }]`）：沒有「列出所有鍵」的權限，清舊紀錄靠它。
- **沒有新增 `@grant`**：沒有刪除權限 → 清掉＝寫成空字串（`pagehide` 清自己的紀錄與 6 個狀態；開新工作階段時清超過 1 天的）；沒有變動通知權限 → 輪詢。空字串的鍵會留在儲存裡（每個有框架、翻譯過的分頁最多 7 個）。
- **上限**：最上層給 sid 的對象最多 6 個（依打招呼先後；框架視窗關了就讓出序號）。寬高 ≥ 40px 三處都量：框架打招呼前量自己的視窗、最上層量直接子框架的 `<iframe>` 元素、框架佔序號前再量一次。
- **序號要「佔」**：框架開始前在狀態裡寫上自己的隨機值，每秒核對；被別的框架寫掉就自己停。所以即使網頁把 sid 轉給更多框架，同一個工作階段同時在翻的框架也不超過 6 個。
- **字數預算算在序號上**：每個序號每一輪（最上層每次開始翻譯）累計 2 萬字，新佔用者接著前一個的累計（框架自己換頁、別的框架接手都算在一起）；一輪最多 12 萬字。最上層開始新的一輪時清掉 6 個狀態，框架看到自己的狀態被清就還原、重新佔位、重讀設定再開始。
- **顯示方式**以紀錄的 `mode` 為準（蓋過框架自己讀到的設定）；`mode` 換了框架就地切換。
- **最上層的提示**：任何序號回報 paused／halted／error，懸浮球提示一次「部分內嵌區塊沒翻完」（每一輪一次）。
- **框架模式**：`startBrowser` 在非最上層只啟動網頁翻譯；沒有懸浮球、快捷鍵、選單、自動翻譯、連續翻譯清單（框架的 origin 不會被寫進去）、反白、輸入框、寫作、圖片、字幕、設定頁。同時只送 1 批。框架裡站內換頁照最上層的工作階段接著翻。
- **安全**：訊息只有類型、sid、序號（`frameMsg`）。框架只認最上層視窗送來的訊息；最上層只回「`.top` 是自己」的視窗、而且只送到它打招呼時的來源。通行碼只在各自的腳本讀 GM 儲存，不經訊息。網頁偽造訊息最多讓框架去讀一筆不存在（或來源不符）的紀錄，什麼都不會發生。

已知限制：
- 安裝在 Tampermonkey 的那一份（外層載入器）要更新到這一版框架才會動；舊外層在框架裡直接結束，自動更新換不了外層。
- `about:blank`／`srcdoc` 框架（Tampermonkey 不注入）不處理；上文「最上層直接走進同來源 `contentDocument`」沒有做。
- 6 個名額依打招呼先後，廣告框架可能排在內容框架前面。
- 最上層 `halt()`（通行碼錯、伺服器停了）時框架會還原成原文，最上層已翻的部分留著（照修訂 3）。
- 框架拿到的 sid 它裡面的網頁程式也看得到（收得到同一則訊息）；sid 不是祕密，但同來源的惡意網頁可以把它轉給別的框架——受「佔序號」與每輪字數上限限制。
- 最上層的網站在設定裡被停用時不收招呼；框架自己的網站在停用清單裡不影響（只看最上層）。
- 沙箱裡的 `window`／`window.top` 和事件的 `source` 是不是同一個物件，Tampermonkey 各模式可能不同；程式兩種（`window.top`、`unsafeWindow.top`）都比，但沒有在真機驗過。
