'use strict';
// 選 Claude 時條漫走本機（plans/yakuru-webtoon-join.md〈設計二〉）：上下緊貼的切片（stacked）與高過 4096 的長圖先行判斷；worker、下載、切段、Claude 都是假的
const test = require('node:test');
const assert = require('node:assert/strict');

const { translateImage, validateImageRequest, imageStats, imageRenderCacheKey } = require('../image');
const { renderError } = require('../image-render');
const { deepMerge } = require('../config');
const { makeKey } = require('../cache');
const { setSplitterForTests, SPLIT_VERSION } = require('../image-long');
const { isComicPage, comicRouteKey, checkAnalyzeOutput, localTextCacheKey, LOCAL_VERSION } = require('../image-local');
const {
  SAMPLE, sha256, allLogs, rejectsCode, until, blk, freeBlk, analyzeOk, fakeHost, fakeClaudeText, pngHead, makeDeps, req, run,
} = require('../test-fixtures/image-local-kit');

const claudeDeps = (opts = {}) => makeDeps({ ...opts, settings: deepMerge({ image: { translator: 'claude' } }, opts.settings || {}) });
const counts = (t) => ({ text: t.claudeText.calls.length, image: t.claude.calls.length, analyze: t.host.calls.analyze.length, render: t.host.calls.render.length });
const routeOf = async (t, image, stacked, reader) => { const hit = await t.deps.cache.get(comicRouteKey(sha256(image), { stacked, reader })); return hit ? hit.data.comic : null; };
const idle = (t) => assert.deepEqual(imageStats(t.deps.queue), { jobs: 0, claude: 0, downloads: { active: 0, waiting: 0 }, renders: { active: 0, waiting: 0 } });
const settle = (ms = 30) => new Promise((r) => { setTimeout(r, ms); });

test('交件的 stacked：只收布林；true 才留下，false 與沒帶一樣；接縫帶了不看', () => {
  assert.equal(validateImageRequest(req({ stacked: true })).stacked, true);
  for (const r of [req(), req({ stacked: false })]) assert.equal('stacked' in validateImageRequest(r), false);
  for (const stacked of ['true', 1, null, {}]) assert.throws(() => validateImageRequest(req({ stacked })), (e) => e.status === 400 && e.code === 'INVALID_REQUEST');
  const url = 'https://img.example/a.png';
  assert.equal('stacked' in validateImageRequest({ join: { above: { url }, below: { url } }, stacked: 'x', targetLang: 'zh-TW' }), false);
});

test('isComicPage：直排塊過半時，stacked 只要 1 個直排對話框，沒帶的彩色頁要 2 個；單獨一張算漫畫的，stacked 也算', () => {
  const one = [blk(1), freeBlk(2, { dir: 'h' })];
  for (const [name, blocks, alone, stacked, color = 0.5] of [
    ['一個直排對話框', one, false, true], ['兩個直排對話框', [blk(1), blk(2)], true, true],
    ['直排都在框外', [freeBlk(1), freeBlk(2)], false, false],
    ['直排在框外、對話框是橫排', [freeBlk(1), blk(2, { dir: 'h' })], false, false],
    ['直排都在框外、幾乎沒有顏色', [freeBlk(1)], true, true, 0.0499], ['顏色剛好到門檻', [freeBlk(1)], false, false, 0.05],
    ['直排不到一半', [...one, blk(3, { dir: 'h' })], false, false], ['沒有直排', [blk(1, { dir: 'h' })], false, false], ['沒有塊', [], false, false],
  ]) {
    const page = { blocks, color };
    assert.deepEqual([isComicPage(page), isComicPage(page, { stacked: false }), isComicPage(page, { stacked: true })], [alone, alone, stacked], name);
  }
});

const slicePage = () => analyzeOk([blk(1, { bubble: [8, 0, 42, 62] })], { color: 0.5 });

test('彩色、只有一個直排對話框的切片：單獨一張由 Claude 讀圖；上下有緊貼的鄰圖就走本機、有 seam；兩種判斷各記各的', async () => {
  const t = claudeDeps({ host: fakeHost({ analyze: slicePage }) });
  const alone = await run(req(), t.deps);
  assert.equal('seam' in alone.result, false);
  assert.deepEqual(counts(t), { text: 0, image: 1, analyze: 1, render: 0 });
  const slice = await run(req({ stacked: true }), t.deps);
  assert.deepEqual(slice.result.seam, { top: { edge: 0, bubble: true }, font: 14 });
  assert.deepEqual(counts(t), { text: 1, image: 1, analyze: 2, render: 1 });
  assert.deepEqual([await routeOf(t, SAMPLE, false), await routeOf(t, SAMPLE, true)], [false, true]);
  assert.deepEqual((await run(req(), t.deps)).result, alone.result, '沒帶的仍是讀圖那份');
  assert.deepEqual((await run(req({ stacked: true }), t.deps)).result, slice.result);
  assert.deepEqual(counts(t), { text: 1, image: 1, analyze: 2, render: 1 }, '兩種都用快取');
});

