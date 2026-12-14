# imt-lite 懸浮球小面板實作計畫（v0.9.3 → v0.9.4）

> Antigravity CLI 規劃草案（codex-dispatch plan-architect）。conversation：d695d795-99a1-41d1-930f-ceb7413ab109；產出：2026-12-07T12:19:24.727Z；耗時 473s。
> 草案僅供 Claude 審閱修訂，並需經 Codex plan-review 後才作為實作依據。
> 需求：為 imt-lite（油猴腳本 imt-lite/userscript/translate.user.js、本機伺服器 imt-lite/server.js 與設定 imt-lite/config.js、設定頁 imt-lite/settings.html）寫一份「懸浮球小面板」實作計畫（腳本升到下一個版本號，寫計畫時先讀檔頭確認目前版本再加一）。格式：目標、涉及檔案、步驟、測試方式、不做什麼。只…

## 目標

將整頁翻譯懸浮球的點擊互動由「點一下即整頁翻譯／還原」改為「點一下在球旁開啟小面板」，避免誤按，並維持 `Alt+A` 快捷鍵直接翻譯／還原既有行為不變。小面板整合目標語言、顯示方式（雙語／只顯示譯文）、翻譯範圍（只翻主要內容／連選單與頁尾一起）、主要操作按鈕（翻譯這一頁／顯示原文）、單站總是翻譯開關與開啟設定頁連結；所有設定變更均直接寫回本機伺服器全域設定並有明確的即時套用規則。腳本版本自 `0.9.3` 升至 `0.9.4`（標頭僅改 `@version`），同時將腳本檔控制在 `524,288` 位元組上限內並補齊安全檢查與自動化／實機驗證。

## 涉及檔案

- `imt-lite/config.js`
  - 新增 `webpage.autoTranslateSites`（預設 `[]`），經現有 `checkSiteList()` 驗證（去空白、非空、單項 `<= 256` 字元、去重、最多 `500` 筆）。
  - 既有 `webpage.autoTranslate` 為全域布林開關（預設 `false`）；現有設定檔中並無每站自動翻譯清單（僅有 `general.disabledSites`、`floatingBall.hiddenSites`、`selection/input/write.blockedSites`，以及腳本端 `GM_getValue('web.activeSites')` 的暫存連續翻譯名單，會在手動還原或逾時後清除）。因此新增 `webpage.autoTranslateSites` 作為持久化的單站自動翻譯清單，舊 `config.json` 載入時經 `loadOrCreateConfig()` 的 `deepMerge()` 自動補為 `[]`。
- `imt-lite/server.js`
  - 新增窄權限端點 `PATCH /api/settings/quick`（於 `routes` 註冊），專供油猴腳本懸浮球小面板寫入限定的 4 項設定。
- `imt-lite/userscript/translate.user.js`
  - 標頭僅改 `// @version      0.9.4`（其餘 `@name`、`@match`、`@grant`、`@connect` 等行完全不動），同步更新 `const VERSION = '0.9.4'`。
  - 擴充 `DEFAULT_WEBPAGE`、`webSettingsView()`、`settingsCacheFrom()`、`autoCheck()` 與 `start()` 以支援 `webpage.autoTranslateSites`。
  - 在現有 `startWebpage()` 的 `ballHost`（`id="imt-lite-ball"`）closed shadow root 內實作懸浮球小面板、樣式（`BALL_CSS`）、三語 `MESSAGES`、設定寫回通道（`saveQuickSettings`）與即時套用邏輯（`reapplyDisplayMode`、`restartForSettings`）。
- `imt-lite/settings.html`
  - 新增 `webpage.autoTranslateSites` 的三語 i18n（`field.webpage.autoTranslateSites`、`detail.webpage.autoTranslateSites`、`detail.webpage.autoTranslateSites[*]` 及網站清單標題／說明／空狀態）與設定頁網站清單區塊（使用現有 `createSiteList()`，舊伺服器缺少該欄位時隱藏），滿足 `test/settings-i18n.test.js` 檢查「`defaultConfig()` 每個葉節點皆須有三語 `field.*`／`detail.*`」與「不得有無人使用的 i18n 鍵」的守衛。
  - 調整 `ball.desc` 文案（原描述為「點一下就整頁翻譯，再點一下還原」），改為反映「點一下開啟小面板」。
- `imt-lite/test/config.test.js`
  - 更新 `WEBPAGE_DEFAULT` 預期並新增 `webpage.autoTranslateSites` 預設值、合併、驗證與去重測試。
- `imt-lite/test/security-and-api.test.js`
  - 新增 `PATCH /api/settings/quick` 的授權、Host、Content-Type、白名單、原子更新、不回傳 `token` 與錯誤碼測試。
- `imt-lite/test/userscript-static.test.js`
  - 更新版本號斷言（`0.9.3` → `0.9.4`、舊版本正則 `0.9.[012]` → `0.9.[0123]`）並新增小面板相關靜態守衛（檔案上限 `<= 524,288` 位元組、腳本不可呼叫 `PUT /api/settings`、`QUICK_SETTINGS_PATH` 集中控管、`noProto()`、`startWebpage` 不呼叫 `.focus()` 等）。
- `imt-lite/test/userscript-webpage-pure.test.js`
  - 更新 `DEFAULT_WEB_VIEW` 與 `settingsCacheFrom()` 輸出結構斷言，新增面板定位（`ballPanelPos`）、快速設定請求組裝與每站開關狀態計算純函式測試。
- `imt-lite/test/userscript-webpage-browser.test.js`
  - 更新既有「點懸浮球直接翻譯／還原」的測試案例與 `trigger()` helper，補上模擬 DOM 對 `<select>` `value` 與 `composedPath()` 的最小支援，並新增完整的懸浮球小面板整合測試。
- `imt-lite/test/settings-i18n.test.js`
  - 新增 `webpage.autoTranslateSites` 清單元件與三語文案驗證（確保 `renderSites()` 呼叫順序不破壞現有 `inputBlockedSiteList.render(); writeBlockedSiteList.render();` 斷言）。

## 步驟

### 1. 設定結構新增單站自動翻譯清單（`imt-lite/config.js`）
- 在 `defaultConfig().webpage` 新增 `autoTranslateSites: []`。
- 在 `validatePatch()` 的 `patch.webpage` 區塊加入：
  ```js
  if ('autoTranslateSites' in wp) checkSiteList(errors, 'webpage.autoTranslateSites', wp.autoTranslateSites);
  ```
