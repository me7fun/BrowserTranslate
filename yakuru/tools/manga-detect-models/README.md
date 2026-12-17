# manga-detect-models：本機找字模型的試驗腳本

漫畫翻譯是五步管線（找字 → 讀字 → 翻譯 → 擦字 → 貼譯文）。現行找字（`render/manga_detect.py`）是規則式，
彩色頁、框外字找不到，所以試幾個本機找字模型。這個資料夾放「跑模型 → 寫原始偵測檔 → 轉成結果檔」的腳本，
算分與並排頁用 `../manga-compare/`。

**只給開發用**：伺服器不載入、打包（`tools/make-release.js`）不收、不進產品路徑。
樣本、模型檔、Python 環境都放在 repo 外。

| 檔 | 做什麼 |
|---|---|
| `run_ogkalu.py` | 首選模型 ogkalu/comic-text-and-bubble-detector（RT-DETR v2）：寫 `raw/<名稱>/` |
| `make_run.py` | 純轉檔（不跑模型，各模型共用）：`raw/<名稱>/` → manga-compare 的 `runs/<run>/` |
| `tighten.py` | 把一個 run 的框收緊到字的墨跡外框，寫成新的 run（見該小節） |
| `run_ogkalu_tiles.py` | 首選模型整頁一次＋切塊各一次（寫 raw，見「框外字補救試驗」） |
| `add_pass.py` | 第二輪補漏：在一個 run 上加進另一份 raw 裡沒和原本框重疊的框（同上） |
| `run_rapid_det.py` | RapidOCR 只找字（不讀字），行合成塊（另一個 venv，同上） |
| `run_ctd.py` | 次選模型（另寫，見該小節） |
| `refkit.py` | 做參考答案的輔助工具（另寫，見該小節） |

## 環境

路徑都以樣本集旁邊的資料夾為準（`C:\Work\SideProject\yakuru-image-samples\`）：

```
yakuru-image-samples\
  manga-local\                     樣本集（pages.json、pages\、ref\、runs\、raw\…）
  manga-local-venv\                試驗用 Python 3.13 venv（不是 %LOCALAPPDATA%\Yakuru 底下的那些）
  manga-local-models\ogkalu-ctbd\  ogkalu 模型檔（約 395 MB）
```

重建 venv（**不要**裝進系統 Python 或 `%LOCALAPPDATA%\Yakuru\` 底下的環境）：

```
py -3.13 -m venv C:\Work\SideProject\yakuru-image-samples\manga-local-venv
set PY=C:\Work\SideProject\yakuru-image-samples\manga-local-venv\Scripts\python.exe
%PY% -m pip install torch torchvision --index-url https://download.pytorch.org/whl/cu128
%PY% -m pip install transformers pillow opencv-python-headless numpy onnxruntime huggingface_hub shapely pyclipper
```

下載 ogkalu 模型（只有這一步連網；之後腳本一律 `HF_HUB_OFFLINE=1` 從本機資料夾載入）：

```
%PY% -c "from huggingface_hub import snapshot_download as s; s(repo_id='ogkalu/comic-text-and-bubble-detector', local_dir=r'C:\Work\SideProject\yakuru-image-samples\manga-local-models\ogkalu-ctbd')"
```

## 共通格式

### 座標

一律是**原圖像素**，`[x0, y0, x1, y1]`，左上含、右下不含（和 manga-compare 相同），夾在圖內。
原圖一律轉 RGB；有透明的先鋪白底（和 `render/manga_detect.py` 一樣）；灰階、調色盤圖照轉。

### 原始偵測檔（`<樣本根>\raw\<名稱>\<id>.json`）

每個模型的腳本寫這個；保留門檻以上的**全部**偵測（全部類別），之後用 `make_run.py` 挑類別與門檻，不必重跑模型。

```json
{ "page": "<id>", "w": 548, "h": 799, "ms": 123.4,
  "dets": [ { "box": [x0, y0, x1, y1], "cls": "text_bubble", "score": 0.93, "dir": "v" } ] }
```

- `box` 小數兩位；`cls` 任意字串（模型自己的類別名）；`score` 0–1；`dir`（`v`／`h`）選填，有就原樣帶進結果檔。
- `w`、`h` 是實際解碼後的圖尺寸（和 `pages.json` 不同時腳本會印注意）。
- `ms` 是這頁的處理時間，量法見 `_info.json` 的 `msNote`。

### `_info.json`（`<樣本根>\raw\<名稱>\_info.json`）

`make_run.py` 會讀的欄位：`model`（字串，寫進結果檔與 run.json）、`device`（`cpu`／`cuda`）、`loadMs`、`msNote`。
其餘欄位自由（各腳本記版本、記憶體等）。

### 結果檔

就是 manga-compare 的格式（見 `../manga-compare/README.md`「結果檔格式」）。`make_run.py` 寫：
`{page, run, step:"detect", model, ms, blocks:[{id(1 起，依 score 由高到低), box(整數), kind:<cls>, score, dir?}]}`，
以及 `run.json`（`model`、`device`、`loadMs`、`msNote`、`note`＝raw 名稱、類別、門檻、NMS）。

## 共通：ms 怎麼量

- 模型在行程內只載入一次（`loadMs` 只算建立模型、載入權重、搬到裝置，不含匯入套件；匯入另記 `importMs`）；先用第一頁暖機一次（`firstMs`，不計入每頁）。
- 每頁 `ms`＝讀圖解碼＋前處理＋推論＋後處理；用顯示卡時計時前後同步（`torch.cuda.synchronize()`）。
- `--repeat N`：每頁跑 N 次取中位數。
- 不含行程啟動與模型載入。和 `current-detect`（每頁一個 Python 行程、含啟動）量法不同，比耗時前先看 `msNote`。
- 別的程式同時在用顯示卡時量到的不準；正式量速度要單獨跑。

## run_ogkalu.py（ogkalu/comic-text-and-bubble-detector）

- 模型：`RTDetrV2ForObjectDetection`（約 43M 參數），授權 Apache-2.0。model card 沒有官方程式與建議門檻。
- 類別（`id2label`）：`bubble`（對話框）、`text_bubble`（框內字）、`text_free`（框外字）。三類都寫進 raw。
- 前處理（`preprocessor_config.json`）：RGB → 雙線性縮放成 640×640（不保持比例、不補邊）→ ÷255，不做 normalize。

```
%PY% run_ogkalu.py --set <樣本根> --raw <名稱> --device cuda|cpu
                   [--backend torch|onnx] [--onnx-file detector.onnx] [--processor pil|tv] [--model-dir <路徑>]
                   [--only <set>] [--min-score 0.05] [--repeat 1]
