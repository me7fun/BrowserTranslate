# 坑与排错 — 子索引

- [cjk-font-fallback-japanese](/pitfalls/cjk-font-fallback-japanese.md) — 顯示日文的區塊要標 lang="ja" 並把日文字體排在中文字體前，否則漢字會用中文字形顯示
- [windows-taskkill-tree](/pitfalls/windows-taskkill-tree.md) — Windows 上不要用 taskkill /T 結束行程樹：行程編號重用會波及無關行程
- [userscript-requests-to-local-server-serialized](/pitfalls/userscript-requests-to-local-server-serialized.md) — 油猴腳本同時送給本機伺服器的請求實際上一筆一筆排隊送：要讓某筆先到得取消排在前面的，伺服器要讓同一份工作共用結果
