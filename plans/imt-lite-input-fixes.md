# imt-lite 0.9.3「輸入框批次」修正計畫

> Antigravity CLI 規劃草案（codex-dispatch plan-architect）。conversation：57c44516-7892-43bf-a136-1d4037b6e30b；產出：2026-12-07T11:16:12.872Z；耗時 495s。
> 草案僅供 Claude 審閱修訂，並需經 Codex plan-review 後才作為實作依據。
> 需求：為 imt-lite（油猴腳本 imt-lite/userscript/translate.user.js、設定頁 imt-lite/settings.html、伺服器 imt-lite/config.js）寫一份「輸入框批次」修正計畫（腳本升 0.9.3）。格式：目標、涉及檔案、步驟、測試方式、不做什麼。只規劃，不改檔。 G1（真 bug，已有真機證據）：注音輸入法開著時，輸入框翻譯的「快速按三…

## 目標

以最小改動完成 `imt-lite` 0.9.3 批次修正（油猴腳本由 `0.9.2` 升至 `0.9.3`，維持檔案大小 ≤ 524,288 位元組、目前 451,741 位元組；`imt-lite/settings.html` 維持 LF 換行）：

1. **G1（輸入法三下空白）**：修正微軟注音／日文 IME 開啟時，快按三下空白鍵因 `compositionstart` 歸零計數而無法觸發輸入框翻譯的問題，並支援等待第三下組字結束（`compositionend`）後再去尾端半形／全形空白（`U+3000`）送譯、正確寫回與復原，且維持無輸入法時的既有行為與測試。
2. **G2（輸入框被替換時接手）**：當原本記下的欄位已脫離文件（`isConnected === false`）時，在頁面上尋找唯一一個合格且內容相等的替身欄位接手；寫作面板插入與輸入框翻譯共用同一套判斷，原欄位仍在文件上時不尋替身。
3. **G3（模型選單排序）**：設定頁所有模型下拉選單改為由強到弱：`Opus → Sonnet → Haiku`。
4. **G4（思考開關 Haiku 慢速提醒）**：在設定頁網頁翻譯、反白翻譯、寫作輔助三個「思考」開關說明補上繁中／英／日提醒：Haiku 開思考常需 10–30 秒，反白翻譯可能逾時。
5. **G5（按鈕段落在僅顯示譯文時藏原文）**：單獨成段的按鈕於 `displayMode === 'translation'` 時改以 `.imt-lite-src-hidden` 藏掉實際帶字的子元素（`src !== P.el`），不使用 `data-imt-tr-only`（`font-size: 0`），直接文字節點按鈕（`src === P.el`）維持現狀，還原零殘留。
6. **G6（寫作面板開啟且焦點在網頁輸入框時的快速鍵攔截）**：確認並補齊 `Alt+W` 重開／關閉路徑中 `keydown` 漏掉 `preventDefault()` 的分支，補上自動化測試。

## 涉及檔案

- `imt-lite/userscript/translate.user.js`：版本號（`0.9.3`）、G1（`startInput` 組字與三下空白）、G2（`startInput` 的 `resolveField` 與 `startWrite` 的 `insertResult`）、G5（`startWebpage` 的 `applyTranslation`／`removeTr`／`isHiddenEl`）、G6（`startWrite` 的 `onKeyDown`／`onTrigger`）。
- `imt-lite/config.js`：G3（`ALLOWED_MODELS` 順序）。
- `imt-lite/settings.html`：G3（`MODEL_LABELS` 備援順序）、G4（`I18N` 的 `webpage.thinkingDesc`、`sel.thinkingDesc`、`wrt.thinkingDesc` 三語文案；**必須保持 LF**）。
- `imt-lite/test/userscript-static.test.js`：版本斷言與 `inp.field` 靜態守衛更新。
- `imt-lite/test/userscript-browser.test.js`：內建版本斷言與載入器覆蓋版本號更新。
- `imt-lite/test/userscript-input-browser.test.js`：新增 G1（注音／日文 IME 半形與全形空白、選字歸零、寫回與復原）與 G2（欄位替換唯一／多個／原欄位未離頁）測試。
- `imt-lite/test/userscript-write-browser.test.js`：新增 G2（插入時欄位替換）與 G6（面板開啟、焦點在網頁輸入框按 `Alt+W` 時 `defaultPrevented` 與欄位值不變）測試。
- `imt-lite/test/userscript-webpage-browser.test.js`：新增 G5（僅顯示譯文時按鈕內帶字子元素隱藏、圖示保留、直接文字節點按鈕不藏、還原零殘留、`MutationObserver` 重掃不誤判）測試。
- `imt-lite/test/security-and-api.test.js`：更新 `GET /api/settings` 的 `meta.allowedModels` 順序斷言。
- `imt-lite/test/settings-i18n.test.js`：更新 G4 既有數字／文案斷言，新增 G3（選項順序）與 G4（三語提醒）斷言。
- `imt-lite/test/config.test.js`：新增 G3（`ALLOWED_MODELS` 順序與預設值不變）斷言。

## 步驟

### 1. 腳本升版 `0.9.3`

- 在 `imt-lite/userscript/translate.user.js` 將第 4 行 `// @version      0.9.2` 改為 `0.9.3`，並將第 33 行 `const VERSION = '0.9.2';` 改為 `'0.9.3'`（符合 `test/userscript-static.test.js` L103–131 標頭守衛與 L212 版本出現次數守衛）。

### 2. G1：修正輸入法開啟時的三下空白（`imt-lite/userscript/translate.user.js` 的 `startInput`）

- **`onCompositionStart` 與 `onCompositionEnd`（L10105–10112）**：
  - `onCompositionStart()` 只設 `composing = true`，**移除**原本的 `resetSpaces()`。
  - `onCompositionEnd(e)` 設 `composing = false`；檢查本次送出的字元是否為單一空白：`const isOneSpace = !!e && (e.data === ' ' || e.data === '\u3000');`。不是單一空白時才呼叫 `resetSpaces()`。
  - 真正在組字／選字時按鍵，`onKeyDown`（L10077）的 `if (e.isComposing === true || composing) { resetSpaces(); return; }` 維持不變，照舊歸零。
