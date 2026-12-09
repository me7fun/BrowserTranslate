# imt-lite 載入器瘦身：安裝版那一層盡量不放會變的邏輯

來源：使用者 2026-12-09 要求（經家裡電腦的對話轉達）。目的＝減少要使用者手動重裝腳本的次數。
當天 14:38 那次重裝，是因為「內嵌框架裡怎麼啟動（等最上層握手）」寫在安裝版那一層，載入器換不掉。

## 一、現況盤點：哪些邏輯只有重裝才換得掉

腳本是同一個檔兩種跑法：Tampermonkey 裝的那份跑「外殼」（`bootLoader`），外殼再決定跑內建版還是跑 GM 儲存裡驗過簽章的覆蓋版
（覆蓋版以 `__IMT_LOADER__` 進場、只跑 `startBrowser`）。下列都在外殼，改了要重裝才生效：

| # | 外殼裡的邏輯 | 位置 | 之後會不會改 |
|---|---|---|---|
| A | 檔尾分流（Node 測試／覆蓋版／外殼） | 檔尾 | 幾乎不會 |
| B | 最上層還是框架（`bootLoader`） | `bootLoader` | 不會 |
| C | **框架啟動流程**：打招呼（hello）、回應 ping、收 sid、尺寸門檻、太小先欠著等 resize、核對工作階段紀錄 | `awaitFrameSession`＋它用到的 `frameMsg`／`frameMsgOf`／`frameSizeOk`／`frameTopOrigin`／`parseFrameSession`／`frameSessionLive`／`frameSessKey`／`FRAME_RESIZE_MS` | **會**（一天內改了三版：0.15.6、0.15.12、握手相關修正） |
| D | 選哪一版：設定頁→內建；停用；紀錄驗簽；隔離清單；頁面不准動態執行→內建 | `decideBoot`、`bootLoaderMain` 結尾 | 很少 |
| E | 執行與保護：編譯、`bootOk` 確認、啟動失敗隔離、執行中崩潰 2 次隔離 | `runOverride`、`quarantine`、`onRuntimeTeardown` | 很少 |
| F | 查新版：兩次至少隔 10 分鐘（各分頁共用）、逾時 10 秒、什麼時候查（設定頁與 Prime Video 頁載入完；其餘由內層 `notifyPlayerOpen` 通知） | `scheduleCheck`、`LOADER_CHECK_GAP_MS`、`LOADER_TIMEOUT_MS` | **可能**（間隔今天就讓人以為「沒換版」） |
| G | 收新版時的驗證：大小上限 2 MB、版本要更大、簽章、來源 | `onLatest`、`validateUpdateResponse`、`LOADER_MAX_CODE_BYTES` | 很少（上限改過一次） |
| H | 選單「停用／啟用自動更新」、設定頁的 `data-imt-loader` 標記 | `registerLoaderMenu`、`markSettingsPage` | 很少 |
| I | 交給覆蓋版的東西：GM 函式清單、`host`（`isOverride`／`bootOk`／`onRuntimeTeardown`／`notifyPlayerOpen`／`frame`） | `LOADER_PARAMS`、`loaderArgs` | 新增 GM 權限時（標頭也要改，本來就得重裝） |
| J | 腳本標頭（`@match`／`@grant`／`@connect`／`@run-at`） | 檔頭 | 少；改了一定要重裝，無解 |

另外「YouTube、X、設定頁只跑安裝版」（D 的兩條：設定頁、頁面不准動態執行）不在這次範圍。

## 二、要搬的：C（框架啟動流程）；順手做：F 的參數可由新版調整

### 1. 框架啟動流程改成「可換的小片段」

**做法**：覆蓋版在最上層啟動成功後，把自己那份框架啟動流程的原始碼（自足的一小段，幾 KB）連同簽章寫進 GM 儲存
`loader.frameBoot`。外殼在框架裡先找這份片段：驗過就執行它；沒有、驗不過、頁面不准動態執行 → 跑外殼內建的 `awaitFrameSession`（現行程式原樣留著當退路）。

