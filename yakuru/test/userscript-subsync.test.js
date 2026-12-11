'use strict';
// Prime Video 雙語字幕：自動對齊、廣告狀態、狀態標籤、手動微調（Alt＋逗號／句點）的純函式（plans/imt-lite-subtitle-sync.md 步驟 1–4、修訂 1–8）。
// 流程（假 DOM）在 userscript-browser.test.js 的「0.14.3」段。
const test = require('node:test');
const assert = require('node:assert/strict');

const us = require('../userscript/translate.user.js');

// 40 句：第 i 句在 10+4i 秒開始、長 2 秒，文字「台詞i」；第 5、20 句是重複台詞「はい」
function cues40() {
  const out = [];
  for (let i = 0; i < 40; i++) {
    const text = i === 5 || i === 20 ? 'は い' : `台詞${i}`;
    out.push({ id: `c${i + 1}`, begin: (10 + 4 * i) * 1000, end: (12 + 4 * i) * 1000, text });
  }
  return out;
}
const IDX = us.buildCueIndex(cues40());
let lookupCache = null;
const lookup = () => lookupCache || (lookupCache = us.buildTextLookup(IDX));
const cand = (i, rawMs) => us.alignCandidates(lookup(), IDX, `台詞${i}`, rawMs, 0);
const at = (i, shiftMs, lagMs = 0) => (10 + 4 * i) * 1000 + shiftMs + lagMs;

test('修訂2 文字比對：去掉所有空白（含換行、全形空白）後相等才算；重複台詞每個位置都是候選，偏移＝播放時間 − 該句開始', () => {
  assert.equal(us.normCaptionText(' 台詞\n１　 '), '台詞１');
  assert.deepEqual(cand(3, at(3, 165000, 300)), [{ idx: 3, off: 165300 }]);
  assert.deepEqual(us.alignCandidates(lookup(), IDX, '台詞 3', at(3, 0), 0), [{ idx: 3, off: 0 }], '原生字幕多了空白也對得上');
  const rep = us.alignCandidates(lookup(), IDX, 'はい', at(20, 0), 0);
  assert.deepEqual(rep.map((c) => c.idx).sort((a, b) => a - b), [5, 20]);
  assert.deepEqual(us.alignCandidates(lookup(), IDX, '廣告的台詞', 99000, 0), [], '對不到的字幕沒有候選');
  assert.deepEqual(us.alignCandidates(lookup(), IDX, '', 99000, 0), []);
});

test('修訂2 確認門檻：順序一致的連續 3 句、偏移彼此差 ≤ ALIGN_AGREE_MS 才確認；採三筆的最小值（原生字幕只會比台詞晚出現）', () => {
  assert.equal(us.ALIGN_CONFIRM_N, 3);
  assert.ok(us.ALIGN_AGREE_MS >= 1000, '真機原生字幕晚 0.2–0.95 秒出現，容許差要涵蓋');
  const s = (i, lag) => ({ cands: cand(i, at(i, 165000, lag)) });
  assert.equal(us.alignConfirm([s(1, 300), s(2, 700)]), null, '只有 2 句不確認');
  assert.deepEqual(us.alignConfirm([s(1, 300), s(2, 700), s(3, 950)]).off, 165300);
  // 順序不一致（第 3 筆的句子比前面早）→ 不確認
  assert.equal(us.alignConfirm([s(2, 300), s(3, 300), { cands: cand(1, at(3, 165000, 300)) }]), null);
  // 偏移差太大（其中一筆是誤配）→ 不確認
  assert.equal(us.alignConfirm([s(1, 300), { cands: cand(2, at(2, 175000)) }, s(3, 300)]), null);
});

test('修訂2 重複台詞：靠「三句順序一致且偏移一致」選出正確位置，不靠離目前偏移近', () => {
  // 偏移 +165 秒；第 2 筆是重複台詞「はい」（第 5、20 句），只有第 5 句和前後兩句一致
  const a = { cands: cand(4, at(4, 165000, 200)) };
  const b = { cands: us.alignCandidates(lookup(), IDX, 'はい', at(5, 165000, 400), 0) };
  const c = { cands: cand(6, at(6, 165000, 300)) };
  assert.equal(b.cands.length, 2);
  assert.deepEqual(us.alignConfirm([a, b, c]).off, 165200);
});

