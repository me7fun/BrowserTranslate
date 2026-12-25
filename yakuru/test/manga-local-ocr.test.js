'use strict';
// render/mangalocal/ocr.py：漫畫本機翻譯讀字層的純邏輯（plans/yakuru-manga-local.md 第 2 節）。真 Python，案例在 test-fixtures/manga_local_ocr_cases.py；讀字結果和試驗逐塊比對見 tools/manga-local-check/ocr_check.py。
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
const CASES = path.join(ROOT, 'test-fixtures', 'manga_local_ocr_cases.py');
const RENDER = path.join(ROOT, 'render');

let tmp;
let result = null;
test.before(() => { tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'yakuru-manga-ocr-')); });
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

test('匯入 ocr.py 不會匯入 torch、transformers、numpy、PIL（延後載入）；模型檔不齊時建構前就丟 FileNotFoundError、也不匯入 torch', { skip: SKIP }, async () => {
  const o = await cases();
  assert.deepEqual(o.afterImport, []);
  assert.equal(o.torchImported, false);
  const c = get(o, 'makeReaderErrors');
  assert.equal(c.unknown, 'ValueError');
  assert.equal(c['manga-ocr'], 'FileNotFoundError');
  assert.equal(c.paddle, 'FileNotFoundError');
  assert.equal(c['manga-ocrMsg'], 'model files missing: config.json,preprocessor_config.json,vocab.txt,pytorch_model.bin');
  assert.match(c.paddleMsg, /^model files missing: config\.json,generation_config\.json,preprocessor_config\.json,chat_template\.jinja,tokenizer\.json,tokenizer_config\.json,model\.safetensors$/);
  assert.equal(c.torchAfter, false);
});

test('半形轉全形：ASCII 與數字 → 全形、空白 → 全形空白；半形片假名（含濁點、半濁點兩字併一字）→ 全形；單獨的 ﾞ ﾟ 不換；已是全形的不動', { skip: SKIP }, async () => {
  const c = get(await cases(), 'h2z');
  assert.equal(c.ascii, 'ａｂｃＸＹＺ０１９！？～　');
  assert.equal(c.kana, 'ガギパポヴアイウー');
  assert.equal(c.loneMarks, 'ﾞﾟ');
  assert.equal(c.punct, '・「」。、');
  assert.equal(c.keep, '漢字ひらがなカタカナ！？　');
  assert.equal(c.mixed, 'ティロフィナーレ３Ａ');
});

test('半形轉全形和 jaconv 0.5.0 的 h2z(ascii=True, digit=True) 逐字相同（期望輸出存在案例資料，不靠環境）', { skip: SKIP }, async () => {
  const c = get(await cases(), 'jaconv');
  assert.equal(c.jaconv, '0.5.0');
  assert.equal(c.asciiCovered, true, '涵蓋整個半形可見字元區 U+0020–U+007E');
  assert.ok(c.checked > 200);
  assert.deepEqual(c.mismatch, []);
});

test('manga-ocr 後處理：去所有空白 → … 換 ... → 連續 ・／. 換成同數的 . → 全形', { skip: SKIP }, async () => {
  const c = get(await cases(), 'mangaocrPost');
  assert.equal(c.spaces, 'もうぷろぼーず！！');
  assert.equal(c.dots3, 'こんな．．．');
  assert.equal(c.ellipsis, 'え．．．');
  assert.equal(c.nakaguro2, 'あ．．い');
  assert.equal(c.nakaguro1, 'ア・イ', '單獨一個中黑點不換');
  assert.equal(c.ideoSpace, 'あいうえ');
  assert.equal(c.digits, '３１Ａ？');
  assert.equal(c.tilde, 'およく～～');
});

test('manga-ocr 解碼（不用 BertJapaneseTokenizer）：特殊記號略過、空白接、「 ##」接回、超出字表當 [UNK]；vocab.txt 去行尾換行', { skip: SKIP }, async () => {
  const o = await cases();
  const c = get(o, 'decode');
  assert.equal(c.basic, 'あ い !');
  assert.equal(c.subword, 'あう');
  assert.equal(c.unused, 'あ <unused0>');
  assert.equal(c.outOfRange, 'あ [UNK]');
  assert.equal(c.onlySpecial, '');
  assert.equal(c.unkSkipped, 'あ', '[UNK] 是特殊記號，decode(skip_special_tokens=True) 會略過');
  assert.deepEqual(get(o, 'vocab').vocab, ['[PAD]', '[UNK]', 'あ', '##い']);
});

test('PaddleOCR-VL 後處理：特殊記號、LaTeX 殼、括號與 HTML 振假名、Markdown、空白；字典式振假名規則不做', { skip: SKIP }, async () => {
  const c = get(await cases(), 'paddleClean');
  assert.equal(c.special.text, 'こんにちは');
  assert.equal(c.latex.text, '第3話x');
  assert.equal(c.rubyParen.text, '漢字を読む');
  assert.equal(c.rubyParen.log.ruby, 2);
  assert.equal(c.rubyHtml.text, '朝倉さん');
  assert.equal(c.katakanaParen.text, '能力');
  assert.equal(c.markdown.text, '見出し項目太字とコード');
  assert.equal(c.spaces.text, 'なんでぇえ！？', 'PaddleOCR-VL 不做半形轉全形');
  assert.equal(c.noDictRule.text, 'あさくらかれん朝倉可憐', '漢字前面的平假名讀音要字典，產品不做');
});

