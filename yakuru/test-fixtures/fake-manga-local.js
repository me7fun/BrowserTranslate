'use strict';
/*
 假的漫畫本機 worker，替代 render/manga_local_worker.py（協定見 plans/yakuru-manga-local.md 第 1 節）。stdin 結束或收到 shutdown 才退出。
 FAKE_ML_MODE（逗號分隔，可多個）：
   （空）：hello、analyze、render 都成功；analyze 回 FAKE_ML_BLOCKS 塊（預設 3，0＝圖上沒字），FAKE_ML_SKIP 的 id 標 skip:'sfx'；
          render 回原圖，drawnIds 去掉 FAKE_ML_MISSED 的 id
   hello-fail｜hello-hang｜analyze-hang｜render-hang｜analyze-crash｜render-crash
   analyze-crash-once：FAKE_ML_STATE 檔還不存在時才崩潰（崩潰前建檔）
   analyze-error:<CODE>｜render-error:<CODE>：回 {ok:false, code:CODE}
   garbage：每個回覆前先印不是 JSON 的一行、rid 對不上的一行、JSON 陣列一行
   degraded｜render-degraded：回 degraded:true
   join-no：join-analyze 回 joined:false、why:'rows'（接縫的協定見 plans/yakuru-webtoon-join.md 第 8 節；平常回一塊跨縫的，join-render 回上下各一片）
   bad-analyze（框超出圖片）｜bad-version｜bad-drawn（drawnIds 有不認得的 id）
 analyze 帶 comicGate 就多回 comic（plans/yakuru-webtoon-join.md〈設計二〉「worker 的介面」）：area、text 都是 FAKE_ML_COMIC（預設 0.5）；小於門檻回 gated:true、blocks:[]。
 analyze 帶 pageGate（plans/yakuru-image-route-gate.md）：FAKE_ML_PAGE_GATED=1 時回 gated:true、blocks:[]；沒設就照常讀字。
 FAKE_ML_DEVICE：hello 回的裝置（預設 cuda）。FAKE_ML_READER：蓋掉 --reader，模擬退到別的讀字器。
 FAKE_ML_HANG_MS：hang 改成那麼久之後才回。FAKE_ML_LOG：每個請求追加一行 JSON。FAKE_ML_PIDFILE：啟動時寫 pid。
 */

const fs = require('node:fs');

const modes = new Set(String(process.env.FAKE_ML_MODE || '').split(',').map((s) => s.trim()).filter(Boolean));
const has = (m) => modes.has(m);
const modeArg = (prefix) => { for (const m of modes) if (m.startsWith(prefix)) return m.slice(prefix.length); return null; };
const argv = process.argv.slice(2);
const argOf = (k) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : undefined; };
const wantReader = argOf('--reader') || 'manga-ocr';
const ids = (v) => new Set(String(v || '').split(',').map((s) => Number(s)).filter((n) => Number.isInteger(n) && n > 0));

if (process.env.FAKE_ML_PIDFILE) fs.writeFileSync(process.env.FAKE_ML_PIDFILE, String(process.pid));

const out = (o) => process.stdout.write(`${JSON.stringify(o)}\n`);
const later = (fn) => { const ms = Number(process.env.FAKE_ML_HANG_MS || 0); if (ms > 0) setTimeout(fn, ms); };

function blocksFor(n, W, H) {
  const skip = ids(process.env.FAKE_ML_SKIP);
  return Array.from({ length: n }, (_, k) => {
    const x1 = 1 + (k % 50) * 20;
    const y1 = Math.min(1 + Math.floor(k / 50) * 40, H - 31);
    const box = [x1, y1, Math.min(x1 + 16, W), y1 + 30];
    const id = k + 1;
    return {
      id, box, parts: [box.slice()], kind: k % 3 === 2 ? 'free' : 'bubble', bubble: k % 3 === 2 ? null : [Math.max(0, x1 - 1), Math.max(0, y1 - 1), Math.min(W, x1 + 18), Math.min(H, y1 + 32)],
      dir: k % 2 ? 'h' : 'v', font: 12, score: 0.9, neighbors: id % 2 && id < n ? [id + 1] : (id % 2 === 0 ? [id - 1] : []),
      src: `原文${id}`, conf: 0.8, hitLimit: false, skip: skip.has(id) ? 'sfx' : null,
    };
  });
}

function pngHead(width, height) {
  const b = Buffer.alloc(64);
  Buffer.from('89504e470d0a1a0a', 'hex').copy(b);
  b.writeUInt32BE(13, 8);
  b.write('IHDR', 12, 'latin1');
  b.writeUInt32BE(width, 16);
  b.writeUInt32BE(height, 20);
  b[24] = 8;
  b[25] = 6;
  return b.toString('base64');
}

function joinAnalyze({ above, below }) {
  const seam = Math.min(above.width, above.height);
  const canvas = { width: above.width, height: seam + Math.floor((Math.min(below.width, below.height) * above.width) / below.width), seam };
  const box = [10, seam - 20, 40, seam + 20];
  const block = { id: 1, box, parts: [box], kind: 'bubble', bubble: [5, seam - 30, 45, seam + 30], dir: 'v', font: 12, score: 0.9, neighbors: [], src: '原文1', conf: 0.8, hitLimit: false, skip: null };
  const no = has('join-no');
  return { version: 'manga-local-v6', joined: !no, why: no ? 'rows' : null, reader: process.env.FAKE_ML_READER || wantReader, device: 'cuda', canvas, blocks: no ? [] : [block], ms: { detect: 1, ocr: 1, total: 2 } };
}

