# imt-lite 網頁翻譯：只有一個可翻行內元素的段落也走行內重排（Google／PLaMo）

## 一、問題

Google 引擎下，很多段落譯文零碎、連結旁邊的字對不上（家裡在日文維基「急須」看到整段停在原文；這台英文維基 Teapot
前四屏 21 段 `markFail`）。

量測（這台 Edge，頁面上直接算，簡化版 `inlineEligible`）：

| 頁面 | 走行內重排（units） | 只有 1 個可翻單位（被 `words < 2` 排除） | 單位裡多個文字節點 |
|---|---|---|---|
| 英文維基 Teapot | 39 | 38 | 52（其中 43 是書目：外包一層 span） |
| 日文維基 急須 | 15 | 31 | 17（4 段是 `[注釈 1]` 註腳） |

被排除的段落改走舊的 marks 格式：每個文字節點一格、**譯文要照原順序**。Google（html 模式）會照譯文語序搬標籤，
順序一變就不合格 → 腳本退成逐節點各自翻 → 零碎。

實驗（`google-translate.js` 直接呼叫，8 句各只有 1 個連結，其中 4 句帶註腳）：marks 過 4 句、units 過 8 句。
不過的 4 句都是 Google 把連結那一格搬到別的位置。

行內重排當初只做「2 個以上可翻單位」是因為對象是 Claude（提示詞要求照順序，一個連結時舊格式夠用）；
Google／PLaMo 是後來才收 units 的，這條限制對它們不合適。

問題類型：**會搬動標籤的引擎配上要求照順序的舊格式**。

## 二、做法

1. **伺服器 `webpage.js`**：`units` 下限 2 → 1（`validateWebpageRequest`；訊息改「1 到 N」）。
   `splitInline`／`inlineOk`／快取鍵本來就收 n ≥ 1，不用改。三條路徑（Claude、PLaMo、Google）都收，行為同現有 units。
2. **伺服器 `server.js`**：`GET /api/settings` 的 `meta` 加 `inlineMinUnits: 1`（伺服器能力，不是設定；舊伺服器沒有這個鍵）。
3. **腳本（0.15.30）**：
   - `readSettings`（開始翻譯、開面板時讀設定的那一筆，和 `webModels` 同一處）記下 `inlineMin`＝`meta.inlineMinUnits === 1 ? 1 : 2`；
     沒讀到之前是 2。
   - `inlineEligible`：`words < 2` 改成 `words < need`，`need`＝伺服器收 1 個（`inlineMin === 1`）**而且**目前網頁模型是
     `google` 或 `plamo` 時為 1，否則 2。
   - 其他條件（至少 2 個文字節點、單位不巢狀、沒有擋路的節點……）不變。寫入（`planInline`／`writeInline`）本來就不分單位數。
4. **Claude 不變**（仍要 2 個以上）：放寬會讓單一連結段落的快取鍵從 marks 變成 units（已翻過的頁面重翻、花額度），
   而且帶 units 的段落不用預熱池（變慢）。Claude 照順序寫的能力足夠，舊格式沒有這個問題。

### 相容

- 新腳本＋舊伺服器：`meta` 沒有 `inlineMinUnits` → `inlineMin` 是 2 → 和現在完全一樣（不會送出舊伺服器會回 400 的 `units: 1`）。
- 舊腳本＋新伺服器：不會送 `units: 1`，沒有影響。
- 快取：Google／PLaMo 的單一連結段落，快取鍵從 marks 變成 units（多半本來就沒進快取——不合格的不寫）。

## 二之二、帶字的引用標記（0.15.31，同一個分支的第二筆）

第一筆上真機後：Teapot 整頁 302 段 `markFail` 13、`inlineFail` 0，單一連結的段落通順；但急須「歷史」前兩段仍零碎——
它們有好幾個連結，卡在 `[注釈 1]`：這個 `<sup>` 裡是「[」「注釈」「 1」「]」四個文字節點、其中一個有字母 →
`inlineEligible` 回 `nested` → 整段退回 marks → Google 搬標籤 → 逐節點翻。

做法（只動腳本）：單位元素是 `<sup>`、裡面的字合起來是 `[`＋最多 20 個字＋數字＋`]`（`webCiteMark`）而且有好幾個文字節點
→ 當**原樣單位**（`kinds` 是 `keep`）：不翻、整個跟著搬，和 `[17]` 同一種待遇。編碼、解碼、寫入都已支援原樣單位
（`webInlineDecode` 的 `keep`：模型改了標記裡的字也不寫）。

- 只有一個文字節點的 `[note 1]` 照舊當可翻單位（不改既有行為）。
- `[citation needed]`（沒有編號）不算，照舊 `nested`——它是要翻的說明。
- 不是 `<sup>` 的不算。
- 這條不分模型（Claude 也適用）：和現有 `[17]` 的處理一致；受影響的只有帶這種標記的段落（快取鍵從 marks 變 units）。
- 看得到的差別：這種標記維持原文（`[注釈 1]` 不會變成 `[註 1]`）。

版本：第一筆（0.15.30）已經被這台 Edge 的載入器裝成覆蓋版，同版本號換內容不會更新 → 這一筆升 0.15.31，
main 會從 0.15.29 直接到 0.15.31。

## 三、不做（之後再說）

- 單位裡有多個文字節點、其中有要翻的字（`[citation needed]`、連結裡夾斜體）：要讓「一個單位翻好幾個節點」，動到編碼與寫入。
- 段落的字外包一層 span（維基書目 `span.mw-reference-text`、`cite`）：要把那一層當成段落本身。

## 四、測試

- `webpage-inline.test.js`：請求驗證 `units: 1` 合格、0 與負數不合格、訊息寫 1 到 N；`units: 1` 的段落走 Google → `inline: true`、寫快取。
- `security-and-api.test.js`（或同類）：`GET /api/settings` 的 `meta.inlineMinUnits === 1`。
- `userscript-webpage-browser.test.js`：只有 1 個連結的段落——模型 google＋meta 有 `inlineMinUnits:1` → 送 `units: 1`、套用後連結的字是自己的；
  模型 google＋舊伺服器（meta 沒有）→ 照舊送 marks；模型 opus → 照舊送 marks。
- 版本字面值 0.15.29 → 0.15.30。

## 五、驗收

- 整套測試。
- 真機（這台 Edge、Google）：英文維基 Teapot、日文維基 急須——log 的 `markFail` 明顯變少、`inlineFail` 不暴增；
  頁首、正文、頁尾、選單截圖逐張看，單一連結段落通順、連結指到對的詞；「顯示原文」還原無殘留。
- 家裡（PLaMo）：Teapot／Kettle 看退回段數有沒有變少。
