# 圖片翻譯 CSP 備援：createImageBitmap + Canvas 疊層實作計畫

> Antigravity CLI 規劃草案（codex-dispatch plan-architect）。conversation：4982650c-2896-4d08-b680-5211bb0e10bd；產出：2026-12-11T15:39:06.707Z；耗時 374s。
> 草案僅供 Claude 審閱修訂，並需經 Codex plan-review 後才作為實作依據。
> Claude 修訂：遮擋判斷改成「逐點往下找，先碰到原圖＝沒擋；跳過原圖的祖先（在原圖後面）；一個點找不到原圖也找不到遮擋元素＝不算擋」，只有遮擋矩形蓋滿整個可見框才整張藏，否則挖空（修正草案「九點都沒看到原圖就藏」在原圖 pointer-events:none 時會整張誤藏、以及把原圖後面有底色的容器當成遮擋的問題）；補上內嵌框（A126 的同網域大框）裡同樣適用；補使用者決定（A127 a）與驗收以 Edge 截圖為準。
> 需求：需求：yakuru/userscript/translate.user.js 的圖片翻譯（startImage）。目前譯圖回來後 swapIn 依序試 blob: 與 data: 網址（probe 用獨立 <img> decode），都失敗就 idle(ent,'imgBlocked') 提示『這個網站不允許顯示譯圖』。真實案例：gundam-gcg.com 用 meta CSP img-src …

## 目標

在 `yakuru/userscript/translate.user.js` 的圖片翻譯模組（`startImage`）中，當伺服器回傳譯圖後，`swapIn` 依序以獨立 `<img>` `probe` 驗證 `blob:` 與 `data:` 網址**皆失敗**（例如 `gundam-gcg.com` 的 meta CSP `img-src` 禁止 `blob:` 與 `data:`），且目標不是 X 背景兄弟（`!ent.sib`）時，改用 `createImageBitmap(Blob)` 解碼譯圖並繪製於 `<canvas>` 疊層上：

- `<canvas>` 掛在既有的 closed shadow 宿主（`#yakuru-image` 的 `rootEl`），設 `pointer-events: none`、`z-index: 1`（低於 `.btn` 的 `2` 與 `.st` 的 `3`），不改動網站 DOM。
- 每格（rAF `tick` → `place(ent)`）依原圖 content-box、祖先包含塊鏈 `overflow` 裁切（`place()` 既有邏輯）、視窗範圍，以及 `object-fit`／`object-position` 精確對齊並繪製。
- 被網站其他不透明／半透明元素（如 sticky header、modal、下拉選單、其他媒體元素）蓋住時，依 `elementsFromPoint` 命中結果避開或隱藏，不浮在網站元素上方；透明覆蓋層（如 `<a>` 連結）則不誤判為遮擋。
- 「原」按鈕、還原、換頁、圖被移除、網站換圖、全螢幕、站內播放器開啟，以及非同步解碼期間作廢時，一律移除 `<canvas>` 並呼叫 `bitmap.close()`。
- X 背景兄弟（`ent.sib`）不做備援，維持原行為顯示 `imgBlocked`（「這個網站不允許顯示譯圖」）。
- 不改動三段 `[shell-begin]`…`[shell-end]` 外殼範圍（不動 `SHELL_VERSION` 與 `yakuru/test/fixtures/shell-hash.json`）、不改伺服器、不改版本號。

## 涉及檔案

### 1. `yakuru/userscript/translate.user.js`

- **純邏輯段（圖片翻譯，L4919–5014）與 `pure` 匯出（L6032–6044）**
  - 新增純函式（放在 `imageDensity` L4989–4992／`cssUrlOf` L4995–4997 旁並匯出於 `pure` L6044）：計算 `object-fit`／`object-position` 與可見裁切框對應的 `<canvas>` 位置與 `drawImage` 參數（例如 `imageCanvasLayout`）。
  - 確認不落在外殼範圍內（三段外殼為 L5441–5677、L6273–6924、L18859–18870）。
