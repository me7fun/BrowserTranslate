'use strict';
// live.js 的暫定字幕（plans/imt-lite-live-interim.md 包 4、修訂 2）：會話協調層、/poll 的 interim／interimRev、
// 定稿取代、(spawn, uttId) 對應、PLaMo 暫定翻譯的取消與讓位、開關關著／舊腳本時回應逐字不變。
// Whisper、claude、PLaMo 都用記憶體裡的替身（worker 與 PLaMo 本身的行為另有測試）。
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
    sent: [], resets: [],
    getStatus: () => ({ ...w.st }),
    ensureStarted: () => w.getStatus(),
    sendAudio: (...args) => { w.sent.push(args); return { accepted: true, dropped: false }; },
    reset: (session) => w.resets.push(session),
    stop: () => {},
    onConfigChange: () => false,
    close: async () => {},
    set(patch) { Object.assign(w.st, patch); w.events.emit('state', w.getStatus()); },
    // 新版 worker：result 一律帶 uttId／spawn／waitedMs／送出時間（manager 轉過來的樣子）
    result(session, text, uttId, extra = {}) {
      w.events.emit('result', { session, seq: 0, text, language: 'ja', languageProbability: 0.95, hint: null, detectedLanguage: 'ja', detectedProbability: 0.95,
        redetected: false, audioMs: 2500, whisperMs: 50, uttId, spawn: 1, waitedMs: 0, firstSentAt: 1000, lastSentAt: 3000, ...extra });
    },
    interim(session, text, uttId, extra = {}) {
      w.events.emit('interim', { session, seq: 0, uttId, spawn: 1, text, language: 'ja', audioMs: 1500, whisperMs: 30, firstSentAt: 1000, lastSentAt: 2000, ...extra });
    },
  };
  return w;
}

