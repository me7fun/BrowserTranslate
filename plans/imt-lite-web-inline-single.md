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

## 三、不做（另外兩類，之後再說）

- 單位裡有多個文字節點、其中一個有字母（`[注釈 1]`）：要讓「一個單位只翻其中一個節點」，動到編碼與寫入。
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
