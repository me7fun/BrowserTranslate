# imt-lite 載入器外殼支援 YouTube Trusted Types 與 X Nonce 動態執行計畫

> Antigravity CLI 規劃草案（codex-dispatch plan-architect）。conversation：0fe41608-1191-4679-9483-9c6915244c6c；產出：2026-12-10T16:15:54.293Z；耗時 478s。
> 草案僅供 Claude 審閱修訂，並需經 Codex plan-review 後才作為實作依據。
> 需求：目標：imt-lite 油猴腳本（imt-lite/userscript/translate.user.js）的載入器外殼，在 YouTube 與 X（x.com、twitter.com）上也能執行從本機伺服器下載、驗過簽章的新版（覆蓋版），不再因為頁面安全政策而只跑安裝時內建的那一版。 現況：外殼用 new Function 執行下載版；canEval() 用 new Function('') …

> Claude 修訂：nonce 路徑加「核對交回函式的原文」（用外殼一啟動就存下來的原生 `Function.prototype.toString`）；寫明 `SHELL_NEEDED` 只是提示、不擋下載版；補版本號登記、要使用者重裝一次、真機驗收靠 `loader-status` 那一行；量測結果補「YouTube 直接開 /watch、/live_chat 不擋，從首頁點進去才擋」。

## 目標

讓 imt-lite/userscript/translate.user.js 的載入器外殼在 YouTube（Trusted Types 擋字串 `new Function`／`eval`，但允許具名政策＋`eval(TrustedScript)`）與 X（`x.com`、`twitter.com`，CSP 無 `'unsafe-eval'`，但允許帶頁面既有 `nonce` 的行內 `<script>`）上，也能執行從本機伺服器下載並驗過簽章的新版覆蓋程式與框架啟動片段，不再被迫只跑安裝時的內建版。同時區分「被頁面政策擋住（跑內建版、不隔離、不清除）」與「程式碼語法錯誤（隔離並清除）」，補上 `window load` 後的狀態診斷行以利真機驗收，並將外殼升至 `SHELL_VERSION = 3`、腳本升至 `0.15.45`。

## 涉及檔案

- imt-lite/userscript/translate.user.js：更新版本號（`@version`、`VERSION`、`SHELL_VERSION`、`SHELL_NEEDED`）；在第二段外殼範圍（`// [shell-begin]` … `// [shell-end]`）實作共用編譯函式、X 的 `nonce` 等待狀態機、診斷欄位與 `window load` 狀態輸出。
- imt-lite/test/fixtures/shell-hash.json：在陣列尾端新增 `{ "shell": 3, "sha256": "<新外殼三段雜湊>" }`（保留舊紀錄）。
- imt-lite/test/userscript-loader-thin.test.js：更新 `SHELL_VERSION`（`2` → `3`）、`SHELL_NEEDED`（若調高則一併改）、以及外殼範圍字串檢查（原第 555 行檢查 `"new Function('host', rec.code)"` 改為檢查共用編譯函式）。
- imt-lite/test/userscript-browser.test.js：更新版本號相關測試基準（第 464 行及 `0.15.45`／`0.15.46`／`0.15.47` 等假新版覆蓋版本各往上移）；擴充假環境（`makeDom`／`makeEnv`）支援模擬 Trusted Types、`script[nonce]` 執行與 `DOMContentLoaded`，並新增完整載入器 CSP 測試。
- imt-lite/test/userscript-webpage-browser.test.js：更新 `SNIPPET_VERSION` 與假覆蓋版本號（原 `'0.15.45'`／`'0.15.46'`／`'0.15.47'` 改為比 `0.15.45` 新），並補充框架啟動片段（`bootFrame`）走 Trusted Types、X `nonce`、被擋不隔離與語法錯誤隔離的測試。
- imt-lite/test/userscript-static.test.js：第 87 行寫死的 `'0.15.44'` 改為 `'0.15.45'`。
- imt-lite/test/userscript-live.test.js：第 2037 行寫死的 `'0.15.44'` 改為 `'0.15.45'`。
- imt-lite/test/userscript-plamo.test.js：第 67 行寫死的 `'0.15.44'` 改為 `'0.15.45'`。
- imt-lite/test/userscript-route.test.js：若 `SHELL_NEEDED` 調高為 `3`，更新第 219 行斷言（第 218 行已動態比對檔案原文）。

## 步驟

