'use strict';
// live-haas.js（Haas 服務的位址驗證與狀態探測）與 config.js 的三個新鍵（live.asrEngine／haasUrl／haasModel）。
// 計畫：plans/imt-lite-live-haas.md 階段 1。不連真的 speech.cpp：探測對象是測試裡開的本機 HTTP 伺服器。
// worker 那一半（HaasEngine）在 live-worker.test.js、管理器在 live-whisper.test.js、會話層在 live.test.js、/api/status 在 live-http.test.js。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const net = require('node:net');

const liveHaas = require('../live-haas');
const { validateHaasUrl, validateHaasModel, modelIds, probe } = liveHaas;
const {
  defaultConfig, deepMerge, validateSettings, sanitizePatch, toPublicSettings, toResponseSettings,
  loadOrCreateConfig, createConfigStore, LIVE_ASR_ENGINES, LIVE_LOCAL_KEYS, LIVE_LOCAL_PATH_KEYS,
} = require('../config');
const URL_CASES = require('./fixtures/haas-url-cases.json');

let root;
test.before(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'yakuru-haas-')); });
test.after(() => { fs.rmSync(root, { recursive: true, force: true }); });
let seq = 0;
const freshPath = (name) => path.join(root, `${name}-${++seq}.json`);
const baseConfig = (livePatch = {}) => { const c = deepMerge(defaultConfig(), { live: livePatch }); c.token = 'x'.repeat(64); return c; };
const liveErrors = (livePatch, extra = {}) => validateSettings({ ...baseConfig(livePatch), ...extra }).errors.map((e) => e.path);

// ---- 位址與模型名 ----

test('validateHaasUrl：只收 http://127.0.0.1｜[::1]｜localhost:<埠>（localhost 改寫成 127.0.0.1、去掉結尾的 /）；其他一律拒絕（整張表）', () => {
  for (const [input, want] of URL_CASES) {
    let got = null;
    try { got = validateHaasUrl(input); } catch { got = null; }
    assert.equal(got, want, JSON.stringify(input));
  }
  for (const bad of [null, undefined, 8080, {}, ['http://127.0.0.1:8080'], new URL('http://127.0.0.1:8080')]) assert.throws(() => validateHaasUrl(bad));
});

test('validateHaasUrl：埠不可等於伺服器自己的埠；錯誤訊息不含輸入值', () => {
  assert.equal(validateHaasUrl('http://127.0.0.1:8080', 8787), 'http://127.0.0.1:8080');
  assert.throws(() => validateHaasUrl('http://127.0.0.1:8787', 8787), /伺服器自己的埠/);
  assert.throws(() => validateHaasUrl('http://localhost:8787/', 8787));
  assert.throws(() => validateHaasUrl('http://[::1]:8787', 8787));
  assert.equal(validateHaasUrl('http://127.0.0.1:8787'), 'http://127.0.0.1:8787', '沒給伺服器埠就不比');
  for (const bad of ['http://user:secretpw@127.0.0.1:8080', 'http://evil.example:8080']) {
    try { validateHaasUrl(bad); assert.fail('應該丟錯'); } catch (err) { assert.ok(!/secretpw|evil\.example/.test(err.message), err.message); }
  }
});

test('validateHaasModel：英數字、點、底線、連字號，1–64 個字；其他拒絕', () => {
  for (const ok of ['Haas-ja-v1.0', 'a', 'A_b.c-1', 'x'.repeat(64)]) assert.equal(validateHaasModel(ok), ok);
  for (const bad of ['', 'x'.repeat(65), 'bad model', 'a/b', '..\\x', 'a\n', 'モデル', null, undefined, 5]) assert.throws(() => validateHaasModel(bad), JSON.stringify(bad));
});

