'use strict';
// 帶標記段落的 keep（不可留空的格號）與伺服器補翻一次（plans/imt-lite-web-marks-keep.md A）。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const wp = require('../webpage');
const { translateWebpage, validateWebpageRequest, paragraphKey, marksOk } = wp;
const { TaskQueue } = require('../queue');
const { TranslationHistory } = require('../history');
const { defaultConfig } = require('../config');
const { makeKey } = require('../cache');

const M = (n, s) => `⟦${n}⟧${s}⟦/${n}⟧`;
const SRC = `${M(1, 'A')} ${M(2, 'bicycle brake')} ${M(3, 'reduces the speed of a bicycle.')}`;
const SHIFTED = `${M(1, '自行車煞車')}${M(2, '')}${M(3, '能降低自行車的速度。')}`;
const RIGHT = `${M(1, '')}${M(2, '自行車煞車')}${M(3, '能降低自行車的速度。')}`;

function makeDeps(overrides = {}, settingsPatch = {}) {
  const settings = Object.freeze({ ...defaultConfig(), token: 't'.repeat(64), ...settingsPatch });
  const store = new Map();
  const sets = [];
  const logs = { info: [], warn: [] };
  const deps = {
    store: { get: () => settings },
    cache: {
      get: async (k) => (store.has(k) ? { data: { text: store.get(k) } } : null),
      set: async (k, v) => { sets.push(k); store.set(k, v.data.text); },
    },
    queue: new TaskQueue({ maxConcurrency: 1, maxPending: 20 }),
    history: new TranslationHistory(20),
    log: { info: (m) => logs.info.push(String(m)), warn: (m) => logs.warn.push(String(m)) },
    ...overrides,
  };
  return { deps, store, sets, logs, settings };
}

const inputOf = (prompt) => JSON.parse(prompt.match(/<input>\n([\s\S]*?)\n<\/input>/)[1]);
const reply = (items, retried = false) => ({ data: { items }, rawEnvelope: { usage: {} }, retried, durationMs: 1 });
const modelOf = (deps) => deps.store.get().models.webpage;
const is400 = (e) => e.status === 400 && e.code === 'INVALID_REQUEST' && !/bicycle/.test(e.message);

test('請求驗證：keep 是 1..marks 之間由小到大不重複的整數陣列；沒帶就不留這個鍵；沒有 marks 卻帶 keep → 400', () => {
  const ok = validateWebpageRequest({ items: [{ id: 'a', text: SRC, marks: 3, keep: [2, 3] }, { id: 'b', text: SRC, marks: 3 }, { id: 'c', text: SRC, marks: 3, keep: [] }] });
  assert.deepEqual(ok.items[0], { id: 'a', text: SRC, marks: 3, keep: [2, 3] });
  assert.deepEqual(ok.items[1], { id: 'b', text: SRC, marks: 3 });
  assert.ok(!('keep' in ok.items[1]));
  assert.deepEqual(ok.items[2].keep, []);
  for (const keep of [[0], [4], [2, 2], [3, 2], [1.5], ['2'], 2, null, [1, 2, 3, 3]]) {
    assert.throws(() => validateWebpageRequest({ items: [{ id: 'a', text: SRC, marks: 3, keep }] }), is400, JSON.stringify(keep));
  }
  assert.throws(() => validateWebpageRequest({ items: [{ id: 'a', text: 'A bicycle brake', keep: [1] }] }), is400);
});

test('marksOk 帶 keep：不可留空的格是空的 → 不合格（真機那筆輸出）；沒帶 keep 時和以前一樣', () => {
  assert.equal(marksOk(SRC, SHIFTED, 3), true, '沒帶 keep：舊規則判定合格（這就是壞快取的來源）');
  assert.equal(marksOk(SRC, SHIFTED, 3, [2, 3]), false);
  assert.equal(marksOk(SRC, RIGHT, 3, [2, 3]), true, '冠詞那格可以空');
  assert.equal(marksOk(SRC, `${M(1, '')}${M(2, '  ')}${M(3, '能降低。')}`, 3, [2]), false, '只有空白也算空');
  assert.equal(marksOk(SRC, RIGHT, 3, []), true);
});

