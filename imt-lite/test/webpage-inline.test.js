'use strict';
// 行內元素重排（units；plans/imt-lite-web-inline-reorder.md 階段 1：伺服器＋提示詞）。
// 段落帶 units＝n：只有行內元素用 ⟦k⟧…⟦/k⟧ 包住，其餘的字在標記外；模型可以照譯文語序調換整對標記的先後。
// 這裡驗：splitInline／inlineOk、請求驗證、身分與快取鍵、Claude 路徑（提示、補翻、快取、inline:true）、
// PLaMo、Google 改送 <a i=k> 標籤後收；設定關著時不收（fallback＋noInline）、快取編輯、設定欄位。舊腳本不送 units → 行為逐字不變。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const wp = require('../webpage');
const { translateWebpage, validateWebpageRequest, paragraphKey, splitInline, inlineOk, inlineMayDrop, buildWebpagePrompt,
  sourceOf, sourceEditable, validateEditedText, MAX_ITEM_CHARS, MAX_MARKS } = wp;
const { TaskQueue } = require('../queue');
const { TranslationHistory } = require('../history');
const { defaultConfig, validateSettings, sanitizePatch, toResponseSettings, deepMerge } = require('../config');
const { makeKey } = require('../cache');
const { glossaryFingerprint } = require('../plamo-translate');
const us = require('../userscript/translate.user.js');

const PROMPTS = path.join(__dirname, '..', 'prompts');
const BASE_PROMPT = fs.readFileSync(path.join(PROMPTS, 'webpage-v3.md'), 'utf8');
const MARK_PROMPT = fs.readFileSync(path.join(PROMPTS, 'webpage-markers-v4.md'), 'utf8');
const FRAG_PROMPT = fs.readFileSync(path.join(PROMPTS, 'webpage-frag-v1.md'), 'utf8');
const INLINE_PROMPT = fs.readFileSync(path.join(PROMPTS, 'webpage-inline-v1.md'), 'utf8');

const M = (n, s) => `⟦${n}⟧${s}⟦/${n}⟧`;
// 三個連結＋標記外的句子；合格的譯文把 2、3 對調
const SRC = `${M(1, 'Marie Curie')} received the ${M(2, 'Nobel Prize')} in ${M(3, 'Stockholm')} in 1903.`;
const OK = `${M(1, '瑪麗・居禮')}於 1903 年在${M(3, '斯德哥爾摩')}獲頒${M(2, '諾貝爾獎')}。`;
const BAD = `${M(1, '瑪麗・居禮')}於 1903 年在斯德哥爾摩獲頒${M(2, '諾貝爾獎')}。`;   // 少了第 3 對
const SRC2 = `${M(1, 'Tokyo')} and ${M(2, 'Kyoto')}`;
const OK2 = `${M(2, '京都')}與${M(1, '東京')}`;

function makeDeps(overrides = {}, settingsPatch = {}) {
  const settings = Object.freeze(deepMerge({ ...defaultConfig(), token: 't'.repeat(64) }, settingsPatch));
  const store = new Map();
  const sets = [];
  const gets = [];
  const logs = { info: [], warn: [] };
  const deps = {
    store: { get: () => settings },
    cache: {
      get: async (k) => { gets.push(k); return store.has(k) ? { data: { text: store.get(k) } } : null; },
      set: async (k, v) => { sets.push({ k, v }); store.set(k, v.data.text); },
    },
    queue: new TaskQueue({ maxConcurrency: 1, maxPending: 20 }),
    history: new TranslationHistory(20),
    log: { info: (m) => logs.info.push(String(m)), warn: (m) => logs.warn.push(String(m)) },
    ...overrides,
  };
  return { deps, store, sets, gets, logs, settings };
}

const inputOf = (prompt) => JSON.parse(prompt.match(/<input>\n([\s\S]*?)\n<\/input>/)[1]);
const reply = (items, retried = false) => ({ data: { items }, rawEnvelope: { usage: {} }, retried, durationMs: 1 });
const modelOf = (deps) => deps.store.get().models.webpage;
const is400 = (e) => e.status === 400 && e.code === 'INVALID_REQUEST' && !/QZSECRET/.test(e.message);
// 模型替身：帶 inline 的段落照 inlineOut(第幾次呼叫) 回，其餘「譯:原文」；記下每次呼叫的 opts
function modelStub(inlineOut = () => OK) {
  const seen = [];
  const runClaude = async (opts) => {
    seen.push(opts);
    const n = seen.length;
    return reply(inputOf(opts.prompt).items.map((it) => ({ id: it.id, text: it.inline ? inlineOut(n, it) : `譯:${it.text}` })));
  };
  return { seen, runClaude };
}
const unitsKey = (deps, text, units, extra = {}) => paragraphKey({ model: modelOf(deps), targetLang: 'zh-TW', text, units, ...extra });

// ---------------------------------------------------------------------------
// 伺服器單元
// ---------------------------------------------------------------------------

test('splitInline：單位、標記外的字、出現的先後；模型輸出可以調換先後，送來的段落（strict）要由小到大', () => {
  assert.deepEqual(splitInline(SRC, 3, true), { units: ['Marie Curie', 'Nobel Prize', 'Stockholm'], free: ['', ' received the ', ' in ', ' in 1903.'], order: [1, 2, 3] });
  assert.deepEqual(splitInline(OK, 3, false), { units: ['瑪麗・居禮', '諾貝爾獎', '斯德哥爾摩'], free: ['', '於 1903 年在', '獲頒', '。'], order: [1, 3, 2] });
  assert.equal(splitInline(OK, 3, true), null, 'strict：調換過先後的不收');
  assert.deepEqual(splitInline(`x${M(2, ' b ')}${M(1, '')}`, 2, false), { units: ['', ' b '], free: ['x', '', ''], order: [2, 1] }, '內容原樣（不去空白）、可以是空的');
  assert.equal(splitInline(`${M(1, 'a')}${M(2, ' ')}`, 2, true), null, 'strict：單位去空白後不可空');
  assert.ok(splitInline(`${M(1, 'a')}${M(2, ' ')}`, 2, false));
});

test('splitInline：重複編號、缺號、多一對、巢狀、沒收尾、殘留符號、編號補零、n 不合格 → null', () => {
  const bad = [
    [`${M(1, 'a')}${M(1, 'b')}`, 2, '重複編號'],
    [`${M(1, 'a')}`, 2, '缺號'],
    [`${M(1, 'a')}${M(3, 'b')}`, 2, '超出範圍'],
    [`${M(1, 'a')}${M(2, 'b')}${M(3, 'c')}`, 2, '多一對'],
    [`⟦1⟧a⟦2⟧b⟦/2⟧⟦/1⟧`, 2, '巢狀'],
    [`⟦1⟧a⟦/2⟧⟦2⟧b⟦/1⟧`, 2, '收尾的編號對不上'],
    [`${M(1, 'a')}⟦2⟧b`, 2, '沒收尾'],
    [`⟦/1⟧a⟦1⟧${M(2, 'b')}`, 2, '先收尾才開頭'],
    [`${M(1, 'a')}⟧${M(2, 'b')}`, 2, '標記外殘留符號'],
    [`${M(1, 'a⟦')}${M(2, 'b')}`, 2, '標記裡殘留符號'],
    [`${M(1, 'a')}${M(2, 'b')}⟦x⟧`, 2, '尾巴殘留符號'],
    [`⟦01⟧a⟦/01⟧${M(2, 'b')}`, 2, '編號補零'],
    ['no marks', 2, '沒有標記'],
    [`${M(1, 'a')}${M(2, 'b')}`, 0, 'n=0'],
    [`${M(1, 'a')}${M(2, 'b')}`, 2.5, 'n 不是整數'],
  ];
  for (const [text, n, why] of bad) {
    assert.equal(splitInline(text, n, false), null, why);
    assert.equal(splitInline(text, n, true), null, `${why}（strict）`);
  }
});

test('inlineOk：調換先後合格；結構不合格、有字母的單位變空、原文有句子但輸出標記外全空、過長 → 不合格；原樣單位（沒有字母）內容不驗', () => {
  assert.equal(inlineOk(SRC, OK, 3), true);
  assert.equal(inlineOk(SRC, BAD, 3), false, '少一對');
  assert.equal(inlineOk(SRC, `${OK}${M(3, '重複')}`, 3), false, '重複');
  assert.equal(inlineOk(SRC, `${M(1, '')}於 1903 年在${M(3, '斯德哥爾摩')}獲頒${M(2, '諾貝爾獎')}。`, 3), false, '有字母的單位變空');
  assert.equal(inlineOk(SRC, `${M(1, '  ')}x${M(3, '斯德哥爾摩')}${M(2, '諾貝爾獎')}`, 3), false, '只有空白也算空');
  assert.equal(inlineOk(SRC, `${M(1, '瑪麗・居禮')}${M(3, '斯德哥爾摩')} ${M(2, '諾貝爾獎')}`, 3), false, '原文標記外有句子，輸出標記外全空（只有空白）');
  // 原文標記外只有短虛詞：輸出標記外可以全空
  assert.equal(inlineOk(`${M(1, 'Tokyo')} of the ${M(2, 'Japan')}`, `${M(2, '日本')}${M(1, '東京')}`, 2), true);
  assert.equal(inlineOk(`${M(1, '東京')}の${M(2, '大学')}`, `${M(1, '東京')}${M(2, '大學')}`, 2), true);
  assert.equal(inlineOk(`${M(1, 'A')} of the ${M(2, 'B')}.`, `${M(2, 'B')}${M(1, 'A')}`, 2), true, '單獨的句點沒有字母：不算實質內容');
  assert.equal(inlineOk(`${M(1, 'A')} won. ${M(2, 'B')}`, `${M(2, 'B')}${M(1, 'A')}`, 2), false, '短但有句尾標點的字：算實質內容');
  assert.equal(inlineOk(`${M(1, 'A')} was born in the city of ${M(2, 'B')}`, `${M(2, 'B')}${M(1, 'A')}`, 2), false, '超過 4 個詞：算實質內容');
  assert.equal(inlineOk(`${M(1, 'A')} was born in the city of ${M(2, 'B')}`, `${M(1, 'A')}出生於${M(2, 'B')}`, 2), true);
  // 原樣單位：[17] 這種沒有字母的單位，輸出裡的內容不驗（被改、變空都合格）
  const cite = `${M(1, 'Paris')} is the capital of France.${M(2, '[17]')}`;
  assert.equal(inlineOk(cite, `${M(1, '巴黎')}是法國的首都。${M(2, '[17]')}`, 2), true);
  assert.equal(inlineOk(cite, `${M(1, '巴黎')}是法國的首都。${M(2, '〔十七〕')}`, 2), true, '一對括號包著的短標記：改寫的是標記自己');
  assert.equal(inlineOk(cite, `${M(1, '巴黎')}是法國的首都。${M(2, '〔17〕')}`, 2), true, '只有標點／數字的改寫');
  // 0.15.39：找不到原文、又寫了帶字母的字（不是一對括號包著的短標記）→ 分不出改寫還是吞了旁邊的字 → 不合格
  assert.equal(inlineOk(cite, `${M(1, '巴黎')}是法國的首都。${M(2, '參考資料十七')}`, 2), false);
  assert.equal(inlineOk(cite, `${M(1, '巴黎')}${M(2, '〔十七〕是法國的首都')}`, 2), false, '括號後面還有字');
  assert.equal(inlineOk(cite, `${M(1, '巴黎')}${M(2, '〔是法國的首都。十七〕')}`, 2), false, '括號裡有句尾標點');
  assert.equal(inlineOk(cite, `${M(1, '巴黎')}是法國的首都。${M(2, '')}`, 2), true);
  // 總長
  const long = `${M(1, '巴黎')}${'字'.repeat(MAX_ITEM_CHARS)}${M(2, '[17]')}`;
  assert.equal(inlineOk(cite, long, 2), false, '超過單段上限');
  // 填充用不重複的字（同一個字重複幾千次會被當成繞圈重複擋下，見 webpage-loop.test.js）
  const filler = Array.from({ length: MAX_ITEM_CHARS - 22 }, (_, i) => String.fromCharCode(0x4e00 + i)).join('');
  assert.equal(inlineOk(cite, `${M(1, '巴')}${filler}${M(2, '')}`, 2), true, '剛好在上限內');
  assert.equal(inlineOk(cite, `${M(1, '巴')}${'字'.repeat(MAX_ITEM_CHARS - 22)}${M(2, '')}`, 2), false, '同一個字重複幾千次＝繞圈重複');
  // 原文本身不合格、輸出不是字串
  assert.equal(inlineOk(OK, OK, 3), false, '原文要是 strict 合格的');
  assert.equal(inlineOk(SRC, null, 3), false);
  assert.equal(inlineOk(SRC, OK, 2), false);
});

