# 翻譯畫面上的圖：翻頁後自動翻新的一頁（腳本 0.15.78、程式 0.16.19）

基底：236d2b9（程式 0.16.18／腳本 0.15.77）。

## 目標

使用者回報（裝了 0.16.18 之後）：漫畫閱讀器每換一頁都要重新按一次 Alt+P，太麻煩。

現況（`US`＝`yakuru/userscript/translate.user.js`）：

- Alt+P → `togglePage`（US:13272）：有作用中的紀錄就還原，否則挑候選（`pageCandidates`）逐張 `activate`。
- 讀得到像素的 canvas：`tick()`（rAF，`ents.size > 0` 才跑）每 `PAGE_SIG_MS`（500 ms）取 32×32 灰階簽章，`pageSigChanged` 判定換頁 → `drop(ent,'swapped')`：譯圖拿掉、紀錄刪掉。之後什麼都不做。
- `<img>`／blob／背景圖：來源字串變了 → `drop`。
- 讀不到像素的 canvas（分享分頁）：看不到底下換頁，所以譯圖裝上後使用者一有 `keydown`／`pointerdown`／`wheel`（`tabUserAct`）就 `drop(ent,'user')`。串流留著，同一頁再按 Alt+P 可以重用（`pageTab` 的 `tab-reuse`）。
- 腳本不記結果（測試 `userscript-image.test.js:1025`）；圖片模組閒置時沒有計時器、沒有 rAF（:710–728、:2383–2393、:3485–3496）。
- 圖片段靜態限制（`userscript-static.test.js:511–568`）：`setTimeout(` 恰好 6 個、沒有 `setInterval(`、closed shadow 1 個、`diag('img-…')` 不印 url／src／text 等。

## 做法：跟讀（follow）

按一次 Alt+P（或面板列）翻了畫面上的圖之後進入「跟讀」：之後畫面上的圖一換，等新的一頁穩定就自動翻；再按一次 Alt+P 還原並結束跟讀。

### A. 狀態

圖片模組多一個 `follow`（null＝沒在跟讀）：

- `anchors`：這一輪跟讀裡翻過（或試過）的元素（Set；元素離開文件就移出）。
- `region`：閱讀區（視窗座標）——開始時是那批候選「看得到的方框」的聯集。之後由 `followRange` 跟著頁面走。「可以算位置」的 anchor 要符合三個條件：沒被藏起來（`checkVisibility`，含透明度與 visibility）、在視窗裡的部分至少一半沒被祖先 overflow 裁掉、看得到的面積到視窗的 `PAGE_MIN_VIEW`。它和緊鄰上一輪取樣的可見方框（方框 ∩ 祖先裁切 ∩ 視窗，和候選同一套）相同，就算靜止。
  - 視窗沒變：只把翻好（done）的靜止位置併進來。
  - 視窗寬高和 `size` 不同：舊座標作廢，閱讀區改成這一輪靜止的那幾張。這時不看有沒有譯圖，跨頁裡沒有字、失敗、還在翻的那一張也算。可以算位置的全都靜止了才記下新的 `size`，還有在動的就下一輪再重算；一張都沒靜止就留著舊的。
  - 移動中經過的位置（滑動動畫）不會兩輪相同，不會進閱讀區；自動啟動時不改閱讀區。
- `root`：閱讀器容器，開始時定一次，自動開始的頁不改。
  - 多個 anchor：取組合樹上最近的共同祖先（跨 shadow root 走到 host）。
  - 一個 anchor：往上走，跳過只有一個子元素的外包層，取第一個有兩個以上子元素的祖先。
  - 走到 body／html 就是 null。
  - 只給「閱讀器不見了」的每輪檢查用（`followGone`），不參與站內換頁的判斷，也不參與閱讀區的幾何。
