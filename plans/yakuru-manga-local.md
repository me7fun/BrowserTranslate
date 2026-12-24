# 漫畫本機翻譯接進 Yakuru（P3-5）

草案由 Claude 自己寫（背景對話、有截止時間，沒跑 plan-architect）。分支 `dispatch/p3-manga-local`，起點 `089ce71`。

## 既有知識

查了：`wiki-search.js 本機模式 元件安裝 torch 暖機 快取鍵 直排 描邊 分塊 擬聲 閱讀順序`，並讀主線 `docs/knowledge/decisions/` 的相關頁、`plans/yakuru-manga-two-stage.md`。

| 命中 | 對本計畫的影響 |
|---|---|
| `decisions/manga-local-text-detector.md`〈決定〉〈限制〉 | 沿用：ogkalu、整頁 0.4 → 切 2×2 補漏 0.25 → 收緊；門檻用 `model.safetensors`＋PIL 前處理（試驗時的組合，不換 ONNX，免重定門檻）。避開：補漏去重「包住整頁框 ≥70% 就丟」不照搬（本計畫重定，見第 2 節）。 |
| `decisions/manga-local-ocr-model.md`〈決定〉〈通用做法〉 | 沿用：讀字前套疊去重、收緊框不留白、整頁一批、PaddleOCR-VL 1.5 與 manga-ocr 的選定設定；信心分數擋不乾淨非字框 → 另寫分類規則。暫定 A7-b，讀字做成可換的一層。 |
| `decisions/manga-local-inpaint.md`〈決定〉〈限制〉 | 沿用：單色底填色、`ink2` 遮罩、漫畫版權重載進 repo 內建的 LaMa 官方網路（`lama_net.py`）、補邊不拉伸、灰階轉回、羽化 2 px；驗收逐像素比對與一天停損。 |
| `decisions/manga-two-stage.md` | 沿用：Claude 版兩段式不動；本機版另開一條路線，共用排字函式。避開：不放寬 Claude 版的進入條件。 |
| `decisions/image-translation-claude-not-local-ocr.md` | 範圍限制：一般圖片（商品圖等）仍只用 Claude，本機模式只管漫畫頁；這頁的結論不被推翻（它講的是商業網站圖）。 |
| `decisions/managed-components-install.md`、`pitfalls/gpu-binary-first-run-compile-cache.md` | 沿用：只走清單網址、sha256、`--no-cache-dir`、暖機在提交後且失敗不算安裝失敗；**來源不是官方的元件要先問使用者並在確認列標明來源與授權**（漫畫版權重來自個人帳號，確認列已標明；第三方重新打包的 `big-lama.pt` 不用）。 |
| `pitfalls/userscript-pairs-with-last-opened-settings-page.md` | 驗收：測試埠固定一個；驗完再開一次 8787 的設定頁；這次不改油猴腳本，所以不用加高腳本版號。 |
| `pitfalls/tests-that-always-skip-a-step-never-run-it.md`、`verify-on-real-sites-not-own-fixtures.md` | 測試：假 worker 要會拒絕；驗收用真實漫畫站，自製圖只做回歸。 |
| `pitfalls/background-python-stdin-repl.md` | 程式先寫成檔再執行，不用 heredoc。 |
| 舊計畫 `plans/done/yakuru-manga-second-pass.md`（RapidOCR 第 2 輪） | 已併進 P3、不再照做；「甲畫法」（框外字的畫法）可參考。 |

## 目標

1. 設定頁可選漫畫翻譯用 Claude（預設、行為不變）或本機；選了本機就完全不靠 Claude，一般圖片也走本機。
2. 本機元件在設定頁按安裝能裝起來（使用者按了才下載）。
3. 本機模式整條通：找字 → 讀字 → 翻譯（Google 或 PLaMo）→ 擦字 → 貼譯文，回應形狀與現在相同（油猴腳本不改）。
4. 現有測試全過；Claude 模式行為不變。

## 機制筆記

- 系統與職責：圖片翻譯伺服器端（`image.js`）把一張圖變成譯圖；漫畫路線負責「找到每段台詞、翻譯、畫回去」。元件系統負責把可選的 Python 套件與模型裝進使用者資料夾。
- 症狀所在：漫畫路線只有 Claude 版（規則找框＋Claude 讀字翻譯），沒登入 Claude 就不能用；彩色頁、框外字幾乎全漏。
- 現況為何如此：兩段式定案時本機讀字（Qwen）不合格（見 manga-two-stage）；P3-2～P3-4 比完模型後才有可用的本機組合。
- 改什麼、牽動誰：新增一條本機路線（新檔為主），`image.js` 依設定分流；設定（`config.js`、`settings.html`）、元件（`components.js`、清單、鎖定檔、`gen-pylock.js`）、PLaMo 常駐判斷（`plamo-host.js`、`plamo-translate.js`、`live-plamo.js`）、發佈清單（`make-release.js`）、`THIRD-PARTY.md`。下游：油猴腳本吃的回應形狀不變；設定預設 `claude` 時既有路徑一行都不走新程式。
- 怎麼驗整個系統：既有測試全過；新測試（假 worker 的 Node 測試＋真 Python 的純影像測試）；產品程式在 56 頁樣本上的找字數字對回試驗結果；擦字載入對原程式逐像素相同；測試埠伺服器上從設定頁安裝元件、在 Edge 對四類真實漫畫頁截圖看。

