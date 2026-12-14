# imt-lite 直播字幕：Haas-ja 接成可選的語音辨識引擎

狀態：計畫已審 1 輪（見文末）；**階段 1（伺服器端）、2（設定頁）、3（腳本 0.15.27）已實作**（分支 imt-haas，diff 尚未經 Codex 審；與計畫的差異見文末「階段 1 實作紀錄」）；階段 2（設定頁）、階段 3（腳本的錯誤文字）未做。使用者在進度報告選了「接成可選引擎，預設仍是 Whisper」。文末「使用者決定」「Codex 審計畫第 1 輪」與前文衝突處，前文作廢。

## 一、背景與量測

直播字幕現在的流程：腳本送音訊 → Node（`live.js`／`live-whisper.js`）→ 常駐 Python worker（`live/whisper_worker.py`：Silero VAD 切段＋Whisper 轉文字）→ 翻譯（Claude 或 PLaMo）→ 腳本顯示。

Haas-ja 是只支援日文的語音辨識模型，由使用者自己下載、自己執行的 speech.cpp 提供（`speech.exe serve haas-ja-v1.0`，預設聽 `127.0.0.1:8080`，OpenAI 相容 API）。兩輪對比（同一批切好的段落）：

| | Whisper large-v3-turbo | Haas-ja |
|---|---|---|
| 40 句測試集錯字率 | 12.97% | 8.46% |
| 每段耗時中位數 | 300–480 ms | 20–30 ms（量到過單次 2.3 秒、2.8 秒） |
| 新聞直播 51 段 | 關鍵詞較常錯、偶爾在句尾補字 | 關鍵詞較準、偶爾掉段首幾個字 |
| 有背景音樂的遊戲直播 39 段 | 10 段認成外語（You、Bye.） | 這些段吐很短的日文雜字（ピンポン、うん。） |

限制：只有日文；要使用者自己常駐一個程式。

## 二、設計前提（不變的原則）

1. 我們的伺服器**不下載、不啟動、不管理** speech.cpp。只對本機回送位址送請求；音訊不離開這台電腦。
2. 預設引擎仍是 Whisper。沒選 Haas 的人，行為與現在逐位元相同（worker 啟動參數、協定、log 欄位都不變）。
3. 只動直播字幕相關檔（`live.js`、`live-whisper.js`、`live/whisper_worker.py`、新檔 `live-haas.js`）與 `config.js`／`server.js` 的設定與狀態摘要／`settings.html`。不動 `webpage.js`，不動腳本的網頁翻譯部分。
4. Haas 回來的文字和 Whisper 的文字一樣是不可信資料，照現有路徑交給翻譯（翻譯提示已把它當資料）。

## 三、方案比較：HTTP 請求放哪一邊

| | (A) worker 裡加 `HaasEngine` | (B) worker 只切段，Node 送 Haas |
|---|---|---|
| 協定 | 不變（result／error／transcribing 照舊） | 要新增「段落音訊」訊息，每段 base64 經 stdout 回 Node（5 秒段約 213 KB） |
| Node 管理器 | 單段時限、背壓、卡死偵測、崩潰重啟全部沿用 | 「在轉文字」的計時與配對要搬到 Node 重做一份 |
| 改動量 | worker 約 90 行、管理器約 45 行 | worker 約 40 行、Node 約 150 行，且動到管理器最敏感的計時邏輯 |
| HTTP 在哪 | Python `urllib`（標準庫） | Node `http`（已有 llama-server 的先例） |
| 風險 | `urllib` 預設會讀系統代理設定，必須明確關掉（見五之 3） | 協定與計時改動大，回歸面廣 |

**選 (A)**。理由：現有的時限、背壓、落後丟舊、開發用存檔都以「worker 自己轉完一段」為前提，(A) 讓這些完全不用動；(B) 的好處只有「HTTP 用 Node 寫」，換來的是重寫最容易出錯的那一塊。