- **第三下空白為輸入法送出時，等該次 `compositionend` 才開始翻譯**：
  - 注意兩處既有測試限制：`test/userscript-static.test.js` L315 明確斷言 `!/keyCode/.test(code)`，且 `test/userscript-input-browser.test.js` L654 會送出 `{ key: ' ', code: 'Space', keyCode: 229 }` 而**不發** `compositionstart`/`compositionend`。
  - 採無 `keyCode`、同時相容兩者的做法：
    1. 在 `onTrigger`／`begin` 傳入 `waitComp = (source === 'spaces' && e.key === 'Process')`（實機只錄到 Edge＋微軟注音送 `key === 'Process', code === 'Space'`；日文輸入法沒有實機紀錄）。若 `waitComp` 為真，不直接排 `setTimeout(afterTick, 0)`，而是記錄 `j.waitComp = true` 等待 `onCompositionEnd`；若 `waitComp` 為假，維持現有 `setTimeout(g(() => afterTick(j), 'inp-tick'), 0)`（不增加 `setTimeout` 數量，符合 `userscript-static.test.js` L320 恰為 2 處的守衛）。
    2. 在 `afterTick(j)` 開頭補一個保護：若 `composing` 此刻為 `true`（涵蓋 `key !== 'Process'` 卻已進入組字的瀏覽器），將 `j.waitComp = true` 並返回，改等 `onCompositionEnd` 續跑。
    3. 在 `onCompositionEnd(e)`：若目前有 `job && job.waitComp`，先清掉 `job.waitComp = false`；若 `isOneSpace` 為真，直接呼叫 `afterTick(job)`（此時三個空白皆已進入欄位，且 `now === j.v0 + ' '` 或 `j.v0 + '\u3000'` 符合 L9865）；若不是單一空白，呼叫 `cancel(job, 'typed')`。
    4. 若 `job && job.waitComp` 期間收到非空白按鍵（`onKeyDown`）、指標點擊（`onPointerDown`）或 `blur`（或下次觸發），以 `cancel(job, 'typed')`／既有 `abortJob('replaced')` 清理，避免掛住。
- **去空白、寫回與復原確認**：
  - `stripInputTrail`（L3138）與 `parseInputText`（L3207）已支援去掉結尾連續半形空白、Tab 與全形空白 `U+3000`，不需更動。
  - `afterTick`（L9865）已接受 `now === j.v0 || now === `${j.v0} ` || now === `${j.v0}\u3000``，並在 `j.v1 = now` 後令 `j.editsBase = j.edits`。
  - `write()`（L9946、L9958）已將 `before = stripInputTrail(j.v1)`（備援復原回不含結尾空白的原文），並以 `setSelectionRange(p.replaceStart, String(el.value).length)` 連同三個空白一併替換為譯文。
  - **額外檢查**：在 `onTrigger`（L9826–9828）檢核 `parseInputText(v0, ...)` 時，前兩下 IME 空白已進欄位，`v0` 結尾已有兩個空白，仍可正確抽出原文（不含全形／半形空白）。

```js
function onCompositionStart() { composing = true; }
function onCompositionEnd(e) {
  composing = false;
  const isOneSpace = !!e && (e.data === ' ' || e.data === '\u3000');
  if (!isOneSpace) resetSpaces();
  if (job && job.waitComp) {
    const j = job; j.waitComp = false;
    if (isOneSpace) afterTick(j); else cancel(j, 'typed');
  }
}
```

### 3. G2：共用欄位替身解析 `resolveField`（`imt-lite/userscript/translate.user.js`）

- **在 `startInput` 新增 `resolveField(el, expectedValue)`**：
  - 若 `!el || el.nodeType !== 1` 回傳 `null`。
  - 若 `el.isConnected !== false` 直接回傳 `el`（原欄位仍在頁面上時**絕不**尋找替身，值變動照舊拒絕）。
  - 僅在 `el.isConnected === false` 時，掃描目前文件的候選欄位（`doc.querySelectorAll('input, textarea')`，必要時同步走訪已開啟的 open shadow root，排除自有宿主 `INPUT_HOST_ID`/`WRITE_HOST_ID`），篩選條件為 `eligible(cand) && String(cand.value) === expectedValue`。
  - 恰好找到 1 個（`matches.length === 1`）才回傳該元素；0 個或 ≥ 2 個皆回傳 `null`。
- **接入 `startInput`（輸入框翻譯）**：
  - 新增內部小函式 `rebindJobEl(j, next)`：將舊 `j.el` 上的 `'input'` 監聽 `j.onEdit` 移除、改掛到 `next`，並更新 `j.el = next`。
  - 在 `afterTick(j)`（L9864 之前）：若 `j.el.isConnected === false`，依序嘗試以 `j.v0`、`j.v0 + ' '`、`j.v0 + '\u3000'` 呼叫 `resolveField`（若命中唯一替身且符合 `now` 檢查則呼叫 `rebindJobEl(j, next)`），避免元件在第三下與 `afterTick` 間被替換。
  - 在 `stillValid(j)`（L9816–9819）：若 `j.el.isConnected === false`，先以 `resolveField(j.el, j.v1)` 找替身；找到唯一替身且 `deepActive() === next` 時呼叫 `rebindJobEl(j, next)`，再照既有規則驗證 `location.href === j.href && eligible(j.el) && deepActive() === j.el && String(j.el.value) === j.v1 && j.edits === j.editsBase`。
