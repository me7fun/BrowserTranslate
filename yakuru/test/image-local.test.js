'use strict';
// 圖片翻譯的本機那一套（image-local.js）與 image.js 的分流（plans/yakuru-image-one-pipeline.md）；worker 用注入的替身，行程層級另見 manga-local-host.test.js。
const test = require('node:test');
const assert = require('node:assert/strict');

const { translateImage, imageStats } = require('../image');
const { renderError } = require('../image-render');
const { defaultConfig, deepMerge } = require('../config');
const { glossaryFingerprint, CALLER_LIMITS } = require('../plamo-translate');
const {
  LOCAL_VERSION, checkAnalyzeOutput, checkRenderOutput, localTextCacheKey, localRenderCacheKey, historyFor, translateBlocks, resultBlocks,
  parseCachedText, localContext, seamOf, talkFont, keptForeign,
} = require('../image-local');
const {
  W, H, WH, SAMPLE_B64, allLogs, rejectsCode, until, blk, analyzeOk, fakeHost, fakeGoogle, fakePlamo, freeBlk, noClaude, oldRouteKey,
  makeDeps, req, run, keyArgs, has,
} = require('../test-fixtures/image-local-kit');

test('checkAnalyzeOutput：合法輸出照收（neighbors 去重）；沒有塊也合法；why 不合當 null；ms 不合的欄位當 0', () => {
  const a = checkAnalyzeOutput(analyzeOk([blk(1, { neighbors: [2, 2] }), blk(2, { neighbors: [1] })], { ms: { detect: -1, ocr: 3 } }), WH);
  assert.equal(a.why, 'bubble-text');
  assert.equal(a.blocks.length, 2);
  assert.deepEqual(a.blocks[0].neighbors, [2]);
  assert.deepEqual(a.ms, { detect: 0, ocr: 3, total: 0 });
  assert.deepEqual([a.degraded, a.color], [false, 0]);
  for (const color of [0.0213, 1]) assert.equal(checkAnalyzeOutput(analyzeOk([], { color }), WH).color, color);
  assert.deepEqual(checkAnalyzeOutput(analyzeOk([], { why: 'no-bubble' }), WH).blocks, []);
  assert.equal(checkAnalyzeOutput(analyzeOk([], { why: '有 空白' }), WH).why, null);
  assert.equal(checkAnalyzeOutput(analyzeOk([], { degraded: true, device: 'cpu' }), WH).degraded, true);
});

test('checkAnalyzeOutput：不合 → IMAGE_RENDER_FAILED（版本、多的欄位、id 不連號、框出界或不是整數、parts、值域、字級、分數、neighbors、src 長度、塊數）', () => {
  const bads = [
    { ...analyzeOk(), version: 'manga-local-v0' },
    { ...analyzeOk(), extra: 1 },
    { ...analyzeOk(), manga: true },
    { ...analyzeOk(), reader: 'tesseract' },
    { ...analyzeOk(), device: 'tpu' },
    ...[undefined, null, '0.1', true, [0.1], NaN, Infinity, -0.01, 1.01].map((color) => analyzeOk(undefined, { color })),
    analyzeOk([blk(2)]),
    analyzeOk([blk(1), blk(1)]),
    analyzeOk([blk(1, { box: [0, 0, W + 1, 10] })]),
    analyzeOk([blk(1, { box: [5, 5, 5, 10] })]),
    analyzeOk([blk(1, { box: [0.5, 0, 10, 10] })]),
    analyzeOk([blk(1, { parts: [] })]),
    analyzeOk([blk(1, { parts: Array.from({ length: 65 }, () => [0, 0, 5, 5]) })]),
    analyzeOk([blk(1, { parts: [[0, 0, 5, H + 1]] })]),
    analyzeOk([blk(1, { kind: 'cloud' })]),
    analyzeOk([blk(1, { dir: 'x' })]),
    analyzeOk([blk(1, { skip: 'other' })]),
    analyzeOk([blk(1, { bubble: [0, 0, 0, 0] })]),
    analyzeOk([blk(1, { font: 0 })]),
    analyzeOk([blk(1, { font: W + 1 })]),
    analyzeOk([blk(1, { score: 1.5 })]),
    analyzeOk([blk(1, { conf: -0.1 })]),
    analyzeOk([blk(1, { hitLimit: 1 })]),
    analyzeOk([blk(1, { neighbors: [1] })]),
    analyzeOk([blk(1, { neighbors: [2] })]),
    analyzeOk([blk(1, { src: 'あ'.repeat(1001) })]),
    analyzeOk([blk(1, { src: 5 })]),
    analyzeOk([{ ...blk(1), color: 'red' }]),
    analyzeOk(Array.from({ length: 201 }, (_, i) => blk(i + 1, { box: [1, 1, 5, 5], parts: [[1, 1, 5, 5]], bubble: null }))),
    analyzeOk('nope'),
    null,
  ];
  for (const b of bads) {
    assert.throws(() => checkAnalyzeOutput(b, WH), (e) => e.code === 'IMAGE_RENDER_FAILED', JSON.stringify(b).slice(0, 120));
  }
});

test('checkRenderOutput：圖片照 checkOutputImage（寬高、格式）；drawnIds 是送去的 id 的子集、不重複；stats 白名單只收非負整數', () => {
  const ok = { mediaType: 'image/png', base64: SAMPLE_B64, drawnIds: [1, 3], stats: { drawn: 2, filled: 1, bogus: 'x', missed: -1 }, degraded: true, device: 'cpu' };
  const out = checkRenderOutput(ok, { width: W, height: H, itemIds: new Set([1, 2, 3]) });
  assert.deepEqual([...out.drawnIds], [1, 3]);
  assert.deepEqual(out.stats, { drawn: 2, filled: 1 });
  assert.equal(out.degraded, true);
  assert.equal(out.device, 'cpu');
  for (const bad of [{ drawnIds: [4] }, { drawnIds: [1, 1] }, { drawnIds: 'x' }, { drawnIds: [1.5] }, { width: 10 }, { base64: 'QQ==' }]) {
    const res = { ...ok, ...bad };
    const wh = bad.width ? { width: 10, height: H } : { width: W, height: H };
    assert.throws(() => checkRenderOutput(res, { ...wh, itemIds: new Set([1, 2, 3]) }), (e) => e.code === 'IMAGE_RENDER_FAILED', JSON.stringify(bad));
  }
});

test('快取鍵：文字、譯圖兩把不同；目標語言、翻譯器、讀字器、PLaMo 指紋（只有翻譯器是 PLaMo 才算）都換鍵', () => {
  const a = keyArgs();
  assert.notEqual(localTextCacheKey(a), localRenderCacheKey(a));
  for (const change of [{ targetLang: 'en' }, { translator: 'plamo', plamo: 'f1' }, { reader: 'paddle' }, { imageHash: 'x'.repeat(64) }]) {
    assert.notEqual(localTextCacheKey({ ...a, ...change }), localTextCacheKey(a), JSON.stringify(change));
    assert.notEqual(localRenderCacheKey({ ...a, ...change }), localRenderCacheKey(a), JSON.stringify(change));
  }
  assert.equal(localTextCacheKey({ ...a, plamo: 'f1' }), localTextCacheKey(a), 'Google 不看 PLaMo 指紋');
  assert.notEqual(localTextCacheKey({ ...a, translator: 'plamo', plamo: 'f1' }), localTextCacheKey({ ...a, translator: 'plamo', plamo: 'f2' }));
  assert.notEqual(localRenderCacheKey(a), localRenderCacheKey({ ...a, renderVersion: 'manga-local-render-v0' }));
});

test('historyFor：前面已翻好的塊裡相連的對話框優先，其餘由近到遠，最多 3 塊、由舊到新', () => {
  const done = [1, 2, 3, 4, 5].map((id) => ({ id, src: `s${id}`, dst: `d${id}` }));
  assert.deepEqual(historyFor({ id: 6, neighbors: [] }, done).map((h) => h.src), ['s3', 's4', 's5']);
  assert.deepEqual(historyFor({ id: 6, neighbors: [1] }, done).map((h) => h.src), ['s1', 's4', 's5']);
  assert.deepEqual(historyFor({ id: 6, neighbors: [1, 2, 3, 7] }, done).map((h) => h.src), ['s1', 's2', 's3']);
  assert.deepEqual(historyFor({ id: 6, neighbors: [1, 2, 3, 4, 7] }, done).map((h) => h.src), ['s2', 's3', 's4']);
  assert.deepEqual(historyFor({ id: 6, neighbors: [2, 4] }, done).map((h) => h.src), ['s2', 's4', 's5']);
  assert.deepEqual(historyFor({ id: 1, neighbors: [] }, []), []);
});

