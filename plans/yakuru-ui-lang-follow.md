# 介面語言「跟著預設目標語言」（A135 a）

> 草案由 Claude 規劃代理（Opus）撰寫（Antigravity 這次沒用）；Claude 修訂：欄位名稱改回「預設目標語言」（使用者撤回改名），HEAD 改為 c4706f5（只改了 prefs.targetDesc 小字＋程式 0.16.5，腳本仍 0.15.59）。

## 目標
- 介面語言（`general.uiLang`）多一個「跟著預設目標語言」並當新安裝的預設：預設目標語言（`general.targetLang`）是繁中／英／日 → 介面用同一種；其他（`zh-CN`、`ko`）→ English。
- 設定頁與瀏覽器腳本（Tampermonkey 選單、懸浮球與面板、提示、反白小窗、字幕提示）都跟著。
- 手動選過固定語言的人升級後不變；使用者本人（目標繁中、介面繁中）升級後變成「跟著」。

## 現況（實查，行號約略）
- `yakuru/config.js`：`TARGET_LANGS=['zh-TW','zh-CN','en','ja','ko']`、`UI_LANGS=['zh-TW','en','ja']`、預設 `uiLang:'zh-TW'`；`validateSettings` 用 `checkEnum` 檢查 uiLang（不認得的鍵原樣保留）；`settleConfig` 補預設、不合法值記憶體換替代值並以 `preserved` 存檔時寫回原值、載入不寫檔；`createConfigStore.enqueue` 已有衍生欄位先例（閱讀方式 → `live.bilingual`，加入 `touched`）；`sanitizePatch` 白名單＝`toPublicSettings(defaultConfig())`（舊伺服器遇新鍵回 400）。
- `yakuru/server.js`：meta `uiLangs`；設定頁 PUT 與懸浮球 `PATCH /api/settings/quick`（可改 targetLang）都經過 `enqueue`。
- `yakuru/settings.html`：`normLang` 不認得一律 zh-TW；`ddTarget.onChange` 只存檔；`ddUiLang.onChange` 先切畫面再存；`renderOptions` 只列有字典且在 `meta.uiLangs` 的語言；`renderAll` 以伺服器 `general.uiLang` 為準並寫 localStorage；`settings-i18n.test.js` 規定 `uiLang.*` 只能是三個原名鍵。
- `yakuru/userscript/translate.user.js`：`pickUiLang`（MESSAGES 有就用，否則瀏覽器語言）；`settingsView` 不認得的 uiLang → `''`；`uiLang()` 三層退路（view → GM 'uiLang' → 瀏覽器）；GM 'uiLang' 在配對、存檔事件、Prime 讀設定時 `if (ui)` 才寫；外殼只在 `registerLoaderMenu` 讀 GM 'uiLang'；懸浮球面板固定文字在 `openPanel` 時畫好，球上字在掛上時決定。
- 相關坑：`userscript-pairs-with-last-opened-settings-page`（臨時埠驗收後要重開正式埠設定頁）。

## 設計決定
### D1 儲存：`uiLang` 永遠存實際語言，另加布林 `general.uiLangFollow`（建議）
- `uiLangFollow:true` 時伺服器保證 `uiLang = uiLangForTarget(targetLang)`，寫檔也回給所有客戶端。`uiLangForTarget(t) = UI_LANGS.includes(t) ? t : 'en'`。
- `enqueue` 規則：①改動帶 `general.uiLang`、沒帶 `uiLangFollow`、且值與目前不同 → `uiLangFollow=false`（舊設定頁手動選＝固定；值相同不動，避免整份送回的客戶端誤關）；②存後 follow 為真 → 重算 uiLang，有變加入 `touched`；③同時帶 follow:true 與 uiLang → 以跟著為準。
- 相容：新伺服器＋舊腳本／舊設定頁都只讀到具體語言（照常顯示、會跟著變）；舊伺服器讀新檔：`uiLangFollow` 原樣保留、介面停在最後算出的語言；舊伺服器＋新設定頁：沒有 `meta.uiLangFollow` 就不顯示「跟著」。
- 不採用 `uiLang:'auto'`：舊設定頁會把 'auto' 顯示成繁中、舊伺服器判不合法；且無法分辨是否遷移過。也不採用「只在回應時算」：退版時檔案無正確值、整份送回會凍結。

### D2 遷移：只遷移「介面繁中＋目標繁中」，一次（建議）
- 檔案的 general 沒有布林 `uiLangFollow` 時：`uiLangFollow = (uiLang==='zh-TW' && targetLang==='zh-TW')`（用換過替代值後的結果）。只改記憶體，下次任何存檔寫入，之後不再重判。
- 理由：升級當下沒人畫面變；介面 en／ja 一定是手動選（舊預設是 zh-TW）；介面繁中＋目標非繁中改成跟著會當場變語言，所以保持固定。取捨：刻意選繁中又目標繁中的人會被當成跟著（之後可在下拉改回固定）。

### D3 何時換語言
- 設定頁即時換：跟著開著時，`ddTarget.onChange` 先 `applyUiLang(uiLangForTarget(v))` 再存；存檔失敗走原本回滾（renderAll 以伺服器值為準）。
- 腳本不自己算（伺服器已給實際語言），不改 `pickUiLang`／`settingsView`／外殼。懸浮球面板改了預設目標語言、`adoptSettings` 前後 `uiLang()` 不同且面板開著 → 關掉重開面板並更新球上的字。
- `adoptSettings`（及其他由伺服器回應更新 view 的路徑）拿到非空的 `uiLang` 時，同步寫 GM 'uiLang'（Codex plan-review 1：外殼的 Tampermonkey 選單只讀 GM 'uiLang'，只寫設定快照的話選單重新整理後仍是舊語言）。其他分頁在下次讀設定／打開面板時換；Tampermonkey 選單到下次載入（原本限制）。
- 外殼三段不動：`SHELL_VERSION` 4、`SHELL_NEEDED` 3、shell-hash 不變。

