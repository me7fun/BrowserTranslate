# manga-compare：漫畫翻譯換本機模型時的比較工具

漫畫翻譯是五步管線（找字 → 讀字 → 翻譯 → 擦字 → 貼譯文）。要比較多個本機模型（找字、讀字、擦字各有幾個候選）時，
各模型把輸出寫成同一種**結果檔**，再用這裡的工具算分、出原圖與結果的並排頁。

**只給開發用**：伺服器不 require 這個資料夾，打包（`tools/make-release.js`）也不收。樣本是有著作權的漫畫頁，
放在 repo 外的樣本集資料夾，絕不複製進 repo。

| 檔 | 做什麼 |
|---|---|
| `score.js` | 純函式：格式檢查、找字與讀字算分、彙總分組、兩個 run 比較、合成候選框、PNG／JPEG 檔頭（測試 require 這支） |
| `cli.js` | 指令入口：讀寫樣本集、印表 |
| `page.js` | 並排頁產生器（單一靜態 `index.html`） |
| `mark.py` | 標號圖（PIL 畫框與編號），由 `cli.js mark` 呼叫 |

測試：`yakuru/test/manga-compare.test.js`（只用自編小資料）。

## 樣本集資料夾

```
<樣本根目錄>\
  pages.json                  樣本清單（只讀；別的流程會往裡面追加新頁）
  pages\<id>.png|jpg          原圖
  ref\<id>.json               參考答案
  runs\<run 名稱>\<id>.json    某個模型／方法對某頁的結果檔
  runs\<run 名稱>\img\<id>.png 選用：那個方法產出的結果圖（擦字後或貼字後）
  out\<名稱>\index.html        並排頁；同資料夾的 score.json 是算分結果
  marked\<名稱>\<id>.jpg       標號圖
  ref-draft\<名稱>\<id>.json   合成的候選框（參考答案草稿）
```

`pages.json`：`{ "version": 1, "pages": [ … ] }`，每頁：

| 欄位 | 說明 |
|---|---|
| `id` | 頁 id，也是各資料夾裡的檔名（不能有 `\ / : * ? " < > \|`） |
| `file` | 原圖相對於根目錄的路徑（例 `pages/L548.png`） |
| `w`、`h` | 原圖寬高（`list` 會對檔頭核對） |
| `set` | 樣本批次（例 `old10`、`new`）；`--only` 用它篩 |
| `site`、`work` | 來源網站、作品（可為 null） |
| `genre` | `shounen`／`shoujo`／`seinen`／`yonkoma`／null |
| `tags` | 自由字串陣列，例 `dark` 黑底、`tone` 網點多、`color` 彩色、`sfx` 擬聲多、`unboxed` 框外字、`translated-source` 原圖其實是譯圖 |
| `sha256` | 原圖檔案的 SHA-256（`list` 會核對） |
| `captured`、`source`、`note` | 取得日、出處、備註 |

沒列的欄位照收不報錯；`genre: null` 在分組裡算「(無)」。

## 結果檔格式（`runs/<run>/<id>.json`）

```json
{ "page": "<id>", "run": "<run 名稱>", "step": "detect|ocr|inpaint|render|full",
  "model": "自由字串", "ms": 123,
  "blocks": [ { "id": 1, "box": [x0, y0, x1, y1], "kind": "bubble", "dir": "v", "score": 0.93, "text": "讀到的字" } ],
  "image": "img/<id>.png", "note": "" }
```

- 必填只有 `page` 與 `blocks[].box`（沒找到字就給 `"blocks": []`）。
- `box` 是原圖像素座標，左上含、右下不含，整數或小數都收；右下要大於左上、不能是負數。
- `blocks[].id` 可省略（依序補 1、2、3…）；有給就不能重複。
- `text` 只有讀字步驟才有；一頁裡任何一個框帶 `text`，這頁就算讀字分。
- `ms` 是這頁的耗時（彙總取中位數與 p90）。`image` 是相對於 `runs/<run>/` 的路徑（用 `/`、不能有 `..`）。
- `note` 自由備註（例如現行找字判成不是漫畫時寫 `manga=false why=…`）。

## 參考答案格式（`ref/<id>.json`）

```json
{ "page": "<id>", "source": "claude|human|old-trial", "blocks": [
   { "id": 1, "box": [x0, y0, x1, y1], "kind": "say|narr|card|sfx|hand|title|sign|note",
     "translate": true, "text": "參考原文；不知道就 null", "note": "" } ],
  "notes": "" }
```

- `translate: true`＝該被找到、該讀、該翻的塊。
- `translate: false`＝中性塊（擬聲、招牌、手寫旁註…）：被框到不算多框、沒框到不算漏。
- `text: null` 的塊只參與找字算分、不參與讀字算分。
- `id` 必填、不重複。`ref-draft/` 的草稿 `source` 是 `draft`，`translate`／`text`／`kind` 是 null，每塊另帶 `from`（哪些 run 有這個框）。

