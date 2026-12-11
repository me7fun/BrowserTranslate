# Prime 片中廣告後：以廣告開始位置為錨，第一個樣本先暫定（腳本 0.15.55）

> Antigravity 草案逾時失敗，本計畫由 Claude 撰寫：細節來自唯讀調查代理（讀 0.15.53 程式），Claude 審閱後定稿。使用者決定：A125 選 a（2026-12-11），「用廣告開始時正片演到哪當參考，廣告後的字幕對得上就先出譯文，後面再確認」。與 A126（`plans/yakuru-frame-features.md`）一起出 0.15.55。

## 機制筆記
- 系統與職責：Prime Video 字幕對齊（`alignAuto`＝影片時間 − 字幕時間）。片中廣告結束時，若基準可信就用廣告長度暫定偏移；不可信（廣告中有跳轉）就藏譯文、靠原生字幕樣本重新確認。
- 症狀所在：真機紀錄 `ad off reason:seeked provisional:false` → 「對齊中」19.5 秒 → 第 4 句原生字幕才 `align confirm`，頭幾句只有日文。
- 現況為何如此：廣告中任何 seeking 都設 `adTrack.seeked`（`plans/imt-lite-subtitle-ad-offset.md` 的設計：使用者拖過廣告標記時廣告長度不能用）；Prime 會自發跳轉（這次 7.9 秒），程式分不出是誰跳的，所以落到最保守的「跳第一句＋連續 3 句」。
- 改什麼、牽動誰：`updateAd` 結束時（seeked）建一個偏移窗口；`observeAlign` 在 untrusted＋有窗口時，第一個有效樣本落在窗口內且一致就先暫定顯示；後續樣本證實或推翻。牽動 `alignStep`、`noteSeekForAlign`、`onEmptied`、`attachVideo`、`overlayDecision` 的 `alignHold`、`ALIGN_PENDING_MS` 到期後的「原生字幕被關」判斷。
- 怎麼驗整個系統：subsync／browser 既有對齊與廣告測試（改 2 支、其餘不變當回歸）＋新增測試（見下）＋完整 `npm test`；真機要請使用者在有片中廣告的片貼 `[yakuru:diag]` 的 `ad`／`seek`／`align` 行。

## 目標
片中廣告期間如果有跳轉（`reason:'seeked'`），現在要等到第 4 句原生字幕才恢復譯文。改成第一個「有效樣本」（廣告後第 2 句）若落在錨定窗口內、且窗口內的候選彼此一致，就先暫定並顯示譯文；之後照舊用 3 句樣本證實，或推翻後藏回去。

## 涉及函式（0.15.53 行號）
`adProvisionalOffset` 1891、`alignStep` 1858、`alignConfirm` 1828、狀態變數 7455–7463、`attachVideo` 換元素 8478–8484、`onEmptied` 8491、`onSeeking`／`onSeeked` 8514–8532、`observeAlign` 8724、`updateAd` 8776、`noteSeekForAlign` 8829、`updateNative` 8850、`overlayDecision` 的 `alignHold` 2961、8959。

## 步驟
**① 錨與窗口**
- `adTrack`（8786）多記 `anchorMs = startMs − baseAuto`（只供診斷；基準 untrusted 時 `baseAuto` 為 null 就不記）。
- 新增純函式 `adAnchorWindow(baseAuto, durMs)`（1912 行之後）：`baseAuto` 不是有限數、`durMs ≤ 0` 或 `durMs > AD_PROVISIONAL_MAX_MS` 回 null；否則回 `{ base, lo: base − ALIGN_AGREE_MS, hi: base + durMs + ALIGN_AGREE_MS }`。
- 依據：廣告前後播放時間差 `durMs`＝廣告片段長度＋這段期間的任何跳轉（7.9 秒就包在裡面）。只要 Prime 沒有退回廣告開始點之前，正確偏移一定落在 `[舊偏移, 舊偏移＋durMs]`；兩端各放寬 `ALIGN_AGREE_MS`（現有的樣本一致容差）。上限沿用 `AD_PROVISIONAL_MAX_MS`（片中廣告最長多久）。不新增時間常數，7.9 秒不寫進程式。
- `updateAd` 結束分支在 `res.reason === 'seeked'` 時設 `alignAnchor = adAnchorWindow(track.baseAuto, res.durMs)`；其他原因設 null。

