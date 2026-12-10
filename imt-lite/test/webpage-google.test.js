'use strict';
// 網頁翻譯的 Google 引擎路徑（plans/imt-lite-google.md）：替身 deps.google，不連網
const test = require('node:test');
const assert = require('node:assert/strict');

const { translateWebpage, paragraphKey } = require('../webpage');
const { TaskQueue } = require('../queue');
const { TranslationHistory } = require('../history');
const { defaultConfig, validateSettings } = require('../config');
const { toHtml } = require('../google-html');

const M = (n, s) => `⟦${n}⟧${s}⟦/${n}⟧`;

function makeDeps({ google, models = {}, settingsPatch = {} } = {}) {
  const base = defaultConfig();
  const settings = Object.freeze({ ...base, token: 't'.repeat(64), models: { ...base.models, webpage: 'google', ...models }, ...settingsPatch });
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

const H = (n, s) => `<a i=${n}>${s}</a>`;

test('Google：帶標記的段落用 html 送（⟦k⟧ → <a i=k>）；標記合格寫快取；不合格（例如依語序重排）→ fallback、不寫快取、log 記 markFail', async () => {
  const src = `${M(1, 'red car')} ${M(2, 'of my friend')}`;
  const seen = [];
  const google = { translateBatch: async (texts, opts) => { seen.push({ texts, format: opts.format }); return texts.map((t) => (t === toHtml(src) ? `${H(2, '我朋友')}的${H(1, '紅車')}` : `${H(1, '紅車')}和${H(2, '朋友')}`)); } };
  const { deps, sets, logs } = makeDeps({ google });
  const ok = `${M(1, 'red car')} ${M(2, 'and friend')}`;
  const out = await translateWebpage({ targetLang: 'zh-TW', items: [{ id: 'a', text: src, marks: 2 }, { id: 'b', text: ok, marks: 2 }] }, deps).promise;
  assert.deepEqual(seen, [{ texts: [toHtml(src), toHtml(ok)], format: 'html' }]);
  assert.deepEqual(out.items[0], { id: 'a', text: src, fallback: true });
  assert.deepEqual(out.items[1], { id: 'b', text: `${M(1, '紅車')}和${M(2, '朋友')}` });
  assert.equal(sets.length, 1, '只寫合格的那段');
  assert.ok(logs.info.some((l) => / fallback=1 markFail=1 /.test(l)));
});

test('Google：units 段 html 回來重排 → inline:true；不合格（少一對）→ fallback、log 記 inlineFail；html 看不懂 → fallback', async () => {
  const src = `${M(1, 'Le Mans')} with ${M(2, 'disc brakes')}`;
  const src2 = `${M(1, 'Tokyo')} and ${M(2, 'Kyoto')}`;
  const src3 = `${M(1, 'A')} or ${M(2, 'B')}`;
  const google = { translateBatch: async (texts) => texts.map((t) => (t === toHtml(src) ? `配備${H(2, '碟煞')}的${H(1, '勒芒')}` : t === toHtml(src2) ? `${H(1, '東京')}與京都` : `<b>${H(1, '甲')}</b>${H(2, '乙')}`)) };
  const { deps, sets, logs } = makeDeps({ google });
  const out = await translateWebpage({ targetLang: 'zh-TW', items: [{ id: 'a', text: src, units: 2 }, { id: 'b', text: src2, units: 2 }, { id: 'c', text: src3, units: 2 }] }, deps).promise;
  assert.deepEqual(out.items, [
    { id: 'a', text: `配備${M(2, '碟煞')}的${M(1, '勒芒')}`, inline: true },
    { id: 'b', text: src2, fallback: true },
    { id: 'c', text: src3, fallback: true },
  ]);
  assert.equal(sets.length, 1);
  assert.ok(logs.info.some((l) => / fallback=2 inlineFail=1 /.test(l)));
});

test('Google：純文字段落也用 html 送（跳脫 & < >、換行 → <br>），和帶標記的段同一個請求；段落裡本來就有 ⟦ ⟧ 字元的純文字照舊用文字模式另送；一個失敗時另一個的結果照樣寫快取、整批失敗', async () => {
  const src = `${M(1, 'x & y')} <b> ${M(2, 'z')}`;
  const seen = [];
  const google = { translateBatch: async (texts, opts) => {
    seen.push({ texts, format: opts.format, apiKey: opts.apiKey });
    if (opts.format === 'html') throw Object.assign(new Error('x'), { code: 'GOOGLE_UNAVAILABLE', partial: [] });
    return texts.map((t) => `譯:${t}`);
  } };
  const { deps, sets } = makeDeps({ google });
  await assert.rejects(translateWebpage({ targetLang: 'zh-TW', items: [{ id: 'a', text: 'A & B\nC' }, { id: 'b', text: src, units: 2 }, { id: 'c', text: 'Use ⟦x⟧ here' }] }, deps).promise, (e) => e.code === 'GOOGLE_UNAVAILABLE');
  assert.equal(seen.length, 2);
  const text = seen.find((c) => c.format === 'text');
  const html = seen.find((c) => c.format === 'html');
  assert.deepEqual(html.texts, ['A &amp; B<br>C', '<a i=1>x &amp; y</a> &lt;b&gt; <a i=2>z</a>']);
  assert.deepEqual(text.texts, ['Use ⟦x⟧ here'], '本來就有 ⟦ ⟧ 的純文字：fromHtml 解不回來 → 文字模式');
  assert.ok(seen.every((c) => c.apiKey === undefined), '不再傳 apiKey');
  assert.equal(sets.length, 1, '文字模式那段已翻好、照樣寫快取');
});

test('Google：partial（html 塊翻到一半）也要拆標籤、驗證才寫快取', async () => {
  const s1 = `${M(1, 'One')} two ${M(2, 'Five')}`;
  const s2 = `${M(1, 'Three')} four ${M(2, 'Six')}`;
  const google = { translateBatch: async () => { throw Object.assign(new Error('x'), { code: 'TIMEOUT', partial: [`${H(1, '一')}二${H(2, '五')}`, undefined] }); } };
  const { deps, sets } = makeDeps({ google });
  await assert.rejects(translateWebpage({ targetLang: 'zh-TW', items: [{ id: 'a', text: s1, units: 2 }, { id: 'b', text: s2, units: 2 }] }, deps).promise, (e) => e.code === 'TIMEOUT');
  assert.equal(sets.length, 1);
  assert.equal(sets[0].v.data.text, `${M(1, '一')}二${M(2, '五')}`);
});

test('Google：純文字段落走 html，換行用 <br> 保住、實體解回；設定裡殘留舊的 google.apiKey 也不讀、不傳、不進 log', async () => {
  const seen = [];
  const google = { translateBatch: async (texts, opts) => { seen.push({ texts, opts }); return texts.map((t) => t.replaceAll('Line', '行')); } };
  const { deps, logs } = makeDeps({ google, settingsPatch: { google: { apiKey: 'AIzaTESTKEY123' } } });
  const out = await translateWebpage({ targetLang: 'zh-TW', items: [{ id: 'a', text: 'Line1\nLine2 & x' }] }, deps).promise;
  assert.equal(seen.length, 1);
  assert.equal(seen[0].opts.format, 'html');
  assert.ok(!('apiKey' in seen[0].opts), '不再傳 apiKey');
  assert.deepEqual(seen[0].texts, ['Line1<br>Line2 &amp; x']);
  assert.deepEqual(out.items, [{ id: 'a', text: '行1\n行2 & x' }]);
  assert.ok(!logs.info.concat(logs.warn).join('\n').includes('AIzaTESTKEY123'));
});

test('Google：摘要行最後面記 ep=（pa／free／pa+free）與 epFallback=（有退回才記）；三處呼叫（主翻譯、簡轉繁、切片重送）共用一份統計；全部命中快取不記 ep=；失敗行也記', async () => {
  const infoLine = (logs) => logs.info.find((l) => /網頁翻譯 task=/.test(l)) || '';
  // 替身照真的 translator 的寫法累計 opts.stats
  const statsGoogle = (fn) => ({ translateBatch: async (texts, opts) => {
    assert.ok(opts.stats && typeof opts.stats === 'object', '每次呼叫都帶 stats');
    return fn(texts, opts, opts.stats);
  } });
  // 只走主端點
  let d = makeDeps({ google: statsGoogle((texts, opts, s) => { s.pa += 1; return texts.map((t) => `譯:${t}`); }) });
  await translateWebpage({ targetLang: 'zh-TW', items: [{ id: 'a', text: 'Hello' }] }, d.deps).promise;
  assert.match(infoLine(d.logs), / result=ok cached=false ep=pa$/);
  // 主翻譯退回一次＋簡轉繁走主端點：同一份統計
  d = makeDeps({ google: statsGoogle((texts, opts, s) => {
    if (opts.sourceLang === 'zh-CN') { s.pa += 1; return texts.map((t) => t.replace('这', '這')); }
    s.pa += 1; s.free += 1; s.fallbacks += 1;
    return texts.map(() => '这样');
  }) });
  await translateWebpage({ targetLang: 'zh-TW', items: [{ id: 'a', text: 'Hello' }] }, d.deps).promise;
  assert.match(infoLine(d.logs), / hant=1 .*result=ok cached=false ep=pa\+free epFallback=1$/);
  // 只走免費端點（主端點冷卻中）
  d = makeDeps({ google: statsGoogle((texts, opts, s) => { s.free += 1; return texts.map((t) => `譯:${t}`); }) });
  await translateWebpage({ targetLang: 'zh-TW', items: [{ id: 'a', text: 'Hello' }] }, d.deps).promise;
  assert.match(infoLine(d.logs), / cached=false ep=free$/);
  // 全部命中快取：不記 ep=
  await translateWebpage({ targetLang: 'zh-TW', items: [{ id: 'a', text: 'Hello' }] }, d.deps).promise;
  const cachedLine = d.logs.info.filter((l) => /網頁翻譯 task=/.test(l)).at(-1);
  assert.match(cachedLine, / cached=true$/);
  // 失敗行
  d = makeDeps({ google: statsGoogle((texts, opts, s) => { s.pa += 1; s.free += 1; s.fallbacks += 1; throw Object.assign(new Error('x'), { code: 'GOOGLE_UNAVAILABLE' }); }) });
  await assert.rejects(translateWebpage({ targetLang: 'zh-TW', items: [{ id: 'a', text: 'Hello' }] }, d.deps).promise);
  assert.match(infoLine(d.logs), / result=GOOGLE_UNAVAILABLE ep=pa\+free epFallback=1$/);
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

test('Google 目標 zh-TW：含簡體字的段再送一次（sourceLang zh-CN、格式與原請求相同——純文字也是 html）並以轉好的繁體寫快取；繁體段不送', async () => {
  const src = `${M(1, 'brake')} is ${M(2, 'here')}`;
  const seen = [];
  const google = { translateBatch: async (texts, opts) => {
    seen.push({ texts, opts });
    if (opts.sourceLang === 'zh-CN') return texts.map((t) => t.replace('这', '這').replace('刹车', '煞車'));
    return texts.map((t) => (t === 'Plain' ? '这是刹车' : t === 'Ok' ? '好的' : `${H(1, '刹车')}在${H(2, '这里')}`));
  } };
  const { deps, sets, logs } = makeDeps({ google });
  const out = await translateWebpage({ targetLang: 'zh-TW', items: [{ id: 'a', text: 'Plain' }, { id: 'b', text: 'Ok' }, { id: 'c', text: src, units: 2 }] }, deps).promise;
  assert.deepEqual(out.items, [{ id: 'a', text: '這是煞車' }, { id: 'b', text: '好的' }, { id: 'c', text: `${M(1, '煞車')}在${M(2, '這里')}`, inline: true }]);
  const conv = seen.filter((c) => c.opts.sourceLang === 'zh-CN');
  assert.equal(conv.length, 1, '純文字段和帶標記的段同一組、同一次轉換');
  assert.equal(conv[0].opts.format, 'html');
  assert.deepEqual(conv[0].texts, ['这是刹车', `${H(1, '刹车')}在${H(2, '这里')}`]);
  assert.ok(sets.some((s) => s.v.data.text === '這是煞車'));
  assert.ok(logs.info.some((l) => / hant=2 /.test(l)));
});

test('Google 簡體轉繁體失敗 → 保留原譯文、不讓請求失敗；目標 zh-CN 不轉', async () => {
  const google = { translateBatch: async (texts, opts) => {
    if (opts.sourceLang === 'zh-CN') throw Object.assign(new Error('x'), { code: 'GOOGLE_UNAVAILABLE' });
    return texts.map(() => '这是刹车');
  } };
  const { deps, logs } = makeDeps({ google });
  const out = await translateWebpage({ targetLang: 'zh-TW', items: [{ id: 'a', text: 'Plain' }] }, deps).promise;
  assert.deepEqual(out.items, [{ id: 'a', text: '这是刹车' }]);
  assert.ok(logs.warn.some((l) => /簡體轉繁體失敗/.test(l)));
  const seen = [];
  const g2 = { translateBatch: async (texts, opts) => { seen.push(opts); return texts.map(() => '这是刹车'); } };
  const d2 = makeDeps({ google: g2 });
  await translateWebpage({ targetLang: 'zh-CN', items: [{ id: 'a', text: 'Plain' }] }, d2.deps).promise;
  assert.equal(seen.length, 1);
});

test('Google 簡體轉繁體：第二次的結果要過和第一次同一套檢查才換——掉了標記／空白就留第一次的譯文（不退回原文、照樣寫快取）；log 記 hantFail（Codex 審 diff）', async () => {
  const src = `${M(1, 'brake')} is ${M(2, 'here')}`;
  const first = `${H(1, '刹车')}在${H(2, '这里')}`;
  const google = { translateBatch: async (texts, opts) => {
    if (opts.sourceLang === 'zh-CN') return texts.map((t) => (t === first ? '煞車在這裡' : t === '这是刹车' ? '   ' : t.replace('这', '這')));
    return texts.map((t) => (t === 'Plain' ? '这是刹车' : t === 'Other' ? '这样' : first));
  } };
  const { deps, sets, logs } = makeDeps({ google });
  const out = await translateWebpage({ targetLang: 'zh-TW', items: [{ id: 'a', text: 'Plain' }, { id: 'b', text: 'Other' }, { id: 'c', text: src, units: 2 }] }, deps).promise;
  assert.deepEqual(out.items, [
    { id: 'a', text: '这是刹车' },                                              // 第二次回空白：留第一次的
    { id: 'b', text: '這样' },                                                  // 第二次合格：換上去
    { id: 'c', text: `${M(1, '刹车')}在${M(2, '这里')}`, inline: true },        // 第二次掉了標記：留第一次的（本來合格）
  ]);
  assert.equal(sets.length, 3, '三段都寫快取（沒有任何一段因為轉換壞掉而退回原文）');
  assert.ok(logs.info.some((l) => / fallback=0 hant=1 hantFail=2 /.test(l)), logs.info.join('\n'));
});

// Google 的轉換偶爾只轉前半句（真機看過：轉換那一次回來的字串後半仍是簡體、檢查照過）→ 還有簡體而且和送進去的不同就再轉，最多共 3 輪
const convOnly = (seen) => seen.filter((c) => c.opts.sourceLang === 'zh-CN');
const infoLine = (logs) => logs.info.find((l) => /網頁翻譯 task=/.test(l)) || '';

test('Google 簡體轉繁體：轉一輪後還有簡體字 → 再轉一輪，轉完的才寫快取；log 記 hantAgain', async () => {
  const seen = [];
  const google = { translateBatch: async (texts, opts) => {
    seen.push({ texts, opts });
    if (opts.sourceLang !== 'zh-CN') return texts.map((t) => (t === 'Plain' ? '这是刹车' : '这样好'));
    return texts.map((t) => (t === '这是刹车' ? '這是刹车' : t === '這是刹车' ? '這是煞車' : t === '这样好' ? '這樣好' : t));
  } };
  const { deps, sets, logs } = makeDeps({ google });
  const out = await translateWebpage({ targetLang: 'zh-TW', items: [{ id: 'a', text: 'Plain' }, { id: 'b', text: 'Other' }] }, deps).promise;
  assert.deepEqual(out.items, [{ id: 'a', text: '這是煞車' }, { id: 'b', text: '這樣好' }]);
  const conv = convOnly(seen);
  assert.deepEqual(conv.map((c) => c.texts), [['这是刹车', '这样好'], ['這是刹车']], '第二輪只送還有簡體的那一段');
  assert.equal(conv[1].opts.format, 'html');
  assert.deepEqual(sets.map((s) => s.v.data.text).sort(), ['這是煞車', '這樣好'].sort());
  assert.match(infoLine(logs), / hant=2 hantAgain=1 durationMs=/, '轉了 2 段、其中 1 段多轉一輪、沒有轉完仍有簡體的');
});

test('Google 簡體轉繁體：再轉的結果和送進去的一樣就停；每輪都有變也最多共 3 輪；轉完仍有簡體 → log 記 hantLeft、譯文照樣回', async () => {
  // 第二輪沒變
  let seen = [];
  let google = { translateBatch: async (texts, opts) => {
    seen.push({ texts, opts });
    if (opts.sourceLang !== 'zh-CN') return texts.map(() => '这是刹车');
    return texts.map((t) => t.replace('这', '這'));
  } };
  let d = makeDeps({ google });
  let out = await translateWebpage({ targetLang: 'zh-TW', items: [{ id: 'a', text: 'Plain' }] }, d.deps).promise;
  assert.deepEqual(out.items, [{ id: 'a', text: '這是刹车' }]);
  assert.equal(convOnly(seen).length, 2, '第二輪結果沒變就不送第三輪');
  assert.match(infoLine(d.logs), / hant=1 hantAgain=1 hantLeft=1 durationMs=/);
  // 第一輪就沒變（譯文裡本來就該有的簡體字）：不再送
  seen = [];
  google = { translateBatch: async (texts, opts) => { seen.push({ texts, opts }); return texts.map((t) => (opts.sourceLang === 'zh-CN' ? t : '这是刹车')); } };
  d = makeDeps({ google });
  out = await translateWebpage({ targetLang: 'zh-TW', items: [{ id: 'a', text: 'Plain' }] }, d.deps).promise;
  assert.deepEqual(out.items, [{ id: 'a', text: '这是刹车' }]);
  assert.equal(convOnly(seen).length, 1);
  assert.match(infoLine(d.logs), / hant=1 hantLeft=1 durationMs=/);
  assert.deepEqual(d.sets.map((s) => s.v.data.text), ['这是刹车'], '沒轉乾淨的譯文照樣寫快取（這次不改）');
  // 每輪只轉掉一個字、永遠轉不完：最多共 3 輪
  seen = [];
  const one = { 这: '這', 们: '們', 个: '個', 过: '過', 还: '還' };
  const convertOne = (t) => { const ch = [...t].find((c) => one[c]); return ch ? t.replace(ch, one[ch]) : t; };
  google = { translateBatch: async (texts, opts) => { seen.push({ texts, opts }); return texts.map((t) => (opts.sourceLang === 'zh-CN' ? convertOne(t) : '这们个过还')); } };
  d = makeDeps({ google });
  out = await translateWebpage({ targetLang: 'zh-TW', items: [{ id: 'a', text: 'Plain' }] }, d.deps).promise;
  assert.deepEqual(out.items, [{ id: 'a', text: '這們個过还' }]);
  assert.equal(convOnly(seen).length, 3);
  assert.match(infoLine(d.logs), / hant=1 hantAgain=1 hantLeft=1 durationMs=/);
  assert.deepEqual(d.sets.map((s) => s.v.data.text), ['這們個过还']);
});

test('Google 簡體轉繁體：再轉的結果簡體字沒有變少（一樣多或更多）→ 不採用、留上一輪的，也不再送', async () => {
  for (const later of ['这是刹车', '這是刹车。', '這是刹车们']) {
    const seen = [];
    let n = 0;
    const google = { translateBatch: async (texts, opts) => {
      seen.push({ texts, opts });
      if (opts.sourceLang !== 'zh-CN') return texts.map(() => '这是刹车');
      n += 1;
      return texts.map(() => (n === 1 ? '這是刹车' : later));
    } };
    const d = makeDeps({ google });
    const out = await translateWebpage({ targetLang: 'zh-TW', items: [{ id: 'a', text: 'Plain' }] }, d.deps).promise;
    assert.deepEqual(out.items, [{ id: 'a', text: '這是刹车' }], later);
    assert.equal(convOnly(seen).length, 2, later);
    assert.deepEqual(d.sets.map((s) => s.v.data.text), ['這是刹车'], later);
    assert.match(infoLine(d.logs), / hant=1 hantAgain=1 hantLeft=1 durationMs=/);
  }
});

test('Google 簡體轉繁體：再轉那一輪用的是整個轉換剩下的時間（不是每輪各給一次完整時限）；再轉那一輪遇到伺服器關機（請求沒被中止）→ 整個請求 SHUTTING_DOWN、不寫快取', async () => {
  const seen = [];
  let n = 0;
  const google = { translateBatch: async (texts, opts) => {
    seen.push({ texts, opts });
    if (opts.sourceLang !== 'zh-CN') return texts.map(() => '这是刹车');
    n += 1;
    if (n === 1) { await new Promise((r) => setTimeout(r, 30)); return texts.map(() => '這是刹车'); }
    return texts.map(() => '這是煞車');
  } };
  const d = makeDeps({ google });
  await translateWebpage({ targetLang: 'zh-TW', items: [{ id: 'a', text: 'Plain' }] }, d.deps).promise;
  const conv = convOnly(seen);
  assert.equal(conv.length, 2);
  assert.ok(conv[1].opts.timeoutMs > 0 && conv[1].opts.timeoutMs < conv[0].opts.timeoutMs, `${conv[0].opts.timeoutMs} → ${conv[1].opts.timeoutMs}`);
  // 關機
  let m = 0;
  const g2 = { translateBatch: async (texts, opts) => {
    if (opts.sourceLang !== 'zh-CN') return texts.map(() => '这是刹车');
    m += 1;
    if (m === 1) return texts.map(() => '這是刹车');
    throw Object.assign(new Error('x'), { code: 'SHUTTING_DOWN' });
  } };
  const d2 = makeDeps({ google: g2 });
  await assert.rejects(translateWebpage({ targetLang: 'zh-TW', items: [{ id: 'a', text: 'Plain' }] }, d2.deps).promise, (e) => e.code === 'SHUTTING_DOWN');
  assert.equal(d2.sets.length, 0);
  assert.ok(!d2.logs.warn.some((l) => /簡體轉繁體失敗/.test(l)));
});

test('Google 簡體轉繁體：再轉那一輪不合格（掉了標記）或那次呼叫失敗 → 留上一輪的結果、請求照樣成功；hant／hantFail 的算法不變', async () => {
  const src = `${M(1, 'brake')} is ${M(2, 'here')}`;
  const first = `${H(1, '刹车')}在${H(2, '这里')}`;
  const half = `${H(1, '煞車')}在${H(2, '这里')}`;
  // 第二輪掉了標記
  let google = { translateBatch: async (texts, opts) => {
    if (opts.sourceLang !== 'zh-CN') return texts.map(() => first);
    return texts.map((t) => (t === first ? half : '煞車在這裡'));
  } };
  let d = makeDeps({ google });
  let out = await translateWebpage({ targetLang: 'zh-TW', items: [{ id: 'c', text: src, units: 2 }] }, d.deps).promise;
  assert.deepEqual(out.items, [{ id: 'c', text: `${M(1, '煞車')}在${M(2, '这里')}`, inline: true }]);
  assert.match(infoLine(d.logs), / fallback=0 hant=1 hantAgain=1 hantLeft=1 durationMs=/, '第二輪不合格不算 hantFail（第一輪已經轉成功）');
  assert.equal(d.sets.length, 1);
  // 第二輪那次呼叫失敗
  let n = 0;
  google = { translateBatch: async (texts, opts) => {
    if (opts.sourceLang !== 'zh-CN') return texts.map(() => '这是刹车');
    n += 1;
    if (n >= 2) throw Object.assign(new Error('x'), { code: 'GOOGLE_RATE_LIMITED' });
    return texts.map(() => '這是刹车');
  } };
  d = makeDeps({ google });
  out = await translateWebpage({ targetLang: 'zh-TW', items: [{ id: 'a', text: 'Plain' }] }, d.deps).promise;
  assert.deepEqual(out.items, [{ id: 'a', text: '這是刹车' }]);
  assert.ok(d.logs.warn.some((l) => /簡體轉繁體失敗/.test(l) && /GOOGLE_RATE_LIMITED/.test(l)));
  assert.match(infoLine(d.logs), / hant=1 hantAgain=1 hantLeft=1 durationMs=/);
  assert.ok(!/hantFail/.test(infoLine(d.logs)));
});

test('Google 簡體轉繁體：再轉那一輪進行中取消 → 整個請求 CANCELLED，不寫快取', async () => {
  let second = null;
  let n = 0;
  const google = { translateBatch: (texts, opts) => {
    if (opts.sourceLang !== 'zh-CN') return Promise.resolve(texts.map(() => '这是刹车'));
    n += 1;
    if (n === 1) return Promise.resolve(texts.map(() => '這是刹车'));
    second = opts.signal;
    return new Promise((resolve, reject) => { opts.signal.addEventListener('abort', () => reject(Object.assign(new Error('x'), { code: 'CANCELLED' }))); });
  } };
  const { deps, sets, logs } = makeDeps({ google });
  const job = translateWebpage({ targetLang: 'zh-TW', items: [{ id: 'a', text: 'Plain' }] }, deps);
  for (let i = 0; i < 50 && !second; i++) await new Promise((r) => setImmediate(r));
  assert.ok(second, '已送出第二輪');
  assert.equal(job.cancel(), true);
  await assert.rejects(job.promise, (e) => e.code === 'CANCELLED');
  assert.equal(sets.length, 0);
  assert.ok(!logs.warn.some((l) => /簡體轉繁體失敗/.test(l)), '取消不算轉換失敗');
});

test('Google 簡體轉繁體：轉換那一次請求進行中取消／伺服器關機 → 整個請求以 CANCELLED／SHUTTING_DOWN 結束，還沒轉繁體的譯文不寫快取、不記成功（Codex 審 diff）', async () => {
  // 取消
  let convSignal = null;
  const google = { translateBatch: (texts, opts) => {
    if (opts.sourceLang !== 'zh-CN') return Promise.resolve(texts.map(() => '这是刹车'));
    convSignal = opts.signal;
    return new Promise((resolve, reject) => { opts.signal.addEventListener('abort', () => reject(Object.assign(new Error('x'), { code: 'CANCELLED' }))); });
  } };
  const { deps, sets, logs } = makeDeps({ google });
  const job = translateWebpage({ targetLang: 'zh-TW', items: [{ id: 'a', text: 'Plain' }] }, deps);
  for (let i = 0; i < 50 && !convSignal; i++) await new Promise((r) => setImmediate(r));
  assert.ok(convSignal, '已送出轉繁體的請求');
  assert.equal(job.cancel(), true);
  await assert.rejects(job.promise, (e) => e.code === 'CANCELLED');
  assert.equal(sets.length, 0, '沒轉繁體的譯文不寫快取');
  assert.equal(deps.history.list().length, 0, '取消不記紀錄');
  assert.ok(!logs.warn.some((l) => /簡體轉繁體失敗/.test(l)), '取消不算轉換失敗');
  // 轉換的回應回來之後才發現已取消（請求沒有被中止）：一樣算取消
  let late = null;
  const g2 = { translateBatch: async (texts, opts) => {
    if (opts.sourceLang !== 'zh-CN') return texts.map(() => '这是刹车');
    late.cancel();
    return texts.map(() => '這是煞車');
  } };
  const d2 = makeDeps({ google: g2 });
  late = translateWebpage({ targetLang: 'zh-TW', items: [{ id: 'a', text: 'Plain' }] }, d2.deps);
  await assert.rejects(late.promise, (e) => e.code === 'CANCELLED');
  assert.equal(d2.sets.length, 0);
  // 關機
  const g3 = { translateBatch: async (texts, opts) => {
    if (opts.sourceLang === 'zh-CN') throw Object.assign(new Error('x'), { code: 'SHUTTING_DOWN' });
    return texts.map(() => '这是刹车');
  } };
  const d3 = makeDeps({ google: g3 });
  await assert.rejects(translateWebpage({ targetLang: 'zh-TW', items: [{ id: 'a', text: 'Plain' }] }, d3.deps).promise, (e) => e.code === 'SHUTTING_DOWN');
  assert.equal(d3.sets.length, 0);
  assert.equal(d3.deps.history.list()[0].ok, false);
});
