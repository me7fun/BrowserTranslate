'use strict';
// 腳本下載路由 GET /userscript/translate.user.js：臨時伺服器（隨機 port、假 claude、臨時設定檔），測完關閉。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const crypto = require('node:crypto');

const { createServer } = require('../server');
const { defaultConfig, deepMerge } = require('../config');

const FAKE = path.join(__dirname, '..', 'test-fixtures', 'fake-claude.js');
const SCRIPT = path.join(__dirname, '..', 'userscript', 'translate.user.js');
const ROUTE = '/userscript/translate.user.js';

let root;
test.before(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'imt-lite-userscript-route-')); });
test.after(() => { fs.rmSync(root, { recursive: true, force: true }); });

// settings：額外寫進 config.json 的設定；reuse：沿用前一台的資料夾與 config.json（模擬重啟，不重寫設定檔）
async function startServer(t, { userscriptPath, settings = {}, reuse } = {}) {
  const dir = reuse ? reuse.dir : fs.mkdtempSync(path.join(root, 'srv-'));
  const configPath = path.join(dir, 'config.json');
  const token = reuse ? reuse.token : crypto.randomBytes(32).toString('hex');
  if (!reuse) {
    const cfg = deepMerge(defaultConfig(), { token, claude: { command: process.execPath, argsPrefix: [FAKE] }, ...settings });
    fs.writeFileSync(configPath, JSON.stringify(cfg, null, 2));
  }
  const htmlPath = path.join(dir, 'settings.html');
  fs.writeFileSync(htmlPath, '<!doctype html><title>t</title>');
  const logs = [];
  const log = { info: (...a) => logs.push(a.join(' ')), warn: (...a) => logs.push(a.join(' ')) };
  const opts = {
    configPath, cacheDir: path.join(dir, 'cache'), settingsHtmlPath: htmlPath, port: 0, log,
    claudeCwd: path.join(dir, 'cwd'),
    childEnv: { FAKE_CLAUDE_LOG: path.join(dir, 'fake.log'), FAKE_CLAUDE_VERSION: 'fake-9.9.9' },
  };
  if (userscriptPath !== undefined) opts.userscriptPath = userscriptPath;
  const srv = await createServer(opts);
  t.after(() => srv.close());
  await srv.isolationReady;
  return { srv, port: srv.port, token, dir, configPath, logs };
}

function request(port, { method = 'GET', path: p = '/', headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({
      host: '127.0.0.1', port, method, path: p, headers: { Host: `127.0.0.1:${port}`, ...headers }, agent: false,
    }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const buf = Buffer.concat(chunks);
        const text = buf.toString('utf8');
        let json;
        try { json = JSON.parse(text); } catch { json = undefined; }
        resolve({ status: res.statusCode, headers: res.headers, buf, text, json });
      });
      res.on('error', reject);
    });
    req.on('error', reject);
    req.end(body === undefined ? undefined : JSON.stringify(body));
  });
}

