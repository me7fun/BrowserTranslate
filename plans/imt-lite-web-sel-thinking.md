# imt-lite 網頁翻譯與反白翻譯思考開關實作計畫

> Antigravity CLI 規劃草案（codex-dispatch plan-architect）。conversation：c30bd6ae-eeec-4896-af6d-4319835a482a；產出：2026-12-07T05:35:57.649Z；耗時 211s。
> 草案僅供 Claude 審閱修訂，並需經 Codex plan-review 後才作為實作依據。
> 需求：imt-lite：替「網頁翻譯」與「反白翻譯」各加一個「翻譯前讓模型先思考」開關，預設關（現況是兩者固定關思考：webpage.js 與 selection.js 啟動 claude 子行程時固定帶 MAX_THINKING_TOKENS=0）。做法比照已有的字幕思考開關（subtitles.thinking，見 plans/imt-lite-subtitle-thinking.md、imt-li…

> Claude 修訂：草案內容查核後照用（行號以實作時的檔案為準）；把「手動驗證」換成實際要做的真機步驟與真 Claude 量測，補上上線流程。

## 目標

比照既有字幕思考開關（`subtitles.thinking`，見 `plans/imt-lite-subtitle-thinking.md`、`imt-lite/subtitles.js`、`imt-lite/config.js`、`imt-lite/settings.html` 的 `#row-sub-thinking`），替 `imt-lite` 的「網頁翻譯」與「反白翻譯」各新增一個布林設定開關，預設值皆為 `false`（維持現況：不思考）：

1. **設定與向後相容**：在 `imt-lite/config.js` 新增 `webpage.thinking` 與 `selection.thinking`（預設 `false`），加入布林驗證；舊 `config.json` 缺鍵時自動於記憶體補上 `false`，不改寫磁碟。
2. **子行程環境變數控制**：`imt-lite/webpage.js` 與 `imt-lite/selection.js` 在開關為 `false`（預設）時維持帶入 `MAX_THINKING_TOKENS='0'`（合併保留 `claudeOptions.env` 其他鍵、不改動呼叫端物件）；開關為 `true` 時不加 `MAX_THINKING_TOKENS=0`，照 `claude -p` 預設執行。`imt-lite/claude.js` 的 `ISOLATION_FLAGS` 不動。
3. **快取鍵相容與隔離**：關著（預設）時快取鍵與改動前逐字相同（不使既有快取失效）；開著時在快取鍵輸入多一個欄位，使開與關各有自己的快取，且進行中工作（inflight）同步隔離不共用。
4. **設定頁 UI 與三語字典**：在 `imt-lite/settings.html` 新增兩個開關（網頁的放基本設定頁 `#sec-webpage` 的 `sw-wp-*` 旁，反白的放 `#page-selection` 分頁），補齊繁中／英／日三語字典及 `field.*`／`detail.*` 鍵，舊伺服器缺鍵時隱藏；文案不宣稱品質較好，須寫明較慢、可能逾時（可到伺服器頁調逾時）、開關各有快取、切換後重新整理網頁。
5. **油猴腳本零改動**：`imt-lite/userscript/translate.user.js` 一行不改、不升版。
6. **自動化測試**：補齊 `config`、`webpage`、`selection`、`settings-i18n`、`security-and-api` 五支測試檔，並以獨立測試釘住「預設的快取鍵＝改動前的鍵」。

## 涉及檔案

