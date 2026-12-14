# imt-lite 網頁翻譯實測 4 項問題修正計畫（v0.9.1）

> Antigravity CLI 規劃草案（codex-dispatch plan-architect）。conversation：43c38368-2288-4fa0-8353-4d37aca7e773；產出：2026-12-07T10:00:56.292Z；耗時 454s。
> 草案僅供 Claude 審閱修訂，並需經 Codex plan-review 後才作為實作依據。
> 需求：為 imt-lite（油猴腳本 imt-lite/userscript/translate.user.js 的網頁翻譯模組 startWebpage，加上本機伺服器 imt-lite/webpage.js、claude.js）寫一份「其他網站實測找到的 4 個問題」修正計畫。格式：目標、涉及檔案、步驟、測試方式、不做什麼。只規劃，不改檔。 F1（最優先，真 bug）：譯文放在原文段落「後面」（ap…

## 目標

修正 `imt-lite` 網頁翻譯模組（`imt-lite/userscript/translate.user.js` 的 `startWebpage` 與本機伺服器 `imt-lite/claude.js`、`imt-lite/webpage.js`）在多網站實測中發現的 4 個問題，並將油猴腳本版本號由 `0.9.0` 升至 `0.9.1`：

- **F1（最高優先）**：外掛式譯文（`!inside`，`P.el.insertAdjacentElement('afterend', tr)`）將原文元素的計算後關鍵文字樣式寫入譯文行內樣式，避免繼承父層樣式造成同色隱形或字級錯位，同時保留 `targetLang === 'ja'` 既有的 `font-family` 與還原零殘留。
- **F2（先查證後決定是否修）**：在假 DOM 中重現 CAPCOM 商店的表單按鈕結構，確認究竟卡在 `collectParas`、`classify` 或 `applyTranslation` 顯示層；有證據才以最小改動修正，重現不出來則不動正式碼並記錄嘗試項目。
- **F3**：譯文與原文去頭尾空白後完全相同（如 `NASA`、`RPG`、`Steam`）時，不顯示譯文、不隱藏原文，段落標記為 `done` 不再重排；伺服器快取與頁面 `memo` 照常。
- **F4**：(a) 伺服器 log 對 `INVALID_MODEL_JSON` 多記「失敗分類＋長度」，不記任何原文／譯文／模型輸出內容，且不加 JSON 修補邏輯；(b) 腳本收到 `INVALID_MODEL_JSON` 且原本批次多於 1 段時，只拆一層成單段各自經既有排程／預算／取消機制重送，單段仍失敗才略過。

## 涉及檔案

### 正式碼
- `imt-lite/userscript/translate.user.js`
  - 標頭 `@version`（第 4 行）與純邏輯段 `VERSION`（第 33 行）：升至 `0.9.1`。
  - 純邏輯段（網頁翻譯區，約第 2253–2460 行與 `pure` 匯出表第 3675–3719 行）：新增 `isSameWebTranslation`（F3）、`shouldSplitWebBatch`（F4(b)）。
  - 瀏覽器段 `startWebpage`（第 6919–8214 行）：
    - `applyTranslation`（第 7310–7344 行）：F1 外掛式樣式複製、F3 同文不顯示且標記 `done`。
    - `onBatchDone`（第 7477–7508 行）：依 `applyTranslation` 回傳值計算 `written`（F3）。
    - `pump`（第 7435–7458 行）、`sendBatch`（第 7460–7475 行）、`onBatchFail`（第 7520–7563 行）：F4(b) 單層拆批與 `split` 旗標傳遞。
    - `collectParas`／相關常數（第 6880–6886、7162–7205 行）：**僅在 F2 假 DOM 重現找到明確證據時才改**。
- `imt-lite/claude.js`
  - 新增純函式 `classifyInvalidJson(raw)` 並匯出（F4(a)）。
  - `interpretExit`（第 494–532 行）與 `runClaudeJson`（第 542–597 行）：在 `INVALID_MODEL_JSON` 結果與拋出的 `ClaudeError` 上附加無內文的 `jsonDiag`（及每次嘗試的 `jsonDiags`）。
- `imt-lite/webpage.js`
  - `runSharedJob` 的 `catch` log（第 261–266 行）：當 `pub.code === 'INVALID_MODEL_JSON'` 時，將通過白名單檢查的分類與長度附記到 `翻譯結束` 的 server log 行；`publicError`、HTTP 回應與 `history` 維持固定代碼與訊息不變。

