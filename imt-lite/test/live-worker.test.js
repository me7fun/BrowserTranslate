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

test('0.11.2 修訂5：worker 以最近一塊音訊帶的 languages 為準（兩個轉文字呼叫點都帶），協定說明寫在檔頭', () => {
  const src = fs.readFileSync(WORKER_SCRIPT, 'utf8');
  assert.match(src, /cur_langs = parse_languages\(msg\.get\('languages'\)\)/);
  assert.equal((src.match(/^\s+transcribe_pieces\(.*, cur_lang, cur_langs\)\r?$/gm) || []).length, 2);
  const head = src.slice(0, src.indexOf('import '));
  for (const k of ['languages', 'detectedLanguage', 'detectedProbability', 'redetected', 'OVERRIDE_BELOW']) assert.ok(head.includes(k), k);
});
