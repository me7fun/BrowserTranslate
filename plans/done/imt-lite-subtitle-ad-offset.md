# imt-lite Prime Video 雙語字幕：片中廣告後暫定偏移修正計畫（imt-lite-subtitle-ad-offset.md）

> Antigravity CLI 規劃草案（codex-dispatch plan-architect）。conversation：8297f6eb-5726-4c1e-b084-7e7e3095535a；產出：2026-12-10T14:35:13.950Z；耗時 436s。
> 草案僅供 Claude 審閱修訂，並需經 Codex plan-review 後才作為實作依據。
> Claude 修訂（第二版，依使用者的真機紀錄）：片頭廣告 `ad on:true tMs:374` → `ad on:false tMs:80244`，中間沒有 `emptied`，之後 `render tMs:80464`——播放時間把片頭廣告算進去了，正確偏移約 +80 秒。所以：(1) `baseState` 是 `'none'` 時把基準當 0，沒有跳轉、長度合理就套暫定偏移（autoMs = durMs），診斷帶 `base:'none'`；`'untrusted'` 仍回 no-baseline。(2) 沒有基準而且跳轉／長度不合理／超出範圍時維持現行行為：不進 `untrusted`、不藏譯文。(3) 從 `'none'` 套上的暫定偏移被跳轉撤銷時還原成套用前的狀態（`alignState` 回 `'none'`），不藏譯文。(4) `untrusted`（藏譯文、露出原生字幕）只用在「原本有 confirmed／provisional 基準，但這次不可信」。正文裡寫「片頭廣告維持現行行為」的地方以這一段為準。另：0 偏移確認時要確認 `autoMs()` 在 `alignAuto` 是 null 時回 0。
> 需求：imt-lite 影片字幕（Prime Video 雙語字幕）：片中廣告結束後字幕先和聲音對不上一陣子，自動對齊確認後才正常。寫一份修正計畫（檔名 imt-lite-subtitle-ad-offset.md）。只動腳本 imt-lite/userscript/translate.user.js 的影片字幕段與對應測試，不動伺服器。 已讀碼確認的現況（行號是調查當時的，請自己重新定位並驗證）： -…

## 目標

修正 `imt-lite/userscript/translate.user.js` 在 Prime Video 播完片中廣告後的字幕錯位問題：

- **現況問題**：`updateAd()`（約 L7581–7593）在廣告結束時只設 `S.aligning = true` 與 `S.aligningUntil = rawT + ALIGN_PENDING_MS`，完全不調整 `alignAuto`，且 `overlayDecision()`（L2605–2617）不看對齊狀態，導致廣告結束到第 4 句新原生字幕確認之間（約 10–20 秒以上）持續用舊偏移顯示未來整段廣告長度的錯誤台詞；若超過 `ALIGN_PENDING_MS`（20000 ms）仍未確認，`updateNative()`（L7602–7614）清除 `S.aligning` 後還會拿未確認的偏移誤判原生字幕被關閉。
- **修正目標**：
  1. 廣告開始時記錄當下播放時間與偏移基準；廣告結束且期間未跳轉、未換影片來源、有已確認基準且廣告長度合理時，立刻以「舊偏移＋實際經過的廣告播放時間」設為暫定偏移，讓廣告結束後第一時間就對齊正片，並照舊等待 3 句連續樣本確認、微調或推翻。
  2. 條件不成立而且原本有確認過的偏移（廣告中／剛結束跳轉、廣告長度不合理、超出範圍）時，採**安全退回：在樣本重新確認前暫不顯示譯文、移除隱藏樣式讓原生字幕露出來**，並保留「字幕對齊中…」狀態標籤（符合「亂的字幕比沒有字幕糟」的體驗要求）。片頭廣告這類「廣告開始前沒有任何確認過的偏移」（`no-baseline`）不退回、不藏譯文，行為和現在完全相同。
  3. 偏移尚未由新樣本確認前，即使超過 `ALIGN_PENDING_MS`，也不恢復「原生字幕被關」判定。
  4. 在 `ad`／`align` 診斷事件中明確標示偏移來源（廣告長度暫定 vs 樣本確認／微調／驗證），並將腳本升版至 `0.15.42`（不動外殼區段 `[shell-begin]…[shell-end]` 與伺服器）。

