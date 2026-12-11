'use strict';
// 腳本 0.14.5：送往本機伺服器的請求帶 redirect:'manual'＋不重複網址，瀏覽器端才會真的並行（plans/imt-lite-speed.md 項目 A）。
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const us = require(path.join(__dirname, '..', 'userscript', 'translate.user.js'));

test('makeParallelXhr：每筆加不重複的 _r、帶 redirect:manual；直接改原物件（保留無原型）、回傳底層的回傳值', () => {
  const seen = [];
  const send = us.makeParallelXhr((d) => { seen.push(d); return { abort() {}, n: seen.length }; });
  const a = Object.create(null);
  a.method = 'POST'; a.url = 'http://127.0.0.1:8787/translate/webpage';
  const b = Object.create(null);
  b.method = 'POST'; b.url = 'http://127.0.0.1:8787/translate/webpage';
  const ra = send(a);
  send(b);
  assert.equal(ra.n, 1);
  assert.equal(seen[0], a, '同一個物件，不複製');
  assert.equal(Object.getPrototypeOf(seen[0]), null);
  for (const d of seen) {
    assert.equal(d.redirect, 'manual');
    assert.match(d.url, /^http:\/\/127\.0\.0\.1:8787\/translate\/webpage\?_r=[0-9a-z]+$/);
    assert.equal(new URL(d.url).pathname, '/translate/webpage', '伺服器看的路徑不變');
  }
  assert.notEqual(seen[0].url, seen[1].url, '同一路徑同時送的兩筆網址不同');
  const c = { method: 'GET', url: 'http://127.0.0.1:8787/api/x?y=1' };
  send(c);
  assert.match(c.url, /\?y=1&_r=[0-9a-z]+$/, '已有查詢字串時用 & 接');
});
