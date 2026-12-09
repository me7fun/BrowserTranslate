'use strict';

// 網頁翻譯：擋下「模型繞圈重複」的譯文（plans/imt-lite-loop-check.md）
// 真實案例：英文維基 Kettle 字源段，Google（html 模式）把同一句重複 7 次、標記都還在 → 結構檢查看不出來

const test = require('node:test');
const assert = require('node:assert/strict');

const { translateWebpage, paragraphKey, inlineOk, marksOk, loopTimes, loopsBadly, validateEditedText, MAX_ITEM_CHARS } = require('../webpage');
const { TaskQueue } = require('../queue');
const { TranslationHistory } = require('../history');
const { defaultConfig, deepMerge } = require('../config');

const M = (n, s) => `⟦${n}⟧${s}⟦/${n}⟧`;
const toTag = (t) => t.replace(/⟦(\d+)⟧/g, '<a i=$1>').replace(/⟦\/\d+⟧/g, '</a>');

const KETTLE_SRC = `The word ${M(1, 'kettle')} originates from ${M(2, 'Old Norse')} ${M(3, 'ketill')}, "cauldron". The ${M(4, 'Old English')} spelling was ${M(5, 'cetel')} with initial ${M(6, 'che-')} [tʃ] like 'cherry', Middle English (and dialectal) was ${M(7, 'chetel')}, both come (together with German ${M(8, 'Kessel')} "cauldron") ultimately from Germanic ${M(9, '*katilaz')}, that was borrowed from Latin ${M(10, 'catillus')}, diminutive form of ${M(11, 'catinus')} "deep vessel for serving or cooking food",${M(12, '[1]')} which in various contexts is translated as "bowl", "deep dish", or "funnel".`;
// Google 實際回來的內容（換回 ⟦k⟧ 之後）
const KETTLE_LOOP = `${M(1, '水壺')}一詞源自${M(2, '古挪威語')}${M(3, 'ketill')} ，意為「大鍋」。${M(4, '古英語')}拼字是${M(5, 'cetel')} ，首字母${M(6, 'che-')} [tʃ] 就像“櫻桃”，中古英語（和方言）是${M(7, 'chetel')} ，首字母che- [tʃ] 就像“櫻桃”，中古英語（和方言）是${M(10, 'chetel')} ，首字母che- [tʃ] 就像“櫻桃”，中古${M(8, '英語')}（和方言）是chetel ，首字母che- [tʃ] 就像“櫻桃”，中古英語（和方言${M(12, '）')}是${M(9, 'chetel')} ，首字母che- [tʃ] 就像“${M(11, '櫻桃')}”，中古英語（和方言）是chetel ，首字母che- [tʃ] 就像“櫻桃”，中古英語（和方言）是chetel ，首字母che- [tʃ] 就像“櫻桃”，中古英語（和方言）是chetel ，兩者最終都來自日耳曼語*katilaz ，它藉用自拉丁語catillus ，catinus的小型形式“用於盛放或烹飪食物的深容器”，[1]在各種情況下被深放為“碗中”，“漏斗”。`;
const KETTLE_GOOD = `${M(1, '水壺')}一詞源自${M(2, '古諾斯語')}的 ${M(3, 'ketill')}，意為「大鍋」。${M(4, '古英語')}拼作 ${M(5, 'cetel')}，字首 ${M(6, 'che-')} [tʃ] 的發音像 cherry，中古英語（及方言）作 ${M(7, 'chetel')}，兩者（連同德語的 ${M(8, 'Kessel')}「大鍋」）最終都來自日耳曼語 ${M(9, '*katilaz')}，借自拉丁語 ${M(10, 'catillus')}，是 ${M(11, 'catinus')}「盛裝或烹煮食物的深容器」的指小形式，${M(12, '[1]')}在不同語境下譯為「碗」、「深盤」或「漏斗」。`;

function makeDeps(overrides = {}) {
  const settings = Object.freeze(deepMerge({ ...defaultConfig(), token: 't'.repeat(64) }, { models: { webpage: 'google' } }));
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
    ...overrides,
  };
  return { deps, store, sets, logs };
}
const googleKey = (text, units) => paragraphKey({ model: 'google', targetLang: 'zh-TW', text, units });

