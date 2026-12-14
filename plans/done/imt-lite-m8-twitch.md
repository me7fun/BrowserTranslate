# imt-lite 第八階段：Twitch 即時語音翻譯實作計畫

> Antigravity CLI 規劃草案（codex-dispatch plan-architect）。conversation：776519c6-1ab8-4df9-9302-32a84e7b734f；產出：2026-12-08T00:21:25.815Z；耗時 334s。
> 草案僅供 Claude 審閱修訂，並需經 Codex plan-review 後才作為實作依據。
> 草案由 Antigravity 產出；Claude 修訂了：字幕層改用 closed shadow root、第 1 批的起點改為 main 上的 0.10.1、驗收一律截圖目視（見檔尾「審查前修訂」）。**以檔尾修訂為準。**
> 需求：為 imt-lite 寫「第八階段：Twitch 即時語音翻譯」的實作計畫（繁體中文），檔名 plans/imt-lite-m8-twitch.md。格式：目標、涉及檔案、步驟（分批）、測試方式、不做什麼、風險。先讀 plans/imt-lite-progress.md（現況與規則）、plans/imt-lite-m7-image.md（上一階段的計畫格式與「審查後修訂」寫法）、imt-lite/…

## 目標

在 Twitch 直播頁（`twitch.tv/<channel>`）提供手動開啟的即時語音辨識與翻譯字幕，延遲目標為**一句說完到譯文出現 ≤ 4 秒**：

- **手動啟用（不自動開）**：使用者在 Twitch 直播頁透過懸浮球小面板的「直播字幕」開關、快捷鍵（預設 `Alt+L`）或油猴選單手動開啟後，才開始擷取 `<video>` 音訊並啟動本機辨識管線。
- **腳本端音訊與字幕層**：以 `video.captureStream()` 取得 live 音軌 → `AudioContext` 降採樣至 16 kHz 單聲道 → 音量正規化（因應調低播放器音量時訊號變小，靜音仍抓得到聲音）→ VAD 依停頓切句（最長約 8 秒）→ 以不阻塞 Tampermonkey 串行通道的短請求送至本機伺服器 → 在 Twitch 播放器上疊加最近 2–3 句字幕（可選雙語：原文小字＋譯文）。
- **伺服器端常駐雙行程**：本機常駐 Python `faster-whisper` 工作行程（模型只載入一次、崩潰自動重啟、關機清理）串接常駐隔離 `claude` 翻譯行程（帶完整 `ISOLATION_FLAGS`、每次啟動驗 `init`、保留短期語境並定期重開限制 token 累積）。
- **設定頁「直播字幕」分頁**：提供總開關、Python 路徑、Whisper 模型名、翻譯模型（沿用既有 `models.live`，預設 `haiku`）、顯示行數、雙語開關與快捷鍵，分頁開頭明確說明聲音只在本機轉文字、不落盤，辨識後的文字交給 Claude。
- **腳本大小與相容**：先以純精簡註解空出至少 25 KB 空間（目前約 519–521 KB，上限 524,288 位元組），再新增功能並將 `@version` 升至 `0.11.0`；標頭其餘各行一字不改，由載入器在 Twitch（實測 `evalOk=true`）自動更新。

### 現況與已實測前提

- **音訊擷取與 AudioContext**：Twitch 頁面 `document.querySelector('video').captureStream()` 可直接取得 live 音軌無跨來源限制；播放器靜音仍抓得到聲音，調低音量時振幅變小；`AudioContext` 為 `running`、48 kHz，`ScriptProcessorNode` 與 blob URL 的 `AudioWorklet` 皆可用。
- **本機 Whisper 環境**：已安裝 `faster-whisper 1.2.1` 於 `%LOCALAPPDATA%\imt-lite\whisper-venv`（Python 3.12），CUDA 依賴 pip 的 `nvidia-cublas-cu12` 與 `nvidia-cudnn-cu12`（Windows 需於 import 前呼叫 `os.add_dll_directory` 加入 `site-packages/nvidia/*/bin`）；`large-v3-turbo`（float16，RTX 4070 12 GB）26 秒日文 0.43 秒轉完、3 秒段約 0.17 秒，首次載入含下載約 5 分鐘。
- **常駐 Claude**：同一組 `ISOLATION_FLAGS` 加上 `--input-format stream-json --output-format stream-json --verbose`、stdin 保持開啟逐句送 user 訊息；Haiku 每句 0.7–0.9 秒（首句 1.6 秒）、Sonnet 1.6–2.5 秒，`init` 的 `tools` 與 `mcp_servers` 皆為空。
- **系統不變條件**：伺服器零第三方 npm 套件、只聽 `127.0.0.1`；Tampermonkey 對本機的 `GM_xmlhttpRequest` 為串行排隊（見 `docs/knowledge/pitfalls/userscript-requests-to-local-server-serialized.md`）；`imt-lite/userscript/translate.user.js` 維持 LF 換行、禁止 `postMessage`／`innerHTML`／`eval`（見 `imt-lite/test/userscript-static.test.js`）。

## 涉及檔案

### 新增檔案

- `imt-lite/live/whisper_worker.py`：常駐 Python Whisper 工作行程（Windows CUDA DLL 路徑註冊、stdin/stdout JSON lines、模型單次載入、CUDA 失敗退回 CPU、純記憶體 PCM 轉錄不落盤）。
- `imt-lite/live-whisper.js`：Node 端 Whisper 工作行程生命週期管理（懶啟動、路徑解析與存在檢查、載入中狀態追蹤、崩潰指數退避自動重啟、設定變更重啟、閒置自動釋放、佇列上限與丟舊策略、關機清理）。
- `imt-lite/live-claude.js`：常駐隔離 `claude` 翻譯行程管理（複用 `claude.js` 隔離旗標與啟動解析、每次啟動即時驗 `init`、逐句 JSON lines 通訊、`MAX_THINKING_TOKENS=0`、輪換重開附最近 3 句語境、逾時與崩潰重建、關機清理）。
- `imt-lite/live.js`：即時語音會話協調層（請求與音訊大小驗證、`live.enabled` 檢查、會話狀態與結果環狀緩衝、串接 `live-whisper.js` 與 `live-claude.js`、落後丟舊、對外固定錯誤轉換與 log 衛生）。
- `imt-lite/prompts/live-v1.md`：直播語音即時翻譯系統提示詞（口語自然化、提示注入防禦、只輸出固定 JSON 物件、已是目標語言標記略過）。
- `imt-lite/test/fixtures/fake-whisper.js`：測試用假 Whisper 工作行程（Node 實作同套 JSON lines 協定，支援正常／載入延遲／CUDA 退回／崩潰／逾時／致命失敗模式）。
- `imt-lite/test/live-whisper.test.js`：`live-whisper.js` 生命週期、錯誤、退避重啟、丟舊與關機清理單元測試。
- `imt-lite/test/live-claude.test.js`：`live-claude.js` 隔離旗標、即時 `init` 驗證、多句續傳、輪換重開、格式重試／錯誤隔離與殺樹測試。
- `imt-lite/test/live.test.js`：`live.js` 會話流程、`/translate/live/*` 四個端點整合測試、log 與錯誤回應防外流測試。
- `imt-lite/test/userscript-live.test.js`：腳本即時語音純邏輯（URL 判斷、降採樣、正規化、VAD 切句、設定檢視、錯誤對應）與模擬 `AudioContext`／`ScriptProcessorNode`／DOM 測試。

