# Yakuru 待辦第 4 批：PLaMo 譯文連結前多「〈」（伺服器）＋超過 60 個文字節點的段落整段不翻（腳本）（程式 0.16.12、腳本 0.15.66）

## 審查後修訂

Codex 審計畫提出 2 條，都採納：

1. **逐片刪掉配不上對的〈〉會拆掉跨片的合法引號**（high）。改成兩層：
   - 逐片（`repairAngleTags`）只修看得出是標籤的地方，**只插入、不刪字**：`〈a i=k>` 補成 `〈<a i=k>`、`〈/a>` 換回 `</a>`、連結缺 `</a>` 而緊接著〉時把 `</a>` 補在〉**前面**（〉留著，不會吃掉下一片收尾的合法〉）。
   - 刪字移到整段層（`dropStrayAngles`）：各片接回之後、`fromHtml` 驗標籤與換回 ⟦k⟧ 之前，條件是整段原文沒有〈〉，只刪整段都配不上對的〈〉。
   - 傳給下一片的上下文用 `angleContext`（b'）：以目前為止已翻好的各片配對，配不上的〉拿掉、配不上的〈有兩個以上才拿掉。和「上下文只修標籤」（a）的真機比較見問題 1「做法 3」。
   - 讀快取的規則（`plamo-cache-angle`）改用和整段清理同一個 `strayAngles`。
   - 修訂後的做法重新套到 1433 筆帶標記的快取譯文：仍只改到 Matcha 那 1 筆。
2. **Matcha 的 Edge 驗收要確定用到的是那筆舊快取**（medium）：驗收前先把網頁引擎切回 PLaMo、確認伺服器 log 出現 `event=plamo-cache-angle`（表示讀到的是要作廢的舊譯文）。標點的判準改成「沒有落單或多餘的〈；合法成對的〈…〉保留」。

## 機制筆記

- **系統與職責**：
  - 網頁翻譯時，腳本 `yakuru/userscript/translate.user.js` 把段落編成帶行內標記的文字送到伺服器 `yakuru/webpage.js`。
    - 新格式「行內重排」：只標行內元素，一個元素一組 `⟦k⟧…⟦/k⟧`。
    - 舊格式 marks：每個文字節點一格。
    - 都不行時逐節點翻：每個文字節點各送一筆。
  - 引擎是本機模型 PLaMo 時，伺服器走 `yakuru/plamo-translate.js`：⟦k⟧ 換成 `<a i=k>…</a>` 送給 llama-server，回來補 `</a>`、比對標籤編號，再換回 ⟦k⟧。
- **症狀所在**：
  - ①PLaMo 有時在每個 `<a` 前面多寫一個「〈」。標籤都還在，所以驗得過，也照樣寫進快取。
  - ②「僅顯示譯文」模式下，一段超過 60 個文字節點時，腳本在分類那一步就整段略過（`too-many-nodes`），三種引擎都一樣，畫面上就是「這段沒翻」。
- **現況為何如此**：
  - ①的驗證只看標籤，不看標籤外多出來的字。選 `<a i=k>` 寫法時量的是「標籤合格率」，所以沒看到這個現象（`plans/imt-lite-plamo-inline.md` 13–16 行）。
  - ②是 0.15.0 原地換字設計時留下的已知限制（`plans/imt-lite-web-redesign.md:80`）：「真機驗收時在維基百科看實際會不會遇到，再決定要不要分批逐節點翻」。沒有任何測試鎖住這個略過。
- **改什麼、牽動誰**：
  - ①只改 PLaMo 帶 units 的 html 路徑：逐片補 `</a>` 之前先修標籤（只插入）、整段接回後拿掉配不上對的〈〉、傳給下一片的上下文先清過；另加一條讀快取規則。Google、Claude、PLaMo 純文字路徑都不經過這裡。
  - ②只改腳本：超過 60 個節點、但要送的節點不超過 60 時不略過，先試新格式、不行就直接逐節點。三種引擎都開放，理由見「問題 2：引擎範圍」。
- **怎麼驗整個系統**：
  - 單元測試用真機重放抓到的實際模型輸出字串。
  - 瀏覽器測試用 Avogadro 首段的真實結構（73 個文字節點）。
  - 用真的 PLaMo 重放 Matcha 那段。
  - 最後在使用者的 Edge 截圖看 Matcha 與 Avogadro 兩頁。

## 這一版做什麼

`.claude/state/todo.md` 最後三條裡的前兩條，兩條都是使用者現用版本（程式 0.16.7、腳本 0.15.62）就有的舊問題：

1. **問題 1（伺服器）**：PLaMo 行內重排的譯文裡，每個連結前多一個「〈」。修輸出，再讓快取裡已經存壞的那筆自動重翻。
2. **問題 2（腳本）**：僅譯文模式下，超過 60 個文字節點的段落不再整段略過。

第三條（行內單位「外包一層」裡的連結字很少時照舊留英文）不在這一版。

