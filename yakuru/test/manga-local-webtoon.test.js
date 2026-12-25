'use strict';
// 條漫：長圖切段找字、韓文、碰到上下緣的字（plans/yakuru-webtoon.md）。真 Python、假模型，案例在 test-fixtures/manga_local_webtoon_cases.py。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const ir = require('../image-render');

const VENV = process.env.IMT_TEST_PYTHON || ir.defaultInterpreterPath(process.env);
const SKIP = !(VENV && fs.existsSync(VENV)) && '本機沒有 venv';
const CASES = path.join(__dirname, '..', 'test-fixtures', 'manga_local_webtoon_cases.py');
const SPLIT = path.join(__dirname, '..', 'render', 'image_split.py');

const python = (args, input = '') => spawnSync(VENV, args, { input, encoding: 'utf8', cwd: os.tmpdir(), windowsHide: true, timeout: 120000 });
function run(name) {
  const r = python(['-I', '-B', CASES, name]);
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout);
}
const check = (title, name, fn) => test(title, { skip: SKIP }, () => fn(run(name)));

check('一般頁（不到寬 2 倍、沒有韓文、沒碰上下緣）：找字讀字的結果和改之前逐位元相同，回應不多欄位', 'ordinary', (r) => {
  const before = 'de1a8c2577102bb60e9e7269151827bd5c80f40c73424b8130cd251d7a4b1422';
  assert.deepEqual([r['manga-ocr'], r.paddle], [before, before]);
  assert.deepEqual([r.skips, r.extra], [[null, null, 'empty', null, 'pageno'], []]);
});

test('image_split.py：缺套件時單獨執行照舊回一行錯誤、結束碼 0；被匯入時丟 ImportError，不結束行程', { skip: SKIP }, () => {
  const alone = python(['-I', '-S', '-B', SPLIT], '{}\n');
  assert.deepEqual([alone.status, JSON.parse(alone.stdout)], [0, { ok: false, code: 'RENDER_UNAVAILABLE', reason: 'import' }]);
  const code = `import importlib.util as u, sys
spec = u.spec_from_file_location('image_split', sys.argv[1]); m = u.module_from_spec(spec)
try: spec.loader.exec_module(m)
except ImportError: print('import-error')`;
  const imported = python(['-I', '-S', '-B', '-c', code, SPLIT]);
  assert.deepEqual([imported.status, imported.stdout.trim()], [0, 'import-error']);
});

check('尺寸：本機收得下長圖（高 13000、寬 1456、1200 萬像素以內）；Claude 版漫畫畫法 4097 高仍回太大', 'sizes', (r) => {
  assert.equal(r.tall, 'ok');
  for (const k of ['tooTall', 'tooWide', 'wide', 'pixels', 'claude']) assert.deepEqual(r[k], ['IMAGE_TOO_LARGE', 'dims'], k);
  assert.equal(r.maxSide, 4096);
});

check('段高：2576，很窄的圖不超過寬的 4 倍；可以由參數換，大於 480、不超過 2576', 'split_height', (r) => {
  assert.deepEqual(r, { default: 2576, given: 1600, low: 481, high: 2576, narrow: 1600, thin: 481 });
});

check('高大於寬的 2 倍才切；高不到段高的不切，很窄的圖照切', 'split_when', (r) => {
  assert.equal(r.exact, null);
  assert.ok(r.above >= 2);
  assert.equal(r.short, null);
  assert.ok(r.narrow >= 2);
});

check('有空白帶：切在空白裡，框加位移換回整張座標', 'split_blank', (r) => {
  assert.deepEqual(r.parts.map((p) => p[2]), ['blank', 'blank', 'end']);
  assert.deepEqual(r.seen, r.parts.map(([a, b]) => [b - a, 400]));
  assert.deepEqual(r.page, [[50, 100, 150, 300], [50, 700, 150, 900], [50, 1300, 150, 1500]]);
});

check('沒有空白、硬切：重疊區找到兩次的只留一個、切到的留完整那個、比重疊還高（甚至跨三段）的合成一個；整頁框、補找框、對話框都一樣', 'split_hard', (r) => {
  assert.deepEqual(r.page.parts, [[0, 600, 'hard'], [360, 960, 'hard'], [720, 1320, 'hard'], [1080, 1500, 'end']]);
  assert.deepEqual(r.page.page, r.want);
  assert.deepEqual(r.bubbles.bubbles, r.want);
  assert.deepEqual(r.page.used, r.want);
  // 補找框：兩段都完整看到的還會有兩份（和一般頁四塊之間的重複一樣），由分塊前的 merge_candidates 去重（plans/yakuru-webtoon.md）
  assert.deepEqual(r.tiles.used, r.want);
});