test('translateBlocks：有塊沒翻成而且沒有一塊可畫 → 整件失敗（Google 全回 null → GOOGLE_BAD_RESPONSE；PLaMo 每塊非致命失敗 → 最後一個錯誤的對外代碼）；全部譯文等於原文不算失敗', async () => {
  const g = fakeGoogle({ fail: new Set(['QZSRC1', 'QZSRC2']) });
  await rejectsCode(translateBlocks([blk(1), blk(2), blk(3, { skip: 'sfx' })], { translator: 'google', google: g, targetLang: 'zh-TW', timeoutMs: 5000 }), 'GOOGLE_BAD_RESPONSE');
  const s = await translateBlocks([blk(1), blk(2)], { translator: 'google', google: fakeGoogle({ same: new Set(['QZSRC1', 'QZSRC2']) }), targetLang: 'zh-TW', timeoutMs: 5000 });
  assert.deepEqual(s, { items: [], todo: 2, failed: 0, same: 2 }, '全部等於原文：照常回、不算失敗');
  await rejectsCode(translateBlocks([blk(1), blk(2)], { translator: 'google', google: fakeGoogle({ same: new Set(['QZSRC1']), fail: new Set(['QZSRC2']) }), targetLang: 'zh-TW', timeoutMs: 5000 }), 'GOOGLE_BAD_RESPONSE');
  const settings = deepMerge(defaultConfig(), {});
  const p = fakePlamo({ errors: {
    QZSRC1: Object.assign(new Error('x'), { code: 'PLAMO_INVALID' }),
    QZSRC2: Object.assign(new Error('x'), { code: 'PLAMO_TRUNCATED' }),
  } });
  await rejectsCode(translateBlocks([blk(1), blk(2)], { translator: 'plamo', plamo: p, targetLang: 'zh-TW', timeoutMs: 5000, settings }), 'PLAMO_TRUNCATED');
  assert.deepEqual(p.calls.translate.map((c) => c.src), ['QZSRC1\nQZSRC2', 'QZSRC1', 'QZSRC2'], '整頁一次失敗後每塊都試過');
  assert.equal(p.calls.end, 1);
  const pt = fakePlamo({ errors: { QZSRC1: Object.assign(new Error('x'), { code: 'PLAMO_TIMEOUT' }) } });
  await rejectsCode(translateBlocks([blk(1)], { translator: 'plamo', plamo: pt, targetLang: 'zh-TW', timeoutMs: 5000, settings }), 'TIMEOUT');
});

test('translateBlocks（Google）：只翻 skip 為 null 且有字的塊、一批送；null＝沒翻（failed）；譯文等於原文或空白＝不畫（same）', async () => {
  const g = fakeGoogle({ fail: new Set(['QZSRC3']), same: new Set(['QZSRC4']) });
  const blocks = [blk(1), blk(2, { skip: 'sfx' }), blk(3), blk(4), blk(5, { src: '   ' }), blk(6)];
  const out = await translateBlocks(blocks, { translator: 'google', google: g, targetLang: 'zh-TW', timeoutMs: 5000 });
  assert.equal(g.calls.length, 1);
  assert.equal(g.calls[0].opts.urgent, true);
  assert.equal(out.todo, 4);
  assert.equal(out.failed, 1);
  assert.equal(out.same, 1);
  assert.deepEqual(out.items, [{ id: 1, dst: 'QZDST:QZSRC1' }, { id: 6, dst: 'QZDST:QZSRC6' }]);
  await rejectsCode(translateBlocks([blk(1)], { translator: 'google', google: fakeGoogle({ error: Object.assign(new Error('x'), { code: 'GOOGLE_RATE_LIMITED' }) }), targetLang: 'zh-TW', timeoutMs: 5000 }), 'GOOGLE_RATE_LIMITED');
  const g2 = fakeGoogle();
  assert.deepEqual(await translateBlocks([blk(1, { skip: 'pageno' })], { translator: 'google', google: g2, targetLang: 'zh-TW', timeoutMs: 5000 }), { items: [], todo: 0, failed: 0, same: 0 });
  assert.equal(g2.calls.length, 0);
});

test('translateBlocks（PLaMo）：caller image、urgent、帶設定與詞彙表；整組失敗退回逐塊、帶前文（相連的優先）；非致命錯誤那塊算沒翻；致命錯誤整件失敗（PLAMO_TIMEOUT → TIMEOUT）；一律 end()', async () => {
  const p = fakePlamo({ errors: { QZSRC2: Object.assign(new Error('x'), { code: 'PLAMO_INVALID' }) } });
  const settings = deepMerge(defaultConfig(), { live: { plamoGlossary: [{ source: 'A', target: 'B' }] } });
  const blocks = [blk(1), blk(2), blk(3, { neighbors: [1] }), blk(4)];
  const out = await translateBlocks(blocks, { translator: 'plamo', plamo: p, targetLang: 'zh-TW', timeoutMs: 5000, settings });
  assert.equal(p.calls.begin.length, 1);
  assert.equal(p.calls.begin[0].caller, 'image');
  assert.equal(p.calls.begin[0].urgent, true);
  assert.equal(p.calls.begin[0].settings, settings);
  assert.deepEqual(p.calls.begin[0].glossary, [{ source: 'A', target: 'B' }]);
  assert.deepEqual(p.calls.translate.map((c) => c.history.map((h) => h.src)), [[], [], ['QZSRC1'], ['QZSRC1'], ['QZSRC1', 'QZSRC3']]);
  assert.equal(p.calls.translate[4].targetLang, 'zh-TW');
  assert.equal(out.failed, 1);
  assert.equal(out.joinFallback, 1);
  assert.deepEqual(out.items.map((i) => i.id), [1, 3, 4]);
  assert.equal(p.calls.end, 1);
  const f = fakePlamo({ errors: { QZSRC1: Object.assign(new Error('x'), { code: 'PLAMO_NOT_READY' }) } });
  await rejectsCode(translateBlocks([blk(1), blk(2)], { translator: 'plamo', plamo: f, targetLang: 'zh-TW', timeoutMs: 5000, settings }), 'PLAMO_NOT_READY');
  assert.equal(f.calls.translate.length, 1, '致命錯誤之後不再翻');
  assert.equal(f.calls.end, 1);
  const pt = fakePlamo({ errors: { QZSRC1: Object.assign(new Error('x'), { code: 'PLAMO_TIMEOUT' }) } });
  assert.equal((await translateBlocks([blk(1), blk(2)], { translator: 'plamo', plamo: pt, targetLang: 'zh-TW', timeoutMs: 5000, settings })).failed, 1);
  const tt = fakePlamo({ errors: { QZSRC1: Object.assign(new Error('x'), { code: 'TIMEOUT' }) } });
  await rejectsCode(translateBlocks([blk(1)], { translator: 'plamo', plamo: tt, targetLang: 'zh-TW', timeoutMs: 5000, settings }), 'TIMEOUT');
  await rejectsCode(translateBlocks([blk(1)], { translator: 'plamo', plamo: null, targetLang: 'zh-TW', timeoutMs: 5000, settings }), 'PLAMO_MISSING');
});

const plamoOpts = (p, extra = {}) => ({ translator: 'plamo', plamo: p, targetLang: 'zh-TW', timeoutMs: 5000, settings: deepMerge(defaultConfig(), {}), ...extra });
const srcsOf = (p) => p.calls.translate.map((c) => c.src);

test('translateBlocks（PLaMo 整頁一次翻）：照編號一行一塊、塊內換行變空白、不翻的不送；拆回各塊；譯文等於原文（只差換行）算 same；只有一塊時逐塊', async () => {
  const p = fakePlamo({ reply: (lines) => lines.map((l) => (l.startsWith('QZSRC4') ? l : `QZPL:${l}`)).join('\r\n') });
  const blocks = [blk(3), blk(1, { src: ' QZSRC1a \r\n\n QZSRC1b\u2028QZSRC1c ' }), blk(2, { skip: 'sfx' }), blk(4, { src: 'QZSRC4a\nQZSRC4b' })];
  const out = await translateBlocks(blocks, plamoOpts(p));
  assert.deepEqual(srcsOf(p), ['QZSRC1a QZSRC1b QZSRC1c\nQZSRC3\nQZSRC4a QZSRC4b']);
  assert.deepEqual(p.calls.translate[0].history, []);
  assert.deepEqual(out, { items: [{ id: 1, dst: 'QZPL:QZSRC1a QZSRC1b QZSRC1c' }, { id: 3, dst: 'QZPL:QZSRC3' }], todo: 3, failed: 0, same: 1, joinFallback: 0 });
  const one = fakePlamo();
  await translateBlocks([blk(1, { src: 'QZSRC1a\nQZSRC1b' })], plamoOpts(one));
  assert.deepEqual(srcsOf(one), ['QZSRC1a\nQZSRC1b'], '原文原樣送');
});

test('translateBlocks（PLaMo 整頁一次翻）：行數不對、有空行 → 這組退回逐塊，前文用已翻好的塊', async () => {
  for (const [name, bad] of [['少一行', 'QZPL:a\nQZPL:b'], ['多一行', 'QZPL:a\nQZPL:b\nQZPL:c\nQZPL:d'], ['空行', 'QZPL:a\n \nQZPL:c']]) {
    const p = fakePlamo({ reply: (lines) => (lines.length > 1 ? bad : undefined) });
    const out = await translateBlocks([blk(1), blk(2), blk(3)], plamoOpts(p));
    assert.deepEqual(srcsOf(p), ['QZSRC1\nQZSRC2\nQZSRC3', 'QZSRC1', 'QZSRC2', 'QZSRC3'], name);
    assert.deepEqual(p.calls.translate[3].history.map((h) => h.src), ['QZSRC1', 'QZSRC2'], name);
    assert.deepEqual(out.items.map((i) => i.dst), ['QZPL:QZSRC1', 'QZPL:QZSRC2', 'QZPL:QZSRC3'], name);
    assert.equal(out.joinFallback, 1, name);
  }
});