test('快取鍵：帶 keep 的多一個 keep；不帶的鍵和加功能之前逐字相同；不同 keep 各一把鍵', () => {
  const base = { model: 'haiku', targetLang: 'zh-TW', text: SRC, marks: 3 };
  const plain = paragraphKey(base);
  assert.equal(plain, makeKey({ task: 'webpage', model: 'haiku', promptVersion: wp.PROMPT_VERSION, input: { targetLang: 'zh-TW', text: SRC, markup: wp.MARKUP_VERSION } }));
  const k2 = paragraphKey({ ...base, keep: [2] });
  const k23 = paragraphKey({ ...base, keep: [2, 3] });
  assert.equal(new Set([plain, k2, k23, paragraphKey({ ...base, keep: [] })]).size, 4);
  assert.equal(k2, makeKey({ task: 'webpage', model: 'haiku', promptVersion: wp.PROMPT_VERSION, input: { targetLang: 'zh-TW', text: SRC, markup: wp.MARKUP_VERSION, keep: [2] } }));
  assert.equal(paragraphKey({ model: 'haiku', targetLang: 'zh-TW', text: 'Plain', keep: [1] }), paragraphKey({ model: 'haiku', targetLang: 'zh-TW', text: 'Plain' }), '沒有 marks 時 keep 不進鍵');
});

test('整合：keep 一路帶到送給模型的 items；沒帶 keep 的段落 JSON 不多這個鍵；同原文不同 keep 不去重、各寫各的快取', async () => {
  const seen = [];
  const runClaude = async (opts) => {
    const input = inputOf(opts.prompt);
    seen.push(input.items);
    return reply(input.items.map((it) => ({ id: it.id, text: it.text.includes('⟦') ? RIGHT : `譯:${it.text}` })));
  };
  const { deps, sets } = makeDeps({ runClaude });
  const out = await translateWebpage({
    items: [
      { id: 'a', text: SRC, marks: 3, keep: [2, 3] },
      { id: 'b', text: SRC, marks: 3, keep: [2] },
      { id: 'c', text: SRC, marks: 3 },
      { id: 'd', text: 'Plain', kind: 'nav' },
      { id: 'e', text: SRC, marks: 3, keep: [2, 3] },
    ],
  }, deps).promise;
  assert.equal(seen.length, 1);
  assert.deepEqual(seen[0], [
    { id: 'p0', text: SRC, keep: [2, 3] },
    { id: 'p1', text: SRC, keep: [2] },
    { id: 'p2', text: SRC },
    { id: 'p3', text: 'Plain', kind: 'nav' },
  ], '同 keep 的重複段只送一份；不同 keep、沒帶 keep 各一份');
  assert.deepEqual(out.items.map((it) => it.text), [RIGHT, RIGHT, RIGHT, '譯:Plain', RIGHT]);
  const model = modelOf(deps);
  for (const keep of [[2, 3], [2], undefined]) assert.ok(sets.includes(paragraphKey({ model, targetLang: 'zh-TW', text: SRC, marks: 3, keep })), JSON.stringify(keep));
  assert.equal(sets.length, 4);
});

test('整合：舊快取裡放錯格的譯文，帶 keep 的請求不採用（重新翻譯）', async () => {
  let calls = 0;
  const runClaude = async (opts) => { calls += 1; return reply(inputOf(opts.prompt).items.map((it) => ({ id: it.id, text: RIGHT }))); };
  const { deps, store } = makeDeps({ runClaude });
  store.set(paragraphKey({ model: modelOf(deps), targetLang: 'zh-TW', text: SRC, marks: 3, keep: [2, 3] }), SHIFTED);
  const out = await translateWebpage({ items: [{ id: 'a', text: SRC, marks: 3, keep: [2, 3] }] }, deps).promise;
  assert.equal(calls, 1);
  assert.deepEqual(out.items, [{ id: 'a', text: RIGHT }]);
});

test('補翻一次：第一次放錯格、補翻合格 → 回譯文並寫快取；補翻只送不合格的那幾段、接上標記規則；第一次合格的段落不重送', async () => {
  const calls = [];
  const runClaude = async (opts) => {
    const input = inputOf(opts.prompt);
    calls.push({ items: input.items, systemPrompt: opts.systemPrompt, timeoutMs: opts.timeoutMs });
    const first = calls.length === 1;
    return reply(input.items.map((it) => ({ id: it.id, text: it.text.includes('⟦') ? (first ? SHIFTED : RIGHT) : `譯:${it.text}` })), first);
  };
  const { deps, sets, logs } = makeDeps({ runClaude });
  const out = await translateWebpage({ items: [{ id: 'x', text: 'Plain' }, { id: 'y', text: SRC, marks: 3, keep: [2, 3] }] }, deps).promise;
  assert.equal(calls.length, 2);
  assert.deepEqual(calls[1].items, [{ id: 'p0', text: SRC, keep: [2, 3] }]);
  assert.match(calls[1].systemPrompt, /⟦1⟧…⟦\/1⟧/);
  assert.ok(calls[1].timeoutMs > 0 && calls[1].timeoutMs <= calls[0].timeoutMs, '補翻用剩下的時間，不另給一份期限');
  assert.deepEqual(out.items, [{ id: 'x', text: '譯:Plain' }, { id: 'y', text: RIGHT }]);
  assert.equal(sets.length, 2);
  const line = logs.info.find((l) => /翻譯結束/.test(l));
  assert.match(line, / result=ok retried=true retryWhy=INVALID_MODEL_JSON markRetry=1 markFixed=1/, '第一次內部重試過也照樣補翻');
  assert.ok(!/markFail=/.test(line));
  assert.ok(![...logs.info, ...logs.warn].join('\n').includes('bicycle'), 'log 不帶原文');
});

