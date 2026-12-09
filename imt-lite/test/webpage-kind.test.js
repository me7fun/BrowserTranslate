'use strict';
// 網頁翻譯的位置類別 kind（提示詞 webpage-v3）的伺服器端：很短的介面文字由腳本附上 kind＝這段字在網頁上的位置
// （nav｜button｜label｜heading），模型才知道「ホーム」是導覽的「首頁」。
// 請求的 kind 欄位驗證、批內身分與快取鍵區分（不帶 kind 的逐字不變）、送給模型的 items 帶 kind、
// 輸出不帶 kind、PLaMo 路徑不看 kind 但身分與快取鍵照樣區分。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const wp = require('../webpage');
const { translateWebpage, validateWebpageRequest, paragraphKey, buildWebpagePrompt, makeWebpageValidator } = wp;
const { TaskQueue } = require('../queue');
const { TranslationHistory } = require('../history');
const { defaultConfig } = require('../config');
const { makeKey } = require('../cache');

const M = (n, s) => `⟦${n}⟧${s}⟦/${n}⟧`;
const PROMPT = fs.readFileSync(path.join(__dirname, '..', 'prompts', 'webpage-v3.md'), 'utf8');

function makeDeps(overrides = {}, settingsPatch = {}) {
  const settings = Object.freeze({ ...defaultConfig(), token: 't'.repeat(64), ...settingsPatch });
  const store = new Map();
  const sets = [];
  const sources = [];
  const logs = { info: [], warn: [] };
  const deps = {
    store: { get: () => settings },
    cache: {
      get: async (k) => (store.has(k) ? { data: { text: store.get(k) } } : null),
      set: async (k, v) => { sets.push(k); sources.push(v.source); store.set(k, v.data.text); },
    },
    queue: new TaskQueue({ maxConcurrency: 1, maxPending: 20 }),
    history: new TranslationHistory(20),
    log: { info: (m) => logs.info.push(String(m)), warn: (m) => logs.warn.push(String(m)) },
    ...overrides,
  };
  return { deps, store, sets, sources, logs, settings };
}

function inputOf(prompt) {
  return JSON.parse(prompt.match(/<input>\n([\s\S]*?)\n<\/input>/)[1]);
}

// 模型替身：帶 kind 的段落譯文前面是「類別:」，不帶的是「譯:」；runs 記下每次收到的 items
function kindRunner(runs) {
  return async (opts) => {
    const input = inputOf(opts.prompt);
    runs.push({ items: input.items, systemPrompt: opts.systemPrompt });
    const items = input.items.map((it) => ({ id: it.id, text: `${it.kind ? `${it.kind}:` : '譯:'}${it.text}` }));
    return { data: { items }, rawEnvelope: { usage: {} }, retried: false, durationMs: 1 };
  };
}

test('驗證：kind 是 nav／button／label／heading 才收、正規化後保留；沒帶的照舊沒有 kind 這個鍵；其他值 → 400 且訊息不帶 kind 的值與原文', () => {
  assert.deepEqual(wp.ITEM_KINDS, ['nav', 'button', 'label', 'heading']);
  const marked = `${M(1, 'Add')} ${M(2, 'to cart')}`;
  const ok = validateWebpageRequest({
    items: [
      { id: 'a', text: 'ホーム', kind: 'nav' }, { id: 'b', text: 'カート', kind: 'button', extra: 'x' }, { id: 'c', text: '数量', kind: 'label' },
      { id: 'd', text: '商品説明', kind: 'heading' }, { id: 'e', text: marked, marks: 2, kind: 'button' },
      { id: 'f', text: 'Plain' }, { id: 'g', text: 'Plain two', kind: undefined },
    ],
  });
  assert.deepEqual(ok.items, [
    { id: 'a', text: 'ホーム', kind: 'nav' }, { id: 'b', text: 'カート', kind: 'button' }, { id: 'c', text: '数量', kind: 'label' },
    { id: 'd', text: '商品説明', kind: 'heading' }, { id: 'e', text: marked, marks: 2, kind: 'button' },
    { id: 'f', text: 'Plain' }, { id: 'g', text: 'Plain two' },
  ]);
  for (const kind of ['SECRET-KIND', 'NAV', 'nav ', '', 'body', 'toString', '__proto__', null, 0, 1, true, false, ['nav'], { nav: 1 }]) {
    assert.throws(() => validateWebpageRequest({ items: [{ id: 'ok', text: 'fine' }, { id: 'secret-id', text: 'SECRET-TEXT', kind }] }), (e) => {
      assert.equal(e.status, 400);
      assert.equal(e.code, 'INVALID_REQUEST');
      assert.match(e.message, /items\[1\]\.kind 必須是 nav、button、label、heading 其中之一/);
      for (const s of ['SECRET', 'secret-id', 'body', 'toString', '__proto__']) assert.ok(!e.message.includes(s), e.message);
      return true;
    }, JSON.stringify(kind));
  }
});

