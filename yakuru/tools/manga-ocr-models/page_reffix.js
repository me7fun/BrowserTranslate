#!/usr/bin/env node
// 參考答案修正前後對照頁（P3-3）：P3-3 校對時把參考答案（ref\）改了一些塊，這頁讓使用者逐塊比「修前／修後」。開發用，不進產品路徑。
//
//   node yakuru/tools/manga-ocr-models/page_reffix.js --set <樣本根> [--before ref-before-p33-fix] [--fixes p33-reffix/applied]
//        [--rows-set <樣本根>\p33-root] [--rows-run <run>] [--out p33-reffix] [--py <python.exe>] [--no-images]
//
// 資料：修前＝<樣本根>\<--before>\*.json、修後＝<樣本根>\ref\*.json、類型與理由＝<樣本根>\<--fixes>\*.json（reffix.py 的修正檔格式）。
// 列哪些塊：修正檔裡 changed:true 的（改字或改成不計分），加上修前修後 box 不同的（修框；自動找出）。
// 類型：拿不準＝sure:false 且修後有字；改不計分＝修後 text 是 null；修框＝box 不同；確定＝其他。
// 每格標題用「頁 #列編號」：列編號由 page_p33.js 的 rowIndex() 算（和四個模型那頁、兩模型對照頁同一支函式、同一個樣本根與第一欄 run），
// 三頁同一塊字是同一個 #N；那兩頁不列的塊（改成不計分、不用翻的字）標「對照頁不列這一塊」。參考檔的區塊 id 另用小字寫。
// 輸出 <樣本根>\out\<--out>\：index.html、img\*.jpg（裁圖）、_job.json（給 page_reffix_crops.py）、_manifest.json（這次寫的檔；
// 重跑只刪清單上的）、.p33-reffix-page（標記檔）。單一靜態 HTML、圖用相對路徑、不連網；樣本來的文字都經 esc() 跳脫。
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { align, rowIndex } = require('./page_p33');

const NAME_RE = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
const MARKER = '.p33-reffix-page';
const DEFAULT_PY = 'C:\\Work\\SideProject\\yakuru-image-samples\\manga-local-venv\\Scripts\\python.exe';
// 裁圖：框四周多留 30%（至少 12 px）；顯示時短邊放大到約 300 px、長邊最多 620 px、最多放大 8 倍
const PAD_FRAC = 0.3; const PAD_MIN = 12;
const SHORT_TARGET = 300; const LONG_MAX = 620; const UPSCALE_MAX = 8;

// 給使用者看的白話理由（修正檔的 why 偏技術）。沒有列在這裡的塊用修正檔的 why（並印注意）。
const PLAIN_WHY = {
  'bw1-spread#7': '原本把手寫的一條長波浪線看成「くへ」兩個字；圖上其實是「ば」後面拉長音的波浪線（「ばーか」拉長來說）。拿不準的是波浪號該寫幾個：線大約兩個字長，先寫兩個「〜」；也可能只該寫一個。',
  'cw-keroro-p12#18': '字非常小（大約 7 個像素高）。最後一筆是一條細長的直線，放大看下面沒有驚嘆號的點，所以先寫成長音「ー」。也可能原本的「！」才對（點太小印不出來），或那條線其實是畫的一部分、不是字。',
  'cw-kaito-p08#1': '「ん」後面是一條很長的毛筆波浪線，長度大約三個字。原本只寫一個「〜」；照長度算是三個（和另一塊拉長音的寫法一致）。波浪號要寫幾個，圖上其實定不出來，也可以改成這塊不計分。',
  'cw-keroro-p12#5': '兩行「ゲロゲロ…」的上下被格子的邊框切掉，最上面和最下面的字只剩一半。被切掉一半的字算不算，圖上定不出唯一的答案（會差 4 個字），所以這塊之後不拿來算分。',
  'L548#2': '圖上開頭有一個結巴的「よ」（「よ　よろしく」），原本漏了這個字。',
  'L548#6': '句尾是波浪號「〜」（有兩個彎，和同一頁「ませ〜」的寫法一樣），不是平假名「く」（「く」只有一個折角）。',
  'bw1-spread#18': '原本沒有填原文（不計分）。小泡泡裡手寫的「め」加三個點看得清楚，補上原文。',
  'jp1-sfx#2': '這一塊的括號是單線的「」，同一頁別的塊才是雙線的『』。原本寫成雙線。',
  'cw-cheat-p08#2': '人名「りん」圖上是「凜」（右下是「禾」），不是「凛」（右下是「示」）。同一部作品另一頁字比較大的地方看得更清楚，寫法一樣。',
  'cw-cheat-p14#7': '人名「りん」圖上是「凜」（右下是「禾」），不是「凛」（右下是「示」）。',
  'cw-keroro-p19#8': '第二、三個字右上角是小圓圈（゜），不是兩點（゛），所以是「ぴ」「パ」，不是「び」「バ」。',
  'cw-hbr4-p07#17': '句尾「からぁ」後面的長線量起來有四個字長，原本只寫兩個「―」，少寫兩個。',
  'cw-keroro-p08#16': '左邊那行的波浪線量起來有三個字長，原本只寫兩個「〜」，少寫一個。',
  // 修框（文字沒改）
  'cw-keroro-p12#8': '原本的框底太高，好幾行最後的字（「事」「いにさ」「か」「こない」）在框外。把框往下放大到包住整段字。',
  'cw-kaito-p03#5': '原本的框底切掉最後的「を」，左邊也切到最左一行字的邊。把框往下、往左放大。',
  'cw-kaito-p03#6': '原本的框左邊切在「擁」字中間（只框到右邊三分之二），把框往左放大到包住「擁し」那一行。',
  'cw-kingyo-p26#3': '原本的框底切掉「て」的下半，把框往下放大。',
  'cw-heian-p07#3': '原本的框頂太低，「言」和兩個「「」的上緣在框外，把框往上放大。',
  'cw-heian-p09#9': '原本的框右邊切在最後的「)」中間，把框往右放大一點。',
};

