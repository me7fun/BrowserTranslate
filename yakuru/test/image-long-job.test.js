'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const zlib = require('node:zlib');

const { translateImage, imageStats, imageCacheKey, imageRenderCacheKey, PROMPT_VERSION } = require('../image');
const imageLong = require('../image-long');
const { LOCAL_VERSION } = require('../image-local');
const imageRender = require('../image-render');
const { ClaudeError } = require('../claude');
const { makeKey } = require('../cache');
const { TaskQueue } = require('../queue');
const { TranslationHistory } = require('../history');
const { defaultConfig, deepMerge } = require('../config');
const { setMangaForTests } = require('../image-manga');
const { notManga } = require('../test-fixtures/not-manga');

setMangaForTests(notManga());

const VENV = process.env.IMT_TEST_PYTHON || imageRender.defaultInterpreterPath(process.env);
const SKIP = !(VENV && fs.existsSync(VENV)) && '本機沒有 venv';
const RENDERED = { mediaType: 'image/png', base64: Buffer.from('rendered').toString('base64') };
const URL_A = 'https://img.example.com/a.png';
const URL_B = 'https://cdn.example.net/b.png';

const busyReleases = [];
const shutDowns = [];
test.afterEach(() => {
  imageLong.setSplitterForTests(null);
  shutDowns.splice(0).forEach((shutDown) => shutDown());
  busyReleases.splice(0).forEach((release) => release());
});

async function until(cond, label, timeoutMs = 5000) {
  const end = Date.now() + timeoutMs;
  while (!cond()) {
    if (Date.now() > end) throw new Error(`等待逾時：${label}`);
    await new Promise((r) => { setTimeout(r, 3); });
  }
}

function pngHeader(width, height) {
  const b = Buffer.alloc(64);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(b);
  b.writeUInt32BE(13, 8);
  b.write('IHDR', 12, 'latin1');
  b.writeUInt32BE(width, 16);
  b.writeUInt32BE(height, 20);
  return b;
}

function onAbort(signal, fn) {
  if (signal.aborted) fn(); else signal.addEventListener('abort', fn, { once: true });
}

const BLANK_CUTS = [[0, 1500, 'blank'], [1500, 3000, 'blank'], [3000, 5000, 'end']];
const HARD_CUT = [[0, 2576, 'hard'], [2336, 5000, 'end']];

function useSplitter({ cuts = BLANK_CUTS, hold = false, error } = {}) {
  const calls = [];
  const waiting = [];
  imageLong.setSplitterForTests({
    available: () => true,
    split: (opts) => new Promise((resolve, reject) => {
      calls.push(opts);
      onAbort(opts.signal, () => reject(imageRender.renderError('CANCELLED', 'aborted')));
      const go = () => (error ? reject(error) : resolve(cuts.map(([y0, y1, end], index) => ({
        index, y0, y1, width: opts.width, height: y1 - y0, hardTop: index > 0 && cuts[index - 1][2] === 'hard', hardBottom: end === 'hard', end,
        mediaType: 'image/jpeg', buffer: Buffer.from(`part${index}`),
      }))));
      if (hold) waiting.push(go); else setImmediate(go);
    }),
  });
  return { calls, open: () => waiting.splice(0).forEach((go) => go()) };
}

const partOf = (opts) => Number(Buffer.from(opts.image.base64, 'base64').toString().replace('part', ''));
const oneBlock = (part) => ({ blocks: [[10, 20, 110, 60, 'h', `原${part}`, `譯${part}`]] });

function fakeClaude({ hold = false, reply = oneBlock, retried = () => false } = {}) {
  const calls = [];
  const waiting = [];
  let holding = hold;
  const fn = (opts) => new Promise((resolve, reject) => {
    calls.push(opts);
    onAbort(opts.signal, () => reject(new ClaudeError('SHUTTING_DOWN', 'aborted')));
    const go = () => {
      try {
        const data = reply(partOf(opts));
        opts.validate(data);
        resolve({ data, retried: retried(partOf(opts)), rawEnvelope: {}, durationMs: 1 });
      } catch (e) { reject(e); }
    };
    if (holding) waiting.push(go); else setImmediate(go);
  });
  return { fn, calls, open: () => { holding = false; waiting.splice(0).forEach((go) => go()); } };
}

