'use strict';
// tools/live-bench.js（直播字幕延遲重播工具，plans/imt-lite-live-interim.md 修訂 2 第 5 條）：
// 純函式（WAV 解析、切塊、百分位數、每句指標、摘要、比較與門檻）用固定的假資料測；整輪重播用真的伺服器＋假 worker
// （test-fixtures/fake-whisper.js，新版 worker 的 result 帶 uttId）＋假 claude、合成的 WAV 跑一次（5 倍速）。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');

const bench = require('../tools/live-bench');
const { createServer } = require('../server');
const { defaultConfig, deepMerge } = require('../config');

const FAKE_CLAUDE = path.join(__dirname, '..', 'test-fixtures', 'fake-claude.js');
const FAKE_WHISPER = path.join(__dirname, '..', 'test-fixtures', 'fake-whisper.js');

function wav(samples, { sampleRate = 16000, channels = 1, bits = 16 } = {}) {
  const data = Buffer.alloc(samples.length * 2);
  samples.forEach((v, i) => data.writeInt16LE(v, i * 2));
  const h = Buffer.alloc(44);
  h.write('RIFF', 0, 'ascii'); h.writeUInt32LE(36 + data.length, 4); h.write('WAVE', 8, 'ascii');
  h.write('fmt ', 12, 'ascii'); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(channels, 22);
  h.writeUInt32LE(sampleRate, 24); h.writeUInt32LE(sampleRate * channels * 2, 28); h.writeUInt16LE(channels * 2, 32); h.writeUInt16LE(bits, 34);
  h.write('data', 36, 'ascii'); h.writeUInt32LE(data.length, 40);
  return Buffer.concat([h, data]);
}

test('live-bench WAV：16 kHz 單聲道原樣不動（位元組一樣）；48 kHz 立體聲混成單聲道、降到 16 kHz；不是 16-bit PCM、不是 WAV → 丟錯', () => {
  const s = Array.from({ length: 1000 }, (_, i) => (i * 37) % 2000 - 1000);
  const w = bench.parseWav(wav(s));
  assert.deepEqual([w.sampleRate, w.channels, w.samples.length], [16000, 1, 1000]);
  const pcm = bench.toPcm16k(w);
  assert.deepEqual([...new Int16Array(pcm.buffer, pcm.byteOffset, pcm.length / 2)], s);
  const st = bench.parseWav(wav(Array.from({ length: 4800 * 2 }, (_, i) => (i % 2 ? 300 : 100)), { sampleRate: 48000, channels: 2 }));
  const down = bench.toPcm16k(st);
  assert.equal(down.length / 2, 1600, '0.1 秒');
  assert.equal(down.readInt16LE(200), 200, '左右聲道平均');
  assert.throws(() => bench.parseWav(wav([1, 2], { bits: 8 })), /16-bit/);
  assert.throws(() => bench.parseWav(Buffer.from('not a wav file at all')), /WAV/);
});

test('live-bench 切塊：每塊 0.5 秒（16000 位元組）、最後不足一塊補靜音、後面再接 tail 秒靜音', () => {
  const pcm = Buffer.alloc(16000 + 100, 7);
  const c = bench.chunkPcm(pcm, 1);
  assert.equal(c.length, 4, '1.003 秒＋1 秒靜音 → 4 塊');
  const b = c.map((x) => Buffer.from(x, 'base64'));
  assert.ok(b.every((x) => x.length === 16000));
  assert.equal(b[1][99], 7);
  assert.equal(b[1][100], 0);
  assert.ok(b[3].every((x) => x === 0));
});

test('live-bench 百分位數：最近排名法；空的回 null；忽略不是數字的值', () => {
  assert.equal(bench.percentile([], 50), null);
  assert.equal(bench.percentile([5], 90), 5);
  assert.equal(bench.percentile([1, 2, 3, 4], 50), 2);
  assert.equal(bench.percentile([10, 20, 30, 40, 50, 60, 70, 80, 90, 100], 90), 90);
  assert.equal(bench.percentile([3, 1, 2, undefined, NaN], 50), 2);
});