**需要修改的檔案：**
- `imt-lite/config.js`：`defaultConfig()` 的 `webpage`（第 51–58 行）與 `selection`（第 66–71 行）區塊、`validateSettings()` 的 `wp`（第 228–238 行）與 `sel`（第 251–260 行）驗證區塊。
- `imt-lite/webpage.js`：`THINKING_OFF_ENV` 註解（第 30–31 行）、`paragraphKey()`（第 91–93 行）、`runSharedJob()`（第 207–256 行）、`translateWebpage()`（第 305–386 行）。
- `imt-lite/selection.js`：`THINKING_OFF_ENV` 註解（第 37–38 行）、`selectionCacheKey()`（第 71–74 行）、`runSharedJob()`（第 198–241 行）、`translateSelection()`（第 291–333 行）。
- `imt-lite/settings.html`：`#sec-webpage` 卡片（第 681–690 行 `sw-wp-bottom` 後）、`#page-selection` 卡片（第 835–844 行 `sw-sel-same-lang` 後）、`I18N` 三語字典（`zh-TW`、`en`、`ja`）、`WEB_SWITCHES`（第 2534–2538 行）、`SEL_SWITCHES`（第 2550–2553 行）、純函式區（第 2593–2623 行新增 `wpThinkingAvailable` 與 `selThinkingAvailable`）、`renderWebpage()`（第 3448–3474 行）、`renderSelection()`（第 3512–3521 行）。
- `imt-lite/test/config.test.js`：更新 `WEBPAGE_DEFAULT`（第 583–590 行）與 `SELECTION_DEFAULT`（第 804 行）、更新布林驗證測試，新增 `webpage.thinking` 與 `selection.thinking` 專項測試。
- `imt-lite/test/webpage.test.js`：新增 `webpage.thinking` 的預設快取鍵釘住、`env` 控制、快取分流與 inflight 隔離測試。
- `imt-lite/test/selection.test.js`：新增 `selection.thinking` 的預設快取鍵釘住、`env` 控制、快取分流與 inflight 隔離測試。
- `imt-lite/test/settings-i18n.test.js`：更新 `SAMPLE_WEBPAGE`、`NEW_FNS`、`SEL_FNS`、`SEL_SAMPLE`、`SEL_UI_KEYS` 及既有 `renderWebpage()`／`WEB_SWITCHES`／`renderSelection()`／`SEL_SWITCHES` 斷言，新增兩個思考開關的 HTML、相容性、重繪與三語文案測試。
- `imt-lite/test/security-and-api.test.js`：更新 `GET /api/settings 形狀`（第 298–313 行）斷言涵蓋 `webpage` 與 `selection`（含 `thinking: false`），並補 `PUT /api/settings` 往返與非法值驗證。

**確認不需修改的檔案（已檢查）：**
- `imt-lite/cache.js`：`stableStringify()`（第 9–14 行）已自動濾除值為 `undefined` 的鍵，不需改動。
- `imt-lite/claude.js`：`ISOLATION_FLAGS`（第 15–22 行）不可動；`runClaudeJson()` 與 `childEnv()` 已支援條件傳入 `env`。
- `imt-lite/server.js`：`handleGetSettings`／`handlePutSettings`、`handleTranslateWebpage`、`webpageTickets`、`handleTranslateSelection` 均直接透過 `config.js` 與 `store` 運作，不需改動。
- `imt-lite/subtitles.js`：既有字幕思考開關不動。
- `imt-lite/userscript/translate.user.js`：`webSettingsView()`（第 2489–2517 行）與 `selectionBlockOf()`（第 2581–2591 行）均以白名單讀欄位，會忽略伺服器新增的 `thinking` 鍵，一行不改、不升版（維持 `0.7.0`）。

## 步驟

### 1. 設定預設值與驗證（`imt-lite/config.js`）
- 在 `defaultConfig()` 的 `webpage` 區塊加入 `thinking: false`，在 `selection` 區塊加入 `thinking: false`。
- 在 `validateSettings()` 的 `wp` 區塊加入 `checkBool(errors, 'webpage.thinking', wp.thinking);`，在 `sel` 區塊加入 `checkBool(errors, 'selection.thinking', sel.thinking);`。
- 既有 `sanitizePatch()`（以 `toPublicSettings(defaultConfig())` 為模板）、`loadOrCreateConfig()`（`deepMerge(defaultConfig(), parsed)`）與 `toPublicSettings()` 會自動放行、補預設並對外暴露這兩個鍵，無需額外改碼。

