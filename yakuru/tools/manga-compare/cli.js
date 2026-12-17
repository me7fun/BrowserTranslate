'use strict';
// 開發用（不在伺服器執行、不進打包）：漫畫翻譯換本機模型時的比較工具——指令入口。
// 讀寫樣本集（repo 外、著作權內容）：pages.json、pages/、ref/、runs/、out/、marked/、ref-draft/。
// 算分規則在 score.js、並排頁在 page.js、標號圖在 mark.py；格式與用法見同資料夾 README.md。
//
// 用法：node tools/manga-compare/cli.js <指令> --set <樣本根目錄> [選項]
//   list | detect-current | score | page | mark | union（各指令的選項見 USAGE）

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');

const S = require('./score');
const { buildPage } = require('./page');

const USAGE = `用法：node tools/manga-compare/cli.js <指令> --set <樣本根目錄> [選項]
  list                                       清點與檢查 pages.json、原圖、參考答案
  detect-current [--only <set>] [--run <名稱>] [--python <python.exe>]
                                             跑現行找字（render/manga_detect.py），寫 runs/<名稱>/<id>.json（預設名稱 current-detect）
  score --runs a[,b…] [--step auto|detect|ocr] [--only <set>] [--out <名稱>]
                                             算分、印彙總表；--out 時寫 out/<名稱>/score.json
  page  --runs a[,b…] --out <名稱> [--only <set>] [--step auto|detect|ocr]
                                             產生並排頁 out/<名稱>/index.html（和 score.json）
  mark  --from <run 名稱|ref|ref-draft/<名稱>> --out <名稱> [--only <set>] [--python <python.exe>]
                                             把框畫上編號，輸出 marked/<名稱>/<id>.jpg
  union --runs a,b[,…] --out <名稱> [--only <set>]
                                             多個 run 的框合成候選清單，寫 ref-draft/<名稱>/<id>.json`;

const DETECT_SCRIPT = path.join(__dirname, '..', '..', 'render', 'manga_detect.py');
const MARK_SCRIPT = path.join(__dirname, 'mark.py');
const DETECT_TIMEOUT_MS = 60000;   // 一頁的偵測（含 Python 啟動）；正式路徑是 15 秒，這裡跑批次放寬
const DEFAULT_DETECT_RUN = 'current-detect';

// run／輸出資料夾名稱：只收這些字元（會拿來組路徑）
const NAME_RE = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
// detect-current 寫的 run.json 的 msNote
const DETECT_MS_NOTE = '每頁一個 Python 行程，含行程啟動';

class UsageError extends Error {}
// 檢查出問題、要以結束碼 1 結束（不印用法）
class CheckError extends Error {}

// ---------------------------------------------------------------------------
// 參數與檔案
// ---------------------------------------------------------------------------

const VALUE_OPTS = new Set(['set', 'only', 'run', 'runs', 'step', 'out', 'from', 'python']);

function parseArgs(argv) {
  const [cmd, ...rest] = argv;
  const opts = {};
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i];
    const m = /^--([a-z]+)$/.exec(a);
    if (!m || !VALUE_OPTS.has(m[1])) throw new UsageError(`不認得的參數：${a}`);
    if (i + 1 >= rest.length || rest[i + 1].startsWith('--')) throw new UsageError(`--${m[1]} 後面要接值`);
    opts[m[1]] = rest[++i];
  }
  return { cmd, opts };
}

function needName(v, what) {
  if (typeof v !== 'string' || !NAME_RE.test(v)) throw new UsageError(`${what} 只能用英數字與 . _ -（拿到 ${v === undefined ? '（沒給）' : v}）`);
  return v;
}

function runList(v) {
  if (typeof v !== 'string' || v === '') throw new UsageError('要給 --runs a[,b…]');
  const names = v.split(',').map((s) => s.trim());
  names.forEach((n) => needName(n, 'run 名稱'));
  if (new Set(names).size !== names.length) throw new UsageError('--runs 有重複的名稱');
  return names;
}

function readJson(file) {
  const text = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
  return JSON.parse(text);
}

