'use strict';
// 反白翻譯（第四階段第 2 批）的純邏輯：設定檢視與快照、略過判斷（含反白專用的同語言規則）、
// 上下文擷取、伺服器回應驗證、結果分類、位置夾限。瀏覽器段的整合在 userscript-selection-browser.test.js。
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const us = require(path.join(__dirname, '..', 'userscript', 'translate.user.js'));

const DEFAULT_VIEW = {
  targetLang: 'zh-TW', uiLang: '', disabledSites: [],
  enabled: true, trigger: 'click', blockedSites: [], translateSameLang: false,
  timeoutMs: 45000,
};

// ---------------------------------------------------------------------------
// 設定與快照
// ---------------------------------------------------------------------------

test('常數：路徑、上限與伺服器一致；預設值與 config.js 的 selection 區塊相同', () => {
  assert.equal(us.SELECTION_PATH, '/translate/selection');
  assert.equal(us.SELECTION_MAX_CHARS, 2000);
  assert.equal(us.SELECTION_CONTEXT_MAX_CHARS, 600);
  assert.equal(us.SELECTION_MAX_SENSES, 3);
  assert.deepEqual([...us.SELECTION_TRIGGERS], ['click', 'hover', 'direct']);
  assert.equal(us.SELECTION_TIMEOUT_EXTRA_MS, 15000);
  const { defaultConfig } = require('../config');
  const d = defaultConfig();
  // selection.thinking 只在伺服器端用（決定子行程要不要思考），腳本不讀也不需要預設值
  const { thinking, ...scriptSide } = d.selection;
  assert.equal(thinking, false);
  assert.equal('thinking' in us.DEFAULT_SELECTION, false);
  assert.deepEqual({ ...us.DEFAULT_SELECTION, blockedSites: [...us.DEFAULT_SELECTION.blockedSites] }, scriptSide);
  assert.equal(d.timeouts.selection * 1000 + 15000, us.selectionSettingsView(d).timeoutMs);
});

test('selectionSettingsView：逐欄驗證、不合法用預設；逾時＝timeouts.selection 秒數＋15 秒（拿不到用 30＋15）；不帶通行碼', () => {
  assert.deepEqual(us.selectionSettingsView(null), DEFAULT_VIEW);
  assert.deepEqual(us.selectionSettingsView({}), DEFAULT_VIEW);
  const secret = 'e'.repeat(64);
  const v = us.selectionSettingsView({
    token: secret,
    general: { targetLang: 'ja', uiLang: 'en', disabledSites: ['a.com', 3], token: secret },
    timeouts: { selection: 60 },
    selection: { enabled: false, trigger: 'direct', blockedSites: ['b.com', null], translateSameLang: true, token: secret },
  });
  assert.deepEqual(v, {
    targetLang: 'ja', uiLang: 'en', disabledSites: ['a.com'],
    enabled: false, trigger: 'direct', blockedSites: ['b.com'], translateSameLang: true, timeoutMs: 75000,
  });
  assert.ok(!JSON.stringify(v).includes(secret));
  // 壞值 → 預設
  const bad = us.selectionSettingsView({ timeouts: { selection: 0 }, selection: { enabled: 'yes', trigger: 'dblclick', blockedSites: 'x', translateSameLang: 1 } });
  assert.deepEqual(bad, DEFAULT_VIEW);
  assert.equal(us.selectionSettingsView({ timeouts: { selection: 3601 } }).timeoutMs, 45000);
  assert.equal(us.selectionSettingsView({ timeouts: { selection: 1.5 } }).timeoutMs, 45000);
  assert.equal(us.selectionSettingsView({ timeouts: { selection: 3600 } }).timeoutMs, 3615000);
});

