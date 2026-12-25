---
type: Guide
title: 出新版安裝檔的流程：升版、打包、驗收、推主線
description: 在整合用的 worktree 升版、跑測試、用 make-release 打出 zip 與 setup.exe 並拆包核對，交使用者安裝、在設定頁截圖驗收，通過且使用者同意才推主線。
tags: [release, installer, versioning, make-release, inno-setup, worktree, acceptance]
status: stable
sources:
  - .claude/state/handoff-home.md 的發版流程段（不進 git）
  - yakuru/tools/make-release.js 的白名單與檢查、plans/imt-lite-dist-stage3.md 的 3b 段
  - plans/done/yakuru-rename.md 的 setup.exe 段
  - 分支 dispatch/merge-0.16.30
---

# 出新版安裝檔的流程

順序固定是「升版 → 打包 → 使用者安裝驗收 → 才推主線」：主線上的版本號要對應到一個真的裝過、看過的安裝檔。

## 1. 核對要併的分支

- 每條都要含最新主線、工作區乾淨、提交訊息沒有署名行。
- 改 hook、知識頁、設定這類的分支，先向原始來源核對使用者同意過；別的對話轉述的不算。

## 2. 開整合用的 worktree

- 主資料夾只做 `git pull --ff-only`，其他 git 寫入都在 worktree 裡做。
- 從 `origin/main` 開 `.claude/worktrees/merge-<名稱>`（分支 `dispatch/merge-<名稱>`），把要出的改動放進來。

## 3. 升版

程式版本與腳本版本各自獨立（`release.json` 的 `version` 與 `scriptVersion`），只升有改的那個。

- **程式版本**：`yakuru/package.json` 的 `version`，每次發佈都遞增。手改，不用 `npm version`。
- **腳本版本**：只有 `yakuru/userscript/translate.user.js` 有改才升。標頭的 `// @version` 與程式裡的 `const VERSION` 要一樣（打包會檢查）。
- **升腳本版本時，測試也要跟著改**，漏改整組會失敗：
  - 用舊版本字串搜 `yakuru/test`，命中的全部改成新版本。
  - 「覆蓋版」的假版本（目前版本加一、加二）一起往上推，保持比目前版本高。
  - `userscript-static` 另外檢查「上一版的字串不殘留」，那一行的上一版也要換。
- **腳本的最低版本不跟著升**：`yakuru/server.js` 的 `MIN_SCRIPT_VERSION` 是「比它舊的腳本，伺服器不再接受翻譯請求」。只有腳本與伺服器之間的請求格式改得不相容時才調高；每次跟著調，還開著舊分頁的使用者就全部被擋下。
- 升版單獨提交：打包要求工作區乾淨。

## 4. 測試、打包

1. 在 `yakuru` 資料夾先跑和發版直接相關的測試：`userscript-*`、`make-release`、`settings-i18n`、`script-version-http`、`tray-update`、`update-check`。
2. 在 worktree 的 `yakuru` 資料夾打包：`node tools/make-release.js --setup --out <主資料夾>\dist`。產出 `yakuru-<版本>.zip`、`yakuru-setup-<版本>.exe`、`SHA256SUMS.txt`。
   - 輸出放主資料夾的 `dist`：預設的 `dist` 在 worktree 裡，worktree 刪掉安裝檔就跟著沒了。
   - `--setup` 要 Inno Setup 7 的 `ISCC.exe`，找不到時打包前就報錯。新電腦先裝：`winget install JRSoftware.InnoSetup.7`（只裝給目前使用者時在 `%LOCALAPPDATA%\Programs\Inno Setup 7`，make-release 會找這裡）。
   - 報 `EndUpdateResource` 或結束代碼 110，多半是防毒軟體卡住檔案，重跑即可。
   - 要改 `make-release.js` 時：它先寫成暫時檔名，檢查過才改成正式檔名，而兩個工具都會看或改副檔名。Windows 的 tar 用 `-a` 是照副檔名選格式，暫時檔名結尾是 `.tmp` 就會不出聲地寫成 tar 格式，所以要明確寫 `--format zip`；ISCC 的 `/F` 會自己補 `.exe`，給它的檔名不要帶。

## 5. 拆包核對

make-release 自己會解壓檢查；這一步是再對一次要交出去的檔。

- 用 `C:\Windows\System32\tar.exe` 解 zip（Git 附的 tar 不處理 zip）。
- `release.json` 的 `version`、`scriptVersion` 是這次要出的版本；`files` 的筆數加上 `release.json` 自己，等於解出來的檔數。
- zip 與 setup.exe 的 SHA256 對 `SHA256SUMS.txt`，再另存一份 `SHA256SUMS-<版本>.txt`（下次打包會覆蓋 `SHA256SUMS.txt`）。

## 6. 整套測試

在 `yakuru` 資料夾跑 `node --test test/*.test.js`（不用裝套件）。

- **偶發失敗**：少數測試靠時序，整套一起跑偶爾失敗、單檔重跑會過（例如 `manga-local-host` 的 hello 逾時）。單檔重跑也失敗才算真的失敗。
- **換電腦後成批失敗先看環境**：有些測試會用那台電腦已安裝的 Yakuru 的 Python 環境；同一組成批失敗時，先看那台是不是少裝了元件，再判斷是不是程式壞了。

## 7. 交使用者安裝、驗收、推主線

1. 把安裝檔檔名給使用者，由使用者自己安裝。
   - 已經裝過時直接執行新安裝檔就是更新，不用先移除：安裝檔把新版交給右下角的 Yakuru 圖示換版，完成或失敗都會在右下角通知。
   - 例外：裝著的那一版太舊、不支援這種更新時（它的 `release.json` 沒有 `updater`），安裝檔不會放新版，要先移除再裝。
   - 本機打包的檔沒有「來自網路」的標記，不會跳 Windows 警告；從網路下載的才會，見 [Windows 下載警告](/decisions/windows-download-warning-signing.md)。
2. 換版完成後，在使用者的瀏覽器開**正式埠**的設定頁截圖驗收：版本號、這一版改到的畫面。驗收中開過別的埠，最後要再開一次正式埠（見 [腳本會連最後開的設定頁](/pitfalls/userscript-pairs-with-last-opened-settings-page.md)）。
3. 驗收通過、而且使用者同意，才把整合分支推上主線，主資料夾再 `git pull --ff-only`。

## 8. 收尾

- 更新總表（`.claude/overview.md`）頁首的現況，`.claude/ledger-stats.md` 記一行（兩者都不進 git）。
- 刪整合用的 worktree 與分支。
- 打 tag、開 GitHub Release 要使用者另外同意。
