# 坑与排错 — 子索引

- [cjk-font-fallback-japanese](/pitfalls/cjk-font-fallback-japanese.md) — 顯示日文的區塊要標 lang="ja" 並把日文字體排在中文字體前，否則漢字會用中文字形顯示
- [dont-rewrite-llm-free-text-by-position](/pitfalls/dont-rewrite-llm-free-text-by-position.md) — 不要用程式按位置或形狀改寫模型回傳的自由文字：會把對的改壞還存進快取；要保證的內容讓模型放獨立欄位
- [windows-taskkill-tree](/pitfalls/windows-taskkill-tree.md) — Windows 上不要用 taskkill /T 結束行程樹：行程編號重用會波及無關行程
- [userscript-requests-to-local-server-serialized](/pitfalls/userscript-requests-to-local-server-serialized.md) — 油猴腳本同時送給本機伺服器的請求實際上一筆一筆排隊送：原因在 Tampermonkey 的送法、調參數無效；要並行得把交件與取件拆成短請求