const TYPES = [
  { key: 'unsure', label: '拿不準', desc: '圖上有兩種可能，先照比較像的填。最需要你看一眼。' },
  { key: 'null', label: '改不計分', desc: '圖上定不出唯一的寫法，這塊之後不拿來算分。' },
  { key: 'box', label: '修框', desc: '文字沒錯，原本的框切到字，把框放大。' },
  { key: 'sure', label: '確定', desc: '圖上看得清楚，直接改。' },
];

const USAGE = '用法：node page_reffix.js --set <樣本根> [--before ref-before-p33-fix] [--fixes p33-reffix/applied] [--rows-set <樣本根>\\p33-root] [--rows-run <run>] [--out p33-reffix] [--py <python.exe>] [--no-images]';
class UsageError extends Error {}
// 讀字對照頁（四個模型、兩模型）的輸出資料夾名：頁首連結用（相對路徑）
const READ_OUT = 'p33-read'; const AB_OUT = 'p33-read-ab';

function parseArgs(argv) {
  const o = {};
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--no-images') { o.noImages = true; continue; }
    const m = /^--(set|before|fixes|out|py|rows-set|rows-run)$/.exec(argv[i]);
    if (!m) throw new UsageError(`不認得的參數：${argv[i]}`);
    if (i + 1 >= argv.length) throw new UsageError(`${argv[i]} 要給值`);
    o[m[1]] = argv[++i];
  }
  return o;
}

const readJson = (f) => JSON.parse(fs.readFileSync(f, 'utf8').replace(/^\uFEFF/, ''));
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const safeName = (s) => String(s).replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 80);
const inside = (root, rel) => {
  const p = path.resolve(root, rel);
  if (path.relative(root, p).startsWith('..') || path.isAbsolute(path.relative(root, p))) throw new UsageError(`${rel} 要在樣本根底下`);
  return p;
};

function loadDir(dir) {
  const out = {};
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.json')).sort()) out[f.slice(0, -5)] = readJson(path.join(dir, f));
  return out;
}

// ---------- 資料 ----------
function build(root, beforeDir, fixDir) {
  const pagesDoc = readJson(path.join(root, 'pages.json'));
  const pages = new Map((pagesDoc.pages || pagesDoc).map((p) => [p.id, p]));
  const before = loadDir(beforeDir); const after = loadDir(path.join(root, 'ref'));
  const notes = [];
  const fixFiles = fs.readdirSync(fixDir).filter((x) => x.endsWith('.json')).sort();
  if (!fixFiles.length) throw new UsageError(`${fixDir} 裡沒有修正檔`);
  const fixes = new Map(); // 'page#id' → fix（後面的檔蓋前面的，同 reffix.py）
  for (const f of fixFiles) for (const fx of readJson(path.join(fixDir, f)).blocks) fixes.set(`${fx.page}#${fx.id}`, { ...fx, file: f });
  const blk = (docs, pid, id) => (docs[pid] ? docs[pid].blocks.find((b) => b.id === id) : undefined);
  const cards = [];
  let unchanged = 0; let metaOnly = 0;
  for (const [key, fx] of fixes) {
    const b0 = blk(before, fx.page, fx.id); const b1 = blk(after, fx.page, fx.id);
    if (!b0 || !b1) { notes.push(`${key}：修前或修後找不到這塊`); continue; }
    if (fx.changed !== true) {
      unchanged++;
      if (b0.dir !== b1.dir || b0.note !== b1.note) metaOnly++;
      if (b0.text !== b1.text) notes.push(`${key}：修正檔 changed 不是 true，但修前修後的字不同`);
      continue;
    }
    if (b1.text !== fx.text) notes.push(`${key}：修後的字（${JSON.stringify(b1.text)}）和修正檔的 text（${JSON.stringify(fx.text)}）不同`);
    if (b0.text !== fx.was) notes.push(`${key}：修前的字（${JSON.stringify(b0.text)}）和修正檔的 was（${JSON.stringify(fx.was)}）不同`);
    const type = b1.text === null ? 'null' : fx.sure === false ? 'unsure' : 'sure';
    cards.push({ key, page: fx.page, id: fx.id, type, before: b0.text, after: b1.text, boxBefore: b0.box, boxAfter: b1.box, why: PLAIN_WHY[key] || fx.why || '' });
    if (!PLAIN_WHY[key]) notes.push(`${key}：沒有白話理由，用修正檔的 why`);
  }
  // 修框：修前修後 box 不同的塊（不管有沒有在修正檔）
  for (const pid of Object.keys(after).sort()) {
    for (const b1 of after[pid].blocks) {
      const b0 = blk(before, pid, b1.id);
      if (!b0 || JSON.stringify(b0.box) === JSON.stringify(b1.box)) continue;
      const key = `${pid}#${b1.id}`;
      if (b0.text !== b1.text) notes.push(`${key}：框和字都改了（這頁把它列在修框，字的差別另見文字欄）`);
      cards.push({ key, page: pid, id: b1.id, type: 'box', before: b0.text, after: b1.text, boxBefore: b0.box, boxAfter: b1.box, why: PLAIN_WHY[key] || '' });
      if (!PLAIN_WHY[key]) notes.push(`${key}：修框沒有白話理由`);
    }
  }
  // 參考答案的其他差別（不在修正檔、也不是框）：只核對、印注意
  for (const pid of Object.keys(after)) {
    if (!before[pid]) { notes.push(`${pid}：修前沒有這頁`); continue; }
    for (const b1 of after[pid].blocks) {
      const b0 = blk(before, pid, b1.id);
      const key = `${pid}#${b1.id}`;
      if (b0 && b0.text !== b1.text && !(fixes.has(key) && fixes.get(key).changed === true)) notes.push(`${key}：字改了但修正檔沒有這條（沒列進頁面）`);
    }
  }
  const order = Object.fromEntries(TYPES.map((t, i) => [t.key, i]));
  const pageOrder = new Map([...pages.keys()].map((id, i) => [id, i]));
  cards.sort((a, b) => order[a.type] - order[b.type] || (pageOrder.get(a.page) ?? 1e9) - (pageOrder.get(b.page) ?? 1e9) || a.id - b.id);
  for (const c of cards) {
    const p = pages.get(c.page);
    if (!p) { notes.push(`${c.key}：pages.json 沒有這頁`); continue; }
    c.pageInfo = p;
  }
  return { cards: cards.filter((c) => c.pageInfo), unchanged, metaOnly, notes, fixFiles };
}

