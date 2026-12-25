'use strict';
// 漫畫本機 worker 的生命週期與排隊（manga-local-host.js，plans/yakuru-manga-local.md 第 1 節）：用 test-fixtures/fake-manga-local.js 當 worker。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn: realSpawn } = require('node:child_process');

const hostMod = require('../manga-local-host');
const { createMangaLocalHost, resolveSetup, readTestJson, defaultWorkerCommand, WORKER_SCRIPT, DEFAULT_LIMITS, cudaTimeoutMs } = hostMod;

const FAKE = path.join(__dirname, '..', 'test-fixtures', 'fake-manga-local.js');
let root;
test.before(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'yakuru-ml-host-')); });
test.after(() => fs.rmSync(root, { recursive: true, force: true }));

const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };
async function until(cond, label, timeoutMs = 8000) {
  const end = Date.now() + timeoutMs;
  while (!(await cond())) {
    if (Date.now() > end) throw new Error(`等待逾時：${label}`);
    await new Promise((r) => setTimeout(r, 10));
  }
}
async function rejectsCode(p, code, reason) {
  let err = null;
  try { await p; } catch (e) { err = e; }
  assert.ok(err, `應該丟出 ${code}`);
  assert.equal(err.code, code, String(err && err.stack));
  if (reason !== undefined) assert.equal(err.reason, reason);
  return err;
}

let seq = 0;
const IMG = { imageBase64: Buffer.from('QZIMAGE').toString('base64'), mediaType: 'image/png', width: 1200, height: 800 };
function readLog(file) {
  try { return fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)); } catch { return []; }
}

function makeHost({ env = {}, limits = {}, complete = true, vlComplete = false, childMarker, opts = {} } = {}) {
  seq += 1;
  const logFile = path.join(root, `log-${seq}.jsonl`);
  const spawns = [];
  const logs = [];
  const host = createMangaLocalHost({
    log: { info: (m) => logs.push(String(m)), warn: (m) => logs.push(String(m)) },
    env: { FAKE_ML_LOG: logFile, ...env },
    limits: { idleMs: 60000, ...limits },
    resolve: () => ({ complete, vlComplete, python: process.execPath, detectorDir: 'D', ocrDir: 'O', lamaCkpt: 'C', vlDir: vlComplete ? 'V' : null }),
    workerCommand: (s, { reader }) => ({ command: process.execPath, args: [FAKE, '--reader', reader] }),
    spawn: (cmd, args, o) => { spawns.push({ cmd, args, opts: o }); return realSpawn(cmd, args, o); },
    ...(childMarker ? { childMarker } : {}),
    ...opts,
  });
  test.after(() => host.close());
  return { host, logFile, spawns, logs, reqs: () => readLog(logFile), pids: () => [...new Set(readLog(logFile).map((r) => r.pid))] };
}

test('懶啟動：建立時不啟動；第一件才啟動並先 hello；之後的件用同一個行程；status 回裝置與讀字器', async () => {
  const t = makeHost();
  assert.equal(t.spawns.length, 0);
  assert.equal(t.host.status().state, 'stopped');
  const a = await t.host.analyze(IMG);
  assert.equal(a.ok, true);
  assert.equal(a.blocks.length, 3);
  await t.host.analyze(IMG);
  assert.equal(t.spawns.length, 1);
  assert.deepEqual(t.reqs().map((r) => r.cmd), ['hello', 'analyze', 'analyze']);
  assert.equal(t.pids().length, 1);
  assert.deepEqual(t.host.status(), { state: 'ready', device: 'cuda', reader: 'manga-ocr', busy: false, queued: 0 });
  assert.deepEqual(t.reqs()[1], { pid: t.pids()[0], cmd: 'analyze', rid: t.reqs()[1].rid, width: 1200, height: 800, imageBytes: 7 });
});