### 2. 網頁翻譯開關控制與快取隔離（`imt-lite/webpage.js`）
- 修改 `paragraphKey()` 接受選填 `thinking = false`，沿用 `imt-lite/cache.js` 的 `stableStringify()` 省略 `undefined` 鍵的特性：
  ```js
  function paragraphKey({ model, targetLang, text, thinking = false }) {
    const input = { targetLang, text, thinking: thinking === true ? true : undefined };
    return makeKey({ task: TASK, model, promptVersion: PROMPT_VERSION, input });
  }
  ```
  - `thinking` 為 `false`（或省略）時，`input` 僅含 `{ targetLang, text }`，快取鍵與改動前逐字相同。
  - `thinking === true` 時，`input` 多出 `"thinking":true`，產生不同段落快取鍵；由於 `translateWebpage()` 的 `jobKey = missTexts.map((t) => keys.get(t)).sort().join('|')` 直接由段落鍵組成，開與關的 inflight 共用工作會同步隔離。
- 在 `translateWebpage()` 快照設定時一併快照：
  ```js
  const thinking = Boolean(settings.webpage && settings.webpage.thinking === true);
  ```
  傳給 `paragraphKey({ model, targetLang, text, thinking })` 與 `runSharedJob(entry, { ..., thinking, ... })`。
- 在 `runSharedJob()` 呼叫 `runClaude()` 前，比照 `imt-lite/subtitles.js` 第 331–343 行組裝 `runOpts`：
  ```js
  const runOpts = {
    ...claudeOptions,
    prompt: buildWebpagePrompt({ targetLang, items: promptItems }),
    model, timeoutMs, config: store.get(),
    validate: makeWebpageValidator(promptItems),
    systemPrompt: loadSystemPrompt(), jsonSchema: OUTPUT_SCHEMA,
  };
  if (!thinking) runOpts.env = { ...claudeOptions.env, ...THINKING_OFF_ENV };
  const res = await runClaude(runOpts);
  ```
  - `thinking === false` 時帶入 `{ ...claudeOptions.env, MAX_THINKING_TOKENS: '0' }`（不改動呼叫端物件）。
  - `thinking === true` 時不額外設定 `env`，保留原本 `...claudeOptions`。

### 3. 反白翻譯開關控制與快取隔離（`imt-lite/selection.js`）
- 修改 `selectionCacheKey()` 接受選填 `thinking = false`：
  ```js
  function selectionCacheKey({ model, targetLang, text, context, thinking = false }) {
    const contextHash = context ? crypto.createHash('sha256').update(context, 'utf8').digest('hex') : undefined;
    const input = { targetLang, text, contextHash, thinking: thinking === true ? true : undefined };
    return makeKey({ task: TASK, model, promptVersion: PROMPT_VERSION, input });
  }
  ```
  - `thinking` 為 `false`（或省略）時快取鍵與改動前逐字相同；`thinking === true` 時多出 `"thinking":true`，因 `inflight` 直接以 `key` 索引，進行中工作同步隔離。
- 在 `translateSelection()` 快照：
  ```js
  const thinking = Boolean(settings.selection && settings.selection.thinking === true);
  const key = selectionCacheKey({ model, ...req, thinking });
  ```
  並將 `thinking` 傳入 `runSharedJob(entry, { ..., thinking, ... })`。
- 在 `runSharedJob()` 組裝 `runOpts`（維持刻意不傳 `jsonSchema`）：
  ```js
  const runOpts = {
    ...claudeOptions,
    prompt: buildSelectionPrompt(req),
    model, timeoutMs, config: store.get(),
    validate: validateSelectionOutput, systemPrompt: loadSystemPrompt(),
  };
  if (!thinking) runOpts.env = { ...claudeOptions.env, ...THINKING_OFF_ENV };
  const res = await runClaude(runOpts);
  ```