test('modelIds：OpenAI 相容的 { data: [{ id }] }；也認 { models: [...] }、陣列、字串項目；看不懂＝空清單', () => {
  assert.deepEqual(modelIds({ object: 'list', data: [{ id: 'a' }, { id: 'Haas-ja-v1.0', object: 'model' }] }), ['a', 'Haas-ja-v1.0']);
  assert.deepEqual(modelIds({ models: [{ name: 'm1' }, 'm2', { model: 'm3' }] }), ['m1', 'm2', 'm3']);
  assert.deepEqual(modelIds(['x', { id: 'y' }, 5, null]), ['x', 'y']);
  for (const junk of [null, undefined, 'str', 5, {}, { data: 'x' }, { data: [{ id: 5 }] }]) assert.deepEqual(modelIds(junk), []);
});

// ---- 探測 ----

function fakeHaas(t, handler) {
  const seen = [];
  const server = http.createServer((req, res) => { seen.push({ method: req.method, url: req.url, headers: req.headers }); handler(req, res); });
  t.after(() => new Promise((r) => { server.closeAllConnections?.(); server.close(r); }));
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({ seen, url: `http://127.0.0.1:${server.address().port}`, port: server.address().port })));
}
const okModels = (ids) => (req, res) => { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify({ data: ids.map((id) => ({ id })) })); };
const closedPort = () => new Promise((resolve) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => resolve(p)); }); });

test('probe：服務有回應且清單裡有模型 → reachable＋modelFound；模型名大小寫不同＝找不到；只問 GET /v1/models、不送音訊', async (t) => {
  liveHaas._clearProbeCache();
  const srv = await fakeHaas(t, okModels(['other', 'Haas-ja-v1.0']));
  assert.deepEqual(await probe(srv.url, 'Haas-ja-v1.0'), { reachable: true, modelFound: true });
  assert.deepEqual(await probe(srv.url, 'haas-ja-v1.0'), { reachable: true, modelFound: false });
  assert.deepEqual(await probe(srv.url.replace('127.0.0.1', 'localhost') + '/', 'Haas-ja-v1.0'), { reachable: true, modelFound: true }, 'localhost 的寫法共用同一筆（正規化後相同）');
  assert.deepEqual(srv.seen.map((r) => [r.method, r.url]), [['GET', '/v1/models'], ['GET', '/v1/models']]);
});

test('probe：結果快取 5 秒（同一組位址＋模型只問一次；同時來的呼叫共用一個請求）；過了 5 秒再問', async (t) => {
  liveHaas._clearProbeCache();
  const srv = await fakeHaas(t, okModels(['Haas-ja-v1.0']));
  let clock = 1000;
  const now = () => clock;
  const [a, b, c] = await Promise.all([probe(srv.url, 'Haas-ja-v1.0', { now }), probe(srv.url, 'Haas-ja-v1.0', { now }), probe(srv.url, 'Haas-ja-v1.0', { now })]);
  assert.deepEqual([a, b, c], Array(3).fill({ reachable: true, modelFound: true }));
  assert.equal(srv.seen.length, 1, '同時三個呼叫只送一個請求');
  clock += liveHaas.PROBE_TTL_MS - 1;
  await probe(srv.url, 'Haas-ja-v1.0', { now });
  assert.equal(srv.seen.length, 1, '5 秒內用快取');
  clock += 2;
  await probe(srv.url, 'Haas-ja-v1.0', { now });
  assert.equal(srv.seen.length, 2, '過了 5 秒重新問');
  a.reachable = false;
  assert.equal((await probe(srv.url, 'Haas-ja-v1.0', { now })).reachable, true, '回傳的是複本，改它不影響快取');
});