test('重試後成功、第一次不是合法 JSON：結束 log 帶第一次的分類與報錯位置（只有類別字樣，不帶內容）', async () => {
  const runClaude = async (opts) => {
    const r = reply(inputOf(opts.prompt).items.map((it) => ({ id: it.id, text: `譯:${it.text}` })), true);
    return { ...r, jsonDiags: [{ kind: 'other', len: 445, at: 32, near: 'quote|cjk' }] };
  };
  const { deps, logs } = makeDeps({ runClaude });
  await translateWebpage({ items: [{ id: 'x', text: 'Plain' }] }, deps).promise;
  const line = logs.info.find((l) => /翻譯結束/.test(l));
  assert.match(line, / retried=true retryWhy=INVALID_MODEL_JSON jsonKind=other jsonLen=445 jsonAt=32 jsonNear=quote\|cjk/);
});

test('重試後成功：jsonDiags 的類別不在白名單 → 不記位置', async () => {
  const runClaude = async (opts) => {
    const r = reply(inputOf(opts.prompt).items.map((it) => ({ id: it.id, text: `譯:${it.text}` })), true);
    return { ...r, jsonDiags: [{ kind: 'other', len: 9, at: 3, near: 'quote|<b>' }] };
  };
  const { deps, logs } = makeDeps({ runClaude });
  await translateWebpage({ items: [{ id: 'x', text: 'Plain' }] }, deps).promise;
  const line = logs.info.find((l) => /翻譯結束/.test(l));
  assert.match(line, / jsonKind=other jsonLen=9/);
  assert.ok(!/jsonAt=/.test(line));
});

test('補翻後仍放錯格 → 那段 fallback:true、不寫快取；最多補翻一次', async () => {
  let calls = 0;
  const runClaude = async (opts) => { calls += 1; return reply(inputOf(opts.prompt).items.map((it) => ({ id: it.id, text: it.text.includes('⟦') ? SHIFTED : `譯:${it.text}` }))); };
  const { deps, sets, logs } = makeDeps({ runClaude });
  const out = await translateWebpage({ items: [{ id: 'x', text: 'Plain' }, { id: 'y', text: SRC, marks: 3, keep: [2, 3] }] }, deps).promise;
  assert.equal(calls, 2);
  assert.deepEqual(out.items, [{ id: 'x', text: '譯:Plain' }, { id: 'y', text: SRC, fallback: true }]);
  assert.equal(sets.length, 1);
  assert.ok(!sets.includes(paragraphKey({ model: modelOf(deps), targetLang: 'zh-TW', text: SRC, marks: 3, keep: [2, 3] })));
  assert.match(logs.info.find((l) => /翻譯結束/.test(l)), / markFail=1 markRetry=1 markFixed=0/);
});

test('補翻本身失敗（丟錯）：整批不失敗，第一次合格的段落照常回並寫快取，不合格的回 fallback', async () => {
  let calls = 0;
  const runClaude = async (opts) => {
    calls += 1;
    if (calls === 2) { const e = new Error('boom'); e.code = 'SCHEMA_MISMATCH'; throw e; }
    return reply(inputOf(opts.prompt).items.map((it) => ({ id: it.id, text: it.text.includes('⟦') ? SHIFTED : `譯:${it.text}` })));
  };
  const { deps, sets, logs } = makeDeps({ runClaude });
  const out = await translateWebpage({ items: [{ id: 'x', text: 'Plain' }, { id: 'y', text: SRC, marks: 3, keep: [2, 3] }] }, deps).promise;
  assert.equal(calls, 2);
  assert.deepEqual(out.items, [{ id: 'x', text: '譯:Plain' }, { id: 'y', text: SRC, fallback: true }]);
  assert.equal(sets.length, 1);
  assert.match(logs.info.find((l) => /翻譯結束/.test(l)), / result=ok .*markFail=1 markRetry=1 markFixed=0/);
});

