# 網頁翻譯：句子裡的按鍵、變數、標了「不翻譯」的程式碼不再變成一個洞

## 問題（真機：docs.python.org/3/tutorial/controlflow.html，Google、僅譯文）

| 現象 | 原因 |
|---|---|
| 「To iterate…, you can combine `range()` and `len()` as follows:」翻成「您可以組合 `range()` and ，`len()`如下所示：」——and 沒翻、逗號亂放 | Sphinx 的行內程式碼是 `<code class="… notranslate">`。段落裡被略過的子樹整個不收：送出去的句子是「…you can combine  and  as follows:」，中間少兩塊；而且這個元素不帶任何收進來的字，行內重排判成 gap，退回舊格式（每個文字節點一格） |
| 「Press `Ctrl` to save」這類句子 | `<kbd>`／`<samp>`／`<var>` 和 `<pre>` 同一組，一律整個略過，句子同樣少一塊 |
| 雙語模式 | 譯文那一行也沒有這些字（「您可以組合和如下所示」） |

行內的 `<code>`（沒標不翻譯）一直是「收進句子、標成程式碼、不翻」：0.15.33 之後在 Google／PLaMo 下當原樣單位跟著譯文語序搬。上面兩種只差在標籤或多一個 class，待遇卻完全不同。

## 做法（只改腳本的 extractPara；兩筆提交、各一版）

### 第一筆（0.15.34）：行內的 `<kbd>`／`<samp>`／`<var>` 當程式碼收進句子
- extractPara 走到這三種標籤時：計算後的 display 不是區塊系、而且其餘略過條件（自己插的節點、可編輯、不翻譯標記、藏著）都不成立 → 不略過，往裡走、裡面的字標成程式碼（和 `<code>` 同一個待遇：不翻、不寫、行內重排時是原樣單位、逐節點送時不送）。
- 區塊樣式的、藏著的、`<pre>` 照舊整個略過。
- skipOf／skipNote 多一個參數（不看「程式碼標籤」那一條），其餘條件照原本的順序判斷，不另寫一份。
- 段落「只有程式碼」的判斷放寬：程式碼以外的字沒有任何字母（只有 +、=、數字、標點）也算——`<kbd>Ctrl</kbd>+<kbd>C</kbd>` 不會因為這次改動變成要送出的段落；`<code>a</code> + <code>b</code>` 這種原本會送的也不再送。

### 第二筆（0.15.35，等使用者回答報告 A99 才併 main）：標了不翻譯的行內程式碼
- 元素本身是 `<code>`／`<kbd>`／`<samp>`／`<var>`、或已經在程式碼裡面，而且略過原因是「不翻譯標記」（`translate="no"`／`.notranslate`）、display 不是區塊系、沒藏著 → 同樣收進句子當程式碼。
- 一般元素上的不翻譯標記（`<span translate="no">品牌名</span>`）不動，照舊整個略過。
- 這一筆改到 M3 設計的一條規則（「段落裡標了不翻譯的字不送出」，plans/imt-lite-m3-webpage.md 第 110、264 行）：標了不翻譯的**程式碼**會跟著句子送到翻譯服務（當上下文，不翻）。所以分開一筆、列成報告的問題，使用者沒回答前不併 main。

## 不做
- 片段段落（一個區塊裡被連結／按鈕切開的幾段裸文字）：collectParas 不把被略過的元素放進片段的節點清單，這一版不改，那種段落照舊。
- 一般元素的不翻譯標記（見上）。
- 變動偵測：這些元素裡的字被網站改掉時不會主動重翻（ancestry 仍把它們當略過的子樹）；寫入前「文字與節點沒變」的檢查照樣擋得住過期的譯文。

## 測試（test/userscript-webpage-browser.test.js）
1. 0.15.34：`<p>Press <kbd>Ctrl</kbd> and <kbd>S</kbd> to save the file.</p>` 在 Google（伺服器收 1 個單位）→ 送 units、兩個原樣單位、句子含按鍵名；譯文換語序後按鍵原樣、跟著搬；還原相同。Claude → 舊格式、句子含按鍵名、按鍵那一格是程式碼。
2. 0.15.34：區塊樣式的 `<kbd>`、藏著的 `<samp>`、可編輯的 `<var>` 照舊不送；`<kbd>Ctrl</kbd>+<kbd>C</kbd>`、`<code>a</code> + <code>b</code>` 整段不送。
3. 0.15.35：Sphinx 形狀（`<a><code class="notranslate"><span class="pre">range()</span></code></a>`）→ 送 units、句子含程式碼；`<span class="notranslate">` 照舊不送；藏著的 `<code class="notranslate">` 不送。
4. 既有測試：articlePage 那一題（translate="no"、.notranslate 的 span 不送）不變。

## 驗收
- 整套測試全過。
- 真機（這台 Edge、Google、僅譯文）：docs.python.org/3/tutorial/controlflow.html 前幾屏截圖——行內程式碼原樣、句子通順（「and」有翻）、顯示原文還原；回歸 react.dev、英文維基 Teapot 各看一屏。
