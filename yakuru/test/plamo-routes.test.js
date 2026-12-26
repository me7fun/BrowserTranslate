'use strict';
// 所有翻譯功能可選本機 PLaMo 3（plans/imt-lite-plamo-all.md）的 HTTP 測試：網頁、反白、輸入框、影片字幕選 'plamo' 時回應格式與 Claude 路徑相同、不經 Claude 隔離自檢。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const crypto = require('node:crypto');

const { createServer } = require('../server');
const { defaultConfig, deepMerge } = require('../config');
const { makeKey } = require('../cache');
const webpage = require('../webpage');
const selection = require('../selection');
const subtitles = require('../subtitles');
const { glossaryFingerprint } = require('../plamo-translate');
const { GLOSSARY_FALLBACK_MODEL } = require('../glossary');

const FAKE_CLAUDE = path.join(__dirname, '..', 'test-fixtures', 'fake-claude.js');
const FAKE_LLAMA = path.join(__dirname, '..', 'test-fixtures', 'fake-llama-server.js');
const llamaKids = (s) => [...s.srv.children].filter((c) => (c.spawnargs || []).includes(FAKE_LLAMA)).length;

let root;
test.before(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'yakuru-plamo-routes-')); });
test.after(() => { fs.rmSync(root, { recursive: true, force: true }); });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(cond, label, timeoutMs = 15000) {
  const end = Date.now() + timeoutMs;
  for (;;) {
    if (await cond()) return;
    if (Date.now() > end) throw new Error(`等待逾時：${label}`);
    await sleep(20);
  }
}
async function fastKill(child) {
  if (child.exitCode === null && child.signalCode === null) {
    const closed = new Promise((r) => child.once('close', r));
    try { child.kill(); } catch { }
    await Promise.race([closed, sleep(3000)]);
  }
  return { clean: true };
}
function rawRequest(port, { method = 'GET', path: p = '/', headers = {}, body } = {}) {
  const hdrs = { Host: `127.0.0.1:${port}`, ...headers };
  let payload = null;
  if (body !== undefined) {
    payload = Buffer.from(typeof body === 'string' ? body : JSON.stringify(body));
    if (!Object.keys(hdrs).some((k) => k.toLowerCase() === 'content-type')) hdrs['Content-Type'] = 'application/json';
    hdrs['Content-Length'] = payload.length;
  }
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, method, path: p, headers: hdrs, agent: false });
    req.on('response', (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        let json;
        try { json = JSON.parse(text); } catch { json = undefined; }
        resolve({ status: res.statusCode, headers: res.headers, text, json });
      });
      res.on('error', reject);
    });
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