## 設計

### 1. 整體流程與行程

```
image.js runImageJob
  └ image.manga 開著且 image.mangaEngine==='local' → runLocalRoute（新，image-local.js）
       1. worker.analyze(圖)          → { blocks[], why, reader, ms }        （找字＋分塊＋讀字＋分類）
       2. 沒有要翻的字 → 回空的 blocks，畫面顯示「這張圖沒有需要翻譯的文字」；任何情況都不交給 Claude
       3. 翻譯：要翻的 blocks 照閱讀順序 → Google（translatePlain 一批）或 PLaMo（逐塊、帶前文）
       4. worker.render(圖, analyze 回的 blocks（Node 驗過的）, [{id, dst}]) → { mediaType, base64, stats }   （擦字＋貼字）
       5. 組回應 {width,height,blocks:[{box,dir,src,dst}],rendered,partial?}、寫快取（blocks 要有非空的 src：既有的讀快取驗證要求）
```

- **常駐 worker**（新 `yakuru/render/manga_local_worker.py`，由新 `yakuru/manga-local-host.js` 管）：torch 匯入要十幾秒以上，不能每次開行程。協定：stdin／stdout 一行一個 JSON（請求帶 `rid`，回應帶同一個 `rid`；stdout 只放協定、stderr 丟掉；不印圖、原文、譯文、例外訊息，`reason` 只放固定短標記）。指令：`hello`（回版本、裝置、可用的讀字器）、`analyze`、`render`、`shutdown`。**worker 不存狀態**：`render` 自己帶圖與 blocks，不重找字、不重讀字，只重算遮罩與排字。worker 一次只處理一個請求（Node 端排隊，沿用 `MAX_RENDERS=1` 的名額）。worker 啟動後把 `sys.stdout` 換成 stderr、協定另用原本的 stdout 檔案描述元（照 `live/whisper_worker.py`），第三方套件亂印不會污染協定；Node 端略過不是 JSON 或 `rid` 對不上的行、設單行上限，stderr 要讀掉（或 ignore）以免塞住。
- **啟動與收掉**：第一次本機請求才啟動；**閒置 5 分鐘由 Node 計時**收掉（釋放顯存；worker 只在 stdin 結束或收到 `shutdown` 時退出）；崩潰下一次請求重啟一次；伺服器關機、元件維護（`inUse('venv')`／`stopIdle`）時收掉。命令列帶 `--imt-instance=<marker>`（照 `live-whisper.js`，伺服器異常結束後 `instance.js` 才清得到）。啟動＋載模型的期限 180 秒（第一次用顯示卡要編譯運算核心；安裝後暖機這次不做，所以第一次的寬鬆期限留在啟動這一步，不放寬每個指令的期限），平常每個指令 60 秒（CPU 模式 180 秒）。逾時＝殺行程、這次回錯。**取消**：只把這一件標成「結果丟掉」，名額等 worker 回覆或期限到才放（不因取消殺 worker，否則每次翻頁都要重載模型）。推論中顯存不足（OOM）：清顯存後這一件改用 CPU 重跑一次，回應寫實際用的裝置。
- **直譯器與模型路徑**：和 `image-render.js` 一樣由元件根目錄推得（`<根>\whisper-venv\Scripts\python.exe`）；測試模式（`IMT_TEST_MODE=1`）下本機路線**跟著 `IMT_TEST_COMPONENTS_ROOT`** 走（測試埠伺服器才能用測試根目錄裝的元件）。worker 用明確的參數收每個路徑（`--detector-dir --ocr-dir --lama-ckpt [--vl-dir]`），Node 由 `component-paths.js` 算出來給；另外只在測試模式認 `IMT_TEST_MANGA_LOCAL_JSON`（一個 JSON 檔：`{python, detectorDir, ocrDir, lamaCkpt, vlDir}`），開發時可直接指到 repo 外的試驗 venv 與模型，不必等元件裝好。`python -I -B`、`cwd=os.tmpdir()`、環境變數 `HF_HUB_OFFLINE=1`、`TRANSFORMERS_OFFLINE=1`。
- **裝置與讀字器**：worker 啟動時決定。有 CUDA 且空的顯存夠 → cuda，否則 cpu。讀字器（可換的一層，`Reader` 介面：`read_batch(crops) -> [{text, raw, conf, hitLimit}]`）：Node 依「PaddleOCR-VL 元件裝了沒＋有沒有顯示卡」傳 `reader: 'paddle'|'manga-ocr'`；worker 在 paddle 載不起來（顯存不夠、檔不齊）時自己退到 manga-ocr 並在回應寫實際用的。之後使用者改選只用其中一個＝改這一個選擇函式。

### 2. worker 的影像步驟（全部重寫進產品，不 import `tools/` 的試驗腳本；GPL 程式一行不進 repo）

Python 模組放 `yakuru/render/mangalocal/`（套件；worker 用檔案路徑把這個資料夾加進 `sys.path`，因為 `-I`）：

