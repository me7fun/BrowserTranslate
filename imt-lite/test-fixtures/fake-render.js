'use strict';
// 假的譯圖產生器（替代 render/image_render.py，協定相同）：stdin 讀一行 JSON，stdout 回一行 JSON。
// 行為由環境變數 FAKE_RENDER_MODE 決定：
//   ok（預設）：原圖照樣回傳（mediaType 照請求），stats 帶塊數
//   hang：不回應（PID 寫到 FAKE_RENDER_PIDFILE），等著被結束
//   overflow：一直寫輸出（超過上限）
//   garbage：回一行不是 JSON 的字
//   crash：什麼都不印、結束碼 3
//   error:<CODE>：回 {ok:false, code:CODE, reason:'fake'}
//   wrong-size：回一張 1x1 的 PNG（寬高不符）
//   leak：stderr 印出請求裡的譯文、stdout 回失敗（測試 log 不外漏）
// FAKE_RENDER_LOG：每次請求追加一行 { blocks, keep（請求有帶才記）, targetLang, width, height, mediaType, imageBytes }。
// FAKE_RENDER_STATS：ok 模式下併進 stats 的 JSON 物件（測試 stats 白名單用）。
const fs = require('node:fs');

const mode = process.env.FAKE_RENDER_MODE || 'ok';
if (process.env.FAKE_RENDER_PIDFILE) fs.writeFileSync(process.env.FAKE_RENDER_PIDFILE, String(process.pid));

let buf = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (c) => {
  buf += c;
  const i = buf.indexOf('\n');
  if (i === -1) return;
  const line = buf.slice(0, i);
  buf = '';
  handle(line);
});

const ONE_PX_PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNgYGD4DwABBAEAwS2OUAAAAABJRU5ErkJggg==';

function handle(line) {
  let req;
  try { req = JSON.parse(line); } catch { req = null; }
  if (req && process.env.FAKE_RENDER_LOG) {
    fs.appendFileSync(process.env.FAKE_RENDER_LOG, `${JSON.stringify({
      blocks: req.blocks, ...(req.keep !== undefined ? { keep: req.keep } : {}), targetLang: req.targetLang, width: req.width, height: req.height, mediaType: req.mediaType,
      imageBytes: Buffer.from(req.imageBase64 || '', 'base64').length,
    })}\n`);
  }
  const out = (o) => process.stdout.write(`${JSON.stringify(o)}\n`);
  if (mode === 'hang') { setInterval(() => {}, 1000); return; }
  if (mode === 'overflow') {
    const chunk = 'x'.repeat(1024 * 1024);
    const pump = () => { while (process.stdout.write(chunk)) { /* 寫到背壓 */ } process.stdout.once('drain', pump); };
    pump();
    return;
  }
  if (mode === 'garbage') { process.stdout.write('not json\n'); return; }
  if (mode === 'crash') { process.exitCode = 3; return; }
  if (mode.startsWith('error:')) { out({ ok: false, code: mode.slice(6), reason: 'fake' }); return; }
  if (mode === 'leak') {
    process.stderr.write(`dst=${(req.blocks || []).map((b) => b.dst).join('|')}\n`);
    out({ ok: false, code: 'RENDER_FAILED', reason: 'fake' });
    return;
  }
  if (mode === 'wrong-size') { out({ ok: true, mediaType: 'image/png', base64: ONE_PX_PNG, width: req.width, height: req.height, stats: {} }); return; }
  out({ ok: true, mediaType: req.mediaType, base64: req.imageBase64, width: req.width, height: req.height, stats: { blocks: (req.blocks || []).length, ...JSON.parse(process.env.FAKE_RENDER_STATS || '{}') } });
}
