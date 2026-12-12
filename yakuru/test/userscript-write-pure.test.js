'use strict';
// 寫作輔助（第六階段第 2 批）的純邏輯：設定區塊與快照、網站判斷、快速鍵、參考內容截斷、回應判定、提示文字。
// 常數以伺服器端（config.js、write.js）為正本：兩邊不一致時這裡會失敗。
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const us = require(path.join(__dirname, '..', 'userscript', 'translate.user.js'));
const config = require('../config');
const write = require('../write');

const SECRET = 'f'.repeat(64);
const LANGS = ['zh-TW', 'en', 'ja'];
const WRITE = { enabled: false, shortcut: 'Alt+J', targetLang: 'ja', tone: 'formal', thinking: false, blockedSites: ['x.com'] };
const settingsWith = (write = WRITE, extra = {}) => ({
  token: SECRET,
  general: { targetLang: 'zh-TW', uiLang: 'en', displayMode: 'dual', disabledSites: ['off.com'] },
  timeouts: { webpage: 60, selection: 30, input: 30, write: 90 },
  ...(write ? { write } : {}),
  ...extra,
});

test('常數：路徑、上限、快速鍵、輸出語言、語氣、動作與伺服器 config.js／write.js 一致；預設值照 config.js 的 write 區塊', () => {
  assert.equal(us.WRITE_PATH, '/write');
  assert.equal(us.WRITE_MAX_CHARS, write.MAX_TEXT_CHARS);
  assert.equal(us.WRITE_REFERENCE_MAX_CHARS, write.MAX_REFERENCE_CHARS);
  assert.deepEqual([...us.WRITE_SHORTCUTS], [...config.WRITE_SHORTCUTS]);
  assert.deepEqual([...us.WRITE_TARGET_LANGS], [...config.WRITE_TARGET_LANGS]);
  assert.deepEqual([...us.WRITE_TONES], [...config.WRITE_TONES]);
  assert.deepEqual([...us.WRITE_ACTIONS], [...write.WRITE_ACTIONS]);
  assert.ok(!us.WRITE_SHORTCUTS.includes('Alt+A') && !us.WRITE_SHORTCUTS.some((s) => us.INPUT_SHORTCUTS.includes(s) && s !== 'off'), '不和網頁翻譯、輸入框翻譯撞鍵');
  const def = config.defaultConfig().write;
  for (const k of ['enabled', 'shortcut', 'targetLang', 'tone']) assert.equal(us.DEFAULT_WRITE[k], def[k], k);
  assert.deepEqual([...us.DEFAULT_WRITE.blockedSites], def.blockedSites);
  // 瀏覽器端的等待上限＝伺服器 timeouts.write 預設＋15 秒（和輸入框翻譯同一套算法）
  assert.equal(us.WRITE_TIMEOUT_EXTRA_MS, us.INPUT_TIMEOUT_EXTRA_MS);
  assert.equal(us.writeSettingsView(null).timeoutMs, config.defaultConfig().timeouts.write * 1000 + 15000);
});

test('writeBlockOf：逐欄白名單、不合法用預設；沒有 write 區塊 → null；思考開關不進來（只有伺服器用）', () => {
  assert.deepEqual(us.writeBlockOf(settingsWith()), { enabled: false, shortcut: 'Alt+J', targetLang: 'ja', tone: 'formal', blockedSites: ['x.com'] });
  assert.deepEqual(us.writeBlockOf(settingsWith({ enabled: 'yes', shortcut: 'Alt+A', targetLang: 'fr', tone: 'rude', blockedSites: [1, 'a.com'] })),
    { enabled: true, shortcut: 'Alt+W', targetLang: 'auto', tone: 'neutral', blockedSites: ['a.com'] });
  assert.equal(us.writeBlockOf(settingsWith('auto')), null, 'write 是字串');
  for (const s of [null, undefined, {}, { general: {} }, { write: null }, { write: [] }, { write: 'x' }]) assert.equal(us.writeBlockOf(s), null, JSON.stringify(s));
  assert.equal('thinking' in us.writeBlockOf(settingsWith()), false);
});

test('writeSettingsView：known 分得出「伺服器有沒有 write」；逾時＝timeouts.write＋15 秒；共用 general.disabledSites 與 uiLang', () => {
  const v = us.writeSettingsView(settingsWith());
  assert.deepEqual(v, {
    known: true, uiLang: 'en', disabledSites: ['off.com'], enabled: false, shortcut: 'Alt+J', targetLang: 'ja', tone: 'formal',
    blockedSites: ['x.com'], timeoutMs: 90 * 1000 + 15000, model: '',
  });
  const old = us.writeSettingsView(settingsWith(null));
  assert.equal(old.known, false);
  assert.equal(old.shortcut, 'Alt+W', '不知道時用預設快速鍵認鍵');
  assert.equal(old.enabled, true);
  assert.deepEqual(old.blockedSites, []);
  assert.equal(us.writeSettingsView(settingsWith(WRITE, { timeouts: { write: 0 } })).timeoutMs, 75000, '不合法的逾時用預設 60 秒');
  assert.equal(us.writeSettingsView(settingsWith(WRITE, { timeouts: { write: 3600 } })).timeoutMs, 3600 * 1000 + 15000);
});

