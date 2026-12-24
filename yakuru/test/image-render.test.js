'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const ir = require('../image-render');
const { parseImageHeader } = require('../image-fetch');

const FAKE = path.join(__dirname, '..', 'test-fixtures', 'fake-render.js');
const FIX = (n) => fs.readFileSync(path.join(__dirname, 'fixtures', n));
const SAMPLE = FIX('image-sample.png');
const SAMPLE_HDR = parseImageHeader(SAMPLE);
const BLOCKS = [{ box: [60, 48, 310, 110], dir: 'h', src: 'QZSRC', dst: 'QZDST' }];

let root;
test.before(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'yakuru-render-')); });
test.after(() => { fs.rmSync(root, { recursive: true, force: true }); });

const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };
async function until(cond, label, ms = 8000) {
  const end = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > end) throw new Error(`等待逾時：${label}`);
    await new Promise((r) => setTimeout(r, 20));
  }
}

function fake(env = {}, opts = {}) {
  const logs = [];
  const log = { info: (m) => logs.push(String(m)), warn: (m) => logs.push(String(m)) };
  const r = ir.createRenderer({ command: process.execPath, args: [FAKE], env, log, ...opts });
  return { r, logs };
}
const req = (extra = {}) => ({ buffer: SAMPLE, mediaType: 'image/png', width: SAMPLE_HDR.width, height: SAMPLE_HDR.height, blocks: BLOCKS, targetLang: 'zh-TW', ...extra });
async function rejectsCode(p, code) {
  let err = null;
  try { await p; } catch (e) { err = e; }
  assert.ok(err, `應該丟出 ${code}`);
  assert.equal(err.code, code, String(err && err.stack));
  return err;
}

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------

function pngWithChunk(type) {
  const at = 8 + 8 + 13 + 4;
  const chunk = Buffer.concat([Buffer.from([0, 0, 0, 0]), Buffer.from(type, 'latin1'), Buffer.alloc(4)]);
  return Buffer.concat([SAMPLE.subarray(0, at), chunk, SAMPLE.subarray(at)]);
}

test('inspectRenderable：寬×高超過 12,000,000 或單邊超過 4096 → IMAGE_TOO_LARGE；剛好在上限內不擋', () => {
  assert.throws(() => ir.inspectRenderable(SAMPLE, { mediaType: 'image/png', width: 4000, height: 3001 }), { code: 'IMAGE_TOO_LARGE' });
  assert.throws(() => ir.inspectRenderable(SAMPLE, { mediaType: 'image/png', width: 4097, height: 10 }), { code: 'IMAGE_TOO_LARGE' });
  assert.throws(() => ir.inspectRenderable(SAMPLE, { mediaType: 'image/png', width: 10, height: 4097 }), { code: 'IMAGE_TOO_LARGE' });
  ir.inspectRenderable(SAMPLE, { mediaType: 'image/png', width: 4000, height: 3000 });
  ir.inspectRenderable(SAMPLE, SAMPLE_HDR);
  assert.equal(ir.MAX_RENDER_PIXELS, 12000000);
  assert.equal(ir.MAX_RENDER_SIDE, 4096);
});

test('inspectRenderable：long 才放寬到高 13000，而且寬要在 1456 以內、像素上限照舊', () => {
  const inspect = (width, height, opts) => ir.inspectRenderable(SAMPLE, { mediaType: 'image/png', width, height }, opts);
  const long = { long: true };
  inspect(923, 13000, long);
  inspect(1456, 8241, long);
  inspect(3000, 4000, long);
  for (const args of [[923, 13000], [923, 13001, long], [1457, 4097, long], [1456, 8242, long], [4097, 10, long]]) {
    assert.throws(() => inspect(...args), { code: 'IMAGE_TOO_LARGE' }, JSON.stringify(args));
  }
});

test('inspectRenderable：動圖（多影格 GIF、APNG、動態 WebP）與 EXIF 方向 ≠ 1 的 JPEG → IMAGE_UNSUPPORTED；單影格與方向 1 照常', () => {
  const gif = FIX('render-anim.gif');
  assert.throws(() => ir.inspectRenderable(gif, parseImageHeader(gif)), { code: 'IMAGE_UNSUPPORTED' });
  const second = gif.indexOf(0x2c, gif.indexOf(0x2c) + 1);
  const single = Buffer.concat([gif.subarray(0, second), Buffer.from([0x3b])]);
  ir.inspectRenderable(single, parseImageHeader(single));

  const apng = pngWithChunk('acTL');
  assert.throws(() => ir.inspectRenderable(apng, parseImageHeader(apng)), { code: 'IMAGE_UNSUPPORTED' });
  const other = pngWithChunk('tEXt');
  ir.inspectRenderable(other, parseImageHeader(other));

  const webp = Buffer.alloc(30);
  webp.write('RIFF', 0, 'latin1');
  webp.writeUInt32LE(22, 4);
  webp.write('WEBPVP8X', 8, 'latin1');
  webp.writeUInt32LE(10, 16);
  webp.writeUIntLE(99, 24, 3);
  webp.writeUIntLE(49, 27, 3);
  ir.inspectRenderable(webp, parseImageHeader(webp));
  webp[20] = 0x02;
  assert.throws(() => ir.inspectRenderable(webp, parseImageHeader(webp)), { code: 'IMAGE_UNSUPPORTED' });

  const jpg = FIX('render-exif.jpg');
  assert.throws(() => ir.inspectRenderable(jpg, parseImageHeader(jpg)), { code: 'IMAGE_UNSUPPORTED' });
  assert.equal(ir.jpegOrientation(jpg), 6);
  const fixed = Buffer.from(jpg);
  const le = fixed.indexOf(Buffer.from([0x12, 0x01, 0x03, 0x00]));
  const be = fixed.indexOf(Buffer.from([0x01, 0x12, 0x00, 0x03]));
  assert.ok(le > 0 || be > 0);
  if (le > 0) fixed.writeUInt16LE(1, le + 8); else fixed.writeUInt16BE(1, be + 8);
  assert.equal(ir.jpegOrientation(fixed), 1);
  ir.inspectRenderable(fixed, parseImageHeader(fixed));
});

test('defaultInterpreterPath：固定由 LOCALAPPDATA 推得（%LOCALAPPDATA%\\Yakuru\\whisper-venv\\Scripts\\python.exe）；沒有 LOCALAPPDATA → null', () => {
  assert.equal(ir.defaultInterpreterPath({ LOCALAPPDATA: 'C:\\Users\\u\\AppData\\Local' }),
    path.join('C:\\Users\\u\\AppData\\Local', 'Yakuru', 'whisper-venv', 'Scripts', 'python.exe'));
  assert.equal(ir.defaultInterpreterPath({}), null);
  assert.equal(ir.SCRIPT_PATH, path.join(__dirname, '..', 'render', 'image_render.py'));
  assert.ok(fs.existsSync(ir.SCRIPT_PATH));
});

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------

test('render：一行請求（圖、寬高、塊、目標語言）→ 一行結果 → { mediaType, base64, stats }；結果的格式與寬高照實際位元組驗', async () => {
  const logFile = path.join(root, 'ok.log');
  const { r } = fake({ FAKE_RENDER_LOG: logFile });
  assert.equal(r.available(), true);
  const out = await r.render(req());
  assert.equal(out.mediaType, 'image/png');
  assert.equal(out.base64, SAMPLE.toString('base64'));
  assert.deepEqual(out.stats, { blocks: 1 });
  const [line] = fs.readFileSync(logFile, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  assert.deepEqual(line, { blocks: BLOCKS, targetLang: 'zh-TW', width: SAMPLE_HDR.width, height: SAMPLE_HDR.height, mediaType: 'image/png', imageBytes: SAMPLE.length });
});

test('0.14.4 純保護框：render 帶 keep（同文塊、截斷塊的框）→ 原樣送給 renderer（只留 box、dir）；沒有 keep 時請求不帶這個欄位', async () => {
  const logFile = path.join(root, 'keep.log');
  const { r } = fake({ FAKE_RENDER_LOG: logFile });
  const keep = [{ box: [10, 10, 40, 30], dir: 'h', src: 'QZKEEP', extra: 1 }, { box: [50, 10, 60, 90], dir: 'v' }];
  await r.render(req({ keep }));
  await r.render(req({ keep: [] }));
  const [a, b] = fs.readFileSync(logFile, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  assert.deepEqual(a.keep, [{ box: [10, 10, 40, 30], dir: 'h' }, { box: [50, 10, 60, 90], dir: 'v' }]);
  assert.equal('keep' in b, false);
  assert.deepEqual(a.blocks, BLOCKS);
});

test('直譯器不存在 → available()=false、render 丟 IMAGE_RENDER_UNAVAILABLE（不啟動）', async () => {
  const r = ir.createRenderer({ command: path.join(root, 'no-such-python.exe'), args: [] });
  assert.equal(r.available(), false);
  await rejectsCode(r.render(req()), 'IMAGE_RENDER_UNAVAILABLE');
  const none = ir.createRenderer({ command: null, args: [] });
  assert.equal(none.available(), false);
  await rejectsCode(none.render(req()), 'IMAGE_RENDER_UNAVAILABLE');
});

test('逾時 → IMAGE_RENDER_FAILED（reason=timeout），子行程被結束', async () => {
  const pidFile = path.join(root, 'hang.pid');
  const { r } = fake({ FAKE_RENDER_MODE: 'hang', FAKE_RENDER_PIDFILE: pidFile }, { timeoutMs: 800 });
  const err = await rejectsCode(r.render(req()), 'IMAGE_RENDER_FAILED');
  assert.equal(err.reason, 'timeout');
  const pid = Number(fs.readFileSync(pidFile, 'utf8'));
  await until(() => !alive(pid), '子行程結束');
  assert.equal(ir.RENDER_TIMEOUT_MS, 20000);
});

test('輸出超過上限（串流計數）→ 立即結束子行程、IMAGE_RENDER_FAILED（reason=overflow）', async () => {
  const pidFile = path.join(root, 'overflow.pid');
  const { r } = fake({ FAKE_RENDER_MODE: 'overflow', FAKE_RENDER_PIDFILE: pidFile }, { maxStdoutBytes: 2 * 1024 * 1024, timeoutMs: 15000 });
  const t0 = Date.now();
  const err = await rejectsCode(r.render(req()), 'IMAGE_RENDER_FAILED');
  assert.equal(err.reason, 'overflow');
  assert.ok(Date.now() - t0 < 10000);
  const pid = Number(fs.readFileSync(pidFile, 'utf8'));
  await until(() => !alive(pid), '子行程結束');
  assert.equal(ir.MAX_STDOUT_BYTES, 16 * 1024 * 1024);
});

test('取消（signal）→ 丟 code=CANCELLED，子行程被結束', async () => {
  const pidFile = path.join(root, 'abort.pid');
  const { r } = fake({ FAKE_RENDER_MODE: 'hang', FAKE_RENDER_PIDFILE: pidFile }, { timeoutMs: 15000 });
  const ctl = new AbortController();
  const p = r.render(req({ signal: ctl.signal }));
  await until(() => fs.existsSync(pidFile), '子行程啟動');
  ctl.abort();
  await rejectsCode(p, 'CANCELLED');
  const pid = Number(fs.readFileSync(pidFile, 'utf8'));
  await until(() => !alive(pid), '子行程結束');
  const pre = new AbortController();
  pre.abort();
  await rejectsCode(r.render(req({ signal: pre.signal })), 'CANCELLED');
});

test('錯誤對應：renderer 的 code → 固定代碼（IMAGE_TOO_LARGE、IMAGE_UNSUPPORTED 照傳；RENDER_UNAVAILABLE → IMAGE_RENDER_UNAVAILABLE；其他 → IMAGE_RENDER_FAILED）；不是 JSON、當掉、寬高不符、輸出太大 → IMAGE_RENDER_FAILED', async () => {
  const cases = [
    ['error:IMAGE_TOO_LARGE', 'IMAGE_TOO_LARGE'],
    ['error:IMAGE_UNSUPPORTED', 'IMAGE_UNSUPPORTED'],
    ['error:RENDER_UNAVAILABLE', 'IMAGE_RENDER_UNAVAILABLE'],
    ['error:RENDER_FAILED', 'IMAGE_RENDER_FAILED'],
    ['error:SOMETHING_ELSE', 'IMAGE_RENDER_FAILED'],
    ['garbage', 'IMAGE_RENDER_FAILED'],
    ['crash', 'IMAGE_RENDER_FAILED'],
    ['wrong-size', 'IMAGE_RENDER_FAILED'],
  ];
  for (const [mode, code] of cases) {
    const { r } = fake({ FAKE_RENDER_MODE: mode });
    await rejectsCode(r.render(req()), code);
  }
  const { r } = fake({}, { maxOutputBase64: 1000 });
  const err = await rejectsCode(r.render(req()), 'IMAGE_RENDER_FAILED');
  assert.equal(err.reason, 'output-too-large');
});

test('不外漏：renderer 在 stderr 印出譯文 → 錯誤物件與 log 都不含；錯誤訊息是固定字串', async () => {
  const { r, logs } = fake({ FAKE_RENDER_MODE: 'leak' });
  const err = await rejectsCode(r.render(req()), 'IMAGE_RENDER_FAILED');
  assert.ok(!JSON.stringify({ message: err.message, reason: err.reason, stack: err.stack }).includes('QZDST'));
  assert.ok(!logs.join('\n').includes('QZDST'));
});

test('render-v6：renderer 回的 missed（空框跳過）、aligned（搬動的框）、alignCapped 留在 stats；其他不認得的鍵照舊丟掉', async () => {
  const { r } = fake({ FAKE_RENDER_STATS: JSON.stringify({ missed: 1, aligned: 3, alignCapped: 0, skipped: 2, bogus: 5, missedX: 1 }) });
  const out = await r.render(req());
  assert.deepEqual(out.stats, { blocks: 1, skipped: 2, aligned: 3, alignCapped: 0, missed: 1 });
});

test('預設 renderer：每次呼叫才解析直譯器路徑；setRendererForTests 可換掉、傳 null 還原', async () => {
  const fakeR = { available: () => true, render: async () => ({ mediaType: 'image/png', base64: 'AA==', stats: {} }) };
  ir.setRendererForTests(fakeR);
  assert.equal(ir.defaultRenderer(), fakeR);
  ir.setRendererForTests(null);
  const d = ir.defaultRenderer();
  assert.notEqual(d, fakeR);
  assert.equal(typeof d.available, 'function');
});

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------

const VENV = process.env.IMT_TEST_PYTHON || ir.defaultInterpreterPath(process.env);
const HAS_VENV = !!VENV && fs.existsSync(VENV);
const RENDER_SCRIPT = ir.SCRIPT_PATH;
const real = () => ir.createRenderer({ command: VENV, args: ['-I', '-B', RENDER_SCRIPT] });
const decode = (out) => Buffer.from(out.base64, 'base64');

function decodeRgbaPng(buf, { rgbOk = false } = {}) {
  const zlib = require('node:zlib');
  let i = 8;
  let width = 0;
  let height = 0;
  let bpp = 4;
  const idat = [];
  while (i < buf.length) {
    const len = buf.readUInt32BE(i);
    const type = buf.toString('latin1', i + 4, i + 8);
    const data = buf.subarray(i + 8, i + 8 + len);
    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      assert.equal(data[8], 8);
      assert.ok(data[9] === 6 || (rgbOk && data[9] === 2), `color type ${data[9]}`);
      bpp = data[9] === 6 ? 4 : 3;
      assert.equal(data[12], 0);
    } else if (type === 'IDAT') idat.push(data);
    i += 12 + len;
  }
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const stride = width * bpp;
  const un = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    const f = raw[y * (stride + 1)];
    for (let x = 0; x < stride; x++) {
      const v = raw[y * (stride + 1) + 1 + x];
      const a = x >= bpp ? un[y * stride + x - bpp] : 0;
      const b = y > 0 ? un[(y - 1) * stride + x] : 0;
      const c = x >= bpp && y > 0 ? un[(y - 1) * stride + x - bpp] : 0;
      let pred = 0;
      if (f === 1) pred = a;
      else if (f === 2) pred = b;
      else if (f === 3) pred = (a + b) >> 1;
      else if (f === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a);
        const pb = Math.abs(p - b);
        const pc = Math.abs(p - c);
        pred = pa <= pb && pa <= pc ? a : (pb <= pc ? b : c);
      }
      un[y * stride + x] = (v + pred) & 0xff;
    }
  }
  if (bpp === 4) return { width, height, px: un };
  const px = Buffer.alloc(width * height * 4, 255);
  for (let p = 0; p < width * height; p++) un.copy(px, p * 4, p * 3, p * 3 + 3);
  return { width, height, px };
}