選 Haas 時 worker **不載入 Whisper 模型**（不佔顯示卡記憶體、約 1–2 秒就緒），但仍需要現有的 venv：Silero VAD 來自 `faster_whisper.vad`，`numpy`、`onnxruntime` 也照用。

## 四、設定

`config.json` 的 `live` 多三個鍵：

| 鍵 | 預設 | 誰能改 | 驗證 |
|---|---|---|---|
| `asrEngine` | `'whisper'` | 設定頁、`/api/settings` | `'whisper'`｜`'haas'`（常數 `LIVE_ASR_ENGINES`）。注意既有的 `live.engine` 是「翻譯」引擎（claude｜plamo），兩者無關 |
| `haasUrl` | `'http://127.0.0.1:8080'` | **只能手動改 config.json**（同 `pythonPath`：`/api/settings` 不接受，設定頁唯讀顯示） | 見五之 1 |
| `haasModel` | `'Haas-ja-v1.0'` | 只能手動改 config.json | `^[A-Za-z0-9._-]{1,64}$` |

`haasUrl` 不開放設定頁修改的理由：持有通行碼的程式若能改它，就能把直播的聲音導到本機另一個埠上的程式；一般使用者也不需要改（speech.cpp 預設就是 8080）。

舊的 config.json 沒有這三個鍵 → 載入時補預設值（現有的補鍵機制）。

## 五、安全與隱私

1. **位址驗證**（`live-haas.js` 的 `validateHaasUrl`，config 載入與 worker 啟動各驗一次）：
   - 只收 `http://`；主機只收字面的 `127.0.0.1`、`[::1]`、`localhost`；其他（含 `0.0.0.0`、區網 IP、任何網域名、`127.0.0.2`、十進位／十六進位寫法的 IP）一律拒絕。
   - `localhost` 在驗證時就**改寫成 `127.0.0.1`** 再存、再傳給 worker：之後完全不做名稱解析，hosts 檔或 DNS 把 localhost 指到別處也影響不到。
   - 不可帶帳密、查詢字串、片段；路徑只能是空或 `/`；埠 1–65535 且不可等於伺服器自己的埠。
2. **worker 再驗一次**：啟動參數 `--engine haas --haas-url … --haas-model …`，worker 自己再跑同樣的規則（不相信呼叫端），不合格 → `fatal`。
3. **請求寫法**（worker）：
   - `urllib.request.build_opener(ProxyHandler({}), 不跟隨轉址的 handler)`：**明確不走任何代理**（`urllib` 預設會讀環境變數與 Windows 的系統代理設定，否則音訊可能被送到代理）；收到 3xx 當成失敗，不跟隨。
   - 逾時：一般請求 5 秒；啟動暖機那一次 30 秒（第一次含載入模型）。Node 端既有的單段時限 15 秒是最後一道。
   - 回應最多讀 64 KB；JSON 解析失敗、沒有 `text` 欄位都算失敗；文字去頭尾空白、超過 2000 字截斷。
   - 音訊在記憶體裡包成 16 kHz 單聲道 WAV（`io.BytesIO`），**不建立任何檔案**。
4. **log**：只記事件、毫秒、錯誤代碼；不印文字、不印位址以外的內容。
5. **殘餘風險（寫進檔頭說明）**：如果本機有別的程式搶先聽 8080，音訊會送給它。啟動時用 `/v1/models` 確認回應裡有設定的模型名，能擋掉「剛好有別的服務」的情況，擋不了刻意偽裝的本機程式——這和使用者在自己電腦上執行惡意程式是同一個信任邊界。
6. worker 檔頭的「隱私」段補上：選 Haas 時，切好的段落會以 HTTP 送到本機回送位址上使用者自己執行的服務。

## 六、worker（`live/whisper_worker.py`）