- **圖片翻譯樣式與瀏覽器段（L10633–11263）**
  - `IMG_CSS`（L10648–10662）：新增 `.ov` 規則（`position:fixed;z-index:1;pointer-events:none;margin:0;padding:0;border:0;display:block;`）。
  - `startImage` 初始化區域（L10664–10699）：於 `document-start` 留住原生 `createImageBitmap` 參照；更新 `ent` 狀態註解（新增 `ov` 欄位）。
  - `scan(x, y)` 附近（L10812–10825）：抽出共用的「是否為不透明／遮擋元素」判斷函式（供 `scan` 與 canvas 遮擋檢測共用，避免重複邏輯）。
  - `addEnt(img)`（L10871–10890）：`ent` 初始物件補 `ov: null`。
  - `check(ent)`（L10929–10933）：`ent.phase === 'done'` 且有 `ent.ov` 時，即使游標不在圖上也每格呼叫 `place(ent)`。
  - `place(ent)`（L10958–10991）：於算出可見框 `[l, t, rr, bb]` 後，若有 `ent.ov` 則執行定位、遮擋檢測與條件式重繪（`drawOverlay`）。
  - `candidates(rendered)`（L11122–11134）：拆出 `blobOf(rendered)` 建立 `Blob`，避免 `swapIn` 備援時重複 `atob`，且即使 `URL.createObjectURL` 不可用仍可產生 `Blob`。
  - `swapIn(ent, res, live)`（L11161–11181）：所有 URL 候選失敗且 `!ent.sib` 時轉入 `swapCanvas(...)`；`ent.sib` 或備援失敗時照舊 `diag('img-swap', { ok: false, ... })` 並 `idle(ent, 'imgBlocked')`。
  - `applySwap` 旁（L11187–11223）：新增 `applyCanvas(ent, bitmap, partial)`（共用與 `applySwap` 相同的 `ent.phase = 'done'`、`partial` 提示計時、`label(ent)`、`place(ent)`、`wake()` 收尾）。
  - `swapChanged(ent)`（L11229–11232）：針對 `ent.ov` 檢查 `urlOf(ent.img) !== ent.src` 以及原圖 `src`／`srcset` 屬性（及 `<picture><source>` `srcset`）是否被網站改動。
  - `undoSwap(ent)`（L11235–11249）：統一負責移除 `ent.ov.canvas` 並呼叫 `ent.ov.bitmap.close()`（涵蓋「原」按鈕、`restore`、`idle`、`drop`、`clearAll`、換頁、移除、換圖、全螢幕、播放器開啟與例外收尾）。

### 2. `yakuru/test/userscript-image.test.js`

- **純邏輯測試段（L28–159）**：擴充 `imageCanvasLayout` 的單元測試。
- **假 DOM／環境（`makeDom` L179–301、`makeEnv` L326–391）**：替 `<canvas>` 補齊最小 `getContext('2d')`（記錄 `clearRect`／`drawImage` 呼叫與寬高），並在 `makeEnv` 支援可控的 `createImageBitmap`（預設可配置，保留既有 L745–756 雙候選失敗測項語意）與 `devicePixelRatio`。
- **瀏覽器段測試（L733–1318）**：擴充 canvas 備援、對齊、裁切、遮擋、還原與各類清理／失敗情境測試。

### 3. `yakuru/test/userscript-static.test.js`（僅驗證不違反既有斷言；原則上無需修改）

- 需嚴格遵守 L484–541 既有限制：
  - L493–499：`diag('img-...')` 行不可含 `url`/`src`/`currentSrc`/`dst`/`text`/`textContent`/`href`/`origin`/`json`/`body`/`settings`/`result`/`res`（除 `!!res`、`res ?`）。
  - L511：僅一個 `attachShadow({ mode: 'closed' })`。
  - L522：`setTimeout(` 在圖片翻譯段總數固定為 `6`（不新增額外 `setTimeout`）。
  - L524–525：`setAttr` 屬性名集合固定為 `['sizes', 'src', 'srcset']`。

## 步驟

