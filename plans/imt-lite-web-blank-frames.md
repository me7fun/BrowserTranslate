# imt-lite 網頁翻譯：沒有網址的同源內嵌框架（about:blank／srcdoc）

## 一、問題

類型表「內嵌框架」未解 (a)：GAAHLERI 商品頁的客服面板是 `<iframe>`，沒有 `src`（`about:blank`），內容由主頁面的程式寫進去。
油猴不會對這種框架注入腳本，現行的「框架自己跑一份腳本＋跟最上層握手」走不到，面板整塊不翻。

這是一整類：聊天／客服面板、同意視窗、留言外掛、所見即所得編輯器的預覽、`srcdoc` 嵌入的片段，都常用沒有網址的同源框架。

## 二、做法：把框架裡的文件當成主頁面的另一個根來掃

比照現有的 open shadow root 支援（`openRoot`／`kidsOf`／`upOf`／`watchRoot`／`rootOf`／`styleRoot`）——框架文件和 shadow root 對腳本來說是同一回事：
「另一棵樹，但畫面上接在某個元素底下，主文件的查詢進不去」。

### 1. 哪些框架算

`frameDocOf(el)` 回傳框架文件或 `null`，全部成立才算：

- `el` 是 `IFRAME`，`el.contentDocument` 讀得到（讀取丟例外或回 `null`＝不同源 → 不碰）。
- 框架視窗的網址是 `about:blank` 或 `about:srcdoc`（`contentWindow.location.href` 開頭是 `about:`）。
  有 `http(s)` 網址的同源框架油猴會注入、走現行握手——不能兩邊都翻，所以排除。`blob:`、`data:` 首版不收。
- 文件已載入（`readyState !== 'loading'`）且有 `body`。
- 框架元素的尺寸過 `frameSizeOk`（沿用握手那邊的最小寬高），且不是隱藏的。1×1 追蹤框架、收起來的廣告框架不收。
- 同一頁最多 `WEB_BLANK_FRAME_MAX = 8` 份（超過的不掃；`web-scan` 診斷記 `bf` 數）。
- 只收一層：框架文件裡再有 `about:blank` 框架不往下走（首版）。

### 2. 走訪

- `WEB_SKIP_MEDIA` 仍含 `IFRAME`；在略過之前先問 `frameDocOf`，有就把它當成「子節點是 `[frameDoc.body]` 的元素」。
- `kidsOf(IFRAME)` → `[frameDoc.body]`，順手 `watchFrameDoc(el, frameDoc)`。
- `upOf(n)`：`n` 是框架文件的 `<html>`（`parentNode.nodeType === 9` 且不是主文件）→ 回 `defaultView.frameElement`。
  這樣「往上找祖先」（連結、區段、隱藏判斷、`isWithin`）自然穿過框架邊界。
- `rootOf(n)`：除了 shadow root，也回傳「不是主文件的那份文件」。`styleRoot` 對文件型的根把 `<style>` 放進它的 `head`（沒有就 `documentElement`）。
  `sweepPage` 走 `rootStyles` 時對文件一樣 `querySelectorAll('[data-imt-tr]')`，不用另外寫。

### 3. 變動與重新載入

- `watchFrameDoc`：同一個 `MutationObserver` 多 `observe(frameDoc.body, …同主文件設定)`；記進 `seenRoots`、`rootCount`。
- 框架元素聽 `load`：文件被換掉（`document.open()`、改 `src`、改 `srcdoc`）→ 舊文件裡的段落全部 `dropPara`、`rootStyles` 那筆刪掉、
  對框架元素排一次重掃。重掃時若已不符合 `frameDocOf`（變成有網址）→ 不再當根。
- 主文件的 `onMutations` 看到新加進來的 `IFRAME`：框架文件通常晚一步才有內容 → 放進 `lateFrames`（上限同 `WEB_BLANK_FRAME_MAX`），
  跟 `lateHosts` 同一個計時器之後再看一次；`load` 事件也會觸發。

### 4. 跨文件要改的地方（逐項）

