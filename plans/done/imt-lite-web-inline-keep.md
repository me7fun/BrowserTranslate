# imt-lite 網頁翻譯（Google 引擎）行內重排原樣單位 `translate="no"` 與雙端一致性實作計畫

> Antigravity CLI 規劃草案（codex-dispatch plan-architect）。conversation：5bc20190-4bde-409f-9e53-556872e4a899；產出：2026-12-10T05:37:08.388Z；耗時 401s。
> 草案僅供 Claude 審閱修訂，並需經 Codex plan-review 後才作為實作依據。
> 需求：需求：imt-lite 網頁翻譯（Google 引擎）——行內重排裡的「原樣單位」（行內程式碼、按鍵、引用編號這類畫面上照原文顯示、不採用譯文的單位，腳本端叫 keep）送 Google 時標成不要翻譯，並讓伺服器和腳本用同一套判定。只動 imt-lite/ 底下。 現象與根因（已實測） - 腳本 0.15.39（commit 9ef2bba）把 webInlineSwallowed 改成「原樣單…

> Claude 修訂（2026-12-10）：草案由 Antigravity 產出；Claude 加了下面「動手前要先確認的三件事」，其餘照草案，待獨立審查後再修訂。

## 動手前要先確認的三件事（Claude 加）

1. **舊伺服器遇到 `asIs` 會不會回 400。** 草案假設舊伺服器會忽略 `units` 項目上的未知欄位。實作第一步先用 0.15.39 的 `validateWebpageRequest`（`git show 30e3b51:imt-lite/webpage.js`）實際丟一筆帶 `asIs` 的請求確認；如果會回 400，新腳本＋舊伺服器就會整批失敗，要改成腳本先看伺服器版本（或收到 400 後不帶 `asIs` 重送一次）再決定，並把做法補進本計畫。
2. **根因與實測依據。** 0.15.39（9ef2bba）腳本端 `webInlineSwallowed` 把 Google 改寫原樣單位（for→對於、break→Break、引號樣式、字串被翻）一律當吞字；docs.python.org controlflow 一頁 23 段被擋、全是誤擋，之後退到逐節點翻。實測（免費端點）：原樣單位的 `<a>` 加 `translate="no"` 後同頁 107 段全部通過兩邊判定，Google 會把屬性原樣送回。調查腳本與輸出在工作階段暫存 `inline39/`。
3. **驗收的對照數字。** 修之前（0.15.39、Google、僅譯文）：Python 頁 console `web-inline` fail 合計 23、`web-mark` fail 合計 26、nodesFail 1；react.dev「Thinking in React」inline fail 1、mark fail 1。修完要重量同兩頁。

## 定案（獨立審查後，Claude 裁決；和下面草案衝突時以本節為準）

範圍收窄成「只處理 Google 引擎」：

1. **協定**：`units` 項目加選填 `asIs`（1 起算、嚴格遞增、不重複、每個都在 1..units 的整數陣列；只能和 `units` 一起帶；空陣列等同沒帶）。`asIs` 用自己的幾行檢查，**不動** `marks.keep` 既有的檢查程式。已實測：現在的 `validateWebpageRequest` 遇到 `asIs` 會收下並丟掉這個欄位、不回 400，所以新腳本＋舊伺服器不用特別處理。
2. **快取鍵不變**：`asIs` **不放進** `paragraphKey`（Claude、PLaMo 的快取和手動編輯過的快取都照舊命中）。Google 的舊壞譯文靠讀快取時的再驗擋掉：Google 路徑讀快取時用這次請求的 `asIs` 驗，不合格就當沒命中、重翻後蓋掉。批內去重的身分（`baseUidOf`）只在 Google 路徑含 `asIs`（同文字不同原樣單位各自送、各自驗）；Claude、PLaMo 路徑在分流前把 `asIs` 拿掉，身分、去重、共用工作、prompt、快取讀寫都和不帶 `asIs` 時逐字相同（`asIs` 不在快取鍵裡，身分含它會讓兩個身分對到同一把鍵）。
3. **伺服器的新判定只用在 Google 路徑**（主翻譯、簡轉繁後的檢查、切片重送接回後的檢查、Google 讀快取）。Claude、PLaMo 路徑**完全不變**：不傳 `asIs` 給 `inlineOk`、不改提示詞、不改它們讀快取的行為（它們沒有被告知哪些是原樣單位，伺服器變嚴只會每次重跑又失敗）。`asIs` 欄位在這兩條路徑收下後不使用。
4. **`inlineOk(src, out, n, asIs)`**：只有列在 `asIs` 裡的單位才套「找得到原文就把多的字移到標記外；找不到原文又寫了帶字母的字 → 不合格」。沒帶 `asIs` 的請求（舊腳本）判定和現在逐字相同，包含「原文沒有字母的單位」現有的處理順序。
5. **`toHtml(text, asIs)`／`fromHtml`**：照草案（`<a i=k translate="no">`；開標籤接受 `i` 與選填 `translate=no`，屬性順序、引號、大小寫可變；其他屬性照舊回 null）。PLaMo 路徑呼叫 `toHtml` 不帶 `asIs`。
6. **切片重送與簡轉繁**：照草案改 `sameTags`、`pieceUntranslated`，並在 Google 兩處 `toHtml` 帶 `asIs`。
7. **腳本 0.15.40**：`formOf` 由 `q.kinds` 算出 `asIs`、`sendBatch`（同步與交件兩條）帶上。**不改** `memoKey`／`memoOf`／`remember`。更新變得不對的註解（腳本約 L3173「伺服器看的是移之前的，比這裡嚴」、`webpage.js` 約 L267–287）。
8. **一致性測試**：不寫「兩邊完全相等」。寫成「Google 路徑下伺服器收下的，腳本也收下」（伺服器合格 ⇒ 腳本 `webInlineDecode` 不回 null），樣本不含繞圈與超長的情況；`keep` 布林陣列和 `asIs` 整數陣列用同一個測試輔助函式互轉；瀏覽器模擬測試確認送出的 `asIs` 等於 `f.keep` 為真的位置。
9. **看得出伺服器有沒有吃到 `asIs`**：Google 的摘要紀錄行加 `asIs=<帶了原樣單位的段數>`。
10. **不做**：快取編輯器的檢查與訊息（來源不存 `asIs`，編輯器照舊；改壞程式碼單位的編輯會在下次 Google 讀快取時被擋掉重翻）；共用的整數陣列檢查函式；`remember()` 的整理。

