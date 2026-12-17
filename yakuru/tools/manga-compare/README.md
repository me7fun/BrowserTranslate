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
  runs\<run 名稱>\run.json     選填：這個 run 的說明檔（模型、裝置、載入時間、ms 的量法）
  runs\<run 名稱>\img\<id>.png 選用：那個方法產出的結果圖（擦字後或貼字後）
  out\<名稱>\index.html        並排頁；同資料夾的 score.json 是算分結果
  marked\<名稱>\<id>.jpg       標號圖
  ref-draft\<名稱>\<id>.json   合成的候選框（參考答案草稿）
```

`pages.json`：`{ "version": 1, "pages": [ … ] }`，每頁：

| 欄位 | 說明 |
|---|---|
| `id` | 頁 id，也是各資料夾裡的檔名（不能有 `\ / : * ? " < > \|`、不能重複、不能叫 `run`——和 `run.json` 撞名） |
| `file` | 原圖相對於根目錄的路徑（例 `pages/L548.png`）：只能用 `/`，不能是絕對路徑、不能有 `..` |
| `w`、`h` | 原圖寬高（`list` 會對檔頭核對） |
| `set` | 樣本批次（例 `old10`、`new`）；`--only` 用它篩 |
| `site`、`work` | 來源網站、作品（可為 null） |
| `genre` | `shounen`／`shoujo`／`seinen`／`yonkoma`／null |
| `tags` | 自由字串陣列，例 `dark` 黑底、`tone` 網點多、`color` 彩色、`sfx` 擬聲多、`unboxed` 框外字、`translated-source` 原圖其實是譯圖 |
| `sha256` | 原圖檔案的 SHA-256（`list` 會核對） |
| `captured`、`source`、`note` | 取得日、出處、備註 |

沒列的欄位照收不報錯；`genre: null` 在分組裡算「(無)」。
`score`、`page`、`detect-current`、`mark`、`union` 開頭都先做基本檢查（id 格式、id 重複、`file` 的三種寫法），有問題就印出、以結束碼 1 結束，不算分也不寫檔；`list` 把同樣的問題逐頁列出（結束碼 1）。

## 結果檔格式（`runs/<run>/<id>.json`）

```json
{ "page": "<id>", "run": "<run 名稱>", "step": "detect|ocr|inpaint|render|full",
  "model": "自由字串", "ms": 123,
  "blocks": [ { "id": 1, "box": [x0, y0, x1, y1], "kind": "bubble", "dir": "v", "score": 0.93, "text": "讀到的字" } ],
  "image": "img/<id>.png", "note": "" }
```

- 必填只有 `page` 與 `blocks[].box`（沒找到字就給 `"blocks": []`）。
- `box` 是原圖像素座標，左上含、右下不含，整數或小數都收；右下要大於左上、不能是負數。
- `blocks[].id` 要嘛全部給（不能重複），要嘛全部省略（依序補 1、2、3…）；**部分給、部分省略算格式錯**（補號會和給的號撞）。
- `text`：讀字步驟每個框都帶；**框找到了但沒讀到字寫 `""`**（省略 `text` 在讀字算分時也當 `""`，不會被跳過）。
  讀出來的字要先去掉振假名（標音小字）再寫，參考原文不含振假名。
- `dir`：`"v"` 直書（預設）或 `"h"` 橫書，影響讀字時框的接字順序（見「讀字」）。
- `ms`：這一頁的處理時間（彙總取中位數與 p90）。**含不含行程啟動、模型載入，各 run 可能不同**——量法寫在 `run.json` 的 `msNote`，比耗時前先看。
- `image` 是相對於 `runs/<run>/` 的路徑（用 `/`、不能有 `..`）。
- `note` 自由備註（例如現行找字判成不是漫畫時寫 `manga=false why=…`）。
- `step`、`run`、`model` 只是註記：算不算讀字由 `--step` 決定（見「彙總與比較」），run 名稱一律以資料夾名為準。

### run 說明檔（`runs/<run>/run.json`，選填）