// 列編號：R＝page_p33.js 的 rowIndex(算分樣本根, 第一欄 run)。查到＝c.row { no, refIds }；
// 查不到＝四個模型那頁、兩模型頁都不列這一塊，c.unlisted 寫白話原因（看算分樣本根的參考檔）。
function attachRows(cards, R, rowsRoot, notes) {
  const docs = {};
  const refOf = (pid) => {
    if (!(pid in docs)) { const f = path.join(rowsRoot, 'ref', `${pid}.json`); docs[pid] = fs.existsSync(f) ? readJson(f) : null; }
    return docs[pid];
  };
  for (const c of cards) {
    const doc = refOf(c.page);
    const rb = doc ? doc.blocks.find((b) => String(b.id) === String(c.id)) : undefined;
    if (!rb) notes.push(`${c.key}：算分用的參考檔（${rowsRoot}\\ref）沒有這塊`);
    else if (rb.text !== c.after || JSON.stringify(rb.box) !== JSON.stringify(c.boxAfter)) notes.push(`${c.key}：算分用的參考檔和 ref\\ 的這塊不同（字或框），列編號可能對不上——先重建 p33-root`);
    const hit = R.idx.get(`${c.page}#${c.id}`);
    if (hit) { c.row = { no: hit.no, refIds: hit.refIds }; continue; }
    c.row = null;
    c.unlisted = !rb ? '算分用的參考檔沒有這塊' : typeof rb.text !== 'string' || rb.text === '' ? '這塊沒有原文、不計分' : rb.translate !== true ? '這塊是不用翻的字' : '這塊沒有拿來算分';
  }
}

