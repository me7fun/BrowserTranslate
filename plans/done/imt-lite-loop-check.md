# imt-lite 網頁翻譯：擋下「模型繞圈重複」的譯文

## 一、問題（真機：英文維基 Kettle「Etymology」段，模型＝Google）

原文一句話、12 個行內單位（units）。Google（html 模式）第一次回來就壞了：

- 「首字母che- [tʃ] 就像“櫻桃”，中古英語（和方言）是chetel ，」連續重複 7 次；
- 原文的「together with German Kessel」整個不見；
- `<a i=8>`（Kessel）包到「英語」、`<a i=10>`（catillus）包到 chetel、`<a i=12>`（[1]）包到「）」。

每個編號都恰好一次、標記外有字 → `inlineOk` 通過、寫進快取、畫面上就是重複 7 次的句子。
重現腳本直接呼叫 `google-translate.js` 得到同樣結果（不是簡轉繁那一步造成的）。

問題類型：**模型輸出繞圈重複**（任何模型都可能發生；Google 帶很多行內標籤時、LLM 長段落時）。
現有檢查只看標記結構，看不出內容重複。

## 二、做法

`webpage.js` 新增一個純函式，掛進既有的兩個檢查（`inlineOk`、`marksOk`），所有路徑自動套用：

```js
const LOOP_MIN_PERIOD = 8;   // 重複的那一段至少幾個字（去掉標記與空白之後）
const LOOP_MIN_TIMES = 3;    // 連續出現幾次算繞圈
// 文字裡有沒有「同一段字連續重複」：去掉 ⟦k⟧／⟦/k⟧ 與所有空白後，
// 存在長度 p ≥ LOOP_MIN_PERIOD、含字母的一段，連續出現 LOOP_MIN_TIMES 次以上
function hasLoop(text) { … }
// 譯文繞圈而原文沒有 → 不合格
const loopsBadly = (src, out) => hasLoop(out) && !hasLoop(src);
```

- 演算法：字元陣列 `s`（`Array.from`），對每個週期 `p`（8 … n/3）掃一次，數 `s[i] === s[i+p]` 的連續長度 `run`；
  `run` 到 `p × (LOOP_MIN_TIMES − 1)` ＝有連續 3 份。那一份（`s.slice(i + 1 − run, i + 1 − run + p)`）要含字母（`LETTER_RE`）才算
  （排除「------」「……」這種分隔線；只在 `run` 剛好到門檻時檢查一次，之後同一段只是輪轉、結果相同）。
  最壞 n²/3 次比較，n ≤ 4000（`MAX_ITEM_CHARS`；`inlineOk` 已先擋長度，`marksOk` 這邊在 `hasLoop` 內只看前 4000×4 字——
  和編輯器允許的上限一致）。
- 原文自己就重複的（清單、歌詞、表格同一句三次）不擋：`!hasLoop(src)`。
- 掛的位置：
  - `inlineOk` 結尾：`if (loopsBadly(src, out)) return false;`
  - `marksOk` 開頭（結構合格之後）：同上。
  - `validateEditedText`（設定頁改快取）：在 `inlineOk`／`marksOk` 之前先查，回專屬訊息
    「同一段字連續重複了三次以上（原文沒有這樣重複）」，免得顯示成「標記不完整」。
- 效果（都是既有流程，不新增分支）：
  - Google：`checkOut` 回 `why:'inline'`／`'marks'` → fallback、不寫快取、腳本改逐節點各自翻。
  - PLaMo：同上（`inlineFail`／警告）。
  - Claude：算不合格 → 補翻一次 → 仍不合格才 fallback。
  - 快取：`readCachedText` 讀到繞圈的舊譯文當作沒有快取 → 重翻（已經寫進去的壞譯文會自己被換掉）。
  - 部分進度：`partialOk` 用 `marksOk`，繞圈的部分譯文不先顯示。
- 不動腳本、不升版本號、不動 PROMPT_VERSION（快取鍵不變；壞的那幾筆靠讀取時的檢查淘汰）。

## 三、不做（記下來）

