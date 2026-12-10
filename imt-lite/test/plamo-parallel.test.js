'use strict';
// PLaMo 同時翻幾段（plamo.parallel＝llama-server 的格數；plans/imt-lite-speed.md G）：
// 啟動參數、排程容量跟著行程的格數、直播會話開著時留一格、取消與崩潰、啟動後的 /props 檢查、載入失敗退回 1 格、
// 常駐中改設定就重新載入、設定驗證與 HTTP、設定頁下拉與三語。
// llama-server 一律用假替身（test-fixtures/fake-llama-server.js）：它照 -np 限制同時在算的筆數，
// 每筆回應時記 { kind:'done', text, startedAt, endedAt, active }（active＝開始算時連自己同時在算幾筆）。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const crypto = require('node:crypto');

const config = require('../config');
const { defaultConfig, deepMerge, validateSettings, sanitizePatch, toPublicSettings, loadOrCreateConfig } = config;
const plamoMod = require('../live-plamo');
const { createPlamoManager, defaultServerCommand, plamoParallelOf } = plamoMod;
const { createPlamoHost } = require('../plamo-host');
const { createServer } = require('../server');

const FAKE = path.join(__dirname, '..', 'test-fixtures', 'fake-llama-server.js');
const FAKE_CLAUDE = path.join(__dirname, '..', 'test-fixtures', 'fake-claude.js');

let root;
test.before(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'imt-lite-plamo-parallel-')); });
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
const codeOf = (p) => p.then(() => 'OK', (e) => e.code);
const infer = (lane, text, extra = {}) => lane.infer({ text, lang: 'zh-hant', ...extra });
const withParallel = (n, patch = {}) => deepMerge(deepMerge(defaultConfig(), patch), { plamo: { parallel: n } });
const argAfter = (argv, name) => argv[argv.indexOf(name) + 1];
const readRows = (file) => (fs.existsSync(file) ? fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
// 假替身的命令列：np 沒給＝舊的寫法（不帶 -np、不回 np）。--fake-width 8：替身自己最多讓 8 筆同時算（比任何設定的格數都多），
// 所以測試量到的「同時在算幾筆」是排程層決定的，不是替身擋下來的（/props 仍回報 -np 的格數）
const fakeCommand = (port, np) => ({
  command: process.execPath,
  args: [FAKE, ...(np ? ['-np', String(np), '-c', String(4096 * np)] : []), '--fake-width', '8', '--host', '127.0.0.1', '--port', String(port)],
  checkExists: [],
  ...(np ? { np } : {}),
});

// 管理器＋假 llama-server（np 格）。回傳的 done()＝每筆推論的 { text, startedAt, endedAt, active }
async function setup(t, { np, env = {}, limits = {} } = {}) {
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
    serverCommand: (c, port) => fakeCommand(port, np),
    limits: { healthIntervalMs: 10, requestTimeoutMs: 4000, ...limits },
  });
  t.after(() => m.close(3000));
  m.ensureStarted({ userInitiated: true });
  await until(() => m.getStatus().state === 'ready', 'ready');
  const rows = () => readRows(logFile);
  return {
    m, logs,
    done: () => rows().filter((r) => r.kind === 'done'),
    received: () => rows().filter((r) => r.kind === 'completion').length,
    prompts: () => rows().filter((r) => r.kind === 'completion').map((r) => r.prompt),
    peak: () => Math.max(0, ...rows().filter((r) => r.kind === 'done').map((r) => r.active)),
    row: (text) => rows().find((r) => r.kind === 'done' && r.text === text),
  };
}
const overlap = (a, b) => a.startedAt < b.endedAt && b.startedAt < a.endedAt;

// ---------------------------------------------------------------------------
// 啟動參數
// ---------------------------------------------------------------------------

test('啟動參數：-np＝plamo.parallel、-c＝4096×格數（每格仍是 4096）；沒有這一欄或不合法 → 1 格；opts.np 強制格數；回傳帶 np', () => {
  assert.equal(config.DEFAULT_PLAMO_PARALLEL, 3);
  assert.deepEqual([config.PLAMO_PARALLEL_MIN, config.PLAMO_PARALLEL_MAX, plamoMod.PLAMO_MAX_PARALLEL, plamoMod.SLOT_CTX], [1, 4, 4, 4096]);
  const cmdFor = (cfg, opts) => defaultServerCommand(cfg, 5555, opts);
  for (const [n, ctx] of [[1, '4096'], [2, '8192'], [3, '12288'], [4, '16384']]) {
    const c = cmdFor(withParallel(n));
    assert.deepEqual([argAfter(c.args, '-np'), argAfter(c.args, '-c'), c.np], [String(n), ctx, n], `parallel=${n}`);
  }
  assert.equal(cmdFor(defaultConfig()).np, 3, '預設 3 格');
  for (const bad of [0, 5, 1.5, '3', null, undefined, -1]) {
    assert.equal(plamoParallelOf({ plamo: { size: '2b', parallel: bad } }), 1, JSON.stringify(bad));
  }
  assert.equal(plamoParallelOf({ live: {} }), 1, '沒有 plamo 區塊（舊呼叫端）');
  const forced = cmdFor(withParallel(4), { np: 1 });
  assert.deepEqual([argAfter(forced.args, '-np'), argAfter(forced.args, '-c'), forced.np], ['1', '4096', 1], '載入失敗後的重試強制 1 格');
  assert.equal(cmdFor(withParallel(2), { np: 9 }).np, 2, 'opts.np 不合法就照設定');
  const c = cmdFor(withParallel(3));
  assert.deepEqual(c.args.slice(c.args.indexOf('--host')), ['--host', '127.0.0.1', '--port', '5555', '--no-webui']);
});

// ---------------------------------------------------------------------------
// 排程容量
// ---------------------------------------------------------------------------

test('1 格（命令沒帶 np）：同時只送一筆，和以前相同；queueStats 的容量是 1', async (t) => {
  const s = await setup(t, { env: { FAKE_LLAMA_SLOW_MS: '150' } });
  assert.deepEqual([s.m.queueStats().capacity, s.m.slots(), s.m.queueStats().busy], [1, 1, false]);
  const lanes = [0, 1, 2].map(() => s.m.openLane({ caller: 'webpage' }));
  const jobs = lanes.map((l, i) => infer(l, `QZSLOW段${i}`));
  await until(() => s.received() === 1, '第一筆在跑');
  assert.deepEqual([s.m.queueStats().inflight, s.m.queueStats().waiting, s.m.queueStats().busy], [1, 2, true]);
  await Promise.all(jobs);
  assert.equal(s.peak(), 1);
  const d = s.done();
  assert.ok(!overlap(d[0], d[1]) && !overlap(d[1], d[2]), '一筆做完才送下一筆');
  lanes.forEach((l) => l.close());
});