```

| 參數 | 說明 |
|---|---|
| `--backend torch` | transformers（模型 `model.safetensors`、`post_process_object_detection`） |
| `--processor` | 只影響 torch 路徑的前處理。`pil`（預設）：PIL 縮放，transformers 5 叫 `RTDetrImageProcessorPil`（＝transformers 4.x 的 `RTDetrImageProcessor`，模型 config 存檔時的版本），和 onnx 路徑**逐像素相同**。`tv`：transformers 5 的 `RTDetrImageProcessor`（已改成 torchvision 縮放），和 PIL 每像素最多差 1/255；舊 10 頁實測框的 IoU ≥ 0.98、score 差 ≤ 0.006；56 頁 score 最大差 0.054（0.4 以上的框仍全部配得上） |
| `--backend onnx` | onnxruntime 跑 `--onnx-file`；前處理自己做、和 torch 路徑等價。`--device cuda` 要 `onnxruntime-gpu`，沒有 CUDAExecutionProvider 就報錯停下（不退回 CPU） |
| `--model-dir` | 預設 `<樣本根的上一層>\manga-local-models\ogkalu-ctbd` |
| `--min-score` | raw 只留 score ≥ 這個值的偵測（預設 0.05） |

`_info.json` 另記：模型檔名、backend、device、各套件版本、`importMs`（匯入 torch／transformers 或 onnxruntime 的時間）、`loadMs`（只算建立模型、載入權重、搬到裝置）、`firstMs`、每頁 ms 中位數與 p90、
`gpuBefore`（跑之前 `nvidia-smi` 查到整張卡已用／總共 MiB）、`torchMaxMemoryAllocatedMiB`（torch＋cuda 時）、ONNX 的輸入輸出。

結束碼：0 正常；1 有頁原圖不存在或單頁失敗（其餘照跑）、模型或 ONNX 格式不對；2 參數錯。

### ONNX 檔

模型資料夾有三個 ONNX：`detector.onnx`（fp32，168 MB）、`detector_int8.onnx`（44 MB）、`detector-v4-s_int8.onnx`（11 MB）。
三個的輸入輸出名稱與意義相同（RT-DETR 官方 deploy 匯出格式，後處理已在圖裡）；腳本載入時核對名稱，不對就報錯停下：

| 名稱 | 型別與形狀 | 內容 |
|---|---|---|
| 輸入 `images` | float32 `[N,3,H,W]`（餵 640×640） | 前處理後的圖（0–1） |
| 輸入 `orig_target_sizes` | int64 `[N,2]` | **`(w, h)`，寬在前** |
| 輸出 `labels` | int64 `[N,300]` | 類別 id（0/1/2，同 config） |
| 輸出 `boxes` | float32 `[N,300,4]` | 已乘上 `orig_target_sizes` 的原圖像素 xyxy |
| 輸出 `scores` | float32 `[N,300]` | 已 sigmoid（300 個 query×3 類攤平取前 300） |

- `detector.onnx`、`detector_int8.onnx`：形狀是動態的（`N`、`H`、`W`）。
- `detector-v4-s_int8.onnx`：形狀固定 `[1,3,640,640]`、輸出 `[1,300]`；檔名的「v4-s」暗示是另一個（較小的）模型，不只是量化版。

### 已知狀況

- **`detector.onnx` 和 `model.safetensors` 不是逐位相同的模型**：同樣的前處理（逐像素相同）下，old10 在 score ≥ 0.4 的框一一配得上，
  框的 IoU 最低 0.82（窄框邊差 1–2 px），但個別框 score 差到 0.55（例：0.78 → 0.23）。torch 在 cuda 和 cpu 之間只差 IoU ≥ 0.998、score ≤ 0.003，
  所以差異來自 ONNX 檔本身，不是裝置。要比門檻時兩個 backend 要分開調。
- int8 兩個檔（只在 3 頁試載入）：框數與 torch 差 0–2 個，`sjp-A-yoroshiku` 有 3–4 個 torch 框（score ≥ 0.4）配不到。品質看起來比 fp32 差，正式用前要另外量。
- `--device cuda --backend onnx` 需要 `onnxruntime-gpu`；目前 venv 裝的是 CPU 版（只有 `CPUExecutionProvider`、`AzureExecutionProvider`），會直接報錯。
- post-process 是「300 個 query×3 類攤平取前 300」，**同一個 query 可能以兩個類別各出一次、框完全相同**
  （old10 在 0.4 只見到 1 次：卡片字同時是 `text_bubble` 0.59 與 `text_free` 0.75）。要去掉就在 `make_run.py` 加 `--nms-iou 0.5`。
- `text_bubble` 的框通常含泡泡內的留白、比字鬆；參考框貼字很緊的短句（例「こんな…」）可能被算分工具判成 extra（參考塊佔框 < 20%），要看圖。
- transformers 5 載入時會印權重載入進度條（stderr）；不影響結果。

## make_run.py（raw → 結果檔）

```
%PY% make_run.py --set <樣本根> --raw <名稱> --run <run 名稱> --classes text_bubble,text_free --thr 0.4
                 [--only <set>] [--nms-iou 0] [--ms-from <另一個 raw 名稱>]
