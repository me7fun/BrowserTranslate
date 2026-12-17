# manga-inpaint-models：漫畫擦字（inpainting）模型比較的試驗腳本

漫畫翻譯五步管線（找字 → 讀字 → 翻譯 → 擦字 → 貼譯文）的第 4 步，把原文從圖上去掉並補回底下的畫面。
現行做法（`render/manga_render.py` 的 `_erase`）：框外一圈是單色就整片填色，否則只擦墨水再 `cv2.inpaint` TELEA 半徑 3。
框外、壓在網點／線條／彩色上的字，TELEA 會留補丁，所以比幾個 inpainting 模型。這個資料夾只放試驗腳本。

**只給開發用**：伺服器不載入、打包（`tools/make-release.js`）不收、不進產品路徑。樣本、模型檔、結果都在 repo 外。

| 檔 | 做什麼 |
|---|---|
| `targets.py` | 依找字來源（`--det ogkalu\|ctd`）挑要擦的框、量每塊的「底」特徵、列漏掉的參考塊 |
| `masks.py` | 每個 target 做五種遮罩（box／boxpad／tight／ink／ctd）、同頁聯集、挑合成洞位置 |
| `crops.py` | 分群、切 crop、縮放補邊、只貼回遮罩內像素（純函式） |
| `run_inpaint.py` | 跑一個方法（TELEA／LaMa／LaMa-ONNX512／漫畫版）：輸出圖、計時、合成洞分數 |
| `metrics.py` | 殘字（重新找字）、筆畫殘留、邊緣比、合成洞彙總、速度彙總 → `summary.json` |
| `make_page.py` | 並排頁（入口、各來源的 index.html、synth.html） |
| `common.py` | 共用小工具 |
| `test_masks.py` | 純函式的測試（自造小圖；`python -I -B test_masks.py`） |

## 環境

不另建 venv：共用 `C:\Work\SideProject\yakuru-image-samples\manga-local-venv`（Python 3.13；torch 2.11.0+cu128、
opencv-python-headless、numpy 2、pillow、onnxruntime 1.32 CPU、transformers）現有套件就夠。
manga-image-translator 的 inpainter 只需要 torch、numpy、cv2（其他相依用替身擋掉，見下）。

```
yakuru-image-samples\
  manga-local\                         樣本集（pages.json、pages\、ref\、runs\、raw\…；只讀）
  manga-local\out\p34-inpaint\         結果（入口 index.html；ogkalu\、ctd\ 各一份）
  manga-local-venv\                    共用 venv（只執行，不在裡面裝東西）
  manga-local-models\ogkalu-ctbd\      首選找字模型（metrics.py 重新找字用）
  manga-local-models\p34-inpaint\      這次的模型
    lama\big-lama.pt
    lama-onnx\lama_fp32.onnx
    mit\repo\                          manga-image-translator 的 clone（GPL，不進 repo）
    mit\ckpt\lama_large_512px.ckpt
```

## 模型（來源、大小、sha256、授權）

| 欄位名 | 檔 | 來源 | 大小（bytes） | sha256 | 授權 |
|---|---|---|---|---|---|
| `lama` | `big-lama.pt`（TorchScript） | https://github.com/enesmsahin/simple-lama-inpainting/releases/download/v0.1.0/big-lama.pt | 205,803,670 | `7ba7aa7ac37a4d41fdbbeba3a2af7ead18058552997e3a3cd1a3b2210c9e6b4c` | simple-lama-inpainting repo Apache-2.0；權重是 advimman/lama 的 big-lama（Apache-2.0） |
| `lama-onnx512` | `lama_fp32.onnx` | https://huggingface.co/Carve/LaMa-ONNX/resolve/main/lama_fp32.onnx（HF commit `c3c0c9e468934d62e79c329e35d82dd09ff8c444`） | 208,044,816 | `1faef5301d78db7dda502fe59966957ec4b79dd64e16f03ed96913c7a4eb68d6` | model card：apache-2.0 |
| `mit` | `lama_large_512px.ckpt` | https://huggingface.co/dreMaz/AnimeMangaInpainting/resolve/main/lama_large_512px.ckpt（HF commit `2953a4e935bf01ad1471f6cbfd26ab81abeeb92d`；網址取自 clone 的 `LamaLargeInpainter._MODEL_MAPPING`） | 204,544,673 | `11d30fbb3000fb2eceae318b75d9ced9229d99ae990a7f8b3ac35c8d31f2c935`（和 clone 裡寫的 hash 相同） | model card 寫 mit；**模型定義程式在 manga-image-translator（GPL-3.0）** |
| — | manga-image-translator | `git clone --depth 1 https://github.com/zyddnys/manga-image-translator`，commit `d7ede06e605a52a8918929c13ae8b24a719ec3ba` | — | — | GPL-3.0（只當比對組） |

