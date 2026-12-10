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
  // 第一次：純文字和帶 units 的段同一筆 html；重送：只有那一段的片
  const retry = g.calls[g.calls.length - 1];
  assert.equal(g.calls.length, 2);
  assert.deepEqual(g.calls[0].texts, [toTag(SRC), 'Plain']);
  assert.equal(g.calls[0].opts.format, 'html');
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
// 原樣單位 asIs（plans/imt-lite-web-inline-keep.md）：切片也帶 <a i=k translate="no">；Google 把屬性換順序、加引號送回照收
const ATAG_RE = /(<a i=\d+(?: translate="no")?>[^<]*<\/a>)/;
// 一片 html：原樣單位整對原樣寫回但屬性換順序加引號（keepOut 可改寫內容），可翻連結換成「詞k」，其餘英文換成「字」
const goodNo = (piece, keepOut = (s) => s) => `譯文${String(piece).split(ATAG_RE).map((seg) => {
  const m = /^<a i=(\d+)( translate="no")?>([^<]*)<\/a>$/.exec(seg);
  if (!m) return seg.replace(/[A-Za-z][A-Za-z ]*/g, '字');
  return m[2] ? `<a translate="no" i="${m[1]}">${keepOut(m[3])}</a>` : `<a i=${m[1]}>詞${m[1]}</a>`;
}).join('')}`;

test('切片重送＋asIs：每片的原樣單位帶 translate="no" 送；Google 換屬性順序／加引號送回 → sameTags 認得、接回後用 asIs 驗合格 → inline:true、寫快取；原樣單位在片裡被改寫 → 維持 fallback', async () => {
  // 整段第一次送的是帶 translate="no" 的 html：替身認得那一份才回繞圈
  const html = SRC.replace(/⟦(\d+)⟧/g, (m, k) => (k === '3' || k === '5' ? `<a i=${k} translate="no">` : `<a i=${k}>`)).replace(/⟦\/\d+⟧/g, '</a>');
  const calls = [];
  const fake = (pieceOut) => ({ translateBatch: async (texts, opts) => { calls.push({ texts: texts.slice(), format: opts.format }); return texts.map((t) => (t === html ? toTag(LOOP) : pieceOut(t))); } });
  const { deps, sets, logs } = makeDeps(fake((t) => goodNo(t)));
  const out = await translateWebpage({ items: [{ id: 'a', text: SRC, units: 6, asIs: [3, 5] }] }, deps).promise;
  assert.deepEqual(calls[0].texts, [html]);
  const retry = calls[calls.length - 1].texts;
  assert.ok(retry.length >= 2);
  assert.equal(retry.join(' '), html, '切片的原樣單位照樣帶 translate="no"');
  assert.ok(retry.some((t) => t.includes('<a i=5 translate="no">[1]</a>')));
  assert.equal(out.items[0].inline, true, JSON.stringify(out.items[0]));
  assert.ok(out.items[0].text.includes(M(3, 'copper')) && out.items[0].text.includes(M(5, '[1]')));
  assert.equal(inlineOk(SRC, out.items[0].text, 6, [3, 5]), true);
  assert.ok(sets.some((s) => s.k === keyOf(SRC, 6) && s.v.data.text === out.items[0].text));
  assert.match(infoOf(logs), /pieceRetry=1 pieceFixed=1 asIs=1/);
  // 原樣單位 copper 在片裡被翻成「銅」：片的標籤齊全，但接回後用 asIs 驗不合格 → fallback、不寫快取
  calls.length = 0;
  const d2 = makeDeps(fake((t) => goodNo(t, (s) => (s === 'copper' ? '銅' : s))));
  const out2 = await translateWebpage({ items: [{ id: 'a', text: SRC, units: 6, asIs: [3, 5] }] }, d2.deps).promise;
  assert.deepEqual(out2.items, [{ id: 'a', text: SRC, fallback: true }]);
  assert.equal(d2.sets.length, 0);
  assert.match(infoOf(d2.logs), /pieceRetry=1 pieceFixed=0/);
});

