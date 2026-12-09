'use strict';

// 網頁翻譯（Google）：行內重排不合格的段落切成小片再送一次（plans/imt-lite-google-piece-retry.md；報告 A96）
// 真實案例：英文維基 Kettle 字源段整段送會繞圈重複，切成 3～6 片各自送就合格

const test = require('node:test');
const assert = require('node:assert/strict');

const { translateWebpage, paragraphKey, inlineOk } = require('../webpage');
const { TaskQueue } = require('../queue');
const { TranslationHistory } = require('../history');
const { defaultConfig, deepMerge } = require('../config');

const M = (n, s) => `⟦${n}⟧${s}⟦/${n}⟧`;
const toTag = (t) => t.replace(/⟦(\d+)⟧/g, '<a i=$1>').replace(/⟦\/\d+⟧/g, '</a>');

// 四句、6 個單位（html 約 330 字 → 每片上限 165）
const SRC = `${M(1, 'Kettles')} are vessels for boiling water. They are often made of ${M(2, 'stainless steel')} or ${M(3, 'copper')}, and have a spout. `
  + `Modern ${M(4, 'electric kettles')} switch off automatically.${M(5, '[1]')} Some people still use ${M(6, 'stovetop kettles')} every day.`;
// 整段送回來的：標記都在，但同一句重複 5 次
const LOOP = `${M(1, '水壺')}是燒水的容器。${'它們通常是用來燒水的容器，'.repeat(5)}${M(2, '不鏽鋼')}${M(3, '銅')}${M(4, '電熱水壺')}${M(5, '[1]')}${M(6, '爐上水壺')}`;
// 一片的正常譯文：標籤照留、連結的字換成「詞k」、其餘的字換成「譯」開頭的中文
// 一片 html 逐段改寫：連結整對交給 link(k)、標籤外的字交給 text(s)
const mapPiece = (piece, text, link) => String(piece).split(/(<a i=\d+>[^<]*<\/a>)/).map((seg) => { const m = /^<a i=(\d+)>/.exec(seg); return m ? link(m[1]) : text(seg); }).join('');
// 引用編號（單位 5 的 [1]）原樣寫回：0.15.39 起原樣單位被改寫成帶字母的別的字就不合格
const linkOf = (k) => `<a i=${k}>${k === '5' ? '[1]' : `詞${k}`}</a>`;
const good = (piece) => `譯文${mapPiece(piece, (s) => s.replace(/[A-Za-z][A-Za-z ]*/g, '字'), linkOf)}`;

function makeDeps(google, patch = {}) {
  const settings = Object.freeze(deepMerge({ ...defaultConfig(), token: 't'.repeat(64) }, { models: { webpage: 'google' }, ...patch }));
  const store = new Map();
  const sets = [];
  const logs = { info: [], warn: [] };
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
    google,
  };
  return { deps, store, sets, logs };
}
const keyOf = (text, units, targetLang = 'zh-TW') => paragraphKey({ model: 'google', targetLang, text, units });
// Google 替身：整段（＝toTag(src)）回 whole；其他（切好的片）交給 piece(text, i, opts)
function fakeGoogle(src, whole, piece) {
  const calls = [];
  return {
    calls,
    translateBatch: async (texts, opts) => {
      calls.push({ texts: texts.slice(), opts: { format: opts.format, targetLang: opts.targetLang, sourceLang: opts.sourceLang } });
      return Promise.all(texts.map((t, i) => (t === toTag(src) ? whole : piece(t, i, opts))));
    },
  };
}
const infoOf = (logs) => logs.info.find((l) => /model=google/.test(l)) || '';
const balanced = (h) => (h.match(/<a i=\d+>/g) || []).length === (h.match(/<\/a>/g) || []).length;

