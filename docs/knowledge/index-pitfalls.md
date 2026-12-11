# 坑与排错 — 子索引

- [cjk-font-fallback-japanese](/pitfalls/cjk-font-fallback-japanese.md) — 顯示日文的區塊要標 lang="ja" 並把日文字體排在中文字體前，否則漢字會用中文字形顯示
- [dont-rewrite-llm-free-text-by-position](/pitfalls/dont-rewrite-llm-free-text-by-position.md) — 不要用程式按位置或形狀改寫模型回傳的自由文字：會把對的改壞還存進快取；要保證的內容讓模型放獨立欄位
- [gpu-binary-first-run-compile-cache](/pitfalls/gpu-binary-first-run-compile-cache.md) — 顯示卡版程式在一台電腦第一次載入與推論要等驅動編譯運算核心，慢幾十倍、平常的逾時會誤判成裝壞了：看 ComputeCache 有沒有在寫入確認；安裝後用寬鬆期限暖機一次再標可用，暖機失敗不算安裝失敗；同機快取建好後重現不了
- [heuristic-rules-under-adversarial-review](/pitfalls/heuristic-rules-under-adversarial-review.md) — 用規則猜的功能（切句、認縮寫、語言偵測）直接送對抗式審查不會收斂：送審前先定安全方向與已知不處理清單，請審查者只報清單外的與比修改前更差的，驗收用新舊版本差異比對
- [icon-font-ligature-text-is-not-content](/pitfalls/icon-font-ligature-text-is-not-content.md) — 連字圖示字型的「字」是圖示名稱：翻譯或改寫它圖示就壞了；先看 class 再量字族，只略過直接帶字的那個元素
- [injected-text-style-and-hiding-original](/pitfalls/injected-text-style-and-hiding-original.md) — 往別人的網頁插文字：字級與字色從實際帶字的那一層量，字色依所在位置底色的對比決定；藏原文用「畫面上看不到」的寫法並避開帶圖示的元素
- [llm-per-slot-output-must-allow-empty](/pitfalls/llm-per-slot-output-must-allow-empty.md) — 請模型把譯文填回原文的每個小格子時不能規定每格必填：會逼模型拆詞；哪些格子可以空由程式照結構判斷並交給模型與寫快取的那一層，提示詞明說可以留空
- [llm-short-strings-latitude-needs-meaning-guard](/pitfalls/llm-short-strings-latitude-needs-meaning-guard.md) — 讓模型對短字串「不要照字面」時要同時寫明意思不變、數字符號每個都留、半句話只翻那幾個字，並用真實失敗的字串實測
- [page-element-replaced-while-awaiting](/pitfalls/page-element-replaced-while-awaiting.md) — 等非同步結果時記住的網頁元素可能被網站換成一樣的新元素：元素離開頁面才找接手的，條件要嚴，找不到就放棄
- [tampermonkey-sandbox-not-isolated](/pitfalls/tampermonkey-sandbox-not-isolated.md) — Tampermonkey 的 @sandbox 設定不保證把腳本和網頁隔開：在 Edge 上實測沒隔開，設計時當成同一個環境，並用三個指標實測
- [tests-that-always-skip-a-step-never-run-it](/pitfalls/tests-that-always-skip-a-step-never-run-it.md) — 所有測試都帶同一個跳過參數（不啟動、不連網、不寫系統設定）時，被跳過的那段程式從沒執行過：拆成判斷與動作，動作換成替身實際跑一次，替身要和真的對象一樣會拒絕
- [userscript-gm-storage-lags-across-frames](/pitfalls/userscript-gm-storage-lags-across-frames.md) — 油猴腳本剛寫的儲存值，別的框架馬上去讀可能還讀不到：寫完就發訊息叫對方讀是賽跑；讀的一方要能重試，或寫的一方隔一下重送
- [userscript-loader-cannot-change-metadata](/pitfalls/userscript-loader-cannot-change-metadata.md) — 油猴腳本的載入器換得了程式、換不了標頭：@match／@grant／@connect 的改動仍要重裝，不准動態執行的網頁只跑安裝的那一版
- [userscript-pairs-with-last-opened-settings-page](/pitfalls/userscript-pairs-with-last-opened-settings-page.md) — 開了別的埠的設定頁，所有網頁的腳本都會改連那個埠：用臨時埠驗收完要再開一次正式埠的設定頁；連不上時先看 pair-result 的 origin
- [userscript-requests-to-local-server-serialized](/pitfalls/userscript-requests-to-local-server-serialized.md) — 油猴腳本同時送給本機伺服器的請求預設一筆一筆排隊：帶 redirect:'manual' 且每筆網址不同才會真的並行；舊環境退回交件與取件拆成短請求
- [verify-on-real-sites-not-own-fixtures](/pitfalls/verify-on-real-sites-not-own-fixtures.md) — 會改別人網頁的功能，自製測試頁全過不能當驗收通過：驗收拿真實網站、含語序不同的語言組合，自製頁只做重現與回歸；怪譯文先讀網站原文；bug 按問題類型歸類、改完每類看一頁代表頁
- [windows-taskkill-tree](/pitfalls/windows-taskkill-tree.md) — Windows 上不要用 taskkill /T 結束行程樹：行程編號重用會波及無關行程
