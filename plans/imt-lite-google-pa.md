# imt-lite Google 翻譯端點切換（translate-pa）實作計畫

> Antigravity CLI 規劃草案（codex-dispatch plan-architect）。conversation：d77c5e82-30d8-4334-857e-78c2f983152e；產出：2026-12-10T05:20:42.869Z；耗時 327s。
> 草案僅供 Claude 審閱修訂，並需經 Codex plan-review 後才作為實作依據。
> 需求：需求：imt-lite 的 Google 翻譯引擎換端點（只動 imt-lite/ 底下）。 目標 1. 主要端點改成 Google 網頁翻譯元件用的那一條：POST https://translate-pa.googleapis.com/v1/translateHtml，header content-type: application/json+protobuf 與 x-goog-api-key…

> Claude 修訂（2026-12-10）：草案由 Antigravity 產出；Claude 加了下面「定案」一節（改掉熔斷的做法、補上動手前量測、補上和 0.15.40 的銜接），其餘照草案，待獨立審查後再修訂。

## 定案（獨立審查後，Claude 裁決；和下面草案衝突時以本節為準）

使用者 2026-12-10 的決定：公開金鑰端點當主要、失敗自動退回現在的免費端點；Google 翻譯固定用這把公開金鑰、不開放使用者自己填（官方金鑰欄位與相關程式拿掉）；金鑰先直接寫在程式裡推送，GitHub 擋推送的話改成執行時去 Google 的公開程式抓。

下面草案裡凡是寫「三態熔斷器／closed／open／half-open／PA_FAIL_THRESHOLD／PA_PROBE_CHUNKS」的地方一律作廢（步驟 1 第 3 點與對應測試已刪）。

### 1. 主端點失敗後怎麼辦（取代草案的熔斷器）

主端點恢復了沒有，除了再試一次之外沒有別的狀態可以看，所以這裡用時間，而且只用一個：

- **主端點冷卻**：translator 層一個時間點 `paCoolUntil`，做法和免費端點現有的 429 冷卻相同，長度沿用同一個常數（`RATE_LIMIT_COOLDOWN_MS`，30 秒）。主端點進冷卻時（條件見下面「端點層級的失敗」）設成現在＋冷卻長度；冷卻期間所有塊直接走免費端點、不試主端點。
- **冷卻結束後只放一塊去試**：translator 層一個旗標 `paProbing`。冷卻已過、而上一次主端點結果是失敗時，下一塊要試主端點前先看旗標：沒人在試 → 立旗標、去試；有人在試 → 這一塊直接走免費端點。試成功 → 之後各塊照常走主端點；試失敗（任何端點層級的失敗）→ 立刻重新進冷卻。**認領與釋放的規則**：拿到並行名額（`acquire`）之後才決定走哪條路；「檢查旗標＋立旗標」在同一段同步程式裡做完；用 `finally` 釋放，成功、失敗、取消、關機、逾時都要放掉。
- **端點層級的失敗**（不管哪一種，這一塊都退回免費端點一次）分兩種：
  - **一次就進冷卻**：HTTP 429；**金鑰或權限被拒**（不管狀態碼是多少，看錯誤內文的 reason／status 欄位判斷；reason 白名單裡的限流原因也算；實測金鑰錯是 400＋`API_KEY_INVALID`，見「動手前量測」）；下一點的「單次嘗試超過上限」（上限不低於 `PA_ATTEMPT_FLOOR_MS` 時）；冷卻過後去試的那一塊的任何端點層級失敗。
  - **連續兩次才進冷卻**（`PA_FAIL_STREAK`）：HTTP 5xx 與其他非預期的非 200（例如 401、403、404 而沒有金鑰／權限原因）；連不上／讀回應出錯；回應不是預期形狀或筆數不符。這個端點會偶發單發的 5xx、下一次請求就正常，一次就停用 30 秒太傷。做法：一個連續失敗計數 `paFailStreak`，這類失敗「算數」（見下面「晚回來的結果不改狀態」）時加一，到 2 才進冷卻；主端點任何一次成功回來就歸零（不必符合「能標成恢復」的條件），進冷卻時也歸零。
- **只和這一塊內容有關的失敗**（不進冷卻、不加計數、這一塊退回免費端點一次）：HTTP 400／413／414 且不是金鑰／權限原因；下一點的上限被剩餘時間壓短時的逾時。
- **主端點單次嘗試的時間上限**：主端點卡住不回時，光靠整次呼叫的期限會等到整個逾時、而且不會退回。所以主端點每次嘗試另外設上限＝`min(PA_ATTEMPT_MS, 這次呼叫剩下時間的一半)`，超過就用剩下的時間退回免費端點；上限不低於 `PA_ATTEMPT_FLOOR_MS`（2.5 秒，實測最慢 470 ms 的 5 倍取整）時的逾時算端點層級的失敗，上限被剩餘時間壓到低於它時的逾時只和這一塊有關（不進冷卻）。已知的取捨：整次時限低於 5 秒（設定的網頁翻譯時限 1～4 秒，預設 60）時上限一定低於 2.5 秒，主端點卡住也不會進冷卻——上限這麼短時分不出卡住和只是慢，不處理。`PA_ATTEMPT_MS` 的值在「動手前量測」之後定：不低於量到最慢一次回應時間的 5 倍、也不低於 5 秒；把量到的數字和定下的值寫在常數旁的註解。
- **晚回來的結果不改狀態**：一個世代計數在每次真的進冷卻時加一，每個主端點請求記下送出時的世代與遞增的送出序號。成功只有在它是試探、或送出後沒進過冷卻時才算恢復，否則只用譯文；端點層級的失敗只有在它是試探、或送出後沒進過冷卻而且沒有比它晚送的請求已成功回來時才算數（進冷卻或加連續失敗計數），否則只退回這一塊。
- **不退回的情況**：使用者取消、伺服器關機、整次呼叫的期限到了——照現在往外丟，不動冷卻、但要釋放 `paProbing`。
- **免費端點自己的 429 冷卻**：只在「這一塊正要送免費端點」的那一刻檢查（直接走與退回兩條路都一樣），不可以擋住主端點的嘗試。現在 `runBatch` 開頭那個整批先擋的檢查要跟著改。
- **紀錄**：主端點進冷卻、恢復時各記一行（狀態改變才記），不要每一塊失敗都記一行警告。