- **接入 `startWrite`（寫作面板插入）**：
  - 在 `startInput` 回傳的 `field` 物件加上 `resolveField: g(resolveField, 'inp-field-resolve')`。
  - 在 `startWrite` 的 `insertResult()`（L6711–6739）：檢查前先以 `const el = tg.el.isConnected !== false ? tg.el : (tools.resolveField ? tools.resolveField(tg.el, tg.value) : null);` 解析目標；若 `!el` 則照既有路徑記錄 `diag('wrt-insert', { ok: false, reason: 'changed', stage: 'check' })` 並顯示 `wrtInsertChanged`；若解析出替身，更新 `tg.el = el` 後再執行多行檢查（`tagOf(tg.el) === 'INPUT'`）、資格與值檢查、`tg.el.focus({ preventScroll: true })` 及 `tools.replaceValue(tg.el, str, tg.value)`。

### 4. G3：模型下拉順序改為 `Opus → Sonnet → Haiku`（`imt-lite/config.js`、`imt-lite/settings.html`）

- 修改 `imt-lite/config.js` L9：
  `const ALLOWED_MODELS = Object.freeze(['opus', 'sonnet', 'haiku']);`
- 修改 `imt-lite/settings.html` L3013 備援鍵順序：
  `var MODEL_LABELS = { opus: 'Opus', sonnet: 'Sonnet', haiku: 'Haiku' };`（確保 `meta.allowedModels` 缺席時 `Object.keys(MODEL_LABELS)` 順序一致）。
- **對驗證與預設值的影響評估**：
  - **預設值無影響**：`defaultConfig().models`（`config.js` L39）皆明確寫死 `'haiku'`／`'sonnet'`／`'opus'`，未以 `ALLOWED_MODELS[0]` 取預設值。
  - **驗證邏輯無影響**：`config.js` L239 的 `checkEnum` 與 `claude.js` L175 皆使用 `.includes()` 檢查集合成員，順序不影響合法性判斷；唯一變化是驗證錯誤訊息 `必須是下列其中之一：${list.join('、')}` 的列舉順序變為 `opus、sonnet、haiku`，既有測試無寫死該列舉順序的斷言。
  - **設定頁全選單一致**：`server.js` L561 以 `allowedModels: [...ALLOWED_MODELS]` 傳出，`settings.html` L4272–4274 依序填入所有 `modelDropdowns[task]`，故網頁、反白、輸入框、寫作、字幕、對照表等全部下拉選單同步更新。

### 5. G4：三個「思考」開關說明補上 Haiku 慢速提醒（`imt-lite/settings.html`）

- 僅更新以下 3 個鍵 × 3 種語言（`zh-TW`、`en`、`ja`），**不動 `sub.thinkingDesc`**，並嚴格遵守 `test/settings-i18n.test.js` 的禁詞檢查（不可出現 `token`、`MAX_THINKING`、`extended thinking`、`倍`/`x`/`×`、`品質`/`better`/`quality`/`精度`、`trigger`/`context` 等詞）：
  1. `webpage.thinkingDesc`（L1541、L2047、L2553）：在原有說明後補上 Haiku 開思考常需 10–30 秒的提醒（保留既有 `2`、`4` 兩數字，加入 `10`、`30`）。
  2. `sel.thinkingDesc`（L1587、L2093、L2599）：在原有說明後補上選 Haiku 又開思考會很慢、常需 10–30 秒且反白翻譯可能逾時的提醒。
  3. `wrt.thinkingDesc`（L1627、L2133、L2639）：在原有說明後補上選 Haiku 又開思考會很慢、常需 10–30 秒的提醒。
- 文案範例方向：
  - `zh-TW`（`sel.thinkingDesc` 尾段）：`模型選 Haiku 又開思考會很慢，常要 10–30 秒，反白翻譯可能逾時。`（網頁／寫作版略去或依上下文調整「反白翻譯可能逾時」，或依需求三處統一寫明反白翻譯可能逾時）。
  - `en`：`Pairing Haiku with thinking is very slow—often 10–30 seconds—and selection translation may time out.`
  - `ja`：`Haiku で思考をオンにすると非常に遅く、10～30 秒ほどかかることが多く、選択翻訳がタイムアウトする場合があります。`
- 編輯 `imt-lite/settings.html` 後務必確認換行維持純 LF（0 個 `\r\n`）。

### 6. G5：按鈕段落在僅顯示譯文時藏掉帶字元素（`imt-lite/userscript/translate.user.js` 的 `startWebpage`）

- **段落紀錄擴充**：在 `register()`（L7387）為 `P` 增加 `hiddenEl: null` 欄位；不動 `classify(P)`（L7379）的 `P.mixed`（按鈕仍維持 `mixed = true`，保證絕不走 `data-imt-tr-only`／`font-size: 0`）。
- **套用譯文（`applyTranslation`，L7476–7486）**：
  - 原有 `if (v.displayMode === 'translation' && !P.mixed)` 區塊不動。
  - 新增 `else if (v.displayMode === 'translation' && WEB_CONTROL_TAGS.has(tagOf(P.el)) && src && src !== P.el)` 分支：
    - 對 `src` 加上 `.imt-lite-src-hidden`（`display: none !important;`），記錄 `P.hiddenEl = src` 與 `P.hidden = true`。
    - 若 `src === P.el`（文字是按鈕的直接文字節點），條件不成立，維持現狀不藏。
- **避免 `MutationObserver` 重掃誤判空文字（關鍵細節）**：
  - `isHiddenEl(el)`（L7193–7197）會因 `cs.display === 'none'` 判定為隱藏；若按鈕內有其他兄弟節點變動觸發 `onParaChanged(P)`（L7851），`extractPara(P.el, ...)` 會把被我們加上 `.imt-lite-src-hidden` 的 `src` 略過，誤判成文字被清空。
  - 修正方式：在 `isHiddenEl(el)` 開頭加入 `if (el.classList && typeof el.classList.contains === 'function' && el.classList.contains('imt-lite-src-hidden')) return false;`（該 class 僅由本腳本加在原本可見的元素上，還原時全數移除）。