test('selectionCacheView：讀回快照（物件或 JSON 字串）；舊快照沒有 selection 區塊 → 那一塊用預設；壞資料 → 預設', () => {
  const s = {
    token: 'x'.repeat(64),
    general: { targetLang: 'en', uiLang: 'ja', disabledSites: ['a.com'] },
    selection: { enabled: true, trigger: 'hover', blockedSites: ['b.com'], translateSameLang: true },
    timeouts: { selection: 99 },
  };
  const cache = us.settingsCacheFrom(s);
  assert.ok(!JSON.stringify(cache).includes('x'.repeat(64)), '快照不含通行碼');
  const want = { ...us.selectionSettingsView(s), timeoutMs: 45000 };   // 快照不存 timeouts：一律預設
  assert.deepEqual(us.selectionCacheView(cache), want);
  assert.deepEqual(us.selectionCacheView(JSON.stringify(cache)), want);
  // 0.6.x 寫的舊快照：沒有 selection 區塊（schema 一樣是 1，不作廢）
  const old = { ...cache };
  delete old.selection;
  const ov = us.selectionCacheView(JSON.stringify(old));
  assert.equal(ov.targetLang, 'en');
  assert.deepEqual([ov.enabled, ov.trigger, ov.blockedSites, ov.translateSameLang], [true, 'click', [], false]);
  for (const b of [undefined, null, '', 'not json', 42, [], { schema: 2, selection: { enabled: false } }, { selection: { enabled: false } }]) {
    assert.deepEqual(us.selectionCacheView(b), DEFAULT_VIEW, JSON.stringify(b));
  }
  // webSettingsView／settingsCacheView 的形狀不變（沒有加 selection）
  assert.ok(!('selection' in us.settingsCacheView(cache)));
  assert.ok(!('selection' in us.webSettingsView(s)));
});

test('selectionSiteReason：關閉 → off；停用網站（general.disabledSites）→ site-disabled；selection.blockedSites → site-blocked（子網域也算）', () => {
  const view = (patch) => us.selectionSettingsView({ general: { disabledSites: ['bank.example'] }, selection: { blockedSites: ['https://x.com/home'], ...patch } });
  assert.equal(us.selectionSiteReason('example.com', view()), null);
  assert.equal(us.selectionSiteReason('bank.example', view()), 'site-disabled');
  assert.equal(us.selectionSiteReason('www.bank.example', view()), 'site-disabled');
  assert.equal(us.selectionSiteReason('x.com', view()), 'site-blocked');
  assert.equal(us.selectionSiteReason('m.x.com', view()), 'site-blocked');
  assert.equal(us.selectionSiteReason('notx.com', view()), null);
  assert.equal(us.selectionSiteReason('example.com', view({ enabled: false })), 'off');
  assert.equal(us.selectionSiteReason('example.com', null), null, '沒有設定用預設（啟用）');
});

test('selectionTriggerAllowed：點圖示一律准；hover 要設定是 hover；direct 要設定是 direct', () => {
  for (const mode of ['click', 'hover', 'direct']) assert.equal(us.selectionTriggerAllowed(mode, 'click'), true, mode);
  assert.equal(us.selectionTriggerAllowed('hover', 'hover'), true);
  assert.equal(us.selectionTriggerAllowed('click', 'hover'), false);
  assert.equal(us.selectionTriggerAllowed('direct', 'hover'), false);
  assert.equal(us.selectionTriggerAllowed('direct', 'direct'), true);
  assert.equal(us.selectionTriggerAllowed('click', 'direct'), false);
  assert.equal(us.selectionTriggerAllowed('hover', 'direct'), false);
  assert.equal(us.selectionTriggerAllowed('click', 'other'), false);
});

// ---------------------------------------------------------------------------
// 文字：正規化、略過判斷
// ---------------------------------------------------------------------------

test('normalizeSelectionText：保留換行、行內空白壓成一個、每行去頭尾、連續空行最多一行', () => {
  assert.equal(us.normalizeSelectionText('  hello \t  world  '), 'hello world');
  assert.equal(us.normalizeSelectionText('a\r\nb\rc'), 'a\nb\nc');
  assert.equal(us.normalizeSelectionText('line one  \n   line two'), 'line one\nline two');
  assert.equal(us.normalizeSelectionText('p1\n\n\n\n p2'), 'p1\n\np2');
  assert.equal(us.normalizeSelectionText(' 　 x 　'), 'x');
  assert.equal(us.normalizeSelectionText(null), '');
  assert.equal(us.normalizeSelectionText(5), '');
});

