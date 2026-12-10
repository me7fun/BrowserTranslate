'use strict';
// 行內元素重排（plans/imt-lite-web-inline-reorder.md 階段 2）的純函式：webInlineEncode／webInlineSplit／webInlineDecode、
// 分批不混 marks 與 units、回應欄位（inline／noInline）一路帶回。模擬瀏覽器的部分在 userscript-webpage-browser.test.js 檔尾。
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const us = require(path.join(__dirname, '..', 'userscript', 'translate.user.js'));
const server = require(path.join(__dirname, '..', 'webpage.js'));

const MK = (n, s) => `⟦${n}⟧${s}⟦/${n}⟧`;
const flowOf = (d) => d.flow.map((x) => (x.u !== undefined ? x.u : x.s));

test('webInlineEncode：只包行內元素單位、直屬文字在標記外；同一個單位的多個文字節點合成一段；空白照 tmpl、放在標記外面', () => {
  // <a>Jaguar Cars</a> fielded cars with <a>disc brakes</a> at <a>Le Mans</a>.<sup>[17]</sup> The end.
  const segs = ['Jaguar Cars', 'fielded cars with', 'disc brakes', 'at', 'Le Mans', '.', '[', '17', ']', 'The end.'];
  const tmpl = [0, ' ', 1, ' ', 2, ' ', 3, ' ', 4, 5, 6, 7, 8, ' ', 9];
  const unitOf = [0, -1, 1, -1, 2, -1, 3, 3, 3, -1];
  assert.deepEqual(us.webInlineEncode(tmpl, segs, unitOf), {
    text: `${MK(1, 'Jaguar Cars')} fielded cars with ${MK(2, 'disc brakes')} at ${MK(3, 'Le Mans')}.${MK(4, '[17]')} The end.`, units: 4, esc: false,
  });
  // 單位裡的節點之間有空白 → 空白在標記裡；單位頭尾的空白在標記外
  assert.equal(us.webInlineEncode([' ', 0, ' ', 1, ' ', 2, ' '], ['New', 'York', 'city'], [0, 0, -1]).text, `${MK(1, 'New York')} city`);
  // 相鄰兩個單位只隔空白
  assert.equal(us.webInlineEncode([0, ' ', 1], ['Open', 'the menu'], [0, 1]).text, `${MK(1, 'Open')} ${MK(2, 'the menu')}`);
  // 伺服器的請求驗證（strict）收得下
  const enc = us.webInlineEncode(tmpl, segs, unitOf);
  assert.ok(server.splitInline(enc.text, enc.units, true));
});

test('webInlineEncode：原文的 ⟦⟧ 跳脫成 〚〛（esc），同段也有 〚〛 → null；單位沒有依序連續出現 → null', () => {
  const e = us.webInlineEncode([0, ' ', 1, ' ', 2], ['see ⟦x⟧', 'Link A', 'Link B'], [-1, 0, 1]);
  assert.deepEqual(e, { text: `see 〚x〛 ${MK(1, 'Link A')} ${MK(2, 'Link B')}`, units: 2, esc: true });
  assert.equal(us.webInlineEncode([0, ' ', 1, ' ', 2], ['see ⟦x⟧ 〚y〛', 'Link A', 'Link B'], [-1, 0, 1]), null);
  assert.equal(us.webInlineEncode([0, 1, 2], ['a', 'b', 'c'], [1, -1, 0]), null, '單位編號要照網頁上的先後');
  assert.equal(us.webInlineEncode([0, 1, 2], ['a', 'b', 'c'], [0, -1, 0]), null, '同一個單位被別的字隔開');
});