### 2. 同一塊只退回一次

照草案。退回時用的是同一個期限剩下的時間。

### 3. 動手前先量主端點（真的打 Google，合計 40 次請求以內）

結果（請求次數、每種情況實際回來的原文例子、回應時間）記在本檔「計畫審查紀錄」下面新增的「動手前量測」小節。**下面有任何一項顯示 `fromHtml` 需要放寬才能用、或 `translate="no"` 不被尊重，就停下來回報，不要硬做**（`fromHtml` 也被本機模型路徑使用）。在量完之前，實作不可以把這些寫死：回應每一項是字串還是陣列、巢狀幾層、第二個陣列有沒有、實體的寫法、標籤與屬性的寫法、`<br>` 的寫法、空白怎麼處理、金鑰有問題時的狀態碼。

- 正式格式：`<a i=1>…</a>`、`<a i=2 translate="no">…</a>`、`<br>`、跳脫過的 `&lt;`／`&amp;`；回來的標籤、屬性、實體寫法 `fromHtml` 解不解得開。
- `translate="no"` 的單位內容有沒有被改。
- 一次 1 段、一次多段、含空字串：回應形狀與筆數；回應是不是純 JSON（前面有沒有多的字）。
- 純文字段落（沒有標籤）：前後空白、連續空白、tab、換行（`<br>`）回來變成什麼。
- 已經是目標語言的段落。
- sl=zh-CN、tl=zh-TW（簡轉繁那一輪）。
- 一塊 1800 字、50 段（現在的上限）收不收。
- 同時送 2～4 個請求。
- 用一把故意寫錯的金鑰送一次：記下狀態碼與錯誤內文的欄位（不要記金鑰本身）。
- 每次請求的回應時間（定 `PA_ATTEMPT_MS` 用）。
- 這只確認「格式走得通」。行內標籤放錯位置的比例不在這次範圍。

### 4. 和 0.15.40 的銜接

`toHtml(text, asIs)` 已經會輸出 `translate="no"`；`translateWebpageGoogle` 三處呼叫 `translateBatch`（主翻譯、簡轉繁、切片重送）都走新的主端點＋退回；`asIs` 的判定、`asIs=` 紀錄欄位不動。行號以現在的 main（33f63e1）為準：`translateWebpageGoogle` 約 L1276–1499、讀金鑰 L1314、三處呼叫 L1350／L1385／L1450、摘要行 L1482／L1488。腳本已經是 0.15.40，這次不動腳本、不升版本號。

### 5. 純文字段落也改送 html

主端點只收 html，所以把「帶標記走 html、純文字走 text」兩組併成一組（簡轉繁那一輪也跟著全走 html）。

- 例外：純文字段落裡本來就有 `⟦` 或 `⟧` 字元的（驗證允許），`fromHtml` 會回 null；這種段落照舊走免費端點的 text 格式，不進合併的那一組。
- 自動測試只能鎖住本機的轉換（`toHtml`／`fromHtml` 來回：換行、`& < >`、原文裡字面上的實體、空白）；Google 對連續空白做了什麼，靠「動手前量測」與真機看。
- 舊快取照樣命中（快取鍵不含格式與端點），不用清。
- `translateBatch` 的 `format: 'text'` 路徑與它現有的測試保留不動（上面的例外在用）；不為它新增測試或統計。

### 6. 金鑰

寫成 `google-translate.js` 的常數並匯出給測試用；實作時從 `docs/wip/imt-reference/` 的參考腳本取（regex `publicKey\|\|"(AIza[0-9A-Za-z_-]+)"`；那個資料夾不進 git、只有這台有）。不寫進紀錄、錯誤訊息、計畫檔、回報。測試比對 header 時用 `assert.ok(h === PA_API_KEY)` 這種只回真假的寫法（`deepEqual` 失敗時會把值印出來）；另加一條測試：各種失敗情況下，紀錄行與錯誤訊息裡都找不到這個常數。

### 7. 拿掉使用者自填金鑰、舊設定相容、設定頁清理

照草案（步驟 3、4），補上草案漏掉的殘留：`google-translate.js` 檔頭註解 L11–13、`coolUntil.official`（L114）、選項註解 L225–226、只有官方端點會用到的 `noRetry` 分支（L285）與紀錄欄位 `reason=`（L284，精簡版分類器若仍要記 reason 就留著）；`webpage.js` 註解 L1238、L1245、L1352–1353（行號是 0.15.39 時的，以內容為準）；`config.js` 註解 L183–184、L232–233。`enqueue` 裡多的那一行 `delete safePatch.google` 不用加（`validateSettings` 已經會刪）。舊 `config.json` 裡的 `google` 區塊在下一次存設定時清掉，載入時不改寫檔案。

### 8. 紀錄欄位

`ep=` 與 `epFallback=` 加在兩條摘要行的**最後面**（`cached=`／`result=` 之後），不要插在 `misses=` 附近（現有測試用正規式比對相鄰欄位）。三個計數都是 0（全部命中快取）時不寫 `ep=`。單塊警告行不要用 `fallback=` 這個名字（和「退回原文的段數」撞名），用 `next=free`。

### 9. 測試清單更正（以現在的 main 為準）

- `test/google-translate.test.js` L179–258 不能整段刪：裡面有免費端點 html 模式（約 L183）與 `sourceLang`（約 L248）的測試，退回的路要靠它們，保留並改寫；只刪官方金鑰的。
- `test/webpage-google-pieces.test.js` 約 L75 斷言的是 `calls.length === 3`，替身（約 L137）用 `opts.format !== 'html'` 分支，要跟著改。
- `test/webpage-google.test.js` 約 L211–212、L267 斷言簡轉繁那一輪用 `format: 'text'`，要改。
- `test/webpage-inline.test.js` 約 L636–645（斷言格式是 `['html','text']`）、L809–813，以及 `test/webpage-loop.test.js` 約 L95–98：替身對每個 html 項目回同一個帶標籤的字串，純文字併進 html 之後預期會變，要改。
- `test/config.test.js` 現在沒有 Google 的斷言，相容測試全是新增。
- 新增：主端點永遠不回應、免費端點有回 → 這次呼叫成功且只退回一次；金鑰被拒（照量到的狀態碼與內文）→ 進冷卻；冷卻中不試主端點；冷卻過後只有一塊去試（兩個呼叫同時開始也只有一個主端點請求）；去試的那一塊在排隊時、在送出後被取消 → 旗標有放掉、下一次呼叫會再試；免費端點在冷卻時主端點照樣可以試。
- 新增一條走 HTTP 的測試（用伺服器的 `googleFetch` 掛鉤）：摘要行出現 `ep=` 與 `epFallback=`。