### 4. 設定頁開關、三語字典與舊伺服器相容（`imt-lite/settings.html`）
- **HTML 標記**（沿用 `#row-sub-thinking` 結構，預設 `hidden`、不寫死文字）：
  - 在 `#page-general` 的 `#sec-webpage` 卡片內、`sw-wp-bottom` 一列之後（`in-wp-min` 之前）新增 `#row-wp-thinking`：
    ```html
    <!-- 伺服器有 settings.webpage.thinking 才顯示 -->
    <div class="imt-row" id="row-wp-thinking" hidden>
      <div class="imt-row-text">
        <div class="imt-row-title" id="lbl-wp-thinking" data-i18n="webpage.thinkingTitle"></div>
        <div class="imt-row-desc" data-i18n="webpage.thinkingDesc"></div>
      </div>
      <div class="imt-row-ctl">
        <button type="button" class="imt-switch" id="sw-wp-thinking" role="switch" aria-checked="false" aria-labelledby="lbl-wp-thinking"></button>
      </div>
    </div>
    ```
  - 在 `#page-selection` 第一張卡片內、`sw-sel-same-lang` 一列之後（不影響 `#sel-trigger-group` 到 `#lbl-sel-same-lang` 區段）新增 `#row-sel-thinking`（標題 `id="lbl-sel-thinking"` `data-i18n="sel.thinkingTitle"`、說明 `data-i18n="sel.thinkingDesc"`、按鈕 `id="sw-sel-thinking"` `aria-labelledby="lbl-sel-thinking"`）。
- **三語字典（`I18N` 的 `zh-TW`、`en`、`ja` 鍵集合完全一致、無佔位符、不含術語或倍數、不宣稱品質較好）**：
  - `webpage.thinkingTitle`：繁中「翻譯網頁前讓模型先思考」／英「Let the model think before translating web pages」／日「Web ページを翻訳する前にモデルに考えさせる」。
  - `webpage.thinkingDesc`：繁中「關（預設）：不思考，速度較快。開：照 Claude 的預設，翻譯前通常會先想一下；會變慢，也較容易逾時（可到「伺服器」分頁調高逾時秒數）。兩種各有自己的快取。切換後請重新整理網頁。」；英、日依同樣內容翻譯（涵蓋預設關、較慢、可能逾時且可到伺服器頁調逾時、各有快取、切換後重新整理網頁；不提品質、不出現 `token`/`MAX_THINKING`/`extended thinking`/`trigger`/`context` 等詞）。
  - `sel.thinkingTitle`：繁中「反白翻譯前讓模型先思考」／英「Let the model think before translating selected text」／日「選択テキストを翻訳する前にモデルに考えさせる」。
  - `sel.thinkingDesc`：同 `webpage.thinkingDesc` 寫法與四項必備要點（三語同步，通過 `SEL_UI_KEYS` 的非技術名詞正則檢查）。
  - `field.webpage.thinking`、`detail.webpage.thinking`、`field.selection.thinking`、`detail.selection.thinking`：比照同區布林欄位（`detail.*` 值與 `detail.webpage.continuous`／`detail.selection.translateSameLang` 一致）。
- **欄位表、相容純函式與重繪**（維持兩格縮排與 `var`／`function` 寫法，以配合 `settings-i18n.test.js` 的 `extractFn`／`extractVar`）：
  - 在 `WEB_SWITCHES` 加入 `{ id: 'sw-wp-thinking', section: 'webpage', get: function (s) { return wp(s).thinking; }, patch: function (on) { return { webpage: { thinking: on } }; } }`。
  - 在 `SEL_SWITCHES` 加入 `{ id: 'sw-sel-thinking', section: 'selection', get: function (s) { return sel(s).thinking; }, patch: function (on) { return { selection: { thinking: on } }; } }`。
  - 在純函式區（`subThinkingAvailable`／`wp`／`sel` 旁）新增：
    ```js
    function wpThinkingAvailable(s) {
      return typeof wp(s).thinking === 'boolean';
    }
    function selThinkingAvailable(s) {
      return typeof sel(s).thinking === 'boolean';
    }
    ```
  - 在 `renderWebpage()` 的 `if (wpOn)` 區塊內加入 `$('row-wp-thinking').hidden = !wpThinkingAvailable(s);`。
  - 在 `renderSelection()` 的 `if (!on) return;` 之後加入 `$('row-sel-thinking').hidden = !selThinkingAvailable(s);`。
  - 點擊綁定與存檔皆由既有 `WEB_SWITCHES.forEach(bindSwitch)`（存至 `st-webpage`）與 `SEL_SWITCHES.forEach(bindSwitch)`（存至 `st-selection`）自動處理。

