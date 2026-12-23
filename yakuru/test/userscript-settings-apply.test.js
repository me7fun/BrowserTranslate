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
  else if (d.listeners) for (const fn of [...(d.listeners.visibilitychange || [])]) fn({ type: 'visibilitychange' });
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

const WEB = toolsOf('userscript-webpage-browser.test.js', ['makeEnv', 'reply', 'settle', 'echo', 'markEcho', 'SETTINGS', 'paired', 'cacheOf', 'ballHost', 'ballEl', 'panelOf', 'inPanel', 'ballClick', 'altA',
  'settingsReqs', 'nextTr', 'pageSnap', 'trigger', 'answerAll', 'articlePage', 'byId', 'sentTexts', 'manyPage', 'fieldPage', 'tooManyPage', 'avogadroPage', 'pieceEcho', 'quickReqs', 'lastQuick', 'quickOk', 'seg',
  'tap', 'pickLang', 'pickModel', 'modelOpts', 'MS', 'openReady', 'ballLabel', 'closePanelEsc', 'frameClock', 'makeTop', 'makeFrame', 'settleAll', 'frameTicks', 'topBeat', 'serveFrames', 'pollTimers', 'shown', 'ph']);
const BASE = (patch = {}) => WEB.SETTINGS({ models: { webpage: 'haiku' }, meta: { webpageModels: ['opus', 'sonnet', 'haiku', 'plamo', 'google'] }, ...patch,
  webpage: { immediateChars: 50000, ...(patch.webpage || {}) } });
const TR = (patch = {}) => BASE({ ...patch, general: { displayMode: 'translation', ...(patch.general || {}) } });
const webEnv = ({ page = WEB.articlePage, cache = BASE(), ...o } = {}) => {
  const env = WEB.makeEnv({ gmStore: WEB.paired({ settingsCache: RAW(cache.settings) }), page: (h, dom) => { dom.document.visibilityState = 'visible'; page(h, dom); }, ...o });
  assert.deepEqual(env.by('web-error'), []);
  return env;
};
const webSave = async (env, settings) => { store(env, settings.settings); look(env); await WEB.settle(env); };
const sent = (env) => env.syncs().length + env.ticketReqs.length;
const noErr = (env) => assert.deepEqual(env.by('web-error'), []);
const restarts = (env) => env.by('web-start').length;
const FOUR = [
  ['顯示方式', (x) => ({ general: { displayMode: x === 'dual' ? 'translation' : 'dual' } })],
  ['目標語言', () => ({ general: { targetLang: 'ja' } })],
  ['範圍', () => ({ webpage: { scope: 'all' } })],
  ['模型', () => ({ models: { webpage: 'sonnet' } })],
];
const patched = (mode, patch) => (mode === 'dual' ? BASE : TR)(patch);
const onPage = async (mode, page, answer = WEB.markEcho) => {
  const env = webEnv({ page, cache: patched(mode) });
  env.orig = WEB.pageSnap(env);
  await WEB.trigger(env, patched(mode), 'key');
  await WEB.answerAll(env, answer);
  assert.ok(sent(env) > 0, '前提：有翻');
  return env;
};
const nudge = async (env) => {
  const main = env.dom.body.querySelector('main');
  main.setAttribute('class', 'touched');
  const badge = main.appendChild(env.h('div', {}, '42'));
  for (let i = 0; i < 4; i++) { await WEB.settle(env); env.clock.runTimers(1500); }
  env.ioFire();
  await WEB.settle(env);
  badge.remove();
  main.removeAttribute('class');
  await WEB.settle(env);
};

test('網頁翻譯：還沒翻的頁面存檔 → 介面語言、懸浮球（左右、透明度、開關、隱藏網站）即時換；0 請求、不自動開始翻', async () => {
  const env = webEnv();
  assert.equal(WEB.ballLabel(env), 'T');
  await webSave(env, BASE({ general: { uiLang: 'ja' } }));
  assert.equal(WEB.ballLabel(env), '訳');
  await webSave(env, BASE({ floatingBall: { side: 'left', opacity: 40 } }));
  assert.equal(WEB.ballHost(env).style.props.left, '4px');
  assert.equal(WEB.ballHost(env).style.props.right, undefined);
  assert.equal(WEB.ballEl(env).style.props.opacity, '0.4');
  assert.ok(WEB.ballEl(env).classList.contains('left'));
  for (const off of [{ floatingBall: { enabled: false } }, { floatingBall: { hiddenSites: ['example.com'] } }, { general: { disabledSites: ['example.com'] } }]) {
    await webSave(env, BASE(off));
    assert.equal(WEB.ballHost(env), null, JSON.stringify(off));
    await webSave(env, BASE({ webpage: { autoTranslate: true } }));
    assert.ok(WEB.ballHost(env));
  }
  assert.equal(env.requests.length + env.ticketReqs.length, 0);
  assert.equal(env.by('web-trigger').length, 0);
  noErr(env);
});