test('loopTimes：同一段字（至少 8 個字、含字母）連續出現幾份；標記與空白不算字；分隔線不算；沒有重複回 1', () => {
  const unit = '這一句話一直重複，';   // 9 個字
  assert.equal(loopTimes('一般的句子，沒有任何重複的地方。The quick brown fox jumps over the lazy dog.'), 1);
  assert.equal(loopTimes(`開頭${unit.repeat(3)}結尾`), 3);
  assert.equal(loopTimes(`開頭${unit.repeat(7)}結尾`), 7);
  assert.equal(loopTimes(`開頭${unit.repeat(2)}結尾`), 2);
  assert.equal(loopTimes('一二三四五六七'.repeat(5)), 2, '7 個字的一段不算（看成 14 個字的一段，只有 2 份）');
  assert.equal(loopTimes('一二三四五六七'.repeat(5), 2), 5, '門檻放寬到 2 個字就算 5 份');
  assert.equal(loopTimes(`${'-'.repeat(200)} 分隔線 ${'……'.repeat(60)}`), 1, '沒有字母的一段不算');
  assert.equal(loopTimes(`這一句 ${M(1, '話一直')} 重複，這一句話 一直重複，${M(2, '這一句話一直重複，')}`), 3, '中間夾標記與空白不影響');
  assert.equal(loopTimes(undefined), 1);
  assert.equal(loopTimes(KETTLE_SRC, 2), 1);
  assert.ok(loopTimes(KETTLE_LOOP) >= 3);
  assert.equal(loopTimes(KETTLE_GOOD), 1);
});

test('loopsBadly：譯文連續 3 份以上、而且比原文自己重複的份數多才算；原文本來就重複的照翻不擋', () => {
  const zh = '你好，很高興認識你。';
  assert.equal(loopsBadly('Hello, nice to meet you.', zh.repeat(3)), true, '原文沒有重複、譯文三連');
  assert.equal(loopsBadly('Hello, nice to meet you.', zh.repeat(2)), false, '兩份不算');
  assert.equal(loopsBadly('hello hello hello', zh.repeat(3)), false, '原文短詞三連、譯文變長後跨過 8 字門檻：照翻，不擋');
  assert.equal(loopsBadly('hello hello hello', zh.repeat(12)), true, '原文 3 份、譯文變 12 份：擋');
  assert.equal(loopsBadly('No, no, no. This is a different sentence about kettles and teapots.', `不不不。${'這是關於水壺的句子，'.repeat(7)}`), true, '原文別處的重複不能替不相干的繞圈開脫（份數比原文多）');
  assert.equal(loopsBadly('Row, row, row your boat, gently down the stream.', '划、划、划你的船，輕輕順流而下。'), false);
  assert.equal(loopsBadly(KETTLE_SRC, KETTLE_LOOP), true);
  assert.equal(loopsBadly(KETTLE_SRC, KETTLE_GOOD), false);
});

test('loopsBadly（Codex 審 diff）：原文三連只差在標點或大小寫、譯文寫成一模一樣的三句 → 照翻不擋；真的多出來的重複照擋；inlineOk／marksOk 一致', () => {
  const src = 'Merci beaucoup ! Merci beaucoup ! Merci beaucoup.';
  const en = 'Thank you very much! ';
  assert.equal(loopTimes(src, 2), 2, '照原樣數只有兩份（最後一句的標點不同）');
  assert.equal(loopsBadly(src, en.repeat(3)), false);
  assert.equal(loopsBadly('THANK YOU. Thank you! thank you?', '非常感謝你的幫忙。'.repeat(3)), false, '大小寫不同也算同一句');
  assert.equal(loopsBadly(src, en.repeat(9)), true, '原文 3 份、譯文 9 份：擋');
  assert.equal(loopsBadly('Merci beaucoup pour le thé.', en.repeat(3)), true, '原文沒有重複：擋');
  // 每一句各在一對標記裡
  const M = (k, s) => `⟦${k}⟧${s}⟦/${k}⟧`;
  const msrc = `${M(1, 'Merci beaucoup !')} ${M(2, 'Merci beaucoup !')} ${M(3, 'Merci beaucoup.')}`;
  const mout = `${M(1, 'Thank you very much!')} ${M(2, 'Thank you very much!')} ${M(3, 'Thank you very much!')}`;
  assert.equal(inlineOk(msrc, mout, 3), true);
  assert.equal(marksOk(msrc, mout, 3), true);
});

