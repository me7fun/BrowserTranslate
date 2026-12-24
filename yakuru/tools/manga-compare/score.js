'use strict';
// 開發用：漫畫翻譯換本機模型時的比較工具，格式、算分規則與用法見同資料夾 README.md（算分為什麼這樣定：docs/knowledge/pitfalls/scoring-tool-denominator-and-self-check.md）。

const FOUND_COVER = 0.5;
const PARTIAL_COVER = 0.2;
const OWN_COVER = 0.5;
const SPLIT_COVER = 0.2;
const MERGE_COVER = 0.5;
const EXTRA_COVER = 0.2;
const MATCH_COVER = 0.2;
const UNION_IOU = 0.5;
const CLOSE_PP = 2;
const EPS = 1e-9;

const STEPS = new Set(['detect', 'ocr', 'inpaint', 'render', 'full']);
const REF_SOURCES = new Set(['claude', 'human', 'old-trial', 'draft']);
const DEVICES = new Set(['cpu', 'cuda']);

const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------

const area = (b) => Math.max(0, b[2] - b[0]) * Math.max(0, b[3] - b[1]);

function interBox(a, b) {
  const x0 = Math.max(a[0], b[0]); const y0 = Math.max(a[1], b[1]);
  const x1 = Math.min(a[2], b[2]); const y1 = Math.min(a[3], b[3]);
  return x1 > x0 && y1 > y0 ? [x0, y0, x1, y1] : null;
}

function cover(ref, det) {
  const a = area(ref);
  if (!(a > 0)) return 0;
  const i = interBox(ref, det);
  return i ? area(i) / a : 0;
}

function iou(a, b) {
  const i = interBox(a, b);
  if (!i) return 0;
  const ia = area(i);
  return ia / (area(a) + area(b) - ia);
}

function unionArea(boxes) {
  const bs = boxes.filter((b) => area(b) > 0);
  if (!bs.length) return 0;
  const xs = [...new Set(bs.flatMap((b) => [b[0], b[2]]))].sort((p, q) => p - q);
  const ys = [...new Set(bs.flatMap((b) => [b[1], b[3]]))].sort((p, q) => p - q);
  let total = 0;
  for (let i = 0; i + 1 < xs.length; i++) {
    const cx = (xs[i] + xs[i + 1]) / 2;
    const col = bs.filter((b) => b[0] < cx && cx < b[2]);
    if (!col.length) continue;
    for (let j = 0; j + 1 < ys.length; j++) {
      const cy = (ys[j] + ys[j + 1]) / 2;
      if (col.some((b) => b[1] < cy && cy < b[3])) total += (xs[i + 1] - xs[i]) * (ys[j + 1] - ys[j]);
    }
  }
  return total;
}

function coverByUnion(target, boxes) {
  const a = area(target);
  if (!(a > 0)) return 0;
  const clipped = [];
  for (const b of boxes) { const i = interBox(target, b); if (i) clipped.push(i); }
  return unionArea(clipped) / a;
}

