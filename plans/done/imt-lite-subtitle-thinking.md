# imt-lite 字幕翻譯延伸思考開關實作計畫

> Antigravity CLI 規劃草案（codex-dispatch plan-architect）。產出：2026-12-07T01:55:12.202Z；耗時 222s。
> 草案僅供 Claude 審閱修訂，並需經 Codex plan-review 後才作為實作依據。
> Claude 修訂：對照程式確認了草案引用的位置（`cacheInput`、`makeKey`、`runClaude` 呼叫點、`SUB_SWITCHES`）；補上「在哪裡做、怎麼上線」、開關的白話文案、跑測試的規則、真機量測方式。
> 需求：imt-lite：在設定頁新增一個開關，決定『字幕翻譯』呼叫 claude -p 時要不要讓模型先做延伸思考。背景：網頁翻譯（imt-lite/webpage.js）已經固定在子行程環境變數帶 MAX_THINKING_TOKENS=0 關掉思考，實測快 3–7 倍；字幕翻譯（imt-lite/subtitles.js，模型預設 Sonnet）目前沒關。使用者想自己切換著比較一集的速度與品質（人名…

## 目標

在 `imt-lite` 新增布林設定鍵 `subtitles.thinking`（預設 `true`，維持現有行為），讓使用者可在設定頁切換「字幕翻譯」呼叫 `claude -p` 時是否啟用延伸思考，以比較同一集的翻譯速度與品質（人名、語氣一致性）：

1. **設定與向後相容**：`imt-lite/config.js` 新增 `subtitles.thinking`（預設 `true`），納入驗證與 `sanitizePatch`，舊 `config.json` 缺鍵時自動於記憶體補上預設值。
2. **子行程環境變數控制**：`imt-lite/subtitles.js` 在 `subtitles.thinking === false` 時，比照 `imt-lite/webpage.js` 在 `runClaude` 呼叫帶入 `MAX_THINKING_TOKENS='0'` 並合併既有的 `claudeOptions.env`（不覆蓋其他鍵、不改動呼叫端物件）；`subtitles.thinking === true` 時不改動 `env`。人名對照表（`imt-lite/glossary.js`）與隔離自檢（`imt-lite/claude.js`）不受影響。
3. **快取與進行中工作（inflight）隔離**：開著思考時快取鍵與現有快取位元完全一致（不讓既有快取失效）；關掉思考時產生不同的快取鍵與 inflight 鍵，使同一集可重翻比較，切回開著時仍命中原快取。
4. **設定頁 UI 與三語字典**：在 `imt-lite/settings.html` 的「影片字幕」分頁加入開關與說明，補齊繁中／英／日三語字典（含欄位名與驗證明細），並沿用「舊伺服器沒有這個鍵就隱藏」的相容模式。
5. **自動化測試**：在 `config`、`subtitles`、`settings-i18n` 三支測試檔補齊設定驗證、假 `runClaude` 攔截 `env`／快取鍵／inflight 隔離、以及設定頁靜態與舊伺服器相容測試。

## 涉及檔案

**需要修改的檔案：**
- `imt-lite/config.js`：`defaultConfig()`（約第 39–46 行 `subtitles` 區塊）、`validateSettings()`（約第 241–251 行 `sub` 區塊）。
- `imt-lite/subtitles.js`：頂部常數區（新增 `THINKING_OFF_ENV`）、`cacheInput()`（約第 168–176 行）、`runSharedJob()`（約第 281–335 行）、`translateSubtitles()`（約第 386–431 行）。
- `imt-lite/settings.html`：`#page-subtitles` 的 `h-sub-pv` 卡片 HTML（約第 782–808 行）、`I18N` 三語字典（`zh-TW`、`en`、`ja`）、`SUB_SWITCHES`（約第 2276–2279 行）、純函式區（約第 2345–2368 行新增 `subThinkingAvailable`）、`renderSubtitles()`（約第 3140–3146 行）。
- `imt-lite/test/config.test.js`：更新 `SUBTITLES_DEFAULT`（約第 389–396 行）與 `subtitles` 區相關測試。
- `imt-lite/test/subtitles.test.js`：新增 `subtitles.thinking` 相關的 `env` 合併、快取鍵相容與分流、inflight 隔離測試。
- `imt-lite/test/settings-i18n.test.js`：更新 `SAMPLE_SUBTITLES`（約第 385–392 行）、`SUB_SWITCHES` 斷言（約第 482–488 行），新增 `subThinkingAvailable`／舊伺服器隱藏與三語鍵測試。