**動手前先量（真的打 Google，免費端點，合計 30 次請求以內）**：帶 `translate="no"` 的 `<a>` 在 (a) 簡體轉繁體那一輪（sl=zh-CN、tl=zh-TW）、(b) 切片重送的單句請求，回來的標籤長什麼樣（屬性有沒有被拿掉、順序、引號）。把實際回來的寫法記在本計畫「審查紀錄」下面；如果屬性會被拿掉或內容會被改，停下來回報，不要硬做。

**驗收**：重啟伺服器後，Edge 開 Python 教學頁（Google、僅譯文）：截圖看先前被擋的段落（for／break／"bandwidth"／ask_ok(...)／loop:）行內程式碼原樣、句子通順；console 的 web-inline fail、web-mark fail 和修之前（23／26）比；伺服器摘要行看得到 `asIs=`。react.dev「Thinking in React」回歸（修之前 1／1）。

## 目標

1. **行內重排協定新增原樣單位欄位 `asIs`**：在網頁翻譯請求的 `units` 項目上新增選填欄位 `asIs`（1 起算、由小到大不重複的整數陣列），告訴伺服器哪些單位是腳本端不會採用譯文、照原文顯示的原樣單位（`<code>`、`<kbd>`、`<samp>`、`<var>`、無字母符號／引用編號、多節點 `webCiteMark`）。選用獨立欄位名 `asIs`（不沿用 `marks` 的 `keep`），既避免與 `marks.keep`（「不可留空的格號」）語意混淆，也讓舊伺服器自然忽略新欄位、不回 400。
2. **`google-html.js` 支援原樣單位的 `translate="no"` 屬性**：`toHtml(text, asIs)` 對列入 `asIs` 的開標籤輸出 `<a i=k translate="no">`；`fromHtml` 的開標籤解析接受 `i` 與選填 `translate="no"`（容許屬性順序調換、雙引號／單引號／無引號、大小寫與空白變動），其餘未知標籤、未知屬性或非法值照舊回 `null`。
3. **伺服器與腳本採用同一套原樣單位合格判定**：`webpage.js` 的 `inlineOk(src, out, n, asIs)` 補齊與腳本 `webInlineDecode`／`webInlineSwallowed` 完全一致的規則——對無字母單位與 `asIs` 指定單位，找得到原文（忽略空白）時先把前後多出的字移出到標記外再檢查標記外有無實質內容；找不到原文又含字母且非短括號標記則判定不合格。以跨模組自動測試鎖住雙端一致。
4. **切斷舊快取並釐清對其他引擎的影響**：將 `asIs` 納入 `paragraphKey`（只在 `units` 且 `asIs` 非空時寫入鍵，不調高 `INLINE_VERSION`）。所有含原樣單位的段落都換成新鍵，Google 舊快取裡被改寫程式碼的譯文不再命中，且 `readCachedText` 仍以 `inlineOk(..., entry.asIs)` 做第二道防線。對 Claude／PLaMo：不含原樣單位的段落快取完全不受影響；含原樣單位的段落首次 miss 後以帶 `asIs` 的新鍵重存。
5. **Claude／PLaMo 維持原提示詞與輸入格式、共用新驗證**：不修改 `prompts/webpage-inline-v1.md`、`promptItemOf` 與 PLaMo 的 `toHtml(text)`（不送 `translate="no"` 給 PLaMo），但 Claude（首輪與補翻）與 PLaMo 的 `inlineOk` 皆傳入 `asIs`，避免不合格譯文寫入快取。
6. **新舊版雙向相容與腳本升版 `0.15.40`**：新腳本 `0.15.40`＋舊伺服器（忽略 `asIs`，照舊運作不 400）與舊腳本 `0.15.39`＋新伺服器（不帶 `asIs`，照現有行為）皆不中斷。不動外殼標記區（`SHELL_NEEDED` 維持 1）；計畫寫明 YouTube／X 等只跑安裝版的網站需重裝腳本才拿得到 `0.15.40`。
7. **Google 切片重送與簡轉繁全鏈路支援 `translate="no"`**：修補切片重送中會被 `translate="no"` 影響的 `sameTags`、`pieceUntranslated` 與 `translateWebpageGoogle` 的兩處 `toHtml` 呼叫，確保 `splitHtmlSentences`、`inlinePieceOk`、`joinGooglePieces` 與多輪 `toHant` 在帶 `translate="no"` 時皆正常運作。

