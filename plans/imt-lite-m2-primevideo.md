# imt-lite 第二階段：Prime Video 字幕翻譯 — 實作計畫

> 由 Claude 撰寫。Antigravity 草案這次沒有採用：它執行期間工作區剛好有別的實作在改檔，工具判定「唯讀期間工作區有變動」而作廢，不是草案內容的問題。
> 使用者已確認動工（決策 A19 a）、原版字幕框由腳本隱藏（A20 a）、腳本由 Claude 在使用者的 Edge 安裝（A21 a）。

## 0. 機制筆記

- 系統與職責：imt-lite＝本機 Node 伺服器（`imt-lite/server.js`，只綁 `127.0.0.1`、`X-Token`、呼叫隔離過的 `claude -p`、快取、佇列）＋設定頁。這個階段新增**瀏覽器腳本**（Tampermonkey），職責是：在 Prime Video 拿到播放器下載的字幕檔 → 送本機伺服器翻譯 → 在影片上疊雙語字幕。腳本不直接接觸任何 AI 服務。
- 症狀所在：新功能，沒有既有症狀。
- 現況為何如此：第一階段只做了伺服器與設定頁；`/translate/subtitles` 一次收整份字幕（上限 600 句、6 萬字元），沒有任何瀏覽器端程式。
- 改什麼、牽動誰：新增 `imt-lite/userscript/translate.user.js`；伺服器加「腳本下載」路由與翻譯請求的 `context` 欄位；`config.js` 加 `subtitles` 設定區；設定頁加「影片字幕」分頁與「瀏覽器腳本」一列。下游：設定頁（讀寫新設定）、既有測試（精確比對 `settings` 鍵的那幾個）、快取鍵（提示詞升版後舊快取不再命中，屬預期）。
- 怎麼驗整個系統：見第 7 節（T1–T11）。既有 99 項測試與設定頁三個分頁不能壞。

## 1. 目標與不做的事

目標：使用者在 Edge＋Tampermonkey 播放只有日文字幕的 Prime Video 作品時，影片上顯示中文＋日文雙語字幕；同一集第二次看走快取。

不做：插廣告時的時間校正（只提供手動「時間軸偏移」）；Prime Video 以外的影片網站；官方另有中文字幕時自動切換；自動幫使用者打開播放器字幕；懸浮球與網頁文字翻譯（第三階段）。

## 2. 已實測的事實（2026-12-06，使用者的 Edge，葬送のフリーレン S1E1）

- 字幕檔 `https://cf-timedtext.aux.pv-cdn.net/…/<uuid>.ttml2`，由頁面的 `fetch` 下載（非 XHR），約 3.7 萬字元。**播放器字幕關著時不下載**，打開才下載。
- 結構：`<tt xmlns="http://www.w3.org/ns/ttml" ttp:version="2" xml:lang="jp">`；351 個 `<p begin="HH:MM:SS.mmm" end="…">`，已依開始時間排序；`<br/>` 換行；多數句子包一層 `<span style="s2">`；ruby 是巢狀 `<span>`，樣式定義在 `<styling>`：`tts:ruby=container`／`base`／`text`（樣式 id 不固定）；`region="縦右"` 是直排右側（`tts:writingMode=tbrl`），其餘沒指定；7 組時間重疊的句子；內容含說話者「（フリーレン）」、音效「（馬車の進行音）」、音樂「♪～」。
- 無廣告時句子時間與 `video.currentTime` 一致。有廣告的情況沒驗到。
- 播放器在作品詳細頁內開啟（網址不變、不重新載入）；頁面另有一個不在 `#dv-web-player` 內的預告 `<video>`；`#dv-web-player .atvwebplayersdk-video-surface` 存在；播放時 `#dv-web-player` 有 class `dv-player-fullscreen`。原生字幕選取器（`.atvwebplayersdk-captions-overlay`、`.atvwebplayersdk-captions-text`）沒驗到。
- 原版擴充功能在 Prime Video 有啟用，字幕框是 `#immersive-translate-caption-window`（內含 shadow root）。
- 量測：351 句一次送 `/translate/subtitles`（sonnet）135.6 秒，輸入 10,500／輸出 18,401 token，約 0.39 秒／句；每次呼叫固定開銷約 1.3–1.5 秒；字幕逾時預設 180 秒；伺服器同時最多 2 個 claude、排隊上限 20。
- **G1 關卡實測結果（2026-12-06，關卡版腳本裝進使用者 Edge 的 Tampermonkey，葬送のフリーレン S1E1／E2）——T2 四項全過**：
  - 安裝：Tampermonkey 的安裝確認頁是擴充功能自己的頁面，瀏覽器工具操作不到，由使用者按「安裝」。之後每次更新腳本也要使用者按一次。
  - 腳本有被執行、自動配對成功（設定頁 `<html data-imt-userscript="0.2.0">`、`pair-result ok`，位址 `http://127.0.0.1:8787`）。設定頁上腳本啟動時 `readyState` 已是 `interactive`（不影響配對）。
  - Prime Video 上腳本啟動時 `readyState=loading`、`<head>` 已存在；`unsafeWindow.fetch` 的包裝在頁面環境生效（頁面看到的 `fetch` 不是原生的），攔到字幕檔：主機 `cf-timedtext.aux.pv-cdn.net`、45,887 位元組、351 句、`xml:lang="jp"`。**主方案可行，4.2 的備案（注入 `<script>`）不做。**
  - 從 Prime Video 用 `GM_xmlhttpRequest`（帶 `anonymous: true`）：`/api/settings` 200、`/health` 的 `ok` 為 true、`/translate/subtitles` 送 1 句 200（`X-Cache: MISS`，約 5 秒）。
  - 從搜尋頁點進作品頁、再開播放器，都**沒有重新載入頁面**（腳本只啟動一次）。`#dv-web-player` 和裡面的 `<video>` 在還沒播放時就存在，之後一直沿用同一個元素。
  - 開始播放：`emptied` → `loadstart`（`currentSrc` 換新）→ `durationchange` → `loadedmetadata` → `play`。字幕檔在使用者打開字幕時才下載。
  - 換集（按「下一集」或從集數清單選；字幕開著）：用另外包一層的 `fetch` 量到「開始下載」的時間點，實際順序是 **第一次 `emptied` → 約 0.4 秒後開始下載新一集的字幕檔 → 約 10 毫秒後第二次 `emptied` → `loadstart`（新來源）→ 約 40 毫秒後字幕回應到 → `loadedmetadata` → `seeking`／`seeked` → `playing`**。也就是字幕下載是在兩次 `emptied` **之間**開始的；字幕檔走瀏覽器快取時回應只要 3–9 毫秒，可能比第二次 `emptied` 還早到。換回看過的那一集會再下載一次同一份字幕檔（路徑與內容都相同）。
  - 在播放器關字幕再打開：**不會重新下載字幕檔**，也沒有任何影片事件。
  - 關閉播放器（左上 X）：`#dv-web-player` 與 `<video>` 都還在，只是 `#dv-web-player` 的 class `dv-player-fullscreen` 被拿掉；接著 `emptied` → 約 0.3 秒後第二次 `emptied` → `loadstart` → `loadedmetadata` → `seeking`／`seeked`（把同一集預載到續看位置），**這段沒有字幕下載**。
  - 關閉後再開同一集：**沒有 `emptied`、沒有 `loadstart`、沒有字幕下載**，只有 class 加回來和 `seeking`／`seeked`／`playing`；而且播放器的字幕會被重設成「關」。使用者再把字幕打開時才下載字幕檔（這次下載前後沒有任何 `emptied`）。開播時字幕是關的也一樣：不下載，打開字幕時才下載。
  - 原生字幕：`.atvwebplayersdk-captions-text`（`<span>`）存在，**只在有台詞的時候才在 DOM 裡**，兩句之間與字幕關閉時都不存在；`.atvwebplayersdk-captions-overlay` 不存在。它的上層依序是 `span` → `p` → `div` → …（上層的 class 是雜湊名，不能當選取器）。
  - 字幕鈕：只有控制列顯示時才在 DOM 裡；`aria-label` 開著時是「關閉字幕」、關著時是「開啟字幕」（文字隨介面語言變，不能寫死）。
  - 作品名：作品頁的 `h1[data-automation-id="title"]` 一直在（「葬送のフリーレン」）；播放器裡的 `.atvwebplayersdk-title-text` 只有控制列顯示時才在，內容相同；`document.title` 在腳本啟動時是空的、在搜尋頁是「Prime Video: 搜尋」，不穩定；`.atvwebplayersdk-subtitle-text` 不存在。
  - 這次實測時原版擴充功能的字幕框（`#immersive-translate-caption-window`）沒有出現。
  - 沒驗到：換字幕語言（這部作品只有日文字幕）；廣告。

