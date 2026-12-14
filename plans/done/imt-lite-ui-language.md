# imt-lite 設定頁「介面語言」實作計畫

> Antigravity CLI 規劃草案（codex-dispatch plan-architect）。conversation：3f7c58d5-153a-4004-8ef3-c39e385c6c9e；產出：2026-12-06T08:42:21.821Z；耗時 262s。
> 草案僅供 Claude 審閱修訂，並需經 Codex plan-review 後才作為實作依據。
> 需求：imt-lite 設定頁加「介面語言」。目標：imt-lite/settings.html 的「基本設定→通用偏好」卡片，在「預設目標語言」與「外觀」之間加一列「介面語言」（精簡型下拉，樣式與同卡片其他下拉完全相同），三個選項：繁體中文（zh-TW，預設）、English（en）、日本語（ja）。選了立即把整個設定頁（三個分頁：基本設定、模型、伺服器；含側欄、標題、說明、按鈕、下拉選項文字、狀態與…

> **Claude 修訂**：①查證了草案標「未驗證」的三處並改寫（測試指令、既有測試不比對真的 `settings.html` 文字、靜態檢查不在 repo 內）。②補上「機制筆記」與主對話的瀏覽器驗收項。③補一條：下拉選項的顯示文字一律由字典依代碼對應（伺服器的 `meta` 只給代碼）。④使用者決策來源：確認單 A14（三種語言：繁體中文、English、日本語，真的能切換）。

## 機制筆記

- 系統與職責：imt-lite 設定頁（`settings.html`，單檔、由伺服器原樣送出）負責顯示與修改設定；設定的正本是 `config.json`，經 `config.js` 驗證、`/api/settings` 讀寫。
- 症狀所在：設定頁的所有文字都直接寫死成繁體中文（HTML 內文與腳本字串），沒有語言層。
- 現況為何如此：第一階段的範圍只有繁體中文；介面語言是使用者驗收後新增的需求（A14）。
- 改什麼、牽動誰：`settings.html` 加一層字典與套用函式，所有顯示文字改走字典；`config.js` 多一個 `general.uiLang` 欄位與驗證；`server.js` 的 `meta` 多一個語言清單。牽動：所有會寫字到畫面的函式（狀態提示、錯誤明細、翻譯紀錄、下拉選項、確認列）；已量測過的版面（側欄 210px、列高 40px、精簡下拉、提示不推版）不可變。
- 怎麼驗整個系統：既有 74 項測試＋新增測試全過；主對話在使用者的 Edge 逐一切三種語言，三個分頁掃一次「元素內容寬度超出容器」與「殘留中文字（en／ja 下）」，重量側欄寬、卡片左緣、列高；重新整理與重啟伺服器後語言維持；`config.json` 的值跟著變。

## 目標

在 `imt-lite/settings.html` 的「基本設定 → 通用偏好」卡片中，於「預設目標語言」與「外觀」之間新增「介面語言」精簡型下拉（`zh-TW` 繁體中文預設、`en` English、`ja` 日本語）。切換後立即將整個設定頁（基本設定、模型、伺服器三個分頁之側欄、標題、說明、按鈕、下拉選項、狀態／錯誤提示、確認列、最近翻譯紀錄結果欄、`aria-label`、`placeholder`、`title`、`document.title` 與 `<html lang>`）切換為目標語言，並透過既有 `PUT /api/settings` 寫入 `config.json` 的 `general.uiLang`，在重新整理與重啟伺服器後維持；載入時不閃現繁體中文；維持單一 HTML 檔、零外部資源、不使用 `innerHTML`、既有 CSP／安全標頭與視覺尺寸色票完全不變。

## 涉及檔案

