# imt-lite 四個小修正實作計畫（imt-lite-small-fixes-4.md）

> Antigravity CLI 規劃草案（codex-dispatch plan-architect）。conversation：6d300cbc-0ae8-416b-b623-1eda52531179；產出：2026-12-10T13:58:06.667Z；耗時 493s。
> 草案僅供 Claude 審閱修訂，並需經 Codex plan-review 後才作為實作依據。
> 需求：imt-lite 四個小修正，合成一份計畫（檔名 imt-lite-small-fixes-4.md）。每一項各自獨立、各自有測試；不重構、不動無關的地方。 1. 設定頁 Google 說明文字過時：imt-lite/settings.html 的 i18n 鍵 models.googleNote（zh-TW、en、ja 三份）還寫「非官方的免費端點」。現況是先走帶公開金鑰的端點、失敗才退回免費端…

> Claude 修訂：直播字幕的專屬提示改成只講語音辨識（三種語言）；真機驗收改成「暫時把 8787 換成無實例的測試伺服器、看完換回」；其餘照草案。

## 目標

在 `imt-lite/` 下完成四個各自獨立、各自有測試、最小改動的修正（不重構、不動無關程式）：

1. **更新設定頁 Google 翻譯說明文字（`models.googleNote`）**：`imt-lite/settings.html` 的三語（`zh-TW`、`en`、`ja`）文案仍只寫「非官方的免費端點」，改為如實說明先走帶公開金鑰的 Google 網頁翻譯元件端點、失敗再退回免費端點，同時保留五項既有重點（仍是非官方、可能被限流或失效、自動翻譯的網站也會送、需要代理伺服器的網路連不上、詞彙表與思考開關不適用），且不寫出金鑰內容。
2. **修正本機模型（PLaMo）長段落切片接回多半形空白**：調整 `imt-lite/plamo-translate.js` 的 `joinPieces`，目標語言為中文或日文、且 `pieces[i].sep` 僅含空白（不含換行）、且前一片譯文結尾為全形標點或中日文字時，不放該空白；換行照放；英文、韓文目標維持原行為，並於 `imt-lite/test/plamo-translate.test.js` 補測試。
3. **直播字幕在「伺服器這次沒有實例」時顯示專屬訊息**：當 `imt-lite/live-whisper.js` 因 `childMarker()` 回空而不啟動子行程時，讓 `imt-lite/userscript/translate.user.js` 顯示三語專屬提示（意思同設定頁 `plamo.noInstanceCleanup`／`plamo.noInstanceFile`：本機模型與語音辨識這次沒啟動，請重新啟動伺服器），而非一般的「語音模型載入失敗」。維持新舊版本雙向相容（舊腳本配新伺服器、新腳本配舊伺服器都維持停止且不自動重試），不改壞設定頁與系統匣既有說明，腳本升版至 `0.15.41`，並評估 `imt-lite/live-plamo.js` 的 `plamo-no-instance` 處理方式。
4. **修正不帶檔名執行 `node --test` 卡住問題**：比較多種做法後，將 `imt-lite/test/fixtures/` 內 5 個會被 Node 預設規則掃成測試檔的 `.js` 檔搬移至 `imt-lite/test-fixtures/`（非 `.js` 樣本檔留在原處），讓在 `imt-lite/` 下執行不帶檔名的 `node --test` 可正常跑完且結果與 `npm test`（`node --test test/*.test.js`）一致。

## 涉及檔案

### 項目 1（設定頁 Google 說明文字）
- `imt-lite/settings.html`：僅修改 `I18N` 三語字典的 `models.googleNote`（`zh-TW` L2346、`en` L3075、`ja` L3804）。
- `imt-lite/test/settings-i18n.test.js`：於 Google 選項測試附近（約 L2327–2341）新增 `models.googleNote` 三語文案斷言。

### 項目 2（PLaMo `joinPieces` 空白修正）
- `imt-lite/plamo-translate.js`：修改 `joinPieces`（L424–433）與輔助正則。
- `imt-lite/test/plamo-translate.test.js`：於 `joinPieces` 測試區（L66–74 附近）補齊中日文、換行、英數結尾、HTML 結尾標籤、英韓目標的測試。

