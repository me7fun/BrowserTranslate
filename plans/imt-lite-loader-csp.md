# imt-lite 載入器：YouTube 上也能執行下載版（Trusted Types）

> 草案由 Antigravity 產出（家裡的對話，分支 `origin/imt-loader-csp` 的同名檔，含 X 的 nonce 路徑）；Codex 審計畫第 1 輪 9 條意見。本檔是公司電腦的對話接手後的修訂版：**只做 YouTube**（使用者決定：X 先不做），X 的 nonce 路徑與等待狀態機整段拿掉；第 1 輪意見裡和 YouTube 有關的第 2、7、8、9 條已修進來，第 1、3、4、5、6 條只和 X 有關，隨 X 移出。

## 目標

`imt-lite/userscript/translate.user.js` 的載入器外殼在 YouTube 上也能執行「從本機伺服器下載、驗過簽章的新版」（下載版）與框架啟動片段，不再只跑安裝時內建的那一版。改完以後，YouTube 和 Prime Video、一般網站一樣會自己換新版，使用者不用每次重新安裝。

這是外殼改動：`SHELL_VERSION` 2 → 3，腳本 0.15.44 → 0.15.45。**使用者每台電腦要在 Tampermonkey 重新安裝一次**（原因：外殼只在安裝時更新）；之後就不用了。

## 現況（已查證／量測）

- 外殼用 `new Function` 執行下載版：最上層 `runOverride(rec)`（`new Function(...LOADER_PARAMS, rec.code)`）、框架 `runSnippet(rec)`（`new Function('host', rec.code)`）。`canEval()` 用 `new Function('')` 探測；探測失敗時最上層在 `bootLoaderMain` 的 `else if (!evalOk)` 分支直接跑內建版（`eval-blocked`），框架在 `pickSnippet()` 的 `if (!canEval()) return { reason: 'eval-blocked' }` 擋掉。被擋不隔離、不清除；`new Function` 丟例外一律當 `compile-error` 隔離。
- 量測（家裡的 Edge、頁面主控台，不是真的油猴腳本）：YouTube 首頁擋 `new Function` 與字串 `eval` 的是 Trusted Types，CSP 本身有 `'unsafe-eval'`；自己建一個具名政策後，`(0, eval)(政策.createScript('(function(a){…})'))` 回傳的函式可以呼叫；`new Function(TrustedScript)` 不行；語法錯誤照常丟 `SyntaxError`；同名政策可重複建。直接開 `/watch`、`/live_chat` 時 `new Function` 本來就可以——YouTube 是單頁應用，從首頁點進影片仍是首頁那份文件，所以才一直是內建版。
- Edge＋Tampermonkey 下腳本和網頁在同一個環境（`docs/knowledge/pitfalls/tampermonkey-sandbox-not-isolated.md`）。
- 瀏覽器工具抓不到 `document-start` 那一刻的主控台訊息。
- `SHELL_NEEDED` 只是提示（設定頁顯示「外殼較舊，請重新安裝」），不擋舊外殼執行下載版。

## 涉及檔案

- `imt-lite/userscript/translate.user.js`：`@version`、`VERSION`、`SHELL_VERSION`、`SHELL_NEEDED`；外殼範圍（`// [shell-begin]` … `// [shell-end]`）裡新增共用編譯函式，改三個呼叫處，加 `loader-status` 診斷行。
- `imt-lite/test/fixtures/shell-hash.json`：尾端追加 `{ "shell": 3, "sha256": … }`（舊紀錄保留）。
- `imt-lite/test/userscript-loader-thin.test.js`：`SHELL_VERSION`、`SHELL_NEEDED`、外殼範圍內字串檢查（原本檢查 `new Function('host', rec.code)` 的那一條改成檢查共用編譯函式）。
- `imt-lite/test/userscript-browser.test.js`、`userscript-webpage-browser.test.js`：假環境加「Trusted Types 擋字串、放行 `eval(TrustedScript)`」的模擬；新增測試；版本樣本順移一號。
- `imt-lite/test/userscript-static.test.js`、`userscript-live.test.js`、`userscript-plamo.test.js`、`userscript-route.test.js`：版本與 `SHELL_NEEDED` 斷言。

行號一律不寫，實作時用函式名找。

## 步驟

### 1. 外殼範圍內新增共用編譯函式

