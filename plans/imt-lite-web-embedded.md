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
