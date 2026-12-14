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

**做法**：新版在最上層啟動成功後，把框架啟動流程的原始碼（自足的一小段，幾 KB）連同簽章寫進 GM 儲存 `loader.frameBoot`。
外殼在框架裡先找這份片段：驗過就執行它；沒有、驗不過、被隔離、頁面不准動態執行 → 跑外殼內建的同一段流程（退路）。

**片段怎麼產生（不靠「函式清單＋JSON 序列化」——正規表示式等常數 JSON 化會壞掉，Codex 第 1 輪第 1 點）**

- 把框架握手用到的東西收成兩個**完全自足**的函式（函式內不引用任何外面的名字）：
  - `frameProto()`：回傳握手協定的工具（`frameMsg`／`frameMsgOf`／`frameSizeOk`／`frameTopOrigin`／`parseFrameSession`／`frameSessionLive`／`frameSessKey`／`isFrameSid`）與常數（`FRAME_SID_RE`、`FRAME_RESIZE_MS`、尺寸門檻）。常數就寫在函式裡面（正規表示式是字面值，`toString()` 原樣保留）。腳本最上層用 `const { frameMsg, … } = frameProto();` 取用，最上層的內層程式照舊用這些名字，不重複寫一份。
  - `frameBootMain(host, proto)`：現在 `awaitFrameSession` 的內容，改成只透過 `host` 與 `proto` 做事。
- 片段原始碼＝`'(' + frameBootMain.toString() + ')(host, (' + frameProto.toString() + ')())'`。內建退路直接呼叫 `frameBootMain(host, frameProto())`——**同一份程式兩種跑法**，不會有兩套邏輯。
- 測試在乾淨的 `vm` 環境執行片段原始碼（只提供 `host` 與假的 `window`／`location`／`document`），實際跑完 hello、ping、sid 三種訊息；函式裡若引用了外面的名字，這裡會直接 ReferenceError（這條驗的是「自足」，不是權限）。

**外殼給片段的 `host`（片段只能透過它碰外面）**

| 成員 | 用途 |
|---|---|
| `boot(frame)` | 握手成功後啟動（外殼接著 `bootLoaderMain(frame)`）。**整個框架只會生效一次**：片段與內建退路共用同一個旗標，第二次呼叫沒有作用 |
| `safeGet(key, def)` | 讀 GM 儲存 |
| `diag(name, data)` | 記診斷 |
| `realTop` | 外殼先取好的 `unsafeWindow.top`（沙箱裡的 `window.top` 可能是包過一層的；`new Function` 編出來的程式拿不到 `unsafeWindow`，所以由外殼傳——Codex 第 1 輪第 2 點）。拿不到時是 `null` |
| `on(target, type, fn, opts)` | 註冊事件。外殼記下每一筆，並把 `fn` 包一層：丟例外 → 進「失敗處理」 |
| `timer(fn, ms)`／`clearTimer(id)` | 計時器，同樣由外殼記下、包一層 |

**片段是可信程式，不是沙箱**（和覆蓋版同一個簽章來源；它拿得到 `window`、`document`）。`host.on`／`host.timer` 的目的不是限制權限，而是讓外殼在失敗時解除得乾淨。為了不讓人不小心繞過（Codex 第 2 輪第 3 點：`window.addEventListener(...)` 是成員存取，查自由識別字查不到），測試對這兩個函式的原始碼做**禁用名稱檢查**：`addEventListener`、`removeEventListener`、`setTimeout`、`setInterval`、`clearTimeout`、`clearInterval`、`requestAnimationFrame`、`requestIdleCallback`、`MutationObserver`、`ResizeObserver`、`IntersectionObserver`、`onmessage`／`onload`／`onresize` 這些名字不論以識別字、`.名字`、還是字串（`['名字']`）出現都算違規；計算式成員存取 `x[expr]` 只在兩種情況禁止：緊接著呼叫（`x[expr](…)`）、或 `x` 是 `window`／`document`／`self`／`globalThis`／`top`／`parent`／`host`。**一般的索引讀取照常允許**——現行 `frameTopOrigin` 用 `ancestors[ancestors.length - 1]` 取最外層祖先的來源來驗證寄件者，這個檢查要原樣保留（Codex 第 3 輪第 2 點；測試確認「來源和最外層祖先不合就不理」仍成立）。這是防手滑的檢查，不是安全邊界。另有反向測試：故意寫入各種繞過寫法，檢查都會被擋。

