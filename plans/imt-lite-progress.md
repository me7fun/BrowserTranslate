# imt-lite 進度與接手說明

讀者：在另一台電腦或雲端接手這個專案的人（或對話）。這份檔跟著每次 commit 更新；它和 `plans/` 裡各階段的計畫檔一起讀就能接著做。

最後更新：2026-12-07

## 這是什麼

`imt-lite/` 是自製的翻譯工具：一支油猴腳本（`imt-lite/userscript/translate.user.js`）加一台只聽 `127.0.0.1:8787` 的本機 Node 伺服器（`imt-lite/server.js`）。腳本把要翻的文字送給伺服器，伺服器呼叫隔離過的 `claude -p` 翻譯。零第三方 npm 套件。

## 現在做到哪

| 階段 | 狀態 | 計畫檔 |
| --- | --- | --- |
| 1 本機伺服器、設定頁、介面語言 | 完成 | `plans/imt-lite-m1.md`、`plans/imt-lite-ui-language.md` |
| 2 Prime Video 雙語字幕（含人名對照表） | 完成，已在真機驗過 | `plans/imt-lite-m2-primevideo.md`、`-m2-fixes.md`、`-m2-glossary.md` |
| 載入器（改版後由本機伺服器換新版，腳本 0.4.0） | 完成，已在真機驗過 | `plans/imt-lite-loader.md` |
| 字幕加速（交件／取件「號碼牌」，腳本 0.5.0） | 完成，已在真機量過，開關已開 | `plans/imt-lite-ticket.md` |
| 3 網頁文字翻譯（含懸浮球） | **進行中**，見下 | `plans/imt-lite-m3-webpage.md` |
| 4 反白翻譯、5 輸入框翻譯、6 寫作輔助、7 圖片翻譯、8 Twitch 即時語音 | 還沒開始 | — |

### 第三階段的進度（共 5 批，照 `plans/imt-lite-m3-webpage.md`「分批實作順序」）

- 計畫已修訂並經 Codex 審過一次（紀錄在計畫檔尾）。
- 第 1 批（伺服器：設定鍵、提示詞、`imt-lite/webpage.js`、測試）：**完成**，已 commit 在 `main`（測試 507 項全過、Codex 審過）。`translateWebpage(body, deps, { urgent })` 回 `{ promise, cancel, promote }`，介面比照字幕，第 2 批的路由直接接。
- 第 2 批（伺服器：`/translate/webpage` 與交件／取件路由）：還沒開始。做完要重啟伺服器，量一批實際要幾秒，再定分批大小。
- 第 3 批（設定頁：懸浮球分頁、網頁翻譯選項、「同時翻譯多段」開關、三語字典）：還沒開始。
- 第 4 批（腳本純邏輯）：在分支 `imt-web` 實作完、Codex 審過，修一個小問題中，修完 commit 並推上 `imt-web`。
- 第 5 批（腳本的網頁翻譯引擎、懸浮球、`@match` 放寬、版本 0.6.0）：還沒開始。

這張表每次 commit 後更新；以 `git log` 為準。

## 接手時要知道的事

### 在任何電腦都能做的
- 寫程式、跑自動測試：`cd imt-lite && npm test`（一律用這個指令；直接跑 `node --test` 不指定檔名會卡住）。
- 伺服器可以在本機啟動（`node imt-lite/server.js`）。`imt-lite/config.json` 不在 git 裡，第一次啟動會自己建立（含一組新的通行碼）。要實際翻譯，那台電腦要裝好並登入 Claude Code。

### 只有使用者家裡那台電腦能做的
- 真機驗收（Prime Video、一般網頁）：需要那台的 Edge＋Tampermonkey 和正在跑的伺服器。
- 在 Tampermonkey 重裝腳本：第三階段把腳本改成能在所有網站執行（`@match` 放寬），這一項載入器換不了，**要使用者本人重裝一次**（原因見 `docs/knowledge/pitfalls/userscript-loader-cannot-change-metadata.md`）。重裝前，新版只會在 Prime Video 與設定頁執行。

