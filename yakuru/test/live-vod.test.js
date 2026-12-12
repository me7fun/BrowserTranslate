'use strict';
// live.js 的 YouTube 一般影片會話（plans/imt-lite-vod-speech.md 包 3、修訂 1 的 R1／R2）：/start 的 mode、/chunk 的 seg、
// /poll 的 flushSeg／flushed／settled、項目的 span；直播會話的請求與回應逐字不變。
// Whisper、claude、PLaMo 都用記憶體裡的替身（worker 與管理器本身的行為另有測試）。
const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');

const { createLiveService } = require('../live');
const { defaultConfig, deepMerge } = require('../config');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(cond, label, timeoutMs = 3000) {
  const end = Date.now() + timeoutMs;
  for (;;) {
    if (await cond()) return;
    if (Date.now() > end) throw new Error(`等待逾時：${label}`);
    await sleep(5);
  }
}

const SPAN = (a, b) => ({ startSeq: a, startMs: 0, endSeq: b, endMs: 500 });

function fakeWhisper() {
  const w = {
    events: new EventEmitter(),
    st: { state: 'ready', device: 'cuda', errorCode: null, model: 'large-v3-turbo', restarts: 0, loadMs: 1 },
    sent: [], resets: [], flushes: [], flushOk: true,
    getStatus: () => ({ ...w.st }),
    ensureStarted: () => w.getStatus(),
    sendAudio: (...args) => { w.sent.push(args); return { accepted: true, dropped: false }; },
    flush: (session, seg) => { w.flushes.push([session, seg]); return w.flushOk; },
    reset: (session) => w.resets.push(session),
    stop: () => {},
    onConfigChange: () => false,
    close: async () => {},
    set(patch) { Object.assign(w.st, patch); w.events.emit('state', w.getStatus()); },
    // 新版 worker：result 一律帶 uttId／spawn／waitedMs／送出時間／span（manager 轉過來的樣子）
    result(session, text, uttId, span, extra = {}) {
      w.events.emit('result', { session, seq: 0, text, language: 'ja', languageProbability: 0.95, hint: null, detectedLanguage: 'ja', detectedProbability: 0.95,
        redetected: false, audioMs: 2500, whisperMs: 50, uttId, spawn: 1, waitedMs: 0, firstSentAt: 1000, lastSentAt: 3000, ...(span ? { span } : {}), ...extra });
    },
    interim(session, text, uttId, extra = {}) {
      w.events.emit('interim', { session, seq: 0, uttId, spawn: 1, text, language: 'ja', audioMs: 1500, whisperMs: 30, firstSentAt: 1000, lastSentAt: 2000, ...extra });
    },
    settled(session, seq, ms) { w.events.emit('settled', { session, pos: { seq, ms } }); },
  };
  return w;
}

function fakeTranslator() {
  const tr = {
    calls: [], holding: false, pending: [], fail: null,
    translate: ({ text }) => {
      tr.calls.push(text);
      if (tr.fail) return Promise.reject(Object.assign(new Error('x'), { code: tr.fail }));
      if (!tr.holding) return Promise.resolve({ dst: `譯:${text}`, skip: false, ms: 7, usage: {} });
      return new Promise((resolve) => tr.pending.push(() => resolve({ dst: `譯:${text}`, skip: false, ms: 7, usage: {} })));
    },
    warmup: () => Promise.resolve({ ms: 1 }),
    reset: () => {},
    close: async () => {},
    stats: () => ({}),
    releaseAll() { tr.pending.splice(0).forEach((f) => f()); },
  };
  return tr;
}

function fakePlamo() {
  const p = {
    events: new EventEmitter(),
    st: { state: 'ready', errorCode: null },
    fail: null,
    getStatus: () => ({ ...p.st }),
    ensureStarted: () => p.getStatus(),
    stop: () => {},
    reset: () => {},
    translate: ({ text }) => (p.fail ? Promise.reject(Object.assign(new Error('x'), { code: p.fail })) : Promise.resolve({ dst: `快:${text}`, skip: false, ms: 3, retried: false })),
    translateInterim: () => new Promise(() => {}),
    close: async () => {},
    availability: () => ({ serverFound: true, modelFound: true }),
  };
  return p;
}

