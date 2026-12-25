---
type: Guide
title: 由程式呼叫 claude -p 要帶整組隔離旗標並自檢
description: 不隔離的話，使用者平常的 Claude Code 設定（略過權限確認、全部工具、外掛）會被帶進程式啟動的 claude；要整組旗標一起用，並在啟動時驗證工具清單是空的。
tags: [claude-cli, headless, isolation, security, windows, thinking, effort, haiku, json-schema, output-format, image-input, latency, prompt-cache, api-key, billing, cost, bare, retry]
status: stable
sources:
  - plans/done/imt-lite-m1.md
  - plans/done/imt-lite-speed.md
  - plans/done/imt-lite-m2-fixes.md
  - plans/yakuru-api-credit.md
---

# 由程式呼叫 claude -p 要帶整組隔離旗標並自檢

## 規則

凡是由程式啟動 `claude -p` 來處理外部內容（網頁文字、字幕、圖片），都要帶一整組隔離旗標，並在服務啟動時自檢一次；自檢不通過就不要呼叫。

不隔離的後果：使用者在這台電腦上平常的 Claude Code 設定會原樣帶進去，包括「略過權限確認」、全部工具、MCP 伺服器與外掛。等於讓一個有完整權限的 Claude 去讀不可信的內容。

## 旗標要當成一整組

`--setting-sources "" --safe-mode --strict-mcp-config --tools "" --permission-mode dontAsk --no-session-persistence --system-prompt <自己的系統提示>`

- 少了 `--setting-sources ""`（空字串）：權限模式仍是「略過確認」，外掛仍會載入。這個用法 `claude --help` 沒有寫明，卻是關鍵。
- `--safe-mode` 單獨用，達不到說明裡寫的「停用外掛與輸出風格」。
- `--permission-mode dontAsk` 蓋得過使用者預設的略過確認，但**擋不住唯讀指令**。所以它只是第二層，真正的防線是「工具清單與 MCP 清單都是空的」。
- `--no-session-persistence`：不帶的話，每次呼叫都會在使用者的對話紀錄資料夾留下一個檔。
- `--bare` 只能在用 API 金鑰時帶：它不讀訂閱登入。帶了也不能少掉其他隔離旗標，並且要另外自檢一次。

旗標集中寫成一個常數，不提供由設定追加旗標的途徑（`yakuru/claude.js` 的 `ISOLATION_FLAGS`）。

## 啟動自檢

用同一組旗標，把輸出改成 `--output-format stream-json --verbose` 啟動一次，讀到第一筆 `{"type":"system","subtype":"init"}` 就結束它（模型還沒回話，不花額度）。三件事同時成立才算通過：`tools` 是空陣列、`mcp_servers` 是空陣列、`permissionMode` 不是 `bypassPermissions`。

這些旗標的行為只在特定版本的 CLI 上實測過，升級後可能改變，所以偵測到 CLI 版本字串變了要重新自檢。排隊中的工作在真正啟動前也要再確認一次自檢結果。

## 不花額度確認有沒有登入

啟動自檢在沒登入時照樣會通過，登入要另外確認：跑 `claude auth status`，它回一段 JSON，不連網、不花額度。Yakuru 照三種結果處理：

- `loggedIn` 是 `true` 而且結束碼是 0 → 已登入；`loggedIn` 是 `false` → 沒登入。
- **回了但看不懂** → 當成已登入。舊版 CLI 沒有這個指令，不能因此擋掉能用的人；真的沒登入時，翻譯那一次會回報沒登入，狀態再改過來。計畫檔 `plans/done/yakuru-claude-onboarding.md` 寫的是「讀不到 JSON 就當成無法確認」，和實作不同，以實作為準。
- 啟動不了或逾時 → 無法確認，照原本的設定跑，不改用別的引擎。

已登入不代表能用：環境裡有一把無效的 API 金鑰，它照樣回 `loggedIn: true`。

## 要給它圖片：放進訊息，不用開讀檔工具

要讓隔離過的 `claude -p` 讀圖片，不需要開 `Read` 這類工具，隔離旗標整組不用動。

