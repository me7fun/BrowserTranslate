'use strict';
// 開發用（不在伺服器執行、不進打包）：漫畫比較工具的並排頁產生器。
// 輸入是 score.js 的 buildScore() 結果（＝score.json），輸出一份靜態 index.html（內嵌 CSS 與少量 JS，不連網）。
// 頁面放在樣本集的 out/<名稱>/index.html，圖片用相對路徑引用樣本集裡的原圖與結果圖（../../pages/…、../../runs/<run>/…），
// 不內嵌、不複製。所有來自樣本的文字都經 esc() 跳脫。

const S = require('./score');

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pct = (x) => (typeof x === 'number' && Number.isFinite(x) ? `${(x * 100).toFixed(1)}%` : '—');
const num = (x) => (typeof x === 'number' && Number.isFinite(x) ? String(Math.round(x)) : '—');
const ids = (a) => (a && a.length ? a.map((x) => `#${esc(x)}`).join(' ') : '');

// out/<名稱>/index.html 到樣本根目錄的相對路徑：每段 URL 編碼（樣本檔名可能有空白或非 ASCII）
const relUrl = (...segs) => ['..', '..', ...segs.flatMap((s) => String(s).split('/'))].map((s) => (s === '..' ? s : encodeURIComponent(s))).join('/');

const CSS = `
:root{--bg:#fff;--fg:#1d1d1f;--mut:#666;--line:#d0d0d4;--card:#f6f6f8;--ok:#1a8f3c;--hit:#2563eb;--neu:#8a8a8a;--ext:#ea7a10;--par:#c98a00;--bad:#d92020;--badbg:#ffd6d6;--th:#ececf0}
@media (prefers-color-scheme:dark){:root{--bg:#16171a;--fg:#e6e6e9;--mut:#9a9aa2;--line:#3a3b40;--card:#202126;--ok:#3cc463;--hit:#5b8dff;--neu:#9a9aa2;--ext:#ff9a3c;--par:#f2c230;--bad:#ff5a5a;--badbg:#5a1d1d;--th:#2a2b31}}
*{box-sizing:border-box}
html{-webkit-text-size-adjust:100%}
body{margin:0;padding:12px 16px 40px;background:var(--bg);color:var(--fg);font:14.5px/1.5 system-ui,-apple-system,"Segoe UI","Noto Sans TC","Microsoft JhengHei",sans-serif;overflow-wrap:anywhere}
h1{font-size:19px;margin:0 0 4px}
h2{font-size:16px;margin:0}
.meta{color:var(--mut);font-size:13px;margin:0 0 10px}
.tw{overflow-x:auto;max-width:100%;margin:4px 0}
table{border-collapse:collapse;font-size:13.5px}
th,td{border:1px solid var(--line);padding:3px 7px;text-align:left;vertical-align:top;white-space:nowrap;overflow-wrap:normal}
th{background:var(--th);font-weight:600}
td.n{text-align:right;font-variant-numeric:tabular-nums}
td.wr,th.wr{white-space:normal;overflow-wrap:anywhere;min-width:14em;max-width:32em}
details{margin:8px 0}
summary{cursor:pointer}
.bar{position:sticky;top:0;z-index:5;background:var(--bg);border-bottom:1px solid var(--line);padding:8px 0;margin:10px 0;display:flex;flex-wrap:wrap;gap:6px 14px;align-items:center}
.bar label{white-space:nowrap}
select{font:inherit;color:inherit;background:var(--card);border:1px solid var(--line);border-radius:4px;padding:1px 4px}
.legend{display:flex;flex-wrap:wrap;gap:4px 14px;font-size:13px;color:var(--mut)}
.sw{display:inline-block;width:18px;height:11px;border:2px solid;vertical-align:-1px;margin-right:4px}
.card{background:var(--card);border:1px solid var(--line);border-radius:8px;padding:10px 12px;margin:14px 0}
.card.hide{display:none}
.info{font-size:13px;color:var(--mut);margin:2px 0 6px}
.nums{font-size:13.5px;margin:4px 0 8px}
.nums div{margin:1px 0}
.cols{display:flex;gap:10px;overflow-x:auto;padding-bottom:6px}
.col{flex:1 1 0;min-width:320px}
.col h3{font-size:13.5px;margin:0 0 4px;font-weight:600}
.fig{position:relative;line-height:0}
.fig img{width:100%;height:auto;display:block;border:1px solid var(--line)}
.fig svg{position:absolute;inset:0;width:100%;height:100%;pointer-events:none}
.nobox .fig svg.bx{display:none}
.empty{font-size:13px;color:var(--mut);line-height:1.5;padding:6px 0}
.bad{background:var(--badbg);color:inherit}
.st-found{color:var(--ok)}.st-partial{color:var(--par);font-weight:600}.st-missed{color:var(--bad);font-weight:600}
.warn{border:2px solid var(--bad);border-radius:6px;padding:6px 10px;margin:8px 0;font-weight:600}
.gid{display:inline-block;border:1px solid var(--line);border-radius:4px;padding:0 4px;font-size:12px;color:var(--mut)}
.tag{display:inline-block;border:1px solid var(--line);border-radius:10px;padding:0 6px;margin:0 3px 0 0;font-size:12px}
`;

