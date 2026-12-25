'use strict';
// render/mangalocal/erase.py：漫畫本機翻譯的擦字（plans/yakuru-manga-local.md 第 4 節）。真 Python，案例在 test-fixtures/manga_local_erase_cases.py；對原程式的逐像素比對見 tools/manga-local-check/erase_check.py。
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
const CASES = path.join(ROOT, 'test-fixtures', 'manga_local_erase_cases.py');
const RENDER = path.join(ROOT, 'render');

let tmp;
let result = null;
test.before(() => { tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'yakuru-manga-erase-')); });
test.after(() => { fs.rmSync(tmp, { recursive: true, force: true }); });

function runPy(args, { timeout = 120000 } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(VENV, ['-I', '-B', ...args], { cwd: tmp, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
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
  });
}

async function cases() {
  if (result) return result;
  const r = await runPy([CASES, RENDER]);
  assert.equal(r.code, 0, r.stderr.slice(-800));
  const lines = r.stdout.split('\n').filter((l) => l.trim() !== '');
  assert.equal(lines.length, 1, '模組匯入與案例都不印東西：stdout 只有案例檔自己印的一行');
  result = JSON.parse(lines[0]);
  assert.equal(result.ok, true);
  return result;
}

function get(o, name) {
  const c = o.cases[name];
  assert.ok(c && !c.error, `案例 ${name}：${c && c.error}`);
  return c;
}

test('匯入 erase.py 與建 Inpainter 不會匯入 torch（延後載入；純影像的環境也能用）', { skip: SKIP }, async () => {
  const o = await cases();
  const c = get(o, 'noTorch');
  assert.equal(c.torchImported, false);
  assert.equal(c.loaded, null, '建構時不載模型');
  assert.equal(o.torchImported, false, '跑完全部純影像案例也沒匯入 torch');
});

test('probe 的單色判斷：白底泡、黑底白字、平的彩色底 → solid（底色、字色、深底淺字對）；有紋理的彩色底、網點底 → 不是 solid', { skip: SKIP }, async () => {
  const o = await cases();
  const w = get(o, 'whiteBubble');
  assert.equal(w.solid, true);
  assert.deepEqual(w.bg, [255, 255, 255]);
  assert.equal(w.light, false);
  assert.ok(Math.max(...w.ink) < 60, `白底黑字的字色 ${w.ink}`);
  const b = get(o, 'blackBg');
  assert.equal(b.solid, true);
  assert.deepEqual(b.bg, [0, 0, 0]);
  assert.equal(b.light, true, '黑底白字');
  assert.ok(Math.min(...b.ink) > 200, `黑底白字的字色 ${b.ink}`);
  const cf = get(o, 'colorFlat');
  assert.equal(cf.solid, true, '平的彩色底填色');
  assert.deepEqual(cf.bg, [232, 160, 175]);
  const ct = get(o, 'colorTexture');
  assert.equal(ct.solid, false, '彩色半透明底（紋理標準差 12 ≥ 8）不填色');
  assert.equal(ct.bg, null);
  const t = get(o, 'tone');
  assert.equal(t.solid, false, '網點底的框外字不填色');
  assert.equal(t.bg, null);
  for (const [k, c] of Object.entries({ w, b, cf, ct, t })) assert.equal(c.textCovered, 1, `${k}：遮罩蓋住全部字（${c.textCovered}）`);
});

test('框外字、框收緊到筆畫、字周圍一圈淡光再往外才是細網點：緊貼框外那圈標準差 < 8 也不填色（另量的第二圈量到網點），走 ink2', { skip: SKIP }, async () => {
  const o = await cases();
  const c = get(o, 'haloTone');
  assert.ok(c.nearSpread !== null && c.nearSpread < 8, `緊貼框外那圈本來會判成單色（標準差 ${c.nearSpread}），測得到第二圈`);
  assert.equal(c.status, 'nofill');
  assert.equal(c.solid, false);
  assert.equal(c.covered, 1, 'ink2 遮罩蓋住筆畫');
});

