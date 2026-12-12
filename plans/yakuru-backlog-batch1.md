# Yakuru 待辦第 1 批：暫定列過濾、Google 下拉截斷、快取列「·」（併進程式 0.16.8）

來源：`.claude/state/backlog-triage.md` 的「應該修」批 1（A8a、X1、B29-11）＋順手 A11b。
只動伺服器與設定頁，不動瀏覽器腳本（腳本版本仍是 0.15.63、外殼不變）。和「字幕開始時提示用哪個引擎」同一版出。

## 目標

1. **直播字幕的暫定列不再閃短外語**（A8a）：定稿階段本來就會丟掉「短、又不是主要語言」的段落（音樂、雜音被認成 You／Bye.／É isso），但暫定列沒套這條，會先閃一下再消失。
2. **設定頁模型下拉選到 Google 時不被截斷**（X1）：按鈕上顯示短名，完整說明留在展開的選單。
3. **快取列表標題換行時，上一行尾不留一個孤單的「·」**（B29-11）。
4. **順手**（A11b）：介面短字表加 `language: '語言'`。

## 涉及檔案

- `yakuru/live.js`
- `yakuru/settings.html`
- `yakuru/ui-words.js`
- 測試：`yakuru/test/` 裡既有的直播暫定測試檔、設定頁測試檔、ui-words 測試檔（各加案例；找不到合適的檔再開新檔）

## 步驟

### 1. 暫定列過濾（live.js）

- 新增一個**不改狀態**的判斷 `offLangInterim(s, r)`，放在 `offLang` 旁邊。回 true＝這則暫定不顯示。條件全部成立才回 true：
  - `L.dropOffLang` 開著、`r.language` 有值、`r.audioMs` 是有限數字且 `< OFFLANG_MAX_MS`；
  - 有主要語言（和 `offLang` 同一個算法：`s.longLangs` 裡同一語言 ≥ `OFFLANG_MIN_SAME`）——把「算主要語言」抽成小函式，兩邊共用；
  - `r.language !== main`、`!r.hint`、`!s.languages.includes(r.language)`；
  - 不是「再一段就算換語言」的情況：`s.offRun && s.offRun.lang === r.language && s.offRun.n + 1 >= OFFLANG_RUN` 時回 false（定稿那邊這段會被留下，暫定也照顯示）。
- **不可以**動 `s.longLangs`、`s.offRun`（暫定一句話會來很多次，改了統計會讓定稿的判斷跑掉）。
- 在 `whisper.events.on('interim', …)` 裡、`cancelInterimTranslation(s)` 之前呼叫：回 true 就 `info('event=interim-offlang lang=… main=… audioMs=…')` 後 return——不 setInterim、不送暫定翻譯、`s.interims` 不加。畫面上原本的暫定（別句或同句較早的版本）不動。
- 同一句講長了（暫定的 `audioMs ≥ OFFLANG_MAX_MS`）自然通過，照常顯示。
- 暫定事件不帶 `hint` 欄位（`whisper_worker.py` 的 `try_interim` 把目前固定的語言傳給辨識，但輸出沒帶；`live-whisper.js` 也沒轉送），所以**不能用 `!r.hint` 判斷**。改成：語言固定開著而且這個會話目前有固定語言（`L.languageLock && s.lang.locked`）時，`offLangInterim` 一律回 false（暫定是帶提示強制解碼的，定稿那邊帶 hint 的段也不丟）。語言固定預設是關的，預設行為不受影響。不改 worker、不加欄位。
- 檔頭「短的外語段」的說明補一句暫定也套同一個判斷、但不計入統計。

### 2. Google 下拉截斷（settings.html）

