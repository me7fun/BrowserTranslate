'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const SCRIPT = path.join(__dirname, '..', 'userscript', 'translate.user.js');
const SOURCE = fs.readFileSync(SCRIPT, 'utf8');
const us = require(SCRIPT);

// 假頁面工具取自各測試檔第一個測試之前的段落與指定的宣告，不複製一份（plans/yakuru-settings-live-apply.md「測試方式」）
function toolsOf(file, names, more = []) {
  const src = fs.readFileSync(path.join(__dirname, file), 'utf8');
  const parts = [src.slice(0, src.search(/^test\(/m))];
  for (const n of more) {
    const m = new RegExp(`^(?:const ${n} = [^\\n]*;$|const ${n} = [\\s\\S]*?^\\}\\)?;$|(?:async )?function ${n}\\([\\s\\S]*?^\\}$)`, 'm').exec(src);
    assert.ok(m, `${file} 找不到 ${n}`);
    parts.push(m[0]);
  }
  return new Function('require', '__dirname', `${parts.join('\n')}\nreturn { ${names.concat(more).join(', ')} };`)(require, __dirname);
}

const RAW = (settings) => JSON.stringify(us.settingsCacheFrom(settings));
let stampNo = 0;
function store(env, settings, stamp = true) {
  env.gmStore.settingsCache = RAW(settings);
  if (stamp) env.gmStore.settingsStamp = `s${++stampNo}`;
}
const look = (env) => env.dom.document.fire('visibilitychange');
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