// ---------- 裁圖 ----------
const unionBox = (bs) => [Math.min(...bs.map((b) => b[0])), Math.min(...bs.map((b) => b[1])), Math.max(...bs.map((b) => b[2])), Math.max(...bs.map((b) => b[3]))];
function regionFor(box, W, H) {
  const w = box[2] - box[0]; const h = box[3] - box[1];
  const mx = Math.max(PAD_FRAC * w, PAD_MIN); const my = Math.max(PAD_FRAC * h, PAD_MIN);
  return [Math.max(0, Math.floor(box[0] - mx)), Math.max(0, Math.floor(box[1] - my)), Math.min(W, Math.ceil(box[2] + mx)), Math.min(H, Math.ceil(box[3] + my))];
}
function sizes(region) {
  const w = region[2] - region[0]; const h = region[3] - region[1];
  let s = SHORT_TARGET / Math.min(w, h);
  if (Math.max(w, h) * s > LONG_MAX) s = LONG_MAX / Math.max(w, h);
  s = Math.min(s, UPSCALE_MAX);
  const store = 2 * s; // 存顯示的 2 倍（手機高解析螢幕上小字比較銳利；放大的部分在 Pillow 用 LANCZOS 內插，比瀏覽器放大清楚）
  return { dw: Math.round(w * s), dh: Math.round(h * s), sw: Math.max(1, Math.round(w * store)), sh: Math.max(1, Math.round(h * store)), scale: s };
}
// 修框：框邊移動 ≥ ZOOM_MIN px 的那幾邊，各另裁一張「修改處放大」：沿著那條邊（兩端多留 ZOOM_PAD），
// 往框外多留 ZOOM_PAD、往框內多留 ZOOM_IN（看得到被切的字）
const ZOOM_MIN = 4; const ZOOM_PAD = 16; const ZOOM_IN = 36;
const SIDE_LABEL = { top: '框頂', bottom: '框底', left: '左邊', right: '右邊' };
function zoomRegions(o, n, W, H) {
  const out = [];
  const clamp = (r) => [Math.max(0, r[0]), Math.max(0, r[1]), Math.min(W, r[2]), Math.min(H, r[3])];
  const P = ZOOM_PAD; const I = ZOOM_IN;
  const x0 = Math.min(o[0], n[0]) - P; const x1 = Math.max(o[2], n[2]) + P; const y0 = Math.min(o[1], n[1]) - P; const y1 = Math.max(o[3], n[3]) + P;
  if (Math.abs(n[1] - o[1]) >= ZOOM_MIN) out.push({ side: 'top', region: clamp([x0, Math.min(o[1], n[1]) - P, x1, Math.max(o[1], n[1]) + I]) });
  if (Math.abs(n[3] - o[3]) >= ZOOM_MIN) out.push({ side: 'bottom', region: clamp([x0, Math.min(o[3], n[3]) - I, x1, Math.max(o[3], n[3]) + P]) });
  if (Math.abs(n[0] - o[0]) >= ZOOM_MIN) out.push({ side: 'left', region: clamp([Math.min(o[0], n[0]) - P, y0, Math.max(o[0], n[0]) + I, y1]) });
  if (Math.abs(n[2] - o[2]) >= ZOOM_MIN) out.push({ side: 'right', region: clamp([Math.min(o[2], n[2]) - I, y0, Math.max(o[2], n[2]) + P, y1]) });
  return out;
}
function planImages(root, cards) {
  const crops = [];
  for (const c of cards) {
    const p = c.pageInfo;
    const src = path.join(root, ...String(p.file).split('/'));
    const R = regionFor(c.type === 'box' ? unionBox([c.boxBefore, c.boxAfter]) : c.boxAfter, p.w, p.h);
    const sz = sizes(R);
    c.img = { out: `img/${safeName(c.page)}-${c.id}.jpg`, ...sz };
    const boxes = c.type === 'box' ? [{ box: c.boxBefore, style: 'old' }, { box: c.boxAfter, style: 'new' }] : [{ box: c.boxAfter, style: 'thin' }];
    crops.push({ out: c.img.out, src, w: p.w, h: p.h, region: R, sw: sz.sw, sh: sz.sh, boxes });
    c.zooms = [];
    if (c.type === 'box') {
      for (const z of zoomRegions(c.boxBefore, c.boxAfter, p.w, p.h)) {
        const zs = sizes(z.region);
        const out = `img/${safeName(c.page)}-${c.id}-${z.side}.jpg`;
        c.zooms.push({ out, label: SIDE_LABEL[z.side], ...zs });
        crops.push({ out, src, w: p.w, h: p.h, region: z.region, sw: zs.sw, sh: zs.sh, boxes });
      }
    }
  }
  crops.sort((a, b) => (a.src < b.src ? -1 : a.src > b.src ? 1 : 0));
  return { version: 1, quality: 88, crops };
}

// ---------- 修前／修後標色 ----------
// align(修前, 修後)：sub＝這個字改成別的字、ins＝修後加上的字、del＝修前有、修後拿掉的字（page_p33.js 的對齊，距離相同時相同字最多）
function diffHtml(before, after) {
  if (before === null || after === null) {
    const none = '<span class="none">（沒有原文，不計分）</span>';
    return {
      b: before === null ? none : `<span class="${after === null ? 'dl' : ''}">${esc(before)}</span>`,
      a: after === null ? none : `<span class="ad">${esc(after)}</span>`,
      what: before === null ? `補上原文「${esc(after)}」` : '整塊改成不計分',
    };
  }
  const { ops } = align(before, after);
  const B = []; const A = []; const what = [];
  let k = 0;
  while (k < ops.length) {
    const op = ops[k].op; let e = k;
    while (e < ops.length && ops[e].op === op) e++;
    const seg = ops.slice(k, e);
    const r = seg.map((x) => x.ref || '').join(''); const g = seg.map((x) => x.got || '').join('');
    if (op === 'eq') { B.push(esc(g)); A.push(esc(g)); }
    else if (op === 'sub') {
      B.push(`<span class="ch">${esc(r)}</span>`); A.push(`<span class="ch">${esc(g)}</span>`);
      what.push(seg.map((x) => `<span class="q">${esc(x.ref)}</span> 改成 <span class="q">${esc(x.got)}</span>`).join('、'));
    } else if (op === 'ins') { A.push(`<span class="ad">${esc(g)}</span>`); what.push(`加上 <span class="q">${esc(g)}</span>`); }
    else { B.push(`<span class="dl">${esc(r)}</span>`); what.push(`拿掉 <span class="q">${esc(r)}</span>`); }
    k = e;
  }
  return { b: B.join(''), a: A.join(''), what: what.join('；') };
}

