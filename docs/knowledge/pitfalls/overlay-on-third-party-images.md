---
type: Pitfall
title: 在別人網站的圖上疊譯圖的四個坑：尺寸、隱藏的 img、CSP、跨網域污染
description: 疊譯圖時要用伺服器量到的實際寬高定位、照背景圖的 cover 幾何算位置、CSP 擋 blob 與 data 時改用 createImageBitmap 加 canvas、canvas 被污染時改請瀏覽器分享這個分頁。
tags: [image-translation, overlay, csp, canvas, getdisplaymedia, srcset]
status: stable
sources:
  - plans/done/yakuru-image-canvas-fallback.md
  - plans/done/yakuru-tab-capture.md
  - 實測：維基百科、X、遊戲卡片網站、漫畫網站，在 Edge 逐張截圖
---

# 在別人網站的圖上疊譯圖的四個坑

## 1. 定位用伺服器量到的實際寬高，不信 naturalWidth

`<img srcset>` 選了 2x 的圖時，`naturalWidth` 會是 CSS 像素大小，檔案實際寬高是它的兩倍。譯文框的位置一律用伺服器解析圖檔頭得到的 `width`、`height` 換算成百分比，不用 `naturalWidth`。

## 2. 看得到的圖不一定是 img：透明的 img 要照背景圖的 cover 幾何算

X 的 `<img>` 是 `opacity: 0`，使用者看到的是同一個容器裡的一個 `div`，用 `background-image` 與 `background-size: cover` 畫出來。所以：

- 資格檢查不能因為 `opacity: 0` 就把圖排除。
- 位置要照那個背景 `div` 的 cover 幾何（縮放加置中裁切）算，不是照 `<img>` 本身，它的 `object-fit` 是拉伸，算出來會偏。

## 3. 網頁的 CSP 擋 blob: 與 data: 時，改用 createImageBitmap 加 canvas

有些網站用 meta CSP 的 `img-src` 不允許 `blob:`、`data:`，換上譯圖會解碼失敗。`createImageBitmap(blob)` 再畫到 canvas 不受 `img-src` 限制，可以當備援：

- canvas 掛在自己 shadow 宿主裡，設 `pointer-events: none`，不改網站的 DOM。
- 譯圖不能浮在網站的選單、固定標頭上方。用 `elementsFromPoint` 逐點往下找：先碰到原圖就是沒擋，原圖的祖先在原圖後面要跳過，碰到不透明的遮擋元素就記下，蓋滿整個可見框才整張藏、否則挖空。
- bitmap 用完一定要 `close()`，解碼完成的回呼要先檢查圖還在、來源沒換，無效就先收掉再返回。

## 4. 跨網域圖畫進 canvas 被污染時，請瀏覽器分享這個分頁

有些網站（例如把頁面畫到 canvas 的漫畫閱讀器）把跨網域的圖畫進 canvas，canvas 被污染，讀像素會丟 `SecurityError`，無法從頁面內取得圖。改用 `getDisplayMedia`（`preferCurrentTab`、分享瀏覽器分頁）截取當前分頁畫面，再裁出圖的區域：

- 必須由使用者的點擊或按鍵同步觸發，並且由使用者親手按「允許」。
- 開始分享後瀏覽器多出一條「正在分享」的列，視窗高度會變小、版面位移。不能一取得串流就裁，要等連續兩格動畫幀的視窗高度與候選方框都不變；這個等待要設上限，到了上限就照當下的方框做。
- 擷取期間要把自己的宿主藏起來，免得把疊上去的東西一起拍進去，之後恢復。
- 不想藏疊層時，可以把分享串流限制成只拍某個元素（Element Capture），坑另見 [element-capture-frames](/pitfalls/element-capture-frames.md)。
