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
//   譯文檢查（plans/imt-lite-plamo-quality.md 包 2；原文要另外帶平假名，檢查的原文條件才會成立，例：QZCOPYこれはテストです）：
//   QZCOPY    content＝原文原樣（照抄）
//   QZKANA    content＝`譯:` 加一段固定的平假名句（殘留平假名）
//   QZKANACTX prompt 裡帶了上下文才回上面那段平假名句，沒帶就回固定的 `譯:已翻好`（測「判壞後不帶上下文重試成功」）
//   QZFFFD    content＝`譯:\uFFFD<原文>`（亂碼）
//   QZREP     content＝`譯:` 加「我」× 12（短迴圈重複）
//   其他     content = `譯:<原文>`（後面故意接一個 <|plamo:tag|> 測截掉停止字串），stop_type 'eos'
//   FAKE_LLAMA_LIMIT_CHARS 有設且原文超過這麼多字 → stop_type 'limit'（測長段落要先切句、切不夠就明確失敗）
// 環境變數：
//   FAKE_LLAMA_LOG   每次啟動記 { kind:'launch', pid, argv }；每個 /completion 記 { kind:'completion', prompt, temperature, n_predict, stop, cache_prompt }
//   FAKE_LLAMA_MODE  ok（預設）｜exit-loading（載入中以 1 結束）｜never-ready（/health 一直 503）
//   FAKE_LLAMA_ECHO_MODEL 有設 → 一般回應改成 `譯[<-m 引數>]:<原文>`（測切換模型大小後確實換了模型）
// launch 記錄另帶 at（啟動的毫秒時間，測「舊行程結束後才啟動新的」）。
// 格數（同時翻幾段）：-np <n>（預設 1）、-c <整體 context>（預設 4096）。同時在算的 /completion 最多 n 個，多的排隊（同真的 llama-server）。
//   --fake-width <m>：同時在算的上限改用 m（/props 仍回報 -np 的格數）。測「排程層自己不會超送」時給比格數大的 m，
//   這樣同時在算的筆數是排程層決定的，不是替身擋下來的。
//   每個 /completion 回應時另記 { kind:'done', text, startedAt, endedAt, active }（active＝開始算時連自己同時在算幾個）；
//   既有的 completion 那一筆不加欄位。
// GET /props：回 { total_slots: n, default_generation_settings: { n_ctx: 每格 context＝floor(c / n) } }（同真的 llama-server 實測）。
//   FAKE_LLAMA_PROPS_FAIL_FIRST=<k> → 前 k 次 /props 回 500（測讀不到時重試一次）；FAKE_LLAMA_PROPS=404 → 沒有這個端點；FAKE_LLAMA_PROPS_SLOTS／FAKE_LLAMA_PROPS_CTX → 覆寫回報的格數／每格 context（測啟動後檢查不合格）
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

const np = Math.max(1, Number(argValue('-np')) || 1);
const ctxTotal = Number(argValue('-c')) || 4096;
let active = 0;
const slotWaiters = [];
const freeSlot = () => { const next = slotWaiters.shift(); if (next) next(); else active -= 1; };
const width = Math.max(1, Number(argValue('--fake-width')) || np);
let propsCalls = 0;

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
  if (req.method === 'GET' && req.url === '/props') {
    if (env.FAKE_LLAMA_PROPS === '404') return send(res, 404, { error: 'not found' });
    propsCalls += 1;
    if (propsCalls <= Number(env.FAKE_LLAMA_PROPS_FAIL_FIRST || 0)) return send(res, 500, { error: 'x' });
    return send(res, 200, {
      total_slots: env.FAKE_LLAMA_PROPS_SLOTS ? Number(env.FAKE_LLAMA_PROPS_SLOTS) : np,
      default_generation_settings: { n_ctx: env.FAKE_LLAMA_PROPS_CTX ? Number(env.FAKE_LLAMA_PROPS_CTX) : Math.floor(ctxTotal / np) },
    });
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
      let startedAt = 0;
      let activeAtStart = 0;
      let state = 'queued'; // queued（等格子）→ running（在算）→ done
      let timer = null;
      const release = () => { state = 'done'; clearTimeout(timer); freeSlot(); };
      const reply = () => {
        if (state !== 'running') return undefined;
        log({ kind: 'done', text, startedAt, endedAt: Date.now(), active: activeAtStart });
        release();
        if (text.includes('QZEMPTY') || (text.includes('QZCTXBAD') && inputs > 1)) return send(res, 200, { content: '  ', stop_type: 'eos' });
        const KANA_LINE = '譯:これはまだ日本語のままです';
        if (text.includes('QZCOPY')) return send(res, 200, { content: text, stop_type: 'eos' });
        if (text.includes('QZKANACTX')) return send(res, 200, { content: inputs > 1 ? KANA_LINE : '譯:已翻好', stop_type: 'eos' });
        if (text.includes('QZKANA')) return send(res, 200, { content: KANA_LINE, stop_type: 'eos' });
        if (text.includes('QZFFFD')) return send(res, 200, { content: `譯:\uFFFD${text}`, stop_type: 'eos' });
        if (text.includes('QZREP')) return send(res, 200, { content: `譯:${'我'.repeat(12)}`, stop_type: 'eos' });
        if (text.includes('QZLIMIT')) return send(res, 200, { content: `譯:${text}…`, stop_type: 'limit' });
        if (env.FAKE_LLAMA_LIMIT_CHARS && text.length > Number(env.FAKE_LLAMA_LIMIT_CHARS)) return send(res, 200, { content: `譯:${text.slice(0, 5)}`, stop_type: 'limit' });
        const head = env.FAKE_LLAMA_ECHO_MODEL ? `譯[${argValue('-m')}]:` : '譯:';
        return send(res, 200, { content: `${head}${text}${TAG}`, stop_type: 'eos' });
      };
      const start = () => {
        if (state !== 'queued') { freeSlot(); return; } // 排隊時連線已經斷了：格子讓給下一個
        state = 'running';
        startedAt = Date.now();
        activeAtStart = active;
        if (text.includes('QZSLOW')) timer = setTimeout(reply, Number(env.FAKE_LLAMA_SLOW_MS || 20000));
        else reply();
      };
      // 呼叫端中途斷線（取消、逾時）：在算的馬上讓出格子；還在排隊的輪到時直接讓出
      //（真的 llama-server 實測要 0.5–0.7 秒才讓出，這裡不模擬那段延遲——見 plans/imt-lite-speed.md G 的已知限制）
      res.on('close', () => { if (state === 'running') release(); else if (state === 'queued') state = 'done'; });
      if (active < width) { active += 1; start(); } else slotWaiters.push(start);
    });
    return undefined;
  }
  return send(res, 404, { error: 'not found' });
});
server.listen(port, host);