test('2 格：兩批同時送 → 兩筆推論的時間重疊；第三批等有空格才送；3 格同時最多 3 筆', async (t) => {
  const s = await setup(t, { np: 2, env: { FAKE_LLAMA_SLOW_MS: '250' } });
  assert.deepEqual([s.m.queueStats().capacity, s.m.slots()], [2, 2]);
  const lanes = [0, 1, 2].map(() => s.m.openLane({ caller: 'webpage' }));
  const jobs = lanes.map((l, i) => infer(l, `QZSLOW批${i}`));
  await until(() => s.received() === 2, '兩筆都送出');
  assert.deepEqual([s.m.queueStats().inflight, s.m.queueStats().waiting], [2, 1]);
  const out = await Promise.all(jobs);
  assert.deepEqual(out.map((r) => r.dst), ['譯:QZSLOW批0', '譯:QZSLOW批1', '譯:QZSLOW批2']);
  assert.equal(s.peak(), 2, '同時在算不超過 2');
  assert.ok(overlap(s.row('QZSLOW批0'), s.row('QZSLOW批1')), '前兩批的推論時間重疊');
  assert.ok(s.row('QZSLOW批2').startedAt >= Math.min(s.row('QZSLOW批0').endedAt, s.row('QZSLOW批1').endedAt), '第三批等到有空格');
  lanes.forEach((l) => l.close());

  const s3 = await setup(t, { np: 3, env: { FAKE_LLAMA_SLOW_MS: '250' } });
  const l3 = [0, 1, 2, 3, 4].map(() => s3.m.openLane({ caller: 'webpage' }));
  const j3 = l3.map((l, i) => infer(l, `QZSLOW三${i}`));
  await until(() => s3.received() === 3, '三筆都送出');
  assert.equal(s3.m.queueStats().inflight, 3);
  await Promise.all(j3);
  assert.equal(s3.peak(), 3);
  l3.forEach((l) => l.close());
});

test('同一批一段接一段送（網頁、字幕的送法）：2 格時兩批各佔一格並行，批內順序不變', async (t) => {
  const s = await setup(t, { np: 2, env: { FAKE_LLAMA_SLOW_MS: '120' } });
  const a = s.m.openLane({ caller: 'webpage' });
  const b = s.m.openLane({ caller: 'webpage' });
  const seq = async (lane, tag) => { for (let i = 1; i <= 3; i++) await infer(lane, `QZSLOW${tag}${i}`); };
  await Promise.all([seq(a, 'A'), seq(b, 'B')]);
  const d = s.done();
  const order = (tag) => d.filter((r) => r.text.includes(tag)).sort((x, y) => x.startedAt - y.startedAt).map((r) => r.text);
  assert.deepEqual(order('A'), ['QZSLOWA1', 'QZSLOWA2', 'QZSLOWA3']);
  assert.deepEqual(order('B'), ['QZSLOWB1', 'QZSLOWB2', 'QZSLOWB3']);
  assert.ok(overlap(s.row('QZSLOWA1'), s.row('QZSLOWB1')), '兩批並行');
  assert.equal(s.peak(), 2);
  a.close();
  b.close();
});

test('多格時優先權照舊：兩格都忙時進來的直播 > 反白 > 字幕 > 網頁，依序補上空格', async (t) => {
  const s = await setup(t, { np: 2, env: { FAKE_LLAMA_SLOW_MS: '200' } });
  const w1 = s.m.openLane({ caller: 'webpage' });
  const w2 = s.m.openLane({ caller: 'webpage' });
  const sub = s.m.openLane({ caller: 'subtitles' });
  const sel = s.m.openLane({ caller: 'selection' });
  // 兩格錯開 80 毫秒佔住 → 之後一次空出一格，補上的順序看得出四種的先後
  const first = [infer(w1, 'QZSLOW佔一')];
  await until(() => s.received() === 1, '第一格忙');
  await sleep(80);
  first.push(infer(w2, 'QZSLOW佔二'));
  await until(() => s.received() === 2, '兩格都忙');
  const later = [infer(w1, 'QZSLOW網頁'), infer(sub, 'QZSLOW字幕'), infer(sel, 'QZSLOW反白')];
  const live = s.m.translate({ text: 'QZSLOW直播', targetLang: 'zh-TW', srcLang: 'ja' });
  await Promise.all([...first, ...later, live]);
  const started = s.done().sort((x, y) => x.startedAt - y.startedAt).map((r) => r.text).slice(2);
  assert.deepEqual(started, ['QZSLOW直播', 'QZSLOW反白', 'QZSLOW字幕', 'QZSLOW網頁'], '空出的格子依優先權補上');
  assert.equal(s.peak(), 2);
  for (const l of [w1, w2, sub, sel]) l.close();
});

// ---------------------------------------------------------------------------
// 直播會話開著：留一格給直播
// ---------------------------------------------------------------------------

test('直播會話開著（2 格）：直播以外同時只用 1 格；直播句不用等網頁那一段；會話結束後等著的馬上補上、用滿 2 格', async (t) => {
  const s = await setup(t, { np: 2, env: { FAKE_LLAMA_SLOW_MS: '400' } });
  s.m.setLiveActive(true);
  const lanes = [0, 1, 2].map(() => s.m.openLane({ caller: 'webpage' }));
  const jobs = [infer(lanes[0], 'QZSLOW甲'), infer(lanes[1], 'QZSLOW乙')];
  await until(() => s.received() === 1, '只送出一批');
  await sleep(60);
  assert.deepEqual([s.received(), s.m.queueStats().inflight, s.m.queueStats().waiting], [1, 1, 1], '第二批等著：那一格留給直播');
  const live = await s.m.translate({ text: '直播一句', targetLang: 'zh-TW', srcLang: 'ja' });
  assert.equal(live.dst, '譯:直播一句');
  assert.equal(s.row('QZSLOW甲'), undefined, '直播句回來時網頁那一段還在算（沒有等它）');
  assert.equal(s.row('直播一句').active, 2, '直播句和網頁那一段同時在算');
  // 會話結束：不用等甲做完，乙馬上補上
  s.m.setLiveActive(false);
  await until(() => s.received() === 3, '乙補上');
  assert.equal(s.row('QZSLOW甲'), undefined, '甲還沒做完乙就送出了');
  await Promise.all(jobs);
  assert.ok(overlap(s.row('QZSLOW甲'), s.row('QZSLOW乙')));
  // 沒有直播會話：用滿 2 格
  const more = [infer(lanes[0], 'QZSLOW丙'), infer(lanes[1], 'QZSLOW丁')];
  await Promise.all(more);
  assert.ok(overlap(s.row('QZSLOW丙'), s.row('QZSLOW丁')), '會話結束後兩格都給其他功能');
  assert.equal(s.peak(), 2);
  lanes.forEach((l) => l.close());
});