## 算分規則

門檻都是 `score.js` 開頭的具名常數。比門檻時容許 1e-9 的浮點誤差（「剛好等於門檻」算達到）。

| 常數 | 值 | 用在哪 |
|---|---|---|
| `FOUND_COVER` | 0.5 | 參考塊「找到」：和它相交的所有框的聯集蓋住它面積的比例 ≥ 0.5（沿用舊試驗「候選框蓋住真值框面積一半以上」） |
| `SPLIT_COVER` | 0.2 | split：一個參考塊被 ≥2 個框各自蓋住 ≥ 20% |
| `MERGE_COVER` | 0.5 | merged：一個框同時蓋住 ≥2 個該翻的參考塊、每塊各 ≥ 50% |
| `EXTRA_COVER` | 0.2 | extra：框的面積被所有參考塊（含中性塊）的聯集蓋住 < 20% |
| `MATCH_COVER` | 0.2 | 讀字配對：參考塊對到所有蓋住它 ≥ 20% 的框 |
| `UNION_IOU` | 0.5 | union：兩個框 IoU ≥ 0.5 視為同一塊 |
| `CLOSE_PP` | 2 | 兩個 run 的錯字率差 ≤ 2 個百分點＝「差不多」 |

「蓋住」一律是面積比例：`cover(ref, det)`＝交集面積／ref 面積。聯集面積重疊只算一次。

### 找字（一頁的 ref 對一個 run）

- 每個 `translate: true` 的參考塊：`found` 或 `missed`。另外列出分塊問題 `split`、`merged`（不影響 found 計數）。
- 每個 run 的框：`extra`（框的地方不是任何已知的字）、`neutral`（不是 extra，但該翻的參考塊聯集蓋住它 < 20%，也就是主要框到中性塊）、其餘是 `hit`。
  一個比參考塊大很多的框即使「找到」了那塊，只要參考塊佔它不到 20% 也算 extra（框太大、擦字會擦到畫）。
- 一頁輸出 `{ refN, found, missed, split, merged, extra, neutral, hit, recall, detN, covers }`；`merged` 是 `[[框 id, [參考塊 id…]]…]`。
- 沒有參考答案的頁：`{ noRef: true, detN }`，不計入總分（並排頁照樣顯示）。

### 讀字

- 一個參考塊（`translate: true` 且 `text` 非 null）對到所有蓋住它 ≥ 20% 的框，照閱讀順序把那些框的 `text` 接起來比；沒對到任何框＝漏塊。
- 閱讀順序（直書）：框中心 x 大的在前；中心 x 差小於「這頁 run 所有框的框寬中位數的一半」視為同一欄，欄內 y 小的在前。
- 正規化（`normalizeText`，比字前兩邊都做）：
  1. Unicode NFKC（全形英數與驚嘆問號變半形、半形片假名變全形；`…` 會拆成 `...`、`‥` 拆成 `..`）
  2. 去掉所有空白與換行
  3. 連續 2 個以上的 `.` 或 `・`（含上一步拆出來的點）統一成一個 `…`
  4. 波浪號 `〜`、`～`（NFKC 後是 `~`）統一成 `〜`
  5. 長音與橫線 `ー`、`―`、`—`、`－`（NFKC 後是 `-`）統一成 `ー`
  6. 其餘不動：平假名片假名不互轉、不去標點
- 每塊算 Levenshtein 編輯距離（以 Unicode 字元為單位，代理對算一個字）。
- 錯字率 CER＝Σ編輯距離／Σ參考字數；漏塊的編輯距離＝參考字數。另報漏塊數、扣掉漏塊後的 CER、整塊全對率（編輯距離 0 的塊／算讀字的塊）。
- 一頁輸出 `{ blocks: [{ refId, ref, got, dist, len, missing }], n, chars, errors, cer, cerFound, missingBlocks, exact, exactRate }`。

### 彙總與比較

- 每個 run 的全體合計：找字只合計有參考答案的頁；讀字只合計有算讀字的頁；`ms` 取中位數與 p90（最近序位法）。
- 缺頁（這個 run 沒有那頁的結果檔，或結果檔格式不對）單獨列出、不算分——看彙總時先確認缺頁是 0，不然少跑難頁的 run 會顯得比較好。
- 分組：依 `set`、`genre`、每個 tag（一頁有多個 tag 就各算一次；沒有 tag 算「(無)」）。
- 兩個 run 且 `--step ocr`：CER 差（B − A，百分點）≤ `CLOSE_PP` 判「差不多」，否則 CER 低的較好。

