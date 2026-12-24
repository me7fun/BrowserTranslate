# Yakuru：Claude 可選「贈送的 API 額度」或「月費」（P8）

Claude 自己寫（Antigravity 上一個工項逾時，這次不試）。

## 目標
設定頁一個勾選。勾了：每次 Claude 呼叫的子行程帶使用者自己貼的 API 金鑰，扣每月贈送的 API 額度；沒勾：照舊用月費，子行程環境裡一定沒有金鑰。額度用完自動取消勾選、改月費重送那一批、提示一次。

## 既有知識
- integrations/claude-cli-headless-isolation：隔離旗標與自檢不動；提示放 stdin；秘密不放命令列。
- pitfalls/json-parse-error-quotes-input（JSON.parse 錯誤訊息會夾帶輸入）：讀金鑰檔、請求內容失敗一律用固定文字；測外洩的標記要短、放出錯處。
- plans/yakuru-work-terms.md：認作品、上網查兩種呼叫都走 runAttempts，費用在 rawEnvelope.total_cost_usd。
- 沒有以前試過 API 金鑰的紀錄。
- 官方：support.claude.com/en/articles/17154008 寫明自己用 API 金鑰跑 claude -p 算 Agent SDK 用量、扣贈送額度；用登入帳號跑扣月費方案。platform.claude.com/docs/en/about-claude/api-credits-for-subscribers：Max US$100、Ultra US$200、Team 每席 20／100（整組共用、上限 500）；Free／Pro／Enterprise 沒有；跟帳單週期發、期末到期、不累積；金額與到期日在 platform.claude.com/spending/billing 的 Promotional credits；先扣贈送、再扣自己買的；自動加值只看自己買的餘額。沒有查餘額的介面。
- 官方 code.claude.com/docs/en/authentication：-p 模式有 ANTHROPIC_API_KEY 就一定用它；ANTHROPIC_AUTH_TOKEN 與 CLAUDE_CODE_USE_BEDROCK／VERTEX／FOUNDRY 排在它前面。

## 實測（claude 2.1.357，假伺服器＋假金鑰）
- 額度不足（API 回 400「Your credit balance is too low to access…」）：1.3 秒內結束，外殼 is_error=true、api_error_status=400、api_error_type=invalid_request_error、result 恰好是「Credit balance is too low」；結束碼 1；串流另有 assistant.error=billing_error。
- 402：result「API Error: 402 …」、api_error_type=billing_error（不是額度不足）。403：api_error_type=permission_error。自設花費上限：400「You have reached your specified API usage limits…」。都立刻結束。
- 401 金鑰無效：不限制重試時 CLI 自己一直試，60 秒還沒結束。帶 CLAUDE_CODE_MAX_RETRIES=1 後 1.6 秒結束：api_error_status=401、api_error_type=authentication_error。429（rate_limit_error）、529（overloaded_error）、連不上（api_error_status=null、api_error=connection_failed）也都 2 秒內結束。金鑰模式固定帶 CLAUDE_CODE_MAX_RETRIES=2，月費模式不動。
- 費用：每次呼叫 total_cost_usd；常駐行程（直播）是「累計」，要減掉上一次。失敗時是 0。
- 金鑰沒出現在 stdout、stderr，也沒寫進設定資料夾。CLI 另送一個 HEAD /api/hello，不帶金鑰。
- claude auth status 在本機有 subscriptionType=max、planTier=max_20x。

## 做法
1. 新檔 yakuru/claude-credit.js（createClaudeCredit）：狀態檔 <資料位置>/claude-credit.json，和 config.json 分開（系統匣更新前只備份 config.json，所以不會進備份）；加進 .gitignore 與 make-release 的「不可以有」檢查。不改 config.js：PUT /api/settings 遇到不認得的鍵本來就 400，所以存檔、套用設定碰不到勾選。
   內容：金鑰密文、末四碼、enabled、期初日、到期日、額度金額、已用、低額提醒過沒、最近一次自動取消的紀錄（時間、原因代碼）。