test('selectionSkipReason：1 個字母的外文單字照翻；空的、純數字／符號／表情符號、網址、@帳號略過；2000 照翻、2001 略過', () => {
  const r = (text, opts) => us.selectionSkipReason(text, opts);
  assert.equal(r('a'), null, '單一字母也可以查');
  assert.equal(r('serendipity'), null);
  assert.equal(r('The quick brown fox.'), null);
  assert.equal(r(''), 'empty');
  assert.equal(r('   \n '), 'empty');
  assert.equal(r(undefined), 'empty');
  assert.equal(r('12,345.67'), 'no-letters');
  assert.equal(r('!!! ??? —'), 'no-letters');
  assert.equal(r('😀👍🏽'), 'no-letters');
  assert.equal(r('ℹ️'), 'no-letters');
  assert.equal(r('https://example.com/a?b=1'), 'url');
  assert.equal(r('@someone'), 'mention');
  assert.equal(r('x'.repeat(2000)), null);
  assert.equal(r('x'.repeat(2001)), 'too-long');
  // 以 UTF-16 長度計（與伺服器相同）：1000 個表外漢字（各 2 個單位）＝2000 → 照翻；再多一個就超過
  assert.equal(r('𠀀'.repeat(1000), { targetLang: 'en' }), null);
  assert.equal(r('𠀀'.repeat(1000) + 'a', { targetLang: 'en' }), 'too-long');
});

test('selectionSkipReason（同語言，反白專用規則）：目標中文 → 漢字不少於其他文字才略過（不分簡繁）；目標日文 → 含假名就略過；其他目標不略過', () => {
  const r = (text, targetLang, extra = {}) => us.selectionSkipReason(text, { targetLang, ...extra });
  // 目標中文
  assert.equal(r('翻譯', 'zh-TW'), 'target-lang');
  assert.equal(r('翻译', 'zh-TW'), 'target-lang', '簡體也算（要簡轉繁請開 translateSameLang）');
  assert.equal(r('這是 React 元件', 'zh-TW'), 'target-lang', '漢字 4、拉丁詞 1：以中文為主');
  assert.equal(r('Hello 世界', 'zh-CN'), 'target-lang');
  assert.equal(r('ありがとう', 'zh-TW'), null, '有假名：日文，要翻');
  assert.equal(r('日本語の文', 'zh-TW'), null);
  assert.equal(r('한국어', 'zh-TW'), null);
  assert.equal(r('漢字와', 'zh-TW'), null);
  assert.equal(r('hello', 'zh-TW'), null);
  // 日文頁上全漢字的詞（例如「勉強」）：標成日文就照翻
  assert.equal(r('勉強', 'zh-TW', { langHint: 'ja' }), null);
  assert.equal(r('勉強', 'zh-TW', { langHint: 'ja-JP' }), null);
  assert.equal(r('勉強', 'zh-TW', { langHint: 'zh-Hant' }), 'target-lang');
  // 目標日文
  assert.equal(r('ありがとう', 'ja'), 'target-lang');
  assert.equal(r('カタカナ', 'ja'), 'target-lang');
  assert.equal(r('漢字だけ', 'ja'), 'target-lang');
  assert.equal(r('漢字', 'ja'), null, '只有漢字：可能是中文，照翻');
  assert.equal(r('hello', 'ja'), null);
  // 其他目標：單一個詞判斷不出語言，一律不略過
  assert.equal(r('hello', 'en'), null);
  assert.equal(r('The quick brown fox jumps.', 'en'), null);
  assert.equal(r('안녕하세요', 'ko'), null);
  // translateSameLang=true：同語言也照翻
  assert.equal(r('翻譯', 'zh-TW', { translateSameLang: true }), null);
  assert.equal(r('ありがとう', 'ja', { translateSameLang: true }), null);
  // 其他略過原因不受 translateSameLang 影響
  assert.equal(r('42', 'zh-TW', { translateSameLang: true }), 'no-letters');
  // 目標語言不合法 → 當 zh-TW
  assert.equal(r('翻譯', 'xx'), 'target-lang');
});

test('isSelectionTargetLang：和整頁翻譯 isTargetLanguageText 同一個比例', () => {
  // 中文夾大量英文（漢字 2、拉丁詞 8）：整頁、反白都不算中文
  const s = 'The API 文件 is here and here and here';
  assert.equal(us.isTargetLanguageText(s, 'zh-TW'), false);
  assert.equal(us.isSelectionTargetLang(s, 'zh-TW'), false);
  assert.equal(us.isSelectionTargetLang('hello', 'en'), false);
  assert.equal(us.isSelectionTargetLang('', 'zh-TW'), false);
});