調查用的腳本與輸出都在 `C:\Users\micke\AppData\Local\Temp\claude\s\442189791518\scratchpad\plamo-old\`，下面只寫檔名：

| 檔案 | 用途 |
|---|---|
| `replay.js` | 自己起一份 llama-server（埠 18801，2B 模型，`-np 1`），照 `plamo-translate.js` 的切片與上下文重放，印模型原始輸出；`FIX=1` 時套修正原型 |
| `fixangles.js` | 修正原型（審查前的逐片刪除版，已不用） |
| `replay2.js` | 實作後的重放：用 worktree 真正的 `createPlamoTranslator`，推論層換成直接打自己起的 llama-server；`Y=` 指向別的 worktree 可跑改動前；`CTX=a` 比較另一種上下文 |
| `scan.js` | 唯讀掃快取 |
| `scan2.js` | 唯讀：實作後的 `dropStrayAngles`／`strayAngles` 套到全部帶標記的快取譯文 |
| `avogadro.test.js` | 載入 worktree 的瀏覽器測試工具重現問題 2；也含在記憶體裡改腳本的修法原型 |

---

## 問題 1　PLaMo 譯文每個連結前面多一個「〈」（伺服器）

### 現象

- 頁面：英文維基 Matcha「In Japan, illustrations of "matcha jars" (抹茶壺…」那段，18 個行內單位，`toHtml` 後超過 400 字，切成 3 片。
- 快取檔 `034e468e…2ba2f7.json` 的譯文是「在日本，〈⟦1⟧抹茶壺⟦/1⟧〉（在此指〈⟦2⟧抹茶壺⟦/2⟧，即指〈⟦3⟧茶壺⟦/3⟧）…藝術鑑賞家〈⟦7⟧能阿美⟦/7⟧…〈⟦15⟧永祿〉2 年）中，〈⟦/15⟧⟦16⟧抹茶⟦/16⟧…」。
- 「〈」共 16 個、「〉」只有 2 個。

**真機重放**（`out-matcha.txt`）和快取逐字相同。第一片的模型原始輸出：

```
在日本，〈<a i=1>抹茶壺</a>〉（〈<a i=2>抹茶壺</a>，在此指〈<a i=3>茶壺</a>）的插圖出現在〈<a i=4>君台觀左右帳記</a>（〈<a i=5>君台觀左右帳記</a>，字面意思為「供君王觀賞之物品評鑑記」）中，這是一本由藝術鑑賞家〈<a i=7>能阿美</a>等人編撰的〈<a i=6>室町時代</a>藝術鑑賞與室內裝飾手冊，
```

第三片：

```
…在現存最古老的宗阿美本手稿「〈<a i=14>東北大學</a>手稿」（日期為 1559 年，即〈<a i=15>永祿〉2 年）中，〈<a i=16>抹茶</a>字被註釋為…
```

這裡 `<a i=15>` 沒有寫 `</a>`，寫成了「〉」。`closeOpenLinks`（`plamo-translate.js:404-427`）把 `</a>` 補在下一個 `<a i=16>` 前面，連結 15 因此變成「永祿〉2 年）中，〈」。

### 觸發條件（真機重放，`out-cases1.txt`、`out-cases2.txt`）

| 變化 | 「〈」 | 備註 |
|---|---|---|
| 第一片照原文送 | 7 個 | 一對〈〉＋其餘落單 |
| 拿掉包住連結 1 的 `"` | 0 | |
| 改成彎引號 “” | 有 | 另外出現 `〈a i=7>`：`<` 本身被寫成〈，標籤毀掉，整段退回 |
| 引號移進連結裡（`⟦1⟧"matcha jars"⟦/1⟧`） | 0 | 模型改用「」《》 |
| 只留前兩個單位 | 0 | |
| 整段拿掉所有 `"` | 0 | 只剩一對正常的〈…〉 |
| 整段改成彎引號 | 5 個 | |
| 第二片單獨送（不帶上下文） | 0 | |
| 第三片單獨送（不帶上下文） | 0 | |
| 第三片拿掉連結 14 外的引號 | 4 個 `〈a i=` | 標籤毀掉，整段退回 |

### 原因

- PLaMo 2B 會把 `<a i=k>` 的 `<` 和中日文的角括號「〈」搞混。
- 最容易觸發的是英文引號緊貼連結開頭（`"<a i=1>…</a>"`）：模型把這對引號譯成〈〉、緊貼標籤。之後在同一段輸出裡，每個 `<a` 前都照抄一個「〈」，這是溫度 0 下的自我重複。
- 下一片會被上一片的譯文（當成上下文送進去）傳染。第二、三片單獨送時都很乾淨。
- 同一種混淆還有兩種樣子：
  - 把 `<` 直接寫成「〈」（`〈a i=7>`）：標籤驗不過，整段退回原文。
  - 把 `</a>` 寫成「〉」。
- 小改字串就會翻轉，沒有可靠的單一觸發規則。

### 有多常見

`scan.js`（唯讀，`out-scan.txt`）：

- 使用者快取裡本機模型的網頁翻譯 2139 筆，帶標記的 617 筆（新格式 446、舊格式 171）。
- 「〈」緊貼標記、原文又沒有〈的：**1 筆**，就是 Matcha 這段，約占新格式的 0.2%。
- 《》「」都成對；沒有其他落單符號。（）不成對的 5 筆另有原因，不在範圍。
- 被毀掉標籤、整段退回的不會留在快取裡。正式伺服器的日誌顯示：新格式送了 442 段，標籤不合格退回 2 段（`PLAMO_TAGS` 2）。是不是這種混淆造成的，無法確認。

### 為什麼當初這樣寫

- `plans/imt-lite-plamo-inline.md` 用 22 段量過四種送法，選了「只有連結一對 `<a i=k>`」（22/22 標籤合格、最快）。
- 驗證全靠標籤：逐片的 `sameTags` 與整段的 `fromHtml`／`inlineOk`。標籤外多出來的字不在檢查範圍。
- 「〈」不影響標籤，所以量的時候、驗的時候都不會被注意到。

### 做法

分兩層。兩層都只在「**整段**原文沒有〈也沒有〉」時動手，原文有任何〈〉就整段不碰。

