'use strict';
// plamo-translate.js：網頁、反白、輸入框、影片字幕共用的 PLaMo 翻譯層（plans/imt-lite-plamo-all.md 修訂 3–5、8）。
// 純函式（切句、接回、輸出上限、詞彙表指紋）＋用假 llama-server 跑的整條路（等就緒、切句送、明確失敗、整個請求的期限）。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const {
  splitForPlamo, splitHtmlForPlamo, joinPieces, strayAngles, dropStrayAngles, nPredictFor, glossaryFingerprint, createPlamoTranslator, CALLER_LIMITS, PLAMO_PUBLIC, httpError, publicCode, isFatal,
} = require('../plamo-translate');
const { toHtml, fromHtml } = require('../google-html');
const { inlineOk } = require('../webpage');
const { createPlamoManager } = require('../live-plamo');
const { createPlamoHost } = require('../plamo-host');
const { defaultConfig, deepMerge } = require('../config');

const FAKE = path.join(__dirname, '..', 'test-fixtures', 'fake-llama-server.js');
let root;
test.before(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'yakuru-plamo-tr-')); });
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

test('接回時中日文目標不留多餘半形空白：sep 只有空白（半形、Tab、不換行、全形）且前一片結尾是中日文字或全形標點（含結尾 </a>）→ 不放；換行（含 U+2028／U+2029）照放；英數結尾照放；en／ko 照舊', () => {
  const two = (sep) => [{ text: 'x', sep }, { text: 'y', sep: '' }];
  for (const lang of ['zh-TW', 'zh-CN', 'ja']) {
    for (const tail of ['句子。', '真的！', '是嗎？', '「引用」', '待續…', '漢字', 'ひらがな', 'カタカナ', 'ラーメンー', '全形，', '全形）']) {
      assert.equal(joinPieces(two(' '), [tail, '下一句'], lang), `${tail}下一句`, `${lang} ${tail}`);
    }
    for (const sep of [' ', '  ', '\t', ' ', '　', ' 　']) assert.equal(joinPieces(two(sep), ['第一句。', '第二句。'], lang), '第一句。第二句。', `${lang} sep=${JSON.stringify(sep)}`);
    assert.equal(joinPieces(two(' '), ['<a i=1>連結。</a>', '下一句'], lang), '<a i=1>連結。</a>下一句', `${lang} 結尾 </a>`);
    assert.equal(joinPieces(two(' '), ['<a i=1>連結</a></a>', '下一句'], lang), '<a i=1>連結</a></a>下一句', `${lang} 連續結尾 </a>`);
    for (const sep of ['\n', '\r\n', ' \n', '\n ', ' ', ' ', '  ', '\v', '\f', '\r']) {
      assert.equal(joinPieces(two(sep), ['第一句。', '第二句。'], lang), `第一句。${sep}第二句。`, `${lang} 換行照放 ${JSON.stringify(sep)}`);
    }
    for (const tail of ['Python 3', 'API', 'docs.', 'ok!', 'say "hi"', '說了 “hi”', '<a i=1>docs</a>']) {
      assert.equal(joinPieces(two(' '), [tail, '下一句'], lang), `${tail} 下一句`, `${lang} 英數結尾照放：${tail}`);
    }
    assert.equal(joinPieces(two(''), ['第一句。', '第二句。'], lang), '第一句。第二句。', `${lang} 原文沒空白不補`);
  }
  for (const lang of ['en', 'ko']) {
    assert.equal(joinPieces(two(' '), ['第一句。', '第二句。'], lang), '第一句。 第二句。', `${lang} 照舊放空白`);
    assert.equal(joinPieces(two(''), ['A.', 'B.'], lang), 'A. B.', `${lang} 原文沒空白照舊補空格`);
    assert.equal(joinPieces(two('　'), ['。', 'x'], lang), '。　x', `${lang} 全形空白照放`);
  }
});

test('接回端到端（假推論層）：長英文段落翻成中文、切成好幾片，句號後不多半形空白；原文的換行照留', async () => {
  const zh = { 'First sentence goes here.': '第一句在這裡。', 'Second sentence goes here.': '第二句在這裡！', 'Third one is right here.': '第三句就在這裡', 'Fourth one ends it.': '第四句結束。' };
  const lane = { infer: async ({ text }) => ({ dst: zh[text] || `?${text}`, ms: 1, retried: false }), close() {} };
  const manager = { openLane: () => lane, availability: () => null };
  const host = { hold() {}, release() {}, touch() {}, waitReady: async () => {} };
  const tr = createPlamoTranslator({ manager, host, getConfig: () => defaultConfig(), log: { info() {}, warn() {} }, limits: { callers: { webpage: { maxChunkChars: 30 } } } });
  const src = 'First sentence goes here. Second sentence goes here.\nThird one is right here. Fourth one ends it.';
  assert.equal(splitForPlamo(src, 30).length, 4, '前提：切成四片');
  const sess = tr.begin({ caller: 'webpage', timeoutMs: 10000 });
  const r = await sess.translate(src, { targetLang: 'zh-TW' });
  const ja = await sess.translate(src, { targetLang: 'ja' });
  const en = await sess.translate(src, { targetLang: 'en' });
  sess.end();
  assert.equal(r.dst, '第一句在這裡。第二句在這裡！\n第三句就在這裡第四句結束。');
  assert.equal(ja.dst, r.dst, 'ja 目標同樣不留空白');
  assert.equal(en.dst, '第一句在這裡。 第二句在這裡！\n第三句就在這裡 第四句結束。', 'en 目標照舊');
});

// 一段 html 裡的 <a i=k>…</a> 是不是都成對、不巢狀
const pairsOk = (s) => {
  let open = false;
  for (const m of s.matchAll(/<a i=\d+>|<\/a>/g)) {
    if (m[0] === '</a>') { if (!open) return false; open = false; } else { if (open) return false; open = true; }
  }
  return !open;
};
const joined = (p) => p.map((x) => x.text + x.sep).join('');

