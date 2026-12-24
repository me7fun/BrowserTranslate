'use strict';
/* 設定頁「使用哪個 AI」與跟著它的模型選單（plans/yakuru-other-ai.md「使用者看到的」、「實作時定案」）：抽出這一段程式，配假 DOM 與假伺服器執行 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const config = require('../config');

const HTML = fs.readFileSync(path.join(__dirname, '..', 'settings.html'), 'utf8');
const README = fs.readFileSync(path.join(__dirname, '..', '..', 'README.md'), 'utf8');
const I18N = JSON.parse(HTML.slice(HTML.indexOf('/* I18N_START */') + 16, HTML.indexOf('/* I18N_END */')));
const between = (a, b) => {
  const i = HTML.indexOf(a);
  const j = HTML.indexOf(b, i);
  assert.ok(i >= 0 && j > i, a);
  return HTML.slice(i, j);
};
const block = () => between('  /* ================= 使用哪個 AI', '  /* ================= Claude API 額度');
const pageFn = (name) => { const m = new RegExp(`\\n  (?:async )?function ${name}\\([\\s\\S]*?\\n  \\}\\n`).exec(HTML); assert.ok(m, name); return m[0]; };
const pageVar = (name) => { const m = new RegExp(`\\n  var ${name} = [\\s\\S]*?;[^\\n]*\\n`).exec(HTML); assert.ok(m, name); return m[0]; };
const tick = async () => { for (let i = 0; i < 6; i++) await new Promise((r) => setImmediate(r)); };

const NONE = { state: null, reasonCode: null, loginMethod: null, probing: false };
const MODELS = { claude: ['opus', 'sonnet', 'haiku'], gpt: ['gpt-luna', 'gpt-astra'], gemini: ['gemini-helium', 'gemini-carbon', 'gemini-neon'] };
const VIEW = { provider: 'claude', accepted: { gpt: false, gemini: false }, providers: { gpt: NONE, gemini: NONE }, models: MODELS, tasks: {} };
const CLAUDE_MODELS = { ...config.defaultConfig().models };
const allTo = (model) => ({ ...CLAUDE_MODELS, webpage: model, selection: model, input: model, write: model, subtitles: model });
const GPT_ON = { ...VIEW, provider: 'gpt', accepted: { gpt: true, gemini: false }, providers: { gpt: { ...NONE, state: 'ok' }, gemini: NONE } };

