'use strict';
// 輸入框翻譯（第五階段第 2 批）的純邏輯測試：設定白名單與快照、'//' 分割與語言代碼（修訂 13）、
// 快捷鍵比對、欄位排除、回應驗證與分類、提示文字三語齊全。
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const us = require(path.join(__dirname, '..', 'userscript', 'translate.user.js'));
const config = require('../config');

const parse = (raw, lang = 'en') => us.parseInputText(raw, lang);
// 只看要翻的文字、前文、語言（寫回範圍另外驗）
const brief = (raw, lang) => {
  const r = parse(raw, lang);
  return r.ok ? { prefix: r.prefix, text: r.text, targetLang: r.targetLang } : r.reason;
};

// ---------------------------------------------------------------------------
// 設定與快照
// ---------------------------------------------------------------------------

test('常數：路徑、上限、快捷鍵清單與伺服器 config.js 一致；預設開啟、Alt+I、目標英文', () => {
  assert.equal(us.INPUT_PATH, '/translate/input');
  assert.equal(us.INPUT_MAX_CHARS, 2000);
  assert.deepEqual([...us.INPUT_SHORTCUTS], [...config.INPUT_SHORTCUTS]);
  assert.equal(us.INPUT_TIMEOUT_EXTRA_MS, 15000);
  const def = config.defaultConfig().input;
  assert.deepEqual({ ...us.DEFAULT_INPUT, blockedSites: [...us.DEFAULT_INPUT.blockedSites] }, def, '腳本的預設與伺服器的預設相同');
  assert.equal(us.DEFAULT_INPUT.enabled, true);
});

test('inputBlockOf：逐欄白名單、不合法用預設；沒有 input 區塊 → null（不補預設）；已退役的 triggerSpaces（伺服器回應固定帶 false、舊快照可能帶）安靜丟掉', () => {
  const secret = 'e'.repeat(64);
  assert.deepEqual(us.inputBlockOf({ input: { enabled: false, targetLang: 'ja', triggerSpaces: false, shortcut: 'Ctrl+Shift+I', blockedSites: ['a.com', 3], token: secret } }),
    { enabled: false, targetLang: 'ja', shortcut: 'Ctrl+Shift+I', blockedSites: ['a.com'] });
  assert.deepEqual(us.inputBlockOf({ input: { enabled: 'yes', targetLang: 'fr', triggerSpaces: 1, shortcut: 'Alt+A', blockedSites: 'x' } }),
    { enabled: true, targetLang: 'en', shortcut: 'Alt+I', blockedSites: [] });
  for (const s of [null, undefined, {}, { input: null }, { input: [] }, { input: 'on' }, { general: {} }]) assert.equal(us.inputBlockOf(s), null, JSON.stringify(s));
});

test('inputSettingsView：known 分得出「伺服器有沒有 input」；逾時＝timeouts.input＋15 秒；共用 general.disabledSites 與 uiLang', () => {
  const v = us.inputSettingsView({
    token: 'x'.repeat(64),
    general: { uiLang: 'ja', disabledSites: ['bank.example'] },
    timeouts: { input: 20 },
    input: { enabled: true, targetLang: 'ko', triggerSpaces: false, shortcut: 'off', blockedSites: ['b.com'] },
  });
  assert.deepEqual(v, {
    known: true, uiLang: 'ja', disabledSites: ['bank.example'], enabled: true, targetLang: 'ko', shortcut: 'off',
    blockedSites: ['b.com'], timeoutMs: 35000,
  });
  assert.ok(!JSON.stringify(v).includes('x'.repeat(64)), '不帶通行碼');
  const old = us.inputSettingsView({ general: {}, timeouts: { input: 9999 } });
  assert.equal(old.known, false, '舊伺服器');
  assert.equal(old.enabled, true, 'known:false 時其餘欄位是預設（只拿來認觸發鍵）');
  assert.equal(old.shortcut, 'Alt+I');
  assert.equal(old.timeoutMs, 45000, '不合法的逾時用預設 30 秒');
});

// 0.9.5 的 inputBlockOf 讀 triggerSpaces 的寫法（boolOr(x.triggerSpaces, true)）：還開著的舊分頁就是這樣讀共用快照的
const legacy095TriggerSpaces = (cacheInput) => {
  const x = cacheInput && typeof cacheInput === 'object' ? cacheInput : {};
  return typeof x.triggerSpaces === 'boolean' ? x.triggerSpaces : true;
};