function writeJson(file, obj) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(obj, null, 2)}\n`, 'utf8');
}

function loadPages(root) {
  const file = path.join(root, 'pages.json');
  if (!fs.existsSync(file)) throw new UsageError(`找不到 ${file}`);
  const data = readJson(file);
  if (!data || !Array.isArray(data.pages)) throw new Error(`${file}：要有 pages 陣列`);
  return data.pages;
}

// pages.json 的基本檢查（id 格式與重複、file 是安全的相對路徑）；有問題就印出、以結束碼 1 結束
function loadPagesChecked(root) {
  const pages = loadPages(root);
  const problems = S.checkPagesBasic(pages);
  if (problems.length) throw new CheckError(`pages.json 有問題 ${problems.length} 處（先修好再算分）：\n${problems.map((p) => `  ${p}`).join('\n')}`);
  return pages;
}

function filterPages(pages, only) {
  const ok = pages.filter((p) => p && S.isGoodPageId(p.id));
  return only ? ok.filter((p) => p.set === only) : ok;
}

const pagePath = (root, p) => path.join(root, ...String(p.file).split(/[\\/]/));
const mediaTypeOf = (type) => (type === 'png' ? 'image/png' : 'image/jpeg');

// 讀一頁的參考答案：沒有 → null；壞了 → { error }
function loadRef(root, id) {
  const file = path.join(root, 'ref', `${id}.json`);
  if (!fs.existsSync(file)) return null;
  try {
    const doc = readJson(file);
    const v = S.validateRef(doc, { pageId: id });
    return v.ok ? { doc } : { error: v.errors.join('；') };
  } catch (e) {
    return { error: `讀不了：${e.message}` };
  }
}

// 讀一個 run 對一頁的結果檔：沒有 → null；壞了 → { error }；正常 → { doc, imageExists }
function loadRun(root, name, id) {
  const dir = path.join(root, 'runs', name);
  const file = path.join(dir, `${id}.json`);
  if (!fs.existsSync(file)) return null;
  let doc;
  try { doc = readJson(file); } catch (e) { return { error: `讀不了：${e.message}` }; }
  const v = S.validateRun(doc, { pageId: id });
  if (!v.ok) return { error: v.errors.join('；') };
  const imageExists = typeof doc.image === 'string' && fs.existsSync(path.join(dir, ...doc.image.split('/')));
  return { doc, imageExists };
}

// 讀 run 說明檔 runs/<run>/run.json（選填）：沒有 → { info:null }；壞了 → { info:null, error }
function loadRunInfo(root, name) {
  const file = path.join(root, 'runs', name, 'run.json');
  if (!fs.existsSync(file)) return { info: null };
  let doc;
  try { doc = readJson(file); } catch (e) { return { info: null, error: `讀不了：${e.message}` }; }
  const v = S.validateRunInfo(doc);
  return v.ok ? { info: doc } : { info: null, error: v.errors.join('；') };
}

// ---------------------------------------------------------------------------
// 文字表（中日文字算 2 格寬）
// ---------------------------------------------------------------------------

function strWidth(s) {
  let w = 0;
  for (const ch of String(s)) {
    const c = ch.codePointAt(0);
    w += (c >= 0x1100 && c <= 0x115f) || (c >= 0x2e80 && c <= 0xa4cf) || (c >= 0xac00 && c <= 0xd7a3) || (c >= 0xf900 && c <= 0xfaff)
      || (c >= 0xfe30 && c <= 0xfe4f) || (c >= 0xff00 && c <= 0xff60) || (c >= 0xffe0 && c <= 0xffe6) || c >= 0x20000 ? 2 : 1;
  }
  return w;
}

// rows：二維陣列（第一列是表頭）；right：靠右對齊的欄位索引
function table(rows, right = new Set()) {
  const widths = rows[0].map((_, i) => Math.max(...rows.map((r) => strWidth(r[i]))));
  return rows.map((r) => r.map((c, i) => {
    const pad = ' '.repeat(widths[i] - strWidth(c));
    return right.has(i) ? pad + c : c + pad;
  }).join('  ').trimEnd()).join('\n');
}

const pct = (x) => (typeof x === 'number' && Number.isFinite(x) ? `${(x * 100).toFixed(1)}%` : '—');
const num = (x) => (typeof x === 'number' && Number.isFinite(x) ? String(Math.round(x)) : '—');
const idList = (a) => a.map((x) => `#${x}`).join(' ');

