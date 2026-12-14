# 網頁翻譯：行內單位裡又夾格式時，整個單位當一個可翻單位（B18b）

狀態：已送 Codex 審（3 條全採納，見檔尾審查紀錄），照修訂後的內容實作。從 `plans/yakuru-backlog-batch2.md` 拆出來。
前置：batch2 的 B18a（PLaMo 切片在引用編號後切）已做完（8fa8cfb），這份會讓更多段落走 PLaMo 的 html 切片。
版本：腳本 0.15.64 → 0.15.65、程式 0.16.9 → 0.16.10（伺服器程式碼不改；版本字面值順移照 batch2「版本」一節）。外殼不變。

## 問題（Edge 截圖看過；腳本 0.15.62、PLaMo、僅顯示譯文）

截圖在 `C:\Users\micke\AppData\Local\Temp\claude\s\442189791518\scratchpad\batch2\`。

- **英文維基 Matcha，「Baba Mukashi (祖母昔; lit. 'grandmother's old days')」那段和下一段。**
  - 現象：譯文中間留著英文 `lit. 'grandmother's old days'`、`lit. 'first old days'`、`lit. 'white'`（`b18-matcha-lit-gloss.png`）。
  - 快取顯示這段走舊格式（⟦k⟧ 每個文字節點一格）。PLaMo 保住了標記，但把 `lit.`、`grandmother's old days` 這兩格原樣抄回。
- **同頁「Eisai authored the Kissa Yōjōki…」段。**
  - 伺服器 log 記「一段的行內標記對不上，退回原文」，腳本改成逐節點翻。
  - 結果語序破碎：「並將其呈交給源實朝，第三個將軍的鎌倉幕府，於 1214 年」。
  - 這一頁約 10 次標記對不上，之後是 items=15、11、29、19 的逐節點批次。
- **Teapot 參考文獻。**
  - 「3. 劉汝醴 (1980), 漫谈宜兴紫砂工艺 **(in Chinese), p.** 1」沒翻完（cite 裡夾 `<i>`）。
  - 「1. Chow & Kramer 1990, p. 66.」整條沒翻（`b18-teapot-refs.png`）。
  - 主控台：`web-inline {"skip":{"nested":1}}` 11 次、`web-mark {"fail":1}`。

## 原因

`translate.user.js` 的 `inlineAt`（14560–14653 行）：

1. 一個直屬單位裡，在引用標記的例外（`webCiteMark`）之後，只要「有字母、不是程式碼」的文字節點至少一個（`real.length` 非零），而且單位的文字節點總數不是 1（`list.length !== 1`），14591 行就回 `{ ok:false, why:'nested' }`。
   - 不是「2 個以上有字母的節點」：一個帶字母的節點加一個只有標點的節點就會觸發（下面測試的 `#b` 方括號 `[<i>needs update</i>]` 就是這種）。
2. 只有在「段落底下只有這一個單位、沒有直屬文字」時，才會往裡走一層（0.15.36 的外殼）。上面三例單位旁邊都還有字，所以 `inner=null`。
3. 結果整段改送舊格式 marks（`formOf` 15130–15136 行）。PLaMo 把 ⟦k⟧ 原樣當文字送（`webpage.js` 1262–1264 行），保不住標記；`marksOk` 不過就退回（1284–1288 行）。
4. 腳本收到退回後設 `P.split`，改成逐節點翻（15859–15863 行）。保住了標記的那些段落，短格子又常被原樣抄回。

## 為什麼當初這樣寫

這是明寫的「首版不做」：

- `plans/imt-lite-web-inline-reorder.md` 37、142 行。
- `plans/imt-lite-web-inline-single.md`「三、不做」：「單位裡有多個文字節點、其中有要翻的字（`[citation needed]`、連結裡夾斜體）」「段落的字外包一層 span（維基書目）」。
- `plans/imt-lite-web-inline-box.md`「不做」：外殼旁邊還有帶字的節點。

## 做法（按類型：「行內單位裡又夾行內格式」）

