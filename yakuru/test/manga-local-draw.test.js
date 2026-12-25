'use strict';
// render/mangalocal/draw.py：漫畫本機翻譯的貼譯文（plans/yakuru-manga-local.md 第 4 節「貼字規則」）。真 Python，案例在 test-fixtures/manga_local_draw_cases.py。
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
const CASES = path.join(__dirname, '..', 'test-fixtures', 'manga_local_draw_cases.py');

let result = null;
async function cases() {
  if (result) return result;
  result = await new Promise((resolve, reject) => {
    const child = spawn(VENV, ['-I', '-B', CASES], { cwd: os.tmpdir(), stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    const out = [];
    const err = [];
    const timer = setTimeout(() => { child.kill(); reject(new Error('python 逾時')); }, 240000);
    child.stdout.on('data', (d) => out.push(d));
    child.stderr.on('data', (d) => err.push(d));
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      const lines = Buffer.concat(out).toString('utf8').split('\n').filter((l) => l.trim() !== '');
      resolve({ code, lines, stderr: Buffer.concat(err).toString('utf8') });
    });
  });
  return result;
}

async function load(t) {
  const r = await cases();
  assert.equal(r.code, 0, r.stderr.slice(-1500));
  assert.equal(r.lines.length, 1, '模組匯入與 plan／paint 不印任何東西：stdout 只有案例腳本自己印的一行');
  const o = JSON.parse(r.lines[0]);
  assert.equal(o.ok, true);
  if (o.nofont) { t.skip('找不到畫字用的字型'); return null; }
  o.by = Object.fromEntries(o.cases.map((c) => [c.name, c]));
  return o;
}

function drawn(c) {
  assert.equal(c.stats.drawn, 1, `${c.name} 畫上一塊：${JSON.stringify(c.stats)}`);
  assert.equal(c.info.length, 1);
  assert.equal(c.info[0].status, 'drawn');
  return c.info[0];
}

test('共同：輸入陣列不被改、同輸入兩次結果相同、畫上的塊都有新墨跡、plan／paint 的 stats 鍵相同', { skip: SKIP, timeout: 300000 }, async (t) => {
  const o = await load(t);
  if (!o) return;
  for (const c of o.cases) {
    assert.ok(c.inputUntouched, `${c.name} plan／paint 不改傳入的陣列`);
    assert.ok(c.same, `${c.name} 同輸入兩次結果相同`);
    assert.deepEqual(Object.keys(c.statsPlan).sort(), Object.keys(c.statsPaint).sort(), `${c.name} 兩步的 stats 鍵相同`);
    if (c.stats.drawn) assert.ok(c.changed > 100, `${c.name} 有畫出東西：${c.changed}`);
    if ('outsideBubble' in c) assert.equal(c.outsideBubble, 0, `${c.name} 改到的像素都在對話框內部（框線與往內 2px 不碰）`);
  }
});

test('規則 1：字少放大填滿原文範圍——字級 > 原字、≤ 1.2 倍，畫出來的像素不出原文範圍（box 四周 0.15 字）', { skip: SKIP, timeout: 300000 }, async (t) => {
  const o = await load(t);
  if (!o) return;
  const c = o.by.enlarge;
  const q = drawn(c);
  assert.ok(q.size > q.orig, `放大：${q.size} > ${q.orig}`);
  assert.ok(q.size <= Math.floor(1.2 * q.orig), `最多 1.2 倍：${q.size}／${q.orig}`);
  assert.equal(q.level, 1);
  assert.equal(c.outsideL1, 0, '不出原文範圍');
  assert.equal(c.stats.enlarged, 1);
  assert.equal(c.stats.shrunk, 0);
});

test('規則 1／3：對話框裡還有空白 → 字級維持原字大小、改用第二級，不先縮；字塊仍以原文位置為中心、不出框', { skip: SKIP, timeout: 300000 }, async (t) => {
  const o = await load(t);
  if (!o) return;
  const c = o.by.keepSize;
  const q = drawn(c);
  assert.equal(q.size, q.orig, `字級維持：${q.size}／${q.orig}`);
  assert.equal(q.level, 2);
  assert.equal(c.outsideBubble, 0);
  const mid = [(q.rect[0] + q.rect[2]) / 2, (q.rect[1] + q.rect[3]) / 2];
  assert.ok(Math.abs(mid[0] - 320) <= 2 && Math.abs(mid[1] - 320) <= 2, `字塊中心在原文中心：${mid}`);
});