### 10. 驗收

- 自動測試全過。
- 真機（使用者的 Edge）截圖：設定頁「模型」分頁，三種介面語言各一張，Google 那一塊沒有金鑰欄位、沒有破版、改別的設定存得進去。
- 翻譯要用**以前沒用 Google 翻過的頁面**（舊頁面會全部命中快取、根本不會打到新端點），每一頁的摘要行要同時看到 `misses` 大於 0 與 `ep=pa`：一個有行內程式碼的技術文件頁、一個日文商業頁、一個純文字多的英文頁；再回頭看 docs.python.org controlflow 與 react.dev「Thinking in React」畫面沒有變差（這兩頁多半命中快取，只當回歸）。
- 人為讓主端點失敗一次（用假的金鑰或錯的網址起一個**另外的暫時實例**，不要動正在跑的 8787），確認頁面照樣翻得出來、摘要行出現 `epFallback=`、紀錄有一行「主端點進冷卻」。


## 目標

1. **切換主要端點為 Google 網頁翻譯元件端點**：在 `imt-lite/google-translate.js` 將主要端點改為 `POST https://translate-pa.googleapis.com/v1/translateHtml`，標頭帶 `content-type: application/json+protobuf` 與 `x-goog-api-key`（金鑰寫成 `google-translate.js` 模組常數，**實作時從 `docs/wip/imt-reference/` 的參考腳本取得**），請求主體為 `JSON.stringify([[texts, sourceLang || 'auto', targetLang], 'te_lib'])`，解析回應 `[[譯文…], [偵測到的語言…]]`。
2. **單塊自動退回與狀態式熔斷**：主要端點失敗（HTTP 非 2xx、逾時以外的網路／讀取錯誤、回應非預期形狀、譯文筆數與送出筆數不一致）時，同一個 chunk 自動退回現有免費端點 `https://translate.googleapis.com/translate_a/t?client=gtx` 一次；使用者取消（`CANCELLED`）、伺服器關機（`SHUTTING_DOWN`）與整體逾時（`TIMEOUT`）**不退回**並直接往外丟。主要端點連續失敗時，透過狀態機（熔斷器）暫時跳過主要端點改走免費端點，避免每個 chunk 都先失敗一次。
3. **移除使用者自填 Google 官方金鑰整條路徑**：刪除 `google-translate.js`、`config.js`、`settings.html`（含三語 i18n）、`webpage.js` 與對應測試中的官方金鑰路徑；並確保舊 `config.json` 殘留 `google.apiKey` 時，伺服器可正常啟動、設定頁可正常存檔（且舊分頁送來 `google` 欄位不報 400）。
4. **伺服器摘要紀錄可辨識端點與退回次數**：在 `google-translate.js` 的單塊警告 log 與 `webpage.js` 的網頁翻譯摘要行補上端點（`ep=`）與退回次數（`epFallback=`，避開既有表示「譯文退回原文段數」的 `fallback=`）。
5. **維持既定不變行為**：不改動 `google-html.js` 的標記轉換、`webpage.js` 的品質判定、簡體轉繁體（`toHant`）與切片重送流程，且不動瀏覽器腳本（經檢查無 Google 金鑰錯誤提示）。

## 涉及檔案

### 需要修改

- `imt-lite/google-translate.js`
  - 刪除：`OFFICIAL_ENDPOINT`（L16）、`parseOfficialResponse`（L81–90）、`KEY_REASONS`／`LIMIT_REASONS`（L92–93）、`classifyOfficialError`（L96–109）、`sendOfficial`（L146–187）、`runBatch` 與 `sendChunk` 的 `apiKey` 參數及檢查（L190–191、L246、L251–252），以及 L299 匯出的 `parseOfficialResponse`、`classifyOfficialError`、`OFFICIAL_ENDPOINT`。
  - 新增／調整：PA 端點常數（`PA_ENDPOINT`、`PA_API_KEY`）、`parsePaResponse`、`sendPa`、`sendFree`（原 `sendChunk` 免費路徑）、PA 熔斷器狀態機、單塊退回邏輯、`format === 'text'` 直走免費端點、`stats` 累計與單塊 log `endpoint=` 值更新（L284）。
- `imt-lite/webpage.js`
  - `translateWebpageGoogle`（L1229–1450）：移除 `apiKey` 讀取與傳遞（L1265、L1301、L1336、L1401）；調整 `useHtml` 與分組（L1266–1270）；傳入共用 `stats` 物件收集本次請求（含主翻譯、`toHant`、切片重送）使用的端點與退回次數；於摘要 log（L1433 成功、L1439 失敗）輸出 `ep=` 與 `epFallback=`。
- `imt-lite/config.js`
  - 移除：`defaultConfig()` 的 `google: { apiKey: '' }`（L185）、`MAX_GOOGLE_API_KEY` 與 `GOOGLE_API_KEY_RE`（L229–230）。
  - 調整：`toPublicSettings`（L238）、`validateSettings`（L537–542）、`sanitizePatch`（L575–576）、`createConfigStore` 的 `enqueue`（L699–703），改採與 `input.triggerSpaces`（L460、L574）相同的退役欄位靜默相容策略。
- `imt-lite/settings.html`
  - HTML：刪除 `#m-google-key` 區塊（L1513–1524）。
  - i18n：刪除 `zh-TW`（L2360–2366）、`en`（L3096–3102）、`ja`（L3832–3838）共 7 個鍵（`google.keyTitle`、`google.keyDesc`、`google.keyPlaceholder`、`google.keySave`、`google.keyClear`、`google.keySet`、`google.keyUnset`）；保留並檢視 `models.googleNote`（L2358／L3094／L3830）與 `google.thinkingNA`（L2359／L3095／L3831）。
  - JS：刪除 `renderModelOptions` 內的 `renderGoogleKey()` 呼叫（L5061），以及 `renderGoogleKey`、`saveGoogleKey` 與 3 個按鈕／輸入框事件監聽（L5065–5085）。