**② 第一句照舊跳過**
- 程式分不出 Prime 自發跳轉和使用者拖進度條（兩者都是廣告結束前後的 seeking；測試 1273 就是使用者拖的情境，事件形態和真機一樣；要分辨只能掛 Prime 進度條 DOM，很脆弱）。
- 第一句不跳也有問題：正片常從某句中間接回，原生字幕節點在那句開始後才出現，偏移最多偏一句長，會超過 1.2 秒。
- 所以 `resetAlignSamples` 不改，所有重置照舊跳第一句，只靠窗口＋一致性判斷。效益：第 4 句 → 第 2 句。

**③ 暫定**
- 新增純函式 `adAnchorPick(cands, win)`：只留 `lo ≤ off ≤ hi` 的候選；沒有剩下、或剩下的彼此差 `> ALIGN_AGREE_MS`（窗口內重複台詞分不出）回 null；否則回最小值（和 `alignConfirm` 取下緣一致）。
- `observeAlign` 在 8740 行之後：`alignStateNow() === 'untrusted' && alignAnchor` 且 `adAnchorPick` 不是 null →
  `alignAuto = off`、`alignState = 'provisional'`、`alignProvisionalBase = alignAnchor.base`、`alignProvisionalFrom = 'confirmed'`、`alignAnchorProv = true`、`S.alignSamples = [{ cands }]`；`diag('align', { why: 'ad-anchor', source: 'sample', autoMs, from, tMs })`；`recheckChunk(before)`；return。
- untrusted 解除 → `alignHold` 為 false → 顯示譯文。

**④ 推翻與證實**
- `alignAnchorProv` 狀態下，新樣本沒有任何候選和目前偏移差 ≤ `ALIGN_AGREE_MS`（同 `alignStep` 1871–1872 的挑法）→ `alignAuto = alignAnchor.base`、`alignState = 'untrusted'`（藏回）、`alignAnchor = null`（不再暫定，避免來回切換）；樣本保留給現行 3 句確認；`diag('align', { why: 'anchor-rejected', source: 'sample' })`。
- `alignStep` 回 confirmed → 清 `alignAnchor`、`alignAnchorProv`。暫定那筆樣本也算數，再 2 句就發 `why: 'verify'`。
- 暫定期間使用者跳轉 → 走現有 8834–8845（還原舊偏移、回 untrusted）＋清錨。
- 錨也在這些地方清掉：`onEmptied`、`attachVideo` 換元素、下一次廣告開始、廣告結束後的新 `seeking`（`seeked` 不清：可能只是廣告期間那次跳轉的收尾；`noteSeekForAlign` 多收事件型別參數）。

**⑤ 跳轉診斷**：`onSeeking`／`onSeeked` 加 `diag('seek', { gen, type, tMs, prevMs, ad: adOn, state })`，只有數字與布林；`prevMs` 是 `updateNative` 上一次的播放時間（新增變數）。

**⑥ 計時與原生字幕判斷**：暫定後是 provisional，「對齊中」照舊在廣告結束後 `ALIGN_PENDING_MS` 到期、不延長；到期後恢復「原生字幕被關」判斷（偏移來自真實樣本）。推翻回 untrusted 時照舊不到期、不判。

## 測試
**改既有**（`yakuru/test/userscript-browser.test.js`）
- 1273–1313 same-tick 那支：`durMs` 114 秒、窗口 [164.1, 280.5] 秒、200.3 秒在窗口內 → 1304 改成台詞24 之後 `why:'ad-anchor'`、`autoMs` 200300、`hideStyleOf` 為真；1307 改成 `verify`。next-tick 那支（撤銷路徑）不變。
- 1493–1520：台詞11 之後 `ad-anchor` 225600、顯示譯文；1515 改 `verify`；改測試標題。

**不變、當回歸**：1133、1185、1419、1443、1522–1544、1592。

