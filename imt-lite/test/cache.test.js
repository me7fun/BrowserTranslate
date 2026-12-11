'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { createCache, makeKey } = require('../cache');

let root;
test.before(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'imt-lite-cache-test-')); });
test.after(() => { fs.rmSync(root, { recursive: true, force: true }); });

const base = {
  task: 'subtitles',
  model: 'sonnet',
  promptVersion: 'subtitles-v1',
  input: { cues: [{ id: '1', text: 'こんにちは' }], title: 'T', targetLang: 'zh-TW' },
};

test('相同輸入同鍵（欄位順序不影響）；任一項不同鍵就不同', () => {
  const k = makeKey(base);
  assert.match(k, /^[0-9a-f]{64}$/);
  const reordered = {
    promptVersion: base.promptVersion,
    input: { targetLang: 'zh-TW', title: 'T', cues: [{ text: 'こんにちは', id: '1' }] },
    model: base.model,
    task: base.task,
  };
  assert.equal(makeKey(reordered), k);

  const variants = [
    { ...base, input: { ...base.input, cues: [{ id: '1', text: 'こんばんは' }] } },
    { ...base, input: { ...base.input, cues: [{ id: '2', text: 'こんにちは' }] } },
    { ...base, input: { ...base.input, title: 'U' } },
    { ...base, input: { ...base.input, targetLang: 'en' } },
    { ...base, model: 'haiku' },
    { ...base, promptVersion: 'subtitles-v2' },
    { ...base, task: 'image' },
  ];
  const keys = new Set([k, ...variants.map(makeKey)]);
  assert.equal(keys.size, variants.length + 1);
});

test('資料夾延後建立；寫入／讀取／統計／清除', async () => {
  const dir = path.join(root, 'c1');
  const cache = createCache(dir);
  assert.equal(fs.existsSync(dir), false);
  assert.deepEqual(await cache.getStats(), { files: 0, bytes: 0 });
  assert.equal(await cache.get(makeKey(base)), null);
  assert.equal(fs.existsSync(dir), false, '讀取不應建立資料夾');

  const k1 = makeKey(base);
  const k2 = makeKey({ ...base, model: 'opus' });
  await cache.set(k1, { task: 'subtitles', model: 'sonnet', promptVersion: 'subtitles-v1', data: { cues: [{ id: '1', text: '你好' }] } });
  await cache.set(k2, { task: 'subtitles', model: 'opus', promptVersion: 'subtitles-v1', data: { cues: [] } });

  const e = await cache.get(k1);
  assert.equal(e.task, 'subtitles');
  assert.equal(e.model, 'sonnet');
  assert.deepEqual(e.data, { cues: [{ id: '1', text: '你好' }] });

  const st = await cache.getStats();
  assert.equal(st.files, 2);
  const expectBytes = fs.statSync(cache.fileFor(k1)).size + fs.statSync(cache.fileFor(k2)).size;
  assert.equal(st.bytes, expectBytes);
  assert.ok(fs.readdirSync(dir).every((n) => n.endsWith('.json')), '不留暫存檔');

  const r = await cache.clear();
  assert.deepEqual(r, { removedFiles: 2, freedBytes: expectBytes });
  assert.deepEqual(await cache.getStats(), { files: 0, bytes: 0 });
  assert.equal(await cache.get(k1), null);
});

test('毀損的快取檔被略過並刪除', async () => {
  const dir = path.join(root, 'c2');
  const cache = createCache(dir);
  const k = makeKey(base);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(cache.fileFor(k), '{ 這不是 JSON');
  assert.equal(await cache.get(k), null);
  assert.equal(fs.existsSync(cache.fileFor(k)), false);

  fs.writeFileSync(cache.fileFor(k), JSON.stringify({ nope: 1 }));
  assert.equal(await cache.get(k), null);
});

test('非法快取鍵被拒絕（防路徑穿越）', async () => {
  const cache = createCache(path.join(root, 'c3'));
  await assert.rejects(cache.get('../../etc/passwd'), /快取鍵/);
});

// ---- 設定頁修改快取用的 list／update／remove（plans/imt-lite-cache-edit.md）----
const wkey = (n) => makeKey({ task: 'webpage', model: 'sonnet', promptVersion: 'w1', input: { n } });