// ---------------------------------------------------------------------------
// list
// ---------------------------------------------------------------------------

function cmdList(root) {
  const pages = loadPages(root);
  const problems = [];
  const seen = new Set();
  const count = (field) => {
    const m = new Map();
    for (const p of pages) for (const k of S.groupKeys(p || {}, field)) m.set(k, (m.get(k) || 0) + 1);
    return [...m.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([k, n]) => `${k} ${n}`).join('、');
  };
  console.log(`總頁數 ${pages.length}`);
  console.log(`set：${count('set')}`);
  console.log(`genre：${count('genre')}`);
  console.log(`tag（一頁多個 tag 各算一次）：${count('tag')}`);
  const rows = [['id', 'set', 'genre', '尺寸', '參考', 'tags', '檢查']];
  let withRef = 0;
  pages.forEach((p, i) => {
    const issues = [];
    if (!p || typeof p !== 'object') { problems.push(`pages[${i}] 不是物件`); return; }
    const id = typeof p.id === 'string' ? p.id : `(pages[${i}])`;
    if (!S.isGoodPageId(p.id)) issues.push('id 不合格（要是可當檔名的字串，不能叫 run）');
    else if (seen.has(p.id)) issues.push('id 重複');
    seen.add(p.id);
    if (!(Number.isInteger(p.w) && Number.isInteger(p.h) && p.w > 0 && p.h > 0)) issues.push('w／h 要是正整數');
    const fileIssue = S.checkPagesBasic([{ id: 'x', file: p.file }]).map((s) => s.replace(/^x：/, ''));
    if (fileIssue.length) issues.push(...fileIssue);
    else {
      const f = pagePath(root, p);
      if (!fs.existsSync(f)) issues.push(`檔案不存在：${p.file}`);
      else {
        const buf = fs.readFileSync(f);
        const sha = crypto.createHash('sha256').update(buf).digest('hex');
        if (typeof p.sha256 !== 'string') issues.push('沒有 sha256');
        else if (sha !== p.sha256.toLowerCase()) issues.push(`sha256 不符（實際 ${sha.slice(0, 12)}…）`);
        const dim = S.parseImageSize(buf);
        if (!dim) issues.push('不是認得的 PNG／JPEG');
        else if (dim.width !== p.w || dim.height !== p.h) issues.push(`尺寸不符（實際 ${dim.width}×${dim.height}）`);
      }
    }
    let refMark = '—';
    if (S.isGoodPageId(p.id)) {
      const r = loadRef(root, p.id);
      if (r && r.error) { refMark = '壞'; issues.push(`參考答案有問題：${r.error}`); }
      else if (r) { refMark = '有'; withRef++; }
    }
    if (issues.length) problems.push(`${id}：${issues.join('；')}`);
    rows.push([id, String(p.set ?? S.NONE_KEY), String(p.genre ?? S.NONE_KEY), `${p.w}×${p.h}`, refMark,
      Array.isArray(p.tags) ? p.tags.join(',') : '', issues.length ? '有問題' : 'ok']);
  });
  console.log(`有參考答案 ${withRef} 頁`);
  console.log('');
  console.log(table(rows));
  if (problems.length) {
    console.log(`\n有問題 ${problems.length} 處：`);
    for (const p of problems) console.log(`  ${p}`);
    return 1;
  }
  console.log('\n全部檢查通過');
  return 0;
}

// ---------------------------------------------------------------------------
// detect-current
// ---------------------------------------------------------------------------

