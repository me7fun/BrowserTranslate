'use strict';
// 網頁翻譯的 Google 引擎路徑（plans/imt-lite-google.md）：替身 deps.google，不連網
const test = require('node:test');
const assert = require('node:assert/strict');

const { translateWebpage, paragraphKey } = require('../webpage');
const { TaskQueue } = require('../queue');
const { TranslationHistory } = require('../history');
const { defaultConfig, validateSettings } = require('../config');

const M = (n, s) => `⟦${n}⟧${s}⟦/${n}⟧`;

function makeDeps({ google, models = {} } = {}) {
  const base = defaultConfig();
  const settings = Object.freeze({ ...base, token: 't'.repeat(64), models: { ...base.models, webpage: 'google', ...models } });
  const store = new Map();
  const sets = [];
  const logs = { info: [], warn: [] };
  const calls = [];
  const deps = {
    store: { get: () => settings },
    cache: {
      get: async (k) => (store.has(k) ? { data: { text: store.get(k) } } : null),
      set: async (k, v) => { sets.push({ k, v }); store.set(k, v.data.text); },
    },
    queue: new TaskQueue({ maxConcurrency: 1, maxPending: 20 }),
    history: new TranslationHistory(20),
    log: { info: (m) => logs.info.push(String(m)), warn: (m) => logs.warn.push(String(m)) },
    runClaude: async () => { throw new Error('不該呼叫 Claude'); },
    ensureIsolation: async () => { throw new Error('不該跑 Claude 隔離自檢'); },
    google: google || { translateBatch: async (texts, opts) => { calls.push({ texts, opts }); return texts.map((t) => `譯:${t}`); } },
  };
  return { deps, store, sets, logs, calls, settings };
}

test('Google：未命中的整批送 deps.google、寫快取（鍵 model google）；批內去重；不經 Claude 隔離自檢與佇列；紀錄 model google', async () => {
  const { deps, sets, calls, logs } = makeDeps();
  const out = await translateWebpage({ targetLang: 'zh-TW', items: [{ id: 'a', text: 'Hello' }, { id: 'b', text: 'World' }, { id: 'c', text: 'Hello' }] }, deps).promise;
  assert.deepEqual(out.items, [{ id: 'a', text: '譯:Hello' }, { id: 'b', text: '譯:World' }, { id: 'c', text: '譯:Hello' }]);
  assert.equal(out.cached, false);
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].texts, ['Hello', 'World'], '同一段只送一次');
  assert.equal(calls[0].opts.targetLang, 'zh-TW');
  assert.equal(calls[0].opts.timeoutMs, deps.store.get().timeouts.webpage * 1000);
  assert.equal(sets.length, 2);
  assert.equal(sets[0].k, paragraphKey({ model: 'google', targetLang: 'zh-TW', text: 'Hello' }));
  assert.equal(sets[0].v.model, 'google');
  assert.deepEqual(sets[0].v.source, { text: 'Hello', targetLang: 'zh-TW' }, '快取存原文（設定頁修改快取用）');
  assert.equal(deps.history.list()[0].model, 'google');
  assert.ok(logs.info.some((l) => / model=google items=3 hits=0 misses=2 fallback=0 .*result=ok/.test(l)));
  assert.ok(!logs.info.join('\n').includes('Hello'), 'log 不帶原文');
});

test('Google：快取命中不送；全部命中 cached:true；和 Claude 的快取不互相命中', async () => {
  const { deps, store, calls } = makeDeps();
  store.set(paragraphKey({ model: 'google', targetLang: 'zh-TW', text: 'Hello' }), '快取:Hello');
  store.set(paragraphKey({ model: 'haiku', targetLang: 'zh-TW', text: 'World' }), 'Claude:World');
  const out = await translateWebpage({ targetLang: 'zh-TW', items: [{ id: 'a', text: 'Hello' }, { id: 'b', text: 'World' }] }, deps).promise;
  assert.deepEqual(out.items, [{ id: 'a', text: '快取:Hello' }, { id: 'b', text: '譯:World' }]);
  assert.deepEqual(calls[0].texts, ['World'], 'Claude 的快取不算命中');
  const again = await translateWebpage({ targetLang: 'zh-TW', items: [{ id: 'a', text: 'Hello' }, { id: 'b', text: 'World' }] }, deps).promise;
  assert.equal(again.cached, true);
  assert.equal(calls.length, 1);
});