- `navLeft`：換網址後還要複查閱讀器在不在的取樣輪數（換網址時設 2）。
- `pos`：WeakMap，anchor → 上一輪取樣時的可見方框與輪數（判斷靜止）。
- `seen`：WeakMap，元素 → 上一次「已經處理過」的畫面鍵（canvas／tab 是 32×32 簽章，img／blob／bg 是 `srcKeyOf` 字串）。處理過＝翻成功、翻失敗（含 `imgNoText`）、或判定不用翻。
- `last`：WeakMap，元素 → `{key, round}`＝這張元素最近一次**有效**取樣的畫面鍵與那是第幾輪取樣。
- `round`：取樣輪數（每次 `followTick` 真的取樣就加 1）。「穩定」＝這一輪的鍵和 `last.key` 相同**而且** `last.round === round - 1`（緊鄰的上一輪）；中間有一輪沒取到（候選不見、擷取不到、圖還沒載完）就不算連續。每輪取到有效的鍵都更新 `last`（不論和 `seen` 一不一樣）；啟動翻譯時把那張元素的 `last` 清掉。
- `at`：上一次取樣的時間（`performance.now()`）；`misses`：連續幾次取樣沒有任何候選。

開始：`togglePage` 回 `'started'`、設定 `image.follow` 不是 false、而且至少有一張候選真的 `activate` 了（或進了分享分頁的等待）→ `follow = {…}`，`anchors`＝這批候選的元素，`region`＝它們的聯集，`diag('img-follow',{on:true})`，並用 `web.tip('imgFollowOn')` 在懸浮球旁提示一次（「翻頁後會自動翻譯；再按 Alt+P 結束」）。游標「譯」按鈕翻單張圖不進跟讀。

結束（`followEnd(why)`，`diag('img-follow',{on:false,why})`）：

- 再按 Alt+P／面板列 → `'toggle'`。**`togglePage` 在挑候選之前先看 `follow`**：有在跟讀就一律走還原——`followEnd('toggle')`、`tabVoid('toggle')`、對所有 `phase !== 'idle'` 的紀錄（含 C 的 `held` 紀錄，先把疊層顯示狀態還原再收）`stopEnt`、`tabStop('restore')`，回 `'restored'`。不看 `pageActive` 有沒有東西（沒有字的那一頁之後、兩頁之間、疊層被藏著的時候 `pageActive` 都是空的，這時再按也必須是結束，不能變成重新開始）。
- 進入全螢幕、播放器打開、站點或圖片翻譯被停用（`togglePage`／`activate` 既有的 `'off'` 條件）→ `'off'`。
- 分享的串流結束（`tabStop` 的 `ended`／`wrong`／`unload`／`error`）而且這一輪跟讀有 tab 類的 anchor → `'stream'`，用 `web.tip('imgFollowOff')` 提示一次。
- 站內換頁（`navCheck` 發現 pathname＋search 變了）：`clearAll('nav')` 照舊，之後判斷閱讀器還在不在（`followHere`）：至少一個 anchor 連著、沒被藏起來（`checkVisibility`，含透明度與 visibility）、經祖先裁切與視窗後有面積。
  - 不成立 → `'nav'`，靜靜結束。
  - 成立 → 跟讀繼續，**而且要重新排下一格**：現在的 `tick()` 在 `navCheck()` 回真時清掉 `loopRaf` 就返回、不會走到 `wake()`；改成這個分支裡 `follow` 還在就 `wake()`。其他呼叫 `navCheck` 的地方（`togglePage`、`activate`、`send` 的 `live()`、游標移動、`popstate`）清完之後 `follow` 還在的也要 `wake()`。
  - 換網址之後的兩輪取樣（`navLeft`，用輪數、不用計時器；放慢取樣的計數歸零）再各判一次同一條規則，不成立就 `'nav'`：網站常在 `popstate` 之後才把閱讀器拿掉或淡出。
  - 為什麼不看容器：每翻一頁改一次網址的閱讀器（元素回收、一頁一個元素舊的藏著、淡出換頁），換網址時翻過的元素都看不到；而「離開閱讀器、舊頁面用任何方法藏著留在文件裡」也是同一個訊號。兩者分不出來，照安全方向放掉前者（已知不處理 ⑬）。