test('直播會話開著（3 格）：直播以外最多 2 格；1 格時不留（照舊排隊）；等名額的網頁不擋直播', async (t) => {
  const s = await setup(t, { np: 3, env: { FAKE_LLAMA_SLOW_MS: '300' } });
  s.m.setLiveActive(true);
  const lanes = [0, 1, 2, 3].map(() => s.m.openLane({ caller: 'webpage' }));
  const jobs = lanes.map((l, i) => infer(l, `QZSLOW網${i}`));
  await until(() => s.received() === 2, '送出兩批');
  await sleep(60);
  assert.deepEqual([s.received(), s.m.queueStats().waiting], [2, 2]);
  // 等待列裡有兩筆網頁在等名額，直播句照樣馬上送
  const live = await s.m.translate({ text: '直播', targetLang: 'zh-TW', srcLang: 'ja' });
  assert.equal(live.dst, '譯:直播');
  assert.equal(s.row('直播').active, 3);
  await Promise.all(jobs);
  const web = s.done().filter((r) => r.text.startsWith('QZSLOW網'));
  for (const r of web) assert.ok(r.active <= 2 || s.row('直播').endedAt > r.startedAt, `網頁同時不超過 2（${r.text} active=${r.active}）`);
  assert.equal(Math.max(...web.map((r) => web.filter((o) => overlap(o, r)).length)), 2, '任一時刻最多 2 筆網頁在算');
  lanes.forEach((l) => l.close());

  const one = await setup(t, { env: { FAKE_LLAMA_SLOW_MS: '150' } });
  one.m.setLiveActive(true);
  const l1 = one.m.openLane({ caller: 'webpage' });
  assert.equal((await infer(l1, 'QZSLOW單格')).dst, '譯:QZSLOW單格', '1 格時不留格（否則其他功能永遠不能跑）');
  l1.close();
});

test('直播句的先後順序不亂：直播自己仍一次一句（多格也不並行），上下文照順序', async (t) => {
  const s = await setup(t, { np: 3, env: { FAKE_LLAMA_SLOW_MS: '80' } });
  s.m.setLiveActive(true);
  const web = s.m.openLane({ caller: 'webpage' });
  const bg = infer(web, 'QZSLOW網頁');
  const texts = ['QZSLOW一', 'QZSLOW二', 'QZSLOW三', 'QZSLOW四'];
  const out = await Promise.all(texts.map((text) => s.m.translate({ text, targetLang: 'zh-TW', srcLang: 'ja' })));
  await bg;
  assert.deepEqual(out.map((r) => r.dst), texts.map((x) => `譯:${x}`));
  const live = s.done().filter((r) => texts.includes(r.text)).sort((a, b) => a.startedAt - b.startedAt);
  assert.deepEqual(live.map((r) => r.text), texts, '照送進來的順序');
  for (let i = 1; i < live.length; i++) assert.ok(live[i].startedAt >= live[i - 1].endedAt, '前一句做完才送下一句');
  // 上下文：每句的提示帶著前面幾句（原文與譯文），順序和送進來的相同
  const prompts = s.prompts().filter((p) => texts.some((x) => p.endsWith(`${x}<|plamo:tag|>output<|plamo:key|>lang<|plamo:val|>zh-hant<|plamo:msg|>`)));
  assert.equal(prompts.length, 4);
  assert.ok(!prompts[0].includes('譯:'), '第一句沒有上下文');
  assert.ok(prompts[1].includes('QZSLOW一') && prompts[1].includes('譯:QZSLOW一'), '第二句帶第一句');
  const p4 = prompts[3];
  assert.ok(p4.indexOf('譯:QZSLOW一') < p4.indexOf('譯:QZSLOW二') && p4.indexOf('譯:QZSLOW二') < p4.indexOf('譯:QZSLOW三'), '第四句的上下文照順序');
  web.close();
});

// ---------------------------------------------------------------------------
// 取消、崩潰
// ---------------------------------------------------------------------------

test('取消一個請求只中止它自己在途的推論：另一格的照常做完；停掉行程（stop）兩筆都中止', async (t) => {
  const s = await setup(t, { np: 2, env: { FAKE_LLAMA_SLOW_MS: '400' } });
  const ctl = new AbortController();
  const a = s.m.openLane({ caller: 'webpage', signal: ctl.signal });
  const b = s.m.openLane({ caller: 'webpage' });
  const ra = codeOf(infer(a, 'QZSLOW被取消'));
  const rb = infer(b, 'QZSLOW照常');
  await until(() => s.received() === 2, '兩筆都在算');
  ctl.abort();
  assert.equal(await ra, 'CANCELLED');
  assert.equal(s.m.queueStats().inflight, 1, '只少一筆');
  assert.equal((await rb).dst, '譯:QZSLOW照常');
  a.close();
  b.close();
  const c = s.m.openLane({ caller: 'webpage' });
  const d = s.m.openLane({ caller: 'webpage' });
  const both = [codeOf(infer(c, 'QZSLOW停一')), codeOf(infer(d, 'QZSLOW停二'))];
  await until(() => s.m.queueStats().inflight === 2, '兩筆在途');
  s.m.stop('release');
  assert.deepEqual(await Promise.all(both), ['CANCELLED', 'CANCELLED']);
  assert.equal(s.m.queueStats().inflight, 0);
  c.close();
  d.close();
});

test('行程掛掉：兩筆在途的都得到 PLAMO_CRASHED（不是一筆錯、一筆卡住）', async (t) => {
  const s = await setup(t, { np: 2, env: { FAKE_LLAMA_SLOW_MS: '3000' } });
  const a = s.m.openLane({ caller: 'webpage' });
  const b = s.m.openLane({ caller: 'selection' });
  const ra = codeOf(infer(a, 'QZSLOW在算'));
  await until(() => s.received() === 1, '第一筆在算');
  const rb = codeOf(infer(b, 'QZCRASH'));
  assert.deepEqual(await Promise.all([ra, rb]), ['PLAMO_CRASHED', 'PLAMO_CRASHED']);
  assert.deepEqual([s.m.getStatus().state, s.m.getStatus().errorCode, s.m.queueStats().inflight], ['error', 'PLAMO_CRASHED', 0]);
  a.close();
  b.close();
});

