'use strict';
// 第三階段網頁文字翻譯：腳本純邏輯（plans/imt-lite-m3-webpage.md「測試方式」第 5 項）。
// Node 直接 require 純邏輯段；傳輸層用假的 request 與假計時器驅動（寫法同 userscript-transport.test.js）。
const test = require('node:test');
const assert = require('node:assert/strict');
const us = require('../userscript/translate.user.js');

const flush = () => new Promise((r) => setImmediate(r));
const tk = (n) => n.toString(16).padStart(24, '0');   // 合法的號碼牌
const HOUR = 60 * 60 * 1000;

// 追蹤 promise 的結果：state = pending｜resolved｜rejected
function track(handle) {
  const t = { handle, state: 'pending', value: undefined };
  handle.promise.then((v) => { t.state = 'resolved'; t.value = v; }, (e) => { t.state = 'rejected'; t.value = e; });
  return t;
}

// 假的 request＋假計時器；transportOpts 給 createTicketTransport 的額外參數（undefined＝不建傳輸層）
function rig(transportOpts, senderOpts = {}) {
  const reqs = [];
  const timers = new Map();
  let nextTimer = 1;
  function request(path, body, timeoutMs, cb) {
    const r = { path, body: JSON.parse(JSON.stringify(body)), timeoutMs, cb, aborted: false, done: false };
    reqs.push(r);
    return { abort() { r.aborted = true; } };
  }
  const transport = transportOpts === undefined ? undefined : us.createTicketTransport({
    request,
    setTimer(fn, ms) { const id = nextTimer++; timers.set(id, { fn, ms }); return id; },
    clearTimer(id) { timers.delete(id); },
    now: () => 0,
    ...transportOpts,
  });
  const sender = us.createWebSender({ transport, request, ...senderOpts });
  const h = {
    reqs, transport, sender, timers,
    last: () => reqs[reqs.length - 1],
    answer(r, res) { assert.equal(r.done, false, '同一筆請求只能回一次'); r.done = true; r.cb(res); },
    send: (body, opts) => track(sender.send(body, opts)),
  };
  return h;
}

const WEB_TRANSPORT = { submitPath: us.WEB_SUBMIT_PATH, pollPath: us.WEB_POLL_PATH, resultField: us.WEB_RESULT_FIELD };
const BODY = (n) => ({ items: [{ id: `p${n}`, text: `Hello ${n}` }], targetLang: 'zh-TW' });

// ---------------------------------------------------------------------------
// 傳輸層參數化（createTicketTransport）
// ---------------------------------------------------------------------------

test('常數：網頁端點路徑與結果欄位', () => {
  assert.equal(us.WEB_SYNC_PATH, '/translate/webpage');
  assert.equal(us.WEB_SUBMIT_PATH, '/translate/webpage/submit');
  assert.equal(us.WEB_POLL_PATH, '/translate/webpage/poll');
  assert.equal(us.WEB_RESULT_FIELD, 'items');
});

test('createTicketTransport：自訂 submitPath／pollPath／resultField——交件、取件走網頁路徑，結果欄位是 items', async () => {
  const h = rig(WEB_TRANSPORT);
  const a = track(h.transport.send(BODY(1)));
  assert.equal(h.last().path, '/translate/webpage/submit');
  assert.deepEqual(h.last().body, BODY(1));
  h.answer(h.last(), { status: 202, json: { status: 'pending', ticket: tk(1), pollWaitMs: 1000 } });
  assert.equal(h.last().path, '/translate/webpage/poll');
  assert.deepEqual(h.last().body.tickets, [tk(1)]);
  h.answer(h.last(), { status: 200, json: { results: [{ ticket: tk(1), status: 'done', items: [{ id: 'p1', text: '你好 1' }], cached: false }] } });
  await flush();
  assert.equal(a.state, 'resolved');
  assert.deepEqual(a.value, { items: [{ id: 'p1', text: '你好 1' }], cached: false });

  // 交件就完成（200 done）也用 items；X-Cache: HIT → cached
  const b = track(h.transport.send(BODY(2)));
  h.answer(h.last(), { status: 200, json: { status: 'done', items: [{ id: 'p2', text: '你好 2' }] }, xCache: 'HIT' });
  await flush();
  assert.deepEqual(b.value, { items: [{ id: 'p2', text: '你好 2' }], cached: true });
});

test('createTicketTransport：resultField 是 items 時，回應只有 cues → 當成內容不對（http 200 錯誤），不會拿錯欄位', async () => {
  const h = rig(WEB_TRANSPORT);
  const a = track(h.transport.send(BODY(1)));
  h.answer(h.last(), { status: 200, json: { status: 'done', cues: [{ id: 'p1', text: 'x' }] } });
  await flush();
  assert.equal(a.state, 'rejected');
  assert.deepEqual(a.value, { kind: 'http', status: 200, code: '' });

  const b = track(h.transport.send(BODY(2)));
  h.answer(h.last(), { status: 202, json: { status: 'pending', ticket: tk(2) } });
  h.answer(h.last(), { status: 200, json: { results: [{ ticket: tk(2), status: 'done', cues: [] }] } });
  await flush();
  assert.equal(b.state, 'rejected');
  assert.deepEqual(b.value, { kind: 'http', status: 200, code: '' });
});

test('createTicketTransport：不傳新參數（或傳不合法的值）→ 與字幕原本完全相同（路徑、結果形狀 { cues, cached }）', async () => {
  for (const extra of [{}, { submitPath: 'translate/x', pollPath: '/has space', resultField: '__proto__' }, { submitPath: 5, pollPath: null, resultField: '' }]) {
    const h = rig(extra);
    const a = track(h.transport.send({ cues: [{ id: 'c1', text: '句1' }], targetLang: 'zh-TW' }));
    assert.equal(h.last().path, '/translate/subtitles/submit', JSON.stringify(extra));
    h.answer(h.last(), { status: 202, json: { status: 'pending', ticket: tk(1) } });
    assert.equal(h.last().path, '/translate/subtitles/poll');
    h.answer(h.last(), { status: 200, json: { results: [{ ticket: tk(1), status: 'done', cues: [{ id: 'c1', text: 'T' }], cached: true }] } });
    await flush();
    assert.deepEqual(a.value, { cues: [{ id: 'c1', text: 'T' }], cached: true });
    assert.deepEqual(Object.keys(a.value), ['cues', 'cached']);
  }
});

test('createTicketTransport：網頁路徑的交件 404 → unsupported（與字幕相同），之後 supported() === false', async () => {
  const h = rig(WEB_TRANSPORT);
  const a = track(h.transport.send(BODY(1)));
  h.answer(h.last(), { status: 404, json: { error: { code: 'NOT_FOUND', message: 'x' } } });
  await flush();
  assert.deepEqual(a.value, { kind: 'unsupported' });
  assert.equal(h.transport.supported(), false);
});

// ---------------------------------------------------------------------------
// createWebSender：號碼牌 → 同步 → 舊伺服器
// ---------------------------------------------------------------------------

test('createWebSender：交件／取件成功 → { items, cached, via: ticket }；promote 轉給傳輸層', async () => {
  const h = rig(WEB_TRANSPORT);
  const a = h.send(BODY(1), { urgent: true });
  assert.equal(h.last().path, '/translate/webpage/submit');
  assert.equal(h.last().body.urgent, true);
  h.answer(h.last(), { status: 202, json: { status: 'pending', ticket: tk(1) } });
  assert.equal(h.last().path, '/translate/webpage/poll');   // 取件 #1 在飛
  const b = h.send(BODY(2));
  b.handle.promote();   // 還在排隊 → 交件時帶 urgent
  h.answer(h.last(), { status: 200, json: { results: [{ ticket: tk(1), status: 'pending' }] } });
  assert.equal(h.last().path, '/translate/webpage/submit');
  assert.equal(h.last().body.urgent, true);
  h.answer(h.last(), { status: 202, json: { status: 'pending', ticket: tk(2) } });
  b.handle.promote();   // 已拿到號碼牌 → 下一筆取件帶 urgent
  h.answer(h.last(), { status: 200, json: { results: [{ ticket: tk(1), status: 'pending' }, { ticket: tk(2), status: 'pending' }] } });
  assert.equal(h.last().path, '/translate/webpage/poll');
  assert.deepEqual(h.last().body.urgent, [tk(2)]);
  h.answer(h.last(), { status: 200, json: { results: [
    { ticket: tk(1), status: 'done', items: [{ id: 'p1', text: '一' }], cached: true },
    { ticket: tk(2), status: 'done', items: [{ id: 'p2', text: '二' }] },
  ] } });
  await flush();
  assert.deepEqual(a.value, { items: [{ id: 'p1', text: '一' }], cached: true, via: 'ticket' });
  assert.deepEqual(b.value, { items: [{ id: 'p2', text: '二' }], cached: false, via: 'ticket' });
});

test('createWebSender：交件 404 → 同一個控制柄改走同步 POST /translate/webpage（200）；之後直接走同步', async () => {
  const h = rig(WEB_TRANSPORT, { syncTimeoutMs: 1234 });
  const a = h.send(BODY(1));
  h.answer(h.last(), { status: 404, json: null });
  await flush();
  assert.equal(h.last().path, '/translate/webpage');
  assert.equal(h.last().timeoutMs, 1234);
  assert.deepEqual(h.last().body, BODY(1), '同步送法送原本的 body（不帶 urgent／drop）');
  h.answer(h.last(), { status: 200, json: { items: [{ id: 'p1', text: '一' }] }, xCache: 'MISS' });
  await flush();
  assert.deepEqual(a.value, { items: [{ id: 'p1', text: '一' }], cached: false, via: 'sync' });
  assert.equal(h.transport.supported(), false);

  const n = h.reqs.length;
  const b = h.send(BODY(2));
  assert.equal(h.reqs.length, n + 1);
  assert.equal(h.last().path, '/translate/webpage', '不再試交件');
  h.answer(h.last(), { status: 200, json: { items: [{ id: 'p2', text: '二' }] }, xCache: 'HIT' });
  await flush();
  assert.deepEqual(b.value, { items: [{ id: 'p2', text: '二' }], cached: true, via: 'sync' });
});

test('createWebSender：交件 404＋同步也 404 → { kind: outdated }：停止、不重試，提示「伺服器需要更新」', async () => {
  const h = rig(WEB_TRANSPORT);
  const a = h.send(BODY(1));
  h.answer(h.last(), { status: 404, json: null });
  await flush();
  h.answer(h.last(), { status: 404, json: { error: { code: 'NOT_FOUND', message: 'x' } } });
  await flush();
  assert.equal(a.state, 'rejected');
  assert.deepEqual(a.value, { kind: 'outdated' });
  assert.equal(us.classifyWebError(a.value), 'stop');
  assert.equal(us.webStopReasonOf(a.value), 'outdated');
  assert.equal(us.webStopMessageKey(us.webStopReasonOf(a.value)), 'serverOutdated');
  assert.equal(h.reqs.length, 2, '沒有再送任何請求');
  // 字幕的分類不受影響（字幕從來不會產生這個 kind）
  assert.equal(us.classifyError({ kind: 'outdated' }), 'fail');
  assert.equal(us.stopReasonOf({ kind: 'outdated' }), null);
});

test('createWebSender：同步端點的其他錯誤與傳輸層同形狀，分類照字幕', async () => {
  const h = rig(undefined);   // 沒有傳輸層 → 只走同步
  const a = h.send(BODY(1));
  assert.equal(h.last().path, '/translate/webpage');
  h.answer(h.last(), { status: 503, json: { error: { code: 'QUEUE_FULL', message: 'x' } }, keyHash: 'kh1' });
  await flush();
  assert.deepEqual(a.value, { kind: 'http', status: 503, code: 'QUEUE_FULL', keyHash: 'kh1' });
  assert.equal(us.classifyWebError(a.value), 'backoff');

  const b = h.send(BODY(2));
  h.answer(h.last(), { status: 0, failure: 'network' });
  await flush();
  assert.deepEqual(b.value, { kind: 'network' });
  assert.equal(us.classifyWebError(b.value), 'stop');
  assert.equal(us.webStopMessageKey(us.webStopReasonOf(b.value)), 'serverDown');

  const c = h.send(BODY(3));
  h.answer(h.last(), { status: 401, json: { error: { code: 'UNAUTHORIZED', message: 'x' } } });
  await flush();
  assert.equal(us.webStopReasonOf(c.value), 'auth');
  assert.equal(us.webStopMessageKey('auth'), 'badToken');
  assert.equal(us.webStopMessageKey('isolation'), 'isolationFailed');
  assert.equal(us.webStopMessageKey('shutdown'), 'serverDown');
  assert.equal(us.webStopMessageKey(null), null);

  const d = h.send(BODY(4));
  h.answer(h.last(), { status: 200, json: { cues: [] } });
  await flush();
  assert.deepEqual(d.value, { kind: 'http', status: 200, code: '' }, '200 但沒有 items → 內容不對');
  assert.equal(us.classifyWebError({ kind: 'http', status: 504, code: 'TIMEOUT' }), 'retry');
});

test('webSyncOutcome：各種原始回應', () => {
  assert.deepEqual(us.webSyncOutcome({ status: 200, json: { items: [] }, xCache: 'HIT' }), { ok: true, items: [], cached: true });
  assert.deepEqual(us.webSyncOutcome({ status: 404 }), { ok: false, error: { kind: 'outdated' } });
  assert.deepEqual(us.webSyncOutcome({ status: 0, failure: 'timeout' }), { ok: false, error: { kind: 'timeout' } });
  assert.deepEqual(us.webSyncOutcome(null), { ok: false, error: { kind: 'network' } });
  assert.deepEqual(us.webSyncOutcome({ status: 413, json: { error: { code: 'PAYLOAD_TOO_LARGE' } } }),
    { ok: false, error: { kind: 'http', status: 413, code: 'PAYLOAD_TOO_LARGE' } });
});

test('createWebSender：abort → 立刻以 abort 結束、底層被中止；晚到的結果（含交件 404 後的同步）一律丟棄', async () => {
  const h = rig(WEB_TRANSPORT);
  const a = h.send(BODY(1));
  const submit = h.last();
  a.handle.abort();
  await flush();
  assert.deepEqual(a.value, { kind: 'abort' });
  a.handle.promote();   // 作廢後不做事、不拋例外

  // 同步階段的 abort：底層請求被中止，晚到的 200 不會變成成功
  const h2 = rig(undefined);
  const b = h2.send(BODY(2));
  const r = h2.last();
  b.handle.abort();
  assert.equal(r.aborted, true);
  h2.answer(r, { status: 200, json: { items: [{ id: 'p2', text: 'x' }] } });
  await flush();
  assert.deepEqual(b.value, { kind: 'abort' });

  // 交件在飛時 abort，之後交件才回 404：不會退回同步送法
  const n = h.reqs.length;
  h.answer(submit, { status: 404, json: null });
  await flush();
  assert.equal(h.reqs.filter((x) => x.path === '/translate/webpage').length, 0);
  assert.equal(h.reqs.length, n, '沒有再送任何請求');
});