function setup(t, { interim = false, engine = 'claude', limits = {} } = {}) {
  const cfg = { current: deepMerge(defaultConfig(), { live: { interim, engine } }) };
  const whisper = fakeWhisper();
  const translator = fakeTranslator();
  const plamo = fakePlamo();
  const logs = [];
  const svc = createLiveService({
    store: { get: () => cfg.current }, log: { info: (s) => logs.push(String(s)), warn: (s) => logs.push(String(s)) },
    ensureIsolation: () => Promise.resolve(), whisper, translator, plamo, limits,
  });
  t.after(() => svc.close());
  const pcm = Buffer.alloc(16000, 1).toString('base64');
  return {
    svc, cfg, whisper, translator, plamo, logs,
    started: async (body = {}) => { const r = svc.start(body); await sleep(0); await sleep(0); return r; },
    chunk: (sessionId, seq, extra = {}) => svc.chunk({ sessionId, seq, sampleRate: 16000, pcmBase64: pcm, ...extra }),
    poll: (sessionId, extra = {}) => svc.poll({ sessionId, ...extra }),
  };
}
const errCode = async (fn) => { try { await fn(); return 'OK'; } catch (e) { return `${e.status} ${e.code}`; } };

const START_KEYS = ['device', 'errorCode', 'sessionId', 'state', 'whisperState'];
const PLAIN_KEYS = ['cursor', 'device', 'droppedMs', 'errorCode', 'items', 'state', 'whisperState'];
const PLAIN_ITEM_KEYS = ['audioMs', 'dst', 'error', 'id', 'lang', 'skipped', 'src'];

test('直播會話逐字相同：/start 不帶 mode 或帶 live → 回應的鍵和以前一樣（沒有 mode）；/chunk 帶 seg 也照以前呼叫 sendAudio（5 個參數）；/poll 帶 flushSeg 不切、不回 flushed；worker 的 span／settled 不進回應', async (t) => {
  for (const body of [{}, { mode: 'live' }]) {
    const s = setup(t);
    const r = await s.started({ ...body, targetLang: 'en' });   // 目標 zh-TW 會多 { hant: true }（另有測試）；這裡鎖「和以前逐字相同」
    assert.deepEqual(Object.keys(r).sort(), START_KEYS, JSON.stringify(body));
    s.chunk(r.sessionId, 0, { seg: 3 });
    assert.equal(s.whisper.sent[0].length, 5, 'sendAudio(session, seq, pcm, hint, languages)');
    assert.deepEqual(s.whisper.sent[0].slice(0, 2), [1, 0]);
    s.whisper.result(1, '今日は', 2, SPAN(0, 1));
    s.whisper.settled(1, 2, 0);
    await until(() => s.translator.calls.length === 1, 'translate');
    await sleep(0);
    const p = await s.poll(r.sessionId, { flushSeg: 3 });
    assert.deepEqual(s.whisper.flushes, [], '直播不切');
    assert.deepEqual(Object.keys(p).sort(), PLAIN_KEYS);
    assert.deepEqual(p.items[0], { id: 1, src: '今日は', dst: '譯:今日は', lang: 'ja', skipped: false, error: null, audioMs: 2500 });
    assert.ok(!s.logs.some((l) => /mode=vod/.test(l)));
  }
});

test('驗證：mode 只收 live／vod（其他 400）；seg、flushSeg 要是非負整數（其他 400）', async (t) => {
  const s = setup(t);
  for (const v of ['VOD', 'dvr', 1, null, true]) assert.equal(await errCode(() => s.svc.start({ mode: v })), '400 INVALID_REQUEST', JSON.stringify(v));
  const { sessionId } = await s.started({ mode: 'vod' });
  for (const v of [-1, 1.5, '2', null]) assert.equal(await errCode(() => s.chunk(sessionId, 0, { seg: v })), '400 INVALID_REQUEST', `seg ${JSON.stringify(v)}`);
  for (const v of [-1, 1.5, '2', null]) assert.equal(await errCode(() => s.poll(sessionId, { flushSeg: v })), '400 INVALID_REQUEST', `flushSeg ${JSON.stringify(v)}`);
  assert.equal(await errCode(() => s.chunk(sessionId, 0, { seg: 0 })), 'OK');
});

test('一般影片會話：/start 帶 mode:vod → 回應多 mode:vod、log 標 mode=vod；/chunk 以 { vod: true, seg } 呼叫 sendAudio（沒帶 seg 就只有 vod）', async (t) => {
  const s = setup(t);
  const r = await s.started({ mode: 'vod' });
  assert.deepEqual(Object.keys(r).sort(), [...START_KEYS, 'mode'].sort());
  assert.equal(r.mode, 'vod');
  assert.ok(s.logs.some((l) => /event=session-start engine=claude .*mode=vod/.test(l)));
  s.chunk(r.sessionId, 0, { seg: 4 });
  s.chunk(r.sessionId, 1);
  assert.deepEqual(s.whisper.sent.map((a) => a[5]), [{ vod: true, seg: 4, hant: true }, { vod: true, hant: true }], '預設目標 zh-TW 另帶 hant');
});

