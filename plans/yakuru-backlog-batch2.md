# Yakuru 待辦第 2 批：PLaMo 長段落句尾殘片（B18a）＋反白夾漢字（B12）＋勾選框回歸測試（腳本 0.15.64、程式 0.16.9）

## 這一版做什麼

待辦盤點表（`.claude/state/backlog-triage.md`）第 2 批列了 5 條，另有一條「順手」：

- 5 條：B18、B10、B16、B13、B12。
- 順手：B29-10，liveHaas 文案。

這次另外查了 E8 驗收時看到的 react.dev 麵包屑（雙語對照），一共查 6 條。逐條重現後，主對話裁定**這一版只做**：

1. **B18a**（伺服器）：PLaMo 長段落切片時，句號後緊接引用編號就切不到句尾，結果從句中切開、句尾多一小截。另加快取規則，讓已經翻壞的段落自動重翻。
2. **B12**（腳本）：反白判斷「已是目標語言」改看比例。日文目標一起改。
3. **B13 回歸測試**（只加測試、不改程式）：6 種勾選框標籤結構，鎖住現在「會翻」的行為。

移出這一版的見「不做什麼／另開」：

- B18b 另開計畫 `plans/yakuru-inline-nested-unit.md`。
- 麵包屑、B16、B13（真站）、B10、B29-10。

## 版本（README「版本號碼有兩個」一節）

- **腳本 0.15.63 → 0.15.64**：腳本內容有改才遞增，`translate.user.js` 的 `@version` 和 `const VERSION` 一起改。這次是因為 B12。
- **程式 0.16.8 → 0.16.9**：B18a 改了伺服器，這批單獨發 zip，所以要升。直接改 `yakuru/package.json`，不要用 `npm version`。
- **外殼不變**：`SHELL_VERSION` 不動。
- **測試裡的版本字面值要一起順移**，依序做，避免重疊：
  1. 「比內建新」的樣本 `'0.15.65'` → `'0.15.66'`：`userscript-browser.test.js`、`userscript-webpage-browser.test.js`，共約 25 處。
  2. 「比內建新」的樣本 `'0.15.64'` → `'0.15.65'`：同兩個檔，共約 96 處（`SNIPPET_VERSION`、`overrideWith('0.15.64')`、`frameBootRecord` 等）。
  3. 「內建版本」`'0.15.63'` → `'0.15.64'`，涉及：
     - `userscript-browser.test.js:504`
     - `userscript-google.test.js:13–14`
     - `userscript-image.test.js:1037、1048`
     - `userscript-live.test.js:2331`
     - `userscript-plamo.test.js:67`
     - `userscript-script-gate.test.js:32、58`
     - `userscript-static.test.js:87`
  - **不能動**：`server.js` 的 `ENGINE_HINT_SCRIPT_VERSION = '0.15.63'`，以及它的樣本 `engine-hint-http.test.js:24` 的 `NEW` 與 `claude-fallback-http.test.js:385` 的 `NEW63`。這些是「0.15.63 以上才給 engine」的門檻。
  - `userscript-live.test.js` 裡測試名稱的「0.15.63 引擎提示」是歷史標題，不改。
  - 順移完，用 `grep -n "0\.15\.6[3-6]" yakuru/test/*.js` 逐筆核對：除了上面三處門檻，不該再有把 0.15.63 當內建版本的字面值。

重現環境：使用者的 Edge、正式伺服器 8787（網頁翻譯用 PLaMo、閱讀方式「僅顯示譯文」、反白用 Google），安裝的腳本是 0.15.62。只像一般使用者那樣翻網頁，沒改任何設定。