// ---------- HTML ----------
const CSS = `
:root{--bg:#fff;--fg:#1d1d1f;--mut:#5e5e66;--line:#d4d4da;--card:#f6f6f8;--th:#ececf0;--blue:#1e6fff;
--chbg:#ffe7a8;--chbd:#b07800;--adbg:#d4f5dd;--adbd:#178a3a;--dlbg:#ffdcdc;--dlbd:#d01c1c;--qbg:#fff;--qbd:#b8b8c2;
--t-unsure:#b26b00;--t-null:#5b5b66;--t-box:#1e5fd0;--t-sure:#17803a}
@media (prefers-color-scheme:dark){:root{--bg:#16171a;--fg:#e8e8ec;--mut:#a3a3ab;--line:#3a3b42;--card:#202127;--th:#2a2b31;--blue:#6aa3ff;
--chbg:#5a4510;--chbd:#f0b840;--adbg:#163d22;--adbd:#56d47e;--dlbg:#5a1f24;--dlbd:#ff7a7a;--qbg:#26272d;--qbd:#5a5b64;
--t-unsure:#d58a1a;--t-null:#7a7a86;--t-box:#3d7ae6;--t-sure:#2c9a50}}
*{box-sizing:border-box}
html{-webkit-text-size-adjust:100%}
body{margin:0;padding:12px 16px 48px;background:var(--bg);color:var(--fg);font:15px/1.65 system-ui,-apple-system,"Segoe UI","Noto Sans TC","Microsoft JhengHei",sans-serif;overflow-x:hidden}
main{max-width:1100px;margin:0 auto}
h1{font-size:21px;margin:6px 0 8px;line-height:1.35}
h2{font-size:18px;margin:28px 0 4px;padding-top:10px;border-top:2px solid var(--line)}
p{margin:6px 0}
.intro{max-width:46em}
.intro ul{margin:4px 0;padding-left:1.3em}
.intro li{margin:4px 0}
code{font-size:13px;background:var(--card);border:1px solid var(--line);border-radius:4px;padding:0 4px;overflow-wrap:anywhere}
.jp{font-family:"Noto Sans JP","Yu Gothic UI","Yu Gothic","Meiryo","Hiragino Sans",system-ui,sans-serif}
.tag{display:inline-block;color:#fff;border-radius:5px;padding:0 8px;font-weight:700;font-size:13.5px;line-height:1.7;white-space:nowrap}
.tag.unsure{background:var(--t-unsure)}.tag.null{background:var(--t-null)}.tag.box{background:var(--t-box)}.tag.sure{background:var(--t-sure)}
.ch,.ad,.dl{border-radius:4px;padding:0 2px;margin:0 1px}
.ch{background:var(--chbg);box-shadow:inset 0 -3px 0 var(--chbd)}
.ad{background:var(--adbg);outline:2px solid var(--adbd);outline-offset:-2px}
.dl{background:var(--dlbg);outline:2px dashed var(--dlbd);outline-offset:-2px}
.none{color:var(--mut);font-style:italic;font-size:15px}
.q{display:inline-block;min-width:1.5em;text-align:center;background:var(--qbg);border:1px solid var(--qbd);border-radius:4px;padding:0 4px;margin:0 1px;line-height:1.4}
.legend{display:flex;flex-wrap:wrap;gap:6px 16px;margin:8px 0;padding:8px 10px;background:var(--card);border:1px solid var(--line);border-radius:8px}
.legend span.it{white-space:nowrap}
.legend .jp{font-size:18px}
.toc{display:flex;flex-wrap:wrap;gap:8px;margin:10px 0}
.toc a{color:inherit;text-decoration:none;border:1px solid var(--line);border-radius:8px;padding:4px 10px;background:var(--card)}
.gdesc{color:var(--mut);margin:0 0 6px}
.card{border:1px solid var(--line);border-radius:10px;padding:12px;margin:12px 0;display:grid;grid-template-columns:auto minmax(0,1fr);gap:12px 18px;align-items:start}
.card .hd{grid-column:1/-1;display:flex;flex-wrap:wrap;gap:4px 10px;align-items:center}
.card .hd .rn{font-weight:700;font-size:16.5px;white-space:nowrap}
.card .hd .nl{font-weight:600;font-size:14px}
.card .hd .nm{font-weight:600}
.card .hd .id{color:var(--mut);font-size:12.5px}
.lnk{margin:4px 0 10px;padding:6px 10px;border:1px solid var(--line);border-radius:8px;background:var(--card);max-width:46em}
.lnk a{color:var(--blue);font-weight:600}
.nb{display:inline-block}
.card .pics{min-width:0;max-width:100%}
.card figure{margin:0;min-width:0;max-width:100%}
.card img{display:block;max-width:100%;height:auto;border:1px solid var(--line);background:#fff}
.card figcaption{font-size:12.5px;color:var(--mut);margin-top:3px}
.zooms{display:flex;flex-wrap:wrap;gap:10px;margin-top:10px}
.zooms figure.zm{width:auto;max-width:100%}
.tx{min-width:0}
.row{margin:0 0 10px}
.lab{font-size:13px;font-weight:700;color:var(--mut)}
.t{font-size:23px;line-height:1.7;word-break:break-all;overflow-wrap:anywhere}
.same{font-size:15px;color:var(--mut)}
.what{font-size:14.5px;margin:2px 0 8px}
.why{font-size:14.5px;border-left:3px solid var(--line);padding-left:10px;margin-top:6px}
.small{font-size:13px}
footer{margin-top:32px;border-top:1px solid var(--line);padding-top:10px;color:var(--mut);font-size:14px}
@media (max-width:760px){
  body{padding-left:16px;padding-right:16px}
  .card{display:block;padding:10px}
  .card .hd{margin-bottom:8px}
  .card .pics{margin-bottom:10px}
  .t{font-size:22px}
}
`;

