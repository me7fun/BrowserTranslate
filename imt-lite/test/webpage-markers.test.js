'use strict';
// 網頁翻譯「僅顯示譯文」原地換字的伺服器端（plans/imt-lite-web-redesign.md 核心 2、修訂 2、3）：
// 行內標記 ⟦n⟧…⟦/n⟧ 的驗證、請求的 marks 欄位、快取鍵區分、提示詞只在帶標記時接上規則、
// 標記不合格的段回 fallback（不寫快取、不讓整批失敗）、PLaMo 路徑同樣處理。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const wp = require('../webpage');
const { translateWebpage, validateWebpageRequest, paragraphKey } = wp;
const { TaskQueue } = require('../queue');
const { TranslationHistory } = require('../history');
const { defaultConfig } = require('../config');
const { makeKey } = require('../cache');

const M = (n, s) => `⟦${n}⟧${s}⟦/${n}⟧`;
const BASE = fs.readFileSync(path.join(__dirname, '..', 'prompts', 'webpage-v3.md'), 'utf8');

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

function inputOf(prompt) {
  return JSON.parse(prompt.match(/<input>\n([\s\S]*?)\n<\/input>/)[1]);
}

test('標記解析：依 1..n 成對、依序、不巢狀才合格；標記以外的字（非 strict）併進前一段；殘留 ⟦⟧ 不合格', () => {
  assert.equal(typeof wp.splitMarked, 'function', '匯出 splitMarked');
  const { splitMarked, marksOk } = wp;
  assert.deepEqual(splitMarked(`${M(1, 'Click')} ${M(2, 'here')}`, 2, true), ['Click', 'here']);
  assert.deepEqual(splitMarked(`${M(1, ' 點擊 ')}${M(2, '這裡')}`, 2, false), ['點擊', '這裡']);
  // 標記外的標點：併進前一段（第一對之前的併進第一段）
  assert.deepEqual(splitMarked(`「${M(1, '點擊')}」${M(2, '這裡')}。`, 2, false), ['「點擊」', '這裡。']);
  assert.equal(splitMarked(`「${M(1, 'a')}${M(2, 'b')}`, 2, true), null, 'strict：標記外有字不合格');
  for (const bad of [
    `${M(2, 'b')}${M(1, 'a')}`,                       // 順序錯
    `${M(1, 'a')}`,                                   // 少一對
    `${M(1, 'a')}${M(2, 'b')}${M(3, 'c')}`,           // 多一對
    `⟦1⟧a⟦2⟧b⟦/2⟧⟦/1⟧`,   // 巢狀
    `${M(1, 'a')}${M(1, 'b')}`,                       // 重複編號
    `${M(1, 'a⟦')}${M(2, 'b')}`,                 // 殘留符號
    `${M(1, 'a')}${M(2, 'b')}⟧`,
    `⟦1⟧a⟦/1⟧⟦2⟧b`,     // 沒關
  ]) assert.equal(splitMarked(bad, 2, false), null, bad);
  // 模型輸出（v2）：原本有字母的段可以變空（虛詞沒有對應的譯文；哪幾段不能空由腳本判斷），但不能每一段有字母的都空；只有符號的段變空可以
  const src = `${M(1, 'Read')} ${M(2, 'more')}`;
  assert.equal(marksOk(src, `${M(1, '閱讀更多')}${M(2, '')}`, 2), true);
  assert.equal(marksOk(src, `${M(1, '')}${M(2, '')}`, 2), false, '有字母的段全空');
  assert.equal(marksOk(`${M(1, 'Next')} ${M(2, '→')}`, `${M(1, '')}${M(2, '→')}`, 2), false, '唯一有字母的段變空');
  assert.equal(marksOk(src, `${M(1, '閱讀')}${M(2, '更多')}`, 2), true);
  assert.equal(marksOk(`${M(1, 'Next')} ${M(2, '→')}`, `${M(1, '下一頁')}${M(2, '')}`, 2), true);
  assert.equal(marksOk(src, '閱讀更多', 2), false, '標記全丟');
});

