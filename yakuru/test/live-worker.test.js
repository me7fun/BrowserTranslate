'use strict';
// live/whisper_worker.py 的重轉規則（0.11.2，plans/imt-lite-live-lang.md 步驟 3、修訂 1、4、6）：
// 用本機 venv 的 python 載入真的 worker 程式碼，換上假模型（test/fixtures/worker_redetect_check.py）；本機沒有 venv 就略過。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const { WORKER_SCRIPT, resolvePythonPath } = require('../live-whisper');
const { defaultConfig } = require('../config');

// IMT_TEST_PYTHON：測試專用，指定要用哪個 python.exe（例如 Python 環境不在預設位置的開發機）；沒設就用預設位置
const VENV = process.env.IMT_TEST_PYTHON || resolvePythonPath(defaultConfig());
const HAS_VENV = process.platform === 'win32' && !!process.env.LOCALAPPDATA && fs.existsSync(VENV);
const CHECK = path.join(__dirname, 'fixtures', 'worker_redetect_check.py');

let cases = null;
function load() {
  if (cases) return cases;
  const r = spawnSync(VENV, ['-I', '-B', CHECK, WORKER_SCRIPT], { encoding: 'utf8', timeout: 60000, windowsHide: true });
  assert.equal(r.status, 0, r.stderr);
  cases = JSON.parse(r.stdout.trim().split('\n').pop());
  return cases;
}
const skip = !HAS_VENV && '本機沒有 venv';
const pick = (o) => ({ text: o.text, language: o.language, hint: o.hint, detectedLanguage: o.detectedLanguage, detectedProbability: o.detectedProbability, redetected: o.redetected, calls: o.calls });

test('0.11.2 步驟3：偵測 en 0.5（all_language_probs 有 zh 0.4）＋清單 [zh] → 以 zh 重轉、redetected、hint zh；detected 欄位保留第一次的偵測分數；whisperMs 含重轉', { skip }, () => {
  const c = load();
  assert.deepEqual(pick(c.redetect), { text: '大家好歡迎來到直播', language: 'zh', hint: 'zh', detectedLanguage: 'en', detectedProbability: 0.5, redetected: true, calls: [null, 'zh'] });
  assert.equal(c.redetect.whisperMs, 700);
  assert.deepEqual(c.threshold, [0.8, 3000], 'OVERRIDE_BELOW、REDETECT_MAX_FIRST_MS');
});

test('0.11.2 步驟3：不重轉——ja 0.95（真的是別的語言）、沒有清單、偵測語言在清單內（再低信心也照用）、帶了 language 提示、第一次是空字串', { skip }, () => {
  const c = load();
  for (const k of ['confidentOther', 'noList', 'inList', 'emptyFirst']) {
    assert.deepEqual([c[k].redetected, c[k].calls, c[k].hint], [false, [null], null], k);
    assert.equal(c[k].language, c[k].detectedLanguage, k);
  }
  assert.deepEqual([c.hinted.redetected, c.hinted.calls, c.hinted.hint], [false, ['ja'], 'ja']);
});

test('0.11.2 修訂1：重轉丟例外、重轉回空字串 → 回第一次的結果（這段不消失）；第一次已慢（≥ 3000 ms）或在 CPU → 不重轉；第一次就失敗照舊往外丟', { skip }, () => {
  const c = load();
  for (const k of ['retryRaises', 'retryEmpty']) {
    assert.deepEqual(pick(c[k]), { text: 'random english words', language: 'en', hint: null, detectedLanguage: 'en', detectedProbability: 0.5, redetected: false, calls: [null, 'zh'] }, k);
  }
  for (const k of ['slowFirst', 'cpu']) assert.deepEqual([c[k].redetected, c[k].calls, c[k].text], [false, [null], 'random english words'], k);
  assert.deepEqual(c.firstRaises, { raised: 'RuntimeError', calls: [null] });
});

test('0.11.2 修訂4：候選只取模型支援的語言（不支援就不重轉）；有分數 → 清單內最高的；協定 languages 去重、略過不合法、最多 3 個', { skip }, () => {
  const c = load();
  assert.deepEqual([c.unsupported.redetected, c.unsupported.calls], [false, [null]]);
  assert.deepEqual([c.bestInList.language, c.bestInList.calls], ['zh', [null, 'zh']]);
  assert.deepEqual(c.parse, ['zh', 'ja', 'ko']);
  assert.deepEqual(c.parseBad, [[], [], []]);
});

test('0.11.2 Codex#2 吵雜同語言：標籤語言在第一次偵測的機率 ≥ MIN_TAG_PROB、重轉 avg_logprob 不比第一次差超過 LOGPROB_DELTA → 採用重轉', { skip }, () => {
  const c = load();
  assert.deepEqual(c.evidence, [0.15, 0.15]);
  for (const k of ['noisySame', 'noisySameSlightlyWorse']) {
    assert.deepEqual([c[k].text, c[k].language, c[k].hint, c[k].redetected, c[k].calls], ['OK吧', 'zh', 'zh', true, [null, 'zh']], k);
  }
});

test('0.11.2 Codex#2 真的別語言：標籤語言機率低 → 不重轉（也不白轉第二次）；機率夠但重轉 avg_logprob 明顯變差 → 回第一次結果；兩者 log 欄位仍是第一次的偵測', { skip }, () => {
  const c = load();
  assert.deepEqual(pick(c.otherLangLowTag), { text: 'すごいですね', language: 'ja', hint: null, detectedLanguage: 'ja', detectedProbability: 0.51, redetected: false, calls: [null] });
  assert.deepEqual(pick(c.logprobWorse), { text: 'すごいですね', language: 'en', hint: null, detectedLanguage: 'en', detectedProbability: 0.5, redetected: false, calls: [null, 'zh'] });
  assert.deepEqual([c.noProbs.redetected, c.noProbs.calls], [false, [null]], 'all_language_probs 拿不到＝沒有證據，不重轉');
});

// ---- 切段（0.14.1 縮短等待）：真的 Segmenter＋真的 get_speech_timestamps，只換假 Silero 模型（test/fixtures/worker_segment_check.py） ----
const SEG_CHECK = path.join(__dirname, 'fixtures', 'worker_segment_check.py');
let seg = null;
function loadSeg() {
  if (seg) return seg;
  const r = spawnSync(VENV, ['-I', '-B', SEG_CHECK, WORKER_SCRIPT], { encoding: 'utf8', timeout: 120000, windowsHide: true });
  assert.equal(r.status, 0, r.stderr);
  seg = JSON.parse(r.stdout.trim().split('\n').pop());
  return seg;
}

test('0.14.1 VAD 常數集中：靜音門檻 350 ms、單段上限 5 秒；VadOptions 的參數由 vad_kwargs() 給（main 用它建），其餘照舊', { skip }, () => {
  const c = loadSeg().consts;
  assert.equal(c.MIN_SILENCE_MS, 350);
  assert.equal(c.MAX_UTTERANCE_S, 5);
  assert.deepEqual(c.vad, { threshold: 0.5, min_speech_duration_ms: 250, max_speech_duration_s: 5, min_silence_duration_ms: 350, speech_pad_ms: 200 });
  const src = fs.readFileSync(WORKER_SCRIPT, 'utf8');
  assert.match(src, /vad_options = VadOptions\(\*\*vad_kwargs\(\)\)/);
  assert.doesNotMatch(src, /min_silence_duration_ms=500|8 秒|500 ms/, '註解與參數不再寫舊值');
});

test('0.14.1 句尾：一句講完接靜音 → 送完 2.5 秒那塊就出段（舊的 500 ms 要等到 3.0 秒），整句一段、不掉字', { skip }, () => {
  const c = loadSeg().endOfSentence;
  assert.equal(c.pieces.length, 1, JSON.stringify(c.pieces));
  assert.equal(c.pieces[0].at, 2.5);
  assert.ok(c.lossless, JSON.stringify(c.speechSamples));
});

test('0.14.1 單段上限 5 秒：連續 12 秒沒停頓 → 3 段、每段 ≤ 5 秒；全部接起來與原音一模一樣（不掉、不重複）', { skip }, () => {
  const c = loadSeg().longNoPause;
  assert.equal(c.pieces.length, 3, JSON.stringify(c.pieces));
  for (const p of c.pieces) assert.ok(p.sec <= 5, JSON.stringify(p));
  assert.ok(c.lossless, JSON.stringify(c.speechSamples));
  for (let i = 1; i < c.pieces.length; i++) assert.ok(c.pieces[i].first > c.pieces[i - 1].last, '段與段依序銜接');
});