test('規則 1：原文只有一個字的對話框，譯文「一個」用框內空白維持字級時仍排成一欄，不切成「個｜一」兩欄', { skip: SKIP, timeout: 300000 }, async (t) => {
  const o = await load(t);
  if (!o) return;
  const q = drawn(o.by.keepWord);
  assert.equal(q.size, q.orig);
  assert.deepEqual(q.lines, ['一個']);
});

test('規則 1：size_flow 的順序——有框內空白時先用空白再縮；段的邊界修正後沒有比較大就留在第一級；沒有對話框的照舊', { skip: SKIP, timeout: 300000 }, async (t) => {
  const o = await load(t);
  if (!o) return;
  assert.deepEqual(o.flow, {
    keep: [40, 2], old: [30, 1], less: [34, 2], same: [30, 1], segBack: [30, 1], segRoom: [40, 2], floor: [20, 2], none: null,
    homeBack: [30, 1], homeLess: [35, 2], homeFloor: [30, 2],
  });
});

// 放大過的短句縮回去的下限：plans/yakuru-manga-lettering.md 步驟 1
test('規則 1：放大過的短句，為了只在標點換欄往下縮不低於原字 1.1 倍；找不到就留原排法，1.1 倍排得下的照舊縮', { skip: SKIP, timeout: 300000 }, async (t) => {
  const o = await load(t);
  if (!o) return;
  const a = drawn(o.by.keepEnlarged);
  assert.ok(a.size >= Math.floor(1.1 * a.orig) && a.size <= Math.floor(1.2 * a.orig), `${a.size}／${a.orig}`);
  assert.equal(a.level, 1);
  assert.equal(o.by.keepEnlarged.outsideL1, 0, '不出原文範圍');
  const b = drawn(o.by.keepEnlargedFits);
  assert.deepEqual(b.lines, ['不行︐', '我們快回家'], '下限以內找得到的照舊只在標點換欄');
  assert.ok(b.size >= Math.floor(1.1 * b.orig), `${b.size}／${b.orig}`);
});

test('規則 1：縮回去的下限只管對話框裡的字（沒有對話框的框也算）；框外字、縮完只有一欄（一行）而且比原字大的，照舊往回縮', { skip: SKIP, timeout: 300000 }, async (t) => {
  const o = await load(t);
  if (!o) return;
  const noBub = drawn(o.by.keepEnlargedNoBub);
  assert.equal(noBub.lines.length, 2);
  assert.ok(noBub.size >= Math.floor(1.1 * noBub.orig), `沒有對話框的框：${noBub.size}／${noBub.orig}`);
  const free = drawn(o.by.keepEnlargedFree);
  assert.deepEqual(free.lines, ['不行︐', '我們快回家'], '框外字只在標點換欄');
  const one = drawn(o.by.keepEnlargedOne);
  assert.deepEqual(one.lines, ['我們快回家'], '單欄不拆成兩欄');
  const oneH = drawn(o.by.keepEnlargedOneH);
  assert.deepEqual(oneH.lines, ['我們回家'], '橫書單行不拆成兩行');
  for (const q of [free, one, oneH]) {
    assert.ok(q.size > q.orig && q.size < Math.floor(1.1 * q.orig), `縮到下限以下、仍比原字大：${q.size}／${q.orig}`);
  }
});

test('規則 1：縮回去的下限只管放大到 1.1 倍以上的——放不大的、縮小的、第二級都照舊；字級小時不低於原字、不超過上限', { skip: SKIP, timeout: 300000 }, async (t) => {
  const o = await load(t);
  if (!o) return;
  assert.deepEqual(o.flowKeep, {
    back: [48, 1], below: [48, 1], edge: [44, 1], above: [45, 1], at: [44, 1],
    little: [41, 1], littleBelow: [37, 1], gate: [15, 1], floorDown: [19, 1], floorDownBack: [21, 1],
    shrink: [26, 1], same: [35, 1], level2: [26, 2],
    noRoom: [48, 1], free: [41, 1], freeSame: [40, 1], one: [41, 1], oneSame: [47, 1], three: [48, 1],
  });
  for (const [S, size] of o.flowSmall) {
    const top = Math.floor(1.2 * S + 1e-9);
    const keep = Math.floor(1.1 * S + 1e-9);
    assert.equal(size, keep > S ? top : S, `原字 ${S}`);
  }
});

