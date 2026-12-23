---
type: Decision
title: 漫畫本機讀字：PaddleOCR-VL 和 manga-ocr 一樣準，RapidOCR、mit48px 不用，不混用
description: 漫畫本機管線第 2 步讀字比過四個模型（吃同一批找字定案的框），PaddleOCR-VL 1.5 與 manga-ocr 排版字錯字率 2.6% 對 3.2%，差不多準；RapidOCR、mit48px 約 7% 不用，混用最多只降 0.39 個百分點不採用；PaddleOCR-VL 為主、沒有顯示卡的電腦改用 manga-ocr，讀字層做成可換。
tags: [manga, local-model, ocr, manga-ocr, paddleocr-vl, rapidocr, vertical-text, furigana, benchmark, license]
status: stable
sources:
  - branch dispatch/p3-manga-local（yakuru/tools/manga-ocr-models/README.md）
  - branch dispatch/p3-manga-local 35fffd7（讀字試驗腳本：ocrkit.py、run_mangaocr.py、run_rapidocr.py、run_paddlevl.py、make_inputs.py、reffix.py、analyze.js、summary.js、mix.py、page_p33.js）
  - 實測：56 頁漫畫樣本與參考答案，數字正本 repo 外 yakuru-image-samples\manga-local\out\p33-summary\summary.md（表 1–7）
---

# 漫畫本機讀字：PaddleOCR-VL 和 manga-ocr 一樣準，RapidOCR、mit48px 不用，不混用

## 問題

漫畫翻譯要改成不用登入 Claude 也能用的本機管線（找字 → 讀字 → 翻譯 → 擦字 → 貼譯文），第 2 步讀字要把找字給的每個框讀成日文原文，要一個不連網、裝在本機也夠準的模型。難點是直排、標音小字（振假名）、手寫、不在對話框裡的框外字、橫排的說明字。

以前試過的：本機視覺語言模型 Qwen 讀字沒採用（見 [manga-two-stage](manga-two-stage.md)）；商業網站圖上用 RapidOCR 找字讀字也沒採用（見 [image-translation-claude-not-local-ocr](image-translation-claude-not-local-ocr.md)）。前一步找字的決定見 [manga-local-text-detector](manga-local-text-detector.md)，擦字見 [manga-local-inpaint](manga-local-inpaint.md)。

## 試了什麼

- **四個模型**，吃同一批找字定案的框（整頁＋切四塊補漏＋收緊）、同一套量法：
  - manga-ocr（`kha-white/manga-ocr-base`，Apache-2.0，只讀日文；一個框整塊多行一起讀、本身不讀振假名）。
  - PaddleOCR-VL 1.5（Apache-2.0，多語，約 0.9B 參數的視覺語言模型；只做元素級辨識，不跑版面分析）。另試 1.6 版。
  - RapidOCR（PP-OCRv6 medium 日文辨識模型，Apache-2.0；橫排一行的辨識器）。
  - mit48px（manga-image-translator 的 48px OCR，視為 GPL-3.0，只當比對組）。
- **輸入框變體**：參考答案的框（量讀字本身）、找字原樣、兩種收緊、四周留白、同一個對話框裡的框先合併。
- **混用**：逐塊在兩個模型的結果裡挑一個（依方向、框外內、信心分數、生成到上限、亂碼等規則），規則在半數頁上定門檻、另一半報數字，再對調。
- **找字框去重**：找字框互相套疊時拿掉一邊再讀。
- **判準（使用者事先定的）**：主要看排版字錯字率（CER，手寫另算）；兩個差 2 個百分點以內算差不多；優先選授權寬鬆的；mit48px 要明顯準很多才回頭談授權；準度差不多時多語加分。
- **參考答案**：Claude 讀同一塊字，模型和參考不同的地方回原圖逐字查；查出的修正另報「不套／只套確定的／全套」三套數字比較結論穩不穩。

## 結果