```

| 參數 | 說明 |
|---|---|
| `--classes` | 要留的 `cls`，逗號分隔。raw 裡一個都沒有的類別會報錯、不寫檔、結束碼 1（拼錯？） |
| `--thr` | score ≥ 這個值才留 |
| `--nms-iou` | > 0 時做**不分類別**的貪婪 NMS（同一段字被兩個類別各框一次時留分數高的；IoU > 這個值就丟）；預設 0＝不做 |
| `--ms-from` | 每頁 `ms` 與 run.json 的 `msNote`／`device`／`loadMs` 改從另一個 raw 取（例如專門量速度的那次）；那個 raw 沒有的頁 `ms` 寫 null |
| `--class-thr` | 個別類別改用別的門檻，例 `text_free=0.2`（可逗號列多個）；沒列的類別用 `--thr`。類別要在 `--classes` 裡、門檻 0–1，錯就結束碼 2 |

- 框四捨五入成整數、夾在圖內，退化時補 1 px，保證 `x1>x0`、`y1>y0`。
- 沒有 raw 檔的頁不寫（讓 `score` 報缺頁）；這次要處理（`--only` 篩完）的頁若 `runs/<run>/` 裡有那頁的舊結果檔，會刪掉並印「刪掉舊結果檔：<id>（沒有 raw）」，免得留下和 `run.json` 門檻不符的舊檔；不在這次清單裡的頁不動。
- `--classes` 有任何類別在這次讀到的所有 raw 裡一次都沒出現（多半拼錯）：印出是哪個與 raw 裡實際有的類別，不寫任何檔，結束碼 1。
- 只用 Python 標準庫，任何 Python 3 都能跑。

接著照 manga-compare 算分（在 worktree 根目錄或 `yakuru` 資料夾）：

```
node yakuru/tools/manga-compare/cli.js score --set <樣本根> --runs current-detect,<run> --only old10
node yakuru/tools/manga-compare/cli.js mark  --set <樣本根> --from <run> --out <名稱> --only old10 --python %PY%
```

## tighten.py（把框收緊到墨跡）

首選的框常連對話框留白一起框（面積中位數約參考框的 1.6 倍），和貼字的模型比「框得準不準」不公平；
這支只看原圖，把每個框縮到框內字的筆畫外圍，新框一定在原框內、不跑模型。

```
%PY% tighten.py --set <樣本根> --src ogkalu-t04 --run ogkalu-t04-tight [--only <set>] [--overwrite]
                [--margin 3] [--diff 80] [--bg-min 0.5] [--near-gap 0.5] [--big-char 2.0] …
```

- 做法寫在檔頭：框內取像素最多的那一階灰階當底色（黑底白字一樣處理）→ 和底色差 ≥ `--diff` 的是墨跡 → 8 連通找塊，
  丟掉碰框邊的長細線（對話框外框）、碰框邊又比字大很多的塊、離字太遠或在字的範圍斜角外側的碰邊小塊（對話框四角的弧、黑底的角）、
  把字圍在裡面的細圈 → 剩下的塊取外接矩形，四邊留 `--margin` px。振假名、標點是不碰框邊的小塊，會留著。
- 收不出可靠結果就保留原框，`note` 寫 `kept:原因`：框太小、底色不均（`uneven-bg`：字壓在畫或網點上）、沒有墨跡、收完太小。
  丟掉的線或大塊伸進字的範圍裡（畫的線條和字黏在一起）時，它碰到的那幾邊不收（`note` 的 `hold=LTRB`），寧可鬆也不切到字。
- 輸出格式同來源 run，每塊多 `boxBefore`（原框）與 `note`；每頁多 `tightenMs`，`ms`＝來源 `ms`＋收緊耗時（不含讀圖，見 run.json 的 `msNote`）。
- `--run` 已有檔案時不寫，要加 `--overwrite`（只蓋這次處理的頁與 run.json），避免蓋到別人在用的 run；`--run` 不能和 `--src` 一樣。
- 56 頁的結果（`ogkalu-t04` → `ogkalu-t04-tight`）：找到 422／438 不變；框面積／參考框面積的中位數 1.63 → 1.09（次選 1.05）；
  多框 10 → 1；474 個框裡 29 個因底色不均保留原框、27 個有幾邊不收；收緊每頁約 30 ms（CPU）。
- 收不好的類型：字壓在畫或網點上（整個保留原框）；畫的線條穿過字或貼著字的那一側（不收）；模型自己的框就切到字時（例如很長的破折號），收緊救不回來。

## 框外字補救試驗（首選模型漏掉的不在對話框裡的字）

首選 0.4 對「不在對話框裡、該翻的字」（參考答案 `note` 以 `free` 開頭的該翻塊，55 塊）找到 45 塊。漏的 10 塊：
手寫旁註 9（字寬多在 19–38 px，縮成 640×640 後只剩 13–31 px；另一塊是 112 px 的大號手寫喊叫）、話數標題 1；
**每一塊在 raw 裡都有 `text_free` 的低分偵測（0.10–0.35）**，所以試「降門檻」「放大再找」「換一個找字補」三條路。只用授權寬鬆的東西。

### 腳本

```
%PY% run_ogkalu_tiles.py --set <樣本根> --raw <名稱> --device cuda|cpu [--grid 2x2] [--overlap 0.12] [--edge 3]
                         [--repeat 1] [--pages id1,id2] [--only <set>] [--min-score 0.05]