**失敗處理（Codex 第 1 輪第 3 點：失敗不一定同步、也不一定沒有副作用）**

- 編譯失敗（`new Function` 丟例外）：還沒有任何副作用 → 隔離、改跑內建退路。
- 執行中失敗——不論是片段初始化到一半丟例外，還是之後某個事件／計時器回呼丟例外：外殼 (1) 把這個片段標成已失效，之後它的所有回呼都不再執行；(2) 把它經 `host.on`／`host.timer` 註冊的東西全部解除；(3) 隔離；(4) 若 `boot` 還沒生效過，改跑內建退路（退路自己重新註冊、重新打招呼；最上層本來就容忍重複的 hello）。`boot` 已經生效過就不再啟動第二次，只做 (1)～(3)。
- 診斷：`loader-frame { mode: 'snippet'|'builtin', version, reason }`、失敗時 `loader-frame-fail { phase: 'compile'|'init'|'callback', name }`（只記例外型別名稱）。

**紀錄與驗證**

- 紀錄：`{ schema: 1, version, code, signature, origin, savedAt }`；`signature`＝`HMAC-SHA256(通行碼, version + '\n' + code)`（沿用 `hmacSha256Hex`）。大小上限 64 KB。純函式 `validateFrameBoot`（仿 `validateOverrideRecord`）。
- 外殼在框架裡（`bootFrame`）依序檢查，任一不過就跑內建退路：
  1. `loader.frameBoot` 有紀錄。
  2. `loader.disabled` 不為真（跟覆蓋版同一個開關）。
  3. 紀錄的版本比外殼自己的版本新（一樣或更舊就沒有意義——所以**剛重裝完會是內建退路**，這是正常的）。
  4. 來源等於目前配對的伺服器、簽章正確；不過 → 重讀確認儲存裡仍是同一個簽章才清掉。
  5. **簽章不在 `loader.bad`（隔離清單）裡**（Codex 第 1 輪第 4 點）。
  6. 頁面准許動態執行。
- 寫入（發佈）時機：最上層 `startBrowser` 成功後。條件全部成立才寫：儲存裡沒有紀錄或紀錄的版本比自己舊；自己這份片段的簽章不在 `loader.bad` 裡（壞過的同一份不再重新發佈）；`loader.disabled` 不為真。內建版與覆蓋版都會寫。
- **伺服器把自動更新關掉時（Codex 第 3 輪第 3 點）**：現有的 `clearForServerOff`（查新版收到 403 `USERSCRIPT_UPDATE_DISABLED`）只清覆蓋版，片段會留著、還開著的新版分頁也會再發佈。改成：(a) `clearForServerOff` 一併清 `loader.frameBoot`（同樣先重讀確認）；(b) 同時寫 `loader.serverOff = true`，下一次查新版成功（200）才清掉；(c) 發佈條件與 `bootFrame` 的檢查都加一條「`loader.serverOff` 不為真」。
- 隔離時清紀錄：重讀儲存，簽章仍是失敗的那一份才清（別的分頁可能剛換成更新的版本，不可清掉人家的）。
- **協定相容要雙向（Codex 第 2 輪第 1 點）**：片段是各分頁共用的，會出現四種組合——新最上層×舊框架、舊最上層×新片段（還開著的舊分頁、不准動態執行而跑內建版的最上層頁、覆蓋版被隔離後退回內建版的頁面，底下的框架都可能拿到較新的片段）。規則：
  - **基線協定＝現行的 hello／ping／sid 三種訊息與現有欄位，永遠要能單靠它完成握手**。任何一方都不可以「沒收到新欄位就不啟動」。
  - **`v` 永遠是 1，不可以拿來宣告新能力**（Codex 第 3 輪第 1 點，已對照程式：現行 `frameMsg` 每則都帶 `v: 1`，`frameMsgOf` 對 `v !== 1` 一律丟棄——拿 `v` 升號會讓舊的一方把整個握手丟掉）。
  - 新能力一律是選配，放在**另一個欄位 `caps`**（字串陣列；舊解析器只看 `v`／`imtLite`／`sid`／`n`，多的欄位會被忽略）。每一方送出的每則訊息都帶自己的 `caps`；只有在**已經收過對方帶某項能力的訊息之後**才使用那項能力，沒收過就當對方只會基線。兩個新版第一次交換：框架的 hello 帶 `caps` → 最上層的 sid 帶 `caps` → 之後雙方都知道。
  - 寫進 `frameProto` 的註解；測試見五之 9。