### 項目 3（直播字幕無實例專屬提示＋升版 `0.15.41`）
- `imt-lite/live-whisper.js`：`setState`（L102–106）與 `!marker` 分支（L295–304）。
- `imt-lite/live-plamo.js`：`setState`（L410–414）與 `plamo-no-instance` 分支（L536–541）（僅加 `noInstance: true` 旗標供直播快速模式使用，見步驟 3 評估）。
- `imt-lite/live.js`：`publicState`（L270–291）在 `w.noInstance === true` 或 `p.noInstance === true` 時於回傳物件附帶 `noInstance: true`。
- `imt-lite/userscript/translate.user.js`：
  - 版本號：`// @version`（L4）與 `const VERSION`（L27）由 `0.15.40` 升至 `0.15.41`（不動 `SHELL_VERSION`、`SHELL_NEEDED`、`[shell-begin]…[shell-end]`）。
  - 三語 `MESSAGES`：`zh-TW`（L2078 旁）、`en`（L2244 旁）、`ja`（L2410 旁）新增 `liveNoInstance`。
  - 純邏輯段：`livePollView`（L4684–4693）、`liveStatusOf`（L4742–4746）；確認 `LIVE_ERROR_KEYS`（L4565–4573）與 `liveIssueOf`（L4749–4759）維持相容。
  - 瀏覽器段直播模組：`begin`（L8364）、`send`（L8415）、`onPoll`（L8428–8429）、`setState`（L8438–8446）。
- 測試更新與新增：
  - `imt-lite/test/live-whisper.test.js`（L605–620）
  - `imt-lite/test/live-plamo.test.js`（L423–436）
  - `imt-lite/test/live.test.js`（新增 `noInstance` 經 `publicState` 傳遞測試）
  - `imt-lite/test/live-http.test.js`（新增無實例 `childMarker: () => null` 經 `/translate/live/start`、`/poll` 測試）
  - `imt-lite/test/userscript-live.test.js`（新增 `liveNoInstance` 三語、`livePollView`、`liveStatusOf` 與瀏覽器假環境測試，並更新 L2037 版本斷言）
  - `imt-lite/test/userscript-static.test.js`（L87 版本斷言 `0.15.41`）
  - `imt-lite/test/userscript-browser.test.js`（L462 版本斷言 `0.15.41`）
  - `imt-lite/test/userscript-plamo.test.js`（L67 版本斷言 `0.15.41`）
- 確認不動：`imt-lite/settings.html`（既有 `plamo.noInstanceCleanup`／`plamo.noInstanceFile` 與 `renderLivePython` 不受影響）、`imt-lite/tray/ImtTray.cs` 與 `imt-lite/tray/imt-tray.ps1`、`imt-lite/test/fixtures/shell-hash.json`。

### 項目 4（搬移可執行 `.js` 測試替身）
- 搬移 5 個檔案（從 `imt-lite/test/fixtures/` 到 `imt-lite/test-fixtures/`）：
  - `fake-claude.js`（並修正其內部 L299 `require('../../write')` → `require('../write')` 與 L308 `require('../../input')` → `require('../input')`）
  - `fake-llama-server.js`
  - `fake-render.js`
  - `fake-whisper.js`
  - `translate-0.15.18.user.js`
- 更新路徑引用的 32 個測試檔（`path.join(__dirname, 'fixtures', ...)` → `path.join(__dirname, '..', 'test-fixtures', ...)`，以及檔頭註解中的舊路徑）：
  - 引用 `fake-claude.js`（25 檔）：`cache-edit-http.test.js`、`claude-pool.test.js`、`claude.test.js`、`image-http.test.js`、`input-http.test.js`、`input.test.js`、`live-claude.test.js`、`live-http.test.js`、`plamo-parallel.test.js`、`plamo-routes.test.js`、`plamo-size.test.js`、`security-and-api.test.js`、`selection-http.test.js`、`selection-stream-http.test.js`、`selection.test.js`、`server-main.test.js`、`tickets-route.test.js`、`userscript-route.test.js`、`webpage-google-http.test.js`、`webpage-http.test.js`、`webpage-inline-http.test.js`、`webpage-markers-http.test.js`、`webpage.test.js`、`write-http.test.js`、`write.test.js`
  - 其餘引用 `fake-llama-server.js`（3 檔，另 4 檔與上列重疊）：`live-plamo.test.js`、`plamo-infer.test.js`、`plamo-translate.test.js`
  - 其餘引用 `fake-whisper.js`（1 檔，另 1 檔與上列重疊）：`live-whisper.test.js`
  - 引用 `fake-render.js`（1 檔）：`image-render.test.js`（僅改 L3 與 L13；L14 讀取 PNG 的 `FIX` 維持指向 `test/fixtures/`）
  - 引用 `translate-0.15.18.user.js`（2 檔）：`userscript-loader-thin.test.js`（僅改 L18；`shell-hash.json` 維持指向 `test/fixtures/`）、`userscript-webpage-browser.test.js`（L8537）
