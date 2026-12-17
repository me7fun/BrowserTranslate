#!/usr/bin/env node
// 讀字並排頁（P3-3）：給使用者逐塊對照四個讀字模型讀到的字。開發用，不進產品路徑。
//
//   node yakuru/tools/manga-ocr-models/page_p33.js --set <樣本根>\p33-root [--out p33-read]
//        [--cols "名稱=run,名稱=run,…"] [--only <set>] [--py <python.exe>] [--no-images]
//
// 算分照 analyze.js（require 它的 analyze()，它再用 manga-compare 的 score.js；兩支都不改）：
// 每一列＝一個讀字計分群組（＝一塊該翻的字；不計群組不列），各模型欄是那群讀到的字和參考原文的逐字比對。
// 輸出 <樣本根>\out\<out>\：index.html、pages\*.jpg（整頁縮圖，畫參考框與列編號）、crops\*.jpg（每塊字的裁圖）、
// _job.json（給 page_p33_crops.py 的工作檔）、_manifest.json（這次寫了哪些檔；重跑時只刪清單上的）、.p33-read-page（標記檔）。
// 裁圖由 page_p33_crops.py（Pillow）做：預設用 --py 的 Python 呼叫；--no-images 只寫 HTML 與工作檔（之後自己跑 Python）。
// 頁面是單一靜態 HTML，圖用相對路徑，不連網；所有來自樣本的文字都經 esc() 跳脫。
//
// --ab "名稱=run,名稱=run"：兩模型對照頁（給要在兩個模型之間選一個的人）。只列兩個模型讀到的字（正規化後）不一樣的塊，
// 每列：圖上的字 → 參考原文 → 模型甲 → 模型乙 → 誰對（對＝和參考原文完全相同；找字沒框到／框互相套疊＝不算）。
// 裁圖不另存，直接引用 out\<--img-from>\crops\（預設 p33-read；先產那頁，產生時逐張核對範圍相同）；
// 縮圖另畫（只畫列出的塊、顏色照誰對）。列編號和四個模型那頁同一塊相同。預設 --out p33-read-ab。
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const S = require('../manga-compare/score');
const AN = require('./analyze');

const NAME_RE = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
const MARKER = '.p33-read-page';
const DEFAULT_COLS = 'manga-ocr=p33-mangaocr-best,PaddleOCR-VL=p33-paddlevl-best,RapidOCR=p33-rapidocr-best,mit48px（授權不能放進產品，只當對照）=p33-mit48px-best';
// 一塊字用到的框裡，小框面積有這個比例以上落在另一個框裡＝互相套疊（同一段字會被讀兩次）
const NEST_FRAC = 0.5;
// 兩模型對照頁、修正對照頁的預設輸出資料夾名（四個模型那頁頁首的連結用）
const AB_OUT = 'p33-read-ab'; const REFFIX_OUT = 'p33-reffix'; const DEFAULT_IMG_FROM = 'p33-read';
const DEFAULT_PY ='C:\\Work\\SideProject\\yakuru-image-samples\\manga-local-venv\\Scripts\\python.exe';

// 裁圖：參考框四周多留 15%（另有下限，直排長條左右不會只留幾 px）
const PAD_FRAC = 0.15;
// 一個框比參考框大很多時不整個裁進來（裁圖面積上限＝參考範圍的幾倍；超過就只裁參考範圍，藍框畫到邊）
const GROW_MAX = 2.5;
// 裁圖顯示尺寸（CSS px）：高上限 220、寬上限 280；直排長條寬至少 90（高可放到 440）；最多放大 2.5 倍
const DISP_H = 220; const DISP_W = 280; const STRIP_W = 90; const STRIP_H = 440; const UPSCALE = 2.5;
// 存檔解析度＝顯示的 2 倍（手機高解析螢幕），不超過原圖
const STORE_X = 2;
// 縮圖：存 720 寬、顯示 360
const THUMB_W = 720; const THUMB_DISP = 360;
const COLOR_BAD = '#d92020'; const COLOR_OK = '#178a3a';

const USAGE = `用法：
  node page_p33.js --set <樣本根>\\p33-root [--out p33-read] [--cols "名稱=run,…"] [--only <set>] [--py <python.exe>] [--no-images]
  兩模型對照頁（只列兩個讀得不一樣的塊；裁圖引用 --img-from 那頁的，要先產那頁）：
  node page_p33.js --set <樣本根>\\p33-root --ab "名稱=run,名稱=run" [--out p33-read-ab] [--img-from p33-read] [--only <set>] [--py <python.exe>] [--no-images]`;

class UsageError extends Error {}

function parseArgs(argv) {
  const o = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--no-images') { o.noImages = true; continue; }
    const m = /^--(set|out|cols|only|py|ab|img-from)$/.exec(a);
    if (!m) throw new UsageError(`不認得的參數：${a}`);
    if (i + 1 >= argv.length) throw new UsageError(`${a} 要給值`);
    o[m[1]] = argv[++i];
  }
  return o;
}

function parseCols(s) {
  const cols = s.split(',').map((x) => x.trim()).filter(Boolean).map((x) => {
    const k = x.lastIndexOf('=');
    if (k <= 0 || k === x.length - 1) throw new UsageError(`--cols 每項要寫成「名稱=run」：${x}`);
    const name = x.slice(0, k).trim(); const run = x.slice(k + 1).trim();
    if (!NAME_RE.test(run)) throw new UsageError(`run 名稱只能用英數字與 . _ -：${run}`);
    return { name, run };
  });
  if (!cols.length) throw new UsageError('--cols 是空的');
  if (new Set(cols.map((c) => c.run)).size !== cols.length) throw new UsageError('--cols 的 run 有重複');
  return cols;
}

const readJson = (f) => JSON.parse(fs.readFileSync(f, 'utf8').replace(/^\uFEFF/, ''));
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pct = (x) => (typeof x === 'number' && Number.isFinite(x) ? `${(x * 100).toFixed(1)}%` : '—');

// ---------- 形近字 ----------
// 讀錯成「長得幾乎一樣的字」時，紅字上的小字和紅字看起來一樣，所以另外用一行字說差在哪。
// 假名：拆成 文字（平／片假名）、大小（小的 ぁ／大的 あ）、點（濁點／半濁點／沒有點），基本字相同就算形近；
// 平假名↔片假名只限長得像的（HK_SIMILAR，以平假名的基本字記；へ 也涵蓋 べ／ぺ）。
// 其他（片假名↔漢字、符號）用 LOOK_GROUPS：同一組裡的字互為形近，後面是那個字的說明（空字串＝不寫說明，只寫「原本是」）。
const SMALL_KANA = { ぁ: 'あ', ぃ: 'い', ぅ: 'う', ぇ: 'え', ぉ: 'お', っ: 'つ', ゃ: 'や', ゅ: 'ゆ', ょ: 'よ', ゎ: 'わ', ゕ: 'か', ゖ: 'け' };
const HK_SIMILAR = new Set(['へ', 'り', 'か', 'き', 'や', 'も', 'せ']);
const LOOK_GROUPS = [
  [['ト', '片假名'], ['卜', '漢字']],
  [['ロ', '片假名'], ['口', '漢字'], ['□', '方框符號']],
  [['カ', '片假名'], ['力', '漢字']],
  [['エ', '片假名'], ['工', '漢字']],
  [['タ', '片假名'], ['夕', '漢字']],
  [['ニ', '片假名'], ['二', '漢字']],
  [['ハ', '片假名'], ['八', '漢字']],
  [['オ', '片假名'], ['才', '漢字']],
  [['ヌ', '片假名'], ['又', '漢字']],
  [['チ', '片假名'], ['千', '漢字']],
  [['ー', '長音符號'], ['一', '漢字'], ['—', '破折號'], ['―', '橫線'], ['－', '減號'], ['-', '減號']],
  [['し', '平假名'], ['レ', '片假名']],
  [['〜', '波浪號'], ['〰', '波浪線'], ['～', '波浪號']],
  [['『', '雙括號'], ['「', '單括號']],
  [['』', '雙括號'], ['」', '單括號']],
  [['〝', '日式引號'], ['〟', '日式引號'], ['”', '西式引號'], ['“', '西式引號'], ['"', '西式引號']],
];
const LOOK_DESC = new Map(); // 字 → { g: 組號, d: 說明 }
LOOK_GROUPS.forEach((grp, gi) => { for (const [c, d] of grp) LOOK_DESC.set(c, { g: gi, d }); });

// 假名拆解：回 { base（大的平假名、沒有點）, script: 'h'|'k', small, mark: ''|'daku'|'handaku' }，不是假名回 null
function kanaInfo(c) {
  const d = c.normalize('NFD');
  const b = d.codePointAt(0);
  const rest = d.slice(String.fromCodePoint(b).length);
  let mark = '';
  if (rest === '\u3099') mark = 'daku'; else if (rest === '\u309A') mark = 'handaku'; else if (rest !== '') return null;
  let script; let h;
  if (b >= 0x3041 && b <= 0x3096) { script = 'h'; h = String.fromCodePoint(b); } else if (b >= 0x30A1 && b <= 0x30F6) { script = 'k'; h = String.fromCodePoint(b - 0x60); } else return null;
  const small = Object.prototype.hasOwnProperty.call(SMALL_KANA, h);
  return { base: small ? SMALL_KANA[h] : h, script, small, mark };
}

// ref（參考的字）被讀成 got：形近就回 { got, ref, gotDesc, refDesc }（說明可能是空字串），不形近回 null
const lookCache = new Map();
function lookalike(ref, got) {
  if (ref === got) return null;
  const key = `${ref}\u0000${got}`;
  if (lookCache.has(key)) return lookCache.get(key);
  let res = null;
  const a = kanaInfo(ref); const b = kanaInfo(got);
  if (a && b && a.base === b.base && (a.script === b.script || HK_SIMILAR.has(a.base))) {
    const words = (x) => {
      const w = [];
      if (a.script !== b.script) w.push(x.script === 'h' ? '平假名' : '片假名');
      if (a.small !== b.small) w.push(x.small ? '小的' : '大的');
      if (a.mark !== b.mark) w.push(x.mark === 'daku' ? '濁點（゛）' : x.mark === 'handaku' ? '半濁點（゜）' : '沒有點的');
      return w.join('、');
    };
    res = { got, ref, gotDesc: words(b), refDesc: words(a) };
  } else {
    const x = LOOK_DESC.get(ref); const y = LOOK_DESC.get(got);
    if (x && y && x.g === y.g) res = x.d && y.d && x.d !== y.d ? { got, ref, gotDesc: y.d, refDesc: x.d } : { got, ref, gotDesc: '', refDesc: '' };
  }
  lookCache.set(key, res);
  return res;
}