- 確認 `mergeConfig()` 中 `webpage` 的深層合併在更新 `autoTranslateSites` 陣列時整組取代（與現有 `disabledSites`、`hiddenSites`、`blockedSites` 相同行為）。

### 2. 新增窄權限設定寫入端點與安全防線（`imt-lite/server.js`）
- 現況查核：`server.js` 僅有 `PUT /api/settings`（`handlePutSettings`），採 `security.authorizeApi(req, { port, token })`，允許修改幾乎全部設定（含 `port`、`models`、`timeouts`、`userscriptAutoUpdate` 等）且接受同源 `Sec-Fetch-Site: same-origin` 免帶 token；`translate.user.js` 目前只有 `GET /api/settings`，無任何寫入呼叫。
- 不讓腳本呼叫 `PUT /api/settings`，改在 `server.js` 新增 `PATCH /api/settings/quick`（`handlePatchQuickSettings`），安全守則如下：
  1. **只認憑證（無同源豁免）**：使用 `security.requireToken(req, store.get().token)` 驗證 `X-Token`（`handle()` 已先執行 `security.checkHost(req, listeningPort)` 防 DNS rebinding），網頁腳本無法靠同源或跨站請求繞過。
  2. **嚴格輸入檢查**：執行 `security.requireJsonContentType(req)` 與 `security.readJsonBody(req)`，頂層必須為非陣列物件且至少含 1 個允許鍵；凡出現白名單以外的鍵一律回 `400 INVALID_SETTINGS`（避免腳本遭篡改或誤送其他欄位）。
  3. **四鍵白名單**：僅接受以下欄位並重用 `config.validatePatch()` 驗證：
     - `targetLang` → 寫入 `general.targetLang`（限 `config.TARGET_LANGS`）
     - `displayMode` → 寫入 `general.displayMode`（限 `config.DISPLAY_MODES`：`dual` / `translation`）
     - `scope` → 寫入 `webpage.scope`（限 `config.WEBPAGE_SCOPES`；面板只送 `main` / `all`）
     - `autoTranslateSite`: `{ host: string, enabled: boolean }` → 先以 `checkSiteList` 相同規則驗證 `host`（trim 後非空、`<= 256` 字元），再於 `store.update()` 回呼內對最新 `current.webpage.autoTranslateSites` 執行原子新增／移除（去重、不超過 `500` 筆），避免多分頁同時切換時互相覆蓋清單。
  4. **回應不含 `token`**：回傳 `{ ok: true, settings: publicWithoutToken }`（剝除 `token` 欄位），確保憑證不會出現在腳本收到的回應體或診斷紀錄中。
  5. **錯誤相容**：伺服器在 `PATCH /api/settings/quick` 出現未支援的舊版伺服器時會回 `404`／`405`，腳本端將 `404`/`405` 視為「伺服器版本過舊，請更新後重試」並還原控制項狀態。

### 3. 設定頁補齊 `webpage.autoTranslateSites` 與文案同步（`imt-lite/settings.html`）
- 在 `I18N` 三語字典（`zh-TW` / `en` / `ja`）新增：
  - `field.webpage.autoTranslateSites`、`detail.webpage.autoTranslateSites`、`detail.webpage.autoTranslateSites[*]`
  - 網頁翻譯分頁「總是自動翻譯的網站」清單的標題、說明、空狀態文案，以及更新 `ball.desc` 為「點一下開啟小面板」的敘述。
- 在 `page-general`（網頁翻譯區塊附近）新增由 `createSiteList()` 驅動的 `webpageAutoSiteList`（綁定 `webpage.autoTranslateSites`），當舊伺服器回應缺少 `Array.isArray(wp(s).autoTranslateSites)` 時隱藏該卡片。
- 在 `renderSites()` 中於 `writeBlockedSiteList.render();` **之後**呼叫 `webpageAutoSiteList.render();`，以保持既有 `test/settings-i18n.test.js` 的順序正則斷言通過。

### 4. 油猴腳本版本升級、純函式與狀態支援（`imt-lite/userscript/translate.user.js`）
- **標頭與版本**：僅改第 4 行 `// @version      0.9.4` 與第 33 行 `const VERSION = '0.9.4';`。
- **設定檢視與自動翻譯判定**：
  - `DEFAULT_WEBPAGE` 加入 `autoTranslateSites: []`；`webSettingsView()` 與 `settingsCacheFrom()` 納入 `autoTranslateSites`（只保留乾淨字串陣列），並標記伺服器是否回傳此欄位以便面板與舊伺服器優雅相容。
  - `autoCheck()`：原本僅檢查 `w.autoTranslate`；改為 `w.autoTranslate || siteDisabled(location.hostname, w.autoTranslateSites)` 時皆觸發 `samplePage()`（仍受 `general.disabledSites` 與既有語言門檻節制）。
  - `start()`：`trigger === 'auto'` 的即時設定覆核改為 `liveView.webpage.autoTranslate || siteDisabled(location.hostname, liveView.webpage.autoTranslateSites)`。
- **新增純函式（掛載於 `EXPORT` 供純函式單元測試）**：
  - `ballPanelPos(ballRect, side, viewW, viewH, panelW, panelH)`：計算面板 `fixed` 座標——球在右側時面板展開於球左方、球在左側時展開於球右方，並夾在視窗可視範圍內（保留邊距，避免超出上下左右邊界）。
  - `siteToggleMatch(host, list)` / `applySiteToggle(host, list, enabled)`：用 `siteHostOf(host)` 計算目前站台是否命中 `autoTranslateSites`，並區分「精準命中（可直接開關）」與「由上層網域規則（例如 `wikipedia.org` 命中 `en.wikipedia.org`）涵蓋」：關閉時只移除與該 host 完全相符的項目，若仍有上層網域規則涵蓋則不靜默刪除上層規則，並在面板狀態列提示使用者至設定頁調整。
  - `buildQuickSettingsPatch(change)`：將面板 4 種操作轉成 `PATCH /api/settings/quick` 的最小 JSON payload，並定義 `QUICK_SETTINGS_PATH = '/api/settings/quick'`。