- `parse_args` 多 `--engine`（`whisper`｜`haas`，預設 `whisper`）、`--haas-url`、`--haas-model`。
- 新類別 `HaasEngine`，和 `Engine` 同一個介面：
  - `load()`：`GET /v1/models`（2 秒逾時）→ 連不上 `fatal HAAS_UNAVAILABLE`；回應裡找不到 `haasModel`（比對大小寫完全相同）→ `fatal HAAS_MODEL_MISSING`；再送一次 0.5 秒的暖機音訊（30 秒逾時）。
  - `transcribe(audio, language=None)`：包 WAV → `POST /v1/audio/transcriptions`（multipart：`model`、`response_format=json`、`language=ja`、`file`）→ 回 `(text, 'ja', 1.0, None, None)`。`language` 參數忽略。
  - `device = 'haas'`、`compute = None`、`supported()` 回 `{'ja'}`。
  - 連續 3 段失敗（連不上、逾時、回錯）→ `fatal HAAS_UNAVAILABLE` 後結束（交給 Node 決定退回或報錯）；單段失敗照現有路徑吐 `error`。成功一次就把計數歸零。
- `main()`：`--engine haas` 時跳過 `download_model`、`register_cuda_dlls`、`Engine.load`；Silero VAD 的載入與切段完全不變。`ready` 訊息的 `device` 是 `'haas'`。
- `transcribe_segment` 不用改：重轉條件要求 `engine.device == 'cuda'`，`'haas'` 自然不會重轉。
- result 訊息多一個欄位 `engine`（`'whisper'`｜`'haas'`）；`whisperMs` 欄位名保留（意思是「辨識耗時」，改名會動到 Node 與 log 的既有欄位）。
- 開發用存檔開關（`IMT_ASR_DUMP_DIR`）：行為不變，`segments.jsonl` 每行多記 `engine`。

## 七、Node 端

### `live-haas.js`（新檔，約 70 行）
- `validateHaasUrl(value, serverPort)`：回正規化後的位址或丟錯。
- `probe(url, model, { timeoutMs = 1000 })`：`GET /v1/models`，回 `{ reachable, modelFound }`；結果快取 5 秒。只給設定頁的狀態顯示用；用 Node `http`、不走代理（`agent: false`、不讀代理環境變數）。

### `live-whisper.js`
- `start()`：依「這次要用的引擎」組啟動參數。Whisper 時參數與現在逐字相同；Haas 時多帶三個參數。
- `FATAL_CODES` 加 `HAAS_UNAVAILABLE`、`HAAS_MODEL_MISSING`。
- 新的內部狀態 `engine`（實際在跑的引擎）與 `fallback`（`null` 或原因代碼）；`getStatus()` 一併回。
- **退回 Whisper**（見九之決定 1，建議採用）：收到 `HAAS_*` 的 fatal → 不進 error 狀態，改以 Whisper 重新啟動一次，記 `event=asr-fallback reason=<代碼>`，`fallback` 設成該代碼。退回後維持到 worker 停掉為止（閒置釋放、設定變更、使用者按「立即釋放」）；下次啟動再試 Haas。
- `onConfigChange`：`asrEngine`／`haasUrl`／`haasModel` 改了 → 和改 `whisperModel` 一樣停掉 worker，下次有音訊用新設定啟動。
- `handleMessage` 的 `ready`／`device`：接受 `device: 'haas'`。