- **零殘留還原（`removeTr`，L7529–7539）**：
  - 若 `P.hiddenEl` 存在，呼叫 `P.hiddenEl.classList.remove('imt-lite-src-hidden')` 並重設 `P.hiddenEl = null`。
  - `sweepPage()`（L7554）原本就會清除頁面上所有 `.imt-lite-src-hidden`，天然涵蓋漏網元素。

### 7. G6：確認並補齊寫作面板開啟時的 `Alt+W` 攔截（`imt-lite/userscript/translate.user.js` 的 `startWrite`）

- **現況查核結果**（L6798–6864）：
  - 面板開啟且焦點在面板內（`fromHost(e) === true`）：`onPanelKey`（L6808–6810）有呼叫 `prevent(e)` 與 `stopNow(e)`，即使 `e.repeat === true` 也會攔住預設行為。
  - 面板開啟但焦點在網頁輸入框（`fromHost(e) === false`）：走 `onKeyDown` → `onTrigger`（L6840–6864）。在 `v.known === true` 路徑（L6857–6860）**已有** `prevent(e)` 與 `stopNow(e)`，但存在兩處缺口：
    1. **缺口 A（`open === true && !v.known`）**：L6851 先執行 `closePanel('reopen', false)`，若剛好設定快照遺失／讀取失敗（`v.known === false`），L6863 進 `askThenOpen` 時未呼叫 `prevent(e)` 與 `stopNow(e)`。
    2. **缺口 B（`e.repeat === true`）**：L6820 在判斷快捷鍵前直接 `if (e.isTrusted !== true || e.repeat === true) return;`，若按住 `Alt+W` 觸發重複 `keydown`，重複事件未被 `prevent(e)`，可能把字元打進網頁輸入框。
- **最小修補**：
  - 在 `onKeyDown`（L6820）：先判斷 `if (e.isTrusted !== true) return;`，若匹配寫作快速鍵再處理 `e.repeat === true`——當 `open` 或已知設定啟用且該鍵符合目前設定快速鍵時仍呼叫 `prevent(e)` 與 `stopNow(e)`，但不重複觸發 `onTrigger`（或把 `e.repeat` 檢查移進 `onTrigger` 在 `matchWriteShortcut` 與 `v.known`/`open` 核對之後）。
  - 在 `onTrigger`（L6851）：若 `wasOpen`（面板原本是開著的）進入重開流程，不論 `v.known` 是否為真皆呼叫 `prevent(e)` 與 `stopNow(e)`（因為面板已開代表此頁寫作輔助已啟用），同時不違反 `test/userscript-static.test.js` L371–377 的按鍵監聽守衛。

## 測試方式

### 自動化測試指令與基本檢核

- 執行全部單元與假瀏覽器測試（Windows＋Node 內建測試執行器）：
  `cd imt-lite && npm test`（基準 1057 項須全過，加上本次新增測試皆須通過）。
- 檢查 `imt-lite/userscript/translate.user.js` 檔案位元組數 ≤ 524,288。
- 檢查 `imt-lite/settings.html` 不含任何 CRLF（`\r\n`）。

### 須修改的既有測試斷言（逐條列出）

1. `imt-lite/test/userscript-static.test.js`
   - **L87**：`assert.deepEqual(h.version, ['0.9.2']);` → `['0.9.3']`。
   - **L212**：`(SOURCE.match(/0\.9\.2/g) || []).length` 為 `2` → 改為比對 `/0\.9\.3/g` 為 `2`。
   - **L213**：`(SOURCE.match(/0\.9\.[01]/g) || []).length` 為 `0` → 改為 `/0\.9\.[012]/g` 為 `0`。
   - **L399**：`field: { eligible: ..., deepActive: ..., replaceValue: ... }` 正則守衛補上 `resolveField: g\(resolveField, 'inp-field-resolve'\),`。
2. `imt-lite/test/userscript-browser.test.js`
   - **L462**：`assert.equal(us.VERSION, '0.9.2');` → `'0.9.3'`。
   - **L2251–2817**（載入器測試覆蓋版版本號，須維持大於 `BUILTIN = '0.9.3'`）：`overrideRecord` 預設參數 `'0.9.3'` 與各處測試字面值 `'0.9.3'` → `'0.9.4'`、`'0.9.4'` → `'0.9.5'`、`'0.9.5'` → `'0.9.6'`。
3. `imt-lite/test/security-and-api.test.js`
   - **L309**：`allowedModels: ['sonnet', 'opus', 'haiku']` → `['opus', 'sonnet', 'haiku']`。
4. `imt-lite/test/settings-i18n.test.js`
   - **L1660**：從無數字斷言陣列移除 `'sel.thinkingDesc'`（保留 `'webpage.thinkingTitle'`、`'sel.thinkingTitle'`），改斷言 `sel.thinkingDesc` 數字為 `['10', '30']`。
   - **L1661**：`d['webpage.thinkingDesc'].match(/\d+/g)` 預期值從 `['2', '4']` 改為 `['2', '4', '10', '30']`。
   - **L2013 & L2020**：`want['zh-TW'].think` 原本以 `assert.equal(d['wrt.thinkingDesc'], `${w.think}。`)` 精確比對，更新為包含新增的 Haiku 10–30 秒提醒（或改為比對既有段落與新提醒的正則／完整新字串）。

### 須新增的測試案例