## 涉及檔案

- `imt-lite/userscript/translate.user.js`（只動純邏輯段自動對齊／顯示判斷、Prime Video 瀏覽器段 `startPrimeVideo`、檔頭 `@version` 與 `VERSION`；不動三個 `// [shell-begin]`…`// [shell-end]` 外殼區段與 `SHELL_NEEDED`）
- `imt-lite/test/userscript-subsync.test.js`（補暫定偏移計算純函式與 `overlayDecision` `alignHold` 單元測試）
- `imt-lite/test/userscript-browser.test.js`（更新 L1143／L1177、L1190 廣告測試期望，新增各邊界情境測試，並將載入器測試樣本版本號從 `0.15.42`–`0.15.44` 順移至 `0.15.43`–`0.15.45`）
- `imt-lite/test/userscript-static.test.js`（更新 L87、L235–236 的版本號斷言與上一版殘留檢查）
- `imt-lite/test/userscript-plamo.test.js`（更新 L67 `us.VERSION` 斷言）
- `imt-lite/test/userscript-live.test.js`（更新 L2037 `us.VERSION` 斷言）
- `imt-lite/test/userscript-webpage-browser.test.js`（更新 L6462 `SNIPPET_VERSION` 與載入器瘦身測試中的 `0.15.42`–`0.15.44` 樣本版本號）
- 其他 `imt-lite/test/*.test.js` 是否殘留 `0.15.41`／`0.15.42` 樣本版本號（未驗證，實作前須先全文搜尋確認）

## 步驟

### 1. 純邏輯段：新增廣告暫定偏移計算與 `overlayDecision` 暫停顯示開關

在 `imt-lite/userscript/translate.user.js` 純邏輯段（L1669–1676 附近）新增常數與純函式，並匯出至 `pure`（L5083–5125）：

- 新增 `const AD_PROVISIONAL_MAX_MS = 10 * 60 * 1000;`（10 分鐘上限，涵蓋 Prime Video 多段連播廣告同時擋掉異常時間跳躍）。
- 新增純函式 `adProvisionalOffset(o)`，計算廣告結束時能否採用暫定偏移：
  ```js
  function adProvisionalOffset(o) {
    const p = isObj(o) ? o : {};
    const durMs = Number.isFinite(Number(p.startMs)) && Number.isFinite(Number(p.endMs)) ? Math.round(Number(p.endMs) - Number(p.startMs)) : null;
    // 先看有沒有基準：沒有確認過的偏移（例如片頭廣告）一律回 no-baseline，即使期間有跳轉——這種情況維持現行行為、不進 untrusted
    if (p.baseState !== 'confirmed' && p.baseState !== 'provisional') return { ok: false, durMs, reason: 'no-baseline' };
    if (!Number.isFinite(Number(p.baseAuto))) return { ok: false, durMs, reason: 'no-baseline' };
    if (p.seeked) return { ok: false, durMs, reason: 'seeked' };
    if (durMs === null || durMs <= 0 || durMs > AD_PROVISIONAL_MAX_MS) return { ok: false, durMs, reason: 'bad-duration' };
    const next = Math.round(Number(p.baseAuto) + durMs);
    return Math.abs(next) <= ALIGN_MAX_ABS_MS ? { ok: true, autoMs: next, durMs, reason: 'applied' } : { ok: false, durMs, reason: 'out-of-range' };
  }
  ```
  - 允許 `baseState === 'provisional'` 串接是為了容忍同一段廣告串（Ad 1 of 2 → Ad 2 of 2）之間 `SEL_AD_TIMER` 短暫卸載再掛回的情況；若前一段廣告已經退回 `untrusted` 或無基準 `none`，則絕不串接。