- `imt-lite/config.js`：新增 `UI_LANGS` 常數、於 `defaultConfig()` 加入 `general.uiLang: 'zh-TW'`、於 `validateSettings()` 驗證 `general.uiLang`、匯出 `UI_LANGS`。
- `imt-lite/server.js`：在 `handleGetSettings()` 的 `meta` 補上 `uiLangs: [...UI_LANGS]`。
- `imt-lite/settings.html`：新增「介面語言」設定列與 `ddUiLang` 下拉、建立三語 `I18N` 字典與套用／格式化函式、以 `data-i18n*` 取代 HTML 硬寫中文、依 `error.code` 與欄位 `path` 在地化錯誤與翻譯紀錄結果、加入載入防閃機制。
- `imt-lite/test/config.test.js`：補齊 `general.uiLang` 預設值、舊設定檔補齊、`validateSettings`／`sanitizePatch`／`store.update` 驗證的單元測試。
- `imt-lite/test/settings-i18n.test.js`（新增）：自動化測試，檢查三語字典鍵集合／非空／佔位符一致性、HTML 與腳本無字典外硬寫中文介面文字，以及 `GET/PUT /api/settings` 的 `general.uiLang` 與 `meta.uiLangs` 往返。同一個檔也把原本只放在暫存資料夾的靜態檢查收進來：`settings.html` 不含 `innerHTML`、不含 `http://`／`https://` 外部資源。既有 74 項測試要全數通過（已查證：`test/security-and-api.test.js` 用的是自己寫的假 `settings.html`，不比對真檔的文字，所以改標題、清空靜態文字不會弄壞既有測試）。

## 步驟

### 1. 設定結構與驗證（`imt-lite/config.js`）

1. 在頂部常數區新增 `const UI_LANGS = Object.freeze(['zh-TW', 'en', 'ja']);`，並於 `module.exports` 匯出 `UI_LANGS`。
2. 在 `defaultConfig()` 的 `general` 物件中加入 `uiLang: 'zh-TW'`：
   - 舊版 `config.json` 缺少 `general.uiLang`（或整個 `general`）時，`loadOrCreateConfig()` 內的 `deepMerge(defaultConfig(), parsed)` 會自動補齊預設值 `'zh-TW'`。
   - `sanitizePatch()` 以 `toPublicSettings(defaultConfig())` 為範本，會自動放行 `PUT /api/settings` 送來的 `general.uiLang`。
3. 在 `validateSettings(input)` 驗證 `g`（`value.general`）的區塊內新增：
   ```js
   checkEnum(errors, 'general.uiLang', g.uiLang, UI_LANGS);
   ```
   維持既有 `{ path, message }` 錯誤格式不變，避免影響既有測試與 API 契約。

### 2. 設定 Meta 暴露語言清單（`imt-lite/server.js`）

1. 從 `require('./config')` 多解構 `UI_LANGS`。
2. 在 `handleGetSettings()` 回傳的 `meta` 物件中新增 `uiLangs: [...UI_LANGS]`（與既有的 `allowedModels`、`targetLangs` 對齊）。
3. 不改動 `handleSettingsPage()`、不改動 `imt-lite/security.js` 的 `SETTINGS_CSP` 與 `applySettingsSecurityHeaders()`、不改動伺服器 log。

### 3. 設定頁結構與無閃現載入（`imt-lite/settings.html`）

1. **HTML 與防閃機制（不改任何既有色票、尺寸、間距）**：
   - 保留 `<html lang="zh-Hant-TW" data-theme="dark">`，將靜態 `<title>` 改為純 ASCII `imt-lite`，載入後由 `applyUiLang()` 寫入 `document.title` 與 `document.documentElement.lang`（`zh-TW` → `zh-Hant-TW`、`en` → `en`、`ja` → `ja`）。
   - 在 `<head>` 既有主題初始化 `<script>` 中加上 `document.documentElement.classList.add('imt-boot')`，並於 `<style>` 補一條 `.imt-boot .imt-shell { visibility: hidden; }`。待 `load()` 拿到 `GET /api/settings` 並執行 `applyUiLang()` 後再移除 `imt-boot`；同時設短保險逾時（例如 150ms）及 `catch` 錯誤分支，會先套用 `localStorage` 快取的 `uiLang`（預設 `'zh-TW'`）並立即移除 `imt-boot`，避免慢速或離線時白屏。
   - 不需要改動 `server.js` 動態改寫 HTML，避免破壞任何預期 `GET /settings` 原樣回傳檔案的既有測試。