| 模組 | 內容 | 依賴 |
|---|---|---|
| `detect.py` | ogkalu（`RTDetrV2ForObjectDetection`＋自己寫的 PIL 前處理：RGB、雙線性縮 640×640、÷255）；整頁（≥0.4，`text_bubble`＋`text_free`，不分類別 NMS 0.5）＋切 2×2（重疊 12%，一批 4 張，≥0.25，碰內側切線 3 px 丟）；另留 `bubble` 類別框（≥0.4）給分塊用 | torch、transformers |
| `boxes.py` | 純幾何與影像規則：補漏去重、收緊到墨跡（照 `tighten.py` 的做法重寫）、套疊去重、分塊、方向與字級估計、閱讀順序 | numpy、cv2 |
| `ocr.py` | `Reader` 介面＋`MangaOcrReader`（`pytorch_model.bin` 用 `weights_only=True` 載；**不建 `BertJapaneseTokenizer`，用 `vocab.txt` 自己把 id 轉回字**；影像前處理照 PIL 版 224×224）＋`PaddleVLReader`（第二階段；1.5、原生類別、bf16、`OCR:`、貪婪、128 記號、短邊放大到 96、白邊 8、整頁一批；振假名只留括號讀音那條規則，字典規則關掉）；全形轉換自己寫（不加 jaconv）。**不依賴 fugashi／unidic-lite**（unidic-lite 在 PyPI 只有原始碼包，現有安裝流程 `--only-binary` 裝不了）。信心：manga-ocr 把生成序列餵回 decoder 算（成批生成的 `output_logits` 第 2 列起不對，不能用）；PaddleOCR-VL 用 `generate(output_logits=True)`；兩者尺度不同，只有分類的「大字而且讀不準」那條共用 0.6（見第 2 節「分類」） | torch、transformers |
| `classify.py` | 哪些塊不翻（見下） | 無 |
| `erase.py` | 單色底判斷與填色（照 `boxed_check.py` 的做法）、`ink2` 遮罩（照 `masks.py`）、crop 分群／補邊／貼回／灰階轉回（照 `crops.py`）、LaMa 載入（網路定義在 `lama_net.py`，改自 advimman/lama，Apache-2.0；漫畫版 ckpt 用 `weights_only=True` 載、strict 對 key；fp32） | torch、numpy、cv2 |
| `draw.py` | 貼譯文：重用 `manga_render.py` 的排字（`fit_text`／`layout_one`／`draw_fit`／`FontSet`，用 importlib 載入），自己算可排字範圍、字色、描邊（見第 4 節） | numpy、cv2、PIL |

**補漏去重（重定）**：切塊候選依序——①和整頁框交集 ≥ 自身 30% → 丟；②把整頁框 ≥70% 包在裡面的候選：**只包 1 個而且面積超過那個整頁框 3 倍 → 丟候選**（過了①還包得住，代表它比整頁框大很多，多半連眼睛、速度線一起框）；包 2 個以上、或不到 3 倍的留下，交給後面的套疊去重（大框裡最外層小框 ≥2 個 → 拿掉大框；只有 1 個 → 拿掉小框）；③候選之間 NMS 0.5；④候選之間套疊（任一方向 ≥70%）留大的。和試驗腳本的差別只在②（原本一律丟）。驗收：56 頁上框外該翻字不少於 53／55、全部不少於 434／438（試驗 `p32-free-best` 的數字），多出的框數量另報；**②在 56 頁觸發幾次、每次的圖另報，0 次就在報告寫「這條沒驗到」**。

**順序**：整頁 → 補漏（去重對沒收緊的框）→ 收緊 → 套疊去重（小框面積 ≥50% 在大框裡）→ 分塊 → 讀字 → 分類 → 排閱讀順序。

**分塊（使用者拍板的 8 條）**：
1. 同一個 `bubble` 框裡的幾個字框（字框中心在 bubble 框內，且彼此間距 < 1.5 個字）併成一塊（＝一個對話框好幾直行一塊；也把模型拆成兩三框的併回去）。
2. 兩個相連的對話框＝模型給兩個 bubble 框 → 兩塊；互相記成 `neighbors`（翻譯時當前後文）。
3. 框外旁白方框：第一版不另外偵測方框，照框外字處理（一個方框裡的字照第 4 條併成一塊；單色底本來就走填色）——暫時做法，P3-6 看效果再補，報告註明。
4. 框外飄字：`text_free` 之間方向相同、字級差 ≤30%、間距 < 1 個字 → 併一塊。
5. 標音小字：收緊時已含在字框裡；讀字器去掉振假名。
- 退路：`text_bubble` 類別但沒對到任何 bubble 框的字框（模型常把一個對話框拆成兩三框），照第 4 條的幾何條件併（同方向、字級相近、間距 < 1 個字），`kind:'bubble'`、`bubble`＝None。56 頁檢查另報「一個參考塊被拆成幾塊」。
6–8. 擬聲、招牌、頁邊小註、頁碼：見分類。

