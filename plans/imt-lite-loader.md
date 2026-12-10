# imt-lite 油猴腳本載入器（啟動器＋由本機伺服器換新版）實作計畫（A31 b／A33 b）

> **狀態：實作中（2026-12-07）。** 使用者的決定：開發期間維持現在的執行環境並使用載入器（方便 Claude 自己換新版），整個專案開發完再拿掉載入器、改成隔離環境。

> 草案由 Antigravity 產出（codex-dispatch plan-architect，2026-12-06），Claude 修訂：
> ①補上真機實測到的執行環境（腳本跑在網頁自己的環境，Prime Video 允許動態執行、設定頁不允許）；
> ②刪掉設定頁開關與三語文字（改成只在 `config.json`／`PUT /api/settings`）；
> ③更新時機加上「開播放器時再查一次」；④安全分析改寫成和實測相符；⑤版本號接在號碼牌那一版之後；
> ⑥補機制筆記與分批方式；⑦Codex plan-review 後把啟動流程改成「不做同頁回滾」的較小設計、伺服器開關改成預設關、順序改成比號碼牌先做（見檔尾審查紀錄）。

## 機制筆記

- 系統與職責：`imt-lite/userscript/translate.user.js` 是裝在 Tampermonkey 的單一腳本檔。檔案前半是純邏輯（Node 測試可 `require`），後半 `startBrowser()` 是瀏覽器段，檔尾「分流」決定在 Node 匯出、在瀏覽器啟動。本機伺服器 `imt-lite/server.js` 用 `GET /userscript/translate.user.js` 提供這個檔給 Tampermonkey 安裝與更新（每次請求都重讀磁碟）。
- 症狀所在：腳本改版後，要等 Tampermonkey 更新才會生效；手動更新要使用者按確認頁（Claude 的工具操作不了那個頁面），自動更新最短 6 小時檢查一次而且是否靜默尚未驗證。使用者不在電腦前時，新版等於裝不上。
- 現況為何如此：Tampermonkey 只執行它自己存的那一份程式。腳本刻意沒有任何動態執行（靜態測試禁止 `eval`／`new Function`，0.3.4 起只有一行固定字串的探針例外）。
- 改什麼、牽動誰：腳本變成「外層啟動器＋內建版」：啟動時若儲存裡有通過檢查、版本比內建版新的程式（下稱覆蓋版），就執行它，否則執行內建版；背景向伺服器要新版存起來，下一次載入頁面生效。伺服器新增一個要通行碼的端點。下游：靜態測試的「禁止動態執行」規則要改成「只允許載入器那一處」；Tampermonkey 選單多一項；`config.json` 多一個布林。翻譯、字幕、設定頁的行為都不變。
- 怎麼驗整個系統：`cd imt-lite && npm test` 全過；真機確認「改磁碟上的腳本 → 下載成功後的下一次載入，Prime Video 跑的是新版」「壞掉的新版會自動退回內建版」「選單可以關掉」。

## 真機已知事實（腳本 0.3.4 的探針，Edge 158＋Tampermonkey 5.5.1）

| 頁面 | 能不能 `new Function` | `GM_info.sandboxMode` |
|---|---|---|
| Prime Video（`www.primevideo.com`） | **可以** | `raw` |
| imt-lite 設定頁（`127.0.0.1:8787/settings`） | 不行（被設定頁自己的 CSP 擋） | `raw` |
| Amazon 影片頁（`*.amazon.co.jp`／`*.amazon.com`） | 未測 | 未測 |

- `raw`＝腳本跑在**網頁自己的環境**（Tampermonkey 的預設），不是隔離環境。所以能不能動態執行取決於那個網頁的 CSP；覆蓋版也會跑在網頁環境，和內建版相同。
- 這也代表：若日後把腳本改成隔離環境（標頭加 `@sandbox JavaScript`），Tampermonkey 的隔離環境不允許動態執行（它的規則是 `script-src 'self' 'unsafe-inline' *`，沒有 `'unsafe-eval'`），載入器會整個失效並退回內建版。兩者互斥（報告 A34）。
- Amazon 哪天收緊 CSP，載入器同樣失效並退回內建版；功能不會壞，只是回到靠 Tampermonkey 更新。

## 目標