test('matchWebItems：數量、順序、id 都要對上；text 要是字串', () => {
  const sent = [{ id: 'p1', text: 'a' }, { id: 7, text: 'b' }];
  assert.deepEqual(us.matchWebItems(sent, [{ id: 'p1', text: 'A' }, { id: '7', text: 'B' }]), [{ id: 'p1', text: 'A' }, { id: 7, text: 'B' }]);
  assert.equal(us.matchWebItems(sent, [{ id: 'p1', text: 'A' }]), null);
  assert.equal(us.matchWebItems(sent, [{ id: 7, text: 'B' }, { id: 'p1', text: 'A' }]), null);
  assert.equal(us.matchWebItems(sent, [{ id: 'p1', text: 'A' }, { id: 7, text: null }]), null);
  assert.equal(us.matchWebItems(sent, null), null);
  assert.deepEqual(us.matchWebItems([], []), []);
});

// ---------------------------------------------------------------------------
// 語言判定與文字過濾
// ---------------------------------------------------------------------------

test('normalizeWebText：連續空白（換行、全形空白、不換行空白）壓成一個半形空白、去頭尾', () => {
  assert.equal(us.normalizeWebText('  Hello\n\t  world\u00a0\u3000again  '), 'Hello world again');
  assert.equal(us.normalizeWebText(''), '');
  assert.equal(us.normalizeWebText(null), '');
  assert.equal(us.normalizeWebText(42), '');
});

test('isTargetLanguageText（目標中文）：繁中、簡中都算已是中文；英文、日文（含漢字）、韓文不是', () => {
  for (const tl of ['zh-TW', 'zh-CN']) {
    assert.equal(us.isTargetLanguageText('這是一段繁體中文的說明文字。', tl), true, tl);
    assert.equal(us.isTargetLanguageText('这是一段简体中文的说明文字。', tl), true, `${tl} 簡體也不翻`);
    assert.equal(us.isTargetLanguageText('The quick brown fox jumps over the lazy dog.', tl), false);
    assert.equal(us.isTargetLanguageText('東京都の知事選挙が行われました。', tl), false, '日文含漢字但有假名');
    assert.equal(us.isTargetLanguageText('コーヒー', tl), false);
    assert.equal(us.isTargetLanguageText('한국어 문장입니다.', tl), false);
    assert.equal(us.isTargetLanguageText('12345 !!!', tl), false, '沒有字母');
  }
});

test('isTargetLanguageText：標成日文（ja*）的頁面上，全漢字短句仍當日文（要翻）；沒標的當中文', () => {
  assert.equal(us.isTargetLanguageText('東京都知事選挙', 'zh-TW'), true);
  assert.equal(us.isTargetLanguageText('東京都知事選挙', 'zh-TW', 'ja'), false);
  assert.equal(us.isTargetLanguageText('東京都知事選挙', 'zh-TW', 'ja-JP'), false);
  assert.equal(us.isTargetLanguageText('東京都知事選挙', 'zh-TW', ' JA '), false);
  assert.equal(us.isTargetLanguageText('東京都知事選挙', 'zh-TW', 'zh-Hant'), true);
});

test('isTargetLanguageText：行內程式碼句子——中文句子夾英文識別字仍是中文；英文句子夾識別字仍是英文', () => {
  assert.equal(us.isTargetLanguageText('使用 useState() 管理元件狀態', 'zh-TW'), true);
  assert.equal(us.isTargetLanguageText('React 是一個 JavaScript 函式庫', 'zh-TW'), true);
  assert.equal(us.isTargetLanguageText('Call useState() to add state to a component.', 'zh-TW'), false);
  assert.equal(us.isTargetLanguageText('Call useState() to add state to a component.', 'en'), true);
  assert.equal(us.isTargetLanguageText('使用 useState() 管理元件狀態', 'en'), false);
});

test('isTargetLanguageText（目標 en／ja／ko）', () => {
  assert.equal(us.isTargetLanguageText('Hello world, this is English.', 'en'), true);
  assert.equal(us.isTargetLanguageText('Hello world, this is English.', 'en', 'en-US'), true);
  assert.equal(us.isTargetLanguageText('Bonjour tout le monde', 'en', 'fr'), false, '標成其他拉丁字母語言 → 要翻');
  assert.equal(us.isTargetLanguageText('Hello world', 'en', 'zh-TW'), true, '中文頁面上的英文段落照文字判斷');
  assert.equal(us.isTargetLanguageText('這是中文', 'en'), false);

  assert.equal(us.isTargetLanguageText('東京都の知事選挙が行われました。', 'ja'), true);
  assert.equal(us.isTargetLanguageText('東京都知事選挙', 'ja'), false, '沒有假名不當日文');
  assert.equal(us.isTargetLanguageText('Hello world', 'ja'), false);

  assert.equal(us.isTargetLanguageText('한국어 문장입니다.', 'ko'), true);
  assert.equal(us.isTargetLanguageText('Hello world', 'ko'), false);

  assert.equal(us.isTargetLanguageText('Hello world', 'fr'), false, '不認得的目標語言 → false');
  assert.equal(us.isTargetLanguageText('', 'zh-TW'), false);
  assert.equal(us.isTargetLanguageText(null, 'zh-TW'), false);
});

test('scriptStats：漢字、假名（含長音「ー」）、諺文逐字；拉丁與其他字母一串算一個', () => {
  assert.deepEqual(us.scriptStats('使用 useState() 管理'), { han: 4, kana: 0, hangul: 0, latin: 1, other: 0, units: 5 });
  assert.deepEqual(us.scriptStats('コーヒー'), { han: 0, kana: 4, hangul: 0, latin: 0, other: 0, units: 4 });
  assert.deepEqual(us.scriptStats('Привет你好'), { han: 2, kana: 0, hangul: 0, latin: 0, other: 1, units: 3 });
  assert.deepEqual(us.scriptStats('、。，'), { han: 0, kana: 0, hangul: 0, latin: 0, other: 0, units: 0 }, '標點不算字');
});

test('webTextSkipReason：過短、網址、@帳號、純數字／標點／表情符號、已是目標語言；要翻回 null', () => {
  const opt = { targetLang: 'zh-TW' };
  assert.equal(us.webTextSkipReason('', opt), 'empty');
  assert.equal(us.webTextSkipReason('   \n ', opt), 'empty');
  assert.equal(us.webTextSkipReason('a', opt), 'short');
  assert.equal(us.webTextSkipReason('ab', opt), null, '剛好 minChars（2）不算過短');
  assert.equal(us.webTextSkipReason('ab', { ...opt, minChars: 3 }), 'short');
  assert.equal(us.webTextSkipReason(' a  b ', { ...opt, minChars: 3 }), null, '壓縮空白後算字元');
  assert.equal(us.webTextSkipReason('👍', { ...opt, minChars: 1 }), 'no-letters', '表情符號算一個字元');
  assert.equal(us.webTextSkipReason('https://example.com/a?b=1', opt), 'url');
  assert.equal(us.webTextSkipReason('http://example.com', opt), 'url');
  assert.equal(us.webTextSkipReason('See https://example.com', opt), null, '句子裡有網址照翻');
  assert.equal(us.webTextSkipReason('@someone_123', opt), 'mention');
  assert.equal(us.webTextSkipReason('@someone said hi', opt), null);
  assert.equal(us.webTextSkipReason('2024-12-07', opt), 'no-letters');
  assert.equal(us.webTextSkipReason('1,234.56', opt), 'no-letters');
  assert.equal(us.webTextSkipReason('!!! ??? ...', opt), 'no-letters');
  assert.equal(us.webTextSkipReason('😀😂🎉', opt), 'no-letters');
  assert.equal(us.webTextSkipReason('這段已經是中文了', opt), 'target-lang');
  assert.equal(us.webTextSkipReason('这段已经是中文了', opt), 'target-lang');
  assert.equal(us.webTextSkipReason('東京都知事選挙', { ...opt, langHint: 'ja' }), null);
  assert.equal(us.webTextSkipReason('Hello world', opt), null);
  assert.equal(us.webTextSkipReason('Hello world', { targetLang: 'en' }), 'target-lang');
  assert.equal(us.webTextSkipReason('Hello world', {}), null, '沒給目標語言用 zh-TW');
  assert.equal(us.webTextSkipReason('ab', { minChars: 0 }), null, 'minChars 不合法用預設 2');
  assert.equal(us.webTextSkipReason('a', { minChars: 'x' }), 'short');
});

test('webTextSkipReason：純表情符號序列（含 Unicode 歸為字母的 ℹ、變體選擇符、膚色、ZWJ、旗幟、鍵帽）略過；文字＋表情符號照翻', () => {
  const opt = { targetLang: 'zh-TW' };
  // ℹ（U+2139）在 Unicode 屬於字母類，加上 U+FE0F 後是表情符號
  assert.equal(us.webTextSkipReason('\u2139\uFE0F', {}), 'no-letters', 'ℹ️');
  assert.equal(us.webTextSkipReason('\u2122\uFE0F', opt), 'no-letters', '™️');
  assert.equal(us.webTextSkipReason('\u{1F44D}\u{1F3FD}', opt), 'no-letters', '👍🏽（膚色修飾）');
  assert.equal(us.webTextSkipReason('\u{1F468}\u200D\u{1F469}\u200D\u{1F467}', opt), 'no-letters', '👨‍👩‍👧（ZWJ）');
  assert.equal(us.webTextSkipReason('\u{1F1EF}\u{1F1F5}', opt), 'no-letters', '🇯🇵（區域指示符）');
  assert.equal(us.webTextSkipReason('1\uFE0F\u20E3', opt), 'no-letters', '1️⃣（鍵帽）');
  assert.equal(us.webTextSkipReason('✅ ✅', opt), 'no-letters', '✅ ✅');
  assert.equal(us.webTextSkipReason('Hello \u{1F44B}', opt), null, 'Hello 👋 要翻');
  assert.equal(us.webTextSkipReason('\u2139\uFE0F Read the docs first', opt), null, 'ℹ️ 開頭的英文句要翻');
  assert.equal(us.webTextSkipReason('今日は楽しかった\u{1F60A}', opt), null, '日文＋😊 要翻');
});

// ---------------------------------------------------------------------------
// 分批
// ---------------------------------------------------------------------------

const P = (id, chars, urgent) => (urgent === undefined ? { id, chars } : { id, chars, urgent });

test('planWebBatches：預設每批最多 8 段、合計 1600 字元、標記 24 個（單段上限仍是 4000）', () => {
  assert.equal(us.WEB_BATCH_MAX_ITEMS, 8);
  assert.equal(us.WEB_BATCH_MAX_CHARS, 1600);
  assert.equal(us.WEB_BATCH_MAX_MARKS, 24);
  assert.equal(us.WEB_ITEM_MAX_CHARS, 4000);
  const items = Array.from({ length: 17 }, (_, i) => P(`p${i}`, 10));
  const { batches, skipped } = us.planWebBatches(items);
  assert.deepEqual(batches.map((b) => b.ids.length), [8, 8, 1]);
  assert.deepEqual(batches.flatMap((b) => b.ids), items.map((x) => x.id), '保持輸入順序');
  assert.deepEqual(batches.map((b) => b.chars), [80, 80, 10]);
  assert.ok(batches.every((b) => b.urgent === false));
  assert.deepEqual(skipped, []);
});

test('planWebBatches：合計字元上限（預設 1600）——剛好等於上限同一批、多 1 個字元就換批；超過的單段自己一批', () => {
  const r1 = us.planWebBatches([P('a', 600), P('b', 1000), P('c', 1)]);
  assert.deepEqual(r1.batches.map((b) => b.ids), [['a', 'b'], ['c']]);
  assert.deepEqual(r1.batches.map((b) => b.chars), [1600, 1]);
  const r2 = us.planWebBatches([P('a', 600), P('b', 1001)]);
  assert.deepEqual(r2.batches.map((b) => b.ids), [['a'], ['b']]);
  const r4 = us.planWebBatches([P('s', 10), P('big', 3000), P('t', 10)]);
  assert.deepEqual(r4.batches.map((b) => b.ids), [['s'], ['big'], ['t']], '1601～4000 字的單段自己一批');
  // 指定上限 2500 時同理
  const r3 = us.planWebBatches([P('a', 1000), P('b', 1500), P('c', 1)], { maxChars: 2500 });
  assert.deepEqual(r3.batches.map((b) => b.chars), [2500, 1]);
});

test('planWebBatches：單段 2500／2501／4000／4001 字元的邊界（批次上限指定 2500）', () => {
  const C = { maxChars: 2500 };
  const { batches, skipped } = us.planWebBatches([P('s', 10), P('x2500', 2500), P('x2501', 2501), P('y', 10), P('x4000', 4000), P('x4001', 4001), P('z', 10)], C);
  assert.deepEqual(batches.map((b) => b.ids), [['s'], ['x2500'], ['x2501'], ['y'], ['x4000'], ['z']]);
  assert.deepEqual(batches.map((b) => b.chars), [10, 2500, 2501, 10, 4000, 10]);
  assert.deepEqual(skipped, ['x4001'], '超過 4000 略過並回報');
  // 2500 本身不超過上限，可以和後面的小段同批（只要合計不超過）；2501–4000 一律自己一批
  const r = us.planWebBatches([P('x2500', 2500), P('t', 0), P('x2501', 2501), P('u', 0)], C);
  assert.deepEqual(r.batches.map((b) => b.ids), [['x2500', 't'], ['x2501'], ['u']]);
});

test('planWebBatches：urgent 段落另外成批、排在前面；各自保持順序', () => {
  const { batches } = us.planWebBatches([P('n1', 10, false), P('u1', 10, true), P('n2', 10), P('u2', 10, true)]);
  assert.deepEqual(batches, [
    { ids: ['u1', 'u2'], chars: 20, urgent: true },
    { ids: ['n1', 'n2'], chars: 20, urgent: false },
  ]);
});

