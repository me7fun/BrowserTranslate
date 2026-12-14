# imt-lite 直播字幕「邊講邊出字」（暫定字幕）實作計畫

> **使用者決定預設開**：實機量過（首字中位數約 3.5 秒→0.8 秒、定稿幾乎不變慢）後，`live.interim` 改為預設開；設定檔裡這個鍵是壞值時仍退到保守值（關）。下方修訂③「預設值維持關」已被這條取代。

> Antigravity CLI 規劃草案（codex-dispatch plan-architect）。conversation：d607ac0d-17ee-4fc0-88c1-2df29e9f090d；產出：2026-12-10T21:33:40.586Z；耗時 335s。
> 草案僅供 Claude 審閱修訂，並需經 Codex plan-review 後才作為實作依據。
> **Claude 修訂**：①腳本要升版（0.15.47）——內層靠版本號換新，不升版使用者拿不到；外殼與其他標頭行不動（草案原寫「不改 `@version`」）。②補「真機驗收」一節（YouTube 在使用者重裝外殼 3 之前只跑安裝版，先用 Twitch 驗）。③預設值維持草案建議的「關」，但加一條：真機量到延遲改善與顯示卡負擔的數字後，把「要不要改成預設開」交給使用者決定。④包 5 補「暫定字幕不得把定稿往上擠出畫面」的版面要求。
> 需求：imt-lite 直播字幕「邊講邊出字」（暫定字幕）。現況：imt-lite/live/whisper_worker.py 的 Segmenter 等一句講完（靜音 ≥350ms 或滿 5 秒硬切）才辨識，imt-lite/live.js 再送翻譯、userscript/translate.user.js 顯示，所以一句的第一個字要等整句講完才出現。目標：講話中每隔約 0.5–1 秒把目前還沒結束…

## 目標

在現有「講完一句才辨識並翻譯」的定稿流程之外，加入低延遲的「暫定字幕（interim）」旁路，讓說話中的未結束語段每隔約 0.5–1 秒（依上一次實際辨識耗時自動調整）提前顯示於播放器上，句尾仍由現有定稿流程無縫取代。

### 核心行為規格

- **語音辨識雙引擎支援**：同時支援 `faster-whisper large-v3-turbo`（實測 235–640 ms）與 `Haas-ja`（實測 15–66 ms，僅日文）；節奏依實際耗時自動調整，嚴格遵守「定稿優先、暫定可丟」，不得因暫定重辨識拖慢定稿。
- **翻譯引擎分流**：
  - 本機 `PLaMo`（快速模式）：透過 `imt-lite/live-plamo.js` 既有優先權排程翻譯暫定字幕；暫定優先權低於定稿，新暫定或定稿到來時取消舊暫定，且不污染定稿上下文。
  - `Claude` 引擎：暫定階段只顯示辨識原文，絕不呼叫 `imt-lite/live-claude.js`，定稿才出譯文（零額外 Claude 用量）。
- **視覺區分與取代**：暫定字幕在 `imt-lite/userscript/translate.user.js` 以不同樣式顯示於定稿列下方，句尾定稿完成後原地取代並清除該句暫定槽。
- **相容性與邊界**：不更動腳本標頭與外殼（`[shell-begin]`～`[shell-end]`），不新增功能端點，維持 `imt-lite/server.js` 的 `FEATURE_PATHS` 與 `MIN_SCRIPT_VERSION`（`'0.15.46'`），確保舊腳本配新伺服器、新腳本配舊伺服器、新設定頁配舊伺服器皆正常運作。
- **可觀測性**：在 `[imt-lite:diag]` 加入暫定字幕與定稿取代事件（不含文字內容），可直接量測首字出現延遲與提早秒數。

### 設定開關預設值評估（`live.interim`）

**建議預設為「關（`false`）」**，理由如下：

1. **GPU 負載與顯存／算力競爭**：預設辨識引擎為 `faster-whisper large-v3-turbo`，講話中持續重辨識（單次 235–640 ms）會明顯拉高 GPU 使用率；對同時開遊戲或使用 6–8 GB VRAM 顯示卡的使用者，預設開啟可能造成畫面掉幀或與本機 PLaMo 搶卡。
2. **閱讀穩定性與預期一致**：暫定字幕必然伴隨詞句回改（特別是日文動詞在句尾導致譯文翻修），且 Claude 引擎下暫定只出原文、定稿才變譯文，預設關閉可避免對習慣乾淨定稿的既有使用者造成視覺跳動。
3. **符合專案既有保守慣例**：與 `imt-lite/config.js` 的 `CONSERVATIVE_KEYS` 及 `webpage.autoTranslate: false` 等進階開關一致，讓需要極致低延遲（尤其已啟用 Haas-ja 或 PLaMo 快速模式）的使用者主動開啟，零回歸風險；若後續真機實測證實自適應節奏在主流顯卡負載可控，可再獨立評估改為預設開啟（並加入 `CONSERVATIVE_KEYS`）。

## 涉及檔案

- `imt-lite/config.js`
  - `defaultConfig()`：於 `live` 區塊新增 `interim: false`。
  - `validateSettings()`：驗證 `live.interim` 為布林值。
  - `sanitizePatch()` / `toPublicSettings()` / `toResponseSettings()`：因以 `defaultConfig()` 為模板，自動納入白名單與公開回應；`settleConfig()` 既有「保留未知鍵」規則已確保退版相容。
- `imt-lite/settings.html`
  - `#page-live`：於「直播字幕」卡片新增暫定字幕開關列（`#row-live-interim`、`#sw-live-interim`）。
  - `LIVE_SWITCHES`、`renderLive()`：綁定 `live.interim`；當舊伺服器回應不含布林型 `live.interim` 時隱藏該列。
  - `I18N`（`zh-TW`、`en`、`ja`）：新增 `live.interimTitle`、`live.interimDesc`、`field.live.interim`、`detail.live.interim`。