// 跑一次偵測腳本：stdin 一行 JSON、stdout 最後一行 JSON。回 { res, ms }；失敗丟錯
function runDetect(python, input) {
  return new Promise((resolve, reject) => {
    const t0 = process.hrtime.bigint();
    const child = spawn(python, ['-I', '-B', DETECT_SCRIPT], { cwd: os.tmpdir(), windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
    const chunks = [];
    const timer = setTimeout(() => { child.kill(); }, DETECT_TIMEOUT_MS);
    child.stdout.on('data', (c) => chunks.push(c));
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      const ms = Number(process.hrtime.bigint() - t0) / 1e6;
      const lines = Buffer.concat(chunks).toString('utf8').trim().split(/\r?\n/);
      try { resolve({ res: JSON.parse(lines[lines.length - 1]), ms }); }
      catch { reject(new Error(`偵測沒有回 JSON（結束碼 ${code}）`)); }
    });
    child.stdin.on('error', () => {});
    child.stdin.end(input);
  });
}

function defaultPython() {
  const base = process.env.LOCALAPPDATA;
  return base ? path.join(base, 'Yakuru', 'whisper-venv', 'Scripts', 'python.exe') : null;
}

async function cmdDetectCurrent(root, opts) {
  const runName = needName(opts.run || DEFAULT_DETECT_RUN, '--run');
  const python = opts.python || defaultPython();
  if (!python || !fs.existsSync(python)) throw new UsageError(`找不到 Python：${python || '（沒有 LOCALAPPDATA）'}；用 --python 指定`);
  const pages = filterPages(loadPagesChecked(root), opts.only);
  if (!pages.length) throw new UsageError('沒有要跑的頁（檢查 --only）');
  const outDir = path.join(root, 'runs', runName);
  let bad = 0;
  const skipped = [];
  const versions = new Set();
  const rows = [['id', '框數', 'ms', '備註']];
  for (const p of pages) {
    const src = pagePath(root, p);
    if (!fs.existsSync(src)) { bad++; skipped.push(`${p.id}（${p.file}）`); rows.push([p.id, '—', '—', `原圖不存在：${p.file}，略過`]); continue; }
    const buf = fs.readFileSync(src);
    const dim = S.parseImageSize(buf);
    if (!dim) { bad++; rows.push([p.id, '—', '—', '不是認得的 PNG／JPEG，略過']); continue; }
    const input = `${JSON.stringify({ imageBase64: buf.toString('base64'), mediaType: mediaTypeOf(dim.type), width: dim.width, height: dim.height })}\n`;
    let r;
    try { r = await runDetect(python, input); } catch (e) { bad++; rows.push([p.id, '—', '—', `失敗：${e.message}`]); continue; }
    const { res, ms } = r;
    if (!res || res.ok !== true) { bad++; rows.push([p.id, '—', num(ms), `失敗：${res && res.code}／${res && res.reason}`]); continue; }
    const doc = {
      page: p.id, run: runName, step: 'detect', model: String(res.version), ms: Math.round(ms),
      blocks: (res.manga ? res.regions : []).map((g) => {
        const b = { id: g.id, box: g.box };
        if (g.kind !== undefined) b.kind = g.kind;
        if (g.dir !== undefined) b.dir = g.dir;
        return b;
      }),
    };
    if (!res.manga) doc.note = `manga=false why=${res.why}`;
    const v = S.validateRun(doc, { pageId: p.id });
    if (!v.ok) { bad++; rows.push([p.id, '—', num(ms), `偵測輸出不合格式：${v.errors.join('；')}`]); continue; }
    writeJson(path.join(outDir, `${p.id}.json`), doc);
    versions.add(doc.model);
    rows.push([p.id, String(doc.blocks.length), num(ms), doc.note || '']);
  }
  console.log(table(rows, new Set([1, 2])));
  if (versions.size) {
    // run 說明檔：ms 的量法寫清楚（和別的 run 比耗時要先看這個）
    writeJson(path.join(outDir, 'run.json'), {
      model: `render/manga_detect.py ${[...versions].join(',')}`, device: 'cpu', loadMs: null,
      msNote: DETECT_MS_NOTE, note: 'detect-current 自動寫（規則式偵測，沒有模型載入）',
    });
  }
  if (skipped.length) console.log(`\n原圖不存在、略過 ${skipped.length} 頁：${skipped.join('、')}`);
  console.log(`\n寫到 ${outDir}（${pages.length - bad}/${pages.length} 頁）`);
  return bad ? 1 : 0;
}

