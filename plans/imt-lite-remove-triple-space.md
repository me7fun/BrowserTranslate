# imt-lite 0.9.6「移除輸入框翻譯『連按三下空白』觸發方式」實作計畫

> Antigravity CLI 規劃草案（codex-dispatch plan-architect）。conversation：870ba672-4c8c-4060-8cd1-12c1c42fd8ce；產出：2026-12-07T15:52:39.051Z；耗時 532s。
> 草案僅供 Claude 審閱修訂，並需經 Codex plan-review 後才作為實作依據。
> 草案由 Antigravity 產出；Claude 審閱：範圍與做法照草案，沒有改動設計，只補了下面三點。**與正文衝突時以檔尾「審查後修訂」為準。**
> - 行號是出草案當時的，實作時以函式名為準。
> - 使用者現在的設定是快捷鍵 Alt+I；「不使用」選項保留的理由見目標第 3 點。
> - 實機驗收的「注音下連按三下空白」由自動化工具打不出輸入法，只驗一般輸入；注音那一項寫進「還沒驗」。

## 目標

放棄在注音輸入法下反覆失效的「連按三下空白」觸發方式，讓輸入框翻譯僅保留快捷鍵觸發（預設 `Alt+I`），以最小改動同步更新油猴腳本（`0.9.5` → `0.9.6`）、本機伺服器設定模組、設定頁、測試與進度文件：

1. **油猴腳本（`imt-lite/userscript/translate.user.js` → `0.9.6`）**：完整移除三下空白的設定鍵、常數、按鍵計數、輸入法等待邏輯（`imeEl`／`inp-ime`）與只為三下空白存在的輔助函式，保留所有與快捷鍵或寫作面板共用的基礎設施。標頭除 `@version` 外一字不動、檔案維持純 LF，檔案大小由目前 **488,581 位元組** 縮減約 **4,950–5,150 位元組**（約 4.8–5.0 KB，降至約 **483.5 KB**，低於載入器上限 524,288 位元組）。
2. **伺服器設定（`imt-lite/config.js`）**：移除 `input.triggerSpaces` 的預設值與布林驗證；明定向下相容規則——載入含舊鍵 `input.triggerSpaces` 的 `config.json` 時靜默丟棄而不報錯，且透過 `PUT /api/settings` 送來的已退役鍵 `input.triggerSpaces` 安靜忽略、不回 400（其他未知鍵照舊拒收）。
3. **設定頁（`imt-lite/settings.html`）**：移除「連按三下空白鍵翻譯」開關列與三語對應字典鍵，改寫提到三下空白的說明文字（包含 `inp.desc`、`inp.enabledDesc`、`inp.shortcutDesc`）。**決策：保留 `input.shortcut` 的 `'off'`（「不使用」）選項**，改寫說明使其比照寫作輔助明確告知「選『不使用』就等於不觸發（目前只有快捷鍵這一個入口）」，讓既有 `config.json` 存了 `"shortcut": "off"` 的使用者可無痛載入、不被靜默改回 `Alt+I`。
4. **自動化測試與文件**：區分刪除純測三下空白的測試、把借用三下空白觸發的測試改用快捷鍵保留，並補上「連按三下空白只打出三個空白、0 請求」「舊設定相容」「設定頁無該開關」等測試；更新 `plans/imt-lite-progress.md`。

### 現況（實際函式名與行號）

