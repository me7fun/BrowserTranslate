'use strict';
// live.js：直播字幕會話協調層（Whisper 與 claude 都用記憶體裡的替身，專測會話規則與競速）。
const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');

const { createLiveService, MAX_CHUNK_BYTES } = require('../live');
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
    sent: [], resets: [], ensure: [], stops: [], closed: false, nextSend: { accepted: true, dropped: false },
    getStatus: () => ({ ...w.st }),
    ensureStarted: (o = {}) => { w.ensure.push(o); return w.getStatus(); },
    sendAudio: (session, seq, pcm, language, languages) => {
      w.sent.push({ session, seq, bytes: pcm.length, ...(language === undefined ? {} : { language }), ...(languages === undefined ? {} : { languages }) });
      return { ...w.nextSend };
    },
    reset: (session) => w.resets.push(session),
    stop: (why) => w.stops.push(why),
    onConfigChange: (a, b) => a.live.whisperModel !== b.live.whisperModel,
    close: async () => { w.closed = true; },
    set(patch) { Object.assign(w.st, patch); w.events.emit('state', w.getStatus()); },
    result(session, text, extra = {}) { w.events.emit('result', { session, seq: 0, text, language: 'ja', audioMs: 1000, whisperMs: 50, ...extra }); },
  };
  return w;
}

// translate 預設立刻回「譯:原文」；hold() 之後的呼叫卡住，release(i) 放行第 i 筆
function fakeTranslator() {
  const tr = {
    calls: [], resets: [], closed: false, holding: false, pending: [],
    translate: ({ text, targetLang, isValid }) => {
      tr.calls.push({ text, targetLang });
      if (isValid && !isValid()) return Promise.reject(Object.assign(new Error('x'), { code: 'CANCELLED' }));
      if (text.includes('QZISO')) return Promise.reject(Object.assign(new Error('x'), { code: 'ISOLATION_CHECK_FAILED' }));
      if (text.includes('QZSAME')) return Promise.resolve({ dst: '', skip: true, reason: 'target-lang', ms: 7, usage: {} });
      if (text.includes('QZNOISE')) return Promise.resolve({ dst: '', skip: true, reason: 'noise', ms: 7, usage: {} });
      if (!tr.holding) return Promise.resolve({ dst: `譯:${text}`, skip: false, ms: 7, usage: { input_tokens: 3 } });
      return new Promise((resolve) => tr.pending.push(() => resolve({ dst: `譯:${text}`, skip: false, ms: 7, usage: {} })));
    },
    reset: (why) => tr.resets.push(why),
    warmups: [],
    warmupError: null,
    warmup: ({ targetLang, isValid }) => {
      tr.warmups.push({ targetLang, valid: isValid ? isValid() : true });
      return tr.warmupError ? Promise.reject(Object.assign(new Error('x'), { code: tr.warmupError })) : Promise.resolve({ ms: 5 });
    },
    close: async () => { tr.closed = true; },
    stats: () => ({ alive: false, processes: 0, sentences: 0, spawns: 0 }),
    releaseAll() { const p = tr.pending.splice(0); p.forEach((f) => f()); },
  };
  return tr;
}

function setup(t, { whisperState = 'ready', iso = 'ok', limits = {}, cfgPatch = {} } = {}) {
  const cfg = { current: deepMerge(defaultConfig(), cfgPatch) };
  const store = { get: () => cfg.current };
  const whisper = fakeWhisper(whisperState);
  const translator = fakeTranslator();
  const logs = [];
  let isoRelease;
  const isoP = iso === 'hold' ? new Promise((res, rej) => { isoRelease = { res, rej }; }) : null;
  const ensureIsolation = () => {
    if (iso === 'ok') return Promise.resolve();
    if (iso === 'fail') return Promise.reject(Object.assign(new Error('x'), { code: 'ISOLATION_CHECK_FAILED' }));
    return isoP;
  };
  const svc = createLiveService({
    store, log: { info: (s) => logs.push(String(s)), warn: (s) => logs.push(String(s)) },
    ensureIsolation, whisper, translator, limits,
  });
  t.after(() => svc.close());
  const pcm = (ms = 500, fill = 1) => Buffer.alloc(ms * 32, fill).toString('base64');
  return {
    svc, cfg, whisper, translator, logs, isoRelease: () => isoRelease,
    pcm,
    chunk: (sessionId, seq, extra = {}) => svc.chunk({ sessionId, seq, sampleRate: 16000, pcmBase64: pcm(), ...extra }),
    started: async (body) => { const r = svc.start(body); await sleep(0); await sleep(0); return r; },
  };
}
const errCode = (fn) => { try { const r = fn(); if (r && r.then) return r.then(() => 'OK', (e) => `${e.status} ${e.code}`); return 'OK'; } catch (e) { return `${e.status} ${e.code}`; } };

test('/start：回 32 位十六進位 sessionId 與狀態（不等自檢）；觸發 Whisper（userInitiated）並重置 claude', async (t) => {
  const s = setup(t, { iso: 'hold' });
  const r = s.svc.start({});
  assert.match(r.sessionId, /^[0-9a-f]{32}$/);
  assert.equal(r.state, 'isolation-check');
  assert.equal(r.errorCode, null);
  assert.equal(r.whisperState, 'ready');
  assert.deepEqual(s.whisper.ensure, [{ userInitiated: true }]);
  assert.ok(s.translator.resets.includes('session-start'));
  assert.equal(s.chunk(r.sessionId, 0).accepted, false, '自檢通過前不收音訊');
  assert.equal(s.whisper.sent.length, 0);
  s.isoRelease().res();
  await sleep(0); await sleep(0);
  const c = s.chunk(r.sessionId, 1);
  assert.deepEqual([c.accepted, c.state], [true, 'ready']);
  assert.deepEqual(s.whisper.sent, [{ session: 1, seq: 1, bytes: 16000 }]);
  assert.ok(!s.logs.some((l) => l.includes(r.sessionId)), 'log 不含 sessionId');
});

test('/start：停用 403、targetLang 不合法 400；預設用 general.targetLang', async (t) => {
  const s = setup(t, { cfgPatch: { general: { targetLang: 'ja' } } });
  assert.equal(errCode(() => s.svc.start({ targetLang: 'xx' })), '400 INVALID_REQUEST');
  assert.equal(errCode(() => s.svc.start([])), '400 INVALID_REQUEST');
  const r = await s.started(undefined);
  s.whisper.result(1, 'A');
  await until(() => s.translator.calls.length === 1, 'translate');
  assert.equal(s.translator.calls[0].targetLang, 'ja');
  s.cfg.current = deepMerge(s.cfg.current, { live: { enabled: false } });
  assert.equal(errCode(() => s.svc.start({})), '403 FEATURE_DISABLED');
  assert.ok(r.sessionId);
});

test('/chunk 驗證：sessionId、seq、sampleRate、base64、偶數位元組、長度上下限（2 秒以上 413）、seq 要遞增', async (t) => {
  const s = setup(t);
  const { sessionId } = await s.started({});
  const big = Buffer.alloc(MAX_CHUNK_BYTES + 2).toString('base64');
  const cases = [
    [() => s.svc.chunk(null), '400 INVALID_REQUEST'],
    [() => s.chunk('nothex', 0), '400 INVALID_REQUEST'],
    [() => s.chunk(sessionId, -1), '400 INVALID_REQUEST'],
    [() => s.chunk(sessionId, 1.5), '400 INVALID_REQUEST'],
    [() => s.chunk(sessionId, 0, { sampleRate: 48000 }), '400 INVALID_REQUEST'],
    [() => s.chunk(sessionId, 0, { pcmBase64: '' }), '400 INVALID_REQUEST'],
    [() => s.chunk(sessionId, 0, { pcmBase64: 'a$bc' }), '400 INVALID_REQUEST'],
    [() => s.chunk(sessionId, 0, { pcmBase64: Buffer.alloc(3201).toString('base64') }), '400 INVALID_REQUEST'],
    [() => s.chunk(sessionId, 0, { pcmBase64: Buffer.alloc(100).toString('base64') }), '400 INVALID_REQUEST'],
    [() => s.chunk(sessionId, 0, { pcmBase64: big }), '413 PAYLOAD_TOO_LARGE'],
    [() => s.chunk('0'.repeat(32), 0), '404 SESSION_NOT_FOUND'],
  ];
  for (const [fn, want] of cases) assert.equal(errCode(fn), want);
  assert.equal(s.chunk(sessionId, 0, { pcmBase64: Buffer.alloc(MAX_CHUNK_BYTES).toString('base64') }).accepted, true, '剛好 2 秒可以');
  assert.equal(errCode(() => s.chunk(sessionId, 0)), '400 INVALID_REQUEST', 'seq 沒有遞增');
  assert.equal(s.whisper.sent.length, 1);
});