test('stacked 的切片只剩文字快取（沒有路線紀錄）：有直排對話框就能確定，不重找字', async () => {
  const t = claudeDeps({ host: fakeHost({ analyze: slicePage }) });
  await run(req({ stacked: true }), t.deps);
  const { cache } = t.deps;
  const lost = comicRouteKey(sha256(SAMPLE), { stacked: true });
  let hidden = true;
  t.deps.cache = { get: async (k) => (k === lost && hidden ? null : cache.get(k)), set: async (k, v) => { if (k === lost) hidden = false; return cache.set(k, v); } };
  assert.equal((await run(req({ stacked: true }), t.deps)).cached, true);
  assert.equal(hidden, false, '補記');
  assert.equal(counts(t).analyze, 1);
});

test('同一張圖同時有 stacked 與沒帶的：各自判斷，不會互相借結論；選 Google 時不分、共用一件', async () => {
  for (const order of [[false, true], [true, false]]) {
    const t = claudeDeps({ host: fakeHost({ analyze: slicePage }) });
    const got = await Promise.all(order.map((stacked) => run(req({ stacked }), t.deps)));
    assert.deepEqual(got.map((v) => 'seam' in v.result), order);
    idle(t);
  }
  const g = makeDeps({ host: fakeHost({ analyze: slicePage }) });
  await Promise.all([true, false].map((stacked) => run(req({ stacked }), g.deps)));
  assert.equal(g.host.calls.analyze.length, 1);
});

// ---- 橫排韓文切片（plans/yakuru-webtoon-join.md〈設計二〉「高 4096 以內的橫排切片」）----
const line = (n, extra = {}) => ({ dir: 'h', src: '가'.repeat(n), ...extra });
const talk = (n, extra) => blk(1, line(n, extra));
const plain = (n, extra) => freeBlk(2, line(n, extra));
const koreanPage = (blocks = [talk(3), plain(7)], extra = {}) => analyzeOk(blocks, { reader: 'paddle', color: 0.5, ...extra });
const koreanDeps = (opts = {}) => claudeDeps({ host: fakeHost({ analyze: () => koreanPage(), reader: 'paddle' }), ...opts });
const LOCAL_ONCE = { text: 1, image: 0, analyze: 1, render: 1 };
const READ_ONCE = { text: 0, image: 1, analyze: 1, render: 0 };

test('isComicPage：stacked 的韓文頁要讀字器是 PaddleOCR-VL、諺文過半、好對話框的字佔 0.30 以上，三項都成立', () => {
  const wide = (w) => ({ bubble: [0, 8, w, 62] });
  for (const [name, blocks, want, page, stacked = true] of [
    ['剛好 0.30', [talk(3), plain(7)], true],
    ['0.29', [talk(29), plain(71)], false],
    ['沒有 stacked', [talk(9), plain(1)], false, {}, false],
    ['讀字器不對', [talk(9), plain(1)], false, { reader: 'manga-ocr' }],
    ['沒給讀字器', [talk(9), plain(1)], false, { reader: undefined }],
    ['沒給圖寬', [talk(9), plain(1)], false, { width: undefined }],
    ['諺文剛好一半', [talk(0, { src: '가가가AB漢' })], false],
    ['諺文過半，數字、標點、底線不算字母', [talk(0, { src: '가가A 1234567_…!' })], true],
    ['日文', [talk(0, { src: 'まって' })], false],
    ['數字、底線算在佔比裡，標點與空白不算', [talk(3), plain(0, { src: '가가123_7 …!' })], true],
    ['佔比的分母含數字', [talk(3), plain(0, { src: '가가123_78' })], false],
    ['分數 0.85 算', [talk(3, { score: 0.85 }), plain(7)], true],
    ['分數 0.8499 不算', [talk(3, { score: 0.8499 }), plain(7)], false],
    ['框寬剛好八成算', [talk(3, wide(960)), plain(7)], true],
    ['框寬超過八成不算', [talk(3, wide(961)), plain(7)], false],
    ['讀不出來、失控的塊兩邊都不算', [talk(3), plain(7), blk(3, line(50, { skip: 'runaway' })), freeBlk(4, line(50, { skip: 'empty' }))], true],
    ['失控的塊在好對話框外也不算', [talk(3), plain(7), freeBlk(3, line(50, { skip: 'runaway' }))], true],
    ['其他不翻的塊照算', [talk(3), plain(7), freeBlk(3, line(1, { skip: 'sfx' }))], false],
    ['直排過半但都在框外，仍看韓文這條', [talk(3), plain(4, { dir: 'v' }), freeBlk(3, line(3, { dir: 'v' }))], true],
    ['同上，佔比不到', [talk(2), plain(4, { dir: 'v' }), freeBlk(3, line(4, { dir: 'v' }))], false],
    ['同上，沒有 stacked', [talk(3), plain(4, { dir: 'v' }), freeBlk(3, line(3, { dir: 'v' }))], false, {}, false],
    ['沒有字', [talk(0)], false], ['沒有塊', [], false],
  ]) assert.equal(isComicPage({ blocks, color: 0.5, reader: 'paddle', width: 1200, ...page }, { stacked }), want, name);
});