test('真 renderer：透明 PNG → 輸出 PNG、尺寸相同；框外的 alpha 一個都不動', { skip: !HAS_VENV && '本機沒有 venv' }, async () => {
  const buf = FIX('render-alpha.png');
  const hdr = parseImageHeader(buf);
  const out = await real().render({ buffer: buf, mediaType: hdr.mediaType, width: hdr.width, height: hdr.height, targetLang: 'zh-TW',
    blocks: [{ box: [16, 18, 160, 62], dir: 'h', src: 'SALE 50%', dst: '特價五折' }, { box: [16, 96, 100, 136], dir: 'h', src: 'Hello', dst: '你好' }] });
  assert.equal(out.mediaType, 'image/png');
  const before = decodeRgbaPng(buf);
  const after = decodeRgbaPng(decode(out));
  assert.deepEqual([after.width, after.height], [hdr.width, hdr.height]);
  const far = (x, y) => !(x < 200 && y < 150);
  let same = 0;
  let changedInside = 0;
  for (let y = 0; y < hdr.height; y++) {
    for (let x = 0; x < hdr.width; x++) {
      const k = (y * hdr.width + x) * 4 + 3;
      if (far(x, y)) { assert.equal(after.px[k], before.px[k], `(${x},${y}) 的 alpha 被改了`); same += 1; }
      else if (after.px[k] !== before.px[k]) changedInside += 1;
    }
  }
  assert.ok(same > 1000);
  assert.ok(changedInside > 0, '框內有改（透明底上的字被清掉／寫上譯文）');
  assert.equal(after.px[((hdr.height - 1) * hdr.width + hdr.width - 1) * 4 + 3], 0);
  assert.equal(out.stats.blocks, 2);
});

test('真 renderer（Codex #4）：透明底上寫字用直接 alpha 的 source-over 合成——半透明的字形邊緣 RGB 就是字色，不因底下透明像素是深色或淺色而變暗變亮', { skip: !HAS_VENV && '本機沒有 venv' }, async () => {
  const buf = FIX('render-alpha-edge.png');
  const hdr = parseImageHeader(buf);
  const out = await real().render({ buffer: buf, mediaType: hdr.mediaType, width: hdr.width, height: hdr.height, targetLang: 'zh-TW',
    blocks: [{ box: [6, 28, 110, 72], dir: 'h', src: 'AB', dst: '紅字' }, { box: [126, 28, 230, 72], dir: 'h', src: 'AB', dst: '紅字' }] });
  const after = decodeRgbaPng(decode(out));
  for (const [label, x0, x1] of [['深色透明底', 0, 120], ['淺色透明底', 120, 240]]) {
    let edges = 0;
    let solid = 0;
    for (let y = 0; y < hdr.height; y++) {
      for (let x = x0; x < x1; x++) {
        const k = (y * hdr.width + x) * 4;
        const a = after.px[k + 3];
        if (a === 255) solid += 1;
        if (a < 24 || a > 231) continue;
        edges += 1;
        const rgb = [after.px[k], after.px[k + 1], after.px[k + 2]];
        assert.ok(Math.abs(rgb[0] - 220) <= 12 && Math.abs(rgb[1] - 30) <= 12 && Math.abs(rgb[2] - 30) <= 12, `${label} (${x},${y}) alpha=${a} rgb=${rgb}`);
      }
    }
    assert.ok(edges > 10, `${label}：有半透明的邊緣像素（${edges}）`);
    assert.ok(solid > 10, `${label}：有寫上字`);
  }
});

test('真 renderer（Codex 驗收回歸）：要翻譯的塊緊貼一個「原文＝譯文而跳過」的塊 → 擦除區往外長被鄰塊擋住後，最後的 2px 內距也不越界，跳過那塊的原始像素完全保留', { skip: !HAS_VENV && '本機沒有 venv' }, async () => {
  const B = [258, 142, 532, 176];
  const out = await real().render(req({ blocks: [
    { box: [60, 142, 240, 176], dir: 'h', src: '期間限定キ', dst: '限時活動' },
    { box: B, dir: 'h', src: 'ャンペーン実施中', dst: 'ャンペーン実施中' },
  ] }));
  assert.equal(out.stats.skipped, 1);
  const before = decodeRgbaPng(SAMPLE);
  const after = decodeRgbaPng(decode(out));
  for (let y = B[1]; y < B[3]; y++) {
    for (let x = B[0]; x < B[2]; x++) {
      const k = (y * before.width + x) * 4;
      for (let c = 0; c < 4; c++) assert.equal(after.px[k + c], before.px[k + c], `跳過那塊的 (${x},${y}) 被改了`);
    }
  }
});

test('真 renderer（Codex 0.14.4 #2）：純保護框和要翻譯的框重疊（模型的框互相蓋到幾 px）→ 保護框裡的像素完全不動（擦字、寫字都不進去）', { skip: !HAS_VENV && '本機沒有 venv' }, async () => {
  const K = [258, 142, 532, 176];
  const out = await real().render(req({ blocks: [{ box: [60, 142, 270, 176], dir: 'h', src: '期間限定キ', dst: '限時活動限時活動限時活動' }], keep: [{ box: K, dir: 'h' }] }));
  assert.equal(out.stats.kept, 1);
  const before = decodeRgbaPng(SAMPLE);
  const after = decodeRgbaPng(decode(out));
  assert.equal(sameRegion(before, after, K), null, '保護框被改了');
  assert.ok(sameRegion(before, after, [60, 142, 240, 176]) !== null, '左邊那塊照常換成譯文');
});

function sameRegion(a, b, rect) {
  for (let y = rect[1]; y < rect[3]; y++) {
    for (let x = rect[0]; x < rect[2]; x++) {
      const k = (y * a.width + x) * 4;
      for (let c = 0; c < 4; c++) if (a.px[k + c] !== b.px[k + c]) return `(${x},${y})`;
    }
  }
  return null;
}

test('真 renderer（實機 #3）：原文＝譯文（全形／半形、¥／￥、空白、逗號正規化後相同）→ 跳過、原圖不動；框裡沒有字（框放錯地方）→ 跳過，不在空白處多寫一段', { skip: !HAS_VENV && '本機沒有 venv' }, async () => {
  const before = decodeRgbaPng(SAMPLE);
  const PRICE = [420, 388, 752, 440];
  const EMPTY = [100, 250, 300, 280];
  const out = await real().render(req({ blocks: [
    { box: PRICE, dir: 'h', src: '税込 1,980円', dst: '税込１，９８０円' },
    { box: EMPTY, dir: 'h', src: '通販限定', dst: '網購限定' },
  ] }));
  assert.equal(out.stats.skipped, 2, JSON.stringify(out.stats));
  const after = decodeRgbaPng(decode(out));
  assert.equal(sameRegion(before, after, PRICE), null, '價格那塊原樣保留');
  assert.equal(sameRegion(before, after, EMPTY), null, '空白處沒有多寫字');
});

test('真 renderer（render-v6 空框回報）：同實機 #3 的兩塊（原文＝譯文、框放在空白處）→ 兩塊都跳過，只有空框那塊記成 missed（原文＝譯文是刻意保留，不算）', { skip: !HAS_VENV && '本機沒有 venv' }, async () => {
  const out = await real().render(req({ blocks: [
    { box: [420, 388, 752, 440], dir: 'h', src: '税込 1,980円', dst: '税込１，９８０円' },
    { box: [100, 250, 300, 280], dir: 'h', src: '通販限定', dst: '網購限定' },
  ] }));
  assert.equal(out.stats.skipped, 2, JSON.stringify(out.stats));
  assert.equal(out.stats.missed, 1, JSON.stringify(out.stats));
});

test('真 renderer（實機 #1）：很小、比寬還高的「橫排」塊（照片上斜放的 open!）→ 跳過；原文一行的小框 → 寧可縮到 9px 也維持一行，不擠成兩行的直排碎字', { skip: !HAS_VENV && '本機沒有 venv' }, async () => {
  const before = decodeRgbaPng(SAMPLE);
  const out = await real().render(req({ blocks: [{ box: [1100, 180, 1112, 202], dir: 'h', src: 'open!', dst: '開啟!' }] }));
  assert.deepEqual([out.stats.skipped, out.stats.missed], [1, 0], JSON.stringify(out.stats));
  const TINY = [702, 746, 719, 758];
  const one = await real().render(req({ blocks: [{ box: TINY, dir: 'h', src: '※写', dst: '屁股' }] }));
  assert.equal(one.stats.expanded, 0, '一行放得下（9px），不用往上下擴成兩行');
  const after = decodeRgbaPng(decode(one));
  assert.equal(sameRegion(before, after, [690, 700, 760, 738]), null, '框上方沒有被寫');
  assert.equal(sameRegion(before, after, [690, 766, 760, 800]), null, '框下方沒有被寫');
});

test('真 renderer（實機 #2）：淺色單色底上的字、框的外圈一邊貼著照片 → 仍判成單色底（不加深色底板、不 inpaint）', { skip: !HAS_VENV && '本機沒有 venv' }, async () => {
  const buf = FIX('render-photo-edge.png');
  const hdr = parseImageHeader(buf);
  const out = await real().render({ buffer: buf, mediaType: hdr.mediaType, width: hdr.width, height: hdr.height, targetLang: 'zh-TW',
    blocks: [{ box: [20, 42, 200, 70], dir: 'h', src: 'テスト文字の説明', dst: '測試文字說明' }] });
  assert.deepEqual([out.stats.solid, out.stats.busy], [1, 0], JSON.stringify(out.stats));
});

test('真 renderer（實機 #4）：小框只蓋到徽章上半（框偏上）→ 對齊到整個徽章、在徽章裡寫字；徽章外原本框的位置不多寫一段', { skip: !HAS_VENV && '本機沒有 venv' }, async () => {
  const buf = FIX('render-badge.png');
  const hdr = parseImageHeader(buf);
  const out = await real().render({ buffer: buf, mediaType: hdr.mediaType, width: hdr.width, height: hdr.height, targetLang: 'zh-TW',
    blocks: [{ box: [62, 32, 140, 50], dir: 'h', src: '通販限定', dst: '網購限定' }] });
  assert.equal(out.stats.inner, 1, JSON.stringify(out.stats));
  const orig = decodeRgbaPng(buf, { rgbOk: true }).px;
  const res = decodeRgbaPng(decode(out), { rgbOk: true }).px;
  for (let y = 30; y < 39; y++) {
    for (let x = 62; x < 140; x++) {
      const k = (y * hdr.width + x) * 4;
      assert.ok(Math.abs(res[k] - orig[k]) + Math.abs(res[k + 1] - orig[k + 1]) + Math.abs(res[k + 2] - orig[k + 2]) <= 6, `徽章上方 (${x},${y}) 被改了`);
    }
  }
});

test('真 renderer（實機：標題左邊的殘字）：擦除區沿著字往左右長時，外擴的邊角碰到斜下方另一塊不算擋住——一行字擦到底', { skip: !HAS_VENV && '本機沒有 venv' }, async () => {
  const out = await real().render(req({ blocks: [
    { box: [60, 142, 440, 176], dir: 'h', src: '期間限定キャンペーン実施中', dst: '限時活動進行中' },
    { box: [450, 178, 520, 192], dir: 'h', src: 'x', dst: 'y' },
  ] }));
  const after = decodeRgbaPng(decode(out));
  let dark = 0;
  for (let y = 145; y < 175; y++) {
    for (let x = 445; x < 530; x++) {
      const k = (y * after.width + x) * 4;
      if (after.px[k] + after.px[k + 1] + after.px[k + 2] < 450) dark += 1;
    }
  }
  assert.equal(dark, 0, `原框右邊的原文沒擦乾淨（${dark} 個深色像素）`);
});

async function renderFixture(name, blocks, extra = {}) {
  const buf = FIX(name);
  const hdr = parseImageHeader(buf);
  const out = await real().render({ buffer: buf, mediaType: hdr.mediaType, width: hdr.width, height: hdr.height, targetLang: 'zh-TW', blocks, ...extra });
  return { out, before: decodeRgbaPng(buf, { rgbOk: true }), after: decodeRgbaPng(decode(out), { rgbOk: true }) };
}

test('真 renderer（v3 實機 #1）：白底上的字緊貼一張深色照片、照片伸進框內幾 px → 照片像素完全保留（填色只蓋底色與筆畫）', { skip: !HAS_VENV && '本機沒有 venv' }, async () => {
  const { out, before, after } = await renderFixture('render-photo-in-box.png',
    [{ box: [16, 44, 210, 72], dir: 'h', src: 'テスト説明文', dst: '測試說明' }]);
  assert.equal(out.stats.solid, 1, JSON.stringify(out.stats));
  assert.equal(sameRegion(before, after, [0, 0, 120, 48]), null, '照片（含伸進框裡的那 4 列）一個像素都不變');
});

test('真 renderer（v3 實機 #2）：譯文有主字型（微軟正黑）缺的字（♪）→ 改用別的字型畫，不出現豆腐方框', { skip: !HAS_VENV && '本機沒有 venv' }, async () => {
  const out = await real().render(req({ blocks: [{ box: [60, 692, 396, 728], dir: 'h', src: 'お問い合わせはこちら', dst: '耳朵好像會暖呼呼♪' }] }));
  assert.equal(out.stats.missingGlyphs, 0, JSON.stringify(out.stats));
  assert.ok(out.stats.glyphFallback >= 1, '♪ 用退回的字型畫');
});

