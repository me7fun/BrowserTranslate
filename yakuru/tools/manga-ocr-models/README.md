# manga-ocr-models：本機讀字模型的比較腳本（P3-3）

漫畫翻譯是五步管線（找字 → 讀字 → 翻譯 → 擦字 → 貼譯文）。第 2 步「讀字」把找字給的每個框讀成日文原文。
這裡放比較四個本機讀字模型（manga-ocr、mit48px、RapidOCR、PaddleOCR-VL）用的共用工具與各模型的執行腳本；
算分用 `../manga-compare/`（只 require 它的 `score.js`，不改它）。

**只給開發用**：伺服器不載入、打包（`tools/make-release.js`）不收、不進產品路徑。樣本、模型檔、Python 環境都放 repo 外。

**成績數字的正本是 `<ROOT>\out\p33-summary\summary.md`**（`summary.js` 從結果檔重算；參考原文含兩份修正 `proof1`＋`proof2`）。
兩份修正已於 2026-12-18 **寫回參考答案正本 `ROOT\ref\`**（同時修大 6 個切到字的參考框；寫回前備份在 `ROOT\ref-before-p33-fix\`，見「reffix.py」一節）。
這份 README 裡的成績數字都是套兩份修正後的值（寫回前用 `p33-root` 套修正檔算的，寫回後重算數字相同）；例外的地方（只套第一份修正時算的）會在該段開頭註明。兩邊不同時以 summary.md 為準。

| 檔 | 做什麼 |
|---|---|
| `ocrkit.py` | 讀字模型共用骨架：讀輸入框、裁圖、計時、寫結果檔與 `run.json`／`_info.json`。各模型只寫一個辨識器類別 |
| `make_inputs.py` | 輸入框變體（`p33-in-ref`／`-tight`／`-merge`／`-merge-tight`），寫成找字結果檔 |
| `reffix.py` | 參考原文修正檔 → 衍生樣本根（`<樣本根>\p33-root`，不改 `ref\`；`--only-sure` 只套確定的修正；`--ref-dir` 換來源參考答案、`--no-fixes` 不套修正） |
| `page_reffix.js`、`page_reffix_crops.py` | 參考答案修正前後對照頁（給使用者逐塊比修前／修後） |
| `analyze.js` | 讀字分項分析（字體／位置／方向／set／genre／kind／參考字數）、兩兩比較、讀錯清單、全部群組（給 mix.py） |
| `run_mangaocr.py` | manga-ocr（kha-white/manga-ocr-base） |
| `run_rapidocr.py` | RapidOCR（PP-OCRv6 辨識模型，onnxruntime） |
| `run_paddlevl.py` | PaddleOCR-VL（PaddlePaddle/PaddleOCR-VL-1.5，transformers 原生類別） |
| `mix.py` | 混用：逐塊挑一個讀字 run 的 text（試規則、寫 run、上限）；`dedupe`：找字框互相套疊時拿掉一邊 |
| `summary.js` | 四個模型的最終數字表（表 1–7，一個指令重算，寫 `summary.md`／`summary.json`） |
| `.gitignore` | 擋 `__pycache__/` |

mit48px 的執行腳本 `run_mit48px.py` **不在這個資料夾**：它和 GPL 的原始碼太像，連同 clone 放在 repo 外（見「mit48px」一節）。
| `test_ocrkit.py` | 單元測試（收緊、合併、骨架、修正檔、analyze selftest） |

## 路徑

```
C:\Work\SideProject\yakuru-image-samples\
  manga-local\                      樣本根 ROOT（pages.json、pages\、ref\、raw\、runs\、out\）
    ref\                            參考答案正本（P3-3 的兩份修正與 6 個修大的框已寫回）
    ref-before-p33-fix\             寫回前的 ref\ 備份（56 檔＋README.txt 寫還原方法）
    p33-reffix\*.json               還沒寫回的參考原文修正檔（目前沒有）
    p33-reffix\applied\             已寫回 ref\ 的修正檔（proof1、proof2＋README.txt）
    p33-root\                       reffix.py 建的衍生樣本根（ref\ 是 ROOT\ref\ 套 p33-reffix\*.json 後的副本，其餘連結回 ROOT；目前沒有待套的修正＝ref 原樣）
    p33-root-orig\                  寫回前的參考答案（--ref-dir ref-before-p33-fix --no-fixes；summary.js 表 7 用）
    p33-root-sure\                  寫回前＋只套確定的修正（--ref-dir ref-before-p33-fix --fixes p33-reffix\applied --only-sure；表 7 用）
    runs\p33-*\                     這裡的工具寫的 run（輸入變體與各模型結果）
    out\p33-*\                      算分輸出
  manga-local-venv\                 共用 venv（只拿來執行，不准改套件）
  manga-local-venv-ocr\             P3-3 manga-ocr 用的 venv
  manga-local-venv-ocr-mit\         mit48px 用的 venv
  manga-local-venv-ocr-rapid\       RapidOCR（CPU）；-gpu\ 是 onnxruntime-gpu 版
  manga-local-models\p33-manga-ocr\ manga-ocr 模型檔
  manga-local-models\p33-mit48px\   mit48px 權重、字典、clone（repo\）與執行腳本 run_mit48px.py（GPL，不進 git）
  manga-local-models\p33-rapidocr\  RapidOCR 的 ONNX 模型
```

**`--set` 給樣本根 ROOT 跑模型**（模型資料夾預設＝`<--set 的上一層>\manga-local-models\…`；給 `p33-root` 會找錯地方）；
**算分（`cli.js score`、`analyze.js`、`mix.py`）一律給 `ROOT\p33-root`**（修正已寫回後它和 ROOT 的參考答案相同；之後有新的修正檔放進 `p33-reffix\` 也會自動套上）。runs／out 是連結，兩邊看到同一份。

## 測試

```
C:\Work\SideProject\yakuru-image-samples\manga-local-venv\Scripts\python.exe -I -B yakuru\tools\manga-ocr-models\test_ocrkit.py
node yakuru\tools\manga-ocr-models\analyze.js --set <樣本根> --selftest --tmp <暫存資料夾>
```

`test_ocrkit.py` 只需要 numpy、Pillow（有 cv2 另測純 Python 連通元件和 cv2 相同；有 node 時另用 `score.js` 的 `validateRun` 驗骨架輸出、跑 analyze 的 selftest）。
`--selftest`：把參考答案原樣當 run（text、dir 照抄）丟進 analyze，應該每個分類 CER 0、沒有漏塊；暫時 run 寫在暫存樣本根（`--tmp`，預設系統暫存），不寫進 `--set`。

## ocrkit：辨識器介面

模型腳本只寫一個類別，尾端交給骨架：

```python
import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
import ocrkit

class MyRecognizer:
    name = 'mymodel (someone/my-ocr-model@abc1234)'   # 寫進結果檔與 run.json 的 model（含版本）
    model_subdir = 'p33-mymodel'          # --model-dir 預設 <樣本根的上一層>\manga-local-models\<這個>
    packages = ['torch', 'onnxruntime']   # _info.json 記版本的套件（pillow、numpy、python 一定記）

    def imports(self, args):              # 選填：匯入重套件（骨架計 importMs；沒有這個方法 importMs≈0、匯入算進 loadMs）
        import torch
    def load(self, device, args):         # 必填：建立模型、載入權重、搬到裝置（骨架計 loadMs）
        ...                               # args 是 argparse 結果：args.model_dir、args.device、自己加的參數都在
    def read(self, crop, block):          # 必填：crop＝PIL RGB 框內裁圖；block＝輸入框 dict（id、box、kind、score、dir?）
        return {'text': '去掉振假名後的字', 'raw': 模型原始輸出, 'conf': 0.93}   # 其他鍵自由
    def read_batch(self, crops, blocks):  # 選填：回和輸入等長的 dict 陣列
        ...
    def sync(self): ...                   # 選填：計時前後同步；沒有時骨架在「已匯入 torch 且 --device cuda」時呼叫 torch.cuda.synchronize()
    def info(self): return {...}          # 選填：額外寫進 _info.json（同名鍵蓋掉骨架的，例如 modelBytes）
    def run_note(self): return '...'      # 選填：附加到 run.json 的 note

def extra(ap):                            # 選填：額外參數
    ap.add_argument('--rec-thresh', type=float, default=0.5)

if __name__ == '__main__':
    ocrkit.main(MyRecognizer, extra_args=extra, description='mymodel 讀字試跑')
```

- `text`：`None` 當 `""`；必須是字串（不是就那頁失敗）。**振假名要辨識器自己去掉**。
- 回傳的鍵：`text`、`raw` 寫進 block；`dir` 改名 `modelDir`（不蓋掉輸入的 `dir`，不影響算分的接字順序）；
  `id`／`box`／`kind`／`score`／`ms` 由骨架決定、辨識器回了也不用；其他鍵原樣寫進 block（例如 `conf`）。
- 骨架本身只用標準庫＋Pillow＋numpy，不匯入 torch，onnxruntime 環境也能用。
- 輔助函式可直接用：`ocrkit.load_rgb`、`ocrkit.crop_block`、`ocrkit.int_box`、`ocrkit.dir_bytes`、`ocrkit.die`。

### 共用 CLI

```
%PY% -I -B run_xxx.py --set <樣本根> --in-run <輸入 run> --run p33-<名稱> --device cuda|cpu
                      [--only <set>] [--pages id1,id2] [--repeat N] [--pad N] [--batch 0|1|N] [--model-dir <路徑>] [自己的參數]
