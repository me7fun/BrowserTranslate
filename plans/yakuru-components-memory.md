# Yakuru 元件依賴閘道（A128）、Haas-ja 元件與代管（A133）、PLaMo 31B 與顯存估計（A130）及顯存監看（A131）實作計畫

> Antigravity CLI 規劃草案（codex-dispatch plan-architect）。conversation：7c0828b3-31f4-49fa-8235-a785be4e125f；產出：2026-12-11T17:04:12.363Z；耗時 472s。
> 草案僅供 Claude 審閱修訂，並需經 Codex plan-review 後才作為實作依據。
> 需求：需求（使用者已決定 A128 a、A129/A133 a、A130 a、A131 b）：yakuru 本機伺服器的設定頁（yakuru/settings.html）與元件系統（yakuru/components.js、components-manifest.json、component-paths.js、對應的 API 路由）。(1) A128：元件還沒裝時，相關設定壓灰＋一行三語提醒＋『去安裝』…

> **Claude 修訂（2026-12-12）**：草案由 Antigravity 產出；Claude 實查 speech.cpp 文件與本機既有的 speech.exe 0.10.1，補上啟動參數、模型名、壓縮檔結構，改了代管策略（跟 PLaMo 一樣看「選了沒」＋60 秒釋放）、外部服務共存規則、孤兒行程標記、Haas 模式的元件依賴、顯存估計納入條件、實際用量的白話說明與超額規則、31B 在小顯卡上的處理。**下面「Claude 修訂」一節優先於後文草案的對應段落。** 實作要以 origin/main（0c44f92 之後）為底，後文行號是草案當時的位置，只當線索。

## Claude 修訂（優先於後文）

### R1　speech.cpp 已查到的事實（取代風險 1 的「未驗證」）
- 啟動：`speech serve <模型檔.gguf 的絕對路徑> --host 127.0.0.1 --port <埠>`（`speech serve --help`、docs/cli.md：MODEL 可以是 `.gguf` 路徑；給路徑就**不會**去 Hugging Face 抓檔）。加 `--no-warmup` 不要（首句會慢）；`--device` 不帶（預設 auto＝第一張 GPU，沒有就 CPU）。
- 環境變數：子行程帶 `SPEECH_NO_UPDATE_CHECK=1`（關掉它自己的更新檢查，不連網）；`SPEECH_MODEL_DIR` 設成受管目錄 `<root>\haas\models`（保險：就算哪天它要找快取，也不會寫進使用者自己的 `%LOCALAPPDATA%\speech.cpp`）。
- 就緒探測：`GET /health` 回 `{"status":"ok"}` 後，再 `GET /v1/models` 確認有 `Haas-ja-v1.0`（實測：同一個 GGUF（sha256 cd5f60b2…）`speech info` 印出的名稱就是 `Haas-ja-v1.0`，`/v1/models` 的 id＝檔內名稱）＝和既有 `DEFAULT_HAAS_MODEL` 一致，不用改預設值。
- 結束：沒有關機 API；停止＝`killTree`（和 llama-server 同一套）。
- 退出碼：1＝失敗（stderr `speech: <code> (<option>): <message>`）、2＝命令列不對。啟動後立刻以 2 結束 → `HAAS_START_FAILED`（log 記 stderr 前 300 字，不記路徑以外的使用者資料）。
- 壓縮檔結構：0.10.1 的資料夾是 `speech.exe`、`speech.dll`、`speech.h`、`speech.lib` 平放；0.17.0 是否外包一層同名資料夾未知 → 解壓後只接受「根目錄」或「唯一一層子資料夾」裡同時有 `speech.exe` 與 `speech.dll`，否則 `COMPONENT_BAD_ARCHIVE`；只搬這兩個檔到 `<root>\haas\speech\`（`.h`、`.lib` 不要）。
- 自檢：`speech.exe --version`，輸出要以 `speech.cpp 0.17.0` 開頭（版本取自清單 `version`）。
- 0.17.0 的實機驗證：只有在使用者從設定頁按「安裝」後才會真的下載（那是使用者的操作）；實作與自動測試用假替身 `fake-speech.js`，不下載真檔。

### R2　代管策略（取代批次 3 第 1 點的啟動條件）
- 「想用 Haas」＝`live.enabled === true && live.asrEngine === 'haas'`，**而且 `haas-ja` 元件已裝好**。和 `plamo-host.js` 的規則一致：看選擇、不看會話；集合變空 → 倒數 60 秒才停（倒數中又選回來就取消）；直播會話正在用（hold）時不停，最後一個 release 才停。
- 不想用或元件沒裝 → 不啟動，`status()` 回 `stopped`／`missing`；設定頁照舊顯示既有的 `liveHaas.probe` 結果（使用者自己開的 speech 仍可用，見 R3）。
- 改了 `live.haasUrl` 的埠 → 先停舊行程、確認結束後再以新埠啟動（不重疊）。
- 崩潰：最多自動重啟 3 次（1、3、9 秒），超過停在 `error`，下次設定存檔或設定頁「重新啟動」才再試（照抄 plamo-host 的語意，不新發明）。

### R3　跟使用者自己開的 speech 共存（新增，草案沒有）
- 舊版使用者是自己執行 `speech serve Haas-ja-v1.0`（`live-haas.js` 檔頭寫明）。啟動前先 `liveHaas.probe(url, model, { force: true })`：
  - 該埠已有服務、`/v1/models` 有設定的模型名 → **當外部服務**：不啟動自己的、`status()` 回 `external`，設定頁寫「使用你自己開的 Haas-ja 服務」。
  - 該埠被別的程式佔住（連得上但不是相容服務，或 `net` 測到 EADDRINUSE）→ `HAAS_PORT_IN_USE`，不啟動、不重試，提示改 `config.json` 的 `live.haasUrl` 埠或關掉那個程式。
  - 沒人聽 → 啟動受管的。
- `live.haasModel` 不是預設值時：受管行程只會提供 `Haas-ja-v1.0`，對不上 → 不啟動，`HAAS_MODEL_MISMATCH`（白話：「config.json 指定的模型名和內建的 Haas-ja 不同」）。

### R4　孤兒行程（取代風險 2）
- `speech serve` 不收未知旗標（退出碼 2），不能照 llama-server 用 `--alias` 帶標記。改用 `--cors-origin http://<marker>.invalid`：`.invalid` 頂級網域保證不會被解析，沒有任何網頁的來源會等於它，所以只是一個無害的命令列標記；`instance.js` 的 `hasMarker` 加這一種寫法（兩種命令列拆法都要命中，規則同既有三種），測試補「`--cors-origin` 後面是 `http://imt-…invalid`」命中、別的 origin 不命中。
- 若實作時發現 0.17.0 對 `--cors-origin` 有格式檢查擋掉 `.invalid`，退回「只靠正常 close() 清子行程」並記成已知限制，不另想辦法。
- （實作後補）退路已做成自動：帶標記的那次還沒就緒就以退出碼 2 結束 → 不帶標記馬上再試一次；成功就在這個伺服器行程內都不帶（log `event=haas-marker-rejected`）；不帶也以 2 結束 → 不是標記的問題，恢復帶標記、照常 `HAAS_START_FAILED`。