check('硬切：兩段回的座標各差 1～2 px，數量還是一樣、每個框都對得上', 'split_hard', (r) => {
  for (const [k, field] of [['page', 'page'], ['page', 'used'], ['tiles', 'used'], ['bubbles', 'bubbles']]) {
    const got = r['off_' + k][field];
    assert.equal(got.length, r.want.length, k);
    for (const w of r.want) assert.equal(got.filter((g) => g.every((v, i) => Math.abs(v - w[i]) <= 2)).length, 1, `${k} ${w}`);
  }
});

check('切在直框線上：離切線各 10 px、中間是素底的兩個對話框維持兩個', 'split_frame_near', (r) => {
  for (const k of ['two', 'twoGray']) assert.deepEqual(r[k], [[50, 900, 300, 1190], [60, 1210, 310, 1500]], k);
});

check('切在直框線上：真的橫過切線的對話框，框短報幾 px 也合回一個', 'split_frame_near', (r) => {
  assert.deepEqual([r.crossing, r.crossingGray, r.jitter], [[[51, 900, 300, 1500]], [[51, 900, 300, 1500]], [[50, 900, 300, 1500]]]);
});

check('切在直框線上：直框線穿過兩個框中間、只有中間那條是灰底，都不算橫過切線；真的橫過去的照合', 'split_frame_near', (r) => {
  for (const k of ['lineThrough', 'grayPanel']) assert.deepEqual(r[k], [[50, 900, 300, 1190], [60, 1210, 310, 1500]], k);
  assert.deepEqual(r.crossingLine, [[51, 900, 300, 1500]]);
});

check('切在直框線上：字的長直筆畫橫過切線的合回一個，直框線穿過上下兩個字框的不合', 'split_frame_near', (r) => {
  assert.deepEqual([r.stroke, r.textLine], [[[150, 1100, 180, 1300]], [[150, 1100, 180, 1190], [150, 1210, 180, 1300]]]);
});

check('切在直框線上：橫過切線的框合回一個，左右不同的不合；切在空白帶不合', 'split_frame', (r) => {
  assert.deepEqual(r.frame, [[50, 400, 300, 800], [320, 500, 390, 590]]);
  assert.equal(r.blank.length, 3);
});

check('切了段的圖：頂端附近的數字台詞不當頁碼、橫排過半時由左到右；剛好 2 倍高的照舊整張找、由右到左', 'split_analyze', (r) => {
  assert.ok(r.split.calls > 1);
  assert.equal(r.whole.calls, 1);
  assert.ok(r.split.x[1] < r.split.x[2]);
  assert.ok(r.whole.x[1] > r.whole.x[2]);
  assert.deepEqual([r.split.ids, r.whole.ids], [[1, 2, 3, 4], [1, 2, 3, 4]]);
  assert.deepEqual(r.split.skips, [null, null, null, null]);
});

check('高過寬 2 倍、但只有一段的切片：頭尾的數字與小字照翻、同列由左到右；剛好 2 倍高的照一般頁', 'slice_analyze', (r) => {
  assert.deepEqual(r.slice.map((b) => b[1]), Array(6).fill(null));
  const order = (blocks) => blocks.map((b) => b[0]).filter((s) => /^(ひだり|みぎ)/.test(s)).map((s) => s[0]);
  assert.deepEqual([order(r.slice), order(r.page)], [['ひ', 'み'], ['み', 'ひ']]);
  assert.deepEqual(r.page.filter((b) => b[1]).map((b) => b[1]).sort(), ['margin', 'pageno', 'pageno']);
});

check('長圖的先行判斷：好對話框的字框面積不到門檻就不讀字、標 gated；沒帶門檻時回應的欄位不變', 'comic_gate', (r) => {
  const comic = { area: 0.5, text: 0.25 };
  assert.deepEqual([r.pass, r.edge], [[comic, null, 2], [comic, null, 2]]);
  assert.deepEqual(r.stop, [{ area: 0.5, text: null }, true, 0]);
  for (const k of ['wide', 'unsure', 'noBubble', 'blank']) assert.deepEqual(r[k], [{ area: 0, text: null }, true, 0], k);
  assert.deepEqual([r.garbled[0].text, r.runaway[0].text], [0, 1], '讀不出來、失控的塊不算字數');
  assert.deepEqual(r.bad, Array(4).fill(['RENDER_FAILED', 'comic-gate']));
  assert.deepEqual(r.extra, [['comic'], ['comic', 'gated']]);
  assert.deepEqual(r.plainKeys, ['blocks', 'color', 'device', 'ms', 'ok', 'reader', 'version', 'why']);
  assert.deepEqual([r.sameBlocks, r.gatedOcr], [true, 0]);
});

