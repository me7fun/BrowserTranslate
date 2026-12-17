> 沒採用：計畫審查時否決，結論見 docs/knowledge/decisions/tab-follow-element-capture.md

# 分享分頁跟讀減少誤藏與捲動重送（S＋C′）實作計畫

> Antigravity CLI 規劃草案（codex-dispatch plan-architect）。conversation：c241b679-a8cd-4fb7-aea6-9839b4d59f6f；產出：2026-12-14T02:38:06.366Z；耗時 408s。
> 草案由 Antigravity 產出；Claude 修訂了兩處：①DOM 訊號只算「動到被追蹤那一頁的元素或它的上層」的變動（步驟 3），避免閱讀器工具列、廣告的變動也讓譯圖藏起來；②「翻頁模式中途切換」明列為往危險方向的已知限制（風險段）。行號是草案讀碼時的位置，實作時以函式名為準。
> 需求：## 既有知識 - 搜「分享、tab、capture、canvas、疊圖」→ 命中 docs/knowledge/pitfalls/overlay-on-third-party-images.md 第 4 節與 decisions/manga-two-stage.md：都沒寫「藏譯圖才能看底下」的代價，也沒評估 Element Capture。影響：無既有結論可沿用。 - 舊計畫：plans/do…

## 既有知識
- 搜「分享、tab、capture、canvas、疊圖」→ 命中 docs/knowledge/pitfalls/overlay-on-third-party-images.md 第 4 節與 decisions/manga-two-stage.md：都沒寫「藏譯圖才能看底下」的代價，也沒評估 Element Capture。影響：無既有結論可沿用。
- 舊計畫：plans/done/yakuru-tab-capture.md（:48、:104「用使用者動了代替畫面換了，會多收」）、plans/yakuru-page-follow.md C 段（:124–135）與審查第④條（:210）：跟讀中改成「藏滿 3 秒才顯示回來＋2／5／10 秒補看」，為防「網站晚一點才換頁，舊譯圖蓋在新頁上」。影響：沿用這個安全目標，只改觸發條件。

## 目標
修正分享分頁路徑（如少年ジャンプ＋）跟讀時的兩項體驗與額度問題，同時維持「不留舊譯圖在新頁上」的安全方向、且不改變讀得到 canvas 的網站（comic-walker、heros-web）行為：
1. **S（位移不重送）**：`followOne` 比對藏著的 tab 紀錄時，若畫面指紋相同、僅元素位置位移超過 `TAB_FULL_TOL`，改為更新記下的位置並按「沒換頁」處理，不再 `drop`／`followForget`／重送伺服器。
2. **C′（學到才信任）**：每個跟讀中的分享分頁閱讀器維護「翻頁時 DOM／方框會變」狀態（初始未知 → 走現行為）。當藏起來比對確認真的換頁，且從該次使用者動作到確認換頁間有監看到閱讀器容器 DOM 變動或譯圖蓋住元素的方框改變，才升為「已確認」；已確認後使用者動了不再立刻藏，改由上述 DOM／方框訊號觸發藏與後續 2／5／10 秒補看。原地重畫閱讀器維持未知；跟讀結束或容器不在時清除狀態與監看。

## 涉及檔案
- `yakuru/userscript/translate.user.js`：
  - 標頭 `@version`（第 4 行）與 `VERSION`（第 33 行）：`0.15.78` → `0.15.79`（不動 `[shell-begin]`～`[shell-end]` 區段、`SHELL_VERSION` 與 `SHELL_NEEDED`）。
  - `startImage` 內的跟讀與分頁路徑：`followStart`、`followEnd`、`tabCleanup`、`navCheck`、`check`、`followTick`、`followOne`、`onTabAct`，以及新增的容器監看與方框訊號小函式（`watchTabDom`、`tabDomStop`、`followDomAlive`、`onTabDom`、`followTabBox`）。
- `yakuru/package.json`：
  - `version`（第 3 行）：`0.16.20` → `0.16.21`（直接手改，不用 `npm version`）。