test('字色（不是單色的塊）：深字白光暈 → 深色；白字黑邊 → 白；字裡的小洞是底色時不另判；白邊只在一側也取深字', { skip: SKIP }, async () => {
  const o = await cases();
  const s = get(o, 'strokePixels');
  assert.equal(s.halo, 30, '整圈白邊包住的深字：回字（30），不是白邊（240）');
  assert.equal(s.outline, 250, '黑邊包住的白字：回白字');
  assert.equal(s.counters, null, '沒有白邊的粗黑字：小洞是底色 → 不另判（照試驗判法）');
  assert.equal(s.sideHalo, 22, '白邊沒整圈包住：取和底差得多的深字');
  const h = get(o, 'inkHalo');
  assert.equal(h.solid, false);
  assert.equal(h.light, false);
  assert.ok(Math.max(...h.ink) < 90, `深字白光暈的字色要深：${h.ink}`);
  const e = get(o, 'inkOutline');
  assert.equal(e.solid, false);
  assert.equal(e.light, true);
  assert.ok(Math.min(...e.ink) > 170, `白字黑邊的字色要白：${e.ink}`);
});

test('solid 的填色範圍不碰對話框框線：填完字不見、框線一個像素都沒動、遮罩外不變', { skip: SKIP }, async () => {
  const o = await cases();
  const w = get(o, 'whiteBubble');
  assert.equal(w.outlineTouched, 0, '遮罩碰到框線（外擴 1px）');
  assert.equal(w.outlineKept, true);
  assert.equal(w.leftDark, 0, '字的位置沒有深色殘留');
  assert.equal(w.outsideChanged, 0);
  assert.equal(w.stats.filled, 1);
  assert.equal(w.stats.inpainted + w.stats.fallback, 0);
});

test('填色時貼框線的標音：被淡線連到框線、舊規則留著的標音這次擦掉；框線、淡線不動；淡灰的小記號（不是同一種墨）不加擦', { skip: SKIP }, async () => {
  const o = await cases();
  const c = get(o, 'rubyOutline');
  for (const k of ['on', 'off', 'gray']) {
    assert.equal(c[k].solid, true, `${k}：白底泡填色`);
    assert.equal(c[k].mainLeft, 0, `${k}：正文擦乾淨`);
    assert.equal(c[k].outlineKept, true, `${k}：框線一個像素都沒動`);
    assert.equal(c[k].bridgeKept, true, `${k}：淡線（畫面）沒動`);
    assert.equal(c[k].outsideChanged, 0, `${k}：遮罩外不變`);
  }
  assert.ok(c.off.rubyLeft > 0, `案例要重現舊規則的殘留（關掉規則時標音留 ${c.off.rubyLeft} px）`);
  assert.equal(c.on.rubyLeft, 0, '標音沒有深色殘留');
  assert.equal(c.on.rubyChanged, c.rubyPx, '標音每個像素都擦了');
  assert.ok(c.gray.rubyChanged < c.rubyPx, '淡灰的小記號：靠近淡線的那幾 px 照舊留著');
});

test('網點底上的大字（分塊當成對話框）：不把網點當成字填白、字留著——判成不是單色，遮罩蓋住整個字、不碰遠處的網點', { skip: SKIP }, async () => {
  const c = get(await cases(), 'dotsBig');
  assert.equal(c.solid, false, '網點底不是單色');
  assert.ok(c.textCovered >= 0.99, `遮罩蓋住字：${c.textCovered}`);
  assert.equal(c.farTouched, 0, '離字遠的網點不擦');
});

test('手寫大字的筆畫連到對話框框線：粗筆畫照樣擦掉、框線不動；和框線一樣粗、分不開時標 missed（不疊譯文）', { skip: SKIP }, async () => {
  const o = await cases();
  const c = get(o, 'joined');
  assert.equal(c.solid, true);
  assert.equal(c.missed, false);
  assert.ok(c.textCovered >= 0.97, `成員框裡的筆畫都擦到：${c.textCovered}`);
  assert.equal(c.frameTouched, 0, '框線一個像素都不擦');
  const bits = get(o, 'joinedBits');
  assert.equal(bits.joined, true);
  assert.equal(bits.bitsCovered, 1, `筆畫邊的細毛邊也擦掉：${bits.bitsCovered}`);
  assert.equal(bits.frameTouched, 0);
  assert.deepEqual([c.inner, bits.inner], [false, false], '大對話框：排版範圍不限在字框附近');
  const nb = get(o, 'joinedNoBubble');
  assert.equal(nb.joined, false, '沒偵測到對話框：不分開（會把框線一起擦破）');
  assert.equal(nb.missed, true);
  assert.equal(get(o, 'joinedSame').missed, true);
  assert.equal(get(o, 'whiteBubble').missed, false, '一般對話框不會被標');
});