test('translateBlocks（PLaMo 整頁一次翻）：某一行沒過譯文檢查（照抄日文、亂碼）→ 只補翻那塊一次，前文是它前面的塊；補翻又失敗才算 failed；詞彙表也算進檢查', async () => {
  const ja = 'これはテストのことばです';
  const blocks = [blk(1), blk(2, { src: ja }), blk(3)];
  const mk = (extra) => fakePlamo({ reply: (lines) => (lines.length > 1 ? `QZPL:1\n${ja}\nQZPL:3` : undefined), ...extra });
  const p = mk();
  const out = await translateBlocks(blocks, plamoOpts(p));
  assert.deepEqual(srcsOf(p).slice(1), [ja]);
  assert.deepEqual(p.calls.translate[1].history, [{ src: 'QZSRC1', dst: 'QZPL:1' }]);
  assert.deepEqual(out, { items: [{ id: 1, dst: 'QZPL:1' }, { id: 2, dst: `QZPL:${ja}` }, { id: 3, dst: 'QZPL:3' }], todo: 3, failed: 0, same: 0, joinFallback: 0 });
  const named = mk();
  const settings = deepMerge(defaultConfig(), { live: { plamoGlossary: [{ source: ja, target: ja }] } });
  const kept = await translateBlocks(blocks, plamoOpts(named, { settings }));
  assert.equal(named.calls.translate.length, 1, '詞彙表指定照寫的不補翻');
  assert.equal(kept.same, 1);
  let n = 0;
  const f = fakePlamo({ reply: (lines) => {
    n += 1;
    if (lines.length > 1) return `QZPL:1\n\uFFFD\nQZPL:3`;
    throw Object.assign(new Error('x'), { code: 'PLAMO_INVALID' });
  } });
  const bad = await translateBlocks([blk(1), blk(2), blk(3)], plamoOpts(f));
  assert.equal(n, 2);
  assert.deepEqual([bad.items.map((i) => i.id), bad.failed, bad.joinFallback], [[1, 3], 1, 0]);
});

test('translateBlocks（PLaMo 整頁一次翻）：以整行分組、每組最多 280 字（比 PLaMo 一次送出的上限小），後一組帶前一組當前文；單塊超過上限的照逐塊；某組退回不影響別組', async () => {
  const max = 280;
  assert.ok(max <= CALLER_LIMITS.webpage.maxChunkChars);
  const long = (id, len) => blk(id, { src: `QZSRC${id}`.padEnd(len, 'x') });
  const fit = [long(1, max / 2), long(2, max / 2 - 1), long(3, 100), long(4, 100)];
  const p = fakePlamo();
  const out = await translateBlocks(fit, plamoOpts(p));
  assert.deepEqual(srcsOf(p), [`${fit[0].src}\n${fit[1].src}`, `${fit[2].src}\n${fit[3].src}`]);
  assert.equal(p.calls.translate[0].src.length, max);
  assert.deepEqual(p.calls.translate[1].history, [{ src: `${fit[0].src}\n${fit[1].src}`, dst: `QZPL:${fit[0].src}\nQZPL:${fit[1].src}` }]);
  assert.equal(out.items.length, 4);

  const over = [long(1, max / 2), long(2, max / 2), long(3, max + 1), long(4, 50), long(5, 50)];
  const q = fakePlamo({ reply: (lines) => (lines.length > 1 ? 'QZPL:x' : undefined) });
  const got = await translateBlocks(over, plamoOpts(q));
  assert.deepEqual(srcsOf(q), [over[0].src, over[1].src, over[2].src, `${over[3].src}\n${over[4].src}`, over[3].src, over[4].src]);
  assert.deepEqual(q.calls.translate[2].history.map((h) => h.src), [over[0].src, over[1].src]);
  assert.deepEqual([got.items.length, got.failed, got.joinFallback], [5, 0, 1]);
});

test('translateBlocks（PLaMo 整頁一次翻）：281～400 字的一頁分成兩組，每一行都是完整的一塊；單塊 281～400 字自己送、不切', async () => {
  for (const total of [281, 340, 400]) {
    const lens = [90, 90, 90, total - 273];
    const blocks = lens.map((len, i) => blk(i + 1, { src: `QZSRC${i + 1}`.padEnd(len, 'x') }));
    assert.equal(blocks.map((b) => b.src).join('\n').length, total);
    const p = fakePlamo();
    const out = await translateBlocks(blocks, plamoOpts(p));
    assert.equal(srcsOf(p).length, 2, String(total));
    assert.deepEqual(srcsOf(p).flatMap((s) => s.split('\n')), blocks.map((b) => b.src));
    assert.deepEqual([out.items.length, out.failed, out.joinFallback], [4, 0, 0]);
  }
  const big = [blk(1, { src: 'QZSRC1'.padEnd(300, 'x') }), blk(2), blk(3)];
  const q = fakePlamo();
  const got = await translateBlocks(big, plamoOpts(q));
  assert.deepEqual(srcsOf(q), [big[0].src, 'QZSRC2\nQZSRC3']);
  assert.deepEqual([got.items.length, got.joinFallback], [3, 0]);
});

test('translateBlocks（PLaMo 整頁一次翻）：有一組超過單次時限 → 之後的組不再整組送、直接逐塊；行數不對的退回不影響後面的組', async () => {
  const blocks = [140, 139, 100, 100, 140, 139].map((len, i) => blk(i + 1, { src: `QZSRC${i + 1}`.padEnd(len, 'x') }));
  const srcs = blocks.map((b) => b.src);
  const pair = (i) => `${srcs[i]}\n${srcs[i + 1]}`;
  const items = blocks.map((b) => ({ id: b.id, dst: `QZPL:${b.src}` }));
  const firstFails = (fail) => fakePlamo({ reply: (lines) => (lines.length > 1 && lines[0] === srcs[0] ? fail() : undefined) });

  const p = firstFails(() => { throw Object.assign(new Error('x'), { code: 'PLAMO_TIMEOUT' }); });
  const out = await translateBlocks(blocks, plamoOpts(p));
  assert.deepEqual(srcsOf(p), [pair(0), ...srcs]);
  assert.deepEqual(out, { items, todo: 6, failed: 0, same: 0, joinFallback: 1 });

  const q = firstFails(() => 'QZPL:x');
  const got = await translateBlocks(blocks, plamoOpts(q));
  assert.deepEqual(srcsOf(q), [pair(0), srcs[0], srcs[1], pair(2), pair(4)]);
  assert.deepEqual(got, { items, todo: 6, failed: 0, same: 0, joinFallback: 1 });
});

test('translateBlocks（PLaMo 整頁一次翻）：送出後取消 → 不退回逐塊、整件失敗、收掉', async () => {
  const ctl = new AbortController();
  const p = fakePlamo({ reply: () => { ctl.abort(); throw Object.assign(new Error('x'), { code: 'PLAMO_HTTP_ERROR' }); } });
  await assert.rejects(translateBlocks([blk(1), blk(2)], plamoOpts(p, { signal: ctl.signal })));
  assert.deepEqual([p.calls.translate.length, p.calls.cancel, p.calls.end], [1, 1, 1]);
});

test('resultBlocks：只放畫上去的塊（{box, dir, src, dst}），照 id；合計字數超過上限的之後不放、算 over', () => {
  const blocks = [blk(1), blk(2), blk(3)];
  const items = [{ id: 1, dst: 'a' }, { id: 2, dst: 'b' }, { id: 3, dst: 'c' }];
  const r = resultBlocks(blocks, items, new Set([1, 3]));
  assert.deepEqual(r.blocks, [{ box: blocks[0].box, dir: 'v', src: 'QZSRC1', dst: 'a' }, { box: blocks[2].box, dir: 'v', src: 'QZSRC3', dst: 'c' }]);
  assert.equal(r.over, 0);
  const big = Array.from({ length: 25 }, (_, i) => blk(i + 1, { src: 'あ'.repeat(1000) }));
  const r2 = resultBlocks(big, big.map((b) => ({ id: b.id, dst: 'い'.repeat(1000) })), new Set(big.map((b) => b.id)));
  assert.equal(r2.blocks.length, 20);
  assert.equal(r2.over, 5);
});

test('parseCachedText：合法照收；寬高不同、route 不是 local、items 的 id 不在 blocks、重複、譯文空白或過長、blocks 不合 → null', () => {
  const data = { route: 'local', width: W, height: H, blocks: [blk(1), blk(2)], items: [[1, '譯']] };
  assert.deepEqual(parseCachedText(data, WH).items, [{ id: 1, dst: '譯' }]);
  for (const bad of [{ width: 5 }, { route: 'manga' }, { items: [[3, '譯']] }, { items: [[1, 'a'], [1, 'b']] }, { items: [[1, ' ']] },
    { items: [[1, 'x'.repeat(2001)]] }, { blocks: [blk(2)] }, { items: 'x' }, { items: [[1]] }]) {
    assert.equal(parseCachedText({ ...data, ...bad }, WH), null, JSON.stringify(bad).slice(0, 80));
  }
});

test('localContext：翻譯引擎照 image.translator，不認得當 Claude；讀字器照 host；PLaMo 指紋只在 PLaMo；紀錄用的模型只有 Claude 是模型名', () => {
  const cfg = (translator) => deepMerge(defaultConfig(), { image: { translator } });
  const h = fakeHost({ reader: 'paddle' }).h;
  const g = localContext(cfg('google'), { mangaLocal: h });
  assert.deepEqual([g.translator, g.reader, g.model, g.plamoFp], ['google', 'paddle', 'local', undefined]);
  const s = cfg('plamo');
  const p = localContext(s, { mangaLocal: h });
  assert.deepEqual([p.translator, p.model, p.plamoFp], ['plamo', 'local', glossaryFingerprint(s)]);
  for (const v of ['claude', 'bing', undefined]) {
    const c = localContext(cfg(v), {});
    assert.deepEqual([c.translator, c.model, c.reader], ['claude', 'opus', 'manga-ocr'], String(v));
  }
});

