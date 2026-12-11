'use strict';
// 設定頁瀏覽與修改網頁翻譯快取的 HTTP API（plans/imt-lite-cache-edit.md）
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');

const { createServer } = require('../server');
const { defaultConfig, deepMerge } = require('../config');
const { createCache, makeKey } = require('../cache');

const FAKE = path.join(__dirname, '..', 'test-fixtures', 'fake-claude.js');
let root;
test.before(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'imt-lite-cache-edit-')); });
test.after(() => { fs.rmSync(root, { recursive: true, force: true }); });

async function start(t) {
  const dir = fs.mkdtempSync(path.join(root, 'srv-'));
  const token = crypto.randomBytes(32).toString('hex');
  const configPath = path.join(dir, 'config.json');
  fs.writeFileSync(configPath, JSON.stringify(deepMerge(defaultConfig(), { token, claude: { command: process.execPath, argsPrefix: [FAKE] } })));
  const htmlPath = path.join(dir, 'settings.html');
  fs.writeFileSync(htmlPath, '<!doctype html><title>t</title>');
  const scriptPath = path.join(dir, 'translate.user.js');
  fs.writeFileSync(scriptPath, '// ==UserScript==\n// @version 1.0.0\n// ==/UserScript==\n');
  const logs = [];
  const log = { info: (m) => logs.push(String(m)), warn: (m) => logs.push(String(m)) };
  const cacheDir = path.join(dir, 'cache');
  const srv = await createServer({
    configPath, cacheDir, settingsHtmlPath: htmlPath, userscriptPath: scriptPath, port: 0, log, claudeCwd: path.join(dir, 'cwd'),
    childEnv: { FAKE_CLAUDE_LOG: path.join(dir, 'fake.log') },
  });
  t.after(() => srv.close());
  await srv.isolationReady;
  const origin = `http://127.0.0.1:${srv.port}`;
  const req = async (method, p, { headers = {}, body } = {}) => {
    const h = { ...headers };
    if (body !== undefined && !h['Content-Type']) h['Content-Type'] = 'application/json';
    const r = await fetch(origin + p, { method, headers: h, body: body === undefined ? undefined : (typeof body === 'string' ? body : JSON.stringify(body)) });
    const text = await r.text();
    let json; try { json = JSON.parse(text); } catch { json = undefined; }
    return { status: r.status, headers: r.headers, text, json };
  };
  const same = { 'Sec-Fetch-Site': 'same-origin', Origin: origin };
  return { srv, req, same, token, logs, cache: createCache(cacheDir) };
}

const key = (n) => makeKey({ task: 'webpage', model: 'sonnet', promptVersion: 'w1', input: { n } });
const put = (cache, k, source, text, task = 'webpage') => cache.set(k, { task, model: 'sonnet', promptVersion: 'w1', data: { text }, source });