test('網頁翻譯：這一站被停用後 Alt+A 不翻，拿掉就又能翻；載入時就停用的分頁拿掉後要重新整理', async () => {
  const env = webEnv();
  await webSave(env, BASE({ general: { disabledSites: ['example.com'] } }));
  WEB.altA(env);
  assert.equal(env.requests.length, 0);
  await webSave(env, BASE());
  WEB.altA(env);
  assert.equal(WEB.settingsReqs(env).length, 1);
  const cold = webEnv({ cache: BASE({ general: { disabledSites: ['example.com'] } }) });
  await webSave(cold, BASE());
  assert.equal(WEB.ballHost(cold), null);
  WEB.altA(cold);
  assert.equal(cold.requests.length, 0);
});

test('網頁翻譯：翻過又還原的頁面存檔 → 下次翻先重讀伺服器、用新語言與新顯示方式', async () => {
  const env = await onPage('dual', WEB.articlePage);
  WEB.altA(env);
  const n = sent(env);
  const next = TR({ general: { targetLang: 'ja' } });
  await webSave(env, next);
  assert.equal(sent(env), n);
  const reads = WEB.settingsReqs(env).length;
  await WEB.trigger(env, next, 'key');
  assert.equal(WEB.settingsReqs(env).length, reads + 1);
  assert.ok(env.live().length > 0);
  assert.ok(env.live().every((r) => r.body.targetLang === 'ja'));
  await WEB.answerAll(env, WEB.markEcho);
  assert.equal(WEB.nextTr(WEB.byId(env, 'p1')), null, '僅譯文：沒有另外插一行');
  noErr(env);
});

const PAGES = [
  ['一般段落（雙語）', 'dual', WEB.articlePage, WEB.markEcho],
  ['一般段落（僅譯文）', 'translation', WEB.articlePage, WEB.markEcho],
  ['句段', 'translation', WEB.avogadroPage, WEB.pieceEcho, (env) => assert.ok(env.by('web-piece').some((d) => d.pieces > 1), '前提：有句段')],
  ['節點太多', 'translation', WEB.tooManyPage, WEB.markEcho],
  ['輸入框提示字', 'translation', WEB.fieldPage, WEB.markEcho, (env) => assert.match(WEB.ph(env, 'email'), /^譯:/)],
  ['輸入框（雙語）', 'dual', WEB.fieldPage, WEB.markEcho],
];
for (const [name, mode, page, answer, pre] of PAGES) {
  test(`網頁翻譯：已翻好的頁面（${name}）改顯示方式／語言／範圍／模型存檔 → 畫面一字不動、0 翻譯請求；再有網頁變動也沒有多送；還原後和原本相同`, async () => {
    for (const [what, make] of FOUR) {
      const env = await onPage(mode, page, answer);
      if (pre) pre(env);
      const before = WEB.pageSnap(env);
      const n = sent(env);
      await webSave(env, patched(mode, make(mode)));
      assert.equal(sent(env), n, `${what}：存檔`);
      assert.equal(WEB.pageSnap(env), before, `${what}：畫面不動`);
      assert.equal(restarts(env), 1, `${what}：沒有整頁重翻`);
      await nudge(env);
      assert.equal(sent(env), n, `${what}：網頁變動之後`);
      noErr(env);
      WEB.altA(env);
      assert.equal(WEB.pageSnap(env), env.orig, `${what}：還原`);
      assert.equal(sent(env), n, `${what}：還原`);
    }
  });
}

test('網頁翻譯：存檔後網站把同一段重畫一次 → 用記住的譯文、不重送；真的新段落才送，語言照這一頁原本的', async () => {
  for (const mode of ['dual', 'translation']) {
    for (const [what, make] of FOUR) {
      const env = await onPage(mode, WEB.manyPage(4));
      await webSave(env, patched(mode, make(mode)));
      const n = sent(env);
      const old = env.dom.body.querySelectorAll('p')[1];
      const text = WEB.sentTexts(env)[1];
      old.parentNode.replaceChild(env.h('p', {}, text), old);
      await nudge(env);
      assert.equal(sent(env), n, `${mode} ${what}：重畫不重送`);
      env.dom.body.querySelector('main').appendChild(env.h('p', { id: 'fresh' }, 'A brand new paragraph appears here.'));
      await nudge(env);
      await WEB.answerAll(env, WEB.markEcho);
      assert.deepEqual(WEB.sentTexts(env).slice(4), ['A brand new paragraph appears here.'], `${mode} ${what}`);
      const last = env.syncs()[env.syncs().length - 1];
      assert.equal(last.body.targetLang, 'zh-TW');
      noErr(env);
    }
  }
});

