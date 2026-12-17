'use strict';
// 開發用（不在伺服器執行、不進打包）：漫畫翻譯各步驟換本機模型時的比較工具——純函式部分。
// 結果檔／參考答案的格式檢查、找字與讀字的算分、彙總與分組、兩個 run 的比較、多個 run 合成候選框、圖檔頭解析。
// 這裡不讀檔、不印東西；讀寫檔在 cli.js，並排頁在 page.js。格式與規則的說明見同資料夾 README.md。
//
// 座標一律是原圖像素 [x0, y0, x1, y1]（左上含、右下不含，整數或小數都收）。

// ---------------------------------------------------------------------------
// 門檻（README「算分規則」逐條說明）
// ---------------------------------------------------------------------------

// 參考塊「找到」：和它相交的所有框的聯集蓋住參考塊面積的比例 ≥ 這個值（沿用舊試驗「候選框蓋住真值框面積一半以上」）
const FOUND_COVER = 0.5;
// 分塊問題 split：一個參考塊被 ≥2 個框「各自」蓋住 ≥ 這個比例
const SPLIT_COVER = 0.2;
// 分塊問題 merged：一個框同時蓋住 ≥2 個該翻的參考塊、每塊各 ≥ 這個比例
const MERGE_COVER = 0.5;
// 多框 extra：框的面積被所有參考塊（含中性塊）的聯集蓋住的比例 < 這個值
const EXTRA_COVER = 0.2;
// 讀字配對：一個參考塊對到所有蓋住它 ≥ 這個比例的框（把那些框讀到的字接起來比）
const MATCH_COVER = 0.2;
// 合成候選框（union）：兩個框 IoU ≥ 這個值視為同一塊
const UNION_IOU = 0.5;
// 兩個 run 的錯字率差 ≤ 這個百分點數＝「差不多」（使用者定的標準）
const CLOSE_PP = 2;
// 浮點誤差的容許量（比門檻時用：0.1＋0.2 這類誤差不能讓「剛好等於門檻」翻面）
const EPS = 1e-9;

const STEPS = new Set(['detect', 'ocr', 'inpaint', 'render', 'full']);
const REF_SOURCES = new Set(['claude', 'human', 'old-trial', 'draft']);

const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

// ---------------------------------------------------------------------------
// 框的幾何
// ---------------------------------------------------------------------------

const area = (b) => Math.max(0, b[2] - b[0]) * Math.max(0, b[3] - b[1]);

// 兩框交集（沒交集回 null）
function interBox(a, b) {
  const x0 = Math.max(a[0], b[0]); const y0 = Math.max(a[1], b[1]);
  const x1 = Math.min(a[2], b[2]); const y1 = Math.min(a[3], b[3]);
  return x1 > x0 && y1 > y0 ? [x0, y0, x1, y1] : null;
}

// cover(ref, det)＝交集面積／ref 面積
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

// 多個框的聯集面積（重疊只算一次）。座標壓縮：所有框邊切出的每一格，格中心在任一框內就算進去。
// 一頁的框只有幾十個，O(n³) 足夠；簡單正確優先。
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

// target 被 boxes 的聯集蓋住的比例（先把每個框裁到 target 裡，再算聯集）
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

// 第 p 百分位（最近序位法：排序後第 ceil(p/100·n) 個）
function percentile(nums, p) {
  const s = nums.filter(isNum).sort((a, b) => a - b);
  if (!s.length) return null;
  const k = Math.min(s.length, Math.max(1, Math.ceil((p / 100) * s.length)));
  return s[k - 1];
}

// 閱讀順序（直書漫畫）：框中心 x 大的在前；中心 x 差小於「框寬中位數的一半」的視為同一欄，欄內 y 小的在前。
// 做法：依中心 x 由大到小排，從最右的框開欄，之後的框和本欄第一個框的中心 x 差 < 門檻就併入，否則開新欄。
// （直接用「x 接近就比 y」當排序比較函式不滿足遞移律，結果會隨排序實作而變，所以先分欄。）
// medW 不給時用這些框自己的寬度中位數。回新陣列，不改輸入。
function readingOrder(blocks, medW) {
  const items = blocks.map((b) => ({ b, cx: (b.box[0] + b.box[2]) / 2, cy: (b.box[1] + b.box[3]) / 2 }));
  const w = isNum(medW) ? medW : median(blocks.map((b) => b.box[2] - b.box[0])) || 0;
  const tol = w / 2;
  items.sort((p, q) => q.cx - p.cx || p.cy - q.cy);
  const cols = [];
  for (const it of items) {
    const col = cols[cols.length - 1];
    if (col && col[0].cx - it.cx < tol) col.push(it);
    else cols.push([it]);
  }
  return cols.flatMap((col) => col.sort((p, q) => p.cy - q.cy || q.cx - p.cx)).map((it) => it.b);
}

