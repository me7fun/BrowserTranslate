---
type: Decision
title: 非漫畫圖片的翻譯預設用 Claude 讀圖；選 Google 或 PLaMo 才走本機
description: 非漫畫圖片（商業網站圖等）走本機讀字試過兩次，RapidOCR 與漫畫那套模組都沒過門檻，會把圖示當字、翻錯條件、漏翻小字，所以預設用 Claude 讀圖；使用者選 Google 或 PLaMo 時照樣在本機翻、不交給 Claude，標明試用中。
tags: [image-translation, ocr, rapidocr, plamo, google-translate, claude, local-model]
status: stable
sources:
  - plans/done/yakuru-image-ocr-trial.md
  - 實測：9 張商業網站樣本圖的原圖／Claude 版／OCR＋Google／OCR＋PLaMo 並排比對（樣本在 repo 外，不進版控）
  - branch dispatch/p3-manga-local e00f100（選了本機時一般圖片也走本機）
  - branch dispatch/p3-8a-translate 3d9701e、plans/yakuru-image-one-pipeline.md（換成漫畫那套模組重試）
  - 實測：同樣 9 張換模組重試的逐張判定（repo 外 yakuru-image-samples\manga-p38a\judge\ 的 result-gen-*.json）
---

# 非漫畫圖片的翻譯預設用 Claude 讀圖；選 Google 或 PLaMo 才走本機

## 決定

- **預設用 Claude**：非漫畫圖片（商業網站圖等）的翻譯是「把圖交給 Claude，一次讀字、分塊、翻譯、給出位置」，因為品質較好。
- **使用者選 Google 或 PLaMo 是例外**：這時所有圖片都在本機讀字、貼字，一般圖片也一樣（長圖不收，見下），不交給 Claude，對外標明試用中。「選了這兩個就完全不靠 Claude」是使用者的決定，優先於品質；不要因為下面的試驗結果把一般圖片偷偷改回 Claude，也不要拿掉這個選項。怎麼分漫畫與一般圖片、整條流程見 [manga-local-pipeline](manga-local-pipeline.md)。
- **選 Claude 而 Claude Code 沒登入或沒裝時，這次改用 Google**（要裝了本機元件），一般圖片也走本機，品質就是下面 Google 那一列。逾時、額度用完、暫時錯誤不切，見 [manga-local-pipeline](manga-local-pipeline.md)〈翻譯三選一〉。
- **高超過 4096 的長圖只有 Claude 讀圖這條路收**（切段讀）；選 Google 或 PLaMo 時回「圖片太大」，沒登入時也不改用 Google。

漫畫頁不在這個決定的範圍，見 [manga-local-pipeline](manga-local-pipeline.md)；各步的選型見 [manga-local-text-detector](manga-local-text-detector.md)、[manga-local-ocr-model](manga-local-ocr-model.md)、[manga-local-inpaint](manga-local-inpaint.md)。

## 為什麼不用本機 OCR

試的是 RapidOCR（PP-OCR 小模型，onnxruntime，CPU 就能跑）找字，再把每一塊交給 Google 或本機 PLaMo 翻譯，畫回原圖。拿 9 張商業網站圖逐張和原圖、Claude 版並排看，門檻是「至少 6 張合格、0 張不合格」才產品化。結果兩條都不合格（Google 2 張合格；PLaMo 3 張合格、1 張勉強；Claude 對照組 3 合格 3 勉強 3 不合格）。

失敗集中在 OCR 本身，換翻譯引擎救不回來：

- **圖示、logo 被當成文字**：貨幣符號、品牌字形被讀成別的字，而且辨識分數很高（0.9 以上），用分數門檻擋不掉；翻出來就是一個莫名其妙的字蓋在 logo 上。
- **並排的按鈕被併成一塊**：兩個相鄰按鈕的字被當成同一句，譯文跨過按鈕邊界，排版亂掉。
- **描邊、陰影的大標題擦不乾淨**：OCR 給的框只包到字心，描邊殘留在譯文後面。
- **短字串誤譯**（只影響 Google）：按鈕、標籤這類一兩個詞的字，沒有上下文，Google 常選錯意思。

Claude 讀圖時會一起判斷「這是圖示不是字」「這兩個是不同按鈕」，這正是 OCR 路線缺的。

## 換成漫畫那套模組重試，還是沒過

同樣 9 張、同一個門檻，改用漫畫那套找字、讀字（PaddleOCR-VL）、擦字模組再試。每一列由同一個人同時判本機版與 Claude 讀圖版，遮住名字；不同列的人鬆緊不同，只能同一列裡比：

| 翻譯 | 本機（合格／勉強／不合格） | 同一人判 Claude 讀圖 |
|---|---|---|
| Google | 0／3／6 | 2／5／2 |
| PLaMo 逐塊 | 3／1／5 | 3／3／3 |
| PLaMo 整頁一次翻 | 4／1／4 | 3／4／2 |

- **換模組、換翻譯引擎都沒救到最常見的毛病**：圖示仍被當成字（例：錢幣圖示換成不相干的詞），小字的價格沒翻。
- **最要小心的是「錯了看不出來」**：優惠條件翻反或被改寫，畫面乾淨、句子通順，讀者不會起疑。
- 沒有大顯示卡的人用的是 manga-ocr，它只讀日文：單行、分格清楚的日文大致可用，遇到多行、英文、中文會讀出圖上沒有的內容，日期、金額也會錯。上表沒有量這種情況。
- Claude 讀圖自己也沒過這個門檻；留它當預設是因為明顯出錯的張數較少，不是因為它合格。

## 本機路線的優點（重新評估時的依據）

- 快：RapidOCR 那次每張 0.3～1.8 秒，Claude 讀圖是 6～11 秒。
- 表格、整段說明文字這類「字多、排版規整」的圖，OCR＋PLaMo 的品質不輸 Claude。
- 不送圖出去、不耗 Claude 額度。

## 什麼情況可以重新評估（選 Claude 時一般圖片也走本機）

- 有能分辨「圖示／文字」、能依版面分塊的本機模型（例如本機的多模態模型），而不是純 OCR。本機多模態模型（Qwen3-VL）已經試過，單段式與只讀字的兩段式都不合格，見 [manga-two-stage](manga-two-stage.md)。
- 或只針對「表格、整段文字」這類圖開本機路線，並能可靠地判斷一張圖屬於這一類。

要讓本機版變好，先從「圖示不要當成字」與「非日文改用哪個讀字器」下手；對照圖與重跑腳本在 repo 外的 `yakuru-image-samples\manga-local\out\p35b-general\`。

重新評估時沿用同一套驗收：原圖、Claude 版、本機版並排逐張看，門檻同上。
