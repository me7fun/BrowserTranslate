# manga-inpaint-models：漫畫擦字（inpainting）模型比較的試驗腳本

漫畫翻譯五步管線（找字 → 讀字 → 翻譯 → 擦字 → 貼譯文）的第 4 步，把原文從圖上去掉並補回底下的畫面。
現行做法（`render/manga_render.py` 的 `_erase`）：框外一圈是單色就整片填色，否則只擦墨水再 `cv2.inpaint` TELEA 半徑 3。
框外、壓在網點／線條／彩色上的字，TELEA 會留補丁，所以比幾個 inpainting 模型。這個資料夾只放試驗腳本。

**只給開發用**：伺服器不載入、打包（`tools/make-release.js`）不收、不進產品路徑。樣本、模型檔、結果都在 repo 外。

| 檔 | 做什麼 |
|---|---|
| `targets.py` | 依找字來源（`--det ogkalu\|ctd`）挑要擦的框、量每塊的「底」特徵、列漏掉的參考塊 |
| `masks.py` | 每個 target 做六種遮罩（box／boxpad／tight／ink／ink2／ctd）、同頁聯集、挑合成洞位置、量遮罩外剩下的字 |
| `crops.py` | 分群、切 crop、縮放補邊、只貼回遮罩內像素、灰階後處理（純函式） |
| `run_inpaint.py` | 跑一個方法（TELEA／LaMa／LaMa-ONNX512／漫畫版兩種前處理）：輸出圖、計時、合成洞分數 |
| `metrics.py` | 殘字（重新找字）、小殘留、筆畫殘留、邊緣比、合成洞彙總、速度彙總 → `summary.json` |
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

### 漫畫版的兩種前處理（`mit`、`mit-pad`）

- `mit`（頁面欄名「漫畫版・照原程式」）：照上面第 5 點，直接呼叫它的 `_infer`——邊長用 `cv2.resize` **拉伸**到 8 的倍數再縮回，
  一塊圖做兩次重取樣，網點與細線容易糊。
- `mit-pad`（「漫畫版・補邊不拉伸」）：同一份權重、同一個模型物件（`load_lama_mpe` 載入），只把前處理換成和 LaMa 一樣：
  `crops.prepare` 往右下 reflect 補成 8 的倍數（長邊 > 1280 才縮），輸入 /255、洞內清 0，cuda 用 `torch.autocast(bf16)`，
  輸出 ×255 截斷成 uint8，裁回原尺寸。不呼叫它的 `_infer`。整頁模式長邊 > 2048 才縮。
- 兩個都標 GPL、只當比對。比兩者是為了分清楚「模型本身」和「它原程式的拉伸前處理」各自的影響。

## 用法

找字已定案用首選（`ogkalu`），主要結果看首選那份，遮罩主要看 `ink2`、`tight`（`ink`、`box`、`boxpad`、`ctd` 當對照）。
`--det ctd` 那份只當對照：只跑了第一輪的 TELEA、LaMa（顯示卡）、漫畫版（顯示卡），沒跑 LaMa（ONNX 512）與 CPU 計時，第二輪沒重跑；
下面的指令兩個來源都能跑全套，要補 ctd 那份就照跑。

第二輪（首選那份）重跑了 targets、masks、TELEA（CPU）、LaMa、mit、mit-pad（顯示卡），**LaMa（ONNX 512）與 CPU 的 LaMa／mit 沒重跑**：
它們的 `runs/*.json` 沒有 `targetKeys`／`masks`，`metrics.py`、`make_page.py` 就當作只涵蓋第一輪的集合 A、B 與五種遮罩
（`coverage`），其他塊與 `ink2` 那格顯示「這組沒跑」；合成洞 A、B 的位置兩輪相同（已核對），所以 ONNX 的合成洞分數仍可比。
計時遮罩第二輪改 `ink2`（`--time-mask`，預設 ink2；第一輪是 ink）。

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
  %PY% run_inpaint.py --set %R% --det %d --method mit-pad --device cuda --save --synthetic --whole %W%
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
- `set`：A＝主要參考塊 note 以 `free` 開頭；B＝參考答案沒有標框內外（或原圖是譯圖），只因被首選 text_free 框對上才進 R
  （B 裡參考答案標 `boxed` 的只有一塊）；C＝框內字填色試驗（`out/p34-boxed/<來源>/summary.json`）判成 `status=='inpaint'`
  （對話框裡但底是彩色或漸層、填底色不行）的框，已在 A／B 的不重複（記在 `R.Cdup`）。C 的 target 另記 `boxed`（status、spread、ringSrc…）。