test('腳本下載路由：標頭、不需通行碼、port 替換、Host、404、授權未變', async (t) => {
  const s = await startServer(t);

  await t.test('不帶通行碼可取得；內容型別與三個標頭；Content-Length 正確', async () => {
    const r = await request(s.port, { path: ROUTE });
    assert.equal(r.status, 200, r.text);
    assert.equal(r.headers['content-type'], 'text/javascript; charset=utf-8');
    assert.equal(r.headers['cache-control'], 'no-store');
    assert.equal(r.headers['x-content-type-options'], 'nosniff');
    assert.equal(Number(r.headers['content-length']), r.buf.length);
    assert.equal(r.headers['access-control-allow-origin'], undefined);
    assert.ok(r.text.includes('// ==UserScript=='));
  });

  await t.test('@downloadURL／@updateURL 的 port 換成實際監聽的 port，其餘內容原樣', async () => {
    const r = await request(s.port, { path: ROUTE });
    const lines = r.text.split(/\r?\n/);
    const dl = lines.filter((l) => /^\/\/\s*@downloadURL\s/.test(l));
    const up = lines.filter((l) => /^\/\/\s*@updateURL\s/.test(l));
    assert.equal(dl.length, 1);
    assert.equal(up.length, 1);
    assert.ok(dl[0].endsWith(`http://127.0.0.1:${s.port}${ROUTE}`), dl[0]);
    assert.ok(up[0].endsWith(`http://127.0.0.1:${s.port}${ROUTE}`), up[0]);
    // 除了這兩行，其餘與磁碟上的檔案逐行相同（例如選單的預設位址不被替換）
    const disk = fs.readFileSync(SCRIPT, 'utf8').split(/\r?\n/);
    assert.equal(lines.length, disk.length);
    const diff = lines.map((l, i) => (l === disk[i] ? null : i)).filter((i) => i !== null);
    if (s.port !== 8787) assert.equal(diff.length, 2);
    for (const i of diff) assert.match(disk[i], /^\/\/\s*@(downloadURL|updateURL)\s/);
  });

  await t.test('Host 不對 → 403', async () => {
    for (const host of [`evil.com:${s.port}`, `localhost:${s.port}`, '127.0.0.1:1']) {
      const r = await request(s.port, { path: ROUTE, headers: { Host: host } });
      assert.equal(r.status, 403, host);
      assert.equal(r.json.error.code, 'FORBIDDEN');
      assert.ok(!r.text.includes('==UserScript=='));
    }
  });

  await t.test('固定路徑：其他路徑 404、非 GET 405', async () => {
    for (const p of ['/userscript/', '/userscript/config.json', '/userscript/../config.json', '/userscript/translate.user.js/x', '/userscript/%2e%2e/config.json']) {
      const r = await request(s.port, { path: p });
      assert.equal(r.status, 404, p);
      assert.equal(r.json.error.code, 'NOT_FOUND');
    }
    const post = await request(s.port, { method: 'POST', path: ROUTE });
    assert.equal(post.status, 405);
    assert.equal(post.headers.allow, 'GET');
  });

  await t.test('沒有新增會交出通行碼的東西：腳本回應不含通行碼', async () => {
    const r = await request(s.port, { path: ROUTE, headers: { 'Sec-Fetch-Site': 'same-origin' } });
    assert.equal(r.status, 200);
    assert.ok(!r.text.includes(s.token));
  });

  await t.test('授權未變：/api/settings 不帶通行碼且非同源仍被拒；/health 仍要通行碼', async () => {
    const cross = await request(s.port, { path: '/api/settings', headers: { 'Sec-Fetch-Site': 'cross-site', Origin: 'https://www.primevideo.com' } });
    assert.equal(cross.status, 403);
    assert.equal(cross.json.error.code, 'FORBIDDEN');
    const none = await request(s.port, { path: '/api/settings' });
    assert.equal(none.status, 401);
    const health = await request(s.port, { path: '/health' });
    assert.equal(health.status, 401);
    const ok = await request(s.port, { path: '/api/settings', headers: { 'X-Token': s.token } });
    assert.equal(ok.status, 200);
  });
});

test('腳本檔不存在 → 404（JSON 錯誤格式）', async (t) => {
  const s = await startServer(t, { userscriptPath: path.join(root, 'no-such-dir', 'translate.user.js') });
  const r = await request(s.port, { path: ROUTE });
  assert.equal(r.status, 404);
  assert.match(r.headers['content-type'], /^application\/json/);
  assert.equal(r.json.error.code, 'USERSCRIPT_MISSING');
  assert.equal(typeof r.json.error.message, 'string');
});

test('每次請求從磁碟讀：改檔不用重啟；port 只換兩個標頭行', async (t) => {
  const file = path.join(root, 'custom.user.js');
  fs.writeFileSync(file, [
    '// ==UserScript==',
    '// @downloadURL  http://127.0.0.1:8787/userscript/translate.user.js',
    '// @updateURL    http://127.0.0.1:8787/userscript/translate.user.js',
    '// ==/UserScript==',
    "const fallback = 'http://127.0.0.1:8787/settings';",
    '',
  ].join('\n'));
  const s = await startServer(t, { userscriptPath: file });
  const a = await request(s.port, { path: ROUTE });
  assert.equal(a.status, 200);
  assert.ok(a.text.includes(`// @downloadURL  http://127.0.0.1:${s.port}/userscript/translate.user.js`));
  assert.ok(a.text.includes(`// @updateURL    http://127.0.0.1:${s.port}/userscript/translate.user.js`));
  assert.ok(a.text.includes("const fallback = 'http://127.0.0.1:8787/settings';"));

  fs.appendFileSync(file, '// 第二版\n');
  const b = await request(s.port, { path: ROUTE });
  assert.ok(b.text.includes('// 第二版'));
});