#### 1. 逐片：`repairAngleTags(text, dst)`（`yakuru/plamo-translate.js`，接在 `closeOpenLinks` 後面）

每一片譯文回來、`closeOpenLinks` 之前呼叫。**只修看得出是標籤的地方，只插入、不刪任何字**：

1. **〈取代了 `<`**：
   - 〈後面緊接開標籤的樣子（`a i=k>`，認空白、大小寫、屬性引號）→ 在〈後面補 `<`，〈本身留著。例：`〈a i=7>能阿美</a>` → `〈<a i=7>能阿美</a>`。
   - `〈/a>` → `</a>`（這個〈本來就是 `<`）。
2. **`</a>` 被寫成〉**：開著的連結在下一個開標籤（或這一片結尾）之前沒有自己的 `</a>`，而且在任何標籤之前先遇到〉→ `</a>` 補在〉**前面**，〉留著。
   - 連結文字裡有〈的不補（〈X〉在連結裡）。
   - 例：`〈<a i=15>永祿〉2 年）中，〈<a i=16>` → `〈<a i=15>永祿</a>〉2 年）中，〈<a i=16>`。
   - 開標籤照 `closeOpenLinks` 的 `A_TAG_RE` 認，`<A I="2">` 也認得。

這一層不刪〈〉，所以跨片的合法引號（開的〈在這一片、收的〉在下一片）不會被逐片吃掉；「〉換成 `</a>`」也改成「補在〉前面」，下一片收尾的合法〉不會被拿去當 `</a>`。

#### 2. 整段：`dropStrayAngles(text, joined)`

各片 `joinPieces` 接回之後、回傳給 `webpage.js`（再做 `fromHtml`、`inlineOk`、換回 ⟦k⟧）之前呼叫：

- `strayAngles(text, joined)`：原文有〈〉回 `null`；否則由左到右用堆疊配對，回傳整段都配不上對的〈、〉的位置。
- 只刪這些位置。成對的一律保留：`〈<a i=1>抹茶壺</a>〉`（原文 `"…"` 的合理譯法）、跨片的〈…〉都留著。
- ⟦k⟧ 與 `<a>` 寫法結果相同（只看〈〉本身），所以讀快取的規則可以直接用同一個函式判 ⟦k⟧ 寫法的快取譯文。

#### 3. 傳給下一片的上下文：`angleContext(text, outs)`

`hist = [{ src: piece.text, dst }]` 的 `dst` 改成 `angleContext(text, outs)`，只影響上下文，不影響輸出。

上下文要清：真機重放顯示，帶著「每個連結前一個〈」的上下文，下一片會照抄。但逐片時還不知道整段怎麼配對，所以用「目前為止已翻好的各片接起來」來配對，只動最後一片：

- 配不上的〉一律拿掉（開的〈只可能在前面，後面的片補不回來）。
- 配不上的〈**有兩個以上**才拿掉；只有一個時保留。跨片的合法引述這時只會有一個還沒收尾的〈；落單的那種是每個連結一個、一次好幾個。

**選這個（以下稱 b'），不選「上下文只修標籤、不清〈」（a）**：真機重放（`replay2.js`，`out-b4-ctxa.txt`／`out-b4-ctxb.txt`）同一段 Matcha：

| 上下文 | 三片原始輸出的〈合計 | 整段清理後 |
|---|---|---|
| a：只修標籤 | 16 | 2 對成對（〈抹茶壺〉、〈永祿〉） |
| b'：`angleContext` | 9（第二、三片的連結前都沒有〈） | 3 對成對（〈抹茶壺〉、兩個〈能阿美本〉——原文是 `"Nōami-bon"`／`"Sōami-bon"`） |

兩種最後輸出都乾淨；b' 從源頭減少傳染，最後一層清理要刪的少很多，萬一配對判錯影響也小。跨片合法引號的保留由單元測試鎖住（真機構造不出來，見「真 PLaMo 重放」）。

#### 4. 呼叫點：`translate()`（620 行起）

```js
const dst = html ? closeOpenLinks(repairAngleTags(text, r.dst)) : r.dst;
…（sameTags／pieceOk 檢查不變）
outs.push(dst);
hist = [{ src: piece.text, dst: html ? angleContext(text, outs) : dst }];
…
const joined = joinPieces(pieces, outs, targetLang);
return { dst: html ? dropStrayAngles(text, joined) : joined, ms, retried, pieces: pieces.length };
```

- 標籤修正在 `closeOpenLinks` 之前：`</a>` 先放在〉前面，不會被補 `</a>` 那一步拉長連結。
- 不帶 `html` 的路徑（PLaMo 舊格式、反白、輸入框、字幕）完全不經過。
- `module.exports` 加 `repairAngleTags`、`strayAngles`、`dropStrayAngles`、`angleContext`。

#### 5. `yakuru/webpage.js`：讀快取多一條規則

放在 `translateWebpagePlamo` 的 `accept` 裡。順序：使用者改過照用 → 現有的 `plamoNeedsResplit` → **新規則** → `checkCachedPlamo`。

新增 `plamoStrayAngle(e, hit)`（1230 行），全部成立回 true：

1. `e.units` 存在。
2. `hit` 沒有 `editedAt`。
3. `strayAngles(e.text, hit.data.text)` 不是 `null`、也不是空陣列——**和整段清理同一個函式**：原文有〈〉不判；譯文有整段配不上對的〈〉才算。

成立就回 false（當沒命中、重翻），並記一行 `event=plamo-cache-angle`（不含原文、譯文）。