### `live.js`
- **這個會話用哪個引擎**（見九之決定 2，建議採用）：設定是 `haas`、而頻道語言清單（`languages`，腳本由頻道標籤推得）非空且不含 `ja` → 這個會話用 Whisper；其餘照設定。清單可能在會話中途才出現，所以每個會話最多換一次。換引擎＝請管理器以另一個引擎重啟 worker（和改模型同一條路）。
- **短雜字過濾**（見九之決定 3，建議採用）：只在 Haas 產生的結果上套用——段長 < 2 秒，且文字去掉標點、符號與空白後 ≤ 3 個字 → 丟掉（不翻、不出字幕、不進上下文），記 `event=drop-short-noise audioMs=<n> chars=<n>`（不含文字）。內部選項 `dropShortNoise`（預設開，測試可覆寫）。
- 既有語言機制在 Haas 模式：結果永遠是 `ja`，`languages` 重轉、`languageLock`、`dropOffLang` 都不會觸發，不需要關，也不用改。
- `event=sentence` 的 log 多一個欄位 `asr=whisper|haas`。
- 檔頭說明補一段「辨識引擎」。

### `config.js`／`server.js`
- `config.js`：`LIVE_ASR_ENGINES`、三個新鍵的預設與驗證；`haasUrl`、`haasModel` 加進「只能從 config.json 讀、任何更新都保留原值」的清單。
- `server.js`：`/api/status` 的 `whisper` 摘要多 `engine`、`fallback`；另加 `haas: { url, reachable, modelFound }`（只在 `asrEngine === 'haas'` 時探測）。

## 八、設定頁（`settings.html`）

直播字幕分頁，在「語音辨識模型」上面多一列：

- 標題「辨識引擎」；下拉兩個選項：「Whisper（多國語言）」「Haas-ja（只有日文，較快）」。
- 選 Haas 時下方說明（白話，三種介面語言都要有）：
  - 「只聽得懂日文。要先自己開著 speech.exe serve haas-ja-v1.0，沒開的話這次會改用 Whisper。」
  - 狀態一行：「Haas 服務：已連上」／「Haas 服務：連不上（位址 http://127.0.0.1:8080）」／「連上了，但找不到模型 Haas-ja-v1.0」。
  - 位址與模型名唯讀顯示，附「要改請編輯 config.json 的 live.haasUrl／live.haasModel」。
- 「語音辨識模型」那一列在選 Haas 時說明改成「退回 Whisper、或不是日文的頻道時用這個模型」。
- 語音辨識狀態列：顯示實際在跑的引擎；有 `fallback` 時多一句「Haas 連不上，這次改用 Whisper」。
- 舊伺服器沒有 `asrEngine` 鍵 → 整列藏起來（沿用現有「沒有這個鍵就藏」的寫法）。

## 九、要使用者決定的三件事（各附建議）

1. **Haas 沒開或中途斷線時怎麼辦**
   - a（建議）：自動改用 Whisper。字幕照常出，只是晚幾秒（載入 Whisper 模型）且會佔顯示卡記憶體；設定頁狀態列寫明原因。本機運算，不花額度。
   - b：停下來顯示錯誤，請使用者去開 speech serve 或到設定頁改回 Whisper。要改腳本才有專屬的錯誤文字（不改的話只會顯示通用的「重試中」）。
2. **頻道明顯不是日文（頻道標籤推得的語言不含日文）時**
   - a（建議）：這個頻道自動用 Whisper。選 Haas 的意思變成「日文台用 Haas，其他台用 Whisper」。沒有標籤的頻道照選的走。
   - b：照選的走。英文、韓文台會得到亂七八糟的日文，使用者得自己到設定頁切回去。
3. **Haas 的短雜字（只有音樂的短段吐出「ピンポン」「うん。」）要不要丟**
   - a（建議）：丟「不到 2 秒且 3 個字以內」的段。用第二輪兩份樣本重算的結果：
     - 遊戲直播 39 段：Whisper 認成外語的 10 段裡丟掉 7 段雜字（ここ、ふっ、ピンク、くん、あたく、うん、はい）；漏掉 2 段（ピンポン 4 個字、2.5 秒的「うわ!」），另 1 段 Haas 本來就回空字串。誤丟 3 段真的應答（うん、よし、ねっ）。
     - 新聞 51 段：丟 4 段，其中 2 段是雜字（hc、だ），2 段是句子被切開的碎片（を行い、9月）——這是代價，「9月」這種有資訊的短段會不見。
     - 門檻不取 4 個字：多擋到「ピンポン」，但新聞會多丟「各隊員に」「中継です」、遊戲多丟「すみかを」。
   - b：不丟。有背景音樂的遊戲直播大約每 10 秒冒一句沒意義的短字幕（84 秒 8 句）。

