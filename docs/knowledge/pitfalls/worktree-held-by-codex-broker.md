---
type: Pitfall
title: 收 worktree 時資料夾刪不掉：Codex 外掛的常駐行程把它當工作目錄
description: worktree 登記移除了、資料夾卻刪不掉，是有行程把它當工作目錄：還在跑的背景對話，或 Codex 外掛留下的 app-server-broker 常駐行程。
tags: [windows, worktree, process, codex, cleanup]
status: stable
sources:
  - 實測與背景對話調度的收尾紀錄（主資料夾 .claude/archive/dispatch-p5-p15/，不進 git）
---

# 收 worktree 時資料夾刪不掉：Codex 外掛的常駐行程把它當工作目錄

## 症狀

`git worktree remove <路徑>` 回 `Permission denied`，之後 `rmdir` 回 `Device or resource busy`。worktree 的登記已經移除（`git worktree list` 看不到），但資料夾還在、是空的、刪不掉。

## 原因

Windows 不讓刪正被某個行程當成工作目錄的資料夾。會佔住的有兩種：

1. 還在跑的 Claude 背景對話本身。
2. 那個 worktree 裡的對話用過 Codex 外掛（送審或救援）時，外掛開的常駐 node 行程 `app-server-broker.mjs serve --endpoint pipe:… --cwd <worktree 路徑>`。它底下還帶一串 `bash -c "codex app-server"` → `sh` → `node …/codex.js` → `codex.exe`。對話被 `claude stop`、`claude rm` 之後，這串行程還會留著。

## 怎麼找

列出全部行程的命令列，找含 `app-server-broker` 而且 `--cwd` 指到那個資料夾的。用命令列認，不要猜 PID。

```powershell
Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -match 'app-server-broker' } | Select-Object ProcessId, CreationDate, CommandLine
```

## 怎麼處理

1. 先停掉那個資料夾裡的背景對話。
2. 還刪不掉，再找 Codex 的常駐行程。它是 node 行程，照專案規則要先把 PID、開始時間、命令列列給使用者確認。
3. 同意後、動手前，再核對一次同一個 PID 的命令列與開始時間（PID 會被重用）。
4. 只結束 broker 本體（`Stop-Process -Id <PID>`），不要用 `taskkill /T`（見 [windows-taskkill-tree](/pitfalls/windows-taskkill-tree.md)）。
5. broker 結束後，底下的 codex 子行程幾秒內會自己結束。確認都不在了、資料夾是空的，再 `rmdir`。

## 順序

收 worktree 前先查有沒有這種行程、先處理，再 `git worktree remove`，就不會留下空資料夾。

例：一次收 9 個 worktree，有 4 個留下刪不掉的空資料夾；其中 1 個停掉背景對話就能刪，另外 3 個各有一個 broker 行程佔著，結束 broker 後 4 秒內子行程全部消失，資料夾才刪得掉。