## 3. 涉及檔案

新增：
- `imt-lite/userscript/translate.user.js`：單一檔，不用建置工具。檔內分兩段：**純邏輯段**（不碰 DOM／GM，可在 Node `require`）與**瀏覽器段**。檔尾用 `if (typeof module === 'object' && module.exports) { module.exports = 純邏輯; } else { 啟動瀏覽器段 }` 分流，測試直接 `require` 這個檔。
- `imt-lite/prompts/subtitles-v2.md`：在 v1 基礎上加「前文只供參考、不要翻譯、不要輸出」的規則。
- 測試：`imt-lite/test/userscript-ttml.test.js`、`userscript-schedule.test.js`、`userscript-cues.test.js`、`userscript-static.test.js`；樣本 `imt-lite/test/fixtures/sample.ttml2`（自己寫的仿真內容，不是真字幕）。

修改：
- `imt-lite/server.js`：路由 `GET /userscript/translate.user.js`；`meta` 加 `userscriptVersion`。
- `imt-lite/subtitles.js`：請求可帶 `context`；提示詞改讀 v2；`context` 進快取鍵。
- `imt-lite/config.js`：`subtitles` 設定區（預設值、驗證、`sanitizePatch`、`toPublicSettings`）。
- `imt-lite/settings.html`：「影片字幕」分頁、伺服器分頁的「瀏覽器腳本」一列、三語字典新鍵；「閱讀方式」等說明裡「等字幕功能上線後才生效」的字樣改掉。
- 既有測試：`test/config.test.js`、`test/security-and-api.test.js`、`test/subtitles.test.js`、`test/settings-i18n.test.js`。
- `.gitignore`：確認真字幕檔不會進 git（`*.ttml2` 只允許 `test/fixtures/sample.ttml2`）。

## 4. 設計

### 4.1 腳本標頭與權限

```
// @name         imt-lite
// @namespace    imt-lite
// @version      0.3.0
// @match        https://www.primevideo.com/*
// @match        https://*.amazon.co.jp/*video*
// @match        https://*.amazon.com/*video*
// @include      /^http:\/\/127\.0\.0\.1:\d+\/settings/
// @run-at       document-start
// @grant        GM_xmlhttpRequest
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_registerMenuCommand
// @grant        unsafeWindow
// @connect      127.0.0.1
// @downloadURL  http://127.0.0.1:8787/userscript/translate.user.js
// @updateURL    http://127.0.0.1:8787/userscript/translate.user.js
```

- `@connect` 只有 `127.0.0.1`：腳本的跨網域請求只能打本機。
- `@match` 先只收 `primevideo.com`、`amazon.co.jp`、`amazon.com`（使用者實際用的是 primevideo.com）。規格書列的 `amazon.co.*`、`amazon.*` 太寬，會讓腳本在所有 Amazon 購物頁執行；先不收，之後有需要再加。
- 腳本在 `window.top` 以外的框架不啟動。

### 4.2 攔截字幕（G1）