test('一般影片會話（R1）：/poll 帶 flushSeg → 呼叫 whisper.flush(會話, 段號) 一次、回 flushed；沒寫出（worker 不在）→ 不回 flushed（腳本下次再帶）；不帶 → 不呼叫', async (t) => {
  const s = setup(t);
  const { sessionId } = await s.started({ mode: 'vod' });
  let p = await s.poll(sessionId);
  assert.deepEqual(s.whisper.flushes, []);
  assert.ok(!('flushed' in p));
  p = await s.poll(sessionId, { flushSeg: 2 });
  assert.deepEqual(s.whisper.flushes, [[1, 2]]);
  assert.equal(p.flushed, 2);
  s.whisper.flushOk = false;
  p = await s.poll(sessionId, { flushSeg: 3 });
  assert.deepEqual(s.whisper.flushes, [[1, 2], [1, 3]]);
  assert.ok(!('flushed' in p));
});

test('一般影片會話：項目帶 span——Claude 譯好、Claude 失敗、待翻溢出（LIVE_DROPPED）、辨識錯誤（item-error）都帶；worker 沒給 span 的項目不帶', async (t) => {
  const s = setup(t, { limits: { claudeBacklog: 1 } });
  const { sessionId } = await s.started({ mode: 'vod' });
  s.whisper.result(1, 'A', 2, SPAN(0, 1));
  await until(async () => (await s.poll(sessionId)).items.length === 1, 'A');
  s.translator.fail = 'CLAUDE_TIMEOUT';
  s.whisper.result(1, 'B', 3, SPAN(2, 3));
  await until(async () => (await s.poll(sessionId)).items.length === 2, 'B');
  s.translator.fail = null;
  s.translator.holding = true;
  s.whisper.result(1, 'C', 4, SPAN(4, 5));
  await until(() => s.translator.calls.includes('C'), 'C 翻譯中');
  s.whisper.result(1, 'D', 5, SPAN(6, 7));
  s.whisper.result(1, 'E', 6, SPAN(8, 9));          // backlog 1：D 被丟
  s.whisper.events.emit('item-error', { session: 1, seq: 0, code: 'WHISPER_TRANSCRIBE_ERROR', uttId: 7, spawn: 1, span: SPAN(10, 11) });
  s.whisper.events.emit('item-error', { session: 1, seq: 0, code: 'WHISPER_CRASHED' });
  s.translator.holding = false;
  s.translator.releaseAll();
  await until(async () => (await s.poll(sessionId)).items.length === 7, '全部');
  const items = (await s.poll(sessionId)).items;
  const by = (f) => items.find(f);
  assert.deepEqual(by((it) => it.src === 'A').span, SPAN(0, 1));
  assert.deepEqual([by((it) => it.src === 'B').error, by((it) => it.src === 'B').span], ['CLAUDE_TIMEOUT', SPAN(2, 3)]);
  assert.deepEqual([by((it) => it.src === 'D').error, by((it) => it.src === 'D').span], ['LIVE_DROPPED', SPAN(6, 7)]);
  assert.deepEqual(by((it) => it.error === 'WHISPER_TRANSCRIBE_ERROR').span, SPAN(10, 11));
  assert.ok(!('span' in by((it) => it.error === 'WHISPER_CRASHED')));
  assert.deepEqual(by((it) => it.src === 'C').span, SPAN(4, 5));
  assert.deepEqual(by((it) => it.src === 'E').span, SPAN(8, 9));
});

test('一般影片會話（快速模式）：PLaMo 譯好、單句失敗（退回原文）的項目也帶 span', async (t) => {
  const s = setup(t, { engine: 'plamo' });
  const { sessionId } = await s.started({ mode: 'vod' });
  s.whisper.result(1, 'A', 2, SPAN(0, 1));
  await until(async () => (await s.poll(sessionId)).items.length === 1, 'A');
  s.plamo.fail = 'PLAMO_TIMEOUT';
  s.whisper.result(1, 'B', 3, SPAN(2, 3));
  await until(async () => (await s.poll(sessionId)).items.length === 2, 'B');
  const items = (await s.poll(sessionId)).items;
  assert.deepEqual(items.map((it) => [it.dst, it.span]), [['快:A', SPAN(0, 1)], ['B', SPAN(2, 3)]]);
});

