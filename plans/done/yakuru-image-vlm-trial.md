# 圖片翻譯本機化試驗 2：本機多模態模型（Qwen3-VL-8B）（A136 a）

> 計畫由 Claude 撰寫，沿用 `plans/yakuru-image-ocr-trial.md`（試驗 1：RapidOCR＋Google／PLaMo，不合格）的格式與驗收門檻。使用者 2026-12-12 選 A136 a：試會看圖的本機模型，比對圖加入漫畫。選 a 即同意下載試驗所需模型（約 5.8 GB）。

## 目標
回答一個問題：**本機多模態模型直接看圖、給出文字框＋原文（＋譯文），交既有 renderer 擦字寫字，品質夠不夠讓使用者在圖片翻譯選「本機」？**
- 階段 1（本計畫）：離線腳本跑樣本，和 Claude 版並排比，判定合不合格。不改伺服器、設定頁、腳本。
- 階段 2（只有合格才做）：另寫產品化計畫（元件、引擎選項、image.js 新路徑）。不合格 → 刪試驗分支與下載的模型，報告寫結論。

## 為什麼選 Qwen3-VL-8B-Instruct（調查結論）
- Apache-2.0、Qwen 官方 GGUF（`Qwen/Qwen3-VL-8B-Instruct-GGUF`：Q4_K_M 5.03 GB＋mmproj Q8_0 752 MB）。
- 原生 grounding：輸出 `bbox_2d:[x1,y1,x2,y2]`，座標固定 0–1000 相對值，換算像素不受縮放影響。
- 使用者已裝的 llama.cpp b13145（`%LOCALAPPDATA%\Yakuru\plamo\llama\`）帶 `mtmd.dll`，支援 `--mmproj`（動手前用 `llama-server --help` 確認）。
- 試驗 1 的失敗（圖示被當字、並排按鈕合句、描邊大字）是「只看字形、不懂版面」造成；多模態模型看得到整張圖的語意，是這次要驗證的假設。

## 現況（實查）
- 圖片翻譯只有 Claude：`yakuru/image.js` 用 `prompts/image-v4.md`，輸出 `{"blocks":[[x1,y1,x2,y2,"h|v",原文,譯文] | [x1,y1,x2,y2,"h|v","same"]]}`，`decodeImageOutput` 解成 `{blocks:[{box,dir,src,dst}], keep:[{box,dir}]}`，交 `image-render.js`（Python，image-render 元件 venv）。框修正（對齊實際文字行、夾在兩行中間不擦不寫）在 renderer 端，對任何來源的框都生效。
- 樣本：`C:\Work\SideProject\yakuru-image-samples\cmpimg\01～08\orig.png`、`imgmiss\dl\img02.png`（共 9 張商業圖，同試驗 1）；**新增漫畫 3 頁**：bookwalker 試し読み（「もののがたり」第 1 集，期間限定免費）有對話框、直書、旁白框、手寫狀聲詞的頁面，由主對話在 Edge 截取存到 `yakuru-image-samples\manga\p1～p3.png`。全部只留本機、不進 git。

## 階段 1 步驟
1. **分支與環境**：從 origin/main（0a73ae1）開分支 `yakuru-image-vlm-trial`（worktree、不推遠端）。模型下載到 `C:\Work\SideProject\yakuru-image-samples\vlm-trial\models\`（repo 外、不放使用者的 Yakuru 資料夾）。從 Hugging Face 官方 repo 下載，記下檔名、大小、SHA-256、來源網址。
2. **獨立的 llama-server**：用使用者已裝的 llama-server 執行檔，另開埠 18793、`-m <Q4_K_M> --mmproj <mmproj>`、`-ngl 99`、`-c 8192`。**不動 8787 伺服器與它管理的 PLaMo 實例**；啟動前後記錄 `nvidia-smi` 顯存。顯存不夠（OOM）→ 先改 `-ngl` 部分卸載或改用 Qwen3-VL-4B（約 3 GB），回報寫明。試驗結束停掉這個行程（只停自己啟動的 PID）。
3. **一次讀圖、兩種譯文**（每張圖只呼叫多模態模型一次，讓兩種譯文共用同一份框與原文，差異才能歸因於翻譯者）：
   - 提示要求輸出與 image-v4 同語意的 JSON：每塊 `bbox_2d`（0–1000）、`dir`（h/v）、原文、繁中譯文，或標 same（只保護不翻）。沿用 image-v4 的「怎麼分塊」規則（同段多行合一塊、字級／顏色不同分開、直書標 v、不翻純數字／logo／已是目標語言）。輸出格式寫死在提示並附一個範例。
   - **V1**＝模型自己的譯文。**V2**＝同一份框、原文、same 判定，只把譯文換成 PLaMo 的。
   - **PLaMo 怎麼呼叫（不能靜默改用別的引擎、不能寫正式快取）**：先唯讀讀正式 config，`models.input === 'plamo'` → 用 8787 的輸入框翻譯路由（這條沒有快取），逐塊送原文、targetLang `zh-TW`，token 從 config 讀、不印出；否則 → 試驗腳本自己用 `plamo-translate.js` 啟動一個 PLaMo 2B 實例（埠 18794，用使用者已下載的模型檔，唯讀），用完停掉；兩條都不行（例如顯存放不下）→ V2 不跑、回報寫明，不改使用者設定。
   - 腳本 `yakuru/tools/vlm-trial/run.js`（試驗專用）：送圖（base64，OpenAI 相容 `/v1/chat/completions` 的 image_url）、temperature 0。
   - **輸出驗證**：去掉 ```json 圍欄後 JSON.parse；座標必須是 0–1000 的數字且 x1<x2、y1<y2，換算像素（`x/1000*寬`）後**轉成 image-v4 的陣列格式，交既有 `decodeImageOutput`**（沿用它的欄位檢查、丟棄與保護規則），再交 `image-render.js`。記下每張的 dropped（被丟的塊數與原因）、truncated、renderer 統計。
   - **推論預算與失敗處理**：llama-server 啟動後輪詢 `/health` 到 ready 才送；context 16384、`max_tokens` 4096、每張請求逾時 180 秒；記 `finish_reason`。`finish_reason=length`（輸出被截斷）、逾時、context 不足、HTTP 錯誤 → 記為「執行失敗」（和品質失敗分開列），該張保存原始輸出、繼續下一張；執行失敗超過 2 張 → 先調整預算（放大 context 或 max_tokens）重跑那幾張一次，仍失敗就照實回報。自己啟動的行程在 finally 裡停掉（只停自己的 PID）。