### R5　元件依賴與 A128 壓灰（補正批次 4 第 1 點）
- Haas 模式的 worker 仍要 `numpy`、`faster_whisper.vad`、`onnxruntime`，這些由 `asr` 元件的 pip 鎖定檔裝（`DEFS.asr.imports`），不是 `python-env` 本身 → 直播字幕整段（兩種辨識引擎都一樣）需要 `python-env`＋`asr`。`haas-ja` 本身 `deps: []`（不強迫裝 1.6 GB 的 Whisper 模型以外的東西；但 `asr` 目前把套件和模型綁在一起，這次不拆，文案照實說「直播字幕需要先裝『語音辨識』元件」）。
- 直播「辨識引擎」下拉的 Haas-ja 選項：缺 `haas-ja` **而且** `liveHaas.probe` 沒探到外部服務 → 壓灰；探到外部服務就可選（舊用法不被擋）。
- 壓灰只改畫面，**不改、不送任何設定值**；已存的值是壓灰選項時照常顯示、加「（未安裝）」。
- （實作後修正：壓灰改保守）直播字幕與圖片翻譯卡片的總開關那一列永遠不壓灰（至少能關掉）。直播卡只在 `python-env` 確定沒有（也沒有找得到的自訂 Python 路徑）時壓灰其餘列；`asr` 判斷為沒裝時只顯示一行提醒＋「去安裝」，控制項照常可用——`asr` 的存在判斷只認受管的 large-v3-turbo 模型，認不出手動裝的套件、別的大小的 Whisper 或只用 Haas 的人。
- 「去安裝」連結：`#env`，並捲到對應元件那一列（`buildCompRow` 已有每列的 id 就用它；沒有就只跳分頁）。

### R6　顯存估計（補正批次 1 第 1 點）
- 納入條件直接重用既有函式，不另寫一套：PLaMo 用 `plamo-host.js` 的 `plamoWanted(config)` 非空；Whisper 用 `live.enabled && live.asrEngine === 'whisper'`（`live.device === 'cpu'` 時不算顯存）；Haas 用 R2 的「想用 Haas」或外部服務不算（外部服務不歸我們管，但它也佔同一張卡：算進「實際用量」，不算進估計）。
- PLaMo 的額外用量要跟 `live-plamo.js` 的 `-c SLOT_CTX*np`、`-np` 一起算（KV cache 隨並行數長）；常數放 `vram.js`，數字標「估計」。Haas Q8_0 用官方表 0.78 GiB（RTX 2080 實測值）。
- 估計表只在伺服器端一份（`vram.js`），設定頁從 `GET /api/settings` 的 `meta.vram` 讀，不在 settings.html 再抄一份常數。

### R7　實際用量與超額（補正批次 4 第 3 點）
- `nvidia-smi` 的 `memory.used` 是**整張顯示卡**目前用量（含遊戲、瀏覽器、其他程式），文案照實寫：「顯示卡目前已用（含其他程式）」。
- 查詢沿用 `components.js` 的 `defaultExecGpu` 執行方式（固定參數、`execFile`、無 shell、逾時 5 秒），但另開 `vram.queryGpuUsage`，**不改** `defaultExecGpu` 的查詢欄位（既有測試與元件掃描不受影響）。
- 超額規則：估計 > 總量 → 標紅「選的組合可能超過顯示卡記憶體」；實際已用 ≥ 總量的 95% → 標紅「顯示卡記憶體快滿了」；兩者獨立。沒有 NVIDIA → 總量／已用顯示「查不到」，估計照常顯示，不標紅。
- 查詢時機（使用者指定）：只在切進顯示顯存卡的分頁時查一次＋「刷新」按鈕；不輪詢、不在 `setInterval`。存檔後估計值即時重算（純前端計算，不再查 nvidia-smi）。

### R8　PLaMo 31B（補正批次 1 第 2 點）
- `llama-server` 用 `-ngl 99` 全部放顯示卡；31B Q4_K_M 權重約 18.2 GiB，`minVramMb` 設 21000 → 12 GB、16 GB 卡安裝列顯示「顯示卡記憶體不足」（既有 `LOW_VRAM` blocker），不能安裝。這是刻意的（使用者說「大顯卡／Mac 共享記憶體以後再說」）；這次不做部分卸載到 CPU。
- 模型大小下拉：31B 未安裝時壓灰＋「需要約 21 GB 顯示卡記憶體」。
- 本機（RTX 5070 Ti Laptop 12 GB）無法實裝 31B：只靠自動測試＋畫面上看到被擋的提示驗收，回報要寫清楚。

### R10　Codex plan-review 補正（第 1 次）
- **外部服務探測不再只限選了 Haas**：`/api/status` 目前只在 `live.asrEngine === 'haas'` 才回 `haas` 欄位 → 改成「選了 Haas，或 `haas-ja` 沒裝」時都回（沒裝時設定頁才需要知道有沒有外部服務來決定下拉可不可選）；仍是 5 秒快取、最多等 1 秒、不送音訊。
- **probe 加 `force` 選項**：`live-haas.probe(url, model, { force: true })` 略過 5 秒快取與共用中的請求，結果照樣寫回快取；R3 啟動前檢查與 haas-host 的就緒輪詢都用 force。`live-haas.test.js` 補「先探失敗 → 外部服務開了 → force 立刻看到」。
- **worker 等受管服務就緒**：`live-whisper.js` 以 Haas 引擎啟動 worker 前，若 haas-host 狀態是 `starting`（或剛被 sync 觸發），先 `await haasHost.waitReady()`（error → 立刻以該錯誤碼失敗；external → 直接放行；starting（含暖機、當掉後等重啟）→ 一直等到 host 自己的啟動上限 120 秒定成敗，不另設較短的上限——原本照抄 plamo-host 的 30 秒，第一次 GPU 編譯超過 30 秒時 worker 會先 `HAAS_UNAVAILABLE`、之後也不會自動重來；只有狀態太久沒變才以 `HAAS_NOT_READY` 保底）；等待期間會話狀態維持「載入中」，不讓 worker 先 fatal。會話中途切到 Haas 也走同一條。`live-http.test.js` 補「假 speech 延遲 2 秒才 ready，worker 不 fatal、之後出字」。
- **IPv6 位址**：受管行程的 `--host` 跟 `validateHaasUrl` 正規化後的主機走：`127.0.0.1` → `--host 127.0.0.1`；`[::1]` → `--host ::1`；埠檢查也對同一個位址做。`haas-host.test.js` 兩種都測。