test('planWebBatches：maxItems／maxChars 可調；不合法用預設；沒給 chars 用 text.length；壞輸入不拋例外', () => {
  const items = Array.from({ length: 5 }, (_, i) => P(`p${i}`, 100));
  assert.deepEqual(us.planWebBatches(items, { maxItems: 2 }).batches.map((b) => b.ids.length), [2, 2, 1]);
  assert.deepEqual(us.planWebBatches(items, { maxChars: 250 }).batches.map((b) => b.ids.length), [2, 2, 1]);
  assert.deepEqual(us.planWebBatches(items, { maxItems: 0, maxChars: 1.5 }).batches.map((b) => b.ids.length), [5]);
  assert.deepEqual(us.planWebBatches(items, { maxItems: 61 }).batches.map((b) => b.ids.length), [5]);
  const t = us.planWebBatches([{ id: 'a', text: 'x'.repeat(2501) }, { id: 'b', text: 'y'.repeat(4001) }, { id: 'c', text: '中文' }], { maxChars: 2500 });
  assert.deepEqual(t.batches.map((b) => [b.ids, b.chars]), [[['a'], 2501], [['c'], 2]]);
  assert.deepEqual(t.skipped, ['b']);
  assert.deepEqual(us.planWebBatches(null), { batches: [], skipped: [] });
  assert.deepEqual(us.planWebBatches([null, 3, 'x']), { batches: [], skipped: [] });
});

// ---------------------------------------------------------------------------
// 連續翻譯清單
// ---------------------------------------------------------------------------

const A = 'https://example.com';

test('activeSites：加入 → until＝now＋2 小時、hardUntil＝now＋12 小時；查詢有效', () => {
  assert.equal(us.WEB_ACTIVE_UNTIL_MS, 2 * HOUR);
  assert.equal(us.WEB_ACTIVE_HARD_MS, 12 * HOUR);
  const s = us.activeSitesAdd(undefined, A, 1000);
  assert.deepEqual(s, { [A]: { until: 1000 + 2 * HOUR, hardUntil: 1000 + 12 * HOUR } });
  assert.equal(us.activeSitesHas(s, A, 1000), true);
  assert.equal(us.activeSitesHas(s, A, 1000 + 2 * HOUR - 1), true);
  assert.equal(us.activeSitesHas(s, A, 1000 + 2 * HOUR), false, '到 until 那一刻就失效');
});

test('activeSites：以完整 origin 精確比對——http／https、不同連接埠、子網域互不相通', () => {
  const s = us.activeSitesAdd({}, A, 0);
  assert.equal(us.activeSitesHas(s, 'https://example.com', 1), true);
  assert.equal(us.activeSitesHas(s, 'http://example.com', 1), false);
  assert.equal(us.activeSitesHas(s, 'https://example.com:8443', 1), false);
  assert.equal(us.activeSitesHas(s, 'https://www.example.com', 1), false);
  assert.equal(us.activeSitesHas(s, 'https://example.com/', 1), false);
  const s2 = us.activeSitesAdd(s, 'http://localhost:3000', 0);
  assert.equal(us.activeSitesHas(s2, 'http://localhost:3000', 1), true);
  assert.equal(us.activeSitesHas(s2, 'http://localhost:3001', 1), false);
  assert.equal(us.activeSitesHas(s2, A, 1), true);
});

test('activeSites：已存在時只延 until、不動 hardUntil；12 小時硬上限到了就失效', () => {
  let s = us.activeSitesAdd({}, A, 0);
  for (let t = HOUR; t < 12 * HOUR; t += HOUR) {
    s = us.activeSitesAdd(s, A, t);
    assert.deepEqual(s[A], { until: t + 2 * HOUR, hardUntil: 12 * HOUR }, `t=${t}`);
    assert.equal(us.activeSitesHas(s, A, t + 1), true);
  }
  assert.equal(us.activeSitesHas(s, A, 12 * HOUR - 1), true);
  assert.equal(us.activeSitesHas(s, A, 12 * HOUR), false, 'until 還沒到但 hardUntil 到了');
  // 過期後再加入：是新的一筆（hardUntil 重新算）
  const again = us.activeSitesAdd(s, A, 12 * HOUR);
  assert.deepEqual(again[A], { until: 14 * HOUR, hardUntil: 24 * HOUR });
});

test('activeSites：移除、清過期；不改傳入的物件', () => {
  const s = us.activeSitesAdd(us.activeSitesAdd({}, A, 0), 'https://b.example', 3 * HOUR);
  const before = JSON.stringify(s);
  const r = us.activeSitesRemove(s, A);
  assert.deepEqual(Object.keys(r), ['https://b.example']);
  assert.equal(JSON.stringify(s), before);
  assert.deepEqual(us.activeSitesRemove(s, 'https://nope.example'), s);
  const p = us.activeSitesPrune(s, 2 * HOUR + 1);
  assert.deepEqual(Object.keys(p), ['https://b.example']);
  assert.equal(JSON.stringify(s), before);
});

test('activeSites：最多 50 筆，超過丟 until 最早的', () => {
  assert.equal(us.WEB_ACTIVE_MAX, 50);
  let s = {};
  for (let i = 0; i < 51; i++) s = us.activeSitesAdd(s, `https://s${i}.example`, i);
  assert.equal(Object.keys(s).length, 50);
  assert.equal(us.activeSitesHas(s, 'https://s0.example', 51), false, '最舊的被丟掉');
  assert.equal(us.activeSitesHas(s, 'https://s1.example', 51), true);
  assert.equal(us.activeSitesHas(s, 'https://s50.example', 51), true);
  // 存的資料本身超過 50 筆：讀的時候也只留 50 筆
  const big = {};
  for (let i = 0; i < 60; i++) big[`https://b${i}.example`] = { until: 1000 + i, hardUntil: 9999 };
  const parsed = us.parseActiveSites(big);
  assert.equal(Object.keys(parsed).length, 50);
  assert.equal(us.activeSitesHas(big, 'https://b9.example', 0), false);
  assert.equal(us.activeSitesHas(big, 'https://b10.example', 0), true);
});

test('activeSites：壞資料當成空的；JSON 字串也能讀；壞的筆略過', () => {
  for (const bad of [null, undefined, 42, 'not json', '', '[]', [], true, '{"a":1}']) {
    assert.deepEqual(us.parseActiveSites(bad), {}, JSON.stringify(bad));
    assert.equal(us.activeSitesHas(bad, A, 0), false);
    assert.deepEqual(us.activeSitesAdd(bad, A, 0), { [A]: { until: 2 * HOUR, hardUntil: 12 * HOUR } });
  }
  const mixed = {
    [A]: { until: 100, hardUntil: 200 },
    'https://str.example': { until: '100', hardUntil: 200 },
    'https://nan.example': { until: NaN, hardUntil: 200 },
    'https://arr.example': [100, 200],
    'not-an-origin': { until: 100, hardUntil: 200 },
    'null': { until: 100, hardUntil: 200 },
    'https://x.example/path': { until: 100, hardUntil: 200 },
  };
  assert.deepEqual(us.parseActiveSites(mixed), { [A]: { until: 100, hardUntil: 200 } });
  assert.deepEqual(us.parseActiveSites(JSON.stringify({ [A]: { until: 5, hardUntil: 6 } })), { [A]: { until: 5, hardUntil: 6 } });
  assert.deepEqual(us.parseActiveSites('{"__proto__":{"until":1,"hardUntil":2}}'), {});
  assert.equal(us.activeSitesHas({ toString: { until: 9, hardUntil: 9 } }, 'toString', 0), false);
  // origin 或時間不合法：不加入、不拋例外
  assert.deepEqual(us.activeSitesAdd({}, 'null', 0), {});
  assert.deepEqual(us.activeSitesAdd({}, 'file:///C:/x', 0), {});
  assert.deepEqual(us.activeSitesAdd({}, A, NaN), {});
  assert.deepEqual(us.activeSitesAdd({}, A, '0'), {});
  assert.equal(us.activeSitesHas({ [A]: { until: 5, hardUntil: 6 } }, A, undefined), false);
  assert.equal(us.isWebOrigin('https://example.com:8080'), true);
  assert.equal(us.isWebOrigin('ftp://example.com'), false);
  assert.equal(us.isWebOrigin('https://user@example.com'), false);
});

// ---------------------------------------------------------------------------
// 每頁用量上限
// ---------------------------------------------------------------------------

test('createPageBudget：累計剛好 100000 不暫停、超過就暫停；再點（resume）重新計數', () => {
  assert.equal(us.WEB_PAGE_BUDGET_CHARS, 100000);
  const b = us.createPageBudget();
  assert.equal(b.paused(), false);
  assert.equal(b.add(60000), false);
  assert.equal(b.add(40000), false);
  assert.equal(b.used(), 100000);
  assert.equal(b.paused(), false, '剛好等於上限不暫停');
  assert.equal(b.add(1), true);
  assert.equal(b.paused(), true);
  b.resume();
  assert.equal(b.paused(), false);
  assert.equal(b.used(), 0);
  assert.equal(b.add(100000), false);
  assert.equal(b.add(1), true);
});

test('createPageBudget：自訂上限；不合法的字元數不計', () => {
  const b = us.createPageBudget({ limit: 10 });
  for (const bad of [-5, NaN, 'x', null, undefined, Infinity]) b.add(bad);
  assert.equal(b.used(), 0);
  assert.equal(b.add(10), false);
  assert.equal(b.add(1), true);
  assert.equal(us.createPageBudget({ limit: 0 }).add(100000), false, '不合法的上限用預設 100000');
});

// ---------------------------------------------------------------------------
// 懸浮球位置
// ---------------------------------------------------------------------------

test('懸浮球：百分比夾在 0–100，不合法用預設 50', () => {
  assert.equal(us.clampBallPercent(30), 30);
  assert.equal(us.clampBallPercent(-5), 0);
  assert.equal(us.clampBallPercent(150), 100);
  for (const bad of [NaN, '30', null, undefined, Infinity]) assert.equal(us.clampBallPercent(bad), us.BALL_DEFAULT_TOP_PERCENT, String(bad));
});

test('懸浮球：ballTopPx 夾在上下各留 8px 的範圍；視窗太矮時貼上緣留邊', () => {
  // 視窗 800、球 40：可放範圍 8–752
  assert.equal(us.ballTopPx(50, 800, 40), 400);
  assert.equal(us.ballTopPx(0, 800, 40), 8);
  assert.equal(us.ballTopPx(100, 800, 40), 752);
  assert.equal(us.ballTopPx(99, 800, 40), 752);
  assert.equal(us.ballTopPx(undefined, 800, 40), 400, '沒存過用 50%');
  assert.equal(us.ballTopPx(50, 800, 40, 0), 400);
  assert.equal(us.ballTopPx(100, 800, 40, 0), 760);
  assert.equal(us.ballTopPx(50, 30, 40), 8, '視窗比球還矮');
  assert.equal(us.ballTopPx(50, 0, 40), 8);
});

test('懸浮球：ballPercentOf 把放開時的位置換成百分比（先夾限）；與 ballTopPx 來回一致', () => {
  assert.equal(us.ballPercentOf(400, 800, 40), 50);
  assert.equal(us.ballPercentOf(-100, 800, 40), 1, '拖出上緣 → 夾在 8px＝1%');
  assert.equal(us.ballPercentOf(5000, 800, 40), 94, '拖出下緣 → 752px＝94%');
  assert.equal(us.ballPercentOf(123, 800, 40), 15.38);
  assert.equal(us.ballPercentOf(400, 0, 40), 50, '視窗高度不明 → 預設');
  for (const px of [8, 100, 333, 752]) assert.equal(us.ballTopPx(us.ballPercentOf(px, 800, 40), 800, 40), px, String(px));
});

test('懸浮球：位移超過 5px 才算拖曳，剛好 5px 是點擊', () => {
  assert.equal(us.BALL_DRAG_THRESHOLD_PX, 5);
  assert.equal(us.isBallDrag(0, 5), false);
  assert.equal(us.isBallDrag(0, -5), false);
  assert.equal(us.isBallDrag(3, 4), false, '斜向剛好 5');
  assert.equal(us.isBallDrag(0, 5.01), true);
  assert.equal(us.isBallDrag(4, 4), true);
  assert.equal(us.isBallDrag(0, -6), true);
  assert.equal(us.isBallDrag(NaN, undefined), false);
});

// ---------------------------------------------------------------------------
// 設定檢視、設定快照、網站規則
// ---------------------------------------------------------------------------

const DEFAULT_WEB_VIEW = {
  targetLang: 'zh-TW', uiLang: '', displayMode: 'dual', disabledSites: [], concurrency: 2, webpageModel: null,
  webpage: { scope: 'main', continuous: true, autoTranslate: false, autoTranslateSites: [], minChars: 2, immediateChars: 4999, translateToBottom: false, inlineReorder: true },
  floatingBall: { enabled: true, side: 'right', opacity: 85, hiddenSites: [] },
};

test('webSettingsView：預設值（計畫設計第 9 節）', () => {
  assert.deepEqual(us.webSettingsView(null), DEFAULT_WEB_VIEW);
  assert.deepEqual(us.webSettingsView({}), DEFAULT_WEB_VIEW);
  assert.deepEqual(us.webSettingsView('x'), DEFAULT_WEB_VIEW);
});

test('webSettingsView：合法值照用；不合法逐欄退回預設；共用欄位與 settingsView 一致', () => {
  const s = {
    token: 'a'.repeat(64),
    concurrency: 3,
    general: { targetLang: 'ja', uiLang: 'en', displayMode: 'translation', disabledSites: ['x.com', 5] },
    webpage: { scope: 'all', continuous: false, autoTranslate: true, minChars: 200, immediateChars: 0, translateToBottom: true },
    floatingBall: { enabled: false, side: 'left', opacity: 10, hiddenSites: ['github.com', null] },
  };
  const v = us.webSettingsView(s);
  assert.deepEqual(v, {
    targetLang: 'ja', uiLang: 'en', displayMode: 'translation', disabledSites: ['x.com'], concurrency: 3, webpageModel: null,
    webpage: { scope: 'all', continuous: false, autoTranslate: true, autoTranslateSites: [], minChars: 200, immediateChars: 0, translateToBottom: true, inlineReorder: true },
    floatingBall: { enabled: false, side: 'left', opacity: 10, hiddenSites: ['github.com'] },
  });
  const base = us.settingsView(s);
  for (const k of ['targetLang', 'uiLang', 'displayMode', 'disabledSites', 'concurrency']) assert.deepEqual(v[k], base[k], k);

  const bad = us.webSettingsView({
    webpage: { scope: 'sidebar', continuous: 'yes', autoTranslate: 1, minChars: 0, immediateChars: 50001, translateToBottom: null },
    floatingBall: { enabled: 'false', side: 'top', opacity: 9, hiddenSites: 'github.com' },
  });
  assert.deepEqual(bad.webpage, DEFAULT_WEB_VIEW.webpage);
  assert.deepEqual(bad.floatingBall, DEFAULT_WEB_VIEW.floatingBall);
  const edge = us.webSettingsView({ webpage: { minChars: 1, immediateChars: 50000, scope: 'main-and-sidebar' }, floatingBall: { opacity: 100 } });
  assert.equal(edge.webpage.minChars, 1);
  assert.equal(edge.webpage.immediateChars, 50000);
  assert.equal(edge.webpage.scope, 'main-and-sidebar');
  assert.equal(edge.floatingBall.opacity, 100);
  assert.equal(us.webSettingsView({ webpage: { minChars: 201 }, floatingBall: { opacity: 101 } }).webpage.minChars, 2);
  assert.equal(us.webSettingsView({ floatingBall: { opacity: 2.5 } }).floatingBall.opacity, 85);
  assert.equal(us.webSettingsView({ floatingBall: { hiddenSites: Array(600).fill('a.com') } }).floatingBall.hiddenSites.length, 500);
});