test('接縫的兩個指令走同一個 worker、同一條隊伍，內容原樣送、期限和一般大小的圖相同（plans/yakuru-webtoon-join.md 第 5、8 節）', async () => {
  const t = makeHost();
  const side = { ...IMG, width: 600, height: 9000 };
  const a = await t.host.joinAnalyze({ above: side, below: side });
  assert.deepEqual([a.ok, a.joined, a.canvas], [true, true, { width: 600, height: 1200, seam: 600 }]);
  const r = await t.host.joinRender({ above: side, below: side, targetLang: 'zh-TW', blocks: a.blocks, items: [{ id: 1, dst: 'x' }] });
  assert.deepEqual([r.drawnIds, r.patches.above.box], [[1], [5, 8970, 45, 9000]]);
  assert.deepEqual(t.reqs().map((x) => x.cmd), ['hello', 'join-analyze', 'join-render']);
  for (const cmd of ['join-analyze', 'join-render']) assert.equal(cudaTimeoutMs(cmd, { above: side, below: side }), DEFAULT_LIMITS.commandTimeoutMs);
});

test('啟動參數：cwd 暫存資料夾、不經 shell、隱藏視窗；環境帶離線與 USE_HUB_KERNELS=NO；childMarker → 命令列多帶 --imt-instance=；marker 是空值 → 不啟動、IMAGE_RENDER_UNAVAILABLE', async () => {
  const t = makeHost({ childMarker: () => 'imt-inst-test123' });
  await t.host.analyze(IMG);
  const s = t.spawns[0];
  assert.equal(s.opts.cwd, os.tmpdir());
  assert.equal(s.opts.shell, false);
  assert.equal(s.opts.windowsHide, true);
  for (const [k, v] of Object.entries({ HF_HUB_OFFLINE: '1', TRANSFORMERS_OFFLINE: '1', PYTHONIOENCODING: 'utf-8', USE_HUB_KERNELS: 'NO' })) assert.equal(s.opts.env[k], v, k);
  assert.equal(s.args[s.args.length - 1], '--imt-instance=imt-inst-test123');
  const n = makeHost({ childMarker: () => null });
  await rejectsCode(n.host.analyze(IMG), 'IMAGE_RENDER_UNAVAILABLE', 'no-instance');
  assert.equal(n.spawns.length, 0);
});

test('真的命令列（defaultWorkerCommand）：python -I -B worker 與四個路徑；PaddleOCR-VL 齊才帶 --vl-dir；--reader 照要求、--device auto', () => {
  const s = { python: 'C:\\r\\whisper-venv\\Scripts\\python.exe', detectorDir: 'D', ocrDir: 'O', lamaCkpt: 'C.ckpt', vlDir: null };
  assert.deepEqual(defaultWorkerCommand(s, { reader: 'manga-ocr' }), {
    command: s.python, args: ['-I', '-B', WORKER_SCRIPT, '--detector-dir', 'D', '--ocr-dir', 'O', '--lama-ckpt', 'C.ckpt', '--reader', 'manga-ocr', '--device', 'auto'],
  });
  assert.deepEqual(defaultWorkerCommand({ ...s, vlDir: 'V' }, { reader: 'paddle' }).args.slice(-6), ['--vl-dir', 'V', '--reader', 'paddle', '--device', 'auto']);
  assert.equal(path.basename(WORKER_SCRIPT), 'manga_local_worker.py');
});

test('元件不齊 → available() false；analyze 丟 MANGA_LOCAL_NOT_INSTALLED（not-installed），不啟動；readerWanted 看 PaddleOCR-VL 齊不齊', async () => {
  const t = makeHost({ complete: false });
  assert.equal(t.host.available(), false);
  await rejectsCode(t.host.analyze(IMG), 'MANGA_LOCAL_NOT_INSTALLED', 'not-installed');
  assert.equal(t.spawns.length, 0);
  assert.equal(t.host.readerWanted(), 'manga-ocr');
  const v = makeHost({ vlComplete: true });
  assert.equal(v.host.readerWanted(), 'paddle');
  await v.host.analyze(IMG);
  assert.deepEqual(v.spawns[0].args.slice(1, 3), ['--reader', 'paddle'], '要求的讀字器照 PaddleOCR-VL 元件');
  assert.equal(v.host.readerWanted(), 'paddle', 'worker 真的用 paddle');
  const f = makeHost({ vlComplete: true, env: { FAKE_ML_READER: 'manga-ocr' }, limits: { idleMs: 100 } });
  await f.host.analyze(IMG);
  assert.equal(f.host.readerWanted(), 'manga-ocr');
  await until(() => f.host.aliveCount() === 0, '閒置收掉');
  assert.equal(f.host.readerWanted(), 'manga-ocr');
  await f.host.stop('maintenance');
  assert.equal(f.host.readerWanted(), 'paddle');
});