test('行內重排 splitHtmlForPlamo：不超過上限原樣一片；超過時不從 <a i=k>…</a> 裡面切（連結文字裡的句點、問號、空白都不是切點），每片標籤成對、所有字都在', () => {
  assert.deepEqual(splitHtmlForPlamo('<a i=1>x</a> y', 400), [{ text: '<a i=1>x</a> y', sep: '' }]);
  // 連結文字裡有句末標點：照純文字的切法會切在標籤裡面，這裡不會
  const a = `${'Word '.repeat(12)}<a i=1>Dr. Smith</a> met <a i=2>What?</a> and <a i=3>あ。い</a> again. ${'More words here. '.repeat(6)}End`;
  assert.ok(!splitForPlamo(a, 100).every((x) => pairsOk(x.text)), '前提：照純文字切會切壞（這條測試才有意義）');
  const p = splitHtmlForPlamo(a, 100);
  assert.ok(p.length > 1);
  assert.ok(p.every((x) => x.text.length <= 100 && pairsOk(x.text)));
  assert.equal(joined(p), a);
  // 沒有句末標點的長句：只在標籤外的空白切，不切在連結文字的空白
  const soft = `${'a'.repeat(70)} <a i=1>${'b '.repeat(20)}</a> ${'c'.repeat(70)}`;
  const q = splitHtmlForPlamo(soft, 100);
  assert.deepEqual(q.map((x) => x.text), ['a'.repeat(70), `<a i=1>${'b '.repeat(20)}</a>`, 'c'.repeat(70)]);
  assert.equal(joined(q), soft);
  // 連結文字裡有 <br>：整對不切開
  const br = `${'あ'.repeat(60)}。<a i=1>first<br>second</a>${'い'.repeat(60)}。${'う'.repeat(30)}`;
  const r = splitHtmlForPlamo(br, 100);
  assert.ok(r.length > 1 && r.every((x) => pairsOk(x.text)));
  assert.ok(r.some((x) => x.text.includes('<a i=1>first<br>second</a>')));
  assert.equal(joined(r), br);
  // 標籤外的 <br>：不會被切成兩半、不會消失
  const br2 = `${'あ'.repeat(60)}。<br>${'い'.repeat(60)}。`;
  const s = splitHtmlForPlamo(br2, 100);
  assert.deepEqual(s.map((x) => x.text), [`${'あ'.repeat(60)}。`, `<br>${'い'.repeat(60)}。`]);
  // 代理對照舊不切開
  const emoji = `${'a'.repeat(99)}😀${'b'.repeat(20)}`;
  assert.equal(splitHtmlForPlamo(emoji, 100)[0].text.length, 99);
  assert.equal(joined(splitHtmlForPlamo(emoji, 100)), emoji);
});

// B18a（plans/yakuru-backlog-batch2.md）：英文維基 Teapot「歐洲」段的實際原文（⟦k⟧ 寫法；toHtml 後 433 字）
const TEAPOT_EU = 'When European potteries in Holland, Germany, and England began making tea wares, they initially imitated the Chinese ⟦1⟧boccaro⟦/1⟧ designs.⟦2⟧[17]⟦/2⟧ However, many English potteries decided not to risk money on the new material and continued manufacturing earthenware and stoneware pots; the famed ⟦3⟧creamware⟦/3⟧ services made in Staffordshire reached popularity in the second half of the 18th century.⟦4⟧[22]⟦/4⟧';

test('B18a splitHtmlForPlamo：像引用編號的連結緊接在句末標點後面 → 算句尾（切在引用之後、引用跟著前一句）；連續引用串起來；一般連結、數字連結、引號後的引用照舊', () => {
  const max = 400;
  // 1) Teapot 實際字串：切在 designs.[17] 之後，不再從 second half 中間切
  const tea = toHtml(TEAPOT_EU);
  assert.equal(tea.length, 433, '前提：toHtml 後 433 字');
  const t1 = splitHtmlForPlamo(tea, max);
  assert.equal(t1.length, 2, JSON.stringify(t1));
  assert.ok(t1[0].text.endsWith('designs.<a i=2>[17]</a>'), t1[0].text.slice(-40));
  assert.ok(t1[1].text.startsWith('However'), t1[1].text.slice(0, 40));
  assert.equal(joined(t1), tea, '接回去和原文逐字相同');
  // 2) 連續引用：切點在最後一個引用之後
  const pre = 'Plain words go here ';
  const two = `${pre}they imitated designs.<a i=2>[17]</a><a i=3>[18]</a> However ${'more words follow on '.repeat(5)}end`;
  const t2 = splitHtmlForPlamo(two, 100);
  assert.ok(t2[0].text.endsWith('designs.<a i=2>[17]</a><a i=3>[18]</a>'), JSON.stringify(t2.map((x) => x.text)));
  assert.ok(t2[1].text.startsWith('However'), JSON.stringify(t2.map((x) => x.text)));
  assert.equal(joined(t2), two);
  // 3) 日文：句號後接一般連結 → 照舊切在連結前面（連結不被扯到前一片）
  const ja = `${'あ'.repeat(90)}。<a i=1>徳川家康</a>は${'い'.repeat(30)}。`;
  const t3 = splitHtmlForPlamo(ja, 100);
  assert.deepEqual(t3.map((x) => x.text), [`${'あ'.repeat(90)}。`, `<a i=1>徳川家康</a>は${'い'.repeat(30)}。`]);
  // 4) 日文引用：句號後接 [3] → 切在 [3]</a> 之後
  const jaCite = `${'あ'.repeat(80)}である。<a i=1>[3]</a>次の文${'う'.repeat(30)}。`;
  const t4 = splitHtmlForPlamo(jaCite, 100);
  assert.deepEqual(t4.map((x) => x.text), [`${'あ'.repeat(80)}である。<a i=1>[3]</a>`, `次の文${'う'.repeat(30)}。`]);
  // 5) see vol.12：連結文字 12 不像引用編號 → 不新增切點（和舊遮法一樣）
  const vol = `${'Some words here '.repeat(4)}see vol.<a i=1>12</a> of the series and ${'other words '.repeat(6)}end`;
  const t5 = splitHtmlForPlamo(vol, 100);
  assert.deepEqual(t5, splitHtmlForPlamo(vol, 100, { citeAsEnd: false }));
  assert.ok(!t5.some((x) => x.text.endsWith('<a i=1>12</a>')), JSON.stringify(t5.map((x) => x.text)));
  // 7) 這次不涵蓋：句號和引用之間夾右引號 → 照舊不在引用後面切
  const quote = `${pre}they imitated "designs."<a i=2>[17]</a> However ${'more words follow on '.repeat(5)}end`;
  const t7 = splitHtmlForPlamo(quote, 100);
  assert.deepEqual(t7, splitHtmlForPlamo(quote, 100, { citeAsEnd: false }));
  assert.ok(!t7.some((x) => x.text.endsWith('[17]</a>')), JSON.stringify(t7.map((x) => x.text)));
  // 8) 舊遮法（只給快取重翻規則用）：Teapot 照舊在 second half 切
  const t8 = splitHtmlForPlamo(tea, max, { citeAsEnd: false });
  assert.equal(t8.length, 2);
  assert.ok(t8[0].text.endsWith('in the second half'), t8[0].text.slice(-40));
  assert.ok(t8[1].text.startsWith('of the 18th century.'), t8[1].text);
  assert.equal(joined(t8), tea);
});

