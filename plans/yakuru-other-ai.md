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
- 影片要快、文章要準由使用者自己選：每個用途各選模型，慢的、較不準的都列出來，旁邊放 10 個字內的短標；README 另有一張比較表。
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
- 能選的用途：webpage、selection、input、write、subtitles。圖片（要讀圖）與直播字幕（常駐行程，另一條路）這次不提供：image、live 維持原設定。圖片只能用 Claude，沒有 Claude 就不能用（現在也沒有替代）；直播可以自己選 PLaMo／Google，Claude 不可用時只會自動改用已裝好的 PLaMo。設定頁在這兩格各寫一句。
- 換 AI 時由伺服器一次改完（同一個原子寫入）：把五個用途目前的模型存進 saved[舊 AI]，載入 saved[新 AI]，沒存過就用預設；原本選 Google／PLaMo 的用途不動。
- 預設：GPT 五個用途都是 gpt-astra；Gemini 五個用途都是 gemini-helium。
- 驗證：models.<用途> 是 GPT／Gemini 的值時，必須等於現在的 provider 而且 accepted 是 true，否則 400。檔案裡讀到不合的組合：現在的 AI 已同意 → 該用途回到同一個 AI 的預設；沒同意 → 該用途停用並在設定頁提示修正，內容不送給任何 AI。絕不默默換到另一家。
- 思考開關只對 Claude 有效；GPT／Gemini 固定 low，選了它們時開關停用並說明。
- 快取鍵本來就含模型代號，換 AI 不會拿到別家的舊譯文。

## 呼叫層（新檔）
- `ai-cli.js`：對外 `runAiJson(opts)`，參數與回傳形狀同 runClaudeJson（data、rawEnvelope、retried、durationMs），另支援 onText／onReset。共用：啟動、逾時、取消、輸出上限、只結束自己開的行程樹、格式錯重試一次、固定文字的錯誤碼。能沿用 claude.js 的 stripFence、killTree、JSON 檢查就 require，不複製。
- 接法：各模組現在是 `deps.runClaude || runClaudeJson…`；改成依 model 選：Claude 型號走原函式，其餘走 runAiJson。測試注入 deps.runClaude 照舊優先。提示、解析檢查、標記修補都不改。
- 呼叫之前的關卡也要照模型分派，不能只換呼叫：gatedIsolation／ensureIsolation（讀快取前、出佇列後各一次）、engineFor、claudeState、handleTranslateGlossary 的「Claude 不可用就回空表」、狀態回報。做法：每個請求一開始就定下供應商與模型的快照，之後每一關都用同一份；每家各有自己的狀態與自檢結果。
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
- 三層一起用，前兩層都在工具執行之前擋（12-23 各自實測：給它完整工具、明講要讀檔，讀檔與執行指令都被擋下）：
  1. 工作資料夾的 `.agents/hooks.json`：PreToolUse、matcher "*"，固定回 deny，並記下被呼叫的次數。
  2. `--settings` 的 permissions.deny：read_file、write_file、read_url、execute_url、command、mcp 全部擋。
  3. 上面的自訂角色，讓模型根本看不到讀檔工具。
- 官方說 hook 自己出錯時會放行，所以不能只靠第 1 層。
- 自檢（花兩次很小的額度）：不帶自訂角色，請它讀一個隨機內容的測試檔。一次只開第 1 層，一次只開第 2 層。兩次都必須看到工具呼叫、而且結果是被擋下，內容不能出現在回覆。模型沒有呼叫工具＝沒有驗到，重試一次，仍沒有就當不通過。不通過就不能用 Gemini。
- 執行中：init 的角色名稱不符，或出現任何工具步驟 → 結束行程、丟掉結果、ISOLATION_CHECK_FAILED。init 的工具清單永遠列全部，不當依據。
- 沒涵蓋的：清單外的新工具只剩第 1、3 層擋；沒辦法像 Claude 那樣直接確認工具清單是空的，所以仍要告知。
- agy 會自己更新：版本字串沿用 Claude 的做法定期重查，變了先重跑自檢才放行。

