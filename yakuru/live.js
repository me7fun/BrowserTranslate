'use strict';
// 直播字幕（Twitch 即時語音翻譯）的會話協調層：/translate/live/start｜chunk｜poll｜stop 的邏輯本體。
//
// 流程：腳本每約 0.5–1 秒送一塊 16 kHz 單聲道 16-bit PCM（不切句）→ live-whisper.js 交給常駐 Whisper worker
//   （worker 用 Silero VAD 切句、轉文字）→ 每句文字依序交給 live-claude.js 的常駐隔離 claude 翻譯 → 放進會話的結果清單，
//   腳本用短輪詢（/poll，waitMs 預設 0）領取。不用號碼牌表（tickets.js），也不寫翻譯紀錄（history）。
//
// 會話規則：
// - 同時只有一個活躍會話。新的 /start 取代舊的（舊會話作廢，舊分頁之後的請求收到 409 SESSION_REPLACED）。
// - 停止（/stop）、停用（live.enabled=false：/chunk、/poll 回 403 並作廢；PUT 設定時立刻作廢）、過期（ttlMs 沒有任何請求）、
//   被取代 → 一律作廢：worker 立刻丟掉該會話的緩衝與未處理音訊（reset）、claude 在途的那句殺樹取消、待翻的句子清空。
//   Whisper 回來的結果、寫進 claude stdin 之前、claude 回來之後都重新確認會話仍有效，作廢會話的晚到結果直接丟棄。
// - /start 不等隔離自檢與模型載入：回 { sessionId, state }，state 是 isolation-check｜loading｜standby｜ready｜error（另附 errorCode）。
//   state 不是 ready 時 /chunk 回 202 { accepted:false }（音訊不收、不堆）。standby＝worker 閒置釋放了，下一塊音訊會重新載入。
// - 結果清單只留最近 maxItems 筆；每筆有遞增的 id（完成順序），/poll 用 after（上次拿到的 cursor）領新的。
// - 待翻的句子最多 claudeBacklog（4）句，超過丟最舊的（那一筆以 error:'LIVE_DROPPED' 回報，原文保留）。
// - 預熱：隔離自檢通過後立刻請 live-claude.js 暖機（第一句不用等 claude 啟動）。
// - 語言：預設每段都不帶語言提示，讓 Whisper 自動偵測（LANGUAGE_LOCK_ENABLED＝false）。
//   真機發現廣告或歌曲的語言會讓會話誤固定，之後主播說別的語言時被強制以錯的語言解碼、譯文跟著亂；
//   固定每句只省約 0.14 秒，不值得，所以預設關。固定邏輯保留在開關後面（見 updateLanguage）：
//   最近 2 段「沒帶提示」的高信心偵測一致就固定（之後的音訊帶 language 給 worker）；
//   固定期間每 5 段抽 1 段不帶提示獨立偵測，決定維持、改語言或解除。
// - 頻道語言（0.11.2）：/chunk 可帶 languages（腳本由頻道標籤推得，白名單 zh｜yue｜ja｜en｜ko、最多 3 個），原樣放進 worker 的
//   audio 訊息；worker 偵測到清單外的語言且低信心時改用清單內的語言重轉。event=sentence 記 lang／detectLang／detectProb／redetected。
// - 目標繁中（plans/yakuru-live-hant-retry.md）：會話目標是 zh-TW 時（直播與一般影片都是）送音訊多帶 { hant: true }，worker 對
//   「語言 zh 而且含簡體專用字」的段以 zh＋提示詞重轉一次（定稿與暫定）。重轉過的段 event=sentence、event=interim 多
//   hantRetry=used|kept（不含文字）；/poll 回應不變。其他目標語言送給 worker 的那一行和以前逐字相同。
// - 短的外語段（dropOffLang，預設開）：只有音樂／雜音的短段常被 Whisper 認成別的語言（You、Bye.、É isso）。會話的「主要語言」＝
//   最近 6 段夠長（≥ 2 秒）且有文字的段落裡同一語言佔 4 段以上；有主要語言時，短於 2 秒、語言不是主要語言、不是帶提示轉的、
//   也不在頻道語言清單裡的段落直接丟掉（不翻、不出字幕），只記 event=drop-offlang（不含文字）。夠長的外語段照常處理（可能真的換語言）。
//   講者改用另一種語言、但句句都短於 2 秒時不能一直丟：連續 3 段短段都是同一種外語（中間沒有任何沒被丟的段，也沒有空結果）→ 從第 3 段起
//   當成真的換語言——不丟、算進主要語言的統計（記 event=offlang-switch），視窗裡原本的語言不足 4 段後就不再過濾。
//   雜音段的語言通常每段不同、又夾在主要語言的句子之間，湊不到連續 3 段；代價是純音樂連出 3 段同語言的幻聽時第 3 段會出字幕。
//   暫定字幕也套同一個判斷（offLangInterim）：會被丟的短外語暫定不顯示、不送暫定翻譯，只記 event=interim-offlang（不含文字）；
//   但只判斷、不計入統計（同一句的暫定會來很多次，主要語言與連續外語的計數只由定稿決定）。「再一段就算換語言」的那種暫定照顯示；
//   語言固定中（暫定帶提示強制解碼）、Haas 的暫定不過濾。
// - 辨識引擎（plans/imt-lite-live-haas.md）：live.asrEngine＝whisper（預設）｜haas（使用者自己執行的 speech.cpp，只有日文）。
//   由 live-whisper.js 依設定啟動同一個 worker；這裡只看每筆結果是哪個引擎產生的（結果帶 engine:'haas'，沒有＝Whisper）。
//   - Haas 不做語言辨識（結果一律 ja、機率 1）：它的結果直接略過上面三項語言機制——不算進語言固定、不算進「主要語言」的統計、
//     也不會被當成短的外語段丟掉；Haas 沒開、找不到模型、連續失敗 → Whisper 管理器停在 error（HAAS_UNAVAILABLE／HAAS_MODEL_MISSING），
//     會話的 state 跟著是 error＋該代碼，**不自動改用 Whisper**（使用者決定）；使用者重新按開始才重試。
//   - 不依頻道語言自動換引擎（使用者決定：照設定走，非日文直播選 Haas 會得到亂七八糟的日文）；Haas 的短雜字不過濾（使用者決定）。
//   - 引擎一換（設定改了；或同一個會話接連收到不同引擎產生的結果）就清掉這個會話的語言狀態（語言固定、主要語言統計、連續外語計數）：
//     兩個引擎的語言資訊不能混用——Whisper 累積的非日文主要語言會讓切回來之後的統計失真，Haas 的 ja 也不能算進 Whisper 的統計。
//   - event=sentence：只有 Haas 產生的句子多 asr=haas（Whisper 的那一行和以前一樣）。
//
// - 翻譯引擎（快速模式，plans/imt-lite-live-fast.md 修訂 1）：會話建立時讀 live.engine 並固定在會話上。
//   claude：照上面（隔離自檢＋常駐 claude）。plamo：本機 PLaMo 3 2B（live-plamo.js 的 llama-server），不等也不碰 Claude 隔離自檢，
//   就緒＝Whisper ready＋llama-server ready；目標語言 PLaMo 不支援 → 會話錯誤 PLAMO_LANG_UNSUPPORTED。
//   llama-server 載入失敗／崩潰＝這個會話的終止性錯誤（不自動改用 Claude，免得使用者不知情地用掉額度）；
//   單句翻譯失敗（逾時、空白、截斷，已在 live-plamo.js 不帶上下文重試過）→ 這句顯示原文、記 log，不擋後面的句子。
//   Claude Code 沒裝／沒登入（plans/yakuru-claude-onboarding.md）：server.js 在會話開始時判斷，start(body, ctx) 的 ctx.engine
//   ＝'plamo'（本機模型可用 → 這次會話改用 PLaMo，回應多 fallback:'plamo'）；沒有替代引擎時 ctx.ensureIsolation 直接丟
//   CLAUDE_NOT_FOUND／CLAUDE_NOT_LOGGED_IN，會話錯誤碼保留這兩個（ctx.claudeCodes＝腳本認得；舊腳本照舊 ISOLATION_CHECK_FAILED）。
//   會話中途 Claude 才回報沒登入（暖機或某一句）→ 認得的腳本：這個會話以 CLAUDE_NOT_LOGGED_IN 結束（不中途換引擎）；
//   舊腳本：那一句照舊 CLAUDE_EXIT_ERROR。
// - Google 翻譯引擎（live.engine＝'google'，plans/yakuru-google-all-tasks.md 3.5）：使用者自己選的才用（Claude 不能用時的備援不會換成 Google）。
//   不等也不碰 Claude 隔離自檢、不暖機、不碰 PLaMo；就緒＝Whisper 的狀態。翻譯交給 server.js 的 googleTranslator（deps.google），
//   一次只有一批在途：在途或等間隔時新來的句子留在待翻佇列（上限 claudeBacklog），下一輪整個佇列併成一批送（google-text.js 的
//   translatePlain，urgent、期限 googleTimeoutMs）；批與批之間至少隔 googleMinGapMs（批的間隔，不是 HTTP 請求的間隔）。
//   先過濾語氣詞（reason noise）與「Whisper 判的語言就是目標語言」（reason target-lang，zh → zh-TW 例外照送）。
//   單句譯文空白 → dst＝原文；整批失敗（GOOGLE_*、TIMEOUT、QUEUE_FULL，或句子全部空白）→ 這批每一句 dst＝原文（不帶 error），
//   連續失敗數＋1（有任何一句翻出來就歸零）；連續 GOOGLE_FAIL_LIMIT 批失敗、或收到 GOOGLE_RATE_LIMITED → 會話以最後一次的 GOOGLE_* 碼結束
//   （最後一次不是 GOOGLE_* 就用 GOOGLE_UNAVAILABLE：腳本遇到 TIMEOUT 會自動重開），不改用 Claude 或 PLaMo。
//   會話作廢時中止在途的批（s.googleAbort；排隊等 Google 名額的也不送）並清掉間隔計時。暫定字幕只出原文（同 Claude）。
//   log：event=sentence engine=google result=… googleMs=… batch=<句數> googleReqs=<送主端點＋免費端點的塊數>，不含文字。
// - 每一句的實際引擎（plans/yakuru-engine-hint.md H1）：真的翻出來的項目（不是略過、不是失敗、不是退回原文）在內部記下這句實際用的引擎
//   （Claude＝live-claude.js 翻這句時真正用的模型 opus｜sonnet｜haiku；快速模式＝plamo；Google＝google）。/poll 只在
//   server.js 說這個請求的腳本認得（poll 的 opts.engine）時才把 engine 放進項目；其他請求的項目和以前逐字相同。
// - Whisper 的釋放（修訂 2、4）：以「目前使用它的會話」計數；沒有會話在用時倒數 live.releaseAfterSec 秒（預設 300，0＝立即）後停掉，
//   倒數期間有會話又用到就取消（廣告、換台馬上重開不必重載）。設定頁可「立即釋放」（releaseWhisperNow：沒有會話在用才停、清掉倒數；
//   狀態見 whisperStatus，經 /api/status 的 whisper 欄位給設定頁）。
// - llama-server（快速模式）不歸直播字幕管：行程由 server.js 持有的 plamo-host.js 依「想用 PLaMo 的功能集合」載入／常駐／倒數釋放，
//   live.js 只借用（翻句子、看狀態）。快速模式的會話開始時 plamoHost.hold('live')、結束時 release('live')（倒數到期時還有會話在用就等它結束），
//   並在會話開始時叫一次 ensureStarted（崩潰後的重試點之一）。會話開始結束不會載入或停掉它。
//   Whisper 原本「ready 且 idleMs 沒有音訊」的閒置釋放照留，先到先釋放；停掉後的重新啟動由各管理器序列化（舊行程結束才 spawn）。
//
// - 暫定字幕（plans/imt-lite-live-interim.md 包 4、修訂 2）：會話開始時 /start 帶 interim:true（腳本宣告支援）而且 live.interim 開著
//   才啟用（s.interimEnabled，固定在會話上）；沒啟用時送給 worker 的參數、/poll 的回應和以前逐字相同。啟用時：
//   - /chunk 叫 worker 做暫定（sendAudio 的 { interim: true }）。worker 的暫定 → s.interim（同時只有一句：進行中的那句）。
//   - 語段編號：worker 的 uttId 只在同一個 worker 行程內不重複，所以以 (spawn, uttId) 對應成會話內單調的編號（第一次看到的組合
//     給下一個號碼）；比最後一句定稿的編號舊的暫定不收。worker 重啟（狀態離開 ready）時舊暫定當場清掉。
//   - /poll 每次都帶 interimRev（暫定每變一次加一；清空也加一）與 interim（沒有＝null）；請求帶 interimRev，伺服器只在
//     s.interimRev 比它新時提早喚醒長輪詢（清空之後不會一直立刻返回）。定稿項目多帶 uttId 與送出時間（firstSentAt／lastSentAt，
//     worker 轉來的 sendAudio 時間，Date.now() 的時鐘）、waitedMs。同一句（或更舊）的定稿放進結果清單的同一拍清掉暫定。
//   - Claude 引擎：暫定只出原文（dst 空），絕不呼叫 claude。快速模式：沒有定稿在排隊或翻譯時才送 PLaMo 暫定翻譯（同時最多一筆，
//     新的暫定或定稿一到就取消在途那筆）；同一句等新譯文時保留上一版 dst，換句清空。
//   - 定稿送去翻譯前，同一句的暫定原文先換成定稿原文。丟掉的定稿（空白、短外語段、backlog）也照「同一句或更舊才清」的規則。
//   - /start 另收 metrics:true（開發用，tools/live-bench.js）：沒啟用暫定也讓定稿項目帶 uttId、送出時間、waitedMs（不帶 interim）；
//     快速模式的定稿項目另帶 reused（沿用了暫定的譯文，plans/imt-lite-plamo-quality.md 第 2 樣）與 plamoMs——只有明確帶 metrics:true
//     的會話才有（s.bench），腳本開暫定時不會收到。沿用時 event=sentence 多 reused=1。
//   log：event=interim（毫秒數、字數以外不含文字）；event=sentence 多 waitedMs（worker 有給時）；session-end 多 interims（啟用時）。
//
// - YouTube 一般影片（plans/imt-lite-vod-speech.md 包 3、修訂 1）：/start 帶 mode:'vod' 的會話（s.mode；不帶或 'live'＝直播，
//   其他值 400）。只有 vod 會話的 /start 回應多 mode:'vod'（腳本靠它知道伺服器支援）、session-start 的 log 多 mode=vod。vod 會話的差異：
//   - /chunk 選填 seg（腳本的段號，非負整數）：sendAudio 多帶 { vod: true, seg }——worker 不因落後丟音訊、換段先切斷。
//   - /poll 選填 flushSeg：叫 worker 把第 flushSeg 段進行中的語音切成一段（whisper.flush）；寫出了才回 flushed:<段號>（腳本沒收到就下次再帶）。
//   - 項目帶 span（這句在音訊裡的位置，worker 給的）：譯好、翻譯失敗、待翻溢出（LIVE_DROPPED）、辨識錯誤都帶。
//   - /poll 帶 settled:{seq, ms}＝「這個位置之前的音訊都已經有結果」：worker 回報的位置（它之前的段都已送出結果或當靜音丟掉）
//     與「還在翻譯或排隊的最早一句的 span 起點」較早的那個；worker 還沒回報就不帶。暫定（啟用時）多帶 startSeq（語段第一塊）。
//   - worker 重啟過（狀態離開 ready）→ /poll 帶 resetSeq＝那時下一個 seq：之前送出還沒定案的塊都不可靠（緩衝已丟），
//     新 worker 回報的 settled 只能定案 resetSeq 以後的塊（腳本據此撤回）。由狀態事件記下，兩次取件之間重啟完成也不會漏。
//   直播會話不帶 mode、seg、flushSeg、span、settled、flushed、startSeq、resetSeq 任何一個：請求照舊、回應與 worker 的輸入逐字相同。
//
// 隱私：音訊只在記憶體；log 只印事件、毫秒數、位元組數、裝置、錯誤代碼與 token 數，不印原文、譯文、PCM、sessionId、通行碼。
// 對外錯誤一律是固定代碼＋固定訊息的 HttpError。

