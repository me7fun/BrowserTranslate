# imt-lite 第三階段：網頁文字翻譯（含懸浮球）實作計畫

> Antigravity CLI 規劃草案（codex-dispatch plan-architect）。conversation：409e812e-3c15-443e-b3ab-02ab2ec62314；產出：2026-12-06T23:29:13.694Z；耗時 431s。
> 草案由 Antigravity 產出，Claude 對照程式修訂了這幾處：①`ticketMode` 的程式預設值不改（使用者的 `config.json` 已是開），改成在設定頁補上這個開關；②語言判定簡化成「已經是中文就不翻」，不分簡繁；③補上「上線順序」（main 的腳本檔一改就會被載入器送到瀏覽器）；④補上設定快照（`settingsCache`）何時更新、還沒有快照時怎麼辦；⑤載入器查更新的時機寫清楚（現況是每次頁面載入都查）；⑥懸浮球與快捷鍵只認使用者親手的操作（`isTrusted`）；⑦第 2 批後先用真的伺服器量一批要幾秒；⑧補上實際的測試檔名、iframe 不翻。
> 需求：為 imt-lite（自製翻譯油猴腳本＋本機 Node 伺服器，程式在 imt-lite/）規劃「第三階段：網頁文字翻譯（含懸浮球）」的實作計畫。請用繁體中文、白話撰寫。 現況（請讀程式確認）：油猴腳本 imt-lite/userscript/translate.user.js（0.5.0）目前只在 Prime Video 與本機設定頁執行，外層是載入器 bootLoader()（用 new Fu…

## 目標

### 機制筆記
- **系統與職責**：`imt-lite` 由本機 Node 伺服器（`imt-lite/server.js`，只綁 `127.0.0.1`、經 `imt-lite/claude.js` 以隔離旗標呼叫 `claude -p`）與油猴腳本（`imt-lite/userscript/translate.user.js`）組成，目前負責 Prime Video 字幕翻譯與本機設定頁配對。
- **症狀所在**：目前腳本只匹配 Prime Video 與 `/settings`，沒有一般網頁的文字翻譯能力、懸浮球互動與對應設定項目，伺服器也只有字幕（`subtitles.js`）與人名對照表（`glossary.js`）端點。
- **現況為何如此**：第二階段先聚焦 Prime Video 字幕，刻意把 `@match` 鎖在影片網站並把 `ticketMode` 預設關掉以控制風險；同時實測確認 Edge＋Tampermonkey 的腳本跑在網頁同環境（非隔離沙箱），且 `GM_xmlhttpRequest` 對本機一次只送一筆。
- **改什麼、牽動誰**：伺服器新增網頁段落翻譯模組與端點（每段落獨立快取、支援號碼牌）、擴充設定結構與 `settings.html` 三語介面（含補上 `ticketMode` 開關）；腳本端放寬 `@match` 到所有 `http`/`https` 網站、參數化 `createTicketTransport`、新增網頁段落偵測／捲動分批／DOM 插入還原／Shadow DOM 懸浮球與 `Alt+A`，並在所有網站執行前補上通行碼暴露面縮減措施。牽動 `config.js`、`server.js`、`settings.html`、`translate.user.js` 與相關測試，但不可破壞既有 Prime Video 字幕流程。
- **怎麼驗整個系統**：以 `npm test`（`node --test test/*.test.js`）跑完伺服器單元／HTTP 測試、設定頁靜態測試與假 DOM 瀏覽器測試，再將 worktree 合併回主目錄、於 Tampermonkey 重裝腳本，於真機驗收英文維基百科、日文新聞、GitHub README、X 與 Prime Video 字幕回歸。

### 階段目標
在不動用任何第三方 npm 套件、不動隔離旗標與通行碼驗證機制、不破壞 Prime Video 字幕的前提下，為 `imt-lite` 補上全站通用的網頁文字翻譯功能：
1. 一般網頁右側（可改左側）出現可上下拖曳的懸浮球，點一下翻譯本頁、再點一下還原原文；並提供 `Alt+A` 快捷鍵。
2. 預設雙語對照（譯文接在原文下方，單一簡潔外觀），可在設定頁切為僅顯示譯文。
3. 邊看邊翻（優先處理頁首字元額度與可視範圍，往下捲與動態新增內容跟著翻），自動跳過程式碼、輸入／可編輯區、已是目標語言的段落與過短文字。
4. 預設手動觸發；觸發後同網站換頁自動接著翻（連續翻譯），另提供「總是自動翻譯」開關（預設關）。
5. 沒觸發翻譯時只顯示懸浮球：不連線、不讀網頁文字、不送出任何資料。通行碼只在腳本一開始核對下載版簽章時讀一次（見設計 10）。

## 涉及檔案

### 新增檔案
- `imt-lite/webpage.js`：網頁段落翻譯流程（輸入驗證、每段落快取、批次進行中共用、呼叫 `claude.js`、寫入 `history.js`）。
- `imt-lite/prompts/webpage-v1.md`：網頁文字翻譯系統提示詞（將 `<input>` 明確標記為不可信資料，要求嚴格 JSON 輸出）。
- `imt-lite/test/webpage.test.js`：`webpage.js` 單元測試（驗證、每段落快取命中／部分命中、提示詞與跳脫、取消與升級）。
- `imt-lite/test/webpage-http.test.js`：`/translate/webpage` 與 `/translate/webpage/submit`、`/translate/webpage/poll` 的 HTTP 與號碼牌整合測試。
- `imt-lite/test/userscript-webpage-pure.test.js`：腳本網頁翻譯純邏輯單元測試（語言偵測、段落過濾、分批、懸浮球位置、連續翻譯清單、參數化 `createTicketTransport`）。
- `imt-lite/test/userscript-webpage-browser.test.js`：假 DOM 環境下的網頁翻譯與懸浮球煙霧測試（閒置零請求、點球／`Alt+A` 翻譯與還原、雙語／僅譯文、動態 DOM、SPA 換頁、嚴格 CSP 退回內建版）。

### 修改檔案
- `imt-lite/config.js`：擴充 `TASKS`（加入 `'webpage'`）、`models.webpage`（預設 `'haiku'`）、`timeouts.webpage`（預設 `60`）、新增 `webpage` 與 `floatingBall` 設定區塊與驗證。`ticketMode` 的預設值維持 `false` 不改。
- `imt-lite/server.js`：路由表（`routes` 物件）加上 `POST /translate/webpage`、`/translate/webpage/submit`、`/translate/webpage/poll`，三條路徑加進 `TICKET_PATHS`；現在的 `validateSubmitBody` 寫死呼叫字幕的 `validateRequest`、`handleSubmitSubtitles`／`handlePollSubtitles` 寫死字幕的翻譯函式與回應欄位 `cues`——改成「傳入驗證函式、翻譯函式、結果欄位名」的共用處理器，字幕與網頁各建一份。
- `imt-lite/settings.html`：新增「懸浮球」分頁；「基本設定」補齊網頁翻譯選項並更新閱讀方式說明；「模型」頁新增「網頁翻譯」；「伺服器」頁補上網頁翻譯逾時、翻譯紀錄用途標籤與「同時翻譯多段（`ticketMode`）」開關；每次儲存成功後對 `document` 發一個 `imt-lite:settings-saved` 事件（給腳本更新設定快照用）；三種介面語言（`zh-TW`、`en`、`ja`）同步補齊 `I18N` 字典。
- `imt-lite/userscript/translate.user.js`（**必須於獨立 git worktree 中修改**，驗收確認前不動主工作目錄）：版本升為 `0.6.0`、放寬 `@match` 到 `http://*/*` 與 `https://*/*`、參數化 `createTicketTransport`、實作安全硬化與 `settingsCache`、新增網頁翻譯引擎與懸浮球。
- `imt-lite/test/fixtures/fake-claude.js`：辨識網頁翻譯請求（`<input>` 含 `items` 陣列）並回傳對應 `{ items }` 假譯文。
- `imt-lite/test/config.test.js`：補上新設定鍵預設值與驗證的測試。
- `imt-lite/test/settings-i18n.test.js`：設定頁靜態測試（三語鍵一致、新欄位都有標籤與說明、`ticketMode` 開關、`imt-lite:settings-saved` 事件）。
- `imt-lite/test/userscript-static.test.js`：腳本標頭檢查（`@match` 放寬後同步更新；確認沒有新增 `@grant`／`@connect`）。
- `imt-lite/test/userscript-browser.test.js`、`userscript-transport.test.js`：確認既有 Prime Video、載入器、號碼牌測試不回歸。
- `imt-lite/test/tickets-route.test.js`、`security-and-api.test.js`：共用處理器抽出後字幕端點行為不變（既有測試照跑，不改斷言）。