test('門檻函式：伺服器的 inlineMayDrop 和腳本的 webMayDrop 對同一批樣本結果相同', () => {
  const samples = [
    '', ' ', 'a', 'the', 'of the', 'in the year of', 'one two three four five', 'x'.repeat(30), 'x'.repeat(31), 'aaaaaaaaaa bbbbbbbbbb ccccccccc',
    'He went home.', 'Really?', 'Stop!', 'e.g', 'in  the\n year', '\tof　the ', 'の', 'は', 'について', 'によるものである', '一二三四五六', '一二三四五六七',
    'です。', '嗎？', '的', 'A の B', 'received the', ' in 1903.', '1903', '—', '[17]', 'と and', 'ｶﾞ', '한국어', 'für die', 'à la carte du jour',
  ];
  for (const s of samples) assert.equal(inlineMayDrop(s), us.webMayDrop(s), JSON.stringify(s));
  assert.equal(inlineMayDrop('of the'), true);
  assert.equal(inlineMayDrop('He went home.'), false);
  assert.equal(inlineMayDrop(null), false);
});

test('請求驗證：units 收 1 到 MAX_MARKS 的整數（1＝只有一個行內元素的段落）、text 的標記要對得上；正規化 { id, text, units, kind? }；錯誤訊息不帶原文', () => {
  const ok = validateWebpageRequest({ items: [{ id: 'a', text: SRC, units: 3, extra: 1 }, { id: 'b', text: SRC2, units: 2, kind: 'heading' }, { id: 'c', text: 'Plain' }, { id: 'd', text: 'The', frag: true }] });
  assert.deepEqual(ok.items, [{ id: 'a', text: SRC, units: 3 }, { id: 'b', text: SRC2, units: 2, kind: 'heading' }, { id: 'c', text: 'Plain' }, { id: 'd', text: 'The', frag: true }]);
  assert.ok(!('units' in ok.items[2]), '沒帶就不留這個鍵');
  const many = Array.from({ length: MAX_MARKS }, (_, i) => M(i + 1, `w${i}`)).join(' ');
  assert.equal(validateWebpageRequest({ items: [{ id: 'a', text: many, units: MAX_MARKS }] }).items[0].units, MAX_MARKS);
  // 只有一個單位的段落也收（Google／PLaMo 的單一連結段落；plans/imt-lite-web-inline-single.md）
  const one = `The ${M(1, 'kyūsu')} is a traditional Japanese teapot.`;
  assert.deepEqual(validateWebpageRequest({ items: [{ id: 'a', text: one, units: 1 }] }).items, [{ id: 'a', text: one, units: 1 }]);
  assert.equal(wp.MIN_UNITS, 1);
  assert.throws(() => validateWebpageRequest({ items: [{ id: 'a', text: `QZSECRET ${SRC}`, units: 0 }] }), (e) => is400(e) && /必須是 1 到 \d+ 的整數/.test(e.message));
  for (const units of [0, MAX_MARKS + 1, -2, 2.5, '3', true, null, [3], {}, NaN]) {
    assert.throws(() => validateWebpageRequest({ items: [{ id: 'a', text: `QZSECRET ${SRC}`, units }] }), is400, JSON.stringify(units));
  }
  const badText = [
    [`${M(1, 'QZSECRET')}`, 2, '對數不符'],
    [`${M(1, 'QZSECRET')} ${M(2, 'b')}`, 1, 'units 是 1 但有兩對'],
    [`${M(2, 'QZSECRET')} ${M(1, 'b')}`, 2, '沒有由小到大'],
    [`${M(1, 'QZSECRET')} ${M(2, ' ')}`, 2, '單位是空的'],
    [`${M(1, 'QZSECRET')} ⟦ ${M(2, 'b')}`, 2, '殘留符號'],
    ['QZSECRET plain text', 2, '沒有標記'],
    [SRC, 2, 'units 比標記少'],
  ];
  for (const [text, units, why] of badText) {
    assert.throws(() => validateWebpageRequest({ items: [{ id: 'a', text, units }] }), (e) => is400(e) && /items\[0\]\.text/.test(e.message), why);
  }
});

test('請求驗證：units 不能和 marks／keep／frag 併用；同一批不可同時有帶 marks 與帶 units 的段落', () => {
  const marked = `${M(1, 'Read')} ${M(2, 'more')}`;
  for (const extra of [{ marks: 2 }, { keep: [1] }, { marks: 2, keep: [1] }, { frag: true }]) {
    assert.throws(() => validateWebpageRequest({ items: [{ id: 'a', text: marked, units: 2, ...extra }] }), (e) => is400(e) && /items\[0\]\.units/.test(e.message), JSON.stringify(extra));
  }
  const mixed = { items: [{ id: 'a', text: SRC, units: 3 }, { id: 'p', text: 'Plain' }, { id: 'b', text: marked, marks: 2 }] };
  assert.throws(() => validateWebpageRequest(mixed), (e) => is400(e) && /marks.*units/.test(e.message));
  assert.throws(() => validateWebpageRequest({ items: mixed.items.slice().reverse() }), is400, '順序無關');
  // 各自和純文字、frag、kind 同批都可以
  assert.equal(validateWebpageRequest({ items: [mixed.items[0], mixed.items[1], { id: 'f', text: 'The', frag: true }] }).items.length, 3);
  assert.equal(validateWebpageRequest({ items: [mixed.items[2], mixed.items[1], { id: 'f', text: 'The', frag: true }] }).items.length, 3);
});

test('快取鍵：不帶 units 的鍵和改動前逐字相同（固定輸入的雜湊）；帶 units 的多一個 inline＝規則版本，和 marks／frag／純文字都分開', () => {
  assert.equal(wp.INLINE_VERSION, 'webpage-inline-v1');
  assert.equal(wp.PROMPT_VERSION, 'webpage-v3');
  assert.equal(wp.MARKUP_VERSION, 'webpage-markers-v4');
  assert.equal(wp.FRAG_VERSION, 'webpage-frag-v1');
  const marked = `${M(1, 'A')} ${M(2, 'bicycle brake')}`;
  // 這幾把是改動前（沒有 units 這個功能時）用同樣輸入算出來的
  const before = [
    [{ model: 'haiku', targetLang: 'zh-TW', text: 'The' }, '759888acb957271a67abf4a8b3da8610ced36a9e683d3d68e1758936d60f727a'],
    [{ model: 'haiku', targetLang: 'zh-TW', text: 'The', kind: 'button' }, '2eccbe96771c2a476ad7b29a0f5cad06dd3d7edee392466a7080ca30243d9472'],
    [{ model: 'haiku', targetLang: 'zh-TW', text: 'The', thinking: true }, 'f11b231dff3d8b25fece643a85bc3186e5853edd7dca137272720adb9ed42538'],
    [{ model: 'haiku', targetLang: 'zh-TW', text: 'The', frag: true }, 'b477bfee4c3f8ca97b114a553710be45eac51f62cb2689fa3b0e452a79e99ab7'],
    [{ model: 'haiku', targetLang: 'ja', text: 'Home', frag: true, kind: 'nav' }, 'c19c3872574cd71d7f2894420007a65fe9563effa49f1cb7158274dd2ea41da3'],
    [{ model: 'haiku', targetLang: 'zh-TW', text: marked, marks: 2 }, 'c1400d7cbbff1fda1c11116ae13eb34ea867004d3f19c8353c99df4b402b0c9c'],
    [{ model: 'haiku', targetLang: 'zh-TW', text: marked, marks: 2, keep: [2] }, 'ba06718507d20d51769b492e26299e78d97b71392f94bb6202db2ea82d113496'],
    [{ model: 'sonnet', targetLang: 'zh-TW', text: marked, marks: 2, kind: 'heading' }, '25119493e880c326789f379a2ac5e9a1c092880acc68784f95a8ab9dc21777e8'],
    [{ model: 'haiku', targetLang: 'zh-TW', text: marked, marks: 2, keep: [1, 2], thinking: true }, '8b63182d67af4270db79926d8d2cf329ebec454904c2078735e7551dbe15e6a7'],
    [{ model: 'google', targetLang: 'en', text: marked, marks: 2 }, 'df12d64cc77620b1074ea6ec4a578ae56f7eaee9472fcd9db7986e04630d3337'],
    [{ model: 'plamo', targetLang: 'zh-TW', text: 'The', plamoGlossary: 'fp' }, '6001fc1c5a64b498f875864696c9b6ded852048bdac197cab2872846fa69a867'],
    [{ model: 'plamo', targetLang: 'zh-TW', text: 'The', plamoGlossary: 'fp', frag: true }, '017aa1dee859863f0218cfdbefa16776684c64c2da0eec3d4ca26bd96b8c564a'],
  ];
  for (const [input, key] of before) {
    assert.equal(paragraphKey(input), key, JSON.stringify(input));
    assert.equal(paragraphKey({ ...input, units: undefined }), key, 'units 沒帶：不進鍵');
  }
  // 帶 units：多一個 inline
  const base = { model: 'haiku', targetLang: 'zh-TW', text: marked };
  const uk = paragraphKey({ ...base, units: 2 });
  assert.equal(uk, makeKey({ task: 'webpage', model: 'haiku', promptVersion: 'webpage-v3', input: { targetLang: 'zh-TW', text: marked, inline: 'webpage-inline-v1' } }));
  assert.equal(paragraphKey({ ...base, units: 2, kind: 'heading', thinking: true }),
    makeKey({ task: 'webpage', model: 'haiku', promptVersion: 'webpage-v3', input: { targetLang: 'zh-TW', text: marked, inline: 'webpage-inline-v1', kind: 'heading', thinking: true } }));
  const all = [uk, paragraphKey(base), paragraphKey({ ...base, marks: 2 }), paragraphKey({ ...base, frag: true }), paragraphKey({ ...base, units: 2, kind: 'heading' }), paragraphKey({ ...base, model: 'plamo', units: 2 })];
  assert.equal(new Set(all).size, all.length);
});