- 片段內容＝`awaitFrameSession` 與它依賴的函式／常數，由腳本在執行時用函式原始碼字串組出來（`frameBootSource()`：
  清單裡每個函式 `.toString()`＋常數用 `JSON.stringify` 寫成 `const`）。清單寫死在一處，測試在乾淨環境（`vm`，只給片段宣告要的參數）跑它，
  缺依賴就失敗。
- 紀錄：`{ schema: 1, version, code, signature, origin, savedAt }`；`signature`＝`HMAC-SHA256(通行碼, version + '\n' + code)`（沿用現有的 `hmacSha256Hex`）。
  大小上限 64 KB。
- 寫入時機：覆蓋版（或內建版）在最上層 `startBrowser` 成功、且儲存裡的片段版本比自己舊或不存在時寫一次。內建版也寫——
  這樣使用者剛重裝完（覆蓋版還沒下載）框架也用得到同版片段，而且之後版本只會往上。
- 外殼在框架裡（新的 `bootFrame`）：
  1. 讀 `loader.frameBoot`；沒有 → 內建流程。
  2. `loader.disabled` 為真 → 內建流程（跟覆蓋版同一個開關）。
  3. 版本不比外殼自己的新 → 內建流程（片段只在比安裝版新時才有意義）。
  4. 驗來源（等於目前配對的伺服器）與簽章；不過 → 內建流程，並把那筆清掉。
  5. `new Function('host', code)` 執行，`host`＝`{ boot(frame), safeGet, diag }`（只給這三個：啟動、讀儲存、記診斷）；
     編譯或執行丟例外 → 把片段的簽章記進 `loader.bad`、清掉片段、同一次載入改跑內建流程（此時還沒有任何副作用）。
  6. 診斷：`loader-frame { mode: 'snippet'|'builtin', version, reason }`。
- 片段握手成功後呼叫 `host.boot(frame)` → 外殼照舊 `bootLoaderMain(frame)`（選哪一版、隔離等都不變）。
- **協定相容**：最上層可能是新版、框架還在跑舊片段或內建流程（剛換版、或儲存值慢一拍——見知識庫「儲存值跨框架慢一拍」）。
  所以握手訊息維持向後相容：新版最上層必須照舊回應舊版的 hello／ping；要改訊息格式時加欄位、不改既有欄位的意義。寫進程式註解與測試。

**為什麼不讓框架直接跑整份覆蓋版**（另一個做法）：每個框架（含廣告框架）都要驗 650 KB 的簽章、編譯整份程式，
一頁十幾個框架就是幾百毫秒；也違反「框架平常只打招呼、其他什麼都不做」的設計。小片段幾 KB，成本可忽略。

### 2. 查新版的間隔與逾時可由新版調整

`host.configure({ checkGapMs, timeoutMs })`：覆蓋版啟動時可呼叫一次，外殼把值夾在安全範圍內（間隔 1 分鐘～24 小時、逾時 3～30 秒）後採用；
不呼叫就用外殼預設值。這樣之後想縮短「改完多久會換上」不用重裝。

### 3. 外殼版本號＋「需要重裝」自動提示

- 外殼加 `SHELL_VERSION`（整數，這次＝2）；交給覆蓋版的 `host.shell`＝這個數字（舊外殼沒有這欄＝1）。
- 腳本另有 `SHELL_NEEDED`（這份程式要搭配的外殼版本）。覆蓋版發現 `host.shell < SHELL_NEEDED` → 照樣能跑（功能退到舊外殼做得到的），
  並記診斷 `loader-shell-old`。
- 設定頁：伺服器回報最新檔的 `SHELL_NEEDED`（從檔案解析），設定頁上安裝版自己標 `data-imt-shell`；兩者不合時在「網頁翻譯」區顯示
  「安裝的腳本外殼較舊，請按『重新安裝腳本』」。之後哪一版需要重裝，使用者在設定頁就看得到，不用等我說。
