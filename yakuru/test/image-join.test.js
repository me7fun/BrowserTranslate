'use strict';
// 接縫（image-join.js，plans/yakuru-webtoon-join.md〈設計一〉第 3、5、8 節）：worker、下載器、翻譯引擎都是替身
const test = require('node:test');
const assert = require('node:assert/strict');

const { translateImage, validateImageRequest, joinStats, imageStats, MAX_SUBMIT_BODY_BYTES } = require('../image');
const { renderError } = require('../image-render');
const { ImageError } = require('../image-fetch');
const { localTextCacheKey, LOCAL_VERSION } = require('../image-local');
const { createRecentBytes, joinCacheKeys, checkJoinAnalyze, checkJoinRender } = require('../image-join');
const {
  allLogs, sha256, rejectsCode, until, blk, analyzeOk, fakeHost: baseHost, fakeGoogle, fakePlamo, fakeClaudeText, makeDeps, pngHead, crossing, joinOk, joinNo, joinDrawn, patchOf, originalOf,
} = require('../test-fixtures/image-local-kit');

const echo = (p) => ({ ok: true, mediaType: 'image/png', base64: p.imageBase64, drawnIds: p.items.map((it) => it.id) });
const fakeHost = (opts = {}) => baseHost({ render: echo, ...opts });
const W = 600;
const H = 900;
const UP = 'https://img.example/QZPAGE/1.png?QZQUERY=1';
const DOWN = 'https://img.example/QZPAGE/2.png?QZQUERY=1';
const IMAGES = { [UP]: pngHead(W, H, { mark: 1 }), [DOWN]: pngHead(W, H, { mark: 2 }) };

function fetcher(over = {}) {
  const calls = [];
  const holds = [];
  let active = 0;
  const t = { calls, peak: 0, open: () => { for (const f of holds.splice(0)) f(); } };
  t.fn = (url, opts) => {
    calls.push({ url, opts });
    active += 1;
    t.peak = Math.max(t.peak, active);
    return new Promise((resolve, reject) => {
      const b = over[url] === undefined ? IMAGES[url] : over[url];
      opts.signal.addEventListener('abort', () => { active -= 1; reject(new ImageError('IMAGE_FETCH_ABORTED')); }, { once: true });
      const go = () => { active -= 1; if (b instanceof Error) reject(b); else resolve({ buffer: b === 'hold' ? IMAGES[url] : b }); };
      if (b === 'hold') holds.push(go); else setImmediate(go);
    });
  };
  return t;
}
const joinReq = (extra = {}) => ({ join: { above: { url: UP }, below: { url: DOWN } }, targetLang: 'zh-TW', pageOrigin: 'https://page.example', fallbackNotice: true, ...extra });
const singleReq = (url, extra = {}) => ({ url, targetLang: 'zh-TW', pageOrigin: 'https://page.example', maxBlocks: 200, ...extra });
const content = (b) => ({ imageBase64: b.toString('base64'), mediaType: 'image/png' });
function setup(opts = {}) {
  const f = opts.fetcher || fetcher();
  const host = opts.host || fakeHost();
  const t = makeDeps({ ...opts, host, fetchImage: f.fn });
  return { ...t, f, join: (r = joinReq()) => translateImage(r, t.deps), idle: () => assert.deepEqual([joinStats(t.deps.queue).joins, imageStats(t.deps.queue).renders, imageStats(t.deps.queue).downloads], [0, { active: 0, waiting: 0 }, { active: 0, waiting: 0 }]) };
}
const cmds = (host) => [host.calls.joinAnalyze.length, host.calls.joinRender.length];

test('交件驗證：兩邊都要有、每邊網址與內容二選一、網址規矩同單張、needBase 白名單、不可和單張的欄位混用', () => {
  const ok = validateImageRequest(joinReq({ needBase: ['below', 'below'] }));
  assert.deepEqual(ok, { join: { above: { url: UP }, below: { url: DOWN } }, needBase: ['below'], targetLang: 'zh-TW', pageOrigin: 'https://page.example' });
  const mixed = validateImageRequest(joinReq({ join: { above: { url: UP }, below: content(IMAGES[DOWN]) } }));
  assert.ok(mixed.join.below.content.equals(IMAGES[DOWN]));
  assert.deepEqual(mixed.needBase, []);
  const below = { url: DOWN };
  for (const [name, body] of [
    ['join 不是物件', { join: [] }], ['null', { join: null }], ['只有上張', { join: { above: below } }], ['只有下張', { join: { below } }],
    ['空的一邊', { join: { above: {}, below } }], ['字串', { join: { above: UP, below } }],
    ['同時帶', { join: { above: { url: UP, ...content(IMAGES[UP]) }, below } }],
    ['壞網址', { join: { above: { url: 'nope' }, below } }], ['file', { join: { above: { url: 'file:///c:/x.png' }, below } }],
    ['帶帳密', { join: { above: { url: 'https://a:b@img.example/1.png' }, below } }],
    ['mediaType', { join: { above: { ...content(IMAGES[UP]), mediaType: 'image/gif' }, below } }],
    ['壞 base64', { join: { above: { imageBase64: '*', mediaType: 'image/png' }, below } }],
    ['混單張網址', { url: UP }], ['混單張內容', content(IMAGES[UP])],
    ['needBase 不是陣列', { needBase: 'above' }], ['needBase 不認得', { needBase: ['left'] }], ['needBase 物件', { needBase: [{}] }],
  ]) assert.throws(() => validateImageRequest(joinReq(body)), (e) => e.status === 400 && e.code === 'INVALID_REQUEST' && !/QZ/.test(e.message), name);
  const big = { imageBase64: 'A'.repeat(MAX_SUBMIT_BODY_BYTES / 2 + 4), mediaType: 'image/png' };
  assert.throws(() => validateImageRequest(joinReq({ join: { above: big, below: big } })), (e) => e.status === 413 && e.code === 'IMAGE_TOO_LARGE');
});

