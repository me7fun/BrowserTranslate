#!/usr/bin/env node
// P3-3 讀字模型的最終數字表（一個指令重算）：對固定的一組讀字 run 用 analyze.js 的算法（score.js 的讀字群組）重算，
// 寫 <樣本根>/out/<--out>/summary.json 與 summary.md。數字一律從結果檔重算，不抄。
//
//   node yakuru/tools/manga-ocr-models/summary.js --set <樣本根>\p33-root --out p33-summary [--mix p33-mix-best-vl-cq] [--orig <樣本根>] [--sure <樣本根>\p33-root-sure]
//
// 表 1 主要結論（輸入 best）、表 2 讀字本身（輸入 ref）、表 3 各輸入的排版字 CER、表 4 兩兩差、表 5 效果小表、
// 表 6 找字框套疊去重（mix.py dedupe 寫的 -dd* run；有才算）、表 7 參考原文修正的影響（原始 ref／只套確定的／全套）。
// 各表下列出計分範圍不一致的 run。
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const A = require('./analyze');
const S = require('../manga-compare/score');

const NAME_RE = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
const DEFAULT_MIX = 'p33-mix-best-vl-cq';
const MODELS = [
  { key: 'mangaocr', label: 'manga-ocr' },
  { key: 'paddlevl', label: 'PaddleOCR-VL 1.5' },
  { key: 'mit48px', label: 'mit48px（GPL，比對組）' },
  { key: 'rapidocr', label: 'RapidOCR' },
];
// 表 3 的輸入；PaddleOCR-VL 沒跑 pad 0 的 t04tight／tight／mergetight，只跑了 pad4（另列註腳，不填進格子）
const INPUTS = ['ref', 'ref-pad4', 'raw', 't04tight', 'tight', 'best', 'best-pad4', 'mergetight'];
const ALT = { t04tight: 't04tight-pad4', tight: 'tight-pad4', mergetight: 'mergetight-pad4' };
const DD = ['ddin', 'ddout', 'ddrule', 'ddin50', 'ddout50', 'ddrule50'];
const DD_LABEL = { ddin: '拿掉小框', ddout: '拿掉大框', ddrule: '規則', ddin50: '拿掉小框（0.5）', ddout50: '拿掉大框（0.5）', ddrule50: '規則（0.5）' };
// 表 1／2 的列：[標籤, 取 agg 的函式]
const ROWS = [
  ['全體', (r) => r.all], ['**排版字**', (r) => r.typeset], ['手寫', (r) => r.by.font.hand],
  ['boxed（框內）', (r) => r.by.where.boxed], ['free（框外）', (r) => r.by.where.free],
  ['v（直書）', (r) => r.by.dir.v], ['h（橫書）', (r) => r.by.dir.h],
  ['new（46 頁）', (r) => r.by.set.new], ['old10', (r) => r.by.set.old10],
  ['≤3 字', (r) => r.by.len['01-03']], ['4–10 字', (r) => r.by.len['04-10']], ['>10 字', (r) => r.by.len['11+']],
];

const USAGE = '用法：node summary.js --set <樣本根>\\p33-root --out <名稱> [--mix <混用 run>] [--orig <原始樣本根>] [--sure <只套確定修正的樣本根>]';
class UsageError extends Error {}

function parseArgs(argv) {
  const o = {};
  for (let i = 0; i < argv.length; i++) {
    const m = /^--(set|out|mix|orig|sure)$/.exec(argv[i]);
    if (!m) throw new UsageError(`不認得的參數：${argv[i]}`);
    if (i + 1 >= argv.length) throw new UsageError(`${argv[i]} 要給值`);
    o[m[1]] = argv[++i];
  }
  return o;
}