## 涉及檔案

### 程式碼修改（僅限 `imt-lite/` 底下）

- `imt-lite/google-html.js`
  - `OPEN_RE`（L14）改為嚴格屬性解析輔助函式 `parseOpenTag(tag)`，供 `fromHtml`（L82–85）使用。
  - `toHtml(text, asIs)`（L22–34）：新增選填參數 `asIs`，對命中的單位輸出 `<a i=${m[2]} translate="no">`。
- `imt-lite/plamo-translate.js`
  - `sameTags(src, out)`（L264–270）：原本用 `/<a i=(\d{1,3})>/g` 擷取 `src` 標籤編號，遇到 `<a i=k translate="no">` 會漏抓；改用 `fromHtml(src)` 擷取 `want` 集合，與 `out` 共用同一套標籤解析。
  - 經確認不需改動：`HTML_ATOM_RE`（L174，`<a\b[^<>]*>[\s\S]*?<\/a>` 已涵蓋 `translate="no"`）、`splitHtmlForPlamo`（L180–209）、`splitHtmlSentences`（L214–234）、`closeOpenLinks`（L239–259，`A_TAG_RE` 已涵蓋）、`plainOf`（L273–276）。
- `imt-lite/webpage.js`
  - `inlineOk(src, out, n, asIs)`（L271–282）、新增 `inlineFindOwn(own, raw)` 與調整 `inlineSwallowed(own, raw)`（L289–296）；匯出 `inlineSwallowed`（L1452–1483）。
  - `pieceUntranslated(srcHtml, outHtml)`（L312–316）：改以 `fromHtml(srcHtml)` 與 `fromHtml(outHtml)` 去頭尾空白後比對，避免 Google 僅調整屬性順序或引號（如 `<a translate="no" i="1">`）時漏判未翻片段。
  - 經確認不需改動：`inlinePieceOk`（L301–309，已透過 `fromHtml` 拆標籤）、`joinGooglePieces`（L1216–1227，已用 `/<[^<>]*>/g` 去標籤）、`toHant`（L1318–1367，原樣轉送 HTML 並透過 `ok` 回呼驗證）。
  - `baseUidOf`（L323）：`units` 身分納入非空 `asIs`（`U${units}A${asIs.join(',')}:${text}`）。
  - `validateWebpageRequest`（L332–387）：於 `it.units !== undefined` 分支驗證選填 `asIs`（並於非 `units` 分支拒絕 `asIs`）；抽出共用的正整數遞增陣列檢核，避免與 `marks.keep` 重複寫錯。
  - `paragraphKey`（L401–404）、`sourceOf`（L408–417）、`EDITABLE_SOURCE_KEYS`（L420）、`validateEditedText`（L425–459）：納入 `asIs` 並讓快取編輯器驗證與 `inlineOk` 一致。
  - `readCachedText`（L581–594）、`dedupeItems`（L597–608）：保留 `entry.asIs` 並傳給 `inlineOk`。
  - Claude 路徑 `runSharedJob`（L769、L797）與 `routeWebpage`（L911）：傳入 `asIs` 至 `paragraphKey` 與 `inlineOk`（不改 `promptItemOf` L465–472 與系統提示）。
  - PLaMo 路徑 `translateWebpagePlamo`（L1090、L1139）：傳入 `asIs` 至 `paragraphKey` 與 `inlineOk`（L1124 的 `toHtml(text)` 不傳 `asIs`）。
  - Google 路徑 `translateWebpageGoogle`（L1238、L1274–1278、L1300、L1391）：傳入 `asIs` 至 `paragraphKey`、`checkOut` 的 `inlineOk`，以及主翻譯（L1300）與切片重送（L1391）的 `toHtml`。