**確認不需修改的檔案（已檢查）：**
- `imt-lite/cache.js`：`stableStringify()`（第 9–14 行）已會自動略過值為 `undefined` 的鍵，直接在 `subtitles.js` 的 `cacheInput()` 傳 `thinking: thinking === false ? false : undefined` 即可維持原鍵一致，無需改動通用快取層。
- `imt-lite/server.js`：`handleGetSettings`／`handlePutSettings` 直接透過 `config.js` 處理完整 `subtitles` 區塊，`handleTranslateSubtitles` 與 `subtitleTickets` 透過 `store` 傳入 `translateSubtitles`，無需改動。
- `imt-lite/claude.js`：`ISOLATION_FLAGS` 不可動；`runClaudeJson()` 與 `childEnv()` 已支援呼叫端傳入 `env`。
- `imt-lite/glossary.js`、`imt-lite/webpage.js`、`imt-lite/userscript/translate.user.js`：均不動。

## 步驟

### 1. 設定結構與驗證（`imt-lite/config.js`）
- 在 `defaultConfig()` 的 `subtitles` 物件新增 `thinking: true`。
- 在 `validateSettings()` 的 `sub` 驗證區塊加入 `checkBool(errors, 'subtitles.thinking', sub.thinking);`。
- 驗證既有行為自動涵蓋以下需求（無需額外改碼）：
  - `sanitizePatch()` 以 `toPublicSettings(defaultConfig())` 為模板，會自動放行 `{ subtitles: { thinking: ... } }`。
  - `loadOrCreateConfig()` 透過 `deepMerge(defaultConfig(), parsed)` 在舊設定檔缺鍵時自動於記憶體補上 `thinking: true`，不改寫磁碟。
  - `toPublicSettings()` 僅移除 `claude`，會自動對外帶出 `subtitles.thinking`。

### 2. 字幕翻譯環境變數、快取鍵與 inflight 鍵（`imt-lite/subtitles.js`）
- 比照 `imt-lite/webpage.js` 第 31 行，在常數區新增：
  ```js
  const THINKING_OFF_ENV = Object.freeze({ MAX_THINKING_TOKENS: '0' });
  ```
- 修改 `cacheInput(req, thinking = true)`，沿用同函式處理 `context`／`glossary` 的 `undefined` 省略技巧（搭配 `imt-lite/cache.js` 的 `stableStringify`）：
  ```js
  function cacheInput(req, thinking = true) {
    return {
      cues: req.cues,
      title: req.title,
      targetLang: req.targetLang,
      context: req.context && req.context.length ? req.context : undefined,
      glossary: req.glossary && req.glossary.length ? req.glossary : undefined,
      thinking: thinking === false ? false : undefined,
    };
  }
  ```
  - `thinking` 為 `true`（或省略）時，`thinking: undefined` 會被 `stableStringify` 濾除，`makeKey` 雜湊結果與改動前完全相同。
  - `thinking` 為 `false` 時，`input` 多出 `"thinking":false`，產生不同快取鍵。
- 在 `translateSubtitles()` 取設定快照時一併快照布林值：
  ```js
  const thinking = !(settings.subtitles && settings.subtitles.thinking === false);
  ```
