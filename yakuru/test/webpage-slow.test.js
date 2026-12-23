'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');

const { translateWebpage } = require('../webpage');
const { createPlamoTranslator } = require('../plamo-translate');
const { TaskQueue } = require('../queue');
const { TranslationHistory } = require('../history');
const { defaultConfig } = require('../config');

const M = (n, s) => `⟦${n}⟧${s}⟦/${n}⟧`;

function setup(infer) {
  const settings = Object.freeze({ ...defaultConfig(), token: 't'.repeat(64), models: { webpage: 'plamo' } });
  const sets = [];
  const log = { info() {}, warn() {} };
  const lane = { infer: async (o) => ({ dst: await infer(o.text), ms: 1, retried: false }), close() {}, promote() {} };
  const plamo = createPlamoTranslator({
    manager: { openLane: () => lane, availability: () => null },
    host: { hold() {}, release() {}, touch() {}, waitReady: async () => {} },
    getConfig: () => settings, log,
  });
  const deps = {
    store: { get: () => settings },
    cache: { get: async () => null, set: async (k, v) => { sets.push(v.data.text); } },
    queue: new TaskQueue({ maxConcurrency: 1, maxPending: 20 }),
    history: new TranslationHistory(20),
    log, plamo,
    runClaude: async () => { throw new Error('不該呼叫 Claude'); },
  };
  return { deps, sets };
}
const fail = (code) => { throw Object.assign(new Error(code), { code, retried: true }); };

test('單段 PLAMO_TIMEOUT 退回原文時多帶 slow: true（純文字、units、重複段都帶）；翻好的段落不帶、照常寫快取', async () => {
  const U = `${M(1, 'Slow link')} goes ${M(2, 'here')}.`;
  const { deps, sets } = setup((t) => (/Slow/.test(t) ? fail('PLAMO_TIMEOUT') : `譯文：${t}`));
  const out = await translateWebpage({ items: [{ id: 'a', text: 'Slow text here.' }, { id: 'b', text: 'Quick text here.' }, { id: 'c', text: U, units: 2 }, { id: 'd', text: 'Slow text here.' }] }, deps).promise;
  assert.deepEqual(out.items.map((it) => [it.id, it.fallback, it.slow]), [['a', true, true], ['b', undefined, undefined], ['c', true, true], ['d', true, true]]);
  assert.equal(out.items[0].text, 'Slow text here.');
  assert.ok(!('slow' in out.items[1]));
  assert.equal(sets.length, 1);
});

test('其他原因退回原文（譯文不合格、標記對不上、推論失敗）不帶 slow', async () => {
  for (const code of ['PLAMO_INVALID', 'PLAMO_EMPTY', 'PLAMO_HTTP_ERROR', 'PLAMO_TRUNCATED']) {
    const { deps } = setup(() => fail(code));
    const out = await translateWebpage({ items: [{ id: 'a', text: 'Some text here.' }] }, deps).promise;
    assert.deepEqual(out.items, [{ id: 'a', text: 'Some text here.', fallback: true }], code);
  }
  const { deps } = setup(() => '標記不見了');
  const src = `${M(1, 'One link')} goes ${M(2, 'here')}.`;
  const out = await translateWebpage({ items: [{ id: 'a', text: src, units: 2 }] }, deps).promise;
  assert.deepEqual(out.items, [{ id: 'a', text: src, fallback: true }]);
});

test('整個請求超過時限（TIMEOUT）照舊整筆失敗', async () => {
  const { deps } = setup(() => fail('TIMEOUT'));
  await assert.rejects(translateWebpage({ items: [{ id: 'a', text: 'Some text here.' }] }, deps).promise, (e) => e.code === 'TIMEOUT' && e.status === 504);
});