不用改編碼：`webInlineEncode`（3536 行）本來就會把同一單位的多個文字節點合成一段（`[17]` 就是這樣）。伺服器也不用改，單位數不變。
要改的是兩處：

- `inlineAt`：讓符合條件的 nested 單位變成可翻單位（`kinds='text'`）。
- `planInline`：寫入時改成「主節點寫整個單位的譯文，其餘節點清空」。

### 1. 什麼時候合併（`inlineAt` 在 14591 行回 nested 之前判斷）

下面**全部**成立才合併，任何一條不成立就照舊回 `nested`。

1. **引擎**：`webEngine()` 是 google 或 plamo。Claude 照舊送 marks，payload 逐字不變。
2. **外殼路走不通**：`inner` 會是 null。外殼那條路能走時照舊往裡走，那條保留得更多。
3. **沒有程式碼**：單位裡沒有程式碼節點（`P.tn[i].code`），例如 `<b>press <kbd>Ctrl+S</kbd></b>`。
4. **不是引用標記**：`webCiteMark` 那條規則排在前面，照舊。
5. **沒有上標或下標**：單位裡**任何**文字節點都不在 `SUP`／`SUB` 底下。
   - 例：腳註連結、`[citation needed]` 的 `<sup>`。
   - 例：`10<sup>6</sup>`。合併寫回會把上下標的意思弄丟。
6. **沒有帶數字的非字母節點**：單位裡沒有「沒有字母、但有數字」的文字節點。
   - 例：`about 1.5×10<sup>6</sup> km`。這種現在送出去會變成 `1.5×106 km`，靠 nested 擋住；合併寫回會把 10⁶ 寫成 106。
   - 和第 5 條重疊沒關係，兩條各自擋。
7. **非主節點的元素沒有自己的框**：主節點以外、有字的節點所在的元素（往上到單位為止），都不能有自己的框——
   computed 的邊框寬度＞0 且樣式不是 none／hidden、背景色不透明、背景圖不是 none、padding＞0。
   - 理由：清空之後會留下空框或色塊。
   - 判法照 `inlineFiller`（14660–14703 行）量邊框和背景的寫法。
8. **PLaMo 的長度上限**：`webEngine()` 是 plamo 時，合併後的單位文字（`webInlineEncode` 的串法）長度 ≤ `maxChunkChars / 2`。
   - 理由：整個 `<a i=k>…</a>` 是不能切的成分（`HTML_ATOM_RE`），太長會擠爆一片。
   - 腳本新增常數 `WEB_PLAMO_UNIT_MAX = 200`，註解寫明對應伺服器 `CALLER_LIMITS.webpage.maxChunkChars`（400）的一半。
   - 加一則測試讀兩邊的常數比對。
9. **內層連結最多 1 個，而且有的話它的字母要過半**：單位裡（不含單位自己）的連結或按鈕（`isLinkEl`：有 `href` 的 `<a>`、`<button>`）最多 1 個。
   - 2 個以上照舊 nested，否則一定有連結被清空。
   - 1 個、但它的字母數沒有超過單位字母數的一半，也照舊 nested（Codex review 2）：合併的話主節點在連結外，連結的字被清空，一般文字連結就沒有可點的地方、也沒有無障礙名稱。
   - 沒有 `href` 的 `<a>`（錨點）照既有 `isLinkEl` 的定義不算連結，當一般行內元素，可以被清空。