test('暫時改用 Google（deps.engine）：蓋過設定的 Claude、不自檢、不呼叫 Claude；和選 Google 共用同一份快取；同一張圖同時有 Claude 與 Google 兩件時各做各的', async () => {
  const cfg = deepMerge(defaultConfig(), { image: { translator: 'claude' } });
  const c = localContext(cfg, { engine: 'google' });
  assert.deepEqual([c.translator, c.temporary, c.model], ['google', true, 'local']);
  assert.equal(localContext(cfg, {}).temporary, false);
  const t = makeDeps({ settings: { image: { translator: 'claude' } } });
  const byGoogle = { ...t.deps, engine: 'google' };
  const v = await run(req(), byGoogle);
  assert.deepEqual(v.result.blocks.map((b) => b.dst), ['QZDST:QZSRC1', 'QZDST:QZSRC2', 'QZDST:QZSRC3']);
  assert.deepEqual([t.isolation.calls, t.claude.calls.length, t.claudeText.calls.length], [0, 0, 0]);
  assert.ok(await has(t.deps.cache, localRenderCacheKey(keyArgs())));
  const both = makeDeps({ settings: { image: { translator: 'claude' } } });
  const viaClaude = translateImage(req(), both.deps);
  const viaGoogle = translateImage(req(), { ...both.deps, engine: 'google' });
  assert.equal(imageStats(both.deps.queue).jobs, 2);
  await viaClaude.promise;
  assert.equal((await viaGoogle.promise).result.blocks[0].dst, 'QZDST:QZSRC1');
});

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------

test('本機路線走通：analyze → Google 翻譯 → render；回應只放畫上去的塊、有譯圖；寫文字與譯圖快取；紀錄 model=local route=manga；不呼叫 Claude、不自檢', async () => {
  const t = makeDeps();
  const v = await run(req(), t.deps);
  assert.equal(v.cached, false);
  assert.equal(v.result.width, W);
  assert.deepEqual(v.result.blocks.map((b) => b.dst), ['QZDST:QZSRC1', 'QZDST:QZSRC2', 'QZDST:QZSRC3']);
  assert.deepEqual(v.result.rendered, { mediaType: 'image/png', base64: SAMPLE_B64 });
  assert.equal(v.result.partial, undefined);
  assert.equal(t.host.calls.analyze.length, 1);
  assert.deepEqual(Object.keys(t.host.calls.analyze[0].payload).sort(), ['height', 'imageBase64', 'mediaType', 'width']);
  assert.equal(t.host.calls.render.length, 1);
  const rp = t.host.calls.render[0].payload;
  assert.equal(rp.targetLang, 'zh-TW');
  assert.equal(rp.blocks.length, 3);
  assert.deepEqual(rp.items, [{ id: 1, dst: 'QZDST:QZSRC1' }, { id: 2, dst: 'QZDST:QZSRC2' }, { id: 3, dst: 'QZDST:QZSRC3' }]);
  assert.equal(t.claude.calls.length, 0);
  assert.equal(t.claudeText.calls.length, 0);
  assert.equal(t.isolation.calls, 0, '本機路線不做 Claude 自檢');
  assert.ok(await has(t.deps.cache, localTextCacheKey(keyArgs())));
  assert.ok(await has(t.deps.cache, localRenderCacheKey(keyArgs())));
  const rows = t.deps.history.list();
  assert.equal(rows.length, 1);
  assert.equal(rows[0].model, 'local');
  assert.equal(rows[0].route, 'manga');
  assert.equal(rows[0].ok, true);
  assert.ok(t.logs.some((l) => /圖片翻譯 task=image route=local model=local translator=google .*blocks=3 cached=false .*result=ok/.test(l)), t.logs.join('\n'));
  const v2 = await run(req(), t.deps);
  assert.equal(v2.cached, true);
  assert.deepEqual(v2.result.blocks, v.result.blocks);
  assert.equal(t.host.calls.analyze.length, 1);
  assert.equal(t.host.calls.render.length, 1);
  assert.equal(t.google.calls.length, 1);
});

test('選 Google／PLaMo 完全不碰 Claude：有對話框、只有框外字、完全沒字、元件沒裝、維護中、worker 失敗、輸出不合、翻譯失敗——runClaude、自檢、Claude 版偵測與畫圖一次都不叫', async () => {
  const google = (code) => fakeGoogle({ error: Object.assign(new Error('x'), { code }) });
  const free = () => analyzeOk([freeBlk(1), freeBlk(2)], { why: 'no-bubble' });
  const none = () => analyzeOk([], { why: 'no-bubble' });
  const cases = [
    ['有對話框', {}, 3],
    ['只有框外字', { host: fakeHost({ analyze: free }) }, 2],
    ['完全沒字', { host: fakeHost({ analyze: none }) }, 0],
    ['元件沒裝', { host: fakeHost({ available: false }) }, 'MANGA_LOCAL_NOT_INSTALLED'],
    ['維護中', { maintenance: () => true }, 'COMPONENT_MAINTENANCE'],
    ['worker 失敗', { host: fakeHost({ analyze: () => renderError('IMAGE_RENDER_FAILED', 'crashed') }) }, 'IMAGE_RENDER_FAILED'],
    ['worker 載不起模型', { host: fakeHost({ analyze: () => renderError('IMAGE_RENDER_UNAVAILABLE', 'load:detector') }) }, 'IMAGE_RENDER_UNAVAILABLE'],
    ['舊協定的輸出（manga:false）', { host: fakeHost({ analyze: () => ({ ok: true, version: LOCAL_VERSION, manga: false, why: 'no-bubble' }) }) }, 'IMAGE_RENDER_FAILED'],
    ['畫圖失敗', { host: fakeHost({ analyze: free, render: () => renderError('IMAGE_RENDER_FAILED', 'renderer') }) }, 'IMAGE_RENDER_FAILED'],
    ['Google 限流', { host: fakeHost({ analyze: free }), google: google('GOOGLE_RATE_LIMITED') }, 'GOOGLE_RATE_LIMITED'],
    ['PLaMo 沒裝', { settings: { image: { translator: 'plamo' } }, plamo: fakePlamo({ errors: { QZSRC1: Object.assign(new Error('x'), { code: 'PLAMO_MISSING' }) } }) }, 'PLAMO_MISSING'],
  ];
  for (const oldRoute of [false, true]) {
    for (const [name, opts, want] of cases) {
      const label = `${name}${oldRoute ? '（有舊的「不是漫畫」紀錄）' : ''}`;
      const t = makeDeps({ ...opts, host: opts.host || fakeHost() });
      const c = noClaude();
      Object.assign(t.deps, c.over);
      if (oldRoute) await t.deps.cache.set(oldRouteKey(), { task: 'image-route', model: 'local', promptVersion: LOCAL_VERSION, data: { manga: false } });
      const before = t.host.calls.analyze.length;
      if (typeof want === 'number') {
        const v = await run(req(), t.deps);
        assert.equal(v.result.blocks.length, want, label);
        assert.equal(Boolean(v.result.rendered), want > 0, label);
        assert.equal(v.result.partial, undefined, label);
        assert.equal(t.host.calls.analyze.length, before + 1, `${label}：analyze 要被呼叫`);
      } else {
        await rejectsCode(run(req(), t.deps), want);
      }
      assert.deepEqual(c.calls, [], label);
      assert.equal(t.claude.calls.length + t.claudeText.calls.length, 0, label);
      const rows = t.deps.history.list();
      assert.deepEqual(rows.map((r) => [r.model, r.ok]), [['local', typeof want === 'number']], label);
    }
  }
});

test('文字快取命中 → 不 analyze、不翻譯、只畫圖；快取讀回來的 blocks 照同一套驗證', async () => {
  const t = makeDeps();
  await t.deps.cache.set(localTextCacheKey(keyArgs()), {
    task: 'image', model: 'local', promptVersion: LOCAL_VERSION, data: { route: 'local', width: W, height: H, blocks: [blk(1), blk(2)], items: [[2, '快取譯']] },
  });
  const v = await run(req(), t.deps);
  assert.deepEqual(v.result.blocks.map((b) => [b.src, b.dst]), [['QZSRC2', '快取譯']]);
  assert.equal(t.host.calls.analyze.length, 0);
  assert.equal(t.google.calls.length, 0);
  assert.equal(t.host.calls.render.length, 1);
  assert.equal(v.cached, true);
  const b = makeDeps();
  await b.deps.cache.set(localTextCacheKey(keyArgs()), {
    task: 'image', model: 'local', promptVersion: LOCAL_VERSION, data: { route: 'local', width: W, height: H, blocks: [blk(2)], items: [[2, 'x']] },
  });
  await run(req(), b.deps);
  assert.equal(b.host.calls.analyze.length, 1);
});

