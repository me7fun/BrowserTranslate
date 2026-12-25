'use strict';
// render/manga_local_worker.py：漫畫本機翻譯的常駐 Python 行程（plans/yakuru-manga-local.md 第 1 節）。真 Python、換假模型，案例在 test-fixtures/manga_local_worker_cases.py。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');

const ir = require('../image-render');

const VENV = process.env.IMT_TEST_PYTHON || ir.defaultInterpreterPath(process.env);
const HAS_VENV = !!VENV && fs.existsSync(VENV);
const SKIP = !HAS_VENV && '本機沒有 venv';
const ROOT = path.join(__dirname, '..');
const WORKER = path.join(ROOT, 'render', 'manga_local_worker.py');
const CASES = path.join(ROOT, 'test-fixtures', 'manga_local_worker_cases.py');
const RENDER = path.join(ROOT, 'render');

let tmp;
let result = null;
test.before(() => { tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'yakuru-manga-worker-')); });
test.after(() => { fs.rmSync(tmp, { recursive: true, force: true }); });

function runPy(args, { input = null, timeout = 180000 } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(VENV, ['-I', '-B', ...args], { cwd: tmp, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
    const out = [];
    const err = [];
    const timer = setTimeout(() => { child.kill(); reject(new Error('python 逾時')); }, timeout);
    child.stdout.on('data', (d) => out.push(d));
    child.stderr.on('data', (d) => err.push(d));
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({ code, stdout: Buffer.concat(out).toString('utf8'), stderr: Buffer.concat(err).toString('utf8') });
    });
    if (input !== null) child.stdin.end(input);
    else child.stdin.end();
  });
}

async function cases() {
  if (result) return result;
  const r = await runPy([CASES, RENDER]);
  assert.equal(r.code, 0, r.stderr);
  const lines = r.stdout.trim().split('\n');
  assert.equal(lines.length, 1, `stdout 只該有一行：${r.stdout.slice(0, 500)}`);
  const all = JSON.parse(lines[0]);
  assert.equal(all.ok, true);
  result = all.cases;
  return result;
}

function get(all, name) {
  const c = all[name];
  assert.ok(c, `沒有案例 ${name}`);
  assert.equal(c.error, undefined, `${name} 案例本身壞掉：${c.error}`);
  return c;
}

test('(a) 真的啟動 worker：壞 JSON、沒 hello 的 analyze、不認得的 cmd、shutdown 都回一行帶 rid 的合法 JSON，結束碼 0', { skip: SKIP }, async () => {
  const nope = path.join(tmp, 'no-such-model');
  const input = [
    '{這不是 JSON',
    JSON.stringify({ rid: 1, cmd: 'analyze', imageBase64: 'AAAA', width: 10, height: 10 }),
    JSON.stringify({ rid: 'r2', cmd: 'render' }),
    JSON.stringify({ rid: 3, cmd: 'fly' }),
    JSON.stringify([1, 2]),
    JSON.stringify({ rid: { x: 1 }, cmd: 'fly' }),
    JSON.stringify({ rid: 4, cmd: 'hello' }),
    JSON.stringify({ rid: 5, cmd: 'shutdown' }),
    JSON.stringify({ rid: 6, cmd: 'hello' }),
  ].join('\n') + '\n';
  const r = await runPy([WORKER, '--detector-dir', nope, '--ocr-dir', nope, 
    '--lama-ckpt', path.join(nope, 'b.ckpt'), '--device', 'cpu'], { input });
  assert.equal(r.code, 0, r.stderr);
  const lines = r.stdout.split('\n').filter((s) => s.length);
  const res = lines.map((s) => JSON.parse(s));
  assert.equal(res.length, 8, r.stdout);
  for (const x of res) {
    assert.ok('rid' in x, `每行都要帶 rid：${JSON.stringify(x)}`);
    assert.equal(typeof x.ok, 'boolean');
  }
  assert.deepEqual(res[0], { ok: false, code: 'RENDER_FAILED', reason: 'json', rid: null });
  assert.deepEqual([res[1].rid, res[1].ok, res[1].code, res[1].reason], [1, false, 'RENDER_UNAVAILABLE', 'not-ready']);
  assert.deepEqual([res[2].rid, res[2].code, res[2].reason], ['r2', 'RENDER_UNAVAILABLE', 'not-ready']);
  assert.deepEqual([res[3].rid, res[3].code, res[3].reason], [3, 'RENDER_FAILED', 'cmd']);
  assert.deepEqual([res[4].rid, res[4].code, res[4].reason], [null, 'RENDER_FAILED', 'json']);
  assert.deepEqual([res[5].rid, res[5].code], [null, 'RENDER_FAILED']);
  assert.equal(res[6].rid, 4);
  assert.equal(res[6].ok, false, '模型路徑不存在，hello 不該成功');
  assert.equal(res[6].code, 'RENDER_UNAVAILABLE');
  assert.deepEqual(res[7], { rid: 5, ok: true });
});