test('切片重送：某一片沒翻、只改了標籤寫法（屬性加引號、translate="no" 換到前面）也算原樣退回 → 那一段維持 fallback', async () => {
  // 不帶 asIs：<a i=1> → <a i="1">
  const g = fakeGoogle(SRC, toTag(LOOP), (t, i) => (i === 1 ? t.replace(/<a i=(\d+)>/g, '<a i="$1">') : good(t)));
  const { deps, sets, logs } = makeDeps(g);
  const out = await translateWebpage({ items: [{ id: 'a', text: SRC, units: 6 }] }, deps).promise;
  assert.deepEqual(out.items, [{ id: 'a', text: SRC, fallback: true }]);
  assert.equal(sets.length, 0);
  assert.match(infoOf(logs), /pieceRetry=1 pieceFixed=0/);
  // 帶 asIs：<a i=5 translate="no"> → <a translate="no" i="5">，其餘一字不差
  const html = SRC.replace(/⟦(\d+)⟧/g, (m, k) => (k === '5' ? `<a i=${k} translate="no">` : `<a i=${k}>`)).replace(/⟦\/\d+⟧/g, '</a>');
  let n = 0;
  const g2 = { translateBatch: async (texts) => { n += 1; return texts.map((t, i) => (t === html ? toTag(LOOP) : i === 1 || t.includes('translate') ? t.replace(/<a i=(\d+) translate="no">/g, '<a translate="no" i="$1">') : goodNo(t))); } };
  const d2 = makeDeps(g2);
  const out2 = await translateWebpage({ items: [{ id: 'a', text: SRC, units: 6, asIs: [5] }] }, d2.deps).promise;
  assert.equal(n, 2);
  assert.deepEqual(out2.items, [{ id: 'a', text: SRC, fallback: true }]);
  assert.match(infoOf(d2.logs), /pieceRetry=1 pieceFixed=0/);
});

// ---- Google 切片自己的句界：縮寫、收尾引號、Yahoo!、引用編號（獨立審查重現的切錯）----
const joinedOf = (ps) => ps.map((p) => p.text + p.sep).join('');
const pairsOk = (h) => (h.match(/<a\b/g) || []).length === (h.match(/<\/a>/g) || []).length;
// 片與片的交界（原字串裡的位置）
const junctions = (ps) => { let at = 0; return ps.slice(0, -1).map((p) => (at += p.text.length + p.sep.length)); };
function propsOk(html, ps) {
  assert.equal(joinedOf(ps), html, '所有字都在');
  assert.ok(ps.every((p) => pairsOk(p.text)), '每片標籤成對');
}
// frag 裡面（不含兩端）沒有交界
function noCutIn(html, ps, frag) {
  const p = html.indexOf(frag);
  assert.ok(p >= 0, frag);
  const bad = junctions(ps).filter((j) => j > p && j < p + frag.length);
  assert.deepEqual(bad, [], `不在「${frag}」中間切：${JSON.stringify(ps.map((x) => x.text))}`);
}

test('Google 切句：縮寫（Dr.／U.S.／e.g.）與句號後接小寫字不算句界；真的句界照切', () => {
  const html = 'The drug was first tested at the laboratory run by Dr. Edward Domino, who later described its <a i=2>dissociative</a> effects. '
    + 'It was used by U.S. Army surgeons in the field. '
    + 'Some sources, e.g. the manual, list other uses. '
    + 'It ended. then something lowercase continued here. '
    + 'Final sentence is here.';
  const ps = splitHtmlSentences(html, 30);
  propsOk(html, ps);
  for (const frag of ['Dr. Edward', 'U.S. Army', 'e.g. the', 'ended. then']) noCutIn(html, ps, frag);
  const js = junctions(ps);
  for (const frag of ['effects. ', 'field. ', 'uses. ', 'here. ']) assert.ok(js.includes(html.indexOf(frag) + frag.length), `在「${frag}」後面切`);
});

test('Google 切句：日文收尾引號前不切（？」と）、Yahoo! 不單獨成片；句號後照切', () => {
  const ja = '「本当にそれでいいのですか？」と何度も問いかけた。次の文です。';
  const ps = splitHtmlSentences(ja, 10);
  propsOk(ja, ps);
  const js = junctions(ps);
  assert.ok(!js.includes(ja.indexOf('？') + 1), `不在 ？ 和 」 之間切：${JSON.stringify(ps.map((x) => x.text))}`);
  assert.ok(!js.includes(ja.indexOf('」') + 1), '不在 」 和 と 之間切');
  assert.ok(js.includes(ja.indexOf('た。') + 2), '在 た。 後面切');

  const yahoo = 'Yahoo!ニュースによると、明日は雨が降るそうです。次の文。';
  const py = splitHtmlSentences(yahoo, 8);
  propsOk(yahoo, py);
  assert.ok(!py.some((p) => p.text === 'Yahoo!'), `沒有一片是 Yahoo!：${JSON.stringify(py.map((x) => x.text))}`);
});