- 確認不需改動：
  - `imt-lite/input.js`（L40）與 `imt-lite/write.js`（L43）註解僅寫檔名 `fake-claude.js`，未含目錄路徑。
  - `imt-lite/test/fixtures/` 內非 `.js` 樣本檔（`.png`、`.jpg`、`.gif`、`.json`、`.ttml2`、`.py`、`web-types/*.html`）與 `.gitignore`（L17 `!imt-lite/test/fixtures/sample.ttml2`）皆不動。
- `docs/` 與 `plans/` 提到舊路徑／檔名的位置清冊（歷史紀錄，預設不動）：
  - `docs/`：無任何檔案引用上述 5 個 `.js` 檔路徑（僅 `docs/knowledge/index-pitfalls.md:16` 與 `docs/knowledge/pitfalls/verify-on-real-sites-not-own-fixtures.md:5` 使用一般詞彙 `fixtures`）。
  - `plans/`：`plans/imt-lite-m1.md`（L48、L77、L189、L201、L205、L213、L231、L239、L257、L263、L298）、`plans/imt-lite-m2-fixes.md`（L44、L67、L76、L90、L122、L135、L147、L152–154、L156）、`plans/imt-lite-m2-glossary.md`（L40）、`plans/imt-lite-m3-webpage.md`（L14、L39、L191）、`plans/imt-lite-m4-selection.md`（L25、L94、L144、L162）、`plans/imt-lite-m5-input.md`（L27、L77、L92、L153）、`plans/imt-lite-m6-write.md`（L28、L99）、`plans/imt-lite-m7-image.md`（L41、L200、L223、L305）、`plans/imt-lite-m8-twitch.md`（L34、L47、L222、L227）、`plans/imt-lite-plamo-inline.md`（L44、L118、L129）、`plans/imt-lite-speed.md`（L169）、`plans/imt-lite-web-fixes.md`（L38、L146）；另 `plans/imt-lite-progress.md:250`、`plans/imt-lite-subtitle-thinking.md:133,179`、`plans/imt-lite-web-sel-thinking.md:169`、`plans/imt-lite-m7-image.md:196`、`plans/imt-lite-m8-twitch.md:212` 曾註記不帶檔名跑 `node --test` 會卡住。

## 步驟

### 步驟 1：修正設定頁 `models.googleNote` 三語文字

1. 僅修改 `imt-lite/settings.html` 中 `I18N` 的 `models.googleNote`（不改 HTML 結構、不動 `model.google` 或任何其他鍵，不寫出金鑰或內部端點網址）：
   - `zh-TW`（L2346）：
     `"網頁翻譯選了「Google 翻譯」：網頁內容會送到 Google 翻譯（先走 Google 網頁翻譯元件用的公開金鑰端點，失敗再退回免費端點；兩者都是非官方用法，可能被限流或失效；自動翻譯的網站也會送過去；需要代理伺服器的網路連不上）。詞彙表與思考開關不適用。"`
   - `en`（L3075）：
     `"Web page translation is set to \"Google Translate\": page content is sent to Google Translate (it tries Google's web-translation public-key endpoint first and falls back to the free endpoint if that fails; both are unofficial and may be rate-limited or stop working; sites set to translate automatically are sent too; networks that need a proxy can't reach it). The glossary and the thinking switch don't apply."`
   - `ja`（L3804）：
     `"ウェブページ翻訳に「Google 翻訳」を選んでいます。ページの内容は Google 翻訳に送られます（まず Google のウェブ翻訳向け公開キーのエンドポイントを使い、失敗すると無料エンドポイントに切り替えます。どちらも非公式のため、制限されたり使えなくなったりすることがあります。自動翻訳のサイトも送られます。プロキシが必要なネットワークでは接続できません）。用語集と思考のスイッチは使われません。"`
2. 在 `imt-lite/test/settings-i18n.test.js` 補一條測試，檢查三語 `models.googleNote` 均不再只稱「非官方的免費端點」，包含「公開金鑰端點／退回免費端點／非官方／限流或失效／自動翻譯／代理／詞彙表與思考開關不適用」語意，無佔位符，且絕不含金鑰字樣（如 `AIza` 或 `PA_API_KEY` 值）。

### 步驟 2：修正 `imt-lite/plamo-translate.js` 的 `joinPieces`

