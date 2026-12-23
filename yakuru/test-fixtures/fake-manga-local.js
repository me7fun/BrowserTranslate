'use strict';
// 假的漫畫本機 worker（替代 render/manga_local_worker.py，協定相同：stdin 一行一個 JSON 請求、stdout 一行一個 JSON 回應、同 rid）。
// 常駐：stdin 結束或收到 shutdown 才退出。命令列的 --reader 照收（hello 回報；FAKE_ML_READER 可蓋掉＝模擬退到別的讀字器）。
//
// FAKE_ML_MODE（逗號分隔，可多個）：
//   （空）：hello → {ok, version, device:FAKE_ML_DEVICE（預設 cuda）, readers, reader}；
//          analyze → manga:true、FAKE_ML_BLOCKS 塊（預設 3；src＝「原文<id>」，FAKE_ML_SKIP＝要標 skip:'sfx' 的 id，逗號分隔）；
//          render → 原圖照樣回、drawnIds＝items 的 id 去掉 FAKE_ML_MISSED（逗號分隔）、stats＝{items, drawn, missed, filled}
//   not-manga：analyze 回 manga:false why:'no-bubble'
//   hello-fail：hello 回 {ok:false, code:'RENDER_UNAVAILABLE', reason:'load:detector'}
//   hello-hang：hello 不回
//   analyze-error:<CODE>／render-error:<CODE>：回 {ok:false, code:CODE, reason:'fake'}
//   analyze-hang／render-hang：不回（等著被殺或期限到；FAKE_ML_HANG_MS 有給時改成那麼久之後才回）
//   analyze-crash／render-crash：收到就以結束碼 3 結束；analyze-crash-once：只有這個 FAKE_ML_STATE 檔還不存在時崩潰（崩潰前建檔）
//   garbage：每個回覆前先印一行不是 JSON 的字、一行 rid 對不上的 JSON、一行 JSON 陣列
//   degraded：analyze 回 degraded:true（device:'cpu'）；render-degraded：render 回 degraded:true
//   bad-analyze：analyze 第 1 塊的 box 超出圖片；bad-version：analyze 的 version 是 manga-local-v0
//   bad-drawn：render 的 drawnIds 有一個不在 items 裡
// FAKE_ML_LOG：每個請求追加一行 {pid, cmd, rid, width?, height?, items?, blocks?（塊數）, targetLang?, imageBytes?}
// FAKE_ML_PIDFILE：啟動時寫 pid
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

function handle(req) {
  const { rid, cmd } = req;
  if (process.env.FAKE_ML_LOG) {
    const image = typeof req.imageBase64 === 'string' ? Buffer.from(req.imageBase64, 'base64') : null;
    fs.appendFileSync(process.env.FAKE_ML_LOG, `${JSON.stringify({
      pid: process.pid, cmd, rid, width: req.width, height: req.height, targetLang: req.targetLang,
      items: req.items, blocks: Array.isArray(req.blocks) ? req.blocks.length : undefined, imageBytes: image ? image.length : undefined,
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
    out({ rid, ok: true, version: 'manga-local-v1', device: process.env.FAKE_ML_DEVICE || 'cuda', readers: ['manga-ocr', 'paddle'], reader: process.env.FAKE_ML_READER || wantReader });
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
      const version = has('bad-version') ? 'manga-local-v0' : 'manga-local-v1';
      if (has('not-manga')) { out({ rid, ok: true, version, manga: false, why: 'no-bubble' }); return; }
      const blocks = blocksFor(Number(process.env.FAKE_ML_BLOCKS || 3), req.width, req.height);
      if (has('bad-analyze') && blocks.length) blocks[0].box = [0, 0, req.width + 5, 10];
      out({
        rid, ok: true, version, manga: true, why: 'bubble-text', reader: process.env.FAKE_ML_READER || wantReader,
        device: has('degraded') ? 'cpu' : (process.env.FAKE_ML_DEVICE || 'cuda'), blocks, ms: { detect: 5, ocr: 7, total: 15 },
        ...(has('degraded') ? { degraded: true } : {}),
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