test('完全沒字的圖：不翻譯、不叫 render；回 blocks=[]、rendered=null、不標 partial（腳本據此顯示「沒有需要翻譯的文字」）；記一筆成功；再來命中快取，不寫路線紀錄', async () => {
  const t = makeDeps({ host: fakeHost({ analyze: () => analyzeOk([], { why: 'no-bubble' }) }) });
  const v = await run(req(), t.deps);
  assert.deepEqual(v.result, { width: W, height: H, blocks: [], rendered: null });
  assert.equal(t.google.calls.length + t.host.calls.render.length, 0);
  assert.equal(await has(t.deps.cache, oldRouteKey()), false);
  const v2 = await run(req(), t.deps);
  assert.equal(v2.cached, true);
  assert.deepEqual(v2.result, v.result);
  assert.equal(t.host.calls.analyze.length, 1);
  assert.ok(t.logs.some((l) => /漫畫本機找字 .* result=ok why=no-bubble color=0 blocks=0 /.test(l)), t.logs.join('\n'));
});

test('checkAnalyzeOutput：貼邊、讀不出來幾塊要和 skip 是 edge、unread 的塊數一致，截掉幾塊要是正整數而且剛好 200 塊；沒帶當 0（plans/yakuru-webtoon.md）', () => {
  const edge = [blk(1), blk(2, { skip: 'edge' })];
  const full = Array.from({ length: 200 }, (_, i) => blk(i + 1, { box: [1, 1, 5, 5], parts: [[1, 1, 5, 5]], bubble: null }));
  const unread = [blk(1), blk(2, { skip: 'unread' })];
  const counts = (res) => { const a = checkAnalyzeOutput(res, WH); return [a.edge, a.unread, a.overLimit]; };
  assert.deepEqual(counts(analyzeOk()), [0, 0, 0]);
  assert.deepEqual(counts(analyzeOk(edge, { edge: 1 })), [1, 0, 0]);
  assert.deepEqual(counts(analyzeOk(unread, { unread: 1 })), [0, 1, 0]);
  assert.deepEqual(counts(analyzeOk(full, { overLimit: 7 })), [0, 0, 7]);
  for (const bad of [analyzeOk(edge), analyzeOk(unread), analyzeOk(unread, { edge: 1 }), analyzeOk([blk(1)], { unread: 1 }), analyzeOk(edge, { edge: 2 }), analyzeOk([blk(1)], { edge: 1 }), analyzeOk([blk(1)], { overLimit: 1 }),
    analyzeOk(full, { overLimit: -1 }), analyzeOk(full, { overLimit: 1.5 }), analyzeOk(full, { overLimit: '1' })]) {
    assert.throws(() => checkAnalyzeOutput(bad, WH), (e) => e.code === 'IMAGE_RENDER_FAILED');
  }
});

test('貼邊、讀不出來與截掉的塊算沒翻到：回應標 partial；譯圖快取、只剩文字快取時再按一次也一樣（plans/yakuru-webtoon.md）', async () => {
  const full = Array.from({ length: 200 }, (_, i) => blk(i + 1, { box: [1, 1, 5, 5], parts: [[1, 1, 5, 5]], bubble: null, skip: i ? 'sfx' : null }));
  for (const [name, reply, blocks, missed] of [
    ['有貼邊也有翻的', analyzeOk([blk(1), blk(2, { skip: 'edge' })], { edge: 1 }), 1, 1],
    ['整張只有貼邊', analyzeOk([blk(1, { skip: 'edge' })], { edge: 1 }), 0, 1],
    ['有讀不出來也有翻的', analyzeOk([blk(1), blk(2, { skip: 'unread' }), blk(3, { skip: 'edge' })], { edge: 1, unread: 1 }), 1, 2],
    ['整張只有讀不出來', analyzeOk([blk(1, { skip: 'unread' })], { unread: 1 }), 0, 1],
    ['截掉', analyzeOk(full, { overLimit: 7 }), 1, 7],
  ]) {
    const t = makeDeps({ host: fakeHost({ analyze: () => reply }) });
    const v = await run(req(), t.deps);
    assert.deepEqual([v.result.blocks.length, v.result.partial, Boolean(v.result.rendered)], [blocks, true, blocks > 0], name);
    assert.ok(t.logs.some((l) => l.includes(`partial=true missed=${missed} `)), name);
    const again = await run(req(), t.deps);
    assert.deepEqual([again.cached, again.result], [true, v.result], name);

    const textOnly = makeDeps({ host: fakeHost({ analyze: () => reply }) });
    await textOnly.deps.cache.set(localTextCacheKey(keyArgs()), await t.deps.cache.get(localTextCacheKey(keyArgs())));
    assert.deepEqual((await run(req(), textOnly.deps)).result, v.result, name);
    assert.equal(textOnly.host.calls.analyze.length, 0, name);
  }
});

test('keptForeign：譯文照抄原文時，留著目標語言讀者看不懂的假名、諺文才算漏翻；數字、英文、符號、漢字、框外單獨的名字不算（plans/yakuru-webtoon-join.md）', () => {
  const free = { kind: 'free', bubble: null };
  for (const [src, targetLang, want, extra] of [
    ['まって…', 'zh-TW', true], ['マダ？', 'zh-CN', true], ['기다려', 'zh-TW', true], ['もう 帰る', 'en', true], ['네', 'ja', true], ['ﾏﾀﾞ', 'ko', true],
    ['まって…', 'ja', false], ['기다려', 'ko', false],
    ['100', 'zh-TW', false], ['EPISODE 01', 'zh-TW', false], ['……！？', 'zh-TW', false], ['第1話', 'zh-TW', false], ['王国', 'zh-TW', false], ['好的', 'zh-TW', false],
    ['ーッ！', 'zh-TW', false], ['っ…', 'zh-TW', false], ['・・・', 'zh-TW', false], ['ㅋㅋㅋ', 'zh-TW', false], ['3ヶ月', 'zh-TW', false], ['', 'zh-TW', false],
    ['가나다', 'zh-TW', false, free], ['・가나다', 'zh-TW', false, free], ['あいう えお', 'zh-TW', false, free], ['山田かな', 'zh-TW', false, free], ['作画：あいう', 'zh-TW', false, free],
    ['가나다', 'zh-TW', true], ['山田かな', 'zh-TW', true],
    ['가나 다라 마바', 'zh-TW', true, free], ['가나다라마', 'zh-TW', true, free], ['10개', 'zh-TW', true, free], ['(가나다 라마)', 'zh-TW', true, free],
    ['はやく来て！', 'zh-TW', true, free], ['ここから先は立入禁止です', 'zh-TW', true, free],
  ]) assert.equal(keptForeign(blk(1, { src, ...extra }), targetLang), want, `${src} → ${targetLang}${extra ? '（框外）' : ''}`);
});

test('譯文照抄原文、留著假名或諺文的塊算沒翻到（plans/yakuru-webtoon-join.md）：標 partial、快取照寫；譯圖快取、只剩文字快取時一樣；數字、英文不算；和沒翻成的塊不重複算', async () => {
  const same = new Set(['まって…', '기다려', '100', 'EPISODE 01']);
  const google = () => fakeGoogle({ same });
  for (const [name, srcs, targetLang, blocks, missed] of [
    ['一塊沒翻、一塊翻好', ['まって…', 'QZSRC2'], 'zh-TW', 1, 1],
    ['整張只有這種塊', ['まって…', '기다려'], 'zh-TW', 0, 2],
    ['數字與英文', ['100', 'EPISODE 01', 'QZSRC3'], 'zh-TW', 1, 0],
    ['本來就是目標語言', ['まって…', 'QZSRC2'], 'ja', 1, 0],
  ]) {
    const host = () => fakeHost({ analyze: () => analyzeOk(srcs.map((src, i) => blk(i + 1, { src }))) });
    const t = makeDeps({ google: google(), host: host() });
    const v = await run(req({ targetLang }), t.deps);
    assert.deepEqual([v.result.blocks.length, v.result.partial === true], [blocks, missed > 0], name);
    assert.equal(t.logs.some((l) => l.includes(`partial=true missed=${missed} `)), missed > 0, name);
    const again = await run(req({ targetLang }), t.deps);
    assert.deepEqual([again.cached, again.result, t.google.calls.length], [true, v.result, 1], name);
    const textOnly = makeDeps({ google: google(), host: host() });
    await textOnly.deps.cache.set(localTextCacheKey(keyArgs({ targetLang })), await t.deps.cache.get(localTextCacheKey(keyArgs({ targetLang }))));
    assert.deepEqual((await run(req({ targetLang }), textOnly.deps)).result, v.result, name);
    assert.equal(textOnly.google.calls.length, 0, name);
  }
  const both = [blk(1, { src: 'まって…' }), blk(2, { src: 'はやく' }), blk(3), blk(4, at(740, H, { skip: 'edge' }))];
  const failed = makeDeps({ google: fakeGoogle({ same, fail: new Set(['はやく']) }), host: fakeHost({ analyze: () => analyzeOk(both, { edge: 1 }) }) });
  assert.equal((await run(req(), failed.deps)).result.missedOther, 2);
  assert.equal(await has(failed.deps.cache, localTextCacheKey(keyArgs())), false);
});