test('0.9.6 設定快照：input 區塊固定帶 triggerSpaces:false（不管伺服器回的設定有沒有、是 true 還是 false）；伺服器沒有 input 區塊 → 照舊 null', () => {
  const base = { enabled: true, targetLang: 'en', shortcut: 'Alt+I', blockedSites: [] };
  for (const input of [base, { ...base, triggerSpaces: true }, { ...base, triggerSpaces: false }, { ...base, triggerSpaces: 'x' }]) {
    const cache = us.settingsCacheFrom({ general: {}, input });
    assert.equal(cache.input.triggerSpaces, false, JSON.stringify(input));
    assert.deepEqual(cache.input, { ...base, triggerSpaces: false }, JSON.stringify(input));
  }
  assert.equal(us.settingsCacheFrom({ general: {} }).input, null);
});

test('0.9.6 設定快照給舊讀者：用 0.9.5 的讀法讀 0.9.6 寫出的快照 → triggerSpaces 是 false（舊分頁的三下空白停用）；0.9.6 自己讀回照樣丟掉這個鍵', () => {
  for (const input of [undefined, true, false]) {
    const s = { general: {}, input: { enabled: true, targetLang: 'en', shortcut: 'Alt+I', blockedSites: [], ...(input === undefined ? {} : { triggerSpaces: input }) } };
    const raw = JSON.stringify(us.settingsCacheFrom(s));   // 寫進 GM 儲存的就是這個字串
    assert.equal(legacy095TriggerSpaces(JSON.parse(raw).input), false, `伺服器回 ${input}`);
    const view = us.inputCacheView(raw);
    assert.equal(view.known, true);
    assert.ok(!('triggerSpaces' in view), '0.9.6 的 view 不帶這個鍵');
    assert.deepEqual(us.inputBlockOf(JSON.parse(raw)), { enabled: true, targetLang: 'en', shortcut: 'Alt+I', blockedSites: [] });
  }
  // 對照：0.9.6 修好之前那種「不帶這個鍵」的快照，舊讀者會讀成 true（這就是要修的情況）
  assert.equal(legacy095TriggerSpaces({ enabled: true, shortcut: 'Alt+I' }), true);
});

test('inputCacheView：快照（物件或 JSON 字串）讀回＝inputSettingsView(原設定)（逾時除外）；沒有、壞資料、舊快照沒有 input → known:false', () => {
  const s = { general: { uiLang: 'en', disabledSites: ['a.com'] }, input: { enabled: false, targetLang: 'ja', triggerSpaces: false, shortcut: 'Alt+U', blockedSites: ['c.com'] } };
  const cache = us.settingsCacheFrom(s);
  assert.deepEqual(cache.input, { enabled: false, targetLang: 'ja', shortcut: 'Alt+U', blockedSites: ['c.com'], triggerSpaces: false }, '快照固定帶 triggerSpaces:false（給還開著的舊分頁）');
  const want = { ...us.inputSettingsView(s) };
  assert.deepEqual(us.inputCacheView(cache), want);
  assert.deepEqual(us.inputCacheView(JSON.stringify(cache)), want);
  // 舊版腳本寫的快照還帶著 triggerSpaces：照樣讀、那個鍵丟掉
  assert.deepEqual(us.inputCacheView({ ...cache, input: { ...cache.input, triggerSpaces: true } }), want);
  // 舊版腳本寫的快照（沒有 input 鍵）與舊伺服器時寫的快照（input: null）
  const { input: _x, ...oldShape } = cache; // eslint-disable-line no-unused-vars
  for (const bad of [undefined, null, '', 'not json', 42, '[]', { ...cache, schema: 2 }, oldShape, { ...cache, input: null }, JSON.stringify(oldShape)]) {
    const v = us.inputCacheView(bad);
    assert.equal(v.known, false, JSON.stringify(bad));
    assert.equal(v.enabled, true);
  }
  // 快照不帶通行碼
  const secret = 'f'.repeat(64);
  assert.ok(!JSON.stringify(us.settingsCacheFrom({ token: secret, input: { ...s.input, token: secret } })).includes(secret));
});

