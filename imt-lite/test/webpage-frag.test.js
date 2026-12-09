'use strict';
// 逐節點退路的片段可以留空（frag；plans/imt-lite-web-frag-empty.md）。
// 真機案例：en.wikipedia.org/wiki/Electric_car 一段退到逐節點，8 筆裡「The」模型回空字串 →
// makeWebpageValidator 整批 SCHEMA_MISMATCH（schemaWhy=empty,empty）→ 腳本那一段維持原文。
// 修法：腳本給段落直屬的短片段帶 frag:true，伺服器允許它回空、照存照回（要不要寫到畫面由腳本決定）。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const wp = require('../webpage');
const { translateWebpage, validateWebpageRequest, paragraphKey, makeWebpageValidator, buildWebpagePrompt } = wp;
const { TaskQueue } = require('../queue');
const { TranslationHistory } = require('../history');
const { defaultConfig } = require('../config');
const { makeKey, createCache } = require('../cache');

const PROMPTS = path.join(__dirname, '..', 'prompts');
const BASE_PROMPT = fs.readFileSync(path.join(PROMPTS, 'webpage-v3.md'), 'utf8');
const MARK_PROMPT = fs.readFileSync(path.join(PROMPTS, 'webpage-markers-v4.md'), 'utf8');
const FRAG_PROMPT = fs.readFileSync(path.join(PROMPTS, 'webpage-frag-v1.md'), 'utf8');

const M = (n, s) => `⟦${n}⟧${s}⟦/${n}⟧`;
const MARKED = `${M(1, 'Read')} ${M(2, 'more')}`;
const MARKED_OK = `${M(1, '閱讀')}${M(2, '更多')}`;
const MARKED_BAD = `${M(1, '閱讀更多')}`;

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
const is400 = (e) => e.status === 400 && e.code === 'INVALID_REQUEST' && !/QZSECRET/.test(e.message);
// 和 claude.js 一樣：模型的輸出先過呼叫端給的 validate，不合格就是 SCHEMA_MISMATCH
function schemaChecked(opts, items) {
  try {
    opts.validate({ items });
  } catch (_) {
    const e = new Error('schema');
    e.code = 'SCHEMA_MISMATCH';
    e.retried = true;
    throw e;
  }
  return reply(items);
}
// 虛詞回空字串、其餘照翻（模型對「The」的實際行為）
const EMPTY_WORDS = new Set(['The', 'of the', 'Do not']);
const modelText = (it) => (EMPTY_WORDS.has(it.text) ? '' : `譯:${it.text}`);

test('重現（真機）：逐節點的一批裡「The」回空字串 → 帶 frag 就不再整批 SCHEMA_MISMATCH，其他片段照常回', async () => {
  const runClaude = async (opts) => schemaChecked(opts, inputOf(opts.prompt).items.map((it) => ({ id: it.id, text: modelText(it) })));
  const { deps } = makeDeps({ runClaude });
  const out = await translateWebpage({
    items: [
      { id: 'p7.0', text: 'The', frag: true },
      { id: 'p7.1', text: 'Tesla Model Y' },
      { id: 'p7.2', text: 'became the best-selling car in the world in 2023.' },
      { id: 'p7.4', text: 'of the', frag: true },
      { id: 'p7.5', text: 'electric cars' },
    ],
  }, deps).promise;
  assert.deepEqual(out.items, [
    { id: 'p7.0', text: '' },
    { id: 'p7.1', text: '譯:Tesla Model Y' },
    { id: 'p7.2', text: '譯:became the best-selling car in the world in 2023.' },
    { id: 'p7.4', text: '' },
    { id: 'p7.5', text: '譯:electric cars' },
  ]);
});

test('不帶 frag 的片段回空字串：照舊整批 SCHEMA_MISMATCH（不可空的規則不變）', async () => {
  const runClaude = async (opts) => schemaChecked(opts, inputOf(opts.prompt).items.map((it) => ({ id: it.id, text: modelText(it) })));
  const { deps, sets, logs } = makeDeps({ runClaude });
  await assert.rejects(
    translateWebpage({ items: [{ id: 'a', text: 'The' }, { id: 'b', text: 'Tesla Model Y' }, { id: 'c', text: 'of the', frag: true }] }, deps).promise,
    (e) => e.code === 'SCHEMA_MISMATCH' && e.status === 502,
  );
  assert.equal(sets.length, 0);
  assert.match(logs.info.find((l) => /翻譯結束/.test(l)), / result=SCHEMA_MISMATCH .*schemaWhy=empty/);
});