```json
{ "model": "模型名與版本", "device": "cpu|cuda", "loadMs": 1234, "msNote": "ms 的量法", "note": "" }
```

- 全部欄位選填；`device` 只收 `cpu`／`cuda`，`loadMs`（模型載入耗時）要是非負數字。格式不對時當成沒有說明檔並印「注意」（結束碼 1）。
- `score` 的彙總與並排頁的彙總表顯示每個 run 的 `msNote`，沒有就顯示「未說明」。
- `detect-current` 自動寫這個檔（`msNote`：「每頁一個 Python 行程，含行程啟動」）。

## 參考答案格式（`ref/<id>.json`）

```json
{ "page": "<id>", "source": "claude|human|old-trial", "blocks": [
   { "id": 1, "box": [x0, y0, x1, y1], "kind": "say|narr|card|sfx|hand|title|sign|note",
     "translate": true, "text": "參考原文；不知道就 null", "dir": "v", "note": "" } ],
  "notes": "" }
```

- `translate: true`＝該被找到、該讀、該翻的塊。
- `translate: false`＝中性塊（擬聲、招牌、手寫旁註…）：被框到不算多框、沒框到不算漏。
- `text: null` 的塊只參與找字算分；讀字時它所在的整個群組不計分（列為「不計群組」）。
- 參考原文**不含振假名**（標音小字）；模型若會讀出振假名，要在寫結果檔前去掉。
- `dir` 選填（`v`／`h`），用在讀字時參考塊的接字順序。
- `id` 必填、不重複。`ref-draft/` 的草稿 `source` 是 `draft`，`translate`／`text`／`kind` 是 null，每塊另帶 `from`（哪些 run 有這個框）。

## 算分規則

門檻都是 `score.js` 開頭的具名常數。比門檻時容許 1e-9 的浮點誤差（「剛好等於門檻」算達到）。

| 常數 | 值 | 用在哪 |
|---|---|---|
| `FOUND_COVER` | 0.5 | 參考塊「找到」：和它相交的所有框的聯集蓋住它面積的比例 ≥ 0.5（沿用舊試驗「候選框蓋住真值框面積一半以上」） |
| `PARTIAL_COVER` | 0.2 | 參考塊「部分找到」：不到 found，但相交框的聯集蓋住它 ≥ 20%，而且有框自己面積 ≥ `OWN_COVER` 落在這塊裡 |
| `OWN_COVER` | 0.5 | 「框自己的面積有多少落在某塊裡」的門檻：partial、讀字配對、框主要落在中性塊上 |
| `SPLIT_COVER` | 0.2 | split：主要歸屬一個參考塊（和它交集面積最大）的框有 ≥2 個、各自蓋住它 ≥ 20% |
| `MERGE_COVER` | 0.5 | merged：一個框同時蓋住 ≥2 個該翻的參考塊、每塊各 ≥ 50% |
| `EXTRA_COVER` | 0.2 | extra：框的面積被所有參考塊（含中性塊）的聯集蓋住 < 20% |
| `MATCH_COVER` | 0.2 | 讀字配對：框蓋住參考塊 ≥ 20%（或框自己面積 ≥ `OWN_COVER` 在這塊裡）就連成同一群 |
| `UNION_IOU` | 0.5 | union：兩個框 IoU ≥ 0.5 視為同一塊 |
| `CLOSE_PP` | 2 | 兩個 run 的錯字率差 ≤ 2 個百分點＝「差不多」 |

「蓋住」一律是面積比例：`cover(ref, det)`＝交集面積／ref 面積；「框自己面積在塊裡」＝交集面積／框面積。聯集面積重疊只算一次。

**不變量**（測試鎖住）：把參考答案原封不動當 run（框、字、方向照抄）→ 找字全 found、沒有 partial／split／merged／extra，讀字 CER 0、全對率 100%。

### 找字（一頁的 ref 對一個 run）

