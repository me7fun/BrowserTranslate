# 直播字幕：目標繁中時，Whisper 偶爾吐出的簡體段改成重轉一次拿繁體（程式 0.16.11，腳本不變）

> 計畫由 Claude 撰寫：唯讀調查 3b45abd（程式 0.16.10、腳本 0.15.65）後整理，行號以 3b45abd 為準。量測已先做完（見「問題與量測依據」），這份不重量。

## 審查後修訂（Codex 審計畫 2 條全採納；下文已照改）

- **R1（暫定列也要重新確認裝置與耗時）**：`Engine.transcribe` 可能在同一次呼叫裡因 CUDA 出錯降級到 CPU 再回結果。所以「是不是 cuda、前面已經花了多久」改成放在 `hant_retry` 裡面、在第一次轉寫**回來之後**檢查，定稿和暫定列共用同一套保護。加 fixture：轉寫途中裝置變成 CPU、回傳簡體 → 沒有帶提示的重轉。
- **R2（只剩標點的重轉不能採用）**：字數檢查從「建議」改成必要條件，下限是 max(1, 原本字數的一半)，所以重轉至少要有 1 個文字或英數字元。加測試：單字原文（「这」→「。」）與較長原文的重轉只剩標點 → 都是 kept。

## 目標

1. 目標語言是繁體中文（zh-TW），主播說中文、Whisper 卻轉出簡體字時，伺服器自己再轉一次拿繁體，畫面上的原文行（定稿和暫定列都算）變成繁體。
2. 只動伺服器（worker 與兩個 Node 檔）。腳本、腳本版本、外殼都不動。
3. 沒有命中的段：Whisper 呼叫、轉出的文字、送給 Node 的訊息都和現在**逐字相同**。目標不是 zh-TW 的會話，Node 送給 worker 的那一行也逐字相同。
4. 日文、英文等其他語言、Haas 引擎、zh-CN、粵語（yue）都不受影響。

## 問題與量測依據

### 症狀

- 目標 zh-TW、主播說中文時，Whisper（large-v3-turbo）偶爾輸出簡體字。
- 真實台灣直播量到：偵測為 zh 的 56 段裡有 2 段，例如「就在这里」「找安华对不起」。
- 雙語模式：原文行是簡體、譯文行是繁體，兩行其實是同一句。原因是腳本的 `liveNearSame` 刻意讓「簡繁不同」顯示成兩行（`test/userscript-live.test.js:374`、`:946` 鎖住），這次不動它。
- 只顯示譯文的人：暫定列顯示的是原文，所以會看到簡體。

### 量測（已做，資料在 `C:\Users\micke\AppData\Local\Temp\claude\s\442189791518\scratchpad\whisper-hant\`，只留本機、不進 git）