### 1. 新增純邏輯版面與 `object-fit`／`object-position` 計算

在 `yakuru/userscript/translate.user.js` 純邏輯段（L4998 附近）實作並於 `pure`（L6044）匯出 `imageCanvasLayout(contentBox, clipBox, viewW, viewH, natW, natH, fit, pos)`（與內部 `parseObjectPos`）：

- 解析 `object-position`：支援百分比（`50%`）、像素（`10px`）、關鍵字（`left`/`center`/`right`/`top`/`bottom`），以及瀏覽器計算後常見的單軸線性 `calc(P% ± Lpx)`；無效值退回 `50%`。
- 依 `object-fit`（`fill`、`contain`、`cover`、`none`、`scale-down`，未知值退回 `fill`）與 `(natW, natH)` 算出譯圖繪製矩形 `draw = { left, top, width, height }`：
  - `fill`：`dw = cw, dh = ch`
  - `contain`：`s = Math.min(cw / nw, ch / nh)`
  - `cover`：`s = Math.max(cw / nw, ch / nh)`
  - `none`：`dw = nw, dh = nh`
  - `scale-down`：`s = Math.min(1, cw / nw, ch / nh)`
- 計算可見 canvas 視窗矩形：`canvasBox = contentBox ∩ clipBox ∩ [0, 0, viewW, viewH] ∩ draw`。若寬或高 `<= 0` 回傳 `null`。
- 回傳 `{ left, top, width, height, dx: draw.left - left, dy: draw.top - top, dw: draw.width, dh: draw.height }`，讓 `drawImage` 直接以相對 canvas 左上角的座標繪製並由 canvas 自動裁切（避免 9 參數 `drawImage` 來源裁切浮點越界問題）。

### 2. 拆出 `Blob` 建立並串接 `swapIn` → `swapCanvas` 備援

- 在 `startImage` 頂部（L10676 旁）留存原生 `const makeBitmap = typeof createImageBitmap === 'function' ? createImageBitmap : null;`。
- 將 `candidates(rendered)`（L11122–11134）中的 base64 轉 `Blob` 抽成 `blobOf(rendered)`，在 `swapIn` 開始時建立一次 `blob`，供 `URL.createObjectURL(blob)` 與備援 `makeBitmap(blob)` 共用。
- 在 `swapIn(ent, res, live)`（L11164–11168）當 `i >= list.length`：
  - 若 `ent.sib` 存在、或 `!makeBitmap`、或 `!blob`：直接 `diag('img-swap', { ok: false, tried: list.length }); return idle(ent, 'imgBlocked');`。
  - 否則呼叫 `swapCanvas(ent, res, blob, live, t0, list.length)`：
    - 呼叫 `makeBitmap(blob)`，以 `g(...)` 包裹 `.then`／`.catch`。
    - 失敗時：`diag('img-swap', { ok: false, tried: list.length }); idle(ent, 'imgBlocked');`。
    - 成功時先檢查 `live()`：若已失效（換頁、換圖、移除、全螢幕、播放器開啟），立刻 `closeBitmap(bitmap)` 並返回（不掛 canvas、不印 `img-swap`）。
    - 驗證 `bitmap.width > 0 && bitmap.height > 0`、`ensureHost()` 成功，建立 `<canvas class="ov">` 並取 `getContext('2d')`；任一不成立則 `closeBitmap(bitmap)`、`diag('img-swap', { ok: false, tried: list.length })`、`idle(ent, 'imgBlocked')`。
    - 成功後呼叫 `applyCanvas(ent, canvas, ctx, bitmap, res.partial === true)`，記錄 `diag('img-swap', { ok: true, kind: 'canvas', ms: Math.round(performance.now() - t0) })`。