test('橫排韓文切片走本機：只把文字交給 Claude、有 seam、記住；沒有 stacked 的同一張仍由 Claude 讀圖', async () => {
  const t = koreanDeps({ host: fakeHost({ analyze: () => koreanPage([talk(3, { bubble: [8, 0, 42, 62] }), plain(7)]), reader: 'paddle' }) });
  const v = await run(req({ stacked: true }), t.deps);
  assert.deepEqual([counts(t), v.result.seam.top], [LOCAL_ONCE, { edge: 0, bubble: true }]);
  assert.equal(await routeOf(t, SAMPLE, true, 'paddle'), true);
  assert.equal((await run(req({ stacked: true }), t.deps)).cached, true);
  assert.deepEqual(counts(t), LOCAL_ONCE);
  assert.equal('seam' in (await run(req(), t.deps)).result, false);
  assert.deepEqual(counts(t), { text: 1, image: 1, analyze: 2, render: 1 });
  idle(t);
});

test('橫排切片不合條件：由 Claude 讀圖，記住，不再找字', async () => {
  for (const blocks of [[talk(29), plain(71)], [talk(0, { src: '가가AB' })]]) {
    const t = koreanDeps({ host: fakeHost({ analyze: () => koreanPage(blocks), reader: 'paddle' }) });
    assert.equal('seam' in (await run(req({ stacked: true }), t.deps)).result, false);
    await run(req({ stacked: true, targetLang: 'en' }), t.deps);
    assert.deepEqual([counts(t), await routeOf(t, SAMPLE, true, 'paddle')], [{ ...READ_ONCE, image: 2 }, false]);
  }
});

test('橫排韓文切片本機失敗：照舊由 Claude 讀圖', async () => {
  const fail = () => { throw renderError('IMAGE_RENDER_FAILED', 'x'); };
  for (const [host, want] of [[{ analyze: fail }, READ_ONCE], [{ analyze: () => koreanPage(), render: fail }, { ...LOCAL_ONCE, image: 1 }]]) {
    const t = koreanDeps({ host: fakeHost({ reader: 'paddle', ...host }) });
    await run(req({ stacked: true }), t.deps);
    assert.deepEqual(counts(t), want);
    idle(t);
  }
});

test('橫排韓文切片退回別的讀字器：這次由 Claude 讀圖、不記判定，讀字器恢復就走本機；兩種讀字器各記各的', async () => {
  const [vl, fallback] = ['paddle', 'manga-ocr'].map((r) => comicRouteKey(sha256(SAMPLE), { stacked: true, reader: r }));
  assert.notEqual(vl, fallback, '兩種讀字器的路線紀錄鍵不同');
  let reader = 'manga-ocr';
  const t = koreanDeps({ host: fakeHost({ analyze: () => koreanPage(undefined, { reader }), reader: 'paddle' }) });
  await run(req({ stacked: true }), t.deps);
  assert.deepEqual([counts(t), await routeOf(t, SAMPLE, true, 'paddle')], [READ_ONCE, null]);
  reader = 'paddle';
  await run(req({ stacked: true }), t.deps);
  assert.deepEqual([counts(t), await routeOf(t, SAMPLE, true, 'paddle')], [{ text: 1, image: 1, analyze: 2, render: 1 }, true]);
  const other = koreanDeps({ cache: t.deps.cache, host: fakeHost({ analyze: () => koreanPage(undefined, { reader: 'manga-ocr' }), reader: 'manga-ocr' }) });
  await run(req({ stacked: true, targetLang: 'en' }), other.deps);
  assert.deepEqual([counts(other), await routeOf(other, SAMPLE, true, 'manga-ocr')], [READ_ONCE, false]);
});

test('舊規則記的「一般圖片」「是漫畫」都不再算數，重新判斷', async () => {
  const freePage = () => analyzeOk([freeBlk(1)], { reader: 'paddle', color: 0.5 });
  for (const version of ['comic-rule-v2', 'comic-rule-v3']) {
    for (const [comic, analyze, want] of [[false, () => koreanPage(), LOCAL_ONCE], [true, freePage, READ_ONCE]]) {
      const t = koreanDeps({ host: fakeHost({ analyze, reader: 'paddle' }) });
      const old = { task: 'image-route', model: 'local', promptVersion: version };
      for (const reader of [undefined, 'paddle']) await t.deps.cache.set(makeKey({ ...old, input: { imageHash: sha256(SAMPLE), detector: LOCAL_VERSION, stacked: true, reader } }), { ...old, data: { comic } });
      await run(req({ stacked: true }), t.deps);
      assert.deepEqual([counts(t), await routeOf(t, SAMPLE, true, 'paddle')], [want, !comic], version);
    }
  }
});