- **`imt-lite/userscript/translate.user.js`**（目前 10,882 行、488,581 位元組、純 LF）：
  - 版本：`@version`（L4）、`VERSION`（L33）。
  - 純邏輯段輸入框區（L3175–3426）：`INPUT_SPACE_GAP_MS`（L3186）、`DEFAULT_INPUT`（L3187）、`inputBlockOf`（L3200–3212，L3208 讀 `triggerSpaces`）、`inputSettingsView`（L3217–3235，L3230 帶 `triggerSpaces`）、`inputCacheView`（L3238–3241）、`inputSiteReason`（L3245–3253，L3250 判 `source === 'spaces'`）、`stripInputTrail`（L3262–3266）、`parseInputText`（L3331–3349）、`matchInputShortcut`（L3353–3362）；`pure` 匯出（L3958–3973，L3963 匯出 `INPUT_SPACE_GAP_MS`）。
  - 瀏覽器段 `startInput`（L10060–10870）：
    - 狀態：`composing`（L10125）、`spaceEl`/`spaceCount`/`spaceAt`/`imeEl`/`compEl`/`compV0`（L10127–10132）。
    - 欄位輔助：`caretAtEnd`（L10294–10300，僅 `onSpace` L10755 呼叫）；`eligible`（L10273）、`deepActive`（L10231）、`resolveField`（L10431）、`rebindJobEl`（L10462）、`stillValid`（L10470）。
    - 觸發與寫回：`onTrigger`（L10481–10503，帶 `source`/`ime`）、`begin`（L10505–10518，帶 `source`/`ime` 與 `diag('inp-trigger', ...)`）、`afterTick`（L10521–10564，L10524 容許尾端多一個半形或全形空白）、`send`（L10566–10598）、`write`（L10602–10642）、`replaceValue`（L10649–10692，給寫作面板共用）。
    - 事件處理：`resetSpaces`（L10726–10733，記 `inp-ime` `drop`）、`onKeyDown`（L10735–10749，L10743 進 `onSpace`）、`onSpace`（L10752–10775，記 `inp-ime` `wait`）、`onCompositionStart`（L10778–10788）、`onCompositionEnd`（L10792–10812，記 `inp-ime` `go`/`keep`/`reset`）、`onFocusIn`（L10814–10817）、`onPointerDown`（L10819–10822，僅呼叫 `resetSpaces()`）；監聽註冊（L10848–10855）。
  - 註：`startWrite`（L6939–7076）本身無三下空白，只透過 `inp.field` 共用 `eligible`/`deepActive`/`replaceValue`/`resolveField`；其組字保護採單行 `onCompositionStart() { composing = true; }`／`onCompositionEnd() { composing = false; }`（L7035–7036）。
- **`imt-lite/config.js`**（其餘 13 支伺服器 `.js` 檔均未引用 `triggerSpaces` 或 `INPUT_SHORTCUTS`）：
  - `INPUT_SHORTCUTS`（L19）、`defaultConfig().input`（L88–94，L91 為 `triggerSpaces: true`）、`validateSettings`（L320–330，L326 為 `checkBool(..., 'input.triggerSpaces', ...)`）、`sanitizePatch`（L375–407）、`loadOrCreateConfig`（L454–492）。
- **`imt-lite/settings.html`**（4,671 行，純 LF）：
  - `#page-input` 卡片內的 `sw-inp-spaces` 列（L941–949）、`INP_SWITCHES`（L3123–3126，L3125 為 `sw-inp-spaces`）、`INP_SHORTCUT_OPTIONS`（L3128–3135）。
  - 三語字典 `I18N`：`inp.desc`（L1614／L2126／L2638）、`inp.enabledDesc`（L1616／L2128／L2640，**三語尾句皆提到連按三下空白鍵**）、`inp.spacesTitle`（L1619／L2131／L2643）、`inp.spacesDesc`（L1620／L2132／L2644）、`inp.shortcutDesc`（L1622／L2134／L2646）、`field.input.triggerSpaces`（L1903／L2415／L2927）、`detail.input.triggerSpaces`（L1976／L2488／L3000）。

## 涉及檔案

- `imt-lite/userscript/translate.user.js`：升版 `0.9.6`、移除三下空白與相關 IME 邏輯、簡化 `inputSiteReason`/`onTrigger`/`begin`/`afterTick`/`onKeyDown`/`onCompositionStart`/`onCompositionEnd`。
- `imt-lite/config.js`：移除 `input.triggerSpaces` 預設與驗證，並實作舊 `config.json` 與 `PUT /api/settings` 的退役鍵安靜忽略。
- `imt-lite/settings.html`：移除 `sw-inp-spaces` 列與綁定、移除三語 4 個退役鍵、改寫三語 `inp.desc`/`inp.enabledDesc`/`inp.shortcutDesc`（維持純 LF）。
- `imt-lite/test/userscript-input-browser.test.js`：分類調整 32 支既有測試（刪 8、改快捷鍵 13、保留／小改 11），新增三下空白不觸發測試（一般輸入與輸入法組字各一）。
- `imt-lite/test/userscript-input-pure.test.js`：移除 `INPUT_SPACE_GAP_MS` 與 `triggerSpaces` 斷言，更新 `inputSiteReason` 與白名單忽略舊鍵測試。
- `imt-lite/test/userscript-static.test.js`：更新版本斷言（`0.9.6`）、修正 `onSpace` 切片守衛（L413）與版本殘留守衛（L228–229）。
- `imt-lite/test/userscript-browser.test.js`：更新內建版本斷言（L462）與載入器覆蓋版測試版本號（L2251–2817，`0.9.6`/`0.9.7`/`0.9.8` 遞增為 `0.9.7`/`0.9.8`/`0.9.9`）。
- `imt-lite/test/userscript-write-browser.test.js`：移除 `SETTINGS` 測試夾具中的 `triggerSpaces`（L480）及「自家模組防誤動」測試中的三下空白描述（L899–913）。
- `imt-lite/test/userscript-webpage-pure.test.js`：更新 `settingsCacheFrom` 斷言不再輸出 `input.triggerSpaces`（L682、L699）。
- `imt-lite/test/settings-i18n.test.js`：移除 `sw-inp-spaces` 與 `inp.spaces*` 斷言，補上設定頁無該開關與改寫後文案斷言。
- `imt-lite/test/config.test.js`：更新 `INPUT_DEFAULT` 與驗證測試，新增舊 `config.json` 帶 `triggerSpaces` 載入與 `sanitizePatch` 安靜忽略 `input.triggerSpaces` 測試。
- `imt-lite/test/security-and-api.test.js`：更新 `GET /api/settings` 的 `input` 形狀斷言（L319），新增 `PUT /api/settings` 送舊鍵 `input.triggerSpaces` 回 200 且不落盤測試。
- `plans/imt-lite-progress.md`：更新輸入框翻譯現況、「使用者已經決定的事」、「還沒驗到的」與「不修清單」第 29 條措辭。