test('settingsView：字幕在用的形狀不變（沒有加網頁欄位）', () => {
  assert.deepEqual(Object.keys(us.settingsView({ webpage: { scope: 'all' }, floatingBall: { enabled: false } })).sort(), [
    'bottomPercent', 'concurrency', 'disabledSites', 'displayMode', 'offsetMs', 'primeVideo', 'skipIfTargetLang', 'source',
    'targetLang', 'translation', 'translationOrder', 'uiLang',
  ]);
});

test('settingsCacheFrom：結果絕對沒有通行碼或像通行碼的欄位（上層與巢狀都試）', () => {
  const secret = 'f'.repeat(64);
  const s = {
    token: secret,
    passcode: secret,
    port: 8787,
    models: { webpage: 'haiku' },
    general: { targetLang: 'en', uiLang: 'ja', displayMode: 'translation', disabledSites: ['a.com'], token: secret, translationOrder: 'source-first' },
    webpage: { scope: 'all', token: secret, secret },
    floatingBall: { side: 'left', passcode: secret, apiKey: secret, hiddenSites: ['b.com'] },
    subtitles: { primeVideo: false },
    selection: { enabled: false, trigger: 'hover', blockedSites: ['c.com'], translateSameLang: true, token: secret, apiKey: secret },
    timeouts: { selection: 45, input: 20 },
    input: { enabled: false, targetLang: 'ja', triggerSpaces: false, shortcut: 'Alt+K', blockedSites: ['d.com'], token: secret, passcode: secret },
  };
  const c = us.settingsCacheFrom(s);
  const json = JSON.stringify(c);
  assert.ok(!json.includes(secret), '值不在裡面');
  const keys = [];
  (function walk(o) {
    if (o && typeof o === 'object') for (const k of Object.keys(o)) { keys.push(k); walk(o[k]); }
  })(c);
  for (const k of keys) assert.ok(!/token|pass|secret|credential|key|auth/i.test(k), `欄位 ${k}`);
  assert.deepEqual(c, {
    schema: 1,
    general: { targetLang: 'en', uiLang: 'ja', displayMode: 'translation', disabledSites: ['a.com'] },
    concurrency: 2,
    models: { webpage: 'haiku', write: '' },   // 只留網頁模型（懸浮球面板的下拉要顯示目前的值）與寫作模型（寫作面板選 Google 時停用潤飾）；沒設定寫作模型是空字串
    webpage: { ...DEFAULT_WEB_VIEW.webpage, scope: 'all' },
    floatingBall: { ...DEFAULT_WEB_VIEW.floatingBall, side: 'left', hiddenSites: ['b.com'] },
    selection: { enabled: false, trigger: 'hover', blockedSites: ['c.com'], translateSameLang: true },
    input: { enabled: false, targetLang: 'ja', shortcut: 'Alt+K', blockedSites: ['d.com'], triggerSpaces: false },   // 已退役的鍵固定補 false（給還開著的 0.9.5 分頁）
    write: null,   // 這份設定沒有 write 區塊（寫作輔助的快照另有測試：userscript-write-pure.test.js）
    image: null,   // 這份設定沒有 image 區塊（圖片翻譯）
    live: null,    // 這份設定沒有 live 區塊（直播字幕的快照另有測試：userscript-live.test.js）
  });
  // 伺服器沒有 input 區塊（舊伺服器）→ 快照記 null（讀回時當成「不知道」，不補預設）
  const { input: _drop, ...noInput } = s; // eslint-disable-line no-unused-vars
  assert.equal(us.settingsCacheFrom(noInput).input, null);
  // 結果是可存的純資料（JSON 來回不變），且不和輸入共用陣列
  assert.deepEqual(JSON.parse(json), c);
  c.general.disabledSites.push('z.com');
  assert.deepEqual(s.general.disabledSites, ['a.com']);
});

test('settingsCacheView：讀回快照（物件或 JSON 字串）＝ webSettingsView(原設定)；沒有或壞資料 → 內建預設值', () => {
  const s = {
    token: 'x'.repeat(64),
    concurrency: 4,
    general: { targetLang: 'ko', uiLang: 'en', displayMode: 'dual', disabledSites: ['a.com'] },
    webpage: { scope: 'main-and-sidebar', continuous: false, autoTranslate: true, minChars: 5, immediateChars: 100, translateToBottom: true },
    floatingBall: { enabled: true, side: 'left', opacity: 50, hiddenSites: ['b.com'] },
  };
  const cache = us.settingsCacheFrom(s);
  assert.deepEqual(us.settingsCacheView(cache), us.webSettingsView(s));
  assert.deepEqual(us.settingsCacheView(JSON.stringify(cache)), us.webSettingsView(s));
  for (const bad of [undefined, null, '', 'not json', 42, [], '[]', { schema: 2, floatingBall: { side: 'left' } }, { floatingBall: { side: 'left' } }]) {
    assert.deepEqual(us.settingsCacheView(bad), DEFAULT_WEB_VIEW, JSON.stringify(bad));
  }
  // 快照裡個別欄位壞掉：那一欄用預設，其他照用
  const broken = { ...cache, floatingBall: { ...cache.floatingBall, opacity: 'x' } };
  const v = us.settingsCacheView(broken);
  assert.equal(v.floatingBall.opacity, 85);
  assert.equal(v.floatingBall.side, 'left');
});

test('webSiteDecision：停用網站不掛球也不聽快捷鍵；不顯示懸浮球的網站／球關閉只是不掛球；比對同字幕（主機名或子網域）', () => {
  const view = us.webSettingsView({ general: { disabledSites: ['bank.example'] }, floatingBall: { hiddenSites: ['https://x.com/home'] } });
  assert.deepEqual(us.webSiteDecision('bank.example', view), { active: false, showBall: false, reason: 'site-disabled' });
  assert.deepEqual(us.webSiteDecision('www.bank.example', view), { active: false, showBall: false, reason: 'site-disabled' });
  assert.deepEqual(us.webSiteDecision('x.com', view), { active: true, showBall: false, reason: 'ball-hidden' });
  assert.deepEqual(us.webSiteDecision('mobile.x.com', view), { active: true, showBall: false, reason: 'ball-hidden' });
  assert.deepEqual(us.webSiteDecision('notx.com', view), { active: true, showBall: true, reason: 'enabled' });
  assert.deepEqual(us.webSiteDecision('en.wikipedia.org', view), { active: true, showBall: true, reason: 'enabled' });
  const off = us.webSettingsView({ floatingBall: { enabled: false } });
  assert.deepEqual(us.webSiteDecision('en.wikipedia.org', off), { active: true, showBall: false, reason: 'ball-off' });
  assert.deepEqual(us.webSiteDecision('en.wikipedia.org', null), { active: true, showBall: true, reason: 'enabled' }, '沒有設定用預設');
  // 停用優先於不顯示懸浮球
  const both = us.webSettingsView({ general: { disabledSites: ['x.com'] }, floatingBall: { hiddenSites: ['x.com'] } });
  assert.equal(us.webSiteDecision('x.com', both).reason, 'site-disabled');
});

// ---------------------------------------------------------------------------
// 提示文字
// ---------------------------------------------------------------------------

test('MESSAGES：網頁翻譯的新鍵三語都有', () => {
  const keys = ['webTranslating', 'webTranslated', 'webShowOriginal', 'serverOutdated', 'webBudgetPaused', 'menuTranslatePage', 'menuShowOriginal'];
  for (const lang of ['zh-TW', 'en', 'ja']) {
    for (const k of keys) {
      assert.equal(typeof us.MESSAGES[lang][k], 'string', `${lang}.${k}`);
      assert.ok(us.MESSAGES[lang][k].trim().length > 0, `${lang}.${k}`);
    }
  }
  assert.match(us.t('serverOutdated', 'zh-TW'), /需要更新/);
  assert.match(us.t('serverOutdated', 'en'), /update/i);
  assert.match(us.t('webBudgetPaused', 'zh-TW'), /再點一下繼續/);
  assert.equal(us.t('menuTranslatePage', 'ja'), us.MESSAGES.ja.menuTranslatePage);
});

// ---------------------------------------------------------------------------
// 其他網站實測的修正（F1、F3、F4(b)）
// ---------------------------------------------------------------------------

test('isTransparentColor：transparent、第四個值是 0 的 rgba／rgb(… / 0)／hsla 算透明；三個值結尾是 0、半透明、壞輸入不算', () => {
  for (const c of ['transparent', 'TRANSPARENT', 'rgba(0, 0, 0, 0)', 'rgba(255,255,255,0)', 'rgba(1, 2, 3, 0.0)', 'rgb(0 0 0 / 0)', 'rgb(0 0 0 / 0%)', 'hsla(0, 0%, 0%, 0)']) {
    assert.equal(us.isTransparentColor(c), true, c);
  }
  for (const c of ['rgb(240, 240, 0)', 'rgb(0, 0, 0)', 'rgba(0, 0, 0, 0.5)', 'rgba(0, 0, 0, 1)', 'rgb(0 0 0 / 0.01)', '#000', 'black', '', null, undefined, 0]) {
    assert.equal(us.isTransparentColor(c), false, String(c));
  }
});

test('isSameWebTranslation：去頭尾空白後完全相同才算；大小寫不同、內部空白不同、非字串都不算', () => {
  assert.equal(us.isSameWebTranslation('NASA', 'NASA'), true);
  assert.equal(us.isSameWebTranslation('RPG', '  RPG  '), true);
  assert.equal(us.isSameWebTranslation(' Steam\n', '\tSteam '), true);
  assert.equal(us.isSameWebTranslation('Steam', 'steam'), false, '大小寫不同');
  assert.equal(us.isSameWebTranslation('Steam Deck', 'Steam  Deck'), false, '內部空白不同');
  assert.equal(us.isSameWebTranslation('NASA', 'NASA 太空總署'), false);
  assert.equal(us.isSameWebTranslation('', ''), true);
  for (const [a, b] of [[null, null], [undefined, 'x'], ['x', undefined], [1, 1], [{}, {}]]) {
    assert.equal(us.isSameWebTranslation(a, b), false, JSON.stringify([a, b]));
  }
});

test('shouldSplitWebBatch：只有 INVALID_MODEL_JSON 且這批多於 1 段才拆；其他錯誤、單段、壞輸入都不拆', () => {
  const bad = { kind: 'http', status: 502, code: 'INVALID_MODEL_JSON' };
  assert.equal(us.shouldSplitWebBatch(bad, 3), true);
  assert.equal(us.shouldSplitWebBatch(bad, 2), true);
  assert.equal(us.shouldSplitWebBatch(bad, 1), false, '單段（含拆出來的）不再拆');
  assert.equal(us.shouldSplitWebBatch(bad, 0), false);
  for (const n of [undefined, null, NaN, '3', Infinity * 0]) assert.equal(us.shouldSplitWebBatch(bad, n), false, String(n));
  for (const e of [{ kind: 'http', status: 502, code: 'SCHEMA_MISMATCH' }, { kind: 'http', status: 502, code: '' }, { kind: 'http', status: 504, code: 'TIMEOUT' },
    { kind: 'http', status: 503, code: 'QUEUE_FULL' }, { kind: 'timeout' }, { kind: 'network' }, null, undefined, 'INVALID_MODEL_JSON']) {
    assert.equal(us.shouldSplitWebBatch(e, 3), false, JSON.stringify(e));
  }
  assert.equal(us.classifyWebError(bad), 'fail', '既有分類不變');
});

test('審查 #4 isTransparentColor：任何函式寫法、斜線後的 alpha 是 0 或 0% 都算透明；沒有 alpha 或 alpha 不是 0 的不算', () => {
  for (const c of ['color(display-p3 1 0 0 / 0)', 'color(srgb 0 0 0 / 0%)', 'oklch(0.5 0.1 30 / 0)', 'oklab(0.5 0 0 / 0.0)', 'lab(50 0 0 / 0)', 'lch(50 0 0 / 0%)', 'hwb(0 0% 0% / 0)']) {
    assert.equal(us.isTransparentColor(c), true, c);
  }
  for (const c of ['color(display-p3 1 0 0)', 'color(srgb 0 0 0 / 1)', 'oklch(0 0 0)', 'oklch(0.5 0.1 30 / 0.5)', 'lab(0 0 0)', 'color(display-p3 0 0 0 / 0.001)', 'hwb(0 0% 0%)']) {
    assert.equal(us.isTransparentColor(c), false, c);
  }
});

test('0.9.2 webContrastRatio：相對亮度的對比比值（黑白 21、同色 1、順序無關）；讀不懂的顏色回 null', () => {
  assert.equal(us.WEB_TR_MIN_CONTRAST, 3);
  assert.equal(Math.round(us.webContrastRatio('rgb(0, 0, 0)', 'rgb(255, 255, 255)') * 100) / 100, 21);
  assert.equal(us.webContrastRatio('rgb(10, 20, 30)', 'rgb(10, 20, 30)'), 1);
  assert.equal(us.webContrastRatio('rgb(255, 255, 255)', 'rgb(0, 0, 0)'), us.webContrastRatio('rgb(0, 0, 0)', 'rgb(255, 255, 255)'));
  assert.equal(Math.round(us.webContrastRatio('rgb(119, 119, 119)', 'rgb(255, 255, 255)') * 10) / 10, 4.5);
  assert.equal(us.webContrastRatio('rgba(0, 0, 0, 0.5)', 'rgb(255 255 255)') > 20, true, '空白寫法也讀得懂');
  assert.equal(Math.round(us.webContrastRatio('color(srgb 1 1 1)', 'rgb(0, 0, 0)')), 21);
  for (const bad of ['oklch(0.5 0.1 30)', 'red', '', null, undefined]) assert.equal(us.webContrastRatio(bad, 'rgb(0, 0, 0)'), null, String(bad));
});