- 每個 `translate: true` 的參考塊是三種之一：
  - `found`：相交框的聯集覆蓋率 ≥ 0.5。
  - `partial`：不到 found，但有框「自己面積 ≥ 0.5 落在這塊裡」，而且相交框的聯集覆蓋率 ≥ 0.2。
    **partial 要看圖判斷**：可能是「參考框比字寬鬆、框緊貼著字」（其實框到了；舊規則留下的參考框常這樣），也可能是「只框到一部分字」。
  - `missed`：其餘。
- 嚴 recall＝found／應找；寬 recall＝（found＋partial）／應找。兩個都報，表頭寫清楚。
- 分塊問題（不影響 found 計數）：
  - `split`：只計「主要歸屬這個參考塊」的框（框和各該翻參考塊的**交集面積**中，和這塊最大；並列最大就都算）——這種框 ≥ 2 個、且各蓋住它 ≥ 20%。鄰塊的框沾到邊不算。
    用交集面積、不用覆蓋比例：小鄰塊被框沾到一點，比例就很高，用比例會把大塊的框搶走、該報的 split 報不出來。
  - `merged`：一個框同時蓋住 ≥ 2 個該翻的參考塊、每塊各 ≥ 50%。
- 每個 run 的框：`extra`（框的地方不是任何已知的字）、`neutral`（不是 extra，但該翻的參考塊聯集蓋住它 < 20%，也就是主要框到中性塊）、其餘是 `hit`。
  一個比參考塊大很多的框即使「找到」了那塊，只要參考塊佔它不到 20% 也算 extra（框太大、擦字會擦到畫）。
- **recall 要和多框、merged 一起看**：整頁一個大框仍會得到高 recall（那個框多半同時是 extra 或 merged）。
- 一頁輸出 `{ refN, found, partial, missed, split, merged, extra, neutral, hit, recall, recallLoose, detN, covers }`；
  `found` 是個數，`partial`／`missed` 等是 id 陣列，`merged` 是 `[[框 id, [參考塊 id…]]…]`。
- 沒有參考答案的頁：`{ noRef: true, detN }`，不計入總分（並排頁照樣顯示）。

### 讀字（以「群組」為單位）

- **配對成群組**：參考塊（`translate: true`）和 run 的框之間，滿足「框蓋住參考塊 ≥ 20%」**或**「框自己面積 ≥ 50% 在這個參考塊裡」就連一條邊；
  一個框連到多個參考塊就都連。取連通分量當「群組」。這樣：
  - 一個框蓋兩個參考塊（字讀成一串）→ 兩塊併成一群、字接起來比，不會兩邊各算錯。
  - 一個泡泡每行一個框（每框只蓋 10–20%）→ 每個框整個都在參考塊裡，全部連進來。
  - 參考框彼此重疊時，被重疊到的兩塊會併成一群（參考文字也接起來比）。
- 中性塊（`translate: false`）不進群組；**框主要落在中性塊上**（框面積 ≥ 50% 在中性塊裡，而且和中性塊的最佳 IoU 高於和該翻塊的最佳 IoU）的框不參與讀字，不會被拉進旁邊該翻的群。只連到中性塊、或沒連到任何參考塊的框也不參與。
- 每個群組：參考文字＝群內參考塊照閱讀順序接起來；讀到的字＝群內框照閱讀順序接起 `text`（框沒有 `text` 當空字串）；兩者正規化後算編輯距離。
- 群內任何一個參考塊 `text` 是 null（或整群參考字數是 0）→ 整群不計分（列在「不計群組」）。沒連到任何框的參考塊＝漏塊（自己一群，編輯距離＝參考字數）。
- 閱讀順序（群內參考塊、群內框各自排）：
  - 預設直書：框中心 x 大的在前；中心 x 差小於「**這一群**的框寬中位數的一半」視為同一欄，欄內 y 小的在前。
  - 一群裡的參考塊（或框）**全部**帶 `dir: "h"` → 橫書：中心 y 差小於「這一群的框高中位數的一半」視為同一列，列由上到下、列內由左到右。
  - 限制：直書與橫書混在同一群時照直書排；欄（列）是用「和本欄第一個框的中心差」分的，歪斜很大、或大小差很多的框可能分錯欄；四格漫畫的格子順序不在這裡處理（每格的字通常各自一群）。