const fmtScale = (s) => (s >= 1 ? s.toFixed(1) : s.toFixed(2));
// 格子標題的「頁 #N」（和另兩頁同一套列編號）＋參考檔區塊 id 小字
function rowLabelHtml(c) {
  const pid = `<span class="pid">${esc(c.page)}</span>`;
  if (!c.row) {
    return `<span class="rn">${pid}</span><span class="nl">（對照頁不列這一塊：${esc(c.unlisted)}）</span>`;
  }
  return `<span class="rn">${pid} #${c.row.no}</span>`;
}
function refIdHtml(c) {
  const many = c.row && c.row.refIds.length > 1;
  return `<span class="id">參考檔區塊 ${esc(c.id)}${many ? `（#${c.row.no} 這一列是區塊 ${c.row.refIds.map(esc).join('、')} 合起來）` : ''}</span>`;
}
const shortRef = (c) => (c.row ? `${c.page} #${c.row.no}` : `${c.page} 參考檔區塊 ${c.id}`);

function cardHtml(c) {
  const t = TYPES.find((x) => x.key === c.type);
  const p = c.pageInfo;
  const work = p.work ? esc(p.work) : (p.set === 'old10' ? '早期試驗用的頁（沒有記作品名）' : '（沒有記作品名）');
  const capBox = c.type === 'box'
    ? '紅色虛線＝修前的框，綠色實線＝修後的框（兩個框重疊的邊只看得到綠線）。'
    : '藍色細線＝這一塊的框（只是標出位置，這次沒改框）。';
  let textPart;
  if (c.type === 'box') {
    textPart = `<div class="row"><div class="lab">文字</div><div class="t jp">${c.after === null ? '<span class="none">（沒有原文，不計分）</span>' : esc(c.after)}</div>
<div class="same">文字沒改，只改了框。</div></div>`;
  } else {
    const d = diffHtml(c.before, c.after);
    textPart = `<div class="row"><div class="lab">修前</div><div class="t jp">${d.b}</div></div>
<div class="row"><div class="lab">修後</div><div class="t jp">${d.a}</div></div>
<div class="what jp"><span class="lab">改了什麼：</span>${d.what}</div>`;
  }
  return `<section class="card" id="c-${esc(safeName(c.key))}">
<div class="hd"><span class="tag ${c.type}">${t.label}</span>${rowLabelHtml(c)}<span class="nm jp">${work}</span>${refIdHtml(c)}</div>
<div class="pics" style="width:${Math.max(c.img.dw, 240, ...c.zooms.map((z) => z.dw))}px"><figure><img src="${esc(c.img.out)}" width="${c.img.dw}" height="${c.img.dh}" alt="${esc(shortRef(c))} 的原圖放大" loading="lazy"><figcaption>原圖放大約 ${fmtScale(c.img.scale)} 倍。${capBox}</figcaption></figure>${c.zooms.length ? `
<div class="zooms">${c.zooms.map((z) => `<figure class="zm"><img src="${esc(z.out)}" width="${z.dw}" height="${z.dh}" alt="${esc(z.label)}放大" loading="lazy"><figcaption>${esc(z.label)}再放大（約 ${fmtScale(z.scale)} 倍）</figcaption></figure>`).join('')}</div>` : ''}</div>
<div class="tx">${textPart}<div class="why"><span class="lab">理由：</span>${esc(c.why)}</div></div>
</section>`;
}

