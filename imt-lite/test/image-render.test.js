'use strict';
// image-render.js：譯圖產生器的 Node 端呼叫器與送 render 前的格式檢查。
// 自動測試用假 python（test/fixtures/fake-render.js，協定相同）；另有一組「本機有 venv 才跑」的真 renderer 測試。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ir = require('../image-render');
const { parseImageHeader } = require('../image-fetch');

const FAKE = path.join(__dirname, 'fixtures', 'fake-render.js');
const FIX = (n) => fs.readFileSync(path.join(__dirname, 'fixtures', n));
const SAMPLE = FIX('image-sample.png');
const SAMPLE_HDR = parseImageHeader(SAMPLE);
const BLOCKS = [{ box: [60, 48, 310, 110], dir: 'h', src: 'QZSRC', dst: 'QZDST' }];

let root;
test.before(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'imt-lite-render-')); });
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
// 送 render 前的格式檢查（純函式）
// ---------------------------------------------------------------------------

function pngWithChunk(type) {
  // IHDR 之後插一個空的 chunk（CRC 不驗）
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

test('inspectRenderable：動圖（多影格 GIF、APNG、動態 WebP）與 EXIF 方向 ≠ 1 的 JPEG → IMAGE_UNSUPPORTED；單影格與方向 1 照常', () => {
  const gif = FIX('render-anim.gif');
  assert.throws(() => ir.inspectRenderable(gif, parseImageHeader(gif)), { code: 'IMAGE_UNSUPPORTED' });
  // 單影格 GIF：只留第一個影格（截在第二個 0x2C 之前補檔尾）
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
  webp[20] = 0x02; // 動畫旗標
  assert.throws(() => ir.inspectRenderable(webp, parseImageHeader(webp)), { code: 'IMAGE_UNSUPPORTED' });

  const jpg = FIX('render-exif.jpg');
  assert.throws(() => ir.inspectRenderable(jpg, parseImageHeader(jpg)), { code: 'IMAGE_UNSUPPORTED' });
  assert.equal(ir.jpegOrientation(jpg), 6);
  const fixed = Buffer.from(jpg);
  const le = fixed.indexOf(Buffer.from([0x12, 0x01, 0x03, 0x00])); // 0x0112、型別 SHORT（小端序 II）
  const be = fixed.indexOf(Buffer.from([0x01, 0x12, 0x00, 0x03])); // 大端序 MM
  assert.ok(le > 0 || be > 0);
  if (le > 0) fixed.writeUInt16LE(1, le + 8); else fixed.writeUInt16BE(1, be + 8);
  assert.equal(ir.jpegOrientation(fixed), 1);
  ir.inspectRenderable(fixed, parseImageHeader(fixed));
});

test('defaultInterpreterPath：固定由 LOCALAPPDATA 推得（%LOCALAPPDATA%\\imt-lite\\whisper-venv\\Scripts\\python.exe）；沒有 LOCALAPPDATA → null', () => {
  assert.equal(ir.defaultInterpreterPath({ LOCALAPPDATA: 'C:\\Users\\u\\AppData\\Local' }),
    path.join('C:\\Users\\u\\AppData\\Local', 'imt-lite', 'whisper-venv', 'Scripts', 'python.exe'));
  assert.equal(ir.defaultInterpreterPath({}), null);
  assert.equal(ir.SCRIPT_PATH, path.join(__dirname, '..', 'render', 'image_render.py'));
  assert.ok(fs.existsSync(ir.SCRIPT_PATH));
});

// ---------------------------------------------------------------------------
// 呼叫器（假 python）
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
// 真 renderer（本機有 venv 才跑）
// ---------------------------------------------------------------------------

const VENV = ir.defaultInterpreterPath(process.env);
const HAS_VENV = !!VENV && fs.existsSync(VENV);
const real = () => ir.createRenderer({ command: VENV, args: ['-I', '-B', ir.SCRIPT_PATH] });
const decode = (out) => Buffer.from(out.base64, 'base64');

// 8 位元 RGBA（或 RGB）、非交錯 PNG → { width, height, px（每像素 4 位元組；RGB 的 alpha 補 255）}（只給測試比對用）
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
  // 擦除與寫字的範圍不會超過框外擴＋字的邊距；離兩個框都遠的地方 alpha 必須一樣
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
  // 透明的四個角保持透明
  assert.equal(after.px[((hdr.height - 1) * hdr.width + hdr.width - 1) * 4 + 3], 0);
  assert.equal(out.stats.blocks, 2);
});