function page({ view = VIEW, models = CLAUDE_MODELS, old = false, lang = 'zh-TW' } = {}) {
  const nodes = {};
  const doc = { activeElement: null, hidden: false, ls: {}, addEventListener(type, fn) { (doc.ls[type] ||= []).push(fn); }, dispatchEvent: () => calls.push('saved-event') };
  const win = { ls: {}, addEventListener(type, fn) { (win.ls[type] ||= []).push(fn); } };
  const $ = (id) => (nodes[id] ||= {
    id, hidden: new RegExp(`id="${id}"[^>]*\\shidden`).test(HTML), textContent: '', className: '', disabled: false, ls: {}, children: [],
    addEventListener(type, fn) { (this.ls[type] ||= []).push(fn); },
    fire(type, o = {}) { for (const fn of this.ls[type] || []) fn({ target: this, preventDefault() {}, ...o }); },
    appendChild(c) { this.children.push(c); }, focus() { doc.activeElement = this; },
    open: false, showModal() { this.open = true; }, close() { if (this.open) { this.open = false; this.fire('close'); } },
  });
  const calls = [];
  const timers = [];
  const statuses = [];
  const srv = { view: structuredClone(view), models: { ...models }, fail: null, get: null };
  const state = {
    page: 'models', loaded: true, ai: null,
    settings: { models: { ...models }, live: { engine: 'claude' } }, meta: { allowedModels: MODELS.claude, plamoTasks: ['webpage', 'selection', 'input', 'subtitles'], googleTasks: ['webpage', 'selection', 'input', 'subtitles', 'write', 'live'] },
  };
  const dds = [];
  const env = {
    $, state, document: doc, window: win, LOAD_TIMEOUT_MS: 8000, tk: (k) => k, saveChain: Promise.resolve(), savesPending: 0,
    t: (k, vars) => { assert.ok(k in I18N[lang], k); return I18N[lang][k].replace(/\{(\w+)\}/g, (m, n) => (vars && n in vars ? String(vars[n]) : m)); },
    hasKey: (k) => k in I18N[lang], msg: (k) => () => k, hasOwn: Object.hasOwn, setRestart() {}, plamoPage: () => false, refreshLiveStatus() {},
    formatApiError: (e) => I18N[lang][`err.${e.code}`] || e.code, CustomEvent: class {},
    setStatus: (key, kind) => statuses.push([key, kind]), setErrorStatus: (key, e) => statuses.push([key, 'error', e.code]),
    renderAll() {}, renderWebpage() {}, renderWrite() {}, renderImage() {}, renderLive: () => calls.push('redraw'), renderModelOptions: () => calls.push('options'), renderClaudeMarks() {}, renderGuide() {}, renderChat() {},
    setTimeout: (fn, ms) => { timers.push({ fn, ms }); return timers.length; }, clearTimeout: (n) => { if (n) timers[n - 1].fn = null; },
    createDropdown: (o) => {
      const d = { el: {}, opts: [], value: null, disabled: false, setOptions(a) { d.opts = a; }, setValue(v) { d.value = v; }, setDisabled(v) { d.disabled = v; }, pick(v) { d.value = v; o.onChange(v); }, shown: () => (d.opts.find((x) => x.value === d.value) || {}).label };
      dds.push(d);
      return d;
    },
    api: async (method, p, body) => {
      calls.push([method, p, body]);
      if (p === '/api/settings') return { settings: { ...state.settings, models: { ...srv.models } } };
      if (old) throw Object.assign(new Error('x'), { code: 'NOT_FOUND' });
      if (method === 'GET' && srv.get) return srv.get();
      if (srv.fail) throw Object.assign(new Error('x'), { code: srv.fail });
      if (p === '/api/ai/provider') {
        if (body.accept) srv.view.accepted[body.provider] = true;
        srv.view.provider = body.provider;
        srv.models = body.provider === 'claude' ? { ...CLAUDE_MODELS } : allTo(MODELS[body.provider][0]);
      }
      return structuredClone(srv.view);
    },
  };
  const names = Object.keys(env);
  const fns = ['save', 'modelOptions', 'plamoSelectable', 'plamoTaskList', 'liveAvailable', 'lv', 'imageAvailable', 'img', 'mangaLocalInstalled', 'compAvailable', 'imgTranslatorOptions'].map(pageFn).join('');
  const vars = ['MODEL_LABELS', 'AI_MODEL_LABELS'].map(pageVar).join('');
  const out = new Function(...names, `${vars}${fns}${block()}\nreturn { refreshAi, renderAi, modelOptions, aiOptions, AI_TAGS, AI_COMPARE_URL };`)(...names.map((k) => env[k]));
  const sent = () => calls.filter((c) => Array.isArray(c) && c[1] !== '/api/settings' && c[0] === 'POST').map((c) => [c[1], c[2]]);
  const gets = () => calls.filter((c) => c[0] === 'GET' && c[1] === '/api/ai').length;
  return { $, state, srv, calls, timers, statuses, doc, win, sent, gets, dd: dds[0], ...out, menu: (task) => out.modelOptions(task, state.settings.models[task], true, state.meta) };
}
async function opened(o) { const p = page(o); await p.refreshAi(); return p; }
const labels = (list) => list.map((o) => o.label);

