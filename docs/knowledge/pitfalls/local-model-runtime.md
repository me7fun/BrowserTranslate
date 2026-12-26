---
type: Pitfall
title: 在使用者電腦跑本機模型的執行環境坑：kernels 套件、有沒有顯示卡、還剩多少顯示記憶體、輸出沒讀掉
description: transformers 5.27.1 把 kernels 列為必要相依，載模型時預設會用它連網抓加速程式，要先設 USE_HUB_KERNELS=NO；CUDA_VISIBLE_DEVICES 設成空字串時 torch.cuda.is_available() 仍可能回 True，要一併看 device_count()；Windows 上別的程式佔著顯示記憶體時，mem_get_info 回報的剩餘量不準；常駐模型程式的輸出沒人讀，管線塞滿就卡住。
tags: [local-model, pytorch, transformers, cuda, gpu, environment, kernels, vram, nvml, mem-get-info, llama-server, stdio]
status: stable
sources:
  - branch dispatch/p3-manga-local 5a888ee（漫畫本機翻譯接進產品時踩到）
  - branch dispatch/p3-10-webtoon-join（d9c4741 改問 NVML、29e0a15 拿掉那段）
  - 實測：先把 12 GB 顯示卡佔到剩 2.0、1.4、1.0 GB 再啟動漫畫翻譯，每級一次
  - transformers 5.27.1 的 METADATA（Requires-Dist）與 modeling_utils.py、integrations/hub_kernels.py（讀已安裝的套件）
  - yakuru/components.js 的舊註解（2b20fcd；llama-server 的輸出要讀掉）
---

# 在使用者電腦跑本機模型的執行環境坑：kernels 套件、有沒有顯示卡、還剩多少顯示記憶體、輸出沒讀掉

前兩個坑的共同點：開發環境不容易測出來，因為開發環境通常套件齊全、連得到網路，也有顯示卡。要在「只裝鎖定檔裡的套件、不連網」的乾淨環境各跑一次有顯示卡與沒有顯示卡的情況。

顯示卡第一次執行特別慢是另一件事，見 [gpu-binary-first-run-compile-cache](gpu-binary-first-run-compile-cache.md)。

## transformers 5 載模型會用 kernels 套件連網抓加速程式

- **原因**：transformers 5.27.1 把 `kernels` 列為必要相依，正常安裝一定會有；載模型時預設就啟用它，到 Hugging Face 抓加速程式。產品的模型只讀本機檔，不該連網。
- **關掉不等於可以不裝**：鎖定檔照樣要列 `kernels`，少了它相依就不完整。沒關掉又沒裝（例如用 `--no-deps` 照漏列的鎖定檔安裝），`from_pretrained` 會報「Kernels are not available」（讀原始碼得知，沒有實跑）。
- **做法**：匯入 transformers **之前**設環境變數 `USE_HUB_KERNELS=NO`；`from_pretrained` 也明確給 `use_kernels=False`。環境變數由啟動行程的那一方設，安裝時的自檢也要設同一組，否則自檢和實際執行的結果不同。

## 判斷有沒有顯示卡，不能只看 is_available()

- **現象**：想用 `CUDA_VISIBLE_DEVICES=""` 模擬沒有顯示卡的電腦，程式卻仍選顯示卡，接著在搬模型時出錯。
- **原因**：變數是空字串時，`torch.cuda.is_available()` 仍可能回 `True`，但 `torch.cuda.device_count()` 是 0。
- **做法**：兩個都要看——`is_available() and device_count() > 0` 才算有顯示卡。

## 顯示卡還剩多少記憶體，torch 說的不一定準

- **現象**：Windows 上別的程式佔著顯示記憶體時，`torch.cuda.mem_get_info()` 回報的剩餘量遠多於實際（例：整張卡只剩 0.8 GB 仍回 7.9 GB）。
- **做法**：要看整張卡真正剩多少，問顯示卡驅動附的 NVML。
- **也不能靠爆掉才發現**：配置超過也不一定報錯，可能改吃主記憶體、變得很慢。
- **「不夠」多半是變慢，等不到出錯**：Windows 會把別的程式閒著的顯示記憶體擠到主記憶體，讓給正在用的程式。所以看到的常是變慢，或啟動時選了小一級的模型。被擠掉的程式下一次用可能會慢（這點沒量）。
- **要測「顯示記憶體被佔住」，佔用的行程要一直讀寫**：只佔著不動的會被擠走，佔不滿，容易誤以為佔滿也沒事。例：12 GB 的卡，一支佔著不動的行程最多佔到剩 1.4 GB；換成兩支、每 0.2 秒寫一次，才佔到剩 1.0 GB。每個等級只跑過一次，又同時改了支數與讀寫，分不出是哪一件的作用。
- **降級之後（讀程式的結論，沒實測）**：顯示記憶體空出來，讀字模型也不會自動升回去，要等閒置結束或重開；降級時的譯文快取鍵含讀字模型，升回去後不會拿到降級的結果。
- **現況**：啟動時決定用不用 PaddleOCR-VL 仍是問 torch。

## 常駐的模型程式，輸出要一直讀掉

- **會怎樣**：llama-server 這類程式開著一陣子後會停住不回應，沒有錯誤、行程也還在（照管線的行為推得，沒有重現過）。
- **原因**：啟動時把標準輸出、標準錯誤接成管線，卻沒有人讀。這類程式的紀錄很多，管線的緩衝區塞滿後，它就卡在寫紀錄那一步。
- **做法**：不需要紀錄也要接一個讀掉就丟的處理。程式裡看起來什麼都不做的 `child.stderr.on('data', () => { })` 就是為了這件事，不要當成多餘的刪掉；測試用的假程式印的紀錄很少，刪了不一定測得出來。