**為什麼不讓框架直接跑整份覆蓋版**：每個框架（含廣告框架）都要驗 650 KB 的簽章、編譯整份程式，一頁十幾個框架就是幾百毫秒；也違反「框架平常只打招呼、其他什麼都不做」的設計。小片段幾 KB，成本可忽略。

### 2. 查新版的間隔與逾時可由新版調整

`host.configure({ checkGapMs, timeoutMs })`：覆蓋版啟動時可呼叫一次，外殼把值夾在安全範圍內（間隔 1 分鐘～24 小時、逾時 3～30 秒）後採用；
不呼叫就用外殼預設值。這樣之後想縮短「改完多久會換上」不用重裝。

### 3. 外殼版本號＋「需要重裝」自動提示

先講清楚「外殼」的邊界（Codex 第 1 輪第 6 點：片段和可調參數正是不用重裝的部分，不可以算進去）：

- **外殼＝只有重裝才換得掉、而且新版換不掉的程式**：分流、選版本、驗證、執行與隔離、查新版、`bootFrame`、`host` 介面。原始碼裡用一對註解標記框起來。
- **不算外殼**：`frameProto`／`frameBootMain`（放在標記外面；它們靠片段更新）、查新版的間隔與逾時（靠 `host.configure`）。

兩個數字：

- `SHELL_VERSION`（外殼自己是第幾版，這次＝2）：標記範圍裡的程式有改就加一。交給覆蓋版的 `host.shell`＝這個數字（舊外殼沒有這欄＝1）。
- `SHELL_NEEDED`（這一版腳本**至少**要搭配第幾版外殼才算正常）：只有在「沒有新外殼就做不到」時才調高。只改片段、只改內層的版本不動它。

行為：

- 覆蓋版發現 `host.shell < SHELL_NEEDED` → 照樣能跑（退到舊外殼做得到的），記診斷 `loader-shell-old`。
- 設定頁：伺服器回報最新檔的 `SHELL_NEEDED`（從檔案解析），設定頁上安裝版自己在 `<html>` 標 `data-imt-shell`。**舊安裝版不會有這個屬性（Codex 第 2 輪第 2 點）**，判斷規則：
  - 有 `data-imt-userscript`（現有的屬性，舊版也會標）而沒有 `data-imt-shell` → 外殼第 1 版。
  - 兩個都沒有 → 沒裝腳本（照現有的未安裝警示，不顯示這個提示）。
  - 屬性是腳本稍後才加上去的：沿用未安裝警示現有的等待方式（觀察 `<html>` 的屬性變動＋逾時），等到 `data-imt-userscript` 出現再判斷，不在一載入就下結論。
  - 安裝版的外殼版本小於 `SHELL_NEEDED` → 在「網頁翻譯」區顯示「安裝的腳本外殼較舊，請按『重新安裝腳本』」。
  - 測試用**改版前的實際腳本**（從 git 取 0.15.18 那一份）在模擬瀏覽器載入設定頁：有 `data-imt-userscript`、沒有 `data-imt-shell` → 提示出現。
- 測試：標記範圍的雜湊變了而 `SHELL_VERSION` 沒變 → 失敗；只改 `frameBootMain` 的內容 → 雜湊不變、`SHELL_NEEDED` 不變、設定頁不出現提示。