2. **新增「介面語言」設定列**：
   - 在 `#page-general` → `section[aria-labelledby="h-prefs"]` → `.imt-card` 內，於 `#slot-target` 列與 `#slot-theme` 列之間插入完全相同結構的 `.imt-row`：
     ```html
     <div class="imt-row">
       <div class="imt-row-text">
         <div class="imt-row-title" id="lbl-ui-lang" data-i18n="prefs.uiLang.title"></div>
         <div class="imt-row-desc" data-i18n="prefs.uiLang.desc"></div>
       </div>
       <div class="imt-row-ctl" id="slot-ui-lang"></div>
     </div>
     ```
   - 同步更新 `h-prefs` 下方 `.imt-sec-desc` 的文案，說明介面語言與外觀選了即立即生效。
3. **移除 HTML 硬寫中文，改由 `data-i18n*` 單一來源驅動**：
   - 為所有靜態文字元素加上 `data-i18n="<key>"` 並清空其初始文字；含 `<svg>` 圖示的連結與按鈕（`.imt-nav-item`、`#fatal-retry`、`.imt-scene-name`、`#s-refresh`、`#token-copy`）將文字包進 `<span data-i18n="..."></span>`（與既有 `#token-toggle-text` 一致，且外層皆為 `flex`/`inline-flex` 不影響尺寸）。
   - 為 `<aside>` 加 `data-i18n-aria-label="nav.ariaLabel"`，為 `#site-input` 加 `data-i18n-placeholder="sites.placeholder"`。
   - 全部 DOM 寫入僅使用 `textContent` 與 `setAttribute`，嚴格不使用 `innerHTML`。

### 4. 三語字典設計與套用邏輯（`imt-lite/settings.html` `<script>`）

1. **單一可剖析字典區塊**：
   - 在 `<script>` 頂部以明確標記包覆純 JSON 格式的三語字典（`zh-TW`、`en`、`ja`），供自動化測試直接 `JSON.parse` 抽取驗證，不需執行整段腳本：
     ```js
     var I18N = /* I18N_START */ {
       "zh-TW": { ... },
       "en": { ... },
       "ja": { ... }
     } /* I18N_END */;
     ```
   - 覆蓋範圍包含：文件標題、側欄群組與三頁導覽、載入／致命錯誤頁、基本設定三卡片（含 `uiLang` 與 `targetLang`、`theme`、`order` 選項文字）、停用網站驗證訊息與刪除按鈕 `aria-label`/`title`、模型頁與用途名稱、伺服器狀態標籤／重啟橫幅／隔離自檢明細與原因前綴／排隊摘要／快取摘要與確認列、連線設定與通行碼顯示隱藏複製、最近翻譯表格表頭／耗時單位（毫秒／秒）／快取命中／重試／結果、通用儲存狀態、`FIELD_LABELS`（含新增 `general.uiLang`）、錯誤碼對應表與欄位驗證規則表。
   - `uiLang` 下拉的選項標籤在三語中皆使用原名（`繁體中文`、`English`、`日本語`），放在字典中（如 `opt.uiLang.zh-TW` 等），確保誤切語言時仍可辨識並切回。
   - 選字務必精簡，確保側欄 `210px`（`Basics` / `Services` / `More`；`General` / `Models` / `Server`；`基本機能` / `サービスと機能` / `その他`；`基本設定` / `モデル` / `サーバー`）、精簡下拉（`max-width: 240px`）與表格表頭（`white-space: nowrap`）不換行、不溢出。
2. **翻譯輔助與套用函式**：
   - `t(key, vars)`：自 `I18N[uiLang]` 取值（缺鍵退回 `I18N['zh-TW']` 再退回 `key`），以 `String.prototype.replace` 替換 `{name}` 佔位符。
   - `applyUiLang(lang)`：正規化 `lang`（非 `zh-TW`/`en`/`ja` 則退回 `'zh-TW'`）、更新 `document.documentElement.lang` 與 `document.title`、更新 `localStorage` 快取（包在 `try/catch`）、遍歷 `[data-i18n]` / `[data-i18n-aria-label]` / `[data-i18n-placeholder]` 寫入文字與屬性、重設所有下拉選項標籤（`ddTarget`、`ddUiLang`、`ddTheme`、`ddOrder`）與已載入狀態下的動態區塊（`renderSites()`、`renderToken()`、`setRestart()`，以及若 `state.lastStatus` 存在則重繪 `renderStatus(state.lastStatus)`）。