**分類（不翻的；`skip` 帶原因，全部不擦不寫）**——第一版用規則，P3-6 看實際效果再調：
- `empty`：讀出空字串、或去掉標點空白後沒有字（只有「……」「！？」這類符號的塊也算，原樣留著）；或有字，但假名、漢字、英文字母、數字一個都沒有。
- `runaway`：生成到上限（`hitLimit`），或 2～10 字的同一小段連續重複 ≥8 次；整段都是同一個字的，只在連續 ≥8 次而且整串 ≥20 字時算。
- `pageno`：框外、只有數字（≤4 位）且在頁面外緣 8% 內。
- `margin`：框外、字級 < 頁面字級中位數的 0.6 倍、且在頁面外緣 5% 內。
- `sfx`：框外，下面任一條（另有「大字而且讀不準」一條，見下一點）。ⓑⓒ 的字數不算符號：
  - ⓐ 全是假名（含長音、促音、濁點、驚嘆問號）、字數 ≤8，而且（字級 ≥ 頁面對話字級中位數 1.5 倍，或同一個假名連續 ≥3 個）。
  - ⓑ 短的手寫小擬聲：全是片假名、≤3 個字，而且字級是頁面對話字級中位數的 ≥1.2 倍或 ≤0.91 倍；或促音結尾：全是片假名 ≤4 個字，有平假名的 ≤2 個字。
  - ⓒ 全是假名、整串是同一個單位重複：1 個假名重複 ≥3 次，或 2～3 個假名重複 ≥2 次且整串 ≥4 個假名；常見應答詞與疊字副詞（「はいはい」等，清單見 `classify.py` 的 `SFX_REPLIES`）放行。
- `empty`（框外、上面都沒中時最後判）：讀得出字、但那裡其實沒有字（樹幹、花蕊、書背、效果線被當成字，讀字器硬讀出句子）。下面任一條：
  - ㋐ 找字分數 < 0.4，而且讀字器也沒把握（`conf`：paddle < 0.4、manga-ocr < 0.6）、沒有刪節號。
  - ㋑ 找字分數 < 0.4，而且讀出的字照量到的字級要用掉框面積的 4 倍以上（字塞不進去）。
  - ㋒ 字級 < 頁面對話字級中位數 × 0.6、框的短邊 ≤ 它的 2 倍，而且 `conf` < 0.6、沒有刪節號：畫面裡的裝飾小字，本來就讀不出。
- 信心分數**不單獨拿來擋**（兩個讀字器尺度不同、單獨用擋不乾淨還會誤擋），只和別的條件一起用：上面的 ㋐㋒，和一條 `sfx`：框外、字級 ≥ 頁面對話字級中位數 1.5 倍、去掉符號後 ≤4 個字、`conf` < 0.6、沒有刪節號，五項全中才擋（手寫擬聲被讀成別的字）。兩個讀字器共用這個門檻；它是用同一批 56 頁定的，沒有另一批頁驗過。`conf` 照樣回、記進結果。
- 招牌、書名、手機畫面：第一版不另判，讀得出就翻（等同規則 7 的「讀得清楚就翻」）。
- 框內字（`kind:'bubble'`）只會被 `empty`（空字串、只有符號）、`runaway` 擋。

**字級用字數校正**（讀完字、分類之後；`boxes.font_by_text`）：字壓在畫或網點上、振假名填滿欄距時，幾欄會併成一段、字級量得過大。量到的字級 > √(框面積 ÷ 字數) × 1.6 → 改成 √(框面積 ÷ 字數) × 0.8（只會改小；半形字算半個字）。放在分類之後，擋不擋的結果不跟著變。

**閱讀順序**：日漫右上到左下——照 `manga_detect.py` 現有的排法（由上而下分帶、帶內由右而左；跨頁先右頁）重寫在 `boxes.py`。

**`analyze` 回應**：`{ok, version, why, reader, device, color, jobId, blocks:[{id, box:[x1,y1,x2,y2], kind:'bubble'|'free', dir:'v'|'h', font, src, conf, skip:null|原因, neighbors:[id…]}], ms:{detect, ocr, total}}`。id 照閱讀順序 1..N。不判斷「是不是漫畫」：每張圖都分塊讀字，`why` 只供紀錄（有沒有對話框）；`color` 是有顏色的像素比例（0..1），Node 選 Claude 時用來分漫畫頁。一般圖片的品質限制見報告「要留意的」。

### 3. 翻譯（Node，`image-local.js`）

- 設定 `image.mangaTranslator: 'google'|'plamo'`（預設 `google`：不用另外裝東西；選 `plamo` 而 PLaMo 沒裝或不可用 → 回 PLaMo 現有的公開錯誤，不偷偷改用 Google）。
- Google：`google-text.js` 的 `translatePlain(google, texts, {targetLang…})` 一批；回 `null` 的位置＝這塊沒翻（不擦不寫、標 partial）。
- PLaMo（第二階段，Google 先通）：**不動** `CALLER_LIMITS`、`PRIORITY`、`PLAMO_TASKS`（既有測試對這三張表做完整比對；不認得的 caller 本來就用 webpage 的優先權與上限）；只改 `plamo-host.js` 的 `plamoWanted`（把「`image.manga` 開、`mangaEngine==='local'` 且 `mangaTranslator==='plamo'`」算進去）；`begin({caller:'image', urgent:true, settings})`，逐塊 `session.translate(text, {targetLang, history})`，`history` 帶同頁前面幾塊（含 neighbors）當前後文。
- 分塊標準第 2 條「翻譯時附上旁邊那塊當參考」：PLaMo 靠 `history` 做到；**Google 沒有前後文參數，做不到**——報告列待決策（先照「Google 不附、各塊獨立翻」做）。
- 錯誤：`GOOGLE_PUBLIC`、`PLAMO_PUBLIC` 併進 `image.js` 的 `PUBLIC_ERRORS`（否則會被換成內部錯誤）。致命錯誤（整個引擎不可用）→ 整件失敗；單塊失敗（Google 回 `null`、PLaMo 的 `PLAMO_INVALID／TRUNCATED／EMPTY`）→ 那塊不擦不寫、回應標 `partial`、這次不寫快取。Google 的 `timeoutMs` 用 `timeouts.image`。
- 譯文等於原文 → 不擦不寫（`sameLanguage` 比的是語言代碼，這裡用不上）。
- 譯文長度上限沿用 `MAX_DST_CHARS`。