4. **Claude 基準**：同一批圖（含漫畫 3 頁）走既有 Claude 路徑（Opus，同使用者設定）產 `claude.png`；9 張商業圖沿用試驗 1 已有的 Claude 結果若仍是同版 renderer 產的，否則重跑。
5. **比對頁**：每張一列「原圖｜Claude｜V1（模型自譯）｜V2（PLaMo 譯）」，存 `yakuru-image-samples\vlm-trial\index.html`；每格附耗時、塊數。

## 驗收（主對話逐張看截圖，同試驗 1 標準）
每張逐塊看：1 漏翻、2 認錯、2b 誤譯（否定、條件、日期數量、短標語被改意思或看不懂）、3 擦字與位置、4 分塊；另加 **5 把圖示／logo／商品照片上的圖案當字**（試驗 1 的主要失敗）。
單張：合格＝沒有讓內容看錯的問題、3/4 類不比 Claude 明顯差；勉強＝1～2 處小字漏翻或分塊不自然；不合格＝主要文字漏翻／讀錯／誤譯或畫面明顯比 Claude 亂。
整體（V1、V2 分開判）：**商業圖 9 張 ≥6 合格且 0 不合格** → 合格。漫畫 3 頁分開記（給 A139 參考），不影響這個門檻。
另記：每張耗時、llama-server 顯存峰值、和 PLaMo 同時載入時是否放得下。

## 測試方式（試驗程式本身）
- `run.js` 的座標驗證與換算、JSON 容錯解析、轉 image-v4 陣列後經 `decodeImageOutput` 有單元測試（固定字串輸入）：缺欄位、型別錯、越界或反向框、空譯文、非法 dir、被圍欄包住的 JSON、截斷的 JSON。
- `npm test` 全過（試驗檔不影響既有測試）。

## 不做什麼
- 不改伺服器路由、設定頁、瀏覽器腳本、元件清單、版本號；不 commit 到 main、不推試驗分支。
- 不動 8787 伺服器、它的 PLaMo 實例、使用者的 venv 與快取。
- 樣本、譯圖、模型檔、比對頁不進 git。不合格時刪分支、worktree 與下載的模型。
- 不試 MangaLMM、comic-text-detector、manga-ocr（看本輪漫畫頁結果再決定要不要開下一輪）。

## 風險與未知
- 通用多模態模型的框可能偏鬆或偏移；renderer 既有的「框對齊實際文字行」會補一部分，這正是要量的。
- 8B 量化後的日文讀字、直書、手寫字表現沒有可靠的公開比較。
- 和 PLaMo（約 2 GB）同時載入時 12 GB 是否夠，未實測。

## 計畫審查紀錄
- 2026-12-12 Codex plan-review（needs-attention，4 條全部採納）：V2 改成固定同一份框與原文、只換翻譯者；PLaMo 呼叫方式寫明（先確認 models.input 是 plamo 才用無快取的輸入框路由，否則自己起實例，都不行就不跑，不改設定）；模型輸出轉 image-v4 格式交 decodeImageOutput 驗證並加固定輸入測試；加就緒檢查、生成上限、逾時、finish_reason，執行失敗和品質失敗分開記。