```js
// swapCanvas 核心防漏模式（概念片段）
Promise.resolve().then(() => makeBitmap(blob)).then(g((bmp) => {
  if (!live()) { closeBitmap(bmp); return; }
  if (!bmp || !(bmp.width > 0 && bmp.height > 0) || !ensureHost()) { closeBitmap(bmp); return fail(); }
  const canvas = mk('canvas', 'ov');
  const ctx = canvas.getContext && canvas.getContext('2d');
  if (!ctx) { closeBitmap(bmp); return fail(); }
  applyCanvas(ent, canvas, ctx, bmp, res.partial === true);
}, 'img-bitmap'), g(() => fail(), 'img-bitmap'));
```

### 3. 建立 `applyCanvas`、樣式層級與 `undoSwap`／`swapChanged` 整合

- `IMG_CSS`（L10648–10662）新增：
  `'.ov{position:fixed;z-index:1;pointer-events:none;margin:0;padding:0;border:0;display:block;}'`
- `applyCanvas(ent, canvas, ctx, bitmap, partial)`：
  - 記錄原圖目前屬性快照以便偵測網站換圖（含 `<picture>` 內 `<source>` 的 `srcset`、以及 `ent.img` 的 `src`／`srcset` 屬性）。
  - 將 `canvas` 加入 `rootEl`（與 `ent.btn` 同宿主，因 `.ov` `z-index: 1` < `.btn` `z-index: 2` < `.st` `z-index: 3`，疊層永遠不蓋住按鈕與狀態框）。
  - 設定 `ent.ov = { canvas, ctx, bitmap, key: '', snap }`、`ent.phase = 'done'`。
  - 共用 `finishDone(ent, partial)` 處理 `setStatus`、`imgPartial` 延時提示（重用既有 `setTimeout`，不增加 `setTimeout` 數量）、`label(ent)`、`place(ent)` 與 `wake()`。
- `swapChanged(ent)`（L11229–11232）：
  - 若 `ent.ov` 存在：只要 `urlOf(ent.img) !== ent.src` 或 `ent.ov.snap` 中任一節點失連／屬性值變動，即回傳 `true`（觸發 `drop(ent, 'site')`）。
- `undoSwap(ent)`（L11235–11249）：
  - 若 `ent.ov` 存在：先取本地參照並清空 `ent.ov = null`，再 `try { ov.canvas.remove(); }` 與 `try { ov.bitmap.close(); }`。
  - 確保「原」按鈕、`restore`、`idle`、`drop`、`clearAll`（換頁、移除、換圖、全螢幕、播放器開啟、`g()` 崩潰）全部統一清除且無雙重釋放風險。

### 4. 在 `place(ent)` 與 `check(ent)` 實作每格追蹤、繪製與遮擋避讓

