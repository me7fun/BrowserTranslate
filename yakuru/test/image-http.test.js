'use strict';
// 圖片翻譯端點（POST /translate/image/submit、/translate/image/poll）的 HTTP 測試：
// claude 指向假替身（--input-format stream-json 的圖片模式），下載器用 createServer 的 fetchImage 注入（不連網）。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const crypto = require('node:crypto');

const { createServer } = require('../server');
const { fastKill } = require('../test-fixtures/process-check');
const { defaultConfig, deepMerge, ISOLATION_FLAGS } = { ...require('../config'), ...require('../claude') };
const { ImageError } = require('../image-fetch');
const { imageStats } = require('../image');
const imageRender = require('../image-render');
const { setMangaForTests } = require('../image-manga');
const { notManga } = require('../test-fixtures/not-manga');

setMangaForTests(notManga());

// 譯圖產生器替身（這個測試檔的行程內換掉預設 renderer；不啟動 Python）
const RENDERED_B64 = Buffer.from('QZRENDERED-http').toString('base64');
const renderState = { available: true, error: null, calls: 0 };
imageRender.setRendererForTests({
  available: () => renderState.available,
  render: async (opts) => {
    renderState.calls += 1;
    if (renderState.error) throw renderState.error;
    return { mediaType: 'image/png', base64: RENDERED_B64, stats: { blocks: opts.blocks.length } };
  },
});

const FAKE = path.join(__dirname, '..', 'test-fixtures', 'fake-claude.js');
const SAMPLE = fs.readFileSync(path.join(__dirname, 'fixtures', 'image-sample.png'));
const TRUTH = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'image-sample.truth.json'), 'utf8'));
const BLOCKS = TRUTH.blocks.map((b, i) => ({ box: b.box, dir: i === 3 || i === 4 ? 'v' : 'h', src: `QZSRC${i}`, dst: `QZDST${i}` }));

let root;
const allLogs = [];
const allTokens = [];
test.before(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'yakuru-image-http-')); });
test.after(() => { fs.rmSync(root, { recursive: true, force: true }); });

async function until(cond, label, timeoutMs = 8000) {
  const end = Date.now() + timeoutMs;
  for (;;) {
    if (await cond()) return;
    if (Date.now() > end) throw new Error(`等待逾時：${label}`);
    await new Promise((r) => setTimeout(r, 20));
  }
}

// 下載器替身：behaviors[url] = 'hang'｜Error｜Buffer（預設 SAMPLE）；hang 的會照 signal 中止
function fakeFetcher(behaviors = {}) {
  const calls = [];
  const holds = new Map();
  const fn = (url, opts) => {
    calls.push({ url, opts });
    const b = behaviors[url];
    return new Promise((resolve, reject) => {
      const done = (buf) => resolve({ buffer: buf, mediaType: 'image/png', width: 1200, height: 800, bytes: buf.length, host: new URL(url).hostname });
      if (opts.signal) opts.signal.addEventListener('abort', () => reject(new ImageError('IMAGE_FETCH_ABORTED')), { once: true });
      if (b === 'hang') { if (!holds.has(url)) holds.set(url, []); holds.get(url).push(() => done(SAMPLE)); return; }
      if (b instanceof Error) { setImmediate(() => reject(b)); return; }
      setImmediate(() => done(Buffer.isBuffer(b) ? b : SAMPLE));
    });
  };
  return { fn, calls, release: (url) => { for (const r of holds.get(url) || []) r(); holds.delete(url); } };
}

