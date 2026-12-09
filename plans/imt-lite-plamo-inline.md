# imt-lite 伺服器：PLaMo 網頁翻譯支援行內重排（units）

> 草案由 Antigravity（codex-dispatch plan-architect）產出，Claude 修訂：切片改成「先遮住標籤再用原本的切法」（不另寫一套四階段切分）；詞彙表比對改用去掉標籤的文字；補上量測數據與真機驗收的比較方法。

## 為什麼做（量測）

PLaMo 當網頁翻譯引擎時，連結多的段落常翻不出來：腳本送的是「每個文字節點一對標記」（marks），PLaMo 保不住十幾對標記、也不能調換順序，伺服器回 fallback，腳本再逐個文字節點各自翻——慢，而且句子不通。

在 RTX 4070 上直接打 llama-server 量（照正式路徑：超過 400 字切片、逐片帶上一片當上下文、輸出上限依長度）。22 段連結多的英文／日文段落：

| 送法 | 8B 合格 | 8B 耗時 | 2B 合格 | 2B 耗時 |
|---|---|---|---|---|
| 現行：每個文字節點一對 ⟦k⟧（marks） | 18/22 | 64.0 秒 | 17/22 | 25.3 秒 |
| 每個文字節點一對 `<a i=k>` | 18/22 | 38.2 秒 | 20/22 | 15.4 秒 |
| 只有連結一對 ⟦k⟧（units 原樣送） | 20/22 | 37.5 秒 | 21/22 | 14.9 秒 |
| **只有連結一對 `<a i=k>`（本計畫）** | **22/22** | **25.6 秒** | **22/22** | **10.4 秒** |

- 本計畫的送法在兩個模型各有 5 段調換了標籤順序（中文語序不同），標籤都跟著對的詞。
- 邊角 13 段（`&`、`<`、`>`、連結文字含句點如 `Dr. Smith`、相鄰連結、12 個連結、韓文、超過 400 字）：8B、2B 都 13/13。
- 另外試過不採用的：用文法（GBNF）強制標籤照原順序——格式一定合格，但語序不同時標籤會落在錯的詞上；整句不帶標記翻、連結的字各自翻再到整句裡找——45 個連結只找到 27 個。
- 量測腳本不進版控。

## 目標

1. 讓 `imt-lite/webpage.js` 的 `translateWebpagePlamo` 支援帶 `units`（行內重排）的段落：以既有 `imt-lite/google-html.js` 的 `toHtml` 將 `⟦k⟧…⟦/k⟧` 轉為 `<a i=k>…</a>`（並跳脫 `&`、`<`、`>` 與換行）後送 PLaMo，回來以 `fromHtml` 轉回 `⟦k⟧…⟦/k⟧` 並用 `inlineOk` 驗證；合格則寫入快取（存 `⟦k⟧` 格式）並回傳 `inline: true`，不合格照舊回 `fallback: true`（原文）且不寫快取。
2. `imt-lite/webpage.js` 的 `translateWebpage` 不再因 `model === PLAMO_MODEL` 而進入 `refuseInline`；當設定 `webpage.inlineReorder === false` 時維持既有拒絕行為（回 `fallback: true` 與最上層 `noInline: true`）。
3. `imt-lite/plamo-translate.js` 針對帶 HTML 標籤的長段落（超過 `CALLER_LIMITS.webpage.maxChunkChars`＝400 字）提供不切開 `<a i=k>…</a>` 標籤對與 HTML 實體的切片方式（例如連結內含 `Dr. Smith` 或空白時不從標籤中切開）；`<br>` 當成換行。
4. 維持既有行為不變：帶 `marks` 的段落不改、PLaMo 純文字段落行為與快取鍵逐字不變、快取鍵沿用既有的 `paragraphKey`、log 不印原文或譯文、不改油猴腳本也不升腳本版本號。

## 涉及檔案