1. 改了磁碟上的 `translate.user.js`（版本號要加大）之後，使用者不必按任何確認頁：**某一次載入頁面時在背景下載，下載成功後的下一次載入生效**（見「背景更新」）。
2. 覆蓋版出問題（編不過、啟動就丟例外、沒回報啟動成功、執行中連續崩潰、這個頁面不准動態執行）都會退回內建版，也不會擋住之後的更新。「啟動就丟例外／沒回報啟動成功」的那一次載入沒有腳本功能，下一次載入起恢復。
3. 使用者隨時可以從 Tampermonkey 選單停用並清除；伺服器端也有開關。

## 涉及檔案

- `imt-lite/config.js`：頂層布林 `userscriptAutoUpdate`（原本**預設 `false`**、要用載入器的人自己打開；後來使用者決定改成預設 `true`）；`validateSettings` 檢查布林。設定頁不加開關、不加文字（`PUT /api/settings` 與 `config.json` 可改）。
- `imt-lite/server.js`：新路由 `GET /userscript/latest`。
- `imt-lite/userscript/translate.user.js`：純邏輯段加 SHA-256／HMAC、版本比較、檢查與決策函式；瀏覽器段加 `bootLoader()`；`startBrowser(loaderHost)`、`startPrimeVideo`、`startSettingsPage` 小改（回報啟動結果、通知播放器開啟）；檔尾分流改三路；版本 `0.4.0`（基於 `0.3.4`；號碼牌的腳本那一批改成 `0.5.0`，之後透過載入器送）。`@grant`／`@match`／`@include`／`@connect` 不變。0.3.4 的探針 `probeRuntime()` 併入載入器的診斷後移除。
- 測試：`test/config.test.js`、`test/userscript-route.test.js`、`test/userscript-static.test.js`、`test/userscript-browser.test.js`。

## 設計

### 1. 伺服器端點 `GET /userscript/latest`

- 檢查順序：Host 檢查 → `X-Token`（一律要，不接受同源豁免；沒有或錯誤回 401，不透露開關狀態）→ `userscriptAutoUpdate === false` 回 `403 USERSCRIPT_UPDATE_DISABLED` → 每次請求先看檔案大小（不存在 `404 USERSCRIPT_MISSING`；超過 `512 KiB` 回 `500 USERSCRIPT_TOO_LARGE`，不把檔案讀進記憶體）→ 重讀 `userscriptPath`，讀進來後再檢查一次長度 → 用既有的 `parseUserscriptVersion` 取版本後，**端點自己再做嚴格檢查**（`parseUserscriptVersion` 本身接受寬鬆格式）：不符合 `/^\d+\.\d+\.\d+$/` 或總長 > 20 回 `500 USERSCRIPT_VERSION_INVALID`。
- 回應 `200 { version, code, signature }`：`code` 是檔案原文（不改寫 `@downloadURL` 的埠號，簽章才不會隨埠變動）；`signature = HMAC-SHA256(key = 通行碼, data = UTF-8(code))` 的 64 位小寫十六進位。沿用 `sendJson`（`Cache-Control: no-store`、不加 CORS）。
- 既有的 `GET /userscript/translate.user.js` 不變（不要通行碼，給 Tampermonkey 用）。
- log 不印通行碼、簽章、程式內容。

### 2. 腳本儲存格式（都是單一鍵，一次寫入；每個讀寫各自包 `try`，失敗當作「沒有」或「沒寫成」）

- `loader.override`：JSON 字串 `{ schema: 1, version, code, signature, origin, savedAt }`；清除時寫空字串（不新增 `GM_deleteValue` 權限）。
- `loader.disabled`：布林。`true` 時不執行覆蓋版、不做背景更新。
- `loader.fail`：JSON 字串 `{ signature, count }`。**執行中崩潰的次數**（只是計數，不代表已隔離）。
- `loader.bad`：JSON 字串，**已隔離**版本的清單，每筆 `{ signature, version, reason, at }`，最多 8 筆（新的在前，滿了丟最舊的；讀到舊的單一物件格式當成一筆）。清單裡的簽章不再執行、不再下載。

「計數」和「已隔離」分成兩個鍵：第一次執行中崩潰只加計數，那一版下次仍會執行；第二次才隔離。

### 3. 純邏輯段新增（不碰瀏覽器與 GM 全域，Node 可測）