test('快取鍵：帶 kind 的段落鍵多一個 kind，不帶的鍵和加功能之前逐字相同；不同 kind 各一把鍵；帶標記時 markup 與 kind 並存', () => {
  const base = { model: 'claude-haiku-4-5', targetLang: 'zh-TW', text: 'ホーム' };
  // 獨立寫出、不經 paragraphKey：加 kind 之前的鍵
  const legacy = makeKey({ task: 'webpage', model: base.model, promptVersion: 'webpage-v3', input: { targetLang: 'zh-TW', text: 'ホーム' } });
  assert.equal(paragraphKey(base), legacy);
  assert.equal(paragraphKey({ ...base, kind: undefined }), legacy);
  const nav = paragraphKey({ ...base, kind: 'nav' });
  assert.equal(nav, makeKey({ task: 'webpage', model: base.model, promptVersion: 'webpage-v3', input: { targetLang: 'zh-TW', text: 'ホーム', kind: 'nav' } }));
  assert.notEqual(nav, legacy);
  assert.equal(new Set([legacy, ...wp.ITEM_KINDS.map((kind) => paragraphKey({ ...base, kind }))]).size, 5, '四種 kind 與不帶 kind 的鍵都不同');
  const t = `${M(1, 'Add')} ${M(2, 'to cart')}`;
  assert.equal(paragraphKey({ ...base, text: t, marks: 2, kind: 'button' }),
    makeKey({ task: 'webpage', model: base.model, promptVersion: 'webpage-v3', input: { targetLang: 'zh-TW', text: t, markup: 'webpage-markers-v4', kind: 'button' } }));
  // PLaMo、思考開關的鍵也一樣：不帶 kind 逐字不變、帶了才多一個
  assert.equal(paragraphKey({ model: 'plamo', targetLang: 'zh-TW', text: 'ホーム', plamoGlossary: 'fp' }),
    makeKey({ task: 'webpage', model: 'plamo', promptVersion: 'webpage-v3', input: { targetLang: 'zh-TW', text: 'ホーム', plamoGlossary: 'fp' } }));
  assert.equal(paragraphKey({ ...base, thinking: true, kind: 'label' }),
    makeKey({ task: 'webpage', model: base.model, promptVersion: 'webpage-v3', input: { targetLang: 'zh-TW', text: 'ホーム', thinking: true, kind: 'label' } }));
});

test('使用者訊息：帶 kind 的段落在 <input> 的 items 多一個 kind，不帶的段落沒有這個鍵（和以前逐字相同）；輸出驗證照舊只看 id／text', () => {
  const items = [{ id: 'p0', text: 'ホーム', kind: 'nav' }, { id: 'p1', text: '本文です', kind: undefined }, { id: 'p2', text: '数量', kind: 'label' }];
  const prompt = buildWebpagePrompt({ targetLang: 'zh-TW', items });
  assert.deepEqual(inputOf(prompt), { targetLang: 'zh-TW', items: [{ id: 'p0', text: 'ホーム', kind: 'nav' }, { id: 'p1', text: '本文です' }, { id: 'p2', text: '数量', kind: 'label' }] });
  assert.equal(buildWebpagePrompt({ targetLang: 'zh-TW', items: [{ id: 'p0', text: 'Hello', kind: undefined }] }),
    buildWebpagePrompt({ targetLang: 'zh-TW', items: [{ id: 'p0', text: 'Hello' }] }));
  assert.ok(!buildWebpagePrompt({ targetLang: 'zh-TW', items: [{ id: 'p0', text: 'Hello' }] }).includes('kind'));
  const v = makeWebpageValidator(items);
  assert.doesNotThrow(() => v({ items: [{ id: 'p0', text: '首頁' }, { id: 'p1', text: '這是內文' }, { id: 'p2', text: '數量' }] }));
  assert.throws(() => v({ items: [{ id: 'p0', text: '首頁' }, { id: 'p1', text: '這是內文' }] }), /段數不符/);
  assert.throws(() => v({ items: [{ id: 'p0', text: '首頁' }, { id: 'p1', text: '這是內文' }, { id: 'p2', text: '  ' }] }), /譯文是空的/);
});