test('舊伺服器（404）：整塊不顯示、模型選單和以前一模一樣；讀不到時保留上次', async () => {
  const p = await opened({ old: true });
  assert.deepEqual(['sec-ai', 'm-ai-help', 'm-ai-image', 'm-ai-live', 'models-desc'].map((id) => p.$(id).hidden), [true, true, true, true, false]);
  assert.deepEqual(p.menu('webpage'), [
    { value: 'opus', label: 'Opus' }, { value: 'sonnet', label: 'Sonnet' }, { value: 'haiku', label: 'Haiku' },
    { value: 'plamo', label: 'PLaMo 3（本機）' }, { value: 'google', label: 'Google 翻譯（免費，內容送到 Google）', short: 'Google 翻譯' },
  ]);
  const q = await opened({ view: GPT_ON });
  q.srv.fail = 'NETWORK';
  await q.refreshAi();
  assert.equal(q.$('sec-ai').hidden, false);
});

test('選 Claude：只多選 AI 與短標；圖片、直播的選單照舊；沒有狀態行', async () => {
  const p = await opened();
  assert.deepEqual([p.$('sec-ai').hidden, p.dd.value, p.$('ai-state').hidden, p.$('ai-recheck').hidden, p.$('m-ai-image').hidden, p.$('models-desc').hidden], [false, 'claude', true, true, true, false]);
  assert.deepEqual(labels(p.menu('webpage')), ['Opus：稍慢，較準', 'Sonnet：快，較準', 'Haiku：慢，人名偶爾錯', 'PLaMo 3（本機）：快，俚語易錯', 'Google 翻譯（免費，內容送到 Google）：快，準度普通']);
  assert.equal(p.menu('webpage')[4].short, 'Google 翻譯：快，準度普通');
  assert.equal(labels(p.menu('subtitles'))[2], 'Haiku：快，人名偶爾錯', '網頁以外 Haiku 是快的');
  assert.deepEqual(labels(p.menu('image')), ['Opus', 'Sonnet', 'Haiku']);
  assert.deepEqual(labels(p.menu('live')).slice(0, 3), ['Opus', 'Sonnet', 'Haiku']);
});

test('模型短標：三語的 Opus、Google 是新說法；整份字典沒有「沒測過」；沒有短標的模型只顯示名稱、沒有冒號', async () => {
  const want = { 'zh-TW': ['稍慢，較準', '快，準度普通'], en: ['mid-speed, accurate', 'fast, fair accuracy'], ja: ['やや遅い・より正確', '速い・精度は普通'] };
  for (const [lang, [opus, google]] of Object.entries(want)) {
    assert.deepEqual([I18N[lang]['ai.tagSlightlySlow'], I18N[lang]['ai.tagGoogle']], [opus, google], lang);
    assert.ok(!('ai.tagUntested' in I18N[lang]), `${lang} ai.tagUntested`);
  }
  assert.doesNotMatch(HTML, /沒測過|準度沒測|untested|未検証|tagUntested/i);
  for (const lang of Object.keys(I18N)) {
    const p = await opened({ lang });
    const list = p.aiOptions('webpage', 'opus', [{ value: 'opus', label: 'Opus' }, { value: 'new-model', label: 'New Model' }, { value: 'x', label: 'X', short: 'x' }]);
    assert.deepEqual(list.slice(1), [{ value: 'new-model', label: 'New Model' }, { value: 'x', label: 'X', short: 'x' }], lang);
    assert.doesNotMatch(JSON.stringify(list.slice(1)), /：|: |undefined/, lang);
  }
});