// ---------------------------------------------------------------------------
// score／page
// ---------------------------------------------------------------------------

function buildScoreFor(root, opts) {
  const runNames = runList(opts.runs);
  const step = opts.step || 'auto';
  if (!['auto', 'detect', 'ocr'].includes(step)) throw new UsageError('--step 只能是 auto、detect 或 ocr');
  const pages = filterPages(loadPagesChecked(root), opts.only);
  if (!pages.length) throw new UsageError('沒有頁（檢查 --only）');
  const warnings = [];
  const refs = {};
  for (const p of pages) {
    const r = loadRef(root, p.id);
    if (r && r.error) warnings.push(`ref/${p.id}.json：${r.error}（當成沒有參考答案）`);
    refs[p.id] = r && r.doc ? r.doc : null;
  }
  const runs = {};
  const runInfo = {};
  for (const n of runNames) {
    if (!fs.existsSync(path.join(root, 'runs', n))) warnings.push(`runs/${n} 不存在`);
    const ri = loadRunInfo(root, n);
    if (ri.error) warnings.push(`runs/${n}/run.json：${ri.error}（當成沒有說明檔）`);
    runInfo[n] = ri.info;
    runs[n] = {};
    for (const p of pages) {
      const r = loadRun(root, n, p.id);
      if (r && r.error) warnings.push(`runs/${n}/${p.id}.json：${r.error}（當成缺頁）`);
      runs[n][p.id] = r;
    }
  }
  const score = S.buildScore({ pages, refs, runs, runNames, step, runInfo, meta: { generatedAt: new Date().toISOString(), root, only: opts.only || null } });
  return { score, warnings };
}

// 會讓比較結論不可信、要以結束碼 1 結束的情況：缺頁、兩個 run 計分的頁不一致。回要印的「注意」行。
function scoreProblems(score) {
  const out = [];
  for (const n of score.runs) {
    const s = score.summary[n];
    if (s.absent > 0) {
      const ids = score.pages.filter((pp) => !pp.runs[n].present).map((pp) => pp.id);
      out.push(`${n} 缺 ${s.absent} 頁（其中 ${s.absentScored} 頁有參考答案，已當全漏計入分母）：${ids.slice(0, 20).join('、')}${ids.length > 20 ? ' …' : ''}`);
    }
  }
  const c = score.compare;
  if (c && c.verdict === 'mismatch') {
    out.push(`${c.label}（不下「較好／差不多」判定）：${c.diffPages.map((d) => `${d.page}（${c.a} ${d.charsA ?? '不計'} 字／${c.b} ${d.charsB ?? '不計'} 字）`).join('、')}`);
  }
  return out;
}

const msNoteOf = (score, n) => (score.runInfo && score.runInfo[n] && score.runInfo[n].msNote) || '未說明';

