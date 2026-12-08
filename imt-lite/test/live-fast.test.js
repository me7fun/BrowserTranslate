'use strict';
// live.js 的快速模式（plans/imt-lite-live-fast.md 修訂 1–4）：引擎固定在會話上、依引擎算就緒、本機程序依「使用中的會話」倒數釋放。
// Whisper、claude、PLaMo 都用記憶體裡的替身（PLaMo 管理器本身的行程行為在 live-plamo.test.js 用假 llama-server 測）。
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

function fakeWhisper(initial = 'ready') {
  const w = {
    events: new EventEmitter(),
    st: { state: initial, device: initial === 'ready' ? 'cuda' : null, errorCode: null, model: 'large-v3-turbo', restarts: 0, loadMs: 1 },
    sent: [], resets: [], ensure: [], stops: [], closed: false,
    getStatus: () => ({ ...w.st }),
    ensureStarted: (o = {}) => { w.ensure.push(o); if (w.st.state === 'stopped') w.set({ state: 'loading' }); return w.getStatus(); },
    sendAudio: (session, seq, pcm) => { w.sent.push({ session, seq, bytes: pcm.length }); return { accepted: true, dropped: false }; },
    reset: (session) => w.resets.push(session),
    stop: (why) => { w.stops.push(why); w.set({ state: 'stopped', device: null }); },
    onConfigChange: () => false,
    close: async () => { w.closed = true; },
    set(patch) { Object.assign(w.st, patch); w.events.emit('state', w.getStatus()); },
    result(session, text, extra = {}) { w.events.emit('result', { session, seq: 0, text, language: 'ja', audioMs: 1000, whisperMs: 50, ...extra }); },
  };
  return w;
}

function fakeTranslator() {
  const tr = {
    calls: [], resets: [], warmups: [], closed: false,
    translate: ({ text, targetLang }) => { tr.calls.push({ text, targetLang }); return Promise.resolve({ dst: `譯:${text}`, skip: false, ms: 7, usage: {} }); },
    warmup: () => { tr.warmups.push(1); return Promise.resolve({ ms: 1 }); },
    reset: (why) => tr.resets.push(why),
    close: async () => { tr.closed = true; },
    stats: () => ({ alive: false, processes: 0, sentences: 0, spawns: 0 }),
  };
  return tr;
}

// ensureStarted：stopped →（autoReady ? ready : loading）；error 只有 userInitiated 才重來
function fakePlamo({ autoReady = true } = {}) {
  const p = {
    events: new EventEmitter(),
    st: { state: 'stopped', errorCode: null },
    ensure: [], stops: [], resets: 0, calls: [], closed: false, autoReady,
    getStatus: () => ({ ...p.st }),
    ensureStarted: (o = {}) => {
      p.ensure.push(o);
      if (p.st.state === 'stopped' || (p.st.state === 'error' && o.userInitiated)) p.set({ state: p.autoReady ? 'ready' : 'loading', errorCode: null });
      return p.getStatus();
    },
    stop: (why) => { p.stops.push(why); p.set({ state: 'stopped', errorCode: null }); },
    reset: () => { p.resets += 1; },
    translate: ({ text, targetLang, srcLang, isValid }) => {
      p.calls.push({ text, targetLang, srcLang });
      if (isValid && !isValid()) return Promise.reject(Object.assign(new Error('x'), { code: 'CANCELLED' }));
      if (text.includes('QZFAIL')) return Promise.reject(Object.assign(new Error('x'), { code: 'PLAMO_TIMEOUT', ms: 16, retried: true }));
      if (text.includes('QZCRASH')) { p.set({ state: 'error', errorCode: 'PLAMO_CRASHED' }); return Promise.reject(Object.assign(new Error('x'), { code: 'PLAMO_CRASHED' })); }
      if (text.includes('QZNOISE')) return Promise.resolve({ dst: '', skip: true, reason: 'noise', ms: 0, retried: false });
      if (text.includes('QZSAME')) return Promise.resolve({ dst: '', skip: true, reason: 'target-lang', ms: 0, retried: false });
      return Promise.resolve({ dst: `快:${text}`, skip: false, ms: 3, retried: false, glossaryHits: 1 });
    },
    close: async () => { p.closed = true; },
    availability: () => ({ serverPath: 'S', modelPath: 'M', serverFound: true, modelFound: false }),
    set(patch) { Object.assign(p.st, patch); p.events.emit('state', p.getStatus()); },
  };
  return p;
}