test('0.9.2 shouldCopyTrColor：透明不帶；底色不知道 → 帶；對比夠 → 帶；不夠 → 沿用的字色夠就不帶、不夠還是帶', () => {
  const W = 'rgb(255, 255, 255)';
  const K = 'rgb(0, 0, 0)';
  assert.equal(us.shouldCopyTrColor('transparent', K, K), false);
  assert.equal(us.shouldCopyTrColor('color(display-p3 1 0 0 / 0)', K, K), false);
  assert.equal(us.shouldCopyTrColor(W, null, K), true, '底色不知道');
  assert.equal(us.shouldCopyTrColor(W, K, K), true, 'NHK：白字、黑底、沿用黑字');
  assert.equal(us.shouldCopyTrColor(W, W, K), false, '審查 #2：白字、白底、沿用黑字夠 → 不帶');
  assert.equal(us.shouldCopyTrColor(K, W, 'transparent'), true, '驗收 #2：黑字白底 → 帶');
  assert.equal(us.shouldCopyTrColor('rgb(240, 240, 240)', W, 'rgb(250, 250, 250)'), true, '兩個都不夠：還是帶原文的');
  assert.equal(us.shouldCopyTrColor('oklch(0.9 0 0)', K, K), true, '讀不懂的原文字色：照帶');
  assert.equal(us.shouldCopyTrColor('', K, K), false);
});

test('0.9.2 審查 #2 shouldCopyTrColor：底色不知道或顏色讀不懂時，自己有背景就不帶（沿用的是透明時照帶）；沒有自己的背景照帶', () => {
  const W = 'rgb(255, 255, 255)';
  const K = 'rgb(0, 0, 0)';
  assert.equal(us.shouldCopyTrColor(W, null, K, true), false);
  assert.equal(us.shouldCopyTrColor(W, null, K, false), true);
  assert.equal(us.shouldCopyTrColor(K, null, 'transparent', true), true, '沿用的是透明');
  assert.equal(us.shouldCopyTrColor('oklch(0.98 0 0)', K, K, true), false, '讀不懂的字色＋自己有背景');
  assert.equal(us.shouldCopyTrColor('oklch(0.98 0 0)', K, K, false), true);
  assert.equal(us.shouldCopyTrColor(W, K, K, true), true, '底色知道、對比夠：自己有背景也照帶（NHK E）');
});

// ---------------------------------------------------------------------------
// 0.9.4 懸浮球小面板（plans/imt-lite-ball-panel.md「審查後修訂」C：純函式）
// ---------------------------------------------------------------------------

test('0.9.4 設定檢視與快照帶 webpage.autoTranslateSites（只留字串、最多 500 筆、不和輸入共用陣列；快照讀回一致）', () => {
  assert.deepEqual(us.webSettingsView(null).webpage.autoTranslateSites, []);
  const s = { token: 'x'.repeat(64), webpage: { autoTranslate: false, autoTranslateSites: ['news.example', 5, null, 'https://Shop.Example/a'] } };
  const v = us.webSettingsView(s);
  assert.deepEqual(v.webpage.autoTranslateSites, ['news.example', 'https://Shop.Example/a'], '只留字串（原樣，比對時才正規化）');
  assert.equal(us.webSettingsView({ webpage: { autoTranslateSites: Array(600).fill('a.com') } }).webpage.autoTranslateSites.length, 500);
  assert.deepEqual(us.webSettingsView({ webpage: { autoTranslateSites: 'a.com' } }).webpage.autoTranslateSites, []);
  const c = us.settingsCacheFrom(s);
  assert.deepEqual(c.webpage.autoTranslateSites, ['news.example', 'https://Shop.Example/a']);
  c.webpage.autoTranslateSites.push('z.com');
  assert.equal(s.webpage.autoTranslateSites.length, 4, '不共用陣列');
  assert.deepEqual(us.settingsCacheView(JSON.stringify(us.settingsCacheFrom(s))), us.webSettingsView(s));
});

test('0.9.4 ballPanelPos：球在右 → 面板在球左邊、球在左 → 在右邊；以球的中線對齊；貼頂／貼底夾回畫面內；可視區比面板小時尺寸被限制且仍在畫面內', () => {
  const ball = (top, side = 'right', vw = 1200) => (side === 'right'
    ? { left: vw - 44, right: vw - 4, top, bottom: top + 40 } : { left: 4, right: 44, top, bottom: top + 40 });
  const m = us.BALL_EDGE_MARGIN_PX;
  const inside = (p, vw, vh) => p.left >= m && p.top >= m && p.left + p.width <= vw - m && p.top + p.height <= vh - m;
  const r = us.ballPanelPos(ball(380), 'right', 1200, 800, 264, 300);
  assert.deepEqual(r, { left: 1200 - 44 - 8 - 264, top: 400 - 150, width: 264, height: 300 });
  const l = us.ballPanelPos(ball(380, 'left'), 'left', 1200, 800, 264, 300);
  assert.deepEqual(l, { left: 44 + 8, top: 250, width: 264, height: 300 });
  const top = us.ballPanelPos(ball(8), 'right', 1200, 800, 264, 300);
  assert.equal(top.top, m, '貼頂');
  const bottom = us.ballPanelPos(ball(752), 'right', 1200, 800, 264, 300);
  assert.equal(bottom.top, 800 - m - 300, '貼底');
  for (const p of [r, l, top, bottom]) assert.ok(inside(p, 1200, 800), JSON.stringify(p));
  // 可視區太小：寬高被限制（面板內部捲動），仍整塊在畫面內
  const tiny = us.ballPanelPos(ball(100, 'right', 200), 'right', 200, 180, 264, 400);
  assert.deepEqual([tiny.width, tiny.height], [200 - 2 * m, 180 - 2 * m]);
  assert.ok(inside(tiny, 200, 180), JSON.stringify(tiny));
  const tinyL = us.ballPanelPos(ball(100, 'left'), 'left', 200, 180, 264, 400);
  assert.ok(inside(tinyL, 200, 180), JSON.stringify(tinyL));
  // 怪值不丟例外
  const odd = us.ballPanelPos(null, 'x', NaN, undefined, 264, 300);
  assert.deepEqual(odd, { left: m, top: m, width: 0, height: 0 });
});

test('0.9.4 webAutoSiteState：「這個網站總是翻譯」開關的五種狀態（全域開著、上層網域涵蓋、在停用網站裡、清單有、清單沒有）＋主機名稱不能用', () => {
  const v = (webpage = {}, general = {}) => us.webSettingsView({ general, webpage });
  // 全域開著：顯示開、不能按、說明
  assert.deepEqual(us.webAutoSiteState('news.example', v({ autoTranslate: true })), { kind: 'all', on: true, locked: true, note: 'webAutoAll' });
  // 只被上層網域涵蓋：顯示開、說明直接顯示、可以按（按了不送）
  assert.deepEqual(us.webAutoSiteState('en.wikipedia.org', v({ autoTranslateSites: ['wikipedia.org'] })), { kind: 'parent', on: true, locked: false, note: 'webAutoParent' });
  // 清單裡有（網址形式、大小寫照正規化比對）
  assert.deepEqual(us.webAutoSiteState('www.example.com', v({ autoTranslateSites: ['https://WWW.example.com/path'] })), { kind: 'on', on: true, locked: false, note: '' });
  assert.deepEqual(us.webAutoSiteState('WWW.Example.com', v({ autoTranslateSites: ['www.example.com'] })).kind, 'on');
  // 清單裡沒有
  assert.deepEqual(us.webAutoSiteState('www.example.com', v({ autoTranslateSites: ['example.org', 'shop.www.example.com'] })), { kind: 'off', on: false, locked: false, note: '' });
  // 在停用的網站清單裡：多一行說明（開關照清單）
  assert.deepEqual(us.webAutoSiteState('bank.example', v({ autoTranslateSites: ['bank.example'] }, { disabledSites: ['bank.example'] })),
    { kind: 'on', on: true, locked: false, note: 'webAutoBlocked' });
  assert.deepEqual(us.webAutoSiteState('www.bank.example', v({}, { disabledSites: ['bank.example'] })), { kind: 'off', on: false, locked: false, note: 'webAutoBlocked' });
  // 全域開著時主機名稱算不出來也照「全域開著」（那一頁照樣會自動翻）
  assert.equal(us.webAutoSiteState('[::1]', v({ autoTranslate: true })).kind, 'all');
  // 主機名稱算不出來（IPv6、非英文網域）：不能按
  for (const h of ['[::1]', 'bücher.example', '']) {
    assert.deepEqual(us.webAutoSiteState(h, v({ autoTranslateSites: ['x.com'] })), { kind: 'nohost', on: false, locked: true, note: 'webAutoNoHost' }, h);
  }
  // 自動翻譯的判斷：全域開著，或這個網站在清單裡（上層網域涵蓋子網域，比對同其他網站清單）
  assert.equal(us.webAutoWanted('a.example', { autoTranslate: true, autoTranslateSites: [] }), true);
  assert.equal(us.webAutoWanted('shop.example.com', { autoTranslate: false, autoTranslateSites: ['example.com'] }), true);
  assert.equal(us.webAutoWanted('example.com', { autoTranslate: false, autoTranslateSites: ['shop.example.com'] }), false);
  assert.equal(us.webAutoWanted('a.example', { autoTranslate: false }), false);
  assert.equal(us.webAutoWanted('a.example', null), false);
});

test('0.9.4 MESSAGES：面板的新鍵三語都有；快速設定的路徑常數', () => {
  const keys = ['webPanelLang', 'webPanelMode', 'webPanelDual', 'webPanelTrOnly', 'webPanelScope', 'webPanelMain', 'webPanelAll', 'webPanelResume',
    'webAutoSite', 'webAutoAll', 'webAutoParent', 'webAutoBlocked', 'webAutoNoHost', 'webSaveFailed', 'webBallTitle'];
  for (const lang of ['zh-TW', 'en', 'ja']) {
    for (const k of keys) assert.ok(typeof us.MESSAGES[lang][k] === 'string' && us.MESSAGES[lang][k].trim(), `${lang}.${k}`);
  }
  assert.equal(us.QUICK_SETTINGS_PATH, '/api/settings/quick');
});

// ---- 僅譯文模式原地換字的行內標記（plans/imt-lite-web-redesign.md 修訂 2、3）----
const MKP = (n, s) => `⟦${n}⟧${s}⟦/${n}⟧`;

test('webMarkEncode：每個文字節點一對標記（依 tmpl 的空白接）、只有一個節點送純文字；原文的 ⟦⟧ 跳脫成 〚〛，同段也有 〚〛 → null', () => {
  assert.equal(typeof us.webMarkEncode, 'function');
  assert.deepEqual(us.webMarkEncode([0, ' ', 1, 2, ' ', ' '], ['Click', 'here', 'now']), { text: `${MKP(1, 'Click')} ${MKP(2, 'here')}${MKP(3, 'now')}`, marks: 3, esc: false });
  assert.deepEqual(us.webMarkEncode([' ', 0, ' '], ['Only']), { text: 'Only', marks: 0, esc: false });
  assert.deepEqual(us.webMarkEncode([0, ' ', 1], ['a ⟦b⟧', 'c']), { text: `${MKP(1, 'a 〚b〛')} ${MKP(2, 'c')}`, marks: 2, esc: true });
  assert.equal(us.webMarkEncode([0, 1], ['⟦x', '〚y']), null);
});

test('webMarkDecode：依 1..n 成對、依序才合格；標記外的字併進前一段；原本有字母的段變空、殘留符號、巢狀、重排 → null；esc 時換回 ⟦⟧', () => {
  const src = ['Click', 'here', '→'];
  assert.deepEqual(us.webMarkDecode(`${MKP(1, '點擊')}${MKP(2, '這裡')}${MKP(3, '→')}`, src, false), ['點擊', '這裡', '→']);
  assert.deepEqual(us.webMarkDecode(`「${MKP(1, '點擊')}」${MKP(2, '這裡')}${MKP(3, '')}。`, src, false), ['「點擊」', '這裡', '。'], '標點併進前一段；只有符號的段可以變空');
  assert.equal(us.webMarkDecode(`${MKP(1, '點擊這裡')}${MKP(2, '')}${MKP(3, '→')}`, src, false), null, '有字的段變空');
  assert.equal(us.webMarkDecode(`${MKP(2, '這裡')}${MKP(1, '點擊')}${MKP(3, '→')}`, src, false), null, '重排');
  assert.equal(us.webMarkDecode('點擊這裡→', src, false), null, '標記全丟');
  assert.equal(us.webMarkDecode(`${MKP(1, '點⟦擊')}${MKP(2, '這裡')}${MKP(3, '→')}`, src, false), null);
  assert.equal(us.webMarkDecode(`⟦1⟧a⟦2⟧b⟦/2⟧⟦/1⟧${MKP(3, 'c')}`, src, false), null, '巢狀');
  assert.deepEqual(us.webMarkDecode(`${MKP(1, '用 〚x〛')}${MKP(2, '語法')}`, ['Use ⟦x⟧', 'syntax'], true), ['用 ⟦x⟧', '語法']);
  assert.deepEqual(us.webMarkDecode('  純文字  ', ['Plain'], false), ['純文字'], '一個節點：整段就是那一段');
  assert.equal(us.webMarkDecode('   ', ['Plain'], false), null);
});

test('webMarkDecode 的 must（真機維基百科「電 動汽車」）：給了 must，只有 must 為真的段不可空；其餘有字母的段可以空，但不能全空；沒給照舊', () => {
  const src = ['An', 'electric car', 'is an', 'automobile'];
  const out = '⟦1⟧⟦/1⟧⟦2⟧電動汽車⟦/2⟧⟦3⟧是一種⟦/3⟧⟦4⟧汽車⟦/4⟧';
  assert.equal(us.webMarkDecode(out, src, false), null, '沒給 must：有字母的段不可空');
  assert.deepEqual(us.webMarkDecode(out, src, false, [false, true, false, true]), ['', '電動汽車', '是一種', '汽車']);
  assert.equal(us.webMarkDecode('⟦1⟧電動汽車⟦/1⟧⟦2⟧⟦/2⟧⟦3⟧是一種⟦/3⟧⟦4⟧汽車⟦/4⟧', src, false, [false, true, false, true]), null, 'must 的段（連結、粗體裡的字）變空');
  assert.equal(us.webMarkDecode('⟦1⟧⟦/1⟧⟦2⟧⟦/2⟧', ['An', 'of'], false, [false, false]), null, '有字母的段全空');
  assert.deepEqual(us.webMarkDecode('⟦1⟧下一頁⟦/1⟧⟦2⟧⟦/2⟧', ['Next', '→'], false, [true, true]), ['下一頁', ''], '只有符號的段照舊可以空');
});

test('webMayDrop（Codex：整句被清空）：只有短的虛詞片段可以留空；有句尾標點、太長、中日文超過 6 個字都不行', () => {
  for (const ok of ['An', ' of the ', 'is an', 'released after the review', 'の', 'について']) assert.equal(us.webMayDrop(ok), true, ok);
  for (const no of ['Do not take this medicine with alcohol.', 'Read more.', 'which was first released in the early nineties', 'この商品は期間限定です', '', '   ']) assert.equal(us.webMayDrop(no), false, no);
});