- 正規化（`normalizeText`，比字前兩邊都做）：
  1. Unicode NFKC（全形英數與驚嘆問號變半形、半形片假名變全形；`…` 會拆成 `...`、`‥` 拆成 `..`）
  2. 去掉所有空白與換行、零寬字元與軟連字號（U+200B–U+200D、U+2060、U+FEFF、U+00AD）
  3. 連續 2 個以上的 `.` 或 `・`（含上一步拆出來的點）統一成一個 `…`
  4. 波浪號 `〜`、`～`（NFKC 後是 `~`）統一成 `〜`
  5. 長音與橫線 `ー`、`―`、`—`、`–`、`─`、`－`（NFKC 後是 `-`）、`‐`（U+2010；NFKC 也把 U+2011 變成它）、`−`（U+2212 減號）統一成 `ー`
  6. 其餘不動：平假名片假名不互轉、不去標點；**漢字「一」不動**；**`ー` 和 `〜` 不合併**（讀成「いらっしゃいませー」對參考「いらっしゃいませ〜」算 1 錯）
- 編輯距離：Levenshtein，以 Unicode 字元為單位（代理對算一個字）。
- 錯字率 CER＝Σ編輯距離／Σ參考字數；另報漏塊數、「CER（只算有讀到的）」（扣掉漏塊的群組再算）、全對率（編輯距離 0 的群組／計分的群組）、計分群組裡的參考塊數、不計群組數。
  **判定只看 CER**；「只算有讀到的」那欄不算漏塊，缺頁或漏塊多的 run 這欄反而偏低（看起來好），不能拿來比高下。
- 同一批參考塊因分組不同，參考字數可能差一兩個字（群組的參考文字是先接起來才正規化，交界的刪節號會併成一個，例如「そうか…」＋「…わかった」接起來是 8 字、分開是 9 字），屬正常。
- 一頁輸出 `{ groups: [{ refIds, detIds, ref, got, dist, len, missing, skipped }], n, refBlocks, chars, errors, cer, cerFound, missingBlocks, exact, exactRate, skipped }`；
  `n`、`missingBlocks`、`exact` 以群組為單位（漏塊一定是單一參考塊的群組，所以漏塊數＝漏掉的參考塊數）。

### 彙總與比較

- **`--step`**：
  - `detect`：只算找字。
  - `ocr`：每個 run 都算讀字。有參考答案（且有非 null 原文）的頁一律計分：框沒有 `text` 當空字串、沒有框當全漏塊，不會因為「整頁沒有 text」就跳過那頁。
  - `auto`（預設）：run 裡**任何一頁**有 `text` 的 run 算讀字，而且全部頁都照 `ocr` 的規則算；一個 `text` 都沒有的 run 只算找字。
- **缺頁**（這個 run 沒有那頁的結果檔，或結果檔格式不對）：
  - 有參考答案的缺頁照樣計分：找字當全漏（應找照算、找到 0），算讀字時當全漏塊。所以少跑難頁的 run 不會顯得比較好。
  - 彙總表的「缺頁」欄照列；缺頁 > 0 時印一行「！！注意：<run> 缺 N 頁…」，並以結束碼 1 結束（並排頁頁首也有紅框警告）。
- 每個 run 的全體合計：找字合計有參考答案的頁（含缺頁）；讀字合計有計分群組的頁（「頁數」欄）；`ms` 取有結果檔的頁的中位數與 p90（最近序位法）。
- 分組：依 `set`、`genre`、每個 tag（一頁有多個 tag 就各算一次，同一頁重複的 tag 只算一次；沒有 tag 算「(無)」）。
- **計分範圍核對**：算讀字的 run 有兩個以上時，每個 run 都和第一個算讀字的 run 核對**每頁計分的參考塊 id 集合**（不計群組會因為框的連法不同而不同：例如一個框把難塊和 `text: null` 的塊框在一起，難塊就跟著不計分，CER 會好看）。
  不一致時印「！！注意：計分的頁／參考塊不一致（<run> 對 <第一個 run>；…）」並列出頁 id 與只有一邊計分的參考塊 id，結束碼 1；並排頁頁首也有紅框警告。
  不比參考字數（見上面「字數可能差一兩個字」）。