```

| 參數 | 說明 |
|---|---|
| `--in-run` | 讀 `runs\<名稱>\<id>.json` 的框（找字結果檔或 `make_inputs.py` 的變體）；id 全部省略時依序補 1、2、3… |
| `--run` | 輸出 run，**必須以 `p33-` 開頭**；不能和 `--in-run` 相同 |
| `--pad` | 裁圖四周多留幾 px（夾在圖內）。預設 0 |
| `--batch` | `0`（預設）：有 `read_batch` 就一頁的框一次送；`1`：逐塊呼叫 `read`；`N`：每 N 塊一批 |
| `--repeat` | 每頁跑 N 次，ms 取中位數，字取最後一次；各次讀到的字不同時列在 `_info.json` 的 `repeatTextDiffers` |
| `--model-dir` | 預設 `<樣本根的上一層>\manga-local-models\<model_subdir>` |

裁圖：框往外取整（左上 floor、右下 ceil）、加 `--pad`、夾在圖內。原圖一律 RGB（有透明先鋪白底，和找字腳本相同）。

結束碼：0 正常；1 有頁原圖不存在、輸入 run 缺頁（都略過並列出，且刪掉這個輸出 run 裡那頁的舊結果檔讓 score 報缺頁）、單頁失敗；2 參數錯。

### 輸出

- `runs\<run>\<id>.json`：manga-compare 結果檔，`step:"ocr"`；每塊照抄輸入的 `id`、`box`、`kind`、`score`、`dir`（有的話），加 `text`、`raw`、`ms`（這一塊的毫秒；成批時＝該批耗時平均分攤）與辨識器的自由欄位。頁的 `ms`＝讀圖解碼＋所有塊的裁圖、前處理、推論、解碼。
- `runs\<run>\run.json`：`model`、`device`、`loadMs`、`msNote`、`note`（輸入 run、pad、batch、repeat…）。
- `runs\<run>\_info.json`：`importMs`、`loadMs`、`firstMs`（暖機）、`blockMsMedian`／`P90`、`pageMsMedian`／`P90`、`blocksPerPageMedian`／`Max`、`gpuBefore`（跑之前 `nvidia-smi` 整張卡已用／總共 MiB）、`torchMaxMemoryAllocatedMiB`（有 torch 且 cuda）、`processPeakMiB`（cpu；psutil 的 `peak_wset`，沒有 psutil 改用 Windows `GetProcessMemoryInfo`，都沒有就是 null 並寫原因）、`modelBytes`、`versions`、`cpuCount`、`torchThreads`。

### ms 怎麼量

照 `../manga-detect-models/README.md`「ms 怎麼量」：模型在行程內只載入一次（`loadMs` 不含匯入，匯入另記 `importMs`）；
先用第一個有框的頁暖機一次（`firstMs`，不計）；cuda 時計時前後同步；`--repeat N` 取中位數；不含行程啟動與載入。
別的程式同時在用顯示卡時量到的不準；正式量速度要單獨排開重量。

## make_inputs.py：輸入框變體

```
%PY% -I -B make_inputs.py --set <樣本根> [--src ogkalu-t04] [--raw ogkalu-cuda] [--variants ref,tight,merge,merge-tight]
                          [--bubble-thr 0.4] [--inside 0.5] [--margin 3] [--diff 80] [--bg-min 0.5] [--min-frac 0.1] [--big-char 2.0]
                          [--review <資料夾>] [--review-n 24]
```

| run | 做法 |
|---|---|
| `p33-in-ref` | 參考答案 `translate:true` 的框原樣（`id`＝參考塊 id、`kind`＝參考的 kind、**不帶 `dir`**——方向讓模型自己判斷，和吃找字框時一樣）。量「讀字本身的準度」 |
| （原樣） | 直接用 `--src`（`ogkalu-t04`），不另做 |
| `p33-in-tight` | `--src` 每個框收緊到墨跡外框 |
| `p33-in-merge` | `--src` 的 `text_bubble` 框，落在同一個對話框裡的併成一個 |
| `p33-in-merge-tight` | 先併再收緊 |
| `p33-in-ctd-tight` | 次選找字 comic-text-detector（`runs\ctd`，kind 一律 `text`、帶偵測器的 `dir`）每個框收緊：`--src ctd --variants tight --tight-name p33-in-ctd-tight`。ctd 沒有 bubble 類，不做合併；「原樣」直接用 `ctd` |

`--tight-name` 指定 tight 變體的輸出名稱（預設 `p33-in-tight`）；`--src` 換來源 run。只做 tight 時不需要 `--raw`。
注意：`ctd` 的框帶偵測器判的 `dir`，讀字結果檔會照抄，算分時群內接字順序照它；ogkalu 的框沒有 `dir`（一律當直書）。

**收緊**（`tighten_box`，絕不切字、寧可鬆）：
1. 底色：框內灰階分 16 階取眾數那一階，取那些像素的 RGB 中位數（黑底白字也一樣處理）。
2. 每像素和底色的 RGB 最大差 ≥ `--diff`（80）＝墨跡；8 連通元件。
3. 不算墨跡的元件：碰到框邊、長邊 ≥ 框長 50%、平均粗細（像素數／長邊）≤ 4 px 的長細線（對話框外框線）；
   碰到框邊、長邊 ≥ `--big-char`×字大小的大塊（角落的弧線、框外的黑塊；字大小＝不碰框邊的元件長邊第 90 百分位，至少要 3 個元件才用這條）。
   **防切字**：上面兩條丟掉的元件，若離留下的墨跡外框 ≤ max(6, 字大小/2) px（含重疊）就放回來（重複到不再變）。
   原因：框邊剛好切過一欄字時，被切開的字的碎片會連成貼邊的細長條或一大塊，像外框線（實例：`sjp-B-monologue` 的 ctd 框、`cw-cheat-p00` 頁首帶的「載」字星形底）。
   限制：被切到的那一欄如果離其他字很遠（單獨一欄被框邊切開），仍可能被丟掉；看「可疑處」清單與圖判斷。
4. 剩下墨跡的外框四周留 `--margin`（3）px、夾回原框內（只會變小；墨跡碰到框邊的那一邊維持原邊）。
5. 保留原框、block 的 `note` 記原因：`kept:small`（框短邊 < 12 px）、`kept:uneven-bg`（和底色差 < diff/2 的像素 < `--bg-min`，例如壓在畫或網點上的框外字）、`kept:no-ink`、`kept:too-small`（收完邊 < 6 px 或面積 < `--min-frac` 原框）。
   收了的塊 `note` 以 `tight frac=<面積比> bg=light|dark` 開頭；每塊另帶 `boxBefore`。

**合併**（`merge_blocks`）：`text_bubble` 框的中心落在某個 bubble 偵測框（`raw\<--raw>` 的 `cls:"bubble"`、score ≥ `--bubble-thr`）裡、且自身面積 > `--inside` 在裡面 → 歸給它（同時在多個 bubble 裡取面積最小的）；同一個 bubble 有 ≥ 2 個框就併成整數聯集外框，`id` 用第一個成員的、`score` 取最大、帶 `mergedFrom`（成員 id）與 `bubble`。`text_free` 不併。

印出：框數、和參考框的面積比中位數（每個框和「交集面積最大、且被它蓋住 ≥ 50%」的該翻參考塊比；`ogkalu-t04` 是 1.63）、併了幾處、收緊結果分類、
「收緊前蓋住某參考塊 ≥ 95%、收緊後不到 95%」的可疑處（可能切字或參考框比字鬆，要看圖）。另寫 `runs\p33-in-*\_stats.json`。
`--review` 另存檢視拼圖（收緊：收最多的 1/3＋隨機；合併：全部）：藍＝原框、綠＝成員框、紅＝新框。

## reffix.py：參考原文修正檔 → 衍生樣本根

```
%PY% -I -B reffix.py build --set <樣本根> [--out p33-root] [--fixes p33-reffix]
%PY% -I -B reffix.py build --set <樣本根> --out p33-root-orig --ref-dir ref-before-p33-fix --no-fixes                                   ← 表 7「原始」
%PY% -I -B reffix.py build --set <樣本根> --out p33-root-sure --ref-dir ref-before-p33-fix --fixes p33-reffix\applied --only-sure   ← 表 7「只套確定的」
node yakuru\tools\manga-compare\cli.js list --set <樣本根>\p33-root      ← 先確認過得了
```

**現況（2026-12-18 起）：P3-3 的兩份修正已寫回參考答案正本 `ROOT\ref\`。**

- 寫回什麼：`proof1.json`、`proof2.json` 全部條目（含 `sure:false` 的），用本工具的 `apply_fixes()` 套（規則同下面），只改 `text`／`dir`／`note` 前綴，不寫 `reffix` 來源欄位；
  另把 6 塊切到字的參考框放大（只改 `box`）：`cw-keroro-p12` #8、`cw-kaito-p03` #5 #6、`cw-kingyo-p26` #3、`cw-heian-p07` #3、`cw-heian-p09` #9。
  JSON 排版照原檔（縮排 2、鍵的順序、結尾換行），diff 只有真的改動：19 個檔、60 塊（text 13、dir 46、note 46、box 6）。
- 備份：`ROOT\ref-before-p33-fix\`＝寫回前的 `ref\` 完整副本（`README.txt` 有每檔 SHA-256）。
- 還原：把 `ref-before-p33-fix\*.json` 複製回 `ref\`，再把 `p33-reffix\applied\*.json` 搬回 `p33-reffix\`、重跑第一行建 `p33-root`（回到「原檔＋修正檔」的狀態）。
- 修正檔搬到 `p33-reffix\applied\`（不搬的話 `build` 會因 `was` 對不上而報錯）。之後新的修正照舊放 `p33-reffix\*.json`，`p33-root` 會套上。
- 之後怎麼算：照舊 `--set ROOT\p33-root`（現在和 `--set ROOT` 的參考答案相同）。寫回前後重算：讀字總表（表 1–7 的數字）、所有 p33 讀字 run 的每個計分群組、
  找字算分（`ogkalu-t04`、`p32-free-best`、`ctd`）全部相同——6 個修大的框沒有改變任何群組的分法。
- 修正前後對照頁：見檔尾「修正前後對照頁」。

修正檔 `<樣本根>\p33-reffix\*.json`（依檔名順序套用，後面的蓋前面的）：

```json
{ "version": 1, "by": "誰校的", "blocks": [
  { "page": "L548", "id": 3, "was": "ref 目前的 text 或 null", "text": "校後的字或 null（null＝不計分）",
    "changed": true, "dir": "v", "where": "boxed", "sure": true, "why": "說明" } ] }