test('webTightEdge：節點交界要不要去掉空白——任一側全形標點、或兩側都是中日文字才去；有英數字、空字串都不去', () => {
  assert.equal(us.webTightEdge('我是', '電動車'), true);
  assert.equal(us.webTightEdge('全電動汽車', '，針對'), true);
  assert.equal(us.webTightEdge('投資。', 'EV1'), true);
  assert.equal(us.webTightEdge('ひらがな', 'カタカナ'), true);
  assert.equal(us.webTightEdge('推出的', 'EV1'), false);
  assert.equal(us.webTightEdge('EV1', '是第一台'), false);
  assert.equal(us.webTightEdge('Click', 'here'), false);
  assert.equal(us.webTightEdge('', '中文'), false);
  assert.equal(us.webTightEdge('中文', undefined), false);
});

test('webMarkJoin：各段譯文依 tmpl 的空白接回一整段（雙語、切換顯示方式用）', () => {
  assert.equal(us.webMarkJoin([0, ' ', 1, 2, ' '], ['點擊', '這裡', '繼續']), '點擊這裡繼續', '兩側都是中日文：原文的空白不留（0.15.23；雙語模式的整段譯文才不會字字隔開）');
  assert.equal(us.webMarkJoin([0, ' ', 1, ' ', 2], ['使用', 'React', '建立']), '使用 React 建立', '中英之間照留');
  assert.equal(us.webMarkJoin([0, ' ', 1, ' ', 2], ['Click', 'here', 'now']), 'Click here now');
  assert.equal(us.webMarkJoin([0, ' ', 1], ['請協助', '，方法是']), '請協助，方法是', '全形標點旁不留');
  assert.equal(us.webMarkJoin([' ', 0, ' '], ['只有一段']), '只有一段');
});

test('planWebBatches：marks（一段的標記數）算進每批標記總數——剛好 24 同一批、多 1 個就換批；單段超過自己一批；可調、不合法用預設', () => {
  const M = (id, marks) => ({ id, chars: 10, marks });
  assert.deepEqual(us.planWebBatches([M('a', 10), M('b', 14), M('c', 1)]).batches.map((b) => b.ids), [['a', 'b'], ['c']]);
  assert.deepEqual(us.planWebBatches([M('a', 10), M('b', 15)]).batches.map((b) => b.ids), [['a'], ['b']]);
  assert.deepEqual(us.planWebBatches([M('s', 0), M('big', 30), M('t', 0)]).batches.map((b) => b.ids), [['s'], ['big'], ['t']]);
  // 不帶標記的段落（marks 0／沒給）不受影響：照段數 8 切
  assert.deepEqual(us.planWebBatches([M('a', 20), ...Array.from({ length: 7 }, (_, i) => M(`p${i}`, 0)), M('z', 0)]).batches.map((b) => b.ids.length), [8, 1]);
  assert.deepEqual(us.planWebBatches([M('a', 3), M('b', 3), M('c', 3)], { maxMarks: 6 }).batches.map((b) => b.ids), [['a', 'b'], ['c']]);
  assert.deepEqual(us.planWebBatches([M('a', 20), M('b', 4)], { maxMarks: 0 }).batches.map((b) => b.ids), [['a', 'b']], 'maxMarks 不合法 → 預設 24');
  assert.deepEqual(us.planWebBatches([M('a', -3), M('b', 2.5), M('c', '9')]).batches.map((b) => b.ids), [['a', 'b', 'c']], '壞值當 0');
});

test('planWebBatches：n（一段實際送幾筆，逐節點退路用）算進每批筆數；單段超過每批筆數上限自成一批', () => {
  const p = us.planWebBatches([
    { id: 'a', chars: 10, n: 8 }, { id: 'b', chars: 10, n: 8 }, { id: 'c', chars: 10, n: 8 }, { id: 'd', chars: 10, n: 30 }, { id: 'e', chars: 10 },
  ], { maxItems: 20 });
  assert.deepEqual(p.batches.map((b) => b.ids), [['a', 'b'], ['c'], ['d'], ['e']]);
  // 預設每批 8 筆：一段 30 筆（逐節點退路）照樣自己一批送出（伺服器上限 60）
  const d = us.planWebBatches([{ id: 'a', chars: 10, n: 3 }, { id: 'b', chars: 10, n: 30 }, { id: 'c', chars: 10, n: 5 }, { id: 'e', chars: 10, n: 4 }]);
  assert.deepEqual(d.batches.map((b) => b.ids), [['a'], ['b'], ['c'], ['e']]);
  const q = us.planWebBatches([{ id: 'x', chars: 5 }, { id: 'y', chars: 5 }], { maxItems: 2 });
  assert.deepEqual(q.batches.map((b) => b.ids), [['x', 'y']], '沒給 n 照舊一段算一筆');
});

// ---------------------------------------------------------------------------
// 短字串的位置類別（webKindOf）：chain[0]＝包住這段字的最內層元素，之後是祖先
// ---------------------------------------------------------------------------

const el = (tag, extra = {}) => ({ tag, role: null, cls: null, label: null, link: false, ...extra });

test('webKindOf：四種類別各自的判斷（標籤、role、麵包屑的 class／aria-label、連結）', () => {
  assert.equal(us.WEB_KIND_MAX_CHARS, 30);
  assert.equal(us.WEB_KIND_LEVELS, 12);
  const kind = (text, ...chain) => us.webKindOf({ text, chain });
  // nav：nav／role=navigation／header／footer 裡、麵包屑容器裡、或整段就是連結
  assert.equal(kind('ホーム', el('LI'), el('UL'), el('NAV')), 'nav');
  assert.equal(kind('ホーム', el('DIV'), el('DIV', { role: 'navigation' })), 'nav');
  assert.equal(kind('会社概要', el('P'), el('FOOTER')), 'nav');
  assert.equal(kind('ログイン', el('SPAN'), el('HEADER')), 'nav');
  assert.equal(kind('ホーム', el('LI'), el('OL', { cls: 'c-Breadcrumbs__list' })), 'nav', 'class 含 breadcrumb（不分大小寫）');
  assert.equal(kind('ホーム', el('LI'), el('DIV', { label: 'Breadcrumb' })), 'nav', 'aria-label 含 breadcrumb（不分大小寫）');
  assert.equal(kind('ホーム', el('A', { link: true }), el('LI'), el('UL'), el('DIV')), 'nav', '整段就是連結');
  assert.equal(kind('ホーム', el('A'), el('LI')), undefined, '沒有 href 的 <a> 不算連結');
  // button：button／role=button／summary
  assert.equal(kind('カートに入れる', el('SPAN'), el('BUTTON'), el('FORM')), 'button');
  assert.equal(kind('追加', el('DIV', { role: 'Button' })), 'button');
  assert.equal(kind('詳細', el('SUMMARY'), el('DETAILS')), 'button');
  // label：label／legend／th／dt／caption／option
  for (const tag of ['LABEL', 'LEGEND', 'TH', 'DT', 'CAPTION', 'OPTION']) assert.equal(kind('数量', el(tag), el('DIV')), 'label', tag);
  // heading：h1–h6／role=heading
  for (const tag of ['H1', 'H2', 'H3', 'H4', 'H5', 'H6']) assert.equal(kind('商品説明', el(tag), el('SECTION')), 'heading', tag);
  assert.equal(kind('商品説明', el('DIV', { role: 'heading' })), 'heading');
  // 標籤大小寫不拘
  assert.equal(kind('数量', el('label')), 'label');
});

test('webKindOf：優先順序 button > label > heading > nav（看整條鏈，不是最近的那一層）', () => {
  const kind = (...chain) => us.webKindOf({ text: 'メニュー', chain });
  assert.equal(kind(el('SPAN'), el('BUTTON'), el('NAV')), 'button', '導覽列裡的按鈕');
  assert.equal(kind(el('BUTTON'), el('LABEL')), 'button');
  assert.equal(kind(el('LABEL'), el('DIV', { role: 'button' })), 'button', '外層才是按鈕也算按鈕');
  assert.equal(kind(el('BUTTON'), el('H2')), 'button');
  assert.equal(kind(el('A', { link: true }), el('TH'), el('TR')), 'label', '表頭裡的連結');
  assert.equal(kind(el('H3'), el('LEGEND')), 'label');
  assert.equal(kind(el('A', { link: true }), el('H2'), el('HEADER')), 'heading', '標題連結');
  assert.equal(kind(el('H2'), el('NAV')), 'heading');
  assert.equal(kind(el('LI'), el('UL', { cls: 'breadcrumb' }), el('NAV')), 'nav');
});

test('webKindOf：一般內文、太長的文字、空白、超過層數上限、輸入不對 → undefined（不帶 kind）', () => {
  assert.equal(us.webKindOf({ text: '本文です', chain: [el('P'), el('ARTICLE'), el('MAIN')] }), undefined, '內文');
  assert.equal(us.webKindOf({ text: '本文です', chain: [] }), undefined);
  // 30 個字以內才帶（壓過空白後、依字元數算）
  const nav = [el('LI'), el('NAV')];
  assert.equal(us.webKindOf({ text: 'あ'.repeat(30), chain: nav }), 'nav');
  assert.equal(us.webKindOf({ text: 'あ'.repeat(31), chain: nav }), undefined, '31 個字');
  assert.equal(us.webKindOf({ text: `  ${'a'.repeat(15)}  \n\t ${'b'.repeat(14)}  `, chain: nav }), 'nav', '連續空白壓成一個再算');
  assert.equal(us.webKindOf({ text: '😀'.repeat(30), chain: nav }), 'nav', '代理對算一個字');
  assert.equal(us.webKindOf({ text: 'This sentence is clearly longer than thirty characters.', chain: [el('BUTTON')] }), undefined, '長文字就算在按鈕裡也不帶');
  assert.equal(us.webKindShort('ホーム'), true);
  assert.equal(us.webKindShort('   '), false);
  assert.equal(us.webKindShort(undefined), false);
  assert.equal(us.webKindOf({ text: '', chain: [el('BUTTON')] }), undefined);
  // 只看前 12 層
  const deep = (n) => [...Array.from({ length: n }, () => el('DIV')), el('NAV')];
  assert.equal(us.webKindOf({ text: 'ホーム', chain: deep(11) }), 'nav', '第 12 層');
  assert.equal(us.webKindOf({ text: 'ホーム', chain: deep(12) }), undefined, '第 13 層不看');
  for (const bad of [undefined, null, 'x', 5, [], {}, { text: 'ホーム' }, { text: 'ホーム', chain: 'NAV' }, { text: 'ホーム', chain: [null, 'NAV', 5] }]) {
    assert.equal(us.webKindOf(bad), undefined, JSON.stringify(bad));
  }
});

// ---------------------------------------------------------------------------
// 0.15.2 輸入框的提示字（webPlaceholderWanted）：哪些欄位的 placeholder 可以送翻
// ---------------------------------------------------------------------------

test('webPlaceholderWanted：只收 <input>／<textarea> 的非空提示字；密碼、隱藏與沒有文字框的類型不收（屬性或 .type 任一個是就不收）', () => {
  const want = (meta) => us.webPlaceholderWanted({ tag: 'INPUT', placeholder: 'メールアドレスを入力してください', ...meta });
  assert.equal(want({}), true, '沒有 type');
  for (const type of ['text', 'email', 'search', 'tel', 'url', 'number', 'TEXT', ' Email ', 'something-new']) assert.equal(want({ type }), true, type);
  for (const type of ['password', 'hidden', 'PASSWORD', ' Hidden ', 'checkbox', 'radio', 'file', 'submit', 'button', 'reset', 'image', 'range', 'color',
    'date', 'datetime-local', 'month', 'week', 'time']) {
    assert.equal(want({ type }), false, `type 屬性：${type}`);
    assert.equal(want({ type: 'text', typeProp: type }), false, `.type：${type}`);
  }
  assert.equal(want({ tag: 'textarea', type: 'password' }), true, '<textarea> 不看 type');
  assert.equal(want({ tag: 'TEXTAREA' }), true);
  for (const tag of ['SELECT', 'DIV', 'BUTTON', '', undefined]) assert.equal(want({ tag }), false, `標籤：${tag}`);
  for (const placeholder of ['', '   ', '\n\t', null, undefined, 5]) assert.equal(want({ placeholder }), false, `提示字：${JSON.stringify(placeholder)}`);
  for (const bad of [undefined, null, 'x', 5, []]) assert.equal(us.webPlaceholderWanted(bad), false);
});

test('webPlaceholderWanted：名稱像敏感欄位（name／id／placeholder／aria-label，沿用 looksSensitiveName）或 autocomplete 是密碼、信用卡、一次性驗證碼的，連提示字都不送', () => {
  const want = (meta) => us.webPlaceholderWanted({ tag: 'INPUT', type: 'text', placeholder: 'Enter your email address', ...meta });
  assert.equal(want({ name: 'contact[email]', id: 'NewsletterForm--footer', ariaLabel: 'Email', autocomplete: 'email' }), true, '一般的訂閱欄位');
  for (const key of ['name', 'id', 'placeholder', 'ariaLabel']) {
    for (const v of ['user_password', 'otp', 'api_key', 'card number', 'PIN', '請輸入驗證碼', 'パスワード']) {
      assert.equal(want({ [key]: v }), false, `${key}＝${v}`);
    }
  }
  assert.equal(want({ name: 'shipping', id: 'pinyin' }), true, 'pin 夾在英文字母中間不算');
  for (const autocomplete of ['current-password', 'new-password', 'cc-number', 'section-x CC-EXP', 'one-time-code']) {
    assert.equal(want({ autocomplete }), false, autocomplete);
  }
  assert.equal(want({ autocomplete: 'shipping street-address' }), true);
});

// ---------------------------------------------------------------------------
// 0.15.6：框架（iframe）工作階段的純邏輯
// ---------------------------------------------------------------------------