test('0.14.1 長句中間有不到門檻的小停頓（200 ms）：到上限時切在小停頓，不切在語音中間；不掉字', { skip }, () => {
  const c = loadSeg().longWithBreath;
  assert.equal(c.pieces.length, 2, JSON.stringify(c.pieces));
  const firstRunEnd = c.ramp[0] + 0.5 * (3.9 * 16000 - 1) / (6.9 * 16000);   // 第一段語音（3.9 秒）的最後一個樣本值
  assert.ok(Math.abs(c.pieces[0].last - firstRunEnd) < 1e-5, `第一段要剛好收在小停頓前：${c.pieces[0].last} vs ${firstRunEnd}`);
  assert.ok(c.lossless);
});

test('0.14.1 短段合併照舊：不到 1 秒的段與下一段間隔不到 1 秒就合併；合起來超過 5 秒上限就各自送（在兩段之間切、不掉字）', { skip }, () => {
  const s = loadSeg();
  assert.equal(s.shortMerge.pieces.length, 1, JSON.stringify(s.shortMerge.pieces));
  assert.ok(s.shortMerge.lossless);
  assert.equal(s.shortMergeCap.pieces.length, 2, JSON.stringify(s.shortMergeCap.pieces));
  assert.ok(s.shortMergeCap.pieces[0].sec < 1.5, JSON.stringify(s.shortMergeCap.pieces));
  assert.ok(s.shortMergeCap.lossless);
});

test('0.14.1 到上限切開後的短尾巴（< 250 ms，Silero 會當太短丟掉）不掉：接靜音 → 單獨送；接著又開口 → 併進下一段；一般句子後的極短雜訊照舊不出段', { skip }, () => {
  const s = loadSeg();
  for (const [sec, c] of Object.entries(s.capTail)) {
    assert.ok(c.lossless, `${sec} 秒：${JSON.stringify(c.speechSamples)} ${JSON.stringify(c.pieces)}`);
    for (const p of c.pieces) assert.ok(p.sec <= 5, `${sec} 秒：${JSON.stringify(p)}`);
  }
  assert.ok(s.capTailThenSpeech.lossless, JSON.stringify(s.capTailThenSpeech.speechSamples));
  assert.equal(s.capTailThenSpeech.pieces.length, 2, JSON.stringify(s.capTailThenSpeech.pieces));
  const b = s.blipAfterSentence;
  assert.equal(b.pieces.length, 1, JSON.stringify(b.pieces));
  assert.equal(b.speechSamples[0], 2.0 * 16000, '只有那句 2 秒，0.1 秒的雜訊不送');
  for (const [g, L] of Object.entries(s.blipAfterLongSentence)) {
    assert.equal(L.pieces.length, 1, `間隔 ${g} 秒：${JSON.stringify(L.pieces)}`);
    assert.equal(L.speechSamples[0], 4.3 * 16000, `間隔 ${g} 秒：長句靠靜音結束時不算「切剩的尾巴」，之後的 0.1 秒雜訊不送`);
  }
});

test('0.14.1 Codex#1 Silero 到上限前切在較早的小停頓（約 4 秒＋180–260 ms 停頓＋160–240 ms＋靜音）：最後那個短字不丟（因上限切開的接續語音都保留）', { skip }, () => {
  for (const [k, c] of Object.entries(loadSeg().capEarlyPause)) {
    assert.ok(c.lossless, `${k}：${JSON.stringify(c.speechSamples)} ${JSON.stringify(c.pieces)}`);
    for (const p of c.pieces) assert.ok(p.sec <= 5, `${k}：${JSON.stringify(p)}`);
  }
});

test('0.14.1 Codex#2 接續判斷用未加留白的語音邊界：靠靜音結束的長句（4.45 秒）後 530 ms 的 100 ms 孤立雜訊不出段', { skip }, () => {
  const c = loadSeg().isolatedNoise;
  assert.equal(c.pieces.length, 1, JSON.stringify(c.pieces));
  assert.equal(c.speechSamples[0], 4.45 * 16000, '只有那句，雜訊不送');
});

// ---- 暫定字幕（plans/imt-lite-live-interim.md 包 2、修訂 2）：真的 Segmenter／InterimPacer／run_loop，假 Silero＋假時鐘＋假引擎 ----
const INTERIM_CHECK = path.join(__dirname, 'fixtures', 'worker_interim_check.py');
let interim = null;
function loadInterim() {
  if (interim) return interim;
  const r = spawnSync(VENV, ['-I', '-B', '-X', 'utf8', INTERIM_CHECK, WORKER_SCRIPT], { encoding: 'utf8', timeout: 120000, windowsHide: true });
  assert.equal(r.status, 0, r.stderr);
  interim = JSON.parse(r.stdout.trim().split('\n').pop());
  return interim;
}
const gaps = (xs) => xs.slice(1).map((x, i) => Math.round((x - xs[i]) * 1000));

test('暫定字幕 常數：最短語音 400 ms、尾端靜音 100 ms、最少新增 350 ms、間隔 500–1800 ms（耗時×2.5）、預算 Whisper 450／Haas 150、暫停 5 秒、提高後下限 1000、Haas 暫定逾時 0.4 秒', { skip }, () => {
  assert.deepEqual(loadInterim().segment.consts, {
    MIN_INTERIM_SPEECH_MS: 400, INTERIM_TAIL_SILENCE_MS: 100, MIN_INTERIM_NEW_MS: 350, MIN_INTERIM_MS: 500, MAX_INTERIM_MS: 1800,
    INTERIM_DUTY_FACTOR: 2.5, INTERIM_BUDGET_MS: { whisper: 450, haas: 150 }, INTERIM_PAUSE_MS: 5000, RAISED_MIN_INTERIM_MS: 1000,
    HAAS_INTERIM_TIMEOUT_S: 0.4,
  });
});

test('暫定字幕 Segmenter：peek_interim 不消耗緩衝——每塊都 peek 與不 peek 切出的段一模一樣、不掉字；切出的段照舊能解包成 (audio, seq)，另帶語段編號與送出時間；peek 的編號＝同一句之後的定稿編號', { skip }, () => {
  const { plain, peeked, two } = loadInterim().segment;
  assert.ok(plain.lossless && peeked.lossless);
  assert.deepEqual(peeked.pieces, plain.pieces, '有沒有 peek 結果相同');
  assert.ok(peeked.peeks.filter(Boolean).every((p) => p.kept), 'peek 不動緩衝');
  const [piece] = plain.pieces;
  assert.equal(plain.pieces.length, 1);
  assert.ok(Number.isInteger(piece.utt));
  assert.ok(peeked.peeks.filter(Boolean).length >= 2, JSON.stringify(peeked.peeks));
  for (const p of peeked.peeks.filter(Boolean)) assert.equal(p.utt, piece.utt, '講話中 peek 到的是同一句');
  assert.equal(piece.first, 1000000, '第一個語音樣本在第一塊（sentAt 1000000）');
  assert.equal(piece.last, 1002000, '最後一個語音樣本（2.1 秒）在 2.0–2.5 秒那一塊');
  assert.equal(two.pieces.length, 2);
  assert.ok(two.pieces[1].utt > two.pieces[0].utt, '編號遞增');
  const second = two.peeks.filter((p) => p && p.at > two.pieces[0].at);
  assert.ok(second.length >= 1 && second.every((p) => p.utt === two.pieces[1].utt), JSON.stringify(two));
});

test('暫定字幕 Segmenter：尾端已經靜音（語音後 0.2 秒、還沒到切句門檻）→ 不做暫定（狀態判斷）；語音不到 400 ms 不做、剛好 400 ms 做；clear() 不重設編號（被清掉的號碼作廢、下一段用新號）', { skip }, () => {
  const s = loadInterim().segment;
  assert.equal(s.tailSilent, true);
  assert.equal(s.tooShort, true);
  assert.equal(s.justLongEnough, true);
  const [a, b, c] = s.clearUtt;
  assert.ok(a < b && b < c, JSON.stringify(s.clearUtt));
});