56 頁、410 個計分群組（排版字 395、手寫 15）；輸入＝找字定案的框、不留白：

| | PaddleOCR-VL 1.5 | manga-ocr | RapidOCR | mit48px |
|---|---|---|---|---|
| **排版字** | **2.6%** | **3.2%** | 7.2% | 6.9% |
| 全體 | 3.2% | 3.7% | 8.6% | 8.0% |
| 框內字（355 群） | 1.9% | 1.7% | 4.3% | 4.5% |
| 框外字（55 群） | 12.4% | 17.9% | 38.7% | 32.7% |
| 橫書（13 群） | 40.5% | 58.8% | 90.2% | 56.2% |
| 手寫（15 群） | 30.8% | 29.0% | 77.6% | 59.8% |
| 吃參考框時的排版字 | 2.2% | 3.1% | 5.1% | 4.7% |

- **PaddleOCR-VL 和 manga-ocr 差不多**：排版字差 0.59 個百分點（參考框上 0.90）。重抽樣本 1000 次，兩者差在 2 個百分點內的機率 98%；但「PaddleOCR-VL 較準」的方向不穩：只有一個框的塊兩者錯字一樣多，沒調過做法的舊 10 頁上 manga-ocr 最好（全體 2.3% 對 4.0%，只有 577 字）。PaddleOCR-VL 強在框外字與橫書，manga-ocr 框內字略好。
- **RapidOCR、mit48px 明顯較差**：排版字比前兩個多 3.7–4.6 個百分點。它們的成績是「模型＋自寫的切欄、去振假名規則」整體的；換成找字框時掉最多（比參考框多錯 2.1–2.2 個百分點，前兩個只多 0.1–0.4），因為找字框把振假名、鄰欄、網點底一起框進來，切欄規則是在參考框上調的。
- **PaddleOCR-VL 1.6 沒比 1.5 好**：排版字略差（+0.16 個百分點），振假名漏進來的較多（10 處對 3 處）。
- **混用不划算**：最好的規則（主 PaddleOCR-VL，兩邊字不同時取信心分位數高的，加上生成到上限、讀出亂碼時改用 manga-ocr）交叉驗證只降 0.39 個百分點，沒到「兩半都變好、降超過約 0.5 個百分點才算有感」的判準；兩個模型都要裝、都要跑。mit48px 當副模型能降 0.76，但它是 GPL；RapidOCR 當副模型沒有兩半都變好的規則。
- **找字框去重有效**：找字定案的框有十來對大框包小框，同一段字被讀兩次。照規則去掉一邊後，排版字 PaddleOCR-VL 2.6% → 1.8%、manga-ocr 3.2% → 2.8%（套疊門檻放寬到 0.5 時 1.7%／2.7%），漏塊不變。
- **參考答案修正的影響**：結論在三套參考下都不變；只有「manga-ocr 對 RapidOCR（參考框上）」一格在 2 個百分點門檻邊上會翻（+1.84 → +2.04），這種格不當成結論依據。
- **速度與大小**（一頁約 10 塊字；模型已載入、暖機後，每頁 3 次取中位數，各設定輪流跑；量時顯示卡另被翻譯模型佔約 3 GB）：

| | 顯示卡／頁 | 只用 CPU／頁 | 下載 | 行程顯存 |
|---|---|---|---|---|
| manga-ocr | 0.39 秒 | 3.9 秒 | 0.46 GB | 約 2 GB |
| PaddleOCR-VL 1.5（bf16、整頁一批） | 1.5 秒（p90 頁 3.9 秒） | 17.8 秒（fp32 30.4 秒，只量 14 頁） | 1.93 GB | 約 4.6 GB |
| RapidOCR | 0.23 秒 | 0.81 秒 | 0.08 GB | — |
| mit48px | 2.6 秒 | 5.2 秒 | 約 0.2 GB | — |

  加上找字（顯示卡約 0.6 秒、CPU 約 4.5 秒）：有顯示卡時四個都在目標 10 秒內；只用 CPU 時 manga-ocr 約 8 秒（字多的頁超過 10 秒），PaddleOCR-VL 二十幾秒。冷啟動匯入 torch 14–51 秒、熱啟動 2–7 秒。