function fakeRenderer({ hold = false, unavailable = false, stats = {} } = {}) {
  const calls = [];
  const renderer = {
    available: () => !unavailable,
    render: (opts) => new Promise((resolve, reject) => {
      calls.push(opts);
      onAbort(opts.signal, () => reject(imageRender.renderError('CANCELLED', 'aborted')));
      if (!hold) setImmediate(() => resolve({ ...RENDERED, stats }));
    }),
  };
  return { renderer, calls };
}

function setup({
  image = pngHeader(1000, 5000), claude = fakeClaude(), render = fakeRenderer(), split = useSplitter(), imageSettings = { translator: 'claude' },
  timeoutSeconds = 120, queue = new TaskQueue({ maxConcurrency: 2 }), extra = {},
} = {}) {
  const config = deepMerge(defaultConfig(), { image: imageSettings, timeouts: { image: timeoutSeconds }, token: 'x'.repeat(64) });
  const logs = [];
  const cached = new Map();
  const shutdown = new AbortController();
  const deps = {
    store: { get: () => config },
    cache: { get: async (key) => cached.get(key) || null, set: async (key, value) => { cached.set(key, structuredClone(value)); } },
    queue,
    history: new TranslationHistory(20),
    log: { info: (m) => logs.push(String(m)), warn: (m) => logs.push(String(m)) },
    ensureIsolation: async () => {},
    claudeOptions: { signal: shutdown.signal },
    fetchImage: async () => ({ buffer: image }),
    runClaude: claude.fn,
    renderer: render.renderer,
    ...extra,
  };
  const start = (over = {}) => {
    const job = translateImage({ url: URL_A, targetLang: 'zh-TW', maxBlocks: 200, ...over }, deps);
    job.promise.catch(() => {});
    return job;
  };
  const shutDown = () => { queue.shutdown(); shutdown.abort(); };
  shutDowns.push(shutDown);
  const keyArgs = { imageHash: require('node:crypto').createHash('sha256').update(image).digest('hex'), targetLang: 'zh-TW', model: config.models.image, split: 'split-v1' };
  const isIdle = () => {
    const s = imageStats(queue);
    return s.jobs === 0 && s.claude === 0 && s.renders.active === 0 && s.renders.waiting === 0 && queue.active === 0 && queue.pending.length === 0;
  };
  return {
    deps, logs, cached, claude, render, split, start, queue, isIdle, config,
    blocksKey: imageCacheKey(keyArgs), renderKey: imageRenderCacheKey(keyArgs),
    shutDown,
    history: () => deps.history.list(),
  };
}

async function failsWith(promise, code) {
  const err = await promise.then(() => null, (e) => e);
  assert.ok(err, `應該失敗：${code}`);
  assert.equal(err.code, code, String(err.stack));
  return err;
}

test('快取鍵：不切的圖和以前逐字相同；長圖兩把鍵都多 split', () => {
  const base = { imageHash: 'a'.repeat(64), targetLang: 'zh-TW', model: 'opus' };
  assert.equal(imageCacheKey(base), '8eb1b3ca7bcb088f405d2457c4308ff69740fad5b73ab643735e9d99b294d10f');
  const input = { imageHash: base.imageHash, targetLang: 'zh-TW' };
  const key = (more) => makeKey({ task: 'image', model: 'opus', promptVersion: PROMPT_VERSION, input: { ...input, ...more } });
  const renderVersion = imageRender.RENDER_VERSION;
  assert.equal(imageCacheKey(base), key({}));
  assert.equal(imageRenderCacheKey(base), key({ renderVersion }));
  assert.equal(imageCacheKey({ ...base, split: 'split-v1' }), key({ split: 'split-v1' }));
  assert.equal(imageRenderCacheKey({ ...base, split: 'split-v1' }), key({ split: 'split-v1', renderVersion }));
});