- `imt-lite/test/google-translate.test.js`
  - 刪除官方金鑰測試（L179–258），改補 PA 端點請求格式／解析、單塊退回、取消／逾時不退回、熔斷器狀態轉移、`format: 'text'` 走免費端點、`stats` 與 log 欄位測試。
- `imt-lite/test/webpage-google.test.js`
  - 更新原 `apiKey` 與 `text`/`html` 拆批測試（L99–138），改驗統一走 `html`（不再傳 `apiKey`）、摘要 log 出現 `ep=` 與 `epFallback=`，並維持既有 `toHant`／快取／標記驗證測試。
- `imt-lite/test/webpage-google-pieces.test.js`
  - 若純文字與帶標記段落合併為同一次 `html` 呼叫，更新原本斷言 `calls.length === 2` 的驗證（L73–75）。
- `imt-lite/test/config.test.js`
  - 參照 `input.triggerSpaces` 相容測試（L1157–1231），新增舊 `config.json` 帶 `google.apiKey` 載入不報錯、存檔後自動清掉、舊分頁 `sanitizePatch` 送 `google` 不回 400 的測試。
- `imt-lite/test/security-and-api.test.js`
  - 更新 `/api/settings` 預期頂層鍵與移除 `google.apiKeySet` 斷言（L303–304）；移除官方金鑰儲存／清除測試（L1287–1316），改補送入殘留 `google.apiKey` 欄位仍回 200 且不寫出 `google` 的 API 相容測試。
- `imt-lite/test/settings-i18n.test.js`
  - 移除 `MODEL_OPT_FNS` 中的 `renderGoogleKey`（L2287）、DOM stub 的 `#m-google-key*`（L2299、L2315）與官方金鑰 UI 測試（L2319–2329）。
- 其他 `imt-lite/test/*.test.js`：無法列出完整目錄，實作前需搜尋確認是否還有其他測試參照 `google.apiKey`、`OFFICIAL_ENDPOINT` 或 `m-google-key`（未驗證）。

### 經確認不需修改

- `imt-lite/server.js`：僅在 L421 建立 `createGoogleTranslator` 並透過 `subtitleDeps.google`（L424）注入，未接觸 `apiKey`。
- `imt-lite/google-html.js`：`toHtml`／`fromHtml`（`⟦k⟧…⟦/k⟧ ↔ <a i=k>…</a>`）維持不變。
- `imt-lite/selection.js`、`imt-lite/input.js`、`imt-lite/subtitles.js`、`imt-lite/write.js`：皆未引用 `google-translate.js`（`imt-lite/image.js`、`imt-lite/live.js` 未開檔確認，屬（未驗證），但 `config.js` L18 `GOOGLE_TASKS = ['webpage']` 僅限網頁翻譯）。
- `imt-lite/userscript/translate.user.js`：已檢查版本 `0.15.39` 的 `STOP_REASON_BY_CODE`（L865–866）、`classifyError`（L886）、`webStopMessageKey`（L3352）與三語 `MESSAGES`（L1925／L2098／L2264），均無 Google 金鑰專用錯誤碼或提示（L3451 以後未逐行確認，屬（未驗證））。本次不動腳本，無需升級版號 `0.15.40`，也不需使用者在 YouTube／X 重裝。

## 步驟

### 步驟 1：改寫 `imt-lite/google-translate.js`

1. **新增 PA 端點常數與解析函式**
   - 新增 `PA_ENDPOINT = 'https://translate-pa.googleapis.com/v1/translateHtml'` 與 `PA_API_KEY = '...'`（**實作時從 `docs/wip/imt-reference/` 的參考腳本取得**，註解不寫來源秘辛以外的多餘資訊，且絕不寫入 log）。
   - 移除 `OFFICIAL_ENDPOINT`、`parseOfficialResponse`、`KEY_REASONS`、`LIMIT_REASONS`、`classifyOfficialError`、`sendOfficial` 及相關匯出。
   - 新增 `parsePaResponse(data, n)`：
     - 驗證 `Array.isArray(data) && Array.isArray(data[0]) && data[0].length === n`，且 `data[0]` 每項皆為 `string`。
     - 若第二個元素 `data[1]` 存在，可寬鬆允許為陣列（偵測語言）或省略，重點在 `data[0]` 形狀與筆數精準吻合 `n`；不符回 `null`。
     - 不做 HTML 實體解碼（維持與原 `format: 'html'` 一致，由呼叫端 `google-html.js` 的 `fromHtml` 拆完標籤後統一解碼一次）。

2. **實作 `sendPa` 與保留 `sendFree`**
   - `sendPa(texts, targetLang, signal, sourceLang)`：
     - 以 `POST PA_ENDPOINT` 送出，headers 為 `{ 'content-type': 'application/json+protobuf', 'x-goog-api-key': PA_API_KEY }`，`credentials: 'omit'`、`redirect: 'error'`、`signal`。
     - body：`JSON.stringify([[texts, sourceLang || 'auto', targetLang], 'te_lib'])`。
     - 失敗分類（供上層決定是否退回與如何更新熔斷器）：
       - `signal.aborted` → 直接丟 `abortError(signal)`（不可退回）。
       - 網路／讀取回應錯誤 → `GoogleError('GOOGLE_UNAVAILABLE', ...)`（可退回、計入熔斷）。
       - `res.status < 200 || res.status >= 300` → 429 標 `httpStatus: 429, kind: 'limit'`；401／403 標 `kind: 'auth'`；400／413／414 標 `kind: 'payload'`；其餘 5xx／4xx 標 `kind: 'http'`（皆可退回，但熔斷計數區分見下方）。
       - 非 JSON、`parsePaResponse` 回 `null`（含形狀不對與筆數不符）→ `GoogleError('GOOGLE_BAD_RESPONSE', ...)`（可退回、計入熔斷）。
   - `sendFree(texts, targetLang, signal, format, sourceLang)`：沿用原 `sendChunk` 的免費端點（`translate_a/t?client=gtx`）實作與 `coolUntilFree` 429 冷卻機制（`RATE_LIMIT_COOLDOWN_MS = 30000`）；免費端點失敗維持既有重試 1 次邏輯（`GOOGLE_UNAVAILABLE` 且剩餘時間 `>= MIN_RETRY_MS`）。

