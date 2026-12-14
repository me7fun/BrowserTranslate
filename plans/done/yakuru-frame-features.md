# 同源大型 iframe 啟用完整翻譯功能實作計畫（Yakuru 0.15.54）

> Antigravity CLI 規劃草案（codex-dispatch plan-architect）。conversation：73d8ff01-e7b5-4568-887d-4431d2ae0b5c；產出：2026-12-11T13:04:38.083Z；耗時 454s。
> 草案僅供 Claude 審閱修訂，並需經 Codex plan-review 後才作為實作依據。
> **Claude 修訂**：①拿掉「框由大變小時暫停四個功能」整塊（原步驟 4 的 syncLarge 狀態機、監聽 window.top resize、pagehide 清理，原步驟 5 四個模組的 setFramePaused、原測試新增 5 的大→小、setFrameLarge(false)/onFrameHide）——fancybox 這類詳細頁不會由大變小；已啟動的功能只在使用者於框內操作時才連線，留著無害；拿掉後不必改四個功能模組、也不會在外層視窗留下監聽。②補「使用者決定」：A126 由使用者在 2026-12-11 指定範圍＝同網域、佔畫面一半以上的內嵌框裡，反白、圖片「譯」、輸入框、Alt+A 都要能用；50% 是使用者給的產品規則，不是調出來的數字。③T20（字幕位置，腳本 0.15.54）會先推送；本計畫與 A125（Prime 廣告後對齊）一起出下一版 0.15.55——內文寫的 0.15.54 一律以 0.15.55 為準。

## 機制筆記
- 系統與職責：網頁內嵌框（iframe）裡的腳本啟動規則——框架平常睡著，只在外層整頁翻譯時領 sid 跟著翻；反白、圖片、輸入框、寫作、快捷鍵只在最上層啟動。
- 症狀所在：鋼彈卡片站點卡片開的 fancybox 詳細頁（同網域、佔滿視窗的 iframe）裡，Alt+A、反白、圖片「譯」都沒反應；只有從外層按懸浮球「翻譯這一頁」會連框一起翻（Edge 截圖確認）。
- 現況為何如此：plans/imt-lite-web-embedded.md 為了廣告框架不讀設定、不連線、防網頁偽造訊息白耗額度，刻意讓框架只做跟隨翻譯；焦點在框內時按鍵、選取都發生在框自己的文件，外層收不到。
- 改什麼、牽動誰：框架啟動片段（frameBootMain，不在外殼）多一條「同源＋大框架」啟動路徑；startBrowser 框架分支在大框架時啟動四個功能；startWebpage 框架模式多一個 Alt+A 轉發；frameProto 多一種 toggle 訊息與 FRAME_CAPS。牽動：外層 onFrameHello、frameGrant/follow、舊版協定相容測試、三組「iframe 不啟動」測試（改成只鎖跨網域與小框）。
- 怎麼驗整個系統：既有網頁翻譯與框架跟隨測試全過＋新增測試（見測試方式）＋外殼雜湊不變；Edge 真機：鋼彈卡片詳細頁四種功能、連開多張卡片、一般有廣告 iframe 的網站沒有多出按鈕或連線。
> 需求：需求（Yakuru Tampermonkey 腳本 yakuru/userscript/translate.user.js，0.15.54 起；唯讀出計畫草案）：同網域的大型 iframe（例：https://www.gundam-gcg.com/jp/cards/index.php 點卡片開的 fancybox 詳細頁 iframe，src 同網域、佔滿視窗）裡，反白翻譯、圖片翻譯「譯」按鈕、輸…

I am researching the frame protocol, shell constraints, and feature module entry points in `yakuru/userscript/translate.user.js` and its test suite.
Feature module analysis is complete; waiting for the frame protocol, shell constraints, and test suite findings.

## 目標

讓與最上層視窗**同源**（`location.origin` 相同、可讀取 `window.top` 且為合法 `http:`/`https:` origin）且**視窗面積達外層視窗 50% 以上**（載入時與 `resize` 時動態判斷）的 iframe（例如 fancybox 卡片詳情燈箱），在無需重裝外殼（維持 `SHELL_VERSION = 4`、`SHELL_NEEDED = 3`、`yakuru/test/fixtures/shell-hash.json` 不變）的前提下，自動啟用與外層一致的完整功能：