截圖都在 `C:\Users\micke\AppData\Local\Temp\claude\s\442189791518\scratchpad\batch2\`，下面只寫檔名。

---

## B18a　PLaMo 長段落從句子中間切開，句尾多一小截（伺服器）

### 重現結果（Edge 截圖看過）

- 頁面：英文維基 Teapot「歐洲」段（`When European potteries in Holland…`）。
- 畫面上句尾是「…著名 creamware 系列在下半葉廣受歡迎。**18 世紀的。**[22]」（`b18-teapot-split-stub.png`）。
- 伺服器快取（`%LOCALAPPDATA%\Yakuru\data\cache`，12-12 19:19 PLaMo 新翻的一筆）的譯文就是這樣。
- 這一段走的是行內重排（units），不是 nested。`imt-web-types.md` 12-10 記的「Teapot『歐洲』段句尾多『的 18 世紀。』」就是這個。

### 原因

在 `yakuru/plamo-translate.js` 的 `splitHtmlForPlamo`（187–215 行）。

1. 段落超過 400 字（`CALLER_LIMITS.webpage.maxChunkChars`）就要切片。
2. 切之前，先把 `HTML_ATOM_RE`（181 行）認得的成分整個遮成同長度的 `x`。
3. 再用 `splitForPlamo` → `sentenceAtoms`（約 113–131 行）找句尾。規則是：英文句號後面要接空白才算句尾。
4. 維基的引用編號緊接在句號後面：`designs.<a i=2>[17]</a> However` 遮完變成 `designs.xxxxxxxxxxxxxxx However`。句號後面是 `x`，所以不算句尾。
5. 整段找不到句尾，只好退到空白切，結果切在句中。

用 node 跑同一段（`toHtml` 後 433 字）的結果：

- 第一片結尾是 `…reached popularity in the second half`，第二片是 `of the 18th century.<a i=4>[22]</a>`。
- 拿掉引用、或引用前多一個空格，就會正確切在 `designs.` 後面。
- 粗估：目前快取裡 PLaMo 帶 units、超過 400 字的 51 段中，約 10 段是從句中切開的。

### 為什麼當初這樣寫

548cc96（PLaMo 收行內重排）的註解寫明，遮成字母是為了「連結文字裡的句點、問號、空白都不是切點」。

「句號後面緊接標籤」這種情況，查不到有人考慮過。Google 那條路（`splitHtmlSentences`）的 `googleMask` 已經把引用編號另外標成 `G_CITE`，PLaMo 這條沒有。

### 修法

只改 `splitHtmlForPlamo` 建 `masked` 的那一段：原本是一行 `replace`，改成逐個成分的小迴圈。

1. **只有像引用編號的成分換遮法。** 條件：`<a …>…</a>` 去掉標籤後的文字符合既有的 `G_CITE_RE`（224 行：`[17]`、`[注 3]`、`[1][2]`、`*†‡§¶`），判法和 `googleMask` 一樣（`atomText(m).trim()`）。
   - 這種成分如果「**遮罩後輸出**的前一個字元」是 `.` 或 `SENTENCE_END_RE`（`。！？!?．…`）裡的字元，就整個遮成那個字元。
   - 其他成分照舊遮成 `x`：一般連結、`<br>` 這類單一標籤、實體，以及前面不是句末標點的引用。
2. **為什麼只動引用**：日文和中文頁的「。<a>徳川家康</a>は…」，現在切在連結前面是對的。如果所有成分都遮成標點，連結會被扯到前一片，下一片從助詞開始。
   英文的 `see vol.<a i=1>12</a> of` 也會多一個句中切點。另外，既有測試 `plamo-translate.test.js:128` 的 `。<a i=1>first<br>second</a>` 也要維持原樣。
3. **為什麼看「遮罩後的前一個字元」**：連續引用 `.[17][18] Next` 時，第二個引用前面是第一個引用。第一個已經遮成 `.`，所以第二個也會遮成 `.`，整串就是一個句尾。
   這樣切點落在最後一個引用之後，引用跟著前一句。
4. 切成的 `.....` 在 `sentenceAtoms` 裡怎麼判：
   - 中間的 `.` 後面接 `.`，不算句尾。
   - 最後一個 `.` 後面接空白，算句尾。
   - 全形 `。` 連續時，按 `SENTENCE_END_RE` 規則只在最後一個後面切。
5. 切點一定在成分的頭尾，不會切進成分裡；`atomAt` 的保護不變。
6. 新增一個只給快取規則用的選項：`splitHtmlForPlamo(html, max, { citeAsEnd: false })` 回到舊遮法（預設是新遮法）。這樣不用另外複製一份舊函式。

#### 第 3 點：句末標點和引用之間夾右引號或右括號（`designs."[17] However`、`designs.)[17] However`）——**這次不涵蓋**