test('走通：兩張依序下載、一次只佔一個下載名額；找字 → 翻譯 → 貼字；回補丁、同框的原文（originals）、left；不佔單張名額、單張的指令沒被叫', async () => {
  const t = setup();
  const v = await t.join().promise;
  assert.deepEqual(v.result, {
    joined: true, left: 0,
    patches: {
      above: { ...patchOf([80, H - 60, 160, H]), mediaType: 'image/png', width: W, height: H },
      below: { ...patchOf([80, 0, 160, 60]), mediaType: 'image/png', width: W, height: H },
    },
    originals: {
      above: { ...patchOf([80, H - 60, 160, H], { mark: 9 }), mediaType: 'image/png', width: W, height: H },
      below: { ...patchOf([80, 0, 160, 60], { mark: 9 }), mediaType: 'image/png', width: W, height: H },
    },
  });
  assert.equal(v.cached, false);
  assert.deepEqual(t.f.calls.map((c) => [c.url, c.opts.pageOrigin]), [[UP, 'https://page.example'], [DOWN, 'https://page.example']]);
  assert.equal(t.f.peak, 1);
  const a = t.host.calls.joinAnalyze[0].payload;
  assert.deepEqual(a, { above: { ...content(IMAGES[UP]), width: W, height: H }, below: { ...content(IMAGES[DOWN]), width: W, height: H } });
  const r = t.host.calls.joinRender[0].payload;
  assert.deepEqual(Object.keys(r).sort(), ['above', 'below', 'blocks', 'items', 'targetLang']);
  assert.deepEqual([r.above, r.below, r.targetLang, r.items], [a.above, a.below, 'zh-TW', [{ id: 1, dst: 'QZDST:QZSRC1' }]]);
  assert.deepEqual(r.blocks.map((b) => b.skip), [null, 'outside']);
  assert.deepEqual(t.google.calls.map((c) => c.texts), [['QZSRC1']]);
  assert.equal(t.host.calls.analyze.length + t.host.calls.render.length, 0);
  assert.deepEqual(t.deps.history.list().map((h) => [h.model, h.route, h.count, h.ok, h.cached]), [['local', 'manga', 1, true, false]]);
  assert.ok(t.logs.some((l) => /圖片接縫 task=image route=join .*urlHost=img\.example .*joined=true .*left=0 .*result=ok/.test(l)), t.logs.join('\n'));
  const again = await t.join().promise;
  assert.deepEqual([again.cached, again.result], [true, v.result], '快取命中也有 originals');
  t.idle();
});

test('needBase：回這次拿到的原始位元組，快取命中也有；沒要、內容交件的不給；bases 不進快取', async () => {
  const t = setup();
  assert.equal((await t.join().promise).result.bases, undefined);
  const v = await t.join(joinReq({ needBase: ['above', 'below'] })).promise;
  assert.equal(v.cached, true);
  assert.deepEqual(v.result.bases, { above: { mediaType: 'image/png', base64: IMAGES[UP].toString('base64') }, below: { mediaType: 'image/png', base64: IMAGES[DOWN].toString('base64') } });
  assert.deepEqual(cmds(t.host), [1, 1]);
  const mixed = await t.join(joinReq({ needBase: ['above', 'below'], join: { above: content(IMAGES[UP]), below: { url: DOWN } } })).promise;
  assert.deepEqual([mixed.cached, Object.keys(mixed.result.bases)], [true, ['below']]);
  const keys = joinCacheKeys(keyArgs());
  assert.ok(!JSON.stringify(await t.deps.cache.get(keys.result)).includes(IMAGES[UP].toString('base64')));
});

const keyArgs = (extra = {}) => ({
  above: { hash: sha256(IMAGES[UP]), header: { width: W, height: H } }, below: { hash: sha256(IMAGES[DOWN]), header: { width: W, height: H } },
  targetLang: 'zh-TW', translator: 'google', reader: 'manga-ocr', ...extra,
});
test('快取鍵：上下兩張（有順序）、語言、引擎、讀字器、詞彙表、Claude 的模型與思考、字級都會換鍵；文字與補丁各一把', () => {
  const base = joinCacheKeys(keyArgs());
  assert.notEqual(base.text, base.result);
  assert.deepEqual(joinCacheKeys(keyArgs()), base);
  const k = keyArgs();
  const all = [
    base, joinCacheKeys({ ...k, above: k.below, below: k.above }), joinCacheKeys(keyArgs({ targetLang: 'ja' })), joinCacheKeys(keyArgs({ translator: 'plamo', plamo: 'a' })),
    joinCacheKeys(keyArgs({ translator: 'plamo', plamo: 'b' })), joinCacheKeys(keyArgs({ translator: 'claude', model: 'haiku' })), joinCacheKeys(keyArgs({ translator: 'claude', model: 'opus' })),
    joinCacheKeys(keyArgs({ translator: 'claude', model: 'opus', thinking: true })), joinCacheKeys(keyArgs({ reader: 'paddle' })), joinCacheKeys(keyArgs({ fonts: { above: 20 } })),
  ];
  assert.equal(new Set(all.flatMap((x) => [x.text, x.result])).size, all.length * 2);
});