test('行內重排 splitHtmlForPlamo：只能硬切、切點落在標籤、<br>、實體裡面時 → 退到那個成分的開頭再切（其他地方照常切）；單一成分本身比上限長 → 只有它自己那一片超過上限', () => {
  const texts = (html) => splitHtmlForPlamo(html, 100).map((x) => x.text);
  const two = `<a i=1>${'p '.repeat(30)}</a><a i=2>${'q '.repeat(30)}</a>`;
  assert.deepEqual(texts(two), [`<a i=1>${'p '.repeat(30)}</a>`, `<a i=2>${'q '.repeat(30)}</a>`], '相鄰兩個長連結（裡面的空白被遮住）：從兩個連結之間切');
  assert.deepEqual(texts(`${'a'.repeat(97)}&amp;${'b'.repeat(50)}`), ['a'.repeat(97), `&amp;${'b'.repeat(50)}`], '不切開 &amp;');
  assert.deepEqual(texts(`${'あ'.repeat(98)}<br>${'い'.repeat(50)}`), ['あ'.repeat(98), `<br>${'い'.repeat(50)}`], '不切開 <br>');
  assert.deepEqual(texts(`${'a'.repeat(96)}&#x1F600;${'b'.repeat(50)}`), ['a'.repeat(96), `&#x1F600;${'b'.repeat(50)}`], '不切開數字實體');
  // 單一連結比上限長：它自己一片（超過上限），前後照常切；後面的空白當 sep
  const big = `<a i=1>${'z'.repeat(150)}</a>`;
  assert.deepEqual(splitHtmlForPlamo(`${big} tail. More.`, 100), [{ text: big, sep: ' ' }, { text: 'tail. More.', sep: '' }]);
  const mid = `${'あ'.repeat(90)}${big}${'い'.repeat(90)}`;
  assert.deepEqual(texts(mid), ['あ'.repeat(90), big, 'い'.repeat(90)]);
  // 沒有空白的長段落、切點剛好落在短連結裡：只有那個切點往前退，其餘照樣切成不超過上限的片（不會整段一次送）
  const long = `${'字'.repeat(395)}<a i=1>乙</a>${'文'.repeat(2000)}`;
  const p = splitHtmlForPlamo(long, 400);
  assert.equal(joined(p), long);
  assert.ok(p.length >= 6 && p.every((x) => x.text.length <= 400 && pairsOk(x.text)), JSON.stringify(p.map((x) => x.text.length)));
  assert.equal(p[0].text, '字'.repeat(395));
  for (const html of [two, mid, long]) assert.equal(joined(splitHtmlForPlamo(html, 100)), html);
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
  const r = await sess.translate('コンニチハ', { targetLang: 'zh-TW' });   // 片假名：假替身的回聲譯文不會被譯文檢查判壞
  sess.end();
  assert.equal(r.dst, '譯:コンニチハ');
  const m = setup(t, { avail: { serverFound: true, modelFound: false } });
  m.host.sync('startup');
  const s2 = m.tr.begin({ caller: 'selection', timeoutMs: 10000 });
  assert.equal(await codeOf(s2.translate('x', { targetLang: 'zh-TW' })), 'PLAMO_MISSING');
  s2.end();
});

