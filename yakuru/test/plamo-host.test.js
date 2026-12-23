'use strict';
// plamo-host.js：本機 PLaMo（llama-server）常駐規則——想用的功能集合、60 秒倒數、hold／release、唯讀狀態與「立即釋放」。
// llama-server 管理器用記憶體替身（行程本身的行為在 live-plamo.test.js 用假 llama-server 測）。
const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');

const { createPlamoHost, plamoWanted, PLAMO_SWITCH_RELEASE_MS } = require('../plamo-host');
const { defaultConfig, deepMerge } = require('../config');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(cond, label, timeoutMs = 2000) {
  const end = Date.now() + timeoutMs;
  for (;;) {
    if (await cond()) return;
    if (Date.now() > end) throw new Error(`等待逾時：${label}`);
    await sleep(5);
  }
}

function fakePlamo() {
  const p = {
    events: new EventEmitter(), st: { state: 'stopped', errorCode: null }, ensure: [], stops: [], closed: false, autoReady: true,
    getStatus: () => ({ ...p.st }),
    ensureStarted: (o = {}) => {
      p.ensure.push(o);
      if (p.st.state === 'stopped' || (p.st.state === 'error' && o.userInitiated)) p.st = { state: p.autoReady ? 'ready' : 'loading', errorCode: null };
      return p.getStatus();
    },
    stop: (why) => { p.stops.push(why); p.st = { state: 'stopped', errorCode: null }; },
    close: async () => { p.closed = true; p.st = { state: 'stopped', errorCode: null }; },
  };
  return p;
}
function setup(t, { engine = 'claude', enabled = true, releaseMs = 120 } = {}) {
  const cfg = { current: deepMerge(defaultConfig(), { live: { engine, enabled } }) };
  const plamo = fakePlamo();
  const logs = [];
  const host = createPlamoHost({ plamo, getConfig: () => cfg.current, log: { info: (s) => logs.push(String(s)), warn: () => {} }, limits: { releaseMs } });
  t.after(() => host.close());
  return {
    host, plamo, cfg, logs,
    set: (live) => { cfg.current = deepMerge(cfg.current, { live }); host.sync('settings'); },
  };
}

test('plamoWanted：直播字幕看 live.engine＝plamo（不看 live.enabled）→ 回功能集合；常數 60 秒', () => {
  assert.equal(PLAMO_SWITCH_RELEASE_MS, 60000);
  assert.deepEqual([...plamoWanted(defaultConfig())], []);
  assert.deepEqual([...plamoWanted(deepMerge(defaultConfig(), { live: { engine: 'plamo' } }))], ['live']);
  assert.deepEqual([...plamoWanted(deepMerge(defaultConfig(), { live: { engine: 'plamo', enabled: false } }))], ['live'], 'Codex#3：停用直播字幕但引擎仍選 plamo → 照樣常駐');
  assert.deepEqual([...plamoWanted(null)], []);
});

test('plamoWanted 擴到所有翻譯功能：models.webpage／selection／input／subtitles 選 plamo 就算；Codex#3 只看模型選擇、不看功能開關；寫作、圖片不算', () => {
  const w = (patch) => [...plamoWanted(deepMerge(defaultConfig(), patch))];
  assert.deepEqual(w({ models: { webpage: 'plamo' } }), ['webpage']);
  assert.deepEqual(w({ models: { selection: 'plamo' } }), ['selection']);
  assert.deepEqual(w({ models: { selection: 'plamo' }, selection: { enabled: false } }), ['selection']);
  assert.deepEqual(w({ models: { input: 'plamo' } }), ['input']);
  assert.deepEqual(w({ models: { input: 'plamo' }, input: { enabled: false } }), ['input']);
  assert.deepEqual(w({ models: { subtitles: 'plamo' } }), ['subtitles']);
  assert.deepEqual(w({ models: { subtitles: 'plamo' }, subtitles: { primeVideo: false } }), ['subtitles']);
  assert.deepEqual(w({ models: { webpage: 'plamo', selection: 'plamo', input: 'plamo', subtitles: 'plamo' }, live: { engine: 'plamo' } }),
    ['webpage', 'selection', 'input', 'subtitles', 'live']);
  assert.deepEqual(w({ models: { write: 'plamo', image: 'plamo' } }), [], '寫作、圖片就算被寫進去也不算（config 驗證本來就擋）');
});

