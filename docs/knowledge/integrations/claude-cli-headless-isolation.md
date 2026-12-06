---
type: Guide
title: 由程式呼叫 claude -p 要帶整組隔離旗標並自檢
description: 不隔離的話，使用者平常的 Claude Code 設定（略過權限確認、全部工具、外掛）會被帶進程式啟動的 claude；要整組旗標一起用，並在啟動時驗證工具清單是空的。
tags: [claude-cli, headless, isolation, security, windows]
status: stable
sources:
  - plans/imt-lite-m1.md
---

# 由程式呼叫 claude -p 要帶整組隔離旗標並自檢

## 規則

凡是由程式啟動 `claude -p` 來處理外部內容（網頁文字、字幕、圖片），都要帶一整組隔離旗標，並在服務啟動時自檢一次；自檢不通過就不要呼叫。

不隔離的後果：使用者在這台電腦上平常的 Claude Code 設定會原樣帶進去，包括「略過權限確認」、全部工具、MCP 伺服器與外掛。等於讓一個有完整權限的 Claude 去讀不可信的內容。

## 旗標要當成一整組

`--setting-sources "" --safe-mode --strict-mcp-config --tools "" --permission-mode dontAsk --no-session-persistence --system-prompt <自己的系統提示>`

- 少了 `--setting-sources ""`（空字串）：權限模式仍是「略過確認」，外掛仍會載入。這個用法 `claude --help` 沒有寫明，卻是關鍵。
- `--safe-mode` 單獨用，達不到說明裡寫的「停用外掛與輸出風格」。
- `--permission-mode dontAsk` 蓋得過使用者預設的略過確認，但**擋不住唯讀指令**。所以它只是第二層，真正的防線是「工具清單與 MCP 清單都是空的」。
- `--no-session-persistence`：不帶的話，每次呼叫都會在使用者的對話紀錄資料夾留下一個檔。
- `--bare` 不能用：它只吃 API key，不讀訂閱登入。

旗標集中寫成一個常數，不提供由設定追加旗標的途徑（`imt-lite/claude.js` 的 `ISOLATION_FLAGS`）。

## 啟動自檢

用同一組旗標，把輸出改成 `--output-format stream-json --verbose` 啟動一次，讀到第一筆 `{"type":"system","subtype":"init"}` 就結束它（模型還沒回話，不花額度）。三件事同時成立才算通過：`tools` 是空陣列、`mcp_servers` 是空陣列、`permissionMode` 不是 `bypassPermissions`。

這些旗標的行為只在特定版本的 CLI 上實測過，升級後可能改變，所以偵測到 CLI 版本字串變了要重新自檢。排隊中的工作在真正啟動前也要再確認一次自檢結果。

## 在 Windows 上啟動

- 直接啟動原生的 `claude.exe`（npm 的 `claude`、`claude.cmd`、`claude.ps1` 都只是轉呼叫它的包裝檔）。`spawn('claude')` 會找不到，`spawn('claude.cmd')` 會被拒絕，`shell: true` 跑得起來但引數不會跳脫。
- 提示詞從 stdin 送，不放在命令列引數。
- 結束它的方式見 [Windows 上不要用 taskkill /T 結束行程樹](/pitfalls/windows-taskkill-tree.md)。