### 5. 油猴腳本實作懸浮球小面板（H1–H6）
- **架構與 DOM 隔離（H5）**：
  - 面板掛載於現有 `ballHost`（`id="imt-lite-ball"`）的 **同一個 closed shadow root** 內（比照 `startSelection()` 共用單一 closed shadow root 的作法）。此設計同時帶來四個好處：
    1. 不增加 `attachShadow({ mode: 'closed' })` 數量，維持 `test/userscript-static.test.js` 的 `mode: 'closed'` 精準次數守衛（4 次）不被削弱。
    2. `skipOf()` / `isOwnNode()`（`startWebpage`）與 `startSelection` / `startInput` / `startWrite` 已天然排除 `ballHost`。
    3. `applyFullscreen()` 隱藏 `ballHost`（`display: none !important`）時，於全螢幕或站內播放器開啟（`sitePlayerOpen`）會連同面板一起隱藏，並主動呼叫 `closePanel()`。
    4. 面板點擊不會誤判為「點面板外面」。
  - 所有節點以 `document.createElement()` 建立、文字一律用 `textContent`（零 `innerHTML`）、面板根節點套用 `all: initial`、三語文字（`zh-TW` / `en` / `ja`）收進現有 `MESSAGES`（盡量重用現有 `wrtLang*`、`webShowOriginal`、`menuOpenSettings`、`notPaired`、`serverDown`、`badToken` 等鍵以壓低位元組數），並跟隨 `theme`（`light`/`dark`/`auto`）切換樣式。
- **面板內容（H1a–f）**：
  - `(a)` 目標語言 `<select>`：選項與 `config.TARGET_LANGS`／設定頁一致（`zh-TW`、`zh-CN`、`en`、`ja`、`ko`），標籤依 `uiLang` 顯示。
  - `(b)` 顯示方式兩段切換（`role="group"` + `aria-pressed`）：雙語（`dual`）／只顯示譯文（`translation`）。
  - `(c)` 翻譯範圍兩段切換（`role="group"` + `aria-pressed`）：只翻主要內容（`main`）／連選單與頁尾一起（`all`）。若全域設定目前是設定頁才能選的 `main-and-sidebar`，兩顆按鈕皆維持未選中（`aria-pressed="false"`），不擅自覆寫，直到使用者明確點選其中之一。
  - `(d)` 主要按鈕：閒置（`state === 'off'`）時顯示「翻譯這一頁（Alt+A）」，點後呼叫 `toggle('ball')` 並關閉面板（或維持面板可看狀態，建議觸發翻譯後關閉面板以免遮擋閱讀）；翻譯中／已翻譯（`state !== 'off'`）時顯示「顯示原文」，點後呼叫 `toggle('ball')` 還原並關閉面板。若處於 10 萬字上限暫停（`pausedNotified`），於主要按鈕旁／上方顯示既有「繼續翻譯」動作按鈕以呼叫 `resumeBudget()`，確保原有流程不遺失。
  - `(e)` 「這個網站總是翻譯」開關（`role="switch"` + `aria-checked`）：對應 `webpage.autoTranslateSites`。若目前站台位於 `general.disabledSites`，提示並維持不可誤以為會自動翻。
  - `(f)` 「開啟設定頁」按鈕／連結：呼叫既有 `openSettings()`（已實作以 `GM_openInTab` 開啟 `${origin}/settings`）。
- **開啟／關閉／拖曳／焦點（H2、H3、H5）**：
  - `onBallClick(e)`：維持 `if (!e || e.isTrusted !== true) return;` 與 `if (suppressClick) { suppressClick = false; return; }`，行為從 `toggle('ball')` 改為 `panelOpen ? closePanel() : openPanel()`。
  - 關閉面板三管道：再點一次球、按 `Esc`（於 `window` capture `keydown` 監聽，僅在 `panelOpen` 且 `e.key === 'Escape'` 時關閉並 `preventDefault()`）、點面板外面（`window` capture `pointerdown` 檢查 `e.composedPath()` 不含 `ballHost`）。
  - 面板開著時拖曳懸浮球：`onBallMove` 超過拖曳門檻時同步更新面板座標（或保持跟隨球位置），`onBallUp` 照舊設 `suppressClick = true`，放開不會觸發點擊關閉或誤翻。視窗 `resize` 時若面板開著則重算位置。
  - 不搶焦點：面板開啟與操作全程不呼叫 `.focus()`；在面板容器與按鈕／開關的 `pointerdown`（與 `mousedown`）呼叫 `e.preventDefault()`，但對 `<select>` 放行以便原生下拉選單正常展開，避免打斷網頁輸入框焦點。
  - `Alt+A`（H3）：`onKeyDown` 處理 `Alt+A` 完全照舊呼叫 `toggle('key')`，不經過面板；若面板正開著時按 `Alt+A`，同步刷新面板主要按鈕文字即可。
- **設定寫回與已翻譯頁面的即時套用規則（H4）**：
  - 所有控制項事件處理器皆強制驗證 `if (!e || e.isTrusted !== true) return;`，且只透過 `webRequest('PATCH', QUICK_SETTINGS_PATH, body, opts)`（搭配 `noProto()`、`anonymous: true`、寄出當下才讀 `readCredential()`）送出；絕不掛載任何全域函式或監聽 `postMessage`／自訂事件。
  - 寫入防重入與失敗回滾：以序號（`saveSeq`）處理連點，成功後以伺服器回傳的 `settings` 更新 `liveView` 與 `GM_setValue('settings.cache', ...)`；失敗（網路斷線、`401`/`403`、`404`/`405`、`400`）時還原 UI 到寫入前狀態，於面板狀態列顯示對應既有訊息（`serverDown`、`badToken`、`notPaired` 或新鍵 `webSaveFailed` / `webServerOutdated`）。
  - **改完設定後，目前頁面已翻譯（`state !== 'off'`）時的明確行為**：
    1. **顯示方式（`displayMode`）**：立刻套用，**不重翻、零翻譯請求**。新增 `reapplyDisplayMode()`，遍歷目前所有已譯節點（沿用 `applyTranslation()` 邏輯）：先移除 `.imt-lite-src-hidden`、`data-imt-tr-only`、`.imt-lite-part-hidden` 與行內字級複製以回復雙語，再依新值若為 `'translation'` 套回譯文隱藏樣式（含獨立 `<button>` 的 `canHidePart()` 判斷）。
    2. **目標語言（`targetLang`）**：儲存成功後若 `state !== 'off'`，呼叫 `restartForSettings()` → 執行 `restore('retranslate')`（保留 `memo`，因 `memoKey` 已含 `${view().targetLang}\u0000${text}`；且**不**清除 `web.activeSites`）→ 立刻呼叫 `begin('ball')` 以新語言重翻。若 `state === 'off'`，僅儲存不翻譯。
    3. **翻譯範圍（`webpage.scope`）**：儲存成功後若 `state !== 'off'`，呼叫 `restartForSettings()` → `restore('retranslate')` → `begin('ball')`。原本已譯的段落會直接命中 `memo` 瞬間貼回，新增納入的選單／頁尾才送翻譯；由 `all` 切回 `main` 則移除選單／頁尾譯文且零翻譯請求。若 `state === 'off'`，僅儲存不翻譯。
    4. **這個網站總是翻譯（`webpage.autoTranslateSites`）**：僅儲存並更新快取，**不**自動開始翻譯未翻譯的頁面，也**不**自動還原已翻譯的頁面（避免使用者誤以為會立刻觸發請求或弄掉剛翻好的內容；於下次造訪生效）。
