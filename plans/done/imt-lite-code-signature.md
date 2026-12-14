# imt-lite 網頁翻譯：程式文件的方法簽名不翻

> Claude 撰寫（plan-architect 這次因為工作區同時有別的改動而不採用其輸出）。調查依據：`.claude/state/code-signature.md`。行號是 0.15.42 工作區當下的，動手前自己重新定位。

## 目標

程式文件頁的「方法簽名」被翻掉。例：docs.python.org/3/tutorial/datastructures.html 的

```html
<dt class="sig sig-object py" id="list.append"><span class="sig-prename descclassname"><span class="pre">list.</span></span><span class="sig-name descname"><span class="pre">append</span></span><span class="sig-paren">(</span><em class="sig-param"><span class="n"><span class="pre">x</span></span></em><span class="sig-paren">)</span><a class="headerlink" href="#list.append">¶</a></dt>
```

用 Google 引擎時 `list.pop` 變成「列表。流行音樂」。

修法：腳本在整理段落文字時，把「簽名容器」裡的字當成程式碼。現有的機制就會接手——整段只有程式碼就不送；段落裡夾著的程式碼當原樣單位。三個引擎（Google／Claude／PLaMo）一起生效。伺服器不動。腳本升一個版本號。

## 安全方向與已知不處理（規則式判斷，照 docs/knowledge/pitfalls/heuristic-rules-under-adversarial-review.md）

**安全方向：寧可漏翻（留原文），不要把簽名翻掉。** 識別字被翻是錯誤資訊（`pop`→「流行音樂」會誤導讀者）；留英文只是少翻一點。但範圍只限「簽名容器」，不可擴大成所有 `dt`、所有等寬字。這句話寫進新函式的註解。

已知不處理——**往危險方向錯（簽名照樣被翻，和修改前一樣）**：
- 沒有下列 class 標記的文件站：Sphinx 2 以前（參數用 `<em>`、沒有 `sig-param`）、cppreference、手寫的 API 頁。
- 只靠等寬字型呈現、沒有 `<code>`／`<pre>` 也沒有標記的簽名。
- 超過這份清單的其他文件產生器（Doxygen、TypeDoc、rustdoc 以外的 `code-header` 變體…）——真機看到再加 class。

已知不處理——**往安全方向錯（該翻沒翻，是這次新增的行為）**：
- 簽名容器裡夾的自然語言：Sphinx `dt.sig` 尾端的「[source]」「[原始碼]」連結字、javadoc 簽名裡的註解標記等，會跟著留原文。
- 非程式文件的網站剛好用了同名 class（`sig-object`、`sig-name`、`code-header`、`member-signature`…）包一般文字：那一塊（含它裡面所有子段落）不翻。

不做：「計算後字型是等寬＝程式碼」的通用規則（日文舊站內文用等寬字會被整頁吞掉），列為另案。

審查請只報：清單以外的錯誤，或比修改前更差的情況（原本翻對、現在翻錯或該翻的大段內容不翻）。

## 現況（已讀碼確認）

- `extractPara`（約 11435）走訪段落的子節點；`codey = inCode || tag === 'CODE' || WEB_INLINE_LITERAL.has(tag)`（約 11507；`WEB_INLINE_LITERAL`＝KBD／SAMP／VAR，約 10336）；往下走時 `pushKids(n, inCode || lit || tag === 'CODE', …)`（約 11522）。文字節點因此帶 `code:true`。
- 整段只有程式碼：`codeOnly` 成立 → `classify` 判 skip 'code' → 不送、不動 DOM。
- 段落裡夾程式碼：行內重排把程式碼單位標成 keep（送出時列進 asIs）；舊格式（marks）程式碼那格被改寫就整段作廢；逐節點送法不送程式碼節點。
- Sphinx 4 以後的簽名沒有 `<code>`，全是 `<span class="pre">`、`<em class="sig-param">` → `inCode` 一直是 false → 照送。`DT` 屬 `WEB_KIND_LABEL_TAGS`，kind＝label。
- MDN 的 `dt` 用 `<code>`、MDN 與 Microsoft Learn 的語法區塊用 `<pre>`：現在已經不翻。

## 涉及檔案

- `imt-lite/userscript/translate.user.js`：新增一個純函式；`extractPara` 三處；版本號。外殼區段（`[shell-begin]…[shell-end]`）不動。
- `imt-lite/test/userscript-webpage-pure.test.js`：純函式真值表。
- `imt-lite/test/userscript-webpage-browser.test.js`：新增一頁程式文件樣本與測試。
- 版本號相關的測試檔（見步驟 3）。
- `.claude/state/imt-web-types.md`（不進 git）：類型表加第 13 類「程式簽名／API 宣告」，代表頁 docs.python.org/3/tutorial/datastructures.html。

## 步驟

### 1. 新增純函式 `webSigCode(tag, cls)`（放在 `WEB_INLINE_LITERAL` 附近，匯出給測試）