## 步驟

### 1. 伺服器設定 `imt-lite/config.js`（移除鍵＋向下相容）

1. **`defaultConfig()`（L88–94）**：刪除 `triggerSpaces: true,`（L91）。`INPUT_SHORTCUTS`（L19）維持不變（保留 `'off'`）。
2. **`validateSettings(input)`（L320–330）**：刪除 L326 的 `checkBool(errors, 'input.triggerSpaces', inp.triggerSpaces);`，改為在 `else` 分支開頭加上 `delete inp.triggerSpaces;`。
   - 效果：`loadOrCreateConfig` 讀入既有含 `input.triggerSpaces: true/false` 的 `config.json` 時，經 `deepMerge` → `validateSettings` 後會安靜丟棄該鍵、不報錯、不改寫既有磁碟檔（照既有慣例），記憶體與 `GET /api/settings` 均不再含 `triggerSpaces`；下次任一設定儲存時磁碟檔自然清乾淨。
3. **`sanitizePatch(input)`（L383–403）**：在 `walk()` 裡唯讀欄位略過（L387）之後，對已退役路徑安靜忽略：
   ```js
   if (!prefix && (key === 'token' || key === 'claude')) continue; // 唯讀欄位：忽略
   if (p === 'input.triggerSpaces') continue; // 已退役欄位（0.9.6）：舊分頁送來時安靜忽略
   ```
   - 效果：還開著的舊版設定頁分頁若送 `PUT /api/settings` `{ input: { triggerSpaces: false } }` 或 `{ input: { triggerSpaces: false, targetLang: 'ja' } }`，伺服器回 `200 { ok: true, ... }`，不寫入 `triggerSpaces`、其餘合法欄位照常生效；其他未知欄位（如 `input.hotkey`、`write.triggerSpaces`、頂層 `triggerSpaces`）仍一律回 `400 INVALID_SETTINGS`。

### 2. 設定頁 `imt-lite/settings.html`（移除開關、更新三語文案、保留 `'off'`）

1. **HTML 與開關表**：
   - 刪除 `#page-input` 中 L941–949 整塊 `sw-inp-spaces` 的 `.imt-row`。
   - 刪除 `INP_SWITCHES`（L3125）裡的 `{ id: 'sw-inp-spaces', ... }` 項目，保留 `sw-inp-enabled`。
   - 保留 `INP_SHORTCUT_OPTIONS`（L3128–3135）的 `{ value: 'off', key: tk('inp.shortcutOff') }`（與 `WRT_SHORTCUT_OPTIONS` L3142–3147 對稱，確保 `config.json` 原本存了 `shortcut: "off"` 時下拉選單能正確顯示「不使用」而非空白或靜默改值）。
2. **三語字典 `I18N`（`zh-TW`、`en`、`ja` 必須完全同鍵）**：
   - **刪除 4 鍵 × 3 語**：`inp.spacesTitle`、`inp.spacesDesc`、`field.input.triggerSpaces`、`detail.input.triggerSpaces`（`settings-i18n.test.js` 會檢查未使用的非動態鍵與三語鍵一致）。
   - **改寫 3 鍵 × 3 語**（嚴格遵守既有禁詞守衛：不出現 `Esc`、`contenteditable`、`execCommand`、`setter`、`token`、`triggerSpaces`、`blockedSites`、`targetLang`、`keyCode`、`IME`）：
     - `inp.desc`（L1614／L2126／L2638）：拿掉三下空白，改為「打好字後按快捷鍵即換成譯文」。
     - `inp.enabledDesc`（L1616／L2128／L2640）：把開頭「按下觸發的按鍵」與尾句「請不要在那種欄位連按三下空白鍵」三語同步改為「快捷鍵」（保留 `Claude` 與密碼欄提醒）。
     - `inp.shortcutDesc`（L1622／L2134／L2646）：比照 `wrt.shortcutDesc`（L1638／L2150／L2662）改寫：
       - `zh-TW`：`在輸入框裡按這組鍵就翻譯；選「不使用」就等於不觸發（目前只有快捷鍵這一個入口）。`
       - `en`：`Press these keys in a box to translate. Choose "Don't use" to turn off triggering (the shortcut is the only way to trigger it for now).`
       - `ja`：`入力欄でこのキーを押すと翻訳します。「使わない」を選ぶと翻訳が起動しなくなります（今のところ起動方法はショートカットキーだけです）。`
   - 維持 `imt-lite/settings.html` 為純 LF（不可出現 `\r\n`）。