- **不需要另加標記欄位**：和 0.16.9 的 `split: 2` 不同，這條比的是譯文本身。重翻的結果經過整段清理，一定沒有配不上對的〈〉，下次就命中。
- 重翻失敗（退回原文）時，舊的那筆留著，下次讀到會再試。代價和 0.16.9 的重切規則相同。
- **目前會命中的只有 1 筆**（`scan2.js`，見下）。
- 快取鍵不變。Claude、Google 的快取不走這個 `accept`。

### 為什麼不用其他做法

| 做法 | 為什麼不用 |
|---|---|
| 逐片就刪配不上對的〈〉（審查前的版本） | 跨片的合法引號會被拆掉：開的〈在第一片配不到、收的〉在第二片配不到，兩片各刪一半；「〉換成 `</a>`」也會吃掉下一片收尾的合法〉 |
| 換標籤寫法（例如 `<b i=k>`） | 要重做 22 段的量測；`INLINE_VERSION` 換版，所有 PLaMo 帶 units 的快取失效；`<` 的混淆不一定消失 |
| 不帶上下文重試那一片 | 第一片本來就沒有上下文，修不到；時間加倍 |
| 判成壞譯文、退回原文 | 整段變回英文，比現在的「多一個〈」更糟 |
| 寫進提示詞 | PLaMo 用官方翻譯格式，沒有放指示的位置 |

### 和知識庫規則的衝突（審查請看）

`docs/knowledge/pitfalls/dont-rewrite-llm-free-text-by-position.md` 規定：不要用程式按位置或形狀改寫模型回傳的自由文字。這次是有意識的例外，理由與限制如下：

- **只動原文裡沒有的符號**：整段原文有任何〈〉就整段不動。
- **刪字只在整段層、只刪整段都配不上對的〈〉**：這種〈、〉在任何中日韓文裡單獨出現都不合法；成對的（包括跨片的）一律保留。
- **逐片層只插入、不刪**：只修「〈＋標籤樣子」與「連結缺 `</a>`、緊接著〉」兩種，都是標籤已經壞掉、不修就整段退回或連結被拉長的情況。原本 `closeOpenLinks` 已經在猜 `</a>` 的位置（補在下一個開標籤前），這裡只是改成猜在模型寫〉的地方。
- **已用真實資料逐筆比對**：`dropStrayAngles` 套到使用者快取全部 1433 筆帶標記的網頁譯文（PLaMo 617、Google 569、Opus 202、Haiku 38、Sonnet 7），只改到 Matcha 那 1 筆。
- 照那份知識頁的「怎麼驗」，測試列出「模型寫對、程式不可以改」的輸入（見下面測試 4）。

### 測試（先寫、要先失敗；實作前 6 則全部失敗、實作後通過）

**`yakuru/test/plamo-translate.test.js`**，緊接「上一個 `<a>` 還沒關就開下一個」那一則（508–590 行）。用假的推論層記下每一片收到的 `text` 與 `history`：

1. **Matcha 真機三片**（原文、三片原始輸出逐字貼上）：
   - 最後輸出只剩 `〈⟦1⟧抹茶壺⟦/1⟧〉` 與 `〈⟦15⟧永祿⟦/15⟧〉` 兩對，其餘〈拿掉；連結 15 只包「永祿」。
   - 傳給第二片的上下文已沒有落單的〈（只剩那一對）；傳給第三片的上下文沒有〈〉。
2. **跨片的合法引述**：兩片原文都沒有〈〉，譯文第一片開〈、第二片收〉：
   - 整段輸出保留這一對；傳給第二片的上下文保留第一片的〈。
   - 第二片連結漏寫 `</a>`、緊接著〉→ `</a>` 補在〉前面，〉照留（不被當成 `</a>` 吃掉）。
3. **〈取代了 `<`**：彎引號變化的 `〈a i=7>`、第三片無引號變化的 4 個 `〈a i=14..17>`（真機字串）、`〈/a>`、`〈A I="1">` → 標籤合格、配不上的〈在整段拿掉。
4. **不可以改的**（輸出逐字相同）：
   - 原文有〈〉（連落單的也留著）。
   - 譯文的〈〉本來就成對：貼著標籤、在連結裡、和連結無關。
   - 譯文沒有〈〉。
   - 漏寫 `</a>` 但〉前面的連結文字裡有〈：不補。
   - 不帶 `html`：同樣的輸出原樣回傳。
5. **永祿〉**：前面沒有開著的〈時，`</a>` 補在〉前面、落單的〉在整段拿掉；前面有〈時成一對保留。
6. **`strayAngles`／`dropStrayAngles` 本身**：原文有〈〉回 `null`；否則回配不上對的位置；⟦k⟧ 與 `<a>` 寫法結果相同。

**`yakuru/test/plamo-routes.test.js`**，緊接 B18a 快取重翻那一則（679 行），沿用它的假 PLaMo 與快取：

1. 預先放一筆帶 units、原文沒有〈、譯文有配不上對的〈的快取：
   - 這次請求當沒命中、送 PLaMo 重翻；log 有 `event=plamo-cache-angle`、不含原文。
   - 再送一次 → 命中、不送 PLaMo。
2. 以下都照用、不送：使用者改過的、原文本來有〈〉的、譯文成對的、不帶 units 的。

### 真 PLaMo 重放（實作後，已做）

自己起一份 llama-server（18801，2B 模型），`replay2.js` 用 worktree 裡真正的 `createPlamoTranslator`（只把推論層換成直接打 llama-server；只做第一次推論、不重試、不跑譯文檢查）。同一支腳本指向 `hant` worktree（改動前，65de872）跑「改動前」。