| 項目 | 現況 | 改法 |
|---|---|---|
| 建節點 | `doc.createElement`／`doc.createTextNode`（網頁翻譯段約 10 處） | 新增 `docOf(ref)`＝`ref.ownerDocument || doc`，插在框架裡的節點用那份文件建 |
| 計算樣式 | 直接呼叫主視窗的 `getComputedStyle`（3 處包裝函式） | 包裝函式改用 `el.ownerDocument.defaultView.getComputedStyle`，拿不到再退回主視窗的 |
| 段落還活著 | `paraAlive` 只看 `isConnected` | 框架被拿掉後裡面的節點對「已丟棄的文件」仍是 connected → 多一條：所在文件不是主文件時，`frameElement` 要連著、且 `frameElement.contentDocument` 還是同一份 |
| `owned` 清理（`!n.isConnected`） | 同上 | 用同一個 `alive(node)` 判斷 |
| 可視範圍觀察 | 主文件一個 `IntersectionObserver` | 階段 0 先量：主視窗的觀察器能不能觀察同源框架文件裡的元素（規格允許，隱含 root 是最上層視窗）。不行 → 每份框架文件用它自己視窗的建構子開一個，`halt`／還原時一起 `disconnect` |
| 座標 | `getBoundingClientRect`（10822、10827：譯文放哪一側的比較）兩個元素在同一份文件裡比 → 不受影響；`viewH()` 用主視窗高 | 只有「跟視窗比」的地方要加框架位移；盤點後列在實作說明，沒有就不改 |
| `n !== doc.body` 的往上迴圈 | 走到主文件 body 停 | 經 `upOf` 穿過框架後照樣走到主文件 body 才停；框架文件的 body 只是路上一個普通元素（`inCtlUp` 等不用改）；`isHiddenEl` 要能處理框架文件的 `<html>`／`<body>` |
| 範圍「主要內容」 | `findMain(body)` | 不改：框架元素在主要內容裡才會被走到 |
| 選項、提示字、片段、標記、補翻 | 以節點為單位 | 不改（都透過 `kidsOf`／`upOf`） |

`instanceof Element` 之類跨 realm 會錯的寫法，網頁翻譯段目前沒有（已 grep），實作時不新增。

### 5. 會話與名額

框架文件算最上層那一頁的一部分：不握手、不占框架名額（`frameGrant` 的上限）、不另開佇列。送出的批次、快取鍵、同時上限全部照主文件。
已握手的子框架（有網址的同源／跨源）自己那份腳本也套用同一套——它底下的 `about:blank` 框架由它掃。

### 6. 不做

- 跨源框架、`blob:`／`data:` 框架。
- 框架裡的選取翻譯、輸入框翻譯、圖片翻譯（那些功能綁主文件的事件；另案）。
- 多層巢狀。

## 三、安全

- 同源 `about:blank`／`srcdoc` 框架的內容是主頁面自己寫的，和主文件同一個信任層級；送出去的文字、寫回的方式和主文件完全一樣（只寫 `nodeValue`、插自己的譯文元素、不執行內容）。
- 讀 `contentDocument`／`location` 一律包 `try`，丟例外就當不是。
- `sandbox` 屬性沒有 `allow-same-origin` 的框架：`contentDocument` 讀不到，自然排除。
- 數量上限＋尺寸門檻擋掉廣告程式大量開的空白框架，避免多花額度。

## 四、階段

**階段 0（真機探針，不改腳本）**：在 GAAHLERI 商品頁用 console 量三件事——
(a) 客服面板框架的 `location.href`、尺寸、`readyState`、內容是不是在 `load` 之後才寫入；
(b) 主視窗的 `IntersectionObserver` 觀察框架文件裡的元素會不會回報；
(c) 油猴確實沒在裡面跑（框架視窗沒有腳本的標記）。結果補在本檔末尾，必要時改第二節。

**階段 1（腳本）**：第二節全部；單一 commit，版本號跟當時的最新版接著排（跟行內重排、同伴的改動協調）。
測試（jsdom 的 `about:blank` 框架可用）：