test('橫排韓文切片只剩文字快取：看得出來就直接用；缺分數或框就重跑找字，不猜', async () => {
  const first = koreanDeps();
  await run(req({ stacked: true }), first.deps);
  const { model, thinking } = first.claudeText.calls[0];
  const key = localTextCacheKey({ imageHash: sha256(SAMPLE), targetLang: 'zh-TW', translator: 'claude', reader: 'paddle', model, thinking });
  const saved = await first.deps.cache.get(key);
  assert.ok(saved, '文字快取的鍵');
  for (const [drop, want] of [[null, { text: 0, image: 0, analyze: 0, render: 1 }], ['score', LOCAL_ONCE], ['bubble', LOCAL_ONCE]]) {
    const entry = structuredClone(saved);
    if (drop) delete entry.data.blocks[0][drop];
    const t = koreanDeps();
    await t.deps.cache.set(key, entry);
    await run(req({ stacked: true }), t.deps);
    assert.deepEqual([counts(t), await routeOf(t, SAMPLE, true, 'paddle')], [want, true], String(drop));
  }
});

// ---- 高 4096 以內：worker 找完字就能確定不是漫畫的不讀字（plans/yakuru-image-route-gate.md）----
const pageGated = (extra = {}) => analyzeOk([], { reader: 'paddle', color: 0.5, gated: true, ms: { detect: 5, ocr: 0, total: 6 }, ...extra });
const gatedDeps = (extra, opts = {}) => koreanDeps({ host: fakeHost({ analyze: () => pageGated(extra), reader: 'paddle' }), ...opts });

test('pageGate：選 Claude 時單獨一張帶 single、上下緊貼的帶 stacked；選 Google、PLaMo 都不帶', async () => {
  const sent = async (t, r) => { await run(r, t.deps); return t.host.calls.analyze.map((c) => c.payload.pageGate); };
  assert.deepEqual(await sent(claudeDeps(), req()), ['single']);
  assert.deepEqual(await sent(claudeDeps(), req({ stacked: true })), ['stacked']);
  for (const translator of ['google', 'plamo']) {
    for (const stacked of [false, true]) {
      const t = makeDeps({ settings: { image: { translator } } });
      assert.deepEqual([await sent(t, req({ stacked })), 'pageGate' in t.host.calls.analyze[0].payload], [[undefined], false], translator);
    }
  }
});

test('worker 找完字就擋下：由 Claude 讀圖、記住，第二次走路線紀錄、不再叫 worker；沒擋下的 log 不多字', async () => {
  for (const stacked of [false, true]) {
    const t = gatedDeps();
    await run(req({ stacked }), t.deps);
    assert.deepEqual([counts(t), await routeOf(t, SAMPLE, stacked, 'paddle')], [READ_ONCE, false]);
    assert.ok(t.logs.some((l) => /漫畫本機找字 .* pageGated=true/.test(l)), t.logs.join('\n'));
    assert.ok(t.logs.some((l) => /圖片翻譯路線 .* reason=not-comic$/.test(l)), t.logs.join('\n'));
    await run(req({ stacked, targetLang: 'en' }), t.deps);
    assert.deepEqual(counts(t), { ...READ_ONCE, image: 2 });
    assert.ok(t.logs.some((l) => /reason=route-cached/.test(l)));
    idle(t);
  }
  const read = koreanDeps();
  await run(req({ stacked: true }), read.deps);
  assert.deepEqual([counts(read), read.logs.some((l) => /pageGated/.test(l))], [LOCAL_ONCE, false]);
});

test('擋下但退了處理器，或緊貼時讀字器和要求的不同：這次由 Claude 讀圖、不記；單獨一張和讀字器無關，照記', async () => {
  const cpu = { degraded: true, device: 'cpu', reader: 'manga-ocr' };
  for (const [extra, stacked, want] of [[cpu, false, null], [cpu, true, null], [{ reader: 'manga-ocr' }, true, null], [{ reader: 'manga-ocr' }, false, false]]) {
    const t = gatedDeps(extra);
    await run(req({ stacked }), t.deps);
    assert.deepEqual([counts(t), await routeOf(t, SAMPLE, stacked, 'paddle')], [READ_ONCE, want], JSON.stringify([extra, stacked]));
  }
});

test('擋下卻有塊、gated 不是布林、多帶 comic：當成回應不合，由 Claude 讀圖、不記，下次再試；沒要卻回 gated 的（選 Google）整件失敗', async () => {
  for (const extra of [{ blocks: [blk(1)] }, { gated: 'yes' }, { comic: { area: 0, text: null } }, { overLimit: 1 }]) {
    const t = gatedDeps(extra);
    await run(req(), t.deps);
    assert.deepEqual([counts(t), await routeOf(t, SAMPLE, false, 'paddle')], [READ_ONCE, null], JSON.stringify(extra));
    assert.ok(t.logs.some((l) => /reason=analyze-failed/.test(l)), t.logs.join('\n'));
    await run(req({ targetLang: 'en' }), t.deps);
    assert.equal(counts(t).analyze, 2);
  }
  const g = makeDeps({ host: fakeHost({ analyze: () => pageGated(), reader: 'paddle' }) });
  await rejectsCode(run(req(), g.deps), 'IMAGE_RENDER_FAILED');
});