%PY% add_pass.py --set <樣本根> --base <run> --raw <raw> --run <新 run> --classes <c1,c2> --thr <t> [--class-thr c=t]
                 [--src tile] [--max-overlap 0.3] [--nms-iou 0.5] [--contain 0.7] [--min-side 0] [--ms-key ms] [--ms-mode add|raw] [--overwrite]
%PY2% run_rapid_det.py --set <樣本根> --raw <名稱> [--det-model <onnx>] [--box-thresh 0.5] [--limit-side 736]
                       [--gap 0.6] [--overlap 0.3] [--size-ratio 1.6] [--repeat 1]
```

- `run_ogkalu_tiles.py`：載入與前後處理沿用 `run_ogkalu.py` 的 torch 路徑。整頁跑一次（和 `run_ogkalu.py` 結果逐框相同，`src:"full"`），
  再把頁切成 `--grid` 塊（相鄰塊重疊頁寬／頁高的 `--overlap`），一個 batch 跑完，框換回原圖座標（`src:"tile"`）；
  碰到內側切線 `--edge` px 以內的塊框丟掉（可能被切到一半，隔壁塊裡有完整的）。
  計時：同一頁輪流量「只找一次」（讀圖解碼＋整頁前處理＋推論＋後處理，`msFull`）與「整頁＋切塊」（前者全部＋切圖＋切塊 batch 的前處理＋推論＋後處理＋換座標＋合併，`msFullTiles`），
  每輪先後對調、各取 `--repeat` 次中位數；`msAdd`＝兩者相減，`ms`＝`msFullTiles`。`_info.json` 記跑前跑後的 `nvidia-smi`（顯存、使用率）。
- `add_pass.py`：base run 的框全留；候選（raw 裡指定類別、門檻、`--src`）依序丟掉：和 base 框交集 ≥ 候選面積 × `--max-overlap` 的（原本就框到了）、
  把某個 base 框 ≥ `--contain` 包在裡面的（base 不動；見下面「注意」）、候選之間 NMS、
  候選之間大小框套在一起（任一方向 ≥ `--contain`）的**小框**——同一段字只留一個框，小框多半只框到一部分（「第1話」的「話」、「スタスタ」的半邊、書背兩行的一行），
  分數常比整段高，所以不看分數、留大的。加進來的塊 `note:"add:<raw>"`；各規則丟幾個寫在 run.json 的 `dropped`。
  每頁 `ms`＝base 的 `ms`＋raw 的 `--ms-key`；`--ms-mode raw` 時直接取 raw 的 `--ms-key`（用 `msFullTiles`，整頁與切塊同一時段量的）。
  `--run` 已有檔案要 `--overwrite`、不能和 `--base` 同名。只用標準庫。
  **注意**：「候選把 base 框包在裡面就丟」這條在定案的 run（`p32-free-best`）一次都沒觸發，只在組合 run 出現 4 例，其中 2 例丟掉的反而是比較完整的框
  （`cw-hon-p05` 整句「to drink wine」、`cw-hon-p06` 招牌「古本十月堂」，留下的 base 框只框到一部分）；和「候選之間留大的」方向相反。
  **接進產品前要重新決定**（例如只在候選比 base 框大很多倍時才丟），不要照搬。
- `run_rapid_det.py`：RapidOCR 3.10.1 關掉讀字與方向分類，只跑 DBNet 文字行偵測（`cls:"line"`），再把字寬相近、間隙小、互相對齊的行用
  union-find 合成塊（`cls:"block"`，`dir` 取多數）。onnxruntime CPU。

另一個 venv（rapidocr 要的套件不裝進共用 venv）：

```
python -m venv C:\Work\SideProject\yakuru-image-samples\manga-local-venv-p32      （系統 Python 3.13）
set PY2=C:\Work\SideProject\yakuru-image-samples\manga-local-venv-p32\Scripts\python.exe
%PY2% -m pip install rapidocr onnxruntime opencv-python-headless numpy pillow
   → rapidocr 3.10.1、onnxruntime 1.32.0、opencv-python-headless 5.1.0.95、numpy 2.5.5、pillow 13.0.0
copy <venv>\Lib\site-packages\rapidocr\models\PP-OCRv6_det_small.onnx  C:\Work\SideProject\yakuru-image-samples\manga-local-models\p32-rapidocr\
   （套件內附的偵測模型，sha256 090f04ab…ff94f；不連網下載）
