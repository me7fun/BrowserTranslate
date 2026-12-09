# imt-lite 網頁翻譯修正第二批（腳本 0.15.0）

（Claude 撰寫；依使用者回報 gaahlerijapan.com 的問題，加上在使用者 Edge 實測 gaahleri、nitori-net.jp、allbirds.com、arstechnica.com、kao.com/jp 五站的盤點。使用者設定：僅顯示譯文＋網頁全部區域、目標繁中。）

## 目標

整頁翻譯後：展開的選單會翻、該翻的都翻到、僅譯文模式不露原文（含按鈕）、譯文不黏在一起或塞錯位置、讀屏專用文字不跑出來、深色背景上譯文看得到。

## 問題與根因（行號為 `imt-lite/userscript/translate.user.js` 目前版本）

1. **藏著時不登記、展開後不補翻**（gaahleri `<details>` 大選單、nitori `display:none` 分類選單、allbirds 預載的大選單面板）：`skipOf` 跳過藏著的元素（約 8736）；MutationObserver 只看 childList（約 10009），展開只是改 class／open／style，不會重掃；`onDetailsToggle` 只處理已翻段落。
2. **區塊旁的行內連結／文字被丟掉**（gaahleri 分類列 `<p>…</p><a>New product</a>`、allbirds／ars 頁尾連結與小標）：`collectParas` 約 8826–8832 對「區塊＋行內」混合容器只把 BUTTON 拉出來成段，`<a>`、`<span>` 不收（LI 例外）。
3. **按鈕永遠雙語**：按鈕自己成段時約 9200 回「不藏」；包在段落裡時 `extractPara` 約 8900 記成跳過內容、約 9213 判定不能藏。0.9.7 起是刻意保留，但使用者回報為問題（要求僅譯文模式也不露原文）。
4. **帶圖示或 `::after` 的連結不藏**（gaahleri `.hdt-btn` 的 `::after{content:""}` 只是滑過效果；svg 小圖示）：`hasCssIcon`（約 9286–9291）把空字串 content 當圖示（`markerShown` 有排除空字串）；`hasIconIn` 對 svg 一律不藏。
5. **網站改動容器後，容器被當新段落、譯文雙語重複**（gaahleri「今すぐ注文する」下多一行「立即訂購」）：重掃從最近區塊開始，已翻段落的原文被腳本設成 display:none，重掃時被 `skipOf` 當成藏著跳過，容器只剩按鈕字成新段（實驗已重現）。
6. **同層多個連結／按鈕併成一段塞錯位置**（allbirds 頁首導覽 4 項 `display:block` 併成一串；gaahleri 商品卡按鈕、紅底橫幅、可展開卡片被蓋；kao Cookie 列溢出）：分段只看標籤名，不看實際 display；按鈕 `inline-flex` 內 span 設 block 無效導致黏字。
7. **讀屏專用文字被翻成看得見**（ars「Ars Technica 首頁」、allbirds「關閉」、kao「搜尋／開啟選單」）：`.sr-only`（1px＋clip）`isHiddenEl` 認不出，插入的譯文沒沿用隱藏樣式。
8. **深色字放在深色圖上**（gaahleri 綠／紅橫幅）：`backdropOf` 只看 CSS 背景色，背景是 `<img>`／`<picture>` 時當成白底（推測，需驗）。
9. **導覽字變藍、下拉箭頭消失**（kao，推測）：藏原文時連同圖示容器一起藏；譯文落在 `<a>` 下套到預設連結藍。

## 步驟

1. **展開補翻**：MutationObserver 增加 `attributes`（`attributeFilter: class, style, open, hidden, aria-hidden, aria-expanded`）；對變成可見的子樹（以 `checkVisibility()` 判斷）排入重掃（節流、只掃該子樹）；`<details>` toggle 對新可見的未翻內容也排入重掃。翻譯中狀態要能處理「同一子樹多次觸發」。效能：屬性變動頻繁的網站（輪播）要節流且只在子樹真的從不可見變可見時才掃。
2. **混合容器收行內段**：區塊＋行內混合時，把連續的行內節點（`<a>`、`<span>`、文字）各自群組成段（以區塊子元素為邊界切開），不只 BUTTON。
3. **按鈕僅譯文**：純文字按鈕（按鈕內只有文字與裝飾性元素、沒有輸入元件）在僅譯文模式下也藏原文、譯文放在按鈕內，保留按鈕本身與事件；含圖示的照第 4 步規則。可聚焦元素的 `aria-label` 若原本沒有，不新增。
4. **圖示判斷改量尺寸**：`::before/::after` 只有在 content 非空字串、或有實際寬高（含背景圖）時才算圖示；svg／img 圖示照 `linkBoxKept` 的方式量藏原文前後的連結框，框尺寸不變（或圖示留在原位）就可以藏文字、保留圖示。
5. **重掃不把腳本自己藏的原文當藏著**：`skipOf` 對帶腳本標記（已翻段落的原文、譯文元素）的節點視為「已翻」而非「藏著」；容器重掃時已翻段落整段排除，不能讓剩下的文字併成新段。
6. **分段看實際 display**：同層兄弟若是 block／flex item／grid item（計算後 display 非 inline 系）就各自成段；按鈕內的 block 子元素用空白或換行分隔，不黏字。
7. **讀屏文字**：辨認 visually-hidden（1px 寬高＋clip/clip-path 或 `position:absolute` 搭配 `overflow:hidden` 且尺寸≤1px）→ 不翻（保持原樣），或譯文沿用同樣樣式；選不翻（較安全）。
8. **背景圖底色**：`backdropOf` 往上找祖先時，遇到覆蓋該元素的 `<img>`／`<picture>`／`<video>` 兄弟或 CSS `background-image`，視為「讀不到底色」，改用原文本身的字色當譯文字色（原文字色本來就是網站對該背景配好的）。
9. **藏原文時保留圖示容器與連結色**：只藏帶字的根（0.9.7 規則），若帶字根包含圖示子元素，圖示子元素保留；譯文元素明確繼承原文計算後的 color，不受 `<a>` 預設藍影響（量原文字色寫入）。

