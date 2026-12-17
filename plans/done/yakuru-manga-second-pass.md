> 沒照這份做：已併進「不用登入 Claude 也能翻」那個工項，以 .claude/state/p3-manga-local.md 為準

# 漫畫頁第 2 輪找字（對話框以外的台詞）

> 第 0 階段（試驗）已做完並通過，使用者選「甲」畫法（A165 a）。第 1、2 階段由唯讀規劃代理（Opus）起草、Claude 修訂，並已照獨立代理第一次審查的意見改過（見計畫審查紀錄）。標「未驗證」的項目要在實作前或實作中量過。驗收的 Claude 呼叫預算要先得到使用者同意（A166）。

## 既有知識
- 搜「RapidOCR、OCR、onnxruntime、找字、可選元件、元件安裝」→ 命中 `docs/knowledge/decisions/image-translation-claude-not-local-ocr.md`（「為什麼不用本機 OCR」「什麼情況可以重新評估」）：RapidOCR＋機器翻譯整條本機路線在商業圖上不合格，失敗點是把圖示當字（辨識分數 0.9 以上、門檻擋不掉）、並排按鈕併成一塊、描邊大字擦不乾淨。影響：避開——OCR 只提供候選框，翻不翻、讀字、翻譯仍交給 Claude；驗收沿用「原圖／現行版／新版並排逐張看」。
- 命中 `docs/knowledge/decisions/manga-two-stage.md`（「結果」「限制與已知取捨」「試過但沒採用」）：第 1 輪抓不到黑底白字、網點底上沒框線的旁白、沒框的大字台詞、很小的尖刺泡；放寬 text-heavy 試過收回；偵測器版本在快取鍵裡；縮圖會掉小字。影響：沿用兩段式架構，第 2 輪補的正是這幾類。
- 這次的找字原型（暫存區 `a162-samples`：`code\twopass.py`、`out\report.json`）：10 頁、第 1 輪沒框到而該翻的字 10 處。第 1 輪框塗白後跑 RapidOCR（rapidocr 3.10.1、PP-OCRv6 small；頁面先放大到主字級約 30 px，不放大 548 寬的頁會漏整欄黑底字）找回 8 處；2 處有找到但被本機規則判成擬聲（小泡「め…」、設計字「屈辱」）；誤抓 1 處（衣服上的印刷字）。影像規則法 3／10、誤抓 5，不用。每頁多 0.6–1.4 秒（跨頁 2.4 秒）＋模型載入 1.5 秒。只驗了「找不找得到」。
- （新增）`decisions/managed-components-install.md`：元件裝到自己的資料夾、pip 一律加 `--no-cache-dir`、下載只走清單網址並核對雜湊、暖機放在提交之後。影響：新元件照 pip 元件的既有流程走，不另開安裝路線。
- （新增）`pitfalls/tests-that-always-skip-a-step-never-run-it.md`：每個測試都跳過的那一步等於沒測過；拆成「判斷」與「動作」，動作換成替身實際跑一次；替身要和真的對象一樣會拒絕。影響：真 OCR 的整合測試要能在本機強制跑（見「測試方式」）；OCR 後處理用假引擎測。
- （新增）`pitfalls/heuristic-rules-under-adversarial-review.md`：規則式判斷送審前，先定安全方向與「已知不處理」清單。影響：本計畫的安全方向是「寧可少框、少畫、少走漫畫路線」，已知不處理分成往安全方向錯、往危險方向錯兩組，寫在「已知不處理」。

## 目標
使用者決定（A162 a）：漫畫頁加第 2 輪找字。第 1 輪照舊用 `render/manga_detect.py` 找白底對話框。第 2 輪把第 1 輪的框遮掉，用本機文字偵測找剩下的字（黑底獨白、花紋／網點底旁白、沒框大字台詞、漏掉的小泡），和第 1 輪的框一起編號交給 Claude，由它判斷翻不翻並翻譯，再畫回去。文字偵測做成可選元件，沒裝時行為和現在完全一樣。

## 第 0 階段：先證明走得通（試驗，不進產品路徑）
放暫存區，程式從 worktree 複製或 import，不改 `yakuru/` 底下的檔。

1. 輸入：原型的 10 頁與每頁的第 1 輪框、第 2 輪候選框（`out\report.json`）。本機不做「擬聲／台詞」的最後判定，候選框全部送 Claude（只先丟掉辨識分數極低、讀不出任何日文字的）。
2. 送 Claude：沿用兩段式的做法（標號圖＋提示），提示新增第 2 輪框的說明，請它對每個編號回類別與譯文。類別分兩組。要翻：台詞、獨白、旁白、說明字卡。不翻：擬聲、手寫效果字、標題與話數、衣服招牌等印刷物、不是字。用真的 Claude、和產品同一個模型設定，呼叫方式照 `yakuru/image-manga.js` 走的那條（寫成跑完自己結束的 node 腳本，不起常駐伺服器）。
3. 畫回去（非白底）提出並實作兩個候選，逐頁比較：
   - 甲：取樣原字色與周圍底色，用底色蓋掉原字筆畫（只蓋筆畫與其細邊，不蓋整個框），再用原字色寫譯文；底不是純色（網點、花紋、畫面）時加一圈底色描邊。
   - 乙：在字的範圍鋪一塊半透明底板（黑底鋪黑、淺底鋪白），譯文寫在底板上，不嘗試還原底圖。
   沒框大字壓在畫面上的（「なんという」）兩種都試，看哪個不傷畫面。
4. 產出：每頁並排圖（原圖｜現行 0.16.20 的結果｜新版甲｜新版乙）與一張手機看得清楚的總覽。
5. 門檻：10 處該翻的至少 8 處翻出來而且看得過去；0 處把人物或畫面擦壞；擬聲、衣服招牌字不被翻；第 1 輪原本翻好的框不受影響。
6. 另外量：Claude 這一步的耗時與輸入大小和現行相比；候選框很多的頁（擬聲多）會不會讓 Claude 漏回或錯位。
7. 沒過就停，結論寫成決策頁素材（試了什麼、哪裡不行、下次從哪接）。過了把並排圖給使用者看，選甲或乙，再往下。

## 第 0 階段結果
- **做法**：第 1 輪 `manga_detect.py` 找白底對話框（紅框）。接著把第 1 輪的框塗白、頁面放大到主字級約 30 px，跑 RapidOCR（rapidocr 3.10.1、PP-OCRv6 small、onnxruntime，CPU）找剩下的字（藍框）。紅框藍框一起編號，同一張標號圖送 Claude，回每個編號的類別與譯文。紅框照現行畫法畫，藍框用甲畫法畫（只蓋掉原字筆畫、用原字色寫譯文）。
- **數字**：10 頁、真 Claude 20 次呼叫 0 失敗。10 處該翻的字翻出 8 處；沒擦壞畫面；擬聲、衣服招牌字不翻；第 1 輪框範圍內像素變動 0；每頁耗時與現行同級（輸入多約 1,000 tokens；Claude 2.7–9.2 秒）。
- **沒翻的兩處**：
  - 「め…」：第 2 輪的框框在頭髮上，沒框到字（找字那步的問題）。
  - 「屈辱」：Claude 回的譯文等於原文，所以不畫。
- **觀察**：
  - 提示明寫只看框裡面，Claude 仍會讀框外的字。
  - 紅框的類別會隨提示浮動：同一框 v1 判擬聲、v2 判台詞。
  - 候選框 15–17 個的頁，編號全部回齊。
  - 10 頁裡 9 頁第 1 輪就已判成漫畫，只有招式字卡頁（hr4）是第 1 輪 0 框（`why=empty`）。
  - 4 張少年ジャンプ＋頁只有今天的譯圖、沒有原圖，不能當之後的回歸輸入。
