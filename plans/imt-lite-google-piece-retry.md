# imt-lite 網頁翻譯（Google）：行內重排不合格的段落，切成小片再送一次（A96）

## 一、問題

Google 偶爾把一整段翻成「同一句重複很多次」（英文維基 Kettle 字源段：同一句 7 次、還漏一截）。繞圈檢查
（`plans/imt-lite-loop-check.md`）已經會擋下這種譯文，但擋下之後那一段只能 fallback → 腳本改成逐節點各自翻：
內容完整、句子零碎，外來語被硬翻（cauldron 那一截出現「屍速列車」、catillus 變「小狗」）。

使用者在報告 A96 的預設是 a：這種段落先切開再送一次 Google，還是不行才逐節點翻。

## 二、實驗

`google-translate.js` 直接呼叫，Kettle 字源段（html 587 字、12 個單位）：

| 送法 | 結果 |
|---|---|
| 整段 | 不合格（繞圈） |
| 每片 ≤120（6 片） | 每片標籤齊全、整段 `inlineOk` 合格 |
| 每片 ≤200（4 片） | 同上 |
| 每片 ≤300（3 片） | 同上，讀起來最通順（片越大越通順） |

切片只在句子之間切（`splitHtmlSentences`：標籤整對不切開；相鄰的句子合併到不超過上限，比上限長的句子自己一片）。不在句子中間切——半句各自翻再接起來語序會錯，而且結構上驗不出來（獨立審查後修訂；原本用 `splitHtmlForPlamo`，會退到逗號／空白）。

## 三、做法（只改伺服器 `webpage.js` 的 Google 路徑；不動腳本）

`translateWebpageGoogle` 在第一次的結果都收完之後：

1. 候選＝這次**帶 units、而且 `inlineOk` 不合格**的段落（`why === 'inline'`：繞圈、標記掉了、標記外全空）。
   帶 marks 的不做（它不合格多半是順序被搬動，切片幫不上；數量多，重送會讓請求量加倍）。
2. 每段：`html = toHtml(text)`，每片上限 `max = min(300, max(80, ceil(html.length / 2)))`，
   `pieces = splitHtmlSentences(html, max)`；切不出 2 片以上的（只有一句）不重送。一批最多重送 20 段。
3. 所有候選段的片合成**一次** `translateBatch`（html 模式；和第一次同樣的金鑰）。時間：重送和它的簡轉繁共用「第一次＋簡轉繁」兩個時限剩下的部分（剩不到 3 秒就不重送）——整個請求最久和沒有重送時一樣。
4. 目標 zh-TW：片的譯文照現有規則做簡體轉繁體（共用 `toHant`；轉換後那一片標籤不齊就留轉換前的）。
5. 每段：每一片的標籤編號要和那一片原文完全相同（`sameTags`，從 `plamo-translate.js` 匯出共用）、那一片的句子沒被丟掉（`inlinePieceOk`）、不是原樣退回沒翻（`pieceUntranslated`）→
   接回（原文片與片之間的空白：目標是中日文不放、其他語言放；中日文時前片以拉丁字母／數字結尾、後片以拉丁字母／數字開頭仍補一個空格）→ `fromHtml` → `inlineOk`（含繞圈檢查）。
   合格 → 當這段的譯文：寫快取、回 `inline:true`、從 fallback 名單拿掉。不合格 → 維持 fallback（腳本逐節點翻，和現在一樣）。
6. 重送那一次呼叫失敗（Google 錯誤、逾時）→ 記警告、維持 fallback，**不讓整個請求失敗**；
   取消／關機照舊往上丟（和 `toHant` 同一套）。第一次就有整組失敗（`firstErr`）時不重送。
7. log 多兩個數字（有重送才出現）：`pieceRetry=`（重送的段數）、`pieceFixed=`（其中救回的段數）；`inlineFail` 照舊算第一次不合格的段數。

### 不變的

- 第一次就合格的段落、純文字、片段、帶 marks 的段落：呼叫與結果逐字相同。
- 快取鍵不變（救回的譯文寫在同一個鍵下；它過了同一套 `inlineOk`）。
- Claude、PLaMo 路徑不動（PLaMo 長段落本來就切片）。

### 代價

- 有不合格段落時多一次 Google 呼叫（那一筆請求多等一次翻譯的時間）；這種段落很少（先前兩頁 380 段 1 段）。
- 目標 zh-TW 而重送的片回簡體時，另外加簡體轉繁體的呼叫：最多 3 輪（見 `plans/imt-lite-google-html.md`「後續：簡體轉繁體」），所以最多再多 3 次。

## 四、測試（`test/webpage-google-pieces.test.js`）

- 整段回繞圈譯文、切片後各片回正常譯文 → 那段 `inline:true`、寫快取、log 有 `inlineFail=1 pieceRetry=1 pieceFixed=1`；
  第二次呼叫送的是切好的片（每片標籤成對）、html 模式。
- 切片後某一片掉了標籤／多了別片的標籤 → 維持 fallback、不寫快取、`pieceFixed` 不出現。
- 接回後仍繞圈 → 維持 fallback。
- 重送那次丟 Google 錯誤 → 請求照樣成功、那段 fallback、記警告；重送途中取消 → `CANCELLED`。
- 短段落（切不出 2 片）→ 沒有第二次呼叫。
- 目標 zh-TW、某一片回簡體 → 轉繁體後接回。
- 目標 en：片與片之間補空格。
- 既有測試（繞圈 → fallback）照過。

## 五、驗收

- 整套測試。
- 真機（這台 Edge、Google）：英文維基 Kettle 字源段——整段通順、不重複、連結在對的詞上、[1] 位置對；
  整頁（頁首、正文、頁尾）截圖逐張看；「顯示原文」還原。log 看 `pieceRetry`／`pieceFixed`。