// 一輪的假 /poll 回應（時間固定）：語段 1 先有暫定（1500 時看到）再定稿（3200）；語段 2 沒有暫定（4100 定稿）；
// 語段 3 只有暫定（被清掉、沒有定稿）；語段 4 是錯誤（不算延遲）；沒有編號的舊格式項目另計數
function feed(col) {
  col.add({ interimRev: 1, interim: { uttId: 1, src: 'あ', dst: '', firstSentAt: 1000 }, items: [] }, 1500);
  col.add({ interimRev: 2, interim: { uttId: 1, src: 'あい', dst: '', firstSentAt: 1000 }, items: [] }, 1900);
  col.add({ interimRev: 3, interim: null, items: [{ id: 1, uttId: 1, src: 'あいう', dst: '譯', firstSentAt: 1000, lastSentAt: 2500, waitedMs: 30 }] }, 3200);
  col.add({ interimRev: 3, interim: null, items: [{ id: 2, uttId: 2, src: 'えお', dst: '譯2', firstSentAt: 3000, lastSentAt: 3500, waitedMs: 0 }] }, 4100);
  col.add({ interimRev: 4, interim: { uttId: 3, src: 'か', dst: '' }, items: [] }, 5000);
  col.add({ interimRev: 5, interim: null, items: [{ id: 3, uttId: 4, src: 'x', dst: '', error: 'LIVE_DROPPED', firstSentAt: 5000, lastSentAt: 5500 }, { id: 4, src: 'old', dst: 'o' }] }, 6000);
}

test('live-bench 每句指標：音訊到首字＝min(暫定, 定稿)−firstSentAt；音訊到定稿；句尾到定稿＝定稿−lastSentAt；暫定提早；錯誤不算延遲；只有暫定的語段另計；結果不含文字', () => {
  const col = bench.createCollector();
  feed(col);
  const rows = col.rows();
  assert.deepEqual(rows.map((r) => r.uttId), [1, 2, 3, 4]);
  const [a, b, c, d] = rows;
  assert.deepEqual([a.firstCharMs, a.audioToFinalMs, a.endToFinalMs, a.earlyMs, a.waitedMs], [500, 2200, 700, 1700, 30]);
  assert.deepEqual([b.firstCharMs, b.audioToFinalMs, b.endToFinalMs, b.earlyMs], [1100, 1100, 600, undefined]);
  assert.deepEqual([c.finalAt, c.firstCharMs], [undefined, undefined]);
  assert.deepEqual([d.error, d.shown, d.endToFinalMs], ['LIVE_DROPPED', false, undefined]);
  assert.deepEqual(col.counts(), { interimUpdates: 3, unnumbered: 1 });
  const s = bench.summarize(rows);
  assert.deepEqual([s.utts, s.finals, s.shown, s.errors, s.withInterim, s.interimOnly], [4, 3, 2, 1, 1, 1]);
  assert.deepEqual(s.firstCharMs, { n: 2, p50: 500, p90: 1100 });
  assert.deepEqual(s.endToFinalMs, { n: 2, p50: 600, p90: 700 });
  assert.deepEqual(s.waitedMs, { n: 2, p50: 0, p90: 30 }, '錯誤那句沒有 waitedMs');
  const json = JSON.stringify(rows);
  for (const bad of ['あいう', '譯', 'えお', 'old']) assert.ok(!json.includes(bad), bad);
});

test('live-bench 沿用暫定（plans/imt-lite-plamo-quality.md 包 5）：定稿項目帶 reused／plamoMs 時，摘要算沿用句數、佔有字定稿的比例、未沿用句的 plamoMs P50／P90；伺服器沒給這兩欄 → 沒有這幾項', () => {
  const col = bench.createCollector();
  col.add({ items: [
    { uttId: 1, src: 'a', dst: 'A', firstSentAt: 0, lastSentAt: 100, reused: true, plamoMs: 0 },
    { uttId: 2, src: 'b', dst: 'B', firstSentAt: 0, lastSentAt: 100, reused: false, plamoMs: 300 },
    { uttId: 3, src: 'c', dst: 'C', firstSentAt: 0, lastSentAt: 100, reused: false, plamoMs: 500 },
    { uttId: 4, src: 'd', dst: 'D', firstSentAt: 0, lastSentAt: 100, reused: false, plamoMs: 400 },
    { uttId: 5, src: 'e', dst: '', error: 'LIVE_DROPPED', firstSentAt: 0, lastSentAt: 100 },
  ] }, 1000);
  const rows = col.rows();
  assert.deepEqual(rows.map((r) => [r.reused, r.plamoMs]), [[true, 0], [false, 300], [false, 500], [false, 400], [undefined, undefined]]);
  const s = bench.summarize(rows);
  assert.deepEqual(s.reuse, { reused: 1, shown: 4, ratio: 0.25, reusedPlamoMs: { n: 1, p50: 0, p90: 0 }, otherPlamoMs: { n: 3, p50: 400, p90: 500 } });
  assert.match(bench.formatSummary('開暫定', s), /沿用暫定 1 句（佔有字定稿的 25%）.*未沿用句的 plamoMs P50 400 \/ P90 500/s);
  const plain = bench.createCollector();
  plain.add({ items: [{ uttId: 1, src: 'a', dst: 'A', firstSentAt: 0, lastSentAt: 100 }] }, 1000);
  const ps = bench.summarize(plain.rows());
  assert.equal(ps.reuse, null);
  assert.doesNotMatch(bench.formatSummary('關暫定', ps), /沿用暫定/);
});