test('重複的一串台詞（同樣三句在兩處）：有一組和目前偏移一致就不換；都不一致就先不採用，等分得出來的樣本', () => {
  // A/B/C 在 0/4/8 秒，60/64/68 秒又出現一次；之後是不重複的 D/E/F
  const cues = [];
  ['A', 'B', 'C'].forEach((t, i) => cues.push({ id: `p${i}`, begin: i * 4000, end: i * 4000 + 2000, text: t }));
  ['A', 'B', 'C'].forEach((t, i) => cues.push({ id: `q${i}`, begin: 60000 + i * 4000, end: 62000 + i * 4000, text: t }));
  ['D', 'E', 'F'].forEach((t, i) => cues.push({ id: `r${i}`, begin: 72000 + i * 4000, end: 74000 + i * 4000, text: t }));
  const idx = us.buildCueIndex(cues);
  const lk = us.buildTextLookup(idx);
  const c = (t, rawMs) => us.alignCandidates(lk, idx, t, rawMs, 0);
  // 沒有廣告（偏移 0）：第二次的 A/B/C 晚 0.2 秒出現 → 維持原樣，不跳到 +60 秒
  let st = { samples: [], autoMs: null };
  st = us.alignStep(st, c('A', 60200)); st = us.alignStep(st, c('B', 64200)); st = us.alignStep(st, c('C', 68200));
  assert.equal(st.autoMs, null, '和目前偏移一致的那一組存在 → 不換');
  assert.equal(st.changed, false);
  assert.equal(st.confirmed, true);
  // 目前偏移 0、兩組（+30.2 秒、−29.8 秒）都不一致 → 分不出來，先不採用
  st = { samples: [], autoMs: null };
  st = us.alignStep(st, c('A', 30200)); st = us.alignStep(st, c('B', 34200)); st = us.alignStep(st, c('C', 38200));
  assert.equal(st.autoMs, null, '兩處都說得通 → 不採用');
  assert.equal(st.changed, false);
  assert.equal(st.confirmed, false);
  assert.equal(us.alignConfirm(st.samples), null);
  // 接著不重複的 D（實際偏移 −29.8 秒）：B/C/D 只剩第二處那一組說得通 → 確認
  st = us.alignStep(st, c('D', 42200));
  assert.equal(st.autoMs, -29800);
  assert.equal(st.why, 'confirm');
  st = us.alignStep(st, c('E', 46200)); st = us.alignStep(st, c('F', 50200));
  assert.equal(st.autoMs, -29800);
  assert.equal(st.changed, false);
});

test('修訂2 alignStep：大變化（> 1 秒）要 3 句確認才採用、可接受 +165 秒；同一群樣本的下緣差 ≥ 250 毫秒才微調；沒有廣告的片維持 0', () => {
  let st = { samples: [], autoMs: null };
  const feed = (i, shift, lag) => { st = us.alignStep(st, cand(i, at(i, shift, lag))); return st; };
  // 沒有廣告：樣本落在 0.2–0.95 秒 → 下緣 0.2 秒、和 0 差不到 250 毫秒 → 不動，但算已確認
  feed(1, 0, 700); feed(2, 0, 450);
  assert.equal(st.changed, false);
  assert.equal(st.confirmed, false, '還沒 3 句');
  feed(3, 0, 200);
  assert.equal(st.autoMs, null);
  assert.equal(st.changed, false);
  assert.equal(st.confirmed, true);
  // 廣告後 +165 秒：第 1、2 句不採用，第 3 句才確認
  feed(10, 165000, 500);
  assert.equal(st.autoMs, null);
  feed(11, 165000, 900);
  assert.equal(st.autoMs, null, '2 句不採用');
  feed(12, 165000, 300);
  assert.equal(st.changed, true);
  assert.equal(st.why, 'confirm');
  assert.equal(st.autoMs, 165300);
  // 之後同一群樣本的下緣更低（晚 0.05 秒那句）→ 微調到 165050
  feed(13, 165000, 600); feed(14, 165000, 50);
  assert.equal(st.changed, true);
  assert.equal(st.why, 'refine');
  assert.equal(st.autoMs, 165050);
  // 單一誤配（差 30 秒）不改偏移
  feed(15, 195000, 0);
  assert.equal(st.autoMs, 165050);
  assert.equal(st.changed, false);
  assert.ok(st.samples.length <= us.ALIGN_WINDOW);
});