- `imt-lite/webpage.js`（修改）
  - `translateWebpage`：移除 `refuse` 條件中的 `model === PLAMO_MODEL`，僅保留 `webpage.inlineReorder === false`。
  - `translateWebpagePlamo`：對帶 `units` 的未命中段落走 `toHtml` → `session.translate(..., { targetLang, html: true })` → `fromHtml(..., req.targetLang, text)` → `inlineOk`，失敗記 `inlineFail` 與警告 log、退回 `fallback` 且不寫快取；更新相關註解。
  - 既有已就緒、無需改動的相關函式：`dedupeItems`、`paragraphKey`（已含 `inline: units ? INLINE_VERSION : undefined`）、`readCachedText`（已對 `entry.units` 執行 `inlineOk`）、`sourceOf`／`sourceEditable`／`validateEditedText`（已支援 `units` 與 `glossary`）、`assembleItems`（已對合格 `it.units` 補上 `inline: true`）、`refuseInline`；檔案頂部已引入 `toHtml` 與 `fromHtml`。
- `imt-lite/plamo-translate.js`（修改）
  - 新增 `splitHtmlForPlamo(html, max)`（匯出）：遮住所有 HTML 成分後用原本的 `splitForPlamo` 切，再照長度切回；切點會落在標籤裡就整段不切。`splitForPlamo` 本身不改。
  - `session.translate(…, { html })`：`html` 時用 `splitHtmlForPlamo`、每一片譯文的標籤編號要和那一片原文相同（否則 `PLAMO_TAGS`）、詞彙表比對用去掉標籤的文字。
- `imt-lite/google-html.js`（不修改，直接沿用）
  - 沿用 `toHtml`、`fromHtml`、`decodeText`（`sourceJoined` 是內部函式，由 `fromHtml` 自己呼叫）。
- `imt-lite/test/webpage-inline.test.js`（修改）
  - 更新原有兩條「PLaMo 拒絕 units（回 `noInline`）」測試，改驗 PLaMo 預設接受 `units` 與 `webpage.inlineReorder: false` 時拒絕；補齊 PLaMo `units` 各類成功／失敗／快取／跳脫／log 測試。
- `imt-lite/test/plamo-translate.test.js`（修改）
  - 新增 `splitHtmlForPlamo` 純函式測試與 `createPlamoTranslator`（搭 `imt-lite/test/fixtures/fake-llama-server.js`）長 HTML 段落切片送翻測試。
- `imt-lite/test/plamo-routes.test.js`（修改）
  - 新增 `/translate/webpage` 與 `/translate/webpage/submit`＋`/translate/webpage/poll` 在 PLaMo 引擎下處理 `units`（含快取命中／未命中、長段切片、`inlineReorder: false`）的 HTTP 整合測試。
- `imt-lite/test/webpage-markers.test.js`（不修改，作為回歸驗證）
  - 確認 PLaMo 帶 `marks` 的既有測試持續通過。

## 步驟

### 1. `imt-lite/plamo-translate.js`：不切開標籤的切片、每一片各自驗標籤

1. `splitHtmlForPlamo(html, max)`（`toHtml` 的輸出專用）：
   - 長度不超過 `max` → 原樣一片。
   - 遮罩：所有 HTML 成分都換成同樣長度的字母 `x`——`<a i=k>` 到下一個 `</a>` 整對（中間有什麼都算，包含 `<br>`）、標籤外的 `<br>`、實體（`&amp;`、`&lt;`、`&gt;`、數字實體）。遮罩後長度和原字串相同，句末、逗號、空白只會出現在標籤外的一般文字。
   - 把遮罩後的字串交給原本的 `splitForPlamo(masked, max)`，照每片的 `text.length`、`sep.length` 依序切回原字串。
   - 一次只取第一片、從切點重新找下一片。切點落在被遮罩的成分裡面（只能硬切時才會）→ **退到那個成分的開頭**；成分就在片頭（它自己比 `max` 長）→ 整個成分自己一片，只有這一片超過 `max`（太長翻不出來就那一段退回，不送出不完整的標籤）。（實作審查後改的；原本是「整段不切、回一片」，沒有空白的中日文長段落會整段一次送。）
   - `<br>` 不當成換行切點（被遮成字母）：帶 units 的段落腳本本來就不含換行，這裡只求不切壞、不丟字。