test('Whisper 閒置釋放（stopped）時狀態是 standby；/chunk 會叫它重新載入、這一塊不收；/poll 不會', async (t) => {
  const s = setup(t, { whisperState: 'stopped' });
  const r = await s.started({});
  s.whisper.ensure.length = 0;
  assert.equal((await s.svc.poll({ sessionId: r.sessionId })).state, 'standby');
  assert.equal(s.whisper.ensure.length, 0, 'poll 不啟動 worker');
  const c = s.chunk(r.sessionId, 0);
  assert.equal(c.accepted, false);
  assert.equal(s.whisper.ensure.length, 1);
  s.whisper.set({ state: 'error', errorCode: 'WHISPER_MODEL_MISSING' });
  const p = await s.svc.poll({ sessionId: r.sessionId });
  assert.deepEqual([p.state, p.errorCode], ['error', 'WHISPER_MODEL_MISSING']);
});

test('管線：Whisper 結果 → claude → /poll 領到 { id, src, dst, lang }；cursor 往後領、不重複；空白文字不送 claude', async (t) => {
  const s = setup(t);
  const { sessionId } = await s.started({});
  s.whisper.result(1, '  ');
  s.whisper.result(1, 'QZSRC-A');
  await until(() => s.translator.calls.length === 1, 'translate');
  const p1 = await s.svc.poll({ sessionId, after: 0 });
  assert.equal(p1.cursor, 1);
  assert.deepEqual(p1.items, [{ id: 1, src: 'QZSRC-A', dst: '譯:QZSRC-A', lang: 'ja', skipped: false, error: null, audioMs: 1000 }]);
  const p2 = await s.svc.poll({ sessionId, after: p1.cursor });
  assert.deepEqual(p2.items, []);
  s.whisper.result(2, '別的會話（不該收）');
  s.whisper.result(1, 'QZSRC-B');
  await until(async () => (await s.svc.poll({ sessionId, after: 1 })).items.length === 1, 'B');
  assert.equal(s.translator.calls.length, 2);
  assert.ok(!s.logs.some((l) => l.includes('QZSRC') || l.includes('譯:')), 'log 不含原文與譯文');
});

test('claude 落後：待翻最多 4 句，超過丟最舊（error LIVE_DROPPED、原文保留）；完成順序與 cursor 一致、不漏', async (t) => {
  const s = setup(t);
  const { sessionId } = await s.started({});
  s.translator.holding = true;
  for (const x of ['S1', 'S2', 'S3', 'S4', 'S5', 'S6']) s.whisper.result(1, x);
  await until(() => s.translator.calls.length === 1, '第一句在途');
  // S1 在途；S2–S6 待翻（5 句）→ 丟最舊的 S2
  const mid = await s.svc.poll({ sessionId, after: 0 });
  assert.deepEqual(mid.items.map((i) => [i.id, i.src, i.error]), [[1, 'S2', 'LIVE_DROPPED']]);
  s.translator.holding = false;
  s.translator.releaseAll();
  await until(async () => (await s.svc.poll({ sessionId, after: mid.cursor })).items.length === 5, '其餘完成');
  const rest = await s.svc.poll({ sessionId, after: mid.cursor });
  assert.deepEqual(rest.items.map((i) => [i.id, i.src, i.dst]), [[2, 'S1', '譯:S1'], [3, 'S3', '譯:S3'], [4, 'S4', '譯:S4'], [5, 'S5', '譯:S5'], [6, 'S6', '譯:S6']]);
});

test('0.11.1 claude 忙碌中先排一句日文、再來兩句中文：日文句不被擠掉（待翻上限 4），三句都照順序翻', async (t) => {
  const s = setup(t, { cfgPatch: { general: { targetLang: 'zh-TW' } } });
  const { sessionId } = await s.started({});
  s.translator.holding = true;
  s.whisper.result(1, '在途', { language: 'zh' });
  await until(() => s.translator.calls.length === 1, '第一句在途');
  s.whisper.result(1, 'こんにちは', { language: 'ja' });
  s.whisper.result(1, '大家好', { language: 'zh' });
  s.whisper.result(1, '歡迎', { language: 'zh' });
  assert.deepEqual((await s.svc.poll({ sessionId })).items, [], '沒有句子被丟');
  s.translator.holding = false;
  s.translator.releaseAll();
  await until(async () => (await s.svc.poll({ sessionId })).items.length === 4, '四句完成');
  const items = (await s.svc.poll({ sessionId })).items;
  assert.deepEqual(items.map((i) => [i.src, i.error]), [['在途', null], ['こんにちは', null], ['大家好', null], ['歡迎', null]]);
});

test('取代：新的 /start 讓舊會話作廢（409 SESSION_REPLACED）、worker reset 舊會話、claude 重開；/stop 舊的仍是 200', async (t) => {
  const s = setup(t);
  const a = await s.started({});
  const b = await s.started({});
  assert.notEqual(a.sessionId, b.sessionId);
  assert.deepEqual(s.whisper.resets, [1]);
  assert.ok(s.translator.resets.includes('session-replaced'));
  assert.equal(await errCode(() => s.svc.poll({ sessionId: a.sessionId })), '409 SESSION_REPLACED');
  assert.equal(errCode(() => s.chunk(a.sessionId, 5)), '409 SESSION_REPLACED');
  assert.deepEqual(s.svc.stop({ sessionId: a.sessionId }), { ok: true });
  assert.equal(s.chunk(b.sessionId, 0).accepted, true, '新會話不受影響');
});

test('停止與辨識同時：Whisper 結果在 /stop 之後才到 → 丟棄、不送 claude', async (t) => {
  const s = setup(t);
  const { sessionId } = await s.started({});
  s.svc.stop({ sessionId });
  s.whisper.result(1, 'QZLATE');
  await sleep(20);
  assert.equal(s.translator.calls.length, 0);
  assert.equal(await errCode(() => s.svc.poll({ sessionId })), '404 SESSION_NOT_FOUND');
  assert.ok(s.translator.resets.includes('stopped'));
});

test('停止與翻譯同時：claude 在途時 /stop → 待翻清空、在途結果晚到也不記錄；排隊中的句子寫入前被擋下', async (t) => {
  const s = setup(t);
  const { sessionId } = await s.started({});
  s.translator.holding = true;
  s.whisper.result(1, 'A');
  s.whisper.result(1, 'B');
  await until(() => s.translator.calls.length === 1, 'A 在途');
  s.svc.stop({ sessionId });
  s.translator.releaseAll();
  await sleep(20);
  assert.equal(s.translator.calls.length, 1, 'B 沒有送出');
  assert.equal(s.svc._active(), null);
});

