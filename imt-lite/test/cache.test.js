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
