'use strict';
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
    const pump = () => { while (process.stdout.write(chunk)) { } process.stdout.once('drain', pump); };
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