- **`imt-lite/test/userscript-input-browser.test.js`**：
  - **G1**：模擬 Edge 微軟注音事件順序（`keydown(key:'Process', code:'Space', isComposing:false)` → `compositionstart` → `input` 寫入 `' '` → `compositionend(data:' ')` → `keyup`，相隔 ~160ms 連按三下）：驗證第三下等到 `compositionend` 才開始翻譯、送出原文已去尾端空白、寫回覆蓋三個空白、備援 `Ctrl+Z` 回到不含三空白的原文。
  - **G1 全形空白／日文 IME**：三下皆送 `data: '\u3000'`（全形空白）與半形全形混用，驗證皆可觸發且送譯前去掉結尾全形空白。
  - **G1 組字選字仍歸零**：兩下空白後進真正組字（`compositionstart` → `keydown(isComposing:true)` → `compositionend(data:'你好')`），計數歸零，再按一下空白不觸發；以及第三下 `key:'Process'` 後 `compositionend` 送出非空白字元時取消為 `'typed'`。
  - **G2**：觸發輸入框翻譯後把原 `<input>` `remove()` 並新增同值 `<input>` 且焦點在它身上 → 驗證寫回成功、寫到新 `<input>`；若頁面上有兩個同值 `<input>` 或 0 個 → 驗證仍取消 `why: 'changed'`；若原 `<input>` 未離頁但值被改掉（即使頁面上另有同值 `<input>`）→ 驗證仍取消 `why: 'changed'`。
- **`imt-lite/test/userscript-write-browser.test.js`**：
  - **G2**：叫出寫作面板後把原 `<input>` `remove()` 並換成同值新 `<input>` → 按「插入輸入框」成功寫入新 `<input>`；若有兩個同值或原欄位未離頁且值變了 → 仍回 `reason: 'changed'`、`stage: 'check'`。
  - **G6**：面板開啟時把焦點切回網頁 `<input>`，送出 `Alt+W`（含單次與 `repeat: true`）→ 驗證 `ev.defaultPrevented === true`、`ev.stoppedNow === true`、記錄 `wrt-close(why:'reopen')` 與 `wrt-open`、且網頁 `<input>` 值未被改動；另補測 `!v.known` 且面板已開時同樣 `defaultPrevented === true`。
- **`imt-lite/test/userscript-webpage-browser.test.js`**：
  - **G5**：模擬 CAPCOM 結構（`BUTTON[flex] > SPAN(SVG 圖示) + SPAN[block](文字)`）在 `displayMode: 'translation'` 下翻譯 → 驗證 `btn` 不設 `data-imt-tr-only` 也不加 `.imt-lite-src-hidden`、圖示 `SPAN` 未藏、帶字 `SPAN` 加上 `.imt-lite-src-hidden`、譯文存在；模擬兄弟節點變動觸發 `MutationObserver` 後不誤判文字被清空；還原後 `pageSnap` 與翻譯前完全一致（零殘留）。
  - **G5 直接文字節點按鈕**：`<button>Buy now</button>`（`src === P.el`）在 `displayMode: 'translation'` 下不藏按鈕也不設 `data-imt-tr-only`。
- **`imt-lite/test/config.test.js` 與 `imt-lite/test/settings-i18n.test.js`**：
  - **G3**：驗證 `ALLOWED_MODELS` 順序為 `['opus', 'sonnet', 'haiku']`、`defaultConfig().models` 不變；驗證設定頁下拉選單順序（含 `meta.allowedModels` 與 `MODEL_LABELS` 備援）皆為 `Opus → Sonnet → Haiku`。
  - **G4**：驗證三語的 `webpage.thinkingDesc`、`sel.thinkingDesc`、`wrt.thinkingDesc` 均含 `Haiku` 與 `10`／`30` 秒提醒，且 `sel.thinkingDesc` 含逾時提醒，同時通過既有禁詞守衛。

### 實機人工驗證（Windows Edge）

1. 開啟微軟注音與日文 Microsoft IME，在一般 `<input>`／`<textarea>` 快按三下空白（半形與全形），確認可觸發翻譯、正確寫回，按 `Ctrl+Z` 可回到原文。
2. 英文維基百科首頁搜尋框第一次聚焦後，測試三下空白輸入框翻譯與寫作面板「插入輸入框」皆不再被 `changed` 擋下。
3. CAPCOM 商店切至「只顯示譯文」，確認 flex 圖示按鈕只留圖示與譯文、切回原文零殘留。
4. 設定頁切繁中／英／日三語，確認全部模型選單順序為 `Opus → Sonnet → Haiku`，三個思考開關提醒顯示正確。
5. 寫作面板開啟時點回網頁搜尋框再按 `Alt+W`，確認搜尋框不會多出 `w`。

## 不做什麼

- 不改動網頁翻譯的段落挑選規則（`collectParas`／`extractPara` 的挑段邏輯）與字色對比規則（`trColorFor`／`shouldCopyTrColor`）；G5 僅新增按鈕帶字元素的隱藏與還原。
- 不改動反白翻譯邏輯、字幕翻譯邏輯、伺服器翻譯與提示詞流程，也不修改設定頁字幕區的 `sub.thinkingDesc`。
- 不對仍在文件上（`isConnected !== false`）的原欄位啟用替身尋找，也不放寬多筆同值欄位的模糊比對。
- 不新增 `contenteditable` 寫入支援，不做與 G1–G6 無關的重構或程式碼風格整理。

## 風險與未知

