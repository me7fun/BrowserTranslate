# Yakuru：漫畫頁圖片翻譯改兩段式（程式 0.16.20，腳本不改）

## 目標
漫畫頁（黑白、對話框）翻出來的譯文要落在原本的對話框裡：不擦到人物與畫格、直書照直書、一個對話框一句話、擬聲與標題不動。
做法：本機先找對話框（不靠 Claude 定位）→ Claude 只讀字與翻譯 → 用本機找到的框與泡內範圍畫回去。不是漫畫的圖照舊走一段式，行為不變。

## 為什麼（已驗證的事實）
- 一段式在 548×800 的頁上 Claude 定的框約 4 成落空；放大／提高解析度都救不了（四種送法譯圖都不合格）。
- 現有 `render/image_render.py` 就算給準的框也不適合漫畫（用 `src` 行數推欄寬 → 字過大、擦出泡外；`logo_like`／`cut` 把粗體整塊跳過且不標 partial）。
- 原型（scratchpad `two-stage\`）：本機偵測約 0.1 秒；兩頁 × 兩種解析度 24 塊全對位；Claude 只讀字翻譯 5–6 秒、譯文幾乎全對；最小畫法乾淨。
- 偵測泛化（五站 24 張新樣本＋原本 4 張，逐張看畫框圖數的）：原型 v1 抓對 58／92；改過的 v2（`detect_v2.py`）抓對 82／92、漏 8、位置偏大 2、假框 3、擬聲判錯 1；原本 4 頁 24 塊沒退步。v2 的改動：跨頁先找中縫切兩頁各估字級；字級搜尋範圍跟單頁邊長成比例；從主字級每次放大 1.8 倍多找幾輪（大字台詞／旁白）；用排字方向判直橫；重複空心圈圖樣丟掉；只算泡內雜墨水；補洞的 bug。
- v2 仍抓不到的類型（各 1–2 例，留給 Claude 回報「框外還有字」→ partial）：黑底白字標題、網點底上沒框線的旁白、裝飾框標題、很小的尖刺泡。
- 偵測耗時（單執行緒，不含 Python 啟動）：713×1024 約 30–280 ms、1284×1826 約 225–514 ms、2550×1261 跨頁約 610–670 ms。縮圖會掉小字 → 不縮。

## 涉及檔案（都在 `yakuru/`）
新增
- `render/manga_detect.py`：偵測（numpy＋cv2＋PIL）。可當模組匯入，也可獨立執行（stdin 一行 JSON → stdout 一行 JSON）。
- `render/manga_render.py`：漫畫畫法；載入 `manga_detect` 對原圖重跑偵測取得框與泡內遮罩（同圖同版本結果固定），照 id 對上譯文再畫。**載入方式**：兩支都用 `python -I -B`、`cwd` 是暫存資料夾，隔離模式下腳本所在資料夾不在匯入路徑裡 → 用 `importlib.util.spec_from_file_location` 從 `os.path.dirname(os.path.abspath(__file__))` 明確載入同資料夾的 `manga_detect.py`（不改 `sys.path`）；測試要照正式的啟動方式（`-I -B`、從暫存資料夾）真的跑一次。
- `image-manga.js`：兩個行程包裝（`createDetector`、`createMangaRenderer`，沿用 `image-render.js` 的 `spawnOnce`／逾時／取消／最後一行 JSON 做法）、Claude 輸出解碼 `decodeMangaOutput`、結果組裝。
- `prompts/image-manga-v1.md`：只讀字與翻譯的提示。
- `tools/gen-fixture-manga.py`＋`test/fixtures/manga-*.png`：**合成**的漫畫樣式測試圖（PIL 畫：灰階網點底、白色橢圓／雙瓣泡、直書黑字、注音小字、沒框的大字擬聲、方框旁白、黑底白字）。真實漫畫頁不進 git。
- 測試：`test/image-manga.test.js`（Node，假 Claude＋假行程）、`test/image-manga-render.test.js`（真 Python，沒有 venv 就跳過）；`test-fixtures/fake-manga.js`（假的偵測／畫圖行程）；`fake-claude.js` 加漫畫回覆模式。
修改
- `image.js`：`startShared` 前加路線判斷與偵測階段；漫畫路線的 Claude 呼叫、畫圖、快取；`abortEntry` 認得新階段。
- `image-render.js`：把啟動腳本、驗輸出圖、對應錯誤、stats 白名單拆成匯出的函式給漫畫的兩支共用（一段式行為不變）。`history.js`：紀錄可多一個 `route:'manga'`。
- `config.js`：`image.manga`（預設 true）。`settings.html`：圖片翻譯區加一列＋三語。
- `tools/make-release.js` 的 `REQUIRED_FILES`＋`test/make-release.test.js` 的期望清單：兩個新 .py。
- `package.json`：0.16.20。
不改：`render/image_render.py`、`prompts/image-v4.md`、`userscript/translate.user.js`（回應形狀不變）。

## 流程（`image.js`）
現況：驗證 → 下載／解碼 → `inspectRenderable` → 譯圖快取 → 文字框快取 → Claude → Python 畫 → 寫快取 → 回應。
新流程（`image.manga` 開著時；關著＝現況一字不變）：
0. `image.manga` 和其他設定一樣在進門時取一次快照；**同工作的鍵 `jobKey` 加上它的值**（設定改了之後的請求不會接上舊路線的工作；設定相同的照舊併成一件）。
1. 驗證、下載、`inspectRenderable` 照舊。
2. 查**漫畫譯圖快取**（鍵見下）。命中 → 直接回。
3. 查**路線快取**（這張圖在這個偵測版本下是不是漫畫）。記的是「不是」→ 走現況第 4 步以後（一段式譯圖快取、文字框快取、Claude…）。
4. 沒有路線紀錄 → 這個行程裡偵測或漫畫畫法失敗過的圖（見下）→ 這次走一段式 → 同內容同設定的漫畫工作正在做就接上 → 否則維護鎖與 `renderer.available()` 檢查：鎖著或沒有 Python → 這次走一段式（一段式先查它自己的譯圖快取，升級前翻過的照樣回；沒有快取才在它原本的位置丟同樣的錯）→ 查漫畫文字快取（命中＝已知是漫畫、框也存在裡面 → 直接第 8 步）→ 開一份共用的漫畫工作（`startManga`，同一張圖的等待者併成一件）：佔 `state.render` 名額（和畫圖共用同一個，維護鎖的「使用中」判斷不用改；`rec.phase`＝`wait-detect`→`detecting`）→ 跑偵測（取消、關機時結束行程；偵測行程啟動前再看一次維護鎖，鎖了就以 `COMPONENT_MAINTENANCE` 失敗、不退回一段式）。
   - 偵測失敗／逾時（`DETECT_TIMEOUT_MS`＝15 秒）／版本不符／輸出不合（框、標號圖）／行程起不來 → 不記路線、這一次走一段式（偵測壞掉不能讓圖片翻譯整個不能用），並記進「失敗過的圖」：行程內、只放記憶體、有上限（`MANGA_FAIL_MEMORY`＝1000 張，滿了淘汰最舊的），鍵＝圖片雜湊＋`DETECT_VERSION`，不看時間；伺服器重啟就再試。取消、關機、維護鎖造成的沒做完不記；`IMAGE_RENDER_UNAVAILABLE`（沒有直譯器、缺套件這類環境問題）這次照樣走一段式但不記（裝好之後同一張圖不用等重啟）。讀漫畫文字快取的空檔之後再看一次「失敗過的圖」（別的請求可能剛記上）。
   - 回「不是漫畫」→ 寫路線快取、走一段式。
   - 回「是漫畫」→ 第 5 步。
5. 進 Claude 佇列（照現況 urgent、同一個總時限）：圖＝偵測回的**標號圖**（紅框＋編號），系統提示 `image-manga-v1.md`，使用者訊息只放白名單數值（寬、高、語言、編號個數）。
6. 解碼（`decodeMangaOutput`，上限照現有的：原文 ≤1000 字、譯文 ≤2000 字、合計 ≤40000 字、筆數 ≤ 偵測到的框數且 ≤200；id 必須是整數、`cat` 只收列出的五種、字串必須是字串、`unboxed` 是 0 以上的整數且有上限；快取讀回來的內容用同一套檢查；舊腳本沒宣告 `maxBlocks` 時回應的 `blocks` 照現況只給前 80 塊並標 partial）：每個 id 一筆 `[id, src, dst, cat]`；`cat`＝`say`（台詞／旁白，要畫）｜`sfx`（擬聲）｜`title`（標題／宣傳）｜`none`（不是字）｜`same`（不用翻）；另有 `unboxed`（框外還有該翻的字的個數）。id 不在偵測清單、重複、`say` 沒有 `dst` → 那筆丟掉並標 partial；一筆合格的都沒有而回覆非空 → 照現況走重試。
7. 寫漫畫文字快取（Claude 那層不是 partial 才寫：沒有筆被丟、沒有漏編號、`unboxed` 是 0）。`cat` 是 `say` 但譯文是 `same`（不分大小寫）→ 當成 `same`（不畫、不算 partial）。`say` 一筆都沒有 → `rendered=null`（照現況「沒有可翻的字」）。
8. 佔 `state.render` → `manga_render.py`（原圖＋`[{id, dst}]`）→ 回 `{ok, mediaType, base64, width, height, stats}`（和現有 renderer 同形狀，同樣驗寬高）。失敗（取消、關機、維護鎖以外：例外、畫法說不是漫畫、版本不符、畫不出、行程起不來）→ 記一行 `譯圖 … route=manga result=<碼> detail=<原因>`、不記紀錄，這次退回一段式（每位等待者各自走一段式、含它的快取，同內容的併成一件；紀錄只有一段式那一筆），記進「失敗過的圖」（`IMAGE_RENDER_UNAVAILABLE` 不記，同上）；漫畫文字快取留著。取消＝`CANCELLED`、關機＝`SHUTTING_DOWN`、維護鎖＝`COMPONENT_MAINTENANCE`（記一筆失敗），都不退回、不記成失敗過。
9. 組回應（形狀不變）：`blocks`＝每個 `say` 的 `{box（偵測到的字區）, dir, src, dst}`；`partial`＝有筆被丟／`unboxed>0`／Claude 漏了偵測到的 id／renderer `missed>0`／舊腳本 80 塊上限。快取：Claude 那層 partial → 兩把都不寫；畫圖時重跑的偵測對不上（`unmatched>0` 或 `stats.regions` 和這次的框數不同）→ 譯圖快取不寫；只有 `tooLong`／`unrenderable` 造成的 `missed` → 照一段式 render-v6 的規則，譯圖快取照寫並記住 `missed`（重試結果一樣），回應標 partial。畫法回的 `stats.detector` 和 `DETECT_VERSION` 不同 → `IMAGE_RENDER_FAILED`。`history.add` 照舊、多一個 `route:'manga'`；log 多 `route=manga`、`detectMs`、`regions`（一段式的 log 與紀錄逐字不變；走一段式時另記一行「圖片翻譯路線 route=one-stage reason=…」）。

## 快取
- 路線快取：`task='image-route'`，`model='local'`、`promptVersion='image-route-v1'`（固定值：路線只由本機偵測決定，和模型、提示、目標語言、思考無關），`input:{imageHash, detector: DETECT_VERSION}`，內容 `{manga:false}`（只記「不是」；「是」的由漫畫譯圖快取涵蓋；讀回來內容不是剛好 `{manga:false}` 就當作沒有）。
- 漫畫文字快取：`makeKey({task:'image', model, promptVersion:'image-manga-v1', input:{imageHash, targetLang, thinking?, detector: DETECT_VERSION}})`（**`model` 照現有的鍵一樣在裡面**；測試：換 `models.image` 不命中）；內容 `{route:'manga', width, height, regions:[{id, box, dir, kind}], items:[[id, src, dst, cat]], unboxed:0}`（存偵測的框：命中時不用再偵測、只畫圖），讀回來用和模型回覆相同的驗證（`validateRegions`＋`decodeMangaOutput`，不經 `validateImageOutput`），有任何一筆不合格、缺編號、`unboxed` 不是 0、寬高不同都當作沒有。
- 漫畫譯圖快取：上面再加 `renderVersion: MANGA_RENDER_VERSION`；內容和現有譯圖快取同形狀。
- 版本常數：`DETECT_VERSION='detect-v1'`、`MANGA_PROMPT_VERSION='image-manga-v1'`、`MANGA_RENDER_VERSION='manga-render-v1'`（放 `image-manga.js`；改偵測／提示／畫法各加一）。
- 以前用一段式翻過、其實是漫畫的圖：第一次再遇到時沒有路線紀錄 → 會跑偵測 → 走漫畫路線重翻（舊的一段式快取不再被讀到）。不是漫畫的圖：多一次偵測（約 1 秒，含 Python 啟動）後記下，之後照舊立刻回快取。

## 行程協定
- `manga_detect.py`：stdin `{imageBase64, mediaType, width, height}`；stdout `{ok:true, manga:bool, why, version, regions:[{id, box, dir, kind:'bubble'|'free', font}], marked:{mediaType, base64}, ms}` 或 `{ok:false, code, reason}`。`regions` 只含要給 Claude 看的框（台詞、旁白、判不準的）；確定是擬聲的大字不標號。
- `manga_render.py`：stdin `{imageBase64, mediaType, width, height, targetLang, items:[{id, dst}]}`；stdout 同現有 renderer。內部重跑偵測；id 對不上的算 `missed`。
- 兩支都 `python -I -B`、每次一個行程、`cwd=os.tmpdir()`、stderr 丟掉、輸出上限照現有。直譯器照 `defaultInterpreterPath`。

## 進入條件（「是漫畫」）
偵測器自己回 `manga:true|false` 與原因 `why`（Node 不重判）：
1. 彩色（Lab 色度 > 15 的像素佔 2% 以上）→ `false`（`why:'color'`）。實測：彩色封面 4.1%、12.4%；黑白頁全是 0；帶一點色的標題頁 0.2%。
2. 寬 ≥ 1.3 倍高而且中間有空白中縫 → 切成兩頁各自偵測，框的座標換回整張圖，編號連續；兩頁都沒有台詞框才算沒有。
3. 灰階而且至少有 1 塊不是擬聲的台詞／旁白框 → `true`。
4. 灰階但一塊都沒有 → `false`（`why:'empty'`）→ 走一段式（有可能是偵測器漏掉的標題頁，不能直接當成沒字）。
原則：判不準就回 `false` 退回一段式（＝現況），不要把不是漫畫的圖送進漫畫畫法。
**不是漫畫的圖不能被判成漫畫（驗收條件，第 1 階段就要過）**：光是「灰階＋有一塊框起來的字」，灰階的截圖、圖表、文件也會中。所以第 3 條要再加「像漫畫」的條件，由第 1 階段在負樣本上量過再定（候選：台詞框裡直書的佔多數；框是「白底被深色線圍起來的泡」而不是整片白底上的字；有畫格線；白底佔整頁的比例不過高）。負樣本＝repo 既有的 `test/fixtures/render-*`、`image-sample.png`（原樣＋轉灰階各一份）＋新做的合成灰階文件／截圖／圖表／表格。驗收：**負樣本 0 張判成漫畫**；本機 24 張走漫畫路線的樣本至少 22 張仍是；兩者衝突時以負樣本為準（寧可少走）。判成 `false` 的理由要回在 `why`。實測 28 張：2 張彩色、2 張零塊走一段式，其餘 24 張走漫畫路線。
「原想的 ≥2 塊」不採用：單泡、少字的正常漫畫頁會被分出去，同一話前後不一致。

## 漫畫畫法（`manga_render.py`，從原型 `render_min.py` 來）
- 只在泡內遮罩裡擦字（擦成泡的底色），不出泡。
- 直書維持直書（中文直書標點轉直式）；橫書的框照橫書。
- 字級以原字大小為準、放不下才往下縮，有下限；低於下限仍放不下 → 不擦不寫、算 `missed`。
- 換欄不拆詞（原型的缺點）、欄數不超過泡內可用寬度；「!?」「…」等併排符號不縮小。
- 字重：用現有 renderer 同一套字型檔，挑粗一級（原型偏細）。
- 注音（振假名）併在主文一起擦。

## 提示 `image-manga-v1.md` 要點
- 圖上每個紅框有編號；逐個回 `[id, 原文, 譯文, cat]`，不回座標。
- 一個框一句話（跨欄接成一句再翻）；振假名不算原文；口吻照原文（常體／敬體、結巴照樣）。
- 框裡不是字 → `none`；是擬聲／狀聲 → `sfx`；作品標題、話數、宣傳字 → `title`；已是目標語言 → `same`。
- 框外還有該翻的台詞／旁白 → 在 `unboxed` 回個數（不翻）。
- 沒有 json-schema（照現有圖片路徑），靠解碼驗證＋重試。

## 設定
- `image.manga`（預設 true）：設定頁「漫畫頁先找對話框再翻」一列，三語標題與說明；關掉＝全部走一段式。
- 不新增逾時設定：偵測另有固定上限，Claude 與畫圖沿用現有的。

## 分階段（每階段：實作 → 測試 → Codex 審 → 在 worktree 提交）
1. 偵測：`manga_detect.py`（從 scratchpad `two-stage\detect_v2.py` 整理進來；含進入條件、標號圖、stdin／stdout 協定）＋合成測試圖＋真 Python 測試；本機樣本（scratchpad，不進 git）用環境變數 `YAKURU_MANGA_SAMPLES` 指路徑跑一遍當回歸（沒設就跳過；基準＝`two-stage\gen\v2\*.json` 的框，逐框 IoU ≥ 0.8）。
2. 畫法：`manga_render.py`＋測試（合成圖：擦字不出泡、直書、放不下算 missed）。
3. 接線：`image-manga.js`、`image.js`、提示、快取、設定頁、打包清單、版本號＋Node 測試（假 Claude／假行程：漫畫路線、退回一段式、偵測失敗退回、partial 各種、快取三把鍵互不干擾、取消、關機、維護鎖）。
4. 驗收：本機樣本＋真 Claude（≤12 次）出對照圖逐張看；Edge 在 ≥2 個讀得到的站＋少年ジャンプ＋（分享分頁，要使用者按允許 → T 卡）截圖看。

## 測試方式
- Node：`npm test` 全過；新測試列在上面第 3 階段。
- 真 Python：`image-manga-render.test.js`（有 venv 才跑）。
- 回歸：既有 `image*.test.js` 不改斷言（`image.manga` 在這些測試的預設值要讓一段式路徑照舊被測到——假偵測回「不是漫畫」或設定關掉）。
- 打包：`make-release.test.js` 新清單。

## 不做什麼
- 不下載、不裝任何偵測模型或新套件。
- 不改一段式的提示、renderer、快取鍵。
- 不改腳本、不加回應欄位（沒畫上去的數量仍只用 `partial` 表示）。
- 不翻擬聲、不翻標題；不做彩色漫畫專用處理（判不是就走一段式）。
- 不做腳本端提高擷取解析度（另一題，等這條做完看 548 寬的結果再說）。

## 第 1 階段做完後的修訂（實測定案）
- 「像漫畫」的條件（`manga_detect.py` 的 `route()`，任一條成立就回 `false`）：`color`（有顏色的像素 > 2%）、`small`（短邊 < 400px）、`empty`（沒有台詞框）、`text-heavy`（字區裡的墨水佔全部墨水 > 15%）、`long-text`（一段字 > 120 字）、`no-vertical`（一塊直書都沒有）、`shape`（高 < 1.2 倍寬而且找不到中縫）。
- 實測：repo 負樣本 62 張＋合成負樣本 9 張 **0 張誤判**；真實樣本 24 張裡 21 張仍走漫畫路線（被擋的 3 張是標題頁／標誌頁／章名頁，都沒有台詞，退回一段式＝現況）；仍走的頁台詞框 119／119 與基準一致。原定「至少 22 張」沒達到：章名頁的數字和負樣本「直式灰階照片配一行橫書說明」完全一樣，以負樣本為準。
- **已知限制**：`no-vertical` 表示橫書的漫畫（中文／韓文／英文版、條漫）一律走一段式（＝現況），這一版不處理。
- 偵測固定單執行緒（多執行緒時編號順序可能跟核心數有關）；錯誤碼 `DETECT_UNAVAILABLE`／`DETECT_FAILED`／`IMAGE_TOO_LARGE`／`IMAGE_UNSUPPORTED`。
- 合成負樣本在測試時才產生到暫存資料夾、不進 git。

## 第 3 階段的做法（接線）
- 程式結構：`image.js` 的 `runImageJob` 在一段式的譯圖快取之前呼叫 `runMangaRoute`（回 false＝這次走一段式）；漫畫的共用工作 `startManga` 和一段式的 `startShared` 共用 claude 階段（`enqueueClaude`：urgent 排隊、隔離自檢、思考開關、取消）與畫圖階段（`renderStage`：等 render 名額、失敗記一筆）。兩支 Python 的呼叫共用 `image-render.js` 匯出的 `runScriptOnce`／`checkOutputImage`／`scriptFailure`／`cleanStats`。
- 測試替身：`image.test.js`、`image-http.test.js` 測一段式，在測試設定裡把 `image.manga` 關掉（斷言不改；只有 `image-http` 的「PUT 設定後的 image 區塊」那一條因為多了一個鍵跟著加 `manga`）；「開著但不是漫畫」和關著時回應與送給 Claude 的內容逐字相同，由 `image-manga.test.js` 比對。
- 退回一段式時的交接：`runMangaRoute` 回 false 前把這位等待者的 `entry.stage` 設回 `'start'`、`entry.claudeRec` 清掉、`desc.route` 拿掉，等待者（`state.jobs` 的 entry）不動、接著走一段式；漫畫工作的 render 名額由 `renderStage`（或偵測）的 finally 在 `rec.promise` 結算前還回，`rec` 結算後由 `registerRec` 從 `state.claude` 移除；共用同一份漫畫工作的各個 entry 各自退回，再照一段式的方式併成一件。`renderStage` 的 `soft` 讓這種失敗只記 log、不記紀錄。
- `decodeMangaOutput` 判空白用 JS 的 `\s` 加上 Python `str.strip()` 也算空白的 `\x1c–\x1f`、`\x85`（畫法用 `strip()`）。
- 偵測和畫圖共用一個 render 名額：偵測中（平常約 0.5 秒，最壞到逾時 15 秒）別的圖的畫圖要等。
- `unboxed>0` 的頁不寫快取：翻回看過的頁會再呼叫一次 Claude（第 4 階段實測時看次數）。
- 不改 `render/manga_detect.py`、`render/manga_render.py`（協定夠用）；腳本不改。

## 審查紀錄
- Codex plan-review（needs-attention，5 條全採納）：①`-I -B` 下匯入不到同資料夾的模組 → 用 `__file__` 明確載入＋照正式啟動方式測；②進入條件沒有用「不是漫畫的圖」驗過 → 加負樣本與「0 張誤判」的驗收條件、判不準退回一段式；③新的解碼沒有寫出現有的長度／筆數上限 → 補上、快取讀回同一套檢查、舊腳本 80 塊上限照舊；④漫畫快取鍵漏寫 `model` → 補上＋測試；⑤`image.manga` 要進同工作的鍵 → 進門取快照、放進 `jobKey`＋測試。