test('修訂 4 長文字先切句再分段送：每段不超過呼叫端上限、n_predict 依長度；後一段帶前一段當上下文；譯文照原文的換行接回', async (t) => {
  const s = setup(t);
  s.host.sync('startup');
  // 片假名：平假名的話假替身的回聲譯文會被譯文檢查判成殘留平假名（這則測切片）
  const text = `${'ア'.repeat(300)}。\n${'イ'.repeat(300)}。`;
  const sess = s.tr.begin({ caller: 'webpage', timeoutMs: 10000 });
  const r = await sess.translate(text, { targetLang: 'zh-TW' });
  sess.end();
  const c = s.completions();
  assert.equal(c.length, 2);
  assert.equal(r.dst, `譯:${'ア'.repeat(300)}。\n譯:${'イ'.repeat(300)}。`);
  assert.equal(r.pieces, 2);
  assert.deepEqual(c.map((x) => x.n_predict), [666, 666]);
  assert.ok(c[1].prompt.includes(`<|plamo:msg|>譯:${'ア'.repeat(300)}。`), '第二段帶第一段的原文＋譯文');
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

// ---------------------------------------------------------------------------
// 行內重排（html 模式；plans/imt-lite-plamo-inline.md）
// ---------------------------------------------------------------------------

// 提示裡最後一段 input（這一次要翻的原文）
const lastInputOf = (prompt) => {
  const k = '<|plamo:tag|>input<|plamo:msg|>';
  const rest = prompt.slice(prompt.lastIndexOf(k) + k.length);
  const j = rest.indexOf('<|plamo:tag|>');
  return j === -1 ? rest : rest.slice(0, j);
};

test('行內重排 html 模式（假 llama-server）：超過上限的段落逐片送，每次送出的原文標籤成對、標籤與 &amp; 逐字不變；接回後 fromHtml＋inlineOk 合格', async (t) => {
  const s = setup(t, { limits: { callers: { webpage: { maxChunkChars: 100 } } } });
  s.host.sync('startup');
  const M = (n, x) => `⟦${n}⟧${x}⟦/${n}⟧`;
  const src = `${'Word '.repeat(12)}${M(1, 'Dr. Smith')} met ${M(2, 'R&D')} staff. ${'More words here. '.repeat(6)}${M(3, 'End')}`;
  const html = toHtml(src);
  const pieces = splitHtmlForPlamo(html, 100);
  assert.ok(pieces.length > 1);
  const sess = s.tr.begin({ caller: 'webpage', timeoutMs: 10000 });
  const r = await sess.translate(html, { targetLang: 'zh-TW', html: true });
  sess.end();
  const inputs = s.completions().map((c) => lastInputOf(c.prompt));
  assert.deepEqual(inputs, pieces.map((x) => x.text), '送出的原文＝切好的每一片（推論層不改標籤、不改實體）');
  assert.ok(inputs.every(pairsOk));
  assert.ok(inputs.some((x) => x.includes('<a i=1>Dr. Smith</a>')) && inputs.some((x) => x.includes('<a i=2>R&amp;D</a>')));
  assert.equal(r.dst, joinPieces(pieces, pieces.map((x) => `譯:${x.text}`), 'zh-TW'));
  assert.equal(r.pieces, pieces.length);
  const back = fromHtml(r.dst, 'zh-TW', src);
  assert.ok(back.includes(M(2, 'R&D')), '實體解回來');
  assert.equal(inlineOk(src, back, 3), true);
});

test('行內重排 html 模式的詞彙表：比對用去掉標籤、解開實體的文字（AT&T 命中、<br> 不會讓「br」命中）；不帶 html 時照舊用原字串比對', async (t) => {
  const s = setup(t, { cfgPatch: { live: { plamoGlossary: [{ source: 'AT&T', target: '美國電話電報' }, { source: 'br', target: '不該出現' }] } } });
  s.host.sync('startup');
  const sess = s.tr.begin({ caller: 'webpage', timeoutMs: 10000 });
  await sess.translate('<a i=1>AT&amp;T</a> rocks<br>ok <a i=2>now</a>', { targetLang: 'zh-TW', html: true });
  await sess.translate('AT&amp;T and <br> as plain text', { targetLang: 'zh-TW' });
  sess.end();
  const [h, plain] = s.completions().map((c) => c.prompt);
  assert.ok(h.includes('<|plamo:index|>AT&T<|plamo:item|>美國電話電報'));
  assert.ok(!h.includes('不該出現'));
  assert.ok(!plain.includes('美國電話電報') && plain.includes('<|plamo:index|>br<|plamo:item|>不該出現'), '純文字模式照舊');
});

// 假的推論層：infer 回 reply(那一片原文, 第幾片)
function fakeTranslator(reply, max = 60) {
  const seen = [];
  const manager = {
    availability: () => ({ modelPath: 'QZM' }),
    openLane: () => ({ infer: async ({ text }) => { seen.push(text); return { dst: reply(text, seen.length), ms: 1, retried: false }; }, close() {}, promote() {} }),
  };
  const host = { hold() {}, release() {}, touch() {}, waitReady: async () => {} };
  const tr = createPlamoTranslator({ manager, host, getConfig: () => defaultConfig(), log: { info() {}, warn() {} }, limits: { callers: { webpage: { maxChunkChars: max } } } });
  const run = async (text, opts) => {
    const sess = tr.begin({ caller: 'webpage', timeoutMs: 10000 });
    try { return await sess.translate(text, { targetLang: 'zh-TW', ...opts }); } finally { sess.end(); }
  };
  return { run, seen };
}

test('行內重排 html 模式逐片驗標籤：某一片譯文的 <a i=k> 編號和那一片原文不同（第一片把 1 寫成 2、第二片把 2 寫成 1，整段看各一次）→ PLAMO_TAGS（不是致命錯誤）；不帶 html 不檢查', async () => {
  const html = `${'あ'.repeat(40)}<a i=1>甲</a>。${'い'.repeat(40)}<a i=2>乙</a>。`;
  assert.equal(splitHtmlForPlamo(html, 60).length, 2);
  const swap = (x) => x.replace(/i=(\d)/, (m, d) => `i=${3 - Number(d)}`);
  const bad = fakeTranslator(swap);
  assert.equal(await codeOf(bad.run(html, { html: true })), 'PLAMO_TAGS');
  assert.equal(bad.seen.length, 1, '第一片不合格就停，不再送下一片');
  assert.equal(isFatal({ code: 'PLAMO_TAGS' }), false);
  // 每片各自合格（片內調換先後可以）→ 照常接回
  const ok = fakeTranslator((x) => x);
  assert.equal((await ok.run(html, { html: true })).dst, html);
  // 不帶 html：同樣的輸出照舊原樣回（純文字、marks 路徑不受影響）
  const plain = fakeTranslator(swap);
  assert.equal((await plain.run(html, {})).dst, swap(`${'あ'.repeat(40)}<a i=1>甲</a>。`) + swap(`${'い'.repeat(40)}<a i=2>乙</a>。`));
});

test('行內重排 html 模式逐片驗標籤：片內缺標籤、多標籤、重複、沒閉合、巢狀、看不懂的標籤、沒跳脫的 < → PLAMO_TAGS；屬性加引號、片內調換先後算合格', async () => {
  const src = '<a i=1>甲</a>和<a i=2>乙</a>';
  const bad = {
    缺一對: '<a i=1>A</a> and B',
    多一對: '<a i=1>A</a> and <a i=2>B</a><a i=3>C</a>',
    重複: '<a i=1>A</a> and <a i=1>B</a>',
    沒閉合: '<a i=1>A</a> and <a i=2>B',
    巢狀: '<a i=1>A and <a i=2>B</a></a>',
    看不懂的標籤: '<b><a i=1>A</a></b> and <a i=2>B</a>',
    '沒跳脫的 <': '<a i=1>A</a> < <a i=2>B</a>',
    補零: '<a i=01>A</a> and <a i=02>B</a>',
  };
  for (const [name, out] of Object.entries(bad)) assert.equal(await codeOf(fakeTranslator(() => out).run(src, { html: true })), 'PLAMO_TAGS', name);
  for (const out of ['<a i=2>B</a> and <a i=1>A</a>', '<a i="1">A</a> and <a i=\'2\'>B</a>', '<a i=1>A</a><br>&amp; <a i=2>B</a>']) {
    assert.equal((await fakeTranslator(() => out).run(src, { html: true })).dst, out);
  }
});

test('行內重排 html 模式：上一個 <a> 還沒關就開下一個 → 先補上 </a>（瀏覽器解析 HTML 的規則；真機上 PLaMo 偶爾漏寫）；補完多出 </a> 的（真的巢狀）、結尾沒關的照舊不合格；不帶 html 不動', async () => {
  const src = '<a i=1>甲</a>在<a i=2>乙</a>裡';
  const run = (out, opts = { html: true }) => fakeTranslator(() => out).run(src, opts);
  assert.equal((await run('在<a i=2>水中<a i=1>浸泡</a>。')).dst, '在<a i=2>水中</a><a i=1>浸泡</a>。');
  assert.equal((await run('<a i=2>water <a i=1>steep</a> it')).dst, '<a i=2>water</a> <a i=1>steep</a> it', '尾端的空白留在標籤外');
  assert.equal((await run('<A I="2">水中<a i=1>浸泡</a>')).dst, '<A I="2">水中</a><a i=1>浸泡</a>');
  assert.equal(await codeOf(run('<a i=2>水中<a i=1>浸泡</a></a>')), 'PLAMO_TAGS', '真的巢狀：補完多一個 </a>');
  assert.equal(await codeOf(run('<a i=2>水中</a><a i=1>浸泡')), 'PLAMO_TAGS', '結尾沒關的不補');
  assert.equal((await run('<a i=2>水中<a i=1>浸泡</a>', {})).dst, '<a i=2>水中<a i=1>浸泡</a>', '純文字模式原樣回');
});

// ---- 0.16.12 角括號〈〉（plans/yakuru-backlog-batch4.md 問題 1）----
// 英文維基 Matcha「In Japan, illustrations of "matcha jars"…」：原文（⟦k⟧ 寫法）與真機重放（PLaMo 2B、溫度 0）的三片原始輸出
const MATCHA_SRC = 'In Japan, illustrations of "⟦1⟧matcha jars⟦/1⟧" (⟦2⟧抹茶壺⟦/2⟧, in this case referring to ⟦3⟧tea caddies⟦/3⟧) appear in the ⟦4⟧Kundaikan sōchōki⟦/4⟧ (⟦5⟧君台観左右帳記⟦/5⟧, literally "Record of Appraising Objects for the Lord’s Viewing Stand"), a ⟦6⟧Muromachi-period⟦/6⟧ manual on art connoisseurship and interior decoration compiled by the art connoisseurs ⟦7⟧Nōami⟦/7⟧ and ⟦8⟧Sōami⟦/8⟧ for the shogun ⟦9⟧Ashikaga Yoshimasa⟦/9⟧. The "Nōami-bon" (1476)⟦10⟧[36]⟦/10⟧ and "Sōami-bon" (1511)⟦11⟧[34]⟦/11⟧⟦12⟧: 314⟦/12⟧ versions of this text both include such illustrations, indicating that the term matcha (⟦13⟧抹茶⟦/13⟧) was already in use in the late 15th century. Furthermore, in the oldest surviving manuscript of the Sōami-bon, the "⟦14⟧Tōhoku University⟦/14⟧ manuscript" (dated to 1559, the second year of ⟦15⟧Eiroku⟦/15⟧), the characters ⟦16⟧抹茶⟦/16⟧ are glossed with the phonetic reading "Surichatsubo" (⟦17⟧スリチヤツホ⟦/17⟧), indicating that the word may originally have been pronounced suricha rather than matcha.⟦18⟧[37]⟦/18⟧';
const MATCHA_RAW = [
  '在日本，〈<a i=1>抹茶壺</a>〉（〈<a i=2>抹茶壺</a>，在此指〈<a i=3>茶壺</a>）的插圖出現在〈<a i=4>君台觀左右帳記</a>（〈<a i=5>君台觀左右帳記</a>，字面意思為「供君王觀賞之物品評鑑記」）中，這是一本由藝術鑑賞家〈<a i=7>能阿美</a>等人編撰的〈<a i=6>室町時代</a>藝術鑑賞與室內裝飾手冊，',
  '〈<a i=8>宗阿美</a>為將軍〈<a i=9>足利義政</a>所繪。此文本的〈「能阿美本」(1476)<a i=10>[36]</a>與〈「宗阿美本」(1511)<a i=11>[34]</a><a i=12>: 314</a>版本均包含此類插圖，顯示「抹茶」(〈<a i=13>抹茶</a>)一詞在 15 世紀末就已在使用。',
  '此外，在現存最古老的宗阿美本手稿「〈<a i=14>東北大學</a>手稿」（日期為 1559 年，即〈<a i=15>永祿〉2 年）中，〈<a i=16>抹茶</a>字被註釋為讀音「Surichatsubo」(〈<a i=17>スリチヤツホ</a>)，顯示該詞原先可能發音為 suricha 而非 matcha。<a i=18>[37]</a>',
];

// 假推論層：第 n 次呼叫回 replies[n-1]（函式就叫它）；記下每次送進來的原文與上下文
function histTranslator(replies, max) {
  const calls = [];
  const manager = {
    availability: () => ({ modelPath: 'QZM' }),
    openLane: () => ({
      infer: async ({ text, history }) => {
        calls.push({ text, history });
        const r = replies[calls.length - 1];
        return { dst: typeof r === 'function' ? r(text) : r, ms: 1, retried: false };
      },
      close() {}, promote() {},
    }),
  };
  const host = { hold() {}, release() {}, touch() {}, waitReady: async () => {} };
  const limits = max ? { callers: { webpage: { maxChunkChars: max } } } : {};
  const tr = createPlamoTranslator({ manager, host, getConfig: () => defaultConfig(), log: { info() {}, warn() {} }, limits });
  const run = async (text, opts = { html: true }) => {
    const sess = tr.begin({ caller: 'webpage', timeoutMs: 10000 });
    try { return await sess.translate(text, { targetLang: 'zh-TW', ...opts }); } finally { sess.end(); }
  };
  return { run, calls };
}
const angles = (s) => (String(s).match(/[〈〉]/g) || []).join('');

test('0.16.12 角括號：Matcha 真機三片——連結前落單的〈在整段接回後拿掉、合法成對的〈抹茶壺〉保留；漏寫 </a> 寫成〉的連結在〉前面補 </a>；傳給下一片的上下文已清掉落單的〈', async () => {
  const html = toHtml(MATCHA_SRC);
  assert.equal(splitHtmlForPlamo(html, CALLER_LIMITS.webpage.maxChunkChars).length, 3, '前提：照正式上限切成三片');
  const tr = histTranslator(MATCHA_RAW);
  const r = await tr.run(html);
  assert.equal(r.pieces, 3);
  const back = fromHtml(r.dst, 'zh-TW', MATCHA_SRC);
  assert.ok(back && inlineOk(MATCHA_SRC, back, 18), '標籤合格、換得回 ⟦k⟧');
  assert.equal(back,
    '在日本，〈⟦1⟧抹茶壺⟦/1⟧〉（⟦2⟧抹茶壺⟦/2⟧，在此指⟦3⟧茶壺⟦/3⟧）的插圖出現在⟦4⟧君台觀左右帳記⟦/4⟧（⟦5⟧君台觀左右帳記⟦/5⟧，字面意思為「供君王觀賞之物品評鑑記」）中，這是一本由藝術鑑賞家⟦7⟧能阿美⟦/7⟧等人編撰的⟦6⟧室町時代⟦/6⟧藝術鑑賞與室內裝飾手冊，'
    + '⟦8⟧宗阿美⟦/8⟧為將軍⟦9⟧足利義政⟦/9⟧所繪。此文本的「能阿美本」(1476)⟦10⟧[36]⟦/10⟧與「宗阿美本」(1511)⟦11⟧[34]⟦/11⟧⟦12⟧: 314⟦/12⟧版本均包含此類插圖，顯示「抹茶」(⟦13⟧抹茶⟦/13⟧)一詞在 15 世紀末就已在使用。'
    + '此外，在現存最古老的宗阿美本手稿「⟦14⟧東北大學⟦/14⟧手稿」（日期為 1559 年，即〈⟦15⟧永祿⟦/15⟧〉2 年）中，⟦16⟧抹茶⟦/16⟧字被註釋為讀音「Surichatsubo」(⟦17⟧スリチヤツホ⟦/17⟧)，顯示該詞原先可能發音為 suricha 而非 matcha。⟦18⟧[37]⟦/18⟧');
  assert.equal(angles(back), '〈〉〈〉', '只剩兩對');
  // 上下文：第二片收到的上一片譯文沒有落單的〈（〈抹茶壺〉那一對還在）；第三片同樣
  assert.equal(tr.calls[1].history.length, 1);
  assert.equal(angles(tr.calls[1].history[0].dst), '〈〉');
  assert.ok(tr.calls[1].history[0].dst.includes('〈<a i=1>抹茶壺</a>〉'));
  assert.equal(angles(tr.calls[2].history[0].dst), '');
  assert.equal(tr.calls[2].history[0].src, tr.calls[1].text, '上下文的原文照舊是上一片原文');
});

test('0.16.12 角括號：跨片的合法引述（兩片原文都沒有〈〉、譯文一對〈〉跨兩片）→ 整段輸出與傳給下一片的上下文都保留；第二片連結漏寫 </a>、緊接著〉→ </a> 補在〉前面，〉照留', async () => {
  const html = `${'甲'.repeat(30)} <a i=1>Alpha</a> said this. ${'乙'.repeat(30)} <a i=2>Beta</a> end.`;
  assert.equal(splitHtmlForPlamo(html, 60).length, 2, '前提：兩片');
  const p1 = `他說：〈<a i=1>甲</a>${'丙'.repeat(10)}`;
  for (const [p2, want2] of [
    [`${'丁'.repeat(10)}<a i=2>乙</a>〉。`, `${'丁'.repeat(10)}<a i=2>乙</a>〉。`],
    [`${'丁'.repeat(10)}<a i=2>乙〉。`, `${'丁'.repeat(10)}<a i=2>乙</a>〉。`],
  ]) {
    const tr = histTranslator([p1, p2], 60);
    const r = await tr.run(html);
    assert.equal(r.dst, p1 + want2);
    assert.equal(tr.calls[1].history[0].dst, p1, '上下文保留跨片引述的開頭〈');
  }
});

test('0.16.12 角括號：〈 取代了 < 的標籤（〈a i=k>）補回 <、〈/a> 換回 </a>，標籤因此合格；補出來的〈配不上就在整段拿掉（真機：彎引號、拿掉引號的兩種變化原本整段退回）', async () => {
  const cSrc = toHtml('In Japan, illustrations of “⟦1⟧matcha jars⟦/1⟧” (⟦2⟧抹茶壺⟦/2⟧, in this case referring to ⟦3⟧tea caddies⟦/3⟧) appear in the ⟦4⟧Kundaikan sōchōki⟦/4⟧ (⟦5⟧君台観左右帳記⟦/5⟧, literally "Record"), a ⟦6⟧Muromachi-period⟦/6⟧ manual compiled by ⟦7⟧Nōami⟦/7⟧');
  const cRaw = '在日本，〈<a i=1>抹茶壺</a>〉（<a i=2>抹茶壺</a>，在此指 <a i=3>茶壺</a>）的插圖出現在〈<a i=4>君台觀左右帳記</a>（<a i=5>君台観左右帳記</a>，字面意思為「供君見之物評鑑記」）中，這是一本由藝術鑑賞家〈a i=7>能阿美</a>編撰的〈<a i=6>室町時代</a>藝術鑑賞與室內裝飾手冊。';
  const c = await histTranslator([cRaw], 2000).run(cSrc);
  assert.equal(c.dst, '在日本，〈<a i=1>抹茶壺</a>〉（<a i=2>抹茶壺</a>，在此指 <a i=3>茶壺</a>）的插圖出現在<a i=4>君台觀左右帳記</a>（<a i=5>君台観左右帳記</a>，字面意思為「供君見之物評鑑記」）中，這是一本由藝術鑑賞家<a i=7>能阿美</a>編撰的<a i=6>室町時代</a>藝術鑑賞與室內裝飾手冊。');
  const qSrc = toHtml('Furthermore, the ⟦14⟧Tōhoku University⟦/14⟧ manuscript (dated to 1559, the second year of ⟦15⟧Eiroku⟦/15⟧), the characters ⟦16⟧抹茶⟦/16⟧ are glossed with the reading "Surichatsubo" (⟦17⟧スリチヤツホ⟦/17⟧), indicating suricha.⟦18⟧[37]⟦/18⟧');
  const qRaw = '此外，在現存最古老的總阿彌本手稿〈a i=14>東北大學</a>手稿（日期為1559年，即〈a i=15>永祿</a>二年）中，〈a i=16>抹茶</a>二字被註釋為讀音「スリチヤツホ」（〈a i=17>スリチヤツホ</a>），顯示該詞原先可能發音為 suricha 而非 matcha。<a i=18>[37]</a>';
  const q = await histTranslator([qRaw], 2000).run(qSrc);
  assert.equal(q.dst, '此外，在現存最古老的總阿彌本手稿<a i=14>東北大學</a>手稿（日期為1559年，即<a i=15>永祿</a>二年）中，<a i=16>抹茶</a>二字被註釋為讀音「スリチヤツホ」（<a i=17>スリチヤツホ</a>），顯示該詞原先可能發音為 suricha 而非 matcha。<a i=18>[37]</a>');
  const src2 = '<a i=1>甲</a>和<a i=2>乙</a>';
  assert.equal((await histTranslator(['<a i=1>A〈/a>和<a i=2>B</a>'], 2000).run(src2)).dst, '<a i=1>A</a>和<a i=2>B</a>');
  assert.equal((await histTranslator(['〈A I="1">A</a>和<a i=2>B</a>'], 2000).run(src2)).dst, '<A I="1">A</a>和<a i=2>B</a>', '大小寫、屬性加引號也認得');
});

test('0.16.12 角括號：不可以改的——原文有〈〉整段不動（連落單的也留著）；本來成對（貼著標籤、在連結裡、和連結無關）不動；沒有〈〉不動；漏寫 </a> 但〉前面的連結文字裡有〈（〈X〉在連結裡）不補；不帶 html 原樣', async () => {
  const src = '<a i=1>甲</a>和<a i=2>乙</a>';
  const same = async (s, out, opts) => assert.equal((await histTranslator([out], 2000).run(s, opts)).dst, out, out);
  await same('〈書〉<a i=1>甲</a>和<a i=2>乙</a>', '〈<a i=1>A</a>和〈<a i=2>B</a>〈書〉');
  await same('<a i=1>甲</a>和<a i=2>乙</a>〉', '〈<a i=1>A</a>和<a i=2>B</a>');
  await same(src, '〈<a i=1>A</a>〉和<a i=2>B</a>');
  await same(src, '<a i=1>〈A〉</a>和<a i=2>B</a>');
  await same(src, '〈書〉<a i=1>A</a>和〈<a i=2>B</a>〉');
  await same(src, '<a i=1>A</a>和<a i=2>B</a>');
  assert.equal((await histTranslator(['<a i=1>〈A〉 x<a i=2>B</a>'], 2000).run(src)).dst, '<a i=1>〈A〉 x</a><a i=2>B</a>', '照舊由 closeOpenLinks 補');
  await same(src, '〈<a i=1>A</a>和<a i=2>B</a>', {});
  assert.equal((await histTranslator(['〈<a i=1>A</a>和<a i=2>B</a>'], 2000).run(src)).dst, '<a i=1>A</a>和<a i=2>B</a>', '對照：帶 html 時落單的拿掉');
});

test('0.16.12 角括號：漏寫 </a> 寫成〉（永祿〉）——前面沒有開著的〈時，</a> 補在〉前面、落單的〉在整段拿掉；前面有〈時成一對保留', async () => {
  const src = '<a i=15>Eiroku</a>), the characters <a i=16>抹茶</a> are';
  assert.equal((await histTranslator(['即<a i=15>永祿〉2 年）中，<a i=16>抹茶</a>字'], 2000).run(src)).dst, '即<a i=15>永祿</a>2 年）中，<a i=16>抹茶</a>字');
  assert.equal((await histTranslator(['即〈<a i=15>永祿〉2 年）中，〈<a i=16>抹茶</a>字'], 2000).run(src)).dst, '即〈<a i=15>永祿</a>〉2 年）中，<a i=16>抹茶</a>字');
});

test('0.16.12 strayAngles／dropStrayAngles（讀快取規則與整段清理同一個判斷）：原文有〈〉回 null；否則回配不上對的位置；⟦k⟧ 與 <a> 寫法結果相同', () => {
  assert.equal(strayAngles('〈x〉', '〈'), null);
  assert.deepEqual(strayAngles('x', '〈A〉〈B'), [3]);
  assert.deepEqual(strayAngles('x', '〉A〈B〉〈'), [0, 5]);
  assert.deepEqual(strayAngles('x', 'AB'), []);
  assert.equal(dropStrayAngles('x', '〉A〈B〉〈'), 'A〈B〉');
  assert.equal(dropStrayAngles('〈', '〉A〈'), '〉A〈');
  assert.deepEqual(strayAngles('⟦1⟧a⟦/1⟧', '〈⟦1⟧甲⟦/1⟧'), strayAngles('<a i=1>a</a>', '〈<a i=1>甲</a>'));
});

test('行內重排 html 模式的 pieceOk：呼叫端給的逐片檢查（那一片原文, 那一片譯文）回 false → PLAMO_TAGS；標籤編號先驗、不合格就不呼叫它；沒給就只驗標籤', async () => {
  const html = `${'あ'.repeat(40)}<a i=1>甲</a>。${'い'.repeat(40)}<a i=2>乙</a>。`;
  const seen = [];
  const tr = fakeTranslator((x) => `譯:${x}`);
  const r = await tr.run(html, { html: true, pieceOk: (src, out) => { seen.push([src, out]); return true; } });
  assert.deepEqual(seen, tr.seen.map((x) => [x, `譯:${x}`]), '每一片各叫一次');
  assert.equal(r.pieces, 2);
  const no = fakeTranslator((x) => x);
  assert.equal(await codeOf(no.run(html, { html: true, pieceOk: (src) => !src.includes('i=2') })), 'PLAMO_TAGS');
  let called = 0;
  assert.equal(await codeOf(fakeTranslator(() => 'no tags').run(html, { html: true, pieceOk: () => { called += 1; return true; } })), 'PLAMO_TAGS');
  assert.equal(called, 0);
});

test('切片送時的 retried：前面的片重試過、後面的片才失敗（那一次沒重試）→ 丟出的錯誤仍帶 retried:true（純文字與 html 模式都一樣）', async () => {
  const text = `${'あ'.repeat(40)}<a i=1>甲</a>。${'い'.repeat(40)}<a i=2>乙</a>。`;
  for (const opts of [{ html: true }, {}]) {
    let n = 0;
    const manager = {
      availability: () => ({ modelPath: 'QZM' }),
      openLane: () => ({
        infer: async ({ text: x }) => { n += 1; if (n === 1) return { dst: x, ms: 1, retried: true }; throw Object.assign(new Error('x'), { code: 'PLAMO_HTTP_ERROR', retried: false }); },
        close() {}, promote() {},
      }),
    };
    const host = { hold() {}, release() {}, touch() {}, waitReady: async () => {} };
    const tr = createPlamoTranslator({ manager, host, getConfig: () => defaultConfig(), log: { info() {}, warn() {} }, limits: { callers: { webpage: { maxChunkChars: 60 } } } });
    const sess = tr.begin({ caller: 'webpage', timeoutMs: 10000 });
    const err = await sess.translate(text, { targetLang: 'zh-TW', ...opts }).then(() => null, (e) => e);
    sess.end();
    assert.deepEqual([err.code, err.retried, n], ['PLAMO_HTTP_ERROR', true, 2]);
  }
});

test('sameTags（Google 切片重送共用）：原文帶 <a i=k translate="no">（toHtml 的 asIs）也取得到編號；譯文屬性換順序、加引號照收；缺、多、重複照舊不合格；不帶 translate 的照舊', () => {
  const { sameTags } = require('../plamo-translate');
  const src = toHtml('The ⟦1⟧break⟦/1⟧ statement leaves ⟦2⟧for⟦/2⟧ and ⟦3⟧the loop⟦/3⟧.', [1, 2]);
  assert.equal(sameTags(src, '<a i=1 translate="no">break</a>語句跳出<a i=2 translate="no">for</a>和<a i=3>迴圈</a>。'), true);
  assert.equal(sameTags(src, '<a translate="no" i="2">for</a>和<a i=3>迴圈</a>的<a i="1" translate=\'no\'>break</a>'), true, '屬性順序、引號、片內先後');
  assert.equal(sameTags(src, '<a i=1 translate="no">break</a>語句跳出<a i=3>迴圈</a>。'), false, '少一個');
  assert.equal(sameTags(src, '<a i=1>break</a><a i=2>for</a><a i=3>x</a><a i=4>y</a>'), false, '多一個');
  assert.equal(sameTags(src, '<a i=1>break</a><a i=1>for</a><a i=3>x</a>'), false, '重複');
  const plain = toHtml('⟦1⟧A⟦/1⟧ and ⟦2⟧B⟦/2⟧');
  assert.equal(sameTags(plain, '<a i=2>乙</a>和<a i=1>甲</a>'), true);
  assert.equal(sameTags(plain, '<a i=2>乙</a>'), false);
});