- `document-start` 時從沙箱把 `unsafeWindow.fetch` 換成包裝函式：照常呼叫原本的 `fetch`，回應是 `https:` 且網址路徑符合 `/\.ttml2(?:$|[?#])/i` 時，讀一份副本交給腳本；讀取失敗只記 log，不影響原回應。**只包 `fetch`**（實測路徑）；`XMLHttpRequest` 這版不包，之後觀察到字幕經 XHR 載入才加。**不限制主機名稱**：G1 只看到一個主機（`cf-timedtext.aux.pv-cdn.net`），樣本太少，寫死尾碼的話換了 CDN 會整個失效而且沒有任何錯誤訊息；改靠其他條件把關（只在 Prime Video 最上層頁面、路徑是 `.ttml2`、2 MB 上限、內容要像 TTML、只讀不改）。
- **有界讀取**：回應有 `Content-Length` 且超過 2 MB → 不讀。否則用 `response.clone().body.getReader()` 逐塊讀，累計位元組超過 2 MB 就 `reader.cancel()` 並丟棄；讀完才用 `TextDecoder('utf-8')` 解成文字。不用 `clone().text()`（那會先把整份讀進記憶體才檢查大小）。
- **什麼時候不讀**：設定已讀到且功能是關的（`subtitles.primeVideo=false`、目前網域在 `general.disabledSites`）→ 包裝函式直接放行，不做副本。設定還沒讀到 → 只暫存「最新的一份」（1 份、≤ 2 MB），設定讀到後決定用或丟。
- **使用者只是在這個分頁從選單關掉翻譯時，照常讀副本、照常更新「目前是哪一份字幕」**，只是不送翻譯、不顯示字幕層。原因（審查後改）：關著的期間換集或換字幕軌，播放器不會再下載一次；不跟著更新的話，再開翻譯會畫回舊的那一份，或整集沒有字幕還誤跳「請打開字幕」。
- **字幕檔屬於哪個影片來源，以「開始下載的當下」為準**：包裝函式被呼叫時記下當時的影片來源序號；序號只在「一次換來源的第一個 `emptied`」加一——換來源時 `emptied` 會連發兩次、新字幕在兩次之間開始下載（第 2 節），所以第二個不能再加。判法用狀態不用時間：`loadstart` 之後的第一個 `emptied` 才算（腳本啟動時視為已經有過 `loadstart`），算過之後到下一個 `loadstart` 之前的 `emptied` 一律不算；回應讀完時序號已經變了 → 丟棄（上一集太晚到的回應不能蓋掉新一集）。同一個影片來源內再比「下載開始的先後」：每次字幕下載開始時發一個遞增編號，讀完時若編號比目前採用那一份的還舊 → 丟棄（晚到的舊字幕軌不能蓋掉後選的那一軌）。記序號之前，先同步確認 `#dv-web-player video` 是不是還是原本那個元素；換了就當場重掛並加一，這樣新元素的字幕下載拿到的是新序號，不會被誤丟。例外：請求網址本身不像字幕、要到回應的最終網址（轉址後）才認得出來的，開始時不查 DOM、序號記成「未知」，在回應端認出是字幕的當下才做同一個確認並以當下的序號為準（這種請求沒有「晚到的上一集回應」保護，因為本來就判不出來）。
- **讀不懂的候選不取代正在用的字幕**：先解析，解析出 0 句（或不像 TTML）而目前已有可用的工作階段 → 只記診斷、不開新世代；目前沒有工作階段才顯示「看不懂這份字幕」。
- **只讀取、不竄改**：原回應原樣交給播放器。包裝函式內全部 `try/catch`，任何例外都不能讓播放器的請求失敗。
- 備案（注入 `<script>`＋`postMessage`）**不做**：G1 實測主方案可行。
- 攔到的內容先做長度上限（2 MB）與「看起來是 TTML」（含 `<tt`）檢查，不符合就丟棄。

### 4.3 連上伺服器與配對（G1、G2）

- 腳本用 `GM_xmlhttpRequest` 打 `<伺服器位址>/health`、`/api/settings`、`/translate/subtitles`，都帶 `X-Token`。伺服器位址與通行碼存在 Tampermonkey 的儲存（`GM_setValue`），不放 `localStorage`、不寫進 Prime Video 頁面的 DOM、不印到 console。
- **自動配對**：腳本在 `http://127.0.0.1:<port>/settings` 上執行時，用頁面自己的同源 `fetch('/api/settings')`（設定頁本來就靠它拿通行碼）取得通行碼，存進 GM 儲存；**伺服器位址取設定頁當下的 `location.origin`**（實際在監聽的位址），不用回應裡的 `settings.port`（那是存檔值，改了還沒重啟時會和實際不同）。並在 `<html>` 上寫 `data-imt-userscript="<版本>"`（只放版本，不放通行碼）讓設定頁知道腳本已裝。**不新增任何會交出通行碼的接口**；其他網站拿不到（瀏覽器同源政策＋伺服器既有的 `/api/*` 同源檢查都不變）。
- **「連上了」的判定**：`/health` 回 HTTP 200 **且** JSON 的 `ok === true` 才算；只看狀態碼不算。翻譯回 `ISOLATION_CHECK_FAILED`、`SPAWN_ERROR` → 提示「伺服器的 Claude 檢查沒過，請看設定頁」，停止送翻譯、不重試。
- 手動備用：Tampermonkey 選單「設定通行碼」用 `prompt` 貼上。
- 選單：「開啟設定」「開關翻譯（這個分頁）」「設定通行碼」。選單文字依 `general.uiLang`。
- 伺服器回 401／403 → 提示「通行碼不對，請開一次設定頁重新配對」；連不上 → 提示「伺服器沒開」。

### 4.4 解析 TTML2（G3，純邏輯）

`parseTtml(text) → { lang, cues: [{ id, begin, end, text, vertical }] }`，不依賴 DOM（Node 沒有 `DOMParser`），用小型標籤掃描器：

- 取 `<tt … xml:lang>`；`normalizeLang`：`jp`→`ja`，其餘取連字號前的主語言小寫。
- 掃 `<styling>` 的 `<style xml:id tts:ruby=…>`，建「樣式 id → ruby 角色」表；`<p>` 內遇到樣式角色為 `text` 的 `<span>`（或 `<rt>`、`<rp>` 元素）整段丟棄；`container`／`base` 只取內文。
- `<br/>`→`\n`；其他標籤去掉留內文；解 XML 實體（`&amp; &lt; &gt; &quot; &apos; &#N; &#xN;`）；每行去頭尾空白、去空行。
- 時間：`HH:MM:SS.mmm`、`HH:MM:SS:FF`（依 `ttp:frameRate`，沒有就當 30）、`12.5s`、`500ms`；`end` 缺少時用 `dur`。解析不了的那一句丟棄。
- `vertical`：該句的 `region` 對應的 `<region>` 帶 `tts:writingMode` 為 `tb*`。
- `id`＝`c<序號>`（依檔內順序，從 1 起）。輸出依 `begin` 穩定排序。
- 文字為空的句子丟棄。整份解析不出任何句子 → 回 `{ cues: [] }`，呼叫端顯示「看不懂這份字幕」提示，不拋例外。

