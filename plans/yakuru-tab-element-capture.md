# 分享分頁改用 Element Capture（restrictTo）擷取，跟讀不再藏譯圖

> 第 3 版。草案由唯讀規劃代理產出（Opus），Claude 修訂；已依獨立代理第 2 次審查（12 條）、第 3 次審查（6 條）與實測（scratchpad `elcap2/results.md`，Edge 159）改過，見計畫審查紀錄。分兩包，連續做、一起發一版（0.15.79／0.16.21）。限制只在跟讀開著時建立，跟讀結束就解除；沒開跟讀時整條走舊路。限制後裁出的頁面縮回建立當下的整頁倍率，送伺服器的圖和舊路同尺寸（偵測規則只在這個尺寸驗過，放大出來的沒有多的細節）。行號是起草時的位置，實作以函式名為準。標「未驗證」的都還沒實測或還沒讀碼確認。

## 既有知識

- **知識庫**：`docs/knowledge/pitfalls/overlay-on-third-party-images.md` 第 4 節和 `decisions/manga-two-stage.md` 都沒寫 Element Capture，沒有現成結論可以沿用。這兩頁在主線，這個分支還沒合進來（內容和這裡引用的相符）。`pitfalls/heuristic-rules-under-adversarial-review.md` 的結論在本計畫有兩處直接影響：
  - 「有沒有換頁」改成每一輪取樣直接比底下的畫面（週期性狀態檢查），不再用「使用者動了」去猜。
  - 限制目標仍是用規則挑的，所以挑完要用狀態驗證：限制後的影格要合格、元素要在目標裡、堆疊環境要真的成立。不合格就退回舊路，不靠多補幾條規則。
- **`pitfalls/tampermonkey-sandbox-not-isolated.md`**：Edge＋Tampermonkey 上腳本和網頁跑在同一個環境。影響：腳本環境裡直接拿得到 `RestrictionTarget` 的機會高，本計畫只用腳本環境裡的那一個，不做 `unsafeWindow` 備援。
- **`overlay-on-third-party-images.md` 第 3 節「不改網站的 DOM」**、`plans/yakuru-page-capture.md` 的同類原則（不為了命中而改網頁元素的樣式或屬性）。本計畫的取捨：Element Capture 要求目標自成堆疊環境，所以最多只在一個網站元素（限制目標）上寫一個 `isolation` 屬性；目標已經是堆疊環境就不寫；寫了的在跟讀結束、退回、串流停掉時還原。
- **`plans/yakuru-tab-capture.md`**
  - D.2：讀不到底下，所以用「使用者動了」代替「畫面換了」，已知會多收。
  - B.4：校準標記同時證明分享的是這個分頁，也證明座標換算是對的。本計畫保留它：每次舊路擷取照舊放標記，限制的嘗試接在標記對上之後；解除限制時也用四角標記確認回到整頁。
- **`plans/yakuru-page-follow.md`**
  - C 段：藏起來 → 從串流比 → 藏滿 3 秒才顯示回來。
  - 審查第④條：顯示回來後第 2／5／10 秒補看，防網站晚換頁。
  - 這兩條都是替「疊層蓋著就看不到底下」代打。限制生效而且每一輪都拿得到判定時，這個前提不存在，代打可以拿掉；拿不到判定時照舊。
- **`plans/done/yakuru-follow-tab-quiet.md` 審查紀錄**
  - C′（學 DOM 訊號）被否決，理由是用規則猜持續狀態不收斂。本計畫不學任何 DOM 訊號。
  - 事實：腳本 1,143,659 位元組，上限 2 MiB。
- **限制路的「換了」是單次判定就收**（同讀得到的 canvas）。限制後的影格含目標子樹裡畫在 canvas 上方的東西（控制列、提示、章末面板），這些東西一出現就可能被判成換頁、收掉重送。實測（少年ジャンプ＋，一般版面）：滑鼠移動、點中央、滾輪，約 60 個取樣簽章差都是 0；閱讀器的頁首與工具列都在目標外；叫不出疊在 canvas 上的選單；全畫面模式沒測（本計畫本來就不在全畫面做）。規則不改，階段 A 量一項（見實機驗收）。
- **試驗結果**
  - 第一輪（Edge 158，scratchpad `elcap/`）：
    - 不加 `isolation:isolate` 時 `restrictTo` 照樣成功，但之後一格都不出、也不報錯；這時 `<video>` 手上仍留著限制前的整頁舊格。
    - 「有新影格」不代表目標內容變了。
    - 有 clone 時 `restrictTo` 會失敗；偶爾會回 `OperationError: Not implemented.`。
    - 有重畫時，`restrictTo(null)` 約 30 ms 後出整個分頁的第一格。
    - 目標平移出畫面時影格越來越窄，完全移出後一格都不出。
  - 第二輪（Edge 159，scratchpad `elcap2/results.md`，項目 M1–M11）。本計畫直接依賴的有：
    - 少年ジャンプ＋的 `.js-horizontal-viewer` 在分享列出現後是 1241×626，限制後影格 2482×1252，整頁 2512×1522。分享列讓 `innerHeight` 從 808 變 761。
    - 1×1 CSS px 的 ping 每次都讓限制後的軌道剛好出一格（20/20，12–26 ms），顏色差多少沒差別。ping 被同一個宿主裡的不透明元素整個蓋住時一格都不出（不限制、限制各 10 次 ping，都是 0 格）。
    - 同一格動畫幀內切兩次回到原值不出格（0/20）；三色輪替每次都出格（20/20）。
    - 影格的 `metadata.captureTime` 有值，和 `performance.now()` 同一時間軸；靜止時 ping 到影格回呼最長 25.6 ms，40 次的 `captureTime` 都晚於 ping 1.1–1.9 ms；翻頁動畫中出現過 ping 之前拍、ping 之後才送到的影格，`captureTime` 分得出來。`expectedDisplayTime` 閒置後會是很久以前的值，不能用。
    - 每格動畫幀都 ping 時（這台 rAF 約 128 Hz、串流約 30 fps），「`captureTime` 晚於最近一次 ping」幾乎永遠不成立。
    - `restrictTo(null)` 0.4–1.3 ms resolve；之後頁面靜止就 1 秒內 0 格，`<video>` 一直留著限制後的舊格；有重畫時 20–36 ms 出整頁格。四角標記在限制中讀不到、解除後四角都讀得到。
    - 限制中把視窗改大再解除：整頁格被串流尺寸上限截住（2726×1800，不是 `innerWidth`×2），和限制前的大小不同。
    - 倍率：原生 DPR1 的機器一開始分享 `devicePixelRatio` 就變 2，限制後倍率 k＝整頁倍率 k0＝2；強制 1.5 時 k＝1.5、k0＝1.4992。視窗改大後兩邊被尺寸上限截得不一樣，k0／k 從 1 變 0.937。捲動時 k 不變（V 高 626 到 11 都是 2.000）。
    - 滾輪一格捲 100 px、不翻頁，限制後影格跟著變矮。第一格滾輪影格晚 340 ms 才跟上版面。捲動停下後最後一格可能是捲到一半的舊畫面，之後不再出格：不 ping 時停下後 1.1 秒內沒有對得上的影格，每格動畫幀都 ping 時 253 ms 對上（捲動剛停下時製造的重畫不一定被拍成影格）。
    - 部分可見的比對（基準圖裁成同一截，各自算簽章，用 `pageSigChanged` 比）：見 0.6 的 `TAB_PART_MIN` 依據。直接拿基準簽章的對應列來比不能用（同一頁就差 19–42）。
    - 兩路（整頁路、限制路）同一頁的簽章：DPR1 時 canvas 高 626.27、可見框高 626，兩路裁切差一列，14 頁裡 5 頁被 `pageSigChanged` 判成換了（平均差都 ≤7.46，是差很大的格子 ≥16）；DPR1.5 時 14 頁都沒超過。
    - 建立限制：`fromElement` 0.1–0.2 ms、`restrictTo` 1.6–1.7 ms，18.8–21.6 ms 有第一格合格影格。限制中拿掉 `isolation` 立刻不出格，補回後 31 ms 恢復。少年ジャンプ＋閱讀器往上五層都不是堆疊環境，不寫 `isolation` 都不出格。
    - 翻頁時目標方框不動、影格不中斷（6 次，最大間隔 40–48 ms）。
- **靜態限制**（`userscript-static.test.js`）
  - 圖片段範圍：`// 圖片翻譯（游標移到圖上`（12052）到 `// 寫作輔助面板（快速鍵叫出`。
  - 第 543 行：圖片段不可出現 `unsafeWindow`。
  - 第 549 行斷言 `setTimeout(` 剛好 6 個；第 554 行不可有 `setInterval(`。
  - 圖片段裡 `MutationObserver` 和 rAF 沒有計數限制。
  - 診斷行不可帶 url／src／text 等字（第 520–527 行）。
  - 本計畫不加任何 `setTimeout`／`setInterval`：等待一律用 rAF 迴圈、`requestVideoFrameCallback` 與 Promise。

## 目標

1. 在支援的瀏覽器上、跟讀開著、分享的是這個分頁時，分享中的串流改成「只拍閱讀器容器」。Yakuru 的疊層、按鈕、狀態框、懸浮球都在容器外，拍不進去。
2. 限制生效期間：
   - 擷取、裝上前再驗、跟讀取樣都不藏任何東西、不放標記。
   - 「有沒有換頁」每 `PAGE_SIG_MS` 一輪，直接比底下的畫面；元素只有一部分看得到也比（看得到的比例至少 `TAB_PART_MIN`）。換了就收（同讀得到的 canvas）。
   - 譯圖只在「這張有有效判定」（0.5）時持續顯示、忽略使用者的按鍵、點擊、滾輪；拿不到判定的那一張照舊路的規則藏起來（`followHold`）。
   - 位置動了照現在的方框裁、不重送。
3. 沒開跟讀、不支援、沒生效、中途失效、跟讀結束：走舊路，行為和 0.15.78 相同（舊路的規則一條都不改；基準來自另一路的紀錄照 0.6 跨路比對，代價最多多翻一次）。唯一的例外：跟讀不是用 Alt+P 結束、而且當次有解除限制時，還顯示著的 tab 譯圖會收掉（理由見 0.8）。讀得到 canvas 的站（comic-walker、heros-web）零行為變化。
   - 只在跟讀中啟用是待使用者確認的 P2-A1 選項 a（預設）。之後要擴到沒開跟讀，是在這個設計上加做，不用改本計畫的結構。
4. 版號：腳本 0.15.78 → 0.15.79、程式 0.16.20 → 0.16.21。伺服器不改。

## 涉及檔案

- `yakuru/userscript/translate.user.js`
  - 純邏輯段（約 5649–5747）：`tabCropRect` 加可省略的原點參數；新增純函式 `tabLimDims`；常數 `TAB_LIM_TRIES`（5）、`TAB_ISO_READD`（3）、`TAB_PART_MIN`（0.4）、`TAB_REF_KEEP`（4）、`TAB_PING_MS`（100）、`TAB_MOVE_MAX`（3 × `FOLLOW_HOLD_MS`）、`TAB_STALL_MS`（500）。
  - 圖片模組 `startImage`（12095–14420）：
    - 狀態宣告（12147–12156）
    - `srcChanged`（12416）、`drop`（12450）、`tick`（12490）
    - `send`（12792；tab 紀錄的欄位在 12832 記下）
    - `followEnd`（13471）、`followTick`（13727）、`followOne`（13776）、`followHold`（13828）、`followPeek`（13843）
    - `tabStop`（14003）、`tabCleanup`（14021）、`onTabAct`（14038）、`watchTab`（14067）
    - `tabCapture`（14114）、`tabRecheck`（14146）、`tabHide`、`tabGrab`（14226）、`tabCut`（14331）、`tabPeek`（14342）、`sigOf`（多一個可省略的「只縮來源的這一塊」參數）
    - 新增的 `lim*` 函式（含 `limSince`、`limJudgeAll`／`limJudge`、`limValid`、`limHoldAll`）與 `tabGrabLim`、`tabTargetOf`、`markHits`、`holdStyle`、`refKeep`／`refDrop`
  - 版號：第 4 行 `@version`、第 33 行 `VERSION`。不動 `[shell-begin]`～`[shell-end]`。
- `yakuru/package.json`：version。
- `yakuru/settings.html` 第 2322 行一帶：分享分頁用法的三語文字（包 2）。
- 測試：
  - `yakuru/test/userscript-image.test.js`：`makeEnv`（520）、假 `getComputedStyle`（566–570）、`makeDom` 的假 `<video>`（364–372）、`tabEnv`／`tabSnap`／`tabDraw`（3371–3450），以及新測試。
  - `yakuru/test/settings-i18n.test.js`：7290–7301（包 2）。
  - 版號樣本：`userscript-static:87、282–283`、`userscript-browser:504`、`userscript-google:13–14`、`userscript-image:1215、1226`、`userscript-live:2333`、`userscript-plamo:67`、`userscript-script-gate:32、58`。載入器測試 `userscript-browser`、`userscript-webpage-browser` 裡當「比安裝版新的覆蓋版」的樣本照以往做法順移一版（0.15.79→0.15.80、0.15.80→0.15.81），安裝版本身的樣本 `data-imt-userscript` 改成 0.15.79。

## 步驟（分階段）

### 0. 共同設計（兩包共用的決定與理由）

以下的函式都收串流物件 `t`（建立時的那一條），不直接讀全域的 `tab`；要停串流時只在 `tab === t` 時才 `tabStop`。這樣舊串流的收尾不會動到新串流。

#### 0.1 什麼時候試限制、限制目標怎麼選