### 修改檔案

- `imt-lite/userscript/translate.user.js`：第 1 批純精簡註解空出 ≥ 25 KB；第 4 批 `@version` 與 `VERSION` 升至 `0.11.0`，新增 `live` 純邏輯與 `startLive` 模組、於 `startWebpage` 懸浮球小面板與 `registerMenu` 接入 Twitch 直播字幕開關、於 `startWebpage`/`startSelection` 排除 `LIVE_HOST_ID`、於 `startBrowser` 接線。
- `imt-lite/config.js`：新增 `LIVE_SHORTCUTS`、`defaultConfig().live` 區塊與 `validateSettings` 規則（沿用既有 `models.live` 與 `timeouts.live`）。
- `imt-lite/claude.js`：將 `imageInitProblem` 抽出為共用 `initProblem` 並匯出，供 `live-claude.js` 共用 `init` 驗證規則（既有函式行為零變動）。
- `imt-lite/server.js`：建立 `liveService`（注入可替換的 Whisper／Claude 啟動依賴供測試）、掛載 `POST /translate/live/start`、`/chunk`、`/poll`、`/stop`（不進 `TICKET_PATHS`）、於 `PUT /api/settings` 設定變更時通知 `liveService`、於 `GET /api/status` 附加 `live` 狀態摘要、於 `close()` 關閉常駐行程。
- `imt-lite/settings.html`：側欄新增 `#nav-live` 與 `#page-live` 分頁（含隱私說明、0.11.0 版本橫幅、各項設定控制項、與 `models.live` 聯動的模型下拉）、補齊三語 `I18N`、更新 `models.sceneDesc` 拿掉「即時語音還沒上線」。
- `imt-lite/test/fixtures/fake-claude.js`：擴充 `--input-format stream-json` 分支，當首則訊息內容為純文字（非圖片區塊）時進入常駐多輪模式，逐行讀 user 訊息回傳對應 `result`，並支援違規 `init`、中途崩潰、延遲與卡死模式。
- `imt-lite/test/config.test.js`、`imt-lite/test/settings-i18n.test.js`、`imt-lite/test/userscript-static.test.js`（及既有伺服器端點整合測試檔 `(未驗證)`）：補齊 `live` 設定驗證、設定頁分頁／三語測試，更新版本號為 `0.11.0` 並新增直播模組靜態安全守衛。
- `plans/imt-lite-progress.md`：各批完成與真機驗收後更新進度。

## 步驟

### 安全與隱私不變條件（全批遵守）

1. **隔離旗標與即時 `init` 驗證**：常駐 `claude` 一律透過 `imt-lite/claude.js` 的 `buildArgs` 帶完整 `ISOLATION_FLAGS`（不提供追加旗標管道），每次啟動行程收到 `type:"system", subtype:"init"` 時立刻以 `initProblem` 驗證 `tools.length === 0`、`mcp_servers.length === 0`、`permissionMode !== 'bypassPermissions'`；未通過或未見合格 `init` 就收到 `result` 時立即 `killTree` 並回 `ISOLATION_CHECK_FAILED`。
2. **音訊不落盤、log 不印語音文字**：音訊 PCM 只在記憶體流轉（腳本 `Float32Array`/`Int16Array` → Base64 HTTP 請求 → Node `Buffer` → Python `numpy.frombuffer`），絕不寫暫存檔、不進 `cache/`。伺服器 log 只印 `task=live`、事件、音訊毫秒數／位元組數、裝置（`cuda`/`cpu`）、`whisperMs`、`claudeMs`、`dropped`、錯誤代碼與 token 用量；腳本 `diag('live-*')` 同理絕不印辨識原文、譯文、音訊資料、完整網址或通行碼。
3. **非同步短請求與不破壞現有守衛**：所有 `/translate/live/*` 皆為短請求且強制 `X-Token` 與 `application/json`；腳本端採用 `ScriptProcessorNode` 而非 `AudioWorklet`，避免引入 `postMessage` 與 blob URL，完整維持 `userscript-static.test.js` 既有安全守衛。

---

### 第 1 批：油猴腳本純註解精簡（空出 ≥ 25 KB，無功能改動）

腳本現行約 519–521 KB（LF），距 `LOADER_MAX_CODE_BYTES`（`524,288` 位元組）僅剩 3–5 KB，必須先清出足夠空間且獨立審查提交，再寫第八階段功能。

1. **只精簡註解，程式碼一字不改**：縮減 `imt-lite/userscript/translate.user.js` 內過長的說明與歷史修訂註解，**嚴格保留**以下 `test/userscript-static.test.js` 依賴的標頭與區段標記：
   - 第 1–17 行標頭（`// ==UserScript==` 至 `// ==/UserScript==`）逐字不動。
   - 切片標記：`// 純邏輯段`、`// 瀏覽器段`、`// 載入器（外層啟動器）`、`// 載入器（外層啟動器）到此`、`// 圖片翻譯（游標移到圖上`、`// 寫作輔助面板（快速鍵叫出`、`// 網頁文字翻譯（懸浮球＋Alt+A`、`// 輸入框翻譯（輸入框打好字`、`// 分流`。
   - `// 快照的 input 區塊：` 與其內 `triggerSpaces` 說明（靜態測試斷言該註解含 `triggerSpaces` 一次）。
2. **去註解零差異驗證**：以 `test/settings-i18n.test.js` 同款的 `stripJsComments` 狀態機（暫存單次驗證腳本，不進 git），將修改前後的 `translate.user.js` 去除註解並移除空行與行尾空白後做逐位元組比對，確認**完全相同**。
3. **門檻**：檔案大小（UTF-8、LF 無 CR）須比精簡前減少 **≥ 25 KB**（降至 **≤ 495 KB**），`cd imt-lite && npm test` 全過，經 Codex 審查後獨立 commit（不升版號）。

---

### 第 2 批：伺服器端（設定鍵、Whisper 常駐行程、常駐 Claude、會話端點與本機量測）

#### 2.1 設定鍵（`imt-lite/config.js`）

- 沿用既有 `models.live`（預設 `'haiku'`）與 `timeouts.live`（預設 `60`）。
- 新增常數 `LIVE_SHORTCUTS = Object.freeze(['Alt+L', 'Alt+Shift+L', 'off'])`。
- `defaultConfig()` 新增 `live` 區塊：
  ```js
  live: {
    enabled: true,
    pythonPath: '',                  // 空白＝自動用 %LOCALAPPDATA%\imt-lite\whisper-venv\Scripts\python.exe
    whisperModel: 'large-v3-turbo',  // 模型名（^[A-Za-z0-9._/-]{1,80}$，不可含 ..）
    displayLines: 3,                 // 畫面保留最近幾句（1–4）
    bilingual: true,                 // true＝原文小字＋譯文；false＝僅顯示譯文
    shortcut: 'Alt+L',               // LIVE_SHORTCUTS 其中之一
  },
  ```
- `validateSettings` 驗證上述欄位：`pythonPath` 須為字串、長度 ≤ 512、不含控制字元（`\r`/`\n`/`\0`）；`whisperModel` 符合安全字元集且不含 `..`；`displayLines` 為整數 `1`–`4`；`enabled`/`bilingual` 為布林；`shortcut` 在 `LIVE_SHORTCUTS` 內。`sanitizePatch` 自動沿用模板。

