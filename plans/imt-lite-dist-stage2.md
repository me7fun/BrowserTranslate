# imt-lite 安裝與發佈・階段 2 實作計畫：環境頁與可選元件的安裝／移除

計畫由 Claude 撰寫（未用 Antigravity 草案）。設計依據是 `plans/imt-lite-distribution.md` 的「階段 2」（已經 Codex 審過三輪）；本檔把它落到檔案、API、狀態與測試，動工前送 Codex 審一次。使用者決定：D1＝a（沒有 Python 時自動裝一份只給目前使用者、不加進 PATH 的官方 Python）。

## 目標

新電腦上不用手動搬檔、不用開命令列，就能在設定頁看到「缺什麼、哪個功能要用它」，並按一下裝好或移除：圖片翻譯的 Python 套件、直播字幕的語音辨識套件與模型、本機翻譯的 llama-server 與 PLaMo 模型。沒有 Claude Code 的人看得到哪些功能要它、可以改用哪個引擎。

## 現況（已查證）

- 圖片譯圖（`image-render.js` 的 `defaultInterpreterPath`）固定用 `%LOCALAPPDATA%\imt-lite\whisper-venv\Scripts\python.exe`，只需要 numpy、opencv、pillow。語音辨識（`live-whisper.js` 的 `resolvePythonPath`）用 `live.pythonPath`，沒填就是同一個 venv；套件是 faster-whisper（連同 ctranslate2、onnxruntime、av、nvidia-cublas／cudnn／cuda-nvrtc 的 cu12 套件）。repo 裡沒有任何 requirements／鎖定檔。
- Whisper 模型由 `live/whisper_worker.py` 以 `download_model(name, local_files_only=True)` 從 Hugging Face 的預設快取讀（`HF_HUB_OFFLINE=1`），程式從不下載；缺模型回 `WHISPER_MODEL_MISSING`。
- PLaMo：`live-plamo.js` 的 `resolvePlamoPaths` 預設找 `%LOCALAPPDATA%\imt-lite\plamo\llama\llama-server.exe` 與 `plamo\models\plamo-3-translate-{2b,8b}-Q4_K_M.gguf`；缺就回 `PLAMO_MISSING`。
- 沒有任何下載或安裝的程式碼。`live.pythonPath`、`live.plamoServerPath`、`live.plamoModelPath` 不經 API 讀寫（`config.js` 的 `LIVE_LOCAL_PATH_KEYS`），本計畫不改這一點。
- `/api/*` 的授權＝通行碼或設定頁的同源請求（`security.authorizeApi`）。`/api/status` 已回 `live.pythonFound`、`plamo.serverFound`／`modelFound`／`sizes`、`claudeVersion`、`isolation.reasonCode`（找不到 Claude 時是 `CLAUDE_NOT_FOUND`）。
- 設定頁是單一檔 `settings.html`：側欄 `nav-item`＋`<div id="page-x">`、`PAGES`／`ALL_PAGES`、三種語言的 `I18N`（`test/settings-i18n.test.js` 要求三種語言的鍵與佔位符一致）。
- 伺服器關機、異常結束後的殘留清理靠「實例標記」（`instance.js`），只認 llama-server 與 Whisper 的 Python。
- 這台電腦：`whisper-venv` 與 Whisper 模型（HF 快取）是手動裝的，沒有 PLaMo。家裡那台三樣都是手動裝的。

## 涉及檔案