- `imt-lite/live/whisper_worker.py`
  - `Segmenter`：新增段落序號 `utt_id`、語音首塊時間戳 `utt_first_sent_at`，擴充 `_emit()` / `clear()` 並新增 `peek_interim()` 取得目前進行中語段音訊與中繼資訊。
  - `HaasEngine`：新增暫定辨識呼叫（較短逾時，失敗不計入連續致死計數 `self.fails` / `HAAS_MAX_FAILS`）。
  - `transcribe_segment()` / `main()`：新增暫定辨識路徑（不走 `redetected` 重轉、僅在定稿佇列空且 `inbox.empty()` 時執行、依上次 `whisperMs` 自適應調整間隔、CPU 降級時退避或略過），於 `result` 附帶 `uttId`、新增 `interim` 輸出事件。
- `imt-lite/live-whisper.js`
  - `createWhisperManager()`：`sendAudio()` 傳遞選填 `interim` 旗標；`handleMessage()` 處理 `interim` 訊息並觸發 `events.emit('interim', ...)`、`result` 轉發 `uttId`、`transcribing` 區分 `interim: true` 避免 `onCrash()` 誤發定稿 `item-error`。
- `imt-lite/live-haas.js`
  - **無須修改**：此檔僅負責 `validateHaasUrl()`、`validateHaasModel()` 與設定頁 `probe()`（`GET /v1/models`），不處理音訊串流；Haas-ja 實際辨識位於 `imt-lite/live/whisper_worker.py` 的 `HaasEngine` 並經由 `imt-lite/live-whisper.js` 傳遞。
- `imt-lite/live-plamo.js`
  - `createPlamoManager()`：定稿 `runOne()` 改帶 `urgent: true`；新增 `translateInterim({ text, targetLang, srcLang, signal })`，以既有 `openLane({ caller: 'live', priority: PRIORITY.live, urgent: false, signal })` 排程（不重試、不寫入 `recent` 上下文、較短逾時與 `nPredict` 上限，並支援 `AbortController` 即時取消）。
- `imt-lite/live.js`
  - `validateStartBody()` / `validatePollBody()`：接受選填 `interim`（布林）與 `interimRev`（非負整數）。
  - `createLiveService()`：會話物件記錄 `interimEnabled`、`interim` 狀態與 `interimCtl`；監聽 `whisper.events.on('interim')` 協調 PLaMo 暫定翻譯或 Claude 原文直出；於 `whisper.events.on('result')`、`pushItem()`、`invalidate()`、`poll()` 實作定稿優先、取代清除與長輪詢喚醒，並寫入結構化 server log（不含文字）。
- `imt-lite/server.js`
  - **無須新增路由或調高 `MIN_SCRIPT_VERSION`**：既有四個直播端點皆已列於 `FEATURE_PATHS`，`scriptTooOld()` 與 `X-Imt-Script` 檢查已自動覆蓋；`handleLiveStart` / `handleLivePoll` 直接透傳請求與回應物件。
- `imt-lite/userscript/translate.user.js`（不動標頭與 `[shell-begin]`～`[shell-end]` 外殼）
  - 純邏輯段：`livePollView()` 解析選填 `interim` 物件；新增暫定字幕狀態合併／過期輔助純函式（匯出於 `pure` 供測試）。
  - 瀏覽器段 `LAYER_CSS` 與 `startLive()`：新增 `.cue.interim` 樣式；`begin()` 於 `/start` 送出 `interim: true`（宣告腳本支援）；`send()` 與 `onPoll()` 傳送 `interimRev` 並更新 `x.interim`；`render()` 繪製暫定行；新增 `live-interim` 與 `live-final` 診斷事件（`diag()`）。

## 步驟

### 資料流

```text
[播放器音訊 0.5s PCM]
  │ POST /translate/live/chunk
  ▼
live.js (chunk) ──► live-whisper.js (sendAudio, 帶 interim 旗標)
                        │ stdin JSON (audio)
                        ▼
              live/whisper_worker.py
                ├── Segmenter.push() ──► 有定稿切段 ──► Engine / HaasEngine (定稿優先)
                │                                           │ stdout {"type":"result", uttId, ...}
                └── 無定稿且 inbox 空 ──► Segmenter.peek_interim() ＋ 自適應節奏閘門
                                           ──► Engine / HaasEngine (暫定，不重轉)
                                               │ stdout {"type":"interim", uttId, rev, ...}
                                               ▼
              live-whisper.js (handleMessage) ──► events 'result' / 'interim'
                (註：live-haas.js 僅做 URL 驗證與 /v1/models 探測，不經音訊流)
                        │
                        ▼
              live.js (會話協調層)
                ├── 定稿 'result' ──► claudeQueue ──► live-claude.js / live-plamo.js (定稿 urgent:true)
                │                                        └──► pushItem() + 清除同 uttId 暫定 + wake()
                └── 暫定 'interim'
                      ├── engine === 'claude' ──► 更新 s.interim (dst:'') + wake()
                      └── engine === 'plamo'  ──► 有定稿排隊則僅更新原文；否則取消前筆 interimCtl
                                                  ──► live-plamo.js (translateInterim, urgent:false)
                                                      └──► 寫回 s.interim.dst + 遞增 rev + wake()
                        │
                        ▼ POST /translate/live/poll { sessionId, after, waitMs, interimRev? }
              userscript/translate.user.js (startLive)
                ├── onPoll() ──► 更新 x.lines (定稿) 與 x.interim (暫定，null 即清除)
                ├── render() ──► 定稿列 + 下方 .cue.interim 暫定列
                └── diag()   ──► [imt-lite:diag] live-interim / live-final (不含文字)
```

### 通訊格式與相容性設計