test('一半白底一半黑底的對話框（標題徽章）：判成黑底白字時，上半的白底不是筆畫、不能塗黑；另一半的字擦不到 → 留原文', { skip: SKIP }, async () => {
  const c = get(await cases(), 'twoTone');
  assert.equal(c.light, true, '案例要重現：字判成白的');
  assert.equal(c.whiteBlackened, 0, `白底被塗黑 ${c.whiteBlackened} px`);
  assert.equal(c.missed, true);
});

test('黑色人影伸進字框：人影不挖白，字照常擦掉（人影不算沒擦到的字）', { skip: SKIP }, async () => {
  const c = get(await cases(), 'silhouette');
  assert.equal(c.artTouched, 0, `人影被擦 ${c.artTouched} px`);
  assert.equal(c.missed, false);
  assert.equal(c.textLeft, 0);
});

test('粗黑框的旁白（字框收緊到框線外緣、或切在框線裡）：框線不算沒擦到的字、也不擦；字擦乾淨', { skip: SKIP }, async () => {
  const o = await cases();
  for (const k of ['frame3', 'frame5', 'frame6', 'frame6in', 'frame8', 'frame5big', 'framePanel', 'frame5free', 'frame6free']) {
    const c = get(o, k);
    assert.equal(c.missed, false, `${k}：不能留原文`);
    assert.equal(c.solid, true, `${k}：白底`);
    assert.equal(c.frameTouched, 0, `${k}：框線被擦 ${c.frameTouched} px`);
    assert.equal(c.textLeft, 0, `${k}：字還剩 ${c.textLeft} px`);
    assert.equal(c.inner, true, `${k}：框內的範圍要交給排版`);
    assert.equal(c.innerOnFrame, 0, `${k}：框內不含框線`);
    assert.equal(c.innerText, 1);
  }
});

test('短的旁白小框（2～6 字、1～3 欄、直橫、圓角、雙線、斷口）：框線不擦、字擦乾淨、框內的範圍交給排版', { skip: SKIP }, async () => {
  const o = await cases();
  const keys = Object.keys(o.cases).filter((k) => k.startsWith('short'));
  assert.ok(keys.length >= 27);
  for (const k of keys) {
    const c = get(o, k);
    assert.equal(c.missed, false, `${k}：字擦得掉，不能標成擦不到`);
    assert.equal(c.frameTouched, 0, `${k}：框線被擦 ${c.frameTouched} px`);
    assert.equal(c.textCovered, 1, `${k}：字沒擦乾淨`);
    assert.equal(c.light, false, `${k}：黑字`);
    assert.equal(c.frameChanged, 0, `${k}：框線的像素變了`);
    if (k !== 'shortTone') assert.equal(c.textLeft, 0, `${k}：擦完和底不一樣（底色填錯或有殘字）`);
    if (k === 'shortTone') { assert.equal(c.solid, false); continue; }
    assert.equal(c.solid, true, `${k}：框內是單色`);
    assert.equal(c.inner, true, `${k}：框內的範圍要交給排版`);
    assert.equal(c.innerOnFrame, 0, `${k}：框內不含框線`);
    assert.equal(c.innerText, 1);
  }
});

test('貼著頁邊、比外擴還窄的字框：不丟例外（不然整頁失敗），也不認成框線', { skip: SKIP }, async () => {
  const o = await cases();
  for (const s of ['left', 'top', 'right', 'bottom']) assert.deepEqual(get(o, `sliver-${s}`), { inner: false }, s);
});

test('平的底上淡而細的標音（峰值不到正文一半）也進 ink2 遮罩；旁邊是畫的時候照舊不收', { skip: SKIP }, async () => {
  const o = await cases();
  assert.deepEqual(get(o, 'faintRuby'), { solid: false, rubyCovered: 1 });
  assert.deepEqual(get(o, 'faintRubyArt'), { solid: false, rubyCovered: 0 });
});