- 將第 397 行的快取鍵改為 `makeKey({ task: TASK, model, promptVersion, input: cacheInput(req, thinking) })`。因為 `inflight`（`getInflightMap(queue)`）直接以同一個 `key` 索引，進行中工作的共用與隔離會同步跟著分開。
- 將 `thinking` 傳入 `runSharedJob(entry, ctx)`；在 `runSharedJob()` 呼叫 `runClaude()` 前組裝參數：
  ```js
  const runOpts = {
    ...claudeOptions,
    prompt: buildPrompt(req), model, timeoutMs,
    config: store.get(), validate,
    systemPrompt: loadSystemPrompt(), jsonSchema: OUTPUT_SCHEMA,
  };
  if (!thinking) runOpts.env = { ...claudeOptions.env, ...THINKING_OFF_ENV };
  const res = await runClaude(runOpts);
  ```
  - `thinking === true` 時不額外設定 `env`，保留原本 `...claudeOptions` 行為。
  - `thinking === false` 時建立新物件合併 `claudeOptions.env` 與 `THINKING_OFF_ENV`（同名鍵以 `'0'` 覆蓋，不改動原物件）。

### 3. 設定頁開關、三語字典與舊伺服器相容（`imt-lite/settings.html`）
- **HTML 標記**：在 `#page-subtitles` 第一張卡片（`h-sub-pv`）的 `sw-sub-skip` 列之後，新增預設隱藏的一列（沿用 `row-ticket` 的 `hidden` 慣例，不寫死文字）：
  ```html
  <!-- 伺服器有 settings.subtitles.thinking 才顯示 -->
  <div class="imt-row" id="row-sub-thinking" hidden>
    <div class="imt-row-text">
      <div class="imt-row-title" id="lbl-sub-thinking" data-i18n="sub.thinkingTitle"></div>
      <div class="imt-row-desc" data-i18n="sub.thinkingDesc"></div>
    </div>
    <div class="imt-row-ctl">
      <button type="button" class="imt-switch" id="sw-sub-thinking" role="switch" aria-checked="false" aria-labelledby="lbl-sub-thinking"></button>
    </div>
  </div>
  ```
- **三語字典（`I18N` 的 `zh-TW`、`en`、`ja` 皆須同步加入，鍵集合與佔位符完全一致）**：
  - `sub.thinkingTitle`：繁中「翻譯字幕前讓模型先思考」／英「Let the model think before translating subtitles」／日「字幕を翻訳する前にモデルに考えさせる」。開關的語意是「開＝不干預，照 Claude 的預設（通常會先思考）；關＝要求不思考」，不是「開＝強制思考」。
  - `sub.thinkingDesc`：繁中「開（預設）：照 Claude 的預設，翻譯前通常會先想一下。關：不思考，每一段會快一些，人名與語氣的一致性可能變差。兩種各有自己的快取；已經開著的影片重新整理後生效。」英、日照同樣意思寫，不用術語（不出現 token、extended thinking 的參數名），不寫倍數。
  - `field.subtitles.thinking` 與 `detail.subtitles.thinking`：供 `formatDetail()` 顯示驗證錯誤（比照同區的 `field.subtitles.skipIfTargetLang` 與 `detail.subtitles.skipIfTargetLang`）。
- **欄位表、相容檢查與重繪邏輯**（維持 2 格縮排與 `var`／`function` 風格，以符合 `test/settings-i18n.test.js` 的 `extractFn`／`extractVar` 解析規則）：
  - 在 `SUB_SWITCHES` 加入 `{ id: 'sw-sub-thinking', get: function (s) { return subs(s).thinking; }, patch: function (on) { return { subtitles: { thinking: on } }; } }`（既有 `SUB_SWITCHES.forEach` 迴圈會自動綁定點擊並存至 `st-sub-pv` 區塊）。
  - 在純函式區（`ticketModeAvailable` 旁）新增：
    ```js
    function subThinkingAvailable(s) {
      return typeof subs(s).thinking === 'boolean';
    }
    ```
  - 在 `renderSubtitles()` 中同步該列顯隱：
    ```js
    $('row-sub-thinking').hidden = !subThinkingAvailable(s);
    ```
    舊伺服器沒有 `settings.subtitles` 時整個分頁本就隱藏；舊伺服器有 `settings.subtitles` 但沒有 `thinking` 時，`#row-sub-thinking` 維持隱藏且不報錯。