- 啟動反白翻譯（`startSelection`）、圖片翻譯（`startImage`）、輸入框翻譯（`startInput`）、寫作輔助（`startWrite`），依既有 `settingsCache` 與觸發時 `/api/settings` 設定運作。
- 在框架內按 `Alt+A` 時，經由防偽造驗證轉發給最上層觸發 `toggle('key')`，沿用既有的 `sessBegin` / `pingFrames` / `frameGrant` / `frameFollow` 流程把 `sid` 發回框架，避免框架自行開第二套整頁翻譯造成重複。
- 框架內維持**不顯示懸浮球**、不註冊 `GM_registerMenuCommand`、不啟動字幕/直播/設定頁、不主動查新版。
- 跨網域或面積不足 50% 的小框架（廣告、追蹤框架）行為完全不變：不讀 `settingsCache`、不連線、不掛功能監聽器。
- 完整涵蓋：fancybox 移除/重建 iframe、外層已在翻譯時開啟新大框架、框架 `resize` 由小變大與由大變小、多個大框架、設定讀取次數控制，以及與既有 `frameMsg` / `FRAME_CAPS` / `frameSessionLive` 協定的前後相容。

## 涉及檔案

### 程式碼（核心修改僅單檔，外殼零變動）
- yakuru/userscript/translate.user.js
  - 版本號：`L4` `@version`、`L27` `VERSION`（升至 `0.15.54`）；`L33` `SHELL_NEEDED`（維持 `3`）；`L5378` `SHELL_VERSION`（維持 `4`，三段 `[shell-begin]`…`[shell-end]`：`L5368–L5604`、`L6160–L6811`、`L18448–L18459` **完全不動**）。
  - 框架協定與純邏輯：`L3923–L3940`（`frameProto()` 解構與常數）、`L3954–L4044` `frameProto()`（`FRAME_CAPS` `L3962`、`frameSizeOk` `L3982`、`frameMsg` `L3998–L4003`、`frameMsgOf` `L4007–L4015`、`frameSessionLive` `L4026–L4029`）、`L5848–L5876`（`pure` 匯出表）。
  - 框架啟動片段（不屬外殼，透過 `publishFrameBoot` `L6824–L6842` 自動發佈更新）：`L6106–L6148` `frameBootMain(host, proto)`、`L6151–L6153` `frameBootSource()`。
  - 內層瀏覽器入口：`L6844–L6858` `startBrowser(loaderHost)` 的 `window.top !== window.self` 分支。
  - 網頁翻譯模組 `startWebpage(diag, loaderHost, live)`（`L12095–L16517`）：`frame` 狀態初始化 `L12131` / `L12225`、`decide` `L12141–L12144`、`onKeyDown` `L16075–L16087`、`frameAlive` `L16260–L16262`、`frameBigEnough` `L16265–L16276`、`onFrameHello` `L16319–L16325`、`frameFollow` / `frameStop` / `onFrameSid` `L16403–L16482`、監聽器註冊 `L16485–L16501`、公開介面 `L16509–L16516`。
  - 四個附加功能模組（只被呼叫啟動，模組本身不改；下列行號供對照）：
    - `startImage`：`L10384–L10983`（`onMoveFrame` `L10557`、`clearAll` `L10640–L10645`、`setSitePlayerOpen` `L10971–L10974`、回傳 `L10982`）。
    - `startWrite`：`L11048–L11947`（`closePanel` `L11506–L11537`、`onTrigger` `L11853`、`askThenOpen` `L11901`、`setSitePlayerOpen` `L11920–L11928`、回傳 `L11942–L11946`）。
    - `startSelection`：`L16569–L17745`（`closeAll` `L17316–L17334`、`evaluate` `L17355`、`setSitePlayerOpen` `L17720–L17723`、回傳 `L17740–L17744`）。
    - `startInput`：`L17773–L18445`（`abortJob` `L18062–L18074`、`onTrigger` `L18140`、`setSitePlayerOpen` `L18408–L18414`、回傳 `L18433–L18444`）。