test('規則 1：框內空白只在原文旁邊時不搬過去——字塊仍疊在原文的位置，寧可縮一點', { skip: SKIP, timeout: 300000 }, async (t) => {
  const o = await load(t);
  if (!o) return;
  const q = drawn(o.by.beside);
  const [x1, x2] = [300, 340];
  const over = Math.min(q.rect[2], x2) - Math.max(q.rect[0], x1);
  assert.ok(over >= (q.rect[2] - q.rect[0]) / 2, `字塊 ${q.rect} 要疊在原文 x ${x1}～${x2} 上`);
  assert.ok(q.size < q.orig && q.size >= 0.6 * q.orig, `${q.size}／${q.orig}`);
});

test('規則 1：直排一欄原文譯成橫書——比原文欄寬、置中在原文上算在原位（用框內空白、不縮字）；整塊擺到欄旁邊的仍不算', { skip: SKIP, timeout: 300000 }, async (t) => {
  const o = await load(t);
  if (!o) return;
  const q = drawn(o.by.koColumn);
  assert.deepEqual([q.mode, q.level, q.size], ['h', 2, q.orig], `${q.rect} ${JSON.stringify(q.lines)}`);
  const cx = (q.rect[0] + q.rect[2]) / 2;
  assert.ok(cx >= 304 && cx <= 336 && q.rect[2] - q.rect[0] > 64, `比兩倍欄寬還寬、中心在原文欄上：${q.rect}`);
  const b = drawn(o.by.koBeside);
  const bx = (b.rect[0] + b.rect[2]) / 2;
  assert.ok(b.level === 1 && bx >= 304 && bx <= 336, `不搬到欄旁邊：第 ${b.level} 級 ${b.rect}`);
});

test('規則 1：框內空白被畫切開、原字級只排得成高低不齊的短欄時，字小一點換成齊的排法', { skip: SKIP, timeout: 300000 }, async (t) => {
  const o = await load(t);
  if (!o) return;
  const c = o.by.stagger;
  const q = drawn(c);
  assert.ok(c.tops.length >= 2 && Math.max(...c.tops) - Math.min(...c.tops) < q.size, `各欄起點 ${c.tops}、字級 ${q.size}`);
  assert.ok(q.size >= 0.6 * q.orig, `${q.size}／${q.orig}`);
});

test('規則 3：框內沒有空白的小對話框照舊在原文範圍裡縮', { skip: SKIP, timeout: 300000 }, async (t) => {
  const o = await load(t);
  if (!o) return;
  const q = drawn(o.by.tightL1);
  assert.equal(q.level, 1);
  assert.ok(q.size < q.orig);
  assert.equal(o.by.tightL1.outsideBubble, 0);
});

test('規則 3：字框幾乎和對話框一樣大時，框線與框外的四角不當成字的筆畫補進範圍——譯文不壓框線', { skip: SKIP, timeout: 300000 }, async (t) => {
  const o = await load(t);
  if (!o) return;
  drawn(o.by.snugBox);
  assert.equal(o.by.snugBox.outsideBubble, 0);
});

test('規則 3：相連的兩個對話框，兩塊譯文都用框內空白——各留在自己那半邊、不互疊', { skip: SKIP, timeout: 300000 }, async (t) => {
  const o = await load(t);
  if (!o) return;
  for (const c of [o.by.joined, o.by.joinedH]) {
    assert.equal(c.stats.drawn, 2);
    const [r, l] = [1, 2].map((id) => c.info.find((q) => q.id === id));
    assert.deepEqual([r.level, l.level], [2, 2]);
    assert.ok(l.rect[2] <= 290 && r.rect[0] >= 290, `${c.name} 中線 290：左 ${l.rect}、右 ${r.rect}`);
  }
});