test('plamoWanted：圖片翻譯的漫畫本機路線——image.enabled、image.manga 開著、mangaEngine＝local、mangaTranslator＝plamo 四個都成立才算 image', () => {
  const w = (image) => [...plamoWanted(deepMerge(defaultConfig(), { image }))];
  assert.deepEqual(w({ mangaEngine: 'local', mangaTranslator: 'plamo' }), ['image']);
  assert.deepEqual(w({ mangaEngine: 'local', mangaTranslator: 'google' }), []);
  assert.deepEqual(w({ mangaEngine: 'claude', mangaTranslator: 'plamo' }), [], '用 Claude 時翻譯器的選擇沒有作用');
  assert.deepEqual(w({ mangaEngine: 'local', mangaTranslator: 'plamo', manga: false }), []);
  assert.deepEqual(w({ mangaEngine: 'local', mangaTranslator: 'plamo', enabled: false }), [], '圖片翻譯關著不佔顯示卡');
  assert.deepEqual([...plamoWanted(deepMerge(defaultConfig(), { models: { webpage: 'plamo' }, image: { mangaEngine: 'local', mangaTranslator: 'plamo' } }))], ['webpage', 'image']);
});

test('修訂 1 任一功能選 PLaMo 就常駐：直播字幕改 claude 時，網頁還選著 PLaMo → 不倒數、不停', async (t) => {
  const s = setup(t, { engine: 'plamo', releaseMs: 30 });
  s.cfg.current = deepMerge(s.cfg.current, { models: { webpage: 'plamo' } });
  s.host.sync('startup');
  assert.equal(s.host.status().state, 'loaded');
  s.set({ engine: 'claude' });
  await sleep(80);
  assert.deepEqual(s.plamo.stops, []);
  assert.deepEqual(s.host.status().features, ['webpage']);
  s.cfg.current = deepMerge(s.cfg.current, { models: { webpage: 'haiku' } });
  s.host.sync('settings');
  await until(() => s.plamo.stops.length === 1, '全部不選後才倒數停止');
});

test('修訂 5 崩潰自動重啟：error PLAMO_CRASHED 且還有功能選 → 間隔遞增重啟，最多 3 次；用完停在 error，設定存檔或「重新載入」才再試；等重啟時 status 是 loading', async (t) => {
  const s = { plamo: fakePlamo(), cfg: { current: deepMerge(defaultConfig(), { live: { engine: 'plamo' } }) }, logs: [] };
  const host = createPlamoHost({ plamo: s.plamo, getConfig: () => s.cfg.current, log: { info: (m) => s.logs.push(String(m)), warn: () => {} }, limits: { restartDelaysMs: [20, 40, 80], releaseMs: 1000 } });
  t.after(() => host.close());
  host.sync('startup');
  const crash = () => { s.plamo.st = { state: 'error', errorCode: 'PLAMO_CRASHED' }; s.plamo.events.emit('state', s.plamo.getStatus()); };
  const ensures = () => s.plamo.ensure.length;
  const base = ensures();
  for (let i = 1; i <= 3; i++) {
    const t0 = Date.now();
    crash();
    assert.equal(host.status().state, 'loading', '等重啟');
    await until(() => ensures() === base + i, `第 ${i} 次重啟`);
    assert.ok(Date.now() - t0 >= [20, 40, 80][i - 1] - 5, '間隔遞增');
    assert.deepEqual(s.plamo.ensure.at(-1), { userInitiated: true });
  }
  crash();
  await sleep(150);
  assert.equal(ensures(), base + 3, '第 4 次不自動重啟');
  assert.equal(host.status().state, 'error');
  assert.ok(s.logs.some((l) => l.includes('event=plamo-restart-giveup')));
  // 手動「重新載入」：重設次數、重新載入
  assert.deepEqual(host.reload(), { ok: true });
  assert.equal(ensures(), base + 4);
  assert.equal(host.status().state, 'loaded');
  crash();
  await until(() => ensures() === base + 5, '重新載入後次數重算，又能自動重啟');
  // 沒有功能選 PLaMo：崩潰不重啟、reload 回 PLAMO_NOT_WANTED
  s.cfg.current = deepMerge(s.cfg.current, { live: { engine: 'claude' } });
  crash();
  await sleep(60);
  assert.equal(ensures(), base + 5);
  assert.deepEqual(host.reload(), { ok: false, code: 'PLAMO_NOT_WANTED' });
});