- 閱讀器不見了（`followGone`，每輪取樣都看，和網址無關）→ `'gone'`：有 `root` 時容器斷開、或被藏起來（`checkVisibility` 是 false）。不看容器的幾何——軌道整條平移出畫面、子元素全是絕對定位而高度 0 的容器都不算不見。沒有 `root`（anchors 直接在 body 底下）不判：舊的一頁被移除、新的一頁換上來是正常翻頁，和閱讀器關掉分不出來，交給閱讀區的規則。容器是 `display:contents`（沒有自己的方框，`checkVisibility` 對它一律回 false）時改看它往上第一個有方框的祖先；容器本身被移除仍算不見。
- 讀不到又看不到（`followBlind`）→ `'unreadable'`：開始時的頁讀得到，之後屬於這一輪的候選換成讀不到的 canvas（被跨來源圖污染），而且沒有分享中的分頁畫面（也沒在等允許），同一張連續兩輪 → 結束，懸浮球旁提示一次 `imgTabUseKey`（「這個網站要請瀏覽器分享畫面，請按 Alt+P」；不能分享的框架裡改提示 `imgPageUnreadable`）。不自動請分享（會跳出瀏覽器的視窗）；跟讀已經結束，使用者按一次 Alt+P 就照一般開始的流程請分享。本來就有串流的分享分頁跟讀不受影響。跨頁另一頁的譯圖還在時，照提示按的那一下也不能變成還原：記下那幾張讀不到的元素（`blindAsk`），下一次 `togglePage` 時它們還是讀不到的候選 → 照開始處理（讀不到的請分享、已經在翻或翻好的維持原樣不重送、照常進跟讀）；只用一次，換網址、進跟讀、模組出錯時清掉；那幾張被移除或變成讀得到 → 照一般規則還原。
- 模組出錯清理（既有 `tabCleanup`）→ 一併清掉。

### 安全方向與已知不處理

**安全方向**：跟讀的判斷有疑義時，一律往「不翻／結束跟讀」。停下來的代價是使用者多按一次 Alt+P；翻錯則會默默用掉圖片翻譯，而且使用者不一定看得出來。

這個方向落在幾個地方（也寫在 `navCheck`／`followGone`／`followRange` 的註解）：

- 範圍與閱讀區併入用嚴的量法：被祖先裁掉、藏著的不算。
- 「閱讀區被佔著」（`taken`）用寬的量法：方框還在閱讀區上就算佔著，藏在原位、被祖先裁掉的也算。
- 換網址時與之後兩輪，翻過的元素至少一個還看得到才繼續；容器斷開或藏起來隨時結束。

已知不處理——往安全那邊錯（不翻、結束）：

- ① 視窗改大小時，閱讀器把頁面元素全部重建 → 之後的頁不翻。
- ② 單頁變跨頁，另一張晚 1 秒以上才出現 → 晚的那張不翻。
- ③ 翻好的頁一直有動畫 → 視窗改大小後閱讀區不更新。
- ⑧ 封面藏在原位、下一頁變跨頁 → 兩張都不翻。藏在原位的仍算佔著閱讀區；改成不算的話，關閉時只藏起來的閱讀器底下、和閱讀區重疊 25% 的大圖會開始翻，所以不改。
- ⑪ 視窗沒變時，沒有字或失敗的頁搬到新位置 → 新位置不併進閱讀區。
- ⑬ 每翻一頁改一次網址的閱讀器，換網址時與之後兩輪裡翻過的元素沒有一個看得到（元素回收、一頁一個元素、淡出換頁、連容器一起重建）→ 跟讀結束。
- ⑭ 翻頁時把閱讀器容器整個換掉（不改網址；包括容器只找到那一頁的外包層、外包層隨翻頁被移除）→ 結束。
- ⑮ 沒有 `checkVisibility` 的舊瀏覽器分不出祖先藏起來的元素（當成看得到；元素自己的 display／visibility／透明度仍看）。