### 上線的規則（重要）
- `main` 上的 `imt-lite/userscript/translate.user.js` 一改，家裡那台的瀏覽器就會經載入器拿到新版。所以腳本的改動先在分支（`imt-web`）做，整批測試全過、審過才併回 `main`；併回後第一件事是在真機確認 Prime Video 字幕沒壞。
- 伺服器的程式改了要重啟才生效；設定頁是靜態檔，重新整理就是新的。

### 不能進 git、不能印出來的
- `imt-lite/config.json`（有通行碼）、`imt-lite/cache/`。
- 真的字幕檔。測試用的 `imt-lite/test/fixtures/sample.ttml2` 是自己編的。
- log、回報、截圖都不印通行碼。

### 工作方式
- 每一批：自動測試全過 → Codex 審（專案 `CLAUDE.md` 的 codex-dispatch 規則）→ commit 在 `main` → **推上遠端**（2026-12-07 起使用者授權：有 commit 就直接推）。commit 訊息不加 attribution。
- `claude.js` 裡呼叫 `claude -p` 的那組隔離旗標是安全措施，不可拿掉。
- 原版擴充功能是閉源商業產品：照機制自己重寫，不搬它的程式碼、不打它的後端。
- 踩過的坑記在 `docs/knowledge/`（入口 `docs/knowledge/index.md`），動手前先查。

## 使用者已經決定的事（和第三階段有關的）

- 網頁翻譯預設手動觸發：點懸浮球或按 Alt+A 才翻；同網站換頁接著翻。設定頁另有「總是自動翻譯」開關，預設關。
- 「網頁翻譯」的模型預設 Haiku，可在設定頁改。
- 字幕加速（`ticketMode`）維持開著；設定頁的開關在第三階段第 3 批補上。程式裡的預設值不改（仍是關）。
- 不做腳本的「隔離」模式（實測在 Edge＋Tampermonkey 上沒有真的隔開，見 `docs/knowledge/pitfalls/tampermonkey-sandbox-not-isolated.md`）。
- 第三階段不做：各網站專用規則、多種譯文外觀、譯文保留連結與粗體、標題翻譯、游標停留翻譯、側邊欄、PDF、iframe 裡的內容、簡體翻繁體。

## Codex 審查提過、決定不修的（共 10 條）

號碼牌腳本（0.5.0）：
1. 停止播放後不另外通知伺服器取消——伺服器 60 秒後自己回收，最壞多翻一段留在快取。
2. 取件收到 500 時手上的兩段一起失敗——整筆回 500 只在未預期錯誤時；原本的送法遇到 500 也是該段失敗。
3. 開關打開後，已開著的頁面要重新整理才用新做法——照設計。

載入器：
4. 別的本機程式佔同一個埠並自行配對，可以建立信任——同帳號的本機程式不在防護範圍。
5. 伺服器換回舊版時，壞的下載版仍留著——刻意只換更大的版本；退路是放更大的版本或從伺服器關掉更新。
6. 檢查大小與讀檔之間檔案被換成超大檔——實際到不了。
7. 兩個分頁同一瞬間動作可能誤清新版——使用者決定不修；最壞是下次重新下載。

號碼牌伺服器：
8. 用 `res.writableEnded` 判斷回應送達不準——Node 拿不到送達訊號，建議的修法無效。

網頁翻譯伺服器核心（第三階段第 1 批）：
9. 同一段文字在不同網頁共用同一個譯文（快取不看上下文）——計畫已接受的取捨，換來同一段只翻一次。
10. 兩批同時在翻、又有相同段落時，那一段會翻兩次——只多用額度、結果正確。

## 還沒驗到的

- 載入器「新版壞掉時自動退回」只有自動測試，沒有在真機故意放壞版本。
- 播放時切全螢幕字幕是否正常、Tampermonkey 選單的「開關翻譯」：自動化工具做不到，等使用者親手試。