```

### 結果（56 頁；框外該翻字 55 塊、全部該翻 438 塊）

用 manga-compare 對 56 頁重算。「多框」拆成「框太鬆」（框和某個參考塊交集 ≥ 那塊 30%，參考塊佔框不到 20%）與「沒對到任何參考塊」；
「框到的中性塊」＝擬聲、招牌等不翻的參考塊被框到（覆蓋 ≥ 0.5）的塊數——不算多框，但之後要靠分類擋掉。A／B＝把有框外字的 21 頁交錯分兩半（37／18 塊）。

| 做法 | 框外字 | A／B | 全部找到 | 多框（鬆／沒對到） | 框到的中性塊 | split | merged |
|---|---|---|---|---|---|---|---|
| 首選 0.4（`ogkalu-t04`） | 45（81.8%） | 30／15 | 422（96.3%） | 10（9／1） | 36 | 11 | 4 |
| 首選 0.4 收緊（`ogkalu-t04-tight`） | 45 | 30／15 | 422 | 1（0／1） | 33 | 10 | 4 |
| (a) text_free 0.30，其餘 0.4 | 47（85.5%） | 32／15 | 424（96.8%） | 14（10／4） | 48 | 12 | 5 |
| (a) text_free 0.25 | 47 | 32／15 | 424 | 18（10／8） | 61 | 13 | 5 |
| (a) text_free 0.20 | 50（90.9%） | 34／16 | 427（97.5%） | 33（10／23） | 71 | 15 | 6 |
| (a) text_free 0.15 | 54（98.2%） | 36／18 | 432（98.6%） | 77（10／67） | 82 | 16 | 7 |
| (a) text_free 0.10 | 55（100%） | 37／18 | 436（99.5%） | 214（11／203） | 90 | 23 | 7 |
| (b) 切塊 2×2 補，塊門檻 0.40 | 47 | 31／16 | 427（97.5%） | 14（10／4） | 43 | 11 | 4 |
| (b) 塊門檻 0.30 | 49（89.1%） | 32／17 | 430（98.2%） | 23（10／13） | 62 | 11 | 4 |
| (b) 塊門檻 0.25 | 53（96.4%） | 35／18 | 434（99.1%） | 29（10／19） | 67 | 11 | 4 |
| (b) 塊門檻 0.20 | 53 | 35／18 | 434 | 40（10／30） | 70 | 12 | 4 |
| (b') 切 2×1 補，塊門檻 0.25 | 49（89.1%） | 31／18 | 430（98.2%） | 31（10／21） | 56 | 11 | 4 |
| (c) RapidOCR 補，塊分數 0.5 | 52（94.5%） | 36／16 | 429（97.9%） | 30（9／21） | 77 | 11 | 4 |
| (c) 塊分數 0.7 | 51（92.7%） | 35／16 | 428（97.7%） | 25（9／16） | 68 | 11 | 4 |
| (a) 0.25＋(b) 0.25 | 53 | 35／18 | 434 | 33（11／22） | 74 | 13 | 5 |
| (b) 0.25＋(c) 0.6 | 54（98.2%） | 36／18 | 435（99.3%） | 44（10／34） | 89 | 11 | 4 |
| **(b) 0.25＋收緊（`p32-free-best`）** | **53（96.4%）** | 35／18 | **434（99.1%）** | **19（0／19）** | 62 | 10 | 4 |
| (a) 0.20＋收緊（`p32-free-f020-tight`） | 50（90.9%） | 34／16 | 427（97.5%） | 24（1／23） | 67 | 13 | 6 |
| 次選 ctd（`ctd`） | 42（76.4%） | 29／13 | 422（96.3%） | 1（0／1） | 26 | 2 | 5 |

- (b) 的列與組合列都用兩個方向的套疊去重（見上面 `add_pass.py`）。舊版只丟「小框在已留的高分框裡」，高分小框外面的低分大框會留下，
  `p32-b-t025` 有 6 對同一段字兩個框（「第1話」與其中的「話」、「スタスタ」的兩半各一框、書背兩行、眼睛）；改成留大的之後 6 對都只剩一個框、框住整段，
  找到的塊數不變、沒對到的框少 1、split 少 1（舊版備份 `runs\p32-b-t025-v1`、`runs\p32-free-best-v1`）。整頁那次本身（`make_run.py` 只做 NMS）仍有 11 對套疊，沒動。
- (b') 切 2×1（左右兩塊）、塊門檻 0.25（`p32-b2x1-t025`）：框外字 49、全部 430、多框 31（10／21）、中性 56——補回的少 4 塊，時間只省一點（見下），不划算。
- **門檻敏感**：`p32-free-best` 補回的 8 塊框外字裡，4 塊靠的切塊框分數只有 0.284–0.295（`cw-cheat-p14` #3、`cw-heian-p09` #13、`cw-kingyo-p07` #12、`cw-mushoku4-p00` #5，參考塊編號），
  塊門檻 0.30 時就是 49 塊。換 ONNX 檔（分數和 torch 版不完全相同）或換一批頁，結果可能落在 49–53 之間；接進 Yakuru 時門檻要用那時的模型檔重定。
- **門檻是事後才拆半看的**：門檻 0.25 是在全部 56 頁跑過之後挑的，再把有框外字的 21 頁交錯拆成兩半看；同一部作品兩半都有，
  另一半（B）只有 3 塊可補（15 → 18／18）。只能說「沒有只在挑的那半才好」，不能當成換一批頁也會這樣。
- `p32-free-best` 補進來 63 個框：12 個框到該翻的字（框外 8；另 4 塊在小泡裡：鋸齒小泡的手寫台詞 1、只有「……」「！」的小泡 3）、33 個框到擬聲等中性塊、18 個沒對到參考塊。看圖：沒對到的約 5 個其實是參考答案沒標的小字（表格印刷字、手寫小字），
  其餘是眼睛、網點、速度線、書背的塗鴉、頁緣／分格線、表情符號。
- 手寫旁註以參考答案的 `kind:"hand"` 為準，15 塊（14 塊在框外、1 塊在對話框裡）：首選 6 → 補救後 13、ctd 8。
  （只數 `note` 以 `free` 開頭又寫「手寫」的是 14 塊：5 → 12、ctd 7，差的那 1 塊是對話框裡的手寫小字 `cw-deaimon-p16` #8。）
- 還漏 2 塊：`cw-keroro-p12` 很小的手寫吐槽（字寬 19 px，整頁和切塊都只有 0.15–0.16）、`cw-hbr4-p07` 大號手寫喊叫「ユッキー」（字寬 112 px，像擬聲字的寫法，整頁和切塊都 ≤ 0.10；ctd 找得到）。
  切塊之後再用 RapidOCR 補一輪能補回後者（大號喊叫），但沒對到參考塊的框多 15 個、每頁多 1 秒以上；前者仍漏。
- 時間（2026-12-17 晚；**機器在忙時量的，空機沒量**）：`run_ogkalu_tiles.py` 同一頁輪流量「只找一次」與「整頁＋切塊」（兩者都含讀圖解碼、前處理、推論、後處理；後者另含切圖與合併），
  每輪先後對調、每頁 3 次取中位數。切塊是一批 4 張 640×640，計算量約是整頁的 4 倍；讀圖、縮圖在 CPU 上做，CPU 忙時拖得更多。

  | 量法 | 只找一次 | 整頁＋切塊 2×2 | 倍數 | 當時 GPU |
  |---|---|---|---|---|
  | cuda，56 頁（raw `p32-tiles2x2-cuda-v2`） | 0.27 秒（p90 0.41） | 0.62 秒（p90 0.84） | 2.28 | 顯存已用 5.2 → 6.8 GB／12 GB、使用率 16–44% |
  | cpu（torch），13 頁（raw `p32-tiles2x2-cpu-v2`） | 1.37 秒（p90 1.83） | 4.51 秒（p90 5.77） | 3.28（逐頁比的中位數 3.18） | — |
  | cuda，切 2×1，56 頁（raw `p32-tiles2x1-cuda`，另一個時段） | 0.16 秒 | 0.31 秒 | 1.95 | — |

  三列量的時候機器都同時在跑別的工作（CPU 接近滿載；數值是當時人工看的，沒存進 `_info.json`）。

  - cpu 的 13 頁照頁面大小挑（548×799 到 2550×1261 各段都有：`sjp-C-title`、`cw-lucky-p05`、`cw-keroro-p12`、`cw-cheat-p08`、`cw-deaimon-p24`、`cw-heian-p09`、
    `gg-monalisa-p03`、`cw-harebare-p08`、`cw-kingyo-p26`、`cw-hon-p05`、`cw-kaito-p08`、`cw-mushoku4-p08`、`bw1-spread`）。
  - 另加收緊每頁約 0.03 秒（CPU）。降門檻不多花時間。RapidOCR（onnxruntime CPU，56 頁、每頁 3 次）：中位數 1.24 秒、p90 2.06 秒（同樣是忙的時候）。
  - 前一版寫的「切塊約整頁 1.26 倍」是切塊那段沒算讀圖解碼與整頁那次、又拿不同時段的整頁秒數去推，偏低；以上表為準。
    比較基準的整頁秒數（`ogkalu-t04` 的 79 ms、CPU 0.85 秒）也是忙時量的：當時顯存已佔約 10 GB。
  - `p32-b-t025`、`p32-free-best` 的每頁 `ms` 已改用 `p32-tiles2x2-cuda-v2` 的 `msFullTiles`（＋收緊）；其餘 (b)／組合 run 的 `ms` 仍是 base 的 `ms`＋舊 raw 的 `msTiles`（不同時段、少算讀圖），只當參考。
- 結果：raw `p32-tiles2x2-cuda`（舊計時）、`p32-tiles2x2-cuda-v2`（框和舊的逐框相同、新計時）、`p32-tiles2x2-cpu-v2`、`p32-tiles2x1-cuda`、`p32-tiles2x2-cpu-sub`（舊計時）、`p32-rapid-v6s`；
  run `p32-a-f010…f030`、`p32-b-t020…t050`、`p32-b-free025`、`p32-b2x1-t025`、`p32-c-r05…r07`、`p32-ab-*`、`p32-bc-t025-r06`、`p32-free-best`、`p32-free-f020-tight`；
  算分 `out\p32-free-a|b|c|ab|final|2x1\score.json`；並排頁 `out\p32-freefix\index.html`（首選收緊後／補救後／ctd）。

## run_ctd.py（次選：comic-text-detector）

- 模型：dmMaze/comic-text-detector（YOLOv5s 找文字塊＋UNet 文字 mask＋DBNet 找文字行，再把行分組成塊）。
- 只有「文字塊」一類：YOLO 的 2 個類別是**語言**（`eng`／`ja`，寫進 raw 的 `lang`），**分不出框內字／框外字**，也不找對話框。
- **授權 GPL-3.0，只當比對組**：`run_ctd.py` 不含它的任何程式碼，執行時從 repo 外的 clone（`--repo`）匯入；clone 與模型檔都放 repo 外、不進 git。

### 下載（repo 外）

```
cd C:\Work\SideProject\yakuru-image-samples\manga-local-models\comic-text-detector
git clone --depth 1 --branch master https://github.com/dmMaze/comic-text-detector repo
curl -L -o comictextdetector.pt      https://github.com/zyddnys/manga-image-translator/releases/download/beta-0.2.1/comictextdetector.pt
curl -L -o comictextdetector.pt.onnx https://github.com/zyddnys/manga-image-translator/releases/download/beta-0.2.1/comictextdetector.pt.onnx
```

| 東西 | 核對值 |
|---|---|
| clone | commit `440b978563c71b758e31aaa315d100faba1efa2f`（2023-08-13） |
| `comictextdetector.pt` | 79,948,869 B，sha256 `1f90fa60aeeb1eb82e2ac1167a66bf139a8a61b8780acd351ead55268540cccb` |
| `comictextdetector.pt.onnx` | 94,669,756 B，sha256 `1a86ace74961413cbd650002e7bb4dcec4980ffa21b2f19b86933372071d718f` |

venv 用上面「環境」那個（要有 torch、torchvision、opencv、shapely、pyclipper）；不必另裝 wandb、torchsummary、requests 等訓練／網路套件。

### 用法

```
%PY% -I run_ctd.py --set <樣本根> --raw <名稱> --device cuda|cpu --repo <clone 路徑> --model <.pt 或 .onnx>
                   [--only <set>[,<set>…]] [--repeat 1] [--save-mask] [--input-order rgb|repo]
                   [--conf-thresh 0.4] [--nms-thresh 0.35]