- **離線／未配對／讀不到設定的降級處理（H6）**：
  - 點球開面板時**先以本地快取 `view()`（`liveView || cacheView`）同步渲染並立即開啟**，絕不因等待網路而卡住。
  - 開啟後在背景非同步嘗試刷新設定（沿用 `fetchSettings()`）：
    - 未配對：狀態列顯示既有 `notPaired` 訊息（含前往設定頁提示）；控制項變更時直接提示 `notPaired` 並回滾，不發網路請求。
    - 伺服器未開／連線失敗／401／403：狀態列顯示既有 `serverDown` 或 `badToken` 訊息；面板依然可開可關、主要按鈕照既有 `toggle('ball')` 流程處理（觸發既有錯誤通知）、「開啟設定頁」連結照常可用。

### 6. 腳本體積預算控管（上限 `524,288` 位元組）
- 現況估算：`imt-lite/userscript/translate.user.js` 目前為 10,340 行，依每 800 行約 35–48 KB 推估目前大小約 **455–485 KB**（確切位元組數 `(未驗證)`，實作前先以 `stat`/Node 確認）。
- 新增大小估算（目標壓在 **13–17 KB** 內）：
  - 純函式與常數（`ballPanelPos`、`siteToggleMatch`、`applySiteToggle`、`buildQuickSettingsPatch`、`autoTranslateSites` 檢視支援）：約 `2.5–3.5 KB`
  - `MESSAGES` 三語新增鍵（盡量重用現有語言名、動作與錯誤鍵）：約 `2.0–2.5 KB`
  - `BALL_CSS` 小面板樣式（亮／暗色主題、無冗餘重複宣告）：約 `2.5–3.0 KB`
  - 面板 DOM 建構、事件、狀態同步、`saveQuickSettings`、`reapplyDisplayMode`、`restartForSettings`：約 `6.0–8.0 KB`
- 合併後預估總大小約 **470–502 KB**，距離 `524,288` 位元組（`server.js` 的 `USERSCRIPT_MAX_BYTES` 與腳本內的 `LOADER_MAX_CODE_BYTES`）仍有約 `22–54 KB` 餘裕。
- 於 `test/userscript-static.test.js` 加入 `Buffer.byteLength(SOURCE, 'utf8') <= us.LOADER_MAX_CODE_BYTES` 守衛，實作完成當下即強制驗證不超標。

### 7. 靜態守衛與既有測試調整清單
- `imt-lite/test/userscript-static.test.js` 會碰到的既有守衛：
  - `VERSION === '0.9.3'`、版本號恰好出現 2 次、`0.9.[012]` 不可出現 → 更新為 `0.9.4` 與 `0.9.[0123]`。
  - 標頭逐行精準比對（第 4 行為 `@version`，其餘 14 行完全凍結）→ 僅更新 `@version` 預期，其餘不動以防破壞載入器自動更新。
  - `attachShadow({ mode: 'closed' })` 恰好 4 次 → 因小面板共用 `ballHost` shadow root，**維持 4 次不改**。
  - 禁止 `innerHTML` / `outerHTML` / `insertAdjacentHTML` / `eval` / `unsafeWindow` 寫入 / `GM_xmlhttpRequest` 必帶 `anonymous: true` / `headers` 用 `noProto()` → 面板全數遵循，不放寬守衛。
  - 新增守衛：總位元組數 `<= 524,288`；腳本內不得出現 `PUT` `/api/settings`；`QUICK_SETTINGS_PATH` 僅用於快速設定請求；`startWebpage` 區段不呼叫 `.focus()`；面板相關事件監聽均檢查 `isTrusted`。
- `imt-lite/test/userscript-webpage-browser.test.js` 需調整的既有測試：
  - `trigger()` helper 目前在 `via === 'ball'` 時只點 `.ball`；既有約 18–21 個測試以 `click(env)` 直接啟動翻譯、還原或 `resumeBudget`（涵蓋基本翻譯、還原、失敗錯誤、快取、動態節點、連續翻譯、10 萬字上限恢復、字級複製等）。
  - 調整方式：將「透過懸浮球翻譯／還原」的既有 helper 改為「點球開面板 → 點面板主要按鈕」（或驗證 `Alt+A` 路徑），同時保留專門測試「點球只開面板不直接翻譯」的新斷言；`resumeBudget` 測試改點面板內「繼續翻譯」按鈕。

## 測試方式

### 自動化測試（執行 `node --test test/*.test.js`）

1. **`imt-lite/test/config.test.js`**
   - `defaultConfig().webpage.autoTranslateSites` 為 `[]`，舊版設定檔缺少此鍵時 `loadOrCreateConfig()` 補為 `[]`。
   - `validatePatch({ webpage: { autoTranslateSites: ['example.com', ' example.com ', 'sub.site.jp'] } })` 通過並正規化／去重；非法型別、空字串、`> 256` 字元、`> 500` 筆皆報錯。

2. **`imt-lite/test/security-and-api.test.js`**
   - `PATCH /api/settings/quick` 授權：缺 `X-Token`、錯誤 `X-Token` 回 `401`；即使帶 `Origin` + `Sec-Fetch-Site: same-origin` 但缺 `X-Token` 仍回 `401`（無同源豁免）。
   - 非法 `Host` 回 `403`；非 `application/json` 回 `415`；非法 JSON 或空物件回 `400`。
   - 白名單封鎖：送入 `port`、`models`、`timeouts`、`userscriptAutoUpdate`、`disabledSites`、`token`、`webpage.thinking` 等任一非白名單鍵皆回 `400 INVALID_SETTINGS` 且設定檔不被改動。
   - 合法更新：`targetLang`、`displayMode`、`scope`、`autoTranslateSite: { host, enabled: true/false }` 各別與組合更新皆持久化至 `config.json`，回傳 `200` 且回應體不含 `token`。
   - 併發／原子性：兩個並行 `autoTranslateSite` 新增不同網域，結果保留兩筆不互相覆蓋；超過 `500` 筆或空白 host 回 `400`。