1. 在 `imt-lite/plamo-translate.js`（L424–433）調整 `joinPieces(pieces, outs, targetLang)`：
   - 保持函式簽章不變，避免影響任何呼叫端。
   - 判斷條件：
     - `const cjkTarget = /^(?:zh|ja)(?:-|$)/i.test(String(targetLang || ''));`
     - `sep` 僅含空白且不含換行：`/^[ \t\u00A0\u3000]+$/.test(sep)`（只認半形空格、Tab、不換行空白、全形空白；`\r`、`\n`、`\v`、`\f`、U+2028、U+2029 等任何換行類字元都不算，照放）。
     - 前一片譯文結尾為全形標點或中日文字：檢查 `String(outs[i]).replace(/(?:<\s*\/\s*a\s*>)+$/i, '')`（兼容 `html: true` 模式的結尾 `</a>` 標籤，不誤動一般純文字）是否符合：
       ```js
       const CJK_TAIL_RE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Bopomofo}\u3001-\u303F\u30FB\u30FC\uFF01-\uFF0F\uFF1A-\uFF20\uFF3B-\uFF40\uFF5B-\uFF60…—]$/u;
       ```
   - 組合邏輯（短片段示意）：
     ```js
     function joinPieces(pieces, outs, targetLang) {
       const spaced = targetLang === 'en' || targetLang === 'ko';
       const cjk = /^(?:zh|ja)(?:-|$)/i.test(String(targetLang || ''));
       let out = '';
       for (let i = 0; i < outs.length; i++) {
         out += outs[i];
         if (i >= outs.length - 1) continue;
         const sep = pieces[i].sep;
         if (cjk && /^[ \t\u00A0\u3000]+$/.test(sep) && CJK_TAIL_RE.test(String(outs[i]).replace(/(?:<\s*\/\s*a\s*>)+$/i, ''))) continue;
         out += sep || (spaced ? ' ' : '');
       }
       return out;
     }
     ```
   - 驗證不變量：
     - 含 `\n`／`\r\n` 的 `sep`（如 `'\n'`、`' \n'`）不符 `/^[ \t\u00A0\u3000]+$/` → 換行照放。
     - 目標 `en`／`ko` → `cjk` 為 `false` → 行為完全照舊（含原 `sep === ''` 時補 `' '`）。
     - 目標 `zh-TW`／`zh-CN`／`ja` 但前一片結尾為英文字母、數字或半形標點（如 `'Python 3'`、`'<a i=1>docs</a>'`）→ 不符 `CJK_TAIL_RE` → 空白照放，避免英文單字黏在一起。
2. 在 `imt-lite/test/plamo-translate.test.js` 補單元測試（涵蓋 `zh-TW`、`zh-CN`、`ja` 的句號／驚嘆號／問號／收引號／漢字／假名／長音符 `ー` 與結尾 `</a>` 去空白；`'\n'`／`' \n'` 保留；英數結尾保留空白；`en`／`ko` 照舊；以及搭配假推論層的長英文句翻中文端到端測試）。

### 步驟 3：直播字幕無實例專屬提示、相容性設計與 `plamo-no-instance` 評估

1. **相容性關鍵分析與協定選擇**：
   - 在舊版腳本（≤ `0.15.40`）中，`liveStatusOf(state, code)`（L4742–4746）對不在 `LIVE_ERROR_KEYS` 內的錯誤碼一律回傳 `{ key: 'liveRetry', fatal: false }`（不會停止擷取，會持續重試）。
   - 因此**不可**把 `live-whisper.js` L302 的 `errorCode` 直接改換成新代碼（否則「舊腳本配新伺服器」會退化成不停止、一直顯示「稍後自動重試」，違反相容性要求，且會影響設定頁 `renderLivePython` L5587 對 `errorCode` 的查表）。
   - **採用附加旗標（additive field）設計**：
     - 伺服器端保留原本的 `errorCode: 'WHISPER_LOAD_FAILED'`，只在無實例分支額外標記 `noInstance: true`。
     - 四種組合行為：
       - **新伺服器＋新腳本（`0.15.41`）**：看到 `state === 'error'` 且 `noInstance === true` → 停止、不自動重試，顯示三語專屬訊息 `liveNoInstance`。
       - **新伺服器＋舊腳本（≤ `0.15.40`）**：忽略未知欄位 `noInstance`，依 `errorCode: 'WHISPER_LOAD_FAILED'` 命中 `LIVE_ERROR_KEYS` → 維持 `liveLoadFail`、`fatal: true`（停止、不自動重試）。
       - **舊伺服器＋新腳本（`0.15.41`）**：回應無 `noInstance` 欄位 → 依 `errorCode: 'WHISPER_LOAD_FAILED'` 命中 `LIVE_ERROR_KEYS` → 維持 `liveLoadFail`、`fatal: true`（停止、不自動重試）。
       - **設定頁與系統匣**：`/api/status` 的 `instance`、`whisper`、`plamo` 既有結構與 `errorCode` 皆不變，既有 `plamo.noInstanceCleanup`／`plamo.noInstanceFile` 與 `ImtTray.Logic.InstanceNotice` 完全不受影響。
