# manga-local-check：漫畫本機翻譯 worker 的開發用檢查

產品程式 `render/mangalocal/` 對 repo 外樣本的檢查腳本（計畫 `plans/yakuru-manga-local.md`）。
**只給開發用**：伺服器不載入、打包不收、不進 `npm test`；要 torch（試驗 venv）與 repo 外的樣本根。
只 import 產品模組，不 import `tools/` 的試驗腳本。

共通路徑（repo 外）：

```
set PY=C:\Work\SideProject\yakuru-image-samples\manga-local-venv\Scripts\python.exe
set SET=C:\Work\SideProject\yakuru-image-samples\manga-local
```

## detect_check.py：找字＋框規則＋分類

對 56 頁跑產品的 `detect.Detector.detect` → `boxes.merge_candidates` → `boxes.tighten` → `boxes.dedupe_nested`，
寫成 manga-compare 的結果檔，和試驗 run 對數；再跑分塊與分類，對參考答案算誤擋與漏擋。

```
%PY% -I -B detect_check.py equiv  --set %SET% [--pages id1,id2] [--raw p32-tiles2x2-cuda-v2]
%PY% -I -B detect_check.py detect --set %SET% --device cuda [--overwrite]
%PY% -I -B detect_check.py found  --set %SET% --runs p32-free-best,p35-detect [--ref-dir <資料夾>] [--out <名稱>]
%PY% -I -B detect_check.py blocks --set %SET% [--ocr-run p33-mangaocr-best] [--draw id1,id2]
%PY% -I -B detect_check.py time   --set %SET% --device cuda|cpu [--pages …] [--repeat 3]
```

| 子指令 | 做什麼 | 寫到哪 |
|---|---|---|
| `equiv` | 前處理和 transformers 的 `RTDetrImageProcessorPil` 逐像素比；`detect()` 的整頁框／切塊框和試驗 raw 逐框比（IoU、分數差） | 只印 |
| `detect` | 每頁 detect → 補漏去重＋收緊（去重前）與再套疊去重兩個 run；印補漏去重各規則丟幾個、②每次觸發的頁與框 | `out\p35-detect-raw\<id>.json`（detect 原樣）、`out\p35-detect-raw\_merge.json`、`runs\p35-detect\`、`runs\p35-detect-dedupe\` |
| `found` | 兩個 run 逐頁算「找到」（相交框聯集蓋住參考塊 ≥ 50%，同 manga-compare）、框外該翻（ref `note` 以 `free` 開頭）、沒對到參考塊的框、框到中性塊，列兩個 run 逐頁框的差異（IoU ≥ 0.9 算同一框） | `--out` 時 `out\<名稱>\found.json` |
| `blocks` | 讀 `out\p35-detect-raw` → `build_blocks` → 讀字結果依字框 IoU ≥ 0.5 對回（對不回當空字串）→ `classify`；算塊數、「一個參考塊被拆成幾塊」、各 skip 數、誤擋、漏擋、方向對參考答案；`--draw` 的頁畫框存圖 | `out\p35-blocks\summary.json`、`blocks.json`、`<id>.jpg` |
| `time` | 模型載入後、第一頁暖機一次；每頁 detect＋build_blocks 跑 `--repeat` 次取中位數（不含讀圖） | 只印 |

- 畫框圖：藍＝框內字（`kind:'bubble'`）、綠＝框外字（`free`）、紅＝被 skip；淡藍細框＝所在的 bubble 框；
  標籤 `id kind方向 f字級 [skip] [n相連的id]`（`bv`＝框內直排、`fh`＝框外橫排）。
- 誤擋＝塊主要落在（交集面積最大、≥ 塊面積 20%）該翻參考塊上卻被 skip；漏擋＝中性參考塊（擬聲、招牌…）被沒 skip 的塊框到。
  只有符號的台詞（「！」「……」）照計畫規定由 `empty` 擋、原樣留著，另外列數。
- 參考答案 `ref\` 已寫回 P3-3 的修正（修前備份 `ref-before-p33-fix\`）：框外該翻的分母從 55 變成 61。和知識頁的數字（53／55）比要加
  `--ref-dir <樣本根>\ref-before-p33-fix`。
- `manga-compare` 的 `score` 也可直接比：`node tools/manga-compare/cli.js score --set %SET% --runs p32-free-best,p35-detect,p35-detect-dedupe --step detect`。

### 結果（2026-12-18，RTX 顯示卡、56 頁）

- `equiv`：前處理和 `RTDetrImageProcessorPil` 逐像素相同（最大差 0）；整頁框、切塊框和試驗 raw `p32-tiles2x2-cuda-v2` 逐框相同（IoU 1、分數差 0）。
- `p35-detect`（去重前）和 `p32-free-best` 逐頁逐框相同（差異 0 頁）：全部該翻 434／438、框外該翻 53／55（舊 ref；新 ref 59／61）、
  沒對到參考塊的框 19、框到中性塊 73。補漏去重：①丟 527、③丟 15、④丟 9；②觸發 0 次（這條在 56 頁沒驗到）。
- `p35-detect-dedupe`：框 537 → 529，找到數不變，split 10 → 5、merged 4 → 2（manga-compare）。
- 分塊＋分類（讀字用 `p33-mangaocr-best`，529 個字框全部對回）：529 字框 → 524 塊；該翻參考塊 438 個裡被 1 塊蓋住 425、
  拆成 2 塊 4、沒有主要歸屬的塊 9（含找不到的 4）；skip：empty 15、runaway 0、pageno 3、margin 4、sfx 20。
  誤擋 11（其中 5 是只有「！」「……」的台詞，計畫規定擋；6 是大字手寫旁註與「つづく」被 sfx 擋）；
  中性參考塊 176 個裡被塊框到 68、其中沒擋 46（招牌 16、擬聲 17、頁邊註 9、標題 3、手寫 1）。
  方向對參考答案 407／411。
- 速度（`time`，10 頁各 3 次取中位數，顯示卡空閒時）：cuda 每頁 detect＋build_blocks 中位數 0.30 秒（最大 0.37）；
  cpu 4.2 秒（最大 5.1）。