// ---- 長圖（plans/yakuru-webtoon-join.md〈設計二〉「worker 的介面」）----
const TALL = pngHead(690, 5000);
const tallReq = (extra = {}) => req({ imageBase64: TALL.toString('base64'), ...extra });
const comicBlocks = () => [blk(1, { dir: 'h' }), blk(2, { dir: 'h' })];
const gateOk = (comic, blocks = comicBlocks(), extra = {}) => analyzeOk(blocks, { reader: 'paddle', color: 0.6, comic, ...extra });
const isWebtoon = () => gateOk({ area: 0.4, text: 0.3 });
const gatedOut = () => gateOk({ area: 0.19, text: null }, [], { gated: true });
const sameSize = (p) => ({ ok: true, rid: 2, mediaType: 'image/png', base64: p.imageBase64, stats: {}, drawnIds: p.items.map((it) => it.id) });

function useSplitter() {
  const calls = [];
  setSplitterForTests({
    available: () => true,
    split: async (o) => {
      calls.push(o);
      return [[0, 2500, 'blank'], [2500, 5000, 'end']].map(([y0, y1, end], index) => ({
        index, y0, y1, width: o.width, height: y1 - y0, hardTop: false, hardBottom: false, end, mediaType: 'image/jpeg', buffer: Buffer.from(`part${index}`),
      }));
    },
  });
  return calls;
}
test.afterEach(() => setSplitterForTests(null));

function tallDeps({ analyze = isWebtoon, reader = 'paddle', hold, available, ...rest } = {}) {
  const split = useSplitter();
  return { ...claudeDeps({ host: fakeHost({ analyze, reader, hold, available, render: sameSize }), ...rest }), split };
}
const READ_BY_CLAUDE = { text: 0, image: 2, analyze: 1, render: 0 };

test('長圖是條漫（橫排、對話框裡的字 ≥ 0.30）：找字帶門檻、只要顯示卡＋PaddleOCR-VL；只把文字交給 Claude、本機貼回、不切段；記住、再來用快取', async () => {
  const t = tallDeps();
  const v = await run(tallReq(), t.deps);
  assert.deepEqual(v.result.blocks.map((b) => b.dst), ['譯1', '譯2']);
  assert.deepEqual(counts(t), { text: 1, image: 0, analyze: 1, render: 1 });
  assert.equal(t.split.length, 0);
  const { payload, opts } = t.host.calls.analyze[0];
  assert.equal(payload.comicGate, 0.2);
  assert.equal('pageGate' in payload, false, '兩種先行判斷不會同時帶');
  assert.deepEqual(opts.needs, { reader: 'paddle', device: 'cuda' });
  assert.equal(await routeOf(t, TALL), true);
  assert.equal((await run(tallReq({ stacked: true }), t.deps)).cached, true, '長圖不看 stacked');
  assert.deepEqual(counts(t), { text: 1, image: 0, analyze: 1, render: 1 });
  idle(t);
});

test('長圖不是條漫（找完字就擋下、或對話框裡的字 < 0.30）：切段給 Claude 讀圖；記住，第二次不再找字', async () => {
  for (const analyze of [gatedOut, () => gateOk({ area: 0.3, text: 0.2999 })]) {
    const t = tallDeps({ analyze });
    const v = await run(tallReq(), t.deps);
    assert.deepEqual(v.result.blocks.map((b) => b.box[1]), [10, 2510]);
    assert.equal('seam' in v.result, false);
    assert.deepEqual([counts(t), t.split.length, await routeOf(t, TALL)], [READ_BY_CLAUDE, 1, false]);
    await run(tallReq({ targetLang: 'en' }), t.deps);
    assert.deepEqual([counts(t).analyze, t.split.length], [1, 2], '別的語言也沿用判定');
    assert.deepEqual(t.deps.history.list().map((r) => r.ok), [true, true]);
    idle(t);
  }
});

test('長圖的條件不符 → 完全照舊：讀字器不是 PaddleOCR-VL、元件沒裝時不叫 worker；選 Google 不帶門檻，4096 以下只帶 pageGate', async () => {
  for (const opts of [{ reader: 'manga-ocr' }, { available: false }]) {
    const t = tallDeps(opts);
    await run(tallReq(), t.deps);
    assert.deepEqual([counts(t), t.split.length], [{ ...READ_BY_CLAUDE, analyze: 0 }, 1]);
  }
  const plain = () => analyzeOk(undefined, { reader: 'paddle' });
  const g = makeDeps({ host: fakeHost({ analyze: plain, reader: 'paddle', render: sameSize }) });
  await run(tallReq(), g.deps);
  const s = claudeDeps({ host: fakeHost({ analyze: plain, reader: 'paddle' }) });
  await run(req(), s.deps);
  for (const [t, extra] of [[g, []], [s, ['pageGate']]]) {
    const { payload, opts } = t.host.calls.analyze[0];
    assert.deepEqual([Object.keys(payload).sort(), 'needs' in opts], [['height', 'imageBase64', 'mediaType', ...extra, 'width'], false]);
  }
});

