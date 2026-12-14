# imt-lite：PLaMo 譯文品質三件事（譯文檢查、暫定沿用、上下文過濾）

草案由 Claude（Opus 代理）讀程式後撰寫，主對話審閱。

> 主對話審閱後的處置：D1～D5 都照各自的建議動工（使用者在決策報告選了「三樣都做」）。D3 的把關改成硬條件：合入前先用真的本機模型跑一批固定語料（日文口語句、日文與英文網頁段落、繁中夾日文的段落），列出被判壞的每一筆人工看過——**有任何一筆正確譯文被判壞，就先調門檻或把那類加進不處理清單，不合入**。主工作目錄有別的對話在改檔：實作在獨立 worktree 做、推送用暫時 worktree；真模型的量測用隨機埠與暫存資料夾，不用 8787。

- 研究依據：`docs/wip/vocalume-local-translation.md`（建議先做的第 1、2、3 項）。只借做法，不抄 VocaLume 的程式碼、提示詞、詞表（非商用授權）。
- 規則式判斷的處理方式依 `docs/knowledge/pitfalls/heuristic-rules-under-adversarial-review.md`：先定安全方向、附不處理清單、驗收看新舊版本差異。
- 讀程式時主工作目錄比遠端少一個 commit（只差腳本一個小修正），不影響本計畫涉及的伺服器檔案。

---

## 目標

1. **譯文檢查**：PLaMo 的譯文殘留原文語言的文字（日翻中留著平假名、韓翻中留著諺文）、整句照抄原文、出現亂碼或控制字元時，不再算成功。處理順序：判壞 → 不帶上下文重翻一次（第一次本來就沒帶上下文就不重翻）→ 仍壞就照各功能現有的「失敗」處理（顯示原文或回錯誤）→ **一律不寫快取**。舊快取裡的壞譯文讀出時也檢查（見「需要使用者決定的事」D1）。
2. **暫定沿用**：直播字幕快速模式，定稿的原文和最後一次翻成功的暫定原文逐字相同，而且上下文、詞彙表、模型、目標語言都沒變時，直接用暫定的譯文當定稿，不再推論一次。
3. **上下文過濾**：組提示時附上的前幾句，拿掉「原文＝譯文」的那一對，以及和目前這句幾乎相同的舊句。拿掉後不往更舊的句子補。

不改：Claude 引擎、Google 引擎的路徑；快取格式；腳本；`MIN_SCRIPT_VERSION`（維持 `0.15.46`）。

---

## 現況（A：每個功能的盤點，附依據）

### 用 PLaMo 的功能

`config.js` 的 `PLAMO_TASKS` = webpage、selection、input、subtitles，加上直播字幕（`live.engine`='plamo'）。圖片翻譯、寫作輔助不能選 PLaMo；影片字幕的人名對照表（`/translate/glossary`）固定用 Sonnet。所有 PLaMo 推論最後都走 `live-plamo.js` 的 `inferOn` → `runAttempt` → `complete`。

| 功能 | 提示怎麼組 | 上下文從哪來 | 輸出後處理 | 成功／失敗 | 失敗時畫面 | 快取（鍵） | 重試 |
|---|---|---|---|---|---|---|---|
| 直播定稿 | `buildPlamoPrompt`（官方格式；詞彙表＝使用者＋內建 11 條，`matchGlossary`） | `recent`（`contextNow`：最近 2 對、合計 ≤400 字） | `complete`：截掉停止字串、去頭尾空白 | `complete` 只擋 HTTP 錯、`stop_type: limit`（截斷）、空白、逾時 | `live.js` `pumpPlamo`：那句 `dst = src`（顯示原文、不帶 error） | 無 | `inferOn`：`RETRYABLE`（EMPTY／TRUNCATED／TIMEOUT／HTTP_ERROR）→ 不帶上下文重試一次 |
| 直播暫定 | 同上 | 讀 `contextNow()`，不寫回 | 同上 | 同上 | `live.js` `translateInterim`：失敗只記 log，畫面留上一版 dst | 無 | 不重試（`retry:false`），期限 2 秒、128 token |
| 網頁翻譯 | `plamo-translate.js` `translate`：`splitForPlamo`／`splitHtmlForPlamo` 切片（≤400 字），詞彙表只有使用者的 | 同一段的上一片原文＋譯文（`hist = [{ src, dst }]`） | 行內模式 `closeOpenLinks`、逐片 `sameTags`；`joinPieces`（中日文不留半形空白）；`webpage.js` `fromHtml`＋`inlineOk`／`marksOk` | 單片錯誤非致命；`isBlank`、標籤不合格 → 退回 | 那段 `fallback:true`、保留原文（腳本 `onBatchDone`：inline／marked 改格式重送，純文字段標 failed） | 磁碟：`paragraphKey`（model 'plamo'、targetLang、text、詞彙表＋模型指紋 `glossaryFingerprint`、marks／kind／keep／frag／units） | 同 `inferOn` |
| 反白 | 同網頁（純文字） | 切片時才有上一片 | 同網頁（無標籤） | `isBlank` → `PLAMO_EMPTY` | 錯誤（腳本 `selectionOutcome` → 一般失敗訊息） | 磁碟：`selectionCacheKey`（model 'plamo'、targetLang、text、指紋；不含 context） | 同 `inferOn` |
| 輸入框 | 同反白 | 切片時才有上一片 | 同反白；`sameLang = 譯文 === 原文` | `isBlank` → `PLAMO_EMPTY` | 錯誤 | 無（刻意不落地） | 同 `inferOn` |
| 影片字幕 | 逐句 `session.translate`，詞彙表＝請求的人名表＋使用者詞彙表 | `recent.slice(-2)`；第一句用送來前文的最後 2 句（`plamoContextOf`，先翻好） | 同反白 | 單句錯誤非致命 | 那句顯示原文 | 磁碟：整段一個鍵（`makeKey`：model 'plamo'、`cacheInput`（前文換成 `plamoContextOf`）、指紋）；有任何一句退回或前文翻失敗就整段不寫 | 同 `inferOn` |

其他共同點：`complete` 送 `temperature: 0`、`cache_prompt: true`（`live-plamo.js` `complete`）。PLaMo 路徑**沒有**簡轉繁（只靠 `zh-hant`／`zh-hans` 的 output lang；Google 路徑的 `HANT_ROUNDS` 不經過這裡）。

### 「壞譯文會進快取」——程式確認結果

只要譯文不是空白，`inferOn` 就回成功，下游只再驗空白與標籤：

- **網頁：會。** `translateWebpagePlamo` 只在 `isBlank`、`inlineOk`／`marksOk` 不合格時退回，其餘直接 `cache.set`。
- **反白：會。** `translateSelectionPlamo` 只擋 `isBlank`，其餘 `cache.set`。
- **影片字幕：會。** `translateSubtitlesPlamo` 只有 `session.translate` 丟錯才算退回；不是空白的壞譯文會讓 `fallback === 0`，整段寫進快取。
- **輸入框：不寫快取**，但壞譯文照樣顯示。照抄原文時還會被當成 `sameLang:true`。
- **直播：不寫快取**，但壞譯文照樣顯示，而且 `runOne` 會把這一對推進 `recent`，下一句的提示帶著它（上下文被帶壞）。

**讀快取時也沒有內容檢查**：`readCachedText`（網頁）只驗空白、標籤；`readCachedResult`（反白）只驗形狀；影片字幕只驗句數與 id。所以已經寫進去的壞譯文之後每次都會命中。

**會失敗的重現測試（現有假件就能重現，不用改假件）**：假 llama-server 一般回 `譯:<原文>`（`test-fixtures/fake-llama-server.js`）。原文用平假名很多的日文，譯文就會「殘留假名」：

- `plamo-routes.test.js` 新增：`POST /translate/webpage`，`items: [{ id: 1, text: 'これはテストです' }]`，目標 zh-TW。期望：那段 `fallback: true`、文字＝原文，`cache.get(paragraphKey(...))` 是 `null`。**現在**回 `譯:これはテストです`、而且有快取 → 測試失敗。
- 同檔再加反白（`{ text: 'これはテストです' }` → 期望 502 `PLAMO_INVALID`、沒有快取）與影片字幕（`cues: [{ id: 'a', text: 'これはテストです' }]` → 期望那句是原文、整段沒有快取）。