```

- `was` 要等於 `ref\` 原本的 text，**或**等於前面的修正檔已經套上的 text；都不是 → 那一條整條不套，列在「跳過」（結束碼 1）。
- `changed:true` 才換 `text`；`dir` 有給且原本沒有就補上（原本有且不同 → 不改、印注意）；`where`（`boxed`／`free`）有給而原 `note` 開頭不是 `boxed`／`free` → 在 `note` 前面加上。套過的塊另帶 `reffix`（`file`、`by`、`sure`、`why`）。
- `p33-root\`：`pages.json` 複製、`ref\` 修正後副本、`pages`／`runs`／`out`／`raw` 是目錄連結（`mklink /J`）指回 ROOT；`_reffix.json` 記套了哪些、跳過哪些；`.p33-derived-root` 是標記檔。
  之後算分用 `--set <樣本根>\p33-root`，run 與 out 仍落在 ROOT。
- 重建安全：只刪自己建的連結本身（`os.rmdir`，不跟進連結）、`ref\` 副本的檔、`pages.json`、`_reffix.json`；沒有標記檔、該是連結的地方是一般資料夾、`ref\` 裡有子資料夾或連結 → 報錯停下、不刪。
- 沒有任何修正檔也能建（ref 原樣）；`--no-fixes` 明確不讀修正檔；`--fixes` 可給樣本根底下的子資料夾（`p33-reffix\applied`）。
- `--ref-dir <名稱>`：從 `<樣本根>\<名稱>\` 讀參考答案（預設 `ref`；只能是樣本根底下一層的資料夾）。`_reffix.json` 記 `refDir`。
- `--only-sure`：`sure` 是 `false` 的整條不套（記在 `_reffix.json` 的 `excluded`，不算跳過、不影響結束碼；`_reffix.json` 帶 `onlySure:true`）。
  後面的修正檔若有一條的 `was` 等於被排除那條的 `text`，它會因 `was` 對不上而列在「跳過」。

## analyze.js：讀字分項分析

```
node yakuru\tools\manga-ocr-models\analyze.js --set <樣本根> --runs a,b,c [--only new] [--out p33-xxx]
```

- 每個 run、每頁用 `score.js` 的 `scoreOcr`（和 `cli.js score --step ocr` 同規則：run 沒有那頁或結果檔壞了＝全漏、框沒 `text` 當空字串）。
- 每個計分群組（不計群組不算）依群內參考塊歸類；群內不一致標 `mixed`：
  - `font`：`hand`（全部 `kind:"hand"`）／`typeset`／`mixed`
  - `where`：`note` 開頭 `boxed`／`free`；沒標＝`(未標)`（舊 10 頁）
  - `dir`：參考塊的 `dir`，沒有＝`v`
  - `kind`、`set`、`genre`
  - `len`：群組的參考字數（正規化後）`01-03`／`04-10`／`11+`
- 表：全體與排版字（`font=typeset`，主要判準）、各分類的群組數、參考塊數、參考字數、編輯距離、CER、漏塊、全對率；兩兩 run 的 CER 差（B − A，百分點）與是否 ≤ 2（差不多），排版字與全體各一張。
- 計分範圍核對：各 run 每頁計分的參考塊 id 集合和第一個 run 不同時列出（表照出）。
- `--out` 寫 `<樣本根>\out\<名稱>\analyze.json`（彙總）與 `diffs.json`（每個 run 編輯距離 > 0 的群組：頁、參考塊 id、參考字、讀到的字、距離、分類；`allWrong`＝所有 run 都讀錯的參考塊，參考答案可能錯的候選），
  以及 `groups.json`（每個 run 所有計分群組，含距離 0 的；`detIds` 照群內閱讀順序；`mix.py` 讀它）。
- 結束碼：0；1 有缺頁、結果檔壞、計分範圍不一致（輸出照寫）；2 參數錯。

## manga-ocr（run_mangaocr.py）

- 模型：[kha-white/manga-ocr-base](https://huggingface.co/kha-white/manga-ocr-base)（Apache-2.0），revision `aa6573bd10b0d446cbf622e29c3e084914df9741`。VisionEncoderDecoder（ViT 編碼＋BERT 日文字元解碼），fp32。
- 不匯入 manga-ocr 套件，照它 0.1.16 版 `manga_ocr/ocr.py` 用 transformers 直接載。前處理：裁圖 → 灰階（`L`）→ 轉回 RGB → ViT 影像處理器（224×224 雙線性、÷255、mean/std 0.5）；
  推論：`generate(max_length=300)`（貪婪）；後處理：`decode(skip_special_tokens=True)` → 去掉所有空白 → `…` 換成 `...` → 連續 2 個以上的 `・`／`.` 換成同樣個數的 `.` → `jaconv.h2z(ascii=True, digit=True)`。
  `raw`＝decode 後、後處理前（BERT 日文 tokenizer 的 decode 在字之間有空白）。
- `conf`：生成的每個記號（到結束記號為止、含它）的機率幾何平均＝exp(平均對數機率)。`generate` 照舊（讀出的字不變：56 頁 438 塊和加 conf 前逐塊相同），
  另把生成的序列整條餵回 decoder 做一次前向（teacher forcing）取 logits 算機率；成批和逐塊算出的 conf 相同。
  不用 `generate(output_logits=True)`：transformers 5.27 的 VisionEncoderDecoder 成批生成時，第 2 列起回傳的 logits 不是該列的（實測和第 1 列的序列對得上），算出來幾乎都是 0。
- 振假名：模型本身就不讀（訓練資料不含），`text` 直接用後處理結果。
- 一個框吃整塊多行裁圖（模型設計如此）；`read_batch` 一頁的框一次送（224×224 一樣大，直接疊批），`--batch 1` 逐塊。
- `--processor pil`（預設）：transformers 5 的 `ViTImageProcessorPil`（＝4.x 的 `ViTImageProcessor`，PIL 縮放）；`tv`：transformers 5 的 `ViTImageProcessor`（torchvision 縮放，manga_ocr 0.1.16 在 transformers 5 下實際走的路）。

### 環境重建

```
set PYB=C:\Users\micke\AppData\Local\Microsoft\WindowsApps\python3.13.exe
%PYB% -m venv C:\Work\SideProject\yakuru-image-samples\manga-local-venv-ocr
set PY=C:\Work\SideProject\yakuru-image-samples\manga-local-venv-ocr\Scripts\python.exe
%PY% -m pip install torch --index-url https://download.pytorch.org/whl/cu128
%PY% -m pip install transformers pillow numpy huggingface_hub psutil jaconv opencv-python-headless fugashi unidic-lite
```

實際版本：Python 3.13.14、torch 2.11.0+cu128、transformers 5.27.1、tokenizers 0.23.3、safetensors 0.8.0、huggingface_hub 2.7.0、
pillow 13.0.0、numpy 2.5.5、jaconv 0.5.0、fugashi 1.5.2、unidic-lite 1.0.8、psutil 7.2.2、opencv-python-headless 5.1.0.95。
（tokenizer 是 `BertJapaneseTokenizer`、`word_tokenizer_type: mecab`，建構時要 fugashi＋unidic-lite；decode 用不到 MeCab。）

下載模型（只有這一步連網），再把 `pytorch_model.bin` 用 `weights_only=True` 轉成 safetensors（腳本一律 `use_safetensors=True` 載入）：

```
set MD=C:\Work\SideProject\yakuru-image-samples\manga-local-models\p33-manga-ocr
%PY% -I -c "from huggingface_hub import snapshot_download as s; s(repo_id='kha-white/manga-ocr-base', revision='aa6573bd10b0d446cbf622e29c3e084914df9741', local_dir=r'%MD%')"
%PY% -I -c "import torch; from safetensors.torch import save_file; sd=torch.load(r'%MD%\pytorch_model.bin', map_location='cpu', weights_only=True); save_file({k: v.contiguous().clone() for k, v in sd.items()}, r'%MD%\model.safetensors', metadata={'format': 'pt'})"
```

| 檔 | 大小 |
|---|---|
| `pytorch_model.bin`（原檔，sha256 `c63e0bb5b3ff798c5991de18a8e0956c7ee6d1563aca6729029815eda6f5c2eb`） | 444,135,475 B |
| `model.safetensors`（轉出；共用權重各存一份所以稍大） | 462,959,048 B |

### 用法

```
%PY% -I -B run_mangaocr.py --set <樣本根> --in-run p33-in-ref --run p33-mangaocr-ref --device cuda [--processor pil|tv] [共用參數]
node yakuru\tools\manga-compare\cli.js score --set <樣本根> --runs p33-mangaocr-ref,p33-mangaocr-raw --step ocr
node yakuru\tools\manga-ocr-models\analyze.js --set <樣本根> --runs p33-mangaocr-ref,p33-mangaocr-raw --out p33-mangaocr
```

### 已知狀況（56 頁，`p33-root`＝套兩份參考原文修正後；CER／漏塊／全對率）

四個模型同一批輸入的最終數字見 `out\p33-summary\summary.md`（表 1–5）。下表是 manga-ocr 自己另外試過的輸入與留白，用和 summary.js 相同的算法、同一份參考重算
（`ref`、`ref-pad4`、`raw` 的排版字＝summary.md 表 3）。manga-ocr 沒有針對這批樣本調過做法（直接用原本的前後處理）。

| run（輸入） | 全體 | 排版字 | 手寫 | boxed | free | v | h | new | old10 |
|---|---|---|---|---|---|---|---|---|---|
| `p33-mangaocr-ref`（參考框） | 3.5%/0/81% | 3.1%/0/83% | 24.3%/0 | 2.0% | 14.1% | 2.3% | 44.4% | 3.7% | 2.4% |
| `p33-mangaocr-ref-pad4` | 3.1%/0/85% | 2.4%/0/87% | 36.4%/0 | 1.4% | 14.7% | 2.0% | 39.2% | 3.3% | 1.0% |
| `p33-mangaocr-ref-pad8` | 2.8%/0/85% | 2.3%/0/87% | 28.0%/0 | 1.3% | 13.5% | 1.7% | 38.6% | 3.1% | 0.5% |
| `p33-mangaocr-raw`（ogkalu-t04） | 4.2%/15/82% | 3.1%/6/86% | 57.0%/9 | 1.6% | 22.4% | 2.6% | 58.2% | 4.5% | 1.6% |
| `p33-mangaocr-merge` | 4.1%/15/82% | 3.0%/6/86% | 57.0%/9 | 1.5% | 22.4% | 2.5% | 58.2% | 4.4% | 1.6% |
| `p33-mangaocr-ctd`（ctd） | 4.5%/14/80% | 3.5%/8/82% | 53.3%/6 | 1.9% | 22.5% | 2.8% | 58.8% | 4.8% | 2.4% |

- 參考框貼字很緊，四周留白排版字 CER 變好：+4 px −0.73 pp（summary.md 表 5「留白（ref）」）、+8 px −0.82 pp（模型訓練用的裁圖有留白）；
  找字框本來就鬆，收緊反而略差（表 5「收緊」`t04tight` − `raw` +0.25 pp）、合併略好（`merge` − `raw` −0.10 pp），都在 2 pp 內。
- 橫書（h，多是框外的說明字、標題）與框外字（free）明顯差（表 1：h 58.8%、free 17.9%）；手寫塊找字常漏（`raw` 15 塊漏 9）。
- `--batch 0` 和 `--batch 1`、cuda 和 cpu、`--processor pil` 和 `tv`：56 頁讀出的字逐塊完全相同。成批比逐塊快約 4 倍（每塊中位數 54 vs 203 ms，顯示卡同時被別人用時量的）。
- 偶爾會「多讀」或幻覺：例如整條頁首宣傳帶讀成無關的句子、一行字後面多接幾個字；`allWrong`（所有 run 都讀錯）在初期（參考原文修正前）有 62 塊，含參考答案可能錯的候選。

## mit48px（run_mit48px.py，放在 repo 外）

- 模型：[manga-image-translator](https://github.com/zyddnys/manga-image-translator) 的 48px OCR（`ocr_ar_48px.ckpt`，ViT 編碼＋自回歸解碼，字典 `alphabet-all-v7.txt`），
  clone commit `d7ede06e605a52a8918929c13ae8b24a719ec3ba`。**GPL-3.0**，只當比對組：模型類別只在執行時從 repo 外的 clone 匯入
  （`manga_translator/ocr/model_48px.py`；套件其餘部分用空模組頂替、不執行），權重 `torch.load(weights_only=True)`。
- **腳本為什麼不在 repo**：呼叫模型的膠水碼（`ocr_line_images`：依寬度排序、16 行一批、補黑到最寬＋7、beam 5、解碼）是照
  `model_48px.py` 的呼叫方式重寫的，和 GPL 原始碼幾乎逐行對應（只改變數名），不符合「repo 不含 GPL 程式碼」。所以整支
  `run_mit48px.py` 連同 clone、權重放在 repo 外：`C:\Work\SideProject\yakuru-image-samples\manga-local-models\p33-mit48px\run_mit48px.py`，不進 git。
  它要 import 這個資料夾的 `ocrkit.py`：用 `--kit <這個資料夾>` 指定，沒給讀環境變數 `P33_OCRKIT`，都沒有就報錯（結束碼 2）。
  （ctd-lines 子指令借用的 `run_ctd.py` 也從 `<--kit>\..\manga-detect-models\` 找。）
- 模型是「一行」的辨識器，所以先把塊切成行：預設 `--split single`＝投影切欄（連通元件排除振假名後投影、`--fg auto` 漸層底改自適應門檻、
  `--wide-split` 太寬的欄在墨量低谷切開），只切出一欄時改送整塊裁圖；`--dedupe` 重疊的欄讀出很像的字時丟一行；方向 `--dir auto`（長寬比＋投影）。
  行圖照原本的餵法：轉成高 48 px、直排逆時針轉 90 度、同塊的行一批（最多 16 行、補黑到最寬＋7）、beam 5、最長 255。
- 振假名：切欄時窄、緊貼主欄右邊（橫排在上面）的欄當振假名不讀（`--ruby drop`）。
- `--prob 0`（預設，不丟行；原本 0.2 會丟掉長行）。
- 每塊另帶 `lines`（框是裁圖座標、`text`、`prob`＝整行機率＝記號機率乘積、`ntok`＝記號數含結束記號、`ruby`、`dup`）、`modelDir`、
  `conf`＝算進 text 的行所有輸出記號機率的幾何平均＝exp(Σ log 行機率 ÷ Σ 行記號數)（各行依記號數加權）；沒有算進的行＝null。
- 子指令 `rethr`（不跑模型、換機率門檻，讀來源 run 每塊的 `lines`）、`ctd-lines`（comic-text-detector 的行，給 `--split ctd`）照舊；
  舊的獨立入口 `run`（讀 `ref\` 的框）拿掉，原本的 `--pad`（欄四周留白，主欄寬的倍數）改名 `--line-pad`（和骨架的 `--pad` 撞名）。
- 接骨架驗證：`p33-in-ref` 經骨架的輸出和接之前的 `p33-mit48px-ref-smoke` 56 頁 438 塊 `text` 逐塊相同。
- **成績是「模型＋自寫的切欄、去振假名規則」整體的**，不是模型單獨的：切欄、振假名判斷錯時，模型讀得再準也會讀進振假名或漏掉正文
  （複核時數到：去振假名時約 16 塊把正文也刪掉；RapidOCR 同一類約 27 塊）。切欄、振假名規則是在新 46 頁（`--only new`）的參考框上調的。
- `run.json` 的 `loadMs` 含匯入 clone 模組（`model_48px.py`）的時間（匯入另記在 `_info.json` 的 `importCloneMs`；`importMs` 只含 torch、cv2、numpy）。

用法（`p33-mit48px-best` 就是這個指令、其餘參數用預設）：

```
set PY=C:\Work\SideProject\yakuru-image-samples\manga-local-venv-ocr-mit\Scripts\python.exe
set MIT=C:\Work\SideProject\yakuru-image-samples\manga-local-models\p33-mit48px
set P33_OCRKIT=<repo>\yakuru\tools\manga-ocr-models
%PY% -I -B %MIT%\run_mit48px.py --set C:\Work\SideProject\yakuru-image-samples\manga-local --in-run p32-free-best --run p33-mit48px-best --device cuda
%PY% -I -B %MIT%\run_mit48px.py --kit <repo>\yakuru\tools\manga-ocr-models --set <ROOT> --in-run p33-in-ref --run p33-mit48px-ref --device cuda [--pad 4] [--split …]
%PY% -I -B %MIT%\run_mit48px.py --kit <repo>\yakuru\tools\manga-ocr-models --help
```

環境重建（Python 3.13；venv、clone、權重、腳本都在 repo 外）：

```
set PYB=C:\Users\micke\AppData\Local\Microsoft\WindowsApps\python3.13.exe
%PYB% -m venv C:\Work\SideProject\yakuru-image-samples\manga-local-venv-ocr-mit
%PY% -m pip install torch --index-url https://download.pytorch.org/whl/cu128
%PY% -m pip install numpy opencv-python-headless pillow einops
git clone https://github.com/zyddnys/manga-image-translator %MIT%\repo
git -C %MIT%\repo checkout d7ede06e605a52a8918929c13ae8b24a719ec3ba
curl -L -o %MIT%\ocr_ar_48px.ckpt https://github.com/zyddnys/manga-image-translator/releases/download/beta-0.3/ocr_ar_48px.ckpt
curl -L -o %MIT%\alphabet-all-v7.txt https://github.com/zyddnys/manga-image-translator/releases/download/beta-0.3/alphabet-all-v7.txt
```

實際版本：Python 3.13.14、torch 2.11.0+cu128、numpy 2.5.5、opencv-python-headless 5.1.0.95、pillow 13.0.0、einops 0.8.2。

| 檔（放 `%MIT%`） | 大小 | sha256 |
|---|---|---|
| `ocr_ar_48px.ckpt` | 204,290,192 B | `29daa46d080818bb4ab239a518a88338cbccff8f901bef8c9db191a7cb97671d` |
| `alphabet-all-v7.txt` | 186,651 B | `f5722368146aa0fbcc9f4726866e4efc3203318ebb66c811d8cbbe915576538a` |

（網址與雜湊和 clone 的 `model_48px.py` 裡 `_MODEL_MAPPING` 相同；實跑的雜湊記在 `runs\p33-mit48px-best\_info.json`。`--repo`、`--models` 可另指 clone 與權重位置。）
`run_mit48px.py` 本身不進 git、只有上面那一份：遺失時照這一節與它的檔頭說明（各參數、子指令 `rethr`／`ctd-lines`）重寫。

## RapidOCR（run_rapidocr.py）

- RapidOCR 3.10.1（Apache-2.0）＋ PP-OCRv6 medium 日文辨識模型（ONNX，onnxruntime 1.32.0）。模型檔、雜湊、下載網址在 `run_rapidocr.py` 檔尾的 `ENV_NOTES`。
- 辨識模型是「橫排一行」的，預設做法 b：自己切欄（連通塊分配、振假名丟掉）、每欄逆時針轉 90 度、只跑辨識；橫排的塊切列後直接辨識；
  整行只有一排小點時直接給「…」不送辨識。其他做法（a 完整流程、c 切字排成橫行、bc 取信心高的）用 `--method` 換。
- 每塊帶 `lines`（框是裁圖座標、`text`、`score`）、`modelDir`、`furiBlobs`、`conf`＝各行辨識分數（CTC 每字最大機率的平均）依該行字數加權平均（沒有字＝null）。
- 和骨架撞名的參數改名：c 的行圖留白 `--pad` → `--c-pad`、辨識 batch `--batch` → `--rec-batch`；`--device dml` 不再支援（骨架只收 cuda／cpu）。
- 接骨架驗證：`p33-in-ref` 經骨架的輸出和接之前的 `p33-rapidocr-ref-smoke` 56 頁 438 塊 `text` 逐塊相同。
- **成績是「模型＋自寫的切欄、去振假名規則」整體的**（和 mit48px 一樣）：複核時數到去振假名時約 27 塊把正文也刪掉。
  切欄、振假名規則與做法（a／b／c／bc）是在新 46 頁（`--only new`）的參考框上選的。

```
set PY=C:\Work\SideProject\yakuru-image-samples\manga-local-venv-ocr-rapid\Scripts\python.exe
%PY% -I -B run_rapidocr.py --set <ROOT> --in-run p33-in-tight --run p33-rapidocr-tight --device cpu [--pad 4] [--method b --rec v6-medium]
```

環境重建見 `run_rapidocr.py` 的 `ENV_NOTES`（`pip install rapidocr==3.10.1 onnxruntime==1.32.0 psutil`；NVIDIA 另建 `-gpu` venv 裝 `onnxruntime-gpu[cuda,cudnn]==1.32.0`）。

## 統一比較（56 頁、`p33-root`＝套兩份參考原文修正）

四個模型吃同一批輸入框（manga-ocr／mit48px／PaddleOCR-VL cuda、RapidOCR cpu；各自的選定做法，PaddleOCR-VL 吃找字框用 `--pad 0`）。run 名 `p33-<模型>-<輸入>`。
**數字一律看 `out\p33-summary\summary.md`**（`summary.js` 從結果檔重算）：表 1 `best`、表 2 `ref` 的各分類，表 3 各輸入的排版字 CER，表 4 兩兩差，
表 5 效果（找字損失、收緊、補漏、留白、合併），表 6 套疊去重，表 7 參考原文修正的影響。各輸入內四個模型計分範圍一致（summary.md 各表下有核對）。
`out\p33-ocr-<輸入>`（cli.js score）、`out\p33-an-<輸入>`（analyze.js）是只套第一份修正時的算分輸出，數字以 summary.md 為準。

| 輸入（run 後綴） | 框 |
|---|---|
| `best`（**主要結論**） | `p32-free-best`：找字定案（ogkalu 整頁＋切四塊補框外小字＋P3-2 收緊） |
| `best-pad4` | 同上，裁圖四周 +4 px |
| `t04tight` | `ogkalu-t04-tight`：整頁＋P3-2 收緊（不補框外字） |
| `raw` | `ogkalu-t04` 原樣 |
| `tight`／`tight-pad4`／`mergetight` | `make_inputs.py` 的收緊（對照兩種收緊法）／+4 px／先合併再收緊 |
| `ref`／`ref-pad4` | 參考框（讀字本身的準度）／+4 px |

結論（排版字 CER，主要判準；數字出處都是 summary.md）：

- **PaddleOCR-VL 和 manga-ocr 最準、彼此差不多**（差 ≤ 2 pp）：`best` 2.6% vs 3.2%（PaddleOCR-VL 低 0.59 pp）、`ref` 2.2% vs 3.1%（低 0.90 pp）（表 4）；
  其他輸入互有高低、都在 2 pp 內（表 3）。兩個都明顯比 mit48px、RapidOCR 準：`best` 上差 3.7–4.6 pp（表 4）。
- `ref` 上 manga-ocr 對 RapidOCR 是 +2.04 pp（判「否」），但落在 2 pp 門檻邊上：不套修正或只套確定的修正時是 +1.84（判「是」），差別來自兩條 `sure:false` 的參考原文修正（表 7）。
  這一格不能當「明顯差」的根據。
- **調過做法的只有三個**：mit48px、RapidOCR、PaddleOCR-VL 的做法（切欄、振假名、留白、提示詞…）都是在新 46 頁（`--only new`）的參考框上調的；manga-ocr 沒調。
  沒調過的舊 10 頁（表 1 的 old10 列，全體）上 manga-ocr 最好：manga-ocr／PaddleOCR-VL／mit48px／RapidOCR＝2.3%／4.0%／10.4%／8.8%（只有 577 字，樣本小）。
- mit48px、RapidOCR 的數字是「模型＋自寫的切欄、去振假名規則」整體的成績（見各自小節）。它們吃找字框掉很多（表 5「找字造成的損失」`best` − `ref`
  +2.20／+2.06 pp；manga-ocr +0.12、PaddleOCR-VL +0.43）：切欄／振假名規則是在參考框上調的，找字框把振假名、旁邊的字、網點底一起框進來，
  常讀進振假名（「どうほういちょ同胞の…」）、方向判錯讀成亂序、網點被當成字。
- 留白 +4 px（表 5「留白」）：mit48px、RapidOCR 都變差（+0.90～+2.12 pp）；manga-ocr 變好（`best` −0.31、`ref` −0.73）；PaddleOCR-VL 在找字框上變差（+0.35）、參考框上小幅變好（−0.16）。
- 兩種收緊法（表 3 的 `tight` 對 `t04tight`）：manga-ocr 差不多（3.2% vs 3.4%），mit48px、RapidOCR 用 `make_inputs.py` 的收緊都差約 2.5 pp（9.6% vs 7.0%、9.7% vs 7.2%）。
- 切四塊補框外字（表 5「切四塊補漏」`best` − `t04tight`）：漏塊 15 → 3（`best` 的漏塊見表 1），manga-ocr 排版字 −0.14、全體 −0.69 pp。
- 混用：見下面「混用的結論」。
- 非字框（只套第一份參考原文修正時算的）：`best` 有 19 個框沒對到任何參考塊、73 個主要落在不用翻的字上；manga-ocr 一律讀得出字（沒有空字串），
  conf < 0.5 可擋下 12/19、20/73，但誤擋 14/445 個該翻的框（其中 6 個本來讀對）。

## mix.py：混用（逐塊挑一個 run 的字）

純後處理、只用標準庫。主 run 和副 run 必須吃**同一個輸入框 run**（群組結構只看框，所以各 run 相同；工具會檢查）。

```
node analyze.js --set <p33-root> --runs <主>,<副1>[,<副2>] --out <分析名>          ← 先產 groups.json
%PY% -I -B mix.py rules  --set <p33-root> --groups <分析名> --main <主> --sub <副1>[,<副2>] --out <名>   ← 試規則，寫 out\<名>\mix-rules.json
%PY% -I -B mix.py make   --set <p33-root> --main <主> --sub <副> --rule "d:tm=0.7:ts=0" --run p33-mix-<名>
%PY% -I -B mix.py oracle --set <p33-root> --groups <分析名> --runs <主>,<副1>,<副2> --run p33-mix-oracle-<名>
%PY% -I -B mix.py dedupe --set <p33-root> --src p33-<模型>-best --mode in|out|rule [--inside 0.7] --run p33-<模型>-best-dd<名>
```

- 規則（`--rule` 逗號接多條＝任一條成立就換成副 run 的字）：`a` 副 run 自判方向是橫書、`asp:r=R` 框寬÷高 ≥ R、`b` 輸入框 `kind` 是 `text_free`、
  `e` 主 run 空字串而副 run 不是、`c:k=K` 主 run 字數 > K×（框面積÷字級²，字級取副 run 的行粗中位數）、`l:k=K` 主 run 字數 > K×副 run 字數＋2、
  `d:tm=T:ts=S` 主 run 的 conf < T 且副 run 的 conf ≥ S、`ad` 借 `--dir-run` 那個 run 判的方向是橫書、`x` 主 run 生成到上限（`hitLimit`）、
  `g` 主 run 的字含日文以外的字元（藏文、諺文…）、`w:n=N` 主 run 有連續 N 個拉丁字母、`cf:m=M` 兩個 run 的字不同且副 run 的 conf ≥ 主 run ＋ M、
  `cq:m=M` 同上但 conf 先換成「在自己 run 全部塊裡的分位數」（兩個模型的 conf 尺度不同）。定義寫在 `mix.py` 檔頭。
- `rules`：有門檻的規則在「可計分頁依 id 排序、奇偶分兩半」上，一半定門檻（排版字 CER 最低）、另一半報數字，再對調，兩半合計＝「交叉」數字；
  另列「全體定」（全部頁上挑門檻再在同一批報，偏樂觀，只參考）。「好/壞/同」＝改到字（正規化後不同）的群組和單用主 run 比編輯距離變小／變大／不變；
  「前半／後半 pp」＝該半的排版字 CER 和單用主 run 的差（交叉列用另一半定的門檻），兩半都 < 0 才算穩定。
  `--rule-sets "asp;b;d;x+g"` 換要試的規則組；`--oracle-sets "a+b;a+b+c+d"` 指定上限要算的組合（可含 `--sub` 以外的 run）。
- `oracle`：每個計分群組挑和參考最接近的 run（看參考答案），只當上限。
- 編輯距離在 Python 重算（照 score.js 的正規化與 Levenshtein），載入時逐群組和 `groups.json` 核對，不同就停下；正式數字以 `analyze.js` 對 `make` 寫出的 run 為準。
- `dedupe`：見下面「找字框互相套疊」。

### 混用的結論（`best`，52 個可計分頁，排版字 CER；`out\p33-mix-vl-*`、前一輪 `out\p33-mix-best`）

**不混用。** 判準：兩半都變好、而且排版字比「單用比較好的那個模型」降超過約 0.5 pp 才算有感；代價是兩個模型都要裝、都要跑（下載量與時間加倍）。

**注意：這一小節的數字（表與下面各點）是參考原文只套第一份修正（`proof1.json`）時算的**，只用來比規則；套兩份修正後沒重跑 `mix.py rules`
（要確認結論沒變，照「summary.js」一節最後的指令重跑）。單用的最終數字（套兩份修正後，summary.md 表 1）：PaddleOCR-VL 2.6%、manga-ocr 3.2%、mit48px 6.9%、RapidOCR 7.2%。

| 組合 | 上限（每群挑最接近參考的，看參考答案） | 不看參考的最好規則（交叉） |
|---|---|---|
| 單用（只套第一份修正時）：manga-ocr 3.44%、PaddleOCR-VL 3.03%、mit48px 6.98%、RapidOCR 7.24% | | |
| 主 manga-ocr＋副 mit48px／RapidOCR（前一輪） | −1.6 pp（三個一起） | `d`（manga-ocr conf 低換 mit48px）−0.76 pp → 2.7%，但 mit48px 是 GPL；RapidOCR 當副沒有穩定變好的規則 |
| 主 manga-ocr＋副 PaddleOCR-VL | 2.01% | `asp`（框寬÷高 ≥ 2–3 的橫書框換 PaddleOCR-VL）2.89%，兩半 −1.28／−0.03；只比單用 PaddleOCR-VL 低 0.14 pp |
| 主 PaddleOCR-VL＋副 manga-ocr | 2.01% | `cq+x+g` 與 `d+x+g` 2.64%（−0.39 pp，兩半 −0.24／−0.50、−0.19／−0.53，穩定但 < 0.5） |
| 四個全上／可出貨的三個（不含 mit48px） | 1.47%／1.84% | — |

- 主 PaddleOCR-VL 時各規則（和單用 PaddleOCR-VL 比）：橫書換 manga-ocr（`asp` 交叉 +0.51、`ad` 借 RapidOCR 的方向 +0.43）、框外字換（`b` +0.49）都變差——
  PaddleOCR-VL 在橫書與框外字本來就比 manga-ocr 好；`d`（conf 低換）交叉 +0.41（兩半定出的門檻差很多，不穩）；
  `x`（生成到上限）只碰到 1 個計分群組（−0.14），`g`（亂碼）在計分群組 0 塊（亂碼都出在不計分的框：不用翻的字、沒對到參考塊的框），`w`（英文句子）−0.04；
  `cf`（字不同取 conf 高的）−0.16、換成分位數的 `cq` −0.25，再加 `x+g` 後 −0.39（全體 −0.59）。
- 反方向（主 manga-ocr）：`d`、`cf`、`cq`、`b` 全體定時看起來 −0.5～−0.8，但交叉後只剩一半有效、另一半變差（+0.10～+0.13）。
- 參考框（`ref`）上：主 PaddleOCR-VL＋`cq:m=0`（取分位數高的）−0.51 pp（1.78%，兩半都好、兩半定出同一個門檻）——讀字本身互補，
  但吃找字框（`best`）時同一類規則交叉只剩 −0.25（固定 `cq:m=0` −0.10）。先做套疊去重（下節）再混用也一樣：單用 PaddleOCR-VL 2.19%，最好的規則交叉 −0.39。
- 換掉的塊看過裁圖：manga-ocr 換進來變好的多是手寫、白字黑底、粗體描邊的大字（「屈辱」PaddleOCR-VL 讀成「田姊」、「つづく」讀成「くひひ」）；
  變壞的多是標點（`!!?` 讀成 `！？`、長音「ーー」少一個）。
- `cq` 的分位數要拿全部塊的 conf 分布換算；真要上產品得先用一批樣本定一張固定的換算表。
- summary.md 表 1 的混用 run `p33-mix-best-vl-cq`（主 PaddleOCR-VL、副 manga-ocr、`cq:m=0.1,x,g`）門檻是在全部頁上挑的，數字（表 1：排版字 2.4%）偏樂觀；只給對照，不建議出貨。

## 找字框互相套疊（mix.py dedupe）

`p32-free-best`（找字定案）有幾對框一個包著另一個，兩個框都讀、接起來字就重複或多出片段（「天皇の妃天皇の妃上膈…」）。
讀字是逐框獨立的，從讀字 run 拿掉某些框＝沒框到它重跑，不用重跑模型。

- 套疊＝小框面積 ≥ `--inside`（預設 0.7）落在大框裡。0.7 有 10 對（5 頁；`cw-heian-p09` 就佔 4 對）、0.5 多 1 對（`cw-cheat-p00` 頁首「新連載!!」帶）。
  全部同 kind（9 對 `text_free`、1 對 `text_bubble`），面積比 0.02–0.50，分數高低兩邊都有——kind、面積比、分數都分不出該拿掉哪個。
- `in` 拿掉所有當過小框的、`out` 拿掉所有當過大框的、`rule`＝**大框裡最外層的小框（不在另一個小框裡的）有 ≥ 2 個 → 大框是把幾塊併在一起，拿掉大框；
  只有 1 個 → 小框只框到一部分，拿掉它**。對照參考答案與裁圖：`cw-heian-p09` 兩個大框各把兩段說明字併成一框（該拿掉大框）；
  `cw-keroro-p08`（小框只框到「～!!!」那一欄）、`sjp-C-title`、`cw-cheat-p00` 該拿掉小框。規則在有參考塊的 9 對對 8 對（0.5：10 對對 9 對），
  落在計分群組的全對；錯的 1 對是 `cw-deaimon-p04` 大框把兩塊不用翻的字併在一起、裡面只框到一塊（規則留大框）。用「拿掉分數低的」會錯 3 對。
- 數字（排版字 pp，和 `best` 比；套兩份參考原文修正後，summary.md 表 6）：規則 0.7／0.5——manga-ocr −0.45／−0.53、PaddleOCR-VL −0.82／−0.92
  （2.6% → 1.8%／1.7%；參考框是 2.2%，表 2）、mit48px −0.47／−0.53、RapidOCR −0.63／−0.69；漏塊不變（3）。
  拿掉大框在 0.5 時會把「新連載」整條帶拿掉，PaddleOCR-VL 只剩 −0.39。
- 給 P3-5：把這條規則接在找字之後、讀字之前（門檻 0.5）。樣本只有 11 對、4 對在同一頁，規則是在很少的例子上歸納的；
  大框只包一個小框、但小框其實是完整的一塊、大框多框到旁邊不用翻的字（`cw-deaimon-p04` 那種）時會留錯框。

## summary.js：最終數字表

```
node yakuru\tools\manga-ocr-models\summary.js --set <ROOT>\p33-root --out p33-summary [--mix p33-mix-best-vl-cq] [--orig <ROOT>] [--sure <ROOT>\p33-root-sure]
```

對固定的一組讀字 run 用 `analyze.js` 的算法重算（和 `cli.js score --step ocr` 的全體 CER 對得上），寫 `out\<名>\summary.md`（表，可直接貼報告）與 `summary.json`：
表 1 輸入 `best`（四個模型＋混用 run）、表 2 輸入 `ref`（＋同規則的 `p33-mix-ref-*`）——各分類的 CER（編輯距離／參考字數）與群組數、漏塊、全對率；
表 3 各輸入的排版字 CER（PaddleOCR-VL 沒跑的 pad 0 輸入留空、註腳列它的 pad4 數字）；表 4 兩兩差；表 5 效果（找字損失、收緊、補漏、留白、合併）；
表 6 套疊去重（有 `-dd*` run 才算；每一對的參考塊、看參考該拿掉哪個、規則對不對、相關群組的編輯距離）；
表 7 參考原文修正的影響：四個模型在 `best`、`ref` 的排版字 CER，在「原始 `ref\`（不套修正）／只套確定的（`p33-root-sure`）／全套（`--set`）」三種參考下並列，
以及四個模型兩兩「≤ 2 差不多」的判定在三種之下有沒有不同；判定不同的那一對在表 4 那格加註「在門檻邊上，見表 7」。
原始樣本根預設是 `<base>\p33-root-orig`（寫回前的參考答案；沒有這個資料夾就用 `<base>` 本身，寫回之前的做法），`<base>`＝`--set` 的 `_reffix.json` 的 `root`（`--orig` 可另指）；
只套確定的預設 `<base>\p33-root-sure`（`--sure`；不存在就只比兩欄、印注意）。修正寫回後三欄是：寫回前原樣／寫回前＋只套確定的／現在的 `ref\`（全套）。
「全套」欄的框和前兩欄不同的塊（寫回時修大的 6 個框）列在表 7 的說明裡；寫回時量過，這 6 個框沒有改變任何群組，表 7 的數字和寫回前相同。
run 不存在的格留空；同一張表各 run 的計分範圍不一致時列在表下、結束碼 1。

修正寫回 `ref\` 之後：`node summary.js --set ROOT\p33-root --out p33-summary`（不用給 `--orig`／`--sure`，預設就找到 `p33-root-orig`、`p33-root-sure`）。
這兩個樣本根要重建時用「reffix.py」一節的第二、三行（來源都是 `ref-before-p33-fix\`）。
之後有新的參考原文修正檔（`p33-reffix\*.json`）：`reffix.py build` 重建 `p33-root` → 跑 `summary.js`（表 7 的「全套」欄會含新的修正）。讀字 run、混用 run、去重 run 都不看參考答案，不用重產；
要確認混用門檻與結論沒變，再跑一次 `analyze.js --out p33-an-mixvl-best`／`-ref` 與 `mix.py rules`（指令見上，`--rule-sets` 照 `out\p33-mix-vl-*\mix-rules.json` 的規則名）。

## PaddleOCR-VL（run_paddlevl.py）

- 模型：[PaddlePaddle/PaddleOCR-VL-1.5](https://huggingface.co/PaddlePaddle/PaddleOCR-VL-1.5)（0.9B，Apache-2.0），revision `c58f4eb0888f3eef2be7a5e9b093476b27f4af51`；
  `--variant 1.6` 換 [PaddleOCR-VL-1.6](https://huggingface.co/PaddlePaddle/PaddleOCR-VL-1.6)（revision `806a2faf97cd343d5b5072a34f38bcb8dc3fe2be`，架構相同）。
  用 transformers 5 原生類別（`AutoModelForImageTextToText`＋`AutoProcessor`，model_type `paddleocr_vl`），**不用 `trust_remote_code`**、只讀本機檔、權重 safetensors。
  只做元素級辨識（一張裁圖＋提示詞 → 文字），不跑版面分析。
- 選定設定（預設值）：1.5、提示詞 `OCR:`、貪婪（`do_sample=False`、`num_beams=1`）、`max_new_tokens` 128、短邊 < 96 px 時 LANCZOS 等比放大到 96（`--min-side`）、
  四周加 8 px 白邊（`--white-pad`）、振假名規則開、整頁一批（骨架 `--batch 0`）。
  理由：在參考框（`--only new` 46 頁）上比過版本、提示詞、放大、留白，這組 CER 最低。
- **原圖留白（骨架的 `--pad`）**：吃找字的框（收緊後，例如 `p32-free-best`）時用 **`--pad 0`**（骨架預設；主結論 `p33-paddlevl-best` 用的就是這個）——
  套兩份參考原文修正後，`best` 上 pad 0／4／6 排版字 2.63／2.98／2.96%，找字框本來就有留白，再加會把鄰欄的振假名框進來。
  **pad 6 只在參考框上最好**（參考框貼字；`ref` 上 pad 0／4／6＝2.20／2.04／1.77%），所以調參時（在參考框上）定的是 pad 6，接產品吃找字框時不要用。
- 後處理（`clean_text`）：去特殊記號、`</s>`、U+FFFD、Markdown／LaTeX 殼、HTML ruby、換行與空白；振假名兩條規則——`漢字（かな）` 的括號讀音、
  漢字前面讀成平假名的讀音（`strip_ruby_dict`，用 fugashi＋unidic-lite 查讀音）；生成到上限（`hitLimit`）時尾端重複只留 2 次。每塊另帶 `clean`（做了哪些）、`hitLimit`。
- `conf`：生成的每個記號（到結束記號為止、含它；生成到上限就是全部）的機率幾何平均＝exp(平均對數機率)；機率用 `generate(output_logits=True)`
  回傳的原始 logits 取 softmax。只多要回傳值、不改生成。成批和逐塊的 conf 對得上（5 頁 57 塊同字的塊差中位數 0.0004、最大 0.013，bf16 誤差）。
- 子指令 `reclean`：不跑模型，讀來源 run 每塊的 `raw` 重做後處理（比後處理規則用）。
- 接骨架驗證：`p33-in-ref --pad 6`（整頁一批）的輸出和接之前獨立入口的 `p33-paddlevl-x15-batch`（同設定、整頁一批）56 頁 438 塊 `text` 逐塊相同；
  和逐塊送的 `p33-paddlevl-ref-smoke` 差 8 塊（bf16 成批的數值差，例：`なんだなーーー`／`なんだおーーー`、`31A`／`３Ａ`、句點有無、`…`／`・・・`），
  `--batch 1` 重跑其中 3 塊所在的 5 頁（`p33-paddlevl-chk-b1`）和 smoke 逐塊相同。

### 環境重建

```
set PYB=C:\Users\micke\AppData\Local\Microsoft\WindowsApps\python3.13.exe
%PYB% -m venv C:\Work\SideProject\yakuru-image-samples\manga-local-venv-ocr-paddle
set PY=C:\Work\SideProject\yakuru-image-samples\manga-local-venv-ocr-paddle\Scripts\python.exe
%PY% -m pip install torch torchvision --index-url https://download.pytorch.org/whl/cu128
%PY% -m pip install transformers==5.27.1 accelerate pillow psutil fugashi unidic-lite
```

實際版本：Python 3.13.14、torch 2.11.0+cu128、torchvision 0.26.0+cu128、transformers 5.27.1、accelerate 1.16.0、tokenizers 0.23.3、safetensors 0.8.0、
pillow 13.0.0、numpy 2.5.5、fugashi 1.5.2、unidic-lite 1.0.8、psutil 7.2.2。

模型（只有這一步連網）：用 curl 從 `https://huggingface.co/PaddlePaddle/PaddleOCR-VL-1.5/resolve/<revision>/<檔>` 逐檔抓到
`manga-local-models\p33-paddleocr-vl\vl15\`（1.6 抓到 `vl16\`）：`config.json`、`generation_config.json`、`preprocessor_config.json`、`processor_config.json`、
`chat_template.jinja`、`tokenizer.json`、`tokenizer.model`、`tokenizer_config.json`、`special_tokens_map.json`、`added_tokens.json`、`inference.yml`、
`model.safetensors`（1,917,255,968 B）、`LICENSE`。**不抓遠端的 `*.py`**（transformers 5 有原生類別，不需要）。

### 用法

```
%PY% -I -B run_paddlevl.py --set <ROOT> --in-run p32-free-best --run p33-paddlevl-best --device cuda [--variant 1.6] [--batch 1]      ← 找字框：pad 0（主結論）
%PY% -I -B run_paddlevl.py --set <ROOT> --in-run p33-in-ref --run p33-paddlevl-ref-pad6 --device cuda --pad 6                          ← 參考框：pad 6 最好
%PY% -I -B run_paddlevl.py reclean --set <ROOT> --src p33-paddlevl-best --run p33-paddlevl-best-norubydict --no-ruby-dict
```

`--model-dir` 給版本資料夾本身（有 `config.json`）或它的上一層（再依 `--variant` 取 `vl15`／`vl16`）；預設 `<ROOT 的上一層>\manga-local-models\p33-paddleocr-vl`。

### 已知狀況（56 頁，`p33-root`＝套兩份參考原文修正後；CER／漏塊／全對率）

`best`、`ref` 及其他輸入和另外三個模型的比較見 `out\p33-summary\summary.md`（表 1–5；`raw` 與 `-pad4` 的收緊、合併輸入在表 3 與其註腳）。
下表只列留白與版本的比較，用和 summary.js 相同的算法、同一份參考重算（`best`、`ref`、`best-pad4`、`ref-pad4` 的排版字＝表 3）。
`out\p33-ocr-paddlevl`、`out\p33-an-paddlevl`、`out\p33-an-paddlevl-vs-mangaocr` 是只套第一份修正時的算分輸出，數字以這裡和 summary.md 為準。

| run（輸入、pad） | 全體 | 排版字 | 手寫 | boxed | free | v | h | new | old10 |
|---|---|---|---|---|---|---|---|---|---|
| `p33-paddlevl-best`（`p32-free-best`、0；**主結論**） | 3.2%/3/85% | **2.6%**/1/87% | 30.8%/2 | 1.9% | 12.4% | 2.1% | 40.5% | 3.1% | 4.0% |
| `p33-paddlevl-best-pad4` | 3.6%/3/84% | 3.0%/1/86% | 34.6%/2 | 2.0% | 15.0% | 2.4% | 45.1% | 3.5% | 4.9% |
| `p33-paddlevl-best-pad6` | 3.6%/3/84% | 3.0%/1/86% | 32.7%/2 | 2.0% | 14.4% | 2.5% | 39.2% | 3.5% | 4.2% |
| `p33-paddlevl-ref`（參考框、0） | 2.7%/0/83% | 2.2%/0/85% | 24.3%/0 | 2.3% | 5.2% | 2.3% | 15.0% | 2.5% | 4.0% |
| `p33-paddlevl-ref-pad4` | 2.5%/0/84% | 2.0%/0/86% | 22.4%/0 | 1.8% | 6.7% | 2.4% | 3.3% | 2.5% | 1.9% |
| `p33-paddlevl-ref-pad6` | 2.2%/0/85% | 1.8%/0/87% | 22.4%/0 | 1.7% | 5.4% | 2.1% | 3.9% | 2.2% | 2.3% |
| `p33-paddlevl16-best-pad4`（1.6） | 3.7%/3/84% | 3.1%/1/86% | 32.7%/2 | 2.2% | 14.9% | 2.6% | 40.5% | 3.8% | 3.6% |

- 和 manga-ocr 比：`best` 低 0.59 pp、`ref` 低 0.90 pp（表 4），其他輸入也都在 2 pp 內（表 3）。
  框內字（boxed）manga-ocr 稍好（`best` 1.7% vs 1.9%），框外字（free）、橫書 PaddleOCR-VL 好（表 1：free 12.4% vs 17.9%、h 40.5% vs 58.8%）。
- 找字框上比參考框差（`best` 2.6% vs `ref` 2.2%，表 1／表 2）的大半是找字框**互相套疊**：`p32-free-best` 有 11 對大框包小框（`cw-heian-p09`、`cw-cheat-p00`、`cw-keroro-p08` 等），
  兩個框都讀、接起來字就重複（例：「天皇の妃天皇の妃上膈…」）；照「找字框互相套疊」一節的規則去重後 `best` 降到 1.8%（門檻 0.5：1.7%，表 6）。其次是漏塊（3）。
- 留白：見上面「原圖留白」——參考框 +6 px 最好；找字框再加 4–6 px 反而變差（+0.35／+0.33 pp），而且會把鄰欄的振假名框進來（「…指しておに」「なにな何を…」）。
- 非字框（只套第一份參考原文修正時算的；`best` 92 個框沒對到該翻的參考塊：73 個落在不用翻的字上、19 個什麼都沒對到）：幾乎都讀出字（空字串只有 2 個，是失控輸出全是 U+FFFD 被清掉），
  會亂編（細長頁邊讀成 `The quick brown fox jumps over the lazy dog.`、網點讀成藏文、網格讀成 `H_2O`）或失控重複（5 塊生成到上限）。
  conf 中位數：對到的 0.958、不用翻的字 0.750、什麼都沒對到 0.502。conf < 0.5 擋下 27/92、誤擋 3/445（這 3 塊本來就讀錯）；
  < 0.7 擋下 47/92、誤擋 8/445。失控重複的 conf 反而高（0.83–0.91），擋不掉；不用翻的字（標題、作者名、擬聲）讀得對、conf 高，本來就不該靠讀字擋。
- 1.6：`best-pad4` 排版字 3.1% vs 1.5 的 3.0%（+0.16 pp，1.5 不比 1.6 差）；1.6 振假名漏入多（多出 ≥ 2 字平假名的有 10 處 vs 3）、raw 帶換行多（107 塊 vs 30）。
  失控重複在參考框上 1.6 較多（前一階段量的）；這次 `best-pad4` 上生成到上限 1.6 有 2 塊、1.5 有 5 塊。
- 逐塊送（`--batch 1`）比整頁一批慢約 4–5 倍（每塊中位數約 750 vs 160 ms，顯示卡同時被別人用時量的）；純 CPU（fp32）一頁約 11–15 秒（前一階段量的）。
- 振假名字典規則依賴 fugashi＋unidic-lite（`--no-ruby-dict` 可不裝）；片假名的振假名（「能力」上的「スキル」、「勇者無双剣」上的「アルフォートプレミアム」）不處理，會讀進去。
- 載入時 transformers 會印 `mrope_section` 與 `tie_word_embeddings` 兩則警告，不影響結果（權重兩份都在檔裡、照檔案載入）。

## 並排頁（page_p33.js、page_p33_crops.py）

給使用者（手機也能看）逐塊對照各讀字模型讀到的字的靜態網頁。不跑模型，只讀結果檔。

```
node yakuru\tools\manga-ocr-models\page_p33.js --set <ROOT>\p33-root [--out p33-read] [--cols "名稱=run,名稱=run,…"] [--only new] [--py <python.exe>] [--no-images]
```

- 預設欄（順序固定）：`manga-ocr=p33-mangaocr-best,PaddleOCR-VL=p33-paddlevl-best,RapidOCR=p33-rapidocr-best,mit48px（授權不能放進產品，只當對照）=p33-mit48px-best`。
  名稱是頁面上的欄名，run 名只出現在頁尾「資料來源」。多一欄（例如混用）就在 `--cols` 加一項；欄名用全形逗號。
  欄名裡的全形括號說明在總表第一欄與篩選選單省掉（短名，總表加「＊」並在表下寫全名），各頁表頭換到第二行小字（不把欄撐寬）。
- 輸出 `<--set>\out\<--out>\`（`p33-root\out` 是連結，實際寫在 `ROOT\out\p33-read\`）：`index.html`、`pages\*.jpg`（整頁縮圖，720 寬、顯示 360，畫該翻的參考框與列編號；紅＝至少一個模型讀錯、綠＝全對）、
  `crops\*.jpg`（每塊字的裁圖，JPEG 85）、`_job.json`（裁圖工作檔）、`_manifest.json`（這次寫的檔）、`.p33-read-page`（標記）。
  重跑只刪 `_manifest.json` 列的檔再重寫；資料夾已有東西卻沒有標記檔 → 報錯不寫。原圖不複製，只有縮圖與裁圖。
- 裁圖由 `page_p33_crops.py`（Pillow）做，node 預設用 `manga-local-venv` 的 Python 呼叫（`--py` 換）；`--no-images` 只寫 HTML 與工作檔並印出要跑的 Python 指令。
- 開來看：`cd <ROOT>\out\p33-read`、`python -m http.server 8791 --bind 127.0.0.1`、瀏覽 `http://127.0.0.1:8791/`（直接開檔也行；圖都是相對路徑、不連網）。
- 結束碼：0；1 Python 失敗、analyze 有注意（缺頁、結果檔壞）、計分範圍不一致、各 run 分組或框不同（頁照寫，頁首／頁尾列出）；2 參數錯。