### 測試檔
- `imt-lite/test/userscript-webpage-browser.test.js`：擴充假 DOM `getComputedStyle`（第 306–309 行），新增 F1、F2 重現（與視結果的回歸）、F3、F4(b) 測試。
- `imt-lite/test/userscript-webpage-pure.test.js`：新增 F3（`isSameWebTranslation`）與 F4(b)（`shouldSplitWebBatch`）純邏輯單元測試。
- `imt-lite/test/claude.test.js`：新增 `classifyInvalidJson` 分類單元測試與 `runClaudeJson` 附帶 `jsonDiag`／`jsonDiags` 測試。
- `imt-lite/test/webpage.test.js`：新增 `INVALID_MODEL_JSON` log 記分類與長度、且絕不洩漏原文或模型輸出的測試。
- `imt-lite/test/fixtures/fake-claude.js`：必要時補 1–2 個無內文洩漏的壞 JSON 模式（如空字串、截斷 JSON、前後多餘文字，或沿用 `FAKE_CLAUDE_BAD_TEXT` 與新增 `bad-text-always` 模式）供 `claude.test.js`／`webpage.test.js` 使用。
- **既有測試斷言須調整處（逐條列出）**：
  1. `imt-lite/test/userscript-static.test.js` 第 87 行：`assert.deepEqual(h.version, ['0.9.0']);` → 改為 `['0.9.1']`。
  2. `imt-lite/test/userscript-static.test.js` 第 212 行：`assert.equal((SOURCE.match(/0\.9\.0/g) || []).length, 2);` → 改為比對 `/0\.9\.1/g` 出現 2 次，並可加一條 `/0\.9\.0/g` 為 0 次的守衛（比照第 213–216 行）。
  3. `imt-lite/test/userscript-browser.test.js` 第 462 行：`assert.equal(env.dom.html.attrs['data-imt-userscript'], '0.9.0');` → 改為 `'0.9.1'`。（第 2232 行的 `BUILTIN` 為動態讀取，覆蓋版測試用 `'0.9.3'`～`'0.9.5'` 均大於 `'0.9.1'`，免改。）
  4. `imt-lite/test/settings-i18n.test.js` 第 2233、2248 行：`assert.equal(usInput.VERSION, '0.9.0', '腳本本身的版本號＝寫作輔助的門檻');` → 寫作輔助的門檻仍是 `0.9.0`（不動 `settings.html`），此斷言須改為驗證目前腳本版本通過門檻（例如 `assert.ok(usInput.compareVersions(usInput.VERSION, '0.9.0') >= 0)` 與 `assert.equal(scenario(usInput.VERSION), null)`），並同步調整第 2233 行測試名稱。

## 步驟

### 1. F1：外掛式譯文複製原文計算後樣式（`imt-lite/userscript/translate.user.js`）
- **屬性評估結論**：
  - **必複製**：`color`、`font-size`、`font-weight`、`line-height`（直接解 NHK 黑字黑底與 22px／700／27.5px 退化成父層 16px／400 的問題；其中 `line-height` 行內樣式優先於 `WEB_PAGE_CSS` 的 `.imt-lite-tr{line-height:inherit;}`，且 `font-size` 讓 `margin-top:0.35em !important` 按標題字級等比縮放）。
  - **建議一併複製**：`text-align`（置中／靠右標題或圖說的外掛譯文不會在雙語或僅譯文模式跳回靠左，對 block `<div>` 無版面副作用）。
  - **評估後不複製**：
    - `letter-spacing`：拉丁大寫標題常見負字距或大字距，套到中文／日文會造成字元重疊或過度分散。
    - `font-family`：原文常帶英文或日文專用字型，複製到譯文會破壞目標語言（如 `zh-TW`）的 CJK 字形回退，且不複製可天然確保 `if (v.targetLang === 'ja') tr.style.setProperty('font-family', fontFamilyFor('ja'))`（第 7318 行）絕不被覆寫。
- **實作細節**：
  - 在 `applyTranslation(P, text)`（第 7310 行）中，僅於 `!inside` 分支、且**在加入 `.imt-lite-src-hidden` 之前**呼叫一次 `const cs = computed(P.el)`。
  - 若 `cs` 存在，將非空字串的 `cs.color`、`cs.fontSize`、`cs.fontWeight`、`cs.lineHeight`、`cs.textAlign` 以一般優先權 `tr.style.setProperty(...)` 寫入 `tr`（不動 `P.el`，不影響內嵌式 `inside === true` 路徑）。
  - 確認 `removeTr(P)`（第 7346 行）與 `sweepPage()`（第 7367 行）移除 `[data-imt-tr]` 元素後，原文元素與父層不留任何行內樣式或屬性殘留。