test('修訂 5 waitReady：ready 立刻好；loading 等到 ready；缺檔（error PLAMO_MISSING）立刻失敗；上限內沒好 → PLAMO_NOT_READY；signal 中止 → TIMEOUT／CANCELLED；stopped → 先叫載入', async (t) => {
  const s = setup(t, { engine: 'plamo' });
  const host = createPlamoHost({ plamo: s.plamo, getConfig: () => s.cfg.current, log: { info: () => {}, warn: () => {} }, limits: { readyWaitMs: 150 } });
  t.after(() => host.close());
  const codeOf = (p) => p.then(() => 'OK', (e) => e.code);
  // stopped → ensureStarted（不是使用者觸發）→ ready
  assert.equal(await codeOf(host.waitReady()), 'OK');
  assert.deepEqual(s.plamo.ensure.at(-1), {});
  // loading → 等到 ready
  s.plamo.st = { state: 'loading', errorCode: null };
  const w = codeOf(host.waitReady());
  await sleep(30);
  s.plamo.st = { state: 'ready', errorCode: null };
  s.plamo.events.emit('state', s.plamo.getStatus());
  assert.equal(await w, 'OK');
  // 缺檔：立刻失敗
  s.plamo.st = { state: 'error', errorCode: 'PLAMO_MISSING' };
  const t0 = Date.now();
  assert.equal(await codeOf(host.waitReady()), 'PLAMO_MISSING');
  assert.ok(Date.now() - t0 < 100);
  // 一直 loading：上限到 → PLAMO_NOT_READY
  s.plamo.st = { state: 'loading', errorCode: null };
  assert.equal(await codeOf(host.waitReady()), 'PLAMO_NOT_READY');
  // signal 中止
  const ctl = new AbortController();
  const w2 = codeOf(host.waitReady({ signal: ctl.signal }));
  ctl.abort('TIMEOUT');
  assert.equal(await w2, 'TIMEOUT');
  const ctl2 = new AbortController();
  const w3 = codeOf(host.waitReady({ signal: ctl2.signal }));
  ctl2.abort('CANCELLED');
  assert.equal(await w3, 'CANCELLED');
});

test('touch：功能都不選、行程還在、沒在倒數 → 開始倒數（例如功能關掉後還有一筆舊請求把行程叫起來）；有功能選就不動', async (t) => {
  const s = setup(t, { engine: 'claude', releaseMs: 30 });
  s.plamo.st = { state: 'ready', errorCode: null };
  s.host.touch();
  assert.equal(s.host.status().state, 'releasing');
  await until(() => s.plamo.stops.length === 1, '倒數到期停止');
  const b = setup(t, { engine: 'plamo', releaseMs: 30 });
  b.host.sync('startup');
  b.host.touch();
  assert.equal(b.host._timer(), false);
});

test('狀態轉換：stopped →（選 plamo）loaded →（都不選）releasing（releaseInMs 遞減）→ 到期 stopped；倒數中又選 plamo → 取消回 loaded、不重載', async (t) => {
  const s = setup(t, { releaseMs: 300 });
  s.host.sync('startup');
  assert.deepEqual(s.host.status(), { state: 'stopped', releaseInMs: null, inUse: false, features: [], errorCode: null });
  s.set({ engine: 'plamo' });
  assert.equal(s.host.status().state, 'loaded');
  assert.deepEqual(s.host.status().features, ['live']);
  s.set({ engine: 'claude' });
  const a = s.host.status();
  assert.equal(a.state, 'releasing');
  assert.ok(a.releaseInMs > 200 && a.releaseInMs <= 300, String(a.releaseInMs));
  await sleep(100);
  assert.ok(s.host.status().releaseInMs < a.releaseInMs, '剩餘時間遞減');
  s.set({ engine: 'plamo' });
  assert.equal(s.host.status().state, 'loaded');
  assert.equal(s.plamo.ensure.filter((o) => o.userInitiated).length, 2, '改回只確認（已經 ready 不重載）');
  await sleep(350);
  assert.deepEqual(s.plamo.stops, []);
  s.set({ engine: 'claude' });
  await until(() => s.host.status().state === 'stopped', '到期 stopped');
  assert.deepEqual(s.plamo.stops, ['unused']);
});

