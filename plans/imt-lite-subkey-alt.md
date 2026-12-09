# 影片字幕：微調鍵改成 Alt＋逗號／句點（腳本 0.15.24）

決策來源：進度報告 A88，使用者選 a（改成 Alt 組合）。

## 目標

- 字幕時間微調從「單按 `<`、`>`」改成「Alt＋逗號（提早）、Alt＋句點（延後）」，每按一次 0.5 秒，其他行為不變。
- 單按 `<`、`>` 不再由腳本處理：字幕翻譯進行中，播放器自己的「調播放速度」照常可用。
- 和其他功能（Alt+A、Alt+I、Alt+L、Alt+W）同一種按法。

## 現況與原因

- `offsetKeyAction(e, editable)`（`imt-lite/userscript/translate.user.js`）只認 `e.key === '<'`／`'>'`，而且明確略過 Alt／Ctrl／Meta。
- Prime Video 播放器把 `<`、`>` 當成調播放速度的鍵，所以 0.15.19 起由腳本處理的那次按鍵，keydown／keypress／keyup 都不往下傳；0.15.21 把「同一次按鍵」改成用實體鍵（`e.code`）認。
- 代價：字幕工作階段存在時，播放器的 `<`、`>` 用不了。使用者要改成 Alt 組合。

## 動工前查過的

- 使用者的 Edge、Prime Video 播放中、沒有字幕工作階段（腳本不處理）時，按 Alt＋逗號、Alt＋句點、Alt＋Shift＋逗號、Alt＋Shift＋句點：播放速度、播放時間、暫停、音量、全螢幕都沒變，畫面沒有出現任何提示。這四組播放器沒有拿去用。

## 做法

1. `offsetKeyAction(e, editable)` 改成：
   - 可編輯元素、輸入法組字中（`isComposing`／`keyCode === 229`）→ `null`（不變）。
   - 必須 `e.altKey === true`，而且 `e.ctrlKey`、`e.metaKey` 都不是 `true`（AltGr 在 Windows 是 Ctrl＋Alt，會被這條排除）。Shift 有沒有按都接受：使用者原話是「alt + < >」，照字面按 Alt＋Shift＋逗號也要有效。
   - 用實體鍵認：`e.code === 'Comma'` → `'earlier'`；`e.code === 'Period'` → `'later'`。
   - 沒有 `e.code` 就不認（不退回看字元）：這個專案只在 Windows 的 Edge 用，真實按鍵一定有 `code`；退回看字元會讓「按下與放開的字元不同」那個配對問題回來。
   - 其餘 → `null`。單按 `<`、`>`（沒有 Alt）因此回 `null`，由播放器處理。
2. `offsetKeyFor`、`swallowKey`、`swallowedKeys`、`onOffsetKeyTail`、`onKeyBlur` 的流程不動；`onKeyDown` 加一條：
   - 按下時由我們處理 → 記下 `e.code`，這顆鍵後面的 keypress／keyup 一律跟著擋。放開的兩種順序都擋得到：先放逗號（keyup 的 `altKey` 是 true）、先放 Alt（`altKey` 是 false）；`code` 都是 `Comma`。
   - **按住連發時先放開 Alt**：後面重複的 keydown（`e.repeat === true`）已經沒有 Alt，`offsetKeyAction` 會回 `null`。這顆鍵如果還在「被我們擋掉」的紀錄裡，就照樣擋掉、不再調整、紀錄不清；不然 Alt＋Shift＋句點放開 Alt 之後，播放器會收到一個 `>` 而變速。不是連發（`repeat` 不是 true）的 keydown 照舊：不歸我們就清掉紀錄、整次放行。
   - keypress 的監聽留著當保險：Chromium 在 Windows 上按 Alt 組合時多半不會送 keypress，自動測試裡「三種事件都擋」只證明程式邏輯，真實路徑是 keydown 加 keyup。
   - Alt 鍵自己的 keydown／keyup 不擋（和 Alt+A 等現有快捷鍵相同）。
   - 註解：腳本與測試裡所有把 `<` `>` 寫成微調鍵的註解、測試標題都改成新的按法；說明「播放器拿 `<` `>` 調播放速度」的那幾句改成「所以單按 `<` `>` 留給播放器」。註解裡不寫版本號（靜態測試會數版本字串出現幾次）。
3. 文字：`imt-lite/settings.html` 三種語言的 `sub.timeDesc`、`sub.offsetDesc`。畫面上的提示（「字幕提早 0.5 秒…」）沒有提到按鍵，不動。新文字：
   - 繁中：「…播放中按 Alt＋逗號（,）讓字幕提早、按 Alt＋句點（.）讓字幕延後，每按一次 0.5 秒（最多 ±10 秒）…」；偏移欄「…用 Alt＋逗號／句點調過的作品以調過的為準…」。
   - 英文：「…press Alt + comma (,) during playback to show them earlier or Alt + period (.) to show them later…」；偏移欄「…titles adjusted with Alt + comma / period use their own value…」。
   - 日文：「…再生中に Alt＋カンマ（,）で字幕を早く、Alt＋ピリオド（.）で遅くできます…」；偏移欄「…Alt＋カンマ／ピリオドで調整した作品はその値を使います…」。
4. 版本：腳本 `0.15.24`。測試裡寫死的版本跟著改：目前版本（`userscript-static.test.js`、`userscript-live.test.js`、`userscript-plamo.test.js`、`userscript-browser.test.js`）、「上一版不留痕跡」那一項改成 0.15.23、載入器的「較新假版本」整批往後挪一號（從最大的開始換，免得互撞；`userscript-browser.test.js`、`userscript-webpage-browser.test.js`）。