test('hello 回 ok:false → IMAGE_RENDER_UNAVAILABLE（reason 照 worker），行程收掉；下一件重新啟動', async () => {
  const t = makeHost({ env: { FAKE_ML_MODE: 'hello-fail' } });
  await rejectsCode(t.host.analyze(IMG), 'IMAGE_RENDER_UNAVAILABLE', 'load:detector');
  await until(() => t.host.aliveCount() === 0, 'worker 結束');
  await rejectsCode(t.host.analyze(IMG), 'IMAGE_RENDER_UNAVAILABLE');
  assert.equal(t.spawns.length, 2);
});

test('hello 超過期限 → IMAGE_RENDER_FAILED（start-timeout）、殺掉行程', async () => {
  const pidFile = path.join(root, `pid-${seq + 1}`);
  const t = makeHost({ env: { FAKE_ML_MODE: 'hello-hang', FAKE_ML_PIDFILE: pidFile }, limits: { helloTimeoutMs: 300 } });
  await rejectsCode(t.host.analyze(IMG), 'IMAGE_RENDER_FAILED', 'start-timeout');
  const pid = Number(fs.readFileSync(pidFile, 'utf8'));
  await until(() => !alive(pid), '逾時的 worker 被結束');
});

test('指令超過期限 → IMAGE_RENDER_FAILED（timeout）、殺掉行程；下一件重新啟動新的行程', async () => {
  const t = makeHost({ env: { FAKE_ML_MODE: 'analyze-hang' }, limits: { commandTimeoutMs: 300 } });
  await rejectsCode(t.host.analyze(IMG), 'IMAGE_RENDER_FAILED', 'timeout');
  const [pid] = t.pids();
  await until(() => !alive(pid), '逾時的 worker 被結束');
  await rejectsCode(t.host.analyze(IMG), 'IMAGE_RENDER_FAILED', 'timeout');
  assert.equal(t.pids().length, 2, '第二件換了新的行程');
});

test('等舊行程結束期間取消並 close()：不再啟動新的 worker（close 之後沒有新的 spawn、沒有殘留行程）', async () => {
  const t = makeHost({
    env: { FAKE_ML_MODE: 'analyze-hang' },
    limits: { commandTimeoutMs: 200 },
    opts: { killTree: (child) => new Promise((r) => setTimeout(() => { try { child.kill(); } catch { } r(); }, 400)) },
  });
  await rejectsCode(t.host.analyze(IMG), 'IMAGE_RENDER_FAILED', 'timeout');
  assert.equal(t.host.aliveCount(), 1, '舊行程還在收尾');
  const c = new AbortController();
  const r2 = rejectsCode(t.host.analyze(IMG, { signal: c.signal }), 'CANCELLED');
  await new Promise((r) => setTimeout(r, 100));
  c.abort();
  await t.host.close();
  await r2;
  await new Promise((r) => setTimeout(r, 800));
  assert.equal(t.spawns.length, 1, 'close 之後沒有新的 spawn');
  assert.equal(t.host.aliveCount(), 0, '沒有殘留行程');
  const u = makeHost({
    env: { FAKE_ML_MODE: 'analyze-hang' },
    limits: { commandTimeoutMs: 200 },
    opts: { killTree: (child) => new Promise((r) => setTimeout(() => { try { child.kill(); } catch { } r(); }, 400)) },
  });
  await rejectsCode(u.host.analyze(IMG), 'IMAGE_RENDER_FAILED', 'timeout');
  const r3 = rejectsCode(u.host.analyze(IMG), 'IMAGE_RENDER_UNAVAILABLE', 'closed');
  await new Promise((r) => setTimeout(r, 100));
  await u.host.close();
  await r3;
  await new Promise((r) => setTimeout(r, 800));
  assert.equal(u.spawns.length, 1, 'close 之後沒有新的 spawn');
  assert.equal(u.host.aliveCount(), 0, '沒有殘留行程');
});