---

## 機制筆記

- **系統與職責**：`live-plamo.js` 管 llama-server 行程、lane 排程、單次推論與重試（`inferOn`），也管直播的上下文（`recent`）與暫定翻譯；`plamo-translate.js` 是網頁、反白、輸入框、影片字幕共用的切片層；各功能模組（`webpage.js`、`selection.js`、`input.js`、`subtitles.js`）決定退回、錯誤與快取；`live.js` 管直播會話、暫定狀態，並把結果放進清單給腳本取。
- **症狀所在**：`complete`／`inferOn` 把任何不是空白、沒被截斷的輸出都當成功，下游各功能只驗空白與標籤，於是壞譯文被顯示、寫進快取，直播還會把它當上下文。
- **現況為何如此**：PLaMo 接進來時（`plans/imt-lite-plamo-all.md`）只處理傳輸與格式層的失敗（HTTP、截斷、空白、逾時），這些不用猜。內容層（是不是真的翻成目標語言）需要規則式判斷，當時沒做；研究文件第 7 項指出了這個缺口。
- **改什麼、牽動誰**：在 `inferOn` 加一道純函式檢查，判壞時回新代碼 `PLAMO_INVALID`。這個代碼走既有的非致命路徑：網頁、影片字幕退回原文、不寫快取；反白、輸入框要在 `PLAMO_PUBLIC` 加一列才不會變成內部錯誤；直播照「顯示原文」的路徑。三個讀快取的地方（只限 PLaMo）加同一道檢查。`runOne` 加暫定沿用；`contextNow`、影片字幕的 `recent`、切片間的 `hist` 改用同一個上下文挑選函式。腳本與回應形狀不變（直播只在 `metrics:true` 的開發用會話多兩個欄位）。
- **怎麼驗整個系統**：檢查函式用例子表做單元測試；用假 llama-server 加的記號跑 HTTP 與管理器測試（判壞、重試次數、不寫快取、提示內容、沿用條件）；真機用新舊兩版對同一批文字與錄音跑差異比對（只看輸出不同的句子），加上 `tools/live-bench.js` 量沿用比例與延遲；會動到畫面的部分在使用者的 Edge 截圖逐張看。

---

## 設計

### 共用：`imt-lite/plamo-check.js`（新檔，純函式，不 require 任何本專案模組）

匯出：

- `checkTranslation({ src, dst, lang, srcLang = null, glossary = [] })` → `{ ok: true }`，或 `{ ok: false, reason }`。另可帶 `watch`（只記 log、不判壞，見 C-L）。`lang` 是 PLaMo 的 output lang（`zh-hant`、`zh-hans`、`en`、`ja`、`ko`），`glossary` 是這一片實際放進提示的詞條 `[{ source, target }]`。reason 是 `kana`、`hangul`、`copy`、`fffd`、`control`、`tag`、`repeat` 之一。
- `pickContext(history, text, { maxItems, maxChars })` → 過濾後的上下文（第 3 樣）。
- `isCopyPair(src, dst)`、`nearDuplicate(a, b)`、`normalizeForCompare(s)`：給 `pickContext` 用，也給測試用。
- `FILLERS`、`isFillerOnly`：從 `live-plamo.js` 搬過來（copy 規則要用它當例外）。`live-plamo.js` 改成 require 後原樣再匯出，舊的 `require('./live-plamo').isFillerOnly` 照常可用。
  - 否決的替代：由 `inferOn` 把 `isFillerOnly` 傳進來 → 每個呼叫點都要記得帶，容易漏。

檢查前的共同前處理（src、dst 各做一次）：

1. 去掉 HTML 標籤（`<a …>`、`</a>`、`<br>`），解開實體。網頁行內模式送的是 `<a i=k>` 寫法，`inferOn` 不知道是不是 html，所以一律做；一般文字裡幾乎不會出現這種標籤，就算有也是 src、dst 兩邊一起去掉。解實體可用 `google-html.js` 的 `decodeText`，或自帶最小版（實作時確認不會循環引用）。
2. 去掉命中詞條的 source 與 target（使用者可能把名字對成原樣，例如假名對假名）。
3. 去掉引號、書名號裡的內容（`「」『』《》〈〉【】“”` 與成對的半形 `"`）：歌名、作品名、引述常保留原文。去掉後若沒有任何字母，就改用去掉前的文字（整句都是引號時照常檢查）。

`srcIsChinese`：原文含下列任一字就當成中文原文，kana 規則與「以假名為準的 copy 規則」都不做。這些字在現代日文裡幾乎不用：這 这 們 们 嗎 吗 呢 她 妳 沒 說 说 會 麼 么 什 吧 啊 對 对。故意不收的字（日文也常用）：的 了 在 他 会 個 為 还／還 没 与。
- 為什麼要有這條：zh-TW 頁面上帶假名的段落（例如論壇文章夾著沒加引號的日文歌名）會被腳本送翻（`isTargetLanguageText` 遇到假名就判不是目標語言），模型照抄後若被判壞，每次造訪都會重翻、也不會進快取。
- 否決的替代：用漢字與假名的比例判斷原文是中文 → 短句分不出來（「她唱了うっせぇわ」和「今日は良い天気」比例差不多）。

### 第 1 樣：判準（B）

**安全方向**：寧可放過壞譯文，也不要把正確譯文判壞。條件不確定時一律往「不判壞」定，並把這句寫進 `plamo-check.js` 的檔頭註解。

#### 規則 K：殘留平假名（`reason=kana`）

- 適用：目標是 zh-hant、zh-hans、ko、en；不是 `srcIsChinese`；直播時 `srcLang` 已知又不是 `ja` 就不做（Whisper 說不是日文，判斷依據不足）。
- 原文條件：前處理後的原文平假名（不算「の」）≥ 3 個。
- 判壞：前處理後的譯文平假名（不算「の」）≥ 3 個，**而且**佔譯文字母（`\p{L}`）的比例 ≥ 0.3。
- 只算平假名、不算片假名：片假名多半是沒進詞彙表的人名、作品名，留著不一定錯（研究文件第 7 項的誤判風險）。
- 不算「の」：中文網路用語「我の推」與作品名「鬼滅の刃」都會用到。
- 魔術數字：
  - **3 個**：最短而且一看就是日文語法的尾巴（「ました」「ですね」）是 3 個平假名；1–2 個可能是顏文字或零星的「ね」，往安全方向放過。
  - **0.3**：譯文的字母有三成以上是平假名，就表示這句的語法還是日文，不是目標語言。依據是一般日文句子的平假名佔比約 3–6 成（未用本專案語料量過，真機差異比對時校正）。
  - 不用「只看絕對字數」：長段落裡一個沒加引號的平假名作品名就會超過門檻。
- 目標是 ja、原文是中文（反過來）時：**這一版不判殘留**。日文本來就用漢字，全漢字的日文（標題、新聞句）很常見；用「中文專用字」去判誤傷風險高。整句沒翻由 copy 規則抓。這一點列在不處理清單。

#### 規則 H：殘留諺文（`reason=hangul`）

- 適用：目標是 zh-hant、zh-hans、ja、en；直播時 `srcLang` 已知又不是 `ko` 就不做。
- 原文條件：前處理後的原文諺文 ≥ 3 個。判壞：譯文諺文 ≥ 3 個而且佔字母比例 ≥ 0.3（和 K 同一個理由、同一組數字：3 個大約是一個韓文詞加語尾，三成表示語法還是韓文）。
- 目標 ko、原文中文或日文時的漢字殘留：不判（韓文可以夾漢字）。

#### 規則 C：整句照抄（`reason=copy`）

- 判壞的條件：`normalizeForCompare(dst) === normalizeForCompare(src)`（NFKC、轉小寫、去掉空白與 `\p{P}\p{S}`），**而且**原文含有「目標語言不該有的語法文字」：
  - 目標不是 ja：原文平假名（不算「の」，前處理後）≥ 3 個，而且不是 `srcIsChinese`；
  - 目標不是 ko：原文諺文 ≥ 3 個；
  - 目標是 en：原文漢字 ≥ 4 個（中文或日文整句沒翻）。