test('選 Claude、PLaMo 時照抄原文的塊同一套規則（plans/yakuru-webtoon-join.md）', async () => {
  const blocks = [blk(1, { src: 'まて…' }), blk(2, { src: '100' }), blk(3)];
  const host = () => fakeHost({ analyze: () => analyzeOk(blocks) });
  const claudeText = { calls: [], fn: async (opts) => {
    claudeText.calls.push(opts);
    const data = { items: [[1, 'まて…'], [2, '100'], [3, '譯3']] };
    opts.validate(data);
    return { data, retried: false, rawEnvelope: {}, durationMs: 1 };
  } };
  const c = makeDeps({ settings: { image: { translator: 'claude' } }, host: host(), claudeText });
  const p = makeDeps({ settings: { image: { translator: 'plamo' } }, host: host(), plamo: fakePlamo({ reply: (lines) => lines.map((l) => (l.startsWith('QZSRC') ? `QZPL:${l}` : l)).join('\n') }) });
  for (const t of [c, p]) {
    const v = await run(req(), t.deps);
    assert.deepEqual([v.result.blocks.length, v.result.partial], [1, true]);
    assert.ok(t.logs.some((l) => l.includes('partial=true missed=1 ')));
    assert.equal((await run(req(), t.deps)).cached, true);
  }
  assert.equal(claudeText.calls.length, 1, '快取照寫，再按一次不再叫 Claude');
});

const at = (y1, y2, extra = {}) => ({ box: [10, y1, 40, y2], parts: [[10, y1, 40, y2]], bubble: null, ...extra });
test('seam：對話框離上下緣 2 px 內、框外字離邊不到一個字級、貼邊塊的成員框離邊 6 px 內；對不上的算較近那邊；都沒有就沒有（plans/yakuru-webtoon-join.md〈設計一〉第 2、9 節）', () => {
  const edge = (y1, y2, extra) => blk(1, at(y1, y2, { skip: 'edge', ...extra }));
  const free = (y1, y2, extra) => blk(1, at(y1, y2, { kind: 'free', font: 30, ...extra }));
  const frame = (y1, y2, extra) => blk(1, at(y1 + 20, y2 - 20, { bubble: [5, y1, 60, y2], ...extra }));
  for (const [name, blocks, want] of [
    ['沒有塊', [], undefined],
    ['都離邊遠', [frame(3, H - 3), blk(2, at(14, 40))], undefined],
    ['框外字離上緣不到一個字級', [free(29, 200)], { top: { edge: 0, bubble: true } }],
    ['框外字離下緣不到一個字級', [free(300, H - 29)], { bottom: { edge: 0, bubble: true } }],
    ['框外字剛好一個字級', [free(30, H - 30)], undefined],
    ['框外字讀不出來也算', [free(300, H - 5, { skip: 'unread' })], { bottom: { edge: 0, bubble: true } }],
    ['框外的頁碼、擬聲、邊欄、空的不算', ['pageno', 'sfx', 'margin', 'empty', 'runaway'].map((skip, i) => blk(i + 1, at(5, H - 5, { kind: 'free', font: 30, skip }))), undefined],
    ['框裡的字離邊近、框沒碰到', [blk(1, at(10, 60, { font: 30, bubble: [5, 4, 60, 90] }))], undefined],
    ['框碰上緣', [frame(2, 200)], { top: { edge: 0, bubble: true } }],
    ['框碰下緣', [frame(300, H - 2)], { bottom: { edge: 0, bubble: true } }],
    ['字貼上緣', [edge(6, 60)], { top: { edge: 1, bubble: false } }],
    ['字貼下緣', [edge(700, H - 6)], { bottom: { edge: 1, bubble: false } }],
    ['對不上、離下緣近', [edge(600, H - 7)], { bottom: { edge: 1, bubble: false } }],
    ['對不上、離上緣近', [edge(7, 100)], { top: { edge: 1, bubble: false } }],
    ['只有一個成員貼邊', [edge(50, 400, { box: [10, 0, 90, 400], parts: [[10, 90, 40, 400], [50, 0, 90, 300]] })], { top: { edge: 1, bubble: false } }],
    ['上下都有', [edge(0, 60), blk(2, at(700, H, { skip: 'edge' })), blk(3, at(710, H, { skip: 'edge', bubble: [5, 690, 60, H] }))], { top: { edge: 1, bubble: false }, bottom: { edge: 2, bubble: true } }],
  ]) assert.deepEqual(seamOf(blocks, WH), want, name);
});

test('talkFont：對話框台詞字級的中位數；沒有對話框台詞用全部要翻的；都沒有就沒有', () => {
  const free = { kind: 'free', bubble: null };
  assert.equal(talkFont([blk(1, { font: 20 }), blk(2, { font: 25 }), blk(3, { font: 60, ...free }), blk(4, { font: 90, skip: 'sfx' })]), 22.5);
  assert.equal(talkFont([blk(1, { font: 31, ...free }), blk(2, { skip: 'edge' })]), 31);
  assert.equal(talkFont([blk(1, { skip: 'edge' })]), undefined);
});

test('單張的 seam.font：現做、譯圖快取、只剩文字快取都有；算不出來就沒有；舊的譯圖快取沒有這欄、或值壞掉時其他欄位照回', async () => {
  const blocks = [blk(1, { font: 20 }), blk(2, { font: 25 }), blk(3, at(740, H, { skip: 'edge', font: 80 }))];
  const host = () => fakeHost({ analyze: () => analyzeOk(blocks, { edge: 1 }) });
  const t = makeDeps({ host: host() });
  const v = await run(req(), t.deps);
  const side = { bottom: { edge: 1, bubble: false } };
  assert.deepEqual(v.result.seam, { ...side, font: 22.5 });
  const again = await run(req(), t.deps);
  assert.deepEqual([again.cached, again.result], [true, v.result]);
  const textOnly = makeDeps({ host: host() });
  await textOnly.deps.cache.set(localTextCacheKey(keyArgs()), await t.deps.cache.get(localTextCacheKey(keyArgs())));
  assert.deepEqual((await run(req(), textOnly.deps)).result, v.result);
  const key = localRenderCacheKey(keyArgs());
  const saved = await t.deps.cache.get(key);
  for (const font of [undefined, 0, -1, '22', null]) {
    await t.deps.cache.set(key, { task: 'image', model: 'local', promptVersion: LOCAL_VERSION, data: { ...saved.data, seam: { ...side, font } } });
    const r = await run(req(), t.deps);
    assert.deepEqual([r.cached, r.result.seam, r.result.missedOther], [true, side, 0], String(font));
  }
  const none = makeDeps({ host: fakeHost({ analyze: () => analyzeOk([blk(1, at(740, H, { skip: 'edge' }))], { edge: 1 }) }) });
  assert.deepEqual((await run(req(), none.deps)).result.seam, side);
});

test('單張回 seam、missedOther：現做、譯圖快取、只剩文字快取三種都一樣；missedOther 不含貼邊、含沒翻成的；沒有 seam 的圖欄位和以前相同；壞掉的快取欄位不放行', async () => {
  const blocks = [blk(1), blk(2, at(740, H, { skip: 'edge' })), blk(3, { skip: 'unread' })];
  const host = () => fakeHost({ analyze: () => analyzeOk(blocks, { edge: 1, unread: 1 }) });
  const t = makeDeps({ host: host() });
  const v = await run(req(), t.deps);
  assert.deepEqual([v.result.seam, v.result.missedOther, v.result.partial], [{ bottom: { edge: 1, bubble: false }, font: 14 }, 1, true]);
  const again = await run(req(), t.deps);
  assert.deepEqual([again.cached, again.result], [true, v.result]);
  const textOnly = makeDeps({ host: host() });
  await textOnly.deps.cache.set(localTextCacheKey(keyArgs()), await t.deps.cache.get(localTextCacheKey(keyArgs())));
  assert.deepEqual((await run(req(), textOnly.deps)).result, v.result);
  const failed = makeDeps({ google: fakeGoogle({ fail: new Set(['QZSRC1']) }), host: fakeHost({ analyze: () => analyzeOk([blk(1), blk(2), blk(3, at(0, 40, { skip: 'edge' }))], { edge: 1 }) }) });
  assert.equal((await run(req(), failed.deps)).result.missedOther, 1);
  assert.deepEqual(Object.keys((await run(req(), makeDeps().deps)).result), ['width', 'height', 'blocks', 'rendered']);
  const key = localRenderCacheKey(keyArgs());
  const saved = await t.deps.cache.get(key);
  for (const bad of [{ seam: { top: 1 } }, { seam: { left: { edge: 1, bubble: true } } }, { seam: {} }, { seam: { font: 14 } }, { missedOther: -1 }, { missedOther: undefined }]) {
    await t.deps.cache.set(key, { task: 'image', model: 'local', promptVersion: LOCAL_VERSION, data: { ...saved.data, ...bad } });
    const r = await run(req(), t.deps);
    assert.deepEqual([r.cached, 'seam' in r.result, 'missedOther' in r.result], [true, false, false], JSON.stringify(bad));
  }
});