```js
// applyTranslation 內（!inside 時，在加 .imt-lite-src-hidden 之前）
if (!inside) {
  const cs = computed(P.el);
  if (cs) {
    for (const [k, prop] of [['color', 'color'], ['fontSize', 'font-size'],
      ['fontWeight', 'font-weight'], ['lineHeight', 'line-height'], ['textAlign', 'text-align']]) {
      if (cs[k]) tr.style.setProperty(prop, String(cs[k]));
    }
  }
  P.el.insertAdjacentElement('afterend', tr);
}
```

### 2. F2：假 DOM 重現表單按鈕問題，有證據才修（`imt-lite/test/userscript-webpage-browser.test.js`、視結果才動 `translate.user.js`）
- **先重現與取證（必做第一步）**：
  - 在假 DOM 中建立 CAPCOM 實例並觀測 `sentTexts(env)`、`paras` 選中元素、譯文節點位置與樣式：
    1. **純結構對照**：`<main><div style="display:flex"><form><button type="submit"><span style="display:none">…</span><span style="display:inline-flex"><svg/></span>カートに追加</button></form></div></main>`（分別測 `lang="ja"`／無 `lang`、`displayMode: 'dual'`／`'translation'`、父層 `block`／`flex`、`scope: 'main'`／`'all'`）。
       - 靜態程式碼追蹤預測：`FORM` 與 `BUTTON` 不在 `WEB_BLOCK_TAGS`（第 6881 行），此孤立結構下 `collectParas` 會挑到外層 `<div>`（而非 `<button>`），`extractPara` 取到 `'カートに追加'` 且 `mixed: true`，`classify` 回 `skip: null`（會送出請求），但 `applyTranslation` 會把譯文插在 `<div>` 後面或 `<form>` 旁邊而非 `<button>` 內，且因 `mixed: true` 在僅譯文模式不隱藏按鈕原文。
    2. **相鄰區塊變體**：在 `<div style="display:flex">` 或 `<form>` 內加入常見的同層區塊元素（例如數量／標籤 `<div>` 或 `<p>`），或把 `<form><button>…</button></form>` 直接放在 `<main>` 下而無外層 `<div>`。
       - 靜態程式碼追蹤預測：因 `FORM`／`BUTTON` 非 `WEB_BLOCK_TAGS`，同層區塊會把外層 `<div>` 的 `f.blockText` 設為 `true`，導致 `collectParas` 第 7191 行 `f.text && !f.blockText` 不成立，**按鈕文字在 `collectParas` 這一關被靜默丟掉**。
  - 產出明確回報：指出上述哪一個案例、在哪一關（`collectParas`／`classify`／`applyTranslation` 可見性）失效。
- **條件式修正（僅在重現取得證據時執行）**：
  - **若純 CAPCOM 結構在假 DOM 中並未重現丟失**（`collectParas` 挑到、`classify` 通過、譯文有寫入），且無法在沒有實機外層 DOM 證據下斷定原因 → **不改動正式碼**，在實作結果中詳列測試過的結構與設定組合，以及需回 CAPCOM 實機確認的外層條件（同層區塊、祖先 `aside`/`header`/`overflow:hidden`、動態渲染或 F1 同色隱形）。
  - **若假 DOM 明確重現 `collectParas` 丟失或附掛錯節點且證據指向 `BUTTON` 處理**：
    - 不可直接把 `'BUTTON'` 粗暴加入 `WEB_BLOCK_TAGS`，否則 `<p>Click <button>Save</button> to continue</p>` 會因 `parent.blockText = true` 而整段遺失 `<p>` 的前後文字（第 6880 行 `WEB_CONTROL_TAGS` 原設計即允許行內按鈕）。
    - 最小安全修法方向（僅在取證對應時採用）：在 `collectParas` 中僅對「不位於含其他文字之一般段落內的獨立 `<button>`」或其外層因 `blockText` 放棄文字時單獨收錄 `<button>`，並將 `'BUTTON'` 視為內嵌（`insideMode` 為真）且維持 `P.mixed = true`（僅譯文模式不以 `font-size:0` 破壞按鈕圖示），同時補測試確保 `<p>Click <button>Save</button> to continue</p>` 不退化。

### 3. F3：譯文與原文相同時不顯示譯文、不藏原文（`imt-lite/userscript/translate.user.js`）
- 在純邏輯段（網頁翻譯區）新增並於 `pure` 匯出：
  ```js
  function isSameWebTranslation(src, tr) {
    return typeof src === 'string' && typeof tr === 'string' && src.trim() === tr.trim();
  }
  ```