test('settingsCacheFrom／writeCacheView：快照多一個 write 區塊（白名單、無通行碼）；讀回＝writeSettingsView(原設定)（逾時除外）；舊快照、壞資料 → known:false', () => {
  const s = settingsWith({ ...WRITE, token: SECRET, passcode: SECRET });
  const cache = us.settingsCacheFrom(s);
  assert.deepEqual(cache.write, { enabled: false, shortcut: 'Alt+J', targetLang: 'ja', tone: 'formal', blockedSites: ['x.com'] });
  assert.ok(!JSON.stringify(cache).includes(SECRET), '快照不含通行碼');
  const back = us.writeCacheView(JSON.stringify(cache));
  const want = us.writeSettingsView(s);
  assert.deepEqual({ ...back, timeoutMs: 0 }, { ...want, timeoutMs: 0 });
  assert.equal(back.timeoutMs, 75000, '快照沒有 timeouts：一律預設');
  assert.deepEqual(us.writeCacheView(cache), back, '物件與 JSON 字串都收');
  assert.equal(us.settingsCacheFrom(settingsWith(null)).write, null, '伺服器沒有 write 區塊 → null');
  const { write: _drop, ...oldCache } = cache; // eslint-disable-line no-unused-vars
  for (const raw of [undefined, null, '', 'not json', 42, '[]', { ...cache, schema: 2 }, oldCache, { ...cache, write: null }]) {
    assert.equal(us.writeCacheView(raw).known, false, JSON.stringify(raw));
  }
});

test('writeSiteReason：關閉 → off；全站停用 → site-disabled；寫作輔助停用 → site-blocked（含子網域）；快速鍵不使用 → trigger-off', () => {
  const base = us.writeSettingsView(settingsWith({ ...WRITE, enabled: true, blockedSites: ['blocked.com'] }));
  assert.equal(us.writeSiteReason('example.com', base), null);
  assert.equal(us.writeSiteReason('example.com', { ...base, enabled: false }), 'off');
  assert.equal(us.writeSiteReason('www.off.com', base), 'site-disabled');
  assert.equal(us.writeSiteReason('a.blocked.com', base), 'site-blocked');
  assert.equal(us.writeSiteReason('example.com', { ...base, shortcut: 'off' }), 'trigger-off');
  assert.equal(us.writeSiteReason('example.com', null), null, '沒有設定 → 預設值（可以用）');
});

test('matchWriteShortcut：看 code 與四個修飾鍵完全相同；off 與不認得的值一律不中', () => {
  const ev = (o) => ({ code: 'KeyW', altKey: false, ctrlKey: false, shiftKey: false, metaKey: false, ...o });
  assert.equal(us.matchWriteShortcut(ev({ altKey: true }), 'Alt+W'), true);
  assert.equal(us.matchWriteShortcut(ev({ altKey: true, key: 'Σ' }), 'Alt+W'), true, '看 code 不看 key（macOS Option）');
  assert.equal(us.matchWriteShortcut(ev({ altKey: true, ctrlKey: true }), 'Alt+W'), false, 'AltGr');
  assert.equal(us.matchWriteShortcut(ev({ altKey: true, shiftKey: true }), 'Alt+W'), false);
  assert.equal(us.matchWriteShortcut(ev({ altKey: true, shiftKey: true }), 'Alt+Shift+W'), true);
  assert.equal(us.matchWriteShortcut(ev({ altKey: true, metaKey: true }), 'Alt+W'), false);
  assert.equal(us.matchWriteShortcut(ev({}), 'Alt+W'), false);
  assert.equal(us.matchWriteShortcut(ev({ code: 'KeyJ', altKey: true }), 'Alt+J'), true);
  assert.equal(us.matchWriteShortcut(ev({ altKey: true }), 'off'), false);
  assert.equal(us.matchWriteShortcut(ev({ code: 'KeyE', altKey: true }), 'Alt+E'), false, 'Alt+E 不在清單（Edge 的選單鍵）');
  assert.equal(us.matchWriteShortcut(null, 'Alt+W'), false);
});

test('trimWriteReference：6000 以內原樣；超過只留前面、不切在代理對中間', () => {
  assert.deepEqual(us.trimWriteReference('abc'), { text: 'abc', trimmed: false });
  const exact = 'x'.repeat(6000);
  assert.deepEqual(us.trimWriteReference(exact), { text: exact, trimmed: false });
  const long = 'y'.repeat(7000);
  assert.deepEqual(us.trimWriteReference(long), { text: 'y'.repeat(6000), trimmed: true });
  // 第 6000 個 UTF-16 單位是代理對的前半：退一格
  const emoji = `${'z'.repeat(5999)}😀tail`;
  const r = us.trimWriteReference(emoji);
  assert.equal(r.trimmed, true);
  assert.equal(r.text, 'z'.repeat(5999));
  assert.deepEqual(us.trimWriteReference('a😀b', 2), { text: 'a', trimmed: true });
  assert.deepEqual(us.trimWriteReference(null), { text: '', trimmed: false });
});