## 決定

- **RapidOCR、mit48px 不用。** mit48px 沒有明顯比較準，不用回頭談授權。
- **不混用。**
- **讀字前先對找字框去重**：小框面積 ≥ 50% 落在大框裡算套疊；大框裡最外層的小框有 ≥ 2 個 → 大框是把幾塊併在一起，拿掉大框；只有 1 個 → 小框只框到一部分，拿掉小框。比「拿掉分數低的」準（分數、類別、面積比都分不出該拿掉哪個）。
- **輸入用收緊後的找字框、不再留白**（見下面通用做法第 3 條）。
- **PaddleOCR-VL 為主，沒有顯示卡（或顯示卡記憶體不夠）的電腦改用 manga-ocr**：PaddleOCR-VL 框外字、橫書較好，多語加分；但只用 CPU 一頁要十幾到三十秒，超過 10 秒目標。讀字那一層保持可換（兩個模型吃同一份框、回同樣格式的字），之後可能改選。
- 選定設定（接進產品時照做）：
  - PaddleOCR-VL：1.5 版、transformers 原生類別（不用 `trust_remote_code`）、bf16、提示詞 `OCR:`、貪婪生成、最多 128 個記號、短邊不到 96 px 等比放大到 96、四周加 8 px 白邊（加在裁好的圖上，不是多裁原圖）、整頁的塊一批送；輸出的振假名要自己去掉，產品只留「括號讀音」那條規則：「漢字前面的平假名讀音」那條要查字典，字典套件只有原始碼包、元件裝不進去。少了它，產品的排版字錯字率是 3.0%（試驗 2.6%），和 manga-ocr 仍差不多。
  - PaddleOCR-VL 的影像處理器要用 torchvision 版：沒裝 torchvision 時 transformers 會不出聲地換成 PIL 版，讀出的字會變。載入後檢查是哪一版，不對就報錯。
  - manga-ocr：照官方套件的前後處理（束搜尋 4 條，不是貪婪）、整頁的塊一批送。權重是 `pytorch_model.bin`，載入要明確給 `use_safetensors=False` 與 `weights_only=True`；分詞器不用建，拿 `vocab.txt` 把編號轉回字就好。

## 通用做法（換模型、換一批頁也成立）

1. **橫排行模型（PP-OCR 類）讀直排字要先切欄、丟掉振假名欄，每欄逆時針轉 90 度再只跑辨識。** 轉成順時針會全錯。切欄、振假名的判斷錯了，模型讀得再準也會讀進振假名或刪掉正文。
2. **視覺語言模型（和 manga-ocr 這類生成式讀字模型）要把一頁的塊一批送。** 逐塊送 PaddleOCR-VL 一頁 5.1 秒、一批 1.5 秒。成批和逐塊會差幾塊字（bf16 數值差），讀出的字不保證逐塊相同。
3. **模型的前處理（留白、放大、切欄）要在實際上游給的框上調，不要在參考框上調。** 參考框貼字，找字框本來就有留白、還常帶到鄰欄。例：PaddleOCR-VL 在參考框上多裁 6 px 最好（排版字 2.20% → 1.77%），換成找字框反而是不留最好（2.63%，留 4／6 px 是 2.98／2.96%），多裁會把鄰欄的振假名框進來。
4. **找字框互相套疊（大框包小框）時，同一段字會被讀兩次，讀字前要先去重**，去重要寫成規則（見〈決定〉），不要靠分數。
5. **讀字的信心分數擋不乾淨非字框。** 模型對網點、眼睛、分格線也會硬讀出字（manga-ocr 從不輸出空字串，PaddleOCR-VL 會編句子），失控重複時信心反而高（例：PaddleOCR-VL 失控重複的塊信心 0.83–0.91，比對到真字的中位數 0.958 低不了多少）；擋非字框要靠分類，不單獨靠讀字的信心；信心只能和別的條件（字級、字數）一起用，而且兩個模型的尺度不同。
6. **比模型時，參考答案也要回原圖查**：模型讀得和參考不同的地方逐塊看原圖，參考也會錯；拿不準的修正另報一套數字（不套／只套確定的／全套），看結論在幾套下都成立才算數。算分工具本身的坑見 [scoring-tool-denominator-and-self-check](../pitfalls/scoring-tool-denominator-and-self-check.md)。