- 在 `overlayDecision(o)`（L2605–2617）的 `if (p.ad)` 之後加一行：
  ```js
  if (p.alignHold) return { show: false, reason: 'align-unconfirmed' };
  ```
  - **安全做法二選一與理由**：選擇「重新確認前先不顯示譯文、讓原生字幕露出來」，不沿用舊偏移。原因是：(a) 條件不成立時舊偏移已知大概率錯位 60–300 秒，顯示錯的台詞比沒譯文更干擾觀看；(b) `applyOverlay()` 設 `show: false` 會移除 `HIDE_STYLE_ID`，Prime Video 原生字幕立即露出且與聲音同步；(c) `observeAlign()` 照常讀取 `SEL_NATIVE_TEXT`，3 句確認後即自動切回雙語字幕；(d) 狀態標籤 `.status` 在 `host` 的 shadow root 中獨立於 `.stack`，期間仍顯示「字幕對齊中…」。

### 2. 瀏覽器段（`startPrimeVideo`）：追蹤偏移信任狀態與廣告區間

在 `imt-lite/userscript/translate.user.js` 的 `startPrimeVideo` 狀態區（L6384–6386，跟著影片來源 `mediaSeq`、不進 `S`）新增：

- `alignState = 'none'`：`'none' | 'confirmed' | 'provisional' | 'untrusted'`，透過小函式 `alignStateNow()` 判斷 `alignAutoSeq === mediaSeq ? alignState : 'none'`。
  - **關鍵細節（0 偏移確認）**：無片頭廣告的正片在播放 3 句後，`alignStep()` 會回傳 `{ autoMs: null, changed: false, confirmed: true }`，現行 `observeAlign()`（L7569）因 `!r.changed` 直接 return，導致 `alignAuto` 仍為 `null`、`alignAutoSeq` 仍為 `-1`。修正時只要 `r.confirmed === true` 就必寫 `alignAutoSeq = mediaSeq; alignState = 'confirmed';`；**而且 `r.changed` 為假、`alignAutoSeq` 原本不等於 `mediaSeq`（這支影片還沒寫過偏移）時，要同時把 `alignAuto` 設成 `0`**——換影片來源時 `mediaSeq++` 並不清 `alignAuto`，上一支影片的非零偏移還留在變數裡，只寫 `alignAutoSeq` 會讓那個舊值在新影片上生效。`autoMs()` 也要確認在 `alignAuto` 為 null 時回 `0`，這樣第一段片中廣告開始時才能認出「0 偏移已經樣本確認」並正確算出 `0 + durMs`。
- `alignProvisionalBase = null`：進入 `provisional` 前最後一次 `confirmed` 的偏移值（供廣告後立刻跳轉時還原）。
- `adTrack = null`：廣告進行中的快照 `{ startMs, seq, seeked, baseAuto, baseState }`。

### 3. 更新廣告、跳轉、換來源、換軌與對齊確認流程

1. **`updateAd()`（L7581–7593）**：
   - `adOn: false -> true`：讀 `rawT = rawTimeMs()`、`st = alignStateNow()`、`baseAuto = (st === 'confirmed' || st === 'provisional') ? autoMs() : null`，建立 `adTrack = { startMs: rawT, seq: mediaSeq, seeked: !!(video && video.seeking), baseAuto, baseState: st }`；記 `diag('ad', { gen: S.gen, on: true, tMs: Math.round(rawT), baseAuto, baseState: st })`；照舊 `resetAlignSamples(); S.nativeMiss = null;`。
   - `adOn: true -> false`：取出 `track = adTrack; adTrack = null;` 並清樣本／缺失累計：
     - 若 `!playerOpen`：記 `diag('ad', { gen: S.gen, on: false, tMs: Math.round(rawT), provisional: false, reason: 'player-closed' })` 後直接返回（不誤設 `untrusted`）。
     - 若 `!track || track.seq !== mediaSeq`：廣告屬於上一支影片來源，記 `diag('ad', { ..., provisional: false, reason: 'media-changed' })` 後直接返回（不影響新影片）。
     - 呼叫 `adProvisionalOffset({ startMs: track.startMs, endMs: rawT, baseAuto: track.baseAuto, baseState: track.baseState, seeked: track.seeked || !!(video && video.seeking) })`；設定 `S.nativeAnchorMs = rawT`、`S.aligning = S.cues.length > 0 && !S.skipped`、`S.aligningUntil = rawT + ALIGN_PENDING_MS`。
     - `res.ok === true`：記錄 `before = currentChunk()` 與 `from = alignAutoSeq === mediaSeq ? alignAuto : null`；若原本 `track.baseState === 'confirmed'` 則記 `alignProvisionalBase = track.baseAuto`；寫入 `alignAuto = res.autoMs; alignAutoSeq = mediaSeq; alignState = 'provisional';`；發診斷並呼叫 `recheckChunk(before)`。
     - `res.ok === false` 且 `res.reason === 'no-baseline'`：不改 `alignAuto`／`alignAutoSeq`／`alignState`（維持現行行為：照目前偏移顯示譯文，等樣本確認），只發 `diag('ad', { ..., provisional: false, reason: 'no-baseline' })`。
     - `res.ok === false` 的其他原因（`seeked`／`bad-duration`／`out-of-range`）：寫入 `alignAutoSeq = mediaSeq; alignState = 'untrusted';`，發診斷（`overlayDecision` 將因 `alignHold: true` 暫隱譯文、露出原生字幕）。
