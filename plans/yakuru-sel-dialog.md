# 反白翻譯：在「點外面就關閉」的小視窗裡也能用（腳本 0.15.77、程式 0.16.18）

## 目標

使用者回報：YouTube 頻道頁按「…顯示更多」開的小視窗裡選字、點反白翻譯圖示 → 小視窗被關掉，翻譯面板也跟著關，永遠看不到譯文。

在 Edge 重現（`https://www.youtube.com/@mori_mori_mayu/shorts`，腳本 0.15.74）：

- 小視窗是 `tp-yt-paper-dialog`（`role="dialog"`、`position: fixed`、z-index 2202、`overflow: hidden`、沒有 transform），在 `ytd-popup-container` 裡；背景遮罩 `tp-yt-iron-overlay-backdrop` z-index 2201。
- 反白翻譯的宿主 `#yakuru-selection` 掛在 `<html>` 底下。點圖示的事件路徑不含那個 dialog → YouTube 判定點在外面 → 關掉 dialog。
- 診斷：`sel-trigger {source:'click'}` → `sel-settings {ok:true,pass:true}` → `sel-skip {reason:'hidden'}` → `sel-close {why:'hidden',from:'panel'}`（選取處已經看不到，`send()` 作廢）。

同一類還有兩種（沒有在真實網站重現，照規格推得）：

- 原生 `<dialog>.showModal()`：dialog 以外的東西都是 inert，而且 dialog 在 top layer——掛在 `<html>` 底下的圖示會被蓋住、也點不到。
- `popover="auto"`：點在 popover 的 DOM 子孫以外就會被瀏覽器自動收掉。

## 做法

圖示與面板出現前，把宿主搬進「包住選取的那個對話框類容器」裡，讓點擊的事件路徑含那個容器；關掉時搬回 `<html>`。搬進容器時用 Popover API（`popover="manual"`＋`showPopover()`）把宿主放到 top layer，位置仍照視窗座標、不受容器的 transform／overflow／contain 影響，也會疊在 modal dialog 上面。

在 YouTube 上先試過這個做法（Edge，腳本 0.15.74，選字出現圖示後用頁面 JS 手動執行 `dialog.appendChild(host); host.setAttribute('popover','manual'); host.showPopover()`）：

- 宿主的計算樣式仍是 `position: fixed; top: 0; left: 0; width: 0; height: 0; border: 0; padding: 0; background: transparent; overflow: visible`，`getClientRects().length === 1`，圖示位置沒變。
- 點圖示 → 小視窗沒關，面板出現在選取下方、顯示譯文（`sel-send` → `sel-result ok`）。
- 點面板裡的譯文 → 小視窗與面板都還在；點小視窗裡的空白處 → 面板關掉、小視窗還在。

### A. 找容器 `dialogHomeOf(node)`

從 `elementOf(node)` 沿 `parentNode` 往上走（遇到網頁自己的 ShadowRoot 就接到它的 `host`；深度上限 256，和 `blockedReason` 相同），回傳**最近的一個**符合下列任一條的元素：

1. 標籤是 `DIALOG` 而且有 `open` 屬性。
2. 有 `popover` 屬性而且 `matches(':popover-open')`（`matches` 丟例外當作不符合）。
3. `role` 是 `dialog` 或 `alertdialog`（小寫比對）。
4. `aria-modal="true"`。

`<html>`、`<body>` 不算。找不到 → null（宿主留在 `<html>`，行為和現在逐字相同）。

回傳的東西是「要 appendChild 的父節點」：走到容器之前的那一個節點的 `parentNode`——它是容器本身，或容器的 ShadowRoot（選取在容器的 shadow tree 裡時）。選取的元素就是容器本身 → 父節點＝容器。