1. **在第二段外殼範圍內新增共用編譯函式與輔助工具**（imt-lite/userscript/translate.user.js）
   - 新增純輔助：`isSyntaxError(e)`（同時檢查 `e instanceof SyntaxError || (e && e.name === 'SyntaxError')`，避免跨 realm 失準）、`isNonceHost(hostname)`（僅允許 `x.com`、`twitter.com` 及其子網域，例如 `/(?:^|\.)(?:x|twitter)\.com$/i`，排除設定頁與其他網站）。
   - 新增 Trusted Types 具名政策快取 `getTtPolicy()`：懶初始化並快取單一具名政策（如 `'imt-lite-loader'`，透過 `trustedTypes.createPolicy('imt-lite-loader', { createScript: (s) => s })`）。快取可避免在不允許同名重複建立的網站上第二次失敗；建立失敗（例如 CSP 白名單不放行）時回 `null` 視為被擋。
   - 新增 `findNonce()`：掃描 `document.querySelectorAll('script')`（不用 `script[nonce]` 選擇器，既避開假 DOM `matches` 不支援純屬性選擇器的問題，也能統一讀值），對每個元素先讀 IDL 屬性 `el.nonce`（Chromium 在 DOM 插入後會把 `getAttribute('nonce')` 清成空字串，但 `el.nonce` 仍有值），沒有再退讀 `el.getAttribute('nonce')`，回傳第一個非空字串或 `null`。
   - 新增 `compileViaNonce(params, code, nonce)`：
     - 確認容器 `const hostEl = document.head || document.documentElement`，不存在則回傳被擋（`no-container`）。
     - 產生當次隨機屬性名 `slot`（優先 `crypto.getRandomValues`，退路 `Math.random`）。
     - 建立 `<script>`，設 `s.setAttribute('nonce', nonce)` 與 `s.nonce = nonce`；內容組為 `document.currentScript[${JSON.stringify(slot)}] = function(${params.join(',')}){\n${code}\n};`（前後加換行避免尾端單行註解吃掉 `}`；若 `getTtPolicy()` 可用則經 `policy.createScript` 包裝再設到 `s.textContent`）。
     - 用 `Object.defineProperty(s, slot, { configurable: true, enumerable: false, set(v) { ... } })` 設成「僅在 `accepting === true` 且尚未收過（`!received`）且 `typeof v === 'function'` 時收下一次」的唯寫 setter。
     - `accepting = true` 後同步執行 `hostEl.appendChild(s)`；在 `finally` 立刻把 `accepting = false`、`delete s[slot]` 並 `s.remove()`。
     - **核對原文**：外殼檔案最上層（`document-start`、頁面腳本還沒跑之前）先存下原生的 `Function.prototype.toString` 與 `Reflect.apply`；收到函式後用它們取原文，必須和外殼自己組的那一段（`function(參數){\n程式\n}`）一字不差，否則當成被擋（`why: 'nonce-mismatch'`）、不呼叫它。這擋掉「頁面把交回的函式調包成別的函式」；擋不掉「同一段原文但包在被動過手腳的外層變數裡」，見風險。
     - 收到且原文相符則回 `{ ok: true, fn, via: 'nonce' }`；否則回 `{ ok: false, kind: 'blocked', via: 'nonce', why: 'nonce-no-run' }`（行內 script 語法錯誤不會同步丟 `SyntaxError`，依需求歸為被擋、不隔離）。
   - 新增共用編譯函式 `compileLoaderFn(params, code, opts)`，嚴格照順序嘗試：
     ```js
     // 回傳形狀：{ ok: true, fn, via: 'function' | 'tt-eval' | 'nonce' }
     // 或 { ok: false, kind: 'syntax' | 'blocked', via, why, name }
     ```
     1. **`new Function(...params, code)`**：成功回 `via: 'function'`；若 `isSyntaxError(e)` 立刻回 `kind: 'syntax', via: 'function'`（不往下試）；其餘例外記下被擋並進入第 2 步。
     2. **Trusted Types ＋ indirect eval**：取 `policy = getTtPolicy()`，用 `(0, eval)(policy.createScript('(function(' + params.join(',') + '){\n' + code + '\n})'))`；回傳函式則回 `via: 'tt-eval'`；若 `isSyntaxError(e)` 立刻回 `kind: 'syntax', via: 'tt-eval'`；其餘（無 `trustedTypes`、建政策失敗、`EvalError`、回傳非函式）進入第 3 步。
     3. **X 的 nonce 路徑**（僅當 `opts.allowNonce === true` 且 `isNonceHost(location.hostname)`）：優先用 `opts.nonce || findNonce()`；找不到回 `{ ok: false, kind: 'blocked', via: 'nonce', why: 'no-nonce' }`；找到則呼叫 `compileViaNonce`。
     - 若三步皆被擋，回傳 `{ ok: false, kind: 'blocked', via: 'none', why }`（`why` 區分 `'eval-blocked'`、`'tt-blocked'`、`'no-nonce'`、`'nonce-no-run'` 等，供診斷使用）。