2. **`imt-lite/live-plamo.js` 的 `plamo-no-instance` 評估與決定**：
   - **直播字幕快速模式（`live.engine === 'plamo'`）**：`live.js` 的 `publicState`（L279–281）會依序檢查 Whisper 與 PLaMo 狀態。若伺服器啟動時 `plamoHost.sync('startup')` 先觸發了 `plamo-no-instance` 錯誤、或出現 Whisper 尚未進 `error` 而 PLaMo 已是 `error` 的時序，沒有標記 `noInstance: true` 會讓直播字幕誤顯示「本機翻譯模型無法使用，請在設定頁改回 Claude」（對使用者而言重新啟動伺服器才是正解）。因此在 `live-plamo.js` L539 同樣保留 `PLAMO_LOAD_FAILED` 並加上 `noInstance: true`、在 `live.js` `publicState` 一併轉傳，改動僅數行且零相容風險。
   - **非直播功能（網頁、反白、輸入框、影片字幕）**：這些路徑透過 `PLAMO_LOAD_FAILED` 對應到腳本的 `plamoUnavailable`（「本機翻譯模型無法使用，請到設定頁『模型』分頁查看，或改回 Claude」），設定頁「模型」分頁本身已有 `plamo.noInstanceCleanup`／`plamo.noInstanceFile` 說明；若改動它們的 HTTP 錯誤碼反而會破壞舊腳本 `STOP_REASON_BY_CODE`／`PLAMO_UNAVAILABLE_CODES` 的停止分類。因此**不**更動非直播功能的 PLaMo 錯誤碼與提示。
3. **伺服器端實作**：
   - `imt-lite/live-whisper.js`：
     - `setState(patch)`（L102–106）：合併 `patch` 後，若 `patch.noInstance !== true` 且（`'state' in patch || 'errorCode' in patch`），刪除 `noInstance` 屬性（平時 `getStatus()` 鍵集合與原版完全一致）。
     - L298–304 `!marker` 分支：`setState({ state: 'error', errorCode: 'WHISPER_LOAD_FAILED', noInstance: true, device: null, computeType: null, model });`。
   - `imt-lite/live-plamo.js`：
     - `setState(patch)`（L410–414）：同樣在非 `noInstance: true` 的狀態／錯誤變更時清除 `noInstance`。
     - L539 `!marker` 分支：`setState({ state: 'error', errorCode: 'PLAMO_LOAD_FAILED', loadMs: null, noInstance: true });`。
   - `imt-lite/live.js`：
     - `publicState(s)`（L270–291）：當錯誤來自 `w` 且 `w.noInstance === true`，或（快速模式）來自 `p` 且 `p.noInstance === true` 時，於回傳物件帶入 `noInstance: true`；其餘情況不帶此鍵（不破壞現有回應形狀）。
