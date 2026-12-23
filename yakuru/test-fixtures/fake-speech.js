'use strict';
const http = require('node:http');
const fs = require('node:fs');

const args = process.argv.slice(2);
const mode = process.env.FAKE_SPEECH_MODE || 'ok';
if (process.env.FAKE_SPEECH_LOG) {
  fs.appendFileSync(process.env.FAKE_SPEECH_LOG, `${JSON.stringify({
    argv: args, pid: process.pid,
    env: { SPEECH_NO_UPDATE_CHECK: process.env.SPEECH_NO_UPDATE_CHECK || null, SPEECH_MODEL_DIR: process.env.SPEECH_MODEL_DIR || null },
  })}\n`);
}
if (args[0] === '--version') {
  process.stdout.write(`speech.cpp ${process.env.FAKE_SPEECH_VERSION || '0.17.0'}, C API 4.1\n`);
  process.exit(0);
}
if (args[0] !== 'serve') { process.stderr.write('speech: usage\n'); process.exit(2); }
const KNOWN = new Set(mode === 'reject-cors' ? ['--host', '--port'] : ['--host', '--port', '--cors-origin']);
let host = '127.0.0.1';
let port = 8080;
for (let i = 2; i < args.length; i += 2) {
  if (!KNOWN.has(args[i])) { process.stderr.write(`speech: unknown option (${args[i]}): not an option\n`); process.exit(2); }
  if (args[i] === '--host') host = args[i + 1];
  if (args[i] === '--port') port = Number(args[i + 1]);
}
if (mode === 'exit2') { process.stderr.write('speech: invalid argument (--port): bad port\n'); process.exit(2); }
if (mode === 'never-ready') { setInterval(() => {}, 1000); return; }
const model = process.env.FAKE_SPEECH_MODEL || 'Haas-ja-v1.0';
setTimeout(() => {
  const server = http.createServer((req, res) => {
    res.setHeader('Content-Type', 'application/json');
    if (req.url === '/health') { res.end('{"status":"ok"}'); return; }
    if (req.url === '/v1/models') { res.end(JSON.stringify({ object: 'list', data: [{ id: model, object: 'model' }] })); return; }
    res.statusCode = 404;
    res.end('{}');
  });
  server.on('error', (e) => { process.stderr.write(`speech: cannot listen (${e.code})\n`); process.exit(1); });
  server.listen(port, host, () => {
    if (mode === 'crash-after-ready') setTimeout(() => process.exit(1), Number(process.env.FAKE_SPEECH_CRASH_MS) || 500);
  });
}, Number(process.env.FAKE_SPEECH_DELAY_MS) || 0);