async function startServer(t, { env = {}, settings = {}, plamo = {}, liveLimits = {} } = {}) {
  const dir = fs.mkdtempSync(path.join(root, 'srv-'));
  const configPath = path.join(dir, 'config.json');
  const token = `QZTOKEN${crypto.randomBytes(24).toString('hex')}`;
  const cfg = deepMerge(defaultConfig(), { token, claude: { command: process.execPath, argsPrefix: [FAKE_CLAUDE] }, ...settings });
  fs.writeFileSync(configPath, JSON.stringify(cfg, null, 2));
  const scriptPath = path.join(dir, 'translate.user.js');
  fs.writeFileSync(scriptPath, '// ==UserScript==\n// @version 1.0.0\n// ==/UserScript==\n');
  const claudeLog = path.join(dir, 'fake-claude.log');
  const llamaLog = path.join(dir, 'fake-llama.log');
  const logs = [];
  const srv = await createServer({
    configPath, cacheDir: path.join(dir, 'cache'), settingsHtmlPath: path.join(dir, 'settings.html'), userscriptPath: scriptPath,
    port: 0, log: { info: (m) => logs.push(String(m)), warn: (m) => logs.push(String(m)) }, claudeCwd: path.join(dir, 'cwd'), killTree: fastKill,
    childEnv: { FAKE_CLAUDE_LOG: claudeLog, FAKE_CLAUDE_VERSION: 'fake-1.0.0', FAKE_LLAMA_LOG: llamaLog, ...env },
    liveWorkerCommand: () => ({ command: process.execPath, args: ['-e', 'setTimeout(()=>{},1)'], checkExists: true }),
    liveLimits: { plamo: { healthIntervalMs: 10, ...(liveLimits.plamo || {}) }, plamoHost: liveLimits.plamoHost, plamoTranslate: liveLimits.plamoTranslate },
    livePlamoCommand: (c, port) => ({ command: process.execPath, args: [FAKE_LLAMA, '--host', '127.0.0.1', '--port', String(port)], checkExists: [] }),
    livePlamoAvailability: () => ({ serverPath: 'QZS', modelPath: 'QZM', serverFound: plamo.serverFound !== false, modelFound: plamo.modelFound !== false }),
  });
  t.after(() => srv.close());
  await srv.isolationReady;
  const rows = (f) => (fs.existsSync(f) ? fs.readFileSync(f, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
  const s = {
    srv, token, logs, dir,
    claudeTranslations: () => rows(claudeLog).filter((r) => r.kind === 'json'),
    completions: () => rows(llamaLog).filter((r) => r.kind === 'completion'),
    req: (opts) => rawRequest(srv.port, opts),
    auth: (extra = {}) => ({ 'X-Token': token, ...extra }),
  };
  s.post = (p, body) => s.req({ method: 'POST', path: p, headers: s.auth(), body });
  s.put = (body) => s.req({ method: 'PUT', path: '/api/settings', headers: s.auth(), body });
  s.status = async () => (await s.req({ path: '/api/status', headers: s.auth() })).json;
  return s;
}
const ALL_PLAMO = { models: { webpage: 'plamo', selection: 'plamo', input: 'plamo', subtitles: 'plamo' } };

test('設定白名單：網頁、反白、輸入框、影片字幕的模型可以選 plamo；寫作、圖片、直播（models.live）不行；meta.plamoTasks 列出可選的用途', async (t) => {
  const s = await startServer(t);
  for (const k of ['webpage', 'selection', 'input', 'subtitles']) {
    const r = await s.put({ models: { [k]: 'plamo' } });
    assert.equal(r.status, 200, `${k} ${r.text}`);
    assert.equal(r.json.settings.models[k], 'plamo');
  }
  for (const k of ['write', 'image', 'live']) {
    const r = await s.put({ models: { [k]: 'plamo' } });
    assert.equal(r.status, 400, k);
    assert.ok(r.json.error.details.some((d) => d.path === `models.${k}`), k);
  }
  const g = await s.req({ path: '/api/settings', headers: s.auth() });
  assert.deepEqual(g.json.meta.plamoTasks, ['webpage', 'selection', 'input', 'subtitles']);
  assert.deepEqual(g.json.meta.allowedModels, ['opus', 'sonnet', 'haiku'], 'Claude 模型清單不變（寫作、圖片的下拉不會多出 PLaMo）');
});

test('常駐規則（HTTP）：伺服器啟動時已有功能選 PLaMo 就載入；直播字幕改回 Claude 但網頁還選著 → 不停（修訂 1）；/api/status 帶 serverFound／modelFound', async (t) => {
  const s = await startServer(t, { settings: { models: { webpage: 'plamo' }, live: { engine: 'plamo' } }, liveLimits: { plamoHost: { releaseMs: 100 } } });
  await until(async () => (await s.status()).plamo.state === 'loaded', '啟動即載入');
  const st = await s.status();
  assert.deepEqual([st.plamo.features, st.plamo.serverFound, st.plamo.modelFound], [['webpage', 'live'], true, true]);
  assert.equal((await s.put({ live: { engine: 'claude' } })).status, 200);
  await sleep(250);
  assert.equal(llamaKids(s), 1, '直播改回 Claude、網頁還選著：llama-server 不停');
  assert.equal((await s.status()).plamo.state, 'loaded');
  assert.equal((await s.put({ models: { webpage: 'haiku' } })).status, 200);
  await until(() => llamaKids(s) === 0, '全部不選 → 倒數後停');
});

test('網頁翻譯（PLaMo）：回應格式同 Claude（items 同數量同順序、id 原樣、空白段原樣）；不呼叫 claude；快取鍵 model plamo＋詞彙表指紋、思考開關不影響；詞彙表改了不命中舊譯文', async (t) => {
  const s = await startServer(t, { settings: ALL_PLAMO });
  const body = { targetLang: 'zh-TW', items: [{ id: 'a', text: '一段目' }, { id: 7, text: '  ' }, { id: 'c', text: '二段目' }, { id: 'd', text: '一段目' }] };
  const r1 = await s.post('/translate/webpage', body);
  assert.equal(r1.status, 200, r1.text);
  assert.deepEqual(r1.json, { items: [{ id: 'a', text: '譯:一段目' }, { id: 7, text: '  ' }, { id: 'c', text: '譯:二段目' }, { id: 'd', text: '譯:一段目' }] });
  assert.equal(r1.headers['x-cache'], 'MISS');
  assert.equal(s.completions().length, 2, '批內同文字只送一次');
  assert.equal(s.claudeTranslations().length, 0, '不呼叫 claude');
  const cfg = s.srv.store.get();
  const key = webpage.paragraphKey({ model: 'plamo', targetLang: 'zh-TW', text: '一段目', plamoGlossary: glossaryFingerprint(cfg) });
  const hit = await s.srv.cache.get(key);
  assert.deepEqual([hit.model, hit.data.text], ['plamo', '譯:一段目']);
  assert.equal((await s.put({ webpage: { thinking: true } })).status, 200);
  const r2 = await s.post('/translate/webpage', body);
  assert.equal(r2.headers['x-cache'], 'HIT');
  assert.equal(s.completions().length, 2);
  assert.equal((await s.put({ live: { plamoGlossary: [{ source: '一段', target: 'X' }] } })).status, 200);
  const r3 = await s.post('/translate/webpage', body);
  assert.equal(r3.headers['x-cache'], 'MISS');
  assert.equal(s.completions().length, 4);
  assert.equal(s.srv.history.list()[0].model, 'plamo');
});

test('修訂 6 不適用＋一段翻不出來：網頁段落是純文字（沒有行內標記要保留）；某段 PLaMo 翻不出來（重試後仍空白）→ 那段退回原文、不寫成功快取（下次重試），其他段照常', async (t) => {
  const s = await startServer(t, { settings: ALL_PLAMO });
  const body = { targetLang: 'zh-TW', items: [{ id: 1, text: 'QZEMPTY壞段' }, { id: 2, text: '好段' }] };
  const r = await s.post('/translate/webpage', body);
  assert.equal(r.status, 200, r.text);
  assert.deepEqual(r.json.items, [{ id: 1, text: 'QZEMPTY壞段', fallback: true }, { id: 2, text: '譯:好段' }]);
  const fp = glossaryFingerprint(s.srv.store.get());
  assert.equal(await s.srv.cache.get(webpage.paragraphKey({ model: 'plamo', targetLang: 'zh-TW', text: 'QZEMPTY壞段', plamoGlossary: fp })), null, '失敗段不寫快取');
  assert.ok(await s.srv.cache.get(webpage.paragraphKey({ model: 'plamo', targetLang: 'zh-TW', text: '好段', plamoGlossary: fp })));
  const before = s.completions().length;
  await s.post('/translate/webpage', body);
  assert.equal(s.completions().length - before, 2, '下次只重送失敗段（空白→重試共 2 次）');
  assert.ok(s.logs.some((l) => l.includes('退回原文') && !l.includes('壞段')), 'log 只記代碼不記原文');
});

test('Claude 隔離自檢不通過：PLaMo 路徑（網頁、反白、輸入框、影片字幕）照常翻譯；Claude 路徑（寫作）照舊 503', async (t) => {
  const s = await startServer(t, { settings: ALL_PLAMO, env: { FAKE_CLAUDE_INIT: 'exit' } });
  assert.equal(s.srv.getIsolation().ok, false);
  assert.equal((await s.post('/translate/webpage', { items: [{ id: 1, text: 'あ' }] })).status, 200);
  assert.equal((await s.post('/translate/selection', { text: 'い' })).status, 200);
  assert.equal((await s.post('/translate/input', { text: 'う' })).status, 200);
  assert.equal((await s.post('/translate/subtitles', { cues: [{ id: 1, text: 'え' }] })).status, 200);
  const w = await s.post('/write', { text: 'x', action: 'polish' });
  assert.equal(w.status, 503);
  assert.equal(w.json.error.code, 'ISOLATION_CHECK_FAILED');
});

test('修訂 7 反白（PLaMo）：一般翻譯與單字（字典查詢）都回 { kind:"text", translation, dictionary:false }；串流 start／poll 一次回終結結果；快取鍵不含 context、思考開關', async (t) => {
  const s = await startServer(t, { settings: ALL_PLAMO });
  const a = await s.post('/translate/selection', { text: '今日の天気', context: '今日の天気。散歩シヨウ。' });
  assert.equal(a.status, 200, a.text);
  assert.deepEqual(a.json, { kind: 'text', translation: '譯:今日の天気', dictionary: false });
  const w = await s.post('/translate/selection', { text: '猫' });
  assert.deepEqual(w.json, { kind: 'text', translation: '譯:猫', dictionary: false }, '單字也不給 reading／senses');
  assert.equal(s.claudeTranslations().length, 0);
  const st = await s.post('/translate/selection/start', { text: '犬が走る' });
  let result;
  if (st.status === 200) result = st.json.result;
  else {
    assert.equal(st.status, 202);
    await until(async () => { const p = await s.post('/translate/selection/poll', { id: st.json.id }); if (p.json.done) { result = p.json.result; return true; } assert.equal(p.json.text, null); return false; }, '取件');
  }
  assert.deepEqual(result, { kind: 'text', translation: '譯:犬が走る', dictionary: false });
  const key = selection.selectionCacheKey({ model: 'plamo', targetLang: 'zh-TW', text: '今日の天気', plamoGlossary: glossaryFingerprint(s.srv.store.get()) });
  assert.deepEqual((await s.srv.cache.get(key)).data, { kind: 'text', translation: '譯:今日の天気' });
  assert.equal((await s.put({ selection: { thinking: true } })).status, 200);
  const again = await s.post('/translate/selection', { text: '今日の天気', context: '別の段落' });
  assert.equal(again.headers['x-cache'], 'HIT');
  assert.equal(again.json.dictionary, false);
});

test('輸入框（PLaMo）：回 { translation, sameLang }；不寫快取、不記紀錄；目標語言照請求', async (t) => {
  const s = await startServer(t, { settings: ALL_PLAMO });
  const r = await s.post('/translate/input', { text: 'コンニチハ', targetLang: 'en' });
  assert.equal(r.status, 200, r.text);
  assert.deepEqual(r.json, { translation: '譯:コンニチハ', sameLang: false });
  assert.ok(s.completions()[0].prompt.endsWith('<|plamo:val|>en<|plamo:msg|>'));
  assert.equal((await s.srv.cache.getStats()).files, 0, '不落地');
  assert.equal(s.srv.history.list().length, 0);
});

test('影片字幕（PLaMo）：cues 格式同 Claude；連續 4 格接成一次送、下一組帶上一組原文＋譯文當上下文；人名對照表當詞彙表；快取鍵含指紋、不含思考；交件／取件照常', async (t) => {
  const s = await startServer(t, { settings: { ...ALL_PLAMO, ticketMode: true } });
  const body = { targetLang: 'zh-TW', title: 'T', cues: [{ id: 'x1', text: '一句' }, { id: 'x2', text: '' }, { id: 'x3', text: '二句' }, { id: 'x4', text: 'タロウ三句' }, { id: 'x5', text: '四句' }], glossary: [{ source: 'タロウ', target: '太郎' }] };
  const r = await s.post('/translate/subtitles', body);
  assert.equal(r.status, 200, r.text);
  assert.deepEqual(r.json.cues, [{ id: 'x1', text: '譯:一句' }, { id: 'x2', text: '' }, { id: 'x3', text: '二句' }, { id: 'x4', text: 'タロウ三句' }, { id: 'x5', text: '四句' }]);
  const c = s.completions();
  assert.equal(c.length, 1, '4 格一次送、空白格不送');
  assert.ok(c[0].prompt.includes('<|plamo:msg|>一句\n二句\nタロウ三句\n四句'), '換行接起來');
  assert.ok(c[0].prompt.includes('<|plamo:index|>タロウ<|plamo:item|>太郎'));
  const req = subtitles.validateRequest(body);
  const key = makeKey({ task: 'subtitles', model: 'plamo', promptVersion: subtitles.PROMPT_VERSION, input: { ...subtitles.cacheInput(req, true), plamoGlossary: glossaryFingerprint(s.srv.store.get()), plamoGroup: 1 } });
  assert.ok(await s.srv.cache.get(key), '快取鍵');
  assert.equal((await s.put({ subtitles: { thinking: false } })).status, 200);
  assert.equal((await s.post('/translate/subtitles', body)).headers['x-cache'], 'HIT', '思考開關不影響 PLaMo 的鍵');
  const sub = await s.post('/translate/subtitles/submit', { ...body, cues: [{ id: 1, text: '新しい' }] });
  let cues = sub.json.cues;
  if (sub.status === 202) {
    await until(async () => { const p = await s.post('/translate/subtitles/poll', { tickets: [sub.json.ticket] }); const x = p.json.results[0]; if (x.status === 'done') { cues = x.cues; return true; } return false; }, '取件');
  }
  assert.deepEqual(cues, [{ id: 1, text: '譯:新しい' }]);
  assert.equal(s.claudeTranslations().length, 0);
});

test('修訂 2 人名對照表：影片字幕選 PLaMo 時仍走 Claude、固定用 Sonnet（常數），快取鍵用 Sonnet', async (t) => {
  assert.equal(GLOSSARY_FALLBACK_MODEL, 'sonnet');
  const s = await startServer(t, { settings: { models: { subtitles: 'plamo' } } });
  const r = await s.post('/translate/glossary', { speakers: ['タロウ'], title: 'T', targetLang: 'zh-TW' });
  assert.equal(r.status, 200, r.text);
  const launch = s.claudeTranslations().find((x) => x.task === 'glossary');
  assert.ok(launch, '走 claude');
  const i = launch.argv.indexOf('--model');
  assert.equal(launch.argv[i + 1], 'sonnet');
  const key = makeKey({ task: 'subtitles-glossary', model: 'sonnet', promptVersion: 'glossary-v1', input: { speakers: ['タロウ'], title: 'T', targetLang: 'zh-TW' } });
  assert.equal((await s.srv.cache.get(key)).model, 'sonnet');
  assert.equal(s.completions().length, 0, '不送 PLaMo');
});

test('修訂 5 錯誤碼：缺檔 → 各功能 503 PLAMO_MISSING（不靜默退回 Claude）；整個請求期限到 → 504 TIMEOUT；排隊滿 → 503 QUEUE_FULL；/api/plamo/reload 沒人選 409、有人選 200', async (t) => {
  const m = await startServer(t, { settings: ALL_PLAMO, plamo: { modelFound: false } });
  for (const [p, b] of [['/translate/webpage', { items: [{ id: 1, text: 'a' }] }], ['/translate/selection', { text: 'a' }], ['/translate/input', { text: 'a' }], ['/translate/subtitles', { cues: [{ id: 1, text: 'a' }] }]]) {
    const r = await m.post(p, b);
    assert.deepEqual([r.status, r.json.error.code], [503, 'PLAMO_MISSING'], p);
  }
  assert.equal(m.claudeTranslations().length, 0);
  assert.equal((await m.status()).plamo.modelFound, false);
  const s = await startServer(t, { settings: { ...ALL_PLAMO, timeouts: { selection: 1 } }, env: { FAKE_LLAMA_SLOW_MS: '5000' } });
  await until(async () => (await s.status()).plamo.state === 'loaded', 'loaded');
  const t0 = Date.now();
  const r = await s.post('/translate/selection', { text: 'QZSLOW' });
  assert.deepEqual([r.status, r.json.error.code], [504, 'TIMEOUT']);
  assert.ok(Date.now() - t0 < 3000, String(Date.now() - t0));
  const q = await startServer(t, { settings: ALL_PLAMO, liveLimits: { plamo: { maxLanes: 0 } } });
  const full = await q.post('/translate/webpage', { items: [{ id: 1, text: 'a' }] });
  assert.deepEqual([full.status, full.json.error.code], [503, 'QUEUE_FULL']);
  const reload = (srv) => srv.req({ method: 'POST', path: '/api/plamo/reload', headers: srv.auth(), body: {} });
  const n = await startServer(t);
  const r409 = await reload(n);
  assert.deepEqual([r409.status, r409.json.error.code], [409, 'PLAMO_NOT_WANTED']);
  assert.equal((await n.req({ method: 'POST', path: '/api/plamo/reload', headers: {}, body: {} })).status, 401);
  const r200 = await reload(q);
  assert.equal(r200.status, 200, r200.text);
  assert.equal(typeof r200.json.plamo.state, 'string');
});

test('修訂 3 斷線取消：網頁一批第一段還在跑時用戶端斷線 → 這批排隊中的其他段不再送 PLaMo；號碼牌 drop 同理', async (t) => {
  const s = await startServer(t, { settings: { ...ALL_PLAMO, ticketMode: true }, env: { FAKE_LLAMA_SLOW_MS: '400' } });
  await until(async () => (await s.status()).plamo.state === 'loaded', 'loaded');
  const payload = Buffer.from(JSON.stringify({ items: [{ id: 1, text: 'QZSLOW一' }, { id: 2, text: '二' }, { id: 3, text: '三' }] }));
  const req = http.request({ host: '127.0.0.1', port: s.srv.port, method: 'POST', path: '/translate/webpage', agent: false,
    headers: { Host: `127.0.0.1:${s.srv.port}`, 'X-Token': s.token, 'Content-Type': 'application/json', 'Content-Length': payload.length } });
  req.on('error', () => {});
  req.end(payload);
  await until(() => s.completions().length === 1, '第一段在跑');
  req.destroy();
  await sleep(800);
  assert.equal(s.completions().length, 1, '斷線後其他段沒送');
  const sub = await s.post('/translate/webpage/submit', { items: [{ id: 1, text: 'QZSLOW甲' }, { id: 2, text: '乙' }] });
  assert.equal(sub.status, 202);
  await until(() => s.completions().length === 2, '甲在跑');
  await s.post('/translate/webpage/poll', { tickets: [sub.json.ticket], drop: [sub.json.ticket], waitMs: 0 });
  await sleep(800);
  assert.equal(s.completions().length, 2, 'drop 後乙沒送');
});

test('修訂 9／修訂 4 伺服器上限：網頁 60 段共 20000 字、單段 4000 字（切句後全部送完）、反白與輸入框各 2000 字、字幕 600 句都完整翻完，不截斷', async (t) => {
  const s = await startServer(t, { settings: { ...ALL_PLAMO, timeouts: { webpage: 120, subtitles: 180 } } });
  const para = (i) => `第${i}段。${'アイウエオカキクケコ。'.repeat(30)}`.slice(0, 333);
  const items = Array.from({ length: 60 }, (_, i) => ({ id: i, text: `${para(i)}${i < 20 ? 'x' : ''}` }));
  assert.ok(items.reduce((n, it) => n + it.text.length, 0) <= 20000);
  let r = await s.post('/translate/webpage', { items });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.json.items.length, 60);
  assert.ok(r.json.items.every((it, i) => it.text === `譯:${items[i].text}`), '60 段都翻完（每段不超過 400 字，一段一次）');
  const big = Array.from({ length: 500 }, (_, i) => `文${String(i).padStart(3, '0')}ヲ書イタ。`).join('').slice(0, 4000);
  assert.equal(big.length, 4000);
  const before = s.completions().length;
  r = await s.post('/translate/webpage', { items: [{ id: 'big', text: big }] });
  assert.equal(r.status, 200, r.text);
  const sent = s.completions().slice(before);
  assert.ok(sent.length >= 10, `切成 ${sent.length} 段`);
  assert.equal(r.json.items[0].text.replace(/譯:/g, ''), big, '接回後與原文相同（假替身只加「譯:」）');
  const t2000 = '本日ハ晴天ナリ。'.repeat(250).slice(0, 2000);
  r = await s.post('/translate/selection', { text: t2000 });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.json.translation.replace(/譯:/g, ''), t2000);
  r = await s.post('/translate/input', { text: t2000, targetLang: 'zh-TW' });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.json.translation.replace(/譯:/g, ''), t2000);
  const cues = Array.from({ length: 600 }, (_, i) => ({ id: i, text: `セリフ${i}` }));
  r = await s.post('/translate/subtitles', { cues });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.json.cues.length, 600);
  assert.ok(r.json.cues.every((c, i) => c.text === (i % 4 === 0 ? `譯:セリフ${i}` : `セリフ${i}`)));
});