const crypto = require('node:crypto');
const fs = require('node:fs');
const { EventEmitter } = require('node:events');

const { HttpError } = require('./security');
const { TARGET_LANGS } = require('./config');
const { resolvePythonPath } = require('./live-whisper');
const { PLAMO_TARGETS, plamoAvailability } = require('./live-plamo');
const { isFillerOnly } = require('./plamo-check');
const { translatePlain, sameLanguage } = require('./google-text');

// 沒有注入 PLaMo 管理器時的替身（舊的呼叫端與測試）：快速模式一律 PLAMO_MISSING
function missingPlamo() {
  return {
    events: new EventEmitter(),
    getStatus: () => ({ state: 'error', errorCode: 'PLAMO_MISSING' }),
    ensureStarted: () => ({ state: 'error', errorCode: 'PLAMO_MISSING' }),
    stop: () => {},
    reset: () => {},
    translate: () => Promise.reject(Object.assign(new Error('PLAMO_MISSING'), { code: 'PLAMO_MISSING' })),
    close: async () => {},
    availability: (cfg) => plamoAvailability(cfg),
  };
}

const SAMPLE_RATE = 16000;
const MIN_CHUNK_BYTES = 320;                 // 10 ms
const MAX_CHUNK_BYTES = 2 * SAMPLE_RATE * 2; // 2 秒
const MAX_CHUNK_B64 = Math.ceil(MAX_CHUNK_BYTES / 3) * 4;
const SESSION_ID_RE = /^[0-9a-f]{32}$/;
const B64_RE = /^[A-Za-z0-9+/]*={0,2}$/;
const MAX_SEQ = 2 ** 31 - 1;
const LANGUAGE_LOCK_ENABLED = false; // 語言固定開關（預設關；理由見檔頭）
const LANG_CONFIDENCE = 0.7;     // 獨立偵測的語言機率至少這麼高才算數
const LANG_PROBE_EVERY = 5;      // 固定期間每 5 段抽 1 段不帶提示、獨立偵測
const LANG_PROBE_FAILS = 3;      // 抽查連續這麼多次無法確認（空結果／低信心）就解除固定
const OFFLANG_MAX_MS = 2000;     // 短於這個長度、又被認成非主要語言的段落丟掉（見檔頭「短的外語段」）
const OFFLANG_WINDOW = 6;        // 主要語言看最近幾段「夠長且有文字」的段落
const OFFLANG_MIN_SAME = 4;      // 其中同一語言至少這麼多段才算有主要語言
const OFFLANG_RUN = 3;           // 連續這麼多段短段都是同一種外語 → 當成真的換語言（這段起不丟、算進統計）
const LIVE_LANGUAGES = Object.freeze(['zh', 'yue', 'ja', 'en', 'ko']); // /chunk 的 languages 白名單（＝腳本標籤對照表的輸出）
const MAX_LANGUAGES = 3;
const MAX_UTT_MAP = 64;          // (spawn, uttId) → 會話內編號的對照表最多留這麼多筆（只需要最近幾句：舊的定稿早就回來了）

const DEFAULT_LIMITS = Object.freeze({
  ttlMs: 30000,
  sweepMs: 5000,
  tombstoneMs: 120000,
  maxItems: 16,
  maxPollWaitMs: 1500,
  claudeBacklog: 4,                // 待翻上限：claude 忙時連來幾句短句也不會把已排隊的句子擠掉（超過才丟最舊）
  languageLock: LANGUAGE_LOCK_ENABLED, // 測試可覆寫成 true 來驗固定邏輯
  dropOffLang: true,               // 丟掉短的外語段（見檔頭）；測試可覆寫成 false
  releaseWaitMs: 5000,             // 設定頁「立即釋放」等 Whisper 行程確認結束的上限（逾時回 stopping）
  // Google 引擎（見檔頭）：批與批之間的最小間隔、一批的期限。間隔來源：動手前量測（plans/yakuru-google-all-tasks.md「步驟 0 量測結果」）
  // 兩個端點每 0.5 秒 1 句連續 1 分鐘都沒有 429／403，照計畫預設 500 ms
  googleMinGapMs: 500,
  googleTimeoutMs: 8000,
});
const GOOGLE_FAIL_LIMIT = 3;      // 連續這麼多批失敗就結束 Google 會話（D2）