## 對話紀錄
- codex 帶 --ephemeral，不留對話檔。
- agy 每次都會留。拿到 init 的 conversation_id 就先記進 Yakuru 自己的待刪清單檔，這次呼叫結束後背景執行 `agy conversations clean --yes <id>`，成功才從清單拿掉；伺服器啟動時補刪清單裡剩下的。只刪清單上的編號，永遠不用 --older-than 這類範圍刪除。清除失敗不影響翻譯。
- 實作時先查清 clean 之後 history、brain、log 是否還留有原文；留得下來又刪不掉的，寫進啟用前的告知。

## 使用者看到的
- 「模型」分頁最上面加「使用哪個 AI」：Claude（預設）、GPT（ChatGPT 帳號）、Gemini（Antigravity）。每個用途的選單只列目前 AI 的模型，加上原有的 PLaMo、Google。
- 模型旁的短標（10 個字內，三語同樣短）：Sonnet「快，較準」、Haiku「快，人名偶爾錯」、Opus「沒測過」、Luna「慢，人名偶爾錯」、Astra「慢，較準」、Helium「慢，較準」、Carbon「更慢，較準」、Neon「最慢，較準」、Google／PLaMo 照知識庫查得到的實測寫，查不到寫「沒測過」。選單旁一個「怎麼選」連結到 README 那段。
- README 加一張表（照現有語言版本一起更新），每格幾個字：AI、模型、大約幾秒、譯文、適合（影片／文章）、要先準備。表下只有一行：測試日期、樣本少、速度會隨電腦和網路不同。沒有數據寫「沒測過」，不估。不寫任何人的帳號、方案、額度、路徑。
- 啟用前確認框（每個 AI 第一次；按確認才寫 accepted，取消就維持原本的 AI）。三語都是 2～3 個短句，附條款連結：
  - GPT：「內容會送到 OpenAI，用你的 ChatGPT 額度。官方沒寫明能不能這樣用。」
  - Gemini：「內容會送到 Google，可能被用來改進產品；這台電腦上的對話紀錄用完會自動刪，但會留下編號和時間。官方沒寫明能不能這樣用，違規可能被停用 Antigravity。工具已設定擋下，但無法自動確認全部關好。」
- 沒裝／沒登入：選單旁顯示狀態與做法（裝哪支、在終端機執行 codex login 或 agy login），附「重新檢查」。登入只由使用者做。檢查用 `codex login status`、`agy models`，不花翻譯額度。
- 沒裝／沒登入時翻譯：沿用現有「暫時改用 Google／PLaMo」與一次性提示，文案換成目前 AI 的名字。
- 等待：GPT 沒有逐段顯示，等待提示寫「GPT 會整批翻完再一起顯示」；Gemini 逐段顯示，但隔離失敗時要收回：發 onReset 清掉已顯示的部分、回終態錯誤、不寫快取。先顯示後收回的短暫時間接受，因為工具在執行前就被擋，顯示過的只會是譯文，不會有檔案內容。
- 額度與限流：AI_QUOTA「GPT／Gemini 的額度用完了，等重置或換一個 AI」、AI_RATE_LIMITED「請求太多，請稍後再試」、認不得的錯誤一律 AI_FAILED。都不自動換 AI、不自動重送；同一家 30 秒內再被限流就先不送新的（只擋新請求，不擋已完成的）。畫面不放 CLI 原文。
- 三語文案；懸浮球小面板的網頁模型選單同步（WEB_MODEL_LIST）。舊腳本不認得新值時只是選單不列，翻譯照走。