test('狀態：loading、error（帶 errorCode）照管理器；error 時都不選 PLaMo → releasing（倒數後清掉）', async (t) => {
  const s = setup(t, { engine: 'plamo' });
  s.plamo.autoReady = false;
  s.host.sync('startup');
  assert.equal(s.host.status().state, 'loading');
  s.plamo.st = { state: 'error', errorCode: 'PLAMO_CRASHED' };
  assert.deepEqual([s.host.status().state, s.host.status().errorCode], ['error', 'PLAMO_CRASHED']);
  s.set({ engine: 'claude' });
  assert.equal(s.host.status().state, 'releasing');
  await until(() => s.host.status().state === 'stopped', 'stopped');
});

test('hold／release：倒數到期時還有人在用 → releasing（releaseInMs 0、inUse true）等最後一個 release 才停；release 時又選了 plamo 就不停', async (t) => {
  const s = setup(t, { engine: 'plamo', releaseMs: 50 });
  s.host.sync('startup');
  s.host.hold('live');
  s.set({ engine: 'claude' });
  await sleep(100);
  assert.deepEqual(s.plamo.stops, []);
  assert.deepEqual(s.host.status(), { state: 'releasing', releaseInMs: 0, inUse: true, features: [], errorCode: null });
  s.host.release('live');
  assert.deepEqual(s.plamo.stops, ['unused']);
  // 等使用者 release 期間改回 plamo：不停
  const b = setup(t, { engine: 'plamo', releaseMs: 30 });
  b.host.sync('startup');
  b.host.hold('live');
  b.set({ engine: 'claude' });
  await sleep(60);
  b.set({ engine: 'plamo' });
  b.host.release('live');
  assert.deepEqual(b.plamo.stops, []);
  assert.equal(b.host.status().state, 'loaded');
});

test('立即釋放（releaseNow）：只有 releasing 且沒人在用才停；loaded／loading／stopped／error（還有人選）→ PLAMO_NOT_RELEASING；有會話在用 → PLAMO_IN_USE；都不動作', async (t) => {
  const s = setup(t, { engine: 'plamo', releaseMs: 60000 });
  assert.deepEqual(s.host.releaseNow(), { ok: false, code: 'PLAMO_NOT_RELEASING' }, 'stopped');
  s.host.sync('startup');
  assert.deepEqual(s.host.releaseNow(), { ok: false, code: 'PLAMO_NOT_RELEASING' }, 'loaded（還有功能選 PLaMo）');
  s.plamo.st = { state: 'error', errorCode: 'PLAMO_CRASHED' };
  assert.deepEqual(s.host.releaseNow(), { ok: false, code: 'PLAMO_NOT_RELEASING' }, 'error 但還選著');
  s.plamo.st = { state: 'ready', errorCode: null };
  s.host.hold('live');
  s.set({ engine: 'claude' });
  assert.equal(s.host.status().state, 'releasing');
  assert.deepEqual(s.host.releaseNow(), { ok: false, code: 'PLAMO_IN_USE' });
  assert.deepEqual(s.plamo.stops, []);
  s.host.release('live');
  assert.deepEqual(s.host.releaseNow(), { ok: true });
  assert.deepEqual(s.plamo.stops, ['manual']);
  assert.equal(s.host.status().state, 'stopped');
  assert.equal(s.host._timer(), false, '倒數已清掉');
  assert.ok(s.logs.some((l) => l.includes('event=plamo-release reason=manual')));
});

test('close：清掉倒數並關掉 llama-server；之後 sync 不再載入', async (t) => {
  const s = setup(t, { engine: 'plamo' });
  s.host.sync('startup');
  s.set({ engine: 'claude' });
  await s.host.close();
  assert.equal(s.plamo.closed, true);
  assert.equal(s.host._timer(), false);
  s.set({ engine: 'plamo' });
  assert.equal(s.plamo.getStatus().state, 'stopped');
});

test('plamoWanted：YouTube 聊天室看 chat.engine＝plamo，不看開關；google、沒有 chat 區塊都不算（plans/yakuru-youtube-chat.md）', () => {
  const w = (patch) => [...plamoWanted(deepMerge(defaultConfig(), patch))];
  assert.deepEqual(w({ chat: { engine: 'plamo' } }), ['chat']);
  assert.deepEqual(w({ chat: { engine: 'plamo', enabled: false } }), ['chat']);
  assert.deepEqual(w({ chat: { engine: 'google' } }), []);
  const old = defaultConfig();
  delete old.chat;
  assert.deepEqual([...plamoWanted(old)], []);
});
