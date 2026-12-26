'use strict';
// 測譯文檢查的記號（QZCOPY、QZKANA 等；plans/imt-lite-plamo-quality.md 包 2）：原文要另外帶平假名，檢查的原文條件才會成立，例：QZCOPYこれはテストです

const http = require('node:http');
const fs = require('node:fs');

const argv = process.argv.slice(2);
const env = process.env;
const argValue = (name) => { const i = argv.indexOf(name); return i === -1 ? undefined : argv[i + 1]; };
const log = (o) => { if (env.FAKE_LLAMA_LOG) fs.appendFileSync(env.FAKE_LLAMA_LOG, `${JSON.stringify({ pid: process.pid, aliveAt: Date.now(), ...o })}\n`); };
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
      let state = 'queued';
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
        if (state !== 'queued') { freeSlot(); return; }
        state = 'running';
        startedAt = Date.now();
        activeAtStart = active;
        if (text.includes('QZSLOW')) timer = setTimeout(reply, Number(env.FAKE_LLAMA_SLOW_MS || 20000));
        else reply();
      };
      // 呼叫端中途斷線：在算的馬上讓出格子（真的 llama-server 實測要 0.5–0.7 秒才讓出，這裡不模擬那段延遲——見 plans/imt-lite-speed.md G 的已知限制）
      res.on('close', () => { if (state === 'running') release(); else if (state === 'queued') state = 'done'; });
      if (active < width) { active += 1; start(); } else slotWaiters.push(start);
    });
    return undefined;
  }
  return send(res, 404, { error: 'not found' });
});
server.listen(port, host);