test('送給模型的 item：帶 units 的是 { id, text, inline: true, kind? }（不送單位數）；不帶的 JSON 和以前逐字相同', () => {
  const prompt = buildWebpagePrompt({ targetLang: 'zh-TW', items: [{ id: 'p0', text: SRC2, units: 2 }, { id: 'p1', text: SRC2, units: 2, kind: 'heading' }, { id: 'p2', text: 'The' }] });
  assert.ok(prompt.includes(`{"id":"p0","text":${JSON.stringify(SRC2)},"inline":true}`), prompt);
  assert.ok(prompt.includes(`{"id":"p1","text":${JSON.stringify(SRC2)},"inline":true,"kind":"heading"}`), prompt);
  assert.ok(!prompt.includes('units'));
  assert.equal(
    buildWebpagePrompt({ targetLang: 'zh-TW', items: [{ id: 'p0', text: 'The' }, { id: 'p1', text: 'Home', kind: 'nav' }, { id: 'p2', text: 'of', frag: true }] }),
    ['請把 <input> 中的網頁段落翻譯成「繁體中文（台灣用語）」（targetLang = zh-TW），依照系統指示只輸出 JSON。', '<input>', '{"targetLang":"zh-TW","items":[{"id":"p0","text":"The"},{"id":"p1","text":"Home","kind":"nav"},{"id":"p2","text":"of","frag":true}]}', '</input>'].join('\n'),
  );
});