test('請求驗證：frag 只能是 true、不能和 marks 併用；沒帶就不留這個鍵；可以和 kind 併用；錯誤訊息不帶原文', () => {
  const ok = validateWebpageRequest({ items: [{ id: 'a', text: 'The', frag: true }, { id: 'b', text: 'The' }, { id: 'c', text: 'Home', frag: true, kind: 'nav' }, { id: 'd', text: MARKED, marks: 2 }] });
  assert.deepEqual(ok.items[0], { id: 'a', text: 'The', frag: true });
  assert.deepEqual(ok.items[1], { id: 'b', text: 'The' });
  assert.ok(!('frag' in ok.items[1]));
  assert.deepEqual(ok.items[2], { id: 'c', text: 'Home', frag: true, kind: 'nav' });
  assert.ok(!('frag' in ok.items[3]));
  for (const frag of [false, 1, 0, 'true', null, [], {}, 'QZSECRET']) {
    assert.throws(() => validateWebpageRequest({ items: [{ id: 'a', text: 'QZSECRET The', frag }] }), is400, JSON.stringify(frag));
  }
  assert.throws(() => validateWebpageRequest({ items: [{ id: 'a', text: MARKED, marks: 2, frag: true }] }), is400);
  assert.throws(() => validateWebpageRequest({ items: [{ id: 'a', text: MARKED, marks: 2, keep: [1], frag: true }] }), is400);
});

test('makeWebpageValidator：帶 frag 的空譯文（空字串、只有空白）合格；不帶的仍不合格（empty）；其他規則不變', () => {
  const why = [];
  const validate = makeWebpageValidator([{ id: 'p0', text: 'The', frag: true }, { id: 'p1', text: 'The' }], (w) => why.push(w));
  validate({ items: [{ id: 'p0', text: '' }, { id: 'p1', text: '這' }] });
  validate({ items: [{ id: 'p0', text: '  ' }, { id: 'p1', text: '這' }] });
  validate({ items: [{ id: 'p0', text: '這' }, { id: 'p1', text: '這' }] });
  assert.deepEqual(why, []);
  assert.throws(() => validate({ items: [{ id: 'p0', text: '' }, { id: 'p1', text: '' }] }), /第 2 段/);
  assert.throws(() => validate({ items: [{ id: 'p0' }, { id: 'p1', text: '這' }] }), /缺少 text/);
  assert.throws(() => validate({ items: [{ id: 'p0', text: null }, { id: 'p1', text: '這' }] }), /缺少 text/);
  assert.throws(() => validate({ items: [{ id: 'p0', text: '' }] }), /段數不符/);
  assert.deepEqual(why, ['empty', 'text', 'text', 'count']);
});

