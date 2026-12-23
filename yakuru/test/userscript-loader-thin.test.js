'use strict';
// 載入器瘦身（plans/imt-lite-loader-thin.md）階段 1：不需要假 DOM 的部分——
// 框架啟動片段在乾淨環境可執行（計畫五之 1、3）、禁用名稱檢查（五之 2）、片段紀錄的驗證（validateFrameBoot）、
// 協定雙向相容（五之 9；對手是 0.15.18 的實際程式）、外殼範圍的雜湊與 SHELL_VERSION（五之 11）。
// 外殼在框架裡怎麼選、失敗怎麼收拾（五之 4–8、13）在 userscript-webpage-browser.test.js；
// host.configure、停用選單、設定頁提示（五之 10、12）在 userscript-browser.test.js。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');
const { shellRegions, shellHash } = require('../test-fixtures/shell-hash.js');

const SCRIPT = path.join(__dirname, '..', 'userscript', 'translate.user.js');
const SOURCE = fs.readFileSync(SCRIPT, 'utf8');
const us = require(SCRIPT);
// 改版前的實際腳本（git 取出的 0.15.18 原檔；握手程式還寫在安裝版那一層、訊息不帶 caps）
const OLD_SOURCE = fs.readFileSync(path.join(__dirname, '..', 'test-fixtures', 'translate-0.15.18.user.js'), 'utf8');

const SECRET = 'cd'.repeat(32);
const ORIGIN = 'http://127.0.0.1:9123';
const TOP_ORIGIN = 'https://shop.example';
const SID = 'ab'.repeat(16);
const NOW = 1750000000000;
const hmac = (key, text) => crypto.createHmac('sha256', key).update(text, 'utf8').digest('hex');

// ---------------------------------------------------------------------------
// 乾淨環境：只有假的 window／location／document 與 Date（語言內建的照常有）。片段只能透過 host 碰外面；
// 函式裡要是引用了腳本其他地方的名字，這裡直接 ReferenceError
// ---------------------------------------------------------------------------

// A126：origin＝框架自己的 location.origin；topOrigin＝最上層的 location.origin 讀得到時的值（'throw'＝跨網域：一讀就丟 SecurityError；
// 省略＝和以前一樣最上層沒有 location，讀了也是丟例外）；topSize＝最上層的視窗大小
function cleanRig({ size = { w: 300, h: 150 }, readyState = 'complete', ancestors = [TOP_ORIGIN], store = {}, realTop = null, origin, topOrigin, topSize = { w: 1200, h: 800 } } = {}) {
  const posted = [];
  const top = { postMessage: (data, to) => posted.push({ data: JSON.parse(JSON.stringify(data)), to }) };
  if (topOrigin === 'throw') {
    Object.defineProperty(top, 'location', { get() { throw new Error('SecurityError: cross-origin'); } });
  } else if (topOrigin !== undefined) {
    top.location = { origin: topOrigin };
    top.innerWidth = topSize.w;
    top.innerHeight = topSize.h;
  }
  const win = { top, innerWidth: size.w, innerHeight: size.h };
  const ctx = vm.createContext({
    window: win,
    location: { ancestorOrigins: ancestors, ...(origin === undefined ? {} : { origin }) },
    document: { readyState },
    Date: class extends Date { static now() { return NOW; } },
  });
  const regs = [];      // host.on 記下的 { target, type, fn, opts }
  const timers = new Map();
  let nextId = 1;
  const boots = [];
  const diags = [];
  const host = {
    realTop,
    boot: (frame) => boots.push(JSON.parse(JSON.stringify(frame))),
    safeGet: (key, def) => (key in store ? store[key] : def),
    diag: (name, data) => diags.push([name, data]),
    on: (target, type, fn, opts) => regs.push({ target, type, fn, opts }),
    timer: (fn, ms) => { const id = nextId++; timers.set(id, { fn, ms }); return id; },
    clearTimer: (id) => { timers.delete(id); },
  };
  const fire = (type, ev) => { for (const r of regs.filter((x) => x.type === type)) r.fn(ev); };
  const message = (data, source = top, origin = TOP_ORIGIN) => fire('message', { data, source, origin });
  const runTimers = () => { const list = [...timers.values()]; timers.clear(); for (const t of list) t.fn(); return list.length; };
  return { ctx, win, top, posted, regs, timers, boots, diags, host, store, fire, message, runTimers };
}

// 兩種跑法：片段（外殼的做法：new Function('host', 原始碼)，這裡在乾淨環境裡編）／內建退路（直接呼叫同一個函式）
const RUNNERS = {
  snippet: (rig) => vm.runInContext(`(function (host) {\n${us.frameBootSource()}\n})`, rig.ctx)(rig.host),
  builtin: (rig) => vm.runInContext(`(${us.frameBootMain.toString()})`, rig.ctx)(rig.host, vm.runInContext(`(${us.frameProto.toString()})`, rig.ctx)()),
};
const liveSession = (patch = {}) => JSON.stringify({ origin: TOP_ORIGIN, on: true, mode: 'dual', seq: 1, ts: NOW, ...patch });
const HELLO = { imtLite: 'frame-hello', v: 1, caps: ['caps', 'toggle'] };