test('修訂2 微調只往下（原生字幕只會晚出現）：沒有廣告的片樣本 0.7／0.45／0.3 秒 → 維持 0；確認後最低那筆滑出視窗也不往上調；重複台詞的樣本不拿來微調', () => {
  let st = { samples: [], autoMs: null };
  const feed = (i, shift, lag) => { st = us.alignStep(st, cand(i, at(i, shift, lag))); return st; };
  feed(1, 0, 700); feed(2, 0, 450); feed(3, 0, 300);
  assert.equal(st.autoMs, null, '樣本都比台詞晚，下緣 0.3 秒不代表偏移');
  assert.equal(st.confirmed, true);
  for (let i = 4; i < 12; i++) feed(i, 0, 600 + (i % 3) * 100);
  assert.equal(st.autoMs, null);
  // 廣告後 +112 秒：確認時取最小值 112.3；之後 8 句都晚 0.6–0.8 秒（112.3 那筆滑出視窗）→ 不往上調
  feed(12, 112000, 300); feed(13, 112000, 900); feed(14, 112000, 700);
  assert.equal(st.autoMs, 112300);
  for (let i = 15; i < 25; i++) feed(i, 112000, 600 + (i % 3) * 100);
  assert.equal(st.autoMs, 112300);
  // 重複台詞（第 20 句「はい」）比目前低 0.29 秒（其實是第 5 句那個位置的鄰近值也一樣）→ 有多個候選，不拿來微調
  st = us.alignStep(st, us.alignCandidates(lookup(), IDX, 'はい', at(20, 112000, 10), 0));
  for (let i = 21; i < 23; i++) feed(i, 112000, 700);
  assert.equal(st.autoMs, 112300);
});

test('修訂5 識別：作品鍵用網址的 detail／dp ID；字幕軌用字幕檔網址的路徑（不含主機、查詢字串與簽名）；沒有 ID 就回空字串（只存在這次）', () => {
  assert.equal(us.workIdOf('/detail/0J0SQMKFG51K9S3UTU9SDEMT7D'), '0J0SQMKFG51K9S3UTU9SDEMT7D');
  assert.equal(us.workIdOf('/detail/0J0SQMKFG51K9S3UTU9SDEMT7D/ref=atv_hm'), '0J0SQMKFG51K9S3UTU9SDEMT7D');
  assert.equal(us.workIdOf('/gp/video/detail/B0GHXMZVLZ/'), 'B0GHXMZVLZ');
  assert.equal(us.workIdOf('/region/fe/dp/B0GHXMZVLZ'), 'B0GHXMZVLZ');
  for (const p of ['/', '/storefront', '/detail/', '/detail/xyz', '', null, undefined]) assert.equal(us.workIdOf(p), '', String(p));
  const k1 = us.offsetKeyOf('W1234567890', 'https://cf-timedtext.aux.pv-cdn.net/b237/906d/x/79de8bf5.ttml2?sig=AAA');
  assert.match(k1, /^W1234567890\|[0-9a-f]{8}$/);
  assert.equal(us.offsetKeyOf('W1234567890', 'https://other-cdn.example/b237/906d/x/79de8bf5.ttml2?sig=BBB'), k1, '換 CDN 主機、換簽名仍是同一條字幕軌');
  assert.notEqual(us.offsetKeyOf('W1234567890', 'https://cf-timedtext.aux.pv-cdn.net/b237/906d/x/other.ttml2'), k1, '同語言的另一條字幕軌分開');
  assert.notEqual(us.offsetKeyOf('W0000000000', 'https://cf-timedtext.aux.pv-cdn.net/b237/906d/x/79de8bf5.ttml2'), k1, '換作品分開');
  assert.ok(!k1.includes('79de8bf5'), '只存雜湊');
  assert.equal(us.offsetKeyOf('', 'https://h/x.ttml2'), '');
  assert.equal(us.offsetKeyOf('W1234567890', ''), '');
});