test('暫定字幕 InterimPacer（修訂 2 的預算優先於草案的「500 ms → 1250」）：間隔＝上次耗時×2.5、夾在 500–1800；超過預算 → 下一次間隔加倍；連續兩次超過 → 暫停 5 秒（中間有一次沒超過就歸零）；waitedMs＝暫定結束 − 定稿音訊抵達；最近 10 段定稿裡 3 段等超過 200 ms → 間隔下限提高到 1000', { skip }, () => {
  const p = loadInterim().pacer;
  assert.deepEqual(p.fast, [500, false, true]);
  assert.deepEqual(p.slow, [1050, false, true]);
  assert.equal(p.budget.interval, 1800, '600 ms×2.5＝1500，超過預算加倍＝3000，上限 1800');
  assert.equal(p.budget.ev1, null);
  assert.equal(p.budget.ev2, 'pause');
  assert.deepEqual(p.budget.pausedAt, [false, true]);
  assert.deepEqual(p.budgetReset, [null, true]);
  assert.equal(p.haasBudget, 1000, 'Haas 0.2 秒超過 150 → 500×2');
  assert.deepEqual(p.waited, [200, 300, 0, 0]);
  assert.deepEqual(p.raise.events, [false, false, false, false, false, false, true]);
  assert.equal(p.raise.floor, 1000);
  assert.equal(p.raisedInterval, 1000);
});

test('暫定字幕 主迴圈：快的引擎（30 ms）講話中每 0.5 秒一次；慢的（420 ms）間隔 ≥ 1050 ms；每次嘗試都有 transcribing(interim, attempt) 與 interim-done；暫定與之後的定稿同一個 uttId；收件匣有積壓時不做（只在最後一塊之後）；CPU、沒帶 interim 都不做', { skip }, () => {
  const L = loadInterim().loop;
  assert.ok(L.fast.starts.length >= 6, JSON.stringify(L.fast.starts));
  assert.ok(gaps(L.fast.starts).every((g) => g === 500), JSON.stringify(L.fast.starts));
  assert.deepEqual(L.fast.done.map((d) => d[0]), L.fast.attempts);
  assert.ok(L.fast.done.every((d) => d[1] === true));
  assert.deepEqual(L.fast.interims.map((i) => i.attempt), L.fast.attempts, '每次成功的嘗試都有一則 interim');
  assert.equal(L.fast.results.length, 1);
  assert.ok(L.fast.interims.every((i) => i.uttId === L.fast.results[0].uttId), '暫定與定稿同號');
  assert.ok(L.fast.interims.every((i, k) => k === 0 || i.audioMs > L.fast.interims[k - 1].audioMs), '暫定的音訊越來越長');
  assert.ok(L.fast.interims.every((i) => i.firstSentAt === 1000000), '語段第一塊的送出時間');
  assert.equal(L.fast.results[0].waitedMs, 0);
  assert.equal(L.fast.results[0].firstSentAt, 1000000);
  assert.equal(L.fast.results[0].lastSentAt, 1003500, '最後一個語音樣本（4.0 秒）在 3.5–4.0 秒那一塊');
  assert.ok(L.slow.starts.length >= 2, JSON.stringify(L.slow.starts));
  assert.ok(gaps(L.slow.starts).every((g) => g >= 1050), JSON.stringify(L.slow.starts));
  assert.deepEqual(L.slow.backoff, [], '預算內不退避');
  assert.ok(L.backlog.starts.length <= 1, JSON.stringify(L.backlog));
  const lastAck = L.backlog.types.lastIndexOf('ack');
  assert.ok(L.backlog.types.indexOf('transcribing') === -1 || L.backlog.types.indexOf('transcribing') > lastAck, '最後一塊確認之前沒有任何暫定');
  for (const k of ['cpu', 'off']) {
    assert.deepEqual([L[k].starts, L[k].interims, L[k].done], [[], [], []], k);
    assert.equal(L[k].results.length, 1, k);
    assert.ok(!L[k].types.includes('interim-done'), k);
  }
});

test('暫定字幕 主迴圈（修訂 2 第 3 條）：尾端已靜音那一塊不啟動暫定；暫定推論進行中收到句尾音訊 → 定稿的 waitedMs＝剩下的暫定時間（200 ms）；連續兩次超過預算 → 送 interim-backoff 並暫停 5 秒（第二句講話中不做暫定）', { skip }, () => {
  const L = loadInterim().loop;
  // 尾端：1.3 秒語音＋0.2 秒靜音的那一塊（第 3 塊，1.5 秒時到）不做暫定；前兩塊有做
  assert.ok(!L.tail.starts.includes(1.5), JSON.stringify(L.tail.starts));
  assert.ok(L.tail.starts.includes(0.5) && L.tail.starts.includes(1.0), JSON.stringify(L.tail.starts));
  assert.equal(L.tail.results.length, 1);
  const W = L.waited;
  assert.equal(W.results.length, 2, JSON.stringify(W.results));
  assert.equal(W.results[0].waitedMs, 200, JSON.stringify(W.results));
  assert.equal(W.starts.length, 2, `只有兩次暫定（之後暫停）：${JSON.stringify(W.starts)}`);
  assert.deepEqual(W.backoff, [{ type: 'interim-backoff', reason: 'budget', pauseMs: 5000 }]);
  assert.equal(W.results[1].waitedMs, 0, '暫停期間沒有暫定可等');
  assert.ok(W.results[1].uttId > W.results[0].uttId);
});

test('暫定字幕 主迴圈（修訂 2 第 4 條）：暫定失敗 → transcribing(interim) 後一定有 interim-done ok:false，不送 error／fatal、不算 Haas 連續失敗，定稿照常；推論後發現會話過期 → 不送 interim、照樣送 interim-done', { skip }, () => {
  const L = loadInterim().loop;
  assert.ok(L.fail.starts.length >= 2);
  assert.deepEqual(L.fail.done, L.fail.attempts.map((a) => [a, false]));
  assert.deepEqual([L.fail.interims, L.fail.errors], [[], []]);
  assert.equal(L.fail.results.length, 1, '定稿照常');
  assert.equal(L.failHaasFails, 0);
  assert.ok(L.stale.starts.length >= 1);
  assert.deepEqual(L.stale.interims, []);
  assert.deepEqual(L.stale.done, L.stale.attempts.map((a) => [a, false]));
});

test('暫定字幕 主迴圈（修訂 2 第 2 條）：同一會話 LAG_DROP 清空、VAD 例外清空、換會話之後，語段編號繼續遞增不重用；同一句的暫定與定稿同號；被清掉的那句沒有定稿', { skip }, () => {
  const u = loadInterim().loop.utt;
  assert.deepEqual(u.dropped, [100]);
  const rs = u.resultBySession;
  assert.equal(rs.length, 4, JSON.stringify(rs));
  const ids = rs.map((r) => r[1]);
  assert.ok(ids.every((x, i) => i === 0 || x > ids[i - 1]), `定稿編號遞增：${JSON.stringify(rs)}`);
  assert.deepEqual(rs.map((r) => r[0]), [1, 1, 1, 2]);
  const is = u.interimBySession;
  const iIds = is.map((r) => r[1]);
  assert.ok(iIds.every((x, i) => i === 0 || x >= iIds[i - 1]), `暫定編號不倒退：${JSON.stringify(is)}`);
  // 被 LAG_DROP 清掉的第 2 句（seq 50–51）有暫定、沒有定稿，它的號碼不再出現
  const cut = is.filter((r) => r[2] >= 50 && r[2] < 100).map((r) => r[1]);
  assert.ok(cut.length >= 1);
  assert.ok(cut.every((x) => !ids.includes(x)), '被清掉那句的號碼作廢');
  for (const id of ids) assert.ok(is.some((r) => r[1] === id), `定稿 ${id} 之前有同號的暫定`);
});

test('暫定字幕 HaasEngine.transcribe_interim：逾時 0.4 秒；連續失敗不累加 fails、不 fatal；成功回 (文字, ja, 1.0, None, None)；定稿的 transcribe 連續 3 次失敗照舊 fatal HAAS_UNAVAILABLE', { skip }, () => {
  const h = loadInterim().haas;
  assert.deepEqual(h.interimFails, Array(5).fill(['raise', 'HaasError']));
  assert.equal(h.fails, 0);
  assert.deepEqual(h.timeouts, [0.4, 0.4, 0.4, 0.4, 0.4, 0.4, 5, 5, 5], '暫定 5 次失敗＋1 次成功都是 0.4 秒；定稿照舊 5 秒');
  assert.deepEqual(h.interimOk, ['こんに', 'ja', 1, null, null]);
  assert.deepEqual(h.finalFails, [['raise', 'HaasError'], ['raise', 'HaasError'], ['exit', 1]]);
  assert.deepEqual(h.finalFatal, ['HAAS_UNAVAILABLE']);
});