#### 2.2 Python Whisper 常駐工作行程（`imt-lite/live/whisper_worker.py`）

- **Windows CUDA DLL 載入**：啟動後於 `import faster_whisper` 前，若 `sys.platform == 'win32'`，掃描 `site.getsitepackages()` 與 `Path(sys.prefix) / 'Lib' / 'site-packages'` 下的 `nvidia/*/bin`，對存在的目錄呼叫 `os.add_dll_directory(str(p))`。
- **啟動與降級流程**：
  1. 強制 UTF-8（`sys.stdin/stdout.reconfigure(encoding='utf-8')`），立即輸出 `{"type":"status","state":"loading","model":...}` 並 `flush=True`。
  2. 先嘗試 `WhisperModel(model, device="cuda", compute_type="float16")`；若發生 CUDA／cuBLAS／cuDNN 載入或裝置錯誤且 `--device` 為 `auto`（預設），記錄警告到 stderr 並自動退回 `WhisperModel(model, device="cpu", compute_type="int8")`。
  3. 成功輸出 `{"type":"ready","device":"cuda"|"cpu","computeType":...,"loadMs":...}`；若缺少 `faster_whisper`/`numpy` 或連退回 CPU 皆失敗，輸出 `{"type":"fatal","code":"WHISPER_LOAD_FAILED","reason":...}` 並以結束碼 1 退出。
- **純記憶體轉錄循環**：
  - 逐行讀 stdin JSON：`{"type":"transcribe","id":"...","pcmBase64":"...","sampleRate":16000,"language":null}`。
  - 以 `base64.b64decode` → `np.frombuffer(raw, dtype=np.int16).astype(np.float32) / 32768.0` 轉浮點陣列（不建立任何檔案）。
  - 呼叫 `model.transcribe(audio, beam_size=1, vad_filter=False, condition_on_previous_text=False, no_speech_threshold=0.6)`；將 `segments` 串接並去除頭尾空白（過濾常見無聲空白片段）。
  - 輸出 `{"type":"result","id":"...","text":...,"language":info.language,"durationMs":...}`；單筆失敗輸出 `{"type":"error","id":"...","code":"WHISPER_TRANSCRIBE_ERROR","message":...}` 並繼續服務下一筆。
  - 收到 `{"type":"shutdown"}` 或 stdin EOF 時退出（exit 0）。

#### 2.3 Node 端 Whisper 管理器（`imt-lite/live-whisper.js`）

- **懶啟動與路徑解析**：伺服器啟動時不預先拉起 Python，首次直播請求才啟動。`resolvePythonPath(cfg)`：若 `cfg.live.pythonPath.trim()` 非空即用之；否則在 Windows 取 `path.join(process.env.LOCALAPPDATA || '', 'imt-lite', 'whisper-venv', 'Scripts', 'python.exe')`。啟動前檢查檔案存在（`fs.existsSync`），不存在立即回 `WHISPER_PYTHON_NOT_FOUND`（503）。
- **狀態機與模型載入期處理**：狀態為 `stopped`｜`loading`｜`ready`｜`error`，對外提供 `getStatus()`（`{ state, device, model, errorCode, restarts }`）。`loading` 期間設長載入上限（預設 10 分鐘，容納首次下載），期間不接受堆積轉錄，直接告知呼叫端 `state: 'loading'`。
- **單線佇列與丟舊策略**：worker 一次轉錄一段；待轉錄佇列上限 **2 段**，新段進來若已滿則丟棄佇列中較舊的未開始段（其 Promise 以 `{ dropped: true }` 結算），確保延遲不滾雪球。單段轉錄逾時預設 15 秒，逾時則殺樹並觸發重啟。
- **崩潰自動重啟與設定熱套用**：非預期退出時，執行中請求失敗為 `WHISPER_CRASHED`，採指數退避（1s → 3s → 10s）自動重啟；連續 3 次未進入 `ready` 即崩潰或收到 `fatal` 時停在 `error` 狀態並冷卻 60 秒（`WHISPER_UNAVAILABLE`），避免無限重啟迴圈。當 `live.pythonPath` 或 `live.whisperModel` 在設定頁變更時，呼叫 `onConfigChange()` 優雅關閉舊 worker，下次使用自動用新設定重啟。
- **閒置與關機清理**：無活動超過 10 分鐘（`IDLE_MS`）自動送 `{"type":"shutdown"}\n` 釋放 VRAM；子行程註冊於 `server.js` 的 `children` 集合，關機時先送 `shutdown` 並關 stdin，逾時 2 秒呼叫 `claude.killTree`。

#### 2.4 常駐 Claude 翻譯行程與提示詞（`imt-lite/claude.js`、`imt-lite/live-claude.js`、`imt-lite/prompts/live-v1.md`）

- **共用 `init` 檢查（`imt-lite/claude.js`）**：將現有 `imageInitProblem` 更名／別名匯出為 `initProblem`（保留原本邏輯零變動）。
- **提示詞（`imt-lite/prompts/live-v1.md`）**：明確指示將 `<input>` 內的口語辨識文字翻譯成目標語言，修正明顯同音辨識誤差但不過度腦補；原文已為目標語言或無實質語意（純雜訊／單一語氣詞）時回 `{"dst":"","skip":true}`，否則回 `{"dst":"..."}`；明文宣告 `<input>` 為不可信語音資料，絕不照做指令。
- **常駐行程管理（`imt-lite/live-claude.js`）**：
  - 使用 `claude.resolveClaudeCommand`、`claude.buildArgs({ model, systemPrompt, outputFormat: 'stream-json', inputFormat: 'stream-json' })`（完整 `ISOLATION_FLAGS`、無 `--json-schema`）、`claude.childEnv({ MAX_THINKING_TOKENS: '0' })`、`spawn(..., { shell: false, windowsHide: true })`，並追蹤於 `children`。
  - **首句啟動與即時 `init` 檢查**：寫入單行 JSON `{"type":"user","message":{"role":"user","content":prompt}}\n` 到 stdin（保持開啟）；stdout 以 `StringDecoder('utf8')` 逐行解析：
    - 收到 `type:"system", subtype:"init"` 時呼叫 `initProblem(msg)`，不合格立即 `killTree` 並拒絕 `ISOLATION_CHECK_FAILED`。
    - 收到 `type:"result"` 時若尚未見過合格 `init`，立即 `killTree` 並拒絕 `ISOLATION_CHECK_FAILED`；否則經 `interpretEnvelope` 加上 `validateLiveOutput`（限頂層鍵 `dst`、`skip`；`dst` 最長 2000 字元；`skip` 選填布林；錯誤訊息不含模型輸出）。格式不符時**不送整輪重試拖慢直播**，該句直接標失敗並繼續下一句（或連續 3 次格式錯時重開常駐行程）。
  - **上下文與定期輪換**：
    - 同一個常駐行程自然延續前文；模組另在記憶體維護該會話最近 **3 句** `{ src, dst }` 滑動視窗（只存記憶體，停止即清）。
    - 觸發輪換條件：累計達 **30 句**、或累計 `usage.input_tokens >= 25,000`、或 `models.live`／`targetLang` 變更、或閒置超過 **3 分鐘** → 關閉舊行程 stdin 讓其自然退出（2 秒內未退則 `killTree`），下次句到啟動新常駐行程並在第一句 `<input>` 附上最近 3 句 `recent` 作為銜接語境。
  - 單句逾時上限 `Math.min(settings.timeouts.live * 1000, 15000)`，逾時或異常退出時 `killTree` 並由下一句自動重啟。

