'use strict';
// 網頁翻譯的 Google 引擎路徑（plans/imt-lite-google.md）：替身 deps.google，不連網
const test = require('node:test');
const assert = require('node:assert/strict');

const { translateWebpage, paragraphKey } = require('../webpage');
const { TaskQueue } = require('../queue');
const { TranslationHistory } = require('../history');
const { defaultConfig, validateSettings } = require('../config');
const { toHtml } = require('../google-html');
const { glossaryFingerprint } = require('../plamo-translate');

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

test('Google：PLaMo 的譯文檢查不經過這條路徑（plans/imt-lite-plamo-quality.md）——照抄日文、殘留平假名的譯文照常回、照常寫快取；快取裡同樣的譯文照常命中', async () => {
  const google = { translateBatch: async (texts) => texts.map((t) => (t === 'これはテストです' ? t : `今天は${t}ですね`)) };
  const { deps, sets, store } = makeDeps({ google });
  const items = [{ id: 'a', text: 'これはテストです' }, { id: 'b', text: 'いい天気' }];
  const out = await translateWebpage({ targetLang: 'zh-TW', items }, deps).promise;
  assert.deepEqual(out.items, [{ id: 'a', text: 'これはテストです' }, { id: 'b', text: '今天はいい天気ですね' }]);
  assert.equal(sets.length, 2, '兩段都寫快取');
  store.set(paragraphKey({ model: 'google', targetLang: 'zh-TW', text: 'ありがとう' }), 'ありがとう');
  const hit = await translateWebpage({ targetLang: 'zh-TW', items: [{ id: 'c', text: 'ありがとう' }] }, deps).promise;
  assert.deepEqual([hit.cached, hit.items], [true, [{ id: 'c', text: 'ありがとう' }]]);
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

test('Google：網頁、反白、輸入框、影片字幕、寫作的 models.<用途> 可以設成 google；圖片、models.live 設成 google → 設定驗證不通過（plans/yakuru-google-all-tasks.md）', () => {
  const base = defaultConfig();
  for (const task of ['webpage', 'selection', 'input', 'subtitles', 'write']) {
    const ok = validateSettings({ ...base, token: 't'.repeat(64), models: { ...base.models, [task]: 'google' } });
    assert.deepEqual(ok.errors.filter((e) => e.path.startsWith('models.')), [], task);
  }
  for (const task of ['image', 'live']) {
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

// 字沒翻、只換了單位順序（plans/imt-lite-google-pa.md 審查紀錄）：主端點對方法簽名這種不翻譯的段落會打亂標籤順序
//（真機 docs.python.org Data Structures 頁，順序 1,2,4,6,3,5，還併掉了一個逗號）→ 帶 units、inlineOk 合格、字母數字沒變、單位順序被換，才回原文原樣
const SIG = `${M(1, 'list.')}${M(2, 'remove')}${M(3, '(')}${M(4, 'value')}, ${M(5, '/')}${M(6, ')')}`;
const SIG_SCRAMBLED_HTML = `${H(1, 'list.remove')} ${H(2, '(')} ${H(4, 'value')} ${H(6, ')')} ${H(3, '(')} ${H(5, '/')}`;
const SIG_SCRAMBLED = `${M(1, 'list.remove')} ${M(2, '(')} ${M(4, 'value')} ${M(6, ')')} ${M(3, '(')} ${M(5, '/')}`;

test('Google 沒翻只換單位順序：方法簽名回來字沒變、單位順序被打亂 → 回原文原樣並寫進快取、log 記 moved=1；再送一次命中快取也是原文（不再記 moved）', async () => {
  const google = { translateBatch: async (texts) => texts.map((t) => (t === toHtml(SIG) ? SIG_SCRAMBLED_HTML : `譯:${t}`)) };
  const { deps, sets, logs } = makeDeps({ google });
  const req = { targetLang: 'zh-TW', items: [{ id: 'a', text: SIG, units: 6, kind: 'label' }] };
  const out = await translateWebpage(req, deps).promise;
  assert.deepEqual(out.items, [{ id: 'a', text: SIG, inline: true }]);
  assert.equal(sets.length, 1);
  assert.equal(sets[0].v.data.text, SIG, '快取寫的是原文原樣');
  assert.match(infoLine(logs), / fallback=0 .*moved=1 durationMs=/);
  assert.ok(!/inlineFail=/.test(infoLine(logs)));
  logs.info.length = 0;
  const again = await translateWebpage(req, deps).promise;
  assert.equal(again.cached, true);
  assert.deepEqual(again.items, [{ id: 'a', text: SIG, inline: true }]);
  assert.ok(!/moved=/.test(infoLine(logs)), '快取裡已經是原文：不算 moved');
});

test('Google 沒翻只換單位順序：快取裡已經存了打亂的舊譯文 → 讀出來是原文原樣、不送 Google、log 記 moved=1（帶 asIs 的請求也一樣）；快取檔不改寫', async () => {
  const { deps, store, sets, calls, logs } = makeDeps();
  const key = paragraphKey({ model: 'google', targetLang: 'zh-TW', text: SIG, kind: 'label', units: 6 });
  store.set(key, SIG_SCRAMBLED);
  const out = await translateWebpage({ targetLang: 'zh-TW', items: [{ id: 'a', text: SIG, units: 6, kind: 'label' }] }, deps).promise;
  assert.deepEqual(out.items, [{ id: 'a', text: SIG, inline: true }]);
  assert.equal(out.cached, true);
  assert.match(infoLine(logs), / hits=1 misses=0 .*moved=1 durationMs=/);
  const withAsIs = await translateWebpage({ targetLang: 'zh-TW', items: [{ id: 'a', text: SIG, units: 6, kind: 'label', asIs: [3, 5, 6] }] }, deps).promise;
  assert.deepEqual(withAsIs.items, [{ id: 'a', text: SIG, inline: true }]);
  assert.equal(calls.length, 0);
  assert.equal(sets.length, 0);
  assert.equal(store.get(key), SIG_SCRAMBLED, '讀快取時不改寫快取檔');
});

test('Google 沒翻只換單位順序：大小寫不同（List.remove 開頭大寫）也算沒翻 → 回原文', async () => {
  const google = { translateBatch: async (texts) => texts.map((t) => (t === toHtml(SIG) ? SIG_SCRAMBLED_HTML.replace('list.remove', 'List.remove') : `譯:${t}`)) };
  const { deps } = makeDeps({ google });
  const out = await translateWebpage({ targetLang: 'zh-TW', items: [{ id: 'a', text: SIG, units: 6, kind: 'label' }] }, deps).promise;
  assert.deepEqual(out.items, [{ id: 'a', text: SIG, inline: true }]);
});

test('Google 沒翻只換單位順序：全形字母（ｖａｌｕｅ）與 NFD 分解形（valué 預組 → e＋結合重音）也算沒翻 → 回原文、log 記 moved=1（比之前做 NFKC）', async () => {
  const SIG_E = SIG.replace('value', 'valué');
  const google = { translateBatch: async (texts) => texts.map((t) => (
    t === toHtml(SIG) ? SIG_SCRAMBLED_HTML.replace('value', 'ｖａｌｕｅ')
      : t === toHtml(SIG_E) ? SIG_SCRAMBLED_HTML.replace('value', 'valué')
        : `譯:${t}`)) };
  for (const src of [SIG, SIG_E]) {
    const { deps, sets, logs } = makeDeps({ google });
    const out = await translateWebpage({ targetLang: 'zh-TW', items: [{ id: 'a', text: src, units: 6 }] }, deps).promise;
    assert.deepEqual(out.items, [{ id: 'a', text: src, inline: true }]);
    assert.equal(sets[0].v.data.text, src);
    assert.match(infoLine(logs), / moved=1 durationMs=/);
  }
});

test('Google 沒翻只換單位順序：目標 zh-TW、同一批另一段要簡轉繁 → 換回原文的那段不送去轉、照樣回原文；另一段照常轉', async () => {
  const seen = [];
  const google = { translateBatch: async (texts, opts) => {
    seen.push({ texts, opts });
    if (opts.sourceLang === 'zh-CN') return texts.map(() => '這是煞車');
    return texts.map((t) => (t === toHtml(SIG) ? SIG_SCRAMBLED_HTML : '这是刹车'));
  } };
  const { deps, sets, logs } = makeDeps({ google });
  const out = await translateWebpage({ targetLang: 'zh-TW', items: [{ id: 'a', text: SIG, units: 6 }, { id: 'b', text: 'Brake' }] }, deps).promise;
  assert.deepEqual(out.items, [{ id: 'a', text: SIG, inline: true }, { id: 'b', text: '這是煞車' }]);
  const conv = convOnly(seen);
  assert.equal(conv.length, 1);
  assert.deepEqual(conv[0].texts, ['这是刹车'], '只送簡體的那段');
  assert.deepEqual(sets.map((x) => x.v.data.text).sort(), [SIG, '這是煞車'].sort());
  assert.match(infoLine(logs), / hant=1 .*moved=1 durationMs=/);
});

test('Google 沒翻只換單位順序：簡體中文段落（目標 zh-TW）第一次就沒翻只換順序、簡轉繁那次原樣回 → 回原文、快取存原文、log hant=1 且 moved=1（只算一次）；第二次不打 Google', async () => {
  const src = `${M(1, '设置.')}${M(2, '删除')}${M(3, '(')}${M(4, '数值')}, ${M(5, '/')}${M(6, ')')}`;
  const scrambled = `${H(1, '设置.删除')} ${H(2, '(')} ${H(4, '数值')} ${H(6, ')')} ${H(3, '(')} ${H(5, '/')}`;
  const seen = [];
  const google = { translateBatch: async (texts, opts) => {
    seen.push({ texts, opts });
    if (opts.sourceLang === 'zh-CN') return texts.slice();   // 簡轉繁原樣回
    return texts.map((t) => (t === toHtml(src) ? scrambled : `譯:${t}`));
  } };
  const { deps, sets, logs } = makeDeps({ google });
  const req = { targetLang: 'zh-TW', items: [{ id: 'a', text: src, units: 6 }] };
  const out = await translateWebpage(req, deps).promise;
  assert.deepEqual(out.items, [{ id: 'a', text: src, inline: true }]);
  assert.deepEqual(convOnly(seen).map((c) => c.texts), [[scrambled]], '真的送去轉了一次');
  assert.deepEqual(sets.map((x) => x.v.data.text), [src], '快取存的是原文');
  const line = infoLine(logs);
  assert.match(line, / hant=1 /);
  assert.ok(!/hantFail=/.test(line));
  assert.equal((line.match(/ moved=\d+/g) || []).join(','), ' moved=1');
  const calls = seen.length;
  const again = await translateWebpage(req, deps).promise;
  assert.equal(again.cached, true);
  assert.deepEqual(again.items, [{ id: 'a', text: src, inline: true }]);
  assert.equal(seen.length, calls, '第二次不打 Google');
});

test('Google 沒翻只換單位順序：第一次不合格（掉了標籤）→ 切片重送，接回後的整段是沒翻只換順序 → 回原文、寫快取、log 記 pieceFixed=1 moved=1', async () => {
  const src = `${M(1, 'Kettles')} and ${M(2, 'pots')} are vessels for boiling water at home. ${M(3, 'Copper')} and ${M(4, 'steel')} are the usual materials for them.`;
  const swap = { 1: 2, 2: 1, 3: 4, 4: 3 };
  const pieces = [];
  const google = { translateBatch: async (texts) => texts.map((t) => {
    if (t === toHtml(src)) return t.replace(/<\/?a[^>]*>/g, '');   // 整段：標籤全掉 → inlineOk 不合格
    pieces.push(t);
    return t.replace(/<a i=(\d+)>/g, (m, k) => `<a i=${swap[k]}>`);   // 每片：字沒翻、只把兩個單位的編號對調
  }) };
  const { deps, sets, logs } = makeDeps({ google });
  const out = await translateWebpage({ targetLang: 'zh-TW', items: [{ id: 'a', text: src, units: 4 }] }, deps).promise;
  assert.ok(pieces.length >= 2, '真的切片重送了');
  assert.deepEqual(out.items, [{ id: 'a', text: src, inline: true }]);
  assert.deepEqual(sets.map((x) => x.v.data.text), [src]);
  assert.match(infoLine(logs), / inlineFail=1 .*pieceRetry=1 pieceFixed=1 .*moved=1 durationMs=/);
});

test('Google 沒翻只換單位順序（對照，同 HEAD）：只改標點或數字格式、單位順序沒變 → 照 Google 的結果回，不換回原文、不記 moved', async () => {
  const cases = [
    [`${M(1, '1.299,00')} €`, `€${H(1, '1,299.00')}`, `€${M(1, '1,299.00')}`, 1],
    [`${M(1, '3,5')} kg (${M(2, 'USB')})`, `${H(1, '3.5')} kg (${H(2, 'USB')})`, `${M(1, '3.5')} kg (${M(2, 'USB')})`, 2],
    [`${M(1, '你好')}, 世界!`, `${H(1, '你好')}，世界！`, `${M(1, '你好')}，世界！`, 1],
  ];
  const google = { translateBatch: async (texts) => texts.map((t) => { const c = cases.find(([src]) => toHtml(src) === t); return c ? c[1] : `譯:${t}`; }) };
  const { deps, sets, logs } = makeDeps({ google });
  const out = await translateWebpage({ targetLang: 'en', items: cases.map(([text, , , units], i) => ({ id: `p${i}`, text, units })) }, deps).promise;
  assert.deepEqual(out.items, cases.map(([, , want], i) => ({ id: `p${i}`, text: want, inline: true })));
  assert.equal(sets.length, 3);
  assert.ok(!/moved=/.test(infoLine(logs)));
});

test('Google 沒翻只換單位順序（對照，同 HEAD）：結構不合格的照舊退回——units 掉了標籤 → fallback、inlineFail=1、不寫快取；marks 標籤編號換成 2,1 → fallback、markFail=1、不寫快取', async () => {
  const lost = `See ${M(1, 'the docs')} for more details about this.`;
  const marked = `${M(1, 'Please read')} ${M(2, 'the manual first')}`;
  const google = { translateBatch: async (texts) => texts.map((t) => (
    t === toHtml(lost) ? 'See the docs for more details about this.'
      : t === toHtml(marked) ? `${H(2, 'Please read')} ${H(1, 'the manual first')}`
        : `譯:${t}`)) };
  const { deps, sets, logs } = makeDeps({ google });
  const out = await translateWebpage({ targetLang: 'zh-TW', items: [{ id: 'a', text: lost, units: 1 }] }, deps).promise;
  assert.deepEqual(out.items, [{ id: 'a', text: lost, fallback: true }]);
  assert.match(infoLine(logs), / fallback=1 inlineFail=1 /);
  logs.info.length = 0;
  const out2 = await translateWebpage({ targetLang: 'zh-TW', items: [{ id: 'b', text: marked, marks: 2 }] }, deps).promise;
  assert.deepEqual(out2.items, [{ id: 'b', text: marked, fallback: true }]);
  assert.match(infoLine(logs), / fallback=1 markFail=1 /);
  assert.equal(sets.length, 0);
  assert.ok(!logs.info.some((l) => /moved=/.test(l)));
});

test('Google 沒翻只換單位順序（對照，同 HEAD）：有翻譯又換了順序的照常回譯文；沒翻、順序沒變只差空白的照 Google 的結果回；marks 只搬了標記邊界的照 Google 的結果回', async () => {
  const moved = `${M(1, 'Kettles')} are made of ${M(2, 'steel')}.`;
  const spaced = `${M(1, 'Tokyo')} and ${M(2, 'Kyoto')}`;
  const marked = `${M(1, 'red car')} ${M(2, 'of my friend')}`;
  const google = { translateBatch: async (texts) => texts.map((t) => (
    t === toHtml(moved) ? `由${H(2, '鋼')}製成的${H(1, '水壺')}。`
      : t === toHtml(spaced) ? `${H(1, 'Tokyo')} and${H(2, 'Kyoto')}`
        : t === toHtml(marked) ? `${H(1, 'red car of')} ${H(2, 'my friend')}`
          : `譯:${t}`)) };
  const { deps, sets, logs } = makeDeps({ google });
  const out = await translateWebpage({ targetLang: 'zh-TW', items: [
    { id: 'a', text: moved, units: 2 },
    { id: 'b', text: spaced, units: 2 },
  ] }, deps).promise;
  assert.deepEqual(out.items, [
    { id: 'a', text: `由${M(2, '鋼')}製成的${M(1, '水壺')}。`, inline: true },
    { id: 'b', text: `${M(1, 'Tokyo')} and${M(2, 'Kyoto')}`, inline: true },
  ]);
  // 同一批不能同時帶 marks 與 units：marks 另送
  const out2 = await translateWebpage({ targetLang: 'zh-TW', items: [{ id: 'c', text: marked, marks: 2 }] }, deps).promise;
  assert.deepEqual(out2.items, [{ id: 'c', text: `${M(1, 'red car of')} ${M(2, 'my friend')}` }]);
  assert.equal(sets.length, 3);
  assert.equal(logs.info.filter((l) => / fallback=0 /.test(l) && !/(markFail|inlineFail|moved)=/.test(l)).length, 2);
});

test('Google 沒翻只換單位順序（對照）：快取編輯頁改過的譯文只改了標點、單位順序沒變 → 讀出來是改過的譯文', async () => {
  const { deps, store, calls } = makeDeps();
  const src = `${M(1, 'iPhone')}, ${M(2, 'iPad')}`;
  const edited = `${M(1, 'iPhone')}、${M(2, 'iPad')}`;
  store.set(paragraphKey({ model: 'google', targetLang: 'zh-TW', text: src, units: 2 }), edited);
  const out = await translateWebpage({ targetLang: 'zh-TW', items: [{ id: 'a', text: src, units: 2 }] }, deps).promise;
  assert.deepEqual(out.items, [{ id: 'a', text: edited, inline: true }]);
  assert.equal(calls.length, 0);
});

test('Google 沒翻只換單位順序：只套 Google——Claude、PLaMo 讀到同樣打亂的快取照舊（不換成原文）', async () => {
  const { deps, store } = makeDeps({ models: { webpage: 'haiku' } });
  deps.ensureIsolation = async () => {};   // 全部命中快取：不會呼叫 Claude
  store.set(paragraphKey({ model: 'haiku', targetLang: 'zh-TW', text: SIG, kind: 'label', units: 6 }), SIG_SCRAMBLED);
  const out = await translateWebpage({ targetLang: 'zh-TW', items: [{ id: 'a', text: SIG, units: 6, kind: 'label' }] }, deps).promise;
  assert.deepEqual(out.items, [{ id: 'a', text: SIG_SCRAMBLED, inline: true }]);
  const p = makeDeps({ models: { webpage: 'plamo' } });
  const fp = glossaryFingerprint(p.settings);
  p.store.set(paragraphKey({ model: 'plamo', targetLang: 'zh-TW', text: SIG, plamoGlossary: fp, kind: 'label', units: 6 }), SIG_SCRAMBLED);
  const outP = await translateWebpage({ targetLang: 'zh-TW', items: [{ id: 'a', text: SIG, units: 6, kind: 'label' }] }, p.deps).promise;
  assert.deepEqual(outP.items, [{ id: 'a', text: SIG_SCRAMBLED, inline: true }]);
});

// 常見介面短字對照表（plans/imt-lite-ui-words.md）：Google、目標 zh-TW、純文字、kind 是 nav／button／label、整段剛好是表裡的字
// → 讀快取之前就用表的譯文：不讀快取、不送 Google、不寫快取；摘要行記 ui=N（0 不記），在既有計數之後、durationMs= 之前
const countGets = (deps) => {
  const gets = [];
  const get = deps.cache.get;
  deps.cache.get = async (k) => { gets.push(k); return get(k); };
  return gets;
};

test('Google 介面字表：整批都命中 → 不讀快取、不送 Google、不寫快取；cached:true；摘要行 ui=N、不記 ep=；專有名稱回原文', async () => {
  const { deps, sets, calls, logs } = makeDeps();
  const gets = countGets(deps);
  const out = await translateWebpage({ targetLang: 'zh-TW', items: [
    { id: 'a', text: 'Auto', kind: 'label' },
    { id: 'b', text: 'Home', kind: 'nav' },
    { id: 'c', text: ' Save ', kind: 'button' },
    { id: 'd', text: 'ホーム', kind: 'nav' },
    { id: 'e', text: 'YOUTUBE', kind: 'nav' },
    { id: 'f', text: 'ＬＩＮＥ', kind: 'nav' },
  ] }, deps).promise;
  assert.deepEqual(out.items, [
    { id: 'a', text: '自動' }, { id: 'b', text: '首頁' }, { id: 'c', text: '儲存' },
    { id: 'd', text: '首頁' }, { id: 'e', text: 'YOUTUBE' }, { id: 'f', text: 'ＬＩＮＥ' },
  ]);
  assert.equal(out.cached, true);
  assert.equal(calls.length, 0);
  assert.equal(gets.length, 0, '不讀快取');
  assert.equal(sets.length, 0, '不寫快取');
  assert.match(infoLine(logs), / items=6 hits=0 misses=0 fallback=0 ui=6 durationMs=\d+ result=ok cached=true$/);
  assert.equal(deps.history.list()[0].cached, true);
});

test('Google 介面字表：快取裡存著舊的錯譯（Auto→汽車）→ 照樣回表的譯文，沒有去讀快取，快取檔不改寫', async () => {
  const { deps, store, sets, calls } = makeDeps();
  const key = paragraphKey({ model: 'google', targetLang: 'zh-TW', text: 'Auto', kind: 'label' });
  store.set(key, '汽車');
  const gets = countGets(deps);
  const out = await translateWebpage({ targetLang: 'zh-TW', items: [{ id: 'a', text: 'Auto', kind: 'label' }] }, deps).promise;
  assert.deepEqual(out.items, [{ id: 'a', text: '自動' }]);
  assert.deepEqual(gets, [], '沒有去讀快取');
  assert.equal(calls.length, 0);
  assert.equal(sets.length, 0);
  assert.equal(store.get(key), '汽車');
});

test('Google 介面字表：混合批次——表（批內重複只算一次）＋快取命中＋送 Google；Google 只收到沒命中的；ui=1 hits=1 misses=1、ep= 仍在行尾；moved= 之後才是 ui=；失敗行也記 ui=', async () => {
  const stats = (fn) => ({ translateBatch: async (texts, opts) => { opts.stats.pa += 1; return fn(texts, opts); } });
  const seen = [];
  const d = makeDeps({ google: stats((texts) => { seen.push(texts); return texts.map((t) => `譯:${t}`); }) });
  d.store.set(paragraphKey({ model: 'google', targetLang: 'zh-TW', text: 'Hello' }), '快取:Hello');
  const out = await translateWebpage({ targetLang: 'zh-TW', items: [
    { id: 'a', text: 'Auto', kind: 'label' },
    { id: 'b', text: 'Auto', kind: 'label' },
    { id: 'c', text: 'Hello' },
    { id: 'd', text: 'World' },
  ] }, d.deps).promise;
  assert.deepEqual(out.items, [{ id: 'a', text: '自動' }, { id: 'b', text: '自動' }, { id: 'c', text: '快取:Hello' }, { id: 'd', text: '譯:World' }]);
  assert.equal(out.cached, false);
  assert.deepEqual(seen, [['World']]);
  assert.deepEqual(d.sets.map((s) => s.v.data.text), ['譯:World'], '表的譯文不寫快取');
  assert.match(infoLine(d.logs), / items=4 hits=1 misses=1 fallback=0 ui=1 durationMs=\d+ result=ok cached=false ep=pa$/);
  // 同一批有 moved：ui= 接在 moved= 後面
  const m = makeDeps({ google: stats((texts) => texts.map((t) => (t === toHtml(SIG) ? SIG_SCRAMBLED_HTML : `譯:${t}`))) });
  const outM = await translateWebpage({ targetLang: 'zh-TW', items: [{ id: 'a', text: SIG, units: 6, kind: 'label' }, { id: 'b', text: 'Dark', kind: 'button' }] }, m.deps).promise;
  assert.deepEqual(outM.items, [{ id: 'a', text: SIG, inline: true }, { id: 'b', text: '深色' }]);
  assert.match(infoLine(m.logs), / hits=0 misses=1 fallback=0 moved=1 ui=1 durationMs=\d+ result=ok cached=false ep=pa$/);
  // 失敗行
  const f = makeDeps({ google: { translateBatch: async (texts, opts) => { opts.stats.pa += 1; throw Object.assign(new Error('x'), { code: 'GOOGLE_UNAVAILABLE' }); } } });
  await assert.rejects(translateWebpage({ targetLang: 'zh-TW', items: [{ id: 'a', text: 'Auto', kind: 'label' }, { id: 'b', text: 'World' }] }, f.deps).promise, (e) => e.code === 'GOOGLE_UNAVAILABLE');
  assert.match(infoLine(f.logs), / items=2 hits=0 ui=1 durationMs=\d+ result=GOOGLE_UNAVAILABLE ep=pa$/);
});

test('Google 介面字表：不套用的情況照舊讀快取、送 Google、寫快取，摘要行沒有 ui=——heading、沒有 kind、帶 units、帶 marks、frag、目標不是 zh-TW', async () => {
  const cases = [
    { name: 'heading', targetLang: 'zh-TW', item: { text: 'Light', kind: 'heading' } },
    { name: '沒有 kind', targetLang: 'zh-TW', item: { text: 'Auto' } },
    { name: 'units', targetLang: 'zh-TW', item: { text: M(1, 'Home'), units: 1, kind: 'nav' } },
    { name: 'marks', targetLang: 'zh-TW', item: { text: `${M(1, 'Home')} ${M(2, 'Menu')}`, marks: 2, kind: 'nav' } },
    { name: 'frag', targetLang: 'zh-TW', item: { text: 'Save', frag: true, kind: 'button' } },
    { name: 'en', targetLang: 'en', item: { text: 'Auto', kind: 'label' } },
    { name: 'zh-CN', targetLang: 'zh-CN', item: { text: 'Auto', kind: 'label' } },
  ];
  for (const c of cases) {
    const google = { translateBatch: async (texts) => texts.map((t) => t.replace(/Home|Menu|Light|Auto|Save/g, (w) => `譯${w}`)) };
    const { deps, sets, logs } = makeDeps({ google });
    const seen = [];
    const orig = google.translateBatch;
    google.translateBatch = async (texts, opts) => { seen.push(texts); return orig(texts, opts); };
    const gets = countGets(deps);
    const out = await translateWebpage({ targetLang: c.targetLang, items: [{ id: 'a', ...c.item }] }, deps).promise;
    assert.equal(gets.length, 1, `${c.name}：讀了快取`);
    assert.equal(seen.length, 1, `${c.name}：送了 Google`);
    assert.equal(sets.length, 1, `${c.name}：寫了快取`);
    assert.ok(!/表|自動|首頁|淺色|儲存/.test(out.items[0].text), `${c.name}：${out.items[0].text}`);
    assert.ok(!/ ui=/.test(infoLine(logs)), `${c.name}：${infoLine(logs)}`);
  }
});

test('Google 介面字表：只套 Google——Claude、PLaMo 讀到快取裡的譯文照舊（不換成表的譯文）', async () => {
  const { deps, store, logs } = makeDeps({ models: { webpage: 'haiku' } });
  deps.ensureIsolation = async () => {};   // 全部命中快取：不會呼叫 Claude
  store.set(paragraphKey({ model: 'haiku', targetLang: 'zh-TW', text: 'Auto', kind: 'label' }), '汽車');
  const out = await translateWebpage({ targetLang: 'zh-TW', items: [{ id: 'a', text: 'Auto', kind: 'label' }] }, deps).promise;
  assert.deepEqual(out.items, [{ id: 'a', text: '汽車' }]);
  const p = makeDeps({ models: { webpage: 'plamo' } });
  const fp = glossaryFingerprint(p.settings);
  p.store.set(paragraphKey({ model: 'plamo', targetLang: 'zh-TW', text: 'Auto', plamoGlossary: fp, kind: 'label' }), '汽車');
  const outP = await translateWebpage({ targetLang: 'zh-TW', items: [{ id: 'a', text: 'Auto', kind: 'label' }] }, p.deps).promise;
  assert.deepEqual(outP.items, [{ id: 'a', text: '汽車' }]);
  assert.ok(!logs.info.concat(p.logs.info).some((l) => / ui=/.test(l)));
});

// 單獨短字（plans/imt-lite-short-words.md）：對照表認得頭尾箭頭、限定 kind 的 Run、Bookmarks／Premium；
// 全大寫 2–10 字母的單字（任何 kind）在查表之後、讀快取之前原樣回傳，摘要行記 caps=N（接在 ui= 後面，0 不記）
test('Google 全大寫單字：NASA（heading／nav／沒帶 kind）都回原文、不讀快取、不送 Google、不寫快取；摘要行 caps=3', async () => {
  const { deps, sets, calls, logs } = makeDeps();
  const gets = countGets(deps);
  const out = await translateWebpage({ targetLang: 'zh-TW', items: [
    { id: 'a', text: 'NASA', kind: 'heading' },
    { id: 'b', text: 'NASA', kind: 'nav' },
    { id: 'c', text: ' NASA ' },
  ] }, deps).promise;
  assert.deepEqual(out.items, [{ id: 'a', text: 'NASA' }, { id: 'b', text: 'NASA' }, { id: 'c', text: 'NASA' }]);
  assert.equal(out.cached, true);
  assert.equal(calls.length, 0, '不送 Google');
  assert.equal(gets.length, 0, '不讀快取');
  assert.equal(sets.length, 0, '不寫快取');
  assert.match(infoLine(logs), / items=3 hits=0 misses=0 fallback=0 caps=3 durationMs=\d+ result=ok cached=true$/);
  assert.ok(!/ ui=/.test(infoLine(logs)), '沒有對照表命中就不記 ui=');
});

test('Google 全大寫單字：快取裡存著舊的錯譯（NASA→在）→ 仍回 NASA，沒有去讀快取，快取檔不改寫', async () => {
  const { deps, store, sets, calls } = makeDeps();
  const keys = [
    paragraphKey({ model: 'google', targetLang: 'zh-TW', text: 'NASA', kind: 'heading' }),
    paragraphKey({ model: 'google', targetLang: 'zh-TW', text: 'NASA', kind: 'nav' }),
    paragraphKey({ model: 'google', targetLang: 'zh-TW', text: 'NASA' }),
  ];
  for (const k of keys) store.set(k, '在');
  const gets = countGets(deps);
  const out = await translateWebpage({ targetLang: 'zh-TW', items: [
    { id: 'a', text: 'NASA', kind: 'heading' }, { id: 'b', text: 'NASA', kind: 'nav' }, { id: 'c', text: 'NASA' },
  ] }, deps).promise;
  assert.deepEqual(out.items.map((i) => i.text), ['NASA', 'NASA', 'NASA']);
  assert.deepEqual(gets, [], '沒有去讀快取');
  assert.equal(calls.length, 0);
  assert.equal(sets.length, 0);
  for (const k of keys) assert.equal(store.get(k), '在', '快取檔不改寫');
});

test('Google 全大寫單字：對照表優先——HOME（nav）→ 首頁算 ui；HOME（沒帶 kind）→ HOME 算 caps；混合批次欄位順序 … ui=N caps=N durationMs= …；失敗行也記', async () => {
  const stats = (fn) => ({ translateBatch: async (texts, opts) => { opts.stats.pa += 1; return fn(texts, opts); } });
  const seen = [];
  const d = makeDeps({ google: stats((texts) => { seen.push(texts); return texts.map((t) => `譯:${t}`); }) });
  const out = await translateWebpage({ targetLang: 'zh-TW', items: [
    { id: 'a', text: 'HOME', kind: 'nav' },
    { id: 'b', text: 'HOME' },
    { id: 'c', text: 'LINE', kind: 'heading' },
    { id: 'd', text: 'World' },
  ] }, d.deps).promise;
  assert.deepEqual(out.items, [{ id: 'a', text: '首頁' }, { id: 'b', text: 'HOME' }, { id: 'c', text: 'LINE' }, { id: 'd', text: '譯:World' }]);
  assert.deepEqual(seen, [['World']], 'Google 只收到沒命中的');
  assert.deepEqual(d.sets.map((s) => s.v.data.text), ['譯:World']);
  assert.match(infoLine(d.logs), / items=4 hits=0 misses=1 fallback=0 ui=1 caps=2 durationMs=\d+ result=ok cached=false ep=pa$/);
  const f = makeDeps({ google: { translateBatch: async (texts, opts) => { opts.stats.pa += 1; throw Object.assign(new Error('x'), { code: 'GOOGLE_UNAVAILABLE' }); } } });
  await assert.rejects(translateWebpage({ targetLang: 'zh-TW', items: [{ id: 'a', text: 'Auto', kind: 'label' }, { id: 'b', text: 'NASA' }, { id: 'c', text: 'World' }] }, f.deps).promise, (e) => e.code === 'GOOGLE_UNAVAILABLE');
  assert.match(infoLine(f.logs), / items=3 hits=0 ui=1 caps=1 durationMs=\d+ result=GOOGLE_UNAVAILABLE ep=pa$/);
});

test('Google 全大寫單字：不套用的情況照舊讀快取、送 Google、寫快取，摘要行沒有 caps=——多字、大小寫混合、帶 units、帶 marks、frag、目標 ja／zh-CN', async () => {
  const cases = [
    { name: '多字', targetLang: 'zh-TW', item: { text: 'NASA is here' } },
    { name: '大小寫混合', targetLang: 'zh-TW', item: { text: 'Nasa', kind: 'nav' } },
    { name: 'units', targetLang: 'zh-TW', item: { text: M(1, 'NASA'), units: 1 } },
    { name: 'marks', targetLang: 'zh-TW', item: { text: `${M(1, 'NASA')} ${M(2, 'ESA')}`, marks: 2 } },
    { name: 'frag', targetLang: 'zh-TW', item: { text: 'NASA', frag: true } },
    { name: 'ja', targetLang: 'ja', item: { text: 'NASA', kind: 'heading' } },
    { name: 'zh-CN', targetLang: 'zh-CN', item: { text: 'NASA' } },
  ];
  for (const c of cases) {
    const seen = [];
    const google = { translateBatch: async (texts) => { seen.push(texts); return texts.map((t) => t.replace(/NASA|Nasa|ESA/g, '在')); } };
    const { deps, sets, logs } = makeDeps({ google });
    const gets = countGets(deps);
    const out = await translateWebpage({ targetLang: c.targetLang, items: [{ id: 'a', ...c.item }] }, deps).promise;
    assert.equal(gets.length, 1, `${c.name}：讀了快取`);
    assert.equal(seen.length, 1, `${c.name}：送了 Google`);
    assert.equal(sets.length, 1, `${c.name}：寫了快取`);
    assert.ok(out.items[0].text.includes('在'), `${c.name}：${out.items[0].text}`);
    assert.ok(!/ caps=/.test(infoLine(logs)), `${c.name}：${infoLine(logs)}`);
  }
});

test('Google 箭頭與加字：Run ❯（button）→ 執行 ❯、Premium（nav）→ Premium、Bookmarks（nav）→ 書籤，都不送 Google；快取裡的舊錯譯不被讀到；Run ❯（nav）照舊送', async () => {
  const { deps, store, sets, calls, logs } = makeDeps();
  const kRun = paragraphKey({ model: 'google', targetLang: 'zh-TW', text: 'Run ❯', kind: 'button' });
  const kPremium = paragraphKey({ model: 'google', targetLang: 'zh-TW', text: 'Premium', kind: 'nav' });
  store.set(kRun, '跑步 ❯');
  store.set(kPremium, '優質的');
  const gets = countGets(deps);
  const out = await translateWebpage({ targetLang: 'zh-TW', items: [
    { id: 'a', text: 'Run ❯', kind: 'button' },
    { id: 'b', text: 'Premium', kind: 'nav' },
    { id: 'c', text: 'Bookmarks', kind: 'nav' },
    { id: 'd', text: 'Run ❯', kind: 'nav' },
  ] }, deps).promise;
  assert.deepEqual(out.items, [{ id: 'a', text: '執行 ❯' }, { id: 'b', text: 'Premium' }, { id: 'c', text: '書籤' }, { id: 'd', text: '譯:Run ❯' }]);
  assert.equal(gets.length, 1, '只讀了 nav 的 Run ❯');
  assert.deepEqual(calls.map((c) => c.texts), [['Run ❯']]);
  assert.equal(sets.length, 1);
  assert.equal(store.get(kRun), '跑步 ❯', '快取檔不改寫');
  assert.equal(store.get(kPremium), '優質的', '快取檔不改寫');
  assert.match(infoLine(logs), / items=4 hits=0 misses=1 fallback=0 ui=3 durationMs=/);
});

test('Google 全大寫單字：只套 Google——Claude、PLaMo 讀到快取裡的 NASA→在 照舊（不換成原文），摘要行沒有 caps=', async () => {
  const { deps, store, logs } = makeDeps({ models: { webpage: 'haiku' } });
  deps.ensureIsolation = async () => {};   // 全部命中快取：不會呼叫 Claude
  store.set(paragraphKey({ model: 'haiku', targetLang: 'zh-TW', text: 'NASA', kind: 'heading' }), '在');
  const out = await translateWebpage({ targetLang: 'zh-TW', items: [{ id: 'a', text: 'NASA', kind: 'heading' }] }, deps).promise;
  assert.deepEqual(out.items, [{ id: 'a', text: '在' }]);
  const p = makeDeps({ models: { webpage: 'plamo' } });
  const fp = glossaryFingerprint(p.settings);
  p.store.set(paragraphKey({ model: 'plamo', targetLang: 'zh-TW', text: 'NASA', plamoGlossary: fp, kind: 'heading' }), '在');
  const outP = await translateWebpage({ targetLang: 'zh-TW', items: [{ id: 'a', text: 'NASA', kind: 'heading' }] }, p.deps).promise;
  assert.deepEqual(outP.items, [{ id: 'a', text: '在' }]);
  assert.ok(!logs.info.concat(p.logs.info).some((l) => / caps=/.test(l)));
});