test('快取鍵：不帶 frag 的鍵和改動前逐字相同（固定輸入的雜湊）；帶 frag 的多一個 frag＝規則版本，和不帶的分開', () => {
  assert.equal(wp.FRAG_VERSION, 'webpage-frag-v1');
  assert.equal(wp.PROMPT_VERSION, 'webpage-v3');
  assert.equal(wp.MARKUP_VERSION, 'webpage-markers-v4');
  const base = { model: 'haiku', targetLang: 'zh-TW', text: 'The' };
  const marked = `${M(1, 'A')} ${M(2, 'bicycle brake')}`;
  // 這六把是改動前（沒有 frag 這個功能時）用同樣輸入算出來的
  assert.equal(paragraphKey(base), '759888acb957271a67abf4a8b3da8610ced36a9e683d3d68e1758936d60f727a');
  assert.equal(paragraphKey({ ...base, kind: 'button' }), '2eccbe96771c2a476ad7b29a0f5cad06dd3d7edee392466a7080ca30243d9472');
  assert.equal(paragraphKey({ ...base, thinking: true }), 'f11b231dff3d8b25fece643a85bc3186e5853edd7dca137272720adb9ed42538');
  assert.equal(paragraphKey({ model: 'plamo', targetLang: 'zh-TW', text: 'The', plamoGlossary: 'fp' }), '6001fc1c5a64b498f875864696c9b6ded852048bdac197cab2872846fa69a867');
  assert.equal(paragraphKey({ model: 'haiku', targetLang: 'zh-TW', text: marked, marks: 2 }), 'c1400d7cbbff1fda1c11116ae13eb34ea867004d3f19c8353c99df4b402b0c9c');
  assert.equal(paragraphKey({ model: 'haiku', targetLang: 'zh-TW', text: marked, marks: 2, keep: [2] }), 'ba06718507d20d51769b492e26299e78d97b71392f94bb6202db2ea82d113496');
  // frag 沒帶、false、undefined：都不進鍵
  assert.equal(paragraphKey({ ...base, frag: undefined }), paragraphKey(base));
  assert.equal(paragraphKey({ ...base, frag: false }), paragraphKey(base));
  // 帶 frag：多一個欄位
  const fk = paragraphKey({ ...base, frag: true });
  assert.equal(fk, makeKey({ task: 'webpage', model: 'haiku', promptVersion: 'webpage-v3', input: { targetLang: 'zh-TW', text: 'The', frag: 'webpage-frag-v1' } }));
  assert.equal(paragraphKey({ ...base, frag: true, kind: 'button' }),
    makeKey({ task: 'webpage', model: 'haiku', promptVersion: 'webpage-v3', input: { targetLang: 'zh-TW', text: 'The', frag: 'webpage-frag-v1', kind: 'button' } }));
  const pk = paragraphKey({ model: 'plamo', targetLang: 'zh-TW', text: 'The', plamoGlossary: 'fp', frag: true });
  assert.equal(pk, makeKey({ task: 'webpage', model: 'plamo', promptVersion: 'webpage-v3', input: { targetLang: 'zh-TW', text: 'The', plamoGlossary: 'fp', frag: 'webpage-frag-v1' } }));
  assert.equal(new Set([paragraphKey(base), fk, paragraphKey({ ...base, frag: true, kind: 'button' }), paragraphKey({ ...base, kind: 'button' }), pk]).size, 5);
});

test('buildWebpagePrompt：帶 frag 的 item 在提示裡看得到 "frag":true；不帶的 item JSON 和以前逐字相同', () => {
  const prompt = buildWebpagePrompt({ targetLang: 'zh-TW', items: [{ id: 'p0', text: 'The', frag: true }, { id: 'p1', text: 'The' }, { id: 'p2', text: 'Home', kind: 'nav', frag: true }] });
  assert.ok(prompt.includes('{"id":"p0","text":"The","frag":true}'), prompt);
  assert.ok(prompt.includes('{"id":"p1","text":"The"}'));
  assert.deepEqual(inputOf(prompt).items[2], { id: 'p2', text: 'Home', kind: 'nav', frag: true });
  // 沒有任何 frag 的提示：整份和改動前逐字相同
  assert.equal(
    buildWebpagePrompt({ targetLang: 'zh-TW', items: [{ id: 'p0', text: 'The' }, { id: 'p1', text: 'Home', kind: 'nav' }] }),
    ['請把 <input> 中的網頁段落翻譯成「繁體中文（台灣用語）」（targetLang = zh-TW），依照系統指示只輸出 JSON。', '<input>', '{"targetLang":"zh-TW","items":[{"id":"p0","text":"The"},{"id":"p1","text":"Home","kind":"nav"}]}', '</input>'].join('\n'),
  );
});