- `sha256Bytes`／`hmacSha256Hex(keyStr, dataStr)`：同步的純 JS 實作（啟動時要同步驗，不能用非同步的 `crypto.subtle`），以 `TextEncoder` 轉位元組；`equalHex(a, b)` 固定長度比較。
- `parseSemver`／`compareVersions`：嚴格 `x.y.z`（各段純數字、總長 ≤ 20）。
- `validateOverrideRecord(raw, { builtinVersion, token, origin, maxBytes })` → `{ ok: true, version, code, signature }` 或 `{ ok: false, reason, keep }`。依序：JSON 可解析、`schema === 1`、`origin` 等於目前配對的伺服器、版本合法且**嚴格大於**內建版、`code` 非空且 ≤ `maxBytes`、`code` 標頭的 `@version` 等於紀錄的 `version`、有通行碼、HMAC 相符。**只有「沒有通行碼」是 `keep: true`（保留紀錄、這次用內建版）；其餘失敗都是 `keep: false`（清除）。**
- `validateUpdateResponse(json, { builtinVersion, storedOverrideVersion, token, badSignature, maxBytes })`：形狀合法、標頭版本相符、**嚴格大於**內建版與「當下儲存裡的」覆蓋版、大小不超限、簽章不是被隔離的那一個、HMAC 相符。
- `decideBoot({ isSettings, disabled, record, bad, token, origin, builtinVersion, maxBytes })`：純函式，回傳 `{ run: 'builtin' | 'override', rec?, reason, clearOverride }`，把下面啟動流程第 2–5 步的判斷集中在一處（好測）。

### 4. 啟動流程（`bootLoader()`，全程同步，`document-start`）

原則：**外層啟動器是唯一不能靠載入器自己更新的部分，所以做得越小越好；不做「同一次載入內把覆蓋版的副作用還原再改跑內建版」**（還原不乾淨時會有兩份腳本同時動頁面，比沒有更糟）。壞掉的覆蓋版最多影響「第一個遇到它的那一次頁面載入」，下一次載入一定回到內建版。

檔尾分流三路：Node → 匯出純邏輯；被載入器執行（有 `__IMT_LOADER__` 參數且 `isOverride`）→ `startBrowser(__IMT_LOADER__)`；其餘 → `bootLoader()`。

`bootLoader()` 的保證：**內建版與覆蓋版恰好啟動其中一個、最多一次**。用兩個旗標 `builtinStarted`、`overrideEntered`；最外層 `catch` 裡若兩個都還是 `false` 就啟動內建版。