2. **新增 X 專用的無計時器狀態等待函式 `waitForNonce(onDone)`**（放在第二段外殼範圍內）
   - 若 `findNonce()` 已有值，直接同步呼叫 `onDone(nonce)`。
   - 若 `document.readyState !== 'loading'`（已是 `'interactive'` 或 `'complete'`，代表 `DOMContentLoaded` 已過且無 nonce），直接同步呼叫 `onDone(null)`。
   - 否則掛起兩個狀態條件、不用任何 `setTimeout`／`setInterval`：
     - `MutationObserver` 監看 `document`（`{ childList: true, subtree: true, attributes: true, attributeFilter: ['nonce'] }`）：每次變動檢查 `findNonce()`，找到第一個有效 nonce 就立刻結算。
     - `document.addEventListener('DOMContentLoaded', onDcl, { once: true })`（並加掛 `window.addEventListener('load', onDcl, { once: true })` 作為保底）：觸發時再檢查一次 `findNonce()`，仍沒有就以 `null` 結算。
   - 用單一 `settled` 旗標與 `cleanup()` 確保只結算一次、結算當下立刻 `mo.disconnect()` 並移除事件監聽；若建立 `MutationObserver` 或掛監聽過程丟例外，直接 `cleanup()` 並同步回 `onDone(null)`。

3. **改寫三個呼叫處：`canEval`、`bootFrame`（`pickSnippet`／`runSnippet`）、`bootLoaderMain`（`runOverride`）**
   - **`canEval()`**（約第 5624 行）：改呼叫 `compileLoaderFn([], '', { allowNonce: false })` 並回傳探測結果（保留布林語意供 `info.evalOk` 使用，**不**在探測階段往 X 的 DOM 插 `<script>`）。因此 YouTube 首頁的 `evalOk` 會變為 `true`（走 `tt-eval`），而嚴格 CSP 頁與 X 的 `evalOk` 為 `false`。
   - **`bootFrame` 的 `pickSnippet` 與 `runSnippet`**（約第 5761–5834 行）：
     - `pickSnippet()` 不再在驗完簽章後因為 `!canEval()` 就提早擋掉 X（維持驗簽與隔離清單檢查，讓 `runSnippet` 走共用編譯路徑）。
     - `runSnippet(rec)` 先呼叫 `compileLoaderFn(['host'], rec.code, { allowNonce: isNonceHost(location.hostname) })`：
       - `res.ok`：直接執行 `fn(scope.host)`，並在 `loader-frame` 診斷加上 `via: res.via`。
       - `res.kind === 'syntax'`：照舊 `quarantine(rec, 'frame-compile')`、記 `loader-frame-fail`（含 `via`、`name`），並 `runBuiltin('compile-error')`。
       - `res.kind === 'blocked'`：若 `res.why === 'no-nonce'` 且 `document.readyState === 'loading'`，設 `waitingNonce = true` 呼叫 `waitForNonce`；等到 nonce 就再編一次並執行（編不過就 `runBuiltin('eval-blocked', res)`），等不到就 `runBuiltin('eval-blocked', res)`。所有被擋情況**一律不隔離、不清除 `loader.frameBoot`**。
     - 第 5833 行保護式改為 `if (!builtinStarted && !snippetEntered && !waitingNonce) runBuiltin('loader-error');`，避免等待 nonce 期間誤啟動內建版；`runBuiltin` 本身的 `if (builtinStarted) return;` 確保每一種失敗都只啟動一次內建版。
   - **`bootLoaderMain` 與 `runOverride`**（約第 5838–6124 行）：
     - 設定頁（`isSettings`）由 `decideBoot` 回 `run: 'builtin', reason: 'settings-page'`，完全不走 `runOverride` 也不走 nonce，行為維持不變。
     - `d.run === 'override'` 時直接進 `runOverride(d.rec)`（移除原本第 6096 行用 `if (!evalOk)` 提早攔截的分支，避免把 X 擋在等待 nonce 之前）：
       - 呼叫 `compileLoaderFn(LOADER_PARAMS, rec.code, { allowNonce: isNonceHost(location.hostname) })`。
       - `res.ok` → 進入既有 `overrideEntered`／`bootOk` 流程，成功時在 `loader-boot` 加上 `via: res.via`。
       - `res.kind === 'syntax'` → 照舊 `quarantine(rec.signature, rec.version, 'compile-error')`、記 `loader-fallback` `{ reason: 'compile-error', thisPage: 'builtin' }`、`runBuiltin('compile-error', res)`。
       - `res.kind === 'blocked'`：若 `res.why === 'no-nonce'` 且 `document.readyState === 'loading'`，設 `waitingNonce = true` 呼叫 `waitForNonce`，結算時有 nonce 就用該 nonce 編譯並執行覆蓋版（若仍被擋則記 `loader-fallback` `{ reason: 'eval-blocked', thisPage: 'builtin' }` 並 `runBuiltin('eval-blocked', res)`），無 nonce 同樣記 `loader-fallback` 並 `runBuiltin('eval-blocked', res)`；所有被擋情況**不隔離、不清除 `loader.override`**。
     - 第 6106 行保護式改為 `if (!builtinStarted && !overrideEntered && !waitingNonce) runBuiltin('loader-error');`。