下載（不帶任何使用者資訊）：

```
set M=C:\Work\SideProject\yakuru-image-samples\manga-local-models\p34-inpaint
curl -L -o %M%\lama\big-lama.pt https://github.com/enesmsahin/simple-lama-inpainting/releases/download/v0.1.0/big-lama.pt
curl -L -o %M%\lama-onnx\lama_fp32.onnx https://huggingface.co/Carve/LaMa-ONNX/resolve/main/lama_fp32.onnx
curl -L -o %M%\mit\ckpt\lama_large_512px.ckpt https://huggingface.co/dreMaz/AnimeMangaInpainting/resolve/main/lama_large_512px.ckpt
git clone --depth 1 https://github.com/zyddnys/manga-image-translator %M%\mit\repo
```

### 實際查到的輸入輸出

- `big-lama.pt`：`forward(image, mask)`；image float32 N×3×H×W、0–1 RGB；mask N×1×H×W、1＝要補；
  輸出 0–1 RGB，模型裡已做 `mask·pred + (1−mask)·image`。H、W 要 8 的倍數（這裡 reflect 補）。
- `lama_fp32.onnx`：輸入 `image` [batch,3,512,512] 0–1、`mask` [batch,1,512,512]；輸出 `output` [batch,3,512,512] **0–255**
  （洞外等於輸入×255）。固定 512。
- manga-image-translator 預設 inpainter：`config.py` 的 `InpainterConfig.inpainter = lama_large`（`Inpainter.default` 是 AOT，但 config 預設不是它），
  `inpainting_size=2048`、`inpainting_precision=bf16`；pipeline 在擦字前另做 mask refinement（`fit_text`、`mask_dilation_offset=20`，
  要它自己的找字行資料），擦字後對 lama 另跑 `clean_balloon_residue`（只清對話框白底上的小殘渣，要 OCR 行）。**這兩步這裡都沒跑**：
  遮罩是這次的比較變數，四個方法吃同一份遮罩。

### 漫畫版（GPL）怎麼載入

不複製任何一行 GPL 程式進 repo。`run_inpaint.py` 執行時：

1. 在 `sys.modules` 放替身套件 `manga_translator`、`manga_translator.inpainting`（`__path__` 空，擋住其他子模組被匯入——
   它的 `__init__` 會拉 pydantic、shapely、einops、py3langid…）。
2. 替身 `manga_translator.config.InpainterConfig`（只放 `inpainting_precision='bf16'`）、`manga_translator.inpainting.common.OfflineInpainter`（空基底）。
3. `manga_translator.utils.resize_keep_aspect`：執行時用 `ast` 從 clone 的 `utils/generic.py` 取出這一個函式 exec。
4. 用 `importlib` 只載入 clone 的 `inpainting/inpainting_lama_mpe.py`，`object.__new__(LamaLargeInpainter)` 不走它的 `__init__`（不下載、不用 model_dir），
   呼叫它的 `load_lama_mpe(…, use_mpe=False, large_arch=True)`；載入期間 `torch.load` 強制 `weights_only=True`。
