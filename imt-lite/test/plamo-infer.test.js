'use strict';
// live-plamo.js 的共用推論層（plans/imt-lite-plamo-all.md 修訂 3、4）：lane／attempt 排程——優先權、防餓死、
// 重試排在新的高優先之後、按呼叫者取消、整個請求的期限、lane 上限、直播的上下文只屬於直播。
// 一律用假 llama-server（test-fixtures/fake-llama-server.js）；它把每次 /completion 依「收到的順序」記進 log，順序＝排程順序。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { createPlamoManager, PRIORITY, DEFAULT_LIMITS } = require('../live-plamo');
const { defaultConfig } = require('../config');

const FAKE = path.join(__dirname, '..', 'test-fixtures', 'fake-llama-server.js');
let root;
test.before(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'imt-lite-plamo-infer-')); });
test.after(() => { fs.rmSync(root, { recursive: true, force: true }); });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(cond, label, timeoutMs = 10000) {
  const end = Date.now() + timeoutMs;
  for (;;) {
    if (await cond()) return;
    if (Date.now() > end) throw new Error(`等待逾時：${label}`);
    await sleep(5);
  }
}
async function fastKill(child) {
  if (child.exitCode === null && child.signalCode === null) {
    const closed = new Promise((r) => child.once('close', r));
    try { child.kill(); } catch { /* ignore */ }
    await Promise.race([closed, sleep(3000)]);
  }
  return { clean: true };
}