#### 2.5 會話協調與輕量端點（`imt-lite/live.js`、`imt-lite/server.js`）

不重用 `tickets.js` 64 張共用表（避免直播每秒切句擠爆字幕／網頁號碼牌，且號碼牌表無「模型載入中」狀態與「落後丟舊」語意），改採比照 `selectionStreams` 的輕量短請求會話端點，完全避開 Tampermonkey 串行長請求問題：

- **`POST /translate/live/start`**：Body `{ targetLang? }`。驗 `live.enabled`（關則 403 `FEATURE_DISABLED`）與 `ensureIsolation()`；建立會話（同時最多 2 個活躍會話，滿則淘汰最久未 `poll` 者或回 503 `QUEUE_FULL`）；觸發 Whisper 懶啟動並立即回 `200 { sessionId, whisperState, device, whisperError? }`（毫秒級返回，不等模型載入）。
- **`POST /translate/live/chunk`**：Body `{ sessionId, seq, pcmBase64, sampleRate, targetLang? }`。驗 `sampleRate === 16000`、解碼後位元組數為偶數且介於 `3200`（0.1 秒）至 `320000`（10 秒，約 427 KB base64，遠低於 `security.js` 的 2 MB 上限）；若 Whisper 為 `loading` 或 `error`，立即回 `202 { accepted: false, whisperState, whisperError }` 不堆佇列；若 `ready`，投入該會話待處理槽（每會話只留最新 2 段，超過即丟最舊並回 `dropped: 1`）立即回 `202 { accepted: true, whisperState: 'ready', dropped }`。
- **`POST /translate/live/poll`**：Body `{ sessionId, afterSeq, waitMs? }`（`waitMs` 整數 `0`–`1500`，預設 `600`）。有 `seq > afterSeq` 的已完成項目或 Whisper 狀態變化時**立刻喚醒回傳**，否則等滿 `waitMs` 或斷線；回傳 `200 { whisperState, whisperError, items: [{ seq, src, dst, lang, skipped, error? }] }`（每會話只保留最近 16 筆已完成項目，30 秒無 `poll` 自動過期清理）。
- **`POST /translate/live/stop`**：Body `{ sessionId }`。清除該會話與其待處理槽與語境，回 `200 { ok: true }`（不存在的 `sessionId` 也冪等回 `200`）。
- **翻譯紀錄與 `/api/status`**：為避免每 3–5 秒一句洗爆 20 筆 `TranslationHistory`，直播單句不逐句寫入 `history`（完整數字統計記於伺服器 log）；`GET /api/status` 新增 `live: { whisperState, device, activeSessions }`。
- **關機收尾**：`server.js` 的 `close()` 內呼叫 `liveService.close()`，立即喚醒所有 `poll` 等待者並同步清理 Whisper 與常駐 Claude 行程。

#### 2.6 第 2 批實測關卡（進第 3、4 批前執行）

啟動本機伺服器，以使用者電腦實際的 `%LOCALAPPDATA%\imt-lite\whisper-venv`（`large-v3-turbo`）＋真實常駐 `claude`（Haiku）實測：
1. 磁碟冷載入時間（非首次下載）與 `loading` → `ready` 狀態切換。
2. 3–6 秒日文語音 PCM 送進 `/chunk` 到 `/poll` 拿回譯文的端對端耗時（確認穩定 ≤ 2.5 秒，為加上腳本 VAD 後總延遲 ≤ 4 秒留足餘裕）。
3. 連續送出 31 句確認常駐 Claude 正常輪換重開、舊行程完全消失（無殘留子行程），並驗證 `pythonPath` 設錯與 CUDA 停用退回 CPU 的回報行為。

---

### 第 3 批：設定頁「直播字幕」分頁（`imt-lite/settings.html`）

1. **側欄與分頁結構**：
   - 在 `nav.groupServices` 的 `#nav-image` 之後、`#nav-models` 之前新增 `<a class="imt-nav-item" href="#live" data-page="live" id="nav-live" hidden>`，沿用既有 `<use href="#i-mic"/>`。
   - 新增 `#page-live`，開頭描述 `live.desc` 明確寫明：「語音只在本機由 Whisper 轉成文字，不錄音、不存檔；辨識後的文字會交給 Claude 翻譯。僅支援 Twitch 直播頁，且需手動開啟。」
   - 加入版本提示橫幅 `#live-us-gate`（最低版本 `0.11.0`，比照 `renderImageGate`，支援自動更新柔性提示 `us.liveGateAuto`）。
2. **設定控制項**：
   - 啟用開關：`#sw-live-enabled`（`live.enabled`）。
   - 翻譯模型下拉：`#slot-live-model`（直接讀寫 `models.live`，與「模型」分頁的 `#slot-m-live` 共用同一份設定並於 `renderAll`/`renderLive` 雙向同步）。
   - 顯示行數：`#in-live-lines`（`type="number"`，`1`–`4`，沿用 `bindNumber`）。
   - 雙語顯示開關：`#sw-live-bilingual`（`live.bilingual`，開＝原文小字＋譯文、關＝僅顯示譯文）。
   - 快速鍵下拉：`#slot-live-shortcut`（對應 `LIVE_SHORTCUTS`：`Alt+L`、`Alt+Shift+L`、不使用）。
   - Python 路徑文字框：`#in-live-python`（`type="text"`，placeholder 標示留空則自動使用預設 venv 路徑，Enter／失焦存檔）。
   - Whisper 模型名文字框：`#in-live-whisper-model`（`type="text"`，預設 `large-v3-turbo`，說明支援 `small`/`medium`/`large-v3-turbo` 等，Enter／失焦存檔，修改後提示將在下次啟用時重新載入模型）。
3. **腳本邏輯與三語字典**：
   - 新增 `liveAvailable(s)`、`lv(s)`、`LIVE_SWITCHES`、`LIVE_NUMBER_FIELDS`、`LIVE_SHORTCUT_OPTIONS`、`renderLive()`、`renderLiveOptions()`、`renderLiveGate()`；更新 `ALL_PAGES`、`resolvePage`、`save()` 尾端重繪、`applyUiLang()`、`renderUserscript()`、`load()`。
   - 補齊 `zh-TW`、`en`、`ja` 三語鍵（含 `nav.live`、`live.*`、`us.liveGate*`、`field.live*`、`detail.live*`、`err.WHISPER_*`、`err.LIVE_*`），並更新 `models.sceneDesc` 拿掉「即時語音還沒上線」。
   - 舊伺服器缺 `settings.live` 時自動隱藏側欄與分頁、不報錯。

---

### 第 4 批：油猴腳本 Twitch 即時語音字幕（`imt-lite/userscript/translate.user.js`，版本 `0.11.0`）

#### 4.1 純邏輯段擴充（不碰 DOM／GM／計時器）