輸入：元素的大寫標籤名與 class 字串（標籤名目前不參與判斷，保留參數方便之後加規則；不認 `TT`——只憑標籤會把用 `<tt>` 排版的一般文字整段擋掉，超出「簽名容器」的範圍）。回傳 true 表示「這個元素和它裡面的字都當程式碼」。規則：

- class 以空白拆成 token 後，含下列任何一個 → true：
  - Sphinx：`sig-object`（Sphinx 的簽名一律是 `sig sig-object`；單獨的 `sig` 不認——論壇的個人簽名檔常用 `class="sig"`）、`sig-name`、`sig-prename`、`sig-param`、`sig-paren`、`sig-return`、`descname`、`descclassname`
  - javadoc（JDK 16 以後）：`member-signature`、`type-signature`
  - rustdoc（docs.rs）：`code-header`
- 其他 → false。

不單獨認 `SPAN.pre`：Sphinx 的 `span.pre` 都在 `dt.sig` 或 `<code>` 裡面，由容器帶進去；單獨認會多一個誤傷面。

比對用完整 token（`sig` 不可比中 `signature`、`design`）；class 不是字串（SVG 的 `className` 是物件）要先取 `getAttribute('class')` 或當成空字串。註解寫安全方向與兩組已知不處理。

### 2. `extractPara` 改三處

1. 段落根元素本身或它的祖先是簽名容器：走訪開始時的 `inCode` 初值＝「從段落根元素往上走到 `body`（不含），有任何一層 `webSigCode` 為真」。要看祖先的原因：`collectParas` 會在巢狀的區塊元素、CSS 區塊／flex／grid 邊界、單獨的連結處把一個容器切成好幾個子段落（例如 `div.member-signature` 裡各自成區塊的修飾詞與宣告），子段落的根元素自己沒有簽名 class。祖先檢查寫成一個小函式（例如 `inSigContainer(el)`），同一份文件裡可用 WeakMap 記住結果避免每段重走；跨框架照現有做法用節點自己的文件。
2. `codey` 的判斷加上 `|| webSigCode(tag, cls)`。
3. 傳給 `pushKids` 的 `inCode` 參數加上同一個判斷（讓子孫的文字節點帶 `code:true`）。

`kindOf`、`formOf`、`skipOf`、`classify`、伺服器都不動。實作時確認 `codey` 為真的元素原本會走哪些分支（例如「why === 'no-translate' && codey」那一行），不要讓簽名元素被意外收進或丟出段落；有疑慮就在回報寫明。

預期結果：
- `dt.sig` 整段都是程式碼（尾端「¶」沒有字母）→ `codeOnly` → 不送、DOM 不動。
- `dt` 裡簽名後面接自然語言（簽名元素以外的字）→ 自然語言照翻，簽名部分是原樣單位。
- 簽名後面的 `dd` 說明、詞彙表的 `dt`（沒有上述 class）、欄位清單的「Parameters:」（`dt.field-odd`）→ 不受影響，照翻。
- 雙語模式與僅譯文模式結果一致：整段簽名都不產生譯文行。
- 還原（再按一次）後 DOM 和觸發前相同。

### 3. 版本號

以動手時的現行版本 +1（工作區現在是 0.15.42 → 0.15.43）。要一起改的位置（上次升版實際動到的）：
- `imt-lite/userscript/translate.user.js`：檔頭 `@version`、`const VERSION`。註解裡不要寫出版本號字面值（`userscript-static` 有全文計數的守衛）。
- `imt-lite/test/userscript-static.test.js`：版本斷言與「上一版不殘留」那兩行。
- `imt-lite/test/userscript-plamo.test.js`、`imt-lite/test/userscript-live.test.js`：`us.VERSION` 斷言。
- `imt-lite/test/userscript-browser.test.js`、`imt-lite/test/userscript-webpage-browser.test.js`：內建版的版本斷言，以及所有「比內建版新」的樣本版本號全部順移一號（含 `SNIPPET_VERSION`）。動手前全文搜尋現行版本與之後三個號碼，逐一確認。
- `imt-lite/test/userscript-loader-thin.test.js` 用的是寫死的舊版號、不依賴 `us.VERSION`，不用改；外殼雜湊測試要照舊通過。

### 4. 測試

`imt-lite/test/userscript-webpage-pure.test.js`：`webSigCode` 真值表——每個 class 各一個 true；`'sig'` 單獨 → false、`TT`（任何 class）→ false；`'signature'`、`'design'`、`'presig'`、空字串、`undefined`、`'pre'`、`'field-odd'`、`'glossary'` → false；多個 class 混在一起（`'sig sig-object py'`）→ true。

