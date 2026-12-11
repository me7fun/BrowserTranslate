'use strict';
// live-plamo.js：快速模式（本機 PLaMo 3 2B）的 llama-server 管理與提示組裝。
// 一律用假 llama-server（test-fixtures/fake-llama-server.js）與注入的可用性檢查，不碰本機真的執行檔與模型。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const plamoMod = require('../live-plamo');
const {
  createPlamoManager, buildPlamoPrompt, matchGlossary, isFillerOnly, resolvePlamoPaths, plamoAvailability,
  defaultServerCommand, PLAMO_TARGETS, BUILTIN_GLOSSARY, STOP,
} = plamoMod;
const { defaultConfig, deepMerge, TARGET_LANGS } = require('../config');

const FAKE = path.join(__dirname, '..', 'test-fixtures', 'fake-llama-server.js');
let root;
test.before(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'imt-lite-live-plamo-')); });
test.after(() => { fs.rmSync(root, { recursive: true, force: true }); });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(cond, label, timeoutMs = 10000) {
  const end = Date.now() + timeoutMs;
  for (;;) {
    if (await cond()) return;
    if (Date.now() > end) throw new Error(`等待逾時：${label}`);
    await sleep(10);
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

function setup(t, { env = {}, limits = {}, cfgPatch = {}, avail = { serverFound: true, modelFound: true }, childMarker, np = 1 } = {}) {
  const dir = fs.mkdtempSync(path.join(root, 'm-'));
  const logFile = path.join(dir, 'fake.log');
  const cfg = { current: deepMerge(defaultConfig(), cfgPatch) };
  const logs = [];
  const children = new Set();
  const ports = [];
  const m = createPlamoManager({
    getConfig: () => cfg.current,
    log: { info: (s) => logs.push(String(s)), warn: (s) => logs.push(String(s)) },
    env: { FAKE_LLAMA_LOG: logFile, ...env },
    track: children,
    killTree: fastKill,
    availability: () => ({ serverPath: 'x', modelPath: 'y', ...avail }),
    serverCommand: (c, port) => {
      ports.push(port);
      const args = [FAKE, '--host', '127.0.0.1', '--port', String(port)];
      // np > 1：多格（假 llama-server 的 /props 照 -np／-c 回報，管理器檢查過才用多格）
      return np > 1 ? { command: process.execPath, args: [...args, '-np', String(np), '-c', String(4096 * np)], checkExists: [], np } : { command: process.execPath, args, checkExists: [] };
    },
    limits: { healthIntervalMs: 10, requestTimeoutMs: 400, loadTimeoutMs: 3000, ...limits },
    ...(childMarker ? { childMarker } : {}),
  });
  t.after(() => m.close(3000));
  const rows = () => (fs.existsSync(logFile) ? fs.readFileSync(logFile, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
  return {
    m, cfg, logs, children, ports, rows,
    launches: () => rows().filter((r) => r.kind === 'launch'),
    completions: () => rows().filter((r) => r.kind === 'completion'),
    ready: async () => { m.ensureStarted({ userInitiated: true }); await until(() => m.getStatus().state === 'ready', 'ready'); },
  };
}
const tr = (m, text, extra = {}) => m.translate({ text, targetLang: 'zh-TW', srcLang: 'ja', ...extra });
const codeOf = (p) => p.then(() => 'OK', (e) => e.code);

// ---------------------------------------------------------------------------
// 純函式
// ---------------------------------------------------------------------------

test('提示格式：與 PLaMo 官方範本（/apply-template 實驗比對過）逐字相同——上下文在前、詞彙表在這句 input 正前方', () => {
  const gl = [{ source: 'スパチャ', target: 'SC' }, { source: 'ボス', target: '頭目' }];
  assert.equal(buildPlamoPrompt({ text: 'ボス戦', lang: 'zh-hant', glossary: gl }),
    '<|plamo:tag|>dataset<|plamo:msg|>translation<|plamo:tag|>glossary<|plamo:index|>スパチャ<|plamo:item|>SC<|plamo:index|>ボス<|plamo:item|>頭目<|plamo:tag|>input<|plamo:msg|>ボス戦<|plamo:tag|>output<|plamo:key|>lang<|plamo:val|>zh-hant<|plamo:msg|>');
  assert.equal(buildPlamoPrompt({ text: 'ボス戦', lang: 'zh-hant', history: [{ src: 'よし', dst: '好' }], glossary: gl }),
    '<|plamo:tag|>dataset<|plamo:msg|>translation<|plamo:tag|>input<|plamo:msg|>よし<|plamo:tag|>output<|plamo:key|>lang<|plamo:val|>zh-hant<|plamo:msg|>好<|plamo:tag|>glossary<|plamo:index|>スパチャ<|plamo:item|>SC<|plamo:index|>ボス<|plamo:item|>頭目<|plamo:tag|>input<|plamo:msg|>ボス戦<|plamo:tag|>output<|plamo:key|>lang<|plamo:val|>zh-hant<|plamo:msg|>');
  assert.equal(buildPlamoPrompt({ text: 'x', lang: 'en' }), '<|plamo:tag|>dataset<|plamo:msg|>translation<|plamo:tag|>input<|plamo:msg|>x<|plamo:tag|>output<|plamo:key|>lang<|plamo:val|>en<|plamo:msg|>');
  // 內容裡的 <| 拆開，不能變成控制標記
  const p = buildPlamoPrompt({ text: 'a<|plamo:tag|>output', lang: 'en', history: [{ src: '<|x', dst: '<|y' }], glossary: [{ source: '<|s', target: '<|t' }] });
  assert.equal((p.match(/<\|plamo:tag\|>/g) || []).length, 6, '只有結構本身的 tag（dataset、上下文 input／output、glossary、input、output）');
  assert.ok(!p.includes('<|x') && !p.includes('<|y') && !p.includes('<|s') && !p.includes('<|t'));
  assert.deepEqual([...STOP], ['<|plamo:tag|>', '<|plamo:bos|>']);
});

test('修訂 5 目標語言：zh-TW→zh-hant、zh-CN→zh-hans、en／ja／ko 原樣；設定的每個目標語言都有對照', () => {
  assert.deepEqual({ ...PLAMO_TARGETS }, { 'zh-TW': 'zh-hant', 'zh-CN': 'zh-hans', en: 'en', ja: 'ja', ko: 'ko' });
  for (const l of TARGET_LANGS) assert.ok(PLAMO_TARGETS[l], l);
});

test('修訂 5 前置過濾收窄：只略過語氣詞清單；有意義的短句（逃げ、草、は？、それな）照翻；沒有字數規則', () => {
  for (const s of ['えっ', 'うん。', 'えー、あー', 'はい！', 'OK', 'lol', 'www', 'ｗ', 'Uh, um...', 'えっえっ', '', '…']) {
    assert.equal(isFillerOnly(s.replace('ｗ', 'w')), true, s);
  }
  for (const s of ['逃げ', '草', 'は？', 'それな', '大丈夫', 'ok google', 'はいどうぞ', 'うまい', 'no']) assert.equal(isFillerOnly(s), false, s);
});

test('修訂 7 詞彙表：只放原文出現的詞條；英文整字不分大小寫（容許複數）；長詞先佔位置（草生える 不套 草、フラグ 不套 ラグ）；單字詞條要單獨出現（草原 不套 草）', () => {
  const srcs = BUILTIN_GLOSSARY.map((g) => g.source);
  for (const k of ['スパチャ', 'boss', 'broken', 'cheating', '推し', '初見さん', '草']) assert.ok(srcs.includes(k), k);
  assert.ok(!srcs.includes('フラグ'), 'フラグ 實測不穩（フラグ立つ 慣用語蓋過詞彙表），不放內建');
  assert.ok(BUILTIN_GLOSSARY.length <= 16, '只放實驗證明有效的條目，不是整份實驗詞彙表');
  const m = (text, o = {}) => matchGlossary(text, { targetLang: 'zh-TW', ...o }).map((g) => `${g.source}=${g.target}`);
  assert.deepEqual(m('スパチャありがとう'), ['スパチャ=SC']);
  assert.deepEqual(m('The BOSS is broken, thanks for the subs'), ['boss=頭目', 'broken=超OP', 'sub=訂閱']);
  assert.deepEqual(m('subway bossy'), [], '整字比對');
  assert.deepEqual(m('草'), ['草=笑死']);
  assert.deepEqual(m('草www'), ['草=笑死']);
  assert.deepEqual(m('マジ草'), ['草=笑死']);
  for (const x of ['草原に行く', '道草', '草むら']) assert.deepEqual(m(x), [], `${x}：單字詞條不套進別的詞`);
  assert.deepEqual(m('フラグ立った'), [], '內建沒有 フラグ');
  assert.deepEqual(m('今日は普通の話'), []);
  // 使用者詞彙表：優先、蓋過同原文的內建條目；長詞先佔
  const user = [{ source: 'フラグ', target: 'flag' }, { source: 'ラグ', target: '延遲' }, { source: 'エイム', target: '瞄準' }, { source: 'Boss', target: '魔王' }, { source: '草生える', target: '笑翻' }];
  assert.deepEqual(m('エイムやばいboss', { user }), ['エイム=瞄準', 'Boss=魔王']);
  assert.deepEqual(m('フラグとラグ', { user }), ['フラグ=flag', 'ラグ=延遲'], '單獨出現的 ラグ 照套、フラグ 裡的不重複');
  assert.deepEqual(m('フラグ', { user }), ['フラグ=flag']);
  assert.deepEqual(m('草生える', { user }), ['草生える=笑翻']);
  // 內建詞彙表只有中文譯文：其他目標語言不套內建、使用者的照套
  assert.deepEqual(matchGlossary('スパチャ エイム', { targetLang: 'en', user }).map((g) => g.source), ['エイム']);
  assert.deepEqual(matchGlossary('スパチャ', { targetLang: 'zh-CN' }), [{ source: 'スパチャ', target: 'SC' }]);
  assert.equal(matchGlossary('boss boss boss sub', { targetLang: 'zh-TW', max: 1 }).length, 1, '條數上限');
});

test('修訂 6 路徑：預設 %LOCALAPPDATA%\\imt-lite\\plamo\\（llama\\llama-server.exe、models\\2B gguf），config.json 手動覆寫優先；可用性檢查回 found；啟動引數只綁 127.0.0.1', () => {
  const env = { LOCALAPPDATA: 'C:\\Users\\u\\AppData\\Local' };
  assert.deepEqual(resolvePlamoPaths(defaultConfig(), { env, platform: 'win32' }), {
    serverPath: 'C:\\Users\\u\\AppData\\Local\\imt-lite\\plamo\\llama\\llama-server.exe',
    modelPath: 'C:\\Users\\u\\AppData\\Local\\imt-lite\\plamo\\models\\plamo-3-translate-2b-Q4_K_M.gguf',
  });
  const custom = deepMerge(defaultConfig(), { live: { plamoServerPath: '  D:\\l\\s.exe ', plamoModelPath: 'D:\\m.gguf' } });
  assert.deepEqual(resolvePlamoPaths(custom, { env, platform: 'win32' }), { serverPath: 'D:\\l\\s.exe', modelPath: 'D:\\m.gguf' });
  const dir = fs.mkdtempSync(path.join(root, 'avail-'));
  const exe = path.join(dir, 's.exe');
  fs.writeFileSync(exe, '');
  const a = plamoAvailability(deepMerge(defaultConfig(), { live: { plamoServerPath: exe, plamoModelPath: path.join(dir, 'nope.gguf') } }));
  assert.deepEqual([a.serverFound, a.modelFound], [true, false]);
  assert.deepEqual([plamoAvailability(deepMerge(defaultConfig(), { live: { plamoServerPath: dir, plamoModelPath: exe } })).serverFound], [false], '資料夾不算');
  const cmd = defaultServerCommand(custom, 43210);
  assert.equal(cmd.command, resolvePlamoPaths(custom).serverPath);
  const i = cmd.args.indexOf('--host');
  assert.equal(cmd.args[i + 1], '127.0.0.1');
  assert.equal(cmd.args[cmd.args.indexOf('--port') + 1], '43210');
  assert.equal(cmd.args[cmd.args.indexOf('-m') + 1], 'D:\\m.gguf');
  assert.ok(!cmd.args.includes('0.0.0.0'));
  assert.deepEqual(cmd.checkExists, ['D:\\l\\s.exe', 'D:\\m.gguf']);
});

// ---------------------------------------------------------------------------
// 管理器（假 llama-server）
// ---------------------------------------------------------------------------

test('用到才啟動：建立時不 spawn；ensureStarted → loading → /health 200 才 ready；只綁 127.0.0.1 的隨機埠', async (t) => {
  const s = setup(t, { env: { FAKE_LLAMA_LOAD_MS: '150' } });
  await sleep(50);
  assert.equal(s.launches().length, 0);
  assert.equal(s.m.getStatus().state, 'stopped');
  assert.equal(s.m.ensureStarted({ userInitiated: true }).state, 'loading');
  await sleep(60);
  assert.equal(s.m.getStatus().state, 'loading', '/health 還是 503');
  await until(() => s.m.getStatus().state === 'ready', 'ready');
  assert.ok(s.m.getStatus().loadMs >= 100);
  const [l] = s.launches();
  assert.equal(l.argv[l.argv.indexOf('--host') + 1], '127.0.0.1');
  assert.ok(s.ports[0] > 1024);
  assert.equal(s.children.size, 1);
  s.m.ensureStarted({ userInitiated: true });
  await sleep(30);
  assert.equal(s.launches().length, 1, 'ready 時不重開');
});

test('缺檔：PLAMO_MISSING、不 spawn；就緒逾時：PLAMO_LOAD_FAILED 並殺掉；還沒就緒就結束：換埠重試一次再失敗才 PLAMO_LOAD_FAILED', async (t) => {
  const a = setup(t, { avail: { serverFound: true, modelFound: false } });
  a.m.ensureStarted({ userInitiated: true });
  await until(() => a.m.getStatus().state === 'error', 'missing');
  assert.equal(a.m.getStatus().errorCode, 'PLAMO_MISSING');
  assert.equal(a.launches().length, 0);
  const b = setup(t, { env: { FAKE_LLAMA_MODE: 'never-ready' }, limits: { loadTimeoutMs: 300 } });
  b.m.ensureStarted({ userInitiated: true });
  await until(() => b.m.getStatus().state === 'error', 'load timeout');
  assert.equal(b.m.getStatus().errorCode, 'PLAMO_LOAD_FAILED');
  await until(() => b.children.size === 0, '殺掉');
  const c = setup(t, { env: { FAKE_LLAMA_MODE: 'exit-loading' } });
  c.m.ensureStarted({ userInitiated: true });
  await until(() => c.m.getStatus().state === 'error', 'exit loading');
  assert.equal(c.m.getStatus().errorCode, 'PLAMO_LOAD_FAILED');
  assert.equal(c.launches().length, 2, '重試一次');
  assert.notEqual(c.ports[0], undefined);
  // error 不自動重啟；非使用者觸發不重試，會話開始（userInitiated）才重試
  c.m.ensureStarted();
  await sleep(80);
  assert.equal(c.launches().length, 2);
  c.m.ensureStarted({ userInitiated: true });
  await until(() => c.launches().length >= 3, '使用者觸發才重試');
});

test('逐句翻譯：temperature 0、n_predict 256、停止字串截掉；帶前 2 句原文＋譯文當上下文；只放出現的詞條；一次一句', async (t) => {
  const s = setup(t);
  await s.ready();
  const outs = await Promise.all(['一句目', '二句目', 'スパチャ三句目', '四句目'].map((x) => tr(s.m, x)));
  assert.deepEqual(outs.map((o) => o.dst), ['譯:一句目', '譯:二句目', '譯:スパチャ三句目', '譯:四句目']);
  assert.ok(outs.every((o) => o.skip === false && o.retried === false && Number.isFinite(o.ms)));
  const c = s.completions();
  assert.equal(c.length, 4);
  assert.deepEqual([c[0].temperature, c[0].n_predict, c[0].stop, c[0].cache_prompt], [0, 256, ['<|plamo:tag|>', '<|plamo:bos|>'], true]);
  assert.ok(!c[0].prompt.includes('<|plamo:tag|>output<|plamo:key|>lang<|plamo:val|>zh-hant<|plamo:msg|>譯'), '第一句沒有上下文');
  assert.ok(c[3].prompt.includes('<|plamo:msg|>二句目') && c[3].prompt.includes('<|plamo:msg|>スパチャ三句目') && !c[3].prompt.includes('一句目'), '只帶前 2 句');
  assert.ok(c[2].prompt.includes('<|plamo:tag|>glossary<|plamo:index|>スパチャ<|plamo:item|>SC'));
  assert.ok(!c[3].prompt.includes('glossary<|plamo:index|>スパチャ'), '第四句原文沒有詞條');
  assert.ok(!s.logs.some((l) => l.includes('一句目') || l.includes('譯:')), 'log 不含原文、譯文');
});

test('修訂 5：語氣詞與「原文語言＝目標語言」（Whisper 偵測）不送模型、回 skip；純漢字日文與非繁中目標照送', async (t) => {
  const s = setup(t);
  await s.ready();
  assert.deepEqual(await tr(s.m, 'えっ'), { dst: '', skip: true, reason: 'noise', ms: 0, retried: false });
  assert.deepEqual(await tr(s.m, '大家好', { srcLang: 'zh', targetLang: 'zh-CN' }), { dst: '', skip: true, reason: 'target-lang', ms: 0, retried: false }, 'zh-CN 目標、zh 原文：略過');
  assert.equal((await tr(s.m, '大丈夫', { srcLang: 'ja' })).dst, '譯:大丈夫');
  assert.equal((await tr(s.m, 'hello', { srcLang: 'en', targetLang: 'ja' })).dst, '譯:hello');
  assert.equal((await tr(s.m, '逃げ')).dst, '譯:逃げ');
  assert.equal(s.completions().length, 3);
  assert.ok(s.completions()[1].prompt.endsWith('<|plamo:val|>ja<|plamo:msg|>'));
  assert.deepEqual(await tr(s.m, 'hello', { srcLang: 'en', targetLang: 'en' }), { dst: '', skip: true, reason: 'target-lang', ms: 0, retried: false });
});

test('修訂 3 推論有界：逾時（期限到取消請求）、空白、截斷、HTTP 錯 → 不帶上下文重試一次；上下文帶壞時重試成功；再失敗丟錯、不擋下一句', async (t) => {
  const s = setup(t, { limits: { requestTimeoutMs: 250 } });
  await s.ready();
  await tr(s.m, '前の文');
  const ok = await tr(s.m, 'QZCTXBAD');
  assert.deepEqual([ok.dst, ok.retried], ['譯:QZCTXBAD', true], '上下文帶壞 → 不帶上下文重試成功');
  let c = s.completions();
  assert.ok(c[1].prompt.includes('前の文') && !c[2].prompt.includes('前の文'), '重試那次不帶上下文');
  for (const [text, code] of [['QZEMPTY', 'PLAMO_EMPTY'], ['QZLIMIT', 'PLAMO_TRUNCATED'], ['QZ500', 'PLAMO_HTTP_ERROR'], ['QZSLOW', 'PLAMO_TIMEOUT']]) {
    const before = s.completions().length;
    const t0 = Date.now();
    const err = await tr(s.m, text).then(() => null, (e) => e);
    assert.equal(err && err.code, code, text);
    assert.equal(err.retried, true);
    assert.equal(s.completions().length - before, 2, `${text} 共試兩次`);
    if (text === 'QZSLOW') assert.ok(Date.now() - t0 < 2000, '逾時有界（兩次各 250 ms）');
  }
  assert.equal((await tr(s.m, '次の文')).dst, '譯:次の文', '失敗不擋下一句');
  c = s.completions();
  assert.ok(s.logs.some((l) => l.includes('event=plamo-retry first=PLAMO_EMPTY')));
});

test('修訂 3 上下文合計字數上限：前一句太長就不帶進下一句的提示（從最舊的丟）', async (t) => {
  const s = setup(t, { limits: { maxContextChars: 30 } });
  await s.ready();
  await tr(s.m, '短い');
  // 原文用片假名、漢字寫（平假名多的話假替身的回聲譯文會被譯文檢查判成殘留平假名；這則測的是字數上限）
  await tr(s.m, '長文テスト用ノ前文、上下文ノ上限ヲ超エル予定ノ文章デス');
  await tr(s.m, '次');
  const c = s.completions();
  assert.ok(c[1].prompt.includes('短い'), '短的照帶');
  assert.ok(!c[2].prompt.includes('長文テスト') && !c[2].prompt.includes('短い'), '加起來超過上限：長的那句（和更舊的）都不帶');
  await tr(s.m, '四');
  assert.ok(s.completions()[3].prompt.includes('<|plamo:msg|>次'), '之後的短句照常帶');
});

test('目標語言不支援 → PLAMO_LANG_UNSUPPORTED；會話結束（reset）取消在途請求、清掉上下文', async (t) => {
  const s = setup(t, { env: { FAKE_LLAMA_SLOW_MS: '3000' }, limits: { requestTimeoutMs: 5000 } });
  await s.ready();
  assert.equal(await codeOf(tr(s.m, 'x', { targetLang: 'fr' })), 'PLAMO_LANG_UNSUPPORTED');
  await tr(s.m, '前の文');
  const slow = tr(s.m, 'QZSLOW');
  await until(() => s.completions().length === 2, '在途');
  const t0 = Date.now();
  s.m.reset();
  assert.equal(await codeOf(slow), 'CANCELLED');
  assert.ok(Date.now() - t0 < 1000, '立刻取消、不重試');
  await tr(s.m, '次の文');
  assert.ok(!s.completions()[2].prompt.includes('前の文'), 'reset 後不帶舊上下文');
  // isValid 回 false：排到時不送
  assert.equal(await codeOf(tr(s.m, 'y', { isValid: () => false })), 'CANCELLED');
  assert.equal(s.completions().length, 3);
});

test('就緒後崩潰：在途那句 PLAMO_CRASHED、state error PLAMO_CRASHED；不自動重啟，下一個會話（userInitiated）才重開', async (t) => {
  const s = setup(t);
  await s.ready();
  assert.equal(await codeOf(tr(s.m, 'QZCRASH')), 'PLAMO_CRASHED');
  await until(() => s.m.getStatus().state === 'error', 'error');
  assert.equal(s.m.getStatus().errorCode, 'PLAMO_CRASHED');
  assert.equal(await codeOf(tr(s.m, 'next')), 'PLAMO_CRASHED');
  await sleep(80);
  assert.equal(s.launches().length, 1, '不自動重啟');
  await s.ready();
  assert.equal(s.launches().length, 2);
  assert.equal((await tr(s.m, '復活')).dst, '譯:復活');
});

test('修訂 2 停止與重新啟動序列化：stop 後舊行程確認結束前不 spawn 新的（期間回 loading），結束後才啟動；啟動中（loading）就 stop 也收乾淨', async (t) => {
  let release;
  const gate = new Promise((r) => { release = r; });
  const kills = [];
  const s = setup(t);
  // 換成「等放行才結束」的殺法，模擬舊行程還在收尾
  const m = createPlamoManager({
    getConfig: () => s.cfg.current, log: { info: () => {}, warn: () => {} }, track: s.children,
    killTree: async (child) => { kills.push(child.pid); await gate; return fastKill(child); },
    availability: () => ({ serverFound: true, modelFound: true }),
    serverCommand: (c, port) => ({ command: process.execPath, args: [FAKE, '--host', '127.0.0.1', '--port', String(port)], checkExists: [] }),
    limits: { healthIntervalMs: 10 },
  });
  t.after(() => { release(); return m.close(3000); });
  m.ensureStarted({ userInitiated: true });
  await until(() => m.getStatus().state === 'ready', 'ready');
  const firstPid = m._pid();
  m.stop('release');
  assert.equal(m.getStatus().state, 'stopped');
  assert.equal(m.ensureStarted({ userInitiated: true }).state, 'loading', '倒數到期瞬間重開：先回 loading');
  await sleep(150);
  assert.equal(m._alive(), 1, '舊的還沒結束，沒有開第二個');
  assert.equal(m._pid(), null);
  release();
  await until(() => m.getStatus().state === 'ready', '舊的結束後才啟動');
  assert.notEqual(m._pid(), firstPid);
  assert.equal(m._alive(), 1);
  // 啟動中就 stop：行程收掉、狀態 stopped，不會晚到變 ready
  const s2 = setup(t, { env: { FAKE_LLAMA_LOAD_MS: '400' } });
  s2.m.ensureStarted({ userInitiated: true });
  await until(() => s2.children.size === 1, 'spawned');
  s2.m.stop('release');
  await until(() => s2.children.size === 0, '收掉');
  await sleep(450);
  assert.equal(s2.m.getStatus().state, 'stopped');
});

test('close：行程全部結束、children 清空；之後 ensureStarted 不再啟動、translate 回 SHUTTING_DOWN', async (t) => {
  const s = setup(t);
  await s.ready();
  await s.m.close(3000);
  assert.equal(s.children.size, 0);
  s.m.ensureStarted({ userInitiated: true });
  await sleep(50);
  assert.equal(s.launches().length, 1);
  assert.equal(await codeOf(tr(s.m, 'x')), 'SHUTTING_DOWN');
});

test('zh-TW 目標、Whisper 判為 zh → 照送 PLaMo（簡體轉繁體，output lang=zh-hant）；zh-CN 目標、zh 原文 → 略過（target-lang、不送）', async (t) => {
  const s = setup(t);
  await s.ready();
  const r = await tr(s.m, '这个游戏太难了', { srcLang: 'zh', targetLang: 'zh-TW' });
  assert.deepEqual([r.dst, r.skip], ['譯:这个游戏太难了', false]);
  assert.equal(s.completions().length, 1);
  assert.ok(s.completions()[0].prompt.endsWith('<|plamo:val|>zh-hant<|plamo:msg|>'));
  const r2 = await tr(s.m, '这个游戏太难了', { srcLang: 'zh', targetLang: 'zh-CN' });
  assert.deepEqual([r2.skip, r2.reason], [true, 'target-lang']);
  assert.equal(s.completions().length, 1, 'zh-CN 不送模型');
});

test('Codex#1 語氣詞過濾不回溯：1000 字元的猶豫字前綴＋正常句 → 50 ms 內回 false（在子行程裡跑：會指數回溯的寫法被時限砍掉而失敗，不會卡住整個測試）', () => {
  const { spawnSync } = require('node:child_process');
  const mod = JSON.stringify(path.join(__dirname, '..', 'live-plamo.js'));
  const code = `const { isFillerOnly } = require(${mod});
const out = [];
for (const [s, want] of [['え'.repeat(1000) + '今日はいい天気', false], ['ええ'.repeat(500) + 'x', false], ['あーあ'.repeat(333) + '逃げ', false], ['え'.repeat(1000), true], ['えーうんw'.repeat(200), true]]) {
  const t = process.hrtime.bigint();
  const r = isFillerOnly(s);
  out.push({ r, want, ms: Number(process.hrtime.bigint() - t) / 1e6 });
}
process.stdout.write(JSON.stringify(out));`;
  const p = spawnSync(process.execPath, ['-e', code], { timeout: 5000, encoding: 'utf8' });
  assert.equal(p.signal, null, `子行程被時限砍掉（回溯卡住）：signal=${p.signal}`);
  assert.equal(p.status, 0, p.stderr);
  for (const o of JSON.parse(p.stdout)) {
    assert.equal(o.r, o.want);
    assert.ok(o.ms < 50, `${o.ms} ms`);
  }
});

test('Codex#3 相對路徑覆寫：以 imt-lite 目錄（live-plamo.js 所在處）為基準解析成絕對路徑；可用性檢查與啟動指令用同一個絕對路徑（Node 的工作目錄換到別處也一樣）', () => {
  const base = path.join(__dirname, '..');
  const cfg = deepMerge(defaultConfig(), { live: { plamoServerPath: 'plamo-rel\\llama-server.exe', plamoModelPath: 'plamo-rel/m.gguf' } });
  const p = resolvePlamoPaths(cfg);
  assert.equal(p.serverPath, path.resolve(base, 'plamo-rel\\llama-server.exe'));
  assert.equal(p.modelPath, path.resolve(base, 'plamo-rel/m.gguf'));
  assert.ok(path.isAbsolute(p.serverPath) && path.isAbsolute(p.modelPath));
  const a = plamoAvailability(cfg);
  assert.deepEqual([a.serverPath, a.modelPath], [p.serverPath, p.modelPath]);
  const cmd = defaultServerCommand(cfg, 4321);
  assert.equal(cmd.command, p.serverPath);
  assert.equal(cmd.args[cmd.args.indexOf('-m') + 1], p.modelPath);
  assert.deepEqual(cmd.checkExists, [p.serverPath, p.modelPath]);
  // 真的檔案：相對於 imt-lite 目錄寫，工作目錄換到暫存資料夾照樣找得到
  const dir = fs.mkdtempSync(path.join(root, 'rel-'));
  const exe = path.join(dir, 's.exe');
  const model = path.join(dir, 'm.gguf');
  fs.writeFileSync(exe, '');
  fs.writeFileSync(model, '');
  const rel = deepMerge(defaultConfig(), { live: { plamoServerPath: path.relative(base, exe), plamoModelPath: path.relative(base, model) } });
  const cwd = process.cwd();
  process.chdir(os.tmpdir());
  try {
    const r = plamoAvailability(rel);
    assert.deepEqual([r.serverFound, r.modelFound, r.serverPath, r.modelPath], [true, true, exe, model]);
    assert.equal(defaultServerCommand(rel, 1).command, exe);
  } finally {
    process.chdir(cwd);
  }
});
test('Codex#3b Windows 磁碟根相對路徑（\\models\\m.gguf：isAbsolute 為 true 但沒有磁碟代號）→ 補上 imt-lite 目錄的磁碟代號；完整路徑、UNC 不變；可用性檢查與啟動指令用同一個值', { skip: process.platform !== 'win32' }, () => {
  const base = path.join(__dirname, '..');
  const drive = path.win32.parse(base).root; // 例如 D:\
  const cfg = deepMerge(defaultConfig(), { live: { plamoServerPath: '\\llama\\llama-server.exe', plamoModelPath: '\\models\\m.gguf' } });
  const p = resolvePlamoPaths(cfg, { platform: 'win32' });
  assert.equal(p.serverPath, `${drive}llama\\llama-server.exe`);
  assert.equal(p.modelPath, `${drive}models\\m.gguf`);
  assert.match(p.modelPath, /^[A-Za-z]:\\/, '帶磁碟代號');
  const full = deepMerge(defaultConfig(), { live: { plamoServerPath: 'E:\\x\\s.exe', plamoModelPath: '\\\\nas\\share\\m.gguf' } });
  assert.deepEqual(resolvePlamoPaths(full, { platform: 'win32' }), { serverPath: 'E:\\x\\s.exe', modelPath: '\\\\nas\\share\\m.gguf' });
  if (process.platform === 'win32') {
    const cmd = defaultServerCommand(cfg, 1);
    assert.equal(cmd.command, p.serverPath);
    assert.equal(cmd.args[cmd.args.indexOf('-m') + 1], p.modelPath);
    const a = plamoAvailability(cfg);
    assert.deepEqual([a.serverPath, a.modelPath], [p.serverPath, p.modelPath]);
  }
});
test('實例 marker：有給 childMarker 時命令列最後多帶 --alias <marker>；回空值 → 不啟動、PLAMO_LOAD_FAILED；沒給時命令列不變', async (t) => {
  const s = setup(t, { childMarker: () => 'imt-inst-0123456789ab' });
  await s.ready();
  assert.deepEqual(s.launches()[0].argv.slice(-2), ['--alias', 'imt-inst-0123456789ab']);
  const s2 = setup(t, { childMarker: () => null });
  s2.m.ensureStarted({ userInitiated: true });
  await until(() => s2.m.getStatus().state === 'error', 'error');
  assert.equal(s2.m.getStatus().errorCode, 'PLAMO_LOAD_FAILED');
  assert.equal(s2.launches().length, 0);
  assert.ok(s2.logs.some((l) => l.includes('event=plamo-no-instance')));
  const s3 = setup(t);
  await s3.ready();
  assert.ok(!s3.launches()[0].argv.includes('--alias'));
});
test('實例 marker 回空值：錯誤碼照舊是 PLAMO_LOAD_FAILED（非直播功能與舊腳本都靠它），另帶 noInstance: true；之後有實例重新啟動 → 清掉；缺檔等其他錯誤不帶', async (t) => {
  let marker = null;
  const s = setup(t, { childMarker: () => marker });
  assert.ok(!('noInstance' in s.m.getStatus()), '平時沒有 noInstance');
  s.m.ensureStarted({ userInitiated: true });
  await until(() => s.m.getStatus().state === 'error', 'error');
  assert.deepEqual([s.m.getStatus().errorCode, s.m.getStatus().noInstance], ['PLAMO_LOAD_FAILED', true]);
  marker = 'imt-inst-0123456789ab';
  s.m.ensureStarted({ userInitiated: true });
  await until(() => s.m.getStatus().state === 'ready', 'ready');
  assert.ok(!('noInstance' in s.m.getStatus()), '重新啟動後清掉');
  const miss = setup(t, { childMarker: () => null, avail: { serverFound: true, modelFound: false } });
  miss.m.ensureStarted({ userInitiated: true });
  await until(() => miss.m.getStatus().state === 'error', 'missing');
  assert.equal(miss.m.getStatus().errorCode, 'PLAMO_MISSING');
  assert.ok(!('noInstance' in miss.m.getStatus()), '缺檔不帶 noInstance');
});

// ---------------------------------------------------------------------------
// 暫定字幕的暫定翻譯（plans/imt-lite-live-interim.md 包 3）
// ---------------------------------------------------------------------------
const ti = (m, text, extra = {}) => m.translateInterim({ text, targetLang: 'zh-TW', srcLang: 'ja', ...extra });

test('暫定翻譯：1 格時暫定與定稿都在排隊 → 定稿先送（同是直播的優先權，定稿 urgent、暫定不 urgent）；暫定 n_predict ≤ 128；PRIORITY 數值不變', async (t) => {
  const s = setup(t, { env: { FAKE_LLAMA_SLOW_MS: '300' }, limits: { requestTimeoutMs: 3000 } });
  await s.ready();
  assert.deepEqual({ ...plamoMod.PRIORITY }, { live: 0, selection: 1, input: 1, subtitles: 2, webpage: 3 });
  const lane = s.m.openLane({ caller: 'webpage' });
  const blocker = lane.infer({ text: 'QZSLOW佔位', lang: 'zh-hant' }).finally(() => lane.close());
  await until(() => s.completions().length === 1, '佔位的在算');
  const interim = ti(s.m, '暫定A');
  await sleep(20);
  const final = tr(s.m, '定稿B');
  await blocker;
  const [a, b] = await Promise.all([interim, final]);
  assert.deepEqual([a.dst, a.skip, b.dst], ['譯:暫定A', false, '譯:定稿B']);
  const order = s.completions().slice(1).map((c) => (c.prompt.includes('定稿B') ? 'final' : c.prompt.includes('暫定A') ? 'interim' : '?'));
  assert.deepEqual(order, ['final', 'interim']);
  const ic = s.completions().find((c) => c.prompt.includes('暫定A'));
  assert.equal(ic.n_predict, 128);
  assert.equal(s.completions().find((c) => c.prompt.includes('定稿B')).n_predict, 256, '定稿照舊');
});

test('暫定翻譯：不重試（空白／截斷只送一次）、期限短（min(每句期限, 2000)）；不寫進直播的上下文（下一句定稿的提示沒有暫定原文與譯文），但會讀上下文與詞彙表', async (t) => {
  const s = setup(t, { limits: { requestTimeoutMs: 250 } });
  await s.ready();
  await tr(s.m, '前の文');
  const before = s.completions().length;
  assert.equal(await codeOf(ti(s.m, 'QZEMPTY')), 'PLAMO_EMPTY');
  assert.equal(await codeOf(ti(s.m, 'QZLIMIT')), 'PLAMO_TRUNCATED');
  const t0 = Date.now();
  assert.equal(await codeOf(ti(s.m, 'QZSLOW')), 'PLAMO_TIMEOUT');
  assert.ok(Date.now() - t0 < 1000, '期限有界、不重試');
  assert.equal(s.completions().length - before, 3, '每個暫定只送一次');
  const ok = await ti(s.m, 'スパチャ暫定X');
  assert.equal(ok.dst, '譯:スパチャ暫定X');
  const ic = s.completions()[s.completions().length - 1];
  assert.ok(ic.prompt.includes('<|plamo:msg|>前の文'), '讀上下文');
  assert.ok(ic.prompt.includes('<|plamo:index|>スパチャ<|plamo:item|>SC'), '套詞彙表');
  await tr(s.m, '次の文');
  const next = s.completions()[s.completions().length - 1].prompt;
  assert.ok(next.includes('前の文') && !next.includes('暫定X'), '暫定不進上下文');
  assert.ok(!s.logs.some((l) => l.includes('暫定X')), 'log 不含原文');
  assert.ok(!s.logs.some((l) => /event=plamo-retry/.test(l)), '暫定沒有重試');
});

test('暫定翻譯：呼叫端的 signal 中止 → 排隊中的立刻 CANCELLED、在途的請求中止；reset()（換會話）也取消在途的暫定；之後定稿照常', async (t) => {
  const s = setup(t, { env: { FAKE_LLAMA_SLOW_MS: '3000' }, limits: { requestTimeoutMs: 5000 } });
  await s.ready();
  const c1 = new AbortController();
  const p1 = ti(s.m, 'QZSLOW一', { signal: c1.signal });
  await until(() => s.completions().length === 1, '在途');
  const c2 = new AbortController();
  const p2 = ti(s.m, '二', { signal: c2.signal });   // 1 格：排隊中
  await sleep(20);
  let t0 = Date.now();
  c2.abort('CANCELLED');
  assert.equal(await codeOf(p2), 'CANCELLED');
  c1.abort('CANCELLED');
  assert.equal(await codeOf(p1), 'CANCELLED');
  assert.ok(Date.now() - t0 < 1000);
  assert.equal(s.completions().length, 1, '排隊中被取消的沒送');
  const p3 = ti(s.m, 'QZSLOW三');
  await until(() => s.completions().length === 2, '在途 2');
  t0 = Date.now();
  s.m.reset();
  assert.equal(await codeOf(p3), 'CANCELLED');
  assert.ok(Date.now() - t0 < 1000);
  const aborted = new AbortController();
  aborted.abort('CANCELLED');
  assert.equal(await codeOf(ti(s.m, '四', { signal: aborted.signal })), 'CANCELLED', '已中止的 signal：不送');
  assert.equal((await tr(s.m, '定稿')).dst, '譯:定稿');
});

test('暫定翻譯：前置過濾同定稿——語氣詞 skip noise、原文語言＝目標語言 skip target-lang（zh→zh-TW 照送）、目標語言不支援 PLAMO_LANG_UNSUPPORTED、還沒就緒 PLAMO_NOT_READY；這些都不送模型', async (t) => {
  const s = setup(t);
  assert.equal(await codeOf(ti(s.m, '暫定')), 'PLAMO_NOT_READY');
  await s.ready();
  assert.deepEqual(await ti(s.m, 'えっ'), { dst: '', skip: true, reason: 'noise', ms: 0 });
  assert.deepEqual(await ti(s.m, 'hello', { srcLang: 'en', targetLang: 'en' }), { dst: '', skip: true, reason: 'target-lang', ms: 0 });
  assert.equal(await codeOf(ti(s.m, 'x', { targetLang: 'fr' })), 'PLAMO_LANG_UNSUPPORTED');
  assert.equal(s.completions().length, 0);
  assert.equal((await ti(s.m, '大家好', { srcLang: 'zh' })).dst, '譯:大家好');
});

// ---------------------------------------------------------------------------
// 譯文檢查接進推論層（plans/imt-lite-plamo-quality.md 包 2）
// ---------------------------------------------------------------------------

test('譯文檢查：有上下文時判壞（殘留平假名）→ 不帶上下文重試一次、重試成功 → retried:true、共 2 次推論；log 記 event=plamo-invalid（只記理由，不含原文譯文）', async (t) => {
  const s = setup(t);
  await s.ready();
  await tr(s.m, '前の文');
  const r = await tr(s.m, 'QZKANACTXこれはテストです');
  assert.deepEqual([r.dst, r.retried], ['譯:已翻好', true]);
  const c = s.completions();
  assert.equal(c.length, 3, '前一句 1 次＋這句 2 次');
  assert.ok(c[1].prompt.includes('前の文') && !c[2].prompt.includes('前の文'), '重試那次不帶上下文');
  const inv = s.logs.find((l) => l.includes('event=plamo-invalid'));
  assert.ok(inv && inv.includes('reason=kana') && inv.includes('caller=live') && inv.includes('withContext=true') && inv.includes('stage=first'), inv);
  assert.ok(!s.logs.some((l) => l.includes('これはテスト') || l.includes('日本語のまま')), 'log 不含原文、譯文');
});

test('譯文檢查：沒帶上下文時判壞 → 只推論 1 次（temperature 0 再送一次多半同一個結果）、丟 PLAMO_INVALID、retried:false', async (t) => {
  const s = setup(t);
  await s.ready();
  const err = await tr(s.m, 'QZKANAこれはテストです').then(() => null, (e) => e);
  assert.equal(err && err.code, 'PLAMO_INVALID');
  assert.equal(err.retried, false);
  assert.equal(err.reason, 'kana');
  assert.equal(s.completions().length, 1);
  assert.ok(s.logs.some((l) => l.includes('event=plamo-invalid reason=kana') && l.includes('withContext=false') && l.includes('stage=first')));
});

test('譯文檢查：有上下文、重試後仍壞 → 共 2 次推論後丟 PLAMO_INVALID（retried:true、log 有 stage=retry）；判壞的那句不進上下文（下一句的提示沒有它）', async (t) => {
  const s = setup(t);
  await s.ready();
  await tr(s.m, '前の文');
  const err = await tr(s.m, 'QZKANAこれはテストです').then(() => null, (e) => e);
  assert.equal(err && err.code, 'PLAMO_INVALID');
  assert.equal(err.retried, true);
  assert.equal(s.completions().length, 3);
  assert.ok(s.logs.some((l) => l.includes('event=plamo-invalid reason=kana') && l.includes('stage=retry')));
  await tr(s.m, '次の文');
  const last = s.completions().at(-1).prompt;
  assert.ok(last.includes('<|plamo:msg|>前の文') && !last.includes('QZKANA'), '判壞的那對不進 recent');
});

test('譯文檢查：照抄（QZCOPY）、亂碼（QZFFFD）、重複（QZREP）在沒有上下文時各丟 PLAMO_INVALID、各 1 次推論', async (t) => {
  const s = setup(t);
  await s.ready();
  for (const [text, reason] of [['QZCOPYこれはテストです', 'copy'], ['QZFFFDいいよ', 'garbage'], ['QZREPいいね', 'repeat']]) {
    s.m.reset();
    const before = s.completions().length;
    const err = await tr(s.m, text).then(() => null, (e) => e);
    assert.deepEqual([err && err.code, err && err.reason], ['PLAMO_INVALID', reason], text);
    assert.equal(s.completions().length - before, 1, text);
  }
});

test('譯文檢查：暫定翻譯判壞（QZFFFD）→ 只 1 次、丟 PLAMO_INVALID（不重試）', async (t) => {
  const s = setup(t);
  await s.ready();
  await tr(s.m, '前の文');
  const before = s.completions().length;
  const err = await ti(s.m, 'QZFFFDいいよ').then(() => null, (e) => e);
  assert.equal(err && err.code, 'PLAMO_INVALID');
  assert.equal(s.completions().length - before, 1);
});

// ---------------------------------------------------------------------------
// 上下文過濾（plans/imt-lite-plamo-quality.md 包 4）。原文用片假名寫：假替身的回聲譯文才不會被譯文檢查判壞
// ---------------------------------------------------------------------------

test('上下文過濾：前一句譯文＝原文（照抄、但通過檢查：只有片假名）→ 下一句的提示不帶那一對', async (t) => {
  const s = setup(t);
  await s.ready();
  const r = await tr(s.m, 'QZCOPYホロライブ');
  assert.equal(r.dst, 'QZCOPYホロライブ', '照抄但通過檢查（只記 watch）');
  await tr(s.m, '次ノ文');
  const last = s.completions().at(-1).prompt;
  assert.ok(!last.includes('QZCOPYホロライブ'), '照抄的那一對不進提示');
  assert.ok(s.logs.some((l) => l.includes('event=plamo-check watch=copy-latin caller=live')));
});

test('上下文過濾：連續兩句近似重複（只差語尾）→ 第二句的提示不帶第一句；短句（不到 8 字）的問答照帶', async (t) => {
  const s = setup(t);
  await s.ready();
  await tr(s.m, '逃ゲテシマイマス');
  await tr(s.m, '逃ゲテシマイマシタ');
  assert.ok(!s.completions().at(-1).prompt.includes('<|plamo:msg|>逃ゲテシマイマス<'), '近似重複的舊句不帶');
  s.m.reset();
  await tr(s.m, 'デキマシタカ？');
  await tr(s.m, 'デキマシタ。');
  assert.ok(s.completions().at(-1).prompt.includes('<|plamo:msg|>デキマシタカ？'), '短問短答照帶');
});

test('上下文過濾：過濾掉一對之後不往更舊的補（先取最後 2 對再過濾）；暫定翻譯讀的上下文也過濾', async (t) => {
  const s = setup(t);
  await s.ready();
  await tr(s.m, '最初ノ文');
  await tr(s.m, '二番目ノ文');
  await tr(s.m, 'QZCOPYホロライブ');
  await tr(s.m, '次ノ文');
  const last = s.completions().at(-1).prompt;
  assert.ok(last.includes('<|plamo:msg|>二番目ノ文') && !last.includes('QZCOPYホロライブ') && !last.includes('最初ノ文'), '最後 2 對＝[二番目, 照抄] → 拿掉照抄、不補「最初」');
  await tr(s.m, 'QZCOPYホロライブ');
  await ti(s.m, '暫定ノ文');
  assert.ok(!s.completions().at(-1).prompt.includes('QZCOPYホロライブ'), '暫定也不帶照抄的那一對');
});

// ---------------------------------------------------------------------------
// 暫定沿用（plans/imt-lite-plamo-quality.md 包 5、修訂 1 R1）
// ---------------------------------------------------------------------------

test('暫定沿用：暫定 X 翻成功 → 定稿 X 不送 /completion、回 reused:true、ms 0；recent 照常推進（下一句的提示帶 X 這一對）', async (t) => {
  const s = setup(t);
  await s.ready();
  await tr(s.m, '前ノ文');
  const it = await ti(s.m, '沿用スル文');
  assert.equal(it.dst, '譯:沿用スル文');
  const before = s.completions().length;
  const r = await tr(s.m, '沿用スル文');
  assert.deepEqual([r.dst, r.skip, r.ms, r.retried, r.reused], ['譯:沿用スル文', false, 0, false, true]);
  assert.equal(s.completions().length, before, '沒有送 /completion');
  await tr(s.m, '次ノ文');
  const last = s.completions().at(-1).prompt;
  assert.ok(last.includes('<|plamo:msg|>沿用スル文') && last.includes('<|plamo:msg|>譯:沿用スル文'), 'recent 照常推進');
  // 沿用過一次就失效（recent 推進了）：同一句再來一次照常推論
  const n = s.completions().length;
  const again = await tr(s.m, '沿用スル文');
  assert.ok(!again.reused);
  assert.equal(s.completions().length, n + 1);
});

test('暫定沿用：原文差一個字、暫定之後另一句定稿推進了上下文、詞彙表命中改變、reset() 之後 → 都照常推論', async (t) => {
  const s = setup(t);
  await s.ready();
  const run = async (label, between, finalText = '沿用スル文') => {
    await ti(s.m, '沿用スル文');
    await between();
    const before = s.completions().length;
    const r = await tr(s.m, finalText);
    assert.ok(!r.reused, label);
    assert.ok(s.completions().length > before, `${label}：有推論`);
  };
  await run('原文差一個字', async () => {}, '沿用スル文。。x');
  await run('另一句定稿推進了上下文', async () => { await tr(s.m, '別ノ文'); });
  await run('詞彙表命中改變', async () => { s.cfg.current = deepMerge(s.cfg.current, { live: { plamoGlossary: [{ source: '沿用', target: '沿用X' }] } }); });
  await run('reset 之後', async () => { s.m.reset(); });
});

test('暫定沿用：換了模型（modelPath 不同）→ 照常推論', async (t) => {
  const avail = { serverFound: true, modelFound: true, modelPath: 'm1' };
  const s = setup(t, { avail });
  await s.ready();
  await ti(s.m, '沿用スル文');
  avail.modelPath = 'm2';
  s.m.stop('model-switch');
  await s.ready();
  const before = s.completions().length;
  const r = await tr(s.m, '沿用スル文');
  assert.ok(!r.reused);
  assert.equal(s.completions().length, before + 1);
});

test('暫定沿用：暫定被 signal 取消、逾時、截斷 → 不留結果，定稿照常推論', async (t) => {
  const s = setup(t, { env: { FAKE_LLAMA_SLOW_MS: '400' }, limits: { requestTimeoutMs: 3000 } });
  await s.ready();
  const c = new AbortController();
  const p = ti(s.m, 'QZSLOW取消', { signal: c.signal });
  await until(() => s.completions().length === 1, '在途');
  c.abort('CANCELLED');
  assert.equal(await codeOf(p), 'CANCELLED');
  let r = await tr(s.m, 'QZSLOW取消');
  assert.ok(!r.reused);
  assert.equal(s.completions().length, 2);
  // 逾時：暫定的期限是 min(每句期限, 2000)；把慢的設成 2500 才會逾時（定稿期限 3000 來得及）
  const s2 = setup(t, { env: { FAKE_LLAMA_SLOW_MS: '2500' }, limits: { requestTimeoutMs: 3000 } });
  await s2.ready();
  assert.equal(await codeOf(ti(s2.m, 'QZSLOW逾時')), 'PLAMO_TIMEOUT');
  r = await tr(s2.m, 'QZSLOW逾時');
  assert.ok(!r.reused);
  assert.equal(s2.completions().length, 2);
  assert.equal(await codeOf(ti(s.m, 'QZLIMIT截斷')), 'PLAMO_TRUNCATED');
  const before = s.completions().length;
  assert.equal(await codeOf(tr(s.m, 'QZLIMIT截斷')), 'PLAMO_TRUNCATED');
  assert.ok(s.completions().length > before, '定稿照常推論');
});

test('暫定沿用：暫定通過檢查（Whisper 判 zh，殘留平假名不算）、定稿的 srcLang 是 ja 讓檢查不過 → 不沿用、照常推論', async (t) => {
  const s = setup(t);
  await s.ready();
  const it = await ti(s.m, 'QZKANAこれはテストです', { srcLang: 'zh' });
  assert.equal(it.dst, '譯:これはまだ日本語のままです');
  const before = s.completions().length;
  const err = await tr(s.m, 'QZKANAこれはテストです', { srcLang: 'ja' }).then(() => null, (e) => e);
  assert.equal(err && err.code, 'PLAMO_INVALID');
  assert.equal(s.completions().length, before + 1, '照常推論（再被檢查擋下）');
});

test('修訂 1 R1：暫定 A 推論中、另一句定稿 B 先完成並推進上下文 → A 完成後，原文相同的定稿 A 不沿用（上下文版本在取上下文時就記下）；對照組：中間沒有別的定稿 → 沿用', async (t) => {
  const s = setup(t, { np: 2, env: { FAKE_LLAMA_SLOW_MS: '400' }, limits: { requestTimeoutMs: 3000 } });
  await s.ready();
  await until(() => s.m.slots() === 2, '兩格');
  const a = ti(s.m, 'QZSLOW甲ノ文');
  await until(() => s.completions().length === 1, 'A 在途');
  const b = await tr(s.m, '乙ノ文');
  assert.equal(b.dst, '譯:乙ノ文', 'B 先完成（另一格）');
  assert.equal((await a).dst, '譯:QZSLOW甲ノ文');
  const before = s.completions().length;
  const r = await tr(s.m, 'QZSLOW甲ノ文');
  assert.ok(!r.reused, '用舊上下文翻的暫定不沿用');
  assert.equal(s.completions().length, before + 1);
  // 對照組
  const a2 = await ti(s.m, 'QZSLOW丙ノ文');
  assert.equal(a2.dst, '譯:QZSLOW丙ノ文');
  const n = s.completions().length;
  const r2 = await tr(s.m, 'QZSLOW丙ノ文');
  assert.equal(r2.reused, true);
  assert.equal(s.completions().length, n);
});

test('譯文檢查：直播 srcLang 傳進檢查——Whisper 判 zh 的句子（zh→zh-TW 照送）殘留平假名不算 K', async (t) => {
  const s = setup(t);
  await s.ready();
  const r = await tr(s.m, 'QZKANAこれはテストです', { srcLang: 'zh' });
  assert.equal(r.dst, '譯:これはまだ日本語のままです');
});