- `check(ent)`（L10932）：改為 `if (ent.phase !== 'done' || ent.ov || hovered === ent.img || ent.st || onBtn === ent) place(ent);`，讓 canvas 譯圖在游標移開後仍每格追蹤位置、大小、捲動、裁切與遮擋。
- 在 `place(ent)`（L10958–10991）中，針對 `ent.ov` 呼叫 `updateOverlay(ent, box, cs, [l, t, rr, bb], vw, vh)`：
  1. **原圖可見性檢查**：若 `!vis` 或 `cs` 為 `display:none`／`visibility:hidden`／`opacity === '0'`，隱藏 `ent.ov.canvas`（`show(ov.canvas, false)`）並返回。若宿主失連先嘗試 `ensureHost()`。
  2. **Content-box 與版面計算**：從 `box` 扣除 `border*Width` 與 `padding*` 得到 `contentBox`，以 `natW = img.naturalWidth || ov.bitmap.width`、`natH = img.naturalHeight || ov.bitmap.height`（確保高密度 2x 圖在 `object-fit: none`/`scale-down` 尺寸正確），呼叫 `imageCanvasLayout(contentBox, { left: l, top: t, right: rr, bottom: bb }, vw, vh, natW, natH, cs.objectFit, cs.objectPosition)`；回傳 `null` 則隱藏並返回。
  3. **遮擋檢測（不浮在網站元素上）**：
     - 在可見 canvas 框內取 3×3 共 9 個取樣點（四角落與四邊中點內縮 2px，加中心點）。
     - 每個點呼叫 `doc.elementsFromPoint(x, y)`（最多看前 12 層）：
       - 跳過 `/^yakuru-/.test(el.id)`（自己的按鈕與更高層級的懸浮球／反白／寫作宿主）。
       - 遇到 `el === img` → 此點無遮擋。
       - 遇到遮擋元素（共用 `isBlockingEl(el, cs)`：非 `opacity === '0'`，且具不透明／半透明 `backgroundColor`、`backgroundImage !== 'none'`、`backdropFilter !== 'none'`，或為 `IMG`/`VIDEO`/`CANVAS`/`IFRAME`/`EMBED`/`OBJECT`/`DIALOG`）→ 記錄其 `getBoundingClientRect()` 至遮擋清單（以元素去重）。
       - 跳過原圖的祖先（`el.contains(img)`）：祖先在原圖後面，不是遮擋（原圖 `pointer-events:none` 時清單裡沒有原圖，會一路看到後面的容器）。
       - 每個點：先碰到 `img` → 沒擋；先碰到遮擋元素 → 記下它；12 層內兩者都沒碰到（含 `list.length === 0`、原圖 `pointer-events:none`）→ 這個點不算擋。
       - 只有某個遮擋矩形蓋滿整個可見 canvas 框時才 `show(ov.canvas, false)` 並返回；其餘情況照下一步挖空遮擋矩形。
  4. **定位與差異重繪**：
     - 更新 `ov.canvas` 的 CSS `left`/`top`/`width`/`height`（以及 `opacity` 與原圖一致），並 `show(ov.canvas, true)`。
     - 以 `dpr = Math.min(4, Math.max(1, finiteOr(win.devicePixelRatio, 1)))` 算出實體像素 `pw = Math.max(1, Math.round(lay.width * dpr))`、`ph = Math.max(1, Math.round(lay.height * dpr))`。
     - 組合繪製鍵 `key`（含 `pw, ph, dx, dy, dw, dh` 與各遮擋矩形相對 canvas 的整數座標）；僅在 `key !== ov.key` 時重設 `canvas.width`/`height`、`clearRect`、`drawImage(ov.bitmap, lay.dx * sx, lay.dy * sy, lay.dw * sx, lay.dh * sy)`，並對每個遮擋矩形執行 `ctx.clearRect(...)` 挖空，避免覆蓋 sticky header、下拉選單等網站元素。
     - 單純捲動未改裁切與遮擋時 `key` 不變，零重繪開銷。
     - `drawImage` 包裹局部 `try/catch`：若繪製拋錯（如 context lost），收掉該張圖並 `idle(ent, 'imgBlocked')`，不讓 `g()` 連帶停用整頁圖片翻譯。

### 5. 內嵌框

- A126 之後，同網域、佔畫面一半以上的內嵌框（鋼彈卡片詳細頁就是）裡也會啟動 `startImage`，用的是框自己的 `window`／`document`；備援的 canvas 掛在框自己的宿主裡、座標用框自己的視窗。不需要額外程式，但測試與真機驗收要涵蓋。

## 測試方式

所有測試皆以既有指令 `npm test`（`yakuru/package.json` L7：`node --test test/*.test.js`）執行，不需額外套件。

### 1. 擴充 `yakuru/test/userscript-image.test.js`

- **純邏輯測試（擴充於 L28–159 區段）**：
  - 測試 `us.imageCanvasLayout`：
    - 五種 `object-fit`（`fill`、`contain`、`cover`、`none`、`scale-down`）在寬圖／長圖／方圖與 `2x` 高密度 `natW/natH` 下的座標與尺寸。
    - `object-position` 各種格式（`50% 50%`、`0% 0%`、`100% 100%`、`left bottom`、`10px 20px`、`calc(100% - 10px) calc(50% + 5px)`、空值／無效值退回置中）。
    - `overflow` 裁切框與視窗邊界裁切（部分裁切時 `dx`/`dy` 為負值且寬高縮減；完全裁出時回傳 `null`）。
    - `padding`／`border` 扣除後的 content-box 計算。