- 在 `applyTranslation(P, text)`（第 7310 行）呼叫 `removeTr(P)` 之後、建立 `tr` 元素之前加入判斷：
  - 若 `isSameWebTranslation(P.text, text)` 為 `true`：將 `P.state = 'done'` 並直接 `return false`（不建立 `tr`、不插 DOM、不設 `.imt-lite-src-hidden` 或 `data-imt-tr-only`、`P.hidden` 維持 `false`）。
  - 否則照常寫入譯文並 `return true`。
- 在 `onBatchDone`（第 7502 行）改為 `if (applyTranslation(P, out[k].text)) written++;`；第 7480 行的 `memo.set(memoKey(rec.items[k].text), out[k].text)` 與伺服器端 `webpage.js` 快取完全維持不變。
- 確認 `applyMemo(P)`（第 7296 行）在 `restore()` 後再次觸發或捲動命中 `memo` 時，仍呼叫 `applyTranslation(P, memo.get(k))` 並回傳 `true`：段落直接標成 `done`、不插譯文、不藏原文、也不會再進佇列或重送伺服器。

### 4. F4(a)：伺服器 `INVALID_MODEL_JSON` 失敗分類與安全紀錄（`imt-lite/claude.js`、`imt-lite/webpage.js`）
- **原則**：絕不加入 JSON 修補或從雜訊截取 JSON 充當成功結果的邏輯；僅做只讀診斷分類。
- **`imt-lite/claude.js`**：
  - 新增純函式 `classifyInvalidJson(raw)`（並匯出）：
    - 回傳 `{ kind, len }`，其中 `len = typeof raw === 'string' ? raw.length : 0`，`kind` 僅能是固定列舉值：
      - `'empty'`：`typeof raw !== 'string'` 或 `stripFence(raw).trim() === ''`。
      - `'extra_text'`：去圍欄並 `trim()` 後，(1) 開頭不是 `{`/`[` 但字串內含 `{` 或 `[`（前面有多餘文字）；或 (2) 開頭是 `{`/`[` 且用線性掃描追蹤字串／跳脫／`{}`／`[]` 深度在結尾前已回到深度 0 並尚有非空白字元（後面有多餘文字）。
      - `'truncated'`：開頭是 `{`/`[`，掃描到結尾時仍處於字串內或括號深度 `> 0`（被截斷）。
      - `'other'`：其餘情況（例如完全不含 `{`/`[` 的純文字回覆，或括號已閉合但內部有語法錯誤）。
  - 在 `interpretExit`（第 515–525 行）兩個 `INVALID_MODEL_JSON` 回傳物件補上 `jsonDiag: classifyInvalidJson(envelope.result)`。
  - 在 `runClaudeJson`（第 560–597 行）：
    - 收集每次 `outcome.code === 'INVALID_MODEL_JSON'` 的 `outcome.jsonDiag` 到 `jsonDiags` 陣列。
    - 兩次皆失敗拋出 `ClaudeError` 時（第 596 行），若 `lastFailure.code === 'INVALID_MODEL_JSON'`，在 `extra` 帶入 `{ retried: true, jsonDiag: lastFailure.jsonDiag, jsonDiags }`（不改既有 `code`/`status`/`message`/`retried`）。
- **`imt-lite/webpage.js`**：
  - 定義 `INVALID_JSON_KINDS = new Set(['empty', 'extra_text', 'truncated', 'other'])` 與極簡格式化小函式 `formatJsonDiag(err)`：只接受白名單 `kind` 與非負整數 `len`，輸出如 ` jsonKind=truncated jsonLen=512`（有兩次紀錄時可記 ` jsonAttempts=truncated:512,empty:0`）。
  - 在 `runSharedJob` 的 `catch` log（第 263 行）當 `pub.code === 'INVALID_MODEL_JSON'` 時把該固定格式片段附在 log 尾端。
  - `publicError(err, log)`（第 134 行）、HTTP 錯誤回應、`history` 紀錄與第 408 行的 `網頁翻譯` 摘要 log 均不帶出 `jsonDiag`。

### 5. F4(b)：腳本收到 `INVALID_MODEL_JSON` 單層拆批重送（`imt-lite/userscript/translate.user.js`）
- **不改動 `classifyError`（第 876 行）與 `classifyWebError`（第 2446 行）**，以保持字幕模組與既有分類語意零異動。
- 在純邏輯段（網頁翻譯區）新增並於 `pure` 匯出：
  ```js
  function shouldSplitWebBatch(err, itemCount, alreadySplit) {
    return !alreadySplit && itemCount > 1 && errorParts(err).code === 'INVALID_MODEL_JSON';
  }
  ```