test('高 4096：不切段，整張送一次，用沒有 split 的快取鍵', async () => {
  const image = pngHeader(1000, 4096);
  const claude = fakeClaude({ reply: () => oneBlock(0) });
  const s = setup({ image, claude });
  await s.start().promise;
  assert.equal(s.split.calls.length, 0);
  assert.deepEqual(claude.calls.map((c) => c.image), [{ mediaType: 'image/png', base64: image.toString('base64') }]);
  assert.equal(claude.calls[0].timeoutMs, 120000);
  assert.equal(s.cached.has(s.blocksKey) || s.cached.has(s.renderKey), false);
  assert.equal(s.cached.size, 3);
});

test('高 4097：切段後各段照自己的尺寸送出，合併位移、整張畫一次，只記一筆', async () => {
  const image = pngHeader(1000, 4097);
  const split = useSplitter({ cuts: [[0, 2030, 'blank'], [2030, 4097, 'end']] });
  const s = setup({ image, split });
  const out = await s.start().promise;
  assert.deepEqual([split.calls[0].buffer, split.calls[0].mediaType, split.calls[0].width, split.calls[0].height], [image, 'image/png', 1000, 4097]);
  assert.deepEqual(s.claude.calls.map((c) => c.image.mediaType), ['image/jpeg', 'image/jpeg']);
  const second = s.claude.calls.find((c) => partOf(c) === 1);
  assert.ok(second, '第 2 段沒有送出');
  assert.match(second.prompt, /width=1000, height=2067/);
  assert.deepEqual(out.result.blocks.map((b) => [b.src, b.box]), [['原0', [10, 20, 110, 60]], ['原1', [10, 2050, 110, 2090]]]);
  assert.deepEqual([out.result.width, out.result.height, out.result.rendered, out.cached, 'partial' in out.result], [1000, 4097, RENDERED, false, false]);
  assert.equal(s.render.calls.length, 1);
  assert.deepEqual([s.render.calls[0].buffer, s.render.calls[0].height, s.render.calls[0].blocks.length], [image, 4097, 2]);
  assert.deepEqual(s.history().map((h) => [h.ok, h.count, h.cached]), [[true, 2, false]]);
  assert.deepEqual([...s.cached.keys()].sort(), [s.blocksKey, s.renderKey].sort());
  assert.equal(s.logs.filter((l) => /翻譯結束 .* part=[12]\/2 blocks=1 .*result=ok/.test(l)).length, 2, s.logs.join('\n'));
  assert.ok(s.isIdle());
});

test('同時最多讀 2 段；有一段重試過，整張就標 retried', async () => {
  const claude = fakeClaude({ hold: true, retried: (part) => part === 1 });
  const s = setup({ claude });
  const job = s.start();
  await until(() => claude.calls.length === 2, '前兩段開始');
  await new Promise((r) => { setTimeout(r, 20); });
  assert.equal(claude.calls.length, 2);
  claude.open();
  assert.equal((await job.promise).retried, true);
  assert.equal(claude.calls.length, 3);
});

test('第二次按：譯圖快取命中；只剩文字框快取時不切段、不呼叫 Claude，只重畫', async () => {
  const s = setup();
  const first = await s.start().promise;
  assert.equal((await s.start().promise).cached, true);
  s.cached.delete(s.renderKey);
  const again = await s.start().promise;
  assert.deepEqual([again.cached, again.result], [true, first.result]);
  assert.deepEqual([s.split.calls.length, s.claude.calls.length, s.render.calls.length], [1, 3, 2]);
});

test('文字框快取的寬高和原圖不同 → 當作沒有快取', async () => {
  const s = setup();
  await s.start().promise;
  s.cached.delete(s.renderKey);
  s.cached.get(s.blocksKey).data.height = 4999;
  await s.start().promise;
  assert.equal(s.split.calls.length, 2);
});

test('寬 1457、高 13001、超過 1200 萬像素 → 圖片太大，不切段也不呼叫 Claude', async () => {
  for (const [width, height] of [[1457, 5000], [900, 13001], [1456, 9000]]) {
    const s = setup({ image: pngHeader(width, height) });
    await failsWith(s.start().promise, 'IMAGE_TOO_LARGE');
    assert.deepEqual([s.split.calls.length, s.claude.calls.length, s.history().length], [0, 0, 1], `${width}x${height}`);
  }
});

