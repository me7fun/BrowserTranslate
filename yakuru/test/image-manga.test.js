'use strict';
// 圖片翻譯選 Claude 時走哪條路（image-local.js 的 runLocalRoute 與 image.js，plans/yakuru-image-one-pipeline.md 第 1 節）：漫畫頁＝本機拆字＋只把文字交給 Claude＋本機貼回；沒裝元件時漫畫走內建漫畫流程；其他走一段式
const test = require('node:test');
const assert = require('node:assert/strict');

const { translateImage, imageRenderCacheKey } = require('../image');
const { renderError } = require('../image-render');
const { makeKey } = require('../cache');
const { TaskQueue } = require('../queue');
const { deepMerge } = require('../config');
const { LOCAL_VERSION, localTextCacheKey, localRenderCacheKey, isComicPage, comicRouteKey } = require('../image-local');
const {
  SAMPLE, W, H, sha256, SAMPLE_B64, allLogs, rejectsCode, until, blk, analyzeOk, fakeHost, fakeClaudeText, freeBlk, makeDeps, req, run,
  keyArgs, has,
} = require('../test-fixtures/image-local-kit');

const comicArgs = (extra = {}) => keyArgs({ translator: 'claude', model: 'opus', thinking: false, ...extra });
const oneStageKey = () => imageRenderCacheKey({ imageHash: sha256(SAMPLE), targetLang: 'zh-TW', model: 'opus', thinking: false });
const plainPage = () => analyzeOk([blk(1, { dir: 'h' }), blk(2, { dir: 'h' })]);
const claudeDeps = (opts = {}) => makeDeps({ ...opts, settings: deepMerge({ image: { translator: 'claude' } }, opts.settings || {}) });
const fail = (code, reason) => () => renderError(code, reason);
const countCalls = (t) => ({ text: t.claudeText.calls.length, image: t.claude.calls.length, analyze: t.host.calls.analyze.length, render: t.host.calls.render.length });

test('isComicPage：直排的塊至少一塊、而且佔全部（含不翻的）一半以上才算漫畫；是不是對話框不影響', () => {
  const page = (...dirs) => isComicPage({ blocks: dirs.map((dir, i) => blk(i + 1, { dir })) });
  assert.deepEqual([page('v'), page('v', 'h'), page('v', 'h', 'h'), page('h', 'h'), page()], [true, true, false, false, false]);
  assert.equal(isComicPage({ blocks: [freeBlk(1), freeBlk(2)] }), true, '沒有對話框的直排頁');
  assert.equal(isComicPage({ blocks: [blk(1), blk(2, { dir: 'h', skip: 'sfx' }), blk(3, { dir: 'h', skip: 'sfx' })] }), false, '不翻的塊也算進總數');
});

test('Claude 的快取鍵：和 Google 不同；模型、思考、提示版本都換鍵；Google 的鍵不受模型與思考影響', () => {
  for (const key of [localTextCacheKey, localRenderCacheKey]) {
    const base = key(comicArgs());
    for (const change of [{ translator: 'google' }, { model: 'sonnet' }, { thinking: true }, { targetLang: 'en' }]) assert.notEqual(key(comicArgs(change)), base, JSON.stringify(change));
    assert.equal(key(keyArgs({ model: 'opus', thinking: true })), key(keyArgs()));
  }
  assert.equal(localTextCacheKey(comicArgs()), makeKey({ task: 'image', model: 'local', promptVersion: LOCAL_VERSION, input: {
    imageHash: sha256(SAMPLE), targetLang: 'zh-TW', translator: 'claude', reader: 'manga-ocr', claude: { model: 'opus', thinking: false, prompt: 'image-text-v1' },
  } }));
});