test('webInlineSplit：和伺服器 splitInline 同一套（順序調換、重複、缺號、巢狀、殘留符號、補零、strict 由小到大）', () => {
  const cases = [
    [`${MK(1, 'a')} x ${MK(2, 'b')}`, 2], [`${MK(2, 'b')} x ${MK(1, 'a')}`, 2], [`${MK(1, 'a')}${MK(1, 'b')}`, 2], [`${MK(1, 'a')} only`, 2],
    ['⟦1⟧a⟦2⟧b⟦/2⟧⟦/1⟧', 2], [`${MK(1, 'a')} ⟧ ${MK(2, 'b')}`, 2], ['⟦01⟧a⟦/01⟧⟦2⟧b⟦/2⟧', 2], [`${MK(1, '')}${MK(2, 'b')}`, 2],
    [`${MK(1, 'a')}${MK(2, 'b')}${MK(3, 'c')}`, 2], ['no marks', 1], ['⟦1⟧a', 1], ['a⟦/1⟧', 1],
  ];
  for (const [text, n] of cases) {
    for (const strict of [true, false]) {
      assert.deepEqual(us.webInlineSplit(text, n, strict), server.splitInline(text, n, strict), `${text} n=${n} strict=${strict}`);
    }
  }
  assert.deepEqual(us.webInlineSplit(`前${MK(2, 'b')}中${MK(1, 'a')}後`, 2, false), { units: ['a', 'b'], free: ['前', '中', '後'], order: [2, 1] });
});

test('webInlineDecode：譯文裡標記換了先後 → flow 照輸出由左到右；原樣單位（沒有字母）顯示原文；中日文交界不留空白', () => {
  const src = `${MK(1, 'Jaguar Cars')} fielded three cars equipped with ${MK(2, 'disc brakes')} at ${MK(3, 'Le Mans')} in 1953, where they won.${MK(4, '[17]')} This spelled the end.`;
  const out = `${MK(1, '捷豹汽車')} 於 1953 年在 ${MK(3, '勒芒')} 派出三輛配備 ${MK(2, '碟式煞車')} 的賽車並獲勝。 ${MK(4, '［17］')} 這宣告了終結。`;
  const d = us.webInlineDecode(out, src, false);
  assert.deepEqual(flowOf(d), [0, '於 1953 年在', 2, '派出三輛配備', 1, '的賽車並獲勝。', 3, ' 這宣告了終結。']);   // 「]」是半形：後面的空白照現行原地換字的規則留著
  assert.deepEqual(d.units, ['捷豹汽車', '碟式煞車', '勒芒', '[17]'], '引用編號不採用模型寫的，顯示原文');
  assert.equal(d.text, '捷豹汽車於 1953 年在勒芒派出三輛配備碟式煞車的賽車並獲勝。[17] 這宣告了終結。');
  // 英文譯文：詞間空白留著（連續空白壓成一個）、整段頭尾的空白不要
  const en = us.webInlineDecode(`  In  ${MK(2, 'Osaka')}  and  ${MK(1, 'Tokyo')} . `, `${MK(1, '東京')}と${MK(2, '大阪')}で。`, false);
  assert.deepEqual(flowOf(en), ['In ', 1, ' and ', 0, ' .']);
  assert.equal(en.text, 'In Osaka and Tokyo .');
});

test('webInlineDecode（Codex 第 3 輪）：空白寫在標記裡面 → 先移到相鄰的標記外文字，兩個單位之間仍有一個空白；中文接中文時不留', () => {
  const src = `${MK(1, 'こんにちは')}${MK(2, '世界')}`;
  for (const out of [`${MK(1, 'Hello ')}${MK(2, 'world')}`, `${MK(1, 'Hello')}${MK(2, ' world')}`, `${MK(1, 'Hello')} ${MK(2, 'world')}`, `${MK(1, ' Hello  ')}${MK(2, '  world ')}`]) {
    const d = us.webInlineDecode(out, src, false);
    assert.deepEqual(flowOf(d), [0, ' ', 1], out);
    assert.deepEqual(d.units, ['Hello', 'world'], out);
    assert.equal(d.text, 'Hello world', out);
  }
  // 沒有空白就不補
  assert.deepEqual(flowOf(us.webInlineDecode(`${MK(1, 'Hello')}${MK(2, 'world')}`, src, false)), [0, 1]);
  // 兩側都是中文：只有空白的那一段不留
  assert.deepEqual(flowOf(us.webInlineDecode(`${MK(1, '你好 ')}${MK(2, '世界')}`, `${MK(1, 'Hello')} ${MK(2, 'world')}`, false)), [0, 1]);
  // 全形標點旁邊也不留
  assert.deepEqual(flowOf(us.webInlineDecode(`${MK(1, 'A')} 、 ${MK(2, 'B')}`, `${MK(1, 'x')} and ${MK(2, 'y')}`, false)), [0, '、', 1]);
});