| 情況 | 改動前（`out-b4-before.txt`） | 改動後（`out-b4-ctxb.txt`） |
|---|---|---|
| Matcha 全段（3 片） | 寫進譯文：〈 16 個、〉2 個；連結 15 被拉長 | 〈〉3 對、都成對；連結前沒有落單的〈；連結 15 只包「永祿」 |
| 彎引號變化（`〈a i=7>`） | `PLAMO_TAGS`，整段退回原文 | 標籤修好、翻出來；只剩成對的〈抹茶壺〉 |
| 第三片拿掉連結 14 外的引號（4 個 `〈a i=`） | `PLAMO_TAGS`，整段退回原文 | 標籤修好、翻出來；沒有〈〉 |
| 跨片引號 X1、X2（自己寫的英文，引號跨過切片邊界、開引號緊貼連結） | 模型用「」、每片自己收尾，沒有〈 | 同左，輸出逐字相同 |

- **跨片合法〈〉在真機構造不出來**：模型遇到跨片的引號會在每一片各自收尾（`…漲跌。」「我們試圖…`），而且用「」不用〈〉。這個情況只由單元測試 2 鎖住。
- `scan2.js`（唯讀，`out-scan2.txt`）：網頁譯文 10198 筆、帶標記 1433 筆；`dropStrayAngles` 只改到 1 筆（Matcha，`034e468e…`）；PLaMo 帶 units 的 446 筆裡 `plamo-cache-angle` 只命中這 1 筆；原文本來有〈〉的 1 筆不判。

---

## 問題 2　超過 60 個文字節點的段落，僅譯文模式整段不翻（腳本）

### 現象

- 頁面：英文維基 Avogadro constant 首段「In chemistry, the Avogadro constant, commonly denoted N_A, …」。
- 「僅顯示譯文」模式下，這段一直是英文，同頁其他段正常。
- 主控台有一筆 `web-mark {"fail":1,"nodesFail":0}`，伺服器 log 有一筆「一段的行內標記對不上，退回原文」（items=1、fallback=1）。之前一直以為這兩筆是首段的。

### 原因：首段從來沒有送出去

- 首段有 **73 個文字節點**：真頁面（Parsoid HTML）與 `action=parse` 的 HTML 數起來都是 73，大部分來自引用編號的 `[`、`1`、`]` 與上下標。
- `classify`（`translate.user.js:15134`）在僅譯文模式下，`x.tnodes.length > WEB_MARK_MAX`（60，3391 行）就判成 `too-many-nodes`，整段略過。和引擎無關。
- 雙語模式照樣整段送（不受這條限制）。

**主控台那筆 `web-mark` 是第 9 段的**（「An amount of substance consisting of just a single elementary entity…」，約 48–52 個節點），不是首段。證據：

1. 正式伺服器 log 21:28:08.402：舊格式標記對不上（items=1、fallback=1）。21:28:10.487：`items=39 misses=22 fallback=0`，這是逐節點那一輪成功。
2. 快取 21:28:08.799–21:28:10.238 的新項目，全是第 9 段的文字片段（`An amount of substance…`、`, the reciprocal of the Avogadro constant…`）。
3. 快取裡沒有任何一筆含「conversion constant or ratio」：首段不論哪種格式都沒送過。

**`web-mark` 兩個欄位的意思**：

- `fail`：舊格式那段回來時被退回或解不開 → 設 `P.split = true`、改成逐節點重送（16006–16008 行）。
- `nodesFail`：逐節點那一輪有任何一筆被退回 → 整段保留原文，不再重送（16013 行）。
- 只有這一批有失敗時才印（16025 行）。逐節點成功的那一輪不印，所以只會看到 `fail:1`。

**第 9 段為什麼對不上**（真 PLaMo 重放，`out-avo.txt`）：

- 模型把一個收尾標記寫成 `⟦/33⟦`：`…一個（⟦/33⟦⟦34⟧N…`。
- 那正好在切片的邊界：舊格式用 `splitForPlamo`，片從第 33 格中間開始（`The fundamental definition…(⟦/33⟧`）。
- 這段最後逐節點翻好了，切片切開格子的問題**不在這一版**（見「不做什麼」）。

### 重現（`avogadro.test.js`，載入 worktree 的 `userscript-webpage-browser.test.js` 工具；頁面照真頁面結構手寫）

| 情況 | 結果 |
|---|---|
| 首段 73 個節點、PLaMo、僅譯文 | 掃描 `skipped:1`，首段沒有任何請求，維持英文 |
| 同一段拿掉 6 個引用編號（剩 55 個節點） | 送舊格式（55 格）→ 假伺服器退回 → 逐節點 38 筆 → 翻好；`web-mark` 是 `[{"fail":1,"nodesFail":0}]`，和使用者主控台相同 |
| 雙語模式 | 首段整段 941 字照送 |
| 記憶體裡改過的腳本（拿掉 15134 行；舊格式加「≤ 60 格」條件） | 先試新格式 → 因上下標判成 `nested`、不能用 → 直接逐節點 38 筆 → 翻好 |

### 為什麼當初這樣寫

- `plans/imt-lite-web-redesign.md:80`：上限 60 是為了「逐節點退路一次送得完」（3391 行註解；伺服器 `MAX_ITEMS`、`MAX_MARKS` 都是 60，`webpage.js:44`、`:76`）。
- 當時寫明是已知限制，要等真機遇到再決定。
- 那時還沒有新格式，也沒有「逐節點只送有字母的節點」的篩選。
- 這個略過沒有任何測試鎖住：`grep -rn too-many yakuru/test` 沒有結果。

