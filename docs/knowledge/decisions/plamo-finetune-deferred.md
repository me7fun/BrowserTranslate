---
type: Decision
title: 訓練（微調）本機翻譯模型 PLaMo 先不做，以及重啟前要知道的事
description: 對本機翻譯模型 PLaMo 做「評分、再訓練」先擱著，因為它出廠就是翻譯專用、再教的進步有限，標記放錯位置改從送法下手；附授權、模型、工具、顯示卡、教材來源限制與現成替代，下次從「訓幾步、合併、轉 GGUF、伺服器載得起來」的小實驗接。
tags: [plamo, fine-tuning, lora, license, local-model, training-data]
status: stable
sources:
  - 讀官方文件與模型頁面查得（PLaMo Community License、模型卡、llama.cpp、Unsloth 文件、Anthropic 條款），沒有實測
---

# 訓練（微調）本機翻譯模型 PLaMo 先不做，以及重啟前要知道的事

## 問題

有人用「忠實、語域、口吻、流暢、連貫」的評分表，先翻、評分、再拿結果訓練模型，讓分數變高。要不要對本機翻譯模型（PLaMo）做同樣的事。

## 結論

先不訓練，擱著。

- 那個做法是拿一般模型去教翻譯；PLaMo 出廠就是翻譯專用、原廠訓練過，再教能進步的空間有限。
- 實際遇到的問題是「標記放錯位置」，這是送法的問題，改從送法下手（長段落切成小段）比訓練便宜。
- 要不要換成更大的 8B 模型是另一件事，不靠訓練。

## 重啟前要先知道的事

以下都是讀官方文件查的，沒有實測。

**授權（PLaMo Community License，讀模型庫內附的 `LICENSE/en`）**

- 沒有禁止微調。
- 個人、學術使用免登記。
- 提供給別人時（條文明寫包含隨產品附帶、提供下載、經 API 給人用），要附授權書，並在網站、介面或產品文件標示「Built with PLaMo」。
- 名稱要含「PLaMo」的，是用它做出來的 AI 模型，不是產品名稱。
- 給終端使用者的簡化條款，不適用於「可由 API 或其他程式任意呼叫」或「產品原始碼公開」的情況。
- 商用要先向 PFN 登記，且營收不超過 10 億日圓。
- 微調出來的 LoRA 權重算不算衍生模型，條文沒有明講。

**模型**

- `pfnet/plamo-3-translate-2b` 有 safetensors、不用申請權限就能下載。
- 架構是 `Plamo3ForCausalLM`（滑動視窗加全注意力），要開 `trust_remote_code`；實際約 2.9B 參數，原始權重約 5.8 GB；提示格式是 PFML3。
- 沒找到任何人公開 plamo-3-translate 的 LoRA 成果。

**工具**

- llama.cpp 支援把 PLaMo 3 轉成 GGUF。
- LoRA 轉 GGUF 沒人實測過；norm 權重有偏移處理，不要動 embed_tokens 和 lm_head。
- PEFT、Unsloth 都沒有 PLaMo 3 的文件。

**顯示卡（12 GB；依 Unsloth 的通用對照表，不是 PLaMo 實測）**

- 3B 級：QLoRA 約 3.5 GB、LoRA 約 8 GB。
- 8B 級：只能 QLoRA，約 6 GB。

**教材來源**

- Anthropic 的 Consumer Terms 第 3 節、Commercial Terms D.4 禁止用該服務「開發與其競爭的產品或服務，包含訓練 AI 模型」，沒有個人自用的例外。
- 所以不用 Claude 產出的譯文當教材；用公開網頁加上通過檢查的本機譯文。

**現成替代（不訓練也能換）**

- TranslateGemma 4B／12B（Gemma 條款；社群 GGUF 4B Q4 約 2.5 GB、12B 約 7.3 GB）。
- Hunyuan-MT-7B。
- HY-MT1.5-1.8B（列有 zh-Hant、ja；授權沒查到、沒有官方 GGUF）。

## 下次從哪接

沒有任何程式或分支留下。要重啟時，第一步先做小實驗，驗證整條工具鏈走得通，再談資料與評分：訓幾步 → 合併 → 轉 GGUF → llama-server 載得起來。這一步過不了（尤其 LoRA 合併與轉檔），後面都不必做；過了才收教材、定評分表。同時先重讀授權與教材來源兩段，確認條款沒變。