test('webInlineDecode：不合格 → null（缺號、重複、巢狀、殘留符號、有字母的單位變空、超過單段上限）；esc 換回 ⟦⟧', () => {
  const src = `${MK(1, 'Alpha')} joins ${MK(2, 'Beta')} today.`;
  const bad = [
    `${MK(1, '甲')} 加入`, `${MK(1, '甲')}${MK(1, '乙')}`, '⟦1⟧甲⟦2⟧乙⟦/2⟧⟦/1⟧', `${MK(1, '甲')} ⟦ ${MK(2, '乙')}`, `${MK(1, '')}今天加入${MK(2, '乙')}`,
    `${MK(1, '  ')}今天加入${MK(2, '乙')}`, `${MK(1, '甲')}${MK(2, '乙')}${MK(3, '丙')}`, `${MK(1, '甲')}${MK(2, '乙')}${'字'.repeat(us.WEB_ITEM_MAX_CHARS)}`, '', '只有字',
  ];
  for (const out of bad) assert.equal(us.webInlineDecode(out, src, false), null, out.slice(0, 40));
  assert.ok(us.webInlineDecode(`${MK(2, '乙')}今天加入${MK(1, '甲')}。`, src, false));
  const d = us.webInlineDecode(`參見 〚x〛 ${MK(2, '乙')} ${MK(1, '甲〚k〛')}`, `see 〚x〛 ${MK(1, 'Link A')} ${MK(2, 'Link B')}`, true);
  assert.deepEqual(flowOf(d), ['參見 ⟦x⟧ ', 1, 0]);
  assert.deepEqual(d.units, ['甲⟦k⟧', '乙']);
});

test('webInlineDecode 與伺服器 inlineOk 的判定逐筆相同（含 Codex 第 3 輪：單位內容相同、原文標記外的字不同，輸出只有標記）', () => {
  const full = `${MK(1, 'Toyota')} sold more hybrid vehicles than any other maker in ${MK(2, 'Europe')}.`;
  const tiny = `${MK(1, 'Toyota')} of ${MK(2, 'Europe')}`;
  const only = `${MK(2, '歐洲')}${MK(1, '豐田')}`;
  const samples = [
    [full, only, false], [tiny, only, true],                                    // 整句被丟掉不合格；只有虛詞可以不寫
    [full, `${MK(1, '豐田')}在${MK(2, '歐洲')}賣得最多。`, true], [full, `在${MK(2, '歐洲')}，${MK(1, '豐田')}賣得最多。`, true],
    [full, `${MK(1, '豐田')}賣得最多。`, false], [full, `${MK(1, '')}在${MK(2, '歐洲')}賣得最多。`, false],
    [`${MK(1, 'Model Y')} sold well.${MK(2, '[27]')}`, `${MK(1, 'Model Y')}賣得很好。${MK(2, '')}`, true],   // 原樣單位內容不驗
    [`${MK(1, 'Model Y')} sold well.${MK(2, '[27]')}`, `${MK(1, 'Model Y')}賣得很好。${MK(2, '〔27〕')}`, true],
    [`${MK(1, '東京')}と${MK(2, '大阪')}`, `${MK(1, 'Tokyo')}${MK(2, 'Osaka')}`, true],
    [`${MK(1, '東京')}と${MK(2, '大阪')}を結ぶ新しい路線`, `${MK(1, 'Tokyo')}${MK(2, 'Osaka')}`, false],
    [full, `${MK(1, '豐田')}⟦3⟧x⟦/3⟧${MK(2, '歐洲')}`, false], [full, `${MK(1, '豐田')}在⟦02⟧歐洲⟦/02⟧`, false],
    [tiny, `${MK(1, '豐田')}的${MK(2, '歐洲')}${'字'.repeat(4001)}`, false],
    // 0.15.38：標記外只剩標點＝整句被寫進連結裡 → 不合格
    [`In Morocco, the teapot is essential to make ${MK(1, 'Moroccan mint tea')}.`, `${MK(1, '在摩洛哥，茶壺是製作摩洛哥薄荷茶必不可少的')}。`, false],
    [`In Morocco, the teapot is essential to make ${MK(1, 'Moroccan mint tea')}.`, `在摩洛哥，茶壺是製作${MK(1, '摩洛哥薄荷茶')}必不可少的。`, true],
    // 0.15.38：原文沒有字母的單位（腳本顯示原文）裡被寫進別的句子、又不含原文 → 不合格；含原文的照收（腳本把多的字移出來）
    [`It was fast.${MK(1, '[27]')} Then it fell down the hill.`, `它很快。${MK(1, '然後它從山坡上掉了下來')}`, false],
    [`It was fast.${MK(1, '[27]')} Then it fell down the hill.`, `它很快。${MK(1, '[27] 然後它掉了下來。')}`, true],
    [`Errors like ${MK(1, '404')} are not rejected by the promise at all.`, `像${MK(1, '四零四')}這樣的錯誤不會被拒絕。`, false],   // 0.15.39：寫了帶字母的字又找不到原文 → 不合格
  ];
  for (const [src, out, expect] of samples) {
    const n = (src.match(/⟦\d+⟧/g) || []).length;
    assert.equal(server.inlineOk(src, out, n), expect, `伺服器：${out.slice(0, 40)}`);
    assert.equal(us.webInlineDecode(out, src, false) !== null, expect, `腳本：${out.slice(0, 40)}`);
  }
});