2. **`onSeeking()`（L7343）與 `onSeeked()`（L7349）**：
   - 若 `adOn && adTrack`：`adTrack.seeked = true`。
   - 若 `!adOn && alignStateNow() === 'provisional'`（處理「點進度條越過廣告標記，廣告結束後下一個事件才發 `seeking`」的時序）：還原 `alignAuto = alignProvisionalBase`，設 `alignState = 'untrusted'`、`S.aligning = S.cues.length > 0 && !S.skipped`，記 `diag('align', { gen: S.gen, autoMs: autoMs(), from, why: 'provisional-invalidated', source: 'seek', tMs: Math.round(rawTimeMs()) })`。
   - 正常正片播完確認後的跳轉（`alignStateNow() === 'confirmed'`）不觸發 `untrusted`，維持既有行為。
3. **`onEmptied()`（L7322）與 `attachVideo()` 換元素（L7311）**：
   - `mediaSeq++` 時同步清 `adTrack = null; alignProvisionalBase = null;`（`alignStateNow()` 自動回到 `'none'`）。
4. **`beginSession()`（L6595）**：
   - 同一 `mediaSeq` 換字幕軌或片頭廣告結束後才抓到 `.ttml2` 時，若 `!S.skipped && S.cues.length > 0 && (alignStateNow() === 'provisional' || alignStateNow() === 'untrusted')`，補設 `S.aligning = true; S.aligningUntil = rawTimeMs() + ALIGN_PENDING_MS;`。
5. **片頭廣告行為說明（需求 4）**：
   - 狀況 A（片頭廣告與正片分開來源，結束時觸發 `emptied`／換 `<video>`）：`mediaSeq++`，新影片 `alignState` 為 `'none'`、不設 `alignHold`，行為與現在完全相同。
   - 狀況 B（片頭廣告不觸發 `emptied`，播完直接進正片）：廣告開始前 `baseState === 'none'`，分不出 `currentTime` 有沒有把片頭廣告算進時間軸，所以不做暫定偏移，也不進 `untrusted`：`alignState` 維持 `'none'`、照目前偏移（通常是 0）顯示譯文、照舊進「對齊中」等樣本確認——和現在的行為完全相同（不比現在差）。真機紀錄顯示片頭廣告後確實會錯位時再另案處理。