### R9　結案清單（封定）
1. 設定頁：元件缺 → 直播整段、圖片翻譯整段、PLaMo 區塊與各下拉的 PLaMo／Haas／尺寸選項壓灰＋一行三語提醒＋「去安裝」；裝好後不用重整頁面就恢復。
2. 元件頁：多出 PLaMo 31B、Haas-ja 兩列，含來源、授權（speech.cpp MIT；Haas GGUF 第三方轉檔與原廠模型 Apache-2.0）、顯存估計。
3. Haas-ja：裝好＋選用 → 伺服器自己開 speech、60 秒沒選就關；使用者自己開的 speech 仍可用；埠被佔有白話錯誤。
4. 顯存卡：總量／估計／實際已用，切分頁查一次＋刷新、超額標紅。
5. 驗收：npm test 全過；Edge 截圖看設定頁每一個被改的分頁（三種語言至少各看一次元件頁）；Haas 代管在使用者從設定頁實際安裝 0.17.0 之前，只用假替身測試；裝好後再實機看（啟動、60 秒後關閉、直播字幕出字）。

## 目標

在 Yakuru 本機伺服器與設定頁（不更動瀏覽器腳本、系統列外殼與版本號）完成四項互相關聯的能力：

1. **A128（選項 a）元件未安裝時壓灰與引導**：所有依賴可選元件的設定區段與下拉選項，在對應元件尚未就緒時壓灰停用，附上單行三語白話提醒與跳轉 `#env` 的「去安裝」連結；元件裝好後自動恢復，絕不自動改寫 `config.json` 已存的值。
2. **A133 / A129（選項 a）新增 `haas-ja` 元件並由伺服器代管 `speech serve`**：將 `speech.cpp` v0.17.0 Windows Vulkan 壓縮檔與 `Haas-616M-ja-v1.0-Q8_0.gguf` 納入可選元件清單，於元件頁標註來源與 MIT／Apache-2.0 兩份授權；選用 Haas-ja 引擎時由伺服器自動啟停 `speech serve`（綁定 `127.0.0.1`、埠取自 `live.haasUrl`、模型指向受管 `.gguf`），沿用既有 `yakuru/live-haas.js` 連線與 `/v1/models` 探測。
3. **A130（選項 a）新增 PLaMo 31B 與全模型顯存估計**：支援 `plamo-31b` 元件與 `plamo.size = '31b'`；以獨立可測的純函式與常數表估算 Whisper、PLaMo 2B／8B／31B、Haas-ja 的大約顯存需求（權重檔大小＋執行額外用量），明確標註為估計值並顯示於元件頁與模型下拉選單。
4. **A131（選項 b）設定頁按需顯示顯存總量／估計／實際用量**：透過受既有安全規則保護的 API 執行 `nvidia-smi` 讀取顯卡總量與目前實際用量，於設定頁同列呈現「顯示卡總記憶體／目前選的組合估計要多少／實際用了多少」，超額時標紅；不設背景輪詢，僅在切進顯示該區塊的分頁時查一次並提供「刷新」按鈕。

## 涉及檔案

### 既有檔案修改

- `yakuru/components-manifest.json`（全檔 1–162）：新增 `plamo-31b` 與 `haas-ja` 兩個元件定義（固定 revision URL、位元組大小、SHA-256、授權頁與 `extraSources`）。
- `yakuru/component-paths.js`（1–62）：新增受管 Haas 目錄與檔案路徑 helper（如 `haasSpeechDir`、`haasSpeechExe`、`haasModelFile`），供 `components.js` 與 `haas-host.js` 共用。
- `yakuru/components.js`：
  - 元件常數與定義：`COMPONENT_IDS`（66）、`RESOURCES`（67，新增 `'haas'`）、`DEFS`（89–99，新增 `'plamo-31b'` 與 `'haas-ja'`）、`DEPENDENTS`（100）、`WARMUP_IDS`（107）。
  - 清單驗證與 GPU 查詢：`validateManifest`（208–324，支援 `haas-ja` 雙檔／雙授權驗證）、`defaultExecGpu`／`parseGpu`（365–380，可共用或擴充解析 `memory.used`）。
  - 路徑與狀態掃描：`P`（496–509）、`scan`（755–777）、`presenceOf`（782–820）、`effectiveOf`（836–854）、`derive`（857–900）、`describe`（輸出估計顯存或供前端對照）。
  - 安裝／移除／清理：`install`／`remove`／`selftest`（支援 `kind: 'haas'` 下載 zip＋gguf、解壓、交換與自檢）、`cleanupStray`（1865–1880，納入 `plamo-31b` 與 Haas 暫存）。
- `yakuru/config.js`：`PLAMO_SIZES`（46）加入 `'31b'`（`validateSettings` 與 `sanitizePatch` 依常數自動生效）。
- `yakuru/live-plamo.js`：`PLAMO_MODEL_FILES`（64）加入 `'31b': 'plamo-3-translate-31b-Q4_K_M.gguf'`（`plamoModelTag` 184–194 與 `plamoAvailability` 200–207 會自動涵蓋 `31b`）。
- `yakuru/live-haas.js`（1–119）：維持既有 `validateHaasUrl`、`validateHaasModel`、`modelIds`、`fetchModels`、`probe` 契約；視需要新增解析 `haasUrl` port 的小 helper（或放置於 `haas-host.js` 呼叫 `validateHaasUrl`）。
- `yakuru/server.js`：
  - 整合 `haasHost` 建立與元件維護掛鉤（505–558：`inUse('haas')`、`stopIdle('haas')`、`onRelease` 重新 `sync`）。
  - 啟動與關機生命週期：`createServer` 啟動時 `haasHost.sync('startup')`（1546 旁）、`handlePutSettings`（1089 旁）與 `handlePatchQuickSettings`（1116 旁）呼叫 `haasHost.sync('settings')`、`close()`（1565 旁）呼叫 `haasHost.close()`。
  - 狀態與新端點：`handleStatus`（1121–1168）於 `haas` 物件附帶代管狀態與錯誤碼，並輸出各元件就緒摘要（或由前端讀 `/api/components`）；新增 `GET /api/gpu` 路由（掛在 `routes` 1424–1461，套用 `apiAuth(req)` 562）。
  - `handleGetSettings`（1004–1026）：`meta` 附帶 `plamoSizes`（含 `'31b'`）與顯存估算常數（或供設定頁直接使用）。