**closed shadow root 後面的不搬**：往上走的路上（從選取到 `<html>`，不只到容器為止）只要經過一個 `mode === 'closed'` 的 ShadowRoot → 回傳 null。原因：`onPointerDown` 掛在 window（capture），宿主在網站的 closed shadow root 裡時，那個監聽器拿到的 `composedPath()` 不含 root 裡面的節點、`target` 也被改成外層宿主，`fromSelf()` 兩條路都認不出來 → 點圖示會先 `closeAll('outside')`。open 的 shadow root 不受影響（`composedPath()` 含裡面的節點）。

只認有語意標記的容器。沒有任何標記的自製彈窗（純 `div`）不處理（見「不做什麼」）。

### B. 搬進去 `homeHost(parentNode)`／搬回來 `homeBack()`

- 模組變數 `hostHome`（目前掛在哪個父節點；null＝`<html>`）、`homeBan`（WeakSet：不再搬進去的父節點）。
- `homeHost(p)`：`p` 是 null、在 `homeBan` 裡、或瀏覽器沒有 `showPopover`（`typeof host.showPopover !== 'function'`）→ 等同 `homeBack()`。否則「已經在裡面」＝`hostHome === p`、宿主還連著、而且 `host.matches(':popover-open')` 仍成立 → 不動；不然照下面的順序搬：
  1. `hostHome = p`（**先記目的地**，後面任何一步失敗都走同一條還原）。
  2. `p.appendChild(host)`、`host.setAttribute('popover','manual')`、`try { host.showPopover() }`。
  3. 成功的定義＝沒有丟例外**而且** `host.matches(':popover-open')` 成立（網站可以用 `beforetoggle` 取消開啟而不丟例外；宿主的 `display` 是行內 `!important`，沒進 top layer 也有方框，所以不能只看 `getClientRects`）。
  4. 成功 → `diag('sel-host', { action: 'into', kind })`（kind：`dialog`／`popover`／`role`／`modal`）。失敗 → `homeBan.add(p)`、`homeReset()`、`diag('sel-host', { action: 'refused' })`。
- `homeReset()`（無條件還原，不看 `hostHome` 原本是什麼）：`try { host.hidePopover() }`、`host.removeAttribute('popover')`、宿主不在 `<html>` 底下就 `doc.documentElement.appendChild(host)`、`hostHome = null`。
- `homeBack()`：`hostHome` 是 null 而且宿主沒有 `popover` 屬性 → 不動；否則 `homeReset()`、`diag('sel-host', { action: 'back' })`。
- 沒有 Popover API 的瀏覽器一律不搬（維持現在的行為），不做「不靠 top layer 的搬法」。

宿主的行內樣式是 `all: initial !important`＋明寫的 position／top／left／width／height／margin／padding／border／display／overflow，蓋過瀏覽器對 `[popover]` 的預設樣式（inset、margin:auto、border、padding、背景、overflow），所以放進 top layer 後仍是視窗左上角的 0×0 fixed 元素，裡面的 `.icon`／`.panel`（`position: fixed`）照原本的視窗座標擺。這一點要在 Edge 截圖確認（transform 過的對話框裡圖示仍貼在選取旁）。

### C. 什麼時候搬

- `showIcon()`、`activate()`：`ensureHost()` 成功之後、定位之前 → `homeHost(dialogHomeOf(pending.anchor))`。
- `repositionIcon()`：`pending.anchor` 更新之後 → 同上（選取被「尋找下一個」搬出或搬進對話框時跟著）。
- `closeAll()`：最後 → `homeBack()`（關掉就回 `<html>`，容器之後被網站移除時宿主不會跟著不見）。

### D. 宿主被移除時

`ensureHost()` 發現宿主不在文件裡：

- `hostHome` 不是 null（是跟著容器一起被拿掉，或被容器裡的網站程式拿掉）：`doc.documentElement.appendChild(host)`、拿掉 `popover` 屬性、`hostHome = null`，**不算進補回額度**（`hostReadds` 不加）。如果那個父節點自己還連在文件上（＝只有宿主被拿掉，網站的重繪把陌生子節點清掉）→ 把它放進 `homeBan`，之後這個容器不再搬進去，退回現在的行為。診斷 `sel-host {action:'evicted', banned: true|false}`。
- `hostHome` 是 null：照舊（額度 3 次）。