2. 金鑰保護：Windows DPAPI（CurrentUser）加密，用 powershell.exe 固定指令、金鑰走 stdin，不進命令列。解開後只留在伺服器記憶體。非 Windows 或加密失敗→不存、回錯誤，不退回明文。解不開（換電腦、換帳號）→ 當成沒有金鑰、取消勾選。同一個 Windows 帳號的其他程式擋不住，計畫與設定頁說明照實寫。
3. 介面（全部只收設定頁同源請求 security.isSameOriginPage；帶通行碼也不行，所以網頁與油猴腳本讀不到）：
   GET /api/claude-credit → enabled、hasKey、last4、已用、額度、估計剩餘、期初日、到期日、方案狀態、紀錄、最近一次 API 錯誤代碼。
   POST …/key {key}（只收 sk-ant- 開頭、英數底線連字號、20～256 字；sk-ant-admin、sk-ant-oat 拒絕；換金鑰＝取消勾選）、POST …/clear（刪金鑰並取消勾選）、POST …/enable {confirmed:true}（沒金鑰或方案明確不符 → 409）、POST …/disable、POST …/period {amountUsd?, expiresOn?, restart?}。
   完整金鑰任何回應都不回；設定的 GET／PUT、status 都不含這些欄位。
4. childEnv：永遠先拿掉繼承來的 ANTHROPIC_API_KEY（大小寫不分）。extra 帶金鑰時再拿掉繼承來的 ANTHROPIC_AUTH_TOKEN、ANTHROPIC_BASE_URL、ANTHROPIC_CUSTOM_HEADERS、ANTHROPIC_PROFILE、CLAUDE_CODE_OAUTH_TOKEN、CLAUDE_CODE_USE_*（免得金鑰送到別處或沒用到金鑰）。自檢、版本、登入檢查不帶金鑰。
   存過金鑰的人（hasKey）走月費時（沒勾、或用完重送），另外拿掉繼承來的 ANTHROPIC_AUTH_TOKEN、ANTHROPIC_PROFILE、CLAUDE_CODE_USE_*，確保真的是月費；沒存過金鑰的人只拿掉 ANTHROPIC_API_KEY，不動公司閘道等既有設定。做法：childEnv 的 extra 值是 undefined＝刪掉那個變數（大小寫不分）；測試注入的 env 優先。
   登入狀態：勾著而且有金鑰時，server.js 判斷「能不能用 Claude」把 not-logged-in 當成可用（隔離檢查照舊）；用完改月費而訂閱沒登入 → 既有的 CLAUDE_NOT_LOGGED_IN 與備援流程。
5. claudeOptions.billing（= credit）經各模組原樣展開到 runAttempts：每次嘗試 billing.lease() → null（月費）或 {env, gen}；結果出來 billing.addCost(gen, total_cost_usd)（格式重試、出錯的那次也算）；錯誤外殼是額度不足 → billing.exhausted(gen) → 同一批用月費重送一次（不佔格式重試、沿用同一個期限）。月費那次不再換回。沒有 billing（測試、工具）＝行為照舊。
   直播 live-claude.js 自己開行程：同樣 lease；gen 變了就退掉舊行程；費用取累計差額；用完時換月費行程重送那一句一次。
   預熱池：勾選、取消、換金鑰、用完時把閒置行程全部收掉（帶舊金鑰的不能再被拿去用）；取出時環境不同本來就不會共用。
6. 判斷用完要保守：只有 is_error 而且 result 以「Credit balance is too low」／「Credit balance too low」開頭，或含官方那句「Your credit balance is too low to access the Anthropic API」。402、403、401、429、529、自設上限、斷線、逾時都不取消勾選，各有固定文字的原因（訊息裡不放 CLI 原文）。
   同時多批失敗：gen 相同的第一個才動作，其餘只重送；使用者之後換金鑰再勾（gen 不同），舊的失敗不影響。
