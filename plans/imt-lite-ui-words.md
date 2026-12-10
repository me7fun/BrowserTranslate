# imt-lite Google 翻譯引擎「常見介面短字對照表」實作計畫

> Antigravity CLI 規劃草案（codex-dispatch plan-architect）。conversation：be8a88e2-f852-4f83-8839-3314995380a9；產出：2026-12-10T09:25:44.540Z；耗時 247s。
> 草案僅供 Claude 審閱修訂，並需經 Codex plan-review 後才作為實作依據。
> Claude 修訂（2026-12-10）：草案由 Antigravity 產出；Claude 加了下面「定案」一節，並直接改了表裡的四處（上一個／下一個的譯法、專有名稱回原文、補 `read`、`talk` 的說明）。和草案其他地方衝突時以「定案」為準。

## 定案（Claude 裁決）

1. **依據**：使用者決定（A105 選 a）＝伺服器內建常見介面字對照表，Google 引擎、目標繁體中文、整段剛好是表裡的字才用表；腳本不動。量測：46 個短字各送主端點與免費端點，40 個結果相同，介面字沒有因為換端點而改善。快取裡實際看到這些短字都是純文字、`kind` 為 `nav`／`button`／`label`。
2. **「上一個／下一個」用通用說法**：`previous`、`prev`、`前へ`→「上一個」，`next`、`次へ`→「下一個」。分頁、輪播、表單精靈都說得通；不用「上一頁／下一頁」（表單裡的 Next 是下一步，不是下一頁）。
3. **專有名稱回傳原文本身**：命中專有名稱時回傳「送來的原文（只做頭尾空白與連續空白的正規化）」，不改大小寫——頁面上寫 `YOUTUBE` 就維持 `YOUTUBE`。`LINE` 仍只認全大寫。
4. **`talk`→討論、`live`→直播 收進表裡**：兩個都是使用者實際看到翻錯的字（演講、居住）；在演講活動網站、音樂網站上可能不完全貼切，列為已知取捨。真機看到誤用就從表裡拿掉。
5. **表在讀快取之前套用**：這樣已經存進快取的錯譯也會被蓋過。代價：設定頁快取編輯器裡手改過、又剛好命中表的那一筆 Google 譯文不會生效（和 `movedOnly` 的例外同類）；在 `validateEditedText` 旁的註解與 `plans/imt-lite-cache-edit.md` 補一句。
6. **不加設定開關、不讓使用者編輯表**。表要調整就改 `ui-words.js`。
7. **驗收**：除了草案列的三類頁面，另外確認一頁英文文章的標題剛好是表裡的字（例如維基條目「Light」的大標）不會被換成「淺色」（`heading` 不套）。回報分開寫「截圖看過的」與「只有程式驗的」。

> 需求：為 imt-lite 伺服器的 Google 翻譯引擎加「常見介面短字對照表」。請只出計畫（目標、涉及檔案、步驟、測試方式、不做什麼），不要改程式。 背景： - imt-lite/webpage.js 的 translateWebpageGoogle 處理腳本送來的網頁段落（POST /translate/webpage）。每項可帶 kind（ITEM_KINDS＝nav、button、label…

## 目標

1. **在伺服器端 Google 網頁翻譯路徑內建約 100 個常見英／日文介面短字對照表（繁體中文台灣用語）**：新增 `imt-lite/ui-words.js`，匯出查表函式 `lookupUiWord(text, kind, targetLang)` 與對照表常數，直接修掉 Google 無上下文直譯短介面字（如 `Auto`→汽車、`Light`→光、`Save`→節省、`カート`→大車、`LINE`→線）的問題。
2. **嚴格限定套用範圍與前置位置**：僅在 `imt-lite/webpage.js` 的 `translateWebpageGoogle`（引擎為 `google`）套用，且必須同時滿足 `targetLang === 'zh-TW'`、`kind` 為 `nav`／`button`／`label`、段落為純文字（無 `units`、`marks`、`frag`）、正規化後整段完全命中表內鍵。查表放在讀快取之前，命中者直接回傳對照表譯文，不讀快取、不寫快取、不呼叫 Google（可立即覆蓋磁碟快取中既有的錯譯）。
3. **摘要 log 可觀測且相容既有格式**：於 `translateWebpageGoogle` 的摘要 log 行新增 `ui=N`（`0` 不印），置於既有計數之後、`durationMs=` 與行尾 `ep=`／`epFallback=` 之前，未命中時 log 與改前逐字相同。
4. **零回歸**：Claude、PLaMo 路徑與 Google 其他路徑（帶 `units`／`marks`／`frag`、`heading` 與無 `kind`、簡轉繁、切片重送、`movedOnly` 保護）行為完全不變；不動瀏覽器腳本、不升版號。