test('inputSiteReason：關閉 → off；全站停用 → site-disabled；輸入框停用 → site-blocked；快捷鍵設成不使用 → trigger-off', () => {
  const view = (input, general = {}) => us.inputSettingsView({ general, input: { ...config.defaultConfig().input, ...input } });
  assert.equal(us.inputSiteReason('example.com', view({})), null);
  assert.equal(us.inputSiteReason('example.com', view({ enabled: false })), 'off');
  assert.equal(us.inputSiteReason('www.bank.example', view({}, { disabledSites: ['bank.example'] })), 'site-disabled');
  assert.equal(us.inputSiteReason('m.x.com', view({ blockedSites: ['x.com'] })), 'site-blocked');
  assert.equal(us.inputSiteReason('notx.com', view({ blockedSites: ['x.com'] })), null);
  assert.equal(us.inputSiteReason('a.com', view({ shortcut: 'off' })), 'trigger-off');
  for (const s of ['Alt+K', 'Ctrl+Shift+I']) assert.equal(us.inputSiteReason('a.com', view({ shortcut: s })), null, s);
  assert.equal(us.inputSiteReason('a.com', view({ triggerSpaces: false })), null, '已退役的鍵不影響');
  assert.equal(us.inputSiteReason('a.com', view({ enabled: false, shortcut: 'off' })), 'off', '關閉優先');
  assert.equal(us.inputSiteReason('a.com', null), null, '沒有 view 用預設（Alt+I）');
});

// ---------------------------------------------------------------------------
// parseInputText：尾端空白、'//' 分割（修訂 13）、語言代碼（規則 A／B）、長度上限
// ---------------------------------------------------------------------------

test('parseInputText：尾端的半形空白、Tab、全形空白剝掉；寫回範圍從 0（或 // 的位置）到值的結尾', () => {
  assert.deepEqual(parse('你好  '), { ok: true, prefix: '', replaceStart: 0, text: '你好', targetLang: 'en', langFromCode: false });
  assert.equal(parse('你好\t\u3000 ').text, '你好');
  assert.equal(parse('你好\u3000').text, '你好');
  assert.equal(parse('  前面的空白  ').text, '前面的空白');
  assert.equal(parse('第一行\n第二行  ').text, '第一行\n第二行', '換行保留');
  assert.equal(parse('你好', 'ja').targetLang, 'ja', '沒指定代碼就用設定的目標語言');
  assert.equal(parse('你好', 'xx').targetLang, 'en', '設定值不合法 → 預設英文');
  for (const empty of ['', '   ', '\u3000\u3000', '\t', '\n  ', null, undefined, 42]) assert.deepEqual(parse(empty), { ok: false, reason: 'empty' }, JSON.stringify(empty));
});

test('parseInputText（//）：只翻最後一個合格的 // 之後、前面保留；// 前要是開頭或空白', () => {
  assert.deepEqual(parse('Hi // 明天見'), { ok: true, prefix: 'Hi ', replaceStart: 3, text: '明天見', targetLang: 'en', langFromCode: false });
  assert.deepEqual(brief('Hi //你好'), { prefix: 'Hi ', text: '你好', targetLang: 'en' });
  assert.deepEqual(brief('// 你好'), { prefix: '', text: '你好', targetLang: 'en' });
  assert.equal(parse('// 你好').replaceStart, 0);
  assert.deepEqual(brief('a // b // c'), { prefix: 'a // b ', text: 'c', targetLang: 'en' });
  assert.deepEqual(brief('第一行\n// 第二行'), { prefix: '第一行\n', text: '第二行', targetLang: 'en' }, '換行也算空白');
  assert.deepEqual(brief('前文\u3000//後文'), { prefix: '前文\u3000', text: '後文', targetLang: 'en' }, '全形空白也算');
  assert.equal(brief('前文 //'), 'empty', '// 後面是空的：略過');
  assert.equal(brief('前文 //   '), 'empty');
  // 前面不是空白：不分割，整段翻
  assert.deepEqual(brief('Hi//你好'), { prefix: '', text: 'Hi//你好', targetLang: 'en' });
  // 寫回範圍包含 // 本身與尾端空白
  const r = parse('留著 // 換掉   ');
  assert.equal(r.replaceStart, 3);
  assert.equal('留著 // 換掉   '.slice(0, r.replaceStart), '留著 ');
});

