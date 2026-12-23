---
type: Pitfall
title: Windows 上不要用 taskkill /T 結束行程樹
description: taskkill /T 只憑父行程編號認後代，編號被重用時會結束無關行程；要用「先結束本體，再以父編號加建立時間核對後代」。
tags: [windows, process, child-process, node]
status: stable
sources:
  - plans/done/imt-lite-m1.md
---

# Windows 上不要用 taskkill /T 結束行程樹

## 規則

不用 `taskkill /T`：產品程式由測試 `code-rules.test.js` 負責，Claude 下的指令由 hook `guard-commands.js` 負責。原因如下。

`/T` 認後代的方式是「父行程編號等於某個編號」，不看建立時間。Windows 會重用行程編號，而行程結束後，它的子行程身上記的父編號不會更新。所以樹裡任何一個編號只要被重用過，系統裡碰巧記著同一個父編號的無關行程就會被當成後代一起結束。

## 為什麼自動測試測不出來

測試用的假替身是短命、單純的子行程，幾乎遇不到編號重用。要用真的目標程式連跑多次，看 `taskkill` 的結束碼與錯誤輸出，才看得出來；測試全過不能當成安全的依據。

例：對真的 `claude.exe` 連跑 4 次，有 1 次結束碼 128，錯誤輸出顯示它試圖結束樹外的行程。

## 改用的做法

1. 用啟動它的那個物件結束本體（Node 是 `child.kill()`）。執行環境握有行程的控制代碼，不會認錯對象。
2. 等本體的 `close` 事件。
3. 列出全部行程（`Get-CimInstance Win32_Process`，取編號、父編號、建立時間），只把「父編號等於本體編號，且建立時間落在本體啟動到被結束之間」的當成第一層後代；更深層的要求建立時間不早於它的父行程。
4. 逐一結束挑出來的後代，再確認它們消失。

實作在 `yakuru/claude.js` 的 `killTree` 與 `selectDescendants`。

## 這個做法的限制

- 「列出行程」到「結束它」之間仍有一小段空窗，編號在這段時間被重用的話還是會認錯。要完全消除得用 Windows 的 Job Object，那需要原生模組。
- 本體已經結束之後才做清理時，後代建立時間的上限要用「本體結束的時間」，不能用「現在」。否則本體的編號被重用後，新行程的子行程會落進時間窗，等於重現 `/T` 的問題。