4. **補齊診斷資訊與 `window load` 後的狀態輸出**（imt-lite/userscript/translate.user.js）
   - `loader-boot` 新增 `via`（`'function' | 'tt-eval' | 'nonce' | 'builtin'`）與被擋原因 `why`（正常啟動為 `null`，被擋時如 `'eval-blocked'`／`'tt-blocked'`／`'no-nonce'`／`'nonce-no-run'`），既有欄位 `mode`、`active`、`builtin`、`reason`、`evalOk`、`sandboxMode`、`willUpdate` 全數保留；`loader-fallback` 維持 `{ reason, thisPage }` 以不破壞既有精確比對測試。
   - `loader-frame` 新增 `via` 與 `why`（不影響既有 `frameModeOf` 取前三個欄位）。
   - 在 `bootLoaderMain` 維護 `status = { mode, active, builtin: VERSION, shell: SHELL_VERSION, via, reason, why }`，於 `runBuiltin`、覆蓋版啟動成功、以及覆蓋版啟動失敗（`mode: 'failed'`）時更新。
   - 最上層（`!frame`）在 `window load` 之後印一行 `diag('loader-status', status)`：
     - 若 `document.readyState === 'complete'`（例如部分假環境測試），直接同步印出，**不排 `setTimeout`**（避免違反 imt-lite/test/userscript-webpage-browser.test.js「閒置不排計時器」的斷言）。
     - 若 `document.readyState !== 'complete'`（真瀏覽器 `@run-at document-start` 的常態），在等待 nonce 的 `load` 保底監聽之後掛上 `window.addEventListener('load', reportStatus, { once: true })`，確保 `load` 時狀態已結算並輸出這一行，不洩漏任何通行碼、簽章或程式碼。

5. **升版、更新外殼雜湊與既有測試基準**
   - 在 imt-lite/userscript/translate.user.js 將 `@version` 與 `VERSION` 改為 `0.15.45`（其餘標頭一字不動），`SHELL_VERSION` 改為 `3`；將 `SHELL_NEEDED` 調為 `3`（讓設定頁經既有 `/userscript/latest` 的 `shellNeeded` 自動提示使用者重裝一次，不需改伺服器）。
   - 依 imt-lite/test/userscript-loader-thin.test.js 的 `shellHash` 演算法計算三段 `// [shell-begin]` … `// [shell-end]` 的 SHA-256，在 imt-lite/test/fixtures/shell-hash.json 尾端追加第 `3` 版紀錄。
   - 更新 imt-lite/test/userscript-loader-thin.test.js、imt-lite/test/userscript-static.test.js、imt-lite/test/userscript-live.test.js、imt-lite/test/userscript-plamo.test.js、imt-lite/test/userscript-route.test.js，以及 imt-lite/test/userscript-browser.test.js／imt-lite/test/userscript-webpage-browser.test.js 中原寫死 `'0.15.45'`～`'0.15.47'` 的假新版號（往上移至 `'0.15.46'`～`'0.15.48'`）。