### 4. 擦字與貼字（worker `render`）

**擦字**（每個要畫的塊）：外圈（收緊框外一圈）是單色（標準差 <18；彩色半透明底 8）→ 收緊到墨跡、填外圈中位數色；否則做 `ink2` 遮罩（不吃到別塊的字框），同頁遮罩外擴 32 px 分群、每邊留 max(96, 長邊) 脈絡、長邊 >1280 才縮、往右下 reflect 補到 8 的倍數，LaMa 補完只貼回遮罩內並往內羽化 2 px，灰階頁轉回灰階。`kind:'bubble'` 一律先試填色。全部要畫的塊先擦完再寫字。LaMa 只在有非單色底的塊時才載入。
- **擦不掉就留原文**：填色範圍漏掉成員框裡 6 成以上的墨（字和框線連在一起、分不開）→ `probe.missed`，這塊不擦不寫，算 `unrenderable`（`partial`）。寧可沒翻，不把譯文疊在原文上。
- **連到框線的手寫大字**：筆畫比框線粗才分得開，只擦粗的那部分、框線留著（要有偵測到對話框）。成員框裡最粗的半寬超過 0.25 字的不是筆畫（反白標題的白底、伸進字框的人影），不拿來擦。
- **字框裡不是字的墨**：收緊到框線外緣的粗黑框、伸進來的黑色人影，不算「沒擦到」、也不擦；粗框的「框線以內」另外交給排版，譯文不壓到框線。字框裡一半白底黑字、一半黑底白字（標題徽章）時只有一種底色、擦不到另一半 → 留原文。
- 網點底上的大字：字大小量到的是網點時，底不當成單色，改走 `ink2`。框外字其實在封閉的單色小框裡（名牌、廣告欄）→ 照對話框填色。白邊自己成一塊、筆畫太細太淡的字，靠白邊找到。

**貼字規則（使用者拍板）**：
- 字級：從原字大小開始；譯文短、排完沒填滿原文範圍 → 往上放大到填滿原文範圍（不超出框）；放不下 → 縮，**最小＝原字六成**；六成還放不下 → 把可排字範圍從「原文範圍」放寬到「框內空白處」（bubble：對話框內部；free：原文框外擴、避開別塊與畫面墨跡）；仍不夠才再縮到 `MIN_FONT`；還放不下＝不擦不寫、算 missed（`partial`）。
- 可排字範圍：`bubble`＝從字框出發、在 bubble 框（沒有就字框外擴）裡沿底色長出的連通區域再往內縮；`free`＝收緊框（外擴一點）。都扣掉別塊的字區。
- 直橫排跟原文一樣（目標語不是中日文時一律橫書，沿用現規則）。
- 字色：原字墨色（墨跡像素的中位數色；細小字大半是反鋸齒的灰，改取離底色最遠的 3 成像素的中位數；黑底白字自然得到白字）。
- 刪節號：中日文譯文裡連續的「...」「。。。」「・・・」換成「…」（逐字直排會變成分開的「。。。」）；直排時「！ ？」之間的空白拿掉。數字裡的點、單一句號、英文不動。
- 描邊：底不是單色，而且是 `free`、或字色和底太近（對話框的深灰底配黑字）→ 加反差色描邊（深字白邊、淺字黑邊），寬約字級 1/8（至少 2 px）；單色底不加。對話框加了描邊就排不下時，退回不描邊。
- 直排的數字與英文：連續半形英數 ≤2 個 → 打橫擠一格（縱中橫）；更長的英文 → 整段轉 90 度。先看 `manga_render.v_cells` 現在做到哪，缺的在 `draw.py` 補（需要改 `manga_render.py` 的共用函式時，Claude 版的輸出不能變：既有測試全過，另跑既有圖的前後逐像素比對）。

**`render` 回應**：`{ok, mediaType, base64, width, height, stats:{items, drawn, missed, tooLong, unrenderable, vertical, shrunk, free, filled, inpainted, …}}`；錯誤碼沿用 `IMAGE_TOO_LARGE｜IMAGE_UNSUPPORTED｜RENDER_UNAVAILABLE｜RENDER_FAILED`。

### 5. Node 端接線