- 在 `startWebpage` 中擴充批次物件的 `split` 布林欄位（預設 `false`）：
  - `pump()`（第 7455 行）：`sendBatch(ps, b.urgent, b.attempt || 0, b.split === true)`。
  - `sendBatch(ps, urgent, attempt, split)`（第 7460–7464 行）：`rec` 記錄 `split: split === true`。
  - 重試計時器（第 7552 行）：放回 `batchQueue.unshift(...)` 時保留 `split: rec.split`（確保已拆批的單段若遇 `TIMEOUT`/`QUEUE_FULL` 重試後仍帶著 `split: true`）。
- 在 `onBatchFail(rec, err)`（第 7520–7563 行），於 `cls === 'stop'` 與 `retry`/`backoff` 之後、`action: 'skip'` 之前加入拆批分支：
  - 條件：`shouldSplitWebBatch(e, rec.items.length, rec.split)`。
  - 逐一處理 `rec.ps` 中仍屬於此批（`P.batch === rec && P.state === 'sending'`）的段落：
    - 若 `!P.el.isConnected`：呼叫 `parkDetached(P)`。
    - 若 `applyMemo(P)` 命中：`P.batch = null` 並跳過重送。
    - 其餘段落：`P.state = 'queued'; P.batch = null;`，建立單段批 `{ ids: [P.id], chars: P.text.length, urgent: rec.urgent, attempt: 0, split: true }`。
  - 將建立好的單段批陣列以 `batchQueue.unshift(...singles)` 依原順序插回佇列最前，記 `diag('web-batch', { ok: false, items: rec.items.length, kind: parts.kind, status: parts.status, code: parts.code, action: 'split', splitCount: singles.length })`，再呼叫 `pump()`。
  - 既有的 `inflightLimit()`、`budget.paused()`／`budget.add(chars)`、`abortInflight()`、`clearQueues()`、`gen` 版本檢查與 `refreshBall()` 均自動套用；若拆開後的單段再次失敗（`rec.split === true` 且 `rec.items.length === 1`），走到原本的 `action: 'skip'` 與 `failBatch(rec, 'error', true)`，保留該段原文，不影響同批其餘單段。

### 6. 版本升版與檔案大小檢查
- 將 `imt-lite/userscript/translate.user.js` 第 4 行 `@version` 與第 33 行 `VERSION` 改為 `0.9.1`。
- 依「涉及檔案」逐條更新 4 處既有測試斷言。
- 確認修改後 `imt-lite/userscript/translate.user.js` 檔案大小仍遠低於 512 KiB（預期僅增約 2–3 KB，約 442 KB）。

## 測試方式

所有測試於 Windows 環境下執行 `cd imt-lite && npm test`（Node 內建 `node --test test/*.test.js`），目標全數通過（既有 1018 項＋新增項）。

### 單元與整合測試新增項目
1. **F1（`imt-lite/test/userscript-webpage-browser.test.js`）**：
   - 擴充假 DOM `getComputedStyle` 支援 `color`、`fontWeight`、`textAlign`（未設時回空字串，不影響既有測試）。
   - 模擬 NHK 結構（黑底黑字 `<a>` 包裹近白／`22px`／`700`／`27.5px`／`center` 的 `<p>`）：
     - 雙語模式：驗證外掛 `tr` 寫入 `color`、`font-size`、`font-weight`、`line-height`、`text-align`，且未寫入 `font-family` 與 `letter-spacing`。
     - 僅譯文模式：驗證 `P.el` 加上 `.imt-lite-src-hidden` 後，外掛 `tr` 仍帶有先前量到的樣式。
     - `targetLang: 'ja'`：驗證 `tr` 仍保留 `fontFamilyFor('ja')` 不被覆寫，同時拿到 `color` 等計算樣式。
     - 內嵌式（`<li>`、flex 子元素）：驗證不走外掛樣式複製路徑，僅譯文模式維持既有 `font-size`/`line-height` `!important` 行為。
     - 還原（`click(env)` 觸發 `restore` → `removeTr` + `sweepPage`）：驗證 `pageSnap(env) === before` 完全無殘留。
2. **F2（`imt-lite/test/userscript-webpage-browser.test.js`）**：
   - 先建立 CAPCOM 實例假 DOM 測試（孤立結構＋含同層區塊結構＋不同 `scope`/`displayMode`/`lang`）。
   - 若重現並修正，補上對應回歸測試及「行內 `<p>Click <button>Save</button> to continue</p>` 不退化」測試；若未重現，保留最小驗證測試並於回報詳述嘗試過的結構。