test('驗證：marks（2..60 的整數）與標記相符才收、正規化後保留；不帶 marks 的照舊只留 id／text；不合格 → 400 且訊息不帶原文', () => {
  const ok = validateWebpageRequest({ items: [{ id: 'a', text: `${M(1, 'Hi')} ${M(2, 'there')}`, marks: 2 }, { id: 'b', text: 'Plain', marks: undefined }] });
  assert.deepEqual(ok.items, [{ id: 'a', text: `${M(1, 'Hi')} ${M(2, 'there')}`, marks: 2 }, { id: 'b', text: 'Plain' }]);
  const bad = (it, re) => assert.throws(() => validateWebpageRequest({ items: [it] }), (e) => {
    assert.equal(e.status, 400);
    assert.match(e.message, re);
    assert.ok(!e.message.includes('SECRET'), e.message);
    return true;
  });
  for (const marks of [1, 61, 2.5, '2', null, true]) bad({ id: 'a', text: `${M(1, 'SECRET')}${M(2, 'b')}`, marks }, /items\[0\]\.marks/);
  bad({ id: 'a', text: `${M(1, 'SECRET')}`, marks: 2 }, /items\[0\]\.text 的行內標記/);
  bad({ id: 'a', text: `x${M(1, 'SECRET')}${M(2, 'b')}`, marks: 2 }, /行內標記/);
  bad({ id: 'a', text: `${M(1, 'SECRET')}${M(2, '  ')}`, marks: 2 }, /行內標記/);
});

test('快取鍵：帶標記的段落多一個 markup（標記規則版本），不帶的鍵和加功能之前逐字相同', () => {
  const base = { model: 'claude-haiku-4-5', targetLang: 'zh-TW', text: 'Hello' };
  assert.equal(paragraphKey(base), makeKey({ task: 'webpage', model: base.model, promptVersion: 'webpage-v3', input: { targetLang: 'zh-TW', text: 'Hello' } }));
  const t = `${M(1, 'Hi')} ${M(2, 'there')}`;
  const marked = paragraphKey({ ...base, text: t, marks: 2 });
  assert.equal(marked, makeKey({ task: 'webpage', model: base.model, promptVersion: 'webpage-v3', input: { targetLang: 'zh-TW', text: t, markup: 'webpage-markers-v4' } }));
  assert.notEqual(marked, paragraphKey({ ...base, text: t }));
});

test('Claude 路徑：有帶標記的段落時系統提示接上標記規則；只有不帶標記的批次系統提示和 webpage-v3 逐字相同', async () => {
  const prompts = [];
  const runClaude = async (opts) => {
    prompts.push(opts.systemPrompt);
    const items = inputOf(opts.prompt).items.map((it) => ({ id: it.id, text: it.text.replace(/Hi/g, '嗨').replace(/there/g, '你好').replace(/Plain/g, '純文字') }));
    return { data: { items }, rawEnvelope: { usage: {} }, retried: false, durationMs: 1 };
  };
  const { deps } = makeDeps({ runClaude });
  await translateWebpage({ items: [{ id: 'a', text: 'Plain' }] }, deps).promise;
  assert.equal(prompts[0], BASE);
  const out = await translateWebpage({ items: [{ id: 'a', text: `${M(1, 'Hi')} ${M(2, 'there')}`, marks: 2 }, { id: 'b', text: 'Plain two' }] }, deps).promise;
  assert.ok(prompts[1].startsWith(BASE));
  assert.match(prompts[1], /⟦1⟧…⟦\/1⟧/);
  assert.deepEqual(out.items, [{ id: 'a', text: `${M(1, '嗨')} ${M(2, '你好')}` }, { id: 'b', text: '純文字 two' }]);
});

test('Claude 路徑：模型弄丟標記的那一段回 fallback:true（原文）、不寫快取；同批其他段照常寫快取；整批不失敗', async () => {
  const runClaude = async (opts) => {
    const items = inputOf(opts.prompt).items.map((it) => ({ id: it.id, text: it.text.includes('LOSE') ? '整段塞在一起' : `譯:${it.text}` }));
    return { data: { items }, rawEnvelope: { usage: {} }, retried: false, durationMs: 1 };
  };
  const { deps, sets, logs } = makeDeps({ runClaude });
  const bad = `${M(1, 'LOSE')} ${M(2, 'it')}`;
  const good = `${M(1, 'Keep')} ${M(2, 'it')}`;
  const out = await translateWebpage({ items: [{ id: 'x', text: bad, marks: 2 }, { id: 'y', text: good, marks: 2 }, { id: 'z', text: 'Plain' }] }, deps).promise;
  assert.deepEqual(out.items[0], { id: 'x', text: bad, fallback: true });
  assert.equal(out.items[1].text, `譯:${good}`);
  assert.equal(out.items[2].text, '譯:Plain');
  assert.equal(sets.length, 2, '只寫兩段合格的');
  assert.ok(!sets.includes(paragraphKey({ model: deps.store.get().models.webpage, targetLang: 'zh-TW', text: bad, marks: 2 })));
  assert.ok(logs.info.some((l) => / markFail=1/.test(l)));
  assert.ok(![...logs.info, ...logs.warn].join('\n').includes('LOSE'), 'log 不帶原文');
});