**什麼時候試。** 接在擷取（`tabCapture` 呼叫的 `tabGrab`）的標記段之後：四個校準標記都對上，就已經證明分享的是這個分頁，也拿到一格整頁影格與它的倍率。限制的嘗試直接用這一組標記當起點，不另外放一次標記。所以：
- 使用者選錯分頁時，標記段先 `tabStop('wrong')`，不會走到限制。
- 讀得到的 canvas、img、blob、bg 永遠不會產生 `kind:'tab'` 的紀錄，也不會有串流，新程式碼不會執行。
- 試的條件：`follow` 開著、支援（0.4）、`!t.lim`、`!t.unlim`、`!t.limNo`、`t.limFails < TAB_LIM_TRIES`（0.8）。
- 只在擷取時試，`tabRecheck` 的再驗不試：建立限制要放標記、藏宿主，再驗是裝上前的最後一步，不該多藏一次。再驗的那一路和紀錄的基準不同時，照 0.6 的跨路規則比。
- `tabGrab` 本來就由 `tabQueue` 一次只跑一個，兩張同時擷取時第二張進來已經看得到第一張的結果，不會重複嘗試。
- 成功的那一次擷取直接用限制後的影格裁切、算 `sig`；失敗才照舊路裁。

**新函式 `tabTargetOf(t, els)`。** `els` 是現在整張看得到的 tab 紀錄（`phase!=='idle'`）的元素，加上正在擷取的那張。翻過去停在畫面外的舊頁不算。

1. 用既有的 `followUp`（組合樹祖先、穿過 shadow host）取每個元素的祖先鏈，留下所有人共同的祖先，排除 `body`、`html`。不用 `contains`，因為它不穿 shadow root。
2. 留下同時符合下列各條的祖先 `n`：
   - (a) `n.getBoundingClientRect()` 整個在視窗內（各邊容許 `TAB_FULL_TOL`）。只在建立當下檢查；建立之後目標部分捲出畫面是正常狀態（V 變小），不退回。
   - (b) 每個 `els` 的方框都在 `n` 的方框內（容許同上）。
   - (c) 計算樣式：`display` 不是 `contents`／`inline`／`none`，`transformStyle` 不是 `preserve-3d`，`followShown(n)` 成立。（未驗證：`preserve-3d` 是否真會讓限制失效，照規格先排除。）
   - (d) 不在 `t.limBan` 裡，也不是 `t.limBan` 裡任何元素的子孫。只有 `outside` 退回的目標會進 `t.limBan`（0.8）：目標選錯的證據是它的內層會移動，不往內挑。
   - (e) 圖片宿主與懸浮球宿主都不在 `n` 裡面：`!followUp(host).includes(n)`，懸浮球用 `doc.getElementById(BALL_ID)` 的祖先鏈做同樣的檢查。圖片宿主掛在 `<html>` 底下（`ensureHost` 補掛也是 `doc.documentElement.appendChild`，12229），正常情況恆成立；這是宿主被搬進網站容器時的防線。
3. 在留下的祖先裡一律挑**最外層**的。它是不是堆疊環境只決定要不要寫 `isolation`（0.2），不影響挑哪一個。
4. 一個都沒有就回 `null`，理由 `notarget`，這一次擷取照舊路走，不計次。頁面被捲到候選不整個在視窗內也是 `notarget`；下一次擷取再試。

選容器之前（`limTargetFor`）先看支援（0.4）；支援但這條串流的 `<video>` 還沒通知過任何一格（`t.vfcSeen`：標記段或 `onLimFrame` 的回呼被呼叫過才設）→ 理由 `novfc`，不呼叫任何限制的 API、不計次、不設不再試，這一次照舊路，之後的擷取再看一次。理由：建立與解除都只能靠新的一格的通知確認；有 `requestVideoFrameCallback` 卻不通知時，建立會等不到影格而退回、解除也確認不了而停掉分享。

**為什麼挑最外層。** 會隨翻頁移動的是「每頁的外包層」和「整條橫向軌道」：
- 前者整個在視窗內，「最近、整個在視窗內」的規則會誤選它。
- 後者比視窗寬，(a) 自動排除。
- 比軌道更外層、整個在視窗內的容器（GigaViewer 的 `.js-horizontal-viewer`、`section.js-viewer`；測試替身裡的 `wrap`）方框固定，翻頁不會移出畫面（實測翻頁 6 次方框都不動）。
- 外層多包進來的工具列、廣告只會讓影格多一點，不影響正確性；舊路本來就拍整個分頁。

**和 `followRootOf` 的關係。** 兩者不共用。`followRootOf` 只給 `followGone` 判斷閱讀器還在不在：多個 anchor 時取組合樹上最近的共同祖先；一個 anchor 時往上走、取第一個有兩個以上子元素的祖先。它可能正好是每頁外包層或軌道。限制目標只掛在串流上（`t.lim.target`）。

**選錯會被狀態檢查接住。** 目標的規則是猜的；接住它的是四道狀態檢查：建立時影格要合格（0.4）；每 `PAGE_SIG_MS` 的 `limCheck` 發現看得到的元素不在目標裡就退回（0.5）；取樣時跟讀要看的頁整張看得到卻不在目標裡（例如跨頁的另一半掛在別的外包層、不在閱讀區所以 `limCheck` 不看它）也退回（0.5）；拿不到判定的紀錄照舊路藏起來（0.6）。

**疊層一定在目標外。**
- 圖片宿主只有 `ensureHost` 掛在 `<html>`，沒有任何地方會把它搬進網站容器。
- 會被搬進對話框容器並用 popover 顯示的是反白翻譯的宿主（`startSelection` 的 `homeHost`，還原是 `homeBack`／`homeReset`，21178–21215），和圖片疊層無關。它若被搬進目標容器會被拍進去，但舊路的 `tabHide` 本來也不藏它，所以和現在一樣，列入風險。
- 防線：`tabTargetOf` (e) 加上 `limCheck`（0.5）：圖片宿主或懸浮球宿主一旦在目標裡面就退回。

#### 0.2 堆疊環境與 `isolation`

- **`limStackCtx(n)`**：看計算樣式，任一成立就算已經是堆疊環境、不寫任何東西：
  - `isolation === 'isolate'`；
  - `position` 是 `fixed`／`sticky`；或 `position` 不是 `static` 而且 `zIndex !== 'auto'`；
  - `transform`、`filter`、`backdropFilter`、`perspective`、`clipPath`、`maskImage` 任一不是 `none`；
  - `opacity < 1`；`mixBlendMode` 不是 `normal`；
  - `willChange` 含 `transform`／`opacity`／`filter`；`contain` 含 `paint`／`layout`／`strict`／`content`。
  - 未驗證：這些情況是否都符合 Element Capture 的要求。建立時的影格檢查（0.4）會驗；不合格就是一次失敗，照 0.8 計次。
- **寫。** `limIsoOn(target)`：先記下 `{ old: style.getPropertyValue('isolation'), pri: getPropertyPriority('isolation') }`，再 `style.setProperty('isolation', 'isolate', 'important')`；寫完讀 `computed(target).isolation`，不是 `isolate` 就當這個目標失敗（理由 `iso`）。
- **還原。** `limIsoOff(lim)` 用在跟讀結束、退回、`tabStop`、模組出錯。只在目前的值仍是我們寫的（`isolate` 而且 `important`）時才寫回原值與原優先順序（同 `undoSwap` 的規則），網站改過的保留。沒寫過就什麼都不做。
- **被網站覆寫或堆疊環境消失。** `limCheck` 每次看一次：
  - 我們寫過而 `computed(target).isolation` 不是 `isolate`，或沒寫過而 `limStackCtx(target)` 不再成立 → 寫（或重寫）`isolation`，回 `'pause'`（這一段不開新的一輪），每段限制最多 `TAB_ISO_READD`（3）次，診斷記一行。
  - 超過次數 → 退回（理由 `iso`）。每翻一頁就整段重寫容器 style 的閱讀器會因此退回，屬安全方向。
  - 「樣式還在、卻不出格」由 0.5 的看門狗接住。
- **`limEnd`、`limIsoOff`、`tabGrab` 收尾裡和限制有關的部分都不包 `g()`**：模組停用後 `g()` 直接返回（12172–12174），包了就不會還原。用一般函式加 try／finally。

#### 0.3 ping 與影格

- **ping 元素**（`t.ping.el`）：宿主裡一個 1×1 CSS px、`position:fixed`、視窗左緣垂直置中、`pointer-events:none` 的元素。它在目標外，拍不進去，只用來製造「別處有重畫」。
  - 層級：z-index 高於宿主裡所有自己的元素（譯圖疊層 `.ov`、狀態框、按鈕、校準標記）。理由：ping 被同一個宿主裡的不透明元素整個蓋住就一格都不出；譯圖疊層是不透明的，頁面貼到視窗左緣時會蓋住左緣中點。
  - 不放在四個角：四角是校準標記的位置。
  - 三個相近的顏色輪替（同一格裡切兩次也不會回到原值）。
  - 建立限制時放上，`limOff` 做完或 `limEnd` 時拿掉。
- **`onLimFrame(now, meta)`**（rVFC 迴圈，從建立限制到 `limOff` 做完）：記下最近一格 `t.vf = { cap: meta.captureTime, w: meta.width, h: meta.height }`；`cap > t.ping.at` 時 `t.ping.wait = false`（最近一次 ping 有回應了）。
- **`limPing(rafNow)`** 是唯一的 ping 入口。建立、一輪、`tabGrabLim`、`limOff` 都只呼叫它，而且都在 rAF 回呼裡呼叫、帶該回呼的時間戳。回傳這次可以用的 ping 時刻，沒有就回 0：
  - 同一格動畫幀（時間戳相同）裡已經 ping 過 → 不切換，回同一個 `t.ping.at`。
  - `t.ping.wait` 還在（最近一次 ping 還沒回應）而且距 `t.ping.at` 未滿 `TAB_PING_MS` → 不切換，回 0。
  - 否則換下一個顏色，`t.ping.at = performance.now()`（切換之後讀），`t.ping.wait = true`，回 `t.ping.at`。所以沒有回應的 ping 滿 `TAB_PING_MS` 就換下一色再 ping 一次，一直到有回應或等待的人放棄為止。
  - 軌道狀態改變（`restrictTo(rt)` 或 `restrictTo(null)` resolve）時清掉 `t.ping.wait`：之前的 ping 等的是舊狀態的影格，新狀態要自己重新 ping。
  - 理由：每格動畫幀都 ping 時，「`captureTime` 晚於最近一次 ping」幾乎永遠不成立；同一格切兩次回原值不出格。
- **`TAB_PING_MS`（100 ms）** 代打的狀態是「這一次重畫沒有被拍成影格」。依據：實測靜止時 ping 到影格最長 25.6 ms，串流約 30 fps，100 ms 約三個影格間隔；捲動剛停下時製造的重畫可能不出格（不 ping 時 1.1 秒內沒有對得上的影格，每格動畫幀都 ping 時 253 ms 對上）。
- **每個等待的人記自己的 `since`。** 建立（0.4）、一輪（0.5）、`tabGrabLim`（包 1）、`limOff`（0.8）各自從開始等起，每格動畫幀：
  - 還沒有 `since`：呼叫 `limPing`，回傳不是 0 就記成 `since`（自己開始等之後的第一個 ping）。
  - 已經有 `since`、還沒等到合用的影格，而最近一次 ping 已超過 `TAB_PING_MS` → 再呼叫 `limPing`。沒有回應、或有回應但那一格不合用（例如大小還是舊的），都照這個間隔重發。
  - `since` 不跟著重發往後推。
- **頁面沒在畫的那一格不算（`TAB_STALL_MS`，500 ms）。** 分頁切到背景、視窗最小化、鎖定螢幕時動畫幀停掉，回來的第一格和上一格可能隔好幾秒。單一格動畫幀和上一格隔超過 `TAB_STALL_MS`：限制的每一個等待（`limWait`、建立、`tabGrabLim`、`limOff`、一輪取樣的看門狗）與有效判定的靜止累計都不算這一格，從這一格重新起算（`limSince`）；需要的話照 `TAB_PING_MS` 重新 ping。生效中的一輪取樣另外作廢重開（`since` 重新取：停頓前 ping、停頓中才送到的影格不拿來判），有效判定當場逾期，退回 `moving` 的計時從這一格重新起算（連續的停頓格只算第一格，見 0.5）。單次停頓不因此退回、計次或停分享。舊路的等待不變。依據：看得見的頁面動畫幀至少每秒 2 格；門檻比 `TAB_FRAME_MS` 短，一格停頓就算，不會先被當成等滿。
- **新鮮度只用 `captureTime`，對 `since` 比。** 影格 `cap > since` 才算這次等待開始之後拍的。不可以對最近一次 ping 比：每次重發都會把門檻往後推，串流約 30 fps 時可能永遠對不上。`expectedDisplayTime` 不用。建立時第一格沒有數值型的 `captureTime` → 理由 `nocapt`（0.4）。
  - 唯一的例外是解除（`limOff`）：要解除的串流可能就是因為 `nocapt` 建立失敗的那一條，影格不帶 `captureTime`。這時改看「`since` 之後又通知了新的一格」（`onLimFrame` 記的格數），再加上四角標記都讀得到（限制中的影格讀不到標記），兩個都成立才算解除完成。
- **等影格的地方一律自己 ping。** 不假設頁面會自己重畫：解除後、捲動停下後的靜止頁面不會補出新格。
- **用的那一格要是畫在 `<video>` 上的那一格。** 裁切前再確認 `video.videoWidth／videoHeight` 和 `t.vf` 的寬高相同；不同（又來了一格）就等下一格動畫幀。

#### 0.4 建立限制：`tabGrab` 的限制段

**支援偵測。**
- `startImage` 開頭和留住 `getDisplayMedia` 一樣，先留住腳本環境裡的 `RestrictionTarget.fromElement`：
  ```js
  const limFrom = (() => { try { return typeof RestrictionTarget !== 'undefined' && RestrictionTarget && typeof RestrictionTarget.fromElement === 'function' ? RestrictionTarget.fromElement.bind(RestrictionTarget) : null; } catch (_) { return null; } })();
  ```