function printScore(score) {
  const names = score.runs;
  const anyOcr = names.some((n) => score.ocrRuns[n]);
  const detHead = ['run', '頁', '缺頁', '有參考', '應找', '找到', '部分', '嚴recall', '寬recall', '漏', '多框', '中性', 'split', 'merged', 'ms中位', 'ms p90'];
  const detRow = (label, s) => [label, s.pages, s.absent, s.scored, s.refN, s.found, s.partial, pct(s.recall), pct(s.recallLoose), s.missed, s.extra, s.neutral, s.split, s.merged, num(s.ms.median), num(s.ms.p90)].map(String);
  const ocrHead = ['run', '頁數', '群組', '參考塊', '字數', '錯字', 'CER', 'CER扣漏', '漏塊', '全對率', '不計群組'];
  const ocrRow = (label, s) => (s.ocr ? [label, s.ocr.pages, s.ocr.n, s.ocr.refBlocks, s.ocr.chars, s.ocr.errors, pct(s.ocr.cer), pct(s.ocr.cerFound), s.ocr.missingBlocks, pct(s.ocr.exactRate), s.ocr.skipped]
    : [label, '—', '—', '—', '—', '—', '—', '—', '—', '—', '—']).map(String);
  const R = (n) => new Set(Array.from({ length: n - 1 }, (_, i) => i + 1));
  console.log('== 找字（只算有參考答案的頁；缺頁的參考塊當全漏）==');
  console.log(table([detHead, ...names.map((n) => detRow(n, score.summary[n]))], R(detHead.length)));
  console.log('嚴recall＝找到／應找；寬recall＝（找到＋部分）／應找。recall 要和多框、merged 一起看（整頁一個大框也會得到高 recall）。');
  for (const n of names) console.log(`ms 的量法［${n}］：${msNoteOf(score, n)}`);
  if (anyOcr) {
    console.log('\n== 讀字（以群組為單位；缺頁、沒有 text 的框都照算）==');
    console.log(table([ocrHead, ...names.map((n) => ocrRow(n, score.summary[n]))], R(ocrHead.length)));
    if (score.compare) {
      const c = score.compare;
      console.log(c.verdict === 'n/a' || c.verdict === 'mismatch' ? `\n比較：${c.label}`
        : `\n比較：${c.b} 的 CER − ${c.a} 的 CER ＝ ${c.diffPp.toFixed(2)} 個百分點 → ${c.label}（差 ≤ ${S.CLOSE_PP} 算差不多）`);
    }
  }
  for (const field of ['set', 'genre', 'tag']) {
    const g = score.groups[field];
    const rows = [[field, ...detHead]];
    for (const k of Object.keys(g)) for (const n of names) rows.push([k, ...detRow(n, g[k].runs[n])]);
    console.log(`\n== 依 ${field} 分組（找字）==`);
    console.log(table(rows, new Set([...R(detHead.length)].map((i) => i + 1))));
    if (anyOcr) {
      const o = [[field, ...ocrHead]];
      for (const k of Object.keys(g)) for (const n of names) o.push([k, ...ocrRow(n, g[k].runs[n])]);
      console.log(`\n== 依 ${field} 分組（讀字）==`);
      console.log(table(o, new Set([...R(ocrHead.length)].map((i) => i + 1))));
    }
  }
  console.log('\n== 每頁 ==');
  const idW = Math.max(...score.pages.map((pp) => strWidth(pp.id)));
  for (const pp of score.pages) for (const n of names) {
    const r = pp.runs[n];
    const d = r.det;
    let line = '';
    if (!r.present) line = (r.error ? `結果檔有問題：${r.error}` : '沒有結果檔') + (d && !d.noRef ? '（缺頁，當全漏）' : '');
    else if (d.noRef) line = `${d.detN} 框（沒有參考答案）`;
    if (d && !d.noRef) {
      line += `${line ? '  ' : ''}${d.found}/${d.refN} ${pct(d.recall)}`;
      if (d.partial.length) line += `  部分 ${idList(d.partial)}`;
      if (d.missed.length) line += `  漏 ${idList(d.missed)}`;
      if (d.extra.length) line += `  多框 ${idList(d.extra)}`;
      if (d.neutral.length) line += `  中性 ${idList(d.neutral)}`;
      if (d.split.length) line += `  split ${idList(d.split)}`;
      if (d.merged.length) line += `  merged ${d.merged.map(([di, rs]) => `#${di}→${idList(rs)}`).join('，')}`;
    }
    if (r.ocr && !r.ocr.noRef) {
      line += `  CER ${pct(r.ocr.cer)} 漏塊 ${r.ocr.missingBlocks}`;
      if (r.ocr.skipped) line += ` 不計 ${r.ocr.groups.filter((g) => g.skipped).map((g) => idList(g.refIds)).join('，')}`;
    }
    if (r.present && r.note) line += `  （${r.note}）`;
    console.log(`${pp.id}${' '.repeat(idW - strWidth(pp.id))}  [${n}]  ${line}`);
  }
}

function printProblems(lines) {
  if (!lines.length) return;
  console.log('');
  for (const l of lines) console.log(`！！注意：${l}`);
}

