---
type: Pitfall
title: Windows 上接回 PowerShell、cmd 的輸出，中文會因字碼頁變亂碼
description: Windows PowerShell 5.1 與 cmd 的輸出被別的程式接走時，照主控台當時的字碼頁編碼，不一定是 UTF-8；從輸出端固定成 UTF-8，改不了就用 GetOEMCP() 的字碼頁解碼，測試只印 True／False，驗收切 950、932、437。
tags: [windows, powershell, cmd, encoding, codepage, utf-8, child-process, testing]
status: stable
sources:
  - yakuru/claude.js（列行程的 PowerShell 指令）
  - yakuru/tray/ImtTray.cs（接收端解碼）
  - yakuru/test/install-cmd.test.js、tray-update.test.js、tray.test.js
  - 依現有程式與註解整理，沒有另外實跑各字碼頁
---

# Windows 上接回 PowerShell、cmd 的輸出，中文會因字碼頁變亂碼

## 規則

1. **不要假設子行程的輸出是 UTF-8。** Windows PowerShell 5.1 與 cmd 的輸出被導向（被別的程式接走）時，照主控台當時的字碼頁編碼；繁中、日文、英文系統各不相同。
2. **做得到就從輸出端固定成 UTF-8**：
   - PowerShell：腳本第一行寫 `[Console]::OutputEncoding = [Text.Encoding]::UTF8`。
   - cmd：印中文前 `chcp 65001`，印完換回原本的字碼頁，不然會影響使用者同一個視窗之後的指令。
3. **不能改輸出端時，接收端用系統實際的 OEM 字碼頁解碼**：呼叫 `GetOEMCP()`。不要用 .NET `CultureInfo` 的 `OEMCodePage`，它只是該語系名義上的值；系統開了「Unicode UTF-8 全球語言支援」時兩者不同。
4. **測試盡量不要把中文帶出來**：在 PowerShell 裡比對完，只印 True／False；一定要帶回時，寫成 UTF-8 檔再讀。

## 怎麼驗

先用 `chcp` 把主控台分別切到 950（繁中）、932（日文）、437（英文）再跑，三種都要得到正確的中文。只在自己的電腦跑過不算。
