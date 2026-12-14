---
type: Pitfall
title: Tampermonkey 的 @sandbox 設定不保證把腳本和網頁隔開，要實測
description: 在 Edge＋Tampermonkey 上，標頭寫了 @sandbox JavaScript 或 DOM，腳本仍和網頁跑在同一個環境；設計時要當成網頁上的程式碰得到腳本，並用三個指標實測。
tags: [userscript, tampermonkey, sandbox, security, edge]
status: stable
sources:
  - plans/done/imt-lite-loader.md
  - plans/done/imt-lite-loader-csp.md
---

# Tampermonkey 的 @sandbox 設定不保證把腳本和網頁隔開，要實測

## 規則

1. **不要因為標頭寫了 `@sandbox`，就假設網頁上的程式碰不到油猴腳本。** 在 Edge＋Tampermonkey 5.5.1 上，`@sandbox JavaScript` 和 `@sandbox DOM` 都實測過：腳本仍然和網頁跑在同一個環境。
2. **設計時把「腳本和網頁同一個環境」當成前提**：
   - 腳本經手的機密（例如送給本機伺服器的通行碼）不能假設網頁拿不到。
   - 腳本要在哪些網站執行，是安全範圍的決定，不是方便性的決定；放寬前要讓使用者知道。
   - 腳本能不能動態執行程式（`eval`、`new Function`）由**網頁自己的安全政策**決定，不是由 Tampermonkey 決定。同一支腳本在不同網站會得到不同結果。
3. **要靠隔離才成立的設計，動工前先在目標瀏覽器上量**，不要讀文件推論。
4. **網頁擋字串執行，不一定是 CSP 擋的；先分清是誰擋。** YouTube 的 CSP 其實允許 `unsafe-eval`，擋住 `new Function` 與字串 `eval` 的是 Trusted Types。自己建一個具名政策，再用 `(0, eval)(policy.createScript(src))` 就能執行（`new Function(TrustedScript)` 不行）。這條路只有這樣走：換 `@sandbox` 模式在這個環境沒有隔開，Tampermonkey 又把允許動態執行的模式標成不安全。

## 怎麼量

寫一支只做量測的小腳本，裝上去看三個指標；三個一致才下結論：

- `GM_info.sandboxMode` 回報的模式（`raw` 表示沒隔開）。
- 腳本往 `unsafeWindow` 寫一個記號，再從網頁那一側（另外注入的一段普通程式）讀：讀得到就是同一個環境。
- 在一個安全政策很嚴的頁面和一個寬鬆的頁面各試一次 `new Function('')`：結果跟著頁面變，代表腳本受頁面政策管，也就是跑在頁面環境裡。

只看其中一個指標會誤判（例如腳本自己建立的全域變數網頁看不到，不代表真的隔開）。

## 為什麼不容易發現

- 標頭寫了、Tampermonkey 沒報錯、腳本功能一切正常，看不出設定沒生效。
- 平常開發只在一兩個網站測，剛好那些網站的安全政策不擋動態執行。

## 已知與未知

- 已知：Edge＋Tampermonkey 5.5.1，兩種 `@sandbox` 值都沒有隔開。
- 未知：其他瀏覽器、其他版本、其他腳本管理器的行為。換環境要重量。