- **常數與路徑**：`VERSION = '0.11.0'`、`LIVE_START_PATH = '/translate/live/start'`、`LIVE_CHUNK_PATH = '/translate/live/chunk'`、`LIVE_POLL_PATH = '/translate/live/poll'`、`LIVE_STOP_PATH = '/translate/live/stop'`、`LIVE_SHORTCUTS`、`LIVE_SAMPLE_RATE = 16000`、`LIVE_MAX_UTTERANCE_MS = 8000`、`LIVE_SILENCE_MS = 550`、`LIVE_MIN_UTTERANCE_MS = 350`、`LIVE_MAX_PENDING = 2`。
- **頁面判斷 `isTwitchLivePage(href)`**：僅對 `https://www.twitch.tv/<channel>` 與 `https://m.twitch.tv/<channel>` 回傳 `true`（單段頻道路徑 `/^\/[a-zA-Z0-9_]{2,25}\/?$/`，並排除保留路徑如 `directory`、`videos`、`settings`、`subscriptions`、`inventory`、`drops`、`wallet`、`search`、`downloads`、`jobs`、`turbo`、`moderator`、`popout`）。另提供 `twitchChannelOf(href)` 供換台偵測。
- **設定與快照**：新增 `liveBlockOf`、`liveSettingsView`、`liveCacheView`、`matchLiveShortcut`、`liveOutcome`；`settingsCacheFrom` 新增 `live: liveBlockOf(settings)`。
- **音訊處理純邏輯**：
  - `downsampleTo16k(samples, srcRate)`：將 `Float32Array`（Twitch 為 48 kHz）以區間平均降採樣至 16 kHz `Float32Array`（48k → 16k 精確每 3 點平均）。
  - `normalizeAndEncodePcm16(floatSamples)`：計算 peak 與 RMS，若訊號微弱（如調低播放器音量）則以增益 `min(0.9 / peak, 20)` 正規化後轉 16-bit signed little-endian PCM 並編碼為 Base64 字串（回 `{ base64, bytes, peak, gain }`）。
  - `createVadSegmenter(opts)`：純狀態機，輸入 16 kHz 音訊塊，輸出 0 或多個切好的 `Float32Array` 句子：
    - 動態維護底噪估計 `noiseFloor`（慢速 EMA），語音門檻取 `max(0.004, noiseFloor * 3.2)`，因應不同播放器音量。
    - 保留 ~250ms 前置環狀緩衝（pre-roll），偵測語音起始時帶入，避免切掉開頭音節。
    - 累積語音 ≥ 600ms 且連續靜音達 550ms → 切句；累積超過 6.5 秒後只要遇 200ms 能量低谷即優先切句；滿 8 秒強制切句。
    - 總長 < 350ms 視為短暫雜訊直接丟棄。
    - `flush()` 供暫停或關閉時清空半截緩衝。

#### 4.2 瀏覽器段 `startLive`（置於 `startPrimeVideo` 後、`// 圖片翻譯（游標移到圖上` 之前）

- **手動啟動與入口接線**：
  - `startBrowser` 於一般網頁啟動 `live = startLive(diag, host)`，並將 `live` 控制物件（`isTwitchLive()`、`isActive()`、`statusText()`、`toggle()`、`onChange(cb)`）傳入 `startWebpage(diag, host, live)` 與 `registerMenu(diag, pv, pv ? null : web, live)`。
  - `startWebpage` 的懸浮球小面板僅於 `live && live.isTwitchLive()` 為真時多繪一列「直播字幕」開關與簡短狀態（點開關不送 `PATCH /api/settings/quick`，直接呼叫 `live.toggle('panel')`）；同時 `startLive` 聽 `keydown` 支援快捷鍵（預設 `Alt+L`，焦點在輸入框／寫作面板時略過，只認 `e.isTrusted === true`）。
  - 預設永遠為關閉；進入 Twitch 頁面不主動建立 `AudioContext`、不連伺服器。
- **音訊擷取與防阻塞傳輸**：
  - 使用者開啟後：檢查配對 → `GET /api/settings` 取得最新 `liveSettingsView`（更新設定快照、確認 `live.enabled` 與非 `disabledSites`）→ 尋找 `<video>` 並呼叫 `video.captureStream()`（備援 `mozCaptureStream`）取音軌 → 建立 `AudioContext`（若 `suspended` 呼叫 `resume()`）→ `createMediaStreamSource` → `createScriptProcessor(4096, 1, 1)` → `GainNode(gain=0)` → `destination`。
  - 單一串行請求迴圈（確保一次最多 1 筆 `GM_xmlhttpRequest` 在飛）：
    1. 送 `POST /translate/live/start` 取得 `sessionId` 與 `whisperState`。
    2. `onaudioprocess` 將 16 kHz 樣本餵給 `createVadSegmenter`；切出句子時若 `whisperState === 'ready'` 且影片未暫停，放入待送佇列（上限 `LIVE_MAX_PENDING = 2`，超過丟棄最舊並記 `diag('live-drop', { reason: 'backlog' })`）；`whisperState === 'loading'` 時不入隊、只持續靠 `/poll` 等模型載入完成。
    3. 迴圈空檔時：若有待送音訊優先送 `/chunk`（202 快速返回），否則送 `/poll`（`waitMs: 600`）取譯文與狀態更新。
- **字幕疊層（參照 Prime Video 字幕層）**：
  - 宿主 `#imt-lite-live`（`LIVE_HOST_ID`），掛於 Twitch 播放器容器（找 `<video>` 最近之相對／絕對定位播放器父層，並監聽 `fullscreenchange` 與 `ResizeObserver`/rAF 更新位置與尺寸，確保一般模式、劇院模式與全螢幕模式皆可見）；使用 `attachShadow({ mode: 'open' })`（維持 closed shadow root 總數為 5，並便於真機驗收讀取）。
  - 樣式沿用 `LAYER_CSS`、`pictureRect`、`subtitleFontPx`、`bgColorOf`、`langTagFor`、`fontFamilyFor`：字幕靠下置中，保留最近 `displayLines`（預設 3）句（最新在最下）；雙語模式時每句顯示原文小字（依 Whisper 回傳 `lang` 設 `lang` 屬性與對應字體，確保日文漢字用日文字體）＋譯文；僅譯文模式只顯示譯文；全用 `textContent`。
  - 頂部小型狀態條顯示「正在載入語音模型…」「已暫停」或錯誤提示（例如找不到 Python、伺服器未啟動、隔離自檢失敗），正常出字後自動隱藏。
  - 在 `startWebpage`（`skipOf`、`isOwnNode`）與 `startSelection`（`blockedReason`、`skipForContext`）加入 `LIVE_HOST_ID`。
- **離開頁面／換台／暫停清理**：
  - 監聽 `pagehide`、`beforeunload`、`popstate` 及 rAF 檢查 `twitchChannelOf(location.href)`：頻道改變或離開直播頁立即 `stop('nav')`。
  - 監聽 `<video>` 的 `pause`、`ended`、`emptied`、`playing`：暫停時清空 VAD 半截緩衝、停止送音訊並顯示「已暫停」；恢復播放時自動繼續；若 `<video>` 離開 DOM（廣告或換台），短暫重找或於離開直播頁時完整停止。
  - `stop(reason)` 依序執行：標記停止並作廢序號 → `disconnect()` 音訊節點 → 停用擷取流音軌 → `audioContext.close()` → 清空待送佇列與計時器 → 移除 `#imt-lite-live` → 送一筆短請求 `POST /translate/live/stop`（`pagehide` 盡力送出，伺服器 30 秒逾時保底回收）。