- `report.txt`：非直播樣本。`live-report.txt`：真實台灣直播 133 段的 A／F／G 對照。`live-ab.jsonl`、`live-ab2.jsonl`：逐段結果。`dump\`：133 個 wav＋`segments.jsonl`。
- 三種做法的結論：
  - **無條件帶提示**（每段都帶 `initial_prompt`）：日文、英文段會被帶成中文，還會原樣吐出提示詞。不行。
  - **F：偵測到 zh 就強制 zh＋提示**：56 段裡改掉 47 段，其中 23 段改了字（好壞各半，例如 BGM 變成 BGN、多出「欸!」「恩」）。不採用。
  - **G：只重轉「語言 zh 而且輸出含簡體專用字」的段**：命中 2／56，兩段都變繁體（「在這裡。」「…對不起。」），其他 54 段不動，非 zh 的 77 段不動；沒有提示詞外洩。**採用 G。**
- 耗時：命中的段多一次解碼，約 190 ms；全部段的中位數與 P90 幾乎不變（A 336／424 ms，G 336／454 ms）。
- 附帶發現：同一段重跑一次本來就可能不同（A 自己重跑，133 段有 9 段不同，包括「就在这里 → 就在這裡」）。所以「其他段不變」不能靠前後兩次跑出來的文字比對，要靠「沒命中的段只解碼一次」來證明（見「測試方式」）。

## 原因

- worker 的 `Engine.run`（`yakuru/live/whisper_worker.py:450–461`）呼叫 `model.transcribe` 時從沒帶過 `initial_prompt`。Whisper 在沒有提示時，中文輸出的字形不固定，有時簡體、有時繁體。
- worker 也不知道這個會話要翻成哪個語言：Node 送給 worker 的 audio 訊息（`yakuru/live-whisper.js:573–579`）只有 language／languages／interim／vod／seg，沒有目標語言。

## 為什麼當初這樣寫

- `git log -S initial_prompt` 查不到任何紀錄；最早定 transcribe 參數的 `plans/imt-lite-m8-twitch.md:103` 列了 `beam_size=1, vad_filter=False, condition_on_previous_text=False, no_speech_threshold=0.6`，沒提到提示詞。為什麼沒帶，查不到原因。
- 這次的量測也說明了為什麼不能直接加：無條件帶提示會把日文、英文帶成中文。

## 做法

### 總覽

1. Node（`live.js`）：會話目標是 zh-TW 時，送音訊時多帶 `{ hant: true }`。
2. `live-whisper.js`：只有 `opts.hant === true` 才在送給 worker 的那一行加 `"hant":true`。
3. worker：最近一塊音訊帶 `hant:true` 時，定稿與暫定列轉完後檢查「結果語言是 zh、而且文字含簡體專用字」，命中就用 `language='zh'`＋`initial_prompt='以下是繁體中文的句子。'` 再轉一次，結果比較好才換掉文字。
4. 結果多一個欄位 `hantRetry`（只有真的重轉過才有），Node 轉給 `live.js` 寫進 log。

### 1. `yakuru/live/whisper_worker.py`

**檔頭協定（4–48 行）**

- 「收」的 audio 說明裡加一條 `hant`（選填，只有 true 算數）：這個會話的目標是繁體中文。切出來的段以最近一塊帶的值為準，不帶＝和以前逐字相同。
- 「吐」的 result 與 interim 加一條 `hantRetry`（選填）：`"used"`＝重轉了而且採用重轉的文字；`"kept"`＝重轉了但不合格、保留原本的文字。沒重轉就沒有這個鍵。
- 寫明：重轉只換 `text`，`language`、`languageProbability`、`hint`、`detected*`、`redetected` 都不動；`whisperMs` 含重轉時間。

**常數（放在 123–130 行那一組後面）**

- `HANT_PROMPT = '以下是繁體中文的句子。'`
- `HANT_LEAKS = ('繁體中文', '以下是')`：提示詞片段。
- `HANT_MAX_PRIOR_MS = 3000`：前面幾次轉文字加起來已經這麼慢，就不重轉（理由同 `REDETECT_MAX_FIRST_MS`：Node 端單段時限 15 秒）。
- `SIMPLIFIED_ONLY = frozenset('这们个…龙')`：從 `yakuru/google-html.js:157–158` 原樣複製那一串字（同一串字、同一行，不拆行，方便測試抽出來比對），註解寫「改這裡要同步改 google-html.js，測試會比對」。

**新增兩個小函式（放在 `transcribe_segment` 前面）**

- `count_simplified(text)`：數文字裡有幾個 `SIMPLIFIED_ONLY` 的字。
- `hant_retry(engine, audio, text, lang, t1, clock)`：回 `(新文字, 'used'|'kept')`，不重轉回 `None`。`t1` 是這一段（或這次暫定）開始轉寫的時間。規則：
  - 不重轉的情況（照這個順序檢查，前面的都不花時間，最後才讀時鐘）：引擎是 Haas（`getattr(engine, 'name', None) == 'haas'`）、`lang != 'zh'`、文字是空的、`count_simplified(text) == 0`、`engine.device != 'cuda'`（**在第一次轉寫回來之後才看**：那次呼叫途中可能已降級到 CPU）、`(clock() - t1) * 1000 >= HANT_MAX_PRIOR_MS`。
  - 沒觸發時不會讀時鐘，所以 `clock()` 的呼叫次數和現在一樣（`test/fixtures/worker_haas_check.py:190` 的假時鐘只給 3 個值）。
  - 重轉：`engine.run(audio, 'zh', prompt=HANT_PROMPT)`。用 `run`、不走 `transcribe`（同既有重轉，出錯不觸發降級 CPU）。丟例外 → `warn('繁體重轉失敗：' + 類別名)`，當成 `'kept'`。
  - 採用條件（全部成立才換）：
    1. 重轉文字去掉頭尾空白後不是空的。
    2. 簡體專用字數比原本少（嚴格小於；可以還剩幾個，比原本少就算進步）。
    3. 不含提示詞片段：`HANT_LEAKS` 裡任何一段出現在重轉文字、卻不在原本文字裡，就不採用（主播自己說了「以下是」不會因此被擋）。
    4. 字數沒有暴增或暴減（必要條件，R2）：只數 `str.isalnum()` 為真的字元（中日文字、英數；標點、空白不算）。設原本 n0 字、重轉 n1 字，要 `max(1, n0 // 2) <= n1 <= n0 * 2 + 2`。下限至少 1，所以只剩標點（「这」→「。」）不會被採用。擋的是 Whisper 帶提示時偶爾出現的重複迴圈或只剩一兩個字；真實命中的兩段（4→3 字、28→30 字）都在範圍內。
- 量測時用的是前三條；第 4 條沒有擋到量測裡的任何一段。

**`Engine.run`（450–461 行）**

- 簽名改成 `run(self, audio, language=None, prompt=None)`。
- 只有 `prompt` 不是 None 時才多傳 `initial_prompt=prompt` 給 `model.transcribe`；沒帶時傳給模型的參數和現在一模一樣（不多一個 `initial_prompt=None`）。
- `Engine.transcribe`（491–505 行）不改：定稿與暫定的第一次照舊走它。

**`transcribe_segment`（551–574 行）**

- 加參數 `hant=False`（放在 `clock` 前面，用關鍵字傳）。
- 在頻道語言重轉（561–570 行）**之後**、算 `whisperMs`（571 行）**之前**：`hant` 為真才以最終的 `out['text']`、`out['language']` 呼叫 `hant_retry(engine, audio, out['text'], out['language'], t1, clock)`（裝置、耗時等條件都在它裡面）。
  - 回 `'used'` → `out['text']` 換成重轉文字；不論 used／kept 都加 `out['hantRetry']`。
- 頻道語言重轉選中 zh 的段（第一次偵測成 en、重轉成 zh 卻是簡體）也會走到這裡，最多解碼三次；`HANT_MAX_PRIOR_MS` 把總時間擋在安全範圍。

**`transcribe_interim`（577–586 行）**

- 加參數 `hant=False`。Whisper 的那條路在拿到結果之後套同一個 `hant_retry`（同樣的裝置與耗時保護，R1：`try_interim` 開始前雖然確認過不是 CPU，但 `engine.transcribe` 途中可能降級）。Haas 不套用。
- 回傳的 `out` 照樣帶 `hantRetry`（有重轉時）；`whisperMs` 在重轉之後才算，含重轉時間（暫定的耗時預算 `InterimPacer` 因此看得到真實耗時）。

**`run_loop`（1051 行起）**

- 1057–1061 那組狀態加 `cur_hant = False`。
- 1185–1190 解析音訊時加 `cur_hant = msg.get('hant') is True`（同 `cur_interim` 的寫法）。
- `transcribe_pieces`（1065 行）裡的呼叫（1076 行）改成 `transcribe_segment(engine, piece, language, languages, hant=cur_hant)`。`cur_hant` 從外層讀（同 `try_interim` 讀 `cur_lang`），**四個 `transcribe_pieces(...)` 呼叫點不改**：既有測試 `test/live-worker.test.js:412–421` 要求每個呼叫點都以 `, cur_lang, cur_langs)` 結尾。
- `try_interim` 的呼叫（1111 行）改成 `transcribe_interim(engine, peek['audio'], cur_lang, clock, hant=cur_hant)`；組 interim 訊息時（1113–1120 行）照 `engine` 的寫法，`r` 有 `hantRetry` 就帶上。
- result 訊息（1085 行）用 `**r` 展開，`hantRetry` 自動帶出，不用另外改。

**`Dumper.save`（231–234 行）**

- 照 `engine` 那一行的寫法：`result` 有 `hantRetry` 才在 `segments.jsonl` 那一行加 `hantRetry`（開發用存檔，方便之後離線比對）。沒有時那一行不變。

### 2. `yakuru/live-whisper.js`

- 檔頭（28–38 行那一段後面）加一條：sendAudio 的第 6 個參數多收 `{ hant: true }`，只有 true 才寫 `hant:true`；worker 的 result／interim 帶 `hantRetry`（`used`／`kept`）時照轉，沒帶就沒有這個鍵。
- `sendAudio`（562–585 行）：579 行之後加 `if (opts && opts.hant === true) msg.hant = true;`。鍵的順序：type、session、seq、sentAt、pcmBase64、[language]、[languages]、[interim]、[vod]、[seg]、[hant]。沒帶時寫出的那一行逐字相同。
- result 事件（289–309 行）：加 `...(msg.hantRetry === 'used' || msg.hantRetry === 'kept' ? { hantRetry: msg.hantRetry } : {})`。其他值、沒帶 → 沒有這個鍵（事件和以前逐字相同）。
- interim 事件（318–326 行）：同上。

### 3. `yakuru/live.js`

- 檔頭在「頻道語言」那條（23–24 行）後面加一條：目標 zh-TW 的會話送音訊時帶 `hant:true`（直播與一般影片都是），worker 對 zh 而含簡體字的段重轉一次；event=sentence、event=interim 多 `hantRetry=used|kept`（有重轉才有）。
- `chunk()`（1006–1010 行）：組 `opts` 時，`s.targetLang === 'zh-TW'` 就多 `hant: true`。
  - vod：`{ vod: true, [seg], [interim], hant: true }`。
  - 直播：有暫定或 hant 才給 opts，例如 `{ interim: true, hant: true }` 或 `{ hant: true }`；兩者都沒有時照舊傳 `null`（`sendAudio` 只收 5 個參數，和以前一模一樣）。
  - 判斷只看 `s.targetLang`（會話開始時就定了），不看翻譯引擎；Haas 的 worker 收到 hant 也不會做事（見 worker 第 1 點）。
- result 處理（541–548 行）：queue 的 job 加 `...(r.hantRetry ? { hantRetry: r.hantRetry } : {})`。
- `langFields`（763 行）：在 `asr=haas` 後面照同樣寫法加 `${job.hantRetry ? ` hantRetry=${job.hantRetry}` : ''}`。三個引擎的 event=sentence 都用這個函式，一次改到。
- 暫定的 log（581 行）：照 `asr=haas` 的寫法加 ` hantRetry=…`（有才加）。
- **不另記新事件**：照現有慣例，附加資訊掛在既有那一行的尾巴（同 `asr=haas`、`waitedMs`）。log 不含文字，只有 used／kept。
- `/poll` 的回應不加任何欄位（腳本不需要知道；`PLAIN_ITEM_KEYS` 這類測試照舊）。

### 4. 不改的

- `yakuru/google-html.js`：不改、不多匯出；測試直接讀原始碼抽出字表比對。
- 腳本 `userscript/translate.user.js`、`liveNearSame`：不動。
- `HaasEngine`：不動。
- `test-fixtures/fake-whisper.js`：見「測試方式」第 4 點，只加一小段讓它能回 `hantRetry`。

## 訊息格式（前後對照）

| 情況 | Node → worker 的 audio | worker → Node 的 result／interim |
|---|---|---|
| 目標不是 zh-TW | 逐字不變 | 逐字不變 |
| 目標 zh-TW、這段不是 zh 或沒有簡體字 | 多 `"hant":true` | 逐字不變（沒有 `hantRetry`） |
| 目標 zh-TW、zh 且含簡體、重轉合格 | 多 `"hant":true` | `text` 換成重轉的文字，多 `"hantRetry":"used"` |
| 同上、重轉不合格或失敗 | 多 `"hant":true` | `text` 不變，多 `"hantRetry":"kept"` |
| 目標 zh-TW、第一次轉寫回來時在 CPU 上（含途中降級）或已花 ≥ 3 秒 | 多 `"hant":true` | 逐字不變（CPU 不重轉） |

## 測試方式

這台機器有 `%LOCALAPPDATA%\Yakuru\whisper-venv`，worker 的測試不會被略過。

### 1. 新 fixture `yakuru/test/fixtures/worker_hant_check.py`（照 `worker_redetect_check.py` 的寫法）

- 載入真的 `whisper_worker.py`，換上假模型。假模型的 `transcribe(audio, language=None, **kw)` 記下每次呼叫的 `(language, kw)`，依 `(language, 有沒有 initial_prompt)` 回預先寫好的結果。
- 用真的 `Engine`（`eng.model = 假模型`）跑 `transcribe_segment` 與 `transcribe_interim`，結果印成一行 JSON。
- 情況：
  - `zh` 含簡體 → 重轉一次，第二次呼叫是 `language='zh'`、`initial_prompt=HANT_PROMPT`；文字換成繁體、`hantRetry:'used'`；`language`／`hint`／`detected*`／`redetected` 不變；`whisperMs` 含重轉時間。
  - `zh` 不含簡體 → 不重轉，只呼叫一次。
  - `ja`、`en`（文字裡就算有簡體字，例如英文段夾「那个」）→ 不重轉。
  - 沒帶 hant → 呼叫一次，傳給模型的參數**逐字**是 `{language, beam_size:1, vad_filter:False, condition_on_previous_text:False, no_speech_threshold:0.6}`，沒有 `initial_prompt` 鍵；結果沒有 `hantRetry` 鍵。
  - 重轉較差 → 保留原文字、`hantRetry:'kept'`：重轉空字串、簡體字沒變少、帶出「以下是繁體中文」、重轉丟例外、字數暴減與重複暴增、**只剩標點**（單字原文「这」→「。」、較長原文「就在这里说话」→「。。」，R2）。
  - 原本文字就有「以下是」→ 重轉也有「以下是」照樣採用。
  - CPU、前面已經 ≥ 3000 ms → 定稿不重轉。
  - **轉寫途中降級（R1）**：假的 `Engine.transcribe` 在回傳前把 `device` 改成 `'cpu'`、回簡體 zh → 定稿和暫定都沒有帶提示的呼叫、沒有 `hantRetry`。暫定前面已經 ≥ 3000 ms 也不重轉。
  - 頻道語言重轉選中 zh：第一次 en 低信心、清單 `['zh']`、重轉成 zh 但含簡體 → 第三次呼叫是 zh＋提示；結果 `redetected:true`、`hantRetry:'used'`。
  - Haas 引擎（`name='haas'`）帶 hant → 不重轉。
  - `transcribe_interim`：zh 含簡體 → 重轉、帶 `hantRetry`；沒帶 hant → 呼叫逐字不變。
  - `count_simplified` 的幾個例子（「就在这里」＝1、「後里台」＝0）。

### 2. `yakuru/test/fixtures/worker_interim_check.py`（主迴圈接線）

- 1. 235 行的 `tagged_interim` 改成收 `**kw` 並原樣轉給原函式（不然新加的 `hant=` 關鍵字會讓既有的暫定測試全部失敗）。
- 2. 加一個假引擎變體：回 zh 簡體、`run` 收 `prompt` 並記錄。用 `run_loop` 跑兩組：
  - 音訊帶 `hant:true`：定稿與暫定都帶 `hantRetry:'used'`、文字是繁體。
  - 同樣的音訊不帶 `hant`：沒有任何帶提示的呼叫，result／interim 的鍵和現在一樣。

### 3. `yakuru/test/live-worker.test.js`

- 讀上面兩個 fixture 的結果逐項斷言。
- **字表一致**（不需要 venv，不會略過）：從 `google-html.js` 抽出 `SIMPLIFIED_ONLY = new Set(Array.from(\n  '…'))` 的字串，從 `whisper_worker.py` 抽出 `SIMPLIFIED_ONLY = frozenset('…')` 的字串。兩者轉成字元集合要相同、長度要相同（沒有重複字）。
- 協定寫在檔頭：`hant（選填`、`hantRetry`。

### 4. `yakuru/test/live-whisper.test.js`

- `sendAudio` 的 `{ hant: true }` 才多 `hant:true`；`{ hant: 'yes' }`、`{ hant: false }`、不帶 → 沒有這個鍵。沒帶時那一行逐字相同（用 `FAKE_WHISPER_RAW_LOG`，同 842 行那一則）。和 interim／vod／seg 一起帶時鍵的順序如上。
- result／interim 帶 `hantRetry`：`fake-whisper.js` 加一小段——音訊帶 `hant:true` 而且文字含 `HANS`（測試用的記號）時，result／interim 多 `hantRetry:'used'`；文字含 `HANSKEEP` 時是 `'kept'`、含 `HANSBAD` 時吐不合法的 `'yes'`。斷言 manager 轉出的事件有 `hantRetry`；別的值（例如 fake 吐 `'yes'`）不轉；沒帶時事件的鍵和以前一樣。

### 5. `yakuru/test/live-interim.test.js`、`yakuru/test/live-vod.test.js`

- 新增：
  - 目標 zh-TW → `sendAudio` 第 6 個參數有 `hant: true`。直播沒開暫定時就是 `{ hant: true }`，開了是 `{ interim: true, hant: true }`。
  - 目標 zh-CN、en、ja → 沒有 `hant`；沒開暫定時照舊 5 個參數。
  - vod＋zh-TW → `{ vod: true, seg, hant: true }`。
  - result 帶 `hantRetry:'used'` → log 的 event=sentence 有 ` hantRetry=used`；沒帶 → 那一行和以前一樣。暫定同理（event=interim）。
- **要跟著改的既有斷言**（預設設定的目標是 zh-TW，`yakuru/config.js:80`，所以以下幾則會多出 hant）：
  - `live-interim.test.js:127`、`:144`（「相容：參數和以前一樣 5 個」）：開始會話時明確帶 `targetLang: 'en'`，讓這兩則繼續鎖住「沒有額外參數」。
  - `live-interim.test.js:167`：期望值改成 `{ interim: true, hant: true }`。
  - `live-vod.test.js:117`（直播會話 5 個參數）：同上，帶 `targetLang: 'en'`。
  - `live-vod.test.js:148`：期望值改成 `[{ vod: true, seg: 4, hant: true }, { vod: true, hant: true }]`。
  - `live.test.js` 的假 whisper（27–28 行）只記前 5 個參數，不受影響、不改。

### 6. 真實樣本離線重放（實作後做，腳本放 scratchpad，不進 git）

- 新腳本 `C:\Users\micke\AppData\Local\Temp\claude\s\442189791518\scratchpad\whisper-hant\replay_hant.py`，沿用 `bench_live.py` 載模型的方式（本機快取、`HF_HUB_OFFLINE=1`、不下載），載入 **worktree 裡**的 `whisper_worker.py`。用 venv 的 python 完整路徑、帶 `-I -B` 執行。
- **函式層**：133 段各跑 `transcribe_segment(engine, audio, None, langs, hant=True)`，`langs` 分 `[]` 與 `['zh']` 兩輪；同時包一層 `engine.run` 記錄每次呼叫的 language／prompt。檢查：
  - 命中的就是那 2 段（或因 Whisper 本身不穩而多少一段；逐段列出），`hantRetry` 是 used、文字是繁體、沒有提示詞。
  - 沒命中的段：每一段都沒有帶提示的呼叫（呼叫次數 1 次，有頻道語言重轉的是 2 次）——這就證明它們的文字和不帶 hant 時走的是同一條路。
  - 再跑一輪 `transcribe_interim(…, hant=True)` 看暫定的路徑。
  - 記下命中段多出來的毫秒數。
- **協定層**：用 venv python 啟動 worktree 的 worker（自己的行程，`--model-dir` 指到受管模型資料夾），把 2 段命中的 wav 和幾段日文、英文、繁體中文的 wav 切成 0.5 秒一塊，以 audio 訊息送進去（`sentAt` 用當下時間、帶 `hant:true`，每段後面接 1 秒靜音），讀 result 確認 `hantRetry` 只出現在命中的段。送 shutdown 結束，只停自己啟動的這一個行程。
- 不碰 8787 埠的伺服器和 llama-server。

### 7. 全套與 Edge

- `yakuru` 資料夾跑 `npm test`（`node --test test/*.test.js`）全過。
- Edge 驗收（主對話安排）：在使用者的 Edge 開台灣中文直播，目標 zh-TW，看直播字幕的原文行、譯文行、暫定列都正常顯示（截圖逐張看）。伺服器 log 有命中時會看到 `hantRetry=used`。簡體輸出本來就少（約 4%），Edge 上不一定剛好遇到；遇不到時，「簡體變繁體」這件事只有第 6 點的離線重放證明，回報要分開寫。

## 版本

- **程式 0.16.10 → 0.16.11**：只改 `yakuru/package.json` 的 `version`（直接手改，不用 `npm version`）。
- 查過：程式版本的字面值只有 `package.json` 一處（`git grep -F 0.16.10` 在 plans、docs 以外只有它）。最近只升程式版本、腳本不變的 commit（c4706f5、8eb765a、5b89a40）在版本這件事上也都只改 `package.json`（測試沒有程式版本的樣本要順移）。
- **腳本不變**（仍 0.15.65）：`@version`、`const VERSION`、測試裡的腳本版本樣本都不動。外殼 `SHELL_VERSION` 不動。README 不用改（版本號碼一節沒有寫死程式版本）。

## 不做什麼

- 不動腳本（`liveNearSame` 照舊讓簡繁不同顯示兩行），不升腳本版本。
- 不做 zh-CN（目標簡中時轉出繁體）、不做粵語（yue）。
- 不做「偵測到 zh 就一律帶提示」（F）：改字太多。
- 不處理「被判成 en 或 ja、文字裡夾簡體」的段（量測裡有一段 `And... ...那个...` 被判成 en；正式流程靠頻道語言重轉變成 zh 後才會走到這次的重轉）。
- Haas 引擎不動（只出日文）。
- CPU 上（含轉寫途中降級到 CPU）不重轉，定稿與暫定都是。
- 不在伺服器做簡繁轉換表（不加轉換套件、不自己寫字對字轉換）；只靠 Whisper 自己再轉一次。
- 設定頁不加開關。

## 風險

- **重轉那段可能掉字或改字**：例「就在这里 → 在這裡。」少了「就」。量測只有 2 段命中，樣本少；第 4 條字數檢查只擋得住極端情況。
- **多一點延遲**：每命中一次多約 190 ms。只在 cuda 上、前面花不到 3 秒時才做；暫定列每次命中也多約 190 ms，同一句講話中的每次暫定都可能命中，可能讓暫定的耗時預算（Whisper 450 ms）超標、間隔變長或暫停 5 秒。暫定在定稿之前，所以不影響定稿的正確性。
- **Whisper 本身不穩**：同一段重跑可能不同。重轉結果也一樣，偶爾重轉了反而沒變少（就會是 `kept`，保留原本的）。
- **簡體專用字表不完整**：只收「只有簡體才會出現」的常用字，兩岸共用字（后、里、台等）不算。含簡體但都不在表裡的段不會命中，照舊顯示簡體。
- **重轉的提示詞外洩**：量測沒看到；以第 3 條擋，擋到時保留原本的文字。
- **兩份字表分家**：用測試比對擋住。

## 涉及檔案與估計行數

| 檔案 | 改什麼 | 估計 |
|---|---|---|
| `yakuru/live/whisper_worker.py` | 檔頭協定；常數與字表；`count_simplified`、`hant_retry`；`Engine.run` 的 prompt；`transcribe_segment`／`transcribe_interim` 的 hant；`run_loop` 的 `cur_hant`；Dumper 一行 | +60／−4 |
| `yakuru/live-whisper.js` | 檔頭；`sendAudio` 一行；result、interim 各一行 | +5 |
| `yakuru/live.js` | 檔頭；`chunk()` 的 opts；job 帶 hantRetry；`langFields`；暫定 log | +8／−2 |
| `yakuru/package.json` | 0.16.10 → 0.16.11 | ±1 |
| `yakuru/test-fixtures/fake-whisper.js` | `HANS`／`HANSKEEP`／`HANSBAD` 記號回 hantRetry | +6 |
| `yakuru/test/fixtures/worker_hant_check.py`（新） | 假模型與各情況 | +120 |
| `yakuru/test/fixtures/worker_interim_check.py` | `tagged_interim` 收 `**kw`；主迴圈 hant 兩組 | +35／−2 |
| `yakuru/test/live-worker.test.js` | hant 各情況、字表一致、檔頭協定 | +80 |
| `yakuru/test/live-whisper.test.js` | hant 寫出、hantRetry 轉發 | +40 |
| `yakuru/test/live-interim.test.js` | zh-TW 才帶、log；改 127／144／167 行 | +40／−4 |
| `yakuru/test/live-vod.test.js` | vod＋zh-TW；改 117／148 行 | +10／−3 |

合計：程式約 +80 行，測試約 +330 行。

## 順序

1. 先寫測試（fixture、各 test 檔），確認新的斷言會失敗、既有的照過。
2. worker → `live-whisper.js` → `live.js`。
3. 版本。
4. `npm test` 全套。
5. 離線重放（函式層、協定層）。
6. 送審 diff；Edge 驗收由主對話安排。

## 計畫審查紀錄

- Codex plan-review 1 次（needs-attention），2 條全採納，寫在開頭「審查後修訂」：R1 暫定列在第一次轉寫回來後也確認 cuda 與耗時；R2 字數檢查改成必要條件、至少 1 個文字或英數字元。