// 原樣單位 asIs（plans/imt-lite-web-inline-keep.md）：腳本的 keep（布林陣列，每個單位一格）和送出的 asIs（1 起算的編號）互轉
const asIsOf = (keep) => keep.flatMap((k, i) => (k ? [i + 1] : []));
const keepOf = (asIs, n) => Array.from({ length: n }, (_, i) => asIs.includes(i + 1));
test('asIs 一致性：Google 路徑伺服器收下的（inlineOk 帶 asIs），腳本也收下（webInlineDecode 帶同一份 keep 不回 null）；伺服器擋下的改寫腳本也擋', () => {
  assert.deepEqual(asIsOf([true, false, true]), [1, 3]);
  assert.deepEqual(keepOf([1, 3], 3), [true, false, true]);
  const py = `Python’s ${MK(1, 'for')} statement iterates over ${MK(2, 'sequences')}.`;
  const brk = `The ${MK(1, 'break')} statement breaks out of the innermost ${MK(2, 'for')} or ${MK(3, 'while')} loop.`;
  const fet = `The ${MK(1, 'fetch()')} function rejects on errors like ${MK(2, '404')} so check it.`;
  const bw = `Set the ${MK(1, '"bandwidth"')} option, then ${MK(2, 'ask_ok(\'Do you really want to quit?\')')} asks.${MK(3, '[note 1]')}`;
  const kbd = `Press ${MK(1, 'Ctrl')} and ${MK(2, 'S')} to save ${MK(3, 'the file')}.`;
  const samples = [
    [py, [1], `Python 的${MK(1, 'for')}語句會迭代${MK(2, '序列')}。`, true],
    [py, [1], `Python 的${MK(1, '對於')}語句會迭代${MK(2, '序列')}。`, false],
    [py, [1], `Python 的${MK(1, 'For')}語句會迭代${MK(2, '序列')}。`, false],
    [py, [1], `${MK(2, '序列')}由${MK(1, 'for 語句')}迭代。`, true],
    [brk, [1, 2, 3], `${MK(1, 'break')}語句會跳出最內層的${MK(2, 'for')}或${MK(3, 'while')}迴圈。`, true],
    [brk, [1, 2, 3], `${MK(1, 'Break')}語句會跳出最內層的${MK(2, 'for')}或${MK(3, 'while')}迴圈。`, false],
    [brk, [1, 2, 3], `${MK(1, 'break 語句會跳出最內層的')}${MK(2, 'for')}${MK(3, 'while')}`, true],
    [brk, [1, 2, 3], `${MK(1, '')}語句會跳出${MK(2, 'for')}或${MK(3, 'while')}迴圈。`, false],
    [fet, [1, 2], `遇到像 ${MK(2, '４０４')} 這樣的錯誤時，${MK(1, 'fetch ()')} 函式會拒絕。`, true],
    [fet, [1, 2], `${MK(1, 'fetch() 函式在遇到')}${MK(2, '404')}`, true],
    [fet, [1, 2], `遇到${MK(2, '四零四')}時${MK(1, 'fetch()')}會拒絕。`, false],
    [bw, [1, 2, 3], `設定${MK(1, '"bandwidth"')}選項，然後${MK(2, "ask_ok('Do you really want to quit?')")}會詢問。${MK(3, '[註 1]')}`, true],
    [bw, [1, 2, 3], `設定${MK(1, '「頻寬」')}選項，然後${MK(2, "ask_ok('Do you really want to quit?')")}會詢問。${MK(3, '[註 1]')}`, false],
    [bw, [1, 2, 3], `設定${MK(1, '"bandwidth"')}選項，然後${MK(2, "ask_ok('你真的要退出嗎？')")}會詢問。${MK(3, '[註 1]')}`, false],
    [kbd, [1, 2], `要儲存${MK(3, '檔案')}，請按 ${MK(1, 'Ctrl 鍵')} 和 ${MK(2, 'S')}。`, true],
    [kbd, [1, 2], `要儲存${MK(3, '檔案')}，請按 ${MK(1, '控制鍵')} 和 ${MK(2, 'S')}。`, false],
    [kbd, [], `要儲存${MK(3, '檔案')}，請按 ${MK(1, '控制鍵')} 和 ${MK(2, 'S')}。`, true],   // 沒有原樣單位：兩邊都照收改寫
  ];
  for (const [src, asIs, out, expect] of samples) {
    const n = (src.match(/⟦\d+⟧/g) || []).length;
    const srv = server.inlineOk(src, out, n, asIs);
    const scr = us.webInlineDecode(out, src, false, keepOf(asIs, n)) !== null;
    assert.equal(srv, expect, `伺服器：${out.slice(0, 50)}`);
    if (srv) assert.equal(scr, true, `伺服器收下、腳本也要收下：${out.slice(0, 50)}`);
    assert.equal(scr, expect, `腳本：${out.slice(0, 50)}`);
  }
});