test('整段回繞圈譯文 → 切成小片再送一次（html 模式、每片標籤成對、所有字都在）；各片合格 → 接回當這段的譯文：inline:true、寫快取、log 記 pieceRetry／pieceFixed', async () => {
  const g = fakeGoogle(SRC, toTag(LOOP), (t) => good(t));
  const { deps, sets, logs } = makeDeps(g);
  const out = await translateWebpage({ items: [{ id: 'a', text: SRC, units: 6 }, { id: 'b', text: 'Plain' }] }, deps).promise;
  assert.equal(out.items[0].inline, true);
  assert.equal(out.items[0].fallback, undefined);
  assert.equal(inlineOk(SRC, out.items[0].text, 6), true);
  for (let k = 1; k <= 4; k++) assert.ok(out.items[0].text.includes(M(k, `詞${k}`)), `單位 ${k}`);
  assert.ok(!/\s{2,}/.test(out.items[0].text) && !/譯文 |\s譯文/.test(out.items[0].text), '目標是中文：片與片之間不放原文的空格');
  assert.deepEqual(out.items[1], { id: 'b', text: good('Plain') }, '同批的純文字段落照常');
  // 第一次：純文字一筆、html 一筆；重送：只有那一段的片
  const retry = g.calls[g.calls.length - 1];
  assert.equal(g.calls.length, 3);
  assert.equal(retry.opts.format, 'html');
  assert.ok(retry.texts.length >= 2, '至少兩片');
  assert.ok(retry.texts.every((t) => t.length <= Math.ceil(toTag(SRC).length / 2) && balanced(t)), '每片不超過上限（段落的一半）、標籤成對');
  assert.equal(retry.texts.join(' '), toTag(SRC), '所有字都送出（片與片之間原本是一個空格）');
  assert.ok(sets.some((s) => s.k === keyOf(SRC, 6) && s.v.data.text === out.items[0].text), '救回的譯文寫在原本的鍵下');
  const info = infoOf(logs);
  assert.match(info, /inlineFail=1/);
  assert.match(info, /pieceRetry=1 pieceFixed=1/);
  assert.match(info, /fallback=0/);
});

test('切片後還是不行 → 維持 fallback、不寫快取：某一片掉了標籤、某一片多了別片的標籤、接回後仍繞圈', async () => {
  const cases = [
    ['掉標籤', (t, i) => (i === 1 ? good(t).replace(/<a i=\d+>([^<]*)<\/a>/, '$1') : good(t))],
    ['借了別片的標籤', (t, i) => (i === 0 ? `${good(t)}<a i=6>詞6</a>` : good(t))],
    ['仍繞圈', (t, i) => (i === 1 ? `${mapPiece(t, () => '', linkOf)}${'這一句話一直重複出現，'.repeat(5)}` : good(t))],
    ['不是字串', (t, i) => (i === 0 ? null : good(t))],
  ];
  for (const [name, piece] of cases) {
    const g = fakeGoogle(SRC, toTag(LOOP), piece);
    const { deps, sets, logs } = makeDeps(g);
    const out = await translateWebpage({ items: [{ id: 'a', text: SRC, units: 6 }] }, deps).promise;
    assert.deepEqual(out.items, [{ id: 'a', text: SRC, fallback: true }], name);
    assert.equal(sets.length, 0, `${name}：不寫快取`);
    assert.match(infoOf(logs), /fallback=1 inlineFail=1 pieceRetry=1 pieceFixed=0/, name);
  }
});