test('真 renderer（v3 實機 #3）：框上方緊貼商品照片、第一行比框寬、框切到最後一行 → 沿著字擦乾淨（照片不擋）、往下擴，不截斷、不留殘字', { skip: !HAS_VENV && '本機沒有 venv' }, async () => {
  const SRC = '「Adoの歌ってみたツアー2027」Tシャツ\n¥4,400\nM / XL / XXL';
  const { out } = await renderFixture('render-cut-lines.png', [{ box: [30, 10, 150, 46], dir: 'h', src: SRC,
    dst: '「Ado試唱巡迴演唱會2027」T恤\n¥4,400\nM / XL / XXL' }]);
  assert.equal(out.stats.truncated, 0, JSON.stringify(out.stats));
  const { after } = await renderFixture('render-cut-lines.png', [{ box: [30, 10, 150, 46], dir: 'h', src: SRC, dst: 'T恤\n¥4,400\nM' }]);
  let dark = 0;
  for (let y = 12; y < 26; y++) {
    for (let x = 160; x < 200; x++) {
      const k = (y * after.width + x) * 4;
      if (after.px[k] + after.px[k + 1] + after.px[k + 2] < 450) dark += 1;
    }
  }
  assert.equal(dark, 0, `框外右邊的原文沒擦乾淨（${dark} 個深色像素）`);
});

test('真 renderer（v3 實機 #4）：粗大的標誌字、框只包到一部分（沿著字擦不完）→ 這塊保留原圖，不畫出殘塊', { skip: !HAS_VENV && '本機沒有 venv' }, async () => {
  const { out, before, after } = await renderFixture('render-logo.png',
    [{ box: [8, 10, 120, 54], dir: 'h', src: 'ドキドキ秘密基地', dst: '心動秘密基地' }]);
  assert.deepEqual([out.stats.skipped, out.stats.missed], [1, 1], JSON.stringify(out.stats));
  assert.equal(sameRegion(before, after, [0, 0, 300, 64]), null);
});

test('真 renderer（Codex R3 #1）：照片在上方伸進外擴範圍、下方被價格塊擋住、譯文長到要往上擴 → 不擴到照片上（照片像素完全保留）', { skip: !HAS_VENV && '本機沒有 venv' }, async () => {
  const long = '這是一段很長很長的譯文，原來的框放不下，往下又被價格擋住。'.repeat(2);
  const { out, before, after } = await renderFixture('render-photo-top.png', [
    { box: [20, 26, 180, 48], dir: 'h', src: 'テスト文字の説明です', dst: long },
    { box: [76, 52, 124, 68], dir: 'h', src: '¥4,500', dst: '￥4,500' },
  ]);
  assert.equal(out.stats.overlap, 0, JSON.stringify(out.stats));
  assert.equal(sameRegion(before, after, [10, 0, 190, 30]), null, '照片一個像素都不變（譯文沒有畫上去）');
});

test('真 renderer（Codex R3 #2）：完整框住的粗體標題旁邊有一條深色裝飾條（沒和標題連在一起）→ 不算標誌字，標題照常翻譯', { skip: !HAS_VENV && '本機沒有 venv' }, async () => {
  const { out } = await renderFixture('render-title-bar.png', [{ box: [4, 6, 138, 58], dir: 'h', src: '限定発売', dst: '限量發售' }]);
  assert.equal(out.stats.skipped, 0, JSON.stringify(out.stats));
  assert.equal(out.stats.solid, 1);
});

test('真 renderer（Codex R3 #3）：譯文全部是所有字型都沒有的字 → 保留原文（不擦）、記為跳過；部分缺字 → 用可見的替代符號「〓」畫出、stats 記部分渲染', { skip: !HAS_VENV && '本機沒有 venv' }, async () => {
  const BOX = [60, 692, 396, 728];
  const RARE = '\u{2A6D6}';
  const none = await real().render(req({ blocks: [{ box: BOX, dir: 'h', src: 'お問い合わせはこちら', dst: RARE + RARE }] }));
  assert.equal(none.stats.skipped, 1, JSON.stringify(none.stats));
  assert.equal(sameRegion(decodeRgbaPng(SAMPLE), decodeRgbaPng(decode(none)), BOX), null, '原文原樣保留');
  const part = await real().render(req({ blocks: [{ box: BOX, dir: 'h', src: 'お問い合わせはこちら', dst: `王${RARE}明` }] }));
  assert.equal(part.stats.partial, 1, JSON.stringify(part.stats));
  assert.equal(part.stats.missingGlyphs, 1);
  assert.equal(part.stats.substitutedGlyphs, 0, '替代字的計數也經 image-render.js 帶出（白名單）');
  assert.equal(part.stats.skipped, 0);
});

test('真 renderer（Codex R4 #2）：白底黑字、正上方淺灰照片伸進框內（字在照片旁邊）→ 初始擺放就避開照片，照片像素完全保留', { skip: !HAS_VENV && '本機沒有 venv' }, async () => {
  const { out, before, after } = await renderFixture('render-gray-photo.png', [
    { box: [20, 26, 180, 52], dir: 'h', src: 'テスト文字の説明です', dst: '這是測試用的文字說明，長度需要排成兩行才放得下' },
    { box: [76, 52, 124, 68], dir: 'h', src: '¥4,500', dst: '￥4,500' },
  ]);
  assert.equal(out.stats.expanded, 0, `不靠往上下擴就放得下（測的是初始擺放）：${JSON.stringify(out.stats)}`);
  assert.equal(sameRegion(before, after, [10, 0, 190, 30]), null, '淺灰照片一個像素都不變');
});

test('真 renderer（Codex R4 #2 緊貼）：淺灰照片的下緣緊貼第一行筆畫（0px 間隔、字沒疊在照片上）→ 照片仍是「字旁邊的物件」、不是裝飾：不在照片上寫字、也不 inpaint 照片', { skip: !HAS_VENV && '本機沒有 venv' }, async () => {
  const { out, before, after } = await renderFixture('render-gray-photo-touch.png', [
    { box: [20, 33, 180, 52], dir: 'h', src: 'テスト文字の説明です', dst: '這是測試用的文字說明，長度需要排成兩行才放得下' },
    { box: [76, 52, 124, 68], dir: 'h', src: '¥4,500', dst: '￥4,500' },
  ]);
  assert.equal(out.stats.solid, 1, JSON.stringify(out.stats));
  assert.equal(sameRegion(before, after, [10, 0, 190, 36]), null, '淺灰照片一個像素都不變');
});

test('真 renderer（Codex R4 #2 疊到 1px）：同上，但第一行筆畫的頂端疊到照片最下面一列、譯文長到要往上擴 → 照片仍不是裝飾：上面的照片像素完全保留', { skip: !HAS_VENV && '本機沒有 venv' }, async () => {
  const long = '這是一段很長很長的譯文，原來的框放不下，往下又被價格擋住。'.repeat(2);
  const { out, before, after } = await renderFixture('render-gray-photo-overlap.png', [
    { box: [20, 33, 180, 52], dir: 'h', src: 'テスト文字の説明です', dst: long },
    { box: [76, 52, 124, 68], dir: 'h', src: '¥4,500', dst: '￥4,500' },
  ]);
  assert.equal(out.stats.solid, 1, JSON.stringify(out.stats));
  assert.equal(sameRegion(before, after, [10, 0, 190, 36]), null, '筆畫疊到的那一列以上，淺灰照片一個像素都不變');
});

test('真 renderer（Codex R4 #1）：同上、下方被價格擋住、譯文長到要往上擴 → 往上擴不進淺灰照片（照片像素完全保留）', { skip: !HAS_VENV && '本機沒有 venv' }, async () => {
  const long = '這是一段很長很長的譯文，原來的框放不下，往下又被價格擋住。'.repeat(2);
  const { out, before, after } = await renderFixture('render-gray-photo.png', [
    { box: [20, 26, 180, 48], dir: 'h', src: 'テスト文字の説明です', dst: long },
    { box: [76, 52, 124, 68], dir: 'h', src: '¥4,500', dst: '￥4,500' },
  ]);
  assert.equal(out.stats.overlap, 0, JSON.stringify(out.stats));
  assert.equal(sameRegion(before, after, [10, 0, 190, 30]), null, '淺灰照片一個像素都不變');
});

test('真 renderer（Codex R4 裝飾）：原文疊在中間色的背景裝飾（花瓣）上 → 裝飾保留、上面的原文筆畫擦乾淨（用裝飾的顏色補，不留殘字也不挖底色的洞）', { skip: !HAS_VENV && '本機沒有 venv' }, async () => {
  const { out, after } = await renderFixture('render-text-on-blob.png', [{ box: [8, 22, 180, 44], dir: 'h', src: 'テスト文字の説明です', dst: '測' }]);
  assert.equal(out.stats.solid, 1, `單色底（不是徽章模式）：${JSON.stringify(out.stats)}`);
  let dark = 0;
  let blobLike = 0;
  let total = 0;
  for (let y = 26; y < 40; y++) {
    for (let x = 14; x < 24; x++) {
      const k = (y * after.width + x) * 4;
      const [r, g, b] = [after.px[k], after.px[k + 1], after.px[k + 2]];
      total += 1;
      if (r + g + b < 360) dark += 1;
      if (Math.abs(r - 120) + Math.abs(g - 170) + Math.abs(b - 210) <= 40) blobLike += 1;
    }
  }
  assert.equal(dark, 0, `花瓣上的原文沒擦乾淨（${dark} 個深色像素）`);
  assert.ok(blobLike / total > 0.9, `花瓣的顏色要保留（${blobLike}/${total}）`);
});

test('真 renderer（Codex R4 裝飾）：同一片花瓣上緊接著另一塊「原文＝譯文而跳過」的字 → 擦自己疊在花瓣上的筆畫（含 inpaint）後，別塊的字仍完整', { skip: !HAS_VENV && '本機沒有 venv' }, async () => {
  const { out, before, after } = await renderFixture('render-blob-two.png', [
    { box: [8, 22, 110, 39], dir: 'h', src: 'テスト文字の説明', dst: '測試' },
    { box: [8, 40, 56, 56], dir: 'h', src: '¥4,500', dst: '￥4,500' },
  ]);
  assert.equal(out.stats.solid, 1, JSON.stringify(out.stats));
  assert.equal(out.stats.skipped, 1, JSON.stringify(out.stats));
  assert.equal(sameRegion(before, after, [8, 40, 56, 56]), null, '價格那塊一個像素都不變');
});

test('真 renderer（Codex 最後驗收 #2）：淺灰照片帶黑色細節（花紋）伸進 OCR 框上緣幾行 → 照片不是裝飾：不用擴的短譯文也不畫到照片上', { skip: !HAS_VENV && '本機沒有 venv' }, async () => {
  const { out, before, after } = await renderFixture('render-gray-photo-dots.png', [
    { box: [20, 22, 180, 52], dir: 'h', src: 'テスト文字の説明です', dst: '這是測試用的文字說明，長度需要排成兩行才放得下' },
    { box: [76, 52, 124, 68], dir: 'h', src: '¥4,500', dst: '￥4,500' },
  ]);
  assert.equal(out.stats.solid, 1, JSON.stringify(out.stats));
  assert.equal(out.stats.expanded, 0, `不靠擴就放得下（測的是初始擺放）：${JSON.stringify(out.stats)}`);
  assert.equal(sameRegion(before, after, [10, 0, 190, 31]), null, '照片（含黑色花紋）一個像素都不變');
});

test('真 renderer（Codex 最後驗收 #1）：同上、譯文長到要往上擴、下方被價格擋住 → 往上擴不進帶黑色花紋的淺灰照片', { skip: !HAS_VENV && '本機沒有 venv' }, async () => {
  const long = '這是一段很長很長的譯文，原來的框放不下，往下又被價格擋住。'.repeat(2);
  const { out, before, after } = await renderFixture('render-gray-photo-dots.png', [
    { box: [20, 26, 180, 50], dir: 'h', src: 'テスト文字の説明です', dst: long },
    { box: [76, 52, 124, 68], dir: 'h', src: '¥4,500', dst: '￥4,500' },
  ]);
  assert.equal(out.stats.solid, 1, JSON.stringify(out.stats));
  assert.equal(sameRegion(before, after, [10, 0, 190, 31]), null, '照片（含黑色花紋）一個像素都不變');
});

test('真 renderer（Codex 最後驗收 #3）：一片花瓣橫跨兩塊，作用中那塊的擦除框蓋到下面跳過塊（價格）的筆畫頂端 → 跳過塊的字一個像素都不變', { skip: !HAS_VENV && '本機沒有 venv' }, async () => {
  const { out, before, after } = await renderFixture('render-blob-two-close.png', [
    { box: [8, 23, 110, 37], dir: 'h', src: 'テスト文字の説明', dst: '測試' },
    { box: [8, 37, 56, 48], dir: 'h', src: '¥4,500', dst: '￥4,500' },
  ]);
  assert.equal(out.stats.solid, 1, JSON.stringify(out.stats));
  assert.equal(out.stats.skipped, 1, JSON.stringify(out.stats));
  assert.equal(sameRegion(before, after, [8, 37, 56, 48]), null, '價格那塊一個像素都不變');
});

test('真 renderer（Codex R4 裝飾的反例）：深色商品（像領帶尖端，帶和字色相近的花紋）從上方伸進框裡 → 不是裝飾：商品不被 inpaint、像素保留', { skip: !HAS_VENV && '本機沒有 venv' }, async () => {
  const { out, before, after } = await renderFixture('render-dark-item.png', [{ box: [20, 46, 180, 70], dir: 'h', src: 'テスト文字の説明です', dst: '這是測試用的文字' }]);
  assert.equal(out.stats.solid, 1, JSON.stringify(out.stats));
  assert.equal(sameRegion(before, after, [66, 0, 114, 46]), null, '框外的商品一個像素都不變');
});

test('真 renderer（Codex R4 #3）：譯文的字全部沒有字型、但有意義的替代字畫得出來（‥ → ..）→ 照常翻譯，不當成畫不出而跳過；替代與〓佔位分開記', { skip: !HAS_VENV && '本機沒有 venv' }, async () => {
  const code = [
    'import sys, json, base64',
    `sys.path.insert(0, ${JSON.stringify(path.dirname(RENDER_SCRIPT))})`,
    `import importlib; R = importlib.import_module(${JSON.stringify(path.basename(RENDER_SCRIPT, '.py'))})`,
    'orig = R.TextFont.font_for',
    "R.TextFont.font_for = lambda self, ch: None if ch == '\\u2025' else orig(self, ch)",
    'req = json.loads(sys.stdin.buffer.read().decode("utf-8"))',
    'res = R.render(req)',
    'print(json.dumps(res["stats"]))',
  ].join('\n');
  const input = JSON.stringify({ imageBase64: SAMPLE.toString('base64'), mediaType: 'image/png', width: SAMPLE_HDR.width, height: SAMPLE_HDR.height,
    targetLang: 'zh-TW', blocks: [{ box: [60, 692, 396, 728], dir: 'h', src: 'お問い合わせはこちら', dst: '‥' }] });
  const { execFileSync } = require('node:child_process');
  const stats = JSON.parse(execFileSync(VENV, ['-I', '-B', '-c', code], { input, windowsHide: true }).toString('utf8').trim().split('\n').pop());
  assert.equal(stats.skipped, 0, JSON.stringify(stats));
  assert.equal(stats.substitutedGlyphs, 1);
  assert.equal(stats.missingGlyphs, 0);
  assert.equal(stats.partial, 0);
});