## 涉及檔案

- `imt-lite/userscript/translate.user.js`：`offsetKeyAction`、相關註解、`@version`／`VERSION`。
- `imt-lite/settings.html`：六條文字。
- `imt-lite/test/userscript-subsync.test.js`：`offsetKeyAction` 的單元測試；檢查設定頁三語文字的那一項（改成：每條 `sub.timeDesc` 有 Alt、有逗號與句點兩個鍵名、有 0.5 與 ±10、不再有 `<` `>`；每條 `sub.offsetDesc` 有 Alt、沒有 `< >`）。
- `imt-lite/test/userscript-browser.test.js`：按鍵情境測試、目前版本、假版本號。
- `imt-lite/test/userscript-webpage-browser.test.js`：假版本號。
- `imt-lite/test/userscript-static.test.js`、`userscript-live.test.js`、`userscript-plamo.test.js`：寫死的目前版本。

## 失敗情境

- 使用者照舊習慣單按 `<`、`>`：字幕不動、播放器變速。設定頁的說明是唯一的提示；這是使用者選的行為。
- 鍵盤配置不同（日文鍵盤、Dvorak）：用實體鍵位置認，逗號／句點那兩顆鍵的位置在日文鍵盤相同；Dvorak 上是印著 `W`、`V` 的那兩顆。接受，不另外處理。
- 事件沒有 `e.code`（少數虛擬鍵盤、合成事件）：不認，按了沒反應。這個專案只在 Windows 的 Edge 用，不處理。
- 按住不放會連續觸發：和現在單按 `<`、`>` 的行為相同（每次重複都調 0.5 秒，到 ±10 秒為止），不改。連發途中先放開 Alt：之後的重複不再調整，也不漏給播放器（見做法 2）。
- Alt＋Shift 在 Windows 可能是「切換輸入語言」的快捷鍵：那個切換是在兩顆鍵中間沒有按別的鍵就放開時才發生，按了逗號／句點就不會切。真機驗收時看一眼輸入法有沒有被切走。

## 測試方式

- 單元（`offsetKeyAction`）：Alt＋Comma → earlier；Alt＋Period → later；Alt＋Shift 兩種也成立；字元被改掉但 `code` 對 → 成立；沒有 Alt 的 `<`、`>`、`,`、`.` → null；Ctrl＋Alt、Meta＋Alt → null；沒有 `code` → null；可編輯、組字中 → null。
- 瀏覽器情境（`pressKey`）：
  - 有字幕工作階段時按 Alt＋句點 → 時間 +0.5 秒、出提示、三種事件都被擋。
  - 先放 Alt 再放句點（keyup 的 `altKey` 是 false）→ keyup 仍被擋。
  - 按住連發途中放開 Alt：Alt＋句點 keydown → 一個 `repeat: true`、沒有 Alt 的 keydown → keyup：三個都被擋，時間只加一次。
  - 有字幕工作階段時單按 `<`、`>` → 不擋、時間不變（這是和舊行為相反的斷言）。
  - 原有的「放開後再按不歸我們的鍵要放行」「blur 後不殘留」「按下時在輸入框」照新按法改寫。
- 整套自動測試全過。
- 真機（合併進 main、這台伺服器的腳本檔換新後）：使用者的 Edge、Prime Video，截圖看——有字幕工作階段時按 Alt＋句點、Alt＋逗號出提示而且播放速度維持 1；調完按空白鍵仍能暫停（焦點沒被 Alt 帶到瀏覽器選單）；Alt＋Shift 的按法沒有切走輸入法；單按 `>` 播放器變 1.25 倍、字幕時間不變；驗完把字幕時間與播放速度調回原值。「按住連發後先放開 Alt」瀏覽器工具送不出這種順序，只有程式驗。

## 不做什麼

- 不做成可在設定頁改的快捷鍵（其他功能有選單，這個先不加）。
- 不加 Ctrl 版本。
- 不動伺服器、不動已存的各作品偏移值。
- 不保留「單按 `<` `>` 也有效」的相容路徑：留著就還是會和播放器相撞。

## 審查紀錄

- Codex 額度用完（重置後補審）；動工前由獨立的 Claude 複核一次，回 6 條、全部採納：按住連發時先放開 Alt 會漏一個重複的 keydown 給播放器（中）→ 做法 2 加一條；檢查設定頁文字的測試沒列（低）→ 補進涉及檔案並寫明新斷言；寫死版本號的測試檔沒列全（低）→ 補；註解與測試標題的清理範圍太窄（低）→ 改成全部；keypress 在 Alt 組合下多半不會送（低）→ 註明只是保險、兩種放開順序都要測；沒有 `code` 時退回看字元會讓配對問題回來（低）→ 拿掉退路。另外把三種語言的新文字寫進計畫、真機驗收多看「空白鍵仍能暫停」「輸入法沒被切走」。
- 實作完成後（Codex 額度仍未恢復）由獨立的 Claude 審整份改動：沒有找到單按 `<` `>` 會被擋或和其他快捷鍵相撞的路徑；回 3 條（都低）。採納 2 條、都是補測試：「放開之後就不記了」那句原本靠下一次按下自己清掉才過 → 改用放開後的連發來驗，另補「Alt 還按著但那一下不歸我們」的連發；設定頁文字測試沒有綁方向 → 加「逗號配提早、句點配延後」的順序檢查。故意把這兩處程式弄壞，新斷言都會失敗。沒採納 1 條：伺服器先更新、瀏覽器腳本還是舊版時，設定頁寫的是新按鍵——影片字幕分頁沒有「腳本版本太舊」的提示；這次不加，上線時腳本和伺服器一起更新。Codex 補審仍待做。