5. 推論直接呼叫它的 `LamaLargeInpainter._infer`（async 但沒有 await，推一步拿回傳值）。所以前後處理全照它：遮罩 ≥127＝洞；
   長邊 > inpainting_size 才 `resize_keep_aspect`（INTER_LINEAR_EXACT）；用 `cv2.resize`（INTER_LINEAR）把邊長**拉伸**成 8 的倍數（不是補邊）；
   輸入 0–1、洞內先清 0；cuda 用 `torch.autocast(bf16)`，CPU 是 fp32；輸出 ×255 轉 uint8（截斷）、INTER_LINEAR 縮回、以二值遮罩和原圖混合。
   crop 模式 `inpainting_size=1280`（和共用 crop 規則一致）；整頁模式 2048（它的預設）。

## 用法

找字已定案用首選（`ogkalu`），主要結果看首選那份，遮罩主要看 `tight`、`ink`（`box`、`boxpad`、`ctd` 當對照）。
`--det ctd` 那份只當對照：這次只跑了 TELEA、LaMa（顯示卡）、漫畫版（顯示卡），沒跑 LaMa（ONNX 512）與 CPU 計時；
下面的指令兩個來源都能跑全套，要補 ctd 那份就照跑。

```
set PY=C:\Work\SideProject\yakuru-image-samples\manga-local-venv\Scripts\python.exe
set R=C:\Work\SideProject\yakuru-image-samples\manga-local
set W=cw3-tone,cw-hbr4-p01,sjp-B-monologue
for %d in (ogkalu ctd) do (
  %PY% targets.py --set %R% --det %d
  %PY% masks.py --set %R% --det %d
  %PY% run_inpaint.py --set %R% --det %d --method telea --device cpu --save --synthetic --whole %W%
  %PY% run_inpaint.py --set %R% --det %d --method lama --device cuda --save --synthetic --whole %W%
  %PY% run_inpaint.py --set %R% --det %d --method mit --device cuda --save --synthetic --whole %W%
  %PY% run_inpaint.py --set %R% --det %d --method lama-onnx512 --device cpu --save --synthetic --whole %W%
  %PY% run_inpaint.py --set %R% --det %d --method lama --device cpu --whole %W%
  %PY% run_inpaint.py --set %R% --det %d --method mit --device cpu --whole %W%
  %PY% metrics.py --set %R% --det %d
  %PY% make_page.py --set %R% --det %d
)
%PY% make_page.py --set %R% --top        入口頁＋out\p34-inpaint\_info.json（版本、模型 sha256、各 run 設定、當下顯存）
cd /d %R% && %PY% -m http.server 8790 --bind 127.0.0.1
→ http://127.0.0.1:8790/out/p34-inpaint/index.html
```

GPU 跑的方法要一個一個跑（不要同時開兩個），CPU 計時也不要和別的重活同時跑。

## 要擦哪些（targets.py）

「對上」＝框和參考塊取交集面積最大的那塊、且交集 ≥ 兩者較小面積的 20%。

- **R（要擦的參考塊，兩個來源共用）**：`ref` 的 `translate==true`，而且 `note` 以 `free` 開頭、或被首選 `runs/ogkalu-t04` 的 `text_free` 框對上。
  擬聲、招牌、標題、頁邊小註等 `translate==false` 的不擦。
- **target**：該來源的框裡，「對上的參考塊 ∈ R」或「蓋住某個 R 塊 ≥ 50% 面積」的框。一個參考塊被拆成多個框時全部都算；
  一個框蓋住好幾塊時 `refsAll` 全列；也蓋住 R 以外的參考塊 ≥ 50% 時標 `mixed`（擦它會擦到不該擦的）。
  - `ogkalu`：`runs/ogkalu-t04`（kind `text_free`／`text_bubble`，記在 `detKind`）。
  - `ctd`：`runs/ctd`（kind 一律 `text`）；`raw/ctd-cuda` 的 `dir`、`lines`、`fontSize` 記在 `ctdRaw`。