- 這個問題不是引用造成的。拿掉引用後，`designs." However` 在 PLaMo 的 `sentenceAtoms` 裡本來就不算句尾（句號後面接的是 `"`、不是空白；用 node 驗過，`splitForPlamo` 也不在那裡切）。
- 要涵蓋就得改 `sentenceAtoms` 的收尾引號規則。這個函式同時給 PLaMo 純文字的反白、輸入框、字幕用，牽動面比這次大。
- 所以列進「不做什麼」：引號或括號後面的引用，照舊和現在一樣，退到空白切。

### 已經翻壞的快取（第 4 點）：加一條針對性的 miss 規則

**快取沒有到期。** `cache.js` 沒有 TTL，已經切壞的譯文會一直被用。不加規則的話，使用者只能在設定頁「瀏覽與修改網頁翻譯」手動刪。

**掛在哪裡（已確認可行）**：`webpage.js` 的 `translateWebpagePlamo` 已有 `accept(u) = (text, hit) => …`（1237–1242 行）。

- `readCachedText`（690–704 行）在 702 行呼叫它：`hit` 是 `cache.get(key)` 的整筆（含 `data`、`editedAt`）；回 `false` 就當 miss（704 行前回 `null`）。
- 當 miss 之後走一般的翻譯，1291 行 `cache.set` 用**同一個鍵**覆寫。
- 這條路徑也拿得到 `entries.get(u)` 的 `text`（⟦k⟧ 寫法）與 `units`。

規則：在 `accept` 裡，原本的 `if (hit && hit.editedAt) return true;` 之後、`checkCachedPlamo` 之前，加一段判斷。下面全部成立就回 `false`，並記一行 `event=plamo-cache-resplit`（不含原文）：

1. 這一項有 `units`。
2. 沒有 `editedAt`：使用者改過的一律照用，前一行已經處理。
3. `hit.data.split !== 2`：舊遮法寫的項目沒有這個欄位，見下面「標記」。
4. `toHtml(text).length > CALLER_LIMITS.webpage.maxChunkChars`。
5. 舊遮法和新遮法切出來的片段邊界不同：比較 `splitHtmlForPlamo(h, max, { citeAsEnd: false })` 和 `splitHtmlForPlamo(h, max)` 每片的 `text.length`。

**標記**：上面第 5 條比的是原文，和這筆快取是誰寫的無關。如果不加標記，重翻寫回去之後，下一次讀取仍然判不同，就會**永遠 miss**。

- 所以 1291 行寫入時，帶 units 的項目在 `data` 多加 `split: 2`。
- `cache.js` 開頭註解允許加「舊版不看的欄位」。設定頁修改是 `{ ...entry.data, text }`（`server.js:1609`），會保留這個欄位。
- 有 `split: 2` 的項目一律不套這條規則。
- **快取鍵不變。**

**代價**：

- 受影響的段落第一次要重翻：粗估目前約 10 段。
- 重翻失敗（fallback）時舊項留著，下次讀到還會再試。

**不受影響**：

- Claude 和 Google 的快取：鍵裡的 model 不同，也不走這個 `accept`。
- 不帶 units 的 PLaMo 項目。
- 400 字以內的段落。
- 使用者改過的項目。

### 牽動誰

- 只有 PLaMo 的 html 模式：帶 units 而且超過 400 字的段落。
- 不影響 Google 的 `splitHtmlSentences`／`googleMask`。
- 不影響 PLaMo 純文字的 `splitForPlamo`（反白、輸入框、字幕）。
- 一般連結、`<br>`、實體的切法和現在逐字相同。

### 測試（先寫、要先失敗）

**`yakuru/test/plamo-translate.test.js`**，緊接 128 行那一則：