test('選 Claude、漫畫頁：本機拆字 → 只把文字交給 Claude（沒有圖、先自檢、帶模型與時限、關思考）→ 本機貼回；記一筆、寫快取，再來命中', async () => {
  const t = claudeDeps();
  const v = await run(req(), t.deps);
  assert.deepEqual(v.result.blocks.map((b) => b.dst), ['譯1', '譯2', '譯3']);
  assert.deepEqual(v.result.rendered, { mediaType: 'image/png', base64: SAMPLE_B64 });
  assert.deepEqual(countCalls(t), { text: 1, image: 0, analyze: 1, render: 1 });
  assert.equal(t.google.calls.length + t.plamo.calls.begin.length + t.renderer.calls.length, 0);
  const call = t.claudeText.calls[0];
  assert.equal('image' in call, false);
  assert.ok(!JSON.stringify([call.prompt, call.systemPrompt]).includes(SAMPLE_B64.slice(0, 60)));
  assert.doesNotMatch(call.prompt, /QZPAGE|page\.example/);
  assert.deepEqual([call.model, call.timeoutMs, call.env.MAX_THINKING_TOKENS], ['opus', 120000, '0']);
  assert.ok(t.isolation.calls >= 2, '一開始與輪到時各自檢一次');
  assert.deepEqual(t.deps.history.list().map((r) => [r.model, r.route, r.ok, r.count, r.cached]), [['opus', 'manga', true, 3, false]]);
  assert.equal(await has(t.deps.cache, comicRouteKey(sha256(SAMPLE))), false);
  assert.ok(await has(t.deps.cache, localTextCacheKey(comicArgs())));
  assert.equal((await run(req(), t.deps)).cached, true);
  assert.deepEqual(countCalls(t), { text: 1, image: 0, analyze: 1, render: 1 });
});

test('選 Claude、開思考：不帶 MAX_THINKING_TOKENS', async () => {
  const t = claudeDeps({ settings: { image: { thinking: true } } });
  await run(req(), t.deps);
  assert.equal((t.claudeText.calls[0].env || {}).MAX_THINKING_TOKENS, undefined);
});

test('選 Claude、一般圖片（橫排為主、完全沒字）：走一段式並記住；清掉一段式快取後再來也不重跑找字', async () => {
  for (const analyze of [plainPage, () => analyzeOk([], { why: 'no-text' })]) {
    const t = claudeDeps({ host: fakeHost({ analyze }) });
    const v = await run(req(), t.deps);
    assert.deepEqual(v.result.blocks.map((b) => b.dst), ['一']);
    assert.deepEqual(countCalls(t), { text: 0, image: 1, analyze: 1, render: 0 });
    assert.deepEqual(t.deps.history.list().map((r) => [r.model, r.route, r.ok]), [['opus', undefined, true]]);
    assert.ok(await has(t.deps.cache, comicRouteKey(sha256(SAMPLE))));
    t.cfg.image.thinking = true;
    await run(req(), t.deps);
    assert.deepEqual(countCalls(t), { text: 0, image: 2, analyze: 1, render: 0 });
  }
  const d = claudeDeps({ host: fakeHost({ analyze: () => ({ ...plainPage(), degraded: true }) }) });
  await run(req(), d.deps);
  assert.equal(await has(d.deps.cache, comicRouteKey(sha256(SAMPLE))), false, '退 CPU 的這次不記');
});

const cachedPage = (dst) => ({ task: 'image', model: 'opus', promptVersion: 'x', data: {
  width: W, height: H, blocks: [{ box: [1, 1, 50, 50], dir: 'h', src: 'A', dst }], keep: [], rendered: { mediaType: 'image/png', base64: SAMPLE_B64 },
} });
const dsts = (v) => v.result.blocks.map((b) => b.dst);
const LOCAL_DSTS = ['譯1', '譯2', '譯3'];

