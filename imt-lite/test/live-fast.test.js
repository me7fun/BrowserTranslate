'use strict';
// live.js 的快速模式（plans/imt-lite-live-fast.md 修訂 1–4）：引擎固定在會話上、依引擎算就緒、本機程序依「使用中的會話」倒數釋放。
// Whisper、claude、PLaMo 都用記憶體裡的替身（PLaMo 管理器本身的行程行為在 live-plamo.test.js 用假 llama-server 測）。
const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');

const { createLiveService } = require('../live');
const { createPlamoHost, PLAMO_SWITCH_RELEASE_MS } = require('../plamo-host');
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
      if (text.includes('QZINVALID')) return Promise.reject(Object.assign(new Error('x'), { code: 'PLAMO_INVALID', reason: 'kana', ms: 21, retried: true }));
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

function setup(t, { engine = 'plamo', releaseAfterSec = 15, iso = 'ok', plamo, whisperState = 'ready', releaseMs } = {}) {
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
  const log = { info: (s) => logs.push(String(s)), warn: (s) => logs.push(String(s)) };
  // server.js 的接法：plamoHost 持有 llama-server 的常駐規則，直播字幕只借用；伺服器啟動時 sync('startup')、每次設定存檔後 sync('settings')
  const host = createPlamoHost({ plamo: pl, getConfig: () => cfg.current, log, limits: releaseMs === undefined ? {} : { releaseMs } });
  const svc = createLiveService({ store, log, ensureIsolation, whisper, translator, plamo: pl, plamoHost: host });
  host.sync('startup');
  t.after(async () => { await svc.close(); await host.close(); });
  const pcm = Buffer.alloc(16000, 1).toString('base64');
  return {
    svc, host, cfg, whisper, translator, plamo: pl, logs, isoCalls,
    setEngine: (e) => { cfg.current = deepMerge(cfg.current, { live: { engine: e } }); },
    // 模擬設定頁 PUT：改設定後呼叫 onSettingsChange（server.js 存檔成功後就是這樣做）
    switchEngine: (e) => { const prev = cfg.current; cfg.current = deepMerge(prev, { live: { engine: e } }); svc.onSettingsChange(prev, cfg.current); host.sync('settings'); },
    saveOther: () => { const prev = cfg.current; cfg.current = deepMerge(prev, { live: { displayLines: prev.live.displayLines === 3 ? 2 : 3 } }); svc.onSettingsChange(prev, cfg.current); host.sync('settings'); },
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
  assert.ok(s.plamo.ensure.length >= 1 && s.plamo.ensure.every((o) => o.userInitiated === true));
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

test('譯文檢查（plans/imt-lite-plamo-quality.md 包 2）：PLaMo 判壞（PLAMO_INVALID）→ 這句顯示原文（dst＝原文、沒有 error）、log result=PLAMO_INVALID、不擋下一句、會話不終止', async (t) => {
  const s = setup(t);
  const r = await s.started({});
  s.whisper.result(1, 'QZINVALID一句');
  s.whisper.result(1, '二句');
  await until(() => s.plamo.calls.length === 2, '兩句');
  await sleep(5);
  const p = await s.svc.poll({ sessionId: r.sessionId });
  assert.deepEqual(p.items.map((it) => [it.src, it.dst, it.error]), [['QZINVALID一句', 'QZINVALID一句', null], ['二句', '快:二句', null]]);
  assert.ok(!('error' in p.items[0]) || p.items[0].error === null);
  assert.equal(p.state, 'ready');
  assert.ok(s.logs.some((l) => /event=sentence engine=plamo result=PLAMO_INVALID .*plamoMs=21 retried=true/.test(l)));
});

// ---- 新規則（使用者改需求）：llama-server 的載入／釋放跟著「引擎選擇」走，不跟直播字幕開關、會話走 ----

test('新規則 1：伺服器啟動時設定已是 plamo → 建立服務時就載入 llama-server（還沒有任何會話）；設定是 claude → 不載入', async (t) => {
  const s = setup(t);
  assert.deepEqual(s.plamo.ensure, [{ userInitiated: true }], '建立服務就叫 ensureStarted');
  assert.equal(s.plamo.getStatus().state, 'ready');
  assert.ok(s.logs.some((l) => l.includes('event=plamo-load reason=startup features=live')));
  const c = setup(t, { engine: 'claude' });
  assert.equal(c.plamo.ensure.length, 0);
  assert.equal(c.plamo.getStatus().state, 'stopped');
});

test('新規則 1：設定改成 plamo 就載入並常駐；會話開始、結束、取代都不停（releaseAfterSec=0 也不停、不倒數）', async (t) => {
  const s = setup(t, { engine: 'claude', releaseAfterSec: 0 });
  assert.equal(s.plamo.getStatus().state, 'stopped');
  s.switchEngine('plamo');
  assert.equal(s.plamo.getStatus().state, 'ready', '存成 plamo 就載入');
  const r = await s.started({});
  await s.started({}); // 取代
  const r3 = await s.started({});
  s.svc.stop({ sessionId: r3.sessionId });
  await sleep(50);
  assert.deepEqual(s.plamo.stops, [], '會話結束不停');
  assert.equal(s.plamo.getStatus().state, 'ready');
  assert.ok(!s.logs.some((l) => l.includes('target=plamo') || l.includes('event=plamo-release')), 'llama-server 不走會話的釋放倒數');
  assert.deepEqual(s.whisper.stops, ['release'], 'Whisper 照舊依 releaseAfterSec 釋放');
  assert.ok(r.sessionId);
});

test('新規則 2：改成 claude → 60 秒倒數（PLAMO_SWITCH_RELEASE_MS＝60000），期間改回 plamo 取消、不重載；到期才停掉 llama-server', async (t) => {
  assert.equal(PLAMO_SWITCH_RELEASE_MS, 60000);
  const s = setup(t, { releaseMs: 150 });
  const spawnsBefore = s.plamo.ensure.length;
  s.switchEngine('claude');
  assert.ok(s.logs.some((l) => l.includes('event=plamo-release-armed afterMs=150')));
  await sleep(60);
  s.switchEngine('plamo');
  assert.ok(s.logs.some((l) => l.includes('event=plamo-release-cancel')));
  await sleep(200);
  assert.deepEqual(s.plamo.stops, [], '改回 plamo：不停');
  assert.equal(s.plamo.getStatus().state, 'ready');
  assert.ok(s.plamo.ensure.length - spawnsBefore <= 1, '改回只確認一次（已經 ready 不重載）');
  // 別的設定存檔（引擎仍是 claude）不會重設倒數
  s.switchEngine('claude');
  await sleep(80);
  s.saveOther();
  await until(() => s.plamo.stops.length === 1, '到期停止', 1000);
  assert.deepEqual(s.plamo.stops, ['unused']);
  assert.ok(s.logs.some((l) => l.includes('event=plamo-release reason=unused')));
});

test('新規則 2：倒數到期時還有快速模式的會話在用 → 先不停，那個會話結束才停', async (t) => {
  const s = setup(t, { releaseMs: 100 });
  const r = await s.started({});
  s.switchEngine('claude');
  await sleep(200);
  assert.deepEqual(s.plamo.stops, [], '會話還在用');
  s.svc.stop({ sessionId: r.sessionId });
  await until(() => s.plamo.stops.length === 1, '會話結束後停', 1000);
});

test('新規則 3：llama-server 崩潰（error）→ 不立刻重啟（plamo-host 的自動重啟要等間隔、最多 3 次，見 plamo-host.test.js）；引擎仍是 plamo 時，下次會話開始或設定再存一次立即重試', async (t) => {
  const s = setup(t);
  s.plamo.set({ state: 'error', errorCode: 'PLAMO_CRASHED' });
  await sleep(30);
  const n = s.plamo.ensure.length;
  assert.equal(s.plamo.getStatus().state, 'error', '不立刻重啟（自動重啟間隔預設 1 秒）');
  s.saveOther();
  assert.equal(s.plamo.ensure.length, n + 1);
  assert.deepEqual(s.plamo.ensure.at(-1), { userInitiated: true }, '設定再存一次 → 重試');
  assert.equal(s.plamo.getStatus().state, 'ready');
  s.plamo.set({ state: 'error', errorCode: 'PLAMO_CRASHED' });
  await s.started({});
  assert.deepEqual(s.plamo.ensure.at(-1), { userInitiated: true }, '會話開始 → 重試');
  assert.equal(s.plamo.getStatus().state, 'ready');
});

test('新規則 4：Whisper 的 releaseAfterSec 預設 300（範圍 0–600 不變）；會話結束 300 秒後才釋放 Whisper，llama-server 不受影響', async (t) => {
  assert.equal(defaultConfig().live.releaseAfterSec, 300);
  const cfg = { current: defaultConfig() };
  const whisper = fakeWhisper('ready');
  const pl = fakePlamo();
  const logs = [];
  const svc = createLiveService({ store: { get: () => cfg.current }, log: { info: (x) => logs.push(String(x)), warn: () => {} }, ensureIsolation: () => Promise.resolve(), whisper, translator: fakeTranslator(), plamo: pl });
  t.after(() => svc.close());
  const r = svc.start({});
  svc.stop({ sessionId: r.sessionId });
  assert.ok(logs.some((l) => l.includes('event=release-armed target=whisper afterMs=300000')));
  assert.ok(!logs.some((l) => l.includes('target=plamo')));
});

test('新規則 1：llama-server 載入中（loading）會話就結束 → 照樣載入、不停', async (t) => {
  const pl = fakePlamo({ autoReady: false });
  const s = setup(t, { plamo: pl, releaseAfterSec: 0 });
  const r = await s.started({});
  assert.equal(pl.getStatus().state, 'loading');
  s.svc.stop({ sessionId: r.sessionId });
  assert.deepEqual(pl.stops, []);
  assert.equal(pl.getStatus().state, 'loading');
});
test('停用直播字幕：立刻作廢會話、停掉 Whisper；引擎仍選 plamo 時 llama-server 照樣常駐（Codex#3：只看引擎選擇、不看開關），改回 claude 才走 60 秒倒數（不立刻停）；status 帶唯讀的 plamoServerFound／plamoModelFound／plamoState（不回傳路徑）；live.close 不關借來的 llama-server，host.close 才關', async (t) => {
  const s = setup(t, { releaseAfterSec: 1, releaseMs: 150 });
  await s.started({});
  let st = s.svc.status();
  assert.deepEqual([st.plamoServerFound, st.plamoModelFound, st.plamoState], [true, false, 'ready']);
  assert.ok(!JSON.stringify(st).includes('"S"') && !JSON.stringify(st).includes('"M"'), '不回傳 PLaMo 路徑');
  const prev = s.cfg.current;
  s.cfg.current = deepMerge(prev, { live: { enabled: false } });
  s.svc.onSettingsChange(prev, s.cfg.current);
  s.host.sync('settings');
  assert.ok(s.whisper.stops.includes('disabled'));
  await sleep(250);
  assert.deepEqual(s.plamo.stops, [], '停用但引擎仍是 plamo：不停');
  assert.equal(s.host.status().state, 'loaded');
  s.switchEngine('claude');
  assert.deepEqual(s.plamo.stops, [], '不立刻停');
  assert.equal(s.host.status().state, 'releasing');
  await until(() => s.plamo.stops.length === 1, '倒數到期', 1000);
  st = s.svc.status();
  assert.equal(st.plamoState, 'stopped');
  await s.svc.close();
  assert.equal(s.plamo.closed, false, 'live.close 不關借來的 llama-server');
  await s.host.close();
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
  assert.ok(!s.logs.some((l) => l.includes('target=plamo') || l.includes('event=plamo-')), 'llama-server 本來就停著：不載入、不倒數');
});

test('語音辨識立即釋放（A62）：whisperStatus 狀態轉換（loaded／loading／releasing＋releaseInMs／stopped／error、inUse）；releaseWhisperNow 會話中 WHISPER_IN_USE、倒數中或已載入沒會話都能放、沒載入 WHISPER_NOT_LOADED；放掉後倒數清掉不再觸發、下次開會話重新載入', async (t) => {
  const s = setup(t, { engine: 'claude', releaseAfterSec: 1 });
  // 已載入但沒有會話（也沒倒數）
  assert.deepEqual(s.svc.whisperStatus(), { state: 'loaded', releaseInMs: null, inUse: false, errorCode: null });
  // 會話中：不能放
  const r = await s.started({});
  assert.deepEqual(s.svc.whisperStatus(), { state: 'loaded', releaseInMs: null, inUse: true, errorCode: null });
  assert.deepEqual(s.svc.releaseWhisperNow(), { ok: false, code: 'WHISPER_IN_USE' });
  assert.deepEqual(s.whisper.stops, []);
  s.whisper.set({ state: 'loading' });
  assert.equal(s.svc.whisperStatus().state, 'loading');
  s.whisper.set({ state: 'ready' });
  // 會話結束 → 倒數中
  s.svc.stop({ sessionId: r.sessionId });
  let st = s.svc.whisperStatus();
  assert.equal(st.state, 'releasing');
  assert.equal(st.inUse, false);
  assert.ok(st.releaseInMs > 800 && st.releaseInMs <= 1000, String(st.releaseInMs));
  assert.deepEqual(s.svc.releaseWhisperNow(), { ok: true });
  assert.deepEqual(s.whisper.stops, ['manual']);
  assert.deepEqual(s.svc.whisperStatus(), { state: 'stopped', releaseInMs: null, inUse: false, errorCode: null });
  assert.ok(s.logs.some((l) => l.includes('event=release target=whisper reason=manual')));
  assert.deepEqual(s.svc.releaseWhisperNow(), { ok: false, code: 'WHISPER_NOT_LOADED' }, '已停：不動作');
  await sleep(1200);
  assert.deepEqual(s.whisper.stops, ['manual'], '倒數已清掉：到期不會再 release');
  // 下次開會話照常重新載入
  const before = s.whisper.ensure.length;
  const r2 = await s.started({});
  assert.equal(s.whisper.ensure.length, before + 1);
  assert.equal(s.whisper.getStatus().state, 'loading');
  // 會話結束時還在載入 → 倒數中（不是 loading）；這時也能放
  s.svc.stop({ sessionId: r2.sessionId });
  assert.equal(s.svc.whisperStatus().state, 'releasing');
  // 管理器自己閒置釋放（stopped）時倒數還掛著 → 照實回 stopped
  s.whisper.set({ state: 'stopped' });
  assert.equal(s.svc.whisperStatus().state, 'stopped');
  // error：回錯誤代碼、不能放
  s.whisper.set({ state: 'error', errorCode: 'WHISPER_UNAVAILABLE' });
  assert.deepEqual(s.svc.whisperStatus(), { state: 'error', releaseInMs: null, inUse: false, errorCode: 'WHISPER_UNAVAILABLE' });
  assert.deepEqual(s.svc.releaseWhisperNow(), { ok: false, code: 'WHISPER_NOT_LOADED' });
  // 已載入、沒有會話也沒在倒數（例如崩潰自動重啟後）→ 也能放
  s.whisper.set({ state: 'ready', errorCode: null });
  await sleep(1100); // 讓還掛著的倒數走完（stop('release')）
  s.whisper.set({ state: 'ready' });
  const n = s.whisper.stops.length;
  assert.equal(s.svc.whisperStatus().state, 'loaded');
  assert.deepEqual(s.svc.releaseWhisperNow(), { ok: true });
  assert.equal(s.whisper.stops.length, n + 1);
});

test('Codex#3 立即釋放要等行程確認結束：state 已 stopped 但行程還在 → stopping；waitWhisperExited／host.waitStopped 等到行程結束回 true、逾時回 false', async (t) => {
  const s = setup(t, { engine: 'claude', releaseAfterSec: 600 });
  let wAlive = 1;
  s.whisper.aliveCount = () => wAlive;
  assert.deepEqual(s.svc.releaseWhisperNow(), { ok: true });
  assert.equal(s.svc.whisperStatus().state, 'stopping', '要求結束了但行程還在');
  assert.equal(await s.svc.waitWhisperExited(60), false, '逾時');
  setTimeout(() => { wAlive = 0; }, 30);
  assert.equal(await s.svc.waitWhisperExited(1000), true);
  assert.equal(s.svc.whisperStatus().state, 'stopped');
  // PLaMo：同一個規則
  let pAlive = 0;
  s.plamo.stats = () => ({ spawns: 1, alive: pAlive });
  s.switchEngine('plamo');
  await sleep(0);
  s.switchEngine('claude');
  assert.equal(s.host.status().state, 'releasing');
  pAlive = 1;
  assert.deepEqual(s.host.releaseNow(), { ok: true });
  assert.equal(s.host.status().state, 'stopping');
  assert.equal(await s.host.waitStopped(60), false);
  setTimeout(() => { pAlive = 0; }, 30);
  assert.equal(await s.host.waitStopped(1000), true);
  assert.equal(s.host.status().state, 'stopped');
});

test('快速模式、伺服器這次沒有實例：llama-server 或 Whisper 的狀態帶 noInstance → /start、/chunk、/poll 照舊是 error＋原錯誤碼，另帶 noInstance: true；一般載入失敗不帶', async (t) => {
  const pl = fakePlamo();
  pl.ensureStarted = (o = {}) => { pl.ensure.push(o); pl.set({ state: 'error', errorCode: 'PLAMO_LOAD_FAILED', noInstance: true }); return pl.getStatus(); };
  const s = setup(t, { plamo: pl });
  const r = await s.started({});
  assert.deepEqual([r.state, r.errorCode, r.noInstance], ['error', 'PLAMO_LOAD_FAILED', true]);
  const c = s.chunk(r.sessionId, 0);
  assert.deepEqual([c.accepted, c.state, c.errorCode, c.noInstance], [false, 'error', 'PLAMO_LOAD_FAILED', true]);
  const p = await s.svc.poll({ sessionId: r.sessionId, waitMs: 0 });
  assert.deepEqual([p.state, p.errorCode, p.noInstance], ['error', 'PLAMO_LOAD_FAILED', true]);
  // Whisper 先出錯（沒有實例）→ 用 Whisper 的錯誤碼與旗標
  const w = setup(t, { whisperState: 'error' });
  w.whisper.set({ errorCode: 'WHISPER_LOAD_FAILED', noInstance: true });
  const rw = await w.started({});
  assert.deepEqual([rw.state, rw.errorCode, rw.noInstance], ['error', 'WHISPER_LOAD_FAILED', true]);
  // 一般的載入失敗：沒有 noInstance
  const g = fakePlamo();
  g.ensureStarted = (o = {}) => { g.ensure.push(o); g.set({ state: 'error', errorCode: 'PLAMO_LOAD_FAILED' }); return g.getStatus(); };
  const s2 = setup(t, { plamo: g });
  const r2 = await s2.started({});
  assert.deepEqual([r2.state, r2.errorCode, 'noInstance' in r2], ['error', 'PLAMO_LOAD_FAILED', false]);
});