1. Teapot 那段的實際字串（`toHtml` 後 433 字、max 400）：第一片以 `<a i=2>[17]</a>` 結尾，第二片以 `However` 開頭；兩片接回去（`text＋sep`）和原文逐字相同。
2. 連續引用：`…designs.<a i=2>[17]</a><a i=3>[18]</a> However…`，切點在 `[18]</a>` 之後。
3. 日文：`…${'あ'.repeat(n)}。<a i=1>徳川家康</a>は…`（超過上限），切點仍在 `<a i=1>` 前面（一般連結不改）。
4. 日文引用：`…である。<a i=1>[3]</a>次の文…`，切點在 `[3]</a>` 之後。
5. 英文 `see vol.<a i=1>12</a> of the series`：`12` 不符合 `G_CITE_RE`，不新增切點。
6. 既有 128 行的 `。<a i=1>first<br>second</a>` 案例結果不變。這一則不改，跑過就算。
7. 第 3 點的現況斷言（鎖住「不涵蓋」）：`designs."<a i=2>[17]</a> However`，照舊不在 `"` 後面切。
8. `{ citeAsEnd: false }` 對 Teapot 段的結果和改動前相同：還是在 `second half` 切。

**`yakuru/test/plamo-routes.test.js`**，緊接 614 行 `plamo-cache-invalid` 那幾則，用同樣的假 PLaMo 與快取：

1. 預先放一筆帶 units、超過 400 字、新舊切法不同、沒有 `split` 的快取 → 這次請求當 miss、送 PLaMo 重翻；寫回的項目有 `data.split === 2`；log 有 `event=plamo-cache-resplit`、不含原文。
2. 再請求一次 → 命中、不送 PLaMo（不會永遠 miss）。
3. 同一筆但有 `editedAt` → 命中、不送。
4. 帶 units 但 400 字以內，或超過 400 字但新舊切法相同 → 命中、不送。
5. 不帶 units 的 PLaMo 項目 → 命中、不送。

### 驗收（Edge）

1. 8787 換成 0.16.9 之後，重新整理 Teapot，翻「歐洲」段。這一步應該自動重翻，不需要手動刪快取。
2. 句尾不再有「18 世紀的。」，`[17]` 跟著前一句。
3. 伺服器 log 有一行 `event=plamo-cache-resplit`。
4. 回歸：
   - Matcha「History → Japan」的長段落。
   - Teapot 首段。
   - 日文維基「急須」一屏：日文句號後接連結的段落，切法不變。

---

## B12　英文段落夾幾個漢字，反白不出「譯」圖示（腳本）

### 重現結果（Edge 截圖看過）

- 頁面：英文維基 Matcha「Eisai authored the Kissa Yōjōki (喫茶養生記; …)」段（913 字、拉丁詞 157、漢字 5）。
- 選含「喫茶養生記」的前兩行半：沒有圖示，主控台 `sel-skip {"reason":"target-lang"}`（`b12-matcha-han-noicon.png`）。
- 同一段選純英文的兩行：圖示正常出現（`b12-matcha-english-icon.png`）。

### 原因

`translate.user.js` 的 `isSelectionTargetLang`（4529–4537 行）：

- 目標是中文時，只要有漢字、沒假名和諺文，就判成已是目標語言（4532–4533 行），完全不看英文詞有多少。
- `selectionSkipReason` 在 4550 行用它，判成目標語言就不出圖示。

### 為什麼當初這樣寫

- `plans/imt-lite-m4-selection.md` 審查後修訂第 6 條（236–239 行）：反白專用，「不沿用整頁那一套的拉丁字母比例」。
- 測試 `userscript-selection-pure.test.js:179–186` 和 `:149` 都特地鎖這個行為。
- 為什麼不要比例，沒有紀錄：**未知**。

### 修法（已決定）

主對話同意 **A2（日文一起改）**與 **A3（推翻「反白不看比例」）**；A3 會在報告裡告知使用者。

- **中文目標**：維持原本的前提（有漢字；沒有假名或諺文；`langHint` 不是 ja），再加上和整頁翻譯 `isTargetLanguageText`（3204–3222 行）同一個比例：`st.han * 2 >= st.units`。
  - 這等於「漢字數 ≥ 拉丁詞數＋其他文字數」。
  - **相等時算目標語言**（true）。