1. 框架內容被翻、譯文元素建在框架文件裡、雙語樣式放進框架文件的 `head`。
2. 還原：框架裡的譯文與樣式都清掉、換過的字放回原文。
3. 有 `http` 網址的同源框架不被當根（留給握手）。
4. 讀 `contentDocument` 丟例外的框架被跳過、不影響主文件。
5. 太小／隱藏的框架不收；超過 `WEB_BLANK_FRAME_MAX` 的不收。
6. 框架 `load`（文件換新）→ 舊段落丟掉、新內容被翻。
7. 框架元素被移除 → 段落作廢、不再寫入、`owned` 清掉。
8. 框架裡內容變動（新增訊息）→ 新段落被翻。
9. 「僅譯文」模式在框架裡原地換字與還原。
10. 範圍「主要內容」且框架在主要內容外 → 不翻。

**階段 2（真機，Edge）**：GAAHLERI 客服面板（開面板 → 看有翻、版面沒壞、輸入框能打字、顯示原文還原乾淨）；
再找一頁 `srcdoc` 或其他站的空白框架當第二個代表頁；類型表其他類各看一頁代表頁確認沒退步。截圖逐張看。

## 五、風險

- 聊天面板內容一直變（打字中指示、輪播提示）→ 靠現有的拉鋸上限（`fightTick`／`writeBack`）；真機要看有沒有閃。
- 面板框架可能很窄，雙語模式譯文把版面撐高 → 真機看；不行就在框架根套用和「窄欄」相同的規則。
- 某些編輯器用空白框架當編輯區（`designMode`／`contenteditable` 的 body）→ 現有的「可編輯區不翻」規則要確認對框架文件的 body 也成立（測試補一條）。

## 六、階段 0 結果（真機，GAAHLERI 商品頁，腳本 0.15.17）

量到的：

- 客服面板＝`#helpdesk-channel-iframe`：沒有 `src`、`about:blank`、同源讀得到、372×602、`readyState` 是 `complete`，
  內容由主頁面程式後來寫入（裡面有 2 個 `<script>`、3 份樣式）。點右下角按鈕之後才出現在 DOM 裡。
  裡面沒有腳本的任何標記（油猴確實沒注入）；截圖看面板仍是日文。沒有巢狀框架、沒有 shadow root、首屏沒有輸入框。
- 主視窗的 `IntersectionObserver` 觀察框架文件裡的元素：**會回報**（`isIntersecting` 正確、`rootBounds` 是最上層視窗）。
  → 第二節 4 的「可視範圍觀察」用現有那一個觀察器就好，不用每份文件各開一個。
- 主視窗的 `MutationObserver` 觀察框架文件的 `body`：會回報。主視窗的 `getComputedStyle` 對框架裡的元素：可用。
- 框架裡的元素 `instanceof Element`（主視窗的建構子）是 `false` → 確認不能用 `instanceof`（現行程式沒有用）。
- 同頁的點數面板 `#bon-app-iframe`：沒開之前是空的 `about:blank`（0 個子節點、隱藏），點開後變成別網域網址
  （`storefront.bonloyalty.com`），走現行握手、**有翻**（截圖看過）。→ `frameDocOf` 的「之後變成有網址就不再當根」這條有實例；
  空的空白框架掃了也沒東西，不花額度。

對計畫的修正：

1. 「可視範圍觀察」那列改成：沿用主文件的觀察器（已量測可用）；每份文件各開一個的退路刪掉。
2. 框架是點了按鈕才插進 DOM、內容再晚一點才寫入 → 第二節 3 的 `lateFrames`＋`load` 兩條路都要有；
   另外 `watchFrameDoc` 掛上去之後內容才寫入的情形靠變動觀察接住（測試第 8 條涵蓋）。
3. 階段 2 的代表頁：客服面板首屏（「Hi／お問い合わせ…／チャットでお問…」那幾段）要翻、按鈕能按、關掉再開還是翻好的。