async function startServer(t, { env = {}, settings = {}, fetcher = fakeFetcher(), ticketMode = false, submitGraceMs, useRealFetch = false, mangaLocal } = {}) {
  const dir = fs.mkdtempSync(path.join(root, 'srv-'));
  const configPath = path.join(dir, 'config.json');
  const token = `QZTOKEN${crypto.randomBytes(24).toString('hex')}`;
  allTokens.push(token);
  const cfg = deepMerge(defaultConfig(), { token, ticketMode, claude: { command: process.execPath, argsPrefix: [FAKE] }, ...settings });
  fs.writeFileSync(configPath, JSON.stringify(cfg, null, 2));
  const scriptPath = path.join(dir, 'translate.user.js');
  fs.writeFileSync(scriptPath, '// ==UserScript==\n// @version 1.0.0\n// ==/UserScript==\n');
  const logFile = path.join(dir, 'fake.log');
  const logs = [];
  allLogs.push(logs);
  const log = { info: (m) => logs.push(String(m)), warn: (m) => logs.push(String(m)) };
  const srv = await createServer({
    configPath, cacheDir: path.join(dir, 'cache'), settingsHtmlPath: path.join(dir, 'settings.html'), userscriptPath: scriptPath,
    port: 0, log, submitGraceMs, claudeCwd: path.join(dir, 'cwd'), killTree: fastKill,
    fetchImage: useRealFetch ? undefined : fetcher.fn,
    ...(mangaLocal ? { mangaLocal } : {}),
    childEnv: { FAKE_CLAUDE_LOG: logFile, FAKE_CLAUDE_VERSION: 'fake-1.0.0', FAKE_CLAUDE_IMAGE_BLOCKS: JSON.stringify(BLOCKS), ...env },
  });
  t.after(() => srv.close());
  await srv.isolationReady;
  const s = {
    srv, port: srv.port, token, logs, fetcher,
    launches: () => (fs.existsSync(logFile) ? fs.readFileSync(logFile, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [])
      .filter((r) => r.kind === 'json'),
    req: (opts) => rawRequest(srv.port, opts),
    auth: (extra = {}) => ({ 'X-Token': token, ...extra }),
  };
  s.submit = (b, headers = s.auth()) => s.req({ method: 'POST', path: '/translate/image/submit', headers, body: b });
  s.poll = (b, headers = s.auth()) => s.req({ method: 'POST', path: '/translate/image/poll', headers, body: b });
  s.pollUntilDone = async (ticket) => {
    for (let i = 0; i < 40; i++) {
      const r = await s.poll({ tickets: [ticket], waitMs: 1000 });
      assert.equal(r.status, 200, r.text);
      if (r.json.results[0].status !== 'pending') return r.json.results[0];
    }
    throw new Error('取件一直是 pending');
  };
  return s;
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

let seq = 0;
const imgUrl = (label = 'p') => `https://img.example.com/QZPATH-${label}-${(seq += 1)}.png?sig=QZQUERY${seq}`;
const req = (url, extra = {}) => ({ url, targetLang: 'zh-TW', pageOrigin: 'https://page.example/QZPAGEPATH/1?q=QZPAGEQUERY', ...extra });

// ---------------------------------------------------------------------------

test('安全：沒通行碼／錯通行碼 401、Host 不對 403、非 JSON 415、GET 405；都不下載、不啟動 claude', async (t) => {
  const s = await startServer(t);
  for (const p of ['/translate/image/submit', '/translate/image/poll']) {
    const b = p.endsWith('submit') ? req(imgUrl()) : { tickets: ['0'.repeat(24)] };
    for (const headers of [{}, { 'X-Token': 'wrong' }, { 'Sec-Fetch-Site': 'same-origin', Origin: `http://127.0.0.1:${s.port}` }]) {
      const r = await s.req({ method: 'POST', path: p, headers, body: b });
      assert.equal(r.status, 401, `${p} ${JSON.stringify(headers)}`);
    }
    assert.equal((await s.req({ method: 'POST', path: p, headers: s.auth({ Host: `evil.com:${s.port}` }), body: b })).status, 403);
    assert.equal((await s.req({ method: 'POST', path: p, headers: s.auth({ 'Content-Type': 'text/plain' }), body: JSON.stringify(b) })).status, 415);
    assert.equal((await s.req({ path: p, headers: s.auth() })).status, 405);
  }
  assert.equal(s.fetcher.calls.length, 0);
  assert.equal(s.launches().length, 0);
});

test('ticketMode=false（預設）時圖片端點照常可用（字幕的交件是 404）；未命中 → 202 號碼牌 → 取件拿到 { width, height, blocks, rendered }；claude 參數與輸入正確', async (t) => {
  const url = imgUrl('miss');
  const fetcher = fakeFetcher({ [url]: 'hang' });
  const s = await startServer(t, { fetcher });
  assert.equal((await s.req({ method: 'POST', path: '/translate/subtitles/submit', headers: s.auth(), body: { cues: [] } })).status, 404);
  const r = await s.submit(req(url));
  assert.equal(r.status, 202, r.text);
  assert.deepEqual(Object.keys(r.json).sort(), ['pollWaitMs', 'status', 'ticket']);
  const pending = await s.poll({ tickets: [r.json.ticket], waitMs: 0 });
  assert.equal(pending.json.results[0].status, 'pending');
  fetcher.release(url);
  const res = await s.pollUntilDone(r.json.ticket);
  assert.equal(res.status, 'done');
  assert.equal(res.cached, false);
  assert.deepEqual(res.result, { width: 1200, height: 800, blocks: BLOCKS, rendered: { mediaType: 'image/png', base64: RENDERED_B64 } });
  assert.deepEqual(Object.keys(res).sort(), ['cached', 'result', 'status', 'ticket']);
  assert.equal(s.fetcher.calls.length, 1);
  assert.equal(s.fetcher.calls[0].url, url);
  assert.equal(s.fetcher.calls[0].opts.pageOrigin, 'https://page.example');
  const [launch] = s.launches().filter((l) => l.task === 'image');
  assert.deepEqual(launch.argv.slice(0, 8), ['-p', '--output-format', 'stream-json', '--verbose', '--input-format', 'stream-json', '--model', 'opus']);
  assert.deepEqual(launch.argv.slice(8, 8 + ISOLATION_FLAGS.length), [...ISOLATION_FLAGS]);
  assert.equal(launch.mediaType, 'image/png');
  assert.equal(launch.imageBytes, SAMPLE.length);
  assert.deepEqual(launch.contentTypes, ['image', 'text']);
  assert.equal(launch.thinkingTokens, '0');
  assert.match(launch.prompt, /width=1200, height=800/);
  assert.ok(!launch.prompt.includes('img.example.com') && !launch.prompt.includes('QZ'), '使用者訊息不含網址');
  assert.ok(s.logs.some((l) => /交件 result=pending cached=- urgent=false held=1 task=image/.test(l)), s.logs.join('\n'));
  // 歷史紀錄
  const st = await s.req({ path: '/api/status', headers: s.auth() });
  assert.equal(st.json.history[0].task, 'image');
  assert.equal(st.json.history[0].count, 8);
});

test('快取命中：同網址再交件 → 重新下載、內容快取命中 → 200 done＋X-Cache: HIT（不啟動 claude）；換網址同內容也一樣', async (t) => {
  const s = await startServer(t, { submitGraceMs: 3000 });
  const url = imgUrl('hit');
  const first = await s.submit(req(url));
  assert.equal(first.status, 200, first.text);
  assert.equal(first.headers['x-cache'], 'MISS');
  assert.deepEqual(Object.keys(first.json).sort(), ['result', 'status']);
  const again = await s.submit(req(url));
  assert.equal(again.status, 200);
  assert.equal(again.headers['x-cache'], 'HIT');
  assert.deepEqual(again.json, { status: 'done', result: first.json.result });
  assert.equal(s.fetcher.calls.length, 2, '同網址再交件也重新下載');
  const other = await s.submit(req(imgUrl('hit-other')));
  assert.equal(other.headers['x-cache'], 'HIT');
  assert.equal(s.fetcher.calls.length, 3);
  assert.equal(s.launches().filter((l) => l.task === 'image').length, 1);
});

test('image.enabled=false → 403 FEATURE_DISABLED（不下載、不佔號碼牌）；PUT /api/settings 打開後即可使用', async (t) => {
  const s = await startServer(t, { settings: { image: { enabled: false } }, submitGraceMs: 3000 });
  const r = await s.submit(req(imgUrl()));
  assert.equal(r.status, 403);
  assert.deepEqual(r.json, { error: { code: 'FEATURE_DISABLED', message: '圖片翻譯已在設定裡關閉' } });
  assert.equal(s.fetcher.calls.length, 0);
  const put = await s.req({ method: 'PUT', path: '/api/settings', headers: s.auth(), body: { image: { enabled: true } } });
  assert.equal(put.status, 200, put.text);
  assert.deepEqual(put.json.settings.image, { enabled: true, minSize: 100, thinking: false, follow: true, translator: 'claude' });
  assert.equal((await s.submit(req(imgUrl()))).status, 200);
});

test('請求不合法 → 400；抓不到圖 → IMAGE_FETCH_FAILED 502；真的下載器遇到回送／內網位址 → IMAGE_URL_BLOCKED 400（不連線）', async (t) => {
  const bad = imgUrl('fail');
  const s = await startServer(t, { fetcher: fakeFetcher({ [bad]: new ImageError('IMAGE_FETCH_FAILED', 'status=404') }), submitGraceMs: 3000 });
  for (const b of [{ url: 'ftp://x/QZPATH.png' }, { url: 'http://u:p@x/QZPATH.png' }, {}, { url: imgUrl(), targetLang: 'xx' }, []]) {
    const r = await s.submit(b);
    assert.equal(r.status, 400, JSON.stringify(b));
    assert.ok(!r.text.includes('QZPATH'));
  }
  const f = await s.submit(req(bad));
  assert.equal(f.status, 502);
  assert.deepEqual(f.json, { error: { code: 'IMAGE_FETCH_FAILED', message: '抓不到這張圖' } });
  assert.ok(s.logs.some((l) => /result=IMAGE_FETCH_FAILED.* detail=status=404/.test(l)), s.logs.join('\n'));

  const real = await startServer(t, { useRealFetch: true, submitGraceMs: 3000 });
  for (const url of ['http://127.0.0.1:8787/health', 'http://[::1]/x.png', 'http://169.254.169.254/latest/meta-data/', 'http://2130706433/x.png', 'http://localhost/x.png']) {
    const r = await real.submit(req(url));
    assert.equal(r.status, 400, `${url} ${r.text}`);
    assert.equal(r.json.error.code, 'IMAGE_URL_BLOCKED');
  }
});

test('名額：8 筆慢圖佔滿 → 第 9 筆 503 QUEUE_FULL 且不佔號碼牌；同時字幕與網頁的交件照常成功', async (t) => {
  const behaviors = {};
  const urls = Array.from({ length: 9 }, (_, i) => imgUrl(`slow${i}`));
  for (const u of urls) behaviors[u] = 'hang';
  const fetcher = fakeFetcher(behaviors);
  // 字幕與網頁的 claude 一律卡住（hold 檔不存在）：交件一定發號碼牌，才看得出號碼牌數
  const s = await startServer(t, { fetcher, ticketMode: true, env: { FAKE_CLAUDE_HOLD_FILE: path.join(root, `never-${Date.now()}`) } });
  const tickets = [];
  for (let i = 0; i < 8; i++) {
    const r = await s.submit(req(urls[i]));
    assert.equal(r.status, 202, r.text);
    tickets.push(r.json.ticket);
  }
  assert.ok(s.logs.some((l) => /交件 result=pending cached=- urgent=false held=8 task=image/.test(l)));
  const full = await s.submit(req(urls[8]));
  assert.equal(full.status, 503);
  assert.deepEqual(full.json, { error: { code: 'QUEUE_FULL', message: '進行中的圖片翻譯太多了，請稍後再試' } });
  assert.equal(imageStats(s.srv.queue).jobs, 8);
  // 字幕與網頁照常（held 從 8 變 9：第 9 筆圖片沒有佔號碼牌）
  const sub = await s.req({ method: 'POST', path: '/translate/subtitles/submit', headers: s.auth(), body: { cues: [{ id: 'c1', text: 'こんにちは' }], targetLang: 'zh-TW' } });
  assert.equal(sub.status, 202, sub.text);
  assert.ok(s.logs.some((l) => /交件 result=pending cached=- urgent=false held=9$/.test(l)), s.logs.join('\n'));
  const web = await s.req({ method: 'POST', path: '/translate/webpage/submit', headers: s.auth(), body: { items: [{ id: 'w1', text: 'Hello world' }], targetLang: 'zh-TW' } });
  assert.equal(web.status, 202, web.text);
  assert.ok(s.logs.some((l) => /交件 result=pending cached=- urgent=false held=10 task=webpage$/.test(l)), s.logs.join('\n'));
  // 取件用 drop 丟掉一張 → 取消、名額還回
  const sig = fetcher.calls[0].opts.signal;
  const p = await s.poll({ tickets: [tickets[1]], drop: [tickets[0]], waitMs: 0 });
  assert.equal(p.status, 200);
  assert.equal(sig.aborted, true, '被丟掉的那張中止下載');
  await until(() => imageStats(s.srv.queue).jobs === 7, '名額還回');
  assert.equal((await s.submit(req(urls[8]))).status, 202);
});

test('隔離：圖片那次 claude 的 init 不合格 → 取件拿到 503 ISOLATION_CHECK_FAILED（啟動自檢照常通過）', async (t) => {
  const s = await startServer(t, { submitGraceMs: 0, env: { FAKE_CLAUDE_IMAGE_INIT: '{"tools":["Read"]}' } });
  const r = await s.submit(req(imgUrl('iso')));
  assert.equal(r.status, 202, r.text);
  const res = await s.pollUntilDone(r.json.ticket);
  assert.equal(res.status, 'error');
  assert.equal(res.httpStatus, 503);
  assert.equal(res.error.code, 'ISOLATION_CHECK_FAILED');
  assert.ok(!JSON.stringify(res).includes('Read'));
});

test('claude 失敗時錯誤不帶內容（leak-stderr：原文寫在 stderr）→ 固定代碼與訊息', async (t) => {
  const s = await startServer(t, { env: { FAKE_CLAUDE_MODE: 'leak-stderr' } });
  const r = await s.submit(req(imgUrl('leak')));
  const res = r.status === 202 ? await s.pollUntilDone(r.json.ticket) : { status: 'error', httpStatus: r.status, error: r.json.error };
  assert.equal(res.httpStatus, 502);
  assert.deepEqual(res.error, { code: 'CLAUDE_EXIT_ERROR', message: 'claude 執行失敗' });
  assert.ok(!JSON.stringify(res).includes('QZSRC'));
});

test('譯圖：伺服器沒有譯圖元件 → 503 IMAGE_RENDER_UNAVAILABLE（不啟動 claude）；render 失敗 → 502 IMAGE_RENDER_FAILED；固定代碼與訊息', async (t) => {
  const s = await startServer(t, { submitGraceMs: 3000 });
  renderState.available = false;
  try {
    const r = await s.submit(req(imgUrl('norender')));
    assert.equal(r.status, 503, r.text);
    assert.deepEqual(r.json, { error: { code: 'IMAGE_RENDER_UNAVAILABLE', message: '無法產生譯圖：需要本機 Python 環境（%LOCALAPPDATA%\\Yakuru\\whisper-venv，含 opencv 與 pillow）' } });
    assert.equal(s.launches().filter((l) => l.task === 'image').length, 0);
  } finally {
    renderState.available = true;
  }
  renderState.error = imageRender.renderError('IMAGE_RENDER_FAILED', 'timeout');
  try {
    const r = await s.submit(req(imgUrl('renderfail')));
    const res = r.status === 202 ? await s.pollUntilDone(r.json.ticket) : { httpStatus: r.status, error: r.json.error };
    assert.equal(res.httpStatus, 502);
    assert.deepEqual(res.error, { code: 'IMAGE_RENDER_FAILED', message: '產生譯圖失敗' });
  } finally {
    renderState.error = null;
  }
});

test('關機：有下載卡住的圖片時 close() 照常收尾，下載被中止', async (t) => {
  const url = imgUrl('shutdown');
  const fetcher = fakeFetcher({ [url]: 'hang' });
  const s = await startServer(t, { fetcher });
  const r = await s.submit(req(url));
  assert.equal(r.status, 202);
  await until(() => fetcher.calls.length === 1, '下載中');
  const t0 = Date.now();
  await s.srv.close();
  assert.ok(Date.now() - t0 < 6000);
  assert.equal(fetcher.calls[0].opts.signal.aborted, true);
  assert.equal(imageStats(s.srv.queue).jobs, 0);
});

test('0.14.4 舊腳本連新伺服器：claude 回 120 塊（精簡格式）→ 沒宣告 maxBlocks 的交件拿到前 80 塊＋partial（舊腳本的驗證收得下）；宣告 maxBlocks:200 的拿到全部 120 塊', async (t) => {
  const many = Array.from({ length: 120 }, (_, i) => [10 + (i % 20) * 55, 10 + Math.floor(i / 20) * 30, 60 + (i % 20) * 55, 34 + Math.floor(i / 20) * 30, 'h', `QZSRC${i}`, `QZDST${i}`]);
  const s = await startServer(t, { submitGraceMs: 3000, env: { FAKE_CLAUDE_IMAGE_BLOCKS: JSON.stringify(many) } });
  const url = imgUrl('dense');
  const oldRes = await s.submit(req(url));
  assert.equal(oldRes.status, 200, oldRes.text);
  assert.equal(oldRes.json.result.blocks.length, 80);
  assert.equal(oldRes.json.result.partial, true);
  const us = require('../userscript/translate.user.js');
  const legacyValidate = (r) => (Array.isArray(r.blocks) && r.blocks.length <= 80 ? r : null);   // 0.14.1 的腳本：超過 80 塊整份不收
  assert.ok(legacyValidate(oldRes.json.result));
  const newRes = await s.submit(req(url, { maxBlocks: 200 }));
  assert.equal(newRes.status, 200, newRes.text);
  assert.equal(newRes.headers['x-cache'], 'HIT');
  assert.equal(newRes.json.result.blocks.length, 120);
  assert.equal(newRes.json.result.partial, undefined);
  assert.equal(us.validateImageResult(newRes.json.result).blocks.length, 120);
  assert.equal(s.launches().filter((l) => l.task === 'image').length, 1);
});

// ---------------------------------------------------------------------------
// 交件直接帶圖片內容（plans/yakuru-page-capture.md A）
// ---------------------------------------------------------------------------

const contentReq = (buf = SAMPLE, extra = {}) => ({ imageBase64: buf.toString('base64'), mediaType: 'image/png', targetLang: 'zh-TW', pageOrigin: 'https://page.example/QZPAGEPATH/1?q=QZPAGEQUERY', maxBlocks: 200, ...extra });

test('內容交件：/api/settings 的 meta 帶 imageContent: true；交件不下載、claude 收到的就是交來的位元組；同內容再交件命中快取', async (t) => {
  const s = await startServer(t, { submitGraceMs: 3000 });
  const st = await s.req({ path: '/api/settings', headers: s.auth() });
  assert.equal(st.status, 200);
  assert.equal(st.json.meta.imageContent, true);
  const r = await s.submit(contentReq());
  assert.equal(r.status, 200, r.text);
  assert.equal(r.headers['x-cache'], 'MISS');
  assert.deepEqual(r.json, { status: 'done', result: { width: 1200, height: 800, blocks: BLOCKS, rendered: { mediaType: 'image/png', base64: RENDERED_B64 } } });
  assert.equal(s.fetcher.calls.length, 0, '不下載');
  const [launch] = s.launches().filter((l) => l.task === 'image');
  assert.equal(launch.mediaType, 'image/png');
  assert.equal(launch.imageBytes, SAMPLE.length);
  assert.equal(launch.imageSha, crypto.createHash('sha256').update(SAMPLE).digest('hex').slice(0, 16), '位元組完全相同');
  const again = await s.submit(contentReq());
  assert.equal(again.headers['x-cache'], 'HIT');
  assert.deepEqual(again.json, r.json);
  assert.equal(s.launches().filter((l) => l.task === 'image').length, 1);
  assert.ok(s.logs.some((l) => /圖片翻譯 task=image .*urlHost=- .*result=ok src=content/.test(l)), s.logs.join('\n'));
});

test('選 Claude、元件裝了、漫畫頁：真的啟動 claude 行程只送文字 → 譯文貼回、回譯圖；送出的內容沒有圖；再交件命中快取', async (t) => {
  const workerLog = path.join(root, 'manga-worker.log');
  const s = await startServer(t, {
    submitGraceMs: 5000,
    env: { FAKE_ML_LOG: workerLog },
    mangaLocal: {
      resolve: () => ({ complete: true, vlComplete: false, python: process.execPath, detectorDir: 'D', ocrDir: 'O', lamaCkpt: 'C', vlDir: null }),
      workerCommand: (setup, { reader }) => ({ command: process.execPath, args: [path.join(__dirname, '..', 'test-fixtures', 'fake-manga-local.js'), '--reader', reader] }),
    },
  });
  const rendersBefore = renderState.calls;
  const sub = await s.submit(contentReq());
  const done = sub.status === 202 ? await s.pollUntilDone(sub.json.ticket) : sub.json;
  assert.equal(done.status, 'done', JSON.stringify(done).slice(0, 300));
  assert.deepEqual(done.result.blocks.map((b) => [b.src, b.dst]), [1, 2, 3].map((i) => [`原文${i}`, `譯:原文${i}`]));
  assert.deepEqual(done.result.rendered, { mediaType: 'image/png', base64: SAMPLE.toString('base64') }, 'worker 回的譯圖');
  assert.equal(done.result.partial, undefined);

  const runs = s.launches();
  assert.deepEqual(runs.map((r) => r.task), ['image-text'], '只啟動一次、是只收文字的那種');
  const [sent] = runs;
  assert.ok(!sent.argv.includes('--input-format'), '不是帶圖的輸入格式');
  const [, input] = /<input>\n(.*)\n<\/input>$/s.exec(sent.prompt);
  assert.deepEqual(JSON.parse(input), { targetLang: 'zh-TW', items: [1, 2, 3].map((id) => ({ id, text: `原文${id}` })) });
  assert.ok(!JSON.stringify(sent).includes(SAMPLE.toString('base64').slice(0, 40)));
  assert.equal(sent.thinkingTokens, '0');
  const cmds = fs.readFileSync(workerLog, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
  assert.deepEqual(cmds.map((c) => c.cmd), ['hello', 'analyze', 'render']);
  assert.equal(cmds[1].pageGate, 'single');
  assert.deepEqual(cmds[2].items, [1, 2, 3].map((id) => ({ id, dst: `譯:原文${id}` })));
  assert.equal(renderState.calls, rendersBefore, '一段式的畫圖沒用到');
  assert.ok(!/原文\d/.test(s.logs.join('\n')), 'log 不印原文與譯文');

  const again = await s.submit(contentReq());
  assert.equal(again.headers['x-cache'], 'HIT');
  assert.equal(s.launches().length, 1);
});

const localParts = {
  resolve: () => ({ complete: true, vlComplete: false, python: process.execPath, detectorDir: 'D', ocrDir: 'O', lamaCkpt: 'C', vlDir: null }),
  workerCommand: (setup, { reader }) => ({ command: process.execPath, args: [path.join(__dirname, '..', 'test-fixtures', 'fake-manga-local.js'), '--reader', reader] }),
};
test('接縫走 HTTP：元件裝了 meta 才有 imageJoin；交件、取件拿到補丁與底圖；再交件命中快取；不合法 400（plans/yakuru-webtoon-join.md 第 8 節）', async (t) => {
  const s = await startServer(t, { submitGraceMs: 0, mangaLocal: localParts });
  assert.equal((await s.req({ path: '/api/settings', headers: s.auth() })).json.meta.imageJoin, true);
  const body = { join: { above: { url: imgUrl('up') }, below: { imageBase64: SAMPLE.toString('base64'), mediaType: 'image/png' } }, needBase: ['above', 'below'], targetLang: 'zh-TW', pageOrigin: 'https://page.example', fallbackNotice: true };
  const get = async () => { const r = await s.submit(body); return r.status === 202 ? s.pollUntilDone(r.json.ticket) : { ...r.json, cached: r.headers['x-cache'] === 'HIT' }; };
  const done = await get();
  assert.equal(done.status, 'done', JSON.stringify(done).slice(0, 300));
  const { result } = done;
  assert.deepEqual([result.joined, result.left, result.patches.above.box, result.patches.above.mediaType, result.patches.above.width, result.patches.above.height], [true, 0, [5, 770, 45, 800], 'image/png', 1200, 800]);
  assert.deepEqual([result.originals.above.box, result.originals.above.mediaType, result.originals.above.width, result.originals.below.box], [[5, 770, 45, 800], 'image/png', 1200, [5, 0, 45, 30]]);
  assert.deepEqual(result.bases, { above: { mediaType: 'image/png', base64: SAMPLE.toString('base64') } });
  assert.deepEqual(s.launches().map((r) => r.task), ['image-text']);
  assert.equal((await get()).cached, true);
  assert.equal((await s.submit({ ...body, join: { above: body.join.above } })).status, 400);
  assert.equal((await s.submit({ ...body, url: imgUrl('x') })).status, 400);
  assert.ok(!/原文\d/.test(s.logs.join('\n')));
  const off = await startServer(t, { mangaLocal: { resolve: () => ({ complete: false }) } });
  assert.equal('imageJoin' in (await off.req({ path: '/api/settings', headers: off.auth() })).json.meta, false);
});

for (const translator of ['google', 'plamo']) {
  test(`翻譯引擎選 ${translator}、漫畫本機翻譯元件沒裝 → 503 MANGA_LOCAL_NOT_INSTALLED，固定訊息；不啟動 claude`, async (t) => {
    const s = await startServer(t, {
      submitGraceMs: 3000,
      settings: { image: { translator } },
      mangaLocal: { resolve: () => ({ complete: false }) },
    });
    const r = await s.submit(req(imgUrl(`nomanga-${translator}`)));
    const res = r.status === 202 ? await s.pollUntilDone(r.json.ticket) : { httpStatus: r.status, error: r.json.error };
    assert.equal(res.httpStatus, 503, r.text);
    assert.deepEqual(res.error, { code: 'MANGA_LOCAL_NOT_INSTALLED', message: '缺「漫畫本機翻譯」元件，請到設定頁安裝，或把圖片翻譯改成 Claude' });
    assert.equal(s.launches().length, 0);
  });
}

test('內容交件：不合法 → 400（兩個都帶、都不帶、壞 base64、不收的 mediaType）；內容和宣告不符 → 415 IMAGE_UNSUPPORTED；都不下載、不啟動 claude', async (t) => {
  const s = await startServer(t, { submitGraceMs: 3000 });
  for (const b of [
    { ...contentReq(), url: imgUrl() },
    { mediaType: 'image/png' },
    contentReq(SAMPLE, { imageBase64: 'QR==' }),
    contentReq(SAMPLE, { mediaType: 'image/gif' }),
  ]) {
    const r = await s.submit(b);
    assert.equal(r.status, 400, JSON.stringify(b).slice(0, 80));
    assert.equal(r.json.error.code, 'INVALID_REQUEST');
  }
  const mismatch = await s.submit(contentReq(SAMPLE, { mediaType: 'image/jpeg' }));
  assert.equal(mismatch.status, 415, mismatch.text);
  assert.deepEqual(mismatch.json, { error: { code: 'IMAGE_UNSUPPORTED', message: '不支援這張圖的格式（只支援 PNG、JPEG、GIF、WebP）' } });
  assert.equal(s.fetcher.calls.length, 0);
  assert.equal(s.launches().filter((l) => l.task === 'image').length, 0);
});

test('本文上限：圖片交件放寬到 6 MB（約 4.7 MB 的本文可收、超過 6 MB → 413）；圖片取件、網頁交件、字幕交件仍是 2 MB（4 MB → 413）', async (t) => {
  const s = await startServer(t, { submitGraceMs: 3000, ticketMode: true });
  const { DEFAULT_MAX_BYTES } = require('../image-fetch');
  // 3.5 MB 上限的圖（PNG 標頭＋IEND 之後的填充）：base64 約 4.67 MB
  const big = Buffer.alloc(DEFAULT_MAX_BYTES, 0);
  SAMPLE.copy(big);
  const bigBody = JSON.stringify(contentReq(big));
  assert.ok(bigBody.length > 4.6 * 1024 * 1024 && bigBody.length < 5 * 1024 * 1024, String(bigBody.length));
  const t0 = Date.now();
  const r = await s.submit(bigBody);
  const ms = Date.now() - t0;
  assert.equal(r.status, 200, r.text.slice(0, 200));
  assert.equal(r.json.status, 'done');
  t.diagnostic(`4.7 MB 本文交件（含假 claude 與假譯圖）耗時 ${ms} ms`);
  const [launch] = s.launches().filter((l) => l.task === 'image');
  assert.equal(launch.imageBytes, DEFAULT_MAX_BYTES);

  const tooBig = await s.submit(JSON.stringify({ ...contentReq(), pad: 'x'.repeat(6 * 1024 * 1024) }));
  assert.equal(tooBig.status, 413);
  assert.equal(tooBig.json.error.code, 'PAYLOAD_TOO_LARGE');

  const four = 'x'.repeat(4 * 1024 * 1024);
  for (const [p, b] of [
    ['/translate/image/poll', { tickets: ['0'.repeat(24)], pad: four }],
    ['/translate/webpage/submit', { items: [{ id: 'w1', text: 'Hello' }], targetLang: 'zh-TW', pad: four }],
    ['/translate/subtitles/submit', { cues: [{ id: 'c1', text: 'こんにちは' }], targetLang: 'zh-TW', pad: four }],
  ]) {
    const x = await s.req({ method: 'POST', path: p, headers: s.auth(), body: b });
    assert.equal(x.status, 413, `${p} ${x.text.slice(0, 120)}`);
    assert.equal(x.json.error.code, 'PAYLOAD_TOO_LARGE');
  }
  // 網址交件的本文上限也是 6 MB（同一個端點），但 url 照舊限 4096 字元
  const longUrl = await s.submit(req(`https://img.example.com/${'a'.repeat(5000)}.png`));
  assert.equal(longUrl.status, 400);
});

test('收尾：log 不含完整網址、路徑、查詢字串、網頁路徑、原文／譯文、通行碼', () => {
  for (const logs of allLogs) {
    const all = logs.join('\n');
    for (const m of ['QZPATH', 'QZQUERY', 'QZPAGEPATH', 'QZPAGEQUERY', 'QZSRC', 'QZDST', 'QZTOKEN', 'https://img', 'page.example', RENDERED_B64.slice(0, 12)]) {
      assert.ok(!all.includes(m), `log 含 ${m}：\n${all}`);
    }
    for (const tok of allTokens) assert.ok(!all.includes(tok));
  }
});