test('第一次選 GPT：先跳確認框、焦點在取消；取消、Esc、點外面都不送而且下拉回到 Claude', async () => {
  const p = await opened();
  const dlg = p.$('ai-dialog');
  for (const cancel of [
    () => p.$('ai-cancel').fire('click'),
    () => dlg.close(),
    () => { dlg.fire('pointerdown'); dlg.fire('click'); },
  ]) {
    p.dd.pick('gpt');
    assert.deepEqual([dlg.open, p.doc.activeElement.id], [true, 'ai-cancel']);
    cancel();
    await tick();
    assert.deepEqual([dlg.open, p.dd.value, p.sent()], [false, 'claude', []]);
  }
  p.dd.pick('gpt');
  assert.deepEqual([1, 2, 3].map((n) => (p.$(`ai-dialog-${n}`).hidden ? null : p.$(`ai-dialog-${n}`).textContent)), ['內容會送到 OpenAI，用你的 ChatGPT 額度。', '官方沒寫明能不能這樣用。', null]);
  assert.equal(p.$('ai-terms').href, 'https://openai.com/policies/terms-of-use/');
  p.$('ai-cancel').fire('click');
  p.dd.pick('gemini');
  assert.equal([1, 2, 3].map((n) => p.$(`ai-dialog-${n}`).textContent).join(''),
    '內容會送到 Google，可能被用來改進產品；這台電腦上的對話紀錄用完會自動刪，但會留下編號和時間。官方沒寫明能不能這樣用，違規可能被停用 Antigravity。工具已設定擋下，但無法自動確認全部關好。');
  assert.equal(p.$('ai-terms').href, 'https://antigravity.google/terms');
  p.win.ls.hashchange[0]();
  assert.equal(dlg.open, false, '離開分頁就關掉');
});

test('確認才送 accept；伺服器一起改的模型重讀回來、通知腳本；第二次換不用再確認；換回 Claude 直接送', async () => {
  const p = await opened();
  p.dd.pick('gpt');
  p.$('ai-ok').fire('click');
  assert.equal(p.$('ai-dialog').open, false);
  assert.equal(p.dd.disabled, true, '送出中不能再換');
  await tick();
  assert.deepEqual(p.sent(), [['/api/ai/provider', { provider: 'gpt', accept: true }]]);
  assert.deepEqual([p.dd.value, p.dd.disabled, p.state.settings.models.webpage, p.state.settings.models.image], ['gpt', false, 'gpt-luna', 'opus']);
  assert.ok(p.calls.includes('saved-event') && p.calls.includes('redraw'));
  p.dd.pick('claude');
  await tick();
  p.dd.pick('gpt');
  assert.equal(p.$('ai-dialog').open, false);
  await tick();
  assert.deepEqual(p.sent().slice(1), [['/api/ai/provider', { provider: 'claude' }], ['/api/ai/provider', { provider: 'gpt' }]]);
});

test('送出失敗：下拉回到伺服器上的 AI、顯示錯誤；伺服器說沒同意就再問一次', async () => {
  const p = await opened();
  p.dd.pick('gemini');
  p.srv.fail = 'CONFIG_WRITE_FAILED';
  p.$('ai-ok').fire('click');
  await tick();
  assert.deepEqual([p.dd.value, p.statuses.at(-1)], ['claude', ['ai', 'error', 'CONFIG_WRITE_FAILED']]);
  const q = await opened({ view: { ...VIEW, accepted: { gpt: true, gemini: false } } });
  q.srv.fail = 'AI_NOT_ACCEPTED';
  q.dd.pick('gpt');
  await tick();
  assert.equal(q.$('ai-dialog').open, true);
});

test('換 AI 成功才發一次 yakuru:settings-saved；伺服器拒絕（409）不發', async () => {
  const saved = (p) => p.calls.filter((c) => c === 'saved-event').length;
  const p = await opened({ view: { ...VIEW, accepted: { gpt: true, gemini: false } } });
  p.srv.fail = 'AI_NOT_ACCEPTED';
  p.dd.pick('gpt');
  await tick();
  assert.equal(saved(p), 0);
  p.srv.fail = null;
  p.$('ai-ok').fire('click');
  await tick();
  assert.equal(saved(p), 1);
});