- **日文目標（4535 行）**：`st.kana > 0 && (st.kana + st.han) * 2 >= st.units`，和整頁翻譯的日文分支相同。
- **兩種判錯的代價**：
  - 誤判成「已是目標語言」＝完全沒有圖示可按。
  - 誤判成「不是目標語言」＝多一個圖示。
  - 所以往「多出圖示」的方向調。
- **寫明的代價**：觸發方式是 `hover` 或 `direct` 時，中文夾很多英文術語的句子會變成可翻。
  - 例：「在 Kubernetes cluster 上用 Helm chart 部署 Prometheus operator」漢字 5、拉丁詞 6，判成不是中文。
  - `hover` 會在滑過時出圖示；`direct` 會**直接送出一次翻譯請求**。
  - 使用者目前是 `click`，只會多一個圖示。

### 牽動誰

- 只有反白「要不要出圖示／直接送」，以及 `translateSameLang` 關著時的判斷。
- 整頁翻譯（`webTextSkipReason`）、輸入框、寫作不經過這個函式。
- 中文為主、夾少量英文的照舊判成中文。例：「使用 React hooks 的 useEffect 來處理 side effects」漢字 **6**、拉丁詞 5；「這是 React 元件」漢字 4、拉丁詞 1。

### 測試（先寫、要先失敗）

在 `yakuru/test/userscript-selection-pure.test.js` 改寫或新增：

1. **179–186 行那一則改寫**：
   - 標題改成「和整頁翻譯 isTargetLanguageText 同一個比例」。
   - `'The API 文件 is here and here and here'` 從 `true` 改成 `false`（漢字 2、拉丁詞 8）。
2. **新增中文目標的案例**：

   | 輸入 | 預期 | 說明 |
   |---|---|---|
   | 英文約 300 詞夾 5 個漢字 | `false` | `selectionSkipReason(…, 'zh-TW')` 回 `null` |
   | 「使用 React hooks 的 useEffect 來處理 side effects」 | `true` | |
   | 「在 Kubernetes cluster 上用 Helm chart 部署 Prometheus operator」 | `false` | 鎖住寫明的代價 |
   | `'Vue 框架'` | `true` | 漢字 2、拉丁詞 1 |
   | `'React 元件 hooks 用法'` | `true` | 漢字 4、拉丁詞 2 |
   | `'API 文件 for you'` | `false` | 漢字 2、拉丁詞 3 |
   | `'文件 API docs'` | `true` | 漢字 2、拉丁詞 2，相等算目標語言 |

3. **新增日文目標的案例**：
   - `'I love ポケモン and many other games from Japan'` → `false`。
   - `'ありがとう'` → `true`。
   - `'日本語の文'` → `true`。
4. **144 行那一則（`selectionSkipReason` 同語言）**：
   - 標題的「含漢字且無假名／諺文就略過」改成「漢字不少於其他文字才略過」。
   - **149 行**的說明「含漢字就算，不看拉丁字母比例」改成「漢字 4、拉丁詞 1：以中文為主」；斷言本身不變。
   - `'Hello 世界'`（漢字 2、拉丁詞 1）仍是 `target-lang`，不變。

### 驗收（Edge）

- Matcha 同一段，選含「喫茶養生記」的幾行：出現「譯」圖示，按下去有譯文。
- 中文維基任一頁選一段中文（夾幾個英文詞）：不出圖示，主控台 `sel-skip target-lang`。

---

## B13 回歸測試：勾選框標籤裡的字（只加測試、鎖現況）

### 重現結果

**未重現；需要網址。**

- CAPCOM 商店的彈出廣告叫不出來。
- 改在 NHK 頁（僅譯文、接續翻譯中）用 JS 插入 5 種結構，全部有翻（`b13-labels-injected.png`、`b13-modal-injected.png`）。
- 讀程式：
  - `skipOf` 只略過 INPUT 本身（14106 行）。
  - LABEL／SPAN 在 flex 下是 soft 區塊，會併進上一層的段落。
  - `extractPara` 收得到 SPAN 的字。