function setup(t, { engine = 'plamo', releaseAfterSec = 15, iso = 'ok', plamo, whisperState = 'ready' } = {}) {
  const cfg = { current: deepMerge(defaultConfig(), { live: { engine, releaseAfterSec } }) };
  const store = { get: () => cfg.current };
  const whisper = fakeWhisper(whisperState);
  const translator = fakeTranslator();
  const pl = plamo || fakePlamo();
  const logs = [];
  const isoCalls = [];
  const ensureIsolation = () => {
    isoCalls.push(1);
    return iso === 'ok' ? Promise.resolve() : Promise.reject(Object.assign(new Error('x'), { code: 'ISOLATION_CHECK_FAILED' }));
  };
  const svc = createLiveService({
    store, log: { info: (s) => logs.push(String(s)), warn: (s) => logs.push(String(s)) },
    ensureIsolation, whisper, translator, plamo: pl,
  });
  t.after(() => svc.close());
  const pcm = Buffer.alloc(16000, 1).toString('base64');
  return {
    svc, cfg, whisper, translator, plamo: pl, logs, isoCalls,
    setEngine: (e) => { cfg.current = deepMerge(cfg.current, { live: { engine: e } }); },
    chunk: (sessionId, seq) => svc.chunk({ sessionId, seq, sampleRate: 16000, pcmBase64: pcm }),
    started: async (body = {}) => { const r = svc.start(body); await sleep(0); await sleep(0); return r; },
  };
}

test('修訂 1：Claude 不可用（隔離自檢失敗）時快速模式會話不等也不碰 Claude，照樣就緒並翻譯', async (t) => {
  const s = setup(t, { iso: 'fail' });
  const r = await s.started({});
  assert.equal(r.state, 'ready');
  assert.equal(s.isoCalls.length, 0, '不跑 ensureIsolation');
  assert.equal(s.translator.warmups.length, 0, '不預熱 claude');
  assert.deepEqual(s.plamo.ensure, [{ userInitiated: true }]);
  assert.deepEqual(s.whisper.ensure, [{ userInitiated: true }]);
  assert.equal(s.chunk(r.sessionId, 0).accepted, true);
  s.whisper.result(1, 'こんにちは');
  await until(() => s.plamo.calls.length === 1, 'plamo 翻');
  assert.deepEqual(s.plamo.calls[0], { text: 'こんにちは', targetLang: 'zh-TW', srcLang: 'ja' });
  assert.equal(s.translator.calls.length, 0, '不送 claude');
  const p = await s.svc.poll({ sessionId: r.sessionId });
  assert.deepEqual(p.items.map((it) => [it.src, it.dst, it.error]), [['こんにちは', '快:こんにちは', null]]);
  assert.ok(s.logs.some((l) => /event=sentence engine=plamo result=ok .*plamoMs=3 .*glossaryHits=1/.test(l)));
  assert.ok(!s.logs.some((l) => l.includes('こんにちは')), 'log 不含原文');
  assert.ok(s.logs.some((l) => l.includes('event=session-start engine=plamo')));
});

test('修訂 1：引擎在會話建立時固定——會話中改設定不影響這個會話；下一個會話才換', async (t) => {
  const s = setup(t);
  const r = await s.started({});
  s.setEngine('claude');
  s.whisper.result(1, 'A');
  await until(() => s.plamo.calls.length === 1, 'plamo');
  assert.equal(s.translator.calls.length, 0);
  const r2 = await s.started({});
  s.whisper.result(2, 'B');
  await until(() => s.translator.calls.length === 1, 'claude');
  assert.equal(s.plamo.calls.length, 1);
  assert.notEqual(r.sessionId, r2.sessionId);
});