test('網頁翻譯：送出中的段落遇到存檔 → 回來照常貼上、只送一次；之後重畫也不重送', async () => {
  for (const mode of ['dual', 'translation']) {
    for (const [what, make] of FOUR) {
      const env = webEnv({ page: WEB.manyPage(4), cache: patched(mode) });
      await WEB.trigger(env, patched(mode), 'key');
      assert.ok(env.live().length > 0, '前提：還在送');
      const all = env.live().length;
      await webSave(env, patched(mode, make(mode)));
      assert.equal(env.live().length, all, `${what}：沒有取消、沒有加送`);
      await WEB.answerAll(env, WEB.markEcho);
      assert.equal(WEB.sentTexts(env).length, 4, `${mode} ${what}`);
      const n = sent(env);
      const old = env.dom.body.querySelectorAll('p')[1];
      old.parentNode.replaceChild(env.h('p', {}, WEB.sentTexts(env)[1]), old);
      await nudge(env);
      assert.equal(sent(env), n, `${mode} ${what}：重畫`);
      noErr(env);
    }
  }
});

test('網頁翻譯：只換了模型 → 還原再翻才全部用新模型重送；改了又改回來 → 不用重讀、照用記住的譯文', async () => {
  const env = await onPage('dual', WEB.manyPage(4));
  const next = BASE({ models: { webpage: 'sonnet' } });
  await webSave(env, next);
  WEB.altA(env);
  await WEB.trigger(env, next, 'key');
  await WEB.answerAll(env);
  assert.equal(WEB.sentTexts(env).length, 8);
  const back = await onPage('dual', WEB.manyPage(4));
  await webSave(back, BASE({ general: { targetLang: 'ja' } }));
  await webSave(back, BASE());
  const reads = WEB.settingsReqs(back).length;
  WEB.altA(back);
  WEB.altA(back);
  await WEB.settle(back);
  assert.equal(WEB.settingsReqs(back).length, reads);
  assert.equal(WEB.sentTexts(back).length, 4);
});

test('網頁翻譯：翻譯中的頁面存檔 → 介面語言與懸浮球照樣即時換；這一站加進不翻譯清單 → 球留著，還原後才收', async () => {
  const env = await onPage('dual', WEB.manyPage(3));
  const n = sent(env);
  await webSave(env, BASE({ general: { uiLang: 'ja' }, floatingBall: { side: 'left' } }));
  assert.equal(WEB.ballLabel(env), '訳');
  assert.equal(WEB.ballHost(env).style.props.left, '4px');
  assert.ok(WEB.ballEl(env).classList.contains('on'), '新的球還是「翻好了」的樣子');
  await webSave(env, BASE({ general: { disabledSites: ['example.com'] } }));
  assert.ok(WEB.ballHost(env));
  WEB.altA(env);
  assert.equal(env.dom.document.querySelectorAll('[data-imt-tr]').length, 0);
  assert.equal(WEB.ballHost(env), null);
  WEB.altA(env);
  await WEB.settle(env);
  assert.equal(sent(env), n);
  noErr(env);
});

test('懸浮球面板：存檔後打開面板只是讀設定 → 不重翻；開面板再還原也不送；面板顯示這一頁正在用的值', async () => {
  for (const [what, make] of FOUR) {
    const env = await onPage('dual', WEB.manyPage(4));
    const before = WEB.pageSnap(env);
    const n = sent(env);
    const next = BASE(make('dual'));
    await webSave(env, next);
    await WEB.openReady(env, next);
    assert.equal(WEB.pageSnap(env), before, what);
    assert.equal(sent(env), n, what);
    assert.equal(WEB.inPanel(env, 'lang').value, 'zh-TW');
    WEB.tap(WEB.inPanel(env, 'main'));
    await WEB.settle(env);
    assert.equal(sent(env), n, `${what}：還原`);
    assert.equal(restarts(env), 1);
    noErr(env);
  }
});

test('懸浮球面板：在面板上改語言、範圍、模型、顯示方式 → 照原本重翻或重排；改「自動翻譯這個網站」不重翻；逾時後重讀也一樣', async () => {
  const acts = [
    ['targetLang', (e) => WEB.pickLang(e, 'ja'), { general: { targetLang: 'ja' } }, 2],
    ['scope', (e) => WEB.tap(WEB.seg(e, 'scope', 'all')), { webpage: { scope: 'all' } }, 2],
    ['webpageModel', (e) => WEB.pickModel(e, 'sonnet'), { models: { webpage: 'sonnet' } }, 2],
    ['displayMode', (e) => WEB.tap(WEB.seg(e, 'mode', 'translation')), { general: { displayMode: 'translation' } }, 1],
    ['autoTranslateSite', (e) => WEB.tap(WEB.inPanel(e, 'sw')), { webpage: { autoTranslateSites: ['example.com'] } }, 1],
  ];
  for (const timeout of [false, true]) {
    for (const [key, act, patch, starts] of acts) {
      const env = await onPage('dual', WEB.manyPage(3));
      await WEB.openReady(env, BASE());
      const before = WEB.pageSnap(env);
      act(env);
      const next = BASE(patch);
      if (timeout) {
        const q = WEB.lastQuick(env);
        q.replied = true;
        q.opts.ontimeout();
        const r = WEB.settingsReqs(env).filter((x) => !x.replied && !x.aborted).pop();
        WEB.reply(r, 200, next);
      } else WEB.reply(WEB.lastQuick(env), 200, { ok: true, settings: next.settings });
      await WEB.settle(env);
      assert.equal(restarts(env), starts, `${key} 逾時=${timeout}`);
      if (key === 'displayMode') assert.notEqual(WEB.pageSnap(env), before);
      if (key === 'autoTranslateSite') {
        assert.equal(WEB.pageSnap(env), before);
        assert.equal(WEB.inPanel(env, 'sw').getAttribute('aria-checked'), 'true');
      }
      noErr(env);
    }
  }
});