test('inlineOk／marksOk：真實的 Kettle 繞圈輸出（12 對標記都在）→ 不合格；正常譯文照舊合格', () => {
  assert.equal(inlineOk(KETTLE_SRC, KETTLE_LOOP, 12), false);
  assert.equal(inlineOk(KETTLE_SRC, KETTLE_GOOD, 12), true);
  const src = `${M(1, 'Read the ')}${M(2, 'manual first.')}`;
  assert.equal(marksOk(src, `${M(1, '先讀')}${M(2, '說明書。')}`, 2), true);
  assert.equal(marksOk(src, `${M(1, '先讀')}${M(2, `說明書。${'請先閱讀說明書，'.repeat(5)}`)}`, 2), false);
});

test('Google 路徑：回來的是繞圈譯文 → 那段 fallback、不寫快取、log 記 inlineFail；同批其他段照常', async () => {
  const google = { translateBatch: async (texts, opts) => texts.map((t) => (opts.format === 'html' ? toTag(KETTLE_LOOP) : `譯:${t}`)) };
  const { deps, sets, logs } = makeDeps({ google });
  const out = await translateWebpage({ items: [{ id: 'a', text: KETTLE_SRC, units: 12 }, { id: 'b', text: 'Plain' }] }, deps).promise;
  assert.deepEqual(out.items, [{ id: 'a', text: KETTLE_SRC, fallback: true }, { id: 'b', text: '譯:Plain' }]);
  assert.ok(!sets.some((s) => s.k === googleKey(KETTLE_SRC, 12)), '繞圈的譯文不寫快取');
  assert.ok(logs.info.some((l) => /model=google/.test(l) && /fallback=1/.test(l) && /inlineFail=1/.test(l)));
});

test('快取：以前存進去的繞圈譯文當作沒有快取 → 重翻，合格的寫回去蓋掉', async () => {
  let calls = 0;
  const google = { translateBatch: async (texts) => { calls += 1; return texts.map(() => toTag(KETTLE_GOOD)); } };
  const { deps, store } = makeDeps({ google });
  store.set(googleKey(KETTLE_SRC, 12), KETTLE_LOOP);
  const out = await translateWebpage({ items: [{ id: 'a', text: KETTLE_SRC, units: 12 }] }, deps).promise;
  assert.equal(calls, 1);
  assert.equal(out.items[0].inline, true);
  assert.equal(inlineOk(KETTLE_SRC, out.items[0].text, 12), true);
  assert.equal(loopTimes(store.get(googleKey(KETTLE_SRC, 12))), 1, '快取已換成合格的');
});

test('快取編輯：繞圈的譯文給專屬訊息（不是「標記不完整」），訊息不回填送出的文字', () => {
  const msg = validateEditedText({ text: KETTLE_SRC, targetLang: 'zh-TW', units: 12 }, KETTLE_LOOP);
  assert.match(msg, /連續重複了三次以上/);
  assert.ok(!msg.includes('櫻桃'));
  assert.equal(validateEditedText({ text: KETTLE_SRC, targetLang: 'zh-TW', units: 12 }, KETTLE_GOOD), null);
  const src = { text: `${M(1, 'Read the ')}${M(2, 'manual first.')}`, targetLang: 'zh-TW', marks: 2 };
  assert.match(validateEditedText(src, `${M(1, '先讀')}${M(2, `說明書。${'請先閱讀說明書，'.repeat(5)}`)}`), /連續重複了三次以上/);
});

test('效能：最長的輸入（MAX_ITEM_CHARS × 4 個字、沒有重複）也在時限內跑完', () => {
  let seed = 12345;
  const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed; };
  const text = Array.from({ length: MAX_ITEM_CHARS * 4 }, () => String.fromCharCode(0x4e00 + (rnd() % 3000))).join('');
  const t0 = Date.now();
  assert.equal(loopTimes(text), 1);
  assert.equal(loopsBadly('source', text), false);
  const ms = Date.now() - t0;
  assert.ok(ms < 1500, `花了 ${ms} ms`);
});