test('長圖找字失敗、裝置不對、途中退處理器、回應少了 comic、貼字失敗：這次改由 Claude 讀圖，不記判定，下次再試', async () => {
  const noComic = () => { const a = isWebtoon(); delete a.comic; return a; };
  for (const [name, analyze] of [
    ['失敗', () => renderError('IMAGE_RENDER_FAILED', 'timeout')], ['裝置不對', () => renderError('IMAGE_RENDER_FAILED', 'wrong-worker')],
    ['退處理器', () => gateOk({ area: 0.1, text: 0.1 }, comicBlocks(), { degraded: true, device: 'cpu' })],
    ['讀字器不同', () => gateOk({ area: 0.4, text: 0.5 }, comicBlocks(), { reader: 'manga-ocr' })],
    ['沒有 comic', noComic], ['沒擋下卻沒讀字', () => gateOk({ area: 0.4, text: null })],
  ]) {
    const t = tallDeps({ analyze });
    assert.equal((await run(tallReq(), t.deps)).result.blocks.length, 2, name);
    assert.deepEqual([counts(t), await routeOf(t, TALL)], [READ_BY_CLAUDE, null], name);
    await run(tallReq({ targetLang: 'en' }), t.deps);
    assert.equal(counts(t).analyze, 2, name);
  }
  const t = tallDeps();
  t.host.h.render = async () => { throw renderError('IMAGE_RENDER_FAILED', 'x'); };
  assert.equal((await run(tallReq(), t.deps)).result.blocks.length, 2);
  assert.deepEqual([counts(t).text, counts(t).image], [1, 2]);
});

test('checkAnalyzeOutput：comic 只在有要門檻時收；比例要在 0～1；擋下的不能有塊、沒擋的一定要有字的比例', () => {
  const wh = { width: 690, height: 5000 };
  assert.deepEqual(checkAnalyzeOutput(isWebtoon(), wh, { gate: true }).comic, { area: 0.4, text: 0.3, gated: false });
  assert.deepEqual(checkAnalyzeOutput(gatedOut(), wh, { gate: true }).comic, { area: 0.19, text: null, gated: true });
  assert.equal('comic' in checkAnalyzeOutput(analyzeOk(), wh), false);
  assert.throws(() => checkAnalyzeOutput(isWebtoon(), wh), /./, '沒要卻多欄位');
  for (const [comic, extra] of [[undefined], [null], [{ area: 2, text: 0.5 }], [{ area: 0.3 }], [{ area: 0.3, text: -1 }], [{ area: 0.3, text: 0.5, x: 1 }], [{ area: 0.1, text: null }, { gated: true }], [{ area: 0.3, text: 0.5 }, { gated: 'yes' }]]) {
    assert.throws(() => checkAnalyzeOutput(gateOk(comic, comicBlocks(), extra), wh, { gate: true }), (e) => e.code === 'IMAGE_RENDER_FAILED', JSON.stringify([comic, extra]));
  }
});

test('長圖選 Claude：等 Claude 翻文字時放掉 render 名額，別張可以找字', async () => {
  let open;
  const gate = new Promise((r) => { open = r; });
  const claudeText = fakeClaudeText();
  const { fn } = claudeText;
  claudeText.fn = async (o) => { const out = await fn(o); await gate; return out; };
  const t = tallDeps({ claudeText });
  const first = run(tallReq(), t.deps);
  await until(() => claudeText.calls.length === 1, '第一張在翻');
  assert.deepEqual(imageStats(t.deps.queue).renders, { active: 0, waiting: 0 });
  const second = run(tallReq({ imageBase64: pngHead(690, 5000, { mark: 1 }).toString('base64') }), t.deps);
  await until(() => claudeText.calls.length === 2, '第二張也開始翻');
  open();
  await Promise.all([first, second]);
  idle(t);
});

test('先行判斷有期限（圖片時限的四分之一，從收件算）：找字太久、或排隊等名額太久 → 當下改由 Claude 讀圖，不記判定、名額還回', async () => {
  const slow = tallDeps({ hold: 'analyze', settings: { timeouts: { image: 2 } } });
  const t0 = Date.now();
  assert.equal((await run(tallReq(), slow.deps)).result.blocks.length, 2);
  assert.ok(Date.now() - t0 >= 490 && Date.now() - t0 < 950, '到四分之一就改走');
  assert.deepEqual([counts(slow), await routeOf(slow, TALL)], [READ_BY_CLAUDE, null]);
  assert.ok(slow.logs.some((l) => /reason=gate-timeout/.test(l)));
  idle(slow);

  const busy = tallDeps({ hold: 'analyze', settings: { timeouts: { image: 1 } } });
  const blocker = translateImage(req(), busy.deps);
  await until(() => busy.host.calls.analyze.length === 1, '別張佔著名額');
  const waiting = run(tallReq(), busy.deps);
  await until(() => busy.logs.some((l) => /reason=gate-timeout/.test(l)), '等名額到期');
  assert.equal(busy.host.calls.analyze.length, 1, '沒送去找字');
  await until(() => imageStats(busy.deps.queue).renders.waiting === 1, '切段在等名額');
  busy.host.open();
  await Promise.all([blocker.promise, waiting]);
  idle(busy);
});