## 三、這次本身要重裝一次

動到外殼，所以這版裝好後要使用者重裝一次；之後框架啟動流程、查新版間隔的改動都不用再重裝。
**和 Haas 接入的階段 3 併成同一次重裝**（YouTube 只跑安裝版，Haas 的錯誤文字本來就要重裝才看得到）。
報告上寫清楚：「這版要重裝一次；之後這類改動不用」。

重裝之後仍然要重裝的情況（無法避免，報告上一併列出）：改腳本標頭（J）、改外殼的驗證與執行流程（D、E、G）、
YouTube／X／設定頁上的任何腳本改動（另案）。

## 四、安全

- 片段和覆蓋版同一個信任來源：只有通過簽章驗證的版本（或安裝版自己）才會寫片段；外殼執行前再驗一次簽章與來源。
- 片段是可信程式（簽章驗過才執行），不是沙箱：它在頁面的腳本環境裡跑、碰得到 `window`／`document`，但拿不到 GM 網路請求與寫儲存（外殼沒有傳給它）。它該做的事和現在的 `awaitFrameSession` 一樣（聽訊息、讀紀錄、決定要不要啟動），事件與計時器經 `host` 註冊是為了失敗時能解除乾淨。
- 壞片段：編不過、初始化或回呼丟例外都會解除它註冊的東西、隔離、退回內建退路；同一份不會再被發佈或執行。
- 「停用自動更新」選單同時清掉片段。
- 框架裡為了驗簽要讀通行碼（現在框架在握手成功前不讀）：只在儲存裡有片段時才讀，讀了只用來算簽章，不送出。

## 五、階段與測試

**階段 1（單一 commit，版本號跟當時最新版接著排，`SHELL_VERSION`=2）**

- 外殼：`bootFrame`、`validateFrameBoot`、`host`（含 `on`／`timer`／`realTop`）、失敗處理、`host.configure`、`host.shell`。
- 內層：`frameProto`／`frameBootMain`（由 `awaitFrameSession` 改寫）、最上層啟動後發佈片段、`SHELL_NEEDED` 檢查。
- 伺服器：回報 `shellNeeded`；設定頁提示。
- 測試：
  1. 片段原始碼在乾淨 `vm` 可執行，實際處理 hello、ping、sid；握手的既有測試改成對「內建退路」與「片段」兩種跑法各跑一次，結果相同。
  2. 禁用名稱檢查（見二之 1）＋反向測試（各種繞過寫法都被擋）。
  3. `realTop`：訊息來源是沙箱的 `window.top`、或是 `host.realTop`，兩種都接受；都不是就不理。
  4. 外殼在框架裡：有合法且較新的片段 → 跑片段；無片段／簽章錯／來源不合／版本不比安裝版新／停用／**簽章在隔離清單裡** → 跑內建退路。
  5. 片段編譯錯 → 隔離、改內建退路，握手仍成功。
  6. 片段初始化到一半丟例外（已註冊一個事件之後）→ 該事件被解除、隔離、內建退路接手、`boot` 只生效一次。
  7. 片段的事件回呼／計時器回呼丟例外 → 同上；`boot` 已生效過時不重新啟動。
  8. 失敗後同一份片段不會被重新發佈（隔離清單擋下）；失敗的當下儲存裡已被別的分頁換成更新的紀錄 → 不清掉那份新的。
  9. 協定相容雙向，對手用**改版前 0.15.18 的實際 `frameMsg`／`frameMsgOf`**（從 git 取）：(a) 新版最上層×舊框架 → 握手成功；(b) 新片段×舊最上層 → 握手成功，舊解析器收下帶 `caps` 的訊息不丟棄；(c) 新片段×新最上層第一次交換後選配能力才啟用；(d) 新版送出的每則訊息 `v` 都是 1。
  10. `host.configure` 夾範圍；舊外殼（沒有 `configure`／`shell`／`frameBoot`）下覆蓋版照常啟動。
  11. 外殼雜湊與 `SHELL_VERSION` 的檢查（見二之 3）。
  12. 停用選單清掉片段。
  13. 查新版收到「伺服器已關閉自動更新」：已存的片段被清掉、框架改跑內建退路；另一個還在跑新版的分頁之後不再發佈片段；伺服器重新開放（查新版回 200）後恢復發佈。