**新增**
- `yakuru/test/userscript-subsync.test.js`（約 260 行後）：`adAnchorWindow`、`adAnchorPick` 的邊界、空集合、窗口內重複台詞不一致。
- 瀏覽器：①廣告中 Prime 自發往前跳 7.9 秒（偏移 113.1 秒、`durMs` 121 秒）→ 第 2 句就顯示、第 4 句 `verify`、中間不判字幕被關。②用 `SYNC_TTML.replace` 造重複台詞：只對得上窗口外那處的不採用、維持藏著；窗口內兩處都對得上也不採用。③使用者廣告中拖遠（`durMs` 超過 `AD_PROVISIONAL_MAX_MS`）→ 不暫定、現行流程第 4 句確認。④暫定後下一句偏差 >1.2 秒 → `anchor-rejected`、藏回、之後 3 句確認新偏移才顯示。⑤片頭廣告（無基準）＋跳轉 → 照舊 `no-baseline`、不藏譯文。⑥`seek` 診斷只有數字與布林。
- 完整 `npm test`（大寫磁碟代號路徑）。

## 不做什麼
- 不改 `adProvisionalOffset` 回傳形態；不調 `ALIGN_*` 常數；不改片頭廣告流程。
- 「暫定後下一拍才 seeking 而被撤銷」（8834）不設錨：那次跳轉在廣告結束之後，不包在 `durMs` 裡，窗口依據不成立。
- 外殼範圍 L5368–5604、L6160–6811、L18448–18459 不動。
- 版本：`@version` 0.15.55（與 A126 同版；T20 是 0.15.54）。

## 風險
- 原生字幕在窗口內恰好只對得上一處但那處是錯的：最多錯 1 句，下一句推翻並藏回。
- 正片從句中接回、偏移偏大：第一句照舊跳過大致避開；殘留的 3 句內被修正或推翻。
- Prime 往回跳（正確偏移 > 舊偏移＋`durMs`）：窗口不採用，回現行流程，不比現在差。

## Codex 計畫審查後的修訂（覆蓋前文衝突處）
1. **推翻時清乾淨**：④推翻分支同時清 `alignAnchor = null` 與 `alignAnchorProv = false`；測試補「推翻後再來一句不一致的樣本，不會出錯、照常進現行 3 句確認」。
2. **採用條件收緊（取代③的 `adAnchorPick` 規則）**：只有這句原文在**整份字幕檔**的所有候選都落在窗口內、且彼此差 ≤ `ALIGN_AGREE_MS` 時才暫定；只要有一處候選在窗口外（重複台詞、往回跳時正確那處在窗口外）就不採用這句，等下一句再試（untrusted 期間每個有效樣本都可試）。這樣往回跳或重複台詞不會被窗口內那處錯的騙到。風險段改寫：暫定之後若連續幾句都剛好對得上錯的偏移，會和現行 3 句確認一樣被確認——這是現行設計已有的風險，不是一句內保證；`observeAlign` 對沒有候選的字幕（`cands` 空）照舊直接略過，不拿來推翻。
3. **保留回退來源**：暫定時不無條件覆寫 `alignProvisionalBase`／`alignProvisionalFrom`。沿用 `updateAd` 對 provisional 基準的既有規則：若之前已有回退點（連續廣告、或源自片頭廣告的 `none`），保留最早的那個；只有原本沒有回退點時才設成廣告前的已確認偏移與 `'confirmed'`。測試補：片頭廣告（none）→ 片中廣告＋跳轉＋暫定 → 使用者跳轉 → 回到 `none`（不是 untrusted）。
4. **片頭廣告＋跳轉的測試期望**：`adProvisionalOffset` 對 baseState `'none'` 會回 `reason:'seeked'`、base `'none'`，不是 `no-baseline`；測試改斷言 `reason:'seeked'`、譯文照舊顯示、不建窗口（base 不是有限數的已確認偏移）。

## 計畫審查紀錄
- 2026-12-11 Codex plan-review（needs-attention，4 條）：推翻後旗標沒清、錯配不只錯一句且往回跳不保證退回、暫定時覆寫回退來源、片頭廣告測試期望寫錯 → 四條都採納，見上一節。
