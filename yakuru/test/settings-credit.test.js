'use strict';
/* 設定頁「使用贈送的 API 額度」這張卡（plans/yakuru-api-credit.md「做法」7～10、「畫面文字」）：抽出這一段程式，配假 DOM 與假伺服器執行 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { CREDIT_ERROR_MESSAGES } = require('../claude');

const HTML = fs.readFileSync(path.join(__dirname, '..', 'settings.html'), 'utf8');
const I18N = JSON.parse(HTML.slice(HTML.indexOf('/* I18N_START */') + 16, HTML.indexOf('/* I18N_END */')));
const BILLING = 'https://platform.claude.com/spending/billing';
const KEY = 'sk-ant-api03-QZSECRET-0000-wxyz';
const between = (a, b) => {
  const i = HTML.indexOf(a);
  const j = HTML.indexOf(b, i);
  assert.ok(i >= 0 && j > i, a);
  return HTML.slice(i, j);
};
const block = () => between('  /* ================= Claude API 額度', '  /* ================= 環境與可選元件');
const pageFn = (name) => { const m = new RegExp(`\\n  (?:async )?function ${name}\\([\\s\\S]*?\\n  \\}\\n`).exec(HTML); assert.ok(m, name); return m[0]; };
const pageVar = (name) => { const m = new RegExp(`\\n  var ${name} = [\\s\\S]*?;\\n`).exec(HTML); assert.ok(m, name); return m[0]; };
const tick = () => new Promise((r) => setImmediate(r));

const VIEW = {
  enabled: false, hasKey: true, last4: 'wxyz', usedUsd: 12.345, amountUsd: 200, amountSource: 'plan', remainingUsd: 187.655,
  periodStart: '2026-12-01', expiresOn: null, needsConfirm: false, planStatus: 'eligible', spent: false, lastAutoOff: null, lastApiError: null,
};

function page({ view = VIEW, status = null, lang = 'zh-TW' } = {}) {
  const nodes = {};
  const doc = { activeElement: null, hidden: false, ls: {}, addEventListener(type, fn) { (doc.ls[type] ||= []).push(fn); } };
  const win = { ls: {}, addEventListener(type, fn) { (win.ls[type] ||= []).push(fn); } };
  const $ = (id) => (nodes[id] ||= {
    id, hidden: HTML.includes(`id="${id}"`) && new RegExp(`id="${id}"[^>]*\\shidden`).test(HTML), value: '', textContent: '', dataset: {}, disabled: false, attrs: {}, ls: {},
    setAttribute(k, v) { this.attrs[k] = v; }, getAttribute(k) { return this.attrs[k] ?? null; },
    addEventListener(type, fn) { (this.ls[type] ||= []).push(fn); },
    fire(type, o = {}) { for (const fn of this.ls[type] || []) fn({ target: this, preventDefault() {}, ...o }); },
    focus() { doc.activeElement = this; },
    open: false, showModal() { this.open = true; }, close() { this.open = false; },
  });
  const state = { page: 'env', loaded: true, credit: undefined, claude: status };
  const calls = [];
  const srv = { view: { ...view }, fail: null, get: null };
  const statuses = [];
  const env = {
    $, state, document: doc, window: win, LOAD_TIMEOUT_MS: 8000, tk: (k) => k,
    t: (k, vars) => { assert.ok(k in I18N[lang], k); return I18N[lang][k].replace(/\{(\w+)\}/g, (m, n) => (vars && n in vars ? String(vars[n]) : m)); },
    msg: (k) => () => k, ApiError: function ApiError(code) { this.code = code; }, hasOwn: Object.hasOwn, pad2: (n) => String(n).padStart(2, '0'), formatTime: (iso) => `T(${iso})`,
    setSwitch: (n, on) => n.setAttribute('aria-checked', on ? 'true' : 'false'),
    setStatus: (key, kind, text) => statuses.push([key, kind, text && text()]), setErrorStatus: (key, e) => statuses.push([key, 'error', e.code]),
    renderEnvInfo: () => calls.push('envInfo'), renderGuide() {}, refreshClaudeStatus: () => calls.push('status'),
    api: async (method, p, body) => {
      calls.push([method, p, body]);
      if (method === 'GET' && srv.get) return srv.get();
      if (srv.fail) throw Object.assign(new Error('x'), { code: srv.fail });
      return { ...srv.view };
    },
  };
  const names = Object.keys(env);
  const fns = new Function(...names, `${block()}\nreturn { refreshCredit, renderCredit };`)(...names.map((k) => env[k]));
  const posts = () => calls.filter((c) => Array.isArray(c) && c[0] === 'POST').map((c) => [c[1].replace('/api/claude-credit/', ''), c[2]]);
  return { $, state, srv, calls, statuses, posts, doc, win, ...fns, sw: () => $('sw-credit').attrs['aria-checked'] };
}
async function opened(o) { const p = page(o); await p.refreshCredit(); return p; }