for (const [mode, run] of Object.entries(RUNNERS)) {
  test(`框架啟動流程（${mode}）在乾淨環境可執行：啟動就打招呼、ping 再打一次、sid 對得上開著的紀錄才 boot（只一次）；事件與計時器全部經 host`, () => {
    const rig = cleanRig({ store: { [`webFrameSess:${SID}`]: liveSession() } });
    run(rig);
    assert.deepEqual(rig.posted, [{ data: HELLO, to: '*' }], '啟動就向最上層打招呼（內容沒有祕密，對象是 *）');
    assert.deepEqual(rig.regs.map((r) => [r.target === rig.win, r.type]), [[true, 'message'], [true, 'resize']], '已載入完：不等 load');
    assert.equal(rig.timers.size, 0);
    // ping → 再打一次招呼
    rig.message({ imtLite: 'frame-ping', v: 1 });
    assert.equal(rig.posted.length, 2);
    assert.deepEqual(rig.posted[1].data, HELLO);
    // sid：查不到紀錄的不啟動；紀錄開著、來源對得上才啟動
    rig.message({ imtLite: 'frame-sid', v: 1, sid: 'ff'.repeat(16), n: 1 });
    assert.deepEqual(rig.boots, []);
    rig.message({ imtLite: 'frame-sid', v: 1, sid: SID, n: 3 });
    assert.deepEqual(rig.boots, [{ sid: SID, n: 3, origin: TOP_ORIGIN, caps: [] }]);
    // 已啟動：同一個 sid 再來不重複 boot；ping 照樣回應
    rig.message({ imtLite: 'frame-sid', v: 1, sid: SID, n: 3 });
    assert.equal(rig.boots.length, 1);
    rig.message({ imtLite: 'frame-ping', v: 1 });
    assert.equal(rig.posted.length, 3);
    assert.deepEqual(rig.diags, []);
  });

  test(`框架啟動流程（${mode}）：紀錄關著／過期／來源不合、訊息來源和最外層祖先不合、格式不對的訊息都不啟動`, () => {
    const sid = (c) => c.repeat(32);
    const rig = cleanRig({
      store: {
        [`webFrameSess:${sid('a')}`]: liveSession({ on: false }),
        [`webFrameSess:${sid('b')}`]: liveSession({ ts: NOW - 121 * 1000 }),
        [`webFrameSess:${sid('c')}`]: liveSession({ origin: 'https://other.example' }),
        [`webFrameSess:${sid('d')}`]: liveSession(),
        [`webFrameSess:${sid('e')}`]: '{broken',
      },
    });
    run(rig);
    for (const s of ['a', 'b', 'c', 'e']) rig.message({ imtLite: 'frame-sid', v: 1, sid: sid(s), n: 1 });
    // 訊息的 origin 不是最外層祖先（ancestorOrigins 的最後一項）：不理——這個檢查用到一般的索引讀取，禁用名稱檢查不可以把它擋掉
    rig.message({ imtLite: 'frame-sid', v: 1, sid: sid('d'), n: 1 }, rig.top, 'https://evil.example');
    rig.message({ imtLite: 'frame-sid', v: 2, sid: sid('d'), n: 1 });
    rig.message({ imtLite: 'frame-sid', v: 1, sid: sid('d'), n: 7 });
    rig.message({ imtLite: 'frame-sid', sid: sid('d'), n: 1 });
    rig.message('frame-sid');
    rig.message(null);
    rig.fire('message', null);
    assert.deepEqual(rig.boots, []);
    rig.message({ imtLite: 'frame-sid', v: 1, sid: sid('d'), n: 6 });
    assert.deepEqual(rig.boots.map((b) => [b.sid, b.n, b.origin]), [[sid('d'), 6, TOP_ORIGIN]]);
    // 沒有 ancestorOrigins 的瀏覽器：用訊息的來源
    const plain = cleanRig({ ancestors: undefined, store: { [`webFrameSess:${SID}`]: liveSession() } });
    run(plain);
    plain.message({ imtLite: 'frame-sid', v: 1, sid: SID, n: 1 });
    assert.equal(plain.boots.length, 1);
  });

  test(`框架啟動流程（${mode}）realTop：訊息來源是沙箱看到的最上層、或外殼給的 host.realTop，兩種都接受；都不是就不理`, () => {
    const realTop = { postMessage() {} };
    const rig = cleanRig({ realTop, store: { [`webFrameSess:${SID}`]: liveSession() } });
    run(rig);
    const stranger = { postMessage() {} };
    rig.message({ imtLite: 'frame-ping', v: 1 }, stranger);
    rig.message({ imtLite: 'frame-ping', v: 1 }, null);
    rig.message({ imtLite: 'frame-sid', v: 1, sid: SID, n: 1 }, stranger);
    assert.equal(rig.posted.length, 1, '別的視窗送的 ping 不回');
    assert.deepEqual(rig.boots, [], '別的視窗送的 sid 不理');
    rig.message({ imtLite: 'frame-ping', v: 1 }, realTop);
    assert.equal(rig.posted.length, 2, 'host.realTop 送的算最上層');
    rig.message({ imtLite: 'frame-ping', v: 1 }, rig.top);
    assert.equal(rig.posted.length, 3, '沙箱的 window.top 送的也算');
    rig.message({ imtLite: 'frame-sid', v: 1, sid: SID, n: 2 }, realTop);
    assert.deepEqual(rig.boots.map((b) => b.n), [2]);
    // host.realTop 拿不到（null）：只認 window.top；來源是 null 的訊息不會因此被當成最上層
    const none = cleanRig({ realTop: null, store: { [`webFrameSess:${SID}`]: liveSession() } });
    run(none);
    none.message({ imtLite: 'frame-sid', v: 1, sid: SID, n: 1 }, null);
    none.fire('message', { data: { imtLite: 'frame-sid', v: 1, sid: SID, n: 1 }, source: undefined, origin: TOP_ORIGIN });
    assert.deepEqual(none.boots, []);
    none.message({ imtLite: 'frame-sid', v: 1, sid: SID, n: 1 }, none.top);
    assert.equal(none.boots.length, 1);
  });

  test(`框架啟動流程（${mode}）尺寸：太小先欠著、載入完與變大後各補打一次（連續 resize 只一次）；沒欠的 resize 不重送、還是太小的不排計時器`, () => {
    const rig = cleanRig({ size: { w: 0, h: 0 }, readyState: 'loading' });
    run(rig);
    assert.deepEqual(rig.posted, [], '太小：不打招呼');
    assert.deepEqual(rig.regs.map((r) => r.type), ['message', 'load', 'resize'], '還沒載入完：等 load 再打一次');
    assert.deepEqual(plain(rig.regs[1].opts), { once: true });
    rig.fire('load', {});
    assert.deepEqual(rig.posted, [], '載入完還是太小');
    rig.win.innerWidth = 39; rig.win.innerHeight = 400;
    rig.fire('resize', {});
    assert.equal(rig.timers.size, 0, '還是太小：不排計時器');
    rig.win.innerWidth = 300; rig.win.innerHeight = 150;
    rig.fire('resize', {});
    rig.fire('resize', {});
    assert.equal(rig.timers.size, 1, '連續 resize 只留一個計時器');
    assert.deepEqual([...rig.timers.values()].map((t) => t.ms), [250]);
    assert.equal(rig.runTimers(), 1);
    assert.equal(rig.posted.length, 1, '補打一次');
    rig.fire('resize', {});
    assert.equal(rig.timers.size, 0, '不欠了：resize 不重送');
    // 最上層來 ping 時剛好太小：欠著，變大補打
    rig.win.innerWidth = 0;
    rig.message({ imtLite: 'frame-ping', v: 1 });
    assert.equal(rig.posted.length, 1);
    rig.win.innerWidth = 300;
    rig.fire('resize', {});
    rig.runTimers();
    assert.equal(rig.posted.length, 2);
  });

  test(`框架啟動流程（${mode}）選配能力：收過最上層帶 caps 的訊息才知道它會什麼（交給 boot 的 caps）；沒帶的當只會基線，握手照樣完成`, () => {
    // 新版最上層：sid 帶 caps
    const fresh = cleanRig({ store: { [`webFrameSess:${SID}`]: liveSession() } });
    run(fresh);
    fresh.message({ imtLite: 'frame-sid', v: 1, sid: SID, n: 1, caps: ['caps', 'future-thing'] });
    assert.deepEqual(fresh.boots, [{ sid: SID, n: 1, origin: TOP_ORIGIN, caps: ['caps', 'future-thing'] }]);
    // 先收到帶 caps 的 ping、sid 本身沒帶：之前收過的照樣算數
    const viaPing = cleanRig({ store: { [`webFrameSess:${SID}`]: liveSession() } });
    run(viaPing);
    viaPing.message({ imtLite: 'frame-ping', v: 1, caps: ['caps'] });
    viaPing.message({ imtLite: 'frame-sid', v: 1, sid: SID, n: 1 });
    assert.deepEqual(viaPing.boots.map((b) => b.caps), [['caps']]);
    // 舊版最上層（不帶 caps）、caps 格式不對：都當只會基線，不影響啟動
    for (const caps of [undefined, 'caps', [1, 2], { caps: true }]) {
      const old = cleanRig({ store: { [`webFrameSess:${SID}`]: liveSession() } });
      run(old);
      old.message({ imtLite: 'frame-sid', v: 1, sid: SID, n: 1, ...(caps === undefined ? {} : { caps }) });
      assert.deepEqual(old.boots.map((b) => b.caps), [[]], JSON.stringify(caps));
    }
    // 別的視窗送來的 caps 不算數
    const spoof = cleanRig({ store: { [`webFrameSess:${SID}`]: liveSession() } });
    run(spoof);
    spoof.message({ imtLite: 'frame-ping', v: 1, caps: ['caps'] }, { postMessage() {} });
    spoof.message({ imtLite: 'frame-sid', v: 1, sid: SID, n: 1 });
    assert.deepEqual(spoof.boots.map((b) => b.caps), [[]]);
  });
}