## 指令

在 `yakuru` 資料夾執行：`node tools/manga-compare/cli.js <指令> --set <樣本根目錄> [選項]`。
參數錯誤印用法並以結束碼 2 結束；檢查出問題（壞檔、缺檔、跑失敗）以結束碼 1 結束。
run 與輸出名稱只能用英數字與 `. _ -`。

### list

清點與檢查：總頁數、各 set／genre／tag 頁數、每頁尺寸；核對檔案存在、sha256、圖的實際寬高（自己讀 PNG／JPEG 檔頭）、id 不重複、參考答案在不在與格式。

```
node tools/manga-compare/cli.js list --set C:\path\to\manga-local
```

### detect-current

對每頁跑現行找字（`render/manga_detect.py`，和伺服器同一支腳本、同樣的 stdin 一行 JSON 協定與 `-I -B` 參數；只呼叫、不改它），
寫 `runs/<run>/<id>.json`（`step: "detect"`、`model`＝偵測回的版本、`ms`＝整個子行程耗時）。判成不是漫畫的頁也寫，`blocks` 空陣列並帶 `note`。
Python 預設 `%LOCALAPPDATA%\Yakuru\whisper-venv\Scripts\python.exe`，可用 `--python` 覆寫。

```
node tools/manga-compare/cli.js detect-current --set C:\path\to\manga-local --only old10 [--run current-detect]
```

### score

印彙總表（找字；`--step ocr` 時加讀字）、依 set／genre／tag 的分組表、每頁一行。`--out` 時寫 `out/<名稱>/score.json`。

```
node tools/manga-compare/cli.js score --set C:\path\to\manga-local --runs current-detect --only old10 --out old10-current
node tools/manga-compare/cli.js score --set C:\path\to\manga-local --runs ocr-a,ocr-b --step ocr
```

### page

產生並排頁 `out/<名稱>/index.html` 與同一份 `score.json`。頁面是靜態 HTML，不連網；圖片用相對路徑引用樣本集裡的原圖與結果圖，所以要從樣本集裡直接開。
有彙總表、分組表、依 set／genre／tag 篩頁、只看有問題的頁、顯示／隱藏框；每頁一張卡，參考欄＋每個 run 一欄（有結果圖再多一欄），卡片底下有逐塊比對表。
框的顏色：參考——該翻綠、中性灰虛線、被任一 run 漏掉的紅色粗框；run——框到該翻的藍、框到中性塊的灰、extra 橘。

```
node tools/manga-compare/cli.js page --set C:\path\to\manga-local --runs current-detect,new-detect --out detect-vs
```

### mark

把框畫上編號，輸出 `marked/<名稱>/<id>.jpg`。`--from` 可以是 run 名稱、`ref`、或 `ref-draft/<名稱>`。框線紅色（參考答案的中性塊藍色），編號在框外左上、白底。

```
node tools/manga-compare/cli.js mark --set C:\path\to\manga-local --from ref-draft/new-batch --out new-batch
```

### union

把多個 run 的框合成候選清單 `ref-draft/<名稱>/<id>.json`：IoU ≥ 0.5 的框視為同一塊（取聯集外框），其餘各自一塊，依閱讀順序重編 id。

```
node tools/manga-compare/cli.js union --set C:\path\to\manga-local --runs current-detect,new-detect --out new-batch --only new
```

## 新模型怎麼接

1. 讓模型對樣本集的每頁跑一次（自己的腳本，放在試驗分支或 repo 外）。
2. 每頁寫一個結果檔到 `runs/<run 名稱>/<id>.json`（格式見上；找字至少要 `page` 與 `blocks[].box`，讀字每個框再帶 `text`，擦字／貼字把結果圖放 `runs/<run 名稱>/img/` 並在 `image` 指過去）。`ms` 記這頁耗時。
3. `score --runs current-detect,<run 名稱>` 看數字；先確認「缺頁」是 0。
4. `page --runs current-detect,<run 名稱> --out <名稱>` 出並排頁，用瀏覽器開 `out/<名稱>/index.html` 逐頁看。

## 新頁的參考答案怎麼產生

1. `union --runs <幾個找字 run> --out <批次名> --only new`：合成候選框（`ref-draft/<批次名>/`）。
2. `mark --from ref-draft/<批次名> --out <批次名>`：出標號圖。
3. 把標號圖給 Claude 讀：每個編號的原文、該不該翻（台詞／旁白／字卡 vs 擬聲／招牌／手寫旁註）、有沒有漏框的字。
4. 人看標號圖確認，修框、補漏掉的字、刪不是字的框。
5. 寫成 `ref/<id>.json`（`source` 填 `claude` 或 `human`，`translate` 一定要是 true／false）；`list` 會檢查格式。