- `imt-lite/userscript/translate.user.js`
  - 版號更新：`@version`（L4）與 `VERSION`（L27）由 `0.15.39` 升為 `0.15.40`（不動 `[shell-begin]`…`[shell-end]` 區塊與 `SHELL_NEEDED`）。
  - `memoKey`（L11843–11848）、`memoOf`（L12031）、`remember`（L12632–12633）：`units` 鍵納入 `asIs`，且 `remember` 呼叫 `webInlineDecode` 時補傳 `s.f.keep`（修正原本沒傳導致舊伺服器壞譯文進 `memo` 的縫隙）。
  - `formOf`（L11980–11996）：由 `q.kinds` 整理 1 起算的 `asIs` 陣列，非空時掛在 `items[0].asIs`。
  - `sendBatch`（L12549–12555）：送出 `units` 項目時若 `it.asIs` 非空一併帶上 `asIs`。
  - 相關註解更新（L3025、L3119、L3128–3129、L11977、L12550、L12572）。

### 測試修改

- `imt-lite/test/google-html.test.js`
- `imt-lite/test/webpage-inline.test.js`
- `imt-lite/test/webpage-inline-http.test.js`
- `imt-lite/test/webpage-google.test.js`
- `imt-lite/test/webpage-google-pieces.test.js`
- `imt-lite/test/plamo-translate.test.js`
- `imt-lite/test/cache-edit-webpage.test.js`
- `imt-lite/test/userscript-webpage-inline.test.js`
- `imt-lite/test/userscript-webpage-browser.test.js`
- 版號斷言更新（`0.15.39` → `0.15.40`）：`imt-lite/test/userscript-static.test.js`（L87）、`imt-lite/test/userscript-browser.test.js`（L462）、`imt-lite/test/userscript-plamo.test.js`（L67）、`imt-lite/test/userscript-live.test.js`（L2037）。

### 確認不需修改

- `imt-lite/server.js`：沿用 `webpage.js` 匯出的驗證與翻譯函式，不需新增 `/api/settings` 的 `meta` 欄位。
- `imt-lite/google-translate.js`、`imt-lite/config.js`、`imt-lite/prompts/webpage-inline-v1.md`、`imt-lite/prompts/webpage-v3.md`。
- `imt-lite/settings.html`（未逐行開檔確認快取列表是否額外渲染 `source.asIs` 欄位，屬 (未驗證)；既有設計僅依賴 `editable` 與 `source.text`）。

## 步驟

### 步驟 1：更新 `imt-lite/google-html.js` 支援 `translate="no"`

1. 調整 `toHtml(text, asIs)`：若傳入非空的陣列或 `Set`，建立字串化編號集合 `noTrans`；遇到開標記 `⟦k⟧` 且 `noTrans.has(m[2])` 時輸出 `<a i=${m[2]} translate="no">`，否則維持 `<a i=${m[2]}>`。未傳 `asIs` 或為空時輸出與原先逐字相同。
2. 以 `parseOpenTag(tag)` 取代單一 `OPEN_RE`：
   - 確認標籤為 `<a ...>`（不分大小寫、不可自閉合 `/>`）。
   - 嚴格掃描所有屬性，要求完整消耗屬性字串無殘留字元；屬性名僅允許 `i`（必出現恰好 1 次，值符合 `/^\d{1,3}$/`）與 `translate`（最多 1 次，值不分大小寫必為 `no`）。屬性值可雙引號、單引號或不加引號，且左右引號須成對。
   - 任一不符（未知屬性如 `href`/`class`、`translate="yes"`、重複屬性、缺少 `i`）皆回 `null`，由 `fromHtml` 視為看不懂的標籤並回傳 `null`。
3. `fromHtml` 仍輸出 `⟦k⟧…⟦/k⟧` 並沿用既有實體解碼、巢狀檢查、未閉合檢查與非中日文補空白邏輯。

### 步驟 2：更新 `imt-lite/plamo-translate.js` 的 `sameTags`

1. 將 `sameTags(src, out)`（L264–270）擷取 `want` 的寫法從 `/<a i=(\d{1,3})>/g` 改為 `fromHtml(src)`：
   ```js
   function sameTags(src, out) {
     const srcBack = fromHtml(src);
     const back = fromHtml(out);
     if (srcBack === null || back === null) return false;
     const want = new Set(Array.from(srcBack.matchAll(/⟦(\d{1,3})⟧/g), (m) => m[1]));
     const got = Array.from(back.matchAll(/⟦(\d{1,3})⟧/g), (m) => m[1]);
     return got.length === want.size && new Set(got).size === got.length && got.every((k) => want.has(k));
   }
   ```
2. 如此一來，Google 切片重送帶 `<a i=k translate="no">` 時能正確比對所有標籤編號，PLaMo 原本的 `<a i=k>` 行為亦維持不變。

### 步驟 3：更新 `imt-lite/webpage.js` 協定、判定、快取與三條引擎路徑