test('真 renderer：EXIF 旋轉的 JPEG、動圖 → IMAGE_UNSUPPORTED；寬高與實際不符 → IMAGE_RENDER_FAILED', { skip: !HAS_VENV && '本機沒有 venv' }, async () => {
  for (const name of ['render-exif.jpg', 'render-anim.gif']) {
    const buf = FIX(name);
    const hdr = parseImageHeader(buf);
    await rejectsCode(real().render({ buffer: buf, mediaType: hdr.mediaType, width: hdr.width, height: hdr.height, targetLang: 'zh-TW',
      blocks: [{ box: [2, 2, 30, 30], dir: 'h', src: 'a', dst: 'b' }] }), 'IMAGE_UNSUPPORTED');
  }
  await rejectsCode(real().render(req({ width: SAMPLE_HDR.width - 1, blocks: [] })), 'IMAGE_RENDER_FAILED');
});

test('真 renderer：相鄰框、超長譯文、框貼圖邊、直排、韓文 → 成功且尺寸相同；超長的截斷有記在 stats', { skip: !HAS_VENV && '本機沒有 venv' }, async () => {
  const W = SAMPLE_HDR.width;
  const H = SAMPLE_HDR.height;
  const long = '這是一段非常長的譯文，用來測試放不下時會擴框、縮字，最後截斷。'.repeat(12);
  const out = await real().render(req({ blocks: [
    { box: [60, 692, 396, 728], dir: 'h', src: 'お問い合わせはこちら', dst: long },
    { box: [700, 740, 815, 766], dir: 'h', src: '※写真は', dst: '※照片' },
    { box: [815, 740, 930, 766], dir: 'h', src: 'イメージです', dst: '僅供參考' },
    { box: [W - 60, H - 20, W, H], dir: 'h', src: 'c', dst: '貼著圖邊' },
    { box: [1082, 168, 1130, 610], dir: 'v', src: 'd', dst: '明天應該會下雨' },
  ] }));
  const h2 = parseImageHeader(decode(out));
  assert.deepEqual([h2.width, h2.height], [W, H]);
  assert.equal(out.stats.truncated, 1);
  assert.equal(out.stats.vertical, 1);
  const ko = await real().render(req({ targetLang: 'ko', blocks: [{ box: [60, 48, 310, 110], dir: 'h', src: 'x', dst: '한국어 번역' }] }));
  assert.equal(ko.stats.fontFallback, 0);
});

test('真 renderer（Codex #2）：上下相鄰、外擴擦除框互相重疊的兩個框 → 上面的長譯文不會擴進下面那塊（文字區不重疊，放不下就截斷）', { skip: !HAS_VENV && '本機沒有 venv' }, async () => {
  const long = '這是一段很長很長的譯文，放不進原來的框，一定要往下擴框才放得下。'.repeat(3);
  const out = await real().render(req({ blocks: [
    { box: [1082, 217, 1130, 247], dir: 'h', src: 'c', dst: '上一行' },
    { box: [1082, 250, 1130, 280], dir: 'h', src: 'a', dst: long },
    { box: [1082, 283, 1130, 313], dir: 'h', src: 'b', dst: '下一行' },
  ] }));
  assert.equal(out.stats.overlap, 0, JSON.stringify(out.stats));
  assert.equal(out.stats.truncated, 1, '上下都擴不出去就截斷');
  const down = await real().render(req({ blocks: [
    { box: [1082, 250, 1130, 280], dir: 'h', src: 'a', dst: long },
    { box: [1082, 283, 1130, 313], dir: 'h', src: 'b', dst: '下一行' },
  ] }));
  assert.equal(down.stats.overlap, 0, '只有下面相鄰：不擴進下面那塊');
  const split = await real().render(req({ blocks: [
    { box: [60, 142, 255, 176], dir: 'h', src: '期間限定キャ', dst: '限時活動' },
    { box: [258, 142, 532, 176], dir: 'h', src: 'ンペーン実施中', dst: '進行中' },
  ] }));
  assert.equal(split.stats.overlap, 0, JSON.stringify(split.stats));
  const roomy = await real().render(req({ blocks: [
    { box: [60, 692, 396, 728], dir: 'h', src: 'お問い合わせはこちら', dst: long + long },
    { box: [700, 740, 930, 766], dir: 'h', src: '※写真はイメージです', dst: '※照片僅供參考' },
  ] }));
  assert.equal(roomy.stats.overlap, 0);
  assert.equal(roomy.stats.expanded, 1);
});

const DENSE = () => FIX('render-dense-cards.png');
const DENSE_BLOCKS = [
  { box: [42, 9, 161, 33], dir: 'h', src: '注目の指標', dst: '關注指標' },
  { box: [29, 76, 307, 95], dir: 'h', src: '報告日別による陽性者数の推移', dst: '依通報日期的陽性人數變化' },
  { box: [29, 148, 151, 161], dir: 'h', src: '2022年1月13日 日別値', dst: '2022年1月13日 單日數值' },
  { box: [159, 148, 256, 161], dir: 'h', src: '（前日比: +926 人）', dst: '（較前日：+926 人）' },
  { box: [32, 195, 282, 210], dir: 'h', src: '発症日別による陽性者数の推移はこちら', dst: '依發病日期的陽性人數變化請點此' },
  { box: [40, 258, 66, 271], dir: 'h', src: '日別', dst: '單日' },
];
const DENSE_KEEP = [[107, 119, 125, 138], [97, 256, 123, 270]].map((box) => ({ box, dir: 'h' }));
const DENSE_DIGITS = [[28, 112, 101, 141]];
const DENSE_RULES = [
  [24, 184, 292, 185], [24, 216, 292, 217], [23, 185, 24, 216], [292, 185, 293, 216],
  [24, 247, 137, 248], [24, 277, 137, 278], [23, 248, 24, 277], [137, 248, 138, 277],
  [1, 46, 312, 47], [0, 47, 1, 286],
];
const denseReq = (extra = {}) => {
  const buf = DENSE();
  const hdr = parseImageHeader(buf);
  return { buffer: buf, mediaType: hdr.mediaType, width: hdr.width, height: hdr.height, targetLang: 'zh-TW', blocks: DENSE_BLOCKS, ...extra };
};
const changedIn = (a, b, rect) => {
  let n = 0;
  for (let y = rect[1]; y < rect[3]; y++) for (let x = rect[0]; x < rect[2]; x++) { const k = (y * a.width + x) * 4; if (a.px[k] !== b.px[k] || a.px[k + 1] !== b.px[k + 1] || a.px[k + 2] !== b.px[k + 2]) n += 1; }
  return n;
};

test('真 renderer（0.14.4 密集圖 #1）：框偏下、緊貼在沒有框的大數字下方 → 擦字不削到大數字（擦除區垂直方向只沿著連續的筆畫長、碰到空白就停）；小字照常換成譯文', { skip: !HAS_VENV && '本機沒有 venv' }, async () => {
  const out = await real().render(denseReq({ keep: DENSE_KEEP }));
  const before = decodeRgbaPng(DENSE(), { rgbOk: true });
  const after = decodeRgbaPng(decode(out), { rgbOk: true });
  for (const r of DENSE_DIGITS) assert.equal(sameRegion(before, after, r), null, `大數字 ${r} 被改了`);
  for (const b of DENSE_BLOCKS) assert.ok(changedIn(before, after, b.box) > 20, `${b.src} 沒有換成譯文`);
  assert.equal(out.stats.skipped, 0, JSON.stringify(out.stats));
});

test('真 renderer（0.14.4 密集圖 #2）：同文塊（「人」「累計」）以純保護框交給 renderer → 像素完全不動、不算在 blocks；框旁邊的按鈕、切換鈕、卡片細框線都不被擦、譯文不寫上去', { skip: !HAS_VENV && '本機沒有 venv' }, async () => {
  const out = await real().render(denseReq({ keep: DENSE_KEEP }));
  const before = decodeRgbaPng(DENSE(), { rgbOk: true });
  const after = decodeRgbaPng(decode(out), { rgbOk: true });
  for (const k of DENSE_KEEP) assert.equal(sameRegion(before, after, k.box), null, `保護框 ${k.box} 被改了`);
  assert.equal(out.stats.blocks, DENSE_BLOCKS.length);
  assert.equal(out.stats.kept, DENSE_KEEP.length);
  for (const r of DENSE_RULES) assert.equal(sameRegion(before, after, r), null, `框線 ${r} 被改了`);
});

const BORDER = () => FIX('render-dense-cards-borders.png');
const BORDER_BLOCKS = [
  { box: [39, 39, 101, 52], dir: 'h', src: '登録 186件', dst: '登記 186件' },
  { box: [159, 39, 221, 52], dir: 'h', src: '登録 243件', dst: '登記 243件' },
  { box: [26, 86, 114, 99], dir: 'h', src: '千人あたり12位', dst: '每千人中第12名' },
  { box: [146, 86, 234, 99], dir: 'h', src: '千人あたり35位', dst: '每千人中第35名' },
  { box: [39, 132, 101, 145], dir: 'h', src: '登録 317件', dst: '登記 317件' },
  { box: [159, 132, 221, 145], dir: 'h', src: '登録 452件', dst: '登記 452件' },
  { box: [26, 179, 114, 192], dir: 'h', src: '千人あたり17位', dst: '每千人中第17名' },
  { box: [146, 179, 234, 192], dir: 'h', src: '千人あたり21位', dst: '每千人中第21名' },
];
const BORDER_KEEP = [[52, 16, 88, 30], [172, 16, 208, 30], [52, 109, 88, 123], [172, 109, 208, 123]].map((box) => ({ box, dir: 'h' }));
const BORDER_DIGITS = [[36, 57, 100, 79], [156, 57, 220, 79], [36, 150, 100, 172], [156, 150, 220, 172]];
const BORDER_RULES = [
  [16, 93, 118, 96], [136, 93, 236, 96], [16, 186, 118, 189], [136, 186, 236, 189],
  [13, 20, 15, 92], [120, 20, 122, 92], [130, 20, 132, 92], [238, 20, 240, 92],
];
const borderReq = (extra = {}) => {
  const buf = BORDER();
  const hdr = parseImageHeader(buf);
  return { buffer: buf, mediaType: hdr.mediaType, width: hdr.width, height: hdr.height, targetLang: 'zh-TW', blocks: BORDER_BLOCKS, ...extra };
};

test('真 renderer（0.14.4 密集圖・框線 #1）：框偏下、上下緊鄰沒有框的大數字 → 擦字不削到大數字；小字照常換成譯文', { skip: !HAS_VENV && '本機沒有 venv' }, async () => {
  const out = await real().render(borderReq({ keep: BORDER_KEEP }));
  const before = decodeRgbaPng(BORDER(), { rgbOk: true });
  const after = decodeRgbaPng(decode(out), { rgbOk: true });
  for (const r of BORDER_DIGITS) assert.equal(sameRegion(before, after, r), null, `大數字 ${r} 被改了`);
  for (const b of BORDER_BLOCKS) assert.ok(changedIn(before, after, b.box) > 20, `${b.src} 沒有換成譯文`);
  assert.equal(out.stats.skipped, 0, JSON.stringify(out.stats));
});

test('真 renderer（0.14.4 密集圖・框線 #2）：同文塊（地名）以純保護框交給 renderer → 像素完全不動、不算在 blocks；框包到卡片框線（初始框偏移、和框線重疊）→ 框線不被擦、譯文不寫上去', { skip: !HAS_VENV && '本機沒有 venv' }, async () => {
  const out = await real().render(borderReq({ keep: BORDER_KEEP }));
  const before = decodeRgbaPng(BORDER(), { rgbOk: true });
  const after = decodeRgbaPng(decode(out), { rgbOk: true });
  for (const k of BORDER_KEEP) assert.equal(sameRegion(before, after, k.box), null, `保護框 ${k.box} 被改了`);
  assert.equal(out.stats.blocks, BORDER_BLOCKS.length);
  assert.equal(out.stats.kept, BORDER_KEEP.length);
  for (const r of BORDER_RULES) assert.equal(sameRegion(before, after, r), null, `卡片框線 ${r} 被改了`);
});

test('真 renderer（0.14.4）：一次可畫到 200 塊（舊上限 80）；超過 200 塊 → RENDER_FAILED（伺服器先截斷，不會送超過的）', { skip: !HAS_VENV && '本機沒有 venv' }, async () => {
  const grid = (n) => Array.from({ length: n }, (_, i) => ({ box: [(i % 20) * 60, 300 + Math.floor(i / 20) * 20, (i % 20) * 60 + 50, 300 + Math.floor(i / 20) * 20 + 16], dir: 'h', src: 'x', dst: '譯' }));
  const ok = await real().render(req({ blocks: grid(200) }));
  assert.equal(ok.stats.blocks, 200);
  await rejectsCode(real().render(req({ blocks: grid(201) })), 'IMAGE_RENDER_FAILED');
});

// ---- 四類擦錯（A120；plans/imt-lite-image-render-destructive.md）----

const { execFileSync } = require('node:child_process');
function rendererPy(lines, input) {
  const code = [
    'import sys, json',
    `sys.path.insert(0, ${JSON.stringify(path.dirname(RENDER_SCRIPT))})`,
    `import importlib; R = importlib.import_module(${JSON.stringify(path.basename(RENDER_SCRIPT, '.py'))})`,
    'import numpy as np',
    'from PIL import Image',
    'a = json.loads(sys.stdin.buffer.read().decode("utf-8"))',
    ...lines,
  ].join('\n');
  const out = execFileSync(VENV, ['-I', '-B', '-c', code], { input: JSON.stringify(input), windowsHide: true }).toString('utf8');
  return JSON.parse(out.trim().split('\n').pop());
}
test('真 renderer：尺寸上限和 inspectRenderable 的 long 相同（請求與實際圖檔兩處檢查）', { skip: !HAS_VENV && '本機沒有 venv' }, () => {
  const sizes = [[923, 13000], [1456, 8241], [4000, 3000], [4096, 2929], [923, 13001], [1457, 4097], [1456, 8242], [4097, 10]];
  const results = rendererPy([
    'import io',
    'def outcome(check):',
    '    try:',
    '        check()',
    '        return "ok"',
    '    except R.RenderError as e:',
    '        return e.code',
    'def png(w, h):',
    '    buf = io.BytesIO()',
    '    Image.new("L", (w, h), 255).save(buf, "PNG", compress_level=1)',
    '    return buf.getvalue()',
    'out = []',
    'for w, h in a["sizes"]:',
    '    req = {"width": w, "height": h, "blocks": [], "imageBase64": "x"}',
    '    out.append([outcome(lambda: R.validate_request(req)), outcome(lambda: R.open_image(png(w, h), w, h))])',
    'print(json.dumps(out))',
  ], { sizes });
  sizes.forEach(([width, height], i) => {
    let expected = 'ok';
    try { ir.inspectRenderable(SAMPLE, { mediaType: 'image/png', width, height }, { long: true }); } catch (e) { expected = e.code; }
    assert.equal(expected, i < 4 ? 'ok' : 'IMAGE_TOO_LARGE');
    assert.deepEqual(results[i], [expected, expected], `${width}x${height}`);
  });
});

const snapBadge = (name, box) => rendererPy([
  "rgb = np.ascontiguousarray(np.array(Image.open(a['file']).convert('RGB')))",
  'H, W = rgb.shape[:2]',
  "print(json.dumps(R.snap_to_badge(rgb, a['box'], W, H)))",
], { file: path.join(__dirname, 'fixtures', name), box });
const darkIn = (img, rect) => {
  let n = 0;
  for (let y = rect[1]; y < rect[3]; y++) for (let x = rect[0]; x < rect[2]; x++) { const k = (y * img.width + x) * 4; if (img.px[k] + img.px[k + 1] + img.px[k + 2] < 450) n += 1; }
  return n;
};