## 測試方式

- 假 DOM／jsdom 測試（照現有 userscript-webpage 測試寫法）：每一步至少一個先寫會失敗的測試，涵蓋盤點裡的結構（details 大選單、display:none 面板展開、`<p>+<a>` 混合容器、純文字按鈕、`::after{content:""}`、svg 圖示連結、重掃不重複段、block 兄弟分段、inline-flex 按鈕黏字、sr-only、img 背景底色、kao 式圖示容器）。
- 既有網頁翻譯測試全過（0.9.x 的規則不得退化）；整套 `npm test` 全過。
- 真機（使用者 Edge 截圖）：gaahleri、nitori、allbirds、ars、kao 五站各看頁首、展開選單、正文、按鈕、頁尾；再加維基百科與 CAPCOM 回歸（之前驗過的不退化）。

## 不做什麼

- 不翻 iframe、shadow DOM 內容、圖片內文字。
- 不改雙語模式的版面規則（只修僅譯文模式與共用的分段／補翻）。

## 審查後修訂（與上文衝突時以這段為準）

1. **展開補翻的範圍**：記住「因藏著而略過」的元素清單（WeakSet／弱參照＋節點仍在文件中）；任何屬性變動（含持續可見的控制項 `aria-expanded`、祖先 class）都節流地重新評估這份清單裡的元素是否已可見，可見就排入該子樹重掃。可見性判斷沿用現有的相容處理（不直接用 `checkVisibility()` 預設值；`display:contents` 不能判成不可見、要檢查 visibility）。測試：外部按鈕控制的面板、祖先 class 控制、兩種顯示模式。
2. **重掃的去重**：依「已登記段落所涵蓋的原文節點」判斷重複（不是整個容器排除）；既有段落的文字更新照原本的更新流程；同容器裡真正新增、未登記的文字節點可以成新段。原根因描述更正：觀察器已有 characterData，缺的是屬性觀察。測試：同一容器同時有既有段落的文字更新與新加的未翻文字。
3. **圖示保留的判準**：只替換／隱藏「不含圖示的文字節點範圍」（把文字包進腳本自己的 span 再藏，或只對純文字子節點操作），帶字根若含圖示後代就不能整個 display:none；替換後驗證圖示仍可見、計算寬高非零且未被裁切，控制項可點擊區域（框）不變。`::before/::after` 只有 content 非空字串或有實際尺寸／背景圖才算圖示。
4. **按鈕**：在按鈕內藏原文、加譯文後，按鈕的 `textContent` 會改變；若按鈕原本沒有 `aria-label`／`aria-labelledby`，可及名稱跟著變成譯文（可接受，與畫面一致）；若原本有，保持不動。表單內的 `<button type=submit>` 與 `<input type=submit|button>`：input 不動（值即顯示文字，改了會影響送出）；button 照規則。測試：鍵盤 Enter／Space 觸發、表單 submit 事件照常、還原後 textContent 與原本完全相同。
5. **行內群組的落點**：混合容器裡的行內群組，若群組內含可互動元素（`<a>`、`<button>`），**每個可互動元素各自成段**、譯文放在該元素內（保留各自點擊範圍）；純文字片段才合併成一段、譯文放在片段原位。分段判斷先看父容器的格式化環境（父是 flex／grid 容器 → 每個子項各自成段），再看子元素外部 display（`inline-flex`／`inline-grid` 視為行內）。測試：文字＋兩個連結、inline-flex 控制項、flex 容器內的連結列。
6. **背景色**：保留 `backdropOf` 既有的 CSS background-image 分支；先在 gaahleri 綠／紅橫幅重現並確認是「`<img>` 畫在文字下方」的情況，回退（用原文計算字色）只限：祖先鏈中有定位在文字下方、覆蓋文字框的 `<img>`／`<picture>`／`<video>`，且量不到不透明背景色。字色以 CSS 繼承（不寫死值）優先，必要時才寫入。kao 的連結藍與圖示消失先重現再修；重現不了就記觀察不修。
7. **驗證方式**：除了假 DOM 測試，加一組小型本機測試頁（`imt-lite/test/fixtures/web2/*.html`，用伺服器 /fixtures 或本機檔案在使用者 Edge 開），涵蓋 details、外部控制面板、混合容器、按鈕、圖示連結、sr-only、圖片背景、flex 導覽列、快速開關選單；每頁寫明通過條件（可見文字、圖示尺寸、按鈕行為）。在 Edge 截圖逐頁驗收，再跑五個真網站。

## 計畫審查紀錄
- Claude 撰寫 → Codex plan-review 1 次（needs-attention，8 點）→ 全部採納（修訂 1–7，第 8 點併入修訂 2）。

## 風險

- 屬性觀察可能讓重掃次數暴增（輪播每秒改 class）——以「從不可見變可見」與節流控制，並在測試裡驗輪播不重複翻。
- 按鈕內換字可能影響少數網站依按鈕文字判斷的程式——只換顯示，保留原 DOM 結構與屬性。