function recordingHost() {
  const calls = [];
  const record = async (payload) => { calls.push(payload); throw new Error('不該叫本機程式'); };
  return { calls, host: { available: () => true, readerWanted: () => 'manga-ocr', analyze: record, render: record, inUse: () => false } };
}

test('選 Google 或 PLaMo 時長圖走本機程式，不切段給 Claude 讀；超過上限的照舊回太大、不叫本機程式（plans/yakuru-webtoon.md）', async () => {
  const analyzed = () => ({ ok: true, version: LOCAL_VERSION, why: 'no-bubble', reader: 'manga-ocr', device: 'cpu', color: 0, blocks: [], ms: {} });
  for (const translator of ['google', 'plamo']) {
    for (const [width, height, ok] of [[1000, 5000, true], [1457, 5000, false], [900, 13001, false], [1456, 13000, false]]) {
      const { calls, host } = recordingHost();
      host.analyze = async (payload) => { calls.push(payload); return analyzed(); };
      const s = setup({ image: pngHeader(width, height), imageSettings: { translator }, extra: { mangaLocal: host, google: {}, plamo: {} } });
      if (ok) assert.deepEqual((await s.start().promise).result, { width, height, blocks: [], rendered: null });
      else await failsWith(s.start().promise, 'IMAGE_TOO_LARGE');
      assert.deepEqual([calls.map((c) => c.height), s.split.calls.length, s.claude.calls.length], [ok ? [height] : [], 0, 0], `${translator} ${width}x${height}`);
    }
  }
});

test('選 Claude 且裝了本機元件時，長圖略過本機拆字直接走一段式', async () => {
  const { calls, host } = recordingHost();
  const s = setup({ extra: { mangaLocal: host } });
  assert.equal((await s.start().promise).result.blocks.length, 3);
  assert.equal(calls.length, 0);
});

test('一段失敗 → 停掉其他段，整張回那個錯誤、只記一筆，什麼快取都不寫', async () => {
  const claude = fakeClaude({ hold: true });
  const failing = { ...claude, fn: (opts) => (partOf(opts) === 1 ? Promise.reject(new ClaudeError('CLAUDE_EXIT_ERROR', 'x')) : claude.fn(opts)) };
  const s = setup({ claude: failing });
  await failsWith(s.start().promise, 'CLAUDE_EXIT_ERROR');
  assert.equal(claude.calls.length, 1);
  assert.equal(claude.calls[0].signal.aborted, true);
  assert.deepEqual(s.history().map((h) => [h.ok, h.error.code]), [[false, 'CLAUDE_EXIT_ERROR']]);
  assert.equal(s.cached.size, 0);
  assert.equal(s.render.calls.length, 0);
  assert.ok(s.isIdle());
});

test('最後一段才失敗 → 前面讀好的不留在快取', async () => {
  const claude = fakeClaude({ reply: (part) => { if (part === 2) throw new ClaudeError('SCHEMA_MISMATCH', 'x'); return oneBlock(part); } });
  const s = setup({ claude });
  await failsWith(s.start().promise, 'SCHEMA_MISMATCH');
  assert.equal(s.cached.size, 0);
  assert.equal(s.history().length, 1);
});

test('兩段同時失敗、兩個網址同一張圖都在等 → 仍只記一筆，錯誤不是 CANCELLED', async () => {
  const claude = fakeClaude({ hold: true, reply: () => { throw new ClaudeError('CLAUDE_EXIT_ERROR', 'x'); } });
  const s = setup({ claude });
  const jobs = [s.start(), s.start({ url: URL_B })];
  await until(() => claude.calls.length === 2 && s.logs.length > 0, '兩段都在讀');
  await new Promise((r) => { setTimeout(r, 20); });
  claude.open();
  for (const job of jobs) await failsWith(job.promise, 'CLAUDE_EXIT_ERROR');
  assert.equal(claude.calls.length, 2);
  assert.equal(s.history().length, 1);
});

test('模型丟塊 → partial，兩種快取都不寫，下次整張重讀', async () => {
  const claude = fakeClaude({ reply: (part) => (part === 1 ? { blocks: [...oneBlock(1).blocks, [0, 0, 99999, 5, 'h', 'x', 'y']] } : oneBlock(part)) });
  const s = setup({ claude });
  const out = await s.start().promise;
  assert.deepEqual([out.result.partial, out.result.blocks.length], [true, 3]);
  assert.equal(s.cached.size, 0);
  await s.start().promise;
  assert.equal(claude.calls.length, 6);
});