test('快取裡的帶標記譯文標記對不上：當作沒命中、重新翻譯', async () => {
  let calls = 0;
  const runClaude = async (opts) => {
    calls += 1;
    const items = inputOf(opts.prompt).items.map((it) => ({ id: it.id, text: `譯:${it.text}` }));
    return { data: { items }, rawEnvelope: { usage: {} }, retried: false, durationMs: 1 };
  };
  const { deps, store } = makeDeps({ runClaude });
  const t = `${M(1, 'Hi')} ${M(2, 'there')}`;
  store.set(paragraphKey({ model: deps.store.get().models.webpage, targetLang: 'zh-TW', text: t, marks: 2 }), '壞掉的快取');
  const out = await translateWebpage({ items: [{ id: 'a', text: t, marks: 2 }] }, deps).promise;
  assert.equal(calls, 1);
  assert.equal(out.items[0].text, `譯:${t}`);
});

test('同一段原文帶與不帶標記在同一批：各自翻、各自的快取鍵（不互相頂替）', async () => {
  const seen = [];
  const runClaude = async (opts) => {
    const items = inputOf(opts.prompt).items.map((it) => { seen.push(it.text); return { id: it.id, text: `譯:${it.text}` }; });
    return { data: { items }, rawEnvelope: { usage: {} }, retried: false, durationMs: 1 };
  };
  const { deps } = makeDeps({ runClaude });
  const t = `${M(1, 'Hi')} ${M(2, 'there')}`;
  const out = await translateWebpage({ items: [{ id: 'a', text: t, marks: 2 }, { id: 'b', text: t }] }, deps).promise;
  assert.equal(seen.length, 2);
  assert.equal(out.items[0].text, `譯:${t}`);
  assert.equal(out.items[1].text, `譯:${t}`);
});

test('PLaMo 路徑：帶標記的段落整段送；標記保留 → 寫快取；標記丟了 → fallback:true、不寫快取、記一行不帶原文的警告', async () => {
  const sent = [];
  const plamo = {
    begin: () => ({
      translate: async (text) => { sent.push(text); return { dst: text.includes('LOSE') ? '標記不見了' : text.replace('Hi', '嗨'), retried: false }; },
      end() {}, cancel() { return true; }, promote() {},
    }),
  };
  const { deps, sets, logs } = makeDeps({ plamo }, { models: { ...defaultConfig().models, webpage: 'plamo' } });
  const good = `${M(1, 'Hi')} ${M(2, 'there')}`;
  const bad = `${M(1, 'LOSE')} ${M(2, 'it')}`;
  const out = await translateWebpage({ items: [{ id: 'a', text: good, marks: 2 }, { id: 'b', text: bad, marks: 2 }] }, deps).promise;
  assert.deepEqual(sent, [good, bad]);
  assert.equal(out.items[0].text, `${M(1, '嗨')} ${M(2, 'there')}`);
  assert.deepEqual(out.items[1], { id: 'b', text: bad, fallback: true });
  assert.equal(sets.length, 1);
  assert.ok(logs.warn.some((l) => /行內標記對不上/.test(l)));
  assert.ok(![...logs.info, ...logs.warn].join('\n').includes('LOSE'));
});

// 真機 GAAHLERI 徽章 <span>10</span> %オフ：兩個節點各一對標記，模型把「%」漏掉變成「10折扣」
test('標記提示詞 v3：數字、百分比、貨幣符號、單位不可因為分在不同標記而漏掉（附例）；舊版檔名不留', () => {
  const dir = path.join(__dirname, '..', 'prompts');
  const md = fs.readFileSync(path.join(dir, 'webpage-markers-v4.md'), 'utf8');
  const rule = md.split('\n').find((l) => l.startsWith('6. '));
  assert.ok(rule, '有第 6 條規則');
  assert.match(rule, /數字、百分比、貨幣符號與單位.*不可因為被分在不同的標記裡而漏掉或重複/);
  assert.ok(rule.includes('`⟦1⟧10⟦/1⟧⟦2⟧ %オフ⟦/2⟧` → `⟦1⟧10⟦/1⟧⟦2⟧% 折扣⟦/2⟧`'));
  for (const old of ['webpage-markers-v1.md', 'webpage-markers-v2.md', 'webpage-markers-v3.md']) assert.equal(fs.existsSync(path.join(dir, old)), false, `${old} 已改名`);
});