1. **Worker 協定（`whisper_worker.py` ↔ `live-whisper.js`）**
   - `audio`（stdin）：新增選填 `interim?: boolean`（僅為 `true` 時啟用暫定重辨識；不帶＝關閉，維持既有測試與行為不變）。
   - `transcribing`（stdout）：暫定辨識前可帶 `interim: true`，供 `live-whisper.js` 區分單段逾時／崩潰時不誤送定稿 `item-error`。
   - `interim`（stdout，新增）：
     ```json
     {"type":"interim","session":1,"uttId":5,"rev":12,"seq":24,"text":"今日は新しい","language":"ja","audioMs":1500,"whisperMs":290,"utteranceLagMs":1820,"device":"cuda"}
     ```
     （Haas 模式同定稿多帶 `"engine":"haas"`。）
   - `result`（stdout，定稿）：新增整數欄位 `uttId`（與暫定對應），其餘欄位不變。
2. **HTTP 協定（`userscript` ↔ `server.js` / `live.js`）**
   - `POST /translate/live/start`：新腳本多送 `interim: true` 表示支援暫定字幕。伺服器僅在 `body.interim === true && cfg.live.interim === true` 時啟用該會話的暫定模式（`s.interimEnabled = true`）。
   - `POST /translate/live/poll`：
     - 請求新增選填 `interimRev`（非負整數，預設 `0`）；當 `waitMs > 0` 且 `s.interimRev > interimRev` 時提早喚醒（比照 `server.js` 的 `seen` 機制）。
     - 回應：僅當 `s.interimEnabled === true` 時多帶 `interim` 鍵（未啟用時**不帶此鍵**，回應結構與舊版逐字相同）：
       ```json
       {
         "state": "ready", "errorCode": null, "whisperState": "ready", "device": "cuda",
         "cursor": 12, "droppedMs": 0, "items": [],
         "interim": { "uttId": 5, "rev": 19, "src": "今日は新しい", "dst": "今天新的", "lang": "ja", "audioMs": 1500, "whisperMs": 290 }
       }
       ```
       無進行中暫定（或剛定稿取代）時回 `"interim": null`。
   - **取代與防閃爍規則**：
     - 同一個 `uttId` 收到更長的新暫定辨識結果且等待 PLaMo 翻譯期間，保留同 `uttId` 上一版 `dst`（不先清空），待新版譯文完成再一起更新並遞增 `rev`；跨新 `uttId` 則清空 `dst`。
     - 收到定稿 `result`（`uttId = k`）送入翻譯佇列時，保留 `s.interim`（若目前 `s.interim.uttId === k`，可更新其 `src` 為定稿原文）直到該句定稿完成 `pushItem()`（或判定為空／雜訊／被丟棄）才於同一拍清除 `s.interim`（僅當 `s.interim.uttId <= k` 時清除，避免誤清已開始的 `k+1` 句）。
     - `items` 內的定稿物件在 `s.interimEnabled` 時附帶 `uttId`，供腳本計算 `savedMs` 並確保同一次 `/poll` 回應中「新定稿入列」與「舊暫定清空」原子呈現。
3. **雙向相容與 `X-Imt-Script` 下限**：
   - **舊腳本配新伺服器**：舊腳本 `/start` 不帶 `interim: true` → `s.interimEnabled = false`，worker 不做暫定重辨識（零浪費），`/poll` 不帶 `interim` 鍵，行為完全不變。
   - **新腳本配舊伺服器**：舊伺服器 `validateStartBody`／`validatePollBody` 不拒收額外鍵；舊伺服器 `/poll` 回應無 `interim` 鍵 → 新腳本 `livePollView()` 視為 `interim: undefined`，維持定稿流程不報錯。
   - **`X-Imt-Script` 檢查**：四個 `/translate/live/*` 路徑均已在 `server.js` 的 `FEATURE_PATHS`，本次不新增路徑、不破壞既有協定，故維持 `MIN_SCRIPT_VERSION = '0.15.46'`。

### 分包實作順序

#### 包 1：設定項與設定頁（`imt-lite/config.js`、`imt-lite/settings.html`）

1. 在 `imt-lite/config.js` 的 `defaultConfig().live` 加入 `interim: false`，於 `validateSettings()` 加入 `checkBool(errors, 'live.interim', lv.interim)`。
2. 在 `imt-lite/settings.html` 的 `#page-live`（置於 `#row-live-asr` 或 `#row-live-lines` 附近）新增 `#row-live-interim` 與 `#sw-live-interim`（初始 `hidden`）。
3. 在 `LIVE_SWITCHES` 加入 `sw-live-interim` 對應 `live.interim`，並於 `renderLive()` 依 `typeof lv(s).interim === 'boolean'` 控制 `#row-live-interim` 顯示（相容舊伺服器）。
4. 在 `I18N` 的 `zh-TW`、`en`、`ja` 三組字典同步補齊 `live.interimTitle`、`live.interimDesc`、`field.live.interim`、`detail.live.interim`（文案說明：邊講邊先顯示暫定字幕、會增加顯示卡負擔、Claude 引擎僅顯示暫定原文不增加額度、快速模式同步顯示暫定譯文、下次開啟直播字幕生效）。

#### 包 2：Worker 暫定切段、自適應重辨識與管理器轉發（`imt-lite/live/whisper_worker.py`、`imt-lite/live-whisper.js`）

1. `Segmenter` 擴充：
   - 維護 `self.utt_id = 1`、`self.utt_first_sent_at = None`；`clear()` 時重設（同會話不重覆編號或每次 `clear(session)` 重設為 `1`）。
   - `push(audio, seq, now=None, sent_at=None)`：於緩衝內有語音起點時記錄 `utt_first_sent_at`；`_emit()` 回傳 `(audio, seq, utt_id, first_sent_at)`（保持對既有只解包 `(piece, seq)` 的呼叫相容或一併更新呼叫點與測試 fixture）並將 `self.utt_id += 1`、清除 `utt_first_sent_at`。
   - 新增 `peek_interim()`：在不消耗 `self.buf` 的前提下，依當前 `_spans()` 檢查是否有尚未結束（或等待短段合併中）且語音長度 ≥ `MIN_INTERIM_SPEECH_MS`（建議 `400` ms）的進行中語段，回傳 `(audio_copy, utt_id, first_sent_at)`，否則回 `None`。