test('hello 回 cpu → 每件的期限用 cpuCommandTimeoutMs（比一般的長）', async () => {
  const t = makeHost({ env: { FAKE_ML_MODE: 'analyze-hang', FAKE_ML_HANG_MS: '400', FAKE_ML_DEVICE: 'cpu' }, limits: { commandTimeoutMs: 150, cpuCommandTimeoutMs: 3000 } });
  const a = await t.host.analyze(IMG);
  assert.equal(a.ok, true);
  assert.equal(t.host.status().device, 'cpu');
});

test('needs：worker 啟動後才知道的讀字器、裝置不合 → IMAGE_RENDER_FAILED（wrong-worker）、不送；合就照送，沒帶 needs 的不受影響（plans/yakuru-webtoon-join.md〈設計二〉）', async () => {
  const needs = { reader: 'paddle', device: 'cuda' };
  const gate = { ...IMG, comicGate: 0.2 };
  for (const env of [{ FAKE_ML_DEVICE: 'cpu' }, { FAKE_ML_READER: 'manga-ocr' }]) {
    const t = makeHost({ vlComplete: true, env });
    await rejectsCode(t.host.analyze(gate, { needs }), 'IMAGE_RENDER_FAILED', 'wrong-worker');
    assert.deepEqual(t.reqs().map((r) => r.cmd), ['hello']);
    assert.equal((await t.host.analyze(IMG)).ok, true);
    assert.equal(t.spawns.length, 1, '不當成崩潰、不重啟');
  }
  const ok = makeHost({ vlComplete: true });
  assert.deepEqual((await ok.host.analyze(gate, { needs })).comic, { area: 0.5, text: 0.5 });
  assert.equal(ok.reqs()[1].comicGate, 0.2);
});

test('pageGate 原樣送給 worker，擋下的回應原樣回來（plans/yakuru-image-route-gate.md）', async () => {
  const t = makeHost({ env: { FAKE_ML_PAGE_GATED: '1' } });
  const a = await t.host.analyze({ ...IMG, pageGate: 'stacked' });
  assert.deepEqual([a.gated, a.blocks, a.ms.ocr, 'comic' in a], [true, [], 0, false]);
  const plain = await t.host.analyze(IMG);
  assert.deepEqual(['gated' in plain, plain.blocks.length], [false, 3]);
  assert.deepEqual(t.reqs().map((r) => r.pageGate), [undefined, 'stacked', undefined]);
});

test('期限：高過 4096 的長圖，找字讀字照像素放寬；同一張圖的兩步加起來留時間給翻譯，不超過腳本等的 150 秒；一般大小不變（plans/yakuru-webtoon.md）', async () => {
  const both = (width, height) => ['analyze', 'render'].map((cmd) => cudaTimeoutMs(cmd, { width, height }));
  for (const [w, h] of [[1200, 800], [2900, 4096], [4096, 2900]]) assert.deepEqual(both(w, h), [60000, 60000], `${w}x${h}`);
  assert.deepEqual(both(600, 4200), [60000, 60000], '不會比一般的短');
  assert.ok(both(690, 10085)[0] >= 1.5 * 44000, '實測 44 秒');
  assert.ok(both(690, 13000)[0] >= 1.5 * 57000, '推估 57 秒');
  for (const [w, h] of [[690, 10085], [690, 13000], [923, 13000], [1456, 8241]]) {
    const [a, r] = both(w, h);
    assert.ok(a + r <= 135000 && r >= 45000, `${w}x${h} ${a} ${r}`);
  }
  const t = makeHost({ env: { FAKE_ML_MODE: 'analyze-hang', FAKE_ML_HANG_MS: '500' }, limits: { commandTimeoutMs: 200, longMsPerMegapixel: 600 } });
  assert.equal((await t.host.analyze({ ...IMG, width: 690, height: 10085 })).ok, true);
  await rejectsCode(t.host.analyze(IMG), 'IMAGE_RENDER_FAILED', 'timeout');
});