- **試驗程式**（暫存區 `second-pass\code\`，唯讀參考）：
  - `render2.py` 的 `analyze()`／`draw_A()`＝甲畫法，`layout()`＝借 `manga_render.fit_text`。
  - `prep.py` 的 `mark2()`＝分色標號。
  - `call.js`＝十類解碼的複本。
  - `image-manga-2p-v2.md`＝提示。
  - 找字原型 `a162-samples\code\twopass.py` 的 `round1()`／`build_mask()`／`method_a()`：遮罩、放大規則、RapidOCR 參數、併欄。
  - 真 OCR 的 venv：暫存區 `251639829416\scratchpad\ocr-venv`。
- **哪些搬進產品、怎麼搬**：
  - `method_a` 的放大規則、RapidOCR 參數、併欄原樣搬進 `render/manga_ocr.py`。
  - `prep.py` 的「讀不出日文字而且分數 < 0.6 就丟」搬進 `manga_ocr.py`。
  - `analyze()` 搬進 `render/manga_glyph.py`，找字的篩選和甲畫法共用。
  - `draw_A()` 搬進 `manga_render.py`。
  - `mark2()` 併進 `manga_detect.mark()`（每塊帶顏色）。
  - 提示整理成 `prompts/image-manga-v3.md`（例句換掉，見第 2 階段）。
  - 乙畫法、`classify()`（本機擬聲判定）、影像規則法（`method_b`）不搬。

---

## 決定摘要（第 1、2 階段共用）

| 項目 | 決定 | 理由 |
|---|---|---|
| 分包 | A 元件化、B 找字＋甲畫法＋版本常數（Python 與 Node 同一包）、C 提示與接線。共三包 | 每包可以各自驗收；A、B 不改變路線與畫面 |
| 元件代號 | `manga-ocr`（顯示名見第 1 階段） | 和 `image-render` 並列，`features: ['image']` |
| 裝在哪 | 和 `image-render`、`asr` **同一個** `whisper-venv` | 系統只有這一個受管 venv，偵測腳本固定用它的 `python.exe`（`image-render.js` 的 `defaultInterpreterPath`）。`components.js` 已有「多元件共用 venv、同套件同版本、移除時轉讓擁有權」的機制。另開 venv 得改直譯器路徑與 python-env，得不償失 |
| onnxruntime 衝突 | 不衝突：`requirements-asr.txt` 鎖的是 CPU 版 `onnxruntime==1.32.0`（沒有 `-gpu`），和試驗用的同版本 | 新鎖定檔把共用套件釘在和 asr 相同的版本（清單驗證本來就擋「同套件不同版本」）。另加一條檢查：`gen-pylock` 的整個 `PINS`（所有鎖定檔的聯集）不能同時出現 `onnxruntime` 與 `onnxruntime-gpu`——兩者裝進同一個資料夾會互相覆蓋，而且套件名不同、清單驗證擋不到 |
| 模型 | 隨 rapidocr wheel 內附（`rapidocr/models/PP-OCRv6_det_small.onnx` 9,929,594 B、`PP-OCRv6_rec_small.onnx` 21,234,383 B、`ch_ppocr_mobile_v2.0_cls_mobile.onnx` 585,532 B，wheel 的 RECORD 有各自的 sha256） | 不另外下載；wheel 的雜湊由鎖定檔 `--require-hashes` 驗，模型等於一起驗了 |
| 離線安裝包 | `make-release` 不帶 wheel 與模型，只多帶鎖定檔與兩支新 .py | 現行就只打包 `components/requirements-*.txt`，所有元件都是使用者按安裝時才下載 |
| 第 2 輪程式放哪 | 新檔 `render/manga_ocr.py`（找字）＋`render/manga_glyph.py`（筆畫分析，numpy／cv2 而已）；`manga_detect.py` 用 importlib 載入前者 | `manga_detect.py` 的規則是「只用 numpy、cv2、PIL」，沒裝元件時連 import 都不能碰到 rapidocr；筆畫分析給找字的篩選和甲畫法共用 |
| 行程 | 偵測仍是一次請求一個行程，第 1、2 輪在同一個行程（省一次 Python 啟動）。**不做常駐工作行程**（列後續，見第 2 階段「效能」） | 常駐行程要管閒置、當掉重啟、維護鎖的 stopIdle、記憶體，牽動面大；先量實際體感再決定 |
| 畫法 | 甲併進 `manga_render.py`（新函式 `draw_text2`），排字共用 `fit_text`／`draw_fit`／`FontSet` | 紅框畫法一行不改；藍框只換「可排字範圍、擦字、顏色描邊」 |
| 畫法拿框 | 藍框的框由 Node 隨請求送給畫法，畫法**不重跑 OCR**（第 1 輪照舊重跑，便宜） | 重跑 OCR 會再多 2–4 秒；藍框本來就存在文字快取裡 |
| 字數兜底 | 偵測輸出的每個藍框帶 OCR 讀到的字數 `n`（只有數字，不是內容），存進文字快取，畫前拿它和 Claude 讀的原文字數比 | OCR 與 Claude 是兩個獨立來源；Claude 把框外的字讀進來時兩邊字數對不上，那一塊就不擦不寫 |
| 第 1 輪框內像素不變 | `draw_text2` 結束前無條件把保護區還原成只畫紅框的結果 | 由結構保證，不靠每個步驟各自避開 |
| 退回層級 | 元件沒裝、OCR 失敗、逾時、行程當掉、輸出不合 → 只用第 1 輪＝現行漫畫路線；藍框畫失敗 → 只畫紅框；紅框沒有要畫的而且藍框一塊都沒畫上 → 一段式；第 1 輪本身失敗 → 一段式（照現行） | 裝了元件的人在任何一頁都不該比沒裝更差 |
| 第 1 輪 0 框的頁 | 不處理：第 1 輪判成不是漫畫的圖一律不跑第 2 輪（招式字卡頁照舊走一段式） | 「一般圖片絕不跑 OCR」維持成立；要做的前提見「後續」 |
| 版本 | `DETECT_VERSION` `detect-v2`→`detect-v3`、`MANGA_RENDER_VERSION` `manga-render-v2`→`manga-render-v3`（Python 與 Node 在包 B 同一個提交改）；新 `OCR_VERSION='text2-v1'`；提示 `image-manga-v3`（只在有 OCR 時用，包 C）；程式 `0.16.22`（包 C） | 見第 2 階段「版本與快取鍵」 |

---

## 第 1 階段：元件化（包 A）

行為不變：這一包只讓元件裝得起來、移得掉、自檢過得了，翻譯流程還不會用到它。

### A-1 元件定義（`yakuru/components.js`）
- `COMPONENT_IDS` 在 `'image-render'` 後面插入 `'manga-ocr'`。
- `DEFS['manga-ocr'] = { kind: 'pip', deps: ['python-env', 'image-render'], resources: ['venv'], features: ['image'], imports: 'from rapidocr import RapidOCR; import onnxruntime, shapely, pyclipper, omegaconf' }`。
  - 依賴 `image-render`：numpy／cv2／PIL 由它提供，所以新鎖定檔不重複列這三個。
  - 為什麼不是 `import rapidocr`：rapidocr 3.10.1 的 `__init__.py` 是延後載入，只 import `utils.typings`；`from rapidocr import RapidOCR` 才會載入 `rapidocr.main` 並連帶驗到 colorlog、requests、tqdm、cv2。只寫 `import rapidocr` 的話，缺這些套件時設定頁會顯示「已安裝」，但每次偵測都失敗。
- `DEPENDENTS`：
  - `'python-env'` 加 `'manga-ocr'`（venv 重建時作廢它的紀錄，對應 `commitInstall` 第 1763 行）。
  - 新增 `'image-render': ['manga-ocr']`：裝了漫畫找字時不能移除圖片套件。
- `gatherFacts()` 第 805 行的自檢清單加 `'manga-ocr'`。狀態用的自檢只跑 `imports`，不載入模型；耗時約 1 秒（**未驗證**，包 A 驗收時量）。
- `installSelftest()` 加 `case 'manga-ocr'`：跑 `venvPython -I -B <app>/render/manga_ocr.py --selftest`，最後一行 JSON 是 `{ok:true}` 才算過，時限沿用 `selftestMs`（60 秒）。
  - 這個自檢要另寫一個小函式，不走 `runSelftest` 的 `-c`。
- `effectiveOf()`：落到最後的 `{ using: 'managed' }`，不用改。
- 新的 blocker `NEEDS_IMAGE_RENDER` 由 `derive()` 的通用規則產生，不用改程式，只補設定頁字典。
- 移除時共用套件的處理用既有的 `runRemove`／`commitRemove`，不用改程式。擁有權看的是安裝前後的差（`components.js` 1489–1495 行），所以順序決定誰擁有共用套件：
  - **asr 先裝、再裝漫畫找字**：onnxruntime 記在 asr 名下。移除漫畫找字 → onnxruntime 留著。移除 asr → onnxruntime 因為漫畫找字的鎖定檔要它而留下，擁有權轉給漫畫找字（走轉讓程式，1814–1824 行）。
  - **漫畫找字先裝、asr 後裝**：onnxruntime 記在漫畫找字名下。移除漫畫找字 → 共用套件轉給 asr，asr 自檢仍過。移除 asr → 不發生轉讓，onnxruntime 留著。

### A-2 鎖定檔（`tools/gen-pylock.js` → `components/requirements-manga-ocr.txt`）
- `PINS` 新增以下版本（取自試驗 venv 的 `dist-info`）：

  | 套件 | 版本 |
  |---|---|
  | rapidocr | 3.10.1 |
  | pyclipper | 1.4.0 |
  | shapely | 2.2.0 |
  | omegaconf | 2.4.0 |
  | six | 1.17.0 |
  | requests | 2.34.2 |
  | urllib3 | 2.8.0 |
  | certifi | 2026.11.20 |
  | charset-normalizer | 3.5.3 |
  | colorlog | 6.12.0 |

- 共用套件一律用 asr 已釘的版本：onnxruntime 1.32.0、flatbuffers 25.12.19、packaging 26.4、protobuf **7.36.2**、pyyaml 6.0.4、tqdm 4.70.1、colorama 0.4.6、idna **3.21**。
  - 試驗 venv 是 protobuf 7.37.0、idna 3.22。相依宣告上沒有衝突（onnxruntime 1.32.0 只要求 `protobuf>=4.25.8`，requests 要求 `idna<4,>=2.5`）；實際跑不跑得起來由包 A 的真引擎測試確認。
- rapidocr 執行期的 import：`utils/log.py` 要 colorlog，`utils/download_file.py` 要 requests、tqdm，`model_resolver.py` 要 omegaconf。所以 `Requires-Dist` 全部列，不用 extras（`rtl`）。
- **必改**：現行 `SETS['requirements-asr.txt']` 是「PINS 扣掉 IMAGE」的寫法，加 PINS 會把新套件誤塞進 asr。改成明確列出的清單；`--check` 要確認 `requirements-asr.txt`、`requirements-image.txt` 一個位元組都不變。
- 新增 `SETS['requirements-manga-ocr.txt']`，內容是上面兩組（新套件＋共用套件）。
- 雜湊由工具向 PyPI JSON 取，取法照現行。下載合計寫進檔頭註解，填回清單的 `downloadSize`。預估約 50–60 MB（**未驗證**，以工具算出的為準）。
- 工具與測試加一條檢查：整個 `PINS`（所有鎖定檔的聯集）不能同時有 `onnxruntime` 與 `onnxruntime-gpu`。

### A-3 清單（`components-manifest.json`）
- `"manga-ocr": { available: true, version: "rapidocr-3.10.1", sourcePage: "https://pypi.org/project/rapidocr/3.10.1/", licensePage: <RapidOCR 的 LICENSE 頁>, license: "Apache-2.0", downloadSize: <工具算的>, installedSize: <裝完量的 site-packages 增量>, requirements: "requirements-manga-ocr.txt", extraSources: [PP-OCRv6 模型（PaddleOCR，Apache-2.0）, onnxruntime（MIT）] }`。
  - `installedSize` 約 1 億 bytes：rapidocr 33 MB＋onnxruntime 54 MB＋其他，**未驗證**。
  - 模型與授權頁網址實作時查 PyPI 中繼資料與 RapidOCR repo 後填（**未驗證**）。
- 不寫 `files`：pip 元件不另下載檔。

### A-4 `render/manga_ocr.py`（這一包只做引擎包裝與自檢）
- `OCR_VERSION = 'text2-v1'`、`RAPIDOCR_VERSION = '3.10.1'`。
- `load_engine(limit_side_len)`：延後 import rapidocr。
  - 版本用 `importlib.metadata.version('rapidocr')` 取（rapidocr 沒有 `__version__` 屬性，模組層的 `__getattr__` 只認 `RapidOCR` 等四個名字，其餘丟 `AttributeError`），要等於 3.10.1；三個模型檔都在套件的 `models\` 裡。
  - 用試驗相同的參數建引擎：`Global.log_level='warning'`、`Global.text_score=0.3`、`Det.limit_side_len`、`Det.box_thresh=0.3`。
  - **明確帶三個模型檔的路徑**（設定鍵 `Det.model_path`、`Cls.model_path`、`Rec.model_path`，rapidocr 的 `config.yaml` 有這三個鍵）。給了 `model_path` 就完全不呼叫下載；不給時 rapidocr 會核對 sha256，不符就重新下載並寫進 site-packages，所以一定要帶。
  - Rec 的字表：模型有 `character` 中繼資料時不下載；內附模型有沒有這個中繼資料**未驗證**，由斷網測試確認。
- 失敗分類（給偵測用的固定短標記，不印例外訊息）：
  - 環境類：`import`、`version`、`models`、`engine`。**第一次推論之前的任何例外都歸環境類**（建引擎、載入模型、onnxruntime 載入失敗都是 `engine`），不落到 `exc:`。
  - 推論中：`exc:<類別名>`、`memory`。
- `--selftest`：
  - 用 PIL 畫一張 360×120 白底黑字的小圖，字自編（例：「テスト文字列」），字型找系統的 `YuGothB.ttc`／`msgothic.ttc`。
  - 跑一次引擎。有字型時要讀到 ≥1 個框、而且讀出的字有 ≥2 個和畫上去的相同；沒字型時只要求引擎建得起來、跑完不丟錯。
  - stdout 最後一行 `{ok, boxes, font, loadMs, ms}`。
- 規則同另外兩支：`-I -B`、不寫檔、stdout 只出 ASCII JSON、stderr 不帶內容。rapidocr 的 colorlog 寫 stderr，Node 本來就丟掉。

### A-5 設定頁「環境」分頁（`yakuru/settings.html`）
- `COMP_NAMES`、`COMP_MANUAL` 加 `'manga-ocr'`；`COMP_BLOCKERS` 加 `NEEDS_IMAGE_RENDER`。三語字典新增以下鍵：

| 鍵 | zh-TW | en | ja |
|---|---|---|---|
| `comp.nameMangaOcr` | 漫畫找字（對話框以外的字） | Comic text finder (text outside bubbles) | 漫画の文字検出（吹き出しの外の文字） |
| `comp.manualMangaOcr` | 要手動安裝的話：在 whisper-venv 裡用 pip 安裝 rapidocr 3.10.1（onnxruntime 要是 1.32.0，和語音辨識相同）。 | To install by hand: use pip in whisper-venv to install rapidocr 3.10.1 (onnxruntime must be 1.32.0, the same as speech recognition). | 手動でインストールする場合：whisper-venv で pip を使って rapidocr 3.10.1 を入れてください（onnxruntime は音声認識と同じ 1.32.0 にしてください）。 |
| `comp.bkNeedsImage` | 要先安裝「圖片翻譯的 Python 套件」 | Install “Python packages for image translation” first | 先に「画像翻訳用の Python パッケージ」をインストールしてください |

- 沒裝時：環境分頁照通用列顯示（狀態「沒有」、安裝按鈕、下載大小、授權連結）。圖片翻譯分頁的漫畫找字開關變灰並提示去安裝（包 C）。翻譯行為完全照舊。

### A-6 其他
- `THIRD-PARTY.md`「可選元件」表加 rapidocr、PP-OCRv6 模型；pip 一併安裝的套件表加這次新增的 10 個（授權取自各套件中繼資料，實作時查，**未驗證**）。
- `tools/make-release.js` 的 `REQUIRED_FILES` 加 `components/requirements-manga-ocr.txt`、`render/manga_ocr.py`（`manga_glyph.py` 在包 B 才加進清單）；`test/make-release.test.js` 第 151–153 行的期望清單跟著改。
- `test-fixtures/fake-component-tool.js`（不改的話 manga-ocr 在 harness 裡永遠裝不起來）：
  - 模組表（28–30 行）加 rapidocr、shapely、pyclipper、omegaconf（認不得的模組一律失敗，126–128 行）。
  - venv 的假 python 加「執行腳本 `--selftest`」的分支（現在 `-c` 與 `-m pip` 以外的參數直接回 1，165 行），記錄命令列。
  - 可用環境變數設定自檢回 `{ok:false}`。
- 版本：包 A 不升程式版本（包 C 統一升）。

### A 的測試
- `test/components.test.js`：
  - 真清單驗證過，鍵等於新的 `COMPONENT_IDS`。
  - 新鎖定檔可解析，和 asr／image 的共用套件版本相同；故意改一個共用套件版本 → `MANIFEST_INVALID`。
  - 漫畫找字已裝時 `image-render` 的 `canRemove=false`。
  - 沒有 image-render 時 blocker 是 `NEEDS_IMAGE_RENDER`。
  - asr 先裝、再裝漫畫找字 → onnxruntime 不在漫畫找字名下；移除漫畫找字後 onnxruntime 還在。
  - **轉讓（完整順序）**：asr 先裝 → 裝漫畫找字 → 移除 asr → onnxruntime 轉給漫畫找字（斷言走到轉讓，紀錄裡擁有者換了）。
  - **反方向**：漫畫找字先裝 → 裝 asr → 移除漫畫找字 → 共用套件轉給 asr，asr 的自檢仍過。
  - `installSelftest('manga-ocr')` 確實去跑 `manga_ocr.py --selftest`：假執行檔記下命令列；假執行檔回 `{ok:false}` 時安裝失敗並還原。
- `test-fixtures/components-harness.js`：`REQS`、`fullManifest` 加漫畫找字（測試用的假版本）。
- `test/components-route.test.js` 第 165 行的元件順序。
- `test/gen-pylock.test.js`：新 SET 的內容；asr SET 不含新套件；整個 `PINS` 裡 `onnxruntime` 與 `onnxruntime-gpu` 不並存。
- **真引擎測試（這一包就加）**：新檔 `test/image-manga-ocr.test.js` 的真引擎部分，受 `YAKURU_REQUIRE_OCR` 控制（規則見「測試方式」）：
  - `manga_ocr.py --selftest` 成功（這同時確認 protobuf 7.36.2、idna 3.21 跑得起來）。
  - 斷網：在 Python 裡把 `requests.Session.request`、`socket.create_connection` 換成會丟錯的替身，`--selftest` 仍成功。
  - `-I -B` 從暫存資料夾啟動仍成功。
  - 執行前後 venv 的 `site-packages` 沒有新檔、既有檔的修改時間不變（確認不寫檔、不重新下載模型）。
- 真的 pip 安裝不在 `npm test` 裡，在驗收時做（見下）。

### A 的驗收
- `npm test` 全過；`node tools/gen-pylock.js --check` 過。
- **本機實裝**（Edge 設定頁「環境」分頁實際操作、逐步截圖）：
  1. 這台機器的 whisper-venv 已有 asr（onnxruntime 1.32.0）。按「安裝」漫畫找字 → 下載、pip 安裝、自檢都過 → 狀態「已安裝」。`state.json` 的紀錄只含新增的套件；`%LOCALAPPDATA%\pip\Cache` 沒有新增。
  2. 裝好後跑 `YAKURU_REQUIRE_OCR=1 npm test`：真引擎那幾條確實有跑、全過。
  3. 按「移除」→ 新套件拿掉、onnxruntime 還在、asr 自檢仍過。
  4. 再裝一次。
- 估行數：components.js 約 +45、gen-pylock.js 約 +45、鎖定檔（產生）約 +60、清單 +20、manga_ocr.py 約 +140、settings.html 約 +20、THIRD-PARTY.md 約 +15、fake-component-tool.js 約 +30、測試約 +280。

---

## 第 2 階段：接線（包 B、C）

### 版本與快取鍵
- **偵測標記（tag）**：
  - 第 2 輪有在用時是 `'detect-v3+text2-v1'`，否則是 `'detect-v3'`。
  - 第 2 輪有在用＝`image.manga` 開＋`image.mangaText` 開＋元件檔案在＋這個行程沒判定 OCR 環境壞掉＋這張圖這個行程裡沒有「需要重新偵測而且偵測失敗過」。
  - 三把漫畫鍵（路線、文字、譯圖）與「失敗過的圖」的鍵，原本放 `DETECT_VERSION` 的地方都改放 tag。這就是「元件有沒有裝」進快取鍵的方式：裝了之後同一張圖換鍵、重新偵測。
- **提示版本**：tag 不含 `+text2` 時用 `image-manga-v2`（＝現行，解碼也照 v2 的六類一字不改）；含時用 `image-manga-v3`。文字鍵的 `promptVersion` 跟著 tag 決定，偵測前就算得出來。
- **畫法版本**：`manga-render-v3`。紅框的畫法不變，但畫法程式改了，統一升一號。程式還沒發佈，舊快取作廢無妨。
- **版本常數在哪一包改**：`detect-v3`、`manga-render-v3` 在包 B，Python（`manga_detect.py`、`manga_render.py`）與 Node（`image-manga.js` 的 `DETECT_VERSION`、`MANGA_RENDER_VERSION`、`fake-manga.js` 的版本字串、三個測試檔寫死的字串）同一個提交。`image-manga.js` 第 108、283 行會比對版本，兩邊不同步的話每張漫畫頁都會偵測失敗、退回一段式。提示版本常數（`image-manga-v3`）在包 C 才加。
- **Node 怎麼在偵測前知道元件在不在**：`image-manga.js` 新增 `ocrInstalled(env)`。從 `defaultInterpreterPath` 推 venv 根目錄，看 `Lib\site-packages\rapidocr\__init__.py` 與三個模型檔在不在（`fs.existsSync` 4 次，不跑 Python）。使用者手動裝了別版 rapidocr、檔名對不上時，算沒裝。
- **OCR 環境壞掉**（`state.ocrEnvBroken`，設了之後所有圖都當沒裝）。兩種情形會設：
  1. 偵測回 `second.state='failed'`，`reason` 是環境類（`import`／`version`／`models`／`engine`）。
  2. **連續 2 張不同的圖**帶 `second` 的偵測逾時或行程當掉（沒有 JSON 就結束）。計數放 `state.ocrBadStreak`（記最近一張圖的雜湊，同一張圖不重複算）；任何一張圖的第 2 輪成功（`second.state='ok'`）就歸零。設記號時記一行 log。
  - 清掉記號的時機：元件的安裝／移除工作結束，或伺服器重開。接點是 `server.js` 第 754 行的 `maintenance.onRelease`（釋放的資源含 venv 時）。`image.js` 的 state 是每個 queue 一份（`stateByQueue`），所以 `image.js` 另外匯出一個清除函式（清掉所有 queue 的 `ocrEnvBroken` 與 `ocrBadStreak`）給 `server.js` 呼叫。
  - 不用時間過期：記號代表的是「環境還沒被修好」這個狀態，修好的唯一途徑就是元件工作或重開。
- **單張圖的兩個記號**（都是行程內、有上限的 `createBoundedSet`）：
  - `ocrFailed`（鍵＝`imageHash|tag`）：這張圖帶 `second` 的偵測失敗過。之後這張圖**需要跑偵測時**改用不含 OCR 的方案。
  - `text2RenderFailed`（鍵同上）：這張圖含藍框的畫圖失敗過。之後這張圖畫圖時不帶 `text2`。和偵測失敗分開記，因為畫法不需要 OCR，兩者該退的層不同。

### 包 B：第 2 輪找字＋標號＋甲畫法＋版本常數（Node 還不送 `second`；路線與畫面不變，快取鍵換版）

**B-0 這一包的協定規則**
- `second`（偵測請求）、`red` 與 `text2`（畫法請求）都是**選填**。缺 `red` 時當成等於第 1 輪框數；缺 `text2` 時只畫紅框。包 B 期間 Node 送的請求和現在一樣，Python 端都要照常接受。
- 偵測輸出**一律**帶 `red` 與 `second`：沒帶 `second` 的請求輸出 `red=regions.length`、`second:{state:'off'}`。`test/image-manga-detect.test.js` 第 234、236 行是整個物件比對，期望值要跟著加這兩個欄位。
- Node 端同一個提交改：`image-manga.js` 的 `DETECT_VERSION='detect-v3'`、`MANGA_RENDER_VERSION='manga-render-v3'`；`checkDetectOutput` 接受多出來的 `red`、`second` 欄位（包 B 只驗形狀、不使用）；`fake-manga.js` 與三個測試檔的版本字串。
- 這一包使用者看得到的變化：漫畫快取換鍵，看過的頁重翻一次。路線、框、畫面都和 `73a1698` 之後的現行相同。

**B-1 `render/manga_glyph.py`（新，只用 numpy／cv2）**
- `analyze(rgb, gray, box, protect, src='')`：搬 `render2.analyze()`，參數照原樣，抽成具名常數。依序做：
  1. 判亮字暗字：只看框內與框外緊貼一圈（短邊 25%）的像素。
  2. 取筆畫元件：筆畫外一圈要是底的反色，再丟掉比主筆畫細一半以上的。
  3. 估字級 L：投影＋Claude 讀到的字數上限 `1.15·sqrt(tw·th/(1.1·nch))`；單欄直書用字高補。
  4. 第二輪去掉比一個字長很多的元件，拿掉離主字太遠的碎點。
  5. 量白邊 halo；抓振假名（比 0.6 字小、外圈是底色）。
  6. 量擦字範圍外一圈的底色與 spread／solid。
  - 回 dict 或 None。
- `stroke_evidence(rgb, gray, box, protect)`：找字篩選用，沒有 src（`nch=0`）。回 `{charLike, coverage, thinShare}`：
  - `charLike`：大小落在 0.4–1.6 倍估計字級的筆畫元件數。
  - `coverage`：筆畫投影蓋住框長邊的比例。
  - `thinShare`：細長元件（長邊 > 1.5 倍框短邊而且粗細 < 0.15 倍短邊）佔筆畫面積的比例。
  - 回 None＝沒有像字的筆畫。

**B-2 `render/manga_ocr.py` 的 `candidates(rgb, det, engine=None)`**（`engine` 可注入，測試用假引擎；`main` 只用真引擎）
1. 遮罩：搬 `twopass.build_mask`。第 1 輪每個框外擴 `max(3, 0.5·字級)`，泡的話加整個泡內遮罩，遮掉的像素塗白。
   - **不遮第 1 輪判成擬聲的大字**（`det['sfx']`）：第 1 輪會把「なんという」這種沒框的大字台詞判成擬聲，遮掉就找不回來（試驗也沒遮）。
2. 放大：`lsl = clamp(round(min(H,W)·30 / 主字級), 736, 2000)`，取 32 的倍數。主字級用 `det['charPx']` 的中位數。
3. 跑引擎。引擎沒找到字時 `boxes` 是 `None`（照 `twopass.py` 第 106 行的處理，當成 0 個）。每個框的四點先夾到圖內，夾完面積為 0 的丟掉。框和遮罩重疊超過 40% 的丟掉。
4. 搬 `method_a` 的併欄：直書相鄰欄上下重疊三成以上、欄距小於 1 欄寬。
5. 丟「讀不出日文字（假名、漢字）**而且**分數 < 0.6」的（`dropLow`）。
6. **筆畫篩選**（`dropStroke`）：保留條件是 `stroke_evidence` 不是 None、`charLike ≥ 1`（OCR 字數 ≥ 2 時要 ≥ 2）、`coverage ≥ 0.5`、`thinShare < 0.5`。這幾個門檻是起點，**實作前先量**（見下）。
7. 上限：藍框最多 `min(40, MAX_REGIONS − 紅框數)` 個（`MAX_REGIONS`＝200，`manga_detect.py`、`image-manga.js` 第 91 行、`manga_render.py` 的 `MAX_ITEMS` 都是這個數），超過的照分數高低留前面的，記 `capped`。40 這個數字**未驗證**：試驗最多 6 個藍框、總共 17 個框。
8. 藍框照 `reading_order()` 排，id 接在紅框後面（`R+1..N`）。`dir`：併過欄或高 ≥ 1.2 倍寬＝`'v'`，否則 `'h'`。`font`：取各欄寬（直書）或行高（橫書）的中位數。
9. 每個藍框帶 `n`＝OCR 在這個框讀到的字數（併欄的把各欄相加；只算假名、漢字、英數，不算空白與標點）。這是給畫法的字數兜底用的（B-4），只有數字。
- 回 `(cands, stats)`，`stats={found, kept, dropLow, dropStroke, capped, side, loadMs, ms}`。OCR 讀出的字**不**往外送：只在行程內篩選與數字數時用，不進協定、不進 log。

**實作前先量（B 開工第一步，用搬到 repo 外的 10 頁、`truth.json`、`work\dbg-*.png`；都不叫 Claude）**
1. **筆畫篩選**：10 頁的 45 個候選框（試驗留下 34、丟掉 11）各算一次 `stroke_evidence`，列表給主對話看。
   - 門檻要滿足：8 處該翻的全部保留；「め…」那個頭髮上的框最好被丟掉。
   - 分不開就只留「`stroke_evidence` 不是 None」這一條。
2. **對抗量測（不擦壞畫面）**：45 個候選框裡人工標為非台詞的（含先前丟掉的 11 個），各假造一筆 `say`，拿鄰近的真台詞當 `src`、譯文用固定假字，餵 `draw_text2`（這一步要等 B-4 寫完才能跑，排在 B 提交之前）。
   - 統計每個框：被哪一層擋下（`n` 字數兜底／`analyze` 得 None／估字數對不上／放不下），或被擦寫。
   - **驗收條件：非字框 0 個被擦寫。** 達不到就停下回報主對話，不進包 C。
   - 「め…」頭髮框（bw1 第 16 號候選）做成固定回歸案例（見「測試方式」的 10 頁自動回歸）。

**B-3 `render/manga_detect.py`**
- `DETECT_VERSION='detect-v3'`。`detect()`（第 1 輪）不改，24 張真實樣本的框必須逐位元組相同。
- `run(req)` 收選填的 `second: true`。第 1 輪 `manga=True` 才跑第 2 輪：用 importlib 從同資料夾載入 `manga_ocr.py`（照 `manga_render.detector()` 的寫法），呼叫 `candidates()`。
  - 第 1 輪 `manga=False` → `second.state='skipped'`，**完全不 import**。這是「71 張負樣本 0 張新走漫畫路線」「一般圖片絕不跑 OCR」的保證：路線判斷一個字都沒動。
- 第 2 輪的任何例外都接住：`second={state:'failed', reason}`，regions 只剩紅框，其餘輸出和不帶 `second` 時相同（Node 不用重跑）。
- `mark()`：每塊可帶 `color`，紅框 `MARK_RED`、藍框 `(0,80,235)`，編號標籤底色同框色。`label_layout()`、「字區裡的像素還原成原圖」照舊。
- 輸出欄位：
  - `red`：紅框個數，一律有。
  - regions 的 `kind` 多一種 `'text'`，表示藍框；藍框多一個 `n`（非負整數）。
  - `second: {state:'off'|'skipped'|'ok'|'failed', version, reason?, found, kept, dropLow, dropStroke, capped, side, loadMs, ms}`；`off`／`skipped` 時只有 `state`。
  - 沒帶 `second` 時：`second.state='off'`、`red=regions.length`，其餘（regions、標號圖、metrics）和 detect-v2 逐位元組相同。

**B-4 `render/manga_render.py`：甲畫法**
- `RENDER_VERSION='manga-render-v3'`。
- 請求多兩個選填欄位：`red`（整數；缺就當成第 1 輪框數），以及 `text2:[{id, box, dir, src, n}]`（只放要畫的藍框；`src`＝Claude 讀的原文，最多 1000 字，用來估字級與比字數；腳本不輸出、不記 log）。
- `validate_request` 檢查：`text2` 的 id 落在 `red+1..` 而且不重複；box 是圖內的整數；`n` 是非負整數（缺就當 0）；`items` 裡大於 `red` 的 id 必須有對應的 `text2`，沒有就算 `unmatched`。
- `draw()` 的紅框部分**一行不改**。紅框畫完，先留一份「只畫紅框的結果」的副本，並用紅框的 `touched` 加上紅框各自外擴 4 px 組成「保護區」，然後跑新的 `draw_text2()`。它分三段，和紅框的做法相同（先決定、再擦、最後寫）：
  1. **決定要畫哪些塊**（這一段不動任何像素）。每個藍框依序過以下各關，任何一關不過就不擦不寫：
     - **字數兜底**：`n` 缺或為 0 → `text2Mismatch`。`m`＝`src` 的字數（同樣只算假名、漢字、英數）。`m > 2n + 2` 或 `m < n / 3` → `text2Mismatch`。OCR 與 Claude 是兩個獨立來源；Claude 把框外的字讀進來時 `m` 會遠大於 `n`。這兩個倍數是起點，用「實作前先量」的 8 處確認不誤擋、用對抗量測確認擋得住。
     - `analyze()` 得 None → `text2NoGlyph`。
     - **筆畫一致性**：`analyze` 量到的欄數×（欄長／L）估出的字數，和 `m` 差 3 倍以上 → `text2Mismatch`。
     - **方向**：目標語不在 `VERT_LANGS`（zh-TW／zh-CN／ja，同紅框，`manga_render.py` 第 69、791 行）時，藍框一律橫排，不管原字是不是直書。
     - **排字**：可排字範圍＝原字緊框沿欄方向外擴 0.3 L、跨欄方向外擴 0.45 L，扣掉保護區，有描邊時再內縮描邊寬。用 `fit_text`，起始字級＝L／字型字形寬比例。放不下，或排出來沒有任何墨水 → `text2TooLong`。
  2. **擦**：只擦決定要畫的塊。
     - 擦的範圍＝筆畫外擴一點；原字有白邊（halo ≥ 2）時連白邊一起擦。另外抓到的振假名一起擦，不寫回。
     - 底是單色（`near ≥ 0.85`）→ 填底色；否則 `cv2.inpaint`（TELEA，半徑 5）。
     - 保護區與其他藍框外擴 2 px 一律不碰。
  3. **寫**：全部擦完才寫（前一塊不會擦掉後一塊的譯文）。
     - `draw_fit` 照第 1 段排好的結果寫。
     - 拉開字距：底不是單色、直書單欄、全是 CJK、原欄長大於 1.3×字數×字級時，拉開字距撐滿原欄（搬 `draw_A` 那段，但位置要落在第 1 段算出的可排字範圍內）。
     - 顏色：亮字用 `max(原字色, 225)`，暗字用 `min(原字色, 60)`。有白邊或底不是單色時加描邊，描邊色用白邊色（沒有白邊用底色），寬度：有白邊 `max(2, 0.12 L)`，否則 `max(1, 0.08 L)`。
  4. **收尾**：
     - **無條件把保護區的像素從「只畫紅框的結果」複製回來。** 描邊的模糊、拉開字距都可能多寫出去一點，這一步讓「第 1 輪框內像素不變」由結構成立。
     - 擦字、描邊、寫字改過的像素（扣掉剛還原的保護區）都記進 `touched`。帶透明的 PNG 只把 `touched` 的像素搬回輸出（`manga_render.py` 1361–1367 行），不記的話藍框整層會消失。
  - **擦或寫的階段丟任何例外**：放棄整層藍框，輸出回到「只畫紅框的結果」，`text2Failed`＝原本決定要畫的塊數、`text2Drawn=0`。不逐塊還原（相鄰藍框的範圍會重疊，逐塊還原會蓋掉別塊剛寫的字）。**不退成半透明底板**（乙不搬）。
- 新 stats 鍵：`text2`（收到幾塊）、`text2Drawn`、`text2NoGlyph`、`text2Mismatch`、`text2TooLong`、`text2Failed`。`missed` 照舊是 `unmatched+tooLong+unrenderable`，再加上 `text2NoGlyph+text2Mismatch+text2TooLong+text2Failed`。`regions` 照舊是第 1 輪重跑的框數（Node 拿去和 `red` 比）。
- 協定以外，`draw()` 的簽名對測試保持相容。

**B 的測試**
- `test/image-manga-detect.test.js`：
  - 沒帶 `second` 時：regions、標號圖、metrics 和現行相同，另外多 `red` 與 `second:{state:'off'}`（第 234、236 行的整個物件比對跟著改）。
  - 帶 `second` 但第 1 輪不是漫畫 → `skipped`，而且 `manga_ocr` 沒被載入（用測試 helper 換掉載入函式計次）。
  - repo 負樣本 62 張＋合成負樣本 9 張都帶 `second:true` 跑：路線與 `why` 不變、全部 `skipped`。
  - 載入函式換成丟 `ImportError` → `failed/import`，紅框與標號圖和不帶 `second` 時相同。
  - 這幾條不需要裝 OCR，有 venv 就跑。
- `test/image-manga-ocr.test.js`（包 A 已建檔），這一包加：
  - **假引擎**（有 venv 就跑）：用 importlib 載入 `manga_ocr`，注入假引擎。假引擎回的格式和 RapidOCR 一樣（`.boxes` 四點、`.txts`、`.scores`），而且**像真的一樣會回壞東西**：遮罩區裡的框、低分非日文框、頭髮上的框、兩欄要併的直書、`boxes` 是 `None`（沒找到字）、四點座標超出圖外、夾到圖內後面積為 0 的框。
  - 斷言：遮罩過濾、放大的 `lsl` 計算、`dropLow`、併欄、筆畫篩選、上限（含紅框很多時 `MAX_REGIONS − 紅框數` 的情形）、id 接在紅框後、每個藍框有 `n`、藍色標號、同輸入兩次結果相同。
  - **真引擎**（受 `YAKURU_REQUIRE_OCR` 控制）：合成圖上找回黑底白字、網點底旁白、白邊大字。
- `test/image-manga.test.js`（Node，假行程）：版本字串換成 `detect-v3`／`manga-render-v3` 後既有案例全過；Node 沒送 `second`、`red`、`text2` 時，假行程與真 Python 都照常回應。
- `test/image-manga-render.test.js`：
  - 新合成圖（B-5）上，藍框 `text2` 畫完：原字筆畫九成以上變回底色（或補圖）；新筆畫存在而且顏色對（黑底亮字、白底暗字）；擦字＋寫字以外的像素不變。
  - **保護區（紅框外擴 4 px 與紅框改過的像素）和只畫紅框時逐位元組相同**，包含「藍框緊貼並部分重疊紅框」的案例。
  - 白邊字：白邊被擦、新字有同色描邊。振假名被擦。
  - `noGlyph`／`mismatch`（含 `n` 是 0、`m` 遠大於 `n`）／`tooLong`：那一塊一個像素都不變、`missed` 計入、別塊照畫。
  - 擦或寫的階段注入例外：整層藍框不畫，輸出和只畫紅框時逐位元組相同，`text2Failed`＝決定要畫的塊數。
  - 目標語 `en`：直書藍框不直排（橫排或 `text2TooLong`），不會把字母轉 90 度。
  - 帶透明的 PNG＋`text2`（複製第 361 行那條既有測試）：輸出圖上藍框有畫上、alpha 不變。
  - 沒給 `red`、`text2` 時輸出和 v2 畫法完全相同；同輸入兩次結果相同。
- B-5 合成圖：新 `tools/gen-fixture-manga2.py` 產生 `test/fixtures/manga2-*.png`＋`*.truth.json`。字全部自編，字型用既有的 NotoSansJP-VF，沒有就跳過那條並說明。內容：
  - 黑底白字直書獨白；
  - 網點／斜線花紋底上的旁白；
  - 壓在亂線條「畫面」上、有白邊的粗大字；
  - 衣服形狀裡的小橫書印刷字（假 Claude 回 `sign`，不畫）；
  - 大字旁的振假名；
  - 緊貼白底對話框、框的範圍和紅框保護區部分重疊的旁白；
  - 一束像頭髮的平行細線（沒有字；給「非字框不被擦」的測試）。
  - 合成圖只能驗接線與結構保證，代表不了掃描頁；真實頁的回歸見「測試方式」的 10 頁自動回歸。

**B 的驗收**
- `npm test` 全過；`YAKURU_REQUIRE_OCR=1 npm test` 全過。
- `YAKURU_MANGA_SAMPLES` 回歸：第 1 輪的框不變（detect-v3 和 v2 逐框相同）。
- 「實作前先量」的兩項結果列表給主對話：筆畫篩選的門檻、對抗量測「非字框 0 個被擦寫」。
- 10 頁用真 OCR、不叫 Claude，拿試驗的 Claude 結果（`out\claude-v2\*.json`，補上 `n`）餵新畫法，出並排圖（原圖｜試驗 render-v2 的甲｜產品版甲），主對話逐張看。
  - 產品版要和試驗版同級：8 處翻得出、第 1 輪框內像素變動 0。
- 估行數：manga_glyph.py 約 +250、manga_ocr.py 約 +230、manga_detect.py 約 +70、manga_render.py 約 +260、image-manga.js 約 +15、gen-fixture-manga2.py 約 +230、測試約 +550。

### 包 C：提示 v3、解碼、Node 接線、設定開關（產品行為從這包開始改變）

**C-1 提示 `prompts/image-manga-v3.md`**（從試驗的 `image-manga-2p-v2.md` 整理）
- 紅框、藍框分色說明，藍框照試驗版寫：常是擬聲、手寫效果字、標題、衣服招牌等印刷物、或其實不是字，要逐個判斷；藍框只看框裡面，框裡沒字就回 `none`；框外的台詞算進 `unboxed`。
- **紅框加一段穩定判法**（對付類別浮動）：紅框是程式在白底對話框裡找到的字，照現行判法；對話框裡完整的一句話就是 `say`，只有明顯是擬聲、標題、招牌時才判不翻。
- 類別十種：
  - 要翻：`say`、`narr`、`card`。
  - 不翻：`sfx`、`hand`、`title`、`sign`、`none`、`same`、`cut`。
  - 規則照試驗版：衣服物品上的字一律 `sign`；拿不準選不翻；譯文和原文一字不差就回 `same`；只換了字形（日文漢字換成繁體字）不算 `same`。
- 換行記號 `|` 的規則照 v2；`unboxed` 只算「沒被任何框框到」的台詞與旁白。
- **例句全部換成自編的**，不能用任何樣本頁上的字。試驗版用的「OPEN」以外的例子要逐一確認，樣本頁有的一律換掉：「なんという」「屈辱」「POLICE」「営業中」都在測試頁上。
  - 提交前用暫存區的腳本，把提示全文和 10 頁＋新一批頁的 Claude 原文逐字比對，零重疊才提交。這個腳本不進 git。
- 使用者訊息（`buildMangaPrompt`）在 v3 多一行白名單數值：`red=R`，說明紅框 1..R、藍框 R+1..N。v2 的訊息不變。

**C-2 `yakuru/image-manga.js`**
- 常數：
  - 新增 `OCR_VERSION='text2-v1'`（`DETECT_VERSION`、`MANGA_RENDER_VERSION` 包 B 已改）。
  - `MANGA_PROMPT_VERSION='image-manga-v2'` 不動，新增 `MANGA_PROMPT_VERSION_TEXT2='image-manga-v3'`。
  - 新增 `DETECT2_TIMEOUT_MS=30000`（理由見「效能」）。
  - `CATS_V2`（現行六類）、`CATS_V3`（十類）；`DRAW_V2={say}`、`DRAW_V3={say,narr,card}`。
- 新增 `mangaPlan({ text2 })` → `{ tag, promptVersion, cats, drawCats, second }`；`ocrInstalled(env)`。
- `validateRegions(regions, dims, { red })`：id 1..R 的 kind 是 bubble／free，R+1..N 的是 `text`，而且藍框的 `n` 是非負整數；`red` 是 0..N 的整數。沒給 `red` 時當 `red=N`（v2 行為）。
- `checkDetectOutput(res, { ..., second })`：
  - 驗 `red`、`second`：`state` 在四種裡；`ok` 時 `version===OCR_VERSION`；數值欄位是非負整數，不合就丟掉那個欄位，只影響 log。
  - 沒要求 `second` 卻有藍框 → `bad-regions`。
  - 有要求 `second` 而輸出不合（藍框越界、零面積、總數超過 200、kind 順序不對）→ 一樣丟錯；由 C-3 的規則接手重跑（標號圖已畫上藍框，Node 沒辦法只丟掉藍框）。
- `decodeMangaOutput(raw, regions, { cats, drawCats })`：v2 的行為一字不變。v3 另外三條：
  - 要翻的類別，譯文去掉 `|` 與頭尾空白後等於原文去頭尾空白 → 改成 `same`（「屈辱」這類）。
  - `hand`、`sign` 不論有沒有給譯文都不畫（它們本來就不在 `drawCats`）。
  - 要翻的類別照現行 `say` 的空白與長度檢查。
  - 錯誤訊息照舊不帶內容。
- `mangaBlocks(items, regions, drawCats)`：藍框也回 `{box, dir, src, dst}`，回應形狀不變。
- `createDetector().detect({ ..., second })`：送 `second:true`，時限用 `DETECT2_TIMEOUT_MS`。
- `createMangaRenderer().render({ ..., red, text2 })`：`text2` 每筆帶 `id, box, dir, src, n`。
- `MANGA_STAT_KEYS` 加 B-4 的 6 個 `text2*` 鍵。
- 三把鍵的函式改收 `detector: tag`、`promptVersion`（預設值保持現行，既有測試好改）。

**C-3 `yakuru/image.js`**
- 進門取設定快照：`mangaText = block.mangaText !== false`。
- `text2 = manga && mangaText && ocrInstalled() && !state.ocrEnvBroken`；`jobKey` 在 `|manga` 後面再加 `|text2`。
  - 測試注入的 manga 零件（`deps.manga`、`setMangaForTests`）沒給 `ocrInstalled` 時**一律當沒裝**，不退回真的檔案檢查——否則開發機裝了元件之後，既有 40 多組漫畫測試在那台機器上會改走含藍框的路線。
- `runMangaRoute` 的查快取順序：
  1. 用 `mangaPlan` 算含藍框方案的鍵（`text2` 為真時），**先查含藍框鍵的快取**：譯圖快取命中就直接回；路線與文字快取湊得齊（不需要再跑偵測）就照含藍框的方案往下走。
  2. 需要跑偵測、而且這張圖在 `ocrFailed` 裡 → 這次改用不含 OCR 的方案（tag、鍵、提示都是 v2），等於現行，會命中現行的快取。
  - `ocrFailed` 的鍵和目標語言、模型無關，所以不能在查快取之前就換方案：同一張圖翻成別的語言時偵測逾時過，不該讓已經有完整藍框譯圖的語言被降級、重叫 Claude。
- `startManga` 的偵測步驟（帶 `second` 時）：
  - **Python 自己回 `second.state='failed'`**（第 2 輪的例外被 Python 接住，紅框與標號圖已是只有紅框的版本）：不算偵測失敗、不重跑。環境類原因 → 設 `state.ocrEnvBroken`；其他原因 → `ocrFailed.add`。兩種都**當場切換成不含 OCR 的方案**：這次用 v2 提示與 v2 解碼，快取寫在不含 OCR 的鍵下，log `text2=failed detail=<reason>`。
  - **偵測失敗**（逾時、行程當掉 `exit-N`、輸出過量、不是合法 JSON、版本不符、藍框不合 `validateRegions`；取消、關機、維護鎖除外）：`ocrFailed.add`；逾時與行程當掉另外累計 `ocrBadStreak`（見「版本與快取鍵」）。在同一個 render 名額裡立刻再跑一次**不帶 `second`** 的偵測（時限 `DETECT_TIMEOUT_MS`），成功就照不含 OCR 的方案繼續。這次也失敗才照現行規則退回一段式並記 `mangaFailed`。
  - `second.state='ok'` → `ocrBadStreak` 歸零。
  - 切換方案時 `rec` 仍掛在原本的 `renderKey` 下。同內容的等待者都在等這份 `rec`，結果照樣分給它們，快取寫到不含 OCR 的鍵。
- Claude 步驟：系統提示與解碼照方案；文字快取的內容多 `red` 與每個藍框的 `n`；`readCachedMangaText` 用同一套 `validateRegions({red})`。
- 「一筆要畫的都沒有」的判斷改成看 `drawCats`（紅框＋藍框）。紅框都不翻、藍框有要翻的頁（例如「なんという」那頁）因此留在漫畫路線，不在這一步退回一段式。這是本計畫要的改變。
- 畫圖步驟：送 `red` 與 `text2`（要畫的藍框：id、box、dir、`src`、`n`）。圖在 `text2RenderFailed` 裡時不送 `text2`。
  - 比對 `s.regions` 時改成和 `red` 比，不再和 regions 總數比。
  - **含藍框的畫圖失敗**（取消、關機、維護鎖以外）→ `text2RenderFailed.add`，log `text2=render-failed`，然後：
    - 紅框有要畫的 → 在同一個 render 名額內不帶 `text2` 再畫一次。成功就回紅框結果、`missed += 藍框塊數`、標 partial、**不寫譯圖快取**。只畫紅框也失敗 → 照現行退回一段式。
    - 紅框沒有要畫的 → 不重畫，直接退回一段式、不寫譯圖快取。
  - **畫完但一塊都沒畫上**：紅框要畫的是 0，而且 `text2Drawn` 是 0（藍框全部 noGlyph／mismatch／tooLong，或整層 `text2Failed`）→ 退回一段式、不寫譯圖快取。否則使用者會看到一張沒變的圖、回應卻帶著譯文。這個結果是確定的（重試一樣），比照現行 `no-say` 的做法記住（`reason=text2-none`／`text2-none-cached`，鍵跟著目標語言、模型、提示版本；實作時對照現行 `no-say` 紀錄的寫法），下次同一張圖直接走一段式。
  - 沒有 `text2` 的畫圖失敗 → 照現行退回一段式。
- **partial 的算法**（現行規則加上藍框）：
  - 照樣標 partial：Claude 那層丟筆或漏編號（紅藍框都算）、`unboxed>0`、`cut>0`（紅藍框都算）、`missed>0`（含藍框的 noGlyph／mismatch／tooLong／failed）。
  - 不標 partial：藍框判成 `sfx`／`hand`／`title`／`sign`／`none`／`same`。
  - 第 2 輪找回來的字翻了也畫了，它就不在 `unboxed` 裡（提示寫明只算沒被框到的），所以不會再標「有些沒翻」。
  - 試驗 10 頁只有 bw1 回 `unboxed=1`，就是「め…」沒框到，標 partial 是對的。
- log（不含原文、譯文）：
  - 「漫畫偵測」那行加 `red=R text2=<state> kept=k dropStroke=d ocrMs=… loadMs=…`；重跑時多一行 `text2=detect-failed detail=<標記>`。
  - 「翻譯結束」那行加 `blue=B draw2=<要畫的藍框數>`。
  - 譯圖成功那行的 stats 已經會印 `text2*`。
  - 設 `ocrEnvBroken` 時一行（原因、連續幾張）；清掉時一行。
  - 紀錄（history）不變。
- 匯出清除函式（給 `server.js` 的 `maintenance.onRelease` 呼叫），見「版本與快取鍵」。

**C-4 設定開關（`config.js`、`settings.html`）**
- `image.mangaText`，預設 `true`。`config.js` 加預設值與 `checkBool(errors, 'image.mangaText', …)`。
- 為什麼要開關：
  - 讓 CPU 慢的電腦、或覺得藍框畫得不好的使用者不用移除元件就能關掉，也方便對照。
  - 預設開：使用者裝了元件就表示要這個功能。
- 只有 `image.manga` 開而且元件可用時才生效。
- 設定頁在 `row-img-manga` 下面加一列 `row-img-manga-text`（開關 `sw-img-manga-text`）：
  - 伺服器沒有這個鍵 → 整列不出現（照 `row-img-manga` 的寫法）。
  - `image.manga` 關著 → 變灰。
  - 元件沒裝 → 變灰，附「去安裝」連結：`GATE_NEEDS.mangaText = ['python-env', 'image-render', 'manga-ocr']`，`data-gate="mangaText"` 捲到元件列。
- 三語字典：`img.mangaTextTitle`、`img.mangaTextDesc`、`img.mangaTextGate`、`field.image.mangaText`、`detail.image.mangaText`。zh-TW 範例：
  - 標題「漫畫頁也翻對話框以外的字」。
  - 說明「要先在「環境」分頁安裝「漫畫找字」。開著時，漫畫頁會在對話框以外再找一次字（黑底的獨白、網點底的旁白、直接寫在畫上的大字），交給 Claude 判斷要不要翻；擬聲字、衣服或招牌上的字不翻。每頁第一次翻約多 2–4 秒。關掉就只翻對話框裡的字。」
  - en、ja 同義三語各寫一份（實作時寫，主對話審字）。

**C 的測試（`test/image-manga.test.js` 為主，假行程＋假 Claude）**
- `fake-manga.js` 新增：
  - `FAKE_MANGA_SECOND=ok|failed:<reason>|hang-second|crash-second|bad-regions-second`：後三種只有收到 `second` 時才發作（hang、沒有 JSON 就結束、回越界的藍框），沒帶 `second` 時正常回應，用來測重跑。
  - `FAKE_MANGA_BLUE=n`：多回 n 個 `kind:'text'` 的框（各帶 `n`）和 `red`。
  - 畫法收到 `text2` 時記進 `FAKE_MANGA_LOG`；`FAKE_MANGA_RENDER=fail-text2`（有 `text2` 時失敗，沒有時成功）、`none-drawn`（成功但 `text2Drawn=0`）。
- `ocrInstalled` 用注入（`setMangaForTests`／`deps.manga` 多一個 `ocrInstalled` 欄位）；沒給就當沒裝。走 HTTP 的測試（用 `defaultManga()`，沒有注入點）把 `LOCALAPPDATA` 指到暫存資料夾，所以不受開發機有沒有裝元件影響。
- **真的 `ocrInstalled(env)`**：暫存資料夾擺出 `rapidocr\__init__.py` 與三個模型檔 → 真；缺任何一個 → 假。
- 案例：
  - 元件沒裝、或 `mangaText` 關：送給偵測的沒有 `second`，Claude 收到 v2 提示，鍵和包 B 之後的現行相同，回應與 log 和現行相同。
  - 裝了：送 `second`；Claude 收到 v3 提示與 `red=`；藍框 `narr`／`card` 會畫，`sign`／`hand` 不畫；譯文等於原文 → `same`，不畫、不標 partial；藍框 `cut` → 標 partial；藍框漏回 → 標 partial、不寫快取；送給畫法的 `text2` 每筆有 `n`。
  - 紅框沒有要畫的、藍框有而且畫上了 → 走漫畫路線，不退回一段式。
  - 紅框沒有要畫的、藍框一塊都沒畫上（`none-drawn`）→ 退回一段式、不寫譯圖快取；同一張圖第二次直接走一段式（`text2-none-cached`）。
  - 紅框沒有要畫的、含藍框畫圖失敗（`fail-text2`）→ 不重畫，退回一段式。
  - 紅框有要畫的、`fail-text2` → 不帶 `text2` 重畫，回應 partial、不寫譯圖快取；同一張圖下次畫圖不送 `text2`。
  - `second` 失敗（環境類）→ 這次用 v2、寫不含 OCR 的鍵；之後同一個行程的其他圖不送 `second`；呼叫清除函式（模擬元件工作結束）後恢復送 `second`。
  - `second` 失敗（`exc`）→ 只有這張圖記住；同一張圖第二次直接用不含 OCR 的鍵、命中快取、不再偵測。
  - `hang-second`、`crash-second`、`bad-regions-second` 各一條 → 不帶 `second` 重跑，結果照漫畫路線（不是一段式），這張圖記進 `ocrFailed`。
  - 連續兩張不同的圖 `hang-second` → 第三張不送 `second`、log 有一行；同一張圖連續兩次不算；中間有一張成功就歸零；清除函式之後恢復。
  - **快取順序**：圖 X 翻成 zh-TW 已有含藍框的譯圖快取；同一張圖翻成 en 時 `hang-second`；再翻 zh-TW → 命中含藍框的快取，不重新偵測、不叫 Claude。
  - 裝前、裝後同一張圖換鍵；`jobKey` 含 `|text2`。
  - 快取讀回：`red` 不合、kind 順序不合、藍框缺 `n` → 當作沒有快取。
  - 取消、關機、維護鎖在偵測中（含重跑的那一次）與畫圖中的行為照現行，不觸發重跑、不記失敗。
  - log 不外漏原文、譯文，包括 OCR 讀出的字（偵測輸出本來就沒有）。
- `config.test.js`／`check-config.test.js`／`image-http.test.js`：新鍵的預設值、型別檢查、PUT 設定後的 image 區塊。
- 設定頁測試（現有的 settings 純函式測試，有的話；**未驗證**是哪個檔）：開關列的顯示與變灰。
- 真 Python 端到端（受 `YAKURU_REQUIRE_OCR` 控制，因為偵測是子行程、沒辦法注入假引擎）：用 `manga2-*.png` 走一遍真偵測 → 假 Claude → 真畫法。

**C 的驗收**
- `npm test` 全過；`YAKURU_REQUIRE_OCR=1 npm test` 全過。
- 真 Claude 對照，第 0 階段的 10 頁加新一批頁，見「測試方式」。
- Edge 實際操作：
  - comic-walker、heros-web 各翻 10 頁以上，逐張截圖：每頁一張「漫畫找字關／開」並排；log 的 `detectMs`、`ocrMs`、`claudeMs`、`renderMs` 抄成表。
  - 少年ジャンプ＋要使用者按允許分享分頁（T 卡）。
- 估行數：image-manga.js 約 +170、image.js 約 +220、server.js 約 +10、提示 v3 約 95 行（新檔）、config.js 約 +5、settings.html 約 +60、fake-manga.js 約 +60、測試約 +700。
- 版本：`yakuru/package.json` → **`0.16.22`**（排在分享分頁改用 Element Capture 的 0.16.21 之後；合併順序變了，就取合併當下 `package.json` 的下一號）。
  - 全 repo 搜過：`0.16.20` 只寫在 `yakuru/package.json` 與 `plans/*.md`，沒有測試寫死程式版本。
  - 瀏覽器腳本**不改**（回應形狀不變），`@version` 不動。
  - 寫死 `detect-v2`／`manga-render-v2` 的地方（包 B 改）：`image-manga.js`、`image.js`、`render/manga_detect.py`、`render/manga_render.py`、`test/image-manga-detect.test.js`、`test/image-manga-render.test.js`、`test/image-manga.test.js`、`test-fixtures/fake-manga.js`。實作時以 `detect-v2|manga-render-v2|image-manga-v2` 全 repo 再搜一次；`image-manga-v2` 是沒有 OCR 時仍在用的提示版本，不改。

### 效能
- 現況：偵測約 0.5–1 秒（Python 啟動＋匯入 numpy／cv2＋0.03–0.7 秒偵測）。
- 加第 2 輪後預估每頁第一次翻多 2.5–4 秒：
  - 匯入 rapidocr 與 onnxruntime 約 0.5 秒（**未驗證**）；
  - 模型載入 1.5 秒；
  - OCR 0.6–1.4 秒，跨頁 2.4 秒。
  - 翻回看過的頁命中快取，不受影響。
- 偵測和畫圖共用同一個 render 名額（`MAX_RENDERS=1`）：一頁偵測時，別頁的畫圖（包括一段式的）要等。連續翻頁時，第 N+1 頁的偵測可以和第 N 頁的 Claude 重疊，但畫圖會排在偵測後面。不另開名額，因為維護鎖的「使用中」判斷看的就是這個名額（`server.js` 第 722 行）。
- 時限：
  - 不帶 `second` 照舊 15 秒。
  - 帶 `second` 30 秒：啟動＋載入＋最大 12M 像素圖上 OCR，限邊 2000 之下約 3–5 秒（**未驗證**）。30 秒代打的是「這台電腦跑得動第 2 輪」這個狀態，留給剛開機或防毒第一次掃 onnxruntime DLL 與 31 MB 模型。
  - 逾時就不帶 `second` 重跑一次，單張最壞 45 秒，這張圖記住、不會再逾時第二次。
  - 慢到每頁都逾時的電腦：連續 2 張不同的圖逾時就整個停用第 2 輪（`ocrEnvBroken`），所以最多白等兩頁，不會每翻一頁都佔住名額 30 秒。使用者在設定頁重裝元件或重開伺服器後會再試。
- onnxruntime 預設用滿所有核心，翻頁時可能讓影片或瀏覽器頓。**未驗證**；C 的 Edge 驗收時量 CPU 佔用。必要時設 `EngineConfig.onnxruntime.intra_op_num_threads` 為 `min(4, 核心數)`，量過速度再定。
- **常駐工作行程**：本計畫不做。C 驗收時量 comic-walker 連續 10 頁，以下任一成立就另開後續計畫：
  - 每頁完成時間的中位數比「漫畫找字關」多 3 秒以上；
  - `detectMs` 的 p90 超過 6 秒。

### 失敗與退回總表

| 情形 | 退到哪一層 | 記住什麼 |
|---|---|---|
| 元件沒裝、`mangaText` 關、`image.manga` 開 | 不跑第 2 輪＝現行漫畫路線（v2 提示） | — |
| Python 回 `second.state='failed'`，環境類（匯入失敗、版本或模型不對、引擎建不起來） | 這次只用第 1 輪（v2 提示、不含 OCR 的鍵），不重跑偵測 | `ocrEnvBroken`：元件工作結束或重開前全部當沒裝 |
| Python 回 `second.state='failed'`，推論中的例外、記憶體不足 | 這次只用第 1 輪，不重跑偵測 | `ocrFailed`：這張圖 |
| 帶 `second` 的偵測逾時 | 同一個名額裡不帶 `second` 重跑；再失敗才照現行退回一段式 | `ocrFailed`；連續 2 張不同的圖 → `ocrEnvBroken` |
| 帶 `second` 的偵測行程當掉（`exit-N`） | 同上 | 同上 |
| 帶 `second` 的偵測輸出過量、不是合法 JSON、版本不符 | 同一個名額裡不帶 `second` 重跑；再失敗才退回一段式 | `ocrFailed` |
| 藍框不合 `validateRegions`（越界、零面積、總數超過 200、kind 順序不對） | 同上 | `ocrFailed` |
| 偵測中取消、關機、維護鎖 | 照現行，不重跑 | 不記 |
| 第 1 輪本身失敗、逾時（不帶 `second`，或重跑的那一次） | 照現行退回一段式 | 照現行 `mangaFailed` |
| Claude 漏回、丟筆（紅或藍） | 有回的照畫、標 partial、不寫快取 | 不記（下次重叫） |
| 個別藍框字數對不上、找不到筆畫、放不下 | 那一塊不擦不寫、算 missed、標 partial；別塊照畫 | 照寫快取（重試結果一樣） |
| 藍框擦或寫的階段丟例外（畫法自己接住） | 整層藍框不畫，回只畫紅框的結果、算 missed、標 partial | 照寫快取 |
| 含藍框的畫圖整支失敗，紅框有要畫的 | 不帶藍框重畫（只畫紅框）、標 partial、不寫譯圖快取 | `text2RenderFailed`：這張圖之後畫圖不送藍框 |
| 含藍框的畫圖整支失敗，紅框沒有要畫的 | 退回一段式、不寫譯圖快取 | `text2RenderFailed` |
| 畫完但紅框沒有要畫的、藍框一塊都沒畫上 | 退回一段式、不寫譯圖快取 | 比照 `no-say` 記住（`text2-none`），下次直接走一段式 |
| 只畫紅框也失敗 | 照現行退回一段式 | 照現行 |

---

## 測試方式
- **Node／Python 單元**：`yakuru/` 下 `npm test` 全過；各包新增的測試列在各包裡。
  - OCR 後處理一律用假引擎，假引擎會回遮罩內的框、低分框、頭髮上的框、`None`、越界與零面積的框，像真的一樣。
  - Node 端一律用 `fake-manga.js` 與 `ocrInstalled` 注入（沒注入就當沒裝），不依賴真的 RapidOCR，也不隨開發機有沒有裝元件改變。
- **需要真 OCR 的整合測試**（`test/image-manga-ocr.test.js` 的真引擎部分——包 A 就有 `--selftest`、斷網、`-I -B`、不寫檔四條；包 B 加合成圖找字；包 C 加真 Python 端到端）：
  - 預設沒裝元件就跳過。測試開頭印一行「跳過：漫畫找字元件沒裝（設 YAKURU_REQUIRE_OCR=1 會改成失敗）」。
  - 設 `YAKURU_REQUIRE_OCR=1` 時，沒裝就**失敗**，不跳過。
  - 包 A 驗收裝好元件之後，包 A、B、C 的每次提交前都要在本機跑一次 `YAKURU_REQUIRE_OCR=1 npm test`，提交訊息寫明有跑。這樣避開「永遠跳過的測試等於沒測」。
  - 也可以用 `IMT_TEST_PYTHON` 指到暫存區的 `ocr-venv`。
- **既有 24 張真實樣本**（`YAKURU_MANGA_SAMPLES`）：detect-v3 不帶 `second` 時，路線與每個框（座標、方向、種類、編號）和 detect-v2 完全相同。帶 `second` 時，紅框部分（id 1..R）也完全相同。
- **71 張負樣本**（repo 62＋合成 9）：帶 `second` 跑，路線與 `why` 不變、`second.state` 全是 `skipped`。
- **第 0 階段 10 頁的自動回歸**（新，和 `YAKURU_MANGA_SAMPLES` 同型：設環境變數 `YAKURU_MANGA2_SAMPLES` 指到 repo 外的資料夾才跑，沒設就印一行說明後跳過；需要真 OCR，受 `YAKURU_REQUIRE_OCR` 同一套規則管）：
  - 8 處該翻的框（`truth.json`）各自被一個留下的候選蓋住（候選框蓋住真值框面積的一半以上）。
  - 「め…」頭髮框：若候選還在，假造 `say`＋鄰近台詞當 `src` 餵 `draw_text2`，那一塊不被擦寫。
  - 人工標為非台詞的候選全部做同樣的對抗餵入，0 個被擦寫。
  - 10 頁裡 4 張少年ジャンプ＋頁是從譯圖重建的（紅框裡已是中文），重跑第 1 輪的結果和當時不同：這 4 頁的第 1 輪框用 `report.json` 記下的、不重跑，只跑第 2 輪與畫法；有原圖的 6 頁第 1 輪照常重跑。
  - 筆畫篩選或字數兜底的門檻日後調動時，這條會擋；合成字型圖只能驗接線，代表不了掃描頁。
  - 包 B、C 提交前在本機跑一次，提交訊息寫明有跑。
- **樣本搬到不會被清掉的地方**：暫存區重開機可能被清。B 開工前把以下東西複製到 `C:\Work\SideProject\yakuru-image-samples\manga-second-pass\`（repo 外、不進 git，附 README 寫來源與日期）：
  - 第 0 階段的 10 頁、`truth.json`（補上每個候選的人工標記：台詞／非台詞）、試驗的 Claude 結果、`report.json`；
  - 24 張真實樣本的基準 JSON（現在在暫存區 `442189791518\scratchpad\two-stage\gen\v2`；輸入圖在 `two-stage\samples`）。
- **新一批沒看過的頁**（C 驗收用，不進 git）：
  - 收在哪裡、收多少：Edge 實際閱讀時由伺服器收原圖（不是截圖）。comic-walker 6 頁、heros-web 4 頁、少年ジャンプ＋ 6 頁（要使用者按允許）、COMIC FUZ 或ガンガンONLINE 4 頁，共 20 頁。
  - 挑頁原則：要包含黑底獨白、網點底旁白、沒框大字、衣服或招牌字、擬聲很多的頁，另外至少 5 頁普通對話頁，看有沒有傷到原本的頁。
  - 誰標、誰看：
    1. 實作代理先在**看結果之前**標好每頁「該翻／不翻」的真值；
    2. 跑完出並排圖（原圖｜漫畫找字關｜開），代理逐張看並列表；
    3. 主對話看手機總覽；
    4. 使用者看最終報告。
  - 門檻：
    - 該翻的非對話框字至少七成畫出來而且看得過去（沒看過的頁，門檻比第 0 階段的八成低）；
    - 0 處把人物或畫面擦壞；
    - 擬聲、手寫、衣服招牌字 0 處被畫；
    - 第 1 輪框內像素和「關」逐位元組相同；
    - 第 0 階段的 10 頁仍翻出 8 處。
- **紅框類別比對**：同一批 20 頁，分別用 `image-manga-v2`（關）與 `v3`（開）各跑一次，列出紅框「要翻／不翻」翻轉的框。
  - 門檻：人工標為對話的紅框，從要翻變不翻的是 0 個。其他翻轉列出來給主對話判斷。
  - 不過就調 C-1 的紅框說明，再跑一次，最多兩輪。
- **Claude 呼叫預算**：10 頁（v3）＋20 頁×2（v2、v3）＝50 次，每調一輪提示再加最多 20 次。要先得到使用者同意（A166）；沒同意前只跑第 0 階段的 10 頁（v3，10 次）。
- **打包**：`make-release.test.js` 的新清單；實際跑一次 `node tools/make-release.js --allow-dirty`，確認 zip 裡有兩支新 .py 與新鎖定檔、沒有 wheel。

## 不做什麼
- 彩色頁、韓漫條漫、橫書漫畫（第 1 輪的 `color`／`no-vertical` 照舊擋）。
- **第 1 輪 0 框、只有對話框外有字的頁（例如招式字卡頁）照舊走一段式。** 第 1 輪判成不是漫畫的圖一律不跑第 2 輪，所以一般圖片絕不跑 OCR。要做的前提見「後續」。
- 本機讀字或本機翻譯：OCR 讀出的字只在行程內做篩選與數字數，不送 Claude、不進協定、不進 log（往外送的只有每個藍框的字數）。
- 不做常駐 OCR 工作行程（列後續，觸發條件見「效能」）。
- 不用顯示卡：不裝 `onnxruntime-gpu`、不開 DirectML、CUDA。
- 不改一段式（提示、renderer、快取鍵）；不改瀏覽器腳本與回應形狀，沒畫上去的仍只用 `partial` 表示。
- 不搬乙畫法（半透明底板），藍框失敗時也不退成底板。
- 不搬本機擬聲判定（`twopass.classify`）：翻不翻全交給 Claude。
- 不在 release zip 帶 wheel 或模型；不另開 venv。
- 不翻擬聲、手寫效果字、標題、衣服招牌等印刷物，就算 Claude 給了譯文也不畫。

## 已知不處理
安全方向是「寧可少框、少畫、少走漫畫路線」。下面兩組都不在本計畫解決，送審時請審查者只報清單外的，以及比現行更差的。

**往安全方向錯（有字沒翻；畫面不受影響，回應標 partial 或照舊走一段式）**
- 筆畫篩選或字數兜底誤丟真的字：那一塊不擦不寫，Claude 把它算進 `unboxed` 或畫法算 `missed`。
- OCR 少讀字（`n` 偏小）讓字數兜底擋下真的台詞。
- 設計感很重的大字（「屈辱」）譯文和原文同字，判成 `same`、不畫。
- 第 2 輪的框沒框到字（「め…」）。
- 非中日文目標語時，窄的直書欄放不下橫排譯文，算 `text2TooLong`。
- 慢電腦連續兩頁逾時後整個停用第 2 輪，直到重裝元件或重開伺服器。
- 第 1 輪 0 框的頁不跑第 2 輪。

**往危險方向錯（會多翻或擦到不該擦的；靠驗收與回歸量，不保證為 0）**
- Claude 把衣服、招牌、包裝上的印刷字的藍框判成要翻，而且字數對得上，就會被畫。提示寫明這類一律 `sign`，試驗 10 頁 0 例。
- 非字的藍框（頭髮、花紋）被 Claude 判成要翻，而且同時通過字數兜底、`analyze`、筆畫一致性三關，就會被擦寫。對抗量測與 10 頁自動回歸要求 0 例，但只涵蓋這 10 頁加新一批 20 頁的頁型。
- 補圖（`cv2.inpaint`）在複雜畫面上留下看得出來的糊痕（試驗的「何等的」有小塊糊斑）。
- 藍框的框比字大，可排字範圍外擴後寫到相鄰的畫面細節上（保護區只保護紅框）。

## 後續（不在本計畫）
- **第 1 輪 0 框的頁進漫畫路線**（招式字卡頁）。要做的前提：
  - 先收一批專屬負樣本：第 1 輪 `fails` 剛好是 `['empty']` 的非漫畫灰階圖至少 30 張，要含有直書日文的（暗色模式的手機截圖、黑白海報、黑底直書標語這類）。現有 71 張負樣本幾乎不含這一類，分不出門檻夠不夠保守。
  - 正樣本不只一張（試驗只有 hr4）。
  - 畫法要改：現在畫法重跑第 1 輪、結果不是漫畫就直接失敗（`manga_render.py` 1349–1357 行）；要改成紅框數為 0 且有 `text2` 時不因 `manga=False` 失敗。
  - 做了之後「一般圖片絕不跑 OCR」不再成立，每張灰階、直式、0 框的非漫畫圖會多一次 OCR，要重新評估。
- **常駐 OCR 工作行程**：觸發條件見「效能」。

## 風險與未知
- **鎖定版本相容性**：試驗 venv 是 protobuf 7.37.0、idna 3.22，產品用 asr 釘的 7.36.2、3.21。相依宣告上沒有衝突；實際由包 A 的真引擎測試與實裝確認，不行就兩邊一起升，但要先問、要重驗語音辨識。
- **rapidocr 連網與寫檔**：帶了 `model_path` 就不下載（已從原始碼確認）。Rec 字表是否另外下載、`-I` 下 OmegaConf 讀套件內 yaml 會不會寫檔，**未驗證**，由包 A 的斷網測試與「site-packages 前後不變」測試確認。
- **元件大小（未驗證）**：下載約 50–60 MB、裝好約 1 億 bytes；已有 asr 時 onnxruntime 共用、少約 54 MB。
- **CPU 與記憶體（未驗證）**：onnxruntime 吃滿核心、單一行程暫時多用 300–400 MB；低階電腦上的速度沒量過（本機沒有慢機，只能用限制執行緒數模擬）。
- **紅框類別浮動**：v3 提示可能讓紅框的判法變得和 v2 不同（試驗觀察到同一框 v1、v2 判得不一樣）。用 20 頁新舊對照擋。
- **Claude 讀框外的字**：提示明寫仍會發生。靠四層擋：找字時的筆畫篩選、畫前的字數兜底（OCR 字數對 Claude 原文字數）、`analyze` 與筆畫一致性、`missed`／partial。合起來能擋多少由 B 的對抗量測與 10 頁自動回歸量；量不到 0 就不進包 C。
- **字數兜底的倍數**（`2n+2`、`n/3`）與筆畫篩選的門檻只在 10 頁上調過，換一批頁可能誤丟真的字。誤丟的結果是有字沒翻、標 partial，不會擦壞畫面，安全方向對。
- **OCR 結果在不同電腦、不同核心數上可能不同（未驗證）**：畫法不重跑 OCR，所以同一台機器的快取一致；不同電腦各自偵測，框與 `n` 可能略有差異，不影響正確性。
- **使用者自己裝了別版 rapidocr**：檔案檢查不過就當沒裝；檔案在但版本不對 → 環境類失敗，元件工作結束或重開前都當沒裝，不會用到錯的版本。
- **偵測時間變長會卡住畫圖名額**：連續翻頁時別頁的譯圖要多等。C 驗收時量，觸發條件見「效能」。
- **`text2-none` 的記法**要對照現行 `no-say` 紀錄的鍵與讀寫位置，實作時讀碼確認（**未驗證**）。
- **`ocrBadStreak` 的「2 張」**是代打「這台電腦跑不動第 2 輪」；單張偶發逾時（防毒掃描）不會觸發，連兩張才會。誤觸發的結果是第 2 輪停用到重裝或重開，安全方向對。

## 計畫審查紀錄
- 第 0 階段是試驗，先做；第 1、2 階段補完細節後再送審。
- 第 0 階段做完、通過；使用者選甲畫法。第 1、2 階段已補完。
- 第 1 次（獨立代理，Codex 週額度未恢復）：needs-attention，16 條（2 高、11 中、3 低）＋補充，全部採納並改進正文：加對抗量測與字數兜底；版本常數與 Python 同一包；帶 second 的偵測失敗一律不帶 second 重跑；連續兩張逾時就停用；快取先查含藍框的鍵；一塊都沒畫上的頁退回一段式；藍框畫法改成先決定再擦再寫、結束前還原保護區、非中日文目標語不直排；測試不隨開發機改變；真引擎測試提前到包 A；rapidocr 版本與 import 的寫法；包 D 移出本計畫；其餘細節。
- 第 2 次（獨立代理）：needs-attention。第 1 次的 17 項裡 11 項修好、6 項部分；另提 10 條，**還沒改進正文**（這是第 3 次送審前的最後一輪；改完不再整份送審，由實作時的複核把關）：
  1. 【中】10 頁回歸與「8 處」基準：hr4 第 1 輪是 `empty`、產品不跑第 2 輪；sjp-A 的「よろしく」在現行偵測下已是紅框。產品可達的藍框正例是 6 處（sjp-B 兩處、cw3 兩處、なんという、何だ？）。回歸一律走產品入口 `run({second:true})`、不注入記下的框；4 張譯圖當普通頁重跑第 1 輪；另斷言よろしく是紅框、hr4 是 `skipped`。全文的「8 處」跟著改；拿試驗的 Claude 結果餵新畫法時用框重疊對應新編號，不用 id。
  2. 【中】對抗量測用「鄰近真台詞」當 src 會被字數兜底一關擋光：每個非字框至少餵兩種 src（鄰近真台詞；能過第一關的短字，m=n 與 1–2 字），結果表另列「關掉字數兜底時」各層擋下幾個，短 src 那組也要 0 個被擦寫。筆畫一致性改用套字數上限之前的投影字級估字數（現在的估法用到 m，不獨立）。開工時先用試驗的 `render2.analyze()` 預跑短 src 版本。
  3. 【中】`ocrEnvBroken` 設了之後，已有完整藍框譯圖的頁會被降級並重叫 Claude：比照 `ocrFailed`，只在「需要跑偵測」時才改用不含 OCR 的方案；元件在、`mangaText` 開著就一律先查含藍框鍵的譯圖與文字快取，`jobKey` 的 `|text2` 照這個定義。改方案後要用不含 OCR 的鍵把譯圖快取、路線快取、`mangaFailed`、進行中的 rec、文字快取重查一遍。
  4. 【中】`text2-none` 不能比照 `no-say`（`no-say` 沒有獨立紀錄，是從文字快取內容推的）：畫完確定一塊都沒畫上，而且 Claude 回覆完整、重跑偵測的框數等於 `red`、這次有送 `text2` 時，把記號寫回同一把文字鍵（例如 `noDraw: MANGA_RENDER_VERSION`）；讀回時等於現行畫法版本才回 `text2-none-cached`。測試加「畫法版本不同時記號無效」。
  5. 【中】圖進了 `text2RenderFailed` 之後的請求要定義：`items` 只放紅框；紅框有要畫的就只畫紅框、`missed += 要畫的藍框數`、標 partial、不寫譯圖快取；紅框沒有要畫的就不呼叫畫法、直接退回一段式，不寫譯圖快取也不寫 `text2-none`。測試各加「同一張圖第二次」。
  6. 【中】字數兜底的下限 `m < n/3` 會被振假名推過線（OCR 把振假名讀進 n，Claude 的 src 不含；例：屈辱 n=7、m=2 被擋）：下限放寬到 `m < n/5` 或拿掉、交給筆畫一致性；n 盡量排除振假名（併欄時欄寬小於同塊最寬欄 0.6 倍的不計）。「實作前先量」加一欄各框的 n、m、n/m；算字函式放 `manga_glyph.py` 共用。實算過 8 處翻出來的全部通過，上限 `2n+2` 沒壓力。
  7. 【低】`engine` 與 `memory` 定義打架：`import`／`version`／`models` 一次就停用；`engine` 只記這張圖並累計 `ocrBadStreak`，連續 2 張才停用；`MemoryError` 不論哪一段都歸 `memory`。
  8. 【低】「め…」頭髮框是第 15 號（[1415,1102,1431,1122]、OCR「人」、分數 0.32），不是第 16 號；固定回歸案例直接寫座標，src 用「め…」。
  9. 【低】清除函式收 `queue` 參數（`stateByQueue` 是 WeakMap，不能列舉）；偵測步驟拿到 render 名額後、送 `second` 前再看一次 `ocrEnvBroken`。
  10. 【低】放棄整層藍框時 `touched` 也要還原成只畫紅框時的副本；注入例外的測試加透明 PNG 版本，斷言 alpha 與只畫紅框時相同。
  - 範圍外（不改）：路線快取鍵放 tag 會讓判過「不是漫畫」的圖各多跑一次第 1 輪；`det['sfx']` 不遮的理由在這 10 頁驗不到。