test('修訂 1：就緒＝Whisper ready＋llama-server ready；任一載入中 → loading、不收音訊；llama-server 被釋放（stopped）→ standby，下一塊音訊叫它重新載入', async (t) => {
  const pl = fakePlamo({ autoReady: false });
  const s = setup(t, { plamo: pl });
  const r = await s.started({});
  assert.equal(r.state, 'loading');
  assert.equal(s.chunk(r.sessionId, 0).accepted, false);
  pl.set({ state: 'ready' });
  s.whisper.set({ state: 'loading' });
  assert.equal(s.chunk(r.sessionId, 1).state, 'loading');
  s.whisper.set({ state: 'ready' });
  assert.equal(s.chunk(r.sessionId, 2).accepted, true);
  pl.set({ state: 'stopped' });
  pl.ensure.length = 0;
  assert.equal((await s.svc.poll({ sessionId: r.sessionId })).state, 'standby');
  assert.equal(pl.ensure.length, 0, 'poll 不啟動');
  const c = s.chunk(r.sessionId, 3);
  assert.equal(c.accepted, false);
  assert.equal(pl.ensure.length, 1, 'chunk 叫 llama-server 重新載入');
  assert.equal(c.state, 'loading');
  // llama-server 載入失敗 → 會話狀態 error（錯誤碼照管理器的）
  pl.set({ state: 'error', errorCode: 'PLAMO_LOAD_FAILED' });
  const p = await s.svc.poll({ sessionId: r.sessionId });
  assert.deepEqual([p.state, p.errorCode], ['error', 'PLAMO_LOAD_FAILED']);
});

test('修訂 3／步驟 5：單句失敗 → 這句顯示原文（dst＝原文、不帶 error）並記 log、不擋下一句；語氣詞略過照 Claude 的 skip 路徑；崩潰＝會話終止性錯誤、不改用 Claude', async (t) => {
  const s = setup(t);
  const r = await s.started({});
  s.whisper.result(1, 'QZFAIL一句');
  s.whisper.result(1, '二句');
  s.whisper.result(1, 'QZNOISE');
  s.whisper.result(1, 'QZSAME');
  await until(() => s.plamo.calls.length === 4, '四句');
  await sleep(5);
  let p = await s.svc.poll({ sessionId: r.sessionId });
  assert.deepEqual(p.items.map((it) => [it.src, it.dst, it.skipped, it.error, it.reason]), [
    ['QZFAIL一句', 'QZFAIL一句', false, null, undefined],
    ['二句', '快:二句', false, null, undefined],
    ['QZNOISE', '', true, null, undefined],
    ['QZSAME', '', true, null, 'target-lang'],
  ]);
  assert.ok(s.logs.some((l) => /event=sentence engine=plamo result=PLAMO_TIMEOUT .*plamoMs=16 retried=true/.test(l)));
  s.whisper.result(1, 'QZCRASH');
  await until(() => s.plamo.calls.length === 5, 'crash');
  await sleep(5);
  p = await s.svc.poll({ sessionId: r.sessionId, after: p.cursor });
  assert.deepEqual([p.state, p.errorCode], ['error', 'PLAMO_CRASHED']);
  assert.deepEqual(p.items.map((it) => it.dst), ['QZCRASH'], '崩潰那句也顯示原文');
  assert.ok(s.whisper.resets.includes(1), 'Whisper 丟掉這個會話的緩衝');
  s.whisper.result(1, 'after');
  await sleep(10);
  assert.equal(s.plamo.calls.length, 5, '不再送句子');
  assert.equal(s.translator.calls.length, 0, '不改用 Claude');
  // 下一個會話（userInitiated）重新啟動 llama-server
  const r2 = await s.started({});
  assert.equal(r2.state, 'ready');
  assert.deepEqual(s.plamo.ensure.at(-1), { userInitiated: true });
});

test('修訂 2：會話結束後倒數 releaseAfterSec 才停掉 Whisper 與 llama-server；倒數期間新會話（廣告、換台）取消倒數、不重載', async (t) => {
  const s = setup(t, { releaseAfterSec: 1 });
  const r = await s.started({});
  s.svc.stop({ sessionId: r.sessionId });
  assert.ok(s.logs.some((l) => l.includes('event=release-armed target=whisper afterMs=1000')));
  assert.ok(s.logs.some((l) => l.includes('event=release-armed target=plamo afterMs=1000')));
  await sleep(400);
  assert.deepEqual([s.whisper.stops, s.plamo.stops], [[], []], '倒數中');
  const r2 = await s.started({});
  assert.ok(s.logs.some((l) => l.includes('event=release-cancel target=plamo')));
  await sleep(800);
  assert.deepEqual([s.whisper.stops, s.plamo.stops], [[], []], '新會話取消倒數');
  s.svc.stop({ sessionId: r2.sessionId });
  await until(() => s.whisper.stops.length === 1 && s.plamo.stops.length === 1, '到期釋放', 2500);
  assert.deepEqual([s.whisper.stops, s.plamo.stops], [['release'], ['release']]);
  assert.ok(s.logs.some((l) => l.includes('event=release target=plamo afterMs=1000')));
  // 倒數到期後馬上重開：重新啟動（管理器自己序列化舊行程的結束與新行程的啟動）
  const r3 = await s.started({});
  assert.equal(r3.state, 'loading');
  assert.deepEqual(s.plamo.ensure.at(-1), { userInitiated: true });
});