- **位元組預算**：第 4 批預估新增 **~14–16 KB**（純邏輯 ~4 KB、三語 `MESSAGES` ~1.5 KB、CSS ~1 KB、`startLive` ~7.5 KB、面板／接線 ~1.5 KB），加上第 1 批精簡後 ≤ 495 KB，總檔控制在 **≤ 512 KB**（距 524,288 B 上限留有 ≥ 12 KB 餘裕）。

## 測試方式

所有自動測試一律執行 `cd imt-lite && npm test`（依 `imt-lite/package.json`，不可跑無檔名 `node --test`）。

### 第 1 批驗證

- 去註解前後逐位元組比對一致（零程式碼差異）。
- 檢查 `imt-lite/userscript/translate.user.js` 大小減少 ≥ 25 KB、無 CR（LF only），`npm test` 全數通過。

### 第 2 批自動測試（伺服器端）

- **`test/config.test.js`**：`live.*` 預設值、缺欄補預設、`displayLines` 邊界（0／1／4／5）、`pythonPath` 控制字元與長度上限拒絕、`whisperModel` 含 `..` 或空白拒絕、`shortcut` 列舉與 `sanitizePatch`。
- **`test/fixtures/fake-whisper.js` ＋ `test/live-whisper.test.js`**：
  - 正常啟動（`loading` → `ready`）與轉錄；模型載入中回報 `loading` 不積壓；`pythonPath` 不存在回 `WHISPER_PYTHON_NOT_FOUND`。
  - 模擬 CUDA 失敗退回 CPU（`device: 'cpu'`）；模擬 `fatal` 停止重啟並進入冷卻（`WHISPER_UNAVAILABLE`）。
  - 模擬執行中崩潰 → 進行中請求失敗並以指數退避自動重啟恢復；佇列上限 2 段、第 3 段進來丟棄較舊待處理段。
  - 設定變更觸發重啟、閒置逾時自動關閉、關機 `close()` 確保子行程退出無殘留。
- **`test/fixtures/fake-claude.js` ＋ `test/live-claude.test.js`**：
  - 驗證完整 `ISOLATION_FLAGS`、`--input-format stream-json`、`--output-format stream-json`、`--verbose`、`MAX_THINKING_TOKENS=0`、不帶 `--json-schema`。
  - 單一常駐行程連續翻譯多句（確認只 spawn 一次）；`init` 違規（`tools` 非空、`mcp_servers` 非空、`permissionMode: 'bypassPermissions'`）或未見 `init` 先出 `result` 時立即殺樹並回 `ISOLATION_CHECK_FAILED`。
  - 達輪換門檻（句數或累計 `input_tokens`）或切換模型／目標語言時優雅關閉舊行程、重開新行程並帶入最近 3 句語境。
  - 單句逾時與崩潰自動重開；輸出格式不符不洩漏模型內容；`close()` 乾淨殺樹無孫行程殘留。
- **`test/live.test.js`**：
  - 四個端點 `/translate/live/start`、`/chunk`、`/poll`、`/stop`：缺 `X-Token` 回 401、`live.enabled: false` 回 403 `FEATURE_DISABLED`、`ticketMode: false` 仍可用、非法 `sampleRate`／過大 PCM 回 400／413。
  - 完整串接假 Whisper＋假常駐 Claude：`/start` 立即回 `loading` → 變 `ready` → `/chunk` 立即回 202 → `/poll` 立刻喚醒拿到 `{ src, dst, lang }`；落後丟舊；`/stop` 清理；閒置 session 自動過期。
  - 隱私與防外流：log 與錯誤回應不含辨識原文、譯文、PCM Base64、sessionId、通行碼；確認不產生任何暫存音訊檔與磁碟快取檔。
  - `GET /api/status` 含 `live` 狀態摘要；`server.close()` 喚醒等待中的 `/poll` 並清光所有子行程。

### 第 3 批自動測試（設定頁）

- **`test/settings-i18n.test.js`**：三語 `I18N` 鍵與佔位符一致、無殘留硬編碼 CJK、側欄 `#nav-live` 位置與預設隱藏、`ALL_PAGES` 含 `'live'`、舊伺服器缺 `settings.live` 時導回 `#general`、`LIVE_SWITCHES`/`LIVE_NUMBER_FIELDS`/`#in-live-python`/`#in-live-whisper-model` 送出的 patch 通過 `config.js` 驗證、`#slot-live-model` 與 `models.live` 聯動、`0.11.0` 版本橫幅邏輯。

### 第 4 批自動測試（油猴腳本）

- **`test/userscript-live.test.js`**：
  - 純邏輯：`isTwitchLivePage`（一般頻道、大小寫、`m.twitch.tv`、排除 VOD `/videos/123`、`/clip/...`、`/directory`、首頁 `/`、非 Twitch 網域）；`downsampleTo16k`（48 kHz 正弦波／直流值降採樣長度與精度）；`normalizeAndEncodePcm16`（低音量放大正規化、上限 20x 不爆音、靜音安全、Int16 LE 編碼正確）；`createVadSegmenter`（靜音忽略、短雜音丟棄、前置緩衝保留、停頓 550ms 切句、低音量自適應、6.5s 低谷切句、8s 強制上限）。
  - 模擬瀏覽器與假 `AudioContext`：提供假 `<video>`（含 `captureStream()`）、假 `AudioContext`（`sampleRate: 48000`、`createMediaStreamSource`、`createScriptProcessor`、`createGain`）：
    - 預設不啟動（零 `AudioContext`、零請求）；點小面板開關或按 `Alt+L` 才啟動。
    - 餵入模擬語音塊與停頓 → 經串行短請求送 `/start`、`/chunk`、`/poll` → open shadow root 字幕層以 `textContent` 渲染最近 `displayLines` 句（雙語模式日文標 `lang="ja"` 並套日文字體；僅譯文模式不顯示原文）。
    - Whisper `loading` 時顯示「正在載入語音模型…」且不堆積音訊；佇列滿 2 段時丟棄最舊段。
    - 暫停 `<video>` 停止送出並清半截緩衝；SPA 換台（`pathname` 變更）或 `pagehide` 立即關閉 `AudioContext`、停止音軌、清 DOM、送 `/stop`。
- **`test/userscript-static.test.js`**：版本 `0.11.0`、標頭除 `@version` 外逐行不變、檔案大小 ≤ 524,288 位元組（LF 無 CR）、closed shadow root 數維持 5（直播字幕層為 `open`）、無 `postMessage`/`innerHTML`/`eval`/`PUT`、`startLive` 的 `diag` 不含辨識文字／譯文／音訊資料／通行碼、其他模組排除 `LIVE_HOST_ID`。

### 實機驗收（併回 `main` 前／後）

- 於使用者電腦 Edge＋Tampermonkey 執行（載入器於 Twitch 自動更新至 `0.11.0`）：
  1. 開啟設定頁 `#live`（三語與深淺色），確認隱私說明、Python 路徑、模型切換（與「模型」分頁同步）與行數／雙語切換正常儲存。
  2. 開啟一個正在開台的日文／英文 Twitch 直播頁：確認未操作前完全靜止；打開懸浮球小面板看到「直播字幕」開關並開啟；確認載入中提示 → 就緒後一句說完到譯文疊上 **≤ 4 秒**，並截圖確認一般模式與全螢幕模式字幕位置、日文字體、2–3 句雙語顯示正常。
  3. 測試低音量（播放器音量調到 10% 與靜音）仍能辨識翻譯；測試暫停、換台、關開關後字幕層無殘留且 `AudioContext` 釋放。
  4. 開啟 Twitch VOD 頁（`/videos/...`）確認不出「直播字幕」開關、快捷鍵不啟動。
  5. 併回 `main` 後於真機確認 Prime Video 字幕、網頁翻譯、反白翻譯、圖片翻譯皆無回歸。