- `createDropdown` 的選項多一個可省略的 `short`：按鈕上（`.imt-dd-value`）顯示 `short || label`，展開的選單每列仍顯示完整 `label`。按鈕的 `title`：選中的選項有 `short` 時設成完整 `label`；沒有 `short` 時**移除** `title`（同一顆按鈕會重用，從 Google 切到別的模型不能留著 Google 的說明）。
- `setOptions` 用來判斷「選項有沒有變」的 key 要把 `short` 算進去（現在是 `JSON.stringify(arr)`，物件多一個欄位自然涵蓋——確認即可）。
- 三語各加 `model.google.short`：「Google 翻譯」／「Google Translate」／「Google 翻訳」。`opts.push({ value: 'google', label: t(tk('model.google')), short: t(tk('model.google.short')) })`（`tk` 會不會對 `.short` 這種鍵做別的處理要先看；有場景專用鍵的寫法就照既有規則）。
- 其他選項不加 `short`，顯示不變。`.imt-dd-value` 的 `max-width: 240px` 不動。
- 讀屏：按鈕 `aria-labelledby` 已指向自己，短名即可；選單列仍是完整說明。

### 3. 快取列表的「·」（settings.html）

- `e.source.pageTitle` 那一段：現在是文字節點「 · 」＋ inline-block 的 `.imt-ce-page`。標題長時 span 整個換到下一行，「·」留在上一行尾。
- 改成：文字節點只留一個空白「 」，`.imt-ce-page` 的文字開頭帶「· 」（分隔符在 span 裡，跟著標題一起換行）。span 的 `title`（滑過看完整標題）不變。
- 「已編輯」那一段是一般 inline、不會整塊換行，不動。

### 4. 介面短字表（ui-words.js）

- 英文表加 `language: '語言'`（照表內既有排序／分組放）。

## 測試方式

每條先寫測試、確認失敗，再改：

- 暫定過濾（假 Whisper worker）：
  - 先送 4 段夠長的日文定稿建立主要語言 → 送短的（<2 秒）英文暫定 → `/live/poll`（或既有測試讀暫定的方式）看不到那則暫定，紀錄有 `event=interim-offlang`；
  - 同一情境送短的日文暫定 → 看得到；
  - 送長的（≥2 秒）英文暫定 → 看得到；
  - 短英文暫定被擋之後，`s.longLangs`／`offRun` 沒變：接著送一段短英文**定稿**，行為和沒有那則暫定時一樣（照舊被丟、`drop-offlang` 計數從 1 起算）；
  - 已連續丟了 `OFFLANG_RUN-1` 段同一外語的定稿之後，那個語言的短暫定 → 看得到；
  - 頻道語言清單含英文時，短英文暫定 → 看得到；
  - 還沒有主要語言時 → 看得到。
- 下拉：`test/settings-i18n.test.js` 既有的 `ddHarness`（抽函式＋假 DOM，沒有 jsdom）——有 Google 選項的場景選 google 後，按鈕文字是短名、選單列文字是完整說明、按鈕 title 是完整說明；三語都驗；其他選項按鈕文字不變；從 google 切到別的選項後按鈕沒有 title。
  - 暫定過濾另加：語言固定開著且已固定語言時，短外語暫定 → 看得到。
- 快取列：有 `pageTitle` 的列，`.imt-ce-meta` 的直屬文字節點不再有單獨的「 · 」接在 `.imt-ce-page` 前面，`.imt-ce-page` 的文字以「· 」開頭；沒有 `pageTitle` 的列不變。
- 介面字表：`lookupUiWord('LANGUAGE', …)`（照既有測試的呼叫方式）回「語言」。
- 全套 `npm test`；計時類偶發失敗單獨重跑確認。
- 畫面（主對話在 Edge 截圖）：測試伺服器的設定頁——模型分頁選 Google（繁中／英／日、寬與窄視窗）、快取分頁長標題的列。

## 不做什麼

- 不動瀏覽器腳本、不升腳本版本、不動外殼。
- 不處理同語言的幻聽（ご視聴ありがとうございました 這類）：主要語言相同，這條規則分不出來。
- 不改定稿的短外語段判斷與它的常數。
- 不改 `.imt-dd-value` 的寬度、不替其他選項做短名（窄視窗「跟著…」被截是另一條，這次不做）。
- 不做設定備份自動刪除（會刪使用者的檔，另外問）。
- 不 commit、不 push（主對話驗收後處理）。

## 審查紀錄

- Codex plan-review（needs-attention，3 條全採納）：暫定事件沒帶 hint → 改成語言固定中不過濾；切離 Google 要移除 title；設定頁測試是假 DOM 的 ddHarness，不是 jsdom。