- 做法：多帶 `--input-format stream-json`（輸出也用 `stream-json`），從 stdin 寫一行使用者訊息，內容是一個 base64 的圖片區塊加一個文字區塊；讀到 `type` 是 `result` 的那一行之後關掉 stdin，等行程結束。
- 為什麼要記：直覺的做法是「把圖存成暫存檔、開讀檔工具、在提示裡給路徑」。那等於讓讀不可信圖片的 Claude 能讀本機檔案，圖片裡的字可以引它去讀別的檔。
- 啟動自檢用的是文字輸入，沒有涵蓋這條路；走這條路的每一次呼叫，都要在收到的 `init` 那一筆確認工具清單與 MCP 清單是空的。
- 要模型標出文字的位置時，告訴它圖片的像素寬高、要它回像素座標，比回 0 到 1 的比例準（直排文字差最多）。小模型的座標不可靠，要量過才用。

## 在 Windows 上啟動

- 直接啟動原生的 `claude.exe`（npm 的 `claude`、`claude.cmd`、`claude.ps1` 都只是轉呼叫它的包裝檔）。`spawn('claude')` 會找不到，`spawn('claude.cmd')` 會被拒絕，`shell: true` 跑得起來但引數不會跳脫。
- 提示詞從 stdin 送，不放在命令列引數。
- 結束它的方式見 [Windows 上不要用 taskkill /T 結束行程樹](/pitfalls/windows-taskkill-tree.md)。

## 延伸思考預設是開的，照用途決定要不要關

`claude -p` 預設會開延伸思考：模型先想一段才輸出。做翻譯這類「照著轉換」的工作時，這段思考會讓同一批內容的耗時與用量多出好幾倍，而且每次長短不一。

- 症狀容易誤判：看起來像「一批送太多所以逾時」，往縮小批次的方向查會查不出來。先看輸出用量是不是異常大、每次差很多。
- 關法：啟動子行程時帶環境變數 `MAX_THINKING_TOKENS=0`。**Haiku 5.5、Sonnet 5.6 都不理這個變數**，送出的請求仍是自動思考、力道中等；Haiku 要改帶 `--effort low`，思考會大幅減少，但**不保證每次都是 0**；沒帶不會報錯，只會變慢變貴（例：同樣的網頁批次平均 16.8 秒，帶了 7.7 秒）。
- 換型號或升級 CLI 後，看結果裡 `usage.output_tokens_details.thinking_tokens` 有沒有降下來；不要只確認參數有帶，也不要量一兩次就下結論，要多跑幾次看有思考的比例。會不會思考看內容，要用正式的真實格式（例如帶行內標記的段落）量，只用純文字量會以為已經關掉。
- 影響因模型而異，小模型差距大、大模型差距小（例：同一批網頁段落用 Haiku，開著 22–47 秒、關掉 6–7 秒；字幕用 Sonnet 只快約兩成）。新用途要自己量一次，不要直接套別的用途的結論。
- 關掉對品質的影響要另外比，量速度時只能確認輸出完整，看不出好壞。量大、要快的用途預設關；重品質的用途先留著開，做成使用者能切的設定。
- 開與關要用不同的快取鍵，否則切換後拿到的是另一種設定翻的舊結果。

## 指定輸出格式（`--json-schema`）會多跑一輪；能用程式檢查的就自己檢查

帶 `--json-schema` 要求固定形狀的輸出時，Claude Code 內部每次都會多跑一輪模型：同樣的請求變慢、輸入用量變成兩倍多（例：反白翻譯一個詞，不帶是 1 輪約 2.7 秒，帶了是 2 輪 3.1–4.1 秒、輸入用量約 2.5 倍）。看回傳外層的 `num_turns` 就知道跑了幾輪。

- 要快、回傳形狀又簡單的用途不要帶：在提示詞裡講明只輸出一個 JSON 物件，回來後由自己的程式檢查（是不是 JSON、欄位齊不齊、型別與長度對不對），不符就重試一次，再不符回錯誤。
- 通則：凡是程式判斷得出來的事（格式、欄位、長度、有沒有保留網址），就用程式檢查，不要為了檢查再叫一次模型。程式檢查不花用量、幾乎不花時間；多叫一次模型要等它讀、想、回，又慢又貴。
- 只有程式判斷不了的事（譯文通不通順、意思對不對）才值得交給模型，而且要先確認這一步的等待使用者等得起。
- 形狀複雜、一次回很多筆、漏一筆代價高的用途（例如整批字幕）可以繼續帶，換取格式穩定；要不要帶以實測的耗時與失敗率決定。

## 每次呼叫的時間組成與能省的部分

一次 `claude -p` 呼叫的時間大致分四段（例：Haiku、思考關、一批約 640 個輸出 token）：