test('規則 4：帶符號的拉丁字母（Tōkyō、Café）算同一個英文字，不拆成兩格；全形照一般字', { skip: SKIP, timeout: 300000 }, async (t) => {
  const o = await load(t);
  if (!o) return;
  assert.deepEqual(o.latin[0].filter((c) => /[a-z]/i.test(c[1])), [['rot', 'Tōkyō']]);
  assert.deepEqual(o.latin[1], [['ch', 'É']]);
  assert.deepEqual(o.latin[2], [['ch', '去'], ['rot', 'Café '], ['rot', 'Noël'], ['ch', '吧']]);
  assert.deepEqual(o.latin[3], [['ch', 'Ｏ'], ['ch', 'Ｋ'], ['ch', '吧']]);
});

test('規則 1／3：沒有對話框的框時字多縮小，原字六成內排得下就停在第一級（原文範圍）', { skip: SKIP, timeout: 300000 }, async (t) => {
  const o = await load(t);
  if (!o) return;
  const c = o.by.shrinkL1;
  const q = drawn(c);
  assert.ok(q.size < q.orig && q.size >= Math.ceil(0.6 * q.orig), `縮在六成內：${q.size}／${q.orig}`);
  assert.equal(q.level, 1, '第一級');
  assert.equal(c.outsideL1, 0, '不出原文範圍');
  assert.equal(c.stats.shrunk, 1);
});

test('規則 3：六成還放不下 → 改用框內空白處（第二級），字級回到比六成大；仍在對話框裡', { skip: SKIP, timeout: 300000 }, async (t) => {
  const o = await load(t);
  if (!o) return;
  const c = o.by.level2;
  const q = drawn(c);
  assert.equal(q.level, 2, '第二級');
  assert.ok(q.size > Math.ceil(0.6 * q.orig), `字級回到比六成大：${q.size}／${q.orig}`);
  assert.ok(c.outsideL1 > 0, '真的用到原文範圍外的空白');
  assert.equal(c.outsideBubble, 0);
  assert.equal(c.stats.level2, 1);
});

test('規則 3：小對話框第二級也不夠 → 再縮到六成以下（不低於 MIN_FONT）；真的不夠＝tooLong、一個像素都不寫', { skip: SKIP, timeout: 300000 }, async (t) => {
  const o = await load(t);
  if (!o) return;
  const q = drawn(o.by.minFont);
  assert.equal(q.level, 2);
  assert.ok(q.size < Math.ceil(0.6 * q.orig) && q.size >= o.minFont, `縮到六成以下、不低於 ${o.minFont}：${q.size}／${q.orig}`);
  assert.equal(o.by.minFont.outsideBubble, 0);
  const c = o.by.tooLong;
  assert.equal(c.stats.tooLong, 1);
  assert.equal(c.stats.missed, 1);
  assert.equal(c.stats.planned, 0);
  assert.equal(c.info.length, 0);
  assert.equal(c.changed, 0, 'tooLong 不寫任何像素');
  assert.deepEqual(c.report, [{ id: 1, status: 'tooLong' }]);
});

test('規則 2：直排保持直排、橫排保持橫排；目標語不是中日文時直排框改橫書', { skip: SKIP, timeout: 300000 }, async (t) => {
  const o = await load(t);
  if (!o) return;
  const v = drawn(o.by.keepV);
  assert.equal(v.mode, 'v');
  assert.ok(v.rect[3] - v.rect[1] > v.rect[2] - v.rect[0], `直排字塊瘦高：${v.rect}`);
  assert.equal(o.by.keepV.stats.vertical, 1);
  const h = drawn(o.by.keepH);
  assert.equal(h.mode, 'h');
  assert.ok(h.rect[2] - h.rect[0] > h.rect[3] - h.rect[1], `橫排字塊扁寬：${h.rect}`);
  assert.equal(o.by.keepH.stats.vertical, 0);
  const e = drawn(o.by.enH);
  assert.equal(e.mode, 'h', '英文目標語一律橫書');
  assert.ok(e.lines.length >= 2 && e.lines.join(' ').replace(/\s+/g, ' ') === 'Good morning, see you later', `英文照字換行：${JSON.stringify(e.lines)}`);
  assert.equal(o.by.enH.outsideBubble, 0);
});