test('重送那一次呼叫失敗（Google 錯誤）→ 請求照樣成功、那段維持 fallback、記警告；筆數對不上也當失敗', async () => {
  let n = 0;
  const g = { translateBatch: async (texts) => { n += 1; if (n === 1) return texts.map(() => toTag(LOOP)); throw Object.assign(new Error('x'), { code: 'GOOGLE_RATE_LIMITED' }); } };
  const { deps, sets, logs } = makeDeps(g);
  const out = await translateWebpage({ items: [{ id: 'a', text: SRC, units: 6 }] }, deps).promise;
  assert.deepEqual(out.items, [{ id: 'a', text: SRC, fallback: true }]);
  assert.equal(sets.length, 0);
  assert.ok(logs.warn.some((l) => /切片重送失敗/.test(l) && /GOOGLE_RATE_LIMITED/.test(l)));
  assert.ok(!logs.warn.some((l) => l.includes('Kettles')), '警告不帶原文');
  assert.match(infoOf(logs), /pieceRetry=1 pieceFixed=0/);

  let m = 0;
  const short = { translateBatch: async (texts) => { m += 1; return m === 1 ? texts.map(() => toTag(LOOP)) : texts.slice(1).map((t) => good(t)); } };
  const d2 = makeDeps(short);
  const out2 = await translateWebpage({ items: [{ id: 'a', text: SRC, units: 6 }] }, d2.deps).promise;
  assert.deepEqual(out2.items, [{ id: 'a', text: SRC, fallback: true }]);
  assert.equal(d2.sets.length, 0);
});

test('重送途中取消 → 整個請求 CANCELLED、那段不寫快取', async () => {
  let job = null;
  let n = 0;
  const g = { translateBatch: async (texts) => { n += 1; if (n === 1) return texts.map(() => toTag(LOOP)); job.cancel(); return texts.map((t) => good(t)); } };
  const { deps, sets } = makeDeps(g);
  job = translateWebpage({ items: [{ id: 'a', text: SRC, units: 6 }] }, deps);
  await assert.rejects(job.promise, (e) => e && e.code === 'CANCELLED');
  assert.equal(sets.length, 0);
});

test('切不出兩片的短段落不重送；第一次就合格的段落、帶 marks 的不合格段落也不重送', async () => {
  const shortSrc = `${M(1, 'Tea')} is ${M(2, 'nice')}.`;
  const marked = `${M(1, 'Read the ')}${M(2, 'manual first.')}`;
  const calls = [];
  const g = { translateBatch: async (texts, opts) => { calls.push(texts.slice()); return texts.map((t) => (opts.format !== 'html' ? `譯:${t}` : t === toTag(SRC) ? good(t) : '沒有標記')); } };
  const { deps, logs } = makeDeps(g);
  const out = await translateWebpage({ items: [{ id: 's', text: shortSrc, units: 2 }, { id: 'ok', text: SRC, units: 6 }] }, deps).promise;
  assert.deepEqual(out.items[0], { id: 's', text: shortSrc, fallback: true });
  assert.equal(out.items[1].inline, true);
  assert.equal(calls.length, 1, '只有第一次那一筆 html');
  assert.ok(!/pieceRetry/.test(infoOf(logs)), '沒重送就不記');
  // 帶 marks 的（另一筆請求：marks 和 units 不能同批）
  const d2 = makeDeps({ translateBatch: async (texts) => { calls.push(texts.slice()); return texts.map(() => '沒有標記'); } });
  const before = calls.length;
  const out2 = await translateWebpage({ items: [{ id: 'm', text: marked, marks: 2 }] }, d2.deps).promise;
  assert.deepEqual(out2.items, [{ id: 'm', text: marked, fallback: true }]);
  assert.equal(calls.length, before + 1);
});