### 4.5 分段與排程（G4，純邏輯＋瀏覽器段）

- **固定切段**：依句子順序累加，滿 30 句**或**該段原文合計超過 6,000 字元就切下一段（最後一段不足也成段）。切法只跟字幕內容有關、跟播放位置無關，所以同一集每次切出來的段都一樣，伺服器快取才會命中。單句超過 2,000 字元（不是正常字幕）→ 不送翻譯，該句只顯示原文。這些上限都遠低於伺服器的限制（600 句、6 萬字元），所以腳本不會送出伺服器必定拒絕的請求。
- 30 句的理由：量測約 0.39 秒／句＋固定開銷約 1.4 秒 → 一段約 13 秒；滿足「開始後 20 秒內出現第一句中文」。351 句＝12 段。
- **順序**：`planOrder(chunkCount, currentChunk)`＝目前播放位置所在那段 → 往後到最後一段 → 再回頭從第一段到目前之前。跳轉時重新計算：尚未送出的段依新位置重排，已送出的不取消。
- **從哪一段開始**：字幕檔在 `loadedmetadata` 之前就下載完（第 2 節），那時 `currentTime` 還是 0；續看時播放器之後才跳到上次的位置。所以排程器要等「播放位置已知」才啟動：影片已在播（`readyState ≥ 3`、沒暫停、沒在跳轉）就立刻啟動；否則等第一個 `playing`、`seeked` 或（`readyState ≥ 1` 且沒在跳轉的）`timeupdate`；另加 2 秒保險（影片一直停著不播也要開始翻）。
- **斷線恢復後從目前位置接著翻**：恢復時把目前播放位置所在的段交給排程器重排，再送出（不是照斷線前的順序）。
- **通行碼不對而停止之後**：每 15 秒只比對 Tampermonkey 儲存裡的通行碼有沒有換（不打網路），換了就接著翻；換集、關閉、關翻譯、teardown 時清掉這個計時器。比對的基準是「被拒絕的那個請求送出時用的通行碼」，不是停止當下儲存裡的值（請求還在飛的時候使用者就已經重新配對的話，停止當下儲存裡已經是新的）；一停止就先比一次，已經不同就直接接著翻。
- **同時送出數**：每個分頁最多 2 個請求在飛。多個分頁同時翻譯時各自 2 個，超出伺服器容量的會排隊或收到 `QUEUE_FULL`，由下面的退避處理；不做跨分頁協調。
- **前文**：每段請求帶 `context`＝該段之前最多 5 句的**原文**（只有原文，所以內容固定、不影響快取命中）；合計超過 1,000 字元就從最舊的一句開始丟，到不超過為止（可能變成 0 句）。
- **作品名**：`title` 在一個播放工作階段內只決定一次、之後不變，最長 200 字元。來源依 G1 實測：先取作品頁的 `h1[data-automation-id="title"]` 文字；沒有就取 `#dv-web-player .atvwebplayersdk-title-text`；都沒有就不帶 `title`。**不用 `document.title`**（實測不穩定）。在「攔到字幕、要送第一段之前」決定。
- **排程器寫成純邏輯**：`createScheduler({ send, setTimer, clearTimer, random })`，傳輸與計時器由外部注入，Node 測試可以直接驅動。
- **錯誤分類**（依伺服器回的錯誤代碼，不是只看 HTTP 狀態）：
  - 可重試 1 次（等 3 秒）：只有伺服器回報的翻譯逾時（HTTP 504、代碼 `TIMEOUT`）。再失敗 → 該段標成失敗，只顯示原文，提示「部分字幕翻譯失敗」；選單「開關翻譯」關再開會重送失敗的段。
  - `SCHEMA_MISMATCH`、`INVALID_MODEL_JSON`：伺服器自己已經帶著錯誤說明重試過一次（`claude.js` 的兩次嘗試），腳本**不再重試**，該段直接標成失敗——否則一段最壞會跑 4 次 claude。
  - 排隊滿 `QUEUE_FULL`：退避 5、10、20、30、30、30 秒（各加 0–20% 隨機抖動），共最多 6 次；還是滿 → 該段標成失敗。不會無限重送。
  - 全部停止、不重試：401／403、連不上或請求中途斷線（`GM_xmlhttpRequest` 的 `onerror` 分不出這兩種，一律當連不上）、`ISOLATION_CHECK_FAILED`、`SPAWN_ERROR`、`SHUTTING_DOWN`。其中「連不上／中途斷線／`SHUTTING_DOWN`」之後每 15 秒問一次 `/health`，回 `ok===true` 就呼叫排程器的 `retryFailed()` 接著翻（已完成的段不重送）；401／403 與 Claude 檢查沒過不輪詢。
  - 不重試、該段標成失敗：400／413（代表腳本送錯，記 log）、其餘未列的代碼。
- **腳本端逾時**：`GM_xmlhttpRequest` 的逾時設 10 分鐘，只當保險；正常由伺服器自己的逾時（預設 180 秒＋伺服器端重試一次）回錯。腳本端逾時**不自動重送**（伺服器可能還在翻，重送會重複花額度），該段標成失敗。
- **取消**：換集、關閉翻譯、播放器關閉時 → 清掉所有等待中的重試計時器、對還在飛的請求呼叫 `abort()`（伺服器對還在排隊的會取消；已經在翻的那一筆會翻完並進快取，不浪費）。
- 作廢舊結果：用遞增的「世代編號」比對，舊世代的回應直接丟掉（見 4.10）。
- 略過：`skipIfTargetLang` 開啟且字幕語言與目標語言主語言相同（例如字幕 `zh-*`、目標 `zh-TW`）→ 不翻、不疊字幕、不隱藏原生字幕。

### 4.6 疊字幕（G5）