10. **單位裡沒有「看得到、但不在 `P.tn` 裡」的內容，也沒有內部的結構分隔**（審查 [high]）：
    - 理由：收集器（`extractPara`）把 `translate="no"`／`.notranslate` 的子樹、ruby 的 `<rt>`／`<rp>`、圖示字型的連字排除在 `P.tn` 之外，`<br>` 只在 `tmpl` 裡記成空白。合併只處理 `P.tn` 的節點：
      - `first <span translate="no">Brand</span> second`：譯文整句寫進一個主節點，「Brand」留在原本的 DOM 位置，和譯文句子的相對位置就錯了。
      - 單位裡有 `<br>`：兩側的字併成一塊寫進主節點，`<br>` 還留著，換行跑到錯的地方。
    - 做法：對單位的子樹做一次有上限的掃描（`WEB_INLINE_SCAN_MAX` 個元素，超過就維持 nested），任一成立就維持 nested：
      - 有非空白的文字節點不在這個單位的 `P.tn` 裡（涵蓋 `translate="no"`、`aria-hidden="true"`、只給讀屏的字、`<rt>`／`<rp>`、圖示字型連字，以及其他被略過的子樹）。
      - 有 `BR`、`RUBY`、`RT`、`RP`、`IMG`、`SVG`、`PICTURE`、`MATH` 元素。
      - 有元素帶圖示字型的 class（`webIconClass`），或 `::before`／`::after` 有內容（CSS 畫的圖示、`<q>` 的引號）。
    - 不看的：畫面上真的不畫的子樹（`hidden` 屬性、`display:none`、`visibility:hidden`）與不畫的元素（`STYLE`、`SCRIPT`、`LINK`…，`WEB_NO_RENDER`）整棵略過——留在原位也看不到，不影響畫面。
    - 判斷看的是畫面，不是 `hiddenReason`（Codex review 1）：`aria-hidden="true"` 只對讀屏藏、畫面上看得到，`the important <span aria-hidden="true">Brand</span> carefully` 合併的話「Brand」會被留在譯文後面；只給讀屏的字（sr-only）也保守地算進來。`hiddenReason` 本身不動（別處在用）。
    - 這條和 `inlineAt` 後面既有的子孫掃描（`embed`／`custom`／`shadow`）是兩回事：既有的只擋搬動的副作用，擋不住這裡的位置錯亂。

### 2. 主節點（譯文寫進哪個文字節點）

寫成一個函式 `nestedHost(P, unitNodes)`，送出（`formOf`→`inlineEligible`）和寫入（`writeInline` 重算 `inlineEligible`）共用。

- **有 1 個內層連結，而且它的字母數占單位字母數過半**：主節點＝連結裡字母最多的文字節點。連結保住，點擊範圍變成整個單位。
  - 例：Teapot `<span><a>Chow & Kramer 1990</a>, p. 66.</span>`，連結占過半，放進連結。
- **有 1 個內層連結、但它的字母沒過半**：不合併、維持 nested（合併條件第 9 條，Codex review 2）。
  - 例：`<span>one <a href=/x>link</a> two</span>`。連結只有 10 個字母中的 4 個。主節點挑在連結裡（`link`）會把整段譯文寫進連結；挑在連結外（審查 [medium] 原本的做法）會把連結清空、拿掉頁面功能。兩種都不好，所以照舊送 marks。
  - 代價：Matcha 的說明如果「lit.」是有 `href` 的連結（`(祖母昔; <a href><abbr>lit.</abbr></a> '…')`），這一段會維持 nested、照舊可能留英文。
- **沒有內層連結**：主節點＝單位裡**不在 `SUP`／`SUB` 底下**、字母最多的文字節點（一樣多取先出現的）。
  - 例：Matcha 的說明若是 `(祖母昔; <abbr>lit.</abbr> '<span>grandmother's old days</span>')`（「lit.」只是縮寫、沒有連結），主節點是 `grandmother's old days`，「lit.」縮寫被清空。
  - 例：`<span>one <a name=x>anchor</a> two</span>`：沒有 `href` 的錨點不算連結，主節點是字母最多的 `anchor`。
- 原本草案的「有內層連結就一律放進連結」改掉了。理由：
  - 會把整段說明寫進「lit.」這種縮寫連結，套上 85% 字級和點線底線。
  - 會把整個粗體詞寫進上標的註腳連結。

### 3. 寫入（`planInline` 14757–14763 行）

- 合併單位的主節點寫整個單位的譯文。單位裡**其他每一個 `P.tn` 節點都寫成 `''`**，包括沒有字母的 `[`、`]`、`(`、`'`、`; `。
  理由：單位譯文已經含這些標點；只清有字母的節點，`[citation needed]` 這種形狀會變成 `[[需要引用]]`。
  清空的做法和「用不到的直屬文字節點寫成空字串」同一套，還原照 `owned`。