- **日文 Microsoft IME 與跨瀏覽器事件細節（未驗證）**：本次實機事件軌跡僅在 Windows Edge＋微軟注音錄得；日文 IME（全形空白 `U+3000`）預期同為 `key='Process'` → `compositionstart` → `compositionend(data:'\u3000')`，但若特定輸入法版本送出非 `Process` 的 `key` 且在 `setTimeout(0)` 之後才發 `compositionstart`，延後等待可能提早跑完 `afterTick`（已用 `afterTick` 內檢查 `composing` 降低風險，仍需實機驗證）。
- **原生 `Ctrl+Z` 經 IME 寫入後的復原行為（未驗證）**：`insertText` 路徑依賴瀏覽器原生復原堆疊，若在三下 IME 空白後執行 `execCommand('insertText')`，Chromium 原生 `Ctrl+Z` 會退回含三個空白的狀態而非去除空白的原文（備援 `setter` 路徑才會用 `stripInputTrail(j.v1)`）；若實機介意，需另案評估而不在此批次改動寫回機制。
- **G2 替身掃描範圍**：若網站把替身 `<input>` 放進深層 open shadow root（標準 `doc.querySelectorAll` 掃不到），需決定 `resolveField` 是否加輕量 open shadow root 遞迴；此外若頁面上同時存在兩個同值輸入框（例如頁首與頁中各有相同搜尋框），依規格會刻意維持拒絕。
- **G5 按鈕內部特殊結構**：僅隱藏 `extractPara` 選出的單一帶字元素 `src`；若按鈕內同時有兩個獨立帶字 `<span>`，另一個不會被藏；若單一 `src` 同時包著圖示與文字（如 `<span><svg/>文字</span>`），藏 `src` 會一併藏掉該內層圖示。
- **G6 自動化工具多出 `w` 的成因（未驗證）**：經查原始碼，面板開啟且 `v.known === true` 時 `onTrigger` 的 `keydown` 原本就有 `prevent(e)`；若先前工具模擬時仍出現 `w`，除本計畫補齊的 `repeat` 與 `!v.known` 缺口外，也可能是模擬工具以非標準鍵盤路徑（例如直接派送文字事件或未帶 `Alt` 修飾鍵的 `keypress`/非 `isTrusted` 事件）注入字元，須以實機鍵盤與修正後腳本複測確認。
- **Windows 換行符號回歸風險**：編輯 `imt-lite/settings.html` 若被編輯器或 Git `autocrlf` 轉為 CRLF，會導致 `test/settings-i18n.test.js` 的 `extractFn`／`extractVar` 失敗，修改後須明確認證純 LF。

## Claude 修訂（優先於上文；上文與本節不一致處以本節為準）

草案由 Antigravity 產出；Claude 對照程式碼與實機紀錄後修訂如下。G3、G4、升版照草案。

### 實機證據（Windows Edge，Prime Video 作品頁的搜尋框，`<input type="search">`）

- 微軟注音開著時，每按一下空白的事件順序：`keydown`（key=`Process`、code=`Space`、isComposing=false）→ `compositionstart`（data 為空）→ `beforeinput`／`input`（inputType=`insertCompositionText`、data＝一個半形空白，成對出現兩次）→ `compositionend`（data＝一個半形空白）→ `keyup` 兩個（key=`Process` 與 key=` `）。相鄰兩下約 160ms。欄位的值每下多一個半形空白、游標在結尾。
- 同一個搜尋框、不開輸入法（工具打字）：三下空白正常觸發——`inp-trigger {source:'spaces', known:true}` → `inp-send` → `inp-result ok` → `inp-write {via:'insertText', ok:true}`。所以這個欄位本身合格、網站沒被排除，問題只在輸入法路徑。
- 日文輸入法（全形空白）沒有實機紀錄：照同一套規則處理，靠下面的診斷事件在使用者重試時確認。

### G1 修訂

1. **「這次組字只送出一個空白」的判斷**：以 `compositionend` 的 `e.data` 為主（實機確認是半形空白）；`e.data` 不是字串時，改看組字期間收到的 `input` 事件——`compositionstart` 時開始記「這段期間 `input` 事件的 `data`」（只記最後一筆的分類：半形空白／全形空白／其他／沒有），兩個來源都不是單一空白才歸零。不記任何文字內容。
2. **等待要有保證的出口（不加計時器，守住「setTimeout 恰好 2 處」的靜態守衛）**：第三下若 `e.key === 'Process'`，`begin` 不排延一拍，改標 `j.waitComp = true`。出口三個，都看狀態：
   - `compositionend`：是單一空白 → `afterTick(j)`；不是 → 安靜結束（見下）。
   - 欄位上的 `input` 事件到了、而且當下不在組字中（輸入法沒走組字就送字）→ `afterTick(j)`。
   - 還在等的時候來了下一個 `keydown`（不在組字中）、`pointerdown`、或焦點離開 → 表示這一下根本沒送字：**安靜結束**（`endJob`＋`diag('inp-cancel', { why: 'nocomp' })`，不顯示「已取消」提示），再照常處理那個按鍵。
   - `afterTick` 開頭若 `composing` 為真（key 不是 `Process` 卻進了組字的瀏覽器）：標 `j.waitComp = true` 後返回，走同一組出口。
   - 等待期間不顯示「翻譯中」提示（`afterTick` 之後才有）。
3. **診斷事件（不含內容）**：`inp-trigger` 多帶 `ime: true|false`（這一下是否走等待）；新增 `inp-ime { kind: 'space'|'fullspace'|'other'|'none', src: 'end'|'input', out: 'keep'|'reset'|'go'|'drop' }`，只在「計數大於 0 或有等待中的工作」時記（平常打字不洗版）。使用者重試一次就能從紀錄看出走了哪條路。
4. **不變的部分**：`onKeyDown` 的 `e.isComposing === true || composing` 那一行不動（真的在選字時按鍵照舊歸零）；不用 `keyCode`；既有測試（`keyCode: 229`、key=` `、不發組字事件）走原路。
5. **原生復原（Ctrl+Z）**：經輸入法送進去的三個空白之後再 `insertText`，原生復原會回到「含空白」的狀態——這和現有「輸入法開著但沒在組字（keyCode 229）」的路徑相同，不在本批改。

### G2 修訂

1. **接手條件加上「長得像同一個欄位」**（只比值不夠：值是空的時候，頁面上任何一個空的合格欄位都會被當成替身，寫作面板會把字插進不相干的欄位）。`resolveField(el, expectedValue)` 只在 `el.isConnected === false` 時找，候選必須同時符合：
   - `eligible(cand)`、`String(cand.value) === expectedValue`；
   - 標籤相同（`INPUT`／`TEXTAREA`）；
   - `name`、`placeholder`、`aria-label` 三個屬性（從已離開文件的舊元素身上讀）：至少一個「兩邊都有值而且相等」，而且沒有任何一個「兩邊都有值卻不相等」；
   - 符合的恰好一個。
   舊元素三個屬性都沒有 → 不接手。