2. `session.translate(text, { …, html = false })`，`html === true` 時：
   - 用 `splitHtmlForPlamo` 切片。
   - 每一片翻完就比對標籤編號：那一片譯文裡的 `<a i=k>` 編號，要和那一片原文的完全相同（每個各一次）。不同 → 丟 `PLAMO_TAGS`（不是致命錯誤：網頁那一段退回原文、不寫快取）。這樣第一片把 1 標成 2、第二片又從上下文抄回 1 的情況，在片的層級就擋下，不會靠整段驗證「編號各出現一次」矇混過去。
   - 每片的詞彙表比對用 `plainOf(piece.text)`（去掉 `<…>`、解開實體；解不開就用原字串）。
   - `pieceOk(那一片原文, 那一片譯文)`：呼叫端另外給的逐片檢查，回 false 同樣丟 `PLAMO_TAGS`。網頁給的是 `inlinePieceOk`（`webpage.js`）：那一片原文標記外有實質內容、譯文標記外卻全空 → 不合格（整段的 `inlineOk` 只看得出「整段的標記外全空」）。
3. 輸出上限仍用 `nPredictFor(piece.text.length, …)`。`splitForPlamo` 本身不改。
### 2. `imt-lite/webpage.js`：開放 PLaMo 接收 `units` 並接上 `toHtml`／`fromHtml`／`inlineOk`

1. 修改 `translateWebpage`（約 L774）：
   - 將 `const refuse = model === PLAMO_MODEL || Boolean(settings.webpage && settings.webpage.inlineReorder === false);` 改為 `const refuse = Boolean(settings.webpage && settings.webpage.inlineReorder === false);`。
   - 同步更新 L62–63、L772–773 與 L983 的註解，說明 PLaMo 已透過 HTML 標籤支援 `units`。
2. 修改 `translateWebpagePlamo`（約 L987–1080）：
   - 在區域變數補計數 `let inlineFail = 0;`。
   - 在 `for (const u of missTexts)` 迴圈內取出 `const { text, marks, keep, units } = entries.get(u);`。
   - 送翻輸入：帶 `units` 時送 `toHtml(text)` 並傳 `{ targetLang: req.targetLang, html: true }`；其餘（純文字、`frag`、`marks`）維持送原 `text` 與 `{ targetLang: req.targetLang }`（逐字不變）。
   - 驗證輸出：
     - `let dst = isBlank(r.dst) ? null : r.dst;`
     - 若 `dst !== null && units`：先以 `fromHtml(dst, req.targetLang, text)` 轉回 `⟦k⟧` 並處理實體與目標語空白，再檢查 `dst !== null && !isBlank(dst) && inlineOk(text, dst, units)`；任一不過則設 `dst = null`、`inlineFail += 1`、記一行不含原文譯文的警告 log。
     - `marks` 驗證分支維持原樣不動（`validateWebpageRequest` 已保證 `units` 與 `marks` 互斥）。
     - 若 `dst === null`：照舊 `fallback += 1; fallbackTexts.add(u); continue;`（不寫快取）。
     - 若合格：照舊寫入 `translations.set(u, dst)` 與 `cache.set(...)`（快取存 `⟦k⟧` 譯文與 `sourceOf` 含 `units`、`glossary`），最後由既有的 `assembleItems` 自動帶出 `inline: true`。
   - `session.translate` 丟 `PLAMO_TAGS`（某一片的標籤編號對不上）：照「一段翻不出來」處理（退回原文、不寫快取），另外計入 `inlineFail`。
   - 摘要 log（約 L1055）：這一批有送出帶 units 的段落時附加 ` inline=${送出的段數}`，有不合格的再附加 ` inlineFail=${inlineFail}`（兩個都是 0 時 log 和以前逐字相同）；不印原文、譯文、HTML。真機驗收靠 `inline=` 確認真的走到這條路。

```js
// imt-lite/webpage.js translateWebpagePlamo 迴圈內（示意）
const { text, marks, keep, units } = entries.get(u);
r = await session.translate(units ? toHtml(text) : text, units ? { targetLang: req.targetLang, html: true } : { targetLang: req.targetLang });
retried = retried || r.retried;
let dst = isBlank(r.dst) ? null : r.dst;
if (dst !== null && units) {
  dst = fromHtml(dst, req.targetLang, text);
  if (dst === null || isBlank(dst) || !inlineOk(text, dst, units)) {
    dst = null;
    inlineFail += 1;
    log.warn(`[imt-lite] ${ts()} 警告：網頁翻譯 model=${model} 一段的行內重排標記對不上，退回原文、不寫快取`);
  }
}
```

### 3. 失敗情境處理對照

