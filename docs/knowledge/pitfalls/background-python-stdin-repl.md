---
type: Pitfall
title: 背景執行的指令不要用 heredoc 把程式餵給 python：寫壞會卡在互動模式、輸出檔無限長大
description: 在 Windows 的 Git Bash 裡，heredoc 寫壞或指令串多出一個空的 python - 時，Python 會進入互動模式；背景執行沒有主控台，互動模式每次讀輸入都報錯又重試，永遠不結束、輸出檔每小時長約 5 GB、還佔一個 CPU 核心。程式先寫成檔再執行，派工指令裡明寫。
tags: [windows, git-bash, python, background-task, agent, heredoc, repl, stdin]
status: stable
sources:
  - branch dispatch/p3-manga-local（讀字模型試驗期間背景 agent 的指令，實測）
---

# 背景執行的指令不要用 heredoc 把程式餵給 python：寫壞會卡在互動模式

適用情況：背景執行、或由 agent 自動執行的指令要跑一段 Python（或其他直譯器）的程式。

## 規則

1. **要跑的程式先寫成檔，再用 `python <檔>` 執行。** 不要用 heredoc 從標準輸入餵給直譯器（`python - <<EOF … EOF`）。
2. **不要執行不帶腳本、不帶 `-c` 的直譯器**（單獨一個 `python` 或 `python -`）。一行就能寫完的可以用 `python -c "…"`，它跑完就結束、不進互動模式。
3. **派工給 agent 的指令裡明寫這一條。** agent 很常為了「跑一小段檢查」順手寫 heredoc，它自己不會想到背景沒有主控台。

## 現象

在 Windows 的 Git Bash 裡，下面這類寫法一旦寫壞，Python 會進入互動模式：

- heredoc 的結尾標記沒對上（縮排、多了字），內容沒有被當成標準輸入送進去。
- 指令串尾端多出一個空的 `python -`（例如上一段已經跑完，後面還接了一個沒有 heredoc 的）。
- `python3 - file <<EOF 2>/dev/null || …` 這類把轉向、錯誤處理和 heredoc 混在一起的組合。

前景執行時只是停在 `>>>` 等輸入，看得出來；**背景執行沒有主控台**，互動模式（Python 3.13 起的 `_pyrepl`）每次讀輸入都拋出 `OSError: [WinError 123]`（出自 `_pyrepl\windows_console.py`），印完錯誤又重試，永遠不結束：

- 輸出檔約每小時長 5 GB。
- 一個 CPU 核心被佔滿，同時在量的速度會被拖慢、量到的數字不能用。

## 怎麼發現

- 背景工作一直不結束，該早就跑完了。
- 背景工作的輸出檔異常長大，內容是同一段 `WinError 123` 的錯誤一直重複。
- 工作管理員裡有一個 `python.exe -`（命令列只有一個 `-`）佔滿一個核心。

## 怎麼收拾

1. **只停自己啟動的那個背景工作**（用啟動它的工具停，例如 agent 的背景工作就用停背景工作的指令）。不要依名稱或編號去殺不確定是誰的 `python.exe`——同一台機器上可能有別人正在跑的服務或試驗。Windows 上結束行程樹的坑見 [windows-taskkill-tree](windows-taskkill-tree.md)。
2. 刪掉那個輸出檔，確認磁碟空間回來。
3. 那段時間量到的速度作廢重量。

## 為什麼值得記

很容易重複踩：同一份工作裡三個不同的 agent 各踩過一次，每次都是寫一小段檢查程式順手用了 heredoc。任何用背景 agent 跑 Python 的工作都會遇到，而且出事時沒有任何錯誤回到呼叫端，只會「一直跑不完」。