const JS = `
(function(){
  var cards=[].slice.call(document.querySelectorAll('.card'));
  var fSet=document.getElementById('f-set'),fGenre=document.getElementById('f-genre'),fTag=document.getElementById('f-tag'),
      fProb=document.getElementById('f-prob'),fBox=document.getElementById('f-box'),cnt=document.getElementById('f-count');
  function apply(){
    var n=0;
    cards.forEach(function(c){
      var tags=JSON.parse(c.getAttribute('data-tags')||'[]');
      var ok=(!fSet.value||c.getAttribute('data-set')===fSet.value)&&(!fGenre.value||c.getAttribute('data-genre')===fGenre.value)
        &&(!fTag.value||tags.indexOf(fTag.value)>=0)&&(!fProb.checked||c.getAttribute('data-problem')==='1');
      c.classList.toggle('hide',!ok); if(ok)n++;
    });
    cnt.textContent=n+' / '+cards.length+' 頁';
  }
  [fSet,fGenre,fTag,fProb].forEach(function(e){e.addEventListener('change',apply);});
  fBox.addEventListener('change',function(){document.body.classList.toggle('nobox',!fBox.checked);});
  apply();
})();
`;

// pages.json 來的寬高等數值：輸出到 HTML 前一律轉成數字（不是有限數字就當 0）
const toNum = (v) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };

const C = { ok: 'var(--ok)', hit: 'var(--hit)', neu: 'var(--neu)', ext: 'var(--ext)', par: 'var(--par)', bad: 'var(--bad)' };

// SVG 疊框。boxes：[{ id, box, color, dash, width }]；viewBox＝原圖寬高，縮放時框跟著圖走
function svgBoxes(w0, h0, boxes) {
  const w = toNum(w0); const h = toNum(h0);
  const fs = Math.max(12, Math.round(Math.max(w, h) / 45));
  const parts = [];
  for (const b of boxes) {
    const [x0, y0, x1, y1] = b.box.map(toNum);
    const dash = b.dash ? ' stroke-dasharray="6 4"' : '';
    // 顏色用 style（CSS 變數，跟著深淺色走；presentation attribute 裡的 var() 不是每個瀏覽器都認）
    parts.push(`<rect x="${x0}" y="${y0}" width="${x1 - x0}" height="${y1 - y0}" style="fill:none;stroke:${b.color};stroke-width:${toNum(b.width) || 2}px" vector-effect="non-scaling-stroke"${dash}/>`);
    const label = String(b.id);
    const lw = Math.round(fs * (0.62 * Array.from(label).length + 0.5));
    const lh = Math.round(fs * 1.15);
    const ly = y0 - lh >= 0 ? y0 - lh : y0;   // 編號放框外左上；框貼著上緣時放框內
    parts.push(`<rect x="${x0}" y="${ly}" width="${lw}" height="${lh}" style="fill:${b.color}"/>`);
    parts.push(`<text x="${x0 + fs * 0.25}" y="${ly + fs * 0.92}" font-size="${fs}" fill="#fff" font-family="system-ui,sans-serif" font-weight="700">${esc(label)}</text>`);
  }
  return `<svg class="bx" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-hidden="true">${parts.join('')}</svg>`;
}

function figure(src, w, h, boxes, alt) {
  return `<div class="fig"><a href="${esc(src)}" target="_blank" rel="noopener"><img src="${esc(src)}" alt="${esc(alt)}" loading="lazy" width="${toNum(w)}" height="${toNum(h)}"></a>${svgBoxes(w, h, boxes)}</div>`;
}

const msNoteOf = (score, n) => (score.runInfo && score.runInfo[n] && score.runInfo[n].msNote) || '未說明';