const BOLD_BOX = [19, 15, 171, 34];
const CAPSULE = [96, 74, 168, 94];
const CAPSULE_BOX = [101, 75, 163, 92];

test('真 renderer（A120 類 1）：粗黑小字的整行不是徽章 → 框不被縮成行內的一小段，整行原文都擦掉（框的左右兩端不留原文）', { skip: !HAS_VENV && '本機沒有 venv' }, async () => {
  assert.equal(snapBadge('render-bold-line.png', BOLD_BOX), null, '粗字行不吸附成徽章');
  const { after } = await renderFixture('render-bold-line.png', [{ box: BOLD_BOX, dir: 'h', src: 'Ab-Cレンタル不要', dst: '免費' }]);
  const edge = Math.round(0.2 * (BOLD_BOX[2] - BOLD_BOX[0]));
  const left = darkIn(after, [BOLD_BOX[0], BOLD_BOX[1], BOLD_BOX[0] + edge, BOLD_BOX[3]]);
  const right = darkIn(after, [BOLD_BOX[2] - edge, BOLD_BOX[1], BOLD_BOX[2], BOLD_BOX[3]]);
  assert.deepEqual([left, right], [0, 0], `框的左右兩端還有深色像素（左 ${left}、右 ${right}）`);
});

test('真 renderer（A120 類 1 對照）：深色膠囊上的白字、框左右貼著字 → 照樣吸附到整個膠囊、走徽章分支；膠囊外面不被改', { skip: !HAS_VENV && '本機沒有 venv' }, async () => {
  assert.deepEqual(snapBadge('render-bold-line.png', CAPSULE_BOX), CAPSULE);
  const { out, before, after } = await renderFixture('render-bold-line.png', [{ box: CAPSULE_BOX, dir: 'h', src: '会員限定', dst: '會員' }]);
  assert.equal(out.stats.inner, 1, JSON.stringify(out.stats));
  assert.ok(changedIn(before, after, CAPSULE) > 20, '膠囊裡換成譯文');
  for (let y = CAPSULE[1] - 8; y < CAPSULE[3] + 8; y++) {
    for (let x = CAPSULE[0] - 8; x < CAPSULE[2] + 8; x++) {
      if (x >= CAPSULE[0] && x < CAPSULE[2] && y >= CAPSULE[1] && y < CAPSULE[3]) continue;
      const k = (y * before.width + x) * 4;
      const diff = Math.abs(after.px[k] - before.px[k]) + Math.abs(after.px[k + 1] - before.px[k + 1]) + Math.abs(after.px[k + 2] - before.px[k + 2]);
      assert.ok(diff <= 6, `膠囊外面 (${x},${y}) 被改了（差 ${diff}）`);
    }
  }
});

const LOGO_BOX = [18, 12, 208, 116];
const LOGO_P = [2, 0, 224, 132];
const PILL = [144, 157, 254, 176];
const PILL_BOX = [151, 159, 246, 174];

test('真 renderer（A120 類 4）：帶黑描邊與陰影的大標誌字 → 不當成徽章（不塗成黑影），整塊保留原圖、外擴框裡一個像素都不變；旁邊的黑色膠囊照樣當徽章翻譯', { skip: !HAS_VENV && '本機沒有 venv' }, async () => {
  const { out, before, after } = await renderFixture('render-outlined.png', [
    { box: LOGO_BOX, dir: 'h', src: 'まるとく\nセール', dst: '超值\n特賣' },
    { box: PILL_BOX, dir: 'h', src: '詳しくはこちら', dst: '詳情點此' },
  ]);
  assert.deepEqual([out.stats.skipped, out.stats.inner, out.stats.missed], [1, 1, 1], JSON.stringify(out.stats));
  assert.equal(sameRegion(before, after, LOGO_P), null, '標誌字的外擴框被改了');
  assert.ok(changedIn(before, after, PILL) > 20, '膠囊裡換成譯文');
});

const NOTE_BOX = [25, 116, 144, 129];
const NOTE_INK_TOP = 117;

test('真 renderer（A120 類 4）：描邊標誌字整塊保留時，外擴框伸進旁邊別塊的框（正下方緊貼的小字）→ 那塊照常擦掉原文、換成譯文（不被標誌字的保護範圍補回原文）；標誌字本身不變', { skip: !HAS_VENV && '本機沒有 venv' }, async () => {
  const { out, before, after } = await renderFixture('render-outlined.png', [
    { box: LOGO_BOX, dir: 'h', src: 'まるとく\nセール', dst: '超值\n特賣' },
    { box: NOTE_BOX, dir: 'h', src: '※画像はイメージです', dst: '示意圖' },
  ]);
  assert.equal(out.stats.skipped, 1, JSON.stringify(out.stats));
  assert.equal(sameRegion(before, after, LOGO_BOX), null, '標誌字被改了');
  const edge = Math.round(0.2 * (NOTE_BOX[2] - NOTE_BOX[0]));
  const left = darkIn(after, [NOTE_BOX[0], NOTE_INK_TOP, NOTE_BOX[0] + edge, NOTE_BOX[3]]);
  const right = darkIn(after, [NOTE_BOX[2] - edge, NOTE_INK_TOP, NOTE_BOX[2], NOTE_BOX[3]]);
  assert.deepEqual([left, right], [0, 0], `小字那塊的左右兩端還有原文（左 ${left}、右 ${right}）`);
});

const ALPHA_PILL = [56, 30, 144, 50];
const ALPHA_PILL_BOX = [61, 31, 139, 49];

test('真 renderer（A120 修訂 1-3）：透明底上的不透明徽章 → 不做凸形檢查（透明像素底下的 RGB 不是背景），照舊走徽章分支；原本透明的像素仍全透明', { skip: !HAS_VENV && '本機沒有 venv' }, async () => {
  const { out, before, after } = await renderFixture('render-alpha-badge.png', [{ box: ALPHA_PILL_BOX, dir: 'h', src: '限定セール', dst: '限定特賣' }]);
  assert.equal(out.stats.inner, 1, JSON.stringify(out.stats));
  let transparent = 0;
  for (let k = 3; k < before.px.length; k += 4) {
    if (before.px[k] !== 0) continue;
    transparent += 1;
    assert.equal(after.px[k], 0, `原本透明的像素 (${((k - 3) / 4) % before.width},${Math.floor((k - 3) / 4 / before.width)}) 變得不透明`);
  }
  assert.ok(transparent > 10000);
  assert.ok(changedIn(before, after, ALPHA_PILL) > 20, '膠囊裡換成譯文');
});

const planOf = (name, blocks) => rendererPy([
  "raw = open(a['file'], 'rb').read()",
  "W, H = Image.open(a['file']).size",
  'fmt, rgb, alpha = R.open_image(raw, W, H)',
  "plans = R.plan_blocks(rgb, alpha, a['blocks'], W, H)",
  "print(json.dumps([{'box': [int(v) for v in p['box']], 'E': [int(v) for v in p['E']], 'T': [int(v) for v in p['T']], 'skip': bool(p['skip']), 'inner': bool(p['inner'])} for p in plans]))",
], { file: path.join(__dirname, 'fixtures', name), blocks });

test('真 renderer（A120 修訂 1-2）：直書塊的擦除區、文字區照舊（固定值）——image-sample 的直書欄、render-thin-lines 旁邊貼著同色細線的直書欄', { skip: !HAS_VENV && '本機沒有 venv' }, () => {
  assert.deepEqual(planOf('image-sample.png', [{ box: [1082, 168, 1130, 610], dir: 'v', src: 'd', dst: '明天應該會下雨' }]),
    [{ box: [1082, 168, 1130, 610], E: [1075, 161, 1137, 617], T: [1082, 168, 1130, 610], skip: false, inner: false }]);
  assert.deepEqual(planOf('render-thin-lines.png', [{ box: [362, 61, 381, 123], dir: 'v', src: '縦書き', dst: '直書' }]),
    [{ box: [362, 61, 381, 123], E: [359, 58, 384, 126], T: [362, 61, 381, 123], skip: false, inner: false }]);
});

const TICK_LABELS = [
  { box: [24, 62, 76, 86], dir: 'h', src: '第2期', dst: '二' },
  { box: [98, 62, 161, 86], dir: 'h', src: '第15期', dst: '五' },
  { box: [178, 62, 241, 86], dir: 'h', src: '第30期', dst: '三' },
];
const CUT_STROKE_LABEL = { box: [265, 73, 335, 90], dir: 'h', src: '三か月', dst: '三' };
const padOf = (box) => Math.max(3, Math.round(0.15 * Math.min(box[2] - box[0], box[3] - box[1])));

test('真 renderer（A120 類 3）：時間軸的刻度、點線貼著標籤的框 → 擦字不順著細線往上長，外擴框以上的刻度與點線一個像素都不變；標籤照常換成譯文', { skip: !HAS_VENV && '本機沒有 venv' }, async () => {
  const { before, after } = await renderFixture('render-thin-lines.png', [...TICK_LABELS, CUT_STROKE_LABEL]);
  for (const b of TICK_LABELS) {
    const top = b.box[1] - padOf(b.box);
    assert.equal(sameRegion(before, after, [b.box[0] - 20, 0, b.box[2] + 20, top]), null, `${b.src} 上方的刻度或點線被改了`);
    assert.ok(changedIn(before, after, b.box) > 20, `${b.src} 沒有換成譯文`);
  }
});

test('真 renderer（A120 類 3 對照）：框偏下、「三」的上橫整個落在框外 2px（和框裡被切到的字同一行）→ 照樣擦乾淨', { skip: !HAS_VENV && '本機沒有 venv' }, async () => {
  const { before, after } = await renderFixture('render-thin-lines.png', [...TICK_LABELS, CUT_STROKE_LABEL]);
  assert.equal(darkIn(after, [264, 66, 286, 72]), 0, '框外那一筆沒擦乾淨');
  assert.ok(changedIn(before, after, CUT_STROKE_LABEL.box) > 20, '標籤換成譯文');
});

const CUT_BOX = [22, 32, 93, 54];

test('真 renderer（A120 修訂 1-1）：沿文字方向緊接著擦不掉的實心字形（cut）→ 照舊整塊跳過、外擴框一個像素都不變（新的擦字規則提早停也不影響這個決定）', { skip: !HAS_VENV && '本機沒有 venv' }, async () => {
  const { out, before, after } = await renderFixture('render-cut-skip.png', [{ box: CUT_BOX, dir: 'h', src: 'なのに', dst: '可是' }]);
  assert.deepEqual([out.stats.skipped, out.stats.missed], [1, 1], JSON.stringify(out.stats));
  const pad = padOf(CUT_BOX);
  assert.equal(sameRegion(before, after, [CUT_BOX[0] - pad, CUT_BOX[1] - pad, CUT_BOX[2] + pad, CUT_BOX[3] + pad]), null);
});

test('真 renderer（render-v7 標誌字回報的反例）：同三張圖（標誌字、描邊標誌字、cut）——譯文和原文相同、或整塊是純保護框 → 照舊不動，不算 missed', { skip: !HAS_VENV && '本機沒有 venv' }, async () => {
  const cases = [
    ['render-logo.png', [8, 10, 120, 54], 'ドキドキ秘密基地'],
    ['render-outlined.png', LOGO_BOX, 'まるとく\nセール'],
    ['render-outlined.png', LOGO_BOX, 'まるとくセール'],
    ['render-cut-skip.png', CUT_BOX, 'なのに'],
  ];
  for (const [file, box, text] of cases) {
    const same = await renderFixture(file, [{ box, dir: 'h', src: text, dst: text }]);
    assert.deepEqual([same.out.stats.skipped, same.out.stats.missed], [1, 0], `${file} 同文：${JSON.stringify(same.out.stats)}`);
    const buffer = FIX(file);
    const h = parseImageHeader(buffer);
    const far = { box: [h.width - 6, h.height - 6, h.width - 1, h.height - 1], dir: 'h', src: 'あ', dst: 'あ' };
    const kept = await real().render({ buffer, mediaType: h.mediaType, width: h.width, height: h.height, targetLang: 'zh-TW', blocks: [far], keep: [{ box, dir: 'h' }] });
    assert.deepEqual([kept.stats.kept, kept.stats.missed], [1, 0], `${file} 保護框：${JSON.stringify(kept.stats)}`);
  }
});

const ALONG_BLOCKS = [
  { box: [173, 20, 276, 48], dir: 'h', src: '受付終了', dst: '截止' },
  { box: [333, 26, 433, 47], dir: 'h', src: '店頭で受取', dst: '門市' },
  { box: [51, 91, 172, 112], dir: 'h', src: '注目の新商品', dst: '新品' },
  { box: [20, 149, 174, 171], dir: 'h', src: '春の新作を順次入荷中', dst: '春' },
];

test('真 renderer（A120 類 2）：框已經包住全部原文 → 擦字不沿著文字方向跨過空白：旁邊沒有框的日期與「>」、按鈕的左右框線、標題左邊的小圖示一個像素都不變；各塊照常換成譯文', { skip: !HAS_VENV && '本機沒有 venv' }, async () => {
  const { before, after } = await renderFixture('render-along-gap.png', ALONG_BLOCKS);
  assert.equal(sameRegion(before, after, [16, 14, 162, 52]), null, '(a) 日期與「>」被改了');
  assert.equal(sameRegion(before, after, [316, 16, 322, 57]), null, '(b) 按鈕左框線被改了');
  assert.equal(sameRegion(before, after, [444, 16, 450, 57]), null, '(b) 按鈕右框線被改了');
  assert.equal(sameRegion(before, after, [24, 88, 48, 114]), null, '(c) 標題左邊的小圖示被改了');
  for (const b of ALONG_BLOCKS) assert.ok(changedIn(before, after, b.box) > 20, `${b.src} 沒有換成譯文`);
});

test('真 renderer（A120 類 2 對照）：框真的太短（原文 10 個字、框只包到 7 個字）→ 照樣沿著字擦到底，框外後 3 個字不留深色像素', { skip: !HAS_VENV && '本機沒有 venv' }, async () => {
  const { after } = await renderFixture('render-along-gap.png', ALONG_BLOCKS);
  assert.equal(darkIn(after, [175, 149, 239, 171]), 0, '框外的後 3 個字沒擦乾淨');
});

test('真 renderer（A120 類 2，密集圖）：區塊標題左邊緊鄰的小圖示（沒有框）→ 擦字不跨過空白擦到圖示，圖示像素不變', { skip: !HAS_VENV && '本機沒有 venv' }, async () => {
  const out = await real().render(denseReq({ keep: DENSE_KEEP }));
  const before = decodeRgbaPng(DENSE(), { rgbOk: true });
  const after = decodeRgbaPng(decode(out), { rgbOk: true });
  assert.equal(sameRegion(before, after, [10, 9, 38, 33]), null, '區塊標題左邊的圖示被改了');
});

const SHORT_INDENT = { box: [20, 13, 285, 66], dir: 'h', src: '春の新作を順次入荷中\n春の新作を順次入荷中', dst: '春\n春' };
const SHORT_MIXED = { box: [20, 99, 117, 120], dir: 'h', src: 'ab CARD 残高', dst: '餘額' };