| 失敗情境 | 觸發條件 | 預期行為 |
|---|---|---|
| 標籤不合格 | `fromHtml` 回 `null`（巢狀 `<a>`、未閉合、孤立 `</a>`、未知標籤如 `<b>`/`<span>`、殘留 `⟦`/`⟧`）或 `inlineOk` 回 `false`（缺對、重複、超出 `1..units`、補零 `<a i=01>`、含字母單位變空、原文有實質自由文字但譯文標記外全空、超過 `MAX_ITEM_CHARS`） | 該段回 `{ id, text: 原文, fallback: true }`（不帶 `inline: true`）、不寫快取、計入 `fallback` 與 `inlineFail`、記警告 log（不含內容）；同批其他段落照常回傳並寫快取，整批不失敗。 |
| 跳脫字元 `&` `<` `>` | 原文含 `&`、`<`、`>`、字面 `<a i=1>` 或 `<\|` | 送出前 `toHtml` 全數跳脫（`<\|` 變 `&lt;\|`，不觸發控制標記）；`fromHtml` 先拆標籤再由 `decodeText` 單次解碼，保留字面內容。若 PLaMo 把 `&lt;`/`&gt;` 反跳脫成未跳脫的 `<`/`>` 或多出未知標籤 → `fromHtml` 回 `null` → 該段 `fallback: true`、不寫快取（不猜測）；若反跳脫成假 `<a i=1>` → 由 `fromHtml`（未閉合／巢狀）或 `inlineOk`（重複編號）攔截 → `fallback: true`。 |
| 切片（> 400 字） | `toHtml` 後長度 > 400（含連結內句點如 `<a i=1>Dr. Smith</a>`、長連結單獨 > 400、多段合併） | `splitHtmlForPlamo` 不切開 `<a …>…</a>`、`<br>`、實體（切點會落在裡面就整段不切）；若某片回 `PLAMO_TRUNCATED`／`PLAMO_EMPTY`／`PLAMO_HTTP_ERROR` → 該段 `fallback: true`、不寫快取；若某一片的標籤編號和那一片原文不同（缺漏、跨片誤抄）→ `PLAMO_TAGS` → `fallback: true`、不寫快取；其餘格式問題由 `fromHtml`／`inlineOk` 擋下；致命錯誤（`TIMEOUT`、`CANCELLED`、`PLAMO_CRASHED` 等）照舊整批失敗。 |
| 快取命中舊資料 | 同鍵底下有損壞／空白／舊版非 `⟦k⟧`（如存成 `<a i=1>`）譯文；或同原文曾存過純文字／`marks`／他引擎／另一模型大小 | 鍵由 `paragraphKey`（含 `model: 'plamo'`、`plamoGlossary`、模型大小標記、`inline: 'webpage-inline-v1'`）隔離，不與純文字／`marks`／Claude／Google／不同模型大小互撞；同鍵下的壞資料由 `readCachedText` 的 `inlineOk` 擋下並回 `null`，當未命中重翻並覆蓋寫回合格譯文。 |
| 設定關閉時 | `settings.webpage.inlineReorder === false` | `translateWebpage` 走 `refuseInline`：帶 `units` 的段落不呼叫 PLaMo、不讀寫快取、不進紀錄，回 `fallback: true` 且回應最上層帶 `noInline: true`；同批非 `units` 段落照常翻譯；舊設定無此鍵時預設開啟。 |

### 4. 更新與補齊測試

依下列「測試方式」更新 `imt-lite/test/webpage-inline.test.js`、`imt-lite/test/plamo-translate.test.js`、`imt-lite/test/plamo-routes.test.js`，執行 `imt-lite` 全套測試確認無回歸，再進 Edge 真機截圖驗收。

## 測試方式

### 1. 單元與整合測試（假 PLaMo，不啟動真模型）

執行 `npm test`（對應 `imt-lite/package.json` 的 `node --test test/*.test.js`），涵蓋以下測項：