test('Google 切句：句號後緊接引用編號（[n]）→ 算句尾、引用編號留在它那一句的片尾（英文、中日文）', () => {
  const wiki = [1, 2, 3, 4].map((k) => `Sentence number ${k} talks about the word kettle, its long history in Old English and the languages around it.<a i=${k + 1} translate="no">[${k}]</a>`).join(' ');
  const ps = splitHtmlSentences(wiki, Math.ceil(wiki.length / 2));
  propsOk(wiki, ps);
  assert.ok(ps.length >= 2, `切得出 2 片以上：${ps.length}`);
  assert.ok(ps.every((p) => /\[\d\]<\/a>$/.test(p.text) && !p.text.startsWith('<a')), `引用編號在片尾：${JSON.stringify(ps.map((x) => x.text))}`);

  const zh = '水壺是燒水的容器，通常由金屬製成。<a i=2 translate="no">[1]</a>現代的電熱水壺會自動斷電，相當安全。';
  const pz = splitHtmlSentences(zh, 20);
  propsOk(zh, pz);
  assert.ok(pz.length >= 2);
  assert.ok(pz[0].text.endsWith('[1]</a>') && !pz.some((p) => p.text.startsWith('<a')), `引用編號留在前一片：${JSON.stringify(pz.map((x) => x.text))}`);
});

test('Google 切句：句號後面緊接一般連結 → 照樣是句界（占位字元不當小寫字母）', () => {
  const html = 'This is the end. <a i=2>The next</a> sentence starts here.';
  const ps = splitHtmlSentences(html, 20);
  propsOk(html, ps);
  assert.equal(ps[0].text, 'This is the end.');
  assert.equal(ps[0].sep, ' ');
  const lower = 'This is the end. <a i=2>the next</a> sentence starts here.';
  assert.equal(splitHtmlSentences(lower, 20)[0].text, 'This is the end.');
});

test('Google 切片重送：只有一句、句中有 Dr.（夠長）→ 不重送、維持 fallback', async () => {
  const one = `The drug was first synthesized in 1962 and then tested at the laboratory run by Dr. Edward Domino, who later described its ${M(1, 'dissociative')} effects in a long paper that many ${M(2, 'researchers')} still cite in their work today`;
  const loop1 = `${'這是用來測試的句子，'.repeat(6)}${M(1, '解離')}${M(2, '研究者')}`;
  const g = fakeGoogle(one, toTag(loop1), (t) => good(t));
  const { deps, sets, logs } = makeDeps(g);
  const out = await translateWebpage({ items: [{ id: 'a', text: one, units: 2 }] }, deps).promise;
  assert.deepEqual(out.items, [{ id: 'a', text: one, fallback: true }]);
  assert.equal(g.calls.length, 1, '沒有重送');
  assert.equal(sets.length, 0);
  assert.ok(!/pieceRetry/.test(infoOf(logs)), infoOf(logs));
});