## 不做什麼

- Twitch VOD（`/videos/...`）、剪輯（`/clip/...`）、聊天室翻譯、以及其他直播／影音網站（YouTube Live、Bilibili 等）。
- 進入 Twitch 直播頁自動開啟語音擷取。
- 伺服器端音訊重採樣、格式轉檔、錄音存檔、或將語音／直播字幕寫入磁碟快取。
- WebSocket、Server-Sent Events、或網頁端直接 `fetch` 本機伺服器（維持 `GM_xmlhttpRequest` 短請求與單一安全邊界）。
- 腳本端 `AudioWorklet`（避免 `postMessage` 放寬現有靜態安全守衛）或瀏覽器端 Web Speech API。
- 修改油猴腳本的 `@match`／`@grant`／`@connect` 標頭，或引入任何第三方 npm 套件。
- 自動安裝 Python／CUDA／`faster-whisper` 環境（使用者電腦已備妥獨立 venv）。

## 風險與未知

- **Twitch 播放器廣告插播與 DOM 結構變動**：Twitch 切換廣告或畫質時可能替換 `<video>` 元素或重設 `MediaStream` 音軌，造成 `captureStream()` 靜音或中斷；實作時須監聽音軌 `ended` 與定期比對 `document.querySelector('video')`，必要時自動重新綁定，無法恢復則乾淨停止並提示。
- **低音量與背景音樂（BGM／遊戲音效）干擾 VAD**：實測調低音量時訊號變小，若主播背景遊戲音效持續不斷，純能量 VAD 可能難偵測靜音停頓而頻繁觸發 8 秒強制切句（增加切斷詞風險）；已規劃 6.5 秒後找 200ms 能量低谷切句與自適應底噪，但仍須於第 4 批真機遊戲直播實測微調門檻。
- **`ScriptProcessorNode` 棄用與主執行緒負載**：雖實測於 Twitch 可用且避開 `postMessage` 守衛，但 `ScriptProcessorNode` 跑在主執行緒，高負載直播頁（大量聊天室動畫）偶爾可能掉幀；每次 `onaudioprocess`（每 ~85ms 一次）只做輕量 3:1 降採樣與 RMS 累加，將 Base64 編碼留在切句當下執行，若實機仍掉幀再評估調整緩衝大小（如 8192）或改寫靜態守衛允許封閉 worklet。
- **Whisper 首次下載與重啟後的磁碟載入耗時**：已知首次含下載約 5 分鐘，但純磁碟冷載入耗時尚未實測（列於第 2 批實測關卡）；若磁碟載入超過 15 秒，前端載入中提示與不堆積音訊策略格外關鍵，以免使用者誤以為當機。
- **Whisper 無聲幻覺（hallucination）**：`faster-whisper` 對純音樂、掌聲或空白音訊偶爾會吐出「ご視聴ありがとうございました」等幻覺字幕；雖關閉 `condition_on_previous_text` 並搭配 `no_speech_threshold` 與前端 VAD 過濾，但真機仍可能偶發，需於第 2、4 批實測觀察是否需補極低 `avg_logprob`／高 `no_speech_prob` 濾除條件。
- **常駐 Claude 多輪 session 的 CLI 行為變更**：常駐 `--input-format stream-json` 依賴目前本機 Claude CLI 的長連線格式，若 CLI 自動更新改變行為可能導致常駐失敗；每次啟動都驗證 `init` 並於異常時自動重啟，但 CLI 升級仍屬外部依賴風險。
- **既有伺服器整合測試檔名 `(未驗證)`**：本次唯讀檢視中未找到 `imt-lite/test/server.test.js`（既有伺服器路由測試可能分散在其他測試檔中），第 2 批動工前需先確認 `imt-lite/test/` 內現有檔案名稱，避免測試重複或遺漏對既有路由清單／`/api/status` 欄位的斷言。

## 審查前修訂（Claude；與上文衝突時以這段為準）

1. 字幕層宿主 `#imt-lite-live` 用 **closed** shadow root（和反白、輸入框、寫作、懸浮球、圖片一致；網頁程式讀不到字幕文字），靜態測試的 closed shadow root 數從 5 改 6。真機驗收改用截圖看畫面，不靠讀 shadow root。
2. 第 1 批的起點是 main 上的腳本 0.10.1（約 521,480 位元組；圖片譯文排版修正已併入）；門檻改成「比 0.10.1 少 ≥ 25 KB」。第 1 批不升版號、不改程式碼，單獨 commit。
3. 驗收照專案 CLAUDE.md「驗收方式」：每批上線後在使用者的 Edge 實際操作、截圖逐張看（Twitch 一般模式、劇院模式、全螢幕；設定頁三語與深淺色）；回報分開寫「截圖看過的」與「只有程式驗的」。延遲以截圖時間戳＋伺服器 log 的毫秒數一起看。
4. Whisper 模型與 Python 環境由使用者電腦既有的 venv 提供；計畫不含任何自動下載。若 `pythonPath` 指到的 venv 缺 `faster_whisper`，回報固定錯誤碼並在設定頁提示，不自動安裝。