**算分**：直接呼叫 `analyze.js` 的 `analyze()`（同 `score.js` 的讀字群組與正規化），總表的數字和 `analyze.js` 相同。
一列＝一個計分群組（＝一塊該翻的字；不計群組不列），各 run 以「頁＋群內參考塊 id」對上同一列（各 run 吃同一份找字框，群組相同；不同就標「分組不同」）。
列編號（頁上的 #N）＝每頁照第一欄 run 的計分群組順序 1、2、3…（`numberRows()`）。**三頁用同一套列編號**：四個模型頁、兩模型頁（`--ab`）在 `build()` 裡用它，
修正對照頁經匯出的 `rowIndex(算分樣本根, run)` 用它（預設 run＝`DEFAULT_COLS` 第一欄），同一塊字在三頁是同一個 #N。
總表欄：全部、排版字、手寫（`font=hand`）、對話框裡／外（`where`）、直書／橫書（`dir`）；每欄最低的加粗。

**逐字標色**：參考與讀到的字都先正規化（`normalizeText`），Levenshtein 對齊；距離相同的對齊有好幾種時選**相同字最多**的那種
（參考「ば〜〜か!!!」、讀到「ばく〜〜か」→ 多讀「く」＋漏讀「!!!」，不把「ば」標成讀錯）；相同字數也一樣時，選**讀錯的那一對是形近字**（定義見下）最多的那種
（參考「ば〜〜か!!!」、讀到「ぱ〜か!!」→ ば讀成ぱ、漏〜、漏!，不標成「漏ば＋〜讀成ぱ」；「ぁー」讀成「あ」→ ぁ讀成あ、漏ー）；再相同時回溯先後是斜走 → 多讀 → 漏讀。
三個條件都是逐步相加的量，DP 照「距離小 → 相同字多 → 形近多」的字典序取最好，只改哪幾個字被標，距離不變。
所以標紅的字不一定和 `score.js` 的 `diffMarks` 相同，但距離一樣。
- 讀錯（替換）＝淡紅底紅字，上面用 `<ruby>` 逐字標「應為」的參考字（手機沒有滑鼠停留也看得到）。
- **形近字小註**：讀錯的那一對長得幾乎一樣時（10.5 px 的小字和紅字看起來一樣），那一格錯字數上面另加一行灰色小字（12.5 px），一對一條、同一格同樣的只寫一次，
  字用小方框框起來（括號、引號也看得清楚）：「[卜] 是漢字，原本是片假名 [ト]」「[あ] 是大的，原本是小的 [ぁ]」「[ぱ] 是半濁點（゜），原本是濁點（゛）[ば]」。
  形近的定義（`lookalike()`）：假名拆成 平／片假名、大小（ぁ／あ、ヵ／カ…）、濁點／半濁點／沒有點，基本字相同就算（平假名↔片假名只限長得像的：へ（含べぺ）、り、か、き、や、も、せ），
  差在哪幾項就寫哪幾項；其他用 `LOOK_GROUPS` 對照表（ト卜、ロ口□、カ力、エ工、タ夕、ニ二、ハ八、オ才、ヌ又、チ千、ー一—―－、しレ、〜〰～、『「、』」、〝〟”“），
  表裡寫每個字的說明（漢字／片假名／長音符號／單括號…），兩邊說明相同時只寫「[X] 原本是 [Y]」。
  頁首圖例的「讀錯」範例用一眼看得出差別的「勉」（原本「教」），並寫一句形近字會另外說明。