test('步驟4 逐作品儲存：讀寫 GM 的 subOffsets（JSON）；壞資料當成沒有；超過上限丟最舊的', () => {
  assert.equal(us.OFFSET_STORE_KEY, 'subOffsets');
  assert.equal(us.readStoredOffset(undefined, 'a|1'), null);
  assert.equal(us.readStoredOffset('{oops', 'a|1'), null);
  assert.equal(us.readStoredOffset(JSON.stringify({ 'a|1': { ms: 'x', at: 1 } }), 'a|1'), null);
  assert.equal(us.readStoredOffset(JSON.stringify({ 'a|1': { ms: 20000, at: 1 } }), 'a|1'), null, '超出 ±10 秒的不收');
  let raw = us.writeStoredOffset(undefined, 'a|1', -1500, 100);
  assert.equal(us.readStoredOffset(raw, 'a|1'), -1500);
  raw = us.writeStoredOffset(raw, 'b|2', 500, 200);
  assert.equal(us.readStoredOffset(raw, 'a|1'), -1500);
  assert.equal(us.readStoredOffset(raw, 'b|2'), 500);
  for (let i = 0; i < us.OFFSET_STORE_MAX + 5; i++) raw = us.writeStoredOffset(raw, `k|${i}`, 0, 1000 + i);
  const obj = JSON.parse(raw);
  assert.equal(Object.keys(obj).length, us.OFFSET_STORE_MAX);
  assert.equal(us.readStoredOffset(raw, 'a|1'), null, '最舊的被丟掉');
  assert.equal(us.readStoredOffset(raw, `k|${us.OFFSET_STORE_MAX + 4}`), 0);
});

test('步驟4 手動微調：每次 0.5 秒、範圍 ±10 秒（到頂回 clamped）；顯示用秒、帶正負號', () => {
  assert.equal(us.MANUAL_STEP_MS, 500);
  assert.equal(us.MANUAL_MAX_MS, 10000);
  assert.deepEqual(us.stepManualOffset(0, -1), { ms: -500, clamped: false });
  assert.deepEqual(us.stepManualOffset(2000, 1), { ms: 2500, clamped: false });
  assert.deepEqual(us.stepManualOffset(9800, 1), { ms: 10000, clamped: false });
  assert.deepEqual(us.stepManualOffset(10000, 1), { ms: 10000, clamped: true });
  assert.deepEqual(us.stepManualOffset(-10000, -1), { ms: -10000, clamped: true });
  assert.equal(us.formatOffsetSec(0), '0');
  assert.equal(us.formatOffsetSec(1500), '+1.5');
  assert.equal(us.formatOffsetSec(-1500), '−1.5');
  assert.equal(us.formatOffsetSec(-10000), '−10.0');
});