test('live-bench 比較與門檻：句尾到定稿 P50 增加 ≤ 150、P90 增加 ≤ 400；開暫定的音訊到首字 P50 比關暫定的音訊到定稿 P50 少 ≥ 1000；缺資料 → null', () => {
  const s = (first, a2f, end) => ({ firstCharMs: { p50: first }, audioToFinalMs: { p50: a2f }, endToFinalMs: { p50: end[0], p90: end[1] } });
  const off = s(2500, 2500, [600, 900]);
  let c = bench.compare(off, s(1200, 2600, [700, 1200]));
  assert.deepEqual(c, { endToFinalP50DeltaMs: 100, endToFinalP90DeltaMs: 300, firstCharSavingP50Ms: 1300, gate: { endP50: true, endP90: true, firstChar: true } });
  c = bench.compare(off, s(1800, 2600, [800, 1400]));
  assert.deepEqual(c.gate, { endP50: false, endP90: false, firstChar: false });
  assert.match(bench.formatCompare(c), /未通過/);
  c = bench.compare(off, s(null, null, [null, null]));
  assert.deepEqual(c.gate, { endP50: null, endP90: null, firstChar: null });
  assert.match(bench.formatCompare(c), /資料不足/);
  assert.deepEqual(bench.GATE, { endP50: 150, endP90: 400, firstCharSaving: 1000 });
});

test('live-bench 參數：要 --wav；--runs 只收 on／off；不認得的參數丟錯', () => {
  assert.throws(() => bench.parseArgs([]), /--wav/);
  assert.throws(() => bench.parseArgs(['--wav', 'a.wav', '--runs', 'on,x']), /--runs/);
  assert.throws(() => bench.parseArgs(['--wav', 'a.wav', '--bogus']), /不認得/);
  assert.deepEqual(bench.parseArgs(['--wav', 'a.wav']).runs, ['off', 'on']);
  assert.equal(bench.parseArgs(['--wav', 'a.wav', '--speed', '4']).speed, 4);
});

// ---- 整輪：真的伺服器＋假 worker＋合成 WAV ----
async function fastKill(child) {
  if (child.exitCode === null && child.signalCode === null) {
    const closed = new Promise((r) => child.once('close', r));
    try { child.kill(); } catch { /* ignore */ }
    await Promise.race([closed, new Promise((r) => setTimeout(r, 3000))]);
  }
  return { clean: true };
}

// 每塊 0.5 秒：'S:<字>' 是語音塊（開頭寫 QZTEXT:<字>|，假 worker 把它當語音、文字取標記），'Q' 是靜音
function speechWav(plan) {
  const out = [];
  for (const p of plan) {
    const b = Buffer.alloc(16000, p === 'Q' ? 0 : 1);
    if (p !== 'Q') b.write(`QZTEXT:${p.slice(2)}|`, 0, 'latin1');
    out.push(b);
  }
  const data = Buffer.concat(out);
  const samples = [];
  for (let i = 0; i < data.length; i += 2) samples.push(data.readInt16LE(i));
  return wav(samples);
}