test('真 renderer（A120 類 2 回歸，多行縮排）：第一行縮排、框只包到第一行的前 7 個字 → 各行分別量缺多少原文，第一行框外的後 3 個字照樣擦乾淨', { skip: !HAS_VENV && '本機沒有 venv' }, async () => {
  const { after } = await renderFixture('render-along-short.png', [SHORT_INDENT, SHORT_MIXED]);
  assert.equal(darkIn(after, [286, 14, 349, 35]), 0, '第一行框外的後 3 個字沒擦乾淨');
});

const NEIGHBOR_CASES = [
  ['B1 圖上兩行、原文一行：右邊比字帶高的直線', { box: [20, 10, 106, 63], src: '受付終了受付終了' }, [114, 0, 119, 42]],
  ['B2 圖上一行、原文兩行：右邊的「12/25」', { box: [20, 80, 106, 103], src: '受付\n終了' }, [114, 80, 173, 105]],
  ['B3 有橫向空隙的字（量成好幾個字帶）：右邊的「12/25」', { box: [20, 122, 107, 142], src: '二三ミニ' }, [115, 120, 174, 145]],
  ['A1a 框右緣切進最後一個字 7px：右邊 12px 的「12/25」', { box: [20, 160, 98, 183], src: '受付終了' }, [116, 160, 175, 185]],
  ['A1b 同上：右邊 10px 一樣高的直線', { box: [20, 200, 98, 223], src: '受付終了' }, [114, 199, 118, 224]],
  ['A1c 同上：右邊 10px 的小圖示', { box: [20, 240, 98, 263], src: '受付終了' }, [114, 239, 134, 260]],
  ['A1d 12px 小字、框短 3px：右邊 6px 的「12/25」', { box: [20, 279, 63, 292], src: '受付終了' }, [71, 278, 104, 293]],
  ['A2 框左緣拉到左邊日期「2031.7.4」的右緣', { box: [109, 310, 206, 333], src: '受付終了' }, [18, 309, 106, 334]],
];

test('真 renderer（A120 類 2 鄰物保護）：行數對不上、或框的邊切過字／沾到鄰字時，旁邊沒有框的字、直線、小圖示一個像素都不變（外擴框以外）', { skip: !HAS_VENV && '本機沒有 venv' }, async () => {
  const bad = [];
  for (const [label, b, nb] of NEIGHBOR_CASES) {
    const { before, after } = await renderFixture('render-along-neighbor.png', [{ box: b.box, dir: 'h', src: b.src, dst: '截止' }]);
    const n = changedIn(before, after, nb);
    if (n) bad.push(`${label}：鄰物被改了 ${n} 像素`);
  }
  assert.deepEqual(bad, []);
});

test('真 renderer（A120 類 2 回歸，半形英數混排）：框的右緣切過倒數第二個字、最後一個字整個在框外 → 照樣擦到底（框外不留「高」）', { skip: !HAS_VENV && '本機沒有 venv' }, async () => {
  const { after } = await renderFixture('render-along-short.png', [SHORT_INDENT, SHORT_MIXED]);
  assert.equal(darkIn(after, [118, 99, 150, 121]), 0, '框外的原文沒擦乾淨');
});

// ---- 框整段偏移（render-v6；plans/imt-lite-image-box-align.md）----
const DRIFT = {
  period: [31, 276, 141, 295], date: [30, 312, 457, 331], method: [31, 373, 129, 392], one: [29, 409, 524, 430], two: [29, 445, 348, 464],
};
const DRIFT_TOP = [
  { box: [14, 19, 474, 40], dir: 'h', src: '年末は、お部屋をすっきり片づけたくなる季節です', dst: '年末是想把房間整理乾淨的季節' },
  { box: [13, 58, 470, 79], dir: 'h', src: '毎日のお手入れを、もっと手軽に楽しみませんか？', dst: '要不要讓每天的保養更輕鬆愉快？' },
  { box: [25, 95, 444, 116], dir: 'h', src: '「CLEAN Pro 300＜CP-3X＞」を抽選でお届け、', dst: '「CLEAN Pro 300＜CP-3X＞」抽獎送出、' },
];
const DRIFT_PANEL = [
  { box: [28, 271, 142, 292], dir: 'h', src: '■受付期間：', dst: '■期間：' },
  { box: [28, 307, 329, 328], dir: 'h', src: '2031年3月4日（水）〜3月18日（水）21:00まで', dst: '2031年3月4日（三）〜3月18日（三）21:00止' },
  { box: [28, 362, 130, 383], dir: 'h', src: '■参加方法', dst: '方法' },
  { box: [28, 394, 525, 417], dir: 'h', src: '①公式アプリ（@hanamaru）をダウンロードして登録', dst: '下載' },
];
const DRIFT_TWO = (top) => ({ box: [28, top, 349, top + 20], dir: 'h', src: '②対象の投稿をシェアしてください', dst: '分享' });
const DRIFT_SET_A = [...DRIFT_TOP, ...DRIFT_PANEL, DRIFT_TWO(427)];
const DRIFT_SET_B = [...DRIFT_TOP, ...DRIFT_PANEL, DRIFT_TWO(423)];
const DRIFT_GUARDS = 'render-drift-guards.png';
const DRIFT_FONT_SHARE = 0.7;

const alignOf = (name, blocks) => rendererPy([
  "raw = open(a['file'], 'rb').read()",
  "W, H = Image.open(a['file']).size",
  'fmt, rgb, alpha = R.open_image(raw, W, H)',
  "out, dys, capped = R.align_boxes(rgb, alpha, a['blocks'], W, H)",
  "print(json.dumps({'dys': dys, 'capped': capped, 'boxes': [[float(v) for v in b['box']] for b in out], 'ambiguous': [bool(b.get('ambiguous')) for b in out]}))",
], { file: path.join(__dirname, 'fixtures', name), blocks });
const newInkRows = (before, after, rect) => {
  let rows = 0;
  for (let y = rect[1] - 4; y < rect[3] + 4; y++) {
    for (let x = rect[0]; x < rect[2]; x++) {
      const k = (y * after.width + x) * 4;
      if (after.px[k] + after.px[k + 1] + after.px[k + 2] < 450
        && (after.px[k] !== before.px[k] || after.px[k + 1] !== before.px[k + 1] || after.px[k + 2] !== before.px[k + 2])) { rows += 1; break; }
    }
  }
  return rows;
};
const hb = (box, src = 'テスト', dst = '測試') => ({ box, dir: 'h', src, dst });
const kb = (box) => ({ box, dir: 'h', src: '', dst: '', keep: true });

test('真 renderer（render-v6 框偏移）：框在下半部一致往上偏（照模型那次的框）→ 先對齊到那一行：最後一句不再被當空框跳過、譯文字級接近原字高、①②與「方法」的原文擦乾淨；上半剛好的框不動', { skip: !HAS_VENV && '本機沒有 venv' }, async () => {
  const { out, before, after } = await renderFixture('render-box-drift.png', DRIFT_SET_A);
  assert.equal(out.stats.skipped, 0, `② 不再被當成空框跳過：${JSON.stringify(out.stats)}`);
  const short = Object.entries(DRIFT).map(([name, rect]) => [name, newInkRows(before, after, rect), rect[3] - rect[1]])
    .filter(([, rows, h]) => rows < DRIFT_FONT_SHARE * h);
  assert.deepEqual(short, [], '譯文字高不到原文字高 0.7 倍的行（[行, 譯文字高, 原文字高]）');
  for (const name of ['method', 'one', 'two']) {
    const r = DRIFT[name];
    const n = darkIn(after, [r[0] + 50, r[1], r[2] + 1, r[3]]);
    assert.equal(n, 0, `${name} 譯文之後還留原文（${n} 個深色像素）`);
  }
  assert.equal(out.stats.aligned, 5, JSON.stringify(out.stats));
  const { dys, capped } = alignOf('render-box-drift.png', DRIFT_SET_A);
  assert.deepEqual(dys.slice(0, 3), [0, 0, 0], '上半剛好的框不動');
  assert.equal(capped, 0);
});

test('真 renderer（render-v6 框偏移）：② 的框幾乎整塊壓在①的下半（照 run3）→ 位移依序和預期相同（② 往下搬回自己那一行 +22、不是往上搬到①）；②有譯文、①的原文擦乾淨', { skip: !HAS_VENV && '本機沒有 venv' }, async () => {
  const { before, after } = await renderFixture('render-box-drift.png', DRIFT_SET_B);
  assert.ok(newInkRows(before, after, DRIFT.two) >= DRIFT_FONT_SHARE * (DRIFT.two[3] - DRIFT.two[1]), '② 那一行有譯文');
  const r = DRIFT.one;
  assert.equal(darkIn(after, [r[0] + 50, r[1], r[2] + 1, r[3]]), 0, '①的原文擦乾淨');
  const { dys } = alignOf('render-box-drift.png', DRIFT_SET_B);
  const want = [0, 0, 0, 4, 4, 10, 14, 22];
  dys.forEach((d, i) => assert.ok(Math.abs(d - want[i]) <= 1, `第 ${i + 1} 塊 dy=${d}（預期 ${want[i]}）：${JSON.stringify(dys)}`));
});

test('真 renderer（render-v6 模稜兩可不搬）：只送第二句（模型漏了上一行的框）、框夾在兩行中間，往上、往下搬一樣近 → 不搬；仍是空框 → 記 missed（回應標 partial），沒有框的上一行一個像素都不變', { skip: !HAS_VENV && '本機沒有 venv' }, async () => {
  assert.deepEqual(alignOf('render-box-drift.png', [DRIFT_TWO(427)]).dys, [0], '−18／+18 同分：不搬');
  const { out, before, after } = await renderFixture('render-box-drift.png', [DRIFT_TWO(427)]);
  assert.equal(out.stats.missed, 1, JSON.stringify(out.stats));
  assert.equal(sameRegion(before, after, [20, 400, 540, 436]), null, '沒有框的上一行（①）被改了');
  assert.deepEqual(alignOf(DRIFT_GUARDS, [hb([20, 321, 240, 342])]).dys, [10], '另一個方向比較遠：照舊搬');
  assert.deepEqual(alignOf('render-box-drift.png', [hb([14, 11, 474, 32], DRIFT_TOP[0].src)]).dys, [8], '另一個方向沒有行：照舊搬');
});

test('真 renderer（render-v6 模稜兩可＝位移一樣遠）：自己的行明顯比較近、只因鄰塊的平滑成本補平差額的不算平手 → 照舊搬；被上一塊占住的候選不算', { skip: !HAS_VENV && '本機沒有 venv' }, () => {
  assert.deepEqual(alignOf('render-box-drift.png', [hb([30, 378.5, 130, 399.5]), hb([28, 426, 129, 450])]).dys, [-6, 16]);
  assert.deepEqual(alignOf(DRIFT_GUARDS, [hb([20, 201, 220, 222]), hb([20, 274, 240, 295]), hb([20, 325, 240, 346])]).dys, [6, -15, 6]);
  assert.deepEqual(alignOf('render-box-drift.png', [hb([28, 408, 525, 431], DRIFT_PANEL[3].src), DRIFT_TWO(427)]).dys, [0, 18], '①剛好、②往上那一行被①占住：照舊 +18');
});

test('真 renderer（render-v6 模稜兩可＝沒翻）：框夾在兩行正中間（框高 20／22／26／32，框裡墨水不一定少於 3%）→ 不擦不寫、算進 missed；①②兩行一個像素都不變', { skip: !HAS_VENV && '本機沒有 venv' }, async () => {
  for (const h of [20, 22, 26, 32]) {
    const top = 437 - h / 2;
    const block = { ...DRIFT_TWO(427), box: [28, top, 349, top + h] };
    const { out, before, after } = await renderFixture('render-box-drift.png', [block]);
    assert.deepEqual([out.stats.missed, out.stats.skipped], [1, 1], `框高 ${h}：${JSON.stringify(out.stats)}`);
    assert.equal(sameRegion(before, after, [20, 400, 540, 470]), null, `框高 ${h}：①②被改了`);
  }
});

const SANDWICH_A = hb([20, 206, 220, 229]);
const SANDWICH_C = hb([20, 330, 240, 353]);

test('真 renderer（render-v6 模稜兩可＝沒翻，鄰居不搬）：上下的框都剛好、中間的框夾在兩條沒有框的行正中間（框高 20～32）→ 一律當成沒翻（missed、不擦不寫），兩條沒有框的行一個像素都不變', { skip: !HAS_VENV && '本機沒有 venv' }, async () => {
  const bad = [];
  for (const h of [20, 22, 24, 26, 28, 30, 32]) {
    const top = 287 - h / 2;
    const { out, before, after } = await renderFixture(DRIFT_GUARDS, [SANDWICH_A, hb([20, top, 240, top + h]), SANDWICH_C]);
    const changed = changedIn(before, after, [10, 256, 300, 318]);
    if (out.stats.missed !== 1 || out.stats.skipped !== 1 || changed) bad.push(`框高 ${h}：missed=${out.stats.missed} skipped=${out.stats.skipped} 沒框的行改了 ${changed}px`);
  }
  assert.deepEqual(bad, []);
});

test('真 renderer（render-v6 模稜兩可的反例）：框正好在等距的行上（剛好、±1px、高 24／30、密排、兩行一塊、box-drift 每行都有框）→ 沒有任何塊被標成分不出、missed 0', { skip: !HAS_VENV && '本機沒有 venv' }, async () => {
  const three = (dy, h) => [[260, 279], [296, 315], [332, 351]].map(([a, b]) => { const c = (a + b) / 2 + dy; return hb([20, c - h / 2, 260, c + h / 2]); });
  const sets = [
    [DRIFT_GUARDS, three(0, 21)], [DRIFT_GUARDS, three(1, 21)], [DRIFT_GUARDS, three(-1, 21)], [DRIFT_GUARDS, three(0, 24)], [DRIFT_GUARDS, three(0, 30)],
    [DRIFT_GUARDS, [hb([300, 11, 560, 32]), hb([300, 33, 560, 54]), hb([300, 55, 560, 76])]],
    [DRIFT_GUARDS, [hb([20, 179, 220, 228], 'テスト\nテスト'), hb([310, 179, 510, 228], 'テスト\nテスト')]],
    ['render-box-drift.png', [hb([14, 19, 474, 40]), hb([13, 57, 470, 78]), hb([25, 97, 444, 118]), hb([40, 174, 260, 195]), hb([320, 211, 460, 232]),
      hb([28, 275, 142, 296]), hb([28, 311, 458, 332]), hb([28, 372, 130, 393]), hb([28, 408, 525, 431]), hb([28, 444, 349, 465])]],
  ];
  const bad = [];
  for (const [name, blocks] of sets) {
    const { dys, ambiguous } = alignOf(name, blocks);
    if (ambiguous.some(Boolean) || dys.some(Boolean)) bad.push(`${name} ${JSON.stringify(blocks.map((b) => b.box))}：dy=${dys} ambiguous=${ambiguous}`);
    const { out } = await renderFixture(name, blocks);
    if (out.stats.missed) bad.push(`${name}：missed=${out.stats.missed}`);
  }
  assert.deepEqual(bad, []);
});

const CHECK_A = hb([20, 395, 230, 425]);
const CHECK_B = hb([20, 423, 250, 453]);
const CHECK_C = kb([230, 455, 310, 470]);