3. **接線 `ddUiLang` 與持久化**：
   - 使用既有 `createDropdown({ labelId: 'lbl-ui-lang', onChange })` 建立 `ddUiLang` 並掛到 `#slot-ui-lang`。
   - `onChange(v)` 先呼叫 `applyUiLang(v)` 立即切換整個頁面（使接著顯示的「儲存中…」「已儲存」立即為新語言），再呼叫 `save('prefs', { general: { uiLang: v } })`。
   - 在 `renderAll()` 中依 `meta.uiLangs`（缺省退回 `['zh-TW', 'en', 'ja']`）更新 `ddUiLang` 選項與值並呼叫 `applyUiLang(g.uiLang)`；若 `PUT /api/settings` 失敗，`save()` 既有的回滾重讀流程會自動透過 `renderAll()` 還原回伺服器實際語言。
   - 在 `renderStatus(st)` 中把 `st` 存至 `state.lastStatus`，讓切換介面語言時伺服器分頁不需等下一次 5 秒輪詢即同步更新。

### 5. 伺服器錯誤訊息與翻譯紀錄結果欄在地化（`imt-lite/settings.html`）

1. **API 錯誤與設定驗證明細（`formatApiError(err)` / `formatDetail(d)`）**：
   - `api()` 不再在客戶端寫死繁體中文錯誤字串，改傳空字串或僅靠 `code`（`NETWORK`、`BAD_RESPONSE`、`HTTP_<status>`），統一由顯示端透過 `formatApiError(err)` 轉為目前語言。
   - 依 `err.code` 查字典 `err.<code>`（涵蓋 `NETWORK`、`BAD_RESPONSE`、`UNAUTHORIZED`、`FORBIDDEN`、`NOT_FOUND`、`METHOD_NOT_ALLOWED`、`PAYLOAD_TOO_LARGE`、`UNSUPPORTED_MEDIA_TYPE`、`INVALID_JSON`、`BAD_REQUEST`、`INVALID_REQUEST`、`INVALID_SETTINGS`、`CONFIG_WRITE_FAILED`、`SETTINGS_PAGE_MISSING`、`INTERNAL_ERROR`；`HTTP_<status>` 對應 `err.HTTP` 帶 `{status}`）；若無對應碼才退回伺服器給的 `err.message`，再無則退回 `err.UNKNOWN`。
   - `INVALID_SETTINGS` 的 `err.details` 逐項處理：
     - `fieldLabel(path)` 改查字典中的 `field.<path>`（同時修正陣列路徑如 `general.disabledSites[0]`，支援 `p.indexOf(k + '[') === 0` 前綴比對）。
     - 依正規化後的欄位 `path`（將 `[數字]` 歸一為 `[*]`）查字典 `detail.<path>` 取得該欄位的在地化驗證說明；若 `path` 不在已知欄位表（例如未知欄位），則退回伺服器給的 `d.message`。
2. **最近翻譯紀錄「結果」欄（`renderHistory()`）**：
   - `h.ok === true` 顯示 `t('history.ok')`。
   - `h.ok === false` 時，依 `h.error.code` 查字典 `err.<code>`（涵蓋 `SPAWN_ERROR`、`TIMEOUT`、`CLAUDE_EXIT_ERROR`、`CLAUDE_ENVELOPE_ERROR`、`INVALID_MODEL_JSON`、`SCHEMA_MISMATCH`、`ISOLATION_CHECK_FAILED`、`QUEUE_FULL`、`SHUTTING_DOWN`、`CANCELLED`、`INTERNAL_ERROR`、`UNKNOWN`）：有對應則顯示 `code + t('colon') + localized`（可將原始 `e.message` 設為 `td.title` 保留除錯資訊）；無對應時退回 `e.message`，再無則顯示 `code` 或 `t('history.err')`。

## 測試方式