- 例外（沿用既有略過規則）：`isFillerOnly(src)` 為真（語氣詞，例如「はいはい」）→ 不判。
- 一定不判壞的：原文本來就是目標語言（例如 zh 原文配 zh-TW 目標）、純數字或符號、網址、拉丁字母的專有名詞與程式碼——它們沒有「目標語言不該有的文字」，自然不會進這條。網頁翻譯腳本已略過的（`webTextSkipReason`：url、mention、no-letters、target-lang）根本不會送來。
- 誤判的代價：照抄被判壞時顯示原文，看起來**和照抄的譯文同一個字**，只多一次推論、少一筆快取。所以 copy 的門檻可以比 K 寬。
- **C-L（拉丁字母原文照抄，例如英文句子沒翻）**：這一版不判壞，只回 `watch: 'copy-latin'`，由呼叫端記 `event=plamo-check watch=copy-latin`，之後看次數再決定（D2）。理由：英文的專有名詞、歌名、程式碼、產品名照抄很常見，又很難和沒翻的句子分開。

#### 規則 G：亂碼與控制字元

- `fffd`：譯文有 U+FFFD，而原文沒有。
- `control`：譯文有 C0 控制字元（Tab、LF、CR 除外）、U+007F–U+009F，而原文沒有。
- `tag`：譯文含 `<|plamo:`（原文經過 `clean()`，不會有 `<|`；有就表示模型吐出了控制標記）。
- `repeat`：譯文裡同一個單位連續重複，而原文沒有任何重複：
  - 單位是 1 個字：連續 ≥ 8 次；單位是 2–10 個字：連續 ≥ 4 次。
  - 單位至少要有一個 `\p{Lo}`、`\p{Lu}` 或 `\p{Ll}` 的字（標點、「ー」這類 `\p{Lm}` 不算）。
  - 原文有重複就整條不做：同一個字連續 ≥ 3 次，或 2–10 字的單位連續 ≥ 2 次（「www」「はいはい」「ねえねえ」）。
  - 魔術數字：重複到截斷長度的鬼打牆已經被 `stop_type: limit` 擋下，這條只抓「自己停下來的短迴圈」。中文正常的加強語氣是 3 次（「加油加油加油」）、笑聲最多五六個字，所以多字單位定 4、單字定 8，再往上就不是正常譯文。
  - 實作用逐位置掃描（O(長度 × 10)），**不用** `(.{1,10}?)\1{3,}` 這種會回溯的 regex（先例：`isFillerOnly` 的 Codex#1 測試）。
- 不做：長度爆量（研究提到的 max(100, 原文×5)）——輸出上限已依原文長度設定（`nPredictFor`、直播 256），超過就是截斷。

#### 例子表（直接當 `test/plamo-check.test.js` 的案例；沒註明的目標都是 zh-hant）

| 規則 | 應判壞 | 不該判壞 |
|---|---|---|
| K | ①今日はいい天気ですね → 今天はいい天気ですね ②コメント欄に書いてください → 請在コメント欄に書いてください ③ありがとうございました → 謝謝ございました ④（en）本当にそう思います → I really そう思います ⑤（ko）これは何ですか → 이것은 何ですか | ①「うっせぇわ」を歌います → 要唱「うっせぇわ」（引號內不算） ②鬼滅の刃が好き → 喜歡鬼滅の刃（の 不算） ③ホロライブのメンバーです → 是ホロライブのメンバー（片假名不算） ④今日はさくらみこと遊ぶ → 今天和さくらみこ玩（詞條 さくらみこ→さくらみこ 先去掉） ⑤她唱了うっせぇわ這首歌 → 原樣（srcIsChinese） ⑥本当ですか → 真的です？（只剩 2 個，放過） |
| H | ①오늘 날씨가 좋네요 → 今天날씨가 좋네요 ②감사합니다 여러분 → 감사합니다 大家 ③（en）진짜 맛있다 → Really 맛있다 | ①블랙핑크 콘서트 → 「블랙핑크」演唱會 ②안녕 → 안녕（不到 3 個） ③（ko 目標）任何諺文都不判 |
| C | ①これはテストです → これはテストです ②ありがとうございます。 → ありがとうございます（標點不同也算照抄） ③오늘은 방송 쉽니다 → 原樣 ④（en）我們今天去吃飯 → 原樣 | ①iPhone 15 Pro → 原樣（只記 watch） ②https://example.com → 原樣 ③ホロライブ → ホロライブ（只有片假名） ④はいはい → はいはい（語氣詞） ⑤（en）東京 → 東京（漢字不到 4 個） ⑥（zh 原文）大家好 → 大家好 |
| G | ①今天天氣�很好 ②好的\u0007 ③好的<\|plamo:msg\|> ④（原文 皆さんありがとう）謝謝大家謝謝大家謝謝大家謝謝大家 ⑤（原文 はい）我我我我我我我我我 | ①（原文 ははははは）哈哈哈哈哈哈哈哈 ②加油加油加油（3 次） ③哈哈哈哈哈哈哈（7 次） ④原文也有 U+FFFD ⑤！！！！！！！！！（標點） ⑥好厲害ーーーーーーーー（ー 不算） |

#### 判壞之後（各功能）

接點在 `inferOn`（`live-plamo.js`），在 `attempt` 回 `ok` 之後：

1. 跑 `checkTranslation`；判壞 → 把這次結果改成 `{ ok: false, code: 'PLAMO_INVALID', reason }`，記 `event=plamo-invalid reason=<…> caller=<…> withContext=<bool> stage=first`（不含原文、譯文）。
2. 重試條件：`RETRYABLE` 加入 `PLAMO_INVALID`，但這個代碼**只在第一次有帶上下文（`history.length > 0`）時才重試**。重試同樣不帶上下文、其他參數不變。重試後再檢查一次，壞就記 `stage=retry`。
   - 為什麼第一次沒帶上下文就不重試：temperature 0，同一個提示再送一次多半得到同一個結果（研究文件第 4 項：貪婪解碼下原提示重送只會得到同一個錯），白花一次推論。網頁的第一片、反白、輸入框多半是這種情況。
   - 否決的替代：檢查放在 `plamo-translate.js` 每片之後 → 要另外寫一套重試，直播還要再接一次。
3. 仍壞 → 丟 `PlamoError('PLAMO_INVALID')`（新增到 `ERROR_MESSAGES`；`err.retried` 照實帶）。各功能的呈現：
   - **直播定稿**：`pumpPlamo` 既有路徑——那句 `dst = src`，log `result=PLAMO_INVALID`。`runOne` 只在成功時推進 `recent`，壞的那一對不會變成上下文。
   - **直播暫定**：`translateInterim` 也檢查（不重試）；壞 → 丟錯，`live.js` 照舊只記 log、畫面留上一版。這也保證第 2 樣只會沿用檢查過的暫定。
   - **網頁**：非致命（`FATAL_CODES` 沒有它）→ 那段 `fallback:true`、保留原文、不寫快取。腳本對 inline／marked 段落會改格式重送，最多再多兩輪（`onBatchDone`）；純文字段標 failed、保留原文。
   - **影片字幕**：那句顯示原文，整段不寫快取；前文那幾句判壞 → `contextFailed`，同樣不寫。
   - **反白、輸入框**：回錯誤。`PLAMO_PUBLIC` 加 `PLAMO_INVALID: [502, '本機翻譯模型沒有翻成目標語言，請改用 Claude 或稍後再試']`；沒加的話 `publicError` 會把它變成 500 內部錯誤。腳本不認得這個代碼，會顯示一般的翻譯失敗訊息（`selectionOutcome` → `selFailed`）。
     - 輸入框的副作用：日文原文、zh 目標、模型照抄時，以前回 `sameLang:true`，之後回錯誤。這是修正，因為那句其實不是目標語言。
   - 否決的替代：直播仍壞時顯示壞譯文（殘留假名的那句可能有一半是中文）→ 使用者已決定退回原文；而且分不出「一半有翻」和「全壞」。