// ---------------------------------------------------------------------------
// 啟動後檢查（/props）與載入失敗退回 1 格
// ---------------------------------------------------------------------------

test('啟動後檢查：/props 的格數不對、每格 context 太小、或沒有這個端點 → 記警告、容量當 1（一次送一筆）；合格才用多格', async (t) => {
  const cases = [
    [{ FAKE_LLAMA_PROPS_SLOTS: '1' }, /event=plamo-props-mismatch np=3 slots=1 ctx=4096 capacity=1/],
    [{ FAKE_LLAMA_PROPS_CTX: '2048' }, /event=plamo-props-mismatch np=3 slots=3 ctx=2048 capacity=1/],
    [{ FAKE_LLAMA_PROPS: '404' }, /event=plamo-props-mismatch np=3 status=404 capacity=1/],
  ];
  for (const [env, re] of cases) {
    const s = await setup(t, { np: 3, env: { FAKE_LLAMA_SLOW_MS: '120', ...env } });
    assert.ok(s.logs.some((l) => re.test(l)), `${JSON.stringify(env)}：${s.logs.filter((l) => l.includes('props')).join(' | ')}`);
    assert.deepEqual([s.m.queueStats().capacity, s.m.slots(), s.m.parallel()], [1, 1, 3], JSON.stringify(env));
    const lanes = [0, 1].map(() => s.m.openLane({ caller: 'webpage' }));
    await Promise.all(lanes.map((l, i) => infer(l, `QZSLOW檢${i}`)));
    assert.equal(s.peak(), 1, `${JSON.stringify(env)}：一次只送一筆`);
    lanes.forEach((l) => l.close());
  }
  const ok = await setup(t, { np: 3 });
  assert.ok(!ok.logs.some((l) => l.includes('plamo-props-mismatch')));
  assert.ok(ok.logs.some((l) => /event=plamo-ready loadMs=\d+ np=3 capacity=3/.test(l)));
  assert.equal(ok.m.slots(), 3);
});

test('載入失敗後的重試退回 1 格（顯示卡記憶體不夠時至少還能用）：第二次的命令拿到 { np: 1 }；設定本來就是 1 格時不特別給', async (t) => {
  for (const [parallel, expectOpts] of [[3, { np: 1 }], [1, {}]]) {
    const calls = [];
    const logs = [];
    const m = createPlamoManager({
      getConfig: () => withParallel(parallel),
      log: { info: (s) => logs.push(String(s)), warn: (s) => logs.push(String(s)) },
      track: new Set(), killTree: fastKill,
      availability: () => ({ serverFound: true, modelFound: true }),
      serverCommand: (c, port, opts) => {
        calls.push(opts);
        if (calls.length === 1) return { command: process.execPath, args: ['-e', 'process.exit(1)'], checkExists: [], np: plamoParallelOf(c) };
        const n = opts && opts.np ? opts.np : plamoParallelOf(c);
        return fakeCommand(port, n);
      },
      limits: { healthIntervalMs: 10 },
    });
    t.after(() => m.close(3000));
    m.ensureStarted({ userInitiated: true });
    await until(() => m.getStatus().state === 'ready', `ready（parallel=${parallel}）`);
    assert.deepEqual(calls, [{}, expectOpts], `parallel=${parallel}`);
    assert.deepEqual([m.slots(), m.parallel(), m.getStatus().restarts], [1, parallel, 1], '實際 1 格；設定要的格數照記（不會被當成設定改了）');
    const host = createPlamoHost({ plamo: m, getConfig: () => withParallel(parallel, { live: { engine: 'plamo' } }), log: { info() {}, warn() {} } });
    const hs = host.status();
    assert.deepEqual([hs.state, hs.slots, hs.slotsReduced], ['loaded', 1, parallel > 1 ? true : undefined], '狀態：實際 1 段；比要的少才帶 slotsReduced');
  }
});

test('多格載入逾時（llama-server 卡住沒結束）也退回 1 格再試一次；本來就 1 格的照舊直接失敗', async (t) => {
  for (const [parallel, expectCalls, expectState] of [[3, [{}, { np: 1 }], 'ready'], [1, [{}], 'error']]) {
    const calls = [];
    const m = createPlamoManager({
      getConfig: () => withParallel(parallel),
      log: { info() {}, warn() {} }, track: new Set(), killTree: fastKill,
      availability: () => ({ serverFound: true, modelFound: true }),
      serverCommand: (c, port, opts) => {
        calls.push(opts);
        if (calls.length === 1) return { command: process.execPath, args: ['-e', 'setTimeout(() => {}, 60000)'], checkExists: [], np: plamoParallelOf(c) };
        return fakeCommand(port, opts && opts.np ? opts.np : plamoParallelOf(c));
      },
      // 第一次（卡住的）照設計逾時；退回 1 格那次是真的假 llama-server，整套平行跑、機器忙時啟動可能超過 1 秒 → 時限給寬
      limits: { healthIntervalMs: 10, loadTimeoutMs: 3000 },
    });
    t.after(() => m.close(3000));
    m.ensureStarted({ userInitiated: true });
    await until(() => m.getStatus().state === expectState, `${expectState}（parallel=${parallel}）`, 20000);
    assert.deepEqual(calls, expectCalls, `parallel=${parallel}`);
    if (expectState === 'ready') assert.deepEqual([m.slots(), m.parallel(), m.stats().alive], [1, 3, 1]);
    else assert.equal(m.getStatus().errorCode, 'PLAMO_LOAD_FAILED');
  }
});

test('啟動後檢查：/props 第一次讀不到會再試一次（一次暫時的失敗不會整個行程都只用 1 格）；兩次都讀不到才當 1', async (t) => {
  const once = await setup(t, { np: 3, env: { FAKE_LLAMA_PROPS_FAIL_FIRST: '1' } });
  assert.deepEqual([once.m.slots(), once.logs.some((l) => l.includes('plamo-props-mismatch'))], [3, false]);
  const twice = await setup(t, { np: 3, env: { FAKE_LLAMA_PROPS_FAIL_FIRST: '2' } });
  assert.equal(twice.m.slots(), 1);
  assert.ok(twice.logs.some((l) => /event=plamo-props-mismatch np=3 status=500 capacity=1/.test(l)));
});