1. **協定與 `validateWebpageRequest`（L332–387）**
   - 欄位名稱：`items[i].asIs`（選填，僅能與 `units` 並存）。
   - 規則與上限：須為陣列、長度 `<= units`（隱含上限為 `MAX_MARKS = 60`）、元素皆為 `1..units` 且嚴格遞增不重複的整數。錯誤訊息只含欄位名、索引與規則，不帶原文或 `id`。
   - 空陣列正規化：收下合法的 `asIs: []`，正規化後省略 `asIs` 鍵（僅在 `asIs.length > 0` 時保留 `asIs: asIs.slice()`），使 `asIs: []` 與省略 `asIs` 共享同一身分與快取鍵。
   - 互斥檢查：沒有 `units`（純文字、`frag`、`marks`）卻帶 `asIs` → 丟 `400 INVALID_REQUEST`（`items[${i}].asIs 只能和 units 一起帶`）；`units` 與 `marks`／`keep`／`frag` 互斥規則不變。
2. **原樣單位判定對齊腳本（L271–296）**
   - 抽出 `inlineFindOwn(own, raw)`（與腳本 `webInlineFindOwn` 相同，忽略空白比對原文，回 `[index, length]` 或 `null`）；`inlineSwallowed(own, raw)` 改用 `inlineFindOwn`。
   - `inlineOk(src, out, n, asIs)`：
     - 保留長度上限、`splitInline` 檢查、以及原文有字母但輸出為空即失敗的檢查（與 `webInlineDecode` 一致）。
     - 建立 `asIsSet` 與 `const free = b.free.slice()`，依 `b.order` 逐單位檢查 `keepAsIs = !LETTER_RE.test(own) || Boolean(asIsSet && asIsSet.has(num))`：
       - 若 `keepAsIs` 且 `hit = inlineFindOwn(own, raw)` 命中：把 `raw.slice(0, hit[0])` 與 `raw.slice(hit[0] + hit[1])` 移入相鄰 `free[j]`／`free[j + 1]`。
       - 否則若 `keepAsIs && inlineSwallowed(own, raw)`：回 `false`。
     - 以移動後的 `free.join('')` 檢查標記外實質內容是否被清空，最後檢查 `loopsBadly(src, out)`。
   - 於 `module.exports` 新增匯出 `inlineSwallowed` 供雙端一致測試使用。
3. **切片未翻檢查 `pieceUntranslated`（L312–316）**
   - 改為先對 `srcHtml` 與 `outHtml` 呼叫 `fromHtml`，任一為 `null` 回 `false`；比較 `a.trim() !== b.trim()`，完全相同且標記外有實質內容才回 `true`（消除 Google 改寫屬性引號／順序導致的漏判）。
4. **身分、快取鍵與快取編輯（L323、L401–459、L581–608）**
   - `baseUidOf`：`units` 分支加入 `Array.isArray(it.asIs) && it.asIs.length ? \`A${it.asIs.join(',')}\` : ''`。
   - `dedupeItems`：存入 `asIs: it.asIs`。
   - `paragraphKey`：新增參數 `asIs`，於 `input` 加上 `asIs: units && Array.isArray(asIs) && asIs.length ? asIs : undefined`；`INLINE_VERSION` 維持 `'webpage-inline-v1'`。
   - `sourceOf`：在 `e.units` 分支於 `e.asIs` 非空時寫入 `o.asIs = e.asIs`。
   - `EDITABLE_SOURCE_KEYS` 加入 `'asIs'`；`validateEditedText` 在 `src.units !== undefined` 時核對 `src.asIs` 格式（若無 `units` 卻有 `asIs` 判為格式不可編輯）並傳入 `inlineOk(src.text, text, src.units, src.asIs)`。
   - `readCachedText`（L591）：傳入 `entry.asIs` 給 `inlineOk`。
5. **三條翻譯路徑接入 `asIs`**
   - **Claude（`routeWebpage` L911、`runSharedJob` L769／L797）**：`paragraphKey` 與兩處 `inlineOk` 傳入 `asIs`；`promptItemOf` 與提示詞不動。
   - **PLaMo（`translateWebpagePlamo` L1090、L1139）**：`paragraphKey` 與 `inlineOk` 傳入 `asIs`；L1124 `toHtml(text)` 維持不帶 `asIs`。
   - **Google（`translateWebpageGoogle` L1238、L1274–1278、L1300、L1391）**：`paragraphKey`、`checkOut` 的 `inlineOk`、主翻譯 `toHtml(entries.get(u).text, entries.get(u).asIs)` 與切片重送 `toHtml(entries.get(u).text, entries.get(u).asIs)` 全部傳入 `asIs`。

### 步驟 4：更新 `imt-lite/userscript/translate.user.js` 並升版 `0.15.40`

1. `formOf`（L11990–11993）：由 `keep = q.kinds.map((x) => x !== 'text')` 產生 1 起算的 `asIs` 陣列，非空時寫入 `items[0].asIs`（空時不設此鍵）。
2. `sendBatch`（L12551）：當 `it.units` 存在且 `it.asIs` 非空時，請求 item 帶 `{ id, text, units, asIs }`；無原樣單位時維持 `{ id, text, units }`。
3. `memoKey`（L11843–11848）、`memoOf`（L12031）與 `remember`（L12632–12633）：
   - `memoKey` 在 `units` 分支納入非空 `asIs`，避免同段文字不同 DOM 結構共用頁內對照表。
   - `remember` 驗證 `units` 譯文時改呼叫 `webInlineDecode(o.text, it.text, s.f.esc, s.f.keep)`，避免舊伺服器回傳改寫過程式碼的譯文進入頁內 `memo`。