test('框架訊息：frameMsg／frameMsgOf 只認四種形狀（A126 多了 frame-toggle）；sid、nonce 是 32 個十六進位字元、序號 1–6', () => {
  const sid = 'ab'.repeat(16);
  // 每則訊息都帶 v: 1（永遠是 1）與這一版的選配能力 caps；解析結果多一欄 caps（對方宣告的）
  const caps = ['caps', 'toggle'];
  assert.deepEqual(us.FRAME_CAPS, caps);
  assert.deepEqual(us.frameMsg('hello'), { imtLite: 'frame-hello', v: 1, caps });
  assert.deepEqual(us.frameMsg('ping'), { imtLite: 'frame-ping', v: 1, caps });
  assert.deepEqual(us.frameMsg('sid', sid, 3), { imtLite: 'frame-sid', v: 1, sid, n: 3, caps });
  assert.deepEqual(us.frameMsgOf(us.frameMsg('hello')), { type: 'hello', caps });
  assert.deepEqual(us.frameMsgOf(us.frameMsg('ping')), { type: 'ping', caps });
  assert.deepEqual(us.frameMsgOf(us.frameMsg('sid', sid, 6)), { type: 'sid', sid, n: 6, caps });
  // A126：同源大框架裡按 Alt+A → frame-toggle 只帶一次性號碼（nonce），不帶 sid／序號
  assert.deepEqual(us.frameMsg('toggle', sid), { imtLite: 'frame-toggle', v: 1, nonce: sid, caps });
  assert.deepEqual(us.frameMsgOf(us.frameMsg('toggle', sid)), { type: 'toggle', nonce: sid, caps });
  assert.deepEqual(us.frameMsgOf({ imtLite: 'frame-toggle', v: 1, nonce: sid }), { type: 'toggle', nonce: sid, caps: [] });
  for (const nonce of [undefined, '', sid.toUpperCase(), sid.slice(1), `${sid}0`, 'token', 5, null]) {
    assert.equal(us.frameMsgOf({ imtLite: 'frame-toggle', v: 1, nonce }), null, JSON.stringify(nonce));
  }
  assert.equal(us.frameMsgOf({ imtLite: 'frame-toggle', v: 2, nonce: sid }), null);
  // 基線（舊版送的，不帶 caps）照樣合格；caps 格式不對的當沒帶，不影響握手
  assert.deepEqual(us.frameMsgOf({ imtLite: 'frame-hello', v: 1 }), { type: 'hello', caps: [] });
  assert.deepEqual(us.frameMsgOf({ imtLite: 'frame-sid', v: 1, sid, n: 2 }), { type: 'sid', sid, n: 2, caps: [] });
  for (const junk of ['caps', { 0: 'caps' }, 7, null, [1, null, {}, 'UPPER', 'has space', 'x'.repeat(25), '']]) {
    assert.deepEqual(us.frameMsgOf({ imtLite: 'frame-ping', v: 1, caps: junk }), { type: 'ping', caps: [] }, JSON.stringify(junk));
  }
  assert.deepEqual(us.frameCapsOf(['caps', 'ack-1', 'caps', 'x'.repeat(24)]), ['caps', 'ack-1', 'x'.repeat(24)], '不重複');
  assert.equal(us.frameCapsOf(Array.from({ length: 40 }, (_, i) => `c${i}`)).length, 16, '最多 16 項');
  assert.deepEqual([us.frameCapsHas(['caps'], 'caps'), us.frameCapsHas([], 'caps'), us.frameCapsHas(undefined, 'caps'), us.frameCapsHas(['caps'], 'ack')], [true, false, false, false]);
  // v 不是 1 的一律丟棄（所以新能力不可以靠 v 升號宣告）
  for (const v of [2, '1', undefined, 0]) assert.equal(us.frameMsgOf({ imtLite: 'frame-hello', v, caps }), null);
  for (const bad of [null, undefined, 'frame-hello', 1, [], {}, { imtLite: 'frame-hello' }, { imtLite: 'frame-hello', v: 2 }, { imtLite: 'other', v: 1 },
    us.frameMsg('sid', sid, 0), us.frameMsg('sid', sid, 7), us.frameMsg('sid', sid, 1.5), us.frameMsg('sid', sid.toUpperCase(), 1),
    us.frameMsg('sid', sid.slice(1), 1), us.frameMsg('sid', `${sid}0`, 1), us.frameMsg('sid', 'token', 1), us.frameMsg('sid', undefined, 1)]) {
    assert.equal(us.frameMsgOf(bad), null, JSON.stringify(bad));
  }
  assert.equal(us.isFrameSid(sid), true);
  assert.equal(us.isFrameSid('__proto__'), false);
  assert.equal(us.frameSessKey(sid), `webFrameSess:${sid}`);
  assert.equal(us.frameStatKey(sid, 4), `webFrameStat:${sid}:4`);
  assert.deepEqual([us.frameSizeOk(40, 40), us.frameSizeOk(39, 400), us.frameSizeOk(400, 39), us.frameSizeOk(0, 0), us.frameSizeOk(1, 1), us.frameSizeOk(undefined, 100)],
    [true, false, false, false, false, false]);
  assert.deepEqual([us.FRAME_MAX, us.FRAME_MIN_PX, us.FRAME_BUDGET_CHARS, us.FRAME_POLL_MS, us.FRAME_BEAT_MS, us.FRAME_STALE_MS], [6, 40, 20000, 1000, 30000, 120000]);
});

test('A126 同源大框架：frameAreaOk 佔最上層視窗一半以上才算（寬高先各自夾到最上層的大小）；FRAME_NULL_SID 格式合格但不是任何工作階段；parseFrameToggle 只收完整的憑證', () => {
  assert.equal(us.FRAME_LARGE_RATIO, 0.5, '一半＝使用者定的產品規則');
  const ok = us.frameAreaOk;
  assert.equal(ok(1200, 800, 1200, 800), true, '佔滿');
  assert.equal(ok(1200, 400, 1200, 800), true, '剛好一半');
  assert.equal(ok(1200, 399, 1200, 800), false, '差一點');
  assert.equal(ok(600, 800, 1200, 800), true);
  assert.equal(ok(599, 800, 1200, 800), false);
  assert.equal(ok(300, 5000, 1200, 800), false, '又窄又長的側欄：高度夾到視窗高，不因為很長就算大');
  assert.equal(ok(5000, 300, 1200, 800), false);
  assert.equal(ok(2400, 1600, 1200, 800), true, '比最上層大（捲動中的大框架）');
  for (const bad of [[0, 0, 1200, 800], [-1200, -800, 1200, 800], [NaN, 800, 1200, 800], [1200, 800, 0, 800], [1200, 800, 1200, NaN],
    [undefined, 800, 1200, 800], [1200, 800, Infinity, 800], ['x', 800, 1200, 800]]) {
    assert.equal(ok(...bad), false, JSON.stringify(bad));
  }
  assert.equal(ok(39, 39, 50, 50), false, '再大也要先過 40px 的最小尺寸');
  assert.equal(ok(45, 45, 60, 60), true);
  assert.equal(ok('1200', '800', '1200', '800'), true, '數字字串照數字算');
  // 沒有工作階段的 sid：格式合格（舊版內層照樣收）、不會是最上層產生的
  assert.equal(us.FRAME_NULL_SID, '0'.repeat(32));
  assert.equal(us.isFrameSid(us.FRAME_NULL_SID), true);
  // 憑證
  const nonce = 'ab'.repeat(16);
  const topId = 'cd'.repeat(16);
  const T = 1750000000000;
  const rec = (patch = {}) => JSON.stringify({ nonce, topId, frameHref: 'https://shop.example/card/1', ts: T, ...patch });
  assert.deepEqual(us.parseFrameToggle(rec()), { nonce, topId, frameHref: 'https://shop.example/card/1', ts: T });
  assert.deepEqual(us.parseFrameToggle(JSON.parse(rec())), { nonce, topId, frameHref: 'https://shop.example/card/1', ts: T });
  for (const bad of ['', undefined, null, '{', '[]', rec({ nonce: 'x' }), rec({ topId: undefined }), rec({ topId: nonce.toUpperCase() }), rec({ frameHref: '' }), rec({ frameHref: 5 }),
    rec({ ts: undefined }), rec({ ts: 'now' }), rec({ ts: null })]) {
    assert.equal(us.parseFrameToggle(bad), null, String(bad));
  }
  // 過期：只認最上層等憑證的那段時間（交 sid 的重送時間點的最後一個＝請求過期的時間點，不另訂時間）內寫的；未來的時間也不認
  assert.equal(us.FRAME_TOGGLE_FRESH_MS, Math.max(...us.FRAME_SID_RESEND_MS));
  assert.equal(us.FRAME_TOGGLE_FRESH_MS, 4000);
  const p = us.parseFrameToggle(rec());
  assert.deepEqual([0, 1, us.FRAME_TOGGLE_FRESH_MS, us.FRAME_TOGGLE_FRESH_MS + 1, -1].map((d) => us.frameToggleFresh(p, T + d)), [true, true, true, false, false]);
  assert.equal(us.frameToggleFresh(null, T), false);
  assert.equal(us.FRAME_TOGGLE_PREFIX, 'webFrameToggle:');
  assert.equal(us.FRAME_TOP_ATTR, 'data-yakuru-top');
});

test('框架工作階段紀錄：parseFrameSession 格式不對回 null；frameSessionLive 要 on、來源相同、ts 在 2 分鐘內；frameTopOrigin 要和 ancestorOrigins 的最上層相同', () => {
  const now = 1750000000000;
  const rec = (patch = {}) => JSON.stringify({ origin: 'https://shop.example', on: true, mode: 'translation', seq: 4, ts: now, ...patch });
  assert.deepEqual(us.parseFrameSession(rec()), { origin: 'https://shop.example', on: true, mode: 'translation', seq: 4, ts: now });
  assert.equal(us.parseFrameSession(rec({ mode: 'weird' })).mode, 'dual');
  assert.deepEqual(us.parseFrameSession({ origin: 'https://shop.example', on: false, mode: 'dual', seq: 0, ts: 1 }), { origin: 'https://shop.example', on: false, mode: 'dual', seq: 0, ts: 1 });
  for (const bad of ['', undefined, null, 'x', '[]', rec({ origin: 'shop.example' }), rec({ origin: 'https://a.example/path' }), rec({ on: 'true' }), rec({ on: 1 }),
    rec({ seq: -1 }), rec({ seq: 1.5 }), rec({ seq: '1' }), rec({ ts: 'now' }), rec({ ts: null })]) {
    assert.equal(us.parseFrameSession(bad), null, String(bad));
  }
  const live = (patch, origin = 'https://shop.example', at = now) => us.frameSessionLive(us.parseFrameSession(rec(patch)), origin, at);
  assert.equal(live({}), true);
  assert.equal(live({ on: false }), false);
  assert.equal(live({}, 'https://other.example'), false, '別的最上層');
  assert.equal(live({}, ''), false);
  assert.equal(live({}, 'https://shop.example', now + 120000), true);
  assert.equal(live({}, 'https://shop.example', now + 120001), false, '超過 2 分鐘沒更新');
  assert.equal(live({ ts: now + 120001 }), false, '比現在晚太多（時鐘被調過）也不算');
  assert.equal(us.frameSessionLive(null, 'https://shop.example', now), false);
  // 最上層來源
  assert.equal(us.frameTopOrigin(['https://mid.example', 'https://shop.example'], 'https://shop.example'), 'https://shop.example');
  assert.equal(us.frameTopOrigin(['https://shop.example'], 'https://evil.example'), '', '訊息的來源不是最上層');
  assert.equal(us.frameTopOrigin(undefined, 'https://shop.example'), 'https://shop.example', '沒有 ancestorOrigins 的瀏覽器：用訊息的來源');
  assert.equal(us.frameTopOrigin([], 'https://shop.example'), 'https://shop.example');
  assert.equal(us.frameTopOrigin(['https://shop.example'], 'null'), '');
  assert.equal(us.frameTopOrigin(['https://shop.example'], undefined), '');
});

test('框架狀態與索引：parseFrameStat 清成空字串＝沒有；frameIndexSplit 留 1 天內、最多 40 筆、新的在前，其餘列進 drop', () => {
  const id = 'c'.repeat(32);
  assert.deepEqual(us.parseFrameStat(JSON.stringify({ id, st: 'paused', code: '', used: 20500, ts: 5 })), { id, st: 'paused', code: '', used: 20500, ts: 5 });
  assert.deepEqual(us.parseFrameStat({ id, st: 'halted', code: 'auth', used: -3 }), { id, st: 'halted', code: 'auth', used: 0, ts: 0 });
  for (const bad of ['', undefined, null, '{}', JSON.stringify({ id: '', st: 'on' }), JSON.stringify({ id, st: 'weird' }), JSON.stringify({ st: 'on' })]) {
    assert.equal(us.parseFrameStat(bad), null, String(bad));
  }
  const now = 1750000000000;
  const sid = (i) => i.toString(16).padStart(32, '0');
  const idx = [{ sid: sid(1), ts: now - 1000 }, { sid: sid(2), ts: now - 86400001 }, { sid: sid(3), ts: now }, { sid: sid(1), ts: now }, { sid: 'bad', ts: now }, { sid: sid(4) }, 'x'];
  const s = us.frameIndexSplit(JSON.stringify(idx), now);
  assert.deepEqual(s.keep, [{ sid: sid(3), ts: now }, { sid: sid(1), ts: now - 1000 }]);
  assert.deepEqual(s.drop, [sid(2)]);
  assert.deepEqual(us.frameIndexSplit('', now), { keep: [], drop: [] });
  assert.deepEqual(us.frameIndexSplit('not json', now), { keep: [], drop: [] });
  const many = Array.from({ length: 45 }, (_, i) => ({ sid: sid(100 + i), ts: now - i }));
  const m = us.frameIndexSplit(many, now);
  assert.equal(m.keep.length, 40);
  assert.deepEqual(m.drop, many.slice(40).map((e) => e.sid));
});

// ---------------------------------------------------------------------------
// 0.15.7：圖示字型的連字
// ---------------------------------------------------------------------------

test('圖示字型：webIconClass 認 material-icons／material-symbols（含變體）；webIconFamily 只看第一個字族；webIconTextShape 只是量樣式前的篩子', () => {
  for (const c of ['material-icons', 'material-icons SearchKeywordClick', 'btn  material-icons-outlined', 'material-icons-round', 'material-icons-two-tone',
    'material-symbols-outlined', 'material-symbols-rounded md-18', 'MATERIAL-SYMBOLS-SHARP', 'x material-symbols']) {
    assert.equal(us.webIconClass(c), true, c);
  }
  for (const c of ['', null, undefined, 'icon', 'material', 'material-ui', 'material-icon', 'my-material-icons', 'material-iconset-x material', 'fa fa-search', 'search-btn-ic']) {
    assert.equal(us.webIconClass(c), false, String(c));
  }
  for (const f of ['Material Icons', '"Material Icons"', "'Material Icons Outlined', sans-serif", 'Material Symbols Rounded', '"Font Awesome 6 Free"', 'Font Awesome 5 Brands',
    'FontAwesome', 'fontawesome, serif', 'icomoon', 'icomoon-free', 'Ionicons', '"Glyphicons Halflings"', 'bootstrap-icons', 'dashicons', 'remixicon', 'swiper-icons']) {
    assert.equal(us.webIconFamily(f), true, f);
  }
  for (const f of ['', null, undefined, 'Roboto', 'Roboto, "Material Icons"', 'system-ui, FontAwesome', '"Material Iconsx"', 'Materially', 'icomoonlight', 'Noto Sans TC', 'serif']) {
    assert.equal(us.webIconFamily(f), false, String(f));
  }
  for (const s of ['search', 'arrow_back', ' keyboard_arrow_down ', '3d_rotation', 'add circle', 'chevron-right', 'x'.repeat(40)]) assert.equal(us.webIconTextShape(s), true, s);
  for (const s of ['', '   ', null, 'Hello, world!', 'What?', '搜尋', 'x'.repeat(41), 'a.b', '\ue900']) assert.equal(us.webIconTextShape(s), false, String(s));
  assert.equal(us.WEB_ICON_TEXT_MAX, 40);
});