function html(data, meta) {
  const groups = TYPES.map((t) => ({ ...t, cards: data.cards.filter((c) => c.type === t.key) })).filter((g) => g.cards.length);
  const nText = data.cards.filter((c) => c.type !== 'box').length;
  const ex = data.cards.find((c) => c.row);
  const exTxt = ex ? `<code>${esc(shortRef(ex))}</code>` : '<code>頁名 #編號</code>';
  const nUnlisted = data.cards.filter((c) => !c.row).length;
  const body = groups.map((g) => `<h2 id="g-${g.key}"><span class="tag ${g.key}">${g.label}</span>　${g.cards.length} 塊</h2>
<p class="gdesc">${esc(g.desc)}</p>
${g.cards.map((c) => cardHtml(c)).join('\n')}`).join('\n');
  return `<!doctype html>
<html lang="zh-Hant"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light dark">
<title>參考答案修正前後對照</title>
<style>${CSS}</style></head>
<body><main>
<h1>參考答案修正前後對照</h1>
<p class="lnk"><span class="nb">同一塊字的編號和這兩頁相同：</span><span class="nb"><a href="../${READ_OUT}/index.html">四個模型對照頁</a></span><span class="sep">・</span><span class="nb"><a href="../${AB_OUT}/index.html">兩個模型對照頁</a></span></p>
<div class="intro">
<p>比較讀字模型之前，要先有一份「標準答案」：每一塊字的位置（框）和正確的日文。拿模型讀出來的字和它比，才能算誰讀得準。
這次比模型前把標準答案對著原圖重新校了一遍，發現有些塊寫錯了，已經改掉。這頁列出<b>每一塊改了什麼</b>，讓你自己比對。</p>
<p><b>怎麼看：</b>每一格是一塊字——上面是類型、頁名和編號（例：${exTxt}）；左邊（手機在上面）是原圖放大；右邊是修前、修後的文字，改到的字有標色；最下面是為什麼改。</p>
<p><b>編號：</b>「頁名 #編號」和四個模型對照頁、兩個模型對照頁是<b>同一套</b>——到那兩頁的同一頁找同一個 #編號，就是同一塊字。
四個模型那頁預設只顯示有模型讀錯的塊，找不到時把上方的「顯示」改成「全部」；兩個模型那頁只列兩個模型讀得不一樣的塊，那頁沒有這個編號＝兩個模型讀得一樣。${nUnlisted ? `
有 ${nUnlisted} 塊那兩頁不列（例如改成不計分的），格子上寫「對照頁不列這一塊」。` : ''}
編號旁邊的小字「參考檔區塊 N」是參考答案檔案裡的編號，給我們對檔用，看的時候不用管它。</p>
<ul>
${TYPES.map((t) => `<li><span class="tag ${t.key}">${t.label}</span>　${esc(t.desc)}</li>`).join('\n')}
</ul>
<div class="legend"><span class="it">標色：</span>
<span class="it"><span class="jp"><span class="ch">字</span></span> 改掉的字（修前）／改成的字（修後）</span>
<span class="it"><span class="jp"><span class="ad">字</span></span> 加上的字（只出現在修後）</span>
<span class="it"><span class="jp"><span class="dl">字</span></span> 拿掉的字（只出現在修前）</span></div>
<p>修前的版本整份備份在樣本資料夾的 <code>${esc(meta.beforeName)}</code> 資料夾（<code>${esc(meta.beforePath)}</code>），隨時可以還原。</p>
<p><b>怎麼回覆：</b>覺得哪一塊改得不對、或拿不準的那幾塊你認為該怎麼寫，到「P3 報告」的 <b>A8</b> 那一行留言，或直接在對話裡說，
寫「頁名 #編號 應該怎麼寫」就好（例：${ex ? `<code>${esc(shortRef(ex))} 應該寫成…</code>` : '<code>頁名 #編號 應該寫成…</code>'}）。對照頁不列的塊沒有 # 編號，寫頁名和「參考檔區塊」的數字。</p>
</div>
<nav class="toc">${groups.map((g) => `<a href="#g-${g.key}"><span class="tag ${g.key}">${g.label}</span> ${g.cards.length} 塊</a>`).join('')}</nav>
${body}
<footer>
<p>共 ${data.cards.length} 格：改字 ${nText - groups.filter((g) => g.key === 'null').reduce((s, g) => s + g.cards.length, 0)} 塊（其中拿不準 ${data.cards.filter((c) => c.type === 'unsure').length} 塊）、改不計分 ${data.cards.filter((c) => c.type === 'null').length} 塊、修框 ${data.cards.filter((c) => c.type === 'box').length} 塊。</p>
<p>另外看過、不用改的有 ${data.unchanged} 塊${data.metaOnly ? `（其中 ${data.metaOnly} 塊只補了分類標記：直書或橫書、在不在對話框裡；只影響分項統計，字沒改）` : ''}。</p>
<p class="small">資料來源：修前 <code>${esc(meta.beforeName)}\\</code>、修後 <code>ref\\</code>、類型與理由 <code>${esc(meta.fixRel)}\\</code>（${esc(data.fixFiles.join('、'))}）；
列編號由 <code>page_p33.js</code> 的 <code>rowIndex()</code> 算（算分樣本根 <code>${esc(meta.rowsSet)}</code>、第一欄 <code>${esc(meta.rowsRun)}</code>，和兩個對照頁同一支函式）。產生：${esc(meta.generatedAt)}，<code>page_reffix.js</code>。</p>
</footer>
</main></body></html>
`;
}