test('停用：/chunk、/poll 回 403 並作廢會話（重新啟用後是 404）；/stop 仍可冪等清理；PUT 停用立刻作廢並釋放 worker', async (t) => {
  const s = setup(t);
  const a = await s.started({});
  s.cfg.current = deepMerge(s.cfg.current, { live: { enabled: false } });
  assert.equal(errCode(() => s.chunk(a.sessionId, 0)), '403 FEATURE_DISABLED');
  assert.equal(s.svc._active(), null, '已作廢');
  assert.deepEqual(s.whisper.resets, [1]);
  assert.equal(await errCode(() => s.svc.poll({ sessionId: a.sessionId })), '403 FEATURE_DISABLED');
  assert.deepEqual(s.svc.stop({ sessionId: a.sessionId }), { ok: true });
  assert.equal(errCode(() => s.svc.stop({ sessionId: 'x' })), '400 INVALID_REQUEST');

  s.cfg.current = deepMerge(s.cfg.current, { live: { enabled: true } });
  assert.equal(await errCode(() => s.svc.poll({ sessionId: a.sessionId })), '404 SESSION_NOT_FOUND');
  const b = await s.started({});
  const prev = s.cfg.current;
  s.cfg.current = deepMerge(prev, { live: { enabled: false } });
  s.svc.onSettingsChange(prev, s.cfg.current);
  assert.equal(s.svc._active(), null);
  assert.deepEqual(s.whisper.stops, ['disabled']);
  assert.ok(s.translator.resets.includes('disabled'));
  assert.equal(await errCode(() => s.svc.poll({ sessionId: b.sessionId })), '403 FEATURE_DISABLED');
});

test('設定換 Whisper 模型：有會話時重開 worker（ensureStarted）', async (t) => {
  const s = setup(t);
  await s.started({});
  s.whisper.ensure.length = 0;
  const prev = s.cfg.current;
  s.cfg.current = deepMerge(prev, { live: { whisperModel: 'medium' } });
  s.svc.onSettingsChange(prev, s.cfg.current);
  assert.equal(s.whisper.ensure.length, 1);
});

test('過期：ttlMs 內沒有任何請求 → 作廢（之後 404）', async (t) => {
  const s = setup(t, { limits: { ttlMs: 80, sweepMs: 20 } });
  const { sessionId } = await s.started({});
  await until(() => s.svc._active() === null, '過期', 2000);
  assert.equal(await errCode(() => s.svc.poll({ sessionId })), '404 SESSION_NOT_FOUND');
  assert.deepEqual(s.whisper.resets, [1]);
  assert.ok(s.logs.some((l) => l.includes('reason=expired')));
});

test('/poll waitMs：有新結果或狀態改變立刻回；/stop 叫醒並回 404；上限 1500', async (t) => {
  const s = setup(t);
  const { sessionId } = await s.started({});
  assert.equal(await errCode(() => s.svc.poll({ sessionId, waitMs: 1501 })), '400 INVALID_REQUEST');
  assert.equal(await errCode(() => s.svc.poll({ sessionId, after: -1 })), '400 INVALID_REQUEST');
  const t0 = Date.now();
  const p = s.svc.poll({ sessionId, waitMs: 1500 });
  setTimeout(() => s.whisper.result(1, 'X'), 30);
  const r = await p;
  assert.ok(Date.now() - t0 < 1000);
  assert.equal(r.items.length, 1);
  const p2 = s.svc.poll({ sessionId, after: r.cursor, waitMs: 1500 });
  setTimeout(() => s.whisper.set({ state: 'loading' }), 30);
  assert.equal((await p2).state, 'loading');
  const p3 = errCode(() => s.svc.poll({ sessionId, after: r.cursor, waitMs: 1500 }));
  setTimeout(() => s.svc.stop({ sessionId }), 30);
  assert.equal(await p3, '404 SESSION_NOT_FOUND');
  const w0 = Date.now();
  const s2 = await s.started({});
  await s.svc.poll({ sessionId: s2.sessionId, waitMs: 0 });
  assert.ok(Date.now() - w0 < 200, 'waitMs 0 立即回');
});

test('隔離：自檢不通過 → state error ISOLATION_CHECK_FAILED；常駐 claude 隔離失敗 → 會話停在 error、不再收音訊', async (t) => {
  const f = setup(t, { iso: 'fail' });
  const r = await f.started({});
  const p = await f.svc.poll({ sessionId: r.sessionId });
  assert.deepEqual([p.state, p.errorCode], ['error', 'ISOLATION_CHECK_FAILED']);
  assert.equal(f.chunk(r.sessionId, 0).accepted, false);

  const s = setup(t);
  const { sessionId } = await s.started({});
  s.whisper.result(1, 'QZISO');
  await until(async () => (await s.svc.poll({ sessionId })).state === 'error', 'error');
  const q = await s.svc.poll({ sessionId });
  assert.equal(q.errorCode, 'ISOLATION_CHECK_FAILED');
  assert.deepEqual(q.items.map((i) => i.error), ['ISOLATION_CHECK_FAILED']);
  assert.equal(s.chunk(sessionId, 0).accepted, false);
});

test('close：叫醒等待中的 /poll（SHUTTING_DOWN）、作廢會話、關 Whisper 與 claude；之後 /start 503', async (t) => {
  const s = setup(t);
  const { sessionId } = await s.started({});
  const p = errCode(() => s.svc.poll({ sessionId, waitMs: 1500 }));
  await sleep(10);
  await s.svc.close();
  assert.equal(await p, '503 SHUTTING_DOWN');
  assert.equal(s.whisper.closed, true);
  assert.equal(s.translator.closed, true);
  assert.equal(errCode(() => s.svc.start({})), '503 SHUTTING_DOWN');
});

test('Codex#1：Whisper 停在 WHISPER_UNAVAILABLE 時，持續送來的 /chunk 也交給 ensureStarted（冷卻過了由管理器重試，不必換會話）', async (t) => {
  const s = setup(t);
  const { sessionId } = await s.started({});
  s.whisper.set({ state: 'error', errorCode: 'WHISPER_UNAVAILABLE' });
  s.whisper.ensure.length = 0;
  const c = s.chunk(sessionId, 0);
  assert.equal(c.accepted, false);
  assert.deepEqual(s.whisper.ensure, [{}], '非使用者觸發（冷卻照管理器規則）');
  s.whisper.set({ state: 'error', errorCode: 'WHISPER_MODEL_MISSING' });
  s.chunk(sessionId, 1);
  assert.equal(s.whisper.ensure.length, 1, '其他錯誤碼不因為 chunk 重試');
  assert.equal(s.svc._active().id, sessionId, '同一個會話');
});

test('Codex#2：常駐 claude 隔離失敗是終止性錯誤——立刻 reset 該會話的 Whisper，之後的辨識結果一律不再送 claude', async (t) => {
  const s = setup(t);
  const { sessionId } = await s.started({});
  s.whisper.result(1, 'QZISO');
  s.whisper.result(1, 'B');
  await until(async () => (await s.svc.poll({ sessionId })).state === 'error', 'error');
  assert.ok(s.whisper.resets.includes(1), 'Whisper 已 reset 這個會話');
  s.whisper.result(1, 'C');
  await sleep(20);
  assert.deepEqual(s.translator.calls.map((c) => c.text), ['QZISO'], '之後的結果沒有送 claude');
  const q = await s.svc.poll({ sessionId });
  assert.deepEqual(q.items.map((i) => i.error), ['ISOLATION_CHECK_FAILED']);
});

test('Codex#7：Node 端背壓丟掉的音訊塊計入 droppedMs', async (t) => {
  const s = setup(t);
  const { sessionId } = await s.started({});
  s.whisper.nextSend = { accepted: false, dropped: true };
  const c = s.chunk(sessionId, 0);
  assert.deepEqual([c.accepted, c.dropped], [false, true]);
  assert.equal((await s.svc.poll({ sessionId })).droppedMs, 500);
});