7. 期與金額：到期日由使用者照 Console 填（可不填）。有填：過了那天就把已用歸零、到期日照原始帳單日（anchorDay）往後推到未來（月底夾住但不漂移、可一次跨多月）、低額提醒重設，並標「新一期，額度有沒有進來請到 Console 確認」直到使用者按過確認或改過金額；沒填：從第一次勾選那天一直累加，畫面寫「從 X 日起算」，有「從今天重新計算」鈕。額度金額：方案 max_20x／ultra 預填 200（依據：使用者帳號 planTier=max_20x，Console 顯示「API credit (Ultra)」US$200）、max_5x 預填 100，其他由使用者填；可改（先前在別處用掉的，填 Console 上看到的剩餘）；換期時改回方案金額。估計剩餘＝額度－已用，最低 0，標明估計、不含別的程式用掉的。用完後不顯示估計剩餘，直到改金額、重新計算、換期或重新勾選、換或清除金鑰。
8. 提醒：剩 10% 以下每期一次、用完一次。伺服器放一筆待送通知；腳本在網頁可見時的功能請求帶 X-Yakuru-Caps: credit-notice，回應標頭 X-Yakuru-Notice 給一次後就清掉（先到的那個可見網頁顯示一次 toast）。舊腳本不帶、也就不會吃掉通知。設定頁一律留一行（時間與原因）。
9. 設定頁：Claude 相關的分頁加一張卡（三語）。打勾先不變、跳自製確認框（先到 Console 帳單頁看剩餘、確認沒有儲值、沒開自動加值、也不是簽約後付帳單的組織；否則用完會繼續扣錢而且不會有通知；附連結）；按確認才送 enable，取消或 Esc 維持不勾；勾選狀態只照伺服器回的畫。方案不符停用並說明；讀不到只寫一行說明、可以勾。方案不符時已經勾著的不強制取消（已領的額度到期前仍可用）。
10. 方案：checkLogin 多回 plan（subscriptionType、planTier）。明確不符＝free、pro、enterprise；其他認不得的都當讀不到。

## 不做什麼
不查餘額、不驗金鑰（不為了驗證花錢）、不自動勾回、不改版本號、不做非 Windows 的金鑰保存。

## 測試
childEnv 兩種模式；額度不足三種路（一般、快速／預熱、串流、圖片、上網查）各重送一次；多批同時只通知一次；401／402／403／429／529／自設上限／逾時不取消；換金鑰後舊失敗無效；費用累加與直播差額；換期；設定 API 不能勾、不能讀；帶通行碼讀 credit → 403；金鑰不在 log、錯誤、config.json、狀態檔、回應（短標記）；清除＝取消勾選；設定頁確認框；腳本 toast 一次。既有測試：code-rules、settings-i18n、script-version-http、security-and-api。

## 風險與未知
- 真金鑰是否真的扣到贈送額度只有使用者驗得到（T）。
- 逾時、取消的呼叫沒有費用數字，已用會略少算。
- 原本靠系統環境變數 ANTHROPIC_API_KEY 用 Claude Code 的人，之後 Yakuru 不會用那把金鑰。

## 審查紀錄
- Codex 審計畫 1 次：5 條。採納：月費要排除其他計費來源（只對存過金鑰的人）、登入狀態閘門、確認框加後付帳單、換期不宣稱額度已進來與帳單日不漂移。max_20x＝200 有使用者帳號的實際截圖為據，保留並寫明依據，金額可改。
- Codex 審全部改動 1 次：2 條，都成立、已修（期間存檔失敗沒還原已用金額、改金額後舊的剩一成通知還在）。修正由獨立代理複核，沒有新問題。