test('parseInputText（//）：網址不誤判——https://、http://a/b、file:///、網址裡的 //、沒寫 https: 的 //example.com', () => {
  for (const raw of ['https://example.com', 'http://a/b', 'file:///C:/a', 'https://a.com/en', 'https://example.com/a//b',
    'https://example.com/?next=//other.example', '//example.com/path', '看這個 //example.com/x', 'a ///b']) {
    const r = parse(raw);
    assert.equal(r.ok, true, raw);
    assert.equal(r.replaceStart, 0, `${raw}：不分割`);
    assert.equal(r.text, raw, `${raw}：整段翻`);
    assert.equal(r.langFromCode, false, `${raw}：不當語言代碼`);
  }
  // 網址之後再接一個合格的 //：照樣分割
  assert.deepEqual(brief('https://a.com/x // 你好'), { prefix: 'https://a.com/x ', text: '你好', targetLang: 'en' });
});

test('parseInputText（語言代碼）：「文字 /ja」「/ja 文字」、與 // 合用、大小寫不分、別名；代碼白名單外與中文名稱不當指令', () => {
  assert.deepEqual(parse('/ja 明天見'), { ok: true, prefix: '', replaceStart: 0, text: '明天見', targetLang: 'ja', langFromCode: true });
  assert.deepEqual(brief('明天見 /ja'), { prefix: '', text: '明天見', targetLang: 'ja' });
  assert.deepEqual(brief('Hi // 明天見 /ko'), { prefix: 'Hi ', text: '明天見', targetLang: 'ko' });
  assert.deepEqual(brief('Hi // /zh-cn 你好'), { prefix: 'Hi ', text: '你好', targetLang: 'zh-CN' });
  assert.deepEqual(brief('/EN 你好'), { prefix: '', text: '你好', targetLang: 'en' });
  assert.deepEqual(brief('你好 /Jp'), { prefix: '', text: '你好', targetLang: 'ja' });
  assert.deepEqual(brief('hello /kr'), { prefix: '', text: 'hello', targetLang: 'ko' });
  assert.deepEqual(brief('hello /tw'), { prefix: '', text: 'hello', targetLang: 'zh-TW' });
  assert.deepEqual(brief('hello /zh'), { prefix: '', text: 'hello', targetLang: 'zh-TW' });
  assert.deepEqual(brief('hello /ZH-TW'), { prefix: '', text: 'hello', targetLang: 'zh-TW' });
  assert.deepEqual(brief('hello /cn'), { prefix: '', text: 'hello', targetLang: 'zh-CN' });
  assert.deepEqual(brief('你好\u3000/ja'), { prefix: '', text: '你好', targetLang: 'ja' }, '全形空白也算');
  assert.deepEqual(brief('/ja\n明天見'), { prefix: '', text: '明天見', targetLang: 'ja' }, '代碼後面換行也算');
  // 不當指令：白名單外、中文名稱、沒有空白隔開、只有代碼
  for (const raw of ['/日文 你好', '你好 /日文', 'I like /me', '/fr bonjour', 'foo/ja', '12/07 會議', 'and/or', '/en/docs', '/ja', 'see /ja-jp']) {
    const r = parse(raw, 'zh-TW');
    if (!r.ok) { assert.fail(`${raw} 應該整段翻`); }
    assert.equal(r.langFromCode, false, raw);
    assert.equal(r.targetLang, 'zh-TW', raw);
    assert.equal(r.text, raw, raw);
  }
  assert.equal(parse('/ja   ').text, '/ja', '只有代碼：整段當文字（不是空的）');
});

test('parseInputText：長度上限 2000（UTF-16 長度，看要送的那一段）——2000 通過、2001 回 too-long', () => {
  assert.equal(parse('a'.repeat(2000)).ok, true);
  assert.deepEqual(parse('a'.repeat(2001)), { ok: false, reason: 'too-long' });
  assert.equal(parse(`${'a'.repeat(2000)}   `).ok, true, '尾端空白不算');
  assert.deepEqual(parse(`${'字'.repeat(2001)}`), { ok: false, reason: 'too-long' });
  assert.equal(parse(`${'前'.repeat(3000)} // ${'b'.repeat(2000)}`).ok, true, '// 之前的不送，不算長度');
  assert.deepEqual(parse(`前 // ${'b'.repeat(2001)}`), { ok: false, reason: 'too-long' });
});