// 一個形近替換的說明（HTML）：「[卜] 是漢字，原本是片假名 [ト]」；字用小方框框起來（括號、引號這種字也看得清楚）
function lookNoteHtml(L) {
  const q = (c) => `<span class="q jp">${esc(c)}</span>`;
  // 前後兩半各自成一段（inline-block），欄窄時在兩半之間換行，不把「原本是…」拆開
  const nb = (s) => `<span class="nb">${s}</span>`;
  return L.gotDesc ? `${nb(`${q(L.got)} 是${esc(L.gotDesc)}，`)}${nb(`原本是${esc(L.refDesc)} ${q(L.ref)}`)}` : `${nb(q(L.got))} ${nb(`原本是 ${q(L.ref)}`)}`;
}

// 一格裡所有形近替換的說明（同樣的只寫一次，照出現順序）
function lookNotes(ops) {
  const seen = new Set(); const out = [];
  for (const o of ops) {
    if (o.op !== 'sub') continue;
    const L = lookalike(o.ref, o.got);
    if (!L) continue;
    const h = lookNoteHtml(L);
    if (!seen.has(h)) { seen.add(h); out.push(h); }
  }
  return out;
}

// ---------- 逐字比對 ----------
// 參考 vs 讀到（都已正規化）的對齊：回 [{op:'eq'|'sub'|'ins'|'del', ref?, got?}]，照讀到的字的順序。
// sub＝讀錯（換成別的字）、ins＝多讀出來的字、del＝漏掉的字（參考有、讀到沒有）。三種合計＝編輯距離（和 score.js 的 editDistance 相同）。
// 距離相同的對齊有好幾種時，選「相同的字最多」的那一種（例：參考「ば〜〜か!!!」、讀到「ばく〜〜か」→ 多讀「く」、漏讀「!!!」，
// 不會把「ば」標成讀錯）；相同字數也一樣時，選「讀錯的那一對是形近字（lookalike）」最多的那一種
// （例：參考「ば〜〜か!!!」、讀到「ぱ〜か!!」→ ば讀成ぱ、漏〜、漏!，不標成漏ば＋〜讀成ぱ）；
// 再相同時回溯先後是斜走 → 多讀 → 漏讀。只改哪幾個字被標，不改距離。
function align(ref, got) {
  const s = Array.from(ref); const t = Array.from(got);
  const grid = () => Array.from({ length: s.length + 1 }, () => new Array(t.length + 1).fill(0));
  const D = grid();
  const M = grid(); // 距離最小的對齊裡，相同字最多幾個
  const L = grid(); // 再其次，形近的讀錯最多幾個
  for (let i = 0; i <= s.length; i++) D[i][0] = i;
  for (let j = 0; j <= t.length; j++) D[0][j] = j;
  const lk = (i, j) => (s[i - 1] !== t[j - 1] && lookalike(s[i - 1], t[j - 1]) ? 1 : 0);
  const better = (c, b) => c[0] < b[0] || (c[0] === b[0] && (c[1] > b[1] || (c[1] === b[1] && c[2] > b[2])));
  for (let i = 1; i <= s.length; i++) {
    for (let j = 1; j <= t.length; j++) {
      const same = s[i - 1] === t[j - 1];
      const cand = [
        [D[i - 1][j - 1] + (same ? 0 : 1), M[i - 1][j - 1] + (same ? 1 : 0), L[i - 1][j - 1] + lk(i, j)],
        [D[i][j - 1] + 1, M[i][j - 1], L[i][j - 1]],
        [D[i - 1][j] + 1, M[i - 1][j], L[i - 1][j]],
      ];
      let best = cand[0];
      for (const c of cand) if (better(c, best)) best = c;
      D[i][j] = best[0]; M[i][j] = best[1]; L[i][j] = best[2];
    }
  }
  const ops = [];
  let i = s.length; let j = t.length;
  while (i > 0 || j > 0) {
    const same = i > 0 && j > 0 && s[i - 1] === t[j - 1];
    if (i > 0 && j > 0 && D[i][j] === D[i - 1][j - 1] + (same ? 0 : 1) && M[i][j] === M[i - 1][j - 1] + (same ? 1 : 0) && L[i][j] === L[i - 1][j - 1] + lk(i, j)) {
      ops.push(same ? { op: 'eq', got: t[j - 1] } : { op: 'sub', ref: s[i - 1], got: t[j - 1] });
      i--; j--;
    } else if (j > 0 && D[i][j] === D[i][j - 1] + 1 && M[i][j] === M[i][j - 1] && L[i][j] === L[i][j - 1]) {
      ops.push({ op: 'ins', got: t[j - 1] }); j--;
    } else if (i > 0 && D[i][j] === D[i - 1][j] + 1 && M[i][j] === M[i - 1][j] && L[i][j] === L[i - 1][j]) {
      ops.push({ op: 'del', ref: s[i - 1] }); i--;
    } else {
      throw new Error(`對齊回溯失敗（${ref} / ${got}）`);
    }
  }
  ops.reverse();
  return { ops, dist: D[s.length][t.length] };
}

// 標示：相同＝原字；多讀＝淡紅底紅字；讀錯＝淡紅底紅字、上面用 <ruby> 小字標「應為」的字（逐字，對得齊）；
// （不靠底線：讀錯的字本身是「_」時底線會和它疊在一起）
// 漏讀＝淡紅底虛線框的小方塊，前面一個小「漏」字。連續的多讀、漏讀各併成一塊。形近字另見 lookNotes。
function renderOps(ops) {
  const out = [];
  let k = 0;
  while (k < ops.length) {
    const op = ops[k].op;
    let e = k;
    while (e < ops.length && ops[e].op === op) e++;
    const seg = ops.slice(k, e);
    if (op === 'eq') out.push(esc(seg.map((x) => x.got).join('')));
    else if (op === 'del') {
      const t = seg.map((x) => x.ref).join('');
      out.push(`<span class="miss" title="漏掉的字：${esc(t)}"><span class="mk">漏</span>${esc(t)}</span>`);
    } else if (op === 'ins') out.push(`<span class="wr" title="多讀出來的字">${esc(seg.map((x) => x.got).join(''))}</span>`);
    else out.push(seg.map((x) => `<ruby class="sb" title="應為「${esc(x.ref)}」"><span class="wr">${esc(x.got)}</span><rt>${esc(x.ref)}</rt></ruby>`).join(''));
    k = e;
  }
  return out.join('');
}

// 一塊字用到的框之間誰包誰：回 { inside: [[外框索引…]…], contains: [[內框索引…]…] }，沒有套疊回 null。
// 兩框中面積小的那個有 NEST_FRAC 以上落在大的裡面＝大框包小框（面積相同時，前面的算小框）。
function nesting(boxes) {
  const inside = boxes.map(() => []); const contains = boxes.map(() => []);
  let any = false;
  for (let a = 0; a < boxes.length; a++) {
    for (let b = 0; b < boxes.length; b++) {
      if (a === b) continue;
      const sa = boxArea(boxes[a]); const sb = boxArea(boxes[b]);
      if (sa > sb || (sa === sb && a > b) || sa <= 0) continue;
      const x = interBox(boxes[a], boxes[b]);
      if (x && boxArea(x) / sa >= NEST_FRAC) { inside[a].push(b); contains[b].push(a); any = true; }
    }
  }
  return any ? { inside, contains } : null;
}

// ---------- 裁圖範圍 ----------
const unionBox = (bs) => [Math.min(...bs.map((b) => b[0])), Math.min(...bs.map((b) => b[1])), Math.max(...bs.map((b) => b[2])), Math.max(...bs.map((b) => b[3]))];
const boxArea = (b) => Math.max(0, b[2] - b[0]) * Math.max(0, b[3] - b[1]);
function interBox(a, b) {
  const r = [Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.min(a[2], b[2]), Math.min(a[3], b[3])];
  return r[2] > r[0] && r[3] > r[1] ? r : null;
}
// 四周多留：寬方向 max(15% 寬, 6% 高, 8 px)，高方向同理；取整往外、夾在圖內
function expand(b, W, H) {
  const w = b[2] - b[0]; const h = b[3] - b[1];
  const mx = Math.max(PAD_FRAC * w, 0.06 * h, 8); const my = Math.max(PAD_FRAC * h, 0.06 * w, 8);
  return [Math.max(0, Math.floor(b[0] - mx)), Math.max(0, Math.floor(b[1] - my)), Math.min(W, Math.ceil(b[2] + mx)), Math.min(H, Math.ceil(b[3] + my))];
}
// 顯示與存檔尺寸
function sizes(region) {
  const w = region[2] - region[0]; const h = region[3] - region[1];
  let s = DISP_H / h;
  if (w * s > DISP_W) s = DISP_W / w;
  if (w * s < STRIP_W) s = Math.max(s, Math.min(STRIP_W / w, STRIP_H / h, DISP_W / w));
  s = Math.min(s, UPSCALE);
  const store = Math.min(1, STORE_X * s);
  return {
    dw: Math.max(1, Math.round(w * s)), dh: Math.max(1, Math.round(h * s)),
    sw: Math.max(1, Math.round(w * store)), sh: Math.max(1, Math.round(h * store)),
  };
}

// 一個群組的裁圖：沒框到＝參考範圍一張；一個框＝參考與框的聯集一張（框大太多就只裁參考範圍）；兩個以上的框＝每個框一張
function cropsFor(refBoxes, detBoxes, W, H) {
  const R = unionBox(refBoxes);
  const ER = expand(R, W, H);
  if (!detBoxes.length) return [{ region: ER, outlines: [], label: '找字沒框到' }];
  if (detBoxes.length === 1) {
    const EU = expand(unionBox([R, detBoxes[0]]), W, H);
    return [{ region: boxArea(EU) <= GROW_MAX * boxArea(ER) ? EU : ER, outlines: [detBoxes[0]], label: '' }];
  }
  return detBoxes.map((d, k) => {
    let reg = expand(d, W, H);
    if (boxArea(reg) > GROW_MAX * boxArea(ER)) {
      const x = interBox(d, ER);
      reg = x ? expand(x, W, H) : ER;
    }
    return { region: reg, outlines: [d], label: `框${k + 1}` };
  });
}

// ---------- 輸出資料夾 ----------
function prepareOut(dir) {
  if (fs.existsSync(dir)) {
    const st = fs.lstatSync(dir);
    if (!st.isDirectory()) throw new Error(`${dir} 不是資料夾`);
    const entries = fs.readdirSync(dir);
    if (entries.length && !entries.includes(MARKER)) throw new Error(`${dir} 已有東西但不是這支產的（沒有 ${MARKER}），不覆寫`);
    const mf = path.join(dir, '_manifest.json');
    if (fs.existsSync(mf)) {
      const m = readJson(mf);
      for (const rel of m.files || []) {
        if (typeof rel !== 'string' || !/^(pages|crops)\/[A-Za-z0-9._-]+\.jpg$|^(index\.html|_job\.json)$/.test(rel)) continue;
        const f = path.join(dir, ...rel.split('/'));
        if (fs.existsSync(f) && fs.lstatSync(f).isFile()) fs.unlinkSync(f);
      }
    }
  }
  fs.mkdirSync(path.join(dir, 'pages'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'crops'), { recursive: true });
  fs.writeFileSync(path.join(dir, MARKER), 'page_p33.js 的輸出資料夾（重跑會刪 _manifest.json 列的檔再重寫）\n', 'utf8');
}