test('網頁翻譯：自己寫的快照不觸發；別的功能寫一樣的內容、只有戳記變（字幕樣式）也不動', async () => {
  const env = await onPage('dual', WEB.manyPage(3));
  await WEB.openReady(env, BASE());
  const events = () => env.by('web-settings').filter((d) => d.saved).length;
  look(env);
  assert.equal(events(), 0);
  await webSave(env, BASE());
  assert.equal(events(), 0);
  assert.ok(WEB.panelOf(env), '面板沒被關掉');
});

test('網頁翻譯：正在讀設定時存檔 → 舊回應不用、重讀一次才開始，用新語言；讀失敗 → 照新快照回到沒翻的狀態', async () => {
  const env = webEnv({ page: WEB.manyPage(3) });
  WEB.altA(env);
  const next = BASE({ general: { targetLang: 'ja' } });
  await webSave(env, next);
  const [r1] = WEB.settingsReqs(env);
  WEB.reply(r1, 200, BASE());
  await WEB.settle(env);
  assert.equal(sent(env), 0);
  assert.equal(JSON.parse(env.gmStore.settingsCache).general.targetLang, 'ja', '舊回應沒有蓋掉新快照');
  WEB.reply(WEB.settingsReqs(env)[1], 200, next);
  await WEB.settle(env);
  await WEB.answerAll(env);
  assert.ok(env.syncs().length > 0 && env.syncs().every((r) => r.body.targetLang === 'ja'));
  noErr(env);
  const bad = webEnv();
  WEB.altA(bad);
  await webSave(bad, BASE({ general: { uiLang: 'ja' } }));
  WEB.reply(WEB.settingsReqs(bad)[0], 500, {});
  await WEB.settle(bad);
  assert.equal(WEB.ballLabel(bad), '訳');
  assert.equal(sent(bad), 0);
  noErr(bad);
});

test('懸浮球面板：讀設定途中存檔，接著按翻譯 → 不套舊回應、不出錯，重讀後才開始', async () => {
  const env = webEnv({ page: WEB.manyPage(3) });
  WEB.ballClick(env);
  const next = BASE({ general: { targetLang: 'ja' } });
  await webSave(env, next);
  WEB.altA(env);
  WEB.reply(WEB.settingsReqs(env)[0], 200, BASE());
  await WEB.settle(env);
  noErr(env);
  WEB.reply(WEB.settingsReqs(env)[1], 200, next);
  await WEB.settle(env);
  assert.ok(env.live().length > 0 && env.live().every((r) => r.body.targetLang === 'ja'));
});

test('懸浮球面板：面板正在存的時候設定頁也存了 → 先完成面板的，再重讀一次套上設定頁的；不重翻', async () => {
  const env = await onPage('dual', WEB.manyPage(3));
  await WEB.openReady(env, BASE());
  const n = sent(env);
  WEB.tap(WEB.inPanel(env, 'sw'));
  const next = BASE({ floatingBall: { side: 'left' }, general: { targetLang: 'ja' }, webpage: { autoTranslateSites: ['example.com'] } });
  await webSave(env, next);
  assert.equal(WEB.ballHost(env).style.props.right, '4px', '還沒套');
  WEB.reply(WEB.lastQuick(env), 200, WEB.quickOk({ models: { webpage: 'haiku' }, webpage: { immediateChars: 50000, autoTranslateSites: ['example.com'] } }));
  await WEB.settle(env);
  const r = WEB.settingsReqs(env).filter((x) => !x.replied && !x.aborted)[0];
  WEB.reply(r, 200, next);
  await WEB.settle(env);
  assert.equal(WEB.ballHost(env).style.props.left, '4px');
  assert.equal(sent(env), n);
  assert.equal(restarts(env), 1);
  assert.equal(JSON.parse(env.gmStore.settingsCache).general.targetLang, 'ja');
  noErr(env);
});

