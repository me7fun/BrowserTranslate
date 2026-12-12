'use strict';
// 字幕開始時提示用哪個引擎（plans/yakuru-engine-hint.md）：腳本的純函式——engineNameOf、engineLabel、statusLabel 的優先順序、
// 直播的 liveEngineHintOf／livePollView、號碼牌傳輸層把 engine 帶給呼叫端、三語字串齊全
const test = require('node:test');
const assert = require('node:assert/strict');
const us = require('../userscript/translate.user.js');

const flush = () => new Promise((r) => setImmediate(r));

test('engineNameOf：只認 opus／sonnet／haiku／plamo／google；怪值、沒有、非物件 → 空字串', () => {
  for (const e of ['opus', 'sonnet', 'haiku', 'plamo', 'google']) assert.equal(us.engineNameOf({ engine: e }), e);
  for (const v of [{}, { engine: 'gpt' }, { engine: 'Google' }, { engine: 1 }, { engine: null }, null, undefined, 'google', ['google']]) {
    assert.equal(us.engineNameOf(v), '', JSON.stringify(v));
  }
  assert.equal(us.ENGINE_HINT_MS, 5000);
});

test('engineLabel：三語、各引擎；不認得 → 空字串', () => {
  const want = {
    'zh-TW': { opus: 'Claude（Opus）', sonnet: 'Claude（Sonnet）', haiku: 'Claude（Haiku）', plamo: '本機模型（PLaMo）', google: 'Google 翻譯' },
    en: { opus: 'Claude (Opus)', sonnet: 'Claude (Sonnet)', haiku: 'Claude (Haiku)', plamo: 'local model (PLaMo)', google: 'Google Translate' },
    ja: { opus: 'Claude Opus', sonnet: 'Claude Sonnet', haiku: 'Claude Haiku', plamo: 'ローカルモデル（PLaMo）', google: 'Google 翻訳' },
  };
  for (const lang of Object.keys(want)) {
    for (const e of Object.keys(want[lang])) assert.equal(us.engineLabel(e, lang), want[lang][e], `${lang} ${e}`);
    assert.equal(us.engineLabel('gpt', lang), '');
    assert.equal(us.engineLabel('', lang), '');
  }
});

test('三語字串：新鍵三語都有；用字和既有的直播字幕／影片語音字幕標題一致', () => {
  for (const lang of ['zh-TW', 'en', 'ja']) {
    for (const k of ['engHintSubs', 'engHintLive', 'engHintVod', 'engClaude', 'engPlamo']) {
      assert.equal(typeof us.MESSAGES[lang][k], 'string', `${lang} ${k}`);
    }
    assert.ok(us.MESSAGES[lang].engHintLive.startsWith(us.MESSAGES[lang].liveTitle), lang);
    assert.ok(us.MESSAGES[lang].engHintVod.startsWith(us.MESSAGES[lang].vodTitle), lang);
  }
  assert.equal(us.t('engHintVod', 'zh-TW', { engine: us.engineLabel('google', 'zh-TW') }), '影片語音字幕：Google 翻譯');
  assert.equal(us.t('engHintLive', 'en', { engine: us.engineLabel('haiku', 'en') }), 'Live captions: Claude (Haiku)');
  assert.equal(us.t('engHintLive', 'ja', { engine: us.engineLabel('plamo', 'ja') }), 'ライブ字幕：ローカルモデル（PLaMo）');
});