## 涉及檔案

### 新增

- `imt-lite/ui-words.js`：內建英／日文與專有名稱對照表（共 100 筆）、正規化函式 `normalizeUiWord`、允許的類別集合 `UI_WORD_KINDS`（`nav`、`button`、`label`）與查表函式 `lookupUiWord(text, kind, targetLang)`。
- `imt-lite/test/ui-words.test.js`：`ui-words.js` 獨立單元測試（符合 `imt-lite/package.json` L6 的 `node --test test/*.test.js` 自動探索規則）。

### 修改

- `imt-lite/webpage.js`
  - L25–26 附近：匯入 `lookupUiWord`（`require('./ui-words')`）。
  - L1267：更新 `translateWebpageGoogle` 檔頭關於 `kind` 的註解。
  - L1315–1349（`translateWebpageGoogle`）：在讀快取前先對符合條件的純文字項目查表，拆出未命中對照表的 `cacheTexts` 再查快取，修正 `hits` 計算並累計 `ui`。
  - L1526、L1532（`translateWebpageGoogle` 兩條摘要 log 行）：新增條件欄位 `${ui ? ` ui=${ui}` : ''}`。
- `imt-lite/test/webpage-google.test.js`：補齊 Google 路徑整合測試與 Claude／PLaMo 不受影響的回歸測試。

### 經確認不需修改

- `imt-lite/webpage.js` 的 `validateWebpageRequest`（L377–439，已驗證 `ITEM_KINDS`、`units`、`marks`、`frag`、`targetLang`）、`paragraphKey`（L453–456）、`dedupeItems`（L652–663）、`assembleItems`（L667–674）、`routeWebpage`（L949–959）、`translateWebpagePlamo`（L1143–1251）、`googleEpFields`（L1298–1304）。
- `imt-lite/server.js`（L503、L799 僅透傳 `out.cached` 給 `X-Cache`）、`imt-lite/google-translate.js`、`imt-lite/google-html.js`、`imt-lite/userscript/translate.user.js`。

## 步驟

### 步驟 1：設計檢核（對原方案指出的潛在問題與修訂）

在動手前先定案以下五點細節：