- 新 `yakuru/manga-local-host.js`：worker 生命週期與指令排隊（仿 `plamo-host.js`／`live-whisper.js` 的寫法與測試替身注入）。
- 新 `yakuru/image-local.js`：版本常數（`LOCAL_VERSION='manga-local-v3'`、`LOCAL_RENDER_VERSION='manga-local-render-v2'`；改找字／讀字／分塊／分類加前者，只改擦字貼字加後者）、`analyze`／`render` 輸出驗證（白名單、框在圖內、id 連號、字數上限）、翻譯、快取鍵、組回應。
- `image.js`：`translateImage` 取設定快照多讀 `image.mangaEngine`、`image.mangaTranslator`；`runImageJob` 在選了本機時只走本機路線、不往下走；`jobKey` 與快取鍵含引擎。快取：文字 `{task:'image', model:'local', promptVersion:LOCAL_VERSION, input:{imageHash, targetLang, translator, reader, plamo?}}`（`reader`＝Node 要求的那個；worker 實際退到別的讀字器或裝置出狀況時這次不寫快取；translator 是 plamo 時加 `glossaryFingerprint(設定快照)`）、譯圖再加 `renderVersion`；本機路線沒有路線快取。
- **失敗時**：本機元件沒裝 → 設定頁把「本機」選項擋住（見下），真的送到時回 `MANGA_LOCAL_NOT_INSTALLED`（503，訊息寫缺哪個元件、或改用 Claude）；worker 啟動失敗、逾時、輸出不合 → 回既有的 `IMAGE_RENDER_FAILED`／`IMAGE_RENDER_UNAVAILABLE`（**不退回 Claude**：使用者選本機可能就是沒登入或不想用額度）；沒字可翻不算失敗；取消、關機、維護照舊。本機路線不寫 `state.mangaFailed`。
- `config.js`：`image.mangaEngine`（`'claude'|'local'`，預設 `claude`）、`image.mangaTranslator`（`'google'|'plamo'`，預設 `google`）；`validateSettings`、保守退回表。
- `settings.html`（圖片翻譯頁）：在「漫畫頁」開關下面加「漫畫翻譯用」（Claude／本機）與「本機模式的翻譯」（Google／PLaMo）；本機元件沒裝時選項旁顯示「要先安裝本機元件」並連到環境頁；三語字典、`GATE_NEEDS`、`COMP_NAMES` 等同步。只有 `image.manga` 開著時這兩個選項才有作用（關著＝灰掉）。給使用者看的字用白話。
- `server.js`：`imageDeps` 帶入 host 與 google／plamo；元件維護鉤子把 worker 算進 `venv` 的使用者；`/api/settings` 的 `meta` 加 `mangaLocal:{installed}`（只看安裝紀錄與檔案，不跑 Python；`security-and-api.test.js` 對 meta 做完整比對，要同步改）。
- `vram.js` 的本機模型估計這次不做（延後）。

### 6. 元件

兩個新元件（裝進共用的 `whisper-venv`；和既有鎖定檔共有的套件釘同一版——transformers 5.27.1 的相依宣告接受 asr 釘的 huggingface-hub 2.6.0、tokenizers 0.23.3）：