test('修訂 5 崩潰自動重啟（真管理器＋假 llama-server）：翻到一半 llama-server 掛掉 → 這筆 503 PLAMO_CRASHED；重啟等待期間來的請求先等、重啟好就翻完', async (t) => {
  const s = await startServer(t, { settings: ALL_PLAMO, liveLimits: { plamoHost: { restartDelaysMs: [300, 600, 900] } } });
  await until(async () => (await s.status()).plamo.state === 'loaded', 'loaded');
  const pid1 = [...s.srv.children][0].pid;
  const r1 = await s.post('/translate/selection', { text: 'QZCRASH' });
  assert.deepEqual([r1.status, r1.json.error.code], [503, 'PLAMO_CRASHED']);
  const t0 = Date.now();
  const r2 = await s.post('/translate/selection', { text: '復活' });
  assert.equal(r2.status, 200, r2.text);
  assert.equal(r2.json.translation, '譯:復活');
  assert.ok(Date.now() - t0 >= 200, '等了重啟');
  const pid2 = [...s.srv.children][0].pid;
  assert.notEqual(pid2, pid1, '換了一個新的 llama-server');
  assert.ok(s.logs.some((l) => l.includes('event=plamo-restart-armed attempt=1')));
});

test('決策 a（HTTP）：網頁送「My boss said the window is broken.」→ 提示裡沒有內建直播詞彙表（boss→頭目）；使用者詞彙表照套', async (t) => {
  const s = await startServer(t, { settings: ALL_PLAMO });
  const r = await s.post('/translate/webpage', { items: [{ id: 1, text: 'My boss said the window is broken.' }] });
  assert.equal(r.status, 200, r.text);
  assert.ok(!s.completions()[0].prompt.includes('<|plamo:index|>boss'), '不套 boss→頭目');
  assert.equal((await s.put({ live: { plamoGlossary: [{ source: 'window', target: '窗' }] } })).status, 200);
  await s.post('/translate/webpage', { items: [{ id: 1, text: 'My boss said the window is broken.' }] });
  const p = s.completions().at(-1).prompt;
  assert.ok(p.includes('<|plamo:index|>window<|plamo:item|>窗') && !p.includes('<|plamo:index|>boss'));
});