// ---- 切句規則的第二輪獨立審查：還會切在句中的地方（寧可少切）----
// 只有一句（或句子都在引號／括號裡）→ 用小上限也只有一片
const ONE_SENTENCE = [
  // 1. 英文引述：!? 後面接小寫字
  '"Are you sure?" she asked, looking at him.',
  '"Stop!" he shouted across the room.',
  '“Are you sure?” she asked, looking at him.',
  '“Stop!” he shouted across the room.',
  'Jeopardy! is an American game show created by Merv Griffin.',
  // 3. 收尾引號後面接開頭括號／開頭引號
  '新海誠は映画『君の名は。』（2016年）や<a i=1>『天気の子』</a>（2019年）などの作品で知られる。',
  '彼女は映画『けいおん！』（2011年）に出演した声優である。',
  '彼は「行くの？」「行かないの？」と繰り返し尋ねた。',
  // 4. 引號／括號裡的句末標點；えっ！？と、モーニング娘。の
  '彼は低い声で「え？なんで？」と<a i=1>何度も</a>聞き返し、困った顔をした。',
  '東京（旧称は江戸。現在の首都）は日本最大の都市である。',
  '他說：「我不去。你自己去吧。」然後就離開了房間。',
  'アニメ「ラブライブ！サンシャイン!!」の主題歌を担当した。',
  'えっ！？と驚いて、彼は立ち上がった。',
  'モーニング娘。のメンバーとして活動を始めた。',
  // 5. 英文句號：月份、首字大寫的短縮寫、Op./No.、figs./ch./sec.、fl./lit.、德文序數、俄文縮寫
  'The attack on Oct. 7 killed many people.',
  'He met Gov. Gavin Newsom and Sen. Bernie Sanders in Sacramento.',
  'Piano Sonata Op. 27 No. 2 is popular.',
  'See figs. 3 and 4, ch. 2, sec. 5 for details.',
  "The poet (fl. 1200) wrote it; lit. 'big kettle' in Latin.",
  'Im 19. Jahrhundert wurde der Kessel erfunden.',
  'Am 3. Oktober 1990 wurde Deutschland wiedervereinigt, siehe Nr. 5 dort.',
  'А. С. Пушкин родился в 1799 г. в Москве, т. е. в России.',
  // 6. 刪節號、編號
  'I... I do not know what to say.',
  'Well... I never thought of that before.',
  'Step 1. Open the box and remove it.',
  // 7. 縮寫的字在單位裡、句號在外面
  'Troops from the <a i=1>U.S</a>. Army and <a i=2>Dr</a>. Smith arrived.',
  // 8. 引用編號在收尾引號前面
  '彼は「それは事実だ。<a i=1>[1]</a>」と述べたという。',
];

test('Google 切句（第二輪）：英文引述、收尾引號接括號、引號括號內、縮寫／序數／刪節號、單位裡的縮寫、引號前的引用編號 → 不在句中切', () => {
  for (const s of ONE_SENTENCE) {
    const ps = splitHtmlSentences(s, 10);
    propsOk(s, ps);
    assert.equal(ps.length, 1, `只有一片：${JSON.stringify(ps.map((x) => x.text))}`);
  }
});

test('Google 切句（第二輪）：沒有字母的單位（年份、數字）不是引用編號 → 不併進前一句，留在下一句開頭', () => {
  for (const s of [
    '初代は1998年に発表されている。<a i=1>2020</a>年には改良された続編が登場し、人気を集めた。',
    '参加者は増え続けた。<a i=1>100</a>人以上が集まったという。',
  ]) {
    const ps = splitHtmlSentences(s, 10);
    propsOk(s, ps);
    assert.ok(ps.length >= 2, `切得出兩片：${JSON.stringify(ps.map((x) => x.text))}`);
    assert.ok(ps.every((p) => !p.text.endsWith('</a>')) && ps[1].text.startsWith('<a i=1>'), `數字留在下一句開頭：${JSON.stringify(ps.map((x) => x.text))}`);
  }
});

test('Google 切句（第二輪）：正面對照——一般的句界照切（中文、英文、句號前是一般連結）', () => {
  const cases = [
    ['這是第一句。這是第二句。這是第三句。', 8, 3],
    ['第一句結束了。　第二句開始了。', 8, 2],
    ['First sentence ends here. Second sentence starts now. Third one follows.', 30, 3],
    ['Kettles are often made of <a i=3>copper</a>. They are common.', 20, 2],
  ];
  for (const [s, max, n] of cases) {
    const ps = splitHtmlSentences(s, max);
    propsOk(s, ps);
    assert.equal(ps.length, n, JSON.stringify(ps.map((x) => x.text)));
  }
  assert.equal(splitHtmlSentences('Kettles are often made of <a i=3>copper</a>. They are common.', 20)[0].text, 'Kettles are often made of <a i=3>copper</a>.');
});