4. 升版：`@version`（L4）與 `VERSION`（L27）改為 `0.15.40`；確認未動到 `[shell-begin]`…`[shell-end]` 區段。
5. 部署提醒：一般網站由載入器自動拉取 `0.15.40` 覆蓋版；YouTube／X 等受 CSP 限制僅跑安裝版的網站，需由使用者透過設定頁重新安裝腳本才拿得到 `0.15.40`。

### 步驟 5：更新並補齊自動化測試

1. 依「測試方式」補齊單元、跨端一致性、HTTP 與瀏覽器模擬測試。
2. 更新 4 處寫死 `'0.15.39'` 的腳本版號測試至 `'0.15.40'`。
3. 執行完整測試套件確認全數通過。

## 測試方式

### 自動測試

全部使用假 `fetch`／假引擎替身（絕不連線真實 Google），於 `imt-lite/` 執行 `npm test`（`node --test test/*.test.js`）：

1. **`imt-lite/test/google-html.test.js`**
   - `toHtml(src, [1, 3])` 只在單位 1、3 輸出 `<a i=1 translate="no">`，單位 2 維持 `<a i=2>`；不傳 `asIs` 或傳 `[]` 與原本逐字相同。
   - `fromHtml` 接受 `<a i=1 translate="no">`、`<a i="1" translate="no">`、`<a translate="no" i="1">`、`<a translate='NO' i='1'>`、`<a translate=no i=1>` 及額外空白，並能與 `toHtml` 來回還原、正確補回非中日文空白。
   - `fromHtml` 仍對未知屬性（`<a i=1 class="notranslate">`、`<a i=1 href=x>`）、非法值（`<a i=1 translate="yes">`、`<a i=1 translate="">`）、缺 `i`（`<a translate="no">`）、重複屬性（`<a i=1 i=2>`、`<a i=1 translate="no" translate="no">`）與引號不配對回傳 `null`。
2. **`imt-lite/test/webpage-inline.test.js`**
   - `validateWebpageRequest`：`units` 搭合法 `asIs`（含最大 60 單位、`asIs: []` 正規化省略）；非法 `asIs`（越界 `0`／`units+1`、重複、降序、非整數、非陣列、無 `units` 卻帶 `asIs`、與 `marks`/`keep`/`frag` 並存）回 400 且錯誤訊息不含原文。
   - `paragraphKey`：不帶 `asIs` 的既有雜湊值逐字不變；帶 `asIs` 與不帶 `asIs`、不同 `asIs` 皆為不同鍵；`asIs: []` 與省略 `asIs` 同鍵；批內同原文不同 `asIs` 不去重。
   - `inlineOk(..., asIs)`：原樣單位被改寫成帶字母的字（`for` → `對於`、`bandwidth` 被改、`body` → `正文`）→ `false`；原樣單位包含原文且多出旁邊的字（即使原本標記外全空，如 `⟦1⟧fetch() 函式會拒絕⟦/1⟧`）→ 移出後標記外有實質內容故 `true`；括號短標記（`[note 1]` → `[註 1]`）→ `true`；原樣有字母單位變空 → `false`。
   - Claude 路徑：帶 `asIs` 時不傳進 `promptItemOf`、提示詞不變；若首輪改寫原樣單位 → 觸發補翻一次，補翻合格寫新鍵快取，仍不合格回 `fallback: true`。
   - PLaMo 路徑：帶 `asIs` 時送出的 HTML 仍為 `<a i=k>`（不帶 `translate="no"`），但輸出改寫原樣單位會被 `inlineOk` 擋下並回 `fallback: true`、不寫快取。
   - 快取編輯（同步補進 `imt-lite/test/cache-edit-webpage.test.js`）：`sourceOf` 寫入 `asIs`、`sourceEditable` 允許 `asIs`、`validateEditedText` 拒絕改寫 `asIs` 單位的譯文與非法 `source.asIs`。
3. **`imt-lite/test/userscript-webpage-inline.test.js`**
   - 跨端鎖定測試：匯入 `../webpage.js` 與 `../userscript/translate.user.js`，針對一組涵蓋程式碼單位、多餘字外移、改寫、短括號標記、空白、缺號、標記外全空的樣本矩陣，斷言 `server.inlineSwallowed(own, raw) === us.webInlineSwallowed(own, raw)` 與 `server.inlineOk(src, out, n, asIs) === (us.webInlineDecode(out, src, false, keepBool) !== null)` 逐筆相同。