test('validateWriteResult／writeOutcome：只取 text；各種失敗對到提示鍵（FEATURE_DISABLED 先於「403＝通行碼不對」；被中止＝不提示）', () => {
  assert.deepEqual(us.validateWriteResult({ text: 'Hi', extra: 1 }), { text: 'Hi' });
  for (const bad of [null, {}, { text: '' }, { text: '  ' }, { text: 3 }, []]) assert.equal(us.validateWriteResult(bad), null, JSON.stringify(bad));
  const ok = us.writeOutcome({ status: 200, json: { text: 'Done' } });
  assert.deepEqual(ok, { ok: true, result: { text: 'Done' } });
  const cases = [
    [{ failure: 'abort' }, null],
    [{ failure: 'timeout' }, 'wrtTimeout'],
    [{ failure: 'network' }, 'serverDown'],
    [{ status: 200, json: { nope: 1 } }, 'wrtFailed'],
    [{ status: 403, json: { error: { code: 'FEATURE_DISABLED' } } }, 'wrtDisabled'],
    [{ status: 403, json: { error: { code: 'FORBIDDEN' } } }, 'badToken'],
    [{ status: 401, json: { error: { code: 'UNAUTHORIZED' } } }, 'badToken'],
    [{ status: 404 }, 'serverOutdated'],
    [{ status: 413, json: { error: { code: 'PAYLOAD_TOO_LARGE' } } }, 'wrtTooLong'],
    [{ status: 503, json: { error: { code: 'QUEUE_FULL' } } }, 'wrtBusy'],
    [{ status: 503, json: { error: { code: 'ISOLATION_CHECK_FAILED' } } }, 'isolationFailed'],
    [{ status: 503, json: { error: { code: 'SHUTTING_DOWN' } } }, 'serverDown'],
    [{ status: 504, json: { error: { code: 'TIMEOUT' } } }, 'wrtTimeout'],
    [{ status: 502, json: { error: { code: 'SCHEMA_MISMATCH' } } }, 'wrtFailed'],
    [{ status: 502, json: { error: { code: 'INVALID_MODEL_JSON' } } }, 'wrtFailed'],
    [{ status: 500 }, 'wrtFailed'],
  ];
  for (const [raw, key] of cases) {
    const out = us.writeOutcome(raw);
    assert.equal(out.ok, false, JSON.stringify(raw));
    assert.equal(out.key, key, JSON.stringify(raw));
  }
  assert.equal(us.writeOutcome({ status: 403, json: { error: { code: 'FEATURE_DISABLED' } } }).code, 'FEATURE_DISABLED');
  // 伺服器端真的會回這些代碼（write.js 的對外錯誤表）
  for (const code of ['QUEUE_FULL', 'ISOLATION_CHECK_FAILED', 'TIMEOUT', 'INVALID_MODEL_JSON', 'SCHEMA_MISMATCH', 'SHUTTING_DOWN']) assert.ok(code in write.PUBLIC_ERRORS, code);
});

test('MESSAGES：寫作面板的文字三語都有、沒有佔位符；數字上限與伺服器一致；復原寫 Ctrl+Z；輸出語言與語氣每個值都有名稱', () => {
  const keys = Object.keys(us.MESSAGES['zh-TW']).filter((k) => k.startsWith('wrt'));
  assert.ok(keys.length >= 40, String(keys.length));
  for (const lang of LANGS) {
    const d = us.MESSAGES[lang];
    for (const k of keys) {
      assert.equal(typeof d[k], 'string', `${lang}.${k}`);
      assert.ok(d[k].trim(), `${lang}.${k}`);
      assert.ok(!/[{}]/.test(d[k]), `${lang}.${k} 沒有佔位符`);
    }
    assert.match(d.wrtDraftTooLong, /4000/);
    assert.match(d.wrtRefTooLong, /6000/);
    assert.match(d.wrtRefTrimmed, /6000/);
    assert.match(d.wrtInserted, /Ctrl\+Z/);
    assert.match(d.wrtInsertRewritten, /Ctrl\+Z/);
    assert.match(d.wrtHint, /Ctrl\+Enter/);
    assert.match(d.wrtHint, /Esc/);
    for (const k of ['wrtLangAuto', 'wrtLangZhTW', 'wrtLangZhCN', 'wrtLangEn', 'wrtLangJa', 'wrtLangKo', 'wrtToneNeutral', 'wrtToneFormal', 'wrtToneCasual',
      'wrtActPolish', 'wrtActCompose', 'wrtActTranslate']) assert.ok(d[k], `${lang}.${k}`);
  }
  for (const k of ['serverDown', 'badToken', 'serverOutdated', 'isolationFailed', 'notPaired']) assert.ok(us.MESSAGES.ja[k], `共用鍵 ${k}`);
});