### 4. 補齊自動化測試
- **`imt-lite/test/config.test.js`**：
  - 在 `SUBTITLES_DEFAULT` 補上 `thinking: true`。
  - 在布林欄位測試陣列加入 `'thinking'`，驗證僅接受 `true`/`false`，非法值回報 `subtitles.thinking`。
  - 驗證舊 `config.json` 缺 `subtitles.thinking` 時 `loadOrCreateConfig` 補上 `true` 且不改寫磁碟；`sanitizePatch({ subtitles: { thinking: false } })` 放行；`store.update({ subtitles: { thinking: false } })` 寫檔且非布林被拒時磁碟與記憶體不變。
- **`imt-lite/test/subtitles.test.js`**：
  - 用假 `runClaude` 驗證 `thinking: true`（預設）時不主動加 `MAX_THINKING_TOKENS`（若 `claudeOptions.env` 未設則 `opts.env` 為 `undefined`；有設其他鍵則原樣保留）。
  - 驗證 `thinking: false` 時 `opts.env.MAX_THINKING_TOKENS === '0'`，且合併保留 `claudeOptions.env` 其他鍵、覆蓋同名鍵、不改動呼叫端傳入物件。
  - 驗證快取鍵：`thinking: true` 的鍵與 `makeKey({ task: 'subtitles', model, promptVersion: 'subtitles-v4', input: { cues, title, targetLang } })` 完全相等；切到 `thinking: false` 產生不同鍵並重翻（`cached: false`）；再翻一次 `thinking: false` 命中快取；切回 `thinking: true` 命中原本快取不重呼 `runClaude`。
  - 驗證 inflight 隔離：A 以 `thinking: true` 執行中，設定切為 `thinking: false` 後送出相同字幕 B，兩者不共用工作（各自呼叫一次 `runClaude`、各自寫入不同快取鍵）。
- **`imt-lite/test/settings-i18n.test.js`**：
  - 在 `SAMPLE_SUBTITLES` 補上 `thinking: true`。
  - 更新 `SUB_SWITCHES` 測試斷言納入 `sw-sub-thinking`，驗證 `patch(false)` 過得了 `serverAccepts()`、`row-sub-thinking` 預設具 `hidden` 屬性。
  - 新增 `subThinkingAvailable` 與 `renderSubtitles` 測試：舊伺服器（缺 `subtitles` 或有 `subtitles` 但缺 `thinking`／非布林）時 `#row-sub-thinking` 隱藏；新伺服器時顯示並同步開關狀態。
  - 確認 `field.subtitles.thinking` 與 `detail.subtitles.thinking` 經 `formatDetail()` 正常輸出，且全部既有靜態檢查（三語鍵一致、無未使用鍵、無殘留 CJK、語法檢查）全數通過。

## 測試方式

1. **自動化測試**（在 `imt-lite/` 目錄執行，零第三方套件，全部使用 Node 內建測試執行器）。收尾一律用 `npm test`；單檔驗證時 `node --test` 後面一定要帶檔名（不帶檔名會卡住）：
   - 單檔快速驗證：
     - `node --test test/config.test.js`
     - `node --test test/subtitles.test.js`
     - `node --test test/settings-i18n.test.js`
   - 完整回歸測試（含 `glossary.test.js`、`webpage.test.js`、`cache.test.js`、`claude.test.js` 及其他測試檔）：
     - `npm test`（執行 `node --test test/*.test.js`）