test('目標 zh-TW、某一片回簡體 → 那一片先轉繁體（標籤齊全才換）再接回；目標 en → 片與片之間補空格', async () => {
  const g = fakeGoogle(SRC, toTag(LOOP), (t, i, opts) => {
    if (opts.sourceLang === 'zh-CN') return t.replace('这个', '這個');
    return i === 0 ? good(t).replace('譯文', '这个譯文') : good(t);
  });
  const { deps, logs } = makeDeps(g);
  const out = await translateWebpage({ items: [{ id: 'a', text: SRC, units: 6 }] }, deps).promise;
  assert.equal(out.items[0].inline, true);
  assert.ok(out.items[0].text.startsWith('這個譯文'), out.items[0].text.slice(0, 20));
  assert.ok(!out.items[0].text.includes('这'));
  assert.match(infoOf(logs), /hant=1/);
  assert.match(infoOf(logs), /pieceFixed=1/);

  // 某一片轉一輪後還有簡體字 → 那一片再轉一輪（同一個 toHant）；再轉那一輪掉了標籤 → 留上一輪的那一片，段落照樣接得回
  const twoRounds = (dropTag) => fakeGoogle(SRC, toTag(LOOP), (t, i, opts) => {
    if (opts.sourceLang === 'zh-CN') {
      if (t.includes('这个')) return t.replace('这个', '這個');
      return dropTag ? t.replace('们', '們').replace(/<[^>]+>/g, '') : t.replace('们', '們');
    }
    return i === 0 ? good(t).replace('譯文', '这个们譯文') : good(t);
  });
  const r1 = makeDeps(twoRounds(false));
  const o1 = await translateWebpage({ items: [{ id: 'a', text: SRC, units: 6 }] }, r1.deps).promise;
  assert.ok(o1.items[0].text.startsWith('這個們譯文'), o1.items[0].text.slice(0, 20));
  assert.equal(o1.items[0].inline, true);
  assert.match(infoOf(r1.logs), /hant=1 hantAgain=1 pieceRetry=1 pieceFixed=1/);
  const r2 = makeDeps(twoRounds(true));
  const o2 = await translateWebpage({ items: [{ id: 'a', text: SRC, units: 6 }] }, r2.deps).promise;
  assert.ok(o2.items[0].text.startsWith('這個们譯文'), o2.items[0].text.slice(0, 20));
  assert.equal(o2.items[0].inline, true, '上一輪那一片標籤齊全，段落照樣合格');
  assert.match(infoOf(r2.logs), /hant=1 hantAgain=1 hantLeft=1 pieceRetry=1 pieceFixed=1/);

  // 目標 en：原文是中文（片與片之間沒有空白）→ 接回時補一個空格
  const zh = `${M(1, '水壺')}是用來燒水的容器，通常由金屬製成，並且帶有壺嘴與把手，方便倒水。現代的${M(2, '電熱水壺')}會在水燒開之後自動斷電，使用起來相當安全，也比較省電。`;
  const loopEn = `${M(1, 'Kettle')} ${'boils water again and again, '.repeat(5)}${M(2, 'electric kettle')}`;
  const g2 = fakeGoogle(zh, toTag(loopEn), (t) => `${t.replace(/<a i=(\d+)>[^<]*<\/a>/g, (m, k) => `<a i=${k}>word${k}</a>`).replace(/[^<>a-z0-9=/ ]+/g, ' piece ').trim()}.`);
  const d2 = makeDeps(g2);
  const out2 = await translateWebpage({ items: [{ id: 'a', text: zh, units: 2 }], targetLang: 'en' }, d2.deps).promise;
  assert.equal(out2.items[0].inline, true, out2.items[0].text);
  assert.match(out2.items[0].text, /\. \S/, '片與片之間有空格');
  assert.ok(d2.sets.some((s) => s.k === keyOf(zh, 2, 'en')));
});

// ---- 獨立審查後補的檢查（切片只驗標籤不夠）----
const { splitHtmlSentences } = require('../plamo-translate');