test('暫定字幕：協定寫在檔頭（interim、interim-done、attempt、uttId、waitedMs、firstSentAt）；暫定不存檔（Dumper 只在定稿呼叫）；main() 交給 run_loop', () => {
  const src = fs.readFileSync(WORKER_SCRIPT, 'utf8');
  const head = src.slice(0, src.indexOf('import '));
  for (const k of ['"interim"', 'interim-done', 'attempt', 'uttId', 'waitedMs', 'firstSentAt', 'lastSentAt', 'interim-backoff']) assert.ok(head.includes(k), k);
  assert.equal((src.match(/dumper\.save\(/g) || []).length, 1);
  assert.match(src, /run_loop\(inbox, engine, seg, stale, dumper\)/);
});

// ---- YouTube 一般影片（plans/imt-lite-vod-speech.md 包 1、修訂 1 的 R1／R2）：真的 Segmenter／run_loop，假 Silero＋假時鐘＋假引擎 ----
const VOD_CHECK = path.join(__dirname, 'fixtures', 'worker_vod_check.py');
let vod = null;
function loadVod() {
  if (vod) return vod;
  const r = spawnSync(VENV, ['-I', '-B', '-X', 'utf8', VOD_CHECK, WORKER_SCRIPT], { encoding: 'utf8', timeout: 120000, windowsHide: true });
  assert.equal(r.status, 0, r.stderr);
  vod = JSON.parse(r.stdout.trim().split('\n').pop());
  return vod;
}
const SPAN_KEYS = ['endMs', 'endSeq', 'startMs', 'startSeq'];

test('一般影片 span：一般切段、長句到上限硬切、小停頓切開、短段合併、合起來超過上限各自送、短段等待逾時單獨送、切剩的尾巴、clear 之後、緩衝截斷——每段的 span 都等於用輸入塊算出的真實起訖（0 誤差）', { skip }, () => {
  const s = loadVod().spans;
  for (const k of ['endOfSentence', 'longNoPause', 'longWithBreath', 'shortMerge', 'shortMergeCap', 'holdStale', 'capTail', 'afterClear', 'maxBuffer']) {
    assert.ok(s[k].n >= 1, k);
    assert.ok(s[k].ok, `${k}：${JSON.stringify(s[k].rows)}`);
    for (const r of s[k].rows) assert.deepEqual(Object.keys(r.span).sort(), SPAN_KEYS, k);
  }
  assert.equal(s.longNoPause.n, 3);
  // 0.3 秒靜音後開口、講 2.1 秒：VAD 以 32 ms 一窗，語音從 0.32 秒算起、往前留白 200 ms；句尾 2.4 秒＋留白 200 ms（第 5 塊的 92 ms）
  assert.deepEqual(s.endOfSentence.rows[0].span, { startSeq: 0, startMs: 120, endSeq: 5, endMs: 92 });
});

test('一般影片 span：中間有一塊被 Node 端拒收（worker 看到的 seq 不連續）→ span 仍對到正確的 seq', { skip }, () => {
  const g = loadVod().spans.seqGap;
  assert.ok(g.ok, JSON.stringify(g.rows));
  const sp = g.rows[0].span;
  assert.ok(sp.startSeq <= 2 && sp.endSeq >= 4, JSON.stringify(sp));
});

test('一般影片 flush_all：講到一半 → 「語音開頭到緩衝結尾」切成一段（span 正確、語音一個不少）並清空；沒有語音 → 只清空；短段等待中也切出；語段編號單調不重設；之後 peek_interim 回 None；base_pos＝最後一塊的結尾', { skip }, () => {
  const f = loadVod().flush;
  const m = f.midSpeech;
  assert.deepEqual([m.before, m.n, m.ok, m.bufAfter, m.peek, m.endsAtBufferEnd], [0, 1, true, 0, true, true], JSON.stringify(m));
  assert.equal(m.speechIn[0], 1.7 * 16000, '語音一個樣本都不少');
  assert.deepEqual(m.pieceUtt, [m.uttBefore], '切出的段用進行中語段的編號');
  assert.ok(m.uttAfter > m.uttBefore);
  assert.deepEqual(m.base, m.lastChunk);
  const n = f.noSpeech;
  assert.deepEqual([n.n, n.bufAfter, n.peek], [0, 0, true]);
  assert.ok(n.uttAfter > n.uttBefore, '進行中語段的號碼作廢、不重用');
  assert.deepEqual(n.base, n.lastChunk);
  const h = f.held;
  assert.deepEqual([h.before, h.n, h.ok, h.bufAfter], [0, 1, true, 0], JSON.stringify(h));
  assert.equal(h.speechIn[0], 0.4 * 16000);
});

test('一般影片 主迴圈：audio 帶 vod:true 時 sentAt 超過 LAG_DROP_MS 也不丟、不發 dropped；不帶時照舊丟', { skip }, () => {
  const L = loadVod().loop;
  assert.deepEqual(L.lagVod, { dropped: 0, results: 1 });
  assert.equal(L.lagLive.results, 0);
  assert.ok(L.lagLive.dropped >= 1);
});

test('一般影片 主迴圈（R1）：flush 排在之前的音訊後面處理（所有塊確認之後才切）；新段的塊比切斷指令先到 → 仍是兩句、span 不跨段；flushSeg 晚到（已換段）→ 不切；連續三次換段 → 三段各自成句；暫停後沒有新塊 → flush 把最後一句切出來', { skip }, () => {
  const L = loadVod().loop;
  const f = L.flushOrder;
  assert.equal(f.results.length, 1);
  assert.ok(f.resultAt > f.lastAck, '切出的段在最後一塊確認之後');
  assert.deepEqual([f.results[0].span.endSeq, f.results[0].span.endMs], [f.nChunks - 1, 500], '涵蓋到最後一塊的結尾');
  const [x, y] = L.segSwitch.spans;
  assert.equal(L.segSwitch.spans.length, 2);
  assert.ok(x.endSeq <= L.segSwitch.aSeqs[L.segSwitch.aSeqs.length - 1], JSON.stringify(x));
  assert.ok(y.startSeq >= L.segSwitch.bSeqs[0], JSON.stringify(y));
  assert.equal(L.lateFlush.spans.length, 2, '晚到的切斷指令不會把第二段切成兩句');
  assert.equal(L.lateFlush.spans[1].startSeq, L.lateFlush.bSeqs[0]);
  assert.equal(L.threeSegs.spans.length, 3);
  L.threeSegs.spans.forEach((sp, i) => {
    const seqs = L.threeSegs.seqs[i];
    assert.ok(sp.startSeq >= seqs[0] && sp.endSeq <= seqs[seqs.length - 1], `第 ${i + 1} 段：${JSON.stringify(sp)}`);
  });
  const p = L.pauseFlush;
  assert.equal(p.results, 1);
  assert.deepEqual(p.settled[p.settled.length - 1], { seq: p.lastSeq, ms: 500 }, 'flush 之後 settled 推到最後一塊的結尾');
  assert.equal(p.types[p.types.length - 1], 'settled');
  assert.ok(p.types.lastIndexOf('result') < p.types.lastIndexOf('settled'), '結果先送、settled 後送');
});

test('一般影片 主迴圈（R2）：vod 會話每塊處理完回報 settled（只往前推、在對應結果之後）；直播不發 settled；直播的 result 只多 span、其他欄位不變；transcribing／error 帶 span；暫定帶 startSeq', { skip }, () => {
  const L = loadVod().loop;
  const st = L.flushOrder.settled;
  assert.ok(st.length >= L.flushOrder.nChunks);
  for (let i = 1; i < st.length; i++) assert.ok(st[i].seq > st[i - 1].seq || (st[i].seq === st[i - 1].seq && st[i].ms >= st[i - 1].ms), JSON.stringify(st));
  assert.equal(L.liveSettled, 0);
  assert.deepEqual(L.liveKeys, ['audioMs', 'detectedLanguage', 'detectedProbability', 'device', 'firstSentAt', 'hint', 'language', 'languageProbability',
    'lastSentAt', 'redetected', 'seq', 'session', 'span', 'text', 'type', 'uttId', 'waitedMs', 'whisperMs']);
  assert.deepEqual(L.transcribingSpan, [true]);
  assert.equal(L.errorSpan.length, 1);
  assert.deepEqual(Object.keys(L.errorSpan[0]).sort(), SPAN_KEYS);
  assert.ok(L.interimStart.length >= 1 && L.interimStart.every((x) => x === 0), JSON.stringify(L.interimStart));
});

test('一般影片：協定寫在檔頭（vod、seg、flush、span、settled、startSeq）', () => {
  const src = fs.readFileSync(WORKER_SCRIPT, 'utf8');
  const head = src.slice(0, src.indexOf('import '));
  for (const k of ['vod（選填', 'seg（選填', '"type":"flush"', '"span"', '"type":"settled"', 'startSeq']) assert.ok(head.includes(k), k);
});

test('0.11.2 修訂5：worker 以最近一塊音訊帶的 languages 為準（兩個轉文字呼叫點都帶），協定說明寫在檔頭', () => {
  const src = fs.readFileSync(WORKER_SCRIPT, 'utf8');
  assert.match(src, /cur_langs = parse_languages\(msg\.get\('languages'\)\)/);
  // 每個轉文字呼叫點（一般音訊、短段逾時；一般影片另有換段先切、flush 兩處）都帶 cur_langs
  const calls = src.match(/^\s+transcribe_pieces\(.*$/gm) || [];
  assert.ok(calls.length >= 2, JSON.stringify(calls));
  for (const c of calls) assert.match(c, /, cur_lang, cur_langs\)\r?$/, c);
  const head = src.slice(0, src.indexOf('import '));
  for (const k of ['languages', 'detectedLanguage', 'detectedProbability', 'redetected', 'OVERRIDE_BELOW']) assert.ok(head.includes(k), k);
});

test('開發用存檔開關：IMT_ASR_DUMP_DIR 沒設／空／相對路徑／資料夾不存在都不存檔也不建立資料夾；指到已存在的資料夾才存 16 kHz 單聲道 WAV＋一行紀錄，超過上限就停', { skip }, (t) => {
  const os = require('node:os');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'imt-dump-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const r = spawnSync(VENV, ['-I', '-B', path.join(__dirname, 'fixtures', 'worker_dump_check.py'), WORKER_SCRIPT, tmp], { encoding: 'utf8', timeout: 60000, windowsHide: true });
  assert.equal(r.status, 0, r.stderr);
  const c = JSON.parse(r.stdout.trim().split('\n').pop());
  assert.deepEqual([c.unset, c.empty, c.relative, c.missing, c.missingCreated], [true, true, true, true, false]);
  assert.deepEqual(c.wav, [1, 2, 16000, 16000]);
  assert.deepEqual(c.rows, [{ file: c.rows[0].file, text: 'こんにちは', language: 'ja', audioMs: 1000, whisperMs: 123 }]);
  assert.equal(c.nameOk, true);
  assert.equal(c.capped, 2, '上限 2：第三段不存');
  // 預設關閉寫在檔頭，而且只有 main() 一處讀這個開關
  const src = fs.readFileSync(WORKER_SCRIPT, 'utf8');
  assert.ok(src.slice(0, src.indexOf('import ')).includes('IMT_ASR_DUMP_DIR'));
  assert.equal((src.match(/make_dumper\(\)/g) || []).length, 1);
});

// ---- 受管的模型資料夾 --model-dir（plans/imt-lite-dist-stage2.md 2c）：真的 worker 程式碼＋假的 download_model ----
test('2c --model-dir（worker）：模型是 large-v3-turbo 時直接用那個資料夾、不找 HF 快取；沒帶或別的大小照舊找 HF 快取；資料夾不是絕對路徑或沒有 model.bin → 例外（WHISPER_MODEL_MISSING）；沒帶時參數解析結果和以前一模一樣', { skip }, (t) => {
  const os = require('node:os');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'imt-modeldir-'));
  t.after(() => { try { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); } catch { /* 留給系統清暫存 */ } });
  const r = spawnSync(VENV, ['-I', '-B', '-X', 'utf8', path.join(__dirname, 'fixtures', 'worker_modeldir_check.py'), WORKER_SCRIPT, tmp], { encoding: 'utf8', timeout: 60000, windowsHide: true });
  assert.equal(r.status, 0, r.stderr);
  const c = JSON.parse(r.stdout.trim().split('\n').pop());
  const base = { model: 'large-v3-turbo', device: 'auto', engine: 'whisper', haas_url: null, haas_model: null };
  assert.deepEqual(c.args[0], base);
  assert.deepEqual(c.args[1], base, '沒帶 --model-dir：沒有 model_dir 這個鍵');
  assert.deepEqual(c.args[2], { ...base, model_dir: c.good });
  assert.deepEqual(c.args[3], base, '--model-dir 後面沒有值：當沒帶');
  assert.deepEqual(c.managed, ['ok', c.good, []], '用受管資料夾，沒去找 HF 快取');
  assert.deepEqual(c.none, ['ok', 'HF:large-v3-turbo', [['large-v3-turbo', true]]]);
  assert.deepEqual(c.otherSize, ['ok', 'HF:small', [['small', true]]], '別的大小忽略 --model-dir');
  for (const k of ['noModelBin', 'missingDir', 'relative']) assert.deepEqual(c[k], ['raise', 'FileNotFoundError', []], k);
  assert.equal(c.managedModel, 'large-v3-turbo');
  const src = fs.readFileSync(WORKER_SCRIPT, 'utf8');
  assert.match(src, /model_path = resolve_model_path\(model_name, args\.get\('model_dir'\), download_model\)/);
  assert.ok(src.slice(0, src.indexOf('import ')).includes('--model-dir'), '檔頭寫明 --model-dir');
});