test('沒接成：回 worker 的短標記、不翻譯、不貼字；存快取，第二次不再叫 worker；不帶 bases', async () => {
  for (const why of ['rows', 'no-cross', 'outer', 'skipped']) {
    const t = setup({ host: fakeHost({ joinAnalyze: (p) => joinNo(p, why) }) });
    for (const cached of [false, true]) {
      const v = await t.join(joinReq({ needBase: ['above'] })).promise;
      assert.deepEqual([v.result, v.cached], [{ joined: false, why }, cached]);
    }
    assert.deepEqual([cmds(t.host), t.google.calls.length], [[1, 0], 0]);
  }
});

test('譯文都等於原文 → 當成沒有要翻的（skipped）；一塊都沒畫上去 → undrawn；都不給空補丁', async () => {
  const same = setup({ google: fakeGoogle({ same: new Set(['QZSRC1']) }) });
  assert.deepEqual((await same.join().promise).result, { joined: false, why: 'skipped' });
  assert.deepEqual(cmds(same.host), [1, 0]);
  const none = setup({ host: fakeHost({ joinRender: (p) => joinDrawn(p, { drawnIds: [], patches: { above: null, below: null } }) }) });
  assert.deepEqual((await none.join().promise).result, { joined: false, why: 'undrawn' });
});

test('left：沒翻成、沒畫成、跨縫卻讀不出來的塊；框外的塊不算；沒翻成的不存快取，其他的照存', async () => {
  const two = (p, extra) => joinOk(p, [crossing(p), crossing(p, 2, extra), blk(3, { skip: 'outside' })]);
  const failed = setup({ google: fakeGoogle({ fail: new Set(['QZSRC2']) }), host: fakeHost({ joinAnalyze: (p) => two(p) }) });
  assert.equal((await failed.join().promise).result.left, 1);
  assert.equal((await failed.join().promise).cached, false);
  const undrawn = setup({ host: fakeHost({ joinAnalyze: (p) => two(p), joinRender: (p) => joinDrawn(p, { drawnIds: [1] }) }) });
  assert.equal((await undrawn.join().promise).result.left, 1);
  const again = await undrawn.join().promise;
  assert.deepEqual([again.cached, again.result.left], [true, 1]);
  const unread = setup({ host: fakeHost({ joinAnalyze: (p) => two(p, { skip: 'unread' }) }) });
  assert.equal((await unread.join().promise).result.left, 1);
});

test('left：照抄原文、留著假名或諺文的塊也算（plans/yakuru-webtoon-join.md），快取照存；數字不算；框外的塊不算', async () => {
  for (const [src, left] of [['まって…', 1], ['100', 0]]) {
    const t = setup({ google: fakeGoogle({ same: new Set([src]) }), host: fakeHost({ joinAnalyze: (p) => joinOk(p, [crossing(p), crossing(p, 2, { src }), blk(3, { skip: 'outside', src: 'まって…' })]) }) });
    assert.equal((await t.join().promise).result.left, left, src);
    const again = await t.join().promise;
    assert.deepEqual([again.cached, again.result.left], [true, left], src);
  }
});

test('退處理器或讀字器和要求的不同 → 照回結果、不存（沒接成的也一樣）；貼字才退的，留著文字、下次只重貼', async () => {
  for (const extra of [{ degraded: true }, { reader: 'paddle' }]) {
    for (const reply of [(p) => joinOk(p, undefined, extra), (p) => joinNo(p, 'rows', extra)]) {
      const t = setup({ host: fakeHost({ joinAnalyze: reply }) });
      await t.join().promise;
      assert.equal((await t.join().promise).cached, false);
      assert.equal(t.host.calls.joinAnalyze.length, 2);
    }
  }
  const t = setup({ host: fakeHost({ joinRender: (p) => joinDrawn(p, { degraded: true }) }) });
  await t.join().promise;
  assert.equal((await t.join().promise).result.joined, true);
  assert.deepEqual([cmds(t.host), t.google.calls.length], [[1, 2], 1]);
});

test('台詞字級：兩張單張的文字快取取對話框台詞的中位數；沒有台詞框用全部要翻的；拿不到就不帶', async () => {
  const t = setup();
  const put = (buffer, blocks) => t.deps.cache.set(localTextCacheKey({ imageHash: sha256(buffer), targetLang: 'zh-TW', translator: 'google', reader: 'manga-ocr' }), {
    task: 'image', model: 'local', promptVersion: LOCAL_VERSION, data: { route: 'local', width: W, height: H, blocks, items: [] },
  });
  await t.join().promise;
  assert.equal('fonts' in t.host.calls.joinAnalyze[0].payload, false);
  await put(IMAGES[UP], [blk(1, { font: 20 }), blk(2, { font: 24 }), blk(3, { font: 60, kind: 'free', bubble: null }), blk(4, { font: 90, skip: 'sfx' })]);
  await t.join().promise;
  assert.deepEqual(t.host.calls.joinAnalyze[1].payload.fonts, { above: 22 });
  await put(IMAGES[DOWN], [blk(1, { font: 31, kind: 'free', bubble: null }), blk(2, { skip: 'edge' })]);
  await t.join().promise;
  assert.deepEqual(t.host.calls.joinAnalyze[2].payload.fonts, { above: 22, below: 31 });
});