test('修訂5 快捷鍵判斷：Alt＋逗號提早、Alt＋句點延後，用實體鍵（e.code）認、Shift 有沒有按都算；沒按 Alt（單按 < >）、帶 Ctrl／Meta、可編輯元素、輸入法選字（isComposing／keyCode 229）都略過', () => {
  const ev = (o) => ({ key: ',', code: 'Comma', altKey: true, ctrlKey: false, metaKey: false, shiftKey: false, isComposing: false, keyCode: 188, ...o });
  const PERIOD = { key: '.', code: 'Period', keyCode: 190 };
  assert.equal(us.offsetKeyAction(ev({}), false), 'earlier');
  assert.equal(us.offsetKeyAction(ev(PERIOD), false), 'later');
  assert.equal(us.offsetKeyAction(ev({ key: '<', shiftKey: true }), false), 'earlier', 'Alt＋Shift＋逗號也算');
  assert.equal(us.offsetKeyAction(ev({ ...PERIOD, key: '>', shiftKey: true }), false), 'later', 'Alt＋Shift＋句點也算');
  assert.equal(us.offsetKeyAction(ev({ key: '≤' }), false), 'earlier', '看實體鍵，不看字元');
  // 沒按 Alt：單按 < > , . 都不歸我們（< > 留給播放器調播放速度）
  for (const o of [{ key: '<', shiftKey: true }, { ...PERIOD, key: '>', shiftKey: true }, {}, PERIOD]) {
    assert.equal(us.offsetKeyAction(ev({ ...o, altKey: false }), false), null, `沒按 Alt：${o.key || ','}`);
  }
  assert.equal(us.offsetKeyAction(ev({ key: 'a', code: 'KeyA', keyCode: 65 }), false), null, '別的鍵');
  assert.equal(us.offsetKeyAction(ev({ code: '' }), false), null, '沒有 code 就不認（不退回看字元）');
  assert.equal(us.offsetKeyAction(ev({ code: undefined }), false), null);
  assert.equal(us.offsetKeyAction(ev({}), true), null, '游標在輸入框');
  assert.equal(us.offsetKeyAction(ev({ isComposing: true }), false), null);
  assert.equal(us.offsetKeyAction(ev({ keyCode: 229 }), false), null);
  for (const m of ['ctrlKey', 'metaKey']) assert.equal(us.offsetKeyAction(ev({ [m]: true }), false), null, `${m}（AltGr 是 Ctrl＋Alt）`);
  assert.equal(us.offsetKeyAction(null, false), null);
});

test('步驟3／修訂7、8 狀態標籤：固定優先順序；目前位置可顯示且沒有其他狀態時收起（不做「翻譯完成」計時）', () => {
  const base = { dead: false, playerOpen: true, feature: 'on', settingsIssue: null, ad: false, hasTrack: true, unreadable: false,
    skippedLang: false, skipNoticeDone: false, native: 'on', stopKey: null, currentReady: false, schedState: 'translating',
    done: 3, total: 12, seeked: false, aligning: false };
  const L = (p) => us.statusLabel({ ...base, ...p });
  assert.equal(L({ playerOpen: false }), null);
  assert.equal(L({ dead: true }), null);
  assert.equal(L({ feature: 'off' }), null, '使用者關了翻譯');
  assert.deepEqual(L({ feature: 'unknown' }), { key: 'loadingSettings' });
  assert.deepEqual(L({ feature: 'unknown', settingsIssue: 'notPaired' }), { key: 'notPaired' }, '錯誤沿用現有文字');
  assert.deepEqual(L({ ad: true, hasTrack: false }), { key: 'adPlaying' });
  assert.deepEqual(L({ hasTrack: false }), { key: 'waitingSubtitles' });
  assert.deepEqual(L({ unreadable: true }), { key: 'unreadable' });
  assert.deepEqual(L({ skippedLang: true }), { key: 'alreadyTarget' });
  assert.equal(L({ skippedLang: true, skipNoticeDone: true }), null);
  assert.deepEqual(L({ native: 'off' }), { key: 'needSubtitles' });
  assert.deepEqual(L({ stopKey: 'serverDown', currentReady: true }), { key: 'serverDown' });
  assert.deepEqual(L({}), { key: 'translating', params: { done: 3, total: 12 } });
  assert.deepEqual(L({ seeked: true }), { key: 'translatingHere' }, '跳到還沒翻好的位置');
  assert.equal(L({ currentReady: true }), null, '目前位置好了就收起（其他段還在翻也一樣）');
  assert.deepEqual(L({ currentReady: true, aligning: true }), { key: 'aligning' });
  assert.deepEqual(L({ schedState: 'partial' }), { key: 'partialFailed' });
  for (const s of ['idle', 'none', 'stopped']) assert.deepEqual(L({ schedState: s }), { key: 'preparing' }, s);
});