test('真 renderer（render-v6 整體檢查）：兩塊原本相交的框一起往下搬、另一條鏈的保護框擋住下面那塊的目標位置 → 這條鏈全部退回 dy＝0（不會上面那塊搬進下面那塊）；每一對的相交面積不比原本大、上下順序不變', { skip: !HAS_VENV && '本機沒有 venv' }, () => {
  assert.deepEqual(alignOf(DRIFT_GUARDS, [CHECK_A, CHECK_B]).dys, [10, 10], '沒有保護框時兩塊一起搬回自己那一行');
  const blocks = [CHECK_A, CHECK_B, CHECK_C];
  const { dys, boxes } = alignOf(DRIFT_GUARDS, blocks);
  assert.deepEqual(dys, [0, 0, 0]);
  const area = (a, b) => Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0])) * Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]));
  for (let i = 0; i < blocks.length; i++) {
    for (let j = i + 1; j < blocks.length; j++) {
      assert.ok(area(boxes[i], boxes[j]) <= area(blocks[i].box, blocks[j].box), `第 ${i + 1}、${j + 1} 塊的相交面積變大`);
      assert.equal(Math.sign(boxes[j][1] - boxes[i][1]), Math.sign(blocks[j].box[1] - blocks[i].box[1]), `第 ${i + 1}、${j + 1} 塊上下順序變了`);
    }
  }
});

test('真 renderer（render-v6 保護框）：看得出單行的保護框跟著同一欄的偏移搬回自己的行；兩行高的保護框不動；圖上沒有任何有原文的橫書塊時保護框不動', { skip: !HAS_VENV && '本機沒有 venv' }, () => {
  const keepTwo = [...DRIFT_TOP, ...DRIFT_PANEL, kb([28, 427, 349, 447])];
  assert.equal(alignOf('render-box-drift.png', keepTwo).dys[7], 18, '② 換成保護框也照樣搬回自己那一行');
  assert.deepEqual(alignOf('render-box-drift.png', [kb([28, 427, 349, 447])]).dys, [0], '沒有有原文的橫書塊：保護框不動');
  assert.deepEqual(alignOf(DRIFT_GUARDS, [hb([20, 179, 220, 228], 'テスト\nテスト'), kb([310, 171, 510, 220])]).dys, [0, 0]);
});

const GRID_CELLS = [hb([18, 23, 65, 40]), hb([107, 23, 156, 40]), hb([197, 23, 247, 40]), hb([18, 59, 81, 75]), hb([107, 59, 141, 76]), hb([198, 59, 230, 76])];
const GRID_LINES = [[10, 10, 281, 11], [10, 46, 281, 47], [10, 82, 281, 83], [10, 10, 11, 83], [100, 10, 101, 83], [190, 10, 191, 83], [280, 10, 281, 83]];
const THREE = [hb([20, 259, 260, 280]), hb([20, 321, 240, 342])];

test('真 renderer（render-v6 防誤搬）：格線表格、密排段落、注音、深色膠囊、漸層底上的字 → 框都不動；兩行一塊：剛好的不動、偏上 8px 的搬回 +8；中間沒框的一行：下方的框搬回自己那行', { skip: !HAS_VENV && '本機沒有 venv' }, () => {
  assert.deepEqual(alignOf(DRIFT_GUARDS, GRID_CELLS).dys, [0, 0, 0, 0, 0, 0], '格線表格');
  assert.deepEqual(alignOf(DRIFT_GUARDS, [hb([300, 11, 560, 32]), hb([300, 39, 560, 60]), hb([300, 55, 560, 76])]).dys, [0, 0, 0], '密排（中間那行偏下 6px）');
  assert.deepEqual(alignOf(DRIFT_GUARDS, [hb([19, 130, 220, 151])]).dys, [0], '注音：框剛好包住本文');
  assert.deepEqual(alignOf(DRIFT_GUARDS, [hb([19, 125, 220, 146])]).dys, [0], '注音：框偏上 5px（包到注音）');
  assert.deepEqual(alignOf(DRIFT_GUARDS, [hb([330, 263, 394, 280])]).dys, [0], '深色膠囊（框偏上 4px）');
  assert.deepEqual(alignOf(DRIFT_GUARDS, [hb([312, 341, 511, 360])]).dys, [0], '漸層底（框偏下 6px）');
  assert.deepEqual(alignOf(DRIFT_GUARDS, [hb([20, 179, 220, 228], 'テスト\nテスト'), hb([310, 171, 510, 220], 'テスト\nテスト')]).dys, [0, 8], '兩行一塊');
  assert.deepEqual(alignOf(DRIFT_GUARDS, THREE).dys, [0, 10], '沒框的一行');
});

test('真 renderer（render-v6 防誤搬）：中間沒框的那一行、表格格線一個像素都不變；深色膠囊照舊吸附成徽章', { skip: !HAS_VENV && '本機沒有 venv' }, async () => {
  const three = await renderFixture(DRIFT_GUARDS, THREE);
  assert.equal(sameRegion(three.before, three.after, [10, 290, 300, 320]), null, '沒框的那一行被改了');
  assert.ok(changedIn(three.before, three.after, [21, 332, 239, 351]) > 20, '下方那行換成譯文');
  const grid = await renderFixture(DRIFT_GUARDS, GRID_CELLS);
  for (const r of GRID_LINES) assert.equal(sameRegion(grid.before, grid.after, r), null, `表格格線 ${r} 被改了`);
  const pill = await renderFixture(DRIFT_GUARDS, [hb([330, 263, 394, 280], '会員限定', '會員')]);
  assert.equal(pill.out.stats.inner, 1, JSON.stringify(pill.out.stats));
});

test('真 renderer（render-v6 既有夾具鎖）：既有測試用到的框（密集圖、密集圖・框線、徽章、刻度、沿文字方向、粗字行、描邊字、cut、透明底徽章、image-sample 的幾組）→ align_boxes 全部不動', { skip: !HAS_VENV && '本機沒有 venv' }, () => {
  const sets = [
    ['render-dense-cards.png', [...DENSE_BLOCKS, ...DENSE_KEEP.map((k) => kb(k.box))]],
    ['render-dense-cards-borders.png', [...BORDER_BLOCKS, ...BORDER_KEEP.map((k) => kb(k.box))]],
    ['render-badge.png', [hb([62, 32, 140, 50], '通販限定', '網購限定')]],
    ['render-thin-lines.png', [...TICK_LABELS, CUT_STROKE_LABEL, { box: [362, 61, 381, 123], dir: 'v', src: '縦書き', dst: '直書' }]],
    ['render-along-gap.png', ALONG_BLOCKS],
    ['render-along-short.png', [SHORT_INDENT, SHORT_MIXED]],
    ...NEIGHBOR_CASES.map(([, b]) => ['render-along-neighbor.png', [hb(b.box, b.src, '截止')]]),
    ['render-bold-line.png', [hb(BOLD_BOX, 'Ab-Cレンタル不要', '免費'), hb(CAPSULE_BOX, '会員限定', '會員')]],
    ['render-outlined.png', [hb(LOGO_BOX, 'まるとく\nセール', '超值\n特賣'), hb(PILL_BOX, '詳しくはこちら', '詳情點此'), hb(NOTE_BOX, '※画像はイメージです', '示意圖')]],
    ['render-cut-skip.png', [hb(CUT_BOX, 'なのに', '可是')]],
    ['render-alpha-badge.png', [hb(ALPHA_PILL_BOX, '限定セール', '限定特賣')]],
    ['image-sample.png', [hb([1100, 180, 1112, 202], 'open!', '開啟!'), hb([702, 746, 719, 758], '※写', '屁股')]],
    ['image-sample.png', [hb([420, 388, 752, 440], '税込 1,980円', '税込１，９８０円'), hb([100, 250, 300, 280], '通販限定', '網購限定')]],
    ['image-sample.png', [hb([60, 142, 440, 176], '期間限定キャンペーン実施中', '限時活動進行中'), hb([450, 178, 520, 192], 'x', 'y')]],
    ['image-sample.png', [hb([60, 142, 255, 176], '期間限定キャ', '限時活動'), hb([258, 142, 532, 176], 'ンペーン実施中', '進行中')]],
    ['render-photo-edge.png', [hb([20, 42, 200, 70], 'テスト文字の説明', '測試文字說明')]],
    ['render-text-on-blob.png', [hb([8, 22, 180, 44], 'テスト文字の説明です', '測')]],
    ['render-photo-top.png', [hb([20, 26, 180, 48], 'テスト文字の説明です'), hb([76, 52, 124, 68], '¥4,500', '￥4,500')]],
    ['render-gray-photo.png', [hb([20, 26, 180, 52], 'テスト文字の説明です'), hb([76, 52, 124, 68], '¥4,500', '￥4,500')]],
    ['render-gray-photo-dots.png', [hb([20, 22, 180, 52], 'テスト文字の説明です'), hb([76, 52, 124, 68], '¥4,500', '￥4,500')]],
  ];
  const moved = [];
  for (const [name, blocks] of sets) {
    const { dys, ambiguous } = alignOf(name, blocks);
    dys.forEach((d, i) => { if (d || ambiguous[i]) moved.push(`${name} ${JSON.stringify(blocks[i].box)} dy=${d}${ambiguous[i] ? ' ambiguous' : ''}`); });
  }
  assert.deepEqual(moved, []);
});

const CODEX2_STACK = [hb([1082, 217, 1130, 247], 'c', '上一行'), hb([1082, 250, 1130, 280], 'a', '中'), hb([1082, 283, 1130, 313], 'b', '下一行')];

test('真 renderer（render-v6 既有夾具：直書欄橫切成三段）：搬動後三個框兩兩不相交、上下順序不變、每個框的上下緣都不切過任何一行；第一個框（本來就包住完整的字）不動', { skip: !HAS_VENV && '本機沒有 venv' }, () => {
  const r = rendererPy([
    "raw = open(a['file'], 'rb').read()",
    "W, H = Image.open(a['file']).size",
    'fmt, rgb, alpha = R.open_image(raw, W, H)',
    "out, dys, capped = R.align_boxes(rgb, alpha, a['blocks'], W, H)",
    'cuts = []',
    'for b in out:',
    "    box = [int(v) for v in b['box']]",
    '    info = R.measure_lines(rgb, alpha, box, float(box[3] - box[1]), W, H)',
    "    cuts.append(None if info is None else R.line_state(info['lines'] + info['blocks'], box[1], box[3])[1])",
    "print(json.dumps({'dys': dys, 'boxes': [[int(v) for v in b['box']] for b in out], 'cuts': cuts}))",
  ], { file: path.join(__dirname, 'fixtures', 'image-sample.png'), blocks: CODEX2_STACK });
  assert.equal(r.dys[0], 0, JSON.stringify(r));
  for (let i = 0; i < 3; i++) {
    for (let j = i + 1; j < 3; j++) {
      const a = r.boxes[i];
      const b = r.boxes[j];
      assert.ok(a[3] <= b[1], `第 ${i + 1}、${j + 1} 個框相交或順序變了：${JSON.stringify(r.boxes)}`);
    }
  }
  assert.deepEqual(r.cuts, [0, 0, 0], `搬動後框緣還切過行：${JSON.stringify(r)}`);
});

const residueIn = (before, after, rect) => {
  let n = 0;
  for (let y = rect[1]; y < rect[3]; y++) {
    for (let x = rect[0]; x < rect[2]; x++) {
      const k = (y * before.width + x) * 4;
      if (before.px[k] + before.px[k + 1] + before.px[k + 2] < 450
        && after.px[k] === before.px[k] && after.px[k + 1] === before.px[k + 1] && after.px[k + 2] === before.px[k + 2]) n += 1;
    }
  }
  return n;
};
const DATE_TAIL = [369, 312, 458, 332];

test('真 renderer（render-v6 全形空白）：對齊後日期那行框太短、原文說框外還缺好幾個字 → 跨過全形括號留下的空白擦到底，「21:00まで」不留原文', { skip: !HAS_VENV && '本機沒有 venv' }, async () => {
  const blocks = DRIFT_SET_A.map((b) => (b.src.startsWith('2031年') ? { ...b, dst: '日期' } : b));
  const { before, after } = await renderFixture('render-box-drift.png', blocks);
  const n = residueIn(before, after, DATE_TAIL);
  assert.equal(n, 0, `「21:00まで」還留 ${n} 個原文像素`);
});

const ALONG_TAIL = { box: [40, 174, 201, 195], dir: 'h', src: '受付は本日の夜九時まで', dst: '受理' };

test('真 renderer（render-v6 全形空白對照）：框只包到前半、原文說還缺 → 框外的字擦到底；找回缺字之後空白上限收回，字尾後面隔 0.9 em 的同色小圖示一個像素都不變', { skip: !HAS_VENV && '本機沒有 venv' }, async () => {
  const { before, after } = await renderFixture('render-box-drift.png', [ALONG_TAIL]);
  assert.equal(residueIn(before, after, [201, 175, 260, 195]), 0, '框外的「時まで」沒擦乾淨');
  assert.equal(sameRegion(before, after, [272, 170, 292, 200]), null, '字尾後面的小圖示被改了');
});

const PUNCT_BLOCKS = [
  { box: [25, 97, 435, 118], dir: 'h', src: '「CLEAN Pro 300＜CP-3X＞」を抽選でお届け、', dst: '抽獎' },
  { box: [28, 275, 130, 296], dir: 'h', src: '■受付期間：', dst: '期間' },
];
const MARK_LINE = { box: [320, 211, 460, 232], dir: 'h', src: '受付は本日まで', dst: '受理' };

test('真 renderer（render-v6 行尾標點）：原文以全形標點結尾、框的右緣停在標點前面 → 標點一起擦掉（「：」「、」不留在譯文旁邊）', { skip: !HAS_VENV && '本機沒有 venv' }, async () => {
  const { before, after } = await renderFixture('render-box-drift.png', PUNCT_BLOCKS);
  const comma = residueIn(before, after, [435, 97, 445, 118]);
  const colon = residueIn(before, after, [135, 275, 143, 296]);
  assert.deepEqual([comma, colon], [0, 0], `「、」還留 ${comma}、「：」還留 ${colon} 個原文像素`);
});

test('真 renderer（render-v6 行尾標點對照）：原文不以標點結尾、框外緊接一個差不多大的同色小記號 → 記號一個像素都不變；模糊寬度字（■①）只在中日韓的行裡算全形', { skip: !HAS_VENV && '本機沒有 venv' }, async () => {
  const { before, after } = await renderFixture('render-box-drift.png', [MARK_LINE]);
  assert.equal(sameRegion(before, after, [462, 210, 480, 234]), null, '框外的小記號被改了');
  const em = rendererPy(["print(json.dumps([R.src_line_em(s) for s in a['lines']]))"], { lines: ['■受付期間：', '①公式', '■ABC'] });
  assert.deepEqual(em, [5.5, 3, 1.6]);
});

const LINE3 = [26, 98, 443, 117];
const paintDirect = (name, blocks) => rendererPy([
  "raw = open(a['file'], 'rb').read()",
  "W, H = Image.open(a['file']).size",
  'fmt, rgb, alpha = R.open_image(raw, W, H)',
  "stats = {'partial': 0, 'vertical': 0, 'expanded': 0, 'truncated': 0}",
  "plans = R.plan_blocks(rgb, alpha, a['blocks'], W, H)",
  "R.layout_blocks(rgb, plans, 'zh-TW', W, H, stats)",
  'out, out_a = R.paint(rgb, alpha, plans, W, H)',
  "Image.fromarray(out).save(a['out'])",
  "print(json.dumps({'skip': [bool(p['skip']) for p in plans], 'empty': [bool(p.get('empty')) for p in plans]}))",
], { file: path.join(__dirname, 'fixtures', name), blocks, out: path.join(root, `direct-${name}`) });