const withFont = (b, font) => ({ ...content(b), font });
const sides = (above, below) => joinReq({ join: { above, below } });
test('交件的字級：只收內容那一邊，要是有限正數、不超過圖高上限，不合格 → 400；取整數、至少 1；網址那一邊與單張帶了都不看', () => {
  const font = (v) => validateImageRequest(sides(withFont(IMAGES[UP], v), { url: DOWN })).join.above.font;
  assert.deepEqual([31, 31.4, 31.5, 0.2, 13000].map(font), [31, 31, 32, 1, 13000]);
  assert.equal('font' in validateImageRequest(sides(content(IMAGES[UP]), { url: DOWN })).join.above, false);
  for (const v of [0, -1, NaN, Infinity, 13000.1, '31', null, true, [31], {}]) {
    assert.throws(() => font(v), (e) => e.status === 400 && e.code === 'INVALID_REQUEST', String(v));
    assert.deepEqual(validateImageRequest(sides({ url: UP, font: v }, { url: DOWN })).join.above, { url: UP });
  }
  assert.equal('font' in validateImageRequest({ ...withFont(IMAGES[UP], -1), targetLang: 'zh-TW' }), false);
});

test('交件帶的字級交給 worker；網址那一邊仍從文字快取算；差不到一級的照樣命中快取，差一級以上重算', async () => {
  const t = setup({ host: fakeHost({ analyze: () => analyzeOk([blk(1, { font: 18 })]) }) });
  await translateImage(singleReq(DOWN), t.deps).promise;
  const go = (font) => t.join(sides(withFont(IMAGES[UP], font), { url: DOWN, font: 99 })).promise;
  assert.equal((await go(30.6)).cached, false);
  assert.deepEqual(t.host.calls.joinAnalyze[0].payload.fonts, { above: 31, below: 18 });
  assert.equal('font' in t.host.calls.joinAnalyze[0].payload.above, false);
  assert.equal((await go(31.3)).cached, true);
  assert.equal((await go(40)).cached, false);
  assert.deepEqual(t.host.calls.joinAnalyze.map((c) => c.payload.fonts.above), [31, 40]);
  const plain = await t.join(sides(content(IMAGES[UP]), { url: DOWN })).promise;
  assert.deepEqual([plain.cached, t.host.calls.joinAnalyze[2].payload.fonts], [false, { below: 18 }]);
});

test('進行中合併：內容相同而字級同級的接上同一件；字級不同、或一個沒帶的是另一件；網址帶字級不影響', async () => {
  const host = fakeHost({ hold: 'joinAnalyze' });
  const t = setup({ host });
  const go = (font) => t.join(sides(font === undefined ? content(IMAGES[UP]) : withFont(IMAGES[UP], font), { url: DOWN }));
  const jobs = [go(30.6), go(31.3), t.join(sides(withFont(IMAGES[UP], 31), { url: DOWN, font: 5 }))];
  for (const other of [40, undefined]) assert.throws(() => go(other), (e) => e.code === 'JOIN_BUSY');
  await until(() => host.calls.joinAnalyze.length === 1, '找字');
  host.open();
  for (const j of jobs) assert.equal((await j.promise).result.joined, true);
  assert.equal(host.calls.joinAnalyze.length, 1);
  t.idle();
});

test('單張剛下載的位元組接縫直接用、不再抓；單張自己每次都重抓；別的頁面來源不共用；沒裝本機元件的不留', async () => {
  const t = setup();
  await translateImage(singleReq(UP), t.deps).promise;
  await translateImage(singleReq(UP), t.deps).promise;
  assert.equal(t.f.calls.length, 2);
  await t.join().promise;
  assert.deepEqual(t.f.calls.slice(2).map((c) => c.url), [DOWN]);
  await t.join(joinReq({ pageOrigin: 'https://other.example' })).promise;
  assert.deepEqual(t.f.calls.slice(3).map((c) => c.url), [UP, DOWN]);
  assert.equal(joinStats(t.deps.queue).recentBytes, 64);
  t.ctl.abort();
  assert.equal(joinStats(t.deps.queue).recentBytes, 0);
  const off = setup({ host: fakeHost({ available: false }) });
  await rejectsCode(translateImage(singleReq(UP), off.deps).promise, 'MANGA_LOCAL_NOT_INSTALLED');
  assert.equal(joinStats(off.deps.queue).recentBytes, 0);
});