- 新增 `imt-lite/components.js`：清單載入與驗證、狀態判斷、安裝／移除工作、下載與解壓。
- 新增 `imt-lite/components-manifest.json`：寫死的元件清單（網址、版本、大小、SHA-256、授權頁）。
- 新增 `imt-lite/components/requirements-image.txt`、`requirements-asr.txt`：鎖版本＋雜湊；`imt-lite/tools/gen-pylock.js`：開發用，從 PyPI 的 JSON 取雜湊產生這兩份檔（不在伺服器執行）。
- `imt-lite/server.js`：三個新路由、把「停掉相關工作行程」的掛勾交給 `components.js`、關機時取消進行中的工作、啟動時跑元件的中斷復原。
- `imt-lite/live-whisper.js`、`imt-lite/image-render.js`、`imt-lite/plamo-host.js`（與 `live-plamo.js` 的啟動處）：啟動子行程前先問維護鎖。
- `imt-lite/live-whisper.js`、`imt-lite/live/whisper_worker.py`：認得受管的模型資料夾。
- `imt-lite/settings.html`：新的「環境」分頁、Claude 找不到時的提示與「需要 Claude Code」標示、`err.SPAWN_ERROR` 文案。
- `imt-lite/server.js` 包裝「找不到 Claude 可執行檔」的那一處（`resolveError`）：訊息文字。腳本不改、不升版號。
- 測試：新增 `test/components.test.js`、`test/components-route.test.js`；改 `test/settings-i18n.test.js`、`test/live-whisper.test.js`、`test/image-render.test.js`、PLaMo 相關測試（維護鎖）。

## 設計

### 元件與目錄（全部在 `%LOCALAPPDATA%\imt-lite\` 底下，位置寫死）