test('合併後字可能不完整 → 快取照寫、回應標 partial；兩種快取命中時也標', async () => {
  const reply = (part) => ({ blocks: part === 0 ? [[0, 2500, 100, 2576, 'h', '切到', '譯']] : [[0, 1000, 100, 1040, 'h', '別的', '譯']] });
  const s = setup({ split: useSplitter({ cuts: HARD_CUT }), claude: fakeClaude({ reply }), render: fakeRenderer({ stats: { missed: 2 } }) });
  assert.equal((await s.start().promise).result.partial, true);
  assert.equal(s.cached.get(s.blocksKey).data.missed, 1);
  assert.equal(s.cached.get(s.renderKey).data.missed, 3);
  assert.equal((await s.start().promise).result.partial, true);
  s.cached.delete(s.renderKey);
  assert.equal((await s.start().promise).result.partial, true);
  assert.equal(s.cached.get(s.renderKey).data.missed, 3);
  assert.equal(s.claude.calls.length, 2);
});

test('合併超過 200 塊 → 多的轉保護框、標 partial、快取照寫；沒帶 maxBlocks 的舊腳本拿到前 80 塊', async () => {
  const rows = (part) => ({ blocks: Array.from({ length: 90 }, (_, i) => [0, i * 10, 50, i * 10 + 8, 'h', `s${part}-${i}`, 'd']) });
  const s = setup({ claude: fakeClaude({ reply: rows }) });
  const out = await s.start().promise;
  assert.deepEqual([out.result.blocks.length, out.result.partial], [200, true]);
  assert.equal(s.render.calls[0].keep.length, 70);
  assert.equal(s.cached.size, 2);
  const old = await s.start({ maxBlocks: undefined }).promise;
  assert.deepEqual([old.cached, old.result.blocks.length, old.result.partial], [true, 80, true]);
});

const busyQueue = async (count) => {
  const queue = new TaskQueue({ maxConcurrency: 1, maxPending: 20 });
  const releases = [];
  for (let i = 0; i < count; i++) queue.enqueue(() => new Promise((r) => { releases.push(r); }), { urgent: true });
  const release = () => releases.splice(0).forEach((r) => r());
  busyReleases.push(release);
  return { queue, release };
};

const STAGES = {
  切段中: async () => {
    const s = setup({ split: useSplitter({ hold: true }) });
    return { s, ready: () => s.split.calls.length === 1 && imageStats(s.queue).renders.active === 1, claudeCalls: 0 };
  },
  兩段都在排隊: async () => {
    const { queue, release } = await busyQueue(2);
    const s = setup({ queue });
    return { s, ready: () => queue.pending.length === 2, release, claudeCalls: 0 };
  },
  一段在跑一段在排: async () => {
    const { queue, release } = await busyQueue(1);
    const s = setup({ queue, claude: fakeClaude({ hold: true }) });
    return { s, ready: () => queue.pending.length === 1 && s.claude.calls.length === 1, release, claudeCalls: 1 };
  },
  畫圖中: async () => {
    const s = setup({ render: fakeRenderer({ hold: true }) });
    return { s, ready: () => s.render.calls.length === 1, claudeCalls: 3 };
  },
};

for (const [stage, build] of Object.entries(STAGES)) {
  test(`${stage}取消 → CANCELLED、不記紀錄、名額都還回來`, async () => {
    const { s, ready, release, claudeCalls } = await build();
    const job = s.start();
    await until(ready, stage);
    assert.equal(job.cancel(), true);
    await failsWith(job.promise, 'CANCELLED');
    assert.equal(s.queue.pending.length, 0);
    if (release) release();
    await until(s.isIdle, '收乾淨');
    assert.equal(s.claude.calls.length, claudeCalls);
    assert.ok(s.claude.calls.every((c) => c.signal.aborted) || stage === '畫圖中');
    assert.equal(s.history().length, 0);
    assert.equal(s.cached.has(s.renderKey), false);
  });

  test(`${stage}關機 → SHUTTING_DOWN、只記一筆`, async () => {
    const { s, ready, release, claudeCalls } = await build();
    const job = s.start();
    await until(ready, stage);
    s.shutDown();
    await failsWith(job.promise, 'SHUTTING_DOWN');
    if (release) release();
    await until(s.isIdle, '收乾淨');
    assert.equal(s.claude.calls.length, claudeCalls);
    assert.deepEqual(s.history().map((h) => h.error.code), ['SHUTTING_DOWN']);
  });
}