## 十、測試

單元／整合（都不連真的 speech.cpp）：
- `live-haas.js`：位址驗證——接受 `http://127.0.0.1:8080`、`http://[::1]:8080`、`http://localhost:8080`（存成 127.0.0.1）；拒絕 https、區網 IP、網域名、`127.0.0.2`、`0.0.0.0`、帶帳密、帶路徑／查詢、埠等於伺服器埠、十進位 IP 寫法。
- `config.js`：三個新鍵的預設、驗證、`/api/settings` 改不到 `haasUrl`／`haasModel`、舊檔補鍵。
- worker（`test/live-worker.test.js`＋假的本機 HTTP 伺服器）：
  - 啟動：服務沒開 → `fatal HAAS_UNAVAILABLE`；模型名不在清單 → `fatal HAAS_MODEL_MISSING`；正常 → `ready device=haas`，而且沒有載入 Whisper 模型（假模組記錄有沒有被建構）。
  - 轉一段：送出的請求是 multipart、欄位齊全、檔案是合法的 16 kHz 單聲道 WAV；結果 `language='ja'`、`engine='haas'`。
  - 不跟隨轉址（假伺服器回 302 → 這段失敗，沒有第二個請求）；設了 `HTTP_PROXY` 環境變數也不走代理；回應超過 64 KB、不是 JSON、沒有 text → 失敗。
  - 連續 3 段失敗 → fatal；中間成功一次 → 計數歸零。
  - 非回送位址的 `--haas-url` → fatal，且沒有送出任何請求。
  - `--engine whisper`（或不帶）→ 啟動流程與訊息和現在逐位元相同。
- `live-whisper.js`：依引擎組參數；`HAAS_*` fatal → 退回（以 Whisper 重啟一次、狀態帶 `fallback`、不進 error）；退回後 worker 停掉再啟動會重試 Haas；改設定會停 worker。
- `live.js`：頻道語言不含 ja → 用 Whisper，含 ja 或沒有清單 → 照設定，每個會話最多換一次；短雜字過濾（門檻兩側、只套用在 Haas、開關關掉不丟、log 不含文字、被丟的不在 poll 結果裡）；`event=sentence` 帶 `asr`。
- `server.js`／設定頁：狀態摘要欄位；選項切換會存；三種介面語言的字串都有；舊伺服器沒有鍵時整列隱藏。

真機（使用者的 Edge，截圖逐張看）：
- 日文新聞台、日文遊戲直播（有背景音樂）各看 3 分鐘：字幕出字、延遲體感、有沒有雜字。
- 看到一半把 speech serve 關掉：字幕幾秒後接回（決定 1 選 a 時），設定頁狀態列顯示原因。
- 英文台（有頻道語言標籤）：自動用 Whisper（決定 2 選 a 時）。
- 設定切回 Whisper：行為回到現在的樣子。

## 十一、分階段與改動量

| 階段 | 內容 | 估計 |
|---|---|---|
| 1 | 伺服器端：設定鍵與驗證、`live-haas.js`、worker 的 `HaasEngine`、管理器的引擎參數與退回、`live.js` 的引擎選擇與短雜字過濾、狀態摘要。用手動改 config.json 做真機驗收 | 程式約 280 行、測試約 350 行 |
| 2 | 設定頁：下拉、說明、狀態、三種介面語言 | 約 70 行＋測試約 60 行 |
| 3（決定 1 選 b 才需要，或之後想在字幕視窗提示「這次改用 Whisper」時） | 腳本：錯誤代碼對照與文字。版本號排在行內重排（0.15.17 起）之後，動工時再定 | 約 20 行＋測試 |