- 多讀＝淡紅底紅字（不加小字）。紅字都不靠底線：讀錯或多讀的字本身是「_」時，底線會和它疊在一起像一段空白。
- 漏讀＝淡紅底、紅色虛線框的小方塊，前面一個小「漏」字（`漏 !`、`漏 …`；連續漏掉的併成一塊）——「!」「…」「っ」這種小字用劃線幾乎看不到，才改成方塊。
- 三種合計＝編輯距離（每列核對，不等就停）。全對的格子淡綠底；每格右下「錯 N 字」；`missing` 的群組各欄寫「找字沒框到」，錯字數用灰字。

**框互相套疊**：一塊字用到的框裡，小框面積 ≥ 50%（`NEST_FRAC`）落在另一個框裡＝套疊，同一段字會被讀兩次、重複的字算成錯字。
這種列上方加一行黃底說明（不是讀字模型的錯、之後接進產品時會先去掉重疊的框），裁圖下標「框2（包住框1、框3）」「框1（在框2裡）」，
各模型的「錯 N 字」改灰字（數字照舊，不改算法）；頁尾列出有幾塊、在哪幾頁。去重規則本身見上面「找字框互相套疊」一節。

**裁圖範圍**（`cropsFor`）：參考框（群內聯集）四周多留 max(15% 該邊長, 6% 另一邊, 8 px)。
- 找字沒框到：參考範圍一張，不畫框。
- 一個框：參考與框的聯集一張（超過參考範圍面積 2.5 倍就只裁參考範圍），畫藍框（外圈白，深色底也看得到）。
- 兩個以上的框：每個框一張（照群內閱讀順序標「框1」「框2」…），框大太多時改裁框與參考範圍的交集。