test('選 GPT／Gemini：選單只列那一家＋PLaMo、Google；寫作沒有 PLaMo；圖片、直播各一句、選單照舊', async () => {
  const g = await opened({ view: GPT_ON, models: allTo('gpt-astra') });
  assert.deepEqual(labels(g.menu('webpage')).slice(0, 3), ['GPT 5.6 Luna：慢，人名偶爾錯', 'GPT 6 Astra：慢，較準', 'PLaMo 3（本機）：快，俚語易錯']);
  assert.deepEqual(g.menu('write').map((o) => o.value), ['gpt-luna', 'gpt-astra', 'google']);
  assert.deepEqual(labels(g.menu('image')), ['Opus', 'Sonnet', 'Haiku']);
  g.state.settings.image = { translator: 'claude' };
  g.state.meta.mangaLocal = { installed: true };
  assert.deepEqual(g.menu('image').map((o) => o.value), ['opus', 'sonnet', 'haiku', 'plamo', 'google'], '圖片：不列 GPT，可選 PLaMo、Google');
  assert.deepEqual([g.$('m-ai-image').hidden, g.$('m-ai-live').hidden, g.$('models-desc').hidden], [false, false, true]);
  const m = await opened({ view: { ...VIEW, provider: 'gemini', accepted: { gpt: false, gemini: true }, models: undefined }, models: allTo('gemini-helium') });
  assert.deepEqual(labels(m.menu('input')).slice(0, 3), ['Gemini Helium：慢，較準', 'Gemini Carbon：更慢，較準', 'Gemini Neon：最慢，較準'], '伺服器沒給清單也列得出來');
});

test('停用的用途顯示「請重新選擇」、不能選它；沒同意的 AI 不列模型、AI 下拉也要重選；讀到之前不當成別的模型', async () => {
  const p = await opened({ view: GPT_ON, models: { ...allTo('gpt-astra'), webpage: 'ai-disabled', selection: 'haiku' } });
  assert.deepEqual(p.menu('webpage').at(-1), { value: 'ai-disabled', label: '請重新選擇', disabled: true, noDot: true });
  assert.deepEqual(p.menu('selection').at(-1), { value: 'haiku', label: '請重新選擇', disabled: true, noDot: true }, '和目前的 AI 不合');
  assert.equal(p.menu('input').some((o) => o.label === '請重新選擇'), false);
  const q = await opened({ view: { ...GPT_ON, accepted: { gpt: false, gemini: false } }, models: allTo('ai-disabled') });
  assert.deepEqual(q.menu('webpage').map((o) => o.value), ['plamo', 'google', 'ai-disabled']);
  assert.equal(q.dd.shown(), '請重新選擇');
  q.dd.pick('gpt');
  assert.equal(q.$('ai-dialog').open, true);
  const early = page({ models: { ...allTo('gpt-astra'), input: 'ai-disabled' } });
  assert.deepEqual([early.menu('webpage').at(-1).label, early.menu('input').at(-1).label], ['GPT 6 Astra', '請重新選擇']);
});

test('狀態行：每種狀態一句；API 金鑰登入註明收費；全域指示檔說明原因', async () => {
  const text = async (provider, info) => {
    const p = await opened({ view: { ...VIEW, provider, accepted: { gpt: true, gemini: true }, providers: { ...VIEW.providers, [provider]: { ...NONE, ...info } } } });
    return [p.$('ai-state').textContent, p.$('ai-billing').hidden];
  };
  assert.deepEqual(await text('gpt', {}), ['還沒檢查。', true]);
  assert.deepEqual(await text('gpt', { state: 'ok', loginMethod: 'api-key' }), ['可以使用。', false]);
  assert.deepEqual(await text('gpt', { state: 'missing' }), ['沒安裝 Codex，裝好後按「重新檢查」。', true]);
  assert.deepEqual(await text('gpt', { state: 'not-logged-in' }), ['還沒登入：在終端機執行 codex login，再按「重新檢查」。', true]);
  assert.deepEqual(await text('gemini', { state: 'not-logged-in' }), ['還沒登入：在終端機執行 agy login，再按「重新檢查」。', true]);
  assert.deepEqual(await text('gpt', { state: 'unusable', reasonCode: 'USER_INSTRUCTIONS' }), ['不能用：你有 Codex 全域指示檔（AGENTS.md），會一起送出。', true]);
  assert.deepEqual(await text('gpt', { state: 'unusable', reasonCode: 'AI_MODEL_UNAVAILABLE' }), ['目前不能用這個模型，請換一個', true]);
  assert.deepEqual(await text('gemini', { state: 'unusable', reasonCode: 'TOOLS_NOT_BLOCKED' }), ['現在不能用，請按「重新檢查」。', true]);
  assert.deepEqual(await text('gpt', { state: 'unusable', reasonCode: 'TIMEOUT' }), ['現在不能用，請按「重新檢查」。', true], '檢查逾時不寫成翻譯逾時');
  assert.deepEqual(await text('gemini', { probing: true }), ['檢查中…', true]);
});