test('崩潰：同一件重啟一次再送一次（第二次成功就回成功）；一直崩潰 → 第二次就放棄（IMAGE_RENDER_FAILED crashed），不無限重啟', async () => {
  const state = path.join(root, `crash-state-${seq + 1}`);
  const t = makeHost({ env: { FAKE_ML_MODE: 'analyze-crash-once', FAKE_ML_STATE: state } });
  const a = await t.host.analyze(IMG);
  assert.equal(a.ok, true);
  assert.equal(t.spawns.length, 2);
  const c = makeHost({ env: { FAKE_ML_MODE: 'analyze-crash' } });
  await rejectsCode(c.host.analyze(IMG), 'IMAGE_RENDER_FAILED', 'crashed');
  assert.equal(c.spawns.length, 2, '最多重啟一次');
  await rejectsCode(c.host.analyze(IMG), 'IMAGE_RENDER_FAILED', 'crashed');
  assert.equal(c.spawns.length, 4);
});

test('worker 亂印：不是 JSON 的行、rid 對不上的行、JSON 陣列都略過，照樣拿到正確的回覆', async () => {
  const t = makeHost({ env: { FAKE_ML_MODE: 'garbage' } });
  const a = await t.host.analyze(IMG);
  assert.equal(a.ok, true);
  assert.equal(a.blocks.length, 3);
  const r = await t.host.render({ ...IMG, targetLang: 'zh-TW', blocks: a.blocks, items: [{ id: 1, dst: '譯' }] });
  assert.deepEqual(r.drawnIds, [1]);
});

test('一行超過上限 → 殺行程、IMAGE_RENDER_FAILED（overflow）', async () => {
  const t = makeHost({ limits: { maxLineBytes: 200 } });
  await rejectsCode(t.host.analyze(IMG), 'IMAGE_RENDER_FAILED', 'overflow');
  await until(() => t.host.aliveCount() === 0, 'worker 結束');
});

test('worker 回 ok:false：代碼照 image-render 的對應（IMAGE_TOO_LARGE、IMAGE_UNSUPPORTED、RENDER_UNAVAILABLE → IMAGE_RENDER_UNAVAILABLE、其他 → IMAGE_RENDER_FAILED）；行程留著', async () => {
  for (const [code, want] of [['IMAGE_TOO_LARGE', 'IMAGE_TOO_LARGE'], ['IMAGE_UNSUPPORTED', 'IMAGE_UNSUPPORTED'], ['RENDER_UNAVAILABLE', 'IMAGE_RENDER_UNAVAILABLE'], ['RENDER_FAILED', 'IMAGE_RENDER_FAILED'], ['WHAT', 'IMAGE_RENDER_FAILED']]) {
    const t = makeHost({ env: { FAKE_ML_MODE: `analyze-error:${code}` } });
    await rejectsCode(t.host.analyze(IMG), want, 'fake');
    assert.equal(t.host.aliveCount(), 1, `${code}：worker 不收掉`);
  }
});

test('取消：已送出的那件呼叫端立刻收到 CANCELLED、不殺 worker；下一件等 worker 回完上一件才送；排隊中的取消直接移出、不送', async () => {
  const t = makeHost({ env: { FAKE_ML_MODE: 'analyze-hang', FAKE_ML_HANG_MS: '400' } });
  await t.host.analyze(IMG);
  const c1 = new AbortController();
  const c3 = new AbortController();
  const r1 = rejectsCode(t.host.analyze(IMG, { signal: c1.signal }), 'CANCELLED');
  const p2 = t.host.analyze(IMG);
  const r3 = rejectsCode(t.host.analyze(IMG, { signal: c3.signal }), 'CANCELLED');
  await until(() => t.reqs().filter((r) => r.cmd === 'analyze').length === 2, '第一件送出');
  const t0 = Date.now();
  c1.abort();
  c3.abort();
  await r1;
  await r3;
  assert.ok(Date.now() - t0 < 200, '取消立刻回');
  assert.equal(t.host.inUse(), true, '已送出的那件還沒回：仍在使用中');
  const v = await p2;
  assert.equal(v.ok, true);
  assert.equal(t.pids().length, 1, '取消不殺 worker');
  assert.equal(t.reqs().filter((r) => r.cmd === 'analyze').length, 3, '排隊中取消的那件沒送出');
  assert.ok(t.logs.some((l) => /event=worker-result-dropped cmd=analyze/.test(l)), '取消那件的回覆丟掉並記 log');
});