test('真 renderer（Codex #4）：透明底上寫字用直接 alpha 的 source-over 合成——半透明的字形邊緣 RGB 就是字色，不因底下透明像素是深色或淺色而變暗變亮', { skip: !HAS_VENV && '本機沒有 venv' }, async () => {
  const buf = FIX('render-alpha-edge.png');   // 左半透明像素 RGB 是黑、右半是白；兩邊各有不透明紅字 (220,30,30)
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
  // 「期間限定キャンペーン実施中」（60–532）：右塊從第 6 個字中間切開（x=258），左塊沿著筆畫往右長到右塊邊上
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

// ---- 實機（Ado 商品圖、image-v2 輸出）看到的問題的最小重現 ----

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
  const PRICE = [420, 388, 752, 440];   // 「税込 1,980円」
  const EMPTY = [100, 250, 300, 280];   // 空白處
  const out = await real().render(req({ blocks: [
    { box: PRICE, dir: 'h', src: '税込 1,980円', dst: '税込１，９８０円' },
    { box: EMPTY, dir: 'h', src: '通販限定', dst: '網購限定' },
  ] }));
  assert.equal(out.stats.skipped, 2, JSON.stringify(out.stats));
  const after = decodeRgbaPng(decode(out));
  assert.equal(sameRegion(before, after, PRICE), null, '價格那塊原樣保留');
  assert.equal(sameRegion(before, after, EMPTY), null, '空白處沒有多寫字');
});

test('真 renderer（實機 #1）：很小、比寬還高的「橫排」塊（照片上斜放的 open!）→ 跳過；原文一行的小框 → 寧可縮到 9px 也維持一行，不擠成兩行的直排碎字', { skip: !HAS_VENV && '本機沒有 venv' }, async () => {
  const before = decodeRgbaPng(SAMPLE);
  const out = await real().render(req({ blocks: [{ box: [1100, 180, 1112, 202], dir: 'h', src: 'open!', dst: '開啟!' }] }));
  assert.equal(out.stats.skipped, 1);
  // 「※写真はイメージです」裡切一個 17×12 的小框（約 2 個字寬），譯文 2 個字：10px 放不下一行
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
  const buf = FIX('render-badge.png');   // 深藍圓角色塊 [60,40,140,60]＋白字；框 [62,32,140,50] 偏上
  const hdr = parseImageHeader(buf);
  const out = await real().render({ buffer: buf, mediaType: hdr.mediaType, width: hdr.width, height: hdr.height, targetLang: 'zh-TW',
    blocks: [{ box: [62, 32, 140, 50], dir: 'h', src: '通販限定', dst: '網購限定' }] });
  assert.equal(out.stats.inner, 1, JSON.stringify(out.stats));
  // 徽章上方（原本框的上半）不能被寫字或填色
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
  // 「期間限定キャンペーン実施中」（60–532）框只到 440；右下方有一塊小框 [450,178,520,192]（在外擴範圍裡、不在原框高度裡）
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
  // 框都放在有字的地方（框裡沒有字的塊會被當成放錯位置而跳過）；貼圖邊的那塊是空白，只驗不出錯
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
  // 直排那一欄字（x 1082–1130）切成上下相疊的三個橫排框：中框 y 250–280，上框 217–247、下框 283–313
  //（外擴 4px：上下框的擦除框都已和中框相交）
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
  // 同一類問題出現在「擦除區往外長」：一行字被切成左右兩塊、外擴框互相重疊 → 左塊不會沿著筆畫長進右塊的文字區
  const split = await real().render(req({ blocks: [
    { box: [60, 142, 255, 176], dir: 'h', src: '期間限定キャ', dst: '限時活動' },
    { box: [258, 142, 532, 176], dir: 'h', src: 'ンペーン実施中', dst: '進行中' },
  ] }));
  assert.equal(split.stats.overlap, 0, JSON.stringify(split.stats));
  // 對照：中間留出空間時照樣會擴框
  const roomy = await real().render(req({ blocks: [
    { box: [60, 692, 396, 728], dir: 'h', src: 'お問い合わせはこちら', dst: long + long },
    { box: [700, 740, 930, 766], dir: 'h', src: '※写真はイメージです', dst: '※照片僅供參考' },
  ] }));
  assert.equal(roomy.stats.overlap, 0);
  assert.equal(roomy.stats.expanded, 1);
});