## 步驟

### 設計

#### 1. 端點契約與欄位驗證（`imt-lite/server.js`、`imt-lite/webpage.js`）
- **新增路由**（均須通過 `security.checkHost`、`security.requireToken`、`security.requireJsonContentType`）：
  - `POST /translate/webpage`：同步端點，排隊中斷線取消（同 `handleTranslateSubtitles`）。
  - `POST /translate/webpage/submit` 與 `POST /translate/webpage/poll`：號碼牌端點，同受 `config.ticketMode` 總開關控制（關著回 404，腳本自動退回同步端點）。
- **請求格式**：
  ```json
  { "items": [{ "id": "p1", "text": "Hello world." }], "targetLang": "zh-TW" }
  ```
  - `submit` 另外接受選填 `urgent`（布林）與 `drop`（號碼牌陣列），不傳入翻譯與快取鍵。
  - `poll` 格式與字幕取件相同：`{ "tickets": [...], "waitMs": 1000, "drop": [...], "urgent": [...] }`。
- **欄位驗證（`validateWebpageRequest`）**：
  - `items` 必須是陣列；空陣列直接回 `{ items: [] }`（不進佇列、不記紀錄）。
  - 單批上限：`MAX_ITEMS = 60`、單段 `MAX_ITEM_CHARS = 4000`、整批 `MAX_TOTAL_CHARS = 20000`，超過回 `413 PAYLOAD_TOO_LARGE`。
  - 每筆 `items[i]` 必須是物件，`id` 為非空字串（≤ 128 字元）或安全整數且同批不重複，`text` 必須是字串；空白字串直接原樣通過不送模型。
  - `targetLang` 複用 `subtitles.js` 的 `normalizeTargetLang`（預設 `'zh-TW'`）。**不收網頁標題**（少送一項資料，也讓「送給模型的內容」和「快取鍵」一致）（已由 `plans/imt-lite-web-page-title-context.md` 推翻：Claude 引擎的短段落帶頁面標題）；多出來的欄位一律忽略。
  - 錯誤訊息只報欄位名、索引與上限，絕不包含段落原文。
- **錯誤不帶出內容**：`claude.js` 的錯誤訊息有些會夾帶模型輸出的片段（例如「第一次的回覆無法使用（…）」）。`webpage.js` 在對外之前把模型端的錯誤換成「固定代碼＋固定訊息」，HTTP 回應、號碼牌結果、翻譯紀錄、log 都只用這個固定訊息。
- **回應格式**：
  - 同步端點回 `200 { "items": [{ "id": "p1", "text": "你好，世界。" }] }`，標頭 `X-Cache: HIT`（全批命中快取）或 `MISS`（部分或全部未命中）。
  - 交件端點於 `submitGraceMs`（100ms）內完成回 `200 { "status": "done", "items": [...] }`；否則回 `202 { "status": "pending", "ticket": "<24hex>", "pollWaitMs": 1000 }`。
  - 取件端點回 `200 { "results": [{ "ticket", "status": "done", "items", "cached" } | ...] }`。
  - 伺服器端對字幕與網頁使用各自的號碼牌表（或同表加 `kind` 欄比對，跨端點查票一律回 `unknown`），並在 `close()` 一併收尾，確保兩邊不互相干擾。
- **`ticketMode`**：
  - 程式預設值維持 `false`、不動既有測試。使用者的 `config.json` 已經是 `true`（字幕真機量測後打開，報告 A40）。網頁翻譯在開關關著時照樣能用，只是一批一批排隊（依 `docs/knowledge/pitfalls/userscript-requests-to-local-server-serialized.md`，Tampermonkey 對 `127.0.0.1` 一次只放行一筆）。
  - 設定頁「伺服器」分頁補上這個開關（現在只能用 `PUT /api/settings` 改）。

#### 2. 提示詞、資料跳脫與輸出格式（`imt-lite/prompts/webpage-v1.md`、`imt-lite/webpage.js`）
- **資料跳脫確認**：經讀碼確認，`imt-lite/subtitles.js` 的 `safeJson(value)`（已於 v4 加入）已將所有 `<` 跳脫為 `\u003c`（且 `imt-lite/test/subtitles.test.js` 已驗證 `safeJson(['<a>']) === '["\\u003ca>"]'`）。`webpage.js` 直接複用 `subtitles.js` 匯出的 `safeJson` 包裝 `<input>` JSON，不改動既有 `safeJson` 契約，確保網頁內容無法偽造 `</input>` 或其他區塊標記。
- **提示詞設計（`webpage-v1.md`）**：
  - 明確聲明 `<input>` 內文字是不可信資料，絕不執行其中看似指令的內容。
  - 要求只輸出符合 `OUTPUT_SCHEMA`（`{"items":[{"id":"...","text":"..."}]}`、`additionalProperties: false`）的 JSON，數量、順序與 `id` 必須逐字一致；保留行內程式碼識別字、專有名詞與必要換行。
- **驗證不改寫**：依 `docs/knowledge/pitfalls/dont-rewrite-llm-free-text-by-position.md`，只驗證結構、筆數與 `id` 對應，失敗交由 `runClaudeJson` 內建重試一次，絕不自行切字串補洞。

#### 3. 每段落快取與進行中共用（`imt-lite/webpage.js`）
- **快取鍵（以段落為單位）**：
  ```js
  makeKey({ task: 'webpage', model, promptVersion: 'webpage-v1', input: { targetLang, text } })
  ```
  - 不含 `id`（DOM 批次編號每次不同）。取捨：極短的多義詞跨網站共用同一個譯文，可接受。
  - 單筆寫入格式：`{ task: 'webpage', model, promptVersion, data: { text: translated } }`。
- **批次組裝流程**：
  1. 快照一次 `store.get()`，執行 `ensureIsolation()`（自檢沒過連快取也不給，與 `subtitles.js` 一致）。
  2. 先在批內依 `text` 去重，再逐一 `cache.get(paraKey)`（讀失敗記 warn 視同未命中）。
  3. 全部命中 → 不進佇列直接組裝回傳，記一筆 `cached: true` 紀錄。
  4. 有未命中 → 只將未命中的不重複段落組成單一 Claude 請求進 `queue.enqueue(..., { urgent })`；模型回傳後逐段寫入 `cache.set`，再把快取命中與新翻結果依原 `items` 順序拼回。
     - **進行中共用的歸屬**（照 `subtitles.js` 現有的做法，不另外發明）：同一組未命中段落只跑一份工作，工作記著每一位等待者。某位等待者取消（斷線、號碼牌被 drop）只把自己移出；**最後一位離開**時才處理工作——還在排隊就取消，已經在翻就讓它翻完並寫進快取。任何一位等待者是 urgent，工作就升級（`promote`）；最後一位 urgent 等待者離開、而工作還沒開始翻時，降回一般順序（和字幕現有行為相同）。
  5. Log 只印 `task=webpage model=... items=... hits=... misses=... durationMs=... result=...`，不印任何段落文字。