2. **手動驗證（需重啟伺服器讓 `config.js`／`subtitles.js` 生效）**：
   - 重啟前先開新版設定頁，確認在舊伺服器上 `#row-sub-thinking` 不顯示且無 console 錯誤。
   - 重啟伺服器後開設定頁「影片字幕」分頁，切換三種介面語言（繁中／英／日）確認開關標題與說明文字正確、預設為開。
   - 保持開著翻一段字幕（確認既有快取命中或首次寫入），切換為關後重翻同一段（確認重新呼叫 `claude` 且耗時明顯下降，伺服器「最近的翻譯」紀錄顯示未命中快取），再切回開著重翻同一段（確認命中原快取）。

## 在哪裡做、怎麼上線

- 在 worktree `.claude/worktrees/imt-web`（分支 `imt-web`）實作，不直接改 `main` 工作區（`main` 的檔案是線上在用的）。這個 worktree checkout 會把 `settings.html` 轉成 CRLF：跑測試前先轉回 LF，跑完注意不要把換行變更一起留下。
- 測試全過 → Codex 審 diff → commit、推 `imt-web` → `main` 以 fast-forward 前進 → 推上 → 重啟伺服器。
- 上線後開關預設是開，行為與現在完全相同；使用者不動它就沒有任何差別。
- 動工前的對照量測（已做，直接呼叫 `claude -p`、同一份字幕提示詞與輸出格式、Sonnet、同一批自編的 30 句日文台詞、各 3 次、沒有重試、不經快取）：不干預 15.9／16.5／17.9 秒（輸出 1031／1127／1176 token）；`MAX_THINKING_TOKENS=0` 13.8／14.1／13.5 秒（輸出 892／888／888 token）。結論：這台機器上的 Claude Code 2.1.231＋`sonnet` 別名，關掉確實有效（輸出量穩定在不思考的水準），這批內容快約 15–25%。真實字幕的歷史紀錄裡同樣 30 句的段落輸出量在 850–2500 token 之間，內容越難思考越多，關掉後的差距會比這批大。
- 上線後的真機確認（我做，量完把開關改回開）：關掉開關、重新整理後播放一集，確認伺服器紀錄出現未命中快取的字幕翻譯且輸出量落在不思考的水準；品質由使用者自己看。

## 不做什麼

- **不改網頁翻譯的思考開關**：`imt-lite/webpage.js` 維持固定帶 `MAX_THINKING_TOKENS=0`。
- **不改人名對照表與隔離自檢**：`imt-lite/glossary.js` 與 `imt-lite/claude.js`（含 `ISOLATION_FLAGS`）不改動。
- **不改油猴腳本**：`imt-lite/userscript/translate.user.js` 不知道也不需要讀取此設定。
- **不改通用快取模組與 HTTP 伺服器路由**：`imt-lite/cache.js` 與 `imt-lite/server.js` 維持原狀。
- **不引入第三方套件，不做無關重構**。

## 風險與未知

- **失敗情境與相容風險**：
  - **伺服器未重啟**：`handleSettingsPage` 每次從磁碟讀取 `settings.html`，若只更新檔案未重啟 Node 伺服器，頁面會因相容邏輯隱藏該開關，直到重啟後才出現並生效。
  - **手動編壞 `config.json`**：若使用者手動把 `subtitles.thinking` 寫成字串 `"false"` 或數字 `0`，`loadOrCreateConfig()` 會於啟動時拋出 `ConfigError` 並拒絕啟動（符合既有嚴格驗證設計）。
  - **快取鍵回溯失效風險**：若 `cacheInput()` 在 `thinking: true` 時誤放入非 `undefined` 值（例如 `thinking: true`），將導致所有現有字幕快取全面失效；需靠 `subtitles.test.js` 直接比對不含 `thinking` 欄位的 `makeKey` 結果來防止迴歸。
  - **模型或 CLI 版本不支援關掉思考**：開關關著時只是多帶一個環境變數；不支援的組合下兩種模式實際相同，只是各存一份快取。目前部署的組合已實測有效。
  - **宿主環境變數繼承**：`subtitles.thinking` 為 `true` 時不會主動清除環境中的 `MAX_THINKING_TOKENS`（`claude.js` 的 `SESSION_ENV_VARS` 不含該變數）；若使用者啟動伺服器的 shell 本身設了 `MAX_THINKING_TOKENS=0`，開啟思考時仍可能被宿主環境覆蓋。
  - **快取空間增加**：開關各翻同一集會存兩份快取檔，屬預期行為，需靠既有的「清除快取」功能手動回收。