test('預設不固定語言：高信心偵測再一致，每段都不帶語言提示（LANGUAGE_LOCK_ENABLED 預設關）', async (t) => {
  const { DEFAULT_LIMITS, LANGUAGE_LOCK_ENABLED } = require('../live');
  assert.equal(LANGUAGE_LOCK_ENABLED, false);
  assert.equal(DEFAULT_LIMITS.languageLock, false);
  const s = setup(t);
  const { sessionId } = await s.started({});
  for (let i = 0; i < 6; i++) s.whisper.result(1, `こんにちは${i}`, { language: 'ja', languageProbability: 0.95, hint: null });
  for (let seq = 0; seq < 8; seq++) s.chunk(sessionId, seq);
  assert.equal(s.whisper.sent.length, 8);
  assert.ok(s.whisper.sent.every((x) => !('language' in x)), '每段都不帶 hint');
  assert.ok(!s.logs.some((l) => l.includes('event=language-lock')));
});

// 以下語言固定的測試都在開關打開（limits.languageLock: true）時才驗
const LOCK_ON = { limits: { languageLock: true } };

test('2b#3 語言固定（開關打開時）：前 2 段高信心（≥ 0.7）偵測一致才固定，之後的音訊帶 language', async (t) => {
  const s = setup(t, LOCK_ON);
  const { sessionId } = await s.started({});
  let seq = 0;
  const lastLang = () => { s.chunk(sessionId, seq++); return s.whisper.sent.at(-1).language; };
  assert.equal(lastLang(), undefined, '一開始自動偵測');
  s.whisper.result(1, 'こんにちは', { language: 'ja', languageProbability: 0.95 });
  s.whisper.result(1, 'えっと', { language: 'ja', languageProbability: 0.5 });  // 信心低：不算
  assert.equal(lastLang(), undefined);
  s.whisper.result(1, 'hello there', { language: 'en', languageProbability: 0.9 }); // 和前一段不一致
  assert.equal(lastLang(), undefined);
  s.whisper.result(1, 'ありがとう', { language: 'ja', languageProbability: 0.9 });
  s.whisper.result(1, 'よろしく', { language: 'ja', languageProbability: 0.8 });
  assert.equal(lastLang(), 'ja', '連續 2 段高信心一致 → 固定');
  assert.ok(s.logs.some((l) => l.includes('event=language-lock lang=ja')));
  const b = await s.started({});
  s.chunk(b.sessionId, 0);
  assert.equal(s.whisper.sent.at(-1).language, undefined, '新會話重新偵測');
});

// 先讓會話固定成 lang（兩段沒帶提示、高信心的偵測），回傳送下一塊並取得它帶的 language 的函式
async function lockedSession(t, lang = 'en') {
  const s = setup(t, LOCK_ON);
  const { sessionId } = await s.started({});
  let seq = 0;
  const next = () => { s.chunk(sessionId, seq++); return s.whisper.sent.at(-1).language; };
  s.whisper.result(1, 'x1', { language: lang, languageProbability: 0.9, hint: null });
  s.whisper.result(1, 'x2', { language: lang, languageProbability: 0.9, hint: null });
  assert.equal(next(), lang);
  return { s, sessionId, next };
}

test('2b-R#1（開關打開時）固定期間每 5 段抽一段不帶提示獨立偵測：同語言 → 維持；換成別的語言（同書寫系統也算）→ 解除並以它重新偵測', async (t) => {
  const { s, next } = await lockedSession(t, 'en');
  for (let i = 0; i < 4; i++) s.whisper.result(1, `en ${i}`, { language: 'en', languageProbability: 1, hint: 'en' });
  assert.equal(next(), undefined, '第 5 段：不帶提示（抽查）');
  s.whisper.result(1, 'still english', { language: 'en', languageProbability: 0.92, hint: null });
  assert.equal(next(), 'en', '抽查結果相同 → 維持');
  for (let i = 0; i < 4; i++) s.whisper.result(1, `en ${i}`, { language: 'en', languageProbability: 1, hint: 'en' });
  assert.equal(next(), undefined, '又滿 4 段 → 再抽查');
  s.whisper.result(1, 'hola a todos', { language: 'es', languageProbability: 0.9, hint: null }); // 西班牙文（同為拉丁字母）
  assert.equal(next(), undefined, '抽查到別的語言 → 解除固定');
  assert.ok(s.logs.some((l) => l.includes('event=language-unlock lang=en')));
  s.whisper.result(1, 'muy bien', { language: 'es', languageProbability: 0.9, hint: null });
  assert.equal(next(), 'es', '再一段一致 → 改固定成新語言');
});

test('2b-R#1（開關打開時）抽查段是空字串或低信心也算檢查：連續 3 次都無法確認 → 解除固定', async (t) => {
  const { s, next } = await lockedSession(t, 'ja');
  for (let i = 0; i < 4; i++) s.whisper.result(1, 'はい', { language: 'ja', languageProbability: 1, hint: 'ja' });
  assert.equal(next(), undefined);
  s.whisper.result(1, '', { language: 'ja', languageProbability: 0.3, hint: null });     // 空結果
  assert.equal(next(), undefined, '還沒確認：繼續不帶提示');
  s.whisper.result(1, 'ふむ', { language: 'ja', languageProbability: 0.4, hint: null }); // 低信心
  assert.equal(next(), undefined);
  s.whisper.result(1, '  ', { language: null, languageProbability: null, hint: null });
  assert.ok(s.logs.some((l) => l.includes('event=language-unlock lang=ja')), '3 次無法確認 → 解除');
  s.whisper.result(1, 'こんにちは', { language: 'ja', languageProbability: 0.9, hint: null });
  assert.equal(next(), undefined, '解除後要重新累積 2 段');
});

test('2b-R#2（開關打開時）只有「沒帶提示」的結果能建立或改變固定：強制解碼（機率 1）的結果、以及舊固定期晚到的帶提示結果都不算', async (t) => {
  const s = setup(t, LOCK_ON);
  const { sessionId } = await s.started({});
  let seq = 0;
  const next = () => { s.chunk(sessionId, seq++); return s.whisper.sent.at(-1).language; };
  s.whisper.result(1, 'a', { language: 'ja', languageProbability: 1, hint: 'ja' });
  s.whisper.result(1, 'b', { language: 'ja', languageProbability: 1, hint: 'ja' });
  assert.equal(next(), undefined, '帶提示的結果不能建立固定');

  const { s: s2, next: next2 } = await lockedSession(t, 'en');
  for (let i = 0; i < 4; i++) s2.whisper.result(1, 'e', { language: 'en', languageProbability: 1, hint: 'en' });
  next2();
  s2.whisper.result(1, 'hola', { language: 'es', languageProbability: 0.9, hint: null }); // 抽查 → 解除
  assert.equal(next2(), undefined);
  // 緩衝裡還帶舊提示（en）的段晚到：不可把 en 鎖回去
  s2.whisper.result(1, 'late 1', { language: 'en', languageProbability: 1, hint: 'en' });
  s2.whisper.result(1, 'late 2', { language: 'en', languageProbability: 1, hint: 'en' });
  assert.equal(next2(), undefined, '舊固定期的結果被忽略');
});

