# Yakuru：沒有 Claude 的人可以改用 GPT 或 Gemini（P9）

Claude 自己寫（這題的隔離與速度剛親手量過，沒有另外請 Antigravity 出草案）。**等 P8（dispatch/p8-api-credit）完成、併進本分支後才實作。**

## 既有知識
- 搜 agy、antigravity、GPT、gemini、其他 AI：知識庫沒有舊紀錄。
- integrations/claude-cli-headless-isolation：隔離旗標整組帶、啟動自檢、版本變了重驗、提示走 stdin、不提供由設定追加旗標 → 全部照用。
- plans/done/yakuru-claude-onboarding.md：沒裝／沒登入時的狀態、暫時改用 Google／PLaMo、一次性提示 → 沿用同一套。
- P7 plans/yakuru-work-terms.md：forTitle、matchTerms、termsBlock 不綁引擎，只有「誰去查」綁 Claude。
- P8 plans/yakuru-api-credit.md：計費層只管 Claude，GPT／Gemini 的呼叫不經過它。

## 目標（使用者決定）
- 給沒有 Claude 的人用。使用者用自己電腦上已登入的 codex（ChatGPT）或 agy（Antigravity，Google 帳號）翻譯。
- 選了哪個 AI，各用途的模型選單與預設就換成那個 AI 的。沒選＝Claude，行為和現在一樣。
- 影片要快、文章要準由使用者自己選：每個用途各選模型，慢的、較不準的都列出來，旁邊一句白話說明。
- 隔離不放寬；預設不啟用，啟用前告知風險。

## 實測依據（2026-12-23；codex 0.153.2、agy 1.6.3；自寫短文 6 組，每格 2～4 次中位數，秒）
| 模型 | 網頁 | 字幕 | 反白 | 看過譯文的觀察 |
|---|---|---|---|---|
| GPT 5.6 Luna（low） | 8.3 | 5.8 | 4.1 | 日文人名會搞混 |
| GPT 6 Astra（low） | 8.3 | 6.6 | 4.4 | 人名正確 |
| Gemini Helium（low） | 6.4 | 5.6 | 5.3 | 人名正確；約 3 秒花在啟動 |
| Gemini Carbon（low） | 8.7 | 8.5 | 8.0 | 人名正確 |
| Gemini Neon（low） | 13.5 | 13.1 | 10.1 | 人名正確，沒看出比前兩個好 |

codex exec --json 整批完成才給文字；agy stream-json 會逐段給。兩家第一次回覆的格式都過現有檢查（codex 遇過一次 429）。

## 設定
- 新鍵 `ai: { provider: 'claude'|'gpt'|'gemini', accepted: { gpt: false, gemini: false }, saved: { claude: {}, gpt: {}, gemini: {} } }`，預設 claude。
- 沿用 `models.<用途>` 當「現在實際用的模型」，讀它的程式不用改。新值：gpt-luna、gpt-astra、gemini-helium、gemini-carbon、gemini-neon（自己的代號，對應到 CLI 的型號名寫在各自模組一處）。
- 能選的用途：webpage、selection、input、write、subtitles。圖片（要讀圖）與直播字幕（常駐行程，另一條路）這次不提供：image、live 維持原設定；沒有 Claude 的人照現有備援，直播可選 PLaMo／Google。設定頁在這兩格寫明。
- 換 AI 時由伺服器一次改完（同一個原子寫入）：把五個用途目前的模型存進 saved[舊 AI]，載入 saved[新 AI]，沒存過就用預設；原本選 Google／PLaMo 的用途不動。
- 預設：GPT 五個用途都是 gpt-astra；Gemini 五個用途都是 gemini-helium。
- 驗證：models.<用途> 是 GPT／Gemini 的值時，必須等於現在的 provider 而且 accepted 是 true，否則 400。檔案裡讀到不合的組合 → 該用途改用該用途的 Claude 預設，不讓整份設定失效。
- 思考開關只對 Claude 有效；GPT／Gemini 固定 low，選了它們時開關停用並說明。
- 快取鍵本來就含模型代號，換 AI 不會拿到別家的舊譯文。