const safeName = (s) => String(s).replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 60);

// ---------- 列編號（三頁共用） ----------
// 每頁照第一欄 run 的計分群組順序編 1、2、3…（analyze 的 groups 已排掉不計分的群組：參考原文是 null、不用翻的字，這些不佔編號）。
// 四個模型那頁、兩模型對照頁（--ab）、修正對照頁（page_reffix.js 經 rowIndex）都用這一支，所以同一塊字在三頁是同一個「#N」。
// 回 Map：頁 id → [{ no, g }]（g＝analyze 的群組）
function numberRows(groups) {
  const byPage = new Map();
  for (const g of groups) {
    if (!byPage.has(g.page)) byPage.set(g.page, []);
    const list = byPage.get(g.page);
    list.push({ no: list.length + 1, g });
  }
  return byPage;
}

// 給別的頁查列編號：root＝算分用的樣本根（ROOT\p33-root）、run＝第一欄的 run（預設＝DEFAULT_COLS 第一欄，和四個模型那頁、兩模型頁相同）。
// 回 { run, idx: Map('頁#參考塊id' → { no, refIds }), warnings }；不在 idx 裡＝那兩頁不列這一塊。
function rowIndex(root, run, only) {
  const r = run || parseCols(DEFAULT_COLS)[0].run;
  const A = AN.analyze(root, [r], only);
  const idx = new Map();
  for (const [page, list] of numberRows(A.res[r].groups)) {
    for (const { no, g } of list) for (const id of g.refIds) idx.set(`${page}#${id}`, { no, refIds: g.refIds.map(String) });
  }
  return { run: r, idx, warnings: A.warnings };
}

// ---------- 主流程：資料 ----------
function build(root, cols, only) {
  const runNames = cols.map((c) => c.run);
  const A = AN.analyze(root, runNames, only);
  const refs = {};
  for (const p of A.pages) {
    const f = path.join(root, 'ref', `${p.id}.json`);
    refs[p.id] = fs.existsSync(f) ? readJson(f) : null;
  }
  // 框：每個 run 自己的結果檔（各 run 吃同一份輸入框，群組結構相同；不同時記注意）
  const runDocs = {};
  for (const n of runNames) {
    runDocs[n] = {};
    for (const p of A.pages) {
      const f = path.join(root, 'runs', n, `${p.id}.json`);
      try { runDocs[n][p.id] = fs.existsSync(f) ? readJson(f) : null; } catch { runDocs[n][p.id] = null; }
    }
  }
  const notes = [...A.warnings];
  const key = (g) => `${g.page}|${g.refIds.map(String).join(',')}`;
  const byRun = runNames.map((n) => new Map(A.res[n].groups.map((g) => [key(g), g])));
  const base = A.res[runNames[0]].groups;
  for (let c = 1; c < runNames.length; c++) {
    const extra = A.res[runNames[c]].groups.filter((g) => !byRun[0].has(key(g)));
    if (extra.length) notes.push(`${runNames[c]} 有 ${extra.length} 個分組和 ${runNames[0]} 不同（例：${extra[0].page} 參考塊 ${extra[0].refIds.join('、')}），那幾格顯示「分組不同」`);
  }
  const pages = []; const emptyPages = [];
  const numbered = numberRows(base);
  for (const p of A.pages) {
    const ref = refs[p.id];
    const gs = numbered.get(p.id) || [];
    if (!ref || !gs.length) { emptyPages.push(p.id); continue; }
    const refById = new Map(ref.blocks.map((b) => [String(b.id), b]));
    const firstDoc = runDocs[runNames[0]][p.id];
    const detById = new Map(S.runBlocks(firstDoc).map((b) => [String(b.id), b]));
    const rows = gs.map(({ no, g }) => {
      const k = key(g);
      const cells = runNames.map((n, c) => {
        const rg = byRun[c].get(k);
        if (!rg) return { diffGroup: true };
        if (rg.missing) return { missing: true, dist: rg.dist };
        const al = align(rg.ref, rg.got);
        if (al.dist !== rg.dist) throw new Error(`比對字數對不上（${p.id} ${g.refIds}，${n}）：${al.dist} ≠ ${rg.dist}`);
        return { dist: rg.dist, got: rg.got, html: renderOps(al.ops), looks: lookNotes(al.ops), empty: rg.got === '' };
      });
      // 框的一致性：各 run 這一群的框 id 與座標
      for (let c = 1; c < runNames.length; c++) {
        const rg = byRun[c].get(k);
        if (!rg) continue;
        if (rg.detIds.map(String).join(',') !== g.detIds.map(String).join(',')) notes.push(`${p.id} 參考塊 ${g.refIds.join('、')}：${runNames[c]} 的框 ${rg.detIds.join('、')} 和 ${runNames[0]} 的 ${g.detIds.join('、')} 不同（裁圖照 ${runNames[0]}）`);
      }
      const refBoxes = g.refIds.map((id) => refById.get(String(id)).box.map(Number));
      const detBoxes = g.detIds.map((id) => detById.get(String(id))).filter(Boolean).map((b) => b.box.map(Number));
      if (detBoxes.length !== g.detIds.length) notes.push(`${p.id} 參考塊 ${g.refIds.join('、')}：${runNames[0]} 結果檔裡找不到框 ${g.detIds.filter((id) => !detById.has(String(id))).join('、')}`);
      return { no, g, cells, refBoxes, detBoxes, nest: nesting(detBoxes), anyBad: cells.some((x) => !x.diffGroup && x.dist > 0) };
    });
    pages.push({ p, ref, rows });
  }
  const skippedGroups = A.res[runNames[0]].skippedGroups;
  const translatedPages = A.pages.filter((p) => Array.isArray(p.tags) && p.tags.includes('translated-source')).map((p) => p.id);
  return { A, pages, notes, skippedGroups, emptyPages, translatedPages };
}

// ---------- 圖檔工作 ----------
function planImages(root, data) {
  const job = { version: 1, quality: 85, thumbQuality: 80, pages: [] };
  data.pages.forEach((P, pi) => {
    const { p } = P;
    const W = Number(p.w); const H = Number(p.h);
    const stem = `${String(pi + 1).padStart(2, '0')}-${safeName(p.id)}`;
    const tw = Math.min(THUMB_W, W); const th = Math.round(H * tw / W);
    P.thumb = { out: `pages/${stem}.jpg`, w: tw, h: th, dispW: Math.min(THUMB_DISP, tw), dispH: Math.round(Math.min(THUMB_DISP, tw) * H / W) };
    const boxes = [];
    for (const r of P.rows) {
      for (const b of r.refBoxes) boxes.push({ box: b, label: String(r.no), color: r.anyBad ? COLOR_BAD : COLOR_OK });
    }
    const crops = [];
    for (const r of P.rows) {
      r.crops = cropsFor(r.refBoxes, r.detBoxes, W, H).map((c, k) => {
        const sz = sizes(c.region);
        const out = `crops/${stem}-${String(r.no).padStart(2, '0')}-${k + 1}.jpg`;
        crops.push({ out, region: c.region, w: sz.sw, h: sz.sh, outlines: c.outlines });
        // 套疊：兩個以上的框時每張裁圖＝一個框（k 對到 detBoxes 的索引），標出誰包誰
        let label = c.label;
        if (r.nest && r.detBoxes.length > 1) {
          const nm = (xs) => xs.map((x) => `框${x + 1}`).join('、');
          const extra = [r.nest.contains[k].length ? `包住${nm(r.nest.contains[k])}` : '', r.nest.inside[k].length ? `在${nm(r.nest.inside[k])}裡` : ''].filter(Boolean).join('；');
          if (extra) label = `${label}（${extra}）`;
        }
        return { ...c, label, nested: label !== c.label, ...sz, out };
      });
    }
    job.pages.push({
      id: p.id, src: path.resolve(root, ...String(p.file).split('/')), w: W, h: H,
      thumb: { out: P.thumb.out, w: tw, h: th, font: Math.round(13 * tw / P.thumb.dispW), boxes },
      crops,
    });
  });
  return job;
}

