---
type: Guide
title: 不動正式設定，另開一個隔離的測試伺服器來驗
description: 要驗伺服器在特殊狀態下的行為（沒登入 Claude、沒裝元件、只用處理器）時，不改使用者正式的設定，另開一個測試伺服器：設定、快取、資料、暫存都指到暫存資料夾，元件指向正式裝好的（只讀）；附要設的環境變數、不能指到正式資料夾的那一個、怎麼模擬各種狀態、怎麼停。
tags: [testing, test-server, isolation, environment-variables, claude-login, components, verification]
status: stable
sources:
  - yakuru/server.js（testOptionsFromEnv、componentsRootFromEnv、mangaLocalOptionsFromEnv、IMT_TRAY_CONTROL 那一段）
  - yakuru/instance.js、yakuru/data-dir.js、yakuru/manga-local-host.js、yakuru/components.js（cleanupStray）、yakuru/claude.js（toCommand）
  - 實測：用這個做法驗過沒登入、沒裝元件、只用處理器三種狀態（隔離的伺服器，沒有經過網頁）
---

# 不動正式設定，另開一個隔離的測試伺服器來驗

使用者登入著 Claude、元件也裝好了，就看不到「沒登入」「沒裝元件」時伺服器怎麼做。不要請使用者登出或移除元件：用一支啟動程式另開一個伺服器，每個會寫檔的位置都指到暫存資料夾。**漏設一個，就可能寫到正式的資料夾。**

## 啟動程式要做的事

1. **先清掉繼承來的環境變數**：名稱以 `CLAUDE`、`CODEX`、`ANTHROPIC`、`IMT_` 開頭的全部拿掉。留著登入用的權杖（例如 `CLAUDE_CODE_OAUTH_TOKEN`），「沒登入」會被判成已登入；留著 `IMT_*`，可能指到別的伺服器的資料。
2. **設測試模式**：

   | 變數 | 值 | 作用 |
   |---|---|---|
   | `IMT_TEST_MODE` | `1` | 沒有它，`IMT_RUN_DIR` 與這一頁的 `IMT_TEST_*` 都不生效，會用到正式的位置 |
   | `IMT_TEST_PORT` | `0` | 隨機挑空的埠；實際的埠從輸出的「伺服器已啟動」那一行讀 |
   | `IMT_TRAY_CONTROL` | `1` | 可以從標準輸入叫它停 |
   | `DISABLE_AUTOUPDATER` | `1` | 給 Claude Code 看的，不讓它在測試中自己更新；Yakuru 不讀這個 |

3. **會寫檔的位置都指到暫存資料夾**：`IMT_RUN_DIR`、`IMT_TEST_CONFIG`、`IMT_TEST_CACHE`、`IMT_DATA_DIR`（要絕對路徑）、`LOCALAPPDATA`、`TEMP`、`TMP`、`CODEX_HOME`、`HF_HOME`。`IMT_TEST_CONFIG` 指的檔不存在時，伺服器會自己建一份，通行碼也在裡面。
4. **漫畫元件指到正式裝好的**：`IMT_TEST_MANGA_LOCAL_JSON` 指到一個 JSON 檔，裡面寫 `python`、`detectorDir`、`ocrDir`、`lamaCkpt`、`vlDir`（可省略）五個路徑，伺服器只拿來讀。

驗完把正式資料夾的檔案清單和開工前比一次，確認沒有動到。

## 不要把 IMT_TEST_COMPONENTS_ROOT 指到正式資料夾

伺服器把它當成自己管的元件資料夾，可以寫也可以刪，而且不用按任何按鈕：一啟動就會清掉裡面沒下載完的檔與安裝用的暫存、備份，有上次中斷的安裝還會直接接手還原。正式的伺服器可能正在用那些檔。測試模式下不設它，就是沒有元件資料夾，元件清單一律顯示沒裝。

所以設定頁上關於「有沒有裝漫畫元件」的畫面，不能用第 4 點的做法驗：翻譯照常跑，清單卻寫沒裝。

## LOCALAPPDATA 換掉之後，其他本機功能也找不到

第 4 點的 JSON 只管漫畫。一般圖片畫譯圖用的 Python、語音辨識、PLaMo 預設都從 `LOCALAPPDATA` 推位置，換掉後就等於沒裝。要驗一般圖片時，在暫存的 `LOCALAPPDATA` 裡擺一個只有殼的 `Yakuru\whisper-venv`：`Scripts\python.exe` 與 `pyvenv.cfg` 抄正式的，`site-packages` 只放一個 `.pth` 檔指到正式的 `site-packages`。

## 怎麼模擬各種狀態

- **沒登入 Claude**：設定檔的 `claude.command` 指到一支自己寫的 `.js` 轉接檔（`.cmd`、`.bat`、`.ps1` 會被拒絕），由它帶著空的 `CLAUDE_CONFIG_DIR` 去執行真的 `claude.exe`，參數、標準輸入輸出原樣轉過去。轉接檔每次看一個旗標檔決定帶不帶，就能在同一個伺服器上切換登入與沒登入。判斷登入的規則見 [claude-cli-headless-isolation](/integrations/claude-cli-headless-isolation.md)〈不花額度確認有沒有登入〉。
- **沒裝漫畫元件**：不設 `IMT_TEST_MANGA_LOCAL_JSON`。
- **只用處理器**：設 `CUDA_VISIBLE_DEVICES=-1`；不要設成空字串，原因見 [local-model-runtime](/pitfalls/local-model-runtime.md)〈判斷有沒有顯示卡〉。

## 送請求

- 每一筆都帶 `X-Token`（設定檔裡的通行碼）。
- 也要帶 `X-Imt-Script`，值用現在的腳本版本。不帶不會報錯，但伺服器會把你當成舊腳本，沒登入時不會改用別的引擎，看起來像功能壞了。圖片交件還要在內容裡帶 `fallbackNotice: true` 才會改用。
- **不要在使用者平常用的瀏覽器開測試埠的 `/settings`**：所有網頁的腳本會改連測試埠，見 [userscript-pairs-with-last-opened-settings-page](/pitfalls/userscript-pairs-with-last-opened-settings-page.md)。

## 怎麼停

設了 `IMT_TRAY_CONTROL=1` 之後，往伺服器的標準輸入寫一行 `stop`，它會收好子行程再結束。不要用結束行程的方式停，llama-server 這類常駐程式可能留著佔顯示卡。

- 啟動程式要一直握著伺服器的標準輸入：那一頭一關，伺服器就當成啟動器不在了，自己停掉。
- 啟動程式在背景跑、碰不到它的標準輸入時，讓它定時看有沒有一個約定的檔（例如 `stop.flag`），有就寫 `stop`。這個檔是啟動程式自己的約定，伺服器不認得。