test('長圖先行判斷時取消、關機、開始維護：不改由 Claude 讀圖、不留名額', async () => {
  const c = tallDeps({ hold: 'analyze' });
  const job = translateImage(tallReq(), c.deps);
  await until(() => c.host.calls.analyze.length === 1, '找字中');
  job.cancel();
  await rejectsCode(job.promise, 'CANCELLED');
  await settle();
  const d = tallDeps({ hold: 'analyze' });
  const down = rejectsCode(run(tallReq(), d.deps), 'SHUTTING_DOWN');
  await until(() => d.host.calls.analyze.length === 1, '找字中');
  d.ctl.abort();
  await down;
  let checks = 0;
  const m = tallDeps({ maintenance: () => { checks += 1; return checks > 2; } });
  await rejectsCode(run(tallReq(), m.deps), 'COMPONENT_MAINTENANCE');
  for (const t of [c, d, m]) {
    assert.deepEqual([t.claude.calls.length, t.split.length], [0, 0]);
    idle(t);
  }
});

test('長圖的切段讀圖正在做時，同一張圖的後來請求接上去，不重做先行判斷；切段讀圖的鍵帶切段版本', async () => {
  let broken = true;
  const t = tallDeps({ analyze: () => (broken ? renderError('IMAGE_RENDER_FAILED', 'crashed') : isWebtoon()) });
  t.deps.fetchImage = async () => ({ buffer: TALL });
  const read = t.deps.runClaude;
  let open;
  const gate = new Promise((r) => { open = r; });
  t.deps.runClaude = async (o) => { const out = await read(o); await gate; return out; };
  const first = run(tallReq(), t.deps);
  await until(() => t.claude.calls.length === 2, '切段讀圖開始');
  broken = false;
  const second = run({ url: 'https://img.example/a.png', targetLang: 'zh-TW', maxBlocks: 200 }, t.deps);
  await until(() => t.logs.some((l) => /reason=one-stage-running/.test(l)) || t.host.calls.analyze.length > 1, '第二個請求選好路');
  open();
  await Promise.all([first, second]);
  assert.deepEqual([counts(t), t.split.length], [READ_BY_CLAUDE, 1]);
  assert.ok(await t.deps.cache.get(imageRenderCacheKey({ imageHash: sha256(TALL), targetLang: 'zh-TW', model: 'opus', split: SPLIT_VERSION })));
});

test('長圖已經由 Claude 讀圖翻好：再按一次直接用那份，不先判斷；別的語言沒有現成的才判斷', async () => {
  let down = true;
  const t = tallDeps({ analyze: () => (down ? renderError('IMAGE_RENDER_FAILED', 'crashed') : isWebtoon()) });
  const first = await run(tallReq(), t.deps);
  down = false;
  const again = await run(tallReq(), t.deps);
  assert.deepEqual([again.cached, again.result], [true, first.result]);
  assert.deepEqual([counts(t), await routeOf(t, TALL)], [READ_BY_CLAUDE, null]);
  await run(tallReq({ targetLang: 'en' }), t.deps);
  assert.deepEqual([counts(t), await routeOf(t, TALL)], [{ text: 1, image: 2, analyze: 2, render: 1 }, true]);
  assert.equal((await run(tallReq(), t.deps)).cached, true, '後來才知道是條漫，也不重做已經翻好的');
  assert.equal(counts(t).analyze, 2);
});

test('長圖的讀圖快取壞掉：當作沒有，照常先判斷', async () => {
  const t = tallDeps();
  const key = imageRenderCacheKey({ imageHash: sha256(TALL), targetLang: 'zh-TW', model: 'opus', split: SPLIT_VERSION });
  await t.deps.cache.set(key, { task: 'image', model: 'opus', promptVersion: 'x', data: { width: 690, height: 5000, blocks: [{ box: [10, 10, 200, 60], dir: 'h', src: 'A', dst: 'B' }], keep: [], rendered: null } });
  await run(tallReq(), t.deps);
  assert.deepEqual(counts(t), { text: 1, image: 0, analyze: 1, render: 1 });
});

// 假 worker 照 plans/yakuru-manga-local.md 第 5 節排隊：一件一件做、要先載模型；還沒輪到就取消的不做，做到一半取消的照樣做完才輪下一件
function queuedHost({ cold, analyzeMs, analyze }) {
  const host = fakeHost({ reader: 'paddle' });
  let line = null;
  host.h.analyze = (payload, opts) => {
    host.calls.analyze.push({ payload, opts });
    if (!line) line = settle(cold);
    return new Promise((resolve, reject) => {
      opts.signal.addEventListener('abort', () => reject(renderError('CANCELLED', 'aborted')), { once: true });
      line = line.then(() => (opts.signal.aborted ? null : settle(analyzeMs).then(() => resolve(analyze()))));
    });
  };
  return host;
}
const other = (mark) => pngHead(690, 5000, { mark }).toString('base64');

test('冷啟動、4 張長圖同時按：worker 一件一件做，每一張都在圖片時限的四分之一左右就開始切段讀圖', async () => {
  const split = useSplitter();
  const t = claudeDeps({ host: queuedHost({ cold: 800, analyzeMs: 800, analyze: gatedOut }), settings: { timeouts: { image: 4 } } });
  t.deps.queue.maxConcurrency = 4;
  const t0 = Date.now();
  const jobs = [1, 2, 3, 4].map((mark) => run(tallReq({ imageBase64: other(mark) }), t.deps));
  await until(() => split.length === 4, '4 張都開始切段');
  assert.ok(Date.now() - t0 < 1500, `${Date.now() - t0} ms`);
  await Promise.all(jobs);
});