```

| 參數 | 說明 |
|---|---|
| `--model *.pt` | torch 路徑，`--device cuda` 或 `cpu` |
| `--model *.onnx` | clone 走 `cv2.dnn`，**只有 CPU**（配 `--device cuda` 直接報錯） |
| `--save-mask` | 另存 `mask_refined`（clone 預設的 `REFINEMASK_INPAINT`）到 `raw/<名稱>/mask/<id>.png`，給之後的擦字試驗 |
| `--input-order` | `rgb`（預設）：讓網路收到 RGB（訓練資料是 RGB）。`repo`：照 clone 的 `inference.py` 直接餵 cv2 讀到的 BGR——`.pt` 路徑網路會收到 BGR、`.onnx` 路徑收到 RGB（clone 兩條路徑不一致）。灰階頁兩者結果一樣；彩色頁不同 |

- 參數預設用 clone 的：輸入 1024、`conf_thresh` 0.4、`nms_thresh` 0.35、fp32；`--conf-thresh`、`--nms-thresh` 可調（寫進 `_info.json` 的 `params`），其餘固定。
- `_info.json` 的 `importMs`＝匯入 numpy／cv2／torch／clone 模組的時間，`loadMs`＝建立 `TextDetector`（含載入權重）的時間，兩者分開記。
- raw：`cls` 一律 `"text"`、`score` 一律 `1`（clone 的 TextBlock 不帶分數）；`dir` 依 `TextBlock.vertical`；另帶 `lines`（行數）、`fontSize`、`lang`；框是整數像素（clone 就是整數）。
  每頁另有 `msNoRefine`＝`ms` 減掉 mask 精修（`refine_mask`）的耗時——clone 沒有「不精修」的開關，是包一層量出來的。
- 轉結果檔：`make_run.py --raw <名稱> --run <run> --classes text --thr 0`。
- `_info.json` 另記：模型 sha256、clone commit、backend、`networkReceives`（網路實際收到的色彩順序）、`firstMs`、`msNoRefineMedian`／`P90`、
  cuda 時 `cudaMaxMemoryAllocatedMB` 與 `nvidiaSmiBefore`、`shims`（下面的繞法）。
- 結束碼：0 正常；1 有頁失敗（其餘照跑）；2 參數錯、找不到檔、`pages.json` 不合格。

### 在 Python 3.13／numpy 2／torch 2.x 跑的繞法（都在腳本裡做，不改 clone）

- `torch.load` 包一層：強制 `weights_only=True`（`.pt` 只有 dict＋tensor，不必放行任何類別）；clone 的 `parse_model` 會對 checkpoint 裡 yolov5 cfg 的字串做 `eval`，所以先檢查 cfg 裡的字串只能是已知的名稱，不是就不載入。
- `np.bool8`、`np.float_`（numpy 2 移除，`utils/io_utils.py` 匯入時就用到）補成 `np.bool_`、`np.float64`。
- `wandb`、`torchsummary`、`requests` 只在匯入時被引用、推論用不到：沒裝就塞空模組。
- 量 mask 精修耗時：把 `inference.refine_mask` 換成計時包裝（行為不變）。

### 已知狀況（old10 試跑）

- 框是「文字塊」層級：一個對話框通常一個框，多行（2–4 行）不會被拆；振假名常被排除在框外（參考框有含時會比較寬）。
- 會併：技能卡上下兩塊字（「能力」＋「勇者無双剣」連振假名）被併成一個橫書框（manga-compare 報 merged）。
- 沒找到：擬聲（ペコッ、ウウウ、キュピ）、制服上的 POLICE、手寫旁註；`bw1-spread` 小格裡的「め…」。
- 有找到：框外旁白、黑底白字、網點上的字、大字（屈辱）、標題字、頁底橫書公告。
- cuda、cpu（.pt）、cpu（.onnx）三種的框幾乎一樣：每頁配對 IoU 最差：舊 10 頁 0.993（只有一個框差幾 px）；56 頁 0.906。
- 顯示卡同時被別人用時，單頁 ms 會偶發跳到數秒（同一頁 `--repeat 5` 中位數正常）；正式量速度要單獨跑。

## 做參考答案：refkit.py

替新頁做 `ref\<id>.json`（每頁哪裡有字、寫什麼、該不該翻）的三個輔助指令。流程：

1. 用找字 run 合成候選框：`node yakuru/tools/manga-compare/cli.js union --set <樣本根> --runs a,b --out <批次> --only new`
   → `ref-draft\<批次>\<id>.json`（`union` 要至少 2 個 run）。
2. `sheets` 出每頁的整頁標號圖與候選放大圖，看圖讀每個候選的字與類別。
3. 候選沒框到的字：`grid` 先出整頁格線圖粗估位置，再對小區域出細格線圖讀外框座標。
4. 寫標註檔 `<標註資料夾>\<id>.json`（框用候選編號指定，不手抄座標），`build` 轉成 `ref\<id>.json`。
5. `build --preview` 出成品圖看一次（綠框該翻、灰框中性、編號＝ref 的 id）；`node yakuru/tools/manga-compare/cli.js list --set <樣本根>` 驗格式。

座標一律是**原圖像素** `[x0, y0, x1, y1]`（左上含、右下不含）。只要 Pillow（`build` 不需要，`--preview` 才要）。
測試：`%PY% -I -B test_refkit.py`（自造小圖與小 JSON；有 node 時順便用 `score.js` 的 `validateRef` 驗輸出）。

### sheets：候選放大圖

```
%PY% -I -B refkit.py sheets --set <樣本根> --draft <ref-draft 名稱> --out <輸出資料夾> [--only <set>] [--pages id1,id2]
```

每頁輸出 `<out>\<id>\`：

| 檔 | 內容 |
|---|---|
| `page.jpg` | 整頁標號圖：紅框＋白底編號（框外左上）。長邊縮到最多 1600 px——只縮顯示，編號與座標仍是原圖像素 |
| `crops-1.jpg`、`crops-2.jpg`… | 每個候選一格：四周多留框寬高的 25%（至少 12 px，看得到框外有沒有被切掉的字），原框位置用細紅線標出；短邊放大到約 220 px、單格長邊不超過 700 px（LANCZOS）；格子上方標頭是編號與 box。每張拼圖不超過 1500×1500，滿了換下一張 |
| `info.txt` | 頁 id、原圖寬高、每個候選的編號、box、寬高、來自哪些 run |

候選多的頁（60 個以上）照出，只是拼圖張數多。沒有候選檔的頁略過並列出（結束碼 1）。

### grid：座標格線圖

```
%PY% -I -B refkit.py grid --set <樣本根> --page <id> [--box x0,y0,x1,y1] --out <檔.jpg> [--step N] [--draft <ref-draft 名稱>]
```

- 不給 `--box` 是整頁。區域放大（或縮小）到長邊約 1400 px，畫半透明藍格線（每 5 條一條深的），四邊標**原圖像素**刻度。
- `--step` 不給時自動挑（5／10／20／50／100／200／500 裡讓格線 10～20 條的最大那個）：整頁 1826 px → 100、200×400 的區域 → 20、120 px → 10。
- 給 `--draft` 時把候選框（細紅線＋編號）也畫上，看得出哪些字沒人框。
- 用法：整頁格線圖粗估 → 對字周圍 100～200 px 的小區域出一張（每格 10 px、放大約 10 倍），讀外框座標（誤差約 ±3 px）。

### build：標註檔 → 參考答案

```
%PY% -I -B refkit.py build --set <樣本根> --draft <ref-draft 名稱> --labels <標註資料夾>
                     [--out <ref 資料夾，預設 <樣本根>\ref>] [--pages id1,id2] [--source claude|human|old-trial] [--force] [--preview <資料夾>]