async function setup(t, { env = {}, limits = {} } = {}) {
  const dir = fs.mkdtempSync(path.join(root, 'm-'));
  const logFile = path.join(dir, 'fake.log');
  const logs = [];
  const m = createPlamoManager({
    getConfig: () => defaultConfig(),
    log: { info: (s) => logs.push(String(s)), warn: (s) => logs.push(String(s)) },
    env: { FAKE_LLAMA_LOG: logFile, ...env },
    track: new Set(),
    killTree: fastKill,
    availability: () => ({ serverFound: true, modelFound: true }),
    serverCommand: (c, port) => ({ command: process.execPath, args: [FAKE, '--host', '127.0.0.1', '--port', String(port)], checkExists: [] }),
    limits: { healthIntervalMs: 10, requestTimeoutMs: 2000, ...limits },
  });
  t.after(() => m.close(3000));
  m.ensureStarted({ userInitiated: true });
  await until(() => m.getStatus().state === 'ready', 'ready');
  const rows = () => (fs.existsSync(logFile) ? fs.readFileSync(logFile, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
  const inputOf = (prompt) => { const k = '<|plamo:tag|>input<|plamo:msg|>'; const i = prompt.lastIndexOf(k); const rest = prompt.slice(i + k.length); return rest.slice(0, rest.indexOf('<|plamo:tag|>')); };
  return { m, logs, order: () => rows().filter((r) => r.kind === 'completion').map((r) => inputOf(r.prompt)), completions: () => rows().filter((r) => r.kind === 'completion') };
}
const codeOf = (p) => p.then(() => 'OK', (e) => e.code);
const infer = (lane, text, extra = {}) => lane.infer({ text, lang: 'zh-hant', ...extra });

test('修訂 3 優先權：網頁一批進行中來一句直播／反白 → 下一個就先處理它們（直播 > 反白 > 字幕 > 網頁）；同優先權依排入順序', async (t) => {
  const s = await setup(t, { env: { FAKE_LLAMA_SLOW_MS: '250' } });
  assert.deepEqual({ ...PRIORITY }, { live: 0, selection: 1, input: 1, subtitles: 2, webpage: 3 });
  const web = s.m.openLane({ caller: 'webpage' });
  const sub = s.m.openLane({ caller: 'subtitles' });
  const sel = s.m.openLane({ caller: 'selection' });
  const first = infer(web, 'QZSLOW網頁0'); // 先占住行程
  await until(() => s.order().length === 1, '網頁第一段在跑');
  const later = [infer(web, '網頁1'), infer(web, '網頁2'), infer(sub, '字幕1'), infer(sel, '反白1')];
  const live = s.m.translate({ text: '直播一句', targetLang: 'zh-TW', srcLang: 'ja' });
  await Promise.all([first, ...later, live]);
  assert.deepEqual(s.order(), ['QZSLOW網頁0', '直播一句', '反白1', '字幕1', '網頁1', '網頁2']);
  for (const l of [web, sub, sel]) l.close();
});

test('修訂 3 防餓死：高優先一直有人排、低優先在等 → 每處理 starveEvery（4）個高優先至少處理 1 個低優先', async (t) => {
  const s = await setup(t, { env: { FAKE_LLAMA_SLOW_MS: '150' } });
  assert.equal(DEFAULT_LIMITS.starveEvery, 4);
  const sel = s.m.openLane({ caller: 'selection' });
  const web = s.m.openLane({ caller: 'webpage' });
  const block = infer(sel, 'QZSLOW佔住');
  await until(() => s.order().length === 1, '佔住');
  const jobs = [infer(web, '網頁A'), infer(web, '網頁B')];
  for (let i = 0; i < 9; i++) jobs.push(infer(sel, `反白${i}`));
  await Promise.all([block, ...jobs]);
  const o = s.order().slice(1);
  assert.deepEqual(o, ['反白0', '反白1', '反白2', '反白3', '網頁A', '反白4', '反白5', '反白6', '反白7', '網頁B', '反白8']);
  sel.close();
  web.close();
});

test('修訂 3 同優先權依請求先來後到：兩批網頁同時進來、各自一段接一段送 → 先到的那批整批做完才輪到後到的（不輪流，避免每批都做一半一起逾時）', async (t) => {
  const s = await setup(t, { env: { FAKE_LLAMA_SLOW_MS: '150' } });
  const a = s.m.openLane({ caller: 'webpage' });
  const b = s.m.openLane({ caller: 'webpage' });
  const seq = async (lane, tag) => { for (let i = 1; i <= 3; i++) await infer(lane, i === 1 && tag === 'A' ? `QZSLOW${tag}${i}` : `${tag}${i}`); };
  const pa = seq(a, 'A');
  await until(() => s.order().length === 1, 'A1 在跑');
  const pb = seq(b, 'B');
  await Promise.all([pa, pb]);
  assert.deepEqual(s.order(), ['QZSLOWA1', 'A2', 'A3', 'B1', 'B2', 'B3']);
  a.close();
  b.close();
});

test('修訂 3 重試是新的一次排隊：低優先第一次失敗後的重試，排在期間進來的高優先句子後面', async (t) => {
  const s = await setup(t, { env: { FAKE_LLAMA_SLOW_MS: '200' } });
  const web = s.m.openLane({ caller: 'webpage' });
  const sel = s.m.openLane({ caller: 'selection' });
  const w = codeOf(infer(web, 'QZSLOWQZEMPTY網頁')); // 第一次（慢）空白 → 不帶上下文重試（還是空白）
  await until(() => s.order().length === 1, '網頁第一次');
  const blocker = infer(sel, '反白'); // 網頁第一次結束前就排進來
  assert.equal(await w, 'PLAMO_EMPTY');
  await blocker;
  assert.deepEqual(s.order(), ['QZSLOWQZEMPTY網頁', '反白', 'QZSLOWQZEMPTY網頁'], '高優先排在低優先的重試前面');
  web.close();
  sel.close();
});

test('修訂 3 按呼叫者取消：lane 的 signal 中止 → 它排隊中的 attempt 直接丟掉、在途的中止；別的 lane 照常；直播的 reset() 只取消直播', async (t) => {
  const s = await setup(t, { env: { FAKE_LLAMA_SLOW_MS: '400' } });
  const ctl = new AbortController();
  const web = s.m.openLane({ caller: 'webpage', signal: ctl.signal });
  const sel = s.m.openLane({ caller: 'selection' });
  const a = codeOf(infer(web, 'QZSLOW網頁在途'));
  await until(() => s.order().length === 1, '在途');
  const b = codeOf(infer(web, '網頁排隊'));
  const c = infer(sel, '反白照常');
  const t0 = Date.now();
  ctl.abort('CANCELLED');
  assert.equal(await a, 'CANCELLED');
  assert.ok(Date.now() - t0 < 300, '在途的立刻中止、不重試');
  assert.equal(await b, 'CANCELLED');
  assert.equal((await c).dst, '譯:反白照常');
  assert.deepEqual(s.order(), ['QZSLOW網頁在途', '反白照常'], '排隊中的網頁段沒有送出');
  // 直播 reset()：只取消直播的在途句子，其他功能排隊中的照跑
  const live = codeOf(s.m.translate({ text: 'QZSLOW直播', targetLang: 'zh-TW', srcLang: 'ja' }));
  await until(() => s.order().length === 3, '直播在途');
  const other = infer(sel, '反白不受影響');
  s.m.reset();
  assert.equal(await live, 'CANCELLED');
  assert.equal((await other).dst, '譯:反白不受影響');
  web.close();
  sel.close();
});

test('修訂 3 整個請求的期限：deadline 涵蓋排隊＋推論＋重試；到了 → TIMEOUT（不是單次逾時的 PLAMO_TIMEOUT）；signal 以 TIMEOUT 中止時排隊中的也是 TIMEOUT', async (t) => {
  const s = await setup(t, { env: { FAKE_LLAMA_SLOW_MS: '5000' }, limits: { requestTimeoutMs: 5000 } });
  const lane = s.m.openLane({ caller: 'webpage', deadline: Date.now() + 300 });
  const t0 = Date.now();
  assert.equal(await codeOf(infer(lane, 'QZSLOW慢', { attemptTimeoutMs: 5000 })), 'TIMEOUT');
  assert.ok(Date.now() - t0 < 1500, String(Date.now() - t0));
  lane.close();
  // 排隊中被整個請求的期限中止
  const ctl = new AbortController();
  const busy = s.m.openLane({ caller: 'selection' });
  const hold = infer(busy, 'QZSLOW佔住', { attemptTimeoutMs: 600 });
  await until(() => s.order().length === 2, '佔住');
  const queued = s.m.openLane({ caller: 'webpage', signal: ctl.signal });
  const q = codeOf(infer(queued, '排隊中'));
  ctl.abort('TIMEOUT');
  assert.equal(await q, 'TIMEOUT');
  await hold.catch(() => {});
  busy.close();
  queued.close();
});

test('修訂 3 佇列上限：直播以外同時開的 lane 最多 maxLanes 個，超過丟 QUEUE_FULL；close 後又能開；直播不受限', async (t) => {
  const s = await setup(t, { limits: { maxLanes: 2 } });
  const a = s.m.openLane({ caller: 'webpage' });
  const b = s.m.openLane({ caller: 'subtitles' });
  assert.throws(() => s.m.openLane({ caller: 'selection' }), (e) => e.code === 'QUEUE_FULL');
  const live = s.m.openLane({ caller: 'live' });
  live.close();
  a.close();
  const c = s.m.openLane({ caller: 'selection' });
  assert.equal((await infer(c, 'ok')).dst, '譯:ok');
  b.close();
  c.close();
  // 已中止的 signal：開不起來
  const ctl = new AbortController();
  ctl.abort('CANCELLED');
  assert.throws(() => s.m.openLane({ caller: 'webpage', signal: ctl.signal }), (e) => e.code === 'CANCELLED');
});

test('修訂 4 上下文由呼叫端帶：lane.infer 只用傳進來的 history（網頁、字幕不會帶到直播的上下文，直播也不會帶到它們的）；n_predict 依呼叫端', async (t) => {
  const s = await setup(t);
  await s.m.translate({ text: '直播前句', targetLang: 'zh-TW', srcLang: 'ja' });
  const lane = s.m.openLane({ caller: 'subtitles' });
  await infer(lane, '字幕一', { history: [{ src: '字幕零', dst: '譯零' }], nPredict: 700 });
  await infer(lane, '網頁風無上下文', { nPredict: 300 });
  await s.m.translate({ text: '直播後句', targetLang: 'zh-TW', srcLang: 'ja' });
  const c = s.completions();
  assert.ok(c[1].prompt.includes('字幕零') && !c[1].prompt.includes('直播前句'), '字幕只帶自己的 history');
  assert.equal(c[1].n_predict, 700);
  assert.ok(!c[2].prompt.includes('字幕') && !c[2].prompt.includes('直播'), '沒傳 history 就不帶');
  assert.equal(c[2].n_predict, 300);
  assert.ok(c[3].prompt.includes('直播前句') && !c[3].prompt.includes('字幕一'), '直播的上下文只有直播的句子');
  assert.equal(c[3].n_predict, 256, '直播維持 256');
  lane.close();
});

test('close：排隊中的 attempt 以 SHUTTING_DOWN 結束；之後 openLane 丟 SHUTTING_DOWN', async (t) => {
  const s = await setup(t, { env: { FAKE_LLAMA_SLOW_MS: '3000' } });
  const lane = s.m.openLane({ caller: 'webpage' });
  const a = codeOf(infer(lane, 'QZSLOW在途', { attemptTimeoutMs: 5000 }));
  await until(() => s.order().length === 1, '在途');
  const b = codeOf(infer(lane, '排隊中'));
  await s.m.close(3000);
  assert.equal(await a, 'SHUTTING_DOWN');
  assert.equal(await b, 'SHUTTING_DOWN');
  assert.throws(() => s.m.openLane({ caller: 'webpage' }), (e) => e.code === 'SHUTTING_DOWN');
});