階段 1、2 不動腳本，不需要升腳本版本。

回退：設定頁把辨識引擎切回 Whisper 即可（worker 自動以 Whisper 重啟）；程式層面三個新鍵都有預設值，舊設定檔不受影響。

## 十二、還不知道的事

- Haas 在長時間常駐下的穩定性、記憶體用量沒量過（兩輪各只跑幾分鐘）。
- speech.cpp 同時收兩個請求會怎樣沒試過；worker 是一段一段送，正常不會同時。
- 單次請求偶發 2 秒以上的原因不明（可能是顯示卡被 Whisper 佔用時的排程）；選 Haas 後 Whisper 不載入，可能就不再出現，要真機看。
- Haas 掉段首幾個字的頻率在不同節目類型下沒有統計。

## 審查紀錄

（尚未送審）

## 使用者決定（2026-12-09，報告 A76～A79）——以此為準，上文與此不同的地方作廢

1. **A76＝b：Haas 沒開或中途斷線時，停下來顯示錯誤，不自動改用 Whisper。**
   - 啟動時連不上（`HAAS_UNAVAILABLE`）、找不到模型（`HAAS_MODEL_MISSING`）、連續 3 段失敗：直播字幕停在錯誤狀態，不載入 Whisper 模型。
   - 因此「階段 3：腳本的專屬錯誤文字」變成必做（白話寫明「Haas 沒開：請先啟動 speech serve，或到設定頁把辨識引擎改回 Whisper」），腳本版本號屆時與同伴協調。
2. **A77＝b：頻道標籤顯示不是日文時，一律照設定走。** 不做「非日文頻道自動用 Whisper」。設定頁的說明要寫明：選 Haas 時非日文直播會出亂七八糟的日文，要自己切回 Whisper。
3. **A78＝b：Haas 在只有音樂的片段吐出的短雜字不丟。** 不加「不到 2 秒且 3 個字以內」的過濾（會誤丟真的應答：うん、よし、ねっ）。
4. **A79＝a：`live.haasUrl`、`live.haasModel` 只能手動改 config.json，設定頁只顯示、不能改。**
   - 為什麼不選 b（設定頁可改）——使用者要求寫下來，免得以後忘記：設定頁的寫入端點（PUT /api/settings）只要有通行碼就能呼叫。若位址可以從那裡改，任何拿到通行碼的程式（或被誘導的腳本）都能把直播的聲音改送到這台電腦上別的連接埠——即使只收本機位址，本機上搶聽某個埠的程式就能收到音訊。只能改檔案的話，要改位址得先有這台電腦的檔案寫入權，門檻高一級。
   - 同一段說明要寫進 `config.js` 這兩個欄位旁的註解，以及設定頁唯讀欄位的提示文字（白話一句）。
   - 以後若要改成設定頁可改，至少要先做到：改位址時要求在設定頁另外確認一次、啟動時核對 `/v1/models` 的模型名，並重新評估本機搶埠的風險。

## Codex 審計畫第 1 輪（needs-attention，0 high、3 medium；全部採納，以本段為準）

1. **切換引擎時清掉會話的語言狀態**。前面寫「Haas 結果永遠是 ja，所以 `dropOffLang`、`languageLock` 不會觸發」不對：
   `onSettingsChange` 只重啟 worker、不清會話的 `longLangs`；同一個會話先用 Whisper 累積了非日文的主要語言再切到 Haas，`offLang` 會把短的日文結果丟掉；反過來切回 Whisper 也會被 Haas 累積的 ja 影響；`languageLock` 開著時連續兩筆 ja、機率 1.0 也會觸發固定。改成：
   - 引擎一換（設定改了、或退回／停下後重啟成不同引擎）就清掉這個會話的 `longLangs`、語言固定狀態、重轉相關的暫存。
   - Haas 產生的結果**直接略過** `dropOffLang`、`languageLock`、`languages` 重轉這三段判斷（它不做語言辨識，這些判斷對它沒有意義），也不寫進 `longLangs`。
   - 測試：同一個會話 Whisper → Haas → Whisper 來回切，短日文句不被誤丟、切回後主要語言重新累積。