function median(nums) {
  const s = nums.filter(isNum).sort((p, q) => p - q);
  if (!s.length) return null;
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

function percentile(nums, p) {
  const s = nums.filter(isNum).sort((a, b) => a - b);
  if (!s.length) return null;
  const k = Math.min(s.length, Math.max(1, Math.ceil((p / 100) * s.length)));
  return s[k - 1];
}

function readingOrder(blocks, size, horizontal = false) {
  const items = blocks.map((b) => ({ b, cx: (b.box[0] + b.box[2]) / 2, cy: (b.box[1] + b.box[3]) / 2 }));
  const dim = horizontal ? (b) => b.box[3] - b.box[1] : (b) => b.box[2] - b.box[0];
  const tol = (isNum(size) ? size : median(blocks.map(dim)) || 0) / 2;
  const main = horizontal ? (it) => it.cy : (it) => -it.cx;
  const sub = horizontal ? (it) => it.cx : (it) => it.cy;
  items.sort((p, q) => main(p) - main(q) || sub(p) - sub(q));
  const lines = [];
  for (const it of items) {
    const line = lines[lines.length - 1];
    if (line && main(it) - main(line[0]) < tol) line.push(it);
    else lines.push([it]);
  }
  return lines.flatMap((line) => line.sort((p, q) => sub(p) - sub(q) || main(p) - main(q))).map((it) => it.b);
}

const isAllH = (blocks) => blocks.length > 0 && blocks.every((b) => b.dir === 'h');
const groupOrder = (blocks) => readingOrder(blocks, undefined, isAllH(blocks));

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------

function checkBox(box, where, errors) {
  if (!Array.isArray(box) || box.length !== 4 || !box.every(isNum)) {
    errors.push(`${where}.box 要是 4 個數字 [x0,y0,x1,y1]`);
    return;
  }
  if (!(box[2] > box[0] && box[3] > box[1])) errors.push(`${where}.box 右下要大於左上（拿到 [${box.join(',')}]）`);
  if (box[0] < 0 || box[1] < 0) errors.push(`${where}.box 不能是負座標（拿到 [${box.join(',')}]）`);
}

function isSafeRelPath(p) {
  return typeof p === 'string' && p !== '' && !p.includes('\\') && !p.startsWith('/') && !/^[A-Za-z]:/.test(p)
    && !p.split('/').some((seg) => seg === '..' || seg === '' || seg === '.');
}

function checkIds(blocks, where, errors, required) {
  const seen = new Set();
  let given = 0; let omitted = 0;
  blocks.forEach((b, i) => {
    if (!isPlainObject(b)) return;
    if (b.id === undefined) { omitted++; if (required) errors.push(`${where}[${i}].id 必填`); return; }
    given++;
    if (!(isNum(b.id) || (typeof b.id === 'string' && b.id !== ''))) { errors.push(`${where}[${i}].id 要是數字或非空字串`); return; }
    const k = String(b.id);
    if (seen.has(k)) errors.push(`${where}[${i}].id 重複（${k}）`);
    seen.add(k);
  });
  if (!required && given && omitted) errors.push(`${where} 的 id 要全部給或全部省略（${given} 個有給、${omitted} 個沒給）`);
}

function checkDir(b, w, errors) {
  if (b.dir !== undefined && b.dir !== null && b.dir !== 'v' && b.dir !== 'h') errors.push(`${w}.dir 只能是 v 或 h`);
}

function validateRun(obj, { pageId } = {}) {
  const errors = [];
  if (!isPlainObject(obj)) return { ok: false, errors: ['結果檔要是 JSON 物件'] };
  if (typeof obj.page !== 'string' || obj.page === '') errors.push('page 必填（頁 id 字串）');
  else if (pageId !== undefined && obj.page !== pageId) errors.push(`page 是「${obj.page}」，和檔名的「${pageId}」不同`);
  if (obj.run !== undefined && typeof obj.run !== 'string') errors.push('run 要是字串');
  if (obj.step !== undefined && !STEPS.has(obj.step)) errors.push(`step 只能是 ${[...STEPS].join('|')}（拿到 ${JSON.stringify(obj.step)}）`);
  if (obj.model !== undefined && typeof obj.model !== 'string') errors.push('model 要是字串');
  if (obj.ms !== undefined && obj.ms !== null && !(isNum(obj.ms) && obj.ms >= 0)) errors.push('ms 要是非負數字');
  if (obj.image !== undefined && obj.image !== null && !isSafeRelPath(obj.image)) errors.push('image 要是 run 資料夾裡的相對路徑（用 /、不能有 ..）');
  if (!Array.isArray(obj.blocks)) {
    errors.push('blocks 必填（陣列，沒找到字就給空陣列）');
  } else {
    obj.blocks.forEach((b, i) => {
      const w = `blocks[${i}]`;
      if (!isPlainObject(b)) { errors.push(`${w} 要是物件`); return; }
      checkBox(b.box, w, errors);
      if (b.kind !== undefined && b.kind !== null && typeof b.kind !== 'string') errors.push(`${w}.kind 要是字串`);
      checkDir(b, w, errors);
      if (b.score !== undefined && b.score !== null && !isNum(b.score)) errors.push(`${w}.score 要是數字`);
      if (b.text !== undefined && b.text !== null && typeof b.text !== 'string') errors.push(`${w}.text 要是字串`);
    });
    checkIds(obj.blocks, 'blocks', errors, false);
  }
  return { ok: errors.length === 0, errors };
}

function validateRef(obj, { pageId, draft = false } = {}) {
  const errors = [];
  if (!isPlainObject(obj)) return { ok: false, errors: ['參考答案要是 JSON 物件'] };
  if (typeof obj.page !== 'string' || obj.page === '') errors.push('page 必填（頁 id 字串）');
  else if (pageId !== undefined && obj.page !== pageId) errors.push(`page 是「${obj.page}」，和檔名的「${pageId}」不同`);
  if (obj.source !== undefined && !REF_SOURCES.has(obj.source)) errors.push(`source 只能是 ${[...REF_SOURCES].join('|')}`);
  if (!Array.isArray(obj.blocks)) {
    errors.push('blocks 必填（陣列）');
  } else {
    obj.blocks.forEach((b, i) => {
      const w = `blocks[${i}]`;
      if (!isPlainObject(b)) { errors.push(`${w} 要是物件`); return; }
      checkBox(b.box, w, errors);
      const okT = typeof b.translate === 'boolean' || (draft && b.translate === null);
      if (!okT) errors.push(`${w}.translate 要是 true 或 false${draft ? '（草稿可為 null）' : ''}`);
      if (b.kind !== undefined && b.kind !== null && typeof b.kind !== 'string') errors.push(`${w}.kind 要是字串`);
      checkDir(b, w, errors);
      if (b.text !== undefined && b.text !== null && typeof b.text !== 'string') errors.push(`${w}.text 要是字串或 null`);
    });
    checkIds(obj.blocks, 'blocks', errors, true);
  }
  return { ok: errors.length === 0, errors };
}

function validateRunInfo(obj) {
  const errors = [];
  if (!isPlainObject(obj)) return { ok: false, errors: ['run.json 要是 JSON 物件'] };
  for (const k of ['model', 'msNote', 'note']) if (obj[k] !== undefined && obj[k] !== null && typeof obj[k] !== 'string') errors.push(`${k} 要是字串`);
  if (obj.device !== undefined && obj.device !== null && !DEVICES.has(obj.device)) errors.push(`device 只能是 ${[...DEVICES].join('|')}`);
  if (obj.loadMs !== undefined && obj.loadMs !== null && !(isNum(obj.loadMs) && obj.loadMs >= 0)) errors.push('loadMs 要是非負數字');
  return { ok: errors.length === 0, errors };
}

const ID_BAD_RE = /[\\/:*?"<>|\x00-\x1f]|^\.{1,2}$/;
const isGoodPageId = (id) => typeof id === 'string' && id !== '' && !ID_BAD_RE.test(id) && id !== 'run';
function checkPagesBasic(pages) {
  const problems = [];
  const seen = new Set();
  (Array.isArray(pages) ? pages : []).forEach((p, i) => {
    if (!isPlainObject(p)) { problems.push(`pages[${i}] 不是物件`); return; }
    const id = typeof p.id === 'string' ? p.id : `(pages[${i}])`;
    if (!isGoodPageId(p.id)) problems.push(`${id}：id 不合格（要是可當檔名的字串，不能含 \\ / : * ? " < > |，不能叫 run）`);
    else if (seen.has(p.id)) problems.push(`${id}：id 重複`);
    else seen.add(p.id);
    if (typeof p.file !== 'string' || p.file === '') problems.push(`${id}：沒有 file`);
    else if (p.file.includes('\\')) problems.push(`${id}：file 不能有反斜線（用 /）：${p.file}`);
    else if (p.file.startsWith('/') || /^[A-Za-z]:/.test(p.file)) problems.push(`${id}：file 要是相對於樣本根目錄的路徑，不能是絕對路徑：${p.file}`);
    else if (!isSafeRelPath(p.file)) problems.push(`${id}：file 不能有 ..、. 或空的路徑段：${p.file}`);
  });
  return problems;
}

const runBlocks = (run) => (run && Array.isArray(run.blocks) ? run.blocks : []).map((b, i) => ({ ...b, id: b.id === undefined ? i + 1 : b.id }));

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------

function scoreDetect(ref, run) {
  const dets = runBlocks(run);
  if (!ref) return { noRef: true, detN: dets.length };
  const refs = ref.blocks;
  const want = refs.filter((r) => r.translate === true);
  const out = { refN: want.length, found: 0, partial: [], missed: [], split: [], merged: [], extra: [], neutral: [], hit: [], recall: null, recallLoose: null, detN: dets.length, covers: {} };
  const interArea = (a, b) => { const i = interBox(a, b); return i ? area(i) : 0; };
  const best = dets.map((d) => Math.max(0, ...want.map((r) => interArea(r.box, d.box))));
  for (const r of want) {
    const touching = dets.filter((d) => interBox(r.box, d.box));
    const c = coverByUnion(r.box, touching.map((d) => d.box));
    out.covers[r.id] = c;
    if (c + EPS >= FOUND_COVER) out.found++;
    else if (c + EPS >= PARTIAL_COVER && touching.some((d) => cover(d.box, r.box) + EPS >= OWN_COVER)) out.partial.push(r.id);
    else out.missed.push(r.id);
    const mine = dets.filter((d, j) => {
      const ia = interArea(r.box, d.box);
      return ia > 0 && cover(r.box, d.box) + EPS >= SPLIT_COVER && ia >= best[j] * (1 - EPS);
    });
    if (mine.length >= 2) out.split.push(r.id);
  }
  const allBoxes = refs.map((r) => r.box);
  const wantBoxes = want.map((r) => r.box);
  for (const d of dets) {
    const both = want.filter((r) => cover(r.box, d.box) + EPS >= MERGE_COVER).map((r) => r.id);
    if (both.length >= 2) out.merged.push([d.id, both]);
    if (coverByUnion(d.box, allBoxes) + EPS < EXTRA_COVER) out.extra.push(d.id);
    else if (coverByUnion(d.box, wantBoxes) + EPS < EXTRA_COVER) out.neutral.push(d.id);
    else out.hit.push(d.id);
  }
  out.recall = want.length ? out.found / want.length : null;
  out.recallLoose = want.length ? (out.found + out.partial.length) / want.length : null;
  return out;
}

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------

function normalizeText(s) {
  if (typeof s !== 'string') return '';
  return s.normalize('NFKC')
    .replace(/[\s\u200B-\u200D\u2060\uFEFF\u00AD]+/gu, '')
    .replace(/[.・]{2,}/gu, '…')
    .replace(/[〜~]/gu, '〜')
    .replace(/[―—–─\u2010\u2212\-]/gu, 'ー');
}

function editDistance(a, b) {
  const s = Array.from(a); const t = Array.from(b);
  if (!s.length) return t.length;
  if (!t.length) return s.length;
  let prev = Array.from({ length: t.length + 1 }, (_, j) => j);
  for (let i = 1; i <= s.length; i++) {
    const cur = [i];
    for (let j = 1; j <= t.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (s[i - 1] === t[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[t.length];
}

function diffMarks(ref, got) {
  const s = Array.from(ref); const t = Array.from(got);
  const D = Array.from({ length: s.length + 1 }, (_, i) => {
    const row = new Array(t.length + 1).fill(0); row[0] = i; return row;
  });
  for (let j = 0; j <= t.length; j++) D[0][j] = j;
  for (let i = 1; i <= s.length; i++) {
    for (let j = 1; j <= t.length; j++) {
      D[i][j] = Math.min(D[i - 1][j] + 1, D[i][j - 1] + 1, D[i - 1][j - 1] + (s[i - 1] === t[j - 1] ? 0 : 1));
    }
  }
  const marks = t.map((ch) => ({ ch, bad: false }));
  let i = s.length; let j = t.length;
  while (j > 0) {
    if (i > 0 && D[i][j] === D[i - 1][j - 1] + (s[i - 1] === t[j - 1] ? 0 : 1)) {
      if (s[i - 1] !== t[j - 1]) marks[j - 1].bad = true;
      i--; j--;
    } else if (D[i][j] === D[i][j - 1] + 1) {
      marks[j - 1].bad = true; j--;
    } else {
      i--;
    }
  }
  return marks;
}

function mostlyNeutral(box, want, neutral) {
  if (!neutral.length) return false;
  if (coverByUnion(box, neutral.map((r) => r.box)) + EPS < OWN_COVER) return false;
  const bestN = Math.max(...neutral.map((r) => iou(box, r.box)));
  const bestT = Math.max(0, ...want.map((r) => iou(box, r.box)));
  return bestN > bestT;
}

const linked = (refBox, detBox) => cover(refBox, detBox) + EPS >= MATCH_COVER || cover(detBox, refBox) + EPS >= OWN_COVER;

function scoreOcr(ref, run) {
  if (!ref) return { noRef: true };
  const dets = runBlocks(run);
  const want = ref.blocks.filter((r) => r.translate === true);
  const neutral = ref.blocks.filter((r) => r.translate === false);
  const usable = dets.filter((d) => !mostlyNeutral(d.box, want, neutral));
  const R = want.length;
  const parent = Array.from({ length: R + usable.length }, (_, i) => i);
  const find = (i) => { while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; } return i; };
  const linkedDet = new Set();
  want.forEach((r, i) => usable.forEach((d, j) => {
    if (linked(r.box, d.box)) { parent[find(R + j)] = find(i); linkedDet.add(j); }
  }));
  const comps = new Map();
  want.forEach((r, i) => { const k = find(i); if (!comps.has(k)) comps.set(k, { refs: [], dets: [], first: i }); comps.get(k).refs.push(r); });
  usable.forEach((d, j) => { if (linkedDet.has(j)) comps.get(find(R + j)).dets.push(d); });
  const out = { groups: [], n: 0, refBlocks: 0, chars: 0, errors: 0, cer: null, cerFound: null, missingBlocks: 0, exact: 0, exactRate: null, skipped: 0 };
  let foundChars = 0; let foundErrors = 0;
  for (const g of [...comps.values()].sort((a, b) => a.first - b.first)) {
    const refs = groupOrder(g.refs);
    const ds = groupOrder(g.dets);
    const refIds = refs.map((r) => r.id); const detIds = ds.map((d) => d.id);
    const missing = ds.length === 0;
    const got = missing ? null : normalizeText(ds.map((d) => (typeof d.text === 'string' ? d.text : '')).join(''));
    const unknown = refs.some((r) => typeof r.text !== 'string');
    const want1 = unknown ? null : normalizeText(refs.map((r) => r.text).join(''));
    const len = want1 === null ? 0 : Array.from(want1).length;
    if (unknown || !len) {
      out.groups.push({ refIds, detIds, ref: want1, got, dist: null, len: null, missing, skipped: true });
      out.skipped++;
      continue;
    }
    const dist = missing ? len : editDistance(want1, got);
    out.groups.push({ refIds, detIds, ref: want1, got, dist, len, missing, skipped: false });
    out.n++; out.refBlocks += refs.length; out.chars += len; out.errors += dist;
    if (missing) out.missingBlocks++;
    else { foundChars += len; foundErrors += dist; if (dist === 0) out.exact++; }
  }
  out.cer = out.chars ? out.errors / out.chars : null;
  out.cerFound = foundChars ? foundErrors / foundChars : null;
  out.exactRate = out.n ? out.exact / out.n : null;
  return out;
}

const hasText = (run) => runBlocks(run).some((b) => typeof b.text === 'string');

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------

function summarize(entries) {
  const s = {
    pages: entries.length, present: 0, absent: 0, absentScored: 0, scored: 0, detN: 0,
    refN: 0, found: 0, partial: 0, recall: null, recallLoose: null, missed: 0, extra: 0, neutral: 0, split: 0, merged: 0,
    ocr: null, ms: { n: 0, median: null, p90: null },
  };
  const ms = [];
  let o = null;
  entries.forEach((e, idx) => {
    if (e.present) { s.present++; if (isNum(e.ms)) ms.push(e.ms); } else s.absent++;
    const d = e.det;
    if (d) s.detN += d.detN;
    if (d && !d.noRef) {
      s.scored++;
      if (!e.present) s.absentScored++;
      s.refN += d.refN; s.found += d.found; s.partial += d.partial.length; s.missed += d.missed.length; s.extra += d.extra.length;
      s.neutral += d.neutral.length; s.split += d.split.length; s.merged += d.merged.length;
    }
    if (e.ocr && !e.ocr.noRef) {
      if (!o) o = { pages: 0, n: 0, refBlocks: 0, chars: 0, errors: 0, foundChars: 0, foundErrors: 0, missingBlocks: 0, exact: 0, skipped: 0, perPage: {}, scoredRefs: {} };
      o.skipped += e.ocr.skipped;
      if (e.ocr.n > 0) {
        const key = e.id ?? String(idx);
        o.pages++; o.perPage[key] = e.ocr.chars;
        o.scoredRefs[key] = sortIds(e.ocr.groups.filter((g) => !g.skipped).flatMap((g) => g.refIds));
      }
      o.n += e.ocr.n; o.refBlocks += e.ocr.refBlocks; o.chars += e.ocr.chars; o.errors += e.ocr.errors;
      o.missingBlocks += e.ocr.missingBlocks; o.exact += e.ocr.exact;
      for (const g of e.ocr.groups) if (!g.skipped && !g.missing) { o.foundChars += g.len; o.foundErrors += g.dist; }
    }
  });
  s.recall = s.refN ? s.found / s.refN : null;
  s.recallLoose = s.refN ? (s.found + s.partial) / s.refN : null;
  if (o) {
    s.ocr = {
      pages: o.pages, n: o.n, refBlocks: o.refBlocks, chars: o.chars, errors: o.errors, missingBlocks: o.missingBlocks, exact: o.exact, skipped: o.skipped,
      cer: o.chars ? o.errors / o.chars : null,
      cerFound: o.foundChars ? o.foundErrors / o.foundChars : null,
      exactRate: o.n ? o.exact / o.n : null,
      perPage: o.perPage, scoredRefs: o.scoredRefs,
    };
  }
  s.ms = { n: ms.length, median: median(ms), p90: percentile(ms, 90) };
  return s;
}

const NONE_KEY = '(無)';
function groupKeys(page, field) {
  if (field === 'tag') {
    const tags = Array.isArray(page.tags) ? page.tags.filter((t) => typeof t === 'string' && t !== '') : [];
    return tags.length ? [...new Set(tags)] : [NONE_KEY];
  }
  const v = page[field];
  return [typeof v === 'string' && v !== '' ? v : NONE_KEY];
}

const sortIds = (a) => [...new Set(a.map(String))].sort((p, q) => p.localeCompare(q, 'en', { numeric: true }));

function scopeDiff(sumA, sumB) {
  const ra = (sumA && sumA.ocr && sumA.ocr.scoredRefs) || {};
  const rb = (sumB && sumB.ocr && sumB.ocr.scoredRefs) || {};
  const out = [];
  for (const k of sortIds([...Object.keys(ra), ...Object.keys(rb)])) {
    const a = new Set(ra[k] || []); const b = new Set(rb[k] || []);
    const onlyA = [...a].filter((x) => !b.has(x)); const onlyB = [...b].filter((x) => !a.has(x));
    if (onlyA.length || onlyB.length) out.push({ page: k, onlyA, onlyB });
  }
  return out;
}

const SCOPE_LABEL = '計分的頁／參考塊不一致';

function checkOcrScope(names, sums) {
  const list = names.filter((n) => sums[n] && sums[n].ocr);
  if (list.length < 2) return null;
  const [base, ...rest] = list;
  const mismatches = [];
  for (const n of rest) {
    const d = scopeDiff(sums[base], sums[n]);
    if (d.length) mismatches.push({ run: n, pages: d.map((x) => ({ page: x.page, onlyBase: x.onlyA, onlyRun: x.onlyB })) });
  }
  return { base, runs: list, mismatches };
}

function scopeLines(scope, maxPages = 20) {
  if (!scope || !scope.mismatches.length) return [];
  const idl = (a) => a.map((x) => `#${x}`).join(' ');
  return scope.mismatches.map((m) => {
    const ps = m.pages.slice(0, maxPages).map((p) => {
      const bits = [];
      if (p.onlyBase.length) bits.push(`只有 ${scope.base} 計分 ${idl(p.onlyBase)}`);
      if (p.onlyRun.length) bits.push(`只有 ${m.run} 計分 ${idl(p.onlyRun)}`);
      return `${p.page}（${bits.join('；')}）`;
    });
    return `${SCOPE_LABEL}（${m.run} 對 ${scope.base}；不下「較好／差不多」判定）：${ps.join('、')}${m.pages.length > maxPages ? ` …共 ${m.pages.length} 頁` : ''}`;
  });
}

function compareOcr(nameA, sumA, nameB, sumB) {
  const ca = sumA && sumA.ocr ? sumA.ocr.cer : null;
  const cb = sumB && sumB.ocr ? sumB.ocr.cer : null;
  const base = { a: nameA, b: nameB, cerA: ca, cerB: cb, diffPp: null, diffPages: [] };
  const na = { ...base, verdict: 'n/a', label: '無法比較（有一邊沒有讀字分數）' };
  if (!(sumA && sumA.ocr) || !(sumB && sumB.ocr)) return na;
  const diffPages = scopeDiff(sumA, sumB);
  if (diffPages.length) return { ...base, diffPages, verdict: 'mismatch', label: `無法比較：${SCOPE_LABEL}` };
  if (!isNum(ca) || !isNum(cb)) return na;
  const diffPp = Math.round((cb - ca) * 100 * 1e6) / 1e6;
  let verdict; let label;
  if (Math.abs(diffPp) <= CLOSE_PP + EPS) { verdict = 'close'; label = '差不多'; }
  else if (diffPp > 0) { verdict = 'a-better'; label = `${nameA} 較好`; }
  else { verdict = 'b-better'; label = `${nameB} 較好`; }
  return { ...base, diffPp, verdict, label };
}

function buildScore({ pages, refs, runs, runNames, step = 'auto', runInfo = {}, meta = {} }) {
  const EMPTY = { blocks: [] };
  const ocrOn = {};
  for (const name of runNames) {
    const rs = runs[name] || {};
    ocrOn[name] = step === 'ocr' || (step === 'auto' && pages.some((p) => rs[p.id] && rs[p.id].doc && hasText(rs[p.id].doc)));
  }
  const outPages = [];
  for (const p of pages) {
    const ref = refs[p.id] || null;
    const pr = {
      id: p.id, file: p.file, w: p.w, h: p.h, set: p.set ?? null, genre: p.genre ?? null,
      tags: Array.isArray(p.tags) ? p.tags : [], note: p.note ?? null,
      ref: ref ? { source: ref.source ?? null, notes: ref.notes ?? '', blocks: ref.blocks.map((b) => ({ id: b.id, box: b.box, kind: b.kind ?? null, dir: b.dir ?? null, translate: b.translate, text: b.text ?? null, note: b.note ?? '' })) } : null,
      runs: {},
    };
    for (const name of runNames) {
      const r = (runs[name] || {})[p.id];
      if (!r || r.error) {
        pr.runs[name] = { present: false, error: r ? r.error : null, det: ref ? scoreDetect(ref, EMPTY) : null, ocr: ref && ocrOn[name] ? scoreOcr(ref, EMPTY) : null };
        continue;
      }
      const doc = r.doc;
      const blocks = runBlocks(doc).map((b) => ({ id: b.id, box: b.box, kind: b.kind ?? null, dir: b.dir ?? null, text: typeof b.text === 'string' ? b.text : null }));
      pr.runs[name] = {
        present: true, step: doc.step ?? null, model: doc.model ?? null, ms: isNum(doc.ms) ? doc.ms : null,
        image: doc.image ?? null, imageExists: r.imageExists === true, note: doc.note ?? null, blocks,
        det: scoreDetect(ref, doc), ocr: ocrOn[name] ? scoreOcr(ref, doc) : null,
      };
    }
    outPages.push(pr);
  }
  const entriesOf = (name, list) => list.map((pp) => ({ ...pp.runs[name], id: pp.id }));
  const summary = {};
  for (const name of runNames) summary[name] = summarize(entriesOf(name, outPages));
  const groups = {};
  for (const field of ['set', 'genre', 'tag']) {
    const byKey = new Map();
    for (const pp of outPages) for (const k of groupKeys(pp, field)) {
      if (!byKey.has(k)) byKey.set(k, []);
      byKey.get(k).push(pp);
    }
    groups[field] = {};
    for (const k of [...byKey.keys()].sort()) {
      const list = byKey.get(k);
      groups[field][k] = { pages: list.length, runs: Object.fromEntries(runNames.map((n) => [n, summarize(entriesOf(n, list))])) };
    }
  }
  const compare = runNames.length === 2 && ocrOn[runNames[0]] && ocrOn[runNames[1]]
    ? compareOcr(runNames[0], summary[runNames[0]], runNames[1], summary[runNames[1]]) : null;
  const ocrScope = checkOcrScope(runNames.filter((n) => ocrOn[n]), summary);
  const info = Object.fromEntries(runNames.map((n) => [n, runInfo[n] || null]));
  return {
    version: 3, ...meta, step, runs: runNames, ocrRuns: ocrOn, runInfo: info,
    thresholds: { FOUND_COVER, PARTIAL_COVER, OWN_COVER, SPLIT_COVER, MERGE_COVER, EXTRA_COVER, MATCH_COVER, CLOSE_PP },
    summary, groups, compare, ocrScope, pages: outPages,
  };
}

function pageHasProblem(pp) {
  return Object.values(pp.runs).some((r) => r.det && !r.det.noRef
    && (!r.present || r.det.partial.length || r.det.missed.length || r.det.extra.length || r.det.split.length || r.det.merged.length
      || (r.ocr && !r.ocr.noRef && r.ocr.cer > 0)));
}

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------

function unionBlocks(pageId, runs) {
  const all = [];
  for (const r of runs) for (const b of runBlocks(r)) all.push({ run: r.name, box: b.box });
  const parent = all.map((_, i) => i);
  const find = (i) => { while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; } return i; };
  for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) {
    if (iou(all[i].box, all[j].box) + EPS >= UNION_IOU) parent[find(i)] = find(j);
  }
  const groups = new Map();
  all.forEach((it, i) => { const k = find(i); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(it); });
  const order = runs.map((r) => r.name);
  const merged = [...groups.values()].map((g) => ({
    box: [Math.min(...g.map((x) => x.box[0])), Math.min(...g.map((x) => x.box[1])), Math.max(...g.map((x) => x.box[2])), Math.max(...g.map((x) => x.box[3]))],
    from: order.filter((n) => g.some((x) => x.run === n)),
  }));
  const blocks = readingOrder(merged).map((b, i) => ({ id: i + 1, box: b.box, kind: null, translate: null, text: null, from: b.from, note: '' }));
  return { page: pageId, source: 'draft', blocks, notes: `由 ${order.join('、')} 的框合成的候選清單（IoU ≥ ${UNION_IOU} 視為同一塊）；translate／text 待填` };
}

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------

function parseImageSize(buf) {
  if (!Buffer.isBuffer(buf)) return null;
  if (buf.length >= 24 && buf.readUInt32BE(0) === 0x89504e47 && buf.readUInt32BE(4) === 0x0d0a1a0a && buf.toString('latin1', 12, 16) === 'IHDR') {
    return { type: 'png', width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
  }
  if (buf.length >= 4 && buf[0] === 0xff && buf[1] === 0xd8) {
    let i = 2;
    while (i + 3 < buf.length) {
      if (buf[i] !== 0xff) return null;
      let m = buf[i + 1];
      while (m === 0xff && i + 2 < buf.length) { i++; m = buf[i + 1]; }
      i += 2;
      if (m === 0xd8 || m === 0x01 || (m >= 0xd0 && m <= 0xd7)) continue;
      if (m === 0xd9 || m === 0xda) return null;
      if (i + 1 >= buf.length) return null;
      const len = buf.readUInt16BE(i);
      if (len < 2) return null;
      const isSof = m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc;
      if (isSof) {
        if (i + 7 > buf.length) return null;
        return { type: 'jpeg', width: buf.readUInt16BE(i + 5), height: buf.readUInt16BE(i + 3) };
      }
      i += len;
    }
  }
  return null;
}

module.exports = {
  FOUND_COVER, PARTIAL_COVER, OWN_COVER, SPLIT_COVER, MERGE_COVER, EXTRA_COVER, MATCH_COVER, UNION_IOU, CLOSE_PP, NONE_KEY,
  area, interBox, cover, iou, unionArea, coverByUnion, median, percentile, readingOrder, groupOrder,
  isSafeRelPath, isGoodPageId, checkPagesBasic, validateRun, validateRef, validateRunInfo, runBlocks,
  scoreDetect, normalizeText, editDistance, diffMarks, scoreOcr, hasText,
  summarize, groupKeys, scopeDiff, checkOcrScope, compareOcr, SCOPE_LABEL, buildScore, pageHasProblem, scopeLines,
  unionBlocks, parseImageSize,
};