test('planWebBatches：帶 units 的段落單位數算進每批標記總數；同一批不同時放帶 marks 與帶 units 的段落（純文字可以和任一種同批）', () => {
  const ids = (r) => r.batches.map((b) => b.ids.join(','));
  const M = (id, marks) => ({ id, chars: 10, marks });
  const U = (id, units) => ({ id, chars: 10, units });
  const T = (id) => ({ id, chars: 10 });
  assert.deepEqual(ids(us.planWebBatches([M('m1', 3), U('u1', 2), M('m2', 3), T('t1'), U('u2', 2)])), ['m1', 'u1', 'm2,t1', 'u2']);
  assert.deepEqual(ids(us.planWebBatches([T('t1'), U('u1', 2), T('t2'), U('u2', 3), T('t3')])), ['t1,u1,t2,u2,t3'], '純文字與 units 同批');
  assert.deepEqual(ids(us.planWebBatches([T('t1'), M('m1', 2), T('t2'), U('u1', 2)])), ['t1,m1,t2', 'u1']);
  assert.deepEqual(ids(us.planWebBatches([U('u1', 12), U('u2', 12), U('u3', 1)])), ['u1,u2', 'u3'], '單位數合計上限同 marks（24）');
  assert.deepEqual(ids(us.planWebBatches([U('u1', 2), U('big', 25), U('u2', 2)])), ['u1', 'big', 'u2'], '單段超過上限自己一批');
  // 沒有 units 的輸入和以前一樣
  assert.deepEqual(ids(us.planWebBatches([M('m1', 12), M('m2', 12), M('m3', 1)])), ['m1,m2', 'm3']);
  // urgent 另外成批，兩種照樣分開
  assert.deepEqual(ids(us.planWebBatches([{ ...U('u1', 2), urgent: true }, { ...M('m1', 2), urgent: true }, U('u2', 2)])), ['u1', 'm1', 'u2']);
});