test('閒置 idleMs 沒有指令 → 送 shutdown 收掉；下一件重新啟動', async () => {
  const t = makeHost({ limits: { idleMs: 150 } });
  await t.host.analyze(IMG);
  await until(() => t.host.aliveCount() === 0, '閒置收掉');
  assert.equal(t.host.status().state, 'stopped');
  assert.ok(t.reqs().some((r) => r.cmd === 'shutdown'), '先送 shutdown（優雅收掉）');
  await t.host.analyze(IMG);
  assert.equal(t.spawns.length, 2);
});

test('stop()：排隊的件以 IMAGE_RENDER_UNAVAILABLE 結束、行程收掉並等它結束；之後的請求可以重新啟動。close() 之後不再接受', async () => {
  const t = makeHost({ env: { FAKE_ML_MODE: 'analyze-hang' } });
  const r1 = rejectsCode(t.host.analyze(IMG), 'IMAGE_RENDER_UNAVAILABLE', 'stopped');
  const r2 = rejectsCode(t.host.analyze(IMG), 'IMAGE_RENDER_UNAVAILABLE', 'stopped');
  await until(() => t.reqs().some((r) => r.cmd === 'analyze'), '第一件送出');
  const stopped = await t.host.stop('maintenance');
  assert.equal(stopped, true);
  assert.equal(t.host.aliveCount(), 0);
  await r1;
  await r2;
  const ok = makeHost();
  await ok.host.analyze(IMG);
  await ok.host.stop('maintenance');
  await ok.host.analyze(IMG);
  assert.equal(ok.spawns.length, 2, 'stop 之後照常重新啟動');
  await ok.host.close();
  assert.equal(ok.host.aliveCount(), 0);
  await rejectsCode(ok.host.analyze(IMG), 'IMAGE_RENDER_UNAVAILABLE', 'closed');
});

test('維護鎖（blocked 回 true）→ COMPONENT_MAINTENANCE，不啟動；signal 已中止 → CANCELLED', async () => {
  const t = makeHost();
  await rejectsCode(t.host.analyze(IMG, { blocked: () => true }), 'COMPONENT_MAINTENANCE');
  const c = new AbortController();
  c.abort();
  await rejectsCode(t.host.analyze(IMG, { signal: c.signal }), 'CANCELLED');
  assert.equal(t.spawns.length, 0);
});

test('啟動不了（直譯器不存在）→ IMAGE_RENDER_UNAVAILABLE（spawn），不當崩潰重啟', async () => {
  const t = makeHost({ opts: { workerCommand: () => ({ command: path.join(root, 'no-such-python.exe'), args: [] }) } });
  await rejectsCode(t.host.analyze(IMG), 'IMAGE_RENDER_UNAVAILABLE', 'spawn');
  assert.equal(t.spawns.length, 1);
});