2. **「沒選 Haas 時逐位元不變」維持，新欄位只在 Haas 路徑出現**。前面「result 訊息一律多 `engine`」「`segments.jsonl` 每行多記 `engine`」「sentence log 一律多 `asr=`」和設計前提第 2 點衝突，改成：
   - worker 的 result 訊息、存檔的 `segments.jsonl`：只有 Haas 產生的才帶 `engine: 'haas'`；Whisper 的不帶，和現在一模一樣。Node 把沒有 `engine` 的結果當成 Whisper。
   - `event=sentence` 的 log：只有 Haas 的句子多 `asr=haas`；Whisper 的那一行不變。
   - 測試「`--engine whisper`（或不帶）→ 啟動流程與訊息和現在逐位元相同」照原樣保留。
3. **暖機失敗要有自己的結局**。`load()` 裡模型清單查得到、但暖機請求逾時／回錯／回應格式不對時：立刻 `fatal HAAS_UNAVAILABLE`（訊息分類寫 `warmup`）結束、**不發 `ready`、不載入 Whisper**；不可以落到 `main()` 現有的一般例外處理（那會變成 `WHISPER_LOAD_FAILED`，使用者會看到 Whisper 載入錯誤）。「連續 3 段失敗」的規則只管 `ready` 之後的辨識。照使用者決定 A76=b，Node 收到後停下來顯示錯誤、不自動改用 Whisper。
   - 測試：模型清單正常但暖機逾時、回 500、回應不是 JSON／沒有 text 三種，都得到 Haas 專屬的 fatal、沒有 `ready`。

## 階段 1 實作紀錄（分支 imt-haas；和上文不同的地方）

做了：`live-haas.js`（位址／模型名驗證、狀態探測）、`config.js` 三個鍵、worker 的 `HaasEngine`、管理器依引擎組參數、`live.js` 的語言狀態處理、`/api/status` 摘要；測試不連真的 speech.cpp。照使用者決定沒做的：退回 Whisper、依頻道語言換引擎、過濾短雜字。

和計畫不同、或計畫沒寫到的地方：

1. **位址一定要寫埠**（`http://127.0.0.1:8080`；不寫埠＝不合規則）。計畫只說「埠 1–65535」，沒說省略時怎麼辦；一律要寫比較不會誤會。
2. **沒有 `fallback` 欄位**（不退回就用不到）。`/api/status` 的 `whisper` 多 `engine`（「立即釋放」的回應也有）；`haas` 摘要除了 `url／reachable／modelFound` 另帶 `model`（位址與模型名不在 `/api/settings` 裡，設定頁只能從這裡拿來顯示）。
3. **worker 不檢查「埠不可等於伺服器的埠」**（它不知道伺服器的埠）；這一條只在 Node 端（config 載入、管理器啟動前）檢查。副作用：把伺服器的埠改成和 `haasUrl` 同一個時，設定會被拒絕、錯誤指向 `live.haasUrl`。
4. **連續第 3 段失敗的那一段**以 `WHISPER_CRASHED` 回報（worker 在轉那段時送 fatal 後結束），不是 `WHISPER_TRANSCRIBE_ERROR`；前兩段照舊是 `WHISPER_TRANSCRIBE_ERROR`。
5. **停在 `HAAS_*` 錯誤後 `/chunk` 不會自己重試**：要重新 `/start`（使用者把字幕關掉再開），或到設定把引擎改回 Whisper（同一個會話會接著用 Whisper）。腳本目前沒有這兩個代碼的專屬文字（階段 3）。
6. **config.json 裡寫了不合規則的 `haasUrl`／`haasModel` → 伺服器啟動時就報錯**（和其他不合法的設定值一樣），不是等到開直播字幕才報。
7. **`/api/status` 在選了 Haas 且服務沒回應時最多多等 1 秒**（結果快取 5 秒）。
8. 暖機音訊是 0.5 秒的單音（沒有前面的 1 秒靜音）。
9. 新的 log：`event=asr-switch reason=config|result`（清語言狀態）、`event=haas-config-invalid`；Haas 的空結果那一行尾巴多 `asr=haas`。
10. Haas 模式仍可能回報 `WHISPER_DEPS_MISSING`（切句要用的 venv 套件不在時）。