test('(b) render：只畫 items 裡的塊、輸出尺寸照原圖、沒翻的塊一個像素都不動', { skip: SKIP }, async () => {
  const c = get(await cases(), 'renderBasic');
  assert.equal(c.ok, true);
  assert.deepEqual(c.drawnIds, [1]);
  assert.deepEqual(c.size, [640, 480]);
  assert.deepEqual(c.imgSize, [480, 640]);
  assert.equal(c.mediaType, 'image/png');
  assert.equal(c.stats.items, 1);
  assert.equal(c.stats.drawn, 1);
  assert.equal(c.stats.filled, 1, '白底對話框走填色、不叫擦字模型');
  assert.equal(c.stats.inpainted, 0);
  assert.ok(c.changedIn1 > 500, `第 1 塊有擦有畫：${c.changedIn1}`);
  assert.equal(c.changedOutside1, 0, '第 1 塊附近以外沒被改');
  assert.equal(c.block2Same, true);
  assert.equal(c.degraded, false);
});

test('(b) render：不畫的塊（不在 items、排不下、skip）字框是硬禁區，和要畫的塊重疊也不被擦', { skip: SKIP }, async () => {
  const c = get(await cases(), 'renderKeep');
  for (const k of ['notInItems', 'tooLong', 'skip']) {
    assert.deepEqual(c[k].drawnIds, [1], k);
    assert.equal(c[k].inB2, 0, `${k}：第 2 塊框內被改了 ${c[k].inB2} 個像素`);
    assert.ok(c[k].changed > 1000, `${k}：第 1 塊有擦有畫`);
  }
  assert.equal(c.tooLong.tooLong, 1, '第 2 塊是排版後才知道排不下');
});

test('(b) render：旁邊的塊排不下而重算擦字範圍後，這塊變成擦不掉（missed）或遮罩幾乎沒了 → 也不畫、算 missed；疊著它的塊再重算', { skip: SKIP }, async () => {
  const c = get(await cases(), 'renderRedo');
  for (const k of ['missed', 'empty']) {
    assert.deepEqual(c[k].drawnIds, [3], `${k}：譯文不能畫在沒擦的原文上`);
    assert.equal(c[k].inB1, 0, `${k}：第 1 塊原圖不動`);
    assert.ok(c[k].in3 > 500, `${k}：第 3 塊照樣擦、照樣畫`);
    assert.deepEqual(c[k].stats, { items: 3, planned: 1, drawn: 1, missed: 2, tooLong: 1, unrenderable: 1 });
  }
  assert.deepEqual(c.fine.drawnIds, [1, 3], '重算後沒事的照畫');
  assert.equal(c.fine.stats.unrenderable, 0);
});

test('(b) render：透明 PNG 的擦字範圍與譯文變不透明，其餘 alpha 照原樣', { skip: SKIP }, async () => {
  const c = get(await cases(), 'renderAlpha');
  assert.equal(c.mode, 'RGBA');
  assert.deepEqual(c.drawnIds, [1]);
  assert.ok(c.opaqueInBox > 0.9, `字框裡擦過的範圍應不透明：${c.opaqueInBox}`);
  assert.equal(c.opaqueFar, 0, '遠離字框的透明底照原樣');
  assert.ok(c.opaquePx > c.inkPx * 2, `不透明範圍＝擦字遮罩聯集＋譯文（不只原字的形狀）：${c.opaquePx} vs ${c.inkPx}`);
  assert.equal(c.ghostOnlyGlyph, false, '不是只有原字形狀變成白色剪影');
});

test('(b) analyze：假的找字與讀字；有對話框、只有框外字、完全沒字都走同一條（沒有對話框不提早回）', { skip: SKIP }, async () => {
  const c = get(await cases(), 'analyze');
  assert.deepEqual(c.bubble, [true, 'bubble-text', 'manga-ocr', 1]);
  assert.deepEqual(c.freeOnly, [true, 'no-bubble', 'manga-ocr', 1]);
  assert.deepEqual([c.freeBlock.kind, c.freeBlock.src, c.freeBlock.skip, c.freeBlock.bubble], ['free', 'こんにちは', null, null]);
  assert.deepEqual(c.empty, [true, 'no-bubble', 'manga-ocr', 0]);
  assert.deepEqual(c.emptyReads, 0, '沒有塊就不叫讀字器');
  assert.equal(c.lazyReader, 'manga-ocr', '讀字器還沒載入（退 CPU 那組）而且沒有塊：照樣回得出讀字器名');
  assert.deepEqual(c.faintByReader, { 'manga-ocr': 'empty', paddle: null }, '分類拿得到實際用的讀字器');
  assert.equal(c.fonts.many[1], null);
  assert.ok(c.fonts.many[0] < c.fonts.few[0], '讀完字後修正字級');
  assert.deepEqual(c.fonts.skipped, [c.fonts.few[0], 'runaway'], '被擋的塊不修');
  assert.deepEqual(c.mangaField, [false, false, false], '回應不再有 manga 欄位');
  assert.deepEqual(c.colors.gray, [0, true, true]);
  assert.deepEqual(c.colors.tinted, [c.colors.expect, true, true]);
  assert.ok(Math.abs(c.colors.expect - 0.25) < 0.02, String(c.colors.expect));
  assert.equal(c.colors.transparent[0], 0, '透明處先合成白底再算');
  assert.equal(c.block.kind, 'bubble');
  assert.equal(c.block.src, 'こんにちは');
  assert.equal(c.block.skip, null);
});