// ---- 驗收修正：中日文緊貼的縮寫、!? 後接括號／引述、直引號與 «»、„“、撇號、全形半形括號、短數字、德俄縮寫 ----
const ONE_SENTENCE_3 = [
  // 1. 縮寫緊貼在漢字、假名後面
  '他是Dr. Smith的學生，後來成為教授。',
  '彼はプロデューサーのDr. Dreと共作したアルバムを発表した。',
  '這首歌由Mr. Children演唱並收錄於專輯中。',
  '球隊對陣St. Louis Cardinals時落敗。',
  '美國總統喬治W. 布希於2001年就任。',
  '人気バンドMr. Childrenの曲である。',
  // 2. 半形 !? 後面接開頭括號；併入收尾引號後不是整段結尾
  'Airplane! (1980) is an American parody film.',
  'Their film "Help!" (1965) was a big hit.',
  'Who Wants to Be a Millionaire? (often shortened) is a game show.',
  'Who Wants to Be a Millionaire?（often shortened）is a game show.',
  '"Are you sure?" Mary asked, looking at him.',
  '“Stop!” John shouted across the room.',
  // 3. 引號深度：直雙引號、撇號、全形半形括號互通、表情的 (
  '"I was wrong. It was a mistake," he said.',
  '‘I don’t know. Maybe later,’ she said quietly.',
  'In the ‘90s he wrote (see the note. It is long） many books.',
  'Tokyo（formerly Edo. Now the capital) is the largest city.',
  'He smiled :( and then said (quietly. Very quietly) goodbye.',
  'Er sagte «Ich gehe. Du bleibst» und ging hinaus.',
  'Er sagte „Ich gehe. Du bleibst“ und ging hinaus.',
  // 5. 德文、俄文、英文縮寫
  'Der sog. Kessel wurde 1900 erfunden.',
  'Московский университет им. Ломоносова основан в 1755 году.',
  'Los Angeles, Calif. Mayor Karen Bass spoke.',
];

test('Google 切句（驗收修正）：中日文緊貼的縮寫、!? 後接括號或收尾引號、直引號／«»／„“ 內、撇號、全形半形括號互通、德俄縮寫 → 不在句中切', () => {
  const bad = [];
  for (const s of ONE_SENTENCE_3) {
    const ps = splitHtmlSentences(s, 10);
    propsOk(s, ps);
    if (ps.length !== 1) bad.push(ps.map((x) => x.text));
  }
  assert.deepEqual(bad, [], `只有一片：${JSON.stringify(bad)}`);
  // 直引號內不切；引號關上後照切
  const q = 'He said: "I will not go. You go yourself." Then he left the room.';
  const pq = splitHtmlSentences(q, 10);
  propsOk(q, pq);
  noCutIn(q, pq, '"I will not go. You go yourself."');
  assert.ok(junctions(pq).includes(q.indexOf('Then')), `引號關上後切：${JSON.stringify(pq.map((x) => x.text))}`);
});

test('Google 切句（驗收修正）：正面對照——年份結尾、中文、日文、維基引用編號、„“ 與直引號關上之後照切', () => {
  const cases = [
    ['The company was founded in 1998. It became public in 2004. The headquarters moved to Boston later.', 30, 3],
    ['這是第一句。這是第二句。這是第三句。', 8, 3],
    ['これは一つ目の文です。これは二つ目の文です。これは三つ目の文です。', 10, 3],
    ['Er nannte es „schön“. Das war alles. Mehr sagte er nicht.', 15, 3],
    ['He said "yes". Then he left. She stayed home.', 15, 3],
    // 不計深度的：‘ 後接數字、表情 :(；全形半形括號互通（括號關上後照切）
    ['In the ‘90s he wrote books. Then he stopped.', 15, 2],
    ['He was sad :( today. Then he left.', 15, 2],
    ['Tokyo（formerly Edo) is big. It is old.', 15, 2],
    ['Tokyo (formerly Edo）is big. It is old.', 15, 2],
  ];
  for (const [s, max, n] of cases) {
    const ps = splitHtmlSentences(s, max);
    propsOk(s, ps);
    assert.equal(ps.length, n, JSON.stringify(ps.map((x) => x.text)));
  }
  const wiki = [1, 2, 3, 4].map((k) => `Sentence ${k} is about kettles and their history.<a i=${k + 1} translate="no">[${k}]</a>`).join(' ');
  const pw = splitHtmlSentences(wiki, 60);
  propsOk(wiki, pw);
  assert.equal(pw.length, 4, JSON.stringify(pw.map((x) => x.text)));
  assert.ok(pw.every((p) => p.text.endsWith('</a>')));
});