test('B12 isSelectionTargetLang（plans/yakuru-backlog-batch2.md）：中文目標看漢字與拉丁詞的比例（相等算目標語言）；日文目標看假名＋漢字的比例', () => {
  const zh = (t) => us.isSelectionTargetLang(t, 'zh-TW');
  // 英文段落夾幾個漢字（Matcha「Kissa Yōjōki (喫茶養生記; …)」那種）：不是中文，出圖示
  const eng = `${'Eisai authored the Kissa Yojoki in which he described the health benefits of drinking tea. '.repeat(20)}(喫茶養生記)`;
  assert.ok(eng.split(/\s+/).length >= 280, '前提：約 300 詞');
  assert.equal(zh(eng), false);
  assert.equal(us.selectionSkipReason(eng, { targetLang: 'zh-TW' }), null);
  assert.equal(zh('使用 React hooks 的 useEffect 來處理 side effects'), true, '漢字 6、拉丁詞 5');
  assert.equal(zh('在 Kubernetes cluster 上用 Helm chart 部署 Prometheus operator'), false, '漢字 5、拉丁詞 6：寫明的代價');
  assert.equal(zh('Vue 框架'), true, '漢字 2、拉丁詞 1');
  assert.equal(zh('React 元件 hooks 用法'), true, '漢字 4、拉丁詞 2');
  assert.equal(zh('API 文件 for you'), false, '漢字 2、拉丁詞 3');
  assert.equal(zh('文件 API docs'), true, '漢字 2、拉丁詞 2：相等算目標語言');
  assert.equal(us.isSelectionTargetLang(eng, 'zh-CN'), false, '簡體目標同一條');
  // 日文目標
  const ja = (t) => us.isSelectionTargetLang(t, 'ja');
  assert.equal(ja('I love ポケモン and many other games from Japan'), false);
  assert.equal(ja('ありがとう'), true);
  assert.equal(ja('日本語の文'), true);
});

// ---------------------------------------------------------------------------
// 上下文
// ---------------------------------------------------------------------------

test('buildSelectionContext：段落含選取文字 → 整段；找不到、段落就是選取文字、空的 → null', () => {
  const para = 'The bank of the river was steep and muddy.';
  assert.equal(us.buildSelectionContext(para, 'bank'), para);
  assert.equal(us.buildSelectionContext(`  The bank\n of the   river  `, 'bank of the'), 'The bank of the river', '空白先正規化再比對');
  assert.equal(us.buildSelectionContext(para, 'mountain'), null, '找不到選取文字：不送上下文');
  assert.equal(us.buildSelectionContext('bank', 'bank'), null);
  assert.equal(us.buildSelectionContext(' bank ', 'bank\n'), null);
  assert.equal(us.buildSelectionContext('', 'bank'), null);
  assert.equal(us.buildSelectionContext(para, ''), null);
  assert.equal(us.buildSelectionContext(null, 'x'), null);
});

test('buildSelectionContext：超過 600 字元 → 以選取處為中心截 600 以內、一定含選取文字；選取文字本身放不下 → null', () => {
  const before = 'a'.repeat(1000);
  const after = 'b'.repeat(1000);
  const para = `${before} TARGET ${after}`;
  const ctx = us.buildSelectionContext(para, 'TARGET');
  assert.ok(ctx.length <= 600, String(ctx.length));
  assert.ok(ctx.length >= 590);
  assert.ok(ctx.includes('TARGET'));
  const i = ctx.indexOf('TARGET');
  assert.ok(Math.abs(i - (ctx.length - i - 6)) <= 4, '選取處大致在中間');
  // 選取處在段落開頭／結尾：視窗貼齊邊緣
  const head = us.buildSelectionContext(`TARGET ${after}`, 'TARGET');
  assert.ok(head.startsWith('TARGET') && head.length <= 600);
  const tail = us.buildSelectionContext(`${before} TARGET`, 'TARGET');
  assert.ok(tail.endsWith('TARGET') && tail.length <= 600);
  // 選取文字和上限一樣長或更長：上下文沒有意義
  assert.equal(us.buildSelectionContext(`${before} ${'c'.repeat(600)} ${after}`, 'c'.repeat(600)), null);
  // 自訂上限
  assert.ok(us.buildSelectionContext(para, 'TARGET', 50).length <= 50);
});