- `yakuru/test/userscript-static.test.js`：
  - 版本斷言（第 87、282–283 行）更新為 `0.15.79`（並檢查無 `0.15.78` 殘留）。
- `yakuru/test/userscript-image.test.js`：
  - 調整既有測試 `跟讀 [21]`（第 4611–4651 行），並新增 S 與 C′ 各狀態單元測試。
- 其他測試或樣本檔（若有寫死 `0.15.78` 或 `0.16.20`，實作前以全 repo 搜尋確認）`(未驗證)`。

## 步驟

### 1. 量測基準大小與盤點既有版號位置
- 實作前先量 `yakuru/userscript/translate.user.js` 目前 UTF-8 位元組數 `(未驗證)`，並確認 repo 內所有出現 `0.15.78`／`0.16.20` 的位置 `(未驗證)`。
- 備註：目前程式內 `LOADER_MAX_CODE_BYTES`（`yakuru/userscript/translate.user.js:6244`）與 `USERSCRIPT_MAX_BYTES`（`yakuru/server.js:96`）皆為 `2 * 1024 * 1024`，但仍嚴格精簡程式碼與註解，確保增量極小並對照 524,288 位元組回報實測增量（相容舊安裝外殼上限）。

### 2. 在 `follow` 狀態加入 C′ 欄位與容器監看生命週期（`yakuru/userscript/translate.user.js`）
- `followStart`（第 13455–13467 行）建立的 `follow` 物件新增四個欄位：`domTrust: false`（`false`＝未知、`true`＝已確認）、`domMo: null`、`domRoot: null`、`learn: null`（單次使用者動作的學習視窗 `{ dom, box, ents }`）。
- 新增三個小函式，僅在 `follow.tab === true` 時啟用（確保可讀 canvas 網站零開銷、零行為變化）：
  - `tabDomStop()`：若 `follow` 存在，將 `follow.domMo` `disconnect()`（包 `try/catch`），並重設 `domMo = null`、`domRoot = null`、`domTrust = false`、`learn = null`。
  - `followDomAlive()`：若 `follow && follow.domRoot && follow.domRoot.isConnected === false`，立刻呼叫 `tabDomStop()`（容器已離線就不信任，退回現行為；下輪 `followTick` 的 `followGone()` 亦會結束跟讀）。
  - `watchTabDom()`：當 `!dead && follow && follow.tab && follow.root && follow.root.isConnected !== false` 且 `!follow.domMo && Observer` 時，建立 `new Observer(onTabDom)`，對 `follow.root.shadowRoot || follow.root` 呼叫：
    ```js
    follow.domMo.observe(follow.root.shadowRoot || follow.root, {
      childList: true, attributes: true, attributeFilter: ['style', 'class'], subtree: true,
    });
    ```
    並記 `follow.domRoot = follow.root`；條件不再成立時呼叫 `tabDomStop()`。
- 接點：
  - `followStart` 結尾呼叫 `watchTabDom()`；`followTick` 第 13767 行 `if (kind === 'tab') { follow.tab = true; watchTabDom(); }`。
  - `followEnd`（第 13471 行）與 `tabCleanup`（第 14021 行）在把 `follow = null` 之前先呼叫 `tabDomStop()`。
  - `navCheck`（第 12515 行，SPA 換網址但 `followHere()` 成立時）清除 `follow.learn = null` 並呼叫 `followDomAlive()`。