test('Claude 路徑：同原文不同 kind（含不帶）在同一批各算一段、各自送模型、各自的快取鍵；回傳的 items 只有 id／text；系統提示是 webpage-v3 原檔', async () => {
  const runs = [];
  const { deps, sets } = makeDeps({ runClaude: kindRunner(runs) });
  const model = deps.store.get().models.webpage;
  const out = await translateWebpage({
    items: [
      { id: 'crumb', text: 'ホーム', kind: 'nav' }, { id: 'body', text: 'ホーム' }, { id: 'btn', text: 'ホーム', kind: 'button' },
      { id: 'crumb2', text: 'ホーム', kind: 'nav' }, { id: 'body2', text: 'ホーム' }, { id: 'qty', text: '数量', kind: 'label' },
    ],
  }, deps).promise;
  assert.equal(runs.length, 1);
  assert.deepEqual(runs[0].items, [
    { id: 'p0', text: 'ホーム', kind: 'nav' }, { id: 'p1', text: 'ホーム' }, { id: 'p2', text: 'ホーム', kind: 'button' }, { id: 'p3', text: '数量', kind: 'label' },
  ], '同原文同 kind 只送一次；不同 kind 各送一次；不帶 kind 的沒有這個鍵');
  assert.equal(runs[0].systemPrompt, PROMPT);
  assert.deepEqual(out.items, [
    { id: 'crumb', text: 'nav:ホーム' }, { id: 'body', text: '譯:ホーム' }, { id: 'btn', text: 'button:ホーム' },
    { id: 'crumb2', text: 'nav:ホーム' }, { id: 'body2', text: '譯:ホーム' }, { id: 'qty', text: 'label:数量' },
  ], '依原順序拼回、各用各的譯文；輸出不帶 kind');
  assert.deepEqual([...sets].sort(), [
    paragraphKey({ model, targetLang: 'zh-TW', text: 'ホーム', kind: 'nav' }), paragraphKey({ model, targetLang: 'zh-TW', text: 'ホーム' }),
    paragraphKey({ model, targetLang: 'zh-TW', text: 'ホーム', kind: 'button' }), paragraphKey({ model, targetLang: 'zh-TW', text: '数量', kind: 'label' }),
  ].sort());
});

test('Claude 路徑：快取依 kind 分開——不帶 kind 翻過的「ホーム」不會頂替帶 nav 的；各自命中各自的快取', async () => {
  const runs = [];
  const { deps } = makeDeps({ runClaude: kindRunner(runs) });
  const plain = await translateWebpage({ items: [{ id: 'a', text: 'ホーム' }] }, deps).promise;
  assert.deepEqual(plain.items, [{ id: 'a', text: '譯:ホーム' }]);
  const nav = await translateWebpage({ items: [{ id: 'b', text: 'ホーム', kind: 'nav' }] }, deps).promise;
  assert.deepEqual(nav.items, [{ id: 'b', text: 'nav:ホーム' }]);
  assert.equal(nav.cached, false, '帶 kind 的是另一把鍵：不吃不帶 kind 的快取');
  assert.equal(runs.length, 2);
  const again = await translateWebpage({ items: [{ id: 'c', text: 'ホーム', kind: 'nav' }, { id: 'd', text: 'ホーム' }] }, deps).promise;
  assert.deepEqual(again.items, [{ id: 'c', text: 'nav:ホーム' }, { id: 'd', text: '譯:ホーム' }]);
  assert.equal(again.cached, true);
  assert.equal(runs.length, 2, '全部命中不再呼叫模型');
});

test('Claude 路徑：帶標記又帶 kind 的段落——系統提示接上標記規則、送給模型的 item 帶 kind、標記照常驗證', async () => {
  const runs = [];
  const runClaude = async (opts) => {
    const input = inputOf(opts.prompt);
    runs.push({ items: input.items, systemPrompt: opts.systemPrompt });
    const items = input.items.map((it) => ({ id: it.id, text: it.text.replace('Add', '加入').replace('to cart', '購物車') }));
    return { data: { items }, rawEnvelope: { usage: {} }, retried: false, durationMs: 1 };
  };
  const { deps } = makeDeps({ runClaude });
  const t = `${M(1, 'Add')} ${M(2, 'to cart')}`;
  const out = await translateWebpage({ items: [{ id: 'x', text: t, marks: 2, kind: 'button' }] }, deps).promise;
  assert.deepEqual(runs[0].items, [{ id: 'p0', text: t, kind: 'button' }], 'marks 不送給模型，kind 送');
  assert.ok(runs[0].systemPrompt.startsWith(PROMPT) && runs[0].systemPrompt.length > PROMPT.length);
  assert.deepEqual(out.items, [{ id: 'x', text: `${M(1, '加入')} ${M(2, '購物車')}` }]);
});