- **純文字段落**（不帶 marks／units）：不查。這類段落 fallback 是「退回原文」，擋下來畫面上就變成沒翻；
  而繞圈目前只在帶很多行內標籤的段落看到。之後真的遇到再處理。
- 「連結貼到錯的詞」（Kessel 的連結包到「英語」）：結構上看不出來，這次靠繞圈檢查一起擋掉；單獨發生時仍擋不住。
- 紀錄不另外分「繞圈」的計數，算在 `inlineFail`／`markFail`。

## 四、測試

`test/webpage-inline.test.js`（或 `webpage.test.js` 既有的 marksOk 區段）：

1. `hasLoop`：8 字以上含字母的一段連續 3 次 → true；2 次 → false；7 字 ×5 → false；「--------」×N → false；
   中間夾 ⟦k⟧ 標記與空白不影響；一般中英文長句 → false。
2. `inlineOk`：Kettle 的真實輸出（12 單位）→ false；同一份去掉重複 → true；原文自己重複三次、譯文也重複 → true。
3. `marksOk`：帶 marks 的段落譯文繞圈 → false。
4. Google 路徑（既有的假 translateBatch）：回繞圈譯文 → 該段 `fallback:true`、`inlineFail=1`、不寫快取。
5. 快取：預先放一筆繞圈譯文 → 當作未命中、重翻。
6. `validateEditedText`：繞圈 → 專屬訊息。
7. 效能：4000 字不重複的文字 `hasLoop` 在合理時間內跑完（斷言 < 500 ms，寬鬆）。

## 四之二、Codex 審計畫（2 條 medium，都採納——以這一節為準，第二節的 `hasLoop` 寫法作廢）

1. **「原文有重複就整段不查」太粗**（別處的重複會替不相干的繞圈開脫；原文 3 份變幾十份也放過；原文短詞三連、譯文變長後反而被擋）。
   改成比份數：`loopTimes(text, minPeriod)` 回「同一段字最多連續幾份」；
   `loopsBadly(src, out)` ＝ 譯文份數 ≥ 3（那一段 ≥ 8 字）**而且** 比原文的份數多（原文那一段放寬到 ≥ 2 字）。
   - 原文 hello ×3 → 譯文「你好，很高興認識你。」×3：份數一樣，不擋。
   - 原文 3 份、譯文 12 份：擋。原文別處有三連、譯文另外繞圈 7 次：擋。
   - 殘留：原文有 N 連、譯文剛好繞圈 ≤ N 次的看不出來（少見，不處理）。
2. **帶 marks 的段落最長 16000 字，n² 掃描太貴**。週期加上限 `LOOP_MAX_PERIOD = 400`（超過 400 字的一段重複三次不查），
   最壞約 16000 × 392 次比較（實測 16000 個不重複的字約 40 ms）；`LOOP_MAX_CHARS = MAX_ITEM_CHARS × 4`。
   部分進度（`partialOk`，每次更新都會跑）改用只看結構的 `marksStructOk`，不查繞圈；最終結果、快取、編輯器才查（`marksOk`）。

測試另開一檔 `test/webpage-loop.test.js`（7 項，含 Kettle 的真實輸出、份數比較的各種情形、16000 字的時限）。
既有 `webpage-inline.test.js` 的「剛好在上限內」原本用同一個字重複 3978 次當填充，現在會被當成繞圈 → 填充改成不重複的字，並加一條斷言記下這個行為。

## 五、驗收

- 自動：整套測試。
- 真機（這台 Edge，Google）：維基 Kettle 字源段不再重複（清掉那一筆快取或靠讀取淘汰）；頁首、正文、頁尾、選單截圖逐張看；
  另抽一頁（Teapot）確認正常段落沒有被誤擋（log 的 `inlineFail` 不暴增）。

## 後續（Codex 審 diff）

原文的份數取「照原樣數」與「去掉標點符號、不分大小寫再數」較大的那個：原文三連只差在標點或大小寫（Merci beaucoup ! Merci beaucoup ! Merci beaucoup.）、譯文寫成一模一樣的三句是照翻，不擋。譯文那邊不做這個正規化（放寬只放原文這一側）。