// ---------- HTML ----------
const CSS = `
:root{--bg:#fff;--fg:#1d1d1f;--mut:#62626a;--line:#d4d4da;--card:#f5f5f7;--th:#ececf0;--ok:#178a3a;--okbg:#e9f7ee;--bad:#d01c1c;--missbg:#ffdede;--missbd:#d01c1c;--blue:#1e6fff;--hi:#fff4d6;--hibd:#c98a00;--wrbg:#ffe0e0;--qbg:#fff;--qbd:#b8b8c2}
@media (prefers-color-scheme:dark){:root{--bg:#16171a;--fg:#e8e8ec;--mut:#a0a0a8;--line:#3a3b42;--card:#202127;--th:#2a2b31;--ok:#4fd17a;--okbg:#17301f;--bad:#ff6464;--missbg:#5a1f24;--missbd:#ff7a7a;--blue:#5b9bff;--hi:#3a3220;--hibd:#e0a830;--wrbg:#4a1c22;--qbg:#26272d;--qbd:#5a5b64}}
*{box-sizing:border-box}
html{-webkit-text-size-adjust:100%}
body{margin:0;padding:12px 16px 48px;background:var(--bg);color:var(--fg);font:15px/1.6 system-ui,-apple-system,"Segoe UI","Noto Sans TC","Microsoft JhengHei",sans-serif;overflow-x:hidden}
h1{font-size:20px;margin:4px 0 8px;line-height:1.35}
h2{font-size:17px;margin:0 0 6px}
p{margin:6px 0}
.intro{max-width:52em}
.intro ul{margin:4px 0;padding-left:1.3em}
.intro li{margin:3px 0}
.lg{display:inline-block;padding:0 3px;border-radius:3px}
.jp{font-family:"Noto Sans JP","Yu Gothic UI","Yu Gothic","Meiryo","Hiragino Sans",system-ui,sans-serif}
.wr{color:var(--bad);font-weight:700;background:var(--wrbg);border-radius:3px;padding:0 2px;margin:0 1px}
.lks{margin-top:4px}
.nb{display:inline-block}
.intro code{white-space:nowrap}
.lk{font-size:12.5px;line-height:1.5;color:var(--mut);font-family:system-ui,-apple-system,"Segoe UI","Noto Sans TC","Microsoft JhengHei",sans-serif;font-weight:400;margin:2px 0}
.q{display:inline-block;min-width:1.4em;text-align:center;font-size:15px;line-height:1.3;color:var(--fg);background:var(--qbg);border:1px solid var(--qbd);border-radius:4px;padding:0 3px;margin:0 1px;font-weight:400}
ruby.sb{ruby-position:over}
ruby.sb rt{font-size:10.5px;line-height:1;font-weight:400;color:var(--fg);text-align:center}
.miss{display:inline-block;max-width:100%;background:var(--missbg);border:1.5px dashed var(--missbd);border-radius:4px;padding:0 4px;margin:0 2px;line-height:1.45;color:var(--fg);font-weight:700}
.miss .mk{font-size:11px;font-weight:700;color:var(--missbd);margin-right:3px;vertical-align:2px;font-family:system-ui,"Noto Sans TC","Microsoft JhengHei",sans-serif}
.warn{border:2px solid var(--bad);border-radius:6px;padding:6px 10px;margin:8px 0;font-weight:600}
.tw{overflow-x:auto;max-width:100%;margin:6px 0}
table.sum{border-collapse:separate;border-spacing:0;font-size:14px}
table.sum th,table.sum td{border:1px solid var(--line);border-width:0 1px 1px 0;padding:4px 8px;white-space:nowrap;text-align:right}
table.sum tr:first-child th{border-top-width:1px}
table.sum th:first-child,table.sum td:first-child{border-left-width:1px;text-align:left;position:sticky;left:0;z-index:1;background:var(--bg)}
table.sum th{background:var(--th);font-weight:600;text-align:center}
table.sum th:first-child{background:var(--th)}
table.sum th small{display:block;font-weight:400;color:var(--mut);font-size:12px}
table.sum .nw{white-space:nowrap}
table.sum td.best{font-weight:700;background:var(--okbg)}
.small{font-size:13px;color:var(--mut)}
details.more{margin:6px 0;max-width:52em}
details.more summary{cursor:pointer;color:var(--blue);font-weight:600}
.bar{position:sticky;top:0;z-index:5;background:var(--bg);border-bottom:1px solid var(--line);padding:8px 0;margin:12px 0;display:flex;flex-wrap:wrap;gap:6px 14px;align-items:center}
.bar label{display:inline-flex;align-items:center;gap:4px;max-width:100%;min-width:0;white-space:nowrap}
.bar label select{min-width:0;flex:0 1 auto}
select{font:inherit;font-size:15px;color:inherit;background:var(--card);border:1px solid var(--line);border-radius:6px;padding:3px 6px;max-width:100%}
#cnt{color:var(--mut);font-size:14px}
.pg{border-top:2px solid var(--line);padding:12px 0 4px;margin:8px 0}
.pg.hide,tr.hide{display:none}
.pgw{display:flex;flex-wrap:wrap;gap:12px;align-items:flex-start}
.thumb{flex:0 0 auto;max-width:100%}
.thumb img{display:block;max-width:100%;height:auto;border:1px solid var(--line)}
.tbw{flex:1 1 720px;min-width:0;max-width:100%;overflow-x:auto}
table.rd{border-collapse:collapse;width:100%}
table.rd th,table.rd td{border:1px solid var(--line);padding:6px 8px;vertical-align:top;text-align:left}
table.rd th{background:var(--th);font-size:13.5px;font-weight:600;white-space:nowrap}
table.rd th small.thn{display:block;font-weight:400;font-size:12px;color:var(--mut);white-space:normal;max-width:12em}
table.rd td.im{background:var(--bg);min-width:80px}
table.rd td.rf{background:var(--bg);min-width:8em}
table.rd td.md{min-width:8em}
.no{display:inline-block;min-width:1.8em;text-align:center;border-radius:4px;color:#fff;font-weight:700;font-size:13px;padding:0 4px;margin-bottom:4px}
.no.bad{background:${COLOR_BAD}}.no.ok{background:${COLOR_OK}}
.crops{display:flex;flex-wrap:wrap;gap:6px;align-items:flex-start}
.crops figure{margin:0}
.crops img{display:block;max-width:none;height:auto;border:1px solid var(--line);background:#fff}
.crops figcaption{font-size:12.5px;color:var(--mut)}
.crops figcaption.nf{color:var(--bad);font-weight:600}
.cls{font-size:12px;color:var(--mut);margin-top:3px}
.crops figcaption.ns{color:var(--fg);font-weight:600}
.tx{font-size:18px;line-height:1.65;word-break:break-all;overflow-wrap:anywhere}
.tx.rb{line-height:2.35}
td.md{position:relative;padding-bottom:22px}
td.md.okc{background:var(--okbg)}
.ct{position:absolute;right:6px;bottom:2px;font-size:12px;color:var(--mut)}
td.md.bd .ct{color:var(--bad);font-weight:700}
td.md.gy .ct{color:var(--mut);font-weight:400}
.nf{color:var(--bad);font-weight:600;font-size:14px}
.note{font-size:12.5px;color:var(--mut)}
tr.rn td{background:var(--hi);border:2px solid var(--hibd);padding:6px 10px;font-weight:600;font-size:14px;line-height:1.5}
tr.rn .tag{display:inline-block;background:var(--hibd);color:#fff;border-radius:4px;padding:0 6px;margin-right:6px;font-size:12.5px}
.lab{display:none}
footer{margin-top:28px;border-top:1px solid var(--line);padding-top:8px}
.lnk{margin:4px 0 10px;padding:6px 10px;border:1px solid var(--line);border-radius:6px;background:var(--card);max-width:52em}
.lnk a,.intro a,footer a{color:var(--blue);font-weight:600}
@media (max-width:760px){
  body{padding-left:12px;padding-right:12px}
  table.rd,table.rd tbody,table.rd tr,table.rd td{display:block;width:auto}
  table.rd thead{display:none}
  table.rd tr{border:1px solid var(--line);border-radius:8px;margin:10px 0;overflow:hidden}
  table.rd tr.hide{display:none}
  table.rd td{border:none;border-top:1px solid var(--line);padding:6px 10px}
  table.rd td:first-child{border-top:none}
  table.rd tr.rn{border:2px solid var(--hibd);border-bottom:none;border-radius:8px 8px 0 0;margin-bottom:0}
  table.rd tr.rn td{border:none}
  table.rd tr.rn + tr.r{margin-top:0;border:2px solid var(--hibd);border-top:none;border-radius:0 0 8px 8px}
  .lab{display:block;font-size:12.5px;color:var(--mut);font-weight:600}
  td.md{padding-bottom:6px}
  .ct{position:static;display:block;text-align:right}
  .crops img{max-width:100%}
  table.sum{font-size:13px}
  table.sum th,table.sum td{padding:4px 5px}
  table.sum th:first-child,table.sum td:first-child{white-space:normal;min-width:5.5em;max-width:7.5em}
  table.sum th small{white-space:normal}
}
`;

const JS = `
(function(){
  var rows=[].slice.call(document.querySelectorAll('tr.r')),pgs=[].slice.call(document.querySelectorAll('.pg')),notes=[].slice.call(document.querySelectorAll('tr.rn'));
  var fS=document.getElementById('f-scope'),fT=document.getElementById('f-type'),fM=document.getElementById('f-model'),cnt=document.getElementById('cnt');
  function apply(){
    var n=0,sc=fS.value,ty=fT.value,mo=fM.value;
    rows.forEach(function(r){
      var bad=(r.getAttribute('data-bad')||'').split(' ').filter(Boolean);
      var ok=true;
      if(sc==='bad'&&!bad.length)ok=false;
      if(ok&&ty){var kv=ty.split('=');if(r.getAttribute('data-'+kv[0])!==kv[1])ok=false;}
      if(ok&&mo&&bad.indexOf(mo)<0)ok=false;
      r.classList.toggle('hide',!ok);if(ok)n++;
    });
    notes.forEach(function(x){var r=x.nextElementSibling;x.classList.toggle('hide',!r||r.classList.contains('hide'));});
    pgs.forEach(function(p){p.classList.toggle('hide',!p.querySelector('tr.r:not(.hide)'));});
    cnt.textContent='顯示 '+n+' / '+rows.length+' 塊';
  }
  [fS,fT,fM].forEach(function(e){e.addEventListener('change',apply);});
  apply();
})();
`;

const TYPES = [
  ['font=typeset', '排版字'], ['font=hand', '手寫'], ['where=boxed', '對話框裡'], ['where=free', '對話框外'], ['dir=v', '直書'], ['dir=h', '橫書'],
];
const CLS_LABEL = { font: { typeset: '排版字', hand: '手寫', mixed: '排版＋手寫' }, where: { boxed: '對話框裡', free: '對話框外', mixed: '框裡＋框外' }, dir: { v: '直書', h: '橫書', mixed: '直＋橫' } };

// 短名：去掉欄名裡的全形括號說明（「mit48px（授權不能放進產品，只當對照）」→「mit48px」）；總表第一欄與篩選選單用
const shortName = (n) => String(n).replace(/（[^）]*）/g, '').trim() || String(n);

function summaryTable(cols, A) {
  const pick = (r) => [
    ['全部', r.all], ['排版字', r.typeset], ['手寫', r.by.font.hand], ['對話框裡', r.by.where.boxed],
    ['對話框外', r.by.where.free], ['直書', r.by.dir.v], ['橫書', r.by.dir.h],
  ];
  const first = pick(A.res[cols[0].run]);
  const head = first.map(([label, a]) => `<th>${esc(label)}<small>${a ? `<span class="nw">${a.groups} 塊</span>・<span class="nw">${a.chars} 字</span>` : '—'}</small></th>`).join('');
  // 每欄最低的加粗（同分都加粗）
  const cers = cols.map((c) => pick(A.res[c.run]).map(([, a]) => (a && typeof a.cer === 'number' ? a.cer : null)));
  const best = first.map((_, k) => { const v = cers.map((r) => r[k]).filter((x) => x !== null); return v.length ? Math.min(...v) : null; });
  const body = cols.map((c, ci) => `<tr><td>${esc(shortName(c.name))}${shortName(c.name) !== c.name ? '<sup>＊</sup>' : ''}</td>${cers[ci].map((v, k) => `<td class="${v !== null && Math.abs(v - best[k]) < 1e-12 ? 'best' : ''}">${pct(v)}</td>`).join('')}</tr>`).join('');
  return `<div class="tw"><table class="sum"><thead><tr><th>錯字率</th>${head}</tr></thead><tbody>${body}</tbody></table></div>`;
}

// 一列的裁圖（prefix＝圖的相對路徑前綴；四個模型那頁是空字串）
function cropsHtml(r, prefix) {
  return r.crops.map((c) => `<figure><img src="${esc(prefix + c.out)}" width="${c.dw}" height="${c.dh}" loading="lazy" alt="第 ${r.no} 塊${c.label ? `（${esc(c.label)}）` : ''}">${c.label ? `<figcaption class="${!c.outlines.length ? 'nf' : c.nested ? 'ns' : ''}">${esc(c.label)}</figcaption>` : ''}</figure>`).join('');
}