test('留位元組的小倉庫：過期清掉（到點自己清）、合計超過上限先丟最舊的、太大的不留、關掉後不再收', () => {
  let now = 0;
  const timers = [];
  const r = createRecentBytes({ ttlMs: 100, maxBytes: 100, now: () => now, setTimer: (fn, ms) => { timers.push({ fn, ms }); return timers.length; }, clearTimer: () => {} });
  r.put('a', Buffer.alloc(40));
  now = 10;
  r.put('b', Buffer.alloc(40));
  assert.equal(r.get('a').length, 40);
  r.put('c', Buffer.alloc(40));
  assert.deepEqual([r.get('a'), r.get('b').length, r.size()], [null, 40, 80]);
  r.put('big', Buffer.alloc(101));
  assert.deepEqual([r.get('big'), r.size()], [null, 80]);
  r.put('b', Buffer.alloc(10));
  assert.equal(r.size(), 50);
  now = 110;
  assert.equal(r.get('c'), null);
  r.put('d', Buffer.alloc(1));
  now = 300;
  timers[timers.length - 1].fn();
  assert.equal(r.size(), 0);
  r.close();
  r.put('e', Buffer.alloc(1));
  assert.equal(r.size(), 0);
});

test('同時最多一件：別條縫 → 503 JOIN_BUSY；同一條縫接上同一件、各自拿自己要的 bases；不佔單張的名額', async () => {
  const host = fakeHost({ hold: 'joinAnalyze' });
  const t = setup({ host });
  const a = t.join();
  const b = t.join(joinReq({ needBase: ['below'] }));
  assert.throws(() => t.join(joinReq({ join: { above: { url: DOWN }, below: { url: UP } } })), (e) => e.code === 'JOIN_BUSY' && e.status === 503);
  assert.deepEqual([joinStats(t.deps.queue).joins, imageStats(t.deps.queue).jobs], [1, 0]);
  await until(() => host.calls.joinAnalyze.length === 1, '找字');
  host.open();
  const [va, vb] = await Promise.all([a.promise, b.promise]);
  assert.deepEqual([va.result.bases, Object.keys(vb.result.bases)], [undefined, ['below']]);
  assert.equal(host.calls.joinAnalyze.length, 1);
  assert.equal((await t.join(joinReq({ join: { above: { url: DOWN }, below: { url: UP } } })).promise).result.joined, true);
  t.idle();
});

test('render 名額：和單張共用；翻譯時放掉', async () => {
  const google = fakeGoogle();
  const real = google.translateBatch;
  let during = null;
  const t = setup({ google });
  google.translateBatch = async (...a) => { during = imageStats(t.deps.queue).renders; return real(...a); };
  await t.join().promise;
  assert.deepEqual(during, { active: 0, waiting: 0 });
  const host = fakeHost({ hold: 'analyze' });
  const s = setup({ host });
  const single = translateImage(singleReq(UP), s.deps);
  await until(() => host.calls.analyze.length === 1, '單張找字');
  const join = s.join();
  await until(() => imageStats(s.deps.queue).renders.waiting === 1, '接縫在等名額');
  assert.equal(host.calls.joinAnalyze.length, 0);
  host.open();
  await Promise.all([single.promise, join.promise]);
  s.idle();
});

test('一邊下載失敗、逾時、格式不支援、太大、內容和宣告不符 → 照圖片的錯誤碼、不叫 worker、不存快取、名額還回', async () => {
  for (const [bad, code] of [
    [new ImageError('IMAGE_FETCH_FAILED', 'status=404'), 'IMAGE_FETCH_FAILED'], [new ImageError('IMAGE_FETCH_TIMEOUT'), 'IMAGE_FETCH_TIMEOUT'],
    [new ImageError('IMAGE_URL_BLOCKED', 'dns'), 'IMAGE_URL_BLOCKED'], [Buffer.from('not an image'), 'IMAGE_UNSUPPORTED'], [pngHead(W, 13001), 'IMAGE_TOO_LARGE'],
  ]) {
    const over = { [DOWN]: bad };
    const t = setup({ fetcher: fetcher(over) });
    await rejectsCode(t.join().promise, code);
    assert.deepEqual([cmds(t.host), t.deps.history.list().map((h) => [h.ok, h.error.code])], [[0, 0], [[false, code]]]);
    t.idle();
    delete over[DOWN];
    assert.equal((await t.join().promise).cached, false);
  }
  const t = setup();
  await rejectsCode(t.join(joinReq({ join: { above: { ...content(IMAGES[UP]), mediaType: 'image/jpeg' }, below: { url: DOWN } } })).promise, 'IMAGE_UNSUPPORTED');
});