test('等切段名額時取消 → 移出等待，不切段', async () => {
  const split = useSplitter({ hold: true });
  const s = setup({ split });
  const other = setup({ split, queue: s.queue, image: pngHeader(900, 5000) });
  const first = s.start();
  const second = other.start({ url: URL_B });
  await until(() => imageStats(s.queue).renders.waiting === 1, '第二張在等名額');
  second.cancel();
  await failsWith(second.promise, 'CANCELLED');
  assert.equal(imageStats(s.queue).renders.waiting, 0);
  split.open();
  await first.promise;
  assert.equal(split.calls.length, 1);
});

test('同一張圖兩位在等：一位取消不影響另一位', async () => {
  const claude = fakeClaude({ hold: true });
  const s = setup({ claude });
  const jobs = [s.start(), s.start({ url: URL_B })];
  await until(() => claude.calls.length === 2 && imageStats(s.queue).jobs === 2, '讀圖中');
  await new Promise((r) => { setTimeout(r, 20); });
  jobs[0].cancel();
  await failsWith(jobs[0].promise, 'CANCELLED');
  assert.ok(claude.calls.every((c) => !c.signal.aborted));
  claude.open();
  assert.equal((await jobs[1].promise).result.blocks.length, 3);
  assert.equal(claude.calls.length, 3);
  assert.equal(s.split.calls.length, 1);
});

test('同一張圖兩位在等：都取消就停掉讀圖', async () => {
  const claude = fakeClaude({ hold: true });
  const s = setup({ claude });
  const jobs = [s.start(), s.start({ url: URL_B })];
  await until(() => claude.calls.length === 2, '讀圖中');
  await new Promise((r) => { setTimeout(r, 20); });
  for (const job of jobs) { job.cancel(); await failsWith(job.promise, 'CANCELLED'); }
  await until(s.isIdle, '收乾淨');
  assert.ok(claude.calls.every((c) => c.signal.aborted));
  assert.deepEqual([claude.calls.length, s.history().length, s.cached.size], [2, 0, 0]);
});

test('所有段共用一個截止時間：後面的段只拿到剩下的時間，到了回 TIMEOUT、只記一筆', async () => {
  const claude = fakeClaude();
  const slowThenHang = {
    calls: claude.calls,
    fn: async (opts) => {
      if (partOf(opts) < 2) { await new Promise((r) => { setTimeout(r, 100); }); return claude.fn(opts); }
      claude.calls.push(opts);
      return new Promise((_, reject) => { onAbort(opts.signal, () => reject(new ClaudeError('SHUTTING_DOWN', 'aborted'))); });
    },
  };
  const s = setup({ claude: slowThenHang, timeoutSeconds: 0.4 });
  await failsWith(s.start().promise, 'TIMEOUT');
  const third = claude.calls.find((c) => partOf(c) === 2);
  assert.ok(third, '第 3 段沒有送出');
  assert.ok(third.timeoutMs <= 310, `剩 ${third.timeoutMs}`);
  assert.deepEqual(s.history().map((h) => h.error.code), ['TIMEOUT']);
  assert.equal(s.cached.size, 0);
  assert.ok(s.isIdle());
});

test('第一段還在排隊時不算時限（和單張一樣，從開始讀才算）', async () => {
  const { queue, release } = await busyQueue(2);
  const s = setup({ queue, timeoutSeconds: 0.2 });
  const job = s.start();
  await until(() => queue.pending.length === 2, '排隊');
  await new Promise((r) => { setTimeout(r, 300); });
  release();
  assert.equal((await job.promise).result.blocks.length, 3);
});