test('probe：連不上、回 500、不是 JSON、回應超過 64 KB、逾時、轉址 → reachable:false（不跟隨轉址）；位址不合規則 → 不送任何請求', async (t) => {
  liveHaas._clearProbeCache();
  assert.deepEqual(await probe(`http://127.0.0.1:${await closedPort()}`, 'Haas-ja-v1.0'), { reachable: false, modelFound: false });
  const s500 = await fakeHaas(t, (req, res) => { res.statusCode = 500; res.end('{"data":[{"id":"Haas-ja-v1.0"}]}'); });
  assert.deepEqual(await probe(s500.url, 'Haas-ja-v1.0'), { reachable: false, modelFound: false });
  const junk = await fakeHaas(t, (req, res) => res.end('<html>'));
  assert.deepEqual(await probe(junk.url, 'Haas-ja-v1.0'), { reachable: false, modelFound: false });
  const big = await fakeHaas(t, (req, res) => res.end(JSON.stringify({ data: [{ id: 'Haas-ja-v1.0' }], pad: 'x'.repeat(70000) })));
  assert.deepEqual(await probe(big.url, 'Haas-ja-v1.0'), { reachable: false, modelFound: false });
  const slow = await fakeHaas(t, () => { /* 不回應 */ });
  const t0 = Date.now();
  assert.deepEqual(await probe(slow.url, 'Haas-ja-v1.0', { timeoutMs: 150 }), { reachable: false, modelFound: false });
  assert.ok(Date.now() - t0 < 2000, '逾時就放棄');
  const target = await fakeHaas(t, okModels(['Haas-ja-v1.0']));
  const redirect = await fakeHaas(t, (req, res) => { res.statusCode = 302; res.setHeader('Location', `${target.url}/v1/models`); res.end(); });
  assert.deepEqual(await probe(redirect.url, 'Haas-ja-v1.0'), { reachable: false, modelFound: false });
  assert.equal(target.seen.length, 0, '不跟隨轉址');
  // 不合規則的位址／模型名：直接回 false，一個請求都不送
  const ok = await fakeHaas(t, okModels(['Haas-ja-v1.0']));
  for (const [u, m] of [[`${ok.url}/v1`, 'Haas-ja-v1.0'], [ok.url.replace('http:', 'https:'), 'Haas-ja-v1.0'], ['http://192.168.1.1:8080', 'Haas-ja-v1.0'], [ok.url, 'bad model'], [null, 'Haas-ja-v1.0']]) {
    assert.deepEqual(await probe(u, m), { reachable: false, modelFound: false }, String(u));
  }
  assert.equal(ok.seen.length, 0);
});

test('probe：不走代理——設了 HTTP_PROXY／ALL_PROXY 環境變數，請求還是直接到本機服務', async (t) => {
  liveHaas._clearProbeCache();
  const proxy = await fakeHaas(t, (req, res) => res.end('{"data":[]}'));
  const srv = await fakeHaas(t, okModels(['Haas-ja-v1.0']));
  const saved = {};
  for (const k of ['HTTP_PROXY', 'http_proxy', 'ALL_PROXY']) { saved[k] = process.env[k]; process.env[k] = proxy.url; }
  t.after(() => { for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; } });
  assert.deepEqual(await probe(srv.url, 'Haas-ja-v1.0'), { reachable: true, modelFound: true });
  assert.equal(proxy.seen.length, 0);
  assert.equal(srv.seen.length, 1);
  assert.equal(srv.seen[0].headers.host, `127.0.0.1:${srv.port}`);
});

test('probe force：不用快取、不共用進行中的請求——先探失敗（快取住 reachable:false）→ 服務開了 → force 立刻看到；之後一般探測也拿到新結果', async (t) => {
  liveHaas._clearProbeCache();
  const port = await closedPort();
  const url = `http://127.0.0.1:${port}`;
  let clock = 1000;
  const now = () => clock;
  assert.deepEqual(await probe(url, 'Haas-ja-v1.0', { now }), { reachable: false, modelFound: false });
  const server = http.createServer(okModels(['Haas-ja-v1.0']));
  await new Promise((r) => server.listen(port, '127.0.0.1', r));
  t.after(() => new Promise((r) => { server.closeAllConnections?.(); server.close(r); }));
  assert.deepEqual(await probe(url, 'Haas-ja-v1.0', { now }), { reachable: false, modelFound: false }, '一般探測 5 秒內用快取（還是舊的）');
  assert.deepEqual(await probe(url, 'Haas-ja-v1.0', { now, force: true }), { reachable: true, modelFound: true }, 'force 不看快取');
  assert.deepEqual(await probe(url, 'Haas-ja-v1.0', { now }), { reachable: true, modelFound: true }, 'force 的結果寫回快取');
  clock += 1;
  // 一般探測進行中時來一個 force：force 自己送請求，一般探測的共用請求不被搶走
  const slowSrv = await fakeHaas(t, (req, res) => setTimeout(() => okModels(['Haas-ja-v1.0'])(req, res), 80));
  const a = probe(slowSrv.url, 'Haas-ja-v1.0', { now });
  const b = probe(slowSrv.url, 'Haas-ja-v1.0', { now, force: true });
  const c = probe(slowSrv.url, 'Haas-ja-v1.0', { now });
  assert.deepEqual(await Promise.all([a, b, c]), Array(3).fill({ reachable: true, modelFound: true }));
  assert.equal(slowSrv.seen.length, 2, '一般探測共用一個請求、force 另送一個');
});