// 參考原文格
function refCellHtml(r) {
  const cls = r.g.cls;
  const clsTxt = ['font', 'where', 'dir'].map((f) => CLS_LABEL[f][cls[f]]).filter(Boolean).join('・');
  return `<td class="rf"><span class="lab">參考原文</span><div class="tx jp">${esc(r.g.ref)}</div><div class="cls">${esc(clsTxt)}（${r.g.len} 字）</div></td>`;
}

// 一個模型的格
function cellHtml(x, r, name) {
  const lab = `<span class="lab">${esc(name)}</span>`;
  if (x.diffGroup) return `<td class="md">${lab}<span class="note">分組不同（見頁尾注意）</span></td>`;
  // 找字沒框到、框互相套疊：錯是找字造成的，錯字數照算但用灰字
  if (x.missing) return `<td class="md gy">${lab}<span class="nf">找字沒框到</span><div class="note">不是讀字模型的錯</div><span class="ct">錯 ${x.dist} 字</span></td>`;
  const ok = x.dist === 0;
  const rb = x.html.includes('<ruby') ? ' rb' : '';
  const looks = x.looks && x.looks.length ? `<div class="lks">${x.looks.map((h) => `<div class="lk">${h}</div>`).join('')}</div>` : '';
  return `<td class="md ${ok ? 'okc' : r.nest ? 'gy' : 'bd'}">${lab}<div class="tx jp${rb}">${x.html}</div>${x.empty ? '<div class="note">（沒讀出任何字）</div>' : ''}${looks}<span class="ct">${ok ? '全對' : `錯 ${x.dist} 字`}</span></td>`;
}

// 框互相套疊的黃底說明列
function nestNoteHtml(r, nCol, extra) {
  return r.nest
    ? `<tr class="rn"><td colspan="${nCol}"><span class="tag">第 ${r.no} 列・框互相套疊</span>這塊字的框互相套疊（大框包小框），同一段字會被讀兩次；重複多出來的字不是讀字模型的錯，之後接進產品時會先去掉重疊的框。${extra || ''}</td></tr>`
    : '';
}

function rowHtml(r, cols) {
  const cls = r.g.cls;
  const bad = r.cells.map((x, c) => (!x.diffGroup && x.dist > 0 ? `m${c}` : '')).filter(Boolean).join(' ');
  const tds = r.cells.map((x, c) => cellHtml(x, r, cols[c].name)).join('');
  return `${nestNoteHtml(r, 2 + cols.length)}<tr class="r" data-bad="${bad}" data-font="${esc(cls.font)}" data-where="${esc(cls.where)}" data-dir="${esc(cls.dir)}">`
    + `<td class="im"><span class="no ${r.anyBad ? 'bad' : 'ok'}">${r.no}</span><div class="crops">${cropsHtml(r, '')}</div></td>`
    + `${refCellHtml(r)}${tds}</tr>`;
}

function pageHtml(P, cols) {
  const { p } = P;
  const work = p.work ? esc(p.work) : '（沒記作品名）';
  const nBad = P.rows.filter((r) => r.anyBad).length;
  // 欄名的括號說明換到第二行小字，不把欄撐寬
  const th = `<tr><th>圖上的字</th><th>參考原文</th>${cols.map((c) => { const s = shortName(c.name); return `<th>${esc(s)}${s !== c.name ? `<small class="thn">${esc(c.name.slice(c.name.indexOf(s) + s.length).trim() || c.name)}</small>` : ''}</th>`; }).join('')}</tr>`;
  return `<section class="pg" id="pg-${esc(safeName(p.id))}"><h2>${esc(p.id)}　<span class="small">${work}・${P.rows.length} 塊（有模型讀錯 ${nBad} 塊）</span></h2>`
    + `<div class="pgw"><div class="thumb"><a href="${esc(P.thumb.out)}" target="_blank" rel="noopener"><img src="${esc(P.thumb.out)}" width="${P.thumb.dispW}" height="${P.thumb.dispH}" loading="lazy" alt="${esc(p.id)} 整頁縮圖"></a></div>`
    + `<div class="tbw"><table class="rd"><thead>${th}</thead><tbody>${P.rows.map((r) => rowHtml(r, cols)).join('')}</tbody></table></div></div></section>`;
}

// 原圖是譯圖的頁（pages.json 的 tags 有 translated-source）：有列出來的（圖上還留著幾塊日文）與整頁沒列的（要翻的字全是中文）分開寫
function transTextOf(data) {
  const transPages = data.translatedPages;
  const listedIds = new Set(data.pages.map((P) => P.p.id));
  const transListed = transPages.filter((id) => listedIds.has(id));
  const transUnlisted = transPages.filter((id) => !listedIds.has(id));
  const codes = (ids) => ids.map((id) => `<code>${esc(id)}</code>`).join('、');
  return '有幾頁的原圖本身是已經翻成中文的版本：對話框裡的中文沒有日文原文可比，所以那些塊不在表裡'
    + `（${[
      transListed.length ? `${codes(transListed)} 只列出圖上還留著日文的幾塊` : '',
      transUnlisted.length ? `整頁要翻的字都是中文的 ${transUnlisted.length} 頁 ${codes(transUnlisted)} 沒有列出來` : '',
    ].filter(Boolean).join('；')}）。`;
}

function html(data, cols, meta) {
  const { A } = data;
  const NUM = cols.length <= 10 ? '一兩三四五六七八九十'[cols.length - 1] : String(cols.length);
  const r0 = A.res[cols[0].run];
  const untagged = (r0.by.where['(未標)'] || {}).groups || 0;
  const mixedFont = (r0.by.font.mixed || {}).groups || 0;
  const nRows = data.pages.reduce((s, P) => s + P.rows.length, 0);
  const nBad = data.pages.reduce((s, P) => s + P.rows.filter((r) => r.anyBad).length, 0);
  const nMiss = data.pages.reduce((s, P) => s + P.rows.filter((r) => !r.detBoxes.length).length, 0);
  const nestRows = data.pages.flatMap((P) => P.rows.filter((r) => r.nest).map((r) => `${P.p.id} 第 ${r.no} 列`));
  const nestPages = [...new Set(data.pages.filter((P) => P.rows.some((r) => r.nest)).map((P) => P.p.id))];
  const transPages = data.translatedPages;
  const transText = transTextOf(data);
  const warn = [];
  if (A.scope.length) warn.push(`各模型算分的範圍不一致（${A.scope.length} 處），總表的數字不能直接比。`);
  if (data.notes.length) warn.push(`產生時有 ${data.notes.length} 則注意，見頁尾。`);
  const B = (t) => `<span style="color:${t[1]};font-weight:700">${t[0]}</span>`;
  const intro = `
<div class="intro">
<p>漫畫翻譯的第 2 步是「讀字」：把找字框出來的每一塊日文讀成文字。這頁把同一批字交給${NUM}個讀字模型，逐塊對照它們讀出來的字和參考原文。</p>
<ul>
<li><b>每一列（手機上是每一張卡片）是一塊該翻的字</b>，最前面是那塊字的圖；${B(['藍框', 'var(--blue)'])}＝找字交給讀字模型的範圍。</li>
<li>標色：<span class="lg jp"><ruby class="sb"><span class="wr">勉</span><rt>教</rt></ruby></span>＝讀錯（模型讀成「勉」，紅字上面的小字「教」＝原本應該是的字）；<span class="lg jp"><span class="wr">く</span></span>＝多讀出來的字；<span class="lg jp"><span class="miss"><span class="mk">漏</span>!</span></span>＝漏掉的字。每格右下是錯幾個字，全對的格子淡綠底。</li>
<li>長得很像的字（大小假名、片假名和漢字）會在格子裡另外用一行字說明差在哪，例如「<span class="lk" style="display:inline">${lookNoteHtml(lookalike('ト', '卜'))}</span>」。</li>
<li>標「<span class="nf">找字沒框到</span>」或「框互相套疊」的列，錯是前一步「找字」造成的，不是讀字模型的錯（錯字數照算，用灰字）。</li>
<li>全形半形、長音與破折號、刪節號的寫法差異不算錯。</li>
${transPages.length ? `<li>${transText}</li>` : ''}
</ul>
<details class="more"><summary>更多說明</summary>
<ul>
<li>一塊字被找字切成兩個以上的框時，那一列有好幾張圖（「框1」「框2」…照閱讀順序），模型讀到的字是幾個框接起來的。</li>
<li><b>框互相套疊</b>：找字有時框了一個大框、裡面又框了小框，兩個框都交給讀字模型，同一段字就被讀兩次，重複多出來的字會標成紅字、算進錯字。這不是讀字模型的錯，之後接進產品時會先去掉重疊的框。這種列上方有黃底說明，圖下標「框2（包住框1）」。</li>
<li><b>找字沒框到</b>：前一步找字漏掉、根本沒交給讀字模型。照樣算進錯字率（每個模型都一樣）。</li>
<li><b>不用翻的字（擬聲詞、招牌、頁邊小字等）不在表裡</b>，模型沒讀或讀錯都不算。</li>
<li>參考原文是 Claude 看圖標的，也可能有錯。所有模型都讀成同一個樣子、卻和參考不同時，可能是參考錯了。</li>
<li>表上的參考原文是統一寫法之後的樣子，標點可能和圖上略有不同。振假名（漢字旁的小注音）不算在參考原文裡，模型讀進來就算多讀。</li>
<li>讀錯的字（紅字）滑鼠停住也會顯示應為哪個字。</li>
<li>形近字的說明行：「濁點（゛）」「半濁點（゜）」是假名右上角的兩點、小圈（ば、ぱ）；「小的」是寫得比較小的假名（ぁ、っ、ゃ 這種）。</li>
<li>每頁開頭的整頁縮圖標出每一列在頁面的哪裡（數字＝列的編號；${B(['紅框', COLOR_BAD])}＝至少一個模型讀錯，${B(['綠框', COLOR_OK])}＝全部模型都讀對）。點縮圖可以放大。</li>
</ul>
</details>
</div>`;
  const starred = cols.filter((c) => shortName(c.name) !== c.name);
  const sum = `
<h2 style="margin-top:14px">總表：錯字率（越低越好）</h2>
${summaryTable(cols, A)}
<p class="small">錯字率＝讀錯、多讀、漏讀的字數 ÷ 參考原文的字數；兩個模型差 2 個百分點以內算差不多。每欄最低的淡綠底。「排版字」是印刷字體的字（主要看這欄）。${starred.map((c) => `＊${esc(c.name)}。`).join('')}</p>
<details class="more small"><summary>表的細節</summary>
<p>欄名下的小字是那一類有幾塊字、參考原文共幾個字。「手寫」是手寫的字；直書＝直排、橫書＝橫排。${mixedFont ? `有 ${mixedFont} 塊排版字和手寫混在一起，不算在這兩欄，只算在「全部」裡。` : ''}${untagged ? `「對話框裡／外」只算有標記的塊（舊的一批頁沒標，有 ${untagged} 塊不在這兩欄，只算在「全部」裡）。` : ''}手機上表格可以左右滑，模型名固定在左邊。</p>
</details>`;
  const typeOpts = TYPES.map(([v, l]) => `<option value="${v}">${esc(l)}</option>`).join('');
  const modelOpts = cols.map((c, i) => `<option value="m${i}">只看 ${esc(shortName(c.name))} 讀錯的</option>`).join('');
  const bar = `
<div class="bar">
<label>顯示 <select id="f-scope"><option value="bad" selected>有任何模型讀錯的塊（${nBad}）</option><option value="all">全部（${nRows}）</option></select></label>
<label>類型 <select id="f-type"><option value="">不限</option>${typeOpts}</select></label>
<label>模型 <select id="f-model"><option value="">不限</option>${modelOpts}</select></label>
<span id="cnt"></span>
</div>`;
  const foot = `
<footer class="small">
<p>資料來源：參考原文 <code>${esc(meta.setName)}\\ref</code>（套了參考原文修正）；各欄的結果：${cols.map((c) => `${esc(c.name)}＝<code>${esc(c.run)}</code>`).join('、')}；
裁圖的藍框是 <code>${esc(cols[0].run)}</code> 結果檔裡的框（各模型吃同一份找字框）。共 ${data.pages.length} 頁、${nRows} 塊（找字沒框到 ${nMiss} 塊；框互相套疊 ${nestRows.length} 塊${nestRows.length ? `，在 ${nestPages.length} 頁：${nestRows.map(esc).join('、')}` : ''}）${data.skippedGroups ? `；另有 ${data.skippedGroups} 塊沒有參考原文可比（原圖是譯圖，或圖上的字無法確定），不列、不算分` : ''}${data.emptyPages.length ? `；${data.emptyPages.length} 頁沒有要比的字（只有不用翻的字，或沒有參考原文可比），不列：${data.emptyPages.map(esc).join('、')}` : ''}${meta.only ? `；只看 set＝${esc(meta.only)}` : ''}。
產生：${esc(meta.generatedAt)}，<code>page_p33.js</code>（算分同 <code>analyze.js</code>）。</p>
${data.notes.length ? `<p><b>注意：</b></p><ul>${data.notes.map((n) => `<li>${esc(n)}</li>`).join('')}</ul>` : ''}
</footer>`;
  return `<!doctype html>
<html lang="zh-Hant"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>讀字模型對照</title><style>${CSS}</style></head>
<body>
<h1>讀字模型對照：每一塊字，${NUM}個模型各讀成什麼</h1>
<p class="lnk"><span class="nb">只想比 manga-ocr 和 PaddleOCR-VL：<a href="../${AB_OUT}/index.html">看這一頁</a></span>（只列兩個讀得不一樣的塊）<span class="sep">・</span><span class="nb">參考原文改過哪些：<a href="../${REFFIX_OUT}/index.html">修正對照頁</a></span></p>
${warn.map((w) => `<div class="warn">${esc(w)}</div>`).join('')}
${intro}
${sum}
${bar}
${data.pages.map((P) => pageHtml(P, cols)).join('\n')}
${foot}
<script>${JS}</script>
</body></html>
`;
}