- **missed**：R 塊被該來源 target 框聯集蓋住 < 50% 面積＝找字漏掉、擦不到。
- 估計字級 f＝sqrt(主要參考塊面積 ÷ 字數)×0.9，夾在 [8, 參考塊短邊]。
- 底的特徵：框外擴 max(2, round(0.3f)) 後再往外 max(3, round(0.5f)) 的一圈（扣掉同頁其他來源框）＝`render/manga_render.py` 的 `_ring_pixels` 取法。
  `solid`＝那圈灰階 ≥ 140 的像素 ≥ 20 個且 RGB 通道標準差最大值 < 18（`SOLID_SPREAD`）→ 現行做法會整片填色。
  另量 ringStd、sat（HSV 彩度）、dark（灰階 < 60 比例）、edge（Canny 50/150）、hf（灰階 − σ2 高斯模糊的絕對值平均）。
  另量 white（σ2 模糊灰階 ≥225 且模糊彩度 <40 的比例）。
  `bgClass` 依序：solid → color（彩度 ≥45）→ dark（≥0.5）→ white（≥0.6，白底夾著字或線）→ tone（hf ≥9 且 edge <0.35）→ lines（edge ≥0.12）→ gradient。
  只當篩選。color 排在 dark 前：深色彩色底（紅、藍）先算彩色。
  注意：`solid` 照 manga_render 的判法先扣掉墨水（灰階 < 140）才量，**黑白二值的網點（點夠黑）會被判成單色**（測試裡有這一條）。

## 遮罩（masks.py）

| 名稱 | 做法 |
|---|---|
| `box` | 來源框長方形 |
| `boxpad` | 來源框固定外擴 max(4, round(0.15f))。ctd 框貼字（約參考框 1.04 倍），box 可能蓋不住描邊與反鋸齒；首選框本來就鬆，**兩個來源用同一個值**以便對照 |
| `tight` | ink_core 外接長方形外擴 max(4, round(0.15f))，夾在框外擴 m＝max(4, round(0.25f)) 內；ink_core 空就退回 box |
| `ink` | 自己做的像素級字遮罩（見下），外擴 min(8, max(3, round(0.1f)))，再視邊界顏色最多多擴 3×2 px，夾在框外擴 m 內 |
| `ink2` | 第二輪的「只蓋筆畫（含標音與白邊）」，見下；限在別塊找字框外 |
| `ctd` | `raw/ctd-cuda/mask/<id>.png`（comic-text-detector 的 mask_refined，GPL 來源只當比對）限制在**來源框**外擴 8 px 內，再外擴 3 px |

ink_core（沒用任何模型；寬鬆授權下可直接搬進產品的候選）：

1. 視窗＝框外擴 m。三個候選前景：`bgdist`（σ1.2 模糊後每個像素到「視窗最外 2px 一圈 Lab 中位數」的距離，Otsu、下限 30）、
   `dark`（灰階 Otsu 以下）、`light`（灰階 Otsu 以上）。
2. 各自清理：8 連通元件，碰到視窗邊的丟掉（背景會碰、字通常不碰）；落在框內 < 60% 的丟掉；面積 < max(6, 0.02f²) 的小元件只有離大元件 0.25f 內才留。
3. 挑：留下面積佔框 1%～70% 的候選裡「內部比」（留下面積 ÷ 全部前景面積）最高的；bgdist 和最高的差 0.1 內就用 bgdist。都不合格退回 box（`fallback`）。
4. 描邊：三個候選裡不碰視窗邊、≥60% 在框內、離已選字 ≤ 2px、外接框不超出已選字外接框外擴 max(4, 0.3f) 的元件併進來。
5. 補洞：不連到視窗邊、面積 < (0.6f)² 的洞補起來。
6. 外擴：先 r；遮罩外 2px 那圈和 5～8px 那圈的顏色（模糊後 Lab 中位數）差 > max(12, 0.3×Otsu 門檻) 就再外擴 2px，最多 3 次（壓在白邊／光暈上時）。

ink2（第一輪 ink 漏標音小字、刪節號、白邊，第二輪加）：