test('切片只在句子之間切：長句不在中間切（自己一片）；只有一句的段落不重送；標籤對裡的句號不算切點', async () => {
  // 兩句：短的 + 比上限長的（上限＝段長一半）
  const two = `${M(1, 'Kettles')} boil water. They are used in almost every single kitchen around the world every single day for boiling water on a ${M(2, 'stove')} or with electricity today.`;
  const html = toTag(two);
  const pieces = splitHtmlSentences(html, Math.ceil(html.length / 2));
  assert.deepEqual(pieces.map((p) => p.text), [toTag(`${M(1, 'Kettles')} boil water.`), html.slice(html.indexOf('They'))]);
  assert.equal(pieces.map((p) => p.text + p.sep).join(''), html, '所有字都在');
  // 標籤對裡的句號
  const inTag = toTag(`See ${M(1, 'Mr. Smith. Jr')} for details and more information here. Then go home.`);
  assert.ok(splitHtmlSentences(inTag, 40).every((p) => balanced(p.text)));
  // 一整句（沒有句子邊界）→ 一片 → 不重送
  const one = `${M(1, 'Kettles')} are vessels used for boiling water on a stove or with electricity in almost every kitchen around the ${M(2, 'world')} today`;
  const loop1 = `${M(1, '水壺')}${'是用來燒水的容器，'.repeat(6)}${M(2, '世界')}`;
  const g = fakeGoogle(one, toTag(loop1), (t) => good(t));
  const { deps, logs } = makeDeps(g);
  const out = await translateWebpage({ items: [{ id: 'a', text: one, units: 2 }] }, deps).promise;
  assert.deepEqual(out.items, [{ id: 'a', text: one, fallback: true }]);
  assert.equal(g.calls.length, 1, '沒有重送');
  assert.ok(!/pieceRetry/.test(infoOf(logs)));
});

test('切片重送：某一片的句子被丟掉（只回標籤）、或原樣退回沒翻 → 那一段維持 fallback、不寫快取', async () => {
  const cases = [
    ['句子不見', (t, i) => (i === 1 ? mapPiece(t, () => '', linkOf) : good(t))],
    ['沒翻', (t, i) => (i === 1 ? t : good(t))],
  ];
  for (const [name, piece] of cases) {
    const g = fakeGoogle(SRC, toTag(LOOP), piece);
    const { deps, sets, logs } = makeDeps(g);
    const out = await translateWebpage({ items: [{ id: 'a', text: SRC, units: 6 }] }, deps).promise;
    assert.deepEqual(out.items, [{ id: 'a', text: SRC, fallback: true }], name);
    assert.equal(sets.length, 0, `${name}：不寫快取`);
    assert.match(infoOf(logs), /pieceRetry=1 pieceFixed=0/, name);
  }
});

test('切片重送：目標中文、前一片以英文詞結尾而後一片以英文詞開頭 → 補一個空格不黏字；一批最多重送 20 段；時間共用', async () => {
  const g = fakeGoogle(SRC, toTag(LOOP), (t, i) => (i === 0 ? `${good(t)}Apple` : `Watch${good(t)}`));
  const { deps } = makeDeps(g);
  const out = await translateWebpage({ items: [{ id: 'a', text: SRC, units: 6 }] }, deps).promise;
  assert.equal(out.items[0].inline, true);
  assert.ok(out.items[0].text.includes('Apple Watch'), out.items[0].text);

  // 25 段都不合格 → 只重送 20 段；重送的時限不超過「兩個時限」剩下的
  const many = Array.from({ length: 25 }, (_, n) => SRC.replace('Kettles', `Kettles${n}x`));
  const calls = [];
  const g2 = { translateBatch: async (texts, opts) => { calls.push({ n: texts.length, timeoutMs: opts.timeoutMs }); return texts.map((t) => (many.some((s) => toTag(s) === t) ? toTag(LOOP) : good(t))); } };
  const d2 = makeDeps(g2);
  const out2 = await translateWebpage({ items: many.map((text, n) => ({ id: `p${n}`, text, units: 6 })) }, d2.deps).promise;
  assert.equal(out2.items.filter((it) => it.inline).length, 20);
  assert.equal(out2.items.filter((it) => it.fallback).length, 5);
  assert.match(infoOf(d2.logs), /pieceRetry=20 pieceFixed=20/);
  const budget = d2.deps.store.get().timeouts.webpage * 1000;
  assert.equal(calls[0].timeoutMs, budget);
  assert.ok(calls[1].timeoutMs > budget && calls[1].timeoutMs <= 2 * budget, `重送拿剩下的時間：${calls[1].timeoutMs}`);
});