### 做法（只改 `yakuru/userscript/translate.user.js`；行號是改動前的，改動後 `nodeSendIdx` 在 15126、`tooManyNodes` 在 15138、`classify` 那行 15151、`formOf` 舊格式條件 15294、`applyTranslation` 那行 15419）

#### 1. 新增 `nodeSendIdx(P)`

回傳逐節點送法實際要送的節點序號：程式碼節點、`webTextSkipReason(t.text, { minChars: 1, targetLang, langHint })` 有理由的節點都不送。

- 這和 `formOf` 逐節點分支（15284–15297 行）現在的篩選是同一份。那段改成呼叫它，結果逐字不變。

#### 2. `classify`（15134 行）

```js
if (!why && inPlace() && x.tnodes.length > WEB_MARK_MAX) why = 'too-many-nodes';
```

改成：只有在「僅譯文、超過 60 個節點、**而且**要送的節點也超過 60」時才略過。

- 用 `P.tn = x.tnodes`（15130 行已設好）算 `nodeSendIdx(P).length`。
- 抽成一個判斷 `tooManyNodes(P)`，下面第 4 步也用它。

#### 3. `formOf`（15254 行起）

- 新格式照舊先試：`inlineEligible` 自己有「單位數 ≤ 60」的上限（14623 行）。
- **舊格式加條件 `P.tn.length <= WEB_MARK_MAX`**：超過 60 格時不送舊格式，直接落到逐節點。否則伺服器會因 `marks > MAX_MARKS` 回 400，整批失敗。
- 新格式退回時（`onBatchDone` 16000–16002 行設 `P.noInline`、重新排隊），下一次 `formOf` 因為舊格式條件不成立，直接逐節點。不需要經過 `P.split`。

#### 4. 其他兩處

- **雙語切僅譯文**：`applyTranslation` 15404 行 `if (P.tn.length > WEB_MARK_MAX) { P.skip = 'too-many-nodes'; … }` 改用 `tooManyNodes(P)`。
- **切換顯示方式**：`reapplyDisplayMode` 17115 行「略過中的 too-many-nodes 段重排」不用改：仍然只有真的略過的段落才會是這個狀態。

#### 5. 不改的

- `planWebBatches`：逐節點一段 38 筆超過每批 8 筆，照既有規則自己一批（3315 行）。
- 伺服器：一次最多 60 筆，第 2 步已經保證不超過。
- `memoOf`／`resultOf`／寫入：逐節點的寫法既有，不改。

### 問題 2：引擎範圍——三種都開放

查了 Google 與 Claude 走逐節點時伺服器實際怎麼送。以 Avogadro 首段為例：逐節點 38 筆、合計約 900 字，腳本把它單獨排成一批、一次請求。

| 引擎 | 伺服器怎麼送 | 費用與耗時 |
|---|---|---|
| **PLaMo** | `translateWebpagePlamo` 對 38 筆逐筆推論。不帶上下文、不支援 frag，回空就那一筆退回；有任何一筆退回，整段 `nodesFail`、保留原文 | 本機、無費用。38 次短推論，現在顯示卡降頻時約十幾秒 |
| **Google** | `translateWebpageGoogle` → `google-translate.js` 的 `translateBatch`，每塊最多 50 筆、1800 字（`MAX_CHUNK_ITEMS`／`MAX_CHUNK_CHARS`，37–38 行），這段是 **1 次 HTTP 請求**。每筆獨立翻、沒有上下文。帶 frag 的回空一律當沒翻成（1360 行註解），但 Google 實際很少回空 | 和一般一批相同 |
| **Claude** | `runSharedJob`：這次要翻的所有筆放進**同一次** claude 呼叫的 `<input>` JSON（`buildWebpagePrompt`，582 行）。38 筆依原順序排在一起，模型看得到整段上下文；帶 frag 的另接片段規則（`prompts/webpage-frag-v1.md`：虛詞可以回空） | 1 次呼叫，輸入約 1–2 千字。帶 frag 的呼叫不用預熱池（`webpage.js` 約 852 行 `pool: fragged \|\| inlined ? undefined : warmPool`），要冷啟動一個 claude 行程，比一般批慢幾秒；每頁用量照字數算進上限 |

**結論：三種都開放。** 沒有找到哪個引擎有具體壞處：

- 三種引擎「標記不合格 → 逐節點」這條退路本來就在用，送法、驗證、寫入都是現成的。這次只是讓超過 60 個節點的段落也走同一條路。
- 沒有新的請求種類，伺服器不用改。
- 每種引擎多出來的，只是「原本略過、現在翻」的那一段的一次請求。

**寫明的代價**：

- 逐節點是每個文字節點各自翻（Claude 例外，它看得到同一請求裡的其他筆），句子會比整段翻得碎。這和現在標記不合格時的退路相同。
- Claude 會多一次冷啟動的呼叫。
- 單字母的數學符號（N、A、n、a）會各自送一筆：使用者快取裡 PLaMo 對這些都原樣回傳；Google、Claude 沒量過。

### 測試（先寫、要先失敗；實作前 4 則裡 3 則失敗，第 5 項是鎖住現況、本來就過）

在 `yakuru/test/userscript-webpage-browser.test.js` 新增 4 則（9012–9150 行），放在「0.15.65 WEB_PLAMO_UNIT_MAX…」之後。頁面 `avogadroPage` 照 `avogadro.test.js` 的寫法，用真頁面結構：texhtml、cite-bracket、nowrap 數字，共 73 個文字節點（測試裡先斷言這個數）。下面 1、2、4 合成第 1 則；3、4 合成第 2 則；5 是第 3 則；6 是第 4 則。