4. **延遲與顯示卡負擔**：每句最多 2 次推論，和現在的上限相同（`RETRYABLE` 本來就是重試一次）。增加的只是「判壞的句子」多一次推論，直播最多多 `requestTimeoutMs`（8 秒）——和現有重試同一個上限，實際約等於一句的推論時間（看 log 的 `plamoMs`）。沒帶上下文的不重試，所以網頁、反白多半不增加推論。
5. 診斷：只記 reason 與 caller、有沒有帶上下文、第幾次；直播的 `event=sentence` 照記 `result=PLAMO_INVALID`。

#### 已在磁碟快取裡的舊壞譯文

建議（D1 選 a）：**只對 PLaMo 的快取項目，讀出時跑同一個 `checkTranslation`，判壞就當沒命中**（不刪檔；新譯文合格時會蓋掉它）：

- 網頁：`translateWebpagePlamo` 讀快取後檢查（`readCachedText` 是 Claude、Google、PLaMo 共用的，檢查放在 PLaMo 的呼叫點，或傳一個選填的檢查函式）。**`editedAt` 有值（使用者在設定頁改過）的項目不檢查**，照用。詞條用 `matchGlossary(段落文字, { targetLang, user: plamoGlossaryOf(settings), builtin: false })`。
- 反白：`translateSelectionPlamo` 命中後檢查 `hit.translation`。
- 影片字幕：`translateSubtitlesPlamo` 命中後逐句檢查（詞條＝請求的人名表＋使用者詞彙表），有一句壞就整段當沒命中。
- 成本：每次命中多一次字串掃描，可以忽略。誤判的後果：本來顯示正常的譯文，之後每次都重翻；重翻也判壞時退回原文、不寫快取。這和寫入時誤判的後果相同，不會更糟。
- 否決的替代：①換 `promptVersion` 或把指紋加上版本 → 好的 PLaMo 快取也全部作廢，每頁都要重翻；②不處理、請使用者自己清快取 → 使用者不知道哪些是壞的。

### 第 2 樣：暫定沿用（C）

**現況**：
- 暫定的結果只存在 `live.js` 的 `s.interim.dst`。它的 `src` 會被改掉：同一句來新暫定時保留舊 dst、換新 src（whisper 'interim' 處理）；定稿一到也把 src 換成定稿原文（'result' 處理裡的 `setInterim(s, { ...s.interim, src: text })`）。所以 `s.interim` 的 src 和 dst 不一定對得上，不能拿來比。
- 定稿一到，`live.js` 先 `cancelInterimTranslation`（在途的暫定翻譯中止），再 `claudeQueue.push` → `pumpPlamo` → `plamo.translate` → `runOne` 重新推論。

**設計**：沿用的判斷放在 `live-plamo.js`。它手上有上下文、詞彙表與模型，`live.js` 不用改流程。
- `translateInterim` 成功、而且通過檢查時，記下 `lastInterim = { src, lang, ctxGen, glossaryKey, modelPath, dst }`：
  - `src` 是實際送去翻的那份（trim、截到 `maxSrcChars` 之後）；
  - `lang` 是 PLaMo 的目標；
  - `ctxGen` 是上下文的版本號：新增一個計數器，`recent` 每推進一次、`reset()` 每清一次就加一；
  - `glossaryKey` 是這句命中的詞條（`matchGlossary` 的結果）序列化成的字串；
  - `modelPath` 是服務它的行程的 `p.modelPath`。
- `runOne` 在語氣詞、同語略過與就緒檢查**之後**、開 lane **之前**比對。下列全部相同才沿用：
  1. 原文文字逐字相同；
  2. 目標語言相同（`lang`）；
  3. 上下文版本相同（`ctxGen`）。版本相同、原文又相同，`contextNow(src)` 過濾後的結果就一定相同（第 3 樣的過濾只看 recent 與這句）；
  4. 詞彙表命中結果相同（`glossaryKey`；設定裡的詞彙表中途改了也抓得到）；
  5. 模型相同（`cur.modelPath === lastInterim.modelPath`；換大小或手動換檔都會不同）；
  6. 後處理選項：PLaMo 路徑沒有後處理選項（只有截停止字串＋trim），不用比；
  7. 原文語言：提示裡沒有原文語言，不影響譯文；但檢查的 K／H 規則會看 `srcLang`，所以沿用前用定稿的 `srcLang` **再跑一次** `checkTranslation`，不過就不沿用（照常推論）。
- 沿用時回 `{ dst, skip: false, ms: 0, retried: false, reused: true, glossaryHits }`，**`recent` 照常推進**（`ctxGen` 加一，`lastInterim` 也就自動失效）。
- 暫定被取消、逾時、截斷、判壞 → 不會記 `lastInterim`（只在成功時寫），自然不沿用。`reset()`、`close()` 清掉 `lastInterim`。
- 只留最後一次翻成功的暫定。在途的暫定被定稿取消時不會留下結果。
- **temperature**：`complete` 送 `temperature: 0`（已讀程式確認），所以同一個提示是貪婪解碼。差別只有輸出上限：暫定 128、定稿 256。但暫定若超過 128 會被截斷而失敗，不會留下結果；沒超過時 EOS 停在同一處，結果相同。多格（`-np` > 1）時 llama.cpp 的批次組成可能讓結果有微小差異（未驗證）。就算真的有差，沿用的也是同一提示的合格譯文，品質等價，所以沿用的理由不依賴「逐字相同」。也因此**不做**「沿用和重翻逐字比對」的影子模式。
- `live.js`：`pumpPlamo` 的 `event=sentence` 在沿用時多 `reused=1`（沒沿用不加，log 形狀和以前一樣）。
- 否決的替代：
  - 在 `live.js` 用 `s.interim` 比對 → src 會被覆寫，也拿不到上下文與詞彙表快照；
  - 定稿來時不取消、等在途的同文暫定 → 能提高命中，但要改取消與排隊的時序，先量命中率再說（D5）。

**怎麼量**：
- `tools/live-bench.js` 現有欄位（firstCharMs、audioToFinalMs、endToFinalMs、earlyMs、waitedMs）看不出哪句是沿用的，**要加欄位**。
- 做法：`/start` 的請求**明確帶 `metrics:true`** 時（只有本工具會送；腳本不送，已查 `translate.user.js` 沒有 metrics 字樣），在會話記 `s.bench = true`，定稿項目多帶 `reused`（布林）與 `plamoMs`。注意 `s.metrics` 在開暫定時也會是 true，不能用它判斷，否則一般腳本也會收到。
- 工具的收集器多記這兩欄；摘要多一行「沿用暫定 N 句（佔有字定稿的 x%）、沿用句的 plamoMs 0、未沿用句的 plamoMs P50／P90」。
- 省下的時間：同一個 WAV 用新舊兩個版本各跑 `--runs on`，比 endToFinalMs 的 P50／P90；同一輪裡「沿用句數 × 未沿用句的 plamoMs 中位數」當作估計值。

### 第 3 樣：上下文過濾（D）

**現況**：
- 直播：`recent` 只留最近 `contextSize`（2）對，`runOne` 每次成功就推進，`reset()`（換會話、停止）與 `close()` 才清；不依時間清，中途換詞彙表也不清。`contextNow()` 取最後 2 對，合計超過 400 字從最舊的丟。
- 影片字幕：`translateSubtitlesPlamo` 的 `recent` 每次請求從空開始，用 `recent.slice(-2)`。
- 網頁、反白、輸入框：同一段切片時帶上一片（`hist`）。

**設計**：`pickContext(history, text, { maxItems, maxChars })`：
1. 先取最後 `maxItems` 對（2）——**先截再過濾，不往更舊的補**；
2. 拿掉 `isCopyPair(h.src, h.dst)`（正規化後相等）的那一對；
3. 拿掉 `nearDuplicate(h.src, text)` 的那一對；
4. 有 `maxChars` 時照現在的規則從最舊的丟到合計不超過。