- **假 DOM／環境補齊（`makeDom` L179–301、`makeEnv` L326–391）**：
  - `El` 在 `tagName === 'CANVAS'` 時提供 `getContext('2d')`（可由 `ctl.ctx2d` 注入回傳 `null` 模擬失敗），記錄 `clearRect`、`drawImage` 呼叫與每次重繪時的 `width`/`height`。
  - `makeEnv` 新增 `ctl.bitmap`（預設維持 `undefined` 以相容既有 L745–756 測試，或於新測項注入假 `createImageBitmap`，回傳具 `{ width, height, closed: false, close() { this.closed = true; } }` 的假 `ImageBitmap`）與可調的 `devicePixelRatio`。
- **瀏覽器段新增測項（擴充於 L733 之後）**：
  1. **CSP 雙候選失敗 → Canvas 備援成功**：`decode` 對 `blob:` 與 `data:` 皆 reject、`createImageBitmap` 成功 → 原圖屬性一個不動、`#yakuru-image` closed shadow root 內出現 `<canvas class="ov">`（`pointer-events: none`）、按鈕變「原」、`diag('img-swap')` 為 `{ ok: true, kind: 'canvas', ... }`、`blob` URL 已全數 `revoke`；`partial: true` 時照常顯示部分結果提示幾秒後收起且 canvas 留著。
  2. **X 背景兄弟（`ent.sib`）不做備援**：`addX` 下 `blob:` 與 `data:` 皆失敗，即使 `createImageBitmap` 可用仍不呼叫、不建 `<canvas>`，照舊顯示 `imgBlocked`（「這個網站不允許顯示譯圖」）。
  3. **每格追蹤位置／大小／overflow 裁切與 `object-fit`/`object-position`**：游標移開後改動 `img.rect`、祖先 `overflow: hidden` 範圍或 `css.objectFit`/`css.objectPosition`，推進 `frame(env)` 驗證 `<canvas>` CSS `left/top/width/height` 與 `drawImage` 參數同步更新；平移且裁切未變時不重複 `drawImage`。
  4. **遮擋避讓**：
     - 透明 `<a>` 蓋在圖上 → canvas 維持顯示且無挖空。
     - 原圖 `pointer-events:none`、後面的容器有底色 → canvas 照常顯示、不挖空（祖先不算遮擋）。
     - 全蓋住的 modal（不透明／半透明背景）→ canvas 隱藏（加 `off`）；modal 關閉後下一格恢復顯示。
     - 局部遮擋（sticky header 蓋住上方或下拉選單蓋住右上角）→ canvas 顯示且對遮擋矩形呼叫 `clearRect` 挖空。
  5. **完整生命週期清理與 `bitmap.close()`**：逐一驗證以下情境皆移除 `<canvas>`、呼叫 `bitmap.close()` 且零殘留（rAF 停止、shadow root 僅剩 `<style>`）：
     - 點「原」按鈕還原（`restore`／`idle`）
     - 站內換頁（`loc.pathname` 變動與 `popstate`）
     - 圖被移除（`img.remove()`）
     - 網站換圖（改 `img.currentSrc`、改 `img.setAttribute('src', ...)`、改 `srcset`）
     - 進入全螢幕（`fullscreenchange`）
     - Prime Video 站內播放器開啟（若測試環境有接線，或透過 `setSitePlayerOpen` 行為驗證）
  6. **非同步競態與失敗情境**：
     - `createImageBitmap` 尚未 resolve 前換頁／換圖／移除／全螢幕 → resolve 時立刻 `bitmap.close()`、不掛 `<canvas>`、不記 `img-swap`。
     - `createImageBitmap` reject、`bitmap` 寬高為 0、`getContext('2d')` 回 `null`、或 `drawImage` 拋錯 → `bitmap.close()`（若有建立）、提示 `imgBlocked`、原圖不動、模組不崩潰（`img-error` 為空）。

### 2. 既有回歸測試必過項目