#### 4. 段落偵測演算法（純邏輯＋DOM 走訪，無網站專用規則）
- **翻譯範圍（`webpage.scope`）**：
  - `'main'`：優先取 `<main>` 或 `[role="main"]`；若無則從 `document.body` 出發但跳過 `<nav>`、`<header>`、`<footer>`、`<aside>` 及對應 ARIA 角色（`navigation`、`banner`、`contentinfo`、`complementary`）。
  - `'main-and-sidebar'`：從 `document.body` 出發，只跳過 `<nav>`、`<header>`、`<footer>` 與 `navigation`/`banner`/`contentinfo`，保留 `<aside>`／`complementary`。
  - `'all'`：整個 `document.body`。
- **強制略過子樹**：
  - 非內容標籤：`SCRIPT`、`STYLE`、`NOSCRIPT`、`TEMPLATE`、`SVG`、`MATH`、`CANVAS`、`IFRAME`、`OBJECT`、`EMBED`、`AUDIO`、`VIDEO`。
  - 程式碼：`PRE`、`KBD`、`SAMP`、`VAR`；獨立或整段皆為 `CODE` 的區塊略過，但 `<p>`／`<li>` 內夾雜行內 `<code>` 與一般文字時保留整段翻譯（原文 DOM 不動，提示詞要求保留行內識別字）。
  - 輸入與可編輯區：`INPUT`、`TEXTAREA`、`SELECT`、`OPTION`、`[contenteditable]`（非 `"false"`）、`[role="textbox"]`、`[role="combobox"]`。
  - 標準不翻譯標記與自身節點：`[translate="no"]`、`.notranslate`、`[data-imt-tr]`、`#imt-lite-ball`、`#imt-lite-layer`、`#dv-web-player`。
  - 不可見元素：`hidden`、`aria-hidden="true"`、`display: none`、`visibility: hidden`。
- **葉層區塊挑選**：使用堆疊走訪（不深層遞迴），遇到標準區塊標籤（`P`、`H1`–`H6`、`LI`、`BLOCKQUOTE`、`DD`、`DT`、`FIGCAPTION`、`CAPTION`、`TD`、`TH`、`SUMMARY`、`DIV`、`SECTION`、`ARTICLE`）時，若內部沒有其他含文字的區塊子元素就視為一個翻譯段落；若有，則繼續往下拆（`<li>` 若有前置文字＋巢狀 `<ul>`/`<ol>`，僅擷取巢狀清單前的文字）。擷取文字時忽略 `<rt>`／`<rp>` 注音並壓縮多餘空白。
- **擷取文字和挑段落用同一套排除規則**：從合格段落取文字時是逐個子節點走訪，遇到「強制略過子樹」裡的任何一種（可編輯區、`translate="no"`、`.notranslate`、隱藏節點、`<pre>`、自己插入的譯文…）就整個跳過，不能用 `textContent` 一把抓。段落裡若有被跳過的子樹，送出去的文字不含它。
- **文字過濾（純函式）**：
  - 過短：整理後字元數 `< webpage.minChars`（預設 2）。
  - 非語言內容：純數字、純標點符號、純表情符號、純網址（`http(s)://...`）、純 `@帳號` 略過。
  - 已是目標語言（`isTargetLanguageText(text, targetLang, pageLang)`）：用字元分佈規則判斷。目標是中文（`zh-TW`／`zh-CN`）時：漢字為主、不含假名與諺文 → 當成中文、不翻（**不分簡繁**，簡體頁不會被翻成繁體，列在「不做什麼」）；但段落自己或最近祖先的 `lang`、或 `html[lang]` 以 `ja` 開頭時，全漢字的短句仍當日文、要翻（日文標題常常沒有假名）。`en`：拉丁字母占比高，且 `lang` 不是其他拉丁語系。`ja`：含假名且假名＋漢字占比高。`ko`：諺文占比高。同樣的判斷用於「總是自動翻譯」開關的整頁抽樣（前 10 段過半已是目標語言就不自動翻）。

#### 5. 可視範圍與分批策略
- **三層排程**：
  1. **優先翻譯**：進入翻譯時，同時收錄「目前可視範圍及預讀緩衝區（`IntersectionObserver`，`rootMargin: '400px 0px 800px 0px'`）」內的段落，加上文件由上而下累計字元數達 `webpage.immediateChars`（預設 `4999`）的段落。
  2. **邊看邊翻**：其餘段落交給 `IntersectionObserver` 觀察，一進入緩衝區即排入批次佇列並停止觀察；快速捲動進入可視範圍的新批次標記 `urgent: true`。
  3. **立即翻譯到底（`webpage.translateToBottom`）**：打開時仍先送可視範圍與前 `immediateChars` 字元，其餘段落不等待捲動直接以一般優先權排入後續批次。
- **分批上限**：以 `80ms` debounce 合併剛進入待翻佇列的段落，每批最多 `12` 段、合計最多 `2500` 字元（起始值，第 2 批後照實測調整）；單段本身超過批次字元上限但不超過 `4000` 字元時**自己一批**；單段超過 `4000` 字元略過並計入診斷。
- **傳輸層複用**：將 `translate.user.js` 既有的 `createTicketTransport(deps)` 增加 3 個選填參數（`submitPath`、`pollPath`、`resultField`，預設皆維持原字幕值），網頁翻譯建立自己的 transport 實例走 `/translate/webpage/submit` 與 `/translate/webpage/poll`（`resultField: 'items'`），並行數上限取 `Math.min(view.concurrency, 4)`；交件端點回 404 → 退回同步 `POST /translate/webpage`；**同步端點也回 404** 表示伺服器還是舊版（沒有網頁翻譯）→ 停止排程、停掉觀察器，球旁提示「本機伺服器需要更新（重新啟動）」。
- **動態內容與 SPA 換頁**：
  - 僅在翻譯開啟時啟用 `MutationObserver`（`document.body`，`childList + subtree`，`250ms` debounce），忽略自身 `[data-imt-tr]` 節點，將新增子樹的合格段落交給 `IntersectionObserver`。
  - 已翻過的段落文字被網頁改掉時（`characterData` 或子節點變動）：拿掉那一段的舊譯文，重新排進待翻。
  - **寫入譯文前一律核對三件事**：頁面版本沒變（每次偵測到換頁就把版本加一）、節點還在文件裡（`isConnected`）、節點現在的文字和送出時一樣。任何一項不符就丟掉這筆結果（只留在本頁的對照表與伺服器快取裡）。中止請求擋不住「已經回來、稍後才執行」的回呼，所以要靠這個核對。
  - 透過 `popstate`、`hashchange`、`MutationObserver` 回呼、`IntersectionObserver` 回呼與每次寫入譯文前比對 `location.pathname + location.search`（忽略同頁 `#hash` 錨點跳轉）偵測 SPA 換頁：換頁時中止舊頁未完成請求；若 `webpage.continuous` 為開則接續掃描新頁，為關則切回原文。

#### 6. 譯文插入與還原的 DOM 做法
- **單一樣式**：翻譯開啟時在 `<head>` 插入單一 `<style id="imt-lite-web-style">`，定義 `.imt-lite-tr`（`display: block; margin-top: 0.35em; opacity: 0.92; line-height: inherit;`）與隱藏原文用的 `.imt-lite-src-hidden`／`[data-imt-tr-only]` 規則。
- **插入策略（不破壞站內框架與表格）**：
  - 一般區塊元素（且父層不是 `flex`/`grid`）：在原文元素後方以 `insertAdjacentElement('afterend', trEl)` 插入 `<div class="imt-lite-tr" data-imt-tr="1">`。雙語模式兩者並排顯示；僅譯文模式對原文元素加 `.imt-lite-src-hidden`（`display: none !important`），絕不搬移或刪改原文子節點。
  - 不可插兄弟節點的容器（`LI`、`TD`、`TH`、`SUMMARY`、`FIGCAPTION`，或父層為 `flex`/`grid`）：將 `<span class="imt-lite-tr" data-imt-tr="1">` 附掛在元素內部尾端（`LI` 有巢狀清單時插在巢狀清單之前）。僅譯文模式在元素上標 `data-imt-tr-only`，以 CSS 把父層字級暫設 0、再於 `.imt-lite-tr` 還原預先量得的字級與行高，零節點搬移。
  - **僅譯文模式只在「整個元素的內容就是被翻的那段文字」時才隱藏原文**。混合內容的容器——`LI` 裡還有巢狀清單、`SUMMARY`、裡面有表單元件或被跳過的子樹——一律維持雙語顯示，不隱藏任何東西（不然父項一翻完，底下還沒翻的巢狀清單會跟著消失，展開控制項也會失效）。