1. **PLaMo、僅譯文**：
   - 首段送出 1 筆請求，全是逐節點（不帶 marks、units），筆數 ≤ 60。
   - 假伺服器回「譯:」後，首段的各節點都寫上譯文。
   - 連結、`<sub>`、`<sup>` 節點身分不變。
   - 還原後 `pageSnap` 和翻譯前相同。
2. **Google、Claude**：同一頁同樣送逐節點、寫入。
3. **新格式先試**：
   - 另做一個超過 60 個節點、但新格式合格的段落（大量引用編號，沒有上下標）→ 先送 units。
   - 假伺服器退回 → 下一次直接逐節點，**沒有任何一筆帶 marks**。
4. **永不送超過 60 格的舊格式**：所有請求裡帶 `marks` 的筆，`marks` 都 ≤ 60。
5. **要送的節點超過 60**：
   - 例如 70 個都有字母的短連結 → 照舊略過、沒有請求。
   - 切到雙語會整段送、再切回僅譯文照舊略過（鎖住 17115 行）。
6. **雙語 → 僅譯文**：
   - 首段在雙語翻好（整段純文字）。
   - 切到僅譯文 → 改送逐節點，不再標 `too-many-nodes`。
7. **60 個節點以內的既有段落**：送法逐字不變。既有測試照過就算。

### 驗收（Edge，截圖逐張看）

1. 8787 換成 0.16.12＋腳本 0.15.66，網頁引擎 PLaMo、僅顯示譯文。
2. 英文維基 **Avogadro constant**：
   - 首段「In chemistry, the Avogadro constant…」變成中文。
   - 連結點得到；N<sub>A</sub>、6.022…×10<sup>23</sup> mol<sup>−1</sup> 的上下標排版沒壞；引用編號 [1][2] 還在。
   - 還原後恢復原樣。
   - 同頁第 9 段照常（逐節點）。
   - 頁首、正文、頁尾、選單都看一遍。
3. 網頁引擎切成 Google 再翻一次首段，確認也翻了。
4. **網頁引擎切回 PLaMo**（第 3 步切成了 Google，不切回來 Matcha 會走 Google、碰不到要作廢的那筆快取）。
5. 英文維基 **Matcha**「History → Japan」那段「In Japan, illustrations of "matcha jars"…」：
   - 先確認用到的是那筆舊快取：伺服器 log 有一行 `event=plamo-cache-angle`（讀到舊譯文、判成要重翻）。沒有這一行就表示沒驗到快取規則，要查原因（引擎、目標語言、快取是否已被別的版本重翻），不能算過。
   - 標點：沒有落單或多餘的〈；合法成對的〈…〉保留（例如〈抹茶壺〉）。
   - 「永祿」那個連結只包「永祿」兩字。
   - 同頁其他段（含「抹茶壺」附近）照常。

回報時分開寫「截圖看過的」和「只有程式驗的」。

---

## 版本（README「版本號碼有兩個」一節；照 8fa8cfb、3b45abd 的做法）

- **程式 0.16.11 → 0.16.12**：直接改 `yakuru/package.json` 第 3 行，不用 `npm version`。程式裡沒有其他地方寫 0.16.11。
- **腳本 0.15.65 → 0.15.66**：`translate.user.js` 第 4 行 `// @version` 與第 33 行 `const VERSION` 一起改。
- **外殼不動**：`SHELL_VERSION` 不變。

**測試裡的版本字面值**，依序順移、避免重疊。目前數量用 `grep -c` 量過：

1. 「比內建新兩版」的樣本 `'0.15.67'` → `'0.15.68'`：`userscript-browser.test.js` 19 處、`userscript-webpage-browser.test.js` 6 處。
2. 「比內建新」的樣本 `'0.15.66'` → `'0.15.67'`：`userscript-browser.test.js` 61 處、`userscript-webpage-browser.test.js` 36 處。
   - 包括 `overrideRecord`、`overrideWith`、`frameBootRecord`、`latestBody`、`SNIPPET_VERSION`、`data-imt-loader` 等。
3. 「內建版本」`'0.15.65'` → `'0.15.66'`：

   | 位置 | 內容 |
   |---|---|
   | `userscript-browser.test.js:504` | `data-imt-userscript` |
   | `userscript-google.test.js:13–14` | 測試標題「版本 0.15.65」與斷言 |
   | `userscript-image.test.js:1037、1048` | `X-Imt-Script` |
   | `userscript-live.test.js:2331` | |
   | `userscript-plamo.test.js:67` | |
   | `userscript-script-gate.test.js:32、58` | |
   | `userscript-static.test.js:87` | `h.version` |
   | `userscript-static.test.js:282–283` | 正規式寫法：`/0\.15\.66\b/` 出現 2 次；`/0\.15\.65\b/` 0 次，說明改成「上一版（0.15.65）」 |

4. **不能動**：
   - `userscript-webpage-browser.test.js` 8831、8894、8940、8962、8991、9004 行測試標題裡的「0.15.65 行內單位…」：這些是歷史標題。
   - `server.js` 的 `ENGINE_HINT_SCRIPT_VERSION = '0.15.63'`、`CLAUDE_FALLBACK_SCRIPT_VERSION = '0.15.61'`，以及它們的測試樣本（門檻值）。
5. 新加的測試標題寫「0.15.66」。要在順移**之後**才寫，免得被第 2 步改掉。
6. 順移完用 `grep -n "0\.15\.6[5-8]" yakuru/test/*.js` 逐筆核對。

---

## 不做什麼

