#!/usr/bin/env node
// 讀字分項分析（P3-3）：包 manga-compare 的 score.js（只 require、不改），把每個讀字群組依參考塊的屬性歸類後彙總。
//
//   node yakuru/tools/manga-ocr-models/analyze.js --set <樣本根> --runs a,b,c [--only new] --out p33-xxx
//   node yakuru/tools/manga-ocr-models/analyze.js --set <樣本根> --selftest [--tmp <暫存資料夾>]
//
// 每個 run、每頁照 cli.js 的規則算讀字（S.scoreOcr；run 沒有那頁或結果檔壞了＝全漏、框沒 text 當空字串），
// 每個計分群組依群內參考塊歸類：
//   font  hand（全部 kind:"hand"）／typeset（沒有 hand）／mixed
//   where note 開頭 boxed／free；沒標＝(未標)；群內不一致＝mixed
//   dir   參考塊的 dir（沒有＝v）；群內不一致＝mixed
//   kind  參考塊的 kind；群內不一致＝mixed
//   set、genre（頁的欄位；null＝(無)）
//   len   群組的參考字數（正規化後）：01-03／04-10／11+
// 寫 <樣本根>/out/<out>/analyze.json、diffs.json 與 groups.json（每個 run 所有計分群組，含 dist 0 的；mix.py 用）。
'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const S = require('../manga-compare/score');

const NAME_RE = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
const NONE = '(無)';
const UNTAGGED = '(未標)';
const FIELDS = ['font', 'where', 'dir', 'set', 'genre', 'kind', 'len'];
// 參考字數分組（群組的參考文字正規化後的字數；鍵名讓字典序＝大小順序）
const lenBucket = (n) => (n <= 3 ? '01-03' : n <= 10 ? '04-10' : '11+');

const USAGE = `用法：
  node analyze.js --set <樣本根> --runs a,b,c [--only <set>] [--out <名稱>]
  node analyze.js --set <樣本根> --selftest [--tmp <暫存資料夾>]`;

class UsageError extends Error {}

function parseArgs(argv) {
  const o = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--selftest') { o.selftest = true; continue; }
    const m = /^--(set|runs|only|out|tmp)$/.exec(a);
    if (!m) throw new UsageError(`不認得的參數：${a}`);
    if (i + 1 >= argv.length) throw new UsageError(`${a} 要給值`);
    o[m[1]] = argv[++i];
  }
  return o;
}

const readJson = (f) => JSON.parse(fs.readFileSync(f, 'utf8').replace(/^\uFEFF/, ''));
function writeJson(f, obj) {
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, `${JSON.stringify(obj, null, 2)}\n`, 'utf8');
}

function loadRef(root, id) {
  const f = path.join(root, 'ref', `${id}.json`);
  if (!fs.existsSync(f)) return { doc: null };
  try {
    const doc = readJson(f);
    const v = S.validateRef(doc, { pageId: id });
    return v.ok ? { doc } : { doc: null, error: v.errors.join('；') };
  } catch (e) { return { doc: null, error: e.message }; }
}

function loadRun(root, name, id) {
  const f = path.join(root, 'runs', name, `${id}.json`);
  if (!fs.existsSync(f)) return { doc: null, absent: true };
  try {
    const doc = readJson(f);
    const v = S.validateRun(doc, { pageId: id });
    return v.ok ? { doc } : { doc: null, absent: true, error: v.errors.join('；') };
  } catch (e) { return { doc: null, absent: true, error: e.message }; }
}

// 一個參考塊的屬性
function blockAttrs(b) {
  const note = typeof b.note === 'string' ? b.note : '';
  const m = /^(boxed|free)\b/.exec(note);
  return {
    font: b.kind === 'hand' ? 'hand' : 'typeset',
    where: m ? m[1] : UNTAGGED,
    dir: b.dir === 'h' ? 'h' : 'v',
    kind: typeof b.kind === 'string' && b.kind ? b.kind : NONE,
  };
}