test('選 Claude、元件裝了、只有一段式的譯圖快取：漫畫頁照樣走本機；一般圖片找一次字後用快取、不多叫 Claude、之後不再找字；本機那把有了就先用', async () => {
  const comic = claudeDeps();
  await comic.deps.cache.set(oneStageKey(), cachedPage('一段式'));
  assert.deepEqual(dsts(await run(req(), comic.deps)), LOCAL_DSTS);
  assert.deepEqual(countCalls(comic), { text: 1, image: 0, analyze: 1, render: 1 });

  const plain = claudeDeps({ host: fakeHost({ analyze: plainPage }) });
  await plain.deps.cache.set(oneStageKey(), cachedPage('一段式'));
  for (let i = 0; i < 2; i += 1) {
    const v = await run(req(), plain.deps);
    assert.deepEqual([v.cached, dsts(v)], [true, ['一段式']]);
    assert.deepEqual(countCalls(plain), { text: 0, image: 0, analyze: 1, render: 0 });
  }

  const both = claudeDeps();
  await both.deps.cache.set(oneStageKey(), cachedPage('一段式'));
  await both.deps.cache.set(localRenderCacheKey(comicArgs()), cachedPage('本機'));
  const v = await run(req(), both.deps);
  assert.deepEqual([v.cached, dsts(v)], [true, ['本機']]);
  assert.deepEqual(countCalls(both), { text: 0, image: 0, analyze: 0, render: 0 });
});

test('選 Claude：路線快取記著「一般圖片」、或元件沒裝，又有一段式的譯圖快取 → 直接用，不找字、不叫 Claude', async () => {
  for (const installed of [true, false]) {
    const t = claudeDeps({ host: fakeHost({ available: installed }) });
    await t.deps.cache.set(oneStageKey(), cachedPage('一段式'));
    if (installed) await t.deps.cache.set(comicRouteKey(sha256(SAMPLE)), { task: 'image-route', model: 'local', promptVersion: 'x', data: { comic: false } });
    const v = await run(req(), t.deps);
    assert.deepEqual([v.cached, dsts(v)], [true, ['一段式']]);
    assert.deepEqual(countCalls(t), { text: 0, image: 0, analyze: 0, render: 0 });
  }
});

test('選 Claude：沒裝元件時翻過的漫畫頁，裝好後再翻走本機，不再拿一段式的舊結果', async () => {
  let installed = false;
  const t = claudeDeps({ host: fakeHost({ available: () => installed }) });
  assert.deepEqual(dsts(await run(req(), t.deps)), ['一']);
  assert.ok(await has(t.deps.cache, oneStageKey()));
  installed = true;
  assert.deepEqual(dsts(await run(req(), t.deps)), LOCAL_DSTS);
  assert.equal((await run(req(), t.deps)).cached, true);
  assert.deepEqual(countCalls(t), { text: 1, image: 1, analyze: 1, render: 1 });
});

test('選 Claude：找字失敗、模型載不起來、worker 當掉（找字或貼字時）一次 → 這次一段式；恢復後再翻走本機，貼字失敗的那頁不重叫文字版', async () => {
  const cases = [
    ['找字失敗', 'analyze', fail('IMAGE_RENDER_FAILED', 'RENDER_FAILED')],
    ['模型載不起來', 'analyze', fail('IMAGE_RENDER_UNAVAILABLE', 'load:detector')],
    ['找字時當掉', 'analyze', fail('IMAGE_RENDER_FAILED', 'crashed')],
    ['貼字時當掉', 'render', fail('IMAGE_RENDER_FAILED', 'crashed')],
  ];
  for (const [name, stage, broken] of cases) {
    const host = fakeHost();
    const working = host.h[stage];
    host.h[stage] = async (payload) => { host.calls[stage].push({ payload }); throw broken(); };
    const t = claudeDeps({ host });
    assert.deepEqual(dsts(await run(req(), t.deps)), ['一'], name);
    host.h[stage] = working;
    assert.deepEqual(dsts(await run(req(), t.deps)), LOCAL_DSTS, name);
    assert.deepEqual(countCalls(t), { text: 1, image: 1, analyze: stage === 'analyze' ? 2 : 1, render: stage === 'render' ? 2 : 1 }, name);
  }
});

test('選 Claude：本機每次都失敗的圖 → 每次重試本機，之後用一段式快取，Claude 不多叫', async () => {
  for (const stage of ['analyze', 'render']) {
    const t = claudeDeps({ host: fakeHost({ [stage]: fail('IMAGE_RENDER_FAILED', 'crashed') }) });
    await run(req(), t.deps);
    const v = await run(req(), t.deps);
    assert.deepEqual([v.cached, dsts(v)], [true, ['一']], stage);
    assert.deepEqual(countCalls(t), stage === 'analyze' ? { text: 0, image: 1, analyze: 2, render: 0 } : { text: 1, image: 1, analyze: 1, render: 2 }, stage);
  }
});