3. **F3（`imt-lite/test/userscript-webpage-pure.test.js`、`imt-lite/test/userscript-webpage-browser.test.js`）**：
   - 純邏輯：`isSameWebTranslation` 測完全相同、前後有空白／換行相同、大小寫不同（視為不同）、空字串／非字串。
   - 瀏覽器段：伺服器回傳 `'NASA'`／`'  RPG  '`／`'Steam'`（與原文去空白相同）：
     - 雙語與僅譯文兩種模式均驗證不插 `[data-imt-tr]`、原文無 `.imt-lite-src-hidden`／`data-imt-tr-only`（含外掛式與內嵌式）。
     - 驗證 `memo` 有寫入、觸發 `ioFire()` 或 `restore()` 後再點翻譯不會重送伺服器請求。
     - 驗證若網頁後續把該段文字改成 `'NASA launched a mission'`，仍能正常重新送翻並顯示譯文。
4. **F4(a)（`imt-lite/test/claude.test.js`、`imt-lite/test/webpage.test.js`）**：
   - `claude.test.js`：`classifyInvalidJson` 覆蓋 `undefined`/`null`/空字串/純空白/空圍欄（`empty`）、前言＋JSON 與 JSON＋尾註（`extra_text`）、未閉合字串／未閉合括號（`truncated`）、無括號純文字與非法逗號語法（`other`）；`runClaudeJson` 兩次 `INVALID_MODEL_JSON` 失敗時錯誤帶有 `jsonDiag` 與 2 筆 `jsonDiags`。
   - `webpage.test.js`：用假 `claude` 跑 `INVALID_MODEL_JSON`（含含機密標記 `SENTINEL` 的 `leak-json` 與截斷／空輸出案例），驗證 `翻譯結束` log 含 `jsonKind=` 與 `jsonLen=`，且 `logs`、`history`、`caught`、HTTP 回應完全不含任何原文或模型輸出片段。
5. **F4(b)（`imt-lite/test/userscript-webpage-pure.test.js`、`imt-lite/test/userscript-webpage-browser.test.js`）**：
   - 純邏輯：`shouldSplitWebBatch` 僅在 `code === 'INVALID_MODEL_JSON'`、`itemCount > 1`、`!alreadySplit` 時回 `true`；對 `SCHEMA_MISMATCH`、502 無 code、`TIMEOUT`、`itemCount === 1`、`alreadySplit === true` 一律回 `false`。
   - 瀏覽器段：
     - 3 段一批回 `502 INVALID_MODEL_JSON` → 自動拆成 3 筆單段請求（`action: 'split'`）；其中 2 段成功、1 段再回 `502 INVALID_MODEL_JSON` → 該段不再拆批直接 `action: 'skip'`、保留原文，其餘 2 段正常寫入譯文。
     - 原本就是 1 段的一批回 `502 INVALID_MODEL_JSON` → 不重送，直接 `action: 'skip'`。
     - `SCHEMA_MISMATCH`（3 段一批）→ 不拆批，直接 `action: 'skip'`。
     - 受既有控制機制約束：拆批遵守 `inflightLimit()`（同時在飛不超限）；每頁用量上限暫停時拆批暫停等待使用者再點繼續；拆批進行中按還原（`restore`）或 SPA 換頁會清空 `batchQueue`、中止在飛單段請求、晚到回應不寫入；拆批單段若先遇 `TIMEOUT` 重試 1 次後再遇 `INVALID_MODEL_JSON` 仍不二次拆批。
6. **版本與靜態守衛**：`test/userscript-static.test.js`、`test/userscript-browser.test.js`、`test/settings-i18n.test.js` 全過；核對 `translate.user.js` 檔案位元組數 `< 512 * 1024`。

### 真機手測清單（開發者上線前確認，非本次自動測試涵蓋）(未驗證)
- NHK 新聞首頁（雙語／僅譯文模式）：確認深底白字頭條可見且字級粗細與原文一致、還原後無樣式殘留。
- CAPCOM 商店商品頁：對照 F2 假 DOM 結論確認「カートに追加」按鈕實機表現。

## 不做什麼