test('inline 規則 webpage-inline-v1：自己一節、只適用於帶 "inline": true 的段落；一般規則與現行標記規則沒有提到 inline', () => {
  assert.match(INLINE_PROMPT, /^## 行內元素（只適用於帶 "inline": true 的段落；不帶的段落照前面的規則）\n/);
  assert.match(INLINE_PROMPT, /恰好出現一次/);
  assert.match(INLINE_PROMPT, /先後可以跟著譯文的語序調換/);
  assert.match(INLINE_PROMPT, /編號跟著字走/);
  assert.ok(!INLINE_PROMPT.includes('\r'));
  assert.ok(INLINE_PROMPT.endsWith('\n'));
  assert.ok(!BASE_PROMPT.includes('inline'));
  assert.ok(!MARK_PROMPT.includes('inline'));
  assert.ok(!FRAG_PROMPT.includes('inline'));
});

// ---------------------------------------------------------------------------
// 伺服器整合：Claude 路徑（攔截 runClaude，看實際 prompt）
// ---------------------------------------------------------------------------

test('整合：帶 units 的段落——實際 prompt 的 item 帶 "inline":true、系統提示＝一般＋inline（不含標記規則）、不用預熱池；合格的調換順序 → 回應帶 inline:true、寫快取；第二次命中快取仍帶 inline:true', async () => {
  const m = modelStub((n, it) => (it.text === SRC ? OK : OK2));
  const warmPool = { enabled: () => true, take: () => null };
  const { deps, sets, logs } = makeDeps({ runClaude: m.runClaude, warmPool });
  const body = () => ({ items: [{ id: 'a', text: SRC, units: 3 }, { id: 'b', text: 'Plain' }, { id: 'c', text: SRC2, units: 2, kind: 'heading' }, { id: 'd', text: '  ' }] });
  const first = await translateWebpage(body(), deps).promise;
  assert.equal(m.seen.length, 1);
  const opts = m.seen[0];
  assert.equal(opts.systemPrompt, `${BASE_PROMPT}\n${INLINE_PROMPT}`);
  assert.ok(!opts.systemPrompt.includes('行內標記（只適用於帶 ⟦數字⟧ 標記的段落）'), '不含現行標記規則');
  assert.equal(opts.pool, undefined, '帶 units 的呼叫不進預熱池');
  assert.ok(opts.prompt.includes(`{"id":"p0","text":${JSON.stringify(SRC)},"inline":true}`), opts.prompt);
  assert.deepEqual(inputOf(opts.prompt).items, [{ id: 'p0', text: SRC, inline: true }, { id: 'p1', text: 'Plain' }, { id: 'p2', text: SRC2, inline: true, kind: 'heading' }]);
  assert.deepEqual(first.items, [{ id: 'a', text: OK, inline: true }, { id: 'b', text: '譯:Plain' }, { id: 'c', text: OK2, inline: true }, { id: 'd', text: '  ' }]);
  assert.equal(first.cached, false);
  assert.ok(!('noInline' in first));
  // 快取：鍵帶 inline、source 帶 units
  assert.equal(sets.length, 3);
  const byKey = new Map(sets.map((s) => [s.k, s.v]));
  assert.equal(byKey.get(unitsKey(deps, SRC, 3)).data.text, OK);
  assert.deepEqual(byKey.get(unitsKey(deps, SRC, 3)).source, { text: SRC, targetLang: 'zh-TW', units: 3 });
  assert.deepEqual(byKey.get(unitsKey(deps, SRC2, 2, { kind: 'heading' })).source, { text: SRC2, targetLang: 'zh-TW', kind: 'heading', units: 2 });
  assert.deepEqual(byKey.get(paragraphKey({ model: modelOf(deps), targetLang: 'zh-TW', text: 'Plain' })).source, { text: 'Plain', targetLang: 'zh-TW' });
  // 第二次：全部命中、不呼叫模型、仍帶 inline:true
  const second = await translateWebpage(body(), deps).promise;
  assert.equal(m.seen.length, 1);
  assert.equal(second.cached, true);
  assert.deepEqual(second.items, first.items);
  // log：只記數量
  const sums = logs.info.filter((l) => /網頁翻譯 task=webpage/.test(l));
  assert.match(sums[0], / result=ok cached=false kinds=1 frags=0 units=2$/);
  assert.match(sums[1], / hits=3 misses=0 .* cached=true kinds=1 frags=0 units=2$/);
  const all = [...logs.info, ...logs.warn].join('\n');
  assert.ok(!all.includes('Curie') && !all.includes('居禮'), 'log 不帶原文與譯文');
});

test('整合：不合格 → 補翻一次（只送那一段、inline 提示、不用池子）→ 仍不合格 → fallback:true、不寫快取、log 記 inlineFail；同批的純文字不受影響；下次重新翻', async () => {
  const m = modelStub(() => BAD);
  const warmPool = { enabled: () => true, take: () => null };
  const { deps, sets, logs } = makeDeps({ runClaude: m.runClaude, warmPool });
  const body = () => ({ items: [{ id: 'p', text: 'Plain' }, { id: 'a', text: SRC, units: 3 }] });
  const out = await translateWebpage(body(), deps).promise;
  assert.equal(m.seen.length, 2, '第一次＋補翻一次');
  assert.deepEqual(inputOf(m.seen[1].prompt).items, [{ id: 'p0', text: SRC, inline: true }]);
  assert.equal(m.seen[1].systemPrompt, `${BASE_PROMPT}\n${INLINE_PROMPT}`);
  assert.equal(m.seen[1].pool, undefined);
  assert.equal(m.seen[1].onText, undefined, '補翻不給部分結果');
  assert.deepEqual(out.items, [{ id: 'p', text: '譯:Plain' }, { id: 'a', text: SRC, fallback: true }]);
  assert.ok(!('noInline' in out), '這條路徑支援 units：不合格只是這一段 fallback');
  assert.deepEqual(sets.map((s) => s.k), [paragraphKey({ model: modelOf(deps), targetLang: 'zh-TW', text: 'Plain' })], '不合格的段不寫快取');
  const end = logs.info.find((l) => /翻譯結束/.test(l));
  assert.match(end, / result=ok .* inlineFail=1 markRetry=1 markFixed=0/);
  assert.ok(!/markFail=/.test(end), '帶 units 的不算進 markFail');
  // 沒進快取：下次同樣的請求再翻一次（純文字命中快取，只送帶 units 的那段）
  await translateWebpage(body(), deps).promise;
  assert.equal(m.seen.length, 4);
  assert.deepEqual(inputOf(m.seen[2].prompt).items, [{ id: 'p0', text: SRC, inline: true }]);
});

test('整合：各種不合格的輸出都走補翻；補翻合格 → inline:true、寫快取、log 記 markFixed', async () => {
  const bads = [
    BAD,
    `${OK}${M(2, '再一次')}`,
    `${M(1, '')}於 1903 年在${M(3, '斯德哥爾摩')}獲頒${M(2, '諾貝爾獎')}。`,
    `${M(1, '瑪麗・居禮')}${M(3, '斯德哥爾摩')}${M(2, '諾貝爾獎')}`,
    `⟦1⟧瑪麗・居禮於⟦3⟧斯德哥爾摩⟦/3⟧獲頒⟦/1⟧${M(2, '諾貝爾獎')}。`,
    `${OK}⟧`,
    '瑪麗・居禮於 1903 年在斯德哥爾摩獲頒諾貝爾獎。',
  ];
  for (const bad of bads) {
    const m = modelStub((n) => (n === 1 ? bad : OK));
    const { deps, sets, logs } = makeDeps({ runClaude: m.runClaude });
    const out = await translateWebpage({ items: [{ id: 'a', text: SRC, units: 3 }] }, deps).promise;
    assert.equal(m.seen.length, 2, bad);
    assert.deepEqual(out.items, [{ id: 'a', text: OK, inline: true }], bad);
    assert.deepEqual(sets.map((s) => [s.k, s.v.data.text]), [[unitsKey(deps, SRC, 3), OK]]);
    const end = logs.info.find((l) => /翻譯結束/.test(l));
    assert.match(end, / markRetry=1 markFixed=1/);
    assert.ok(!/inlineFail=/.test(end));
  }
});

test('整合：批內重複的段落只送一份，每個 id 都帶 inline:true；同樣的字帶 units 與不帶各算一段', async () => {
  const m = modelStub(() => OK);
  const { deps, sets } = makeDeps({ runClaude: m.runClaude });
  const out = await translateWebpage({ items: [{ id: 1, text: SRC, units: 3 }, { id: 2, text: SRC }, { id: 3, text: SRC, units: 3 }] }, deps).promise;
  assert.equal(m.seen.length, 1);
  assert.deepEqual(inputOf(m.seen[0].prompt).items, [{ id: 'p0', text: SRC, inline: true }, { id: 'p1', text: SRC }]);
  assert.deepEqual(out.items, [{ id: 1, text: OK, inline: true }, { id: 2, text: `譯:${SRC}` }, { id: 3, text: OK, inline: true }]);
  assert.equal(sets.length, 2);
  assert.notEqual(sets[0].k, sets[1].k);
});

test('整合：共用進行中的工作——兩筆相同的帶 units 請求只呼叫一次模型，兩邊都帶 inline:true', async () => {
  let calls = 0;
  let release;
  const gate = new Promise((r) => { release = r; });
  const runClaude = async (opts) => { calls += 1; await gate; return reply(inputOf(opts.prompt).items.map((it) => ({ id: it.id, text: it.inline ? OK : `譯:${it.text}` }))); };
  const { deps } = makeDeps({ runClaude });
  const body = () => ({ items: [{ id: 1, text: SRC, units: 3 }, { id: 2, text: 'cars' }] });
  const a = translateWebpage(body(), deps);
  const b = translateWebpage(body(), deps);
  await new Promise((r) => setTimeout(r, 20));
  release();
  const [ra, rb] = await Promise.all([a.promise, b.promise]);
  assert.equal(calls, 1);
  assert.deepEqual(ra.items, [{ id: 1, text: OK, inline: true }, { id: 2, text: '譯:cars' }]);
  assert.deepEqual(rb.items, ra.items);
});

test('整合：快取裡的譯文過不了 inlineOk → 當作沒有快取、重新翻、寫回合格的；純文字與帶 marks 的同一段字不命中帶 units 的鍵', async () => {
  const m = modelStub(() => OK);
  const { deps, store } = makeDeps({ runClaude: m.runClaude });
  const model = modelOf(deps);
  store.set(unitsKey(deps, SRC, 3), BAD);
  store.set(paragraphKey({ model, targetLang: 'zh-TW', text: SRC }), '純文字的快取');
  store.set(paragraphKey({ model, targetLang: 'zh-TW', text: SRC, marks: 3 }), '帶標記的快取');
  const out = await translateWebpage({ items: [{ id: 'a', text: SRC, units: 3 }] }, deps).promise;
  assert.equal(m.seen.length, 1);
  assert.deepEqual(out.items, [{ id: 'a', text: OK, inline: true }]);
  assert.equal(store.get(unitsKey(deps, SRC, 3)), OK);
  // 反過來：純文字的請求命中自己的鍵，不帶 inline
  const plain = await translateWebpage({ items: [{ id: 'a', text: SRC }] }, deps).promise;
  assert.deepEqual(plain.items, [{ id: 'a', text: '純文字的快取' }]);
  assert.equal(m.seen.length, 1);
});

test('整合：系統提示看的是這次呼叫要翻的段落——沒有 units 的呼叫和改動前逐字相同（一般、帶標記照舊用池子）；units＋frag → 一般＋inline＋片段規則', async () => {
  const marked = `${M(1, 'Read')} ${M(2, 'more')}`;
  const seen = [];
  const runClaude = async (opts) => {
    seen.push(opts);
    return reply(inputOf(opts.prompt).items.map((it) => ({ id: it.id, text: it.inline ? OK : it.text.includes('⟦') ? `${M(1, '閱讀')}${M(2, '更多')}` : it.frag ? '' : `譯:${it.text}` })));
  };
  const warmPool = { enabled: () => true, take: () => null };
  const run = async (items, pre) => {
    const { deps, store } = makeDeps({ runClaude, warmPool });
    if (pre) pre(deps, store);
    await translateWebpage({ items }, deps).promise;
    return seen[seen.length - 1];
  };
  let o = await run([{ id: 'a', text: 'Plain' }, { id: 'b', text: 'Home', kind: 'nav' }]);
  assert.equal(o.systemPrompt, BASE_PROMPT);
  assert.equal(o.pool, warmPool);
  assert.ok(o.prompt.includes('{"targetLang":"zh-TW","items":[{"id":"p0","text":"Plain"},{"id":"p1","text":"Home","kind":"nav"}]}'));
  o = await run([{ id: 'a', text: 'Plain' }, { id: 'b', text: marked, marks: 2, keep: [1] }]);
  assert.equal(o.systemPrompt, `${BASE_PROMPT}\n${MARK_PROMPT}`);
  assert.equal(o.pool, warmPool);
  assert.ok(o.prompt.includes(`{"id":"p1","text":${JSON.stringify(marked)},"keep":[1]}`));
  o = await run([{ id: 'a', text: 'The', frag: true }, { id: 'b', text: SRC, units: 3 }]);
  assert.equal(o.systemPrompt, `${BASE_PROMPT}\n${INLINE_PROMPT}\n${FRAG_PROMPT}`);
  assert.equal(o.pool, undefined);
  // 帶 units 的那段已在快取：剩下的純文字呼叫和改動前逐字相同、照舊用池子
  o = await run([{ id: 'a', text: SRC, units: 3 }, { id: 'b', text: 'Plain' }], (deps, store) => store.set(unitsKey(deps, SRC, 3), OK));
  assert.equal(o.systemPrompt, BASE_PROMPT);
  assert.equal(o.pool, warmPool);
  assert.deepEqual(inputOf(o.prompt).items, [{ id: 'p0', text: 'Plain' }]);
  assert.equal(seen.length, 4);
});

test('整合：同一批同時有 marks 與 units → 400（同步丟出、不呼叫模型、不讀快取）', () => {
  const m = modelStub();
  const { deps, gets } = makeDeps({ runClaude: m.runClaude });
  assert.throws(
    () => translateWebpage({ items: [{ id: 'a', text: SRC, units: 3 }, { id: 'b', text: `${M(1, 'Read')} ${M(2, 'more')}`, marks: 2 }] }, deps),
    (e) => e.status === 400 && e.code === 'INVALID_REQUEST',
  );
  assert.equal(m.seen.length, 0);
  assert.equal(gets.length, 0);
});

test('部分結果：帶 units 的段落一律不先給（模型寫完了、快取命中了都不給），只走最終結果；同批的純文字照給', async () => {
  const calls = [];
  const runClaude = (opts) => new Promise((resolve) => {
    const out = inputOf(opts.prompt).items.map((it) => ({ id: it.id, text: it.inline ? OK2 : `譯:${it.text}` }));
    calls.push({
      text: (n) => opts.onText(`{"items":[${out.slice(0, n).map((x) => JSON.stringify(x)).join(',')}`),
      resolve: () => resolve(reply(out)),
    });
  });
  const { deps, store } = makeDeps({ runClaude });
  store.set(unitsKey(deps, SRC, 3), OK);
  store.set(paragraphKey({ model: modelOf(deps), targetLang: 'zh-TW', text: 'Cached' }), '快取:Cached');
  const job = translateWebpage({ items: [{ id: 'hit', text: SRC, units: 3 }, { id: 'plainHit', text: 'Cached' }, { id: 'u', text: SRC2, units: 2 }, { id: 'p', text: 'Plain' }] }, deps);
  for (let i = 0; i < 200 && calls.length === 0; i++) await new Promise((r) => setTimeout(r, 5));
  assert.equal(calls.length, 1);
  assert.deepEqual(job.progress().items, [{ id: 'plainHit', text: '快取:Cached' }], '快取命中的 units 段不先給');
  calls[0].text(2);
  assert.deepEqual(job.progress().items, [{ id: 'plainHit', text: '快取:Cached' }, { id: 'p', text: '譯:Plain' }], '模型寫完的 units 段不先給');
  calls[0].resolve();
  const out = await job.promise;
  assert.deepEqual(out.items, [{ id: 'hit', text: OK, inline: true }, { id: 'plainHit', text: '快取:Cached' }, { id: 'u', text: OK2, inline: true }, { id: 'p', text: '譯:Plain' }]);
});

// ---------------------------------------------------------------------------
// 其他引擎：PLaMo、Google（都改送 <a i=k> 標籤後收 units）；設定關著時不收
// ---------------------------------------------------------------------------

// PLaMo 替身：out(送來的字, opts, 第幾次) 回譯文（可以丟錯）；sent 記送來的字、calls 記 { text, opts }
function plamoStub(out = (text) => `譯:${text}`) {
  const sent = [];
  const calls = [];
  let begins = 0;
  const plamo = {
    begin: () => {
      begins += 1;
      return { translate: async (text, opts) => { sent.push(text); calls.push({ text, opts }); return { dst: out(text, opts, calls.length), retried: false }; }, end() {}, cancel() { return true; }, promote() {} };
    },
  };
  return { plamo, sent, calls, begins: () => begins };
}
const PLAMO_SETTINGS = { models: { webpage: 'plamo' } };
const PLAMO_OFF = { ...PLAMO_SETTINGS, webpage: { inlineReorder: false } };
const GOOGLE_SETTINGS = { models: { webpage: 'google' } };
const toTag = (t) => t.replace(/⟦(\d+)⟧/g, '<a i=$1>').replace(/⟦\/\d+⟧/g, '</a>');
const plamoKey = (settings, text, units, extra = {}) => paragraphKey({ model: 'plamo', targetLang: 'zh-TW', text, units, plamoGlossary: glossaryFingerprint(settings), ...extra });
const noClaude = async () => { throw new Error('不該呼叫 Claude'); };
const allLogs = (logs) => [...logs.info, ...logs.warn].join('\n');

test('PLaMo（改送 <a i=k> 後收 units）：units 段換成標籤送且帶 html:true、純文字原樣送不帶；調換先後合格 → inline:true、寫快取（存 ⟦k⟧）、不帶 noInline；再送一次全命中快取；log 有 inline= 且不印內容', async () => {
  const p = plamoStub((text, opts) => (!opts.html ? `譯:${text}` : toTag(text === toTag(SRC) ? OK : OK2)));
  const { deps, sets, logs, settings } = makeDeps({ plamo: p.plamo, runClaude: noClaude }, PLAMO_SETTINGS);
  const body = { items: [{ id: 'a', text: SRC, units: 3 }, { id: 'b', text: 'Plain' }, { id: 'e', text: '  ' }, { id: 'c', text: SRC2, units: 2, kind: 'heading' }, { id: 'd', text: SRC, units: 3 }] };
  const out = await translateWebpage(body, deps).promise;
  assert.deepEqual(out.items, [{ id: 'a', text: OK, inline: true }, { id: 'b', text: '譯:Plain' }, { id: 'e', text: '  ' }, { id: 'c', text: OK2, inline: true }, { id: 'd', text: OK, inline: true }]);
  assert.ok(!('noInline' in out));
  assert.equal(out.cached, false);
  assert.deepEqual(p.calls, [
    { text: toTag(SRC), opts: { targetLang: 'zh-TW', html: true, pieceOk: wp.inlinePieceOk } },
    { text: 'Plain', opts: { targetLang: 'zh-TW' } },
    { text: toTag(SRC2), opts: { targetLang: 'zh-TW', html: true, pieceOk: wp.inlinePieceOk } },
  ], '批內同一段只送一次；純文字的呼叫和以前逐字相同');
  const a = sets.find((s) => s.k === plamoKey(settings, SRC, 3));
  const c = sets.find((s) => s.k === plamoKey(settings, SRC2, 2, { kind: 'heading' }));
  assert.deepEqual([a.v.data.text, a.v.model, a.v.source], [OK, 'plamo', { text: SRC, targetLang: 'zh-TW', units: 3, glossary: true }]);
  assert.deepEqual([c.v.data.text, c.v.source], [OK2, { text: SRC2, targetLang: 'zh-TW', kind: 'heading', units: 2, glossary: true }]);
  assert.equal(sets.length, 3);
  assert.ok(logs.info.some((l) => /網頁翻譯 task=webpage model=plamo items=5 hits=0 misses=3 fallback=0 durationMs=\d+ result=ok cached=false inline=2$/.test(l)), logs.info.join('\n'));
  assert.ok(!logs.info.some((l) => /不收行內重排/.test(l)));
  // 再送一次：全部來自快取、不呼叫 PLaMo、仍帶 inline:true；log 沒有 inline=（這次沒有送出）
  const again = await translateWebpage(body, deps).promise;
  assert.deepEqual(again.items, out.items);
  assert.equal(again.cached, true);
  assert.equal(p.calls.length, 3);
  assert.ok(logs.info.some((l) => /hits=3 misses=0 fallback=0 durationMs=\d+ result=ok cached=true$/.test(l)));
  assert.ok(!/Curie|居禮|Tokyo|<a i=|⟦/.test(allLogs(logs)), 'log 不印原文、譯文、標籤');
});

test('PLaMo 收 units：輸出不合格（巢狀、沒閉合、看不懂的標籤、沒跳脫的 <、缺對、重複、補零、單位變空、標記外全空、留著 ⟦⟧、某一片編號不符）→ 那段 fallback（原文、不帶 inline）、不寫快取、log 記 inlineFail；同批其他段照常', async () => {
  const tagsErr = () => { throw Object.assign(new Error('PLAMO_TAGS'), { code: 'PLAMO_TAGS' }); };
  const cases = [
    ['巢狀', SRC2, 2, '<a i=1>東京與<a i=2>京都</a></a>'],
    ['沒閉合', SRC2, 2, '<a i=2>京都</a>與<a i=1>東京'],
    ['看不懂的標籤', SRC2, 2, '<b><a i=2>京都</a></b>與<a i=1>東京</a>'],
    ['沒跳脫的 <', SRC2, 2, '<a i=2>京都</a> < <a i=1>東京</a>'],
    ['缺一對', SRC2, 2, '<a i=2>京都</a>與東京'],
    ['重複', SRC2, 2, '<a i=2>京都</a>與<a i=2>東京</a>'],
    ['補零', SRC2, 2, '<a i=02>京都</a>與<a i=01>東京</a>'],
    ['原本有字的單位變空', SRC2, 2, '<a i=2></a>與<a i=1>東京</a>'],
    ['標記外的句子全丟', SRC, 3, '<a i=1>瑪麗・居禮</a><a i=2>諾貝爾獎</a><a i=3>斯德哥爾摩</a>'],
    ['留著 ⟦⟧', SRC2, 2, OK2],
    ['某一片的編號和原文不同（PLAMO_TAGS）', SRC2, 2, tagsErr],
  ];
  for (const [name, src, units, bad] of cases) {
    const p = plamoStub((text, opts) => (!opts.html ? `譯:${text}` : typeof bad === 'function' ? bad() : bad));
    const { deps, sets, logs, settings } = makeDeps({ plamo: p.plamo, runClaude: noClaude }, PLAMO_SETTINGS);
    const out = await translateWebpage({ items: [{ id: 'u', text: src, units }, { id: 'p', text: 'Plain' }] }, deps).promise;
    assert.deepEqual(out.items, [{ id: 'u', text: src, fallback: true }, { id: 'p', text: '譯:Plain' }], name);
    assert.ok(!('noInline' in out), `${name}：這條路徑支援 units，不合格只是這一段 fallback`);
    assert.deepEqual(sets.map((s) => s.k), [paragraphKey({ model: 'plamo', targetLang: 'zh-TW', text: 'Plain', plamoGlossary: glossaryFingerprint(settings) })], `${name}：不合格的不寫快取`);
    assert.ok(logs.info.some((l) => /items=2 hits=0 misses=2 fallback=1 durationMs=\d+ result=ok cached=false inline=1 inlineFail=1$/.test(l)), `${name}\n${logs.info.join('\n')}`);
    assert.equal(logs.warn.length, 1, name);
    assert.ok(!/Tokyo|Curie|京都|居禮|<a i=|<b>|⟦/.test(allLogs(logs)), `${name}：log 不印內容`);
  }
});

test('PLaMo 收 units：那一段翻不出來（空白、截斷等一般錯誤）→ fallback、不寫快取，但不算 inlineFail；致命錯誤照舊整批失敗', async () => {
  for (const bad of [() => '   ', () => { throw Object.assign(new Error('x'), { code: 'PLAMO_TRUNCATED' }); }]) {
    const p = plamoStub((text, opts) => (opts.html ? bad() : `譯:${text}`));
    const { deps, sets, logs } = makeDeps({ plamo: p.plamo }, PLAMO_SETTINGS);
    const out = await translateWebpage({ items: [{ id: 'u', text: SRC2, units: 2 }, { id: 'p', text: 'Plain' }] }, deps).promise;
    assert.deepEqual(out.items, [{ id: 'u', text: SRC2, fallback: true }, { id: 'p', text: '譯:Plain' }]);
    assert.equal(sets.length, 1);
    assert.ok(logs.info.some((l) => /fallback=1 durationMs=\d+ result=ok cached=false inline=1$/.test(l)), logs.info.join('\n'));
  }
  const p = plamoStub(() => { throw Object.assign(new Error('x'), { code: 'PLAMO_CRASHED' }); });
  const { deps } = makeDeps({ plamo: p.plamo }, PLAMO_SETTINGS);
  await assert.rejects(translateWebpage({ items: [{ id: 'u', text: SRC2, units: 2 }] }, deps).promise, (e) => e.code === 'PLAMO_CRASHED');
  // 重試過仍不合格而退回的段：這一批的 retried 照樣是 true（回應與紀錄）
  for (const retried of [true, false]) {
    const q = plamoStub(() => { throw Object.assign(new Error('x'), { code: 'PLAMO_TAGS', retried }); });
    const d = makeDeps({ plamo: q.plamo }, PLAMO_SETTINGS);
    const out = await translateWebpage({ items: [{ id: 'u', text: SRC2, units: 2 }] }, d.deps).promise;
    assert.equal(out.retried, retried);
    assert.equal(d.deps.history.list()[0].retried, retried);
  }
});

test('inlinePieceOk（切片送時逐片檢查）：那一片原文標記外有實質內容、譯文標記外全空 → 不合格；標記外只有短虛詞或本來就沒字 → 不驗；解不開的不在這裡判', () => {
  const { inlinePieceOk } = wp;
  const src = 'Important warning: do not restart. <a i=1>Manual</a>';
  assert.equal(inlinePieceOk(src, '<a i=1>手冊</a>'), false, '整句警告被丟掉');
  assert.equal(inlinePieceOk(src, ' <a i=1>手冊</a> <br>'), false, '只剩空白與換行也算空');
  assert.equal(inlinePieceOk(src, '. <a i=1>手冊</a>。'), false, '只剩標點也算空（要有字母或數字）');
  assert.equal(inlinePieceOk(src, '<a i=1>手冊</a> 2'), true, '有數字就算有內容');
  assert.equal(inlinePieceOk('Must be greater than or equal to <a i=1>10</a>.', '≥ <a i=1>10</a>'), true, '數學符號也算有內容');
  assert.equal(inlinePieceOk(src, '重要警告：不要重新啟動。<a i=1>手冊</a>'), true);
  assert.equal(inlinePieceOk('<a i=1>R&amp;D</a> is <a i=2>here</a>', '<a i=2>這裡</a><a i=1>研發</a>'), true, '標記外只有短虛詞：可以不翻出來');
  assert.equal(inlinePieceOk('<a i=1>甲</a><a i=2>乙</a>', '<a i=2>B</a><a i=1>A</a>'), true, '原文標記外沒有字');
  assert.equal(inlinePieceOk(src, '<b>壞掉'), true, '標籤不合格由別處擋');
});

test('PLaMo 收 units：原文的 & < > 與字面上的 <a i=1>、換行都跳脫後送，回來解成原樣；目標是英文時標籤旁被吃掉的空白補回、中文不補', async () => {
  const src = `${M(1, 'R&D')} if a < b > c: literal <a i=1> &amp;\nnext ${M(2, 'Q&A')}`;
  const sentHtml = '<a i=1>R&amp;D</a> if a &lt; b &gt; c: literal &lt;a i=1&gt; &amp;amp;<br>next <a i=2>Q&amp;A</a>';
  const echo = plamoStub((text) => text);
  const a = makeDeps({ plamo: echo.plamo }, PLAMO_SETTINGS);
  const out = await translateWebpage({ items: [{ id: 'u', text: src, units: 2 }] }, a.deps).promise;
  assert.deepEqual(echo.sent, [sentHtml]);
  assert.deepEqual(out.items, [{ id: 'u', text: src, inline: true }], '來回不變（實體只解一次）');
  assert.equal(a.sets[0].v.data.text, src, '快取存的是 ⟦k⟧ 寫法、已解碼');
  // 目標 en：<a> 兩側黏著拉丁字母 → 補空白；zh-TW 不補
  const ja = `${M(1, '東京')}と${M(2, '京都')}`;
  const glued = plamoStub(() => '<a i=1>Tokyo</a>and<a i=2>Kyoto</a>');
  const en = await translateWebpage({ targetLang: 'en', items: [{ id: 'u', text: ja, units: 2 }] }, makeDeps({ plamo: glued.plamo }, PLAMO_SETTINGS).deps).promise;
  assert.deepEqual(en.items, [{ id: 'u', text: `${M(1, 'Tokyo')} and ${M(2, 'Kyoto')}`, inline: true }]);
  assert.deepEqual(glued.calls[0].opts, { targetLang: 'en', html: true, pieceOk: wp.inlinePieceOk });
  const zh = await translateWebpage({ items: [{ id: 'u', text: ja, units: 2 }] }, makeDeps({ plamo: glued.plamo }, PLAMO_SETTINGS).deps).promise;
  assert.deepEqual(zh.items, [{ id: 'u', text: `${M(1, 'Tokyo')}and${M(2, 'Kyoto')}`, inline: true }]);
});

test('PLaMo 收 units：快取裡的壞資料（標記對不上、存成 <a> 的）當沒有快取 → 重翻並覆蓋；帶 marks 的段落照舊原樣送（不換成標籤、不帶 html）', async () => {
  const p = plamoStub((text, opts) => (opts.html ? toTag(OK2) : text));
  const { deps, store, settings, logs } = makeDeps({ plamo: p.plamo }, PLAMO_SETTINGS);
  const key = plamoKey(settings, SRC2, 2);
  store.set(key, toTag(OK2));
  const out = await translateWebpage({ items: [{ id: 'u', text: SRC2, units: 2 }] }, deps).promise;
  assert.deepEqual(out.items, [{ id: 'u', text: OK2, inline: true }]);
  assert.equal(p.calls.length, 1);
  assert.equal(store.get(key), OK2);
  const marked = `${M(1, 'Hello ')}${M(2, 'world')}`;
  const m = await translateWebpage({ items: [{ id: 'm', text: marked, marks: 2 }] }, deps).promise;
  assert.deepEqual(m.items, [{ id: 'm', text: marked }]);
  assert.deepEqual(p.calls[1], { text: marked, opts: { targetLang: 'zh-TW' } });
  assert.ok(!/inline=/.test(logs.info.at(-1)), '沒有 units 的批次，摘要 log 和以前逐字相同');
});

test('PLaMo＋設定 webpage.inlineReorder 關著：帶 units 的段落不呼叫翻譯、不讀也不寫快取 → fallback:true、回應最上層 noInline:true；同批其他段落照常翻', async () => {
  const p = plamoStub();
  const { deps, sets, gets, logs } = makeDeps({ plamo: p.plamo, runClaude: noClaude }, PLAMO_OFF);
  const out = await translateWebpage({ items: [{ id: 'a', text: SRC, units: 3 }, { id: 'b', text: 'Plain' }, { id: 'c', text: SRC2, units: 2, kind: 'heading' }] }, deps).promise;
  assert.deepEqual(out.items, [{ id: 'a', text: SRC, fallback: true }, { id: 'b', text: '譯:Plain' }, { id: 'c', text: SRC2, fallback: true }]);
  assert.equal(out.noInline, true);
  assert.deepEqual(p.sent, ['Plain'], '帶 units 的段落沒有送翻譯');
  assert.deepEqual(gets, [sets[0].k], '只查了純文字那一段的快取');
  assert.equal(sets.length, 1);
  assert.ok(logs.info.some((l) => /網頁翻譯不收行內重排 task=webpage model=plamo items=3 units=2$/.test(l)));
  assert.ok(![...logs.info, ...logs.warn].join('\n').includes('Curie'));
});

test('PLaMo＋設定關著：整批都帶 units → 完全不啟動翻譯（沒有 begin、沒有快取讀寫、不進紀錄），全部 fallback＋noInline；沒有 units 的請求不帶 noInline', async () => {
  const p = plamoStub();
  const { deps, sets, gets } = makeDeps({ plamo: p.plamo }, PLAMO_OFF);
  const job = translateWebpage({ items: [{ id: 'a', text: SRC, units: 3 }, { id: 'c', text: SRC2, units: 2 }] }, deps);
  const out = await job.promise;
  assert.deepEqual(out, { items: [{ id: 'a', text: SRC, fallback: true }, { id: 'c', text: SRC2, fallback: true }], cached: false, retried: false, durationMs: 0, noInline: true });
  assert.equal(p.begins(), 0);
  assert.equal(gets.length + sets.length, 0);
  assert.equal(deps.history.list().length, 0);
  assert.equal(job.cancel(), false);
  assert.equal(job.promote(), false);
  const plain = await translateWebpage({ items: [{ id: 'b', text: 'Plain' }] }, deps).promise;
  assert.ok(!('noInline' in plain));
  assert.deepEqual(plain.items, [{ id: 'b', text: '譯:Plain' }]);
});

test('Google（改送 html 後收 units）：帶 units 的段落用 html 送 Google、合格 → inline:true、寫快取、不帶 noInline；純文字段另送文字模式', async () => {
  const calls = [];
  const toTag = (t) => t.replace(/⟦(\d+)⟧/g, '<a i=$1>').replace(/⟦\/\d+⟧/g, '</a>');
  const google = { translateBatch: async (texts, opts) => { calls.push({ texts, format: opts.format }); return texts.map((t) => (opts.format === 'html' ? toTag(OK) : `譯:${t}`)); } };
  const { deps, sets, logs } = makeDeps({ google, runClaude: async () => { throw new Error('不該呼叫 Claude'); } }, GOOGLE_SETTINGS);
  const out = await translateWebpage({ items: [{ id: 'b', text: 'Plain' }, { id: 'a', text: SRC, units: 3 }] }, deps).promise;
  assert.deepEqual(out.items, [{ id: 'b', text: '譯:Plain' }, { id: 'a', text: OK, inline: true }]);
  assert.ok(!('noInline' in out));
  assert.deepEqual(calls.map((c) => c.format).sort(), ['html', 'text']);
  assert.deepEqual(calls.find((c) => c.format === 'html').texts, [toTag(SRC)]);
  assert.ok(sets.some((s) => s.k === unitsKey(deps, SRC, 3)), '合格的 units 段寫快取（鍵含 units）');
  assert.ok(!logs.info.some((l) => /不收行內重排/.test(l)));
});

test('Google：只有一個單位的段落（units: 1）——Google 把連結搬到句首也合格 → inline:true、寫快取', async () => {
  const src = `In Morocco, teapots are essential to make ${M(1, 'Moroccan mint tea')}.`;
  const dst = `在摩洛哥，製作${M(1, '摩洛哥薄荷茶')}不可或缺的是茶壺。`;
  const toTag = (t) => t.replace(/⟦(\d+)⟧/g, '<a i=$1>').replace(/⟦\/\d+⟧/g, '</a>');
  const calls = [];
  const google = { translateBatch: async (texts, opts) => { calls.push({ texts, format: opts.format }); return texts.map(() => toTag(dst)); } };
  const { deps, sets } = makeDeps({ google, runClaude: async () => { throw new Error('不該呼叫 Claude'); } }, GOOGLE_SETTINGS);
  const out = await translateWebpage({ items: [{ id: 'a', text: src, units: 1 }] }, deps).promise;
  assert.deepEqual(out.items, [{ id: 'a', text: dst, inline: true }]);
  assert.deepEqual(calls, [{ texts: [toTag(src)], format: 'html' }]);
  assert.ok(sets.some((s) => s.k === unitsKey(deps, src, 1)));
  assert.notEqual(unitsKey(deps, src, 1), paragraphKey({ model: modelOf(deps), targetLang: 'zh-TW', text: src }), '和不帶 units 的鍵不同（多一個 inline 規則版本）');
  assert.equal(inlineOk(src, dst, 1), true);
  assert.equal(inlineOk(src, '在摩洛哥，茶壺不可或缺。', 1), false, '標記不見了');
});

test('Google＋設定 webpage.inlineReorder 關著：帶 units 的段落仍不送（fallback＋noInline）', async () => {
  const calls = [];
  const google = { translateBatch: async (texts) => { calls.push(texts); return texts.map((t) => `譯:${t}`); } };
  const { deps } = makeDeps({ google }, { ...GOOGLE_SETTINGS, webpage: { inlineReorder: false } });
  const out = await translateWebpage({ items: [{ id: 'b', text: 'Plain' }, { id: 'a', text: SRC, units: 3 }] }, deps).promise;
  assert.deepEqual(out.items, [{ id: 'b', text: '譯:Plain' }, { id: 'a', text: SRC, fallback: true }]);
  assert.equal(out.noInline, true);
  assert.deepEqual(calls, [['Plain']]);
});

test('設定 webpage.inlineReorder 關著（Claude 路徑）：帶 units 的段落不送模型、不讀寫快取 → fallback＋noInline；舊設定沒有這個鍵 → 照預設收', async () => {
  const m = modelStub(() => OK);
  const off = makeDeps({ runClaude: m.runClaude }, { webpage: { inlineReorder: false } });
  off.store.set(unitsKey(off.deps, SRC, 3), OK);   // 即使快取裡有，也不給
  const out = await translateWebpage({ items: [{ id: 'a', text: SRC, units: 3 }, { id: 'b', text: 'Plain' }] }, off.deps).promise;
  assert.deepEqual(out.items, [{ id: 'a', text: SRC, fallback: true }, { id: 'b', text: '譯:Plain' }]);
  assert.equal(out.noInline, true);
  assert.equal(m.seen.length, 1);
  assert.deepEqual(inputOf(m.seen[0].prompt).items, [{ id: 'p0', text: 'Plain' }]);
  assert.equal(m.seen[0].systemPrompt, BASE_PROMPT);
  assert.ok(off.gets.length > 0 && !off.gets.includes(unitsKey(off.deps, SRC, 3)), '沒有查帶 units 那一段的快取');
  assert.equal(off.sets.length, 1);
  // 舊設定（沒有 inlineReorder 這個鍵）
  const base = defaultConfig();
  const { inlineReorder, ...oldWebpage } = base.webpage; // eslint-disable-line no-unused-vars
  const settings = Object.freeze({ ...base, token: 't'.repeat(64), webpage: oldWebpage });
  const old = makeDeps({ runClaude: m.runClaude, store: { get: () => settings } });
  const ok = await translateWebpage({ items: [{ id: 'a', text: SRC, units: 3 }] }, old.deps).promise;
  assert.deepEqual(ok.items, [{ id: 'a', text: OK, inline: true }]);
  assert.ok(!('noInline' in ok));
});

// ---------------------------------------------------------------------------
// 快取編輯、設定
// ---------------------------------------------------------------------------

test('快取編輯：source 帶 units、可以改；改過的譯文用 inlineOk 驗（先後可以調換），訊息不回填送出的文字', () => {
  assert.deepEqual(sourceOf({ text: SRC, units: 3 }, 'zh-TW'), { text: SRC, targetLang: 'zh-TW', units: 3 });
  assert.deepEqual(sourceOf({ text: SRC, units: 3, kind: 'heading' }, 'ja', { thinking: true }), { text: SRC, targetLang: 'ja', kind: 'heading', units: 3, thinking: true });
  assert.deepEqual(sourceOf({ text: 'Hi', units: undefined }, 'zh-TW'), { text: 'Hi', targetLang: 'zh-TW' }, '不帶 units 的 source 不變');
  const src = { text: SRC, targetLang: 'zh-TW', units: 3 };
  assert.equal(sourceEditable(src), true);
  assert.equal(sourceEditable({ ...src, kind: 'heading', thinking: true }), true);
  assert.equal(validateEditedText(src, OK), null, '調換先後合格');
  assert.equal(validateEditedText(src, `${M(1, '居禮夫人')}在${M(2, '諾貝爾獎')}與${M(3, '斯德哥爾摩')}`), null);
  assert.match(validateEditedText(src, BAD), /⟦3⟧…⟦\/3⟧ 不見了或重複了/);
  assert.match(validateEditedText(src, `${OK}${M(1, '又一個')}`), /⟦1⟧…⟦\/1⟧ 不見了或重複了/);
  assert.match(validateEditedText(src, `${M(1, '')}在${M(2, '諾貝爾獎')}與${M(3, '斯德哥爾摩')}`), /原本有字的標記裡不能是空的/);
  assert.match(validateEditedText(src, `${M(1, '居禮')}${M(2, '諾貝爾獎')}${M(3, '斯德哥爾摩')}`), /標記外的字也不能全部刪掉/);
  assert.match(validateEditedText(src, `⟦1⟧居禮在⟦2⟧諾貝爾獎⟦/2⟧⟦/1⟧與${M(3, '斯德哥爾摩')}`), /不能套在別的標記裡/);
  assert.match(validateEditedText(src, `${OK}⟦9⟧`), /標記外不能有多的/);
  assert.match(validateEditedText(src, '  '), /空白/);
  assert.match(validateEditedText(src, `${OK}${'字'.repeat(MAX_ITEM_CHARS)}`), new RegExp(`最多 ${MAX_ITEM_CHARS} 字`), '和讀快取同一個上限');
  assert.match(validateEditedText({ ...src, units: '3' }, OK), /格式/);
  assert.match(validateEditedText({ ...src, marks: 3 }, OK), /格式/, 'units 和 marks 併存的 source 不能改');
  assert.match(validateEditedText({ ...src, frag: true }, OK), /格式/);
  const secret = `${M(1, '機密的譯文')}`;
  assert.ok(!validateEditedText(src, secret).includes('機密'));
  // 改過、存回去的譯文，讀快取時照樣算命中（同一個檢查）
  assert.equal(inlineOk(src.text, OK, src.units), true);
});

test('設定 webpage.inlineReorder：預設 true、只收布林、PUT 的白名單認得、回應帶得出去；舊設定檔沒有這個鍵 → 補預設', () => {
  const d = defaultConfig();
  assert.equal(d.webpage.inlineReorder, true);
  const valid = (patch) => validateSettings(deepMerge({ ...defaultConfig(), token: 't'.repeat(64) }, patch)).errors.map((e) => e.path);
  assert.deepEqual(valid({ webpage: { inlineReorder: false } }), []);
  assert.deepEqual(valid({ webpage: { inlineReorder: true } }), []);
  for (const v of ['true', 1, 0, null, {}]) assert.deepEqual(valid({ webpage: { inlineReorder: v } }), ['webpage.inlineReorder'], JSON.stringify(v));
  assert.deepEqual(sanitizePatch({ webpage: { inlineReorder: false } }), { errors: [], patch: { webpage: { inlineReorder: false } } });
  assert.equal(toResponseSettings({ ...d, token: 't'.repeat(64) }).webpage.inlineReorder, true);
  assert.equal(toResponseSettings(deepMerge({ ...d, token: 't'.repeat(64) }, { webpage: { inlineReorder: false } })).webpage.inlineReorder, false);
  // 舊設定檔：webpage 區塊沒有 inlineReorder → 合併預設後是 true
  assert.equal(deepMerge(defaultConfig(), { webpage: { scope: 'all', thinking: true } }).webpage.inlineReorder, true);
});

// ---------------------------------------------------------------------------
// 原樣單位 asIs（plans/imt-lite-web-inline-keep.md）：腳本告訴伺服器哪些單位照原文顯示（程式碼、按鍵、引用編號）。
// 只有 Google 路徑用它（送 <a i=k translate="no">、用它驗、讀快取時用它再驗）；Claude、PLaMo 收下不用；快取鍵不含它
// ---------------------------------------------------------------------------
const PY = `Python’s ${M(1, 'for')} statement iterates over ${M(2, 'sequences')}.`;
const PY_OK = `Python 的${M(1, 'for')}語句會迭代${M(2, '序列')}。`;
const PY_REWRITTEN = `Python 的${M(1, '對於')}語句會迭代${M(2, '序列')}。`;   // Google 把程式碼 for 翻掉了
const tagNo = (t, asIs) => t.replace(/⟦(\d+)⟧/g, (m, k) => (asIs.includes(Number(k)) ? `<a i=${k} translate="no">` : `<a i=${k}>`)).replace(/⟦\/\d+⟧/g, '</a>');

test('請求驗證 asIs：只能和 units 一起帶；1..units、由小到大不重複的整數陣列；空陣列等同沒帶（正規化不留鍵）；錯誤訊息不帶原文', () => {
  const ok = validateWebpageRequest({ items: [{ id: 'a', text: SRC, units: 3, asIs: [1, 3] }, { id: 'b', text: SRC2, units: 2, asIs: [] }, { id: 'c', text: SRC2, units: 2, kind: 'heading', asIs: [2] }] });
  assert.deepEqual(ok.items, [{ id: 'a', text: SRC, units: 3, asIs: [1, 3] }, { id: 'b', text: SRC2, units: 2 }, { id: 'c', text: SRC2, units: 2, kind: 'heading', asIs: [2] }]);
  const many = Array.from({ length: MAX_MARKS }, (_, i) => M(i + 1, `w${i}`)).join(' ');
  const all = Array.from({ length: MAX_MARKS }, (_, i) => i + 1);
  assert.deepEqual(validateWebpageRequest({ items: [{ id: 'a', text: many, units: MAX_MARKS, asIs: all }] }).items[0].asIs, all);
  const input = [2];
  const norm = validateWebpageRequest({ items: [{ id: 'a', text: SRC2, units: 2, asIs: input }] }).items[0];
  assert.notEqual(norm.asIs, input, '存一份複本');
  const text = `QZSECRET ${SRC}`;
  for (const asIs of [[0], [4], [1, 1], [2, 1], [1.5], ['1'], [null], 1, '1', {}, null, true, [1, 2, 3, 4]]) {
    assert.throws(() => validateWebpageRequest({ items: [{ id: 'a', text, units: 3, asIs }] }), (e) => is400(e) && /items\[0\]\.asIs/.test(e.message), JSON.stringify(asIs));
  }
  const marked = `${M(1, 'QZSECRET')} ${M(2, 'more')}`;
  for (const it of [{ text: 'QZSECRET', asIs: [1] }, { text: 'QZSECRET', frag: true, asIs: [1] }, { text: marked, marks: 2, asIs: [1] }, { text: marked, marks: 2, keep: [1], asIs: [] }]) {
    assert.throws(() => validateWebpageRequest({ items: [{ id: 'a', ...it }] }), (e) => is400(e) && /items\[0\]\.asIs 只能和 units 一起帶/.test(e.message), JSON.stringify(it));
  }
});

test('快取鍵不含 asIs：帶 units 的鍵和改動前逐字相同（固定雜湊），帶不帶 asIs 同一把', () => {
  // 這幾把是改動前用同樣輸入算出來的
  assert.equal(paragraphKey({ model: 'google', targetLang: 'zh-TW', text: PY, units: 2 }), '19bf4ba7a49ecb845b0a25f3d4c6424c5816fbe4d237e5dec0ce95485fa88453');
  assert.equal(paragraphKey({ model: 'haiku', targetLang: 'zh-TW', text: PY, units: 2 }), '8f4a491ec163e73acdff0f47ec093d8daa0e368c7d8025d31b06e93b1dd36c12');
  assert.equal(paragraphKey({ model: 'plamo', targetLang: 'zh-TW', text: PY, units: 2, plamoGlossary: 'fp' }), '138f75be5ed5eeb8a2e74bc1d97540a4c4033d4a36dcd966b88d98260d24b5d5');
  assert.equal(paragraphKey({ model: 'google', targetLang: 'zh-TW', text: PY, units: 2, asIs: [1] }), '19bf4ba7a49ecb845b0a25f3d4c6424c5816fbe4d237e5dec0ce95485fa88453');
});

test('inlineOk(src, out, n, asIs)：asIs 的單位找不到原文又寫了帶字母的字 → 不合格；找得到原文（不管空白）→ 多的字算標記外；短括號標記、只有標點的改寫照收；不帶 asIs 判定不變', () => {
  assert.equal(inlineOk(PY, PY_OK, 2, [1]), true);
  assert.equal(inlineOk(PY, PY_REWRITTEN, 2), true, '不帶 asIs（舊腳本）：照舊收');
  assert.equal(inlineOk(PY, PY_REWRITTEN, 2, [1]), false, 'for → 對於');
  assert.equal(inlineOk(PY, `Python 的${M(1, 'For')}語句會迭代${M(2, '序列')}。`, 2, [1]), false, '改大小寫也算改寫');
  assert.equal(inlineOk(PY, `Python 的${M(1, '對於')}語句會迭代${M(2, 'sequences')}。`, 2, [2]), true, '只看 asIs 列的單位');
  assert.equal(inlineOk(PY, PY_REWRITTEN, 2, [2]), false, '單位 2（sequences → 序列）列進 asIs 就不合格');
  const bw = `Set the ${M(1, '"bandwidth"')} option and call ${M(2, 'loop:')} again.`;
  assert.equal(inlineOk(bw, `設定${M(1, '「頻寬」')}選項後再呼叫${M(2, 'loop:')}。`, 2, [1, 2]), false, '引號換樣式＋字被翻');
  assert.equal(inlineOk(bw, `設定${M(1, '"bandwidth"')}選項後再呼叫${M(2, '迴圈：')}。`, 2, [1, 2]), false, 'loop: 被翻');
  assert.equal(inlineOk(bw, `設定${M(1, '"bandwidth"')}選項後再呼叫${M(2, 'loop:')}。`, 2, [1, 2]), true);
  // 模型把旁邊的句子寫進原樣單位：找得到原文 → 多的字算標記外（腳本會移出來），標記外不再是全空
  const fetchSrc = `The ${M(1, 'fetch()')} function rejects.`;
  assert.equal(inlineOk(fetchSrc, `${M(1, 'fetch() 函式會拒絕')}`, 1), false, '不帶 asIs：標記外全空照舊不合格');
  assert.equal(inlineOk(fetchSrc, `${M(1, 'fetch() 函式會拒絕')}`, 1, [1]), true);
  assert.equal(inlineOk(fetchSrc, `${M(1, 'fetch ( )')}函式會拒絕。`, 1, [1]), true, '不管空白');
  assert.equal(inlineOk(fetchSrc, `${M(1, '')}函式會拒絕。`, 1, [1]), false, '有字母的原樣單位變空');
  const note = `See ${M(1, '[note 1]')} for ${M(2, 'details')}.`;
  assert.equal(inlineOk(note, `詳見${M(1, '[註 1]')}的${M(2, '細節')}。`, 2, [1]), true, '短括號標記');
  assert.equal(inlineOk(note, `詳見${M(1, '註解一')}的${M(2, '細節')}。`, 2, [1]), false);
  // 不帶、空陣列、undefined 三種判定相同（含沒有字母的單位）
  const cite = `${M(1, 'Paris')} is the capital of France.${M(2, '[17]')}`;
  for (const [src, out, n] of [[SRC, OK, 3], [SRC, BAD, 3], [cite, `${M(1, '巴黎')}是法國的首都。${M(2, '參考資料十七')}`, 2], [cite, `${M(1, '巴黎')}${M(2, '[17] 是法國的首都')}`, 2], [fetchSrc, `${M(1, 'fetch() 函式會拒絕')}`, 1], [PY, PY_REWRITTEN, 2]]) {
    const old = inlineOk(src, out, n);
    assert.equal(inlineOk(src, out, n, []), old, out);
    assert.equal(inlineOk(src, out, n, undefined), old, out);
  }
});

test('Google＋asIs：原樣單位送 <a i=k translate="no">；屬性換順序／加引號送回照收 → inline:true、寫快取（鍵和不帶 asIs 相同、source 不存 asIs）；摘要 log 記 asIs=段數', async () => {
  const calls = [];
  const google = { translateBatch: async (texts, opts) => { calls.push({ texts, format: opts.format }); return texts.map((t) => (opts.format === 'html' ? `Python 的<a translate='no' i="1">for</a>語句會迭代<a i=2>序列</a>。` : `譯:${t}`)); } };
  const { deps, sets, logs } = makeDeps({ google, runClaude: noClaude }, GOOGLE_SETTINGS);
  const out = await translateWebpage({ items: [{ id: 'a', text: PY, units: 2, asIs: [1] }, { id: 'b', text: 'Plain' }] }, deps).promise;
  assert.deepEqual(out.items, [{ id: 'a', text: PY_OK, inline: true }, { id: 'b', text: '譯:Plain' }]);
  assert.deepEqual(calls.find((c) => c.format === 'html').texts, [tagNo(PY, [1])]);
  assert.equal(tagNo(PY, [1]), 'Python’s <a i=1 translate="no">for</a> statement iterates over <a i=2>sequences</a>.');
  const s = sets.find((x) => x.k === unitsKey(deps, PY, 2));
  assert.ok(s, '寫在和不帶 asIs 相同的鍵');
  assert.deepEqual(s.v.source, { text: PY, targetLang: 'zh-TW', units: 2 });
  assert.ok(logs.info.some((l) => /model=google items=2 .* asIs=1 durationMs=/.test(l)), logs.info.join('\n'));
  // 不帶 asIs（舊腳本）：送出的 html 和以前逐字相同，log 沒有 asIs=
  const calls2 = [];
  const g2 = { translateBatch: async (texts, opts) => { calls2.push(texts); return texts.map(() => toTag(PY_OK)); } };
  const d2 = makeDeps({ google: g2, runClaude: noClaude }, GOOGLE_SETTINGS);
  await translateWebpage({ items: [{ id: 'a', text: PY, units: 2 }] }, d2.deps).promise;
  assert.deepEqual(calls2, [[toTag(PY)]]);
  assert.ok(!d2.logs.info.some((l) => /asIs=/.test(l)));
});

test('Google＋asIs：Google 仍改寫原樣單位 → fallback、inlineFail、不寫快取；同樣的輸出、不帶 asIs（舊腳本）照舊收', async () => {
  const google = { translateBatch: async (texts) => texts.map(() => toTag(PY_REWRITTEN)) };
  const { deps, sets, logs } = makeDeps({ google, runClaude: noClaude }, GOOGLE_SETTINGS);
  const out = await translateWebpage({ items: [{ id: 'a', text: PY, units: 2, asIs: [1] }] }, deps).promise;
  assert.deepEqual(out.items, [{ id: 'a', text: PY, fallback: true }]);
  assert.equal(sets.length, 0);
  assert.ok(logs.info.some((l) => /inlineFail=1/.test(l)));
  const d2 = makeDeps({ google, runClaude: noClaude }, GOOGLE_SETTINGS);
  const old = await translateWebpage({ items: [{ id: 'a', text: PY, units: 2 }] }, d2.deps).promise;
  assert.deepEqual(old.items, [{ id: 'a', text: PY_REWRITTEN, inline: true }]);
});

test('Google＋asIs 讀快取：快取裡改寫過原樣單位的舊譯文 → 這次帶 asIs 就當沒命中、重翻蓋掉；不帶 asIs 照舊命中', async () => {
  const calls = [];
  const google = { translateBatch: async (texts) => { calls.push(texts); return texts.map(() => tagNo(PY_OK, [1])); } };
  const { deps, store } = makeDeps({ google, runClaude: noClaude }, GOOGLE_SETTINGS);
  const k = unitsKey(deps, PY, 2);
  store.set(k, PY_REWRITTEN);
  const old = await translateWebpage({ items: [{ id: 'a', text: PY, units: 2 }] }, deps).promise;
  assert.deepEqual([old.items, old.cached, calls.length], [[{ id: 'a', text: PY_REWRITTEN, inline: true }], true, 0], '不帶 asIs：命中');
  const out = await translateWebpage({ items: [{ id: 'a', text: PY, units: 2, asIs: [1] }] }, deps).promise;
  assert.deepEqual([out.items, out.cached, calls.length], [[{ id: 'a', text: PY_OK, inline: true }], false, 1]);
  assert.equal(store.get(k), PY_OK, '重翻後蓋掉');
});

test('Google＋asIs 批內身分：同原文、同單位數、不同 asIs 各算一段（各自送、各自驗）；同 asIs 的照舊只送一份', async () => {
  const calls = [];
  const google = { translateBatch: async (texts) => { calls.push(texts); return texts.map((t) => (t.includes('translate="no"') ? toTag(PY_OK) : toTag(PY_REWRITTEN))); } };
  const { deps } = makeDeps({ google, runClaude: noClaude }, GOOGLE_SETTINGS);
  const out = await translateWebpage({ items: [{ id: 'a', text: PY, units: 2, asIs: [1] }, { id: 'b', text: PY, units: 2 }, { id: 'c', text: PY, units: 2, asIs: [1] }, { id: 'd', text: PY, units: 2, asIs: [] }] }, deps).promise;
  assert.deepEqual(calls, [[tagNo(PY, [1]), toTag(PY)]]);
  assert.deepEqual(out.items, [{ id: 'a', text: PY_OK, inline: true }, { id: 'b', text: PY_REWRITTEN, inline: true }, { id: 'c', text: PY_OK, inline: true }, { id: 'd', text: PY_REWRITTEN, inline: true }]);
});

test('Google＋asIs 簡轉繁：帶 translate="no" 的簡體譯文轉繁後原樣單位不變 → 採用；轉換把原樣單位改壞 → 留第一次的', async () => {
  const SIMP = 'Python 的<a i=1 translate="no">for</a>语句会迭代<a i=2>序列</a>。';
  for (const [hant, want] of [
    ['Python 的<a i="1" translate="no">for</a>語句會迭代<a i=2>序列</a>。', PY_OK],
    ['Python 的<a i=1>對於</a>語句會迭代<a i=2>序列</a>。', `Python 的${M(1, 'for')}语句会迭代${M(2, '序列')}。`],
  ]) {
    const calls = [];
    const google = { translateBatch: async (texts, opts) => { calls.push({ texts, sourceLang: opts.sourceLang }); return texts.map(() => (opts.sourceLang === 'zh-CN' ? hant : SIMP)); } };
    const { deps } = makeDeps({ google, runClaude: noClaude }, GOOGLE_SETTINGS);
    const out = await translateWebpage({ items: [{ id: 'a', text: PY, units: 2, asIs: [1] }] }, deps).promise;
    assert.deepEqual(out.items, [{ id: 'a', text: want, inline: true }], hant);
    assert.deepEqual(calls[1], { texts: [SIMP], sourceLang: 'zh-CN' }, '簡轉繁送的是第一次的 html（帶 translate="no"）');
  }
});

test('Claude、PLaMo 收下 asIs 但不用：Claude 的 prompt 不帶 asIs、改寫原樣單位照舊收；PLaMo 送的 html 不帶 translate、改寫照舊收；快取鍵照舊', async () => {
  const st = modelStub(() => PY_REWRITTEN);
  const { deps, sets } = makeDeps({ runClaude: st.runClaude });
  const out = await translateWebpage({ items: [{ id: 'a', text: PY, units: 2, asIs: [1] }] }, deps).promise;
  assert.deepEqual(out.items, [{ id: 'a', text: PY_REWRITTEN, inline: true }]);
  assert.equal(st.seen.length, 1, '不補翻');
  assert.deepEqual(inputOf(st.seen[0].prompt).items, [{ id: 'p0', text: PY, inline: true }]);
  assert.ok(sets.some((s) => s.k === unitsKey(deps, PY, 2)));
  const p = plamoStub(() => toTag(PY_REWRITTEN));
  const d2 = makeDeps({ plamo: p.plamo, runClaude: noClaude }, PLAMO_SETTINGS);
  const out2 = await translateWebpage({ items: [{ id: 'a', text: PY, units: 2, asIs: [1] }] }, d2.deps).promise;
  assert.deepEqual(out2.items, [{ id: 'a', text: PY_REWRITTEN, inline: true }]);
  assert.deepEqual(p.sent, [toTag(PY)]);
  assert.ok(d2.sets.some((s) => s.k === plamoKey(d2.settings, PY, 2)));
  // 讀快取也照舊：快取裡改寫過的照樣命中
  const d3 = makeDeps({ runClaude: noClaude });
  d3.store.set(unitsKey(d3.deps, PY, 2), PY_REWRITTEN);
  const out3 = await translateWebpage({ items: [{ id: 'a', text: PY, units: 2, asIs: [1] }] }, d3.deps).promise;
  assert.deepEqual([out3.items, out3.cached], [[{ id: 'a', text: PY_REWRITTEN, inline: true }], true]);
});

// 身分只在 Google 路徑含 asIs：Claude、PLaMo 路徑看到的 items 和不帶 asIs 時完全一樣（uid、去重、共用工作、prompt、快取讀寫）
test('Claude＋asIs：兩筆同時進行的請求只差 asIs → 共用同一份工作、模型只呼叫一次，兩邊都拿到帶 text 的譯文', async () => {
  let calls = 0;
  let release;
  const gate = new Promise((r) => { release = r; });
  const runClaude = async (opts) => { calls += 1; await gate; return reply(inputOf(opts.prompt).items.map((it) => ({ id: it.id, text: it.inline ? PY_OK : `譯:${it.text}` }))); };
  const { deps } = makeDeps({ runClaude });
  const a = translateWebpage({ items: [{ id: 'a', text: PY, units: 2, asIs: [1] }] }, deps);
  const b = translateWebpage({ items: [{ id: 'b', text: PY, units: 2 }] }, deps);
  await new Promise((r) => setTimeout(r, 20));
  release();
  const [ra, rb] = await Promise.all([a.promise, b.promise]);
  assert.equal(calls, 1);
  assert.deepEqual(ra.items, [{ id: 'a', text: PY_OK, inline: true }]);
  assert.deepEqual(rb.items, [{ id: 'b', text: PY_OK, inline: true }]);
});

const sameTextBody = () => ({ items: [{ id: 'a', text: PY, units: 2, asIs: [1] }, { id: 'b', text: PY, units: 2 }, { id: 'c', text: PY, units: 2, asIs: [1, 2] }] });
const SAME_TEXT_WANT = [{ id: 'a', text: PY_OK, inline: true }, { id: 'b', text: PY_OK, inline: true }, { id: 'c', text: PY_OK, inline: true }];
test('Claude＋asIs：同一批同文字、不同 asIs → 和不帶 asIs 一樣算同一段（prompt 1 段、快取寫 1 次）', async () => {
  const body = sameTextBody;
  const want = SAME_TEXT_WANT;
  const st = modelStub(() => PY_OK);
  const { deps, sets } = makeDeps({ runClaude: st.runClaude });
  const out = await translateWebpage(body(), deps).promise;
  assert.deepEqual(out.items, want);
  assert.equal(st.seen.length, 1);
  assert.deepEqual(inputOf(st.seen[0].prompt).items, [{ id: 'p0', text: PY, inline: true }]);
  assert.equal(sets.length, 1);
});

test('PLaMo＋asIs：同一批同文字、不同 asIs → 和不帶 asIs 一樣算同一段（呼叫 1 次、寫 1 次）', async () => {
  const body = sameTextBody;
  const want = SAME_TEXT_WANT;
  const p = plamoStub(() => toTag(PY_OK));
  const d2 = makeDeps({ plamo: p.plamo, runClaude: noClaude }, PLAMO_SETTINGS);
  const out2 = await translateWebpage(body(), d2.deps).promise;
  assert.deepEqual(out2.items, want);
  assert.equal(p.calls.length, 1);
  assert.equal(d2.sets.length, 1);
});