- 執行時另外要 `typeof track.restrictTo === 'function'`、`typeof video.requestVideoFrameCallback === 'function'`。缺任何一個就是 `unsupported`，這條串流不再試，不呼叫任何限制的 API。有這個函式但還沒通知過任何一格 → `novfc`（0.1）。

**有上限的等待。** `limWait(promise)`：和一個數動畫幀的計時賽跑，超過 `TAB_FRAME_MS` 回 `{ timeout: true }`，否則回 `{ value }` 或 `{ error }`（頁面沒在畫的那一格照 0.3 重新起算）。`fromElement`、`restrictTo(rt)`、`restrictTo(null)` 三個 await 都經過它，所以佇列不會被一個不回的 Promise 卡死。

**流程。** `tabGrab` 的標記段（`stage==='mark'`）四個標記都對上時，原本是拿掉標記進 `clear` 段；現在條件成立（0.1）時先進限制段（`stage='lim'`），這時宿主藏著、標記還在：

1. 記下建立當下的整頁倍率 `t.limK0`＝標記段對上那一格的 `tabScale(videoWidth, videoHeight, innerWidth, innerHeight)` 的 `sx`。
2. `target = tabTargetOf(t, els)`，沒有就 `notarget`，直接進 `clear` 段照舊路。`!limStackCtx(target)` 時 `limIsoOn(target)`。
3. `rt = limWait(limFrom(target))`，再 `limWait(track.restrictTo(rt))`。
   - 被拒（含 `OperationError: Not implemented.`）→ `reject`。
   - 逾時 → `timeout`：軌道狀態不明，走第 5 步的解除；解除也不成就 `tabStop('limit')`。
4. **證明影格只剩目標。** 標記一直留著。`restrictTo(rt)` resolve 之後放上 ping 元素、啟動 `onLimFrame`，照 0.3 ping、沒回應就重發，只看 `cap > since` 的影格：
   - resolve 之後的第一格沒有數值型的 `captureTime` → `nocapt`。
   - **是不是整頁影格**：用 `tabScale(videoWidth, videoHeight, innerWidth, innerHeight)` 在視窗四角讀標記；讀到任何一個就是整頁影格，不合格。
   - **合格**＝不是整頁影格，而且 `tabScale(videoWidth, videoHeight, V.w, V.h)` 兩軸一致（V＝目標方框 ∩ 視窗；順便得到倍率 k）。
   - 超過 `TAB_FRAME_MS`：一格新鮮的都沒來 → `silent`（沒有堆疊環境時就是這樣）；有來但都是整頁影格 → `noeffect`；有來、不是整頁、大小不合 → `ratio`。
5. **失敗的收尾**（有呼叫過 `restrictTo(rt)` 才需要）：`limOff(t)`（0.8），標記已經在就沿用。成功 → `limIsoOff`、依理由計次（0.8），拿掉標記進 `clear` 段，照舊路裁。`limOff` 不成 → `tabStop('limit')`，這次擷取回 `imgPageUnreadable`。
6. **成功。** 建立 `t.lim`（見下），在一格合格的新鮮影格上同步呼叫 `read()` 並裁切（0.7），回傳帶 `via:'lim'`。標記與宿主的恢復照 `finish` 原本的 finally。實測這一段約 20 ms，這次擷取多藏的時間可以忽略。
7. 診斷：`tab-grab` 那一行加 `lim`（`ok`／理由）、`k`、`limMs`、`tag`（目標的 tagName，不帶網址或 class）、`limFails`。

`t.lim = { target, rt, iso, isoReadds: 0, round: null, roundAt, stuckAt, n: 0, checkAt, geo, prevAt, stalled, paused, sampling, idle: 0, lapse: false, sum }`（`roundAt`＝最近一輪完成的時刻，建立時＝建立完成；`idle`＝那之後累計的靜止時間；`stuckAt`＝退回 `moving` 的計時起點；`stalled`＝上一格是停頓格；`lapse`＝有效判定已逾期、譯圖已照「沒有判定」藏過，下一輪完成才清掉；`sampling`＝取樣時刻那一格的倍率、V 與逐張判定；`sum`＝上一輪判定的摘要）。

**`tabGrab` 的回傳。** `{ frame: { c, w, h }, at, via }`，`via` 是 `'full'`（舊路）或 `'lim'`。`tabCapture` 把 `via` 帶在結果裡，`via==='lim'` 而且編碼成功時也帶出送出去的那張 canvas（`ref`，0.6），不 release；`send`（12832）把它們記成 `ent.sigVia`、`ent.ref`（經 `refKeep`），`via==='lim'` 時設 `ent.limOkAt`（`performance.now()`，見 0.5 的有效判定），並清掉 `ent.limChanged`。`send` 因為 `!live()` 丟掉結果時要 release `ref`。

**限制段進行中的中斷**（按 Alt+P 還原、track ended、全螢幕、模組出錯）：都會走 `tabGrab` 的 `finish`。`finish` 多做一件事：這次擷取呼叫過 `restrictTo(rt)` 而還沒確認解除時，`limIsoOff`，並在 `tab === t` 而且軌道還活著時發一次 `limOff`、存成 `t.unlim`（0.8）。標記、懸浮球、宿主 z-index 照原本的 finally 還原。

**這一段的時間常數只有 `TAB_FRAME_MS` 與 `TAB_PING_MS`（0.3）。** `TAB_FRAME_MS` 代打「我們呼叫的 API 會回來」與「我們製造的重畫 → 管線送出一格」，都是我們親手觸發的，不是在猜網站的行為。限制段期間 `grabEnd` 已經設著，`tabPeek` 照既有規則回 `null`，不需要另外的忙碌旗標。

#### 0.5 生效期間：一輪一輪取樣、幾何靜止、看門狗

**`limRound(rafNow)`**：限制生效時由 `tick` 每格動畫幀呼叫（取代 `tick` 裡的 `followTick()`）。

1. **量幾何。** 記下 `innerWidth`、`innerHeight`、V（目標方框 ∩ 視窗）、每張 tab 紀錄（`phase!=='idle'`）的方框。和上一格動畫幀比，任一邊差 1 px 以上（同 `followSame`）就是**在動**。這一格和上一格隔超過 `TAB_STALL_MS`（0.3）＝**停頓格**：進行中的一輪作廢重開（`since` 重新取）、看門狗從這一格重新起算、有效判定當場逾期（`tab-lim-hold why:stall`，見下面的「判定逾期」）；`lim.stuckAt` 在一段連續停頓格的第一格設成這一格（之後連續的停頓格不再重設）。
2. **在動時**：
   - 不開新的一輪；進行中的一輪作廢（`lim.round = null`）。
   - 看門狗不計時，不因為等不到影格或影格大小不合而退回。
   - 有效判定照牆上時間逾期（不凍結，見下面的「有效判定」）。
   - 每 `PAGE_SIG_MS` 仍跑一次不取鍵的 `followTick`（和 `limCheck` 回 `'pause'` 時相同，見第 3 步），所以 `followGone`、全螢幕檢查、讀得到的候選照常。
   - **出口**（每格都看，在動或靜止都一樣）：`now − lim.stuckAt > TAB_MOVE_MAX`（＝3 × `FOLLOW_HOLD_MS`）→ `limDrop('moving')`，計次。`stuckAt` 在一輪完成時設成那一格，`limCheck` 回 `'pause'`（目標不在畫面裡）的每一格、停頓格（上一步）重新起算。它代打的狀態是「這個頁面一直比不成一輪」：版面不會停下來、動動停停讓每段靜止都短到一輪做不完、或看得見卻一直每格都停頓；這種頁面回舊路後行為和 0.15.78 相同。靜止而一直沒有合格影格的情況先由看門狗（第 6 步，`silent`）接住。
3. **距上一次 `limCheck` ≥ `PAGE_SIG_MS`**：跑 `limCheck`（它只看結構與方框、不需要影格，在動時也跑）。回退回理由 → `limDrop(理由)`；回 `'pause'`、或這時在動 → 不開新的一輪，改跑一次不取鍵的 `followTick`（下面）。
4. **靜止、沒有進行中的一輪、距上一輪完成 ≥ `PAGE_SIG_MS`** → 開一輪：`lim.round = { at: rafNow, since: 0, still: 0 }`。
5. **進行中的一輪**（靜止時）：
   - 照 0.3 等影格：還沒有 `round.since` 就呼叫 `limPing` 取得；沒有回應、或有回應但那一格大小還是舊的（對不上 V×k），照 `TAB_PING_MS` 重發，等大小對上。
   - **取樣時刻**＝這一格動畫幀同時符合：`round.since` 之後 V 與各紀錄方框都沒再變、`t.vf.cap > round.since`、`tabScale(t.vf.w, t.vf.h, V.w, V.h)` 兩軸一致（得到這一格的 k）、`<video>` 上的就是這一格（0.3）。
   - 在取樣時刻統一做，順序固定：先逐張判定所有已送出的 tab 紀錄（`limJudgeAll`，0.6），再跑取鍵的 `followTick`（`tabPeek` 對判定時裁過的元素直接用同一個鍵，不再裁一次）。做完 `lim.roundAt = lim.stuckAt = rafNow`、`lim.idle = 0`、`lim.lapse = false`、`lim.n++`、`lim.round = null`。
   - 這一輪跟讀要看的頁（整張看得到的候選，含靠並排規則進來的跨頁另一半）不在目標子樹裡或不在 V 裡：`tabPeek` 不給鍵並記下，這一輪做完就 `limDrop('outside')`。限制後的影格永遠看不到它，不退回的話那一頁永遠不翻；`limCheck` 的 `outside` 只看閱讀區裡的候選，接不到它。
6. **看門狗**：這一輪開始後累計的靜止時間超過 `TAB_FRAME_MS` 還沒有取樣時刻 → `limDrop('silent')`。重發不重新計時；頁面沒在畫的那一格照 0.3 重新計時。生效中的大小不合不另外算 `ratio`：在動時不計時；靜止後影格大小一直對不上 V×k，算在這裡。

**跟讀的取樣由 `limRound` 帶動。** 限制生效時 `followTick` 不照自己的節流跑，每 `PAGE_SIG_MS` 最多跑一次，只在兩個時刻：
- 取樣時刻：取鍵。`tabPeek` 只在這時回鍵（其他時候回 `null`），所以每一個鍵都來自「這一輪開始等之後拍的影格」。
- `limCheck` 回 `'pause'`、或在動時：不取 tab 類的鍵。`followGone`、全螢幕檢查、換網址後兩輪的 `followHere` 複查、讀得到的候選照常。
- `follow.round` 只在這兩個時刻各加一，所以 `prev.round === round - 1` 的「緊鄰兩輪」照常成立。拿不到 tab 鍵的那一輪不寫 `follow.last`，下一次要重新連兩輪才算穩定（安全方向）。

**`limCheck()`**：依序看，回空字串（可以開新的一輪）、`'pause'` 或退回理由。不需要影格：
1. `t.track.readyState === 'ended'`：交給既有的 `tabStop`。
2. `target.isConnected === false` 或 `!followShown(target)` → `gone`。
3. 圖片宿主或懸浮球宿主在目標裡面（`followUp(host).includes(target)`）→ `host`。
4. 堆疊環境不成立（0.2）→ 寫或重寫 `isolation`，回 `'pause'`；超過次數 → `iso`。
5. **`outside`**：看兩種元素——tab 紀錄（`phase!=='idle'`），以及屬於閱讀區的讀不到的候選（`pageCandidates` 裡 `unreadable` 的、看得到的方框至少一半在 `follow.region` 裡，同 `followMine` 的第二條）。任一張「看得到的部分（方框 ∩ 祖先裁切 ∩ 視窗）佔方框 ≥ `TAB_PART_MIN`」卻不在目標子樹裡、或看得到的部分不在 V 裡（容許 `TAB_FULL_TOL`）→ `outside`。
6. V 是空的 → `'pause'`。

第 5 步排在第 6 步之前：目標整個移出畫面、新頁出現在別的容器裡時，V 是空的，但 `outside` 會先成立，不會靜靜停住。

**有效判定**（`limValid`）＝限制生效中、`ent.limOkAt >= lim.roundAt`（最近完成的那一輪拿到「沒換」，或這張是在那之後用限制路擷取、送出的），而且沒有逾期：
- `now − lim.roundAt ≤ FOLLOW_HOLD_MS`（牆上時間，在動也算）；
- `lim.idle`（`lim.roundAt` 之後累計的**靜止**時間，在動與停頓格不算）≤ `PAGE_SIG_MS + TAB_FRAME_MS`；
- 這一段還沒判過逾期（`lim.lapse`，停頓格也會設）；
- 現在離上一格動畫幀沒超過 `TAB_STALL_MS`（停頓回來、第一格動畫幀之前的使用者動作也不算）。

譯圖在限制期間能持續顯示、能忽略使用者動作，條件都是這一個。

**判定逾期的當下就處理。** 最近一輪完成後超過 `FOLLOW_HOLD_MS`（例如一直在動、動動停停讓每段靜止都短到一輪做不完）、或累計靜止時間超過 `PAGE_SIG_MS + TAB_FRAME_MS`、或停頓格：逾期當下就把 done 而且顯示著的 tab 紀錄照「沒有判定」藏起來（`limHoldAll`，診斷 `tab-lim-hold why:lapse`，停頓格 `why:stall`；已經藏著的不重複），一段只做一次，下一輪完成時清掉。V 是空的（暫停）時同樣會逾期。所以在動時翻頁（內容換了、方框也在動）的那段，舊譯圖最長留到最近一輪完成後 `FOLLOW_HOLD_MS`。