test('整合：送給模型的實際 prompt 看得到 "frag":true、拿到的 validate 讓帶 frag 的空結果通過（不帶的不通過）；同樣的字帶與不帶 frag 不去重、各寫各的快取；log 記 frags=N、不帶原文', async () => {
  const seen = [];
  const runClaude = async (opts) => {
    seen.push(opts);
    return schemaChecked(opts, inputOf(opts.prompt).items.map((it) => ({ id: it.id, text: it.frag ? '' : `譯:${it.text}` })));
  };
  const { deps, sets, store, logs } = makeDeps({ runClaude });
  const out = await translateWebpage({
    items: [
      { id: 'a', text: 'The', frag: true },
      { id: 'b', text: 'The' },
      { id: 'c', text: 'Home', kind: 'nav', frag: true },
      { id: 'd', text: 'The', frag: true },
      { id: 'e', text: '  ', frag: true },
    ],
  }, deps).promise;
  assert.equal(seen.length, 1);
  const opts = seen[0];
  assert.ok(opts.prompt.includes('{"id":"p0","text":"The","frag":true}'), opts.prompt);
  assert.deepEqual(inputOf(opts.prompt).items, [
    { id: 'p0', text: 'The', frag: true },
    { id: 'p1', text: 'The' },
    { id: 'p2', text: 'Home', kind: 'nav', frag: true },
  ], '同文字同 frag 的重複段只送一份；帶與不帶各一份；空白段不送');
  // 拿它實際收到的 validate 來驗
  const ids = ['p0', 'p1', 'p2'];
  opts.validate({ items: ids.map((id) => ({ id, text: id === 'p1' ? '這' : '' })) });
  assert.throws(() => opts.validate({ items: ids.map((id) => ({ id, text: '' })) }), /第 2 段/);
  assert.deepEqual(out.items, [{ id: 'a', text: '' }, { id: 'b', text: '譯:The' }, { id: 'c', text: '' }, { id: 'd', text: '' }, { id: 'e', text: '  ' }]);
  const model = modelOf(deps);
  const kFrag = paragraphKey({ model, targetLang: 'zh-TW', text: 'The', frag: true });
  const kPlain = paragraphKey({ model, targetLang: 'zh-TW', text: 'The' });
  assert.equal(sets.length, 3);
  assert.equal(store.get(kFrag), '', '空字串照樣寫進快取');
  assert.equal(store.get(kPlain), '譯:The');
  assert.equal(store.get(paragraphKey({ model, targetLang: 'zh-TW', text: 'Home', kind: 'nav', frag: true })), '');
  assert.match(logs.info.find((l) => /網頁翻譯 task=webpage/.test(l)), / result=ok cached=false kinds=1 frags=4 units=0$/);
  assert.ok(![...logs.info, ...logs.warn].join('\n').includes('Home'), 'log 不帶原文');
});