test('失敗不退回 Claude：元件沒裝 → MANGA_LOCAL_NOT_INSTALLED；worker 錯誤原樣；輸出不合 → IMAGE_RENDER_FAILED；紀錄一筆失敗；不寫快取', async () => {
  for (const translator of ['google', 'plamo']) {
    const u = makeDeps({ host: fakeHost({ available: false }), settings: { image: { translator } } });
    const e = await rejectsCode(run(req(), u.deps), 'MANGA_LOCAL_NOT_INSTALLED');
    assert.deepEqual([e.status, e.message, e.detail], [503, '缺「漫畫本機翻譯」元件，請到設定頁安裝，或把圖片翻譯改成 Claude', 'not-installed'], translator);
    assert.equal(u.claude.calls.length + u.claudeText.calls.length, 0, translator);
    assert.deepEqual(u.deps.history.list().map((r) => [r.ok, r.error.code]), [[false, 'MANGA_LOCAL_NOT_INSTALLED']], translator);
  }
  const nohost = makeDeps();
  nohost.deps.mangaLocal = undefined;
  await rejectsCode(run(req(), nohost.deps), 'MANGA_LOCAL_NOT_INSTALLED');
  for (const [analyze, code] of [
    [() => renderError('IMAGE_RENDER_FAILED', 'timeout'), 'IMAGE_RENDER_FAILED'],
    [() => renderError('IMAGE_TOO_LARGE', 'pixels'), 'IMAGE_TOO_LARGE'],
    [() => ({ ...analyzeOk(), version: 'old' }), 'IMAGE_RENDER_FAILED'],
  ]) {
    const t = makeDeps({ host: fakeHost({ analyze }) });
    await rejectsCode(run(req(), t.deps), code);
    assert.equal(t.claude.calls.length + t.claudeText.calls.length, 0);
    assert.equal(t.deps.history.list().length, 1);
    assert.equal(await has(t.deps.cache, localTextCacheKey(keyArgs())), false);
  }
  const r = makeDeps({ host: fakeHost({ render: () => renderError('IMAGE_RENDER_FAILED', 'renderer') }) });
  await rejectsCode(run(req(), r.deps), 'IMAGE_RENDER_FAILED');
  assert.equal(await has(r.deps.cache, localRenderCacheKey(keyArgs())), false);
  assert.ok(await has(r.deps.cache, localTextCacheKey(keyArgs())), '翻好的文字照寫（下次只重畫）');
  assert.equal(r.deps.history.list().length, 1);
});

test('翻譯：有塊沒翻 → 回應標 partial、兩把快取都不寫；Google 整批失敗 → 那個錯誤碼（GOOGLE_*）、不退回 Claude', async () => {
  const t = makeDeps({ google: fakeGoogle({ fail: new Set(['QZSRC2']) }) });
  const v = await run(req(), t.deps);
  assert.equal(v.result.partial, true);
  assert.deepEqual(v.result.blocks.map((b) => b.src), ['QZSRC1', 'QZSRC3']);
  assert.equal(await has(t.deps.cache, localTextCacheKey(keyArgs())), false);
  assert.equal(await has(t.deps.cache, localRenderCacheKey(keyArgs())), false);
  const g = makeDeps({ google: fakeGoogle({ error: Object.assign(new Error('x'), { code: 'GOOGLE_RATE_LIMITED' }) }) });
  const e = await rejectsCode(run(req(), g.deps), 'GOOGLE_RATE_LIMITED');
  assert.equal(e.status, 503);
  assert.equal(g.claude.calls.length, 0);
  assert.equal(g.host.calls.render.length, 0);
  const n = makeDeps({ google: fakeGoogle({ fail: new Set(['QZSRC1', 'QZSRC2', 'QZSRC3']) }) });
  await rejectsCode(run(req(), n.deps), 'GOOGLE_BAD_RESPONSE');
  assert.equal(n.host.calls.render.length, 0);
  assert.deepEqual(n.deps.history.list().map((r) => [r.model, r.ok]), [['local', false]]);
  assert.equal(await has(n.deps.cache, localTextCacheKey(keyArgs())), false);
  assert.equal(await has(n.deps.cache, localRenderCacheKey(keyArgs())), false);
  const ns = makeDeps({ google: fakeGoogle({ same: new Set(['QZSRC1']), fail: new Set(['QZSRC2', 'QZSRC3']) }) });
  await rejectsCode(run(req(), ns.deps), 'GOOGLE_BAD_RESPONSE');
  assert.equal(ns.host.calls.render.length, 0);
  assert.deepEqual(ns.deps.history.list().map((r) => [r.model, r.ok]), [['local', false]]);
  assert.equal(await has(ns.deps.cache, localTextCacheKey(keyArgs())), false);
  assert.equal(await has(ns.deps.cache, localRenderCacheKey(keyArgs())), false);
  const errs = Object.fromEntries([1, 2, 3].map((i) => [`QZSRC${i}`, Object.assign(new Error('x'), { code: 'PLAMO_INVALID' })]));
  const pn = makeDeps({ settings: { image: { translator: 'plamo' } }, plamo: fakePlamo({ errors: errs }) });
  await rejectsCode(run(req(), pn.deps), 'PLAMO_INVALID');
  assert.equal(pn.host.calls.render.length, 0);
  assert.deepEqual(pn.deps.history.list().map((r) => [r.model, r.ok]), [['local', false]]);
});

test('畫不上去的塊（drawnIds 少了）→ 回應只放畫上去的、標 partial；譯圖快取照寫（記住 missed），再來命中仍 partial', async () => {
  const t = makeDeps({ host: fakeHost({ missed: [2] }) });
  const v = await run(req(), t.deps);
  assert.equal(v.result.partial, true);
  assert.deepEqual(v.result.blocks.map((b) => b.src), ['QZSRC1', 'QZSRC3']);
  assert.ok(await has(t.deps.cache, localRenderCacheKey(keyArgs())));
  const v2 = await run(req(), t.deps);
  assert.equal(v2.cached, true);
  assert.equal(v2.result.partial, true);
});

test('全部都不用畫（全是 skip、或譯文等於原文）→ 不叫 render、回應 blocks=[]、rendered=null、不標 partial，快取照寫', async () => {
  const t = makeDeps({ host: fakeHost({ analyze: () => analyzeOk([blk(1, { skip: 'sfx' }), blk(2, { skip: 'pageno' })]) }) });
  const v = await run(req(), t.deps);
  assert.deepEqual(v.result.blocks, []);
  assert.equal(v.result.rendered, null);
  assert.equal(v.result.partial, undefined);
  assert.equal(t.host.calls.render.length, 0);
  assert.equal(t.google.calls.length, 0);
  assert.ok(await has(t.deps.cache, localRenderCacheKey(keyArgs())));
  const v2 = await run(req(), t.deps);
  assert.equal(v2.cached, true);
  assert.deepEqual(v2.result.blocks, []);
});

test('退 CPU（degraded）或實際讀字器和要求的不同 → 這次照回結果、不寫快取', async () => {
  const d = makeDeps({ host: fakeHost({ analyze: () => analyzeOk(undefined, { degraded: true, device: 'cpu' }) }) });
  const v = await run(req(), d.deps);
  assert.equal(v.result.blocks.length, 3);
  assert.equal(await has(d.deps.cache, localTextCacheKey(keyArgs())), false);
  assert.equal(await has(d.deps.cache, localRenderCacheKey(keyArgs())), false);
  const r = makeDeps({ host: fakeHost({ reader: 'paddle' }) });
  await run(req(), r.deps);
  assert.equal(await has(r.deps.cache, localTextCacheKey(keyArgs({ reader: 'paddle' }))), false);
  assert.equal(await has(r.deps.cache, localRenderCacheKey(keyArgs({ reader: 'paddle' }))), false);
  const rd = makeDeps({ host: fakeHost({ render: (p) => ({ ok: true, mediaType: 'image/png', base64: SAMPLE_B64, drawnIds: p.items.map((i) => i.id), degraded: true, device: 'cpu' }) }) });
  await run(req(), rd.deps);
  assert.equal(await has(rd.deps.cache, localRenderCacheKey(keyArgs())), false);
});

test('PLaMo：翻譯器選 plamo → 用 PLaMo 整頁一次翻、鍵帶指紋、log 有退回次數（Google 沒有）；致命錯誤 → 那個代碼（PLAMO_*），不退回 Claude', async () => {
  const t = makeDeps({ settings: { image: { translator: 'plamo' } } });
  const v = await run(req(), t.deps);
  assert.deepEqual(v.result.blocks.map((b) => b.dst), ['QZPL:QZSRC1', 'QZPL:QZSRC2', 'QZPL:QZSRC3']);
  assert.equal(t.google.calls.length, 0);
  assert.equal(t.plamo.calls.translate.length, 1);
  assert.ok(t.logs.some((l) => /漫畫本機翻譯 .* failed=0 joinFallback=0$/.test(l)));
  const g = makeDeps();
  await run(req(), g.deps);
  assert.ok(!g.logs.some((l) => l.includes('joinFallback')));
  assert.ok(await has(t.deps.cache, localRenderCacheKey(keyArgs({ translator: 'plamo', plamo: glossaryFingerprint(t.cfg) }))));
  const f = makeDeps({ settings: { image: { translator: 'plamo' } }, plamo: fakePlamo({ errors: { QZSRC1: Object.assign(new Error('x'), { code: 'PLAMO_MISSING' }) } }) });
  const e = await rejectsCode(run(req(), f.deps), 'PLAMO_MISSING');
  assert.equal(e.status, 503);
  assert.equal(f.claude.calls.length, 0);
});