test('Codex#1 網頁：PLaMo 翻不出來、退回原文的段在回應裡標 fallback:true（同文字的每一筆都標），翻好的段不標；交件／取件也帶著', async (t) => {
  const s = await startServer(t, { settings: { ...ALL_PLAMO, ticketMode: true } });
  const r = await s.post('/translate/webpage', { items: [{ id: 1, text: 'QZEMPTY壞段' }, { id: 2, text: '好段' }, { id: 3, text: 'QZEMPTY壞段' }] });
  assert.equal(r.status, 200, r.text);
  assert.deepEqual(r.json.items, [{ id: 1, text: 'QZEMPTY壞段', fallback: true }, { id: 2, text: '譯:好段' }, { id: 3, text: 'QZEMPTY壞段', fallback: true }]);
  const sub = await s.post('/translate/webpage/submit', { items: [{ id: 'a', text: 'QZEMPTY又壞' }] });
  let items = sub.json.items;
  if (sub.status === 202) {
    await until(async () => { const p = await s.post('/translate/webpage/poll', { tickets: [sub.json.ticket] }); const x = p.json.results[0]; if (x.status === 'done') { items = x.items; return true; } return false; }, '取件');
  }
  assert.deepEqual(items, [{ id: 'a', text: 'QZEMPTY又壞', fallback: true }]);
});

test('行內重排（PLaMo，HTTP）：帶 units 的段落（短的、超過 400 字要切片的）回 inline:true、沒有 noInline，第一次 MISS、再送 HIT；翻不出來的段 fallback、不寫快取；交件／取件也帶 inline；設定關掉後回 noInline', async (t) => {
  const s = await startServer(t, { settings: { ...ALL_PLAMO, ticketMode: true } });
  const M = (n, x) => `⟦${n}⟧${x}⟦/${n}⟧`;
  const short = `${M(1, 'Tokyo')} and ${M(2, 'Kyoto')}`;
  const long = `${'Plain words go here. '.repeat(15)}${M(1, 'Dr. Smith')} met ${M(2, 'R&D')} people. ${'More words follow. '.repeat(10)}${M(3, 'End')}`;
  const body = { targetLang: 'zh-TW', items: [{ id: 'a', text: short, units: 2 }, { id: 'b', text: long, units: 3 }, { id: 'c', text: 'Plain' }] };
  const r1 = await s.post('/translate/webpage', body);
  assert.equal(r1.status, 200, r1.text);
  assert.equal(r1.headers['x-cache'], 'MISS');
  assert.ok(!('noInline' in r1.json));
  const [a, b, c] = r1.json.items;
  assert.deepEqual(a, { id: 'a', text: `譯:${short}`, inline: true });
  assert.deepEqual(c, { id: 'c', text: '譯:Plain' });
  assert.equal(b.inline, true);
  assert.equal(webpage.inlineOk(long, b.text, 3), true);
  assert.ok(b.text.includes(M(1, 'Dr. Smith')) && b.text.includes(M(2, 'R&D')), '標籤換回 ⟦k⟧、實體解回來');
  const sent = s.completions().length;
  assert.ok(sent > 3, '長段落切成幾片送');
  assert.ok(s.completions().every((x) => (x.prompt.match(/<a i=\d+>/g) || []).length === (x.prompt.match(/<\/a>/g) || []).length), '每次送出的標籤都成對');
  const r2 = await s.post('/translate/webpage', body);
  assert.equal(r2.headers['x-cache'], 'HIT');
  assert.deepEqual(r2.json, r1.json);
  assert.equal(s.completions().length, sent);
  assert.ok(s.logs.some((l) => /model=plamo items=3 .* inline=2$/.test(l)), s.logs.join('\n'));
  assert.ok(!s.logs.some((l) => l.includes('Smith') || l.includes('<a i=')), 'log 不印內容');
  const bad = { items: [{ id: 'x', text: `${M(1, 'QZEMPTY')} and ${M(2, 'Kyoto')}`, units: 2 }] };
  const f1 = await s.post('/translate/webpage', bad);
  assert.deepEqual(f1.json, { items: [{ id: 'x', text: bad.items[0].text, fallback: true }] });
  const f2 = await s.post('/translate/webpage', bad);
  assert.equal(f2.headers['x-cache'], 'MISS');
  assert.equal(s.completions().length, sent + 4, '兩次都真的送了（空白→重試，各 2 次）');
  const sub = await s.post('/translate/webpage/submit', { items: [{ id: 'n', text: `${M(1, 'Osaka')} and ${M(2, 'Nara')}`, units: 2 }] });
  let items = sub.json.items;
  if (sub.status === 202) {
    await until(async () => { const p = await s.post('/translate/webpage/poll', { tickets: [sub.json.ticket] }); const x = p.json.results[0]; if (x.status === 'done') { items = x.items; return true; } return false; }, '取件');
  }
  assert.deepEqual(items, [{ id: 'n', text: `譯:${M(1, 'Osaka')} and ${M(2, 'Nara')}`, inline: true }]);
  assert.equal((await s.put({ webpage: { inlineReorder: false } })).status, 200);
  const off = await s.post('/translate/webpage', { items: [{ id: 'a', text: short, units: 2 }] });
  assert.deepEqual(off.json, { items: [{ id: 'a', text: short, fallback: true }], noInline: true });
});

test('Codex#2 詞彙表快照：一批網頁翻到一半改了詞彙表 → 這批後面的段仍用請求開始時的詞彙表翻，寫在同一個（舊）指紋下；下一批才用新的', async (t) => {
  const s = await startServer(t, { settings: { ...ALL_PLAMO, live: { plamoGlossary: [{ source: 'エイム', target: '瞄準' }] } }, env: { FAKE_LLAMA_SLOW_MS: '500' } });
  await until(async () => (await s.status()).plamo.state === 'loaded', 'loaded');
  const oldFp = glossaryFingerprint(s.srv.store.get());
  const pending = s.post('/translate/webpage', { items: [{ id: 1, text: 'QZSLOW甲' }, { id: 2, text: 'エイム乙' }] });
  await until(() => s.completions().length === 1, '第一段在跑');
  assert.equal((await s.put({ live: { plamoGlossary: [{ source: 'エイム', target: '準心' }] } })).status, 200);
  const r = await pending;
  assert.equal(r.status, 200, r.text);
  const p2 = s.completions()[1].prompt;
  assert.ok(p2.includes('<|plamo:index|>エイム<|plamo:item|>瞄準') && !p2.includes('準心'), '用請求開始時的詞彙表');
  assert.ok(await s.srv.cache.get(webpage.paragraphKey({ model: 'plamo', targetLang: 'zh-TW', text: 'エイム乙', plamoGlossary: oldFp })), '寫在舊指紋下');
  await s.post('/translate/webpage', { items: [{ id: 3, text: 'エイム丙' }] });
  assert.ok(s.completions().at(-1).prompt.includes('<|plamo:item|>準心'), '下一批用新的');
});

test('Codex#3 常駐只看模型／引擎選擇、不看功能開關：關掉輸入框翻譯（模型仍選 PLaMo）或停用直播字幕（引擎仍是 plamo）都不釋放', async (t) => {
  const s = await startServer(t, { settings: { models: { input: 'plamo' } }, liveLimits: { plamoHost: { releaseMs: 100 } } });
  await until(async () => (await s.status()).plamo.state === 'loaded', 'loaded');
  assert.equal((await s.put({ input: { enabled: false } })).status, 200);
  await sleep(300);
  assert.equal(llamaKids(s), 1, '輸入框關掉、模型仍選 PLaMo：不釋放');
  assert.deepEqual((await s.status()).plamo.features, ['input']);
  assert.equal((await s.put({ models: { input: 'haiku' }, live: { engine: 'plamo', enabled: false } })).status, 200);
  await sleep(300);
  assert.equal(llamaKids(s), 1, '直播停用、引擎仍是 plamo：不釋放');
  assert.equal((await s.put({ live: { engine: 'claude' } })).status, 200);
  await until(() => llamaKids(s) === 0, '都不選才釋放');
});