2. `HaasEngine` 與 `Engine` 暫定辨識支援：
   - `HaasEngine` 新增 `transcribe_interim(audio)`：沿用 `_recognize(audio, HAAS_INTERIM_TIMEOUT_S)`（建議 `1.5` 秒），失敗直接丟例外且**不動 `self.fails`**（不觸發 `HAAS_MAX_FAILS` 致死）。
   - 暫定辨識呼叫共用 `transcribe_interim(engine, audio, language)`：不觸發 `pick_redetect()` 二次重轉，避免翻倍耗時。
3. `main()` 自適應節奏與定稿優先：
   - 新增節奏控制器常數：`MIN_INTERIM_MS = 500`、`MAX_INTERIM_MS = 1800`、`INTERIM_DUTY_FACTOR = 2.5`、`MIN_INTERIM_NEW_SAMPLES = int(0.35 * SAMPLE_RATE)`、`INTERIM_CPU_SKIP = True`。
   - 每次 `audio` 進來：`pieces = seg.push(...)` → 先 `emit(ack)` → 若 `pieces` 非空立刻跑 `transcribe_pieces`（定稿優先）並重設暫定計時狀態；唯有 `not pieces`、`msg.get('interim') is True`、`inbox.empty()`、`not lagging`、`engine.device != 'cpu'`、距上次暫定間隔 ≥ `clamp(last_interim_ms * 2.5, 500, 1800)` 且緩衝長度較上次增加 ≥ `MIN_INTERIM_NEW_SAMPLES` 時，才對 `peek_interim()` 執行暫定辨識並吐出 `{"type":"interim", ...}`。
   - 若推論前或推論後 `stale(session)` 成立，直接丟棄不發送；暫定辨識異常只記 `warn()` 不發 `error`。
4. `imt-lite/live-whisper.js`：
   - `sendAudio(session, seq, pcm, language, languages, { interim } = {})`：僅在 `interim === true` 時於 stdin JSON 加上 `interim: true`。
   - `handleMessage()`：支援 `msg.type === 'interim'`（刷新 `p.lastProgress`、清除 `p.busyTimer` / `p.busy`、發送 `events.emit('interim', {...})`）；`result` 多轉發 `uttId`；`transcribing` 記錄 `p.busy = { session, seq, interim: msg.interim === true }`，`onCrash()` 僅對 `!busy.interim` 發出 `item-error`。

#### 包 3：本機 PLaMo 暫定優先權翻譯（`imt-lite/live-plamo.js`）

1. 定稿 `runOne()` 在呼叫 `openLane()` 時帶 `urgent: true`（維持 `caller: 'live', priority: PRIORITY.live`），確保定稿永遠排在同 `caller: 'live'` 的暫定 attempt 之前（複用 `live-plamo.js` 第 699–701 行既有 `before()` 排序，且不變動 `PRIORITY` 常數數值）。
2. 新增 `translateInterim({ text, targetLang, srcLang, signal })` 並匯出於 manager 回傳物件：
   - 不進 `chain`（不阻塞也不等待定稿鏈結，交由 `openLane` 排程器決定順序）。
   - 做相同前置檢查（`isFillerOnly`、`sameLanguage`、`PLAMO_TARGETS`、模型就緒檢查）。
   - 開啟獨立 lane：`openLane({ caller: 'live', priority: PRIORITY.live, urgent: false, signal: mergedSignal })`（與 `liveCtl.signal` 連動：會話 `reset()` 或呼叫端 `signal` 任一中止即立刻 `cancelLane`）。
   - 提示帶入 `contextNow()` 與 `matchGlossary()`，但**不重試**（在 `inferOn` 加選填 `retry = true` 參數，暫定傳 `retry: false`）、**不寫回 `recent`**，並使用較短期限（如 `Math.min(L.requestTimeoutMs, 2000)`）與較小 `nPredict`（如 `Math.min(L.nPredict, 128)`）。
   - 注意：保留既有 `liveHeld` 保留格行為，並透過 `live.js` 層在定稿佇列非空時讓位（見包 4），避免暫定與定稿互相搶格。

#### 包 4：會話協調層與 `/poll` 整合（`imt-lite/live.js`、`imt-lite/server.js` 驗證）

1. `validateStartBody()` 接受選填 `interim`（非布林時回 400 `INVALID_REQUEST`）；`validatePollBody()` 接受選填 `interimRev`（非負整數，否則回 400）。
2. `start()` 建立會話時固定 `s.interimEnabled = Boolean(body.interim === true && cfg.live.interim === true)`，並初始化 `s.interim = null`、`s.interimRev = 0`、`s.interimCtl = null`、`s.lastFinalUttId = 0`。
3. `chunk()` 呼叫 `whisper.sendAudio(..., { interim: s.interimEnabled })`。
4. 監聽 `whisper.events.on('interim', (r) => ...)`：
   - 檢查會話有效、`s.interimEnabled`、`s.num === r.session`、`!s.errorCode`、`r.uttId > s.lastFinalUttId`。
   - 空白文字直接忽略；同 `uttId` 且文字與目前 `s.interim.src` 相同時忽略（減少無效更新與翻譯）。
   - 若目前 `s.interimCtl` 存在，立刻 `s.interimCtl.abort('CANCELLED')`（新暫定取代並取消舊暫定）。
   - 更新 `s.interim`（同 `uttId` 時保留既有 `dst` 防閃爍；新 `uttId` 則 `dst = ''`），遞增 `s.interimRev` 並 `wake(s)`。
   - 若 `s.engine === 'plamo'` 且 `!s.pumping && s.claudeQueue.length === 0`（定稿佇列空閒才送暫定翻譯）：建立新的 `AbortController` 呼叫 `plamo.translateInterim(...)`，完成後再次確認會話仍有效且 `s.interim.uttId === r.uttId && s.interim.src === text`，再寫入 `s.interim.dst`（若 `skip && reason === 'target-lang'` 則設 `dst = ''` 由前端直接顯示原文）、遞增 `s.interimRev`、`wake(s)`、記 `event=interim` log（不含文字）；失敗／取消靜默忽略（不影響會話狀態）。
   - 若 `s.engine === 'claude'`：不呼叫翻譯器，直接維持 `dst: ''`。