test('2b#4 預熱：隔離自檢通過後才請 claude 暖機（帶會話的目標語言）；暖機回隔離失敗 → 會話終止性錯誤並 reset Whisper', async (t) => {
  const s = setup(t, { iso: 'hold' });
  const { sessionId } = s.svc.start({ targetLang: 'en' });
  await sleep(10);
  assert.equal(s.translator.warmups.length, 0, '自檢還沒過不暖機');
  s.isoRelease().res();
  await until(() => s.translator.warmups.length === 1, 'warmup');
  assert.deepEqual(s.translator.warmups[0], { targetLang: 'en', valid: true });
  assert.equal((await s.svc.poll({ sessionId })).state, 'ready');

  const f = setup(t);
  f.translator.warmupError = 'ISOLATION_CHECK_FAILED';
  const r = await f.started({});
  await until(async () => (await f.svc.poll({ sessionId: r.sessionId })).state === 'error', 'error');
  assert.equal((await f.svc.poll({ sessionId: r.sessionId })).errorCode, 'ISOLATION_CHECK_FAILED');
  assert.ok(f.whisper.resets.includes(1));
  f.whisper.result(1, 'after');
  await sleep(10);
  assert.equal(f.translator.calls.length, 0);

  const g = setup(t);
  g.translator.warmupError = 'TIMEOUT';
  const r2 = await g.started({});
  await sleep(10);
  assert.equal((await g.svc.poll({ sessionId: r2.sessionId })).state, 'ready', '其他暖機錯誤只記 log，不擋會話');
});

test('伺服器這次沒有實例（Whisper 狀態帶 noInstance）：/start、/chunk、/poll 的狀態照舊是 error＋WHISPER_LOAD_FAILED，另帶 noInstance: true；一般錯誤與正常狀態沒有這個鍵', async (t) => {
  const s = setup(t);
  const { sessionId } = await s.started({});
  assert.ok(!('noInstance' in (await s.svc.poll({ sessionId, waitMs: 0 }))), '正常狀態沒有 noInstance');
  s.whisper.set({ state: 'error', errorCode: 'WHISPER_LOAD_FAILED', device: null, noInstance: true });
  const r = await s.started({});   // /start 回應時隔離自檢還沒好（isolation-check）；自檢過了之後看 /chunk、/poll
  const c = s.chunk(r.sessionId, 0);
  assert.deepEqual([c.accepted, c.state, c.errorCode, c.noInstance], [false, 'error', 'WHISPER_LOAD_FAILED', true]);
  const p = await s.svc.poll({ sessionId: r.sessionId, waitMs: 0 });
  assert.deepEqual([p.state, p.errorCode, p.noInstance], ['error', 'WHISPER_LOAD_FAILED', true]);
  // 一般的載入失敗：形狀和以前一樣
  delete s.whisper.st.noInstance;
  s.whisper.set({ state: 'error', errorCode: 'WHISPER_LOAD_FAILED' });
  const r2 = await s.started({});
  assert.deepEqual(Object.keys(r2).sort(), ['device', 'errorCode', 'sessionId', 'state', 'whisperState']);
  const p2 = await s.svc.poll({ sessionId: r2.sessionId, waitMs: 0 });
  assert.ok(!('noInstance' in p2));
  // 會話自己的錯誤（例如隔離自檢失敗）優先，不帶 noInstance
  const f = setup(t, { iso: 'fail' });
  f.whisper.set({ state: 'error', errorCode: 'WHISPER_LOAD_FAILED', noInstance: true });
  const rf = await f.started({});
  const pf = await f.svc.poll({ sessionId: rf.sessionId, waitMs: 0 });
  assert.deepEqual([pf.state, pf.errorCode, 'noInstance' in pf], ['error', 'ISOLATION_CHECK_FAILED', false]);
});

test('status：enabled、Whisper 狀態、活躍會話數、claude 摘要、唯讀的 pythonPath', async (t) => {
  const s = setup(t, { cfgPatch: { live: { pythonPath: 'C:\\nope\\python.exe' } } });
  await s.started({});
  const st = s.svc.status();
  assert.deepEqual(Object.keys(st).sort(), ['activeSessions', 'claude', 'device', 'enabled', 'errorCode', 'loadMs', 'model',
    'plamoModelFound', 'plamoServerFound', 'plamoState', 'pythonFound', 'pythonPath', 'restarts', 'whisperState']);
  assert.equal(st.activeSessions, 1);
  assert.equal(st.pythonPath, 'C:\\nope\\python.exe');
  assert.equal(st.pythonFound, false);
});

test('0.11.1 中文直播、目標 zh-TW：即使 Whisper 高信心偵測或已固定為 zh（語言固定開關打開時），每句照樣送 claude（由 claude 轉繁體、過濾語助詞）；結果依完成順序、不插隊', async (t) => {
  const s = setup(t, { cfgPatch: { general: { targetLang: 'zh-TW' } }, ...LOCK_ON });
  const { sessionId } = await s.started({});
  // 一句一句來（一次全丟會超過待翻上限 2 句、最舊的被丟掉，那是另一條規則）
  const say = async (text, extra, n) => { s.whisper.result(1, text, extra); await until(() => s.translator.calls.length === n, text); };
  await say('大家好', { language: 'zh', languageProbability: 0.95 }, 1);
  await say('欢迎', { language: 'zh', languageProbability: 0.95 }, 2);
  s.chunk(sessionId, 0);
  assert.equal(s.whisper.sent[0].language, 'zh', '已固定為 zh');
  await say('嗯', { language: 'zh', languageProbability: 1, hint: 'zh' }, 3);
  await say('こんにちは', { language: 'ja', languageProbability: 0.9 }, 4);
  assert.deepEqual(s.translator.calls.map((c) => c.text), ['大家好', '欢迎', '嗯', 'こんにちは']);
  await until(async () => (await s.svc.poll({ sessionId })).items.length === 4, '四句');
  const items = (await s.svc.poll({ sessionId })).items;
  assert.deepEqual(items.map((i) => [i.id, i.src, i.dst, i.skipped]), [[1, '大家好', '譯:大家好', false], [2, '欢迎', '譯:欢迎', false], [3, '嗯', '譯:嗯', false], [4, 'こんにちは', '譯:こんにちは', false]]);
  assert.ok(items.every((i) => !('reason' in i)), '沒略過的句子不帶 reason');
});

test('0.11.1 claude 自己回「原文已是目標語言」的略過 → 項目帶 reason target-lang（腳本顯示一行原文）；雜訊略過不帶 reason', async (t) => {
  const s = setup(t, { cfgPatch: { general: { targetLang: 'zh-TW' } } });
  const r = await s.started({});
  s.whisper.result(1, 'QZSAME');
  s.whisper.result(1, 'QZNOISE');
  await until(async () => (await s.svc.poll({ sessionId: r.sessionId })).items.length === 2, '兩句');
  const items = (await s.svc.poll({ sessionId: r.sessionId })).items;
  assert.deepEqual(items.map((i) => [i.src, i.dst, i.skipped, i.reason]), [['QZSAME', '', true, 'target-lang'], ['QZNOISE', '', true, undefined]]);
});

test('0.11.2 修訂4：/chunk 的 languages 驗證——只收白名單代碼（zh、yue、ja、en、ko）、最多 3 個、不是陣列 → 400 INVALID_LANGUAGES；重複的去掉；空陣列／null＝沒帶', async (t) => {
  const { LIVE_LANGUAGES } = require('../live');
  assert.deepEqual([...LIVE_LANGUAGES], ['zh', 'yue', 'ja', 'en', 'ko']);
  const s = setup(t);
  const { sessionId } = await s.started({});
  const bad = [['fr'], ['ZH'], ['zh-TW'], ['../x'], [1], ['zh', 'ja', 'en', 'ko'], 'zh', { 0: 'zh' }, true];
  for (const v of bad) assert.equal(errCode(() => s.chunk(sessionId, 0, { languages: v })), '400 INVALID_LANGUAGES', JSON.stringify(v));
  assert.equal(s.whisper.sent.length, 0, '不合格的整塊不收');
  let seq = 0;
  for (const v of [['zh', 'zh', 'yue'], ['ja', 'en', 'ko'], [], null, undefined]) s.chunk(sessionId, seq++, v === undefined ? {} : { languages: v });
  assert.deepEqual(s.whisper.sent.map((x) => x.languages ?? null), [['zh', 'yue'], ['ja', 'en', 'ko'], null, null, null]);
});

