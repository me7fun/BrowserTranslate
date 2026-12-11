'use strict';
// 測試用的假 speech.cpp（haas-host.js 的 command 被測試換成「node 本檔 <原本的參數…>」）。不載入任何模型、不送任何東西到外面。
//   --version                         → 印「speech.cpp <FAKE_SPEECH_VERSION（預設 0.17.0）>, C API 4.1」
//   serve <模型> --host H --port P [--cors-origin O]
//                                     → 在 H:P 開 HTTP：GET /health → {"status":"ok"}、GET /v1/models → { data: [{ id: <模型名> }] }
//   不認得的旗標                       → stderr「speech: …」、結束碼 2（同真的 speech.exe）
// 環境變數：
//   FAKE_SPEECH_MODE：ok（預設）｜exit2（立刻以 2 結束）｜never-ready（不開埠、一直跑）｜crash-after-ready（就緒 FAKE_SPEECH_CRASH_MS 毫秒後以 1 結束）
//                     ｜reject-cors（不認得 --cors-origin：帶了就以 2 結束，模擬不收這個旗標的 speech.cpp；不帶就照 ok）
//   FAKE_SPEECH_DELAY_MS：開埠前先等這麼久（模擬載入／暖機）
//   FAKE_SPEECH_MODEL：/v1/models 回的模型名（預設 Haas-ja-v1.0）
//   FAKE_SPEECH_LOG：每次啟動追加一行 JSON { argv, env: { SPEECH_NO_UPDATE_CHECK, SPEECH_MODEL_DIR }, pid }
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