// ---------------------------------------------------------------------------
// 格式檢查
// ---------------------------------------------------------------------------

function checkBox(box, where, errors) {
  if (!Array.isArray(box) || box.length !== 4 || !box.every(isNum)) {
    errors.push(`${where}.box 要是 4 個數字 [x0,y0,x1,y1]`);
    return;
  }
  if (!(box[2] > box[0] && box[3] > box[1])) errors.push(`${where}.box 右下要大於左上（拿到 [${box.join(',')}]）`);
  if (box[0] < 0 || box[1] < 0) errors.push(`${where}.box 不能是負座標（拿到 [${box.join(',')}]）`);
}

// 相對路徑、不能跳出所在資料夾（給並排頁組相對路徑用）
function isSafeRelPath(p) {
  return typeof p === 'string' && p !== '' && !p.includes('\\') && !p.startsWith('/') && !/^[A-Za-z]:/.test(p)
    && !p.split('/').some((seg) => seg === '..' || seg === '' || seg === '.');
}

function checkIds(blocks, where, errors, required) {
  const seen = new Set();
  blocks.forEach((b, i) => {
    if (!isPlainObject(b)) return;
    if (b.id === undefined) { if (required) errors.push(`${where}[${i}].id 必填`); return; }
    if (!(isNum(b.id) || (typeof b.id === 'string' && b.id !== ''))) { errors.push(`${where}[${i}].id 要是數字或非空字串`); return; }
    const k = String(b.id);
    if (seen.has(k)) errors.push(`${where}[${i}].id 重複（${k}）`);
    seen.add(k);
  });
}

// 結果檔（runs/<run>/<id>.json）。回 { ok, errors:[…] }；pageId 給了就比對 page 欄位。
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
      if (b.dir !== undefined && b.dir !== null && b.dir !== 'v' && b.dir !== 'h') errors.push(`${w}.dir 只能是 v 或 h`);
      if (b.score !== undefined && b.score !== null && !isNum(b.score)) errors.push(`${w}.score 要是數字`);
      if (b.text !== undefined && b.text !== null && typeof b.text !== 'string') errors.push(`${w}.text 要是字串`);
    });
    checkIds(obj.blocks, 'blocks', errors, false);
  }
  return { ok: errors.length === 0, errors };
}

// 參考答案（ref/<id>.json）。draft:true 時收 ref-draft 的 translate:null。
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
      if (b.text !== undefined && b.text !== null && typeof b.text !== 'string') errors.push(`${w}.text 要是字串或 null`);
    });
    checkIds(obj.blocks, 'blocks', errors, true);
  }
  return { ok: errors.length === 0, errors };
}

// run 的 blocks 沒帶 id 時補上（第幾個框，從 1 起）
const runBlocks = (run) => (run && Array.isArray(run.blocks) ? run.blocks : []).map((b, i) => ({ ...b, id: b.id === undefined ? i + 1 : b.id }));

// ---------------------------------------------------------------------------
// 找字算分
// ---------------------------------------------------------------------------