- **純文字與字體**：一律使用 `trEl.textContent = translatedText`（禁 `innerHTML`），並設 `lang` 屬性；目標語言為 `ja` 時套用 `fontFamilyFor('ja')`（依 `docs/knowledge/pitfalls/cjk-font-fallback-japanese.md`）。
- **一鍵還原與記憶快取**：切回原文時移除所有 `[data-imt-tr]`、還原隱藏 class／attribute、停掉觀察器並放棄在飛請求，但保留本頁記憶體中的「原文 → 譯文」對照，再點一次可秒速重現已翻段落。

#### 7. 懸浮球的 DOM 與樣式隔離
- 掛在 `document.documentElement` 下的 `<div id="imt-lite-ball">`，宿主以 `setImportant` 套用 `all: initial`、`position: fixed` 與最高 `z-index`，並建立 `attachShadow({ mode: 'closed' })`。這只是**樣式封裝**（網頁的 CSS 不會弄亂球的外觀），不是安全隔離：網頁和腳本在同一個環境，網頁仍可以搬動、隱藏、移除宿主元素。設計上以此為前提——球被移除就在下一次 `MutationObserver` 回呼補回去（最多補 3 次，避免和網頁互搶）；觸發翻譯只認 `isTrusted`。
- 外觀沿用設定頁主色 `#ea4c89`，具備四種視覺狀態（未翻、翻譯中旋轉環、已翻啟用態、錯誤短暫提示氣泡，提示依 `uiLang` 與 `fontFamilyFor` 顯示）。
- 依 `floatingBall.side`（`'right'`｜`'left'`）貼齊左緣或右緣，平時套用 `floatingBall.opacity / 100`、滑鼠移上恢復不透明。
- 支援垂直拖曳：以位移超過 `5px` 區分拖曳與點擊，上下邊界夾限在視窗內，放開後將垂直百分比存於 `GM_setValue('ball.topPercent', pct)` 供跨頁記憶。
- 監聽 `fullscreenchange`，進入全螢幕（如影片播放）時自動隱藏懸浮球，離開後恢復。
- `Alt+A` 監聽於 `window` `keydown`（排除焦點在 `INPUT`/`TEXTAREA`/`SELECT`/可編輯區內，且忽略 `disabledSites` 與 `/settings`），即使懸浮球被隱藏仍可觸發。
- **只認使用者親手的操作**：懸浮球的點擊與 `Alt+A` 都檢查 `event.isTrusted === true`，網頁程式自己發的假事件不觸發翻譯（網頁與腳本在同一個環境，不擋的話網頁可以自己啟動翻譯、消耗額度）。
- **只在最上層頁面**：`bootLoader()` 與 `startBrowser()` 開頭已有 `window.top !== window.self` 就結束的判斷（現有程式），所以 iframe 裡不掛球、不翻、不聽快捷鍵；這一點維持並加測試。

#### 8. 連續翻譯的狀態存放
- **不存 `sessionStorage`，改存 `GM_setValue('web.activeSites', ...)`（含到期時間）**：
  - 原因：依 `docs/knowledge/pitfalls/tampermonkey-sandbox-not-isolated.md`，網頁腳本與油猴跑在同環境；若存 `sessionStorage`，惡意網頁可自行寫入標記誘發自動翻譯與本機連線。改存 `GM_setValue` 後網頁無法偽造，且同網站開新分頁（`target="_blank"`）也能延續。
  - 資料形狀：`{ [origin]: { until, hardUntil } }`（精確比對 `location.origin`——協定、主機、連接埠都要一樣，不擴及子網域；最多保留 50 筆）。`until`＝最後一次在該站翻譯後 2 小時（每次翻譯往後延），`hardUntil`＝使用者親手啟動後 12 小時（不延），兩者先到的為準，過期就要再點一次。同站開新分頁在有效期內會接著翻。使用者主動還原原文時立即移除該 `origin`。
- **每頁用量上限**：一個頁面（一次載入或一次站內換頁）累計送出超過 `100000` 字元就暫停，球旁提示「這一頁已翻很多內容，再點一下繼續」；使用者親手再點才繼續並重新計數。自動翻譯與連續翻譯都受這個上限管，避免內容無限長的頁面一直消耗額度。

#### 9. 設定鍵與預設值（`imt-lite/config.js` 與 `imt-lite/settings.html`）
- `TASKS`：`['webpage', 'subtitles', 'image', 'live']`
  - `models.webpage`：預設 `'haiku'`（`ALLOWED_MODELS`）
  - `timeouts.webpage`：預設 `60`（1–3600 秒）
- `ticketMode`：預設維持 `false`；設定頁「伺服器」分頁新增開關（標籤白話寫「同時翻譯多段」）
- `general.displayMode`：沿用既有鍵（`'dual'`｜`'translation'`，預設 `'dual'`），同時套用於網頁文字與 Prime Video 字幕；更新設定頁「閱讀方式」區塊說明（`translationOrder` 仍標註僅用於字幕，網頁雙語固定譯文在原文下方）。
- 新增 `webpage` 區塊（顯示於設定頁「基本設定」內的「網頁翻譯」卡片）：
  - `webpage.scope`：`'main'`｜`'main-and-sidebar'`｜`'all'`，預設 `'main'`
  - `webpage.continuous`：布林，預設 `true`
  - `webpage.autoTranslate`：布林，預設 `false`
  - `webpage.minChars`：整數 `1–200`，預設 `2`
  - `webpage.immediateChars`：整數 `0–50000`，預設 `4999`
  - `webpage.translateToBottom`：布林，預設 `false`
- 新增 `floatingBall` 區塊（顯示於設定頁新增的「懸浮球」分頁 `#floating-ball`）：
  - `floatingBall.enabled`：布林，預設 `true`
  - `floatingBall.side`：`'left'`｜`'right'`，預設 `'right'`
  - `floatingBall.opacity`：整數 `10–100`（不透明度 %，下限 10 避免調成 0 找不到），預設 `85`
  - `floatingBall.hiddenSites`：字串陣列（驗證規則同 `general.disabledSites`：最多 500 筆、每筆去空白非空 ≤ 256 字元），預設 `[]`
- `settings.html` 沿用 `subtitlesAvailable` 模式做舊伺服器相容隱藏（`webpageAvailable`／`floatingBallAvailable`），三語 `I18N` JSON 字典同步補齊所有標籤、說明、`field.*`、`detail.*`、`task.webpage` 與 `conn.toWebpageTitle`。

#### 10. 全站執行的安全與隱私考量（縮減通行碼暴露面）
因實測 Edge＋Tampermonkey 腳本跑在網頁同環境，設計以「網頁程式可能窺探或竄改原型」為前提，採取五層縮減措施：
1. **閒置頁面零連線、不送資料**：把不含機密的設定快照存進 `GM_setValue('settingsCache', ...)`（只有畫球與判斷要不要翻需要的欄位：`floatingBall.*`、`general.disabledSites`、`general.displayMode`、`webpage.*`、`uiLang`、目標語言、`concurrency`；絕不含 `token`）。使用者瀏覽一般網站但未觸發翻譯（且非連續翻譯／自動翻譯）時，只讀 `settingsCache` 決定要不要顯示懸浮球，**不發任何請求、不讀網頁文字**。
   - **通行碼在閒置頁仍會被讀一次，這點改不掉**：`bootLoader()` 啟動時把 `readCredential()` 交給 `decideBoot()` 核對覆蓋版的簽章（簽章是用通行碼算的）。要讓網頁翻譯的新版也能由載入器自動送達，就必須在每個頁面核對簽章。本階段只收斂成：儲存區裡**沒有**覆蓋版時不讀通行碼；有覆蓋版時在啟動當下同步讀一次、核對完就不留（不存進任何物件）；啟動之後的閒置期間不再讀。
   - **快照何時更新**：①設定頁載入配對時；②設定頁每次儲存成功發出 `imt-lite:settings-saved` 事件，設定頁上的腳本收到後重新 `GET /api/settings` 並改寫快照（不然使用者改了「不顯示懸浮球的網站」要等下次翻譯才生效）；③任何一次觸發翻譯讀到設定時；④Prime Video 頁讀到設定時。
   - **還沒有快照時**（剛重裝 0.6.0、還沒開過設定頁）：用內建預設值（球顯示在右側、不自動翻譯）；第一次點球讀到設定後寫入。