// ---------------------------------------------------------------------------
// 常駐規則（plamo-host.js）：改設定就重新載入、直播會話通知排程層
// ---------------------------------------------------------------------------

test('退回 1 格之後：存設定不會一直重載；按「重新載入」（host.reload）會先停再照設定的格數載入，回到多格', async (t) => {
  const dir = fs.mkdtempSync(path.join(root, 'fb-'));
  const logFile = path.join(dir, 'fake.log');
  const cfg = withParallel(3, { live: { engine: 'plamo' } });
  const calls = [];
  const m = createPlamoManager({
    getConfig: () => cfg, log: { info() {}, warn() {} }, env: { FAKE_LLAMA_LOG: logFile }, killTree: fastKill,
    availability: () => ({ serverPath: 'S', modelPath: 'M', serverFound: true, modelFound: true }),
    serverCommand: (c, port, opts = {}) => {
      calls.push(opts);
      if (calls.length === 1) return { command: process.execPath, args: ['-e', 'process.exit(1)'], checkExists: [], np: 3 };
      return fakeCommand(port, opts.np || plamoParallelOf(c));
    },
    limits: { healthIntervalMs: 10 },
  });
  const host = createPlamoHost({ plamo: m, getConfig: () => cfg, log: { info() {}, warn() {} }, limits: { releaseMs: 60000 } });
  t.after(async () => { await host.close(); });
  host.sync('startup');
  await until(() => m.getStatus().state === 'ready', '退回 1 格後就緒');
  assert.deepEqual([host.status().slots, host.status().slotsReduced, calls.length], [1, true, 2]);
  host.sync('settings');
  await sleep(80);
  assert.equal(calls.length, 2, '設定沒改：不重載');
  assert.deepEqual(host.reload(), { ok: true });
  await until(() => m.getStatus().state === 'ready' && m.slots() === 3, '重新載入後回到 3 格');
  assert.deepEqual(calls, [{}, { np: 1 }, {}]);
  assert.deepEqual([host.status().slots, 'slotsReduced' in host.status(), m.stats().alive], [3, false, 1]);
  // 已經是要的格數：再按重新載入不會重啟
  assert.deepEqual(host.reload(), { ok: true });
  await sleep(80);
  assert.equal(calls.length, 3);
});

test('直播會話換新（同一拍先 release 再 hold）：留給直播的那一格不會被等著的網頁搶走', async (t) => {
  const s = rig(t, { parallel: 2, env: { FAKE_LLAMA_SLOW_MS: '400' } });
  s.host.sync('startup');
  await s.ready();
  s.host.hold('live');
  const lanes = [0, 1].map(() => s.m.openLane({ caller: 'webpage' }));
  const jobs = lanes.map((l, i) => infer(l, `QZSLOW換${i}`));
  await until(() => s.received() === 1, '只送一批');
  // live.js 換會話：作廢舊會話（release）後馬上開新會話（hold），中間沒有讓出執行權
  s.m.reset();
  s.host.release('live');
  s.host.hold('live');
  await sleep(100);
  assert.deepEqual([s.received(), s.m.queueStats().inflight, s.m.queueStats().waiting], [1, 1, 1], '第二批還在等：那一格仍留給直播');
  const t0 = Date.now();
  const live = await s.m.translate({ text: '直播', targetLang: 'zh-TW', srcLang: 'ja' });
  assert.equal(live.dst, '譯:直播');
  assert.ok(Date.now() - t0 < 300, `直播句不用等網頁那一段（${Date.now() - t0}ms）`);
  s.host.release('live');
  await Promise.all(jobs);
  lanes.forEach((l) => l.close());
});

function rig(t, { parallel = 2, env = {} } = {}) {
  const dir = fs.mkdtempSync(path.join(root, 'rig-'));
  const logFile = path.join(dir, 'fake.log');
  const cfg = { current: withParallel(parallel, { live: { engine: 'plamo' } }) };
  const logs = [];
  const log = { info: (s) => logs.push(String(s)), warn: (s) => logs.push(String(s)) };
  const m = createPlamoManager({
    getConfig: () => cfg.current, log, env: { FAKE_LLAMA_LOG: logFile, ...env }, killTree: fastKill,
    availability: () => ({ serverPath: 'S', modelPath: 'M', serverFound: true, modelFound: true, sizes: { '2b': true, '8b': true } }),
    serverCommand: (c, port, opts = {}) => fakeCommand(port, opts.np || plamoParallelOf(c)),
    limits: { healthIntervalMs: 10, requestTimeoutMs: 4000, loadTimeoutMs: 5000 },
  });
  const host = createPlamoHost({ plamo: m, getConfig: () => cfg.current, log, limits: { releaseMs: 60000 } });
  t.after(async () => { await host.close(); });
  const rows = () => readRows(logFile);
  return {
    m, host, cfg, logs,
    launches: () => rows().filter((r) => r.kind === 'launch'),
    received: () => rows().filter((r) => r.kind === 'completion').length,
    row: (text) => rows().find((r) => r.kind === 'done' && r.text === text),
    set: (patch) => { cfg.current = deepMerge(cfg.current, patch); host.sync('settings'); },
    ready: () => until(() => m.getStatus().state === 'ready', 'ready'),
  };
}

test('常駐中改「同時翻幾段」：先停舊行程再以新格數載入（在途的推論回可重試的 PLAMO_SWITCHING）；沒改就不重載；狀態帶實際格數', async (t) => {
  const s = rig(t, { parallel: 2, env: { FAKE_LLAMA_SLOW_MS: '3000' } });
  s.host.sync('startup');
  await s.ready();
  assert.deepEqual([s.m.slots(), s.m.parallel(), s.host.status().state, s.host.status().slots, 'slotsReduced' in s.host.status()], [2, 2, 'loaded', 2, false]);
  s.set({ live: { displayLines: 2 } });
  await sleep(80);
  assert.equal(s.launches().length, 1, '格數沒變：不重載');
  const lane = s.m.openLane({ caller: 'webpage' });
  const pending = codeOf(infer(lane, 'QZSLOW在算'));
  await until(() => s.received() === 1, '推論中');
  s.set({ plamo: { parallel: 4 } });
  assert.equal(s.host.status().state, 'loading');
  assert.ok(!('slots' in s.host.status()), '載入中不回格數');
  assert.equal(await pending, 'PLAMO_SWITCHING');
  lane.close();
  await until(() => s.launches().length === 2 && s.m.getStatus().state === 'ready', '以 4 格重新載入');
  assert.deepEqual(s.launches().map((l) => argAfter(l.argv, '-np')), ['2', '4']);
  assert.deepEqual(s.launches().map((l) => argAfter(l.argv, '-c')), ['8192', '16384']);
  assert.deepEqual([s.m.slots(), s.m.parallel(), s.host.status().slots, s.m.stats().alive], [4, 4, 4, 1]);
  assert.ok(s.logs.some((l) => l.includes('event=plamo-parallel-switch reason=settings from=2 to=4')));
  s.host.sync('settings');
  await sleep(80);
  assert.equal(s.launches().length, 2, '再存一次同樣的設定：不重載');
});