test('取消：下載中、找字中、翻譯中、貼字中、排隊等名額都收得掉，名額立刻還回，不記紀錄、不寫快取，下一件照跑；還有別人在等就不停', async () => {
  const stuckGoogle = () => { const g = fakeGoogle(); const real = g.translateBatch; let n = 0; g.translateBatch = (...a) => { n += 1; return n === 1 ? new Promise((_, no) => { a[1].signal.addEventListener('abort', () => no(Object.assign(new Error('x'), { code: 'CANCELLED' }))); }) : real(...a); }; g.count = () => n; return g; };
  const over = { [UP]: 'hold' };
  const g = stuckGoogle();
  const cases = [
    ['下載', setup({ fetcher: fetcher(over) }), (t) => t.f.calls.length === 1],
    ['找字', setup({ host: fakeHost({ hold: 'joinAnalyze' }) }), (t) => t.host.calls.joinAnalyze.length === 1],
    ['翻譯', setup({ google: g }), () => g.count() === 1],
    ['貼字', setup({ host: fakeHost({ hold: 'joinRender' }) }), (t) => t.host.calls.joinRender.length === 1],
  ];
  for (const [name, t, ready] of cases) {
    const job = t.join();
    await until(() => ready(t), name);
    assert.equal(job.cancel(), true, name);
    assert.equal(joinStats(t.deps.queue).joins, 0, name);
    await rejectsCode(job.promise, 'CANCELLED');
    assert.equal(job.cancel(), false, name);
    await until(() => imageStats(t.deps.queue).renders.active + imageStats(t.deps.queue).downloads.active === 0, name);
    assert.equal(t.deps.history.list().length, 0, name);
    delete over[UP];
    t.host.open();
    const v = await t.join().promise;
    assert.deepEqual([v.result.joined, v.cached], [true, name === '貼字'], name);
    t.idle();
  }
  const host = fakeHost({ hold: 'joinAnalyze' });
  const t = setup({ host });
  const a = t.join();
  const b = t.join();
  await until(() => host.calls.joinAnalyze.length === 1, '找字');
  assert.equal(a.cancel(), true);
  await rejectsCode(a.promise, 'CANCELLED');
  host.open();
  assert.equal((await b.promise).result.joined, true);

  const h2 = fakeHost({ hold: 'analyze' });
  const q = setup({ host: h2 });
  const single = translateImage(singleReq(UP), q.deps);
  await until(() => h2.calls.analyze.length === 1, '單張找字');
  const waiting = q.join();
  await until(() => imageStats(q.deps.queue).renders.waiting === 1, '等名額');
  waiting.cancel();
  await rejectsCode(waiting.promise, 'CANCELLED');
  assert.equal(imageStats(q.deps.queue).renders.waiting, 0);
  h2.open();
  await single.promise;
});

test('worker 或翻譯不理會取消、結果晚到：取消當下就放掉接縫的名額；晚到的結果不寫快取、不記紀錄，render 名額還回', async () => {
  const replies = [['joinAnalyze', (p) => joinOk(p)], ['joinAnalyze', (p) => joinNo(p)], ['joinRender', (p) => joinDrawn(p)], ['google', null]];
  for (const [where, reply] of replies) {
    let open;
    const gate = new Promise((r) => { open = r; });
    let started = false;
    const late = (fn) => async (x) => { started = true; await gate; return fn(x); };
    const host = fakeHost();
    const google = fakeGoogle();
    if (reply) host.h[where] = late(reply); else google.translateBatch = late((texts) => texts.map((s) => `QZDST:${s}`));
    const t = setup({ host, google });
    const writes = [];
    const set = t.deps.cache.set;
    t.deps.cache.set = (key, entry) => { writes.push(key); return set(key, entry); };
    const job = t.join();
    await until(() => started, where);
    const before = writes.length;
    assert.equal(job.cancel(), true, where);
    assert.equal(joinStats(t.deps.queue).joins, 0, where);
    await rejectsCode(job.promise, 'CANCELLED');
    open();
    await until(() => imageStats(t.deps.queue).renders.active === 0, where);
    await new Promise((r) => setTimeout(r, 30));
    assert.deepEqual([writes.length, t.deps.history.list().length], [before, 0], where);
    t.idle();
  }
});

test('取消還在排隊的 Claude 文字呼叫：移出佇列、不送出、不記失敗', async () => {
  const t = setup({ settings: { image: { translator: 'claude' } } });
  let free;
  const gate = new Promise((r) => { free = r; });
  const busy = [1, 2, 3].map(() => t.deps.queue.enqueue(() => gate, { urgent: true }));
  const job = t.join();
  await until(() => t.deps.queue.getStats().pending === 1, '排隊');
  assert.deepEqual(imageStats(t.deps.queue).renders, { active: 0, waiting: 0 });
  assert.equal(job.cancel(), true);
  await rejectsCode(job.promise, 'CANCELLED');
  assert.equal(t.deps.queue.getStats().pending, 0);
  free();
  await Promise.all(busy.map((b) => b.promise));
  assert.deepEqual([t.claudeText.calls.length, t.deps.history.list().length], [0, 0]);
  assert.equal((await t.join().promise).result.joined, true);
});

test('關機：進行中的收成 SHUTTING_DOWN、之後不收；維護中 → COMPONENT_MAINTENANCE（快取命中照回）；開關關著 → FEATURE_DISABLED', async () => {
  for (const opts of [{ fetcher: fetcher({ [UP]: 'hold' }) }, { host: fakeHost({ hold: 'joinAnalyze' }) }]) {
    const t = setup(opts);
    const p = rejectsCode(t.join().promise, 'SHUTTING_DOWN');
    await until(() => (opts.host ? t.host.calls.joinAnalyze.length === 1 : t.f.calls.length === 1), '進行中');
    t.ctl.abort();
    await p;
    assert.throws(() => t.join(), (e) => e.code === 'SHUTTING_DOWN');
    t.idle();
  }
  let busy = true;
  const m = setup({ maintenance: () => busy });
  await rejectsCode(m.join().promise, 'COMPONENT_MAINTENANCE');
  busy = false;
  await m.join().promise;
  busy = true;
  assert.equal((await m.join().promise).cached, true);
  const gone = setup({ maintenance: () => true, host: fakeHost({ available: false }) });
  await rejectsCode(gone.join().promise, 'COMPONENT_MAINTENANCE');
  assert.throws(() => setup({ settings: { image: { enabled: false } } }).join(), (e) => e.code === 'FEATURE_DISABLED');
});