test('(b) analyze：讀字前塗掉標音，只換送讀字的裁圖；原圖與塊欄位不變，塗失敗就照原圖讀', { skip: SKIP }, async () => {
  const c = get(await cases(), 'analyzeRuby');
  const boxes = [[0, 0, 160, 260], [200, 0, 360, 260]];
  const calls = [[[260, 160, 3], 'v', 40], [[260, 160, 3], 'v', 40]];
  for (const k of ['masked', 'raises']) {
    assert.equal(c[k].ok, true, k);
    assert.deepEqual(c[k].calls, calls, `${k}：每塊用自己的裁圖、dir、讀字前的字級`);
    assert.deepEqual(c[k].boxes, boxes, k);
    assert.equal(c[k].workIntact, true, `${k}：原圖不能被改到`);
  }
  assert.deepEqual(c.masked.seenPlain, [true, true], '標音塗成底色、正文像素不變');
  assert.deepEqual(c.masked.seenOriginal, [false, true], '沒標音的塊逐像素相同');
  assert.deepEqual(c.raises.seenOriginal, [true, true], '丟例外照原圖讀');
});

test('(c) check_blocks：框出界、id 重複、字級超界、parts 過多等一律 RENDER_FAILED', { skip: SKIP }, async () => {
  const c = get(await cases(), 'checkBlocks');
  assert.equal(c.good, 'ok');
  assert.equal(c.partsMax, 'ok');
  const want = {
    boxOut: 'box', boxNeg: 'box', boxEmpty: 'box', boxFloat: 'box', partOut: 'box', bubbleOut: 'box',
    dupId: 'id', idZero: 'id', idBool: 'id', fontBig: 'font', fontZero: 'font',
    partsMany: 'parts', partsEmpty: 'parts', kind: 'enum', skip: 'enum', tooMany: 'blocks', srcLong: 'src',
  };
  for (const [k, reason] of Object.entries(want)) assert.deepEqual(c[k], ['RENDER_FAILED', reason], k);
});

test('(d) detect.py：tile_rects、nms、clamp_box（不匯入 torch）', { skip: SKIP }, async () => {
  const c = get(await cases(), 'detectPure');
  assert.deepEqual(c.tiles, [[0, 0, 560, 448], [440, 0, 1000, 448], [0, 352, 560, 800], [440, 352, 1000, 800]]);
  assert.deepEqual(c.tiles1, [[0, 0, 500, 300]]);
  assert.deepEqual(c.nms, [0.9, 0.4], 'IoU 高的低分框被壓掉');
  assert.deepEqual(c.nmsLowIou, [0.9, 0.5], 'IoU 0.33 不壓');
  assert.deepEqual(c.clamp, [0, 7, 1000, 10.46]);
  assert.deepEqual(c.clampSwap, [40, 30, 50, 60]);
  assert.equal(c.torch, false);
});

test('擦字模型載不起來回 RENDER_UNAVAILABLE/load:inpainter；檔不在 hello 就回錯', { skip: SKIP }, async () => {
  const c = get(await cases(), 'inpainterErrors');
  assert.deepEqual(c.broken, ['RENDER_UNAVAILABLE', 'load:inpainter']);
  assert.deepEqual(c.renderBroken, ['RENDER_UNAVAILABLE', 'load:inpainter']);
  assert.deepEqual(c.helloMissing, ['RENDER_UNAVAILABLE', 'missing:inpainter']);
});

test('顯存不夠退 CPU：清顯存在 except 區塊外；render 的退路只建擦字模型', { skip: SKIP }, async () => {
  const c = get(await cases(), 'oom');
  assert.equal(c.hello.device, 'cpu');
  assert.deepEqual(c.hello.calls, [['detector', 'cuda'], ['detector', 'cpu'], ['reader:manga-ocr', 'cpu']]);
  assert.ok(c.hello.clearsInExcept.length >= 1);
  assert.ok(c.hello.clearsInExcept.every((x) => x === false), '清顯存時例外已處理完（不在 except 區塊裡）');
  assert.equal(c.render.ok, true);
  assert.equal(c.render.device, 'cpu');
  assert.equal(c.render.degraded, true);
  assert.deepEqual(c.render.calls, [['inpainter', 'cuda'], ['inpainter', 'cpu']], '退 CPU 只建擦字模型');
  assert.ok(c.render.clearsInExcept.every((x) => x === false));
  assert.deepEqual(c.render.drawnIds, [1]);
  assert.equal(c.render.inpainted, 1);
});