test('重新檢查：目前的 AI 與確認框裡的 AI 都可以查；失敗寫在狀態行；比它舊的讀取丟掉', async () => {
  const p = await opened({ view: GPT_ON, models: allTo('gpt-astra') });
  p.srv.view.providers.gpt = { ...NONE, state: 'not-logged-in' };
  p.$('ai-recheck').fire('click');
  assert.deepEqual([p.$('ai-state').textContent, p.$('ai-recheck').disabled], ['檢查中…', true]);
  await tick();
  assert.deepEqual(p.sent(), [['/api/ai/recheck', { provider: 'gpt' }]]);
  assert.match(p.$('ai-state').textContent, /codex login/);
  p.srv.fail = 'NETWORK';
  p.$('ai-recheck').fire('click');
  await tick();
  assert.equal(p.$('ai-state').textContent, I18N['zh-TW']['err.NETWORK']);
  p.srv.fail = null;
  p.dd.pick('gemini');
  assert.equal(p.$('ai-dialog-state').textContent, '還沒檢查。');
  p.srv.view.providers.gemini = { ...NONE, state: 'missing' };
  p.$('ai-dialog-recheck').fire('click');
  await tick();
  assert.deepEqual(p.sent().at(-1), ['/api/ai/recheck', { provider: 'gemini' }]);
  assert.match(p.$('ai-dialog-state').textContent, /Antigravity CLI/);
  assert.deepEqual([p.$('ai-dialog').open, p.dd.value], [true, 'gemini']);
  p.$('ai-cancel').fire('click');

  let late;
  p.srv.get = () => new Promise((r) => { late = r; });
  const stale = p.refreshAi();
  p.dd.pick('claude');
  await tick();
  late(GPT_ON);
  await stale;
  assert.equal(p.dd.value, 'claude');
});

test('只在正在檢查時隔一段時間再讀，有上限；離開模型分頁就停；回到分頁才重讀', async () => {
  const p = await opened({ view: { ...GPT_ON, providers: { gpt: { ...NONE, probing: true }, gemini: NONE } }, models: allTo('gpt-astra') });
  let n = 0;
  while (p.timers.at(-1).fn && n < 500) { const f = p.timers.at(-1).fn; p.timers.at(-1).fn = null; await f(); n++; }
  assert.equal(n, 150);
  const s = await opened();
  s.dd.pick('gpt');
  s.srv.view.providers.gpt = { ...NONE, state: 'ok' };
  s.$('ai-ok').fire('click');
  await tick();
  assert.equal(s.timers.filter((t) => t.fn).length, 1, '剛換完再讀一次');
  await s.timers.find((t) => t.fn).fn();
  assert.equal(s.gets(), 2);
  const q = await opened({ view: GPT_ON });
  assert.equal(q.timers.length, 0);
  q.state.page = 'env';
  q.doc.ls.visibilitychange[0]();
  assert.equal(q.gets(), 1);
  q.state.page = 'models';
  q.doc.ls.visibilitychange[0]();
  assert.equal(q.gets(), 2);
  assert.match(pageFn('route'), /page === 'models'\) refreshAi\(\);/);
  assert.match(pageFn('load'), /state\.page !== 'models'\) refreshAi\(\);/);
  assert.doesNotMatch(block(), /setInterval|\bconfirm\(|localStorage/);
});

