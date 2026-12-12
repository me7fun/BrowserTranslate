'use strict';
// google-text.js（各功能共用的 Google 純文字翻譯層，plans/yakuru-google-all-tasks.md 步驟 1）：替身 translateBatch，不連網
const test = require('node:test');
const assert = require('node:assert/strict');

const { translatePlain, GOOGLE_PUBLIC, sameLanguage } = require('../google-text');

// 替身：記下每次呼叫；respond(texts, opts, n) 決定回什麼（回 Error 就丟出）
function fakeGoogle(respond) {
  const calls = [];
  return {
    calls,
    translateBatch: async (texts, opts) => {
      calls.push({ texts: texts.slice(), opts: { ...opts } });
      const r = await respond(texts, opts, calls.length);
      if (r instanceof Error) throw r;
      return r;
    },
  };
}
const err = (code) => Object.assign(new Error(code), { code });
const OPT = { targetLang: 'ja', timeoutMs: 5000 };

test('沒有 ⟦⟧ 的段走 html（toHtml 跳脫 & < > 與換行）、結果過 fromHtml 解回；含 ⟦ 或 ⟧ 的段走 text、結果原樣用；兩組依序送', async () => {
  let inflight = 0;
  let maxInflight = 0;
  const g = fakeGoogle(async (texts, opts) => {
    inflight += 1;
    maxInflight = Math.max(maxInflight, inflight);
    await new Promise((r) => setTimeout(r, 5));
    inflight -= 1;
    return texts.map((t) => (opts.format === 'html' ? `訳:${t}` : `訳:${t}`));
  });
  const out = await translatePlain(g, ['A & B < C > D', 'line1\nline2', 'keep ⟦1⟧ and <x> & y'], OPT);
  assert.equal(g.calls.length, 2);
  assert.equal(g.calls[0].opts.format, 'html');
  assert.deepEqual(g.calls[0].texts, ['A &amp; B &lt; C &gt; D', 'line1<br>line2']);
  assert.equal(g.calls[1].opts.format, 'text');
  assert.deepEqual(g.calls[1].texts, ['keep ⟦1⟧ and <x> & y']);
  assert.deepEqual(out, ['訳:A & B < C > D', '訳:line1\nline2', '訳:keep ⟦1⟧ and <x> & y'], 'html 那組解碼、換行還原；text 那組不過 fromHtml，符號都在');
  assert.equal(maxInflight, 1, '兩組不同時送');
});

test('空白的位置不送、回 null；全部空白時不呼叫 Google；Google 回空白或 html 解不回來 → null', async () => {
  const g = fakeGoogle((texts) => texts.map((t) => (t === 'b' ? '   ' : t === 'c' ? '<b>壞</b>' : `x${t}`)));
  assert.deepEqual(await translatePlain(g, ['a', '  ', '', 'b', 'c'], OPT), ['xa', null, null, null, null]);
  assert.deepEqual(g.calls[0].texts, ['a', 'b', 'c']);
  const g2 = fakeGoogle(() => { throw new Error('不該呼叫'); });
  assert.deepEqual(await translatePlain(g2, [' ', ''], OPT), [null, null]);
  assert.equal(g2.calls.length, 0);
});

test('目標 zh-TW：含簡體字的段再送一次 sl=zh-CN（格式同原請求），結果換上去；不含簡體的不送', async () => {
  const g = fakeGoogle((texts, opts) => {
    if (opts.sourceLang === 'zh-CN') return texts.map(() => '這個問題');
    return texts.map((t) => (t === 'q' ? '这个问题' : '沒問題'));
  });
  const out = await translatePlain(g, ['q', 'r'], { targetLang: 'zh-TW', timeoutMs: 5000 });
  assert.deepEqual(out, ['這個問題', '沒問題']);
  assert.equal(g.calls.length, 2);
  assert.deepEqual(g.calls[1].texts, ['这个问题']);
  assert.equal(g.calls[1].opts.sourceLang, 'zh-CN');
  assert.equal(g.calls[1].opts.targetLang, 'zh-TW');
  assert.equal(g.calls[1].opts.format, 'html');
});

test('簡轉繁失敗（Google 錯誤、回空白）→ 保留原譯文；取消、關機往外丟', async () => {
  for (const bad of [err('GOOGLE_UNAVAILABLE'), err('TIMEOUT'), ['  ']]) {
    const g = fakeGoogle((texts, opts) => (opts.sourceLang === 'zh-CN' ? bad : ['这个']));
    assert.deepEqual(await translatePlain(g, ['q'], { targetLang: 'zh-TW', timeoutMs: 5000 }), ['这个']);
  }
  for (const code of ['CANCELLED', 'SHUTTING_DOWN']) {
    const g = fakeGoogle((texts, opts) => (opts.sourceLang === 'zh-CN' ? err(code) : ['这个']));
    await assert.rejects(translatePlain(g, ['q'], { targetLang: 'zh-TW', timeoutMs: 5000 }), (e) => e.code === code);
  }
});