6. **`observeAlign()`（L7545–7578）與診斷事件（需求 5）**：
   - 收到 `r = alignStep(...)` 後記錄 `prevState = alignStateNow()`、`wasAligning = S.aligning`。
   - `r.confirmed` 為真時：`alignAutoSeq = mediaSeq; alignState = 'confirmed'; alignProvisionalBase = null;`；若 `S.aligning` 則清 `S.aligning = false; S.nativeMiss = null; S.nativeAnchorMs = rawT;`。
   - `r.changed` 為真時（`why: 'confirm'` 推翻或首次確認大變化，或 `why: 'refine'` 向下微調）：更新 `alignAuto`、清缺失基準、呼叫 `recheckChunk(before)`，發 `diag('align', { gen: S.gen, autoMs: r.autoMs, from: prevAuto, why: r.why, source: 'sample', samples: r.samples.length, tMs: Math.round(rawT) })`。
   - `r.changed` 為假但 `r.confirmed && (wasAligning || prevState === 'provisional' || prevState === 'untrusted')`（樣本驗證通過、與暫定偏移或原 0 偏移一致）：發 `diag('align', { gen: S.gen, autoMs: autoMs(), from: prevAuto, why: 'verify', source: 'sample', samples: r.samples.length, tMs: Math.round(rawT) })`。一般無廣告正片首次確認 0 偏移時不額外發事件，避免噪音與破壞既有斷言。
   - 暫定偏移建立時發 `diag('align', { gen: S.gen, autoMs: res.autoMs, from, why: 'ad-provisional', source: 'ad', durMs: res.durMs, tMs: Math.round(rawT) })`；所有診斷不印字幕文字、通行碼或網址。
7. **`updateNative()` 與 `ALIGN_PENDING_MS` 到期處理（需求 3）**：
   - L7602–7614 改為：
     ```js
     const st = alignStateNow();
     if (S.aligning && st !== 'untrusted' && rawT > S.aligningUntil) {
       S.aligning = false;
       S.nativeAnchorMs = rawT;
     }
     if (adOn || S.aligning || st === 'provisional' || st === 'untrusted') {
       S.nativeMiss = null;
       if (present && S.native !== 'on') { /* 照舊恢復 on */ }
       return;
     }
     ```
   - 效果：`provisional` 超過 20 秒無對白時，左上角「字幕對齊中…」可收起以免長靜默期間一直掛著，但「原生字幕被關」判定仍保持暫停直到樣本確認（`st === 'confirmed'`）；`untrusted` 期間因譯文仍藏著，標籤與缺失暫停都維持到樣本確認為止。無廣告影片（`st === 'none'`）與已確認影片（`st === 'confirmed'`）照舊運作。
8. **`applyOverlay()`（L7674–7689）**：
   - 傳入 `alignHold: alignStateNow() === 'untrusted'` 給 `overlayDecision()`。

### 4. 補齊單元與瀏覽器流程測試（需求 6）

1. **`imt-lite/test/userscript-subsync.test.js`**：
   - 新增 `adProvisionalOffset` 測試（含「沒有基準且 seeked 為真 → reason 是 no-baseline」）：確認 `confirmed`／`provisional` 基準加上合理長度回 `ok: true`；`no-baseline`（`none`／`untrusted`／`null`）、`seeked`、`bad-duration`（`0`、負數、`NaN`、`> AD_PROVISIONAL_MAX_MS`）、`out-of-range`（超過 `ALIGN_MAX_ABS_MS`）均回 `ok: false` 與正確 `reason`。
   - 擴充 `overlayDecision` 測試：`alignHold: true` 回 `{ show: false, reason: 'align-unconfirmed' }`（且 `ad: true` 優先於 `alignHold`），未傳或 `false` 照舊回 `active`。