test('回應欄位一路帶回：matchWebItems 保留 inline:true；webSyncOutcome、號碼牌傳輸（交件當場結束／取件）、createWebSender 帶回 noInline', async () => {
  const sent = [{ id: 'a', text: 'x' }, { id: 'b', text: 'y' }, { id: 'c', text: 'z' }];
  assert.deepEqual(us.matchWebItems(sent, [{ id: 'a', text: 'X', inline: true }, { id: 'b', text: 'y', fallback: true, inline: true }, { id: 'c', text: 'Z', inline: 'yes' }]),
    [{ id: 'a', text: 'X', inline: true }, { id: 'b', text: 'y', fallback: true }, { id: 'c', text: 'Z' }]);
  assert.deepEqual(us.webSyncOutcome({ status: 200, json: { items: [], noInline: true }, xCache: 'MISS' }), { ok: true, items: [], cached: false, noInline: true });
  assert.deepEqual(us.webSyncOutcome({ status: 200, json: { items: [] }, xCache: 'HIT' }), { ok: true, items: [], cached: true }, '沒有就不多這個鍵');

  // 號碼牌：交件當場結束的 noInline 在回應最外層；取件的在那一張的結果物件裡
  const run = async (replies) => {
    const timers = [];
    const transport = us.createTicketTransport({
      request: (p, body, timeoutMs, cb) => { const r = replies.shift(); setImmediate(() => cb(r(p, body))); return { abort() {} }; },
      setTimer: (fn, ms) => { timers.push(fn); return timers.length; },
      clearTimer: () => {},
      submitPath: us.WEB_SUBMIT_PATH, pollPath: us.WEB_POLL_PATH, resultField: us.WEB_RESULT_FIELD,
    });
    const sender = us.createWebSender({ transport, request: () => { throw new Error('不該走同步'); } });
    return sender.send({ items: [{ id: 'p1', text: 'x', units: 2 }], targetLang: 'zh-TW' }, { urgent: false }).promise;
  };
  const T = 'a'.repeat(24);
  assert.deepEqual(await run([() => ({ status: 200, json: { status: 'done', items: [{ id: 'p1', text: 'x', fallback: true }], noInline: true }, xCache: 'MISS' })]),
    { items: [{ id: 'p1', text: 'x', fallback: true }], cached: false, via: 'ticket', noInline: true });
  assert.deepEqual(await run([
    () => ({ status: 202, json: { status: 'pending', ticket: T, pollWaitMs: 1000 } }),
    () => ({ status: 200, json: { results: [{ ticket: T, status: 'done', items: [{ id: 'p1', text: 'x', fallback: true }], cached: false, noInline: true }] } }),
  ]), { items: [{ id: 'p1', text: 'x', fallback: true }], cached: false, via: 'ticket', noInline: true });
  assert.deepEqual(await run([() => ({ status: 200, json: { status: 'done', items: [{ id: 'p1', text: 'X', inline: true }] }, xCache: 'HIT' })]),
    { items: [{ id: 'p1', text: 'X', inline: true }], cached: true, via: 'ticket' }, '沒有 noInline 時結果的形狀和以前一樣');
});

test('設定檢視：webpage.inlineReorder 預設開、明確關著才是 false；快照帶這個欄位（讀回一致）', () => {
  assert.equal(us.webSettingsView(null).webpage.inlineReorder, true);
  assert.equal(us.webSettingsView({ webpage: { inlineReorder: false } }).webpage.inlineReorder, false);
  assert.equal(us.webSettingsView({ webpage: { inlineReorder: 'no' } }).webpage.inlineReorder, true);
  const s = { webpage: { inlineReorder: false } };
  assert.equal(us.settingsCacheFrom(s).webpage.inlineReorder, false);
  assert.equal(us.settingsCacheView(us.settingsCacheFrom(s)).webpage.inlineReorder, false);
});

test('webInlineDecode（Codex 審 diff）：keep 標成原樣的單位（程式碼等）一律用原文，模型改寫了也不採用；沒標的照譯文', () => {
  const src = `Call ${MK(1, 'getValue()')} from the ${MK(2, 'settings page')} or the ${MK(3, 'docs')}.`;
  const out = `從${MK(2, '設定頁')}或${MK(3, '文件')}呼叫${MK(1, '取得值()')}。`;
  // 0.15.39：改寫成別的字、找不到原文 → 整段不合格（分不出是改寫還是吞了旁邊的字）；原樣寫回來的才用
  assert.equal(us.webInlineDecode(out, src, false, [true, false, false]), null);
  const kept = us.webInlineDecode(out.replace('取得值()', 'getValue ()'), src, false, [true, false, false]);
  assert.deepEqual(kept.units, ['getValue()', '設定頁', '文件']);
  assert.ok(kept.text.includes('getValue()'), '整段譯文（雙語模式用）是原樣的識別字');
  assert.deepEqual(us.webInlineDecode(out, src, false).units, ['取得值()', '設定頁', '文件'], '沒給 keep：照譯文（原行為）');
  assert.deepEqual(us.webInlineDecode(out, src, false, []).units, ['取得值()', '設定頁', '文件']);
});