test('本身就是方框的字（口、回、國字框、部件和外框相連的、一行「田口田」）照字擦，不當成框線留著', { skip: SKIP }, async () => {
  const o = await cases();
  const keys = Object.keys(o.cases).filter((k) => k.startsWith('ring-'));
  assert.equal(keys.length, 10);
  for (const k of keys) assert.deepEqual(get(o, k), { missed: false, inner: false, solid: true, textLeft: 0 }, k);
  for (const k of ['whiteGlyph', 'whiteGlyphBox']) assert.deepEqual(get(o, k), { missed: false, inner: false, light: true, textCovered: 1 }, k);
});

test('大字級、大視窗：模糊先縮小再做（不把上百的 σ 直接套在整個視窗，記憶體才不會爆）；縮小的誤差 < 1 灰階', { skip: SKIP }, async () => {
  const c = get(await cases(), 'bigSigma');
  assert.equal(c.solid, false, '案例要走到 ink2');
  assert.ok(c.maxSigma <= 24, `最大 σ：${c.maxSigma}`);
  for (const k of ['err12', 'err30', 'err60']) assert.ok(c[k] < 1, `${k}：${c[k]}`);
  assert.equal(c.err12, 0, '小字級照原本的算法');
});

test('框外字在白底黑框的小名牌裡：照單色填色、不擦到框線與外面的畫、字色是深的；直接壓在畫上的字不算', { skip: SKIP }, async () => {
  const c = get(await cases(), 'plate');
  assert.equal(c.plate.solid, true);
  assert.deepEqual(c.plate.bg, [255, 255, 255]);
  assert.equal(c.plate.light, false);
  assert.ok(Math.max(...c.plate.ink) < 60, `字色：${c.plate.ink}`);
  assert.equal(c.plate.textCovered, 1);
  assert.equal(c.plate.outsideMask, 0, '遮罩不碰名牌的框線與外面');
  assert.equal(c.art.solid, false, '壓在畫上的字不填色');
});

test('字色：細小字的筆畫大半是反鋸齒的灰，仍取到墨的顏色（黑字夠黑、黑底白字夠白）', { skip: SKIP }, async () => {
  const c = get(await cases(), 'thinInk');
  assert.equal(c.dark.light, false);
  assert.ok(Math.max(...c.dark.ink) < 60, `黑字：${c.dark.ink}`);
  assert.equal(c.light.light, true);
  assert.ok(Math.min(...c.light.ink) > 195, `白字：${c.light.ink}`);
});

test('白邊字裡筆畫細又淡的字（「三」）：靠白邊找到、整個擦掉；沒有筆畫的白色亮點不擦', { skip: SKIP }, async () => {
  const c = get(await cases(), 'haloThin');
  assert.equal(c.solid, false);
  assert.equal(c.thinCovered, 1, `細橫線：${c.thinCovered}`);
  assert.equal(c.spotTouched, 0);
  assert.equal(get(await cases(), 'haloArt').thinCovered, 0, '底是畫的時候，夾著細線的白塊是畫，不擦');
});

test('ink2 遮罩（網點底）：蓋住字與白邊、面積不到字的 5 倍；不吃別塊的字框（兩塊只隔幾 px：不給 others 會吃進去，給了 0 px）', { skip: SKIP }, async () => {
  const o = await cases();
  const t = get(o, 'tone');
  assert.ok(t.coreCovered >= 0.99, `字的筆畫 ${t.coreCovered}`);
  assert.ok(t.areaRatio < 5, `遮罩面積是字（含白邊）的 ${t.areaRatio} 倍`);
  const c = get(o, 'others');
  assert.equal(c.tone.solid, false);
  assert.ok(c.tone.inOtherWithout > 0, `這個案例不給 others 時本來會吃進別塊（${c.tone.inOtherWithout}），測得到`);
  assert.equal(c.tone.inOther, 0, '給了 others 就一個像素都不進別塊的框');
  assert.equal(c.tone.covered, 1);
  assert.equal(c.white.solid, true);
  assert.equal(c.white.inOther, 0, '填色也不進別塊的框');
  assert.equal(c.white.covered, 1);
});