test('statusLabel：引擎提示排在最後——對齊中、停止原因、設定問題、翻譯中、廣告中都優先；目前段翻好、不在對齊中才出現', () => {
  const base = { playerOpen: true, feature: 'on', hasTrack: true, native: 'on', currentReady: true, engineHint: 'google' };
  assert.deepEqual(us.statusLabel(base), { key: 'engHintSubs' });
  assert.equal(us.statusLabel({ ...base, engineHint: '' }), null);
  assert.deepEqual(us.statusLabel({ ...base, aligning: true }), { key: 'aligning' });
  assert.deepEqual(us.statusLabel({ ...base, stopKey: 'googleUnavailable' }), { key: 'googleUnavailable' });
  assert.deepEqual(us.statusLabel({ ...base, settingsIssue: 'serverDown' }), { key: 'serverDown' });
  assert.deepEqual(us.statusLabel({ ...base, ad: true }), { key: 'adPlaying' });
  assert.deepEqual(us.statusLabel({ ...base, native: 'off' }), { key: 'needSubtitles' });
  assert.deepEqual(us.statusLabel({ ...base, currentReady: false, schedState: 'translating', done: 0, total: 2 }),
    { key: 'translating', params: { done: 0, total: 2 } });
  assert.equal(us.statusLabel({ ...base, feature: 'off' }), null);
});

test('直播：livePollView 保留認得的 engine；liveEngineHintOf 只看第一句真的有譯文的句子（略過、失敗、空白、沒標引擎的都不算）', () => {
  const it = (o) => ({ id: 1, src: 'a', dst: '甲', lang: 'ja', skipped: false, error: null, ...o });
  const v = us.livePollView({ state: 'ready', errorCode: null, cursor: 3, items: [it({ id: 1, engine: 'google' }), it({ id: 2, engine: 'gpt' }), it({ id: 3 })] });
  assert.deepEqual(v.items.map((x) => x.engine), ['google', undefined, undefined]);
  assert.equal(us.liveEngineHintOf([]), '');
  assert.equal(us.liveEngineHintOf([it({ engine: 'haiku' })]), 'haiku');
  assert.equal(us.liveEngineHintOf([
    it({ skipped: true, dst: '', reason: 'target-lang', engine: 'haiku' }),
    it({ error: 'LIVE_DROPPED', engine: 'haiku' }),
    it({ dst: '  ', engine: 'haiku' }),
    it({ dst: 'a' }),                       // 退回原文（沒標引擎）
    it({ engine: 'sonnet' }),
  ]), 'sonnet');
  assert.equal(us.liveEngineHintOf([it({ dst: 'a' })]), '');
  assert.equal(us.liveEngineHintOf(null), '');
});

test('號碼牌傳輸層：交件當場結束、取件 done 的 engine 原樣帶給呼叫端；沒有或不認得就不多這個鍵', async () => {
  const reqs = [];
  const tr = us.createTicketTransport({
    request(path, body, timeoutMs, cb) { const r = { path, body, cb }; reqs.push(r); return { abort() {} }; },
    setTimer: () => 1, clearTimer: () => {}, now: () => 0, onDiag: () => {},
  });
  const CUES = [{ id: 'c1', text: '譯' }];
  const out = [];
  for (const extra of [{ engine: 'google' }, { engine: 'gpt' }, {}]) {
    const h = tr.send({ cues: [{ id: 'c1', text: '句' }], targetLang: 'zh-TW' });
    h.promise.then((v) => out.push(v));
    await flush();
    reqs[reqs.length - 1].cb({ status: 200, json: { status: 'done', cues: CUES, ...extra }, xCache: 'MISS' });
    await flush();
  }
  assert.deepEqual(out, [{ cues: CUES, cached: false, engine: 'google' }, { cues: CUES, cached: false }, { cues: CUES, cached: false }]);
  // 取件
  const h = tr.send({ cues: [{ id: 'c2', text: '句' }], targetLang: 'zh-TW' });
  let got = null;
  h.promise.then((v) => { got = v; });
  await flush();
  reqs[reqs.length - 1].cb({ status: 202, json: { status: 'pending', ticket: '0'.repeat(23) + '1', pollWaitMs: 1000 } });
  await flush();
  const poll = reqs[reqs.length - 1];
  assert.equal(poll.path, '/translate/subtitles/poll');
  poll.cb({ status: 200, json: { results: [{ ticket: '0'.repeat(23) + '1', status: 'done', cues: CUES, cached: true, engine: 'plamo', fallback: 'plamo' }] } });
  await flush();
  assert.deepEqual(got, { cues: CUES, cached: true, fallback: 'plamo', engine: 'plamo' });
});