// 一個群組的分類：群內參考塊屬性一致就用它，不一致 mixed
function groupClass(refBlocks, page) {
  const out = {};
  for (const f of ['font', 'where', 'dir', 'kind']) {
    const vals = [...new Set(refBlocks.map((b) => blockAttrs(b)[f]))];
    out[f] = vals.length === 1 ? vals[0] : 'mixed';
  }
  out.set = typeof page.set === 'string' && page.set ? page.set : NONE;
  out.genre = typeof page.genre === 'string' && page.genre ? page.genre : NONE;
  return out;
}

function emptyAgg() { return { groups: 0, refBlocks: 0, chars: 0, errors: 0, missing: 0, exact: 0 }; }
function addAgg(a, g) {
  a.groups++; a.refBlocks += g.refIds.length; a.chars += g.len; a.errors += g.dist;
  if (g.missing) a.missing++; else if (g.dist === 0) a.exact++;
}
function finishAgg(a) {
  return { ...a, cer: a.chars ? a.errors / a.chars : null, exactRate: a.groups ? a.exact / a.groups : null };
}

// 一個 run 在這些頁上的分析。回 { all, typeset, by:{field:{value:agg}}, scoredRefs:{page:[ids]}, groups:[…], absent:[…] }
function analyzeRun(root, name, pages, refs) {
  const EMPTY = { blocks: [] };
  const all = emptyAgg(); const typeset = emptyAgg();
  const by = Object.fromEntries(FIELDS.map((f) => [f, {}]));
  const scoredRefs = {}; const groups = []; const absent = []; const errors = [];
  let skipped = 0;
  for (const p of pages) {
    const ref = refs[p.id];
    const r = loadRun(root, name, p.id);
    if (r.error) errors.push(`${p.id}：${r.error}`);
    if (r.absent) absent.push(p.id);
    if (!ref) continue;
    const ocr = S.scoreOcr(ref, r.doc || EMPTY);
    const byId = new Map(ref.blocks.map((b) => [String(b.id), b]));
    skipped += ocr.skipped;
    for (const g of ocr.groups) {
      if (g.skipped) continue;
      const rb = g.refIds.map((id) => byId.get(String(id)));
      const cls = groupClass(rb, p);
      cls.len = lenBucket(g.len);
      addAgg(all, g);
      if (cls.font === 'typeset') addAgg(typeset, g);
      for (const f of FIELDS) {
        if (!by[f][cls[f]]) by[f][cls[f]] = emptyAgg();
        addAgg(by[f][cls[f]], g);
      }
      (scoredRefs[p.id] = scoredRefs[p.id] || []).push(...g.refIds.map(String));
      groups.push({ page: p.id, refIds: g.refIds, detIds: g.detIds, ref: g.ref, got: g.got, dist: g.dist, len: g.len, missing: g.missing, cls });
    }
  }
  for (const k of Object.keys(scoredRefs)) scoredRefs[k] = [...new Set(scoredRefs[k])].sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
  const byOut = Object.fromEntries(FIELDS.map((f) => [f, Object.fromEntries(Object.keys(by[f]).sort().map((k) => [k, finishAgg(by[f][k])]))]));
  return { all: finishAgg(all), typeset: finishAgg(typeset), by: byOut, scoredRefs, groups, absent, errors, skippedGroups: skipped };
}

// 計分範圍：每個 run 和第一個比每頁計分的參考塊 id 集合
function scopeCheck(names, res) {
  const base = names[0];
  const out = [];
  for (const n of names.slice(1)) {
    const a = res[base].scoredRefs; const b = res[n].scoredRefs;
    for (const k of [...new Set([...Object.keys(a), ...Object.keys(b)])].sort()) {
      const sa = new Set(a[k] || []); const sb = new Set(b[k] || []);
      const onlyBase = [...sa].filter((x) => !sb.has(x)); const onlyRun = [...sb].filter((x) => !sa.has(x));
      if (onlyBase.length || onlyRun.length) out.push({ run: n, base, page: k, onlyBase, onlyRun });
    }
  }
  return out;
}