**被略過的使用者動作留痕。** `onTabAct` 因為有效判定而不藏不收的紀錄記 `ent.keptAt = now`；判定「沒換」時另外記下那一輪的 ping 時刻（那一輪的 `since`；限制路擷取成功時記擷取那次等待的 `since`）在 `ent.limOkSince`——一輪只要求影格晚於自己的 ping，影格可能早於動作，所以動作要早於那一輪的 ping，那一輪才算驗過它。`ent.keptAt > ent.limOkSince`（`limUnchecked`）＝還沒驗過的被略過動作（不在按鍵時作廢進行中的一輪：長按連發會讓一輪一直做不完），退回與停分享時照舊路「使用者動了」補處理（0.8）。

**「等不到影格」和「沒生效」怎麼分。** 每一輪都親手製造重畫，所以靜止時「一直沒有影格」只會是管線壞了或目標不合格，不會是頁面靜止。V 是空的時不開新的一輪，不算失敗；擷取與裝上前再驗（`tabGrabLim`）遇到 V 是空的也不等影格：當場呼叫 `read()`，回提示鍵照提示鍵收尾（再驗：元素動過＝`changed`；擷取：不是整張看得到＝`imgTabPartly`），回得出方框＝元素看得到卻不在 V 裡＝`limDrop('outside')`、改走舊路。

#### 0.6 逐張判定、部分可見、跨路

**逐張判定**（`limJudgeAll`／`limJudge`；取樣時刻，對每一張已送出的 tab 紀錄：等結果中的與 done 的）。元素的內容區方框 b 和 V 相交，看得到的比例 `vis`＝(b ∩ 祖先裁切 ∩ V) 的面積 ÷ b 的面積：

1. 元素不在目標子樹裡 → 沒有判定（看得到夠多的已經被 `limCheck` 的 `outside` 接住）。
2. **整張看得到**（同 `tabPeek`：`tabFullyVisible` 而且內容區在 V 裡，各邊容許 `TAB_FULL_TOL`）→ 整張裁（0.7）、算簽章，和 `ent.sig` 比：
   - 一片同色而 `ent.sig` 不是 → **換了**；`pageSigChanged(鍵, ent.sig)` → **換了**；否則**沒換**。
   - `ent.sigVia !== 'lim'` 時照下面的跨路規則。
3. **`TAB_PART_MIN` ≤ `vis` < 1**，而且這張有基準圖 `ent.ref`、`ent.sigVia === 'lim'` → 影格看得到的那一截先照 0.7 裁到自己的 canvas（`tabCut`，和整張看得到、擷取時的基準圖同一條取樣管線），再 `sigOf` 成 32×32；把 `ent.ref` 裁成同一截（影格實際裁到的範圍，整數影片像素換回 CSS 方框，照它在內容區裡的比例換算到基準圖的像素）、`sigOf` 成 32×32；用 `pageSigChanged` 比。不可直接把 `<video>` 縮成 32×32：實機同一格沒換的頁，直接縮和基準比平均差 31.3、大差格子 147（判成換了），先裁到 canvas 再縮是 2.1／1（階段 A）；M7 量門檻時也是先裁再縮。
   - 其中一截一片同色而另一截不是 → 換了；兩截都一片同色 → 沒有判定。
   - 沒有基準圖、或基準不是這一路的 → 沒有判定。
4. **`vis` < `TAB_PART_MIN`** → 沒有判定。

結果：
- **沒換** → `ent.limOkAt = now`；藏著的（held）當場 `followShow`，不等滿 `FOLLOW_HOLD_MS`。顯示回來放在判定這一步做（不靠 `followOne` 的 held 分支），因為只露出一部分的元素不一定是跟讀的候選。
- **換了** → `ent.limChanged = true`；`srcChanged` 看到它就回 `true`（不論限制還在不在：它只會在限制路的取樣時被設），下一格的 `check` 接著 `drop(ent, 'swapped')`。翻頁後約半秒內拿掉，同讀得到的 canvas。done 和已送出等結果中的都適用。同一格裡 `followOne` 先記下這一輪的鍵（`follow.last`），收掉之後緊鄰的下一輪鍵一樣就算穩定、照常翻新的一頁。
- **沒有判定**：done 而且還沒藏的 → `followHold(ent, now)`；已經 held 的不再呼叫；已送出等結果中的不動（裝上前由 `tabRecheck` 再驗）。這保證「顯示著的譯圖每一輪都驗過」。
- 每輪判定的摘要（`same`／`changed`／`none`／`part` 各幾張；`part`＝只露出一部分比的）和上一輪不同時記一行診斷 `tab-lim-judge`。
- 限制生效時 `followOne` 對已送出的 tab 紀錄不看鍵、不補看（顯示或藏起來都由上面的判定決定）；`followPeek` 開頭 `t.lim` 在就 return。

**`TAB_PART_MIN = 0.4` 的依據**（`elcap2` M7，比法「基準圖裁成同一截」，`pageSigChanged` 的格子門檻是 16）：

| 可見 | DPR1 同頁最大（平均差／格子） | DPR1 不同頁最小（平均差／格子） | DPR1.5 同頁最大（平均差／格子） | DPR1.5 不同頁最小（平均差／格子） |
|---|---|---|---|---|
| 60% | 0／0 | 46.64／241 | 5.34／2 | 44.57／261 |
| 36% | 0／0 | 54.57／272 | 4.79／6 | 51.63／276 |
| 20% | 0／0 | 37.52／211 | 5.60／15 | 35.97／182 |
| 12% | 0／0 | 33.76／186 | 6.25／30（8 頁裡 5 頁誤判） | 32.49／176 |
| 5.8% | 7.57／28（14 頁裡 3 頁誤判） | 0／0（182 組裡 6 組漏判） | 6.52／26（8 頁裡 5 頁誤判） | 0.13／0（56 組裡 2 組漏判） |

（DPR1 共 14 頁、不同頁 182 組；DPR1.5 共 8 頁、不同頁 56 組。同頁最大的平均差與格子數各自取最大值。）36% 以上同頁離門檻有餘量；20% 時 DPR1.5 同頁 15 格，只差一格；12% 會誤判。0.4 取在兩個量過而且安全的點（36%、60%）之間。可見 5.8% 時不同頁的底部白邊完全相同，分不出來。

**部分可見只用在比對**（取樣時刻的判定、`srcChanged`、held 分支）。擷取（`tabGrabLim`）與裝上前再驗（`tabRecheck`）仍要整張看得到，規則不變。跟讀找新頁的候選（還沒有紀錄的元素）也只在整張看得到時取鍵。

**基準圖 `ent.ref`。** 限制路擷取成功時，除了 `ent.sig`，留下送出去的那張 canvas（`refKeep`）。只留最近 `TAB_REF_KEEP`（4）張 tab 紀錄的基準圖（一個見開 2 張，留一倍餘量）；第 5 張進來時 release 最舊那張的 `ref`、設成 `null`（它之後只露出一部分時沒有判定）。紀錄被 `drop`、重按「譯」（`activate`）、基準換成整頁路的（舊路 held 分支的跨路換基準）時一起 release（`refDrop`）。比對用的兩截：影格那一截先裁到自己的 canvas（`tabCut`）再縮成 32×32，基準圖那一截照「影格實際裁到的範圍在內容區裡的比例」換算到基準圖的像素再縮成 32×32（`sigOf` 的「只縮來源的這一塊」參數；基準圖本身就是自己的 canvas）。

**跨路**（兩個方向同一條規則）。每張紀錄記 `ent.sigVia`（`'full'`／`'lim'`）。這一路的鍵和基準不同路時：
- 拿這一路的鍵和原本的 `ent.sig` 比。判成換了 → 照換了處理。
- 判成沒換：記下 `ent.xSame = 這一輪的編號`；緊鄰的上一輪也是跨路沒換（限制路看 `lim.n`、舊路看 `follow.round`）→ 把 `ent.sig` 換成這一路的鍵、`ent.sigVia` 改成這一路；換成 `'lim'` 時這一格的裁切也留成 `ent.ref`，換成 `'full'` 時放掉 `ent.ref`。
- 換基準之前，跨路的「沒換」不算有效判定（照沒有判定處理）。限制路每一輪都判已送出的紀錄（含等結果中的），所以整頁路拍的紀錄在建立限制後兩輪內就換成限制路的基準；翻好、顯示著的那張在第一輪會藏起來，緊鄰的下一輪顯示回來（約半秒）。
- `tabRecheck` 跨路：照比，沒換就裝、換了就不裝；不換基準。
- 已知代價：DPR1 時兩路裁切差一列，14 頁裡 5 頁跨路會被判成換了。所以每次換路（建立之後才出現的舊路紀錄、退回、重建）可能多翻一次，方向安全。正常流程（跟讀開著的第一次擷取就建立限制）所有紀錄都是 `'lim'`，不跨路。

#### 0.7 換算與倍率

- **裁切。** `tabCropRect` 加一個可省略的原點參數（預設 `{left:0, top:0}`）：限制後的裁切是 `x0 = round((box.left − V.left) × k)`，其餘相同，限在影格寬高內。舊路呼叫不帶原點，結果逐一相同。k 是這一格的 `tabScale(videoW, videoH, V.w, V.h)`，每一格都重量。
- **輸出尺寸（縮回建立當下的整頁倍率）。** 純函式 `tabLimDims(rw, rh, k, k0)`：輸出是 `pageScaleDims(round(rw × s), round(rh × s))`，`s = min(1, k0 ÷ k)`，只縮不放；k0 是 `t.limK0`，k 是這一格的 `sx`。`tabCut` 多收這個輸出尺寸；擷取（`tabGrabLim`）與整張可見的取樣共用同一份，所以 `ent.sig` 和之後取樣的簽章尺寸相同，送伺服器的圖和舊路同尺寸。
  - 不存 k0／k 的比值：視窗改大後兩邊被串流尺寸上限截得不一樣，比值會變。捲動時 k 不變，改視窗大小時 k 會變，所以每一格重量。
- 部分可見的比對：影格那一截也走 `tabCut`（輸出尺寸照 `tabLimDims`）再縮成 32×32，同整張看得到；基準圖已經是縮回 k0 的 canvas，直接取同一截縮成 32×32。

#### 0.8 退回、解除、計次、跟讀結束

**理由。**
- 建立時：`unsupported`、`novfc`、`notarget`、`reject`、`timeout`、`silent`、`noeffect`、`ratio`、`nocapt`、`iso`（另有程式出錯的 `error`，計次）。
- 生效中：`gone`、`host`、`iso`、`silent`、`outside`、`moving`。
- 分享的不是這個分頁：舊路的標記段先 `tabStop('wrong')`，不會進限制。

**解除限制用串流上的狀態把關：`t.unlim`。**
- `limOff(t)`：`limWait(track.restrictTo(null))`。成功後把宿主的 z-index 暫時提到最高、懸浮球的宿主藏起來（同 `tabHide` 的寫法，但不藏疊層：懸浮球和提高後的圖片宿主同層，會蓋住四角標記），放四角標記（擷取中已經在的那一組還連著就沿用；被擷取收尾拿掉了就自己放一組、從頭等），照 0.3 ping、沒回應就重發，等一格同時符合：這次等待之後拍的（0.3；不帶 `captureTime` 的串流看 `since` 之後又來了新的一格）、`tabScale(videoW, videoH, 當下的 innerWidth, innerHeight)` 兩軸一致、四角標記都讀得到。拿到就拿掉 ping 元素、停 `onLimFrame`，診斷 `tab-unlim ok:true`。
  - **每一步先確認串流還是這一條**：`restrictTo(null)` 回來後、放標記前、每次等影格的回呼，都先看 `tab === t` 而且軌道沒結束；不成立就立刻結束，不 `tabStop`（串流已經停了或換了；ping 元素與 `onLimFrame` 由停串流時的 `limEnd` 收）。
  - **收尾在 finally**：不論成功、失敗、中途結束，都拿掉自己放的標記、放開自己改的宿主 z-index 與懸浮球樣式；沿用的標記不是自己放的，不拿。宿主 z-index 與懸浮球的 `display` 由擷取（`tabHide`）和解除（`limOff`）共用一份計數式的暫改（`holdStyle`）：同一項記一份「改之前的值」，每個呼叫端各自放手，最後一個放手的才寫回原值——舊串流的解除還沒做完、新串流已經在擷取時，誰先結束都不會把另一個還在用的改回去，全部結束後回到最初的值。
  - 不比限制前的整頁尺寸：使用者隱藏分享列、改視窗大小、開側邊欄後尺寸本來就不同，而且會被串流尺寸上限截住。
  - 被拒、逾時、`TAB_FRAME_MS` 內等不到這樣的一格 → 軌道狀態不明 → `tabStop('limit')`（`tab === t` 時）。`tabStop` 的跟讀結束條件把 `'limit'` 加進清單（14014），跟讀結束、懸浮球旁提示 `imgFollowOff`（既有訊息）。
- 整件事存成 `t.unlim`（Promise），完成後設回 `null`。同一條串流同時只有一個 `t.unlim`：已經有就沿用，不重複發。
- 舊路 `tabGrab` 開頭先等 `t.unlim`；舊路 `tabPeek` 在 `t.unlim` 還在時回 `null`；`tabGrabLim` 等影格時發現 `t.lim` 已被別處收掉，就等同一個 `t.unlim` 再走舊路。所以不論退回從哪裡觸發，都不會有舊路的標記或換算落在還沒解除限制的軌道上。

