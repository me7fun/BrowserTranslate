# 把協作規則做成自動檢查（C1～C8）

計畫由 Claude 撰寫。使用者已同意 C1～C8 全做，C2 只擋背景執行。只影響開發，不改產品行為、不改版本號。

## 既有知識

通讀過知識庫：相關的是 windows-taskkill-tree、background-python-stdin-repl、userscript-requests-to-local-server-serialized、managed-components-install、windows-git-crlf-breaks-byte-checks。規則內容沿用；也用 PreToolUse、taskkill、GM_xmlhttpRequest、no-cache-dir 搜過 plans/ 與 plans/done/：舊計畫只有各規則當初的由來（例：plans/imt-lite-speed.md 的並行送法），沒有試過用 hook 擋。

## 目標

原本只寫成文字的規則，違反時由測試或 hook 擋下，訊息寫出原因與正確做法。

## 涉及檔案

- 新增 `.claude/hooks/guard-commands.js`：執行指令前的 hook（PreToolUse，matcher `Bash|PowerShell`），只用 Node 內建模組。判斷寫成純函式匯出，讀 stdin 與查行程放外層。
- `.claude/settings.json`：登記上面的 hook（用 `$CLAUDE_PROJECT_DIR` 找檔）；加署名設定。
- 新增 `yakuru/test/guard-commands.test.js`、`yakuru/test/code-rules.test.js`；`yakuru/test/components.test.js` 只補一段失敗訊息。

## 步驟

1. **C1（測試）**：掃 `yakuru/` 的 js、ps1、cs（不含 test、註解），呼叫 taskkill 又帶 `/T` 就失敗。訊息：「不要用 taskkill /T：它只看父行程編號，編號被重用時會結束無關行程。改用 yakuru/claude.js 的 killTree（docs/knowledge/pitfalls/windows-taskkill-tree.md）。」
2. **C3（測試）**：`yakuru/userscript/translate.user.js` 裡直接呼叫 `GM_xmlhttpRequest(` 只准出現在載入器查新版那一處（用所在函式認，不用行號）。訊息：「送往本機伺服器請用 makeParallelXhr(GM_xmlhttpRequest)：直接呼叫會被 Tampermonkey 排成一筆一筆。」
3. **C4（既有測試）**：pip 測試的失敗訊息補「不加 --no-cache-dir 會在使用者電腦的 pip 快取多留約 1.5 GB」。
4. **C2（hook，擋）**：`run_in_background` 為 true，而且指令用 heredoc 或標準輸入餵 python（`python - <<`、`python <<`、結尾是 `python -`），或單獨執行沒有腳本、`-c`、`-m`、`--version` 等參數的 python／python3／py。前景只擋 `python -`（第一個非選項參數是單獨的 `-`；使用者後來同意加的），其他寫法前景不管。
5. **C5（hook，擋）**：指令實際作用的 git 根目錄是這個專案的主資料夾時，擋 commit、merge、checkout、switch、restore、reset、rebase、cherry-pick、revert、am、stash、clean、add、apply、rm、mv，以及沒帶 `--ff-only` 的 pull。`git clean -n`、`git stash list`／`show`、`git apply --check` 這類唯讀用法放行。放行唯讀指令、fetch、worktree、branch、push。要認得 `cd X && git …`、`git -C X …`、`Set-Location X; git …`。別的 repo 與 `.claude/worktrees/` 底下的 worktree 不管。
6. **C6（hook，擋）**：依名稱結束 node（`taskkill /IM node.exe`、`Stop-Process -Name node`、`Get-Process node | Stop-Process`、`pkill node`、`killall node`）；給編號的（`taskkill /PID`、`Stop-Process -Id`、`kill`），編號是 8787 監聽行程本身、它的子孫就擋；帶 `/T`（結束整棵樹）時，編號是它的祖先也擋，而且 shell 裡的 `taskkill /T` 一律擋（理由同 C1）。編號是其他 node 行程：是這個 Claude 對話自己啟動的（往上找得到同一個 claude 行程）就放行，不是就回 `ask` 並附那個行程的命令列。查行程要有時限，查不到就放行（安全方向：不能讓查詢失敗擋住所有工作）。
7. **C8（hook，請使用者按確認）**：建立或刪除 tag（`git tag <名稱>`、`-a`、`-d`；`git tag -l`、不帶參數不算）、`git push --tags`／`--follow-tags`／推 `refs/tags/…`、`git push <remote> tag <名稱>`、推的名稱在本機是 tag（唯讀查 `git show-ref --tags`）、`gh release create|delete|edit|upload`。回 `permissionDecision: "ask"`，使用者按同意就放行；沒有人能按的環境等於擋下。
8. **C7（設定）**：專案的 `.claude/settings.json` 加 `"attribution": { "commit": "", "pr": "" }`，欄位先查官方文件確認。

9. **收工前自動跑的測試（使用者選的）**：新增 `.claude/engineering-discipline.config.json`，`verify.command` 跑常改的那組（腳本、設定頁、圖片，約 64 秒）。只在主資料夾會失敗的那筆測試（install-result 的 uninstall 參數折行）使用者選擇不修。

## 判斷的共同規則

- 只看實際執行的指令段：引號裡的字串、heredoc 內文（例如 commit 訊息提到 `git reset`）不能誤擋。
- 安全方向：判斷不了就放行，hook 自己出錯也放行。這是防手滑，不是防惡意繞過。
- 已知不處理：變數或 eval 組出來的指令、腳本檔裡面的指令、別名、`bash -c` 內的指令。

## 測試方式

- 純函式：每條規則各列會擋與不該擋的指令，Bash 與 PowerShell 寫法都有。
- 整支 hook：開子行程餵真的 stdin JSON，看結束碼與輸出；壞 JSON 要放行。
- C5 用暫存 repo 加 worktree 真的測，不碰這個專案的 git 狀態。C6 的行程查詢注入假資料測，真機只做唯讀查詢。
- C1、C3：把違規片段餵給檢查函式確認會報，再掃真的檔案確認 0 違規。
- 每次呼叫的耗時：沒有命中關鍵字的指令不啟動任何子行程。

## 不做什麼

不改產品程式、不擋惡意繞過、前景只擋 `python -`，沒有 `-` 的 heredoc（`python <<EOF`）前景不處理（使用者選的範圍）、不修其他測試。

## 風險與未知

- 每個指令都會多跑一次 node（約幾十毫秒）。
- 略過權限確認的模式下，`ask` 會不會照樣跳確認，要查文件；不會的話改成擋下並說明怎麼取得同意。

## 審查紀錄

Codex 審計畫一次，5 條意見全部採納：C5 補 clean／add／apply，C6 補其他 node 先確認與祖先編號，C8 補單一 tag 推送，既有知識補舊計畫搜尋結果。