// ---- 設定 ----

test('設定：三個新鍵的預設值與列舉；舊的 config.json 沒有這些鍵 → 載入時補預設', async () => {
  assert.deepEqual([...LIVE_ASR_ENGINES], ['whisper', 'haas']);
  const d = defaultConfig().live;
  assert.deepEqual([d.asrEngine, d.haasUrl, d.haasModel], ['whisper', 'http://127.0.0.1:8080', 'Haas-ja-v1.0']);
  assert.deepEqual([...LIVE_LOCAL_KEYS], [...LIVE_LOCAL_PATH_KEYS, 'haasUrl', 'haasModel']);
  const p = freshPath('old');
  const old = baseConfig();
  for (const k of ['asrEngine', 'haasUrl', 'haasModel']) delete old.live[k];
  fs.writeFileSync(p, JSON.stringify(old));
  const { config } = await loadOrCreateConfig(p);
  assert.deepEqual([config.live.asrEngine, config.live.haasUrl, config.live.haasModel], ['whisper', 'http://127.0.0.1:8080', 'Haas-ja-v1.0']);
  assert.equal(config.live.whisperModel, old.live.whisperModel, '其他鍵照舊');
});

test('設定：驗證——asrEngine 只收 whisper｜haas；haasUrl 照位址規則（通過就存正規化後的寫法）、埠不可等於伺服器的埠；haasModel 照模型名規則', () => {
  assert.deepEqual(liveErrors({}), []);
  assert.deepEqual(liveErrors({ asrEngine: 'haas' }), []);
  for (const bad of ['Haas', 'plamo', '', null, 1]) assert.deepEqual(liveErrors({ asrEngine: bad }), ['live.asrEngine'], JSON.stringify(bad));
  for (const [input, want] of URL_CASES) {
    const r = validateSettings(baseConfig({ haasUrl: input }));
    if (want === null) assert.deepEqual(r.errors.map((e) => e.path), ['live.haasUrl'], JSON.stringify(input));
    else { assert.deepEqual(r.errors, [], JSON.stringify(input)); assert.equal(r.value.live.haasUrl, want); }
  }
  assert.deepEqual(liveErrors({ asrEngine: 'haas', haasUrl: 'http://127.0.0.1:9100' }, { port: 9100 }), ['live.haasUrl'], '選了 Haas：和伺服器同一個埠');
  assert.deepEqual(liveErrors({ asrEngine: 'haas', haasUrl: 'http://127.0.0.1:9100' }, { port: 9101 }), []);
  // 沒選 Haas：伺服器剛好開在預設 Haas 埠（舊設定檔 port=8080 升級後補進預設 haasUrl）也要能啟動、能改埠（Codex 審 diff）
  assert.deepEqual(liveErrors({ haasUrl: 'http://127.0.0.1:9100' }, { port: 9100 }), []);
  assert.deepEqual(liveErrors({}, { port: 8080 }), [], '預設 haasUrl 是 8080、伺服器也開在 8080、引擎是 whisper');
  assert.deepEqual(liveErrors({ asrEngine: 'haas' }, { port: 8080 }), ['live.haasUrl'], '這時切到 Haas 才擋');
  for (const bad of ['', 'bad model', 'x'.repeat(65), null]) assert.deepEqual(liveErrors({ haasModel: bad }), ['live.haasModel'], JSON.stringify(bad));
  const msg = validateSettings(baseConfig({ haasUrl: 'http://user:secretpw@127.0.0.1:8080' })).errors[0].message;
  assert.ok(!msg.includes('secretpw'), '錯誤訊息不含輸入值');
});