**`limDrop(why)`**（從取樣端或擷取端呼叫都一樣）：
1. `t.lim = null`（之後的判斷都走舊路）；`limIsoOff`。
2. `why === 'outside'` 才把目標加進 `t.limBan`；依理由計次（下）；診斷 `tab-lim-drop`（理由、`t.limFails`）。
3. `t.unlim = t.unlim || limOff(t)`。
4. 已貼的譯圖：
   - done 的 tab 紀錄一律 `followHold(ent, now)`，**已經 held 的也呼叫**（`heldAt` 設成現在、重新算 3 秒），等於「使用者剛動過」。舊路從這一刻起照 3 秒加 2／5／10 秒補看的規則確認底下有沒有換。理由：最後一次有效判定到退回之間沒看到底下，這段時間的使用者動作可能被略過了（`kept`），舊路要從頭驗。
   - 已送出還在等結果的：有還沒驗過的被略過動作（`limUnchecked`，0.5）→ 照舊路「使用者動了」`drop(ent, 'user')`；其他的裝上前由 `tabRecheck` 再驗（0.6）。
   - 還沒送出的：擷取會先等 `t.unlim` 再走舊路。

**計次。**
- 一個計數 `t.limFails`，滿 `TAB_LIM_TRIES`（5）這條串流不再試。5 是起點，階段 A 看各理由的實際分布後定。
- 計次的理由：`reject`、`timeout`、`silent`、`ratio`、`iso`、`gone`、`host`、`outside`、`moving`。
- 不計次：`unsupported`、`notarget`、`novfc`。`unsupported` 直接設 `t.limNo`；`novfc` 不設（之後的擷取再看一次）。
- 建立時的 `noeffect`、`nocapt` 直接設 `t.limNo`（這條串流不再試）。
- 沒滿時，下一次擷取的標記段之後會再試（重選目標，排除 `limBan` 與它們的內層）。只有 `outside` 會 ban，所以其他理由退回後通常會在同一個目標上重建成功。
- 下一條串流全部重算。

**跟讀結束時解除：`limRelease(t)`／`limEnd(t)`。** 限制只在跟讀開著時存在。
- `followEnd` 在 `follow = null` 之後、`why === 'toggle'` 的提早返回之前處理限制（`t` 是當下的 `tab`）：
  - `why === 'toggle'`（再按 Alt+P；`togglePage` 接著把所有紀錄收掉並 `tabStop`）→ 只做 `limEnd(t)`，不發 `limOff`。
  - 其他 → `limRelease(t)`：`t.lim = null`、`limIsoOff`、`t.unlim = t.unlim || limOff(t)`。不 ban、不計次，診斷理由 `follow`。
- 不是 `toggle` 時照現在的寫法往下走：`limRelease` → 處理 held 的紀錄 → 這次有解除限制的話，剩下 done 的 tab 紀錄照沒開跟讀時「使用者動了」的規則 `drop(ent, 'user')` → 既有的 `tabMaybeStop` 可能接著停掉串流，這時進行中的 `limOff` 照上面「每一步先確認串流還是這一條」乾淨結束。收掉 done 紀錄的理由：限制期間忽略過的使用者動作，舊路沒看到；沒開跟讀的舊路只靠使用者動作作廢，留著就可能是舊譯圖蓋新頁。
- 防線：`watchTab()` 裡 `t.lim` 在而 `!follow` → `limRelease(t)`。
- `tabStop`、`tabCleanup` 走 `limEnd(t)`：串流要停了，不呼叫 `restrictTo(null)`，只 `limIsoOff`、拿掉 ping 元素、停 `onLimFrame`、`t.lim = null`。可以重複呼叫（`toggle` 時 `followEnd` 和接著的 `tabStop` 各呼叫一次）。
- **分享被停時限制還生效**（`tabStop` 在 `limEnd` 之前記下）：有還沒驗過的被略過動作（`limUnchecked`）的 tab 紀錄（done 或等結果中）→ `drop(ent, 'user')`——之後沒有串流能驗了。其餘照 0.15.78（held 的由 `followEnd('stream')` 收掉、顯示中的留著）。`toggle` 時 `followEnd` 已先 `limEnd`，這條不會發生。

### 包 1：建立、驗證、解除、看門狗、退回；擷取、再驗、跟讀取樣走限制後的軌道（不藏、不放標記）

- **新增**：`limFrom`、`limWait`、`limSince`、`tabTargetOf`、`limStackCtx`、`limIsoOn`／`limIsoOff`、ping 元素與 `limPing`、`onLimFrame`、`tabGrab` 的限制段（0.4）、`limRound`（0.5，不含逐張判定）、`limCheck`、`limDrop`、`limOff` 與 `t.unlim`、`limRelease`、`limEnd`、`holdStyle`、`markHits`、`tabLimDims`、`tabCropRect` 的原點參數，常數 `TAB_LIM_TRIES`／`TAB_ISO_READD`／`TAB_PING_MS`／`TAB_MOVE_MAX`／`TAB_PART_MIN`（`limCheck` 的 `outside`）／`TAB_STALL_MS`，狀態 `t.lim`／`t.limPend`／`t.unlim`／`t.limK0`／`t.limFails`／`t.limNo`／`t.limBan`／`t.ping`／`t.vf`／`t.vfcSeen`。
- **`tabGrab`（14226）開頭分流**：先等 `t.unlim`；`t.lim` 在時走新的 `tabGrabLim(read, live)`：
  - 不呼叫 `tabHide`、不放標記、不設 `grabEnd`（沒有要恢復的東西）。
  - 照 0.3 ping、沒回應就重發：要 `cap > since`（這次擷取開始等之後的第一個 ping）、從 `since` 之後元素方框與 V 都沒再變、大小合格的影格；在那一格同步呼叫 `read()`。
  - `read()` 回的方框所屬元素要在目標的子樹裡、方框在 V 裡（容許 `TAB_FULL_TOL`）；不符合 → `limDrop('outside')`。
  - 靜止累計超過 `TAB_FRAME_MS` → `limDrop('silent')`。`limCheck` 回退回理由 → `limDrop`。`t.lim` 已被別處收掉 → 不再 drop。這三種都接著等 `t.unlim`，然後在同一個佇列工作裡改跑舊路，使用者看到的流程不中斷。
  - 一直在動、總共等超過 `FOLLOW_HOLD_MS` → 這次擷取回 `imgTabPartly`（不退回、不計次）：跟讀自動開始的那張照 `send` 既有規則不提示、穩定後再試。
  - V 是空的 → 不等影格，當場照 `read()` 判（0.5）。
  - 頁面沒在畫的那一格（0.3）：靜止與總共的累計都從這一格重新起算。
  - 裁切與輸出尺寸照 0.7；回 `{ frame, at, via:'lim' }`。
- **`tabCapture`（14114）／`send`（12832）**：帶出並記下 `via`、`ref`（0.4、0.6）；`'lim'` 時設 `ent.limOkAt`。
- **`tabRecheck`（14146）**：`t.lim` 在時經 `tabGrabLim`；這次的 `via` 和 `ent.sigVia` 不同時照 0.6 的跨路規則比。`tabGrabLim` 回 `imgTabPartly`（版面一直在動、等不到靜止的一格；再驗的 `read()` 不會回這個鍵）→ 當成 `changed`（`drop(ent, 'swapped')`、跟讀清掉處理過的紀錄、停下後再翻），不當提示鍵往外傳：整張其實看得到，提示「不是整張看得到」又留著處理過的鍵，這一頁就不會再翻。
- **`tabPeek`（14342）**：`t.unlim` 還在 → `null`。`t.lim` 在時：不看 `grabEnd`；只在取樣時刻回鍵；只收整張看得到的元素；整張看得到卻不在目標裡或不在 V 裡 → 回 `null` 並記下，這一輪做完退回 `outside`（0.5）；裁切與輸出尺寸照 0.7；一片同色照既有規則回 `null`。
- **`tick`**：`t.lim` 在時每格呼叫 `limRound`，不直接呼叫 `followTick`（0.5）。
- **`followOne` 第 13787 行**（我們的提示框蓋在這張上就不看）：`t.lim` 在時不需要，因為提示框不在影格裡。改成只在舊路才跳過。
- **held 分支的跨路比對**：鍵和 `ent.sig` 不同路時照 0.6（兩個方向都是）。
- **`followEnd`**：`toggle` 時 `limEnd`、其他 `limRelease`；**`watchTab`**：`limRelease`（0.8）。
- **`limDrop` 處理已貼的譯圖**（0.8）。
- **使用者動作的規則本包不動**（`onTabAct` 照舊藏或收），`srcChanged` 也不動。本包驗收的是「擷取與再驗不再閃、不再藏懸浮球」與退回、解除的正確性。
- **估計**：腳本約 +300 行（約 18 KB）；測試約 +550 行。

### 包 2：有有效判定時不藏；每輪比對底下；部分可見也判定；設定頁文字

- **逐張判定**（0.6，`limJudgeAll`／`limJudge`）接進 `limRound` 的取樣時刻（在 `followTick` 之前）；基準圖 `ent.ref` 與 `TAB_REF_KEEP`（`refKeep`／`refDrop`）、`TAB_PART_MIN`；`drop`、`activate` 時 release `ref`；`tabPeek` 直接用判定時裁過的鍵。
- **`srcChanged`（12416）**：`ent.kind === 'tab'`、`ent.crop` 存在時，`ent.limChanged` → 回 `true`，其餘沿用原本的寬高檢查。位置動了不用管，因為每次都照現在的方框裁切。
- **沒有判定**：照 0.6 的「沒有判定」規則；有效判定逾期的當下也照它處理（0.5，`limHoldAll`）。
- **`onTabAct`（14038）**：`t.lim` 在時：
  - 還沒送出的照舊（`tabUnsent` → `tabAbandon`）。
  - 已送出的（loading 或 done）：有**有效判定**（0.5，`limValid`）就不藏不收、記 `ent.keptAt`；沒有就照舊路規則（done → `followHold`，loading → `drop(ent, 'user')`）。
  - 診斷 `tab-user` 有不藏不收的張數時多一欄 `kept`（沒有時這一行和舊路逐字相同）。
- **`followOne`（13776）**：`t.lim` 在時，已送出的 tab 紀錄（等結果中、done、held）一律不看鍵、不補看就返回：沒換的已在判定那一步當場 `followShow`；換了的先記下這一輪的鍵（0.6）、等 `check` 收掉；沒有判定的繼續藏著。
- **`followPeek`（13843）**：開頭加「`t.lim` 在就 return」（每一輪都在比，拿不到判定的那一輪已經藏起來，不需要補看）。
- **設定頁**：`settings.html` 的 `img.howDesc` 三語，開跟讀的那一段改成（沒開跟讀與「網站自己換頁」的說明不變）：
  - 繁中：「這種頁面開著「翻頁後自動翻譯」時：在新版的 Edge 或 Chrome 上，按鍵、點擊或滾輪不會讓譯圖閃回原圖，換了頁約半秒內舊的譯圖會收掉，新的一頁接著自動翻譯；頁面捲到只剩一小部分看得到、或瀏覽器不支援時，按鍵、點擊或滾輪照舊會讓譯圖先藏起來，換了頁就翻新的一頁、沒換就顯示回來。」
  - 英文：「On these pages, with "Translate the next page automatically" on: in recent versions of Edge or Chrome, a key press, click, or scroll doesn't make the translated images flash back to the original, and when the page changes, the old translated images are removed within about half a second and the new page is then translated automatically; if the page is scrolled so that only a small part of it is visible, or the browser doesn't support this, a key press, click, or scroll still hides the translated images first: if the page changed, the new page is translated; if not, they come back.」
  - 日文：「このようなページでは、「ページをめくったら自動で翻訳」がオンのとき、新しい Edge や Chrome では、キー操作・クリック・スクロールをしても翻訳画像が原画像に戻ってちらつくことはなく、ページが変わると約 0.5 秒で古い翻訳画像が消え、続けて新しいページを自動で翻訳します。ページのごく一部しか見えないところまでスクロールしたときや、ブラウザーが対応していないときは、これまでどおりキー操作・クリック・スクロールをすると翻訳画像がいったん隠れ、ページが変わっていれば新しいページを翻訳し、変わっていなければ元に戻ります。」
  - `settings-i18n.test.js` 的「分頁畫面＋翻頁後自動翻譯」那條正規式同步改。
- **估計**：腳本約 +110 行；設定頁三語各 1 段；測試約 +350 行。

### 收尾（兩包完成後）

- 計畫檔同步：`plans/yakuru-page-follow.md` C 段補「限制生效而且有判定時不適用」，已知不處理清單加本計畫的新項目。
- 提案進知識庫（知識頁並回主線）：Element Capture 的坑——
  - 沒有堆疊環境會靜默不出格，而且 `<video>` 留著舊格；
  - 解除後、捲動停下後，靜止頁面不會補出新格，要自己製造重畫；製造的重畫也可能沒被拍成影格，沒回應要重發，新鮮度對「這次等待的第一個 ping」比；
  - 製造重畫的元素被不透明元素整個蓋住就不出格；同一格切兩次回原值不出格；
  - 新鮮度要用 `captureTime`；
  - 倍率不等於裝置像素比，視窗改大後被串流尺寸上限截住；
  - 驗證與解除都要靠影格內容，不是 Promise；
  - 有 clone 不能限制；
  - 部分可見時比「基準圖的同一截」，不是簽章的對應列。

## 測試方式

### 測試替身（`userscript-image.test.js`）

- `makeEnv` 新選項 `restrict`：給了才在 vm 的 `ctx` 放 `RestrictionTarget = { fromElement(el) }`。
  - 記下呼叫到 `env.lims.from`；`env.scr.fromMode`：`'ok'`（回 `Promise.resolve({ __el: el })`）、`'reject'`、`'hang'`。
  - `tabEnv` 預設**不給**，既有的分頁畫面測試全部走舊路。