const lateDeps = (opts = {}) => tallDeps({ hold: 'analyze', settings: { timeouts: { image: 1 } }, ...opts });
const timedOut = (t) => until(() => t.logs.some((l) => /reason=gate-timeout/.test(l)), '判斷到期');

test('判斷到期後 worker 才回來：只補記是不是條漫，這次仍用讀圖那份；等的時候不佔名額；記下的給別的語言用', async () => {
  for (const [analyze, comic] of [[isWebtoon, true], [gatedOut, false]]) {
    const t = lateDeps({ analyze });
    const v = await run(tallReq(), t.deps);
    assert.deepEqual([counts(t), await routeOf(t, TALL)], [READ_BY_CLAUDE, null]);
    idle(t);
    t.host.open();
    await until(async () => (await routeOf(t, TALL)) !== null, '補記');
    assert.equal(await routeOf(t, TALL), comic);
    assert.deepEqual([counts(t), (await run(tallReq(), t.deps)).result], [READ_BY_CLAUDE, v.result]);
    await run(tallReq({ targetLang: 'en' }), t.deps);
    assert.deepEqual(counts(t), comic ? { text: 1, image: 2, analyze: 2, render: 1 } : { ...READ_BY_CLAUDE, image: 4 });
    idle(t);
  }
});

test('晚到的結果不合格（退處理器、讀字器不同、失敗、少了 comic）：不補記，也沒有沒接住的錯誤', async () => {
  for (const analyze of [
    () => gateOk({ area: 0.4, text: 0.5 }, comicBlocks(), { degraded: true, device: 'cpu' }), () => gateOk({ area: 0.4, text: 0.5 }, comicBlocks(), { reader: 'manga-ocr' }),
    () => renderError('IMAGE_RENDER_FAILED', 'crashed'), () => gateOk(undefined),
  ]) {
    const t = lateDeps({ analyze });
    await run(tallReq(), t.deps);
    t.host.open();
    await settle();
    assert.equal(await routeOf(t, TALL), null);
  }
});

test('判斷到期、改由 Claude 讀圖之後取消或關機：晚到的結果不寫；同一張還有別人在等就照樣補記', async () => {
  for (const [how, wrote] of [['cancel', null], ['shutdown', null], ['one-left', true]]) {
    const t = lateDeps({ fetchImage: async () => ({ buffer: TALL }) });
    const read = t.deps.runClaude;
    let open;
    const gate = new Promise((r) => { open = r; });
    t.deps.runClaude = async (o) => {
      const out = await read(o);
      await Promise.race([gate, new Promise((r) => { o.signal.addEventListener('abort', r, { once: true }); })]);
      return out;
    };
    const job = translateImage(tallReq(), t.deps);
    const mate = how === 'one-left' ? translateImage({ url: 'https://img.example/a.png', targetLang: 'zh-TW', maxBlocks: 200 }, t.deps) : null;
    await timedOut(t);
    await until(() => t.claude.calls.length === 2, '讀圖中');
    if (how === 'shutdown') t.ctl.abort(); else job.cancel();
    await rejectsCode(job.promise, how === 'shutdown' ? 'SHUTTING_DOWN' : 'CANCELLED');
    t.host.open();
    await settle();
    open();
    if (mate) await mate.promise;
    assert.equal(await routeOf(t, TALL), wrote, how);
    await until(() => imageStats(t.deps.queue).jobs === 0 && imageStats(t.deps.queue).claude === 0, '收乾淨');
  }
});

test('晚到的判斷讓路：別張找字或接縫要用 worker 時就放棄補記，不讓它們排在後面', async () => {
  const url = 'https://img.example/a.png';
  const join = { join: { above: { url }, below: { url: 'https://img.example/b.png' } }, targetLang: 'zh-TW', pageOrigin: 'https://page.example' };
  for (const [body, cmd] of [[req(), 'analyze'], [join, 'joinAnalyze']]) {
    const t = lateDeps({ fetchImage: async (u) => ({ buffer: pngHead(600, 900, { mark: u === url ? 1 : 2 }) }) });
    await run(tallReq(), t.deps);
    const { signal } = t.host.calls.analyze[0].opts;
    assert.equal(signal.aborted, false);
    const job = translateImage(body, t.deps);
    job.promise.catch(() => {});
    await until(() => t.host.calls[cmd].some((c) => c.opts.signal !== signal), `${cmd} 開始`);
    assert.equal(signal.aborted, true, cmd);
    job.cancel();
    t.host.open();
    await settle();
    assert.equal(await routeOf(t, TALL), null);
    idle(t);
  }
});

test('log 不外漏：所有測試的 log 都不含原文、譯文與頁面路徑', () => {
  assert.doesNotMatch(allLogs.flat().join('\n'), /QZSRC|QZPAGE|譯\d/);
});