已知不處理——往危險那邊錯（多翻）：

- ⑤ 翻好的頁停在別處 2 次取樣以上 → 那個位置留在閱讀區。
- ⑥ 滑動動畫經過的位置暫時算在範圍裡。
- ⑦ 閱讀器容器裡不是漫畫頁的大圖會當成一頁翻。
- ⑯ 不改網址就把閱讀器藏起來（收合祖先、搬到視窗外；不是移除、不是 display:none／透明）而新內容出現在舊閱讀區 → 會被翻，直到換網址或再按 Alt+P。
- ⑰ 沒有容器（頁面元素直接放在 body 底下）、換網址一秒以後網站才把頁面元素移除 → 閱讀區算空出來，新頁面落在閱讀區的大圖會翻（這一批修正前就有；有容器時由 `followGone` 結束）。

審查請只報這份清單以外的，以及比修改前更差的。

### B. 跟讀迴圈（掛在既有的 `tick()`）

- `wake()` 的條件從 `ents.size > 0` 改成 `ents.size > 0 || follow`：跟讀期間 rAF 迴圈持續跑；沒在跟讀時和現在逐字相同（閒置沒有 rAF 的測試不變）。
- `tick()` 裡在既有的 `navCheck`／`check(ent)`／`watchTab` 之後呼叫 `followTick(now)`：距離 `follow.at` 不到取樣間隔就返回。取樣間隔：平常 `PAGE_SIG_MS`；`misses` 連續達到 `FOLLOW_MISS_MAX`（20，＝10 秒都沒有候選）之後改用 `FOLLOW_IDLE_MS`（2000 ms），一有候選就恢復。兩個常數放在純邏輯段。
- 每次取樣：
  1. 既有的 `'off'` 條件成立 → `followEnd('off')`。
  2. `cands = pageCandidates(vw, vh)`（和 Alt+P 同一套；canvas 會算簽章、一片同色的已被跳過）。只留「屬於這一輪」的：元素在 `anchors` 裡；或它看得到的方框有一半以上面積落在範圍裡——範圍＝`follow.region` ∪ 還連著、沒被藏起來的 anchors 目前的可見方框（方框 ∩ 祖先裁切 ∩ 視窗；閱讀區一定算進去：閱讀器會搬位置、回收元素，畫面上看得到的 anchors 可能只是跨頁的其中一張）；或閱讀區空出來了（anchors 在視窗裡的方框——藏著、被裁掉的也算——蓋不到閱讀區的一半：翻好的頁被拿走、換成新元素）而且它至少 `FOLLOW_FILL`（0.25）落在閱讀區裡、也至少蓋住閱讀區的 `FOLLOW_FILL`（單頁封面 → 跨頁的兩張新元素各約 0.5；只沾到邊的廣告兩個比例都很小）。
  3. 對每張留下的候選算畫面鍵 `key`：
     - 讀得到的 canvas：`pageCandidates` 算過的簽章。現在它只拿來排除一片同色、沒有放進回傳的候選 → 改成把簽章帶在候選上（`p.sig`），`followTick` 直接用，不再讀第二次像素。
     - img／blob／bg：`srcKeyOf`；`<img>` 還要 `complete && naturalWidth > 0`，否則當成還沒穩定。
     - 讀不到的 canvas（tab）：見 C；拿不到（沒有串流、沒有整張看得到）→ 這次跳過。
  4. 這張元素已經有 `phase !== 'idle'` 的紀錄 → 不處理（換頁由既有的 `check()` 負責 `drop`，下一次取樣它就沒有紀錄了）。例外是 C 的「藏起來的 tab 紀錄」。
  5. 沒有作用中的紀錄：
     - `key` 和 `follow.seen` 的一樣（沒換頁）→ 不動。
     - 不一樣但還不穩定（照 A 的定義：不是緊鄰上一輪的同一個鍵）→ 等下一輪。
     - 不一樣而且穩定（緊鄰的兩輪取樣相同，新的一頁畫好了）→ `seen.set(el,key)`、清掉這張的 `last`、加進 `anchors`（閱讀區不在這裡改：等它翻好、停下來由範圍計算併進去），照 `togglePage` 對候選的做法啟動（讀得到的 `addEnt`＋`activate`；讀不到的走 `pageTab` 的重用路徑，不呼叫 `getDisplayMedia`）。`diag('img-follow',{auto:true,n})`。
     - 比較方式：簽章用 `pageSigChanged`（同一套門檻），字串用 `!==`。
  6. 這次取樣一張候選都沒有 → `misses++`；有 → `misses = 0`。