1. **`LINE` 不分大小寫會誤殺一般介面字 `Line`／`line`**：圖表按鈕（`Line`／`Bar`）、地址表單欄位（`Line`）、編輯器行數標籤（`Line`）常出現小寫或首字大寫；通訊軟體名稱幾乎一律為全大寫 `LINE`（或全形 `ＬＩＮＥ`）。建議將 `ui-words.js` 分成「**區分大小寫表**（僅放 `LINE`，NFKC＋空白正規化後須完全等於 `LINE`）」與「**一般表**（再轉小寫比對）」，先查前者再查後者。
2. **避免 `hits` 把對照表命中算成快取命中**：`imt-lite/webpage.js` L1348 原本為 `hits = texts.length - misses`。改為先分出 `cacheTexts`（未命中對照表的去重段），僅對 `cacheTexts` 呼 `readCachedText`，並改算 `hits = cacheTexts.length - misses`，確保 `ui + hits + misses === texts.length`（三者均為去重後段數，與 `fallback`、`moved` 等既有計數口徑一致）。
3. **全命中對照表時的 `cached` 語意**：`imt-lite/webpage.js` L1525 維持 `const cached = misses === 0`。當整批皆由對照表（或對照表＋快取）解決、完全不打 Google 時，`out.cached` 為 `true`（HTTP `X-Cache: HIT`、摘要行不印 `ep=`），符合 `webpage.js` L904「未呼叫遠端翻譯」的既有定義。
4. **NFKC 正規化邊界**：以 `text.normalize('NFKC').trim().replace(/\s+/g, ' ')` 統一全形／半形英數、全形空白（`\u3000`）與半形片假名（如 `ﾎｰﾑ`→`ホーム`、`ｶｰﾄ`→`カート`），再於查一般表時 `.toLowerCase()`。已確認表內無會與 Unicode 相容字元相撞的極短鍵（如 `no`↔`№`、`tm`↔`™`、`i`↔`Ⅰ`）。
5. **摘要 log 失敗行同步記 `ui=`**：不只成功行（L1526），若同一批已有部分段命中對照表而其餘段送 Google 失敗，失敗行（L1532）亦在 `hits=${hits}` 後附 `${ui ? ` ui=${ui}` : ''}`（於 `durationMs=` 與 `ep=` 之前），方便對帳。

### 步驟 2：建立 `imt-lite/ui-words.js` 與 100 筆對照表

1. 模組匯出：
   - `UI_WORD_KINDS = Object.freeze(['nav', 'button', 'label'])`
   - `UI_NAMES_EXACT`（區分大小寫的專有名稱集合，內含 `LINE`）、`UI_NAMES`（不分大小寫的專有名稱集合，鍵為小寫）
   - `UI_WORDS`（不分大小寫的凍結 `Object.create(null)` 表，由英文／日文段落合併，使用無原型物件避免 `toString`／`constructor` 誤命中）
   - `normalizeUiWord(text, { lower = true } = {})`：非字串回 `''`；執行 `.normalize('NFKC').trim().replace(/\s+/g, ' ')`，`lower` 為真時再 `.toLowerCase()`。
   - `lookupUiWord(text, kind, targetLang)`：條件不符回 `null`：

```js
// 專有名稱：回傳送來的原文（只去頭尾空白、壓連續空白），不改大小寫、不改全形半形
const keepText = (text) => text.trim().replace(/\s+/g, ' ');
function lookupUiWord(text, kind, targetLang) {
  if (targetLang !== 'zh-TW' || !UI_KIND_SET.has(kind) || typeof text !== 'string') return null;
  const exact = normalizeUiWord(text, { lower: false });   // NFKC＋空白正規化，只當比對鍵
  if (!exact) return null;
  if (UI_NAMES_EXACT.has(exact)) return keepText(text);     // LINE：只認全大寫（全形 ＬＩＮＥ 的 NFKC 也是 LINE）
  const key = exact.toLowerCase();
  if (UI_NAMES.has(key)) return keepText(text);             // youtube、discord、github、instagram、tiktok
  return key in UI_WORDS ? UI_WORDS[key] : null;
}
```

2. **完整對照表（共 101 筆：英文介面字 62 筆＋專有名稱 6 筆＋日文介面字 33 筆）**

#### 英文介面字（62 筆，不分大小寫）