`nearDuplicate(a, b)`：
- 兩邊先 `normalizeForCompare`；較短那句不到 **8 個字**一律不算重複。理由：短問短答（「できましたか？」→「できました。」）要靠上一句才翻得對；短的口頭禪完全相同時帶著也無害，反而讓譯法一致。
- 夠長時算字元雙字組（相鄰兩字）：較短那句的雙字組有 **6 成以上**也出現在另一句（計次數的交集），就算重複。代表的狀態是「措辭大半相同，只差語尾或一兩個詞」，模型會把舊譯文當範本照抄（研究文件第 4 項的實例：時態被抄成過去式）。
- 數字依據：起點沿用研究文件記的做法（重疊 60%、至少 7 個雙字組，也就是較短那句約 8 字）；這組數字只來自兩個例子，真機差異比對時校正。
- 完全相同而且 ≥ 8 字也算重複（同樣拿掉）。

接點：
- 直播 `contextNow(src)` 改呼叫 `pickContext(recent, src, { maxItems: L.contextSize, maxChars: L.maxContextChars })`；`runOne`、`translateInterim` 傳入這句。
- 影片字幕兩處 `recent.slice(-2)` 改成 `pickContext(recent, c.text, { maxItems: 2 })`。快取鍵不變：鍵含 `usedContext`，過濾是同一份輸入的固定函式，同鍵仍得到同一個提示；舊快取的譯文本來就合格，照用。
- 切片間的 `hist`（`plamo-translate.js`）也走 `pickContext`。多半只有 copy 這一條會生效：上一片是英文或程式碼而照抄時，不讓它教模型照抄下一片。

否決的替代：
- 推進 `recent` 時就不推 copy 對 → 會讓更舊的一對留下來遞補，違反「不補」；而且近似重複要看目前這句，只能在挑選時做。
- 用編輯距離比例 → 對詞序互換、插入一個詞比較敏感，而雙字組重疊對「只差語尾」更直接；兩者都可行，選計算與說明都簡單的一種。

**怎麼驗「有變好」**：
- 邏輯（不用真模型）：假 llama-server 會把每個 prompt 記到 `FAKE_LLAMA_LOG`，直接斷言提示裡有沒有被過濾的那一對（`live-plamo.test.js`、`plamo-routes.test.js` 的字幕、`plamo-translate.test.js` 的切片）。
- 真模型（主對話的真機步驟）：準備三組固定句子序列，每組 20–50 句。
  - ①重複口頭禪的直播片段（同一句問候、感謝每隔幾句出現一次）；
  - ②措辭相近的連續句（只差時態、語尾、一個名詞）；
  - ③一問一答的短答——回歸用，過濾後不該變差。
- 資料來源：沒有現成的文字題組，要由主對話手寫或從真實頁面、字幕抄。本機有直播錄音可跑 live-bench：`.claude/state/handoff-2026-12-10/scratchpad-home/live/wav/ja01–03.wav`、`live2/wav/ja01–10.wav`、`twitch/ja-sample.wav`。這些不在 git、可能被清掉，內容未聽過、未驗證。
- 跑法：用 `/translate/subtitles` 依序送（字幕路徑會帶前 2 句，不用音訊），新舊兩版各跑一次。兩次之間要清 PLaMo 的字幕快取，或各用一個獨立資料夾（`IMT_DATA_DIR`），否則第二次會命中第一次的快取。一次性的送件腳本放 scratchpad，不進 git。
- 判讀：只看兩版輸出不同的句子，逐句人工判「變好／變差／只是換說法」。通過條件：③組沒有變差；①②組變好的句數多於變差的；變差的例子寫進驗收紀錄。

### 設定與開關（E）

建議**不加開關**（D4 選 a）：門檻已往安全方向定，畫面上的差別只有「壞譯文變成原文」，加開關要做設定頁三語文字與測試；真有問題時使用者可以把該功能改回 Claude。
- 若使用者要開關：選 b（config.json 隱藏鍵 `plamo.check`，預設 true、不上設定頁），或選 c（設定頁「模型」分頁加一個核取方塊「檢查本機翻譯的譯文（沒翻成目標語言時重翻或保留原文）」，預設開）。

---

## 安全方向與不處理清單

**安全方向**：規則式判斷有疑義時，一律往「不判壞」定。寫進 `plamo-check.js` 檔頭。送審時附這份清單，請審查者**只報清單外的，以及比修改前更差的**。

**會往危險方向錯（正確譯文被判壞）——已知、接受**：
1. 譯文大半是沒加引號的平假名作品名或歌名（「我最喜歡やはり俺の青春ラブコメはまちがっている」）→ K 判壞 → 顯示日文原文。
2. 整句只有平假名的人名或暱稱（「さくらみこ」），模型照抄 → C 判壞。顯示的字相同，只多一次推論、不進快取；影片字幕會讓那一整段永遠不進快取。
3. 原文是中文、夾著平假名、又沒有任何 `srcIsChinese` 的字 → 可能被 K／C 判壞。代價同上：顯示的是中文原文，可讀。
4. 讀快取時，以前合格、現在被判壞的譯文會重翻，重翻也判壞就退回原文（後果和寫入時誤判相同）。

**會往安全方向錯（壞譯文被放過）——已知、不處理**：
1. 殘留的平假名只有 1–2 個（「真的です？」），或比例不到三成（長段落裡一個沒翻的子句）。
2. 殘留片假名（沒翻的外來語、人名）一律不判。
3. 引號、書名號裡沒翻的日文、韓文。
4. 英文（拉丁字母）整句沒翻：只記 `watch=copy-latin`，不判壞（D2）。
5. 目標是 ja 而中文沒翻（漢字句）：只有完全照抄、而且原文有平假名或諺文時才抓得到；純漢字照抄不判。
6. 目標是 ko 時的漢字殘留、目標是 en 時的漢字殘留（非照抄）不判。
7. 亂碼只抓 U+FFFD、控制字元、PLaMo 控制標記、短迴圈重複；mojibake（`Ã©` 這類）、錯的語言但用對的文字系統（例如目標繁中卻輸出簡中）不判。
8. 意思錯、漏譯、加料都不判（不是文字系統問題）。
9. 原文本身有重複時，整條重複規則不做。
10. 直播 `srcLang` 被 Whisper 判成別的語言時，K／H 不做。

---

## 涉及檔案與函式

| 檔案 | 改動 |
|---|---|
| `imt-lite/plamo-check.js`（新） | `checkTranslation`、`pickContext`、`nearDuplicate`、`isCopyPair`、`normalizeForCompare`、`srcIsChinese`（內部）、常數；從 `live-plamo.js` 搬來 `FILLERS`、`isFillerOnly` |
| `imt-lite/live-plamo.js` | `ERROR_MESSAGES` 加 `PLAMO_INVALID`；`inferOn` 加檢查、`PLAMO_INVALID` 的重試條件、log；`infer` 選項加 `srcLang`；`translateInterim` 檢查並記 `lastInterim`；`runOne` 沿用比對、`contextNow(src)`、`ctxGen`；`reset`／`close` 清 `lastInterim`；再匯出 `FILLERS`、`isFillerOnly`；檔頭註解 |
| `imt-lite/plamo-translate.js` | `PLAMO_PUBLIC` 加 `PLAMO_INVALID`；`translate` 的 `hist` 走 `pickContext`；檔頭註解 |
| `imt-lite/webpage.js` | `translateWebpagePlamo` 命中快取後的 PLaMo 檢查（略過 `editedAt`）；註解 |
| `imt-lite/selection.js` | `translateSelectionPlamo` 命中後檢查；註解 |
| `imt-lite/subtitles.js` | `translateSubtitlesPlamo` 命中後逐句檢查；兩處 `recent.slice(-2)` → `pickContext`；註解 |
| `imt-lite/input.js` | 不改程式（錯誤經 `PLAMO_PUBLIC`）；註解補 `sameLang` 的變化 |
| `imt-lite/live.js` | `start` 記 `s.bench`（請求明確帶 `metrics:true`）；`pumpPlamo` 的 log 加 `reused=1`、bench 會話的項目多 `reused`／`plamoMs`；檔頭註解 |
| `imt-lite/tools/live-bench.js` | `createCollector`、`summarize`、`formatSummary` 加沿用統計 |
| `imt-lite/test-fixtures/fake-llama-server.js` | 新記號（見包 2） |