- 手動啟動那一批：`seen` 在擷取完成時記（`send` 拿到 `sig`／`src` 的地方），不靠取樣。
- 一張圖翻失敗或沒有字（`idle(ent,…)`）：紀錄照舊回到 idle（提示幾秒後消失），`seen` 已經記了這一頁的鍵 → 同一頁不會自動重試；翻到下一頁照常自動翻。
- 快速連翻：新的一頁要連續兩次取樣相同才送，翻得比 0.5–1 秒快的頁不會送；送出後又換頁 → 既有的 `check()` → `drop` → `handle.abort()`（伺服器端最後一位等待者取消就收掉工作）。

### C. 分享分頁（讀不到像素的 canvas）在跟讀時

現在的規則「使用者一動就收掉」是因為看不到底下有沒有換頁。跟讀時改用串流畫面判斷：

- `tabPeek(el)`：從還開著的串流取目前這一格，照 `tabGrab` 同一套換算（`tabBoxOf`、`tabScale`、`tabCropRect`）裁出元素的內容區，算 32×32 簽章回傳。不放校準標記、不藏宿主（只是判斷有沒有換頁，不送出）。元素沒有整張看得到、串流不在、畫面比例不對 → 回 null。把 `tabGrab` 裡「畫面格 → 裁切區」的換算抽成共用函式，兩邊用同一份。
- 譯圖已經裝上的 tab 紀錄，跟讀期間使用者一動（`onTabAct`）：不 `drop`，改成**藏起來**——`ent.held = true`、`ent.heldAt = now`、疊層 canvas 加上既有的 `off` class（`pageActive` 本來就把「done 但疊層被藏」的紀錄排除在外）。還沒送出的（`tabUnsent`）照舊 `tabAbandon`；已送出還在等結果的照舊 `drop(ent,'user')`。沒在跟讀時整段行為不變。
- **藏著的期間每一格都要維持藏著**：`check(ent)` 每格會呼叫 `place(ent)`，`placeOverlay()` 結尾是 `show(c, true)`、不看 `held`，現在的寫法下一格就把疊層顯示回來了，`tabPeek` 會拍到譯圖而不是底下的頁面。改成 `placeOverlay`（與 `watchOcc` 裡任何會把疊層顯示回來的地方）在 `ent.held` 時一律維持 `off`；只有 `followTick` 明確放行（`ent.held = false`）才顯示。
- `followTick` 對 `held` 的紀錄：`key = tabPeek(el)`（拿不到這一輪就跳過、不算連續），照 A 的定義要緊鄰兩輪相同才判斷：
  - 和 `ent.sig`（擷取那一頁的簽章）有差 → `drop(ent,'swapped')`，同一輪接著照 B.5 當成新的一頁（`seen` 還是舊頁的鍵，所以會啟動）。
  - 沒有差而且方框沒移動（照 `tabRecheck` 的 2 px 規則）：先不急著顯示回來——閱讀器可能在等網路、晚一點才換頁。從 `heldAt` 起藏滿 `FOLLOW_HOLD_MS`（3000 ms）都沒換，才把疊層顯示回來（`ent.held = false`）。