test('修訂1 overlayDecision：廣告中不顯示（原因 ad）；沒有廣告標記時照舊', () => {
  const ok = { dead: false, feature: 'on', playerOpen: true, hasCues: true, skipped: false, native: 'on', schedState: 'translating', hasAnyTranslation: false, hostReady: true };
  assert.deepEqual(us.overlayDecision({ ...ok, ad: true }), { show: false, reason: 'ad' });
  assert.deepEqual(us.overlayDecision({ ...ok, ad: false }), { show: true, reason: 'active' });
  assert.deepEqual(us.overlayDecision(ok), { show: true, reason: 'active' });
});

test('廣告後暫定偏移 overlayDecision：alignHold（偏移不可信）→ 不顯示、原因 align-unconfirmed；廣告優先；沒給或 false 照舊', () => {
  const ok = { dead: false, feature: 'on', playerOpen: true, hasCues: true, skipped: false, native: 'on', schedState: 'translating', hasAnyTranslation: false, hostReady: true };
  assert.deepEqual(us.overlayDecision({ ...ok, alignHold: true }), { show: false, reason: 'align-unconfirmed' });
  assert.deepEqual(us.overlayDecision({ ...ok, alignHold: true, ad: true }), { show: false, reason: 'ad' });
  assert.deepEqual(us.overlayDecision({ ...ok, alignHold: false }), { show: true, reason: 'active' });
  assert.deepEqual(us.overlayDecision({ ...ok, alignHold: true, hasCues: false }), { show: false, reason: 'no-subtitles' }, '沒有字幕的原因不被蓋掉');
});

test('廣告後暫定偏移 adProvisionalOffset：舊偏移（沒有就 0）＋廣告長；untrusted 不串接；跳轉、長度不合理、超出範圍不採用', () => {
  const f = (p) => us.adProvisionalOffset({ startMs: 188000, endMs: 248000, baseAuto: 165300, baseState: 'confirmed', seeked: false, ...p });
  assert.deepEqual(f({}), { ok: true, autoMs: 225300, durMs: 60000, base: 'confirmed', reason: 'applied' });
  assert.deepEqual(f({ baseState: 'provisional' }), { ok: true, autoMs: 225300, durMs: 60000, base: 'provisional', reason: 'applied' }, '連播廣告：暫定接暫定');
  assert.deepEqual(f({ baseAuto: 0 }), { ok: true, autoMs: 60000, durMs: 60000, base: 'confirmed', reason: 'applied' }, '0 偏移確認過');
  // 片頭廣告（這支影片還沒有偏移）：從 0 起算（真機：播放時間把片頭廣告算進去）
  assert.deepEqual(f({ startMs: 374, endMs: 80244, baseState: 'none', baseAuto: 0 }), { ok: true, autoMs: 79870, durMs: 79870, base: 'none', reason: 'applied' });
  assert.equal(f({ baseState: 'none', baseAuto: null }).autoMs, 60000, 'none 不看 baseAuto');
  // 沒有基準：untrusted、壞的狀態、confirmed 卻沒有數字
  for (const p of [{ baseState: 'untrusted' }, { baseState: undefined }, { baseState: 'x' }, { baseAuto: null }, { baseAuto: NaN }, { baseAuto: '165300' }]) {
    assert.deepEqual(f(p), { ok: false, durMs: 60000, base: null, reason: 'no-baseline' }, JSON.stringify(p));
  }
  assert.deepEqual(f({ baseState: 'untrusted', seeked: true }), { ok: false, durMs: 60000, base: null, reason: 'no-baseline' }, '沒有基準先判（即使跳轉過）');
  assert.deepEqual(f({ seeked: true }), { ok: false, durMs: 60000, base: 'confirmed', reason: 'seeked' });
  assert.deepEqual(f({ baseState: 'none', seeked: true }), { ok: false, durMs: 60000, base: 'none', reason: 'seeked' }, 'base none 跳轉：不採用（呼叫端照舊行為、不藏譯文）');
  // 長度不合理
  assert.deepEqual(f({ endMs: 188000 }), { ok: false, durMs: 0, base: 'confirmed', reason: 'bad-duration' });
  assert.deepEqual(f({ endMs: 100000 }), { ok: false, durMs: -88000, base: 'confirmed', reason: 'bad-duration' });
  assert.deepEqual(f({ endMs: NaN }), { ok: false, durMs: null, base: 'confirmed', reason: 'bad-duration' });
  assert.deepEqual(f({ startMs: null }), { ok: false, durMs: null, base: 'confirmed', reason: 'bad-duration' });
  assert.equal(us.AD_PROVISIONAL_MAX_MS, 600000);
  assert.equal(f({ endMs: 188000 + us.AD_PROVISIONAL_MAX_MS }).ok, true, '剛好上限可以');
  assert.deepEqual(f({ endMs: 188001 + us.AD_PROVISIONAL_MAX_MS }), { ok: false, durMs: us.AD_PROVISIONAL_MAX_MS + 1, base: 'confirmed', reason: 'bad-duration' });
  assert.deepEqual(f({ baseState: 'none', endMs: 188001 + us.AD_PROVISIONAL_MAX_MS }).reason, 'bad-duration');
  // 超出偏移範圍（±4 小時）
  assert.deepEqual(f({ baseAuto: 4 * 3600 * 1000 - 30000 }), { ok: false, durMs: 60000, base: 'confirmed', reason: 'out-of-range' });
  assert.equal(f({ baseAuto: 4 * 3600 * 1000 - 60000 }).ok, true, '剛好上限可以');
  assert.deepEqual(us.adProvisionalOffset(null), { ok: false, durMs: null, base: null, reason: 'no-baseline' });
});