- **模型原樣回傳時**（PLaMo 常把 `boccaro` 這類外來詞留英文）：
  - 拿單位譯文（`normalizeWebText`）和「單位的原文串接」比。串接要用和 `webInlineEncode` 同一種串法：節點照 `tmpl` 的空白接起來，再 `normalizeWebText`。
  - 相同就**整個單位都不寫**：主節點與其他節點都是 `null`，DOM 不動，斜體等格式不會白白丟掉。
  - 單位位置照譯文的先後照搬（和單一節點單位相同）。
- 單一文字節點的單位行為不變。

### 4. 還原與顯示方式

- 還原（Alt+A／顯示原文）：每一個原本的文字節點都放回原文；被清空的節點也要回來。子節點順序和翻譯前逐一相同。
- **僅顯示譯文**：走上面的行內重排。
- **雙語對照**：不走行內重排（`inlineEligible` 的 `inPlace()` 條件），段落譯文照舊插在下面。要測：切到雙語、再切回僅譯文時，不會殘留空節點或重複的字。
- **Claude 路徑不變**：條件 1 擋掉，payload 逐字和現在相同。

## 牽動誰（對照 `imt-web-types.md` 13 類）

- **類型 1**（句子被行內元素切開）：這次的目標。這類段落在 Google／PLaMo 下從 marks 改成 units，快取鍵會變，第一次要重翻。
- **類型 2**（引用編號）：`webCiteMark` 先判；有 `SUP` 的一律照舊 nested（條件 5）。所以 `[注釈 1]`、`[citation needed]`（維基是包在 `<sup>` 裡）都不變。
- **類型 4**（數字＋貨幣、百分比）：條件 6 擋掉帶數字的非字母節點。
- **類型 11**（超過 60 個節點）：`WEB_MARK_MAX` 的判斷不變。
- **類型 13**（程式簽名）：條件 3 擋掉。
- **類型 6**（shadow）：`inlineAt` 開頭就擋掉。
- **既有測試不變**：
  - `inlineNoPage` 的 `#nest`：用 Claude，照舊 nested。
  - `boxPage` 的 `#mix`：`'Note: ' + span(兩個連結)`，有 2 個內層連結，照舊 nested。
  - 外殼三例：外殼路優先。

## 測試（先寫、要先失敗；放在 `yakuru/test/userscript-webpage-browser.test.js`，緊接「0.15.36 外殼」那一則）

新增 `nestedUnitPage`，所有段落都有直屬文字或第二個單位，好讓外殼路走不通：