### 測試與基準檔案
- yakuru/test/fixtures/shell-hash.json（**不動**；用於驗證外殼雜湊未變）
- yakuru/test/userscript-webpage-pure.test.js（`L1129–L1163`）
- yakuru/test/userscript-loader-thin.test.js（`L70–L207`、`L339–L350`、`L486–L524`、`L567–L604`）
- yakuru/test/userscript-webpage-browser.test.js（`L919–L942`、`L6589–L6598`、`L6600–L6659`、`L7004–L7032`、`L9138–L9180` 及新增整合測試）
- yakuru/test/userscript-selection-browser.test.js（`L252–L268`、`L507–L514`）
- yakuru/test/userscript-input-browser.test.js（`L311–L326`、`L530–L535`）
- yakuru/test/userscript-image.test.js（`L326–L338`、`L518–L524`）
- yakuru/test/userscript-write-browser.test.js（新增大型同源框架與跨網域/小框架測試）

## 步驟

### 1. 確認不改外殼的架構依據
- 外殼的 `bootFrame()`（`L6313–L6499`）將 `frameBootMain` 與 `frameProto` 當成可自動更新的片段（`loader.frameBoot`）執行；`bootLoaderMain(frame)`（`L6503–L6810`）對 `frame` 僅做真值判斷（`if (!frame) scheduleCheck()`、`if (frame) return;`）便原樣傳入 `startBrowser({ ..., frame })`。
- 因此全部變更都落在外殼標記之外：`frameProto`、`frameBootMain`、`startBrowser` 與各功能模組；`SHELL_VERSION` 維持 `4`、`shell-hash.json` 不必異動，現有使用者可透過自動更新直接生效。

### 2. 擴充 `frameProto()` 與純邏輯（`L3923–L4044`、`L5848–L5876`）
- 新增面積判斷常數與純函式（保留在 `frameProto()` 內以維持完全自足，並解構匯出至 `pure`）：
  - `FRAME_LARGE_RATIO = 0.5`。
  - `frameAreaOk(fw, fh, tw, th)`：確認四數皆為有限正數、符合 `frameSizeOk(fw, fh)`（≥ 40×40），並採 `Math.min(w, W) * Math.min(h, H) >= W * H * FRAME_LARGE_RATIO`（以 `Math.min` 夾限，避免窄而極長的側欄 iframe 面積誤判達 50%）。
  - 匯出 `isWebOrigin` 供 `frameBootMain` 檢查 `location.origin`（排除 `'null'` sandbox 等非標準 origin）。
- 擴充 `FRAME_CAPS` 與 `frameMsg` / `frameMsgOf`（嚴守 `v: 1` 相容規範）：
  - `FRAME_CAPS = ['caps', 'toggle']`（舊版 0.15.18 解析器忽略 `caps`，握手完全相容）。
  - 新增訊息類型 `'toggle'`：`frameMsg('toggle', nonce)` 產生 `{ imtLite: 'frame-toggle', v: 1, nonce, caps: FRAME_CAPS.slice() }`；`frameMsgOf` 在 `tag === 'frame-toggle' && isFrameSid(data.nonce)` 時回傳 `{ type: 'toggle', nonce: data.nonce, caps }`（舊版收到回 `null` 安全忽略）。
- 在 `frameProto()` 外新增防偽造憑證解析純函式（供內層使用）：
  - `FRAME_TOGGLE_KEY = 'webFrameToggle'`、`FRAME_TOGGLE_TTL_MS = 5000`、`FRAME_TOGGLE_RETRY_MS = [100, 300]`。
  - `parseFrameToggle(raw)`：解析 `{ nonce, origin, ts }` 並驗證 `isFrameSid(nonce)`、`isWebOrigin(origin)` 與有限數字 `ts`。

### 3. 更新 `frameBootMain(host, proto)`（`L6106–L6148`）
- 嚴守 `userscript-loader-thin.test.js`（`L339–L350`）規範：不新增任何直接 DOM 事件/計時器呼叫或全域計算式存取，沿用現有 3 個 `host.on`（`message`、`load`、`resize`）、1 個 `host.timer`、1 個 `host.clearTimer`。
- 新增內部小工具 `readTopOrigin()` 與 `largeOrigin()`：
  ```js
  const largeOrigin = () => {
    try {
      const o = String(top.location.origin || '');
      if (!isWebOrigin(o) || o !== location.origin) return '';
      return frameAreaOk(window.innerWidth, window.innerHeight, top.innerWidth, top.innerHeight) ? o : '';
    } catch (_) { return ''; }
  };
  ```
  - 跨網域框架存取 `top.location.origin` 立刻拋 `SecurityError` 回傳 `''`，行為與原本 100% 一致（不讀 `settingsCache`、不連線、不排 `resize` 計時器）。