1. 不是最上層框架就結束。
2. **設定頁（`isSettingsPage(location.href)`）直接執行內建版**：不驗、不執行、不動已存的覆蓋版（設定頁的 CSP 是本專案自己訂的，本來就不准動態執行）。背景更新與外層的選單項照做。另外在 `<html>` 寫 `data-imt-loader`：`off`（已停用）／`none`（沒有覆蓋版）／已存覆蓋版的版本字串（只取版本，不驗證），方便不開 Prime Video 就確認「新版下載到了沒」。
3. 讀 `loader.disabled`、通行碼、配對的伺服器、`loader.override`、`loader.bad`（各自 `try`）。
4. `loader.disabled === true`：清掉殘留的覆蓋版，執行內建版。
5. `validateOverrideRecord` 不通過：`keep` 就原樣留著、否則清除；執行內建版。簽章等於 `loader.bad.signature`：清除、執行內建版。
6. 探測 `new Function('')`；丟例外 → 這個頁面不准動態執行：**不清除、不隔離**，執行內建版（診斷 `loader-fallback { reason: 'eval-blocked' }`）。
7. 編譯：以具名參數 `GM_xmlhttpRequest`、`GM_getValue`、`GM_setValue`、`GM_registerMenuCommand`、`GM_info`、`unsafeWindow`、`__IMT_LOADER__`（檔內用到的全部）建立 `new Function(..., rec.code)`（這些在 Tampermonkey 裡是閉包變數，不在全域物件上）。全檔只有探測與這一處使用 `new Function`。編譯丟例外（語法錯誤；此時還沒有任何副作用）→ 隔離、執行內建版。
8. `overrideEntered = true`，呼叫編譯好的函式。`__IMT_LOADER__`（下稱 `loaderHost`）提供：`isOverride: true`、`bootOk(version)`、`onRuntimeTeardown(reason)`、`notifyPlayerOpen()`。內建版也拿到同一種物件（`isOverride: false`，`bootOk`／`onRuntimeTeardown` 不做事）。
    - 覆蓋版的 `startBrowser(loaderHost)` 在**確認必要的啟動都完成之後**才呼叫 `bootOk`。現有的 `startBrowser` 會把啟動例外吞掉、`guard(..., 'init')()` 出錯也照樣返回，所以要讓 `startPrimeVideo`／`startSettingsPage` 回報結果：逐條（對照 0.3.4 的 `startBrowser`）：①不是最上層框架：外層第 1 步就結束，覆蓋版不會被執行。②設定頁：外層直接跑內建版，覆蓋版不會被執行。③非 https 的其他頁面：沒有東西要啟動，算成功。④https 頁面（`startPrimeVideo`）：`startPrimeVideo` 或 `registerMenu` 丟出例外（現在被 `startBrowser` 的兩個 `catch` 吞掉並記 `startup-error`）＝失敗；換 `fetch` 時丟例外（`hookError` 有值而且不是 `fetch-missing`）＝失敗；`guard(..., 'init')()` 跑完後 `life.isDead()` 為真＝失敗；`fetch-missing`（頁面沒有 `fetch`，是環境問題，內建版也一樣）＝算成功。換 `fetch` 與 `init` 都是同步完成的，所以 `bootOk` 可以在 `startBrowser` 返回前同步呼叫。**判斷放在 `startBrowser` 這一側（會跟著覆蓋版更新），外層只認「有沒有同步呼叫過 `bootOk`」。**
    - `bootOk` 是**同步**呼叫的（`startBrowser` 返回前）；外層記下「已確認」，診斷 `loader-boot { mode: 'override', active, builtin }`。
    - 函式同步丟例外，或返回時沒有呼叫過 `bootOk` → 隔離該簽章（寫 `loader.bad`、清 `loader.override`；清之前照第 9 步的規則重讀核對簽章），診斷 `loader-fallback { reason, thisPage: 'no-script' }`。**這一次載入不再啟動內建版**（覆蓋版可能已經換掉 `fetch`、註冊了選單，再啟動一份會變成兩份同時動頁面）；下一次載入就是內建版。
    - 覆蓋版啟動時卡死（無窮迴圈）沒有自動保護：救法是把修好的更大版本放上磁碟、重新整理設定頁（設定頁永遠跑內建版並照常下載），或從 Tampermonkey 停用腳本。
9. **執行中崩潰**：覆蓋版既有的 `teardown('error')` 會呼叫 `loaderHost.onRuntimeTeardown('error')`。外層**先重讀 `loader.override`，只有它的簽章仍然等於「這個執行實例的簽章」時才處理**（別的分頁可能已經換成更新的版本，不能誤刪）：`loader.fail` 同簽章的 `count` 加一（不同簽章就從 1 起算）；`count >= 2` 才寫 `loader.bad` 並清 `loader.override`。
10. **選單**：頁面原有的選單項（設定頁 2 項、Prime Video 3 項）註冊完之後，外層再註冊 1 項——啟用中顯示「停用伺服器更新並清除已下載的程式」（設 `loader.disabled = true`，清空 `loader.override`、`loader.fail`、`loader.bad`），停用中顯示「重新啟用伺服器更新」。這一項由外層（Tampermonkey 裝的那一份）註冊；覆蓋版失敗、甚至這一頁沒有腳本功能時也要註冊。
11. 診斷：`loader-boot { mode, active, builtin, reason }`、`loader-fallback { reason, … }`、`loader-update { ok, version, reason }`；不印通行碼、簽章、程式內容。0.3.4 的探針欄位（`evalOk`、`sandboxMode`、`willUpdate`）移到 `loader-boot` 裡，`probeRuntime()` 移除。

### 5. 背景更新（只由外層做；覆蓋版不做）