test('快取（真的檔案快取）：帶 frag 的空譯文存得進；第二次相同請求直接命中、不呼叫模型；不帶 frag 的同一個字不命中那一筆', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'imt-frag-'));
  try {
    let calls = 0;
    const runClaude = async (opts) => { calls += 1; return schemaChecked(opts, inputOf(opts.prompt).items.map((it) => ({ id: it.id, text: it.frag ? '' : `譯:${it.text}` }))); };
    const { deps, logs } = makeDeps({ runClaude, cache: createCache(dir) });
    const body = () => ({ items: [{ id: 'a', text: 'The', frag: true }, { id: 'b', text: 'electric cars' }] });
    const first = await translateWebpage(body(), deps).promise;
    assert.equal(calls, 1);
    assert.equal(first.cached, false);
    assert.deepEqual(first.items, [{ id: 'a', text: '' }, { id: 'b', text: '譯:electric cars' }]);
    const hit = await deps.cache.get(paragraphKey({ model: modelOf(deps), targetLang: 'zh-TW', text: 'The', frag: true }));
    assert.equal(hit.data.text, '');
    const second = await translateWebpage(body(), deps).promise;
    assert.equal(calls, 1, '第二次不呼叫模型');
    assert.equal(second.cached, true);
    assert.deepEqual(second.items, first.items);
    assert.match(logs.info[logs.info.length - 1], / hits=2 misses=0 .* cached=true /);
    // 不帶 frag 的「The」是另一把鍵：要翻（而且不可空）
    const third = await translateWebpage({ items: [{ id: 'a', text: 'The' }] }, deps).promise;
    assert.equal(calls, 2);
    assert.deepEqual(third.items, [{ id: 'a', text: '譯:The' }]);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('快取讀取：不帶 frag 的鍵底下若有空白譯文，照舊當作沒有快取（重新翻譯）；帶 frag 的空字串才算命中', async () => {
  let calls = 0;
  const runClaude = async (opts) => { calls += 1; return reply(inputOf(opts.prompt).items.map((it) => ({ id: it.id, text: `譯:${it.text}` }))); };
  const { deps, store } = makeDeps({ runClaude });
  const model = modelOf(deps);
  store.set(paragraphKey({ model, targetLang: 'zh-TW', text: 'The' }), '');
  store.set(paragraphKey({ model, targetLang: 'zh-TW', text: 'of the', frag: true }), '');
  const out = await translateWebpage({ items: [{ id: 'a', text: 'The' }, { id: 'b', text: 'of the', frag: true }] }, deps).promise;
  assert.equal(calls, 1);
  assert.deepEqual(out.items, [{ id: 'a', text: '譯:The' }, { id: 'b', text: '' }]);
});

test('系統提示：沒有 frag 的呼叫和改動前逐字相同（一般＝webpage-v3、帶標記＝webpage-v3＋標記規則）；有 frag 才在最後接上片段規則', async () => {
  const seen = [];
  const runClaude = async (opts) => {
    seen.push(opts.systemPrompt);
    return reply(inputOf(opts.prompt).items.map((it) => ({ id: it.id, text: it.text.includes('⟦') ? MARKED_OK : `譯:${it.text}` })));
  };
  const run = async (items) => { const { deps } = makeDeps({ runClaude }); await translateWebpage({ items }, deps).promise; return seen[seen.length - 1]; };
  assert.equal(await run([{ id: 'a', text: 'Plain' }, { id: 'b', text: 'Home', kind: 'nav' }]), BASE_PROMPT);
  assert.equal(await run([{ id: 'a', text: 'Plain' }, { id: 'b', text: MARKED, marks: 2, keep: [1] }]), `${BASE_PROMPT}\n${MARK_PROMPT}`);
  assert.equal(await run([{ id: 'a', text: 'Plain' }, { id: 'b', text: 'The', frag: true }]), `${BASE_PROMPT}\n${FRAG_PROMPT}`);
  assert.equal(await run([{ id: 'a', text: 'The', frag: true }, { id: 'b', text: MARKED, marks: 2 }]), `${BASE_PROMPT}\n${MARK_PROMPT}\n${FRAG_PROMPT}`);
  assert.equal(seen.length, 4);
});

test('系統提示看的是「這次呼叫要翻的」：帶 frag 的那筆已在快取時，剩下的呼叫不接片段規則（和改動前逐字相同）', async () => {
  const seen = [];
  const runClaude = async (opts) => { seen.push(opts); return reply(inputOf(opts.prompt).items.map((it) => ({ id: it.id, text: `譯:${it.text}` }))); };
  const warmPool = { enabled: () => true, take: () => null };
  const { deps, store } = makeDeps({ runClaude, warmPool });
  store.set(paragraphKey({ model: modelOf(deps), targetLang: 'zh-TW', text: 'The', frag: true }), '');
  const out = await translateWebpage({ items: [{ id: 'a', text: 'The', frag: true }, { id: 'b', text: 'Plain' }] }, deps).promise;
  assert.deepEqual(out.items, [{ id: 'a', text: '' }, { id: 'b', text: '譯:Plain' }]);
  assert.equal(seen.length, 1);
  assert.equal(seen[0].systemPrompt, BASE_PROMPT);
  assert.equal(seen[0].pool, warmPool);
  assert.deepEqual(inputOf(seen[0].prompt).items, [{ id: 'p0', text: 'Plain' }]);
});

test('預熱池：帶 frag 的呼叫（第三種系統提示）不傳 pool——不佔用、不擠掉既有兩組；不帶的照舊傳；同批帶標記段落的補翻（標記規則那一組）照舊用池子', async () => {
  const seen = [];
  const runClaude = async (opts) => {
    seen.push(opts);
    const first = seen.length === 1 || seen.length === 2;
    return reply(inputOf(opts.prompt).items.map((it) => ({ id: it.id, text: it.text.includes('⟦') ? (first ? MARKED_BAD : MARKED_OK) : (it.frag ? '' : `譯:${it.text}`) })));
  };
  const warmPool = { enabled: () => true, take: () => null };
  // 1：沒有 frag → 傳 pool
  {
    const { deps } = makeDeps({ runClaude, warmPool });
    await translateWebpage({ items: [{ id: 'a', text: 'Plain' }] }, deps).promise;
    assert.equal(seen.length, 1);
    assert.equal(seen[0].pool, warmPool);
  }
  // 2：有 frag（同批還有帶標記、第一次不合格的段落）→ 第一次不傳 pool；補翻只送帶標記的那段、系統提示沒有片段規則、照舊傳 pool
  {
    const { deps } = makeDeps({ runClaude, warmPool });
    const out = await translateWebpage({ items: [{ id: 'a', text: 'The', frag: true }, { id: 'b', text: MARKED, marks: 2 }] }, deps).promise;
    assert.equal(seen.length, 3);
    assert.equal(seen[1].pool, undefined);
    assert.ok(seen[1].systemPrompt.endsWith(`\n${FRAG_PROMPT}`));
    assert.equal(seen[2].pool, warmPool);
    assert.equal(seen[2].systemPrompt, `${BASE_PROMPT}\n${MARK_PROMPT}`);
    assert.deepEqual(inputOf(seen[2].prompt).items, [{ id: 'p0', text: MARKED }]);
    seen[2].validate({ items: [{ id: 'p0', text: MARKED_OK }] });
    assert.throws(() => seen[2].validate({ items: [{ id: 'p0', text: '' }] }), /譯文是空的/, '補翻的驗證器不受 frag 影響');
    assert.deepEqual(out.items, [{ id: 'a', text: '' }, { id: 'b', text: MARKED_OK }]);
  }
});

test('共用進行中的工作：兩筆相同的帶 frag 請求只呼叫一次模型，兩邊都拿到空字串', async () => {
  let calls = 0;
  let release;
  const gate = new Promise((r) => { release = r; });
  const runClaude = async (opts) => { calls += 1; await gate; return reply(inputOf(opts.prompt).items.map((it) => ({ id: it.id, text: it.frag ? '' : `譯:${it.text}` }))); };
  const { deps } = makeDeps({ runClaude });
  const body = () => ({ items: [{ id: 1, text: 'The', frag: true }, { id: 2, text: 'cars' }] });
  const a = translateWebpage(body(), deps);
  const b = translateWebpage(body(), deps);
  await new Promise((r) => setTimeout(r, 20));
  release();
  const [ra, rb] = await Promise.all([a.promise, b.promise]);
  assert.equal(calls, 1);
  assert.deepEqual(ra.items, [{ id: 1, text: '' }, { id: 2, text: '譯:cars' }]);
  assert.deepEqual(rb.items, ra.items);
});

test('PLaMo 路徑不支援 frag（行為維持現狀）：帶 frag 的照常送翻、回空白就照舊 fallback（原文＋fallback:true、不寫快取）；有譯文時寫在帶 frag 的鍵下', async () => {
  const sent = [];
  const plamo = {
    begin: () => ({
      translate: async (text) => { sent.push(text); return { dst: text === 'The' ? '' : `譯:${text}`, retried: false }; },
      end() {}, cancel() { return true; }, promote() {},
    }),
  };
  const { deps, sets, store, settings } = makeDeps({ plamo }, { models: { ...defaultConfig().models, webpage: 'plamo' } });
  const out = await translateWebpage({ items: [{ id: 'a', text: 'The', frag: true }, { id: 'b', text: 'of the', frag: true }, { id: 'c', text: 'of the' }] }, deps).promise;
  assert.deepEqual(sent, ['The', 'of the', 'of the'], '只送原文；帶與不帶 frag 各算一段');
  assert.deepEqual(out.items, [{ id: 'a', text: 'The', fallback: true }, { id: 'b', text: '譯:of the' }, { id: 'c', text: '譯:of the' }]);
  const { glossaryFingerprint } = require('../plamo-translate');
  const fp = glossaryFingerprint(settings);
  assert.equal(sets.length, 2);
  assert.ok(sets.includes(paragraphKey({ model: 'plamo', targetLang: 'zh-TW', text: 'of the', plamoGlossary: fp, frag: true })));
  assert.ok(sets.includes(paragraphKey({ model: 'plamo', targetLang: 'zh-TW', text: 'of the', plamoGlossary: fp })));
  assert.ok(!store.has(paragraphKey({ model: 'plamo', targetLang: 'zh-TW', text: 'The', plamoGlossary: fp, frag: true })));
});

test('片段規則 webpage-frag-v1：說明 frag 的意思、不需要對應的字時 text 回空字串、不要照抄原文；webpage-v3 與標記規則沒有提到 frag', () => {
  assert.match(FRAG_PROMPT, /"frag": true/);
  assert.match(FRAG_PROMPT, /空字串/);
  assert.match(FRAG_PROMPT, /冠詞、介系詞、連接詞/);
  assert.match(FRAG_PROMPT, /照抄原文/);
  assert.ok(!BASE_PROMPT.includes('frag'));
  assert.ok(!MARK_PROMPT.includes('frag'));
});