test('列出、搜尋、修改、刪除；安全與錯誤處理', async (t) => {
  const s = await start(t);
  const kPlain = key(1); const kMarks = key(2); const kSubs = key(3); const kOdd = key(4);
  await put(s.cache, kPlain, { text: 'Hello world', targetLang: 'zh-TW' }, '哈囉世界');
  await put(s.cache, kMarks, { text: '⟦1⟧Click ⟦/1⟧⟦2⟧here⟦/2⟧', targetLang: 'zh-TW', marks: 2 }, '⟦1⟧點⟦/1⟧⟦2⟧這裡⟦/2⟧');
  await put(s.cache, kSubs, { text: 'x', targetLang: 'zh-TW' }, 'y', 'subtitles');
  await put(s.cache, kOdd, { text: 'Odd', targetLang: 'zh-TW', reflow: true }, '怪');

  await t.test('GET：要同源或通行碼；列出網頁項目並標出能不能改', async () => {
    assert.equal((await s.req('GET', '/api/cache/webpage')).status, 401);
    assert.equal((await s.req('GET', '/api/cache/webpage', { headers: { 'Sec-Fetch-Site': 'cross-site', Origin: 'http://evil.com' } })).status, 403);
    const r = await s.req('GET', '/api/cache/webpage', { headers: s.same });
    assert.equal(r.status, 200, r.text);
    assert.equal(r.json.total, 3, '字幕的項目不列出');
    const byKey = Object.fromEntries(r.json.entries.map((e) => [e.key, e]));
    assert.equal(byKey[kPlain].editable, true);
    assert.equal(byKey[kMarks].editable, true);
    assert.equal(byKey[kOdd].editable, false, '不認得的 source 欄位只列出不能改');
    assert.equal(r.headers.get('cache-control'), 'no-store');
    const q = await s.req('GET', '/api/cache/webpage?q=HELLO&limit=10&offset=0', { headers: { 'X-Token': s.token } });
    assert.deepEqual(q.json.entries.map((e) => e.key), [kPlain]);
  });

  await t.test('GET：參數檢查', async () => {
    for (const qs of ['limit=0', 'limit=101', 'limit=abc', 'offset=-1', 'offset=1.5', `q=${'a'.repeat(201)}`]) {
      const r = await s.req('GET', `/api/cache/webpage?${qs}`, { headers: s.same });
      assert.equal(r.status, 400, qs);
    }
  });

  await t.test('PUT：合格的譯文寫回，翻譯時命中的就是新譯文', async () => {
    const r = await s.req('PUT', `/api/cache/webpage/${kPlain}`, { headers: s.same, body: { text: '你好，世界' } });
    assert.equal(r.status, 200, r.text);
    assert.equal(r.json.text, '你好，世界');
    const e = await s.cache.get(kPlain);
    assert.equal(e.data.text, '你好，世界');
    assert.equal(e.edited, true);
    assert.ok(e.editedAt);
    assert.deepEqual(e.source, { text: 'Hello world', targetLang: 'zh-TW' }, '原文不變');
    assert.ok(s.logs.some((l) => l.includes(`key=${kPlain.slice(0, 8)}`) && l.includes('len=5')));
    assert.ok(!s.logs.some((l) => l.includes('你好，世界')), '紀錄不寫譯文');
    const list = await s.req('GET', '/api/cache/webpage?q=hello', { headers: s.same });
    assert.equal(list.json.entries[0].text, '你好，世界');
    assert.ok(list.json.entries[0].editedAt);
  });

  await t.test('PUT：標記少了、重複、順序錯、空白 → 400 固定訊息，檔案不變', async () => {
    for (const text of ['點這裡', '⟦1⟧點⟦/1⟧⟦1⟧這⟦/1⟧⟦2⟧裡⟦/2⟧', '⟦2⟧這裡⟦/2⟧⟦1⟧點⟦/1⟧', '⟦1⟧點⟦/1⟧這裡', '   ']) {
      const r = await s.req('PUT', `/api/cache/webpage/${kMarks}`, { headers: s.same, body: { text } });
      assert.equal(r.status, 400, text);
      assert.equal(r.json.error.code, 'INVALID_TRANSLATION');
      assert.ok(!r.text.includes(text.trim() || '\u0000'), '錯誤訊息不回填送出的文字');
    }
    assert.equal((await s.cache.get(kMarks)).data.text, '⟦1⟧點⟦/1⟧⟦2⟧這裡⟦/2⟧');
    const ok = await s.req('PUT', `/api/cache/webpage/${kMarks}`, { headers: s.same, body: { text: '⟦1⟧按一下⟦/1⟧⟦2⟧這個連結⟦/2⟧' } });
    assert.equal(ok.status, 200, ok.text);
  });

  await t.test('PUT：字幕項目、不認得的格式 → 409；不存在 → 404；壞內容 → 400／415', async () => {
    assert.equal((await s.req('PUT', `/api/cache/webpage/${kSubs}`, { headers: s.same, body: { text: 'z' } })).status, 409);
    assert.equal((await s.cache.get(kSubs)).data.text, 'y');
    assert.equal((await s.req('PUT', `/api/cache/webpage/${kOdd}`, { headers: s.same, body: { text: 'z' } })).status, 409);
    assert.equal((await s.req('PUT', `/api/cache/webpage/${key(99)}`, { headers: s.same, body: { text: 'z' } })).status, 404);
    assert.equal((await s.req('PUT', `/api/cache/webpage/${kPlain}`, { headers: s.same, body: { text: 1 } })).status, 400);
    assert.equal((await s.req('PUT', `/api/cache/webpage/${kPlain}`, { headers: s.same, body: [] })).status, 400);
    assert.equal((await s.req('PUT', `/api/cache/webpage/${kPlain}`, { headers: { ...s.same, 'Content-Type': 'text/plain' }, body: '{"text":"a"}' })).status, 415);
  });

  await t.test('跨站、沒有 Origin 的 PUT／DELETE → 403，檔案不變', async () => {
    for (const headers of [{ 'Sec-Fetch-Site': 'cross-site', Origin: 'http://evil.com' }, { 'Sec-Fetch-Site': 'same-origin' }]) {
      assert.equal((await s.req('PUT', `/api/cache/webpage/${kPlain}`, { headers, body: { text: '壞' } })).status, 403);
      assert.equal((await s.req('DELETE', `/api/cache/webpage/${kPlain}`, { headers, body: {} })).status, 403);
    }
    assert.equal((await s.cache.get(kPlain)).data.text, '你好，世界');
  });

  await t.test('網址格式：鍵不對 → 404；其他方法 → 405 帶 Allow', async () => {
    assert.equal((await s.req('PUT', '/api/cache/webpage/abc', { headers: s.same, body: { text: 'a' } })).status, 404);
    assert.equal((await s.req('PUT', `/api/cache/webpage/${kPlain.toUpperCase()}`, { headers: s.same, body: { text: 'a' } })).status, 404);
    assert.equal((await s.req('PUT', `/api/cache/webpage/${kPlain}/x`, { headers: s.same, body: { text: 'a' } })).status, 404);
    const g = await s.req('GET', `/api/cache/webpage/${kPlain}`, { headers: s.same });
    assert.equal(g.status, 405);
    assert.equal(g.headers.get('allow'), 'PUT, DELETE');
    assert.equal((await s.req('POST', '/api/cache/webpage', { headers: s.same, body: {} })).status, 405);
  });

  await t.test('DELETE：刪掉網頁項目；字幕項目 409；不存在 404', async () => {
    assert.equal((await s.req('DELETE', `/api/cache/webpage/${kSubs}`, { headers: s.same, body: {} })).status, 409);
    assert.ok(await s.cache.get(kSubs));
    const d = await s.req('DELETE', `/api/cache/webpage/${kPlain}`, { headers: s.same, body: {} });
    assert.equal(d.status, 200, d.text);
    assert.equal(await s.cache.get(kPlain), null);
    assert.equal((await s.req('DELETE', `/api/cache/webpage/${kPlain}`, { headers: s.same, body: {} })).status, 404);
  });
});