- 找影片：`#dv-web-player video`（限定在 `#dv-web-player` 內，避開預告用的 `<video>`）；用 `MutationObserver` 等它出現，消失時清掉字幕層與監聽。
- 字幕層：一個 `div`（內含 shadow root，樣式不受頁面影響、也不影響頁面），加在 `#dv-web-player .atvwebplayersdk-video-surface` 裡；找不到就加在 `#dv-web-player`。`position:absolute`、`pointer-events:none`、水平置中、離底部的距離由設定決定。全螢幕時播放器整個容器進全螢幕，字幕層在容器內所以跟著顯示。
- 同步：`timeupdate`、`seeking`、`seeked`、`play`、`pause`、`ratechange` 觸發更新；播放中另用 `requestAnimationFrame` 每幀比對。時間＝`video.currentTime * 1000 - offsetMs`。
- **什麼時候動 DOM**：比對「畫面鍵」＝目前該顯示的句子 id＋每句有沒有譯文＋設定版本；鍵變了才重畫。**某段譯文回來時立刻重算一次**（不等影片事件），所以暫停中譯文到了也會從只有原文變成雙語。
- 找句子（純邏輯 `activeCues(index, tMs)`）：先建索引 `maxEnd[i]`＝第 0 到 i 句的最大結束時間。二分找到最後一個 `begin ≤ t` 的位置 j，從 j 往前走，只要 `maxEnd[k] > t` 就繼續，收下所有 `begin ≤ t < end` 的句子（支援同時多句、也不會漏掉很早開始但還沒結束的長句），依檔內順序回傳。不用「固定往前看幾句」。
- 顯示：每句一個區塊。雙語＝兩行，順序依 `general.translationOrder`；`general.displayMode='translation'` 時只顯示譯文。譯文還沒回來 → 只顯示原文。直排句子一律橫排顯示。學習模式（`general.learningMode`）這階段不實作，設定頁的說明維持「尚未生效」。
- 隱藏別人的字幕（只加樣式，不動設定）：`#dv-web-player p:has(.atvwebplayersdk-captions-text) { display:none !important }`（G1 實測：原生字幕文字是 `.atvwebplayersdk-captions-text`，底色框在它的上層；藏 `p` 那一層，真機驗還有殘留的底色框就再往上一層）與 `#immersive-translate-caption-window { display:none !important }`。用 `display:none` 而不是移除節點，這樣節點還在 DOM 裡，4.10 才能用它判斷播放器的字幕開著沒。**只在我們的字幕層實際啟用時才插入這段樣式**；翻譯關閉、略過、或腳本出錯時移除，原生字幕恢復。
- 文字一律用 `textContent` 寫入，不用 `innerHTML`。
- **實頁量到的版面事實（2026-12-06，動工前用測試元素量的）**：
  - `.atvwebplayersdk-video-surface` 存在、只有一個、`position:relative`、和播放器一樣大（整個視窗）；`<video>` 在它裡面，也是整個視窗大，`object-fit:contain`。所以**畫面實際範圍要自己算**：`scale = min(元素寬/videoWidth, 元素高/videoHeight)`，置中。字幕層的位置與大小＝這個畫面範圍（不是整個播放器），字級與 `bottomPercent` 才會和設定頁預覽一致。視窗大小改變、`loadedmetadata`、進出全螢幕時重算（`ResizeObserver` 盯 `<video>`）。
  - **頁面的樣式會套到直接放進去的元素**（測試時一個普通 `div` 被撐成 1106×302）。字幕層的外殼元素要用行內樣式加 `!important` 並先 `all: initial`；但 `all: initial !important` 也會蓋掉 shadow root 裡 `:host{…}` 的規則，所以 `container-type:inline-size` 要設在 shadow root **裡面**的一層容器上（或由程式直接算出像素字級），不能靠 `:host`。這樣量到：畫面寬 1078 → 字級 28px（2.6%）、下緣距離 61px（10%），與預覽算法一致。
  - 原生字幕的半透明底色就在 `.atvwebplayersdk-captions-text` 本身（`rgba(0,0,0,.5)`、內距 10px），上層都是透明。`#dv-web-player p:has(.atvwebplayersdk-captions-text){display:none !important}` 實測藏得乾淨、沒有殘留的框，節點仍在 DOM（尺寸變 0）。
  - 播放器的控制列是字幕層上層的另一個兄弟節點，一定畫在字幕層之上；控制列出現時（滑鼠移動），底部 10% 的字幕會和進度條、播放鈕疊在一起。規則：控制列顯示時（`#dv-web-player .atvwebplayersdk-title-text` 存在＝控制列顯示，G1 實測）把字幕區塊往上抬到進度條上方——有 `.atvwebplayersdk-progress-bar-handle` 就用它的上緣再留 24px，找不到就用畫面高度的 30%；取「設定值」與「抬高值」較大者。控制列消失就回到設定值。

### 4.7 狀態提示（G6）

字幕層旁的小提示（同一個 shadow root），幾秒後淡出、可點掉：
- 影片在播、但 8 秒內沒攔到字幕檔 → 「請打開播放器的字幕」（不寫語言：攔到字幕之前腳本不知道字幕是什麼語言）。
- 連不上伺服器／通行碼不對 → 對應提示。
- 翻譯中 → 「翻譯中 3/12」；全部完成不提示。
- 部分失敗 → 「部分字幕翻譯失敗」。
提示文字三語，依 `general.uiLang`（設定讀不到時依瀏覽器語言，預設繁中）。字典放在腳本純邏輯段，測試檢查三語鍵一致。

### 4.8 設定（G7）

`config.json` 新增：
```
subtitles: {
  primeVideo: true,            // 在 Prime Video 啟用
  skipIfTargetLang: true,      // 字幕本身是目標語言時略過
  offsetMs: 0,                 // -10000..10000 整數
  bottomPercent: 10,           // 字幕離底部的距離，0..40 整數
  translation: { fontPercent: 100, color: '#ffffff', bgOpacity: 60 },   // fontPercent 50..200；color 為 #rrggbb；bgOpacity 0..100
  source:      { fontPercent: 80,  color: '#d0d0d0', bgOpacity: 60 }
}
```
- `config.js`：預設值、驗證（範圍與格式如上；color 只收 `#` 加 6 位十六進位）、舊檔缺這區時補預設、`sanitizePatch` 放行、`toPublicSettings` 帶出。
- 設定頁「影片字幕」分頁（側欄放在「服務與功能」群組，「模型」上方）：上述各項＋一個即時預覽區（深色底上的假字幕兩行，隨設定即時變化，只是預覽不存檔）。存檔沿用既有的佇列與失敗還原機制。三語字典補齊；`settings-i18n` 測試會自動檢查鍵一致。
- 伺服器分頁加一列「瀏覽器腳本」：安裝連結（`/userscript/translate.user.js`）＋狀態（讀 `<html data-imt-userscript>`：已安裝與版本／未偵測到）。
- 腳本載入時讀一次 `/api/settings`；設定頁改完，重新整理 Prime Video 後生效。`general.disabledSites` 含目前網域時腳本不啟動。