// A126：同源大框架（和最上層同源、佔最上層視窗一半以上）不等 sid 就啟動，sid 交 FRAME_NULL_SID（舊版內層也收得下、只會待命）
const NULL_SID = '0'.repeat(32);
const LARGE_BOOT = { sid: NULL_SID, n: 1, origin: TOP_ORIGIN, large: true, caps: [] };
for (const [mode, run] of Object.entries(RUNNERS)) {
  test(`A126 框架啟動流程（${mode}）同源大框架：一開始就夠大 → 打完招呼直接啟動（沒有工作階段）；之後最上層的 sid、resize 都不再啟動第二次，ping 照樣回`, () => {
    const rig = cleanRig({ origin: TOP_ORIGIN, topOrigin: TOP_ORIGIN, size: { w: 1200, h: 800 }, store: { [`webFrameSess:${SID}`]: liveSession() } });
    run(rig);
    assert.deepEqual(rig.posted, [{ data: HELLO, to: '*' }], '照樣先打招呼（最上層正在翻就會回 sid，由內層接手跟著翻）');
    assert.deepEqual(rig.boots, [LARGE_BOOT]);
    assert.equal(rig.timers.size, 0);
    rig.message({ imtLite: 'frame-sid', v: 1, sid: SID, n: 2 });
    assert.equal(rig.boots.length, 1, '已啟動：最上層的 sid 由內層自己接（這裡不再啟動）');
    rig.fire('resize', {});
    assert.equal(rig.timers.size, 0, '已啟動、沒欠招呼：resize 不排計時器');
    rig.message({ imtLite: 'frame-ping', v: 1 });
    assert.equal(rig.posted.length, 2);
    assert.deepEqual(rig.diags, []);
    // 剛好一半也算；窄長的側欄（高度超過最上層）不算
    const half = cleanRig({ origin: TOP_ORIGIN, topOrigin: TOP_ORIGIN, size: { w: 600, h: 800 } });
    run(half);
    assert.deepEqual(half.boots, [LARGE_BOOT]);
    const rail = cleanRig({ origin: TOP_ORIGIN, topOrigin: TOP_ORIGIN, size: { w: 300, h: 5000 } });
    run(rail);
    assert.deepEqual(rail.boots, []);
  });

  test(`A126 框架啟動流程（${mode}）同源但還小：不啟動、不讀儲存；放大（resize，沿用 250ms 防抖）到一半以上才啟動；還不夠大只是計時器跑空`, () => {
    const store = {};
    const reads = [];
    const rig = cleanRig({ origin: TOP_ORIGIN, topOrigin: TOP_ORIGIN, size: { w: 300, h: 150 }, store });
    const get = rig.host.safeGet;
    rig.host.safeGet = (k, d) => { reads.push(k); return get(k, d); };
    run(rig);
    assert.deepEqual(rig.boots, []);
    assert.equal(rig.timers.size, 0);
    // fancybox 動畫：先放大到一點點，再放到滿
    rig.win.innerWidth = 500; rig.win.innerHeight = 400;
    rig.fire('resize', {});
    assert.equal(rig.timers.size, 1);
    assert.deepEqual([...rig.timers.values()].map((t) => t.ms), [250], '沿用既有的防抖（不另外新增時間常數）');
    rig.runTimers();
    assert.deepEqual(rig.boots, [], '500×400 還不到 1200×800 的一半');
    rig.win.innerWidth = 1100; rig.win.innerHeight = 700;
    rig.fire('resize', {});
    rig.fire('resize', {});
    assert.equal(rig.timers.size, 1, '連續 resize 只留一個計時器');
    rig.runTimers();
    assert.deepEqual(rig.boots, [LARGE_BOOT]);
    rig.fire('resize', {});
    assert.equal(rig.timers.size, 0, '已啟動：不再處理');
    assert.deepEqual(reads, [], '大框架啟動不讀 GM 儲存（設定、通行碼都留給內層照自己的規則讀）');
  });

  test(`A126 框架啟動流程（${mode}）還沒排版（0×0、載入中）：載入完量一次，夠大就啟動`, () => {
    const rig = cleanRig({ origin: TOP_ORIGIN, topOrigin: TOP_ORIGIN, size: { w: 0, h: 0 }, readyState: 'loading' });
    run(rig);
    assert.deepEqual(rig.boots, []);
    assert.deepEqual(rig.regs.map((r) => r.type), ['message', 'load', 'resize']);
    rig.win.innerWidth = 1200; rig.win.innerHeight = 800;
    rig.fire('load', {});
    assert.deepEqual(rig.boots, [LARGE_BOOT]);
    assert.equal(rig.posted.length, 1, '載入完補打招呼');
  });

  test(`A126 框架啟動流程（${mode}）跨網域、沙箱框架（origin 是 null）、讀不到最上層的：再大也不啟動、行為和以前一樣（沒欠招呼的 resize 不排計時器）`, () => {
    for (const opts of [
      { origin: 'https://ads.example', topOrigin: 'throw' },
      { origin: 'https://ads.example', topOrigin: TOP_ORIGIN },
      { origin: 'null', topOrigin: TOP_ORIGIN },
      { origin: TOP_ORIGIN, topOrigin: 'throw' },
      { origin: TOP_ORIGIN },
      {},
    ]) {
      const rig = cleanRig({ ...opts, size: { w: 1200, h: 800 } });
      run(rig);
      assert.deepEqual(rig.boots, [], JSON.stringify(opts));
      assert.equal(rig.posted.length, 1, '招呼照打');
      rig.win.innerWidth = 1300;
      rig.fire('resize', {});
      assert.equal(rig.timers.size, 0, `${JSON.stringify(opts)}：沒欠招呼的 resize 不排計時器`);
      assert.deepEqual(rig.diags, []);
    }
  });

  test(`A126 框架啟動流程（${mode}）沙箱裡的 window.top 讀不到、外殼給的 host.realTop 讀得到：照樣認得同源大框架`, () => {
    const realTop = { postMessage() {}, location: { origin: TOP_ORIGIN }, innerWidth: 1200, innerHeight: 800 };
    const rig = cleanRig({ origin: TOP_ORIGIN, topOrigin: 'throw', realTop, size: { w: 1200, h: 800 } });
    run(rig);
    assert.deepEqual(rig.boots, [LARGE_BOOT]);
  });
}