5. 定稿取代整合（`whisper.events.on('result')`、`pump()`、`pumpPlamo()`、`invalidate()`）：
   - 收到定稿 `result`（`r.uttId`）時：若 `s.interimCtl` 在途即 `abort('CANCELLED')`；記錄 `s.lastFinalUttId = Math.max(s.lastFinalUttId, r.uttId || 0)`；若該定稿被空字串或 `offLang()` 過濾，當場清掉 `s.interim`（若 `s.interim.uttId <= r.uttId`）並 `wake(s)`；否則將 `uttId: r.uttId` 附於 `claudeQueue` 工作物件，且若 `s.interim && s.interim.uttId === r.uttId`，先將 `s.interim.src` 更新為定稿原文以過渡等待。
   - `pushItem()` 推入定稿完成時，若 `s.interim && item.uttId && s.interim.uttId <= item.uttId`，於同一拍將 `s.interim = null`、遞增 `s.interimRev`，使同一次 `poll()` 同時送出定稿與清空暫定。
   - `invalidate()` 時中止 `s.interimCtl` 並清空 `s.interim`。
6. `poll()`：等待條件加入 `s.interimEnabled && s.interimRev > interimRev`；回傳物件在 `s.interimEnabled` 時附帶 `interim: s.interim ? { ...s.interim } : null`。

#### 包 5：油猴腳本顯示、樣式與診斷（`imt-lite/userscript/translate.user.js`）

1. **純邏輯段**（嚴格位於 `[shell-begin]` 之外）：
   - `livePollView(j)`：解析選填 `j.interim`——若 `j.interim === null` 回 `interim: null`；若為物件且 `uttId`、`rev` 為整數，整理為 `{ uttId, rev, src, dst, lang, audioMs, whisperMs }`；未帶 `interim` 鍵（舊伺服器）則省略該鍵。`items` 項目保留選填 `uttId`（整數或 `0`）。
   - 新增純函式 `liveInterimNext(prev, polled, now, maxAgeMs = 8000)`：處理版本遞增更新、`null` 清除、舊版本略過、以及前端超時自動清除，並匯出於 `pure`。
2. **樣式與渲染（`startLive`）**：
   - 於 `mount()` 的 `<style>` 加入暫定樣式（不改動 Prime Video 共用 `LAYER_CSS`）：
     ```css
     .cue.interim{opacity:.78;}
     .cue.interim .line>span{font-style:italic;}
     ```
   - `render(x)`：先繪製定稿 `x.lines`，再於最下方（若 `x.interim` 非空）繪製一個 `.cue.interim`：
     - 有 `x.interim.dst` 時：雙語模式顯示小字 `src`＋大字 `dst`（同定稿去重邏輯），僅譯文模式顯示大字 `dst`。
     - 無 `x.interim.dst`（Claude 引擎或 PLaMo 翻譯中／同語）時：**一律顯示暫定原文 `src`**（85–90% 大小、`.cue.interim` 樣式），確保使用者在暫定階段能先看到字，待定稿抵達再依 `view.displayMode` 正常呈現。
   - `stackEl.className` 條件改為 `(x.lines.length || x.interim) ? 'stack on' : 'stack'`。
   - 版面：`live.displayLines`（預設 3 行）是定稿的行數上限；暫定列另外算一列，出現時不得把最舊的定稿提早擠掉，也不得讓字幕框高度來回跳動到遮住更多畫面（暫定列沒有內容時不佔高度；定稿取代暫定時，該句直接成為最新一行定稿）。
3. **請求與診斷（`startLive`）**：
   - `begin(x)` 送 `/translate/live/start` 時帶 `body.interim = true`（同時初始化 `x.interim = null`、`x.interimRev = 0`、`x.uttFirstAt = noProto()`）。
   - `send(x, null)` 送 `/translate/live/poll` 時帶 `body.interimRev = x.interimRev`。
   - `onPoll(x, j)`：
     - 暫定字幕版本更新並繪製時記 `diag('live-interim', { uttId, rev, first, hasDst, srcChars, dstChars, audioMs, whisperMs })`（同 `uttId` 首次上畫面記錄 `x.uttFirstAt[uttId] = now` 並設 `first: true`；不含文字）。
     - 定稿 `v.items` 上畫面時記 `diag('live-final', { id, uttId, hadInterim, savedMs, srcChars, dstChars, skipped })`（`savedMs = hadInterim ? Math.round(now - x.uttFirstAt[uttId]) : null`，之後刪除該 `uttId` 記錄並限制表長避免洩漏）。

## 測試方式

所有自動化測試皆在 `imt-lite/` 下以 `npm test`（`node --test test/*.test.js`）執行，不需真的下載模型或呼叫外部 Claude API。

### 包 1：設定與設定頁

- `imt-lite/test/config.test.js`：
  - 驗證 `defaultConfig().live.interim === false`、`validateSettings()` 接受布林並拒絕非布林、`sanitizePatch()` 允許更新 `live.interim`、`settleConfig()` 在值不合時退回預設值且保留檔案原值。
- 設定頁靜態測試（`imt-lite/settings.html` 的既有 I18N／DOM 靜態測試檔 `(未驗證)`）：
  - 驗證 `zh-TW` / `en` / `ja` 的 `live.interimTitle`、`live.interimDesc`、`field.live.interim`、`detail.live.interim` 鍵與佔位符完全一致，且 `LIVE_SWITCHES` 與 `#sw-live-interim` 對應。
- 手動驗證：開啟設定頁「直播字幕」分頁切換開關、三語切換檢查文案；重整確認持久保存；執行 `node server.js --check-config` 確認設定檔驗證通過。

### 包 2：Worker 暫定切段與管理器