test('網頁翻譯：跟隨的框架——最上層存檔改四項 → 框架與最上層都 0 翻譯請求、譯文不動；還原再翻，框架才用新的', async () => {
  for (const [what, make] of FOUR) {
    const clk = WEB.frameClock();
    const top = WEB.makeTop(clk, [[760, 125]], { gmStore: WEB.paired({ settingsCache: RAW(BASE().settings) }) });
    const frame = WEB.makeFrame(top, clk, 0);
    for (const e of [top, frame]) turnVisible(e);
    await WEB.trigger(top, BASE());
    await WEB.answerAll(top);
    await WEB.serveFrames(top, [frame], BASE());
    assert.ok(WEB.nextTr(WEB.byId(frame, 'fp1')), '前提：框架翻好');
    turnVisible(frame);
    const n = [sent(top), sent(frame)];
    const before = [WEB.pageSnap(top), WEB.pageSnap(frame)];
    const next = BASE(make('dual'));
    store(top, next.settings);
    look(top);
    look(frame);
    for (let i = 0; i < 3; i++) await WEB.frameTicks(top, [frame]);
    await WEB.topBeat(top, [frame]);
    const badge = frame.dom.body.querySelector('main').appendChild(frame.h('div', {}, '42'));
    await WEB.frameTicks(top, [frame]);
    badge.remove();
    await WEB.frameTicks(top, [frame]);
    assert.deepEqual([sent(top), sent(frame)], n, what);
    assert.deepEqual([WEB.pageSnap(top), WEB.pageSnap(frame)], before, what);
    WEB.altA(top);
    await WEB.frameTicks(top, [frame]);
    assert.equal(frame.dom.document.querySelectorAll('[data-imt-tr]').length, 0);
    await WEB.trigger(top, next, 'key');
    await WEB.answerAll(top, WEB.markEcho);
    await WEB.serveFrames(top, [frame], next, WEB.markEcho);
    if (what === '目標語言') assert.equal(frame.syncs()[frame.syncs().length - 1].body.targetLang, 'ja');
    for (const e of [top, frame]) noErr(e);
  }
});

const PV = toolsOf('userscript-browser.test.js', ['makeEnv', 'reply', 'settle', 'SETTINGS', 'openPlaying', 'layerOf', 'SAMPLE', 'SAMPLE_B', 'trOf', 'okReply', 'urlOf', 'statusOf', 'MANY']);
const PV_KEY = 'c'.repeat(64);
const pvNew = (body = PV.SAMPLE, gm = {}) => PV.makeEnv({
  href: 'https://www.primevideo.com/detail/xyz', gmStore: { serverOrigin: 'http://127.0.0.1:9123', token: PV_KEY, ...gm },
  pageFetch: async (input) => new Response(PV.urlOf(input).includes('/b.ttml2') ? PV.SAMPLE_B : body, { status: 200 }),
});
const pvReads = (env) => env.requests.filter((r) => r.path === '/api/settings');
const pvSent = (env) => env.requests.filter((r) => r.path !== '/api/settings').length + env.tickets.reqs.length;
const pvLines = (env) => PV.layerOf(env).stack.querySelectorAll('div').filter((d) => d.className === 'line')
  .map((l) => [l.textContent, l.style.fontSize, l.children[0].style.color, l.children[0].style.backgroundColor]);
const pvSettings = (general, subtitles) => PV.SETTINGS(PV_KEY, { general, subtitles });
const pvOn = async (body) => {
  const env = pvNew(body);
  const { video } = await PV.openPlaying(env, PV_KEY);
  await (await env.win.fetch('https://h.example/a.ttml2')).text();
  await PV.settle(env);
  for (const r of PV.trOf(env)) PV.okReply(r);
  video.currentTime = 3.5;
  video.dispatch('timeupdate');
  await PV.settle(env);
  turnVisible(env);
  return { env, video };
};
const BIG = { translation: { fontPercent: 150, color: '#ffff00', bgOpacity: 20 }, source: { fontPercent: 120, color: '#00ff00', bgOpacity: 0 } };

test('Prime Video：存檔後字級、顏色、底色、位置、順序、雙語、時間差立刻換；0 翻譯請求；只有戳記變（快照裡沒有樣式）也套', async () => {
  const { env } = await pvOn();
  assert.equal(pvReads(env).length, 1, '自己寫的快照不觸發重讀');
  const n = pvSent(env);
  const before = pvLines(env);
  assert.equal(before.length, 2);
  const lay = () => env.by('layer').filter((d) => d.data.action === 'layout').pop().data;
  const bottom = lay().bottomPx;
  const step = async (s, stamp) => {
    store(env, s.settings, stamp);
    look(env);
    const r = pvReads(env);
    PV.reply(r[r.length - 1], 200, s);
    await PV.settle(env);
  };
  await step(pvSettings({}, BIG));
  assert.deepEqual(pvLines(env).map((l) => l[2]), ['#ffff00', '#00ff00']);
  assert.ok(parseFloat(pvLines(env)[0][1]) > parseFloat(before[0][1]));
  await step(pvSettings({ translationOrder: 'source-first' }, { ...BIG, bottomPercent: 25 }));
  assert.deepEqual(pvLines(env).map((l) => l[2]), ['#00ff00', '#ffff00']);
  assert.ok(lay().bottomPx > bottom);
  await step(pvSettings({ displayMode: 'translation' }, BIG));
  assert.equal(pvLines(env).length, 1);
  await step(pvSettings({}, { offsetMs: 9000 }));
  assert.equal(pvLines(env).length, 0, '時間差往後 9 秒：這個時間沒有字幕');
  assert.equal(pvSent(env), n);
  assert.deepEqual(env.by('error'), []);
});