- 假的 `getComputedStyle`（566–570）併入元素 inline 的 `isolation`（被測程式讀計算樣式，替身的 `tabSnap` 也改讀同一個來源），並讓測試能設定 `position`／`zIndex`／`transform` 等給 `limStackCtx` 用。
- `env.makeStream` 的 track 加 `restrictTo(rt)`：
  - `env.scr.limMode`：`'ok'`、`'reject'`（`OperationError`、訊息 `Not implemented.`）、`'hang'`；`env.scr.unlimMode`：`'ok'`、`'reject'`、`'hang'`、`'noop'`（`restrictTo(null)` 用；`'noop'` 是 resolve 但限制沒解除，之後照限制拍）。
  - 記下呼叫；`'ok'` 時設 `env.scr.limit = rt ? rt.__el : null`。
- **`env.scr.lazy`：只在有重畫時出格**（`restrict` 的測試一律開）：替身只在下列情況出一格——頁面 canvas 的 content 變了、ping 元素的顏色和上一次出格時不同（ping 被宿主裡層級較高的不透明元素蓋住時不算：替身比對 ping 和宿主裡不透明元素（譯圖疊層等）的方框與 z-index）、標記加上或拿掉、任何元素方框變了。限制狀態改變本身不出格。這樣「忘了 ping」的程式拿不到影格。
  - `env.scr.missPing = n`：接下來 n 次 ping 不出格（模擬這次重畫沒有被拍成影格）。
  - `env.scr.oldSize = n`：接下來 n 次 ping 後的第一格照上一格的大小與內容拍（模擬 ping 後第一格還是舊的大小）。
- `tabSnap`：`env.scr.limit` 有值時：
  - 該元素的計算樣式不成堆疊環境，或 `env.scr.silent` → 不拍、不通知 rVFC，`<video>` 留著上一格（模擬「成功但不出格、留著舊格」）。
  - `env.scr.noEffect` → 照整個分頁拍。
  - 否則 V = 方框 ∩ 視窗；空的就不出格。影格大小是 `round(V × scale)`；`marks` 為空、`self` 為 false；`pages` 只收在目標裡的 canvas（部分看得到的照看得到的那一截）；另記原點 `off = {V.left, V.top}`。
  - `env.scr.limSize = { w, h }` → 限制後的影格固定是這個大小（模擬大小對不上 V×k）。
- `env.scr.race = n`：接下來 n 格在通知 rVFC 之後、下一格動畫幀之前，`<video>` 再換成另一個大小的一格，那一格的 rVFC 回呼晚一格動畫幀才送到（模擬 `<video>` 上的不是 `t.vf` 記的那一格）。
- `env.scr.mute`：`<video>` 有 `requestVideoFrameCallback` 卻從不通知（畫面照樣換）。
- 動畫幀停頓：測試自己把替身時鐘一次往前推好幾秒（`stallNow`：先停幾格不出影格讓等待停在進行中，再跳、回來的那一格也還沒有新影格）。
- 整頁影格：大小是視窗 × scale；`env.scr.cap = { w, h }` 時等比縮到不超過它（模擬串流尺寸上限）。
- `tabDraw`：裁切區換算加上 `off`。
- `vframe`：回呼的 metadata 帶 `{ mediaTime, width, height, presentedFrames, captureTime }`，`captureTime` 是替身時鐘的拍攝時刻。`env.scr.noCaptureTime` 拿掉 `captureTime`；`env.scr.stale` 讓下一格帶「早於最近一次 ping」的 `captureTime` 和 ping 之前的內容（模擬 ping 前拍、ping 後才送到）。
- **捲動**：`env.scrollBy(dy, frames)`：在 `frames` 格動畫幀裡把所有頁面元素與目標的方框往上移 `dy`（視窗不動），元素方框真的跟著變；影格照拍攝當下的方框畫。
- 新 fixture：
  - 不貼齊視窗、和視窗同比例的目標（例如視窗 1200×800、目標 `rectAt(100, 67, 1000, 667)`）。
  - 每頁一個外包層、翻頁時整層平移的閱讀器（外層祖先都比視窗大）。
  - 閱讀器下方還有內容、頁面可以捲動、canvas 上緣貼齊視窗頂（同少年ジャンプ＋）。

### 包 1

1. **沒開跟讀**（`NOFOLLOW`、給 `restrict`）：擷取、交件、使用者動作全程 `fromElement` 0 次、沒有 `isolation` 寫入；請求數、診斷、疊層狀態和不給 `restrict` 時相同。
2. 閒置有 `RestrictionTarget`、沒有任何擷取：沒有任何呼叫、沒有 `isolation` 寫入。
3. **跟讀中建立成功**：第一次擷取照舊藏宿主＋標記；標記段後 `lim ok`、`k` 符合 scale；目標是 `giga` 的 `wrap`（最外層，不是每頁外包層）；送出的圖尺寸和舊路相同；紀錄的 `sigVia` 是 `'lim'`。同一條串流的下一次擷取期間沒有插入 `HIDE_CSS`、沒有 `.mk`、懸浮球沒被設成 `display:none`；送出去的 JPEG 沒有 `+self` 和 `+mark`。
4. **跟讀結束就解除**：`followEnd('off')` → `restrictTo(null)`、`isolation` 還原、ping 元素拿掉；剩下 done 的 tab 紀錄 `drop` 理由 `user`。再按 Alt+P 還原 → 紀錄收掉、串流停、`isolation` 還原。之後沒開跟讀的擷取 `fromElement` 0 次。
5. **限制生效中直接按 Alt+P 還原**（`followEnd('toggle')`）：沒有呼叫 `restrictTo(null)`；紀錄收掉、串流停；沒有殘留標記、宿主 z-index 回原值、`isolation` 還原、ping 元素拿掉。
6. **`watchTab` 的防線**：讓 `t.lim` 在而 `follow` 已經是 `null`（不經 `followEnd` 直接清掉）→ 下一次 `watchTab` 走 `limRelease`：呼叫 `restrictTo(null)`、`isolation` 還原、診斷理由 `follow`。
7. `unsupported`：沒有 `RestrictionTarget`、沒有 `restrictTo`、或沒有 rVFC → 不呼叫 `fromElement`；同一條串流之後的擷取也不再試。
8. `notarget`：canvas 直接在 `body` 底下 → 不呼叫 `restrictTo`、不計次。頁面捲到候選不整個在視窗內時擷取 → `notarget`；捲回來後下一次擷取建立成功。
9. `reject`（`Not implemented.`）→ `isolation` 還原、舊路照常、`limFails` 是 1。
10. **`silent`**：`env.scr.silent` → `TAB_FRAME_MS` 後 `restrictTo(null)` 被呼叫、四角標記讀回、`isolation` 還原、這次擷取照舊路成功。同比例內縮的目標加 `silent` → 得到 `silent`，不是 `ok`（整頁舊格不可當成生效）。
11. `noeffect` → 解除、照舊路；同一條串流之後不再試。
12. **建立時的 `ratio`**：`env.scr.limSize` 讓限制後的影格新鮮、不是整頁影格、大小對不上 V×k → `TAB_FRAME_MS` 後理由 `ratio`（不是 `silent` 或 `noeffect`）、解除、`isolation` 還原、這次擷取照舊路成功、`limFails` 是 1。
13. **`nocapt`**：`env.scr.noCaptureTime` → 理由 `nocapt`、解除、這次照舊路成功；同一條串流之後不再試。
14. 堆疊環境：目標已有 `transform` → 不寫 `isolation`；不是堆疊環境 → 寫 `isolation: isolate !important`。原本就有 inline `isolation: auto !important`：還原後值與優先順序逐一相同；網站中途把值改掉 → 不覆寫回去。
15. hang 三條：`fromElement`、`restrictTo(rt)`、`restrictTo(null)` 各自不回 → 佇列沒卡住；前兩條之後這次擷取有結果、後續擷取照常；`restrictTo(null)` 不回或被拒 → `tabStop('limit')`、跟讀結束、提示 `imgFollowOff`。
16. **`limOff` 等不到合格的整頁影格**：限制生效後觸發退回，`env.scr.unlimMode = 'noop'`（`restrictTo(null)` 成功，但之後一直照限制拍）→ `TAB_FRAME_MS` 內沒有合格的整頁影格 → `tabStop('limit')`；`limOff` 放的四角標記拿掉、宿主 z-index 回原值、`isolation` 還原、跟讀結束、提示 `imgFollowOff`。
17. 限制段進行中按 Alt+P 還原、track ended、進全螢幕：標記、懸浮球、宿主 z-index、`isolation` 都還原；緊接著開新串流，舊串流的收尾不停掉新串流。
18. **`limOff` 進行中串流被停**：`limOff` 等整頁影格時 track ended → 緊接著開新串流，新的擷取已經放上標記、提高宿主 z-index → 舊的 `limOff` 結束時不 `tabStop`、不拿掉新串流的標記、不動新的 z-index；新串流的擷取照常成功，結束後宿主 z-index 回到最初的值。
19. 兩張同時擷取：只嘗試一次。
20. 模組出錯（`tabCleanup` 路徑）→ 標記拿掉、宿主恢復、`isolation` 還原、ping 元素拿掉（模組已停用，確認不是被 `g()` 擋掉）。
21. 讀得到的 canvas（`canvasFollow`、heros、comic-walker 型的既有情境）在有 `RestrictionTarget` 的環境下跑一遍 → `fromElement` 0 次、沒有 `isolation` 寫入。
22. **等同性**：既有的分頁畫面與跟讀 tab 測試用參數再跑三輪——「`restrict` 開＋`NOFOLLOW`」（只跑沒開跟讀的那些）、「`restrict` 開＋`limMode:'reject'`」、「`restrict` 開＋`notarget`」——請求數、診斷（限制相關的欄位以外）、疊層狀態和不給 `restrict` 時相同。
23. 換算：目標不在 (0,0)（例如 `rectAt(100, 50, …)`），scale 2 → `tabPeek` 和 `tabGrabLim` 的裁切區相同（仿既有「跟讀 [15]」）。
24. 輸出尺寸：k＝k0 時和舊路同尺寸；限制中把視窗改大、`env.scr.cap` 截住讓 k 變小 → 輸出照 `min(1, k0 ÷ k)` 縮；k 變大時不放大。
25. **`limPing`**：同一格動畫幀呼叫兩次只換一次顏色；三個顏色輪替；最近一次 ping 還沒回應而未滿 `TAB_PING_MS` 時不換色，滿 `TAB_PING_MS` 就換下一色再 ping；`restrictTo` resolve 後清掉等待、可以再 ping。ping 元素在宿主裡、視窗左緣垂直置中，`limOff` 放四角標記時仍然出格。
26. **ping 沒回應就重發**：限制生效，`env.scrollBy` 捲動停下後設 `env.scr.missPing = 1` → 這一輪的第一個 ping 沒出格，`TAB_PING_MS` 後換色重發，拿到取樣時刻，沒有 `silent`；取樣用的影格 `captureTime` 晚於這一輪的第一個 ping（`since`）。另跑一次設 `env.scr.oldSize = 1` → 有回應但大小是舊的，照 `TAB_PING_MS` 重發後大小對上、拿到取樣時刻。
27. **ping 的層級**：可捲動的 fixture，頁面貼到視窗左緣、譯圖疊層蓋住視窗左緣中點 → 限制生效 20 秒內每一輪仍有取樣時刻、沒有 `silent`。
28. **同一格多個呼叫端**：讓 `limRound` 開新一輪和 `tabGrabLim` 開始等影格落在同一格動畫幀 → 沒有 `silent`、這次擷取成功。
29. **新鮮度**：限制生效、疊層顯示中，改 `cv.content` 並設 `env.scr.stale` → 那一格（`captureTime` 早於 ping、內容是舊頁）不可拿來判定，取樣時刻用的是後一格。先確認「把 `cap > since` 的條件拿掉」時這條會失敗。
30. **裁切前確認 `<video>` 上的就是那一格**：`env.scr.race = 1` → `<video>` 的寬高和 `t.vf` 不同的那一格動畫幀不裁切、等下一格；擷取與取樣用的都是寬高和 `t.vf` 相同的那一格，裁切區與簽章和不設 `race` 時相同。
31. **看門狗（一定要有）**：限制生效、疊層顯示中，`env.scr.silent = true` 再改 `cv.content`。斷言約 1.5 秒內出現 `tab-lim-drop silent`、疊層被 hold，之後舊路取樣發現換頁 → `swapped` → 自動翻新頁。
    - **必須先確認拿掉看門狗時這條會失敗**：暫時把 `limRound` 的看門狗拿掉跑一次，應該是疊層一直顯示、沒有 `swapped`、測試失敗。把這件事寫進 commit 訊息，再恢復。
32. 中途退回（`limCheck`）：
    - 目標被移除 → `gone`；`env.scrollBy` 捲動進行中移除也一樣（`limCheck` 在動時照跑）；
    - 網站拿掉 `isolation` → 重寫並記一行、那一段不開新的一輪；連續超過 3 次 → `iso`；
    - 圖片宿主被搬進目標 → `host`；
    - 要擷取的元素不在目標裡 → `outside` 後同一次擷取改走舊路成功；
    - track 結束 → 既有的 `stream` 結束跟讀。