test('規則 5：黑底白字畫淺色字（沒有新的深色像素）', { skip: SKIP, timeout: 300000 }, async (t) => {
  const o = await load(t);
  if (!o) return;
  const c = o.by.light;
  drawn(c);
  assert.ok(c.newLight > 300, `新的淺色筆畫：${c.newLight}`);
  assert.equal(c.newDark, 0, '沒有深色字');
});

test('規則 5：框外字在非單色底 → 反差色描邊（深字白邊、寬 ≥ 2），單色底不描邊；描邊也不出範圍', { skip: SKIP, timeout: 300000 }, async (t) => {
  const o = await load(t);
  if (!o) return;
  const a = o.by.freeTone;
  const qa = drawn(a);
  assert.ok(qa.stroke >= 2 && qa.stroke === Math.max(2, Math.round(qa.size / 8)), `描邊寬：${qa.stroke}（字級 ${qa.size}）`);
  assert.ok(a.newWhite > 200, `白色描邊：${a.newWhite}`);
  assert.ok(a.newDark > 200, `深色字：${a.newDark}`);
  assert.equal(a.outsideL2, 0, '描邊在框外字的範圍（box 四周 0.5 字）內');
  assert.equal(a.stats.stroked, 1);
  assert.equal(a.stats.free, 1);
  const b = o.by.freeSolid;
  const qb = drawn(b);
  assert.equal(qb.stroke, 0, '單色底不描邊');
  assert.equal(b.newWhite, 0, '沒有白邊');
  assert.equal(b.stats.stroked, 0);
});

test('規則 5：小字的黑描邊不粗（字級/12）；淺底上的藍字描白邊、金字與深底上的描黑邊', { skip: SKIP, timeout: 300000 }, async (t) => {
  const o = await load(t);
  if (!o) return;
  const w = drawn(o.by.whiteOnGray);
  assert.ok(w.stroke >= 1 && w.stroke <= Math.max(1, Math.round(w.size / 12)), `黑描邊寬：${w.stroke}（字級 ${w.size}）`);
  assert.ok(o.by.whiteOnGray.newDark > 100, '白字在灰底上還是黑邊');
  const p = drawn(o.by.blueOnPale);
  assert.ok(p.stroke >= 2, `白描邊：${p.stroke}`);
  assert.equal(o.by.blueOnPale.newDark, 0, '淺底上的藍字沒有黑邊');
  drawn(o.by.blueOnDark);
  assert.equal(o.by.blueOnDark.newWhite, 0, '深底上的藍字沒有白邊');
  const g = drawn(o.by.goldOnPale);
  assert.ok(g.stroke <= Math.max(1, Math.round(g.size / 12)) && o.by.goldOnPale.newDark > 100, '金字配白邊看不清：細黑邊');
});

test('規則 6：橫排多行——整塊長方形放不下時各行仍對齊（同一條中線或同一條左緣），不排成樓梯；對齊害字縮很多才錯開', { skip: SKIP, timeout: 300000 }, async (t) => {
  const o = await load(t);
  if (!o) return;
  const range = (v) => Math.max(...v) - Math.min(...v);
  const offOf = (c) => Math.min(range(c.spans.map((s) => (s[0] + s[1]) / 2)), range(c.spans.map((s) => s[0])));
  for (const [name, size] of [['rowsClear', 34], ['rowsBlocked', 34], ['rowsShrunk', 26]]) {
    const c = o.by[name];
    const q = drawn(c);
    assert.equal(q.mode, 'h');
    assert.ok(c.spans.length >= 2 && c.spans.length === q.lines.length, `${name} 行數：${JSON.stringify(c.spans)} ${JSON.stringify(q.lines)}`);
    const off = offOf(c);
    assert.ok(off <= 0.2 * q.size, `${name} 各行差 ${off}px（字級 ${q.size}）：${JSON.stringify(c.spans)}`);
    assert.ok(Math.abs(q.size - size) <= 1, `${name} 字級 ${q.size}，應該約 ${size}`);
  }
  // 對齊只排得下 22（原字 34 的六成五），錯開排得下 30：用錯開（plans/yakuru-webtoon.md）
  const q = drawn(o.by.rowsLoose);
  assert.ok(Math.abs(q.size - 30) <= 1, `錯開能大很多就錯開：字級 ${q.size}`);
  assert.ok(offOf(o.by.rowsLoose) > 0.2 * q.size, `這一例要真的走到錯開：${JSON.stringify(o.by.rowsLoose.spans)}`);
});

