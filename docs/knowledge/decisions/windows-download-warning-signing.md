---
type: Decision
title: Windows 下載警告怎麼來、簽章怎麼選
description: 下載的程式跳「Windows 已保護您的電腦」，先看檔案有沒有「來自網路」的標記，再看信譽；沒簽章不能指望靠下載量不跳，簽章（含 EV）也要慢慢累積；目前建議先不簽、公開發佈後申請 SignPath，還沒定案。
tags: [windows, smartscreen, mark-of-the-web, code-signing, installer, release]
status: stable
sources:
  - 使用者實測：同一個 MAA.exe，有標記跳警告、沒標記不跳；自製測試程式（有標記）跳
  - 自製 zip 實測各種解壓方式會不會帶標記
  - https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/smartscreen-reputation
  - https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/code-signing-options
  - https://signpath.org/terms
---

# Windows 下載警告怎麼來、簽章怎麼選

## 問題

同樣是從網路下載、沒有簽章的程式，為什麼有的執行時跳「Windows 已保護您的電腦」（SmartScreen），有的不跳？Yakuru 的安裝檔能不能也不跳？

## 警告怎麼來

- **先看標記，再看信譽。** 檔案有「來自網路」的標記（`Zone.Identifier`，又稱 Mark of the Web）時，Windows 執行前才檢查；沒有標記就不檢查。內容完全相同的檔，有標記會跳、沒標記不跳。
- **標記會不會在，看檔案怎麼來的：**
  - 瀏覽器下載：有。
  - 檔案總管解壓有標記的 zip：帶到每個檔。
  - `Expand-Archive`、Windows 內建 `tar`、.NET 解壓：不帶。
  - 程式自己下載（例如內建更新）：沒有。

所以有內建更新的程式，更新後不會跳；從瀏覽器下載的安裝檔，第一次執行會跳。

## 比過的做法

- **不簽章、靠下載量：** 不能指望。微軟文件說沒簽章的檔可以靠雜湊累積信譽，但每出一版就從零開始；下載量上萬的程式，實測照樣跳。
- **簽章（OV、EV）：** 信譽能跨版本累積，但不會馬上不跳。EV 也一樣，不要為了這個警告多付錢。
- **微軟商店：** 從商店安裝不跳。
- **弄掉標記**（教人換解壓方式、解除封鎖、關掉檢查）：不用。那是繞過防護，檔案沒有變得更可信。

費用與申請資格會變，看官方頁：[微軟簽章選項](https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/code-signing-options)、[SignPath 條件](https://signpath.org/terms)。

## 目前建議（還沒定案）與限制

先不簽章，公開發佈後再申請 SignPath 的開源免費簽章（它要求先有公開發佈的版本）。在那之前，使用者第一次執行安裝檔會跳一次警告。

## 下次從哪接

有第一個公開發佈的版本後，照 SignPath 的條件頁逐項確認再申請；能不能通過，申請了才知道。