| id | 結構 | 預期 |
|---|---|---|
| `#g` | `The brand <span><i>Baba Mukashi</i></span> <span id=gl>(<span lang=ja>祖母昔</span>; <abbr>lit.</abbr> '<span id=gt>grandmother's old days</span>')</span> was first.` | 合併；主節點＝`#gt` 的文字節點（「lit.」是沒有連結的縮寫；有連結的形狀見 `#lk`） |
| `#r` | `<span id=rr><a href=/c id=rl>Chow <span>&amp;</span> Kramer 1990</a>, p. 66.</span> and <a href=/x>more</a>.` | 合併；連結占過半 → 主節點在 `#rl` 裡，字母最多的是 ` Kramer 1990` |
| `#k` | `<a href=/k id=ka><i>Kissa</i> Yōjōki</a> was written by <a href=/e>Eisai</a> in 1211.` | 合併；主節點＝`Yōjōki` |
| `#b` | `A <span id=bs>[<i id=bi>needs update</i>]</span> note and <a href=/y>link</a>.` | 合併；主節點＝`needs update`；`[`、`]` 清空 |
| `#s` | `See <b>Word<sup><a href=/n>[a]</a></sup> here</b> and <a href=/z>this</a>.` | 有 SUP，照舊 nested |
| `#n` | `It is <span>about 1.5×10<sup>6</sup> km away</span> from <a href=/w>here</a>.` | 有數字節點與 SUP，照舊 nested |
| `#f` | `Try <span>the <span style="border:1px solid">boxed</span> label text</span> and <a href=/q>go</a>.` | 非主節點有框，照舊 nested |
| `#c` | `See <b>press <kbd>Ctrl+S</kbd> now</b> and <a href=/x>this</a>.` | 有程式碼，照舊 nested |
| `#two` | `Read <span>the <a href=/a>A</a> and <a href=/b>B</a> notes</span> today.` | 2 個內層連結，照舊 nested |
| `#long` | PLaMo 時單位文字 > 200 字的同形狀段落 | 照舊 nested |
| `#an` | `Say <span id=ans>one <a name=x id=ana>anchor</a> two</span> and <a href=/y>more</a>.` | 合併；沒有 `href` 的錨點不算連結 → 主節點＝字母最多的 `anchor` |
| `#dn` | `Keep <span id=dns>the <span style="display:none">secret</span> words here</span> and <a href=/g>go</a>.` | 合併；display:none 的子樹不擋（Codex review 1 的對照） |
| `#lk` | `Say <span id=lks>one <a href=/x id=lka>link</a> two</span> and <a href=/y>more</a>.` | 連結 4／10 個字母沒過半 → 照舊 nested，payload 和改動前相同、連結文字不被清空（Codex review 2） |
| `#ah` | `Mind <span>the important <span aria-hidden=true>Brand</span> carefully</span> and <a href=/h>go</a>.` | aria-hidden 但看得到，照舊 nested（Codex review 1） |
| `#no` | `Pick <span>first <span translate=no>Brand</span> second</span> and <a href=/p>go</a>.` | 有不在 `P.tn` 的可見字，照舊 nested（審查 [high]） |
| `#ru` | `Read <span>the <ruby>漢<rt>かん</rt></ruby> sign</span> and <a href=/r>go</a>.` | 有 ruby，照舊 nested（審查 [high]） |
| `#ic` | `Tap <span>the <i class=material-icons>search</i> icon</span> and <a href=/i>go</a>.` | 有圖示，照舊 nested（審查 [high]） |
| `#br` | `Use <span>line one<br>line two</span> and <a href=/b>go</a>.` | 單位裡有 `BR`，照舊 nested（審查 [high]） |

斷言：

1. `INL_M('plamo', { inlineMinUnits: 1 })` 下：
   - `#g`、`#r`、`#k`、`#b`、`#an`、`#dn` 送 units。
   - `skipTotals` 是 `{ nested: 12 }`（`#s`、`#n`、`#f`、`#c`、`#two`、`#long`、`#no`、`#ru`、`#ic`、`#br`、`#ah`、`#lk`）。
   - `#lk` 送的是 marks，和改動前逐字相同。
2. 用 inlineServer 回譯文後：
   - `#gt` 的文字節點是整段說明譯文（例「（祖母昔；字面意思「祖母的往昔」）」）。`#gl` 裡其他每個文字節點（含 `(`、`; `、`'`、`)`、`lit.`、`祖母昔`）都是 `''`。
   - `#rl` 裡 ` Kramer 1990` 那個節點是整條譯文。`Chow `、`&`、`, p. 66.`（同一個文字節點）都是 `''`；連結還在。
   - `#ans` 的 `anchor` 是整段譯文，`one `、` two` 是 `''`。
   - `#dns` 的 ` words here` 是整段譯文，`the ` 是 `''`，藏著的 `secret` 原樣。
   - `#lks` 照舊 marks、每個節點各自寫回，`#lka` 的字不是空的。`#ah` 的「Brand」原樣、位置不變。
   - `#ka` 裡 `Yōjōki` 是整段連結譯文，`<i>` 裡的 `Kissa` 是 `''`。
   - `#bs` 的文字合起來是 `[需要更新]`，**不是** `[[需要更新]]`；`[`、`]` 節點都是 `''`。
3. **原樣回傳**：inlineServer 對 `#k` 的單位回原文 `Kissa Yōjōki`。這時 `#ka` 底下每個文字節點的值與翻譯前完全相同，`<i>` 還在。
4. **還原**：顯示原文後 `pageSnap` 與翻譯前完全相同，被清空的節點都回原文。
5. **顯示方式切換**：僅譯文 → 雙語 → 僅譯文：
   - 雙語時每段譯文插在下面，原文節點不留空字串。
   - 切回僅譯文後和第一次相同。