function cmdScore(root, opts) {
  const outName = opts.out === undefined ? null : needName(opts.out, '--out');
  const { score, warnings } = buildScoreFor(root, opts);
  for (const w of warnings) console.log(`注意：${w}`);
  if (warnings.length) console.log('');
  printScore(score);
  const problems = scoreProblems(score);
  printProblems(problems);
  if (outName) {
    const f = path.join(root, 'out', outName, 'score.json');
    writeJson(f, score);
    console.log(`\n寫到 ${f}`);
  }
  return warnings.length || problems.length ? 1 : 0;
}

function cmdPage(root, opts) {
  const outName = needName(opts.out, '--out');
  const { score, warnings } = buildScoreFor(root, opts);
  for (const w of warnings) console.log(`注意：${w}`);
  const dir = path.join(root, 'out', outName);
  writeJson(path.join(dir, 'score.json'), score);
  fs.writeFileSync(path.join(dir, 'index.html'), buildPage(score), 'utf8');
  console.log(`寫到 ${path.join(dir, 'index.html')}（${score.pages.length} 頁、${score.runs.length} 個 run）`);
  const problems = scoreProblems(score);
  printProblems(problems);
  return warnings.length || problems.length ? 1 : 0;
}

// ---------------------------------------------------------------------------
// mark／union
// ---------------------------------------------------------------------------

// --from：ref、ref-draft/<名稱>、或 run 名稱 → { dir, isRef, draft }
function sourceOf(root, from) {
  if (from === 'ref') return { dir: path.join(root, 'ref'), isRef: true, draft: false };
  const m = /^ref-draft\/(.+)$/.exec(String(from || ''));
  if (m) return { dir: path.join(root, 'ref-draft', needName(m[1], 'ref-draft 名稱')), isRef: true, draft: true };
  return { dir: path.join(root, 'runs', needName(from, '--from')), isRef: false, draft: false };
}