test('0.11.2 修訂5：清單跟著每塊音訊走（每塊各自的清單原樣交給 worker）；新會話沒帶清單就不帶；語言固定開關仍預設關（不帶 language）', async (t) => {
  const s = setup(t);
  const a = await s.started({});
  s.chunk(a.sessionId, 0);
  s.chunk(a.sessionId, 1, { languages: ['zh'] });
  s.chunk(a.sessionId, 2, { languages: ['zh', 'en'] });
  const b = await s.started({});
  s.chunk(b.sessionId, 0);
  assert.deepEqual(s.whisper.sent.map((x) => [x.session, x.languages ?? null]), [[1, null], [1, ['zh']], [1, ['zh', 'en']], [2, null]]);
  assert.ok(s.whisper.sent.every((x) => !('language' in x)));
});

test('0.11.2 修訂6：event=sentence log 記 lang（最終）、detectLang／detectProb（第一次自動偵測，重轉後仍是第一次的分數）、redetected；不印文字；/poll 項目形狀不變', async (t) => {
  const s = setup(t);
  const { sessionId } = await s.started({});
  s.whisper.result(1, 'QZSRC-ZH', { language: 'zh', languageProbability: 1, hint: 'zh', detectedLanguage: 'en', detectedProbability: 0.42, redetected: true });
  s.whisper.result(1, 'QZSRC-JA', { language: 'ja', languageProbability: 0.95, hint: null, detectedLanguage: 'ja', detectedProbability: 0.95, redetected: false });
  s.whisper.result(1, 'QZSRC-OLD'); // 舊 worker 沒有這三個欄位
  await until(() => s.logs.filter((l) => l.includes('event=sentence ')).length === 3, '三句');
  const lines = s.logs.filter((l) => l.includes('event=sentence '));
  assert.ok(lines[0].includes('lang=zh detectLang=en detectProb=0.42 redetected=true'), lines[0]);
  assert.ok(lines[1].includes('lang=ja detectLang=ja detectProb=0.95 redetected=false'), lines[1]);
  assert.ok(lines[2].includes('lang=ja detectLang=- detectProb=- redetected=false'), lines[2]);
  assert.ok(!s.logs.some((l) => l.includes('QZSRC')), 'log 不含原文');
  const items = (await s.svc.poll({ sessionId })).items;
  assert.deepEqual(Object.keys(items[0]).sort(), ['audioMs', 'dst', 'error', 'id', 'lang', 'skipped', 'src']);
  assert.equal(items[0].lang, 'zh', '項目的 lang 是最終語言');
});

// ---- 短的外語段（dropOffLang）----
// 送幾段結果給活躍會話，回「送去翻譯的原文」清單
async function feed(s, rows) {
  for (const [text, language, audioMs, extra] of rows) s.whisper.result(1, text, { language, audioMs, ...(extra || {}) });
  await sleep(0); await sleep(0);
  return s.translator.calls.map((c) => c.text);
}
const LONG_JA = (n, from = 0) => Array.from({ length: n }, (_, i) => [`長い文${from + i}`, 'ja', 3000]);
const dropLogs = (s) => s.logs.filter((l) => l.includes('event=drop-offlang'));

test('短的外語段：主要語言成立前不丟；成立後（最近 6 段夠長的裡同語言 ≥ 4）短於 2 秒的外語段丟掉，夠長的外語段照常翻', async (t) => {
  const { DEFAULT_LIMITS } = require('../live');
  assert.equal(DEFAULT_LIMITS.dropOffLang, true, '預設開');
  const s = setup(t);
  const { sessionId } = await s.started({});
  // 還沒有主要語言（夠長的只有 3 段）：短的外語段照常送翻
  let sent = await feed(s, [...LONG_JA(3), ['You', 'en', 600]]);
  assert.deepEqual(sent, ['長い文0', '長い文1', '長い文2', 'You']);
  assert.equal(dropLogs(s).length, 0);
  // 第 4 段夠長的日文 → 主要語言＝ja：短的英文、葡文、韓文段丟掉；短的日文段、夠長的英文段不丟
  await feed(s, [...LONG_JA(1, 3), ['Bye.', 'en', 500], ['É isso', 'pt', 1000], ['MBC 뉴스', 'ko', 1999]]);
  sent = await feed(s, [['うん', 'ja', 400], ['This is a real English sentence', 'en', 2000]]);
  assert.deepEqual(sent.slice(4), ['長い文3', 'うん', 'This is a real English sentence']);
  assert.deepEqual(dropLogs(s).map((l) => l.replace(/^.*event=/, 'event=')), [
    'event=drop-offlang lang=en main=ja audioMs=500',
    'event=drop-offlang lang=pt main=ja audioMs=1000',
    'event=drop-offlang lang=ko main=ja audioMs=1999',
  ]);
  for (const txt of ['Bye.', 'É isso', 'MBC', '뉴스']) assert.ok(!s.logs.some((l) => l.includes(txt)), `log 不含文字：${txt}`);
  // 被丟的段不出字幕
  const { items } = await s.svc.poll({ sessionId });
  assert.ok(items.length > 0 && !items.some((it) => /Bye|isso|MBC/.test(JSON.stringify(it))), '被丟的段不在結果清單裡');
});

test('短的外語段：帶語言提示轉出來的不丟；語言在頻道語言清單裡的不丟；沒帶語言或長度的結果不丟', async (t) => {
  const s = setup(t);
  const { sessionId } = await s.started({});
  s.chunk(sessionId, 0, { languages: ['ja', 'ko'] });
  await feed(s, LONG_JA(4));
  const sent = await feed(s, [
    ['hinted english', 'en', 500, { hint: 'en' }],        // 固定語言轉的
    ['안녕하세요', 'ko', 500],                             // 頻道語言清單裡有 ko
    ['no length', 'en', undefined],                        // 長度不明
    ['Thanks', 'en', 500],                                 // 這個才丟
  ]);
  assert.deepEqual(sent.slice(4), ['hinted english', '안녕하세요', 'no length']);
  assert.deepEqual(dropLogs(s).map((l) => l.replace(/^.*event=/, 'event=')), ['event=drop-offlang lang=en main=ja audioMs=500']);
  // 頻道語言清單以最近一塊音訊帶的為準：之後不帶清單 → ko 的短段也丟
  s.chunk(sessionId, 1);
  const after = await feed(s, [['또 만나요', 'ko', 500]]);
  assert.ok(!after.includes('또 만나요'));
  assert.equal(dropLogs(s).length, 2);
});

test('短的外語段：主要語言跟著換（連續多段另一語言的長段之後，原本的語言變成外語）；新會話重新算；dropOffLang 關掉就不丟', async (t) => {
  const s = setup(t);
  await s.started({});
  const en = (n) => Array.from({ length: n }, (_, i) => [`A long English sentence ${i}`, 'en', 3000]);
  // ja 成立 → 連 3 段長英文：視窗 [ja,ja,ja,en,en,en]，沒有任何語言 ≥ 4 → 暫時不過濾
  await feed(s, LONG_JA(4));
  await feed(s, en(3));
  let sent = await feed(s, [['え', 'ja', 400], ['Yes', 'en', 400]]);
  assert.ok(sent.includes('え') && sent.includes('Yes'), '換語言中：都不丟');
  // 第 4 段長英文：主要語言＝en → 短的日文段丟、短的英文段不丟
  sent = await feed(s, [['A long English sentence 3', 'en', 3000], ['はい', 'ja', 400], ['OK', 'en', 400]]);
  assert.ok(!sent.includes('はい') && sent.includes('OK'));
  assert.deepEqual(dropLogs(s).map((l) => l.replace(/^.*event=/, 'event=')), ['event=drop-offlang lang=ja main=en audioMs=400']);
  // 新會話：統計從頭算
  await s.started({});
  s.whisper.result(2, 'はい', { language: 'ja', audioMs: 400 });
  await sleep(0);
  assert.ok(s.translator.calls.some((c) => c.text === 'はい'), '新會話還沒有主要語言：不丟');

  const off = setup(t, { limits: { dropOffLang: false } });
  await off.started({});
  const all = await feed(off, [...LONG_JA(4), ['You', 'en', 500]]);
  assert.ok(all.includes('You'));
  assert.equal(dropLogs(off).length, 0);
});