test('舊伺服器（404）整張卡不顯示；讀不到時保留上次；讀得到才顯示', async () => {
  const p = page();
  assert.equal(p.$('sec-credit').hidden, true, 'HTML 預設隱藏');
  p.srv.fail = 'NOT_FOUND';
  await p.refreshCredit();
  assert.equal(p.$('sec-credit').hidden, true);
  p.srv.fail = null;
  await p.refreshCredit();
  assert.equal(p.$('sec-credit').hidden, false);
  p.srv.fail = 'NETWORK';
  await p.refreshCredit();
  assert.equal(p.$('sec-credit').hidden, false);
});

test('打勾：先跳確認框、開關不動；取消、Esc、點外面都不送；確認才送；勾選只照伺服器回的 enabled；每次都跳', async () => {
  const p = await opened();
  const dlg = p.$('credit-dialog');
  const click = () => p.$('sw-credit').fire('click');
  for (const cancel of [
    () => p.$('credit-cancel').fire('click'),
    () => { dlg.fire('cancel'); dlg.close(); },
    () => { dlg.fire('pointerdown'); dlg.fire('click'); },
  ]) {
    click();
    assert.deepEqual([dlg.open, p.sw()], [true, 'false']);
    cancel();
    await tick();
    assert.deepEqual([dlg.open, p.sw(), p.posts()], [false, 'false', []]);
  }
  click();
  dlg.fire('pointerdown', { target: {} });
  dlg.fire('click');
  assert.equal(dlg.open, true, '從框裡拖到外面放開不算點外面');
  p.$('credit-ok').fire('click');
  assert.equal(p.sw(), 'false', '伺服器回應前不先畫成勾著');
  await tick();
  assert.deepEqual(p.posts(), [['enable', { confirmed: true }]]);
  assert.equal(p.sw(), 'false', '伺服器說沒勾就是沒勾');
  p.srv.view.enabled = true;
  click();
  assert.equal(dlg.open, true, '每次都跳');
  p.$('credit-ok').fire('click');
  await tick();
  assert.equal(p.sw(), 'true');
  p.srv.view.enabled = false;
  click();
  await tick();
  assert.equal(dlg.open, false, '取消勾選不用確認');
  assert.deepEqual(p.posts().at(-1), ['disable', {}]);
  assert.equal(p.sw(), 'false');
});

test('送出失敗：開關照舊、顯示錯誤', async () => {
  const p = await opened();
  p.srv.fail = 'PLAN_NOT_ELIGIBLE';
  p.$('sw-credit').fire('click');
  p.$('credit-ok').fire('click');
  await tick();
  assert.equal(p.sw(), 'false');
  assert.deepEqual(p.statuses.at(-1), ['credit', 'error', 'PLAN_NOT_ELIGIBLE']);
});