- 啟動與事件整合：
  - 保留開頭 `hello()`；接著執行 `checkLarge()`：若 `!booted` 且 `largeOrigin()` 有值，立即呼叫 `host.boot({ sid: '', n: 0, origin, large: true, caps: peerCaps.slice() })`（設 `booted = true`）。
  - 若外層已在翻譯：
    - 非同步 `postMessage`：`checkLarge()` 先同步喚醒內層並掛好 `onFrameSid`，隨後外層回覆的 `frame-sid` 由 `onFrameSid` 接手 `frameFollow`。
    - 同步 `postMessage`（如假環境測試）或小框架收到 `sid`：`message` 處理 `sid` 時也帶上 `large: !!largeOrigin()` 交給 `host.boot({ sid: m.sid, n: m.n, origin, caps: peerCaps.slice(), large })`，一次啟動同時到位。
  - `load` 與 `resize`：記錄 `const canSameOrigin = !!readTopOrigin()`（跨網域為 `false`）。`resize` 條件改為 `if (!owed && (booted || !canSameOrigin)) return;`——跨網域且 `owed === false` 時第一行返回；同源未啟動框架由小變大達 50% 時，經既有 250ms 防抖 `resizeTimer` 觸發 `hello()` 與 `checkLarge()`。
  - 保留 `booted = true` 後繼續回應 `frame-ping` → `hello()`，讓外層後續開始翻譯或重送 `ping` 時可正常握手。

### 4. 更新 `startBrowser(loaderHost)` 的框架分支（`L6846–L6858`）
- 放寬 `host.frame` 驗證，同時支援兩種合法形狀（維持拒絕所有無效物件，通過 `L7004–L7032`）：
  - `hasSess = isFrameSid(f.sid) && isFrameSlot(f.n) && isWebOrigin(f.origin)`
  - `isLargeBoot = f.large === true && isWebOrigin(f.origin) && sameOriginTop() === f.origin`
  - 兩者皆偽則直接 `return`。
- 統一啟動 `web = startWebpage(fdiag, host, null)`；僅當 `sameOriginTop() === location.origin` 時建立框架尺寸控制器：
  - **延遲建立附加模組** `ensureExtras()`：僅在目前面積達 50% 時（載入即達標，或原本靠 `sid` 啟動的小同源框架後續放大達標）啟動一次 `sel = startSelection(fdiag, host, web)`、`inp = startInput(fdiag, host)`、`wrt = startWrite(fdiag, host, inp && inp.field ? inp.field : null)`、`img = startImage(fdiag, host)`，各自 `try/catch` 隔離。
  - 只在「由小變大」時補啟動：原本靠 sid 啟動的小同源框架後來放大到達標（frameBootMain 既有的 resize 防抖通知內層），呼叫 `ensureExtras()` 並開啟 Alt+A 轉發；由大變小不處理（見「不做什麼」）。
  - 不監聽外層視窗、不掛 pagehide：框架被移除時，掛在框架自己 window 上的監聽隨文件一起消失。
- 跨網域框架（`sameOriginTop() === ''`）：不啟動四模組，與原本完全相同。

### 5.（刪除：四個功能模組不改；見開頭 Claude 修訂①）

### 6. `startWebpage` 的 standby 框架模式與防偽造 `Alt+A` 轉發（`L12131–L16516`）
- **框架 standby 初始化（`L12225`、`L16486–L16489`）**：
  - `hasSess = isFrameSid(frame.sid) && isFrameSlot(frame.n)`。
  - `fs` 初始化允許 `sid: hasSess ? frame.sid : ''`、`n: hasSess ? frame.n : 0`。
  - 永遠掛 `onFrameSid`；僅在 `hasSess` 為真時立即呼叫 `frameFollow(frame.sid, frame.n, frame.origin)`（否則保持 `state === 'off'`、0 輪詢計時器、0 網路請求，待收到外層 `sid` 再跟隨）。
  - 僅在同源框架時掛 `listen(idleListeners, win, 'keydown', onKeyDown, true)`，並維護 `let frameLarge = frame.large === true`；公開 `setFrameLarge(on)`（只用於由小變大時開啟轉發）。