test('這次不畫的塊（keep）是硬禁區：兩塊字框重疊、第 2 塊不畫 → 擦第 1 塊時第 2 塊框內 0 像素被改（只當 others 會改到重疊區）', { skip: SKIP }, async () => {
  const o = await cases();
  const c = get(o, 'keep');
  assert.equal(c.tone.keep.solid, false);
  assert.ok(c.tone.noKeep.inOther > 0, `案例重現得到：只當 others 時第 2 塊框內被改 ${c.tone.noKeep.inOther} px`);
  for (const k of ['tone', 'white']) {
    assert.equal(c[k].keep.inOther, 0, `${k}：不畫的塊框內被改的像素`);
    assert.ok(c[k].keep.covered > 0.95, `${k}：第 1 塊不重疊的部分照樣擦掉（${c[k].keep.covered}）`);
  }
});

test('erase：inpainter=None → 不是單色的塊走 TELEA（stats.fallback）、單色的照填；遮罩外一個像素都不變；有 inpainter 時呼叫一次 run、記 inpainted', { skip: SKIP }, async () => {
  const o = await cases();
  const c = get(o, 'fallback');
  assert.deepEqual(c.solid, [false, true]);
  assert.equal(c.stats.fallback, 1);
  assert.equal(c.stats.filled, 1);
  assert.equal(c.stats.inpainted, 0);
  for (const k of ['fill', 'lama']) assert.ok(Number.isInteger(c.stats.ms[k]) && c.stats.ms[k] >= 0, `ms.${k}`);
  assert.equal(c.outsideChanged, 0);
  assert.ok(c.textChanged > 0.95, `字被改掉 ${c.textChanged}`);
  assert.equal(c.fake.calls, 1);
  assert.deepEqual([c.fake.stats.filled, c.fake.stats.inpainted, c.fake.stats.fallback], [1, 1, 0]);
  assert.equal(c.fake.outsideChanged, 0);
});

test('羽化與貼回（純函式、假的模型輸出）：最外一圈 alpha 0.5、往內 1、遮罩外 0；只貼遮罩內、混合四捨五入', { skip: SKIP }, async () => {
  const o = await cases();
  const c = get(o, 'featherPaste');
  assert.equal(c.alphaEdge, 0.5);
  assert.equal(c.alphaInner, 1);
  assert.equal(c.alphaOut, 0);
  assert.equal(c.alphaMaxOutside, 0);
  assert.equal(c.pasted, 100);
  assert.deepEqual(c.inner, [255, 255, 255]);
  assert.deepEqual(c.edge, [148, 148, 148], 'round(0.5×255＋0.5×40)');
  assert.equal(c.outsideChanged, 0);
});

test('crop 流程（假的模型）：補邊到 8 的倍數、不拉伸（左上原樣、補的是 reflect）、洞＝crop 裡全部遮罩、只貼回這一群、長邊 > 1280 才縮、灰階頁轉回灰階', { skip: SKIP }, async () => {
  const o = await cases();
  const c = get(o, 'crops');
  assert.equal(c.crops, 2);
  assert.equal(c.mult8, true);
  assert.deepEqual(c.sameAsCrop, [true, true], '模型看到的左上部分和原 crop 逐像素相同（沒有重取樣）');
  assert.deepEqual(c.reflectPad, [true, true]);
  assert.deepEqual(c.holesAllMask, [true, true]);
  assert.deepEqual(c.scales, [1, 1]);
  assert.equal(c.outsideChanged, 0);
  assert.deepEqual(c.grayFlags, [true, true]);
  assert.equal(c.maskGray, true, '假模型回彩色，灰階頁貼回的是灰階');
  assert.ok(Math.abs(c.bigScale - 1280 / 1700) < 1e-9, `大 crop 縮到長邊 1280：${c.bigScale}`);
  assert.deepEqual(c.bigInferShape, [1136, 1280, 3], '縮完 1129×1280 → 往下補到 1136');
  assert.deepEqual(c.groups_near.crops, 1, '相距 60px 的兩個洞是同一群');
  assert.deepEqual(c.groups_far.crops, 2);
  assert.ok(c.groups_far.holes.every((h) => h > 800), `crop 包到別群時模型看到的洞含別群：${c.groups_far.holes}`);
  assert.deepEqual(c.groups_far.changed, c.groups_far.groupPx, '每次只貼回自己這群');
});