- 外殼最上層（`document-start`、頁面腳本還沒跑）先存下原生的 `Function.prototype.toString` 與 `Reflect.apply`，之後核對原文用。
- `isSyntaxError(e)`：`e instanceof SyntaxError || (e && e.name === 'SyntaxError')`。
- `isTtHost(hostname)`：只有 `youtube.com` 與它的子網域（`/(?:^|\.)youtube\.com$/i`）。其他網站一律不走 Trusted Types 這條路。
- `ttEligible()`：`isTtHost(location.hostname)`，而且 `trustedTypes` 存在、`createPolicy` 是函式。**只判斷、不建政策**（沒有副作用）。
- `getTtPolicy()`：第一次真的要編譯時才建具名政策 `imt-lite-loader`（`createScript: (s) => s`），建好後快取；建不起來回 `null`（當成被擋）。
- `compileLoaderFn(params, code)`，回 `{ ok: true, fn, via: 'function' | 'tt-eval' }` 或 `{ ok: false, kind: 'syntax' | 'blocked', via, why }`：
  1. `new Function(...params, code)`：成功 → `via: 'function'`；`isSyntaxError` → `kind: 'syntax'`（不往下試）；其他例外 → 第 2 步。
  2. 只有 `ttEligible()` 才做：`src = 'function(' + params.join(',') + '){\n' + code + '\n}'`，`fn = (0, eval)(policy.createScript('(' + src + ')'))`。
     - `isSyntaxError` → `kind: 'syntax', via: 'tt-eval'`。
     - **保住「函式本體」的邊界**：`new Function` 會把參數與本體分開解析，本體不可能跳出函式；拼字串再 eval 沒有這個保證（本體裡若有 `})…(function(){` 會提早結束函式、後面的字變成最上層程式）。所以拿到結果後核對：`typeof fn === 'function'`，而且用開頭存下的原生 `toString` 取到的原文和 `src` **一字不差**；不符 → 當成語法錯誤（`kind: 'syntax', via: 'tt-eval', why: 'shape-mismatch'`），不呼叫、照 `compile-error` 隔離。
     - **分清楚「環境不准」和「內容有問題」**：建不了政策（`getTtPolicy()` 回 `null`）、或 eval 丟的是 `EvalError`（`e.name === 'EvalError'`，Trusted Types／CSP 拒絕求值）→ `kind: 'blocked'`、`why: 'tt-blocked'`，不隔離。eval 丟出**其他任何例外** → 當成內容有問題（`kind: 'syntax', via: 'tt-eval', why: 'eval-threw'`）、照 `compile-error` 隔離：正常的函式運算式在求值時只會建立函式、不可能丟例外，會丟就代表本體跳出了包裝並執行了別的東西。這樣壞掉的檔不會每次載入都重跑一次。
  3. 不是 YouTube、或兩步都被擋 → `{ ok: false, kind: 'blocked', via: 'none', why: 'eval-blocked' | 'tt-blocked' }`。
- 這個函式只會被拿來編譯「已經驗過簽章、不在隔離清單」的那一份；探測不呼叫它。

### 2. 改三個呼叫處（都走同一個函式，主頁與聊天室框架才會同一版）

- `canEval()`：維持 `new Function('')` 的探測（沒有副作用）。`info.evalOk` 的意思不變。
- 框架：`pickSnippet()` 的條件改成 `if (!canEval() && !ttEligible()) return { reason: 'eval-blocked' }`；`runSnippet(rec)` 改呼叫 `compileLoaderFn(['host'], rec.code)`：`ok` → 照舊執行、`loader-frame` 多帶 `via`；`syntax` → 照舊 `quarantine(rec, 'frame-compile')`、`runBuiltin('compile-error')`；`blocked` → `runBuiltin('eval-blocked')`，不隔離、不清除 `loader.frameBoot`。
- 最上層：`bootLoaderMain` 的 `else if (!evalOk)` 改成 `else if (!evalOk && !ttEligible())`；`runOverride(rec)` 改呼叫 `compileLoaderFn(LOADER_PARAMS, rec.code)`：`ok` → 照舊（`loader-boot` 多帶 `via`）；`syntax` → 照舊隔離、`loader-fallback { reason: 'compile-error', thisPage: 'builtin' }`、跑內建版；`blocked` → `loader-fallback { reason: 'eval-blocked', thisPage: 'builtin' }`、跑內建版，不隔離、不清除 `loader.override`。
- 設定頁照舊只跑內建版（`decideBoot` 的 `settings-page`）。

### 3. 診斷