test('短的外語段：連續 3 段短段都是同一種外語 → 第 3 段起當成換語言（不丟、算進統計）；中間夾一段沒被丟的就重算；不同外語不累計', async (t) => {
  const s = setup(t);
  await s.started({});
  // 一段一段送（一次塞太多會被「排隊上限」丟掉舊的），回這一批裡實際送去翻譯的原文
  const sentOf = async (rows) => {
    const before = s.translator.calls.length;
    for (const row of rows) await feed(s, [row]);
    return s.translator.calls.slice(before).map((c) => c.text);
  };
  const switchLogs = () => s.logs.filter((l) => l.includes('event=offlang-switch')).map((l) => l.replace(/^.*event=/, 'event='));
  await sentOf(LONG_JA(6));
  // 不同外語輪流出現（雜音）：同一種外語最多連 2 段，全丟
  assert.deepEqual(await sentOf([['You', 'en', 500], ['É isso', 'pt', 500], ['Bye.', 'en', 500], ['OK', 'en', 500], ['Tak', 'pl', 500]]), []);
  assert.equal(dropLogs(s).length, 5);
  // 英文短段 2 段後夾一段日文短段（沒被丟）→ 重算：再來 2 段英文還是丟
  assert.deepEqual(await sentOf([['Hi', 'en', 500], ['Yes', 'en', 500], ['うん', 'ja', 400], ['No', 'en', 500], ['Why', 'en', 500]]), ['うん']);
  assert.equal(switchLogs().length, 0);
  // 夾一段空的辨識結果（音樂、雜音常見）也重算：英文 2 段 → 空 → 英文 2 段，都丟
  assert.deepEqual(await sentOf([['え', 'ja', 400], ['Hm', 'en', 500], ['Ah', 'en', 500], ['', 'en', 500], ['Oh', 'en', 500], ['Eh', 'en', 500]]), ['え']);
  assert.equal(switchLogs().length, 0);
  // 夾一段夠長的日文也重算
  assert.deepEqual(await sentOf([...LONG_JA(1, 6), ['One', 'en', 500], ['Two', 'en', 500]]), ['長い文6']);
  // 接著第 3 段連續的英文短段 → 不丟、記 offlang-switch；第 4、5 段照樣不丟並算進統計
  assert.deepEqual(await sentOf([['Three', 'en', 500], ['Four', 'en', 500], ['Five', 'en', 500]]), ['Three', 'Four', 'Five']);
  assert.deepEqual(switchLogs(), [
    'event=offlang-switch lang=en main=ja run=3 audioMs=500',
    'event=offlang-switch lang=en main=ja run=4 audioMs=500',
    'event=offlang-switch lang=en main=ja run=5 audioMs=500',
  ]);
  for (const txt of ['Three', 'Four', 'Five']) assert.ok(!s.logs.some((l) => l.includes('event=offlang-switch') && l.includes(txt)), 'offlang-switch 那行不含文字');
  // 視窗 [ja,ja,ja,en,en,en]：沒有主要語言 → 短的英文、日文都不丟
  const drops = dropLogs(s).length;
  assert.deepEqual(await sentOf([['Six', 'en', 500], ['はい', 'ja', 400]]), ['Six', 'はい']);
  assert.equal(dropLogs(s).length, drops);
  // 日文長段回來 4 段以上 → 主要語言又是 ja，英文短段又從頭算（第 1 段丟）
  await sentOf(LONG_JA(4, 10));
  assert.deepEqual(await sentOf([['Again', 'en', 500]]), []);
  assert.equal(dropLogs(s).length, drops + 1);
  // 新會話：連續計數歸零（前一個會話最後一段是被丟的英文短段；新會話還沒有主要語言，不丟也不記 switch）
  await s.started({});
  s.whisper.result(2, 'Fresh', { language: 'en', audioMs: 500 });
  await sleep(0); await sleep(0);
  assert.ok(s.translator.calls.some((c) => c.text === 'Fresh'));
  assert.equal(switchLogs().length, 3);
});

// ---- 辨識引擎 Haas（plans/imt-lite-live-haas.md 階段 1）：live.js 只看每筆結果是哪個引擎產生的（engine:'haas'；沒有＝Whisper）----
const HAAS = { engine: 'haas', language: 'ja', languageProbability: 1, detectedLanguage: 'ja', detectedProbability: 1, hint: null };
const sentenceLogs = (s) => s.logs.filter((l) => l.includes('event=sentence ')).map((l) => l.replace(/^.*event=/, 'event='));

test('Haas：結果照常送去翻譯、出字幕；event=sentence 只有 Haas 的句子多 asr=haas（Whisper 的那一行不變）；空結果不翻', async (t) => {
  const s = setup(t);
  const { sessionId } = await s.started({});
  s.whisper.result(1, 'こんにちは', { audioMs: 1200 });
  await sleep(0); await sleep(0);
  s.whisper.result(1, 'ニュースです', { ...HAAS, audioMs: 1500 });
  s.whisper.result(1, '', { ...HAAS, audioMs: 600 });
  await sleep(0); await sleep(0);
  assert.deepEqual(s.translator.calls.map((c) => c.text), ['こんにちは', 'ニュースです']);
  const r = await s.svc.poll({ sessionId });
  assert.deepEqual(r.items.map((it) => [it.src, it.dst, it.lang, it.error]), [['こんにちは', '譯:こんにちは', 'ja', null], ['ニュースです', '譯:ニュースです', 'ja', null]]);
  const lines = sentenceLogs(s);
  assert.equal(lines.length, 2);
  assert.ok(!lines[0].includes('asr='), `Whisper 的句子沒有 asr 欄位：${lines[0]}`);
  assert.match(lines[0], / lang=ja detectLang=- detectProb=- redetected=false$/);
  assert.match(lines[1], / lang=ja detectLang=ja detectProb=1 redetected=false asr=haas$/);
  assert.ok(s.logs.some((l) => /event=whisper-empty audioMs=600 whisperMs=50 asr=haas$/.test(l)));
  assert.ok(!s.logs.some((l) => l.includes('ニュース') || l.includes('こんにちは')), 'log 不含文字');
});