// ---------- 兩模型對照頁（--ab） ----------
const COLOR_SKIP = '#8a8a92';
// 速度、下載大小、會讀的語言：在這台電腦量的固定數字（不是這支算的），依短名對；沒寫的模型顯示「—」
const AB_FIXED_ROWS = [
  ['gpu', '速度：有顯示卡，一頁'], ['cpu', '速度：只用 CPU，一頁'], ['size', '要下載的模型檔'], ['lang', '會讀的語言'],
];
const AB_FIXED = {
  'manga-ocr': { gpu: '約 0.4 秒', cpu: '約 3.9 秒', size: '約 0.46 GB', lang: '只有日文' },
  'PaddleOCR-VL': { gpu: '約 1.5 秒', cpu: '約 18–30 秒', size: '約 1.9 GB', lang: '多語（日文以外也會讀）' },
};
const V_COLOR = { m: COLOR_OK, p: COLOR_OK, both: COLOR_BAD, skip: COLOR_SKIP };

// 誰對：m＝第一個模型對、p＝第二個對、both＝兩個都有錯（fewer：錯得少的欄 0／1，一樣多 -1）、skip＝找字的問題不算
function abVerdict(r) {
  const [a, b] = r.cells;
  if (a.diffGroup || b.diffGroup) return { v: 'skip', why: '分組不同' };
  if (a.missing || b.missing) return { v: 'skip', why: '找字沒框到' };
  if (r.nest) return { v: 'skip', why: '框互相套疊' };
  if (a.dist === 0) return { v: 'm' };
  if (b.dist === 0) return { v: 'p' };
  return { v: 'both', fewer: a.dist < b.dist ? 0 : b.dist < a.dist ? 1 : -1 };
}

// 挑出兩個模型讀得不一樣的列（讀到的字是正規化後的字串）並計數
function abSelect(data) {
  const st = { total: 0, diff: 0, m: 0, p: 0, both: 0, skip: 0, fewer: [0, 0, 0], skipWhy: {}, same: 0, sameOk: 0, sameBad: 0, missing: 0 };
  const pages = [];
  data.pages.forEach((P, pi) => {
    const rows = [];
    for (const r of P.rows) {
      st.total++;
      const [a, b] = r.cells;
      const differ = !!a.diffGroup || !!b.diffGroup || !!a.missing !== !!b.missing || (!a.missing && a.got !== b.got);
      if (!differ) {
        if (a.missing) st.missing++;
        else { st.same++; if (a.dist === 0) st.sameOk++; else st.sameBad++; }
        continue;
      }
      const v = abVerdict(r);
      st.diff++; st[v.v]++;
      if (v.v === 'both') st.fewer[v.fewer < 0 ? 2 : v.fewer]++;
      if (v.v === 'skip') st.skipWhy[v.why] = (st.skipWhy[v.why] || 0) + 1;
      rows.push({ r, v });
    }
    if (rows.length) pages.push({ P, pi, rows });
  });
  return { st, pages };
}

// 引用的裁圖要和這次算的一樣（範圍、尺寸、藍框），檔案也要在
function abCheckImages(srcDir, imgFrom, job) {
  const jf = path.join(srcDir, '_job.json');
  if (!fs.existsSync(jf)) throw new Error(`找不到 ${jf}：先產 ${imgFrom} 那頁（page_p33.js 不加 --ab、--out ${imgFrom}）`);
  const src = readJson(jf);
  const map = new Map((src.pages || []).flatMap((p) => (p.crops || []).map((c) => [c.out, c])));
  const problems = [];
  for (const p of job.pages) {
    for (const c of p.crops) {
      const s = map.get(c.out);
      const sig = (x) => JSON.stringify([x.region, x.w, x.h, x.outlines]);
      if (!s || sig(s) !== sig(c)) problems.push(c.out);
      else if (!fs.existsSync(path.join(srcDir, ...c.out.split('/')))) problems.push(`${c.out}（檔案不在）`);
    }
  }
  if (problems.length) throw new Error(`${imgFrom} 的裁圖和這次算的不同 ${problems.length} 張（例：${problems[0]}）：先重產 ${imgFrom} 那頁`);
  return job.pages.reduce((s, p) => s + p.crops.length, 0);
}

// 縮圖工作檔：只畫列出的塊，顏色照誰對；不切裁圖
function abJobOf(job, sel) {
  return {
    version: 1, quality: job.quality, thumbQuality: job.thumbQuality,
    pages: sel.pages.map(({ pi, rows }) => {
      const jp = job.pages[pi];
      return {
        id: jp.id, src: jp.src, w: jp.w, h: jp.h,
        thumb: { ...jp.thumb, boxes: rows.flatMap(({ r, v }) => r.refBoxes.map((b) => ({ box: b, label: String(r.no), color: V_COLOR[v.v] }))) },
        crops: [],
      };
    }),
  };
}

const AB_CSS = `
.no.sk{background:${COLOR_SKIP}}
table.rd td.vd{min-width:11em;max-width:14em}
.vt{display:inline-block;white-space:nowrap;border-radius:5px;padding:1px 8px;font-weight:700;font-size:14.5px;line-height:1.5;border:1.5px solid}
.vt.ok{color:var(--ok);background:var(--okbg);border-color:var(--ok)}
.vt.bad{color:var(--bad);background:var(--wrbg);border-color:var(--bad)}
.vt.sk{color:var(--mut);background:var(--card);border-color:var(--qbd)}
.vs{font-size:13px;color:var(--mut);margin-top:4px;line-height:1.5}
.vf{font-size:13.5px;font-weight:700;margin-top:3px}
.stat{margin:6px 0;padding-left:1.3em}
.stat li{margin:3px 0}
.stat b.n{font-size:16px}
.sw{display:inline-block;width:.9em;height:.9em;border-radius:2px;vertical-align:-1px;margin-right:3px}
table.ab{border-collapse:collapse;font-size:14px;margin:6px 0;max-width:100%}
table.ab th,table.ab td{border:1px solid var(--line);padding:4px 10px;text-align:center;vertical-align:middle}
table.ab th{background:var(--th);font-weight:600}
table.ab td:first-child{text-align:left;background:var(--bg)}
table.ab td:first-child small{display:block;color:var(--mut);font-size:12px}
table.ab td.best{font-weight:700;background:var(--okbg)}
table.ab tr.gap td{border-top:2px solid var(--line)}
@media (max-width:760px){
  table.rd td.vd{max-width:none}
  table.ab{font-size:13.5px}
  table.ab th,table.ab td{padding:4px 6px}
}
`;

const AB_JS = `
(function(){
  var rows=[].slice.call(document.querySelectorAll('tr.r')),pgs=[].slice.call(document.querySelectorAll('.pg')),notes=[].slice.call(document.querySelectorAll('tr.rn'));
  var fV=document.getElementById('f-v'),fT=document.getElementById('f-type'),cnt=document.getElementById('cnt');
  function apply(){
    var n=0,vv=fV.value,ty=fT.value;
    rows.forEach(function(r){
      var ok=true;
      if(vv&&r.getAttribute('data-v')!==vv)ok=false;
      if(ok&&ty){var kv=ty.split('=');if(r.getAttribute('data-'+kv[0])!==kv[1])ok=false;}
      r.classList.toggle('hide',!ok);if(ok)n++;
    });
    notes.forEach(function(x){var r=x.nextElementSibling;x.classList.toggle('hide',!r||r.classList.contains('hide'));});
    pgs.forEach(function(p){p.classList.toggle('hide',!p.querySelector('tr.r:not(.hide)'));});
    cnt.textContent='顯示 '+n+' / '+rows.length+' 塊';
  }
  [fV,fT].forEach(function(e){e.addEventListener('change',apply);});
  apply();
})();
`;