| 類別 | 原文鍵 → 繁體中文（台灣用語） |
|---|---|
| 導覽與分頁（15） | `read`→閱讀、`home`→首頁、`menu`→選單、`contact us`→聯絡我們、`help`→說明、`faq`→常見問題、`docs`→文件、`documentation`→文件、`contents`→目錄、`more`→更多、`previous`→上一個、`prev`→上一個、`next`→下一個、`back`→返回、`back to top`→回到頂端 |
| 外觀、主題與尺寸（12） | `appearance`→外觀、`theme`→主題、`auto`→自動、`automatic`→自動、`light`→淺色、`dark`→深色、`light mode`→淺色模式、`dark mode`→深色模式、`small`→小、`large`→大、`standard`→標準、`wide`→寬 |
| 操作與顯示控制（18） | `default`→預設、`show`→顯示、`hide`→隱藏、`show more`→顯示更多、`show less`→顯示較少、`expand`→展開、`collapse`→收合、`save`→儲存、`close`→關閉、`reset`→重設、`refresh`→重新整理、`search`→搜尋、`filter`→篩選、`sort`→排序、`copy`→複製、`print`→列印、`submit`→送出、`load more`→載入更多 |
| 互動、帳號與購物（17） | `talk`→討論、`live`→直播、`follow`→追蹤、`following`→追蹤中、`settings`→設定、`preferences`→偏好設定、`profile`→個人檔案、`sign in`→登入、`log in`→登入、`login`→登入、`sign out`→登出、`log out`→登出、`logout`→登出、`sign up`→註冊、`cart`→購物車、`add to cart`→加入購物車、`checkout`→結帳 |

#### 專有名稱（6 筆，回傳送來的原文，不改大小寫）

| 比對方式 | 原文鍵 → 值 |
|---|---|
| 區分大小寫（1） | `LINE`→`LINE`（僅全大寫／全形大寫命中，避免誤殺 `Line`／`line`） |
| 不分大小寫（5） | `youtube`、`discord`、`github`、`instagram`、`tiktok`（比對不分大小寫；回傳送來的原文） |

#### 日文介面字（33 筆，NFKC 正規化後比對）

| 類別 | 原文鍵 → 繁體中文（台灣用語） |
|---|---|
| 導覽與分頁（13） | `ホーム`→首頁、`トップページ`→首頁、`トップへ戻る`→回到頂端、`メニュー`→選單、`ヘルプ`→說明、`よくある質問`→常見問題、`お問い合わせ`→聯絡我們、`目次`→目錄、`前へ`→上一個、`次へ`→下一個、`戻る`→返回、`もっと見る`→查看更多、`すべて見る`→查看全部 |
| 購物與電商（8） | `カート`→購物車、`カートに入れる`→加入購物車、`カートを見る`→查看購物車、`レジに進む`→前往結帳、`お気に入り`→我的最愛、`マイページ`→我的頁面、`注文履歴`→訂單紀錄、`数量`→數量 |
| 帳號與操作（12） | `ログイン`→登入、`ログアウト`→登出、`新規登録`→註冊、`設定`→設定、`検索`→搜尋、`絞り込み`→篩選、`並び替え`→排序、`保存`→儲存、`共有`→分享、`フォロー`→追蹤、`フォロー中`→追蹤中、`閉じる`→關閉 |

3. **考慮過但不收的字與原因**

| 詞彙 | 不收原因 |
|---|---|
| `apply` | 設定／篩選按鈕是「套用」，求職／表單按鈕是「申請／應徵」，介面上一詞多義 |
| `medium` | 尺寸選項是「中」，社群導覽列是部落格平台「Medium」，跨站撞名 |
| `post` | 可能是動詞「發佈」、名詞「貼文／文章」或「郵政」 |
| `watch` | 影音／GitHub 是「觀看／關注」，電商分類導覽是「手錶」 |
| `order`／`orders` | 電商是「訂單」，工具介面是「排序／順序」 |
| `view` | 可能是動詞「檢視」或名詞「瀏覽次數／檢視模式」 |
| `top`／`トップ` | 可能是「頂端／首頁」、排行榜「熱門」或排版「上方」（改收明確的 `back to top`、`トップページ`、`トップへ戻る`） |
| `contact` | 導覽列是「聯絡我們」，表單 label 是「聯絡人／聯絡方式」（改收 `contact us`） |
| `terms` | 頁尾是「條款」，詞彙表／文件介面是「術語」 |
| `account` | 一般網站是「帳號」，銀行／帳務頁面是「帳戶」 |
| `open` | 按鈕是「開啟」，Issue／商店狀態標籤是「開放中／營業中」 |
| `new` | 按鈕是「新增」，徽章標籤是「最新／新品」 |
| `store` | 導覽列是「商店」，技術／工具介面是「儲存」 |
| `history` | 瀏覽器／維基是「歷史紀錄」，百科分類導覽是「歷史（學科）」 |
| `clear` | 按鈕是「清除」，天氣／篩選標籤可能是「晴朗／透明」 |
| `file`／`play`／`run`／`free` | 在不同類型網站介面上皆有兩種以上常見字義（後續：`run` 改成只在 `button` 收「執行」，見 `plans/imt-lite-short-words.md`） |
| `X`／`Threads` | `X` 與關閉按鈕符號重疊；`Threads` 在論壇／開發文件是「討論串／執行緒」 |
| `Line`／`line` | 在圖表、地址表單、行號標籤是「折線／行」，僅全大寫 `LINE` 才屬通訊軟體 |
| `ライブ` | 日文同時高度常用於「直播」與「現場演唱會（Live）」，易在音樂／售票頁誤翻 |
| `java`／`python`／`c++` 等 | 屬程式語言內容標籤，不是介面字（依既定決議不收） |

