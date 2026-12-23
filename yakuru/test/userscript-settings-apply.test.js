'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const SCRIPT = path.join(__dirname, '..', 'userscript', 'translate.user.js');
const SOURCE = fs.readFileSync(SCRIPT, 'utf8');
const us = require(SCRIPT);

// 假頁面工具取自各測試檔（把 test 換成空的、只留宣告），不複製一份（plans/yakuru-settings-live-apply.md「測試方式」）
function toolsOf(file, names) {
  const src = fs.readFileSync(path.join(__dirname, file), 'utf8');
  const head = "const test = require('node:test');";
  assert.ok(src.includes(head), file);
  return new Function('require', '__dirname', `${src.replace(head, 'const test = () => {};')}\nreturn { ${names.join(', ')} };`)(require, __dirname);
}

const RAW = (settings) => JSON.stringify(us.settingsCacheFrom(settings));
let stampNo = 0;
function store(env, settings, stamp = true) {
  env.gmStore.settingsCache = RAW(settings);
  if (stamp) env.gmStore.settingsStamp = `s${++stampNo}`;
}
const look = (env) => {
  const d = env.dom.document;
  if (d.fire) d.fire('visibilitychange');
  else for (const l of [...d.ls]) if (l.type === 'visibilitychange') l.fn({ type: 'visibilitychange' });
};
const turnVisible = (env) => { env.dom.document.visibilityState = 'visible'; look(env); };

function watchKit({ visibility = 'visible', gm = {} } = {}) {
  const from = SOURCE.indexOf("const SETTINGS_STAMP_KEY = 'settingsStamp';");
  assert.ok(from > 0, '有共用監看那一段');
  const code = SOURCE.slice(from, SOURCE.indexOf('function storeSettingsCache('));
  const timers = new Map();
  let id = 0;
  const on = {};
  const listen = (type, fn) => { (on[type] = on[type] || []).push(fn); };
  const doc = { visibilityState: visibility, addEventListener: listen };
  const reads = [];
  const kit = new Function('document', 'window', 'safeGet', 'setTimeout', 'clearTimeout', 'isObj', 'SETTINGS_CACHE_KEY',
    `${code}\nreturn { watchSettings, createSettingsReload };`)(doc, { addEventListener: listen },
    (k, d) => { reads.push(k); return k in gm ? gm[k] : d; },
    (fn, ms) => { timers.set(++id, { fn, ms }); return id; }, (h) => timers.delete(h), (x) => !!x && typeof x === 'object', 'settingsCache');
  return { ...kit, gm, doc, timers, reads,
    fire: (type) => { for (const fn of on[type] || []) fn({ type }); },
    tick: () => { const l = [...timers.values()]; timers.clear(); for (const t of l) t.fn(); } };
}

test('設定頁存檔：快照寫好之後再寫 settingsStamp，每次都不同；讀設定失敗就不寫', async () => {
  const W = toolsOf('userscript-webpage-browser.test.js', ['makeEnv', 'settle', 'SETTINGS', 'SECRET']);
  let status = 200;
  const env = W.makeEnv({ href: 'http://127.0.0.1:9123/settings', pageFetch: async () => ({ ok: status === 200, status, json: async () => W.SETTINGS() }) });
  await W.settle(env);
  assert.equal(env.gmStore.settingsStamp, undefined, '只是打開設定頁不算存檔');
  assert.equal(env.clock.timers.size, 0, '設定頁自己不監看');
  const order = [];
  const real = env.gmStore;
  for (const k of ['settingsCache', 'settingsStamp']) {
    let v = real[k];
    Object.defineProperty(real, k, { get: () => v, set: (x) => { order.push(k); v = x; }, configurable: true, enumerable: true });
  }
  env.dom.document.fire('yakuru:settings-saved');
  await W.settle(env);
  const first = real.settingsStamp;
  assert.ok(first);
  assert.deepEqual(order, ['settingsCache', 'settingsStamp']);
  env.dom.document.fire('yakuru:settings-saved');
  await W.settle(env);
  const second = real.settingsStamp;
  assert.notEqual(second, first);
  status = 500;
  env.dom.document.fire('yakuru:settings-saved');
  await W.settle(env);
  assert.equal(real.settingsStamp, second);
  assert.ok(!String(second).includes(W.SECRET));
});

