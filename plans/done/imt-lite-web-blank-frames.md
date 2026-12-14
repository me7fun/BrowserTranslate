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

## 七、Codex 審計畫第 1 輪（needs-attention，2 high＋1 medium；全部採納，和前文不一致時以本段為準）

### 1. 文件被重寫、body 被換掉都要接得住（high）

前文第二節 3 把 `document.open()` 當成「文件被換掉」，並且只觀察 `body`、把文件記進 `seenRoots`——不對：`document.open()` 重用同一個 Document 物件、只把裡面的內容清掉重寫；直接換掉 `body` 也不會有框架的 `load` 事件。只觀察舊 `body` 的話，重寫之後觀察器掛在已經不在文件裡的舊 `body` 上，而 `seenRoots` 又擋住重新掛上。改成：

- 每個收進來的框架記一筆 `frameDocs.get(框架元素) = { doc, body }`（不用 `seenRoots` 記文件）。
- **觀察器掛在 Document 節點本身**（`mo.observe(frameDoc, { childList, subtree, characterData, attributes… })`），不是掛在 `body`：`<html>`／`<body>` 被換掉時，變動紀錄的目標是 Document 或 `<html>`，照樣收得到。
- 三個地方都比對「現在的 `框架.contentDocument` 與它的 `body`」和記下來的是不是同一個：(a) 收到目標是框架文件的 Document／`<html>` 的子節點變動時；(b) 每次走訪到這個框架（`kidsOf`）時；(c) 框架的 `load` 事件。
- 不一樣（文件換了、或文件沒換但 `body` 換了）→ 舊 `body` 底下的段落全部作廢（`dropPara`、清掉它們在 `owned` 的紀錄、`rootStyles` 那筆刪掉）、Document 換了就對新 Document 重新掛觀察、更新記錄、對框架元素排一次重掃。
- 測試：`document.open()`／`write()`／`close()` 重寫後新內容被翻、**之後再加一段內容也被翻**（確認觀察還在）；直接 `documentElement.replaceChild(新 body, 舊 body)` 同樣兩步；重寫後舊段落不再收到寫入。

### 2. `designMode` 的文件不翻（high）

現有的「可編輯區不翻」（`skipOf`）只看 `contenteditable` 屬性和 `textbox`／`combobox` 角色，**沒有檢查 `designMode`**。用空白框架當編輯區的所見即所得編輯器常常是 `designMode = 'on'`、沒有 `contenteditable` 屬性——照前文會被走訪、把使用者的草稿送出去翻，還改掉編輯器內容。改成明確的要求：

- `frameDocOf`：文件 `designMode === 'on'`、或 `body.isContentEditable` 為真 → 不收。
- `skipOf` 加一條通用規則：元素所在文件的 `designMode === 'on'` → 略過（主文件也適用）。
- **寫入前再查一次**：譯文回來要寫入時，段落所在文件已變成 `designMode === 'on'`（或 `body` 變成可編輯）→ 不寫、段落作廢（編輯器常在載入後才打開編輯模式）。
- 測試（兩種各一條）：`designMode` 的框架、`contenteditable` 的 `body` 的框架——裡面的字沒有出現在送出的請求裡、內容沒有被改；翻譯途中才切成 `designMode` → 結果不寫入。

### 3. 一開始就在、但藏著的框架，顯示出來時要重新發現（medium）

前文的 `lateFrames` 只收「後來才加進 DOM 的框架」。翻譯開始時已經在頁面上、但藏著（或太小）的框架，之後顯示出來既不會有插入、也不會再有 `load`；而且 `skipOf` 對 `IFRAME` 在隱藏判斷之前就回 `media`，不會進現有的 `hiddenSeen`。改成：

- 候選名單 `frameCands`（上限同 `WEB_BLANK_FRAME_MAX` 的 2 倍）：**初次走訪與變動處理都會登記**——只要是同源、`about:` 網址的框架，在做尺寸／可見判斷**之前**就登記；因為太小或藏著而沒收的留在名單裡。
- 重試時機：現有的「顯示出來」訊號（`WEB_REVEAL_ATTRS` 的屬性變動，沿用處理 `hiddenSeen` 的那一段）、視窗 `resize`、框架的 `load`；加上和 `lateHosts` 共用的計時器補一次。重試時符合條件就收進來並掃描。
- 清理：框架離開文件、`halt`、還原時從名單移除並解除它的 `load` 監聽。
- 測試：翻譯開始時框架已載入但 `display:none` → 之後只改樣式讓它顯示（沒有插入、沒有 `load`）→ 裡面的內容被翻。

### 4. 順帶修正

- 第二節 4 表格「可視範圍觀察」那列：以第六節的量測為準，沿用主文件的觀察器。

## 八、Codex 審計畫第 2 輪（needs-attention，0 high、2 medium；全部採納，不再送審）