- `set`：A＝主要參考塊 note 以 `free` 開頭；B＝note 是 `boxed`、只因被首選 text_free 框對上才進 R。
- **missed**：R 塊被該來源 target 框聯集蓋住 < 50% 面積＝找字漏掉、擦不到。
- 估計字級 f＝sqrt(主要參考塊面積 ÷ 字數)×0.9，夾在 [8, 參考塊短邊]。
- 底的特徵：框外擴 max(2, round(0.3f)) 後再往外 max(3, round(0.5f)) 的一圈（扣掉同頁其他來源框）＝`render/manga_render.py` 的 `_ring_pixels` 取法。
  `solid`＝那圈灰階 ≥ 140 的像素 ≥ 20 個且 RGB 通道標準差最大值 < 18（`SOLID_SPREAD`）→ 現行做法會整片填色。
  另量 ringStd、sat（HSV 彩度）、dark（灰階 < 60 比例）、edge（Canny 50/150）、hf（灰階 − σ2 高斯模糊的絕對值平均）。
  `bgClass` 依序：solid → dark（≥0.5）→ color（彩度 ≥45）→ tone（hf ≥9 且 edge <0.35）→ lines（edge ≥0.12）→ gradient。只當篩選。
  注意：`solid` 照 manga_render 的判法先扣掉墨水（灰階 < 140）才量，**黑白二值的網點（點夠黑）會被判成單色**（測試裡有這一條）。

## 遮罩（masks.py）

| 名稱 | 做法 |
|---|---|
| `box` | 來源框長方形 |
| `boxpad` | 來源框固定外擴 max(4, round(0.15f))。ctd 框貼字（約參考框 1.04 倍），box 可能蓋不住描邊與反鋸齒；首選框本來就鬆，**兩個來源用同一個值**以便對照 |
| `tight` | ink_core 外接長方形外擴 max(4, round(0.15f))，夾在框外擴 m＝max(4, round(0.25f)) 內；ink_core 空就退回 box |
| `ink` | 自己做的像素級字遮罩（見下），外擴 min(8, max(3, round(0.1f)))，再視邊界顏色最多多擴 3×2 px，夾在框外擴 m 內 |
| `ctd` | `raw/ctd-cuda/mask/<id>.png`（comic-text-detector 的 mask_refined，GPL 來源只當比對）限制在**來源框**外擴 8 px 內，再外擴 3 px |

ink_core（沒用任何模型；寬鬆授權下可直接搬進產品的候選）：

1. 視窗＝框外擴 m。三個候選前景：`bgdist`（σ1.2 模糊後每個像素到「視窗最外 2px 一圈 Lab 中位數」的距離，Otsu、下限 30）、
   `dark`（灰階 Otsu 以下）、`light`（灰階 Otsu 以上）。
2. 各自清理：8 連通元件，碰到視窗邊的丟掉（背景會碰、字通常不碰）；落在框內 < 60% 的丟掉；面積 < max(6, 0.02f²) 的小元件只有離大元件 0.25f 內才留。
3. 挑：留下面積佔框 1%～70% 的候選裡「內部比」（留下面積 ÷ 全部前景面積）最高的；bgdist 和最高的差 0.1 內就用 bgdist。都不合格退回 box（`fallback`）。
4. 描邊：三個候選裡不碰視窗邊、≥60% 在框內、離已選字 ≤ 2px、外接框不超出已選字外接框外擴 max(4, 0.3f) 的元件併進來。
5. 補洞：不連到視窗邊、面積 < (0.6f)² 的洞補起來。
6. 外擴：先 r；遮罩外 2px 那圈和 5～8px 那圈的顏色（模糊後 Lab 中位數）差 > max(12, 0.3×Otsu 門檻) 就再外擴 2px，最多 3 次（壓在白邊／光暈上時）。

每塊記面積、`coverCtd`（遮罩蓋住 ctd 原始遮罩的比例，ctd 遮罩限制在框外擴 8px、不外擴）、`extraVsCtd`（遮罩裡不在 ctd 遮罩外擴 3px 裡的比例）。
同頁重疊的框遮罩取聯集，不重複擦。