- `loader-boot`、`loader-frame` 多帶 `via`（`function`｜`tt-eval`｜`builtin`）與 `why`（正常是 `null`）；既有欄位全部保留，`loader-fallback` 的形狀不變。
- 最上層在 `window load` 之後印一行 `loader-status`：`{ mode, active, builtin, shell, via, reason, why }`。`document.readyState === 'complete'` 時直接印；否則掛一次性的 `load` 監聽。不排計時器；不含通行碼、簽章、程式原文。

### 4. 升版

- `@version`、`VERSION` → `0.15.45`；`SHELL_VERSION` → 3；`SHELL_NEEDED` → 3（讓設定頁提示重裝一次，伺服器不用改）。
- 外殼雜湊照 `userscript-loader-thin.test.js` 的演算法算，追加到 `shell-hash.json`。
- 各測試檔的版本斷言與「比內建版新」的樣本版本號順移一號（先改大的再改小的）。

## 測試方式

### 自動測試（`imt-lite` 目錄：指名測試檔，最後 `npm test`）

假環境加一種模式：`new Function` 與字串 `eval` 丟 `EvalError`，`trustedTypes.createPolicy` 可用，`eval(TrustedScript)` 可執行。

1. 一般網站：`new Function` 成功（`via: 'function'`），行為與現在相同，不建政策。
2. YouTube（`https://www.youtube.com/`、`https://www.youtube.com/live_chat?...` 框架）：`new Function` 被擋 → 走 `tt-eval` 執行下載版／框架片段；政策只建一次；**探測階段沒有建政策**（沒有可用的下載版時，整個啟動過程 `createPolicy` 呼叫次數是 0）。
3. 不是 YouTube 的網站，就算有 `trustedTypes` 也不走這條路：被擋 → 內建版，不隔離、不清除。
4. YouTube 上 `createPolicy` 丟例外、或 `eval` 仍丟 `EvalError` → 被擋 → 內建版一次，不隔離、不清除 `loader.override`／`loader.frameBoot`。
5. 語法錯誤：`new Function` 路徑與 `tt-eval` 路徑的 `SyntaxError` 都隔離並清除、同頁改跑內建版。
6. 邊界：下載版的內容是 `}); globalThis.__escaped = 1; (function(){`（跳出函式）→ 核對原文不符 → 不呼叫、當 `compile-error` 隔離；內容是 `}); throw new Error('x'); (function(){`（跳出後丟例外，走不到核對）→ 同樣隔離，下一次載入不再執行它；另一份內容尾端是單行註解（`// x`）→ 正常執行（包裝有換行）。
7. 原生 `toString` 被頁面換掉（外殼啟動之後才換）→ 仍用開頭存下的那一個，核對照常。
8. 設定頁有可用的下載版時照舊只跑內建版，`data-imt-shell` 是 `3`。
9. `loader-status`：`load` 之後印一行，欄位齊全、不含通行碼／簽章／程式原文；一般網站閒置時計時器數量不變。
10. 外殼雜湊與標頭守衛（`userscript-loader-thin`、`userscript-static`）全過。

### 真機驗收（使用者的 Edge）

前提：使用者先在這台電腦重新安裝腳本一次（裝成 0.15.45、外殼 3）——這次重裝是因為動了外殼。重裝後安裝版和伺服器同版，載入器不會下載任何東西，所以要用一個暫時的測試版才驗得到「執行下載版」：

載入器查新版有節流：本頁時間與 GM 儲存的 `loader.lastCheckAt` 都要超過間隔（預設 10 分鐘，各分頁共用，設定頁也一樣）。所以**每一階段都以實際看到的回應為準**，沒看到就等間隔過了再重新整理，不靠「重新整理一次就會有」。