- `imt-lite/test/live-worker.test.js` + `imt-lite/test/fixtures/worker_segment_check.py` / `worker_haas_check.py`：
  - 驗證 `Segmenter.peek_interim()` 在講話進行中可回傳未結束語段而不消耗緩衝、定稿切出後 `utt_id` 遞增且與定稿吻合、短段合併與上限硬切照舊無損（`lossless === true`）。
  - 驗證自適應節奏：模擬快速引擎（Haas 30 ms）約每 500 ms 觸發一次、較慢引擎（Whisper 500 ms）自動拉長間隔至約 1250 ms；模擬 `inbox` 有積壓或同時切出定稿時完全跳過暫定、優先定稿；模擬 `device='cpu'` 跳過暫定。
  - 驗證 `HaasEngine.transcribe_interim()` 連續失敗不增加 `fails` 計數、不會誤觸 `HAAS_UNAVAILABLE` fatal；定稿 `transcribe()` 連續失敗 3 次仍照舊 fatal。
- `imt-lite/test/live-whisper.test.js` + `imt-lite/test-fixtures/fake-whisper.js`：
  - 擴充 `fake-whisper.js` 支援 `interim: true` 吐出 `interim` 事件與 `uttId`，驗證 `live-whisper.js` 正確轉發 `interim` 事件、暫定中崩潰不誤發定稿 `item-error`、`interim` 未開啟時協定輸出與舊版逐字相同。

### 包 3：PLaMo 優先權排程

- `imt-lite/test/live-plamo.test.js`（搭配 `imt-lite/test-fixtures/fake-llama-server.js`）：
  - 驗證排程順序：在 1 格模式下，同時排隊有定稿（`translate`）與暫定（`translateInterim`）時，定稿一定先執行。
  - 驗證取消與隔離：中止暫定 `signal` 立即結束排隊或中止在途暫定請求，不影響定稿與其他功能；暫定失敗不重試；暫定譯文絕不寫進 `recent`（下一句定稿的 prompt 不含暫定原文／譯文）。

### 包 4：會話協調層與相容性

- `imt-lite/test/live.test.js`、`imt-lite/test/live-fast.test.js`、`imt-lite/test/live-http.test.js`：
  - Claude 引擎：暫定 `interim` 到達後 `/poll` 回傳 `interim: { uttId, rev, src, dst: '' }`，且 `translator.calls.length === 0`（零 Claude 呼叫）。
  - PLaMo 引擎：暫定到達觸發 `translateInterim` 並更新 `dst`；連發兩筆暫定時第一筆被取消；定稿排隊期間暫定不送 PLaMo；同 `uttId` 定稿完成後 `pushItem()` 與 `interim: null` 同拍送出。
  - 雙向相容：舊腳本（`/start` 不帶 `interim`）配新伺服器 → `/poll` 不帶 `interim` 鍵、worker 不收到 `interim: true`；新腳本（帶 `interim: true` 與 `interimRev`）配停用開關（`live.interim: false`）→ 同樣不啟用暫定。
- `imt-lite/test/script-version-http.test.js`：確認 `FEATURE_PATHS` 與 `MIN_SCRIPT_VERSION`（`'0.15.46'`）相關斷言全數通過。

### 包 5：油猴腳本與延遲量測

- `imt-lite/test/userscript-live.test.js`：
  - 純邏輯測試：`livePollView()` 解析暫定物件、`null` 清除、舊伺服器無 `interim` 鍵；`liveInterimNext()` 處理版本遞增、亂序忽略、8 秒過期。
  - 假 DOM vm 測試：驗證 `.cue.interim` 渲染於定稿下方、定稿抵達後暫定節點移除、Claude 引擎於「僅顯示譯文」模式仍顯示暫定原文、`[imt-lite:diag]` 輸出 `live-interim` 與 `live-final` 且不含任何原文／譯文。
  - 外殼守衛：確認 `imt-lite/test/fixtures/shell-hash.json` 的外殼雜湊與既有載入器測試 `(未驗證)` 全數通過。
- **延遲改善量測方法（真機 Twitch／YouTube 直播驗證）**：
  1. 在瀏覽器 DevTools Console 過濾 `[imt-lite:diag]`，同時對照伺服器 stdout 的 `task=live` log（`event=interim` 與 `event=sentence`）。
  2. 以同一段 2–3 分鐘日語／英語直播分別測四組組合：`Whisper+Claude`、`Whisper+PLaMo`、`Haas-ja+Claude`、`Haas-ja+PLaMo`，並各對照「關暫定（基線）」與「開暫定」。
  3. 收集每句 `live-final` 的 `savedMs`（＝定稿上畫面時間 − 同句 `live-interim` `first: true` 上畫面時間）算中位數與 P90：即為「第一個字提前出現的毫秒數」；同時比對開／關暫定時伺服器 `event=sentence` 的 `whisperMs` 與 `totalMs` 中位數，確認定稿延遲未明顯惡化（目標定稿 P50 增幅 < 10–15%）。

### 真機驗收（主對話在使用者的 Edge 做，截圖逐張看）

- 腳本 0.15.47 要先在網站上換新（重新整理兩次，`loader-boot` 的 `active` 是 0.15.47）。**YouTube 在使用者把腳本重裝成外殼 3 之前只跑安裝版**，所以先在 Twitch 驗；YouTube 等重裝後補驗。
- 設定頁「直播字幕」分頁：開關的三種語言與深淺色截圖；關著時行為與現在完全相同（`/poll` 回應沒有 `interim` 鍵——用診斷紀錄確認）。
- 開啟後在 Twitch 日語直播各看兩分鐘，四種組合至少驗兩種（`Whisper+Claude`、`Whisper+PLaMo`；Haas 要使用者自己開 `speech serve`，這台沒有就記「還沒驗」）：暫定列出現在定稿下方、樣式有區別、定稿到時原地取代不閃、字幕框高度不亂跳、關掉直播字幕後暫定列消失。
- 用診斷紀錄算 `savedMs` 的中位數與 P90、定稿的 `whisperMs`／`totalMs` 開關前後對比；`nvidia-smi` 記顯示卡使用率與記憶體。數字寫進報告，並把「要不要改成預設開」做成一個決策項交給使用者。