test('pad_reflect：往右下 reflect（不含邊界像素）；邊長比補的量小時改 symmetric 也補得出來', { skip: SKIP }, async () => {
  const o = await cases();
  const c = get(o, 'padReflect');
  assert.deepEqual(c.shapeA, [5, 7]);
  assert.deepEqual(c.rowA, [0, 1, 2, 3, 4, 3, 2]);
  assert.deepEqual(c.colA, [0, 5, 10, 5, 0]);
  assert.deepEqual(c.shapeB, [8, 8]);
});

test('橢圓對話框：字框四角與量底色的圈落在框外時，只看框裡面的底色 → 照單色填；框外一個像素都不動', { skip: SKIP }, async () => {
  const c = get(await cases(), 'ovalCorner');
  assert.equal(c.solid, true);
  assert.deepEqual(c.bg, [255, 255, 255]);
  assert.equal(c.textCovered, 1);
  assert.equal(c.outsideChanged, 0, '泡外的天空與線條不能被塗白');
  assert.equal(c.left, 0, '泡裡擦乾淨');
});

test('交給擦字模型的塊：筆畫周圍是平滑的底（白底、漸層）就照周圍的顏色補，不讓模型畫出灰點；網點底照舊交給模型', { skip: SKIP }, async () => {
  const o = await cases();
  for (const k of ['white', 'grad']) {
    const c = get(o, `smooth-${k}`);
    assert.equal(c.modelPx, 0, `${k}：不用模型`);
    assert.ok(c.worst <= 6, `${k}：補的顏色和原本的底最多差 ${c.worst}`);
    assert.equal(c.outsideChanged, 0);
  }
  assert.ok(get(o, 'smooth-tone').modelPx > 1000, '網點底交給模型');
});

test('稀疏的小網點底（週期 10～16、半徑 1～1.4，不壓縮與 JPEG）整塊交給模型；帶 JPEG 雜訊的平滑底照舊補平', { skip: SKIP }, async () => {
  const o = await cases();
  for (const c of get(o, 'sparse')) {
    assert.equal(c.solid, false, `案例要走到補圖那條：${JSON.stringify(c)}`);
    assert.equal(c.model, 1, `網點底不能補平：${JSON.stringify(c)}`);
  }
  for (const c of get(o, 'sparseSmooth')) {
    assert.equal(c.solid, false);
    assert.equal(c.model, 0, `平滑底不用模型：${JSON.stringify(c)}`);
  }
});

test('圈裡只有幾粒點、自己判不出來的小片：旁邊的片判成網點就跟著交給模型；緊鄰、但四周全白的片照舊補平', { skip: SKIP }, async () => {
  const c = get(await cases(), 'sparseSmall');
  assert.equal(c.alone.dot, 0, '案例要重現得到：只有自己時判不出來');
  assert.deepEqual(c.together, { big: 1, dot: 1, plain: 0 });
});

test('半透明泡（上下兩截底色不同、標準差不到門檻）不整塊填一色：字以外的底不變', { skip: SKIP }, async () => {
  const c = get(await cases(), 'seeThrough');
  assert.equal(c.solid, false);
  assert.equal(c.textCovered, 1);
  assert.equal(c.changedBg, 0);
});

test('走補圖的塊也檢查漏擦：同色的字沒蓋到就補進遮罩；補了還是大半沒蓋到 → missed（留原文）', { skip: SKIP }, async () => {
  const o = await cases();
  const p = get(o, 'left-part');
  assert.equal(p.solid, false);
  assert.ok(p.textCovered > 0.98, `補進遮罩後蓋住 ${p.textCovered}`);
  assert.equal(p.missed, false);
  assert.equal(get(o, 'left-none').missed, true);
  const a = get(o, 'left-art');
  assert.ok(a.textCovered < 0.8, `字框外也到處是同色的筆觸＝畫，不補進遮罩：${a.textCovered}`);
});