function abVerdictHtml(r, v, names) {
  const lab = '<span class="lab">誰對</span>';
  if (v.v === 'm' || v.v === 'p') return `<td class="vd">${lab}<span class="vt ok">${esc(names[v.v === 'm' ? 0 : 1])} 對</span></td>`;
  if (v.v === 'skip') return `<td class="vd">${lab}<span class="vt sk">不算（找字的問題）</span><div class="vs">${esc(v.why)}，不是讀字模型的錯</div></td>`;
  const [a, b] = r.cells;
  return `<td class="vd">${lab}<span class="vt bad">兩個都有錯</span><div class="vs">（<span class="nb">${esc(names[0])} 錯 ${a.dist} 字、</span><span class="nb">${esc(names[1])} 錯 ${b.dist} 字）</span></div>`
    + `<div class="vf">${v.fewer < 0 ? '錯得一樣多' : `${esc(names[v.fewer])} 錯得少`}</div></td>`;
}

function abRowHtml(r, v, cols, names, imgPrefix) {
  const cls = r.g.cls;
  const noCls = v.v === 'both' ? 'bad' : v.v === 'skip' ? 'sk' : 'ok';
  const tds = r.cells.map((x, c) => cellHtml(x, r, cols[c].name)).join('');
  return `${nestNoteHtml(r, 5, '這一列「誰對」不算。')}<tr class="r" data-v="${v.v}" data-font="${esc(cls.font)}" data-where="${esc(cls.where)}" data-dir="${esc(cls.dir)}">`
    + `<td class="im"><span class="no ${noCls}">${r.no}</span><div class="crops">${cropsHtml(r, imgPrefix)}</div></td>`
    + `${refCellHtml(r)}${tds}${abVerdictHtml(r, v, names)}</tr>`;
}

function abPageHtml(S, cols, names, imgPrefix) {
  const { P, rows } = S;
  const { p } = P;
  const work = p.work ? esc(p.work) : '（沒記作品名）';
  const th = `<tr><th>圖上的字</th><th>參考原文</th>${cols.map((c) => `<th>${esc(c.name)}</th>`).join('')}<th>誰對</th></tr>`;
  return `<section class="pg" id="pg-${esc(safeName(p.id))}"><h2>${esc(p.id)}　<span class="small">${work}・讀得不一樣 ${rows.length} 塊（這頁共 ${P.rows.length} 塊）</span></h2>`
    + `<div class="pgw"><div class="thumb"><a href="${esc(P.thumb.out)}" target="_blank" rel="noopener"><img src="${esc(P.thumb.out)}" width="${P.thumb.dispW}" height="${P.thumb.dispH}" loading="lazy" alt="${esc(p.id)} 整頁縮圖"></a></div>`
    + `<div class="tbw"><table class="rd"><thead>${th}</thead><tbody>${rows.map(({ r, v }) => abRowHtml(r, v, cols, names, imgPrefix)).join('')}</tbody></table></div></div></section>`;
}

// 整體數字：讀錯比例（這支算）＋速度、大小、語言（固定文字）
function abSummaryHtml(cols, names, A) {
  const items = [
    ['全部', (r) => r.all], ['排版字（印刷字體）', (r) => r.typeset], ['對話框外的字', (r) => r.by.where.free], ['橫書（橫排的字）', (r) => r.by.dir.h],
  ];
  const r0 = A.res[cols[0].run];
  const cerRows = items.map(([label, get]) => {
    const n = get(r0);
    const v = cols.map((c) => { const a = get(A.res[c.run]); return a && typeof a.cer === 'number' ? a.cer : null; });
    const okv = v.filter((x) => x !== null);
    const best = okv.length ? Math.min(...okv) : null;
    return `<tr><td>讀錯比例：${esc(label)}<small>${n ? `${n.groups} 塊・${n.chars} 字` : '—'}</small></td>${v.map((x) => `<td class="${x !== null && Math.abs(x - best) < 1e-12 ? 'best' : ''}">${pct(x)}</td>`).join('')}</tr>`;
  }).join('');
  const fixRows = AB_FIXED_ROWS.map(([k, label], i) => `<tr${i === 0 ? ' class="gap"' : ''}><td>${esc(label)}</td>${names.map((n) => `<td>${esc((AB_FIXED[n] || {})[k] || '—')}</td>`).join('')}</tr>`).join('');
  return `<div class="tw"><table class="ab"><thead><tr><th></th>${names.map((n) => `<th>${esc(n)}</th>`).join('')}</tr></thead><tbody>${cerRows}${fixRows}</tbody></table></div>`;
}

function abHtml(data, sel, cols, meta) {
  const { A } = data;
  const { st } = sel;
  const names = cols.map((c) => shortName(c.name));
  const [n0, n1] = names.map(esc);
  const B = (n) => `<b class="n">${n}</b>`;
  const sw = (c) => `<span class="sw" style="background:${c}"></span>`;
  const skipTxt = Object.entries(st.skipWhy).map(([k, n]) => `${esc(k)} ${n} 塊`).join('、');
  const warn = [];
  if (A.scope.length) warn.push(`兩個模型算分的範圍不一致（${A.scope.length} 處），數字不能直接比。`);
  if (data.notes.length) warn.push(`產生時有 ${data.notes.length} 則注意，見頁尾。`);
  const nPagesListed = sel.pages.length;
  const intro = `
<div class="intro">
<p>漫畫翻譯的第 2 步是「讀字」：把框出來的每一塊日文讀成文字。${n0} 和 ${n1} 兩個讀字模型準度差不多，要選一個。
<b>這頁只列出兩個模型讀出來不一樣的塊</b>，方便直接比誰讀得對。</p>
<p>全部 ${st.total} 塊該翻的字裡：</p>
<ul class="stat">
<li>兩個讀得<b>不一樣</b>：${B(st.diff)} 塊（下面逐塊列出）
<ul>
<li>${sw(COLOR_OK)}${n0} 對、${n1} 錯：${B(st.m)} 塊</li>
<li>${sw(COLOR_OK)}${n1} 對、${n0} 錯：${B(st.p)} 塊</li>
<li>${sw(COLOR_BAD)}兩個都有錯（錯法不同）：${B(st.both)} 塊——${n0} 錯得少 ${st.fewer[0]} 塊、${n1} 錯得少 ${st.fewer[1]} 塊、一樣多 ${st.fewer[2]} 塊</li>
${st.skip ? `<li>${sw(COLOR_SKIP)}不算（找字的問題：${skipTxt}）：${B(st.skip)} 塊</li>` : ''}
</ul></li>
<li>兩個讀得<b>一模一樣</b>：${B(st.same)} 塊（不列）——兩個都對 ${st.sameOk} 塊、兩個錯得一樣 ${st.sameBad} 塊</li>
${st.missing ? `<li>找字沒框到：${st.missing} 塊（兩個模型都沒拿到這塊字，不列）</li>` : ''}
</ul>
<h2 style="margin-top:14px">整體數字</h2>
${abSummaryHtml(cols, names, A)}
<p class="small">讀錯比例＝讀錯、多讀、漏讀的字數 ÷ 參考原文的字數，越低越好（低的那格淡綠底）；兩個差 2 個百分點以內算差不多。左欄小字是那一類有幾塊、幾個字（塊數少的類別，差一兩塊比例就會跳很多）。
讀錯比例是這次用全部 ${st.total} 塊算的；速度、模型檔大小、會讀的語言是<b>在這台電腦量的</b>固定數字（寫在產生這頁的程式裡，不是這次算的）。</p>
<h2 style="margin-top:14px">怎麼看</h2>
<ul>
<li><b>每一列（手機上是每一張卡片）是一塊字</b>：圖上的字 → 參考原文 → ${n0} 讀到的 → ${n1} 讀到的 → 誰對。圖上的 <span style="color:var(--blue);font-weight:700">藍框</span>＝找字交給讀字模型的範圍。</li>
<li>列的編號和<a href="${esc(meta.imgFrom)}index.html">四個模型那頁</a>、<a href="../${REFFIX_OUT}/index.html">修正對照頁</a>同一塊相同（所以會跳號：讀得一樣的塊不列）。</li>
<li>模型的格子：淡綠底＝讀對；<span class="lg jp"><ruby class="sb"><span class="wr">勉</span><rt>教</rt></ruby></span>＝讀錯（紅字上面的小字是原本應該是的字）；<span class="lg jp"><span class="wr">く</span></span>＝多讀出來的字；<span class="lg jp"><span class="miss"><span class="mk">漏</span>!</span></span>＝漏掉的字。右下是錯幾個字。</li>
<li>「誰對」欄：<span class="vt ok">${n0} 對</span>／<span class="vt ok">${n1} 對</span>＝那個模型和參考原文一字不差、另一個有錯；<span class="vt bad">兩個都有錯</span>＝兩個都和參考原文不同，下面寫各錯幾個字、誰錯得少；<span class="vt sk">不算（找字的問題）</span>＝前一步找字出了問題，不是讀字模型的錯。</li>
<li>長得很像的字（大小假名、片假名和漢字）會在格子裡另外用一行字說明差在哪，例如「<span class="lk" style="display:inline">${lookNoteHtml(lookalike('ト', '卜'))}</span>」。全形半形、長音與破折號、刪節號的寫法差異不算錯。</li>
<li>參考原文是 Claude 看圖標的，也可能有錯；改過的塊見<a href="../${REFFIX_OUT}/index.html">修正對照頁</a>。</li>
</ul>
<details class="more"><summary>更多說明</summary>
<ul>
<li>每頁開頭的整頁縮圖只畫這頁列出的塊（數字＝列的編號；${sw(COLOR_OK)}綠框＝有一個模型對、${sw(COLOR_BAD)}紅框＝兩個都有錯、${sw(COLOR_SKIP)}灰框＝不算）。點縮圖可以放大。</li>
<li><b>不用翻的字（擬聲詞、招牌、頁邊小字等）不在表裡</b>，模型沒讀或讀錯都不算。</li>
<li>一塊字被找字切成兩個以上的框時，那一列有好幾張圖（「框1」「框2」…照閱讀順序），模型讀到的字是幾個框接起來的。</li>
<li><b>框互相套疊</b>：找字框了一個大框、裡面又框了小框，同一段字被讀兩次，重複多出來的字標成紅字。這不是讀字模型的錯（之後接進產品時會先去掉重疊的框），所以「誰對」寫不算；這種列上方有黃底說明。</li>
<li>表上的參考原文是統一寫法之後的樣子，標點可能和圖上略有不同。振假名（漢字旁的小注音）不算在參考原文裡，模型讀進來就算多讀。</li>
${data.translatedPages.length ? `<li>${transTextOf(data)}</li>` : ''}
</ul>
</details>
</div>`;
  const typeOpts = TYPES.map(([v, l]) => `<option value="${v}">${esc(l)}</option>`).join('');
  const bar = `
<div class="bar">
<label>顯示 <select id="f-v"><option value="" selected>全部（${st.diff}）</option><option value="m">只看 ${n0} 對的（${st.m}）</option><option value="p">只看 ${n1} 對的（${st.p}）</option><option value="both">只看兩個都有錯的（${st.both}）</option>${st.skip ? `<option value="skip">只看不算的（${st.skip}）</option>` : ''}</select></label>
<label>類型 <select id="f-type"><option value="">不限</option>${typeOpts}</select></label>
<span id="cnt"></span>
</div>`;
  const foot = `
<footer class="small">
<p>資料來源：參考原文 <code>${esc(meta.setName)}\\ref</code>（套了參考原文修正）；${cols.map((c) => `${esc(c.name)}＝<code>${esc(c.run)}</code>`).join('、')}；
裁圖引用 <code>${esc(meta.imgFromName)}</code> 那頁的圖（藍框是 <code>${esc(cols[0].run)}</code> 結果檔裡的框，兩個模型吃同一份找字框）。
列出 ${nPagesListed} 頁、${st.diff} 塊（共 ${data.pages.length} 頁、${st.total} 塊）${data.skippedGroups ? `；另有 ${data.skippedGroups} 塊沒有參考原文可比（原圖是譯圖，或圖上的字無法確定），不列、不算分` : ''}${meta.only ? `；只看 set＝${esc(meta.only)}` : ''}。
「讀得不一樣」＝兩個模型讀到的字統一寫法之後不完全相同。產生：${esc(meta.generatedAt)}，<code>page_p33.js --ab</code>（算分同 <code>analyze.js</code>）。</p>
${data.notes.length ? `<p><b>注意：</b></p><ul>${data.notes.map((n) => `<li>${esc(n)}</li>`).join('')}</ul>` : ''}
</footer>`;
  return `<!doctype html>
<html lang="zh-Hant"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>兩個讀字模型對照</title><style>${CSS}${AB_CSS}</style></head>
<body>
<h1>讀字對照：${n0} 和 ${n1} 哪裡讀得不一樣</h1>
<p class="lnk"><span class="nb">四個模型全部並排：<a href="${esc(meta.imgFrom)}index.html">看這一頁</a></span><span class="sep">・</span><span class="nb">參考原文改過哪些：<a href="../${REFFIX_OUT}/index.html">修正對照頁</a></span></p>
${warn.map((w) => `<div class="warn">${esc(w)}</div>`).join('')}
${intro}
${bar}
${sel.pages.map((S) => abPageHtml(S, cols, names, meta.imgFrom)).join('\n')}
${foot}
<script>${AB_JS}</script>
</body></html>
`;
}