```

標註檔 `<標註資料夾>\<id>.json`（不給 `--pages` 時處理資料夾裡全部 `<id>.json`，`_` 開頭的檔不算）：

```json
{ "page": "<id>",
  "blocks": [
    { "from": [3, 4], "kind": "say", "translate": true, "text": "原文", "dir": "v", "note": "" },
    { "box": [120, 80, 180, 240], "kind": "narr", "translate": true, "text": "…", "dir": "v" },
    { "from": [7], "trim": [0, 0, 0, -30], "kind": "sfx", "translate": false, "text": null }
  ],
  "drop": [5, 9],
  "unsure": [ { "ids": [3], "question": "要拆成兩塊嗎" } ],
  "notes": "" }
```

| 欄位 | 規則 |
|---|---|
| `from` | 候選編號陣列；框＝這些候選框的聯集外框 |
| `box` | 直接給原圖像素座標（候選沒框到的字）。`from`、`box` **二擇一** |
| `trim` | 選填、只配 `from`：`[dx0, dy0, dx1, dy1]` 加到聯集外框的 x0、y0、x1、y1 上（例：`[0, 0, 0, -30]` 下緣往上收 30 px） |
| `kind` | `say`（台詞）／`narr`（旁白）／`card`（字卡）／`sfx`（擬聲）／`hand`（手寫旁註）／`title`／`sign`（招牌）／`note` |
| `translate` | 一定要 `true`／`false`（該翻＝該被找到、讀、翻；`false`＝中性塊） |
| `text` | 字串或 `null`（不知道）；**不含振假名**；空白與換行自動去掉並提示 |
| `dir`、`note` | 選填：`v`／`h`；自由備註 |
| `drop` | 不是字的候選（誤框） |
| `unsure` | 拿不準的地方：`ids`（候選編號）＋`question`。所有頁彙整到 `<標註資料夾>\_unsure.json`：`[{page, ids, refIds, question}]`，`refIds` 是轉換後的 ref id（那頁有錯沒寫檔時是 `null`；`drop` 掉的候選不對應任何 id） |

檢查（任何一條「錯」那頁就不寫檔，其他頁照寫）：

- 錯：**每個候選編號恰好出現一次**（在某塊的 `from` 或 `drop`）；漏列、重複、不存在的編號都列出。
- 錯：框超出圖、右下不大於左上（座標四捨五入成整數後判斷）。
- 錯：兩個 `translate: true` 的塊重疊（交集面積／較小那塊 > 15%）；`translate: false` 的塊不查。
- 錯：`kind`、`translate`、`dir` 不合格；`page` 和檔名不同；`unsure` 的編號不存在或沒寫問題。
- 錯：目標 `ref\<id>.json` 已存在（不覆蓋），除非加 `--force`。
- 警告（照寫）：`translate: true` 但 `text` 是 null 或空字串（讀字時那一群不計分）；不認得的欄位（打錯字？）。

輸出 `{page, source, blocks:[{id, box(整數), kind, translate, text, dir, note}], notes}`，過 `score.js` 的 `validateRef`。
`id` 依大致的閱讀順序重編：垂直範圍有重疊的塊併成一段、段由上到下，段內右到左（同一欄上到下）。
限制：id 順序只是編號，不影響算分；跨兩段的高框會把兩段併在一起，跨頁圖（左右兩頁）會兩頁交錯。

`--preview <資料夾>`：另存 `<資料夾>\<id>.jpg`（綠框該翻、灰框中性、編號＝ref 的 id），給人最後看一次。

結束碼：0 全部成功；1 有任何一頁出錯（沒錯的頁照寫）；2 參數錯。