test('PLaMo 路徑：不看 kind（只送原文）；批內身分與快取鍵照樣依 kind 區分；回傳的 items 只有 id／text', async () => {
  const sent = [];
  const plamo = {
    begin: () => ({
      translate: async (text) => { sent.push(text); return { dst: `譯:${text}`, retried: false }; },
      end() {}, cancel() { return true; }, promote() {},
    }),
  };
  const { deps, sets, sources, settings } = makeDeps({ plamo }, { models: { ...defaultConfig().models, webpage: 'plamo' } });
  const out = await translateWebpage({
    items: [{ id: 'a', text: 'ホーム', kind: 'nav' }, { id: 'b', text: 'ホーム' }, { id: 'c', text: 'ホーム', kind: 'nav' }, { id: 'd', text: '数量', kind: 'label' }],
  }, deps).promise;
  assert.deepEqual(sent, ['ホーム', 'ホーム', '数量'], '送給 PLaMo 的只有原文');
  assert.deepEqual(out.items, [{ id: 'a', text: '譯:ホーム' }, { id: 'b', text: '譯:ホーム' }, { id: 'c', text: '譯:ホーム' }, { id: 'd', text: '譯:数量' }]);
  assert.equal(sets.length, 3);
  assert.equal(new Set(sets).size, 3, '三段各一把鍵');
  assert.deepEqual(sources[0], { text: 'ホーム', targetLang: 'zh-TW', kind: 'nav', glossary: true }, '快取存原文與「有用詞彙表」（設定頁修改快取用）');
  const { glossaryFingerprint } = require('../plamo-translate');
  const fp = glossaryFingerprint(settings);
  assert.ok(sets.includes(paragraphKey({ model: 'plamo', targetLang: 'zh-TW', text: 'ホーム', plamoGlossary: fp, kind: 'nav' })));
  assert.ok(sets.includes(paragraphKey({ model: 'plamo', targetLang: 'zh-TW', text: 'ホーム', plamoGlossary: fp })));
  const again = await translateWebpage({ items: [{ id: 'e', text: 'ホーム', kind: 'nav' }, { id: 'f', text: '数量', kind: 'label' }] }, deps).promise;
  assert.equal(again.cached, true);
  assert.equal(sent.length, 3, '命中快取不再送 PLaMo');
});

test('提示詞 webpage-v3：輸入說明 kind 的四個值；規則 10 說 nav／button／label 是介面用語、舉例、看同批其他段落判斷網站類型、輸出不可帶 kind；原有九條規則都在', () => {
  assert.equal(wp.PROMPT_VERSION, 'webpage-v3');
  for (const old of ['webpage-v1.md', 'webpage-v2.md']) assert.equal(fs.existsSync(path.join(__dirname, '..', 'prompts', old)), false, `${old} 已改名`);
  for (const k of wp.ITEM_KINDS) assert.ok(PROMPT.includes(`\`${k}\` 是`), `輸入段說明 ${k}`);
  const rule = PROMPT.split('\n').find((l) => l.startsWith('10. '));
  assert.ok(rule, '有第 10 條規則');
  assert.match(rule, /`kind` 是 `nav`、`button`、`label` 的段落是網站的介面用語/);
  assert.match(rule, /不要逐字直譯/);
  for (const ex of ['`ホーム`／`Home` →「首頁」', '`数量`／`Qty` →「數量」', '`カート`／`Cart` →「購物車」', '`10%オフ`／`10% OFF` →「10% 折扣」']) assert.ok(rule.includes(ex), ex);
  assert.match(rule, /同一批的其他段落判斷這是哪一類網站（購物、新聞、文件）/);
  assert.match(rule, /輸出的 JSON 不可以帶 `kind`/);
  // v3（真機：`でフォロー` 當按鈕送會被翻成「取消追蹤」）：慣用說法不可改變原意；助詞開頭的片段只翻那幾個字
  assert.match(rule, /不可加上原文沒有的否定、取消或相反的動作（`フォロー`／`Follow` →「追蹤」，不可寫成「取消追蹤」）/);
  assert.match(rule, /開頭是助詞或介系詞的片段（`でフォロー`、`で購入`）.*只翻這幾個字（「追蹤」「購買」），不要補上原文沒有的動作或名稱/);
  assert.ok(rule.includes('{"items":[{"id":"...","text":"..."}]}'), '輸出格式不變');
  for (let n = 1; n <= 9; n += 1) assert.ok(PROMPT.split('\n').some((l) => l.startsWith(`${n}. `)), `規則 ${n} 還在`);
  // v3（真機：徽章 <span>10</span> %オフ 只送後半「%オフ」，譯文漏掉 %）
  assert.ok(PROMPT.split('\n').find((l) => l.startsWith('11. ')).includes('`%オフ`／`% OFF` →「% 折扣」，不可只寫「折扣」'));
});
