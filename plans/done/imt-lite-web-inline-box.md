# 網頁翻譯：段落只包一層外殼時，進到外殼裡做行內重排（0.15.36）

## 問題（真機：docs.python.org 側欄目錄，Google、僅譯文）

`<li><a>4.3. The <code>range()</code> Function</a></li>` 翻成「4.3.這 range() 功能」（The 被硬翻成「這」）。

行內重排只看段落元素的直屬子節點：這裡段落元素是 `<li>`，它只有一個子元素 `<a>`，而 `<a>` 裡有三個文字節點 → 被判成「一個單位裡好幾個文字節點」（nested），退回舊格式（每個文字節點一格、照原順序）。同一個形狀很常見：`<p><span>字<a>連結</a>字<b>粗體</b>字</span></p>`、`<div><button><span>…</span><span>…</span></button></div>`。

## 做法（只改腳本的 inlineEligible 與三個用到段落元素的地方）

- inlineEligible 拆成兩層：inlineAt(P, el) 是原本的判斷，el＝搬動的範圍。先對段落元素判；不行、而且原因是「唯一的單位裡有好幾個文字節點、段落元素沒有直屬的字」→ 改對那個單位的元素再判一次（往裡走一層），最多 3 層（WEB_INLINE_BOX_DEPTH）。
- 回傳多 box＝實際搬動的範圍。writeInline 用 q.box 當 arrange／ordered 的對象，並記在 P.box；restoreOwned、重套前的復原、onParaChanged 的「順序被網站動過」檢查都改看 P.box（沒有就是 P.el）。
- 其他條件（shadow、flex／grid、gap、單位可不可以搬、焦點）對外殼照樣判一次，不另寫。外殼本身、外殼旁邊不帶字的節點（圖示、空元素）都不動。
- 送出的格式、伺服器都不變（同樣是 units）。

## 不做
- 外殼旁邊還有帶字的節點（`<p>Note: <span>…</span></p>`、維基參考文獻的「^」＋內文）：照舊 nested。
- 單位裡還有單位（巢狀搬動）。

## 影響
- 原本 nested 的這類段落改送 units：Claude 模型也適用（可翻單位 ≥2 時），快取鍵會變、第一次要重翻。
- 既有測試「位置類別…」裡 `<div><button><span/><span/></button></div>` 由 marks 改成 units（替身伺服器補上 inline:true）。

## 測試
1. 目錄形狀（li > a > 字＋code＋字）、一層外殼＋旁邊的空元素（語序會變）、兩層外殼 → 都送 units、在外殼裡搬、外殼外的子節點清單不變、還原相同；外殼旁邊有帶字節點的照舊 nested。
2. 搬過之後網站把外殼裡的順序改回去 → 放回原文重來、再套一次；顯示原文後順序與文字回原樣。

## 驗收
- 整套測試全過。
- 真機：docs.python.org 側欄目錄截圖（「4.3. range() 函式」之類、The 不再被硬翻）、顯示原文還原；回歸 react.dev、Teapot、GAAHLERI 各一屏。