// ---------------------------------------------------------------------------
// 快捷鍵、欄位、回應
// ---------------------------------------------------------------------------

test('matchInputShortcut：看 code 與四個修飾鍵完全相同；off 與不認得的值一律不中', () => {
  const ev = (code, mods = {}) => ({ code, altKey: false, ctrlKey: false, shiftKey: false, metaKey: false, ...mods });
  assert.equal(us.matchInputShortcut(ev('KeyI', { altKey: true }), 'Alt+I'), true);
  assert.equal(us.matchInputShortcut({ ...ev('KeyI', { altKey: true }), key: 'ˆ' }, 'Alt+I'), true, 'macOS Option 死鍵的 key 不同，code 相同');
  assert.equal(us.matchInputShortcut(ev('KeyI', { altKey: true, ctrlKey: true }), 'Alt+I'), false, 'AltGr（Ctrl+Alt）不算');
  assert.equal(us.matchInputShortcut(ev('KeyI', { altKey: true, shiftKey: true }), 'Alt+I'), false);
  assert.equal(us.matchInputShortcut(ev('KeyI', { altKey: true, shiftKey: true }), 'Alt+Shift+I'), true);
  assert.equal(us.matchInputShortcut(ev('KeyI', { ctrlKey: true, shiftKey: true }), 'Ctrl+Shift+I'), true);
  assert.equal(us.matchInputShortcut(ev('KeyI', { altKey: true, metaKey: true }), 'Alt+I'), false);
  assert.equal(us.matchInputShortcut(ev('KeyK', { altKey: true }), 'Alt+K'), true);
  assert.equal(us.matchInputShortcut(ev('KeyU', { altKey: true }), 'Alt+U'), true);
  assert.equal(us.matchInputShortcut(ev('KeyI'), 'Alt+I'), false, '沒按 Alt');
  assert.equal(us.matchInputShortcut(ev('KeyJ', { altKey: true }), 'Alt+I'), false);
  assert.equal(us.matchInputShortcut(ev('KeyI', { altKey: true }), 'off'), false);
  assert.equal(us.matchInputShortcut(ev('KeyA', { altKey: true }), 'Alt+A'), false, '清單外的組合（網頁翻譯的 Alt+A）不認');
  assert.equal(us.matchInputShortcut(null, 'Alt+I'), false);
});

test('isEligibleInputMeta：只收 input（沒有 type／text／search）與 textarea；密碼、曾是密碼、敏感 autocomplete、其他 type、唯讀、停用、contenteditable 都不收', () => {
  const base = { tag: 'INPUT', typeAttr: null, typeProp: 'text', wasPassword: false, autocomplete: null, readOnly: false, disabled: false, contentEditable: false };
  const ok = (patch) => us.isEligibleInputMeta({ ...base, ...patch });
  assert.equal(ok({}), true, '沒有 type');
  assert.equal(ok({ typeAttr: 'text' }), true);
  assert.equal(ok({ typeAttr: 'SEARCH', typeProp: 'search' }), true);
  assert.equal(ok({ tag: 'TEXTAREA', typeProp: '' }), true);
  assert.equal(ok({ tag: 'textarea', typeProp: '' }), true, '大小寫不分');
  assert.equal(ok({ autocomplete: 'off' }), true);
  assert.equal(ok({ autocomplete: 'name' }), true);
  for (const t of ['password', 'email', 'number', 'tel', 'url', 'hidden', 'date', 'checkbox']) {
    assert.equal(ok({ typeAttr: t, typeProp: t }), false, t);
    assert.equal(ok({ typeAttr: null, typeProp: t }), false, `${t}（只看得到屬性值）`);
  }
  assert.equal(ok({ typeAttr: 'Password', typeProp: 'text' }), false, '屬性是 password 就不收');
  assert.equal(ok({ wasPassword: true }), false, '「顯示密碼」把 type 改成 text 之後仍不收');
  for (const ac of ['current-password', 'new-password', 'password', 'cc-number', 'cc-csc', 'section-pay cc-exp', 'one-time-code', 'shipping one-time-code']) {
    assert.equal(ok({ autocomplete: ac }), false, ac);
  }
  assert.equal(ok({ readOnly: true }), false);
  assert.equal(ok({ disabled: true }), false);
  assert.equal(ok({ contentEditable: true }), false);
  for (const tag of ['DIV', 'SELECT', 'BUTTON', '', null]) assert.equal(ok({ tag }), false, String(tag));
  assert.equal(us.isEligibleInputMeta(null), false);
});

