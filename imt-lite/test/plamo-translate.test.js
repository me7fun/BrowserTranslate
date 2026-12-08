'use strict';
// plamo-translate.js：網頁、反白、輸入框、影片字幕共用的 PLaMo 翻譯層（plans/imt-lite-plamo-all.md 修訂 3–5、8）。
// 純函式（切句、接回、輸出上限、詞彙表指紋）＋用假 llama-server 跑的整條路（等就緒、切句送、明確失敗、整個請求的期限）。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const {
  splitForPlamo, joinPieces, nPredictFor, glossaryFingerprint, createPlamoTranslator, CALLER_LIMITS, PLAMO_PUBLIC, httpError, publicCode,
} = require('../plamo-translate');
const { createPlamoManager } = require('../live-plamo');
const { createPlamoHost } = require('../plamo-host');
const { defaultConfig, deepMerge } = require('../config');

const FAKE = path.join(__dirname, 'fixtures', 'fake-llama-server.js');
let root;
test.before(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'imt-lite-plamo-tr-')); });
test.after(() => { fs.rmSync(root, { recursive: true, force: true }); });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function fastKill(child) {
  if (child.exitCode === null && child.signalCode === null) {
    const closed = new Promise((r) => child.once('close', r));
    try { child.kill(); } catch { /* ignore */ }
    await Promise.race([closed, sleep(3000)]);
  }
  return { clean: true };
}
const codeOf = (p) => p.then(() => 'OK', (e) => e.code);

// ---------------------------------------------------------------------------
// 純函式
// ---------------------------------------------------------------------------

test('修訂 4 切句：不超過上限原樣一段；超過依換行、句末標點（英文句號後要有空白）切、合併到不超過上限；所有字都在（不靜默截斷）', () => {
  assert.deepEqual(splitForPlamo('短い文。', 400), [{ text: '短い文。', sep: '' }]);
  const ja = `${'あ'.repeat(150)}。${'い'.repeat(150)}。${'う'.repeat(150)}。`;
  const p = splitForPlamo(ja, 320);
  assert.deepEqual(p.map((x) => x.text.length), [302, 151]);
  assert.equal(p.map((x) => x.text + x.sep).join(''), ja, '接起來與原文相同');
  const en = `${'Hello world. '.repeat(40)}End`;
  const q = splitForPlamo(en, 100);
  assert.ok(q.every((x) => x.text.length <= 100));
  assert.equal(q.map((x) => x.text + x.sep).join(''), en);
  assert.ok(q.every((x, i) => i === q.length - 1 || x.sep === ' '), '英文句與句之間的空白當 sep');
  const lines = `${'一'.repeat(250)}\n${'二'.repeat(250)}\n\n${'三'.repeat(10)}`;
  const r = splitForPlamo(lines, 300);
  assert.deepEqual(r.map((x) => [x.text.length, x.sep]), [[250, '\n'], [262, '']], '放得下就合併（段內的換行原樣送）');
  assert.equal(r.map((x) => x.text + x.sep).join(''), lines);
  // 沒有任何標點的一長串：先找逗號／空白，沒有才硬切（不切開代理對）
  const longNoPunct = '字'.repeat(1000);
  const h = splitForPlamo(longNoPunct, 400);
  assert.deepEqual(h.map((x) => x.text.length), [400, 400, 200]);
  const emoji = `${'a'.repeat(399)}😀${'b'.repeat(10)}`;
  const e = splitForPlamo(emoji, 400);
  assert.equal(e[0].text.length, 399, '不切開代理對');
  assert.equal(e.map((x) => x.text).join(''), emoji);
  const comma = `${'あ'.repeat(300)}、${'い'.repeat(300)}`;
  assert.deepEqual(splitForPlamo(comma, 400).map((x) => x.text.length), [301, 300], '依逗號切');
});