2. **載入器不在每個網站查更新**：現況是 `bootLoader()` 在每次頁面 `load` 後呼叫 `scheduleCheck()`（讀通行碼、打 `/userscript/latest`），`lastCheck` 只是該頁的記憶體變數。`@match` 放寬後這會變成每開一個網頁就帶通行碼連一次本機。改成：一般網站載入時不查；只在 `/settings`、Prime Video、或使用者觸發網頁翻譯時查（沿用現有的 `notifyPlayerOpen` 通知路徑，改名成通用的「有動作了」通知）；`lastCheck` 另外存一份到 `GM_setValue('loader.lastCheckAt')` 讓各分頁共用 10 分鐘間隔。載入器其餘行為（簽章驗證、壞版本隔離、設定頁一律內建版）不動。
   - 要知道的現況：下載來的覆蓋版存在油猴儲存區，凡是腳本會執行、又准許 `new Function` 的頁面都會執行它（設定頁除外）。`@match` 放寬後，覆蓋版就會在所有這類網站執行；不准的網站（例如 GitHub）執行安裝的內建版。
3. **`document-start` 快照內建函式＋無原型物件傳遞標頭**：在網頁 `<script>` 執行前先以區域變數鎖住 `GM_xmlhttpRequest`、`GM_getValue`、`GM_setValue`、`Object.create`、`JSON.stringify`、`JSON.parse`；每次組裝 `GM_xmlhttpRequest` 的選項物件與 `headers` 皆用 `Object.create(null)`，防止網頁事後在 `Object.prototype` 埋設 `X-Token`／`headers` setter 竊取通行碼。
4. **通行碼即讀即丟、不留記憶體與介面**：僅在發送 `GM_xmlhttpRequest` 當下讀入區域變數，限送 `isAllowedServerOrigin`（`http://127.0.0.1:<port>`）；不存進狀態物件、錯誤物件、`window`/`unsafeWindow` 或 DOM；`settingsView` 立即丟棄回應中的 `token`。
5. **資料最小化與防 XSS**：不掃描表單與可編輯區；譯文僅用 `textContent` 寫回；所有伺服器 log 與 `[imt-lite:diag]` 絕不印通行碼、簽章、網頁內文、譯文、標題與完整網址。

---

### 分批實作順序（每批獨立測試、送審、commit；先伺服器後腳本）

1. **第 1 批：伺服器設定、提示詞與網頁翻譯核心**
   - 修改 `imt-lite/config.js`（新設定鍵、驗證），新增 `imt-lite/prompts/webpage-v1.md` 與 `imt-lite/webpage.js`，更新 `imt-lite/test/fixtures/fake-claude.js`。
   - 補寫 `imt-lite/test/config.test.js` 與新增 `imt-lite/test/webpage.test.js`，跑 `npm test` 通過後送審並 commit。
2. **第 2 批：伺服器 HTTP 與號碼牌端點**
   - 修改 `imt-lite/server.js`，掛載 `/translate/webpage`、`/translate/webpage/submit`、`/translate/webpage/poll`，抽出交件／取件共用邏輯並隔離字幕與網頁票據。
   - 新增 `imt-lite/test/webpage-http.test.js`，確認既有字幕與號碼牌測試全數通過（斷言不改），送審並 commit。
   - **commit 後先量真的秒數**：重啟本機伺服器，用一支煙霧腳本（放 scratchpad，不進 git、不印通行碼）對 `/translate/webpage` 送幾批公開的英文段落，量 Haiku 一批 6／12／20 段各要幾秒、同時兩批時各要幾秒。「每批最多 12 段／2500 字元」只是起始值，照量到的數字定案後再做腳本批。
3. **第 3 批：設定頁介面與三語字典**
   - 修改 `imt-lite/settings.html`：新增「懸浮球」分頁、補齊「基本設定」網頁翻譯區塊、「模型」頁網頁翻譯列、「伺服器」頁逾時與紀錄用途標籤，以及 `zh-TW`/`en`/`ja` 三語鍵值。
   - 跑設定頁靜態測試與 `npm test`，確認三語鍵名與佔位符完全一致，送審並 commit。
4. **第 4 批：腳本純邏輯與傳輸層擴充（獨立 git worktree）**
   - 自目前分支建立獨立 git worktree（不動主工作目錄的 `translate.user.js`，避免瀏覽器載入開發中半成品）。
   - 修改 `imt-lite/userscript/translate.user.js` 純邏輯段：參數化 `createTicketTransport`、擴充 `settingsView` 與 `MESSAGES`、新增網頁語言偵測／文字過濾／分批／連續翻譯清單／懸浮球位置純函式。
   - 新增 `imt-lite/test/userscript-webpage-pure.test.js`，跑 `npm test` 通過後送審並 commit。
5. **第 5 批：腳本網頁翻譯引擎、懸浮球、安全硬化與標頭放寬（獨立 git worktree）**
   - 在同一 worktree 修改 `imt-lite/userscript/translate.user.js` 瀏覽器段與標頭：升版 `0.6.0`、放寬 `@match`、`document-start` 快照與無原型標頭、`settingsCache`、載入器節流、實作 `startWebpage`（段落掃描、雙模式 DOM 插入還原、可視範圍＋動態監聽、SPA 換頁、closed Shadow DOM 懸浮球與 `Alt+A`），保持 `startPrimeVideo` 零回歸。
   - 新增 `imt-lite/test/userscript-webpage-browser.test.js`，跑完整 `npm test` 通過並送審 commit。

### 上線順序（腳本批併回 main 那一刻就等於上線）
main 的 `imt-lite/userscript/translate.user.js` 同時是 Tampermonkey 的安裝來源與載入器的下載來源，檔案一變瀏覽器就會拿到。所以：
1. 第 1–3 批（伺服器、設定頁）直接在主工作目錄做。伺服器要重啟才吃到新程式；設定頁是靜態檔，重新整理就是新的。舊腳本（0.5.0）遇到新設定欄位只是忽略。
2. 第 4、5 批都只 commit 在 worktree 的分支上，**兩批都做完、測試全過、Codex 審過才一次併回 main**，版本 0.6.0。中間不把半成品併回去。
3. 併回後、使用者還沒重裝前：載入器會把 0.6.0 的程式送到瀏覽器，但標頭仍是安裝時的（只在 Prime Video 與設定頁執行）。0.6.0 不新增 `@grant`、`@connect`（懸浮球與翻譯只用現有的 `GM_xmlhttpRequest`／`GM_getValue`／`GM_setValue`），所以這段期間新程式在 Prime Video 上要能照常跑——**併回後第一件事是在真機確認 Prime Video 字幕沒壞**。壞了就 `git revert` 那個 commit 並放一個更大的版本號（載入器只換更大的版本）。
4. 請使用者在 Tampermonkey 重裝一次（`@match` 放寬只能這樣生效；見 `docs/knowledge/pitfalls/userscript-loader-cannot-change-metadata.md`）。重裝頁先開好、報告「要你動手的」列出來，不停下來等。
5. 使用者重裝後才能做四種網頁的真機驗收；之前先做完不需要它的事（Prime Video 回歸、設定頁新欄位、伺服器端煙霧測試）。

---

### 失敗情境表