顯示圖示之後如果宿主沒有被畫出來（搬進去的父節點沒有把它排進版面，例如有 shadow root 卻沒有預設 slot）：`host.getClientRects().length === 0` → 放進 `homeBan`、`homeBack()`、重新定位一次。只在剛搬進去那一次檢查。

### E. 連帶要改的

- `focusOnSelf()`：現在比 `doc.activeElement === host`。宿主在網站的 shadow tree 裡時 `doc.activeElement` 會是外層的 shadow host → 改成比宿主所在根（`host.getRootNode()`，沒有這個方法就退回 `doc`）的 `activeElement`。
- `fromSelf()` 不用改（看 composedPath 有沒有宿主）。
- 網頁翻譯、輸入框翻譯、圖片模組都已經用 id（`SELECTION_HOST_ID`）認得這個宿主並略過，位置在對話框裡也一樣（`translate.user.js` 15091、17502、19645、19688）——補一條測試確認宿主在對話框裡時網頁翻譯不把它當新內容。
- 全螢幕：照舊 `closeAll('fullscreen')`。
- 版本：腳本 0.15.77、程式 0.16.18；`SHELL_VERSION` 不動（外殼範圍沒改）。

## 涉及檔案

- `yakuru/userscript/translate.user.js`：反白翻譯模組（`startSelection`）裡新增 `dialogHomeOf`、`homeHost`、`homeBack`，改 `ensureHost`、`showIcon`、`activate`、`repositionIcon`、`closeAll`、`focusOnSelf`；版本號。
- `yakuru/test/userscript-selection-browser.test.js`：假 DOM 補 `showPopover`／`hidePopover`／`matches(':popover-open')`／`getClientRects`／`getRootNode`；新測試。
- 版本號相關檔與測試樣本（照前一個提交改的同一批位置）。

## 靜態限制（`userscript-static.test.js`，不能破）

反白段的 `setTimeout(` 仍是剛好 3 個；不加 `setInterval`／`requestAnimationFrame`；仍只有一個 closed shadow；診斷名 `sel-…`，內容不出現 text／body／href／settings／value；宿主仍要 `setImportant(h,{all:'initial'})`。

## 測試方式

單元（假 DOM，先寫會失敗的再改）：

1. 選取在 `role="dialog"` 裡 → 顯示圖示時宿主的父節點是那個 dialog、有 `popover="manual"`、`showPopover` 被呼叫一次；點圖示的事件路徑含 dialog。
2. 選取不在任何對話框裡 → 宿主留在 `<html>`、沒有 `popover` 屬性、沒有呼叫 `showPopover`（既有測試一條都不改也要過）。
3. `<dialog open>`、`[popover]:popover-open`、`aria-modal="true"`、`role="alertdialog"` 各一條；`<dialog>` 沒有 `open`、`popover` 沒開的不算。
4. 巢狀：選最近的那一個。
5. 選取在容器的 shadow tree 裡 → 掛進那個 ShadowRoot。
6. `closeAll`（outside、esc、nav、hidden…）之後宿主回到 `<html>`、`popover` 屬性拿掉。
7. 容器被網站移除 → 下一次選字宿主回到 `<html>`、圖示照常、補回額度沒有少。
8. 只有宿主被網站從容器裡拿掉（容器還在）→ 回 `<html>`、這個容器之後不再搬進去、額度沒有少。
9. 沒有 `showPopover` 的瀏覽器 → 不搬。`showPopover` 丟例外 → 回 `<html>`、不再搬進那個容器。
10. 搬進去後沒被畫出來（`getClientRects` 空）→ 回 `<html>`。
11. 直接觸發（不經圖示的觸發方式）在對話框裡 → 面板出現時宿主已在對話框裡。
12. 宿主在對話框裡時，網頁翻譯的掃描不把它當成新內容。
13. `focusOnSelf` 在宿主位於 shadow tree 裡時仍認得焦點在自己身上。