test('一般影片會話（R2）：/poll 的 settled＝worker 回報的位置與「還在翻譯（含排隊）的最早一句的起點」較早的那個；worker 還沒回報 → 不帶；作廢會話的回報不收', async (t) => {
  const s = setup(t);
  const { sessionId } = await s.started({ mode: 'vod' });
  assert.ok(!('settled' in (await s.poll(sessionId))), 'worker 還沒回報');
  s.whisper.settled(1, 3, 120);
  assert.deepEqual((await s.poll(sessionId)).settled, { seq: 3, ms: 120 });
  s.translator.holding = true;
  s.whisper.result(1, 'A', 2, { startSeq: 4, startMs: 40, endSeq: 6, endMs: 200 });
  await until(() => s.translator.calls.length === 1, '翻譯中');
  s.whisper.result(1, 'B', 3, SPAN(7, 8));
  s.whisper.settled(1, 9, 0);
  assert.deepEqual((await s.poll(sessionId)).settled, { seq: 4, ms: 40 }, '翻譯中的句子卡住 settled');
  s.translator.releaseAll();
  await until(() => s.translator.calls.length === 2, 'B 翻譯中');
  assert.deepEqual((await s.poll(sessionId)).settled, { seq: 7, ms: 0 }, 'A 好了，B 還在翻');
  s.translator.releaseAll();
  await until(async () => (await s.poll(sessionId)).items.length === 2, '都好了');
  assert.deepEqual((await s.poll(sessionId)).settled, { seq: 9, ms: 0 });
  s.whisper.settled(1, 8, 0);
  assert.deepEqual((await s.poll(sessionId)).settled, { seq: 9, ms: 0 }, '不倒退');
  s.whisper.settled(2, 20, 0);
  assert.deepEqual((await s.poll(sessionId)).settled, { seq: 9, ms: 0 }, '別的會話的回報不收');
});

test('一般影片會話：辨識程式重啟（狀態離開 ready：崩潰重啟、停掉）→ /poll 帶 resetSeq＝重啟時下一個 seq（之前送出的塊都不可靠了）；之後再重啟只會變大；還沒送過塊時不帶；直播會話不帶', async (t) => {
  const s = setup(t);
  const { sessionId } = await s.started({ mode: 'vod' });
  s.whisper.set({ state: 'loading' });
  s.whisper.set({ state: 'ready' });
  assert.ok(!('resetSeq' in (await s.poll(sessionId))), '還沒送過塊：不帶');
  for (let i = 0; i < 3; i++) s.chunk(sessionId, i, { seg: 1 });
  s.whisper.set({ state: 'loading' });
  s.whisper.set({ state: 'ready' });
  assert.equal((await s.poll(sessionId)).resetSeq, 3, '重啟在兩次取件之間完成也看得到');
  s.chunk(sessionId, 3, { seg: 1 });
  s.whisper.settled(1, 4, 0);
  let p = await s.poll(sessionId);
  assert.deepEqual([p.resetSeq, p.settled], [3, { seq: 4, ms: 0 }]);
  s.chunk(sessionId, 4, { seg: 1 });
  s.whisper.set({ state: 'stopped' });
  p = await s.poll(sessionId);
  assert.equal(p.resetSeq, 5);
  const live = setup(t);
  const r = await live.started({});
  live.chunk(r.sessionId, 0);
  live.whisper.set({ state: 'loading' });
  live.whisper.set({ state: 'ready' });
  assert.deepEqual(Object.keys(await live.poll(r.sessionId)).sort(), PLAIN_KEYS, '直播：回應逐字不變');
});

test('一般影片會話＋暫定：暫定帶 startSeq（vod 才有）；flush 切出的定稿（同一個語段）清掉暫定、interimRev 加一；直播會話的暫定沒有 startSeq', async (t) => {
  const s = setup(t, { interim: true });
  const { sessionId } = await s.started({ mode: 'vod', interim: true });
  s.whisper.interim(1, '今日は', 7, { startSeq: 3 });
  let p = await s.poll(sessionId, { interimRev: 0 });
  assert.equal(p.interim.startSeq, 3);
  const rev = p.interimRev;
  assert.ok(await s.poll(sessionId, { flushSeg: 1 }));
  s.whisper.result(1, '今日はいい天気', 7, SPAN(3, 5));
  await until(async () => (await s.poll(sessionId)).items.length === 1, '定稿');
  p = await s.poll(sessionId);
  assert.equal(p.interim, null);
  assert.ok(p.interimRev > rev);
  assert.deepEqual(p.items[0].span, SPAN(3, 5));
  const live = setup(t, { interim: true });
  const r = await live.started({ interim: true });
  live.whisper.interim(1, '今日は', 7, { startSeq: 3 });
  assert.ok(!('startSeq' in (await live.poll(r.sessionId)).interim));
});

test('繁中重轉：一般影片會話目標 zh-TW → { vod: true, seg, hant: true }；目標 en → 沒有 hant（plans/yakuru-live-hant-retry.md）', async (t) => {
  const s = setup(t);
  const a = await s.started({ mode: 'vod', targetLang: 'zh-TW' });
  s.chunk(a.sessionId, 0, { seg: 1 });
  assert.deepEqual(s.whisper.sent[0][5], { vod: true, seg: 1, hant: true });
  const b = await s.started({ mode: 'vod', targetLang: 'en' });
  s.chunk(b.sessionId, 0, { seg: 1 });
  assert.deepEqual(s.whisper.sent[1][5], { vod: true, seg: 1 });
});