// 有沒有任何 run 算讀字（沒有就不放讀字欄，表比較窄）
const anyOcrRun = (score) => score.runs.some((n) => score.ocrRuns && score.ocrRuns[n]);

// 欄名的說明（放在頂部彙總表下面；分組表沿用同樣的欄名）
const SUMMARY_NOTE = '嚴 recall＝找到／應找；寬 recall＝（找到＋部分）／應找。recall 要和多框、merged 一起看：整頁一個大框也會得到高 recall。'
  + '寬 recall 加上「部分」（參考框比字寬鬆時，緊貼著字的框會落在這裡）。';
const OCR_NOTE = '判定只看 CER；「CER（只算有讀到的）」只算有讀到的群組，缺頁或漏塊多的 run 這欄會偏低（看起來反而好），不能拿來比。';

// 彙總表：每個 run 一列。withInfo：多一欄「ms 的量法」（全體彙總才放）
function summaryTable(runNames, sums, score, withInfo = false) {
  const ocrCols = anyOcrRun(score);
  const head = '<tr><th>run</th><th>頁</th><th>缺頁</th><th>有參考</th><th>嚴 recall</th><th>寬 recall</th>'
    + '<th>找到／部分／應找</th><th>漏</th><th>多框</th><th>中性</th><th>split</th><th>merged</th>'
    + (ocrCols ? '<th>CER</th><th>CER（只算有讀到的）</th><th>讀字頁數</th><th>群組</th><th>參考塊</th><th>漏塊</th><th>全對率</th><th>不計群組</th>' : '')
    + `<th>ms 中位</th><th>ms p90</th>${withInfo ? '<th class="wr">ms 的量法</th>' : ''}</tr>`;
  const rows = runNames.map((n) => {
    const s = sums[n];
    const o = s.ocr;
    const oc = (v) => `<td class="n">${o ? v : '—'}</td>`;
    return `<tr><td>${esc(n)}</td><td class="n">${s.pages}</td><td class="n">${s.absent ? `<b class="st-missed">${s.absent}</b>` : 0}</td><td class="n">${s.scored}</td>`
      + `<td class="n">${pct(s.recall)}</td><td class="n">${pct(s.recallLoose)}</td>`
      + `<td class="n">${s.found}/${s.partial}/${s.refN}</td><td class="n">${s.missed}</td><td class="n">${s.extra}</td><td class="n">${s.neutral}</td><td class="n">${s.split}</td><td class="n">${s.merged}</td>`
      + (ocrCols ? `${oc(o && pct(o.cer))}${oc(o && pct(o.cerFound))}${oc(o && o.pages)}${oc(o && o.n)}${oc(o && o.refBlocks)}${oc(o && o.missingBlocks)}${oc(o && pct(o.exactRate))}${oc(o && o.skipped)}` : '')
      + `<td class="n">${num(s.ms.median)}</td><td class="n">${num(s.ms.p90)}</td>${withInfo ? `<td class="wr">${esc(msNoteOf(score, n))}</td>` : ''}</tr>`;
  });
  return `<div class="tw"><table>${head}${rows.join('')}</table></div>`;
}

const FIELD_LABEL = { set: 'set', genre: 'genre', tag: 'tag' };

function groupTables(score) {
  const out = [];
  for (const field of ['set', 'genre', 'tag']) {
    const g = score.groups[field] || {};
    for (const k of Object.keys(g)) {
      out.push(`<h2 style="margin-top:10px">${esc(FIELD_LABEL[field])}＝${esc(k)}（${toNum(g[k].pages)} 頁）</h2>`);
      out.push(summaryTable(score.runs, g[k].runs, score));
    }
  }
  return out.join('');
}