- **框架端 `onKeyDown` 轉發 `Alt+A`（`L16075–L16087`）**：
  - 在 `frame` 分支：須 `frameLarge === true`、`e.isTrusted === true`、`!e.repeat`、確為 `Alt+A`（無 Ctrl/Meta/Shift）、焦點不在 `isWriteHost` 與 `isEditable`，且即時確認 `frameAreaOk(...)` 與 `webSiteDecision(location.hostname, settingsCacheView(readStored(SETTINGS_CACHE_KEY, ''))).active`（停用網站不攔截按鍵）。
  - 通過後 `e.preventDefault()`，產生 `nonce = randomHex()`，寫入 `writeStored(FRAME_TOGGLE_KEY, toJson({ nonce, origin: location.origin, ts: Date.now() }))`，再以限定同源 `targetOrigin` 呼叫 `topWin.postMessage(frameMsg('toggle', nonce), location.origin)`。
- **外層接收與防偽造驗證（`L16319–L16325`、`L16492`）**：
  - 擴充 `onFrameHello`（處理 `hello` 與 `toggle`）。收到 `m.type === 'toggle'` 時依序檢查：
    1. `!frame && !dead && decision.active`
    2. `frameAlive(e.source)`（必須是本頁存活的子孫框架）
    3. `isWebOrigin(e.origin) && e.origin === location.origin`（嚴格同源）
    4. `frameLargeEnough(e.source)`（比照 `frameBigEnough` `L16265`：於 `doc.querySelectorAll('iframe')` 找到對應 `contentWindow` 時驗證 `frameAreaOk(r.width, r.height, win.innerWidth, win.innerHeight)`；巢狀或 shadow 內找不到元素時放行至下一步）
    5. **GM 儲存一次性憑證驗證（防同源頁面腳本偽造 `postMessage`）**：讀取 `FRAME_TOGGLE_KEY`，驗證 `proof.nonce === m.nonce && proof.origin === location.origin && Math.abs(Date.now() - proof.ts) <= FRAME_TOGGLE_TTL_MS`，驗證成功即 `clearStored(FRAME_TOGGLE_KEY)` 並呼叫 `toggle('key')`。若因油猴儲存同步延遲尚未讀到，僅保留**單一**合併重試計時器（依 `FRAME_TOGGLE_RETRY_MS` 最多重試 2 次，偽造訊息洪流不會累積計時器）。
- **多框架與設定讀取次數驗證**：
  - 多個大型同源框架同時存在時，焦點框架轉發一次 `toggle` → 外層 `toggle('key')` → `sessBegin()` + `pingFrames()` → 各存活框架依序拿到不重複序號（上限 `FRAME_MAX = 6`）並同步跟隨；再按 `Alt+A` 全部一起還原。
  - 設定讀取次數：
    - 跨網域／小框架（外層未翻）：`settingsCache` 讀 **0 次**、`/api/settings` **0 次**。
    - 大型同源框架閒置：僅讀本機 `settingsCache`（與外層主頁相同，**0 次** `/api/settings` 網路請求、**0 次**功能端 `token` 讀取）。
    - 觸發各功能：各自於使用者點擊/按鍵時送 1 次 `/api/settings`（與外層一致）；`Alt+A` 轉發由外層與框架各自照既有流程讀設定，無重複翻譯或額外連線。

## 測試方式

### 1. 調整既有測試
- yakuru/test/userscript-webpage-pure.test.js（`L1129–L1163`）：
  - 更新 `FRAME_CAPS` 期望為 `['caps', 'toggle']`；補測 `frameMsg('toggle', nonce)`、`frameMsgOf` 驗證（合法 32-hex `nonce`、缺/非法 `nonce` 回 `null`）、`frameAreaOk`（邊界 50%、49.9%、窄高夾限、0/負數/NaN、`FRAME_MIN_PX`）、`parseFrameToggle`。