2. **`imt-lite/test/userscript-browser.test.js`**：
   - **修改 L1143／L1177（片中廣告）**：驗證 60 秒廣告結束（`t = 188 → 248`）當下立刻發出 `ad`（`provisional: true, durMs: 60000`）與 `align`（`why: 'ad-provisional', source: 'ad', autoMs: 225300`），`hideStyleOf(env)` 立即顯示且 `render` 已對到正確正片台詞（不再是晚 60 秒的未來台詞），標籤為 `Syncing subtitles…`；接著 4 句原生字幕（首句跳過＋3 句確認）後發出 `align`（`why: 'verify', source: 'sample', autoMs: 225300`），標籤收起、無 `native-captions: off`。
   - **補強 L1190（越過廣告標記的跳轉）**：補斷言廣告結束伴隨跳轉（同步 `seeking` 與廣告結束後下一拍才 `seeking` 兩種順序）皆退回 `untrusted`（`hideStyleOf(env) === null`、原生字幕露出、標籤 `Syncing subtitles…`、不判字幕關閉），直到 4 句後 `why: 'confirm', source: 'sample'` 確認 `200300` 才恢復顯示譯文。
   - **新增案例**：
     - 0 偏移確認後遇到第一段片中廣告：`autoMs` 從 `null`（0）直接補成 `+durMs`。
     - 換影片來源：前一支影片確認過非零偏移 → `emptied` 換片 → 新影片 3 句確認 0 偏移（`changed:false`）後 `autoMs()` 必須是 0（不可回到前一支的偏移），之後遇到片中廣告補成 `0 + durMs`。
     - 片頭廣告期間跳轉（沒有基準＋`seeking`）：`ad` 診斷 `reason:'no-baseline'`，不藏譯文，行為同修改前。
     - 廣告中跳轉（`adOn` 期間觸發 `seeking`／`seeked`）：廣告結束不套用暫定偏移、進 `untrusted`（不顯示譯文）直到樣本確認。
     - 片頭廣告（未確認過偏移）：不觸發 `emptied` 時 `ad` 診斷為 `provisional: false, reason: 'no-baseline'`，不藏譯文（`hideStyleOf(env)` 照舊有值）、照目前偏移顯示、標籤「字幕對齊中…」，樣本確認 0 或 +廣告長後照舊更新；若片頭廣告結束伴隨 `emptied` 則直接正常顯示。和修改前的行為逐項相同。
     - 廣告長度不合理（`durMs <= 0` 與 `durMs > AD_PROVISIONAL_MAX_MS`）：回 `reason: 'bad-duration'`、退回 `untrusted`。
     - 暫定偏移後樣本微調（`refine`，如暫定偏大 0.5 秒）與樣本推翻（`confirm`，如實際廣告長度比倒數多／少 5 秒）：皆以 `source: 'sample'` 修正 `alignAuto` 並收起標籤。
     - `ALIGN_PENDING_MS` 到期而樣本尚未確認（`provisional` 與 `untrusted` 兩情況）：推進超過 20 秒無原生字幕也不誤判 `native-captions: 'off'`；之後補 4 句仍正常確認。

### 5. 升版 `0.15.41` → `0.15.42`（需求 7）

逐一更新下列位置，並確保 `translate.user.js` 維持 LF 換行、註解中不寫入 `0.15.41` 或 `0.15.42`（避免踩到 `userscript-static.test.js` L235–236 的全文計數守衛）：

1. `imt-lite/userscript/translate.user.js`：L4 `@version      0.15.42`、L27 `const VERSION = '0.15.42';`（不動 `SHELL_NEEDED = 1` 與 `[shell-begin]…[shell-end]`）。
2. `imt-lite/test/userscript-static.test.js`：L87 `['0.15.42']`、L235 `/0\.15\.42\b/g`（數量 2）、L236 `/0\.15\.41\b/g`（數量 0）。
3. `imt-lite/test/userscript-plamo.test.js`：L67 `assert.equal(us.VERSION, '0.15.42')`。
4. `imt-lite/test/userscript-live.test.js`：L2037 `assert.equal(us.VERSION, '0.15.42')`（L2085 測試標題中的 `0.15.41` 屬歷史功能標記，不動）。
5. `imt-lite/test/userscript-browser.test.js`：載入器測試（L2714–3311）所有比內建版新的樣本版本號順移一號（`0.15.42`→`0.15.43`、`0.15.43`→`0.15.44`、`0.15.44`→`0.15.45`，共約 47 處：L2714、2749、2752–2753、2779、2787、2796–2797、2813、2832、2846–2847、2859–2860、2863、2887、2901、2907、2933、2947–2948、2966、2974、2976、2978、2982–2983、2996–2997、3011、3013–3017、3026–3027、3051、3053、3079、3100、3103、3110、3122、3124–3125、3150–3151、3181、3183、3190、3197、3204、3239、3264、3276、3308、3311）。
6. `imt-lite/test/userscript-webpage-browser.test.js`：L6462 `SNIPPET_VERSION = '0.15.43'`，及載入器瘦身測試（L8683、8801、8805–8806、8808–8809、8814、8818、8822、8826、8828、8830、8834、8836、8841–8842、8846、8860、8864–8865、8868、8874–8875、8940、8943、8962、8967–8968、8983、8995、9020、9023–9024、9047、9075、9080）的 `0.15.42`–`0.15.44` 順移至 `0.15.43`–`0.15.45`（本檔 L800–6440 未逐行檢視，實作前須全文搜尋確認無其他樣本版本號（未驗證））。
7. `imt-lite/test/userscript-loader-thin.test.js`：L410–462 使用獨立寫死的 `builtinVersion: '0.15.40'`，不依賴 `us.VERSION`，無需改動；外殼雜湊測試（L566–603）直接驗證外殼未動。