// 一頁的 ref 對一個 run 的框。ref 為 null（這頁還沒有參考答案）→ { noRef:true, detN }，不計入總分。
// 回 { refN, found, missed, split, merged, extra, neutral, hit, recall, detN, covers }：
//   missed／split／extra／neutral／hit 是 id 陣列；merged 是 [[detId, [refId…]]…]；covers＝{refId: 聯集覆蓋率}（並排頁顯示用）。
//   hit＝不是 extra、且框到的主要是該翻的字（該翻參考塊的聯集蓋住它 ≥ EXTRA_COVER）；neutral＝不是 extra 但主要框到中性塊。
function scoreDetect(ref, run) {
  const dets = runBlocks(run);
  if (!ref) return { noRef: true, detN: dets.length };
  const refs = ref.blocks;
  const want = refs.filter((r) => r.translate === true);
  const out = { refN: want.length, found: 0, missed: [], split: [], merged: [], extra: [], neutral: [], hit: [], recall: null, detN: dets.length, covers: {} };
  for (const r of want) {
    const touching = dets.filter((d) => interBox(r.box, d.box));
    const c = coverByUnion(r.box, touching.map((d) => d.box));
    out.covers[r.id] = c;
    if (c + EPS >= FOUND_COVER) out.found++;
    else out.missed.push(r.id);
    if (dets.filter((d) => cover(r.box, d.box) + EPS >= SPLIT_COVER).length >= 2) out.split.push(r.id);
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
  return out;
}

// ---------------------------------------------------------------------------
// 讀字算分
// ---------------------------------------------------------------------------

// 比字前的正規化（README「讀字的正規化」逐條列）：
// NFKC → 去掉所有空白與換行 → 連續 2 個以上的「.／・」（含 NFKC 從 … ‥ 拆出來的點）合成一個「…」
// → 波浪號（〜、～、NFKC 後的 ~）統一成「〜」→ 長音與橫線（ー ― — －，以及 NFKC 後的 -）統一成「ー」。
// 其餘不動：平假名片假名不互轉、不去標點。
function normalizeText(s) {
  if (typeof s !== 'string') return '';
  return s.normalize('NFKC')
    .replace(/\s+/gu, '')
    .replace(/[.・]{2,}/gu, '…')
    .replace(/[〜~]/gu, '〜')
    .replace(/[―—\-]/gu, 'ー');
}

// Levenshtein 編輯距離（以 Unicode 字元為單位：代理對算一個字）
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

// 讀到的字逐字標記哪些是錯的（並排頁標紅底用）：回 [{ ch, bad }]（bad＝被替換或多出來的字）。
// 參考裡有、讀到的沒有的字（刪除）不在讀到的字上，只反映在編輯距離。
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

// 一頁的讀字。只算 translate:true 且 text 非 null（正規化後也不是空字串）的參考塊。
// 每個參考塊對到所有蓋住它 ≥ MATCH_COVER 的框，照閱讀順序（框寬中位數取這頁 run 的全部框）接起那些框的 text；
// 沒對到任何框＝漏塊（編輯距離＝參考字數）。
// 回 { blocks:[{refId, ref, got, dist, len, missing}], n, chars, errors, cer, cerFound, missingBlocks, exact, exactRate }。
function scoreOcr(ref, run) {
  if (!ref) return { noRef: true };
  const dets = runBlocks(run);
  const medW = median(dets.map((d) => d.box[2] - d.box[0])) || 0;
  const out = { blocks: [], n: 0, chars: 0, errors: 0, cer: null, cerFound: null, missingBlocks: 0, exact: 0, exactRate: null };
  let foundChars = 0; let foundErrors = 0;
  for (const r of ref.blocks) {
    if (r.translate !== true || typeof r.text !== 'string') continue;
    const want = normalizeText(r.text);
    const len = Array.from(want).length;
    if (!len) continue;
    const matched = dets.filter((d) => cover(r.box, d.box) + EPS >= MATCH_COVER);
    const missing = matched.length === 0;
    const got = missing ? null : normalizeText(readingOrder(matched, medW).map((d) => (typeof d.text === 'string' ? d.text : '')).join(''));
    const dist = missing ? len : editDistance(want, got);
    out.blocks.push({ refId: r.id, ref: want, got, dist, len, missing });
    out.n++; out.chars += len; out.errors += dist;
    if (missing) out.missingBlocks++;
    else { foundChars += len; foundErrors += dist; if (dist === 0) out.exact++; }
  }
  out.cer = out.chars ? out.errors / out.chars : null;
  out.cerFound = foundChars ? foundErrors / foundChars : null;
  out.exactRate = out.n ? out.exact / out.n : null;
  return out;
}

// run 的框有沒有任何 text（沒有就不是讀字的結果，不算讀字分）
const hasText = (run) => runBlocks(run).some((b) => typeof b.text === 'string');

// ---------------------------------------------------------------------------
// 彙總、分組、比較
// ---------------------------------------------------------------------------

// 一個 run 在一組頁上的合計。entries：[{ present, det, ocr, ms }]（present:false＝這頁沒有結果檔或結果檔壞了）。
// 找字只合計有參考答案的頁；讀字只合計有算讀字的頁；耗時取所有有 ms 的頁。
function summarize(entries) {
  const s = {
    pages: entries.length, present: 0, absent: 0, scored: 0, detN: 0,
    refN: 0, found: 0, recall: null, missed: 0, extra: 0, neutral: 0, split: 0, merged: 0,
    ocr: null, ms: { n: 0, median: null, p90: null },
  };
  const ms = [];
  let o = null;
  for (const e of entries) {
    if (!e.present) { s.absent++; continue; }
    s.present++;
    if (isNum(e.ms)) ms.push(e.ms);
    const d = e.det;
    if (d) s.detN += d.detN;
    if (d && !d.noRef) {
      s.scored++;
      s.refN += d.refN; s.found += d.found; s.missed += d.missed.length; s.extra += d.extra.length;
      s.neutral += d.neutral.length; s.split += d.split.length; s.merged += d.merged.length;
    }
    if (e.ocr && !e.ocr.noRef) {
      if (!o) o = { pages: 0, n: 0, chars: 0, errors: 0, foundChars: 0, foundErrors: 0, missingBlocks: 0, exact: 0 };
      o.pages++; o.n += e.ocr.n; o.chars += e.ocr.chars; o.errors += e.ocr.errors;
      o.missingBlocks += e.ocr.missingBlocks; o.exact += e.ocr.exact;
      for (const b of e.ocr.blocks) if (!b.missing) { o.foundChars += b.len; o.foundErrors += b.dist; }
    }
  }
  s.recall = s.refN ? s.found / s.refN : null;
  if (o) {
    s.ocr = {
      pages: o.pages, n: o.n, chars: o.chars, errors: o.errors, missingBlocks: o.missingBlocks, exact: o.exact,
      cer: o.chars ? o.errors / o.chars : null,
      cerFound: o.foundChars ? o.foundErrors / o.foundChars : null,
      exactRate: o.n ? o.exact / o.n : null,
    };
  }
  s.ms = { n: ms.length, median: median(ms), p90: percentile(ms, 90) };
  return s;
}

const NONE_KEY = '(無)';
// 頁 → 分組鍵：set、genre 各一個鍵（null → NONE_KEY）；tag 一頁可有多個鍵（沒有 tag → NONE_KEY）
function groupKeys(page, field) {
  if (field === 'tag') {
    const tags = Array.isArray(page.tags) ? page.tags.filter((t) => typeof t === 'string' && t !== '') : [];
    return tags.length ? [...new Set(tags)] : [NONE_KEY];
  }
  const v = page[field];
  return [typeof v === 'string' && v !== '' ? v : NONE_KEY];
}

// 兩個 run 的讀字比較：diffPp＝(B 的 CER − A 的 CER)×100；|diffPp| ≤ CLOSE_PP → close（差不多）
function compareOcr(nameA, sumA, nameB, sumB) {
  const ca = sumA && sumA.ocr ? sumA.ocr.cer : null;
  const cb = sumB && sumB.ocr ? sumB.ocr.cer : null;
  if (!isNum(ca) || !isNum(cb)) return { a: nameA, b: nameB, cerA: ca, cerB: cb, diffPp: null, verdict: 'n/a', label: '無法比較（有一邊沒有讀字分數）' };
  const diffPp = Math.round((cb - ca) * 100 * 1e6) / 1e6;
  let verdict; let label;
  if (Math.abs(diffPp) <= CLOSE_PP + EPS) { verdict = 'close'; label = '差不多'; }
  else if (diffPp > 0) { verdict = 'a-better'; label = `${nameA} 較好`; }
  else { verdict = 'b-better'; label = `${nameB} 較好`; }
  return { a: nameA, b: nameB, cerA: ca, cerB: cb, diffPp, verdict, label };
}

// 整份比較結果（score.json 的內容）。
// input：{ pages:[pages.json 的頁], refs:{id: ref|null}, runs:{name: {id: {doc, error}|null}}, runNames:[…], meta:{…} }
//   runs[name][id]：null＝沒有結果檔；{ error }＝結果檔壞了；{ doc, imageExists }＝正常。
function buildScore({ pages, refs, runs, runNames, meta = {} }) {
  const outPages = [];
  for (const p of pages) {
    const ref = refs[p.id] || null;
    const pr = {
      id: p.id, file: p.file, w: p.w, h: p.h, set: p.set ?? null, genre: p.genre ?? null,
      tags: Array.isArray(p.tags) ? p.tags : [], note: p.note ?? null,
      ref: ref ? { source: ref.source ?? null, notes: ref.notes ?? '', blocks: ref.blocks.map((b) => ({ id: b.id, box: b.box, kind: b.kind ?? null, translate: b.translate, text: b.text ?? null, note: b.note ?? '' })) } : null,
      runs: {},
    };
    for (const name of runNames) {
      const r = (runs[name] || {})[p.id];
      if (!r) { pr.runs[name] = { present: false }; continue; }
      if (r.error) { pr.runs[name] = { present: false, error: r.error }; continue; }
      const doc = r.doc;
      const blocks = runBlocks(doc).map((b) => ({ id: b.id, box: b.box, kind: b.kind ?? null, dir: b.dir ?? null, text: typeof b.text === 'string' ? b.text : null }));
      pr.runs[name] = {
        present: true, step: doc.step ?? null, model: doc.model ?? null, ms: isNum(doc.ms) ? doc.ms : null,
        image: doc.image ?? null, imageExists: r.imageExists === true, note: doc.note ?? null, blocks,
        det: scoreDetect(ref, doc), ocr: hasText(doc) ? scoreOcr(ref, doc) : null,
      };
    }
    outPages.push(pr);
  }
  const entriesOf = (name, list) => list.map((pp) => pp.runs[name]);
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
  const compare = runNames.length === 2 ? compareOcr(runNames[0], summary[runNames[0]], runNames[1], summary[runNames[1]]) : null;
  return {
    version: 1, ...meta, runs: runNames,
    thresholds: { FOUND_COVER, SPLIT_COVER, MERGE_COVER, EXTRA_COVER, MATCH_COVER, CLOSE_PP },
    summary, groups, compare, pages: outPages,
  };
}

// 一頁在這些 run 裡有沒有問題（並排頁「只看有問題的頁」用）：有 missed／extra／split／merged 或 CER > 0
function pageHasProblem(pp) {
  return Object.values(pp.runs).some((r) => r.present && r.det && !r.det.noRef
    && (r.det.missed.length || r.det.extra.length || r.det.split.length || r.det.merged.length || (r.ocr && !r.ocr.noRef && r.ocr.cer > 0)));
}

// ---------------------------------------------------------------------------
// 合成候選框（union）
// ---------------------------------------------------------------------------

// 多個 run 對同一頁的框 → ref 草稿：IoU ≥ UNION_IOU 的框視為同一塊（併查集，取所有成員的聯集外框），其餘各自一塊；
// 依閱讀順序重編 id。runs：[{ name, blocks }]。每塊 translate／text／kind 都是 null（待 Claude 讀、人確認後填）。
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
// 圖檔頭（PNG／JPEG 寬高，不解碼）
// ---------------------------------------------------------------------------

// 回 { type:'png'|'jpeg', width, height }；認不得或檔頭不完整回 null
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
      while (m === 0xff && i + 2 < buf.length) { i++; m = buf[i + 1]; }   // 填充用的 FF
      i += 2;
      if (m === 0xd8 || m === 0x01 || (m >= 0xd0 && m <= 0xd7)) continue;   // 沒有長度欄的記號
      if (m === 0xd9 || m === 0xda) return null;                            // 到了影像資料還沒看到 SOF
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
  FOUND_COVER, SPLIT_COVER, MERGE_COVER, EXTRA_COVER, MATCH_COVER, UNION_IOU, CLOSE_PP, NONE_KEY,
  area, interBox, cover, iou, unionArea, coverByUnion, median, percentile, readingOrder,
  isSafeRelPath, validateRun, validateRef, runBlocks,
  scoreDetect, normalizeText, editDistance, diffMarks, scoreOcr, hasText,
  summarize, groupKeys, compareOcr, buildScore, pageHasProblem,
  unionBlocks, parseImageSize,
};