test('思考開關：GPT／Gemini 停用並說明；Claude 照舊；四個有思考開關的功能都有這一行', () => {
  const go = (engine) => {
    const n = { sw: {}, note: {}, 'note-google': {}, 'note-ai': {} };
    new Function('$', `${pageFn('markThinkingNA')}markThinkingNA('sw', 'note', ${JSON.stringify(engine)});`)((id) => n[id]);
    return [n.sw.disabled, n['note-ai'].hidden];
  };
  for (const m of ['gpt-luna', 'gpt-astra', 'gemini-helium', 'gemini-neon']) assert.deepEqual(go(m), [true, false], m);
  assert.deepEqual(go('haiku'), [false, true]);
  assert.deepEqual(go('google'), [true, true]);
  for (const id of ['wp', 'sel', 'wrt', 'sub']) assert.equal(HTML.split(` id="${id}-thinking-na-ai"`).length, 2, id);
});

test('選了 GPT 的功能不算「需要 Claude Code」', () => {
  const uses = new Function('modelValue', `${pageFn('claudeUsesTask')}return claudeUsesTask;`)((task, s) => s[task]);
  assert.deepEqual(['haiku', 'gpt-astra', 'gemini-helium', 'ai-disabled', 'google'].map((m) => uses('x', { x: m })), [true, false, false, false, false]);
  const gate = (write, ai) => {
    const n = {};
    const $ = (id) => (n[id] ||= {});
    const env = { $, state: { settings: {}, ai }, claudeMissing: () => true, mdl: () => ({ write }), lv: () => ({ engine: 'google' }), claudeOnlyTask: () => false };
    new Function(...Object.keys(env), `${pageFn('renderClaudeMarks')}renderClaudeMarks();`)(...Object.values(env));
    return [n['wrt-claude-gate'].hidden, n['env-claude-banner'].hidden, n['img-claude-gate'].hidden];
  };
  assert.deepEqual(gate('gpt-astra', GPT_ON), [true, true, false]);
  assert.deepEqual(gate('sonnet', VIEW), [false, false, false]);
});