test('Haas（Codex#1）：它的結果略過短外語段過濾與主要語言統計——Whisper 累積了英文為主要語言後切到 Haas，短的日文句不被丟；設定切換會清掉語言狀態', async (t) => {
  const s = setup(t);
  await s.started({});
  const en = (n, from = 0) => Array.from({ length: n }, (_, i) => [`A long English sentence ${from + i}`, 'en', 3000]);
  const one = async (row) => { const before = s.translator.calls.length; await feed(s, [row]); return s.translator.calls.slice(before).map((c) => c.text); };
  for (const row of en(5)) await one(row);
  // 對照：這時 Whisper 的短日文段會被丟（主要語言是 en）
  assert.deepEqual(await one(['はい', 'ja', 400]), []);
  assert.equal(dropLogs(s).length, 1);
  // 使用者把辨識引擎改成 Haas
  const prev = s.cfg.current;
  s.cfg.current = deepMerge(prev, { live: { asrEngine: 'haas' } });
  s.svc.onSettingsChange(prev, s.cfg.current);
  assert.ok(s.logs.some((l) => l.includes('event=asr-switch reason=config')));
  assert.deepEqual(s.svc._active().longLangs, [], '主要語言的統計清掉了');
  // Haas 的短日文句：一句都不丟（也不寫進統計）
  for (const txt of ['うん', 'よし', 'ねっ', 'はい']) assert.deepEqual(await one([txt, 'ja', 400, HAAS]), [txt]);
  for (let i = 0; i < 6; i++) await one([`長い日本語の文${i}`, 'ja', 3000, HAAS]);
  assert.equal(dropLogs(s).length, 1, 'Haas 的結果沒有任何一段被當成外語丟掉');
  assert.deepEqual(s.svc._active().longLangs, [], 'Haas 的 ja 不算進主要語言的統計');
  assert.equal(s.svc._active().offRun, null);
  // 切回 Whisper：語言狀態再清一次，主要語言重新累積——還沒湊滿之前短的英文段不丟
  const prev2 = s.cfg.current;
  s.cfg.current = deepMerge(prev2, { live: { asrEngine: 'whisper' } });
  s.svc.onSettingsChange(prev2, s.cfg.current);
  assert.equal(s.logs.filter((l) => l.includes('event=asr-switch reason=config')).length, 2);
  assert.deepEqual(await one(['Yes', 'en', 400]), ['Yes'], '剛切回來：沒有主要語言，不丟');
  for (const row of LONG_JA(4, 20)) await one(row);
  assert.deepEqual(s.svc._active().longLangs, ['ja', 'ja', 'ja', 'ja'], '切回後主要語言從頭累積（沒有殘留先前的 en）');
  assert.deepEqual(await one(['Bye.', 'en', 400]), [], '主要語言重新成立（ja）後，短的英文段才又被丟');
  assert.equal(dropLogs(s).length, 2);
});

test('Haas（Codex#1）：沒有改設定、同一個會話接連收到不同引擎的結果也會清語言狀態（例如晚到的結果）；Whisper → Haas → Whisper 來回都清', async (t) => {
  const s = setup(t);
  await s.started({});
  const one = async (row) => { const before = s.translator.calls.length; await feed(s, [row]); return s.translator.calls.slice(before).map((c) => c.text); };
  for (const row of LONG_JA(5)) await one(row);
  assert.equal(s.svc._active().longLangs.length, 5);
  await one(['ピンポン', 'ja', 400, HAAS]);
  assert.deepEqual(s.svc._active().longLangs, []);
  assert.equal(s.svc._active().asr, 'haas');
  await one(['Long English sentence from whisper', 'en', 3000]);
  assert.deepEqual(s.svc._active().longLangs, ['en'], '切回 Whisper 的第一筆從空的統計開始');
  assert.equal(s.logs.filter((l) => l.includes('event=asr-switch reason=result')).length, 2);
  // 會話的第一筆結果不算「換引擎」
  const b = setup(t);
  await b.started({});
  b.whisper.result(1, 'はじめ', { ...HAAS, audioMs: 900 });
  await sleep(0);
  assert.equal(b.logs.filter((l) => l.includes('event=asr-switch')).length, 0);
});

test('Haas（Codex#1）：語言固定開著時，Haas 連續兩筆 ja（機率 1）不會觸發固定；Whisper 已固定的語言在切到 Haas 時解除（之後的音訊不帶舊提示）', async (t) => {
  const s = setup(t, LOCK_ON);
  const { sessionId } = await s.started({});
  let seq = 0;
  const lastLang = () => { s.chunk(sessionId, seq++); return s.whisper.sent.at(-1).language; };
  s.whisper.result(1, 'ニュース', { ...HAAS });
  s.whisper.result(1, 'です', { ...HAAS });
  s.whisper.result(1, 'はい', { ...HAAS });
  assert.equal(lastLang(), undefined, 'Haas 的結果不算進語言固定');
  assert.ok(!s.logs.some((l) => l.includes('event=language-lock')));
  // 另一個會話：Whisper 先固定成 en，再把引擎改成 Haas
  const k = await lockedSession(t, 'en');
  const prev = k.s.cfg.current;
  k.s.cfg.current = deepMerge(prev, { live: { asrEngine: 'haas' } });
  k.s.svc.onSettingsChange(prev, k.s.cfg.current);
  assert.equal(k.next(), undefined, '固定解除：之後的音訊不再帶 en');
  k.s.whisper.result(1, 'やあ', { ...HAAS });
  k.s.whisper.result(1, 'どうも', { ...HAAS });
  assert.equal(k.next(), undefined);
});

test('Haas（使用者決定）：服務沒開／找不到模型 → 會話停在 error＋該代碼，不收音訊、不自動重試、不改用 Whisper；頻道語言不含 ja 也照設定走；短雜字不過濾', async (t) => {
  for (const code of ['HAAS_UNAVAILABLE', 'HAAS_MODEL_MISSING']) {
    const s = setup(t, { cfgPatch: { live: { asrEngine: 'haas' } } });
    const { sessionId } = await s.started({});
    s.whisper.set({ state: 'error', errorCode: code, device: null, engine: 'haas' });
    s.whisper.ensure.length = 0;
    const c = s.chunk(sessionId, 0);
    assert.deepEqual([c.accepted, c.state, c.errorCode], [false, 'error', code]);
    const p = await s.svc.poll({ sessionId });
    assert.deepEqual([p.state, p.errorCode], ['error', code]);
    assert.deepEqual(s.whisper.ensure, [], '停在錯誤：/chunk 不會自己重試（要使用者重新按開始）');
    assert.equal(s.whisper.sent.length, 0);
    assert.equal(s.svc.asrEngine(), 'haas', '沒有偷偷換成 Whisper');
    assert.deepEqual(s.whisper.stops, []);
    // 使用者重新按開始：以 userInitiated 再試一次
    await s.started({});
    assert.deepEqual(s.whisper.ensure, [{ userInitiated: true }]);
  }
  // 頻道語言清單不含日文：照樣把音訊交給（Haas 啟動的）worker，不換引擎、不重啟
  const s = setup(t, { cfgPatch: { live: { asrEngine: 'haas' } } });
  const { sessionId } = await s.started({});
  s.whisper.set({ engine: 'haas', device: 'haas' });
  s.whisper.ensure.length = 0;
  assert.equal(s.chunk(sessionId, 0, { languages: ['en', 'ko'] }).accepted, true);
  assert.deepEqual([s.whisper.ensure, s.whisper.stops], [[], []]);
  assert.equal(s.svc.asrEngine(), 'haas');
  // 短雜字（不到 2 秒、3 個字以內）不丟
  for (const txt of ['うん', 'ピンポン', 'ここ']) s.whisper.result(1, txt, { ...HAAS, audioMs: 500 });
  await sleep(0); await sleep(0);
  assert.deepEqual(s.translator.calls.map((c) => c.text), ['うん', 'ピンポン', 'ここ']);
  assert.ok(!s.logs.some((l) => l.includes('drop-short-noise') || l.includes('asr-fallback')));
});

test('Haas：asrEngine()——worker 在跑或停在錯誤時回它啟動用的引擎，停著時回設定值；設定不認得的值當 whisper', (t) => {
  const s = setup(t, { whisperState: 'stopped' });
  assert.equal(s.svc.asrEngine(), 'whisper');
  s.cfg.current = deepMerge(s.cfg.current, { live: { asrEngine: 'haas' } });
  assert.equal(s.svc.asrEngine(), 'haas', '停著：看設定');
  s.whisper.set({ state: 'ready', engine: 'whisper' });
  assert.equal(s.svc.asrEngine(), 'whisper', '還在跑的是 Whisper 啟動的 worker');
  s.whisper.set({ state: 'error', errorCode: 'HAAS_UNAVAILABLE', engine: 'haas' });
  assert.equal(s.svc.asrEngine(), 'haas');
  s.whisper.set({ state: 'stopped', engine: 'haas' });
  s.cfg.current = deepMerge(s.cfg.current, { live: { asrEngine: 'bogus' } });
  assert.equal(s.svc.asrEngine(), 'whisper');
});