function abMain(o, root) {
  if (o.cols) throw new UsageError('--ab 和 --cols 不能一起用');
  const cols = parseCols(o.ab);
  if (cols.length !== 2) throw new UsageError('--ab 要剛好兩項「名稱=run」');
  const outName = o.out || AB_OUT;
  const imgFrom = o['img-from'] || DEFAULT_IMG_FROM;
  if (!NAME_RE.test(outName) || !NAME_RE.test(imgFrom)) throw new UsageError('--out、--img-from 只能用英數字與 . _ -');
  if (outName === imgFrom) throw new UsageError('--out 不能和 --img-from 同一個資料夾');
  const data = build(root, cols, o.only);
  const job = planImages(root, data);
  const outRoot = path.join(root, 'out');
  const nCrops = abCheckImages(path.join(outRoot, imgFrom), imgFrom, job);
  const sel = abSelect(data);
  const abJob = abJobOf(job, sel);
  const outDir = path.join(outRoot, outName);
  prepareOut(outDir);
  const files = ['index.html', '_job.json', ...abJob.pages.map((p) => p.thumb.out)];
  fs.writeFileSync(path.join(outDir, '_manifest.json'), `${JSON.stringify({ version: 1, files }, null, 1)}\n`, 'utf8');
  fs.writeFileSync(path.join(outDir, '_job.json'), `${JSON.stringify(abJob)}\n`, 'utf8');
  const meta = {
    setName: path.basename(root), generatedAt: new Date().toLocaleString('zh-TW', { hour12: false }), only: o.only || null,
    imgFrom: `../${imgFrom}/`, imgFromName: imgFrom,
  };
  fs.writeFileSync(path.join(outDir, 'index.html'), abHtml(data, sel, cols, meta), 'utf8');
  const { st } = sel;
  console.log(`共 ${st.total} 塊：讀得不一樣 ${st.diff}（${cols[0].name} 對 ${st.m}、${cols[1].name} 對 ${st.p}、兩個都錯 ${st.both}〔錯得少 ${st.fewer[0]}／${st.fewer[1]}／一樣多 ${st.fewer[2]}〕、不算 ${st.skip}）；一樣 ${st.same}（都對 ${st.sameOk}、錯得一樣 ${st.sameBad}）；找字沒框到 ${st.missing}`);
  console.log(`列出 ${sel.pages.length} 頁；縮圖 ${abJob.pages.length} 張；引用 ${imgFrom} 的裁圖（核對 ${nCrops} 張）→ ${outDir}`);
  let code = 0;
  if (o.noImages) {
    console.log(`--no-images：縮圖還沒產。接著跑：\n  "${o.py || DEFAULT_PY}" -I -B "${path.join(__dirname, 'page_p33_crops.py')}" --job "${path.join(outDir, '_job.json')}" --out-dir "${outDir}"`);
  } else {
    const py = o.py || DEFAULT_PY;
    const r = spawnSync(py, ['-I', '-B', path.join(__dirname, 'page_p33_crops.py'), '--job', path.join(outDir, '_job.json'), '--out-dir', outDir], { stdio: 'inherit' });
    if (r.error) { console.error(`跑不了 Python（${py}）：${r.error.message}`); code = 1; } else if (r.status !== 0) code = 1;
  }
  for (const c of cols) {
    const r = data.A.res[c.run];
    console.log(`${c.name}\t全部 ${pct(r.all.cer)}\t排版字 ${pct(r.typeset.cer)}\t框外 ${pct(r.by.where.free && r.by.where.free.cer)}\t橫 ${pct(r.by.dir.h && r.by.dir.h.cer)}`);
  }
  for (const n of data.notes) console.log(`注意：${n}`);
  if (data.A.scope.length) console.log(`！！計分範圍不一致 ${data.A.scope.length} 處`);
  if (!o.noImages) console.log(`輸出大小 ${(dirBytes(outDir) / 1048576).toFixed(1)} MB`);
  return code || (data.notes.length || data.A.scope.length ? 1 : 0);
}

function dirBytes(dir) {
  let n = 0;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const f = path.join(dir, e.name);
    if (e.isDirectory()) n += dirBytes(f); else if (e.isFile()) n += fs.statSync(f).size;
  }
  return n;
}

function main(argv) {
  const o = parseArgs(argv);
  if (!o.set) throw new UsageError('要給 --set');
  const root = path.resolve(o.set);
  if (!fs.existsSync(path.join(root, 'pages.json'))) throw new UsageError(`找不到 ${path.join(root, 'pages.json')}`);
  if (o.ab) return abMain(o, root);
  if (o['img-from']) throw new UsageError('--img-from 只在 --ab 時用');
  const outName = o.out || 'p33-read';
  if (!NAME_RE.test(outName)) throw new UsageError('--out 只能用英數字與 . _ -');
  const cols = parseCols(o.cols || DEFAULT_COLS);
  const data = build(root, cols, o.only);
  const outDir = path.join(root, 'out', outName);
  const job = planImages(root, data);
  prepareOut(outDir);
  const files = ['index.html', '_job.json', ...job.pages.flatMap((p) => [p.thumb.out, ...p.crops.map((c) => c.out)])];
  // 先寫清單（就算後面失敗，重跑也刪得到這次的檔）
  fs.writeFileSync(path.join(outDir, '_manifest.json'), `${JSON.stringify({ version: 1, files }, null, 1)}\n`, 'utf8');
  fs.writeFileSync(path.join(outDir, '_job.json'), `${JSON.stringify(job)}\n`, 'utf8');
  const meta = { setName: path.basename(root), generatedAt: new Date().toLocaleString('zh-TW', { hour12: false }), only: o.only || null };
  fs.writeFileSync(path.join(outDir, 'index.html'), html(data, cols, meta), 'utf8');
  const nCrops = job.pages.reduce((s, p) => s + p.crops.length, 0);
  const nest = data.pages.flatMap((P) => P.rows.filter((r) => r.nest).map((r) => `${P.p.id}#${r.no}`));
  console.log(`頁 ${job.pages.length}、塊 ${data.pages.reduce((s, P) => s + P.rows.length, 0)}、裁圖 ${nCrops} 張、框互相套疊 ${nest.length} 塊（${nest.join(' ')}）、不計分 ${data.skippedGroups} 塊 → ${outDir}`);
  let code = 0;
  if (o.noImages) {
    console.log(`--no-images：圖還沒產。接著跑：\n  "${o.py || DEFAULT_PY}" -I -B "${path.join(__dirname, 'page_p33_crops.py')}" --job "${path.join(outDir, '_job.json')}" --out-dir "${outDir}"`);
  } else {
    const py = o.py || DEFAULT_PY;
    const r = spawnSync(py, ['-I', '-B', path.join(__dirname, 'page_p33_crops.py'), '--job', path.join(outDir, '_job.json'), '--out-dir', outDir], { stdio: 'inherit' });
    if (r.error) { console.error(`跑不了 Python（${py}）：${r.error.message}`); code = 1; } else if (r.status !== 0) code = 1;
  }
  // 總表數字（核對用）
  for (const c of cols) {
    const r = data.A.res[c.run];
    console.log(`${c.name}\t全部 ${pct(r.all.cer)}\t排版字 ${pct(r.typeset.cer)}\t手寫 ${pct(r.by.font.hand && r.by.font.hand.cer)}\t框裡 ${pct(r.by.where.boxed && r.by.where.boxed.cer)}\t框外 ${pct(r.by.where.free && r.by.where.free.cer)}\t直 ${pct(r.by.dir.v && r.by.dir.v.cer)}\t橫 ${pct(r.by.dir.h && r.by.dir.h.cer)}`);
  }
  for (const n of data.notes) console.log(`注意：${n}`);
  if (data.A.scope.length) console.log(`！！計分範圍不一致 ${data.A.scope.length} 處`);
  if (!o.noImages) console.log(`輸出大小 ${(dirBytes(outDir) / 1048576).toFixed(1)} MB`);
  return code || (data.notes.length || data.A.scope.length ? 1 : 0);
}

if (require.main === module) {
  try { process.exitCode = main(process.argv.slice(2)); } catch (e) {
    if (e instanceof UsageError) { console.error(`${e.message}\n\n${USAGE}`); process.exitCode = 2; }
    else { console.error(e && e.stack ? e.stack : String(e)); process.exitCode = 1; }
  }
}

module.exports = { align, renderOps, lookalike, lookNotes, nesting, shortName, cropsFor, sizes, expand, parseCols, abVerdict, abSelect, numberRows, rowIndex, DEFAULT_COLS };