### 步驟 3：在 `imt-lite/webpage.js` 接入對照表與 `ui=N` 摘要欄位

1. 於 L26 之後匯入：`const { lookupUiWord } = require('./ui-words');`。
2. 在 `translateWebpageGoogle`（L1306–1543）：
   - 於 L1333 附近新增計數 `let ui = 0;`。
   - 調整 L1315 與 L1338–1348：先針對去重後的 `texts` 逐一檢查純文字條件與對照表，未命中者才進入 `cacheTexts`、建立 `keys` 並呼 `readCachedText`：

```js
const cacheTexts = [];
for (const u of texts) {
  const e = entries.get(u);
  const fixed = !e.units && !e.marks && e.frag !== true
    ? lookupUiWord(e.text, e.kind, req.targetLang) : null;
  if (fixed !== null) { translations.set(u, fixed); ui += 1; }
  else cacheTexts.push(u);
}
const reads = await Promise.all(cacheTexts.map((u) => readCachedText(cache, keys.get(u), log, entries.get(u), entries.get(u).asIs)));
```

   - `reads.forEach` 對應 `cacheTexts[i]`；`missTexts = cacheTexts.filter((u) => !translations.has(u))`；`misses = missTexts.length`；`hits = cacheTexts.length - misses`（`keys` 僅需為 `cacheTexts` 建立或沿用 L1315，僅建給 `cacheTexts` 可避免無謂雜湊）。
   - L1526 成功摘要行：在 `${moved ? ` moved=${moved}` : ''}` 與 ` durationMs=${durationMs}` 之間加上 `${ui ? ` ui=${ui}` : ''}`（`ep=`／`epFallback=` 維持在 `cached=${cached}` 之後的行尾）。
   - L1532 失敗摘要行：在 `hits=${hits}` 與 ` durationMs=` 之間加上 `${ui ? ` ui=${ui}` : ''}`（`ep=`／`epFallback=` 維持在 `result=${pub.code}` 之後的行尾）。
   - L1267 註解更新說明 `zh-TW` 純文字且 `kind` 為 `nav`/`button`/`label` 會先查 `ui-words.js`。

### 步驟 4：補齊單元測試與整合測試

1. 新增 `imt-lite/test/ui-words.test.js`。
2. 在 `imt-lite/test/webpage-google.test.js` 尾端（L678 之後）比照既有 `makeDeps`／`infoLine` 寫法新增整合與回歸測試。

## 測試方式

### 自動測試

於 `imt-lite/` 目錄執行 `npm test`（`node --test test/*.test.js`），全數離線以替身執行、不連網：