- **顯示回來之後的補看**（使用者動過、畫面當時沒換，但可能更晚才換、而且之後沒有再動）：疊層顯示著的時候串流畫面裡是譯圖、比不出來，所以在顯示回來之後的第 2、5、10 秒（`FOLLOW_PEEKS = [2000, 5000, 10000]`，從顯示回來那一刻算）各補看一次：把疊層藏起來（`held = true`，但不重設 `heldAt`），等到下一輪 `tabPeek` 拿到一格（這一次只要一輪）：和 `ent.sig` 沒差 → 立刻顯示回來；有差 → 留著藏、照上面的規則走（緊鄰兩輪相同 → `drop`＋翻新頁）。三次補看都沒換就不再補看，直到使用者下一次動作。補看期間使用者又動了 → 回到「藏起來、重新計 `heldAt`」。
- 已知限制（接受）：使用者動作之後超過約 13 秒（3＋10）畫面才換、而且這段期間使用者完全沒再動，舊譯圖會留在新的一頁上，直到下一次按鍵／點擊／滾輪（那時會藏起來重看、發現換了就翻新頁）。沒在跟讀時維持「一動就收」，沒有這個風險。
- 閱讀器自己的選單列蓋到頁面上也會讓畫面鍵改變 → 會被當成新的一頁重翻一次（多用一次翻譯，結果仍是對的）。
- `held` 期間與補看的那一輪，疊層是藏的，所以串流畫面看得到底下的原圖；疊層顯示著的時候不取樣。
- 跟讀期間 `tabMaybeStop` 不因為「沒有作用中的 tab 紀錄」而停串流；跟讀結束（`followEnd`）時如果已經沒有作用中的 tab 紀錄也沒有 `tabAsk` → `tabStop('unsent')`。還原（`togglePage`）照舊 `tabStop('restore')`。
- 自動啟動的 tab 候選要整張看得到才啟動（看不到就等，不顯示 `imgTabPartly`；手動按的照舊提示）。啟動之後到擷取之間版面動了、擷取時不是整張看得到 → 一樣不提示、不記成處理過（`seen` 清掉），回到整張看得到、穩定之後下一輪再試。
- 我們自己的提示框（翻完沒有字、失敗）蓋在讀不到的那張上、而且有處理過的鍵要比時，那一輪不取樣：分頁畫面裡有提示框，和擷取時（先藏宿主）記下的鍵不能比；提示收起後照常比。

### D. 設定 `image.follow`（預設 true）

- `yakuru/config.js`：`image` 預設值加 `follow: true`、驗證 `checkBool`。壞值的保守值是 false（`CONSERVATIVE_KEYS`）。
- `yakuru/settings.html`：圖片翻譯卡片多一列開關（放在 `row-img-thinking` 之後、`row-img-how` 之前），`IMG_SWITCHES` 加一項，`renderImage` 在伺服器沒有這個鍵時藏這一列（照 `thinking` 的寫法）。三語文字：
  - `field.image.follow`：翻頁後自動翻譯／Translate the next page automatically／ページをめくったら自動で翻訳
  - `detail.image.follow`：按 Alt+P 翻了畫面上的圖之後，換頁會自動翻新的一頁，再按一次 Alt+P 結束。每一頁都會用掉一次圖片翻譯。／After Alt+P, each new page is translated automatically until you press Alt+P again. Every page uses one image translation.／Alt+P のあと、ページをめくるたびに自動で翻訳します。もう一度 Alt+P で終了。ページごとに画像翻訳を 1 回使います。
- 腳本：`imageBlockOf` 多帶 `follow`（`settings.image.follow !== false`，舊伺服器沒有這個鍵＝true）；`imageSettingsView`／`imageCacheView` 跟著帶；圖片模組的 `view.follow`。跟讀中讀到 `follow === false`（`activate` 讀回設定時）→ `followEnd('off')`。
- 腳本三語訊息：`imgFollowOn`（翻頁後會自動翻譯；再按 Alt+P 結束／Pages will be translated as you turn them. Press Alt+P again to stop.／ページをめくると自動で翻訳します。Alt+P でもう一度押すと終了。）、`imgFollowOff`（分享已停止，自動翻譯結束／Sharing stopped; automatic translation ended.／共有が停止したため、自動翻訳を終了しました。）。
- 懸浮球面板那一列的開關：`pageOn()` 改成「有作用中的紀錄**或** `follow`」。