顯示尺寸：高上限 220 px、寬上限 280 px；直排長條寬至少 90 px（高可到 440）；最多放大 2.5 倍；存檔是顯示的 2 倍（不超過原圖）。

**頁面**：頁首白話說明與圖例（手機上約一個畫面；次要說明收在「更多說明」`<details>`）、總表、篩選列（顯示：有任何模型讀錯的塊（預設）／全部；類型：排版字／手寫／對話框裡／外／直書／橫書；模型：只看某模型讀錯的；純前端）、
每頁一段（頁 id、作品名、縮圖、表）、頁尾資料來源與注意。寬 ≤ 760 px（手機）時每列改成直排的卡片（裁圖 → 參考原文 → 各模型），整頁不橫捲；
總表在自己的框內橫捲、模型名那一欄固定在左邊（390 寬時「全部」「排版字」兩欄完整）；篩選的下拉選單會縮到畫面寬度內。
原圖是譯圖的頁（`pages.json` 的 tags 有 `translated-source`，目前是 `sjp-` 開頭的 4 頁）頁首寫一句說明：對話框裡的中文沒有日文原文可比，那些塊不在表裡；
頁 id 照資料分兩種寫——有列出來的頁（圖上還留著幾塊日文，目前 `sjp-A-yoroshiku`、`sjp-B-monologue`）與整頁要翻的字都是中文、沒有列出來的頁（目前 `sjp-C-title`、`sjp-D-sfx`），
不寫成「`sjp-` 開頭的都不在表裡」。