- **`imt-lite/test/plamo-translate.test.js`（純函式＋假 `llama-server`）**
  - `splitHtmlForPlamo(s, max)`：
    - `<= max` 原樣一段；所有情境皆滿足 `pieces.map(p => p.text + p.sep).join('') === s`（不丟字）。
    - `<a i=1>Dr. Smith</a>`、`<a i=1>What?</a>`、`<a i=1>あ。い</a>` 超過 `max` 時不從標籤內句末標點切開。
    - 超過 `max` 且無句末標點時，軟切（空白／逗號）不會切在 `<a i=1>` 內的空白或連結文字空白處，也不切開 `&amp;`／`<br>`／UTF-16 代理對。
    - 連結文字裡有 `<br>`（`<a i=1>first<br>second</a>`）整對不切開；標籤外的 `<br>` 不會被切成兩半、也不會消失（每片 `text + sep` 接起來等於原字串）。
    - 單一 `<a i=1>…</a>` 本身超過 `max`：整段回一片（不送出不完整的標籤）。
    - 每一片單獨看，`<a i=k>` 與 `</a>` 都成對。
    - `splitForPlamo` 沒有改：既有純文字測試逐字一致；`session.translate` 不帶 `html` 時送出的提示和改之前相同。
  - `createPlamoTranslator` 搭 `imt-lite/test/fixtures/fake-llama-server.js`：送超過 400 字且含 `<a i=1>Dr. Smith</a>` 的 `html: true` 段落，確認 `completions()` 每次送出的 prompt 皆含完整配對的 `<a …>…</a>`，接回後可通過 `fromHtml` 與 `inlineOk`。另一條：兩片的段落，假模型在第一片把編號 1 寫成 2、第二片把 2 寫成 1（整段看編號各一次）→ `PLAMO_TAGS`，不回譯文。
- **`imt-lite/test/webpage-inline.test.js`（替身 `deps.plamo` 假 PLaMo）**
  - **PLaMo 正常流程**：混批（`units`＋純文字＋空白段）送 PLaMo 時，`units` 段傳入 `toHtml` 字串與 `{ html: true }`、純文字段原樣送且不帶 `html: true`；假 PLaMo 調換 `<a i=2>` 與 `<a i=1>` 回傳 → 回應帶 `inline: true`、不帶 `noInline`、快取以 `paragraphKey`（含 `plamoGlossary` 與 `units`）存 `⟦k⟧` 格式且 `source` 帶 `units` 與 `glossary: true`；第二次相同請求全命中快取（不呼叫 PLaMo）且仍回 `inline: true`。
  - **跳脫與空白**：原文含 `&`、`<`、`>`、字面 `<a i=1>`、`\n` → 來回不變；目標 `en` 標籤旁空白被吃時 `fromHtml` 補回（原文黏著如 `Wiki⟦1⟧pedia⟦/1⟧` 不誤補），目標 `zh-TW`／`ja` 不補。
  - **標籤不合格與跳脫失敗**：假 PLaMo 回巢狀 `<a>`、未閉合、未知 `<b>`、未跳脫 `<` / `>`、缺對、重複、補零 `<a i=01>`、含字母單位空白、標記外全空 → 該段回 `fallback: true`（原文、不帶 `inline`）、不寫快取、log 記 `inlineFail=1` 與警告且不含原文／譯文；同批其他段不受影響。
  - **快取命中舊／壞資料**：預先在 `units` 鍵塞入壞標記或原始 `<a i=1>` → `readCachedText` 判未命中、重新呼叫 PLaMo 並覆蓋寫回合格譯文；純文字與 `marks` 鍵不與 `units` 互撞。
  - **設定關閉**：`models.webpage: 'plamo'` 且 `webpage.inlineReorder: false` → 帶 `units` 段落不呼叫 PLaMo、不讀寫快取、回 `fallback: true` 與 `noInline: true`；整批全 `units` 不 `begin`、不記紀錄；同批純文字照常翻。
  - **既有回歸**：`marks` 段落走 PLaMo 不經 `toHtml`（維持 `imt-lite/test/webpage-markers.test.js` 全過）、純文字段落快取鍵與改動前雜湊一致、批內重複 `units` 去重後兩筆都帶 `inline: true`、log 絕不含原文／譯文／HTML。