test('watchSettings：沒人登記不排計時器；可見時每 2 秒比一次、只讀兩個值；沒變不叫；快照或戳記變了各叫一次；隱藏就停、變可見／焦點／pageshow 立刻比', () => {
  const k = watchKit({ gm: { settingsCache: 'a', settingsStamp: '1' } });
  assert.equal(k.timers.size, 0);
  const got = [];
  k.watchSettings((changed) => { got.push(changed); });
  k.watchSettings(() => {});
  assert.deepEqual([...k.timers.values()].map((t) => t.ms), [2000], '兩個功能共用一個計時器');
  k.reads.length = 0;
  k.tick();
  assert.deepEqual(got, []);
  assert.deepEqual(k.reads.slice().sort(), ['settingsCache', 'settingsStamp']);
  assert.equal(k.timers.size, 1);
  k.gm.settingsCache = 'b';
  k.tick();
  k.gm.settingsStamp = '2';
  k.tick();
  k.tick();
  assert.deepEqual(got, [true, true]);
  k.doc.visibilityState = 'hidden';
  k.fire('visibilitychange');
  assert.equal(k.timers.size, 0, '隱藏時沒有計時器');
  k.gm.settingsStamp = '3';
  k.fire('focus');
  assert.equal(got.length, 2);
  k.doc.visibilityState = 'visible';
  k.fire('visibilitychange');
  assert.equal(got.length, 3);
  for (const type of ['focus', 'pageshow']) {
    k.gm.settingsStamp += 'x';
    k.fire(type);
  }
  assert.equal(got.length, 5);
  assert.equal(k.timers.size, 1);
  const h = watchKit({ visibility: 'hidden' });
  h.watchSettings(() => {});
  assert.equal(h.timers.size, 0);
});

test('watchSettings：回傳 true＝下一次沒變也再叫（changed=false）；一個丟例外不影響其他人與下一次', () => {
  const k = watchKit();
  const a = [];
  const b = [];
  k.watchSettings((changed) => { a.push(changed); throw new Error('x'); });
  k.watchSettings((changed) => { b.push(changed); return b.length < 3; });
  k.gm.settingsStamp = '1';
  for (let i = 0; i < 5; i++) k.tick();
  assert.deepEqual(a, [true]);
  assert.deepEqual(b, [true, false, false]);
  k.gm.settingsStamp = '2';
  k.tick();
  assert.deepEqual(a, [true, true]);
});

test('createSettingsReload：同時最多一個請求；途中又存檔 → 這次回應不套、收到後重讀；失敗最多連續 5 次、下一次存檔重新算；對象換了不套；null＝等、undefined＝不用讀', () => {
  const k = watchKit();
  const asked = [];
  const used = [];
  let to = 'run1';
  const reload = k.createSettingsReload({ target: () => to, get: (cb) => asked.push(cb), use: (s, x) => used.push([s.v, x]) });
  const ok = (v) => ({ status: 200, json: { settings: { v } } });
  assert.equal(reload(true), true);
  assert.equal(reload(false), true);
  assert.equal(asked.length, 1);
  assert.equal(reload(true), true, '途中又存檔');
  asked[0](ok('old'));
  assert.deepEqual(used, []);
  assert.equal(asked.length, 2, '收到舊回應後立刻重讀');
  asked[1](ok('new'));
  assert.deepEqual(used, [['new', 'run1']]);
  assert.equal(reload(false), false);
  assert.equal(asked.length, 2);
  let again = reload(true);
  let n = 0;
  while (again && n < 20) { asked[asked.length - 1]({ status: 0, failure: 'network' }); n++; again = reload(false); }
  assert.equal(n, 5);
  again = reload(true);
  assert.equal(again, true, '下一次存檔重新算');
  to = 'run2';
  asked[asked.length - 1](ok('late'));
  assert.equal(used.length, 1);
  to = undefined;
  assert.equal(reload(false), false);
  to = null;
  const before = asked.length;
  assert.equal(reload(true), true);
  assert.equal(asked.length, before);
  to = 'run3';
  reload(false);
  asked[asked.length - 1](ok('z'));
  assert.deepEqual(used[1], ['z', 'run3']);
});