test('選 Claude：同內容的一段式正在做時，後來的請求接上去，不另外找字、不多叫 Claude', async () => {
  let broken = true;
  const t = claudeDeps({ host: fakeHost({ analyze: () => (broken ? renderError('IMAGE_RENDER_FAILED', 'crashed') : analyzeOk()) }) });
  t.deps.fetchImage = async () => ({ buffer: SAMPLE });
  const oneStage = t.deps.runClaude;
  let open;
  const gate = new Promise((r) => { open = r; });
  t.deps.runClaude = async (opts) => { const out = await oneStage(opts); await gate; return out; };
  const first = run(req(), t.deps);
  await until(() => t.claude.calls.length === 1, '一段式開始');
  broken = false;
  const second = run({ url: 'https://img.example/a.png', targetLang: 'zh-TW', maxBlocks: 200 }, t.deps);
  await until(() => t.logs.some((l) => /reason=one-stage-running/.test(l)) || t.host.calls.analyze.length > 1, '第二個請求選好路');
  open();
  assert.deepEqual((await Promise.all([first, second])).map(dsts), [['一'], ['一']]);
  assert.deepEqual(countCalls(t), { text: 0, image: 1, analyze: 1, render: 0 });
});

test('選 Claude：找字失敗、輸出不合、貼字失敗 → 走一段式，只記一筆成功', async () => {
  const cases = [
    ['找字失敗', { analyze: fail('IMAGE_RENDER_FAILED', 'crashed') }, { text: 0, image: 1, analyze: 1, render: 0 }],
    ['找字：圖太大', { analyze: fail('IMAGE_TOO_LARGE', 'pixels') }, { text: 0, image: 1, analyze: 1, render: 0 }],
    ['輸出不合', { analyze: () => ({ ...analyzeOk(), version: 'old' }) }, { text: 0, image: 1, analyze: 1, render: 0 }],
    ['貼字失敗', { render: fail('IMAGE_RENDER_FAILED', 'renderer') }, { text: 1, image: 1, analyze: 1, render: 1 }],
  ];
  for (const [name, host, want] of cases) {
    const t = claudeDeps({ host: fakeHost(host) });
    const v = await run(req(), t.deps);
    assert.deepEqual(v.result.blocks.map((b) => b.dst), ['一'], name);
    assert.deepEqual(countCalls(t), want, name);
    assert.deepEqual(t.deps.history.list().map((r) => [r.route, r.ok]), [[undefined, true]], name);
    assert.equal(await has(t.deps.cache, comicRouteKey(sha256(SAMPLE))), false, name);
    assert.ok(t.logs.some((l) => /圖片翻譯路線 .*route=one-stage .*reason=/.test(l)), name);
    assert.equal(t.builtin.calls.length, 0, `${name}：有裝元件就不走內建漫畫流程`);
  }
});

const builtinManga = () => {
  const calls = { detect: [], render: [] };
  return {
    calls,
    detector: { available: () => true, detect: async (o) => {
      calls.detect.push(o);
      return { manga: true, why: 'manga', regions: [{ id: 1, box: [10, 10, 60, 90], dir: 'v', kind: 'bubble' }], marked: { mediaType: 'image/png', base64: SAMPLE_B64 }, ms: 1 };
    } },
    renderer: { available: () => true, render: async (o) => {
      calls.render.push(o);
      return { mediaType: 'image/png', base64: SAMPLE_B64, stats: { items: 1, regions: 1, drawn: 1, missed: 0, unmatched: 0 } };
    } },
  };
};
const readMarked = (prompts) => async (opts) => {
  prompts.push(opts.prompt);
  const data = { items: [[1, 'QZSRC', '框裡的字', 'say']], unboxed: 0 };
  opts.validate(data);
  return { data, retried: false, rawEnvelope: {}, durationMs: 1 };
};