test('0.15.38 webInlineDecode：原樣單位的標記裡被模型寫進旁邊的字 → 含原文：多的字移到標記外、一個字都不丟；找不到原文又寫了別的字：整段不合格（0.15.39 起改寫也算）', () => {
  const textOf = (d) => d.flow.map((x) => (x.s !== undefined ? x.s : `<${d.units[x.u]}>`)).join('');
  // 程式碼（keep）：後面的字被包進來
  const s1 = `The ${MK(1, 'fetch()')} function will reject the promise on some errors.`;
  const d1 = us.webInlineDecode(`${MK(1, 'fetch() 函式在某些錯誤時會拒絕')}`, s1, false, [true]);
  assert.equal(textOf(d1), '<fetch()> 函式在某些錯誤時會拒絕');
  // 前後都有
  const d2 = us.webInlineDecode(`${MK(1, '像 404 之類的錯誤狀態')}不會被拒絕。`, `Statuses like ${MK(1, '404')} are not rejected.`, false);
  assert.equal(textOf(d2), '像 <404> 之類的錯誤狀態不會被拒絕。');
  // 引用編號：後半句被包進來
  const d3 = us.webInlineDecode(`它很快。${MK(1, '[27] 然後它掉了下來。')}`, `It was fast.${MK(1, '[27]')} Then it fell down.`, false);
  assert.equal(textOf(d3), '它很快。<[27]> 然後它掉了下來。');
  // 不含原文、長得多 → 不合格（走舊格式）
  assert.equal(us.webInlineDecode(`${MK(1, '將其作為正文選項傳遞')}：`, `Pass it as the ${MK(1, 'body')} option:`, false, [true]), null);
  assert.ok(us.webInlineSwallowed('body', '將其作為正文選項傳遞'));
  // 0.15.39（Codex 審 diff）：改寫成別的字也不合格——長度分不出改寫和吞字（識別字越長能吞的字越多）
  assert.equal(us.webInlineDecode(`把它當作${MK(1, '正文')}選項傳入：`, `Pass it as the ${MK(1, 'body')} option:`, false, [true]), null);
  assert.equal(us.webInlineDecode(`繼續之前，${MK(1, '取得使用者設定並呼叫它')}。`, `Call ${MK(1, 'getUserConfiguration()')} before continuing.`, false, [true]), null);
  // 只差空白、只有標點／數字的改寫照收
  const d5 = us.webInlineDecode(`繼續之前先呼叫 ${MK(1, 'fetch ()')}。`, `Call ${MK(1, 'fetch()')} before continuing.`, false, [true]);
  assert.equal(textOf(d5), '繼續之前先呼叫 <fetch()>。');
  assert.ok(!us.webInlineSwallowed('[27]', '〔27〕') && !us.webInlineSwallowed('fetch()', 'fetch ()') && !us.webInlineSwallowed('a-b/c', 'a-b/c'));
  // 原文和輸出都是一對括號包著的短標記：改寫的是標記自己，照收（[note 1] → [註 1]）；括號外還有字、括號裡有句尾標點、原文不是括號標記的都不算
  assert.ok(!us.webInlineSwallowed('[note 1]', '[註 1]') && !us.webInlineSwallowed('[17]', '〔十七〕'));
  assert.ok(us.webInlineSwallowed('[17]', '〔十七〕然後它掉了') && us.webInlineSwallowed('[17]', '〔它掉了。十七〕') && us.webInlineSwallowed('getUser()', '（取得使用者）'));
  const d7 = us.webInlineDecode(`它很快。${MK(1, '[註 1]')}`, `It was fast.${MK(1, '[note 1]')}`, false, [true]);
  assert.equal(textOf(d7), '它很快。<[note 1]>');
  // 可翻單位（沒標 keep、有字母）不受影響
  const d6 = us.webInlineDecode(`閱讀${MK(1, '這份很長很長很長的指南文件')}。`, `Read ${MK(1, 'it')} now please today ok.`, false);
  assert.deepEqual(d6.units, ['這份很長很長很長的指南文件']);
});