const SEL = toolsOf('userscript-selection-browser.test.js', ['makeEnv', 'reply', 'settle', 'paired', 'cacheOf', 'SETTINGS', 'mouseSelect', 'collapse', 'iconShown', 'panelShown', 'panelBody', 'icon', 'byId', 'sendBank', 'settingsReqs', 'selReqs', 'WORD', 'dispatch']);
const selEnv = (patch) => {
  const env = SEL.makeEnv({ gmStore: SEL.paired({ settingsCache: SEL.cacheOf(patch) }) });
  turnVisible(env);
  return env;
};
const selSave = (env, patch) => { store(env, SEL.SETTINGS(patch).settings); look(env); };

test('反白：存檔後不用重新整理——觸發方式、介面語言、目標語言照新值；存檔本身 0 請求', () => {
  const env = selEnv();
  SEL.mouseSelect(env, SEL.byId(env, 'p1'), { text: 'bank' });
  assert.equal(SEL.icon(env).textContent, 'T');
  selSave(env, { general: { uiLang: 'ja' } });
  assert.equal(SEL.icon(env).textContent, '訳');
  assert.ok(SEL.iconShown(env), '這一站沒停用：圖示留著');
  assert.equal(env.requests.length, 0);
  SEL.collapse(env);
  SEL.mouseSelect(env, SEL.byId(env, 'zh'), { text: '中文段落' });
  assert.ok(!SEL.iconShown(env), '前提：目標語言是中文，選中文不出圖示');
  selSave(env, { general: { uiLang: 'ja', targetLang: 'en' } });
  SEL.mouseSelect(env, SEL.byId(env, 'zh'), { text: '中文段落' });
  assert.ok(SEL.iconShown(env), '目標語言改成英文：選中文會出');
  SEL.collapse(env);
  selSave(env, { selection: { trigger: 'direct' } });
  assert.equal(env.requests.length, 0);
  SEL.mouseSelect(env, SEL.byId(env, 'p2'), { text: 'Another' });
  assert.ok(SEL.panelShown(env), '改成直接翻譯：選了就開');
});

test('反白：這一站被停用 → 還在的圖示收掉、選取不再出；拿掉 → 又會出，而且不用先問伺服器', async () => {
  const env = selEnv();
  SEL.mouseSelect(env, SEL.byId(env, 'p1'), { text: 'bank' });
  assert.ok(SEL.iconShown(env));
  selSave(env, { selection: { blockedSites: ['example.com'] } });
  assert.ok(!SEL.iconShown(env));
  SEL.mouseSelect(env, SEL.byId(env, 'p2'), { text: 'Another' });
  assert.ok(!SEL.iconShown(env));
  assert.equal(SEL.settingsReqs(env).length, 1, '停用的站照舊問一次伺服器');
  SEL.reply(SEL.settingsReqs(env)[0], 200, SEL.SETTINGS({ selection: { blockedSites: ['example.com'] } }));
  await SEL.settle(env);
  look(env);
  SEL.mouseSelect(env, SEL.byId(env, 'p1'), { text: 'river' });
  assert.equal(SEL.settingsReqs(env).length, 1, '自己寫的快照不算存檔：不會再問一次');
  selSave(env);
  SEL.mouseSelect(env, SEL.byId(env, 'p1'), { text: 'bank' });
  assert.ok(SEL.iconShown(env));
  assert.equal(SEL.settingsReqs(env).length, 1);
});