test('選 Claude、沒裝元件：漫畫頁走內建漫畫流程（找框 → Claude 讀標號圖 → 照框貼字），不當成一般圖片；以前當成一般圖片畫的快取也不拿', async () => {
  for (const host of [fakeHost({ available: false }), { h: undefined, calls: { analyze: [], render: [] } }]) {
    const builtin = builtinManga();
    const t = claudeDeps({ host, builtin });
    const prompts = [];
    t.deps.runClaude = readMarked(prompts);
    await t.deps.cache.set(oneStageKey(), { task: 'image', model: 'opus', promptVersion: 'x', data: {
      width: W, height: H, blocks: [{ box: [1, 1, 50, 50], dir: 'h', src: 'A', dst: 'QZBROKEN' }], keep: [], rendered: { mediaType: 'image/png', base64: SAMPLE_B64 },
    } });
    const v = await run(req(), t.deps);
    assert.deepEqual([v.cached, v.result.blocks], [false, [{ box: [10, 10, 60, 90], dir: 'v', src: 'QZSRC', dst: '框裡的字' }]]);
    assert.deepEqual([builtin.calls.detect.length, builtin.calls.render.length, prompts.length, t.renderer.calls.length], [1, 1, 1, 0]);
    assert.match(prompts[0], /regions=1/);
    assert.ok(t.logs.some((l) => /圖片翻譯路線 .*route=builtin .*reason=not-installed/.test(l)), t.logs.join('\n'));
  }
});

test('選 Claude、沒裝元件：一般圖片找一次框就改走一段式，只叫一次 Claude；下次不再找框', async () => {
  const t = claudeDeps({ host: fakeHost({ available: false }) });
  assert.deepEqual((await run(req(), t.deps)).result.blocks.map((b) => b.dst), ['一']);
  assert.equal((await run(req(), t.deps)).cached, true);
  assert.equal(t.builtin.calls.length, 1);
  assert.deepEqual(countCalls(t), { text: 0, image: 1, analyze: 0, render: 0 });
});

test('有裝元件（漫畫、一般圖片、維護中）、選 Google 或 PLaMo（有沒有裝都一樣）→ 都不碰內建漫畫流程', async () => {
  const cases = [
    claudeDeps({ builtin: builtinManga() }),
    claudeDeps({ builtin: builtinManga(), host: fakeHost({ analyze: plainPage }) }),
    claudeDeps({ builtin: builtinManga(), maintenance: () => true }),
    ...['google', 'plamo'].flatMap((translator) => [true, false].map((available) => makeDeps({
      builtin: builtinManga(), host: fakeHost({ available }), settings: { image: { translator } },
    }))),
  ];
  for (const [i, t] of cases.entries()) {
    await run(req(), t.deps).catch(() => {});
    assert.deepEqual([t.builtin.calls.detect.length, t.builtin.calls.render.length], [0, 0], `第 ${i + 1} 種`);
  }
});

test('選 Claude：查的時候元件還在、找字時才發現沒裝（MANGA_LOCAL_NOT_INSTALLED）→ 照舊走一段式', async () => {
  const t = claudeDeps({ host: fakeHost({ analyze: fail('MANGA_LOCAL_NOT_INSTALLED', 'not-installed') }) });
  assert.deepEqual((await run(req(), t.deps)).result.blocks.map((b) => b.dst), ['一']);
  assert.deepEqual(countCalls(t), { text: 0, image: 1, analyze: 1, render: 0 });
  assert.ok(t.logs.some((l) => /route=one-stage .*reason=analyze-failed detail=not-installed/.test(l)), t.logs.join('\n'));
});