- `yakuru/settings.html`：
  - CSS（18–600）：單選項停用樣式（`.imt-dd-opt[aria-disabled="true"]`）、區塊壓灰與一行提醒＋「去安裝」連結樣式、顯存卡片與超額標紅樣式（`.is-over`）。
  - HTML 結構：`#page-image`（1428–1480）、`#page-live`（1483–1616）、`#page-models`（1619–1733，含顯存摘要卡與刷新按鈕）、`#page-env`（1738–1791）。
  - `I18N` 三語字典（`zh-TW` 2043–2964、`en` 2965–3886、`ja` 3887–4808）：新增 A128／A130／A131／A133 所需鍵與對應錯誤碼說明。
  - 前端邏輯：`createDropdown`（5448–5588，支援選項級 `disabled`）、`COMP_NAMES`（4984–4987）、`PLAMO_SIZES`（5838）、`modelOptions`／`plamoSizeOptions`／`liveAsrOptions`、`renderEnv`／`compMetaLine`／`buildCompRow`（7728–8014）、`renderLive`／`renderLiveAsr`（6417–6490）、`renderImage`（6348–6371）、`route`（8200–8225）與 `load`（8229–8275）。

### 新增檔案

- `yakuru/vram.js`：顯存估算常數表與純函式（模型單項估算、依設定估算目前組合總量、解析 `nvidia-smi` 含 `memory.used` 的輸出、按需查詢 `nvidia-smi` 的薄封裝）。註：`yakuru/tools/make-release.js`（41–59）透過 `GLOBS` 自動打包所有頂層 `yakuru/*.js`。
- `yakuru/haas-host.js`：比照 `yakuru/plamo-host.js` 風格，專責受管 `speech.exe serve` 的啟動、停止、就緒等待、埠衝突與錯誤狀態回報。
- 測試與假替身：`yakuru/test/vram.test.js`、`yakuru/test/haas-host.test.js`、`yakuru/test-fixtures/fake-speech.js`；並擴充既有 `yakuru/test/components.test.js`、`yakuru/test/components-route.test.js`、`yakuru/test/plamo-size.test.js`、`yakuru/test/plamo-routes.test.js`、`yakuru/test/config.test.js`、`yakuru/test/live-haas.test.js`、`yakuru/test/live-http.test.js`、`yakuru/test/security-and-api.test.js`、`yakuru/test/settings-i18n.test.js`。

## 步驟

### 批次 1：顯存估算純函式（A130／A131 基礎）與 PLaMo 31B 後端（A130）

1. **建立 `yakuru/vram.js`（純函式＋常數表＋按需 `nvidia-smi` 查詢）**：
   - 定義 `MODEL_VRAM` 常數表，涵蓋 `whisper:large-v3-turbo`、`whisper:large-v3`、`whisper:medium`、`whisper:small`、`plamo:2b`、`plamo:8b`、`plamo:31b`、`haas:ja`，每項含 `weightBytes`（權重檔大小）與 `overheadMb`（執行期推論緩衝／KV cache 基礎額外用量）；另定 `PLAMO_SLOT_OVERHEAD_MB` 反映 `plamo.parallel > 1` 的額外 KV cache 增量。
   - 實作純函式：
     - `estimateModelVramMb(modelKey, { parallel = 1 } = {})`：回傳 `Math.ceil(weightBytes / 1048576) + overheadMb`（PLaMo 再加 `(parallel - 1) * slotOverheadMb`），純計算無副作用。
     - `estimateSelectionVramMb(settings)`：依目前設定（是否啟用任一 PLaMo 任務＋`plamo.size`＋`plamo.parallel`；是否啟用 `live.enabled`＋`live.asrEngine` 對應 `haas:ja` 或 `whisper:<whisperModel>`）加總出 `{ totalMb, items, isEstimate: true }`。
     - `parseNvidiaSmiUsage(stdout)`：解析 `nvidia-smi --query-gpu=name,memory.total,memory.used --format=csv,noheader,nounits`，回傳 `{ name, totalMb, usedMb }` 或 `null`；若有多卡預設取第一筆有效列（對齊 `components.js:371-380` 的 `parseGpu`）。
     - `queryGpuUsage({ execFile, timeoutMs = 5000 } = {})`：不快取、不輪詢，失敗分類為 `GPU_UNAVAILABLE`（`ENOENT`／無卡／輸出無效）或 `GPU_TIMEOUT`（逾時或被 `ETIMEDOUT`／`killed`），永不拋未處理例外。
   - 簡短示意：
     ```js
     function estimateModelVramMb(key, { parallel = 1 } = {}) {
       const m = MODEL_VRAM[key];
       if (!m) return null;
       const weightMb = Math.ceil(m.weightBytes / (1024 * 1024));
       const extra = key.startsWith('plamo:') ? Math.max(0, parallel - 1) * (m.perSlotMb || 0) : 0;
       return weightMb + m.overheadMb + extra;
     }
     ```
2. **擴充 PLaMo 31B 設定與模型對照**：
   - `yakuru/config.js`（46）：`PLAMO_SIZES` 改為 `Object.freeze(['2b', '8b', '31b'])`。
   - `yakuru/live-plamo.js`（64）：`PLAMO_MODEL_FILES` 新增 `'31b': 'plamo-3-translate-31b-Q4_K_M.gguf'`。
   - `yakuru/components-manifest.json`：新增 `plamo-31b` 條目：
     - URL：`https://huggingface.co/pfnet/plamo-3-translate-31b-GGUF/resolve/6e56ce3dca54c85d05abdadee5fb5471809ebd72/plamo-3-translate-31b-Q4_K_M.gguf`
     - `size`：`19526593952`、`sha256`：`47788c3eb71b830919a8454022381de943a43edfab65dad9e742997028d1f9df`
     - `license`：`PLaMo Community License`、`licensePage`：`https://plamo.preferredai.jp/info/plamo-community-license-en`、`minVramMb` 與 `vram.js` 一致（例如約 20500–21500 MB）。
   - `yakuru/components.js`：將 `'plamo-31b'` 加入 `COMPONENT_IDS`、`DEFS`、`DEPENDENTS['llama-server']`、`WARMUP_IDS`、`scan`（`f.plamo['31b']`）、`effectiveOf`（849）與 `cleanupStray`（1870）。

### 批次 2：Haas-ja 元件引擎擴充（A133 元件面）

1. **共用路徑（`yakuru/component-paths.js`）**：
   - 新增受管路徑函式：`haasSpeechDir(root)`（`<root>\haas\speech`）、`haasSpeechExe(root)`（`<root>\haas\speech\speech.exe`，非 Windows 測試用 `speech`）、`haasModelDir(root)`（`<root>\haas\models`）、`haasModelFile(root)`（`<root>\haas\models\Haas-616M-ja-v1.0-Q8_0.gguf`）。