4. **腳本端實作與升版（`imt-lite/userscript/translate.user.js`）**：
   - 升版本號：L4 `// @version      0.15.41`、L27 `const VERSION = '0.15.41';`。不動 `[shell-begin]…[shell-end]` 內任何程式，故 `SHELL_VERSION`（`2`）、`SHELL_NEEDED`（`1`）與 `shell-hash.json` 不變。
   - 三語 `MESSAGES` 新增 `liveNoInstance`：
     - `zh-TW`：`'語音辨識這次沒有啟動，請重新啟動伺服器'`
     - `en`：`'Speech recognition was not started this time. Restart the server.'`
     - `ja`：`'今回は音声認識を起動していません。サーバーを再起動してください'`
   - `livePollView(j)`（L4684–4693）：回傳物件在 `j.noInstance === true` 時多帶 `noInstance: true`（非 `true` 時省略，維持既有測試 `deepEqual` 相容）。
   - `liveStatusOf(state, code, noInstance)`（L4742–4746）：
     ```js
     function liveStatusOf(state, code, noInstance) {
       if (state === 'ready') return { key: null, fatal: false };
       if (state !== 'error') return { key: 'liveLoading', fatal: false };
       if (noInstance === true) return { key: 'liveNoInstance', fatal: true };
       return hasOwnKey(LIVE_ERROR_KEYS, code) ? { key: LIVE_ERROR_KEYS[code], fatal: true } : { key: 'liveRetry', fatal: false };
     }
     ```
     `LIVE_ERROR_KEYS`（保留 `WHISPER_LOAD_FAILED: 'liveLoadFail'`）與 `liveIssueOf`（處理非 200/202 HTTP 錯誤）維持原邏輯不變。
   - 瀏覽器段直播模組：`begin`（L8364）、`send`（L8415）、`onPoll`（L8428–8429）將 `j.noInstance === true`／`v.noInstance === true` 傳給 `liveStatusOf` 與 `setState(x, state, code, noInstance)`；`setState`（L8438–8446）將 `noInstance` 傳給 `liveStatusOf`（`diag('live-state', ...)` 僅在 `noInstance` 為真時附帶 `noInstance: true`）。
5. **更新版本測試與新增無實例測試**：
   - 更新 4 個版本斷言檔：`userscript-static.test.js:87`、`userscript-browser.test.js:462`、`userscript-plamo.test.js:67`、`userscript-live.test.js:2037`（改為 `'0.15.41'`）。`userscript-loader-thin.test.js` 與 `userscript-webpage-browser.test.js` 內的 `'0.15.40'` 是單元測試樣本字串，不需改動。
   - 在 `live-whisper.test.js`、`live-plamo.test.js`、`live.test.js`、`live-http.test.js`、`userscript-live.test.js` 補上無實例旗標、雙向相容與三語提示測試。

### 步驟 4：修正不帶檔名執行 `node --test` 卡住問題

1. **做法比較與選擇**：
   - **候選 1（不選）：在 4 個假替身檔內加 `NODE_TEST_CONTEXT` 或命令列引數守衛，直接 `process.exit(0)`**
     - 缺點 A：`node --test` 執行測試檔時會設定 `NODE_TEST_CONTEXT`，測試檔再 `spawn(process.execPath, [FAKE])` 時子行程會繼承環境變數，極易誤殺真正被測試啟動的替身。
     - 缺點 B：`fake-render.js` 被 `image-render.test.js` 啟動時**不帶任何命令列引數**，根本無法靠 `process.argv` 區分是被 `node --test` 掃到還是被測試 spawn。
     - 缺點 C：即使全部立刻結束，`node --test` 仍會把這 5 個檔（含凍結的歷史快照 `translate-0.15.18.user.js`）算進測試檔列表，產出比 `npm test` 多 5 個項目，**結果與 `npm test` 不一致**，且不應修改歷史快照檔內容。
   - **候選 2（不選）：留在 `test/fixtures/` 但把 5 個檔改副檔名（如 `.fixture`）**
     - 缺點：同樣得改 32 個測試檔的路徑引用，改動量幾乎和搬資料夾相同，卻讓工具與編輯器失去 `.js` 語法辨識，也讓 `translate-0.15.18.user.js` 與 Node 模組解析規則變得反直覺。
   - **候選 3（不選）：依賴 `node.config.json`**
     - 缺點：Node v24 不帶旗標的 `node --test` 不會自動讀取設定檔（未驗證，且即使未來支援也不應靠隱性旗標解決目錄擺放問題）。
   - **選定方案：將 5 個 `.js` 檔從 `imt-lite/test/fixtures/` 搬到 `imt-lite/test-fixtures/`（非 `.js` 樣本檔留原處）**
     - 理由：Node 預設 `node --test` 規則會掃 `**/test/**/*.?(c|m)js`、`*.test.js`、`*-test.js`、`*_test.js`、`test-*.js`、`test.js`。搬到 `imt-lite/test-fixtures/` 後，這 5 個 `.js` 既不在 `test/` 內、檔名也不符任何測試檔樣式，**完全不會被掃到**，執行清單與計數和 `npm test`（82 個 `.test.js` 檔）完全一致；且保留 `.js` 副檔名、不修改 `translate-0.15.18.user.js` 內容、非 `.js` 樣本檔與 `.gitignore` 都不用動。