test('代號、短標、文案：和伺服器的清單一致；中日短標 10 個字內；三語都有；「怎麼選」連到 README 真的有的標題', () => {
  const p = page();
  const known = [...config.ALLOWED_MODELS, ...Object.values(config.AI_MODELS || { a: ['gpt-luna', 'gpt-astra'], b: MODELS.gemini }).flat(), 'google', 'plamo'];
  assert.deepEqual(Object.keys(p.AI_TAGS).sort(), known.sort());
  for (const lang of Object.keys(I18N)) for (const k of Object.values(p.AI_TAGS)) assert.ok(I18N[lang][k].length <= (lang === 'en' ? 20 : 10), `${lang} ${k} ${I18N[lang][k]}`);
  for (const code of ['AI_NOT_FOUND', 'AI_NOT_LOGGED_IN', 'AI_MODEL_UNAVAILABLE', 'AI_QUOTA', 'AI_RATE_LIMITED', 'AI_FAILED', 'AI_NOT_ACCEPTED', 'AI_DISABLED']) {
    for (const lang of Object.keys(I18N)) assert.ok(I18N[lang][`err.${code}`], `${lang} ${code}`);
  }
  for (const lang of ['en', 'ja']) {
    assert.match(I18N[lang]['ai.gemini1'], /Google/);
    assert.match(I18N[lang]['ai.gemini2'], /Antigravity/);
  }
  assert.equal(p.$('ai-compare').href, `https://github.com/me7fun/BrowserTranslate#${encodeURIComponent('怎麼選')}`);
  assert.match(README, /^#{2,3} 怎麼選$/m);
  assert.ok(HTML.indexOf('id="sec-ai"') < HTML.indexOf('id="sec-vram"'), '在模型分頁最上面');
  const ids = [...block().matchAll(/\$\('([\w-]+)'\)/g)].map((m) => m[1]);
  for (const id of ids) assert.equal(HTML.split(` id="${id}"`).length, 2, id);
});

test('只有目前的 AI 是 Gemini 才寫「不會自動查作品譯名」', async () => {
  const on = { ...VIEW, provider: 'gemini', accepted: { gpt: false, gemini: true } };
  assert.equal((await opened({ view: on })).$('ai-gemini-note').hidden, false);
  for (const o of [{}, { view: GPT_ON }, { old: true }]) assert.equal((await opened(o)).$('ai-gemini-note').hidden, true);
  assert.match(HTML, /id="ai-gemini-note" data-i18n="ai\.geminiNote" hidden/);
  assert.deepEqual(['zh-TW', 'en', 'ja'].map((l) => I18N[l]['ai.geminiNote']), ['不會自動查作品譯名。', "Doesn't look up title-specific names.", '作品の訳名は自動で調べません。']);
});

test('會依所選模型而不同的說明不指名 Claude，但仍寫明送給誰（三語一致）', () => {
  const to = { 'zh-TW': /送給選用的 AI 或翻譯服務/, en: /the AI or translation service you chose/, ja: /選んだ AI か翻訳サービス/ };
  for (const lang of Object.keys(to)) {
    for (const k of ['sel.clickDesc', 'sel.hoverDesc', 'sel.directDesc', 'inp.enabledDesc', 'wrt.enabledDesc']) {
      assert.match(I18N[lang][k], to[lang], `${lang} ${k}`);
      assert.doesNotMatch(I18N[lang][k], /Claude/, `${lang} ${k}`);
    }
    for (const k of ['wrt.desc', 'webpage.autoDesc', 'webpage.bottomDesc', 'cache.desc', 'wrt.googleOnly', 'models.googleLimitWrite', 'err.PLAMO_MISSING', 'err.PLAMO_LOAD_FAILED', 'err.PLAMO_CRASHED']) {
      assert.doesNotMatch(I18N[lang][k], /Claude/, `${lang} ${k}`);
    }
    assert.match(I18N[lang]['prefs.workTermsDesc'], /GPT[\s\S]*Gemini|Gemini[\s\S]*GPT/, `${lang} 查譯名的不只 Claude`);
    assert.match(I18N[lang]['live.desc'], /Claude[\s\S]{0,40}PLaMo 3[\s\S]{0,40}Google/, `${lang} 直播能選的三種都寫`);
  }
});

test('開始使用第 4 步：短，寫出沒有 Claude 可改用 GPT、Gemini、Google 翻譯，Google 的寫作只能翻譯，圖片要 Claude 或「本機」', () => {
  const max = { 'zh-TW': 130, en: 360, ja: 180 };
  const image = { 'zh-TW': /圖片翻譯要 Claude，或先裝「漫畫本機翻譯」/, en: /Image translation needs Claude, or the "Local manga translation" component/, ja: /画像翻訳には Claude か「漫画のローカル翻訳」が必要です/ };
  const write = { 'zh-TW': /寫作輔助用 Google 只能翻譯/, en: /with Google, the writing assistant can only translate/, ja: /文章作成アシストは Google では翻訳のみ/ };
  for (const lang of Object.keys(max)) {
    const s = I18N[lang]['gs.s4Desc'];
    for (const w of ['Claude Code', 'GPT', 'Gemini', 'Google', 'NVIDIA']) assert.ok(s.includes(w), `${lang} 缺 ${w}`);
    assert.match(s, image[lang], lang);
    assert.match(s, write[lang], lang);
    assert.ok(s.length <= max[lang], `${lang} 太長：${s.length}`);
  }
});