const ERRORS = Object.freeze({
  FEATURE_DISABLED: [403, '直播字幕已在設定裡關閉'],
  SESSION_NOT_FOUND: [404, '找不到這個直播字幕會話（可能已停止、過期，或伺服器重新啟動過）'],
  SESSION_REPLACED: [409, '直播字幕已在別的分頁開始，這個分頁的會話已結束'],
  SHUTTING_DOWN: [503, '伺服器正在關閉，不再接受翻譯'],
  PAYLOAD_TOO_LARGE: [413, `音訊塊超過 ${MAX_CHUNK_BYTES / (SAMPLE_RATE * 2)} 秒上限`],
  COMPONENT_MAINTENANCE: [503, '正在安裝或移除元件，請稍後再試'],
});
const httpError = (code) => new HttpError(ERRORS[code][0], code, ERRORS[code][1]);
const invalid = (message) => new HttpError(400, 'INVALID_REQUEST', message);
const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const ts = () => new Date().toISOString();
const defaultLog = { info: (...a) => console.log(...a), warn: (...a) => console.warn(...a) };

function validateSessionId(body) {
  if (!isPlainObject(body)) throw invalid('請求內容必須是 JSON 物件');
  if (typeof body.sessionId !== 'string' || !SESSION_ID_RE.test(body.sessionId)) throw invalid('sessionId 不是合法的會話編號');
  return body.sessionId;
}

function validateStartBody(body, cfg) {
  if (body === undefined) body = {};
  if (!isPlainObject(body)) throw invalid('請求內容必須是 JSON 物件');
  const lang = body.targetLang === undefined || body.targetLang === null ? cfg.general.targetLang : body.targetLang;
  if (!TARGET_LANGS.includes(lang)) throw invalid(`targetLang 必須是下列其中之一：${TARGET_LANGS.join('、')}`);
  // interim（選填）：腳本支援暫定字幕；metrics（選填，開發用）：定稿項目帶語段編號與送出時間
  for (const k of ['interim', 'metrics']) {
    if (body[k] !== undefined && typeof body[k] !== 'boolean') throw invalid(`${k} 必須是布林值`);
  }
  // mode（選填）：live（預設）｜vod（YouTube 一般影片，見檔頭）
  if (body.mode !== undefined && body.mode !== 'live' && body.mode !== 'vod') throw invalid('mode 必須是 live 或 vod');
  return { targetLang: lang, interim: body.interim === true, metrics: body.metrics === true, mode: body.mode === 'vod' ? 'vod' : 'live' };
}

// 選填的非負整數欄位（seg、flushSeg）：沒帶回 undefined，不合法 400
function optionalIndex(body, k) {
  if (body[k] === undefined) return undefined;
  if (!Number.isInteger(body[k]) || body[k] < 0 || body[k] > MAX_SEQ) throw invalid(`${k} 必須是非負整數`);
  return body[k];
}

// languages（選填）：腳本由頻道標籤推得的語言代碼，只收對照表會產生的（LIVE_LANGUAGES）、去重、最多 3 個；空陣列＝沒帶。
function validateLanguages(v) {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v) || v.length > MAX_LANGUAGES || v.some((l) => !LIVE_LANGUAGES.includes(l))) {
    throw new HttpError(400, 'INVALID_LANGUAGES', `languages 必須是最多 ${MAX_LANGUAGES} 個語言代碼的陣列（${LIVE_LANGUAGES.join('、')}）`);
  }
  return [...new Set(v)];
}

// /chunk：{ sessionId, seq, sampleRate, pcmBase64, languages?, seg? }。回 { sessionId, seq, pcm(Buffer), languages, seg }。
function validateChunkBody(body) {
  const sessionId = validateSessionId(body);
  if (!Number.isInteger(body.seq) || body.seq < 0 || body.seq > MAX_SEQ) throw invalid('seq 必須是非負整數');
  if (body.sampleRate !== SAMPLE_RATE) throw invalid(`sampleRate 必須是 ${SAMPLE_RATE}`);
  const b64 = body.pcmBase64;
  if (typeof b64 !== 'string' || b64 === '') throw invalid('pcmBase64 必須是非空字串');
  if (b64.length > MAX_CHUNK_B64) throw httpError('PAYLOAD_TOO_LARGE');
  if (b64.length % 4 !== 0 || !B64_RE.test(b64)) throw invalid('pcmBase64 不是合法的 base64');
  const pcm = Buffer.from(b64, 'base64');
  if (pcm.length > MAX_CHUNK_BYTES) throw httpError('PAYLOAD_TOO_LARGE');
  if (pcm.length % 2 !== 0) throw invalid('pcmBase64 的位元組數必須是偶數（16-bit PCM）');
  if (pcm.length < MIN_CHUNK_BYTES) throw invalid(`音訊塊太短（至少 ${MIN_CHUNK_BYTES} 位元組）`);
  return { sessionId, seq: body.seq, pcm, languages: validateLanguages(body.languages), seg: optionalIndex(body, 'seg') };
}

function validatePollBody(body, maxWait) {
  const sessionId = validateSessionId(body);
  let after = 0;
  if (body.after !== undefined) {
    if (!Number.isInteger(body.after) || body.after < 0 || body.after > Number.MAX_SAFE_INTEGER) throw invalid('after 必須是非負整數');
    after = body.after;
  }
  let waitMs = 0;
  if (body.waitMs !== undefined) {
    if (!Number.isInteger(body.waitMs) || body.waitMs < 0 || body.waitMs > maxWait) throw invalid(`waitMs 必須是 0 到 ${maxWait} 之間的整數`);
    waitMs = body.waitMs;
  }
  // interimRev（選填）：腳本手上那份暫定的版本（上一次回應的 interimRev 原樣帶回）；沒帶＝0
  let interimRev = 0;
  if (body.interimRev !== undefined) {
    if (!Number.isInteger(body.interimRev) || body.interimRev < 0 || body.interimRev > Number.MAX_SAFE_INTEGER) throw invalid('interimRev 必須是非負整數');
    interimRev = body.interimRev;
  }
  return { sessionId, after, waitMs, interimRev, flushSeg: optionalIndex(body, 'flushSeg') };
}

// 音訊位置 (seq, ms) 的先後
const posBefore = (a, b) => a.seq < b.seq || (a.seq === b.seq && a.ms < b.ms);