test('2c --model-dir（真的行程）：資料夾裡的 model.bin 是壞的 → WHISPER_LOAD_FAILED（真的拿那個資料夾去載入，而不是找空的 HF 快取）；同一個資料夾配 --model small → 忽略、照舊 WHISPER_MODEL_MISSING；資料夾沒有 model.bin → WHISPER_MODEL_MISSING', { skip, timeout: 240000 }, async (t) => {
  const os = require('node:os');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'imt-modeldir-run-'));
  t.after(() => { try { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); } catch { /* 留給系統清暫存 */ } });
  const emptyHome = path.join(tmp, 'hf');
  fs.mkdirSync(emptyHome);
  const env = { HF_HOME: emptyHome, HF_HUB_CACHE: path.join(emptyHome, 'hub'), HUGGINGFACE_HUB_CACHE: path.join(emptyHome, 'hub') };
  const junk = path.join(tmp, 'junk');
  fs.mkdirSync(junk);
  fs.writeFileSync(path.join(junk, 'model.bin'), 'not a model');
  fs.writeFileSync(path.join(junk, 'config.json'), '{}');
  const empty = path.join(tmp, 'empty');
  fs.mkdirSync(empty);
  const loaded = await runWorker(['--model-dir', junk, '--model', 'large-v3-turbo', '--device', 'cpu'], { env });
  const ignored = await runWorker(['--model-dir', junk, '--model', 'small', '--device', 'cpu'], { env });
  const missing = await runWorker(['--model-dir', empty, '--model', 'large-v3-turbo', '--device', 'cpu'], { env });
  assert.equal(loaded.code, 1);
  assert.deepEqual(loaded.msgs.map((m) => [m.type, m.code || m.state]), [['status', 'loading'], ['fatal', 'WHISPER_LOAD_FAILED']]);
  for (const r of [ignored, missing]) {
    assert.equal(r.code, 1);
    assert.deepEqual(r.msgs.map((m) => [m.type, m.code || m.state]), [['status', 'loading'], ['fatal', 'WHISPER_MODEL_MISSING']]);
  }
});

// ---- 辨識引擎 Haas（plans/imt-lite-live-haas.md 階段 1）：真的 worker 程式碼＋假的本機 HTTP 服務（不連真的 speech.cpp）----
const HAAS_CHECK = path.join(__dirname, 'fixtures', 'worker_haas_check.py');
const URL_CASES = require('./fixtures/haas-url-cases.json');
let haas = null;
function loadHaas(t) {
  if (haas) return haas;
  const os = require('node:os');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'imt-haas-'));
  try {
    const r = spawnSync(VENV, ['-I', '-B', '-X', 'utf8', HAAS_CHECK, WORKER_SCRIPT, tmp, path.join(__dirname, 'fixtures', 'haas-url-cases.json')], { encoding: 'utf8', timeout: 120000, windowsHide: true });
    assert.equal(r.status, 0, r.stderr);
    haas = JSON.parse(r.stdout.trim().split('\n').pop());
  } finally {
    // Windows 上剛寫完的檔可能還被掃毒程式開著：重試幾次，清不掉也不算測試失敗
    try { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); } catch { /* 留給系統清暫存 */ }
  }
  return haas;
}