function handle(req) {
  const { rid, cmd } = req;
  if (process.env.FAKE_ML_LOG) {
    const image = typeof req.imageBase64 === 'string' ? Buffer.from(req.imageBase64, 'base64') : null;
    fs.appendFileSync(process.env.FAKE_ML_LOG, `${JSON.stringify({
      pid: process.pid, cmd, rid, width: req.width, height: req.height, targetLang: req.targetLang,
      items: req.items, blocks: Array.isArray(req.blocks) ? req.blocks.length : undefined, imageBytes: image ? image.length : undefined, comicGate: req.comicGate, pageGate: req.pageGate,
    })}\n`);
  }
  if (has('garbage')) {
    process.stdout.write('this is not json\n');
    out({ rid: 999999, ok: false, code: 'RENDER_FAILED', reason: 'wrong-rid' });
    out([1, 2, 3]);
  }
  if (cmd === 'shutdown') { out({ rid, ok: true }); process.exit(0); }
  if (cmd === 'hello') {
    if (has('hello-hang')) return;
    if (has('hello-fail')) { out({ rid, ok: false, code: 'RENDER_UNAVAILABLE', reason: 'load:detector' }); return; }
    out({ rid, ok: true, version: 'manga-local-v6', device: process.env.FAKE_ML_DEVICE || 'cuda', readers: ['manga-ocr', 'paddle'], reader: process.env.FAKE_ML_READER || wantReader });
    return;
  }
  if (cmd === 'analyze') {
    if (has('analyze-crash')) process.exit(3);
    if (has('analyze-crash-once') && process.env.FAKE_ML_STATE && !fs.existsSync(process.env.FAKE_ML_STATE)) {
      fs.writeFileSync(process.env.FAKE_ML_STATE, 'crashed');
      process.exit(3);
    }
    const reply = () => {
      const err = modeArg('analyze-error:');
      if (err) { out({ rid, ok: false, code: err, reason: 'fake' }); return; }
      const version = has('bad-version') ? 'manga-local-v0' : 'manga-local-v6';
      const share = Number(process.env.FAKE_ML_COMIC || 0.5);
      const gated = req.comicGate !== undefined && share < req.comicGate;
      const pageGated = req.pageGate !== undefined && process.env.FAKE_ML_PAGE_GATED === '1';
      const blocks = gated || pageGated ? [] : blocksFor(Number(process.env.FAKE_ML_BLOCKS || 3), req.width, req.height);
      if (has('bad-analyze') && blocks.length) blocks[0].box = [0, 0, req.width + 5, 10];
      out({
        rid, ok: true, version, why: blocks.length ? 'bubble-text' : 'no-bubble', reader: process.env.FAKE_ML_READER || wantReader,
        device: has('degraded') ? 'cpu' : (process.env.FAKE_ML_DEVICE || 'cuda'), color: 0, blocks, ms: { detect: 5, ocr: pageGated ? 0 : 7, total: 15 },
        ...(has('degraded') ? { degraded: true } : {}),
        ...(req.comicGate === undefined ? {} : { comic: { area: share, text: gated ? null : share }, ...(gated ? { gated: true } : {}) }),
        ...(pageGated ? { gated: true } : {}),
      });
    };
    if (has('analyze-hang')) { later(reply); return; }
    reply();
    return;
  }
  if (cmd === 'render') {
    if (has('render-crash')) process.exit(3);
    const reply = () => {
      const err = modeArg('render-error:');
      if (err) { out({ rid, ok: false, code: err, reason: 'fake' }); return; }
      const items = Array.isArray(req.items) ? req.items : [];
      const missed = ids(process.env.FAKE_ML_MISSED);
      const drawnIds = items.map((it) => it.id).filter((id) => !missed.has(id));
      if (has('bad-drawn')) drawnIds.push(9999);
      out({
        rid, ok: true, mediaType: req.mediaType, base64: req.imageBase64, width: req.width, height: req.height,
        stats: { items: items.length, drawn: drawnIds.length, missed: items.length - drawnIds.length, filled: drawnIds.length, msTotal: 3 },
        drawnIds, ...(has('render-degraded') ? { degraded: true, device: 'cpu' } : {}),
      });
    };
    if (has('render-hang')) { later(reply); return; }
    reply();
    return;
  }
  if (cmd === 'join-analyze') { out({ rid, ok: true, ...joinAnalyze(req) }); return; }
  if (cmd === 'join-render') {
    const h = req.above.height;
    out({
      rid, ok: true, drawnIds: req.items.map((it) => it.id), stats: { items: req.items.length, drawn: req.items.length }, device: 'cuda',
      patches: { above: { box: [5, h - 30, 45, h], base64: pngHead(40, 30) }, below: { box: [5, 0, 45, 30], base64: pngHead(40, 30) } },
      originals: { above: { box: [5, h - 30, 45, h], base64: pngHead(40, 30) }, below: { box: [5, 0, 45, 30], base64: pngHead(40, 30) } },
    });
    return;
  }
  out({ rid, ok: false, code: 'RENDER_FAILED', reason: 'cmd' });
}

let buf = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (c) => {
  buf += c;
  let i;
  while ((i = buf.indexOf('\n')) !== -1) {
    const line = buf.slice(0, i);
    buf = buf.slice(i + 1);
    let req;
    try { req = JSON.parse(line); } catch { continue; }
    if (req && typeof req === 'object') handle(req);
  }
});
process.stdin.on('end', () => process.exit(0));