3. **`imt-lite/test/userscript-static.test.js`**
   - 版本號為 `0.9.4`，標頭除 `@version` 外與既有完全一致。
   - `Buffer.byteLength(SOURCE, 'utf8') <= 524288`。
   - `mode: 'closed'` 維持 4 次；零 `innerHTML`；腳本不呼叫 `PUT /api/settings`；面板操作僅使用 `QUICK_SETTINGS_PATH`、`noProto()`、`isTrusted === true`；`startWebpage` 不呼叫 `.focus()`。

4. **`imt-lite/test/userscript-webpage-pure.test.js`**
   - `webSettingsView()` 與 `settingsCacheFrom()` 正確保留與清理 `autoTranslateSites`。
   - `ballPanelPos()` 在球靠右、靠左、貼近頂部、貼近底部、窄視窗下皆不超出視窗邊界。
   - `siteToggleMatch()` 與 `applySiteToggle()` 處理一般網域、大小寫、重複項、以及上層網域規則涵蓋情境。
   - `buildQuickSettingsPatch()` 僅產出允許的 4 個鍵。

5. **`imt-lite/test/userscript-webpage-browser.test.js`**
   - **H1 點球開面板不翻譯**：點 `.ball` 後面板顯示，不發 `/translate/webpage`，面板含目標語言（5 語選項與設定頁一致）、顯示方式 2 鈕、翻譯範圍 2 鈕、主要按鈕「翻譯這一頁（Alt+A）」、本網站總是翻譯開關、開啟設定頁連結；按主要按鈕才發翻譯請求，翻譯中／翻完按鈕切換為「顯示原文」，按「顯示原文」還原。
   - **H2 關閉與拖曳**：再點一次球關閉、按 `Esc` 關閉、點面板外面關閉；拖曳球時不誤開面板；面板開著時拖曳球不算點擊（不關閉且不觸發翻譯）。
   - **H3 `Alt+A` 照舊**：不開面板直接翻譯、再按 `Alt+A` 直接還原。
   - **H4 寫回設定、安全與即時套用**：
     - 改 `targetLang` / `displayMode` / `scope` / `autoTranslateSite` 送出 `PATCH /api/settings/quick` 且帶 `X-Token`；偽造 `isTrusted: false` 的點擊／變更事件完全忽略不發請求。
     - 頁面已翻譯時切換 `displayMode`（`dual` ↔ `translation`）：立刻切換 DOM 顯示，零新增翻譯請求。
     - 頁面已翻譯時改 `targetLang`：寫入成功後還原並以新語言重翻；改回原語言命中 `memo`。
     - 頁面已翻譯時改 `scope`（`main` ↔ `all`）：寫入成功後重掃，舊段落命中 `memo`，新增選單／頁尾才送翻譯；切回 `main` 移除選單／頁尾譯文且零翻譯請求。
     - 頁面未翻譯時改上述四項：皆只存設定，不自動開始翻譯。
     - 切換「這個網站總是翻譯」為開後，於新頁面載入能觸發自動翻譯；寫入失敗（500/斷線/401/404）時 UI 回滾並顯示錯誤訊息。
   - **H5 隔離、三語、全螢幕與焦點**：
     - 面板位於 `ballHost` closed shadow root、三語（`zh-TW`/`en`/`ja`）文字正確。
     - 進入全螢幕或站內播放器（`sitePlayerOpen`）時連球與面板一起隱藏並關閉。
     - 頁面 `<input>` 有焦點時點擊面板按鈕／開關不搶走焦點。
   - **H6 異常降級**：未配對、伺服器未開、`GET /api/settings` 401/403/逾時時，點球仍立刻開啟面板並顯示對應錯誤提示，主要按鈕與設定頁連結不卡死。

6. **`imt-lite/test/settings-i18n.test.js`**
   - 既有全鍵檢查通過（三語皆含 `field.webpage.autoTranslateSites` 與 `detail.webpage.autoTranslateSites*`，無多餘未用鍵）。
   - 新增 `webpageAutoSiteList` 元件新增／刪除／重複提示／舊伺服器降級測試，且既有 `renderSites()` 順序斷言維持通過。

### 實機驗收步驟

啟動本機伺服器並安裝／更新至 `v0.9.4` 腳本後，依序在三類網站實測：

1. **英文維基百科（長文、多側欄與導覽列，例如 `en.wikipedia.org` 任一條目）**
   - 點懸浮球：只在球旁開小面板，頁面不開始翻譯。
   - 點面板「翻譯這一頁（Alt+A）」：開始翻譯；再點球看面板，主要按鈕已變為「顯示原文」。
   - 在已翻譯狀態切換「只顯示譯文」↔「雙語」：原文立刻隱藏／恢復，無重新翻譯等待。
   - 切換翻譯範圍「只翻主要內容」↔「連選單與頁尾一起」：導覽列與頁尾即時補翻或還原，主文段落秒出不重跑。
   - 切換目標語言（例如繁中 → 日文）：自動重翻為日文。
   - 關閉測試：再點球、按 `Esc`、點文章空白處皆能關面板；拖曳球移動不誤開，面板開著時拖曳球不算點擊。
   - `Alt+A` 測試：不開面板直接還原，再按 `Alt+A` 直接翻譯。
2. **日文新聞站（例如 NHK News Web `www3.nhk.or.jp/news/`）**
   - 點球開啟「這個網站總是翻譯」→ 確認當下不自動翻譯也不影響其他操作 → 重新整理或開啟同站另一篇新聞，確認自動開始整頁翻譯。
   - 關閉「這個網站總是翻譯」→ 到設定頁（點面板「開啟設定頁」）確認「總是自動翻譯的網站」清單已同步更新。
   - 測試頁面搜尋輸入框聚焦時，操作面板按鈕／開關不中斷輸入焦點；若頁面有影片全螢幕，進全螢幕時球與面板一同隱藏。
3. **商店類網站（動態區塊、多按鈕與表單，例如 Capcom Store 或 Amazon 商品頁）**
   - 點球開面板確認版面不被網站 CSS 污染、按鈕與選單定位不超出視窗；開啟「只顯示譯文」確認商品按鈕與價格區塊不崩壞。
   - 關閉本機伺服器後點懸浮球：確認面板仍立即打開並顯示連線錯誤提示，按主要按鈕照常顯示錯誤、不卡死；重啟伺服器後恢復正常。

## 不做什麼