- **`imt-lite/test/plamo-routes.test.js`（真 `createServer`＋假 `llama-server`）**
  - `POST /translate/webpage` 送帶 `units` 的段落（短段與超過 400 字的長段，全部會成功）：第一次 `X-Cache: MISS`、回 `inline: true`、沒有 `noInline`；同一批再送一次 `X-Cache: HIT`。另一個請求帶會失敗的段落（`QZEMPTY`）：那段 `fallback: true`、不寫快取（再送仍是 MISS）。交件／取件路徑：交件當場回 200 或之後取件拿到，兩種都接受，只驗最後的 items。`PUT /api/settings` 設 `webpage.inlineReorder: false` 後再送，回 `noInline: true`。

### 2. 真機驗收（Edge 實機操作＋逐張截圖）

依 `CLAUDE.md` 驗收規則，在真實 Edge 啟動含本機 PLaMo 模型的伺服器進行端對端驗收（若用臨時埠測試，驗收後須重開正式埠設定頁以恢復油猴配對），並在回報中分開列出「截圖看過的」與「只有程式驗的」：

1. 在設定頁將網頁翻譯模型設為本機 PLaMo（實測 2B／8B 皆可，至少驗主力使用大小，若兩者皆有模型檔則各抽檢）。
2. 在真實連結密集網站（英文維基如 `Drum_brake` 歷史節、`Electric_car` 首段、`Honey_bee` 含 External links，及一篇含多連結與超過 400 字長段的日文維基頁面）以「僅顯示譯文」模式翻譯整頁。
3. 逐張截圖檢視頁首、正文、頁尾、選單：
   - 確認含多個連結／粗體的段落語序通順，連結文字與對應網址一致（滑鼠移上連結檢查目標 URL）。
   - 確認超過 400 字且含連結（含縮寫句點如 `Dr.` 或 `&` 符號）的長段落正常翻完、無殘留 `<a`／`&amp;`／`⟦k⟧` 破版。
   - 確認「顯示原文」與「再翻一次」能正確還原順序與重套譯文。
   - 檢查伺服器 log：確認沒有 `網頁翻譯不收行內重排`，log 無原文譯文外流。
4. 確認真的走到新路徑：伺服器紀錄裡 `model=plamo` 的批次要有 `inline=` 大於 0（腳本在同一批同時有 marks 與 units 的段落時會把 units 降級，頁面看起來正常不代表送過 units）；畫面上挑語序調換的句子，滑鼠移到連結上看網址對不對。
   改前改後比較（同一頁，例：英文維基 Tea）：改前看「不收行內重排 … units=N」的段數與之後各批 `fallback=` 的加總（腳本改送 marks 後翻不出來的）；改後看 `inline=`、`inlineFail=`、`fallback=`。兩邊量的是不同事件，所以只比「最後退回逐節點翻的段數」與畫面，不比單一數字。
5. 家裡的 Edge 還開著原版「沉浸式翻譯」擴充功能，它會自動翻英文頁：驗收前確認那一頁是我們翻的（看伺服器紀錄），不是它翻的。

## 不做什麼

- 不修改油猴腳本 `imt-lite/userscript/translate.user.js`，不升級腳本 `@version`。
- 不修改帶 `marks` 段落的 PLaMo 翻譯路徑（維持原樣直接送 `⟦k⟧`、`marksOk` 驗）。
- 不修改 `imt-lite/google-html.js`、`imt-lite/config.js`、`imt-lite/server.js`、`imt-lite/live-plamo.js` 或 `imt-lite/settings.html`（皆已具備所需功能）。
- 不新增快取鍵欄位、不變更既有 PLaMo 純文字／`marks`／`frag` 的 `paragraphKey` 雜湊，也不對既有磁碟快取做遷移。
- 不對 PLaMo 路徑新增 `units` 不合格後的第二次補翻（`translateWebpageGoogle` 亦無補翻；單段直接回 `fallback: true` 由腳本退路處理）。
- 不做 PLaMo 簡體轉繁體後處理，也不更動反白、輸入框、影片字幕、直播字幕的 PLaMo 行為。

## 風險與未知

