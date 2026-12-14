---
type: Pitfall
title: Windows 的 autocrlf 會把腳本取出成 CRLF，讓位元組檢查與測試失敗
description: autocrlf 讓主資料夾與 worktree 把腳本和設定頁取出成 CRLF，「腳本不含 CR」與設定頁測試整批失敗，檔案還多出約 10 KB 吃掉大小預算；用 .gitattributes 固定 eol=lf，改完要重新取出並前後量 CR 數量。
tags: [git, windows, autocrlf, gitattributes, line-ending, worktree]
status: stable
sources:
  - .gitattributes
  - plans/done/imt-lite-selection-stream.md
---

# Windows 的 autocrlf 會把腳本取出成 CRLF，讓位元組檢查與測試失敗

## 規則

凡是測試或建置依賴「檔案內容的原始位元組」（有沒有 CR、檔案大小上限、內容雜湊），這些檔案在 `.gitattributes` 裡就要明確寫 `eol=lf`，不要靠每個人的 git 設定。Windows 上 `core.autocrlf=true` 是常見預設，會把文字檔取出成 CRLF。

## 症狀

- 「腳本不含 CR」這類靜態測試失敗。
- 設定頁的多語字串測試整批失敗（提示詞與設定頁的測試、雜湊都以 LF 為準），而且和當次改動完全無關，容易誤判成改壞了。
- 同一支腳本取出成 CRLF 後多出約 10 KB。腳本有載入器的大小預算時，這個差距足以吃掉剩餘空間，讓本來合格的大小檢查不過。
- 主資料夾與 worktree 都會中，worktree 還可能整批檔案只有換行差異而出現在變更清單。

## 做法

1. `.gitattributes` 把文字檔固定成 LF（`* text=auto eol=lf`），腳本另外寫一行 `eol=lf`；只有 cmd 批次檔要例外固定成 CRLF，因為 cmd 用 LF 的批次檔找標籤會出錯。
2. 改了 `.gitattributes` 之後，既有工作目錄裡的檔案不會自己改回來，要重新取出。重新取出會覆蓋檔案，所以先確認這個檔案沒有未提交的修改。
3. 重新取出前後各量一次 CR 的個數，確認從非零變成零。
4. 在還沒加 `.gitattributes` 的分支上跑測試，只能暫時轉成 LF 再跑、跑完還原，不要把轉換後的檔案當成改動提交。