test('set：有 source 才寫 source；list 只列出指定 task 且帶 source 的項目，新到舊、可搜尋、分頁', async () => {
  const cache = createCache(path.join(root, 'list'));
  const k1 = wkey(1); const k2 = wkey(2); const k3 = wkey(3); const k4 = wkey(4);
  await cache.set(k1, { task: 'webpage', model: 'sonnet', promptVersion: 'w1', data: { text: '你好' }, source: { text: 'Hello', targetLang: 'zh-TW' } });
  await new Promise((r) => setTimeout(r, 30));
  await cache.set(k2, { task: 'webpage', model: 'google', promptVersion: 'w1', data: { text: '世界' }, source: { text: 'World', targetLang: 'zh-TW' } });
  await cache.set(k3, { task: 'webpage', model: 'sonnet', promptVersion: 'w1', data: { text: '舊的' } });
  await cache.set(k4, { task: 'subtitles', model: 'sonnet', promptVersion: 's1', data: { text: 'x' }, source: { text: 'x', targetLang: 'zh-TW' } });
  assert.equal('source' in (await cache.get(k3)), false, '沒給 source 就不寫這個欄位');
  assert.deepEqual((await cache.get(k1)).source, { text: 'Hello', targetLang: 'zh-TW' });

  const all = await cache.list({ task: 'webpage' });
  assert.equal(all.total, 2);
  assert.equal(all.truncated, false);
  assert.deepEqual(all.entries.map((e) => e.key), [k2, k1], '新到舊');
  assert.deepEqual(all.entries[1], { key: k1, model: 'sonnet', targetLang: 'zh-TW', source: { text: 'Hello', targetLang: 'zh-TW' }, text: '你好', createdAt: all.entries[1].createdAt, editedAt: null });

  assert.deepEqual((await cache.list({ task: 'webpage', query: 'hello' })).entries.map((e) => e.key), [k1], '原文不分大小寫');
  assert.deepEqual((await cache.list({ task: 'webpage', query: '世界' })).entries.map((e) => e.key), [k2], '譯文也搜');
  const page = await cache.list({ task: 'webpage', offset: 1, limit: 1 });
  assert.deepEqual(page.entries.map((e) => e.key), [k1]);
  assert.equal(page.total, 2);

  const capped = await cache.list({ task: 'webpage', maxScan: 1 });
  assert.equal(capped.truncated, true);
  assert.ok(capped.entries.length <= 1, '只讀了一個候選檔');
  assert.equal(await cache.list({ task: 'webpage', isStale: () => true }), null, '有更新的請求就停下');
  assert.equal((await cache.list({ task: 'webpage', maxBytes: 10 })).total, 0, '超過大小上限的檔不讀');
});

// 頁面標題（plans/imt-lite-web-page-title-context.md 步驟 3）：Claude 引擎的短段落 source 多存 pageTitle，搜尋也比對它
test('list 的搜尋也比對 source.pageTitle（有才比）；沒有 pageTitle 的項目照舊只比原文與譯文', async () => {
  const cache = createCache(path.join(root, 'list-title'));
  const k1 = wkey(11); const k2 = wkey(12); const k3 = wkey(13);
  await cache.set(k1, { task: 'webpage', model: 'opus', promptVersion: 'w1', data: { text: '小八貓／胃' }, source: { text: 'ハチワレ／い', targetLang: 'zh-TW', pageTitle: 'ちいかわクリニック ないぞういろいろマスコット' } });
  await cache.set(k2, { task: 'webpage', model: 'opus', promptVersion: 'w1', data: { text: '小八貓／胃' }, source: { text: 'ハチワレ／い', targetLang: 'zh-TW', pageTitle: 'Other Shop Page' } });
  await cache.set(k3, { task: 'webpage', model: 'opus', promptVersion: 'w1', data: { text: '首頁' }, source: { text: 'ホーム', targetLang: 'zh-TW', kind: 'nav' } });
  const q = async (query) => (await cache.list({ task: 'webpage', query })).entries.map((e) => e.key).sort();
  assert.deepEqual(await q('クリニック'), [k1], '搜得到標題的片段');
  assert.deepEqual(await q('other shop'), [k2], '標題也不分大小寫');
  assert.deepEqual(await q('ハチワレ'), [k1, k2].sort(), '原文照舊');
  assert.deepEqual(await q('首頁'), [k3], '譯文照舊');
  assert.deepEqual(await q('nav'), [], '其他 source 欄位不比');
  // pageTitle 不是字串（壞檔）：不比、也不出錯
  const k4 = wkey(14);
  await cache.set(k4, { task: 'webpage', model: 'opus', promptVersion: 'w1', data: { text: 'x' }, source: { text: 'y', targetLang: 'zh-TW', pageTitle: 5 } });
  assert.deepEqual(await q('5'), []);
});