### 3. 油猴腳本 `imt-lite/userscript/translate.user.js`（升版 `0.9.6`＋移除三下空白）

1. **升版（標頭除 `@version` 外不動，維持純 LF）**：
   - L4：`// @version      0.9.5` → `0.9.6`；L33：`const VERSION = '0.9.5';` → `'0.9.6'`。
2. **純邏輯段與 `pure` 匯出**：
   - 刪除 `INPUT_SPACE_GAP_MS`（L3186）與 `pure` 匯出（L3963）。
   - `DEFAULT_INPUT`（L3187）、`inputBlockOf`（L3208）、`inputSettingsView`（L3230）：移除 `triggerSpaces`。
   - `inputSiteReason(hostname, view)`（L3245–3253）：拿掉 `source` 參數與 `source === 'spaces'` 分支，簡化為與 `writeSiteReason`（L3492–3499）同形：
     ```js
     function inputSiteReason(hostname, view) {
       const v = isObj(view) ? view : inputSettingsView(null);
       if (v.enabled === false) return 'off';
       if (siteDisabled(hostname, v.disabledSites)) return 'site-disabled';
       if (siteDisabled(hostname, v.blockedSites)) return 'site-blocked';
       if (typeof v.shortcut !== 'string' || v.shortcut === 'off') return 'trigger-off';
       return null;
     }
     ```
   - **確認共用而保留**：`stripInputTrail`（L3262，`parseInputText` L3332 與 `write` L10605 共用）、`isInputSpace`/`isInputSpaceNl`/`isAsciiLetter`/`isWhiteChar`（L3256–3259）、`parseInputText`、`matchInputShortcut`、`isEligibleInputMeta`、`validateInputResult`、`inputOutcome`。
3. **瀏覽器段 `startInput`（L10060–10870）**：
   - **刪除**：狀態 `spaceEl`/`spaceCount`/`spaceAt`/`imeEl`/`compEl`/`compV0`（L10127–10132）；函式 `caretAtEnd`（L10294–10300，僅 `onSpace` 使用）、`resetSpaces`（L10726–10733）、`onSpace`（L10752–10775）、`onPointerDown`（L10819–10822）與 `listen(win, 'pointerdown', onPointerDown, true)`（L10852）。
   - **簡化輸入法組字保護（保留共用、刪除三下空白 IME 邏輯）**：
     - 保留 `composing`（L10125）與 `compositionstart`/`compositionend` 監聽（L10849–10850），以防組字選字中誤觸快捷鍵（與 `startWrite` L7035–7036 一致，並守住 `userscript-static.test.js` L335）：
       ```js
       function onCompositionStart() { composing = true; }
       function onCompositionEnd() { composing = false; }
       ```
     - 同時移除全部三處 `diag('inp-ime', ...)`。
   - **簡化按鍵與觸發流程**：
     - `onKeyDown`（L10735–10749）：L10741 改為 `if (e.isComposing === true || composing) return;`；刪除 L10743（`Space` 分支）與 L10744（`resetSpaces();`）；L10747 呼叫 `onTrigger(e, el)`。
     - `onTrigger(e, el)`（L10481–10503）與 `begin(el, v0, pressed, known)`（L10505–10518）：拿掉 `source` 與 `ime` 參數、`j.source` 及診斷裡已成定值的 `source`/`ime`（`inp-skip` 記 `{ reason }`、`inp-trigger` 記 `{ chars: v0.length, known }`、`inp-send` 記 `{ chars, timeoutMs, langCode, split }`；並檢查 `inp-init` L10847 改呼叫兩參數 `inputSiteReason(location.hostname, cacheView)`，快捷鍵為 `'off'` 時自動回 `'trigger-off'`）。
     - `afterTick(j)`（L10521–10564）：保留 `setTimeout(..., 0)` 延一拍（守住 `setTimeout` 恰 2 處靜態守衛，並攔住 `!v.known` 未攔鍵時輸入字元的情況）；L10524 簡化為 `if (now !== j.v0) { cancel(j, 'typed'); return; }`；L10558 簡化為 `const why = !v.known ? 'no-input' : (inputSiteReason(location.hostname, v) || (v.shortcut !== j.pressed ? 'trigger-off' : ''));`。
   - **更新註解**：移除 L3178、L3243–3244、L10061、L10067、L10479–10480、L10520、L10737、L10740 中提到三下空白的註解，並保留 L10061 開頭 `// 輸入框翻譯（輸入框打好字`（符合 `userscript-static.test.js` L33 `INPUT_SECTION_MARK`）。
   - **確認不動**：`write`、`nativeWrite`、`replaceValue`、`resolveField`、`rebindJobEl`、`stillValid`、`undoUsable`/`doUndo`/`onUndoClick`/`onUndoKey`、`eligible`/`markPassword`/`samePasswordInForm`/`scanPasswords`/`onFocusIn`、回傳物件 `field`（L10863–10868）與整個 `startWrite`。