test('Codex#5 字幕的前文：取送來的前文最後 2 句（合計有上限）先翻、當第一句的上下文；快取鍵只含實際送進推論的前文', async (t) => {
  const s = await startServer(t, { settings: ALL_PLAMO });
  const body = { targetLang: 'zh-TW', context: [{ text: '前文一' }, { text: '前文二' }, { text: '前文三' }], cues: [{ id: 1, text: '本文' }] };
  const r = await s.post('/translate/subtitles', body);
  assert.equal(r.status, 200, r.text);
  assert.deepEqual(r.json.cues, [{ id: 1, text: '譯:本文' }], '回應只有本文');
  const c = s.completions();
  const last = c.at(-1).prompt;
  assert.ok(last.includes('<|plamo:msg|>前文二') && last.includes('<|plamo:msg|>譯:前文二') && last.includes('<|plamo:msg|>前文三'), '最後 2 句前文（原文＋譯文）當上下文');
  assert.ok(c[0].prompt.includes('<|plamo:msg|>前文二\n前文三'), '前文合成一組先翻');
  assert.ok(!c.some((x) => x.prompt.includes('前文一')), '更早的前文不送');
  const req = subtitles.validateRequest(body);
  const used = { ...req, context: [{ text: '前文二' }, { text: '前文三' }] };
  const key = makeKey({ task: 'subtitles', model: 'plamo', promptVersion: subtitles.PROMPT_VERSION, input: { ...subtitles.cacheInput(used, true), plamoGlossary: glossaryFingerprint(s.srv.store.get()), plamoGroup: 1 } });
  assert.ok(await s.srv.cache.get(key), '快取鍵用實際送進推論的前文');
  const again = await s.post('/translate/subtitles', { ...body, context: [{ text: '別的' }, { text: '前文二' }, { text: '前文三' }] });
  assert.equal(again.headers['x-cache'], 'HIT');
  const long = 'あ'.repeat(250);
  const before = s.completions().length;
  await s.post('/translate/subtitles', { ...body, context: [{ text: long }], cues: [{ id: 2, text: '本文二' }] });
  const sent = s.completions().slice(before);
  assert.equal(sent.length, 1, '超過上限的前文不翻');
  assert.ok(!sent[0].prompt.includes(long));
});

test('Codex 驗收#3 字幕：前文有一句翻失敗（非致命）、要求的句子都翻好 → 照常回應，但不寫字幕快取（下次重試）', async (t) => {
  const s = await startServer(t, { settings: ALL_PLAMO });
  const body = { targetLang: 'zh-TW', context: [{ text: 'QZEMPTY前文' }], cues: [{ id: 1, text: '本文' }] };
  const r = await s.post('/translate/subtitles', body);
  assert.equal(r.status, 200, r.text);
  assert.deepEqual(r.json.cues, [{ id: 1, text: '譯:本文' }]);
  const req = subtitles.validateRequest(body);
  const key = makeKey({ task: 'subtitles', model: 'plamo', promptVersion: subtitles.PROMPT_VERSION, input: { ...subtitles.cacheInput(req, true), plamoGlossary: glossaryFingerprint(s.srv.store.get()), plamoGroup: 1 } });
  assert.equal(await s.srv.cache.get(key), null, '不寫快取');
  const again = await s.post('/translate/subtitles', body);
  assert.equal(again.headers['x-cache'], 'MISS', '下次重試');
});

test('Claude 路徑的快取鍵逐字不變：paragraphKey／selectionCacheKey 沒傳 plamoGlossary 時與加欄位之前的算法相同', () => {
  assert.equal(webpage.paragraphKey({ model: 'haiku', targetLang: 'zh-TW', text: 'x' }),
    makeKey({ task: 'webpage', model: 'haiku', promptVersion: webpage.PROMPT_VERSION, input: { targetLang: 'zh-TW', text: 'x' } }));
  assert.equal(webpage.paragraphKey({ model: 'haiku', targetLang: 'zh-TW', text: 'x', thinking: true }),
    makeKey({ task: 'webpage', model: 'haiku', promptVersion: webpage.PROMPT_VERSION, input: { targetLang: 'zh-TW', text: 'x', thinking: true } }));
  const h = crypto.createHash('sha256').update('ctx', 'utf8').digest('hex');
  assert.equal(selection.selectionCacheKey({ model: 'haiku', targetLang: 'en', text: 'y', context: 'ctx' }),
    makeKey({ task: 'selection', model: 'haiku', promptVersion: selection.PROMPT_VERSION, input: { targetLang: 'en', text: 'y', contextHash: h } }));
});

test('A12 懸浮球面板換網頁模型：meta.webpageModels 依 PLaMo 檔案列出；quick 寫 webpageModel 成功寫檔、改成 plamo 會載入、改走會倒數釋放；不在清單／缺檔選 plamo → 400 不落盤；沒通行碼 401 不落盤', async (t) => {
  const meta = async (s) => (await s.req({ path: '/api/settings', headers: s.auth() })).json.meta.webpageModels;
  const quick = (s, body, headers) => s.req({ method: 'PATCH', path: '/api/settings/quick', headers: headers || s.auth(), body });
  const disk = (s) => JSON.parse(fs.readFileSync(path.join(s.dir, 'config.json'), 'utf8'));

  const missing = await startServer(t, { plamo: { modelFound: false } });
  assert.deepEqual(await meta(missing), ['opus', 'sonnet', 'haiku', 'google'], '缺模型檔：不列 plamo');
  const before = fs.readFileSync(path.join(missing.dir, 'config.json'));
  for (const body of [{ webpageModel: 'plamo' }, { webpageModel: 'gpt' }, { webpageModel: 1 }, { webpageModel: null }, { webpageModel: 'google', targetLang: 'xx' }]) {
    const r = await quick(missing, body);
    assert.equal(r.status, 400, JSON.stringify(body));
    assert.ok(r.json.error.details.some((d) => d.path === (body.targetLang ? 'general.targetLang' : 'webpageModel')), JSON.stringify(body));
  }
  const noTok = await quick(missing, { webpageModel: 'google' }, {});
  assert.equal(noTok.status, 401);
  assert.deepEqual(fs.readFileSync(path.join(missing.dir, 'config.json')), before, '400／401 都不落盤');

  const s = await startServer(t, { liveLimits: { plamoHost: { releaseMs: 100 } } });
  assert.deepEqual(await meta(s), ['opus', 'sonnet', 'haiku', 'plamo', 'google']);
  let r = await quick(s, { webpageModel: 'google' });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.json.settings.models.webpage, 'google');
  assert.ok(!r.text.includes(s.token), '回應不含通行碼');
  assert.equal(disk(s).models.webpage, 'google');
  assert.equal(disk(s).models.selection, defaultConfig().models.selection, '其他用途的模型不動');

  r = await quick(s, { webpageModel: 'plamo' });
  assert.equal(r.status, 200, r.text);
  await until(async () => (await s.status()).plamo.state === 'loaded', '改成 plamo → 載入');
  r = await quick(s, { webpageModel: 'haiku', targetLang: 'ja' });
  assert.equal(r.status, 200, r.text);
  assert.deepEqual([disk(s).models.webpage, disk(s).general.targetLang], ['haiku', 'ja']);
  await until(() => llamaKids(s) === 0, '改走 → 倒數後釋放');
});

// ---------------------------------------------------------------------------
// 譯文檢查（plans/imt-lite-plamo-quality.md 包 2）：假替身一般回「譯:<原文>」，原文平假名夠多時譯文就「殘留平假名」
// ---------------------------------------------------------------------------

test('品質重現：網頁段落「これはテストです」→ 譯文殘留平假名被判壞 → 那段 fallback:true、文字＝原文、不寫快取；同批的好段照常寫快取', async (t) => {
  const s = await startServer(t, { settings: ALL_PLAMO });
  const r = await s.post('/translate/webpage', { targetLang: 'zh-TW', items: [{ id: 1, text: 'これはテストです' }, { id: 2, text: '好段' }] });
  assert.equal(r.status, 200, r.text);
  assert.deepEqual(r.json.items, [{ id: 1, text: 'これはテストです', fallback: true }, { id: 2, text: '譯:好段' }]);
  const fp = glossaryFingerprint(s.srv.store.get());
  assert.equal(await s.srv.cache.get(webpage.paragraphKey({ model: 'plamo', targetLang: 'zh-TW', text: 'これはテストです', plamoGlossary: fp })), null, '壞譯文不寫快取');
  assert.ok(await s.srv.cache.get(webpage.paragraphKey({ model: 'plamo', targetLang: 'zh-TW', text: '好段', plamoGlossary: fp })));
  assert.equal(s.completions().length, 2, '沒帶上下文的段判壞不重試');
  assert.ok(s.logs.some((l) => l.includes('event=plamo-invalid reason=kana caller=webpage')));
  assert.ok(s.logs.some((l) => l.includes('退回原文') && l.includes('PLAMO_INVALID')));
});