test('parseInputText 效能：很長的空白串不會讓按鍵卡住（各 50 毫秒內）；超過上限的那一段不跑正規表示式就回 too-long', () => {
  const timed = (raw) => {
    const t0 = process.hrtime.bigint();
    const r = parse(raw);
    return { r, ms: Number(process.hrtime.bigint() - t0) / 1e6 };
  };
  const cases = [
    ['6 萬個空白夾在文字中間', `a${' '.repeat(60000)}b`, { ok: false, reason: 'too-long' }],
    ['6 萬字元全是空白加一個字', `${' '.repeat(59999)}字`, { ok: true, text: '字' }],
    ['6 萬個全形空白夾在中間', `a${'\u3000'.repeat(60000)}b`, { ok: false, reason: 'too-long' }],
    ['空白＋斜線交錯', `x${' /'.repeat(30000)}`, { ok: false, reason: 'too-long' }],
    ['很多不合格的 //', `x${' //a.b'.repeat(10000)}`, { ok: false, reason: 'too-long' }],
    ['很多 / 與語言代碼樣子的字', `${' /ja'.repeat(15000)}`, { ok: false, reason: 'too-long' }],
  ];
  for (const [name, raw, want] of cases) {
    const { r, ms } = timed(raw);
    assert.ok(ms < 50, `${name}：${ms.toFixed(1)} 毫秒`);
    assert.equal(r.ok, want.ok, name);
    if (want.reason) assert.equal(r.reason, want.reason, name);
    if (want.text) assert.equal(r.text, want.text, name);
  }
});

test('isEligibleInputMeta（名稱判斷）：name／id／placeholder／aria-label 含密碼、驗證碼、金鑰、卡號等字樣 → 不收；pin 要是完整的字；同表單有同名密碼欄 → 不收', () => {
  const base = { tag: 'INPUT', typeAttr: null, typeProp: 'text', wasPassword: false, autocomplete: null, readOnly: false, disabled: false, contentEditable: false };
  const ok = (patch) => us.isEligibleInputMeta({ ...base, ...patch });
  const hits = [
    ['name', 'user_password'], ['id', 'loginPass'], ['name', 'pwd'], ['placeholder', '請輸入密碼'], ['placeholder', '输入密码'],
    ['aria-label', 'パスワード'], ['placeholder', '暗証番号'], ['placeholder', 'Enter OTP'], ['name', '2fa_code'], ['name', 'pin'],
    ['id', 'card-pin'], ['name', 'PIN1'], ['name', 'client_secret'], ['id', 'access-token'], ['placeholder', 'CVV'], ['name', 'cvc'],
    ['aria-label', 'API key'], ['name', 'apikey'], ['id', 'api_key'], ['name', 'api-key'], ['placeholder', '驗證碼'], ['placeholder', '验证码'],
    ['placeholder', '認証コード'], ['aria-label', '金鑰'], ['placeholder', '密钥'], ['placeholder', '信用卡號碼'], ['placeholder', 'Card number'],
    ['name', 'cardnumber'],
  ];
  const keyOf = { name: 'name', id: 'id', placeholder: 'placeholder', 'aria-label': 'ariaLabel' };
  for (const [field, v] of hits) assert.equal(ok({ [keyOf[field]]: v }), false, `${field}=${v}`);
  for (const [field, v] of [['name', 'pinyin'], ['name', 'shipping_note'], ['name', 'search'], ['placeholder', 'Search'], ['id', 'opinion'],
    ['aria-label', '留言'], ['placeholder', '輸入訊息']]) {
    assert.equal(ok({ [keyOf[field]]: v }), true, `${field}=${v} 不該被擋`);
  }
  // 只看前 100 字
  assert.equal(ok({ placeholder: `${'x'.repeat(100)}password` }), true);
  assert.equal(ok({ placeholder: `${'x'.repeat(90)}password` }), false);
  // 同一個表單裡有同名（name 或 id）的密碼欄
  assert.equal(ok({ samePasswordName: true }), false);
  assert.equal(ok({ samePasswordName: false }), true);
});