3. **主端點失敗後的處理**：照「定案」第 1 點（草案的三態熔斷器作廢，已刪）。

4. **單塊執行流程、退回界線與 `format: 'text'` 處理**
   - `runBatch` 簽章改為 `(texts, { targetLang, signal, timeoutMs, format = 'text', sourceLang = 'auto', stats } = {}, out)`（移除 `apiKey`，維持回傳 `Promise<string[]>` 不破壞呼叫端）。
   - `format === 'text'`：因 PA 端點只支援 HTML，**不打 PA、不觸動熔斷器**，直接走 `sendFree`（與既有行為完全相容，若未來有任何純文字呼叫端呼叫 `translateBatch` 可無痛運作）。
   - `format === 'html'`：
     - 依熔斷器決定本次 chunk 嘗試 `pa` 或直走 `free`。
     - 走 `pa` 失敗時：先以 `combined.aborted ? abortCause(e, { timer, signal }) : e` 歸類；若為 `CANCELLED`、`SHUTTING_DOWN`、`TIMEOUT`，**立刻拋出、不退回**。
     - 否則記錄 `log.warn`（`endpoint=pa ... fallback=free`）、更新熔斷器、`stats.fallbacks += 1`，檢查 `deadline - now() > 0`（若已逾時丟 `TIMEOUT`）與免費端點冷卻 `now() < coolUntilFree`（冷卻中丟 `GOOGLE_RATE_LIMITED`），接著**同一個 chunk 只退回 `sendFree` 一次**（使用剩餘時間的 `combined` signal，不重疊第二次退回）。
     - 若退回的 `sendFree` 仍失敗，依既有規則向上拋出並保留 `err.partial = out`（已翻好的塊照舊寫快取）。
   - `stats` 統計欄位（選填物件，呼叫端傳入時由 `runBatch` 累加）：`{ pa: 0, free: 0, fallbacks: 0 }`（`pa`＝成功走 PA 的塊數，`free`＝成功走免費的塊數（含退回與熔斷直走），`fallbacks`＝從 PA 退回免費的次數）。
   - 切塊上限：`MAX_CHUNK_ITEMS = 50`、`MAX_CHUNK_CHARS = 1800` 先維持現值（理由：比免費端點實測安全值一致、且遠小於 `webpage.js` 單批上限 60 段／20000 字與 `userscript` 每批 8 段／1600 字；若真機遇到 PA 單塊過大回 400／413，單塊自動退回免費且不觸發全域熔斷）。

### 步驟 2：調整 `imt-lite/webpage.js`（移除 `apiKey`、統一格式與摘要 log）

1. **列出所有 `translateBatch` 呼叫端並移除 `apiKey`**
   - 全部 3 處皆在 `translateWebpageGoogle`（L1229–1450）：
     1. 主翻譯（L1299–1302）
     2. 簡體轉繁體 `toHant`（L1334–1337）
     3. 切片重送（L1401）
   - 移除 L1265 `apiKey` 讀取與上述 3 處的 `apiKey` 選項。
2. **純文字段落格式處理（`format: 'html'` 統一化）**
   - 原本沒有 `apiKey` 時，不帶 `units`/`marks` 的純文字與 `frag` 段落走 `format: 'text'`，帶 `units`/`marks` 的走 `format: 'html'`；有 `apiKey` 時因官方端點只支援 HTML，全部走 `toHtml` + `format: 'html'`。
   - 切換至 PA 端點後，PA 同樣只支援 HTML：將 `translateWebpageGoogle` 改為**一律對所有段落套用 `toHtml` 並送 `format: 'html'`、`fromHtml` 還原**（即移除 `useHtml` 分兩組，改為單一 `translateBatch` 呼叫）。
   - 優點：純文字段落也能走新的 PA 主端點（不再被迫只走舊免費端點）、減少一次並行請求、`toHtml`/`fromHtml` 已將 `\r?\n` 轉成 `<br>` 並還原換行、且失敗退回免費端點 `format=html` 時 payload 完全相容無需重編。
3. **摘要紀錄加上端點與退回次數**
   - 在 `translateWebpageGoogle` 建立請求級 `const epStats = { pa: 0, free: 0, fallbacks: 0 };`，傳入上述 3 處 `translateBatch(..., { ..., stats: epStats })`。
   - 新增小輔助函式算出 `ep` 標籤：`pa > 0 && free === 0` → `'pa'`；`free > 0 && pa === 0` → `'free'`；`pa > 0 && free > 0` → `'pa+free'`；都為 0（全快取命中或全失敗未完成任何塊）則若有退回顯示 `'pa+free'` 或省略 `ep=`。
   - 更新摘要 log：
     - 成功行（L1433）：在 `misses=${misses}` 附近加入 `${ep ? ` ep=${ep}` : ''}${epStats.fallbacks ? ` epFallback=${epStats.fallbacks}` : ''}`（刻意用 `epFallback=`，避免與既有代表「譯文退回原文段數」的 `fallback=${fallback}` 撞名）。
     - 失敗行（L1439）：同樣附上 `${ep ? ` ep=${ep}` : ''}${epStats.fallbacks ? ` epFallback=${epStats.fallbacks}` : ''}`，方便追蹤失敗前是否走過 PA 與退回次數。
4. **確認不變行為不受影響**
   - `google-html.js` 的 `toHtml`／`fromHtml`、`webpage.js` 的 `marksOk`（L209）、`inlineOk`（L271–282）、`inlinePieceOk`（L304–309）、`pieceUntranslated`（L312–316）、`toHant` 多輪邏輯（L1318–1367）與切片重送（L1387–1428）皆維持原邏輯不動。

### 步驟 3：清理 `imt-lite/config.js` 並實作舊 `config.json` 相容