1. **單元測試（`imt-lite/test/config.test.js`）**：
   - 驗證 `defaultConfig().general.uiLang === 'zh-TW'` 且 `UI_LANGS` 為 `['zh-TW', 'en', 'ja']`。
   - 驗證舊版 `config.json` 缺少 `general.uiLang`（包含有 `general` 但無 `uiLang`、及完全無 `general` 兩種情況）經 `loadOrCreateConfig()` 讀入後自動補上 `'zh-TW'`。
   - 驗證 `validateSettings()`、`sanitizePatch()`、`store.update()` 接受 `'zh-TW'`、`'en'`、`'ja'`，並拒絕非法值（如 `'zh-CN'`、`'fr'`、`''`、`123`、`null`），錯誤明細含 `path: 'general.uiLang'` 且不寫檔、不改動記憶體設定。
2. **字典與硬寫文字靜態測試（`imt-lite/test/settings-i18n.test.js`）**：
   - 抽取 `imt-lite/settings.html` 的 `/* I18N_START */.../* I18N_END */` 並 `JSON.parse`，驗證：
     - 語言鍵集合精確等於 `['zh-TW', 'en', 'ja']`。
     - 三種語言的鍵集合完全一致（無漏鍵、無多鍵）。
     - 每個值皆為非空字串（`trim().length > 0`）。
     - 每個鍵的 `{placeholder}` 佔位符集合（排序後含重複計數）在三種語言中完全一致。
     - HTML 中所有 `data-i18n` / `data-i18n-aria-label` / `data-i18n-placeholder` 鍵，以及 `<script>` 中靜態呼叫 `t('...')` 的鍵皆存在於字典。
   - 殘留硬寫中文檢查：從 `settings.html` 移除 `I18N` 區塊、HTML 註解、CSS/JS 註解後，以正則 `[\u4E00-\u9FFF\u3400-\u4DBF]` 掃描剩餘的 HTML 標記與 `<script>` 程式碼，斷言零命中。
   - API 往返測試：以 `createServer({ port: 0, ... })` 驗證 `GET /api/settings` 回傳 `meta.uiLangs`、`PUT /api/settings` 更新 `general.uiLang` 寫入磁碟且重啟新實例後維持該值。
3. **既有測試回歸**：
   - 執行完整測試套件：`node --test "imt-lite/test/*.test.js"`（引號要留，Windows 上才展得開），連跑 3 次，既有 74 項與新增測試全數通過。
4. **瀏覽器人工驗收**：
   - 啟動 `node imt-lite/server.js`，開啟 `http://127.0.0.1:8787/settings`。
   - 逐一切換「繁體中文 / English / 日本語」，在每個語言下巡檢三個分頁（基本設定、模型、伺服器），包含展開各下拉選單、新增／刪除停用網站、觸發輸入錯誤、切換通行碼顯示與複製、開啟清除快取確認列、檢視翻譯紀錄（成功與失敗項目）及修改 port 觸發重啟橫幅：確認無未翻譯殘留、無破版或文字溢出（側欄 210px、精簡下拉、表格欄位）。
   - 切至 English 或日本語後重新整理頁面（F5）與重啟伺服器再重整：確認語言維持且不先閃現繁體中文；確認 `config.json` 寫入對應的 `general.uiLang`。

## 不做什麼

- 不改動伺服器 console / log 輸出語言（維持現狀）。
- 不改動翻譯提示詞、字幕翻譯流程（`imt-lite/subtitles.js`）或「預設目標語言」的邏輯。
- 不新增其他分頁、其他設定項目或其他介面語言（僅 `zh-TW`、`en`、`ja`）。
- 不改動色票、元件尺寸、版面配置、CSP 或安全標頭，不拆分 `settings.html`，不引入任何外部資源或套件。
- 不改動伺服器 API 錯誤回應結構（維持 `{ error: { code, message, details } }`）。

## 風險與未知