- **詞彙表**：比對用去掉標籤、解開實體的文字，所以含 `&` 的詞條照樣命中、`a`／`br` 這類短詞條不會被標籤誤觸發。提示裡的原文仍是跳脫過的（`AT&amp;T`），詞條寫的是 `AT&T`——模型對得上對不上沒有量過，對不上時只是那個詞條沒生效。
- **跨片誤抄編號**：第 2 片帶第 1 片當上下文，小模型可能抄到上一片的編號。每一片各自比對編號，抄錯就 `PLAMO_TAGS`、那段退回，不會寫進快取。
- **超過上限的一片**：單一連結文字比 400 字長時，那個連結自己一片、超過上限，輸出上限仍是 1536 token、單次期限 20 秒，太長會截斷或逾時 → 那段退回（照舊由腳本逐節點翻）。這種段落很少見，先不另外處理。
- **PLaMo 對實體反跳脫行為未在全語種窮舉**：實測涵蓋 8B／2B 各 22 段英／日連結段落，但未涵蓋所有含複雜 `<`、`>`、`&` 數學式或程式碼的段落；若 PLaMo 偶爾將 `&lt;`／`&gt;` 反跳脫為原始 `<`／`>`，`fromHtml` 會保守回 `null` 退回 `fallback`（安全但會略增該類段落的退回率）。
- **`toHtml` 膨脹觸發更多切片**：每對 `⟦k⟧…⟦/k⟧` 轉為 `<a i=k>…</a>` 多 4 字元，原本 350–399 字且連結多的段落會超過 400 字上限而切片，略增推論次數；切片邊界對語序跨度極大的超長單句可能略有影響，需以真機長段截圖確認。
- **其餘未逐檔檢視的測試檔 `(未驗證)`**：已檢視 `webpage.test.js`、`webpage-inline.test.js`、`webpage-markers.test.js`、`webpage-frag.test.js`、`webpage-google.test.js`、`plamo-translate.test.js`、`plamo-routes.test.js`、`google-html.test.js`，但未枚舉 `imt-lite/test/` 內其他所有測試檔 `(未驗證)`；實作後須以完整 `npm test` 確認沒有其他測試斷言 PLaMo 必須回 `noInline`。

## 計畫審查紀錄
- Codex 審計畫（needs-attention，7 條，全部採納）：連結文字裡有 `<br>` 時遮罩漏掉 → 改成遮住所有 HTML 成分；整段驗證會放行跨片錯置的編號 → 每一片各自比對編號（`PLAMO_TAGS`）；`<br>` 的替代字元可能被切開、片尾的會消失 → `<br>` 也遮成字母、不當切點；「併到下一片」保證不了大小 → 切點落在標籤裡就整段不切；HTTP 測試的快取預期與現有行為衝突（失敗段不寫快取、交件可能當場回）→ 改寫測項；真機驗收可能沒走到 units → 摘要 log 加 `inline=`、驗收看它；`webpage-inline-http.test.js` 沒有要改的斷言 → 拿掉。
- Codex 審 diff（approve，3 條，全部查證成立、已修）：切點落在短連結裡就整段不切 → 改成退到那個成分的開頭再切；某一片把標記外的句子整個漏掉仍會通過 → 加逐片檢查（`pieceOk`／`inlinePieceOk`）；重試過仍不合格而退回的段沒記到 retried → 補上。
- Codex 複審＋驗收（共送 3 次，上限）：前 3 條確認修好；另 2 條（標記外只剩標點也會通過、前面的片重試過後面才失敗時沒記到 retried）已修並驗收通過；驗收時再指出逐片檢查會誤擋只用數學符號表達的譯文（`≥`）→ 數學符號也算有內容（這一行沒有再送驗）。
- 真機驗收時發現（審查之後才加，沒有送驗）：模型偶爾在上一個 `<a>` 還沒關時就開下一個（`<a i=5>水中<a i=2>浸泡</a>`），瀏覽器解析 HTML 時會先把前一個關掉，這裡照同一條規則補 `</a>`（`closeOpenLinks`）再驗；多出來的 `</a>`、結尾沒關的不補，照舊判不合格。

## 真機驗收（英文維基 Teapot，PLaMo 8B）
- 改前：伺服器 2 次回「不收行內重排」→ 整頁改用舊格式；首段語序是照英文原樣排的、開頭殘留冠詞。
- 改後：沒有「不收行內重排」；`inline=` 共 26 段（其餘命中快取）、`inlineFail=0`；首段通順、7 個連結都指到對的條目；頁首、正文、頁尾、選單截圖逐張看過。
- 仍會退回逐節點翻的：含斜體等其他行內元素的段落照舊走舊格式（這次不改），整頁 1 段，句尾留下一小截沒接上的片段。