1. 視窗＝框外擴 max(m, round(0.5f))。底＝ink_core，一半以上落在別塊找字框內的元件整個丟掉。
2. 小而完整的元件全收（不再要求離大字 0.25f 內）：σ1.0 灰階 top-hat（核 max(5, 0.35f)，黑字用 black-hat），≥40 算候選；
   元件峰值 ≥ max(70, 0.5×字上 top-hat p90)、不碰視窗邊、≥60% 在框外擴 2 內、長邊 ≤ 1.0f、不是細長線（長 ≥0.5f 且 ≥4×寬）、
   一半以上在別框的不收、和已收的字重疊的不另收。框外同類小元件密度 > 每 (0.5f)² 一個且 ≥5 個（網點）時，峰值門檻提到框外 p90＋20。
3. 外擴 r＝max(3, round(0.12f))；白邊：字比底暗且底 < 230 時，σ1.5 灰階 ≥ 底＋max(18, 0.35×(255−底)) 算像白邊（白字反過來）。
   離字 d px 那圈像白邊的比例 ≥0.5 的起點要在 d ≤ r＋2，之後第一個 < 0.5 的 d＝白邊寬，只把這寬度內連著的白邊長進來；
   一直到 max(6, 0.5f) 都像白邊＝字周圍本來就白（白紙），不加。
4. 補洞、外擴 1px、邊界顏色檢查（同 ink，最多 2×2px），扣掉別塊找字框。

每塊記面積、`coverCtd`（遮罩蓋住 ctd 原始遮罩的比例，ctd 遮罩限制在框外擴 8px、不外擴）、`extraVsCtd`（遮罩裡不在 ctd 遮罩外擴 3px 裡的比例）。
同頁重疊的框遮罩取聯集，不重複擦。
`leftPx`／`leftComps`（遮罩外剩下的字）：參考塊外擴 8px 內 ctd 文字遮罩∩和框外一圈平均色 RGB 最大差 > 48 的像素（`textPx`），
落在**同頁遮罩聯集**外的像素數與 ≥ 6px 的 8 連通元件數（ctd 只當量測參考）。

`tight` 比 `box` 大的塊不是 bug：首選框本來就貼字時，ink_core 外接長方形每邊再留 max(4, 0.15f) 就會超出框
（字級 170～260px 的塊每邊留 26～39px），而且 ink_core 的元件可以有 40% 在框外。

## crop 與貼回（crops.py，所有方法共用）

- 分群：遮罩聯集外擴 32px 後的 8 連通元件＝一群。crop＝群外接框每邊留 max(96, 長邊×1.0) px，夾在頁內。
- 模型看到的洞＝crop 裡整頁遮罩聯集的全部像素（別群的字也挖掉）；只貼回「這一群」的遮罩像素。
- 長邊 > 1280 才等比縮小（影像 INTER_AREA；遮罩 INTER_AREA 後 > 0 就算洞），再往右下 reflect 補成 8 的倍數；輸出裁回、INTER_CUBIC 放大回去。
- `telea`：crop 原解析度直接 `cv2.inpaint(…, 3, INPAINT_TELEA)`（不縮不補）。
- `lama-onnx512`：crop reflect 補成正方形 → 縮到 512（縮小 INTER_AREA、放大 INTER_CUBIC；遮罩縮小 INTER_AREA、放大 INTER_LINEAR，> 0 算洞）→ 補完 INTER_CUBIC 放回。
- `mit`：crop 原樣交給它的 `_infer`（inpainting_size=1280），它自己拉伸到 8 的倍數。
- `mit-pad`：和 lama 一樣用 `prepare` 補邊（見上「漫畫版的兩種前處理」）。
- 灰階後處理（第二輪起所有方法；`gray_fix`）：crop 的遮罩外各通道最大差（max−min）p90 ≤ 4 且 p99 ≤ 24 就當灰階頁，
  補出來的像素轉灰階（BT.601）三通道相同再貼回。p99 放到 24 是為了帶一點暖色的掃描頁（暗部偏色到 20）也算灰階；彩色頁不動。
  每個 crop 記 `gray`，每頁記 `grayCrops`。LaMa（ONNX 512）的舊結果沒有這一步。