// ---------------------------------------------------------------------------
// GET /userscript/latest：油猴腳本載入器向伺服器要新版（一律要通行碼；伺服器開關預設開）
// ---------------------------------------------------------------------------

const LATEST = '/userscript/latest';
const hmac = (key, text) => crypto.createHmac('sha256', key).update(text, 'utf8').digest('hex');
const scriptWith = (version, body = "'use strict';\n") => [
  '// ==UserScript==',
  '// @name         imt-lite',
  `// @version      ${version}`,
  '// @downloadURL  http://127.0.0.1:8787/userscript/translate.user.js',
  '// ==/UserScript==',
  body,
].join('\n');

// 回應、log 都不可含通行碼；log 也不可含簽章或程式內容
function assertNoLeak(s, responses, extra = []) {
  for (const r of responses) assert.ok(!r.text.includes(s.token), '回應含通行碼');
  const joined = s.logs.join('\n');
  assert.ok(!joined.includes(s.token), 'log 含通行碼');
  for (const x of extra) assert.ok(!joined.includes(x), 'log 含簽章或程式內容');
}

test('/userscript/latest：授權（沒通行碼／錯通行碼／只有同源標頭都 401）、Host 403、POST 405', async (t) => {
  const s = await startServer(t, { settings: { userscriptAutoUpdate: true } });
  const wrong = s.token.slice(0, -1) + (s.token.endsWith('0') ? '1' : '0');
  const rs = [];
  for (const headers of [{}, { 'X-Token': wrong }, { 'Sec-Fetch-Site': 'same-origin', Origin: `http://127.0.0.1:${s.port}` }]) {
    const r = await request(s.port, { path: LATEST, headers });
    rs.push(r);
    assert.equal(r.status, 401, JSON.stringify(headers));
    assert.equal(r.json.error.code, 'UNAUTHORIZED');
    assert.ok(!r.text.includes('==UserScript=='));
  }
  const host = await request(s.port, { path: LATEST, headers: { Host: `localhost:${s.port}`, 'X-Token': s.token } });
  assert.equal(host.status, 403);
  assert.equal(host.json.error.code, 'FORBIDDEN');
  const post = await request(s.port, { method: 'POST', path: LATEST, headers: { 'X-Token': s.token } });
  assert.equal(post.status, 405);
  assert.equal(post.headers.allow, 'GET');
  assertNoLeak(s, [...rs, host, post]);
});

test('/userscript/latest：正確通行碼 → 200 { version, code, signature, shellNeeded }；簽章與 node:crypto 一致、no-store、沒有 CORS、內容是磁碟原文', async (t) => {
  const s = await startServer(t, { settings: { userscriptAutoUpdate: true } });
  const r = await request(s.port, { path: LATEST, headers: { 'X-Token': s.token } });
  assert.equal(r.status, 200, r.text);
  assert.deepEqual(Object.keys(r.json).sort(), ['code', 'shellNeeded', 'signature', 'version']);
  // shellNeeded＝這一版需要的外殼版本（從檔案裡 const SHELL_NEEDED = N; 那一行讀；設定頁拿它和安裝版的外殼比）
  assert.equal(r.json.shellNeeded, Number(/^const SHELL_NEEDED = (\d+);$/m.exec(r.json.code)[1]));
  assert.equal(r.json.shellNeeded, 1);
  const disk = fs.readFileSync(SCRIPT, 'utf8');
  assert.equal(r.json.code, disk, '不改寫 @downloadURL 的埠號（簽章才不隨埠變動）');
  assert.match(r.json.version, /^\d+\.\d+\.\d+$/);
  assert.ok(disk.includes(`// @version      ${r.json.version}`));
  assert.match(r.json.signature, /^[0-9a-f]{64}$/);
  assert.equal(r.json.signature, hmac(s.token, disk));
  assert.equal(r.headers['cache-control'], 'no-store');
  assert.match(r.headers['content-type'], /^application\/json/);
  assert.equal(r.headers['access-control-allow-origin'], undefined);
  assertNoLeak(s, [r], [r.json.signature, r.json.code.slice(0, 200)]);
});