test('PaddleOCR-VL 生成到上限時尾端重複只留 2 次（1–12 字的單位、≥6 次）；沒到上限不截', { skip: SKIP }, async () => {
  const o = await cases();
  const c = get(o, 'paddleClean');
  assert.equal(c.repeatHit.text, 'あはは');
  assert.equal(c.repeatNoHit.text, 'あはははははははははは');
  assert.equal(c.repeatUnit3.text, 'どうしてどうして');
  assert.equal(c.repeat5.text, 'xabab');
  const r = get(o, 'cutRepeat');
  assert.deepEqual(r.six, ['aa', true]);
  assert.deepEqual(r.five, ['aaaaa', false]);
  assert.equal(r.unit12[1], true);
  assert.equal(r.unit13[1], false);
  const raw = get(o, 'paddleRaw');
  assert.equal(raw.tail, 'テキスト');
  assert.equal(raw.unk, 'あい');
  assert.equal(raw.midPad, 'あ<pad>い', '只拿掉尾端補的 <pad>');
});

test('信心分數＝對數機率平均的指數（幾何平均）；沒有記號回 null', { skip: SKIP }, async () => {
  const c = get(await cases(), 'geoMean');
  assert.equal(c.empty, null);
  assert.equal(c.half, 0.5);
  assert.equal(c.mix, 0.3);
});

test('PaddleOCR-VL 前處理：短邊 <96 等比放大到 96、四周 8 px 白邊、轉 RGB', { skip: SKIP }, async (t) => {
  const c = get(await cases(), 'paddlePrep');
  if (c.skipped) { t.skip(c.skipped); return; }
  assert.deepEqual(c.small, [400, 112]);
  assert.deepEqual(c.big, [216, 316]);
  assert.deepEqual(c.gray, ['RGB', 136, 116]);
  assert.deepEqual(c.corner, [255, 255, 255]);
  assert.deepEqual(c.inner, [0, 0, 0]);
  assert.deepEqual(c.edge, [255, 255, 255]);
  assert.deepEqual(c.firstInk, [0, 0, 0]);
});

// plans/yakuru-webtoon-join.md〈設計三〉
test('PaddleOCR-VL 讀字時爆顯存：只把那一批切小重試，讀過的不重讀、順序不變；最多重試 2 次、開始太久就不試，照舊丟給 worker', { skip: SKIP }, async (t) => {
  const c = get(await cases(), 'paddleOom');
  if (c.skipped) { t.skip(c.skipped); return; }
  assert.deepEqual(c.none, { sent: [32, 8], got: true, freed: [] }, '沒爆：一般頁照舊');
  assert.deepEqual(c.once, { sent: [32, 7, 7, 7, 7, 4, 7, 1], got: true, freed: [true] }, '爆一次：剩下的批也用切小後的上限；清顯存在 except 區塊外');
  assert.equal(c.twice.got, true);
  assert.deepEqual(c.twice.sent.slice(0, 3), [32, 7, 3]);
  assert.equal(c.twice.freed.length, 2);
  assert.deepEqual([c.never.sent, c.never.got], [[32, 7, 3], 'OutOfMemoryError'], '重試 2 次還是爆：丟出去');
  assert.deepEqual([c.single.sent, c.single.got], [[1], 'OutOfMemoryError'], '只有一塊：沒得切');
  assert.deepEqual([c.late.sent, c.late.got], [[32], 'OutOfMemoryError'], '已經花太久：不重試');
  assert.equal(c.early.got, true, '才剛開始：會重試');
  assert.deepEqual([c.other.sent, c.other.got], [[32], 'ValueError'], '別的錯不重試');
  assert.equal(c.text.got, true, '一般 RuntimeError 寫 out of memory 也算');
  assert.deepEqual([c.few.sent[0], c.few.got], [3, true]);
  assert.ok(c.few.sent[1] < 3, '本來就很小的批：重試一定要比原來小');
  assert.deepEqual(c.mixed, { sent: [10, 5, 5], got: true, freed: [true] }, '大小混雜：每塊都算成最大那塊的大小（送進模型時會補齊）');
});

test('manga-ocr 前處理：灰階再轉 RGB、224×224、(x/255−0.5)/0.5；和 ViTImageProcessorPil 的輸出逐位元相同（期望雜湊存在案例資料）', { skip: SKIP }, async (t) => {
  const c = get(await cases(), 'mangaocrPixels');
  if (c.skipped) { t.skip(c.skipped); return; }
  assert.deepEqual(c.shape, [2, 3, 224, 224]);
  assert.equal(c.dtype, 'float32');
  assert.equal(c.left, -1);
  assert.equal(c.right, 1);
  assert.equal(c.redGrayEqual, true, '彩色裁圖先轉灰階，三個通道相同');
  assert.ok(Math.abs(c.redValue - (76 / 255 - 0.5) / 0.5) < 1e-6);
  assert.deepEqual(c.vitShape, c.vitWant);
  assert.equal(c.vsTransformers, true, '和 ViTImageProcessorPil 的輸出（sha256）相同');
});