## 呼叫層（新檔）
- `ai-cli.js`：對外 `runAiJson(opts)`，參數與回傳形狀同 runClaudeJson（data、rawEnvelope、retried、durationMs），另支援 onText／onReset。共用：啟動、逾時、取消、輸出上限、只結束自己開的行程樹、格式錯重試一次、固定文字的錯誤碼。能沿用 claude.js 的 stripFence、killTree、JSON 檢查就 require，不複製。
- 接法：各模組現在是 `deps.runClaude || runClaudeJson…`；改成依 model 選：Claude 型號走原函式，其餘走 runAiJson。測試注入 deps.runClaude 照舊優先。提示、解析檢查、標記修補都不改。
- 提示一律走 stdin；系統提示寫成固定檔放在 Yakuru 自己的資料夾，裡面沒有使用者內容。
- 子行程環境：沿用 childEnv，另外拿掉 OPENAI_API_KEY、CODEX_API_KEY、GEMINI_API_KEY、GOOGLE_API_KEY、GOOGLE_APPLICATION_CREDENTIALS，避免走到使用者另外付費的金鑰。
- 不讀、不碰兩支 CLI 的登入檔。

### codex（ai-codex.js）
- 旗標整組寫成常數：--ephemeral、--ignore-user-config、--ignore-rules、--skip-git-repo-check、-s read-only、關掉各項功能、web_search="disabled"、project_doc_max_bytes=0、各 include_*=false（清單＝試驗用的 codex-flags.txt）。
- 型號表：執行時從使用者的 codex 型號快取取出要用的型號，拿掉 tool_mode、multi_agent_version、multi_agent_reasoning_effort、apply_patch_tool_type、experimental_supported_tools，寫到 Yakuru 自己的資料夾，用 model_catalog_json 指過去。快取不存在或沒有那個型號 → AI_MODEL_UNAVAILABLE，不改用別的型號、不用未處理的型號表。
- 自檢（不花額度）：對 127.0.0.1 隨機埠的假伺服器跑一次，看送出的請求，工具只准 request_user_input；多一個就不通過。假伺服器只收自己這次的隨機路徑，用完即關。codex 版本、型號表內容或旗標任一改變就重驗。
- 執行中：出現 agent_message、reasoning 以外的項目 → 結束行程、丟掉結果、回 ISOLATION_CHECK_FAILED。

### agy（ai-agy.js）
- 工作資料夾是 Yakuru 自己的空資料夾，裡面放 `.agents/agents/<名稱>.md`：tools: []、excludeDefaultComponents: true、subagent: false，內文＝系統提示。帶 --agent、--disable-slash-commands，輸入輸出都用 stream-json。
- init 的工具清單永遠列全部，不能當依據。能做的檢查：①init 的 agent 名稱要等於我們的，不等就丟掉；②執行中出現任何 tool 步驟 → 結束、丟掉結果、ISOLATION_CHECK_FAILED；③每個新版本第一次使用前跑一次試讀：請它讀一個隨機內容的測試檔，內容出現在回覆或有 tool 步驟就不通過（花一次很小的額度）。③通過不等於證明關好，所以啟用前要告知。
- agy 會自己更新：版本字串沿用 Claude 的做法定期重查，變了先重跑③才放行。

## 對話紀錄
- codex 帶 --ephemeral，不留對話檔。
- agy 每次都會留。拿到 init 的 conversation_id 就先記進 Yakuru 自己的待刪清單檔，這次呼叫結束後背景執行 `agy conversations clean <id> --yes`，成功才從清單拿掉；伺服器啟動時補刪清單裡剩下的。只刪清單上的編號，永遠不用 --older-than 這類範圍刪除。清除失敗不影響翻譯。
- 實作時先查清 clean 之後 history、brain、log 是否還留有原文；留得下來又刪不掉的，寫進啟用前的告知。

## 使用者看到的
- 「模型」分頁最上面加「使用哪個 AI」：Claude（預設）、GPT（ChatGPT 帳號）、Gemini（Antigravity）。每個用途的選單只列目前 AI 的模型，加上原有的 PLaMo、Google。
- 模型旁的說明（只寫量過或看過的）：Luna「約 4～8 秒；日文人名偶爾搞混」、Astra「約 4～8 秒；人名較準」、Helium「約 5～6 秒，Gemini 裡最快」、Carbon「約 8～9 秒」、Neon「最慢，約 10～14 秒」、Sonnet「約 2～3 秒；人名較準」、Haiku「短內容快；日文人名偶爾搞混」。註明是短文實測、會隨網路與內容變。Opus 沒量，不寫。
- 啟用前確認框（每個 AI 第一次，按確認才寫 accepted；取消就維持原本的 AI）：
  - GPT：用你的 ChatGPT 額度；網頁內容會送到 OpenAI；官方沒有明寫可不可以這樣用；要等整批翻完才出字。
  - Gemini：用你的 Antigravity 額度；內容會送到 Google，預設可能被拿去改進產品、員工可能看到，可在 Antigravity 設定關掉；條款禁止當成「單純的模型轉接」，翻譯算不算沒有明寫，違反可能被停用 Antigravity；Yakuru 會要求關掉工具，但沒辦法完全確認；每次會留對話紀錄，Yakuru 會刪掉自己產生的。附條款連結。