- 貼回：遮罩內往內羽化 2px（alpha＝min(1, 到遮罩外的精確歐氏距離 ÷ 2)；最外一圈 0.5、往內 1）；**遮罩外一個像素都不變**，每頁 `assert_outside_unchanged` 斷言。
- 整頁送進去（`--whole`，3 頁、ink 遮罩）：lama 整頁不縮（補到 8 的倍數）、mit 照它的整頁流程（inpainting_size 2048）、
  mit-pad 長邊 > 2048 才縮再補邊、lama-onnx512 整頁補正方形縮 512、telea 原尺寸；也套灰階後處理。

## 輔助數字（metrics.py；只當輔助，畫質要看圖）

- `resid`：輸出整頁重新餵首選找字模型（`../manga-detect-models/run_ogkalu.py` 的 `TorchDetector`，不改它；**兩個來源都用它當裁判**），
  殘字範圍（target 框∪對上的參考塊外接框，外擴 8px）內 text_bubble／text_free 分數 ≥ 0.4、框面積 ≥ 50% 在範圍內的個數。原圖同樣算一次當對照。
- `maxScore`：和殘字範圍交集 ≥ 30% 偵測框面積的文字偵測最高分。
- `stillInk`：ink_core 像素裡輸出和原圖 RGB 最大差 < 24 的比例（字還在；遮罩沒蓋到的筆畫也算進來）。ink_core 本身錯的塊不準。
- `edge`：遮罩邊界 ±1px 的 Sobel 梯度平均 ÷ 遮罩外 5～10px 的梯度平均（限框外擴 24px；周圍梯度 < 1 不算）。
- `small`（小殘留，第二輪加；`resid` 量不到標音、刪節號、半個字）：參考塊外擴 8px 內「字的像素」
  （ctd 文字遮罩∩和框外一圈平均色 RGB 最大差 > 48∩亮度在字那一側——ink2 判的字比底暗就只算比底暗的，白邊不算）裡，
  輸出和原圖 RGB 最大差 < 24、**而且在輸出裡和周圍的底不同**（和輸出中值模糊（核 0.8f，7～101）RGB 最大差 > 48；
  黑描邊落在黑底上、字邊暗像素落在暗頭髮上擦完本來就是暗的，不算）的比例（`sameFrac`）與 ≥ 6px 的 8 連通元件數（`sameComps`）。彙總另列「有小殘留的塊數」（sameComps ≥ 1）、依集合分（`bySet`）。
- 只算該做法實際跑過的塊與遮罩（`coverage`，見「用法」）；合成洞另給 `r1` 組（只算 A、B 的洞，五個做法同一批）。
- 合成洞：每塊的 ink 形狀與 box 形狀，平移到同頁沒字的地方（footprint＝boxpad∪ink 外接框；外擴 8px 不碰 `raw/ogkalu-cuda` 分數 ≥0.2 的框、
  `raw/ctd-cuda` 的框與參考塊（各外擴 8px）；灰階標準差 ≥10、平均在 5～250；離原位置近的優先、步長 8px；每塊最多 2 個），
  補完和原圖比：洞內 RGB PSNR、灰階 SSIM（高斯 11×11 σ1.5、C1=(0.01·255)²、C2=(0.03·255)²，自己用 cv2 算）、
  高頻比（洞內 3×3 Laplacian 變異數 輸出÷原圖，原圖 < 1 不算）。依洞底下原圖的特徵分組。