const readJson = (f) => JSON.parse(fs.readFileSync(f, 'utf8').replace(/^\uFEFF/, ''));
const pct = (x) => (typeof x === 'number' && Number.isFinite(x) ? `${(x * 100).toFixed(1)}%` : '—');
const pp = (x) => (typeof x === 'number' && Number.isFinite(x) ? `${x >= 0 ? '+' : ''}${(x * 100).toFixed(2)}` : '—');
const md = (rows) => [`| ${rows[0].join(' | ')} |`, `|${rows[0].map(() => '---').join('|')}|`, ...rows.slice(1).map((r) => `| ${r.join(' | ')} |`)].join('\n');
const runName = (m, input) => `p33-${m}-${input}`;

function main(argv) {
  const o = parseArgs(argv);
  if (!o.set || !o.out) throw new UsageError('要給 --set 與 --out');
  if (!NAME_RE.test(o.out)) throw new UsageError('--out 只能用英數字與 . _ -');
  const root = path.resolve(o.set);
  if (!fs.existsSync(path.join(root, 'pages.json'))) throw new UsageError(`找不到 ${path.join(root, 'pages.json')}`);
  const exists = (n) => fs.existsSync(path.join(root, 'runs', n));
  const mixBest = o.mix || DEFAULT_MIX;
  if (!NAME_RE.test(mixBest)) throw new UsageError('--mix 只能用英數字與 . _ -');
  const mixRef = mixBest.replace(/^p33-mix-best-/, 'p33-mix-ref-');

  // 要算的 run：存在的才算（缺的格子留空）
  const want = new Set();
  for (const m of MODELS) {
    for (const i of [...INPUTS, ...Object.values(ALT)]) if (exists(runName(m.key, i))) want.add(runName(m.key, i));
    for (const d of DD) if (exists(runName(m.key, `best-${d}`))) want.add(runName(m.key, `best-${d}`));
  }
  const hasMix = exists(mixBest); const hasMixRef = hasMix && mixRef !== mixBest && exists(mixRef);
  if (hasMix) want.add(mixBest);
  if (hasMixRef) want.add(mixRef);
  const names = [...want];
  const R = A.analyze(root, names, null);
  const res = R.res;
  const has = (n) => Object.prototype.hasOwnProperty.call(res, n);
  const ts = (n) => (has(n) ? res[n].typeset.cer : null);
  const al = (n) => (has(n) ? res[n].all.cer : null);
  const out = { version: 1, generatedAt: new Date().toISOString(), root, runs: names, warnings: R.warnings, tables: {} };
  const mdParts = [];
  const reffix = fs.existsSync(path.join(root, '_reffix.json')) ? readJson(path.join(root, '_reffix.json')) : null;
  const pageN = R.pages.length;
  const writtenBack = reffix && !(reffix.fixFiles || []).length && reffix.root && fs.existsSync(path.join(reffix.root, 'ref-before-p33-fix'));
  const fixText = !reffix ? '（不是 p33-root）'
    : writtenBack ? '無；P3-3 的修正（proof1＋proof2）與 6 個修大的框已寫回 `ref\\`，寫回前的備份在 `ref-before-p33-fix\\`'
      : (reffix.fixFiles || []).join('、') || '無';
  mdParts.push(`# P3-3 讀字模型總表\n\n樣本根 \`${root}\`（${pageN} 頁；參考原文修正檔：${fixText}）。` +
    `\n算法＝analyze.js（score.js 讀字群組；不計群組不算）。CER 格式「CER（編輯距離／參考字數）」；排版字＝不含手寫與 mixed 群組（主要判準）。` +
    `\n產生：\`node yakuru/tools/manga-ocr-models/summary.js --set ${root} --out ${o.out}${o.mix ? ` --mix ${o.mix}` : ''}\`（${out.generatedAt}）`);

  const scopeNote = (tableNames) => {
    const sc = A.scopeCheck(tableNames, res);
    if (!sc.length) return { list: [], text: `計分範圍：表內各 run 一致（每頁計分的參考塊 id 集合和 \`${tableNames[0]}\` 相同）。` };
    const lines = sc.map((s) => `- \`${s.run}\` ${s.page}：只有 \`${s.base}\` 計分 ${s.onlyBase.map((x) => `#${x}`).join(' ') || '—'}；只有 \`${s.run}\` 計分 ${s.onlyRun.map((x) => `#${x}`).join(' ') || '—'}`);
    return { list: sc, text: `**！！計分範圍不一致**（和 \`${tableNames[0]}\` 比，${sc.length} 筆；比較前先看）：\n${lines.join('\n')}` };
  };

  // ---- 表 1／表 2
  const bigTable = (title, input, mixName) => {
    const cols = MODELS.map((m) => ({ name: runName(m.key, input), label: m.label })).filter((c) => has(c.name));
    if (mixName && has(mixName)) cols.push({ name: mixName, label: `混用 \`${mixName}\`` });
    const head = ['分類', '群組', ...cols.map((c) => c.label)];
    const rows = [head]; const data = {};
    for (const [label, get] of ROWS) {
      const base = get(res[cols[0].name]);
      const g0 = base ? base.groups : 0;
      rows.push([label, g0, ...cols.map((c) => {
        const a = get(res[c.name]);
        if (!a || !a.groups) return '—';
        const cell = `${pct(a.cer)}（${a.errors}/${a.chars}）`;
        return a.groups !== g0 ? `${cell} [${a.groups} 群]` : cell;
      })]);
    }
    rows.push(['漏塊（群組；全體／排版字）', '', ...cols.map((c) => `${res[c.name].all.missing}／${res[c.name].typeset.missing}`)]);
    rows.push(['全對率（全體／排版字）', '', ...cols.map((c) => `${pct(res[c.name].all.exactRate)}／${pct(res[c.name].typeset.exactRate)}`)]);
    for (const c of cols) data[c.name] = { label: c.label, all: res[c.name].all, typeset: res[c.name].typeset, by: res[c.name].by };
    const sc = scopeNote(cols.map((c) => c.name));
    return { md: `${title}\n\n${md(rows)}\n\n${sc.text}`, json: { runs: cols.map((c) => c.name), data, scopeMismatch: sc.list } };
  };
  const t1 = bigTable('## 表 1　主要結論：輸入 best（`p32-free-best`，找字定案；不留白）', 'best', hasMix ? mixBest : null);
  const t2 = bigTable('## 表 2　讀字本身：輸入 ref（參考框；不留白）', 'ref', hasMixRef ? mixRef : null);
  mdParts.push(t1.md + (hasMix ? `\n\n混用 run 的規則見它的 run.json（門檻在全部頁上定，數字偏樂觀；不偏的看 README「混用」）。` : ''), t2.md);
  out.tables.t1 = t1.json; out.tables.t2 = t2.json;

  // ---- 表 3
  {
    const rows = [['模型', ...INPUTS]]; const data = {}; const foot = []; const tnames = [];
    for (const m of MODELS) {
      data[m.key] = {};
      rows.push([m.label, ...INPUTS.map((i) => {
        const n = runName(m.key, i);
        if (has(n)) { data[m.key][i] = { run: n, typeset: ts(n), all: al(n) }; tnames.push(n); return pct(ts(n)); }
        const alt = ALT[i] && runName(m.key, ALT[i]);
        if (alt && has(alt)) { data[m.key][ALT[i]] = { run: alt, typeset: ts(alt), all: al(alt) }; foot.push(`${m.label} 沒有 \`${i}\`（pad 0），只跑了 \`${ALT[i]}\`：${pct(ts(alt))}`); tnames.push(alt); }
        return '—';
      })]);
    }
    const padNote = ['PaddleOCR-VL 各格的 pad：`ref`／`raw`／`best` 是 0，`-pad4` 是 4（吃找字框時的選定設定就是 pad 0；pad 6 只在參考框上最好，`best-pad6`／`ref-pad6` 不在表內）。'];
    const sc = scopeNote(tnames);
    mdParts.push(`## 表 3　各輸入的排版字 CER\n\n${md(rows)}\n\n${[...foot, ...padNote].map((x) => `- ${x}`).join('\n')}\n\n${sc.text}`);
    out.tables.t3 = { inputs: INPUTS, data, scopeMismatch: sc.list };
  }

  // ---- 表 7 的資料先算（表 4 要標出判定會隨參考原文修正改變的格子）
  const t7 = refFixEffect(o, root, reffix, res, has);
  if (t7) for (const w of t7.warnings) R.warnings.push(w);
  const flipped = new Set(t7 ? t7.flipped : []);

  // ---- 表 4：兩兩差
  {
    const parts = []; const json = {};
    for (const [input, mixName] of [['best', hasMix ? mixBest : null], ['ref', hasMixRef ? mixRef : null]]) {
      const ns = MODELS.map((m) => runName(m.key, input)).filter(has);
      if (mixName) ns.push(mixName);
      const rows = [['A', 'B', '排版字 A', '排版字 B', 'B − A（pp）', '≤ 2 差不多']];
      const pw = A.pairwise(ns, res, 'typeset');
      for (const c of pw) rows.push([`\`${c.a}\``, `\`${c.b}\``, pct(c.cerA), pct(c.cerB), c.diffPp === null ? '—' : `${c.diffPp >= 0 ? '+' : ''}${c.diffPp.toFixed(2)}`,
        (c.close === null ? '—' : c.close ? '是' : '否') + (flipped.has(`${c.a}|${c.b}`) ? '（在門檻邊上，見表 7）' : '')]);
      parts.push(`### ${input}\n\n${md(rows)}`);
      json[input] = pw;
    }
    mdParts.push(`## 表 4　排版字 CER 兩兩差（百分點；|差| ≤ 2＝差不多）\n\n${parts.join('\n\n')}`);
    out.tables.t4 = json;
  }

  // ---- 表 5：效果
  {
    const eff = [
      ['找字造成的損失', 'best − ref', (k) => ['best', 'ref']],
      ['收緊', 't04tight − raw', (k) => (k === 'paddlevl' ? ['t04tight-pad4', 'raw'] : ['t04tight', 'raw'])],
      ['切四塊補漏', 'best − t04tight', (k) => (k === 'paddlevl' ? ['best-pad4', 't04tight-pad4'] : ['best', 't04tight'])],
      ['留白（best）', 'best-pad4 − best', () => ['best-pad4', 'best']],
      ['留白（ref）', 'ref-pad4 − ref', () => ['ref-pad4', 'ref']],
      ['合併', 'mergetight − tight', (k) => (k === 'paddlevl' ? ['mergetight-pad4', 'tight-pad4'] : ['mergetight', 'tight'])],
    ];
    const rows = [['效果', '算法', ...MODELS.map((m) => m.label)]]; const json = {};
    const foot = new Set();
    for (const [label, formula, pick] of eff) {
      json[label] = {};
      rows.push([label, formula, ...MODELS.map((m) => {
        const [x, y] = pick(m.key).map((i) => runName(m.key, i));
        if (!has(x) || !has(y)) return '—';
        const d = { typeset: ts(x) - ts(y), all: al(x) - al(y), runs: [x, y] };
        json[label][m.key] = d;
        const std = formula.split(' − ').map((s) => s.trim());
        const used = pick(m.key);
        if (used[0] !== std[0] || used[1] !== std[1]) foot.add(`${m.label}「${label}」用 \`${used[0]}\` − \`${used[1]}\`${used[0].endsWith('-pad4') !== used[1].endsWith('-pad4') ? '（兩邊 pad 不同，含留白的影響）' : '（兩邊都是 pad 4）'}`);
        return `${pp(d.typeset)}／${pp(d.all)}`;
      })]);
    }
    mdParts.push(`## 表 5　效果小表（排版字 pp／全體 pp；負＝變好）\n\n${md(rows)}\n\n${[...foot].map((x) => `- ${x}`).join('\n')}`);
    out.tables.t5 = json;
  }

  // ---- 表 6：套疊去重
  const ddRuns = MODELS.flatMap((m) => DD.map((d) => runName(m.key, `best-${d}`))).filter(has);
  if (ddRuns.length) {
    const rows = [['模型', '框', '排版字', '差 pp', '全體', '差 pp', '漏塊（群組）']]; const json = { runs: {}, pairs: {} };
    for (const m of MODELS) {
      const b = runName(m.key, 'best');
      if (!has(b)) continue;
      rows.push([m.label, 'best（原樣）', pct(ts(b)), '', pct(al(b)), '', res[b].all.missing]);
      for (const d of DD) {
        const n = runName(m.key, `best-${d}`);
        if (!has(n)) continue;
        json.runs[n] = { typeset: ts(n), all: al(n), missing: res[n].all.missing, dTypeset: ts(n) - ts(b), dAll: al(n) - al(b) };
        rows.push(['', `${d}（${DD_LABEL[d]}）`, pct(ts(n)), pp(ts(n) - ts(b)), pct(al(n)), pp(al(n) - al(b)), res[n].all.missing]);
      }
    }
    const pairMd = [];
    for (const variant of ['', '50']) {
      const src = MODELS.map((m) => runName(m.key, `best-ddrule${variant}`)).find(has);
      if (!src) continue;
      const rj = readJson(path.join(root, 'runs', src, 'run.json'));
      const pairs = (rj.dedupe && rj.dedupe.pairs) || [];
      json.pairs[variant || '70'] = pairs.map((p) => pairVerdict(root, res, p, variant));
      pairMd.push(pairTable(json.pairs[variant || '70'], rj.dedupe.inside));
    }
    mdParts.push(`## 表 6　找字框互相套疊的去重（mix.py dedupe；best 上拿掉框）\n\n${md(rows)}\n\n` +
      '拿掉小框＝所有當過小框的框都拿掉；拿掉大框＝所有當過大框的拿掉；規則＝大框裡最外層的小框 ≥ 2 個拿掉大框（大框把幾塊併在一起）、否則拿掉小框（小框只框到一部分）。' +
      `（0.5）＝套疊門檻從「小框面積 ≥ 70% 在大框裡」放寬到 50%。\n\n${pairMd.join('\n\n')}`);
    out.tables.t6 = json;
  }

  // ---- 表 7：參考原文修正的影響
  if (t7) { mdParts.push(t7.md); out.tables.t7 = t7.json; }
  else mdParts.push('## 表 7　參考原文修正的影響\n\n（沒算：`--set` 不是 reffix.py 建的衍生樣本根，或找不到原始樣本根；可用 `--orig`／`--sure` 指定。）');

  if (R.warnings.length) mdParts.push(`## 注意\n\n${R.warnings.map((w) => `- ${w}`).join('\n')}`);
  const dir = path.join(root, 'out', o.out);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'summary.json'), `${JSON.stringify(out, null, 1)}\n`, 'utf8');
  fs.writeFileSync(path.join(dir, 'summary.md'), `${mdParts.join('\n\n')}\n`, 'utf8');
  console.log(mdParts.join('\n\n'));
  console.log(`\n寫 ${dir}\\summary.json、summary.md`);
  const anyScope = Object.values(out.tables).some((t) => t && t.scopeMismatch && t.scopeMismatch.length);
  return R.warnings.length || anyScope ? 1 : 0;
}