test('品質重現：反白「これはテストです」→ 502 PLAMO_INVALID（固定訊息）、沒有快取', async (t) => {
  const s = await startServer(t, { settings: ALL_PLAMO });
  const r = await s.post('/translate/selection', { text: 'これはテストです' });
  assert.deepEqual([r.status, r.json.error.code], [502, 'PLAMO_INVALID']);
  assert.ok(r.json.error.message.includes('沒有翻成目標語言'), r.json.error.message);
  const key = selection.selectionCacheKey({ model: 'plamo', targetLang: 'zh-TW', text: 'これはテストです', plamoGlossary: glossaryFingerprint(s.srv.store.get()) });
  assert.equal(await s.srv.cache.get(key), null);
});

test('品質重現：影片字幕「これはテストです」→ 那句顯示原文、整段不寫快取；前文判壞（contextFailed）也不寫', async (t) => {
  const s = await startServer(t, { settings: ALL_PLAMO });
  const body = { targetLang: 'zh-TW', cues: [{ id: 'a', text: 'これはテストです' }, { id: 'b', text: '二句' }] };
  const r = await s.post('/translate/subtitles', body);
  assert.equal(r.status, 200, r.text);
  assert.deepEqual(r.json.cues, [{ id: 'a', text: 'これはテストです' }, { id: 'b', text: '譯:二句' }]);
  const keyOf = (b) => makeKey({ task: 'subtitles', model: 'plamo', promptVersion: subtitles.PROMPT_VERSION, input: { ...subtitles.cacheInput(subtitles.validateRequest(b), true), plamoGlossary: glossaryFingerprint(s.srv.store.get()), plamoGroup: 1 } });
  assert.equal(await s.srv.cache.get(keyOf(body)), null, '有一句退回 → 整段不寫');
  const ctx = { targetLang: 'zh-TW', context: [{ text: 'これはテストです' }], cues: [{ id: 1, text: '本文' }] };
  const r2 = await s.post('/translate/subtitles', ctx);
  assert.deepEqual(r2.json.cues, [{ id: 1, text: '譯:本文' }]);
  assert.equal(await s.srv.cache.get(keyOf(ctx)), null, '前文判壞 → 不寫');
});

test('品質：輸入框 QZCOPYこれはテストです（目標 zh-TW、模型照抄）→ 502 PLAMO_INVALID（以前回 sameLang:true）', async (t) => {
  const s = await startServer(t, { settings: ALL_PLAMO });
  const r = await s.post('/translate/input', { text: 'QZCOPYこれはテストです', targetLang: 'zh-TW' });
  assert.deepEqual([r.status, r.json.error.code], [502, 'PLAMO_INVALID']);
});

test('品質包 3 讀快取時檢查：網頁快取裡已有的壞譯文（照抄日文）→ 當沒命中、重新推論；使用者在設定頁改過（editedAt）的照用、不推論', async (t) => {
  const s = await startServer(t, { settings: ALL_PLAMO });
  const fp = glossaryFingerprint(s.srv.store.get());
  const keyOf = (text) => webpage.paragraphKey({ model: 'plamo', targetLang: 'zh-TW', text, plamoGlossary: fp });
  const put = (text, dst) => s.srv.cache.set(keyOf(text), { task: 'webpage', model: 'plamo', promptVersion: webpage.PROMPT_VERSION, data: { text: dst }, source: { text, targetLang: 'zh-TW' } });
  await put('これはテストです', 'これはテストです');
  await put('ホロライブです', '是ホロライブ');
  const r = await s.post('/translate/webpage', { targetLang: 'zh-TW', items: [{ id: 1, text: 'これはテストです' }, { id: 2, text: 'ホロライブです' }] });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.headers['x-cache'], 'MISS');
  assert.equal(s.completions().length, 1, '壞的那段重新推論；好的那段照用快取');
  assert.deepEqual(r.json.items, [{ id: 1, text: 'これはテストです', fallback: true }, { id: 2, text: '是ホロライブ' }]);
  assert.ok(s.logs.some((l) => l.includes('event=plamo-cache-invalid') && l.includes('task=webpage') && l.includes('reason=copy')));
  assert.ok(!s.logs.some((l) => l.includes('event=plamo-cache-invalid') && l.includes('これは')), 'log 不含原文');
  await s.srv.cache.update(keyOf('これはテストです'), (e) => ({ ...e, editedAt: new Date().toISOString(), edited: true }));
  const before = s.completions().length;
  const r2 = await s.post('/translate/webpage', { targetLang: 'zh-TW', items: [{ id: 1, text: 'これはテストです' }] });
  assert.equal(r2.headers['x-cache'], 'HIT');
  assert.deepEqual(r2.json.items, [{ id: 1, text: 'これはテストです' }]);
  assert.equal(s.completions().length, before, '不推論');
});

// B18a（plans/yakuru-backlog-batch2.md）：舊遮法切壞的長段落快取 → 當沒命中重翻一次，寫回時標 split:2（之後照常命中）
test('B18a 快取重翻：帶 units、超過 400 字、新舊切法不同、沒有 split 標記的 PLaMo 快取 → 當沒命中、重翻、寫回 data.split=2、log event=plamo-cache-resplit（不含原文）；再送命中；使用者改過、400 字以內、新舊切法相同、不帶 units 的照用', async (t) => {
  const { splitHtmlForPlamo } = require('../plamo-translate');
  const { toHtml } = require('../google-html');
  const s = await startServer(t, { settings: ALL_PLAMO });
  const fp = glossaryFingerprint(s.srv.store.get());
  const M = (n, x) => `⟦${n}⟧${x}⟦/${n}⟧`;
  const keyOf = (text, units) => webpage.paragraphKey({ model: 'plamo', targetLang: 'zh-TW', text, plamoGlossary: fp, units });
  const put = (text, units, dst) => s.srv.cache.set(keyOf(text, units), { task: 'webpage', model: 'plamo', promptVersion: webpage.PROMPT_VERSION, data: { text: dst }, source: { text, targetLang: 'zh-TW', ...(units ? { units } : {}), glossary: true } });
  const lens = (h, o) => splitHtmlForPlamo(h, 400, o).map((x) => x.text.length).join(',');
  const differs = (src) => lens(toHtml(src), { citeAsEnd: false }) !== lens(toHtml(src));
  const tea = `When European potteries in Holland, Germany, and England began making tea wares, they initially imitated the Chinese ${M(1, 'boccaro')} designs.${M(2, '[17]')} However, many English potteries decided not to risk money on the new material and continued manufacturing earthenware and stoneware pots; the famed ${M(3, 'creamware')} services made in Staffordshire reached popularity in the second half of the 18th century.${M(4, '[22]')}`;
  const teaOld = `當荷蘭、德國和英格蘭的歐洲陶瓷廠開始製作茶具時，起初模仿了中國的 ${M(1, 'boccaro')} 設計。${M(2, '[17]')} 然而，許多英格蘭陶瓷廠決定不冒險投入資金購買新材料，而是繼續製造陶瓷和硬陶罐；在斯塔福德郡製作的著名 ${M(3, 'creamware')} 系列在下半葉廣受歡迎。18 世紀的。${M(4, '[22]')}`;
  assert.ok(toHtml(tea).length > 400 && differs(tea), '前提：超過 400 字、新舊切法不同');
  await put(tea, 4, teaOld);
  const r1 = await s.post('/translate/webpage', { targetLang: 'zh-TW', items: [{ id: 1, text: tea, units: 4 }] });
  assert.equal(r1.status, 200, r1.text);
  assert.equal(r1.headers['x-cache'], 'MISS');
  assert.equal(s.completions().length, 2, '重翻（新切法兩片）');
  assert.notEqual(r1.json.items[0].text, teaOld);
  assert.equal(r1.json.items[0].inline, true);
  const saved = await s.srv.cache.get(keyOf(tea, 4));
  assert.equal(saved.data.split, 2, '寫回時標 split:2');
  assert.equal(saved.data.text, r1.json.items[0].text);
  assert.ok(s.logs.some((l) => l.includes('event=plamo-cache-resplit') && l.includes('task=webpage') && l.includes('model=plamo')), s.logs.join('\n'));
  assert.ok(!s.logs.some((l) => l.includes('event=plamo-cache-resplit') && (l.includes('European') || l.includes('陶瓷'))), 'log 不含原文、譯文');
  const r2 = await s.post('/translate/webpage', { targetLang: 'zh-TW', items: [{ id: 1, text: tea, units: 4 }] });
  assert.deepEqual([r2.headers['x-cache'], r2.json], ['HIT', r1.json]);
  assert.equal(s.completions().length, 2);
  const edited = tea.replace('When European', 'When the European');
  await put(edited, 4, teaOld);
  await s.srv.cache.update(keyOf(edited, 4), (e) => ({ ...e, editedAt: new Date().toISOString(), edited: true }));
  const short = `They copied ${M(1, 'boccaro')} designs.${M(2, '[17]')} However, it changed.`;
  const shortDst = `他們模仿了 ${M(1, 'boccaro')} 設計。${M(2, '[17]')} 然而，情況變了。`;
  const same = `${'Plain words go here. '.repeat(15)}${M(1, 'Dr. Smith')} met ${M(2, 'R&D')} people. ${'More words follow. '.repeat(10)}${M(3, 'End')}`;
  const sameDst = `第一段是普通的文字，說明了一些事情。${M(1, 'Dr. Smith')} 見了 ${M(2, 'R&D')} 的人。後面還有一些字。${M(3, 'End')}`;
  const plain = `${tea.replace(/⟦\/?\d⟧/g, '')} More words follow here.`;
  assert.ok(differs(edited) && toHtml(short).length <= 400 && toHtml(same).length > 400 && !differs(same) && plain.length > 400, '前提');
  await put(short, 2, shortDst);
  await put(same, 3, sameDst);
  await put(plain, undefined, '當荷蘭、德國和英格蘭的歐洲陶瓷廠開始製作茶具時，起初模仿了中國的設計。');
  const items = [{ id: 'e', text: edited, units: 4 }, { id: 's', text: short, units: 2 }, { id: 'm', text: same, units: 3 }, { id: 'p', text: plain }];
  const r3 = await s.post('/translate/webpage', { targetLang: 'zh-TW', items });
  assert.equal(r3.status, 200, r3.text);
  assert.equal(r3.headers['x-cache'], 'HIT', JSON.stringify(r3.json));
  assert.equal(s.completions().length, 2, '都不送 PLaMo');
  assert.deepEqual(r3.json.items.map((x) => x.text), [teaOld, shortDst, sameDst, '當荷蘭、德國和英格蘭的歐洲陶瓷廠開始製作茶具時，起初模仿了中國的設計。']);
  assert.equal(s.logs.filter((l) => l.includes('event=plamo-cache-resplit')).length, 1, '只有 Teapot 那一次');
});

