# 直播字幕外觀共用影片字幕設定（A132 a）

> 計畫由 Claude 撰寫（Antigravity plan-architect 這次失敗、沒有草案）。

## 目標
使用者選了 A132 a：直播字幕（語音字幕層）的外觀改成和「影片字幕」分頁同一套設定——譯文用 `subtitles.translation`（字級、字色、底色透明度），原文小字用 `subtitles.source`。直播分頁拿掉自己的「字級（%）」列，改一行三語說明「外觀跟『影片字幕』分頁共用」並附跳到該分頁的連結。

## 現況（實查，origin/main 0c44f92）
- 腳本 `yakuru/userscript/translate.user.js`：
  - 直播字幕每次開始時讀 `/api/settings`，經 `liveSettingsView(settings)`（約 5196 行）＝`settingsView` 的部分欄位＋`liveBlockOf`（含 `live.fontPercent`）。
  - `settingsView` 已經把 `subtitles.translation`／`subtitles.source` 經 `styleView` 逐欄驗證（預設 `DEFAULT_TRANSLATION_STYLE` 100／#ffffff／60、`DEFAULT_SOURCE_STYLE` 80／#d0d0d0／60），只是 `liveSettingsView` 沒帶出來。
  - 直播層 `render(x)`（約 10024 行）：`fs = view.fontPercent/100`；原文行 `LIVE_SOURCE_FONT_PCT(80) * fs`＋`DEFAULT_SOURCE_STYLE.color`；譯文行 `100 * fs`＋`DEFAULT_TRANSLATION_STYLE.color`；暫定列 `LIVE_INTERIM_FONT_PCT(90) * fs`，顏色看是譯文或原文；底色一律 `bgColorOf(60)`；字級 `Math.max(14, subtitleFontPx(w, pct))`（最小 14px）。
  - `liveCacheView(raw)` 用快取的設定走同一個 `liveSettingsView`。
- 設定頁 `yakuru/settings.html`：直播分頁 `#row-live-font`／`#in-live-font`、`LIVE_FONT_FIELD`、`renderLiveFont()`；I18N `live.fontTitle`／`live.fontDesc`（三語）；`field.live.fontPercent`／`detail.live.fontPercent`（錯誤訊息用）。影片字幕分頁 `#h-sub-style`／`sub.styleDesc` 與預覽。
- 伺服器 `yakuru/config.js`：`live.fontPercent` 預設 100、`checkInt 50–200`。

## 步驟
1. **腳本**
   - `liveSettingsView` 多帶 `translation: b.translation, source: b.source`（`settingsView` 已驗證過；舊伺服器沒有 `subtitles` 時就是預設值＝和現在預設外觀一樣）。
   - `render(x)`：
     - 譯文行：字級 `translation.fontPercent`、字色 `translation.color`、底色 `bgColorOf(translation.bgOpacity)`。
     - 原文小字：`source.fontPercent`、`source.color`、`bgColorOf(source.bgOpacity)`（原本寫死 80% 的 `LIVE_SOURCE_FONT_PCT` 不再用，因為 `source.fontPercent` 預設就是 80，預設外觀不變）。
     - 暫定列：字級＝`translation.fontPercent × 0.9`（保留「比定稿小一點」的相對比例）；顏色照現在規則（有暫定譯文用譯文色、否則原文色）；底色跟著用的那一種。
     - 最小 14px 的規則保留。
   - 不再讀 `live.fontPercent`：`liveBlockOf` 拿掉 `fontPercent`，`DEFAULT_LIVE` 拿掉 `fontPercent`，`LIVE_SOURCE_FONT_PCT` 與相關註解刪除；`liveBlockOf` 的 `known` 判斷不受影響（看的是 `live` 物件有沒有）。
   - 只改直播層，不動 Prime／YouTube 影片字幕層與 `LAYER_CSS`；不動外殼範圍（SHELL_VERSION 4、shell-hash.json）。腳本版本號這次不改（出版時照 release 規則一起改）。
2. **設定頁**
   - 刪除 `#row-live-font` 整列、`LIVE_FONT_FIELD`、`renderLiveFont()` 與它的呼叫、`live.fontTitle`／`live.fontDesc` 三語鍵。
   - 在原位置加一行說明（`imt-row-desc` 樣式的段落）＋連結 `href="#subtitles"`：繁中「字幕的字級、字色和底色跟『影片字幕』分頁共用，到那裡調整。」英、日同義。連結文字用 `data-i18n`，不用 innerHTML。
   - 影片字幕分頁 `sub.styleDesc` 三語各補一句「也套用到直播字幕」。
   - `field.live.fontPercent`／`detail.live.fontPercent` 保留（伺服器仍會驗這個鍵，舊 config 有錯時要能顯示）。若 `settings-i18n.test.js` 的「無未用鍵」守則把它們判成未用，照守則處理（刪或標為動態使用），以測試為準。
3. **伺服器**
   - `config.js` 的 `live.fontPercent` **保留**（預設、驗證都不動）：舊 config 帶這個鍵不會驗證失敗；舊版腳本搭新伺服器仍讀得到原本的字級，行為和以前一樣。只在註解標「新版腳本不再使用（A132），保留給舊腳本相容」。
   - 不做設定搬移：使用者原本在直播分頁調過字級（非 100）的，新版開始改照影片字幕的字級。回報與報告要寫明這點。

## 相容矩陣
| 腳本 | 伺服器 | 結果 |
|---|---|---|
| 新 | 新 | 直播照影片字幕外觀 |
| 新 | 舊（沒有 subtitles 欄位，極舊） | `styleView` 預設＝現在的預設外觀 |
| 舊 | 新 | 舊腳本照讀 `live.fontPercent`（伺服器保留），和以前一樣；設定頁看不到那一列，所以只能維持原值 |

## 測試方式
- `yakuru/test/userscript-live.test.js`：
  - 設定 `subtitles.translation = { fontPercent: 150, color: '#ffcc00', bgOpacity: 30 }`、`subtitles.source = { fontPercent: 60, color: '#00ffcc', bgOpacity: 0 }` → 直播層譯文 span 的 font-size、color、background 照它；原文行照 source；暫定列字級＝150×0.9 換算。
  - 沒有 `subtitles`（舊伺服器）→ 和改動前預設一樣（100／80／60）。
  - `live.fontPercent: 200` 不再影響直播字級。
  - 播放器很窄時最小 14px 仍成立。
- `yakuru/test/settings-i18n.test.js`：沒有 `row-live-font`／`in-live-font`；新說明鍵三語齊、連結指向 `#subtitles`；既有守則（三語對稱、無裸中文、無 innerHTML、無未用鍵）通過。
- `yakuru/test/config.test.js`：帶 `live.fontPercent` 的 config 仍通過驗證（既有測試應已涵蓋，確認不刪）。
- 其他引用 `fontPercent` 的測試（`userscript-browser`、`userscript-overlay`、`live-http`、`security-and-api`）跑一次全套確認。
- `cd yakuru && npm test` 全過（大寫 `C:\` 路徑）。
- 畫面驗收（主對話做）：Edge 開設定頁直播分頁看說明與連結；影片字幕分頁改字級／字色後，在 YouTube 或 Twitch 開直播字幕截圖看字級與顏色跟著變。

## 不做什麼
- 不動直播字幕的位置、拖曳、顯示行數、快捷鍵。
- 不刪伺服器的 `live.fontPercent`、不搬移舊值。
- 不改外殼、版本號、Prime／影片字幕層。

## 計畫審查紀錄
- 2026-12-12 Codex plan-review：approve，無意見。