33. **取樣端退回撞上進行中的擷取**：`tabGrabLim` 等影格時由取樣端觸發 `gone` → 沒有 `tab-wrong`、串流沒停、同一次擷取等解除後改走舊路成功。
34. **`tabGrabLim` 一直在動**：限制生效，裝上前再驗期間每格動畫幀都動 1 px（±1 px 抖動，整張一直看得到）、總共等超過 `FOLLOW_HOLD_MS`（還沒到 `TAB_MOVE_MAX`）→ `tabGrabLim` 回 `imgTabPartly`，再驗當成換了收掉（`swapped`），不提示 `imgTabPartly`；停下後這一頁再翻一次並裝上；沒有 `tab-lim-drop`、`limFails` 不變、`t.lim` 還在。
35. **一直在動的出口**：限制生效、跟讀中，每格動畫幀都 `env.scrollBy` 1 px、不停 → 期間每 `PAGE_SIG_MS` 仍跑一次不取鍵的 `followTick`（過程中移除閱讀器 → 跟讀結束）；不移除時 `TAB_MOVE_MAX` 後 `tab-lim-drop moving`、`limFails` 加一，之後照舊路。
36. **視窗改大後退回不停分享**：限制生效後把 `innerHeight` 改大（模擬隱藏分享列）、或視窗寬高都改大並設 `env.scr.cap` → 觸發退回 → `restrictTo(null)` 之後四角標記讀得到、串流沒停、沒有 `tab-stop`，之後舊路擷取成功、標記拿掉。
37. **`outside` 在目標整個移出時也會觸發**：整層平移的閱讀器、目標選到每頁外包層；翻頁讓目標整個移出畫面（V 空）、新頁在另一個外包層 → `outside` 退回（不是 `'pause'` 停住），照舊路翻出新頁；被 ban 的目標與它的內層不再被選。新頁只有一半看得到（≥ `TAB_PART_MIN`）時也一樣。
38. **退回後下一次擷取重建成功**：`gone` 或 `silent` 退回（不 ban）→ 下一次擷取在同一個目標上重建、`lim ok`；`outside` 退回 → 下一次擷取選到沒被 ban 的目標、`lim ok`。
39. 計次：計次的理由累積到 5 次後不再試；`notarget` 不計；`noeffect`、`nocapt` 一次就不再試；診斷帶 `limFails`。
40. **跨路**：
    - 第一張翻好（`'full'`、建立被拒）之後第二張出現、建立限制：第一張整張看得到、沒換 → 第一輪沒有判定（藏起來），緊鄰的下一輪改成 `'lim'`、留下 `ref`、顯示回來（隔一輪）；之後只露出一半也比得了；沒有請求、沒有 `img-clear`。內容換了 → `swapped`。
    - 退回後 held 的 `'lim'` 紀錄在舊路：沒換而且緊鄰兩輪沒換 → 改成 `'full'`，照舊路規則滿 3 秒顯示回來。
    - 裝上前再驗跨路：沒換 → 裝；換了 → 不裝。
41. 靜止頁（`lazy`，沒有任何操作）：限制後 20 秒內每一輪都有取樣時刻、不誤退回。
42. **跟讀由 `limRound` 帶動**：每一輪 `follow.round` 只加一；`limCheck` 回 `'pause'`（V 空）期間每 `PAGE_SIG_MS` 仍跑一次不取鍵的 `followTick`：`followGone` 照樣結束跟讀、換網址後兩輪的複查照常、讀得到的候選照常翻；新頁照常要緊鄰兩輪穩定才翻。
43. 提示框蓋在候選上：限制生效時照常取樣（不跳過）；舊路照舊跳過（既有「跟讀 [30]」在 `restrict` 關時不變）。
44. **退回後照舊路，和 0.15.78 相同**：強迫退回而且次數用完 → 之後按鍵 → 藏 3 秒、2／5／10 秒補看，和不給 `restrict` 時同一段操作的序列（請求、`img-clear`、疊層狀態）相同。

另外的包 1 測試（取樣端的 `outside` 與審查補的邊角）：
- 跟讀要看的頁（跨頁的另一半：不在閱讀區、靠並排規則進來）掛在別的外包層 → 這一輪做完就 `outside`、照舊路翻（不會一直拿不到鍵而永遠不翻）。
- 送出之後容器整個捲出畫面、版面靜止，結果回來時裝上前再驗 → 當場判成換了；不等 1 秒、不退回 `silent`、不計次、不閃四角標記。
- `env.scr.mute`（有 rVFC 卻不通知）→ 不呼叫 `restrictTo`（理由 `novfc`、不計次）、不停分享；照舊路擷取，之後的擷取也一樣。
- 動畫幀停 5 秒再回來（`stallNow`），分別落在取樣一輪進行中、建立等第一格合格影格時、`tabGrabLim` 等影格時、`limOff` 等整頁影格時 → 都不退回、不計次、不停分享；之後照常。

### 包 2

45. **症狀三情境之一、二**：限制生效、跟讀中：`arrow`（沒翻頁）、`pointerdown`（空白處）、`wheel`（沒有捲動）每 3 秒各發一次，推進約 17 秒 → 疊層全程顯示、沒有新請求、沒有 `img-clear`、三次 `tab-user` 都是 `kept:1`；同一段操作在不給 `restrict` 時會藏起來（症狀本身）。
46. **滾輪真的捲動整頁**（替身會捲）：可捲動的 fixture，每次發 `wheel` 再分 6 格平滑捲 100 px，共 100、200、300 px（canvas 上緣出視窗）→ 疊層全程顯示、跟著元素移動（上緣與高 `50+600`、`0+550`、`0+450`：只蓋看得到的那一截）、每次停下後都有取樣、判定是「只露出一部分、沒換」、沒有新請求；再捲到可見比例低於 `TAB_PART_MIN`（25%）→ 藏起來；捲回來一輪內顯示。
47. **部分可見**：
    - 約 50%：同一頁 → 每一輪都是沒換、疊層顯示；換頁 → 一輪內 `swapped`；
    - 約 30%（低於下限）→ 沒有判定、藏起來，之後每一輪都還藏著；捲回來一輪內顯示；
    - 那一截一片同色而基準圖那一截不是 → 換了（`swapped`）；兩截都一片同色 → 沒有判定（藏起來、不收）。
48. **症狀三情境之三：真的翻頁**：`cv.content` 改 → 600 ms 內 `swapped`（之前疊層沒有藏起來），收掉後緊鄰的下一輪就自動翻新頁（`PAGE_SIG_MS`＋200 ms 內），重用串流、走限制後的軌道。
49. **幾何在動時**：上一輪完成後靜止約 0.4 秒，再連續動 1.4 秒（只算靜止時間的話不會逾期；最近一輪完成後還不到 `FOLLOW_HOLD_MS`），同時 `env.scr.silent = true` → 在動時疊層一直顯示、不開新的一輪（沒有 ping）、沒有 `tab-lim-drop`（看門狗不計時）、最後一刻的滾輪 `kept`；停下後才開始計時，`TAB_FRAME_MS` 以後退回 `silent`。一直在動、最近一輪完成後滿 `FOLLOW_HOLD_MS` → done 的紀錄藏起來一次（`tab-lim-hold lapse`），停下後一輪內顯示回來。
50. **一直在動、動動停停**：
    - 每格動畫幀都動 1 px、不停 → 最近一輪完成後 `FOLLOW_HOLD_MS` done 的紀錄藏起來一次（只有一次）；`TAB_MOVE_MAX` 後 `tab-lim-drop moving`，之後照舊路比過、沒換 → 顯示回來，沒有請求、沒有 `img-clear`。
    - 動動停停（偶數格動 1 px、奇數格靜止，每段靜止都短到一輪做不完）→ 累計靜止超過 `PAGE_SIG_MS + TAB_FRAME_MS` 的當下 done 的紀錄藏起來（`tab-lim-hold lapse`，只算靜止的格）；沒有 `tab-lim-drop silent`；停下後一輪內顯示回來。
51. `onTabAct`：
    - 第一張整頁路、第二張限制路，兩張都在等結果、還沒有任何一輪判定時按鍵 → 整頁路的那張收掉（`user`、loading），限制路的那張不收（`kept`）。
    - 等結果中的限制路紀錄：按鍵 → 不收；動動停停讓判定逾期之後再按 → 收掉。
    - 第一張翻好（整頁路）之後才建立限制、還沒有任何一輪判定：第二張剛送出時按 → 第一張藏起來、第二張 `kept`；第二張還在擷取時按 → 第一張藏起來、第二張照舊作廢（`unsent:1`）。
52. held：動動停停讓判定逾期而藏起來，停下後這一輪比過沒換 → 當場顯示（離藏起來不到 3 秒）；之後 12 秒內不補看（一格都沒藏）、沒有請求。
53. 基準圖：4 張限制路的紀錄都留著基準圖；第 5 張（比其他張大一點，候選照面積取前 4 張）進來後剛好放掉一張；那一張只露出一半時沒有判定（藏起來），另一張只露出一半的照常比、顯示；紀錄收掉（元素移除）時它的基準圖放掉。
54. 退回時已貼的譯圖：
    - 兩張顯示著、看門狗退回 → 全部藏起來，之後照舊路 3 秒後顯示、2／5／10 秒補看（序列 `11 00 11 00 11 00 11 00 11`），沒有請求、沒有 `img-clear`（仿既有「跟讀 [21]」）。
    - 一直在動：3 秒時已經藏起來，9 秒退回 `moving` 時從退回這一刻重新算 3 秒 → 退回後滿 3 秒才比過、顯示回來。
55. 既有的跟讀與分頁畫面測試（「跟讀 [11]」到「[24]」、「[29]」、「[30]」、「[35]」、「[40]」等）在 `restrict` 關閉的 `tabEnv` 下照舊通過，預期不變；等同性（[22]）三輪照過；設定頁三語測試更新。
56. **部分可見的取樣管線**（結構）：只露出一半時，沒有任何一次把 `<video>` 直接畫進 32×32 的 canvas；每一輪都先把影格那一截裁到和基準圖同倍率的 canvas，32×32 的簽章一律從自己的 canvas 縮；基準圖取的是同一截（下半）。替身重現不出瀏覽器直接縮 `<video>` 的不穩定，這條的實際效果靠實機。
57. **有效判定的壽命與出口**：
    - 動 30 格停 1 格、動 3 格停 1 格，第 62 格按方向鍵並換頁、之後每約 3.4 秒滾輪一次 → 舊譯圖在最近一輪完成後 `FOLLOW_HOLD_MS` 內藏起來、之後不再顯示在新頁上；換頁前那一下 `kept`，之後的滾輪不是。
    - 隔格動一直不停、中途換頁 → 最近一輪完成後 `TAB_MOVE_MAX` `tab-lim-drop moving`（計次），之後照舊路收掉換了的頁、自動翻新的一頁。
    - 停頓 10 分鐘回來、第一格動畫幀之前按鍵 → 不是 `kept`、藏起來；之後一輪內判出換了、收掉，不退回。
    - 停頓前 ping、停頓中才送到的影格：回來那一格不裁不判，按鍵不是 `kept`。
    - 每格動畫幀都隔 600 ms → 連續停頓的第一格起超過 `TAB_MOVE_MAX` 退回 `moving`，不停分享。
    - 正常情況不變：滾輪 1～3 格連續捲（每格 18 格動畫幀）、捲完靜止、靜止時點空白 → 每一下都 `kept`、疊層全程顯示、沒有請求；連續慢捲 → 最近一輪完成後滿 `FOLLOW_HOLD_MS` 才藏，停下後一輪內顯示回來。
58. **被略過的動作留痕**：
    - `kept` → 換頁 → 下一輪之前 `endTrack` → 翻好的與等結果中的都 `img-clear user`、疊層不在、跟讀以 `stream` 結束；下一輪比過沒換之後才停的照 0.15.78 留著。
    - 等結果中的 `kept` 之後、下一輪比過之前看門狗退回 → `img-clear user`（loading）；比過之後才退回的不收。

**整套**：在 `yakuru/` 跑 `npm test`。`userscript-static` 的 `setTimeout` 仍是 6 個、沒有 `setInterval`、圖片段沒有 `unsafeWindow`。

### 實機驗收

**階段 A：獨立 Edge，代理自己跑，兩包各一輪。**

- **啟動**：`msedge --remote-debugging-port=<埠> --user-data-dir=<scratchpad 暫存> --inprivate --disable-extensions --auto-accept-this-tab-capture --no-first-run`。
- **腳本怎麼跑進去**：沒有 Tampermonkey，所以用 Node 的 CDP 小工具（scratchpad 裡，延伸 `elcap2/drv.mjs`，不進 repo）：
  1. `Page.addScriptToEvaluateOnNewDocument` 注入 `(function (GM_xmlhttpRequest, GM_getValue, GM_setValue, GM_registerMenuCommand, GM_info, unsafeWindow, __IMT_LOADER__) { <translate.user.js 全文> })(墊片…)`。這和測試 `makeEnv` 的包法相同，模擬 `@run-at document-start`。
  2. `GM_getValue`／`GM_setValue`：頁內物件，預先放好配對的伺服器位址與通行碼（鍵名照 `pairedOrigin`／`readCredential` 的實作，實作時讀碼確認）和設定快取。
  3. `GM_xmlhttpRequest`：用 `Runtime.addBinding` 把請求交給 Node。Node 回假的 `/api/settings`（`imageContent:true`）、`/translate/image/submit`、`/poll`（固定的 done 結果與一張純色譯圖），再用 `Runtime.evaluate` 呼叫回應。不花真的翻譯額度，驗的是腳本行為。
  4. Alt+P：`Input.dispatchKeyEvent`（`modifiers: 1`），是使用者手勢、`isTrusted` 成立；分享視窗由 `--auto-accept-this-tab-capture` 自動允許。
  5. 觀察：`Runtime.consoleAPICalled` 收 `[yakuru:diag]`，看 `tab-grab` 的 `lim` 欄位（`ok`／理由、`k`、`limMs`、`tag`、`limFails`）、`tab-lim-judge`（每輪判定的摘要：`same`／`changed`／`none`／`part`）、`tab-user` 的 `kept`、`tab-lim-hold`（`lapse`／`stall`）、`tab-lim-drop`、`tab-unlim`、`img-clear`；`Page.captureScreenshot` 看譯圖有沒有閃（疊層在 closed shadow root 裡，只能看畫面）。
