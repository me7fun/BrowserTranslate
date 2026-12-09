# imt-lite 網頁翻譯：段落中間夾著不帶字的元素也走行內重排（腳本 0.15.32）

## 一、問題

行內重排（只標行內元素、譯文照語序搬元素）規定：第一個到最後一個帶內容的子節點之間，只能有帶內容的節點、只有空白的文字、註解；
其他的一律算 `gap`、整段退回舊格式（每個文字節點一格、要照原順序）。Google／PLaMo 在舊格式下常常對不上（markFail）而變成逐節點翻，
句子就零碎、語序怪。

真機（en.wikipedia.org/wiki/Teapot，408 個段落）被 `gap` 擋下的有兩種，共 14 處：

| 元素 | 數量 | 樣子 |
|---|---|---|
| `<span typeof="mw:Entity">&nbsp;</span>` | 6 | 只裝一個不換行空白的行內元素（數字和單位之間） |
| `<link rel="mw-deduplicated-inline-style" …>` | 8 | 樣板樣式的參照，display:none，沒有內容 |

例：摩洛哥那段「…必備品摩洛哥薄荷茶」語序怪，就是因為中間有一個空白 span。

## 二、做法（只改腳本的 `inlineEligible`／`planInline`，伺服器與送出的格式都不變）

`inlineEligible` 檢查中間節點時，元素多兩種例外（新函式 `inlineFiller(c)`）：

1. **hidden**：計算後 `display: none`。整個不畫，搬動的元素跨過它畫面不變。→ 記進 `fixed`，`planInline` 讓它留在原本的位置
   （和註解同一種待遇）。
2. **blank**：`display` 恰好是 `inline`、沒有子元素、裡面的字不是空的而且全是空白（含 `&nbsp;`）、`::before`／`::after` 沒有內容、
   不是搬動會有副作用的標籤（`WEB_INLINE_NO_MOVE`）或自訂元素、不可編輯、沒有 shadow root。→ 記進 `spacers`，
   `planInline` 把它排到這段範圍（第一個到最後一個帶內容的子節點）的最後。
   - 為什麼排最後：它原本隔開的兩段字，譯文裡不一定相鄰（語序會換）；留在原本「第幾個」的位置會在中文句子中間多一個空白。
     排在句尾（後面通常是段落結尾）看不出來。
3. 其他照舊算 `gap`：`<br>`、圖片、完全沒有字的空元素（可能是用背景圖畫的圖示）、`inline-block`／`inline-flex` 的盒子、
   有 `::before`／`::after` 內容的（圖示字型）、計算後樣式讀不到的。

兩種例外的元素都不寫字、不移除；還原（顯示原文）沿用既有的 `restoreOrder`，回到搬動前的順序。

送出的文字不變：空白元素裡的空白在擷取文字時本來就壓成一個空白（`1 litre`），隱藏元素本來就沒有字。

## 三、不做

- 不放寬 `<br>`、圖片、圖示：搬動的元素跨過它們會改變版面。
- `visibility: hidden` 的元素仍佔位置，不算 hidden。
- 伺服器、快取鍵、提示詞都不動。

## 四、測試

`test/userscript-webpage-browser.test.js`「0.15.32 段落中間夾著不帶字的元素」：

- `&nbsp;` span：送 units、譯文換語序後 span 排到最後、裡面的字沒被改、網站的節點沒少。
- `display:none` 的 `<link>`：送 units、搬完仍在原本的位置、是原本那個元素。
- 還原後和觸發前完全相同；自己搬的不會觸發重翻。
- 照舊算 gap 的四種：`::before` 圖示、空元素、`inline-block` 空白盒子、看得到的 `<link>`。

## 五、驗收

這台 Edge、Google、範圍「網頁全部區域」：Teapot 整頁截圖（摩洛哥那段要是通順的一句）、顯示原文後回英文；
伺服器紀錄看 markFail 是否下降、inlineFail 仍為 0。