test('/userscript/latest：每次請求重讀磁碟——改了檔案，下一筆就拿到新的 version／code／signature（含中日文內容）', async (t) => {
  const file = path.join(root, 'latest-reload.user.js');
  fs.writeFileSync(file, scriptWith('1.2.3'));
  const s = await startServer(t, { userscriptPath: file, settings: { userscriptAutoUpdate: true } });
  const a = await request(s.port, { path: LATEST, headers: { 'X-Token': s.token } });
  assert.equal(a.status, 200, a.text);
  assert.equal(a.json.version, '1.2.3');
  const next = scriptWith('1.2.4', "const s = '字幕テスト';\n");
  fs.writeFileSync(file, next);
  const b = await request(s.port, { path: LATEST, headers: { 'X-Token': s.token } });
  assert.equal(b.json.version, '1.2.4');
  assert.equal(b.json.code, next);
  assert.equal(b.json.signature, hmac(s.token, next));
  assert.notEqual(b.json.signature, a.json.signature);
});

test('/userscript/latest：開關關著 → 403 USERSCRIPT_UPDATE_DISABLED；不帶通行碼仍是 401（不透露開關）', async (t) => {
  const s = await startServer(t, { settings: { userscriptAutoUpdate: false } });
  const none = await request(s.port, { path: LATEST });
  assert.equal(none.status, 401);
  const off = await request(s.port, { path: LATEST, headers: { 'X-Token': s.token } });
  assert.equal(off.status, 403);
  assert.equal(off.json.error.code, 'USERSCRIPT_UPDATE_DISABLED');
  assert.ok(!off.text.includes('==UserScript=='));
  assertNoLeak(s, [none, off]);
});

test('/userscript/latest：檔案不存在 404、版本不合法 500、超過 2 MiB 500（剛好 2 MiB 可以）', async (t) => {
  const missing = await startServer(t, { userscriptPath: path.join(root, 'no-such', 'x.user.js'), settings: { userscriptAutoUpdate: true } });
  const m = await request(missing.port, { path: LATEST, headers: { 'X-Token': missing.token } });
  assert.equal(m.status, 404);
  assert.equal(m.json.error.code, 'USERSCRIPT_MISSING');

  const file = path.join(root, 'latest-bad.user.js');
  const s = await startServer(t, { userscriptPath: file, settings: { userscriptAutoUpdate: true } });
  const get = () => request(s.port, { path: LATEST, headers: { 'X-Token': s.token } });
  for (const v of ['1.2', '1.2.3-beta', '1.2.3.4', 'v1.2.3', '1.2.3+x', `1.2.${'9'.repeat(17)}`]) {
    fs.writeFileSync(file, scriptWith(v));
    const r = await get();
    assert.equal(r.status, 500, v);
    assert.equal(r.json.error.code, 'USERSCRIPT_VERSION_INVALID', v);
  }
  fs.writeFileSync(file, "'use strict';\n// 沒有標頭\n");
  assert.equal((await get()).json.error.code, 'USERSCRIPT_VERSION_INVALID');

  const head = scriptWith('2.0.0', '');
  const limit = 2 * 1024 * 1024;
  fs.writeFileSync(file, head + '/'.repeat(limit - Buffer.byteLength(head)));
  const exact = await get();
  assert.equal(exact.status, 200, '剛好 2 MiB');
  assert.equal(exact.json.version, '2.0.0');
  fs.writeFileSync(file, head + '/'.repeat(limit - Buffer.byteLength(head) + 1));
  const big = await get();
  assert.equal(big.status, 500);
  assert.equal(big.json.error.code, 'USERSCRIPT_TOO_LARGE');
  assertNoLeak(s, [exact, big].map((r) => ({ text: r.status === 200 ? '' : r.text })));
});