- 剛好兩個 run 都算讀字時比較 CER：
  - 計分範圍不一致 → 不下判定（「無法比較：計分的頁／參考塊不一致」）。
  - 一致時：CER 差（B − A，百分點，四捨五入到 1e-6）≤ `CLOSE_PP` 判「差不多」，否則 CER 低的較好。
  - 三個以上 run 不下「較好／差不多」判定（只核對範圍），要比就兩兩跑。

### 限制

- 上下相鄰的兩個泡泡若被一個框貫穿，讀字時會併成一群；就算字全讀對，也可能因為群內框的接字順序（直書先右欄後左欄）和參考塊的順序不同而算錯。看「讀字逐群比對」表判斷。
- 行級框的模型（一行一個框）每個多行泡泡都會被報 split；split 數不能拿來比行級與泡泡級的模型，只能比同一種粒度的模型。
- partial 只影響寬 recall（嚴 recall、found 都不算它）；它可能是「框比較緊」也可能是「只框到一部分」，要看圖判斷。

## 指令

在 `yakuru` 資料夾執行：`node tools/manga-compare/cli.js <指令> --set <樣本根目錄> [選項]`。
run 與輸出名稱只能用英數字與 `. _ -`。

結束碼：

| 結束碼 | 什麼時候 |
|---|---|
| 0 | 正常 |
| 1 | `pages.json` 基本檢查不過（`score`／`page`／`detect-current`／`mark`／`union`：不算分、不寫檔） |
| 1 | `list`：任何一頁有問題（檔不存在、sha256／尺寸不符、參考答案格式錯…） |
| 1 | `score`／`page`：參考答案或結果檔格式錯、`run.json` 格式錯、`runs/<run>` 不存在、缺頁 > 0、算讀字的 run（兩個以上）計分的頁／參考塊不一致（輸出照寫） |
| 1 | `detect-current`：有頁原圖不存在（略過並列出）、不是認得的圖、偵測失敗 |
| 1 | `mark`：來源資料夾不存在、沒有任何可畫的頁、有頁失敗（失敗的不算進張數） |
| 1 | `union`：指定的 run 有一個不存在或結果檔格式錯；一個結果檔都沒有時不寫任何檔 |
| 2 | 參數錯誤（印用法） |

### list

清點與檢查：總頁數、各 set／genre／tag 頁數、每頁尺寸；核對 `file`（只能用 `/`、不能是絕對路徑、不能有 `..`）、檔案存在、sha256、圖的實際寬高（自己讀 PNG／JPEG 檔頭）、id 合格且不重複、參考答案在不在與格式。

```
node tools/manga-compare/cli.js list --set C:\path\to\manga-local
```

### detect-current

對每頁跑現行找字（`render/manga_detect.py`，和伺服器同一支腳本、同樣的 stdin 一行 JSON 協定與 `-I -B` 參數；只呼叫、不改它），
寫 `runs/<run>/<id>.json`（`step: "detect"`、`model`＝偵測回的版本、`ms`＝整個子行程耗時，含 Python 啟動）與 `runs/<run>/run.json`。
判成不是漫畫的頁也寫，`blocks` 空陣列並帶 `note`。原圖不存在的頁略過並列出（結束碼 1），其餘照跑。
Python 預設 `%LOCALAPPDATA%\Yakuru\whisper-venv\Scripts\python.exe`，可用 `--python` 覆寫。

```
node tools/manga-compare/cli.js detect-current --set C:\path\to\manga-local --only old10 [--run current-detect]
```

### score

