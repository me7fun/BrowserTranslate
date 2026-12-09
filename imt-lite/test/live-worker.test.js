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

const VENV = resolvePythonPath(defaultConfig());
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

test('0.11.2 修訂5：worker 以最近一塊音訊帶的 languages 為準（兩個轉文字呼叫點都帶），協定說明寫在檔頭', () => {
  const src = fs.readFileSync(WORKER_SCRIPT, 'utf8');
  assert.match(src, /cur_langs = parse_languages\(msg\.get\('languages'\)\)/);
  assert.equal((src.match(/^\s+transcribe_pieces\(.*, cur_lang, cur_langs\)\r?$/gm) || []).length, 2);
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
