'use strict';
// live.js 的 Google 翻譯引擎（live.engine＝'google'，plans/yakuru-google-all-tasks.md 3.5）：不跑 Claude 自檢、state 跟 Whisper；
// 一次只有一批在途、在途期間的句子下一輪併成一批；批與批之間的最小間隔；語氣詞與同語言略過；單批失敗句子顯示原文；
// 連續失敗或被限流 → 會話以 GOOGLE_* 結束（不改用別的引擎）；暫定只出原文；會話結束取消在途與等待中的批；一般影片的 settled 看得到在途的批。
// Whisper、claude、PLaMo、Google 都用記憶體裡的替身。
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

function fakeWhisper() {
  const w = {
    events: new EventEmitter(),
    st: { state: 'ready', device: 'cuda', errorCode: null, model: 'large-v3-turbo', restarts: 0, loadMs: 1 },
    sent: [], resets: [], ensure: [],
    getStatus: () => ({ ...w.st }),
    ensureStarted: (o = {}) => { w.ensure.push(o); return w.getStatus(); },
    sendAudio: (session, seq, pcm) => { w.sent.push({ session, seq, bytes: pcm.length }); return { accepted: true, dropped: false }; },
    reset: (session) => w.resets.push(session),
    stop: () => {},
    onConfigChange: () => false,
    close: async () => {},
    set(patch) { Object.assign(w.st, patch); w.events.emit('state', w.getStatus()); },
    result(session, text, extra = {}) { w.events.emit('result', { session, seq: 0, text, language: 'ja', audioMs: 1000, whisperMs: 50, ...extra }); },
    interim(session, text, uttId) { w.events.emit('interim', { session, seq: 0, uttId, spawn: 1, text, language: 'ja', audioMs: 500, whisperMs: 20 }); },
    settled(session, seq, ms) { w.events.emit('settled', { session, pos: { seq, ms } }); },
  };
  return w;
}

function fakeTranslator() {
  const tr = {
    calls: [], warmups: [],
    translate: ({ text }) => { tr.calls.push(text); return Promise.resolve({ dst: `譯:${text}`, skip: false, ms: 7, usage: {} }); },
    warmup: () => { tr.warmups.push(1); return Promise.resolve({ ms: 1 }); },
    reset: () => {},
    close: async () => {},
    stats: () => ({ alive: false, processes: 0, sentences: 0, spawns: 0 }),
  };
  return tr;
}

function fakePlamo() {
  const p = {
    events: new EventEmitter(), ensure: [], calls: [], resets: 0,
    getStatus: () => ({ state: 'stopped', errorCode: null }),
    ensureStarted: (o) => { p.ensure.push(o); return p.getStatus(); },
    stop: () => {}, reset: () => { p.resets += 1; },
    translate: (o) => { p.calls.push(o); return Promise.resolve({ dst: 'x', skip: false, ms: 1 }); },
    close: async () => {},
    availability: () => ({ serverFound: false, modelFound: false }),
  };
  return p;
}

// Google 替身（translateBatch 介面）：hold＝true 時每次呼叫都等手動放行；fail＝要丟的錯誤代碼（字串）或 'null'（每句回空白）
function fakeGoogle() {
  const g = {
    calls: [], pending: [], hold: false, fail: null, inflight: 0, maxInflight: 0,
    translateBatch: (texts, opts) => {
      const call = { texts: texts.slice(), opts, at: Date.now() };
      g.calls.push(call);
      g.inflight += 1;
      g.maxInflight = Math.max(g.maxInflight, g.inflight);
      const answer = () => {
        if (g.fail === 'null') return texts.map(() => '');
        if (g.fail) throw Object.assign(new Error(g.fail), { code: g.fail });
        return texts.map((t) => `G:${t}`);
      };
      const finish = (resolve, reject) => { g.inflight -= 1; call.doneAt = Date.now(); try { resolve(answer()); } catch (e) { reject(e); } };
      return new Promise((resolve, reject) => {
        if (opts.signal) {
          opts.signal.addEventListener('abort', () => { g.inflight -= 1; call.aborted = true; reject(Object.assign(new Error('c'), { code: 'CANCELLED' })); }, { once: true });
        }
        if (!g.hold) { Promise.resolve().then(() => { if (!call.aborted) finish(resolve, reject); }); return; }
        g.pending.push(() => { if (!call.aborted) finish(resolve, reject); });
      });
    },
    releaseAll() { const list = g.pending.splice(0); for (const f of list) f(); },
  };
  return g;
}