**階段 2（真機，Edge）**

1. 使用者重裝一次（和 Haas 階段 3 同一次）。重裝後框架顯示 `loader-frame mode=builtin`（片段版本不比安裝版新，正常）；GAAHLERI 商品頁兩個別網域框架有翻、顯示原文一起還原（截圖）。
2. **驗目的本身（不重裝）**：(a) 改 `frameBootMain` 裡一個看得見的診斷欄位並升版；(b) 等過查新版的間隔後載入設定頁，看到 `loader-update ok`（此時只是把新版存起來）；(c) 開一個一般網站的最上層頁面——新版在這裡執行並發佈片段；(d) 重新整理 GAAHLERI 商品頁（讓框架重新建立）→ 框架的 `loader-frame` 顯示 `mode=snippet`、版本是新版，內容照樣有翻（截圖）。
3. 設定頁：裝舊外殼時出現「請重新安裝」提示、重裝後消失（截圖）；只升片段的那一版不出現提示。
4. 類型表各類代表頁回歸。

## 六、風險

- 片段是兩個自足函式的原始碼：有人在裡面引用了外面的名字 → 測試 1、2 會失敗（乾淨環境 ReferenceError、白名單檢查）。
- 儲存值跨框架慢一拍：框架可能讀到舊片段或沒片段 → 退路是內建流程，功能不壞，只是那一次用舊邏輯。
- 外殼變大一點點（多一個驗證函式與 `bootFrame`）；不影響一般頁面啟動時間（最上層流程不變）。

## 七、審查紀錄
- **Codex 第 1 輪（needs-attention，4 high＋2 medium，全部採納）**：(1) 常數用 JSON 序列化會把正規表示式變成空物件 → 改成兩個自足函式、原始碼原樣當片段；(2) 片段拿不到 `unsafeWindow` → 外殼經 `host.realTop` 傳；(3) 失敗不一定同步、可能留下已註冊的事件 → 事件與計時器一律經 `host` 註冊，外殼可全部解除，`boot` 只生效一次；(4) 隔離只記不查 → 執行前、發佈前都查，清紀錄前重讀比對；(5) 真機步驟做不出預期結果 → 改成「重裝後是內建退路；升版 → 存新版 → 最上層頁面執行並發佈 → 重新建立框架」；(6) 外殼版本規則把可換的部分也算進去 → 明訂外殼邊界，`SHELL_VERSION` 與 `SHELL_NEEDED` 分開。
- **Codex 第 2 輪（needs-attention，1 high＋2 medium，全部採納）**：(1) 相容只講了新最上層×舊框架 → 改成雙向，基線協定永遠可單獨完成握手、新能力靠協定號選配；(2) 設定頁認不出舊安裝版 → 用現有的 `data-imt-userscript` 判斷「有裝但沒有外殼版本＝第 1 版」，用改版前的實際腳本測；(3) 自由識別字白名單擋不住成員存取 → 明講片段是可信程式不是沙箱，改成禁用名稱檢查＋反向測試。
- **Codex 第 3 輪（needs-attention，1 high＋2 medium；已到 3 輪上限，不再送審）**：三條都已修進本檔，**其中 high 那條修正後沒有再經 Codex 看過**——(1) `v` 現行就是固定 1 且嚴格驗證，不能拿來宣告能力 → 改用獨立的 `caps` 欄位；(2) 禁用計算式成員存取會擋掉現行的祖先來源驗證 → 只禁「緊接呼叫」與「對全域物件」兩種；(3) 伺服器關閉自動更新時片段沒跟著停 → 一併清除並加 `loader.serverOff`。實作完成後的 diff 會送 Codex 審，屆時特別請它看協定相容那段。