- 時機：啟動後，`document.readyState === 'complete'` 就排一個 0 毫秒的計時器去查，否則等 `load` 事件；另外每次播放器打開時（`startBrowser` 在既有的「播放器開啟」邊緣呼叫 `loaderHost.notifyPlayerOpen()`；內建版模式下外層把同一個函式交給它）再查一次。外層自己節流：同一時間只有一筆檢查請求，兩次之間至少 10 分鐘。有通行碼、`loader.disabled !== true` 才查。
- 請求：`GM_xmlhttpRequest` `GET <配對的伺服器>/userscript/latest`，帶 `X-Token`、`anonymous: true`、逾時 10 秒。
- **寫入前在回呼裡全部重讀一次**：通行碼、配對的伺服器（必須等於送出請求時的那一個，中途重新配對就丟棄這個回應）、`loader.disabled`、`loader.bad`、以及**當下儲存裡的 `loader.override` 版本**（新版必須嚴格大於它；不是用啟動時讀到的舊值）。通過 `validateUpdateResponse` 才寫入。這樣多個分頁的回應倒著回來也不會把新版蓋成舊版。GM 儲存沒有「讀了再寫」的原子操作，極端的交錯下最壞結果是多下載一次，不會執行沒驗過的程式（啟動時一律重驗）。
- 寫入成功時清掉 `loader.fail`（新的一版重新計數）。寫入失敗只記診斷。
- **不熱抽換**：新版在「下載成功之後的下一次頁面載入」才生效。通常是改完磁碟上的檔之後第二次載入；若使用者在下載完成前就重新整理，則是再下一次。
- **伺服器端的「關掉就清除」**：回 403 而且錯誤碼是 `USERSCRIPT_UPDATE_DISABLED` 時，清掉已存的覆蓋版與失敗計數（不隔離，重新打開後同一版可再下載）；這一次載入照跑，下一次載入回內建版。清之前重讀核對：配對的伺服器沒變、本機沒停用、儲存裡的覆蓋版仍是送出請求時看到的那一份。用途：覆蓋版「啟動成功但功能壞掉」而使用者不在時，從伺服器把 `userscriptAutoUpdate` 關掉就能讓腳本退回內建版。
- 其他 403、401、404（舊伺服器）、網路錯誤、逾時：記診斷，不動已存的覆蓋版。

### 6. 版本規則

- 覆蓋版必須嚴格大於內建版；Tampermonkey 之後把內建版更新到同版或更高時，覆蓋版自動被忽略並清除。
- 新下載的必須嚴格大於目前的覆蓋版（不降版）。要退回舊內容：把舊內容配上更大的版本號再放上去，或從選單清除。
- 被隔離的簽章不會再被下載；修好之後內容變了（簽章就變了）即可再被接受，但仍須版本更大。

## 安全分析（照實寫，不誇大簽章的作用）

- **信任的對象**：能在配對的 `127.0.0.1:<埠>` 上回應、而且拿得到通行碼的程式。這和現在「翻譯結果信任誰」相同（見 `imt-lite/security.js` 開頭：防的是瀏覽器裡的網頁，同一使用者帳號的本機程式不在防護範圍內）。**差別是後果變大**：以前最多拿到錯的譯文，現在是能在 Prime Video／Amazon 影片頁的網頁環境執行程式。同帳號的惡意本機程式本來就能做更糟的事（讀瀏覽器資料、改 `config.json`），所以信任邊界沒有移動，但這一點要讓使用者知道（寫進報告）。
- **簽章擋得住什麼**：別的本機服務剛好佔了同一個埠、回應被截斷或損毀、儲存內容損毀、通行碼換過後的舊內容。
- **簽章擋不住什麼**：惡意程式先佔住那個埠——腳本送出的請求標頭裡就有通行碼，它拿到後可以當場簽出合法簽章。要防這個得改成不送明文通行碼的認證（挑戰－回應），不在這次範圍。
- **網頁（含惡意網站）能不能讓腳本執行它的程式**：不能。端點要通行碼、沒有 CORS、有 Host 檢查，網頁既送不出合法請求也讀不到回應；腳本只向通過 `isAllowedServerOrigin` 的 `http://127.0.0.1:<埠>` 發請求；覆蓋版只從 GM 儲存讀，網頁寫不進去。
- **腳本跑在網頁環境（raw）帶來的限制**：Prime Video 自己的網頁程式和腳本在同一個環境，理論上可以動手腳（例如改掉內建函式）干擾檢查或攔截資料。這在載入器之前就是如此（報告 A34），載入器沒有讓它變更糟：網頁程式本來就能在自己的頁面上執行任何程式。
- 設定頁有 `X-Frame-Options: DENY`，腳本只在最上層框架啟動，維持不變。

## 失敗情境