// deps：store、log、ensureIsolation、whisper（live-whisper.js 的 manager）、translator（live-claude.js）、
//   plamo（live-plamo.js 的 manager，server.js 持有、這裡只借用；選填，沒給時快速模式一律 PLAMO_MISSING）、
//   plamoHost（plamo-host.js：會話在用時 hold／release；選填）、google（google-translate.js 的 translator，server.js 持有；
//   選填，沒給時 Google 會話的每一批都是 GOOGLE_UNAVAILABLE）、limits（只供測試）
const NO_HOST = Object.freeze({ hold() {}, release() {} });
// maintenance(engine)（選填）：components.js 的維護鎖。回 true＝這個引擎用到的元件正在安裝或移除 → /start 回 503 COMPONENT_MAINTENANCE
//   （不作廢原本的會話、不啟動任何行程）。沒給＝和以前一樣
function createLiveService({ store, log = defaultLog, ensureIsolation, whisper, translator, plamo = missingPlamo(), plamoHost = NO_HOST, google = null, limits = {}, maintenance }) {
  const L = { ...DEFAULT_LIMITS, ...limits };
  let active = null;
  const tombstones = new Map();   // 被取代的 sessionId → 時間（讓舊分頁收到 SESSION_REPLACED）
  let sessionCounter = 0;
  let sweepTimer = null;
  let closing = false;
  const stats = { sessions: 0, sentences: 0, dropped: 0 };
  const engines = new WeakMap();   // 結果項目 → 這句實際用的引擎（見檔頭；不放在項目本身，/poll 的預設輸出才不會多一個鍵）

  const info = (msg) => log.info(`[yakuru] ${ts()} 直播字幕 task=live ${msg}`);

  function wake(s) {
    if (!s) return;
    for (const w of [...s.waiters]) w();
  }

  // ---- Whisper 的釋放倒數（修訂 2）：目前只有一個活躍會話，所以「使用者」就是 active（有效時）。----
  // llama-server 不在這裡：由 plamo-host.js 依引擎選擇常駐（會話只 hold／release）
  const releasers = {
    whisper: { timer: null, endsAt: 0, wanted: (s) => Boolean(s), stop: (why) => whisper.stop(why), state: () => whisper.getStatus().state },
  };
  function releaseDelayMs() {
    const sec = store.get().live.releaseAfterSec;
    return Number.isInteger(sec) && sec >= 0 ? sec * 1000 : 300000;
  }
  // 依目前的活躍會話決定每個程序要留還是開始倒數；有人用 → 取消倒數。start() 在新會話就位後才呼叫（取代舊會話不會誤放）
  function reconcile() {
    const s = active && active.valid ? active : null;
    for (const [name, r] of Object.entries(releasers)) {
      if (r.wanted(s)) {
        if (r.timer) { clearTimeout(r.timer); r.timer = null; info(`event=release-cancel target=${name}`); }
        continue;
      }
      if (r.timer || r.state() === 'stopped') continue;
      const ms = releaseDelayMs();
      const fire = () => {
        r.timer = null;
        if (r.wanted(active && active.valid ? active : null) || r.state() === 'stopped') return;
        info(`event=release target=${name} afterMs=${ms}`);
        r.stop('release');
      };
      if (ms === 0) { fire(); continue; }
      info(`event=release-armed target=${name} afterMs=${ms}`);
      r.endsAt = Date.now() + ms;
      r.timer = setTimeout(fire, ms);
      if (r.timer.unref) r.timer.unref();
    }
  }
  function clearReleaseTimers() {
    for (const r of Object.values(releasers)) { clearTimeout(r.timer); r.timer = null; }
  }

  // 設定頁「直播字幕」分頁的語音辨識狀態列（A62）：{ state, releaseInMs, inUse, errorCode }（欄位同 plamo-host.js 的 status()）。
  // state：stopped（含管理器自己閒置釋放、倒數還掛著）｜stopping（已要求結束、行程還沒結束＝仍佔顯示卡記憶體）｜error｜
  //   releasing（沒有會話在用、倒數中；releaseInMs＝剩餘毫秒）｜loading｜loaded
  const whisperAlive = () => (typeof whisper.aliveCount === 'function' ? whisper.aliveCount() : 0);
  function whisperStatus() {
    const w = whisper.getStatus();
    const r = releasers.whisper;
    const inUse = Boolean(active && active.valid);
    const base = { releaseInMs: null, inUse, errorCode: null };
    if (w.state === 'stopped') return { ...base, state: whisperAlive() > 0 ? 'stopping' : 'stopped' };
    if (w.state === 'error') return { ...base, state: 'error', errorCode: w.errorCode || null };
    if (!inUse && r.timer) return { ...base, state: 'releasing', releaseInMs: Math.max(0, r.endsAt - Date.now()) };
    if (w.state === 'loading') return { ...base, state: 'loading' };
    return { ...base, state: 'loaded' };
  }

  // 設定頁的「立即釋放」：沒有會話在用、Whisper 已載入或載入中（倒數中、或已載入但沒會話）才停，並清掉倒數；
  // 會話在用 → WHISPER_IN_USE；沒載入（stopped／error）→ WHISPER_NOT_LOADED。停掉後下次開直播字幕照常重新載入
  function releaseWhisperNow() {
    if (closing) return { ok: false, code: 'SHUTTING_DOWN' };
    if (active && active.valid) return { ok: false, code: 'WHISPER_IN_USE' };
    const r = releasers.whisper;
    const st = r.state();
    if (st !== 'ready' && st !== 'loading') return { ok: false, code: 'WHISPER_NOT_LOADED' };
    clearTimeout(r.timer);
    r.timer = null;
    info('event=release target=whisper reason=manual');
    r.stop('manual');
    return { ok: true };
  }
  // 等 Whisper 行程確認結束（最多 ms 毫秒）：結束了回 true；逾時回 false（whisperStatus 這時是 stopping）
  async function waitWhisperExited(ms = L.releaseWaitMs) {
    const end = Date.now() + ms;
    while (whisperAlive() > 0 && Date.now() < end) await new Promise((res) => setTimeout(res, 25));
    return whisperAlive() === 0;
  }

  function publicState(s) {
    const w = whisper.getStatus();
    let state;
    let errorCode = null;
    let noInstance = false;   // 錯誤來自「這次沒有實例而不啟動」的行程（Whisper 或快速模式的 llama-server）
    if (s.errorCode) { state = 'error'; errorCode = s.errorCode; }
    else if (s.iso === 'pending') state = 'isolation-check';
    else if (s.iso === 'failed') { state = 'error'; errorCode = s.isoCode; }
    else if (s.engine === 'plamo') {
      // 快速模式：Whisper 與 llama-server 都 ready 才 ready；任一 stopped（釋放了）→ standby（下一塊音訊重新載入）
      const p = plamo.getStatus();
      if (!['ready', 'loading', 'stopped'].includes(w.state)) { state = 'error'; errorCode = w.errorCode || 'WHISPER_UNAVAILABLE'; noInstance = w.noInstance === true; }
      else if (p.state === 'error') { state = 'error'; errorCode = p.errorCode || 'PLAMO_LOAD_FAILED'; noInstance = p.noInstance === true; }
      else if (w.state === 'ready' && p.state === 'ready') state = 'ready';
      else if (w.state === 'stopped' || p.state === 'stopped') state = 'standby';
      else state = 'loading';
    }
    else if (w.state === 'ready') state = 'ready';
    else if (w.state === 'loading') state = 'loading';
    else if (w.state === 'stopped') state = 'standby';
    else { state = 'error'; errorCode = w.errorCode || 'WHISPER_UNAVAILABLE'; noInstance = w.noInstance === true; }
    // noInstance 只在真的是無實例時才帶（平時回應形狀和以前一樣）；errorCode 照舊，舊腳本照它停
    return noInstance ? { state, errorCode, whisperState: w.state, device: w.device, noInstance: true }
      : { state, errorCode, whisperState: w.state, device: w.device };
  }

  // meta（選填）：這句的語段資訊 { utt（會話內編號，0＝不知道）, firstSentAt, lastSentAt, waitedMs }。
  // 只有 s.metrics（啟用暫定或開發用 metrics）的會話才寫進項目；同一句或更舊的暫定在同一拍清掉（同一次 /poll 一起看到）
  // engine（選填）：這句實際用的引擎（見檔頭；只有真的翻出來的句子才給），/poll 依請求決定帶不帶
  function pushItem(s, item, meta = null, engine = null) {
    s.cursor += 1;
    const it = { id: s.cursor, src: '', dst: '', lang: null, skipped: false, error: null, ...item };
    if (typeof engine === 'string' && engine) engines.set(it, engine);
    if (meta && s.metrics) {
      if (meta.utt) it.uttId = meta.utt;
      for (const k of ['firstSentAt', 'lastSentAt', 'waitedMs']) if (Number.isFinite(meta[k])) it[k] = meta[k];
    }
    s.items.push(it);
    if (s.items.length > L.maxItems) s.items.splice(0, s.items.length - L.maxItems);
    if (meta && meta.utt && s.interim && s.interim.utt <= meta.utt) setInterim(s, null);
    wake(s);
  }

  // ---- 暫定字幕（見檔頭）----
  // 換掉／清掉目前的暫定：版本加一（/poll 據此提早喚醒）。值沒變不動
  function setInterim(s, next) {
    if (s.interim === next) return;
    s.interim = next;
    s.interimRev += 1;
    wake(s);
  }
  function cancelInterimTranslation(s) {
    if (!s.interimCtl) return;
    const c = s.interimCtl;
    s.interimCtl = null;
    c.abort('CANCELLED');
  }
  // worker 的 (spawn, uttId) → 會話內單調的編號（第一次看到的組合給下一個號碼）；沒有 uttId（舊 worker）→ 0
  function uttOf(s, r) {
    if (!Number.isInteger(r.uttId)) return 0;
    const key = `${r.spawn}:${r.uttId}`;
    let n = s.uttMap.get(key);
    if (n === undefined) {
      n = ++s.uttNext;
      s.uttMap.set(key, n);
      if (s.uttMap.size > MAX_UTT_MAP) s.uttMap.delete(s.uttMap.keys().next().value);
    }
    return n;
  }
  // 丟掉的定稿（不會進結果清單）：同一句或更舊的暫定清掉
  function dropInterimUpTo(s, utt) {
    if (utt && s.interim && s.interim.utt <= utt) setInterim(s, null);
  }
  const interimView = (it, s) => ({
    uttId: it.utt, src: it.src, dst: it.dst, lang: it.lang, audioMs: it.audioMs, whisperMs: it.whisperMs,
    ...(Number.isFinite(it.firstSentAt) ? { firstSentAt: it.firstSentAt } : {}),
    ...(Number.isFinite(it.lastSentAt) ? { lastSentAt: it.lastSentAt } : {}),
    ...(s.mode === 'vod' && Number.isInteger(it.startSeq) ? { startSeq: it.startSeq } : {}),   // 一般影片：語段第一塊的序號
  });

  // ---- 一般影片（見檔頭）----
  // 項目的 span：只有 vod 會話、worker 有給才帶（直播的項目一個鍵都不多）
  const spanItem = (s, span) => (s.mode === 'vod' && span ? { span } : {});
  // settled：worker 回報的位置與還在翻譯（含排隊）的最早一句的起點，較早的那個；worker 還沒回報 → null
  function settledOf(s) {
    if (!s.workerPos) return null;
    let m = s.workerPos;
    for (const job of [s.curJob, ...s.curBatch, ...s.claudeQueue]) {
      if (!job || !job.span) continue;
      const start = { seq: job.span.startSeq, ms: job.span.startMs };
      if (posBefore(start, m)) m = start;
    }
    return { seq: m.seq, ms: m.ms };
  }

  // 快速模式的暫定譯文：同時最多一筆（s.interimCtl）；回來時這份暫定還是同一份（沒被新的暫定或定稿換掉）才寫進去
  function translateInterim(s, it) {
    const ctl = new AbortController();
    s.interimCtl = ctl;
    plamo.translateInterim({ text: it.src, targetLang: s.targetLang, srcLang: it.lang, signal: ctl.signal }).then(
      (r) => {
        if (s.interimCtl === ctl) s.interimCtl = null;
        if (!s.valid || s.errorCode || s.interim !== it) return;
        const dst = r && !r.skip && typeof r.dst === 'string' ? r.dst : '';   // 略過（語氣詞、已是目標語言）→ 顯示原文
        info(`event=interim engine=plamo result=ok skipped=${Boolean(r && r.skip)} plamoMs=${(r && r.ms) || 0} dstChars=${dst.length}`);
        if (dst !== it.dst) setInterim(s, { ...it, dst });
      },
      (err) => {
        if (s.interimCtl === ctl) s.interimCtl = null;
        const code = (err && err.code) || 'PLAMO_HTTP_ERROR';
        if (code !== 'CANCELLED' && s.valid) info(`event=interim engine=plamo result=${code}`);
      },
    );
  }

  // replacing＝start() 取代舊會話：釋放倒數留給 start() 在新會話就位後再算（releaseAfterSec=0 時才不會先把程序停掉又重載）
  function invalidate(s, reason, replacing = false) {
    if (!s.valid) return;
    s.valid = false;
    s.claudeQueue.length = 0;
    cancelInterimTranslation(s);
    stopGoogle(s);
    s.interim = null;
    if (active === s) active = null;
    if (reason === 'SESSION_REPLACED') tombstones.set(s.id, Date.now());
    whisper.reset(s.num);
    translator.reset(reason === 'SESSION_REPLACED' ? 'session-replaced' : reason);
    if (s.engine === 'plamo') plamo.reset();
    if (s.plamoHeld) { s.plamoHeld = false; plamoHost.release('live'); }
    info(`event=session-end reason=${reason} engine=${s.engine} sentences=${s.sentences} droppedMs=${s.droppedMs} ageMs=${Date.now() - s.createdAt}${s.interimEnabled ? ` interims=${s.interims}` : ''}`);
    wake(s);
    if (!active) stopSweep();
    if (!replacing && !closing) reconcile();
  }

  function startSweep() {
    if (sweepTimer) return;
    sweepTimer = setInterval(() => {
      const now = Date.now();
      if (active && now - active.lastSeen > L.ttlMs) invalidate(active, 'expired');
      for (const [id, at] of tombstones) if (now - at > L.tombstoneMs) tombstones.delete(id);
      if (!active && tombstones.size === 0) stopSweep();
    }, L.sweepMs);
    if (sweepTimer.unref) sweepTimer.unref();
  }
  function stopSweep() {
    if (sweepTimer && tombstones.size === 0) { clearInterval(sweepTimer); sweepTimer = null; }
  }

  // 依 sessionId 取有效會話；不認得 → 404、被取代 → 409
  function lookup(sessionId) {
    if (active && active.id === sessionId) return active;
    if (tombstones.has(sessionId)) throw httpError('SESSION_REPLACED');
    throw httpError('SESSION_NOT_FOUND');
  }

  // 停用時一律 403（比「找不到會話」先判，腳本才知道是被關掉了）；帶的是活躍會話就順便作廢
  function requireEnabled(sessionId) {
    if (store.get().live.enabled === true) return;
    if (sessionId && active && active.id === sessionId) invalidate(active, 'disabled');
    throw httpError('FEATURE_DISABLED');
  }

  // ---- Whisper → Claude 管線 ----
  whisper.events.on('result', (r) => {
    const s = active;
    if (!s || !s.valid || s.num !== r.session || s.errorCode) { info('event=whisper-result-stale'); return; }
    const text = String(r.text || '').trim();
    // 暫定字幕：這句的會話內編號與送出時間（只有啟用暫定或 metrics 的會話才算）；定稿一到就取消在途的暫定翻譯（定稿優先）
    const meta = s.metrics ? {
      utt: uttOf(s, r), waitedMs: Number.isFinite(r.waitedMs) ? r.waitedMs : undefined,
      firstSentAt: Number.isFinite(r.firstSentAt) ? r.firstSentAt : undefined, lastSentAt: Number.isFinite(r.lastSentAt) ? r.lastSentAt : undefined,
    } : null;
    if (s.interimEnabled) {
      cancelInterimTranslation(s);
      if (meta.utt) s.lastFinalUtt = Math.max(s.lastFinalUtt, meta.utt);
    }
    // 辨識引擎（見檔頭）：這筆是哪個引擎產生的；和這個會話上一筆不同＝引擎換了 → 語言狀態從頭來
    const asr = r.engine === 'haas' ? 'haas' : 'whisper';
    if (s.asr !== asr) { if (s.asr) resetLanguageState(s, 'result'); s.asr = asr; }
    if (asr === 'haas') {
      // Haas 不做語言辨識：略過語言固定、短外語段過濾，也不寫進主要語言的統計
      if (!text) { info(`event=whisper-empty audioMs=${r.audioMs} whisperMs=${r.whisperMs} asr=haas`); if (meta) dropInterimUpTo(s, meta.utt); return; }
    } else {
      updateLanguage(s, r, text); // 空結果也算（抽查段）
      if (!text) { s.offRun = null; info(`event=whisper-empty audioMs=${r.audioMs} whisperMs=${r.whisperMs}`); if (meta) dropInterimUpTo(s, meta.utt); return; } // 空結果也打斷「連續同一外語」的計數
      if (offLang(s, r)) { if (meta) dropInterimUpTo(s, meta.utt); return; }
    }
    s.claudeQueue.push({
      src: text, lang: r.language, audioMs: r.audioMs, whisperMs: r.whisperMs, at: Date.now(),
      detectLang: r.detectedLanguage || null, detectProb: Number.isFinite(r.detectedProbability) ? r.detectedProbability : null, redetected: r.redetected === true,
      ...(asr === 'haas' ? { asr } : {}),
      ...(Number.isFinite(r.waitedMs) ? { waitedMs: r.waitedMs } : {}),
      ...(r.hantRetry ? { hantRetry: r.hantRetry } : {}),
      ...(meta ? { meta } : {}),
      ...spanItem(s, r.span),
    });
    // 等翻譯的這段時間：同一句的暫定原文先換成定稿原文（譯文照留，翻好時這句的暫定整個清掉）
    if (meta && s.interim && s.interim.utt === meta.utt && s.interim.src !== text) setInterim(s, { ...s.interim, src: text });
    while (s.claudeQueue.length > L.claudeBacklog) {
      const old = s.claudeQueue.shift();
      stats.dropped += 1;
      info('event=sentence-dropped reason=backlog');
      pushItem(s, { src: old.src, lang: old.lang, error: 'LIVE_DROPPED', audioMs: old.audioMs, ...spanItem(s, old.span) }, old.meta || null);
    }
    pump(s);
  });
  // 暫定（只有啟用暫定的會話收）：見檔頭
  whisper.events.on('interim', (r) => {
    const s = active;
    if (!s || !s.valid || !s.interimEnabled || s.num !== r.session || s.errorCode) return;
    const utt = uttOf(s, r);
    if (!utt || utt <= s.lastFinalUtt) return;          // 那句已經定稿（晚到的暫定）
    const text = String(r.text || '').trim();
    const cur = s.interim;
    if (!text || (cur && (cur.utt > utt || (cur.utt === utt && cur.src === text)))) return;   // 空白、比畫面上那句舊、文字沒變
    if (offLangInterim(s, r)) {                          // 短的外語暫定（見檔頭）：不顯示；畫面上原本的暫定不動
      info(`event=interim-offlang lang=${r.language} main=${mainLang(s)} audioMs=${r.audioMs}`);
      return;
    }
    cancelInterimTranslation(s);
    const it = {
      utt, src: text, dst: cur && cur.utt === utt ? cur.dst : '', lang: r.language || null,
      audioMs: Number.isFinite(r.audioMs) ? r.audioMs : 0, whisperMs: Number.isFinite(r.whisperMs) ? r.whisperMs : 0,
      ...(Number.isFinite(r.firstSentAt) ? { firstSentAt: r.firstSentAt } : {}),
      ...(Number.isFinite(r.lastSentAt) ? { lastSentAt: r.lastSentAt } : {}),
      ...(Number.isInteger(r.startSeq) ? { startSeq: r.startSeq } : {}),
    };
    s.interims += 1;
    info(`event=interim engine=${s.engine} audioMs=${it.audioMs} whisperMs=${it.whisperMs} srcChars=${text.length}${r.engine === 'haas' ? ' asr=haas' : ''}${r.hantRetry ? ` hantRetry=${r.hantRetry}` : ''}`);
    setInterim(s, it);
    // 快速模式：沒有定稿在排隊或翻譯時才送暫定翻譯（定稿優先）；Claude 引擎只出原文
    if (s.engine === 'plamo' && !s.pumping && s.claudeQueue.length === 0 && typeof plamo.translateInterim === 'function') translateInterim(s, it);
  });
  whisper.events.on('item-error', (e) => {
    const s = active;
    if (!s || !s.valid || s.num !== e.session) return;
    info(`event=whisper-error code=${e.code}`);
    pushItem(s, { error: e.code, ...spanItem(s, e.span) }, s.metrics ? { utt: uttOf(s, e) } : null);
  });
  // 一般影片：worker 回報「這個位置之前都切完了」（只往前推；直播會話、作廢的會話不收）
  whisper.events.on('settled', (e) => {
    const s = active;
    if (!s || !s.valid || s.mode !== 'vod' || s.num !== e.session || !e.pos) return;
    if (!s.workerPos || posBefore(s.workerPos, e.pos)) s.workerPos = { seq: e.pos.seq, ms: e.pos.ms };
  });
  whisper.events.on('dropped', (d) => {
    const s = active;
    if (!s || !s.valid || s.num !== d.session) return;
    s.droppedMs += d.ms;
  });
  whisper.events.on('state', (st) => {
    const s = active;
    // worker 不在 ready（崩潰重啟、閒置釋放、錯誤）：進行中的那句不會有定稿了 → 暫定當場清掉
    if (s && s.interim && st && st.state !== 'ready') { cancelInterimTranslation(s); setInterim(s, null); }
    // 一般影片：worker 不在 ready（崩潰重啟、停掉）＝緩衝與還沒處理的音訊都沒了 → 這之前送出、還沒定案的塊都不可靠；
    // 記下「之後才有效的最小 seq」，/poll 回 resetSeq（腳本撤回那些塊，新 worker 的 settled 不能定案它們）
    if (s && s.valid && s.mode === 'vod' && st && st.state !== 'ready' && s.lastSeq + 1 > s.resetSeq) s.resetSeq = s.lastSeq + 1;
    wake(s);
  });
  if (plamo.events) plamo.events.on('state', () => wake(active));

  // 快速模式的會話終止性錯誤（llama-server 崩潰、目標語言不支援）：不再送句子；Whisper 丟掉它的緩衝
  function plamoFailed(s, code) {
    if (!s.valid || s.errorCode) return;
    s.errorCode = code;
    s.claudeQueue.length = 0;
    cancelInterimTranslation(s);
    if (s.interim) setInterim(s, null);
    whisper.reset(s.num);
    wake(s);
  }

  // Google 會話：中止在途的批、清掉間隔計時（會話作廢或結束時）
  function stopGoogle(s) {
    if (s.googleAbort && !s.googleAbort.signal.aborted) s.googleAbort.abort();
    if (s.googleGap) { const g = s.googleGap; s.googleGap = null; clearTimeout(g.timer); g.resolve(); }
  }
  // Google 會話的終止性錯誤（連續失敗、被限流）：不再送句子；Whisper 丟掉它的緩衝（同 plamoFailed）
  function googleFailed(s, code) {
    if (!s.valid || s.errorCode) return;
    s.errorCode = code;
    s.claudeQueue.length = 0;
    stopGoogle(s);
    if (s.interim) setInterim(s, null);
    whisper.reset(s.num);
    info(`event=google-stop code=${code} fails=${s.googleFails}`);
    wake(s);
  }

  // 常駐 claude 隔離不通過＝終止性錯誤：這個會話不再送任何句子給 claude；Whisper 立刻丟掉它的緩衝與未處理音訊
  // code：CLAUDE_NOT_LOGGED_IN（Claude 回報沒登入、腳本認得這個錯誤碼）也走同一條
  function isolationFailed(s, code = 'ISOLATION_CHECK_FAILED') {
    if (!s.valid || s.errorCode) return;
    s.errorCode = code;
    s.claudeQueue.length = 0;
    cancelInterimTranslation(s);
    if (s.interim) setInterim(s, null);
    whisper.reset(s.num);
    wake(s);
  }

  // 預熱：隔離自檢通過後先開好常駐 claude（第一句不用等它啟動）。隔離不通過照上面處理；其他失敗只記 log（下一句會重開）
  function warm(s) {
    if (!s.valid || typeof translator.warmup !== 'function') return;
    translator.warmup({ targetLang: s.targetLang, isValid: () => s.valid && !s.errorCode }).then(
      (r) => info(`event=claude-warmup result=ok claudeMs=${(r && r.ms) || 0}`),
      (err) => {
        const code = (err && err.code) || 'CLAUDE_EXIT_ERROR';
        info(`event=claude-warmup result=${code}`);
        if (code === 'ISOLATION_CHECK_FAILED') isolationFailed(s);
        else if (code === 'CLAUDE_NOT_LOGGED_IN' && s.claudeCodes) isolationFailed(s, code);
      },
    );
  }

  // 辨識引擎換了（見檔頭）：清掉這個會話的語言狀態——語言固定（含抽查計數；之後的音訊不再帶舊的語言提示）、
  // 主要語言的統計、連續外語短段的計數。頻道語言清單（s.languages）是腳本每塊音訊帶來的，不屬於引擎，不清。
  function resetLanguageState(s, why) {
    s.lang = { locked: null, recent: [], sinceProbe: 0, probing: false, probeFails: 0 };
    s.longLangs = [];
    s.offRun = null;
    info(`event=asr-switch reason=${why}`);
  }

  // 短的外語段（見檔頭）：回 true＝這段丟掉。夠長的段落算進主要語言的統計、一律不丟；被丟的段不算進統計。
  // s.offRun＝目前連續被判成同一種外語的短段（{ lang, n }）；任何沒被丟的段、空的辨識結果都會把它清掉
  function offLang(s, r) {
    if (!L.dropOffLang || !r.language || !Number.isFinite(r.audioMs)) return false;
    if (r.audioMs >= OFFLANG_MAX_MS) {
      s.longLangs.push(r.language);
      if (s.longLangs.length > OFFLANG_WINDOW) s.longLangs.shift();
      s.offRun = null;
      return false;
    }
    const main = mainLang(s);
    if (!main || r.language === main || r.hint || s.languages.includes(r.language)) { s.offRun = null; return false; }
    const run = s.offRun && s.offRun.lang === r.language ? s.offRun.n + 1 : 1;
    s.offRun = { lang: r.language, n: run };
    if (run >= OFFLANG_RUN) {
      s.longLangs.push(r.language);
      if (s.longLangs.length > OFFLANG_WINDOW) s.longLangs.shift();
      info(`event=offlang-switch lang=${r.language} main=${main} run=${run} audioMs=${r.audioMs}`);
      return false;
    }
    info(`event=drop-offlang lang=${r.language} main=${main} audioMs=${r.audioMs}`);
    return true;
  }

  // 主要語言（見檔頭）：最近幾段夠長的段落裡同一語言佔 OFFLANG_MIN_SAME 段以上；沒有回 undefined
  function mainLang(s) {
    return s.longLangs.find((x) => s.longLangs.filter((y) => y === x).length >= OFFLANG_MIN_SAME);
  }

  // 暫定的短外語段（見檔頭）：回 true＝這則暫定不顯示。條件和 offLang 相同，但不改 s.longLangs、s.offRun（只判斷）。
  // 暫定事件不帶 hint：語言固定中（之後的音訊帶提示強制解碼）一律不擋；Haas 的暫定不過濾。
  function offLangInterim(s, r) {
    if (!L.dropOffLang || !r.language || !Number.isFinite(r.audioMs) || r.audioMs >= OFFLANG_MAX_MS) return false;
    if (r.engine === 'haas' || (L.languageLock && s.lang.locked)) return false;
    const main = mainLang(s);
    if (!main || r.language === main || s.languages.includes(r.language)) return false;
    if (s.offRun && s.offRun.lang === r.language && s.offRun.n + 1 >= OFFLANG_RUN) return false; // 定稿那邊這段會算換語言、留下
    return true;
  }

  // 語言固定。r.hint＝這段轉的時候帶的語言提示：帶了提示的結果是強制解碼（機率一律 1），不是獨立偵測。
  // - 未固定：只看「沒帶提示」且高信心（≥ LANG_CONFIDENCE、文字非空）的結果；最近 2 段一致就固定。
  // - 固定期間：帶目前提示的結果只計數，滿 LANG_PROBE_EVERY-1 段後下一段不帶提示（抽查）；抽查結果——
  //   同語言高信心 → 維持；別的語言高信心 → 解除並以它當第一筆重新偵測（再一段一致就改固定成它）；
  //   空結果或低信心 → 繼續抽查，連續 LANG_PROBE_FAILS 次 → 解除。
  // - 帶的提示不是目前固定的語言（舊固定期送出、晚到的段）→ 忽略。
  function updateLanguage(s, r, text) {
    if (!L.languageLock) return; // 預設關：不固定語言
    const st = s.lang;
    const hint = r.hint || null;
    const confident = Boolean(text) && Boolean(r.language) && Number.isFinite(r.languageProbability)
      && r.languageProbability >= LANG_CONFIDENCE;
    const unlock = (seed) => {
      info(`event=language-unlock lang=${st.locked}`);
      Object.assign(st, { locked: null, recent: seed ? [seed] : [], sinceProbe: 0, probing: false, probeFails: 0 });
    };
    if (!st.locked) {
      if (hint !== null || !confident) return;
      st.recent.push(r.language);
      if (st.recent.length > 2) st.recent.shift();
      if (st.recent.length === 2 && st.recent[0] === st.recent[1]) {
        Object.assign(st, { locked: r.language, sinceProbe: 0, probing: false, probeFails: 0 });
        info(`event=language-lock lang=${st.locked}`);
      }
      return;
    }
    if (hint === st.locked) {
      if (!st.probing) {
        st.sinceProbe += 1;
        if (st.sinceProbe >= LANG_PROBE_EVERY - 1) st.probing = true;
      }
      return;
    }
    if (hint !== null || !st.probing) return; // 舊固定期的段、或固定前就送出的段：不改狀態
    if (confident && r.language === st.locked) {
      Object.assign(st, { sinceProbe: 0, probing: false, probeFails: 0 });
      return;
    }
    if (confident) { unlock(r.language); return; }
    st.probeFails += 1;
    if (st.probeFails >= LANG_PROBE_FAILS) unlock(null);
  }

  // event=sentence 的語言欄位（調 worker 的 OVERRIDE_BELOW 用；不含文字）：最終語言、第一次自動偵測的語言與分數、是否重轉
  // Haas 產生的句子多一個 asr=haas（Whisper 的那一行不變）
  // waitedMs（新版 worker 才有）：這段在 worker 佇列裡等暫定推論結束的毫秒數（暫定字幕修訂 2 第 3 條）
  // hantRetry（目標繁中、worker 重轉過才有）：used｜kept
  const langFields = (job) => `lang=${job.lang || '-'} detectLang=${job.detectLang || '-'} detectProb=${job.detectProb === null ? '-' : job.detectProb} redetected=${job.redetected}${job.asr === 'haas' ? ' asr=haas' : ''}${Number.isFinite(job.waitedMs) ? ` waitedMs=${job.waitedMs}` : ''}${job.hantRetry ? ` hantRetry=${job.hantRetry}` : ''}`;

  async function pump(s) {
    if (s.pumping) return;
    if (s.engine === 'plamo') { pumpPlamo(s); return; }
    if (s.engine === 'google') { pumpGoogle(s); return; }
    s.pumping = true;
    try {
      while (s.valid && !s.errorCode && s.claudeQueue.length) {
        const job = s.claudeQueue.shift();
        s.curJob = job;   // 一般影片：翻譯中的這句卡住 settled
        let r;
        try {
          r = await translator.translate({ text: job.src, targetLang: s.targetLang, srcLang: job.lang, isValid: () => s.valid && !s.errorCode });
        } catch (err) {
          s.curJob = null;
          if (!s.valid) break;
          let code = (err && err.code) || 'CLAUDE_EXIT_ERROR';
          info(`event=sentence result=${code} audioMs=${job.audioMs} whisperMs=${job.whisperMs} claudeMs=${(err && err.ms) || 0} ${langFields(job)}`);
          if (code === 'CLAUDE_NOT_LOGGED_IN' && !s.claudeCodes) code = 'CLAUDE_EXIT_ERROR'; // 舊腳本不認得：照舊
          if (code === 'ISOLATION_CHECK_FAILED') isolationFailed(s);
          else if (code === 'CLAUDE_NOT_LOGGED_IN') isolationFailed(s, code);
          pushItem(s, { src: job.src, lang: job.lang, error: code, audioMs: job.audioMs, ...spanItem(s, job.span) }, job.meta || null);
          continue;
        }
        s.curJob = null;
        if (!s.valid) break;
        s.sentences += 1;
        stats.sentences += 1;
        const u = r.usage || {};
        const num = (v) => (Number.isFinite(v) ? v : 0);
        info(`event=sentence result=ok skipped=${r.skip} audioMs=${job.audioMs} whisperMs=${job.whisperMs} claudeMs=${r.ms} totalMs=${Date.now() - job.at + job.whisperMs}`
          + ` inputTokens=${num(u.input_tokens)} cacheReadTokens=${num(u.cache_read_input_tokens)} cacheWriteTokens=${num(u.cache_creation_input_tokens)} outputTokens=${num(u.output_tokens)}`
          + ` ${langFields(job)}`);
        pushItem(s, { src: job.src, dst: r.dst, lang: job.lang, skipped: r.skip, ...(r.skip && r.reason === 'target-lang' ? { reason: 'target-lang' } : {}), audioMs: job.audioMs, ...spanItem(s, job.span) }, job.meta || null,
          !r.skip && typeof r.model === 'string' ? r.model : null);
      }
    } finally {
      s.pumping = false;
      s.curJob = null;
    }
  }

  // 量測欄位（plans/imt-lite-plamo-quality.md 包 5）：只有 /start 明確帶 metrics:true 的會話（只有 tools/live-bench.js 會送；
  // 腳本不送）才在快速模式的定稿項目多帶 reused（沿用了暫定的譯文）與 plamoMs；其他會話的項目一個鍵都不多
  const benchItem = (s, reused, ms) => (s.bench ? { reused, plamoMs: Number.isFinite(ms) ? ms : 0 } : {});

  // 快速模式：同一條待翻佇列，交給 llama-server。單句失敗 → 這句顯示原文（dst＝原文、不帶 error，腳本照一般譯文畫），記 log。
  // 定稿沿用了暫定的譯文（live-plamo.js 回 reused:true）→ event=sentence 多 reused=1（沒沿用時 log 形狀和以前一樣）
  async function pumpPlamo(s) {
    s.pumping = true;
    try {
      while (s.valid && !s.errorCode && s.claudeQueue.length) {
        const job = s.claudeQueue.shift();
        s.curJob = job;   // 一般影片：翻譯中的這句卡住 settled
        let r;
        try {
          r = await plamo.translate({ text: job.src, targetLang: s.targetLang, srcLang: job.lang, isValid: () => s.valid && !s.errorCode });
        } catch (err) {
          s.curJob = null;
          if (!s.valid) break;
          const code = (err && err.code) || 'PLAMO_HTTP_ERROR';
          if (code === 'CANCELLED') continue;
          info(`event=sentence engine=plamo result=${code} audioMs=${job.audioMs} whisperMs=${job.whisperMs} plamoMs=${(err && err.ms) || 0} retried=${Boolean(err && err.retried)} ${langFields(job)}`);
          if (code === 'PLAMO_CRASHED' || code === 'PLAMO_LANG_UNSUPPORTED' || code === 'PLAMO_MISSING') plamoFailed(s, code);
          pushItem(s, { src: job.src, dst: job.src, lang: job.lang, audioMs: job.audioMs, ...spanItem(s, job.span), ...benchItem(s, false, (err && err.ms) || 0) }, job.meta || null);
          continue;
        }
        s.curJob = null;
        if (!s.valid) break;
        s.sentences += 1;
        stats.sentences += 1;
        info(`event=sentence engine=plamo result=ok skipped=${r.skip} audioMs=${job.audioMs} whisperMs=${job.whisperMs} plamoMs=${r.ms} totalMs=${Date.now() - job.at + job.whisperMs}`
          + ` retried=${r.retried === true}${r.reused === true ? ' reused=1' : ''} glossaryHits=${r.glossaryHits || 0} ${langFields(job)}`);
        pushItem(s, { src: job.src, dst: r.dst, lang: job.lang, skipped: r.skip, ...(r.skip && r.reason === 'target-lang' ? { reason: 'target-lang' } : {}), audioMs: job.audioMs, ...spanItem(s, job.span), ...benchItem(s, r.reused === true, r.ms) }, job.meta || null,
          r.skip ? null : 'plamo');
      }
    } finally {
      s.pumping = false;
      s.curJob = null;
    }
  }

  // Google 引擎（見檔頭）：一次一批；s.curBatch＝在途那批的句子（一般影片的 settled 看得到）
  async function pumpGoogle(s) {
    s.pumping = true;
    const alive = () => s.valid && !s.errorCode;
    try {
      while (alive() && s.claudeQueue.length) {
        const wait = s.googleNextAt - Date.now();
        if (wait > 0) {
          await new Promise((resolve) => {
            const timer = setTimeout(() => { s.googleGap = null; resolve(); }, wait);
            s.googleGap = { timer, resolve };
          });
          if (!alive() || !s.claudeQueue.length) break;
        }
        const batch = s.claudeQueue.splice(0, s.claudeQueue.length);
        // 略過的句子（語氣詞、已是目標語言）不送 Google，但和翻好的句子一起照講話的順序出（不搶在同一批前面的句子之前）
        const reasons = batch.map((job) => (isFillerOnly(job.src) ? 'noise'
          : sameLanguage(job.lang, s.targetLang) && !(s.targetLang === 'zh-TW' && String(job.lang).toLowerCase() === 'zh') ? 'target-lang' : null));
        const pushSkipped = (job, reason) => {
          info(`event=sentence engine=google result=ok skipped=true reason=${reason} audioMs=${job.audioMs} whisperMs=${job.whisperMs} ${langFields(job)}`);
          pushItem(s, { src: job.src, dst: '', lang: job.lang, skipped: true, reason, audioMs: job.audioMs, ...spanItem(s, job.span) }, job.meta || null);
        };
        const send = batch.filter((job, i) => !reasons[i]);
        if (!send.length) {
          batch.forEach((job, i) => pushSkipped(job, reasons[i]));
          continue;
        }
        s.curBatch = batch;
        const t0 = Date.now();
        const ep = { pa: 0, free: 0, fallbacks: 0 };   // google-translate.js 累計的塊數（googleReqs）
        let got = null;
        let err = null;
        try {
          got = await translatePlain(google, send.map((j) => j.src), { targetLang: s.targetLang, signal: s.googleAbort.signal, timeoutMs: L.googleTimeoutMs, urgent: true, stats: ep });
        } catch (e) {
          err = e;
        }
        s.curBatch = [];
        s.googleNextAt = Date.now() + L.googleMinGapMs;
        if (!alive()) break;
        const ms = Date.now() - t0;
        const code = err ? (err && typeof err.code === 'string' ? err.code : 'GOOGLE_UNAVAILABLE') : null;
        if (code === 'CANCELLED' || code === 'SHUTTING_DOWN') continue;   // 不算失敗、不出字幕
        const ok = !err && got.some((d) => d !== null);
        const tail = `googleMs=${ms} batch=${send.length} googleReqs=${ep.pa + ep.free}`;
        let k = 0;   // send 裡的位置（got 和 send 一一對應）
        for (let b = 0; b < batch.length; b++) {
          const job = batch[b];
          if (reasons[b]) { pushSkipped(job, reasons[b]); continue; }
          const i = k++;
          const dst = ok && got[i] !== null ? got[i] : job.src;   // 翻不出來的句子顯示原文（不出空字幕）
          const result = ok ? (got[i] !== null ? 'ok' : 'GOOGLE_EMPTY') : code || 'GOOGLE_EMPTY';
          if (ok && got[i] !== null) { s.sentences += 1; stats.sentences += 1; }
          info(`event=sentence engine=google result=${result} skipped=false audioMs=${job.audioMs} whisperMs=${job.whisperMs} ${tail} totalMs=${Date.now() - job.at + job.whisperMs} ${langFields(job)}`);
          pushItem(s, { src: job.src, dst, lang: job.lang, skipped: false, audioMs: job.audioMs, ...spanItem(s, job.span) }, job.meta || null,
            ok && got[i] !== null ? 'google' : null);
        }
        if (ok) { s.googleFails = 0; continue; }
        s.googleFails += 1;
        if (code === 'GOOGLE_RATE_LIMITED' || s.googleFails >= GOOGLE_FAIL_LIMIT) {
          googleFailed(s, code && code.startsWith('GOOGLE_') ? code : 'GOOGLE_UNAVAILABLE');
        }
      }
    } finally {
      s.pumping = false;
      s.curBatch = [];
    }
  }

  // ---- 端點 ----

  // POST /translate/live/start { targetLang? } → 200 { sessionId, state, errorCode, whisperState, device, fallback? }
  // ctx（server.js 給，選填）：{ engine（暫時改用的引擎）, fallback（回應帶的 fallback 值）, ensureIsolation（這個請求用的自檢）,
  //   claudeCodes（腳本認得 CLAUDE_NOT_FOUND／CLAUDE_NOT_LOGGED_IN）}；沒給＝和以前一樣
  function start(body, ctx = {}) {
    if (closing) throw httpError('SHUTTING_DOWN');
    const cfg = store.get();
    requireEnabled();
    const { targetLang, interim, metrics, mode } = validateStartBody(body, cfg);
    // 暫定字幕：腳本宣告支援（interim:true）而且設定開著才啟用，固定在會話上（見檔頭）
    const interimEnabled = interim && cfg.live.interim === true;
    const configured = cfg.live.engine === 'plamo' || cfg.live.engine === 'google' ? cfg.live.engine : 'claude';
    const engine = ['plamo', 'claude', 'google'].includes(ctx.engine) ? ctx.engine : configured; // 固定在會話上（修訂 1）
    const isoCheck = typeof ctx.ensureIsolation === 'function' ? ctx.ensureIsolation : ensureIsolation;
    const claudeCodes = ctx.claudeCodes === true;
    if (typeof maintenance === 'function' && maintenance(engine)) throw httpError('COMPONENT_MAINTENANCE');
    if (active) invalidate(active, 'SESSION_REPLACED', true);
    sessionCounter += 1;
    const s = {
      id: crypto.randomBytes(16).toString('hex'), num: sessionCounter, targetLang, engine,
      createdAt: Date.now(), lastSeen: Date.now(), valid: true, lastSeq: -1,
      // 快速模式與 Google 不經 Claude 隔離自檢（iso 直接算通過）；目標語言 PLaMo 不支援 → 一開始就是會話錯誤
      iso: engine === 'claude' ? 'pending' : 'ok', isoCode: null,
      errorCode: engine === 'plamo' && !PLAMO_TARGETS[targetLang] ? 'PLAMO_LANG_UNSUPPORTED' : null,
      items: [], cursor: 0, claudeQueue: [], pumping: false, waiters: new Set(),
      sentences: 0, droppedMs: 0, chunks: 0,
      lang: { locked: null, recent: [], sinceProbe: 0, probing: false, probeFails: 0 },
      longLangs: [], offRun: null, languages: [],   // 最近幾段夠長的段落的語言（算主要語言用）；最近一塊音訊帶的頻道語言清單
      asr: null,                                    // 這個會話最近一筆辨識結果是哪個引擎產生的（'whisper'｜'haas'；還沒有結果是 null）
      // 暫定字幕（見檔頭）：metrics＝定稿項目帶語段編號與送出時間；interim＝進行中那句的暫定（沒有＝null）；
      // interimRev＝暫定的版本；interimCtl＝在途的 PLaMo 暫定翻譯；lastFinalUtt＝最後一句定稿的會話內編號
      interimEnabled, metrics: interimEnabled || metrics, interim: null, interimRev: 0, interimCtl: null, interims: 0,
      bench: metrics,   // 請求明確帶 metrics:true（開發用量測；s.metrics 在開暫定時也是 true，不能拿來判斷）

      lastFinalUtt: 0, uttMap: new Map(), uttNext: 0,
      // 一般影片（見檔頭）：mode＝live｜vod；workerPos＝worker 回報的 settled 位置；curJob＝翻譯中的那句
      mode, workerPos: null, curJob: null, resetSeq: 0,   // resetSeq：worker 重啟過時，之後才有效的最小 seq（0＝沒重啟過）
      claudeCodes,
      // Google 引擎（見檔頭）：在途那批的取消、在途那批的句子、間隔計時、下一批最早的送出時間、連續失敗的批數
      googleAbort: engine === 'google' ? new AbortController() : null, curBatch: [], googleGap: null, googleNextAt: 0, googleFails: 0,
    };
    active = s;
    stats.sessions += 1;
    startSweep();
    if (engine === 'claude') {
      Promise.resolve()
        .then(() => isoCheck())
        .then(() => { s.iso = 'ok'; wake(s); warm(s); },
          (err) => {
            s.iso = 'failed';
            const c = err && err.code;
            s.isoCode = c === 'SHUTTING_DOWN' ? 'SHUTTING_DOWN'
              : claudeCodes && (c === 'CLAUDE_NOT_FOUND' || c === 'CLAUDE_NOT_LOGGED_IN') ? c : 'ISOLATION_CHECK_FAILED';
            wake(s);
          });
    }
    if (!s.errorCode) {
      whisper.ensureStarted({ userInitiated: true });
      // 快速模式：借用常駐的 llama-server（會話在用時 hold，倒數到期不會停掉）；ensureStarted＝崩潰／載入失敗後的重試點之一
      if (engine === 'plamo') { plamoHost.hold('live'); s.plamoHeld = true; plamo.ensureStarted({ userInitiated: true }); }
    }
    translator.reset('session-start');
    plamo.reset();
    reconcile(); // 新會話就位後才算釋放：用到的程序取消倒數，沒用到的（例如切回 Claude 時的 llama-server）開始倒數
    const ps = publicState(s);
    const fb = typeof ctx.fallback === 'string' && ctx.fallback === engine ? { fallback: ctx.fallback } : {};
    info(`event=session-start engine=${engine} state=${ps.state} whisperState=${ps.whisperState}${interimEnabled ? ' interim=on' : ''}${mode === 'vod' ? ' mode=vod' : ''}${fb.fallback ? ` fallback=${fb.fallback}` : ''}`);
    // 一般影片才多 mode:'vod'（腳本靠它知道伺服器支援；直播的回應逐字不變）；暫時改用別的引擎才多 fallback
    return mode === 'vod' ? { sessionId: s.id, ...ps, mode, ...fb } : { sessionId: s.id, ...ps, ...fb };
  }

  // POST /translate/live/chunk → 202 { accepted, dropped, state, errorCode, whisperState, device }
  function chunk(body) {
    if (closing) throw httpError('SHUTTING_DOWN');
    const { sessionId, seq, pcm, languages, seg } = validateChunkBody(body);
    requireEnabled(sessionId);
    const s = lookup(sessionId);
    s.lastSeen = Date.now();
    if (seq <= s.lastSeq) throw invalid('seq 必須比上一塊大');
    s.lastSeq = seq;
    s.chunks += 1;
    let ps = publicState(s);
    // standby（閒置釋放）→ 重新載入；WHISPER_UNAVAILABLE（連續崩潰）→ 交給管理器，冷卻過了就在同一個會話裡重試
    if (ps.state === 'standby' || (ps.state === 'error' && !s.errorCode && s.iso === 'ok' && ps.errorCode === 'WHISPER_UNAVAILABLE')) {
      whisper.ensureStarted();
      if (s.engine === 'plamo') plamo.ensureStarted();
      ps = publicState(s);
    }
    if (ps.state !== 'ready') return { accepted: false, dropped: false, ...ps };
    s.languages = languages;
    const hint = L.languageLock && s.lang.locked && !s.lang.probing ? s.lang.locked : undefined;
    // 暫定字幕啟用的會話才多一個 { interim: true }（沒啟用時呼叫和以前一模一樣）；一般影片另帶 vod:true 與腳本的段號（直播不帶）；
    // 目標 zh-TW 另帶 hant:true（見檔頭「目標繁中」）。都沒有時照舊只傳 5 個參數
    const hant = s.targetLang === 'zh-TW' ? { hant: true } : {};
    const opts = s.mode === 'vod' ? { vod: true, ...(seg !== undefined ? { seg } : {}), ...(s.interimEnabled ? { interim: true } : {}), ...hant }
      : s.interimEnabled || hant.hant ? { ...(s.interimEnabled ? { interim: true } : {}), ...hant } : null;
    const r = whisper.sendAudio(s.num, seq, pcm, hint, languages.length ? languages : undefined, ...(opts ? [opts] : []));
    if (r.dropped) {
      s.droppedMs += Math.round((pcm.length / 2) * 1000 / SAMPLE_RATE);
      info(`event=chunk-dropped reason=backlog bytes=${pcm.length}`);
    }
    return { accepted: r.accepted, dropped: r.dropped, ...publicState(s) };
  }

  // POST /translate/live/poll { sessionId, after?, waitMs?, interimRev? }
  //   → 200 { state, errorCode, whisperState, device, cursor, droppedMs, items: [{ id, src, dst, lang, skipped, error, audioMs }] }
  //   暫定字幕啟用的會話另帶 interimRev（每次都帶）與 interim（{ uttId, src, dst, lang, audioMs, whisperMs, firstSentAt?, lastSentAt? }｜null），
  //   items 另帶 uttId、firstSentAt、lastSentAt、waitedMs（有才帶）。長輪詢在 interimRev 比請求的新時也提早返回
  //   一般影片的會話另收 flushSeg（寫出切斷指令才回 flushed）、回 settled（worker 回報過才帶），items 帶 span（見檔頭）
  async function poll(body, signal, opts = {}) {
    if (closing) throw httpError('SHUTTING_DOWN');
    const { sessionId, after, waitMs, interimRev, flushSeg } = validatePollBody(body, L.maxPollWaitMs);
    requireEnabled(sessionId);
    const s = lookup(sessionId);
    s.lastSeen = Date.now();
    // 一般影片的切斷（R1）：先寫出再等（切出的那句到了會喚醒長輪詢）；直播會話不理這個欄位
    const flushed = s.mode === 'vod' && flushSeg !== undefined && typeof whisper.flush === 'function' && whisper.flush(s.num, flushSeg) === true
      ? flushSeg : undefined;
    const snapshot = JSON.stringify(publicState(s));
    const newer = () => s.cursor > after || (s.interimEnabled && s.interimRev > interimRev);
    if (waitMs > 0 && !newer()) {
      await new Promise((resolve) => {
        let timer = null;
        const done = () => {
          clearTimeout(timer);
          s.waiters.delete(check);
          if (signal) signal.removeEventListener('abort', done);
          resolve();
        };
        const check = () => {
          if (!s.valid || closing || newer() || JSON.stringify(publicState(s)) !== snapshot) done();
        };
        timer = setTimeout(done, waitMs);
        if (timer.unref) timer.unref();
        s.waiters.add(check);
        if (signal) signal.addEventListener('abort', done, { once: true });
      });
    }
    if (closing) throw httpError('SHUTTING_DOWN');
    if (!s.valid) return lookup(sessionId); // 等待期間被作廢：照作廢原因回 404／409
    s.lastSeen = Date.now();
    const items = s.items.filter((it) => it.id > after).map((it) => (opts.engine === true && engines.has(it) ? { ...it, engine: engines.get(it) } : { ...it }));
    const out = { ...publicState(s), cursor: s.cursor, droppedMs: s.droppedMs, items };
    if (s.interimEnabled) { out.interimRev = s.interimRev; out.interim = s.interim ? interimView(s.interim, s) : null; }
    if (s.mode === 'vod') {
      const settled = settledOf(s);
      if (settled) out.settled = settled;
      if (flushed !== undefined) out.flushed = flushed;
      if (s.resetSeq > 0) out.resetSeq = s.resetSeq;
    }
    return out;
  }

  // POST /translate/live/stop { sessionId } → 200 { ok: true }（不認得、已停止、停用後都一樣，冪等）
  function stop(body) {
    const sessionId = validateSessionId(body);
    if (active && active.id === sessionId) invalidate(active, 'stopped');
    tombstones.delete(sessionId);
    return { ok: true };
  }

  // PUT /api/settings 之後呼叫：停用 → 立刻作廢會話並釋放 worker 與 claude；Whisper 模型改了 → 重開 worker
  function onSettingsChange(prev, next) {
    if (next.live.enabled !== true) {
      if (active) invalidate(active, 'disabled');
      clearReleaseTimers();
      whisper.stop('disabled');  // llama-server 不在這裡停：plamo-host.js 的 sync 會因為「想用的功能」變空而倒數釋放
      translator.reset('disabled');
      return;
    }
    // 辨識引擎改了：這個會話的語言狀態從頭來（見檔頭；舊引擎晚到的結果會被 worker 的重啟丟掉，就算漏進來也會再清一次）
    const wasHaas = Boolean(prev && prev.live && prev.live.asrEngine === 'haas');
    if (active && active.valid && wasHaas !== (next.live.asrEngine === 'haas')) {
      resetLanguageState(active, 'config');
      active.asr = null;
    }
    // 改了引擎也走這裡：停在 HAAS_* 錯誤時把引擎切回 Whisper → onConfigChange 先把狀態清回 stopped，這裡就用新設定啟動
    if (whisper.onConfigChange(prev, next) && active) whisper.ensureStarted();
  }

  // 目前的辨識引擎（/api/status 的 whisper.engine）：worker 在跑（或停在錯誤）時是它啟動用的引擎，否則是設定值
  function asrEngine() {
    const w = whisper.getStatus();
    if (w.state !== 'stopped' && (w.engine === 'haas' || w.engine === 'whisper')) return w.engine;
    return store.get().live.asrEngine === 'haas' ? 'haas' : 'whisper';
  }

  function status() {
    const cfg = store.get();
    const w = whisper.getStatus();
    const pythonPath = resolvePythonPath(cfg);
    let pythonFound = false;
    try { pythonFound = fs.existsSync(pythonPath); } catch { pythonFound = false; }
    let avail = {};
    try { avail = (plamo.availability || plamoAvailability)(cfg) || {}; } catch { avail = {}; }
    const p = plamo.getStatus();
    return {
      enabled: cfg.live.enabled === true,
      whisperState: w.state,
      device: w.device,
      model: w.model || cfg.live.whisperModel,
      errorCode: w.errorCode,
      restarts: w.restarts,
      loadMs: w.loadMs,
      activeSessions: active ? 1 : 0,
      claude: translator.stats(),
      pythonPath,
      pythonFound,
      // 快速模式（唯讀）：執行檔與模型在不在（和會話啟動同一個檢查；路徑不回傳）、llama-server 目前狀態
      plamoServerFound: avail.serverFound === true,
      plamoModelFound: avail.modelFound === true,
      plamoState: p.state,
    };
  }

  async function close() {
    if (closing) return;
    closing = true;
    if (active) invalidate(active, 'shutdown');
    clearReleaseTimers();
    tombstones.clear();
    if (sweepTimer) { clearInterval(sweepTimer); sweepTimer = null; }
    await Promise.allSettled([whisper.close(), translator.close()]); // llama-server 由 server.js 的 plamoHost.close() 收
  }

  return { start, chunk, poll, stop, onSettingsChange, status, whisperStatus, asrEngine, releaseWhisperNow, waitWhisperExited, close, _active: () => active, _stats: () => ({ ...stats }) };
}

module.exports = {
  SAMPLE_RATE,
  MIN_CHUNK_BYTES,
  MAX_CHUNK_BYTES,
  DEFAULT_LIMITS,
  LANGUAGE_LOCK_ENABLED,
  LIVE_LANGUAGES,
  validateChunkBody,
  createLiveService,
};