### 5. 補齊自動化測試
- **`imt-lite/test/config.test.js`**：
  - `WEBPAGE_DEFAULT` 與 `SELECTION_DEFAULT` 補上 `thinking: false`。
  - `webpage 區塊` 與 `selection 區塊` 布林測試清單各加入 `'thinking'`。
  - 比照 `subtitles.thinking` 測試，補驗證舊設定檔有 `webpage`／`selection` 但缺 `thinking` 時記憶體補 `false` 且不改寫磁碟、`sanitizePatch` 放行、`store.update` 切換寫檔及非布林拒絕時磁碟與記憶體不變。
- **`imt-lite/test/webpage.test.js`**：
  - 釘住預設快取鍵＝改動前的鍵：以獨立的 `makeKey({ task: 'webpage', model, promptVersion: 'webpage-v1', input: { targetLang: 'zh-TW', text } })`（不含 `thinking`）比對預設設定、`thinking: false`、以及缺 `webpage.thinking` 的舊設定，並確認帶 `env.MAX_THINKING_TOKENS === '0'`。
  - 驗證 `thinking: true` 時不主動設 `env`（未傳 `claudeOptions.env` 時 `'env' in opts === false`；有傳時原樣保留不改動）。
  - 驗證切到 `true` 換新鍵重翻、再開著重送命中、切回 `false` 命中原快取不重呼 `runClaude`。
  - 驗證 inflight 隔離與設定快照：A（`false`）執行中切換為 `true` 後送出同段落 B，不共用進行中工作、各自寫入不同鍵；B 排隊期間再切回 `false`，B 仍以送出時的快照（`true`）執行。
- **`imt-lite/test/selection.test.js`**：
  - 釘住預設快取鍵＝改動前的鍵（含無 `context` 與有 `context` 兩種）：獨立計算不含 `thinking` 的 `makeKey` 比對預設設定、`thinking: false`、缺 `selection.thinking` 的舊設定，並確認 `env.MAX_THINKING_TOKENS === '0'`。
  - 驗證 `thinking: true` 時不主動設 `env`（保留呼叫端 `claudeOptions.env`、仍不傳 `jsonSchema`）。
  - 驗證開／關快取分流與切回命中原快取。
  - 驗證 inflight 隔離與設定快照（A 以 `false` 執行中切換為 `true` 送同輸入 B，兩者不共用；B 排隊期間再切回 `false`，仍照快照 `true` 執行）。
- **`imt-lite/test/settings-i18n.test.js`**：
  - 更新 `SAMPLE_WEBPAGE`（加 `thinking: true`）、`NEW_FNS`（加 `'wpThinkingAvailable'`）、`SEL_FNS`（加 `'selThinkingAvailable'`）、`SEL_SAMPLE`（加 `thinking: true`）、`SEL_UI_KEYS`（加 `'sel.thinkingTitle'`, `'sel.thinkingDesc'`）及既有斷言。
  - 新增 `#row-wp-thinking`／`#row-sel-thinking` 位置、預設 `hidden`、`role="switch"`、`serverAccepts()` 驗證測試。
  - 新增 `wpThinkingAvailable`／`selThinkingAvailable` 及舊伺服器「有 `webpage`／`selection` 但沒有 `thinking`（或非布林）」時該列維持隱藏且不拋錯的測試。
  - 新增三語文案測試：確認預設關、較慢、逾時與伺服器頁提示、各有快取、重新整理網頁皆有寫明；確認不含品質較好宣稱、不含術語或倍數；確認 `formatDetail()` 正確顯示 `webpage.thinking` 與 `selection.thinking`。
- **`imt-lite/test/security-and-api.test.js`**：
  - 在 `GET /api/settings 形狀` 加入 `assert.deepEqual(r.json.settings.webpage, defaultConfig().webpage)`（含 `thinking === false`）與 `assert.deepEqual(r.json.settings.selection, defaultConfig().selection)`（含 `thinking === false`）。
  - 補 `PUT /api/settings` 切換 `webpage.thinking` 與 `selection.thinking` 的端對端往返（寫入 `config.json`、`GET /api/settings` 反映新值），以及非布林值回 `400 INVALID_SETTINGS` 附正確 `details` 路徑且不改磁碟。

## 測試方式