### 3. 實作 DOM 與方框訊號處理（`onTabDom` 與 `followTabBox`）
- `onTabDom = g((records) => { ... }, 'img-tab-dom')`：
  - 若 `!follow || !follow.tab`，直接返回；先呼叫 `followDomAlive()`，若 `follow.domMo` 已清掉則返回。
  - 過濾 `records`：目標非 Yakuru 自身節點（`!/^yakuru-/.test(String(r.target.id || ''))`），**而且**動到的是被追蹤那一頁的元素或它的上層才算有效 DOM 訊號——`attributes` 記錄要 `r.target === ent.img || r.target.contains(ent.img)`；`childList` 記錄要 `r.target.contains(ent.img)`，或 `removedNodes` 裡有節點等於或包含 `ent.img`（對某一個 `kind === 'tab' && phase === 'done'` 的 `ent` 成立即可；學習視窗內以 `follow.learn.ents` 為準）。閱讀器工具列、廣告、懸停提示這類旁支的變動不算。這個過濾在學習與已確認兩種狀態都用同一套。
  - 若 `!follow.domTrust`（未知）：若有 `follow.learn`，設 `follow.learn.dom = true`。
  - 若 `follow.domTrust`（已確認）：對所有 `ents.values()` 中 `ent.kind === 'tab' && ent.phase === 'done'` 的紀錄，僅在 `!ent.held || ent.peeking` 時呼叫 `followHold(ent, performance.now())`（已經在完整 `held` 中就不重設 `heldAt` 或清空 `follow.last`，避免翻頁動畫連發 `style` 變動打斷兩輪穩定收斂）。
- `followTabBox(ent)`：
  - 在 `check(ent)`（第 12478–12483 行）執行：
    - 若 `ent.kind === 'tab' && ent.phase === 'done' && follow`：先呼叫 `followDomAlive()`。
    - 若 `check(ent)` 因 `ent.img.isConnected === false` 或 `swapChanged(ent)`（canvas 內部尺寸或方框寬高變化）即將 `drop(ent, ...)`，且 `follow.learn && follow.learn.ents.has(ent)`，先記下 `follow.learn.dom = true`（移除）或 `follow.learn.box = true`（尺寸變化）。
    - 若未被 `drop` 且 `tabMovedFrom(ent)` 為真：
      - 未知且 `follow.learn && follow.learn.ents.has(ent)` → 設 `follow.learn.box = true`。
      - 已確認且 `(!ent.held || ent.peeking)` → 呼叫 `followHold(ent, performance.now())`（緊接的 `place(ent)` 會因 `ent.held` 立刻維持藏著）。

### 4. 修改 `onTabAct`（未知照舊並開啟學習視窗；已確認不立刻藏）
- 修改 `onTabAct`（第 14038–14049 行）：
  - 先呼叫 `followDomAlive()`。
  - `unsent` 照舊 `tabAbandon`；非跟讀或 `ent.phase !== 'done'` 照舊 `drop(ent, 'user')`。
  - `follow && ent.phase === 'done'`：
    - 若 `!follow.domTrust`（未知）：照現行為呼叫 `followHold(ent, performance.now())`，並收集這批被藏的 `ent` 到 `held`。
    - 若 `follow.domTrust`（已確認）：**不呼叫 `followHold`**（疊層維持顯示，且因沒走過 `followHold → followShow`，`ent.shownAt` 維持 `0`，2／5／10 秒補看也不會觸發）。
  - 若 `held.length > 0`（未知狀態下啟動了新一次動作藏層）：先呼叫 `follow.domMo.takeRecords()`（包 `try/catch`）清掉動作前的殘留變動，再設 `follow.learn = { dom: false, box: false, ents: new Set(held) }`。

### 5. 實作 S 與 C′ 學習確認（`followOne` 與 `followTick`）
- 修改 `followOne` 的 `if (held)` 區塊（第 13794–13803 行）：
  ```js
  if (held) {
    const changed = followDiff(key, ent.sig);
    const moved = tabMovedFrom(ent);
    if (moved && follow.learn && follow.learn.ents.has(ent)) follow.learn.box = true;
    if (!changed) {
      if (moved) ent.at = tabBoxOf(el).rect;
      if (ent.peeking || now - ent.heldAt >= FOLLOW_HOLD_MS) followShow(ent, now);
      return;
    }
    ent.peeking = false;
    if (!stable) return;
    if (follow.learn && follow.learn.ents.has(ent)) {
      if (follow.learn.dom || follow.learn.box) follow.domTrust = true;
      follow.learn = null;
    }
    drop(ent, 'swapped');
  }
  ```
  - **S 效果**：內容指紋相同（`!changed`）且僅位置移動（`moved`）時，更新 `ent.at` 為目前方框副本並走「沒換頁」分支，不 `drop`、不 `followForget`、不重送；頁面不整張可見時 `tabPeek` 仍回 `null`、`followOne` 提前返回維持藏著，直到回到整張可見才比對。
  - **C′ 學習（同元素換圖）**：`changed && stable` 確認真的換頁時，若 `follow.learn` 記錄到 `dom || box` 訊號即設 `follow.domTrust = true`；若兩者皆 `false`（原地重畫）則 `domTrust` 維持 `false`。
