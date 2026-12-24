---
type: Pitfall
title: 對沒有行程的背景對話傳話，回報成功其實沒送到
description: 閒置的背景對話行程會結束，用名稱傳話仍回 success，訊息卻排在離線的遠端登記；傳話前看有沒有 pid，沒有就用 --resume 喚醒並把話帶過去。
tags: [claude-code, dispatch, background-session, cross-session]
status: stable
sources:
  - 實測與背景對話調度的收尾紀錄（主資料夾 .claude/archive/dispatch-p5-p15/，不進 git）
---

# 對沒有行程的背景對話傳話，回報成功其實沒送到

在 Claude Code 2.1.358 觀察到；之後的版本行為可能不同，先照「怎麼判斷」確認。

## 症狀

用跨對話傳訊息工具（SendMessage）以名稱傳給一個背景對話，回報 `success: true`，但回報文字寫的是對方是「another machine, over Remote Control」的對話、「offline right now — delivery is queued until that machine reconnects」，有時還附一句「messaging a new session for the first time under a previously used name (was it restarted?)」。對方沒收到，調度會白等。

## 原因

背景對話（`claude --bg`）停下來等回覆、閒置一陣子後，行程會結束。`claude agents --json --all` 裡那一筆還在（state 是 blocked），但沒有 `pid`。這時同一個名稱只對得到遠端登記的那個離線對話，訊息就排在那裡。

## 怎麼判斷

- 傳話前先跑 `claude agents --json --all`，看那個對話有沒有 `pid`。有 pid 的即使是 idle 也收得到。
- 傳完要讀回報文字：出現 queued、offline、Remote Control 就是沒送到，不能當成已轉達。

## 怎麼做

沒有 pid 時，在它的 worktree 裡喚醒並把話一起帶過去：

```bash
(cd <worktree> && claude --bg --resume <完整對話編號> --disallowedTools AskUserQuestion -- "<訊息>")
```

喚醒後它會換一個新的對話編號：`claude agents` 會同時列出舊的一筆（blocked、沒 pid）和新的一筆，名稱也可能被改掉。所以：

- 之後傳話用它來訊的 `from` 位址，或新的名稱／編號。
- 調度紀錄改記新編號。
- 收尾時新舊兩個編號都要 `claude rm`。

兩個細節：

- `notify_when_idle` 只支援本機有行程的對話。對沒行程的會整則被拒絕、訊息不會送出，要重送。
- 先前排進離線對話的那一則之後可能晚到，所以重送的訊息裡註明「收到重複的就忽略」。

例：一個背景對話停下來等使用者約兩小時後，調度用名稱傳話，回報成功但對方沒動；查 `claude agents` 才發現它沒有 pid，用 `--resume` 喚醒後才收到。