- 不做側邊欄或固定停靠抽屜。
- 不做「只影響這一頁」的暫時設定（所有面板變更一律直寫全域設定）。
- 不在面板內加入模型選擇（Opus / Sonnet / Haiku）、思考模式開關、快捷鍵設定或其他翻譯服務切換。
- 不在面板內露出 `webpage.scope` 的第三選項 `main-and-sidebar`（維持兩段式切換，細部設定留在設定頁）。
- 不修改油猴腳本標頭除 `@version` 以外的任何一行（不新增 `@grant`、`@connect`、`@match` 等）。
- 不重構既有的 `startWebpage` 翻譯排程、反白翻譯、輸入框翻譯或寫作輔助模組。

## 風險與未知

- **腳本確切位元組數 `(未驗證)`**：因本次規劃為唯讀模式未執行指令量測，`translate.user.js` 現況約 455–485 KB 係由分段讀取估算；若實際已接近 500 KB，實作時須優先精簡 `BALL_CSS` 與重用既有 `MESSAGES` 鍵，避免逼近 `524,288` 位元組硬上限。
- **其他未讀取測試檔對 `defaultConfig().webpage` 或 `VERSION` 的耦合 `(未驗證)`**：已完整檢視 6 個主要測試檔與 4 個瀏覽器測試檔開頭，但未能列舉 `imt-lite/test/` 目錄全部檔案；實作第一步需跑一次 `node --test test/*.test.js` 確認是否有其他測試檔對 `webpage` 物件鍵集合或版本字串做精準斷言。
- **`<select>` 在 closed shadow root 內的焦點與瀏覽器行為差異**：在面板點擊 `<select>` 展開原生選單時，瀏覽器必然會讓 `<select>` 取得焦點（不可對 `<select>` 呼叫 `preventDefault()` 否則無法開啟下拉）；此為原生控制項限制，計畫僅保證點面板非 `<select>` 控制項不搶網頁輸入框焦點，實機驗收須在 Chromium / Edge 與 Firefox（若有使用）確認 `<select>` 與「點面板外面關閉」的 `pointerdown` 不互相干擾。
- **既有 `settings.html` 頁籤同步**：使用者從面板改完設定後，若剛好另開著舊的設定頁分頁，該分頁不會自動推送刷新，須手動重整或切頁才會看到新值（屬本機單頁現有限制，不額外引入輪詢或 WebSocket）。
- **上層網域規則與單站開關衝突**：若使用者先前在設定頁手動加入 `wikipedia.org`，在 `en.wikipedia.org` 開面板時開關會顯示已啟用；直接關閉時不應誤刪上層規則 `wikipedia.org`，須靠狀態列訊息清楚告知至設定頁修改，避免使用者困惑。

## Claude 修訂（優先於上文；上文與本節不一致處以本節為準）

草案由 Antigravity 產出；Claude 對照程式碼後修訂如下，其餘照草案。

1. **量到的數字**：腳本目前 460,710 位元組（0.9.3），上限 524,288；這一批目標新增不超過 18 KB。之後還有「反白翻譯邊翻邊顯示」要加，所以面板文字盡量重用既有的訊息鍵、樣式不重複宣告。
2. **跑測試的指令**：一律 `cd imt-lite && npm test`（Windows 上用 `cmd //c "npm test"`）；不要直接跑 `node --test test/*.test.js`。
3. **分兩批、同一個分支、最後一起併回 main**：
   - 第 1 批（伺服器與設定頁）：`config.js` 的 `webpage.autoTranslateSites`、`server.js` 的 `PATCH /api/settings/quick`、`settings.html` 的清單與三語、對應測試。這一批不改腳本。
   - 第 2 批（腳本 0.9.4）：面板與其餘腳本改動、對應測試。
   - 兩批各自測試全過、各自送審、各自 commit 在分支上；第 2 批過了才併回 main（main 一動，瀏覽器就會拿到新腳本，所以伺服器端要同時到位並重啟）。
4. **簡化的地方（少寫就少出錯、也省位元組）**：
   - 面板開著時開始拖曳球 → 直接關面板（不做「面板跟著球移動」）。視窗大小改變時重算一次位置。
   - 按主要按鈕（翻譯這一頁／顯示原文／繼續翻譯）之後一律關面板。
   - 舊伺服器回 404／405 不另外做「伺服器太舊」的訊息，和其他寫入失敗共用一則「沒有存成功」的訊息（伺服器與腳本是一起上線的）。
   - 「這個網站總是翻譯」：目前網站只被上層網域的規則涵蓋時，開關顯示為開、按了不改任何東西，只顯示「請到設定頁調整」。
5. **Esc 與點外面**：Esc 只在面板開著時處理，做法比照腳本裡反白浮層現有的 Esc 處理（攔不攔預設行為、要不要停止傳遞都照它，不另立一套）。點到腳本自己的其他浮層（反白浮層、寫作面板、輸入框提示）也算「點外面」，照樣關。
6. **改語言是全域的**：面板裡的「翻成哪種語言」寫的是 `general.targetLang`，字幕、反白翻譯也會跟著變（使用者已決定面板直接改全域設定）。面板上這一項的標籤照設定頁的用字，不另外加警語。
7. **面板文字與球的說明**：球的 `title`／`aria-label` 若現在寫的是「點一下翻譯」，改成對應新行為的文字（三語）；有靜態測試守著的話一起更新。
8. **安全上再加兩條**：
   - `PATCH /api/settings/quick` 的請求大小沿用現有設定 API 的上限；`autoTranslateSite.host` 只收腳本用 `location.hostname` 算出來的主機名稱格式（小寫、不含協定、路徑、埠、空白），不合格回 400。
   - 腳本送出的 `host` 一律由腳本自己從 `location.hostname` 取，不從面板的任何可編輯欄位取。
9. **實機驗收會改到使用者的全域設定**：驗之前先記下 `general.targetLang`、`general.displayMode`、`webpage.scope`、`webpage.autoTranslateSites` 四個值，驗完改回並在回報裡說明。

### 結案清單（封）

H1–H6 上線；兩批的自動測試全過、Codex 審過；實機驗：維基百科、NHK、CAPCOM 商店（點球只開面板不翻、按面板按鈕才翻、顯示方式立刻切換、範圍與語言會重翻、拖曳不誤開、Esc／點外面／再點球關閉、Alt+A 照舊、「這個網站總是翻譯」下次進站生效、伺服器關著時面板照樣打得開）；Prime Video 上球在播放器開著時照舊隱藏。

## 審查後修訂（Codex 審計畫之後；**實作以本節為準**。本節沒提到的細節才看「Claude 修訂」，再沒有才看草案；草案裡的函式名稱、簽名、行號都要先對照實際程式碼）

### A. 伺服器與設定頁（第 1 批，不改腳本）