## 測試方式

### 自動測試（`cd imt-lite && npm test`，執行 `node --test test/*.test.js`）
在 imt-lite/test/userscript-browser.test.js 與 imt-lite/test/userscript-webpage-browser.test.js 的假環境新增可模擬三種 CSP 的選項（一般 `new Function`、Trusted Types 擋字串但放行 `eval(TrustedScript)`、無 `unsafe-eval` 但執行帶正確 `nonce` 的行內 `<script>` 並設定 `document.currentScript`），覆蓋以下情境：
1. **三種執行方式**：
   - `new Function` 直接成功（`via: 'function'`）。
   - YouTube 情境：`new Function` 與字串 `eval` 皆丟 `EvalError`，`trustedTypes.createPolicy`＋`(0, eval)(TrustedScript)` 成功執行覆蓋版（`via: 'tt-eval'`），且政策只建一次。
   - X（`https://x.com/home`、`https://twitter.com/...`）情境：`new Function` 與 `eval` 皆被擋；頁面已有 `<script nonce="...">` 時同步編譯執行（`via: 'nonce'`），插入的 `<script>` 與交回屬性在 `finally` 立刻清除，且該屬性只收一次、插入後再指派無效。
2. **X 非同步等待 nonce（無計時器）**：
   - `readyState: 'loading'` 且啟動當下無 `script[nonce]`：不排計時器、不先啟動內建版；之後動態插入 `<script nonce>`（先插無 nonce script 不誤觸）→ `MutationObserver` 觸發並以覆蓋版啟動一次，觀察器已 `disconnect`。
   - `readyState: 'loading'` 一直沒出現 `script[nonce]`，直到 `DOMContentLoaded` → 退回內建版**恰好一次**（`why: 'no-nonce'`），不隔離、不清除 `loader.override`。
   - `readyState: 'interactive'`／`'complete'` 且無 nonce → 立刻退回內建版一次，不掛觀察器。
   - `nonce` 存在但行內 `<script>` 未執行（CSP 擋掉或 `currentScript` 寫不回）→ 退回內建版一次（`why: 'nonce-no-run'`），不隔離、不清除。
   - 插入當下有人搶先把別的函式寫進交回屬性（模擬頁面攔截 `appendChild`）→ 原文不符、不呼叫那個函式、退回內建版一次（`why: 'nonce-mismatch'`），不隔離、不清除。
3. **被擋 vs 語法錯誤分離**：
   - 非 X 網站（例如 Prime Video 或一般網站）無 `unsafe-eval`、就算頁面有 `<script nonce>` 也不得走 nonce 路徑，直接退回內建版，不隔離、不清除。
   - `new Function` 路徑的 `SyntaxError` 與 Trusted Types `eval` 路徑的 `SyntaxError` 都會判定 `compile-error`、寫入 `loader.bad` 並清除 `loader.override`、同頁改跑內建版。
   - `trustedTypes.createPolicy` 拋 `TypeError`（政策名稱被擋）→ 歸為被擋，不隔離、不清除。
4. **框架啟動片段（`bootFrame`）**：
   - 在 imt-lite/test/userscript-webpage-browser.test.js 驗證三種編譯路徑（含 Trusted Types、X 延後等到 nonce、X 等不到 nonce）、被擋不隔離不清除、語法錯誤才隔離並退回內建退路、握手照常完成。
5. **設定頁與診斷行**：
   - `http://127.0.0.1:<port>/settings` 有合法覆蓋版時照舊只跑內建版、不碰 nonce、`data-imt-shell` 寫入 `'3'`。
   - `window load` 觸發後印出 `loader-status`（含 `mode`、`active`、`builtin`、`shell`、`via`、`reason`、`why`），且不含通行碼、簽章或程式原文；一般網站閒置時 `clock.timers.size === 0` 維持不變。
6. **外殼雜湊與標頭守衛**：
   - imt-lite/test/userscript-loader-thin.test.js 與 imt-lite/test/userscript-static.test.js 全部通過。