- **`meta` 的精確比對**：實作前先看 `test/security-and-api.test.js` 有沒有對 `GET /api/settings` 的 `meta` 做整個物件的精確比對；有的話同步補上 `uiLangs`。
- **下拉選項文字的來源**：`meta.targetLangs`、`meta.allowedModels`、`meta.uiLangs` 都只給代碼。目標語言、外觀、原譯文順序、介面語言各選項的顯示文字一律由字典依代碼對應；模型名稱（Sonnet／Opus／Haiku）是專有名詞，三種語言相同。
- **載入中與錯誤畫面**：頁面一開始的「載入中」與讀不到設定時的錯誤畫面也要走字典；此時還沒拿到設定，用瀏覽器記住的上次語言，沒有就用繁體中文。防閃用的隱藏不能蓋掉這兩個畫面。
- **隔離自檢失敗原因字串 (`isolation.reason`)**：`/api/status` 回傳的 `isolation.reason` 由 `imt-lite/claude.js` `checkIsolation()` 產生，目前為繁體中文自由文字且沒有獨立錯誤碼。本計畫將「原因：」前綴在地化，但原始診斷內容在 `en`/`ja` 介面下仍會顯示伺服器原字串（符合「沒有對應時退回伺服器訊息」原則）。
- **欄位驗證多因一欄（`general.disabledSites`）**：`config.js` 的 `details` 目前不含細分錯誤碼，同一個 `general.disabledSites` 路徑可能對應「非陣列」或「超過 500 筆」。前端以 `path` 對應合併描述（如「必須是字串陣列，最多 500 筆」）處理，可涵蓋所有常見情況而不改動後端契約；且正常操作下前端 `addSite()` 已先攔截並顯示精確的在地化提示。
- **日文／英文長字串溢位風險**：英文與日文在部分按鈕（如「清除快取」「確定清除」「重新整理」）或表格表頭較中文長，需在瀏覽器實測 `732px` 內容區與 `210px` 側欄並微調譯文長度，不可改動 CSS 尺寸或版面。
- **註解移除正則的邊界條件**：靜態檢查腳本移除 `//` 單行註解時需避免誤砍字串內的 `http://`，實作檢查時應優先使用安全解析（例如先排除字串字面值或僅允許區塊註解／逐段比對），避免誤報或漏報。

## 審查後修訂（與上文衝突時，以本節為準）

### R1 載入與防閃（取代步驟 3.1 的 `imt-boot`＋150ms 做法）

- 不隱藏整個 `.imt-shell`。載入畫面（`#loader`）改成**不含文字**的載入指示（保留原有元素與尺寸，文字改成只給螢幕閱讀器的 `aria-label`，其值用瀏覽器記住的上次語言，沒有就用繁體中文）。
- 設定內容（三個分頁的內文）在 `GET /api/settings` 回來、語言確定之後才顯示；側欄在語言確定前不顯示文字（可先顯示品牌名 `imt-lite` 與版本，這兩者與語言無關）。
- `GET /api/settings` 要有明確期限（`AbortController`，8 秒）。逾時或失敗 → 顯示可重試的錯誤畫面（`#fatal`），語言用瀏覽器記住的上次語言，沒有就用繁體中文。
- 瀏覽器記住的語言（`localStorage`）只用在「還沒拿到設定」的畫面，拿到設定後一律以伺服器的 `general.uiLang` 為準並更新記住的值。

### R2 已顯示的提示要能重譯

- `setStatus()` 改成記住「訊息鍵＋參數」或「結構化的錯誤資料」（每個狀態區塊各記一份），畫面文字由這份資料格式化出來。切換語言、以及儲存失敗後回滾語言時，所有目前可見的提示都重新格式化；原有的自動消失計時不重設。
- 語言儲存失敗的情況：畫面先切到新語言 → 儲存失敗 → 回滾成原語言，此時錯誤提示也要是原語言。

### R3 伺服器狀態：接收與重繪分開

- 收到 `/api/status` 回應時記下資料與「取得時間」；輪詢失敗也記下（狀態徽章顯示失敗）。
- 重譯只用已記下的資料重畫文字，不改「上次更新」時間、不改重啟橫幅的狀態、不把失敗的輪詢畫成正常。重啟橫幅以「最新一次的儲存回應或狀態回應」為準。

### R4 伺服器訊息的在地化（取代步驟 5 的「退回伺服器訊息」）