4. **`imt-lite/test/webpage-google.test.js` & `imt-lite/test/webpage-google-pieces.test.js` & `imt-lite/test/plamo-translate.test.js`**
   - Google 主翻譯：帶 `asIs` 時送出的 HTML 含 `<a i=k translate="no">`，Google 原樣（或調換屬性順序、加引號）送回後通過 `checkOut` 並寫入帶 `asIs` 的新鍵；若 Google 仍改寫 `asIs` 單位則判 `inlineFail` 不寫快取；預先塞入無 `asIs` 的舊壞快取時，帶 `asIs` 的新請求不會命中。
   - Google 簡轉繁（`toHant`）：含 `<a translate="no" i="1">for</a>` 與簡體字的譯文，經一輪／多輪 `zh-CN → zh-TW` 轉換後保留程式碼並通過 `checkOut`；若 `toHant` 改壞 `asIs` 單位則保留上一輪譯文。
   - Google 切片重送：含 `asIs` 的長段落首輪繞圈 → `splitHtmlSentences` 不切開 `<a i=k translate="no">ask_ok('Do you really want to quit?')</a>` → `sameTags` 辨識 `translate="no"`（含屬性順序變換）→ `inlinePieceOk` 正常判別 → `pieceUntranslated` 抓得出「只改了 `<a translate="no" i="1">` 屬性格式但文字沒翻」的片 → 合格片經 `toHant` 與 `joinGooglePieces` 接回後通過 `checkOut`、寫快取。
   - 舊腳本相容：不帶 `asIs` 的 `units` 請求走新伺服器，行為與舊版相同。
5. **`imt-lite/test/webpage-inline-http.test.js` & `imt-lite/test/userscript-webpage-browser.test.js`**
   - HTTP 端點（同步與交件／取件）：接受 `units`＋`asIs`，非法 `asIs` 回 400。
   - 瀏覽器模擬：含 `<code>`／`<kbd>`／`[17]`／`[note 1]` 的段落送出 `units`＋正確 1 起算 `asIs`（且通過真實 `validateWebpageRequest`）；只有可翻連結的段落不送 `asIs`；模擬舊伺服器忽略 `asIs` 回傳被改寫程式碼的譯文時，新腳本不寫入 `memo` 並正常退回舊格式，不報錯；同原文不同 `asIs` 結構不共用 `memo`。
6. **版號回歸**：`test/userscript-static.test.js`、`test/userscript-browser.test.js`、`test/userscript-plamo.test.js`、`test/userscript-live.test.js` 更新至 `0.15.40` 並全數通過。

### 真機驗收

1. 使用者的 Edge 開啟 `https://docs.python.org/3/tutorial/controlflow.html`（Google 引擎、僅譯文模式）：
   - 截圖檢查全文多處（含先前被擋的 `for`、`break`、`"bandwidth"`、`ask_ok('Do you really want to quit?')`、`loop:` 等段落）：行內程式碼原封不動、譯文句子通順（不再退回逐節點翻成「環形：」）。
   - 開啟開發者工具 console，檢查 `[imt-lite:diag]` 的 `web-inline` fail 與 `web-mark` fail 數量回到接近 0。
   - 切換「顯示原文」確認還原無殘留。
2. 回歸測試：使用者的 Edge 開啟 `react.dev` 的「Thinking in React」（Google、僅譯文模式），確認行內程式碼、連結與排版無異常退化。

## 不做什麼

- 不更換 Google 翻譯端點（另案處理，見 `plans/imt-lite-google-pa.md`）。
- 不處理 Google 短字翻錯。
- 不調整舊格式（`marks`）中程式碼格檢查的嚴格度（`translate.user.js` L12049–12053）。
- 不修改 Claude（`prompts/webpage-inline-v1.md`）或 PLaMo 的提示詞／輸入格式（不送 `translate="no"` 給 PLaMo）。
- 不更動 `imt-lite/` 以外的任何檔案，不新增 `GET /api/settings` 的 `meta` 能力旗標，不動腳本外殼（`SHELL_VERSION`／`SHELL_NEEDED`）。
- 自動測試絕不發送真實網路請求到 Google。

## 風險與未知