test('目標 zh-TW、同一批有一般文字與含 ⟦⟧ 的文字：簡轉繁拖到超過時限（丟 TIMEOUT）→ text 那組照樣送出，兩組的主譯文都保留、整批不失敗', async () => {
  const g = fakeGoogle(async (texts, opts) => {
    if (opts.sourceLang === 'zh-CN') {
      await new Promise((r) => setTimeout(r, opts.timeoutMs + 30));   // 用掉剩下的全部時限
      return err('TIMEOUT');
    }
    return texts.map((t) => (opts.format === 'html' ? '这个问题' : `譯:${t}`));
  });
  const out = await translatePlain(g, ['plain text', 'keep ⟦1⟧ here'], { targetLang: 'zh-TW', timeoutMs: 150 });
  assert.deepEqual(g.calls.map((c) => [c.opts.format, c.opts.sourceLang || null]), [['html', null], ['text', null], ['html', 'zh-CN']],
    '兩組的主翻譯先送完，簡轉繁放最後');
  assert.deepEqual(out, ['这个问题', '譯:keep ⟦1⟧ here'], '簡轉繁逾時：保留原譯文');
});

test('目標 zh-TW：兩組都有簡體 → 主翻譯都做完後各組依格式再轉一輪（html 那組 toHtml、text 那組原樣）；一組轉換失敗不影響另一組', async () => {
  const g = fakeGoogle((texts, opts) => {
    if (opts.sourceLang === 'zh-CN') return opts.format === 'html' ? err('GOOGLE_UNAVAILABLE') : texts.map(() => '這個 ⟦1⟧');
    return texts.map(() => (opts.format === 'html' ? '这个' : '这个 ⟦1⟧'));
  });
  const out = await translatePlain(g, ['a', 'b ⟦1⟧'], { targetLang: 'zh-TW', timeoutMs: 5000 });
  assert.deepEqual(g.calls.map((c) => [c.opts.format, c.opts.sourceLang || null]), [['html', null], ['text', null], ['html', 'zh-CN'], ['text', 'zh-CN']]);
  assert.deepEqual(g.calls[3].texts, ['这个 ⟦1⟧']);
  assert.deepEqual(out, ['这个', '這個 ⟦1⟧']);
});

test('錯誤原樣往外丟（GOOGLE_*、TIMEOUT、CANCELLED、SHUTTING_DOWN）；沒有 Google 替身 → GOOGLE_UNAVAILABLE', async () => {
  for (const code of ['GOOGLE_UNAVAILABLE', 'GOOGLE_RATE_LIMITED', 'GOOGLE_BAD_RESPONSE', 'TIMEOUT', 'CANCELLED', 'SHUTTING_DOWN']) {
    const g = fakeGoogle(() => err(code));
    await assert.rejects(translatePlain(g, ['a'], OPT), (e) => e.code === code, code);
  }
  await assert.rejects(translatePlain(null, ['a'], OPT), (e) => e.code === 'GOOGLE_UNAVAILABLE');
});

test('urgent 與 signal、stats 帶到 translateBatch；不帶 urgent 時不出現這個鍵', async () => {
  const g = fakeGoogle((texts) => texts.map((t) => `x${t}`));
  const ctl = new AbortController();
  const stats = { pa: 0, free: 0, fallbacks: 0 };
  await translatePlain(g, ['a'], { ...OPT, urgent: true, signal: ctl.signal, stats });
  assert.equal(g.calls[0].opts.urgent, true);
  assert.equal(g.calls[0].opts.signal, ctl.signal);
  assert.equal(g.calls[0].opts.stats, stats);
  assert.ok(g.calls[0].opts.timeoutMs > 0 && g.calls[0].opts.timeoutMs <= 5000);
  await translatePlain(g, ['b'], OPT);
  assert.equal('urgent' in g.calls[1].opts, false);
});

test('GOOGLE_PUBLIC 三個碼與狀態；sameLanguage 比語言主碼', () => {
  assert.deepEqual(Object.keys(GOOGLE_PUBLIC).sort(), ['GOOGLE_BAD_RESPONSE', 'GOOGLE_RATE_LIMITED', 'GOOGLE_UNAVAILABLE']);
  assert.equal(GOOGLE_PUBLIC.GOOGLE_RATE_LIMITED[0], 503);
  assert.equal(GOOGLE_PUBLIC.GOOGLE_UNAVAILABLE[0], 502);
  assert.equal(sameLanguage('zh', 'zh-TW'), true);
  assert.equal(sameLanguage('EN', 'en'), true);
  assert.equal(sameLanguage('ja', 'en'), false);
  assert.equal(sameLanguage(null, 'en'), false);
});

test('網頁翻譯的錯誤表沿用 GOOGLE_PUBLIC（內容逐字相同）；live-plamo 的 sameLanguage 就是這一份', () => {
  const { PUBLIC_ERRORS } = require('../webpage');
  for (const [k, v] of Object.entries(GOOGLE_PUBLIC)) assert.deepEqual(PUBLIC_ERRORS[k], v);
  assert.equal(require('../live-plamo').sameLanguage, sameLanguage);
});