- `yakuru/test/userscript-static.test.js`（L484–541）：驗證 `diag` 欄位白名單、單一 closed shadow root、`setTimeout` 計數為 6、`setAttr` 白名單與其他模組排除規則皆無回歸。
- `yakuru/test/userscript-loader-thin.test.js`（L633–717）：驗證三段 `[shell-begin]`…`[shell-end]` SHA-256 與 `yakuru/test/fixtures/shell-hash.json` 的 `shell: 4` 完全一致。

### 3. 真機畫面驗收（依專案驗收規範）

- 使用者決定（A127 a）：換圖被擋時改用畫布疊上去。驗收以 Edge 截圖逐張看為準（專案 CLAUDE.md），自動測試只當輔助。
- 在 Edge 實際開啟 `gundam-gcg.com/jp/cards/`（選一個収録弾、點卡片開詳細頁，圖在同網域內嵌框裡；網站 meta CSP `img-src` 擋 `blob:`/`data:`），實測：
  - 滑鼠移上出「譯」→ 點擊翻譯 → 譯圖以 `<canvas>` 正確覆蓋原圖、捲動與 `object-fit` 對齊無偏移。
  - 捲動使圖片經過網站頂部固定導覽列、或開啟網站 modal／選單時，譯圖不浮在網站元素之上。
  - 點「原」、換頁、進入全螢幕皆乾淨還原。

## 不做什麼

- **不改外殼範圍**：不動 `SHELL_VERSION`（L5451）、`SHELL_NEEDED`（L33）、三段 `[shell-begin]`…`[shell-end]` 區間，以及 `yakuru/test/fixtures/shell-hash.json`。
- **不改伺服器與通訊協定**：不修改 `yakuru/image*.js`、`yakuru/server.js` 等任何伺服器檔案。
- **不改版本號**：不動 `@version`（L4）、`VERSION`（L27）與 `yakuru/package.json`。
- **不對 X 背景兄弟（`ent.sib`）做 canvas 備援**：雙候選失敗時維持原有 `imgBlocked` 提示。
- **不改動網站 DOM**：不在原 `<img>` 旁插入節點、不隱藏原 `<img>`、不修改網站元素樣式或建立第二個 shadow host。
- **不處理非矩形幾何變形重繪**：不對 CSS `transform: rotate/skew/3d`、`border-radius` 圓角或非矩形 `clip-path`/`mask` 做 WebGL／路徑重建。
- **不做非必要的重構**：不改寫 `startImage` 現有 `probe`、`applySwap`、號碼牌傳輸層或狀態框機制。

## 風險與未知

- **失敗情境匯總**：
  1. `createImageBitmap` 缺失（舊環境）或 reject（瀏覽器限制／損毀資料）→ 退回 `idle(ent, 'imgBlocked')`。
  2. `createImageBitmap` 在 `ent` 失效（換頁／換圖／全螢幕／移除）後才 resolve → 必須立即 `bitmap.close()` 防止 GPU／記憶體洩漏。
  3. `canvas.getContext('2d')` 回傳 `null` 或 `drawImage` 拋出例外（GPU context lost）→ 局部捕捉、釋放 `bitmap` 並提示 `imgBlocked`，不觸發模組級 `g()` 崩潰。
  4. 網站動態移除 `#yakuru-image` 宿主 → `place()` 嘗試 `ensureHost()`（上限 `SEL_HOST_READD_MAX`），超過上限則無法顯示疊層。