test('/userscript/latest：先看檔案大小——超過 2 MiB 直接 500、不把檔案讀進記憶體；stat 之後檔案才變大，讀進來後的長度檢查仍擋下', async (t) => {
  const file = path.join(root, 'latest-stat.user.js');
  const head = scriptWith('2.0.0', '');
  const limit = 2 * 1024 * 1024;
  fs.writeFileSync(file, head + '/'.repeat(limit - Buffer.byteLength(head) + 1));
  const s = await startServer(t, { userscriptPath: file, settings: { userscriptAutoUpdate: true } });
  const get = () => request(s.port, { path: LATEST, headers: { 'X-Token': s.token } });
  // server.js 每次呼叫時才取 fs.promises.readFile／stat，所以在同一個行程裡換掉就觀察得到（測試結束自動還原）
  const readFile = t.mock.method(fs.promises, 'readFile');
  const readsOfScript = () => readFile.mock.calls.filter((c) => path.resolve(String(c.arguments[0])) === path.resolve(file)).length;

  const big = await get();
  assert.equal(big.status, 500);
  assert.equal(big.json.error.code, 'USERSCRIPT_TOO_LARGE');
  assert.equal(readsOfScript(), 0, '超過上限：沒有把檔案讀進記憶體');

  // stat 回報的大小在上限內、實際讀到的超過（stat 與讀取之間檔案變大）→ 仍是 500
  const realStat = fs.promises.stat;
  t.mock.method(fs.promises, 'stat', async function (p, ...rest) {
    const st = await realStat.call(this, p, ...rest);
    return path.resolve(String(p)) === path.resolve(file) ? Object.assign(Object.create(Object.getPrototypeOf(st)), st, { size: 10 }) : st;
  });
  const grown = await get();
  assert.equal(grown.status, 500);
  assert.equal(grown.json.error.code, 'USERSCRIPT_TOO_LARGE');
  assert.equal(readsOfScript(), 1, '這一筆有讀檔，靠讀進來後的長度檢查擋下');
  assertNoLeak(s, [big, grown]);
});

test('/userscript/latest：PUT /api/settings 打開開關 → 寫回 config.json，重啟後仍有效；再關掉回 403', async (t) => {
  const file = path.join(root, 'latest-toggle.user.js');
  fs.writeFileSync(file, scriptWith('3.1.4'));
  const s = await startServer(t, { userscriptPath: file, settings: { userscriptAutoUpdate: false } });
  const get = (srv) => request(srv.port, { path: LATEST, headers: { 'X-Token': s.token } });
  assert.equal((await get(s)).status, 403);
  const put = await request(s.port, {
    method: 'PUT', path: '/api/settings', headers: { 'X-Token': s.token, 'Content-Type': 'application/json' }, body: { userscriptAutoUpdate: true },
  });
  assert.equal(put.status, 200, put.text);
  assert.equal(put.json.settings.userscriptAutoUpdate, true);
  assert.equal((await get(s)).status, 200);
  assert.equal(JSON.parse(fs.readFileSync(s.configPath, 'utf8')).userscriptAutoUpdate, true, '寫回設定檔');
  await s.srv.close();
  const again = await startServer(t, { userscriptPath: file, reuse: s });
  const r = await get(again);
  assert.equal(r.status, 200, '重啟後仍有效');
  assert.equal(r.json.version, '3.1.4');
  const bad = await request(again.port, {
    method: 'PUT', path: '/api/settings', headers: { 'X-Token': s.token, 'Content-Type': 'application/json' }, body: { userscriptAutoUpdate: 'yes' },
  });
  assert.equal(bad.status, 400);
  const off = await request(again.port, {
    method: 'PUT', path: '/api/settings', headers: { 'X-Token': s.token, 'Content-Type': 'application/json' }, body: { userscriptAutoUpdate: false },
  });
  assert.equal(off.status, 200);
  assert.equal((await get(again)).status, 403);
});