### E. 不變的東西

- 沒在跟讀時（設定關掉、或用游標「譯」按鈕）所有行為逐字相同；既有測試的斷言不改（因為設定預設開、測試環境的設定快照沒有 `follow` 鍵而會進跟讀的既有 Alt+P 測試，如果因此多出 rAF 或多送請求：在那些測試的設定裡明寫 `follow: false` 屬於「形狀跟著新欄位調整」，要在回報列出改了哪幾條、為什麼）。
- 圖片段 `setTimeout(` 仍恰好 6 個（跟讀的節奏全部在 rAF 的 `tick()` 裡用 `performance.now()` 比）；不加 `setInterval`；`diag('img-follow',…)` 只帶布林與數字。
- 腳本不記結果：藏起來的 tab 紀錄是同一筆紀錄本身，不是另外存一份。
- 伺服器的圖片翻譯流程不改（只多一個設定鍵）。

## 涉及檔案

- `yakuru/userscript/translate.user.js`：純邏輯段（常數、`imageBlockOf`／`imageSettingsView`／`imageCacheView`）、三語訊息、圖片模組（`wake`、`tick`、`followTick`、`followEnd`、`togglePage`、`send`、`idle`／`drop` 的接點、`onTabAct`、`tabPeek`、`tabGrab` 抽共用換算、`tabMaybeStop`、`tabStop`、`pageOn`）、版本號。
- `yakuru/config.js`、`yakuru/settings.html`。
- 測試：`userscript-image.test.js`（新測試＋形狀）、`settings-i18n.test.js`（:3247–3401 的鍵數、順序、switches、對照表）、`config.test.js`（:1756–1825）、`userscript-static.test.js`（版本）、其餘版本樣本檔。
- `yakuru/package.json` 0.16.19；腳本 0.15.78；`SHELL_VERSION` 不動。

## 測試方式

單元（先寫會失敗的）：

1. Alt+P 翻了一張讀得到的 canvas → 進跟讀（`pageOn()` 為 true、懸浮球旁提示一次）。canvas 內容換了 → 舊譯圖收掉；連續兩次取樣相同後自動送出新的一頁、裝上譯圖。全程沒有第二次按鍵。
2. 新的一頁還在變（每次取樣都不同）→ 不送；穩定後才送。
3. 換頁後又換回原本那一頁 → 會再送（腳本不記結果；伺服器有快取）。同一頁沒換 → 不重送。
4. 翻出來沒有字（`imgNoText`）的那一頁不會自動重試；再翻下一頁照常自動翻。
5. 再按 Alt+P → 還原、跟讀結束、rAF 迴圈停（閒置沒有 rAF）。
6. `<img>` 換 `src`（同一個元素）、換成新的 `<img>` 元素（舊的被移除，新的在同一個位置）→ 都會自動翻；新的圖還沒載完不送。
7. 範圍：跟讀中畫面別處出現一張夠大的圖（不在 anchors、和範圍重疊不到一半）→ 不翻。
8. 連續 20 次取樣沒有候選 → 取樣間隔變 2000 ms；候選出現後恢復 500 ms。
9. 設定 `image.follow: false` → Alt+P 不進跟讀，行為和 0.15.77 相同。跟讀中設定被關 → 結束。舊伺服器（設定沒有這個鍵）→ 當成開。
10. 全螢幕、播放器打開 → 跟讀結束。站內換頁：anchor 還在 → 繼續並自動翻新頁；anchor 都不在 → 結束。
11. 分享分頁：譯圖裝上後按方向鍵 → 疊層藏起來（不是刪掉）；串流畫面兩次取樣相同而且和原頁不同 → 舊紀錄 `drop`、自動擷取（重用串流，不再呼叫 `getDisplayMedia`）並翻新頁。
12. 分享分頁：使用者動了但畫面沒換 → 疊層顯示回來，沒有新的請求。
13. 分享分頁：跟讀期間沒有作用中的 tab 紀錄時串流不停；按 Alt+P 還原 → 串流停。使用者從瀏覽器停止分享 → 跟讀結束、提示一次。
14. 分享分頁沒在跟讀（設定關）→ 使用者一動照舊 `drop`。
15. `tabPeek` 和 `tabGrab` 對同一格畫面、同一個元素算出的裁切區相同。
16. 設定頁：新的一列、三語文字、伺服器沒有這個鍵時藏起來；`config.js` 預設值、驗證、壞值退保守值。