1. **設定鍵** `webpage.autoTranslateSites`（預設 `[]`），驗證沿用現有網站清單的規則。
2. **設定儲存要能「在排隊裡讀了再改」**：現有 `createConfigStore().update(patch)` 只收物件。新增一個方法（名稱實作時定，例如 `mutate(fn)`）：`fn(目前設定)` 回傳要套用的 patch，整個「讀 → 算 → 驗證 → 寫檔」在現有的序列佇列裡跑完；`fn` 丟錯或驗證不過 → 整筆不落盤。原本的 `update(patch)` 介面不變。
3. **窄權限端點** `PATCH /api/settings/quick`：只認 `X-Token`（沒有同源豁免）、先過既有的 Host 檢查、要 JSON、大小沿用設定 API 的上限。只收四個鍵，出現其他鍵整筆 400、不落盤：
   - `targetLang`、`displayMode`、`scope`：對應 `general.targetLang`、`general.displayMode`、`webpage.scope`，值的檢查沿用 `validatePatch`。
   - `autoTranslateSite: { host, enabled }`：`host` 必須是主機名稱的樣子（小寫、沒有協定／路徑／埠／空白，長度 ≤ 256），不合格 400。用第 2 點的方法做單項新增／移除。
   - 回應：`{ ok: true, settings }`，`settings` 不含通行碼。
4. **網站規則的格式只有一套**：在 `config.js` 放一個「把清單項目正規化成主機名稱」的小函式（去空白、轉小寫、去掉協定／路徑／埠），行為要和腳本的 `siteHostOf()` 一致（測試用同一組例子兩邊各跑一次）。
   - 新增：清單裡已有「正規化後相同」的項目就不重複加；滿 500 筆回 400。
   - 移除：把所有「正規化後等於這個主機」的項目都拿掉（設定頁手動加的網址形式也拿得掉）；上層網域的規則不動。
   - 比對規則沿用現有網站清單那一套（上層網域的規則會涵蓋子網域）——在 `example.com` 開了開關，`shop.example.com` 也會自動翻，這是刻意的，和設定頁其他網站清單一致。
5. **設定頁**：
   - 三語的欄位名稱與驗證訊息（守衛要求每個設定鍵都有）。
   - 「基本設定」的網頁翻譯那一組加一個「總是自動翻譯的網站」清單（沿用現有清單元件）。**這個清單在新增或刪除之前，先重新向伺服器讀一次最新設定再算新清單**——避免設定頁開著很久、面板後來加的網站被它整組蓋掉。舊伺服器沒有這個鍵時整塊不顯示。
   - 懸浮球分頁的說明文字改成「點一下開小面板」（三語）。
6. **第 1 批的測試**：
   - `config.test.js`：預設值、舊設定檔補值、驗證、去重、正規化函式的例子。
   - 儲存的新方法：兩筆同時新增不同網站 → 兩筆都在；`fn` 丟錯或混了無效欄位 → 檔案內容不變；原本的 `update` 行為不變。
   - `security-and-api.test.js`：沒帶／帶錯通行碼 401（帶同源標頭也一樣）、Host 不對 403、不是 JSON 415、空物件與白名單外的鍵 400 且不落盤、四個鍵各自與混合更新成功且回應沒有通行碼、`host` 格式不對 400、移除網址形式的項目、滿 500 筆。
   - `settings-i18n.test.js`：三語鍵齊全、新清單的新增／刪除／重複、「先重讀再寫」（模擬設定頁載入後伺服器端多了一筆，再從設定頁加一筆 → 送出的清單兩筆都在）、舊伺服器不顯示、既有的清單順序斷言照舊通過。

### B. 腳本 0.9.4（第 2 批）

1. **面板放哪**：放在懸浮球現有的那個 closed shadow root 裡（不新增 shadow root）。文字一律 `textContent`、樣式 `all: initial`、三語、跟著深淺色。面板的寬高用可視區限制（太矮太窄時面板內部可捲動），再依限制後的尺寸定位在球的另一側，整塊留在畫面內。
2. **點球**（只認使用者親手點、拖曳後那一下不算）：開／關面板，不再直接翻譯。Alt+A 完全照舊。
3. **面板內容**：目標語言（下拉，選項與設定頁一致）、顯示方式（雙語／只顯示譯文）、翻譯範圍（只翻主要內容／連選單與頁尾一起；全域值是第三種時兩顆都不亮）、主要按鈕、「這個網站總是翻譯」開關、開啟設定頁。
4. **主要按鈕**（按了之後一律關面板）：
   - 沒在翻：「翻譯這一頁（Alt+A）」→ 和現在點球開始翻譯走同一條路。
   - 在翻或翻完：「顯示原文」→ **走明確的還原**，不可以經過會在「達到用量上限暫停」時變成繼續翻譯的那條路（現有的 `toggle()` 在暫停時會繼續翻，所以這顆按鈕不能直接呼叫它）。
   - 暫停中另外多一顆「繼續翻譯」→ 呼叫現有的繼續流程。
   - Alt+A 在暫停時的既有行為不變。
5. **關面板**：再點球、Esc（只在面板開著時處理，做法比照反白浮層現有的 Esc）、點面板外面（腳本自己的其他浮層也算外面）、開始拖曳球、全螢幕或站內播放器打開。視窗大小改變時重算位置。
6. **不搶焦點**：面板的按鈕與開關在滑鼠按下時不讓焦點離開網頁原本的輸入框；下拉選單是原生控制項，點它會拿到焦點，這是唯一的例外。全程不呼叫 `focus()`。
7. **寫回設定**（只認使用者親手的操作；只走 `PATCH /api/settings/quick`；`host` 只從 `location.hostname` 取；請求照現有 `webRequest` 的實際簽名寫，帶明確的逾時與回呼）：
   - **一次只送一筆**：送出後到結果回來之前，面板的設定控制項都停用（主要按鈕、關閉、開設定頁不受影響）。
   - **成功**：用回應裡的設定更新記憶體裡的設定與設定快照——快照沿用現有的寫法（`SETTINGS_CACHE_KEY` 與 `settingsCacheFrom()`），不要另起一個鍵；頁面啟動時判斷「要不要自動翻譯」讀的就是這份快照。
   - **明確失敗**（400／401／403／404／405／連不上）：控制項回到送出前的樣子，面板裡顯示一則訊息（沒配對、連不上、通行碼不對沿用既有訊息；其餘共用一則「沒有存成功」）。
   - **結果不明**（逾時）：不直接回滾，重新讀一次伺服器的設定，照讀到的畫。
   - 開面板時在背景讀的那一次設定，如果回來時已經有比它晚送出的寫入成功了，就丟掉不用。
   - 沒配對時：控制項一按就顯示「還沒配對」，不送請求。