Edge（覆蓋版，測試伺服器另開埠；YouTube 只跑安裝版，裝好安裝檔後請使用者自己在 YouTube 頻道頁試）：

- 有 `role="dialog"`、點外面會關的真實網站 2–3 個（候選：headlessui.com 的 Dialog 範例、getbootstrap.com 的 Modal 範例、radix-ui.com 的 Dialog 範例）＋原生 `<dialog>.showModal()` 一個（MDN 的範例）。每個看：選字後圖示貼在選取旁、點圖示對話框不關、面板出現在選取附近而且沒被裁掉、點面板裡的複製不關、點對話框其他地方面板關掉但對話框還在、按 Esc。
- 一般網頁（不在對話框裡）選字翻譯照常。

補充的單元測試（審查後加）：

14. 第一次搬就失敗（`showPopover` 丟例外）→ 宿主回到 `<html>`、沒有 `popover` 屬性、`hostHome` 是 null、那個容器進 `homeBan`。
15. `showPopover` 沒丟例外但 `matches(':popover-open')` 是 false（`beforetoggle` 被取消）→ 同上。
16. 已經在同一個容器裡但 popover 被關掉了（`matches(':popover-open')` 變 false）→ 下一次顯示圖示會重新開，不會沿用。
17. 選取在 closed shadow root 裡（或容器在 closed shadow root 後面）→ 不搬。open shadow root → 搬，而且假 DOM 的 `composedPath` 要照真實規則（window 上的監聽器看不到 closed root 裡的節點），不能把所有祖先都列進去。

Edge 另外確認一件：宿主搬進去後 `host.matches(':popover-open')` 是 true，而且在帶 transform 的對話框裡圖示仍貼在選取旁、面板沒被裁掉（用頁面 JS 讀＋截圖）。

## 審查紀錄

- Codex plan-review（needs-attention，3 條全採納）：①第一次 `showPopover` 失敗時 `homeBack()` 因 `hostHome` 還是 null 而不還原 → 先記目的地＋無條件還原 `homeReset()`；②宿主在網站 closed shadow root 裡時 `fromSelf()` 認不出來 → closed shadow root 後面的不搬；③沒丟例外不代表進了 top layer → 以 `:popover-open` 為準，沿用同一個容器前也要再看。

## Edge 驗收後修訂：掛在選取所在的元素裡，不掛在對話框最外層

第一版（照 A 節：掛在對話框容器本身）在 Edge 的結果：

- getbootstrap.com Modal 示範：通過（`sel-host into kind:role`；點圖示對話框不關、面板出現；點面板不關；點對話框空白處只關面板、宿主回 `<html>`；對話框加 `transform: translate(120px,80px)` 後圖示仍貼在選取旁、面板沒被裁掉；一般正文選字宿主留在 `<html>`）。
- **headlessui.com/examples/react-dialog：退步**。改之前點圖示對話框不關；第一版點圖示後對話框被關掉。原因：Headless UI 的 `role="dialog"` 元素是含背景的外層，真正算「裡面」的是更深的 DialogPanel；外層以內、Panel 以外的點擊算點外面。而它本來就把 `html > *`、`body > *` 的第三方元素當成允許的容器，所以宿主掛在 `<html>` 時反而沒事。

結論：`role="dialog"` 那一層不一定是網站認定的「裡面」。唯一確定在「裡面」的是選取文字自己所在的元素——使用者剛剛才在那裡點擊／拖曳選字，對話框沒有關。

改成（取代 A 節「回傳的東西」那一段；容器的判斷條件、closed shadow root 的規則不變）：