2. **只掃文件本身**（`doc.querySelectorAll('input, textarea')`，排除自己的宿主）；不進 shadow root（維基百科的替身在一般 DOM；之後有實例再說）。
3. **輸入框翻譯只在 `stillValid(j)` 接一個點**：原欄位離開文件時用 `j.v1` 找替身，找到而且焦點在它身上才換過去（把 `input` 監聽搬到新元素、`j.el = next`），再照原本的條件驗。`afterTick` 讀到的是舊元素留著的值、接著就呼叫 `stillValid`，不需要草案裡 `afterTick` 的三種值嘗試。
4. **寫作面板 `insertResult`**：照草案，用 `tools.resolveField`；找不到照舊回 `changed`。
5. **新增測試**：原欄位移除、頁面上只有一個不相干的空欄位（名稱不同）→ 仍是 `changed`；原欄位值是空的、替身同名同值 → 接手成功；舊元素沒有三個屬性 → 不接手。

### G5 修訂

1. **用獨立的標記，不沿用 `.imt-lite-src-hidden`**：現有的 `.imt-lite-src-hidden` 已經用在「只顯示譯文時把整個段落藏起來」；若照草案在 `isHiddenEl` 放行這個 class，會改變那些段落在重新掃描時的判定（等於動了挑段規則）。改成新 class `imt-lite-part-hidden`（同樣 `display:none !important`），只加在「按鈕裡帶字的那個子元素」上；`isHiddenEl` 只放行這一個 class；`removeTr` 用 `P.hiddenEl` 還原；`sweepPage` 多清這個 class。
2. **圖示不藏**：`src` 裡面有 `svg`／`img`／`picture`／`canvas`／`video` 時不藏（維持雙語），不留到風險段。
3. **譯文不能被一起藏**：譯文是掛在 `P.el`（按鈕）底下的，藏之前確認 `src !== P.el` 且 `src` 不包含譯文節點。
4. **新增測試**：既有「只顯示譯文」的一般段落（外掛式、內嵌式）在重新掃描後的行為與修改前一致（證明沒動到挑段）；按鈕段落被丟掉或收回（`adopt`／`readoptButtons`）時 `imt-lite-part-hidden` 零殘留。

### G6 修訂：只補測試，不改行為

- 程式碼查核：面板開著、焦點在網頁輸入框、設定快照已知時，`onTrigger` 已經 `prevent(e)`＋`stopNow(e)`。「多一個 w」只在自動化工具模擬按鍵時看到；實體鍵盤的 Alt+字母在 Windows 不會輸入字元。沒有證據指向草案說的兩個缺口（按住重複、快照不知道）會被使用者碰到。
- 本批只加一個測試：面板開著、焦點在網頁 `<input>`、送 Alt+W → `defaultPrevented === true`、被停止傳遞、記到 `wrt-close {why:'reopen'}` 與 `wrt-open`、欄位的值不變。測試若失敗才改程式；通過就記為觀察。
- 草案步驟 7 的「最小修補」不做。

### G4 修訂

- 既有測試「反白那則說明不寫數字」的守衛要放寬成「只有 10 與 30」；這是因為當初沒有實測數字、怕寫出沒根據的倍數，現在 10–30 秒是實測值（Haiku 開思考三次：12.4／30.2／10.8 秒）。「不寫倍數、不宣稱品質較好、不寫術語」三條守衛不動。
- 文案三處都加同一句，反白那則多半句「反白翻譯可能逾時」。

### 結案清單（封）

G1–G5 上線、G6 只補測試；自動測試全過；Codex 審過；實機驗：維基百科搜尋框第一次聚焦後的插入與三下空白、設定頁模型選單順序與三語提醒、CAPCOM 商店按鈕只留譯文與還原零殘留。注音輸入法的三下空白工具打不出來，上線後請使用者試一次並用 `inp-ime` 紀錄確認。

## 審查後修訂（Codex 審計畫之後；**實作以本節為準**，與上文不一致處以本節為準）

### G1：改成「輸入法送完字才觸發」，不設等待中的工作

上一節的 `waitComp`（先開工作、再等組字結束）作廢。改法只動計數與組字兩個處理函式，`begin`／`afterTick`／計時器都不動：

1. `onCompositionStart(e)`：`composing = true`；**不再歸零**。若事件目標是合格欄位，記下 `compEl`（那個欄位）與 `compV0`（當下的值，只放在記憶體、組字結束就清掉、不進任何紀錄）；否則兩者清空。
2. `onSpace`：數到第三下時，若這一下 `e.key === 'Process'`（輸入法接手的按鍵）→ **不呼叫 `onTrigger`、不攔預設行為**，只把狀態記成「等這一下送字」（`imeEl = el`，計數保留）；不是 `Process` → 照現在的路（`resetSpaces()` 後 `onTrigger`）。
3. `onCompositionEnd(e)`：`composing = false`。判斷「這次組字只送了一個空白」＝事件目標就是 `compEl`，而且欄位現在的值等於 `compV0` 加一個半形空白或一個全形空白（看值的差，不靠 `e.data`；`e.data` 只用來填診斷的分類）。
   - 不是 → `resetSpaces()`（含清掉 `imeEl`）。
   - 是、而且 `imeEl === compEl` → 清掉 `imeEl` 與計數，呼叫 `onTrigger(e, el, 'spaces')`（之後照原本流程：`begin` → 延一拍 → `afterTick`，此時三個空白都已在欄位裡，`parseInputText` 會去掉結尾空白）。
   - 是、但還沒數到第三下 → 保留計數。
   - 結束時清掉 `compEl`／`compV0`。