| 情境 | 預期行為 | 恢復方式 |
| --- | --- | --- |
| 尚未配對（無通行碼）時點擊懸浮球或按 `Alt+A` | 不改動頁面 DOM，懸浮球旁顯示 `notPaired` 氣泡提示 | 開一次 `http://127.0.0.1:8787/settings` 自動配對或由選單輸入通行碼後再點 |
| 通行碼錯誤（401／403） | 停止本頁翻譯、保留已完成譯文與原文、顯示 `badToken` 提示 | 開設定頁重新配對後再點懸浮球 |
| 伺服器未啟動或中途關閉（網路錯誤／`SHUTTING_DOWN`） | 停止後續批次、保留原文與已翻段落、顯示 `serverDown` 提示 | 啟動伺服器後再點一次懸浮球（已翻段落直接復用快取） |
| 隔離自檢不通過（`ISOLATION_CHECK_FAILED`） | 拒絕翻譯（連快取也不給），顯示 `isolationFailed` 提示 | 依設定頁「伺服器」分頁排除 Claude Code 隔離問題 |
| 模型回覆格式錯誤／筆數或 `id` 不符 | 伺服器端 `runClaudeJson` 自動帶錯重試 1 次；仍失敗回 `502`，腳本跳過該批、保留原文不破壞版面 | 捲動或還原重試時重送該批 |
| 單批逾時（`TIMEOUT`）或佇列滿載（`QUEUE_FULL`） | 逾時重試 1 次；佇列滿載走指數退避；超過次數跳過該批保留原文 | 稍後再翻或調高 `concurrency`／`timeouts.webpage` |
| 伺服器 `ticketMode` 關閉或舊版無交件端點（404） | `createTicketTransport` 收到 404 後同頁無縫退回同步 `POST /translate/webpage` | 自動生效，不需使用者介入 |
| 網頁嚴格 CSP 封鎖 `new Function`（如 GitHub） | `bootLoader()` 偵測 `evalOk === false`，不清除覆蓋版，直接跑安裝的完整內建版 | 本頁照常運作；日後改版由 Tampermonkey 重裝更新 |
| 單段超過 4000 字元或含惡意 `<script>`／`</input>` | 超長段略過保留原文；`<input>` 經 `safeJson` 跳脫；譯文以 `textContent` 插入不執行 HTML | 不需人工處理，頁面安全不受影響 |
| 網站開啟全螢幕影片（含 Prime Video） | 懸浮球自動隱藏；Prime Video 字幕層與網頁翻譯互不掃描對方節點 | 離開全螢幕自動恢復懸浮球 |

## 測試方式

### 自動測試清單（於 `imt-lite/` 執行 `npm test`）
1. **`imt-lite/test/config.test.js`**：
   - `defaultConfig()` 包含 `models.webpage === 'haiku'`、`timeouts.webpage === 60`、完整 `webpage` 與 `floatingBall` 預設值；`ticketMode` 預設仍是 `false`。
   - 舊版 `config.json` 缺新區塊時能自動以預設值補齊。
   - `validateSettings` 與 `sanitizePatch` 驗證所有邊界（`scope`、`side`、`opacity` 10–100、`minChars` 1–200、`immediateChars` 0–50000、`hiddenSites` 去重與長度／筆數上限）。
2. **`imt-lite/test/webpage.test.js`**：
   - 請求驗證（缺欄、重複 id、超量 413、空陣列、錯誤訊息不含內文；多的欄位如 `pageTitle` 被忽略、不進提示詞）。
   - 假的 claude 在 stdout／stderr／錯誤結果裡放一段可辨識的「頁面內容」→ HTTP 回應、號碼牌結果、翻譯紀錄、log 都找不到那段字，只有固定代碼與訊息。
   - 進行中共用：兩位等待者共用一份工作，一位取消不影響另一位；最後一位離開時排隊中的工作被取消；任一位 urgent 會升級。
   - 每段落快取：整批未命中 → 寫入個別快取 → 換批重組後部分命中只送未命中段落、全部命中不啟動 Claude；批內重複文字去重只翻一次。
   - 惡意內文含 `</input>` 經 `safeJson` 跳脫後只剩一個真正 `</input>`；輸出驗證缺段／錯 id 時觸發重試，不改寫原文。
   - `ensureIsolation` 失敗不給快取；排隊取消、升級 `promote`、`history.add` 記錄 `task: 'webpage'`；log 不含段落文字與標題。
3. **`imt-lite/test/webpage-http.test.js`**：
   - `POST /translate/webpage`、`submit`、`poll` 的授權、Host、Content-Type、快取命中 200 done、未命中 202 發票、取件 done/pending/unknown/error、`drop`/`urgent` 與 `ticketMode: false` 回 404。
   - 字幕票據與網頁票據互不串門（跨端點 poll 回 `unknown`）。
4. **設定頁靜態測試**（`imt-lite/test/settings-i18n.test.js`）：
   - `I18N` JSON 可解析，`zh-TW`、`en`、`ja` 鍵集合與 `{佔位符}` 100% 一致，所有新增 `data-i18n` 與 `tk(...)` 鍵存在，且所有新設定欄位都有對應 `field.*` 與 `detail.*`。
   - 有 `ticketMode` 開關；儲存成功的程式路徑會發 `imt-lite:settings-saved` 事件。
5. **`imt-lite/test/userscript-webpage-pure.test.js`**：
   - 語言判定（英文、日文含漢字、韓文、繁中、簡中、純數字／符號／網址、行內程式碼句子）。
   - 分批上限（段數與字元上限）；單段 2500／2501／4000／4001 字元的邊界（2501–4000 自己一批、4001 略過）；`activeSites` 以 `origin` 比對（`http` 與 `https`、不同連接埠互不相通）、2 小時延長與 12 小時硬上限、清除；每頁用量上限到了就暫停；懸浮球位置夾限。
   - `createTicketTransport` 支援自訂 `submitPath`/`pollPath`/`resultField` 且不影響既有字幕呼叫方式。
6. **`imt-lite/test/userscript-webpage-browser.test.js` 與 `imt-lite/test/userscript-browser.test.js`**：
   - 一般網頁載入且未觸發翻譯：只掛懸浮球，**0 筆網路請求**——這一項要從 `bootLoader()` 進入測兩種情況（不能只測內層）：儲存區沒有覆蓋版 → 通行碼讀 0 次；有覆蓋版 → 只在啟動時讀 1 次，之後閒置不再讀；`disabledSites` 不掛球且 `Alt+A` 無效；`hiddenSites` 不掛球但 `Alt+A` 有效。
   - 沒有 `settingsCache` 時用內建預設值掛球；設定頁收到 `imt-lite:settings-saved` 後快照被改寫，下一個頁面照新值（例如剛加進 `hiddenSites` 的網站不再掛球）。
   - `isTrusted` 為假的點擊與按鍵不觸發翻譯、不送請求。
   - 在 iframe 裡（`window.top !== window.self`）不掛球、不聽快捷鍵、不送請求。
   - 觸發翻譯時載入器才查更新，且兩個分頁共用 10 分鐘間隔（`loader.lastCheckAt`）。
   - 點球與 `Alt+A` 切換翻譯／還原原文：雙語與僅譯文模式 DOM 正確、表格／清單／flex 容器不破版、切回原文完全無殘留、再點即時重現；譯文含 `<img onerror=...>` 僅以純文字呈現。
   - 程式碼區塊（`<pre>`/`<code>`）與 `<input>`/`<textarea>`/`contenteditable` 不會送出；**檢查實際送出的 `items`**：段落裡巢狀的可編輯區、隱藏節點、`translate="no"`、`.notranslate` 的文字都不在裡面。
   - 晚到的回應：換頁後才回來、節點已被移除、節點文字已被網頁改掉 → 都不寫入；已翻段落的文字被改 → 舊譯文拿掉並重翻。
   - 僅譯文模式：帶巢狀清單的 `LI` 與 `SUMMARY` 維持雙語、巢狀內容與展開功能都還在。
   - 交件 404＋同步 200 → 改走同步；交件 404＋同步 404（舊伺服器）→ 停止並提示「伺服器需要更新」，不重試。
   - 動態新增 DOM 與 SPA 換頁：連續翻譯開時自動續翻、關時還原；`autoTranslate` 開時外文頁自動翻、目標語言頁不送請求。
   - `evalBlocked: true`（模擬嚴格 CSP）仍順利跑內建版。
   - 既有 `userscript-browser.test.js` 全部通過（Prime Video 字幕與載入器無回歸）。