check('切了段的分類：頁碼與小註的上下緣帶用寬度比例；字級中位數只看上下各一個段高內的塊', 'split_classify', (r) => {
  assert.deepEqual(r.digits, ['pageno', null]);
  assert.deepEqual([r.topNumber, r.bottomNumber], ['pageno', 'pageno']);
  assert.deepEqual(r.smallLine, ['margin', null]);
  assert.deepEqual(r.nearFont, [null, 'sfx']);
});

check('讀字清理：韓文保留單一空白、換行轉空白；原本去掉空白的結果照舊；沒有韓文的不多欄位', 'korean_clean', (r) => {
  assert.equal(r.spaced, '안녕하세요 오늘은 날씨가 좋네요');
  assert.equal(r.spacedField, r.spaced);
  assert.equal(r.plain, '안녕하세요오늘은날씨가좋네요');
  assert.deepEqual(r.result, [['conf', 'hitLimit', 'raw', 'spaced', 'text'], ['conf', 'hitLimit', 'raw', 'text']]);
});

check('分類：整張的韓文字數不少於假名加漢字才把韓文算有字（數字、英文、標點、失控的塊不算；平手算韓文）；讀不準的韓文大字、讀出假名的是 unread，不當擬聲', 'korean_classify', (r) => {
  assert.deepEqual([r.korean, r.other, r.jamo, r.tibetan], [null, 'empty', null, 'empty']);
  assert.deepEqual([r.bigKorean, r.bigKana], ['unread', 'unread']);
  assert.deepEqual(r.majority, [true, true, true, true, true, true, false, false, false, false]);
  assert.equal(r.runaway, false);
});

check('切片只有幾塊：一句韓文加只有標點的塊照翻；韓文、日文各一塊時算韓文，日文那塊當讀錯；多塊日文裡零星一塊韓文照舊擋掉', 'korean_few_blocks', (r) => {
  assert.deepEqual(r, { dots: [null, 'empty'], marks: [null, 'empty', 'empty'], tie: [null, 'unread'], stray: [null, null, 'empty', null] });
});

check('韓文頁：框寬大於高的韓文塊固定橫排，字級照行高重量；高的韓文塊、日文頁不動', 'korean_dir', (r) => {
  assert.equal(r.korean[0][0], 'h');
  assert.ok(r.korean[0][1] >= 20 && r.korean[0][1] <= 40, String(r.korean[0][1]));
  assert.deepEqual([r.korean[1][0], ...r.japanese.map((b) => b[0])], ['v', 'v', 'v']);
});

check('「第1話」：同一列、數字夾在中間的併成一行、照翻，id 重新連號；只有一邊、不同列、三個都是數字的不併', 'number_row', (r) => {
  assert.deepEqual(r.row, [[1, '第1話', null, 'h', 3], [2, 'これはせりふです', null, 'v', 1]]);
  assert.deepEqual([r.oneSide.length, r.otherRow.length, r.digits.length], [3, 4, 4]);
});

check('「第1話」併行的限制：左右都是直排的欄不併（各只有一個字的量不準方向，照併）；併完超過 1000 字不併', 'number_row_limits', (r) => {
  assert.deepEqual(r, { columns: 3, oneLong: 3, mixed: 1, single: 1, fits: 1, tooLong: 3 });
});

check('框外的標題：上下兩行寬度差很多又不同色、或顏色差很多的不併；同色的短行、寬度相近而顏色差不多的照併', 'title_split', (r) => {
  assert.deepEqual(r, { narrowOther: 2, narrowSame: 1, wideNear: 1, wideFar: 2 });
});

check('讀不出來的塊標 unread：韓文頁上信心低於 0.65 的、對話框裡看起來有字卻讀成空的；一般漫畫的低信心、小框、只有標點的照舊', 'unread', (r) => {
  assert.deepEqual(r.korean, ['unread', null, 'unread', null]);
  assert.deepEqual([r.garbled, r.japanese], ['unread', null]);
  assert.deepEqual(r.blank, ['unread', 'empty', 'empty']);
  assert.deepEqual([r.dots, r.blankFree], ['empty', 'empty']);
});

check('讀字器對花紋吐的固定回絕句：框內框外都標 runaway；真的英文台詞照翻', 'unread', (r) => {
  assert.deepEqual([r.refusal, r.spaced, r.talk], [['runaway', 'runaway'], 'runaway', null]);
});