## crop 與貼回（crops.py，四個方法共用）

- 分群：遮罩聯集外擴 32px 後的 8 連通元件＝一群。crop＝群外接框每邊留 max(96, 長邊×1.0) px，夾在頁內。
- 模型看到的洞＝crop 裡整頁遮罩聯集的全部像素（別群的字也挖掉）；只貼回「這一群」的遮罩像素。
- 長邊 > 1280 才等比縮小（影像 INTER_AREA；遮罩 INTER_AREA 後 > 0 就算洞），再往右下 reflect 補成 8 的倍數；輸出裁回、INTER_CUBIC 放大回去。
- `telea`：crop 原解析度直接 `cv2.inpaint(…, 3, INPAINT_TELEA)`（不縮不補）。
- `lama-onnx512`：crop reflect 補成正方形 → 縮到 512（縮小 INTER_AREA、放大 INTER_CUBIC；遮罩縮小 INTER_AREA、放大 INTER_LINEAR，> 0 算洞）→ 補完 INTER_CUBIC 放回。
- `mit`：crop 原樣交給它的 `_infer`（inpainting_size=1280），它自己拉伸到 8 的倍數。
- 貼回：遮罩內往內羽化 2px（alpha＝min(1, 到遮罩外的精確歐氏距離 ÷ 2)；最外一圈 0.5、往內 1）；**遮罩外一個像素都不變**，每頁 `assert_outside_unchanged` 斷言。
- 整頁送進去（`--whole`，3 頁、ink 遮罩）：lama 整頁不縮（補到 8 的倍數）、mit 照它的整頁流程（inpainting_size 2048）、lama-onnx512 整頁補正方形縮 512、telea 原尺寸。

## 輔助數字（metrics.py；只當輔助，畫質要看圖）

- `resid`：輸出整頁重新餵首選找字模型（`../manga-detect-models/run_ogkalu.py` 的 `TorchDetector`，不改它；**兩個來源都用它當裁判**），
  殘字範圍（target 框∪對上的參考塊外接框，外擴 8px）內 text_bubble／text_free 分數 ≥ 0.4、框面積 ≥ 50% 在範圍內的個數。原圖同樣算一次當對照。
- `maxScore`：和殘字範圍交集 ≥ 30% 偵測框面積的文字偵測最高分。
- `stillInk`：ink_core 像素裡輸出和原圖 RGB 最大差 < 24 的比例（字還在；遮罩沒蓋到的筆畫也算進來）。ink_core 本身錯的塊不準。
- `edge`：遮罩邊界 ±1px 的 Sobel 梯度平均 ÷ 遮罩外 5～10px 的梯度平均（限框外擴 24px；周圍梯度 < 1 不算）。
- 合成洞：每塊的 ink 形狀與 box 形狀，平移到同頁沒字的地方（footprint＝boxpad∪ink 外接框；外擴 8px 不碰 `raw/ogkalu-cuda` 分數 ≥0.2 的框、
  `raw/ctd-cuda` 的框與參考塊（各外擴 8px）；灰階標準差 ≥10、平均在 5～250；離原位置近的優先、步長 8px；每塊最多 2 個），
  補完和原圖比：洞內 RGB PSNR、灰階 SSIM（高斯 11×11 σ1.5、C1=(0.01·255)²、C2=(0.03·255)²，自己用 cv2 算）、
  高頻比（洞內 3×3 Laplacian 變異數 輸出÷原圖，原圖 < 1 不算）。依洞底下原圖的特徵分組。
- 速度（`run_inpaint.py` 寫進 `runs/<method>-<device>.json`）：同一行程、模型已載入、第一頁暖機一次後；每頁＝ink 遮罩製作＋分群＋各 crop 推論＋貼回
  （不含讀圖存圖），重複 3 次取中位數；cuda 前後 `torch.cuda.synchronize()`；另記每個 crop 的像素與耗時、整頁送進去耗時、模型檔大小、
  載入時間（不含匯入，匯入另記）、暖機時間、`torch.cuda.max_memory_allocated／reserved`、量測前、載入後、結束時的 nvidia-smi 佔用、
  CPU 執行緒（torch、onnxruntime intra-op、cv2）。