test('路徑：測試模式的 JSON 整組取代（檔都在才算齊；vlDir 是資料夾才算 PaddleOCR-VL 齊）；JSON 壞掉或缺欄位 → 不齊；沒有 JSON 時由元件根目錄推', () => {
  const dir = fs.mkdtempSync(path.join(root, 'paths-'));
  const mk = (p, dirOnly) => { if (dirOnly) fs.mkdirSync(p, { recursive: true }); else { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, 'x'); } return p; };
  const j = {
    python: mk(path.join(dir, 'py', 'python.exe')), detectorDir: mk(path.join(dir, 'det'), true), ocrDir: mk(path.join(dir, 'ocr'), true),
    lamaCkpt: mk(path.join(dir, 'lama', 'x.ckpt')), vlDir: path.join(dir, 'vl'),
  };
  const jf = path.join(dir, 'ml.json');
  fs.writeFileSync(jf, JSON.stringify(j));
  let s = resolveSetup({ testJson: jf });
  assert.equal(s.complete, true);
  assert.equal(s.vlComplete, false);
  assert.equal(s.vlDir, null);
  mk(j.vlDir, true);
  s = resolveSetup({ testJson: jf });
  assert.equal(s.vlComplete, true);
  assert.equal(s.vlDir, j.vlDir);
  fs.rmSync(j.lamaCkpt);
  assert.equal(resolveSetup({ testJson: jf }).complete, false, '少一個檔就不齊');
  fs.writeFileSync(jf, '{not json');
  assert.equal(readTestJson(jf), null);
  assert.equal(resolveSetup({ testJson: jf }).complete, false);
  fs.writeFileSync(jf, JSON.stringify({ python: 'x' }));
  assert.equal(readTestJson(jf), null, '缺欄位');
  assert.equal(resolveSetup({ root: path.join(dir, 'empty-root') }).complete, false);
  assert.equal(resolveSetup({ root: null }).complete, false);
  const h = createMangaLocalHost({ testJson: jf });
  assert.equal(h.available(), false);
});

test('元件根目錄（沒有測試 JSON）：路徑與「完整」照 component-paths.js——直譯器＋models\\manga-local 的 installed.json 齊才可用；manga-ocr-vl 也齊才要 paddle、帶 --vl-dir', () => {
  const cp = require('../component-paths');
  const r = fs.mkdtempSync(path.join(root, 'croot-'));
  const put = (dir, marker, files) => {
    const list = files.map((f) => {
      const p = path.join(dir, ...f.split('/'));
      fs.mkdirSync(path.dirname(p), { recursive: true });
      fs.writeFileSync(p, 'xx');
      return { path: f, size: 2 };
    });
    fs.writeFileSync(path.join(dir, 'installed.json'), JSON.stringify({ model: marker, files: list }));
  };
  assert.equal(resolveSetup({ root: r }).complete, false, '空的根目錄');
  put(cp.mangaLocalDir(r), cp.MANGA_LOCAL_MODEL, cp.MANGA_LOCAL_FILES);
  assert.equal(resolveSetup({ root: r }).complete, false, '沒有直譯器');
  const py = path.join(r, 'whisper-venv', 'Scripts', 'python.exe');
  fs.mkdirSync(path.dirname(py), { recursive: true });
  fs.writeFileSync(py, '');
  let s = resolveSetup({ root: r });
  assert.equal(s.complete, true);
  assert.equal(s.vlComplete, false);
  assert.deepEqual({ detectorDir: s.detectorDir, ocrDir: s.ocrDir, lamaCkpt: s.lamaCkpt }, cp.mangaLocalPaths(r));
  assert.equal(s.python, py);
  put(cp.mangaOcrVlDir(r), cp.MANGA_OCR_VL_MODEL, cp.MANGA_OCR_VL_FILES);
  s = resolveSetup({ root: r });
  assert.equal(s.vlComplete, true);
  assert.equal(s.vlDir, cp.mangaOcrVlDir(r));
  assert.equal(createMangaLocalHost({ root: r }).readerWanted(), 'paddle');
  fs.rmSync(path.join(cp.mangaLocalDir(r), 'lama', 'lama_large_512px.ckpt'));
  assert.equal(resolveSetup({ root: r }).complete, false, '少一個檔就不能用');
  assert.equal(createMangaLocalHost({ root: r }).readerWanted(), 'manga-ocr', '主元件不齊時不要求 paddle');
});

test('預設期限照計畫：hello 180 秒、指令 60 秒、CPU 180 秒、閒置 5 分鐘', () => {
  assert.equal(DEFAULT_LIMITS.helloTimeoutMs, 180000);
  assert.equal(DEFAULT_LIMITS.commandTimeoutMs, 60000);
  assert.equal(DEFAULT_LIMITS.cpuCommandTimeoutMs, 180000);
  assert.equal(DEFAULT_LIMITS.idleMs, 300000);
});