1. **移除設定定義與常數**：刪除 `defaultConfig()` 的 `google: { apiKey: '' }`（L185）、`MAX_GOOGLE_API_KEY` 與 `GOOGLE_API_KEY_RE`（L229–230）。
2. **相容舊磁碟檔與舊設定頁分頁**（完全比照既有的退役欄位 `input.triggerSpaces` 慣例）：
   - `toPublicSettings(config)`（L234–240）：移除 L238 `apiKeySet` 轉換，改為 `delete out.google;`（防禦性確保對外回應不再出現 `google` 區塊，亦不外洩殘留金鑰）。
   - `validateSettings(raw)`（L537–542）：刪除 `google` 驗證分支，改為 `delete value.google;`。如此舊 `config.json` 不論留著 `{ "google": { "apiKey": "AIza..." } }` 或空字串或異常型別，`loadOrCreateConfig` 都能正常啟動且不報錯，並且在下次存檔時自動從磁碟清除。
   - `sanitizePatch(input)`（L575–576）：刪除 `google.apiKey`／`google.apiKeySet` 規則，改為 `if (!prefix && key === 'google') continue;`。即使使用者開著升級前未重新整理的舊 `settings.html` 分頁送出 `{ google: { apiKey: '...' } }` 或整份設定，也安靜忽略並回 200，不會觸發 400 `INVALID_SETTINGS`。
   - `createConfigStore` 的 `enqueue`（L699–703）：補 `delete safePatch.google;`（防禦性剔除），後續 `validateSettings(merged)` 也會刪掉 `merged.google` 再 `writeJsonAtomic`，確保舊 `config.json` 存檔成功且清乾淨。

### 步驟 4：清理 `imt-lite/settings.html`

1. 刪除 `#m-google-key` 整個區塊（L1513–1524）。
2. 刪除 `renderModelOptions` 內的 `renderGoogleKey()` 呼叫（L5061）與 L5065–5085 的 `renderGoogleKey`、`saveGoogleKey`、3 個事件監聽。
3. 刪除三語 `MESSAGES` 中 7 個金鑰相關鍵：`google.keyTitle`、`google.keyDesc`、`google.keyPlaceholder`、`google.keySave`、`google.keyClear`、`google.keySet`、`google.keyUnset`（`zh-TW` L2360–2366、`en` L3096–3102、`ja` L3832–3838）。
4. 檢視並保留 `models.googleNote`（L1512；三語 L2358／L3094／L3830）與 `google.thinkingNA`（L2359／L3095／L3831）：`models.googleNote` 目前寫「非官方的免費端點，可能被限流或失效…」仍符合事實，不需大幅改寫。

### 步驟 5：更新並補齊自動化測試

1. 更新 `imt-lite/test/google-translate.test.js`、`imt-lite/test/webpage-google.test.js`、`imt-lite/test/webpage-google-pieces.test.js`、`imt-lite/test/config.test.js`、`imt-lite/test/security-and-api.test.js`、`imt-lite/test/settings-i18n.test.js`（細項見「測試方式」）。
2. 確認 `imt-lite/test/google-html.test.js` 不需更動但納入回歸執行。

## 測試方式

### 自動測試

全部使用假 `fetch`（絕不連線真實 Google），在 `imt-lite/` 執行 `npm test`（`node --test test/*.test.js`）：

1. **`imt-lite/test/google-translate.test.js`**
   - **PA 端點請求與解析**：驗證 `format: 'html'` 打 `POST https://translate-pa.googleapis.com/v1/translateHtml`，帶 `content-type: application/json+protobuf`、`x-goog-api-key`、`credentials: 'omit'`、`redirect: 'error'`；body 為 `[[texts, sourceLang || 'auto', targetLang], 'te_lib']`；回應 `[[譯文…], [語言…]]` 與省略第二陣列時皆正確回傳，且不對 HTML 做實體解碼。
   - **單塊自動退回（只退一次）**：分別模擬 PA 回 HTTP 500、HTTP 403、HTTP 429、網路錯誤（`fetch` reject）、非 JSON、形狀錯誤、譯文筆數與送出不符 → 驗證同一塊退回 `translate_a/t?client=gtx&...&format=html` 一次即成功，並記錄 `stats.fallbacks === 1` 與 `log.warn` 含 `endpoint=pa`。若退回的免費端點也失敗（如 500 兩次或壞 JSON），驗證不再回打 PA，最終丟錯且帶 `err.partial`。
   - **不退回邊界**：模擬 PA 請求進行中觸發使用者 `signal.abort()`（`CANCELLED`）、`shutdownSignal.abort()`（`SHUTTING_DOWN`）或超過 `timeoutMs`（`TIMEOUT`）→ 驗證假 `fetch` 僅被呼叫 1 次、完全不打免費端點。
   - **主端點冷卻與單塊試探**：見「定案」第 9 點列的新增測試（草案的熔斷器測試作廢）。
   - **`format: 'text'` 呼叫端**：驗證直接走 `translate_a/t?client=gtx`（不帶 `format=html`）、不打 PA、不改動熔斷器、`stats` 記 `free`。
   - **官方金鑰移除確認**：確認模組不再匯出 `OFFICIAL_ENDPOINT`、`parseOfficialResponse`、`classifyOfficialError`。
2. **`imt-lite/test/webpage-google.test.js` & `imt-lite/test/webpage-google-pieces.test.js`**
   - 確認 `translateWebpageGoogle` 不再讀取或傳遞 `apiKey`；純文字與帶 `units`/`marks` 段落統一以 `toHtml` + `format: 'html'` 送出，並驗證換行（`\n` ↔ `<br>`）、`marksOk`、`inlineOk`、`toHant`（含多輪）與切片重送（`inlinePieceOk`、`pieceUntranslated`）全數通過。
   - 確認摘要 log 含 `ep=pa`／`ep=free`／`ep=pa+free` 與退回時的 `epFallback=<n>`，且原有 `fallback=<n>`（譯文退回原文段數）語意不變。
3. **`imt-lite/test/config.test.js` & `imt-lite/test/security-and-api.test.js`**
   - 舊 `config.json` 內含 `google: { apiKey: 'AIzaTestKey123' }` 時：`loadOrCreateConfig` 成功載入、`toPublicSettings` 與 `GET /api/settings` 不含 `google` 區塊、修改其他設定存檔後磁碟 `config.json` 不再含 `google`。
   - `sanitizePatch` 與 `PUT /api/settings` 收到 `{ google: { apiKey: 'xxx' } }` 或 `{ google: { apiKeySet: false } }` 回 200 且靜默忽略。