- yakuru/test/userscript-loader-thin.test.js：
  - `L486–L524`：更新 `m.caps` 期望為 `['caps', 'toggle']`，確認 0.15.18 舊解析器仍接受新 `hello`/`ping`/`sid` 且對新 `frame-toggle` 回 `null`。
  - `L339–L350`：確認 `bannedUses` 與 `host.on` ×3 / `host.timer` ×1 / `host.clearTimer` ×1 維持全過。
  - `L567–L604`：確認 `SHELL_VERSION === 4`、`SHELL_NEEDED === 3` 與 `shell-hash.json` 雜湊完全不變。
- yakuru/test/userscript-webpage-browser.test.js：
  - `L6589–L6598`（`msgsClean`）、`L6627`、`L9154–L9176`：同步 `FRAME_CAPS` 為 `['caps', 'toggle']`（`msgsClean` 並允許合法 `frame-toggle` 鍵集 `caps,imtLite,nonce,v`）。
  - `L919–L942`：明確標示既有的 `iframe: true`（`win.top = {}`，等同跨網域/未知外層）維持不掛球、不聽鍵、不啟動。
- yakuru/test/userscript-selection-browser.test.js（`L507–L514`）、yakuru/test/userscript-input-browser.test.js（`L530–L535`）、yakuru/test/userscript-image.test.js（`L518–L524`）：
  - 在三檔 `makeEnv` 支援傳入同源外層視窗選項（如 `iframe: 'same-large'` / `'same-small'` / `'cross'` 或 `topSize`）。
  - 保留原有「跨網域與小框架（< 50%）不啟動（0 監聽、0 `settingsCache` 讀取、0 請求）」斷言，並補上「同源且 ≥ 50% 大框架正常啟動且可完成完整選字 / Alt+I / 圖片翻譯流程，且不掛懸浮球」。

### 2. 新增測試案例
- **框架啟動片段單元測試**（yakuru/test/userscript-loader-thin.test.js 的 `builtin` 與 `snippet` 雙模式）：
  - 同源且 ≥ 50% 載入時即呼叫 `host.boot({ sid: '', n: 0, origin, large: true, caps })`；同源 < 50% 或跨網域（讀 `top.location.origin` 拋錯）不喚醒、不排計時器。
  - 同源小框架（例如 300×150，`owed = false`）`resize` 放大至 ≥ 50% 後經 250ms 防抖補喚醒。
- **寫作輔助框架測試**（yakuru/test/userscript-write-browser.test.js）：
  - 同源大框架啟動 `startWrite`（含與 `startInput` 的 `field` 插入串接）；跨網域與小框架不啟動。
- **端對端框架整合測試**（yakuru/test/userscript-webpage-browser.test.js，以 `frameTest` 跑 `builtin` 與 `snippet` 雙模式）：
  1. **完整功能與零懸浮球**：同源大框架閒置 0 網路請求、無懸浮球/選單、反白/圖片/輸入框/寫作照外層設定（含 `disabledSites`、`blockedSites`）運作；跨網域與小框架行為零變化。
  2. **`Alt+A` 轉發與防偽造**：框架內按真 `Alt+A` → 轉給外層 `toggle('key')` → 外層發 `sid` 給框架翻譯（單一工作階段、無重複送翻）；再按 `Alt+A` 雙方同步還原；偽造 `frame-toggle`（跨來源、非子視窗、小框架、無 GM 憑證、重放已消費 `nonce`、過期 `ts`、在 `isEditable`/`isWriteHost` 內按 `Alt+A`、`isTrusted: false`、`disabledSites`）一律被拒。
  3. **外層已在翻譯時開新大框架**：無論 `large` 先啟動或 `sid` 先到達，皆立即啟動四功能並自動跟隨外層翻譯；外層還原時框架還原。
  4. **fancybox 移除與重建**：開啟卡片 1 → 翻譯 → 關閉（移除 iframe）→ 驗證 slot 被回收 → 開啟卡片 2～8（超過 `FRAME_MAX = 6` 次）皆能正常啟動與跟隨翻譯。
  5. **`resize` 由小變大**：最初靠 `sid` 啟動的小同源框架放大到 ≥ 50% 後補啟動四功能與 Alt+A 轉發；由大變小時已啟動的功能維持（不暫停）。
  6. **多個大框架**：同時 2 個 ≥ 50% 同源框架，任一框架按 `Alt+A` 觸發外層與全部大框架同步翻譯/還原，各自選字/圖片/輸入框互不干擾。
  7. **設定讀取次數**：斷言跨網域/小框架閒置 `settingsCache` 與 `/api/settings` 皆為 0；大框架閒置 `/api/settings` 為 0、各功能觸發僅 1 次 `/api/settings`；`Alt+A` 不額外多讀設定。
  8. **0.15.18 舊外層相容**：新版同源大框架對 0.15.18 舊外層按 `Alt+A` 不報錯；外層手動翻譯時仍正常握手翻譯。