---

## 分包步驟

每包都先寫失敗測試、再改程式；跑 `npm test`（`node --test test/*.test.js`）全綠才進下一包。已確認存在的測試檔：`test/live-plamo.test.js`、`test/plamo-routes.test.js`、`test/plamo-translate.test.js`、`test/live-interim.test.js`、`test/live-fast.test.js`、`test/live-bench.test.js`、`test/subtitles.test.js`。`test/plamo-check.test.js` 是新檔（已確認目前不存在）。

### 包 1：檢查函式（純函式，不接線）

- 改：新增 `plamo-check.js`；`FILLERS`／`isFillerOnly` 搬家並由 `live-plamo.js` 再匯出。
- 先寫的失敗測試（`test/plamo-check.test.js`）：
  - 例子表每一格各一個案例（應判壞的回對應 reason、不該判壞的回 ok）；
  - 前處理：標籤、實體、詞條、引號（整句是引號時照常檢查）；
  - `srcIsChinese`；直播 `srcLang` 不是 ja／ko 時 K／H 不做；
  - 重複規則在 5000 字的病態輸入下 50 ms 內回（比照 Codex#1 的做法，在子行程裡跑、設時限）；
  - `nearDuplicate`、`isCopyPair`、`pickContext` 的例子（見第 3 樣與下面的例子）。
- 既有測試：`live-plamo.test.js` 的語氣詞測試要照樣過（再匯出）。

### 包 2：接進推論層（第 1 樣的寫入側）

- 改：`live-plamo.js` 的 `inferOn`／`translateInterim`／`runOne`（傳 `srcLang`）、`ERROR_MESSAGES`；`plamo-translate.js` 的 `PLAMO_PUBLIC`；註解。
- 假 llama-server 加記號：
  - `QZCOPY`：content＝原文原樣；
  - `QZKANA`：content＝`譯:` 加一段固定的平假名句（例如「これはまだ日本語のままです」）；
  - `QZKANACTX`：有帶上下文才回假名句，沒帶就正常；
  - `QZFFFD`：content＝`譯:�<原文>`；
  - `QZREP`：content＝`譯:` 加 `我` × 12。
  - 原文要同時帶平假名，K／C 的原文條件才會成立，例如 `QZCOPYこれはテストです`。
- 先寫的失敗測試：
  - `plamo-routes.test.js`：上面「重現測試」三則（網頁、反白、影片字幕）；
  - 網頁判壞段 `fallback:true`、好段照常寫快取；
  - 輸入框 `QZCOPYこれはテストです`（目標 zh-TW）回 502 `PLAMO_INVALID`；
  - 反白的錯誤碼與狀態碼；
  - 影片字幕前文判壞 → 整段不寫。
  - `live-plamo.test.js`：
    - 有上下文時 `QZKANACTX` → 重試成功、`retried:true`、共 2 次推論；
    - 沒上下文時 `QZKANA` → **只 1 次**推論、丟 `PLAMO_INVALID`、`retried:false`；
    - 有上下文 `QZKANA` → 2 次後丟錯；
    - 判壞的那句不進 `recent`（下一句的提示沒有它）；
    - 暫定 `QZFFFD` → 1 次、丟錯；
    - log 有 `event=plamo-invalid reason=kana`，不含原文譯文。
  - 直播畫面路徑：`live-fast.test.js` 用假 plamo 丟 `PLAMO_INVALID` → 項目 `dst === src`、沒有 error 欄位、log `result=PLAMO_INVALID`。
- **會受影響的既有測試（grep 找到的候選，未實跑確認）**：它們用的是真管理器＋假 llama-server，原文平假名夠多，回聲譯文會被 K 判壞：
  - `live-plamo.test.js` 的「上下文合計字數上限」（「これはとても長い前の文で、…」）；
  - `plamo-routes.test.js` 的反白（「今日は良い天気です」）、輸入框 en（「こんにちは」）、長段落切片（「あいうえおかきくけこ。」×30）。
  - 處理原則：測試的重點和檢查無關時，把原文換成片假名、漢字或「の」為主的寫法，保留原本要測的東西；測試本來就在斷言「照抄算成功」時，改成斷言新行為。**不加任何關掉檢查的測試開關。**
  - 實作時先跑一次全套，把實際壞掉的清單列進交付說明。`live-interim.test.js`、`live-fast.test.js` 用的是假 plamo 物件，不受影響。

### 包 3：讀快取時檢查（第 1 樣的讀取側；D1 選 a 才做）

- 改：`webpage.js`、`selection.js`、`subtitles.js` 的 PLaMo 路徑。
- 先寫的失敗測試（`plamo-routes.test.js`）：
  - 先用 `s.srv.cache.set` 塞一筆壞譯文（`これはテストです` → 原樣），送同一段 → 不是命中、重新推論；
  - 同一筆加上 `editedAt` → 照用、不推論；
  - 反白、影片字幕各一則（字幕：整段有一句壞就整段重翻）；
  - Claude 與 Google 路徑的同樣快取不受影響（`webpage-google.test.js` 既有測試照過）。

### 包 4：上下文過濾（第 3 樣）

- 改：`live-plamo.js` 的 `contextNow`；`subtitles.js` 兩處；`plamo-translate.js` 的 `hist`。
- 先寫的失敗測試：
  - `live-plamo.test.js`：前一句用 `QZCOPY…` 讓譯文＝原文，但要讓它通過檢查——用片假名原文，例如 `QZCOPYホロライブ`（C 不判壞，因為只有片假名）→ 下一句的提示不含它；
  - 連續兩句近似重複（例如 `逃げてしまいます` 之後送 `逃げてしまいました`）→ 第二句的提示不含第一句；
  - 短句（`できましたか？` → `できました。`）照帶；
  - 過濾掉一對後不會補上更舊的。
  - `plamo-routes.test.js`：影片字幕同樣三則（看 `FAKE_LLAMA_LOG` 的 prompt）。
  - `plamo-translate.test.js`：切片時上一片是照抄 → 下一片不帶。
- 既有測試：「逐句翻譯：帶前 2 句」那則的句子都短於 8 字、譯文有 `譯:` 前綴，照過。

### 包 5：暫定沿用（第 2 樣）＋量測欄位

- 改：`live-plamo.js`（`lastInterim`、`ctxGen`、`runOne` 比對）；`live.js`（`s.bench`、log、項目欄位）；`tools/live-bench.js`。
- 先寫的失敗測試（`live-plamo.test.js`）：
  - 暫定 `X` 成功 → 定稿 `X`：**不送 /completion**、回 `reused:true`、`ms:0`，下一句的提示含 `X` 這一對（recent 照常推進）。
  - 不沿用的情況，各一則，都要照常推論：
    - 原文差一個字；
    - 暫定之後另一句定稿推進了 recent（`ctxGen` 變了）；
    - 期間改了 `live.plamoGlossary`、使這句命中的詞條改變；
    - 換了模型（`modelPath` 不同，可用 `FAKE_LLAMA_ECHO_MODEL`＋改 `plamo.size` 觸發）；
    - 暫定被 signal 取消、逾時（`QZSLOW`）、截斷（`QZLIMIT`）；
    - 暫定通過、但定稿的 `srcLang` 讓檢查不過；
    - `reset()` 之後。
  - `live-interim.test.js`：假 plamo 回 `reused:true` → log 有 `reused=1`；`/start` 帶 `metrics:true` 的會話，項目有 `reused`、`plamoMs`；只開暫定（沒帶 metrics）的會話項目**沒有**這兩欄。
  - `live-bench.test.js`：收集器與摘要算出沿用句數與比例。

### 包序

1 → 2 → 3（D1 決定）；4 在 5 之前（5 依賴 `contextNow(src)` 與 `ctxGen`）。每包各自送審；送審指示附「安全方向與不處理清單」。

---

## 相容性（F）