4. **`imt-lite/test/settings-i18n.test.js` & `imt-lite/test/google-html.test.js`**
   - 三語 i18n 鍵完整對齊、無孤兒鍵、`models` 分頁初始化不再依賴 `#m-google-key*`。
   - `google-html.js` 標記轉換與解碼回歸全數通過。

### 真機要看什麼

1. **設定頁（使用者 Edge 截圖驗收）**
   - 開啟設定頁「模型」區塊，切到「Google 翻譯」：確認「Google 官方金鑰」標題、說明文字、密碼輸入框、儲存／清除按鈕已完全消失；「內容會送到 Google」提醒（`models.googleNote`）仍正常顯示，版面無多餘空白或破版。
   - 切換介面語言（繁中／英文／日文），確認無未翻譯的鍵名外露，且修改其他設定（例如切換模型或逾時）能正常存檔。
   - 用事前放了舊 `"google": { "apiKey": "test" }` 的 `config.json` 啟動伺服器：確認啟動無錯誤、存檔一次後該鍵已從 `config.json` 消失。
2. **網頁翻譯實測（使用者 Edge）**
   - 網頁翻譯引擎選「Google 翻譯」，實測英文／日文文章頁（含純文字段落、行內連結／粗體 `units`/`marks`、含換行段落）：確認譯文正常顯示、行內標籤與換行沒壞、目標 `zh-TW` 簡體轉繁體正常。
   - 檢查伺服器終端機輸出摘要行：正常情況應看到 `model=google ... ep=pa ... result=ok` 且沒有 `epFallback=`；人工製造一次主端點異常（例如暫時斷開或測試環境模擬）時，應看到單塊警告 `endpoint=pa ... fallback=free` 與摘要行 `ep=pa+free epFallback=1`（後續塊在熔斷期間顯示 `ep=free`），且網頁仍順利翻出譯文。

## 不做什麼

- 不做行內標籤放錯位置的量測與調整。
- 不做 Google 短字翻錯（A98）。
- 不改動其他翻譯引擎（Claude、PLaMo 等）與非網頁翻譯流程（字幕、反白、輸入框、寫作、圖片、直播）。
- 不修改瀏覽器腳本 `imt-lite/userscript/translate.user.js`（因未發現 Google 金鑰錯誤處理，免升版 `0.15.40` 與免重裝；若實作時意外在 L3451 後發現殘留參照再另行評估）。
- 不在自動測試裡發送真實網路請求到 Google。
- 不做 `imt-lite/` 以外目錄的任何修改，也不將公用金鑰明文寫進計畫或 log。

## 風險與未知

1. **PA 端點未公開的筆數／字數上限**：目前假設現有 `MAX_CHUNK_ITEMS = 50`、`MAX_CHUNK_CHARS = 1800` 偏保守而安全，但 PA 端點對單次 JSON body 大小、段落數或單段 HTML 長度的實際上限屬（未驗證）。因應方式：若單塊被回 400／413／414，該塊自動退回免費端點且不計入全域熔斷；真機若頻繁看到大塊觸發 413／400，再單獨下調 PA 切塊上限。
2. **純文字改走 `format: 'html'` 的空白折疊**：`webpage.js` L1192 曾註記免費端點 `format=html` 會折疊連續空白。`toHtml`／`fromHtml` 已透過 `<br>` 保住換行，但若原文有刻意保留的連續半形空白（例如程式碼片段或排版縮排），走 HTML 仍可能被壓成單一空白（一般文章無感，已透過 `userscript` 跳過 `<code>`/`<pre>` 降低風險）。
3. **PA 端點回應細節與實體編碼行為（未驗證）**：`translateHtml` 對單一元素陣列（`texts.length === 1`）是否仍穩定回 `[[str], [lang]]`、以及回傳 HTML 是否會額外編碼 `&apos;`／`&#39;` 等，尚未以真機驗證；實作時需參考 `docs/wip/imt-reference/` 參考腳本（未驗證）並在真機觀察後視需要微調 `parsePaResponse`。
4. **公開金鑰輪換或封鎖（401／403／429）**：`PA_API_KEY` 來自 Google 網頁翻譯元件公開金鑰，未來若被 Google 輪換、限制 Referer／IP 或限流，會觸發 401／403／429；熔斷器在收到 401／403／429 時會立刻切 `open` 改走免費端點，避免每次翻譯卡在失敗重試，直到探測恢復或人工更新常數。
5. **未完整掃描檔案的殘留參照（未驗證）**：因唯讀計畫模式無搜尋工具，無法保證 `imt-lite/test/` 其他測試檔或 `userscript/translate.user.js` L3451 以後完全沒有 `google.apiKey`、`OFFICIAL_ENDPOINT` 或 `m-google-key` 字樣；實作開始時應先以全文搜尋確認零遺漏。

## 計畫審查紀錄
- 2026-12-10：每週 Codex 額度恢復前，使用者指定改由獨立 Claude 代理審（未送 Codex）。結果 needs-attention：1 high（主端點卡住不回時不會退回）、7 medium、5 low。全部採納並寫進「定案」，只有一項不採：載入時就改寫 config.json 清掉舊金鑰（改成下次存設定時清）。因審查改掉的原定案：「不用秒數」改成「一個冷卻時間（沿用免費端點 429 冷卻的常數）＋主端點單次嘗試上限」，理由是主端點卡住或金鑰失效時沒有別的狀態可判斷。
- 2026-12-10：實作後由獨立 Claude 代理審 diff（每週 Codex 額度恢復前），needs-attention：1 medium（較早送出的成功會清掉冷卻、繞過單塊試探）、1 low（剩餘時間壓短的單次上限被當成端點壞掉）。兩條都修，規則補進定案第 1 點。
- 2026-12-10 驗收修正（第 1 次）：兩條都修好；但『上限等於 PA_ATTEMPT_MS 才算端點層級』讓時限設 16 秒以下時主端點卡住永遠不進冷卻。改成上限不低於 2.5 秒（實測最慢的 5 倍）就算端點層級。
- 2026-12-10 驗收修正（第 2 次）：approve。剩一條 low 不改（時限低於 5 秒時主端點卡住不進冷卻），已寫進定案第 1 點當已知取捨。
- 2026-12-10 真機驗收：主端點對方法簽名（`list.remove(value, /)`）不翻譯但打亂標籤順序，`inlineOk` 照過。伺服器加一條：帶 units、結構檢查過、去掉標記後字母與數字都沒變、而單位順序被換的，原樣回傳（讀快取時也套；摘要行 `moved=N`）。獨立審查後收窄：只改標點或數字格式的、結構不合格的不套。同一批段落送免費端點是把識別字翻掉，那是既有問題，另記待辦。
- 2026-12-10 真機觀察：主端點約 2 小時內回了 3 次單發的 502，每次都讓之後 30 秒全部走免費端點（摘要行約 17% 是 `ep=free`）。改成 5xx、網路錯誤、回應形狀不對要連續兩次才進冷卻；429、金鑰被拒、卡到上限照舊一次就進。