check('韓文頁：框外只有一兩個韓文音節、或沒有韓文的塊當擬聲（不翻、不提示），信心又低的仍是 unread；帶符號或數字的韓文、數字價格日期、對話框裡的照舊', 'korean_odd', (r) => {
  assert.deepEqual([r.short, r.latin], [Array(4).fill('sfx'), Array(4).fill('sfx')]);
  assert.deepEqual(r.lowOdd, Array(3).fill('unread'));
  for (const k of ['kept', 'figures', 'inside', 'japanese']) assert.deepEqual(r[k], r[k].map(() => null), k);
});

check('韓文頁讀出假名的塊都是 unread，不當擬聲、不當沒有字；韓文裡的長音符號、失控的、日文頁照舊', 'korean_odd', (r) => {
  assert.deepEqual(r.kana, Array(5).fill('unread'));
  assert.deepEqual([r.dash, r.kanaRunaway, r.kanaJapanese], [null, 'runaway', 'sfx']);
});

check('unread 有幾塊寫進回應，和貼邊分開算', 'unread_reply', (r) => assert.deepEqual(r, [[null, 'unread', 'unread'], 2, null]));

check('韓文字數過半：讀完後改成由左到右，id 連號、neighbors 跟著換、保留空白；沒過半的照舊由右到左、韓文當沒有字而且不留空白', 'korean_order', (r) => {
  for (const k of ['korean', 'japanese']) assert.deepEqual(r[k].ids, [1, 2, 3, 4], k);
  const [a, b, c] = r.korean.x;
  assert.ok(a < b && b < c);
  assert.deepEqual(r.korean.neighbors, [[], [3], [2], []]);
  assert.deepEqual(r.korean.src, ['OK', '한국어 둘', '한국어 하', '한국어 넷']);
  const [x, y, z] = r.japanese.x;
  assert.ok(x > y && y > z);
  assert.deepEqual(r.japanese.neighbors, [[2], [1], [], []]);
  assert.deepEqual([r.japanese.src[2], r.japanese.skips], ['한국어셋', [null, null, 'empty', null]]);
});

check('筆畫真的碰到圖的上緣或下緣才跳過並計數；只是靠近、碰左緣、頂端的框線都照翻；擬聲與框外沒讀出字的照舊', 'edge_touch', (r) => {
  for (const k of ['top', 'topTight', 'bottom', 'white', 'unread']) assert.deepEqual(r[k], ['edge', 1], k);
  for (const k of ['nearTop', 'nearBottom', 'left', 'frame']) assert.deepEqual(r[k], [null, null], k);
  assert.deepEqual([r.sfx, r.noise], [['sfx', null], ['empty', null]]);
});

const whole = (r) => { for (const [k, v] of Object.entries(r)) assert.deepEqual(v, [null, null], k); };
check('雜訊、網點底：字完整、離圖的上下緣 30 px 就照翻', 'edge_texture', whole);
check('圖的上下緣有黑帶、緊接完整的字：不管黑帶多粗都照翻', 'edge_band', whole);
check('深色漸層底：字完整就照翻', 'edge_gradient', whole);
check('底是單色、字真的被切掉半個：橫排、單欄直排，白底、彩色底、深色底，上下緣都要判出來', 'edge_cut', (r) => {
  for (const [k, v] of Object.entries(r)) assert.deepEqual(v, Array(6).fill('edge'), k);
});

check('對話框碰到圖的上下緣、字離那個邊不到 0.3 個字：切線落在兩個字中間，也算貼邊；字離得夠遠、框沒碰到邊、框外字照翻', 'edge_bubble', (r) => {
  assert.deepEqual(r, { cut: ['edge', 'edge'], far: [null, null], inside: [null, null], dots: ['edge', null], free: [null, null] });
});

check('對話框碰到圖的上緣、讀出的字以長音開頭：前一個字在上一張，算貼邊；連兩個長音（破折號）、離上緣遠、框沒碰到邊、下緣、框外的照翻', 'edge_long_vowel', (r) => {
  assert.deepEqual(r, { cut: ['edge', 'edge', 'edge'], dash: null, plain: null, inside: null, low: null, bottom: null, free: null });
});

check('取捨：底色不均、網點底上真的被切的字照翻——分不出筆畫和畫，寧可翻出半句，不讓完整的台詞不見', 'edge_unsure', (r) => {
  assert.deepEqual(r, { gradient: [null, null], dots: [null, null] });
});

check('超過 200 塊：回 200 塊並回報截掉幾塊；剛好 200 不回報', 'over_limit', (r) => {
  assert.deepEqual(r, { n201: [200, 1, null], n200: [200, null, null] });
});