- 沒裝／沒登入：選單旁顯示狀態與做法（裝哪支、在終端機執行 codex login 或 agy login），附「重新檢查」。登入只由使用者做。檢查用 `codex login status`、`agy models`，不花翻譯額度。
- 沒裝／沒登入時翻譯：沿用現有「暫時改用 Google／PLaMo」與一次性提示，文案換成目前 AI 的名字。
- 等待：GPT 沒有逐段顯示，等待提示寫「GPT 會整批翻完再一起顯示」；Gemini 照現有逐段顯示。
- 額度與限流：AI_QUOTA「GPT／Gemini 的額度用完了，等重置或換一個 AI」、AI_RATE_LIMITED「請求太多，請稍後再試」、認不得的錯誤一律 AI_FAILED。都不自動換 AI、不自動重送；同一家 30 秒內再被限流就先不送新的（只擋新請求，不擋已完成的）。畫面不放 CLI 原文。
- 三語文案；懸浮球小面板的網頁模型選單同步（WEB_MODEL_LIST）。舊腳本不認得新值時只是選單不列，翻譯照走。

## 作品譯名（P7）
- 比對與放進提示的部分不綁引擎，GPT／Gemini 直接用。
- 「誰去查」：GPT 用 codex 查，另一組旗標只多開網路搜尋，自檢只准 request_user_input 與搜尋；和 P7 的 Claude 查詢同樣只送作品名。實測查得到、時間可接受才開；不行就關著並在設定頁說明。
- Gemini：開了搜尋就更無法確認其他工具有沒有關好，所以不讓它上網查。用 Gemini 又沒有 Claude 的人，這一版沒有自動查譯名，只能用已有的快取與人名對照表。設定頁寫明。
- 影片人名對照表（glossary.js）只是一般呼叫，跟著字幕的模型走。

## 步驟（實作與複核分開）
1. ai-cli.js、ai-codex.js、ai-agy.js、假的 codex／agy 測試程式、單元測試。
2. config.js（ai 鍵、換 AI、驗證）與 server.js（狀態、自檢、備援、錯誤碼、待刪清單）。
3. 五個模組與 glossary 的選擇點；P7 併進來後接譯名查詢。
4. settings.html（選 AI、說明、確認框、三語）與腳本（選單、提示）。
5. 真 CLI 各用途小量實跑；Edge 實看設定頁、網頁、反白、字幕（用測試埠與暫存設定）。

## 測試
- 沒選 AI：五個模組送出的提示、快取鍵、參數與改動前逐字相同。
- 隔離：codex 自檢多一個工具、型號表缺型號、版本改變；執行中冒出工具項目；agy agent 名稱不符、出現 tool 步驟、試讀洩漏 → 都不出譯文、行程結束。
- 換 AI：各用途存回與載入、Google／PLaMo 不動、沒同意 → 400、檔案組合不合時只退那一格。
- 沒裝、沒登入、額度、限流、逾時、取消、格式錯重試、輸出過大；錯誤與 log 不含原文。
- 待刪清單：只刪自己的編號、清除失敗留著、重啟補刪、沒拿到編號時不亂刪。
- 環境：子行程沒有那幾個金鑰變數；提示不在命令列。
- 降版：舊程式讀到新鍵與新模型值時的行為要先查清並寫進發佈說明。

## 不做什麼
API 金鑰直連（報告 A3 另外決定）；圖片與直播字幕；加速（預先開好行程）；自動在 AI 之間切換；代使用者安裝或登入；不改版本號。

## 風險與未知
- 條款不明，見確認框；公開發佈時每個使用者各自承擔，靠預設關閉與事前告知。
- 型號名稱與可用清單會隨帳號與版本變；對不到就明講，不偷換。
- codex 的關工具靠未公開保證的設定，更新後可能失效 → 自檢擋下，那段期間不能用。
- 額度用完的真實錯誤內容沒看過，先歸 AI_FAILED，拿到實例再分類。