頁首標題下一行是入口：「只想比 manga-ocr 和 PaddleOCR-VL：看這一頁」連到 `../p33-read-ab/index.html`、「修正對照頁」連到 `../p33-reffix/index.html`（相對路徑，資料夾名寫死在 `AB_OUT`／`REFFIX_OUT`）。

已知狀況（56 頁、`p33-root`）：52 頁、410 塊（找字沒框到 3；框互相套疊 4 塊，在 `cw-cheat-p00`、`cw-heian-p09`（2 塊）、`cw-keroro-p08`）、裁圖 424 張；
4 頁沒有計分群組不列（`sjp-C-title`、`sjp-D-sfx`、`cw-kaito-p13`、`gg-monalisa-p10`）；22 塊沒有參考原文可比、不列不算分（21 塊在譯圖 `sjp-*`、1 塊是 `cw-keroro-p12` 被格框切掉的笑聲）；輸出約 11 MB。

### 兩模型對照頁（`--ab`）

給要在兩個模型之間選一個的人：只列兩個模型讀到的字（正規化後）不一樣的塊，每列多一欄「誰對」。

```
node yakuru\tools\manga-ocr-models\page_p33.js --set <ROOT>\p33-root --ab "manga-ocr=p33-mangaocr-best,PaddleOCR-VL=p33-paddlevl-best" [--out p33-read-ab] [--img-from p33-read] [--only new] [--py <python.exe>] [--no-images]
```