2. **元件清單（`yakuru/components-manifest.json`）**：
   - 新增 `haas-ja` 條目：
     - `files` 包含兩筆：
       1. `speech-0.17.0-windows-x64-vulkan.zip`（URL：`https://github.com/nyosegawa/speech.cpp/releases/download/v0.17.0/speech-0.17.0-windows-x64-vulkan.zip`、`size: 30189743`、`sha256: eafa1bbf43f8d5476fc0c3c11a2d5d1eae0ffb845ca691fc76d449e6df050dda`）。
       2. `Haas-616M-ja-v1.0-Q8_0.gguf`（URL：`https://huggingface.co/sakasegawa/Haas-ja-v1.0-GGUF/resolve/8cd7a68b89e6e602a8dbad980d0e048cdd998169/Haas-616M-ja-v1.0-Q8_0.gguf`、`size: 656381472`、`sha256: cd5f60b2f1c411404b83fca4a65e3ce30a26d9e951b6a346529e65f22758afeb`）。
     - `sourcePage` 指向 `https://github.com/nyosegawa/speech.cpp/releases/tag/v0.17.0`、`license: 'MIT'`、`licensePage: 'https://github.com/nyosegawa/speech.cpp/blob/main/LICENSE'`。
     - `extraSources` 列出兩筆來源：
       1. `sakasegawa/Haas-ja-v1.0-GGUF`（GGUF 第三方轉檔、speech.cpp 文件指定，授權 `Apache-2.0`）。
       2. `third-intelligence/Haas-ja-v1.0`（原廠模型，授權 `Apache-2.0`）。
   - `ALLOWED_HOSTS`（`components.js:72-77`）已含 `github.com`、GitHub release hosts 與 `huggingface.co`／`.hf.co`，不需放寬白名單。
3. **元件引擎（`yakuru/components.js`）**：
   - `COMPONENT_IDS` 新增 `'haas-ja'`、`RESOURCES` 新增 `'haas'`、`DEFS['haas-ja']` 設為 `{ kind: 'haas', deps: [], resources: ['haas'], features: ['live'], gpuHint: true }`（因 Vulkan 不限定 NVIDIA CUDA，避免非 NVIDIA 機器被 `NO_NVIDIA_GPU` 硬擋；詳見風險章節）。
   - `validateManifest`（208–324）：允許 `haas-ja` 同時具備 1 個 `.zip` 與 1 個 `.gguf` 檔。
   - 安裝流程：沿用現有逐檔下載 `.part` → SHA-256 校驗 → 原子更名至 `downloads/` 的機制：
     - **失敗情境 1（下載中斷）**：中斷的 `.part` 由回滾／`cleanupStray()` 清除；若第 1 檔已驗過、第 2 檔中斷，已通過校驗的第 1 檔保留於 `downloads/` 供重試續用（`retainedBytes` 823–828 已自動扣除磁碟需求）。
     - **失敗情境 2（校驗碼不符）**：SHA-256 不符即刪除 `.part`、拋出 `COMPONENT_HASH_MISMATCH`、執行 `rollback` 不覆蓋既有已裝檔。
   - 解壓與置換：將 zip 解至暫存資料夾（檢查 `hasLink` 437 防 symlink 穿越；若 zip 內部多包一層資料夾則正規化定位 `speech.exe` `(未驗證)`），同時將 `.gguf` 移至 `haasModelFile` 暫存名，再以既有雙目標原子 `swap` + `job.json` 交易紀錄完成提交，並對 `speech.exe --help`（或 `--version` `(未驗證)`）做 `selftest`。
   - `scan`／`presenceOf`／`effectiveOf`／`cleanupStray`：檢查 `speech.exe` 與 `Haas-616M-ja-v1.0-Q8_0.gguf`（含 `rec.size` 比對）；若使用者於 `config.json` 改過非預設 `live.haasUrl`（與預設 `127.0.0.1:8080` 不同且未啟用受管），標示清楚或仍按受管檔判定。

### 批次 3：Haas-ja 伺服器代管（A133 執行面）與 `/api/gpu` 路由（A131 後端）

1. **建立 `yakuru/haas-host.js`**：
   - 設計對齊 `yakuru/plamo-host.js`，提供 `sync(reason)`、`status()`、`stop()`、`waitStopped()`、`inUse()`、`close()`。
   - 啟動條件：`live.enabled === true && live.asrEngine === 'haas'`（切回 `whisper` 或關閉 `live.enabled` 時立即停止 `speech.exe`）。
   - 位址與埠：以 `live-haas.validateHaasUrl(cfg.live.haasUrl, serverPort)` 驗證（拒絕非本機或與 Yakuru 同埠），解析 `port`，固定綁定 `127.0.0.1`。
   - 啟動參數：呼叫受管 `speechExe` 執行 `serve` 子命令（例如 `['serve', '--host', '127.0.0.1', '--port', String(port), '-m', modelPath]` `(未驗證)`，實作前確認 `speech.cpp` v0.17.0 正確旗標），`shell: false`、`windowsHide: true`，並將子行程納入 `server.js` 的 `children` 追蹤集合。
   - 就緒探測：沿用 `live-haas.probe(url, model, { force: true })` 輪詢就緒直到超時（如 15s）或行程退出；`live.haasUrl` 埠變更時先停止舊行程再以新埠重啟。
   - **失敗情境 3（`speech.exe` 啟動失敗或埠被佔）**：
     - 啟動前先以短期 TCP probe／`net.createServer` 檢查 `127.0.0.1:<port>` 是否已被占用（區分「外部已存在可用的 speech 服務」或「埠被其他程式佔用」：若非本程序啟動且該埠已被佔，先以 `live-haas.probe` 確認是否為既有相容服務或直接報 `HAAS_PORT_IN_USE`，避免無意義反覆重啟）。
     - 若 `spawn` 失敗（`ENOENT`／權限錯誤）、行程啟動後立即退出（非 0 exit code）或就緒探測逾時，立即 `killTree` 清理子行程，將狀態設為 `state: 'error'`、`errorCode: 'HAAS_START_FAILED'`（或 `'HAAS_PORT_IN_USE'`／`'HAAS_MISSING'`），記錄 log 且不做無限重試；使用者更改設定、安裝元件完成或重試時再觸發 `sync()`。