test('真 renderer（render-v6 空框不保護）：正常那塊下方緊貼一個空框（上緣蓋到正常那行字的下緣）→ 正常那行的原文全部擦掉（空框的範圍不擋、也不把原文補回來）；空框的範圍不寫字', { skip: !HAS_VENV && '本機沒有 venv' }, () => {
  const blocks = [hb([25, 97, 444, 118], '「CLEAN Pro 300＜CP-3X＞」を抽選でお届け、', '抽獎'), hb([25, 116, 444, 150], 'お届けします', '送達')];
  const r = paintDirect('render-box-drift.png', blocks);
  assert.deepEqual(r.skip, [false, true], JSON.stringify(r));
  const before = decodeRgbaPng(FIX('render-box-drift.png'), { rgbOk: true });
  const after = decodeRgbaPng(fs.readFileSync(path.join(root, 'direct-render-box-drift.png')), { rgbOk: true });
  const left = darkIn(after, [LINE3[0], LINE3[1], 180, LINE3[3]]);
  const right = darkIn(after, [290, LINE3[1], LINE3[2], LINE3[3]]);
  assert.deepEqual([left, right], [0, 0], `正常那行還留原文（左 ${left}、右 ${right}）`);
  assert.equal(sameRegion(before, after, [25, 122, 444, 150]), null, '空框的範圍被寫了字');
});

test('真 renderer（render-v6 空框回報，D2＝b）：譯文一個字都畫不出（所有字型都沒有）→ 保留原文、也記成 missed；部分缺字照常畫、不算', { skip: !HAS_VENV && '本機沒有 venv' }, async () => {
  const BOX = [60, 692, 396, 728];
  const RARE = '\u{2A6D6}';
  const none = await real().render(req({ blocks: [{ box: BOX, dir: 'h', src: 'お問い合わせはこちら', dst: RARE + RARE }] }));
  assert.deepEqual([none.stats.skipped, none.stats.missed], [1, 1], JSON.stringify(none.stats));
  const part = await real().render(req({ blocks: [{ box: BOX, dir: 'h', src: 'お問い合わせはこちら', dst: `王${RARE}明` }] }));
  assert.equal(part.stats.missed, 0, JSON.stringify(part.stats));
});

test('真 renderer（render-v6 掃描量上限）：合法但最壞的輸入（3000×4000 白底幾行字＋200 個幾乎滿版、互相重疊的翻譯塊＋400 個滿版保護框）→ align_boxes 在時限內結束、超過預算的塊不量；一般圖不受上限影響', { skip: !HAS_VENV && '本機沒有 venv' }, () => {
  const r = rendererPy([
    'import time',
    'W, H = 3000, 4000',
    'rgb = np.full((H, W, 3), 255, np.uint8)',
    'for y in range(100, H, 400): rgb[y:y + 20, 100:2900:3] = 30',
    "blocks = [{'box': [i, i, W - i, H - i], 'dir': 'h', 'src': 'あ', 'dst': 'い'} for i in range(1, 201)]",
    "blocks += [{'box': [0, 0, W, H], 'dir': 'h', 'src': '', 'dst': '', 'keep': True} for _ in range(400)]",
    't0 = time.perf_counter()',
    'out, dys, capped = R.align_boxes(rgb, None, blocks, W, H)',
    "print(json.dumps({'ms': (time.perf_counter() - t0) * 1000, 'capped': capped}))",
  ], {});
  assert.ok(r.capped > 0, JSON.stringify(r));
  assert.ok(r.ms < 3000, `align_boxes 花了 ${Math.round(r.ms)}ms`);
  assert.equal(alignOf('render-box-drift.png', DRIFT_SET_A).capped, 0);
  assert.equal(alignOf('render-dense-cards.png', [...DENSE_BLOCKS, ...DENSE_KEEP.map((k) => kb(k.box))]).capped, 0);
});

/* ---- 花底照原字色寫（render-v8；docs/knowledge/decisions/image-render-erase-and-redraw.md）---- */
const BUSY_RED = { box: [22, 28, 422, 75], dir: 'h', src: '年に一度の大感謝祭', dst: '一年一度大感謝祭' };
const BUSY_VERTICAL = { box: [558, 28, 596, 185], dir: 'v', src: '春の味覚', dst: '春季美味' };
const BUSY_WHITE = { box: [22, 238, 312, 267], dir: 'h', src: '山の朝はとても静かです', dst: '山裡的早晨非常安靜' };
const BUSY_OUTLINED = { box: [22, 308, 340, 361], dir: 'h', src: '週末限定セール', dst: '週末限定特賣' };
const BUSY_SMALL = { box: [398, 244, 454, 261], dir: 'h', src: '税込価格', dst: '含稅價格與運費都已經包含在內請放心' };
const countNear = (img, rect, rgb, tol = 45) => {
  let n = 0;
  for (let y = rect[1]; y < rect[3]; y++) {
    for (let x = rect[0]; x < rect[2]; x++) {
      const k = (y * img.width + x) * 4;
      if (Math.abs(img.px[k] - rgb[0]) + Math.abs(img.px[k + 1] - rgb[1]) + Math.abs(img.px[k + 2] - rgb[2]) <= tol) n += 1;
    }
  }
  return n;
};
const busyRender = (blocks) => renderFixture('render-busy-color.png', blocks);

test('真 renderer（render-v8 花底）：漸層上的紅字（橫書、直書）→ 譯文還是紅字，不變成白字黑邊', { skip: !HAS_VENV && '本機沒有 venv' }, async () => {
  const { out, after } = await busyRender([BUSY_RED, BUSY_VERTICAL]);
  assert.equal(out.stats.busy, 2, JSON.stringify(out.stats));
  for (const b of [BUSY_RED, BUSY_VERTICAL]) {
    assert.ok(countNear(after, b.box, [190, 25, 35]) > 300, `${b.dir}：紅字 ${countNear(after, b.box, [190, 25, 35])}`);
    assert.equal(countNear(after, b.box, [255, 255, 255]), 0, `${b.dir}：有白字`);
    assert.equal(countNear(after, b.box, [0, 0, 0]), 0, `${b.dir}：有黑邊`);
  }
});

test('真 renderer（render-v8 花底）：照片般紋理上的白字照舊白字；黃字黑描邊 → 黃字、保留黑描邊', { skip: !HAS_VENV && '本機沒有 venv' }, async () => {
  const { out, after } = await busyRender([BUSY_WHITE, BUSY_OUTLINED]);
  assert.equal(out.stats.busy, 2, JSON.stringify(out.stats));
  assert.ok(countNear(after, BUSY_WHITE.box, [255, 255, 255]) > 200);
  assert.ok(countNear(after, BUSY_OUTLINED.box, [255, 230, 0]) > 500, `黃字 ${countNear(after, BUSY_OUTLINED.box, [255, 230, 0])}`);
  assert.ok(countNear(after, BUSY_OUTLINED.box, [0, 0, 0]) > 200, '黑描邊');
  assert.equal(countNear(after, BUSY_OUTLINED.box, [255, 255, 255]), 0, '黃字變成白字');
});

test('真 renderer（render-v8 花底）：譯文放不下而擴框時，底板用原底色、不是黑底，字和底看得清楚', { skip: !HAS_VENV && '本機沒有 venv' }, async () => {
  const { out, after } = await busyRender([BUSY_SMALL]);
  assert.deepEqual([out.stats.busy, out.stats.expanded], [1, 1], JSON.stringify(out.stats));
  assert.ok(countNear(after, BUSY_SMALL.box, [255, 255, 255], 90) > 20, '白字');
  const k = (262 * after.width + 399) * 4;
  assert.ok(after.px[k] > after.px[k + 2] + 15, `底板帶原底的顏色：${[...after.px.slice(k, k + 3)]}`);
});

test('真 renderer（render-v8 花底）：紋理上的白底說明框、字幾乎佔滿 → 還是白底黑字，不會變成黑底白字', { skip: !HAS_VENV && '本機沒有 venv' }, async () => {
  const box = [543, 233, 617, 388];
  const { after } = await busyRender([{ box, dir: 'v', src: '朝の光が静かに窓辺を照らしてい', dst: '晨光靜靜照亮窗邊' }]);
  const area = (box[2] - box[0]) * (box[3] - box[1]);
  const white = countNear(after, box, [255, 255, 255]);
  const black = countNear(after, box, [0, 0, 0]);
  assert.ok(white > area * 0.55 && black > 200 && black < area * 0.35, `白 ${white}、黑 ${black}、全部 ${area}`);
});

test('真 renderer（render-v8 花底）：同一塊裡兩種字色的標題 → 兩種原字都擦掉，不留在譯文底下', { skip: !HAS_VENV && '本機沒有 venv' }, async () => {
  const cyan = [0, 235, 235];
  for (const box of [[364, 322, 530, 368], [366, 323, 525, 364]]) {
    const { before, after } = await busyRender([{ box, dir: 'h', src: '花火大会', dst: '煙火' }]);
    const was = countNear(before, box, cyan) + countNear(before, box, [255, 255, 255]);
    const now = Math.min(countNear(after, box, cyan), countNear(after, box, [255, 255, 255]));
    assert.ok(was > 1000 && now < 30, `${box}：原圖 ${was}、譯圖剩下的另一色 ${now}`);
  }
});

test('真 renderer（render-v8 花底）：粗描邊的標題 → 沿用描邊色、原描邊不留成一片；帶陰影的白字 → 還是白字、不寫成陰影的黑色', { skip: !HAS_VENV && '本機沒有 venv' }, async () => {
  const thick = [272, 14, 526, 98];
  const shadow = [17, 117, 306, 162];
  const { before, after } = await renderFixture('render-busy-edges.png', [
    { box: thick, dir: 'h', src: '超お買得', dst: '超級划算' },
    { box: shadow, dir: 'h', src: '空の旅をもっと身近に', dst: '讓空中旅行更貼近生活' },
  ]);
  const was = countNear(before, thick, [20, 40, 160]);
  const now = countNear(after, thick, [20, 40, 160]);
  assert.ok(now > 100 && now < was * 0.7, `描邊色 ${was} → ${now}`);
  assert.ok(countNear(after, thick, [255, 255, 255]) > 1500, '白字');
  assert.ok(countNear(after, shadow, [255, 255, 255]) > 600 && countNear(after, shadow, [0, 0, 0]) > 300, '白字、黑邊');
});

test('真 renderer（render-v8 花底）：深色海報上密密的白色斜排字 → 深底留著，不會被當成字擦掉', { skip: !HAS_VENV && '本機沒有 venv' }, async () => {
  const box = [450, 206, 562, 290];
  const inside = [450, 206, 558, 284];
  const { after } = await renderFixture('render-busy-edges.png', [{ box, dir: 'h', src: '夏のダメージを徹底ケア', dst: '徹底護理夏季損傷' }]);
  const area = (inside[2] - inside[0]) * (inside[3] - inside[1]);
  assert.ok(countNear(after, inside, [12, 10, 14]) > area * 0.55, `深底 ${countNear(after, inside, [12, 10, 14])}／${area}`);
});

test('真 renderer（render-v8 花底）：和字同色、壓到框邊、上下伸出框外的線是畫面 → 框外的部分不擦', { skip: !HAS_VENV && '本機沒有 venv' }, async () => {
  const { out, before, after } = await renderFixture('render-busy-edges.png', [{ box: [20, 196, 243, 236], dir: 'h', src: 'しずかな朝の海', dst: '寧靜的早晨大海' }]);
  assert.equal(out.stats.busy, 1, JSON.stringify(out.stats));
  const line = [240, 180, 247, 193];
  assert.ok(countNear(before, line, [255, 255, 255]) > 30, '夾具有那條線');
  assert.equal(countNear(after, line, [255, 255, 255]), countNear(before, line, [255, 255, 255]));
});

test('真 renderer（render-v8 花底）：金牌上的白字 → 暗的那塊是底，不會被當成字色寫成黑邊棕字', { skip: !HAS_VENV && '本機沒有 venv' }, async () => {
  const box = [29, 59, 142, 148];
  const { before, after } = await renderFixture('render-busy-medal.png', [{ box, dir: 'h', src: '今年いちばん\nハイエンド\nモデル', dst: '今年最高\n旗艦\n機型' }]);
  assert.equal(countNear(before, box, [0, 0, 0]), 0);
  assert.equal(countNear(after, box, [0, 0, 0]), 0, '沒有黑邊');
  assert.ok(countNear(after, box, [255, 255, 255]) > 150, `白字 ${countNear(after, box, [255, 255, 255])}`);
});

test('真 renderer（render-v8 花底）：找字色的計算量——每塊只算一次、逐像素色差不用 numpy 沿色版加總（慢好幾倍，大圖會超過時限整張失敗）', { skip: !HAS_VENV && '本機沒有 venv' }, () => {
  const py = [
    'import sys, json, inspect, base64, importlib.util',
    "spec = importlib.util.spec_from_file_location('r', sys.argv[1]); m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m)",
    'raw = m.busy_text; boxes = []',
    'def counted(rgb, box, *a):',
    '    boxes.append(list(box)); return raw(rgb, box, *a)',
    "slow = [f.__name__ for f in (raw, m.foreign, m.spilled, m.on_border, m.toward) if '.sum(axis=2)' in inspect.getsource(f) or '.sum(axis=-1)' in inspect.getsource(f)]",
    'm.busy_text = counted',
    "blocks = [{'box': b, 'dir': d, 'src': s, 'dst': t} for b, d, s, t in (([22, 28, 421, 75], 'h', '年に一度の大感謝祭', '一年一度大感謝祭'), ([556, 28, 598, 186], 'v', '春の味覚', '春季美味'), ([366, 323, 525, 364], 'h', '花火大会', '煙火大會'))]",
    "out = m.render({'width': 640, 'height': 420, 'blocks': blocks, 'keep': [], 'targetLang': 'zh-TW', 'imageBase64': base64.b64encode(open(sys.argv[2], 'rb').read()).decode()})",
    "print(json.dumps({'boxes': boxes, 'slow': slow, 'busy': out['stats']['busy']}))",
  ].join('\n');
  const r = spawnSync(VENV, ['-I', '-B', '-c', py, RENDER_SCRIPT, path.join(__dirname, 'fixtures', 'render-busy-color.png')], { encoding: 'utf8', env: { ...process.env, PYTHONIOENCODING: 'utf-8' } });
  assert.equal(r.status, 0, r.stderr);
  const got = JSON.parse(r.stdout);
  assert.ok(got.busy >= 2 && got.boxes.length >= got.busy, r.stdout);
  assert.equal(new Set(got.boxes.map(String)).size, got.boxes.length, `同一塊重複算：${JSON.stringify(got.boxes)}`);
  assert.deepEqual(got.slow, [], '這些函式要改用 apart()');
});

test('譯圖版本：花底照原字色寫是 render-v8，舊版畫的譯圖不再沿用', () => {
  assert.equal(ir.RENDER_VERSION, 'render-v8');
});