test('片段與內建退路是同一份程式：片段原始碼＝兩個函式的原始碼原樣接起來（正規表示式是字面值，照樣保留），大小在上限內', () => {
  const code = us.frameBootSource();
  assert.equal(code, `(${us.frameBootMain.toString()})(host, (${us.frameProto.toString()})())`);
  assert.ok(code.includes('/^[0-9a-f]{32}$/'), '正規表示式原樣在裡面（不是序列化成空物件）');
  assert.ok(Buffer.byteLength(code, 'utf8') < us.FRAME_BOOT_MAX_BYTES / 4, `片段 ${Buffer.byteLength(code, 'utf8')} 位元組`);
  assert.equal(us.FRAME_BOOT_MAX_BYTES, 64 * 1024);
  // 原始碼就是檔案裡那兩段（沒有經過轉換）
  assert.ok(SOURCE.includes(us.frameBootMain.toString()));
  assert.ok(SOURCE.includes(us.frameProto.toString()));
  // 腳本最上層用的就是 frameProto 的那一份（不另外寫一套）
  const proto = us.frameProto();
  for (const k of ['FRAME_MAX', 'FRAME_MIN_PX', 'FRAME_STALE_MS', 'FRAME_RESIZE_MS', 'FRAME_SESS_PREFIX']) assert.equal(us[k], proto[k], k);
  assert.deepEqual(us.FRAME_CAPS, proto.FRAME_CAPS);
  for (const k of ['frameMsg', 'frameMsgOf', 'frameSizeOk', 'frameTopOrigin', 'parseFrameSession', 'frameSessionLive', 'frameSessKey', 'isFrameSid', 'isFrameSlot', 'frameCapsOf', 'frameCapsHas']) {
    assert.equal(typeof proto[k], 'function', k);
    assert.equal(us[k].toString(), proto[k].toString(), `${k}：最上層解構取用的和片段裡的是同一份`);
  }
  assert.equal((SOURCE.match(/^function frameMsgOf\(|^  function frameMsgOf\(/gm) || []).length, 1, 'frameMsgOf 全檔只寫一次');
});

// ---------------------------------------------------------------------------
// 禁用名稱檢查（計畫二之 1）：片段是可信程式、不是沙箱；這個檢查只防手滑——事件與計時器要經 host，外殼才解除得乾淨
// ---------------------------------------------------------------------------

const BANNED = ['addEventListener', 'removeEventListener', 'setTimeout', 'setInterval', 'clearTimeout', 'clearInterval',
  'requestAnimationFrame', 'requestIdleCallback', 'MutationObserver', 'ResizeObserver', 'IntersectionObserver', 'onmessage', 'onload', 'onresize'];
const GLOBAL_BASES = new Set(['window', 'document', 'self', 'globalThis', 'top', 'parent', 'host']);
const NOT_A_BASE = new Set(['return', 'typeof', 'in', 'of', 'case', 'new', 'delete', 'void', 'throw', 'else', 'do', 'yield', 'await']);

// 把字串、樣板字串、註解、正規表示式的內容換成空白（長度不變），只留程式骨架，才分得出「成員存取的 [」和字串裡的 [
function skeleton(src) {
  let out = '';
  let prev = '';   // 上一個有意義的字元（判斷 / 是除號還是正規表示式的開頭）
  const n = src.length;
  let i = 0;
  const blankTo = (end) => { out += src.slice(i, end).replace(/[^\n]/g, ' '); i = end; };
  while (i < n) {
    const c = src[i];
    const d = src[i + 1];
    if (c === '/' && d === '/') { const e = src.indexOf('\n', i); blankTo(e < 0 ? n : e); continue; }
    if (c === '/' && d === '*') { const e = src.indexOf('*/', i + 2); blankTo(e < 0 ? n : e + 2); continue; }
    if (c === '\'' || c === '"' || c === '`') {
      let j = i + 1;
      let depth = 0;   // 樣板字串裡的 ${ … }
      while (j < n) {
        if (src[j] === '\\') { j += 2; continue; }
        if (c === '`' && src[j] === '$' && src[j + 1] === '{') { depth++; j += 2; continue; }
        if (c === '`' && src[j] === '}' && depth > 0) { depth--; j++; continue; }
        if (src[j] === c && depth === 0) break;
        j++;
      }
      out += c;
      i += 1;
      blankTo(Math.min(j, n));
      out += c;
      i += 1;
      prev = c;
      continue;
    }
    if (c === '/' && (prev === '' || '(,=:[!&|?{};+-*%<>~^'.includes(prev) || /(?:^|[^A-Za-z0-9_$])(?:return|typeof|case)\s*$/.test(out))) {
      let j = i + 1;
      let inClass = false;
      while (j < n && src[j] !== '\n') {
        if (src[j] === '\\') { j += 2; continue; }
        if (src[j] === '[') inClass = true;
        else if (src[j] === ']') inClass = false;
        else if (src[j] === '/' && !inClass) break;
        j++;
      }
      let k = j + 1;
      while (k < n && /[a-z]/.test(src[k])) k++;
      out += '/';
      i += 1;
      blankTo(j);
      out += '/';
      i += 1;
      blankTo(k);
      prev = '/';
      continue;
    }
    out += c;
    if (!/\s/.test(c)) prev = c;
    i++;
  }
  return out;
}

// 回違規清單。名稱：不論當識別字、.名稱、還是字串出現都算。計算式成員存取 x[expr] 只在兩種情況算：
// 緊接著呼叫（x[expr](…)），或 x 是 window／document／self／globalThis／top／parent／host；一般的索引讀取照常允許
function bannedUses(src) {
  const found = [];
  for (const name of BANNED) {
    if (new RegExp(`(?<![A-Za-z0-9_$])${name}(?![A-Za-z0-9_$])`).test(src)) found.push(`name:${name}`);
  }
  const code = skeleton(src);
  for (let i = 0; i < code.length; i++) {
    if (code[i] !== '[') continue;
    let p = i - 1;
    while (p >= 0 && /\s/.test(code[p])) p--;
    if (p >= 1 && code[p] === '.' && code[p - 1] === '?') {   // x?.[k]
      p -= 2;
      while (p >= 0 && /\s/.test(code[p])) p--;
    }
    if (p < 0) continue;
    let base;
    if (/[A-Za-z0-9_$]/.test(code[p])) {
      let s = p;
      while (s >= 0 && /[A-Za-z0-9_$]/.test(code[s])) s--;
      base = code.slice(s + 1, p + 1);
      if (NOT_A_BASE.has(base)) continue;   // return [ … ] 之類是陣列字面值
    } else if (')]\'"`'.includes(code[p])) {
      base = '(expr)';
    } else {
      continue;   // 陣列字面值、解構
    }
    let depth = 0;
    let j = i;
    for (; j < code.length; j++) {
      if (code[j] === '[') depth++;
      else if (code[j] === ']' && --depth === 0) break;
    }
    let k = j + 1;
    while (k < code.length && /\s/.test(code[k])) k++;
    const called = code[k] === '(' || code[k] === '`' || (code[k] === '?' && code[k + 1] === '.' && code[k + 2] === '(');
    if (called) found.push(`call:${base}[…]()`);
    else if (GLOBAL_BASES.has(base)) found.push(`global:${base}[…]`);
  }
  return found;
}

test('禁用名稱檢查：frameProto 與 frameBootMain 的原始碼沒有直接掛事件／計時器／觀察器的寫法（含註解裡的字），事件與計時器都經 host', () => {
  for (const fn of [us.frameProto, us.frameBootMain]) {
    assert.deepEqual(bannedUses(fn.toString()), [], fn.name);
  }
  assert.deepEqual(bannedUses(us.frameBootSource()), []);
  const main = us.frameBootMain.toString();
  assert.equal((main.match(/host\.on\(/g) || []).length, 3, '三個事件（message、load、resize）都經 host.on');
  assert.equal((main.match(/host\.timer\(/g) || []).length, 1);
  assert.equal((main.match(/host\.clearTimer\(/g) || []).length, 1);
  // 一般的索引讀取照常允許：最外層祖先的來源檢查原樣保留
  assert.ok(us.frameProto.toString().includes('ancestors[ancestors.length - 1]'));
});

test('禁用名稱檢查（反向）：各種繞過寫法都被擋；一般的索引讀取、陣列字面值、字串與正規表示式裡的方括號不誤判', () => {
  const blocked = [
    ["window.addEventListener('message', f);", 'name:addEventListener'],
    ["addEventListener('message', f);", 'name:addEventListener'],
    ["window['addEventListener']('message', f);", 'name:addEventListener'],
    ['window.removeEventListener("message", f);', 'name:removeEventListener'],
    ['const id = setTimeout(f, 10);', 'name:setTimeout'],
    ['window.setInterval(f, 10);', 'name:setInterval'],
    ['clearTimeout(id);', 'name:clearTimeout'],
    ['clearInterval(id);', 'name:clearInterval'],
    ['requestAnimationFrame(f);', 'name:requestAnimationFrame'],
    ['window.requestIdleCallback(f);', 'name:requestIdleCallback'],
    ['new MutationObserver(f).observe(document, {});', 'name:MutationObserver'],
    ['new ResizeObserver(f);', 'name:ResizeObserver'],
    ['new IntersectionObserver(f);', 'name:IntersectionObserver'],
    ['window.onmessage = f;', 'name:onmessage'],
    ['window.onload = f;', 'name:onload'],
    ["window['onresize'] = f;", 'name:onresize'],
    ['// 之後改用 setTimeout 也行', 'name:setTimeout'],   // 註解裡提到也算（避免照著註解寫）
    // 把名字拆開拼：對全域物件的計算式存取
    ["window['add' + 'EventListener']('message', f);", 'call:window[…]()'],
    ["const k = 'set' + 'Timeout'; const t = window[k];", 'global:window[…]'],
    ['const t = globalThis[k];', 'global:globalThis[…]'],
    ['const t = self[k];', 'global:self[…]'],
    ['const t = document[k];', 'global:document[…]'],
    ['const t = top[k];', 'global:top[…]'],
    ['const t = parent[k];', 'global:parent[…]'],
    ['const t = host[k];', 'global:host[…]'],
    ['const t = window?.[k];', 'global:window[…]'],
    ['const t = window [ k ];', 'global:window[…]'],
    // 換個名字再拼：緊接著呼叫的計算式存取
    ["const w = window; w['add' + 'EventListener']('message', f);", 'call:w[…]()'],
    ['w[k](f, 10);', 'call:w[…]()'],
    ['w[`set${"Time"}out`](f, 10);', 'call:w[…]()'],
    ['w?.[k]?.(f, 10);', 'call:w[…]()'],
    ['(0, eval)("x")[k](f);', 'call:(expr)[…]()'],
    ['list[0][k](f);', 'call:(expr)[…]()'],
  ];
  for (const [src, want] of blocked) assert.ok(bannedUses(`function x(host) { ${src} }`).includes(want), `${src} → ${want}`);
  const allowed = [
    'const last = ancestors[ancestors.length - 1];',
    'const c = v[i]; out.push(c);',
    "const list = ['a', 'b']; return [list, 1];",
    'const [a, b] = pair; const { x } = obj;',
    "const s = 'window[k]()'; const t = \"top['x']\";",
    'const re = /^[0-9a-f]{32}$/; const r2 = /[\\]\\[]+/.test(s) ? [1] : [2];',
    '// 註解裡的 window[k]() 不算（名字才算）',
    "host.on(window, 'message', fn); const id = host.timer(fn, 250); host.clearTimer(id);",
    'const n = a / b / c; const m = list[i] / 2;',
  ];
  for (const src of allowed) assert.deepEqual(bannedUses(`function x(host) { ${src} }`), [], src);
  // 這個檢查不是安全邊界：先取出來、晚一點才呼叫（const f = w[k]; f()）擋不到——片段本來就是驗過簽章的可信程式
});

// ---------------------------------------------------------------------------
// 片段紀錄 loader.frameBoot 的驗證（純函式）
// ---------------------------------------------------------------------------

function frameBootRecord(patch = {}, { secret = SECRET, sign = true } = {}) {
  const rec = { schema: 1, version: '0.15.41', code: us.frameBootSource(), origin: ORIGIN, savedAt: 1, ...patch };
  if (sign && rec.signature === undefined) rec.signature = hmac(secret, `${rec.version}\n${rec.code}`);
  return rec;
}
const check = (rec, opts = {}) => us.validateFrameBoot(typeof rec === 'string' ? rec : JSON.stringify(rec),
  { builtinVersion: '0.15.40', token: SECRET, origin: ORIGIN, maxBytes: us.FRAME_BOOT_MAX_BYTES, ...opts });

test('validateFrameBoot：簽章＝HMAC-SHA256(通行碼, 版本＋換行＋程式)；合法且比安裝版新才通過', () => {
  const rec = frameBootRecord();
  assert.equal(us.frameBootSignature(SECRET, rec.version, rec.code), rec.signature, '和 node:crypto 一致');
  assert.deepEqual(check(rec), { ok: true, version: '0.15.41', code: rec.code, signature: rec.signature });
  // 版本也在簽章裡：同一段程式換個版本號，簽章就不對
  assert.deepEqual(check({ ...rec, version: '0.15.42' }), { ok: false, reason: 'bad-signature', keep: false });
  // 簽的是覆蓋版的算法（只簽程式）也不對
  assert.equal(check({ ...rec, signature: hmac(SECRET, rec.code) }).reason, 'bad-signature');
});

test('validateFrameBoot：每一種不合格的原因；只有「版本不比安裝版新」與「還沒配對」保留紀錄，其餘清除', () => {
  const rec = frameBootRecord();
  const cases = [
    ['{oops', {}, 'bad-json', false],
    ['', {}, 'bad-json', false],
    [JSON.stringify([rec]), {}, 'bad-schema', false],
    [{ ...rec, schema: 2 }, {}, 'bad-schema', false],
    [{ ...rec, version: '1.2' }, {}, 'bad-version', false],
    [{ ...rec, version: 15 }, {}, 'bad-version', false],
    [frameBootRecord({ version: '0.15.40' }), {}, 'not-newer', true],
    [frameBootRecord({ version: '0.15.23' }), {}, 'not-newer', true],
    [rec, { builtinVersion: '0.15.41' }, 'not-newer', true],
    [rec, { builtinVersion: 'x' }, 'not-newer', true],
    [{ ...rec, code: '' }, {}, 'bad-code', false],
    [{ ...rec, code: 42 }, {}, 'bad-code', false],
    [frameBootRecord({ code: `//${'x'.repeat(us.FRAME_BOOT_MAX_BYTES)}` }), {}, 'too-large', false],
    [frameBootRecord({ code: `//${'字'.repeat(22000)}` }), {}, 'too-large', false],   // 上限算的是 UTF-8 位元組
    [rec, { token: '' }, 'not-paired', true],
    [rec, { token: undefined }, 'not-paired', true],
    [rec, { origin: '' }, 'not-paired', true],
    [rec, { origin: 'http://127.0.0.1:9999' }, 'origin-mismatch', false],
    [{ ...rec, origin: undefined }, {}, 'origin-mismatch', false],
    [rec, { token: 'ee'.repeat(32) }, 'bad-signature', false],
    [{ ...rec, signature: 'zz' }, {}, 'bad-signature', false],
    [{ ...rec, signature: undefined }, {}, 'bad-signature', false],
    [{ ...rec, code: `${rec.code} ` }, {}, 'bad-signature', false],
  ];
  for (const [r, opts, reason, keep] of cases) {
    assert.deepEqual(check(r, opts), { ok: false, reason, keep }, `${reason}：${typeof r === 'string' ? r.slice(0, 20) : JSON.stringify(opts)}`);
  }
  // 剛好在上限內可以
  const pad = us.FRAME_BOOT_MAX_BYTES - 2;
  assert.equal(check(frameBootRecord({ code: `//${'x'.repeat(pad)}` })).ok, true);
  assert.deepEqual(us.validateFrameBoot(JSON.stringify(rec)), { ok: false, reason: 'not-newer', keep: true }, '沒給選項：不通過');
});

// ---------------------------------------------------------------------------
// 協定相容（計畫五之 9）：對手用改版前 0.15.18 的實際 frameMsg／frameMsgOf（從夾具檔裡擷取，原樣執行）
// 兩邊用整份腳本實際握手的測試在 userscript-webpage-browser.test.js
// ---------------------------------------------------------------------------

function oldFrameTools() {
  assert.match(OLD_SOURCE, /^const VERSION = '0\.15\.18';$/m, '夾具是 0.15.18 的原檔');
  assert.ok(!OLD_SOURCE.includes('frameProto') && !OLD_SOURCE.includes('caps'), '改版前：沒有片段、訊息不帶 caps');
  const grab = (re, what) => { const m = re.exec(OLD_SOURCE); assert.ok(m, `夾具裡找不到 ${what}`); return m[0]; };
  const parts = [
    grab(/^function isObj\(v\) \{.*\}$/m, 'isObj'),
    grab(/^const FRAME_MAX = \d+;/m, 'FRAME_MAX'),
    grab(/^const FRAME_SID_RE = .*;$/m, 'FRAME_SID_RE'),
    grab(/^function isFrameSid\(s\) \{.*\}$/m, 'isFrameSid'),
    grab(/^function isFrameSlot\(n\) \{.*\}$/m, 'isFrameSlot'),
    grab(/^function frameMsg\(type, sid, n\) \{\n[\s\S]*?\n\}$/m, 'frameMsg'),
    grab(/^function frameMsgOf\(data\) \{\n[\s\S]*?\n\}$/m, 'frameMsgOf'),
  ];
  return vm.runInNewContext(`${parts.join('\n')}\n({ frameMsg, frameMsgOf })`);
}
const plain = (v) => JSON.parse(JSON.stringify(v));

test('協定相容：0.15.18 的解析器收下新版帶 caps 的每一種訊息（不丟棄）；新版的解析器收下 0.15.18 不帶 caps 的訊息；新版送出的每則訊息 v 都是 1', () => {
  const old = oldFrameTools();
  // (d) 新版送出的每則訊息 v 都是 1（永遠不升號）
  const fresh = [us.frameMsg('hello'), us.frameMsg('ping'), us.frameMsg('sid', SID, 4)];
  for (const m of [...fresh, us.frameMsg('toggle', SID)]) {
    assert.equal(m.v, 1);
    assert.deepEqual(m.caps, ['caps', 'toggle']);
  }
  // 舊解析器（只看 v／imtLite／sid／n）：多的 caps 被忽略
  assert.deepEqual(plain(fresh.map((m) => old.frameMsgOf(m))), [{ type: 'hello' }, { type: 'ping' }, { type: 'sid', sid: SID, n: 4 }]);
  // 舊解析器對 v 不是 1 的一律丟棄——所以新能力放 caps、不放 v
  assert.equal(old.frameMsgOf({ ...us.frameMsg('hello'), v: 2 }), null);
  // A126 新訊息 frame-toggle（同源大框架裡按 Alt+A）：舊解析器不認得 → null（安全忽略，不報錯）
  assert.equal(old.frameMsgOf(plain(us.frameMsg('toggle', SID))), null);
  // 新解析器收舊訊息：照樣合格，對方的能力是空的（只會基線）
  const legacy = [old.frameMsg('hello'), old.frameMsg('ping'), old.frameMsg('sid', SID, 4)];
  assert.deepEqual(plain(legacy), [{ imtLite: 'frame-hello', v: 1 }, { imtLite: 'frame-ping', v: 1 }, { imtLite: 'frame-sid', v: 1, sid: SID, n: 4 }]);
  assert.deepEqual(legacy.map((m) => us.frameMsgOf(plain(m))), [{ type: 'hello', caps: [] }, { type: 'ping', caps: [] }, { type: 'sid', sid: SID, n: 4, caps: [] }]);
});

for (const [mode, run] of Object.entries(RUNNERS)) {
  test(`協定相容（${mode}）：新版的框架啟動流程 × 0.15.18 的訊息——招呼被舊解析器收下、舊 sid 讓它啟動（不等新欄位）；對新版最上層第一次交換後才知道對方的能力`, () => {
    const old = oldFrameTools();
    // (b) 新片段 × 舊最上層：招呼（帶 caps）舊解析器照收；舊最上層回的 sid（不帶 caps）就能啟動
    const rig = cleanRig({ store: { [`webFrameSess:${SID}`]: liveSession() } });
    run(rig);
    assert.deepEqual(plain(old.frameMsgOf(rig.posted[0].data)), { type: 'hello' });
    rig.message(plain(old.frameMsg('ping')));
    assert.equal(rig.posted.length, 2);
    rig.message(plain(old.frameMsg('sid', SID, 2)));
    assert.deepEqual(rig.boots, [{ sid: SID, n: 2, origin: TOP_ORIGIN, caps: [] }], '只靠基線就啟動；對方沒宣告能力');
    // (c) 新片段 × 新最上層：招呼帶 caps → 最上層的 sid 帶 caps → 之後才知道
    const pair = cleanRig({ store: { [`webFrameSess:${SID}`]: liveSession() } });
    run(pair);
    const hello = us.frameMsgOf(pair.posted[0].data);
    assert.equal(us.frameCapsHas(hello.caps, 'caps'), true, '最上層從招呼知道框架的能力');
    assert.equal(us.frameCapsHas([], 'caps'), false, '還沒收過對方的訊息：不可以當它會');
    pair.message(us.frameMsg('sid', SID, 1));
    assert.deepEqual(pair.boots.map((b) => [b.n, us.frameCapsHas(b.caps, 'caps')]), [[1, true]], '收到帶 caps 的 sid 之後才啟用');
  });
}

// ---------------------------------------------------------------------------
// 外殼範圍與版本號（計畫二之 3、五之 11）
// ---------------------------------------------------------------------------

const SHELL_HISTORY = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'shell-hash.json'), 'utf8'));

test('外殼範圍：三段標記框住載入器的純邏輯、外層啟動器與檔尾分流；frameProto／frameBootMain、發佈片段、SHELL_NEEDED 都在外面', () => {
  const regions = shellRegions(SOURCE);
  assert.equal(regions.length, 3);
  const [pureLogic, loader, tail] = regions;
  for (const name of ['const SHELL_VERSION = ', 'function sha256Bytes(', 'function validateOverrideRecord(', 'function validateFrameBoot(', 'function validateUpdateResponse(', 'function decideBoot(']) {
    assert.ok(pureLogic.includes(name), `純邏輯那一段要有 ${name}`);
  }
  for (const name of ['function bootLoader(', 'function bootFrame(', 'function bootLoaderMain(', 'function runOverride(', 'function scheduleCheck(', 'function onLatest(', 'function clearForServerOff(',
    'function registerLoaderMenu(', 'function markSettingsPage(', 'const LOADER_PARAMS = ', 'function compileLoaderFn(', 'const LOADER_FN_TO_STRING = Function.prototype.toString;',
    "compileLoaderFn(['host'], rec.code)", 'compileLoaderFn(LOADER_PARAMS, rec.code)', 'const configure = ']) {
    assert.ok(loader.includes(name), `外層啟動器那一段要有 ${name}`);
  }
  assert.match(tail, /module\.exports = pure;[\s\S]*startBrowser\(__IMT_LOADER__\);[\s\S]*bootLoader\(\);/);
  const all = regions.join('\n');
  for (const outside of ['function frameProto(', 'function frameBootMain(', 'function frameBootSource(', 'function publishFrameBoot(', 'const SHELL_NEEDED = ', 'const LOADER_TUNING = ', 'function startBrowser(', "const VERSION = '"]) {
    assert.ok(!all.includes(outside), `${outside} 不算外殼，要放在標記外面`);
    assert.ok(SOURCE.includes(outside), outside);
  }
});

test('外殼雜湊與 SHELL_VERSION：標記範圍的程式有改就要加一、並在 test/fixtures/shell-hash.json 加一筆；只改 frameBootMain／frameProto／版本號 → 雜湊不變', () => {
  // 歷史清單：版本嚴格遞增、每一版一個雜湊（同一個版本號不可以對到兩種內容）
  assert.ok(Array.isArray(SHELL_HISTORY) && SHELL_HISTORY.length >= 1);
  for (const [i, e] of SHELL_HISTORY.entries()) {
    assert.ok(Number.isInteger(e.shell) && /^[0-9a-f]{64}$/.test(e.sha256), JSON.stringify(e));
    if (i > 0) assert.ok(e.shell > SHELL_HISTORY[i - 1].shell, '版本要遞增（改了外殼＝加一筆，不是改舊的）');
  }
  assert.equal(new Set(SHELL_HISTORY.map((e) => e.sha256)).size, SHELL_HISTORY.length);
  const last = SHELL_HISTORY[SHELL_HISTORY.length - 1];
  const hash = shellHash(SOURCE);
  assert.equal(us.SHELL_VERSION, 4);
  assert.deepEqual({ shell: us.SHELL_VERSION, sha256: hash }, last,
    '外殼範圍（// [shell-begin] … // [shell-end]）的程式和 test/fixtures/shell-hash.json 最後一筆不同：改了外殼就把 SHELL_VERSION 加一，並在清單最後加一筆 { shell, sha256 }');

  // 雜湊變了而 SHELL_VERSION 沒變 → 這個檢查會失敗（用改過的原始碼重算）
  const mustReplace = (text, from, to) => { assert.ok(text.includes(from), from); return text.replace(from, to); };
  const shellEdited = mustReplace(SOURCE, 'const LOADER_BAD_MAX = 8;', 'const LOADER_BAD_MAX = 9;');
  assert.notEqual(shellHash(shellEdited), hash, '改外殼裡的一個常數：雜湊就變');
  const versionOf = (src) => Number(/^const SHELL_VERSION = (\d+);/m.exec(src)[1]);
  assert.equal(versionOf(shellEdited), last.shell, '（這種改法沒加版本號 → 和清單對不上）');
  assert.notEqual(shellHash(mustReplace(SOURCE, "  try { bootLoader(); } catch (_) {", "  try { bootLoader(); bootLoader(); } catch (_) {")), hash, '檔尾分流也算');
  // 只改片段（frameBootMain／frameProto）、內層、版本號：雜湊不變、SHELL_NEEDED 不變 → 不用重裝、設定頁不會提示
  const neededOf = (src) => Number(/^const SHELL_NEEDED = (\d+);/m.exec(src)[1]);
  const edits = [
    (s) => mustReplace(s, "    if (m.type === 'ping') { hello(); return; }", "    if (m.type === 'ping') { host.diag('frame-ping', { owed }); hello(); return; }"),
    (s) => mustReplace(s, "  const FRAME_CAPS = ['caps', 'toggle'];", "  const FRAME_CAPS = ['caps', 'toggle', 'ack'];"),
    (s) => mustReplace(s, '  const FRAME_LARGE_RATIO = 0.5;', '  const FRAME_LARGE_RATIO = 0.6;'),
    (s) => mustReplace(s, 'function startFrameExtras(diag, host, web) {', 'function startFrameExtras(diag, host, web) {\n  void 0;'),
    (s) => mustReplace(s, 'const FRAME_RESIZE_MS = 250;', 'const FRAME_RESIZE_MS = 300;'),
    (s) => mustReplace(mustReplace(s, `// @version      ${us.VERSION}`, '// @version      0.15.99'), `const VERSION = '${us.VERSION}';`, "const VERSION = '0.15.110';"),
    (s) => mustReplace(s, 'const LOADER_TUNING = null;', 'const LOADER_TUNING = { checkGapMs: 120000 };'),
    (s) => mustReplace(s, 'function publishFrameBoot(diag) {', 'function publishFrameBoot(diag) {\n  void 0;'),
  ];
  for (const edit of edits) {
    const edited = edit(SOURCE);
    assert.notEqual(edited, SOURCE);
    assert.equal(shellHash(edited), hash);
    assert.equal(neededOf(edited), us.SHELL_NEEDED);
  }
});

test('外殼雜湊只認程式：改一行程式、字串、正規式、樣板字串或換行都會變；改註解、刪註解、空行與行尾空白不會變', () => {
  const hash = shellHash(SOURCE);
  const edit = (from, to) => {
    assert.ok(shellRegions(SOURCE).join('\n').includes(from), from);
    const edited = SOURCE.replace(from, () => to);
    assert.notEqual(edited, SOURCE);
    return shellHash(edited);
  };
  for (const [from, to] of [
    ['const LOADER_BAD_MAX = 8;', 'const LOADER_BAD_MAX = 9;'],
    ['const LOADER_BAD_MAX = 8;', '// const LOADER_BAD_MAX = 8;'],
    ["'loader.override'", "'loader.overridE'"],
    ["'loader.override'", "'loader. override'"],
    ['const HEX64_RE = /^[0-9a-f]{64}$/;', 'const HEX64_RE = /^[0-9a-f]{63}$/;'],
    ['`${origin}/userscript/latest`', '`${origin}/userscript//latest`'],
  ]) assert.notEqual(edit(from, to), hash, `${from} → ${to}`);
  for (const [from, to] of [
    ['const LOADER_BAD_MAX = 8;', 'const LOADER_BAD_MAX = 8; // 新註解'],
    ['const LOADER_BAD_MAX = 8;', '/* 新\n註解 */\n\nconst LOADER_BAD_MAX = 8;  \t'],
  ]) assert.equal(edit(from, to), hash, `${from} → ${to}`);

  const of = (code) => shellHash(`// [shell-begin]\n${code}\n// [shell-end]\n`);
  const same = (a, b) => assert.equal(of(a), of(b), `${a} ＝ ${b}`);
  const differ = (a, b) => assert.notEqual(of(a), of(b), `${a} ≠ ${b}`);
  same('f(); // c', 'f();');
  same('try { f(); } catch (_) { /* c */ }', 'try { f(); } catch (_) { }');
  same('// c\n\nf();\n// d', 'f();');
  same('f(/* c */ a, b /* d */);', 'f(a, b);');
  same('a = `x${ /* c */ b }y`;', 'a = `x${b}y`;');
  same('a = b /* c\n d */ + e;', 'a = b\n+ e;');
  differ('a = "x // b";', 'a = "x // c";');
  differ("a = 'x /* b */';", "a = 'x ';");
  differ('a = `x // b`;', 'a = `x // c`;');
  differ('a = `x\n\ny`;', 'a = `x\ny`;');
  differ('a = `x \ny`;', 'a = `x\ny`;');
  differ('a = `${`// ${b}`}`;', 'a = `${`// ${c}`}`;');
  differ('a = /[/]\\/\\/b/;', 'a = /[/]\\/\\/c/;');
  differ('if (a) /[/*]b/.test(c);', 'if (a) /[/*]d/.test(c);');
  differ('a = (b) / c / d; // x', 'a = (b) / c / e; // x');
  differ('return\na;', 'return a;');
  differ('a = b + +c;', 'a = b ++c;');
  for (const broken of ['a = `x', "a = 'x", '/* x', 'a = {} / 2;', 'f(a;', 'a = \\u0061;']) assert.throws(() => of(broken), /外殼雜湊/, broken);
});

test('SHELL_NEEDED：寫法固定（伺服器用同一個樣式從檔案讀）、不超過這一版自己的外殼版本；這一版要第 3 版外殼（YouTube 的 Trusted Types 備援），設定頁提示重裝一次', () => {
  const lines = SOURCE.split('\n').filter((l) => /SHELL_NEEDED\s*=/.test(l) && !/^\s*\/\//.test(l));
  assert.deepEqual(lines, [`const SHELL_NEEDED = ${us.SHELL_NEEDED};`], '全檔只有一行、照「const SHELL_NEEDED = 數字;」寫');
  const { parseUserscriptShellNeeded } = require('../server.js');
  assert.equal(parseUserscriptShellNeeded(SOURCE), us.SHELL_NEEDED);
  assert.equal(us.SHELL_NEEDED, 3);
  assert.ok(us.SHELL_NEEDED <= us.SHELL_VERSION, '這一版自己帶的外殼一定夠新');
  // 改版前的腳本沒有這一行：當第 1 版
  assert.equal(parseUserscriptShellNeeded(OLD_SOURCE), 1);
  assert.equal(parseUserscriptShellNeeded('const SHELL_NEEDED = 7;\n'), 7);
  for (const junk of ['', '  const SHELL_NEEDED = 3;', 'const SHELL_NEEDED = 0;', 'const SHELL_NEEDED = x;', '// const SHELL_NEEDED = 5;', 'const SHELL_NEEDED = 12345;']) {
    assert.equal(parseUserscriptShellNeeded(junk), 1, junk);
  }
});