// ---------------------------------------------------------------------------
// 程式文件的方法簽名容器（plans/imt-lite-code-signature.md）
// ---------------------------------------------------------------------------

test('簽名容器：webSigCode 只認文件產生器的簽名 class（完整 token）；單獨的 sig、<tt>、span.pre、論壇簽名檔、詞彙表與欄位清單都不算', () => {
  const yes = [
    ['DT', 'sig-object'], ['SPAN', 'sig-name'], ['SPAN', 'sig-prename'], ['EM', 'sig-param'], ['SPAN', 'sig-paren'], ['SPAN', 'sig-return'],
    ['CODE', 'descname'], ['CODE', 'descclassname'], ['DIV', 'member-signature'], ['SPAN', 'type-signature'], ['H4', 'code-header'],
    ['DT', 'sig sig-object py'], ['SPAN', 'sig-name descname'], ['SPAN', '  sig-prename   descclassname '], ['DIV', 'x\tmember-signature\ny'],
    ['DIV', 'code-header'], ['SECTION', 'code-header'], ['', 'sig-param'], [undefined, 'sig-name'],
  ];
  for (const [tag, cls] of yes) assert.equal(us.webSigCode(tag, cls), true, `${tag} ${JSON.stringify(cls)}`);
  const no = [
    ['DIV', 'sig'], ['DT', 'sig py'], ['TT', ''], ['TT', 'docutils literal'], ['TT', undefined], ['DIV', 'signature'], ['DIV', 'design'], ['SPAN', 'presig'],
    ['DT', ''], ['DT', undefined], ['DT', null], ['SPAN', 'pre'], ['DT', 'field-odd'], ['DL', 'glossary'], ['DT', 'sig-objects'], ['DIV', 'my-member-signature'],
    ['H4', 'code-header-x'], ['SPAN', 'Sig-Name'], ['SVG', { baseVal: 'sig-name' }], ['DIV', ['sig-name']], ['DIV', 42],
  ];
  for (const [tag, cls] of no) assert.equal(us.webSigCode(tag, cls), false, `${tag} ${JSON.stringify(cls)}`);
});

test('A12 webSettingsView.webpageModel 與快照：只認五個已知值（其他、非字串 → null）；快照存讀一致、舊快照沒有 → null；webModelsOf 三種狀態', () => {
  for (const m of ['opus', 'sonnet', 'haiku', 'plamo', 'google']) {
    assert.equal(us.webSettingsView({ models: { webpage: m } }).webpageModel, m);
    assert.equal(us.settingsCacheView(us.settingsCacheFrom({ models: { webpage: m } })).webpageModel, m);
  }
  for (const bad of ['gpt', 'Opus', 1, null, ['haiku'], { webpage: 'haiku' }]) assert.equal(us.webSettingsView({ models: { webpage: bad } }).webpageModel, null, JSON.stringify(bad));
  assert.equal(us.webSettingsView({ models: 'haiku' }).webpageModel, null);
  const old = us.settingsCacheFrom({ general: { targetLang: 'ja' } });
  delete old.models;
  assert.equal(us.settingsCacheView(old).webpageModel, null, '舊快照沒有 models');
  assert.equal(us.settingsCacheView(old).targetLang, 'ja');
  assert.equal(us.webModelsOf(undefined), null);
  assert.equal(us.webModelsOf({}), null, '舊伺服器');
  assert.equal(us.webModelsOf({ webpageModels: 'haiku' }), null);
  assert.deepEqual(us.webModelsOf({ webpageModels: [] }), []);
  assert.deepEqual(us.webModelsOf({ webpageModels: ['haiku', 'gpt', 'google', 'haiku', 3, null, 'plamo'] }), ['haiku', 'google', 'plamo'], '只留已知值、去重、照伺服器順序');
});

// 頁面標題（plans/imt-lite-web-page-title-context.md）
test('webPageTitleOf：控制字元換空白、壓空白、去開頭未讀數（連著的一起去）；超過 200 字截斷不切代理對；非字串 → 空字串', () => {
  assert.equal(us.WEB_PAGE_TITLE_MAX_CHARS, 200);
  assert.equal(us.webPageTitleOf('A\u0000B\u2028C\u009fD'), 'A B C D');
  assert.equal(us.webPageTitleOf('  ちいかわ　　くじ \n '), 'ちいかわ くじ');
  assert.equal(us.webPageTitleOf('(3) X'), 'X');
  assert.equal(us.webPageTitleOf('(99+) X'), 'X');
  assert.equal(us.webPageTitleOf('（12）X'), 'X');
  assert.equal(us.webPageTitleOf('(2024) X'), '(2024) X');
  assert.equal(us.webPageTitleOf('(株) X'), '(株) X');
  assert.equal(us.webPageTitleOf('X (3)'), 'X (3)');
  assert.equal(us.webPageTitleOf('(3) (4) X'), 'X', '開頭連著好幾個未讀數一起去掉（冪等）');
  for (const s of ['(3) (4) X', '（1）（2） X', '(2024) X', '(株) (3) X']) assert.equal(us.webPageTitleOf(us.webPageTitleOf(s)), us.webPageTitleOf(s), s);
  assert.equal(us.webPageTitleOf('   '), '');
  for (const v of [undefined, null, 5, {}, []]) assert.equal(us.webPageTitleOf(v), '');
  const long = 'あ'.repeat(250);
  assert.equal(us.webPageTitleOf(long), 'あ'.repeat(200));
  // 第 200 個 UTF-16 單位是代理對的前半：整個字不要
  const pair = `${'a'.repeat(199)}😀tail`;
  assert.equal(us.webPageTitleOf(pair), 'a'.repeat(199));
  assert.equal(us.webPageTitleOf(`${'a'.repeat(198)}😀tail`), `${'a'.repeat(198)}😀`);
});

test('webTitleApplies：短純文字 true；帶 kind、marks、units、frag → false；20 個 code point true、21 false；空白不算字數', () => {
  assert.equal(us.WEB_TITLE_CONTEXT_MAX_CHARS, 20);
  assert.equal(us.webTitleApplies({ id: 'p1', text: 'ハチワレ／い' }), true);
  for (const kind of ['nav', 'button', 'label', 'heading']) assert.equal(us.webTitleApplies({ text: 'ホーム', kind }), false, kind);
  assert.equal(us.webTitleApplies({ text: '⟦1⟧a⟦/1⟧⟦2⟧b⟦/2⟧', marks: 2 }), false);
  assert.equal(us.webTitleApplies({ text: '⟦1⟧a⟦/1⟧ b', units: 1 }), false);
  assert.equal(us.webTitleApplies({ text: 'The', frag: true }), false);
  assert.equal(us.webTitleApplies({ text: `😀𠮷${'あ'.repeat(18)}` }), true);
  assert.equal(us.webTitleApplies({ text: `😀𠮷${'あ'.repeat(19)}` }), false);
  assert.equal(us.webTitleApplies({ text: `  ${'あ'.repeat(10)}   ${'い'.repeat(9)}  ` }), true);
  assert.equal(us.webTitleApplies({ text: '   ' }), false);
  assert.equal(us.webTitleApplies(null), false);
  assert.equal(us.webTitleApplies({ text: 5 }), false);
});

// ---- Claude Code 沒裝／沒登入（plans/yakuru-claude-onboarding.md 步驟 3）----
test('0.15.61 新提示鍵三語都有、不是空字串；STOP_REASON_BY_CODE 認兩個新錯誤碼，停止提示鍵對得上', () => {
  for (const lang of ['zh-TW', 'en', 'ja']) {
    for (const k of ['claudeNotLoggedIn', 'claudeMissing', 'fallbackGoogle', 'fallbackPlamo']) {
      assert.equal(typeof us.MESSAGES[lang][k], 'string', `${lang}.${k}`);
      assert.ok(us.MESSAGES[lang][k].trim().length > 0, `${lang}.${k}`);
    }
  }
  assert.equal(us.STOP_REASON_BY_CODE.CLAUDE_NOT_LOGGED_IN, 'claudeLogin');
  assert.equal(us.STOP_REASON_BY_CODE.CLAUDE_NOT_FOUND, 'claudeMissing');
  const http = (code) => ({ kind: 'http', status: 503, code });
  assert.equal(us.stopReasonOf(http('CLAUDE_NOT_LOGGED_IN')), 'claudeLogin');
  assert.equal(us.stopReasonOf(http('CLAUDE_NOT_FOUND')), 'claudeMissing');
  assert.equal(us.webStopMessageKey('claudeLogin'), 'claudeNotLoggedIn');
  assert.equal(us.webStopMessageKey('claudeMissing'), 'claudeMissing');
  assert.equal(us.toastKeyForStatus({ state: 'stopped', stopReason: 'claudeLogin' }), 'claudeNotLoggedIn');
  assert.equal(us.toastKeyForStatus({ state: 'stopped', stopReason: 'claudeMissing' }), 'claudeMissing');
  assert.equal(us.stopReasonOf(http('ISOLATION_CHECK_FAILED')), 'isolation', '舊錯誤碼照舊');
});

test('0.15.61 fallback 欄位：只認 google／plamo；webEngineSeenOf 只收認得的引擎、記下同一份回應的設定模型', () => {
  assert.equal(us.fallbackEngineOf({ fallback: 'google' }), 'google');
  assert.equal(us.fallbackEngineOf({ fallback: 'plamo' }), 'plamo');
  for (const v of [{ fallback: true }, { fallback: 'haiku' }, {}, null, 'google']) assert.equal(us.fallbackEngineOf(v), '');
  assert.equal(us.fallbackNoteKey('google'), 'fallbackGoogle');
  assert.equal(us.fallbackNoteKey('plamo'), 'fallbackPlamo');
  assert.equal(us.fallbackNoteKey(''), null);
  assert.deepEqual(us.webEngineSeenOf({ models: { webpage: 'haiku' } }, { webpageEngine: 'google' }), { model: 'haiku', engine: 'google' });
  assert.deepEqual(us.webEngineSeenOf({ models: { webpage: 'weird' } }, { webpageEngine: 'haiku' }), { model: null, engine: 'haiku' });
  assert.equal(us.webEngineSeenOf({ models: { webpage: 'haiku' } }, {}), null, '舊伺服器');
  assert.equal(us.webEngineSeenOf({ models: { webpage: 'haiku' } }, { webpageEngine: 'gpt' }), null);
  assert.equal(us.webEngineSeenOf({}, null), null);
});

test('0.15.61 各功能的結果：新錯誤碼顯示原因；帶 fallback 的成功結果多 fallback（反白同步／邊翻邊顯示、輸入框）', () => {
  const err = (code) => ({ status: 503, json: { error: { code, message: 'x' } } });
  for (const [code, key] of [['CLAUDE_NOT_LOGGED_IN', 'claudeNotLoggedIn'], ['CLAUDE_NOT_FOUND', 'claudeMissing']]) {
    assert.equal(us.selectionOutcome(err(code)).key, key, `selection ${code}`);
    assert.equal(us.inputOutcome(err(code)).key, key, `input ${code}`);
    assert.equal(us.writeOutcome(err(code)).key, key, `write ${code}`);
    assert.equal(us.imageOutcome({ kind: 'http', status: 503, code }), key, `image ${code}`);
    assert.deepEqual(us.liveIssueOf(err(code)), { key, act: 'stop', code }, `live ${code}`);
    assert.deepEqual(us.liveStatusOf('error', code), { key, fatal: true }, `live state ${code}`);
  }
  const sel = us.selectionOutcome({ status: 200, json: { kind: 'text', translation: '譯', fallback: 'plamo' } });
  assert.deepEqual(sel, { ok: true, result: { kind: 'text', translation: '譯' }, cached: false, fallback: 'plamo' });
  assert.deepEqual(us.selectionOutcome({ status: 200, json: { kind: 'text', translation: '譯' } }), { ok: true, result: { kind: 'text', translation: '譯' }, cached: false }, '沒換就沒有這個鍵');
  const st = us.selectionStreamStep({ status: 200, json: { done: true, result: { kind: 'text', translation: '譯' }, fallback: 'plamo' } }, 'poll');
  assert.equal(st.step, 'end');
  assert.equal(st.outcome.fallback, 'plamo', '邊翻邊顯示：完成回應在結果外的 fallback 也帶上');
  assert.deepEqual(us.inputOutcome({ status: 200, json: { translation: '譯', sameLang: false, fallback: 'plamo' } }),
    { ok: true, result: { translation: '譯', sameLang: false }, fallback: 'plamo' });
  assert.deepEqual(us.inputOutcome({ status: 200, json: { translation: '譯', sameLang: false } }), { ok: true, result: { translation: '譯', sameLang: false } });
});

test('0.15.61 網頁同步回應與號碼牌取件：帶 fallback 才多這個鍵', () => {
  assert.equal(us.webSyncOutcome({ status: 200, json: { items: [], fallback: 'google' } }).fallback, 'google');
  assert.equal('fallback' in us.webSyncOutcome({ status: 200, json: { items: [] } }), false);
});

test('0.15.61 號碼牌與送出器：交件當場完成、取件結果帶 fallback → 送出器的結果也帶；沒帶就沒有這個鍵', async () => {
  const h = rig(WEB_TRANSPORT);
  const a = h.send(BODY(1));
  h.answer(h.last(), { status: 202, json: { status: 'pending', ticket: tk(1), pollWaitMs: 1000 } });
  h.answer(h.last(), { status: 200, json: { results: [{ ticket: tk(1), status: 'done', items: [{ id: 'p1', text: '你好 1' }], cached: false, fallback: 'google' }] } });
  await flush();
  assert.equal(a.value.fallback, 'google');
  const b = h.send(BODY(2));
  h.answer(h.last(), { status: 200, json: { status: 'done', items: [{ id: 'p2', text: '你好 2' }], fallback: 'google' } });
  await flush();
  assert.equal(b.value.fallback, 'google');
  const c = h.send(BODY(3));
  h.answer(h.last(), { status: 200, json: { status: 'done', items: [{ id: 'p3', text: '你好 3' }] } });
  await flush();
  assert.equal('fallback' in c.value, false);
});