- **PLaMo 舊格式切片從一格中間切開**（第 9 段 `⟦/33⟦` 那種）：
  - `splitForPlamo` 對舊格式文字不看標記，片會從格子中間開始，模型在片的邊界把收尾標記寫壞。
  - 這次不改。這種段落最後會逐節點翻好（使用者 log 與快取都證實）。
  - 以後要改，可照 `splitHtmlForPlamo` 的遮罩做法讓切點不落在格子裡，或修 `⟦/k⟦` 這種寫壞的標記。
- **長段落照句子切成幾小段、各自用新格式或舊格式**：
  - 翻譯品質會比逐節點好，但要動分段（`collectParas` 的片段段落）和還原，需要另寫計畫。
  - 這一版只讓它「有翻」。
- **把〈〉的配對換成「」**：原文 `"…"` 被譯成〈…〉時保留，不改寫成「」。
- **行內單位「外包一層」裡的連結字很少時照舊留英文**（todo 第三條）：另案。
- **其他引擎的〈**：Google、Claude 沒有這個現象（快取裡兩者都沒有落單〈），不動。

## 風險

| 風險 | 說明與對策 |
|---|---|
| 修正把模型寫對的東西改壞 | 整段原文有〈〉就不動；逐片只插入、不刪；刪字只在整段層、只刪整段配不上對的。已用 1433 筆真實譯文比對、只改到目標那筆。測試 4 列出必須逐字不變的輸入 |
| 跨片的合法引號被拆掉 | 逐片不刪；上下文只在配不上的〈有兩個以上時才清；整段層看得到兩片，配得上就保留。測試 2 鎖住（真機構造不出來） |
| 逐片補 `</a>` 猜錯位置 | 只在連結本來就缺 `</a>`、而且在任何標籤之前先遇到〉時作用；〉本身留著交給整段層配對。不修的話 `closeOpenLinks` 會把連結拉到下一個連結之前，一定更長 |
| 快取規則讓某筆一直沒命中 | 重翻結果一定成對，下一次就命中；重翻失敗時和 0.16.9 的規則一樣，下次再試 |
| 超過 60 個節點的段落逐節點翻，品質碎 | 已寫明；比整段英文好。之後可做句子切段（不做什麼第 2 條） |
| 逐節點一筆退回，整段保留原文 | 既有行為（`nodesFail`）；PLaMo 單字母、虛詞實測多半原樣回傳 |
| 新的 `tooManyNodes` 和 `formOf` 篩選不一致，導致超過 60 筆送出、伺服器回 400 | 兩處共用 `nodeSendIdx`；瀏覽器測試第 1、3 則鎖住（逐節點筆數 ≤ 60、沒有超過 60 格的舊格式） |
| Claude 冷啟動、多一次呼叫 | 只發生在原本略過的段落；每頁用量照算 |

## 順序

1. 建 worktree（已建：`.claude/worktrees/batch4`，分支 `yakuru-backlog-batch4`，基於 65de872）。
2. 計畫送 Codex 審（已審，2 條都採納，見「審查後修訂」）。
3. 問題 1：先寫失敗測試 → `repairAngleTags`／`dropStrayAngles`／`angleContext`＋呼叫點 → 快取規則 → 真 PLaMo 重放、快取比對。（已做）
4. 版本順移（先做，再寫問題 2 的新測試）。（已做）
5. 問題 2：先寫失敗測試 → `nodeSendIdx`／`tooManyNodes`／`formOf`／`applyTranslation`。（已做）
6. 跑整套 `npm test`。（已做：3579 則全過）
7. diff 送審。
8. Edge 驗收。

## 涉及檔案與實際行數（git diff --numstat）

| 檔案 | 改什麼 | 行數 |
|---|---|---|
| `yakuru/plamo-translate.js` | `repairAngleTags`、`strayAngles`、`dropStrayAngles`、`angleContext`、`translate()` 三處呼叫、匯出、註解 | +83／−3 |
| `yakuru/webpage.js` | `plamoStrayAngle`、`accept` 多一條、log、註解 | +15／−1 |
| `yakuru/userscript/translate.user.js` | `nodeSendIdx`、`tooManyNodes`、`classify`、`formOf` 舊格式條件與逐節點分支、`applyTranslation`、註解；`@version`／`VERSION` | +27／−12 |
| `yakuru/package.json` | 0.16.11 → 0.16.12 | ±1 |
| `yakuru/test/plamo-translate.test.js` | 問題 1 測試 6 則 | +115／−1 |
| `yakuru/test/plamo-routes.test.js` | 快取規則 1 則 | +44 |
| `yakuru/test/userscript-webpage-browser.test.js` | `avogadroPage` 等 3 個頁面＋問題 2 測試 4 則；版本順移 42 處 | +179／−42 |
| `yakuru/test/userscript-browser.test.js` | 版本順移 80 處 | ±80 |
| `yakuru/test/userscript-{google,image,live,plamo,script-gate,static}.test.js` | 內建版本 0.15.65 → 0.15.66 | ±11 |

正式程式合計 +126／−17（其中註解約 30 行）；測試 +338，版本順移 ±133。

## 審查紀錄

- **Codex plan-review 1 次、2 條全採納**：
  1. （high）逐片刪除配不上對的〈〉會拆掉跨片的合法引號、〉→ `</a>` 會吃掉跨片收尾的〉→ 改成逐片只插入、整段才刪、上下文用 `angleContext`，快取規則共用 `strayAngles`。
  2. （medium）Matcha 的 Edge 驗收前要切回 PLaMo、確認用到舊快取；標點判準改成「沒有落單或多餘的〈，合法成對的保留」。
- diff 審查：待送。