| 情境 | 處置 |
|---|---|
| 儲存內容壞掉（截斷、不是 JSON、缺欄位、讀取丟例外） | 清掉，執行內建版；下次背景更新重新下載 |
| 伺服器上的版本沒有比較新 | 不下載 |
| 內建版被 Tampermonkey 更新到同版或更新 | 啟動時忽略並清除覆蓋版 |
| 通行碼換過 | 啟動時驗簽不符 → 清掉、用內建版；背景更新用新通行碼重新下載 |
| 覆蓋版編不過（還沒有任何副作用） | 隔離該簽章、清掉、同一次載入內改用內建版 |
| 覆蓋版啟動丟例外／沒回報啟動成功 | 隔離該簽章、清掉；這一次載入沒有腳本功能，下一次載入用內建版 |
| 覆蓋版啟動時卡死 | 沒有自動保護；放修好的更大版本後重新整理設定頁即可換掉 |
| 覆蓋版執行中崩潰 | 累計 2 次隔離並清掉，下一次載入回內建版 |
| 這個頁面不准動態執行（日後被收緊的網站） | 用內建版，**不清除**覆蓋版 |
| 設定頁 | 一律內建版，不碰覆蓋版 |
| 沒有通行碼（還沒配對） | 用內建版，覆蓋版原樣保留，不做背景更新 |
| 多個分頁同時下載或同時清除 | 寫入與清除前都重讀核對；最壞多下載一次 |
| 伺服器把更新開關關掉（403＋`USERSCRIPT_UPDATE_DISABLED`） | 清掉覆蓋版（不隔離），下一次載入回內建版 |
| 伺服器沒開／其他 403／回 404 | 不更新，已存的覆蓋版照用 |
| 寫入儲存失敗 | 記診斷，維持原狀 |

## 測試方式

### 自動測試（`cd imt-lite && npm test`；先寫會失敗的測試再實作）

1. `config.test.js`：`userscriptAutoUpdate` 預設 `false`、舊設定檔自動補、非布林被拒、可經 `PUT /api/settings` 切換。
2. `userscript-route.test.js`：沒通行碼／錯通行碼／只有同源標頭都 401；Host 不對 403；`POST` 405；正確通行碼回 `200`，`signature` 與 `node:crypto` 算的一致，標頭有 `no-store`、沒有 CORS；改了檔案內容下一筆請求就拿到新的 `version`／`code`／`signature`；開關關掉回 403（不帶通行碼仍是 401）；檔案不存在 404、版本不合法 500、超過 512 KiB 500；回應與 log 不含通行碼。
3. `userscript-static.test.js`：版本斷言；`new Function` 只出現在載入器的兩行（探測與執行），`eval(` 仍然沒有；純邏輯段不碰瀏覽器／GM 全域；`require` 不會觸發 `bootLoader`；診斷行不含通行碼／簽章／程式內容。`hmacSha256Hex` 對照 RFC 4231 測試向量與 `node:crypto`（空字串、中日文、超過 64 位元組的金鑰、整份 `translate.user.js`）。`compareVersions`、`validateOverrideRecord`（含「沒通行碼 → 保留」）、`validateUpdateResponse`、`decideBoot` 的各種邊界。
4. `userscript-browser.test.js`（假瀏覽器環境，`makeEnv` 加上「不准 `new Function`」「觸發 `load`」「`readyState` 可設」「GM 儲存讀寫可指定丟例外」的能力）：
   - 儲存裡有較新的合法覆蓋版 → Prime Video 頁執行的是覆蓋版（`loader-boot { mode: 'override' }`）、`pageWin.fetch` 由它接手、選單是原有 3 項＋外層 1 項、`GM_*` 只靠參數傳入也能運作、沒有遞迴啟動、內建版沒有被啟動。
   - 覆蓋版語法錯誤 → 隔離、同一次載入跑內建版（只有一份）。
   - 覆蓋版啟動丟例外／沒呼叫 `bootOk`（例如 `fetch` 沒換成、初始化把生命週期收掉）→ `loader.bad` 有紀錄、`loader.override` 被清空、**內建版沒有被啟動**、外層選單項仍註冊；下一次啟動跑內建版。
   - 不准動態執行 → 用內建版，`loader.override` 保留。
   - 設定頁：有合法覆蓋版也跑內建版、`data-imt-userscript` 是內建版本、`data-imt-loader` 是覆蓋版版本、選單是原有 2 項＋外層 1 項、照樣做背景更新。
   - 沒有通行碼：內建版、覆蓋版保留、不發更新請求。每一種 GM 儲存讀／寫丟例外：內建版仍恰好啟動一次。
   - 通行碼換過 → 舊覆蓋版被清掉；背景更新用新通行碼下載到新版；下一次啟動生效。
   - 背景更新：`readyState` 是 `complete` 時不等 `load` 就查；合法新版被寫入但這一次載入不切換；拒絕錯簽章、沒通行碼、版本沒比較新、太大、403、404、被隔離的簽章；回應回來時儲存裡已有更新的版本（別的分頁先存了）→ 不覆寫；送出後配對換了 → 丟棄；`notifyPlayerOpen` 10 分鐘內不重複查、同時只有一筆。
   - 覆蓋版執行中 `teardown('error')`：第一次只加計數、第二次才隔離並清空；儲存裡的覆蓋版已被換成別的簽章時不動它。
   - 外層選單項：停用並清除（下一次啟動跑內建版、不發更新請求）；再點重新啟用。
   - 沒有覆蓋版時，行為與加入載入器之前相同（既有測試全過）。