function setup(t, { gapMs = 0, interim = false, timeoutMs } = {}) {
  const cfg = { current: deepMerge(defaultConfig(), { live: { engine: 'google', interim } }) };
  const store = { get: () => cfg.current };
  const whisper = fakeWhisper();
  const translator = fakeTranslator();
  const plamo = fakePlamo();
  const google = fakeGoogle();
  const logs = [];
  const isoCalls = [];
  const holds = [];
  const ensureIsolation = () => { isoCalls.push(1); return Promise.resolve(); };
  const log = { info: (s) => logs.push(String(s)), warn: (s) => logs.push(String(s)) };
  const plamoHost = { hold: (w) => holds.push(w), release: () => {} };
  const svc = createLiveService({
    store, log, ensureIsolation, whisper, translator, plamo, plamoHost, google,
    limits: { googleMinGapMs: gapMs, ...(timeoutMs ? { googleTimeoutMs: timeoutMs } : {}) },
  });
  t.after(async () => { await svc.close(); });
  const pcm = Buffer.alloc(16000, 1).toString('base64');
  return {
    svc, whisper, translator, plamo, google, logs, isoCalls, holds, cfg,
    chunk: (sessionId, seq) => svc.chunk({ sessionId, seq, sampleRate: 16000, pcmBase64: pcm }),
    started: async (body = {}) => { const r = svc.start(body); await sleep(0); await sleep(0); return r; },
    poll: (sessionId, extra = {}) => s_poll(svc, sessionId, extra),
  };
}
const s_poll = (svc, sessionId, extra) => svc.poll({ sessionId, ...extra });

test('Google 會話：開始時不跑 Claude 自檢、不暖機、不碰 PLaMo；state 跟 Whisper；翻好的句子格式同 PLaMo；log 不含文字', async (t) => {
  const s = setup(t);
  s.whisper.set({ state: 'loading' });
  const r = await s.started({});
  assert.equal(r.state, 'loading', 'Whisper 還在載入');
  assert.equal(s.isoCalls.length, 0);
  assert.equal(s.translator.warmups.length, 0);
  assert.deepEqual(s.holds, [], '不 hold PLaMo');
  assert.equal(s.plamo.ensure.length, 0);
  s.whisper.set({ state: 'ready' });
  assert.equal((await s.poll(r.sessionId)).state, 'ready');
  s.whisper.set({ state: 'stopped' });
  assert.equal((await s.poll(r.sessionId)).state, 'standby');
  s.whisper.set({ state: 'ready' });
  assert.equal(s.chunk(r.sessionId, 0).accepted, true);
  s.whisper.result(1, 'こんにちは & <b>');
  await until(async () => (await s.poll(r.sessionId)).items.length === 1, '翻好');
  const p = await s.poll(r.sessionId);
  assert.deepEqual(p.items.map((it) => [it.src, it.dst, it.skipped, it.error, it.audioMs]), [['こんにちは & <b>', 'G:こんにちは & <b>', false, null, 1000]]);
  assert.equal(s.google.calls[0].opts.urgent, true);
  assert.equal(s.google.calls[0].opts.targetLang, 'zh-TW');
  assert.equal(s.translator.calls.length, 0, '不送 live-claude');
  assert.equal(s.plamo.calls.length, 0, '不送 PLaMo');
  assert.ok(s.logs.some((l) => /event=session-start engine=google/.test(l)));
  assert.ok(s.logs.some((l) => /event=sentence engine=google result=ok .*googleMs=\d+ .*batch=1/.test(l)), s.logs.join('\n'));
  assert.ok(!s.logs.some((l) => l.includes('こんにちは')), 'log 不含原文');
});

test('Google 會話：一次只有一批在途；在途期間進來的句子下一輪併成一批送', async (t) => {
  const s = setup(t);
  s.google.hold = true;
  const { sessionId } = await s.started({});
  s.whisper.result(1, 'A');
  await until(() => s.google.calls.length === 1, '第一批');
  s.whisper.result(1, 'B');
  s.whisper.result(1, 'C');
  await sleep(20);
  assert.equal(s.google.calls.length, 1, '在途時不送第二批');
  s.google.releaseAll();
  await until(() => s.google.calls.length === 2, '第二批');
  assert.deepEqual(s.google.calls[1].texts, ['B', 'C'], 'B、C 併成一批');
  s.google.releaseAll();
  await until(async () => (await s.poll(sessionId)).items.length === 3, '都好了');
  assert.deepEqual((await s.poll(sessionId)).items.map((it) => it.dst), ['G:A', 'G:B', 'G:C']);
  assert.equal(s.google.maxInflight, 1);
});