2. **串接 `yakuru/server.js`**：
   - 建立 `haasHost` 實例（支援測試注入 `haasCommand`、`haasAvailability`、`gpuQuery`）。
   - 元件維護協作（523–558）：`inUse('haas')` 檢查直播會話正使用 Haas-ja；`stopIdle('haas')` 呼叫 `haasHost.stop()` 並 `waitStopped()`；`maintenance.onRelease` 涵蓋 `'haas'` 時呼叫 `haasHost.sync('maintenance-release')`。
   - 生命週期：啟動後（1546 旁）`haasHost.sync('startup')`；`handlePutSettings`（1089 旁）與 `handlePatchQuickSettings`（1116 旁）呼叫 `haasHost.sync('settings')`；`close()`（1565 旁）呼叫 `haasHost.close()`。
   - `handleStatus`（1157–1167）：在既有 `haas` 物件（沿用 `liveHaas.probe`）合併 `managedState`、`errorCode`、`installed`（`speechFound && modelFound`）；同時確保 `plamo.sizes` 包含 `'31b'`。
   - 新增 `GET /api/gpu`（`handleGpuGet`）：
     - 安全檢查完全照既有路由：`handle()`（1482）強制 `security.checkHost` → handler 第一行呼叫 `apiAuth(req)`（`security.authorizeApi`：驗 `X-Token` 或同源 `Sec-Fetch-Site: same-origin`）。
     - 呼叫 `vram.queryGpuUsage()`，回傳 `{ available, name, totalMb, usedMb, errorCode }`（HTTP 200，標頭 `Cache-Control: no-store`）。
     - **失敗情境 4（`nvidia-smi` 不存在或逾時）**：不回 500，回 `{ available: false, name: null, totalMb: null, usedMb: null, errorCode: 'GPU_UNAVAILABLE' | 'GPU_TIMEOUT' }`。

### 批次 4：設定頁 UI（A128、A130、A131、A133）與三語文案

1. **依賴元件盤點與 A128 壓灰規則實作（`yakuru/settings.html`）**：
   - 全站設定盤點結果（需套用 A128 閘道的項目）：
     1. **直播字幕整段（`#page-live` 1483–1616）**：缺 `python-env` 或 `asr` 時（註：`yakuru/live/whisper_worker.py:974-994` 在 Whisper 與 Haas-ja 兩模式下皆匯入 `numpy` 與 `faster_whisper.vad`／Silero VAD，因此缺少 `python-env` 或 `asr` 時直播字幕完全無法執行）壓灰整個直播設定區塊，上方顯示一行三語提醒＋「去安裝」連結（`href="#env"`）。
     2. **直播語音辨識下拉（`#slot-live-asr`）內的 Haas-ja 選項**：缺 `haas-ja` 元件時壓灰該選項＋下拉下方顯示一行三語提醒＋「去安裝」連結（`href="#env"`）。
     3. **翻譯模型下拉內的 PLaMo 選項（`#slot-live-model` 與 `#page-models` 的 `webpage`／`selection`／`input`／`subtitles`／`live`）**：缺 `llama-server` 或沒有任何可用 PLaMo 模型（`2b`／`8b`／`31b` 皆缺）時，壓灰各下拉中的 PLaMo 選項（不再隱藏，讓使用者知道選項存在但未安裝），並於區塊顯示一行三語提醒＋「去安裝」連結（`href="#env"`）。
     4. **PLaMo 專屬區塊（`#page-models` 的 `#sec-m-plamo` 與 `#sec-m-plamo-gl`）**：
        - `#slot-m-plamo-size` 內的 `2b`／`8b`／`31b` 選項：缺少對應模型元件時個別壓灰該尺寸選項＋單行三語提醒＋「去安裝」連結。
        - 缺少 `llama-server` 或全部 PLaMo 模型時，壓灰 `#sec-m-plamo`（含並行數）與 `#sec-m-plamo-gl` 並顯示一行提醒＋「去安裝」連結。
     5. **圖片翻譯整段（`#page-image` 1428–1480：`#sw-img-enabled`、`#in-img-min-size`、`#sw-img-thinking`）**：盤點確認 `yakuru/image.js:287` 與 `yakuru/image-render.js:33` 依賴 `python-env`＋`image-render`；缺任一元件時壓灰整段＋顯示一行三語提醒＋「去安裝」連結（`href="#env"`）。
     6. **其餘分頁確認不依賴可選元件**：`#page-general`、`#page-floating-ball`、`#page-selection`、`#page-input`、`#page-write`、`#page-subtitles`、`#page-server` 不額外壓灰（Claude 缺失沿用既有 `#wrt-claude-gate`／`#img-claude-gate`／`#live-claude-gate`）。
   - **`createDropdown` 擴充（5448–5588）**：選項支援 `{ value, label, disabled }`；`disabled: true` 設 `aria-disabled="true"` 與壓灰樣式，點擊不觸發 `onChange`，鍵盤 `ArrowUp/ArrowDown/Home/End` 略過停用項目；若目前 `settings` 已儲存的值剛好是停用選項，下拉按鈕照常顯示原值（可加上「未安裝」標示）且絕不送出 `PUT /api/settings` 更改已存值。
   - **自動恢復機制**：`load()`（8229–8275）啟動時於背景呼叫一次 `refreshComponents(false)`（不阻塞首屏）；每次 `refreshComponents()` 完成（含 `#env` 安裝／移除工作結束與「重新檢查」完成）皆呼叫統一的 `renderComponentGates()`，立即更新 `#page-live`、`#page-models`、`#page-image` 的壓灰狀態與選項可用性。若元件功能停用（`NO_ROOT`／`manifestError`）或使用者於 `config.json` 設了有效自訂路徑（`effective.using === 'custom' && effective.customFound`）則視為可用、不誤壓灰。
2. **A130 顯存估計顯示（元件頁與模型下拉）**：
   - 於 `settings.html` 內置與 `yakuru/vram.js` 一致的純估算函式與常數表（或直接讀取 `GET /api/settings` `meta.vram` 常數表以確保單一真相來源），格式化為白話三語標示（例如繁中：`約需 2.3 GB 顯存（估計）`、英：`~2.3 GB VRAM (est.)`、日：`約 2.3 GB VRAM（目安）`）。
   - **元件頁（`#page-env`）**：在 `compMetaLine(c)`（7728–7739）為 `asr`（Whisper large-v3-turbo）、`plamo-2b`、`plamo-8b`、`plamo-31b`、`haas-ja` 附上顯存估計；於 `COMP_NAMES` 加入 `plamo-31b` 與 `haas-ja`；確認 `compExtraLine`（7874–7900）完整顯示 Haas-ja 的 `speech.cpp`（MIT）、`sakasegawa/Haas-ja-v1.0-GGUF`（Apache-2.0，註明第三方轉檔與原廠 `third-intelligence/Haas-ja-v1.0`）。
   - **模型下拉選單**：
     - `#slot-m-plamo-size` 的 `2b`／`8b`／`31b` 選項標籤帶入各自顯存估計。
     - `#slot-live-asr` 的 Whisper 各尺寸與 Haas-ja 選項標籤帶入各自顯存估計。
     - `#slot-m-*` 與 `#slot-live-model` 的 PLaMo 選項標籤帶入目前選定尺寸的顯存估計（如 `PLaMo 3（本機，8B・約需 X.X GB 顯存，估計）`）。