5. 靜態測試再加一條：檔內用到的每一個 `GM_*` 識別字與 `unsafeWindow`（含 `GM_info`），都必須出現在 `new Function` 的參數名單裡，而且呼叫時照同樣順序傳入。假瀏覽器環境裡這些可能剛好是全域變數，漏傳也會過；真的 Tampermonkey 裡會是 ReferenceError，好的版本會被隔離。

### 真機驗收（Edge＋Tampermonkey 5.5.1；要等這一版被裝上之後）

0. 使用者按完更新先別離開：先跑完第 1 步（`0.4.1` 生效），再放 `0.4.2` 證明「覆蓋版換覆蓋版」也通，兩輪都過才算裝好；不過就趁他在場修好再請他按一次。每次重啟伺服器後確認 `/userscript/latest` 回 200。
1. 把磁碟上的腳本改成更大的版本號並加一個可辨識的診斷欄位，不碰 Tampermonkey：重新整理設定頁（`data-imt-loader` 在再一次重新整理後變成新版本號），再載入 Prime Video：console 出現 `loader-boot { mode: 'override' }`，字幕翻譯正常。
2. 設定頁：`data-imt-userscript` 仍是內建版本、功能正常，覆蓋版還在。
3. 故意放一個啟動就丟例外的版本（**只在 `__IMT_LOADER__.isOverride` 為真時才丟**：磁碟上的檔同時是 Tampermonkey 的更新來源，萬一被自動裝成外層，不能連外層一起壞）：Prime Video 第一次載入出現 `loader-fallback`，再載入一次是內建版、字幕正常；再放修好的更大版本，下載後的下一次載入恢復成覆蓋版。
4. 伺服器開關關掉：`/userscript/latest` 回 403；有覆蓋版的頁面在下一次更新檢查後清掉它，再下一次載入回內建版；開關打開後同一版可再下載。
5. 背景更新不影響開播（對照伺服器 log 與 console 時間）。
6. 選單「停用伺服器更新並清除已下載的程式」需要使用者親手點（Claude 的工具點不到 Tampermonkey 選單）：點完重新整理，回到內建版、不再發 `/userscript/latest`。

## 分批與順序

- **比號碼牌的腳本那一批先做**（使用者 2026-12-07 的決定：先把載入器裝上，他離開期間新版才送得進去）。
- **整個載入器（腳本、伺服器端點、`config.js`、全部測試）都在 git worktree 從 HEAD 做**：主工作目錄的 `translate.user.js` 會被伺服器即時提供給 Tampermonkey，半成品不能出現在那裡；主工作目錄同時有號碼牌伺服器批的未提交改動，也不能混在一起。
- 號碼牌伺服器批在 `main` 審完先 commit，再把載入器分支併進來（`config.js`／`server.js`／`config.test.js` 會有小的加法衝突），合併後跑一次全部測試。
- 測試全過＋Codex 審過 → commit、腳本併回 `main` → 重啟伺服器 → 用 `PUT /api/settings` 把這台的 `userscriptAutoUpdate` 打開 → 使用者按一次 Tampermonkey 更新。

## 不做什麼

- 不熱抽換、不自動重新整理使用者的頁面。
- 不改 `GET /userscript/translate.user.js`、不拆檔、不加建置工具或相依套件。
- 不在設定頁加開關或文字。
- 不做挑戰－回應或非對稱簽章。
- 不新增 `@grant`、`@match`、`@connect`（改這些仍然要走一次 Tampermonkey 更新，載入器更新不了標頭）。
- 這一版不把腳本改成隔離環境（整個專案開發完才做，屆時拿掉載入器；見報告 A34）。實測：在這台 Edge＋Tampermonkey 5.5.1 上，標頭加 `@sandbox JavaScript` 或 `@sandbox DOM` 都沒有真的隔開（回報的模式仍是 `raw`、腳本寫到 `unsafeWindow` 的東西網頁看得到、能不能動態執行仍跟著網頁的規則）。