test('buildSelectionContext（有位移）：以選取起點在段落裡的實際位置為中心（重複的詞取選的那一次）；空白正規化後仍對得上；對不上或位移不合法 → null', () => {
  const head = 'A river bank here. ';
  const tail = ' money bank account ';
  const para = `${head}${'a'.repeat(1000)}${tail}${'b'.repeat(1000)}`;
  const second = para.lastIndexOf('bank');
  const ctx = us.buildSelectionContext(para, 'bank', 600, second);
  assert.ok(ctx && ctx.length <= 600);
  assert.ok(ctx.includes('money bank account'), '以選的那一次（後面）為中心');
  assert.ok(!ctx.includes('river bank'));
  // 選前面那一次
  const c1 = us.buildSelectionContext(para, 'bank', 600, para.indexOf('bank'));
  assert.ok(c1.includes('river bank') && !c1.includes('money'));
  // 原始段落有多餘空白／換行（位移是原始文字的位移）
  const raw = `  \n A river   bank here.\n\n   ${'a'.repeat(1000)}   money \t  bank account ${'b'.repeat(1000)} `;
  const rawSecond = raw.lastIndexOf('bank');
  const c2 = us.buildSelectionContext(raw, 'bank', 600, rawSecond);
  assert.ok(c2.includes('money bank account') && !c2.includes('river'));
  // 起點落在詞前面的空白裡（拖曳選取常見）：仍對得上
  const c3 = us.buildSelectionContext(raw, ' bank', 600, rawSecond - 2);
  assert.ok(c3.includes('money bank account') && !c3.includes('river'));
  // 起點在詞中間（選了 ank）
  const c4 = us.buildSelectionContext(raw, 'ank acc', 600, rawSecond + 1);
  assert.ok(c4.includes('money bank account'));
  // 位移處不是選取文字（算錯了）→ 不送，不可退回第一次出現的位置
  assert.equal(us.buildSelectionContext(para, 'bank', 600, 500), null);
  assert.equal(us.buildSelectionContext('The bank of the river.', 'bank', 600, 0), null, '短段落也一樣：位移對不上就不送');
  for (const bad of [-1, para.length + 1, 1.5, NaN, '3', Infinity]) {
    assert.equal(us.buildSelectionContext(para, 'bank', 600, bad), null, String(bad));
  }
  // 短段落位移對得上：整段
  assert.equal(us.buildSelectionContext('The bank of the river.', 'bank', 600, 4), 'The bank of the river.');
  // 沒有位移（undefined／null）才退回 indexOf
  assert.ok(us.buildSelectionContext(para, 'bank', 600).includes('river bank'));
  assert.ok(us.buildSelectionContext(para, 'bank', 600, null).includes('river bank'));
});

test('buildSelectionContext：截斷不切在代理對中間（頭尾都試）', () => {
  const emoji = '😀';   // 2 個 UTF-16 單位
  for (let shift = 0; shift < 4; shift++) {
    const para = 'x'.repeat(shift) + emoji.repeat(500) + ' TARGET ' + emoji.repeat(500);
    const ctx = us.buildSelectionContext(para, 'TARGET');
    assert.ok(ctx.length <= 600);
    assert.ok(ctx.includes('TARGET'));
    const first = ctx.charCodeAt(0);
    const last = ctx.charCodeAt(ctx.length - 1);
    assert.ok(!(first >= 0xdc00 && first <= 0xdfff), `shift ${shift}：開頭是落單的低位代理`);
    assert.ok(!(last >= 0xd800 && last <= 0xdbff), `shift ${shift}：結尾是落單的高位代理`);
    assert.doesNotThrow(() => encodeURIComponent(ctx), '沒有落單的代理（可正常編碼）');
  }
});

// ---------------------------------------------------------------------------
// 回應
// ---------------------------------------------------------------------------

