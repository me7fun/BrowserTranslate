'use strict';
// 從還沒寫完的模型輸出挑出寫完的段落（plans/imt-lite-stream-partial.md 第 2 點）
const test = require('node:test');
const assert = require('node:assert/strict');
const { extractItems } = require('../partial-json');

const ids = ['p0', 'p1', 'p2'];
const full = JSON.stringify({ items: [{ id: 'p0', text: '甲' }, { id: 'p1', text: '乙' }, { id: 'p2', text: '丙' }] });

test('完整輸出：全部段落；每個前綴只回已閉合的物件', () => {
  assert.deepEqual(extractItems(full, ids), [{ id: 'p0', text: '甲' }, { id: 'p1', text: '乙' }, { id: 'p2', text: '丙' }]);
  let last = 0;
  for (let n = 0; n <= full.length; n++) {
    const got = extractItems(full.slice(0, n), ids);
    assert.ok(got.length >= last, '只增不減');
    last = got.length;
    for (const it of got) assert.ok(full.slice(0, n).includes(JSON.stringify(it).slice(0, -1)), '每一筆都已在前綴裡寫完');
  }
  assert.deepEqual(extractItems('{"items":[{"id":"p0","text":"甲"},{"id":"p1","te', ids), [{ id: 'p0', text: '甲' }]);
  assert.deepEqual(extractItems('{"items":[{"id":"p0","text":"甲"}', ids), [{ id: 'p0', text: '甲' }]);
  assert.deepEqual(extractItems('{"items":[{"id":"p0","text":"甲', ids), []);
});

test('字串裡的 }、"、跳脫、"items" 字樣不影響；前面的圍欄與空白可以有', () => {
  const tricky = [{ id: 'p0', text: 'a}b{"items":[' }, { id: 'p1', text: 'q\\"x\\\\' }, { id: 'p2', text: '換\n行' }];
  const s = '```json\n ' + JSON.stringify({ note: '"items" 不是這個', items: tricky }, null, 2);
  assert.deepEqual(extractItems(s, ids), tricky);
  assert.deepEqual(extractItems(s.slice(0, s.indexOf('q\\\\')), ids), [tricky[0]]);
});

test('順序錯、形狀錯、多出的欄位、空輸入', () => {
  assert.deepEqual(extractItems('{"items":[{"id":"p1","text":"乙"}]}', ids), [], '第一個不是 p0 → 什麼都不給');
  assert.deepEqual(extractItems('{"items":[{"id":"p0","text":"甲"},{"id":"p2","text":"丙"}]}', ids), [{ id: 'p0', text: '甲' }]);
  assert.deepEqual(extractItems('{"items":[{"id":"p0","text":5}]}', ids), []);
  assert.deepEqual(extractItems('{"items":[{"id":0,"text":"甲"}]}', ids), []);
  assert.deepEqual(extractItems('{"items":[["p0"]]}', ids), []);
  assert.deepEqual(extractItems('{"items":[{"id":"p0","text":"甲","x":1}]}', ids), [{ id: 'p0', text: '甲' }], '多的欄位不管');
  assert.deepEqual(extractItems(full, ['p0']), [{ id: 'p0', text: '甲' }], '最多 ids.length 筆');
  for (const bad of ['', 'abc', '{"items":', '{"items":{}}', '{"other":[{"id":"p0","text":"甲"}]}']) assert.deepEqual(extractItems(bad, ids), [], bad);
  assert.deepEqual(extractItems(null, ids), []);
  // 巢狀物件裡的 "items" 不算（只認最外層物件自己的鍵）
  const nested = '{"example":{"items":[{"id":"p0","text":"WRONG"}]},"items":[{"id":"p0","text":"RIGHT"}]}';
  assert.deepEqual(extractItems(nested, ids), [{ id: 'p0', text: 'RIGHT' }]);
  assert.deepEqual(extractItems('{"example":{"items":[{"id":"p0","text":"WRONG"}]}', ids), [], '最外層的 items 還沒出現');
  assert.deepEqual(extractItems('[{"items":[{"id":"p0","text":"x"}]}]', ids), [], '最外層不是物件');
  assert.deepEqual(extractItems(full, []), []);
  assert.deepEqual(extractItems(full, null), []);
});