- 認得的錯誤碼 → 顯示該語言的說明。不認得的 → 顯示該語言的通用說明加錯誤碼（例如「發生錯誤（代碼 XYZ）」）。**畫面上不直接顯示伺服器的原文。**
- 例外（寫進驗收條件）：伺服器原文只放在該元素的 `title`（滑鼠停留才看得到），供除錯用，維持伺服器原本的文字。
- 隔離自檢的失敗原因加上穩定代碼：`imt-lite/claude.js` 的 `checkIsolation()` 與 `server.js` 自己組的失敗結果，都多回一個 `reasonCode`；`/api/status` 的 `isolation` 一併帶出。代碼（實作後的完整清單，正本是 `claude.js` 匯出的 `ISOLATION_REASON_CODES`）：`CLAUDE_NOT_FOUND`（找不到或啟動不了 claude）、`NO_INIT`（時限內沒讀到 init）、`EXITED_BEFORE_INIT`（claude 在送出 init 前就結束）、`OUTPUT_TOO_LARGE`（自檢時輸出過大）、`ABORTED`（自檢被中止，只在伺服器關閉時出現）、`INIT_INVALID`（init 的 `tools` 或 `mcp_servers` 不是陣列）、`TOOLS_NOT_EMPTY`、`MCP_NOT_EMPTY`、`PERMISSION_BYPASS`、`CHECK_ERROR`（其他例外）。init 同時有多個問題時取檢查順序的第一個（tools → mcp_servers → permissionMode）。設定頁對不認得的代碼用通用說明。`reason` 原文欄位保留不變。
- 欄位驗證明細：依欄位路徑顯示該語言的說明；不認得的路徑 → 通用說明加路徑。

### R5 測試修正

- 涉及檔案補一個：`imt-lite/test/security-and-api.test.js`（約第 278–282 行精確比對 `settings.general` 的鍵與整個 `meta`，要同步加上 `uiLang`、`uiLangs`；`/api/status` 的 `isolation` 若有精確比對也要加 `reasonCode`）。另補 `imt-lite/test/claude.test.js`：隔離自檢各種不通過情況的 `reasonCode`。
- `sanitizePatch()` 不驗證列舉值，這是現有契約：測試只斷言它允許並原樣保留 `general.uiLang`。非法值的欄位明細、失敗時磁碟與記憶體都不變，放在 `validateSettings()` 與 `store.update()` 的測試。
- 外部資源檢查不做全檔的 `http://` 掃描，改成只檢查實際會載入資源的位置：`src`／`href`／`action` 屬性、CSS 的 `url()` 與 `@import`、腳本裡 `fetch`／`XMLHttpRequest`／`import` 的對象，都不得是絕對網址。
- 完整測試跑一次即可（不固定連跑三次）。另外針對三個情境驗：慢回應與逾時（開發用的假伺服器加延遲選項）、快速連續切換語言（最後畫面與存下的值一致）、語言儲存失敗（回滾且提示為原語言）。

### R6 分工與介面約定（兩個實作者同時做，靠這份約定對接）

- 伺服器端（`config.js`、`server.js`、`claude.js`、`test/config.test.js`、`test/security-and-api.test.js`、`test/claude.test.js`）：`general.uiLang` 只接受 `zh-TW`／`en`／`ja`，預設 `zh-TW`；`GET /api/settings` 的 `meta.uiLangs` 是 `["zh-TW","en","ja"]`；`/api/status` 的 `isolation.reasonCode`（通過時為 `null`）。
- 設定頁（`settings.html`、`test/settings-i18n.test.js`）：只依賴上面三個欄位；`meta.uiLangs` 缺少時退回三個固定值，`reasonCode` 缺少時用通用說明（這樣兩邊誰先完成都能各自測）。

## 計畫審查紀錄
- Codex plan-review（一次）8 條，處置：
  1. 「逾時後顯示猜測的語言、載入畫面被一起隱藏」→ **採納**（R1）。
  2. 「已顯示的提示缺少重譯機制」→ **採納**（R2）。
  3. 「重播舊狀態會蓋掉較新的狀態並刷新時間」→ **採納**（R3）。
  4. 「錯誤訊息策略與全頁切換衝突」→ **採納**，另訂一個例外：原文只放在 `title`（R4）。隔離自檢加穩定代碼。
  5. 「既有 GET 測試精確比對兩組欄位」→ **採納**（R5）。
  6. 「`sanitizePatch()` 不驗證列舉值」→ **採納**（R5）。
  7. 「全檔 URL 掃描會誤攔本機位址」→ **採納**（R5）。
  8. 「連跑三次缺少目的」→ **採納**，改成跑一次加三個針對性情境（R5）。