test('快取閘門只交給第一次、補翻不帶；等閘門的時間不佔補翻的時間預算（plans/yakuru-api-credit.md「實作補充」）', async () => {
  const cacheGate = { turn: () => null };
  const realNow = Date.now;
  let offset = 0;
  try {
    Date.now = () => realNow() + offset;
    const calls = [];
    const runClaude = async (opts) => {
      calls.push(opts);
      const first = calls.length === 1;
      if (first) offset = 8000;
      return { ...reply(inputOf(opts.prompt).items.map((it) => ({ id: it.id, text: first ? SHIFTED : RIGHT }))), ...(first ? { cacheWaitMs: 8000 } : {}) };
    };
    const { deps } = makeDeps({ runClaude, cacheGate }, { timeouts: { ...defaultConfig().timeouts, webpage: 10 } });
    const out = await translateWebpage({ items: [{ id: 'y', text: SRC, marks: 3, keep: [2, 3] }] }, deps).promise;
    assert.deepEqual(calls.map((c) => c.cacheGate === cacheGate), [true, false]);
    assert.equal(calls[1].cacheGate, undefined);
    assert.ok(calls[1].timeoutMs > 9000);
    assert.deepEqual(out.items, [{ id: 'y', text: RIGHT }]);
  } finally { Date.now = realNow; }
});

test('時間預算：剩下不到 5 秒不補翻（期限 4 秒）；已用時間過半也不補翻', async () => {
  const shifted = async (opts) => reply(inputOf(opts.prompt).items.map((it) => ({ id: it.id, text: SHIFTED })));
  {
    let calls = 0;
    const { deps, logs } = makeDeps({ runClaude: async (o) => { calls += 1; return shifted(o); } }, { timeouts: { ...defaultConfig().timeouts, webpage: 4 } });
    const out = await translateWebpage({ items: [{ id: 'y', text: SRC, marks: 3, keep: [2, 3] }] }, deps).promise;
    assert.equal(calls, 1);
    assert.deepEqual(out.items, [{ id: 'y', text: SRC, fallback: true }]);
    const line = logs.info.find((l) => /翻譯結束/.test(l));
    assert.match(line, / markFail=1/);
    assert.ok(!/markRetry=/.test(line));
  }
  {
    const realNow = Date.now;
    let skew = 0;
    Date.now = () => realNow() + skew;
    try {
      let calls = 0;
      const { deps } = makeDeps({ runClaude: async (o) => { calls += 1; skew += 40000; return shifted(o); } });
      const out = await translateWebpage({ items: [{ id: 'y', text: SRC, marks: 3, keep: [2, 3] }] }, deps).promise;
      assert.equal(calls, 1);
      assert.deepEqual(out.items, [{ id: 'y', text: SRC, fallback: true }]);
    } finally {
      Date.now = realNow;
    }
  }
});

test('PLaMo 路徑：照 keep 驗（不可留空的格是空的 → fallback），不補翻', async () => {
  let n = 0;
  const plamo = { begin: () => ({ translate: async () => { n += 1; return { dst: SHIFTED, retried: false }; }, end() {}, cancel() { return true; }, promote() {} }) };
  const { deps, sets } = makeDeps({ plamo }, { models: { ...defaultConfig().models, webpage: 'plamo' } });
  const out = await translateWebpage({ items: [{ id: 'a', text: SRC, marks: 3, keep: [2, 3] }] }, deps).promise;
  assert.equal(n, 1);
  assert.deepEqual(out.items, [{ id: 'a', text: SRC, fallback: true }]);
  assert.equal(sets.length, 0);
});

test('標記規則 v4：規則 3 說明 keep（列到的編號不可留空、名稱放在 keep 那一對），附真機例子；v3 檔名不留', () => {
  const dir = path.join(__dirname, '..', 'prompts');
  assert.equal(wp.MARKUP_VERSION, 'webpage-markers-v4');
  const md = fs.readFileSync(path.join(dir, 'webpage-markers-v4.md'), 'utf8');
  const rule = md.split('\n').find((l) => l.startsWith('3. '));
  assert.match(rule, /`keep` 欄位.*不可留空.*不在 `keep` 裡的編號才可以留空/);
  assert.ok(rule.includes('`⟦1⟧⟦/1⟧⟦2⟧自行車煞車⟦/2⟧⟦3⟧是一種裝置⟦/3⟧`'));
  assert.equal(fs.existsSync(path.join(dir, 'webpage-markers-v3.md')), false);
});