- 補充 **C′ 學習（換新元素／舊頁滑出視窗）**：
  - 在 `followTick`（第 13756 行 `if (!go.length ...)` 之後）：若 `follow.learn && go.some((x) => x.p.unreadable)`，表示舊頁在動作後被移除或滑出畫面、新頁已穩定即將翻頁，同樣依 `if (follow.learn.dom || follow.learn.box) follow.domTrust = true;` 結算並清掉 `follow.learn = null`。
  - 在 `followTick` 迴圈結束後（無新頁啟動時）：若 `follow.learn` 中所有 `ents` 都仍在 `ents`、皆 `!e.held` 且 `e.peekN >= FOLLOW_PEEKS.length`（3 秒＋三次補看皆確認沒換頁），將 `follow.learn = null` 避免殘留。
- **時間常數與等待說明**：
  - **不新增任何時間常數**，亦不新增 `setTimeout`（維持 `userscript-static.test.js:549` 圖片段恰好 6 個 `setTimeout` 與 0 個 `setInterval` 的靜態限制）。
  - 沿用的 `FOLLOW_HOLD_MS`（3000 ms）與 `FOLLOW_PEEKS`（2／5／10 秒）：在未知狀態下（以及已確認狀態下收到 DOM／方框訊號後）替「網站非同步抓取並重繪新頁（無可觀測完成事件）」這個狀態條件代打，確保晚換頁時不會讓舊譯圖留在新頁上；已確認狀態下無 DOM／方框訊號時不進入此等待。

### 6. 更新版號並量測腳本增量
- 更新 `yakuru/userscript/translate.user.js`（`@version` 與 `VERSION`：`0.15.78` → `0.15.79`）、`yakuru/package.json`（`0.16.20` → `0.16.21`）、`yakuru/test/userscript-static.test.js`（版號斷言）及其他寫死版號的測試 `(未驗證)`。
- 確認 `yakuru/userscript/translate.user.js` 維持 LF 換行（無 CR），並量測實作前後 UTF-8 位元組數差值。

### 7. 補齊與調整單元測試（`yakuru/test/userscript-image.test.js`）
- 修改 `跟讀 [21]`，並新增涵蓋 S 與 C′ 各狀態的獨立測試案例（詳見「測試方式」）。

## 測試方式

### 自動化測試
在 `yakuru/` 目錄執行完整測試套件：
```powershell
npm test
```
（會執行 `node --test test/*.test.js`，包含 `userscript-image.test.js`、`userscript-static.test.js`、`make-release.test.js` 等全部測試。）

`yakuru/test/userscript-image.test.js` 需覆蓋的案例：
1. **調整 `跟讀 [21]`**：保留未知狀態的「3 秒顯示回來＋2／5／10 秒補看發現晚換頁／沒換頁只補看 3 次」驗證，並補驗已確認狀態下「無 DOM／方框訊號的操作不藏、不排 2／5／10 秒補看；有 DOM 訊號後沒換頁才跑 2／5／10 秒補看」。
2. **S — 捲動不重送**：分享分頁跟讀中（未知與已確認狀態皆測），`wheel`＋元素 `top`/`left` 位移超過 `TAB_FULL_TOL`（仍整張可見、內容指紋不變）→ 不 `drop`、不 `followForget`、請求數不增、滿 3 秒後疊層回到新位置且更新記下的位置（之後不重覆藏）；對照：寬高改變超過容許仍 `swapped` 收掉。
3. **C′ — 未知 → 已確認**：
   - 使用有容器的閱讀器結構（例如 `readerBox` 或雙頁 `giga`，確保 `follow.root` 非 null），驗證容器 `MutationObserver` 以 `{ childList: true, attributes: true, attributeFilter: ['style', 'class'], subtree: true }` 監看。
   - 訊號 A（DOM 變動）：按鍵藏層 → 觸發容器 `MutationObserver`（子樹增減或 `style`/`class` 變動）＋換頁穩定 → 升為已確認（含同元素換內容，以及換新元素／舊頁滑出兩種閱讀器模式）。
   - 訊號 B（方框改變）：按鍵藏層 → 元素方框位移＋換頁穩定 → 升為已確認。
   - 反例：動作前的殘留變動（被 `takeRecords()` 清掉）或只有 DOM 變動但**沒換頁**，不可升為已確認。
