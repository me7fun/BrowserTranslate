# 流程與發版 — 子索引

- [isolated-test-server](/workflow/isolated-test-server.md) — 不動使用者正式的設定，另開一個隔離的測試伺服器來驗沒登入 Claude、沒裝元件、只用處理器的行為：要設哪些環境變數、哪一個不能指到正式資料夾、怎麼送請求、怎麼停
- [release-installer](/workflow/release-installer.md) — 出新版安裝檔：在整合用的 worktree 升版（程式、腳本版本各自獨立，升腳本要連測試一起改）、跑測試、make-release 打包並拆包核對，交使用者安裝並截圖驗收，通過且使用者同意才推主線