test('live-bench 整輪（假 worker、5 倍速）：關暫定 → 每句只有定稿（音訊到首字＝音訊到定稿）；開暫定 → 每句都先有暫定、首字比定稿早；main 寫出的結果檔不含通行碼與本機路徑', { timeout: 120000 }, async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'imt-lite-bench-'));
  const token = `QZTOKEN${crypto.randomBytes(24).toString('hex')}`;
  const configPath = path.join(root, 'config.json');
  fs.writeFileSync(configPath, JSON.stringify(deepMerge(defaultConfig(), { token, claude: { command: process.execPath, argsPrefix: [FAKE_CLAUDE] }, live: { interim: true } }), null, 2));
  const scriptPath = path.join(root, 'translate.user.js');
  fs.writeFileSync(scriptPath, '// ==UserScript==\n// @version 1.0.0\n// ==/UserScript==\n');
  const srv = await createServer({
    configPath, cacheDir: path.join(root, 'cache'), settingsHtmlPath: path.join(root, 'settings.html'), userscriptPath: scriptPath,
    port: 0, log: { info() {}, warn() {} }, claudeCwd: path.join(root, 'cwd'), killTree: fastKill, warmPool: { disabled: true },
    childEnv: { FAKE_CLAUDE_VERSION: 'fake-1.0.0', FAKE_WHISPER_UTT: '1' },
    liveWorkerCommand: () => ({ command: process.execPath, args: [FAKE_WHISPER], checkExists: true }),
    liveLimits: { whisper: { shutdownGraceMs: 1000 } },
  });
  // 先關伺服器（它的子行程還開著檔案）再刪暫存；刪不掉不算失敗（Windows 的掃毒可能還開著）
  t.after(async () => {
    await srv.close();
    try { fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); } catch { /* 留給系統清暫存 */ }
  });
  await srv.isolationReady;
  const plan = ['Q', 'S:a1', 'S:a2', 'S:a3', 'Q', 'Q', 'S:b1', 'S:b2', 'Q', 'Q'];
  const wavPath = path.join(root, 'speech.wav');
  fs.writeFileSync(wavPath, speechWav(plan));
  const chunks = bench.chunkPcm(bench.toPcm16k(bench.parseWav(fs.readFileSync(wavPath))), 0);
  assert.equal(chunks.length, plan.length);
  const off = await bench.runOnce({ port: srv.port, token, chunks, interim: false, speed: 5, settleSec: 1.5 });
  assert.deepEqual([off.summary.finals, off.summary.shown, off.summary.withInterim], [2, 2, 0], JSON.stringify(off.summary));
  for (const r of off.rows) assert.equal(r.firstCharMs, r.audioToFinalMs);
  assert.ok(off.rows.every((r) => Number.isFinite(r.endToFinalMs) && r.endToFinalMs >= 0 && r.waitedMs === 0), JSON.stringify(off.rows));
  const on = await bench.runOnce({ port: srv.port, token, chunks, interim: true, speed: 5, settleSec: 1.5 });
  assert.deepEqual([on.summary.finals, on.summary.withInterim, on.summary.interimOnly], [2, 2, 0], JSON.stringify(on.summary));
  for (const r of on.rows) assert.ok(r.firstCharMs < r.audioToFinalMs && r.earlyMs > 0, JSON.stringify(r));
  assert.ok(on.counts.interimUpdates >= 2);
  // main：整個命令列流程、結果檔
  const outPath = path.join(root, 'result.json');
  const lines = [];
  const code = await bench.main(['--wav', wavPath, '--config', configPath, '--port', String(srv.port), '--speed', '5', '--tail-sec', '0', '--settle-sec', '1.5', '--out', outPath],
    { log: (m) => lines.push(m), error: (m) => lines.push(m) });
  assert.equal(code, 0, lines.join('\n'));
  const text = fs.readFileSync(outPath, 'utf8');
  const res = JSON.parse(text);
  assert.deepEqual(Object.keys(res.runs), ['off', 'on']);
  assert.ok(res.compare && 'gate' in res.compare);
  assert.equal(res.wav, 'speech.wav', '只記檔名');
  assert.ok(!text.includes(token) && !lines.join('\n').includes(token), '不含通行碼');
  assert.ok(!text.includes(root.replace(/\\/g, '\\\\')) && !text.includes(root), '不含本機路徑');
  assert.ok(lines.some((l) => l.includes('[比較]')));
});