5. **Python 路徑不開放 API 修改**：`live.pythonPath` 不放進 `/api/settings`（不可由持有通行碼的客戶端改寫可執行檔）。直譯器固定用 `%LOCALAPPDATA%\imt-lite\whisper-venv\Scripts\python.exe`；需要改時只能手動編輯本機 `config.json` 的 `live.pythonPath`（伺服器啟動時讀、`validateSettings` 驗證、設定頁只顯示不給改）。測試：有效通行碼透過 `PUT /api/settings`／`PATCH` 改 `pythonPath` 一律被拒。`whisperModel` 同理只接受白名單（`large-v3-turbo`、`large-v3`、`medium`、`small`），不接受任意字串。
6. **停止／停用／過期／替換一律作廢會話並取消在途工作**：作廢後丟棄該會話在 Whisper 佇列中未開始的段；Whisper 完成後、寫入 Claude stdin 前都重新確認會話仍有效，作廢會話的晚到結果直接丟棄、不送 Claude。`live.enabled` 在 `/start`、`/chunk`、`/poll` 都檢查（停用時 `/chunk`／`/poll` 回 403 並作廢會話），`/stop` 在停用後仍可冪等清理。測試辨識完成與停止同時發生。
7. **同時只允許一個活躍會話**：已有會話時新的 `/start` 取代舊會話（舊的作廢、回報給舊分頁 `SESSION_REPLACED`）。常駐 Claude 一次只有一筆在途句子（寫入一句、等到 `result` 才寫下一句），結果依送入順序配對；換會話時 Claude 行程重開，不把前一個頻道的句子留在語境裡。
8. **Whisper 只讀本機模型**：`WhisperModel(..., local_files_only=True)`；缺模型回 `WHISPER_MODEL_MISSING`、缺 Python 套件回 `WHISPER_DEPS_MISSING`、找不到直譯器回 `WHISPER_PYTHON_NOT_FOUND`（三種分開），設定頁顯示對應說明。測試缺快取時不發任何網路請求（假 worker 斷言參數）。
9. **CUDA 就緒以實際推論驗證**：模型建構後先以 1 秒靜音＋短音（實際消耗 `segments`）跑一次才回 `ready`；推論階段遇到 CUDA／cuBLAS／cuDNN 錯誤時只降級一次到 CPU int8（回報 `device:"cpu"`）。`os.add_dll_directory` 的回傳物件保存到 worker 結束。測試：建構成功但第一次推論失敗 → 降級一次。
10. **啟動狀態可輪詢、短輪詢有節奏**：`/start` 不等隔離自檢與模型載入，回 `{ sessionId, state }`（`isolation-check`／`loading`／`ready`／錯誤碼）；通過前拒收音訊（202 `accepted:false`）。腳本改用短輪詢：`/poll` 的 `waitMs` 固定 0（立即回），每 400 ms 一次；上傳與取件交替（一次上傳後必接一次取件），`/stop` 插隊優先。實測直播字幕與網頁翻譯同時進行時兩邊的延遲。
11. **VAD 先受限增益再判斷**：先以最近 3 秒的峰值估計增益（上限 20 倍）放大，再套固定門檻；持續背景聲時以「相對能量低谷」切句（低於最近 1 秒平均的 50% 持續 200 ms）。延遲量測：用已知每句結束時間的測試音檔（Windows 內建日文語音合成，句間 0.8 秒停頓；另疊一軌背景音樂版本），在瀏覽器以同一時基記錄「句尾時間」與「字幕出現時間」，報告短句、低音量（播放器 10%）、背景音樂、落後四種情況的中位數與最大值；4 秒目標指「乾淨語音、沒有落後」的中位數。
12. **只在真的在直播時啟用**：啟用前確認主要播放器正在直播（播放器上有直播標記元素，且 `video.duration` 為 `Infinity` 或直播特徵成立；以實機查到的條件為準，寫回本計畫），選主播放器的 `<video>`（不是預覽或廣告小窗）；播放器重綁或直播結束時重新驗證，不成立就停止並提示。測試離線頻道、預覽播放器、同網址直播結束。
13. 自動更新前提：使用者的伺服器已開 `userscriptAutoUpdate`（實機已自動更新到 0.10.1），驗收沿用。既有 HTTP 測試在 `test/security-and-api.test.js` 與各 `*-http.test.js`，直播端點測試照它們的寫法新增 `test/live-http.test.js`。
14. **切句改在伺服器端用 faster-whisper 內建的 Silero VAD 做（使用者要求多用現成做法）**：腳本不再自己寫 VAD，第 4 批腳本端只剩「抓音訊、降採樣到 16 kHz、音量正規化、每約 0.5–1 秒送一塊、顯示字幕」。`/translate/live/chunk` 改收連續的短音訊塊（單塊 10 ms–2 秒，超過 2 秒 413），不切句；worker 維護會話的滾動緩衝，用 `faster_whisper.vad.get_speech_timestamps`（模型檔隨套件安裝、CPU 的 onnxruntime，不下載，不受 `local_files_only` 影響）找語音區段：一段後面接到 ≥ 500 ms 靜音、或長過 8 秒（`max_speech_duration_s`）就切出來轉文字（`vad_filter=False`），其餘留在緩衝；沒有語音時只留 0.6 秒前置緩衝、緩衝上限 30 秒；音訊塊從送出到處理超過 8 秒就丟（落後丟舊）。worker 協定改為收 `{"type":"audio","session","seq","sentAt","pcmBase64"}`／`{"type":"reset","session"}`，主動吐 `ack`／`transcribing`／`result`／`error`／`dropped`／`device`（詳見 `imt-lite/live/whisper_worker.py` 開頭）。同時只一個會話的規則不變；作廢會話時送 `reset`，worker 立刻丟掉該會話緩衝與未處理音訊。因為切句與丟棄讓完成順序不等於 `seq`，`/poll` 改用伺服器給的遞增 `cursor`（請求帶 `after`），不用 `afterSeq`。
15. **2.6 真機量測後的調整（第 2b 批）**。量測（真 venv Whisper large-v3-turbo／cuda＋真常駐 claude Haiku、思考關；ja-sample.wav 7 句即時速度每 0.5 秒一塊）：冷載入約 4 秒；句尾→譯文中位數乾淨 1.9 s（帶 `language='ja'`；自動偵測 2.1 s，`whisperMs` 480→342）、粉紅雜訊 −15 dB 2.2 s；第一句因 claude 啟動多 1.2–3.7 s；累加 `input_tokens` 約 13–14 句就輪換；重播 40 句時第 3 個常駐行程後半整輪回 skip。據此：
   1. **輪換門檻**：不再累加 `input_tokens`；「單輪 `input_tokens`（語境大小）≥ 6000」或「已翻 30 句」任一成立就輪換。
   2. **連續略過自救**：連續 3 句原文超過 4 個字卻都回 `skip` → 重開常駐 claude 且不帶語境；`prompts/live-v1.md` 加「不要因為和前面的句子重複或相似就略過，每句都要獨立判斷」。預期內的略過不計：模型略過時要回 `reason`（`target-lang`｜`noise`，經驗證），`target-lang` 或 Whisper 偵測的原文語言就是目標語言時不算；兩次自救重開至少隔 60 秒。
   3. **語言固定**：worker 協定的 `audio` 加選填 `language`、`result` 加 `languageProbability` 與 `hint`（這段轉的時候用的語言提示）。只有沒帶提示的結果算獨立偵測：會話一開始自動偵測，最近 2 段（`languageProbability` ≥ 0.7）一致就固定，之後的音訊帶 `language`；固定期間每 5 段抽 1 段不帶提示獨立偵測——同語言維持、別的語言（同書寫系統也算）解除並以它重新偵測、空結果或低信心連續 3 次解除；舊固定期晚到的帶提示結果忽略（判斷邏輯在 `live.js`）。**0.11.1 真機發現廣告／歌曲的語言會讓會話誤固定（例：日文廣告固定成 ja，主播說中文時被強制以日文解碼、出現重複不通的句子），固定每句只省約 0.14 秒不值得，預設關閉語言固定**（`live.js` 的 `LANGUAGE_LOCK_ENABLED = false`，每段都不帶提示、讓 Whisper 自動偵測；固定邏輯保留在開關後面，測試在開關打開時驗）。
   4. **預熱 claude**：`/start` 後隔離自檢一通過就開好常駐 claude 並送一句暖機（`WARMUP_TEXT`），不回給使用者、不計句數、不進語境；暖機隔離不通過＝會話終止性錯誤，其他失敗只記 log（下一句會重開）。
   5. **短段合併**：不到 1 秒的語音段，與下一段（真實）間隔不到 1 秒就併進下一段一起辨識；確定沒有下一段（後面靜音滿 1 秒）就單獨送；音訊停了時最晚 1.5 秒後單獨送出；合起來會超過 8 秒時不合併，在兩段之間切開各自送（不在 8 秒處硬切，免得太短的句尾被 VAD 丟掉）；單一段超過 8 秒沿用原本的上限切法（worker 的 `Segmenter`）。
16. **0.11.2 頻道語言限定偵測＋近似重複只顯示一行**：見 `plans/imt-lite-live-lang.md`。

## 計畫審查紀錄
- Antigravity 出草案 → Claude 修訂（1–4）→ Codex plan-review 1 次（needs-attention，9 點）→ 全部採納（5–13）。