- **未驗證項目**：
  - **真實 Claude Code CLI 對 `MAX_THINKING_TOKENS=0` 於 Sonnet 字幕翻譯的效果與延遲改善幅度** `(未驗證)`：自動化測試僅用假 `runClaude` 驗證子行程 `env` 傳遞正確，實際行為依賴本機 Claude Code CLI 版本。
  - **其他未讀測試檔對 `defaultConfig().subtitles` 的相依性** `(未驗證)`：本計畫僅讀取 `config.test.js`、`subtitles.test.js`、`settings-i18n.test.js`、`webpage.test.js`、`glossary.test.js`、`cache.test.js`、`claude.test.js`（部分），未列出亦未執行 `imt-lite/test/` 中可能存在的其他測試檔；實作後需執行 `npm test` 確認全數通過。

## 計畫審查紀錄
- Codex plan-review 一次（needs-attention，5 點）。
  - 採納 1.「關掉可能其實沒關」（模型與供應商有差異）：動工前先在實際部署的組合上做了對照量測（見「在哪裡做、怎麼上線」），確認關掉有效才做。別的模型或之後的 CLI 版本若不支援，開關會變成沒有效果但也沒有壞處；列入風險。
  - 採納 2.「開著不保證有思考」：開關語意改成「開＝不干預、照預設；關＝要求不思考」，文案照這個意思寫。
  - 採納 3.「文案與驗收預先承諾加速幅度」：文案不寫倍數；量測改成同一批輸入、兩種模式、不經快取的對照；「切換後同一集會重翻一次」改成「兩種各有自己的快取」。
  - 不採納 4.「`node --test` 不帶檔名會卡住的理由有誤」：這是本專案在 Windows 上實際踩過的坑（知識庫 `docs/knowledge/` 有紀錄），不是 Node 的一般行為；計畫維持「收尾用 `npm test`」。
  - 不採納 5.「推送與重啟不是驗收所需」：使用者授權每次 commit 就推上；伺服器端改動要重啟才生效是既有的上線步驟。
- 實作在 `main` 工作區做（不是 worktree：當時另一批腳本修正正在 worktree 進行，這個功能不碰腳本）。
- diff 審查：整份 1 次＝approve＋1 點，驗收 1 次。那 1 點是「播放中切換開關，同一次播放會混用兩種模式，但說明文字寫成重新整理後才生效」。處置：行為不改（伺服器每次請求都讀當下的設定，是既有設計）；說明文字改成「切換後請重新整理影片頁面，整集才會用同一種設定」。
- 真機確認（上線、重啟伺服器後）：設定頁出現開關、預設開。關掉後重新整理並播放一集（13 段、Sonnet）：全部未命中快取（另一份快取鍵生效），9 段各 12–13 秒、輸出約 820–880 token（不思考的水準）；另外 4 段各 24–26 秒、輸入約 9300 token、輸出約 1800 token——這 4 段是 Claude Code 內部多跑了一輪（我們這層 `retried=false`），和思考無關，原因另查。整集 1 分 57 秒。量完已把開關改回開；關著時翻的那一份快取留著，使用者之後切換同一集可以直接比較。