4. **C′ — 原地重畫維持未知**：按鍵藏層 → 無 DOM 變動、無方框改變、內容原地換成新頁並翻好 → 狀態維持未知；下一頁再點空白或按鍵仍立刻藏並走 3 秒＋2／5／10 秒補看。
5. **C′ — 已確認後點空白／滾輪不藏**：升為已確認後，發送 `pointerdown`（空白處）、`wheel`、`keydown`（無 DOM 與方框變化）→ 疊層全程維持 `shown(ov) === true`，推進 > 17 秒零閃爍、零新請求。
6. **C′ — 已確認後 DOM 變動／方框改變才藏**：
   - 觸發容器 `MutationObserver` → 立刻藏層；若內容換了並穩定則自動翻新頁（重用串流）；若動畫連發多次變動不打斷兩輪穩定；若內容沒換則 3 秒後顯示回來並執行 2／5／10 秒補看。
   - 元素方框改變 → 立刻藏層，內容換了翻新頁、沒換走 S 更新位置並顯示回來。
7. **頁面不整張可見時**：
   - 疊層藏著期間頁面位移到部分不可見（如 `top: -100`）→ `tabPeek` 回 `null`，疊層維持藏著不誤顯示、不重送、不誤判確認換頁；滾回整張可見（即使位置位移）且內容相同 → 走 S 更新位置並顯示回來、不重送；若內容已換並穩定 → 正常翻新頁。
   - 已確認狀態下捲動導致方框改變並部分不可見 → 立刻藏層並維持藏著，直到滾回整張可見再比對。
8. **清理與隔離**：
   - 跟讀結束（再按 Alt+P、串流停止、全螢幕、換頁離開）與容器移除／隱藏 → 容器 `MutationObserver` 必已 `disconnect()`；容器離線後未到下輪 `followTick` 前若使用者動作，已退回未知行為。
   - 既有可讀 canvas 測試（`[1]`–`[10]`、`[26]`–`[28]`、`[50]`–`[54]`）全數通過，且不建立容器 `MutationObserver`。

### 真機人工驗收
依專案驗收規範，使用 Edge 搭配本機測試伺服器實測少年ジャンプ＋（需使用者手動按分享分頁允許）：
- 開始跟讀翻好第一頁 → 翻一頁讓閱讀器學成「已確認」→ 滑鼠點空白處與無效滾輪，確認譯圖不藏、之後 2／5／10 秒不閃。
- 在頁面上捲動位置，確認不會把同一頁重送伺服器（檢視伺服器日誌無重複 Claude 請求）。
- 正常翻下一頁仍自動隱藏舊譯圖並翻譯新頁；結束跟讀後無殘留監看。
- 抽測一個讀得到 canvas 的網站（comic-walker 或 heros-web）確認跟讀行為無變化。

## 不做什麼
- 不實作或試驗 Element Capture（`restrictTo`），另案處理。
- 不修改伺服器端程式、設定檔或設定頁（`yakuru/server.js`、`yakuru/config.js`、`yakuru/settings.html` 皆不動）。
- 不新增時間常數、不新增 `setTimeout`／`setInterval`，不改動 `[shell-begin]`～`[shell-end]` 外殼區段與 `SHELL_VERSION`。
- 不改動 `tabRecheck`（裝上譯圖前的方框比對規則，保留 Codex #1 測試行為）與非跟讀模式的分享分頁行為。
- 不改動讀得到 canvas／`<img>`／blob／bg 的跟讀與判定流程。