- **遮擋檢測的幾何盲區**：以 3×3（9 點）`elementsFromPoint` 取樣並對遮擋元素 bounding rect 執行 `clearRect`，可處理絕大多數 sticky header、modal、側欄、下拉選單與角落標籤；但若網站有極小浮動元件剛好落於取樣點縫隙之間，或使用無背景色的純文字覆蓋層，可能無法精確挖空（需於真機檢查實際網站樣式）。
- **複雜 CSS 樣式的視覺誤差（未驗證）**：若目標網站對 `<img>` 或祖先套用 `transform: rotate(...)`、非軸對齊變形、大圓角 `border-radius` 或 SVG `clip-path`，固定定位的軸對齊 `<canvas>` 會有邊緣超出或角度偏差。
- **`createImageBitmap` 逾時行為（未驗證）**：為遵守 `userscript-static.test.js` L522（圖片段 `setTimeout` 數量固定為 6），本計畫不額外為本機記憶體 `Blob` 的 `createImageBitmap` 增加逾時計時器；若特定瀏覽器版本在異常圖片上讓 `createImageBitmap` 永不 settle，該張圖會停留在 `loading` 直到換頁／移除／全螢幕。
- **圖片翻譯啟動前提對 `pointer-events: none` 的限制**：若原 `<img>` 本身設 `pointer-events: none`，原既有 `scan()` 就無法透過 `elementsFromPoint` 命中該圖；若網站是在翻譯完成後才把 `<img>` 設為 `pointer-events: none`，遮擋檢測須注意檢查 `cs.pointerEvents === 'none'` 以免把整張圖誤判為全遮擋而隱藏。
- **站內播放器開啟的單元測試覆蓋**：`yakuru/test/userscript-image.test.js` 既有註解（L1069）指出 `setSitePlayerOpen` 在假環境未直接從 `startBrowser` 外部呼叫，僅由 `userscript-static.test.js` L538 驗接線；實作時應確認 `setSitePlayerOpen(true)` → `clearAll('player')` → `drop` → `undoSwap` 路徑與其他清理共用同一邏輯。

## 審查後修訂（Codex plan-review 5 條，全部採納；與上文衝突時以本節為準）

1. **bitmap 一定收回**：解碼完成的處理不包在 `g()` 裡（模組已停用時 `g()` 直接返回、bitmap 會漏收）。改成一般的 `then(onOk, onFail)`：`onOk` 先把 bitmap 放在區域變數，模組已停用（`dead`）或不再有效就 `closeBitmap` 後返回；建立 canvas、取 context、`applyCanvas` 包在 `try` 裡，交給 `ent.ov` 之前任何例外都在 `catch` 裡 `closeBitmap` 再走失敗路徑（失敗路徑本身用 `g()` 包，維持出錯收尾的行為）。只有 `ent.ov` 指向它之後，收回才改由 `undoSwap` 負責。
2. **失敗回呼也先看有效性**：`onFail` 先檢查有效（同第 3 條），無效就只記一行（不帶網址）返回，不呼叫 `idle`、不建狀態框——和既有交件失敗的回呼一致。
3. **有效性另外檢查圖還在、來源沒換**：`live()`（世代號、還在 ents、沒換頁）之外，再要求 `ent.img.isConnected !== false`、`urlOf(ent.img) === ent.src`、`ent.phase === 'loading'`。解碼期間圖被移除或網站換圖、而下一格的 `check` 還沒跑到時，不掛 canvas、不記成功。
4. **遮擋判斷的順序**：每個取樣點往下看時，順序固定為：①跳過自己的宿主（`/^yakuru-/` 的 id）②跳過原圖的祖先（`el.contains(img)`，在原圖後面）③碰到原圖 → 這點沒擋 ④碰到遮擋元素 → 記下。祖先判斷一定在遮擋判斷之前。
5. **祖先的透明度**：canvas 不在原圖的祖先底下，所以每次定位時把原圖與它的祖先（到 `body` 為止）的 `opacity` 連乘，當成 canvas 的 `opacity`；乘積是 0 就藏。`visibility` 會繼承、原圖的計算值已反映祖先；祖先 `display:none` 時原圖框是 0、本來就藏。測試加「祖先淡出到 0 → canvas 藏、淡回來再出現」。

## 計畫審查紀錄
- Codex plan-review 1 次（5 條：解碼完成回呼包在 g() 裡會漏收 bitmap、失敗回呼沒看有效性、有效性沒涵蓋圖被移除／換圖、祖先判斷排在遮擋判斷之後、沒看祖先透明度），全部採納，寫在「審查後修訂」。