### 真機驗收（Claude in Chrome＋使用者 Edge）
- 注意版本差異才能真的驗證「執行覆蓋版」：使用者重裝 `0.15.45` 後，本機伺服器若同樣回傳 `0.15.45`，載入器會因 `not-newer` 而跑內建版；驗收時需讓本機伺服器暫時提供一個較高測試版號（例如 `0.15.46`）讓載入器下載並存進 `loader.override`（驗收完復原），才能真正看到 `mode: 'override'`。
- **YouTube 首頁 → 影片**：開啟 `https://www.youtube.com/`，待 `window load` 後檢查主控台 `loader-status` 確認 `mode: 'override'`、`via: 'tt-eval'`、版本為下載版並截圖；再從首頁 SPA 點進任一 `/watch` 影片，確認翻譯功能正常並截圖。
- **X 首頁**：開啟已登入的 `https://x.com/home`，待 `window load` 後檢查主控台 `loader-status` 確認 `mode: 'override'`、`via: 'nonce'`、版本為下載版並截圖（同時記錄實際量測到的 `document-start` 時機、`script[nonce]` 出現狀態與 `currentScript` 可見性）。
- **設定頁**：開啟 `http://127.0.0.1:8787/settings`，確認 `loader-status` 仍是 `mode: 'builtin'`、`reason: 'settings-page'`，且重裝後不再顯示外殼過舊提示。

## 不做什麼

- 不修改本機伺服器（imt-lite/server.js）與設定頁前端（imt-lite/settings.html）。
- 不修改油猴腳本標頭的 `@grant`、`@match`、`@include`、`@run-at`、`@connect`、`@downloadURL`、`@updateURL`（只改 `@version`）。
- 不針對 YouTube 與 X 以外的其他網站客製 CSP 繞過（特別是 nonce 路徑絕不開放給其他網域）。
- 不重寫載入器既有的簽章驗證、隔離清單、背景更新節流或內層業務邏輯。

## 風險與未知

- **X 真機油猴環境尚未實測（未驗證）**：目前只在頁面主控台量過 X，尚未在實際 `@run-at document-start` 的油猴腳本中驗證：(1) `script[nonce]` 何時出現在 DOM、(2) 那時頁面腳本是否已經開始執行、(3) Tampermonkey 腳本環境設在 `s[slot]` 上的屬性，行內 `<script>` 透過 `document.currentScript[slot]` 是否看得到。若實測發現 `currentScript` 因環境包裝而不可見，外殼會安全退回內建版且不隔離，屆時需再依實測結果調整交接方式。
- **X 路徑的安全風險與限制範圍**：依專案既有規則（docs/knowledge/pitfalls/tampermonkey-sandbox-not-isolated.md），Edge＋Tampermonkey 下腳本本來就與網頁在同一環境、網頁碰得到腳本。但 X 的 nonce 路徑會在頁面腳本可能已經執行之後，才把下載程式放進行內 `<script>` 並經由網頁碰得到的 DOM 屬性（`document.currentScript[slot]`）把編譯出的函式交回外殼，隨後外殼會把 `GM_xmlhttpRequest`、`GM_getValue`、`GM_setValue`、`GM_registerMenuCommand`、`GM_info`、`unsafeWindow` 傳給該函式；若 X 頁面上的惡意腳本事先攔截 `appendChild`／`createElement`／`Object.defineProperty` 並調包交回的函式，就能直接取得這些 `GM_*` 閉包函式。因此實作上必須把 nonce 路徑嚴格限定在 `x.com`／`twitter.com`、使用隨機屬性名與唯寫一次性 setter、只在同步插入期間接收、核對交回函式的原文、並在 `finally` 立刻刪除屬性與 `<script>` 節點。**剩下擋不掉的**：頁面若把「一字不差的同一段原文」放進自己動過手腳的外層變數範圍再交回來，核對會過。這和現況同級（同一個環境裡，頁面本來就能改掉腳本會用到的全域函式），但這條路徑是新開的；要不要在 X 開這條路由使用者決定（決策 A101，建議開、只限 X）。YouTube 的路徑沒有這個問題（不經過頁面碰得到的東西）。
- **X 上覆蓋版語法錯誤不會在 X 被隔離**：行內 `<script>` 的語法錯誤不會從 `appendChild` 同步拋出 `SyntaxError`，依規則歸類為「未執行（被擋）」而退回內建版；只有在支援 `new Function` 或 Trusted Types `eval` 的網站載入時才會被標記 `compile-error` 並隔離。
- **`SHELL_NEEDED` 調到 3**：它只是提示（設定頁顯示「外殼較舊，請重新安裝」、診斷多一行 `loader-shell-old`），不會擋舊外殼執行下載版——舊外殼在一般網站照常跑新版，只是 YouTube、X 仍是內建版。調高是為了讓使用者在設定頁看得到「要重裝一次」。
- **X 上啟動比現在晚**：現在 X 是 `document-start` 就啟動內建版；改完要等第一個帶 nonce 的 script 出現才啟動下載版。內層程式本來就要等 DOM，推測沒有影響，但只能靠真機確認（懸浮球、反白翻譯、輸入框翻譯都要試）。
- **版本號**：0.15.45 已向公司電腦的對話登記；合併前先 `git fetch` 確認 main 上沒有別人用掉。
- **要使用者動手一次**：這是外殼改動，兩台電腦各要在 Tampermonkey 重裝一次（或等它自己的定期更新）。真機驗收也要等使用者重裝之後才能做。
- **YouTube 其他子路徑或未來政策變動（未驗證）**：若 YouTube 未來在 CSP `trusted-types` 加上不含 `'imt-lite-loader'` 的白名單，或把 `'unsafe-eval'` 拿掉，外殼會自動視為被擋並退回內建版，不會誤隔離覆蓋版。