- 不修改輸入框翻譯（`input.js`、`startInput`）、反白翻譯（`selection.js`、`startSelection`）、寫作輔助面板（`write.js`、`startWrite`）、字幕模組（`subtitles.js`、`glossary.js`、`startPrimeVideo`）及設定頁（`settings.html`）。
- 不修改 `classifyError`（字幕共用）或 `classifyWebError` 的既定分類，避免波及字幕排程器。
- 不對模型的無效 JSON 輸出做任何「自動修補／擷取／容錯解析」邏輯（F4 明確禁止）。
- 不把 F4(a) 的失敗分類或長度寫進對外 HTTP 錯誤回應、`publicError` 或 `history`，也不記錄任何原文、譯文或模型輸出內容。
- 不為 F1 修改 `insideMode`（內嵌式 `appendChild`/`insertBefore`）的樣式繼承行為，也不複製 `font-family` 或 `letter-spacing`。
- 若 F2 在假 DOM 重現不出來，不憑猜測修改 `collectParas`／`classify`／`applyTranslation`。
- 不對既有 `startWebpage`、`claude.js`、`webpage.js` 做無關重構或大量擴充腳本體積。

## 風險與未知

- **F2 根因尚未證實**：目前僅由程式碼靜態推演得到「孤立結構會挑到外層 `<div>` 而非 `<button>`」及「同層有其他區塊時 `collectParas` 會丟掉 `<button>`」兩種高度可能機制，實際 CAPCOM 商店頁面的外層祖先／兄弟結構與 CSS（如 `overflow:hidden`、定高按鈕、地標標籤或動態框架掛載）仍屬未知(未驗證)，必須嚴格依步驟 2 先在假 DOM 驗證再決定是否動正式碼。
- **F1 網站使用 `!important` 或特殊顏色特效**：行內一般優先權樣式可覆蓋一般 CSS 規則與 `.imt-lite-tr{line-height:inherit;}`，但若網站對 `div` 或後代選擇器加了 `color: ... !important`，或標題使用 `background-clip: text`＋`color: transparent`（漸層字），複製 `color: rgba(0,0,0,0)` 會導致譯文透明(未驗證)；後續實測若遇漸層透明字再評估跳過透明色，本次先不額外猜測。
- **F1 在 `displayMode === 'translation'` 下的 `margin-top` 與 `opacity`**：目前 `WEB_PAGE_CSS` 僅對 `[data-imt-tr-only]>.imt-lite-tr` 重設 `margin-top:0; opacity:1`，外掛式僅譯文模式原本即維持 `margin-top:0.35em; opacity:0.92`，本計畫為求最小改動不更動 `WEB_PAGE_CSS`。
- **F4(b) 單批拆段與用量／請求數**：一批 20 段若發生 `INVALID_MODEL_JSON` 會拆成最多 20 次單段呼叫（仍受 `inflightLimit()` 與 `budget` 100,000 字元上限管制，且因已計入一次整批字數、拆段送出會再計入單段字數，大頁面上可能略早觸發預算暫停，此為受既有預算機制管制的預期行為）。
- **F4(a) 分類器邊界**：`classifyInvalidJson` 以純語法掃描區分 `empty`／`extra_text`／`truncated`／`other`，在極端雙重錯誤（例如前言＋截斷 JSON）下會先歸入 `extra_text`；這僅影響診斷統計歸類，不影響流程或隱私。

## Claude 修訂（與上文衝突時以這裡為準）

草案由 Antigravity 產出；Claude 對照程式與真機量測後修訂如下。

1. **F1 真機量測（NHK 新聞首頁）**：`body` 底色黑、`body` 文字色也是黑；頭條 `<p>` 自己設近白色、22px、700、行高 27.5px，`position: static`、`display: block`，父層 `<a>` 是黑色 16px 400。底色是從 `body` 繼承來的，不在 `<p>` 上，所以複製文字樣式就夠，不用改插入位置。該頁有 104 個元素「自己的文字色和父層不同」。
2. **F1 透明色不複製**：量到的 `color` 若完全透明（`rgba(..., 0)` 或 `transparent`，漸層字常見寫法），不寫 `color`，其餘四項照寫。加一個測試。
3. **F1 驗收條件**：真機 NHK 首頁在「只顯示譯文」與「雙語」兩種模式下，頭條標題的譯文都看得到、字級粗細和原文一樣；還原後頁面無殘留。
4. **F2 修法邊界**：重現後若證實是「同層有區塊元素時，行內的按鈕文字被丟掉」，修法只收「按鈕自己」當一段（內嵌式、`mixed` 維持 true），不改一般行內文字與區塊混排時的既有行為（那是另一個題目，不在這次範圍）。`<p>Click <button>Save</button> to continue</p>` 必須維持整段一起翻。
5. **F3 範圍**：比較用 `P.text`（送翻時的正規化文字）對譯文去頭尾空白；相同就不建譯文節點、不藏原文、標成完成。`memo` 與伺服器快取照常寫。
6. **F4(b) 上限**：拆批只在「這一批多於 1 段、錯誤碼是 `INVALID_MODEL_JSON`、這批還沒拆過」時做一次；拆出來的單段再失敗就略過，不再拆、不再重問。
7. **不動的東西**：設定頁、寫作面板、輸入框、反白、字幕。寫作面板的版本門檻仍是 0.9.0。
8. **做完後的上線流程**：測試全過 → Codex 審 diff → commit、推上 → 併回 main → 重啟伺服器 → 真機重驗 NHK（兩種顯示模式）、CAPCOM 商店、維基百科。