### 動手前量測（2026-12-10，實作代理）

真的打主端點 `POST https://translate-pa.googleapis.com/v1/translateHtml`，header `content-type: application/json+protobuf`＋`x-goog-api-key`，body `[[texts, sl, tl], "te_lib"]`。共 **22 次請求**（主腳本 20 次＋查空字串 2 次）。下面金鑰一律寫「金鑰」。

結論：**格式走得通、`fromHtml` 不用放寬、`translate="no"` 被尊重、主端點打得通** → 照定案實作。

| 情況 | 狀態 | 回應時間 | 實際回來的原文（節錄） |
|---|---|---|---|
| 正式格式 4 段 en→zh-TW（`<a i=1>`、`<a i=2 translate="no">`、`<br>`、`&lt;b&gt; &amp;`、原文字面 `&amp;lt;`） | 200 | 288 ms | `[["點<a i=1>這裡</a>閱讀<a i=2 translate=\"no\">Hello world</a>教學。","使用&lt;b&gt;和&lt;i&gt;標籤。<br>第二行：…","寫入 &amp;amp;lt; 以顯示字面實體，請參閱<a i=1>文件</a>。","呼叫<a i=1 translate=\"no\">printf()</a>函數，並在<a i=3 translate=\"no\">Save File</a>前<a i=2>閱讀手冊</a>。"],["en","en","en","en"]]`；`fromHtml` 四段全解得開（`⟦k⟧` 齊、`<br>`→換行、字面 `&amp;lt;` 還原成原文那樣） |
| 單段 | 200 | 76 ms | `[["你好世界。"],["en"]]` |
| 多段含空字串 `""` | **400** | 62 ms | `[3,"Request contains an invalid argument."]`（整個請求失敗，沒有 details）。只含空白的 `"   "` 是 200、回 `""`。網頁翻譯不會送空字串（`dedupeItems` 先濾掉空白段） |
| 純文字空白（前後空白、連續空白、tab、`\n`→`<br>`） | 200 | 192 ms | 前後空白被吃掉、連續空白與 tab 壓成一個／整句改寫；`<br>`、`<br><br>` 原樣回來，`fromHtml` 還原成 `\n`、`\n\n` |
| 已是目標語言（含標籤） | 200 | 175 ms | 原樣回，第二個陣列是 `["zh-TW","zh-TW"]` |
| 簡轉繁 sl=zh-CN、tl=zh-TW | 200 | 115 ms | `[["這是簡體中文，請轉換成繁體。","點<a i=1>這裡</a>閱讀<a i=2 translate=\"no\">说明书</a>。"]]`——**沒有第二個陣列**；`translate="no"` 的「说明书」原樣沒轉 |
| 日文帶標籤 | 200 | 243 ms | `[["<a i=1>茶壺</a>是日本傳統的茶具。"],["ja"]]` |
| 50 段、合計 1800 字 | 200 | 470 ms | 50 筆，筆數對 |
| 同時 4 個請求 | 4×200 | 133／267／262／250 ms（總 268 ms） | 各自正常 |
| 實體 en→ja（`'` `"` `©` `&nbsp;` `&#39;` `&amp;`） | 200 | 157 ms | `「大丈夫」です © 2024 Acme&#39;s rock &amp; roll.`（回 `&#39;`、`&amp;`；`fromHtml` 解得開） |
| 故意寫錯的金鑰 | **400** | 47 ms | `[3,"API key not valid. Please pass a valid API key.",[["type.googleapis.com/google.rpc.ErrorInfo",["API_KEY_INVALID","googleapis.com",[["service","translate-pa.googleapis.com"]]]],["type.googleapis.com/google.rpc.LocalizedMessage",[…]]]]` |
| 沒帶金鑰 | 403 | 51 ms | `[7,"Permission denied on the service.",[["type.googleapis.com/google.rpc.ErrorInfo",["ACCESS_DENIED",…]]…]]` |
| 主體不是陣列 | 400 | 101 ms | `[3,"Invalid value (), JSPB Fava message don't accept top-level braces.",[["type.googleapis.com/google.rpc.BadRequest",…]]]` |
| 不存在的目標語言 | 200 | 90 ms | 原文原樣回 |
| 正式格式重送 3 次 | 200 | 73／62／90 ms | 和第一次逐字相同 |

形狀與寫法（實作照這個寫）：
- 回應是純 JSON（前面沒有多的字），標籤用 `<…>` 跳脫（`JSON.parse` 後是一般的 `<a i=1>`），屬性寫 `translate="no"`（雙引號），`<br>` 原樣，實體用 `&lt;` `&gt;` `&amp;` `&#39;`。
- 成功：`[[譯文字串×n], [偵測語言×n]?]`——每項都是字串、第二個陣列可能沒有（指定來源語言時）。
- 錯誤：**不是** `{error:{…}}`，而是 JSPB 陣列 `[數字代碼, 訊息, [[typeUrl, 內容]…]?]`；`ErrorInfo` 的內容第一格是 reason。金鑰錯是 **HTTP 400＋reason `API_KEY_INVALID`**（所以只看狀態碼會被當成「只和這塊有關」，一定要看 reason）；權限是 403＋`ACCESS_DENIED`（代碼 7）；內容問題的 400 沒有 ErrorInfo。
- 成功回應時間：最快 62 ms、最慢 470 ms（50 段 1800 字那一塊）。