## 測試方式

### 自動化測試（在 `imt-lite/` 目錄執行）

1. 先跑針對性測試快速驗證修改：
   - `node --test test/userscript-subsync.test.js`
   - `node --test test/userscript-browser.test.js`
   - `node --test test/userscript-static.test.js`
   - `node --test test/userscript-loader-thin.test.js`
   - `node --test test/userscript-plamo.test.js`
   - `node --test test/userscript-live.test.js`
   - `node --test test/userscript-webpage-browser.test.js`
2. 最後跑整套回歸測試確認全部通過且無其他測試壞掉：
   - `npm test`
3. 確認 `git diff` 沒有動到伺服器檔案與外殼區段、沒有 CRLF、沒有印出通行碼／金鑰；提交時 commit 訊息不加署名行。

### 真機驗收（使用者於瀏覽器開啟 Prime Video 並開 DevTools Console 篩選 `[imt-lite:diag]`）

1. **準備**：更新／重載腳本，確認 Console 出現 `script-start` 且 `version` 為 `"0.15.42"`；挑一部有片中廣告的影片（例如先前測試過的《極限返航》或任一含片中廣告的片），開啟播放器原生字幕。
2. **情境 A：正常觀看經過片中廣告**：
   - 進廣告前先正常播至少 4 句正片台詞（讓腳本完成基準確認）。
   - 畫面觀察：廣告中譯文隱藏、左上角顯示「廣告中」；廣告一結束，**第一句正片台詞起**雙語字幕就應與聲音大體同步（不再提前出現 1 分鐘後的台詞），左上角短暫顯示「字幕對齊中…」，約 4 句台詞後標籤自動收起。
   - Console 預期順序：
     1. `ad`：`{"on":true,"baseState":"confirmed",...}`
     2. `ad`：`{"on":false,"durMs":<約廣告毫秒>,"provisional":true,"reason":"applied",...}`
     3. `align`：`{"why":"ad-provisional","source":"ad","durMs":<同上>,"autoMs":<舊偏移+廣告長>,...}`
     4. 約 4 句台詞後 `align`：`{"source":"sample","why":"verify"|"refine"|"confirm",...}`，隨後 `status` 變成 `{"key":null}`，且期間不可出現 `native-captions` `state:"off"`。
3. **情境 B：點進度條越過廣告標記**：
   - 播完廣告跳到目標位置後，畫面觀察：雙語譯文先暫停顯示、**露出同步的 Prime Video 原生字幕**，左上角顯示「字幕對齊中…」，約 4 句後切回雙語字幕並收起標籤。
   - Console 預期：`ad`（`on:false` 時 `provisional:false, reason:"seeked"`）或先出現 `ad-provisional` 再緊接 `align`（`why:"provisional-invalidated", source:"seek"`），最後由 `align`（`source:"sample"`）確認新偏移。
4. **情境 C（若該片有片頭廣告）**：
   - 畫面觀察：和修改前一樣（片頭廣告後照常顯示雙語字幕）。Console 的 `ad` 事件會帶 `provisional:false, reason:"no-baseline"`，請把這段紀錄留下來，用來判斷片頭廣告有沒有算進時間軸。

## 不做什麼

