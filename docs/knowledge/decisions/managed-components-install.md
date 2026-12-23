---
type: Decision
title: 替使用者裝 Python、Node、模型：只用官方免安裝包、不碰系統
description: 元件一律用官方免安裝壓縮包安裝到自己的資料夾（不寫登錄、不加 PATH），pip 要加 --no-cache-dir，暫存與備份用專用名稱，暖機放在提交之後，非官方來源要先問使用者並標明；清單改版後，已經裝好的不會自動更新。
tags: [distribution, components, python, node, pip, installer]
status: stable
sources:
  - plans/done/imt-lite-dist-stage2.md
  - 真機實測：pip 不加 --no-cache-dir 會在 %LOCALAPPDATA%\pip\Cache 留下 1.48 GB
  - branch dispatch/p3-manga-local 97e0bd1（清單拿掉一個檔，已裝好的仍是「已安裝」、舊檔留著）
---

# 替使用者裝 Python、Node、模型：只用官方免安裝包、不碰系統

## 決定

沒有 Python、Node 或模型時，產品替使用者下載安裝，但只用官方的免安裝壓縮包，解到自己管理的資料夾，不改使用者的系統。

- **Python**：用官方 NuGet 套件（`python.3.13.17.nupkg`，zip 格式，含 pip 與 venv），只把 `tools\` 的內容解到 `python\` 再建 venv。不寫登錄、不加 PATH、不出現在「已安裝的應用程式」、不會動到使用者自己的 Python；移除就是刪資料夾。
- **Node**：從 nodejs.org 下載免安裝版，核對寫死在安裝腳本裡的雜湊才使用；電腦上已有夠新的 Node 就不下載。

## 為什麼不用官方安裝程式

原本的做法是靜默執行官方安裝程式。它會在「已安裝的應用程式」留一筆、寫使用者層級登錄，移除要靠同一支安裝程式的 `/uninstall`，安裝程式遺失時移除就失敗。免安裝包沒有這些副作用。

## 操作上定下的規則

- **pip 的 `--no-cache-dir`**（由測試 `components.test.js` 負責）：不加會在使用者的 `%LOCALAPPDATA%\pip\Cache` 留下 1.48 GB。
- **暫存與備份用專用名稱**（`.imt-new-<tag>`、`.imt-old-<tag>`），引擎只動紀錄裡記下的檔與資料夾；既有資料夾沒有紀錄、又不是空的，一律拒絕安裝（`TARGET_EXISTS`），不覆蓋。
- **暖機放在提交之後**（原因與做法見 [gpu-binary-first-run-compile-cache](../pitfalls/gpu-binary-first-run-compile-cache.md)）。
- **下載只走清單裡的網址**，限 https，轉址後的主機也要在寫死的允許清單內；雜湊或大小不符就丟掉。
- **來源不是官方的元件（例如只有第三方轉檔的模型）要先問使用者**，同意後才做，並在設定頁的確認列標明來源與授權。
- **清單改版不會更新已經裝好的元件**：「已安裝」看的是安裝當時的紀錄、檔案在不在與大小、能不能執行，不會和現在的清單比版本或雜湊。改清單前先分清楚是哪一種：
  - 拿掉一個檔：照樣顯示已安裝，舊檔留在使用者的電腦上。
  - 同名的檔換了內容，或套件換了版本：照樣顯示已安裝，用的卻是舊的，畫面看不出來。
  - 模型多了一個必要檔（`component-paths.js` 的必要檔清單也加了）：會顯示檔案不完整，要重新安裝。

  所以發佈前要用「舊元件＋新程式」實際跑一次。不能共用舊檔時，要讓使用者知道得移除再安裝，或讓程式自己認得出舊版。