test('validateSelectionResult：word／text 只取白名單字串欄位；senses 最多 3 筆、壞的筆略過；形狀不對 → null', () => {
  const w = us.validateSelectionResult({
    kind: 'word', translation: '銀行', reading: 'bæŋk', extra: '<b>x</b>',
    senses: [{ pos: 'n.', meaning: '銀行', x: 1 }, { pos: 'n.', meaning: '河岸' }, null, { pos: 1, meaning: 'x' }, { pos: 'v.', meaning: '存錢' }, { pos: 'v.', meaning: '傾斜' }],
  });
  assert.deepEqual(w, { kind: 'word', translation: '銀行', reading: 'bæŋk', senses: [{ pos: 'n.', meaning: '銀行' }, { pos: 'n.', meaning: '河岸' }, { pos: 'v.', meaning: '存錢' }] });
  assert.deepEqual(us.validateSelectionResult({ kind: 'word', translation: '快樂', reading: null, senses: [] }), { kind: 'word', translation: '快樂', reading: '', senses: [] });
  assert.deepEqual(us.validateSelectionResult({ kind: 'text', translation: '一句話。', senses: [{ pos: 'x', meaning: 'y' }] }), { kind: 'text', translation: '一句話。' });
  // 長度不比伺服器緊（伺服器譯文上限 20000）：腳本不截、不拒
  const long = '譯'.repeat(20000);
  assert.equal(us.validateSelectionResult({ kind: 'text', translation: long }).translation, long);
  for (const bad of [null, [], 'x', {}, { kind: 'text' }, { kind: 'text', translation: '  ' }, { kind: 'text', translation: 5 },
    { kind: 'other', translation: 'x' }, { kind: 'word', translation: 'x' }, { kind: 'word', translation: 'x', senses: 'no' }]) {
    assert.equal(us.validateSelectionResult(bad), null, JSON.stringify(bad));
  }
});

test('selectionOutcome：成功、中止、各錯誤狀態都對應到白話訊息鍵（每條都有結果，不會卡在載入中）', () => {
  const ok = us.selectionOutcome({ status: 200, json: { kind: 'text', translation: '譯文' }, xCache: 'HIT' });
  assert.deepEqual(ok, { ok: true, result: { kind: 'text', translation: '譯文' }, cached: true });
  assert.equal(us.selectionOutcome({ status: 200, json: { kind: 'text', translation: '譯文' }, xCache: null }).cached, false);
  const key = (raw) => us.selectionOutcome(raw).key;
  const err = (status, code) => ({ status, json: { error: { code, message: '伺服器的訊息不顯示' } } });
  assert.equal(key({ status: 0, failure: 'abort' }), null);
  assert.equal(key({ status: 0, failure: 'timeout' }), 'selTimeout');
  assert.equal(key({ status: 0, failure: 'network' }), 'serverDown');
  assert.equal(key(null), 'serverDown');
  assert.equal(key(err(401, 'UNAUTHORIZED')), 'badToken');
  assert.equal(key(err(403, 'FORBIDDEN')), 'badToken');
  assert.equal(key(err(404, 'NOT_FOUND')), 'serverOutdated');
  assert.equal(key({ status: 404, json: undefined }), 'serverOutdated');
  assert.equal(key(err(503, 'QUEUE_FULL')), 'selBusy');
  assert.equal(key(err(503, 'ISOLATION_CHECK_FAILED')), 'isolationFailed');
  assert.equal(key(err(503, 'SHUTTING_DOWN')), 'serverDown');
  assert.equal(key(err(504, 'TIMEOUT')), 'selTimeout');
  assert.equal(key({ status: 504 }), 'selTimeout');
  assert.equal(key(err(502, 'INVALID_MODEL_JSON')), 'selFailed');
  assert.equal(key(err(502, 'SCHEMA_MISMATCH')), 'selFailed');
  assert.equal(key(err(413, 'PAYLOAD_TOO_LARGE')), 'selFailed');
  assert.equal(key(err(500, 'INTERNAL_ERROR')), 'selFailed');
  assert.deepEqual(us.selectionOutcome({ status: 200, json: { kind: 'text' } }), { ok: false, key: 'selFailed', status: 200, code: 'BAD_SHAPE' });
  const e = us.selectionOutcome(err(503, 'QUEUE_FULL'));
  assert.deepEqual(e, { ok: false, key: 'selBusy', status: 503, code: 'QUEUE_FULL' });
  // 每個訊息鍵三語都有
  for (const k of ['selTimeout', 'serverDown', 'badToken', 'serverOutdated', 'selBusy', 'isolationFailed', 'selFailed', 'notPaired']) {
    for (const lang of ['zh-TW', 'en', 'ja']) assert.ok(us.MESSAGES[lang][k], `${lang}.${k}`);
  }
});