- `dialogHomeOf(node)` 仍先確認選取在對話框類容器 C 裡（條件 1–4），不在 → null。
- 掛載父節點 P：從 E＝`elementOf(node)`（選取的共同祖先元素）開始。往上到 C 為止（不含 C）檢查這條鏈上有沒有「點了會有動作」的元素：
  - 標籤 `A`（有 `href`）、`BUTTON`、`LABEL`、`SUMMARY`、`SELECT`、`INPUT`、`TEXTAREA`；
  - `role` 是 button／link／menuitem／menuitemcheckbox／menuitemradio／option／tab／checkbox／radio／switch／treeitem；
  - 有 `onclick` 屬性；
  - 計算樣式 `cursor: pointer`。
  鏈上有這種元素 → 取最靠近 C 的那一個 X，P＝`X.parentNode`（X 的上一層；是 ShadowRoot 也可以，照 closed 的規則已經排除 closed）。沒有 → P＝E。E 就是 C → P＝C。
- 理由：點圖示的事件會沿著 P 往上冒泡，等於「點在選取文字那裡」。避開會有動作的元素，圖示的點擊才不會觸發連結、按鈕或可點的卡片。
- `SVG` 之類放進去畫不出來的父節點：照既有「搬進去後沒被畫出來 → 回 `<html>`、不再搬進那個父節點」處理。
- 已知影響（接受）：圖示／面板顯示期間，P 多一個子元素，網站用 `:last-child`／`:only-child`／`:empty` 選到 P 的子元素的樣式可能暫時改變；關掉後宿主搬走就恢復。網站重繪把 P 的內容整個換掉時宿主會被清掉 → 照 D 節處理（回 `<html>`、這個父節點不再搬）。

補充的單元測試：

18. Headless UI 的結構（`[role=dialog]` 外層 > 包一層 > panel > `p`）：選 `p` 裡的字 → 宿主的父節點是那個 `p`，不是外層。
19. 選取在 `a[href]` 裡 → 掛在連結的上一層；連結外面還包一個 `cursor: pointer` 的卡片 → 掛在卡片的上一層；一路到容器都是可點的 → 掛在容器。
20. `role="button"`、`onclick`、`LABEL`、`SUMMARY` 各一條。
21. 同一個對話框裡換一段選字 → 宿主跟著搬到新的那一段。

既有的 1–17 條裡斷言「父節點是對話框」的，改成選取的元素（或依上面規則算出來的父節點）；其餘不變。

審查紀錄補一行：Codex 審 diff 第一版 approve、0 條；Edge 驗收發現 Headless UI 退步 → 改掛載位置（本節）。

## 第二次審查後修訂：搬進去期間，圖示與面板的點擊不往上冒泡

Edge 第二輪（掛在選取的元素裡）：headlessui.com 範例通過（宿主的父節點是那段 `<p>`；點圖示對話框不關、面板出現；點面板不關；點對話框空白處只關面板、宿主回 `<html>`）。

Codex 第二次整份審（approve，1 條，有重現）：`actsOnClick` 只認得出行內 `onclick`、role、`cursor: pointer`；網頁用 `addEventListener` 或指定 `onclick` 屬性掛在選取元素（或它的祖先）上的點擊處理認不出來，宿主掛進去之後，點圖示或「複製譯文」會冒泡進那個處理函式（以前宿主在 `<html>` 底下不會經過它）。

修法：