### 3. 驗證指令
- 在 `yakuru/` 目錄執行 `npm test`（即 `node --test test/*.test.js`），確認全部測試（含 `userscript-loader-thin.test.js` 的外殼雜湊檢查與 `userscript-static.test.js`）全數通過。
- 真機手動驗收（Edge + Tampermonkey）：開啟 `https://www.gundam-gcg.com/jp/cards/index.php`，點擊卡片開啟 fancybox iframe，驗證無懸浮球、反白翻譯、圖片「譯」按鈕、輸入框 `Alt+I`、`Alt+A` 整頁翻譯/還原、連續切換多張卡片，以及縮小視窗/燈箱與一般含廣告 iframe 網站無退步。

## 不做什麼

- **不修改外殼**（`SHELL_VERSION` 維持 `4`、`SHELL_NEEDED` 維持 `3`、`yakuru/test/fixtures/shell-hash.json` 不變，不新增 `@grant`）。
- **不啟用框架內懸浮球、快捷面板、油猴選單、自動更新檢查、連續翻譯/自動翻譯自判、Prime Video 字幕與直播字幕**。
- **不改變跨網域 iframe 或小面積（< 50%）iframe 的行為**，不放寬 `about:blank` / `srcdoc` 直接掃描邏輯。
- **不改變 `FRAME_MAX = 6` 與每序號 `FRAME_BUDGET_CHARS = 20000` 的整頁用量上限設計**。
- **不修改後端伺服器路由（`server.js`）或設定頁（`settings`）UI**。
- **框由大變小時不暫停已啟動的功能**（不改四個功能模組、不監聽外層視窗 resize、不掛 pagehide）。

## 風險與未知

- **每輪字數預算與名額競爭**：fancybox 在外層持續翻譯狀態下反覆關閉/重開卡片會重用同一序號（`n = 1`），依既有設計該序號會累計同一輪的 `FRAME_BUDGET_CHARS = 20000` 字數上限（看大量重字數卡片時可能提前暫停，需重新切換整頁翻譯重置）；另外若主頁在開啟 fancybox 前已有 6 個常駐小廣告框架佔滿 `FRAME_MAX = 6`，新開的大型同源框架在 `frameGrant`（FIFO）可能拿不到整頁翻譯序號（本計畫採最小變更不動配額策略，可視真機實測再決定是否讓大型同源框架優先搶佔）。
- **Tampermonkey 沙箱下 `window.top` 存取行為（未驗證）**：在 Tampermonkey 不同 `sandboxMode` 下，同源 iframe 的 `window.top.location.origin`、`window.top.innerWidth`是否與 `host.realTop`（`unsafeWindow.top`）完全一致，需於 Edge + Tampermonkey 真機確認（必要時在讀取 `top.location.origin`/尺寸時退回 `realTop`）。
- **寫作輔助／反白／圖片 UI 受限於 iframe 視窗**：四個模組的 `position: fixed` 浮層掛在 iframe 自己的 `documentElement` 並依 iframe 視窗夾限；在 ≥ 50% 的大型 iframe（如全畫面 fancybox）屬預期行為，但若 iframe 本身有極扁或極窄的長寬比（例如 `1200×400` 佔 50%），寫作面板高度（`max-height: calc(100vh - 32px)`）會依 iframe 高度縮放。
- **極端版本錯配退化**：若使用者的 `loader.override` 連續兩次執行期崩潰遭隔離而退回舊內建版（≤ `0.15.53`），但 `loader.frameBoot` 仍停留在新版 `0.15.54`，新版片段以 `large: true`（無 `sid`）呼叫 `host.boot` 後，`bootOnce` 會鎖住 `bootDone = true` 而舊 `startBrowser` 因缺少 `sid` 直接返回，該次載入將無法在後續收到 `sid` 時重啟；此狀態僅在覆蓋版兩度崩潰時出現，清除或停用自動更新即可恢復。
- **A-B-A 巢狀框架（同源外層 → 跨網域中層 → 同源內層）**：依 `location.origin === top.location.origin` 判斷會視為同源大框架，而 `frameTopOrigin` 只核對 `ancestorOrigins` 最後一項（最上層）亦相符；若中層有 `sandbox`（無 `allow-same-origin`）則 `location.origin` 為 `'null'`，會被 `isWebOrigin` 擋下。
- **CSS `transform: scale()` 或 `visibility: hidden` 堆疊框架**：`window.innerWidth/innerHeight` 量到的是 CSS 版面視窗尺寸而非視覺縮放後尺寸，且 `visibility: hidden` 的隱藏分頁大框架可能具非零尺寸而提前啟動內層（但閒置時 0 網路請求、0 觀察器、0 宿主掛載，風險可控）。