test('本機元件不能用 → 沒接成（unavailable）、不下載、不改用 Claude、不存；worker 啟動不了也一樣；worker 做壞了 → IMAGE_RENDER_FAILED，單張不受影響', async () => {
  const off = setup({ settings: { image: { translator: 'claude' } }, host: fakeHost({ available: false }) });
  assert.deepEqual((await off.join().promise).result, { joined: false, why: 'unavailable' });
  assert.deepEqual([off.f.calls.length, off.claude.calls.length, off.claudeText.calls.length], [0, 0, 0]);
  let broken = true;
  const start = setup({ host: fakeHost({ joinAnalyze: (p) => (broken ? renderError('IMAGE_RENDER_UNAVAILABLE', 'load:detector') : joinOk(p)) }) });
  assert.deepEqual((await start.join().promise).result, { joined: false, why: 'unavailable' });
  broken = false;
  assert.equal((await start.join().promise).result.joined, true);
  const claude = setup({ settings: { image: { translator: 'claude' } }, host: fakeHost({ joinAnalyze: () => renderError('IMAGE_RENDER_FAILED', 'timeout') }) });
  await rejectsCode(claude.join().promise, 'IMAGE_RENDER_FAILED');
  assert.equal(claude.claude.calls.length, 0);
  claude.idle();
});

test('引擎照單張：Claude 只送文字；PLaMo；暫時改用 Google 蓋過設定；引擎錯誤照原碼、不存、只記一筆', async () => {
  const c = setup({ settings: { image: { translator: 'claude' } } });
  assert.equal((await c.join().promise).result.joined, true);
  assert.deepEqual(c.host.calls.joinRender[0].payload.items, [{ id: 1, dst: '譯1' }]);
  assert.deepEqual([c.claudeText.calls.length, c.claude.calls.length, c.google.calls.length], [1, 0, 0]);
  const p = setup({ settings: { image: { translator: 'plamo' } } });
  await p.join().promise;
  assert.deepEqual(p.host.calls.joinRender[0].payload.items, [{ id: 1, dst: 'QZPL:QZSRC1' }]);
  const g = setup({ settings: { image: { translator: 'claude' } } });
  g.deps.engine = 'google';
  await g.join().promise;
  assert.deepEqual([g.google.calls.length, g.claudeText.calls.length, g.isolation.calls], [1, 0, 0]);
  for (const [opts, code] of [
    [{ google: fakeGoogle({ error: Object.assign(new Error('x'), { code: 'GOOGLE_RATE_LIMITED' }) }) }, 'GOOGLE_RATE_LIMITED'],
    [{ settings: { image: { translator: 'claude' } }, claudeText: fakeClaudeText({ error: Object.assign(new Error('x'), { code: 'TIMEOUT' }) }) }, 'TIMEOUT'],
    [{ settings: { image: { translator: 'plamo' } }, plamo: fakePlamo({ errors: { QZSRC1: Object.assign(new Error('x'), { code: 'PLAMO_MISSING' }) } }) }, 'PLAMO_MISSING'],
  ]) {
    const t = setup(opts);
    await rejectsCode(t.join().promise, code);
    assert.deepEqual(t.deps.history.list().map((h) => [h.ok, h.error.code]), [[false, code]]);
    t.idle();
  }
});

const HEAD = (w, h) => ({ width: w, height: h });
const PAY = { above: HEAD(W, H), below: HEAD(300, 200) };
test('worker 的找字結果嚴格驗證', () => {
  const ok = checkJoinAnalyze(joinOk(PAY), PAY);
  assert.deepEqual([ok.joined, ok.canvas, ok.blocks.length], [true, { width: 600, height: 1000, seam: 600 }, 2]);
  assert.deepEqual([checkJoinAnalyze(joinNo(PAY, 'outer'), PAY).why, checkJoinAnalyze({ ...joinNo(PAY), canvas: null }, PAY).joined], ['outer', false]);
  const good = joinOk(PAY);
  for (const [name, bad] of [
    ['版本', { version: 'old' }], ['多的欄位', { extra: 1 }], ['joined', { joined: 'yes' }], ['沒說原因', { joined: false, blocks: [], why: null }],
    ['原因不合', { joined: false, blocks: [], why: 'a b' }], ['沒接成卻有塊', { joined: false, why: 'rows' }], ['接成卻沒塊', { blocks: [] }],
    ['寬', { canvas: { ...good.canvas, width: 599 } }], ['縫', { canvas: { ...good.canvas, seam: 0 } }], ['縫太低', { canvas: { ...good.canvas, seam: H + 1 } }],
    ['沒有下條', { canvas: { ...good.canvas, height: 600 } }], ['下條太高', { canvas: { ...good.canvas, height: 1002 } }], ['沒有 canvas', { canvas: null }], ['canvas 多欄位', { canvas: { ...good.canvas, x: 1 } }],
    ['框出界', { blocks: [blk(1, { box: [0, 0, 601, 10] })] }], ['skip', { blocks: [blk(1, { skip: 'other' })] }], ['讀字器', { reader: 'x' }], ['裝置', { device: 'x' }],
  ]) assert.throws(() => checkJoinAnalyze({ ...good, ...bad }, PAY), (e) => e.code === 'IMAGE_RENDER_FAILED', name);
  assert.throws(() => checkJoinAnalyze(null, PAY), (e) => e.code === 'IMAGE_RENDER_FAILED');
});