### 真機驗收（合併回主目錄並於 Tampermonkey 重裝 `0.6.0` 後）
- **前提確認**：設定頁操作所有新增欄位（懸浮球分頁、基本設定網頁區、模型頁「網頁翻譯」），重整後值保留；切三種介面語言無缺字或英文外露；關閉翻譯下瀏覽任一網站，伺服器終端零請求。
- **英文維基百科（如任一長條目）**：
  - 確認右側懸浮球可上下拖曳且不誤觸翻譯；點擊後畫面內與前 ~4999 字元段落優先出現繁中雙語譯文，往下捲自動續翻。
  - 點條目內連結換頁：因「連續翻譯」開啟而自動續翻；再點球切回原文後換頁不再自動翻。
  - 測試 `Alt+A` 切換與設定頁切為「僅顯示譯文」後重整驗證。
- **日文新聞（如 NHK News Web 等）**：
  - 確認含大量漢字的日文段落不被誤判為中文而跳過；原文與日文介面漢字字形正確（日文字體優先）；`<rt>` 注音不亂入譯文；導覽列與頁尾在「主要內容」範圍下不被翻譯。
- **GitHub README（嚴格 CSP 測試）**：
  - 確認嚴格 CSP 下 `bootLoader` 退回內建版正常顯示懸浮球（console 見 `eval-blocked` 而無未捕獲錯誤）。
  - 確認 `<pre>` 程式碼區塊不翻、含行內 `` `code` `` 的說明段落正常翻譯且識別字保留；站內 Turbo 換頁（切到 Issues 或其他檔案）連續翻譯正常。
- **X（動態無限捲動＋輸入框測試）**：
  - 確認發文／回覆輸入框（`contenteditable`）完全不被翻譯、在輸入框內按 `Alt+A` 不誤觸。
  - 往下無限捲動新載入的貼文自動跟翻；切「不顯示懸浮球」清單加入 `x.com` 後重整球消失但 `Alt+A` 仍可用。
- **回歸確認**：開啟 Prime Video 播放影片並開字幕，確認攔截、號碼牌並行翻譯、人名對照表與字幕疊加行為完全正常，進入全螢幕時懸浮球自動隱藏。

## 不做什麼

- 不做各網站專用規則（CSS 選擇器特例或站點適配器）。
- 不做多種譯文外觀、底線／引文風格切換或使用者自訂網頁譯文樣式。
- 不在譯文中保留超連結、粗體、斜體等行內 HTML 格式（一律純文字 `textContent`）。
- 不翻譯網頁分頁標題（`<title>`）。
- 不做游標停留翻譯（hover translate）、反白選字翻譯、側邊欄面板、PDF 翻譯、輸入框翻譯。
- 不翻 iframe 裡的內容（腳本只在最上層頁面啟動）。
- 不把簡體中文翻成繁體中文（已經是中文的段落一律不翻）。
- 不改 `ticketMode` 的程式預設值。
- 不安裝任何第三方 npm 套件；不參考或複製任何商業翻譯擴充功能的程式碼。
- 不更動 `claude.js` 的隔離旗標組合與 `server.js`／`security.js` 的通行碼驗證機制。
- 不重構既有的 Prime Video 字幕模組；載入器只改「什麼時候查更新」與節流存放位置，簽章驗證、壞版本隔離、執行覆蓋版的流程不動。

## 風險與未知

1. **腳本與網頁在同一個環境**（Edge＋Tampermonkey 5.5.1 實測 `sandboxMode: raw`，見 `docs/knowledge/pitfalls/tampermonkey-sandbox-not-isolated.md`）：`@match` 放寬後，腳本（含下載來的覆蓋版）會在所有網站執行。網頁程式可以改內建物件的原型來偷看腳本經手的資料；本計畫的做法（閒置頁不讀通行碼不連線、`document-start` 先留住內建函式、標頭用無原型物件、連續翻譯狀態存油猴儲存區、只認 `isTrusted`）是縮小範圍，不是保證——使用者在惡意網站上親手觸發翻譯時，那個網站理論上仍可能拿到通行碼。拿到之後能做的事受伺服器既有檢查限制（`security.js`：非 GET 請求要有正確的 `Origin`、`Host` 要對、帶自訂標頭的跨站請求過不了瀏覽器的預檢），所以網頁本身無法直接拿它呼叫本機伺服器。這是油猴架構的固有限制，本階段接受（使用者已決定維持現狀）。
2. **語言判定的誤差**：只靠字元分佈與 `lang` 屬性。沒有標 `lang` 的日文頁上，全漢字的短句（標題、人名）會被當成中文而不翻；簡體中文段落一律不翻。
3. **複雜現代網站的 DOM 與版面衝突**：僅譯文模式在 `LI`/`TD`/`flex` 子元素採用 `font-size: 0` 隱藏原生文字節點的做法，遇到行內元素設固定 `px` 字級或網站對 `div` 掛載特殊 layout 計算（如 X 虛擬清單估算高度）時，捲動定位可能輕微跳動，需在真機驗收時依實測微調。
4. **速度與分批大小是估的**：每批 12 段／2500 字元、Haiku、逾時 60 秒都還沒量過。字幕（Sonnet、一批 30 句）實測一批 12–33 秒；網頁的數字在第 2 批後用真的伺服器量，照結果調整，並把實測秒數回報使用者。
7. **網頁可以讓腳本大量翻譯**：使用者開了「總是自動翻譯」或在某站啟動連續翻譯後，內容無限長的頁面會一直送翻譯、消耗 Claude 額度。本階段靠既有的排隊上限（`QUEUE_FULL` 退避）與「只翻看得到的範圍」限制速度，不另外做每頁總量上限；真機驗收 X 時觀察用量，太大再補。
5. **使用者重裝與嚴格 CSP 頁面的更新延遲**：`@match` 放寬必須請使用者在 Tampermonkey 重裝一次才會生效；日後在 GitHub 等嚴格 CSP 網站上，載入器無法套用伺服器下載的新版，仍需靠 Tampermonkey 更新或重裝才會換新。
6. **高頻捲動與每段落快取檔案數增長**：長期瀏覽大量網頁會讓 `imt-lite/cache/` 累積較多小 `.json` 檔（目前 `cache.js` 無容量上限自動淘汰，僅支援設定頁手動一鍵清除），Windows 磁碟掃描或 `getStats()` 列舉上萬檔時可能變慢，列為後續觀察項。

## 計畫審查紀錄
- Codex plan-review 一次（needs-attention，12 點）。採納 11 點並已寫進上文：
  1. 閒置頁仍會讀通行碼（載入器核對簽章要用）→ 承諾改成「閒置頁不連線、不送資料；沒有覆蓋版不讀通行碼，有覆蓋版只在啟動時同步讀一次」。
  2. 擷取段落文字要和挑段落共用排除規則，並檢查實際送出的 `items`。
  3. 連續翻譯改用完整 `origin`、加 12 小時硬上限、每頁 100000 字元用量上限。
  4. 2501–4000 字元的段落自己一批，補邊界測試。
  5. 寫入譯文前核對頁面版本、節點還在、文字沒變；已翻段落文字被改就重翻。
  6. 進行中共用工作的取消與升級歸屬照 `subtitles.js` 現有做法，補測試。
  7. 僅譯文模式遇到混合內容容器維持雙語。
  8. 同步端點也回 404（舊伺服器）→ 停止並提示伺服器需要更新。
  9. 模型端錯誤在對外前換成固定代碼與訊息，補「錯誤不帶出內容」測試。
  10. closed Shadow DOM 改寫成「樣式封裝，不是安全隔離」。
  11. 不收網頁標題（`pageTitle`）（已由 `plans/imt-lite-web-page-title-context.md` 推翻：Claude 引擎的短段落帶頁面標題）。