| 代號 | 內容 | 裝到 | 依賴 | 用到它的功能 |
| --- | --- | --- | --- | --- |
| `python-env` | 官方 Python（靜默安裝：只給目前使用者、`TargetDir` 固定、不加 PATH、不裝啟動器、不裝 tcl/tk、文件、測試）＋用它建立的 venv | `python\`、`whisper-venv\` | — | 圖片翻譯、直播字幕 |
| `image-render` | pip：numpy、opencv-python-headless、pillow | venv | `python-env` | 圖片翻譯的譯圖 |
| `asr` | pip：faster-whisper 與它的相依套件（含 cu12 套件）；Whisper 模型 `large-v3-turbo` | venv、`models\whisper\large-v3-turbo\` | `python-env` | 直播字幕 |
| `llama-server` | llama.cpp 官方 Release 的 Windows CUDA 版與 CUDA 執行庫 | `plamo\llama\` | — | 本機翻譯 |
| `plamo-2b`、`plamo-8b` | PLaMo 3 翻譯模型（GGUF，Q4_K_M） | `plamo\models\` | `llama-server` | 本機翻譯 |

- 安裝位置就是現有程式預設會找的位置，所以除了 Whisper 模型以外，找檔的程式都不用改。
- **Whisper 模型**：只有「辨識引擎是 Whisper、`live.whisperModel` 是 `large-v3-turbo`、受管資料夾完整而且 `installed.json` 記的模型代號也是 `large-v3-turbo`」三者都成立時，`live-whisper.js` 啟動 worker 才多帶 `--model-dir <路徑>`，worker 直接用這個資料夾載入；其他情況（選了別的大小、Haas-ja、沒有受管資料夾）命令列不變、照舊走 HF 快取。只提供預設的 `large-v3-turbo`，其他大小維持手動。
- **手動指定的路徑照舊優先**：`live.pythonPath`、`live.plamoServerPath`、`live.plamoModelPath` 有填時，語音辨識／本機翻譯實際用的是那個路徑，不是這裡裝的。所以每個元件分開回報兩件事：「受管位置」的狀態（下面的狀態表），和「目前設定實際會用哪個」（`effective`：`managed`｜`custom`，以及自訂路徑存不存在）。自訂路徑失效時，頁面寫明「設定檔指定了別的路徑、而且那個路徑找不到；在這裡安裝不會讓功能恢復，要先把 config.json 裡那個鍵清空」。圖片譯圖一律用預設的 venv，不受 `live.pythonPath` 影響，照受管位置判斷。路徑鍵仍然不經 API，頁面只給手動修改的說明。
- **PLaMo 模型的來源**：這台電腦沒有模型，檔案當初從哪裡下載沒有紀錄。實作時先查 PFN 官方有沒有發佈這兩個 GGUF 檔；只有第三方轉檔 → 停下來回報，由使用者決定用哪個來源。決定前清單裡這兩個元件標 `available: false`，頁面顯示「還不能自動安裝」與手動放檔的位置。
- **Python 版本**：和目前驗過的環境同一個次版本（3.13）；python.org 上若已經沒有這個次版本的 Windows 安裝程式，停下來回報，不自己換次版本。

### 狀態

每個元件一個狀態：`missing`（沒有）、`installed`（由這裡安裝，`components\state.json` 有紀錄）、`external`（檔案在、但不是由這裡安裝：例如現有的 `whisper-venv`、HF 快取裡的模型、手動放的 PLaMo）、`installing`、`removing`、`failed`（附錯誤碼）、`unavailable`（清單標 `available: false`）、`blocked`（前置條件不符，附原因碼：`NEEDS_<依賴>`、`NO_NVIDIA_GPU`、`LOW_VRAM`、`LOW_DISK`）。

- `external` 只顯示、不給「移除」；也不給「安裝」（已經可用）。
- **不往不是自己建的 venv 裝套件**：`python-env` 是 `external` 時，`image-render`、`asr` 只做自檢——套件都在就是 `external`，缺了就是 `blocked`（原因碼 `EXTERNAL_ENV`），頁面說明「這個 Python 環境不是由這裡安裝的：請手動補套件，或把它改名後由這裡重新安裝」。受管的 venv 是這裡從空的建起來的，裡面的套件全部屬於這裡。
- **套件歸屬有紀錄**：每次裝 pip 套件前先記下 venv 目前的套件清單（名稱＋版本），裝完把「這次新增的」記到該元件名下（`state.json`）。還原與移除只動「記在這個元件名下、而且沒有記在其他已安裝元件名下」的套件。
- 「有沒有」用實際的檔案與一次最小自檢判斷，不只看 `state.json`：venv 的 python 能跑 `-c "import numpy, cv2, PIL"`／`import faster_whisper`；`llama-server.exe --version` 結束碼 0；模型檔大小與清單相符。自檢結果快取到下一次安裝／移除或頁面按「重新檢查」。
- 顯示卡與顯存：`nvidia-smi --query-gpu=name,memory.total --format=csv,noheader`（找不到指令＝沒有 NVIDIA 顯示卡）。`llama-server`、`plamo-*` 沒有 NVIDIA 顯示卡就 `blocked`；`asr` 只提示「沒有顯示卡會用 CPU，很慢」不擋。顯存門檻寫在清單（`minVramMb`）。磁碟：剩餘空間要大於「下載大小＋安裝後大小」再加 1 GB。

### 安裝與移除

- 同一時間只跑一個工作；另一個請求回 409 `COMPONENT_BUSY`。
- **工作有寫在磁碟上的交易紀錄**（`components\job.json`，先寫暫存檔再改名）：`{ 代號, 安裝或移除, 階段, 這次動到的路徑, 安裝前的套件清單, 子行程的 pid 與啟動時間 }`。每進一個階段先改紀錄再動手；工作正常結束（成功或已還原）才刪紀錄。`state.json` 的更新也是其中一個階段（`committing`），所以「檔案已經就位、狀態還沒寫」被中斷時，復原會把狀態補寫完，不會把自己裝的東西誤認成 `external`。
- **啟動時的復原**（伺服器啟動、在任何功能啟動子行程之前；有紀錄才做）：紀錄裡的子行程還活著（pid＋啟動時間相符）→ 先等它結束，等不到就結束它；然後照階段處理——下載中：刪 `.part`；解壓／換資料夾中：刪 `<目標>.new`，`<目標>` 不在而 `<目標>.old` 在就改名回來，兩個都在就刪 `.old`；pip 安裝中：解除安裝「現在有、安裝前清單沒有」的套件；Python 安裝中：用留著的安裝程式跑 `/uninstall`、刪這次建的 venv；移除到一半：把移除做完。復原做不完（解除安裝失敗、檔案被占用）→ 該元件標 `failed`（原因碼 `RECOVERY_INCOMPLETE`），頁面給「修復」（＝重新安裝）；紀錄留著，下次啟動再試。伺服器正常關機時也走同一段：先取消工作，取消不了的階段等它到安全點。
- **可取消的階段只有下載**（含 `pip download`）。執行安裝程式、`pip install`、換資料夾、寫狀態這幾段不能中途取消：取消請求先記下來，到下一個安全點才停並還原。
- pip 的子行程用 `python -I -X imt_instance=<實例代號> -m pip …` 啟動（`-X` 的未知選項 Python 會忽略），讓 `instance.js` 的殘留清理認得出來。
- **下載**：只用清單裡的網址，`https` 限定；轉址最多 5 次，轉址後的主機也要在程式裡寫死的允許清單內（python.org、github.com 與它的發佈檔主機、huggingface.co 與它的檔案主機、pypi.org／files.pythonhosted.org 由 pip 自己連）。寫到 `downloads\<代號>-<檔名>.part`，邊下載邊算 SHA-256，大小或雜湊不符就刪檔並回 `COMPONENT_HASH_MISMATCH`。可取消。
- **解壓**（zip）：用 Windows 內建的 `tar.exe`。先 `tar -tf` 列出內容，任何絕對路徑、`..`、磁碟代號都拒絕（`COMPONENT_BAD_ARCHIVE`）；解到 `<目標>.new`，全部成功才把舊的改名成 `<目標>.old`、新的改名上去、刪舊的；中途失敗刪 `.new`、舊的不動。
- **Python**：下載的安裝程式驗過雜湊才執行（靜默參數如上表）；安裝程式留在 `python\` 外的 `pkg\` 供之後 `/uninstall` 用。接著 `python -m venv whisper-venv`。其中一步失敗就把這次建立的東西還原（解除安裝、刪 venv）。
- **pip 套件**：兩份鎖定檔由同一次解析產生，**共用套件的版本一定相同**，所以裝第二個元件不會改到第一個元件的套件。分兩步：先 `pip download`（`--require-hashes --only-binary=:all: --no-deps`，可取消，不動環境）到暫存資料夾；全部到齊再 `pip install --no-index --find-links <暫存> --require-hashes --no-deps`。第二步失敗 → 解除安裝「這個元件自己獨有」的套件，回到安裝前。pip 一律用 `-I` 與 `--isolated`（不吃使用者的 pip 設定與環境變數）。
- **移除**：只移除「這個元件獨有、而且其他已安裝元件的鎖定檔裡沒有」的套件與自己的檔案；`python-env` 要等 `image-render`、`asr` 都不在才可移除；`llama-server` 要等兩個模型都不在才可移除。
- **維護鎖（整個安裝、移除、還原期間都鎖著）**：資源分三個——`venv`（`python-env`、`image-render`、`asr` 的套件）、`whisper-model`、`plamo`（`llama-server`、`plamo-*`）。順序：先上鎖 → 檢查相關功能是否使用中（有直播字幕工作階段、PLaMo 的 `inUse`、譯圖進行中）；使用中就放鎖、回 409 `COMPONENT_IN_USE`，不強停 → 停掉閒置的常駐行程（Whisper worker、PLaMo 的 llama-server）並確認已退出 → 才開始改檔 → 工作結束（含還原）才放鎖。鎖著的時候，所有會啟動這些子行程的路徑都要先問鎖：`live-whisper.js` 的 `ensureStarted`、`image-render.js` 啟動譯圖行程前、`plamo-host.js` 的 `sync`／等就緒與 `live-plamo.js` 啟動 llama-server 前（含當掉後的自動重啟）。被鎖擋下的請求回 503 `COMPONENT_MAINTENANCE`（訊息：「正在安裝或移除元件，請稍後再試」），不排隊、不自動重試。`venv` 鎖同時擋語音辨識與譯圖（兩者共用同一個 venv）。
- 裝完跑一次自檢，沒過算安裝失敗並還原。

### API（都走現有的 `/api/*` 授權）

- `GET /api/components`：回 `env`（Node 版本、Claude 找不找得到與版本、顯示卡名稱與顯存、磁碟剩餘空間）與 `components`（代號、狀態、版本、下載大小、安裝後大小、來源頁網址、授權頁網址、用到它的功能、依賴、`blocked` 原因碼、進行中工作的階段與進度）。
- `POST /api/components/install`、`/remove`：內文只有 `{ id, confirm: true }`；`id` 不在清單、沒有 `confirm` → 400。回 202，之後靠 `GET` 看進度。
- `POST /api/components/cancel`：`{ id }`。
- 不收網址、不收路徑、不收版本。清單檔在伺服器啟動時讀一次並驗證（`https`、主機在允許清單、SHA-256 是 64 個十六進位字元、目標是相對路徑且不含 `..`）；驗不過 → 整個元件功能停用（`GET` 回 `manifestError`），其他功能照常。
- 紀錄只寫代號、階段、大小、錯誤碼；不寫完整路徑以外的個人資訊，不寫通行碼。

### 設定頁

- 側欄新增「環境」分頁（固定顯示）。上半是環境列（Node、Claude Code、顯示卡、磁碟），下半一列一個元件：狀態、版本、大小、用到它的功能、按鈕。
- 按「安裝」先跳確認框：下載大小、裝好後占多少、來源（網站名稱＋連結）、授權（連結）；按確認才送出。進行中顯示階段文字與進度條、可取消；進行中每秒查一次，沒有工作時不輪詢。失敗顯示原因與「再試一次」。
- 「移除」同樣先確認。`external` 顯示「已經有了（不是由這裡安裝）」。
- 找不到 Claude（`isolation.reasonCode === 'CLAUDE_NOT_FOUND'`）：環境頁最上面一則提示「沒有 Claude Code 也能用：網頁翻譯可改用 Google 翻譯，有 NVIDIA 顯示卡可改用本機模型」，附到「模型」分頁的連結；寫作輔助、圖片翻譯、直播字幕（引擎選 Claude 時）的分頁上方，以及模型分頁裡只能選 Claude 的那幾列，標「需要 Claude Code」。
- 錯誤訊息：`SPAWN_ERROR` 涵蓋各種啟動失敗（權限、路徑、子行程出錯），不等於沒裝，所以 `err.SPAWN_ERROR` 維持「無法啟動 Claude Code」並補一句「到設定頁的『環境』看原因」。只有伺服器已經確定找不到可執行檔（`isolation.reasonCode === 'CLAUDE_NOT_FOUND'`，以及 `server.js` 包裝 `resolveError` 的那一處訊息）才寫「找不到 Claude Code。請安裝 Claude Code，或到『模型』改用其他引擎」。錯誤碼不變、腳本不改（腳本上原本那句「請看設定頁」就會把人帶到這裡）。
- 新字串三種語言都加。

## 步驟（分三包，各自測試、各自送 Codex 審 diff、各自 commit）

1. **2a 引擎與 API（不含真實網址）**：`components.js`、清單格式與驗證、狀態判斷、下載／解壓／pip／安裝程式的執行、工作與取消、三個路由、和 Whisper／PLaMo／譯圖的「使用中」掛勾。清單先只放格式正確的空清單。全部相依（`https.get`、`spawn`、根目錄、時鐘）可注入，測試用本機的假 HTTP 伺服器與假執行檔。
2. **2b 設定頁與 Claude 可選**：環境分頁、確認框、進度、三種語言字串、Claude 提示與標示、錯誤訊息文字。
3. **2c 真實清單與模型資料夾**：`gen-pylock.js` 產生兩份鎖定檔；填入 Python、llama.cpp、Whisper 模型的網址、大小、雜湊（從各官方來源公佈的雜湊取得；沒公佈雜湊的，下載一次自己算——下載前先問使用者）；`--model-dir`；PLaMo 來源查證。
4. **真機驗收**（下載前逐項先問使用者，列檔名、來源、大小）。

## 測試方式

- `test/components.test.js`：清單驗證（非 https、主機不在允許清單、雜湊格式錯、路徑含 `..`、未知欄位）；狀態判斷（missing／installed／external／blocked 各種原因）；下載（雜湊不符刪檔、大小不符、轉址到不允許的主機拒絕、取消後沒有殘檔）；解壓（壓縮檔內含 `..` 或絕對路徑拒絕、失敗不動舊資料夾）；pip 兩步驟（下載失敗不動環境、安裝失敗只還原這次新增的套件、記在別的元件名下的套件不被移除、自檢失敗還原）；`python-env` 是 external 時不裝套件（缺套件回 `EXTERNAL_ENV`）；維護鎖（上鎖後才進來的語音辨識／譯圖／PLaMo 啟動請求回 `COMPONENT_MAINTENANCE`、檢查完成後立刻進來的請求也被擋、工作結束放鎖、`venv` 鎖同時擋兩個功能）；交易紀錄與復原（在每個階段邊界——下載中、`.new` 解到一半、舊資料夾已改名而新的還沒就位、pip 安裝中、狀態寫入前——中斷後重新啟動都回到「裝好」或「沒裝」其中一個完整狀態，而且不會變成 `external`）；不能取消的階段收到取消會等到安全點；自訂路徑（有效／失效）時 `effective` 的回報；依賴順序（缺依賴不能裝、被依賴不能移除）；使用中回 `COMPONENT_IN_USE`；同時兩個工作回 `COMPONENT_BUSY`；伺服器關機取消工作並清半成品；啟動時清殘留的 `.part`／`.new`。
- `test/components-route.test.js`：三個路由的授權（沒通行碼、非同源拒絕）、內文帶網址或路徑一律拒絕、沒有 `confirm` 拒絕、回應裡沒有通行碼。
- `test/live-whisper.test.js`：三個條件都成立才帶 `--model-dir`；選了其他大小、Haas-ja、資料夾不完整、`installed.json` 記的是別的模型時命令列不變。
- `test/settings-i18n.test.js`：新鍵三種語言齊全。
- 全套：`npm test`。
- 真機（Edge 截圖逐張看）：環境頁在三種語言下的樣子；這台電腦現況應顯示 Python 環境、圖片套件、語音辨識為「已經有了」、PLaMo 相關為「沒有」。把 `whisper-venv` 暫時改名後，依序安裝 Python 環境 → 圖片套件 → 語音辨識，各截安裝前確認框、進度、完成；圖片翻譯與直播字幕各跑通一次；移除語音辨識後圖片翻譯仍可用；取消一次下載後沒有殘檔；最後把原本的 `whisper-venv` 改回來。llama-server 與 PLaMo 2B 安裝後本機翻譯跑通一次（來源定了才做）。把 Claude 的路徑暫時指到不存在的檔（環境變數 `CLAUDE_BIN`，只在測試用的伺服器實例上）看「需要 Claude Code」的標示。

## 不做什麼

- 不改 `live.pythonPath` 等三個路徑鍵「不經 API」的規則；不讓 API 收任何網址或路徑。
- 不把模型或執行檔轉存到這個 repo；不做 CPU 跑本機模型；不提供 `large-v3-turbo` 以外的 Whisper 模型、Haas-ja 的安裝。
- 不動已經手動裝好的環境（`external` 不移除、不覆蓋）。
- 不做 macOS、Linux。
- 階段 3 的東西（Release、install.ps1、資料位置、檢查更新、README、LICENSE）不在這份計畫。

## 風險與未知

- 官方 Python 安裝程式會在「已安裝的應用程式」留一筆、寫使用者層級的登錄；移除靠同一支安裝程式的 `/uninstall`。安裝程式遺失時移除會失敗——那時顯示手動移除的說明，不硬刪資料夾。
- pip 安裝大套件（cu12 約 1 GB 以上）中途斷線：第一步可重跑，已下載的檔留在暫存、雜湊相符就不重抓。
- llama.cpp 的 Release 檔名與 CUDA 版本會變，清單釘死一個 tag；之後要升級是改清單、重新驗收。
- 顯存門檻是估計值，家裡那台實測後再調。
- 沒有 Python 的乾淨環境這台電腦做不到（系統有商店版 Python）；受管安裝完全不使用系統的 Python，驗收時確認 venv 的 `pyvenv.cfg` 指向 `python\`。

## 修訂（2c 實作後；與上文不一致處以這一節為準）

- **Python 不用安裝程式**：改下載官方 NuGet 套件 `python.3.13.17.nupkg`（api.nuget.org；zip 格式，`tools\` 底下有 python.exe、pip、venv），只把 `tools/` 的內容解到 `python\`，再建 venv。不寫登錄檔、不出現在「已安裝的應用程式」、不會動到使用者自己的 Python 3.13；移除就是刪 `python\` 與 `whisper-venv\`。上文關於安裝程式、`pkg\`、`/uninstall` 的段落作廢。
- **沒有紀錄的既有資料夾不動**：`python\`、`plamo\llama\`、`whisper-venv\`、Whisper 模型資料夾已存在、非空、又沒有引擎的紀錄時，狀態給 `TARGET_EXISTS`、不能安裝；引擎只換掉或刪除自己有紀錄的資料夾。
- **下載的保留**：失敗（不是取消）時，大小與雜湊都驗過的下載檔與 pip 的 wheels 留在 `downloads\`，下次安裝同一個元件直接沿用；取消、成功、移除時清掉；開始新工作時清掉不屬於這次的檔。`pip download` 沒有總時限，改成「連續一段時間沒有輸出、資料夾大小也沒變」才判逾時。
- **共用套件的擁有權**：移除 pip 元件時，為別的已安裝元件保留的套件，擁有權轉到那個元件的紀錄。
- **多個來源與授權**：清單的 `extraSources` 列出同一個元件另外會下載的東西（模型、NVIDIA 的執行階段）與各自的授權，確認列一併顯示。
- **暖機**：llama-server 或 PLaMo 模型裝好、自我檢查通過後，受管位置同時有執行檔與模型時，用產品的命令列啟動一次、等 `/health`、送一次短的 `/completion` 再結束。原因：新的 llama.cpp 版本在一台機器上第一次載入與第一次推論時，顯示卡驅動要先編譯並快取運算核心（實測第一次載入超過 30 秒、第一次推論約 19 秒，之後 0.1–0.4 秒）。暖機失敗不算安裝失敗，只記一行紀錄。
- **語音辨識的自我檢查**：匯入 `faster_whisper`、`onnxruntime`、`ctranslate2` 與 `faster_whisper.vad`。

## 計畫審查紀錄

- Codex plan-review 第 1 次（needs-attention，3 high＋3 medium，全部採納）：①往別人建的 venv 裝套件會蓋掉原有版本、還原時還會誤刪 → 不往 external 的 venv 裝，受管 venv 記錄套件歸屬；②只在動手前檢查使用中擋不住安裝期間的新請求 → 涵蓋整個工作期間的維護鎖，所有啟動子行程的路徑都先問鎖；③只存在記憶體的工作撐不過強制結束 → 磁碟上的交易紀錄＋啟動時復原，狀態寫入是其中一個階段，不能取消的階段延到安全點；④受管 Whisper 模型只在選的就是 `large-v3-turbo` 時才用；⑤手動指定的路徑仍然優先 → 分開回報受管位置與實際生效的位置；⑥`SPAWN_ERROR` 不等於沒裝 → 只有確定找不到可執行檔才寫安裝提示，腳本不改。
- 2a（引擎與 API）Codex 審 diff：approve，2 條 medium。①受管 Whisper 模型 worker 還不會用 → 屬於 2c 的 `--model-dir`（清單目前全部 `available: false`），留到 2c；②pip 安裝可能換掉既有套件的版本、還原不會改回 → 已修：清單驗證拒絕跨元件把同一套件釘在不同版本，安裝前比對 venv 既有版本、有衝突就不動環境（`COMPONENT_PIN_CONFLICT`）；`review --verify` 通過。`npm test` 2458 項（1 條 claude-pool 收尾偶發，單獨重跑過）。留下的限制：之後清單要升共用套件的版本時，已裝的元件要先移除再重裝（做元件更新時另外處理）。
- 2b（設定頁「環境」分頁）獨立 Claude 審查（Codex 額度用完）：8 條全修（安裝建議誤顯示、「下載 0.0 MB」、卡在「檢查中」、修復與再試的標籤、POST 逾時、延後取消、重試計數、離開分頁後確認列殘留）。
- 2c（真實清單）獨立 Claude 審查：7 條＋實機 1 條，全部處理——見上面「修訂」一節。