1. **原樣單位內含簡體中文時的 `toHant` 多送一次**：`looksSimplified`（`google-html.js:129`）掃描整段 HTML（含 `<a i=k translate="no">…</a>` 內的字）。若網頁程式碼本身含簡體字註解且目標為 `zh-TW`，`toHant` 第一輪會多送一次 `zh-CN → zh-TW`；因 `translate="no"` 保護該段不變，會在 1–2 輪後自然停止（`changed === false` 或簡體字數未減少），不會無限迴圈也不會改壞程式碼，屬可接受的微幅開銷。
2. **切片重送的 `toHant` 若對單片破壞 `asIs` 內容**：切片重送的 `toHant`（`webpage.js:1410`）以 `tagsOk` 逐片檢查（不查 `asIs`），若 Google 在 `zh-CN → zh-TW` 轉換時罕見地把某片 `translate="no"` 拿掉並改寫原樣單位，該片會被 `toHant` 採納、直到 L1418 整段 `checkOut` 才被 `inlineOk(..., asIs)` 擋下（整段維持 `fallback: true`，不會寫壞快取）。此為安全失敗（safe fallback）。
3. **Google 回傳屬性或巢狀標籤的非預期變體**：實測免費端點 `translate_a/t?client=gtx&format=html` 會原樣送回 `translate="no"`，但 Google 若在特定語系回傳其他額外屬性（如 `class="notranslate"`）或把 `translate="no"` 拆成其他標籤，`fromHtml` 會保守回 `null` 觸發該段退回，不會把壞 HTML 放進頁面。日後若合併 `plans/imt-lite-google-pa.md` 切換至 `translate-pa` 端點，需重新以真機驗證 `translate-pa` 對 `<a i=k translate="no">` 的回傳格式（未驗證）。
4. **PLaMo／Claude 含原樣單位段落的單次快取未命中**：因 `asIs` 納入 `paragraphKey`，先前以 Claude 或 PLaMo 翻過且含 `<code>`／`[17]` 等原樣單位的段落會未命中舊快取一次（重翻後存新鍵）；不含原樣單位的段落快取完全保留。
5. **只跑安裝版腳本的網站（YouTube／X 等）**：因瀏覽器 CSP 阻擋載入器執行動態覆蓋版，這類網站若未透過設定頁重新安裝 `0.15.40`，仍會維持舊版 `0.15.39` 的行為（不送 `asIs`），相容不壞但無法享有本次修正。
6. **設定頁快取編輯畫面細節（未驗證）**：本次未開啟 `imt-lite/settings.html` 確認快取瀏覽介面是否會對 `source` 物件上的新鍵 `asIs` 做特別顯示；伺服器端已於 `EDITABLE_SOURCE_KEYS` 與 `validateEditedText` 支援 `asIs`，實作時若發現設定頁有白名單或標籤顯示邏輯需同步確認。

## 計畫審查紀錄
- 2026-12-10：每週 Codex 額度恢復前，使用者指定改由獨立 Claude 代理審（未送 Codex）。結果 needs-attention、無 critical／high；8 條意見。採納並寫進「定案」：快取鍵不放 asIs、新判定只用在 Google 路徑、移字放寬只對 asIs 單位、一致性測試改成單向、加 asIs= 紀錄欄位、不做 remember 整理與共用檢查函式、動手前補量簡轉繁與切片。不採納：快取編輯器專屬訊息（來源不存 asIs 後用不到）。已查證：現行伺服器收到 asIs 不回 400。
- 2026-12-10：實作後的 diff 由獨立代理審過（未送 Codex）。2 條、同一根因（身分含 asIs 而快取鍵不含 → Claude 共用工作時第二個請求拿不到 text、同批同文字送兩份／PLaMo 呼叫兩次），已修：asIs 只在 Google 路徑進身分；定案第 2 點已改正。

### 動手前量測（2026-12-10，免費端點 `translate_a/t?client=gtx&format=html`，共 3 次請求）

腳本：工作階段暫存 `inline40/probe.js`（輸出 `probe-out.txt`）。用現行 `google-translate.js` 的 translator，原樣單位的 `<a>` 手動加 ` translate="no"`。

- (a) 主翻譯 en→zh-TW，5 段（1 次請求）：屬性全數原樣送回，寫法和送出時逐字相同（`<a i=1 translate="no">`，雙引號、`i` 在前）；內容沒有被翻或改大小寫。只有引號被轉成實體（`decodeText` 會解）：
  - `Python 的<a i=1 translate="no">for</a>語句會依照項目在序列中出現的順序迭代…`
  - `<a i=1 translate="no">break</a>語句打破最內層的<a i=2 translate="no">for</a>或<a i=3 translate="no">while</a>迴圈。`
  - `僅給強制參數： <a i=1 translate="no">ask_ok(&#39;Do you really want to quit?&#39;)</a>`
  - `有關<a i=2 translate="no">&quot;bandwidth&quot;</a>和<a i=3 translate="no">loop:</a>標籤的詳細信息，請參閱<a i=1>Python 教程</a>。`（可翻連結 `<a i=1>` 照翻、標籤照語序搬）
- (b) 簡轉繁 sl=zh-CN、tl=zh-TW，8 段（1 次請求）：屬性與標籤寫法不變；`translate="no"` 裡的簡體字也不轉（`<a i=1 translate="no">ask_ok(&#39;这个问题&#39;)</a>`），標籤外照轉（`这个<a i=1 translate="no">for</a>语句…` → `這個<a i=1 translate="no">for</a>語句…`）。
- (c) 切片單句 en→zh-TW，4 句（1 次請求）：同 (a)，例 `只給強制參數： <a i=1 translate="no">ask_ok(&#39;Do you really want to quit?&#39;)</a> 。`、`循環語句可以有<a i=4 translate="no">else</a>子句；參考<a i=5>參考資料</a>。`

結論：屬性沒有被拿掉、順序與引號不變、內容不被改寫；回來的寫法 `fromHtml` 接受 `i` 加選填 `translate=no` 即可安全解析 → 照「定案」實作。