test('Prime Video：目標語言、已是目標語言就不翻、同時送出數——存檔後這一份字幕照舊，換字幕軌才用新的', async () => {
  const { env } = await pvOn();
  const n = pvSent(env);
  const before = pvLines(env);
  const next = pvSettings({ targetLang: 'en' });
  store(env, next.settings);
  look(env);
  PV.reply(pvReads(env)[1], 200, next);
  await PV.settle(env);
  assert.deepEqual(pvLines(env), before);
  assert.equal(pvSent(env), n);
  await (await env.win.fetch('https://h.example/b.ttml2')).text();
  await PV.settle(env);
  assert.equal(PV.trOf(env).pop().body.targetLang, 'en');
  const skip = pvSettings({ targetLang: 'ja' });
  store(env, skip.settings);
  look(env);
  PV.reply(pvReads(env)[2], 200, skip);
  await PV.settle(env);
  const m = pvSent(env);
  await (await env.win.fetch('https://h.example/a.ttml2')).text();
  await PV.settle(env);
  assert.equal(env.by('session-new').pop().data.skipped, true, '日文字幕、目標改成日文：這一份不翻');
  assert.equal(pvSent(env), m);
  assert.deepEqual(env.by('error'), []);
});

test('Prime Video：讀失敗後會再試；途中又存檔 → 舊回應不套；設定還沒讀到時存檔 → 讀到最新的才用', async () => {
  const { env } = await pvOn();
  const good = pvSettings({}, BIG);
  store(env, good.settings);
  look(env);
  PV.reply(pvReads(env)[1], 500, {});
  await PV.settle(env);
  assert.deepEqual(pvLines(env).map((l) => l[2]), ['#ffffff', '#d0d0d0']);
  env.clock.runTimers(2000);
  assert.equal(pvReads(env).length, 3, '2 秒後自己再試');
  store(env, pvSettings({ displayMode: 'translation' }, BIG).settings);
  look(env);
  assert.equal(pvReads(env).length, 3, '同時最多一個');
  PV.reply(pvReads(env)[2], 200, good);
  await PV.settle(env);
  assert.equal(pvLines(env)[0][2], '#ffffff', '舊回應不套');
  PV.reply(pvReads(env)[3], 200, pvSettings({ displayMode: 'translation' }, BIG));
  await PV.settle(env);
  assert.deepEqual(pvLines(env).map((l) => l[2]), ['#ffff00']);

  const early = pvNew();
  turnVisible(early);
  store(early, pvSettings({ targetLang: 'en' }, BIG).settings);
  look(early);
  assert.equal(pvReads(early).length, 1);
  PV.reply(pvReads(early)[0], 200, pvSettings());
  look(early);
  assert.equal(pvReads(early).length, 2, '第一次的回應是存檔前的：再讀一次');
  assert.deepEqual(early.by('error'), []);

  const lost = pvNew();
  turnVisible(lost);
  PV.reply(pvReads(lost)[0], 500, {});
  store(lost, pvSettings().settings);
  look(lost);
  PV.reply(pvReads(lost)[1], 200, pvSettings());
  assert.deepEqual(lost.by('settings-loaded').map((d) => [d.data.ok, d.data.why]), [[false, 'start'], [true, 'saved']]);
});

const LIVE = toolsOf('userscript-live.test.js', ['makeEnv', 'reply', 'settle', 'paired', 'SETTINGS', 'turnOn', 'last', 'pollReply', 'cues', 'find', 'shadow', 'key', 'POLL', 'START', 'CHUNK', 'hostEl']);
const lItem = (id, dst) => ({ id, src: `ことば${id}`, dst, lang: 'ja', skipped: false, error: null, audioMs: 800 });
const lReads = (env) => env.requests.filter((r) => r.path === '/api/settings');
const lSettings = (live, general, subtitles) => { const s = LIVE.SETTINGS(live, general); if (subtitles) s.settings.subtitles = subtitles; return s; };
const liveOn = async () => {
  const env = LIVE.makeEnv({ gmStore: LIVE.paired() });
  turnVisible(env);
  await LIVE.turnOn(env);
  LIVE.reply(LIVE.last(env, LIVE.POLL), 200, LIVE.pollReply('ready', 3, [lItem(1, '甲甲'), lItem(2, '乙乙'), lItem(3, '丙丙')]));
  await LIVE.settle(env);
  look(env);
  return env;
};
const lColors = (env) => LIVE.find(LIVE.shadow(env), 'cue').map((c) => c.children.map((l) => l.children[0].style.getPropertyValue('color')));