- 以伺服器為主，**腳本不改**（版本維持 0.15.48），`MIN_SCRIPT_VERSION` 維持 `0.15.46`。
- 新錯誤碼 `PLAMO_INVALID` 只出現在反白、輸入框的錯誤回應（502＋固定訊息）。新舊腳本都走一般失敗訊息，不會誤判成「本機模型無法使用」（不在 `PLAMO_UNAVAILABLE_CODES`）。
- 網頁、影片字幕、直播的回應形狀不變（判壞時用既有的 `fallback:true`、顯示原文）。
- 直播的 `reused`／`plamoMs` 只在請求明確帶 `metrics:true` 的會話出現（只有 live-bench 會送）。
- 快取格式、快取鍵都不變。讀取側的檢查只影響「用不用」，不改寫、不刪檔；回到舊版時舊版照舊讀。
- log：新增 `event=plamo-invalid`、`event=plamo-check watch=copy-latin`；`event=sentence` 沿用時多 `reused=1`。都不含原文、譯文。

---

## 真機驗收（H；需要本機 PLaMo 模型在跑，2B 為主，8B 抽查）

依專案規定：會動到畫面的功能要用 Claude in Chrome 在使用者的 Edge 實際操作、逐張截圖看（頁首、正文、頁尾、選單）；自動測試與計數只當輔助。回報分開寫「截圖看過的」和「只有程式驗的」。

**要截圖看的**：
1. **網頁翻譯（PLaMo）**：
   - 一個日文頁面：新舊兩版各翻一次並截圖，對照有沒有本來翻好、現在變回日文的段落；有的話到設定頁的快取瀏覽頁找舊版的譯文，判斷是抓對還是誤判。
   - 一個帶日文歌名或作品名的 zh-TW 論壇頁：段落維持原文（不是怪字或空白），版面沒有跳動，捲動後不會一直重送（同時看伺服器 log 的請求數）。
2. **直播字幕快速模式＋暫定**：一段日文直播或影片。字幕正常、沒有閃一下或重複一行（沿用的句子），定稿與暫定交接自然；log 有 `reused=1`。
3. **影片字幕（PLaMo）**：一部有日文字幕的影片，字幕正常顯示。
4. **反白**：日文句子反白翻譯正常。遇到 `PLAMO_INVALID` 的失敗訊息畫面只能用假件或程式驗（真模型無法穩定製造），照實標「只有程式驗」。

**只能程式驗的**：
- 判準本身、重試次數、不寫快取、讀快取的處理、提示內容、沿用條件（自動測試）。
- 差異比對：日文段落約 100 段、直播句子約 200 句，新舊兩版各跑一次，列出新版判壞或輸出不同的每一句逐條人工看，統計抓對、誤判、放過。誤判超過「放過的壞譯文數的一成」就回頭調門檻。這個數字是驗收用的經驗值，不是硬規則，結果交使用者看。
- live-bench：同一個 WAV 新舊兩版各跑 `--runs on`，記沿用比例、endToFinalMs 的 P50／P90 差。
- `event=plamo-invalid` 在一般使用一小時裡的次數，按 reason 與 caller 分。

---

## 不做什麼

- 不改 Claude、Google 引擎的路徑；不自動改用別的引擎。
- 不做台灣用語正規化、預熱、原文語言標記（研究文件的其他建議，另案）。
- 不做 mojibake、意思層面、長度爆量的檢查。
- 不加「沿用和重翻逐字比對」的影子模式。
- 不做「定稿等在途同文暫定」（D5 選 b 才做）。
- 不在中途換詞彙表時清直播的上下文（研究提到 VocaLume 有做，不在這次範圍）。
- 不改腳本、不改設定頁（除非 D4 選 c）、不改快取格式、不刪舊快取檔。
- 不加 README 說明（使用者看到的行為只是壞譯文變成原文；若要寫進「已知限制」，主對話另提）。

---

## 未驗證的假設

1. 所有門檻（3 個、0.3、4／8 次、8 字、6 成）沒有用本專案語料量過，靠真機差異比對校正。
2. llama.cpp 在多格（`-np` > 1）時同一提示是否逐字可重現：沒量過。影響兩件事——「第一次沒帶上下文就不重試」省下的推論是否有時能救回；沿用的譯文是否和重翻逐字相同。
3. 暫定沿用的命中率（定稿原文和最後一次翻成功的暫定逐字相同的比例）不知道。可能偏低，要 live-bench 量。
4. PLaMo 2B／8B 實際多常殘留假名、照抄、吐亂碼：研究文件說常見，但沒有數字。
5. `srcIsChinese` 的字表在現代日文裡不出現：憑語言知識挑的，沒用語料查過。
6. 會受影響的既有測試清單是 grep 推估，沒實跑。
7. 腳本收到 `PLAMO_INVALID` 時的畫面：依程式（`selectionOutcome`、輸入框的同類處理）推定是一般失敗訊息，沒截圖。
8. 網頁 fallback 純文字段標成 failed 後畫面上有沒有標記：推定沒有，要截圖確認。
9. V8 的 `\p{Script=Hiragana}` 等屬性對「ー」「・」「゛」的歸類：實作時用測試釘住。
10. 使用者現有快取裡有多少 PLaMo 壞譯文：不知道。
11. `.claude/state/handoff-2026-12-10/` 底下的 WAV 內容與可用性：沒聽過，也可能已被清掉。

---

## 需要使用者決定的事

- **D1 舊快取裡的壞譯文**：a）只對 PLaMo 項目讀出時檢查，判壞當沒命中，使用者改過的不檢查（**建議**）；b）不處理，請使用者自己清快取；c）讓所有 PLaMo 快取作廢（好的也重翻）。
- **D2 英文整句照抄**：a）這版不判，只記次數（**建議**）；b）判「像句子的」英文照抄（至少 4 個字、有小寫單字、沒有網址或程式符號）。b 會誤傷英文歌名、標語。
- **D3 直接生效或先觀察**：a）直接生效，上線前用真機差異比對把關（**建議**）；b）先只記 log 一週，再開判壞。
- **D4 開關**：a）不加（**建議**）；b）config.json 隱藏鍵；c）設定頁核取方塊。
- **D5 定稿來時在途的同文暫定**：a）這次不做，先用 live-bench 量沿用率（**建議**）；b）包 5 一起做：定稿原文和在途暫定相同時不取消、等它的結果。

## 修訂 1（Codex 審計畫後；與前文衝突處以本節為準）

### R1　暫定翻譯用的上下文版本，在「取上下文的那一刻」就記下來

- 前文是在 `translateInterim` 成功時才記 `ctxGen`。但暫定翻譯不在定稿的序列化鏈裡跑：暫定 A 還在推論時，另一句定稿 B 可以先完成並更新 `recent`。等 A 完成才記版本，會把「用舊上下文翻出來的暫定」標成符合目前的上下文，定稿就可能錯誤沿用。
- 改成：`translateInterim` 在組提示、讀 `recent` 的同一個同步區段取 `ctxGenAtCapture`（連同當時的詞彙表命中結果、模型、目標語言），整包跟著這次暫定的結果存；定稿比對用的是這個快照，不是完成時的值。`recent` 每次變動（加入、清空、會話重開）版本號加一。
- 測試：暫定 A 推論進行中（假 llama-server 延遲回應）→ 定稿 B 完成並更新 `recent` → A 完成 → 之後原文相同的定稿 A **不沿用**（重新推論）；對照組：中間沒有別的定稿 → 沿用。

### R2　判準的順序固定，豁免以「整個檢查」為範圍

- 前文把語助詞／口頭禪的豁免只掛在照抄規則 C 上，但「はいはい → はいはい」同時符合殘留假名規則 K（4 個平假名、比例 1），所以照表會被 K 判壞——和「這個例子應該放過」矛盾；照抄的例子也同時符合 K／H，「每列回哪個理由」不唯一。
- 改成固定順序、先中先回：
  1. **G（亂碼）**：見 R3。
  2. **原文與譯文正規化後相同**（照抄的情形）：只由規則 C 決定，**不再套 K／H**。C 的結果只有兩種：屬於豁免（語助詞／口頭禪表、長度不足門檻、純數字符號網址、原文沒有「目標語言不該有的文字」、各功能既有的略過規則）→ `ok`；否則 → `copy`。
  3. 原文與譯文不同：才套 **K／H（殘留）**，再套 **R（短迴圈重複）**。