const pct = (x) => (typeof x === 'number' && Number.isFinite(x) ? `${(x * 100).toFixed(1)}%` : '—');
const pp = (x) => (typeof x === 'number' && Number.isFinite(x) ? `${x >= 0 ? '+' : ''}${x.toFixed(2)}` : '—');

function strWidth(s) {
  let w = 0;
  for (const ch of String(s)) w += /[\u1100-\uFFFF]/u.test(ch) ? 2 : 1;
  return w;
}
function table(rows) {
  const widths = rows[0].map((_, i) => Math.max(...rows.map((r) => strWidth(r[i]))));
  return rows.map((r) => r.map((c, i) => String(c) + ' '.repeat(widths[i] - strWidth(c))).join('  ')).join('\n');
}
const aggRow = (label, name, a) => [label, name, a.groups, a.refBlocks, a.chars, a.errors, pct(a.cer), a.missing, pct(a.exactRate)];
const HEAD = ['分類', 'run', '群組', '參考塊', '參考字數', '編輯距離', 'CER', '漏塊', '全對率'];

function pairwise(names, res, key) {
  const out = [];
  for (let i = 0; i < names.length; i++) {
    for (let j = i + 1; j < names.length; j++) {
      const a = res[names[i]][key].cer; const b = res[names[j]][key].cer;
      const d = typeof a === 'number' && typeof b === 'number' ? Math.round((b - a) * 100 * 1e6) / 1e6 : null;
      out.push({ a: names[i], b: names[j], cerA: a, cerB: b, diffPp: d, close: d === null ? null : Math.abs(d) <= S.CLOSE_PP + 1e-9 });
    }
  }
  return out;
}

function analyze(root, runNames, only) {
  const pj = readJson(path.join(root, 'pages.json'));
  const problems = S.checkPagesBasic(pj.pages);
  if (problems.length) throw new Error(`pages.json 有問題：${problems.join('；')}`);
  const pages = pj.pages.filter((p) => !only || p.set === only);
  if (!pages.length) throw new UsageError('沒有頁（檢查 --only）');
  const refs = {}; const warnings = [];
  for (const p of pages) {
    const r = loadRef(root, p.id);
    if (r.error) warnings.push(`ref/${p.id}.json：${r.error}（當成沒有參考答案）`);
    refs[p.id] = r.doc;
  }
  const res = {};
  for (const n of runNames) {
    if (!fs.existsSync(path.join(root, 'runs', n))) warnings.push(`runs/${n} 不存在（整個 run 當全漏）`);
    res[n] = analyzeRun(root, n, pages, refs);
    if (res[n].absent.length) warnings.push(`${n} 缺 ${res[n].absent.length} 頁（當全漏）：${res[n].absent.join(', ')}`);
    for (const e of res[n].errors) warnings.push(`${n} ${e}`);
  }
  const scope = scopeCheck(runNames, res);
  // 參考塊在各 run 讀錯（所在群組 dist>0）
  const wrongBy = {};
  for (const n of runNames) {
    for (const g of res[n].groups) {
      if (g.dist === 0) continue;
      for (const id of g.refIds) {
        const k = `${g.page}#${id}`;
        if (!wrongBy[k]) wrongBy[k] = {};
        wrongBy[k][n] = { got: g.got, ref: g.ref, dist: g.dist, groupRefIds: g.refIds, cls: g.cls };
      }
    }
  }
  const allWrong = Object.entries(wrongBy).filter(([, v]) => runNames.every((n) => v[n]))
    .map(([k, v]) => {
      const [page, id] = [k.slice(0, k.lastIndexOf('#')), k.slice(k.lastIndexOf('#') + 1)];
      const rb = (refs[page] && refs[page].blocks.find((b) => String(b.id) === id)) || {};
      return { page, id, refText: rb.text ?? null, kind: rb.kind ?? null, note: rb.note ?? '', runs: v };
    });
  return { pages, res, scope, allWrong, warnings };
}