- **限制**：注入的是主世界，不是 Tampermonkey 的環境，所以腳本環境裡拿不拿得到 `RestrictionTarget`，這一階段驗不到。
- **項目**：少年ジャンプ＋一話，跟讀開著
  - 包 1：`lim ok`、`k`、`limMs`、目標 tag；擷取時不閃、懸浮球不藏；送出的圖尺寸和舊路相同；跟讀翻頁照常。
  - 包 2（症狀三情境）：
    - 用真的滾輪事件（`Input.dispatchMouseEvent` 的 `mouseWheel`，頁面照常平滑捲動）連捲多格，捲 100、200、300 px 譯圖都不藏、停下後一輪內有取樣時刻（不可 `silent`）；捲到可見比例低於下限才藏，捲回來一輪內顯示。
    - 點空白、無效按鍵連做 20 秒不閃。
    - 正常翻頁約半秒內換新、沒有整張藏 3 秒。
  - 退回與解除：
    - 把視窗改大後用 CDP 拿掉目標的 `isolation` 反覆到超過 `TAB_ISO_READD` 強迫退回 → 不停分享，之後照舊路運作。
    - 連續強迫退回到 `TAB_LIM_TRIES` 用完 → 之後照舊路運作（點空白藏 3 秒，和 0.15.78 相同）。
    - 各退回理由的次數分布（用來定 `TAB_LIM_TRIES`）、每話的退回次數（跨路多翻一次的頻率）。
  - 靜止 20 秒不誤退回。
  - 滑鼠在閱讀器上移動、點中央，連做 20 秒：數 `img-clear swapped` 與交件次數，應為 0。
  - 沒開跟讀：同一話照 0.15.78 的行為，沒有任何限制的呼叫。
  - 回歸：comic-walker、heros-web 各一頁，沒有分享、沒有任何限制的呼叫。

**階段 B：使用者自己的 Edge＋Tampermonkey（必要；代理不能代按允許）。**

- 兩包做完、階段 A 過了之後打一個安裝檔，請使用者在自己的 Edge＋Tampermonkey 驗：先看主控台 `tab-grab` 的 `lim` 是 `ok` 還是 `unsupported`。`unsupported` 時行為和現在一樣，回報後再決定要不要做備援（要做的話取得動作得放在圖片段外，並處理 `userscript-static.test.js:543`）。
- 跟讀開著：少年ジャンプ＋連翻幾頁、點空白、滾輪捲整頁；同一套閱讀器的另一站（comic-days 或 comic-action）一頁；comic-walker 回歸。
- 用 Claude in Chrome 在使用者的 Edge 截圖逐張看（頁首、正文、頁尾、選單）；畫面怪就算沒過。回報分開寫「截圖看過的」和「只有程式驗的」。

## 不做什麼

- 不在框架裡做、不在全螢幕做（同舊路）。
- 沒開跟讀時不建立限制（P2-A1 選項 a，待使用者確認；要擴到沒開跟讀是之後加做）。
- 擷取（送翻譯）與裝上前再驗仍要整張看得到；比對可以部分可見（至少 `TAB_PART_MIN`）。
- 不改舊路的任何規則：held 中位置動了、內容沒變，照 0.15.78 收掉重翻。
- 不用 `cropTo`（Region Capture）：它裁切但不排除疊在上面的東西，解決不了疊層被拍進去。
- 不 `clone()` 軌道，不開第二條 `getDisplayMedia`。
- 不學、不監看網站的 DOM 訊號（C′ 已否決）。
- 不做 `unsafeWindow.RestrictionTarget` 的備援。
- 不新增 `setTimeout`／`setInterval`，不改外殼段、`SHELL_VERSION`、伺服器、`config.js`。
- 不改還沒送出的 tab 紀錄被使用者動作作廢的規則（`tabUnsent` → `tabAbandon`）。
- 不改讀得到的 canvas、img、blob、bg 的任何流程。
- 不自動換目標去追會移動的容器：選錯就退回，下一次擷取時重選，次數有上限。

## 風險與未知

- **腳本環境裡拿不拿得到 `RestrictionTarget`**、它對頁面元素 `fromElement` 會不會成功：未驗證（知識庫記的是腳本和網頁同一個環境，機會高）。階段 B 才驗得到；拿不到就是 `unsupported`，行為和現在一樣。
- **`captureTime`** 在 Edge 159 有、時間軸對；其他版本或 Chrome 未驗證。沒有就是 `nocapt`，走舊路。
- **寫 `isolation` 會改目標內子孫和目標外元素的疊放順序**（例如目標內的下拉選單本來要蓋過目標外的頁首）。只寫在最外層的目標上，已是堆疊環境就不寫；少年ジャンプ＋試驗沒有位移，其他站未驗證。跟讀結束、退回時還原。
- **`limStackCtx` 列的情況是否都符合 Element Capture 的要求**、`transform-style: preserve-3d` 與 `display:inline` 是否真的會讓限制失效：未驗證，都由建立時的影格檢查兜底。
- **ping 被不透明元素整個蓋住就不出格。** 自己的疊層（譯圖疊層、狀態框、按鈕、校準標記）已由 ping 的層級處理（0.3）。網站的頂層元素（dialog、popover）或層級比宿主高的元素蓋住左緣中點時 → 建立時 `silent`、生效中看門狗 `silent` 退回。方向安全，代價是那時用不到這個功能。
- **看門狗的 `TAB_FRAME_MS` 另外代打「目標不會在靜止時連續 1 秒不合格」**：官方文件說目標可以隨時在合格與不合格間切換，不合格時不出格。靜止時超過 1 秒不合格會被判成 `silent` 而退回。方向安全，計次。
- **生效中的大小不合**：在動時影格本來就比版面晚，不計時、不退回。靜止時一直有新影格、但大小一直對不上 V×k，算進看門狗（`silent` 退回）：這種狀態下拿不到判定，不退回的話譯圖會一直藏著。
- **在動時 `limCheck` 照跑**：在動時不計時的只有看門狗與影格大小；`gone`／`host`／`iso`／`outside` 只看結構與方框，在動時照樣退回（翻頁滑動時新頁出現在目標外，不用等停下）。
- **一直在動的期間（連續捲動）不判定**：譯圖跟著它的元素走；停下後一輪內補判。有效判定最長撐到最近一輪完成後 `FOLLOW_HOLD_MS`（在動也算），超過就先藏起來——所以連續慢捲約 2.5～3 秒（看捲動開始時離上一輪完成多久）會藏；最近一輪完成後 `TAB_MOVE_MAX` 都比不成 → `moving` 退回、計次。動動停停讓每段靜止都做不完一輪時同樣處理。在動時翻頁（內容換了、方框也在動）的那段，舊譯圖最長留到最近一輪完成後 `FOLLOW_HOLD_MS`。
- **捲動中譯圖位置可能落後幾格**：疊層是 `position:fixed`，由動畫幀（`tick` → `place`）每格照元素方框重寫位置；頁面的捲動由瀏覽器的合成執行緒先動，主執行緒那一格忙時疊層會落後（階段 A 一張截圖落後約 59 px，下一張對齊）。讀得到的 canvas、img、背景圖的疊層是同一套，捲動時本來就這樣；舊路的分頁畫面因為滾輪先藏譯圖而看不到。
- **ping 沒回應會重發**：`TAB_PING_MS`（100 ms）取自靜止時的實測（ping 到影格最長 25.6 ms、串流約 30 fps）；其他機器、其他站的影格間隔未驗證。太短會變成接近每格動畫幀都 ping（新鮮度仍對 `since` 比，不會因此對不上，只是多製造重畫），太長只會讓一輪慢一點。
- **部分可見的下限**：`TAB_PART_MIN`（0.4）只在少年ジャンプ＋一話（DPR1、1.5）量過；白底很像的頁對這一話沒有，只能用底部白邊代替。可見比例低於下限時照舊藏起來。
- **限制路單次判「換了」就收**：目標子樹裡畫在 canvas 上方的東西（控制列、提示、章末面板）出現時可能被當成換頁、收掉重送。少年ジャンプ＋一般版面實測沒有這種元件；其他站、全畫面模式未驗證。階段 A 量。
- **`TAB_ISO_READD`（3）、`TAB_LIM_TRIES`（5）、`TAB_PART_MIN`（0.4）、`TAB_REF_KEEP`（4）、`TAB_MOVE_MAX`（3 × `FOLLOW_HOLD_MS`）是起點**：`TAB_ISO_READD` 代打「網站在一段限制內不會一直洗樣式」，`TAB_LIM_TRIES` 代打「失敗不會一直發生」，`TAB_MOVE_MAX` 代打「這個頁面的版面不會停下來」。用完的結果是這條串流走舊路（功能時有時無）。階段 A 看分布後定。
- **跨路比對**：DPR1 時兩路裁切差一列，14 頁裡 5 頁跨路會被判成換了（DPR1.5 時 0 頁）。每次換路可能多翻一次，方向安全；階段 A 數退回次數，常發生再處理。沒換的跨路紀錄在建立限制後的第一輪會藏起來約半秒（第二輪換基準後顯示回來）。
- **`TAB_STALL_MS`（500 ms）** 代打「頁面這段時間沒在畫」：分頁切到背景、最小化、鎖定螢幕回來的那一格不算進等待與看門狗，有效判定當場逾期（譯圖藏起來、使用者動作照舊路），進行中的一輪作廢重開；回來的第一輪立刻開始，沒換就顯示回來，底下在背景時換了頁就一輪內收掉。看得見的頁面若一直每格都隔超過 0.5 秒（每秒不到 2 格），每一格都是停頓格、一輪都做不完：譯圖藏著、看門狗不觸發，從連續停頓的第一格起 `TAB_MOVE_MAX` 後退回 `moving`、走舊路。
- **`novfc`**：有 `requestVideoFrameCallback` 卻還沒通知過任何一格的串流不試限制，下一次擷取再看；真的一直不通知時每次擷取都照舊路，和 0.15.78 相同。
- **基準圖記憶體**：最多 4 張送出去的大小（約 1096×1600），收掉、重翻、換回整頁路時放掉。
- **跟讀結束時收掉顯示中的譯圖**：跟讀不是用 Alt+P 結束而且有解除限制時，done 的 tab 紀錄照沒開跟讀的規則收掉；沒有其他 tab 紀錄時 `tabMaybeStop` 接著停掉串流，之後再按 Alt+P 要重新允許分享。
- **退回時的處理**：跟讀中會藏一次（從退回起 3 秒，已經藏著的也重新算），使用者看得到。這是安全方向。
- **反白翻譯的宿主**搬進目標容器時會被拍進去，和舊路相同（舊路也不藏它）。
- **top layer**：目標子孫裡的 popover 或 dialog 會不會被拍、目標外的網站 top layer 元素在兩路的差異：未驗證。
- **`OperationError: Not implemented.` 原因不明**：計次，每條串流最多 `TAB_LIM_TRIES` 次，之後走舊路。
- **網頁自己對同一條軌道 `clone()`** 會讓 `restrictTo` 失敗：網頁拿不到我們的軌道，理論上不會發生，發生了也走 `reject`。
- **解除時的四角標記**：`limOff` 會在視窗四角放約 30 ms 的標記（同舊路擷取），使用者可能看到一閃。
- **腳本大小**：兩包合計約 +410 行、約 25 KB，離 2 MiB 很遠。

## 計畫審查紀錄
- 第 1 次（獨立代理，Codex 週額度未恢復）：needs-attention，13 條（2 高、9 中、2 低），全部採納並改進正文：限制期間拿不到判定的紀錄照舊路處理使用者動作；解除限制用串流狀態 tab.unlim 把關；B 段改成直接辨認整頁影格；新鮮度兩段式；元素不在目標裡即退回；限制嘗試併進舊路擷取的標記段；三個 await 設上限；不做 unsafeWindow 備援；替身與測試補齊；isolation 優先用既有堆疊環境並在閒置時還原；宿主檢查方向、函式名、目標 3 與 S 的敘述修正；暫時性退回不計入永久次數。
- 第 2 次（獨立代理，Codex 週額度未恢復）：要改，12 條（3 高、6 中、3 低），全部採納；加上實測 M1–M11（`elcap2`，Edge 159）的結果，改成第 3 版。主要改動：
  - 限制只在跟讀開著時建立、跟讀結束就解除；沒開跟讀整條走舊路（第 11 條）。
  - 拿掉只記錄的那一包，改成兩包一起發；退回舊路時行為和 0.15.78 相同，不改舊路規則（第 11 條）。
  - 部分可見也判定：比「基準圖的同一截」，可見比例下限 0.4（第 1 條、M7）。
  - ping 改到宿主左緣、三色輪替、單一入口；新鮮度只用 `captureTime`，沒有就不建立；等影格的地方都自己 ping（第 8 條、M1–M4）。
  - 幾何靜止才取樣；在動時不判定、不退回、看門狗不計時、判定凍結（第 7 條、M6）。
  - 解除確認改看四角標記與當下視窗的倍率；輸出倍率用建立當下的整頁倍率、每格重量 k（第 2、6 條、M4、M5）。
  - `outside` 檢查移進 `limCheck`、排在暫停之前；只有 `outside` 才 ban；單一計次 `TAB_LIM_TRIES`（第 3、4 條）。
  - 跨路比對兩個方向同一條規則、不在建立時換基準；一律挑最外層目標（第 5、9 條、M8、M10）。
- 第 3 次（獨立代理，只審修訂處）：前 12 條都已解決；新發現 6 條（1 高、2 中、3 低）全部採納並改進正文——ping 沒回應會重發、跟讀結束與串流被停時解除限制的收尾、ping 的層級、一直在動的出口、幾處說法與數字、補 6 條測試。
- 包 2 的獨立審查 5 條（1 高、2 中、2 低）與階段 A 實機驗收 1 條（F1：部分可見的比對把沒換的頁判成換了）已修，正文已同步：部分可見先裁到 canvas 再算簽章；有效判定以最近一輪完成的時刻為準（牆上時間）、出口與停頓格的處理；被略過的使用者動作留痕、退回與停分享時補處理；設定頁三語。另補一條安全補強：看得見卻一直每格都停頓時照樣走出口。