在 `imt-lite/` 目錄使用 Node 內建測試執行器執行（不帶檔名直接跑 `node --test` 在本專案 Windows 環境可能卡住，單檔測試務必帶檔名，收尾跑 `npm test`）：

1. **單檔驗證**：
   - `node --test test/config.test.js`
   - `node --test test/webpage.test.js`
   - `node --test test/selection.test.js`
   - `node --test test/settings-i18n.test.js`
   - `node --test test/security-and-api.test.js`
2. **完整回歸**：
   - `npm test`（執行 `node --test test/*.test.js`，確認未改動的測試檔也全數通過）
3. **真 Claude 量測（臨時埠，不動 8787）**：用臨時設定把 `selection.thinking` 設成 true，量單詞與一句各幾次，確認在 `timeouts.selection`（30 秒）內；只記秒數與形狀。
4. **上線與真機驗（Prime Video 介紹頁，腳本仍是 0.7.0）**：分支從 main 開（worktree），測試全過＋Codex 審過 → commit＋push → main `--ff-only` → main 跑 `npm test` → push → 重啟伺服器。
   - 兩個開關都關（預設）：重選先前翻過的那一句，預期 `sel-result` 的 `cached:true`（代表預設快取鍵沒變）。
   - 反白開思考：選同一句，預期 `cached:false`，記秒數。
   - 網頁開思考：翻介紹頁，記秒數與有沒有批次逾時。
   - 設定頁：兩個開關顯示在對的位置、預設關。
   - 驗完兩個開關都改回關。

## 不做什麼

- **不改油猴腳本**：`imt-lite/userscript/translate.user.js` 一行不改、不升版。
- **不做品質量測或效能基準宣稱**：不對網頁／反白開啟思考後的品質做量測，設定頁文案不宣稱品質較好。
- **不改預設逾時**：`config.js` 的 `timeouts.webpage`（`60`）與 `timeouts.selection`（`30`）維持原值。
- **不動隔離旗標與共用底層**：`imt-lite/claude.js`（含 `ISOLATION_FLAGS`）、`imt-lite/cache.js`、`imt-lite/server.js`、`imt-lite/subtitles.js` 均不動。
- **不做無關重構，不引入第三方套件**。

## 風險與未知

- **逾時風險**：開啟思考後 Haiku／Sonnet 等模型的回覆時間會明顯拉長，容易撞到既有預設逾時（網頁 60 秒、反白 30 秒，且網頁一批最多 20 段）。開關預設關閉並在說明明確告知可能逾時、可至「伺服器」分頁調高逾時秒數。
- **快取鍵回溯失效風險**：若 `paragraphKey()` 或 `selectionCacheKey()` 在 `thinking === false` 時誤寫入非 `undefined` 的 `thinking` 欄位，會讓使用者所有既有的網頁／反白快取失效；由 `webpage.test.js` 與 `selection.test.js` 獨立計算改動前的 `makeKey` 釘住防迴歸。
- **宿主環境變數繼承**：`thinking === true` 時不主動移除宿主環境中的 `MAX_THINKING_TOKENS`（`claude.js` 的 `SESSION_ENV_VARS` 不含該鍵）；若啟動伺服器的環境本身已設 `MAX_THINKING_TOKENS=0`，開著思考時仍會被宿主環境影響。
- **快取磁碟用量增加**：開與關各自存一份快取檔屬預期設計，需靠既有「清除快取」功能手動回收。
- **未驗證項目**：
  - `imt-lite/test/` 目錄下除本計畫讀取的 `config.test.js`、`webpage.test.js`、`selection.test.js`、`settings-i18n.test.js`、`security-and-api.test.js`、`subtitles.test.js`、`tickets.test.js`、`claude.test.js`、`cache.test.js` 之外，是否仍有其他測試檔對 `defaultConfig().webpage` 或 `defaultConfig().selection` 的鍵集合做嚴格比對 `(未驗證)`，須於實作後透過 `npm test` 確認。
  - 真實 Claude Code CLI 在開啟思考（不帶 `MAX_THINKING_TOKENS=0`）時對網頁翻譯與反白翻譯的實際耗時與逾時機率 `(未驗證)`。

