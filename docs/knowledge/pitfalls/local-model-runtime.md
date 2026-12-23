---
type: Pitfall
title: 在使用者電腦跑 PyTorch／transformers 模型的執行環境坑：kernels 套件、有沒有顯示卡的判斷
description: transformers 5 載模型時預設會找 kernels 套件，沒裝就失敗，要先設 USE_HUB_KERNELS=NO；CUDA_VISIBLE_DEVICES 設成空字串時 torch.cuda.is_available() 仍可能回 True，要一併看 device_count()。
tags: [local-model, pytorch, transformers, cuda, gpu, environment, kernels]
status: stable
sources:
  - branch dispatch/p3-manga-local 5a888ee（漫畫本機翻譯接進產品時踩到）
---

# 在使用者電腦跑 PyTorch／transformers 模型的執行環境坑：kernels 套件、有沒有顯示卡的判斷

兩個坑的共同點：開發環境測不出來，因為開發環境剛好有那個套件、有那張顯示卡。要在「只裝鎖定檔裡的套件」的乾淨環境各跑一次有顯示卡與沒有顯示卡的情況。

## transformers 5 載模型會去找 kernels 套件

- **現象**：試驗環境載得起來，產品的環境載同一個模型卻失敗。
- **原因**：transformers 5 預設會用 `kernels` 套件提供的加速實作，而它不是必要相依，鎖定檔不會帶到。
- **做法**：匯入 transformers **之前**設環境變數 `USE_HUB_KERNELS=NO`；`from_pretrained` 也明確給 `use_kernels=False`。環境變數由啟動行程的那一方設，安裝時的自檢也要設同一組，否則自檢和實際執行的結果不同。

## 判斷有沒有顯示卡，不能只看 is_available()

- **現象**：想用 `CUDA_VISIBLE_DEVICES=""` 模擬沒有顯示卡的電腦，程式卻仍選顯示卡，接著在搬模型時出錯。
- **原因**：變數是空字串時，`torch.cuda.is_available()` 仍可能回 `True`，但 `torch.cuda.device_count()` 是 0。
- **做法**：兩個都要看——`is_available() and device_count() > 0` 才算有顯示卡。

顯示卡第一次執行特別慢是另一件事，見 [gpu-binary-first-run-compile-cache](gpu-binary-first-run-compile-cache.md)。