1. **`imt-lite/test/ui-words.test.js`（單元測試）**
   - **基本查詢與雙語覆蓋**：英文（`Auto`、`Light`、`Dark`、`Standard`、`Home`、`LIVE`、`Save`、`Talk`、`Appearance`、`Previous`、`More`、`Small`、`Large`、`Wide`）、專有名稱（`LINE`、`YouTube`、`Discord`）、日文（`ホーム`、`カート`、`ログイン`、`絞り込み`）。
   - **正規化**：前後空白／tab／換行、多空白壓成單一空白（`Sign   in`、`Add\t to  cart`）、英文大小寫（`AUTO`、`auto`、`AuTo`、`Live`）、全形英數與空白（`Ａｕｔｏ`、`Ｈｏｍｅ`、`Ｓｉｇｎ　ｉｎ`、`ＬＩＮＥ`）、半形片假名（`ﾎｰﾑ`→首頁、`ｶｰﾄ`→購物車）。
   - **專有名稱回原文**：`LINE`→`LINE`、`' LINE '`→`LINE`、`ＬＩＮＥ`→`ＬＩＮＥ`（全形原樣）；`Line`、`line`、`Ｌｉｎｅ` 回 `null`。`YouTube`→`YouTube`、`YOUTUBE`→`YOUTUBE`、`youtube`→`youtube`、`'  GitHub '`→`GitHub`。
   - **`kind` 條件**：`nav`、`button`、`label` 命中；`heading`、`undefined`、`null`、`''`、未知字串皆回 `null`。
   - **語言條件**：`zh-TW` 命中；`zh-CN`、`en`、`ja`、`ko`、`undefined` 皆回 `null`。
   - **未命中與邊界**：不在表裡的字、多詞含表內字（`Auto save`、`Home page`）、帶標點（`Save:`、`More...`）、空白字串、原型屬性名（`toString`、`constructor`、`valueOf`）、非字串輸入皆回 `null`。
   - **表結構健檢**：確認 `UI_WORDS` 所有鍵皆已正規化（`normalizeUiWord(k) === k`）、所有值為非空字串、且總筆數在預期範圍內。

2. **`imt-lite/test/webpage-google.test.js`（整合與回歸測試）**
   - **全命中對照表**：不呼叫 `deps.google.translateBatch`、不呼叫 `cache.get`、不呼叫 `cache.set`、`out.cached === true`、摘要行含 `hits=0 misses=0 fallback=0 ui=N durationMs=... result=ok cached=true` 且無 `ep=`。
   - **蓋過快取舊錯譯**：預先於 `store` 寫入 `paragraphKey({ model: 'google', targetLang: 'zh-TW', text: 'Auto', kind: 'label' })` → `'汽車'`，送出後仍回 `'自動'`、不呼叫 `cache.get`（可加計數 spy 驗證）與 Google、不改寫快取。
   - **混合批次與批內去重**：同一批含重複的對照表項目（同 `kind` 只計 `ui=1`）、快取命中項、未命中送 Google 項 → 驗證 `ui=1`、`hits=1`、`misses=1`、`ep=pa` 仍在行尾，且 Google 只收到未命中項；另測失敗路徑下摘要行同時出現 `ui=1` 與行尾 `ep=`。
   - **不套用條件回歸**：同文字 `kind: 'heading'`、無 `kind`、帶 `units`（如 `⟦1⟧Home⟦/1⟧`）、帶 `marks`、帶 `frag: true`、以及 `targetLang: 'en'`／`'zh-CN'` 皆照常讀寫快取並送 Google，且摘要行不出現 `ui=`。
   - **不影響其他引擎**：比照 L667–678 寫法，分別在 `models.webpage: 'haiku'` 與 `'plamo'` 送 `{ text: 'Auto', kind: 'label' }`（快取放錯譯或替身回自訂字串），確認完全不套對照表。

### 真機驗收（使用者 Edge 截圖）

在重啟後的本機伺服器（引擎設為 Google、目標語言 `zh-TW`）實際開啟以下頁面並截圖檢視介面與伺服器終端機摘要 log（確認出現 `ui=`）：