// 頁面標題（plans/imt-lite-web-page-title-context.md）：Claude 引擎的短段落 source 多存 pageTitle。
// 設定頁的快取編輯器認得這個欄位 → 列出時 editable:true、source.pageTitle 原樣，修改照純文字規則
test('帶 source.pageTitle 的項目：列出時 editable:true、pageTitle 原樣；PUT 修改成功、source 不變', async (t) => {
  const s = await start(t);
  const k = key(10);
  const source = { text: 'ハチワレ／い', targetLang: 'zh-TW', pageTitle: 'ちいかわクリニック ないぞういろいろマスコット' };
  await put(s.cache, k, source, '小八貓／i');
  const r = await s.req('GET', '/api/cache/webpage', { headers: s.same });
  assert.equal(r.status, 200, r.text);
  const e = r.json.entries.find((x) => x.key === k);
  assert.equal(e.editable, true);
  assert.deepEqual(e.source, source);
  const p = await s.req('PUT', `/api/cache/webpage/${k}`, { headers: s.same, body: { text: '小八貓／胃' } });
  assert.equal(p.status, 200, p.text);
  const saved = await s.cache.get(k);
  assert.equal(saved.data.text, '小八貓／胃');
  assert.deepEqual(saved.source, source, '原文與標題不變');
  assert.equal((await s.req('PUT', `/api/cache/webpage/${k}`, { headers: s.same, body: { text: '   ' } })).status, 400, '照純文字規則：不能是空白');
  assert.ok(!s.logs.some((l) => l.includes('ちいかわクリニック')), 'log 不寫標題');
  // 搜尋標題的片段找得到這筆（cache.js list 也比對 source.pageTitle）
  const found = await s.req('GET', `/api/cache/webpage?q=${encodeURIComponent('クリニック')}`, { headers: s.same });
  assert.equal(found.status, 200, found.text);
  assert.deepEqual(found.json.entries.map((x) => x.key), [k]);
});