- 記錄時（12-08）是 0.9.x 的藏法（edaffe5「可聚焦或互動元素維持雙語」）。0.15.0 改成原地換字後，那條路已經不在。
- 清單上**保留這條**，標「未重現、需要網址」。使用者再遇到時請附網址與那個彈窗怎麼叫出來。

### 測試（鎖現況：預期一寫就通過，不是先失敗）

放在 `yakuru/test/userscript-webpage-browser.test.js`，緊接 5015 行「按鈕裡有輸入元件…」那一則。用僅譯文設定（`TRANSLATION`），頁面裡放 6 種結構：

1. `div > label{display:flex} > [input[type=checkbox], span '次回から表示しない']`
2. `div > label > [input[type=checkbox], span 'ログイン状態を保持する']`
3. `div > label > [input[type=checkbox], ' 利用規約に同意します']`
4. `div > [input#c[type=checkbox], label[for=c] 'メールマガジンを受け取る']`
5. `div{position:fixed}[role=dialog][aria-modal=true] > form > div{display:flex} > [label{display:flex} > [input[type=checkbox], span '次回から表示しない'], button '閉じる']`
6. 用 `::before` 畫勾選框：`label > [input[type=checkbox]{display:none}, span{pseudo:{'::before':'""'}} '今後表示しない']`。假 DOM 的偽元素寫法見測試檔 312 行。

斷言：

- 每個標籤的字都換成譯文（`譯:…`）。
- 每個 `input` 是同一個節點、屬性不變、沒有被寫字。
- 第 5 種的按鈕也有譯文。
- 還原後 `pageSnap` 和翻譯前完全相同。

---

## 不做什麼／另開

- **B18b（行內單位裡又夾格式 → 退回舊格式）**：另開 `plans/yakuru-inline-nested-unit.md`，草稿已寫，之後送審。
  - 重現證據：`b18-matcha-lit-gloss.png`、`b18-teapot-refs.png`。
  - B18a 先做：B18b 做完會讓更多段落走 html 切片。
- **麵包屑（雙語對照時 react.dev 麵包屑的譯文黏到下一項）**：移出。理由：
  - 不在盤點第 2 批裡。
  - 只有模擬重現（`breadcrumb-react-sim.png`，用頁面 CSS 手動插入譯文 span），腳本沒實跑。
  - 使用者不用雙語對照。

  已查到的原因：每一項本身是橫向 flex；`insideMode`（15216–15222 行）回 true；15331 行把譯文接在那一項最後，變成同一列的一格，又沒有間距。

  審查指出的兩個坑，記給以後：
  1. 只有「段落所有要翻的字都在同一個直屬子元素底下」才能把譯文搬進那個子元素。字分散在好幾個子項時，搬進其中一個會讓譯文只跟著一部分原文。
  2. 既有測試「0.15.0 步驟6」（`userscript-webpage-browser.test.js:4898`）的 `button#atc{inline-flex} > [span{block} 'Add to', span{block} 'cart']`：字分在兩個 span。照原本「搬進帶字最多的子項」的寫法，譯文會跑進其中一個 span，4911 行「按鈕的譯文在按鈕裡」的前提就變了。
- **B16 改寫成「提示框：被連結切開的句子部分沒翻」**（不拿掉，列為另開）：
  - 粗體標題句在「看板」和「ラーメン」都有翻（`b16-jawiki-kanban-ambox.png`、`b16-jawiki-ramen-ambox.png`），原描述的「標題句沒翻」未重現。
  - **更正**：「看板」那張截圖（按 Alt+A 後約 10 秒）裡，第一個條列「出典がまったく示されていないか不十分です。…」**還是日文**。約 20 秒後讀 DOM 才變成「出處完全未顯示或不足。…」（譯文到得慢，還是另有原因沒再追）。原計畫寫「兩個條列都翻了」不正確。
  - 同一張圖第一行是「改善**や**筆記頁面請協助參與討論」，兩個連結中間的「や」沒翻。原因：
    - `collectParas` 的 `emitRun`（14254–14275 行）在混合容器的行內串裡，讓每個連結各自成段，兩個連結之間的「や」成了只有 1 個字的片段段落。
    - 這個片段被 `webTextSkipReason` 的 `minChars:2`（3233 行）判成 short 略過。
    - 這是既有測試「0.15.0 修訂5：混合容器裡『文字＋兩個連結』→ 每個連結各自成段」（4805 行）鎖住的設計。改它要動分段，需另寫計畫。
  - 屬於類型 1（句子被行內元素切開）。