test('MESSAGES：反白翻譯的新鍵三語都有、沒有佔位符', () => {
  const keys = ['selTranslate', 'selLoading', 'selCopy', 'selCopied', 'selCopyFailed', 'selBusy', 'selTimeout', 'selFailed'];
  for (const lang of ['zh-TW', 'en', 'ja']) {
    for (const k of keys) {
      assert.equal(typeof us.MESSAGES[lang][k], 'string', `${lang}.${k}`);
      assert.ok(us.MESSAGES[lang][k].trim().length > 0, `${lang}.${k}`);
      assert.ok(!/[{}]/.test(us.MESSAGES[lang][k]), `${lang}.${k}`);
    }
  }
  assert.match(us.t('selBusy', 'zh-TW'), /忙碌/);
  assert.match(us.t('selCopied', 'en'), /Copied/);
  assert.equal(us.t('selCopy', 'ja'), us.MESSAGES.ja.selCopy);
});

// ---------------------------------------------------------------------------
// 位置
// ---------------------------------------------------------------------------

test('selectionAnchorPos：放在下方左緣對齊；下面放不下就放上面；夾在可視範圍內（四邊留邊）', () => {
  const rect = { left: 100, top: 200, right: 300, bottom: 220 };
  assert.deepEqual(us.selectionAnchorPos(rect, 1200, 800, 360, 100), { left: 100, top: 226, above: false });
  // 下面放不下 → 上面
  const low = { left: 100, top: 700, right: 300, bottom: 720 };
  assert.deepEqual(us.selectionAnchorPos(low, 1200, 800, 360, 100), { left: 100, top: 594, above: true });
  // 上下都放不下 → 夾在可視範圍（貼下緣留邊）
  const mid = { left: 100, top: 60, right: 300, bottom: 80 };
  const tall = us.selectionAnchorPos(mid, 1200, 300, 360, 250);
  assert.equal(tall.above, false);
  assert.equal(tall.top, 300 - 250 - 8);
  // 右邊超出 → 往左推；左邊超出 → 留邊
  assert.equal(us.selectionAnchorPos({ left: 1100, top: 10, bottom: 30 }, 1200, 800, 360, 100).left, 1200 - 360 - 8);
  assert.equal(us.selectionAnchorPos({ left: -50, top: 10, bottom: 30 }, 1200, 800, 360, 100).left, 8);
  // 視窗比框還小 → 貼左上留邊
  assert.deepEqual(us.selectionAnchorPos(rect, 200, 100, 360, 300), { left: 8, top: 8, above: false });
  // 自訂間距與留邊
  assert.deepEqual(us.selectionAnchorPos(rect, 1200, 800, 24, 24, { gap: 2, margin: 0 }), { left: 100, top: 222, above: false });
  // 壞輸入不丟例外、回整數
  const z = us.selectionAnchorPos(null, NaN, undefined, 'x', null);
  assert.ok(Number.isInteger(z.left) && Number.isInteger(z.top));
});

// ---------------------------------------------------------------------------
// 0.9.5 邊翻邊顯示：交件／取件回應的分類（plans/imt-lite-selection-stream.md 第 5 節＋審查後修訂 D）
// ---------------------------------------------------------------------------

test('0.9.5 常數：三個新端點、取件逾時 5 秒、內容沒變等 150 毫秒、連續 2 筆失敗才算失敗', () => {
  assert.equal(us.SELECTION_START_PATH, '/translate/selection/start');
  assert.equal(us.SELECTION_POLL_PATH, '/translate/selection/poll');
  assert.equal(us.SELECTION_CANCEL_PATH, '/translate/selection/cancel');
  assert.equal(us.SEL_POLL_TIMEOUT_MS, 5000);
  assert.equal(us.SEL_POLL_IDLE_MS, 150);
  assert.equal(us.SEL_POLL_MAX_FAILS, 2);
});