4. 「等這一下送字」只是計數狀態、不是工作：沒有監聽要清、沒有提示。下一個 `keydown`（空白就重新從 1 數起、其他鍵歸零）、`pointerdown`、換欄位都會把它清掉（走既有的 `resetSpaces()`，裡面多清 `imeEl`）。輸入法吃掉那一下、什麼都沒送 → 什麼都不發生，也不會留下東西。
5. 第三下不是 `Process` 卻進了組字的瀏覽器：行為與現在相同（不在本批）。
6. 診斷（不含內容）：新增 `inp-ime { kind: 'space'|'fullspace'|'other'|'none', out: 'keep'|'go'|'reset'|'wait'|'drop' }`——`wait` 在第 2 點記、`drop` 在等待被別的事件清掉時記、其餘在組字結束時記；只在計數大於 0 或正在等待時記。`inp-trigger` 多帶 `ime: true|false`。
7. 復原的預期：原生路徑（`insertText` 成功）按 Ctrl+Z 回到「原文＋三個空白」；備援路徑（腳本自己記的復原）回到「原文、不含結尾空白」。兩者都與現有「輸入法開著但沒在組字」的路徑一致，本批不改。

### G2：空的不接手

- `resolveField` 的條件再加一條：`expectedValue` 去掉空白後是空的 → 不接手（回 `null`）。其餘照 Claude 修訂（同標籤、`name`／`placeholder`／`aria-label` 至少一個相等且沒有相異、值相等、恰好一個）。
- 剩下的情況（另一個表單裡有同名、內容一模一樣的非空欄位，而且是唯一一個）：視為網站把同一份輸入搬過去，接手。

### G5：不動 `isHiddenEl`

- 新 class `imt-lite-part-hidden` 不用 `display:none`，改用「畫面上看不到、但對掃描來說還在」的寫法：`position:absolute !important; width:1px !important; height:1px !important; overflow:hidden !important; clip:rect(0 0 0 0) !important; white-space:nowrap !important;`。這樣 `isHiddenEl`／`skipOf`／`extractPara` 完全不用改，重新掃描讀到的原文不變；網站自己之後把那個元素設成 `hidden`／`aria-hidden`／`visibility:hidden` 時照原規則處理（網站優先）。
- 實作前先確認掃描流程沒有用元素尺寸判斷可見；若有，改成「只在已登記按鈕重讀自己的原文、而且元素就是 `P.hiddenEl` 時放行」，仍不改 `isHiddenEl` 的通用判斷。
- 測試沿用既有的 `capcomForm`／F2 案例改斷言（僅譯文模式下 `imt-lite-part-hidden` 只加在帶字的子元素上、圖示沒被藏、按鈕本身沒有 `data-imt-tr-only`），不另建相同結構的案例。

### 合併後的測試清單（取代上文兩份；草案裡 G6 的 `repeat`、`!v.known` 斷言取消）

- **G1**（`userscript-input-browser.test.js`）：
  a. 注音事件順序連按三下（每下：`keydown` key=`Process` → `compositionstart` → 值加一個半形空白並發 `input` → `compositionend`）→ 第三下的 `keydown` 沒被攔（`defaultPrevented === false`）、組字結束後才有 `inp-trigger {ime:true}`、送出的原文不含結尾空白、寫回蓋掉三個空白、備援復原回到不含空白的原文。
  b. 全形空白、半形全形混用 → 一樣觸發。
  c. 兩下空白後真的組字送出別的字 → 歸零，再按一下不觸發。
  d. 第三下 `Process` 之後沒有任何組字事件 → 沒有 `inp-trigger`、沒有工作留下；接著按別的鍵 → 記 `inp-ime {out:'drop'}`。
  e. 第三下 `Process` 之後，**另一個欄位**結束組字 → 不觸發。
  f. 第三下 `Process` 之後的 `compositionend` 時欄位的值沒有多出空白 → 不觸發、歸零。
  g. 既有的輸入法與節奏測試原樣通過（不改斷言）。
- **G2**（`userscript-input-browser.test.js`、`userscript-write-browser.test.js`）：原欄位移除＋同名同值的新欄位且焦點在它身上 → 寫回新欄位；兩個同名同值或沒有 → `changed`；原欄位還在但值變了（另有同值欄位）→ `changed`；原欄位移除、只剩一個不同名的欄位 → `changed`；值是空的（含另一個表單裡同名的空欄位）→ `changed`；舊元素沒有三個屬性 → `changed`。寫作面板插入同樣六種。
- **G3／G4**：照上文（`ALLOWED_MODELS` 順序、`meta.allowedModels` 斷言、選單順序、三語提醒、數字守衛放寬為只有 10 與 30）。
- **G5**（`userscript-webpage-browser.test.js`）：既有 F2 案例改斷言；另加「直接文字節點的按鈕不藏」「帶字元素裡有圖示不藏」「套用後兄弟節點變動觸發重掃，原文讀值不變、不重翻」「套用後網站把帶字子元素設成 hidden 再重掃，照網站的」「按鈕段落被丟掉或收回時零殘留」「一般段落的僅譯文行為不變」。
- **G6**（`userscript-write-browser.test.js`）：面板開著、焦點在網頁 `<input>`、Alt+W → 被攔、記到重開、欄位值不變。

### 不採納的審查意見

- 「把注音與日文輸入法的實機驗證列為發布條件」：輸入法只有使用者本人打得出來，自動化工具做不到。不開輸入法的路徑完全沒動、有自動測試；輸入法路徑現在本來就完全不能用，改完不會更糟。上線後請使用者試一次，沒過就照 `inp-ime` 紀錄再修。
- 「第三下空白送出的同一瞬間欄位被換掉」：維基百科的實例是請求進行中的幾秒內被換掉；延一拍那一瞬間被換掉沒有實例，使用者正常操作碰不到。
- 「為等待加計時上限」：改成不設等待中的工作之後已經沒有東西會掛住。

## 計畫審查紀錄
- Codex plan-review 一次（needs-attention，6 點）：採納 4 點（G1 改成輸入法送完字才觸發並綁定欄位與值的變化、G2 空值不接手、G5 不動通用的隱藏判斷、沿用既有 CAPCOM 測試並合併測試清單）；不採 2 點（輸入法實機驗證列為發布條件、延一拍瞬間欄位被換掉），理由見「不採納的審查意見」。