test('漏擦的字自成一行（橫排、直排）：有字連著畫的線、補不完就整行不補，不留下半行；補得完的、和抓到的字同一行的照舊補', { skip: SKIP }, async () => {
  const o = await cases();
  for (const d of ['h', 'v']) {
    const t = get(o, `line-tail-${d}`);
    assert.equal(t.solid, false);
    assert.equal(t.missed, false);
    assert.equal(t.one, 1, `${d}：抓到的那行照舊擦`);
    assert.equal(t.two, 0, `${d}：補不完的那行一點都不可以擦`);
    for (const k of ['plain', 'crease', 'cross', 'bow', 'x']) {
      const c = get(o, `line-${k}-${d}`);
      assert.ok(c.two > 0.98, `${d} ${k}：補得完的那行要補，只蓋到 ${c.two}`);
    }
    const g = get(o, `line-dots-${d}`);
    assert.ok(g.two > 0.9, `${d}：字只和網點連著、沒伸到字框外，照舊補，只蓋到 ${g.two}`);
    const n = get(o, `line-dash-${d}`);
    assert.equal(n.two, 0, `${d}：補不完的那行一點都不可以擦`);
    assert.ok(n.dash > 0.98, `${d}：抓到的那行漏掉的短橫不算下一行的，照舊補，只蓋到 ${n.dash}`);
    const s = get(o, `line-same-${d}`);
    assert.ok(s.one > 0.98, `${d}：和抓到的字同一行的漏字照舊補，只蓋到 ${s.one}`);
    assert.ok(s.two > 0.98, `${d}：第二行有一半抓到了，剩的照舊補，只蓋到 ${s.two}`);
  }
});

// plans/yakuru-webtoon-join.md〈設計三：韓文〉
test('帶白邊的字漏了一行、白邊連成一長條（橫排、直排）：補進遮罩；裡面沒有深色筆畫的白色筆觸是畫，不補', { skip: SKIP }, async () => {
  const o = await cases();
  for (const d of ['h', 'v']) {
    const t = get(o, `halo-text-${d}`);
    assert.deepEqual([t.solid, t.missed], [false, false], d);
    assert.ok(t.one > 0.98, `${d}：抓到的那行照舊擦，蓋到 ${t.one}`);
    assert.ok(t.two > 0.98, `${d}：漏掉的那行要補，只蓋到 ${t.two}`);
    const a = get(o, `halo-art-${d}`);
    assert.ok(a.two < 0.05, `${d}：白色的畫不擦，蓋到 ${a.two}`);
  }
});

test('筆畫分開的字（濁點、短橫、小碎片）自成一行（橫排、直排）：沒有字連著畫的照舊補，有線從字縫穿過也補；有字連著畫的整行一點都不擦', { skip: SKIP }, async () => {
  const o = await cases();
  for (const d of ['h', 'v']) {
    for (const k of ['bits', 'bitsCross']) {
      const c = get(o, `line-${k}-${d}`);
      assert.equal(c.solid, false);
      assert.ok(c.two > 0.9, `${d} ${k}：碎片、沒碰到字的線不算補不完，只蓋到 ${c.two}`);
    }
    const t = get(o, `line-bitsTail-${d}`);
    assert.equal(t.one, 1, `${d}：抓到的那行照舊擦`);
    assert.equal(t.two, 0, `${d}：矮的筆畫也算這一行，不可以單獨擦掉`);
  }
});

// 帶白邊、伸到對話框外的那一行：plans/yakuru-webtoon.md 第 1 節
test('走補圖的框內字只擦到一截、四周都是同一個底色：改成照筆畫填色，天空、框線、旁邊的畫都不動；整個字都蓋到、或遮罩碰到框線的照舊', { skip: SKIP }, async () => {
  const o = await cases();
  for (const k of ['rimLine', 'rimArt']) {
    const c = get(o, k);
    assert.deepEqual([c.solid, c.bg, c.missed], [true, [255, 255, 255], false], k);
    assert.deepEqual([c.covered, c.far, c.art], [1, 0, 0], k);
    assert.ok(c.worst <= 6, `${k}：擦完和原本的底最多差 ${c.worst}`);
  }
  for (const k of ['rimWhole', 'rimFrame']) assert.equal(get(o, k).solid, false, k);
});