test('Haas worker：位址規則和 live-haas.js 一模一樣（同一張表逐項比對）；模型名規則；非回送位址建構就丟錯、一個請求都沒送', { skip }, () => {
  const c = loadHaas();
  const { validateHaasUrl } = require('../live-haas');
  const js = URL_CASES.map(([u]) => { try { return validateHaasUrl(u); } catch { return null; } });
  assert.deepEqual(c.urls, URL_CASES.map(([, want]) => want));
  assert.deepEqual(c.urls, js, 'Python 與 Node 兩份實作結果相同');
  assert.deepEqual(c.models, [true, true, true, false, false, false, false, false, false, false]);
  assert.deepEqual(c.ctorReject, [['raise', 'ValueError'], ['raise', 'ValueError'], ['raise', 'ValueError'], ['raise', 'ValueError']]);
  assert.deepEqual(c.ctorRejectModel, ['raise', 'ValueError']);
  assert.equal(c.ctorRequests, 0);
});

test('Haas worker：啟動檢查通過＝GET /v1/models → POST 暖機；請求是 multipart（model、response_format=json、language=ja、16 kHz 單聲道 16-bit WAV）；localhost 改寫成 127.0.0.1', { skip }, () => {
  const c = loadHaas();
  assert.equal(c.base, true);
  assert.equal(c.load, 'ok');
  assert.deepEqual(c.loadPaths, [['GET', '/v1/models'], ['POST', '/v1/audio/transcriptions']]);
  assert.deepEqual(c.warmFields, { model: 'Haas-ja-v1.0', response_format: 'json', language: 'ja' });
  assert.deepEqual(c.warmWav, [1, 2, 16000, 8000], '0.5 秒');
  assert.equal(c.warmCt, true);
  assert.deepEqual(c.loadEmitted, [], 'load 自己不發任何訊息（ready 由 main 發）');
  assert.deepEqual(c.engineAttrs, ['haas', null, ['ja'], 'haas']);
  for (const k of ['okModelsKey', 'okArray']) assert.deepEqual(c.boot[k], ['ok'], `模型清單的其他寫法：${k}`);
});

test('Haas worker：轉一段——language 參數忽略（送出去永遠是 ja）、結果固定 ja／1.0、文字去頭尾空白；result 的欄位只有 Haas 多 engine:haas，有頻道語言清單也不重轉；Whisper 的結果欄位不變', { skip }, () => {
  const c = loadHaas();
  assert.deepEqual(c.transcribe, ['ok', ['ニュースです', 'ja', 1, null, null]]);
  assert.deepEqual(c.segFields, { model: 'Haas-ja-v1.0', response_format: 'json', language: 'ja' });
  assert.deepEqual(c.segWav, [1, 2, 16000, 16000]);
  assert.deepEqual(c.segment, { text: 'ニュースです', language: 'ja', languageProbability: 1, hint: null, detectedLanguage: 'ja', detectedProbability: 1, redetected: false, whisperMs: 250, engine: 'haas' });
  assert.equal(c.segmentRequests, 2, 'transcribe_segment 只送一個請求（不重轉）');
  assert.deepEqual(c.whisperKeys, ['detectedLanguage', 'detectedProbability', 'hint', 'language', 'languageProbability', 'redetected', 'text', 'whisperMs'], 'Whisper 的結果沒有 engine 欄位');
  assert.deepEqual(c.dumpKeys, [['audioMs', 'engine', 'file', 'language', 'text', 'whisperMs'], ['audioMs', 'file', 'language', 'text', 'whisperMs']], '存檔紀錄：只有 Haas 那一行多 engine');
});

test('Haas worker：單段失敗的分類——非 200、轉址（不跟隨：沒有第二個請求）、不是 JSON、沒有 text、回應超過 64 KB、逾時；訊息不含回應內容；空字串／超長文字照收（截到 2000 字）', { skip }, () => {
  const c = loadHaas();
  const one = [['POST', '/v1/audio/transcriptions']];
  assert.deepEqual(c.fail.http500, ['raise', 'HaasError', 'http-500', one]);
  assert.deepEqual(c.fail.http404, ['raise', 'HaasError', 'http-404', one]);
  assert.deepEqual(c.fail.redirect302, ['raise', 'HaasError', 'http-302', one], '302 不跟隨、只有一個請求');
  assert.deepEqual(c.fail.redirect307, ['raise', 'HaasError', 'http-307', one]);
  assert.deepEqual(c.fail.notJson, ['raise', 'HaasError', 'bad-json', one]);
  for (const k of ['noText', 'textNotString', 'array']) assert.deepEqual(c.fail[k], ['raise', 'HaasError', 'no-text', one], k);
  assert.deepEqual(c.fail.tooLarge, ['raise', 'HaasError', 'too-large', one]);
  assert.equal(c.fail.timeout[0], 'raise');
  assert.match(c.fail.timeout[1], /^(TimeoutError|timeout|URLError)$/);
  assert.deepEqual(c.okEdge, { empty: ['ok', ''], blank: ['ok', ''], long: 2000, justUnder: 2000 });
  assert.equal(c.leak, false, '回應內容不出現在任何訊息或 fatal 的 reason 裡');
});

test('Haas worker：不走代理——環境變數設了 HTTP_PROXY／ALL_PROXY，啟動檢查與轉文字的請求都直接到本機服務（代理一個都沒收到）；對照：預設的 urlopen 會走代理', { skip }, () => {
  const c = loadHaas();
  assert.equal(c.proxyLoad, 'ok');
  assert.deepEqual(c.proxyTranscribe, ['ok', 'こんにちは']);
  assert.equal(c.proxySeen, 0);
  assert.equal(c.proxyDirect, 3, '模型清單、暖機、一段');
  assert.ok(c.proxyControl >= 1, '對照組：同一個環境下預設的 urlopen 真的會走代理');
});

test('Haas worker：連續 3 段失敗 → fatal HAAS_UNAVAILABLE 後以 1 結束；中間成功一次就歸零（失敗 2、成功、失敗 2 都只是該段失敗）', { skip }, () => {
  const c = loadHaas();
  assert.deepEqual(c.streak.slice(0, 5), [
    ['raise', 'HaasError', 'http-500'], ['raise', 'HaasError', 'http-500'], ['ok', 'はい'],
    ['raise', 'HaasError', 'http-500'], ['raise', 'HaasError', 'http-500'],
  ]);
  assert.deepEqual(c.streak[5], ['exit', 1, { type: 'fatal', code: 'HAAS_UNAVAILABLE', reason: 'transcribe: http-500' }]);
});

test('Haas worker（Codex#3）：啟動檢查失敗都是 Haas 自己的 fatal、不發 ready——服務沒開／清單回錯 → HAAS_UNAVAILABLE（models）；清單沒有模型或大小寫不同 → HAAS_MODEL_MISSING（不送暖機）；暖機回 500／不是 JSON／沒有 text／轉址／逾時 → HAAS_UNAVAILABLE（warmup）', { skip }, () => {
  const b = loadHaas().boot;
  const fatalOf = (k) => { assert.deepEqual([b[k][0], b[k][1]], ['exit', 1], k); return b[k][2]; };
  assert.equal(fatalOf('down').code, 'HAAS_UNAVAILABLE');
  assert.match(fatalOf('down').reason, /^models: [A-Za-z]+$/);
  assert.deepEqual(fatalOf('models500'), { type: 'fatal', code: 'HAAS_UNAVAILABLE', reason: 'models: http-500' });
  assert.deepEqual(fatalOf('modelsNotJson'), { type: 'fatal', code: 'HAAS_UNAVAILABLE', reason: 'models: bad-json' });
  for (const k of ['modelMissing', 'modelCase']) {
    assert.deepEqual(fatalOf(k), { type: 'fatal', code: 'HAAS_MODEL_MISSING', reason: 'models' }, k);
    assert.deepEqual(b[k][3], [['GET', '/v1/models']], `${k}：找不到模型就不送暖機音訊`);
  }
  for (const [k, reason] of [['warmup500', 'warmup: http-500'], ['warmupNotJson', 'warmup: bad-json'], ['warmupNoText', 'warmup: no-text'], ['warmupRedirect', 'warmup: http-302']]) {
    assert.deepEqual(fatalOf(k), { type: 'fatal', code: 'HAAS_UNAVAILABLE', reason }, k);
    assert.deepEqual(b[k][3], [['GET', '/v1/models'], ['POST', '/v1/audio/transcriptions']], k);
    assert.deepEqual(b[k][4], ['fatal'], `${k}：只有一則 fatal，沒有 ready`);
  }
  assert.equal(fatalOf('warmupTimeout').code, 'HAAS_UNAVAILABLE');
  assert.match(fatalOf('warmupTimeout').reason, /^warmup: [A-Za-z]+$/);
  for (const k of Object.keys(b)) if (b[k][0] === 'exit') assert.notEqual(b[k][2].code, 'WHISPER_LOAD_FAILED', k);
});