## 計畫審查紀錄
- （尚未經 Codex plan-review）

## 審查後修訂（與上文衝突時以這一節為準）

1. **開著的意思＝不干預**：開關開著時只是不帶 `MAX_THINKING_TOKENS=0`，照 Claude Code 自己的預設；啟動伺服器的環境若另外停用了思考，仍會是關的。說明文字比照字幕那一則寫「照 Claude 的預設，翻譯前通常會先想一下」，不寫成保證。
2. **上線前先用真 Claude 量（獨立的臨時設定檔與快取目錄、臨時埠）**：反白（單詞、一句）與網頁（一批 8 段、一批 20 段——20 是油猴腳本預設的一批大小；伺服器 API 上限是 60 段）各量「關／開」，每筆確認是未命中快取（`X-Cache: MISS`）。只記秒數與形狀。耗時只是間接證據；紀錄裡若有輸出用量就一併記，沒有就照實寫「只有耗時對照」。
3. **預設快取鍵沒變的真機驗法**：重啟伺服器之前，用固定的文字＋上下文打一次正式伺服器的 `POST /translate/selection`（建立關閉模式的快取）；重啟後同一筆再打一次，預期命中。再把 `selection.thinking` 改成 true 打同一筆（預期未命中）、重送（命中）、改回 false（命中）。
4. **不採納**：「推送、併回 main、重啟不要寫進計畫」——這個專案主工作區的檔案就是正式環境（伺服器直接用），而且使用者已授權 commit 就推上，所以上線步驟是交付的一部分。

## 計畫審查紀錄
- 2026-12-07：Codex plan-review 一次，5 點；採納 4 點（上一節第 1–3 條，以及「20 段」的說法更正），1 點不採納（上一節第 4 條）。

## 實作、量測與審查紀錄（2026-12-07）
- 實作：照計畫完成；自動測試 784 項全過（比改動前多 15 項）。與計畫不同：多改了 `test/userscript-selection-pure.test.js`（它逐鍵比對腳本與伺服器的 selection 預設值，改成「扣掉 thinking 後相同」，並確認腳本裡沒有 thinking）。
- 真 Claude 量測（臨時埠、獨立設定與快取，每筆都是未命中快取；模型 Haiku）：

  | 項目 | 思考關 | 思考開 | 輸出用量（關 → 開） |
  |---|---|---|---|
  | 反白：一個詞 | 2.9 秒 | 18.4 秒 | 64 → 2366 |
  | 反白：一句 | 2.4 秒 | 10.4 秒 | 30 → 1222 |
  | 網頁：一批 8 段 | 6.7 秒 | 11.7 秒 | 760 → 1936 |
  | 網頁：一批 20 段 | 10.7 秒 | 34.9 秒 | 1704 → 7939 |

  各只量一次。開著時輸出用量大幅增加，可確認思考真的有發生；都在預設逾時內（反白 30 秒、網頁 60 秒）。切回關後四筆都命中原本的快取。
- Codex 審 diff 一次：通過，1 點意見不修——說明文字請使用者到「伺服器」分頁調高逾時，但瀏覽器端等待上限固定 10 分鐘，逾時設超過 600 秒時瀏覽器會先放棄。不算這次的 bug：這個上限在加開關之前就存在，要把單批逾時調到 10 分鐘以上才會遇到。
- 真機追加（上線後）：Prime Video 介紹頁（日文）開著思考時，一批 20 段要 110–127 秒、輸出用量約 10 倍，預設逾時 60 秒下兩批都逾時、重試也逾時，整頁翻不出來（上面的臨時埠量測用的是英文段落，沒有量到這個）。修正：`webpage.js` 加 `THINKING_MIN_TIMEOUT_MS`（240 秒），開著時期限取設定值與它之間較大的那個，關著不變；網頁那一則說明改寫（會慢很多、用量多很多、每批最多等 4 分鐘）。反白不改。測試 786 項全過；Codex 再審一次通過，同一點意見（逾時超過 10 分鐘時瀏覽器先放棄）照舊不修。修正後在正式伺服器驗：開著、逾時 60 秒，一批 20 段沒翻過的日文 83 秒翻完。
