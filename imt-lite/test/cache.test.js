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