### 4. 更新與新增自動化測試

依「測試方式」逐檔修改既有測試並補齊新增測試（先確認 `imt-lite/test/userscript-input-browser.test.js` 的 32 支測試分類無遺漏）。

### 5. 更新進度文件 `plans/imt-lite-progress.md` 與上線流程

1. 更新「最後更新」與「現在做到哪」表格第 5 階段列，並新增 0.9.6 移除三下空白的段落（註明腳本位元組數、伺服器重啟與實機驗證結果）。
2. 更新「第五階段的進度」（L66）、「輸入框批次」（L108、L117 移除或標明注音三下空白待驗項已隨 0.9.6 取消）與「使用者已經決定的事」（補上放棄三下空白、只留快捷鍵的決定）。
3. 更新「還沒驗到的」（L301）：移除「注音輸入法下按三下空白原本沒反應…要使用者親手試」。
4. 檢查「Codex 審查提過、決定不修的」（L206–291）：確認全 49 條中沒有只與三下空白有關的條目；僅第 29 條（L259）措辭提到「按三下空白或快速鍵」，將其改為「按快速鍵」。
5. **遵循上線規則**（`plans/imt-lite-progress.md` L171–186）：在 `imt-web` 分支完成修改 → 跑過全部自動測試 → Codex 審查 → 併回 `main` 並推送 → **重啟本機伺服器**（因 `config.js` 與 `settings.html` 有改）→ 實機驗收（優先確認 Prime Video 字幕正常）；絕不把 `imt-lite/config.json`、`imt-lite/cache/` 或通行碼放進 git／log／回報。

## 測試方式

### 自動化測試指令與靜態檢核

- 執行全部自動測試：`cd imt-lite && npm test`（不可直接不帶檔名執行 `node --test`）。
- 檢查 `imt-lite/userscript/translate.user.js` 與 `imt-lite/settings.html` 皆為純 LF（0 個 `\r\n`），且 `translate.user.js` 位元組數減少至約 483.5 KB（≤ 524,288）。

### 既有測試修改與新增清單

