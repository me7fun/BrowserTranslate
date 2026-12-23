---
type: Decision
title: 非漫畫圖片的翻譯預設用 Claude 讀圖；只有使用者選了「本機」才走本機
description: 本機 OCR＋Google／PLaMo 快很多，但在商業網站圖上會把圖示當字、把並排按鈕併成一塊、擦不乾淨描邊大字，短字又容易誤譯，試驗不合格，所以非漫畫圖片（商業網站圖等）預設用 Claude 讀圖；使用者選了「本機」時照樣在本機翻、不交給 Claude，品質沒有保證。
tags: [image-translation, ocr, rapidocr, plamo, google-translate, claude, local-model]
status: stable
sources:
  - plans/done/yakuru-image-ocr-trial.md
  - 實測：9 張商業網站樣本圖的原圖／Claude 版／OCR＋Google／OCR＋PLaMo 並排比對（樣本在 repo 外，不進版控）
  - branch dispatch/p3-manga-local e00f100（選了「本機」時一般圖片也走本機）
---

# 非漫畫圖片的翻譯預設用 Claude 讀圖；只有使用者選了「本機」才走本機

## 決定

- **預設用 Claude**：非漫畫圖片（商業網站圖等）的翻譯是「把圖交給 Claude，一次讀字、分塊、翻譯、給出位置」，因為品質較好。
- **使用者選了「本機」是例外**：這時所有圖片都在本機翻，一般圖片也一樣，不交給 Claude。「選了本機就完全不靠 Claude」是使用者的決定，優先於品質；不要因為下面的試驗結果把一般圖片偷偷改回 Claude，也不要拿掉這個選項。這個模式的程式在分支 `dispatch/p3-manga-local`，做法見 [manga-local-pipeline](manga-local-pipeline.md)。

漫畫頁不在這個決定的範圍，另見 [manga-two-stage](manga-two-stage.md)，本機管線的選型見 [manga-local-text-detector](manga-local-text-detector.md)、[manga-local-ocr-model](manga-local-ocr-model.md)、[manga-local-inpaint](manga-local-inpaint.md)。

## 為什麼不用本機 OCR

試的是 RapidOCR（PP-OCR 小模型，onnxruntime，CPU 就能跑）找字，再把每一塊交給 Google 或本機 PLaMo 翻譯，畫回原圖。拿 9 張商業網站圖逐張和原圖、Claude 版並排看，門檻是「至少 6 張合格、0 張不合格」才產品化。結果兩條都不合格（Google 2 張合格；PLaMo 3 張合格、1 張勉強；Claude 對照組 3 合格 3 勉強 3 不合格）。

失敗集中在 OCR 本身，換翻譯引擎救不回來：

- **圖示、logo 被當成文字**：貨幣符號、品牌字形被讀成別的字，而且辨識分數很高（0.9 以上），用分數門檻擋不掉；翻出來就是一個莫名其妙的字蓋在 logo 上。
- **並排的按鈕被併成一塊**：兩個相鄰按鈕的字被當成同一句，譯文跨過按鈕邊界，排版亂掉。
- **描邊、陰影的大標題擦不乾淨**：OCR 給的框只包到字心，描邊殘留在譯文後面。
- **短字串誤譯**（只影響 Google）：按鈕、標籤這類一兩個詞的字，沒有上下文，Google 常選錯意思。

Claude 讀圖時會一起判斷「這是圖示不是字」「這兩個是不同按鈕」，這正是 OCR 路線缺的。

## 選了「本機」時，一般圖片會怎樣

本機模式用的是漫畫那一套找字、讀字、擦字模組，不是上面試的 RapidOCR，但一般圖片同樣沒有品質保證：

- 圖示、商標仍會被當成字擦掉或翻掉，和 RapidOCR 的毛病一樣。
- **最要小心的是「錯了看不出來」**：讀字模型遇到多行或非日文的字，會讀出圖上沒有的內容，日期、金額也會錯，翻出來卻很通順。

各讀字器的差別與實測細節見 [manga-local-pipeline](manga-local-pipeline.md) 的「限制」。

## 本機路線的優點（重新評估時的依據）

- 快：每張 0.3～1.8 秒，Claude 是 6～11 秒。
- 表格、整段說明文字這類「字多、排版規整」的圖，OCR＋PLaMo 的品質不輸 Claude。
- 不送圖出去、不耗 Claude 額度。

## 什麼情況可以重新評估（把預設改成本機）

- 有能分辨「圖示／文字」、能依版面分塊的本機模型（例如本機的多模態模型），而不是純 OCR。本機多模態模型（Qwen3-VL）已經試過，單段式與只讀字的兩段式都不合格，見 [manga-two-stage](manga-two-stage.md)。
- 或只針對「表格、整段文字」這類圖開本機路線，並能可靠地判斷一張圖屬於這一類。

重新評估時沿用同一套驗收：原圖、Claude 版、本機版並排逐張看，門檻同上。