### 4.9 伺服器（G8）

- `GET /userscript/translate.user.js`：回 `imt-lite/userscript/translate.user.js` 的內容，`Content-Type: text/javascript; charset=utf-8`、`Cache-Control: no-store`、`X-Content-Type-Options: nosniff`。**不需要通行碼**（Tampermonkey 安裝時是一般導覽，帶不了標頭；檔案是原始碼、不含任何機密）。Host 檢查照舊。路由是固定字串比對，不接受任何路徑參數。回應前把檔內 `@downloadURL`／`@updateURL` 的 port 換成目前監聽的 port。檔案不存在回 404。
- `POST /translate/subtitles`：新增選填 `context: [{ text }]`（最多 10 句、合計 2,000 字元；超過回 400）。提示詞改用 `subtitles-v2.md`，使用者訊息多一段「前文（只供理解，不要翻譯、不要輸出）」。`context` 納入快取鍵。其餘（句數與編號檢查、重試、逾時、佇列、隔離確認）不變。
- `meta.userscriptVersion`：從腳本檔的 `@version` 讀出，設定頁用來顯示「有新版腳本」。
- 不新增任何回傳通行碼的接口；`/api/*` 的同源／通行碼檢查不變；CSP 不變。

### 4.10 生命週期：播放工作階段與收尾

- **播放工作階段**＝「一個影片來源＋一份字幕軌」。狀態只有一份：`{ generation, trackKey, cues, 譯文表, 排程器, 字幕層, 隱藏樣式 }`。攔截、解析、排程、重試、畫面全部掛在這份狀態上，世代不符的一律丟棄。
- **字幕軌識別** `trackKey`＝字幕檔網址去掉查詢字串後的路徑＋內容長度＋內容雜湊（簡單的字串雜湊即可）。攔到的字幕 `trackKey` 和目前相同 → 當成重複下載，**什麼都不做**（不重啟翻譯）。不同 → 開新世代。
- **依 G1 實測定下的規則**（事件順序見第 2 節）：
  - **影片來源換了＝舊字幕作廢**：`#dv-web-player video` 的 `emptied` 事件 → 立刻清掉字幕層與目前字幕、取消排程、世代加一，然後等新的字幕檔。這裡的 `emptied` 指「一次換來源的第一個」（`loadstart` 之後的第一個；判法見 4.2）；同一次換來源的第二個 `emptied` 什麼都不做——新一集的字幕在兩次之間就開始下載，回應也可能在第二次之前就到，第二次再清一次會把剛建好的工作階段清掉。實測第一個 `emptied` 一定早於新字幕檔開始下載，所以「第一個 `emptied` 之後開始下載的字幕」就屬於新的影片來源。開始播放、換集、關閉播放器都會走到這條。
  - **播放器開著才顯示**：`#dv-web-player` 有 class `dv-player-fullscreen` 才算播放器開著（這個 class 在視窗內播放時就有，不是指全螢幕）。沒有這個 class（關閉播放器後，同一個 `<video>` 會被拿去預載）→ 不顯示字幕層、不送翻譯。用 `MutationObserver` 盯 `#dv-web-player` 的 `class` 屬性。
  - **`<video>` 元素是沿用的**：不能用「元素出現／消失」當換集訊號；事件監聽掛一次，元素真的被換掉（`#dv-web-player video` 不再是原本那個）才重掛。
  - **同一份字幕重複下載**（換回看過的集數會發生）：和目前的 `trackKey` 相同 → 不做事；和目前不同 → 開新世代（翻譯會直接命中伺服器快取）。
  - **使用者在播放器關了字幕**：沒有下載、沒有影片事件，只能看原生字幕節點。規則：依我們解析出的字幕，目前時間有台詞、影片正在播放、而且這句台詞已經開始超過 1 秒，卻找不到 `.atvwebplayersdk-captions-text` 節點 → 判定播放器的字幕關了，把我們的字幕層藏起來（隱藏樣式也移除）；之後只要再看到那個節點 → 判定開了，恢復顯示。「超過 1 秒」是連續計算的：只要「有台詞卻沒有原生字幕節點」的狀態持續著就累計，跨過句子交界不歸零（否則一連串不到 1 秒的短句永遠判不出來）；只有看到節點才歸零（另外跳轉、開始播放、工作階段開始也歸零）；兩句之間沒有台詞的空檔**不歸零也不累計**（短句之間常有空檔，歸零的話一連串短句還是判不出來；而字幕開著時每句都會看到節點而歸零，所以不會誤判）。
  - **暫停中用狀態判定，不用時間**（實測：暫停時原生字幕節點留著；暫停中跳轉，節點約 0.4 秒內換成新位置那句；暫停中關字幕，節點立刻消失）。規則：暫停且不在跳轉中，在目前這個播放位置看到過節點，之後節點不見了（位置沒變）→ 判定字幕被關掉。暫停中跳轉到新位置後還沒看到過節點 → 不判定。跳轉當下還掛著的那個節點算「跳轉前留下的」（用節點身分＋內容雜湊辨認，只存在記憶體），看到它不算「在新位置看到過」，要等播放器換成新的節點才算——否則播放器拿掉舊節點、還沒畫新節點的那一瞬間會被誤判成字幕被關。同一句內小幅跳轉、節點完全沒變 → 這個位置在暫停中不判定（保守）。這 1 秒是等播放器把這句畫出來（播放器畫字幕比台詞開始時間略晚，沒有別的訊號可判斷「它畫完了」），所以關字幕後最多約 1 秒加一句台詞的時間才會跟著消失。不看字幕鈕（它只有控制列顯示時才在，文字也隨語言變）。判定邏輯寫成純函式，可測。
  - **換字幕語言**沒驗到（實測作品只有日文字幕）：照「字幕檔不同就開新世代」處理。