// 一頁裡一個 run 的數字（卡片頂部）
function runLine(name, r) {
  const d = r.det;
  const bits = [];
  if (!r.present) bits.push(`<span class="st-missed">${r.error ? `結果檔有問題（${esc(r.error)}）` : '沒有結果檔'}</span>${d && !d.noRef ? '——缺頁，參考塊當全漏計分' : ''}`);
  if (d && d.noRef) bits.push(`${toNum(d.detN)} 框（無參考，不算分）`);
  else if (d) {
    bits.push(`找字 ${d.found}/${d.refN}（嚴 ${pct(d.recall)}、寬 ${pct(d.recallLoose)}）`);
    if (d.partial.length) bits.push(`部分 ${ids(d.partial)}`);
    if (d.missed.length) bits.push(`漏 ${ids(d.missed)}`);
    if (d.extra.length) bits.push(`多框 ${ids(d.extra)}`);
    if (d.neutral.length) bits.push(`中性 ${ids(d.neutral)}`);
    if (d.split.length) bits.push(`split ${ids(d.split)}`);
    if (d.merged.length) bits.push(`merged ${d.merged.map(([di, rs]) => `#${esc(di)}→${ids(rs)}`).join('，')}`);
  }
  if (r.ocr && !r.ocr.noRef) bits.push(`CER ${pct(r.ocr.cer)}（只算有讀到的 ${pct(r.ocr.cerFound)}，漏塊 ${r.ocr.missingBlocks}，全對 ${r.ocr.exact}/${r.ocr.n} 群${r.ocr.skipped ? `，不計 ${r.ocr.skipped} 群` : ''}）`);
  if (r.present && r.ms !== null) bits.push(`${num(r.ms)} ms`);
  if (r.present && r.model) bits.push(`model ${esc(r.model)}`);
  if (r.present && r.note) bits.push(`<span class="info">${esc(r.note)}</span>`);
  return `<div><b>${esc(name)}</b>：${bits.join('；')}</div>`;
}

function markedText(ref, got) {
  return S.diffMarks(ref, got).map((m) => (m.bad ? `<span class="bad">${esc(m.ch)}</span>` : esc(m.ch))).join('');
}

// 參考塊 id → 它在這個 run 的讀字群組編號（g1、g2…，照 groups 的順序）
function groupIndex(ocr) {
  const m = new Map();
  if (ocr && !ocr.noRef) ocr.groups.forEach((g, i) => g.refIds.forEach((id) => m.set(String(id), i + 1)));
  return m;
}

// 逐塊比對表（找字狀態；讀字只標群組編號，字的比對在下面的「讀字逐群比對」）
function blockTable(pp, runNames) {
  if (!pp.ref) return '';
  const gidx = Object.fromEntries(runNames.map((n) => [n, groupIndex(pp.runs[n].ocr)]));
  const head = `<tr><th>#</th><th>kind</th><th>該翻</th><th class="wr">參考原文</th>${runNames.map((n) => `<th>${esc(n)}</th>`).join('')}</tr>`;
  const rows = pp.ref.blocks.map((b) => {
    const cells = runNames.map((n) => {
      const r = pp.runs[n];
      const d = r.det;
      if (!d || d.noRef) return '<td>—</td>';
      const parts = [];
      if (b.translate === true) {
        const st = d.missed.includes(b.id) ? ['st-missed', '漏'] : d.partial.includes(b.id) ? ['st-partial', '部分'] : ['st-found', '找到'];
        parts.push(`<span class="${st[0]}">${st[1]}</span> ${pct(d.covers[b.id])}`);
        if (d.split.includes(b.id)) parts.push('split');
        parts.push(...d.merged.filter(([, rs]) => rs.includes(b.id)).map(([di]) => `merged 於 #${esc(di)}`));
        const g = gidx[n].get(String(b.id));
        if (g) parts.push(`<span class="gid">讀字 g${g}</span>`);
      } else {
        parts.push('<span class="info">中性</span>');
      }
      return `<td>${parts.join(' ')}</td>`;
    });
    const note = b.note ? `<div class="info">${esc(b.note)}</div>` : '';
    return `<tr><td>${esc(b.id)}</td><td>${esc(b.kind)}</td><td>${b.translate === true ? '是' : '否'}</td><td class="wr">${b.text === null ? '<span class="info">（不明）</span>' : esc(b.text)}${note}</td>${cells.join('')}</tr>`;
  });
  return `<details><summary>逐塊比對（找字）</summary><div class="tw"><table>${head}${rows.join('')}</table></div></details>`;
}

// 讀字逐群比對：每個算讀字的 run 一張表，一列一個群組（同群的參考塊、框合併在一列）
function ocrGroupTables(pp, runNames) {
  const out = [];
  for (const n of runNames) {
    const o = pp.runs[n].ocr;
    if (!o || o.noRef || !o.groups.length) continue;
    const rows = o.groups.map((g, i) => {
      let got;
      if (g.missing) got = '<span class="st-missed">（沒有框，漏塊）</span>';
      else if (g.skipped) got = `${esc(g.got)} <span class="info">（參考原文不明，不計分）</span>`;
      else got = markedText(g.ref, g.got);
      return `<tr><td>g${i + 1}</td><td>${ids(g.refIds)}</td><td>${g.detIds.length ? ids(g.detIds) : '—'}</td>`
        + `<td class="wr">${g.ref === null ? '<span class="info">（不明）</span>' : esc(g.ref)}</td><td class="wr">${got}</td>`
        + `<td class="n">${g.skipped ? '—' : `${g.dist}/${g.len}`}</td></tr>`;
    });
    out.push(`<details><summary>讀字逐群比對：${esc(n)}（CER ${pct(o.cer)}）</summary><div class="tw"><table>`
      + `<tr><th>群</th><th>參考塊</th><th>框</th><th class="wr">參考原文（正規化後）</th><th class="wr">讀到（紅底＝錯或多）</th><th>距離／字數</th></tr>${rows.join('')}</table></div></details>`);
  }
  return out.join('');
}

function pageCard(pp, runNames) {
  const src = relUrl(pp.file);
  // 參考欄的顏色：被任一個有結果檔的 run 漏掉 → 紅；不然只有部分找到 → 琥珀
  const missedAny = new Set(); const partialAny = new Set();
  for (const n of runNames) {
    const r = pp.runs[n];
    if (r.present && r.det && !r.det.noRef) {
      r.det.missed.forEach((x) => missedAny.add(String(x)));
      r.det.partial.forEach((x) => partialAny.add(String(x)));
    }
  }
  const cols = [];
  // 參考欄
  if (pp.ref) {
    const boxes = pp.ref.blocks.map((b) => {
      if (b.translate !== true) return { id: b.id, box: b.box, color: C.neu, dash: true };
      if (missedAny.has(String(b.id))) return { id: b.id, box: b.box, color: C.bad, width: 4 };
      if (partialAny.has(String(b.id))) return { id: b.id, box: b.box, color: C.par, width: 3 };
      return { id: b.id, box: b.box, color: C.ok };
    });
    cols.push(`<div class="col"><h3>原圖＋參考框（${esc(pp.ref.source || '')}）</h3>${figure(src, pp.w, pp.h, boxes, pp.id)}</div>`);
  } else {
    cols.push(`<div class="col"><h3>原圖</h3>${figure(src, pp.w, pp.h, [], pp.id)}<div class="empty">還沒有參考答案</div></div>`);
  }
  for (const n of runNames) {
    const r = pp.runs[n];
    if (!r.present) { cols.push(`<div class="col"><h3>${esc(n)}</h3><div class="empty">${r.error ? `結果檔有問題：${esc(r.error)}` : '沒有結果檔'}</div></div>`); continue; }
    const d = r.det;
    const cls = new Map();
    if (!d.noRef) { d.hit.forEach((x) => cls.set(String(x), C.hit)); d.neutral.forEach((x) => cls.set(String(x), C.neu)); d.extra.forEach((x) => cls.set(String(x), C.ext)); }
    const boxes = r.blocks.map((b) => ({ id: b.id, box: b.box, color: cls.get(String(b.id)) || C.hit }));
    cols.push(`<div class="col"><h3>${esc(n)}（${r.blocks.length} 框）</h3>${figure(src, pp.w, pp.h, boxes, `${pp.id} ${n}`)}</div>`);
    if (r.image) {
      const isrc = relUrl('runs', n, r.image);
      cols.push(`<div class="col"><h3>${esc(n)} 結果圖</h3>${r.imageExists ? `<div class="fig"><a href="${esc(isrc)}" target="_blank" rel="noopener"><img src="${esc(isrc)}" alt="${esc(`${pp.id} ${n} 結果圖`)}" loading="lazy"></a></div>` : `<div class="empty">結果圖不存在：${esc(r.image)}</div>`}</div>`);
    }
  }
  const tags = pp.tags.map((t) => `<span class="tag">${esc(t)}</span>`).join('');
  const info = [`${toNum(pp.w)}×${toNum(pp.h)}`, `set ${esc(pp.set ?? S.NONE_KEY)}`, `genre ${esc(pp.genre ?? S.NONE_KEY)}`].join('　');
  const problem = S.pageHasProblem(pp) ? '1' : '0';
  return `<section class="card" data-set="${esc(pp.set ?? S.NONE_KEY)}" data-genre="${esc(pp.genre ?? S.NONE_KEY)}" data-tags="${esc(JSON.stringify(S.groupKeys(pp, 'tag')))}" data-problem="${problem}">`
    + `<h2>${esc(pp.id)}</h2><div class="info">${info}　${tags}${pp.note ? `　${esc(pp.note)}` : ''}</div>`
    + `<div class="nums">${runNames.map((n) => runLine(n, pp.runs[n])).join('')}</div>`
    + `<div class="cols">${cols.join('')}</div>${blockTable(pp, runNames)}${ocrGroupTables(pp, runNames)}</section>`;
}

function options(values) {
  return `<option value="">全部</option>${values.map((v) => `<option value="${esc(v)}">${esc(v)}</option>`).join('')}`;
}

// 頁首的警告：缺頁、算讀字的 run（兩個以上）計分的頁／參考塊不一致
function warnings(score) {
  const out = [];
  for (const n of score.runs) {
    const s = score.summary[n];
    if (s.absent > 0) out.push(`${esc(n)} 缺 ${s.absent} 頁（其中 ${s.absentScored} 頁有參考答案，已當全漏計入分母）`);
  }
  out.push(...S.scopeLines(score.ocrScope).map(esc));
  return out.map((t) => `<div class="warn">注意：${t}</div>`).join('');
}

// score：buildScore() 的結果（含 generatedAt、root）。回完整的 HTML 字串。
function buildPage(score) {
  const runNames = score.runs;
  const keysOf = (field) => Object.keys(score.groups[field] || {});
  const c = score.compare;
  let cmp = '';
  if (c && (c.verdict === 'close' || c.verdict === 'a-better' || c.verdict === 'b-better')) {
    cmp = `<p>讀字比較：${esc(c.b)} 的 CER 比 ${esc(c.a)} ${c.diffPp >= 0 ? '高' : '低'} ${Math.abs(c.diffPp).toFixed(2)} 個百分點 → <b>${esc(c.label)}</b>（差 ≤ ${S.CLOSE_PP} 個百分點算差不多）</p>`;
  } else if (c && c.verdict === 'n/a') {
    cmp = `<p>讀字比較：${esc(c.label)}</p>`;
  }
  const legend = '<div class="legend">'
    + `<span><span class="sw" style="border-color:${C.ok}"></span>參考：該翻（找到）</span>`
    + `<span><span class="sw" style="border-color:${C.par};border-width:3px"></span>參考：部分找到（框比較緊，或只框到一部分——看圖判斷）</span>`
    + `<span><span class="sw" style="border-color:${C.bad};border-width:3px"></span>參考：有 run 漏掉</span>`
    + `<span><span class="sw" style="border-color:${C.neu};border-style:dashed"></span>參考：中性</span>`
    + `<span><span class="sw" style="border-color:${C.hit}"></span>run：框到該翻的字</span>`
    + `<span><span class="sw" style="border-color:${C.neu}"></span>run：框到中性塊</span>`
    + `<span><span class="sw" style="border-color:${C.ext}"></span>run：多框 extra</span></div>`;
  const title = `漫畫比較：${runNames.join('、')}`;
  return `<!doctype html>
<html lang="zh-Hant">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light dark">
<title>${esc(title)}</title>
<style>${CSS}</style>
</head>
<body>
<h1>${esc(title)}</h1>
<p class="meta">產生時間 ${esc(score.generatedAt || '')}　樣本根目錄 ${esc(score.root || '')}${score.only ? `　只看 set＝${esc(score.only)}` : ''}　讀字：${esc(score.step || 'auto')}　門檻：找到 ≥ ${S.FOUND_COVER}、部分 ≥ ${S.PARTIAL_COVER}（且有框自身 ≥ ${S.OWN_COVER} 在塊內）、多框 &lt; ${S.EXTRA_COVER}、split ≥ ${S.SPLIT_COVER}、merged ≥ ${S.MERGE_COVER}、讀字配對 ≥ ${S.MATCH_COVER}</p>
${warnings(score)}
${summaryTable(runNames, score.summary, score, true)}
<p class="info">${esc(SUMMARY_NOTE)}${anyOcrRun(score) ? `<br>${esc(OCR_NOTE)}` : ''}</p>
${cmp}
<details><summary>依 set／genre／tag 分組</summary>${groupTables(score)}</details>
<div class="bar">
<label>set <select id="f-set">${options(keysOf('set'))}</select></label>
<label>genre <select id="f-genre">${options(keysOf('genre'))}</select></label>
<label>tag <select id="f-tag">${options(keysOf('tag'))}</select></label>
<label><input type="checkbox" id="f-prob"> 只看有問題的頁</label>
<label><input type="checkbox" id="f-box" checked> 顯示框</label>
<span id="f-count" class="info"></span>
${legend}
</div>
${score.pages.map((pp) => pageCard(pp, runNames)).join('\n')}
<script>${JS}</script>
</body>
</html>
`;
}

module.exports = { buildPage, esc, relUrl, svgBoxes };
