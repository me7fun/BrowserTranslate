# imt-lite 直播字幕「快速模式」：本機 PLaMo 3 2B（腳本／伺服器 0.13.0）

（Claude 撰寫；使用者 A61 選 b，並指定「要使用才載入、關閉時釋放顯卡記憶體」。）

## 目標

1. 直播字幕可選翻譯引擎：Claude（預設，現行）或「快速模式」（本機 PLaMo 3 Translate 2B＋詞彙表）。
2. 本機模型**用到才載入**：只有在直播字幕開啟、且選了快速模式時才啟動 llama-server；**關閉直播字幕後釋放**顯卡記憶體。
3. 同一原則套用到 Whisper：目前 Whisper worker 第一次開直播字幕後常駐到伺服器重啟（約 2–3 GB 顯存）；改成關閉直播字幕後也釋放。

## 已知數據（scratchpad 實驗，RTX 4070 12 GB）

- 2B Q4_K_M：載入 3–6 秒，每句中位數約 0.09 秒；顯存約 2.0 GB；與 Whisper large-v3-turbo 同時約多 4.2 GB。
- 品質：80 句 + 20 句外推，2B＋詞彙表錯 0／80（偏樂觀）、3／20；Haiku 1／80、1／20。PLaMo 不會略過語氣詞，需伺服器先過濾。
- llama.cpp b13065 CUDA 13.5 與模型檔已在 `%LOCALAPPDATA%\imt-lite\plamo-test\`（使用者已同意下載）。

## 涉及檔案

- 新增 `imt-lite/live-plamo.js`：llama-server 子行程管理（啟動、健康檢查、逐句翻譯、閒置釋放、崩潰處理）與 PLaMo 提示組裝（官方格式、詞彙表、前置過濾）。
- `imt-lite/live.js`：依設定選翻譯器（Claude 常駐行程 或 PLaMo）；會話結束後的閒置釋放計時（Whisper 與 PLaMo）。
- `imt-lite/live-whisper.js`：加「閒置釋放」（stop 後下次會話再 spawn）。
- `imt-lite/config.js`：新設定鍵 `live.engine`（`claude`｜`plamo`，預設 `claude`）、`live.releaseIdleSec`（預設 60，0＝不釋放）、`live.plamoGlossary`（使用者可編的詞彙表，條數與長度上限）；llama-server 路徑與模型路徑**不經 API 改**（同 `pythonPath` 規則：固定在 `%LOCALAPPDATA%\imt-lite\plamo\` 或本機 config.json 手改）。
- `imt-lite/settings.html`：「直播字幕」分頁加引擎選擇（附品質與速度說明、模型不存在時顯示不可選）、閒置釋放秒數、詞彙表編輯（三語）。
- 模型與執行檔：從 `plamo-test` 搬（或複製）到 `%LOCALAPPDATA%\imt-lite\plamo\`（`llama\`、`models\plamo-3-translate-2b-Q4_K_M.gguf`），伺服器只認這個位置；不在 git。
- 測試：`test/live-plamo.test.js`（假 llama-server）、`test/live*.test.js`、`test/config*.test.js`、設定頁測試。

## 步驟

1. **llama-server 管理**：`live.engine=plamo` 且會話開始時才 spawn（`-m <2B> -ngl 99 -c 4096 -np 1 --host 127.0.0.1 --port <隨機空埠>`，只綁本機）；等 `/health` 就緒（逾時 30 秒）才回 ready；狀態沿用直播字幕的 `loading`／`ready`／錯誤碼（新增 `PLAMO_MISSING`、`PLAMO_LOAD_FAILED`、`PLAMO_CRASHED`）。一次一句請求，temperature 0，逐句帶前 2 句原文＋譯文作上下文（上下文帶壞時不帶重試一次）。
2. **前置過濾**（只 plamo 模式）：原文去標點後 ≤ 2 字（「草」「は？」等例外清單保留）、或只由常見語氣詞組成 → 略過不送；原文已是繁體中文 → 略過；簡體 → 送 PLaMo 轉繁。略過結果與 Claude 的 `skip` 走同一條顯示路徑。
3. **詞彙表**：內建一份通用直播用語（約 30–40 條，自寫，不抄他人），加上使用者在設定頁補的條目；每句只放原文中出現的條目進提示。
4. **閒置釋放**：會話結束（使用者關閉、換台、離開、session-end）後啟動 `releaseIdleSec` 計時；期間有新會話就取消（廣告或換台很快會重開，不必重載）；到期就停掉 llama-server 與 Whisper worker（正常結束，逾時才強制，沿用 `killTree`），log `event=release`。伺服器關閉時一律停掉。
5. **失敗退路**：PLaMo 載入失敗或崩潰 → 該會話回報錯誤碼並在字幕層提示「本機模型無法使用，請改回 Claude」；不自動切 Claude（避免使用者不知情地用掉額度）。
6. **安全**：llama-server 只綁 127.0.0.1、隨機埠、不對外；執行檔與模型路徑不可經 API 改；`--tools ""`／隔離旗標只與 Claude 有關，不受影響。

## 測試方式

- 假 llama-server（node 寫的替身，回 `/health`、`/completion`）：用到才 spawn、就緒逾時、崩潰、閒置到期停止、期間新會話取消釋放、伺服器關閉停止、上下文帶壞重試、過濾規則、詞彙表只放出現的條目。
- Whisper 閒置釋放：會話結束 → 到期 stop → 下次會話重新 spawn 並 ready。
- 設定：`live.engine` 白名單、`releaseIdleSec` 範圍、詞彙表條數／長度上限；路徑鍵經 PUT/PATCH 一律被拒。
- 整套 `npm test` 全過。
- 真機（使用者 Edge）：設定頁切快速模式 → Twitch 日文直播開字幕：首句等待（載入）、之後每句延遲（log 毫秒）、譯文截圖；關閉字幕後 `releaseIdleSec` 秒內 nvidia-smi 顯存回落（PLaMo 與 Whisper 都釋放）；再開能重載；切回 Claude 正常。

## 不做什麼

- 不把 PLaMo 用在網頁翻譯、反白、字幕（Prime Video）等其他功能。
- 不自動下載模型或 llama.cpp（已下載的搬到固定位置；缺檔就提示）。
- 不提供 0.8B 選項（實驗顯示不照詞彙表）。

## 審查後修訂（與上文衝突時以這段為準）

1. **引擎固定在會話上、就緒依引擎算**：會話建立時讀 `live.engine` 並固定；plamo 會話不等 Claude 隔離自檢（`ensureIsolation`），就緒＝Whisper ready＋llama-server ready；`/start` 維持立即回狀態、由 `/poll` 等狀態變更的非同步契約。測試：Claude 不可用（隔離自檢失敗）時 plamo 會話仍能就緒並翻譯。
2. **依程序與使用者管理釋放**：每個本機程序（Whisper、llama-server）記錄「目前使用它的會話」；沒有會話在用時才開始釋放倒數。從 plamo 切到 Claude 時，llama-server 立即進入倒數（Claude 會話不會讓它留著）。`live.releaseAfterSec` 預設 15（涵蓋廣告／換台馬上重開），範圍 0–600；**0＝會話一結束立即釋放**（不是永久保留）。停止與重新啟動序列化：舊程序確認退出後才 spawn 新的。測試：切回 Claude、倒數到期瞬間重開、啟動中（loading）就關閉。
3. **推論有界**：每句請求期限 8 秒（逾時取消請求，算失敗）、`n_predict` 上限 256、上下文合計字數上限；空白、截斷（停在長度上限）或逾時 → 不帶上下文重試一次；再失敗就這句顯示原文並記 log，不阻塞後面的句子。會話結束時取消在途請求。
4. **Whisper 現況更正**：`live-whisper.js` 已有「ready 且無音訊 10 分鐘」閒置釋放與 stop／ensureStarted。本次只新增「沒有會話使用後 `releaseAfterSec` 秒釋放」這個觸發，兩者並存、先到先釋放；重用既有生命週期，不另寫一套。
5. **前置過濾收窄**：只略過明確的語氣詞清單（えっ、うん、えー、あー、はい、ok、lol、w…，可擴充），不用字數規則（「逃げ」等短句照翻）。同語判斷用 Whisper 偵測的來源語言（zh）＋會話目標語言，不靠字形（「大丈夫」是日文照翻）。PLaMo 語向：來源 ja／en／zh／ko → 會話目標語言（zh-TW→`zh-hant`、zh-CN→`zh-hans`、en、ja、ko）；目標語言不在 PLaMo 支援清單時，快速模式顯示不可用。測試：有意義短句、純漢字日文、非繁中目標。
6. **路徑與可用性**：固定預設 `%LOCALAPPDATA%\imt-lite\plamo\`（`llama\llama-server.exe`、`models\plamo-3-translate-2b-Q4_K_M.gguf`），允許本機 config.json 手動覆寫（同 `pythonPath`：不經 API、伺服器啟動時驗證）。伺服器提供唯讀可用性（`plamoServerFound`、`plamoModelFound`）給設定頁與會話啟動共用同一個檢查。
7. **內建詞彙表只放實驗證明有效的條目**（スパチャ、boss、broken、cheating、推し、初見さん、フラグ、草 等實驗中修正錯譯的項目），其餘由使用者在設定頁補。

## 計畫審查紀錄
- Claude 撰寫 → Codex plan-review 1 次（needs-attention，7 點）→ 全部採納（修訂 1–7）。

## 風險

- llama.cpp 版本更新後提示格式或 tokenizer 不相容：固定使用已下載的 b13065。
- 第一次開字幕多 3–6 秒（PLaMo）＋約 4 秒（Whisper）的載入時間——閒置釋放的代價；`releaseIdleSec` 可調，0＝常駐。