## 計畫審查紀錄

- Codex 審計畫第 1 輪：needs-attention，9 條。**還沒照意見修訂計畫，也還沒動程式**（在這裡暫停、交接）。意見與建議處置：
  1. （高）X 路徑：核對函式原文不能證明「拿到 GM 權限的是自己人」。建議處置：X 路徑這一版不做或預設關；等有不把 GM 函式交給頁面碰得到的東西的做法，或使用者明確接受風險（決策 A101）再開。
  2. （高）Trusted Types 備援不該對所有網站生效，探測（canEval）也不該順手建政策。建議處置：只在 YouTube 的網域用；只在真的要編譯已驗簽的那一份時才建政策；探測保持沒有副作用。
  3. （高）等 nonce 期間使用者停用更新或別的分頁換版，回呼仍會執行舊的那一份。只和 X 的等待有關；若做 X，結算時要重讀停用狀態、紀錄、隔離清單。
  4. （中）`interactive` 可能早於 `DOMContentLoaded`，等待截止條件要寫清楚。只和 X 有關。
  5. （中）第一個非空 nonce 不一定可用，失敗後不該直接放棄。只和 X 有關。
  6. （中）延後啟動的回呼裡丟例外時沒有內建版退路。只和 X 有關。
  7. （中）把函式本體拼進 `(function(...){ 本體 })` 再 eval，失去 `new Function` 把參數與本體分開解析的保證（本體裡若有 `})` 之類可以跳出去）。YouTube 路徑也適用，要想辦法保住這個邊界並加測試。
  8. （中）真機驗收要寫明：先從設定頁或 Prime Video 觸發下載並確認測試版已存，再重新載入目標頁；twitter.com 最後落在哪個網址；驗完用既有流程清掉測試紀錄。
  9. （低）「拿掉 unsafe-eval 就一定退回內建版」說法不精確，改成「生效的政策拒絕建政策或拒絕求值時退回」。

## 暫停點與接手說明

- 狀態：只有這份計畫；程式一行都還沒改。分支 `imt-loader-csp`。
- 腳本版本 0.15.45 是為這件事登記的；接手的人可以沿用或改號。
- 建議的下一步：先只做 YouTube（第 2、7、8、9 條修進計畫後再送一次審查），X 另開一件。
- 量測是在頁面主控台做的，不是真的油猴腳本。YouTube 首頁：`new Function` 與字串 `eval` 被 Trusted Types 擋；具名政策可建（同名可重複建）；`(0, eval)(政策.createScript('(function(a){…})'))` 回傳函式可呼叫；`new Function(TrustedScript)` 不行；語法錯誤丟 `SyntaxError`。直接開 `/watch`、`/live_chat` 時 `new Function` 本來就可以（YouTube 是單頁應用，從首頁點進影片仍是首頁那份文件）。X 首頁（已登入）：CSP 沒有 `'unsafe-eval'`，`eval` 一律不行；帶頁面既有 nonce 的行內 `<script>` 會同步執行，帶 nonce 的 blob 網址 script 也會載入。
- 瀏覽器工具抓不到 `document-start` 那一刻的主控台訊息，所以計畫加了 `window load` 之後印 `loader-status` 一行當驗收依據。