## 輸出

```
out\p34-inpaint\index.html                  入口：兩個來源的彙總對照
out\p34-inpaint\_info.json                  量法、套件版本、模型來源與 sha256、各 run 的設定與顯存
out\p34-inpaint\<來源>\targets.json         target、R、missed
out\p34-inpaint\<來源>\masks.json           每塊遮罩統計、ink_core 的選擇（chosen／outlinePx／growPx／fallback）
out\p34-inpaint\<來源>\synthetic.json       合成洞位置
out\p34-inpaint\<來源>\masks\<遮罩>\<id>.png 每頁遮罩聯集（core＝ink_core 聯集）
out\p34-inpaint\<來源>\pages\<方法>\<遮罩>\<id>.png   輸出整頁（whole-ink＝整頁送進去）
out\p34-inpaint\<來源>\synth\<方法>\…png    合成洞局部
out\p34-inpaint\<來源>\runs\<方法>-<裝置>.json、synth-<方法>.json
out\p34-inpaint\<來源>\summary.json         全部數字
out\p34-inpaint\<來源>\index.html、synth.html、img\
```

## 並排頁的呈現（make_page.py）

- 欄名一律白話、印在每格圖上方（不只表頭）：「原圖」「遮罩（洋紅＝要擦的範圍）」「現行做法（OpenCV 補）」「LaMa」「LaMa（ONNX 512）」「漫畫版（GPL，只當比對）」。
- 欄的順序在所有頁面固定：原圖 → 遮罩 → 現行做法 → LaMa → LaMa（ONNX 512）→ 漫畫版（整頁三欄是原圖 → LaMa → 漫畫版；表格的做法列也照這個順序）。
- 找字來源寫「找字用首選（comic-text-and-bubble-detector）」「找字用 ctd（comic-text-detector）」；遮罩寫「整個框」「整個框再往外擴」
  「收緊到字的外接長方形」「只蓋筆畫」「ctd 給的文字遮罩（GPL 來源）」。程式裡的代號（box、ink、telea、mit…）只留在檔名與 JSON。
- 每頁頁首有白話說明：比什麼、每列是什麼、看哪裡、框與遮罩的顏色（洋紅＝遮罩、藍框＝找字框）、目前的來源與遮罩，以及「本來就不擦的字」
  （擬聲詞、招牌、標題、頁邊小註不翻所以沒擦；對話框裡的字由填底色的流程處理，這頁不擦）。

## 已知限制

- 顯示卡平常被別的程式佔 9～10 GB，量測時只剩 2～3 GB；LaMa fp32 大 crop／整頁時 reserved 會到 4 GB 以上，Windows 會借用系統記憶體，
  cuda 數字可能比獨佔時慢。每次量測前後的 nvidia-smi 佔用記在 `runs/*.json`。
- 殘字用首選找字模型當裁判，它本身有漏有誤；`stillInk` 依賴 ink_core，ink_core 錯的塊不準。
- 合成洞量的是「在沒字的地方補同形狀的洞」，和真的擦字（洞邊緣是字的反鋸齒）不完全一樣。
- 漫畫版沒跑它 pipeline 的 mask refinement 與 `clean_balloon_residue`（見上）。
- `ink`（只蓋筆畫）的已知弱點：細小的旁注假名（ruby）筆畫只有 1～2px，σ1.2 模糊後到底色的距離低於門檻，
  常有一部分沒進遮罩、補完還留著；字蓋在線條或圖形上時（圖表標籤、衣服線條），和字相連的線也會被當成筆畫一起擦掉。
- `bgClass` 是自動粗分，網點／線條／漸層的界線不準，實際要看圖。