// 一對套疊框：各自蓋到哪些參考塊（參考塊面積 ≥ 50% 在框裡，另列框自己 ≥ 50% 落在的）、看參考答案判哪個框才對、
// 規則判得對不對、四個模型在相關群組上的編輯距離（best／拿掉小框／拿掉大框）
function pairVerdict(root, res, p, variant) {
  const ref = readJson(path.join(root, 'ref', `${p.page}.json`));
  const covers = (box) => ref.blocks.filter((r) => S.cover(r.box, box) >= 0.5 || S.cover(box, r.box) >= 0.5)
    .map((r) => ({ id: r.id, translate: r.translate, refIn: +S.cover(r.box, box).toFixed(2), boxIn: +S.cover(box, r.box).toFixed(2) }));
  const full = (box) => ref.blocks.filter((r) => S.cover(r.box, box) >= 0.5).map((r) => String(r.id));
  const sFull = full(p.small.box); const bFull = full(p.big.box);
  let verdict;
  if (!bFull.length && !sFull.length) verdict = 'none';
  else if (bFull.length >= 2 && sFull.length < bFull.length) verdict = 'big';      // 大框把幾塊併在一起 → 該拿掉大框
  else verdict = 'small';                                                            // 同一塊、小框只框到一部分 → 該拿掉小框
  const anyTranslate = [...covers(p.small.box), ...covers(p.big.box)].some((r) => r.translate === true);
  const models = {};
  for (const m of MODELS) {
    const b = runName(m.key, 'best');
    if (!has0(res, b)) continue;
    const gs = res[b].groups.filter((g) => g.page === p.page && g.detIds.map(String).some((d) => d === String(p.small.id) || d === String(p.big.id)));
    const refIds = new Set(gs.flatMap((g) => g.refIds.map(String)));
    const sum = (n) => (has0(res, n) ? res[n].groups.filter((g) => g.page === p.page && g.refIds.map(String).some((x) => refIds.has(x))).reduce((s, g) => s + g.dist, 0) : null);
    models[m.key] = { refIds: [...refIds], best: sum(b), ddin: sum(runName(m.key, `best-ddin${variant}`)), ddout: sum(runName(m.key, `best-ddout${variant}`)) };
  }
  const affectsScore = Object.values(models).some((x) => x.refIds.length > 0);
  return { ...p, smallRefs: covers(p.small.box), bigRefs: covers(p.big.box), verdict, anyTranslate, affectsScore,
    ruleRight: verdict === 'none' ? null : p.ruleDrops === verdict, models };
}
const has0 = (res, n) => Object.prototype.hasOwnProperty.call(res, n);