test('Google 會話：批與批之間至少隔 googleMinGapMs', async (t) => {
  const s = setup(t, { gapMs: 150 });
  const { sessionId } = await s.started({});
  s.whisper.result(1, 'A');
  await until(() => s.google.calls.length === 1 && s.google.calls[0].doneAt, '第一批完成');
  s.whisper.result(1, 'B');
  await until(() => s.google.calls.length === 2, '第二批', 2000);
  const gap = s.google.calls[1].at - s.google.calls[0].doneAt;
  assert.ok(gap >= 140, `間隔 ${gap} ms`);
  await until(async () => (await s.poll(sessionId)).items.length === 2, '都好了');
});

test('Google 會話：語氣詞 → skipped（reason noise）；Whisper 判的語言等於目標語言 → skipped（reason target-lang）；zh → zh-TW 照送；都不送 Google', async (t) => {
  const s = setup(t);
  const { sessionId } = await s.started({ targetLang: 'en' });
  s.whisper.result(1, 'えー');
  s.whisper.result(1, 'hello there', { language: 'en' });
  await until(async () => (await s.poll(sessionId)).items.length === 2, '略過');
  const items = (await s.poll(sessionId)).items;
  assert.deepEqual(items.map((it) => [it.src, it.dst, it.skipped, it.reason]), [['えー', '', true, 'noise'], ['hello there', '', true, 'target-lang']]);
  assert.equal(s.google.calls.length, 0);
  const z = setup(t);
  const r2 = await z.started({});
  z.whisper.result(1, '这是简体', { language: 'zh' });
  await until(async () => (await z.poll(r2.sessionId)).items.length === 1, 'zh 照送');
  assert.equal(z.google.calls.length >= 1, true);
});

test('Google 會話：同一批裡有略過的句子（語氣詞、同語言）→ 字幕照講話的順序出（略過的不搶在前面翻好的句子之前）', async (t) => {
  const s = setup(t);
  s.google.hold = true;
  const { sessionId } = await s.started({ targetLang: 'en' });
  s.whisper.result(1, 'A');
  await until(() => s.google.calls.length === 1, '第一批在途');
  s.whisper.result(1, 'B');
  s.whisper.result(1, 'already english', { language: 'en' });
  s.whisper.result(1, 'えー');
  s.whisper.result(1, 'C');
  s.google.releaseAll();
  await until(() => s.google.calls.length === 2, '第二批');
  assert.deepEqual(s.google.calls[1].texts, ['B', 'C'], '略過的不送');
  s.google.releaseAll();
  await until(async () => (await s.poll(sessionId)).items.length === 5, '都好了');
  const items = (await s.poll(sessionId)).items;
  assert.deepEqual(items.map((it) => [it.src, it.dst, it.skipped]), [['A', 'G:A', false], ['B', 'G:B', false], ['already english', '', true], ['えー', '', true], ['C', 'G:C', false]]);
  assert.deepEqual(items.map((it) => it.id), [1, 2, 3, 4, 5]);
});

test('Google 會話：單批失敗 → 這批每一句 dst＝原文、不帶 error；有任何一句翻出來就把連續失敗歸零', async (t) => {
  const s = setup(t);
  const { sessionId } = await s.started({});
  s.google.fail = 'GOOGLE_UNAVAILABLE';
  s.whisper.result(1, 'A');
  await until(async () => (await s.poll(sessionId)).items.length === 1, 'A');
  s.whisper.result(1, 'B');
  await until(async () => (await s.poll(sessionId)).items.length === 2, 'B');
  s.google.fail = null;
  s.whisper.result(1, 'C');
  await until(async () => (await s.poll(sessionId)).items.length === 3, 'C');
  s.google.fail = 'GOOGLE_UNAVAILABLE';
  s.whisper.result(1, 'D');
  s.whisper.result(1, 'E');
  await until(async () => (await s.poll(sessionId)).items.length === 5, 'D E');
  const p = await s.poll(sessionId);
  assert.deepEqual(p.items.map((it) => [it.src, it.dst, it.error]), [['A', 'A', null], ['B', 'B', null], ['C', 'G:C', null], ['D', 'D', null], ['E', 'E', null]]);
  assert.equal(p.state, 'ready', '中間成功過：還沒連續 3 批失敗');
  assert.equal(p.errorCode, null);
});