test('修訂 2：releaseAfterSec=0 ＝會話一結束立即釋放；但新會話取代舊會話（換台、別的分頁開始）時不釋放', async (t) => {
  const s = setup(t, { releaseAfterSec: 0 });
  const r = await s.started({});
  await s.started({}); // 取代
  assert.deepEqual([s.whisper.stops, s.plamo.stops], [[], []], '取代不釋放');
  const r3 = await s.started({});
  s.svc.stop({ sessionId: r3.sessionId });
  assert.deepEqual([s.whisper.stops, s.plamo.stops], [['release'], ['release']], '立即釋放');
  assert.ok(r.sessionId);
  // 過期（ttl）、停用的 /chunk 作廢也走同一條
});

test('修訂 2：從快速模式切到 Claude，llama-server 立即開始倒數（Claude 會話不會讓它留著）、Whisper 照留；切回快速模式重新載入', async (t) => {
  const s = setup(t, { releaseAfterSec: 1 });
  await s.started({});
  s.setEngine('claude');
  const r2 = await s.started({});
  assert.equal((await s.svc.poll({ sessionId: r2.sessionId })).state, 'ready');
  assert.ok(s.logs.some((l) => l.includes('event=release-armed target=plamo')));
  assert.ok(!s.logs.some((l) => l.includes('event=release-armed target=whisper')));
  await until(() => s.plamo.stops.length === 1, 'plamo 釋放', 2500);
  assert.deepEqual(s.whisper.stops, []);
  s.setEngine('plamo');
  const r3 = await s.started({});
  assert.equal(s.plamo.getStatus().state, 'ready');
  assert.equal(r3.state, 'ready');
});

test('修訂 2：啟動中（loading）就關閉 → 倒數照算、到期停掉載入中的 llama-server', async (t) => {
  const pl = fakePlamo({ autoReady: false });
  const s = setup(t, { plamo: pl, releaseAfterSec: 0 });
  const r = await s.started({});
  assert.equal(pl.getStatus().state, 'loading');
  s.svc.stop({ sessionId: r.sessionId });
  assert.deepEqual(pl.stops, ['release']);
  assert.equal(pl.getStatus().state, 'stopped');
});

test('停用：立刻作廢會話、停掉 Whisper 與 llama-server、取消倒數；close：關掉 llama-server；status 帶唯讀的 plamoServerFound／plamoModelFound／plamoState（不回傳路徑）', async (t) => {
  const s = setup(t, { releaseAfterSec: 1 });
  await s.started({});
  let st = s.svc.status();
  assert.deepEqual([st.plamoServerFound, st.plamoModelFound, st.plamoState], [true, false, 'ready']);
  assert.ok(!JSON.stringify(st).includes('"S"') && !JSON.stringify(st).includes('"M"'), '不回傳 PLaMo 路徑');
  const prev = s.cfg.current;
  s.cfg.current = deepMerge(prev, { live: { enabled: false } });
  s.svc.onSettingsChange(prev, s.cfg.current);
  assert.deepEqual(s.plamo.stops, ['disabled']);
  assert.ok(s.whisper.stops.includes('disabled'));
  await sleep(1200);
  assert.deepEqual(s.plamo.stops, ['disabled'], '倒數已取消，不會再停一次');
  st = s.svc.status();
  assert.equal(st.plamoState, 'stopped');
  await s.svc.close();
  assert.equal(s.plamo.closed, true);
});

test('Claude 會話行為不變：照樣跑隔離自檢與預熱、不碰 llama-server（不啟動、不 reset 以外的動作）', async (t) => {
  const s = setup(t, { engine: 'claude' });
  const r = await s.started({});
  assert.equal(s.isoCalls.length, 1);
  await until(() => s.translator.warmups.length === 1, 'warmup');
  assert.equal(s.plamo.ensure.length, 0);
  s.whisper.result(1, 'X');
  await until(() => s.translator.calls.length === 1, 'claude');
  assert.equal(s.plamo.calls.length, 0);
  s.svc.stop({ sessionId: r.sessionId });
  assert.ok(!s.logs.some((l) => l.includes('event=release-armed target=plamo')), 'llama-server 本來就停著：不倒數');
});