test('沒在常駐就只存設定：沒有功能選 PLaMo 時改格數不啟動，之後選了才以新格數載入', async (t) => {
  const s = rig(t, { parallel: 2 });
  s.cfg.current = deepMerge(s.cfg.current, { live: { engine: 'claude' } });
  s.host.sync('startup');
  s.set({ plamo: { parallel: 3 } });
  await sleep(80);
  assert.equal(s.launches().length, 0);
  s.set({ live: { engine: 'plamo' } });
  await s.ready();
  assert.deepEqual(s.launches().map((l) => argAfter(l.argv, '-np')), ['3']);
});

test('直播會話的 hold／release 會通知排程層：hold(live) 期間其他功能少用一格，release 後補滿；別的功能的 hold 不算', async (t) => {
  const s = rig(t, { parallel: 2, env: { FAKE_LLAMA_SLOW_MS: '300' } });
  s.host.sync('startup');
  await s.ready();
  s.host.hold('webpage'); // 一般功能的 hold：不留格
  const lanes = [0, 1].map(() => s.m.openLane({ caller: 'webpage' }));
  let jobs = lanes.map((l, i) => infer(l, `QZSLOW前${i}`));
  await until(() => s.received() === 2, '沒有直播會話：兩格都用');
  await Promise.all(jobs);
  s.host.hold('live');
  jobs = lanes.map((l, i) => infer(l, `QZSLOW中${i}`));
  await until(() => s.received() === 3, '直播會話開著：只送一批');
  await sleep(60);
  assert.equal(s.received(), 3);
  s.host.release('live');
  await until(() => s.received() === 4, 'release 後馬上補上');
  assert.equal(s.row('QZSLOW中0'), undefined, '不用等前一批做完');
  await Promise.all(jobs);
  s.host.release('webpage');
  lanes.forEach((l) => l.close());
  // 假管理器沒有 setLiveActive：hold／release 不報錯
  const { EventEmitter } = require('node:events');
  const fakeMgr = { events: new EventEmitter(), getStatus: () => ({ state: 'stopped' }), ensureStarted() {}, stop() {}, close: async () => {} };
  const h2 = createPlamoHost({ plamo: fakeMgr, getConfig: () => defaultConfig(), log: { info() {}, warn() {} } });
  h2.hold('live');
  h2.release('live');
  await h2.close();
});

// ---------------------------------------------------------------------------
// 設定
// ---------------------------------------------------------------------------

test('設定：plamo.parallel 預設 3、只收 1–4 的整數（0、5、小數、字串、null 都拒絕）；設定頁看得到、PUT 可改；舊 config.json 沒有這一欄時補預設', async () => {
  assert.deepEqual(defaultConfig().plamo, { size: '2b', parallel: 3 });
  const base = deepMerge(defaultConfig(), { token: 'x'.repeat(64) });
  const errs = (parallel) => validateSettings({ ...base, plamo: { size: '2b', parallel } }).errors.map((e) => e.path);
  for (const n of [1, 2, 3, 4]) assert.deepEqual(errs(n), [], String(n));
  for (const bad of [0, 5, -1, 1.5, '3', null, true, [2]]) assert.deepEqual(errs(bad), ['plamo.parallel'], JSON.stringify(bad));
  assert.deepEqual(validateSettings({ ...base, plamo: { size: '2b' } }).errors.map((e) => e.path), ['plamo.parallel'], '少這一欄');
  assert.equal(toPublicSettings(defaultConfig()).plamo.parallel, 3);
  assert.deepEqual(sanitizePatch({ plamo: { parallel: 2 } }), { errors: [], patch: { plamo: { parallel: 2 } } });
  const dir = fs.mkdtempSync(path.join(root, 'cfg-'));
  const p = path.join(dir, 'config.json');
  const old = defaultConfig();
  old.token = 'x'.repeat(64);
  old.plamo = { size: '8b' };
  fs.writeFileSync(p, JSON.stringify(old));
  assert.deepEqual((await loadOrCreateConfig(p)).config.plamo, { size: '8b', parallel: 3 });
});

// ---------------------------------------------------------------------------
// HTTP
// ---------------------------------------------------------------------------

function rawRequest(port, { method = 'GET', path: p = '/', headers = {}, body } = {}) {
  const hdrs = { Host: `127.0.0.1:${port}`, ...headers };
  let payload = null;
  if (body !== undefined) {
    payload = Buffer.from(JSON.stringify(body));
    hdrs['Content-Type'] = 'application/json';
    hdrs['Content-Length'] = payload.length;
  }
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, method, path: p, headers: hdrs, agent: false });
    req.on('response', (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        let json;
        try { json = JSON.parse(text); } catch { json = undefined; }
        resolve({ status: res.statusCode, text, json });
      });
      res.on('error', reject);
    });
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