真機驗收前要手動做的事：`speech serve Haas-ja-v1.0` 開著（預設 8080）；`config.json` 的 `live.asrEngine` 改成 `"haas"`（位址、模型名用預設值就不必寫）；伺服器要重開才會載入新程式。

## 階段 2、3 實作紀錄（分支 imt-haas；和上文不同的地方）

階段 2（設定頁）：直播字幕分頁在「翻譯模型」與「語音辨識模型」之間多一列「辨識引擎」下拉（存 `live.asrEngine`）；選 Haas 時下面多注意事項、服務狀態一行、唯讀的位址與模型名、為什麼不能在這裡改。

1. 說明裡的指令寫 `speech.exe serve Haas-ja-v1.0`（大寫 H）：speech.cpp 的模型名分大小寫，和 `config.js` 的註解、預設的 `haasModel` 一致；上文第八節寫的小寫版本作廢。
2. 服務狀態多一種「還沒讀到狀態」：`/api/status` 只在設定是 Haas 時才回 `haas`，剛切過去、讀不到伺服器、舊回應都畫成這一句（不留上一次的狀態）。
3. 位址與模型名只來自 `/api/status` 的 `haas`；設定頁的程式完全不出現 `haasUrl`／`haasModel` 這兩個鍵名（測試擋）。
4. 「語音辨識模型」的說明：選 Haas 時換成「選 Haas-ja 時用不到；切回 Whisper 時用這個模型」（A76=b 沒有退回，上文「退回 Whisper 時用」作廢）。
5. 語音辨識狀態列前面標實際在跑的引擎（`Whisper`／`Haas-ja`，取 `/api/status` 的 `whisper.engine`；舊伺服器沒有這一欄就不標）。沒有另外做「這次改用 Whisper」那一句（沒有退回）。
6. 設定頁沒有為 Haas 加「腳本版本太舊」的提示：舊腳本選了 Haas 而服務沒開時，字幕視窗只會一直顯示通用的「稍後自動重試」。

階段 3（腳本 0.15.27）：`LIVE_ERROR_KEYS` 加 `HAAS_UNAVAILABLE`→`liveHaas`、`HAAS_MODEL_MISSING`→`liveHaasModel`（三語）。

1. 兩個代碼列為「終止」：停止擷取、送 `/stop`、顯示專屬提示，不自動重開。原因：伺服器停在 `HAAS_*` 後同一個會話的 `/chunk` 不會重試（階段 1 第 5 點），不列為終止的話腳本會一直送音訊、一直顯示「稍後自動重試」。
2. 恢復方式：使用者再開一次直播字幕（新的 `/start`；伺服器端距上次失敗至少 5 秒才真的重試 Haas，太快再按會立刻再看到同一句提示），或到設定頁把辨識引擎改回 Whisper 後再開。
3. `HAAS_UNAVAILABLE` 的提示寫「連不上 Haas」而不是「Haas 沒開」：位址設錯、暖機失敗、中途連續失敗也是這個代碼。
4. `SHELL_NEEDED` 維持 1、外殼沒動：這一版仍不需要重裝腳本（載入器自動更新就拿得到）。