test('update：讀出→改→原子寫回；不存在回 null；mutate 丟錯就不寫；同一鍵依序執行', async () => {
  const cache = createCache(path.join(root, 'update'));
  const k = wkey(10);
  assert.equal(await cache.update(k, () => { throw new Error('不該被呼叫'); }), null);
  await cache.set(k, { task: 'webpage', model: 'sonnet', promptVersion: 'w1', data: { text: 'a' }, source: { text: 'A', targetLang: 'zh-TW' } });
  await assert.rejects(cache.update(k, () => { throw new Error('不合格'); }), /不合格/);
  assert.equal((await cache.get(k)).data.text, 'a');
  const order = [];
  await Promise.all([1, 2, 3].map((i) => cache.update(k, (e) => { order.push(i); return { ...e, data: { text: e.data.text + i } }; })));
  assert.deepEqual(order, [1, 2, 3]);
  assert.equal((await cache.get(k)).data.text, 'a123', '每次都讀到前一次寫回的結果');
  assert.throws(() => cache.update('../x', (e) => e), /./, '非法鍵');
});

test('remove：check 通過才刪；不存在回 false', async () => {
  const cache = createCache(path.join(root, 'remove'));
  const k = wkey(20);
  assert.equal(await cache.remove(k, () => {}), false);
  await cache.set(k, { task: 'webpage', model: 'sonnet', promptVersion: 'w1', data: { text: 'a' }, source: { text: 'A', targetLang: 'zh-TW' } });
  await assert.rejects(cache.remove(k, () => { throw new Error('不是網頁'); }), /不是網頁/);
  assert.ok(await cache.get(k));
  assert.equal(await cache.remove(k, () => {}), true);
  assert.equal(await cache.get(k), null);
});

// ---------------------------------------------------------------------------
// 快取格式規則（cache.js 檔頭；plans/imt-lite-dist-stage3.md 3a）：新舊版共用同一個快取資料夾（公開版更新後、回復舊版後）。
// 不相容的格式變更只能用新的資料夾或在鍵裡加格式版號；舊版讀到新版寫的檔不誤用、不刪。
// ---------------------------------------------------------------------------

const { CACHE_FORMAT } = require('../cache');

const dirOf = (name) => fs.mkdtempSync(path.join(root, `${name}-`));
const filesIn = (dir) => (fs.existsSync(dir) ? fs.readdirSync(dir).sort() : []);

test('格式規則：現行格式版號是 1；寫出去的檔和以前逐字相同（不帶 format 欄位）', async () => {
  assert.equal(CACHE_FORMAT, 1);
  const dir = dirOf('fmt-same');
  const cache = createCache(dir);
  const k = makeKey(base);
  await cache.set(k, { task: 'subtitles', model: 'sonnet', promptVersion: 'subtitles-v1', data: { cues: [] } });
  const entry = JSON.parse(fs.readFileSync(path.join(dir, `${k}.json`), 'utf8'));
  assert.deepEqual(Object.keys(entry).sort(), ['createdAt', 'data', 'model', 'promptVersion', 'task']);
});

test('格式規則：新版在鍵裡加格式版號 → 舊版同一筆輸入算出的鍵不同、讀不到（不誤用），新版的檔留著（不刪）', async () => {
  const dir = dirOf('fmt-key');
  const oldCache = createCache(dir);
  const newCache = createCache(dir);
  // 新版的寫法：輸入多一個格式版號（任何進鍵的欄位都行）
  const newKey = makeKey({ ...base, input: { ...base.input, cacheFormat: 2 } });
  const oldKey = makeKey(base);
  assert.notEqual(newKey, oldKey);
  await newCache.set(newKey, { task: 'subtitles', model: 'sonnet', promptVersion: 'subtitles-v1', data: { shape: 'v2', segments: [[1, 'x']] } });
  assert.equal(await oldCache.get(oldKey), null, '舊版沒命中，照常重新翻譯');
  assert.deepEqual(filesIn(dir), [`${newKey}.json`], '新版的檔還在');
  // 舊版寫自己的格式也不會蓋掉新版的
  await oldCache.set(oldKey, { task: 'subtitles', model: 'sonnet', promptVersion: 'subtitles-v1', data: { cues: [] } });
  assert.deepEqual(filesIn(dir), [`${newKey}.json`, `${oldKey}.json`].sort());
  assert.deepEqual((await newCache.get(newKey)).data, { shape: 'v2', segments: [[1, 'x']] });
  // 舊版的統計與設定頁列出（網頁翻譯）只讀不刪
  assert.equal((await oldCache.getStats()).files, 2);
  await oldCache.list({ task: 'webpage' });
  assert.deepEqual(filesIn(dir), [`${newKey}.json`, `${oldKey}.json`].sort());
});

