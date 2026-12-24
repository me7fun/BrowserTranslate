'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');
const { spawnSync } = require('node:child_process');

const il = require('../image-long');
const { defaultInterpreterPath } = require('../image-render');
const { parseImageHeader } = require('../image-fetch');

const VENV = process.env.IMT_TEST_PYTHON || defaultInterpreterPath(process.env);
const SKIP = !(VENV && fs.existsSync(VENV)) && '本機沒有 venv';
const FIX = (n) => fs.readFileSync(path.join(__dirname, 'fixtures', n));
const quiet = { info() {}, warn() {} };

const W = 200;
const WHITE = 255;

function pngChunk(type, data) {
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const chunk = Buffer.alloc(body.length + 8);
  chunk.writeUInt32BE(data.length, 0);
  body.copy(chunk, 4);
  chunk.writeUInt32BE(zlib.crc32(body), body.length + 4);
  return chunk;
}

const PNG_FORMATS = { gray: [1, 8, 0], gray16: [2, 16, 0], rgba: [4, 8, 6] };

function png(width, height, format, valueAt) {
  const [channels, depth, colorType] = PNG_FORMATS[format];
  const stride = width * channels + 1;
  const raw = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const v = [].concat(valueAt(x, y));
      for (let c = 0; c < channels; c++) raw[y * stride + 1 + x * channels + c] = v[c];
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = depth;
  ihdr[9] = colorType;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', ihdr), pngChunk('IDAT', zlib.deflateSync(raw, { level: 1 })), pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

const noise = (x, y) => (Math.imul(x * 7919 + y * 104729 + 13, 2654435761) >>> 24);
const blankRow = () => WHITE;
const framedRow = (x) => ((x >= 30 && x < 34) || (x >= 150 && x < 154) ? 0 : WHITE);
const gradientRow = (x, y, top) => 20 + Math.floor(x / 4) + (y - top) * 4;

function longImage(height, bands) {
  const rows = new Array(height).fill(null);
  for (const b of bands) for (let y = b.from; y < b.to; y++) rows[y] = b;
  const buffer = png(W, height, 'gray', (x, y) => (rows[y] ? rows[y].row(x, y, rows[y].from) : noise(x, y)));
  return { buffer, mediaType: 'image/png', width: W, height };
}

const splitter = (opts = {}) => il.createSplitter({ command: VENV, args: ['-I', '-B', il.SPLIT_SCRIPT_PATH], log: quiet, ...opts });
const shape = (parts) => parts.map((p) => [p.y0, p.y1, p.end]);

function assertCovers(parts, height) {
  assert.ok(parts.length <= il.SPLIT_MAX_PARTS, `段數 ${parts.length}`);
  assert.equal(parts[0].y0, 0);
  assert.equal(parts.at(-1).y1, height);
  parts.forEach((p, i) => {
    assert.ok(p.y1 - p.y0 <= il.SPLIT_MAX_HEIGHT, `第 ${i} 段高 ${p.y1 - p.y0}`);
    const hdr = parseImageHeader(p.buffer);
    assert.deepEqual([hdr.mediaType, hdr.width, hdr.height], [p.mediaType, W, p.y1 - p.y0]);
    if (i > 0) assert.equal(p.y0, parts[i - 1].hardBottom ? parts[i - 1].y1 - il.SPLIT_OVERLAP : parts[i - 1].y1);
    assert.equal(p.hardTop, i > 0 && parts[i - 1].hardBottom);
    assert.equal(p.hardBottom, p.end === 'hard');
  });
}

async function rejectsWith(promise, code, reason) {
  let err = null;
  try { await promise; } catch (e) { err = e; }
  assert.ok(err, `應該丟出 ${code}`);
  assert.equal(err.code, code, String(err.stack));
  if (reason !== undefined) assert.equal(err.reason, reason);
  return err;
}

test('needsSplit：高 4097～13000 且寬 1456 以內才切', () => {
  const need = (width, height) => il.needsSplit({ width, height });
  assert.equal(need(1000, 4096), false);
  assert.equal(need(1000, 4097), true);
  assert.equal(need(1456, 5000), true);
  assert.equal(need(1457, 5000), false);
  assert.equal(need(900, 13000), true);
  assert.equal(need(900, 13001), false);
});

test('切段：切在空白帶中間，各段接起來等於原圖', { skip: SKIP }, async () => {
  const img = longImage(4097, [{ from: 2000, to: 2060, row: blankRow }]);
  const parts = await splitter().split(img);
  assertCovers(parts, 4097);
  assert.deepEqual(shape(parts), [[0, 2030, 'blank'], [2030, 4097, 'end']]);

  const script = 'import sys,io,json,base64\nimport numpy as np\nfrom PIL import Image\nd=json.loads(sys.stdin.readline())\n'
    + 'o=lambda s:np.array(Image.open(io.BytesIO(base64.b64decode(s))).convert("L")).astype(int)\n'
    + 'a=o(d["whole"]);b=np.vstack([o(p) for p in d["parts"]])\nprint(json.dumps([a.shape==b.shape,float(np.abs(a-b).mean())]))';
  const input = `${JSON.stringify({ whole: img.buffer.toString('base64'), parts: parts.map((p) => p.buffer.toString('base64')) })}\n`;
  const r = spawnSync(VENV, ['-I', '-B', '-c', script], { input, encoding: 'utf8', cwd: os.tmpdir(), windowsHide: true });
  const [sameShape, meanDiff] = JSON.parse(r.stdout);
  assert.equal(sameShape, true);
  assert.ok(meanDiff < 3, `平均差 ${meanDiff}`);
});

test('切段：三種空白依序找（同底色 → 直框線 → 漸層），前一種有就不用後一種', { skip: SKIP }, async () => {
  const blank = { from: 1700, to: 1740, row: blankRow };
  const framed = { from: 1900, to: 1940, row: framedRow };
  const gradient = { from: 2100, to: 2140, row: gradientRow };
  const s = splitter();
  const kindAndCut = async (bands) => { const [p] = await s.split(longImage(4200, bands)); return [p.end, p.y1]; };
  const within = ([kind, cut], wanted, band) => {
    assert.equal(kind, wanted);
    assert.ok(cut > band.from && cut < band.to, `切在 ${cut}`);
  };
  within(await kindAndCut([gradient]), 'smooth', gradient);
  within(await kindAndCut([framed, gradient]), 'frame', framed);
  within(await kindAndCut([blank, framed, gradient]), 'blank', blank);
});

test('切段：先要 32 px 的空白帶，整張都沒有才用窄的', { skip: SKIP }, async () => {
  const narrow = { from: 2094, to: 2106, row: blankRow };
  const s = splitter();
  assert.deepEqual(shape(await s.split(longImage(4200, [narrow])))[0], [0, 2100, 'blank']);
  const [wide] = await s.split(longImage(4200, [narrow, { from: 1500, to: 1540, row: framedRow }]));
  assert.equal(wide.end, 'frame');
});

test('切段：字的直筆畫只有短短一截上下不變，不當成直框線切', { skip: SKIP }, async () => {
  const strokes = { from: 2094, to: 2110, row: framedRow };
  const [first] = await splitter().split(longImage(4200, [strokes]));
  assert.equal(first.end, 'hard');
});

test('切段：大標題的直筆畫佔滿第一個範圍 → 切在上方的整列空白，不從字中間切', { skip: SKIP }, async () => {
  const title = { from: 2464, to: 2580, row: framedRow };
  const [first] = await splitter().split(longImage(5040, [{ from: 2300, to: 2360, row: blankRow }, title]));
  assert.deepEqual([first.y1, first.end], [2330, 'blank']);
});

test('切段：完全沒空白 → 上限處硬切，下一段往上重疊 240', { skip: SKIP }, async () => {
  const parts = await splitter().split(longImage(5000, []));
  assertCovers(parts, 5000);
  assert.deepEqual(shape(parts), [[0, 2576, 'hard'], [2336, 4912, 'hard'], [4672, 5000, 'end']]);
});

test('切段：13000 高、空白帶都偏上，仍放得進 8 段', { skip: SKIP }, async () => {
  const centers = [800, 2600, 3400, 5200, 6000, 7800, 8600, 10400, 11200];
  const parts = await splitter().split(longImage(13000, centers.map((c) => ({ from: c - 20, to: c + 20, row: blankRow }))));
  assertCovers(parts, 13000);
});

test('切段：13000 高、前半空白帶偏上而後半全要硬切，仍放得進 8 段', { skip: SKIP }, async () => {
  const centers = [800, 2600, 3400, 5200];
  const parts = await splitter().split(longImage(13000, centers.map((c) => ({ from: c - 20, to: c + 20, row: blankRow }))));
  assertCovers(parts, 13000);
  assert.ok(parts.some((p) => p.hardBottom));
});

test('切段：段數怎麼排都不夠 → 失敗並給原因，不丟內容', { skip: SKIP }, async () => {
  await rejectsWith(splitter().split({ ...longImage(8000, []), maxParts: 3 }), 'IMAGE_RENDER_FAILED', 'too-many-parts');
});

test('切段：透明的地方當白底', { skip: SKIP }, async () => {
  const buffer = png(W, 4200, 'rgba', (x, y) => (y >= 2000 && y < 2060 ? [noise(x, y), 0, 0, 0] : [noise(x, y), 0, 0, 255]));
  const [first] = await splitter().split({ buffer, mediaType: 'image/png', width: W, height: 4200 });
  assert.deepEqual([first.y1, first.end], [2030, 'blank']);
});

test('切段：16 位元灰階圖照亮度縮成 8 位元再找空白', { skip: SKIP }, async () => {
  const buffer = png(W, 4200, 'gray16', (x, y) => (y >= 2000 && y < 2060 ? [WHITE, WHITE] : [noise(x, y), 0]));
  const [first] = await splitter().split({ buffer, mediaType: 'image/png', width: W, height: 4200 });
  assert.deepEqual([first.y1, first.end], [2030, 'blank']);
});

const RANDOM_PLANS = `
import importlib.util, json, random, sys
job = json.loads(sys.stdin.readline())
spec = importlib.util.spec_from_file_location('image_split', job['script'])
split = importlib.util.module_from_spec(spec)
spec.loader.exec_module(split)
random.seed(20)
H, worst, problems, hard = 13000, 0, [], 0
for n in range(3000):
    bands = {kind: [] for kind in split.BAND_KINDS}
    top = random.randint(300, 1300)
    while top < H - 80:
        bands[random.choice(split.BAND_KINDS)].append((top, top + random.randint(6, 80)))
        top += random.choice((random.randint(700, 1000), random.randint(1600, 2000), random.randint(2000, 5000)))
    parts = split.plan_parts(bands, H, job['maxHeight'], job['maxParts'])
    worst = max(worst, len(parts))
    hard += any(p['hardBottom'] for p in parts)
    joined = all(b['y0'] == a['y1'] - (split.OVERLAP if a['hardBottom'] else 0) for a, b in zip(parts, parts[1:]))
    if not (joined and parts[0]['y0'] == 0 and parts[-1]['y1'] == H and all(0 < p['y1'] - p['y0'] <= job['maxHeight'] for p in parts)):
        problems.append(n)
print(json.dumps({'worst': worst, 'problems': problems, 'hard': hard}))
`;

test('切段：13000 高配 3000 組隨機空白帶，都蓋滿整張且不超過 8 段', { skip: SKIP }, () => {
  const input = `${JSON.stringify({ script: il.SPLIT_SCRIPT_PATH, maxHeight: il.SPLIT_MAX_HEIGHT, maxParts: il.SPLIT_MAX_PARTS })}\n`;
  const r = spawnSync(VENV, ['-I', '-B', '-c', RANDOM_PLANS], { input, encoding: 'utf8', cwd: os.tmpdir(), windowsHide: true });
  const { worst, problems, hard } = JSON.parse(r.stdout);
  assert.deepEqual(problems, []);
  assert.ok(worst <= il.SPLIT_MAX_PARTS, `段數 ${worst}`);
  assert.ok(hard > 0);
});

test('切段：動圖、EXIF 轉向、尺寸對不上、不是圖 → 和畫圖同樣的錯誤碼', { skip: SKIP }, async () => {
  const of = (buffer, over = {}) => ({ buffer, ...parseImageHeader(buffer), ...over });
  const s = splitter();
  await rejectsWith(s.split(of(FIX('render-anim.gif'))), 'IMAGE_UNSUPPORTED', 'animated');
  await rejectsWith(s.split(of(FIX('render-exif.jpg'))), 'IMAGE_UNSUPPORTED', 'exif-orientation');
  const sample = FIX('image-sample.png');
  await rejectsWith(s.split(of(sample, { height: parseImageHeader(sample).height + 1 })), 'IMAGE_RENDER_FAILED', 'size-mismatch');
  await rejectsWith(s.split({ buffer: Buffer.from('not an image'), mediaType: 'image/png', width: W, height: 5000 }), 'IMAGE_UNSUPPORTED', 'decode');
  await rejectsWith(s.split({ buffer: sample, mediaType: 'image/png', width: 100, height: 13001 }), 'IMAGE_TOO_LARGE', 'dims');
});

const blankPng = (height) => png(W, height, 'gray', blankRow).toString('base64');
const reply = (parts, extra = {}) => ({ kind: 'exit', code: 0, stdout: `${JSON.stringify({ ok: true, parts, ...extra })}\n` });
const cleanPart = (y0, y1, over = {}) => ({ y0, y1, hardTop: false, hardBottom: false, end: 'blank', mediaType: 'image/png', base64: blankPng(y1 - y0), ...over });

function fakeSplitter(result, calls = []) {
  return il.createSplitter({
    command: process.execPath, log: quiet,
    spawnOnceFn: async (opts) => { calls.push(opts); return result; },
  });
}
const FAKE_IMAGE = { buffer: Buffer.from('x'), mediaType: 'image/png', width: W, height: 4200 };

test('切段呼叫器：送出的請求、逾時、signal 與 track', async () => {
  const calls = [];
  const signal = new AbortController().signal;
  const track = new Set();
  const parts = await fakeSplitter(reply([cleanPart(0, 2100), cleanPart(2100, 4200, { end: 'end' })]), calls)
    .split({ ...FAKE_IMAGE, signal, track });
  assert.deepEqual(parts.map((p) => [p.index, p.y0, p.y1, p.width, p.height]), [[0, 0, 2100, W, 2100], [1, 2100, 4200, W, 2100]]);
  assert.equal(calls[0].timeoutMs, 10000);
  assert.equal(calls[0].signal, signal);
  assert.equal(calls[0].track, track);
  assert.deepEqual(JSON.parse(calls[0].input), {
    imageBase64: FAKE_IMAGE.buffer.toString('base64'), mediaType: 'image/png', width: W, height: 4200, maxHeight: 2576, maxParts: 8,
  });
});

test('切段呼叫器：段不連續、沒蓋滿、太高、太多、旗標或尺寸不符 → 失敗', async () => {
  const last = cleanPart(2100, 4200, { end: 'end' });
  const bad = {
    沒有段: [],
    沒從頂端開始: [cleanPart(10, 2100), last],
    中間有洞: [cleanPart(0, 2090), last],
    沒硬切卻重疊: [cleanPart(0, 2110), last],
    沒到底: [cleanPart(0, 2100), cleanPart(2100, 4190, { end: 'end' })],
    太高: [cleanPart(0, 2577), cleanPart(2577, 4200, { end: 'end' })],
    硬切重疊不對: [cleanPart(0, 2300, { end: 'hard', hardBottom: true }), cleanPart(2100, 4200, { end: 'end', hardTop: true })],
    硬切旗標不符: [cleanPart(0, 2340, { end: 'hard', hardBottom: true }), last],
    座標不是整數: [cleanPart(0, 2100, { y1: '2100' }), last],
    切點種類不認得: [cleanPart(0, 2100, { end: 'other' }), last],
    圖的高度不符: [cleanPart(0, 2100, { base64: blankPng(2099) }), last],
    不是圖: [cleanPart(0, 2100, { base64: 'AAAA' }), last],
    太多段: Array.from({ length: 9 }, (_, i) => cleanPart(i * 400, i === 8 ? 4200 : (i + 1) * 400, i === 8 ? { end: 'end' } : {})),
  };
  for (const [name, parts] of Object.entries(bad)) {
    await assert.rejects(fakeSplitter(reply(parts)).split(FAKE_IMAGE), { code: 'IMAGE_RENDER_FAILED' }, name);
  }
});

test('切段呼叫器：逾時、取消、維護中、沒有直譯器、腳本回錯', async () => {
  await rejectsWith(fakeSplitter({ kind: 'timeout' }).split(FAKE_IMAGE), 'IMAGE_RENDER_FAILED', 'timeout');
  await rejectsWith(fakeSplitter({ kind: 'abort' }).split(FAKE_IMAGE), 'CANCELLED');
  const calls = [];
  const never = fakeSplitter(reply([]), calls);
  await rejectsWith(never.split({ ...FAKE_IMAGE, signal: AbortSignal.abort() }), 'CANCELLED');
  await rejectsWith(never.split({ ...FAKE_IMAGE, blocked: () => true }), 'COMPONENT_MAINTENANCE');
  assert.equal(calls.length, 0);
  await rejectsWith(il.createSplitter({ command: path.join(__dirname, 'no-such-python.exe') }).split(FAKE_IMAGE), 'IMAGE_RENDER_UNAVAILABLE');
  const failed = { kind: 'exit', code: 0, stdout: '{"ok":false,"code":"IMAGE_UNSUPPORTED","reason":"animated"}\n' };
  await rejectsWith(fakeSplitter(failed).split(FAKE_IMAGE), 'IMAGE_UNSUPPORTED', 'animated');
});

const tick = (ms = 5) => new Promise((r) => { setTimeout(r, ms); });
const somePart = (index) => ({ index, buffer: Buffer.from([index]), mediaType: 'image/jpeg', width: W, height: 100, y0: index * 100, y1: (index + 1) * 100 });

test('readParts：同時最多 2 段，結果照段的順序', async () => {
  let running = 0;
  let peak = 0;
  const seen = [];
  const results = await il.readParts([0, 1, 2, 3, 4].map(somePart), async ({ index, buffer, mediaType, width, height, signal }) => {
    seen.push([buffer[0], mediaType, width, height, signal instanceof AbortSignal]);
    running += 1;
    peak = Math.max(peak, running);
    await tick(index === 0 ? 30 : 3);
    running -= 1;
    return `r${index}`;
  });
  assert.deepEqual(results, ['r0', 'r1', 'r2', 'r3', 'r4']);
  assert.equal(peak, 2);
  assert.deepEqual(seen[3], [3, 'image/jpeg', W, 100, true]);
});

test('readParts：一段失敗 → 停掉其他段、等它們收完才丟原本的錯，後面的段不讀', async () => {
  const events = [];
  const boom = Object.assign(new Error('boom'), { code: 'X' });
  const reading = il.readParts([0, 1, 2, 3].map(somePart), async ({ index, signal }) => {
    events.push(`start${index}`);
    if (index === 1) { await tick(); throw boom; }
    await new Promise((r) => { signal.addEventListener('abort', r, { once: true }); });
    await tick(20);
    events.push(`stopped${index}`);
    throw new Error('aborted');
  }, { concurrency: 2 });
  await assert.rejects(reading, (e) => e === boom);
  assert.deepEqual(events, ['start0', 'start1', 'stopped0']);
});

test('readParts：兩段先後失敗丟第一個；每段的停止訊號各自獨立', async () => {
  const signals = new Set();
  const errors = [0, 1].map((i) => Object.assign(new Error(`e${i}`), { code: `E${i}` }));
  await assert.rejects(il.readParts([0, 1].map(somePart), async ({ index, signal }) => {
    signals.add(signal);
    await tick(index === 1 ? 5 : 25);
    throw errors[index];
  }), (e) => e === errors[1]);
  assert.equal(signals.size, 2);
});

test('readParts：外面取消 → 停掉在讀的段、收完才回 CANCELLED；一開始就取消的一段都不讀', async () => {
  const outer = new AbortController();
  let stopped = 0;
  let started = 0;
  const read = async ({ signal }) => {
    started += 1;
    await new Promise((r) => { signal.addEventListener('abort', r, { once: true }); });
    await tick(10);
    stopped += 1;
    throw new Error('aborted');
  };
  const reading = il.readParts([0, 1, 2].map(somePart), read, { signal: outer.signal });
  await tick();
  outer.abort();
  await rejectsWith(reading, 'CANCELLED');
  assert.deepEqual([started, stopped], [2, 2]);
  await rejectsWith(il.readParts([somePart(0)], read, { signal: AbortSignal.abort() }), 'CANCELLED');
  assert.equal(started, 2);
});

const LIMITS = { width: 1000, height: 5000, maxBlocks: 200, maxKeep: 400, maxTotalChars: 40000 };
const text = (box, src = 's', dst = 'd') => ({ box, dir: 'h', src, dst });
const keep = (box) => ({ box, dir: 'h' });
const hardPair = (upper, lower) => [
  { y0: 0, y1: 2576, hardTop: false, hardBottom: true, blocks: [], keep: [], ...upper },
  { y0: 2336, y1: 4912, hardTop: true, hardBottom: false, blocks: [], keep: [], ...lower },
];
const sources = (m) => m.blocks.map((b) => b.src);

test('mergeParts：每段的框加上該段的位移，文字塊與保護框都算；不改到傳入的資料', () => {
  const parts = [
    { y0: 0, y1: 2000, hardTop: false, hardBottom: false, blocks: [text([10, 20, 110, 60], 'a')], keep: [] },
    { y0: 2000, y1: 4000, hardTop: false, hardBottom: false, blocks: [text([10, 20, 110, 60], 'b')], keep: [keep([5, 100, 50, 120])] },
  ];
  const before = structuredClone(parts);
  const m = il.mergeParts(parts, LIMITS);
  assert.deepEqual(m.blocks, [text([10, 20, 110, 60], 'a'), text([10, 2020, 110, 2060], 'b')]);
  assert.deepEqual(m.keep, [keep([5, 2100, 50, 2120])]);
  assert.equal(m.missed, 0);
  assert.deepEqual(parts, before);
});

test('mergeParts：沒有硬切的邊界不去重', () => {
  const parts = hardPair({ blocks: [text([0, 2400, 100, 2440], 'a')], hardBottom: false }, { blocks: [text([0, 64, 100, 104], 'b')], hardTop: false });
  assert.deepEqual(sources(il.mergeParts(parts, LIMITS)), ['a', 'b']);
});

test('mergeParts：跨硬切的重複塊只留一份；大小差不多時留沒貼到切邊的', () => {
  const upperCut = hardPair({ blocks: [text([0, 2500, 100, 2576], '切到')] }, { blocks: [text([0, 164, 100, 239], '完整')] });
  assert.deepEqual(sources(il.mergeParts(upperCut, LIMITS)), ['完整']);
  const lowerCut = hardPair({ blocks: [text([0, 2338, 100, 2400], '完整')] }, { blocks: [text([0, 0, 100, 64], '切到')] });
  assert.deepEqual(sources(il.mergeParts(lowerCut, LIMITS)), ['完整']);
});

test('mergeParts：比重疊還高的標題，留字比較多的那段整群，不留零頭', () => {
  const parts = hardPair(
    { blocks: [text([0, 2200, 900, 2576], '標題前三行')] },
    { blocks: [text([0, 0, 900, 90], '第二行的下半'), text([0, 100, 900, 460], '第三、四行')] },
  );
  assert.deepEqual(sources(il.mergeParts(parts, LIMITS)), ['第二行的下半', '第三、四行']);
});

test('mergeParts：重疊不到較小塊 30% 的是不同的字，都留', () => {
  const parts = hardPair({ blocks: [text([0, 2400, 100, 2500], 'a')] }, { blocks: [text([0, 140, 100, 240], 'b')] });
  assert.deepEqual(sources(il.mergeParts(parts, LIMITS)), ['a', 'b']);
});

test('mergeParts：保護框一起去重', () => {
  const parts = hardPair({ keep: [keep([0, 2500, 100, 2576])] }, { blocks: [text([0, 150, 100, 280], '完整')] });
  const m = il.mergeParts(parts, LIMITS);
  assert.deepEqual([sources(m), m.keep], [['完整'], []]);
});

test('mergeParts：超過塊數或總字數的塊轉成保護框並算進 missed；保護框不超過上限', () => {
  const blocks = Array.from({ length: 120 }, (_, i) => text([0, i * 10, 50, i * 10 + 8], `s${i}`));
  const parts = [0, 2000].map((y0) => ({ y0, y1: y0 + 2000, hardTop: false, hardBottom: false, blocks, keep: [] }));
  const many = il.mergeParts(parts, LIMITS);
  assert.deepEqual([many.blocks.length, many.keep.length, many.missed], [200, 40, 40]);
  assert.deepEqual(many.keep[0], keep([0, 2800, 50, 2808]));

  const long = il.mergeParts([{ ...parts[0], blocks: [text([0, 0, 9, 9], 'aaaa', 'bbbb'), text([0, 20, 9, 29], 'cc', 'dd')] }], { ...LIMITS, maxTotalChars: 10 });
  assert.deepEqual([sources(long), long.keep, long.missed], [['aaaa'], [keep([0, 20, 9, 29])], 1]);

  const capped = il.mergeParts(parts, { ...LIMITS, maxKeep: 10 });
  assert.deepEqual([capped.keep.length, capped.missed], [10, 40]);
});

test('mergeParts：missed 算進字可能不完整的：留下的仍貼切邊、或丟掉的明顯超出留下的範圍', () => {
  const missed = (upper, lower) => il.mergeParts(hardPair(upper, lower), LIMITS).missed;
  const complete = { blocks: [text([0, 164, 100, 239])] };
  assert.equal(missed({ blocks: [text([0, 2500, 100, 2576])] }, complete), 0);
  assert.equal(missed({ blocks: [text([0, 2500, 100, 2576])] }, {}), 1);
  assert.equal(missed({}, { keep: [keep([0, 0, 100, 40])] }), 1);
  assert.equal(missed({ blocks: [text([0, 2300, 900, 2576])] }, { blocks: [text([0, 10, 900, 460])] }), 1);
  assert.equal(missed({ blocks: [text([0, 2332, 900, 2576])] }, { blocks: [text([0, 10, 900, 460])] }), 0);
  assert.equal(missed({ blocks: [text([0, 2200, 900, 2576])] }, { blocks: [text([0, 0, 900, 460])] }), 1);
});

test('mergeParts：原有的保護框超過上限，放不下的算進 missed', () => {
  const part = { y0: 0, y1: 2000, hardTop: false, hardBottom: false, blocks: [], keep: [0, 20, 40].map((y) => keep([0, y, 9, y + 9])) };
  const m = il.mergeParts([part], { ...LIMITS, maxKeep: 2 });
  assert.deepEqual([m.keep.length, m.missed], [2, 1]);
});

test('mergeParts：框超出整張圖 → 丟錯，不默默改掉', () => {
  const part = { y0: 0, y1: 2000, hardTop: false, hardBottom: false, keep: [] };
  for (const box of [[0, 0, 1001, 10], [0, 4990, 10, 5001], [10, 5, 10, 9]]) {
    assert.throws(() => il.mergeParts([{ ...part, blocks: [text(box)] }], LIMITS), { code: 'IMAGE_RENDER_FAILED' });
  }
});