- **收尾只有一個函式 `teardown(reason)`，可重複呼叫**：停止排程器（清計時器、`abort()` 在飛的請求）、停掉 `requestAnimationFrame`、解除影片事件與 `MutationObserver`、移除字幕層、**移除隱藏樣式**（原生字幕恢復）。
- **`emptied` 不是 `teardown`**：`emptied` 只是「開新世代」（清字幕、停排程器、等新字幕），監聽與觀察器都留著、只掛一次。`teardown` 才解除全部監聽。
- **`teardown('error')` 之後整頁停用到重新整理為止**：不在下一集自動復活（復活要重掛全部監聽，容易重複掛）。`fetch` 包裝不還原，只是直接放行。提示文字要寫「重新整理頁面可再試」。使用者從選單關掉翻譯不是 teardown：只停排程、藏字幕層、移除隱藏樣式，再開就恢復。
- **`/health` 的 15 秒輪詢計時器**在 `emptied`、播放器關閉、關掉翻譯、teardown 時都要清掉。
- **所有非同步入口都包一層 `guard(fn)`**：事件處理、`MutationObserver` 回呼、`requestAnimationFrame`、計時器、`GM_xmlhttpRequest` 的回呼。回呼裡丟出例外 → 記 log、呼叫 `teardown('error')`、顯示一次「字幕翻譯出錯，已恢復原本字幕」。只靠最外層 `try/catch` 接不到這些回呼裡的錯。`guard` 與 `teardown` 的順序邏輯放在純邏輯段，可測。

## 5. 步驟與派工

1. **關卡（G1）**：實作 4.1–4.3 的最小版（攔字幕、`/health`、自動配對、腳本下載路由），外加一個只在關卡版存在的**觀察記錄**：把 4.10 列的事件與時間點、字幕檔主機名稱與句數、作品名、T2 各項結果，用固定前綴 `[imt-lite:diag]` 印到 console（主對話用瀏覽器工具讀 console；Tampermonkey 自己的選單與管理頁主對話操作不到，所以不靠選單）。**不印字幕內文與通行碼**。產出後主對話在使用者的 Edge 安裝並驗 T2、做 4.10 的四種操作觀察、驗 4.5 的作品名是否穩定。**T2 不過就停**，回報卡在哪。觀察結果回寫 4.2、4.5、4.10 後才進下一步。
   - 驗證順序（失敗時分得出是哪一層）：①設定頁 `<html>` 有沒有 `data-imt-userscript`＝腳本有沒有被執行（沒有 → 先查 Edge 的開發人員模式／Tampermonkey 的「允許使用者指令碼」，那是瀏覽器設定，主對話不自己改，列進報告請使用者決定）②Prime Video 上 `fetch.toString()` 不含 `[native code]`＝包裝掛進了頁面環境 ③才看有沒有攔到字幕。
   - 安裝確認頁若主對話操作不到（它是另一個擴充功能的頁面）：不換瀏覽器、不換方式；在報告列一件待決策請使用者按一次「安裝」，同時先做不受影響的乙（腳本純邏輯）與甲（伺服器）。
2. 關卡通過後三路平行（檔案不重疊）：
   - 甲（伺服器）：4.8 的 `config.js` 部分、4.9 的 `context`／提示詞 v2／`meta.userscriptVersion`、對應測試。
   - 乙（腳本純邏輯）：4.4、4.5 的純函式、`activeCues`、三語字典、樣本檔與三個測試檔。
   - 丙（設定頁）：4.8 的分頁與「瀏覽器腳本」一列（依甲的欄位約定；約定寫死在本計畫 4.8，不等甲完成）。
3. 丁（腳本瀏覽器段）：接上乙的純函式，做 4.5 的排程執行、4.6、4.7、選單。
4. 主對話驗 T1–T10（真瀏覽器），送 Codex 審改動（T11），修有證據的問題，通過後 commit。

每一步的實作者與複核者分開；改程式都派 agent，主對話只驗收。

## 6. 失敗情境對照

| 情境 | 行為 |
|---|---|
| 伺服器沒開 | 提示一次；每 15 秒重試 `/health`，連上後自動開始；影片照常播、原生字幕不隱藏 |
| 通行碼不對（401／403） | 提示重新配對；停止送翻譯；原生字幕不隱藏 |
| 沒攔到字幕（字幕沒開） | 提示打開字幕；之後攔到就自動開始 |
| 攔到的不是 TTML／解析不出句子 | 提示看不懂；不疊字幕、不隱藏原生字幕 |
| 字幕語言＝目標語言且略過開啟 | 什麼都不做 |
| 某段翻譯逾時（`TIMEOUT`） | 重試 1 次；仍失敗該段只顯示原文＋提示 |
| 伺服器重啟中（`SHUTTING_DOWN`）／請求中途斷線 | 和「伺服器沒開」同一條路：全停、每 15 秒問 `/health`、連上後接著翻 |
| 伺服器回的句數不符／不是合法 JSON | 伺服器端已會重試一次後回 `SCHEMA_MISMATCH`／`INVALID_MODEL_JSON`；腳本不再重試，當成該段失敗 |
| 排隊滿（`QUEUE_FULL`） | 退避 5→30 秒、最多 6 次；還是滿，該段標成失敗 |
| 伺服器的 Claude 自檢沒過（`ISOLATION_CHECK_FAILED`） | 提示看設定頁；停止送翻譯、不重試；原生字幕不隱藏 |
| 同一份字幕被重複下載 | `trackKey` 相同 → 不重啟、不重送 |
| 換集／換字幕語言／關閉播放器 | 世代編號加一，清字幕層，取消計時器與在飛的請求，舊回應丟棄 |
| 腳本自己出錯（含事件、計時器、觀察器回呼裡的錯） | `guard` 接住 → `teardown('error')`：移除隱藏樣式與字幕層，原生字幕恢復 |
| 使用者中途關掉翻譯（含正在等重試時） | 取消計時器與在飛的請求、移除字幕層與隱藏樣式；已翻好的留在記憶體，再開不重送 |

## 7. 驗證（對應確認單 T1–T11）