## 風險與未知

- **Amazon 影片頁（`amazon.co.jp`／`amazon.com`）能不能動態執行沒測**；不能的話那些頁面用內建版。
- **第一次生效仍要一次 Tampermonkey 更新**（自動或使用者按一次）；之後才不用。
- **下載後的下一次載入才生效**；Prime Video 分頁若一直不重新整理，會一直跑舊版（開播放器時會再檢查並下載，但仍要重新整理才換）。
- 覆蓋版能改的只有程式本體；標頭（權限、適用網站）改不了。
- 同步 SHA-256 對約 150 KiB 的程式在每次啟動多花幾毫秒（實作後量）。
- 外層啟動器本身改不了（它是 Tampermonkey 裝的那一份）；它有錯只能再走一次 Tampermonkey 更新。所以外層刻意做小、測試要蓋滿。
- 覆蓋版「啟動成功但功能壞掉、又不丟例外」沒有自動保護：要靠放更大的修正版，或使用者從選單停用。
- 伺服器開關預設關：別人拿這份程式去用時，載入器不會自己生效。這台機器由 Claude 依使用者指示打開。

## 計畫審查紀錄

- Codex plan-review（2026-12-07，9 點）與處置：
  1. 預設啟用等於把「翻譯配對」升級成「程式執行授權」→ **部分採納**：伺服器開關改成預設關；腳本端不另設啟用步驟（Claude 的工具點不到 Tampermonkey 選單，設了就等於使用者不在時啟用不了），改由覆蓋版紀錄綁定配對的伺服器與通行碼簽章、選單可隨時停用並清除。後果寫進報告讓使用者知道。
  2. `startBrowser()` 會吞掉啟動例外、回滾不完整 → 採納：啟動結果改成明確回報（`fetch` 已換成且生命週期還活著才 `bootOk`）；並且**不做同頁回滾**，失敗的那一次載入不啟動任何一份。
  3. `loader.bad` 同時當計數與隔離會矛盾 → 採納：分成 `loader.fail` 與 `loader.bad`。
  4. 跨分頁覆寫／誤刪 → 採納：寫入與清除前重讀核對。
  5. 沒通行碼時保留或清除互相矛盾、儲存例外可能讓內建版沒啟動 → 採納：只有沒通行碼是保留；每個儲存操作各自 `try`；旗標保證恰好啟動一份。
  6. Prime 頁沒有 `data-imt-userscript`、選單數量依頁面不同 → 採納：測試與驗收改看 `loader-boot` 診斷；選單寫成「原有項目＋外層 1 項」。
  7. 「兩次載入」不精確、`readyState` 已完成時不會有 `load`、缺播放器開啟的介面與去重 → 採納。
  8. 設定頁不必讀、驗覆蓋版 → 採納。
  9. `parseUserscriptVersion` 不嚴格 → 採納：端點自己做嚴格檢查。
- Claude 自己加的簡化：原本想用跨載入的「啟動標記」防覆蓋版啟動時卡死，但多分頁同時啟動時可能把好的版本誤判成壞的；同步丟例外與沒回報成功都能當場處理，卡死則可從設定頁換掉，所以不加這個標記。
- 實作後 Codex 審 diff（整份 1 次＋驗收）：採納並修——①伺服器關掉更新時清除覆蓋版（原計畫是不動；改掉的理由是使用者不在時要有不靠選單的退路）；②隔離紀錄改成最多 8 筆的清單；③端點先看檔案大小再讀；④過期的 403 回呼不可清掉別的分頁剛存的新版。不修——⑤「別的本機程式佔住同一個埠並自行配對，就能建立自己的簽章信任」：已在安全分析列為已知，同帳號的本機程式不在防護範圍；⑥「伺服器換回舊版本時，壞的覆蓋版還留著」：版本必須嚴格變大是刻意的，退路是放更大的版本或從伺服器關掉更新；⑦「看完大小到讀檔之間檔案被換成超大檔」：那個檔是專案自己的腳本，實際到不了。
