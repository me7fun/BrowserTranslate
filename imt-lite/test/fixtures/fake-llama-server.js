'use strict';
// 測試用假 llama-server：只實作 live-plamo.js 用到的 GET /health 與 POST /completion（不載入任何模型）。
// 引數：--host <位址> --port <埠>（其他引數照收不理）。只綁 --host 給的位址。
//
// /health：載入期間回 503 { error: loading }，FAKE_LLAMA_LOAD_MS（預設 30）之後回 200 { status: ok }。
// /completion：從 prompt 取最後一段 input（<|plamo:tag|>input<|plamo:msg|> 到下一個 <|plamo:tag|>）當原文，依原文裡的記號回應：
//   QZSLOW   等 FAKE_LLAMA_SLOW_MS（預設 20000）才回（測逾時）
//   QZEMPTY  content 空白
//   QZLIMIT  stop_type 'limit'（截斷）
//   QZCTXBAD prompt 裡帶了上下文（不只一段 input）就回空白，沒帶才正常（測「上下文帶壞時不帶上下文重試」）
//   QZCRASH  直接以 1 結束（測崩潰）
//   QZ500    回 HTTP 500
//   其他     content = `譯:<原文>`（後面故意接一個 <|plamo:tag|> 測截掉停止字串），stop_type 'eos'
//   FAKE_LLAMA_LIMIT_CHARS 有設且原文超過這麼多字 → stop_type 'limit'（測長段落要先切句、切不夠就明確失敗）
// 環境變數：
//   FAKE_LLAMA_LOG   每次啟動記 { kind:'launch', pid, argv }；每個 /completion 記 { kind:'completion', prompt, temperature, n_predict, stop, cache_prompt }
//   FAKE_LLAMA_MODE  ok（預設）｜exit-loading（載入中以 1 結束）｜never-ready（/health 一直 503）
//   FAKE_LLAMA_ECHO_MODEL 有設 → 一般回應改成 `譯[<-m 引數>]:<原文>`（測切換模型大小後確實換了模型）
// launch 記錄另帶 at（啟動的毫秒時間，測「舊行程結束後才啟動新的」）。
// 最多活 60 秒。

const http = require('node:http');
const fs = require('node:fs');

const argv = process.argv.slice(2);
const env = process.env;
const argValue = (name) => { const i = argv.indexOf(name); return i === -1 ? undefined : argv[i + 1]; };
const log = (o) => { if (env.FAKE_LLAMA_LOG) fs.appendFileSync(env.FAKE_LLAMA_LOG, `${JSON.stringify({ pid: process.pid, ...o })}\n`); };
setTimeout(() => process.exit(3), 60000).unref();

const host = argValue('--host') || '127.0.0.1';
const port = Number(argValue('--port'));
const mode = env.FAKE_LLAMA_MODE || 'ok';
log({ kind: 'launch', argv, at: Date.now() });
const started = Date.now();
const loadMs = Number(env.FAKE_LLAMA_LOAD_MS || 30);
if (mode === 'exit-loading') setTimeout(() => process.exit(1), Math.min(loadMs, 20));

const TAG = '<|plamo:tag|>';
function lastInput(prompt) {
  const k = `${TAG}input<|plamo:msg|>`;
  const i = prompt.lastIndexOf(k);
  if (i === -1) return '';
  const rest = prompt.slice(i + k.length);
  const j = rest.indexOf(TAG);
  return j === -1 ? rest : rest.slice(0, j);
}

const send = (res, status, obj) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(obj)); };

const server = http.createServer((req, res) => {
  if (req.method === 'GET' && req.url === '/health') {
    if (mode === 'never-ready' || Date.now() - started < loadMs) return send(res, 503, { error: { message: 'Loading model' } });
    return send(res, 200, { status: 'ok' });
  }
  if (req.method === 'POST' && req.url === '/completion') {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      let body = {};
      try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { return send(res, 400, { error: 'bad json' }); }
      const prompt = String(body.prompt || '');
      log({ kind: 'completion', prompt, temperature: body.temperature, n_predict: body.n_predict, stop: body.stop, cache_prompt: body.cache_prompt });
      const text = lastInput(prompt);
      const inputs = prompt.split(`${TAG}input<|plamo:msg|>`).length - 1;
      if (text.includes('QZCRASH')) process.exit(1);
      if (text.includes('QZ500')) return send(res, 500, { error: 'x' });
      const reply = () => {
        if (text.includes('QZEMPTY') || (text.includes('QZCTXBAD') && inputs > 1)) return send(res, 200, { content: '  ', stop_type: 'eos' });
        if (text.includes('QZLIMIT')) return send(res, 200, { content: `譯:${text}…`, stop_type: 'limit' });
        if (env.FAKE_LLAMA_LIMIT_CHARS && text.length > Number(env.FAKE_LLAMA_LIMIT_CHARS)) return send(res, 200, { content: `譯:${text.slice(0, 5)}`, stop_type: 'limit' });
        const head = env.FAKE_LLAMA_ECHO_MODEL ? `譯[${argValue('-m')}]:` : '譯:';
        return send(res, 200, { content: `${head}${text}${TAG}`, stop_type: 'eos' });
      };
      if (text.includes('QZSLOW')) setTimeout(reply, Number(env.FAKE_LLAMA_SLOW_MS || 20000));
      else reply();
    });
    return undefined;
  }
  return send(res, 404, { error: 'not found' });
});
server.listen(port, host);