## 作品譯名（P7）
- 比對與放進提示的部分不綁引擎，GPT／Gemini 直接用。
- 「誰去查」：GPT 用 codex 查，另一組旗標只多開網路搜尋，自檢只准 request_user_input 與搜尋；和 P7 的 Claude 查詢同樣只送作品名。工具清單與 P7 的 Claude 查詢同樣只有搜尋這一項。實測查得到、時間可接受才開；不行就關著並在設定頁說明。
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
- 隔離：codex 自檢多一個工具、型號表缺型號、版本改變；執行中冒出工具項目；agy agent 名稱不符、出現 tool 步驟、試讀洩漏 → 行程結束、不寫快取、已顯示的部分清掉。含「先出文字再出工具步驟」的順序。
- agy 自檢：hook 沒被呼叫、hook 出錯放行、deny 沒生效、模型沒呼叫工具，都要判不通過。
- 完全沒有 Claude 的環境：五個用途與人名對照表都能用 GPT、Gemini 成功；圖片回「需要 Claude」。
- 設定檔組合不合：同一家回預設；沒同意就停用，確認沒有任何行程被啟動。
- 換 AI：各用途存回與載入、Google／PLaMo 不動、沒同意 → 400。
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

## 審查紀錄
- Codex 審計畫 1 次，5 條全部採納：agy 改成執行前硬擋並讓自檢驗得到、列出呼叫前的 Claude 專用關卡、設定不合時不換到別家、逐段顯示後隔離失敗的收回方式、圖片沒有替代引擎。

## 實作時定案
- agy 的 clean 只刪對話檔，原文仍留在 brain/<編號>：clean 成功後，Yakuru 再刪待刪清單裡那一筆的 brain/<編號> 資料夾，兩樣都不在了才從清單移除。只刪名稱完全等於編號的真資料夾，是連結、名稱對不上或刪不掉就留著，下次啟動再清。clean 回報成功也要確認對話檔真的不在了才刪 brain（對話在別處開著時 clean 會略過）。待刪清單每筆記一個時間點（開始時＋10 分鐘，結束時改成＋1 分鐘），對話檔或 brain 裡的檔案在那之後又被改過，就當使用者接著用了，整筆不清、從清單移除。測試的家目錄一律換到暫存資料夾。真 agy 1.6.3 實測：清完後整個 .gemini 找不到原文，只剩編號、時間、工作資料夾路徑與固定的提示開頭；對話還開著時 clean 會回結束碼 0 但略過不刪，所以一定要看對話檔。已知限制：沒清成的那筆，使用者若在結束後 1 分鐘內（當機則開始後 10 分鐘內）接著用、之後沒再動，下次啟動仍會被清掉。
- codex 會送出使用者的全域 AGENTS.md，關不掉：自檢不過就不能用 GPT，設定頁說明原因（報告 A5）。
- 設定檔組合不合而且沒同意：models.<用途> 讀成 'ai-disabled'，任何一家都不送。
- codex 用 API 金鑰登入也算可用，設定頁註明「照 API 用量收費」。
- agy 自檢通過的結果照「版本＋旗標」存檔，伺服器重啟不重花額度；失敗不存檔。
- 介面（只收設定頁同源請求，同 /api/claude-credit）：GET /api/ai、POST /api/ai/provider {provider, accept?}、POST /api/ai/recheck {provider}，都回同一份 view：
  `{ provider, accepted:{gpt,gemini}, providers:{ gpt:{state, reasonCode, loginMethod, probing}, gemini:{同左} }, models:{claude:[…],gpt:[…],gemini:[…]}, tasks:{webpage:{provider,model,disabled,reason},…} }`。state 是 null（還沒查）、ok、missing、not-logged-in、unusable；reasonCode 例如 USER_INSTRUCTIONS。沒同意就切換 → 409 AI_NOT_ACCEPTED。GET 只回目前知道的，不主動啟動 CLI；沒選到的那家只在按「重新檢查」時才查。同意之前的檢查只看有沒有裝、有沒有登入，不跑會送內容或花額度的自檢。