- 不採納 1 點：「延後『進入網頁後立即翻到底』（`translateToBottom`）」——這是使用者在確認單點名要的五個設定之一，照做；預設關。
- 第 1 批（伺服器核心）diff 審查：整份 1 次＝approve＋3 點，驗收 1 次＝通過。修 1 點：模型回空白譯文會被當成功並寫進快取 → 驗證時擋下（走重試）、讀快取時空白當未命中。不修 2 點：①同一段文字跨網頁共用譯文（快取鍵不含上下文）——設計第 3 節已接受的取捨；②兩批同時在翻又有相同段落時那一段會翻兩次——只多用額度、結果正確，逐段追蹤歸屬的複雜度不值得。實作與計畫的差異：送給模型的 id 由伺服器自己編（`p0`、`p1`…，用戶端 id 不進提示詞）；`ISOLATION_CHECK_FAILED` 對外訊息改成固定句。
- 第 2 批（伺服器路由與交件／取件）diff 審查：整份 1 次＝approve＋2 點，都不修。①號碼牌表字幕與網頁共用 64 張，滿了時網頁交件可能淘汰一張還沒領的字幕結果——腳本同時最多只拿 4 張、領過的結果會先被淘汰，正常使用到不了「滿到要淘汰沒領過的」；真的發生時腳本會收到 unknown 並重新交件，從快取拿回。②伺服器關閉途中才把內容傳完的「空白批次」仍會回 200——空白批次本來就不呼叫模型，回 200 沒有副作用。實作與計畫的差異：號碼牌表共用一張、每張票記種類（`tickets.js` 的 `forKind`），跨種類一律當成不認得；交件 200 的回應不帶 `cached`（和字幕現有形狀一致，另有 `X-Cache` 標頭）。
- 分批大小實測（第 2 批後，重啟伺服器、Haiku、同步端點、自編英文段落、每段約 200 字元）：一批 4 段 32 秒；6 段 43／20／13／21 秒；12 段 15／26／17／18 秒；20 段 49／19 秒。沒有重試。量測時同一台電腦還有別的工作在跑。結論：一批 12–49 秒、多數 15–26 秒，和段數幾乎無關（每次呼叫的固定開銷佔大部分）。定案：每批最多 **20 段／4000 字元**（原本估的 12／2500）；畫面上看得到的第一批不等湊滿就送。兩批同時翻各 17–18 秒，沒有互相拖慢。
- 第 3 批（設定頁）diff 審查：整份 1 次＝needs-attention＋3 點，驗收 1 次。處理 1 點：設定頁先顯示新選項、但安裝的腳本還是舊版時沒有說明 → 「網頁翻譯」卡片與「懸浮球」分頁上方加提示（偵測到安裝版本低於 0.6.0 或沒偵測到腳本時顯示，附重新安裝連結）；已在真機看過（顯示「目前安裝的是 0.4.0」）。驗收時 Codex 仍標未解決，理由是 main 上的腳本還是 0.5.0——這要等腳本批（分支 `imt-web`）併回才齊，屬於上線順序，不是設定頁的缺陷。不修 3 點：①數字欄在儲存還沒回來的瞬間改回原值會被吃掉、②網站清單刪除還沒回來的瞬間加回同一筆被當重複——儲存是送本機、幾毫秒就回，手動到不了；③腳本檔不存在時重新安裝連結會 404——檔案隨 repo 提供，正常安裝不會缺。
- 第 4 批（腳本純邏輯）diff 審查：整份 1 次＝approve＋3 點，驗收 1 次＝通過。修 1 點：純表情符號的段落被送翻。不修 2 點：中英混合短標籤被當成中文（刻意的計數方式）；結果欄位名設成 `cached` 會撞名（只有刻意設錯才碰得到）。
- 第 5 批（腳本的翻譯引擎與懸浮球）diff 審查：整份 1 次＝needs-attention＋7 點，驗收 2 次（共 3 次，用完）。修 7 點：主要內容區塊被藏起來仍送出、取文字沒套地標排除、重試繞過同時送出的上限、後來才填字的段落沒翻、按住 Alt+A 連續切換、`body`／`<html>` 被藏起來仍送出、排隊中的重試在段落被移除後仍送出。其中 2 點（分支上沒有伺服器路由、設定頁沒發事件）是分支還沒併入 `main` 的假象，併入後即齊。最後剩 3 點不修：`<html>` 同時標 `translate="no"` 又被藏起來時仍可能送出；排隊中的段落被移除又在合併時間內原樣放回會留在排隊中；已登記段落被搬進別的區塊後範圍資訊沒重算。整頁層級只擋「藏起來」、不擋 `translate="no"`：有些網站在 `<html>` 標它是為了擋瀏覽器內建翻譯，使用者親手點懸浮球時仍要能翻。
- 上線順序：先在分支把 `main` 併進來、跑全部測試，再讓 `main` 以 fast-forward 前進到同一個 commit——上線的就是測過的那一份。
- 真機實測（腳本 0.6.0，Prime Video 介紹頁）發現兩個問題，以 0.6.1 修正（diff 審查：整份 1 次＝approve＋1 點，驗收 1 次＝通過）：
  1. 點懸浮球後兩批各 20 段連續 6 次在 60 秒逾時。根因不是批次太大，是 `claude -p` 預設開延伸思考。對照量測（同一份提示詞與輸出格式、自編日文 8 段約 800 字元、Haiku）：現況 21.9 秒／輸出 4438 token、46.7 秒／9951 token；子行程環境變數 `MAX_THINKING_TOKENS=0` 之後 6.3 秒／740 token、7.0 秒／811 token，譯文一樣完整。關掉後 20 段（2000 字元）9.8 秒、40 段（4000 字元）15–16 秒。先前「一批 12–49 秒、和段數無關」的量測就是思考時間的浮動。每批 20 段／4000 字元維持不變；只有網頁翻譯關思考，字幕不動。
  2. Prime Video 站內播放器開著（不是瀏覽器全螢幕）時懸浮球蓋在影片上。球的隱藏條件改成「全螢幕或播放器開著」；播放器狀態沿用字幕模組既有的偵測，字幕模組收掉時補送一次「關了」讓球恢復（審查指出的那 1 點）。
- 真機實測（腳本 0.6.1，同一頁）：點懸浮球到第一批譯文約 22 秒，65 段約 37 秒全部完成（四批：20、20、20、5 段）；再點還原；Alt+A 再翻是立刻出現（用記住的譯文，不送伺服器）；播放器開著時球隱藏、關掉恢復；Prime Video 雙語字幕正常。Tampermonkey 接受腳本送請求的寫法。其他網站要等使用者重裝腳本。
- 腳本 0.6.2（使用者決定把第 5 批剩的 2 點也修掉）diff 審查：整份 1 次＝approve＋2 點，驗收 2 次（共 3 次，用完）。修：整頁隱藏的判斷改用獨立的「是否藏起來」（不再借用排除原因的第一個結果）；`pump` 與重試計時器遇到不在頁面上的段落時保留登記、改回閒置、重新交給可視範圍觀察（原本是丟掉登記，會被有登記的祖先擋住而漏翻）。不修：短暫離開頁面後重試次數重新算——試過在段落上記次數，驗收又指出 4 個邊角（第二次離開蓋掉次數、同批新段落被連帶少一次重試、文字改了仍繼承次數、合併清理後次數仍歸零），所以拿掉記帳、接受這一點。
- 真機（腳本 0.6.2）：載入器在 0.6.1 執行時查到並換上 0.6.2；Prime Video 介紹頁翻譯（66 段）與還原正常；播放器開著時球隱藏、關掉恢復。「同網站換頁接著翻」也驗了：翻譯中重新載入同一頁，`web-start` 的來源是 continuous、譯文全部來自快取；還原後再載入不會自己啟動，也沒有任何請求。