test('取消：analyze 中取消（最後一位）→ CANCELLED、worker 那件收到中止；兩位共用時取消一位，另一位照常完成', async () => {
  const host = fakeHost({ hold: 'analyze' });
  const t = makeDeps({ host });
  const job = translateImage(req(), t.deps);
  await until(() => host.calls.analyze.length === 1, 'analyze 送出');
  assert.equal(job.cancel(), true);
  await rejectsCode(job.promise, 'CANCELLED');
  assert.equal(host.calls.analyze[0].opts.signal.aborted, true);
  assert.equal(t.deps.history.list().length, 0, '取消不記紀錄');
  const h2 = fakeHost({ hold: 'analyze' });
  const s = makeDeps({ host: h2 });
  const a = translateImage(req(), s.deps);
  const b = translateImage(req({ pageOrigin: 'https://other.example/' }), s.deps);
  await until(() => h2.calls.analyze.length === 1, 'analyze 送出');
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(a.cancel(), true);
  await rejectsCode(a.promise, 'CANCELLED');
  h2.open();
  const v = await b.promise;
  assert.equal(v.result.blocks.length, 3);
  assert.equal(h2.calls.analyze.length, 1);
  assert.equal(s.deps.history.list().length, 1);
});

// 高過 4096 的長圖：寬 690、高各差 1，內容才不同（plans/yakuru-webtoon.md〈切段只用在找字〉的期限）
const LONG = 5000;
function longReq(n, height = LONG) {
  const b = Buffer.alloc(64);
  Buffer.from('89504e470d0a1a0a', 'hex').copy(b);
  b.writeUInt32BE(13, 8);
  b.write('IHDR', 12, 'latin1');
  b.writeUInt32BE(690, 16);
  b.writeUInt32BE(height + n, 20);
  return req({ imageBase64: b.toString('base64') });
}
// 幾張圖同時讀磁碟快取，讀完的先後不定，排名額的順序跟著變；程式沒有保證這個順序，測順序的案例改用記憶體快取（plans/yakuru-webtoon-join.md）
function memoryCache() {
  const mem = new Map();
  return {
    get: async (key) => (mem.has(key) ? JSON.parse(mem.get(key)) : null),
    set: async (key, entry) => { mem.set(key, JSON.stringify(entry)); },
  };
}
function longDeps({ height = LONG, analyze = () => analyzeOk(), google, ...rest } = {}) {
  const order = [];
  const note = (name, fn) => (p) => { order.push(`${name}${p.height - height}`); return fn(p); };
  const host = fakeHost({
    analyze: note('找', analyze),
    render: note('貼', (p) => ({ ok: true, mediaType: 'image/png', base64: p.imageBase64, drawnIds: p.items.map((it) => it.id) })),
  });
  const t = makeDeps({ host, google, cache: memoryCache(), ...rest });
  return { ...t, order, renders: () => imageStats(t.deps.queue).renders };
}
const slowGoogle = () => {
  const g = fakeGoogle();
  const fast = g.translateBatch;
  g.translateBatch = async (...a) => { await new Promise((r) => { setTimeout(r, 20); }); return fast(...a); };
  return g;
};

test('長圖（高過 4096）找字到貼字之間不放名額：三張同時送，第一張不用等別張找字；4096 以內的照舊先輪著找字', async () => {
  const long = longDeps({ google: slowGoogle() });
  await Promise.all([1, 2, 3].map((n) => run(longReq(n), long.deps)));
  assert.deepEqual(long.order, ['找1', '貼1', '找2', '貼2', '找3', '貼3']);
  assert.deepEqual(long.renders(), { active: 0, waiting: 0 });

  const short = longDeps({ google: slowGoogle(), height: 4093 });
  await Promise.all([1, 2, 3].map((n) => run(longReq(n, 4093), short.deps)));
  assert.deepEqual(short.order.slice(0, 2), ['找1', '找2']);
});

test('長圖握著名額時：翻譯失敗、沒有要翻的字、找字輸出不合、翻譯到一半開始元件維護，名額都會放，下一張照跑', async () => {
  const boom = (at) => { const g = slowGoogle(); const real = g.translateBatch; let n = 0; g.translateBatch = async (...a) => { n += 1; if (n === at) throw Object.assign(new Error('x'), { code: 'GOOGLE_RATE_LIMITED' }); return real(...a); }; return g; };
  const once = (bad) => { let n = 0; return () => { n += 1; return n === 1 ? bad : analyzeOk(); }; };
  for (const [name, opts, code] of [
    ['翻譯失敗', { google: boom(1) }, 'GOOGLE_RATE_LIMITED'],
    ['沒有要翻的字', { analyze: once(analyzeOk([blk(1, { skip: 'sfx' })])) }, null],
    ['找字輸出不合', { analyze: once({ ...analyzeOk(), version: 'old' }) }, 'IMAGE_RENDER_FAILED'],
  ]) {
    const t = longDeps(opts);
    const first = run(longReq(1), t.deps);
    const second = run(longReq(2), t.deps);
    if (code) await rejectsCode(first, code); else assert.equal((await first).result.rendered, null, name);
    assert.equal((await second).result.blocks.length, 3, name);
    assert.deepEqual([t.order, t.renders()], [['找1', '找2', '貼2'], { active: 0, waiting: 0 }], name);
  }
  let busy = false;
  const g = fakeGoogle();
  const real = g.translateBatch;
  g.translateBatch = async (...a) => { busy = true; return real(...a); };
  const m = longDeps({ google: g, maintenance: () => busy });
  await rejectsCode(run(longReq(1), m.deps), 'COMPONENT_MAINTENANCE');
  assert.deepEqual(m.renders(), { active: 0, waiting: 0 });
});

test('長圖翻譯到一半取消、關機：就算翻譯沒有馬上停，名額也立刻放；取消後下一張照跑', async () => {
  const stuck = () => { const g = fakeGoogle(); const real = g.translateBatch; let n = 0; g.translateBatch = (...a) => { n += 1; return n === 1 ? new Promise(() => {}) : real(...a); }; g.count = () => n; return g; };
  const g = stuck();
  const t = longDeps({ google: g });
  const first = translateImage(longReq(1), t.deps);
  const second = run(longReq(2), t.deps);
  await until(() => g.count() === 1, '第一張翻譯中');
  await until(() => t.renders().waiting === 1, '第二張在排隊');
  assert.deepEqual(t.order, ['找1']);
  first.cancel();
  await rejectsCode(first.promise, 'CANCELLED');
  assert.equal((await second).result.blocks.length, 3);
  assert.deepEqual([t.order, t.renders()], [['找1', '找2', '貼2'], { active: 0, waiting: 0 }]);

  const g2 = stuck();
  const c = longDeps({ google: g2 });
  translateImage(longReq(1), c.deps).promise.catch(() => {});
  const waiting = rejectsCode(run(longReq(2), c.deps), 'SHUTTING_DOWN');
  await until(() => g2.count() === 1 && c.renders().waiting === 1, '一張翻譯中、一張排隊');
  c.ctl.abort();
  await waiting;
  assert.deepEqual(c.renders(), { active: 0, waiting: 0 });
});

test('放棄（取消）長圖之後再按一次：翻譯做完才放棄的，留著文字快取、只要重貼；找字中放棄的什麼都不留、從頭來', async () => {
  for (const [hold, kept] of [['render', true], ['analyze', false]]) {
    const host = fakeHost({ hold, render: (p) => ({ ok: true, mediaType: 'image/png', base64: p.imageBase64, drawnIds: p.items.map((it) => it.id) }) });
    const t = makeDeps({ host });
    const job = translateImage(longReq(1), t.deps);
    await until(() => host.calls[hold].length === 1, hold);
    job.cancel();
    await rejectsCode(job.promise, 'CANCELLED');
    host.open();
    const again = await run(longReq(1), t.deps);
    assert.deepEqual([again.result.blocks.length, host.calls.analyze.length, t.google.calls.length], [3, kept ? 1 : 2, 1], hold);
  }
});

test('維護鎖 → COMPONENT_MAINTENANCE（不叫 worker、不退回 Claude）；關機 → SHUTTING_DOWN', async () => {
  const m = makeDeps({ maintenance: () => true });
  await rejectsCode(run(req(), m.deps), 'COMPONENT_MAINTENANCE');
  assert.equal(m.host.calls.analyze.length, 0);
  assert.equal(m.claude.calls.length, 0);
  const host = fakeHost({ hold: 'analyze' });
  const c = makeDeps({ host });
  const p = run(req(), c.deps);
  const r = rejectsCode(p, 'SHUTTING_DOWN');
  await until(() => host.calls.analyze.length === 1, 'analyze 送出');
  c.ctl.abort();
  await r;
});

test('同工作的鍵含翻譯器：設定從 Google 改成 PLaMo 之後，同一張圖的請求不接上 Google 那份進行中的工作', async () => {
  const host = fakeHost({ hold: 'analyze' });
  const t = makeDeps({ host });
  const a = translateImage(req(), t.deps);
  await until(() => host.calls.analyze.length === 1, 'analyze 送出');
  t.cfg.image.translator = 'plamo';
  const b = translateImage(req(), t.deps);
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(host.calls.analyze.length, 1, '名額（state.render）一次一件：第二份等第一份放掉才 analyze');
  host.open();
  const [va, vb] = await Promise.all([a.promise, b.promise]);
  assert.equal(host.calls.analyze.length, 2, '另開一份（沒有接上 Google 那份）');
  assert.equal(va.result.blocks[0].dst, 'QZDST:QZSRC1');
  assert.equal(vb.result.blocks[0].dst, 'QZPL:QZSRC1');
});

test('log 不外漏：所有測試的 log 都不含原文、譯文與頁面路徑', () => {
  for (const logs of allLogs) {
    for (const l of logs) assert.ok(!/QZSRC|QZDST|QZPL|QZPAGE|快取譯|譯\d/.test(l), l);
  }
});