test('修訂 4 接回與輸出上限：照原文的空白接；原文沒空白而目標是 en／ko → 補空格；n_predict＝字數×2＋64，夾在 128 與呼叫端上限之間', () => {
  const pieces = [{ text: 'a', sep: '\n' }, { text: 'b', sep: '' }, { text: 'c', sep: '' }];
  assert.equal(joinPieces(pieces, ['A', 'B', 'C'], 'zh-TW'), 'A\nBC');
  assert.equal(joinPieces(pieces, ['A', 'B', 'C'], 'en'), 'A\nB C');
  assert.equal(nPredictFor(10, 1536), 128);
  assert.equal(nPredictFor(400, 1536), 864);
  assert.equal(nPredictFor(5000, 1024), 1024);
  assert.deepEqual(Object.keys(CALLER_LIMITS).sort(), ['input', 'selection', 'subtitles', 'webpage'], '各呼叫端各自的上限');
});

test('修訂 8 詞彙表指紋：使用者詞彙表改了就不同；預設相同；16 位十六進位', () => {
  const a = glossaryFingerprint(defaultConfig());
  assert.match(a, /^[0-9a-f]{16}$/);
  assert.equal(glossaryFingerprint(defaultConfig()), a);
  const b = glossaryFingerprint(deepMerge(defaultConfig(), { live: { plamoGlossary: [{ source: 'エイム', target: '瞄準' }] } }));
  assert.notEqual(a, b);
  // 決策 a：非直播功能只套使用者詞彙表 → 指紋只算使用者詞彙表（內建詞彙表改版不影響這些功能的快取）
  const userOnly = (list) => require('node:crypto').createHash('sha256').update(JSON.stringify({ user: list.map((g) => [g.source, g.target]) })).digest('hex').slice(0, 16);
  assert.equal(a, userOnly([]));
  assert.equal(b, userOnly([{ source: 'エイム', target: '瞄準' }]));
});

test('對外錯誤：PLaMo 的代碼都有 HTTP 狀態（缺檔／載入失敗／崩潰／未就緒 503、翻不完整 502）；PLAMO_TIMEOUT 對外是 TIMEOUT；影片字幕的錯誤帶 status、CANCELLED 不帶', () => {
  for (const c of ['PLAMO_MISSING', 'PLAMO_LOAD_FAILED', 'PLAMO_CRASHED', 'PLAMO_NOT_READY']) assert.equal(PLAMO_PUBLIC[c][0], 503, c);
  assert.equal(PLAMO_PUBLIC.PLAMO_TRUNCATED[0], 502);
  assert.equal(publicCode({ code: 'PLAMO_TIMEOUT' }), 'TIMEOUT');
  assert.deepEqual([httpError({ code: 'PLAMO_MISSING' }).status, httpError({ code: 'PLAMO_MISSING' }).code], [503, 'PLAMO_MISSING']);
  assert.deepEqual([httpError({ code: 'PLAMO_TIMEOUT' }).status, httpError({ code: 'PLAMO_TIMEOUT' }).code], [504, 'TIMEOUT']);
  assert.deepEqual([httpError({ code: 'QUEUE_FULL' }).status, httpError({ code: 'CANCELLED' }).status], [503, undefined]);
  assert.deepEqual([httpError(new Error('x')).status, httpError(new Error('x')).code], [500, 'INTERNAL_ERROR']);
});

// ---------------------------------------------------------------------------
// 整條路（假 llama-server）
// ---------------------------------------------------------------------------