## 限制

- **橫書、框外字、手寫四個模型都差，而且樣本少**（橫書 13 群、手寫 15 群、框外 55 群），這幾類的排名不可靠。
- **三個模型的做法是在同一批頁上調的**：PaddleOCR-VL、RapidOCR、mit48px 的設定（提示詞、放大、留白、切欄、振假名規則）都是在新 46 頁的參考框上選的，數字偏樂觀（估約 0.3 個百分點）；manga-ocr 沒調。
- **速度只在一台電腦量**，而且量時顯示卡另被佔用；別台電腦、沒有顯示卡的一般電腦沒量。PaddleOCR-VL 只用 CPU 一頁十幾到三十秒。
- **授權**：manga-ocr 的訓練資料是 Manga109-s，允許把機器學習的結果用於商業，公開模型時要標明用了它；限學術的是另一個版本 Manga109，兩個名字不要混。模型卡寫 Apache-2.0。查到的事實與查法見 [manga-local-inpaint](manga-local-inpaint.md)〈模型授權分三層查〉。
- **mit48px 的試驗腳本在 repo 外**：呼叫模型的程式和 GPL 原始碼幾乎逐行對應，不符合「repo 不含 GPL 程式碼」，連同 clone 與權重放在 repo 外。
- **拆成兩三框的對話框先併再讀，對準度沒差**（差不到 0.1 個百分點）；併是為了翻譯與貼字。不用翻的字怎麼擋見 [manga-local-pipeline](manga-local-pipeline.md)。

## 什麼情況重新評估

- 使用者改選（只用 manga-ocr 或只用 PaddleOCR-VL），或沒有顯示卡的使用者變成主要對象（PaddleOCR-VL 在 CPU 上太慢）。
- Manga109-s 的條款改成不能用於發佈，或發現 manga-ocr 其實用了限學術的 Manga109 → manga-ocr 出局，改評估 PaddleOCR-VL 在 CPU 上的加速或別的模型。
- PaddleOCR-VL 出新版、或有新的本機日文漫畫讀字模型：用同一批框、同一套量法比，振假名漏入與失控重複要另外數。
- 樣本加大、框外字與橫書變成主要需求時，重比這幾類。

## 下次從哪接

- 試驗腳本在分支 `dispatch/p3-manga-local` 的 `yakuru/tools/manga-ocr-models/`（共用骨架、各模型辨識器、輸入框變體、分項算分、混用與去重、逐塊對照頁）；環境重建、各模型選定設定、量法、各試驗的完整數字寫在同資料夾的 README。這些是試驗腳本；產品的讀字程式在 `yakuru/render/mangalocal/ocr.py`，整條流程見 [manga-local-pipeline](manga-local-pipeline.md)。
- 總表一個指令重算：`node yakuru/tools/manga-ocr-models/summary.js --set <樣本根>\p33-root --out p33-summary`（寫 `out\p33-summary\summary.md`）。
- 樣本、參考答案、讀字結果、Python 環境與模型檔都在 repo 外 `C:\Work\SideProject\yakuru-image-samples\`（樣本根 `manga-local\`）；mit48px 的腳本在 `manga-local-models\p33-mit48px\run_mit48px.py`。
- 換模型時：寫一個辨識器類別接骨架，用同一份找字定案的框與參考框各跑一次，先去重，再用 `summary.js` 的算法比；前處理在找字框上調。
