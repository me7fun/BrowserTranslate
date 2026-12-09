# imt-lite 懸浮球面板顯示目前的網頁翻譯模型

計畫由 Claude 撰寫。使用者在報告 A12 選了 **b：面板可以直接切換**（2026-12-09）。下面「定案設計」為準，a／b 兩節留作背景。

## 目標

懸浮球面板一眼看出網頁翻譯正在用哪個引擎（Opus／Sonnet／Haiku／PLaMo 3（本機）／Google 翻譯），不必開設定頁。

## 現況

- 面板（translate.user.js `openPanel`，約 12774 行）：目標語言、翻譯方式、翻譯範圍、主按鈕、這個網站總是翻譯、（直播字幕）、開啟設定。
- 腳本的設定視圖 `webSettingsView` 沒有 models；GET /api/settings 有 `settings.models.webpage` 與 `meta`（allowedModels、plamoTasks、googleTasks）。
- 面板寫設定只走窄權限的 PATCH /api/settings/quick（QUICK_KEYS 四個鍵）。

## 方案

### a：只顯示（建議先做）

- 面板在目標語言下面多一行「翻譯模型：Haiku」（灰字），點它＝開設定頁的模型分頁（`/settings#models`）。
- 腳本：`webSettingsView` 多讀 `models.webpage`（只認 opus／sonnet／haiku／plamo／google，其他 → 不顯示這一行）；設定快照 `settingsCacheFrom` 多存這個值（舊快照沒有 → 先不顯示，讀到伺服器設定後補上）。
- 三語字串：`webPanelModel`（翻譯模型／Model／翻訳モデル）與五個模型名稱（沿用設定頁的叫法）。
- 伺服器：不改。
- 腳本版本：1 號（向對方要 0.15.28 起的下一號）。

### b：面板可以直接切換

- a 的那一行改成下拉選單，選了就寫 `models.webpage`。
- 伺服器：QUICK_KEYS 多 `webpageModel`；值照 validateSettings 的模型白名單；寫入後 plamoHost.sync（選了 PLaMo 要載入）。
- 腳本：要讀 meta.allowedModels／plamoTasks／googleTasks 決定列哪些；PLaMo 沒裝時不列；切換後下一批起生效（進行中的照舊）。
- 風險：窄權限端點變寬（網頁裡的腳本可改模型；仍要通行碼）；切到 Opus 用量變大、切到 PLaMo 會載入模型吃顯示卡記憶體——面板上一點就生效，容易誤點。
- 工作量約 a 的三倍（伺服器＋腳本＋測試＋安全測試）。

## 測試方式

- 腳本單元測試：webSettingsView／快照讀寫模型值；面板有／沒有這一行；點了開的網址。
- （b）server quick API：新鍵寫入、不合法值 400、PLaMo 同步。
- 真機（必做）：Edge 點懸浮球，截圖看面板（中／英／日介面各一張），切設定頁模型後重開面板看到新值。

## 不做什麼

- 不顯示反白、輸入框、影片字幕的模型（面板是網頁翻譯的）。
- 不顯示 PLaMo 載入狀態（之後要再加）。

## 定案設計（A12＝b）

### 伺服器
- `GET /api/settings` 的 meta 多 `webpageModels`：網頁翻譯可選的值，依序＝`ALLOWED_MODELS`（opus、sonnet、haiku）＋PLaMo 執行檔與所選大小的模型都在時 `plamo`＋`google`。PLaMo 判斷沿用 `/api/status` 的 `plamoFiles(cfg)`（serverFound && modelFound）。
- `PATCH /api/settings/quick` 多一個鍵 `webpageModel`：`validateQuickBody(body, { webpageModels })`，清單在 `requireToken` **之後**用 `store.get()`＋同步的 `plamoFiles` 算（授權檢查仍在任何 await／檔案檢查之前）；值必須是字串、而且在清單裡（PLaMo 缺檔時不能從面板選；最終仍經 validateSettings）→ patch `{ models: { webpage } }`。可和其他快速鍵同一筆送。
- quick 寫入成功、而且 `models.webpage` 真的變了，才呼叫 `plamoHost.sync('settings')`（只改語言等不碰本機模型的崩潰計數）。
- quick 回應照舊只回 settings（不含通行碼、金鑰只有 apiKeySet）。