1. **`imt-lite/test/userscript-input-browser.test.js`（共 32 支既有測試）**：
   - **夾具與輔助**：L442 `SETTINGS` 移除 `triggerSpaces: true`；刪除 `spaces3`（L472）與 G1 IME 輔助（L1336–1360），保留 `space` 與 `altI`（可留極簡組字輔助供新增測試用）。
   - **刪除（8 支，專測三下空白與 G1 三下空白 IME）**：L664（三下空白節奏）、L1362、L1413、L1432、L1465、L1507、L1528、L1628（全部 G1 測試）。
   - **改用 `altI` 觸發並保留（13 支）**：L539（主流程寫回＋`input.targetLang`＋原生 `Ctrl+Z`＋2 秒提示）、L634（精簡為驗證組字中 `isComposing` 與 `compositionstart`～`end` 擋 `Alt+I`、非組字 `keyCode: 229` 不擋 `Alt+I`）、L708（快照阻擋：`enabled:false`/`disabledSites`/`blockedSites`/`shortcut:'off'`，刪除 `triggerSpaces:false` 與交叉測試）、L740（冷快取／無快照／未配對）、L779（送出前重讀設定，移除「三下空白剛關」）、L905（保留延一拍內多打字取消 `typed` 的 `altI` 分支，移除半形／全形空白容許分支）、L930（等待期間失效條件）、L1014（寫回、截短、`maxlength`、原生 setter 備援）、L1083（備援復原 `Ctrl+Z`/`Cmd+Z`/按鈕/10 秒/Esc）、L1172（`sameLang`/XSS/各類錯誤）、L1251（同欄位 `busy`/換欄位 `replaced`）、L1315（隱私與診斷鍵；L1329 依 `inp-send` 診斷鍵調整）、L1578 & L1601（G2 欄位被網站替換接手與不接手，原值 `'你好  '` 改 `'你好'`）。
   - **保留／小改（11 支）**：L506（L509 監聽清單移除 `'pointerdown'`，並保留一般打字）、L532（不動）、L578（若拿掉 `source` 則更新 L589）、L617（移除 `spaces3`，保留 `altI` 的 `isTrusted: false`）、L818（移除各欄位 `spaces3` 呼叫，空輸入框改測 `altI` 不攔不送）、L873（移除 L900 `spaces3`）、L982（不動）、L1133（移除 L1156 `spaces3`）、L1226（不動）、L1275（不動）。
   - **新增測試（2 支）**：
     1. **一般輸入連按三下空白**：焦點在合格 `<input>`（已有文字），連續送出 3 次正常空白鍵（相隔 50ms）→ 3 次 `defaultPrevented` 皆為 `false`、欄位值多了三個空白（`'你好   '`）、0 筆請求、無 `inp-trigger`、無計時器、無提示宿主。
     2. **輸入法組字連按三下空白**：模擬微軟注音事件順序（`keydown(key:'Process', code:'Space')` → `compositionstart` → `input` 寫入 `' '` 或 `'\u3000'` → `compositionend`）連按 3 次 → 3 次皆不攔、欄位值多了三個空白、0 筆請求、無 `inp-trigger`、無 `inp-ime`。
2. **`imt-lite/test/userscript-input-pure.test.js`**：
   - L22–31：移除 `INPUT_SPACE_GAP_MS` 斷言（L26）並更新標題。
   - L33–78：移除 `triggerSpaces` 欄位斷言，並在 `inputBlockOf` 補測「舊設定／舊快照帶 `triggerSpaces: false` 時會被白名單靜默丟棄」。
   - L80–93：`inputSiteReason` 改為兩參數呼叫，驗證 `enabled:false` → `'off'`、`disabledSites` → `'site-disabled'`、`blockedSites` → `'site-blocked'`、`shortcut:'off'` → `'trigger-off'`。
3. **`imt-lite/test/userscript-static.test.js`**：
   - L87：`h.version` 改為 `['0.9.6']`。
   - L228–229：將 L228 改為斷言 `/0\.9\.6/g` 出現 2 次（標頭與 `VERSION`）；L229 改在過濾掉 `//` 註解行後的程式碼檢查 `/0\.9\.[0-5]/g` 為 0 次（避免誤踩反白串流 L3109/L9796/L9808 的歷史註解，而無需改動無關段落）。
   - L313：`diagLines.length >= 12`（刪除 3 處 `inp-ime` 後剩 29 處，仍通過）；L335（`e.isComposing === true || composing`）與 L338（`setTimeout` 恰 2 處）持續通過。
   - L413（寫作輔助靜態守衛）：原本用 `inp.indexOf('function onSpace')` 切出 `onKeyDown`，因 `onSpace` 已刪除，改用下一個函式標記 `inp.indexOf('function onCompositionStart')`。
   - 新增靜態守衛：確認 `SOURCE` 不含 `INPUT_SPACE_GAP_MS`、`triggerSpaces`、`inp-ime`、`caretAtEnd`。
4. **`imt-lite/test/userscript-browser.test.js`**：
   - L462：`data-imt-userscript` 改為 `'0.9.6'`。
   - L2251–2817：載入器覆蓋版測試的版本號全面遞增 1 個 patch（`'0.9.6'` → `'0.9.7'`、`'0.9.7'` → `'0.9.8'`、`'0.9.8'` → `'0.9.9'`），使其維持大於 `BUILTIN = '0.9.6'`。
5. **`imt-lite/test/userscript-write-browser.test.js`**：
   - L480：`SETTINGS` 移除 `triggerSpaces: true`；L899–913 移除「三下空白」敘述（可保留或移除 L905 按三下空白）。
6. **`imt-lite/test/userscript-webpage-pure.test.js`**：
   - L682 保留輸入裡的 `triggerSpaces: false`（順便驗證舊鍵被丟棄），L699 預期輸出 `settingsCacheFrom(s).input` 移除 `triggerSpaces: false`。