3. **A131 顯存總量／估計／實際用量區塊（按需查詢＋刷新）**：
   - 位置：置於 `#page-models` 頂部（所有翻譯模型與 PLaMo 尺寸都在此頁，最直覺比對）與 `#page-live` 相關處或集中於 `#page-models`（並可在 `#page-env` 顯卡列沿用同函式顯示）；為避免視覺重複，建議放於 `#page-models` 主卡上方（獨立小卡 `#vram-card`），同列清楚顯示三項：
     1. 顯示卡總記憶體（如 `24.0 GB`；無 NVIDIA 或逾時顯示「查不到」）
     2. 目前選的組合估計要多少（註明為估計，列出納入計算的模型如 `PLaMo 8B + Haas-ja`；設定變更時即時重算）
     3. 實際用了多少（由 `GET /api/gpu` 回傳的 `usedMb`；查不到時顯示「查不到」）
   - 超額標紅：當 `totalMb > 0` 且（`estimatedMb > totalMb` 或 `usedMb > totalMb`）時，對應數值與卡片套用 `.is-over`（`var(--c-bad)`）並附白話提醒「可能超過顯示卡記憶體」。
   - **無定時輪詢約束**：不在任何 `setInterval` 內呼叫 `GET /api/gpu`；只在 `route()`（8200–8225）切到顯示 `#vram-card` 的分頁（如 `page === 'models'`，且 `state.loaded`）時呼叫一次 `refreshGpuUsage()`，旁邊放「刷新」按鈕（`#vram-refresh`）供手動重查（查詢中停用按鈕防止重入）。
4. **A133 直播頁 Haas-ja 狀態細修（`#page-live`）**：
   - 更新 `haasStateText(h)`（6436–6441），支援顯示伺服器代管狀態（啟動中、執行中、埠被占用、啟動失敗）與 `live-haas.probe` 探測結果；所有動態字串嚴格使用 `textContent`（禁止 `innerHTML`），符合既有 `settings-i18n.test.js` 靜態守則。
5. **三語字典同步與守則檢查**：
   - 於 `I18N` 三區（`zh-TW`、`en`、`ja`）加入完全對稱的鍵與佔位符，文案維持白話（不用工程術語如「process」、「HTTP」、「exit code」），HTML／JS／CSS 區段不可殘留任何未進字典的中文字。

## 測試方式

所有測試透過 `cd yakuru && npm test`（執行 `node --test test/*.test.js`）或單檔 `node --test test/<name>.test.js` 驗證：

1. **新增 `yakuru/test/vram.test.js`（純函式與 `nvidia-smi` 失敗情境）**：
   - 驗證 `estimateModelVramMb` 對 Whisper 4 尺寸、PLaMo `2b`/`8b`/`31b`（含 `parallel` 1–4 增量）、Haas-ja 的計算結果單調遞增且大於權重檔本身大小。
   - 驗證 `estimateSelectionVramMb` 覆蓋純 Claude、PLaMo＋Whisper、PLaMo＋Haas-ja、直播關閉等組合。
   - 驗證 `parseNvidiaSmiUsage` 正常單卡、多卡、空字串、雜訊格式。
   - 透過注入假 `execFile` 驗證 `queryGpuUsage` 在 `ENOENT`（無 `nvidia-smi`）、非零退出碼與逾時（`killed`/`ETIMEDOUT`）皆回傳 `{ available: false, errorCode }` 且不拋錯。
2. **新增 `yakuru/test/haas-host.test.js` 與 `yakuru/test-fixtures/fake-speech.js`**：
   - 使用假替身模擬 `speech serve` 監聽 `127.0.0.1:<port>` 並回應 `/v1/models`。
   - 驗證：選用 Haas-ja＋直播啟用時自動啟動並達 `ready`；停用直播或改選 Whisper 時停止子行程；變更 `live.haasUrl` 埠時重啟到新埠；維護鎖 `'haas'` 期間暫停並在釋放後恢復；`close()` 確實清理子行程。
   - 驗證失敗情境：目標埠先被另一 `net.createServer` 佔用 → 回報 `HAAS_PORT_IN_USE`；假替身立即 exit 1 或不回應 `/v1/models` 逾時 → 回報 `HAAS_START_FAILED` 且清理殘留行程；受管檔不存在 → 回報 `HAAS_MISSING`。
3. **擴充 `yakuru/test/components.test.js`、`yakuru/test/components-route.test.js`、`yakuru/test-fixtures/components-harness.js`**：
   - 驗證真實 `yakuru/components-manifest.json` 通過 `validateManifest`，且包含 `plamo-31b` 與 `haas-ja`（比對 URL、位元組大小、SHA-256、MIT 與 Apache-2.0 授權與 `extraSources`）。
   - 驗證 `plamo-31b` 安裝／移除／暖機／依賴 `llama-server`／`LOW_VRAM` 檢查。
   - 驗證 `haas-ja` 雙檔（zip＋gguf）安裝、自檢、移除、以及啟動復原。
   - 驗證失敗情境：下載中斷（斷線後 `.part` 清除、已校驗第一檔保留續用）；SHA-256 不符（拋 `COMPONENT_HASH_MISMATCH`、刪壞 `.part`、不破壞既有安裝）。
   - 驗證 `/api/components` 回傳結構含 `plamo-31b`、`haas-ja` 與其授權／來源資訊。
4. **擴充 `yakuru/test/config.test.js`、`yakuru/test/plamo-size.test.js`、`yakuru/test/plamo-routes.test.js`**：
   - `config.test.js`：`plamo.size = '31b'` 通過驗證與 `PUT /api/settings`。
   - `plamo-size.test.js`／`plamo-routes.test.js`：`PLAMO_MODEL_FILES['31b']` 路徑解析、`plamoModelTag` 快取隔離、`/api/status` 的 `plamo.sizes['31b']`。
5. **擴充 `yakuru/test/live-haas.test.js`、`yakuru/test/live-http.test.js`、`yakuru/test/security-and-api.test.js`**：
   - `live-http.test.js`：驗證 `PUT /api/settings` 切到 `asrEngine: 'haas'` 觸發代管啟動並反映在 `/api/status` 的 `haas` 欄位，切回 `whisper` 即停止，不破壞既有 `live-haas.probe` 測試。
   - `security-and-api.test.js`：驗證 `GET /api/gpu` 的 Host 檢查（非 `127.0.0.1:<port>` 回 403）、未帶 `X-Token` 且非同源回 401、帶正確 `X-Token` 或同源 `Sec-Fetch-Site: same-origin` 回 200，且不接受 `POST`（405）。