test('0.9.5 selectionStreamStep：交件（legacy／id／完成／錯誤）、取件（半截／完成／重試／錯誤）；形狀不對一律 BAD_SHAPE', () => {
  const S = (raw) => us.selectionStreamStep(raw, 'start');
  const P = (raw) => us.selectionStreamStep(raw, 'poll');
  const ID = '0123456789abcdef'.repeat(2);
  const err = (status, code) => ({ status, json: { error: { code, message: 'm' } } });
  const BAD = { step: 'end', outcome: { ok: false, key: 'selFailed', status: 200, code: 'BAD_SHAPE' } };
  // 交件
  assert.deepEqual(S(err(404, 'NOT_FOUND')), { step: 'legacy' });
  assert.deepEqual(S({ status: 405, json: undefined }), { step: 'legacy' });
  assert.deepEqual(S({ status: 202, json: { id: ID } }), { step: 'id', id: ID });
  for (const id of [ID.toUpperCase(), ID.slice(1), `${ID}0`, 12, null]) assert.deepEqual(S({ status: 202, json: { id } }), BAD, String(id));
  assert.deepEqual(S({ status: 202, json: undefined }), BAD);
  assert.deepEqual(S({ status: 200, json: { done: true, result: { kind: 'text', translation: '譯' } }, xCache: 'HIT' }),
    { step: 'end', outcome: { ok: true, result: { kind: 'text', translation: '譯' }, cached: true } });
  assert.deepEqual(S({ status: 200, json: { kind: 'text', translation: '譯' } }), BAD, '交件不收舊端點的形狀');
  assert.deepEqual(S({ status: 200, json: { done: false, rev: 0, text: 'x' } }), BAD, '交件不會回進行中');
  assert.equal(S(err(503, 'QUEUE_FULL')).outcome.key, 'selBusy');
  assert.equal(S({ status: 0, failure: 'network' }).outcome.key, 'serverDown', '交件的網路錯誤不重試');
  assert.equal(S({ status: 0, failure: 'timeout' }).outcome.key, 'selTimeout');
  assert.equal(S({ status: 0, failure: 'abort' }).outcome.key, null);
  // 取件
  assert.deepEqual(P({ status: 200, json: { done: false, rev: 0, text: null } }), { step: 'partial', rev: 0, text: null });
  assert.deepEqual(P({ status: 200, json: { done: false, rev: 3, text: '<b>半</b>\n截' } }), { step: 'partial', rev: 3, text: '<b>半</b>\n截' });
  for (const j of [{ done: false, rev: -1, text: 'x' }, { done: false, rev: 1.5, text: 'x' }, { done: false, rev: '1', text: 'x' },
    { done: false, text: 'x' }, { done: false, rev: 0, text: '' }, { done: false, rev: 0, text: 3 }, { done: false, rev: 0 },
    { rev: 0, text: 'x' }, { done: 'true', result: {} }]) {
    assert.deepEqual(P({ status: 200, json: j }), BAD, JSON.stringify(j));
  }
  assert.deepEqual(P({ status: 200, json: null }), BAD);
  assert.deepEqual(P({ status: 200, json: { done: true, result: { kind: 'word', translation: 'x' } } }), BAD, '完成的 result 走同一套驗證');
  const w = P({ status: 200, json: { done: true, result: { kind: 'word', translation: '銀行', senses: [] } }, xCache: 'MISS' });
  assert.deepEqual(w, { step: 'end', outcome: { ok: true, result: { kind: 'word', translation: '銀行', reading: '', senses: [] }, cached: false } });
  assert.deepEqual(P({ status: 0, failure: 'network' }), { step: 'retry', outcome: { ok: false, key: 'serverDown', status: 0, code: '' } });
  assert.deepEqual(P({ status: 0, failure: 'timeout' }), { step: 'retry', outcome: { ok: false, key: 'selTimeout', status: 0, code: '' } });
  assert.equal(P({ status: 0, failure: 'abort' }).outcome.key, null);
  assert.deepEqual(P(err(404, 'UNKNOWN_TICKET')), { step: 'end', outcome: { ok: false, key: 'selFailed', status: 404, code: 'UNKNOWN_TICKET' } });
  assert.equal(P(err(404, 'NOT_FOUND')).step, 'end', '取件的 404 不會退回舊端點');
  assert.equal(P(err(504, 'TIMEOUT')).outcome.key, 'selTimeout');
  assert.equal(P(err(502, 'INVALID_MODEL_JSON')).outcome.key, 'selFailed');
  assert.equal(P(err(401, 'UNAUTHORIZED')).outcome.key, 'badToken');
  assert.equal(P(null).step, 'retry');
});