### D4 設定頁呈現
- 介面語言下拉第一項「跟著預設目標語言（目前：English）」；內部值 `'follow'` 只在設定頁用：選它送 `{general:{uiLangFollow:true}}`，選固定時：伺服器支援（`meta.uiLangFollow===true`）送 `{general:{uiLang:v, uiLangFollow:false}}`，不支援只送 `{general:{uiLang:v}}`（Codex plan-review 2：舊伺服器的 sanitizePatch 遇到不認得的鍵回 400）；只有 `meta.uiLangFollow===true` 才列出「跟著」。
- 字典鍵 `prefs.uiLangFollow`（不放 `uiLang.*`）：繁中「跟著預設目標語言（目前：{lang}）」、英文 "Follow default target language ({lang})"、日文「既定の翻訳先言語に合わせる（現在：{lang}）」。`prefs.uiLangDesc` 三語改寫說明規則（繁中、英文、日文用同一種，其他用 English）。

## 涉及檔案
- `yakuru/config.js`（uiLangForTarget 匯出、預設 `uiLangFollow:true`、checkBool、settleConfig 遷移＋重算、enqueue 規則）約 +40
- `yakuru/server.js`（meta `uiLangFollow:true`）約 +2
- `yakuru/settings.html`（字典三語、uiLangForTarget、renderOptions、ddUiLang/ddTarget onChange、renderAll）約 +45
- `yakuru/userscript/translate.user.js`（面板語言變了重建、球上字更新）約 +20
- 測試：config.test.js、security-and-api.test.js、settings-i18n.test.js、userscript-webpage-browser.test.js（約 +250）

## 步驟
1. config.js → 2. server.js → 3. 伺服器測試 → 4. settings.html → 5. 設定頁測試 → 6. 腳本 → 7. 腳本測試、`npm test` 全過 → 8. 升版（腳本 0.15.60；程式維持 0.16.5）→ Codex 審 diff → Edge 實看。

## 測試方式
- config：`uiLangForTarget` 五種對應；預設值；遷移矩陣（zh-TW/zh-TW→跟著；zh-TW/en→固定；en/en→固定；ja/zh-CN→固定；無 general→跟著）；遷移不寫檔、存一次後檔案有鍵、之後選固定 zh-TW 重載仍固定；載入時 follow:true 但 uiLang 不符 → 記憶體修正；`uiLangFollow:"yes"` → 警告並套遷移；store.update 規則①②③；preserved 情境；sanitizePatch 接受新鍵。
- API：general 鍵清單與 meta；PATCH quick targetLang ja → 回應與磁碟 uiLang=ja；PUT uiLang en → follow false。
- 相容：舊版腳本樣本 `test-fixtures/translate-0.15.18.user.js` 的 settingsView 讀新回應得到具體語言。
- 設定頁：三語新鍵與佔位符；`uiLang.*` 測試照過；無 meta 旗標不列「跟著」、有則第一項；設定頁與 config 的 uiLangForTarget 結果一致；跟著時 ddTarget.onChange 先 applyUiLang。
- 腳本：面板改目標語言使 uiLang 變 → 面板重建、標題按鈕新語言、球上字換、GM 'uiLang' 更新；語言沒變不重建；外殼雜湊測試照過。
- 設定頁：無 meta.uiLangFollow 時選固定語言，送出內容只有 uiLang。
- Edge 實看（截圖逐張看）：設定頁三語下拉與說明；跟著開著時目標依序 en、ja、ko、zh-CN、zh-TW，整頁即時換語言（側欄、頁首、已儲存提示），重新整理不閃錯語言；改固定日文後改目標不變、改回跟著立即換；新聞頁懸浮球面板改目標語言 → 面板與球換語言、重新整理後選單與反白小窗新語言；遷移用臨時資料夾設定檔驗兩種情境；驗完重開正式埠 /settings 配回。

## 不做什麼
- 不新增介面語言、不改「其他用 English」；不依瀏覽器語言自動判斷；腳本不自己算、不動外殼與標頭；懸浮球面板不加介面語言選項；`input.targetLang`、`write.targetLang` 不跟；載入不寫檔；不重新註冊 Tampermonkey 選單。

## 風險與未知
- 兩欄一致性靠伺服器在載入與存檔兩處維護（有測試）；手改設定檔以 `uiLangFollow` 為準。
- 誤判為跟著（見 D2 取捨）。退版期間介面不跟。面板重建會失焦。其他已開分頁球上字到下次讀設定才換。簡中使用者拿到英文介面（使用者決定）。

## 計畫審查紀錄
- 2026-12-12 Codex plan-review：2 條全採納——①懸浮球面板改預設目標語言後也要寫 GM 'uiLang'（外殼選單只讀它）；②新設定頁接舊伺服器時，選固定語言只送 uiLang，不送 uiLangFollow（否則 400）。對應測試：面板路徑寫 GM 'uiLang'；無 meta 旗標時固定語言的 PUT 內容不含 uiLangFollow。