test('規則 4：直排的縱中橫——「12」「AB」各佔一格、打橫（整欄 3 格長；中間那格的墨跡寬 > 高）', { skip: SKIP, timeout: 300000 }, async (t) => {
  const o = await load(t);
  if (!o) return;
  for (const name of ['tcyDigits', 'tcyLetters']) {
    const c = o.by[name];
    const q = drawn(c);
    assert.equal(q.mode, 'v');
    assert.equal(q.lines.length, 1);
    assert.equal(q.rect[3] - q.rect[1], 3 * q.size, `${name} 三個字三格長：${q.rect}／${q.size}`);
    const m = c.col.mid;
    assert.ok(m.w > m.h && m.w <= q.size + 2, `${name} 中間那格打橫、不比一格寬：${JSON.stringify(m)}（字級 ${q.size}）`);
  }
  assert.deepEqual(o.claudeCells, [['ch', '第'], ['rot', 'AB'], ['ch', '話']]);
  assert.deepEqual(o.localCells, [['ch', '第'], ['tcy', 'AB'], ['ch', '話']]);
});

test('規則 4：長英文整段轉 90 度沿欄往下排（墨跡細長、比一格窄）；空白隔開的英文字保留字間空白', { skip: SKIP, timeout: 300000 }, async (t) => {
  const o = await load(t);
  if (!o) return;
  const w = o.by.rotWord;
  const q = drawn(w);
  assert.equal(q.mode, 'v');
  assert.ok(w.col.mid.h > 1.5 * q.size && w.col.mid.w < q.size, `Hello 轉向：${JSON.stringify(w.col.mid)}（字級 ${q.size}）`);
  const p = o.by.rotPhrase;
  const qp = drawn(p);
  assert.equal(qp.mode, 'v');
  assert.ok(qp.lines.join('').includes('Hello World'), `字間空白保留：${JSON.stringify(qp.lines)}`);
  assert.ok(p.col.mid.h > 3 * qp.size && p.col.mid.w < qp.size, `Hello World 轉向：${JSON.stringify(p.col.mid)}`);
  assert.ok(p.col.mid.gap >= Math.round(0.2 * qp.size), `兩個字之間有空白：${JSON.stringify(p.col.mid)}`);
});

test('規則 4：刪節號——「...」「。。。」「・・・」都畫成「…」（直排佔一格、三點一直行），「！ ？」之間的空白拿掉；數字的點、單一句號、英文不動', { skip: SKIP, timeout: 300000 }, async (t) => {
  const o = await load(t);
  if (!o) return;
  assert.deepEqual(o.tidy.map((x) => x[1]), ['我認為…', '這…', '可口的…！？', '啊……', '好……', '嗯…', '嗯…？', '3.5 公里。', '你好。我是', '真的！！！', '好 啊', '嗯…']);
  assert.equal(o.tidyEn, 'Well... ok');
  assert.equal(o.tidyH, '真的…！ ！', '橫排留著空白：拿掉就不能拆行');
  for (const d of ['V', 'H']) {
    const a = drawn(o.by[`dots${d}`]);
    const b = drawn(o.by[`dotsRef${d}`]);
    assert.deepEqual([a.mode, a.size, a.rect, a.lines], [b.mode, b.size, b.rect, b.lines], `${d}：和直接寫「…」畫得一樣`);
  }
  const v = drawn(o.by.dotsV);
  assert.equal(v.rect[3] - v.rect[1], 3 * v.size, `直排「好…啊」三格長：${v.rect}／${v.size}`);
  assert.deepEqual(v.lines, ['好︙啊']);
});