8. **改完之後這一頁怎麼變**：
   - 顯示方式：這一頁有譯文時立刻切換，不重翻、不送翻譯請求（含按鈕段落那種「只藏帶字的子元素」的情況）。
   - 目標語言、翻譯範圍：這一頁在翻或翻完時，還原後用**原本那次啟動的方式**重新開始（原本是自動啟動的就照自動的語義，原本是手動的照手動的），**不新增也不延長「同網站換頁接著翻」的期限**。已經翻過、仍在範圍內的段落直接用記住的譯文；還沒翻完的段落照常送。這一頁沒在翻時只存設定。
   - 這個網站總是翻譯：只存，這一頁不動；下次進這個網站時生效。
9. **「這個網站總是翻譯」開關顯示什麼**：
   - 全域的「總是自動翻譯」開著：顯示為開、不能按，旁邊一行「所有網站都會自動翻譯，請到設定頁調整」。
   - 這個網站只被上層網域的規則涵蓋：顯示為開，按了不送請求，顯示「請到設定頁調整」。
   - 這個網站在「不翻譯的網站」清單裡：顯示一行說明（自動翻譯不會生效）。
   - 其餘：照清單裡有沒有這個主機。
   - 腳本只判斷狀態、送出單項操作；清單怎麼改由伺服器決定（腳本裡不放改清單的函式）。
10. **自動翻譯的判斷**：頁面啟動與自動啟動前的複查，都改成「全域開關開著，或這個網站在清單裡」；仍受「不翻譯的網站」與既有語言門檻限制。
11. **開設定頁**：沿用 Tampermonkey 選單「開啟設定頁」現有的做法（含沒配對時用預設位址）；不用標頭沒有授權的 API。
12. **伺服器沒開、沒配對、設定讀不到**：面板照樣立刻打開（先用手上的快照畫），顯示對應的既有訊息；主要按鈕照現有流程（會出現現有的錯誤提示）；不會卡住。
13. **球本身的提示文字**若寫的是「點一下翻譯」，三語一起改。

### C. 第 2 批的測試（取代草案與 Claude 修訂裡的測試清單）

- 靜態：版本 0.9.4、標頭其餘不變、closed shadow root 數量不變、腳本大小不超過上限；不新增「整個網頁翻譯區段不可呼叫 focus()」這類過嚴的守衛（改用行為測試）。
- 純函式：設定檢視與快照帶 `autoTranslateSites`；面板定位（球在左／右、貼頂／貼底、可視區比面板小時尺寸被限制且仍在畫面內）；開關狀態的五種情況（第 9 點）。
- 瀏覽器（假 DOM）：
  1. 點球只開面板、沒有翻譯請求；按主要按鈕才翻；重新開面板後按鈕變「顯示原文」；按了還原。
  2. 再點球、Esc、點外面、開始拖曳都會關；拖曳後不會誤開；全螢幕與播放器打開時球與面板一起藏。
  3. Alt+A 不經過面板，翻譯與還原照舊。
  4. 暫停時：面板的「顯示原文」是還原、「繼續翻譯」是繼續；Alt+A 的行為和改之前一樣。
  5. 四種設定各自送出正確的請求（帶通行碼、只有那一個鍵）；不是使用者親手的事件不送。
  6. 送出後到回應前控制項停用；回應晚到的舊背景讀取不會蓋掉新設定。
  7. 成功後快照（`SETTINGS_CACHE_KEY`）更新；**用新建的腳本實例**驗證：開了開關 → 下一次載入會自動翻；關了 → 不會。
  8. 明確失敗回到原狀並顯示訊息；逾時會重讀設定並照讀到的畫。
  9. 已翻譯時切顯示方式：畫面立刻變、沒有翻譯請求（一般段落與按鈕段落各一）。
  10. 已翻譯時改語言／範圍：重新開始；原本是自動啟動的那一頁，改完後「同網站換頁接著翻」的記錄沒有被新增或延長；翻譯進行到一半時改也不會出錯。
  11. 開關的五種顯示狀態。
  12. 沒配對／伺服器沒開：面板照開、訊息正確、主要按鈕不卡。
  13. 焦點：網頁輸入框有焦點時按面板的按鈕與開關，焦點還在輸入框。
- 既有「點球就翻譯／還原」的測試：把輔助函式改成「點球 → 按面板的主要按鈕」，斷言的內容不變；與球無關的既有斷言不可改。

### D. 實機驗收（取代上文的實機步驟）

事前：記下 `general.targetLang`、`general.displayMode`、`webpage.scope`、`webpage.autoTranslate`、`webpage.autoTranslateSites` 與「同網站換頁接著翻」的設定；驗完全部改回、在回報裡說明。

1. 英文維基百科：點球只開面板 → 按「翻譯這一頁」才翻 → 再開面板按鈕是「顯示原文」；切顯示方式立刻變；切翻譯範圍會重新開始、選單頁尾出現或消失；Esc／點外面／再點球／拖曳都會關；拖曳不誤開；Alt+A 照舊。
2. 日文新聞站（目標語言是繁體中文的狀態下、全域自動翻譯關著）：開「這個網站總是翻譯」→ 這一頁不動 → 重新整理後自動翻；關掉 → 重新整理後不翻；設定頁的清單同步。
3. 商店類網站：面板不被網站樣式影響、不超出畫面；縮小視窗高度時面板內可捲動、每個控制項都按得到。
4. Prime Video：播放器開著時球照舊隱藏；字幕照舊。
5. 伺服器關著（用一個連不上的情境代替停掉使用者的伺服器，例如在測試分頁裡驗證「沒配對／連不上」的訊息；真的要停伺服器時只停自己啟動的那個並立刻重啟）：面板照開、有錯誤訊息、不卡。

### 不採納的審查意見

- 無。11 點都採納（其中「設定頁會把面板加的網站蓋掉」用「這個清單寫入前先重讀」解決，沒有另做版本衝突機制）。

## 計畫審查紀錄
- Codex plan-review 一次（needs-attention，11 點）：全部採納，寫成「審查後修訂」（設定儲存加「排隊裡讀了再改」、快照沿用現有的鍵、一次只送一筆並處理結果不明、設定頁清單寫入前先重讀、暫停時「顯示原文」走明確的還原、介面照實際簽名、重新開始沿用原本的啟動語義、網站規則格式統一、面板尺寸受可視區限制、驗收條件同步、拿掉多餘的函式與過嚴守衛）。