// 0.16.12 角括號（plans/yakuru-backlog-batch4.md 問題 1）：快取裡已存的「連結前落單〈」→ 當沒命中重翻一次（不加標記：重翻結果的〈〉一定成對）
test('0.16.12 快取重翻：帶 units、原文沒有〈〉、譯文有配不上對的〈〉的 PLaMo 快取 → 當沒命中、重翻、log event=plamo-cache-angle（不含原文）；再送命中；使用者改過、原文本來有〈〉、譯文成對、不帶 units 的照用', async (t) => {
  const s = await startServer(t, { settings: ALL_PLAMO });
  const fp = glossaryFingerprint(s.srv.store.get());
  const M = (n, x) => `⟦${n}⟧${x}⟦/${n}⟧`;
  const keyOf = (text, units) => webpage.paragraphKey({ model: 'plamo', targetLang: 'zh-TW', text, plamoGlossary: fp, units });
  const put = (text, units, dst) => s.srv.cache.set(keyOf(text, units), { task: 'webpage', model: 'plamo', promptVersion: webpage.PROMPT_VERSION, data: units ? { text: dst, split: 2 } : { text: dst }, source: { text, targetLang: 'zh-TW', ...(units ? { units } : {}), glossary: true } });
  const src = `Illustrations of "${M(1, 'matcha jars')}" refer to ${M(2, 'tea caddies')} made by ${M(3, 'Nōami')} long ago.`;
  const bad = `〈${M(1, '抹茶壺')}〉的插圖指的是〈${M(2, '茶壺')}，由〈${M(3, '能阿美')}很久以前製作。`;
  await put(src, 3, bad);
  const r1 = await s.post('/translate/webpage', { targetLang: 'zh-TW', items: [{ id: 1, text: src, units: 3 }] });
  assert.equal(r1.status, 200, r1.text);
  assert.equal(r1.headers['x-cache'], 'MISS');
  assert.equal(s.completions().length, 1, '重翻');
  assert.notEqual(r1.json.items[0].text, bad);
  assert.equal(r1.json.items[0].inline, true);
  assert.ok(s.logs.some((l) => l.includes('event=plamo-cache-angle') && l.includes('task=webpage') && l.includes('model=plamo')), s.logs.join('\n'));
  assert.ok(!s.logs.some((l) => l.includes('event=plamo-cache-angle') && (l.includes('matcha') || l.includes('抹茶'))), 'log 不含原文、譯文');
  const r2 = await s.post('/translate/webpage', { targetLang: 'zh-TW', items: [{ id: 1, text: src, units: 3 }] });
  assert.deepEqual([r2.headers['x-cache'], r2.json], ['HIT', r1.json], '再送命中（不會永遠 miss）');
  assert.equal(s.completions().length, 1);
  const edited = src.replace('Illustrations', 'The illustrations');
  await put(edited, 3, bad);
  await s.srv.cache.update(keyOf(edited, 3), (e) => ({ ...e, editedAt: new Date().toISOString(), edited: true }));
  const withAngle = `The book 〈Cha${M(1, 'kyō')}〉 by ${M(2, 'Lu Yu')} is old.`;
  const withAngleDst = `〈${M(1, '茶經')}〈由${M(2, '陸羽')}所著，很古老。`;
  const paired = `The term "${M(1, 'matcha')}" comes from ${M(2, 'Japan')} originally.`;
  const pairedDst = `〈${M(1, '抹茶')}〉一詞原本來自${M(2, '日本')}。`;
  const plain = 'Illustrations of matcha jars refer to tea caddies made long ago.';
  const plainDst = '〈抹茶壺的插圖指的是很久以前做的茶壺。';
  await put(withAngle, 2, withAngleDst);
  await put(paired, 2, pairedDst);
  await put(plain, undefined, plainDst);
  const items = [{ id: 'e', text: edited, units: 3 }, { id: 'a', text: withAngle, units: 2 }, { id: 'q', text: paired, units: 2 }, { id: 'p', text: plain }];
  const r3 = await s.post('/translate/webpage', { targetLang: 'zh-TW', items });
  assert.equal(r3.status, 200, r3.text);
  assert.equal(r3.headers['x-cache'], 'HIT', JSON.stringify(r3.json));
  assert.equal(s.completions().length, 1, '都不送 PLaMo');
  assert.deepEqual(r3.json.items.map((x) => x.text), [bad, withAngleDst, pairedDst, plainDst]);
  assert.equal(s.logs.filter((l) => l.includes('event=plamo-cache-angle')).length, 1, '只有第一筆那一次');
});

test('品質包 3 讀快取時檢查：反白快取裡的壞譯文 → 當沒命中、重新推論；影片字幕整段快取裡有一句壞 → 整段當沒命中、重翻', async (t) => {
  const s = await startServer(t, { settings: ALL_PLAMO });
  const fp = glossaryFingerprint(s.srv.store.get());
  const skey = selection.selectionCacheKey({ model: 'plamo', targetLang: 'zh-TW', text: 'ありがとうございます', plamoGlossary: fp });
  await s.srv.cache.set(skey, { task: 'selection', model: 'plamo', promptVersion: selection.PROMPT_VERSION, data: { kind: 'text', translation: '謝謝ございます' } });
  const r = await s.post('/translate/selection', { text: 'ありがとうございます' });
  assert.equal(s.completions().length, 1, '重新推論');
  assert.deepEqual([r.status, r.json.error.code], [502, 'PLAMO_INVALID'], '假替身的回聲譯文也是壞的 → 回錯誤');
  assert.ok(s.logs.some((l) => l.includes('event=plamo-cache-invalid') && l.includes('task=selection') && l.includes('reason=kana')));
  const okKey = selection.selectionCacheKey({ model: 'plamo', targetLang: 'zh-TW', text: 'ありがとう', plamoGlossary: fp });
  await s.srv.cache.set(okKey, { task: 'selection', model: 'plamo', promptVersion: selection.PROMPT_VERSION, data: { kind: 'text', translation: '謝謝' } });
  const ok = await s.post('/translate/selection', { text: 'ありがとう' });
  assert.deepEqual([ok.headers['x-cache'], ok.json.translation], ['HIT', '謝謝']);
  const body = { targetLang: 'zh-TW', cues: [{ id: 'a', text: '一句目' }, { id: 'b', text: 'おはようございます' }] };
  const key = makeKey({ task: 'subtitles', model: 'plamo', promptVersion: subtitles.PROMPT_VERSION, input: { ...subtitles.cacheInput(subtitles.validateRequest(body), true), plamoGlossary: fp, plamoGroup: 1 } });
  await s.srv.cache.set(key, { task: 'subtitles', model: 'plamo', promptVersion: subtitles.PROMPT_VERSION, data: { cues: [{ id: 'a', text: '第一句' }, { id: 'b', text: 'おはようございます' }] } });
  const before = s.completions().length;
  const sub = await s.post('/translate/subtitles', body);
  assert.equal(sub.headers['x-cache'], 'MISS');
  assert.equal(s.completions().length - before, 4, '整段重翻（併送的回聲譯文判壞 → 逐格；第二句帶上下文判壞 → 不帶上下文再一次）');
  assert.deepEqual(sub.json.cues, [{ id: 'a', text: '譯:一句目' }, { id: 'b', text: 'おはようございます' }]);
  const good = { targetLang: 'zh-TW', cues: [{ id: 'a', text: 'おはようございます' }] };
  const gkey = makeKey({ task: 'subtitles', model: 'plamo', promptVersion: subtitles.PROMPT_VERSION, input: { ...subtitles.cacheInput(subtitles.validateRequest(good), true), plamoGlossary: fp, plamoGroup: 1 } });
  await s.srv.cache.set(gkey, { task: 'subtitles', model: 'plamo', promptVersion: subtitles.PROMPT_VERSION, data: { cues: [{ id: 'a', text: '早安' }] } });
  const g = await s.post('/translate/subtitles', good);
  assert.deepEqual([g.headers['x-cache'], g.json.cues], ['HIT', [{ id: 'a', text: '早安' }]]);
});