test('規則 5：對話框的底不是單色、和字色太近（深灰底黑字）→ 描白邊；淺灰底、淺底網點 → 不描', { skip: SKIP, timeout: 300000 }, async (t) => {
  const o = await load(t);
  if (!o) return;
  const a = drawn(o.by.dimBubble);
  assert.ok(a.stroke >= 2, `描邊：${a.stroke}`);
  assert.ok(o.by.dimBubble.newWhite > 200, `白邊：${o.by.dimBubble.newWhite}`);
  assert.equal(drawn(o.by.paleBubble).stroke, 0);
  assert.equal(drawn(o.by.dotBubble).stroke, 0, '網點看整體灰度，不是一顆顆黑點');
});

test('小對話框加了描邊就排不下：退回不描邊照畫；不描邊也放不下才算 tooLong', { skip: SKIP, timeout: 300000 }, async (t) => {
  const o = await load(t);
  if (!o) return;
  const c = drawn(o.by.tightDim);
  assert.equal(c.stroke, 0);
  assert.equal(o.by.tightDimLong.stats.tooLong, 1);
});

test('筆畫連到框線的手寫大字（probe.joined）：筆畫會被填掉，不當障礙——譯文至少原字八成大', { skip: SKIP, timeout: 300000 }, async (t) => {
  const o = await load(t);
  if (!o) return;
  const a = drawn(o.by.joinedRoom);
  assert.ok(a.size >= 0.8 * a.orig, `字級 ${a.size}／原 ${a.orig}`);
  assert.ok(drawn(o.by.joinedWall).size < a.size, '對照：沒標 joined 時照舊避開');
});

test('粗黑框的旁白（probe.inner）：譯文整塊在框線以內，對話框、框外字都一樣；沒給 inner 時照舊', { skip: SKIP, timeout: 300000 }, async (t) => {
  const o = await load(t);
  if (!o) return;
  for (const k of ['frameInBubble', 'frameInFree']) {
    drawn(o.by[k]);
    assert.equal(o.by[k].inFrame, true, `${k}：${JSON.stringify(o.by[k].info[0].rect)}`);
  }
  assert.equal(o.by.frameInNo.inFrame, false, '對照：這個案例不限制時會壓到框線');
});

test('原文擦不掉的塊（probe.missed）：不排、一個像素都不寫，算 unrenderable', { skip: SKIP, timeout: 300000 }, async (t) => {
  const o = await load(t);
  if (!o) return;
  const c = o.by.eraseMissed;
  assert.equal(c.stats.unrenderable, 1);
  assert.equal(c.stats.missed, 1);
  assert.equal(c.changed, 0);
});

test('規則 3：不畫到別塊的字區（同一個對話框裡的另一塊連 2px 外圈都不碰），也不畫出框', { skip: SKIP, timeout: 300000 }, async (t) => {
  const o = await load(t);
  if (!o) return;
  const c = o.by.guard;
  const q = drawn(c);
  assert.equal(q.level, 2, '譯文長到要用第二級');
  assert.equal(c.inOther, 0, '別塊字區（外擴 2px）改到的像素');
  assert.ok(c.otherSame);
  assert.equal(c.outsideBubble, 0);
});

test('規則 3：彩色漸層的多邊形旁白框（底不是單色）用第二級時也不畫到框外的淺色背景', { skip: SKIP, timeout: 300000 }, async (t) => {
  const o = await load(t);
  if (!o) return;
  const c = o.by.tintHex;
  const q = drawn(c);
  assert.equal(q.level, 2, '譯文長到要用第二級');
  assert.equal(c.outsideBubble, 0, '框外（含框邊往內 2px）改到的像素');
});

test('規則 3：網點底（不是單色）的窄對話框、字貼框線——短譯文放大與長譯文用第二級，譯文都不落在框線上、不出框', { skip: SKIP, timeout: 300000 }, async (t) => {
  const o = await load(t);
  if (!o) return;
  for (const name of ['toneFrame', 'toneFrameLong']) {
    const c = o.by[name];
    drawn(c);
    assert.ok(c.alphaPx > 300, `${name} 有畫出字：${c.alphaPx}`);
    assert.equal(c.alphaOnFrame, 0, `${name} 譯文落在框線上的像素`);
    assert.equal(c.alphaOutside, 0, `${name} 譯文落在框外的像素`);
  }
  assert.equal(o.by.toneFrameLong.info[0].level, 2, '長譯文用到第二級（框內空白處）');
});