| 階段 | 時間 |
|---|---|
| 啟動行程到 `init`（Claude Code 自己的啟動） | 約 0.7–0.8 秒 |
| `init` 到第一個字 | 約 1.0–1.2 秒 |
| 產生輸出 | 和輸出長度成正比（例中約 3.3 秒） |
| 結果行出來到行程真的結束 | 約 0.5 秒 |

- **讀到結果行就可以先用**：stream-json 的 `type:"result"` 那一行出來，結果就已經完整；不必等行程結束，行程的收尾交給背景處理。
- **啟動時間可以移出等待**：用 `--input-format stream-json` 先把行程開好放著，有工作再寫入訊息，送出到第一個字的時間就少掉啟動那一段。一個行程只送一則訊息、用完就讓它結束，就不會變成越接越長的對話。
- **隔離檢查的時機**：用 stream-json 輸入時，`init` 那一筆要等送出第一則訊息之後才出現，所以做不到「先驗完隔離、再送內容」。只能在發布任何結果（含邊收邊顯示的部分結果）之前驗 `init`，不合格就丟掉輸出、結束行程。
- **提示快取不一定有**：系統提示短於 512 token（Haiku 5.5、Sonnet 5.6 的門檻）就不會快取。快取要等第一個回應開始後才讀得到，同時送出的幾批會各付一次寫入價。判斷方法是看結果裡 `usage` 的 `cache_read_input_tokens` 與 `cache_creation_input_tokens` 是不是都是 0，不要假設有快取。就算有，省的也只是讀輸入的時間，產生輸出的時間不會變。
- **要縮短等待，優先縮短輸出**：產生輸出通常是最大的一段，一次要的輸出越少（例如一批的段數少一點），回得越快。
- **長內容不要一次翻，分段、先翻使用者眼前的**：整段內容一次送，耗時隨輸出長度線性長，離逾時上限很近。分段翻、先翻使用者目前位置附近；使用者跳到別處時，取消離得遠、還在跑的請求，目標段優先；同樣的內容同時只送一次（同鍵共用，不重複啟動行程）。例：整集 351 句字幕一次翻要 135.6 秒，離 180 秒逾時太近。

## 用 API 金鑰跑：計費走哪邊、錯誤與費用怎麼判斷

- **環境裡有 `ANTHROPIC_API_KEY`，`claude -p` 就用它、不扣月費**（`ANTHROPIC_AUTH_TOKEN` 與 `CLAUDE_CODE_USE_BEDROCK`、`VERTEX`、`FOUNDRY` 排在它前面）。子行程會繼承父行程的環境，所以不想用金鑰時要主動拿掉，不能只是「不設定」。
- **金鑰無效時它會自己一直重試**，超過一分鐘不結束，看起來像逾時。子行程帶 `CLAUDE_CODE_MAX_RETRIES=1`，一兩秒就會結束並回錯誤。
- **出錯時看外層的 `is_error` 與 `api_error_status`，不看 `subtype`**：API 出錯時 `subtype` 仍是 `success`。
- **只有額度用完才當成額度用完**，其他各自處理：

| 情況 | `api_error_status` | 怎麼認 |
|---|---|---|
| 額度用完 | 400 | `result` 是「Credit balance is too low」 |
| 自設的花費上限到了 | 400 | `result` 含「You have reached your specified API usage limits」 |
| 金鑰無效 | 401 | `api_error_type` 是 `authentication_error` |
| 帳單問題 | 402 | `api_error_type` 是 `billing_error` |
| 沒有權限 | 403 | `api_error_type` 是 `permission_error` |
| 限流／過載 | 429／529 | `rate_limit_error`／`overloaded_error` |
| 連不上 | `null` | `api_error` 是 `connection_failed` |

- **費用看 `total_cost_usd`**：一次性的呼叫就是那一次的費用；常駐行程（`--input-format stream-json` 連續送訊息）回的是**累計**，要減掉上一次的值，直接加總會重複計算。失敗時是 0。
- **CLI 會自己附一段環境說明**：帶了自訂系統提示，它仍會在使用者訊息後面附約 430 token（工作資料夾、系統版本、日期等），每次都照快取寫入價計費。請求小、次數多時佔比明顯；`--bare` 不附這段。
- **估花費時把快取寫入、快取讀取、輸出分開算**：三種單價差很多，只看輸入 token 總數會怪錯對象（重複送的固定說明 token 很多，但走快取讀取，花費很少）。

這些外殼是在特定版本的 CLI 上用假伺服器、假金鑰量的，升級後可能改變；判斷要保守，認不出來的錯誤不要當成額度用完。