test('格式規則：新版改用新的資料夾 → 舊版的資料夾裡看不到、也動不到', async () => {
  const parent = dirOf('fmt-dir');
  const oldCache = createCache(path.join(parent, 'cache'));
  const newCache = createCache(path.join(parent, 'cache-v2'));
  const k = makeKey(base);
  await newCache.set(k, { task: 'subtitles', model: 'sonnet', promptVersion: 'subtitles-v1', data: { shape: 'v2' } });
  assert.equal(await oldCache.get(k), null);
  await oldCache.clear();
  assert.deepEqual(filesIn(path.join(parent, 'cache-v2')), [`${k}.json`], '舊版的「清除快取」只清自己的資料夾');
});

test('格式規則：同一個鍵碰到標了較新格式版號（format > 1）的檔 → 當成沒命中、不刪、不改、不列出；remove／update 也不動它', async () => {
  const dir = dirOf('fmt-guard');
  const cache = createCache(dir);
  const k = makeKey({ ...base, task: 'webpage' });
  const file = path.join(dir, `${k}.json`);
  fs.mkdirSync(dir, { recursive: true });
  const future = JSON.stringify({ format: 2, task: 'webpage', model: 'haiku', promptVersion: 'x', data: { text: '譯文' }, source: { text: '原文', targetLang: 'zh-TW' } });
  fs.writeFileSync(file, future);
  assert.equal(await cache.get(k), null);
  assert.equal(fs.readFileSync(file, 'utf8'), future, '不刪不改');
  assert.equal(await cache.update(k, (e) => ({ ...e, data: { text: 'x' } })), null);
  assert.equal(await cache.remove(k, () => {}), false);
  assert.equal(fs.readFileSync(file, 'utf8'), future);
  assert.deepEqual((await cache.list({ task: 'webpage' })).entries, []);
  // format 是 1 或沒有：照常使用
  fs.writeFileSync(file, JSON.stringify({ format: 1, task: 'webpage', model: 'haiku', promptVersion: 'x', data: { text: '譯文' } }));
  assert.deepEqual((await cache.get(k)).data, { text: '譯文' });
});

test('S3：新格式的檔沒有 data 欄位（{"format":2,"payload":…}）→ 先看格式：當成沒有、不刪', async () => {
  const dir = dirOf('fmt-nodata');
  const cache = createCache(dir);
  const k = makeKey(base);
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${k}.json`);
  const future = JSON.stringify({ format: 2, payload: { anything: 1 } });
  fs.writeFileSync(file, future);
  assert.equal(await cache.get(k), null);
  assert.equal(fs.readFileSync(file, 'utf8'), future, '沒有被當成壞檔刪掉');
});

test('S3：讀不到（新格式）→ 翻完寫入同一個鍵：不蓋掉新版的檔（這筆這次不進快取）；舊格式／沒有檔照常寫', async () => {
  const dir = dirOf('fmt-noset');
  const cache = createCache(dir);
  const k = makeKey(base);
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${k}.json`);
  const future = JSON.stringify({ format: 2, task: 'subtitles', data: { shape: 'v2' } });
  fs.writeFileSync(file, future);
  assert.equal(await cache.get(k), null);
  await cache.set(k, { task: 'subtitles', model: 'sonnet', promptVersion: 'subtitles-v1', data: { cues: [] } });
  assert.equal(fs.readFileSync(file, 'utf8'), future, '新版的檔還在');
  assert.deepEqual(filesIn(dir), [`${k}.json`], '沒有留下暫存檔');
  // 現行格式的檔：照常覆寫
  fs.writeFileSync(file, JSON.stringify({ task: 'subtitles', data: { cues: ['old'] } }));
  await cache.set(k, { task: 'subtitles', model: 'sonnet', promptVersion: 'subtitles-v1', data: { cues: ['new'] } });
  assert.deepEqual((await cache.get(k)).data, { cues: ['new'] });
  // 壞掉的檔：照常覆寫
  fs.writeFileSync(file, '{ broken');
  await cache.set(k, { task: 'subtitles', model: 'sonnet', promptVersion: 'subtitles-v1', data: { cues: ['again'] } });
  assert.deepEqual((await cache.get(k)).data, { cues: ['again'] });
});

test('cache.js 檔頭寫明格式規則（新目錄或鍵裡加格式版號；舊版不誤用、不刪）', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'cache.js'), 'utf8');
  const head = src.slice(0, src.indexOf("const fs = require"));
  for (const s of ['格式', '新的資料夾', '格式版號', '不誤用', '不刪']) assert.ok(head.includes(s), s);
});