1. 把工作目錄裡腳本的 `@version` 與 `VERSION` 暫時改成 `0.15.46`（不提交）。
2. 開設定頁重新整理，讀主控台：看到 `loader-update` 的 `ok: true`、`<html>` 的 `data-imt-loader` 是 `0.15.46` 才往下。沒有 `loader-update` 那一行＝被節流：等到距離上次檢查超過間隔再重新整理。這一步要在設定頁做——YouTube 首頁看不到 `document-start` 的訊息。
3. 開 `https://www.youtube.com/`（首頁），`load` 之後讀 `loader-status`：要是 `mode: 'override'`、`active: '0.15.46'`、`via: 'tt-eval'`。截圖。
4. **從首頁點進一部影片**（不是直接開 `/watch` 網址——直接開本來就不擋，驗不出差別），確認頁面翻譯／懸浮球照常；開一個有聊天室的直播，確認聊天室框架也是下載版（`loader-frame` 的 `via`）。截圖。
5. 直接開 `/watch` 網址：`via: 'function'`（對照）。
6. 設定頁：`loader-status` 是 `mode: 'builtin'`、`reason: 'settings-page'`，不再顯示外殼過舊的提示。
7. 復原（三段，各自確認後才進下一段）：
   - 把腳本檔改回 0.15.45，`git status` 確認腳本檔沒有殘留的修改。
   - 把 `userscriptAutoUpdate` 關掉（`PUT /api/settings`），等節流間隔過了重新整理設定頁，**看到 `loader-update` 的 `reason: 'server-disabled'`、而且 `data-imt-loader` 不再是 `0.15.46`** 才算清掉；沒看到就再等、再重新整理，不往下。
   - 清掉之後才把 `userscriptAutoUpdate` 打開（改回原本的值），開 YouTube 首頁確認 `loader-status` 的 `active` 是 `0.15.45`。
   - 以上任何一段確認不了 → 不硬做，請使用者用 Tampermonkey 選單裡載入器的清除項目清掉測試版，並在回報寫明。

回報分開寫「截圖看過的」和「只有程式驗的」。

## 不做什麼

- 不做 X（`x.com`、`twitter.com`）：那裡要靠帶頁面 nonce 的行內 script、把 GM 函式交給頁面碰得到的東西，Codex 判高風險；使用者決定先不做。X 維持只跑安裝版。
- Trusted Types 這條路不開放給 YouTube 以外的網站。
- 不改伺服器、設定頁；不改腳本標頭的 `@grant`、`@match`、`@include`、`@run-at`、`@connect`、`@downloadURL`、`@updateURL`。
- 不重寫簽章驗證、隔離清單、背景更新節流、內層業務邏輯。

## 風險與未知

- **量測是在頁面主控台做的**，不是 `@run-at document-start` 的油猴腳本；真的腳本環境裡 `trustedTypes`、`eval` 的行為要靠真機驗收確認。行不通時外殼退回內建版、不隔離，和現在一樣。
- **跳出函式的內容在核對之前已經被求值**：拼字串再 eval，本體若跳出函式，跳出去的那一段在 eval 當下就執行了，核對只能事後發現並隔離、不把 GM 函式交給它。能送到這一步的內容都驗過簽章（要有通行碼才簽得出來），而且就算不跳出，同一份內容本來就會以更高的權限（拿得到 GM 函式）執行，所以沒有多給任何權限；影響只在「壞掉的檔」會多執行一段沒有權限的程式。
- **YouTube 之後改政策**：生效的政策拒絕建這個名字的政策、或拒絕對 `TrustedScript` 求值時，外殼退回內建版、不隔離；那時 YouTube 又回到只跑安裝版。
- **`SHELL_NEEDED` 調到 3** 只是提示；舊外殼在一般網站照常跑新版，只是 YouTube 仍是內建版。
- **要使用者動手一次**：每台電腦重裝一次；真機驗收要等重裝之後。

## 計畫審查紀錄

- Codex 審計畫第 1 輪（家裡的對話送的，needs-attention，9 條）。處置：第 1、3、4、5、6 條只和 X 的 nonce 路徑有關 → 隨 X 移出本計畫。第 2 條（Trusted Types 備援不該對所有網站生效、探測不該順手建政策）→ 只限 YouTube 網域、`ttEligible()` 只判斷不建政策、政策在真的要編譯已驗簽的那一份時才建。第 7 條（拼字串失去函式本體的解析邊界）→ 核對回傳函式的原文與包裝一字不差，不符當語法錯誤隔離，並寫明核對前已求值的限制。第 8 條（真機驗收步驟）→ 寫明先在設定頁觸發下載、從首頁點進影片、驗完的清理流程。第 9 條（「拿掉 unsafe-eval 就一定退回」不精確）→ 改成「生效的政策拒絕建政策或拒絕求值時退回」。
- Codex 審計畫第 2 輪（這份 YouTube 版，needs-attention，2 條，都採納）：①跳出包裝後丟例外會走不到原文核對、被當成環境阻擋而每次重跑 → eval 丟的不是 `EvalError` 就當內容有問題並隔離，補測試；②真機的下載與復原忽略了跨分頁的查新版節流 → 每一段以實際看到的回應為準、關掉更新後確認 `server-disabled` 與下載版已清才重新打開，確認不了請使用者用選單清。