test('設定（使用者決定）：haasUrl／haasModel 只能手動改 config.json——設定頁與腳本拿到的設定裡沒有、PUT 送來是「不認得的欄位」、store.update／mutate 帶了也保留原值；asrEngine 可以改', async () => {
  for (const pub of [toPublicSettings(baseConfig()), toResponseSettings(baseConfig())]) {
    assert.equal(pub.live.asrEngine, 'whisper');
    assert.equal('haasUrl' in pub.live, false);
    assert.equal('haasModel' in pub.live, false);
  }
  assert.deepEqual(sanitizePatch({ live: { asrEngine: 'haas' } }), { errors: [], patch: { live: { asrEngine: 'haas' } } });
  assert.deepEqual(sanitizePatch({ live: { haasUrl: 'http://127.0.0.1:9999' } }).errors.map((e) => e.path), ['live.haasUrl']);
  assert.deepEqual(sanitizePatch({ live: { haasModel: 'evil' } }).errors.map((e) => e.path), ['live.haasModel']);
  // 手動寫在檔案裡的值：載入後照用（localhost 正規化），之後任何更新都動不到
  const p = freshPath('manual');
  fs.writeFileSync(p, JSON.stringify(baseConfig({ haasUrl: 'http://localhost:9000/', haasModel: 'My-Model.2' })));
  const { config } = await loadOrCreateConfig(p);
  assert.deepEqual([config.live.haasUrl, config.live.haasModel], ['http://127.0.0.1:9000', 'My-Model.2']);
  const store = createConfigStore(p, config);
  await store.update({ live: { asrEngine: 'haas', haasUrl: 'http://127.0.0.1:6666', haasModel: 'evil' } });
  assert.deepEqual([store.get().live.asrEngine, store.get().live.haasUrl, store.get().live.haasModel], ['haas', 'http://127.0.0.1:9000', 'My-Model.2']);
  await store.mutate(() => ({ live: { haasUrl: 'http://127.0.0.1:7777', haasModel: 'evil2' } }));
  const onDisk = JSON.parse(fs.readFileSync(p, 'utf8')).live;
  assert.deepEqual([onDisk.asrEngine, onDisk.haasUrl, onDisk.haasModel], ['haas', 'http://127.0.0.1:9000', 'My-Model.2']);
  // 檔案裡寫了不合規則的位址：載入時改用預設位址（只收本機）並記一筆（指出是哪個鍵），不採用檔案裡的位址
  const bad = freshPath('bad');
  fs.writeFileSync(bad, JSON.stringify(baseConfig({ haasUrl: 'http://192.168.1.20:8080' })));
  const r = await loadOrCreateConfig(bad);
  assert.equal(r.config.live.haasUrl, liveHaas.DEFAULT_HAAS_URL);
  assert.deepEqual(r.warnings.map((w) => w.path), ['live.haasUrl']);
});

test('設定：config.js 在這兩個欄位旁寫了「為什麼不開放設定頁改」的理由（使用者要求留下來）', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'config.js'), 'utf8');
  const at = src.indexOf('haasUrl: DEFAULT_HAAS_URL');
  assert.ok(at > 0);
  const note = src.slice(src.lastIndexOf('asrEngine:', at), at);
  for (const k of ['只能手動改 config.json', '為什麼不開放設定頁改', '通行碼', '別的連接埠', '檔案寫入權', '以後若要改成設定頁可改']) assert.ok(note.includes(k), k);
});