test('validateInputResult／inputOutcome：只取白名單欄位；各種失敗對到提示鍵（被中止＝不提示）', () => {
  assert.deepEqual(us.validateInputResult({ translation: 'Hello', sameLang: false, extra: 1 }), { translation: 'Hello', sameLang: false });
  assert.deepEqual(us.validateInputResult({ translation: '你好', sameLang: true }), { translation: '你好', sameLang: true });
  for (const bad of [null, [], 'x', {}, { translation: 'a' }, { translation: '', sameLang: false }, { translation: '  ', sameLang: false },
    { translation: 1, sameLang: false }, { translation: 'a', sameLang: 'false' }]) {
    assert.equal(us.validateInputResult(bad), null, JSON.stringify(bad));
  }
  const o = (raw) => us.inputOutcome(raw);
  assert.deepEqual(o({ status: 200, json: { translation: 'Hi', sameLang: false } }), { ok: true, result: { translation: 'Hi', sameLang: false } });
  const err = (code) => ({ error: { code, message: 'm' } });
  const cases = [
    [{ status: 200, json: { translation: 'Hi' } }, 'inpFailed', 'BAD_SHAPE'],
    [{ status: 0, failure: 'abort' }, null, ''],
    [{ status: 0, failure: 'timeout' }, 'inpTimeout', ''],
    [{ status: 0, failure: 'network' }, 'serverDown', ''],
    [{ status: 401, json: err('UNAUTHORIZED') }, 'badToken', 'UNAUTHORIZED'],
    [{ status: 403, json: err('FORBIDDEN') }, 'badToken', 'FORBIDDEN'],
    [{ status: 404, json: err('NOT_FOUND') }, 'serverOutdated', 'NOT_FOUND'],
    [{ status: 413, json: err('PAYLOAD_TOO_LARGE') }, 'inpTooLong', 'PAYLOAD_TOO_LARGE'],
    [{ status: 503, json: err('QUEUE_FULL') }, 'inpBusy', 'QUEUE_FULL'],
    [{ status: 503, json: err('ISOLATION_CHECK_FAILED') }, 'isolationFailed', 'ISOLATION_CHECK_FAILED'],
    [{ status: 503, json: err('SHUTTING_DOWN') }, 'serverDown', 'SHUTTING_DOWN'],
    [{ status: 504, json: err('TIMEOUT') }, 'inpTimeout', 'TIMEOUT'],
    [{ status: 502, json: err('SCHEMA_MISMATCH') }, 'inpFailed', 'SCHEMA_MISMATCH'],
    [{ status: 500, json: null }, 'inpFailed', ''],
  ];
  for (const [raw, key, code] of cases) {
    const r = o(raw);
    assert.equal(r.ok, false, JSON.stringify(raw));
    assert.equal(r.key, key, JSON.stringify(raw));
    assert.equal(r.code, code, JSON.stringify(raw));
  }
  assert.equal(o(null).key, 'serverDown');
});

test('MESSAGES：輸入框翻譯的提示三語都有；復原寫 Ctrl+Z、超長寫 2000；用到的共用鍵也在', () => {
  const keys = ['inpLoading', 'inpDone', 'inpDoneUndo', 'inpUndo', 'inpUndone', 'inpSameLang', 'inpTooLong', 'inpCancelled', 'inpBusy', 'inpTimeout', 'inpFailed',
    'inpTooLongForField', 'inpRewritten',
    'serverDown', 'badToken', 'notPaired', 'isolationFailed', 'serverOutdated'];
  for (const lang of ['zh-TW', 'en', 'ja']) {
    for (const k of keys) assert.ok(typeof us.MESSAGES[lang][k] === 'string' && us.MESSAGES[lang][k].trim(), `${lang}.${k}`);
    assert.match(us.MESSAGES[lang].inpDone, /Ctrl\+Z/, `${lang} 主路徑的提示寫明 Ctrl+Z`);
    assert.match(us.MESSAGES[lang].inpTooLong, /2000/, `${lang} 超長提示寫明上限`);
    assert.doesNotMatch(us.MESSAGES[lang].inpDone, /Esc/i, `${lang} 不提 Esc`);
    assert.match(us.MESSAGES[lang].inpRewritten, /Ctrl\+Z/, `${lang} 欄位改寫的提示寫明 Ctrl+Z`);
  }
  assert.equal(us.t('inpUndo', 'zh-TW'), '復原');
  assert.equal(us.t('inpUndo', 'en'), 'Undo');
});
