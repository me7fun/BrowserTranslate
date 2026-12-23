---
type: Decision
title: 非漫畫圖片的翻譯只用 Claude 讀圖，不用本機找字（OCR）＋機器翻譯
description: 本機 OCR＋Google／PLaMo 快很多，但在商業網站圖上會把圖示當字、把並排按鈕併成一塊、擦不乾淨描邊大字，短字又容易誤譯；照「9 張至少 6 張合格、0 張不合格」的門檻試過不合格，所以非漫畫圖片（商業網站圖等）的翻譯維持 Claude 讀圖。
tags: [image-translation, ocr, rapidocr, plamo, google-translate, claude, local-model]
status: stable
sources:
  - plans/done/yakuru-image-ocr-trial.md
  - 實測：9 張商業網站樣本圖的原圖／Claude 版／OCR＋Google／OCR＋PLaMo 並排比對（樣本在 repo 外，不進版控）
---

# 非漫畫圖片的翻譯只用 Claude 讀圖，不用本機找字（OCR）＋機器翻譯

## 決定

非漫畫圖片（商業網站圖等）的翻譯維持「把圖交給 Claude，一次讀字、分塊、翻譯、給出位置」。不另外提供「本機 OCR 找字 → Google 或 PLaMo 翻譯」的路線，設定頁的圖片翻譯也不出現本機選項。

漫畫頁不在這個決定的範圍，另見 [manga-two-stage](manga-two-stage.md)，本機管線的選型見 [manga-local-text-detector](manga-local-text-detector.md)、[manga-local-ocr-model](manga-local-ocr-model.md)、[manga-local-inpaint](manga-local-inpaint.md)。

## 為什麼不用本機 OCR

試的是 RapidOCR（PP-OCR 小模型，onnxruntime，CPU 就能跑）找字，再把每一塊交給 Google 或本機 PLaMo 翻譯，畫回原圖。拿 9 張商業網站圖逐張和原圖、Claude 版並排看，門檻是「至少 6 張合格、0 張不合格」才產品化。結果兩條都不合格（Google 2 張合格；PLaMo 3 張合格、1 張勉強；Claude 對照組 3 合格 3 勉強 3 不合格）。

失敗集中在 OCR 本身，換翻譯引擎救不回來：

- **圖示、logo 被當成文字**：貨幣符號、品牌字形被讀成別的字，而且辨識分數很高（0.9 以上），用分數門檻擋不掉；翻出來就是一個莫名其妙的字蓋在 logo 上。
- **並排的按鈕被併成一塊**：兩個相鄰按鈕的字被當成同一句，譯文跨過按鈕邊界，排版亂掉。
- **描邊、陰影的大標題擦不乾淨**：OCR 給的框只包到字心，描邊殘留在譯文後面。
- **短字串誤譯**（只影響 Google）：按鈕、標籤這類一兩個詞的字，沒有上下文，Google 常選錯意思。

Claude 讀圖時會一起判斷「這是圖示不是字」「這兩個是不同按鈕」，這正是 OCR 路線缺的。

## 本機路線的優點（重新評估時的依據）

- 快：每張 0.3～1.8 秒，Claude 是 6～11 秒。
- 表格、整段說明文字這類「字多、排版規整」的圖，OCR＋PLaMo 的品質不輸 Claude。
- 不送圖出去、不耗 Claude 額度。

## 什麼情況可以重新評估

- 有能分辨「圖示／文字」、能依版面分塊的本機模型（例如本機的多模態模型），而不是純 OCR。本機多模態模型（Qwen3-VL）已經試過，單段式與只讀字的兩段式都不合格，見 [manga-two-stage](manga-two-stage.md)。
- 或只針對「表格、整段文字」這類圖開本機路線，並能可靠地判斷一張圖屬於這一類。

重新評估時沿用同一套驗收：原圖、Claude 版、本機版並排逐張看，門檻同上。