| 代號 | 內容 | 依賴 |
|---|---|---|
| `manga-local` | pip：torch 2.11.0+cu128（**所有人都裝這一版**：沒有 NVIDIA 顯示卡時照樣用 CPU 跑，代價是多下載；CPU 精簡版延後）、transformers 5.27.1、safetensors 與完整相依閉包（`--no-deps`；PaddleOCR-VL 實測需要 torchvision／accelerate 的話一起釘）；模型放 `<根>\models\manga-local\{detector,manga-ocr,lama}\`：ogkalu（`config.json`、`preprocessor_config.json`、`model.safetensors`）、manga-ocr（設定檔、`vocab.txt`、`pytorch_model.bin`）、`lama_large_512px.ckpt` | `python-env`、`image-render` |
| `manga-ocr-vl` | PaddleOCR-VL 1.5 載入需要的檔（約 1.93 GB；不抓遠端 `*.py`），放 `<根>\models\manga-ocr-vl\`；沒有 NVIDIA 顯示卡時擋住不給裝 | `manga-local` |

- **一份鎖定檔** `requirements-manga.txt`。CUDA 版 torch 讓 pip 自己抓：這個元件的 `pip download` 多帶 `--extra-index-url https://download.pytorch.org/whl/cu128`（雜湊照樣釘在鎖定檔，`--require-hashes --only-binary=:all: --no-deps`；pip 的連線本來就不經 `ALLOWED_HOSTS`）；`pip install` 維持 `--no-index --find-links`。`gen-pylock.js` 加「手動釘選」項（不在 PyPI 的 wheel：檔名、大小、sha256 從 pytorch.org 索引頁取）。
- **每個元件各擁有一個頂層模型資料夾**，各寫自己的 `installed.json` 當認領記號（重裝、修復、venv 重建後能認回，不互相蓋掉）。
- **引擎要改的點**（`components.js`）：`COMPONENT_IDS`、`DEFS`、`DEPENDENTS`（`python-env`→`manga-local`、`image-render`→`manga-local`、`manga-local`→`manga-ocr-vl`；venv 重建時相依元件紀錄的處理）、模型放置 `placeModel` 參數化（目標資料夾、記號內容；現在寫死 Whisper）＋新增「多個檔放進一個資料夾（可含子資料夾）」的 kind、移除時只刪自己的資料夾、`installSelftest`、`resourceOf`、自檢名單（`describe`）、`foreignTarget`、`cleanupStray`；清單裡同一元件的下載檔 `name` 不可重複（加前綴如 `detector-config.json`，最終檔名用 `target`）。
- **自檢分兩種**：狀態查詢（設定頁每次查都會跑）只做輕量檢查——`importlib.util.find_spec`／`importlib.metadata.version` 確認套件在＋模型資料夾的 `installed.json` 與檔案大小，不真的 import torch；真的 `import torch, transformers` 與 `torch.cuda.is_available()` 只在安裝的 selftest 階段做，用獨立的寬鬆期限（300 秒；冷啟動匯入 torch 要十幾到五十秒，剛裝完防毒第一次掃更慢）。
- 安裝後暖機這次不做（現有暖機是 llama-server 專用流程）；第一次使用的寬鬆期限放在 worker 啟動那一步（見第 1 節）。
- 每個檔案的網址釘 commit、sha256 與大小以實際檔為準（見 `C:\Users\micke\.claude\jobs\6cefc519\tmp\compfacts\`）。
- 清單 `extraSources` 列出每個模型的來源與授權（ogkalu Apache-2.0、manga-ocr Apache-2.0、PaddleOCR-VL Apache-2.0、LaMa 網路程式 Apache-2.0〔內建在 repo，不下載〕、漫畫版權重 模型卡 MIT〔個人帳號發佈〕、PyTorch BSD-3、transformers Apache-2.0、NVIDIA 執行庫）；`THIRD-PARTY.md` 加列與相依小表；`make-release.js` 的 `REQUIRED_FILES` 與測試加新 `.py` 與鎖定檔。
- 設定頁：`COMP_NAMES`／`COMP_MANUAL`／`COMP_BLOCKERS`（`NEEDS_MANGA_LOCAL` 等）與三語字典要和 `COMPONENT_IDS` 一致（`settings-i18n.test.js` 強制）。
- 大小（以實際為準）：torch 約 3 GB＋模型約 1 GB；加 PaddleOCR-VL 再約 2 GB。

## 涉及檔案

新增：`yakuru/image-local.js`、`yakuru/manga-local-host.js`、`yakuru/render/manga_local_worker.py`、`yakuru/render/mangalocal/{__init__,detect,boxes,ocr,classify,erase,draw}.py`、`yakuru/components/requirements-manga.txt`、`yakuru/test-fixtures/fake-manga-local.js`＋各包自己的 Python 案例檔（一包一檔，不共用）、`yakuru/test/{image-local,manga-local-host,manga-local-py,manga-local-ocr,manga-local-erase,manga-local-draw}.test.js`、`yakuru/tools/manga-local-check/`（開發用：56 頁找字對數、擦字逐像素比對、樣本整條跑出並排頁；不進產品路徑）。

修改：`yakuru/image.js`、`config.js`、`settings.html`、`server.js`、`components.js`、`components-manifest.json`、`component-paths.js`、`tools/gen-pylock.js`、`tools/make-release.js`、`plamo-host.js`、`THIRD-PARTY.md`、對應測試（`config`、`settings-i18n`、`components*`、`gen-pylock`、`make-release`、`plamo-host`、`image*`、`security-and-api`）。`render/manga_render.py` 盡量不改（`v_cells` 已有兩位數字打橫、三位以上數字與兩個字母以上英文轉 90 度；只差「兩個英文字母打橫」，在 `draw.py` 先處理）。不動 `plamo-translate.js`、`live-plamo.js`、`vram.js`。不改：`userscript/translate.user.js`、`render/manga_detect.py`、`render/image_render.py`、`prompts/`。

## 步驟（實作與複核分開派；每包做完自己跑相關測試）

1. **包 A（元件）**：元件兩個、清單、鎖定檔、`gen-pylock`、路徑、`THIRD-PARTY`、`make-release`、元件測試。先做完就能在測試根目錄裝出可用的環境。
2. **包 B（worker 影像核心）**：`detect`、`boxes`、`classify`＋純影像測試；`tools/manga-local-check` 的 56 頁找字對數。
3. **包 C（讀字）**：`ocr.py` 兩個讀字器＋對回試驗結果（同一批框讀出的字和試驗 run 逐塊比）。
4. **包 D（擦字）**：`erase.py`＋逐像素比對腳本（對原程式黑盒；停損計時從這包開工算起）。
5. **包 E（貼字）**：`draw.py`＋合成圖測試（放大、六成、框內空白、描邊、黑底白字、縱中橫、轉 90 度）。
6. **包 F（Node 接線）**：worker 入口 `manga_local_worker.py`、host、`image-local.js`、`image.js` 分流、設定、設定頁圖片頁選項、`plamoWanted`、`server.js`、Node 測試、`make-release` 清單。模組介面與 block 資料結構派工前先寫死（`C:\Users\micke\.claude\jobs\6cefc519\tmp\interfaces.md`，定稿後內容併進各模組檔頭）。`settings.html` 與 `settings-i18n.test.js`：包 A 改元件字典那幾段、包 F 改圖片頁那幾段（各自只用精準替換，不重排檔案）。B～E 開發期直接用 repo 外的試驗 venv 與模型，不等包 A；包 A 最先開工。
   順序：先用 manga-ocr＋Google 把整條打通，再接 PaddleOCR-VL 與 PLaMo。
7. **整合**：測試根目錄用設定頁安裝 → worker 整條跑 4 類樣本頁出並排頁 → 修。
8. **獨立複核**（最強模型，只看程式與原始資料，不看實作者回報）→ 逐條查證 → 修 → 驗收一次。
9. **Edge 驗收**（Claude in Chrome、測試埠）：設定頁、安裝過程、四類真實漫畫頁（一般對話框、框外字多、黑底、彩色）的頁首、正文、頁尾、選單；驗完重開 8787 設定頁。
10. 報告、進度檔、總表、收尾。

## 測試方式

- `cd yakuru && npm test` 全過（既有偶發失敗照 todo.md 那條判斷：單檔重跑過就算）。
- 新 Node 測試：假 worker（會回錯、會逾時、會中途死掉）下的分流、快取鍵、設定預設不變、翻譯器選擇、partial、元件狀態與安裝流程（假下載工具）、設定頁三語字典齊全。
- 新 Python 測試（真 Python、沒有 venv 就跳過；不需要 torch 的才進 `npm test`）：收緊、去重、分塊、分類、閱讀順序、填色、遮罩、排字規則。
- 開發用檢查（要 torch、要 repo 外樣本，不進 `npm test`）：56 頁找字數字、讀字逐塊對回、擦字逐像素、整條並排頁；另量有顯示卡與只用 CPU 的每頁秒數（寫進報告）。
- 截圖驗收見步驟 9；回報分開寫「截圖看過的」與「只有程式驗的」。

## 不做什麼

- 不改油猴腳本、不改 Claude 版漫畫路線與一段式的行為、不發版（不改版號、不開 tag／Release、不 push）。
- 不為一般圖片另做規則或設定（選本機時照漫畫的做法處理）。
- 條漫（P3-7）、40 頁整條驗收與授權確認（P3-6）。
- 不做 ONNX、不做 bf16 擦字、不做 PLaMo 以外的本機翻譯模型、不做讀字器的設定頁選項（自動選）。
- 窄對話框的兩處個別尺寸退步（todo.md）不在這包修。

## 風險與未知

- **CUDA 版 torch 下載**：約 3 GB，經 pip 的 `--extra-index-url`；pip 在這條路上的進度、逾時、雜湊核對要實際裝一次確認。沒有 NVIDIA 顯示卡的電腦裝 `+cu128` 版用 CPU 跑，這台機器只能用「藏起顯示卡」（`CUDA_VISIBLE_DEVICES` 空）模擬，真的沒顯示卡的電腦沒驗。
- **PaddleOCR-VL 的相依**：試驗環境有 torchvision 與 accelerate；產品裡要不要，包 C 實測（缺了載不起來或換成 PIL 版處理器使結果不同，都要對回試驗結果）。
- **顯存**：PLaMo 佔 3–6 GB，再加 PaddleOCR-VL 4.6 GB＋擦字 2 GB＋找字 0.3 GB，12 GB 卡會很滿；worker 載入前看空的顯存，不夠就退 manga-ocr 或 CPU。8 GB 以下的卡沒實測。
- **分類規則是第一版**：擬聲與非字框會有漏擋與誤擋，P3-6 看 40 頁再調。
- **分塊**：bubble 框漏掉時同框的幾欄不會併；框外飄字的併法是幾何近似。
- **貼字**：放大填滿與六成下限是新規則，Claude 版沒有，排字函式重用時要注意別改到 Claude 版輸出。
- **速度**：有顯示卡估 3–5 秒／頁（找字 0.6＋讀字 1.5＋擦字 0.5＋翻譯＋排字）；只用 CPU 估 10–15 秒（manga-ocr 3.9＋找字 4.5＋擦字 4），超過 10 秒目標——照實量、寫進報告。
- **擦字停損**：比對沒過做滿一天就停，報告給使用者決定；不自己改回 LaMa。
- **來源不是官方的模型檔**：只剩漫畫版權重（個人帳號發佈），確認列已標明。
- **已裝舊版元件的**：引擎不比對清單版本，舊的 `big-lama.pt` 留著不用、照常能翻；要清掉就移除再安裝。
- 截止 2026-12-18 15:00：做不完的部分寫交接。

## 審查紀錄

- 2026-12-18 獨立代理（Fable、思考量高）審：判定要修。採納——元件改成一份 `+cu128` 鎖定檔經 pip 的額外索引、不用 fugashi／unidic-lite（PyPI 只有原始碼包）、每元件一個模型資料夾與認領記號、補引擎改動清單與 `DEPENDENTS`、自檢分輕重、worker 不存狀態（`render` 自帶圖與 blocks）、取消不殺 worker、閒置由 Node 計時、實例 marker、stdout 保護、OOM 退 CPU、補漏去重②加面積比保護並另報觸發次數、`manga:false` 收緊並寫路線快取、信心第一版不拿來擋、`PUBLIC_ERRORS` 併入 Google／PLaMo 代碼、不動 `PRIORITY`／`CALLER_LIMITS`／`PLAMO_TASKS`、快取鍵加 PLaMo 指紋、沒對到 bubble 框的字框加併塊退路、回應 blocks 要有 `src`、介面先寫死與檔案擁有者。延後——CPU 精簡版、安裝後暖機、`vram.js` 估計、旁白方框偵測。沒照建議的——PaddleOCR-VL 不延到這項之外（派工指令要求照 A7-b 做），只排在整條通之後；Google 路線的前後文做不到，列報告待決策。