### 腳本（版本號向對方要，0.15.28 起）
- `webSettingsView` 多 `webpageModel`（只認 opus／sonnet／haiku／plamo／google，其他 → null）；設定快照多存這個值（舊快照沒有 → null）。
- 讀 GET /api/settings 時另存 meta 的三種狀態：還沒讀／讀到但沒有 `webpageModels`（舊伺服器）／清單（只留五個已知值、去重）。不進快照。
- **每次打開面板都在背景重讀 GET /api/settings**（拿到最新的模型與 PLaMo 可用與否；別的分頁改過也看得到）。
- 面板：目標語言下面多「翻譯模型」下拉。選項＝清單；還沒讀到時只列目前的值、下拉不能用；舊伺服器 → 只顯示目前的值（不能切換、不重複讀），灰字「伺服器要更新（重開）才能在這裡切換」。目前的值不在清單（例如 PLaMo 檔案被刪）→ 照樣列出、標「（找不到）」。
- 選了 → `saveQuick('webpageModel', v)`：送出前檢查 v 在清單裡（同 targetLang 的做法）；寫入中下拉不能用（同一套 saving）。
- **換了模型＝整頁用新模型重翻**：`adoptSettings` 看到 `webpageModel` 和之前不同（任何來源：面板、設定頁、別的分頁）→ 清掉這一頁記住的譯文（memo 的鍵不含模型，不清會把舊模型的譯文拿回來）；翻譯中或已停下（含 Google／PLaMo 錯誤停下）→ `restartForSettings()`（同時清掉 halted、讓行內重排重新試）；沒在翻 → 只換設定。
- 不需要「之後翻的段落才換」那行說明（改成整頁重翻後拿掉）。
- 三語字串：webPanelModel（翻譯模型／Model／翻訳モデル）、五個模型名稱（Opus／Sonnet／Haiku／PLaMo 3（本機）／Google 翻譯，英日照設定頁）、找不到、切換後提示。

### 測試
- 伺服器：GET meta.webpageModels（有／沒有 PLaMo 檔）；quick 寫 webpageModel 成功、寫檔、回應不含通行碼；不在清單的值 400 不落盤；PLaMo 缺檔時選 plamo 400；寫入後 plamoHost.sync 被呼叫（選 plamo 會開始載入）。
- 腳本：webSettingsView／快照；meta 三種狀態（含舊伺服器只顯示、不重讀）；每次開面板都重讀；面板下拉選項與目前值；選了送 PATCH、不在清單的值不送；換模型 → memo 清掉、翻譯中的頁面重翻且真的送出請求（不從 memo 拿）、停下的頁面也重翻、inlineOff 重設；沒換模型的設定變更不清 memo。
- 伺服器另加：沒通行碼帶 webpageModel → 401、沒有檔案檢查、不落盤；只改 targetLang 不呼叫 plamoHost.sync。
- 真機：先記下使用者原本的 models.webpage。在公開的維基頁點懸浮球，截圖看面板（中文介面）；從 Google 切到 Haiku → 頁面整頁重翻、log 出現 model=haiku；切回原值。中斷也要改回原值。

### 不做
- 不改反白、輸入框、影片字幕的模型；不顯示 PLaMo 載入進度（之後再加）。（原本的「切換時不自動重翻」已由上面「換了模型＝整頁用新模型重翻」取代。）

## 審查紀錄

- 2026-12-09 Claude 自審（Codex 額度用完）1 輪：9 條。採納——memo 不分模型（改成換模型清 memo＋整頁重翻，連帶處理停下的頁面與 inlineOff）、舊伺服器三種狀態、每次開面板重讀、只在模型真的變了才 sync PLaMo、validateQuickBody 的清單在授權後算、送出前檢查清單、真機記原值並還原。
- 2026-12-10 Codex 審 diff 1 次（approve）：1 條——框架每輪清掉 liveView，換模型後框架的 memo 沒清。已複現並修（另記 memoModel），補框架測試。