test('選 Claude：Claude 自己的錯誤（沒登入、逾時、額度、格式、自檢）與 Claude 那段的 TIMEOUT 都不退回一段式，只記一筆失敗', async () => {
  for (const code of ['CLAUDE_NOT_LOGGED_IN', 'TIMEOUT', 'CLAUDE_EXIT_ERROR', 'SCHEMA_MISMATCH', 'ISOLATION_CHECK_FAILED']) {
    const t = claudeDeps({ claudeText: fakeClaudeText({ error: Object.assign(new Error('x'), { code }) }) });
    await rejectsCode(run(req(), t.deps), code);
    assert.deepEqual(countCalls(t), { text: 1, image: 0, analyze: 1, render: 0 }, code);
    assert.deepEqual(t.deps.history.list().map((r) => [r.model, r.route, r.ok]), [['opus', 'manga', false]], code);
  }
  const iso = claudeDeps({ ensureIsolation: async () => { throw Object.assign(new Error('x'), { code: 'ISOLATION_CHECK_FAILED' }); } });
  await rejectsCode(run(req(), iso.deps), 'ISOLATION_CHECK_FAILED');
  assert.deepEqual(countCalls(iso), { text: 0, image: 0, analyze: 0, render: 0 });
});

test('選 Claude：Claude 漏了一塊 → 標 partial、不寫快取', async () => {
  const t = claudeDeps({ claudeText: fakeClaudeText({ skip: [2] }) });
  const v = await run(req(), t.deps);
  assert.equal(v.result.partial, true);
  assert.deepEqual(v.result.blocks.map((b) => b.src), ['QZSRC1', 'QZSRC3']);
  assert.equal(await has(t.deps.cache, localTextCacheKey(comicArgs())), false);
  assert.equal(await has(t.deps.cache, localRenderCacheKey(comicArgs())), false);
});

test('選 Claude：元件維護中（一開始、或找字途中才開始）→ COMPONENT_MAINTENANCE，不叫 Claude', async () => {
  const m = claudeDeps({ maintenance: () => true });
  await rejectsCode(run(req(), m.deps), 'COMPONENT_MAINTENANCE');
  let locked = false;
  const s = claudeDeps({ maintenance: () => locked, host: fakeHost({ analyze: () => { locked = true; return renderError('IMAGE_RENDER_UNAVAILABLE', 'stopped'); } }) });
  await rejectsCode(run(req(), s.deps), 'COMPONENT_MAINTENANCE');
  const h = claudeDeps({ host: fakeHost({ analyze: fail('COMPONENT_MAINTENANCE', 'maintenance') }) });
  await rejectsCode(run(req(), h.deps), 'COMPONENT_MAINTENANCE');
  for (const t of [m, s, h]) assert.equal(t.claude.calls.length + t.claudeText.calls.length, 0);
});

test('選 Claude、維護中：有一段式的譯圖快取 → 照給快取；沒有 → 503 COMPONENT_MAINTENANCE、只記一筆失敗；都不找字、不叫 Claude', async () => {
  const t = claudeDeps({ maintenance: () => true });
  await t.deps.cache.set(oneStageKey(), { task: 'image', model: 'opus', promptVersion: 'x', data: {
    width: W, height: H, blocks: [{ box: [1, 1, 50, 50], dir: 'h', src: 'A', dst: 'QZONE' }], keep: [], rendered: { mediaType: 'image/png', base64: SAMPLE_B64 },
  } });
  const v = await run(req(), t.deps);
  assert.deepEqual([v.cached, v.result.blocks.map((b) => b.dst)], [true, ['QZONE']]);
  assert.deepEqual(countCalls(t), { text: 0, image: 0, analyze: 0, render: 0 });
  const none = claudeDeps({ maintenance: () => true });
  const err = await rejectsCode(run(req(), none.deps), 'COMPONENT_MAINTENANCE');
  assert.equal(err.status, 503);
  assert.deepEqual(countCalls(none), { text: 0, image: 0, analyze: 0, render: 0 });
  assert.deepEqual(none.deps.history.list().map((r) => r.ok), [false]);
});

test('選 Google／PLaMo、維護中：放著一段式的譯圖快取也不拿，照舊 503', async () => {
  for (const translator of ['google', 'plamo']) {
    const t = makeDeps({ settings: { image: { translator } }, maintenance: () => true });
    await t.deps.cache.set(oneStageKey(), { task: 'image', model: 'opus', promptVersion: 'x', data: {
      width: W, height: H, blocks: [{ box: [1, 1, 50, 50], dir: 'h', src: 'A', dst: 'QZONE' }], keep: [], rendered: { mediaType: 'image/png', base64: SAMPLE_B64 },
    } });
    const err = await rejectsCode(run(req(), t.deps), 'COMPONENT_MAINTENANCE');
    assert.equal(err.status, 503, translator);
    assert.deepEqual(countCalls(t), { text: 0, image: 0, analyze: 0, render: 0 }, translator);
  }
});