test('Haas worker：啟動參數——不帶 --engine＝whisper（其餘預設不變）；--engine haas 帶位址與模型名；原始碼裡 Haas 模式不建暫存檔', { skip }, () => {
  const c = loadHaas();
  assert.deepEqual(c.args[0], { model: 'large-v3-turbo', device: 'auto', engine: 'whisper', haas_url: null, haas_model: null });
  assert.deepEqual(c.args[1], { model: 'small', device: 'cpu', engine: 'whisper', haas_url: null, haas_model: null });
  assert.deepEqual(c.args[2], { model: 'small', device: 'auto', engine: 'haas', haas_url: 'http://127.0.0.1:8080', haas_model: 'Haas-ja-v1.0' });
  assert.equal(c.args[3].engine, 'whisper', '--engine 後面沒有值：當沒帶');
  assert.deepEqual(c.tmpFiles, ['jsonl', 'wav', 'wav'], '暫存資料夾裡只有存檔開關寫的檔');
  const src = fs.readFileSync(WORKER_SCRIPT, 'utf8');
  assert.doesNotMatch(src, /import tempfile|NamedTemporaryFile|mkstemp/);
  assert.match(src, /build_opener\(urllib\.request\.ProxyHandler\(\{\}\), _NoRedirect\(\)\)/);
  const head = src.slice(0, src.indexOf('import '));
  for (const k of ['--engine', 'HAAS_UNAVAILABLE', 'HAAS_MODEL_MISSING', '不走任何代理', '不跟隨轉址', '回送位址']) assert.ok(head.includes(k), k);
});

// ---- 真的啟動 worker 行程（main()）：Haas 模式不載入 Whisper 模型。用空的 HF_HOME 讓「找模型」一定失敗來證明 ----
function runWorker(args, { env = {}, onReady } = {}) {
  const { spawn } = require('node:child_process');
  return new Promise((resolve, reject) => {
    const child = spawn(VENV, ['-I', '-u', WORKER_SCRIPT, ...args], { env: { ...process.env, ...env }, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
    const msgs = [];
    let buf = '';
    const timer = setTimeout(() => { child.kill(); reject(new Error(`worker 沒在時限內結束：${JSON.stringify(msgs)}`)); }, 90000);
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (c) => {
      buf += c;
      let i;
      while ((i = buf.indexOf('\n')) !== -1) {
        const line = buf.slice(0, i).trim();
        buf = buf.slice(i + 1);
        if (!line) continue;
        const m = JSON.parse(line);
        msgs.push(m);
        if (m.type === 'ready') { if (onReady) onReady(m); child.stdin.write('{"type":"shutdown"}\n'); child.stdin.end(); }
      }
    });
    child.stderr.on('data', () => {});
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => { clearTimeout(timer); resolve({ code, msgs }); });
  });
}

function fakeHaasServer(t, { models = ['Haas-ja-v1.0'] } = {}) {
  const http = require('node:http');
  const seen = [];
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      seen.push({ method: req.method, url: req.url, bytes: Buffer.concat(chunks).length, type: req.headers['content-type'] || '' });
      res.setHeader('Content-Type', 'application/json');
      if (req.url === '/v1/models') res.end(JSON.stringify({ object: 'list', data: models.map((id) => ({ id, object: 'model' })) }));
      else res.end(JSON.stringify({ text: 'テスト' }));
    });
  });
  t.after(() => new Promise((r) => { server.closeAllConnections?.(); server.close(r); }));
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({ seen, port: server.address().port })));
}

test('Haas worker（真的行程）：--engine haas → 模型清單與暖機過了就 ready（device haas、computeType null），不找也不載入 Whisper 模型；對照：同一個空的模型資料夾下，不帶 --engine 與 --engine whisper 都停在 WHISPER_MODEL_MISSING、訊息完全相同', { skip, timeout: 240000 }, async (t) => {
  const os = require('node:os');
  const emptyHome = fs.mkdtempSync(path.join(os.tmpdir(), 'imt-haas-hf-'));
  t.after(() => { try { fs.rmSync(emptyHome, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); } catch { /* 留給系統清暫存 */ } });
  const env = { HF_HOME: emptyHome, HF_HUB_CACHE: path.join(emptyHome, 'hub'), HUGGINGFACE_HUB_CACHE: path.join(emptyHome, 'hub'), HTTP_PROXY: 'http://127.0.0.1:9', ALL_PROXY: 'http://127.0.0.1:9' };
  const srv = await fakeHaasServer(t);
  const base = ['--model', 'large-v3-turbo', '--device', 'auto'];
  // 一個一個跑（每個行程都要載入相依套件；同時跑會拖慢整套測試裡其他計時類的測試）
  const plain = await runWorker(base, { env });
  const whisper = await runWorker([...base, '--engine', 'whisper'], { env });
  const haasRun = await runWorker([...base, '--engine', 'haas', '--haas-url', `http://127.0.0.1:${srv.port}`, '--haas-model', 'Haas-ja-v1.0'], { env });
  // 對照組：這個環境下 Whisper 一定找不到模型
  assert.equal(plain.code, 1);
  assert.deepEqual(plain.msgs.map((m) => [m.type, m.code || m.state]), [['status', 'loading'], ['fatal', 'WHISPER_MODEL_MISSING']]);
  assert.deepEqual(whisper.msgs, plain.msgs, '帶 --engine whisper 和不帶：訊息一模一樣');
  assert.equal(whisper.code, 1);
  // Haas：同一個環境照樣 ready
  assert.equal(haasRun.code, 0, JSON.stringify(haasRun.msgs));
  assert.deepEqual(haasRun.msgs.map((m) => m.type), ['status', 'ready']);
  const ready = haasRun.msgs[1];
  assert.deepEqual([ready.device, ready.computeType], ['haas', null]);
  assert.ok(Number.isInteger(ready.loadMs));
  assert.deepEqual(srv.seen.map((r) => [r.method, r.url]), [['GET', '/v1/models'], ['POST', '/v1/audio/transcriptions']], '設了代理環境變數也直接連到本機服務');
  assert.match(srv.seen[1].type, /^multipart\/form-data; boundary=/);
});

test('Haas worker（真的行程）：位址不是回送位址 → fatal HAAS_UNAVAILABLE（config）、沒有 ready、對外一個請求都沒有；服務沒開 → HAAS_UNAVAILABLE（models）；清單裡沒有模型 → HAAS_MODEL_MISSING', { skip, timeout: 240000 }, async (t) => {
  const srv = await fakeHaasServer(t, { models: ['other-model'] });
  const base = ['--model', 'large-v3-turbo', '--device', 'auto', '--engine', 'haas'];
  const net = require('node:net');
  const closedPort = await new Promise((resolve) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => resolve(p)); }); });
  const lan = await runWorker([...base, '--haas-url', `http://192.168.0.1:${srv.port}`, '--haas-model', 'Haas-ja-v1.0']);
  const noUrl = await runWorker([...base, '--haas-model', 'Haas-ja-v1.0']);
  const down = await runWorker([...base, '--haas-url', `http://127.0.0.1:${closedPort}`, '--haas-model', 'Haas-ja-v1.0']);
  const missing = await runWorker([...base, '--haas-url', `http://127.0.0.1:${srv.port}`, '--haas-model', 'Haas-ja-v1.0']);
  for (const r of [lan, noUrl]) {
    assert.equal(r.code, 1);
    assert.deepEqual(r.msgs.slice(1), [{ type: 'fatal', code: 'HAAS_UNAVAILABLE', reason: 'config' }]);
  }
  assert.equal(down.code, 1);
  assert.deepEqual(down.msgs.map((m) => [m.type, m.code || m.state]), [['status', 'loading'], ['fatal', 'HAAS_UNAVAILABLE']]);
  assert.match(down.msgs[1].reason, /^models: [A-Za-z]+$/);
  assert.equal(missing.code, 1);
  assert.deepEqual(missing.msgs.slice(1), [{ type: 'fatal', code: 'HAAS_MODEL_MISSING', reason: 'models' }]);
  assert.deepEqual(srv.seen.map((r) => [r.method, r.url]), [['GET', '/v1/models']], '只有「清單裡沒有模型」那一次問了清單；其餘沒有任何請求到這個服務');
});