test('worker 的補丁嚴格驗證：框在那張圖裡、RGBA PNG、寬高和框相同、大小上限、畫了就要有補丁', () => {
  const p = { ...PAY, items: [{ id: 1, dst: 'x' }] };
  const res = (patches, extra = {}) => joinDrawn(p, { patches, ...extra });
  const above = patchOf([0, 800, 50, 900]);
  const ok = checkJoinRender(res({ above, below: null }), p);
  assert.deepEqual([ok.patches, ok.originals, [...ok.drawnIds]], [{ above, below: null }, { above: originalOf(above), below: null }, [1]]);
  const below = patchOf([0, 0, 300, 200]);
  for (const [name, bad] of [
    ['少一邊', res({ above })], ['多一邊', res({ above, below, left: null })], ['不是物件', res(null)], ['框出界', res({ above, below: patchOf([0, 0, 301, 10]) })],
    ['框不是整數', res({ above: { ...above, box: [0, 800, 50.5, 900] }, below })], ['寬高不符', res({ above: { ...above, box: [0, 800, 51, 900] }, below })],
    ['不是 PNG', res({ above: { ...above, base64: Buffer.from('nope').toString('base64') }, below })], ['壞 base64', res({ above: { ...above, base64: '*' }, below })],
    ['沒有透明', res({ above: patchOf([0, 800, 50, 900], { colorType: 2 }), below })], ['補丁多欄位', res({ above: { ...above, x: 1 }, below })],
    ['太大', res({ above: { ...above, base64: 'A'.repeat(12 * 1024 * 1024 + 4) }, below })],
    ['不認得的塊', res({ above, below }, { drawnIds: [9] })], ['重複', res({ above, below }, { drawnIds: [1, 1] })], ['畫了卻沒補丁', res({ above: null, below: null })],
    ['沒有 originals', res({ above, below }, { originals: undefined })], ['originals 少一邊', res({ above, below }, { originals: { above } })],
    ['originals 有、補丁沒有', res({ above, below: null }, { originals: { above, below } })], ['補丁有、originals 沒有', res({ above, below }, { originals: { above, below: null } })],
    ['originals 不同框', res({ above, below }, { originals: { above, below: patchOf([0, 0, 299, 200]) } })], ['originals 同大小、位置不同', res({ above, below }, { originals: { above: patchOf([1, 800, 51, 900]), below } })],
    ['originals 寬高不符', res({ above, below }, { originals: { above: { ...above, base64: below.base64 }, below } })], ['originals 不是 PNG', res({ above, below }, { originals: { above: { ...above, base64: 'AAAA' }, below } })],
    ['originals 沒有透明', res({ above, below }, { originals: { above: patchOf([0, 800, 50, 900], { colorType: 2 }), below } })], ['originals 多欄位', res({ above, below }, { originals: { above: { ...above, x: 1 }, below } })],
    ['originals 太大', res({ above, below }, { originals: { above: { ...above, base64: 'A'.repeat(12 * 1024 * 1024 + 4) }, below } })],
  ]) assert.throws(() => checkJoinRender(bad, p), (e) => e.code === 'IMAGE_RENDER_FAILED', name);
});

test('快取裡壞掉的內容當成沒有', async () => {
  const t = setup();
  await t.join().promise;
  const keys = joinCacheKeys(keyArgs());
  const saved = await t.deps.cache.get(keys.result);
  const data = JSON.parse(JSON.stringify(saved.data));
  data.patches.above.box = [0, 0, W + 1, 5];
  await t.deps.cache.set(keys.result, { task: 'image', model: 'local', promptVersion: 'x', data });
  const v = await t.join().promise;
  assert.equal(v.result.joined, true);
  assert.deepEqual(cmds(t.host), [1, 2]);
  await t.deps.cache.set(keys.result, { task: 'image', model: 'local', promptVersion: 'x', data: { ...JSON.parse(JSON.stringify(saved.data)), originals: undefined } });
  assert.ok((await t.join().promise).result.originals.above, '沒有 originals 的當成沒有');
  assert.deepEqual(cmds(t.host), [1, 3]);
  await t.deps.cache.set(keys.result, { task: 'image', model: 'local', promptVersion: 'x', data: {} });
  await t.deps.cache.set(keys.text, { task: 'image', model: 'local', promptVersion: 'x', data: { canvas: {} } });
  await t.join().promise;
  assert.deepEqual(cmds(t.host), [2, 4]);
});

test('單張接著接縫：同一份設定下單張先寫的文字快取會給字級', async () => {
  const t = setup({ host: fakeHost({ analyze: () => analyzeOk([blk(1, { font: 18 })]) }) });
  for (const url of [UP, DOWN]) await translateImage(singleReq(url), t.deps).promise;
  await t.join().promise;
  assert.deepEqual(t.host.calls.joinAnalyze[0].payload.fonts, { above: 18, below: 18 });
});

test('log 不外漏：不含原文、譯文、網址路徑與查詢字串', () => {
  for (const logs of allLogs) for (const l of logs) assert.ok(!/QZSRC|QZDST|QZPL|QZPAGE|QZQUERY|譯\d/.test(l), l);
});