async function startServer(t, { settings = {}, env = {} } = {}) {
  const dir = fs.mkdtempSync(path.join(root, 'srv-'));
  const configPath = path.join(dir, 'config.json');
  const token = `QZTOKEN${crypto.randomBytes(24).toString('hex')}`;
  const cfg = deepMerge(defaultConfig(), { token, claude: { command: process.execPath, argsPrefix: [FAKE_CLAUDE] }, ...settings });
  fs.writeFileSync(configPath, JSON.stringify(cfg, null, 2));
  const scriptPath = path.join(dir, 'translate.user.js');
  fs.writeFileSync(scriptPath, '// ==UserScript==\n// @version 1.0.0\n// ==/UserScript==\n');
  const llamaLog = path.join(dir, 'fake-llama.log');
  const srv = await createServer({
    configPath, cacheDir: path.join(dir, 'cache'), settingsHtmlPath: path.join(dir, 'settings.html'), userscriptPath: scriptPath,
    port: 0, log: { info: () => {}, warn: () => {} }, claudeCwd: path.join(dir, 'cwd'), killTree: fastKill,
    childEnv: { FAKE_CLAUDE_LOG: path.join(dir, 'fake-claude.log'), FAKE_CLAUDE_VERSION: 'fake-1.0.0', FAKE_LLAMA_LOG: llamaLog, ...env },
    liveWorkerCommand: () => ({ command: process.execPath, args: ['-e', 'setTimeout(()=>{},1)'], checkExists: true }),
    liveLimits: { plamo: { healthIntervalMs: 10 } },
    livePlamoCommand: (c, port, opts = {}) => fakeCommand(port, opts.np || plamoParallelOf(c)),
    livePlamoAvailability: () => ({ serverPath: 'QZS', modelPath: 'QZM', serverFound: true, modelFound: true, sizes: { '2b': true, '8b': true } }),
  });
  t.after(() => srv.close());
  await srv.isolationReady;
  const rows = () => readRows(llamaLog);
  const auth = { 'X-Token': token };
  return {
    srv,
    launches: () => rows().filter((r) => r.kind === 'launch'),
    done: () => rows().filter((r) => r.kind === 'done'),
    received: () => rows().filter((r) => r.kind === 'completion').length,
    post: (p, body) => rawRequest(srv.port, { method: 'POST', path: p, headers: auth, body }),
    put: (body) => rawRequest(srv.port, { method: 'PUT', path: '/api/settings', headers: auth, body }),
    status: async () => (await rawRequest(srv.port, { path: '/api/status', headers: auth })).json,
  };
}

test('HTTP 前提：模型是 PLaMo 時兩批網頁同時送，伺服器不會把它們排成一次一批——2 格時兩筆推論的時間重疊（1 格時一前一後）', async (t) => {
  for (const [parallel, expectPeak] of [[2, 2], [1, 1]]) {
    const s = await startServer(t, { settings: { models: { webpage: 'plamo' }, plamo: { parallel } }, env: { FAKE_LLAMA_SLOW_MS: '300' } });
    await until(async () => (await s.status()).plamo.state === 'loaded', `載入（${parallel} 格）`);
    assert.equal((await s.status()).plamo.slots, parallel, '/api/status 帶實際格數');
    const [a, b] = await Promise.all([
      s.post('/translate/webpage', { items: [{ id: 1, text: 'QZSLOW第一批' }] }),
      s.post('/translate/webpage', { items: [{ id: 1, text: 'QZSLOW第二批' }] }),
    ]);
    assert.deepEqual([a.status, b.status], [200, 200], `${a.text} ${b.text}`);
    assert.deepEqual([a.json.items[0].text, b.json.items[0].text], ['譯:QZSLOW第一批', '譯:QZSLOW第二批']);
    const d = s.done();
    assert.equal(d.length, 2);
    assert.equal(Math.max(...d.map((r) => r.active)), expectPeak, `${parallel} 格`);
    assert.equal(overlap(d[0], d[1]), parallel === 2, `${parallel} 格：兩筆推論${parallel === 2 ? '重疊' : '不重疊'}`);
  }
});

test('HTTP：PUT plamo.parallel 只收 1–4 的整數（其他 400）；寫得進去、讀得回來；常駐中改了就以新格數重新載入', async (t) => {
  const s = await startServer(t, { settings: { models: { webpage: 'plamo' }, plamo: { parallel: 2 } } });
  await until(async () => (await s.status()).plamo.state === 'loaded', '啟動即載入');
  for (const bad of [0, 5, 1.5, '3', null]) {
    const r = await s.put({ plamo: { parallel: bad } });
    assert.equal(r.status, 400, JSON.stringify(bad));
    assert.ok(r.json.error.details.some((d) => d.path === 'plamo.parallel'), JSON.stringify(bad));
  }
  assert.equal(s.launches().length, 1, '被拒絕的值不會重載');
  const ok = await s.put({ plamo: { parallel: 3 } });
  assert.equal(ok.status, 200, ok.text);
  assert.deepEqual(ok.json.settings.plamo, { size: '2b', parallel: 3 });
  assert.equal(s.srv.store.get().plamo.parallel, 3);
  await until(async () => { const st = await s.status(); return st.plamo.state === 'loaded' && st.plamo.slots === 3; }, '以 3 格重新載入');
  assert.deepEqual(s.launches().map((l) => argAfter(l.argv, '-np')), ['2', '3']);
  const r = await s.post('/translate/webpage', { items: [{ id: 1, text: '一句' }] });
  assert.deepEqual(r.json.items, [{ id: 1, text: '譯:一句' }], '重載後照常翻');
});

// ---------------------------------------------------------------------------
// 設定頁
// ---------------------------------------------------------------------------

const HTML = fs.readFileSync(path.join(__dirname, '..', 'settings.html'), 'utf8');
const LANGS = ['zh-TW', 'en', 'ja'];
const MAIN = (() => {
  const scripts = [...HTML.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)].map((m) => m[1]);
  return scripts.find((s) => s.includes('/* I18N_START */'));
})();
const I18N = JSON.parse(MAIN.slice(MAIN.indexOf('/* I18N_START */') + '/* I18N_START */'.length, MAIN.indexOf('/* I18N_END */')));
function fnSrc(name) {
  const head = `\n  function ${name}(`;
  const a = MAIN.indexOf(head);
  assert.ok(a >= 0, `找不到 ${name}()`);
  const b = MAIN.indexOf('\n  }\n', a + 1);
  return MAIN.slice(a + 1, b + 4);
}
function varSrc(name) {
  const head = `\n  var ${name} = `;
  const a = MAIN.indexOf(head);
  assert.ok(a >= 0, `找不到 var ${name}`);
  return MAIN.slice(a + 1, MAIN.indexOf('\n', a + 1));
}
function renderParallel({ settings, plamoStatus }) {
  const nodes = { 'row-m-plamo-parallel': { hidden: true }, 'm-plamo-parallel-actual': { hidden: true, textContent: '' } };
  const dd = { opts: null, value: null, setOptions(o) { this.opts = o; }, setValue(v) { this.value = v; } };
  const env = { state: { settings, plamoStatus }, $: (id) => nodes[id], ddPlamoParallel: dd, t: (k, v) => (v ? `${k}|${JSON.stringify(v)}` : k), tk: (k) => k };
  const src = [varSrc('PLAMO_PARALLEL'), fnSrc('renderPlamoParallel')].join('\n');
  new Function(...Object.keys(env), `${src}\nrenderPlamoParallel();`)(...Object.values(env)); // eslint-disable-line no-new-func
  return {
    hidden: nodes['row-m-plamo-parallel'].hidden, opts: dd.opts && dd.opts.map((o) => [o.value, o.label]), value: dd.value,
    note: nodes['m-plamo-parallel-actual'].hidden ? null : nodes['m-plamo-parallel-actual'].textContent,
  };
}