印彙總表（找字；有 run 算讀字時加讀字表）、每個 run 的 ms 量法、依 set／genre／tag 的分組表、每頁一行、最後是「注意」。`--out` 時寫 `out/<名稱>/score.json`。

```
node tools/manga-compare/cli.js score --set C:\path\to\manga-local --runs current-detect --only old10 --out old10-current
node tools/manga-compare/cli.js score --set C:\path\to\manga-local --runs ocr-a,ocr-b --step ocr
```

### page

產生並排頁 `out/<名稱>/index.html` 與同一份 `score.json`。頁面是靜態 HTML，不連網；圖片用相對路徑引用樣本集裡的原圖與結果圖，所以要從樣本集裡直接開。
有彙總表（含 ms 量法）、分組表、依 set／genre／tag 篩頁、只看有問題的頁（缺頁、partial、漏、多框、split、merged、CER > 0）、顯示／隱藏框；
每頁一張卡，參考欄＋每個 run 一欄（有結果圖再多一欄），卡片底下有「逐塊比對（找字）」表（每列標該塊在各 run 的讀字群組編號 g1、g2…）與每個算讀字的 run 一張「讀字逐群比對」表（一列一個群組，同群的參考塊與框合併在一列）。
框的顏色：參考——該翻綠、部分找到琥珀色、被任一 run 漏掉紅色粗框（紅優先於琥珀）、中性灰虛線；run——框到該翻的藍、框到中性塊的灰、extra 橘。
每張表都在自己的橫向捲動容器裡（視窗窄時表格自己左右捲，整頁不橫捲）；儲存格不折行，只有長文字欄（ms 的量法、參考原文、讀到的字）會折行。沒有任何 run 算讀字時，彙總表不放讀字欄。
「只看有問題的頁」依卡片的 `data-problem`（`score.js` 的 `pageHasProblem`）篩。

```
node tools/manga-compare/cli.js page --set C:\path\to\manga-local --runs current-detect,new-detect --out detect-vs
```

### mark

把框畫上編號，輸出 `marked/<名稱>/<id>.jpg`。`--from` 可以是 run 名稱、`ref`、或 `ref-draft/<名稱>`。框線紅色（參考答案的中性塊藍色），編號在框外左上、白底。
來源資料夾不存在時不建輸出資料夾；「標號圖 N 張」只算成功的張數。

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
2. 每頁寫一個結果檔到 `runs/<run 名稱>/<id>.json`（格式見上；找字至少要 `page` 與 `blocks[].box`，讀字每個框再帶 `text`——沒讀到字寫 `""`、振假名先去掉；擦字／貼字把結果圖放 `runs/<run 名稱>/img/` 並在 `image` 指過去）。`ms` 記這頁耗時。
3. 寫 `runs/<run 名稱>/run.json`，至少寫清楚 `msNote`（ms 含不含行程啟動、模型載入）。
4. `score --runs current-detect,<run 名稱>` 看數字；結束碼 1 時先看最後的「注意」（缺頁、計分的頁／參考塊不一致）。
5. `page --runs current-detect,<run 名稱> --out <名稱>` 出並排頁，用瀏覽器開 `out/<名稱>/index.html` 逐頁看；partial 要看圖判斷是框比較緊還是只框到一部分。

## 新頁的參考答案怎麼產生

1. `union --runs <幾個找字 run> --out <批次名> --only new`：合成候選框（`ref-draft/<批次名>/`）。
2. `mark --from ref-draft/<批次名> --out <批次名>`：出標號圖。
3. 把標號圖給 Claude 讀：每個編號的原文（不含振假名）、該不該翻（台詞／旁白／字卡 vs 擬聲／招牌／手寫旁註）、有沒有漏框的字。
4. 人看標號圖確認，修框（貼著字、彼此不要重疊）、補漏掉的字、刪不是字的框。
5. 寫成 `ref/<id>.json`（`source` 填 `claude` 或 `human`，`translate` 一定要是 true／false）；`list` 會檢查格式。