2. **搬移與修路徑**：
   - 使用 `git mv` 將上述 5 個 `.js` 檔由 `imt-lite/test/fixtures/` 搬至 `imt-lite/test-fixtures/`。
   - 修改 `imt-lite/test-fixtures/fake-claude.js` 的兩處相對 `require`：
     - L299：`require('../../write')` → `require('../write')`
     - L308：`require('../../input')` → `require('../input')`
   - 逐一更新上述 32 個測試檔中的路徑（`path.join(__dirname, 'fixtures', '<檔名>')` → `path.join(__dirname, '..', 'test-fixtures', '<檔名>')`）及對應檔頭註解。特別留意 `image-render.test.js`（只改 `fake-render.js`，不改讀取 PNG 的 `FIX`）與 `userscript-loader-thin.test.js`（只改 `translate-0.15.18.user.js`，不改 `shell-hash.json`）。
   - 搜尋確認 `imt-lite/` 下已無任何殘留的 `test/fixtures/fake-` 或 `test/fixtures/translate-0.15.18` 引用，且 `imt-lite/test/` 內除了 82 個 `*.test.js` 外沒有任何其他 `.js`／`.cjs`／`.mjs` 檔，整個 `imt-lite/` 也無意外符合 Node 預設 6 條規則的雜檔。

## 測試方式

### 自動化測試（在 `imt-lite/` 下執行，一律用 `npm test` 或帶檔名；第 4 項驗收才跑帶逾時的不帶檔名 `node --test`）

1. **項目 1 單項驗證**：
   - `node --test test/settings-i18n.test.js`
   - 確認三語 i18n 對齊、無孤兒鍵、無佔位符差異、新文案斷言全過且不含金鑰字樣。
2. **項目 2 單項驗證**：
   - `node --test test/plamo-translate.test.js`
   - 覆蓋：`zh-TW`/`zh-CN`/`ja` 全形標點（`。！？」…`）與中日文字（漢字／平假名／片假名／`ー`）與結尾 `</a>` 後的半形／全形空白去掉；換行（`\n`、`\r\n`、` \n`、U+2028、U+2029）保留；英數結尾（含 `<a i=1>docs</a>`）空白保留；`en`/`ko` 目標行為不變。
3. **項目 3 單項驗證**：
   - `node --test test/live-whisper.test.js test/live-plamo.test.js test/live.test.js test/live-http.test.js test/userscript-live.test.js test/userscript-static.test.js test/userscript-browser.test.js test/userscript-plamo.test.js test/userscript-loader-thin.test.js test/settings-i18n.test.js test/tray.test.js`
   - 確認：
     - `live-whisper.js`／`live-plamo.js` 無實例時回 `errorCode: 'WHISPER_LOAD_FAILED'`／`'PLAMO_LOAD_FAILED'` 且帶 `noInstance: true`；正常錯誤或重啟後清除 `noInstance`。
     - `live.js` 與 HTTP 端點 `/translate/live/start`、`/chunk`、`/poll` 在無實例時回傳 `noInstance: true`，一般情況不帶該鍵。
     - 腳本三語 `liveNoInstance`、`livePollView`、`liveStatusOf`（新伺服器＋新腳本 → `liveNoInstance` 停止；舊伺服器＋新腳本 → `liveLoadFail` 停止；新伺服器＋舊腳本透過 `errorCode: 'WHISPER_LOAD_FAILED'` 驗證仍對到 `liveLoadFail` 且 `fatal: true`）。
     - `shell-hash.json` 外殼雜湊守衛通過（`userscript-loader-thin.test.js`）、`settings-i18n.test.js` 與 `tray.test.js` 零回歸。
4. **項目 4 與整套回歸驗證**：
   - 先跑 `npm test`，記下通過的測試總數、套件數與 82 個測試檔結果。
   - 再於 `imt-lite/` 下以**加逾時**的方式執行不帶檔名的 `node --test`（例如 PowerShell 啟動子行程加 180 秒逾時，或 `node --test --test-timeout=60000` 並由外層計時保護），確認可在時限內跑完、退出碼為 0，且總測試數／通過數／失敗數／略過數與 `npm test` 完全一致。

### 真機／人工驗收