## 實作補充（動工前定案）
- 繼承來的 ANTHROPIC_API_KEY 一律拿掉（使用者派工明寫：沒勾時子行程環境裡沒有它）；報告列為副作用。
- 錯誤分類是一個函式 classifyApiError(envelope)，在三處的通用分支之前呼叫：interpretExit（結束碼 1）、interpretStreamExit（結束碼 1）、interpretEnvelope（is_error，快速／上網查提早結算與直播走這裡）；每條路各一個測試。只有金鑰模式才換成固定文字的原因，月費模式的訊息照舊逐字不變。
- 重試上限固定 CLAUDE_CODE_MAX_RETRIES=1（實測值）。
- 狀態檔路徑用 path.dirname(configPath)。DPAPI 加解密可注入，整套測試只留一個真的 PowerShell 來回。
- 方案不符只擋「打勾」；取消勾選與清除金鑰永遠可用。
- X-Yakuru-Notice 只放 ASCII 代碼（credit-exhausted、credit-low），文字由腳本查三語表。
- 登入狀態只加一個判斷式（勾著且有金鑰 → not-logged-in 當可用），engineFor、gatedIsolation、glossary 共用，網頁翻譯不能因此被換成 Google。
- 畫面驗收：暫存 config.json 的 claude.command 指向 test-fixtures/fake-claude.js（要過自檢與登入檢查），假程式回實測到的外殼，並只記「有沒有金鑰變數」的布林值；不用真 CLI，免得月費重送扣到真的月費、或打到真的 API。
- 金鑰模式下上網查（WebSearch）能不能用、費用有沒有算進去，只有真金鑰驗得到：寫進報告「還沒驗」與 T1 步驟。
- 省掉 CLI 附的環境說明（約 430 token、照快取寫入價計費，約佔一頁花費兩成）：用額度的那次嘗試多帶 --bare，隔離旗標整組照舊。--bare 只吃 API 金鑰、不讀月費登入，所以旗標改成每次嘗試各自決定：沒勾、用完改月費重送、上網查作品譯名、直播都不帶。
  要先過 --bare 自己的隔離自檢才用：server.js 在主要自檢通過後，額度勾著時驗文字與 stream-json 兩種輸入（子行程不帶金鑰），兩種都過，額度的 lease 才多帶 bare: true。啟動、勾選、CLI 版本變更時各驗一次；不擋翻譯，還沒驗完、沒過、出錯都照原本旗標跑，只記一行代碼。重驗時先當作沒過，過期的結果作廢；通過時收掉預熱池裡沒帶 --bare 的閒置行程。
- 網頁翻譯同時送好幾批時，提示快取還沒建好，每批各付一次寫入價（實測 Sonnet 同時 4 批全付；先送 1 批再送 3 批，後 3 批都讀到快取）。yakuru/cache-gate.js：同一組（模型＋完整系統提示＋lease.gen＋有沒有帶 --bare）先送一批，看到它的回應開始（串流的 message_start，或最早的內容事件）就放行其餘；第一批沒開始就失敗，同組在有人開始前都不再等。只在用額度、不是 Haiku、網頁翻譯的第一次嘗試才等；格式重試、改月費重送、補翻、其他功能都不等。
  有效期照官方從送出起算 5 分鐘，記 4.5 分鐘，每批開始時延長。第一批失敗、逾時、中止、額度用完就立刻放行；另有 8 秒保底，從第一批送出起算，晚到的不重新等滿。等完重新拿 lease、才取預熱行程；等待不算進這批與補翻的時限。每台伺服器一份狀態。等待的批次占著並行名額，名額占滿時排在後面的字幕、詞彙表會多等到第一批開始回應為止（上限 8 秒）；視窗內的網頁批也會占加急名額，所以反白、輸入框、寫作、圖片也可能多等，上限相同。

## 分段（依序，一次一段，實作與複核分開）
1. claude.js（childEnv、classifyApiError、runAttempts 的 billing、checkLogin 的 plan）＋ claude-credit.js ＋ fake-claude.js 的新情境 ＋ 單元測試 ＋ .gitignore、make-release 檢查。
2. server.js（路由、billing 接線、登入判斷、通知標頭、關機存檔）＋ live-claude.js ＋ claude-pool.js（flush）＋ 測試。
3. settings.html（卡片、確認框、三語）＋ translate.user.js（標頭、toast）＋ 測試。

## 畫面文字（使用者要求寫短）
只管這次新增的文字，原本的說明不動。說明最多兩句，三語都照這個長度；中文定稿：
- 勾選：「使用贈送的 API 額度」；說明：「Claude 翻譯改扣每月贈送的 API 額度，用完自動改回月費。」
- 確認框：「請先到帳單頁看剩餘額度。」「確認沒有儲值、沒開自動加值，也不是後付帳單，否則用完會繼續扣錢，也不會通知。」＋帳單頁連結＋「確認勾選」「取消」。
- 金額：「這期已用約 US$X，估計剩 US$Y」；小字：「估計值，不含其他程式用掉的。」
- 剩一成：「API 額度估計剩不到一成」。用完：「API 額度已用完，已改用月費」；設定頁那行另加時間。
- 方案不符：「目前方案沒有贈送 API 額度。」讀不到：「讀不到方案，請自行確認有沒有額度。」
- 換期：「新的一期，請到帳單頁確認額度已進來。」