- **先產四個模型那頁**（`--img-from`，預設 `p33-read`）：裁圖不另存，直接引用 `../p33-read/crops/*.jpg`。產生時拿那頁的 `_job.json` 逐張核對裁圖範圍、尺寸、藍框與這次算的相同、檔案都在，不同就報錯（先重產那頁）。`--ab` 不能和 `--cols` 一起用，`--out` 不能等於 `--img-from`。
- 輸出 `ROOT\out\p33-read-ab\`：`index.html`、`pages\*.jpg`（只有列出塊的頁的縮圖，只畫列出的塊：綠＝有一個模型對、紅＝兩個都有錯、灰＝不算）、`_job.json`（只有縮圖）、`_manifest.json`、`.p33-read-page`。列編號和四個模型那頁、修正對照頁同一塊相同（會跳號；這句寫在頁首「怎麼看」，一開始就看得到）。
- 每列欄序：圖上的字 → 參考原文 → 模型甲 → 模型乙 → 誰對。兩個模型的格子和四個模型那頁同一塊的格子 HTML 完全相同（標色、形近字小註、錯幾個字）。
- 誰對（`abVerdict`）：對＝正規化後和參考原文完全相同。`甲 對`／`乙 對`（綠）、`兩個都有錯`（紅；下面寫各錯幾個字與誰錯得少或「錯得一樣多」）、`不算（找字的問題）`（灰；框互相套疊、找字沒框到、分組不同，套疊列上方照原頁加黃底說明）。
- 頁首：白話說明、統計（不一樣幾塊：甲對乙錯／乙對甲錯／兩個都錯〔誰錯得少〕／不算；一模一樣幾塊：都對／錯得一樣；找字沒框到幾塊）、整體數字表（讀錯比例：全部／排版字／對話框外／橫書，由 `analyze()` 算；
  速度、下載大小、會讀的語言是寫死在 `AB_FIXED` 的固定文字，依短名對，頁上註明「在這台電腦量的」）、看法說明、連回四個模型那頁與修正對照頁。
- 篩選：全部／只看甲對的／只看乙對的／只看兩個都有錯的／只看不算的；類型同四個模型那頁。手機 ≤ 760 px 每列是卡片（「誰對」在卡片最下面），不橫捲。

現況（`p33-root`、manga-ocr vs PaddleOCR-VL）：410 塊裡不一樣 74 塊（manga-ocr 對 20、PaddleOCR-VL 對 27、兩個都錯 23〔manga-ocr 錯得少 13、PaddleOCR-VL 錯得少 8、一樣多 2〕、不算 4〔都是框互相套疊〕）；
一模一樣 333 塊（都對 323、錯得一樣 10）；找字沒框到 3 塊。列出 31 頁、縮圖 31 張，約 4.7 MB。

## 修正前後對照頁（page_reffix.js、page_reffix_crops.py）

給使用者（不是工程師、可能用手機）自己比 P3-3 對參考答案改了什麼的靜態網頁。不跑模型，只讀參考答案與修正檔。

```
node yakuru\tools\manga-ocr-models\page_reffix.js --set <ROOT> [--before ref-before-p33-fix] [--fixes p33-reffix\applied] [--rows-set <ROOT>\p33-root] [--rows-run p33-mangaocr-best] [--out p33-reffix] [--py <python.exe>] [--no-images]
```

- `--set` 給樣本根 ROOT（不是 `p33-root`）。修前讀 `ROOT\<--before>\`、修後讀 `ROOT\ref\`、類型與理由讀 `ROOT\<--fixes>\*.json`。
- 列哪些塊：修正檔裡 `changed:true` 的，加上修前修後 `box` 不同的（修框，自動找出）。類型：拿不準（`sure:false` 且修後有字）、改不計分（修後 `text` 是 null）、修框、確定；頁面依這個順序分組。
  頁尾「另外看過、不用改的」＝修正檔裡 `changed` 不是 true 的條數（其中只補 `dir`／`note` 分類標記的另計）。
- **三頁用同一套列編號**：每格標題是「頁 id #N」，N 由 `page_p33.js` 的 `rowIndex()` 算（`--rows-set` 預設 `<ROOT>\p33-root`、`--rows-run` 預設 `DEFAULT_COLS` 第一欄，和四個模型頁、兩模型頁相同）；
  參考檔的區塊 id 另用小字「參考檔區塊 N」（多塊併成一列時寫是哪幾塊合起來）。那兩頁不列的塊（改成不計分、不用翻的字）寫「對照頁不列這一塊：原因」。
  算分樣本根的參考檔和 `ref\` 的那塊字或框不同時印注意（先重建 `p33-root`）。頁首連回四個模型頁、兩模型頁（相對路徑），並寫回覆方式（「P3 報告」A8 留言，或對話裡說「頁名 #編號 應該怎麼寫」）。
- 每格：類型、頁 id #N、作品名（`pages.json` 的 `work`）、參考檔區塊編號；原圖裁圖（框四周多留 30%、至少 12 px，顯示時短邊約 300 px、長邊最多 620 px、最多放大 8 倍，存顯示的 2 倍）；
  修前／修後文字（逐字對齊用 `page_p33.js` 的 `align()`：改掉／改成＝黃底粗底線、加上＝綠底實線框、拿掉＝紅底虛線框）、「改了什麼」一行、白話理由。
  白話理由寫在產生器的 `PLAIN_WHY`（`頁#塊` → 句子）；沒寫的用修正檔的 `why` 並印注意。
- 修框的格：裁圖畫修前（紅虛線）與修後（綠實線）兩個框；框邊移動 ≥ 4 px 的那幾邊另裁一張「修改處再放大」（往框內多留 36 px 看得到被切的字）。文字欄寫「文字沒改」。
- 輸出 `ROOT\out\<--out>\`：`index.html`、`img\*.jpg`、`_job.json`（給 `page_reffix_crops.py`）、`_manifest.json`、`.p33-reffix-page`（標記；重跑只刪清單上的檔，資料夾有東西卻沒標記 → 報錯不寫）。原圖不複製。
- 開來看：直接開 `ROOT\out\p33-reffix\index.html`（圖都是相對路徑、不連網）；深色淺色跟系統，390 px 寬改成上下排、不橫捲。
- 結束碼：0；1 Python 失敗或有注意（修後的字和修正檔不同、缺理由、字改了但修正檔沒有…，頁照寫）；2 參數錯。

現況（2026-12-18）：19 格（拿不準 3、改不計分 1、修框 6、確定 9）、另外看過不用改 55 塊（其中 41 塊只補分類標記）、裁圖 26 張、約 1.4 MB。