test('規則 3：網點底、框線只有 1／2 px 的窄對話框（有／沒有 bubble、短／長譯文、黑底白框）——譯文與兩級範圍都不碰框線、不跨到框外', { skip: SKIP, timeout: 300000 }, async (t) => {
  const o = await load(t);
  if (!o) return;
  const names = ['thinInvert'];
  for (const th of [1, 2]) for (const b of ['Bub', 'NoBub']) for (const l of ['Short', 'Long']) names.push(`thin${th}${b}${l}`);
  for (const name of names) {
    const c = o.by[name];
    drawn(c);
    assert.ok(c.alphaPx > 300, `${name} 有畫出字：${c.alphaPx}`);
    assert.equal(c.alphaOnFrame, 0, `${name} 譯文落在框線上的像素`);
    assert.equal(c.alphaOutside, 0, `${name} 譯文落在框外的像素`);
    assert.equal(c.rangeBad, 0, `${name} 可排字範圍落在框線上與框外的像素`);
    assert.ok(c.rangePx > 3000, `${name} 框內仍有可排字範圍：${c.rangePx}`);
  }
});

test('規則 3：框外字旁邊幾 px 有輪廓線（單色底、網點底描邊）——譯文與描邊不蓋到線', { skip: SKIP, timeout: 300000 }, async (t) => {
  const o = await load(t);
  if (!o) return;
  for (const name of ['freeLine', 'freeLineTone']) {
    const c = o.by[name];
    drawn(c);
    assert.equal(c.alphaOnLine, 0, `${name} 蓋到線條的像素（線 ${c.linePx} px）`);
  }
  assert.ok(o.by.freeLineTone.info[0].stroke >= 2, '網點底有描邊');
});

test('規則 3：框外字在窄長方框裡、框外畫面很碎（避開畫面的做法放棄、走退路）——譯文、描邊與兩級範圍都停在 2／4 px 框線內', { skip: SKIP, timeout: 300000 }, async (t) => {
  const o = await load(t);
  if (!o) return;
  for (const name of ['freeFrame2', 'freeFrame4', 'freeFrameInvert', 'freeFrameDense']) {
    const c = o.by[name];
    assert.equal(c.gaveUp, true, `${name} 真的走到放棄避開的退路`);
    const q = drawn(c);
    assert.ok(q.stroke >= 2, `${name} 有描邊：${q.stroke}`);
    assert.ok(c.alphaPx > 300, `${name} 有畫出字：${c.alphaPx}`);
    assert.equal(c.alphaOnFrame, 0, `${name} 譯文與描邊落在框線上的像素`);
    assert.equal(c.alphaOutside, 0, `${name} 譯文與描邊落在框外的像素`);
    assert.equal(c.rangeBad, 0, `${name} 可排字範圍落在框線上與框外的像素`);
    assert.ok(c.l1InL2, `${name} 第二級包含第一級`);
  }
  for (const name of ['freeToneOnly', 'freeToneHalo']) {
    const n = o.by[name];
    assert.equal(n.gaveUp, true, `${name} 真的走到放棄避開的退路`);
    drawn(n);
    assert.equal(n.rangePx, n.fallbackPx, `${name} 範圍沒被扣`);
  }
});

test('規則 1：字級估得很大（雜訊頁、字級 705）時 plan 在 3 秒內（框內、框外各一次）', { skip: SKIP, timeout: 300000 }, async (t) => {
  const o = await load(t);
  if (!o) return;
  const c = o.by.huge;
  for (const k of ['bubble', 'free']) {
    assert.ok(c.ms[k] < 3000, `${k}：${c.ms[k]} ms`);
    assert.equal(c[`planned_${k}`], 1, `${k} 排得下`);
  }
});

test('對不上的 id、skip 的塊、譯文看不見的字：不排、記進 stats', { skip: SKIP, timeout: 300000 }, async (t) => {
  const o = await load(t);
  if (!o) return;
  const c = o.by.misc;
  assert.equal(c.stats.items, 3);
  assert.equal(c.stats.unrenderable, 1);
  assert.equal(c.stats.unmatched, 2);
  assert.equal(c.stats.missed, 3);
  assert.equal(c.stats.drawn, 0);
  assert.equal(c.changed, 0);
});