- **項目 1（Edge 實際截圖）**：開啟設定頁「模型」分頁、網頁翻譯選「Google 翻譯」，切繁中／英文／日文三種介面語言各截圖確認 `models.googleNote` 顯示正確、無破版、無未翻譯鍵名。
- **項目 3（Edge 實際截圖）**：腳本固定連 127.0.0.1:8787，所以暫時停掉系統匣與正式伺服器，在 8787 起一個測試模式的伺服器（`IMT_TEST_MODE=1`、`IMT_TEST_CONFIG`／`IMT_TEST_CACHE` 指到設定檔副本與暫存快取、`IMT_RUN_DIR` 指到暫存目錄並放一個同檔名資料夾讓實例檔寫不進去，比照 `test/server-main.test.js`），在 YouTube 直播頁開直播字幕，截圖確認顯示 `liveNoInstance` 那一句並停止、不自動重試；同一個伺服器下截圖確認設定頁的說明照舊。看完刪掉暫存檔、用系統匣啟動正式伺服器，確認翻譯恢復。安裝版腳本要先更新到 0.15.41（Tampermonkey 檢查更新，或從伺服器的腳本網址重裝）。
- **項目 2（本機無模型檔）**：本機以自動化程式測試驗收完成，待之後在有本機 PLaMo 模型檔的另一台電腦實測長英文段落翻中文確認句號後不再多半形空白。

## 不做什麼

- 不改動 `imt-lite/google-translate.js` 行為、不新增或印出 `PA_API_KEY`、不讀取或印出 `imt-lite/config.json` 通行碼。
- 不碰「這個網站總是翻譯」開關相關程式與文案。
- 不重構 `joinPieces` 以外的切句邏輯（`splitForPlamo`、`splitHtmlForPlamo`、`webpage.js` 的 `joinGooglePieces` 皆不動）。
- 不更改非直播功能（網頁、反白、輸入框、影片字幕）的 PLaMo 錯誤碼與腳本處理，不改動設定頁 `plamo.noInstance*` 與系統匣 `ImtTray.cs`／`imt-tray.ps1` 的既有說明。
- 不改動 `translate.user.js` 外殼區段（`[shell-begin]…[shell-end]`），不升 `SHELL_VERSION`／`SHELL_NEEDED`，不改 `shell-hash.json`。
- 不搬移 `imt-lite/test/fixtures/` 內的非 `.js` 樣本檔（`.png`、`.jpg`、`.gif`、`.json`、`.ttml2`、`.py`、`web-types/*.html`），不修改 `plans/` 歷史計畫檔內容，不提交 `.claude/settings.json`，commit 訊息不加署名行。

## 風險與未知

1. **項目 2 全形標點邊界案例**：`CJK_TAIL_RE` 涵蓋漢字、假名、注音、CJK 標點（`\u3001-\u303F`）、全形標點（`\uFF01-\uFF0F` 等）、`…`、`—`、`ー`，但不含西文彎引號 `”`/`’`（避免把未翻譯的英文引句與後續英文黏在一起）；若簡體中文譯文以 `。”` 結尾，可能仍留一個空白，待另一台有模型檔的機器真機觀察是否需要額外微調。
2. **項目 3 舊腳本自動更新與真機重現**：本機實作階段若以「載入器自動更新」驗證 `0.15.41`，需注意設定頁背景檢查有 10 分鐘間隔（或需在 Tampermonkey 手動點安裝）；另以獨立暫時實例觸發真實 `no-instance` 時需確保 `IMT_TEST_MODE=1`、`IMT_RUN_DIR` 指向暫存目錄（如放一個同檔名資料夾卡住 `cleanupStale`，比照 `test/server-main.test.js:118`），避免影響正在運作的正式 8787 實例。
3. **項目 4 其他目錄下是否有意外符合 Node 預設規則的 `.js` 檔（未驗證）**：已確認 `imt-lite/test/` 內僅 82 個 `.test.js` 與 5 個將搬移的 `.js` 替身，但未逐一列出 `imt-lite/` 所有其他子目錄全部檔案；實作搬移後應先檢查 `imt-lite/` 下所有 `.js`/`.cjs`/`.mjs` 檔名，並以帶逾時的不帶檔名 `node --test` 與 `npm test` 逐項比對測試檔與案例數。
4. **項目 4 測試檔內部註解或字串拼接引用（未驗證）**：已清點 32 個測試檔直接引用 5 個替身的路徑，實作時仍應在搬移完成後對整個 `imt-lite/` 搜尋舊檔名與 `fixtures`，確認沒有遺漏的動態組裝路徑。

## 計畫審查紀錄
- Codex plan-review：needs-attention，1 條——原本的空白判斷式會把 U+2028／U+2029 當成一般空白刪掉。已改成只認半形空格、Tab、不換行空白、全形空白，並要求測試涵蓋 U+2028／U+2029 照放。