test('品質包 3：影片字幕讀快取時的檢查用請求的人名對照表當詞條（人名對成原樣不算殘留）', async (t) => {
  const s = await startServer(t, { settings: ALL_PLAMO });
  const fp = glossaryFingerprint(s.srv.store.get());
  const body = { targetLang: 'zh-TW', cues: [{ id: 'a', text: 'みこちゃんがかわいい' }], glossary: [{ source: 'みこちゃん', target: 'みこちゃん' }] };
  const key = makeKey({ task: 'subtitles', model: 'plamo', promptVersion: subtitles.PROMPT_VERSION, input: { ...subtitles.cacheInput(subtitles.validateRequest(body), true), plamoGlossary: fp, plamoGroup: 1 } });
  await s.srv.cache.set(key, { task: 'subtitles', model: 'plamo', promptVersion: subtitles.PROMPT_VERSION, data: { cues: [{ id: 'a', text: 'みこちゃん好可愛' }] } });
  const r = await s.post('/translate/subtitles', body);
  assert.deepEqual([r.headers['x-cache'], r.json.cues], ['HIT', [{ id: 'a', text: 'みこちゃん好可愛' }]]);
  assert.equal(s.completions().length, 0);
});

test('Codex 審查 finding 1：使用者詞彙表把名字對成原樣——反白推論時模型照抄那個名字 → 200 照常回（不是 PLAMO_INVALID）；讀快取時照留名字的舊譯文照常命中', async (t) => {
  const s = await startServer(t, { settings: { ...ALL_PLAMO, live: { plamoGlossary: [{ source: 'QZCOPYさくらみこ', target: 'QZCOPYさくらみこ' }, { source: 'ぺこらちゃん', target: 'ぺこらちゃん' }] } } });
  const r = await s.post('/translate/selection', { text: 'QZCOPYさくらみこ' });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.json.translation, 'QZCOPYさくらみこ');
  const fp = glossaryFingerprint(s.srv.store.get());
  const key = selection.selectionCacheKey({ model: 'plamo', targetLang: 'zh-TW', text: 'ぺこらちゃん', plamoGlossary: fp });
  await s.srv.cache.set(key, { task: 'selection', model: 'plamo', promptVersion: selection.PROMPT_VERSION, data: { kind: 'text', translation: 'ぺこらちゃん' } });
  const before = s.completions().length;
  const hit = await s.post('/translate/selection', { text: 'ぺこらちゃん' });
  assert.deepEqual([hit.headers['x-cache'], hit.json.translation], ['HIT', 'ぺこらちゃん']);
  assert.equal(s.completions().length, before, '不重翻');
});

test('品質：Claude 引擎的路徑不受譯文檢查影響——網頁與反白選 Claude 時，殘留平假名的譯文照常回、照常寫快取；快取裡同樣的譯文照常命中', async (t) => {
  const s = await startServer(t);
  const r = await s.post('/translate/webpage', { targetLang: 'zh-TW', items: [{ id: 1, text: 'これはテストです' }] });
  assert.equal(r.status, 200, r.text);
  assert.deepEqual(r.json.items, [{ id: 1, text: '譯:これはテストです' }]);
  const model = s.srv.store.get().models.webpage;
  assert.notEqual(model, 'plamo');
  const key = webpage.paragraphKey({ model, targetLang: 'zh-TW', text: 'これはテストです' });
  assert.equal((await s.srv.cache.get(key)).data.text, '譯:これはテストです');
  const again = await s.post('/translate/webpage', { targetLang: 'zh-TW', items: [{ id: 1, text: 'これはテストです' }] });
  assert.equal(again.headers['x-cache'], 'HIT');
  const sel = await s.post('/translate/selection', { text: 'これは テストです' });
  assert.equal(sel.status, 200, sel.text);
  assert.equal(sel.json.translation, '譯:これは テストです');
  assert.equal(s.completions().length, 0, '不送 PLaMo');
});

const moSubKey = (s, body) => makeKey({ task: 'subtitles', model: 'plamo', promptVersion: subtitles.PROMPT_VERSION, input: { ...subtitles.cacheInput(subtitles.validateRequest(body), true), plamoGlossary: glossaryFingerprint(s.srv.store.get()), plamoGroup: 1 } });
const msgOf = (text) => `<|plamo:msg|>${text}`;

test('影片字幕（PLaMo、zh-TW）：整句「人稱＋も」固定譯成「我也是」（併送時蓋掉、退回逐格時不送），並以這個譯文當後面句子與前文的上下文', async (t) => {
  const s = await startServer(t, { settings: ALL_PLAMO });
  const body = { targetLang: 'zh-TW', context: [{ text: '私も！' }], cues: [{ id: 1, text: ' 僕も ' }, { id: 2, text: '本文' }, { id: 3, text: 'ｵﾚも。' }, { id: 4, text: 'あたしも!!' }] };
  const r = await s.post('/translate/subtitles', body);
  assert.equal(r.status, 200, r.text);
  assert.deepEqual(r.json.cues, [{ id: 1, text: '我也是' }, { id: 2, text: '譯:本文' }, { id: 3, text: '我也是。' }, { id: 4, text: '我也是！！' }]);
  const c = s.completions();
  assert.equal(c.length, 3, '併送 1 次（回聲判壞再不帶上下文 1 次）→ 退回逐格，只有「本文」單獨送');
  assert.ok(c[0].prompt.includes(msgOf(' 僕も \n本文\nｵﾚも。\nあたしも!!')), '固定短句放進組裡送');
  for (const part of [msgOf('私も！'), msgOf('我也是！'), msgOf(' 僕も '), msgOf('我也是')]) assert.ok(c[2].prompt.includes(part), part);
  assert.equal((await s.srv.cache.get(moSubKey(s, body))).data.cues[0].text, '我也是');
});

test('影片字幕（PLaMo）：快取裡舊的「我也」讀出來時換成「我也是」，不重翻', async (t) => {
  const s = await startServer(t, { settings: ALL_PLAMO });
  const body = { targetLang: 'zh-TW', cues: [{ id: 'a', text: '俺も' }, { id: 'b', text: '本文' }] };
  await s.srv.cache.set(moSubKey(s, body), { task: 'subtitles', model: 'plamo', promptVersion: subtitles.PROMPT_VERSION, data: { cues: [{ id: 'a', text: '我也' }, { id: 'b', text: '本文譯' }] } });
  const r = await s.post('/translate/subtitles', body);
  assert.deepEqual([r.headers['x-cache'], r.json.cues], ['HIT', [{ id: 'a', text: '我也是' }, { id: 'b', text: '本文譯' }]]);
  assert.equal(s.completions().length, 0);
});

test('影片字幕（PLaMo）：使用者對照表（請求的 glossary、設定的 live.plamoGlossary）有同一句時照使用者的；不是整句、沒說完、疑問、其他目標語言不套用', async (t) => {
  const s = await startServer(t, { settings: { ...ALL_PLAMO, live: { plamoGlossary: [{ source: '私も', target: '人家也要' }] } } });
  const sent = async (body) => {
    const before = s.completions().length;
    const r = await s.post('/translate/subtitles', body);
    assert.equal(r.status, 200, r.text);
    assert.ok(!r.json.cues.some((c) => c.text.startsWith('我也是')), r.text);
    return s.completions().slice(before).map((c) => c.prompt).join('\n');
  };
  assert.ok((await sent({ targetLang: 'zh-TW', cues: [{ id: 1, text: '僕も' }], glossary: [{ source: '僕も', target: '本大爺也是' }] })).includes(msgOf('僕も')));
  assert.ok((await sent({ targetLang: 'zh-TW', cues: [{ id: 1, text: '私も！' }] })).includes(msgOf('私も！')));
  for (const text of ['僕も。。。', '僕も。。', '僕も。!', '僕も…', '僕も...', '僕も？', '僕も、', '僕も―', '僕もだ', '君も', 'うちも', '僕 も']) {
    assert.ok((await sent({ targetLang: 'zh-TW', cues: [{ id: 1, text }] })).includes(msgOf(text)), text);
  }
  assert.ok((await sent({ targetLang: 'en', cues: [{ id: 1, text: 'ぼくも' }] })).includes(msgOf('ぼくも')));
});