function report(runNames, A) {
  const lines = [];
  const { res } = A;
  lines.push('== 全體與排版字（排版字＝不含手寫與 mixed；主要判準）==');
  const rows = [HEAD];
  for (const n of runNames) rows.push(aggRow('全體', n, res[n].all));
  for (const n of runNames) rows.push(aggRow('排版字', n, res[n].typeset));
  lines.push(table(rows));
  for (const f of FIELDS) {
    lines.push('', `== 依 ${f} ==`);
    const keys = [...new Set(runNames.flatMap((n) => Object.keys(res[n].by[f])))].sort();
    const r2 = [HEAD];
    for (const k of keys) for (const n of runNames) r2.push(aggRow(k, n, res[n].by[f][k] || finishAgg(emptyAgg())));
    lines.push(table(r2));
  }
  if (runNames.length >= 2) {
    lines.push('', '== 兩兩比較 CER（B − A，百分點；|差| ≤ 2＝差不多）==');
    const r3 = [['範圍', 'A', 'B', 'CER A', 'CER B', '差', '差不多']];
    for (const key of ['typeset', 'all']) {
      for (const c of pairwise(runNames, res, key)) r3.push([key === 'typeset' ? '排版字' : '全體', c.a, c.b, pct(c.cerA), pct(c.cerB), pp(c.diffPp), c.close === null ? '—' : c.close ? '是' : '否']);
    }
    lines.push(table(r3));
  }
  if (A.scope.length) {
    lines.push('', `！！計分範圍不一致（和 ${runNames[0]} 比；表照出，比較前先看）：`);
    for (const s of A.scope.slice(0, 40)) lines.push(`  ${s.run} ${s.page}：只有 ${s.base} 計分 ${s.onlyBase.map((x) => `#${x}`).join(' ') || '—'}；只有 ${s.run} 計分 ${s.onlyRun.map((x) => `#${x}`).join(' ') || '—'}`);
    if (A.scope.length > 40) lines.push(`  …共 ${A.scope.length} 筆`);
  }
  lines.push('', `所有 run 都讀錯的參考塊：${A.allWrong.length} 塊（參考答案可能錯的候選，見 diffs.json 的 allWrong）`);
  for (const w of A.warnings) lines.push(`注意：${w}`);
  return lines.join('\n');
}

function writeOutputs(root, outName, runNames, only, A) {
  const dir = path.join(root, 'out', outName);
  const strip = (r) => ({ all: r.all, typeset: r.typeset, by: r.by, absent: r.absent, skippedGroups: r.skippedGroups, scoredRefs: r.scoredRefs });
  writeJson(path.join(dir, 'analyze.json'), {
    version: 1, generatedAt: new Date().toISOString(), root, only: only || null, runs: runNames,
    note: '群組＝manga-compare score.js 的讀字群組（不計群組不算）；排版字＝font 為 typeset 的群組（不含 hand 與 mixed）',
    summary: Object.fromEntries(runNames.map((n) => [n, strip(A.res[n])])),
    pairwise: { typeset: pairwise(runNames, A.res, 'typeset'), all: pairwise(runNames, A.res, 'all') },
    scopeMismatch: A.scope, warnings: A.warnings,
  });
  writeJson(path.join(dir, 'diffs.json'), {
    version: 1, runs: runNames,
    diffs: Object.fromEntries(runNames.map((n) => [n, A.res[n].groups.filter((g) => g.dist > 0)])),
    allWrong: A.allWrong,
  });
  writeJson(path.join(dir, 'groups.json'), {
    version: 1, runs: runNames,
    note: '每個 run 所有計分群組（不計群組不算）；detIds 照群內閱讀順序（got＝這些框的 text 依序接起來再正規化）；ref 是正規化後的參考字',
    groups: Object.fromEntries(runNames.map((n) => [n, A.res[n].groups])),
  });
  return dir;
}

// 自我檢查：把參考答案原樣當 run（text、dir 照抄）→ 每個分類 CER 0、沒有漏塊。暫存樣本根不寫進 --set。
function selftest(root, tmpBase) {
  const base = tmpBase || os.tmpdir();
  fs.mkdirSync(base, { recursive: true });
  const tmp = fs.mkdtempSync(path.join(base, 'p33-analyze-selftest-'));
  try {
    fs.copyFileSync(path.join(root, 'pages.json'), path.join(tmp, 'pages.json'));
    fs.mkdirSync(path.join(tmp, 'ref'));
    fs.mkdirSync(path.join(tmp, 'runs', 'selftest-ref'), { recursive: true });
    const pj = readJson(path.join(root, 'pages.json'));
    for (const p of pj.pages) {
      const f = path.join(root, 'ref', `${p.id}.json`);
      if (!fs.existsSync(f)) continue;
      const ref = readJson(f);
      fs.copyFileSync(f, path.join(tmp, 'ref', `${p.id}.json`));
      writeJson(path.join(tmp, 'runs', 'selftest-ref', `${p.id}.json`), {
        page: p.id, step: 'ocr',
        blocks: ref.blocks.map((b) => ({ id: b.id, box: b.box, kind: b.kind, ...(b.dir ? { dir: b.dir } : {}), text: typeof b.text === 'string' ? b.text : '' })),
      });
    }
    const A = analyze(tmp, ['selftest-ref'], null);
    const r = A.res['selftest-ref'];
    const bad = [];
    const check = (label, a) => { if (a.groups && (a.errors !== 0 || a.missing !== 0 || a.exact !== a.groups)) bad.push(`${label}：errors=${a.errors} missing=${a.missing} exact=${a.exact}/${a.groups}`); };
    check('全體', r.all); check('排版字', r.typeset);
    for (const f of FIELDS) for (const [k, a] of Object.entries(r.by[f])) check(`${f}=${k}`, a);
    const sumGroups = (f) => Object.values(r.by[f]).reduce((s, a) => s + a.groups, 0);
    for (const f of FIELDS) if (sumGroups(f) !== r.all.groups) bad.push(`${f} 各分類群組數合計 ${sumGroups(f)} ≠ 全體 ${r.all.groups}`);
    console.log(`selftest：群組 ${r.all.groups}、參考塊 ${r.all.refBlocks}、參考字數 ${r.all.chars}、CER ${pct(r.all.cer)}、排版字群組 ${r.typeset.groups}`);
    if (bad.length) { console.log(`selftest 失敗：\n  ${bad.join('\n  ')}`); return 1; }
    console.log('selftest 通過：參考答案原樣當 run → 每個分類 CER 0、沒有漏塊');
    return 0;
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

function main(argv) {
  const o = parseArgs(argv);
  if (!o.set) throw new UsageError('要給 --set');
  const root = path.resolve(o.set);
  if (!fs.existsSync(path.join(root, 'pages.json'))) throw new UsageError(`找不到 ${path.join(root, 'pages.json')}`);
  if (o.selftest) return selftest(root, o.tmp);
  if (!o.runs) throw new UsageError('要給 --runs');
  const runNames = o.runs.split(',').map((s) => s.trim()).filter(Boolean);
  for (const n of runNames) if (!NAME_RE.test(n)) throw new UsageError(`run 名稱只能用英數字與 . _ -：${n}`);
  if (new Set(runNames).size !== runNames.length) throw new UsageError('--runs 有重複');
  if (o.out && !NAME_RE.test(o.out)) throw new UsageError('--out 只能用英數字與 . _ -');
  const A = analyze(root, runNames, o.only);
  console.log(report(runNames, A));
  if (o.out) console.log(`\n寫 ${writeOutputs(root, o.out, runNames, o.only, A)}\\analyze.json、diffs.json、groups.json`);
  return A.warnings.length || A.scope.length ? 1 : 0;
}

if (require.main === module) {
  try { process.exitCode = main(process.argv.slice(2)); } catch (e) {
    if (e instanceof UsageError) { console.error(`${e.message}\n\n${USAGE}`); process.exitCode = 2; }
    else { console.error(e && e.stack ? e.stack : String(e)); process.exitCode = 1; }
  }
}

module.exports = { blockAttrs, groupClass, lenBucket, analyzeRun, analyze, scopeCheck, pairwise, selftest };