// 表 7：同一批讀字 run 在三種參考答案下的排版字 CER（原始 ref\／只套 sure 不是 false 的修正／全套＝--set），
// 以及四個模型兩兩差「≤ 2 差不多」的判定在三種之下有沒有不同。讀字 run 不看參考答案，三種只差在參考原文。
// 原始樣本根＝--orig；預設 <base>\p33-root-orig（修正寫回 ref\ 之後：reffix.py --ref-dir ref-before-p33-fix --no-fixes 建的，寫回前的參考答案），
// 沒有就用 <base> 本身（寫回之前的做法）；<base>＝--set 的 _reffix.json 的 root。
// 只套確定的＝--sure，預設 <base>\p33-root-sure（不存在就只比兩欄）。
function refFixEffect(o, root, reffix, resAll, hasAll) {
  const base = reffix && reffix.root ? path.resolve(reffix.root) : null;
  const orig = o.orig ? path.resolve(o.orig)
    : base && fs.existsSync(path.join(base, 'p33-root-orig', 'pages.json')) ? path.join(base, 'p33-root-orig') : base;
  if (!orig || orig === root || !fs.existsSync(path.join(orig, 'pages.json'))) return null;
  const sureDir = o.sure ? path.resolve(o.sure) : path.join(base || orig, 'p33-root-sure');
  const warnings = [];
  const inputs = ['best', 'ref'];
  const names = MODELS.flatMap((m) => inputs.map((i) => runName(m.key, i))).filter(hasAll);
  const info = (dir) => (fs.existsSync(path.join(dir, '_reffix.json')) ? readJson(path.join(dir, '_reffix.json')) : null);
  const oi = info(orig);
  const origRefDir = oi && oi.refDir ? oi.refDir : path.join(orig, 'ref');
  const origLabel = oi && oi.refDir && path.basename(oi.refDir) !== 'ref' ? `原始（\`${path.basename(oi.refDir)}\\\`，不套修正）` : '原始 `ref\\`（不套修正）';
  const cols = [{ key: 'orig', dir: orig, label: origLabel, res: A.analyze(orig, names, null).res }];
  if (fs.existsSync(path.join(sureDir, 'pages.json'))) {
    const si = info(sureDir);
    if (!si || si.onlySure !== true) warnings.push(`表 7：${sureDir} 不是 reffix.py build --only-sure 建的（_reffix.json 沒有 onlySure:true）`);
    cols.push({ key: 'sure', dir: sureDir, label: `只套確定的（sure 不是 false：${si ? si.applied.length : '?'} 條；不套 ${si && si.excluded ? si.excluded.length : '?'} 條）`,
      res: A.analyze(sureDir, names, null).res });
  } else warnings.push(`表 7：找不到只套確定修正的樣本根 ${sureDir}（reffix.py build --only-sure --out p33-root-sure 建），只比兩欄`);
  const allLabel = reffix && (reffix.fixFiles || []).length ? `全套（${reffix.applied.length} 條；\`--set\`）` : '全套（修正已寫回 `ref\\`；`--set`）';
  cols.push({ key: 'all', dir: root, label: allLabel, res: resAll });
  // 各欄參考答案的框和「全套」不同的塊（寫回時修大的框）：吃參考框的 ref 輸入不只差在原文
  const boxDiff = [];
  for (const c of cols.slice(0, -1)) {
    for (const f of fs.readdirSync(path.join(root, 'ref')).filter((x) => x.endsWith('.json'))) {
      const p = path.join(c.dir, 'ref', f);
      if (!fs.existsSync(p)) continue;
      const a = readJson(path.join(root, 'ref', f)); const b = readJson(p);
      for (const x of a.blocks) {
        const y = b.blocks.find((z) => z.id === x.id);
        if (y && JSON.stringify(y.box) !== JSON.stringify(x.box)) boxDiff.push(`${c.key}:${a.page}#${x.id}`);
      }
    }
  }
  const boxBlocks = [...new Set(boxDiff.map((s) => s.slice(s.indexOf(':') + 1)))];

  const pct2 = (x) => (typeof x === 'number' && Number.isFinite(x) ? `${(x * 100).toFixed(2)}%` : '—');
  const json = { roots: cols.map((c) => ({ key: c.key, dir: c.dir, label: c.label })), cer: {}, pairs: {} };
  const rowsA = [['模型', '輸入', ...cols.map((c) => c.label)]];
  for (const m of MODELS) {
    for (const i of inputs) {
      const n = runName(m.key, i);
      if (!hasAll(n)) continue;
      json.cer[n] = {};
      rowsA.push([m.label, i, ...cols.map((c) => {
        const t = c.res[n] && c.res[n].typeset;
        json.cer[n][c.key] = t ? { cer: t.cer, errors: t.errors, chars: t.chars } : null;
        return t ? `${pct2(t.cer)}（${t.errors}/${t.chars}）` : '—';
      })]);
    }
  }
  const flipped = [];
  const rowsB = [['輸入', 'A', 'B', ...cols.map((c) => `B − A（pp）／≤ 2：${c.key === 'orig' ? '原始' : c.key === 'sure' ? '只套確定' : '全套'}`), '判定不同']];
  for (const i of inputs) {
    const ns = MODELS.map((m) => runName(m.key, i)).filter(hasAll);
    const per = cols.map((c) => A.pairwise(ns, c.res, 'typeset'));
    json.pairs[i] = per[0].map((p, k) => {
      const closes = per.map((pw) => pw[k].close);
      const diff = closes.some((x) => x !== closes[0]);
      if (diff) flipped.push(`${p.a}|${p.b}`);
      rowsB.push([i, `\`${p.a}\``, `\`${p.b}\``, ...per.map((pw) => {
        const c = pw[k];
        return c.diffPp === null ? '—' : `${c.diffPp >= 0 ? '+' : ''}${c.diffPp.toFixed(2)}／${c.close ? '是' : '否'}`;
      }), diff ? '**是**' : '']);
      return { a: p.a, b: p.b, ...Object.fromEntries(cols.map((c, j) => [c.key, { diffPp: per[j][k].diffPp, close: per[j][k].close }])), judgementDiffers: diff };
    });
  }
  json.flipped = flipped;
  json.boxDiff = boxBlocks;
  const boxText = boxBlocks.length
    ? `\n\n另：「全套」欄的參考答案有 ${boxBlocks.length} 塊的框和前面的欄不同（${boxBlocks.join('、')}；修正寫回時把切到字的框放大），` +
      '這幾塊所在的計分群組在各欄可能分組不同，所以各欄的差不只來自參考原文。'
    : '';
  const flipText = flipped.length
    ? `判定會隨參考原文修正改變的：${flipped.map((x) => x.split('|').map((n) => `\`${n}\``).join(' 對 ')).join('、')}——這幾格落在 2 pp 門檻邊上，不能當成「明顯差」或「差不多」的結論。`
    : '三種參考答案下，四個模型兩兩「≤ 2 差不多」的判定都相同。';
  const md0 = `## 表 7　參考原文修正的影響（排版字 CER；best 與 ref）\n\n` +
    `讀字 run 不看參考答案，三欄只差在參考答案：原始 \`${origRefDir}\`、只套 sure 不是 false 的修正、全套（\`--set\`）。CER 格式「CER（編輯距離／參考字數）」。${boxText}\n\n` +
    `${md(rowsA)}\n\n### 兩兩差（排版字）在三種參考答案下\n\n${md(rowsB)}\n\n${flipText}`;
  return { md: md0, json, flipped, warnings };
}