test('Google 會話（D2）：連續 3 批失敗 → 會話以 GOOGLE_UNAVAILABLE 結束；逾時與全部空白也算失敗、結束碼不用 TIMEOUT；不改用 Claude 或 PLaMo', async (t) => {
  for (const fail of ['GOOGLE_UNAVAILABLE', 'TIMEOUT', 'null', 'GOOGLE_BAD_RESPONSE']) {
    const s = setup(t);
    const { sessionId } = await s.started({});
    s.google.fail = fail;
    for (const x of ['A', 'B', 'C']) {
      s.whisper.result(1, x);
      await until(async () => (await s.poll(sessionId)).items.some((it) => it.src === x), `${fail} ${x}`);
    }
    const p = await s.poll(sessionId);
    const want = fail === 'GOOGLE_BAD_RESPONSE' ? 'GOOGLE_BAD_RESPONSE' : 'GOOGLE_UNAVAILABLE';
    assert.deepEqual([p.state, p.errorCode], ['error', want], fail);
    assert.deepEqual(p.items.map((it) => it.dst), ['A', 'B', 'C'], fail);
    const n = s.google.calls.length;
    s.whisper.result(1, 'D');
    await sleep(20);
    assert.equal(s.google.calls.length, n, `${fail}：結束後不再送`);
    assert.equal(s.translator.calls.length + s.plamo.calls.length, 0, fail);
  }
});

test('Google 會話（D2）：收到 GOOGLE_RATE_LIMITED 一次就結束（errorCode GOOGLE_RATE_LIMITED）', async (t) => {
  const s = setup(t);
  const { sessionId } = await s.started({});
  s.google.fail = 'GOOGLE_RATE_LIMITED';
  s.whisper.result(1, 'A');
  await until(async () => (await s.poll(sessionId)).errorCode === 'GOOGLE_RATE_LIMITED', '結束');
  const p = await s.poll(sessionId);
  assert.equal(p.state, 'error');
  assert.deepEqual(p.items.map((it) => [it.src, it.dst, it.error]), [['A', 'A', null]]);
  assert.ok(s.whisper.resets.includes(1), 'Whisper 丟掉緩衝');
});

test('Google 會話：暫定只出原文、不呼叫 Google', async (t) => {
  const s = setup(t, { interim: true });
  const { sessionId } = await s.started({ interim: true });
  s.whisper.interim(1, 'ちょっと待', 1);
  await sleep(20);
  const p = await s.poll(sessionId);
  assert.equal(p.interim.src, 'ちょっと待');
  assert.equal(p.interim.dst, '');
  assert.equal(s.google.calls.length, 0);
});

test('Google 會話：停止、被新會話取代、停用之後，在途的批被取消、等間隔中的那批不送', async (t) => {
  for (const how of ['stop', 'replace', 'disable']) {
    const s = setup(t, { gapMs: 200 });
    s.google.hold = true;
    const { sessionId } = await s.started({});
    s.whisper.result(1, 'A');
    await until(() => s.google.calls.length === 1, '在途');
    const signal = s.google.calls[0].opts.signal;
    if (how === 'stop') s.svc.stop({ sessionId });
    else if (how === 'replace') await s.started({});
    else { const prev = s.cfg.current; s.cfg.current = deepMerge(prev, { live: { enabled: false } }); s.svc.onSettingsChange(prev, s.cfg.current); }
    assert.equal(signal.aborted, true, `${how}：在途的批被取消`);
    await sleep(20);
    s.google.releaseAll();
    assert.equal(s.google.calls.length, 1, how);
  }
  // 間隔中被停止：等間隔的那批不送
  const g = setup(t, { gapMs: 200 });
  const { sessionId } = await g.started({});
  g.whisper.result(1, 'A');
  await until(() => g.google.calls.length === 1 && g.google.calls[0].doneAt, 'A 完成');
  g.whisper.result(1, 'B');
  await sleep(30);
  assert.equal(g.google.calls.length, 1, '還在等間隔');
  g.svc.stop({ sessionId });
  await sleep(250);
  assert.equal(g.google.calls.length, 1, '停止後不送');
});

test('Google 會話（一般影片）：一批在途時 settled 不超過那批最早一句的起點', async (t) => {
  const s = setup(t);
  s.google.hold = true;
  const { sessionId } = await s.started({ mode: 'vod' });
  s.whisper.settled(1, 3, 120);
  s.whisper.result(1, 'A', { span: { startSeq: 4, startMs: 40, endSeq: 6, endMs: 200 } });
  await until(() => s.google.calls.length === 1, '在途');
  s.whisper.settled(1, 9, 0);
  assert.deepEqual((await s.poll(sessionId)).settled, { seq: 4, ms: 40 }, '在途的批卡住 settled');
  s.google.releaseAll();
  await until(async () => (await s.poll(sessionId)).items.length === 1, '好了');
  const p = await s.poll(sessionId);
  assert.deepEqual(p.settled, { seq: 9, ms: 0 });
  assert.deepEqual(p.items[0].span, { startSeq: 4, startMs: 40, endSeq: 6, endMs: 200 });
});