- T1 自動測試：`cd imt-lite && node --test test/*.test.js` 全過（**一定要帶 `test/*.test.js`**）。新增：解析（ruby 依樣式判斷、`<br/>`、直排、重疊、時間格式三種、實體、壞檔、空檔）、切段與順序（含跳轉重排、最後一段、只有 1 段）、`activeCues`（邊界時間、重疊、偏移）、三語字典鍵一致、伺服器 `context` 驗證與快取鍵、腳本下載路由（內容型別、不需通行碼、port 替換、404）、`subtitles` 設定驗證與舊檔補齊、腳本靜態檢查（`@connect` 只有 `127.0.0.1`、沒有 `innerHTML`、沒有把通行碼寫進 `console`）。Codex 審計畫後加的：切段同時守句數與字元上限、前文與作品名的長度上限、單句超長的原文回退；排程器的錯誤分類（`QUEUE_FULL` 退避有上限、`ISOLATION_CHECK_FAILED` 全停、逾時不重送）、等重試時關閉翻譯會清掉計時器；`activeCues` 遇到跨過 8 句以上短句的長句；「畫面鍵」在譯文到達時改變（模擬暫停中）；`trackKey` 相同不重啟；`guard`：插入隱藏樣式之後的回呼丟例外 → 樣式被移除。
- T2 關卡（從空白開始）：在第一次安裝、還沒配對過的狀態下驗（第一次安裝的儲存本來就是空的；不為此開任何頁面可呼叫的重設入口）→ 開設定頁，腳本自動配對（`<html data-imt-userscript>` 出現版本號）→ 到 Prime Video 開字幕播放 → 腳本①拿到字幕全文（console 診斷顯示句數與主機名稱）②用配對到的位址與通行碼讀到 `/api/settings` ③`/health` 的 JSON `ok === true` ④送出一筆 1 句的最小翻譯並拿到譯文。四項都過才算過關；不靠手動貼通行碼。
- T3：同一集 3 個時間點（含一次跳轉後），畫面日文＝字幕檔該時間的句子，中文為其翻譯；截圖。
- T4：暫停、跳轉、全螢幕、換下一集後字幕正常且不殘留上一集的句子；在播放器換字幕語言、關字幕後的行為符合 4.10 寫回的規則；選單關掉翻譯後原生字幕恢復；暫停中譯文到達，畫面從只有原文變成雙語。
- T5：有注音的句子沒有多餘假名；同時兩句都顯示；直排句顯示在下方。
- T6：分開記三個數字——①字幕檔攔到 → 目前播放位置那一段的譯文回來，幾秒（目標 20 秒內；這是冷啟動的一段，不是整集平均）②第一句中文實際出現在畫面的時間（當下沒有台詞時會晚於①，不算失敗）③重新整理再播：同一段回應的 `X-Cache` 為 `HIT`、2 秒內拿到譯文。
- T7：字幕沒開、伺服器沒開的提示；影片照常播。
- T8：設定頁改字級、位置、順序、僅譯文、偏移 → 重新整理後生效。
- T9：新分頁與腳本提示三語無漏翻、無跑版（沿用介面語言的檢查方式）。
- T10：設定頁原三個分頁、翻譯接口、沒帶通行碼被拒、隔離自檢照常。
- T11：Codex 審計畫（本檔）與改動。

真的翻譯用量：驗證約兩集份量（一集約 2.9 萬 token）。

## 8. 安全考量

- 通行碼存在 Tampermonkey 儲存與伺服器 `config.json`；腳本不把它寫進 log、網址、Prime Video 頁面的 DOM、或自動配對的標記；不進 git。本機設定頁本來就能由使用者按「顯示」看到通行碼（第一階段既有行為，不變）。
- 腳本對外請求只有 `127.0.0.1`（`@connect`）；送出的內容只有字幕文字、作品名、目標語言。
- 字幕內容是不可信輸入：只當文字處理（`textContent`）；送到伺服器後由隔離過、沒有任何工具的 claude 處理（既有防線不變）。
- 腳本下載路由不帶機密、固定路徑；不提供目錄瀏覽。
- 不改原版擴充功能的任何設定；不使用它的程式碼與後端。
- 真字幕檔不進 git；測試樣本自己寫。

## 9. 計畫審查紀錄

Codex 審計畫一次（2026-12-06），10 條意見，全部採納或部分採納：

1. G1 的通過條件驗不到自動配對與設定讀取 → T2 改成從空白儲存開始，四項都過才算；配對位址改用設定頁的 `location.origin`；「連上了」要看 `/health` 的 `ok`（4.3、T2）。
2. 攔到新字幕檔不能代表目前集數或字幕軌 → 新增 4.10：`trackKey` 去重、狀態綁同一個世代；換集／關字幕／換軌的判定由 G1 真機觀察後寫回。
3. 最外層 `try/catch` 保證不了恢復原生字幕 → 4.10：單一可重複的 `teardown`、所有非同步入口包 `guard`。
4. 只比對句子集合會漏掉譯文剛回來的更新；固定回看 8 句會漏長句 → 4.6：畫面鍵含譯文狀態、譯文到達立刻重算；`activeCues` 改用 `maxEnd` 索引的區間查詢。
5. 排程缺少負載界線 → 4.5：錯誤依代碼分類、`QUEUE_FULL` 有上限的退避、腳本端逾時不重送、換集與關閉時取消計時器與請求。跨分頁協調不做（各分頁上限 2，超出的由伺服器排隊與退避吸收）。
6. 切段與前文可能送出必被拒絕的請求 → 4.5：切段同時守句數與字元、前文 1,000 字元、作品名 200 字元、單句超長回退原文。
7. 攔截先配置完整記憶體才檢查大小 → 4.2：串流讀取到上限就停；功能關閉時不做副本；設定未讀到時只暫存一份。
8. 固定切段不足以保證快取命中；時限的量法不對 → 4.5：作品名一個工作階段只決定一次，G1 驗不穩定就不帶；T6 改成分開記三個數字。
9. 「通行碼永不進 DOM」與設定頁既有行為不符 → 第 8 節與 4.3 改成精確的說法。
10. 沒觀察到的 XHR 攔截擴大範圍 → 4.2：這版只包 `fetch`。