1. **只換 `body` 時，放在 `head` 的譯文樣式還在，不能把紀錄丟掉**。第七節 1 寫「`rootStyles` 那筆刪掉」只適用於**文件換了**。文件沒換、只換 `body` 時：紀錄的樣式元素還接在這份文件上（`isConnected` 而且 `ownerDocument` 是這份文件）→ 留著紀錄、不重放；已經不在了才刪紀錄。`styleRoot` 對文件型的根，判斷「還在不在」也用這個條件（現行對 shadow root 用的是「樣式的 `parentNode` 就是 root」，文件的樣式在 `head` 裡，不能照搬）。
   測試：連續換兩次 `body` 之後還原 → 框架文件裡沒有任何譯文樣式殘留、也沒有重複的。
2. **候選名單滿了也要找得到該翻的框架**。頁面上若有十幾個長期藏著的追蹤／廣告空白框架，會先把候選名單占滿，之後才出現的客服面板登記不進去、顯示時就不會重試。改成不靠名單容量：
   - 收到「顯示出來」訊號或視窗 `resize` 時，除了重試名單裡的，另外對主文件做一次**有上限的重掃**：`querySelectorAll('iframe')` 取前 64 個，逐一跑 `frameDocOf`（只讀幾個屬性，很便宜）；同一輪訊號合併成一次，並有最短間隔。
   - **現在就符合條件的框架一律收**（只受「同頁最多 8 份」限制），和候選名單滿不滿無關。
   - 名單滿了要登記新的：先淘汰已離開文件的，再淘汰登記最久的。
   測試：先有 17 個以上藏著的空白框架，再讓一個原本藏著的面板顯示（沒有插入、沒有 `load`）→ 面板內容被翻。

## 九、實作紀錄（0.15.29，分支 `imt-blank`；真機驗收未做）

照第四節做完，外殼三段沒動（`SHELL_NEEDED` 維持 1）。和前文不同或前文沒寫到的地方：

1. **哪些框架算**：除了網址開頭是 `about:` 的，另收「被 `document.open()` 重寫過」的——`<iframe>` 沒有 `src`（或是空的／`about:`），而且框架的網址去掉 `#` 之後等於這一頁的網址。已經收進來的那份文件之後不再看網址（重寫後網址會變成這一頁的）。限制：第一次看到這種框架時這一頁的網址已經變了（例如 `pushState`）就不收。
2. **握手那條路在管的框架不碰**：框架的視窗在現有的框架授權名單裡就不收；新授權進來時若有收進來的框架或候選，排一輪檢查。
3. **有上限的重掃**（前 64 個、最短間隔 1 秒）只在候選名單滿過之後才做；視窗 `resize` 的監聽在有候選或收進來的框架時才掛。
4. **段落不跨框架邊界**：框架的 `body` 當成區塊；`<iframe>` 不併進外層段落的文字、也不往上傳「裡面有字」；按鈕的丟掉／重新各自成段不進框架。
5. **收進來的框架之後藏起來或變小**：記一個「沒過」的記號，之後的顯示訊號會重試（前文只寫了候選名單）。
6. **編輯區的檢查比前文寬**：除了文件的 `designMode` 與框架 `body` 可編輯，也看段落所在元素的 `isContentEditable`（主文件也適用）；送出前、寫入前、段落變動時各查一次。送出前另外照現在的頁面重新取一次文字，和排隊時記的不一樣就不送那一份（段落裡的子元素排隊後才改成 `contenteditable` 的情形）。
7. **計算樣式**：只改了網頁翻譯模組自己的那個包裝（元素不在主文件時用它所在文件的視窗）；圖片翻譯與選取翻譯的另外兩個不在範圍。可視範圍的判斷對框架裡的元素加上框架元素的位移。
8. **預設範圍「主要內容」時**，掛在 `<main>` 外面的框架不翻（和頁面其他部分同一條規則）；要翻得把範圍設成「全部」。
9. 診斷：`web-blank-frame`（`{add, n}`／`{reset: 'doc'|'body', dropped, n}`／`{locked}`）；`web-scan` 多一欄 `bf`（收進來的框架數）。

Codex 審 diff 兩輪（上限）：第 1 輪 2 high（排隊後才打開 `designMode` 的段落仍會送出；寫入前沒看局部的 `contenteditable`）已修；第 2 輪 1 high（送出前只看段落容器，漏掉後來變成編輯區的子元素）已修、**這筆修正未經 Codex 複審**。沒改、留待決定的 medium：

- 已登記的段落裡面後來才加進一個有字的空白框架，不會被發現（變動落在既有段落裡、外層文字沒變，框架沒進候選名單）。
- 有網址的框架握手過之後，同一個 `<iframe>` 導航成 `about:blank`／`srcdoc`：視窗物件不變，被舊授權擋住，新的空白文件沒人翻。