## 風險與未知
- **容器 DOM 雜訊導致誤藏**：若某些分享分頁閱讀器的 `follow.root` 內含有持續變動 `style`／`class` 的計時器、廣告或滑鼠懸停工具列，已確認後該雜訊仍會觸發藏層比對（往安全方向多藏，不會留舊譯圖在新頁上，且不重送）。
- **單頁結構沒有容器（`follow.root === null`）**：當閱讀器單頁 canvas 的所有單子節點外包層一路直達 `body` 時，`followRootOf` 回 `null`，無法掛容器 `MutationObserver`；此時僅能靠方框改變學習與觸發，若該閱讀器翻頁時方框也不變，則維持未知、永遠走現行為（安全，不退化）。
- **翻頁模式中途切換**：若閱讀器第一頁（例如封面單頁→跨頁）翻頁時有 DOM／方框訊號而升為「已確認」，但後續跨頁改採完全無 DOM 變動、無方框移動的原地重畫，已確認後將無法靠使用者動作自動藏層（僅能在下次 DOM／方框變動或手動 Alt+P 時察覺）；此為 C′ 假設的固有邊界，**往危險方向（舊譯圖留在新頁上）的已知限制**，寫進 `followOne`／`onTabAct` 的註解與 `plans/yakuru-page-follow.md` 的已知不處理清單。
- **上層元素的雜訊**：過濾後仍算數的是「頁面元素上層」的 `style`／`class` 變動；若閱讀器把選單開關、滑鼠懸停狀態寫在上層容器的 class 上，已確認後仍會藏一次（安全方向）。少年ジャンプ＋實機驗收時要看點空白、移動滑鼠會不會觸發。
- **腳本位元組大小上限**：目前 `yakuru/userscript/translate.user.js` 實際位元組數尚未於本次唯讀規劃實測 `(未驗證)`；雖新版載入器與伺服器已放寬至 2 MiB，若仍有 524,288 位元組舊外殼相容需求，實作後須以實測位元組數確認是否逼近或超過門檻。
- **未知的硬編碼版號測試**：除 `yakuru/test/userscript-static.test.js` 外，若有其他測試檔硬編碼 `0.15.78` 或 `0.16.20` `(未驗證)`，須於實作時全 repo 搜尋並一併更新。

## 計畫審查紀錄
- 獨立代理審計畫（Codex 週額度未恢復，照專案規則改由獨立代理審）：結論 needs-attention。
- **C′ 不採用。** 審查舉出的反例都會讓舊譯圖留在新頁上：①閱讀器選單列蓋到頁面也會讓畫面指紋改變，和上層 class 變動一起被當成「確認換頁＋DOM 訊號」，一次巧合就永久信任、沒有降級；②`go` 路徑不驗證內容真的換了（Ctrl＋滾輪縮放後同頁重送、跨頁另一半被 `tabAbandon` 後進 `go` 都會升級）；③方框訊號和擷取時的 `ent.at` 比，動作前就有的位移被算成這次動作的訊號；④`follow.root` 可能只是第一頁的外包層，之後的頁不在監看範圍卻共用信任；⑤學習視窗跨兩次動作互相誤認。另有兩處照字面實作會永遠學不成（`watchTabDom` 停用條件歧義、同一手勢連發事件洗掉訊號）。這是「用規則猜持續狀態」的典型，補條件不會收斂。
- **S 單獨做**，照審查加嚴：位置動了的情況要「緊鄰兩輪取樣的鍵相同而且都和 `ent.sig` 沒差」才更新 `ent.at` 並放行。屬小改，不另寫計畫。
- 事實修正：腳本現為 1,143,659 位元組，上限是 2 MiB（不是 524,288）；`0.15.78` 另寫死在 `userscript-browser.test.js:504`、`userscript-google.test.js:13-14`、`userscript-image.test.js:1215、1226`、`userscript-live.test.js:2333`、`userscript-plamo.test.js:67`、`userscript-script-gate.test.js:32、58`。
- 譯圖閃動的正解改試 Element Capture（`restrictTo`），另案試驗。