test('語音字幕：開著時存檔 → 樣式、雙語、行數立刻重畫，不重開、不送翻譯；語言下次開啟才換；沒在跑就不讀', async () => {
  const env = await liveOn();
  assert.equal(lReads(env).length, 1, '自己寫的快照不觸發重讀');
  assert.deepEqual(lColors(env), [['#d0d0d0', '#ffffff'], ['#d0d0d0', '#ffffff'], ['#d0d0d0', '#ffffff']]);
  const others = () => env.requests.filter((r) => r.path !== '/api/settings').length;
  const n = others();
  const next = lSettings({ displayLines: 2 }, { displayMode: 'translation', targetLang: 'ko' }, BIG);
  store(env, next.settings);
  look(env);
  LIVE.reply(lReads(env)[1], 200, next);
  await LIVE.settle(env, 1);
  assert.deepEqual(lColors(env), [['#ffff00'], ['#ffff00']]);
  assert.deepEqual(LIVE.cues(env).map((c) => c[0]), [{ text: '乙乙', lang: 'zh-Hant-TW' }, { text: '丙丙', lang: 'zh-Hant-TW' }]);
  assert.equal(env.requests.filter((r) => r.path === LIVE.START).length, 1);
  assert.ok(others() - n <= 1, '只有照常的取件');
  assert.equal(env.requests.filter((r) => r.path === LIVE.CHUNK).length, 0);
  LIVE.key(env);
  await LIVE.settle(env);
  const m = lReads(env).length;
  store(env, lSettings().settings);
  look(env);
  assert.equal(lReads(env).length, m);
  const st = await LIVE.turnOn(env, { settings: next });
  assert.equal(st.body.targetLang, 'ko');
  assert.deepEqual(env.by('live-error'), []);
});

test('語音字幕：讀設定途中關掉再開 → 上一次的回應不套；開啟中（設定還沒讀到）存檔 → 開好後再讀一次；讀失敗會再試', async () => {
  const env = await liveOn();
  const next = lSettings({}, {}, BIG);
  store(env, next.settings);
  look(env);
  const late = lReads(env)[1];
  LIVE.key(env);
  await LIVE.settle(env);
  LIVE.key(env);
  LIVE.reply(late, 200, lSettings({}, { displayMode: 'translation' }, BIG));
  await LIVE.settle(env, 1);
  assert.equal(env.by('live-settings').length, 0, '舊的那次不套');
  store(env, next.settings);
  look(env);
  const start = LIVE.last(env, '/api/settings');
  LIVE.reply(start, 200, lSettings());
  await LIVE.settle(env, 1);
  look(env);
  const again = LIVE.last(env, '/api/settings');
  assert.ok(again && again !== start);
  LIVE.reply(again, 500, {});
  look(env);
  const retry = LIVE.last(env, '/api/settings');
  assert.ok(retry && retry !== again, '失敗後再試');
  LIVE.reply(retry, 200, next);
  assert.equal(env.by('live-settings').length, 1);
  assert.deepEqual(env.by('live-error'), []);
});

// 設定頁換 AI：伺服器一起改各用途的模型，面板的清單跟著換（plans/yakuru-other-ai.md）
const AI_LISTS = { claude: ['opus', 'sonnet', 'haiku', 'plamo', 'google'], gpt: ['gpt-luna', 'gpt-astra', 'plamo', 'google'], gemini: ['gemini-helium', 'gemini-neon', 'plamo', 'google'] };
const onAi = (ai, model) => BASE({ models: { webpage: model }, meta: { webpageModels: AI_LISTS[ai] } });
const SWITCHES = [['gpt', 'gpt-luna'], ['gemini', 'gemini-helium']];
const listed = (env) => WEB.modelOpts(env).map((o) => o[0]);
const addPara = async (env) => {
  env.dom.body.querySelector('main').appendChild(env.h('p', {}, 'A brand new paragraph appears here.'));
  await nudge(env);
  await WEB.answerAll(env, WEB.markEcho);
};