test('片中廣告跳轉後的錨 adAnchorWindow：[舊偏移 − 容差, 舊偏移＋廣告前後播放時間差＋容差]；沒有基準、長度不合理不建', () => {
  const A = us.ALIGN_AGREE_MS;
  assert.equal(A, 1200);
  assert.deepEqual(us.adAnchorWindow(165300, 121000), { base: 165300, lo: 165300 - A, hi: 165300 + 121000 + A });
  assert.deepEqual(us.adAnchorWindow(0, 60000), { base: 0, lo: -A, hi: 60000 + A }, '0 偏移確認過也可以');
  assert.deepEqual(us.adAnchorWindow(165300, us.AD_PROVISIONAL_MAX_MS), { base: 165300, lo: 165300 - A, hi: 165300 + us.AD_PROVISIONAL_MAX_MS + A }, '剛好上限可以');
  for (const [b, d] of [[165300, us.AD_PROVISIONAL_MAX_MS + 1], [165300, 0], [165300, -5000], [165300, NaN], [165300, null], [null, 60000], [NaN, 60000], ['165300', 60000], [undefined, 60000], [Infinity, 60000]]) {
    assert.equal(us.adAnchorWindow(b, d), null, JSON.stringify([b, d]));
  }
});

test('片中廣告跳轉後的錨 adAnchorPick：這句在整份字幕檔的候選全部落在窗口內且彼此一致才採用（回最小值）；有一處在窗口外、窗口內重複台詞不一致、沒有候選都不採用', () => {
  const A = us.ALIGN_AGREE_MS;
  const win = us.adAnchorWindow(165300, 121000);   // [164100, 287500]
  const c = (...offs) => offs.map((off, i) => ({ idx: 10 + i * 20, off }));
  assert.equal(us.adAnchorPick(c(278700), win), 278700);
  assert.equal(us.adAnchorPick(c(win.lo), win), win.lo, '下緣算在內');
  assert.equal(us.adAnchorPick(c(win.hi), win), win.hi, '上緣算在內');
  assert.equal(us.adAnchorPick(c(win.lo - 1), win), null, '窗口外（Prime 往回跳）');
  assert.equal(us.adAnchorPick(c(win.hi + 1), win), null);
  assert.equal(us.adAnchorPick(c(278700, 279900), win), 278700, '窗口內兩處、差剛好容差：取最小值');
  assert.equal(us.adAnchorPick(c(279900, 278700), win), 278700, '順序不影響');
  assert.equal(us.adAnchorPick(c(278700, 278700 + A + 1), win), null, '窗口內重複台詞分不出是哪一處');
  assert.equal(us.adAnchorPick(c(278700, 66700), win), null, '另一處在窗口外：不採用（可能那處才是對的）');
  assert.equal(us.adAnchorPick(c(66700, 278700), win), null);
  assert.equal(us.adAnchorPick([], win), null, '沒有候選');
  assert.equal(us.adAnchorPick(null, win), null);
  assert.equal(us.adAnchorPick(c(278700), null), null, '沒有窗口');
  // 候選被截掉（重複太多、或超出偏移範圍被丟）＝看不到整份字幕檔：不採用
  assert.equal(us.adAnchorPick(c(278700), win, 1), 278700, '整份字幕檔就這一處');
  assert.equal(us.adAnchorPick(c(278700), win, 2), null, '字幕檔裡還有一處沒列進候選');
  assert.equal(us.adAnchorPick([{ idx: 1, off: NaN }], win), null);
});