7. **`imt-lite/test/settings-i18n.test.js`**：
   - L1682 `INP_SAMPLE` 移除 `triggerSpaces: false`；L1687 `INP_UI_KEYS` 移除 `'inp.spacesTitle'`、`'inp.spacesDesc'`。
   - L1715–1717、L1726 移除 `ime` 與 `inp.spacesDesc` 斷言；新增斷言：三語的 `inp.desc`/`inp.enabledDesc`/`inp.shortcutDesc` 不再提到三下空白，且 `inp.shortcutDesc` 明確說明選「不使用」就不會觸發；新增斷言：`markup` 不含 `sw-inp-spaces` 與 `lbl-inp-spaces`，`I18N` 三語都不含 `inp.spacesTitle`/`inp.spacesDesc`/`field.input.triggerSpaces`/`detail.input.triggerSpaces`。
   - L1813、L1817、L1859：`renderInput()` 與 `INP_SWITCHES` 斷言只剩 `'sw-inp-enabled'`。
8. **`imt-lite/test/config.test.js`**：
   - L999 `INPUT_DEFAULT` 移除 `triggerSpaces: true`；L1069 改只測 `['enabled']`；L1117 移除 `triggerSpaces: false`；L1142 移除 `{ input: { triggerSpaces: 1 } }`。
   - 新增測試：
     1. 舊 `config.json` 帶有 `input.triggerSpaces: true`（與 `false`）時，`loadOrCreateConfig` 正常載入不丟錯、記憶體與 `toPublicSettings` 不含 `triggerSpaces`、既有磁碟檔不被主動改寫；且既有 `input.shortcut: 'off'` 原樣保留。
     2. `sanitizePatch` 收到 `{ input: { triggerSpaces: true } }` 或 `{ input: { triggerSpaces: false, targetLang: 'ja' } }` 時回 `errors: []` 且 `patch.input` 不含 `triggerSpaces`；送 `{ write: { triggerSpaces: true } }` 或頂層 `{ triggerSpaces: true }` 仍拒絕。
9. **`imt-lite/test/security-and-api.test.js`**：
   - L319：`GET /api/settings` 的 `settings.input` 移除 `triggerSpaces: true`。
   - 新增測試：`PUT /api/settings` 送 `{ input: { triggerSpaces: false } }` 與 `{ input: { triggerSpaces: true, targetLang: 'ja' } }` 皆回 `200`、回應與磁碟 `config.json` 都不含 `triggerSpaces`、合法的 `targetLang` 照常寫入。

### 實機人工驗證（Windows Edge＋重啟後的本機伺服器，待上線後執行，未驗證）

1. **設定頁**：重啟伺服器後開 `http://127.0.0.1:8787/settings#input`，確認「連按三下空白鍵翻譯」開關已移除；切換繁中／英／日三語確認 `inp.desc`、`inp.enabledDesc`、`inp.shortcutDesc` 無三下空白字樣且快捷鍵「不使用」說明清楚。
2. **一般英文輸入連按三下空白**：在一般網站輸入框輸入英文後快速連按三下空白，確認欄位只多出三個空白、不送任何翻譯請求、無提示跳出（注音輸入法下同理）。
3. **快捷鍵翻譯照常**：在輸入框打字後按 `Alt+I`（含 `//` 分割、`/ja` 語言代碼、`Ctrl+Z` 還原），確認照常翻譯與寫回。
4. **Prime Video 字幕照常**：開啟 Prime Video 影片頁面確認腳本更新至 `0.9.6`、雙語字幕與懸浮球正常、無診斷錯誤。

## 不做什麼

- 不改動輸入框翻譯快捷鍵的預設值（維持 `Alt+I`）與可用清單（維持 `INPUT_SHORTCUTS` 含 `'off'`）。
- 不改動輸入框翻譯的其餘行為：`//` 分割、`/ja` 等語言代碼、密碼與敏感欄位排除、延一拍防誤寫、`execCommand('insertText')`＋原生 setter 備援、`Ctrl+Z`／10 秒復原按鈕、欄位被網站替換時 `resolveField` 接手、Prime Video 播放器與全螢幕排除。
- 不改動寫作面板（`Alt+W`、`startWrite`）、網頁文字翻譯（`startWebpage`）、反白翻譯（`startSelection`）與字幕翻譯的任何行為或無關註解。
- 不改動伺服器 `imt-lite/input.js`、`imt-lite/server.js` 路由與提示詞，也不做機會性重構。

## 風險與未知