`imt-lite/test/userscript-webpage-browser.test.js`（接在 `sphinxPage` 那一組後面，新增 `sigPage`）。頁面內容：
1. Sphinx 4 的 `dt.sig`（上面那段 HTML）＋ `dd` 說明一句英文。
2. Sphinx 3 寫法：`<dt id="…"><code class="sig-prename descclassname">list.</code><code class="sig-name descname">append</code><span class="sig-paren">(</span><em class="sig-param">x</em><span class="sig-paren">)</span></dt>` ＋ `dd`。
3. 詞彙表：`<dt id="term-argument">argument</dt><dd>…</dd>`。
4. 欄位清單：`<dt class="field-odd">Parameters</dt><dd class="field-odd">…</dd>`。
5. `dt` 夾說明：`<dt><span class="sig-name descname">Foo</span> — a helper class for bars</dt>`。
6. javadoc：`<div class="member-signature"><span class="modifiers">public</span> <span class="return-type">int</span> <span class="element-name">size</span>()</div>` ＋ `<div class="block">Returns the number of elements.</div>`。
7. docs.rs：`<h4 class="code-header">pub fn <a class="fn">len</a>(&amp;self) -&gt; usize</h4>` ＋ `<div class="docblock"><p>Returns the length.</p></div>`。
8. 帶「[source]」的 `dt.sig`。
9. 被切成子段落的簽名容器：`<div class="member-signature"><div class="modifiers">public static</div><div class="decl">int <span class="element-name">max</span>(int a, int b)</div></div>`（子元素是區塊，會各自成段）。
10. 論壇簽名檔：`<div class="sig">Posted from my phone, have a nice day</div>`、`<div class="signature">Best regards to everyone here</div>`、`<tt>This sentence is ordinary prose in a tt tag</tt>`（都不是簽名容器，要照翻）。

斷言：
- 送給伺服器的所有文字裡沒有 `append`、`list.`、`size`、`len`、`pub fn`、`public`、`static`、`max`（簽名識別字都沒送出，含項目 9 被切開的子段落）；項目 1、2、6、7、8、9 的簽名元素 DOM 不變。
- 項目 10 的三句都有送出並寫回譯文（`sig`、`signature`、`<tt>` 不算簽名容器）。
- 各 `dd`／`div.block`／`docblock` 的說明、詞彙表的 `argument`、欄位清單的 `Parameters` 都有送出並寫回譯文。
- 項目 5：送出的文字含「a helper class for bars」；`Foo` 是原樣單位（行內重排）或不在送出的可翻文字裡（其他送法）。
- 略過統計的 code 數量符合預期。
- Google 引擎（行內重排）、Claude（haiku）、雙語模式各跑一次，結果一致。
- 還原後整頁 HTML 和觸發前相同。
- 既有 `sphinxPage`、kbd／samp／var、`translate="no"` 等測試照舊通過。

### 5. 類型表

`.claude/state/imt-web-types.md` 加第 13 類「程式簽名／API 宣告」：現象、判斷依據（class 清單）、代表頁、回歸檢查方式（Python 教學頁的簽名留英文、`dd` 照翻）。

## 測試方式

在 `imt-lite/` 下：
1. `node --test test/userscript-webpage-pure.test.js test/userscript-webpage-browser.test.js test/userscript-static.test.js test/userscript-loader-thin.test.js`
2. `npm test` 全過。
3. 真機（Claude 在使用者的 Edge 截圖看，Google 引擎；腳本由載入器自動換新版）：
   - docs.python.org/3/tutorial/datastructures.html：`list.append(x)` 等簽名留英文，下面的說明有翻。
   - docs.python.org/3/library/stdtypes.html（函式庫參考頁，簽名多）：同上，頁面其他部分照常。
   - docs.python.org/3/glossary.html：詞彙表的詞照翻（確認沒誤傷）。
   - MDN 一頁（Array.prototype.map）、docs.rs 一頁、javadoc 一頁：簽名留英文、說明有翻、版面正常。
   - 一個一般網站（維基百科）確認沒有變化。

## 不做什麼

- 不動伺服器、不改快取鍵、不改 kind 的判斷。
- 不做等寬字型判斷；不按網站寫選擇器（只認文件產生器的通用 class）。
- 不動外殼區段、不升 `SHELL_VERSION`。
- 不處理「for Statements → for報表」這類標題裡的關鍵字（屬短字問題，另案）。

## 風險與未知

- class 清單不完整時往危險方向漏判（已列）。真機驗收時在 MDN、docs.rs、javadoc 各看一頁，看到新的結構再補 class。
- javadoc、docs.rs 的實際 HTML 是照公開文件的印象寫的（未在真機確認），樣本頁與真機有出入時以真機為準並回報。
- 簽名元素從「一般文字」變成「程式碼」後，包含它的長段落（例如句子裡夾 `span.sig-name`）會多出原樣單位；行內重排的單位上限與舊格式的行為照現有規則，預期不變但要靠測試確認。

## 計畫審查紀錄
- Codex plan-review：needs-attention，2 條，都已改進計畫——(1) 只看段落根元素的話，簽名容器被 `collectParas` 切成子段落後保護就沒了 → 初值改成「根元素或任何祖先是簽名容器」，並加被切開的樣本（項目 9）。(2) `TT` 一律當程式碼超出簽名容器的範圍 → 拿掉；順帶把單獨的 `sig` 也拿掉（只認 `sig-object`），加論壇簽名檔與 `<tt>` 一般文字的反例（項目 10）。