## 不做什麼

- **不做串流解碼模型替換或架構重寫**：不導入 WhisperStreaming LocalAgreement 雙窗重構、不改用 WebSocket／SSE 長連線，沿用既有短輪詢 `/translate/live/poll`。
- **不改動腳本外殼與 `@version` 以外的標頭行**：不碰 `[shell-begin]`～`[shell-end]`、`SHELL_VERSION`、`SHELL_NEEDED`（避免要求使用者重裝外殼）。`@version` 與 `VERSION` 升到 0.15.47（內層靠版本號自動換新）；測試裡寫死的版本跟著加一。
- **不調高 `MIN_SCRIPT_VERSION`、不新增 HTTP 端點**：所有變更以選填欄位向後相容。
- **不在 Claude 引擎翻暫定字幕**：避免多倍消耗使用者 Claude 額度。
- **不做前端逐字 diff 動畫或歷史暫定紀錄**：暫定字幕只有單一即時槽，不寫入翻譯紀錄、不落地、不進快取、不寫入 `IMT_ASR_DUMP_DIR` 的 WAV／`segments.jsonl`。
- **不修改 `imt-lite/live-haas.js` 與 `imt-lite/live-claude.js`**：Haas 辨識在 `whisper_worker.py`、Claude 不參與暫定翻譯。
- **不在 CPU 降級模式下硬跑 Whisper 暫定辨識**：CPU 單次推論過慢，暫定反而會直接拖垮定稿。
- **不在懸浮球快捷面板新增暫定開關**：本次僅在設定頁「直播字幕」分頁提供開關，不擴大 `PATCH /api/settings/quick` 的 `QUICK_KEYS`。

## 風險與未知

### 已知風險與緩解

- **暫定字幕閃爍與大幅回改**：日語動詞在句尾、Whisper／Haas 對前 0.5 秒片段解碼不穩，可能導致暫定原文與 PLaMo 暫定譯文頻繁改寫。
  - *緩解*：設定最小語音門檻（`MIN_INTERIM_SPEECH_MS = 400 ms`）與最小新增音訊門檻（`350 ms`）；同 `uttId` 重辨識文字相同不重複發送；等待新版 PLaMo 暫定譯文時保留上一版譯文不先清空；樣式上以半透明斜體明確標示為暫定；定稿完成同拍原子替換。
- **短片段幻覺（Hallucination）**：背景音樂、掌聲或未完整字音在短窗下更容易被 Whisper 辨識出「ご視聴ありがとうございました」「Thank you」等幻聽。
  - *緩解*：僅在 `Segmenter._spans()` 已確認有足夠長度語音（非純前置靜音）時才觸發 `peek_interim()`；暫定不進 `updateLanguage()` / `offLang()` 統計也不進 PLaMo `recent` 上下文，避免幻覺污染後續定稿；若實測幻聽仍多，可在後續微調暫定最小語音長度（例如 400 ms → 600 ms）。
- **GPU 佔用與拖慢定稿**：`faster-whisper large-v3-turbo` 每次重辨識 235–640 ms，若頻率過高會讓音訊緩衝積壓、定稿延後甚至觸發 `LAG_DROP_MS`。
  - *緩解*：`whisper_worker.py` 嚴格「先切定稿再考慮暫定」、`inbox` 非空即跳過暫定、依上次實際耗時動態拉長間隔（`last_ms * 2.5`，上限 1800 ms），確保暫定佔用率受控；預設關閉開關由使用者選擇開啟。
- **與本機 PLaMo 搶顯示卡（CUDA 競爭與 VRAM 壓力）**：快速模式下 Whisper worker 與 `llama-server` 共用同一張顯示卡，若暫定辨識與暫定翻譯高頻並行，可能互相拉長延遲；另據 `imt-lite/test-fixtures/fake-llama-server.js` 註解，真實 `llama-server` 收到連線中止後約需 0.5–0.7 秒才釋出槽位。
  - *緩解*：`live.js` 在定稿佇列非空或正在翻定稿時直接略過暫定翻譯（只顯示暫定原文）；同一時間最多 1 筆暫定翻譯且不重試、短 `nPredict`；當 `plamo.parallel >= 2` 時，因 `liveHeld` 保留格機制可減少與網頁翻譯衝突，但在 1 格時須靠上述定稿優先策略避免暫定翻譯卡住定稿。
- **短段合併（`SHORT_S`）與 `uttId` 邊界**：不到 1 秒的短段會等待最多 `HOLD_MAX_S`（1.5 秒）嘗試併入下一段，期間若已送過暫定字幕，合併後的定稿必須能正確覆蓋先前的暫定。
  - *緩解*：`Segmenter` 在短段處於 `hold_since` 期間不遞增 `utt_id`（仍屬同一進行中語段），直到真正 `_emit()` 送出定稿才遞增 `utt_id`，確保短段與合併段共用同一個 `uttId` 被定稿一次取代。

### 待確認／未驗證項目

- `imt-lite/settings.html` 的靜態 I18N 測試檔確切檔名與斷言方式 `(未驗證)`（實作包 1 前須先確認測試檔名並補上對新開關的檢查）。
- `imt-lite/test/live-plamo.test.js`（或其他測試檔）是否直接斷言 `PRIORITY` 物件的數值與鍵名 `(未驗證)`（本計畫採不改動 `PRIORITY` 數值、以 `urgent: true/false` 區分定稿與暫定的方案，可先避開破壞既有斷言，但實作包 3 時仍需檢視完整測試檔確認 `before()` 與 `starveEvery` 互動）。
- `imt-lite/test/fixtures/shell-hash.json` 由哪支測試檔比對 `(未驗證)`（實作包 5 後以 `npm test` 整套回歸確保外殼雜湊完全未變）。
- `Haas-ja`（`speech.cpp`）對 0.4–0.8 秒極短日文語段的實際辨識品質與幻覺率 `(未驗證)`（需於真機以 Haas-ja 實測後決定是否需要針對 Haas 與 Whisper 分別微調 `MIN_INTERIM_SPEECH_MS`）。