function setup(t, { env = {}, cfgPatch = {}, avail = { serverFound: true, modelFound: true }, limits = {}, hostLimits = {} } = {}) {
  const dir = fs.mkdtempSync(path.join(root, 't-'));
  const logFile = path.join(dir, 'fake.log');
  const cfg = { current: deepMerge(defaultConfig(), { models: { webpage: 'plamo' }, ...cfgPatch }) };
  const logs = [];
  const log = { info: (s) => logs.push(String(s)), warn: (s) => logs.push(String(s)) };
  const manager = createPlamoManager({
    getConfig: () => cfg.current, log, env: { FAKE_LLAMA_LOG: logFile, ...env }, track: new Set(), killTree: fastKill,
    availability: () => avail,
    serverCommand: (c, port) => ({ command: process.execPath, args: [FAKE, '--host', '127.0.0.1', '--port', String(port)], checkExists: [] }),
    limits: { healthIntervalMs: 10 },
  });
  const host = createPlamoHost({ plamo: manager, getConfig: () => cfg.current, log, limits: { releaseMs: 200, ...hostLimits } });
  const tr = createPlamoTranslator({ manager, host, getConfig: () => cfg.current, log, limits });
  t.after(() => host.close());
  const rows = () => (fs.existsSync(logFile) ? fs.readFileSync(logFile, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
  return { manager, host, tr, cfg, logs, completions: () => rows().filter((r) => r.kind === 'completion') };
}

test('修訂 5 載入中的請求等就緒：行程還沒載入時開始的請求先等 ready 再送（不失敗）；缺檔 → PLAMO_MISSING、不靜默退回 Claude', async (t) => {
  const s = setup(t, { env: { FAKE_LLAMA_LOAD_MS: '300' } });
  s.host.sync('startup');
  assert.equal(s.manager.getStatus().state, 'loading');
  const sess = s.tr.begin({ caller: 'webpage', timeoutMs: 10000 });
  const r = await sess.translate('こんにちは', { targetLang: 'zh-TW' });
  sess.end();
  assert.equal(r.dst, '譯:こんにちは');
  const m = setup(t, { avail: { serverFound: true, modelFound: false } });
  m.host.sync('startup');
  const s2 = m.tr.begin({ caller: 'selection', timeoutMs: 10000 });
  assert.equal(await codeOf(s2.translate('x', { targetLang: 'zh-TW' })), 'PLAMO_MISSING');
  s2.end();
});

test('修訂 4 長文字先切句再分段送：每段不超過呼叫端上限、n_predict 依長度；後一段帶前一段當上下文；譯文照原文的換行接回', async (t) => {
  const s = setup(t);
  s.host.sync('startup');
  const text = `${'あ'.repeat(300)}。\n${'い'.repeat(300)}。`;
  const sess = s.tr.begin({ caller: 'webpage', timeoutMs: 10000 });
  const r = await sess.translate(text, { targetLang: 'zh-TW' });
  sess.end();
  const c = s.completions();
  assert.equal(c.length, 2);
  assert.equal(r.dst, `譯:${'あ'.repeat(300)}。\n譯:${'い'.repeat(300)}。`);
  assert.equal(r.pieces, 2);
  assert.deepEqual(c.map((x) => x.n_predict), [666, 666]);
  assert.ok(c[1].prompt.includes(`<|plamo:msg|>譯:${'あ'.repeat(300)}。`), '第二段帶第一段的原文＋譯文');
});

test('修訂 4 不靜默截斷：切完的一段仍被截斷（stop_type limit，重試也一樣）→ 明確失敗 PLAMO_TRUNCATED，不回半截', async (t) => {
  const s = setup(t, { env: { FAKE_LLAMA_LIMIT_CHARS: '50' }, limits: { callers: { selection: { maxChunkChars: 80 } } } });
  s.host.sync('startup');
  const sess = s.tr.begin({ caller: 'selection', timeoutMs: 10000 });
  assert.equal(await codeOf(sess.translate('字'.repeat(70), { targetLang: 'zh-TW' })), 'PLAMO_TRUNCATED');
  sess.end();
  assert.equal(s.completions().length, 2, '重試過一次');
  const ok = s.tr.begin({ caller: 'selection', timeoutMs: 10000 });
  assert.equal((await ok.translate('字'.repeat(40), { targetLang: 'zh-TW' })).dst, `譯:${'字'.repeat(40)}`);
  ok.end();
});

test('修訂 3 整個請求的期限：begin 的 timeoutMs 涵蓋等就緒＋排隊＋推論 → 到了 TIMEOUT；cancel() → CANCELLED；end() 釋放 hold 並在沒人選時開始倒數', async (t) => {
  const s = setup(t, { env: { FAKE_LLAMA_SLOW_MS: '3000' } });
  s.host.sync('startup');
  const sess = s.tr.begin({ caller: 'webpage', timeoutMs: 300 });
  const t0 = Date.now();
  assert.equal(await codeOf(sess.translate('QZSLOW', { targetLang: 'zh-TW' })), 'TIMEOUT');
  assert.ok(Date.now() - t0 < 1500);
  sess.end();
  const s2 = s.tr.begin({ caller: 'input', timeoutMs: 10000 });
  const p = codeOf(s2.translate('QZSLOW', { targetLang: 'en' }));
  await sleep(100);
  assert.equal(s.host.status().inUse, true, '請求中 hold 住');
  assert.equal(s2.cancel(), true);
  assert.equal(await p, 'CANCELLED');
  s2.end();
  assert.equal(s.host.status().inUse, false);
  // 全部改回 Claude 後 end() → touch → 倒數
  s.cfg.current = deepMerge(s.cfg.current, { models: { webpage: 'haiku' } });
  const s3 = s.tr.begin({ caller: 'webpage', timeoutMs: 10000 });
  await s3.translate('ok', { targetLang: 'zh-TW' }).catch(() => {});
  s3.end();
  assert.equal(s.host.status().state, 'releasing');
});

test('詞彙表（決策 a）：網頁／反白／輸入框／影片字幕只套使用者詞彙表，內建的直播用語不套；extraGlossary（影片字幕的人名對照表）優先', async (t) => {
  const s = setup(t, { cfgPatch: { live: { plamoGlossary: [{ source: 'エイム', target: '瞄準' }] } } });
  s.host.sync('startup');
  const sess = s.tr.begin({ caller: 'subtitles', timeoutMs: 10000 });
  await sess.translate('エイムとスパチャとタロウ', { targetLang: 'zh-TW', extraGlossary: [{ source: 'タロウ', target: '太郎' }, { source: 'エイム', target: '準心' }] });
  sess.end();
  const prompt = s.completions()[0].prompt;
  assert.ok(prompt.includes('<|plamo:index|>エイム<|plamo:item|>準心'), '人名對照表優先於使用者詞彙表');
  assert.ok(!prompt.includes('<|plamo:index|>スパチャ'), '內建直播詞彙表不套');
  assert.ok(prompt.includes('<|plamo:index|>タロウ<|plamo:item|>太郎'));
});

test('決策 a：「My boss said…」走網頁、反白、輸入框都不套 boss→頭目、broken→超OP；同一個行程的直播字幕照套內建詞彙表', async (t) => {
  const s = setup(t);
  s.host.sync('startup');
  for (const caller of ['webpage', 'selection', 'input']) {
    const sess = s.tr.begin({ caller, timeoutMs: 10000 });
    await sess.translate('My boss said the window is broken.', { targetLang: 'zh-TW' });
    sess.end();
  }
  for (const c of s.completions()) {
    assert.ok(!c.prompt.includes('<|plamo:tag|>glossary'), '一般功能沒有使用者詞彙表時不帶詞彙表');
    assert.ok(!c.prompt.includes('頭目') && !c.prompt.includes('超OP'));
  }
  await s.manager.translate({ text: 'The boss is broken', targetLang: 'zh-TW', srcLang: 'en' });
  const live = s.completions().at(-1).prompt;
  assert.ok(live.includes('<|plamo:index|>boss<|plamo:item|>頭目') && live.includes('<|plamo:index|>broken<|plamo:item|>超OP'), '直播字幕照套');
});