1. **英文維基百科（任一條目）右側外觀面板**：`Appearance`→外觀、`Small`／`Standard`／`Large`→小／標準／大、`Standard`／`Wide`→標準／寬、`Light`／`Dark`／`Automatic`→淺色／深色／自動，以及上方分頁 `Talk`→討論。
2. **Python 官方文件（docs.python.org）主題下拉選單**：`Auto`→自動、`Light`→淺色、`Dark`→深色（不再出現「汽車」「光」「黑暗的」）。
3. **日文電商商店頁**：導覽與按鈕的 `ホーム`→首頁、`カート`→購物車（不再出現「家」「大車」），並確認 `ログイン`、`お気に入り` 等常見選單顯示自然。

## 不做什麼

- 不改動瀏覽器腳本 `imt-lite/userscript/translate.user.js`，不升級版號，不需使用者重裝腳本。
- 不改動 Claude（`routeWebpage`／`runSharedJob`）與 PLaMo（`translateWebpagePlamo`）網頁翻譯路徑，也不改動字幕、反白、輸入框、寫作、圖片、直播功能。
- 不改動 Google 引擎的標記轉換（`google-html.js`）、端點切換／退回（`google-translate.js`）、簡轉繁（`toHant`）、切片重送與 `movedOnly` 保護邏輯。
- 不開放設定頁 UI 讓使用者編輯介面短字對照表，也不清空或批次改寫既有磁碟快取檔。
- 不收程式語言名稱（`java`、`python`、`c++` 等）、不收一詞多義的短字、不做部分字串替換或正規式模糊比對。

## 風險與未知

1. **腳本實際對目標網頁元素標註的 `kind`（未驗證）**：本次不改動 `imt-lite/userscript/translate.user.js`，實機上 Python 文件主題下拉 `<option>`（`Auto`／`Light`／`Dark`）、維基外觀面板單選標籤或日文商店頁元件是否皆被腳本歸類為 `nav`／`button`／`label`（而非 `heading` 或未帶 `kind`），須在真機驗收時對照摘要 log 的 `ui=` 計數確認；若有未帶 `kind` 的元件則依現行規格不會命中。
2. **設定頁快取編輯器被對照表覆蓋**：因對照表於讀快取之前套用，若使用者曾於設定頁快取編輯器手動修改某筆命中對照表條件的 Google 快取項目，前端仍會收到對照表譯文而非手改譯文（與既有的 `movedOnly` 行為一致）。
3. **少數收錄字的邊緣語境誤差**：`light`（淺色 vs 輕量版）、`talk`（討論 vs 演講）、`back`（返回 vs 背面）、`close`（關閉 vs 接近）在極少數非典型網站的 `nav`／`button`／`label` 上仍可能與字面語境微有落差；若真機觀察到特定字誤殺，直接自 `imt-lite/ui-words.js` 移出即可，無快取污染問題。
4. **其他測試檔是否意外送出命中對照表的 Google 請求（未驗證）**：已確認 `imt-lite/test/webpage-google.test.js` 與 `imt-lite/test/webpage-google-pieces.test.js` 中僅帶 `units` 的測試項目使用 `kind: 'label'`，不受影響；其餘 `imt-lite/test/*.test.js` 未逐檔檢視，實作時執行完整 `npm test` 即可立即驗證。

## 計畫審查紀錄
- 2026-12-10：Codex plan-review，needs-attention，1 條 medium：專有名稱的查表範例與測試還照舊寫法（回固定表值、`ＬＩＮＥ` 回半形），和定案第 3 點矛盾。已把範例與測試條目改成「比對用正規化後的鍵、回傳送來的原文」，並補上 `YOUTUBE`、`ＬＩＮＥ`、帶空白輸入的預期輸出。其餘（整合位置、去重、快取計數、套用條件）Codex 確認與現有程式相符。
- 2026-12-10：實作完成（`imt-lite/ui-words.js` 新增、`webpage.js` 接入、`test/ui-words.test.js` 與 `webpage-google.test.js` 補測試；`npm test` 2348 全過）。尚未真機驗收、尚未審 diff。