- 直播在推論前就會略過語助詞，但共用的非直播路徑與讀快取時的檢查不會，所以豁免必須在檢查函式裡自己成立，不依賴呼叫端先濾過。
- 判準例子表每一列的「預期結果」照這個順序重寫成唯一值；測試逐列比對理由代碼。

### R3　亂碼檢查看原始輸出，去引號只用在殘留規則

- 前文在所有檢查之前先去掉引號內容與詞彙表的字。這樣譯文若是「譯文「\uFFFD」」，替換字元在引號裡被一起去掉，G 就看不到；控制字元、PLaMo 的標記出現在引號裡也一樣，壞輸出會進快取。
- 改成：**G 一律對原始輸出檢查**（U+FFFD、控制字元〈換行與定位字元除外〉、PLaMo 提示用的標記字串、原文沒有而譯文出現的私用區字元）；「去掉引號內容與詞彙表的字」只是 K／H 計算比例前的前處理，不影響 G、C、R。
- 測試：引號內含 U+FFFD／控制字元／PLaMo 標記 → 判 `garbage`；引號內是沒翻的日文歌名（正常保留）→ `ok`。

## 修訂 2（實作與真模型把關後；與前文衝突處以本節為準）

### 實作時的落差

- 亂碼的理由代碼統一成 `garbage`，細分放在 `detail`（`fffd`、`control`、`tag`、`pua`）；前文列的 `fffd`／`control`／`tag` 改成 detail。log：`event=plamo-invalid reason=garbage detail=fffd …`。
- 重複規則（R）：多字單位的最後一次可以少最後一個字（迴圈常以分隔字元串起、最後一個換成句號：「謝謝大家，謝謝大家，謝謝大家，謝謝大家。」），而多字單位本身是更短單位的重複時（「哈哈」）交給較短的單位判，7 個哈照樣放過。
- 推論參數抽成 `completionBody`／`parseCompletion`（live-plamo.js），管理器與開發用的 `tools/plamo-check-eval.js` 共用，不另寫一份。
- 讀快取時的檢查：`plamo-translate.js` 的 `checkCachedPlamo`（三個功能共用），`readCachedText` 多一個選填的 `accept`。

### 真模型把關（PLaMo 3 2B，275 筆語料：日文口語 131、日文網頁段落 55、英文段落與口語 26、繁中夾日文 21、韓文 16、原文是繁中 10、其他目標語言 16）

第一輪 227 筆判壞 2 筆、第二輪補 48 筆刁鑽樣本後又判壞 3 筆，人工看過**全是誤判**（正確譯文）。處理（都往安全方向，寫進測試）：

1. **中文原文的記號擴大**：除了前文的字表，另加中文全形逗號「，」、中文虛詞（很跟您哪啦喔哦呀嘛吃）、日文寫成不同字形的繁體字與簡體字（灣國學…／门问电…；和日文新字體同形的「写、当、区、号、画」不收）。誤判例：「我最近在追ぼっち・ざ・ろっく！，劇情超可愛。」「昨天在日本買了ポッキー跟じゃがりこ，回台灣分給同事。」照抄。
2. **日文語法的跡象**（K 與「以假名為準的照抄」只對有跡象的原文做）：原文沒有漢字，或帶平假名的假名串至少 2 段、被漢字或標點隔開。中文句子夾一個日文名字時平假名都擠在那一段。誤判例：「我最近在追ぼっち・ざ・ろっく」照抄。語料裡有 3 個以上平假名的日文句子約 95% 有這個跡象。
3. **整句只是引號或書名號裡的一個名字 → 照抄不判**（和不處理清單「引號、書名號裡沒翻的日文、韓文」同一類；G 照樣先查原始輸出）。誤判例：「『ぼっち・ざ・ろっく！』」→「《ぼっち・ざ・ろっく！》」。
4. **H 只算諺文音節**（가–힣），單獨的字母（ㅋㅋ、ㅎㅎ、ㅠㅠ）是笑聲、表情。誤判例：「ㅋㅋㅋㅋ 진짜 웃기다」→「ㅋㅋㅋㅋ 真的好笑」。

調整後重跑 275 筆：判壞 0 筆。日文原文的正確譯文在引號外沒有留任何平假名，所以 K 的比例門檻（0.3）沒有被語料推翻也沒被校正。

### 不處理清單的增補

**會往安全方向錯（壞譯文被放過）——已知、不處理**（接在前文清單後面）：

11. 原文帶中文全形逗號「，」、中文虛詞、繁體／簡體專用字（含日文人名的舊字體，例：渡邊、齋藤、來週）→ 當中文原文，K 與以假名為準的照抄都不做。
12. 有漢字、但帶平假名的假名串只有一段的日文短句（「関係者によりますと」「格闘戦などを」）→ K 與以假名為準的照抄都不做。
13. 整句只是引號或書名號裡的一個名字被照抄 → 不判。
14. 諺文的單獨字母（ㅋ、ㅎ、ㅠ）殘留不算。
15. 整句（去掉空白與標點）只是詞彙表／人名對照表裡明確對成原樣的名字（さくらみこ→さくらみこ）被照抄 → 不判（Codex 審查 finding 1）；名字以外還有沒翻的原文照判。前文危險方向第 2 條只剩「詞彙表裡沒有」的名字。

**會往危險方向錯——已知、接受**：第 3 條（中文原文夾平假名）縮小為「沒有上述任何中文記號、而且平假名分散在兩段以上」的中文句子（例：「剛剛看完すずめの戸締まり」若被照抄）。

### 上下文過濾（第 3 樣）的真模型前後比較：變差多於變好，**這次不生效**

176 句（重複口頭禪 20、相近句 20＋30、短問短答 16、真實新聞辨識 45、遊戲直播辨識 29、相鄰重複口頭禪 16），舊取法、新取法各跑一次，舊取法另跑第二次量雜訊（llama-server 的提示快取狀態不同時同一個提示也會出不同譯文：4 句）。過濾真的生效（帶的上下文變少）而譯文不同的 11 句：變好 1、變差 2（「私はこのゲームが好きでした。」舊：我以前很喜歡這款遊戲 → 新：我很喜歡這款遊戲，丟了過去式；「けんさん」舊：健先生 → 新：Ken桑，和前兩句的譯法不一致）、差不多 8。研究文件說的「舊譯文被當範本、時態被抄錯」在這批語料裡一次都沒出現。

依把關規則（變差的比變好的多就不硬合），`contextNow`、影片字幕、切片的上下文改回原本的取法；`pickContext`、`nearDuplicate`、`isCopyPair` 留在 `plamo-check.js`（`tools/plamo-check-eval.js --mode context` 用它做比較），之後有更多語料再決定。暫定沿用（第 2 樣）照常生效，它不依賴過濾。

### 未驗證假設的更新

- 第 2 條（同一提示是否逐字可重現）：1 格時重跑整批 227 筆逐字相同；但同一句在不同的前文之後送（提示快取的狀態不同）會有少數輸出不同（176 句裡 4 句）。暫定沿用的理由本來就不依賴逐字相同。
- 第 4 條（PLaMo 多常殘留、照抄、吐亂碼）：這批獨立句子裡 2B 一次都沒有殘留平假名、亂碼、迴圈；帶上下文的連續句也沒有。實際頻率仍要看真機 log 的 `event=plamo-invalid`。

## 計畫審查紀錄

- Codex plan-review 第 1 次（needs-attention，1 high＋2 medium，全部採納，寫成修訂 1）：①暫定翻譯的上下文版本要在取上下文時就記下，否則推論期間上下文變了仍會被沿用（R1）；②語助詞的豁免只掛在照抄規則上，會被殘留假名規則判壞，判準順序與豁免範圍要定清楚（R2）；③先去引號再做所有檢查會讓引號裡的亂碼漏掉（R3）。