test('不能勾的情況：沒金鑰、方案不符（說明）；已勾著的能取消、清除鈕永遠可按；讀不到方案可以勾', async () => {
  const none = await opened({ view: { ...VIEW, hasKey: false, last4: null } });
  assert.equal(none.$('sw-credit').disabled, true);
  none.$('sw-credit').fire('click');
  assert.equal(none.$('credit-dialog').open, false);
  assert.equal(none.$('credit-usage-box').hidden, true);

  const bad = await opened({ view: { ...VIEW, planStatus: 'ineligible' } });
  assert.deepEqual([bad.$('sw-credit').disabled, bad.$('credit-plan').hidden, bad.$('credit-plan').textContent], [true, false, '目前方案沒有贈送 API 額度。']);
  const badOn = await opened({ view: { ...VIEW, planStatus: 'ineligible', enabled: true } });
  assert.equal(badOn.$('sw-credit').disabled, false);
  badOn.$('sw-credit').fire('click');
  await tick();
  assert.deepEqual(badOn.posts(), [['disable', {}]]);
  assert.equal(bad.$('credit-clear').hidden, false);
  bad.$('credit-clear').fire('click');
  await tick();
  assert.deepEqual(bad.posts(), [['clear', {}]]);

  const unknown = await opened({ view: { ...VIEW, planStatus: 'unknown' } });
  assert.deepEqual([unknown.$('sw-credit').disabled, unknown.$('credit-plan').textContent], [false, '讀不到方案，請自行確認有沒有額度。']);
});

test('金鑰：存成功立刻清空、只顯示末四碼；失敗留著讓使用者改；不進 state；空白不送', async () => {
  const p = await opened({ view: { ...VIEW, hasKey: false, last4: null } });
  p.$('credit-key-save').fire('click');
  assert.deepEqual(p.posts(), []);
  p.$('in-credit-key').value = KEY;
  p.srv.fail = 'INVALID_KEY';
  p.$('credit-key-save').fire('click');
  await tick();
  assert.equal(p.$('in-credit-key').value, KEY);
  p.srv.fail = null;
  p.srv.view = { ...VIEW };
  p.$('in-credit-key').fire('keydown', { key: 'Enter' });
  await tick();
  assert.deepEqual(p.posts().at(-1), ['key', { key: KEY }]);
  assert.equal(p.$('in-credit-key').value, '');
  assert.equal(p.$('credit-key-state').textContent, '已設定，末四碼 wxyz');
  assert.equal(JSON.stringify(p.state).includes('QZSECRET'), false);
});

test('金額：已用與剩餘；沒填到期日寫起算日；改剩餘金額一起送 restart；只改日期不重新計算；沒改不送', async () => {
  const p = await opened();
  assert.equal(p.$('credit-usage').textContent, '這期已用約 US$12.35，估計剩 US$187.66');
  assert.equal(p.$('credit-period').textContent, '從 2026-12-01 起算');
  assert.equal(p.$('in-credit-left').value, '187.66');
  const save = async () => { p.$('credit-period-save').fire('click'); await tick(); };
  await save();
  assert.deepEqual(p.posts(), []);
  p.$('in-credit-left').value = '50';
  p.srv.view = { ...VIEW, amountUsd: 50, usedUsd: 0, remainingUsd: 50 };
  await save();
  assert.deepEqual(p.posts().at(-1), ['period', { amountUsd: 50, restart: true }]);
  assert.equal(p.$('in-credit-left').value, '50.00');
  p.$('in-credit-expiry').value = '2027-01-09';
  p.srv.view.expiresOn = '2027-01-09';
  await save();
  assert.deepEqual(p.posts().at(-1), ['period', { expiresOn: '2027-01-09' }]);
  assert.equal(p.$('credit-period').textContent, '2027-01-09 到期');
  p.$('in-credit-expiry').value = '';
  p.srv.view.expiresOn = null;
  await save();
  assert.deepEqual(p.posts().at(-1), ['period', { expiresOn: null }]);
  p.$('credit-restart').fire('click');
  await tick();
  assert.deepEqual(p.posts().at(-1), ['period', { restart: true }]);
  const n = p.posts().length;
  for (const bad of ['', '0', '-3', 'x']) { p.$('in-credit-left').value = bad; await save(); }
  assert.equal(p.posts().length, n, '不對的金額不送');
  assert.deepEqual(p.statuses.at(-1), ['credit', 'error', 'INVALID_PERIOD']);
  const none = await opened({ view: { ...VIEW, amountUsd: null, remainingUsd: null } });
  assert.equal(none.$('credit-usage').textContent, '這期已用約 US$12.35');
});