test('佇列滿：第一段就遇到直接回錯；後面的段等一下再排', async () => {
  const filled = await busyQueue(2);
  filled.queue.maxPending = 0;
  const refused = setup({ queue: filled.queue });
  await failsWith(refused.start().promise, 'QUEUE_FULL');
  assert.equal(refused.history().length, 1);
  filled.release();

  const tight = await busyQueue(2);
  tight.queue.maxPending = 1;
  const s = setup({ queue: tight.queue });
  const job = s.start();
  await until(() => tight.queue.pending.length === 1, '第一段在排隊');
  await new Promise((r) => { setTimeout(r, 20); });
  tight.release();
  assert.equal((await job.promise).result.blocks.length, 3);
  assert.equal(s.history().length, 1);
});

test('等著重排的段也能立刻取消', async () => {
  const { queue, release } = await busyQueue(2);
  queue.maxPending = 1;
  const s = setup({ queue });
  const job = s.start();
  await until(() => queue.pending.length === 1, '第一段在排隊');
  job.cancel();
  await failsWith(job.promise, 'CANCELLED');
  await until(() => imageStats(queue).claude === 0 && queue.pending.length === 0, '收乾淨');
  release();
  await until(s.isIdle, '名額還回來');
  assert.equal(s.claude.calls.length, 0);
});

test('切段失敗、沒有 Python、維護中 → 對應的錯誤、只記一筆，不呼叫 Claude', async () => {
  const cases = [
    ['IMAGE_RENDER_FAILED', { split: () => useSplitter({ error: imageRender.renderError('IMAGE_RENDER_FAILED', 'timeout') }) }],
    ['IMAGE_RENDER_UNAVAILABLE', { split: () => useSplitter({ error: imageRender.renderError('IMAGE_RENDER_UNAVAILABLE', 'import') }) }],
    ['IMAGE_RENDER_UNAVAILABLE', { render: fakeRenderer({ unavailable: true }) }],
    ['COMPONENT_MAINTENANCE', { extra: { maintenance: () => true } }],
  ];
  for (const [code, { split = useSplitter, ...opts }] of cases) {
    const s = setup({ ...opts, split: split() });
    const err = await failsWith(s.start().promise, code);
    if (code === 'IMAGE_RENDER_UNAVAILABLE') assert.match(err.message, /需要本機 Python 環境/);
    assert.deepEqual([s.claude.calls.length, s.history().length], [0, 1], code);
    assert.ok(s.isIdle());
  }
});

test('維護鎖有傳給切段', async () => {
  const maintenance = () => false;
  const s = setup({ extra: { maintenance } });
  await s.start().promise;
  assert.equal(s.split.calls[0].blocked, maintenance);
});

function stripedPng(width, height) {
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
    const out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(zlib.crc32(body), body.length + 4);
    return out;
  };
  const rows = Buffer.alloc((width + 1) * height, 255);
  for (let y = 0; y < height; y++) {
    rows[y * (width + 1)] = 0;
    if (y % 200 >= 100 && y % 200 < 130) for (let x = 40; x < 160; x += 6) rows.fill(0, y * (width + 1) + 1 + x, y * (width + 1) + 4 + x);
  }
  const ihdr = Buffer.from(pngHeader(width, height).subarray(16, 29));
  ihdr[8] = 8;
  return Buffer.concat([pngHeader(1, 1).subarray(0, 8), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
}

test('真的切段與畫圖：4200 高的圖切兩段、譯圖和原圖一樣大', { skip: SKIP }, async () => {
  imageLong.setSplitterForTests(null);
  const claude = fakeClaude();
  const seen = [];
  const run = (opts) => { seen.push(opts); return Promise.resolve({ data: { blocks: [[36, 96, 164, 134, 'h', '原文', '譯文']] }, retried: false, rawEnvelope: {} }); };
  const s = setup({ image: stripedPng(200, 4200), claude: { ...claude, fn: run }, split: null, extra: { renderer: imageRender.defaultRenderer() } });
  const { result } = await s.start().promise;
  assert.equal(seen.length, 2);
  assert.equal(result.blocks.length, 2);
  const { parseImageHeader } = require('../image-fetch');
  const { width, height } = parseImageHeader(Buffer.from(result.rendered.base64, 'base64'));
  assert.deepEqual([width, height], [200, 4200]);
});