test('Google：帶標記的段落整段送；標記合格寫快取；不合格（例如依語序重排）→ fallback、不寫快取、log 記 markFail', async () => {
  const src = `${M(1, 'red car')} ${M(2, 'of my friend')}`;
  const google = { translateBatch: async (texts) => texts.map((t) => (t === src ? `${M(2, '我朋友')}的${M(1, '紅車')}` : `${M(1, '紅車')}和${M(2, '朋友')}`)) };
  const { deps, sets, logs } = makeDeps({ google });
  const ok = `${M(1, 'red car')} ${M(2, 'and friend')}`;
  const out = await translateWebpage({ targetLang: 'zh-TW', items: [{ id: 'a', text: src, marks: 2 }, { id: 'b', text: ok, marks: 2 }] }, deps).promise;
  assert.deepEqual(out.items[0], { id: 'a', text: src, fallback: true });
  assert.deepEqual(out.items[1], { id: 'b', text: `${M(1, '紅車')}和${M(2, '朋友')}` });
  assert.equal(sets.length, 1, '只寫合格的那段');
  assert.ok(logs.info.some((l) => / fallback=1 markFail=1 /.test(l)));
});

test('Google：譯文空白 → fallback、不寫快取；frag 段落空白也一樣（Google 不懂可以留空）', async () => {
  const google = { translateBatch: async (texts) => texts.map(() => '  ') };
  const { deps, sets } = makeDeps({ google });
  const out = await translateWebpage({ targetLang: 'zh-TW', items: [{ id: 'a', text: 'Hello' }, { id: 'b', text: 'of', frag: true }] }, deps).promise;
  assert.ok(out.items.every((it) => it.fallback === true));
  assert.equal(sets.length, 0);
});

test('Google：整批錯誤 → 固定代碼與訊息（不帶原錯誤訊息）；紀錄記失敗；取消 → CANCELLED、不記紀錄', async () => {
  for (const [code, status] of [['GOOGLE_UNAVAILABLE', 502], ['GOOGLE_RATE_LIMITED', 503], ['GOOGLE_BAD_RESPONSE', 502], ['TIMEOUT', 504], ['SHUTTING_DOWN', 503]]) {
    const google = { translateBatch: async () => { throw Object.assign(new Error(`secret Hello ${code}`), { code }); } };
    const { deps } = makeDeps({ google });
    await assert.rejects(translateWebpage({ targetLang: 'zh-TW', items: [{ id: 'a', text: 'Hello' }] }, deps).promise, (e) => {
      assert.equal(e.code, code);
      assert.equal(e.status, status);
      assert.ok(!/secret|Hello/.test(e.message), '固定訊息');
      return true;
    });
    assert.equal(deps.history.list()[0].ok, false);
  }
  let seen = null;
  const google = { translateBatch: (texts, opts) => new Promise((resolve, reject) => { seen = opts.signal; opts.signal.addEventListener('abort', () => reject(Object.assign(new Error('x'), { code: 'CANCELLED' }))); }) };
  const { deps } = makeDeps({ google });
  const job = translateWebpage({ targetLang: 'zh-TW', items: [{ id: 'a', text: 'Hello' }] }, deps);
  await new Promise((r) => setImmediate(r));
  assert.equal(job.cancel(), true);
  assert.equal(seen.aborted, true, '取消會中止送給 Google 的請求');
  await assert.rejects(job.promise, (e) => e.code === 'CANCELLED');
  assert.equal(deps.history.list().length, 0);
  assert.equal(job.promote(), false);
});

test('Google：models.webpage 可以設成 google；其他用途設成 google → 設定驗證不通過', () => {
  const base = defaultConfig();
  const ok = validateSettings({ ...base, token: 't'.repeat(64), models: { ...base.models, webpage: 'google' } });
  assert.deepEqual(ok.errors.filter((e) => e.path.startsWith('models.')), []);
  for (const task of ['selection', 'input', 'subtitles', 'image', 'write', 'live']) {
    if (!(task in base.models)) continue;
    const { errors: errs } = validateSettings({ ...base, token: 't'.repeat(64), models: { ...base.models, [task]: 'google' } });
    assert.ok(errs.some((e) => e.path === `models.${task}`), task);
  }
});

test('Google：整批失敗但前面的塊已翻好 → 已翻好的段落照樣寫快取，整個請求仍失敗；下次只送沒翻到的', async () => {
  let n = 0;
  const google = { translateBatch: async (texts) => {
    n += 1;
    if (n === 1) throw Object.assign(new Error('x'), { code: 'GOOGLE_RATE_LIMITED', partial: [`譯:${texts[0]}`, undefined] });
    return texts.map((t) => `再:${t}`);
  } };
  const { deps, sets } = makeDeps({ google });
  const req = { targetLang: 'zh-TW', items: [{ id: 'a', text: 'Hello' }, { id: 'b', text: 'World' }] };
  await assert.rejects(translateWebpage(req, deps).promise, (e) => e.code === 'GOOGLE_RATE_LIMITED');
  assert.equal(sets.length, 1, '已翻好的那段寫快取');
  const out = await translateWebpage(req, deps).promise;
  assert.deepEqual(out.items, [{ id: 'a', text: '譯:Hello' }, { id: 'b', text: '再:World' }]);
});