## 審查後修訂（Codex 審計畫 5 點全採納；與上文衝突時以這裡為準）

1. **F4(b) 拆批前先確認沒換頁**：`onBatchFail` 的拆批分支在重新排隊之前，先做和 `onBatchDone` 一樣的換頁檢查（`checkNav()`）；網址已變就不拆、不送，照換頁的既有處理。加測試：SPA 用 `pushState` 換頁後舊批次才回 `INVALID_MODEL_JSON` → 不送出任何舊頁段落。
2. **F4(b) 單段的重試規則（取代「Claude 修訂」第 6 點）**：拆出來的單段若再回 `INVALID_MODEL_JSON` → 略過、不再拆。其他錯誤（逾時、排隊已滿等）照既有的重試／退避規則，這次不改那些規則。
3. **F4(b) 不加 `split` 旗標**：拆批只會產生單段批，「這一批多於 1 段」就足以防止二次拆批。`shouldSplitWebBatch(err, itemCount)` 只有兩個參數；佇列、在飛紀錄、重試計時器都不用多帶欄位。
4. **F2 改用實機結構當證據**（CAPCOM 商店首頁，37 顆這類按鈕裡 32 顆是這個形狀；全在 `<main>` 裡、不在頁首頁尾）：

   ```
   DIV（display:flex，只有 FORM 一個子元素）
     FORM（display:block）
       INPUT ×3（隱藏欄位）
       DIV（有文字的區塊）
       BUTTON type=submit disabled（display:flex、position:relative）
         SPAN（沒有文字，放圖示）
         SPAN（display:block；文字在這裡，9 個字）
       INPUT ×2
   ```

   上文「文字是 BUTTON 的直接文字節點」不對：文字在 BUTTON 裡的 SPAN。照程式推演：`FORM`、`BUTTON`、`SPAN` 都不是區塊標籤，按鈕文字一路算到外層 `DIV`；同一個 `FORM` 裡那個有文字的 `DIV` 讓外層 `DIV` 變成「有區塊文字」，於是 `collectParas` 既不收外層 `DIV`、也沒有別的地方收按鈕文字——在挑段落這一關就丟了。
   - 第一步：在假 DOM 照這個形狀寫測試，確認真的是這一關丟的（測試先失敗）。
   - 確認後才修；修法照「Claude 修訂」第 4 點：只在「外層區塊因為混了區塊文字而不收」時，把底下的 `BUTTON` 各自當一段（內嵌式、`mixed` 維持 true）。外層區塊自己有被收成一段時，按鈕不另外收（避免翻兩次）。
   - 草案裡「`<form><button>` 直接放在 `<main>` 下」那個變體的推演不成立（沒有外層區塊可設旗標），不當證據；要不要另外處理不在這次範圍。
5. **F2 上線後真機重驗**：CAPCOM 商店首頁那 32 顆按鈕有譯文、按鈕沒被撐壞。

## 計畫審查紀錄
- Codex 審計畫 1 次：5 點（換頁後拆批會送出舊頁文字；單段重試規則兩處說法矛盾；F2 只憑合成案例不夠；F2 兩條路徑混為一談；`split` 旗標多餘）——全部採納，見「審查後修訂」。審的是加上「Claude 修訂」之後、「審查後修訂」之前的版本。
- Codex 審 diff：整份 1 次（可上線，另提 5 點：拆批重送可能送出已換掉的舊文字、原文自己有深色背景時複製字色會看不到、版面更新後按鈕被翻兩次、新式顏色寫法繞過透明判斷、括號配錯被標成被截斷）＋驗收 2 次。5 點都先寫出失敗測試再修好；第一次驗收帶出的 2 點（外層被略過時誤拿掉按鈕譯文、父層字色透明時譯文沿用到透明色）也修好。
- 最後一次驗收剩 1 點沒修（審查次數用完）：外層區塊先因為太長被略過、之後網頁把它縮短變成可翻時，裡面那顆已單獨翻過的按鈕會被翻兩次。排進下一批（輸入框修正）一起改、一起審。