for (const panel of ['關著', '開著']) {
  test(`網頁翻譯：已翻好的頁面收到換 AI 的設定（面板${panel}）→ 0 翻譯請求、譯文不動、模型下拉是新 AI 的清單；之後的新段落只送一次`, async () => {
    const env = await onPage('dual', WEB.manyPage(4));
    if (panel === '開著') await WEB.openReady(env, onAi('claude', 'haiku'));
    for (const [ai, model] of SWITCHES) {
      const before = WEB.pageSnap(env);
      const n = sent(env);
      const next = onAi(ai, model);
      await webSave(env, next);
      if (panel === '關著') await WEB.openReady(env, next);
      else for (const r of WEB.settingsReqs(env).filter((x) => !x.replied && !x.aborted)) WEB.reply(r, 200, next);
      await WEB.settle(env);
      assert.deepEqual(listed(env), AI_LISTS[ai], ai);
      assert.equal(WEB.inPanel(env, 'model').value, model);
      assert.equal(sent(env), n, ai);
      assert.equal(WEB.pageSnap(env), before, ai);
      assert.equal(restarts(env), 1);
      if (panel === '關著') { WEB.closePanelEsc(env); await WEB.settle(env); }
    }
    const before = WEB.sentTexts(env).length;
    await addPara(env);
    assert.deepEqual(WEB.sentTexts(env).slice(before), ['A brand new paragraph appears here.']);
    noErr(env);
  });
}

test('懸浮球面板：第一次讀清單還沒回來就換 AI → 重讀一次，清單是新 AI 的', async () => {
  const env = webEnv({ page: WEB.manyPage(3) });
  WEB.ballClick(env);
  const next = onAi('gpt', 'gpt-luna');
  await webSave(env, next);
  const [first, again] = WEB.settingsReqs(env);
  WEB.reply(first, 200, onAi('claude', 'haiku'));
  WEB.reply(again, 200, next);
  await WEB.settle(env);
  assert.deepEqual(listed(env), AI_LISTS.gpt);
  assert.equal(env.ticketReqs.length + env.syncs().length, 0);
  noErr(env);
});

test('網頁翻譯：沒翻過的頁面換 AI → 存檔 0 請求、不自動開始；下次按翻譯才讀伺服器、用新 AI 的模型', async () => {
  const env = webEnv({ page: WEB.manyPage(3) });
  const next = onAi('gpt', 'gpt-luna');
  await webSave(env, next);
  assert.equal(env.requests.length + env.ticketReqs.length, 0);
  await WEB.trigger(env, next, 'key');
  assert.equal(WEB.settingsReqs(env).length, 1);
  await WEB.answerAll(env, WEB.markEcho);
  await WEB.openReady(env, next);
  assert.deepEqual(listed(env), AI_LISTS.gpt);
  assert.equal(WEB.inPanel(env, 'model').value, 'gpt-luna');
  noErr(env);
});

test('網頁翻譯：網頁用途變成停用（ai-disabled）的設定套進來 → 不丟例外、不重翻、不多送', async () => {
  for (const panel of [false, true]) {
    const env = await onPage('dual', WEB.manyPage(3));
    if (panel) await WEB.openReady(env, onAi('claude', 'haiku'));
    const before = WEB.pageSnap(env);
    const n = sent(env);
    const next = onAi('gpt', 'ai-disabled');
    await webSave(env, next);
    for (const r of WEB.settingsReqs(env).filter((x) => !x.replied && !x.aborted)) WEB.reply(r, 200, next);
    await nudge(env);
    assert.equal(sent(env), n);
    assert.equal(WEB.pageSnap(env), before);
    assert.equal(restarts(env), 1);
    noErr(env);
    const cold = webEnv({ page: WEB.manyPage(3) });
    await webSave(cold, next);
    assert.equal(cold.requests.length + cold.ticketReqs.length, 0);
    noErr(cold);
  }
});

test('Prime Video：換 AI 存檔後，「暫時改用」的提示指名新的 AI', async () => {
  const withModel = (subtitles) => { const s = pvSettings(); s.settings.models = { ...s.settings.models, subtitles }; return s; };
  const { env } = await pvOn();
  for (const [model, key, track] of [['gpt-luna', 'fallbackGoogleGpt', 'b'], ['gemini-neon', 'fallbackGoogleGemini', 'a']]) {
    const next = withModel(model);
    store(env, next.settings);
    look(env);
    PV.reply(pvReads(env).at(-1), 200, next);
    await PV.settle(env);
    await (await env.win.fetch(`https://h.example/${track}.ttml2`)).text();
    await PV.settle(env);
    for (const r of PV.trOf(env).filter((x) => !x.replied && !x.aborted)) PV.reply(r, 200, { cues: r.body.cues.map((c) => ({ id: c.id, text: `G${c.id}` })), fallback: 'google' });
    await PV.settle(env);
    assert.equal(env.by('toast').map((d) => d.data.key).filter((k) => k.startsWith('fallback')).at(-1), key);
  }
});

test('分頁計時器：可見的分頁所有功能共用一個 2 秒計時器，隱藏就沒有；反覆比對不排出第二個、不發請求', () => {
  const env = webEnv();
  const every2s = () => [...env.clock.timers.values()].filter((t) => t.ms === 2000).length;
  assert.equal(every2s(), 1);
  for (let i = 0; i < 10; i++) env.clock.runTimers(2000);
  assert.equal(every2s(), 1);
  env.dom.document.visibilityState = 'hidden';
  look(env);
  assert.equal(env.clock.timers.size, 0);
  assert.equal(env.requests.length, 0);
});