- 不改動本機伺服器任何程式碼（`server.js`、`subtitles.js`、`config.js`、`settings.html` 等）。
- 不改動腳本外殼區段（三段 `// [shell-begin]`…`// [shell-end]`）、`SHELL_VERSION`、`SHELL_NEEDED` 或 `test/fixtures/shell-hash.json`。
- 不改動自動對齊演算法核心（`ALIGN_CONFIRM_N` 3 句門檻、`ALIGN_AGREE_MS`、`ALIGN_BIG_MS`、`alignConfirm`、`alignStep`）或改以調短時間常數的方式硬湊。
- 不新增使用者設定項或新 UI 文案鍵（沿用現有 `adPlaying`／`aligning` 三語文案）。
- 不觸碰 Prime Video 影片字幕以外的腳本模組（網頁翻譯、反白、輸入框、寫作、圖片、直播字幕）。

## 風險與未知

- **Prime Video 時間軸行為（未驗證）**：本修法前提是片中廣告期間 `video.currentTime` 與正片接在同一條時間軸上（`plans/imt-lite-subtitle-sync.md` 調查證據強，但部分片源或播放器改版是否可能有獨立時間軸尚未全面確認）。若遇到獨立時間軸且 `currentTime` 歸零或不動，`durMs <= 0` 會直接走安全退回；若 `currentTime` 照走但播完後無 `seeking` 事件突然回跳，暫定偏移最多錯位到第 4 句原生字幕時由樣本 `confirm` 推翻。
- **廣告倒數元素（`SEL_AD_TIMER`）出現／消失的時機誤差（未驗證）**：若倒數元素比實際廣告畫面晚出現或晚消失 0.5–2 秒，暫定偏移會帶有等量誤差：誤差 > 1 秒會由 3 句樣本 `confirm` 修正、偏高 ≥ 0.25 秒會由 `refine` 下修；但若暫定偏移比實際值**偏低 0.3–0.9 秒**，因 `alignStep()` 僅向下微調，這段小誤差會保留到下一次大變化或使用者手動 `Alt+,/.` 微調（與原本原生字幕晚出現的特性一致）。
- **多則廣告連播之間 `SEL_AD_TIMER` 是否閃爍（未驗證）**：若「廣告 1/2 → 2/2」之間倒數元素卸載 1 幀，`baseState === 'provisional'` 串接可累加兩段長度，但若兩則之間出現短暫正片時間跳動則誤差會累積，仍須靠廣告結束後的 3 句樣本修正。
- **`untrusted` 期間使用者真的關閉原生字幕**：因偏移未確認期間不恢復 `native-off` 判定，若使用者剛好在退回狀態下關閉播放器字幕，畫面會維持無譯文與「字幕對齊中…」標籤而不會改顯示「請打開播放器的字幕」；打開原生字幕後 4 句即恢復正常。
- **廣告結束與 `seeking` 事件跨幀順序（未驗證）**：真機點擊進度條越過廣告標記時，已同時處理「同幀先 `seeking` 再 `updateAd`」與「先 `updateAd` 套暫定再下幀 `seeking` 撤銷」兩條路徑；但若播放器在 `ad.remove()` 後超過數秒才發跳轉、或跳轉不發 `seeking` 事件，仍須仰賴 3 句樣本推翻。
- **測試檔版本號殘留範圍（未驗證）**：除上述已逐行驗證的 6 個檔案外，其餘 `imt-lite/test/*.test.js` 與 `userscript-webpage-browser.test.js` L800–6440 尚未逐行讀取，實作前須執行全文搜尋並以 `npm test` 完整驗證。

## 計畫審查紀錄
- Codex plan-review：needs-attention，2 條，都已改進計畫——(1) 0 偏移確認時若只寫 `alignAutoSeq`，上一支影片留下的非零 `alignAuto` 會在新影片生效 → 這種情況同時把 `alignAuto` 設成 0，並補測試「非零偏移的影片換成 0 偏移的影片，確認後 `autoMs()` 是 0」。(2) `adProvisionalOffset` 先判跳轉再判基準，會讓片頭廣告中的跳轉進 `untrusted` → 改成先判基準，並補測試「沒有基準＋跳轉 → no-baseline、不藏譯文」。