## Codex 計畫審查後的修訂（覆蓋前文衝突處）
1. **由小變大補啟動**：不靠 frameBootMain 通知內層（它沒有這種介面，且 booted 後 resize 直接返回）。改為：
   - frameBootMain：未啟動的同源框架在 load／resize（既有 250ms 防抖）時再判一次大小，達標就以 large 啟動（涵蓋 fancybox 先建 0 尺寸框再放大的動畫）；已啟動的不再處理。
   - 內層 startBrowser 框架分支：同源但啟動當下未達 50%（靠 sid 啟動的小框）→ 在框架自己的 window 掛 resize（內層不受 loader-thin 限制），第一次達標時 `ensureExtras()`＋開啟 Alt+A 轉發，之後解除監聽。測試案例 5 照這條路徑寫。
2. **Alt+A 憑證綁定外層分頁**：外層腳本啟動時產生隨機 `topId`（只存在外層腳本記憶體），寫到外層 `document.documentElement` 的 data 屬性供同源框架讀（只是識別、不是秘密）。框架寫的 GM 憑證改為 `{ nonce, topId, frameHref, ts }`，鍵名帶 topId（`webFrameToggle:<topId>`）。外層驗證 `proof.topId === 自己記憶體裡的 topId`、`proof.frameHref === e.source.location.href`（同源可讀）、ts 在時限內、nonce 未用過（外層記憶體記住已用 nonce），通過後清該鍵。別的分頁的框架寫的憑證 topId 不同，轉送過來一律拒絕；一次性只在本分頁內保證，不依賴跨分頁儲存同步。測試補：跨分頁轉送（topId 不符）、DOM 屬性被頁面竄改成別的 id（以記憶體為準）。
3. **新片段配舊內層**：large 啟動（無 sid）只在確定要啟動的內層支援時才走。實作時先查 host（bootFrame 傳給 frameBootMain 的介面）能否得知內層版本或能力；能 → 內層版本 < 0.15.55 時不走 large 路徑（行為同現狀）；不能 → 改成 bootOnce 允許「第一次 large 啟動被內層拒收（回傳未啟動）時，之後收到 sid 仍可再啟動一次」，並加測試：新片段＋0.15.53 內建內層，外層開始翻時框架仍照舊跟隨翻譯。注意 bootFrame／bootOnce 位在外殼範圍（L6160–L6811）：若只能靠改它解決，**停下來回報**（改外殼要升 SHELL_VERSION、使用者要重裝腳本），不要自行改外殼；另一個可行的不改外殼做法是讓 frameBootMain 自己判斷「內層支不支援」（例如由內建內層在 frameProto 裡宣告的能力旗標，片段與內層同版發佈）。前文「極端版本錯配」風險條以此為準，不再只當極端情況。

## 計畫審查紀錄
- 2026-12-11 Codex plan-review（needs-attention，3 條）：小框放大後補啟動路徑不成立、Alt+A 憑證未綁定外層分頁、新片段配舊內層的條件被低估 → 三條都採納，見上一節。