- 宿主本身加冒泡階段的監聽（`click`、`dblclick`、`auxclick`、`contextmenu`）：**`hostHome` 不是 null 時** `e.stopPropagation()`；`hostHome` 是 null（宿主在 `<html>` 底下）時什麼都不做，行為和現在逐字相同。
- 只擋「點擊類」事件、只擋冒泡：網頁在 `document`／祖先上捕獲階段的監聽照樣看得到事件，而且事件路徑含對話框（YouTube 那種判斷仍然成立）；pointer／mouse／touch 的按下與放開不擋。
- 宿主裡面（closed shadow 內）自己的監聽先跑完才輪到宿主這一層，不受影響。
- 連結、按鈕、`label`、`summary` 的預設動作不靠監聽、擋冒泡也擋不住 → 仍靠「掛在它們的上一層」避開（`actsOnClick` 保留）。
- `stopPropagation` 的使用範圍：只在宿主這一層、只在搬進容器期間、只對點擊類事件（靜態測試沒有禁止；圖片模組的按鈕本來就有同樣的做法）。

補充的單元測試：

22. 選取的段落上用 `addEventListener('click', …)` 掛了處理函式 → 點圖示、點「複製譯文」都不會呼叫它。用指定 `onclick` 屬性掛的也一樣。
23. `document` 上捕獲階段的 `click` 監聽仍收得到圖示的點擊，而且 `composedPath()` 含對話框容器。
24. 宿主在 `<html>` 底下（不在對話框裡）時，`document` 上冒泡階段的 `click` 監聽仍收得到圖示的點擊（行為不變）。

審查紀錄補：Codex 審 diff 第一版 approve、0 條；Edge 發現 Headless UI 退步 → 改掛載位置；Codex 第二次整份審 approve、1 條（本節）→ 修。

## 驗收紀錄（最後一版，Edge，覆蓋版）

Codex：整份審 2 次（第一版 0 條；改掛載位置後 1 條，已修）＋驗收 1 次（approve、無新發現）。整套測試 3737 條全過。

截圖看過的：

- getbootstrap.com Modal「Tooltips and popovers」示範：選正文一個字 → 宿主的父節點是那段 `<p>`、`:popover-open`；點圖示對話框不關、面板出現；頁面 JS 另外在那段 `<p>` 掛冒泡階段 click 監聽、在 `document` 掛捕獲階段監聽 → 點圖示後前者沒被呼叫，後者收得到而且路徑含 `.modal`。拖曳選跨兩個連結的一段字 → 父節點是 `<p>`、點圖示出譯文、網址沒變、對話框還在。
- headlessui.com/examples/react-dialog：父節點是那段 `<p>`；點圖示對話框不關、面板出現；點對話框空白處只關面板、宿主回 `<html>`。
- 一般正文（Bootstrap 文件頁）：宿主留在 `<html>`、沒有 `popover`；圖示、面板照常。
- 第一版時另外看過：Bootstrap 的 `.modal` 加 `transform` 後圖示仍貼在選取旁、面板沒被裁掉（top layer 的效果，掛載位置改了之後沒有重看）。

沒看的：

- YouTube 頻道頁「顯示更多」（原始回報）：YouTube 只跑安裝版，要裝了安裝檔才驗得到；用頁面 JS 手動搬宿主試過做法有效。
- 原生 `<dialog>.showModal()`、開著的 `popover`：沒找到頂層頁面可用的真實例子（MDN 的範例在 iframe 裡，iframe 裡不出圖示），只有單元測試。
- 選取完全在連結裡（共同祖先是 `<a>`）：真實操作選不出來（雙擊連結不會選字），只有單元測試。
- 鍵盤觸發、Esc、複製按鈕在對話框裡的實際操作。

## 不做什麼

- 沒有任何語意標記（沒有 `role`、`aria-modal`、不是 `<dialog>`、沒有 `popover`）的自製彈窗不處理：分不出哪一層才是「裡面」，猜錯會把宿主塞進不相干的元素。
- 下拉選單類（`role="menu"`、`listbox`、tooltip）不處理。
- 圖片的「譯」按鈕、輸入框翻譯、懸浮球在這類視窗裡是否有同樣問題不在這次範圍（記進待辦另查）。
- 不攔網站自己的事件（只有宿主自己發出的點擊類事件、而且只在搬進容器期間，不往上冒泡）、不改網站的對話框。
- 伺服器不改。