6. **擴充 `yakuru/test/settings-i18n.test.js`**：
   - 既有靜態守則自動檢驗三語鍵對齊、佔位符一致、無裸中文字、無未用鍵、無 `innerHTML`。
   - 新增 DOM／函式單元測試（沿用檔案內 `run()`、`compHarness()`、`extractFn()` 模式）：
     - A128：`createDropdown` 停用選項不可選且鍵盤略過；缺 `python-env`／`asr` 壓灰直播整段；缺 `python-env`／`image-render` 壓灰譯圖整段；缺 `llama-server`／PLaMo 模型壓灰各下拉 PLaMo 選項與 PLaMo 區塊；缺 `haas-ja` 壓灰 Haas-ja 選項；各提醒均含 `#env` 連結；元件安裝完成重繪後自動解除壓灰；既有 `settings` 物件值未被修改。
     - A130／A133：`compMetaLine` 與下拉選單包含顯存估計標示；`haas-ja` 元件列呈現 `speech.cpp`（MIT）與 `sakasegawa/Haas-ja-v1.0-GGUF`／`third-intelligence/Haas-ja-v1.0`（Apache-2.0）。
     - A131：`route()` 切進 `#models` 觸發一次 `GET /api/gpu`、切其他分頁不觸發、確認無 `setInterval` 輪詢 `GET /api/gpu`；點擊 `#vram-refresh` 重查；超額時套用標紅 class；`available: false` 時顯示三語「查不到」。

## 不做什麼

- 不修改瀏覽器腳本（`yakuru/userscript/translate.user.js`）。
- 不修改系統列外殼與安裝／移除腳本（`yakuru/tray/*`、`yakuru/installer/*`、`yakuru/install*.ps1`、`yakuru/uninstall*.ps1`）。
- 不修改任何版本號（`yakuru/package.json` 的 `version`、腳本 `@version`、`MIN_SCRIPT_VERSION`）。
- 不做 `nvidia-smi` 定時背景輪詢，也不實作 AMD／Intel 顯示卡的實際顯存讀取（無 NVIDIA 時一律顯示查不到）。
- 不在偵測到元件未安裝時自動重設或覆寫使用者已存的 `config.json` 設定值。
- 不讓 Haas-ja 脫離既有 `yakuru/live/whisper_worker.py` 的 Silero VAD 管線，也不重寫 `yakuru/live-haas.js` 既有探測協定。
- 不對 `yakuru/settings.html` 做無關頁面的樣式重構或引入第三方前端套件。

## 風險與未知

1. **`speech.cpp` v0.17.0 壓縮檔結構、CLI 旗標與 `/v1/models` 回傳 ID `(未驗證)`**：
   - `speech-0.17.0-windows-x64-vulkan.zip` 內部的目錄層級（`speech.exe` 是否在根目錄或子資料夾、隨附 Vulkan DLL 清單）、`speech serve` 的精確參數名稱（如 `--host`／`--port`／`-m` 或 `--model`）、以及載入本地 `Haas-616M-ja-v1.0-Q8_0.gguf` 後 `GET /v1/models` 回傳的 `id` 是否與既有 `DEFAULT_HAAS_MODEL = 'Haas-ja-v1.0'` 一致，目前皆未在倉庫內驗證。實作批次 2–3 前須先檢視該 release zip 內容與 `speech serve --help`，若 `/v1/models` 回傳 ID 與預設不同，需確認是否由 `speech serve` 參數指定別名或調整比對／預設值。
2. **孤兒 `speech.exe` 行程清理與 `yakuru/instance.js` `(未驗證)`**：
   - `yakuru/instance.js`（147–158）的 `hasMarker` 目前只辨識 `--imt-instance=`、`--alias`、`-X imt_instance=`。`speech serve` 未必接受未知 CLI 旗標，若不接受則無法像 `llama-server` 靠 `--alias` 在異常崩潰後由新實例自動回收孤兒 `speech.exe`（正常 `close()` 仍會透過 `children` + `killTree` 清理）。若實測支援安全標記旗標可再補上，否則需記錄為已知限制。
3. **Haas-ja 的硬體與軟體雙重依賴**：
   - 軟體面：`yakuru/live/whisper_worker.py`（974–994）即使在 `--engine haas` 下仍依賴 `python-env` 與 `asr`（`numpy`、`faster_whisper.vad`、`onnxruntime` 做 Silero VAD 切句），因此 A128 將「直播字幕整段」綁定 `python-env`＋`asr` 是正確的；需在 UI 文案說明清楚，避免使用者只裝 `haas-ja` 卻疑惑為何直播區仍壓灰。
   - 硬體面：`speech.cpp` 採用 Vulkan 而非僅 CUDA，因此在 `components.js` 中將 `haas-ja` 設為 `gpuHint: true`（提示而非硬擋 `NO_NVIDIA_GPU`），但實際推論效能與 Vulkan 驅動相容性在非 NVIDIA 顯卡上屬 `(未驗證)`。
4. **PLaMo 31B 的磁碟空間與顯存壓力**：
   - 權重檔單檔即約 18.2 GiB（19,526,593,952 bytes），安裝期間（下載暫存＋目標檔＋`DISK_MARGIN_BYTES`）需近 38 GiB 可用空間，`components.js`（887）的 `LOW_DISK` 檢查會自動把關；執行時若同時開啟 `plamo.parallel > 1` 或同時載入 Whisper `large-v3-turbo`，在 24 GB 顯卡上極易觸發顯存不足，A130／A131 的估算與標紅提示應把 `plamo.parallel` 納入計算以提前預警。
5. **顯存估計值為近似值**：
   - 實際佔用會隨 context length、CUDA／Vulkan driver overhead、批次與並行槽數波動；所有顯示文案與常數表須明確標示「估計／約需」，並在 `yakuru/vram.js` 集中管理常數以便後續依實測微調。
6. **既有測試對 `settings.html` 靜態結構與 `make-release.js` 的約束**：
   - `yakuru/test/settings-i18n.test.js` 嚴格檢查函式 2 空白縮排（`extractFn`）、`I18N` 三語對稱、無未用鍵、無 `innerHTML` 與 `api()` 路徑格式；同時 `yakuru/test/make-release.test.js`（及 `yakuru/tools/make-release.js`）若對頂層檔案清單或必要檔有斷言 `(未驗證)`，新增 `yakuru/vram.js` 與 `yakuru/haas-host.js` 後須一併跑完整套測試確認。

## 計畫審查紀錄
- 2026-12-12 Codex plan-review 第 1 次：4 條（外部服務探測死結、worker 未等受管服務就緒、probe 沒有 force、IPv6 位址與固定 IPv4 綁定不一致）全部採納，寫在 R10。