審查後補的單元測試：

17. 藏著的 tab 紀錄：藏起來之後連跑好幾格定位（`check`／`place`）疊層仍然是藏的；`tabPeek` 取樣時疊層是藏的。
18. 站內換頁由 `tick()` 自己發現（沒有其他事件叫醒）、anchor 還在 → 下一格照樣排了、之後新頁自動翻。
19. 跟讀中 `pageActive` 是空的三種情況（沒有字的那一頁之後、兩頁之間、tab 疊層被藏著）再按 Alt+P → 都是結束跟讀（回 `'restored'`、沒有新的請求、藏著的紀錄也收掉、串流停）。
20. 穩定判斷：處理過 A 之後取樣依序是 B、A、B → 最後那個 B 不能直接送（兩個 B 不緊鄰）；B、（候選消失一輪）、B → 也不能送；B、B → 送。
21. 分享分頁晚換頁：使用者按鍵 → 藏起來；3 秒內畫面都和原頁相同 → 顯示回來；之後（沒有任何使用者事件）畫面換了 → 在第 2／5／10 秒的補看發現 → `drop`、自動翻新頁。補看時畫面沒換 → 立刻顯示回來、沒有請求。三次都沒換之後不再補看。
22. `pageCandidates` 回傳的 canvas 候選帶簽章，`followTick` 一輪取樣對每張 canvas 只讀一次像素。

Edge（覆蓋版＋測試伺服器）：

- 讀得到的閱讀器（comic-walker、zebrack、pixiv コミック 之類至少兩站）：按一次 Alt+P，之後連翻 4–5 頁，每頁都自動出譯圖；快速連翻 3 頁只翻停下來的那一頁；翻到沒有字的頁不卡住；再按 Alt+P 結束後翻頁不再翻。假 Claude（看流程）＋真 Claude 至少兩頁（看實際等待時間與畫面）。
- 設定頁新的一列三語、開關存得起來。
- 分享分頁（少年ジャンプ＋）：要使用者按允許 → 做完後開 T 卡請使用者試（按一次 Alt+P、允許、連翻幾頁）。

## 審查紀錄

- Codex plan-review（needs-attention，6 條全採納）：①藏起來的疊層下一格會被 `placeOverlay` 顯示回來 → `held` 時維持藏；②`tick()` 遇到站內換頁直接返回、不再排下一格 → 跟讀還在就 `wake()`；③再按 Alt+P 的結束不能靠 `pageActive` → `togglePage` 先看 `follow`；④分享分頁晚換頁會被舊譯圖蓋住 → 藏滿 3 秒才顯示回來＋之後 2／5／10 秒補看，剩下的寫成已知限制；⑤「連續兩次相同」的記法不保證緊鄰 → 每張記 `{key, round}`；⑥`pageCandidates` 沒有回傳簽章 → 帶在候選上。

## 不做什麼

- 不預先翻還沒顯示的下一頁（讀不到）。
- 整頁重新載入之後不自動恢復跟讀（要再按一次 Alt+P）。
- 腳本端不存譯圖。
- 擷取解析度、譯文框不準的問題另案處理（實驗中）。
- 語音字幕、網頁翻譯不動。