test('反白：面板開著時存檔 → 面板與譯文不動、不重送', async () => {
  const env = selEnv();
  const rec = await SEL.sendBank(env);
  SEL.reply(rec, 200, { result: SEL.WORD });
  await SEL.settle(env);
  const n = env.requests.length;
  const text = SEL.panelBody(env).textContent;
  selSave(env, { selection: { enabled: false }, general: { targetLang: 'ja' } });
  assert.ok(SEL.panelShown(env));
  assert.equal(SEL.panelBody(env).textContent, text);
  assert.equal(env.requests.length, n);
});

const IMG = toolsOf('userscript-image.test.js', ['makeEnv', 'reply', 'settle', 'paired', 'SETTINGS', 'addImg', 'hover', 'leave', 'btn', 'part', 'shown', 'trigger', 'done', 'rectAt', 'live',
  'CONTENT_SETTINGS', 'pageEnv', 'addCanvas', 'stack', 'pageKey', 'pageGo', 'step', 'autoGo', 'turn', 'canvasFollow', 'submits']);
const imgSave = (env, patch) => { store(env, IMG.SETTINGS(patch).settings); look(env); };
const imgEnv = () => {
  const env = IMG.makeEnv({ gmStore: IMG.paired() });
  turnVisible(env);
  imgSave(env);
  return env;
};
const over = (env, el) => { env.at = () => [el, env.dom.body, env.dom.html]; IMG.hover(env, el); };

test('圖片：大小門檻、開關、介面語言存檔後即時換；停用時還沒翻的按鈕收掉；0 請求', () => {
  const env = imgEnv();
  const small = IMG.addImg(env, { rect: IMG.rectAt(100, 100, 150, 150) });
  over(env, small);
  assert.ok(IMG.shown(IMG.btn(env)));
  imgSave(env, { general: { uiLang: 'zh-TW' } });
  assert.equal(IMG.btn(env).textContent, '譯');
  IMG.leave(env);
  imgSave(env, { image: { minSize: 200 } });
  over(env, small);
  assert.equal(IMG.btn(env), null, '比門檻小：不出按鈕');
  IMG.leave(env);
  imgSave(env);
  over(env, small);
  assert.ok(IMG.shown(IMG.btn(env)));
  imgSave(env, { image: { enabled: false } });
  assert.equal(IMG.btn(env), null, '停用：按鈕收掉');
  over(env, small);
  assert.equal(IMG.btn(env), null);
  imgSave(env, { general: { disabledSites: ['example.com'] } });
  over(env, small);
  assert.equal(IMG.btn(env), null);
  imgSave(env);
  over(env, small);
  assert.ok(IMG.shown(IMG.btn(env)));
  assert.equal(env.requests.length, 0);
});

test('圖片：已翻好的譯圖在存檔（停用、換語言）後不動、不重送，仍可按回原圖', async () => {
  const env = imgEnv();
  const img = IMG.addImg(env);
  over(env, img);
  await IMG.done(env, await IMG.trigger(env));
  const src = img.getAttribute('src');
  assert.match(src, /^(blob|data):/);
  const n = env.requests.length;
  imgSave(env, { image: { enabled: false }, general: { targetLang: 'ja' } });
  await IMG.settle(env);
  assert.equal(img.getAttribute('src'), src);
  assert.equal(env.requests.length, n);
  assert.ok(IMG.btn(env), '翻好的那張按鈕還在');
});

test('圖片跟讀：存檔關掉跟讀或停用圖片翻譯 → 結束跟讀，之後翻頁不再自動送；只改語言不影響', async () => {
  for (const patch of [{ image: { follow: false } }, { image: { enabled: false } }]) {
    const env = IMG.pageEnv();
    turnVisible(env);
    const cv = await IMG.canvasFollow(env);
    imgSave(env, { general: { uiLang: 'ja' } });
    assert.ok(!env.by('img-follow').some((d) => d.on === false));
    const n = IMG.submits(env);
    imgSave(env, patch);
    assert.deepEqual(env.by('img-follow').filter((d) => d.on === false).map((d) => d.why), ['off']);
    cv.content = 'page-2';
    IMG.step(env, 600);
    IMG.step(env, 500);
    await IMG.autoGo(env);
    assert.equal(IMG.submits(env), n);
  }
});