6. **Google**：同一頁 `INL_M('google', { inlineMinUnits: 1 })` 得到相同的單位判定；PLaMo 的長度條件不套用，所以 `#long` 合併（`skipTotals` 是 `{ nested: 11 }`）。
7. **Claude**：同一頁 `INL()`，payload 和改動前逐字相同（marks），`skipTotals` 是 `{ nested: 18 }`。
   - 「網站改了被清空的節點」改用 `#rl` 裡的 `Chow `（`#lk` 已不合併）。
8. **常數**：`WEB_PLAMO_UNIT_MAX * 2 === CALLER_LIMITS.webpage.maxChunkChars`（讀 `plamo-translate.js` 的 export）。

## 驗收（Edge，僅顯示譯文＋PLaMo；8787 不改設定）

- Matcha「Baba Mukashi」那兩段：沒有 `lit. 'grandmother's old days'` 這類英文殘留；主控台 `web-inline` 的 skip 少了這幾段的 nested。
- 「Eisai authored…」段語序通順，不再是逐節點拼起來的句子。
- Teapot 參考文獻：
  - 「Chow & Kramer 1990, p. 66.」有譯文、連結點得到。
  - 「劉汝醴…(in Chinese), p.」是 `<cite>` 外包、旁邊有回連，照條件判，看實際結果記錄。
- 顯示原文後全部回原樣。
- 回歸各一屏：Teapot 首段、docs.python.org 側欄目錄（外殼）、日文維基「急須」（`[注釈 1]`）、維基一段有 `[citation needed]` 的段落（照舊）。

## 不做什麼

- 兩個以上內層連結的單位、內層連結字母沒過半的單位：會丟連結（後者若 Matcha 的「lit.」是連結，那段照舊留英文；要修得另想「透明包裝」之類的做法）。
- 有上下標、帶數字節點、非主節點有框的單位：會弄壞內容或留空框。
- Claude 路徑：marks 已經寫得好。
- 「段落的字外包一層 span（維基書目 `span.mw-reference-text`）」：把那一層當成段落本身，是另一種做法，不在這份。
- 單位內部保留原本部分格式（例如譯文裡只讓原本斜體的那幾個字斜體）：要模型回傳巢狀標記，不在這份。

## 涉及檔案與估計行數

| 檔案 | 改什麼 | 估計 |
|---|---|---|
| `yakuru/userscript/translate.user.js` | `inlineAt` 合併條件（10 條）；`nestedHost`；`planInline` 主節點寫入、其餘清空、原樣回傳不寫；`WEB_PLAMO_UNIT_MAX`；版本 | +60／−4 |
| `yakuru/test/userscript-webpage-browser.test.js` | `nestedUnitPage` 與 8 組斷言 | +140 |
| 版本字面值順移（同 batch2 的步驟） | 腳本 0.15.65、程式 0.16.10 | ±130 |

## 審查紀錄

- Codex 審計畫草稿：needs-attention，3 條全採納——[high] 合併資格要算進不在 `P.tn` 裡的可見內容與內部 `BR`（做法第 1 節第 10 條、測試 `#no`／`#ru`／`#ic`／`#br`）；[medium] 退路選主節點要排除少數派的內層連結（做法第 2 節、測試 `#lk`）；[low] 現況條件描述改成「引用例外之後 `real.length` 非零且 `list.length` 不是 1」（原因第 1 點）。
- Codex review（審 diff）：approve，2 條 medium 已採納——①掃描子樹改看畫面上畫不畫（`hidden` 屬性、`display:none`、`visibility:hidden`），`aria-hidden` 但看得到的內容照「看得到但不在 P.tn」算、維持 nested（做法第 1 節第 10 條、測試 `#ah`／`#dn`）；②合併會讓有 `href` 的內層連結變空時不合併：內層連結字母沒過半就維持 nested（第 9 條、第 2 節、測試 `#lk` 改成 nested、加 `#an`）。