test('設定頁：「同時翻幾段」下拉 1–4、顯示目前的值；舊伺服器（設定沒有這一欄）整列藏；伺服器回報實際段數比啟動時要的少才加說明', () => {
  const pub = (n) => toPublicSettings(withParallel(n));
  const loaded = (slots, reduced) => ({ state: 'loaded', serverFound: true, modelFound: true, ...(slots === undefined ? {} : { slots }), ...(reduced ? { slotsReduced: true } : {}) });
  let r = renderParallel({ settings: pub(3), plamoStatus: loaded(3) });
  assert.deepEqual(r, {
    hidden: false, value: 3, note: null,
    opts: [1, 2, 3, 4].map((n) => [n, `plamo.parallelOpt|{"n":${n}}`]),
  });
  r = renderParallel({ settings: pub(3), plamoStatus: loaded(1, true) });
  assert.equal(r.note, 'plamo.parallelActual|{"n":1}', '伺服器回報實際只有 1 段（退回或不支援）：說明');
  // 剛改設定、狀態還是重新載入前的：實際段數和新設定不同，但伺服器沒說「比要的少」→ 不說明（調大、調小都一樣）
  r = renderParallel({ settings: pub(3), plamoStatus: loaded(4) });
  assert.equal(r.note, null, '剛調小');
  r = renderParallel({ settings: pub(4), plamoStatus: loaded(3) });
  assert.equal(r.note, null, '剛調大');
  r = renderParallel({ settings: pub(2), plamoStatus: { state: 'loading', slotsReduced: true } });
  assert.equal(r.note, null, '載入中不說明');
  r = renderParallel({ settings: pub(2), plamoStatus: loaded(undefined) });
  assert.equal(r.note, null, '舊伺服器的狀態沒有 slots：不說明');
  r = renderParallel({ settings: pub(2), plamoStatus: null });
  assert.deepEqual([r.hidden, r.value, r.note], [false, 2, null], '讀不到狀態：照樣可選');
  const old = toPublicSettings(defaultConfig());
  delete old.plamo.parallel;
  r = renderParallel({ settings: old, plamoStatus: loaded(1) });
  assert.deepEqual([r.hidden, r.opts], [true, null], '舊伺服器沒有 plamo.parallel：整列藏');
  const none = toPublicSettings(defaultConfig());
  delete none.plamo;
  assert.equal(renderParallel({ settings: none, plamoStatus: null }).hidden, true);
});

test('設定頁：那一列在模型分頁的 PLaMo 區塊、模型大小下面、預設隱藏；選了就存 { plamo: { parallel } }；範圍與 config.js 一致；跟模型選單一起重畫', () => {
  const page = HTML.slice(HTML.indexOf('id="page-models"'), HTML.indexOf('id="page-server"'));
  const sec = page.slice(page.indexOf('id="sec-m-plamo"'), page.indexOf('id="sec-m-plamo-gl"'));
  for (const id of ['row-m-plamo-parallel', 'lbl-m-plamo-parallel', 'slot-m-plamo-parallel', 'm-plamo-parallel-actual']) assert.ok(sec.includes(`id="${id}"`), id);
  assert.match(sec, /<div class="imt-row" id="row-m-plamo-parallel" hidden>/);
  assert.match(sec, /<div class="imt-row-desc imt-row-warn" id="m-plamo-parallel-actual" hidden><\/div>/);
  assert.ok(sec.indexOf('id="row-m-plamo-size"') < sec.indexOf('id="row-m-plamo-parallel"'), '在模型大小之後');
  assert.ok(sec.indexOf('id="row-m-plamo-parallel"') < sec.indexOf('id="row-m-plamo"'), '在狀態列之前');
  const range = [];
  for (let n = config.PLAMO_PARALLEL_MIN; n <= config.PLAMO_PARALLEL_MAX; n++) range.push(n);
  assert.deepEqual(new Function(`${varSrc('PLAMO_PARALLEL')}\nreturn PLAMO_PARALLEL;`)(), range); // eslint-disable-line no-new-func
  assert.match(MAIN, /var ddPlamoParallel = createDropdown\(\{\s*labelId: 'lbl-m-plamo-parallel',\s*onChange: function \(v\) \{ save\('m-plamo', \{ plamo: \{ parallel: v \} \}\); \}\s*\}\);/);
  assert.match(MAIN, /\$\('slot-m-plamo-parallel'\)\.appendChild\(ddPlamoParallel\.el\);/);
  assert.match(fnSrc('renderModelOptions'), /renderPlamoParallel\(\);/);
});

test('設定頁三語：標題、說明（會重新載入、多用顯示卡記憶體、直播時留一段）、選項、實際段數說明、欄位名與錯誤說明', () => {
  const keys = ['plamo.parallelTitle', 'plamo.parallelDesc', 'plamo.parallelOpt', 'plamo.parallelActual', 'field.plamo.parallel', 'detail.plamo.parallel'];
  for (const lang of LANGS) {
    for (const k of keys) assert.ok(typeof I18N[lang][k] === 'string' && I18N[lang][k].trim(), `${lang} 缺 ${k}`);
    assert.deepEqual((I18N[lang]['plamo.parallelOpt'].match(/\{\w+\}/g) || []), ['{n}'], lang);
    assert.deepEqual((I18N[lang]['plamo.parallelActual'].match(/\{\w+\}/g) || []), ['{n}'], lang);
    assert.match(I18N[lang]['plamo.parallelDesc'], /1–4/, lang);
    assert.match(I18N[lang]['detail.plamo.parallel'], /1/, lang);
    assert.match(I18N[lang]['detail.plamo.parallel'], /4/, lang);
  }
  assert.match(I18N['zh-TW']['plamo.parallelDesc'], /重新載入/);
  assert.match(I18N['zh-TW']['plamo.parallelDesc'], /顯示卡記憶體/);
  assert.match(I18N['zh-TW']['plamo.parallelDesc'], /直播/);
  assert.match(I18N.en['plamo.parallelDesc'], /reloads/i);
  assert.match(I18N.en['plamo.parallelDesc'], /graphics memory/i);
  assert.match(I18N.ja['plamo.parallelDesc'], /読み込み直し/);
  assert.match(I18N.ja['plamo.parallelDesc'], /グラフィックメモリ/);
});