// 設定頁「影片字幕」分頁：時間區塊的說明三語都寫到 Alt＋逗號／句點兩組鍵（每次 0.5 秒、±10 秒），偏移欄位寫明是全域預設
function settingsTimeTexts(html) {
  const pick = (key) => (html.match(new RegExp(`"${key.replace('.', '\\.')}": "([^"]*)"`, 'g')) || []).map((s) => s.slice(s.indexOf(': "') + 3, -1));
  return { time: pick('sub.timeDesc'), offset: pick('sub.offsetDesc') };
}
test('步驟4 設定頁影片字幕分頁：「時間」說明三語都寫 Alt＋逗號提早、Alt＋句點延後、每次 0.5 秒、最多 ±10 秒，不再寫 < >；偏移欄位寫明是所有作品的預設', () => {
  const html = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'settings.html'), 'utf8');
  const { time, offset } = settingsTimeTexts(html);
  assert.equal(time.length, 3);
  assert.equal(offset.length, 3);
  const COMMA = /逗號|comma|カンマ/;
  const PERIOD = /句點|period|ピリオド/;
  for (const s of time) {
    assert.equal((s.match(/Alt/g) || []).length, 2, s);
    assert.ok(COMMA.test(s) && PERIOD.test(s), s);
    assert.ok(s.includes('（,）') || s.includes('(,)'), s);
    assert.ok(s.includes('（.）') || s.includes('(.)'), s);
    assert.ok(s.includes('0.5') && s.includes('±10'), s);
    assert.ok(!/[<>]/.test(s), `不再寫 < >：${s}`);
    // 方向不能寫反：逗號那一鍵配「提早」、句點那一鍵配「延後」
    assert.match(s, /(逗號|comma|カンマ)[^]*?(提早|earlier|早く)[^]*?(句點|period|ピリオド)[^]*?(延後|later|遅く)/, `方向：${s}`);
  }
  for (const s of offset) {
    assert.ok(s.includes('Alt') && COMMA.test(s) && PERIOD.test(s), s);
    assert.ok(!/[<>]/.test(s), `不再寫 < >：${s}`);
  }
});

test('步驟3、4 提示文字三語都有：狀態標籤與微調提示；語言名稱給「字幕已是…」用', () => {
  const keys = ['loadingSettings', 'waitingSubtitles', 'preparing', 'translatingHere', 'alreadyTarget', 'adPlaying', 'aligning',
    'offsetEarlier', 'offsetLater', 'offsetLimit', 'langZh', 'langEn', 'langJa', 'langKo'];
  for (const lang of ['zh-TW', 'en', 'ja']) for (const k of keys) assert.ok(us.MESSAGES[lang][k], `${lang}.${k}`);
  assert.equal(us.t('adPlaying', 'zh-TW'), '廣告中');
  assert.equal(us.t('offsetEarlier', 'zh-TW', { cur: '−1.5' }), '字幕提早 0.5 秒（目前 −1.5 秒）');
  assert.equal(us.t('alreadyTarget', 'zh-TW', { lang: us.t(us.langNameKey('zh-TW'), 'zh-TW') }), '字幕已是中文，不翻譯');
  assert.equal(us.langNameKey('ja'), 'langJa');
  assert.equal(us.langNameKey('zh-CN'), 'langZh');
  assert.equal(us.langNameKey('xx'), '');
});