function pairTable(list, inside) {
  const refs = (rs) => rs.map((r) => `#${r.id}${r.translate === true ? '' : r.translate === false ? '(不翻)' : '(?)'} ${Math.round(r.refIn * 100)}%`).join(' ') || '—';
  const rows = [['頁', '小框（id kind score）', '大框', '小框在大框裡／面積比', '大框最外層小框', '小框蓋到的參考塊', '大框蓋到的參考塊', '看參考該拿掉', '規則拿掉', '規則對', '相關群組編輯距離 best/拿小/拿大（manga-ocr；PaddleOCR-VL）']];
  for (const p of list) {
    const d = (k) => (p.models[k] && p.models[k].refIds.length ? `${p.models[k].best}/${p.models[k].ddin}/${p.models[k].ddout}` : '—');
    rows.push([p.page, `#${p.small.id} ${p.small.kind} ${p.small.score}`, `#${p.big.id} ${p.big.kind} ${p.big.score}`,
      `${p.inside.toFixed(2)}／${p.areaRatio.toFixed(2)}`, p.bigOuterKids, refs(p.smallRefs), refs(p.bigRefs),
      { big: '大框', small: '小框', none: '（沒蓋到參考塊）' }[p.verdict], p.ruleDrops === 'big' ? '大框' : '小框',
      p.ruleRight === null ? '—' : p.ruleRight ? '是' : '否', `${d('mangaocr')}；${d('paddlevl')}`]);
  }
  const judged = list.filter((p) => p.ruleRight !== null);
  const tr = judged.filter((p) => p.affectsScore);
  return `### 套疊清單（門檻 ${inside}：${list.length} 對；規則在蓋到參考塊的 ${judged.length} 對對了 ${judged.filter((p) => p.ruleRight).length} 對，` +
    `其中落在計分群組（會影響分數）的 ${tr.length} 對對了 ${tr.filter((p) => p.ruleRight).length} 對）\n\n` +
    '「相關群組編輯距離」＝在 best 上含這兩個框之一的計分群組，三種框（best／拿掉小框／拿掉大框）各自的編輯距離合計；— ＝不在計分群組（不翻或參考字是 null）。\n\n' +
    '參考塊的百分比＝參考塊面積在框裡的比例。「看參考該拿掉」：大框蓋到 ≥ 2 個參考塊（≥ 50% 在框裡）而小框蓋到的較少＝大框把幾塊併在一起；否則＝小框只框到一部分。\n\n' + md(rows);
}

if (require.main === module) {
  try { process.exitCode = main(process.argv.slice(2)); } catch (e) {
    if (e instanceof UsageError) { console.error(`${e.message}\n\n${USAGE}`); process.exitCode = 2; }
    else { console.error(e && e.stack ? e.stack : String(e)); process.exitCode = 1; }
  }
}