- **B13（真站）**：保留在清單，標「未重現、需要網址」。這一版只加回歸測試（見上）。
- **B10 NHK 帶框小標籤原文和譯文一起顯示**：**拿掉**。
  - news.web.nhk 的帶框標籤只剩譯文（`b10-nhk-top-tag.png`、`b10-nhk-keyword-tags.png`）。
  - 舊網址 www3.nhk.or.jp/news/ 已轉到新站。
  - 待辦寫的 `canHidePart`／`hasCssIcon` 在 0.15.0 已移除（`plans/imt-lite-web-redesign.md` 38 行）。
- **B29-10（liveHaas 文案）**：延後。這次是網頁與反白的查證，沒查直播文案；放到下次動直播字幕時一起做。
- **B18a 第 3 點**：句末標點和引用之間夾右引號或右括號（`."[17]`、`.)[17]`），不涵蓋（理由見 B18a 一節）。
- B18 附帶看到、不處理：
  - PLaMo 把 `boccaro`、`creamware` 這類外來詞原樣留英文（模型的選擇）。
  - Teapot 參考文獻的頁碼可靠度（舊觀察，Google 自己會亂補頁碼）。

## 已決定

- **A2**（B12 日文目標一起改）：同意，照建議。
- **A3**（推翻「反白不看比例」、改寫既有測試）：同意；會在報告裡告知使用者。
- 原本的 **A1**（nested 單位主節點選法）隨 B18b 移到另一份計畫，已依審查意見改寫設計。

## 順序

1. B18a：伺服器切片＋快取規則＋測試。
2. B12：先寫失敗測試再改。
3. B13 回歸測試。
4. 版本順移。
5. 跑整套 `npm test`。
6. Edge 驗收。

## 涉及檔案與估計行數

| 檔案 | 改什麼 | 估計 |
|---|---|---|
| `yakuru/plamo-translate.js` | `splitHtmlForPlamo`：遮罩改成逐成分；引用緊接句末標點時遮成那個標點；`{ citeAsEnd:false }` 選項 | +15／−2 |
| `yakuru/webpage.js` | `translateWebpagePlamo` 的 `accept`：重切 miss 規則＋log；1291 行寫入帶 units 時加 `data.split: 2` | +15／−1 |
| `yakuru/userscript/translate.user.js` | `isSelectionTargetLang` 中、日文兩個分支；`@version`／`VERSION` | +4／−4 |
| `yakuru/package.json` | 0.16.8 → 0.16.9 | ±1 |
| `yakuru/test/plamo-translate.test.js` | B18a 切片 8 則斷言 | +45 |
| `yakuru/test/plamo-routes.test.js` | 快取重切 miss 規則 5 種情況 | +60 |
| `yakuru/test/userscript-selection-pure.test.js` | 改寫 179–186 行那一則、改 144／149 行的說明、加中日文案例 | +25／−6 |
| `yakuru/test/userscript-webpage-browser.test.js` | B13 六種勾選框回歸一則；版本字面值順移 | +65；順移約 ±45 |
| `yakuru/test/userscript-browser.test.js` | 版本字面值順移（0.15.65→66、0.15.64→65、504 行 0.15.63→64） | 約 ±80 |
| `yakuru/test/userscript-{google,image,live,plamo,script-gate,static}.test.js` | 內建版本 0.15.63 → 0.15.64（門檻樣本不動） | ±9 |
| `.claude/state/backlog-triage.md`、`imt-web-types.md` | B10 拿掉；B13 標「需要網址」；B16 改寫並併「や」；B18 拆成 a／b；麵包屑另記（由主對話改，不在這個計畫的 diff） | — |