## 修訂 2（Codex 審計畫後；與上文不一致處以這一節為準）

1. **暫定版本號一律獨立帶在回應上**：會話啟用暫定時，`/translate/live/poll` 的回應**每次**都帶 `interimRev`（整數；`interim` 是 `null` 時也帶）。`interim` 物件裡不再放 `rev`。腳本把收到的 `interimRev` 原樣帶回下一次請求；伺服器只在 `s.interimRev > 請求的 interimRev` 時提早喚醒。腳本收到 `interimRev` 小於自己手上的那一份就整份暫定欄位不採用（亂序的舊快照）。測試：清空暫定（`interim:null`）後的下一次長輪詢要正常等到逾時或下一筆，不會立刻返回。
2. **語段編號在整個會話內唯一、單調**：
   - worker 的語段計數是**行程層級**的單調計數，`Segmenter.clear()`（換會話、`LAG_DROP_MS` 丟棄、VAD 例外）都**不重設**；被清掉的進行中語段，編號直接作廢（下一段用新號）。
   - `live-whisper.js` 在轉發 `interim`／`result` 時加上 `spawn`（這個管理器第幾次啟動 worker）。
   - `live.js` 以 `(spawn, uttId)` 對應成會話內單調的 `utt`（第一次看到的組合給下一個號碼）；`lastFinalUtt`、暫定的取代／清除、回給腳本的 `uttId` 一律用這個會話內編號。worker 重啟後舊的進行中暫定當場清掉（`interimRev` 加一）。
   - 測試：同一會話內 `LAG_DROP` 清空、VAD 例外清空、worker 重啟之後，新的暫定不被拒絕、舊暫定不殘留、定稿不會清錯句。
3. **暫定辨識擋到定稿的時間要有上限、要量得到**（同步推論無法搶占，所以不承諾「零影響」）：
   - **句尾在即就不做暫定**：`peek_interim()` 只在緩衝尾端仍在講話時回傳語段；尾端已經出現靜音（最後一個語音片段的結尾早於緩衝結尾 ≥ 100 毫秒）就回 `None`——這時句子很可能馬上要定稿。這是狀態判斷，不是時間預估。
   - **預算**：上一次暫定辨識的實際耗時超過 `INTERIM_BUDGET_MS`（Whisper 預設 450、Haas 預設 150）時，下一次暫定前要多等一個週期（間隔 ×2，上限 `MAX_INTERIM_MS`）；連續兩次超過就暫停暫定 5 秒。Haas 的暫定逾時改成 400 毫秒（不是 1.5 秒）。
   - **量測**：worker 記錄每一段定稿「在佇列裡等暫定推論結束」的時間，放進 `result.waitedMs`（沒等就是 0）；`live.js` 寫進 `event=sentence` 的紀錄。最近 10 段定稿裡 `waitedMs > 200` 的超過 2 段 → worker 自動把暫定間隔下限提高到 1000 毫秒並記一行紀錄。
   - 測試：暫定推論進行中收到句尾音訊 → 定稿的 `waitedMs` 等於剩餘的暫定時間、而且之後的退避有發生；尾端靜音時不啟動暫定。
4. **每一次暫定嘗試都有結束訊息**：worker 對每次暫定嘗試編 `attempt` 號，`transcribing` 帶 `interim:true, attempt`；不論成功、失敗、推論後發現過期而丟棄，都在 `finally` 送 `{"type":"interim-done","attempt":N,"ok":bool}`（成功時在它之前先送 `interim`）。`live-whisper.js` 用 `attempt` 清掉對應的單段逾時計時器；`interim-done` 與暫定的逾時都不產生定稿的 `item-error`；暫定逾時仍照現有規則判定 worker 卡住並重啟（那是真的卡住）。測試：暫定失敗後長時間沒有任何辨識，worker 不會被 `WHISPER_TIMEOUT` 殺掉。
5. **延遲指標改成端到端、可重播**：
   - worker 在 `interim`／`result` 帶上語段第一塊與最後一塊音訊的送出時間（沿用現有 `sent_at`／`utteranceLagMs` 的時鐘來源，實作前先讀現有欄位的定義，沿用同一個時鐘）；`live.js` 在定稿項目與暫定物件上轉給腳本。
   - 腳本診斷：`live-interim` 多記 `firstCharMs`（語段第一塊音訊送出 → 這一句第一次有字上畫面）；`live-final` 多記 `endToFinalMs`（語段最後一塊音訊送出 → 定稿上畫面）。`savedMs` 留作輔助。
   - 新增開發用的重播工具 `imt-lite/tools/live-bench.js`：把同一個 WAV 檔照真實速度切塊送到本機伺服器的直播端點（用設定檔的通行碼；不經瀏覽器），開暫定與關暫定各跑一次，輸出每句的「音訊到首字」「句尾到定稿」與 `waitedMs` 的 P50／P90。驗收門檻：開暫定後「句尾到定稿」P50 的增加不超過 150 毫秒、P90 不超過 400 毫秒；「音訊到首字」P50 要比關暫定時的「音訊到定稿」少 1 秒以上（否則這個功能沒有意義，回報數字再決定）。測試音檔用本機已有的語音辨識測試片段（不進 git）。

## 計畫審查紀錄
- Codex plan-review 第 1 次（needs-attention，4 high＋1 medium，全部採納）：①清空暫定後沒有版本號可確認、長輪詢會一直立刻返回 → 回應一律帶獨立的 `interimRev`；②語段編號在清空緩衝與 worker 重啟後會重複 → 行程層級單調計數＋`spawn`，由 `live.js` 對應成會話內單調編號；③同步的暫定推論會擋住定稿 → 句尾在即不做暫定、耗時預算與退避、`waitedMs` 量測與自動降頻；④暫定失敗沒有結束訊息、計時器會誤殺 worker → 每次嘗試送 `interim-done`；⑤延遲指標量不到被拖慢的部分 → 端到端指標＋可重播的 `live-bench.js` 與驗收門檻。