- 速度（`run_inpaint.py` 寫進 `runs/<method>-<device>.json`）：同一行程、模型已載入、第一頁暖機一次後；每頁＝計時遮罩（第二輪 ink2、第一輪 ink）製作＋分群＋各 crop 推論＋貼回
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
out\p34-inpaint\<來源>\masks\<遮罩>\<id>.png 每頁遮罩聯集（core＝ink_core 聯集、core2＝ink2 的字聯集）
out\p34-inpaint\<來源>\pages\<方法>\<遮罩>\<id>.png   輸出整頁（whole-ink＝整頁送進去）
out\p34-inpaint\<來源>\synth\<方法>\…png    合成洞局部
out\p34-inpaint\<來源>\runs\<方法>-<裝置>.json、synth-<方法>.json
out\p34-inpaint\<來源>\summary.json         全部數字
out\p34-inpaint\<來源>\index.html、synth.html、view.html（原尺寸檢視）、img\
```

## 並排頁的呈現（make_page.py）

- 欄名一律白話、印在每格圖上方（不只表頭）：「原圖」「遮罩（洋紅＝要擦的範圍）」「現行做法（OpenCV 補）」「LaMa」「LaMa（ONNX 512）」
  「漫畫版・照原程式（GPL，只當比對）」「漫畫版・補邊不拉伸（GPL，只當比對）」。
- 欄的順序在所有頁面固定：原圖 → 遮罩 → 現行做法 → LaMa → LaMa（ONNX 512）→ 漫畫版・照原程式 → 漫畫版・補邊不拉伸
  （整頁四欄是原圖 → LaMa → 漫畫版・照原程式 → 漫畫版・補邊不拉伸；表格的做法列也照這個順序）。預設遮罩 ink2，可切換。
- 頁首先放「LaMa／漫畫版兩種」並列的重點表（殘字框、有小殘留的塊、合成洞），再放全表、依集合、合成洞、速度、遮罩、ink 對 ink2 逐塊表。
- 每列的開發用代號（找字類別、底的特徵值、ink 選了哪個候選、ink2 收了幾個小元件、白邊寬…）收在可展開的「細節」裡。
- 局部圖長邊 > 560 縮小的塊，每格多一個「原尺寸」連結（`view.html` 用 canvas 從整頁輸出裁原尺寸，遮罩格疊洋紅）。
- 速度表的執行緒欄寫白話（torch／onnxruntime／OpenCV 幾個），CPU 數字加註「受當時機器狀態影響」。
- 找字來源寫「找字用首選（comic-text-and-bubble-detector）」「找字用 ctd（comic-text-detector）」；遮罩寫「整個框」「整個框再往外擴」
  「收緊到字的外接長方形」「只蓋筆畫」「ctd 給的文字遮罩（GPL 來源）」。程式裡的代號（box、ink、telea、mit…）只留在檔名與 JSON。
- 每頁頁首有白話說明：比什麼、每列是什麼、看哪裡、框與遮罩的顏色（洋紅＝遮罩、藍框＝找字框）、目前的來源與遮罩，以及「本來就不擦的字」
  （擬聲詞、招牌、作品標題、頁邊的雜誌小註不翻所以不擦；四格小標題、頁邊人物介紹這類參考答案標要翻的有擦；
  對話框裡底是單色的字由填底色的流程處理，這頁不擦，底是彩色或漸層的（集合 C）在這頁擦）。

## 已知限制

- 顯示卡平常被別的程式佔 9～10 GB，量測時只剩 2～3 GB；LaMa fp32 大 crop／整頁時 reserved 會到 4 GB 以上，Windows 會借用系統記憶體，
  cuda 數字可能比獨佔時慢。每次量測前後的 nvidia-smi 佔用記在 `runs/*.json`。
- 殘字用首選找字模型當裁判，它本身有漏有誤；`stillInk` 依賴 ink_core，ink_core 錯的塊不準。
- 合成洞量的是「在沒字的地方補同形狀的洞」，和真的擦字（洞邊緣是字的反鋸齒）不完全一樣。
- 漫畫版沒跑它 pipeline 的 mask refinement 與 `clean_balloon_residue`（見上）。
- `ink2` 的已知弱點：字壓在頭髮、集中線、虛線上時，和字相連或在框內的細線仍會被當成字（擦掉一小段線）；
  格框切掉半個字的塊（字一半在框外）兩種遮罩都蓋不完；字級很大時外擴 r＝0.12f 會到 20px 以上，遮罩比字粗很多。
- 小殘留（`small`）用 ctd 文字遮罩當「字的像素」：ctd 漏標的小字量不到；網點底上，網點的點和字同色、擦完又補出點來，
  會被算成殘留（假的）；「底」用框外一圈平均色，框外一圈半黑半白時方向判斷會錯。數字只當線索，要看圖。
- CPU 計時受當時機器狀態影響，複核重量約快 1.6～2 倍；第二輪 CPU 只重量現行做法（OpenCV），LaMa、LaMa（ONNX 512）、漫畫版的 CPU 數字是第一輪的。
- `ink`（只蓋筆畫，第一輪）的已知弱點：細小的旁注假名（ruby）筆畫只有 1～2px，σ1.2 模糊後到底色的距離低於門檻，
  常有一部分沒進遮罩、補完還留著；字蓋在線條或圖形上時（圖表標籤、衣服線條），和字相連的線也會被當成筆畫一起擦掉。
- `bgClass` 是自動粗分，網點／線條／漸層的界線不準，實際要看圖。

## 漫畫版權重不用它的程式也能跑（給 P3-5 的重寫要點）

使用者定案：擦字用漫畫版權重（`lama_large_512px.ckpt`），不用 manga-image-translator 的 GPL 程式。下面是查到的事實（`arch_diff.py`、`swap_check.py` 的結果，加上讀它的模型定義檔確認的設定；不含它的程式碼）。

### 結構：和原版 LaMa 的 big-lama 完全一樣，不用重寫模型定義

- 兩份權重都是 989 個張量、51,057,179 個參數。去掉前綴後（big-lama.pt 是 `model.generator.model.`，漫畫版 `gen_state_dict` 是 `model.`），989 個 key 的名字與形狀全部相同；沒有只在一邊有的層，也沒有形狀不同的。數值 989 個都不同（重新訓練過）。
- 它的大模型設定就是 big-lama 的設定：輸入 4 通道（RGB＋遮罩）、輸出 3 通道、輸出接 sigmoid、殘差塊 18 個、開頭與下採樣的 global 比例 0、殘差塊的 global 比例 0.75、不開 LFU。沒有多的卷積、正規化或位置編碼（它另一個小模型才有文字位置編碼 MPE，這個大模型載入時關掉，權重檔裡也沒有那一組）。
- 所以做法是：載入 Apache-2.0 的 LaMa 網路（這裡用 `big-lama.pt` 這個 TorchScript 檔當網路），把漫畫版權重改名後 `load_state_dict` 進去：新 key＝`model.generator.` ＋ 原 key。
- 黑盒比對（`swap_check.py`，6 頁各一塊 512×640、合成洞、cuda、fp32）：這樣得到的輸出和「它的模型定義＋同一份權重」**完全相同**（浮點差最大 0，洞內洞外都是）。

### 不在權重裡、但會影響輸出的行為

| 項目 | 它原程式 | 這裡要用的 |
|---|---|---|
| 尺寸 | 長邊超過設定值才等比縮小；再把圖和遮罩用線性內插**拉伸**成 8 的倍數，補完縮回 | 不拉伸：往右下 reflect 補到 8 的倍數，補完裁回（`crops.prepare`／`restore`）。拉伸會把網點補糊 |
| 輸入圖 | RGB、除以 255 到 0–1；洞內先清 0 | 相同（`big-lama.pt` 的 TorchScript 自己會清洞並接上遮罩，餵原圖即可） |
| 遮罩 | 1＝洞；以 127（0.5）二值化；和圖接成第 4 個通道 | 相同 |
| 輸出 | sigmoid 後 0–1，乘 255 **截斷**成 8 位元 | 0–1 乘 255；用四捨五入或截斷都行，但要固定一種，比對時兩邊一致 |
| 貼回 | 洞內用模型輸出、洞外用原圖 | 只貼遮罩內並往內羽化 2 px（`crops.paste`） |
| 精度 | 顯示卡預設在 autocast 下跑（fp16 設定會改用 bf16）；CPU 用 fp32 | fp32 已驗過完全相同；要用 bf16 省顯存得另外量差多少（沒量） |

### P3-5 的驗收與停損

- 驗收：同一批 crop、同樣的補邊前處理、fp32，自己的載入方式對它原程式（repo 外的 clone 當黑盒）逐像素比對。容許誤差：8 位元輸出完全相同（`swap_check.py` 目前就是 0）；改用 bf16 的話先量出差距再定容許值。
- 停損（使用者明說）：重寫做滿一天比對還沒過，就停下來把當時的成果給使用者看（差多少、差在哪幾類圖、並排圖、估計還要多久），列成待決策，由使用者決定繼續或改用 LaMa；不准自己改回 LaMa。
- 漫畫版權重檔的授權有兩種說法：模型卡寫 MIT，GitHub 的 dmMaze 在 issue 回覆說是 Apache-2.0；兩種並列在 `THIRD-PARTY.md`。
- 還要定的：權重怎麼發——裝的時候下載兩個檔（`big-lama.pt` 當網路＋漫畫版權重，各約 205 MB）在使用者電腦上換權重；或用 Apache 的 LaMa 模型定義程式直接建網路，就只需要漫畫版權重一個檔。

用法：

```
python arch_diff.py <big-lama.pt> <lama_large_512px.ckpt> --out <結果.json>
python swap_check.py --root <樣本根> --device cuda
```