function cmdMark(root, opts) {
  const outName = needName(opts.out, '--out');
  const src = sourceOf(root, opts.from);
  const python = opts.python || defaultPython();
  if (!python || !fs.existsSync(python)) throw new UsageError(`找不到 Python：${python || '（沒有 LOCALAPPDATA）'}；用 --python 指定`);
  const pages = filterPages(loadPagesChecked(root), opts.only);
  if (!fs.existsSync(src.dir)) { console.log(`來源資料夾不存在：${src.dir}`); return 1; }
  const outDir = path.join(root, 'marked', outName);
  const jobs = [];
  let bad = 0;
  for (const p of pages) {
    const f = path.join(src.dir, `${p.id}.json`);
    if (!fs.existsSync(f)) continue;
    let doc;
    try { doc = readJson(f); } catch (e) { bad++; console.log(`${p.id}：讀不了 ${f}（${e.message}）`); continue; }
    const v = src.isRef ? S.validateRef(doc, { pageId: p.id, draft: src.draft }) : S.validateRun(doc, { pageId: p.id });
    if (!v.ok) { bad++; console.log(`${p.id}：${v.errors.join('；')}`); continue; }
    const img = pagePath(root, p);
    if (!fs.existsSync(img)) { bad++; console.log(`${p.id}：原圖不存在 ${p.file}`); continue; }
    const blocks = src.isRef ? doc.blocks : S.runBlocks(doc);
    jobs.push({ src: img, dst: path.join(outDir, `${p.id}.jpg`), boxes: blocks.map((b) => ({ id: b.id, box: b.box, neutral: src.isRef && b.translate === false })) });
  }
  if (!jobs.length) { console.log(`${src.dir} 裡沒有這些頁的檔（沒有產生標號圖）`); return 1; }
  fs.mkdirSync(outDir, { recursive: true });
  const jobFile = path.join(os.tmpdir(), `manga-compare-mark-${process.pid}-${Date.now()}.json`);
  fs.writeFileSync(jobFile, JSON.stringify({ jobs }), 'utf8');
  return new Promise((resolve) => {
    const child = spawn(python, ['-I', '-B', MARK_SCRIPT, jobFile], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = ''; let err = '';
    child.stdout.on('data', (c) => { out += c; });
    child.stderr.on('data', (c) => { err += c; });
    let finished = false;
    const done = (code) => {
      if (finished) return;
      finished = true;
      try { fs.unlinkSync(jobFile); } catch { /* 暫存檔刪不掉不影響結果 */ }
      process.stdout.write(out);
      if (code !== 0 && err.trim()) console.log(err.trim().split(/\r?\n/).slice(-3).join('\n'));
      // 只算 mark.py 回報「ok」的張數（失敗的頁不算）
      const ok = out.split(/\r?\n/).filter((l) => l.startsWith('ok ')).length;
      const failed = jobs.length - ok;
      console.log(`標號圖 ${ok} 張 → ${outDir}${failed ? `（失敗 ${failed} 張）` : ''}`);
      resolve(code === 0 && !bad && !failed ? 0 : 1);
    };
    child.on('error', (e) => { console.log(`啟動 Python 失敗：${e.message}`); done(1); });
    child.on('close', (code) => done(code));
  });
}

function cmdUnion(root, opts) {
  const runNames = runList(opts.runs);
  if (runNames.length < 2) throw new UsageError('union 要給至少 2 個 run');
  const outName = needName(opts.out, '--out');
  const pages = filterPages(loadPagesChecked(root), opts.only);
  const outDir = path.join(root, 'ref-draft', outName);
  const rows = [['id', ...runNames.map((n) => `${n} 框數`), '合成後']];
  let bad = 0;
  for (const n of runNames) {
    if (!fs.existsSync(path.join(root, 'runs', n))) { bad++; console.log(`注意：runs/${n} 不存在`); }
  }
  for (const p of pages) {
    const got = [];
    const counts = [];
    for (const n of runNames) {
      const r = loadRun(root, n, p.id);
      if (r && r.error) { bad++; console.log(`注意：runs/${n}/${p.id}.json：${r.error}`); }
      if (r && r.doc) { got.push({ name: n, blocks: r.doc.blocks }); counts.push(String(r.doc.blocks.length)); }
      else counts.push('—');
    }
    if (!got.length) continue;
    const draft = S.unionBlocks(p.id, got);
    writeJson(path.join(outDir, `${p.id}.json`), draft);
    rows.push([p.id, ...counts, String(draft.blocks.length)]);
  }
  if (rows.length === 1) {
    console.log(`這些 run 在這些頁都沒有可用的結果檔，沒有寫任何檔（${runNames.join('、')}）`);
    return 1;
  }
  console.log(table(rows, new Set(rows[0].map((_, i) => i).slice(1))));
  console.log(`\n寫到 ${outDir}（${rows.length - 1} 頁）`);
  return bad ? 1 : 0;
}

// ---------------------------------------------------------------------------

async function main(argv) {
  const { cmd, opts } = parseArgs(argv);
  const cmds = { list: 1, 'detect-current': 1, score: 1, page: 1, mark: 1, union: 1 };
  if (!cmd || !cmds[cmd]) throw new UsageError(cmd ? `不認得的指令：${cmd}` : '沒給指令');
  if (!opts.set) throw new UsageError('要給 --set <樣本根目錄>');
  const root = path.resolve(opts.set);
  if (!fs.existsSync(root)) throw new UsageError(`樣本根目錄不存在：${root}`);
  if (opts.only !== undefined && opts.only === '') throw new UsageError('--only 要給 set 名稱');
  switch (cmd) {
    case 'list': return cmdList(root);
    case 'detect-current': return cmdDetectCurrent(root, opts);
    case 'score': return cmdScore(root, opts);
    case 'page': return cmdPage(root, opts);
    case 'mark': return cmdMark(root, opts);
    default: return cmdUnion(root, opts);
  }
}

if (require.main === module) {
  main(process.argv.slice(2)).then((code) => { process.exitCode = code; }, (e) => {
    if (e instanceof UsageError) { console.error(`${e.message}\n\n${USAGE}`); process.exitCode = 2; }
    else if (e instanceof CheckError) { console.log(e.message); process.exitCode = 1; }
    else { console.error(e && e.stack ? e.stack : String(e)); process.exitCode = 1; }
  });
}

module.exports = { parseArgs, strWidth, table, UsageError, CheckError };