- **新伺服器＋舊腳本過渡期**：伺服器重啟後 `GET /api/settings` 不再回傳 `input.triggerSpaces`。在瀏覽器載入器抓到 `0.9.6` 之前的幾分鐘（載入器每 10 分鐘查一次更新，或切頁重整兩次生效），舊版 `0.9.5` 腳本讀不到 `triggerSpaces` 時會套用自身預設 `true`，因此該期間三下空白在一般輸入下仍會動作；待載入器換上 `0.9.6` 後即消失，此過渡行為可接受。
- **先前把快捷鍵設為「不使用」的使用者**：若某使用者的 `config.json` 原本是 `triggerSpaces: true` 搭配 `shortcut: "off"`，升級後仍保留 `shortcut: "off"`，輸入框翻譯不會有任何觸發方式（不會報錯，也不會默默啟用 `Alt+I` 干擾其他操作）；使用者需至設定頁自行挑選一組快捷鍵（設定頁說明已明示）。
- **寫作面板與輸入框模組的耦合檢查**：`startWrite` 依賴 `startInput` 回傳的 `inp.field`（`eligible`/`deepActive`/`replaceValue`/`resolveField`），且 `userscript-static.test.js` L413 原本以 `function onSpace` 定位 `onKeyDown` 結尾；實作時須確保 `inp.field` 與 `onCompositionStart` 位置不受破壞。
- **既有 `settings.html` 換行風險**：Windows 編輯器若將 `imt-lite/settings.html` 存成 CRLF，會導致 `settings-i18n.test.js` 萃取函式失敗；改完須驗證 `translate.user.js` 與 `settings.html` 皆無 CR（`0x0d`）。
- **實機輸入法行為（未驗證）**：本計畫於唯讀規劃階段完成，尚未在 Windows Edge 實機執行微軟注音／英文輸入、設定頁三語畫面與 Prime Video 字幕回歸驗證，須於併回 `main` 並重啟伺服器後補驗。

## 審查後修訂（與上面衝突時，以這一段為準）

Codex 審計畫 1 次，5 點，全部採納。

### A. 相容期：設定回應固定帶 `input.triggerSpaces: false`（取代「風險」第一點與步驟 1 的相關文字）

- 問題：瀏覽器裡還沒更新的舊腳本（0.9.5）讀不到 `input.triggerSpaces` 時會用自己的預設值 `true`，三下空白會繼續動作，原本關掉的人甚至會被重新打開；已經開著的分頁可能一直跑舊版。
- 做法：伺服器給腳本與設定頁的設定回應（`GET /api/settings`，以及腳本實際讀設定用的任何端點——實作時先找出腳本讀的是哪一個）在 `input` 裡**固定**帶 `triggerSpaces: false`。這個值不存檔、不能改、不出現在 `defaultConfig()`、不經過驗證；只是在輸出時補上。舊腳本一讀到就停用三下空白，不用等它更新。
- 新腳本（0.9.6）不讀這個鍵（`inputBlockOf` 的白名單會丟掉它）；設定頁也不顯示。
- 測試改成：`GET /api/settings` 的 `settings.input.triggerSpaces === false`（不管 `config.json` 裡存的是 `true`、`false` 或沒有）；存檔之後磁碟上的 `config.json` 不含 `triggerSpaces`；新腳本的 `settingsCacheFrom(...).input` 不含 `triggerSpaces`。正文測試清單裡「回應不含 `triggerSpaces`」的斷言都照這條改。
- 這個補上的鍵之後可以拿掉（等所有分頁都換成 0.9.6 以後）；在進度檔記一筆。

### B. `sanitizePatch` 的例外只認巢狀的那一個鍵

- 條件寫成 `prefix === 'input' && key === 'triggerSpaces'`，不要用串起來的路徑字串比對（頂層字面鍵 `"input.triggerSpaces"` 串出來的路徑一樣）。
- 測試加：頂層 `{ "input.triggerSpaces": false }` 仍回 400。

### C. 載入時不會因為舊鍵而寫檔

- 明定：丟掉舊鍵這件事本身不觸發寫入。`loadOrCreateConfig` 原本「通行碼缺失時補發並寫檔」的行為不變（那時舊鍵會順便被清掉，屬正常）。
- 「不改寫磁碟」的測試，夾具要帶有效的通行碼。

### D. 瀏覽器測試的分類以實際檔案為準

- 正文列的行號與支數（32 支裡只點到 30 支）不可靠。實作時先列出 `test/userscript-input-browser.test.js` 全部測試的名稱，逐一歸類（刪除／改用快捷鍵／不動），把清單寫進回報；刪掉 `spaces3` 之後整個測試目錄不可以再有引用。

### E. 不訂腳本要縮小多少

- 驗收只看：腳本檔沒有 CR、位元組數 ≤ 524,288。實際大小記進進度檔即可，不為了湊數字多刪或少刪。

## 計畫審查紀錄

- Antigravity 出草案 → Claude 審閱（設計未改）→ Codex plan-review 1 次（needs-attention，5 點）→ 全部採納如上。