// ---- 目標繁中：zh 而且含簡體專用字的段重轉一次（plans/yakuru-live-hant-retry.md）：真的 Engine＋假模型 ----
const HANT_CHECK = path.join(__dirname, 'fixtures', 'worker_hant_check.py');
let hantCases = null;
function loadHant() {
  if (hantCases) return hantCases;
  const r = spawnSync(VENV, ['-I', '-B', '-X', 'utf8', HANT_CHECK, WORKER_SCRIPT], { encoding: 'utf8', timeout: 60000, windowsHide: true });
  assert.equal(r.status, 0, r.stderr);
  hantCases = JSON.parse(r.stdout.trim().split('\n').pop());
  return hantCases;
}
const HANT_P = '以下是繁體中文的句子。';
// 現在傳給模型的參數（沒帶 hant 時要逐字相同：沒有 initial_prompt 鍵）
const PLAIN_CALL = (language) => ({ language, beam_size: 1, vad_filter: false, condition_on_previous_text: false, no_speech_threshold: 0.6 });
const PROMPT_CALL = { ...PLAIN_CALL('zh'), initial_prompt: HANT_P };
const hantPick = (o) => ({ text: o.text, language: o.language, hint: o.hint, detectedLanguage: o.detectedLanguage, redetected: o.redetected, hantRetry: o.hantRetry ?? null });

test('繁中重轉：zh 含簡體 → 以 language=zh＋提示重轉一次、採用繁體、hantRetry used；語言欄位不變；whisperMs 含重轉；常數與簡體字計數', { skip }, () => {
  const c = loadHant();
  assert.deepEqual(hantPick(c.used), { text: '在這裡。', language: 'zh', hint: null, detectedLanguage: 'zh', redetected: false, hantRetry: 'used' });
  assert.deepEqual(c.used.calls, [PLAIN_CALL(null), PROMPT_CALL]);
  assert.equal(c.used.whisperMs, 590);
  assert.equal(c.used.languageProbability, 0.89, '機率照第一次');
  assert.deepEqual(c.consts, [HANT_P, ['繁體中文', '以下是'], 3000]);
  assert.deepEqual(c.count, [1, 0, 0, 3]);
});

test('繁中重轉：不重轉——zh 不含簡體、ja／en（文字夾簡體字也一樣）、沒帶 hant（呼叫逐字相同、沒有 hantRetry 鍵）、CPU、前面已 ≥ 3000 ms、Haas', { skip }, () => {
  const c = loadHant();
  for (const k of ['noSimplified', 'ja', 'en', 'noHant', 'cpu', 'slow']) {
    assert.deepEqual(c[k].calls, [PLAIN_CALL(null)], k);
    assert.ok(!('hantRetry' in c[k]), k);
  }
  assert.equal(c.noHant.text, '就在这里');
  assert.deepEqual(c.noHantInterim.calls, [PLAIN_CALL(null)]);
  assert.ok(!('hantRetry' in c.noHantInterim));
  assert.deepEqual(Object.keys(c.noHantInterim).sort(), ['calls', 'device', 'language', 'text', 'whisperMs']);
  assert.deepEqual(c.haas, { calls: ['transcribe', 'interim'], seg: false, interim: false });
});

test('繁中重轉：重轉較差保留原文（kept）——空字串、簡體字沒變少、帶出提示詞、丟例外、字數暴減或暴增、只剩標點（單字與較長原文）；原文本來就有「以下是」、單字變繁體照樣採用', { skip }, () => {
  const c = loadHant();
  const orig = { retryEmpty: '就在这里', notFewer: '就在这里', leak: '就在这里', retryRaises: '就在这里', shrunk: '大家好这里是今天的直播内容',
    grown: '就在这里', punctOneChar: '这', punctLong: '就在这里说话' };
  for (const [k, text] of Object.entries(orig)) {
    assert.deepEqual([c[k].text, c[k].hantRetry], [text, 'kept'], k);
    assert.deepEqual(c[k].calls, [PLAIN_CALL(null), PROMPT_CALL], k);
  }
  assert.deepEqual([c.leakInOriginal.text, c.leakInOriginal.hantRetry], ['以下是這樣。', 'used']);
  assert.deepEqual([c.oneChar.text, c.oneChar.hantRetry], ['這。', 'used']);
});

test('繁中重轉（審查 R1）：轉寫途中因 CUDA 出錯降級到 CPU 才回簡體 → 定稿與暫定都不帶提示重轉；暫定前面已 ≥ 3000 ms 也不重轉', { skip }, () => {
  const c = loadHant();
  for (const k of ['degraded', 'interimDegraded']) {
    assert.equal(c[k].device, 'cpu', k);
    assert.ok(c[k].calls.every((x) => !('initial_prompt' in x)), k);
    assert.equal(c[k].calls.length, 2, `${k}：失敗那次＋CPU 上那次`);
    assert.ok(!('hantRetry' in c[k]), k);
    assert.equal(c[k].text, '就在这里', k);
  }
  assert.deepEqual(c.devices, ['cpu', 'cpu']);
  assert.deepEqual(c.interimSlow.calls, [PLAIN_CALL(null)]);
});

test('繁中重轉：帶了 language=zh 提示的段照樣重轉（hint 不變）；頻道語言重轉選中 zh 又含簡體 → 第三次以 zh＋提示；暫定也套用', { skip }, () => {
  const c = loadHant();
  assert.deepEqual(hantPick(c.hinted), { text: '在這裡。', language: 'zh', hint: 'zh', detectedLanguage: 'zh', redetected: false, hantRetry: 'used' });
  assert.deepEqual(c.hinted.calls, [PLAIN_CALL('zh'), PROMPT_CALL]);
  assert.deepEqual(hantPick(c.redetectZh), { text: '找安華對不起。', language: 'zh', hint: 'zh', detectedLanguage: 'en', redetected: true, hantRetry: 'used' });
  assert.deepEqual(c.redetectZh.calls, [PLAIN_CALL(null), PLAIN_CALL('zh'), PROMPT_CALL]);
  assert.deepEqual([c.interimUsed.text, c.interimUsed.language, c.interimUsed.hantRetry, c.interimUsed.whisperMs], ['在這裡。', 'zh', 'used', 590]);
  assert.deepEqual(c.interimUsed.calls, [PLAIN_CALL(null), PROMPT_CALL]);
});

test('繁中重轉 主迴圈：音訊帶 hant:true → 定稿與暫定都帶提示重轉、帶 hantRetry；同樣的音訊不帶 hant → 沒有帶提示的呼叫、訊息的鍵不變', { skip }, () => {
  const H = loadInterim().hant;
  assert.ok(H.on.interims.length >= 1, JSON.stringify(H.on));
  assert.equal(H.on.results.length, 1);
  for (const m of [...H.on.results, ...H.on.interims]) {
    assert.equal(m.hantRetry, 'used');
    assert.match(m.text, /這裡$/);
    assert.equal(m.language, 'zh');
  }
  assert.equal(H.on.prompted.length, H.on.results.length + H.on.interims.length);
  assert.ok(H.on.prompted.every((p) => p[0] === 'zh' && p[1] === HANT_P));
  assert.deepEqual(H.off.prompted, []);
  for (const m of [...H.off.results, ...H.off.interims]) {
    assert.equal(m.hantRetry, null);
    assert.match(m.text, /这里$/);
    assert.ok(!m.keys.includes('hantRetry'));
  }
  assert.deepEqual(H.off.results[0].keys, H.on.results[0].keys.filter((k) => k !== 'hantRetry'));
});

test('繁中重轉：簡體專用字表和 google-html.js 的 SIMPLIFIED_ONLY 一模一樣（只改一邊會失敗）；協定寫在檔頭', () => {
  const js = fs.readFileSync(path.join(__dirname, '..', 'google-html.js'), 'utf8');
  const py = fs.readFileSync(WORKER_SCRIPT, 'utf8');
  const a = js.match(/SIMPLIFIED_ONLY = new Set\(Array\.from\(\s*'([^']+)'\)\)/);
  const b = py.match(/^SIMPLIFIED_ONLY = frozenset\('([^']+)'\)/m);
  assert.ok(a && b, '兩邊都抽得出字表');
  const ca = Array.from(a[1]);
  const cb = Array.from(b[1]);
  assert.equal(new Set(ca).size, ca.length, 'google-html.js 沒有重複字');
  assert.equal(new Set(cb).size, cb.length, 'worker 沒有重複字');
  assert.deepEqual([...cb].sort(), [...ca].sort());
  const head = py.slice(0, py.indexOf('import '));
  for (const k of ['hant（選填', 'hantRetry', '"used"', '"kept"']) assert.ok(head.includes(k), k);
});
