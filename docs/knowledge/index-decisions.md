# 决策 — 子索引

- [google-translate-endpoint](/decisions/google-translate-endpoint.md) — Google 引擎以 translate-pa（公開金鑰）為主、失敗退回免費端點，設定頁不放官方金鑰欄位；主端點偶發失敗要連續兩次才冷卻，短字亂翻換端點救不回來，改用介面常見字對照表。
- [iframe-activation-scope](/decisions/iframe-activation-scope.md) — 框架裡反白、圖片、輸入框預設不啟動是為了避開廣告框、而且有測試鎖住，常被誤當 bug；定案只放寬同網域、佔畫面一半以上的框，另外只有 YouTube 聊天室按網址放行；廣告框不變。
- [image-render-erase-and-redraw](/decisions/image-render-erase-and-redraw.md) — 在網頁上把譯文框直接疊在圖上，真實商品圖上字被裁、56 塊蓋滿整張而驗收不過；改由本機伺服器擦掉原字、補背景、嵌入譯文，代價是沒有 Python 環境就沒有圖片翻譯。
- [image-translation-claude-not-local-ocr](/decisions/image-translation-claude-not-local-ocr.md) — 非漫畫圖片（商業網站圖等）的翻譯只用 Claude 讀圖：本機 OCR＋Google／PLaMo 快但會把圖示當字、併掉並排按鈕、擦不乾淨描邊字，試驗不合格；附重新評估的條件
- [input-panel-security-boundary](/decisions/input-panel-security-boundary.md) — 寫作面板用 closed Shadow DOM 並擋掉事件外傳，但比腳本更早註冊的網頁監聽仍讀得到按鍵，這個限制已接受；另外定下「網頁文字不可信、結果不自動送出、不寫快取歷史」的邊界。
- [live-speech-pipeline](/decisions/live-speech-pipeline.md) — 從播放器抓聲音，經本機 faster-whisper（GPU）辨識、常駐的 claude 翻譯後疊成字幕；切段用 Whisper 內建 VAD，「邊講邊出字」預設開，Whisper 輸出簡體時只重轉「判成中文且含簡體專用字」的段。
- [long-paragraph-sentence-split](/decisions/long-paragraph-sentence-split.md) — 長段落在句尾（。！？；：）切小段、只在節點邊界切，公式樣符號還沒原樣搬時比逐節點翻慢約 3 倍但譯文通順，真 PLaMo 27 段有 16 段不用退回逐節點；提高併句上限與跳過舊格式都試過不採用。
- [managed-components-install](/decisions/managed-components-install.md) — 元件一律用官方免安裝壓縮包安裝到自己的資料夾（不寫登錄、不加 PATH），pip 要加 --no-cache-dir，暫存與備份用專用名稱，暖機放在提交之後，非官方來源要先問使用者並標明。
- [manga-local-inpaint](/decisions/manga-local-inpaint.md) — 漫畫本機擦字比過現行 OpenCV 補、LaMa、LaMa 的 512 ONNX 版、manga-image-translator 的漫畫版權重，用漫畫版權重（模型卡 MIT）載進 Apache 的 LaMa 網路（結構相同、輸出逐像素一致），不用 GPL 程式；補邊到 8 的倍數不拉伸、遮罩只蓋筆畫、單色底與對話框裡的字直接填色；附比對組前處理、量法的坑與驗收停損。
- [manga-local-ocr-model](/decisions/manga-local-ocr-model.md) — 漫畫本機讀字比過四個模型，PaddleOCR-VL 1.5 與 manga-ocr 差不多準（排版字 2.6% 對 3.2%），RapidOCR、mit48px 約 7% 不用、不混用、讀字前先對套疊的找字框去重；暫定 PaddleOCR-VL 為主、沒顯示卡改用 manga-ocr（待使用者確認）；附切欄、成批送、前處理要在找字框上調、信心分數擋不了非字框等通則。
- [manga-local-text-detector](/decisions/manga-local-text-detector.md) — 漫畫本機找字比過兩個模型（找到率都 96.3%），選授權寬鬆、會分框內外、較快的 ogkalu/comic-text-and-bubble-detector，框收緊到墨跡，再切 2×2 塊補框外小字（框外 45 → 53／55，每頁時間約 2–3 倍、多出的框要靠後面擋）；GPL 的 comic-text-detector、降門檻、RapidOCR 補一輪沒採用。
- [manga-two-stage](/decisions/manga-two-stage.md) — 漫畫頁直接請 Claude 一次給框、讀字、翻譯，框位置偏 40–140 px，約 44 塊裡 19 塊落空；改成本機先找對話框、Claude 只讀字與翻譯、再用本機的框畫回去。本機模型讀字（Qwen3-VL）試過未採用。
- [plamo-finetune-deferred](/decisions/plamo-finetune-deferred.md) — 訓練（微調）本機翻譯模型 PLaMo 先不做：它出廠就是翻譯專用、再教進步有限，標記放錯位置改從送法下手；附授權、模型、工具、顯示卡、教材來源（不用 Claude 譯文）與現成替代，下次先做「訓幾步、合併、轉 GGUF、載得起來」小實驗。
- [player-auto-seek-vs-user-seek](/decisions/player-auto-seek-vs-user-seek.md) — Prime Video 在廣告期間會自己發出 seeking，字幕對齊把它當使用者跳轉就藏起譯文約 19.5 秒；改以廣告開始時的正片位置為錨過濾樣本後暫定偏移，通則是靠播放器事件對時間的功能都會被平台自己的自動跳轉騙到。
- [public-repo-test-images](/decisions/public-repo-test-images.md) — 公開的 repo 只放有公開授權的測試圖（附授權全文）與自製圖；商業網站截圖只放在 repo 外的本機樣本資料夾，且每一類回歸至少要有一張圖抓得到。
- [server-fetches-images](/decisions/server-fetches-images.md) — 腳本只能連 127.0.0.1，所以圖片翻譯的圖由本機伺服器代下載；不帶 cookie、擋內網位址、限大小與型別、可帶 Referer。以後新增任何由伺服器代抓網址的功能都照這套。
- [short-paragraph-page-title](/decisions/short-paragraph-page-title.md) — 平假名寫的短詞缺主題時 Claude 會誤判，附上頁面標題後 27 格全對、每批多約 135 token；只附給 Claude 的短段落，快取鍵含標題雜湊，推翻了先前網頁翻譯不帶頁面標題的做法。
- [tab-follow-element-capture](/decisions/tab-follow-element-capture.md) — 分享分頁時譯圖會被拍進串流，舊做法一有點擊、按鍵、滾輪就先藏譯圖再比，譯圖會閃回原圖；改成跟讀開著時用 Element Capture 只拍閱讀器容器、每半秒直接比底下；學 DOM 變動與 cropTo 沒採用，附上線限制。
