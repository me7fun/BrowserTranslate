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
- `PATCH /api/settings/quick` 多一個鍵 `webpageModel`：值必須是字串、而且在當下算出的 `webpageModels` 裡（PLaMo 缺檔時不能從面板選；值的最終檢查仍交給 validateSettings）→ patch `{ models: { webpage } }`。
- quick 寫入成功後呼叫 `plamoHost.sync('settings')`（選了 PLaMo → 載入；改走 → 照現有規則倒數釋放），和 PUT /api/settings 一致。
- quick 回應照舊只回 settings（不含通行碼、金鑰只有 apiKeySet）。

### 腳本（版本號向對方要，0.15.28 起）
- `webSettingsView` 多 `webpageModel`（只認 opus／sonnet／haiku／plamo／google，其他 → null）；設定快照多存這個值（舊快照沒有 → null）。
- 讀 GET /api/settings 時另存 `meta.webpageModels`（只留上面五個值裡的、去重；不進快照，每頁讀一次）。
- 面板：目標語言下面多「翻譯模型」下拉。選項＝webpageModels；還沒讀到 meta 時只列目前的值、下拉不能用（打開面板時若還沒讀過 meta 就在背景讀）。目前的值不在清單（例如 PLaMo 檔案被刪）→ 照樣列出、標「（找不到）」。
- 選了 → `saveQuick('webpageModel', v)`；寫入中下拉不能用（和其他欄位同一套 saving）。成功後只換設定，**不重翻已翻好的段落**；之後送出的批次用新模型（伺服器每批讀當下設定）。
- 面板在模型下拉下方一行灰字：「之後翻的段落用新模型；要整頁重翻請先按顯示原文」——只在剛切換成功後顯示到面板關閉。
- 三語字串：webPanelModel（翻譯模型／Model／翻訳モデル）、五個模型名稱（Opus／Sonnet／Haiku／PLaMo 3（本機）／Google 翻譯，英日照設定頁）、找不到、切換後提示。

### 測試
- 伺服器：GET meta.webpageModels（有／沒有 PLaMo 檔）；quick 寫 webpageModel 成功、寫檔、回應不含通行碼；不在清單的值 400 不落盤；PLaMo 缺檔時選 plamo 400；寫入後 plamoHost.sync 被呼叫（選 plamo 會開始載入）。
- 腳本：webSettingsView／快照；meta 解析；面板有下拉、選項與目前值、還沒讀到 meta 時不能用；選了送 PATCH 的內容；成功後顯示提示。
- 真機：在一般網頁（非 YouTube）點懸浮球，截圖看面板（中文介面）；切到 Google、翻一頁看到 log 是 model=google；切回原本的模型。驗完把設定改回使用者原值。

### 不做
- 不改反白、輸入框、影片字幕的模型；不顯示 PLaMo 載入進度（之後再加）；不在面板上切換時自動重翻。