- 規則寫進檔頭註解：**改到外殼（第一節表格任何一列）就要把 `SHELL_VERSION` 加一**；測試檢查「外殼區段的雜湊變了但 `SHELL_VERSION` 沒變」會失敗
  （外殼區段用兩個註解標記框起來，測試算雜湊、和測試檔裡記的對照）。

## 三、這次本身要重裝一次

動到外殼，所以這版裝好後要使用者重裝一次；之後框架啟動流程、查新版間隔的改動都不用再重裝。
**和 Haas 接入的階段 3 併成同一次重裝**（YouTube 只跑安裝版，Haas 的錯誤文字本來就要重裝才看得到）。
報告上寫清楚：「這版要重裝一次；之後這類改動不用」。

重裝之後仍然要重裝的情況（無法避免，報告上一併列出）：改腳本標頭（J）、改外殼的驗證與執行流程（D、E、G）、
YouTube／X／設定頁上的任何腳本改動（另案）。

## 四、安全

- 片段和覆蓋版同一個信任來源：只有通過簽章驗證的版本（或安裝版自己）才會寫片段；外殼執行前再驗一次簽章與來源。
- 片段拿到的 `host` 只有三個函式；拿不到 GM 網路請求、寫儲存。它能做的事和現在的 `awaitFrameSession` 一樣（聽訊息、讀紀錄、決定要不要啟動）。
- 壞片段：編不過或執行丟例外就隔離並退回內建流程；不會讓框架裡的腳本整個失效。
- 「停用自動更新」選單同時清掉片段。
- 框架裡為了驗簽要讀通行碼（現在框架在握手成功前不讀）：只在儲存裡有片段時才讀，讀了只用來算簽章，不送出。

## 五、階段與測試

**階段 1（單一 commit，版本號跟當時最新版接著排，`SHELL_VERSION`=2）**

- 外殼：`bootFrame`、片段驗證（純函式 `validateFrameBoot`，仿 `validateOverrideRecord`）、`host.configure`、`host.shell`。
- 內層：`frameBootSource()`、最上層啟動後寫片段、`SHELL_NEEDED` 檢查。
- 伺服器：`/api/meta`（或現有回報腳本版本的地方）多回 `shellNeeded`；設定頁提示。
- 測試：
  1. `frameBootSource()` 在乾淨 `vm` 可執行、握手行為與內建 `awaitFrameSession` 的既有測試全數相同（同一組測試跑兩種實作）。
  2. 外殼在框架裡：有合法片段 → 跑片段；無片段／簽章錯／來源不合／版本不比安裝版新／停用 → 跑內建流程。
  3. 片段編譯錯、執行丟例外 → 隔離、清除、同次載入改內建流程，握手仍成功。
  4. 新版最上層對舊版框架訊息仍回應（協定相容）。
  5. `host.configure` 夾範圍；舊外殼（沒有 `configure`／`shell`）下覆蓋版照常啟動。
  6. 外殼區段雜湊變了而 `SHELL_VERSION` 沒變 → 測試失敗。
  7. 停用選單清掉片段。

**階段 2（真機，Edge）**

1. 使用者重裝一次（和 Haas 階段 3 同一次）。
2. GAAHLERI 商品頁（捐款橫幅、點數面板兩個別網域框架）：console 看到 `loader-frame mode=snippet`，框架內容有翻、顯示原文一起還原（截圖）。
3. **驗目的本身**：不重裝，只改片段裡一個看得見的診斷欄位、升版 → 設定頁載入一次 → 同一頁框架的 `loader-frame` 版本變成新版。
4. 設定頁：裝舊外殼時出現「請重新安裝」提示、重裝後消失（截圖）。
5. 類型表各類代表頁回歸。

## 六、風險

- 片段是用函式原始碼字串組的：有人改了 `awaitFrameSession` 用到新函式卻沒加進清單 → 測試 1 會失敗（乾淨環境缺依賴）。
- 儲存值跨框架慢一拍：框架可能讀到舊片段或沒片段 → 退路是內建流程，功能不壞，只是那一次用舊邏輯。
- 外殼變大一點點（多一個驗證函式與 `bootFrame`）；不影響一般頁面啟動時間（最上層流程不變）。