// ---------- 輸出資料夾 ----------
function prepareOut(dir) {
  if (fs.existsSync(dir)) {
    if (!fs.lstatSync(dir).isDirectory()) throw new Error(`${dir} 不是資料夾`);
    const entries = fs.readdirSync(dir);
    if (entries.length && !entries.includes(MARKER)) throw new Error(`${dir} 已有東西但不是這支產的（沒有 ${MARKER}），不覆寫`);
    const mf = path.join(dir, '_manifest.json');
    if (fs.existsSync(mf)) {
      for (const rel of readJson(mf).files || []) {
        if (typeof rel !== 'string' || !/^img\/[A-Za-z0-9._-]+\.jpg$|^(index\.html|_job\.json)$/.test(rel)) continue;
        const f = path.join(dir, ...rel.split('/'));
        if (fs.existsSync(f) && fs.lstatSync(f).isFile()) fs.unlinkSync(f);
      }
    }
  }
  fs.mkdirSync(path.join(dir, 'img'), { recursive: true });
  fs.writeFileSync(path.join(dir, MARKER), 'page_reffix.js 的輸出資料夾（重跑會刪 _manifest.json 列的檔再重寫）\n', 'utf8');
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
  if (!o.set) throw new UsageError('要給 --set（樣本根，不是 p33-root）');
  const root = path.resolve(o.set);
  if (!fs.existsSync(path.join(root, 'pages.json'))) throw new UsageError(`找不到 ${path.join(root, 'pages.json')}`);
  const beforeName = o.before || 'ref-before-p33-fix';
  const fixRel = o.fixes || path.join('p33-reffix', 'applied');
  const beforeDir = inside(root, beforeName); const fixDir = inside(root, fixRel);
  if (!fs.existsSync(beforeDir)) throw new UsageError(`找不到修前的參考答案 ${beforeDir}（--set 要給樣本根）`);
  if (!fs.existsSync(fixDir)) throw new UsageError(`找不到修正檔資料夾 ${fixDir}`);
  const outName = o.out || 'p33-reffix';
  if (!NAME_RE.test(outName)) throw new UsageError('--out 只能用英數字與 . _ -');
  const rowsRoot = path.resolve(o['rows-set'] || path.join(root, 'p33-root'));
  if (!fs.existsSync(path.join(rowsRoot, 'pages.json'))) throw new UsageError(`找不到 ${path.join(rowsRoot, 'pages.json')}（--rows-set 要給算分用的樣本根，和四個模型那頁的 --set 相同）`);
  if (o['rows-run'] && !NAME_RE.test(o['rows-run'])) throw new UsageError('--rows-run 只能用英數字與 . _ -');
  const data = build(root, beforeDir, fixDir);
  const R = rowIndex(rowsRoot, o['rows-run']);
  for (const w of R.warnings) data.notes.push(`列編號：${w}`);
  attachRows(data.cards, R, rowsRoot, data.notes);
  const job = planImages(root, data.cards);
  const outDir = path.join(root, 'out', outName);
  prepareOut(outDir);
  const files = ['index.html', '_job.json', ...job.crops.map((c) => c.out)];
  fs.writeFileSync(path.join(outDir, '_manifest.json'), `${JSON.stringify({ version: 1, files }, null, 1)}\n`, 'utf8');
  fs.writeFileSync(path.join(outDir, '_job.json'), `${JSON.stringify(job)}\n`, 'utf8');
  const meta = {
    beforeName: path.basename(beforeDir), beforePath: beforeDir, fixRel, generatedAt: new Date().toLocaleString('zh-TW', { hour12: false }),
    rowsSet: path.relative(root, rowsRoot) || '.', rowsRun: R.run,
  };
  fs.writeFileSync(path.join(outDir, 'index.html'), html(data, meta), 'utf8');
  const count = (t) => data.cards.filter((c) => c.type === t).length;
  console.log(`格數 ${data.cards.length}：拿不準 ${count('unsure')}、改不計分 ${count('null')}、修框 ${count('box')}、確定 ${count('sure')}；看過不用改 ${data.unchanged}（只補分類標記 ${data.metaOnly}）→ ${outDir}`);
  console.log(`列編號（${meta.rowsSet}、${R.run}）：${data.cards.map((c) => (c.row ? `${c.page}#${c.id}→#${c.row.no}` : `${c.page}#${c.id}→不列`)).join(' ')}`);
  let code = 0;
  if (o.noImages) {
    console.log(`--no-images：圖還沒產。接著跑：\n  "${o.py || DEFAULT_PY}" -I -B "${path.join(__dirname, 'page_reffix_crops.py')}" --job "${path.join(outDir, '_job.json')}" --out-dir "${outDir}"`);
  } else {
    const py = o.py || DEFAULT_PY;
    const r = spawnSync(py, ['-I', '-B', path.join(__dirname, 'page_reffix_crops.py'), '--job', path.join(outDir, '_job.json'), '--out-dir', outDir], { stdio: 'inherit' });
    if (r.error) { console.error(`跑不了 Python（${py}）：${r.error.message}`); code = 1; } else if (r.status !== 0) code = 1;
    console.log(`輸出大小 ${(dirBytes(outDir) / 1048576).toFixed(2)} MB`);
  }
  for (const nt of data.notes) console.log(`注意：${nt}`);
  return code || (data.notes.length ? 1 : 0);
}

if (require.main === module) {
  try { process.exitCode = main(process.argv.slice(2)); } catch (e) {
    if (e instanceof UsageError) { console.error(`${e.message}\n\n${USAGE}`); process.exitCode = 2; }
    else { console.error(e && e.stack ? e.stack : String(e)); process.exitCode = 1; }
  }
}

module.exports = { diffHtml, build, attachRows, sizes, regionFor };