test('選 Claude 時取消：找字中、排隊等 Claude、Claude 執行中、貼字中 → CANCELLED，不退回一段式、不記紀錄；關機 → SHUTTING_DOWN', async () => {
  const settle = () => new Promise((r) => setTimeout(r, 30));
  for (const stage of ['analyze', 'render']) {
    const host = fakeHost({ hold: stage });
    const t = claudeDeps({ host });
    const job = translateImage(req(), t.deps);
    await until(() => host.calls[stage].length === 1, stage);
    assert.equal(job.cancel(), true);
    await rejectsCode(job.promise, 'CANCELLED');
    await settle();
    assert.equal(t.claude.calls.length, 0, stage);
    assert.equal(t.deps.history.list().length, 0, stage);
  }
  const running = claudeDeps({ claudeText: fakeClaudeText({ hang: true }) });
  const job = translateImage(req(), running.deps);
  await until(() => running.claudeText.calls.length === 1, 'claude 開始');
  assert.equal(job.cancel(), true);
  await rejectsCode(job.promise, 'CANCELLED');
  assert.equal(running.claudeText.calls[0].signal.aborted, true);
  await settle();
  assert.equal(running.claude.calls.length + running.deps.history.list().length, 0);

  const queued = claudeDeps();
  queued.deps.queue = new TaskQueue({ maxConcurrency: 1 });
  const frees = [];
  const busy = [1, 2].map(() => queued.deps.queue.enqueue(() => new Promise((r) => { frees.push(r); }), { urgent: true }));
  const waiting = translateImage(req(), queued.deps);
  await until(() => queued.deps.queue.getStats().pending === 1, '排隊');
  assert.equal(waiting.cancel(), true);
  await rejectsCode(waiting.promise, 'CANCELLED');
  assert.equal(queued.deps.queue.getStats().pending, 0, '從佇列拿掉');
  for (const f of frees) f();
  await Promise.all(busy.map((b) => b.promise));
  await settle();
  assert.equal(queued.claude.calls.length + queued.claudeText.calls.length + queued.deps.history.list().length, 0);

  const down = claudeDeps({ host: fakeHost({ hold: 'analyze' }) });
  const p = rejectsCode(run(req(), down.deps), 'SHUTTING_DOWN');
  await until(() => down.host.calls.analyze.length === 1, 'analyze');
  down.ctl.abort();
  await p;
  assert.equal(down.claude.calls.length, 0);
});

test('選 Claude：同一張圖兩個請求共用——漫畫只拆一次、只叫一次文字版；退回一段式也只叫一次', async () => {
  for (const [analyze, want] of [[() => analyzeOk(), { text: 1, image: 0, analyze: 1, render: 1 }], [plainPage, { text: 0, image: 1, analyze: 1, render: 0 }]]) {
    const host = fakeHost({ analyze, hold: 'analyze' });
    const t = claudeDeps({ host });
    t.deps.fetchImage = async () => ({ buffer: SAMPLE });
    const a = run(req(), t.deps);
    const b = run({ url: 'https://img.example/a.png', targetLang: 'zh-TW', maxBlocks: 200 }, t.deps);
    await until(() => host.calls.analyze.length === 1, 'analyze');
    await new Promise((r) => setTimeout(r, 40));
    host.open();
    const [va, vb] = await Promise.all([a, b]);
    assert.deepEqual(va.result, vb.result);
    assert.deepEqual(countCalls(t), want);
  }
});

test('log 不外漏：所有測試的 log 都不含原文、譯文與頁面路徑', () => {
  for (const logs of allLogs) {
    for (const l of logs) assert.ok(!/QZSRC|QZDST|QZPL|QZPAGE|快取譯|譯\d/.test(l), l);
  }
});