function fakeTranslator() {
  const tr = {
    calls: [], holding: false, pending: [],
    translate: ({ text }) => {
      tr.calls.push(text);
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

// PLaMo 替身：translate 預設立刻回「快:原文」，hold 時卡住；translateInterim 依 interimMode：ok（立刻回「暫:原文」）｜hold（卡到 releaseInterim 或被取消）
function fakePlamo() {
  const p = {
    events: new EventEmitter(),
    st: { state: 'ready', errorCode: null },
    calls: [], interims: [], holding: false, pending: [], interimMode: 'ok', interimPending: [],
    getStatus: () => ({ ...p.st }),
    ensureStarted: () => p.getStatus(),
    stop: () => {},
    reset: () => {},
    translate: ({ text }) => {
      p.calls.push(text);
      if (text.includes('QZREUSE')) return Promise.resolve({ dst: `暫:${text}`, skip: false, ms: 0, retried: false, reused: true, glossaryHits: 0 });
      if (!p.holding) return Promise.resolve({ dst: `快:${text}`, skip: false, ms: 3, retried: false });
      return new Promise((resolve) => p.pending.push(() => resolve({ dst: `快:${text}`, skip: false, ms: 3, retried: false })));
    },
    translateInterim: ({ text, targetLang, srcLang, signal }) => {
      const rec = { text, targetLang, srcLang, signal, aborted: false };
      p.interims.push(rec);
      if (text.includes('QZNOISE')) return Promise.resolve({ dst: '', skip: true, reason: 'noise', ms: 0 });
      if (p.interimMode === 'ok') return Promise.resolve({ dst: `暫:${text}`, skip: false, ms: 2 });
      return new Promise((resolve, reject) => {
        signal.addEventListener('abort', () => { rec.aborted = true; reject(Object.assign(new Error('x'), { code: 'CANCELLED' })); }, { once: true });
        p.interimPending.push(() => resolve({ dst: `暫:${text}`, skip: false, ms: 2 }));
      });
    },
    releaseInterim() { p.interimPending.splice(0).forEach((f) => f()); },
    releaseAll() { p.pending.splice(0).forEach((f) => f()); },
    close: async () => {},
    availability: () => ({ serverFound: true, modelFound: true }),
  };
  return p;
}

function setup(t, { interim = true, engine = 'claude', limits = {} } = {}) {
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

// 和以前逐字相同的 /poll 回應（舊腳本、或開關關著）
const PLAIN_KEYS = ['cursor', 'device', 'droppedMs', 'errorCode', 'items', 'state', 'whisperState'];
const PLAIN_ITEM_KEYS = ['audioMs', 'dst', 'error', 'id', 'lang', 'skipped', 'src'];

test('相容：舊腳本（/start 不帶 interim）配開關開著的新伺服器 → 不啟用：worker 不收到 interim 旗標（sendAudio 參數和以前一樣 5 個）、暫定事件不理、/poll 回應的鍵和以前逐字相同（items 也沒有新欄位）', async (t) => {
  const s = setup(t, { interim: true });
  const { sessionId } = await s.started({ targetLang: 'en' });   // 目標 zh-TW 會多 { hant: true }（另有測試）；這裡鎖「沒有額外參數」
  s.chunk(sessionId, 0);
  assert.equal(s.whisper.sent[0].length, 5, 'sendAudio(session, seq, pcm, hint, languages)');
  s.whisper.interim(1, '今日は', 2);
  s.whisper.result(1, '今日はいい天気', 2);
  await until(() => s.translator.calls.length === 1, 'translate');
  await sleep(0);
  const p = await s.poll(sessionId);
  assert.deepEqual(Object.keys(p).sort(), PLAIN_KEYS);
  assert.deepEqual(p.items.map((it) => Object.keys(it).sort()), [PLAIN_ITEM_KEYS]);
  assert.deepEqual(p.items[0], { id: 1, src: '今日はいい天気', dst: '譯:今日はいい天気', lang: 'ja', skipped: false, error: null, audioMs: 2500 });
  assert.ok(!s.logs.some((l) => l.includes('event=interim')));
});

test('相容：新腳本（interim:true）配開關關著（明確設成關；預設是開）→ 同樣不啟用、回應逐字相同；/start 回應也沒有新鍵', async (t) => {
  const s = setup(t, { interim: false });
  const r = await s.started({ interim: true, targetLang: 'en' });
  assert.deepEqual(Object.keys(r).sort(), ['device', 'errorCode', 'sessionId', 'state', 'whisperState']);
  s.chunk(r.sessionId, 0);
  assert.equal(s.whisper.sent[0].length, 5);
  s.whisper.interim(1, '今日は', 2);
  s.whisper.result(1, '今日はいい天気', 2);
  await until(() => s.translator.calls.length === 1, 'translate');
  await sleep(0);
  const p = await s.poll(r.sessionId, { interimRev: 0 });
  assert.deepEqual(Object.keys(p).sort(), PLAIN_KEYS);
  assert.deepEqual(Object.keys(p.items[0]).sort(), PLAIN_ITEM_KEYS);
});

test('驗證：interim、metrics 不是布林 → 400；interimRev 不是非負整數 → 400', async (t) => {
  const s = setup(t);
  for (const v of ['yes', 1, null]) assert.equal(await errCode(() => s.svc.start({ interim: v })), '400 INVALID_REQUEST', JSON.stringify(v));
  for (const v of ['yes', 1]) assert.equal(await errCode(() => s.svc.start({ metrics: v })), '400 INVALID_REQUEST', JSON.stringify(v));
  const { sessionId } = await s.started({ interim: true });
  for (const v of [-1, 1.5, '3', null]) assert.equal(await errCode(() => s.poll(sessionId, { interimRev: v })), '400 INVALID_REQUEST', JSON.stringify(v));
  assert.equal(await errCode(() => s.poll(sessionId, { interimRev: 0 })), 'OK');
});

test('Claude 引擎：暫定到了 → /poll 帶 interimRev 與 interim（原文、dst 空、語段編號是會話內的），不呼叫 claude；同一句的定稿翻好時，定稿項目（帶 uttId）與 interim:null 同一次回來', async (t) => {
  const s = setup(t);
  const { sessionId } = await s.started({ interim: true });
  s.chunk(sessionId, 0);
  assert.deepEqual(s.whisper.sent[0][5], { interim: true, hant: true }, '會話啟用暫定：worker 收到 interim 旗標（預設目標 zh-TW 另帶 hant）');
  let p = await s.poll(sessionId, { interimRev: 0 });
  assert.deepEqual([p.interimRev, p.interim], [0, null], '啟用的會話一律帶 interimRev');
  s.whisper.interim(1, '今日は', 7);
  p = await s.poll(sessionId, { interimRev: 0 });
  assert.equal(p.interimRev, 1);
  assert.deepEqual(p.interim, { uttId: 1, src: '今日は', dst: '', lang: 'ja', audioMs: 1500, whisperMs: 30, firstSentAt: 1000, lastSentAt: 2000 });
  s.whisper.interim(1, '今日は', 7);
  assert.equal((await s.poll(sessionId)).interimRev, 1, '同一句、文字沒變：不更新');
  s.whisper.interim(1, '今日はいい', 7);
  p = await s.poll(sessionId);
  assert.deepEqual([p.interimRev, p.interim.uttId, p.interim.src], [2, 1, '今日はいい']);
  s.translator.holding = true;
  s.whisper.result(1, '今日はいい天気', 7, { waitedMs: 120 });
  await until(() => s.translator.calls.length === 1, 'translate');
  p = await s.poll(sessionId);
  assert.deepEqual([p.items.length, p.interim.src, p.interimRev], [0, '今日はいい天気', 3], '翻譯中：暫定換成定稿原文');
  s.translator.releaseAll();
  await until(async () => (await s.poll(sessionId)).items.length === 1, '定稿');
  p = await s.poll(sessionId);
  assert.deepEqual([p.interim, p.interimRev], [null, 4]);
  assert.deepEqual(p.items[0], { id: 1, src: '今日はいい天気', dst: '譯:今日はいい天気', lang: 'ja', skipped: false, error: null, audioMs: 2500, uttId: 1, firstSentAt: 1000, lastSentAt: 3000, waitedMs: 120 });
  assert.deepEqual(s.translator.calls, ['今日はいい天気'], '暫定不送 claude');
  // 已定稿的那句再來一筆晚到的暫定：不理
  s.whisper.interim(1, '今日は', 7);
  assert.equal((await s.poll(sessionId)).interim, null);
  assert.ok(s.logs.some((l) => /event=sentence result=ok .*waitedMs=120/.test(l)));
  assert.ok(s.logs.some((l) => /event=interim /.test(l)));
  assert.ok(!s.logs.some((l) => l.includes('今日は')), 'log 不含文字');
});

test('修訂 2 第 1 條：清空暫定（interim:null）之後，帶上最新 interimRev 的長輪詢會正常等到逾時（不會一直立刻返回）；interimRev 變大才提早喚醒', async (t) => {
  const s = setup(t);
  const { sessionId } = await s.started({ interim: true });
  s.whisper.interim(1, 'あ', 3);
  s.whisper.result(1, 'あいう', 3);
  await until(async () => (await s.poll(sessionId)).items.length === 1, '定稿');
  const p = await s.poll(sessionId);
  assert.equal(p.interim, null);
  const rev = p.interimRev;
  assert.ok(rev >= 2, '暫定出現與清空各加一');
  let t0 = Date.now();
  const q = await s.poll(sessionId, { after: p.cursor, waitMs: 300, interimRev: rev });
  assert.ok(Date.now() - t0 >= 250, `等到逾時：${Date.now() - t0} ms`);
  assert.deepEqual([q.items, q.interim, q.interimRev], [[], null, rev]);
  t0 = Date.now();
  const waiting = s.poll(sessionId, { after: p.cursor, waitMs: 1000, interimRev: rev });
  await sleep(50);
  s.whisper.interim(1, 'えお', 4);
  const w = await waiting;
  assert.ok(Date.now() - t0 < 500, '新的暫定提早喚醒');
  assert.deepEqual([w.interimRev, w.interim.src], [rev + 1, 'えお']);
  t0 = Date.now();
  const old = await s.poll(sessionId, { after: p.cursor, waitMs: 1000, interimRev: rev });
  assert.ok(Date.now() - t0 < 100, '請求的 interimRev 比較舊 → 立刻回');
  assert.equal(old.interimRev, rev + 1);
});

test('修訂 2 第 2 條：語段編號以 (spawn, uttId) 對應成會話內單調的編號——worker 重啟（spawn 2、uttId 從頭算）後新暫定不被拒、舊暫定當場清掉（狀態變 loading）；同一個 worker 清緩衝後的新號照收；定稿不會清錯句', async (t) => {
  const s = setup(t);
  const { sessionId } = await s.started({ interim: true });
  s.whisper.result(1, '一', 5);
  await until(async () => (await s.poll(sessionId)).items.length === 1, '定稿 1');
  s.whisper.interim(1, '二の途中', 6);                // 被清緩衝的那句（之後不會有定稿）
  s.whisper.interim(1, '三', 8);                      // 同一個 worker、清緩衝後的新號
  let p = await s.poll(sessionId);
  assert.deepEqual([p.interim.uttId, p.interim.src], [3, '三']);
  s.whisper.interim(1, '四の途中', 9);
  const rev = (await s.poll(sessionId)).interimRev;
  s.whisper.set({ state: 'loading' });                // worker 崩潰重啟
  p = await s.poll(sessionId);
  assert.deepEqual([p.interim, p.interimRev], [null, rev + 1], '舊暫定當場清掉');
  s.whisper.set({ state: 'ready' });
  s.whisper.interim(1, '五', 2, { spawn: 2 });        // 新的 worker：uttId 從頭算
  p = await s.poll(sessionId);
  assert.deepEqual([p.interim.uttId, p.interim.src], [5, '五'], '不被當成已定稿的舊號');
  s.whisper.result(1, '五です', 2, { spawn: 2 });
  await until(async () => (await s.poll(sessionId)).items.length === 2, '定稿 5');
  p = await s.poll(sessionId);
  assert.deepEqual(p.items.map((it) => it.uttId), [1, 5]);
});

test('丟掉的定稿（空白、短的外語段）也清掉同一句的暫定；backlog 丟掉的那句不會清到較新的暫定；作廢的會話不再收暫定', async (t) => {
  const s = setup(t, { limits: { claudeBacklog: 1 } });
  const { sessionId } = await s.started({ interim: true });
  s.whisper.interim(1, 'ノイズ', 2);
  s.whisper.result(1, '', 2);
  let p = await s.poll(sessionId);
  assert.deepEqual([p.interim, p.items.length], [null, 0], '空白定稿 → 清掉');
  s.translator.holding = true;
  s.whisper.result(1, 'A', 3);
  await until(() => s.translator.calls.length === 1, 'A 翻譯中');
  s.whisper.result(1, 'B', 4);
  s.whisper.result(1, 'C', 5);                        // backlog 1：B 被丟（LIVE_DROPPED）
  s.whisper.interim(1, 'D途中', 6);
  s.whisper.result(1, 'D', 6);                        // C 被丟：C 比 D 舊，不清 D 的暫定
  p = await s.poll(sessionId);
  assert.deepEqual(p.items.map((it) => it.error), ['LIVE_DROPPED', 'LIVE_DROPPED']);
  assert.deepEqual([p.interim.uttId, p.interim.src], [5, 'D'], '丟掉較舊的句子不清較新的暫定（D 翻譯前先換成定稿原文）');
  s.translator.holding = false;
  s.translator.releaseAll();
  await until(async () => (await s.poll(sessionId)).items.length === 4, 'A、D 定稿');
  assert.equal((await s.poll(sessionId)).interim, null);
  await s.svc.stop({ sessionId });
  s.whisper.interim(1, 'E', 9);
  assert.equal(await errCode(() => s.poll(sessionId)), '404 SESSION_NOT_FOUND');
});

test('快速模式：暫定送 PLaMo 暫定翻譯 → dst 更新、interimRev 加一；新的暫定取消在途的那筆；同一句等新譯文時保留上一版 dst；定稿排隊或翻譯中時暫定不送 PLaMo（只更新原文）；定稿一到就取消在途的暫定翻譯', async (t) => {
  const s = setup(t, { engine: 'plamo' });
  const { sessionId } = await s.started({ interim: true });
  s.whisper.interim(1, '今日は', 2);
  await until(async () => (await s.poll(sessionId)).interim.dst === '暫:今日は', '暫定譯文');
  let p = await s.poll(sessionId);
  assert.equal(p.interimRev, 2, '原文一次、譯文一次');
  assert.deepEqual(s.plamo.interims.map((r) => [r.text, r.targetLang, r.srcLang]), [['今日は', 'zh-TW', 'ja']]);
  s.plamo.interimMode = 'hold';
  s.whisper.interim(1, '今日はいい', 2);
  s.whisper.interim(1, '今日はいい天', 2);
  assert.equal(s.plamo.interims[1].aborted, true, '新的暫定取消在途的那筆');
  p = await s.poll(sessionId);
  assert.deepEqual([p.interim.src, p.interim.dst], ['今日はいい天', '暫:今日は'], '同一句：等新譯文時保留上一版 dst');
  s.plamo.releaseInterim();
  await until(async () => (await s.poll(sessionId)).interim.dst === '暫:今日はいい天', '新譯文');
  // 暫定翻譯在途時定稿到了 → 取消；定稿翻譯中：新的一句暫定只更新原文、不送 PLaMo
  s.plamo.holding = true;
  s.plamo.interimMode = 'hold';
  s.whisper.interim(1, '今日はいい天気で', 2);
  const inflight = s.plamo.interims[s.plamo.interims.length - 1];
  assert.equal(inflight.text, '今日はいい天気で');
  s.whisper.result(1, '今日はいい天気', 2);
  assert.equal(inflight.aborted, true, '定稿一到就取消在途的暫定翻譯');
  await until(() => s.plamo.calls.length === 1, '定稿翻譯中');
  const n = s.plamo.interims.length;
  s.whisper.interim(1, '次の文', 3);
  p = await s.poll(sessionId);
  assert.deepEqual([p.interim.src, p.interim.dst], ['次の文', ''], '新的一句：dst 清空');
  assert.equal(s.plamo.interims.length, n, '定稿翻譯中不送暫定翻譯');
  s.plamo.holding = false;
  s.plamo.releaseAll();
  await until(async () => (await s.poll(sessionId)).items.length === 1, '定稿');
  p = await s.poll(sessionId);
  assert.equal(p.interim.src, '次の文', '別句的暫定不受影響');
  assert.equal(p.items[0].uttId, 1, 'worker 的 uttId 2 是這個會話第一次看到的 → 1');
  // 語氣詞（skip）：dst 空、照樣顯示原文
  s.plamo.interimMode = 'ok';
  s.whisper.interim(1, 'QZNOISE', 4);
  await until(() => s.plamo.interims.some((r) => r.text === 'QZNOISE'), '送了');
  await sleep(0);
  assert.equal((await s.poll(sessionId)).interim.dst, '');
});

test('metrics:true（開發用，tools/live-bench.js）：沒開暫定也在定稿項目帶 uttId／送出時間／waitedMs；不帶 interim 鍵', async (t) => {
  const s = setup(t, { interim: false });
  const { sessionId } = await s.started({ metrics: true });
  s.whisper.interim(1, 'あ', 2);
  s.whisper.result(1, 'あいう', 2, { waitedMs: 0 });
  await until(async () => (await s.poll(sessionId)).items.length === 1, '定稿');
  const p = await s.poll(sessionId);
  assert.deepEqual(Object.keys(p).sort(), PLAIN_KEYS);
  assert.deepEqual([p.items[0].uttId, p.items[0].firstSentAt, p.items[0].lastSentAt, p.items[0].waitedMs], [1, 1000, 3000, 0]);
});

test('暫定沿用（plans/imt-lite-plamo-quality.md 包 5）：PLaMo 回 reused:true → event=sentence 多 reused=1（沒沿用的那行和以前一樣）；/start 明確帶 metrics:true 的會話，定稿項目多 reused、plamoMs；只開暫定（沒帶 metrics）與一般會話的項目沒有這兩欄', async (t) => {
  // 一般會話（腳本不送 metrics、不開暫定）：項目鍵和以前逐字相同
  const plain = setup(t, { engine: 'plamo', interim: false });
  const a = await plain.started({});
  plain.whisper.result(1, 'QZREUSE一句', 2);
  plain.whisper.result(1, '二句', 3);
  await until(async () => (await plain.poll(a.sessionId)).items.length === 2, '定稿');
  let p = await plain.poll(a.sessionId);
  assert.deepEqual(p.items.map((it) => Object.keys(it).sort()), [PLAIN_ITEM_KEYS, PLAIN_ITEM_KEYS]);
  const lines = plain.logs.filter((l) => l.includes('event=sentence engine=plamo result=ok'));
  assert.equal(lines.length, 2);
  assert.ok(/ reused=1( |$)/.test(lines[0]), lines[0]);
  assert.ok(!lines[1].includes('reused='), '沒沿用：log 形狀和以前一樣');
  // 只開暫定（腳本的 interim:true，沒帶 metrics）：有 uttId 等欄位，但沒有 reused／plamoMs
  const s = setup(t, { engine: 'plamo' });
  const b = await s.started({ interim: true });
  s.whisper.result(1, 'QZREUSE一句', 2);
  await until(async () => (await s.poll(b.sessionId)).items.length === 1, '定稿');
  p = await s.poll(b.sessionId);
  assert.ok(!('reused' in p.items[0]) && !('plamoMs' in p.items[0]), JSON.stringify(p.items[0]));
  // metrics:true（只有 tools/live-bench.js 會送）
  const m = setup(t, { engine: 'plamo', interim: false });
  const c = await m.started({ metrics: true });
  m.whisper.result(1, 'QZREUSE一句', 2);
  m.whisper.result(1, '二句', 3);
  await until(async () => (await m.poll(c.sessionId)).items.length === 2, '定稿');
  p = await m.poll(c.sessionId);
  assert.deepEqual(p.items.map((it) => [it.reused, it.plamoMs]), [[true, 0], [false, 3]]);
});

test('log：session-start 標 interim=on；session-end 記暫定次數；event=interim 不含文字', async (t) => {
  const s = setup(t);
  const { sessionId } = await s.started({ interim: true });
  s.whisper.interim(1, '秘密の文', 2);
  await s.svc.stop({ sessionId });
  assert.ok(s.logs.some((l) => /event=session-start engine=claude .*interim=on/.test(l)));
  assert.ok(s.logs.some((l) => /event=session-end .*interims=1/.test(l)));
  assert.ok(!s.logs.some((l) => l.includes('秘密')));
});

// ---- 暫定也套「短的外語段」（plans/yakuru-backlog-batch1.md 步驟 1）：只判斷、不改主要語言統計與連續外語計數 ----
// 依序送定稿、每句等它翻完（不會被排隊上限擠掉）；回這一批的 uttId 用到哪
async function finals(s, sessionId, rows, from) {
  let utt = from;
  for (const [text, language, audioMs] of rows) {
    const before = (await s.poll(sessionId)).items.length;
    const dropsBefore = s.logs.filter((l) => /event=(drop-offlang|whisper-empty)/.test(l)).length;
    s.whisper.result(1, text, utt, { language, audioMs, detectedLanguage: language });
    await until(async () => (await s.poll(sessionId)).items.length > before
      || s.logs.filter((l) => /event=(drop-offlang|whisper-empty)/.test(l)).length > dropsBefore, `定稿 ${utt}`);
    utt += 1;
  }
  return utt;
}
const LONG_JA4 = [['長い文一', 'ja', 3000], ['長い文二', 'ja', 3000], ['長い文三', 'ja', 3000], ['長い文四', 'ja', 3000]];
const tail = (s, ev) => s.logs.filter((l) => l.includes(`event=${ev} `)).map((l) => l.replace(/^.*event=/, 'event='));

test('暫定的短外語段：有主要語言（ja）時短的英文暫定不顯示、記 interim-offlang（不含文字、不算暫定次數），畫面上原本的暫定不動；短的日文、夠長的英文暫定照常顯示；還沒有主要語言、dropOffLang 關掉、Haas 的暫定都照常顯示', async (t) => {
  const s = setup(t);
  const { sessionId } = await s.started({ interim: true });
  // 還沒有主要語言：短的英文暫定照常顯示
  s.whisper.interim(1, 'Before', 1, { language: 'en', audioMs: 600 });
  assert.equal((await s.poll(sessionId)).interim.src, 'Before', '還沒有主要語言');
  let utt = await finals(s, sessionId, LONG_JA4, 1);
  assert.equal((await s.poll(sessionId)).interim, null, '定稿清掉暫定');
  s.whisper.interim(1, 'You', utt, { language: 'en', audioMs: 600 });
  let p = await s.poll(sessionId);
  assert.equal(p.interim, null, '短的英文暫定不顯示');
  assert.deepEqual(tail(s, 'interim-offlang'), ['event=interim-offlang lang=en main=ja audioMs=600']);
  assert.ok(!s.logs.some((l) => l.includes('You')), 'log 不含文字');
  // 短的日文暫定 → 顯示；接著下一句短的英文暫定被擋 → 畫面上的日文暫定不動
  s.whisper.interim(1, 'うん', utt + 1, { language: 'ja', audioMs: 400 });
  p = await s.poll(sessionId);
  assert.equal(p.interim.src, 'うん');
  const rev = p.interimRev;
  s.whisper.interim(1, 'Bye.', utt + 2, { language: 'en', audioMs: 500 });
  p = await s.poll(sessionId);
  assert.deepEqual([p.interim.src, p.interimRev], ['うん', rev], '被擋的暫定不換掉畫面上的暫定');
  // 同一句講長了（≥ 2 秒）→ 照常顯示
  s.whisper.interim(1, 'This is a real sentence', utt + 2, { language: 'en', audioMs: 2000 });
  assert.equal((await s.poll(sessionId)).interim.src, 'This is a real sentence', '夠長的英文暫定');
  await s.svc.stop({ sessionId });
  assert.ok(s.logs.some((l) => /event=session-end .*interims=3( |$)/.test(l)), '被擋的暫定不算進暫定次數（Before、うん、長的英文）');

  // dropOffLang 關掉 → 不擋
  const off = setup(t, { limits: { dropOffLang: false } });
  const o = await off.started({ interim: true });
  utt = await finals(off, o.sessionId, LONG_JA4, 1);
  off.whisper.interim(1, 'You', utt, { language: 'en', audioMs: 600 });
  assert.equal((await off.poll(o.sessionId)).interim.src, 'You', 'dropOffLang 關掉');
  assert.equal(tail(off, 'interim-offlang').length, 0);

  // Haas 的暫定（engine:'haas'）不過濾（Haas 的短雜字不過濾；它的語言一律 ja，不能和 Whisper 的主要語言比）
  const h = setup(t);
  const hs = await h.started({ interim: true });
  const en4 = [['English one', 'en', 3000], ['English two', 'en', 3000], ['English three', 'en', 3000], ['English four', 'en', 3000]];
  utt = await finals(h, hs.sessionId, en4, 1);
  h.whisper.interim(1, 'はい', utt, { language: 'ja', audioMs: 400, engine: 'haas' });
  assert.equal((await h.poll(hs.sessionId)).interim.src, 'はい', 'Haas 的暫定');
  h.whisper.interim(1, 'いいえ', utt + 1, { language: 'ja', audioMs: 400 });
  assert.equal((await h.poll(hs.sessionId)).interim.src, 'はい', '對照：Whisper 的短日文暫定（主要語言 en）被擋');
});

test('暫定的短外語段：被擋的暫定不改主要語言統計與連續外語計數——之後的短英文定稿照舊從第 1 段丟起、第 3 段才算換語言；夠長的英文暫定也不算進主要語言', async (t) => {
  const s = setup(t);
  const { sessionId } = await s.started({ interim: true });
  let utt = await finals(s, sessionId, LONG_JA4, 1);
  for (const w of ['Hm', 'Ah', 'Oh']) s.whisper.interim(1, w, utt++, { language: 'en', audioMs: 500 });   // 短的：擋 3 次
  assert.equal(tail(s, 'interim-offlang').length, 3);
  for (const w of ['Long one', 'Long two', 'Long three']) s.whisper.interim(1, w, utt++, { language: 'en', audioMs: 3000 }); // 長的：顯示
  assert.equal((await s.poll(sessionId)).interim.src, 'Long three');
  // 若暫定動了 longLangs（長的 en 進統計 → 視窗沒有主要語言）或 offRun（第 1 段就算換語言），下面就不會是「丟、丟、換」
  await finals(s, sessionId, [['One', 'en', 500], ['Two', 'en', 500], ['Three', 'en', 500]], utt);
  assert.deepEqual(tail(s, 'drop-offlang'), ['event=drop-offlang lang=en main=ja audioMs=500', 'event=drop-offlang lang=en main=ja audioMs=500']);
  assert.deepEqual(tail(s, 'offlang-switch'), ['event=offlang-switch lang=en main=ja run=3 audioMs=500']);
});

test('暫定的短外語段：已連續丟了 2 段同一外語的定稿（再一段就算換語言）→ 那個語言的短暫定照顯示、別的外語照擋；頻道語言清單有英文 → 短英文暫定照顯示', async (t) => {
  const s = setup(t);
  const { sessionId } = await s.started({ interim: true });
  let utt = await finals(s, sessionId, [...LONG_JA4, ['Hi', 'en', 500], ['Yes', 'en', 500]], 1);
  assert.equal(tail(s, 'drop-offlang').length, 2);
  s.whisper.interim(1, 'É isso', utt, { language: 'pt', audioMs: 500 });
  assert.equal((await s.poll(sessionId)).interim, null, '別的外語照擋');
  s.whisper.interim(1, 'Okay', utt + 1, { language: 'en', audioMs: 500 });
  assert.equal((await s.poll(sessionId)).interim.src, 'Okay', '再一段就算換語言：照顯示');

  const c = setup(t);
  const cs = await c.started({ interim: true });
  assert.equal(c.chunk(cs.sessionId, 0, { languages: ['ja', 'en'] }).accepted, true);
  utt = await finals(c, cs.sessionId, LONG_JA4, 1);
  c.whisper.interim(1, 'Thanks', utt, { language: 'en', audioMs: 500 });
  assert.equal((await c.poll(cs.sessionId)).interim.src, 'Thanks', '頻道語言清單裡有 en');
  c.whisper.interim(1, 'Merci', utt + 1, { language: 'fr', audioMs: 500 });
  assert.equal((await c.poll(cs.sessionId)).interim.src, 'Thanks', '清單外的 fr 照擋');
});

test('暫定的短外語段：語言固定開著而且已固定語言 → 短的外語暫定照顯示（暫定是帶提示強制解碼的）', async (t) => {
  const s = setup(t, { limits: { languageLock: true } });
  const { sessionId } = await s.started({ interim: true });
  const utt = await finals(s, sessionId, LONG_JA4, 1);
  assert.ok(s.logs.some((l) => l.includes('event=language-lock lang=ja')), '已固定 ja');
  s.whisper.interim(1, 'You', utt, { language: 'en', audioMs: 500 });
  assert.equal((await s.poll(sessionId)).interim.src, 'You');
  assert.equal(tail(s, 'interim-offlang').length, 0);
});

// ---- 目標繁中（plans/yakuru-live-hant-retry.md）----
test('繁中重轉：目標 zh-TW 才在 sendAudio 多 { hant: true }（沒開暫定時就是 { hant: true }、開了是 { interim: true, hant: true }）；zh-CN／en／ja 不帶，沒開暫定時照舊 5 個參數', async (t) => {
  const off = setup(t, { interim: false });
  for (const [lang, want] of [['zh-TW', { hant: true }], ['zh-CN', undefined], ['en', undefined], ['ja', undefined]]) {
    const { sessionId } = await off.started({ targetLang: lang });
    const n = off.whisper.sent.length;
    off.chunk(sessionId, 0);
    const args = off.whisper.sent[n];
    assert.deepEqual(args[5], want, lang);
    assert.equal(args.length, want ? 6 : 5, lang);
  }
  const on = setup(t, { interim: true });
  for (const [lang, want] of [['zh-TW', { interim: true, hant: true }], ['zh-CN', { interim: true }], ['en', { interim: true }]]) {
    const { sessionId } = await on.started({ targetLang: lang, interim: true });
    const n = on.whisper.sent.length;
    on.chunk(sessionId, 0);
    assert.deepEqual(on.whisper.sent[n][5], want, lang);
  }
});

test('繁中重轉：result／interim 帶 hantRetry → event=sentence、event=interim 的 log 尾巴多 hantRetry=used|kept；沒帶 → 那一行和以前一樣；回應不多欄位', async (t) => {
  const s = setup(t);
  const { sessionId } = await s.started({ interim: true });
  s.chunk(sessionId, 0);
  s.whisper.interim(1, '在這裡', 2, { language: 'zh', hantRetry: 'used' });
  s.whisper.result(1, '在這裡。', 2, { language: 'zh', detectedLanguage: 'zh', hantRetry: 'used' });
  s.whisper.result(1, '就在这里', 3, { language: 'zh', detectedLanguage: 'zh', hantRetry: 'kept' });
  s.whisper.result(1, '大家好', 4, { language: 'zh', detectedLanguage: 'zh' });
  await until(() => s.translator.calls.length === 3, 'translate');
  await sleep(0);
  const sentences = s.logs.filter((l) => l.includes('event=sentence'));
  assert.equal(sentences.length, 3);
  assert.match(sentences[0], / hantRetry=used$/);
  assert.match(sentences[1], / hantRetry=kept$/);
  assert.ok(!sentences[2].includes('hantRetry'));
  const interims = s.logs.filter((l) => l.includes('event=interim engine='));
  assert.equal(interims.length, 1);
  assert.match(interims[0], / hantRetry=used$/);
  const p = await s.poll(sessionId, { interimRev: 0 });
  assert.ok(p.items.every((it) => !('hantRetry' in it)));
});