test('重新讀：金額跟著變，但不蓋掉改到一半的字（焦點在別欄也不蓋）；比操作舊的回應丟掉', async () => {
  const p = await opened();
  p.$('in-credit-left').value = '15';
  p.srv.view = { ...VIEW, usedUsd: 20, remainingUsd: 180 };
  await p.refreshCredit();
  assert.equal(p.$('in-credit-left').value, '15');
  assert.match(p.$('credit-usage').textContent, /20\.00.*180\.00/);
  const q = await opened();
  q.srv.view = { ...VIEW, usedUsd: 20, remainingUsd: 180 };
  await q.refreshCredit();
  assert.equal(q.$('in-credit-left').value, '180.00');

  let late;
  q.srv.get = () => new Promise((r) => { late = r; });
  const old = q.refreshCredit();
  q.srv.view.enabled = true;
  q.$('sw-credit').fire('click');
  q.$('credit-ok').fire('click');
  await tick();
  assert.equal(q.sw(), 'true');
  late({ ...VIEW, enabled: false });
  await old;
  assert.equal(q.sw(), 'true');
});

test('回到分頁才重讀，不另外輪詢；離開分頁關掉確認框', async () => {
  const p = await opened();
  const gets = () => p.calls.filter((c) => c[0] === 'GET').length;
  const n = gets();
  p.doc.hidden = true;
  p.doc.ls.visibilitychange[0]();
  assert.equal(gets(), n);
  p.doc.hidden = false;
  p.doc.ls.visibilitychange[0]();
  assert.equal(gets(), n + 1);
  assert.doesNotMatch(block(), /setInterval|setTimeout|\bconfirm\(|innerHTML|localStorage|api\/settings|\bsave\(/);
  assert.match(pageFn('noteIsolation'), /refreshCredit\(\)/, '跟著既有的狀態讀取');
  p.$('sw-credit').fire('click');
  p.win.ls.hashchange[0]();
  assert.equal(p.$('credit-dialog').open, false);
  const m = gets();
  p.state.page = 'start';
  p.win.ls.hashchange[0]();
  assert.equal(gets(), m + 1, '進開始使用也讀：那裡要知道是不是用 API 額度');
});

test('這一段用到的函式、欄位、文字鍵在真的頁面上都有（少一個整頁就會停住）', () => {
  const js = HTML.slice(HTML.indexOf('/* I18N_END */'));
  for (const name of ['$', 'tk', 't', 'msg', 'hasOwn', 'pad2', 'formatTime', 'setSwitch', 'setStatus', 'setErrorStatus', 'renderEnvInfo', 'renderGuide', 'refreshClaudeStatus', 'api', 'ApiError']) {
    assert.equal(js.split(`\n  function ${name}(`).length + js.split(`\n  async function ${name}(`).length, 3, name);
  }
  for (const name of ['state', 'LOAD_TIMEOUT_MS']) assert.ok(HTML.includes(`\n  var ${name} = `), name);
  const ids = [...block().matchAll(/(?:\$|creditLine)\('([\w-]+)'/g)].map((m) => m[1]);
  assert.ok(ids.length > 25);
  for (const id of ids) assert.equal(HTML.split(` id="${id}"`).length, 2, id);
  assert.equal(HTML.split(' id="st-credit"').length, 2);
  const keys = [...block().matchAll(/\b(?:t|tk|msg)\('([\w.]+)'/g)].map((m) => m[1]);
  for (const lang of Object.keys(I18N)) for (const k of keys) assert.ok(I18N[lang][k], `${lang} ${k}`);
});

test('紀錄：自動取消、API 錯誤各一行（時間＋原因）；每個代碼都有短句；換期有確認鈕', async () => {
  const p = await opened({ view: { ...VIEW, needsConfirm: true, lastAutoOff: { at: 'A', reason: 'credit-exhausted' }, lastApiError: { at: 'B', code: 'auth' } } });
  assert.equal(p.$('credit-off').textContent, 'T(A) API 額度已用完，已改用月費');
  assert.equal(p.$('credit-error').textContent, 'T(B) API 錯誤：金鑰無效');
  assert.equal(p.$('credit-renewed').hidden, false);
  p.srv.view = { ...VIEW };
  p.$('credit-renewed-ok').fire('click');
  await tick();
  assert.deepEqual(p.posts(), [['period', { confirm: true }]]);
  assert.deepEqual(['credit-off', 'credit-error', 'credit-renewed'].map((id) => p.$(id).hidden), [true, true, true]);
  const map = new Function('tk', `${pageVar('CREDIT_API_ERRORS')}\nreturn CREDIT_API_ERRORS;`)((k) => k);
  assert.deepEqual(Object.keys(map).sort(), Object.keys(CREDIT_ERROR_MESSAGES).sort());
});

test('月費沒登入但勾著：環境頁與開始使用都說目前用 API 額度，不說暫停；沒勾照舊', () => {
  const claude = { state: 'not-logged-in', probing: false, fallback: {} };
  const go = (credit) => {
    const nodes = {};
    const $ = (id) => (nodes[id] ||= { hidden: false, textContent: '', className: '' });
    const env = {
      $, state: { comp: null, iso: { ok: true }, claude, credit, settings: {}, meta: {} }, t: (k) => k, tk: (k) => k, setTitle() {}, isoReasonText: () => '', claudeMissing: () => false,
      claudeFallbackText: () => 'PAUSED', formatSize: () => null, document: { documentElement: { getAttribute: () => null } }, scriptStatus: () => ({ key: 'x' }),
      validScriptVersion: () => null, readGuideDone: () => false, claudeRecheckBusy: false,
    };
    const names = Object.keys(env);
    new Function(...names, `${['guideEngineState', 'setGuideState', 'renderEnvInfo', 'renderGuide'].map(pageFn).join('')}${pageVar('GS_ENGINE')}renderEnvInfo(); renderGuide();`)(...names.map((k) => env[k]));
    return nodes;
  };
  const on = go({ enabled: true });
  assert.deepEqual([on['env-claude-reason'].hidden, on['env-claude-reason'].textContent, on['env-claude-fallback'].hidden, on['env-claude-fallback'].textContent, on['gs-engine'].textContent, on['gs-s4-ok'].hidden], [true, '', false, 'credit.noSub', 'credit.noSub', false]);
  for (const credit of [undefined, null, { enabled: false }]) {
    const off = go(credit);
    assert.deepEqual([off['env-claude-reason'].textContent, off['env-claude-fallback'].textContent, off['gs-engine'].textContent, off['gs-s4-ok'].hidden], ['gs.engineLogin', 'PAUSED', 'gs.engineLogin', true]);
  }
});

test('標記：金鑰欄是 password、不自動填；帳單連結由程式設成官方網址；確認框在分頁之外', () => {
  const tag = /<input[^>]*id="in-credit-key"[^>]*>/.exec(HTML)[0];
  assert.match(tag, /type="password"/);
  assert.match(tag, /autocomplete="off"/);
  assert.equal(page().$('credit-billing').href, BILLING);
  assert.match(/<a[^>]*id="credit-billing"[^>]*>/.exec(HTML)[0], /target="_blank" rel="noopener noreferrer"/);
  assert.ok(HTML.indexOf('<dialog') > HTML.indexOf('id="page-server"'));
  assert.equal(HTML.slice(HTML.indexOf('id="page-start"'), HTML.indexOf('<dialog')).split('<main').length, 1);
});

test('畫面文字：中文照定稿', () => {
  const z = I18N['zh-TW'];
  for (const [k, v] of Object.entries({
    'credit.use': '使用贈送的 API 額度', 'credit.useDesc': 'Claude 翻譯改扣每月贈送的 API 額度，用完自動改回月費。',
    'credit.confirm1': '請先到帳單頁看剩餘額度。', 'credit.confirm2': '確認沒有儲值、沒開自動加值，也不是後付帳單，否則用完會繼續扣錢，也不會通知。',
    'credit.ok': '確認勾選', 'credit.cancel': '取消', 'credit.usageNote': '估計值，不含其他程式用掉的。', 'credit.renewed': '新的一期，請到帳單頁確認額度已進來。',
  })) assert.equal(z[k], v, k);
});

test('額度用完自動取消而且沒勾：只寫已用、剩餘金額欄留空；重新勾選照舊（plans/yakuru-api-credit.md「做法」7）', async () => {
  const lang = 'zh-TW';
  const off = { at: '2026-12-20T00:00:00.000Z', reason: 'credit-exhausted' };
  const usageOnly = I18N[lang]['credit.usageOnly'].replace('{used}', '12.35');
  const full = '這期已用約 US$12.35，估計剩 US$187.66';
  const p = await opened();
  assert.equal(p.$('in-credit-left').value, '187.66');
  p.srv.view = { ...VIEW, spent: true, lastAutoOff: off };
  await p.refreshCredit();
  assert.deepEqual([p.$('credit-usage').textContent, p.$('in-credit-left').value], [usageOnly, '']);
  p.$('credit-period-save').fire('click');
  await tick();
  assert.deepEqual(p.posts(), []);
  p.srv.view = { ...VIEW, enabled: true, lastAutoOff: off };
  await p.refreshCredit();
  assert.deepEqual([p.$('credit-usage').textContent, p.$('in-credit-left').value], [full, '187.66']);
  const later = await opened({ view: { ...VIEW, lastAutoOff: off } });
  assert.deepEqual([later.$('credit-usage').textContent, later.$('in-credit-left').value], [full, '187.66'], '紀錄還在但已不是用完狀態');
  assert.equal(later.$('credit-off').hidden, false);
});

test('花費說明：三語都有、在額度卡那一列原說明下方、固定顯示（不受勾選狀態影響）；分頁名稱照頁面', () => {
  for (const [lang, cost, link] of [
    ['zh-TW', '花費看模型：Haiku 最省，Sonnet 約貴 20 倍、Opus 約貴 40 倍。', '可在「模型」分頁更改。'],
    ['en', 'Cost depends on the model: Haiku is cheapest, Sonnet costs about 20× and Opus about 40× as much.', 'Change it on the Models tab.'],
    ['ja', '料金はモデルで変わります。Haiku が最安で、Sonnet は約 20 倍、Opus は約 40 倍です。', '「モデル」タブで変更できます。'],
  ]) {
    assert.equal(I18N[lang]['credit.cost'], cost, lang);
    assert.equal(I18N[lang]['credit.costLink'], link, lang);
    assert.ok(link.includes(I18N[lang]['nav.models']), lang);
  }
  const line = '<div class="imt-row-desc"><span data-i18n="credit.cost"></span> <a href="#models" data-i18n="credit.costLink"></a></div>';
  const card = between('id="sec-credit"', 'id="st-credit"');
  assert.equal(card.split(line).length, 2);
  assert.ok(card.indexOf(line) > card.indexOf('data-i18n="credit.useDesc"'));
  assert.ok(card.indexOf(line) < card.indexOf('id="credit-plan"'));
  assert.doesNotMatch(block(), /credit\.cost/);
});
