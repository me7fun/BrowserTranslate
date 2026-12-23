'use strict';
// 假的 codex：輸出形狀照實測（plans/yakuru-other-ai.md「實測依據」）

const fs = require('node:fs');
const http = require('node:http');

const shared = require('./fake-answers');

const argv = process.argv.slice(2);
const env = process.env;
const mode = env.FAKE_CODEX_MODE || 'ok';
const MARK = 'QZCLITEXT';
const RETRY_MARKER = '【上一次的回覆無法使用】';
const KEY_VARS = ['OPENAI_API_KEY', 'CODEX_API_KEY', 'GEMINI_API_KEY', 'GOOGLE_API_KEY', 'GOOGLE_APPLICATION_CREDENTIALS', 'OPENAI_BASE_URL', 'ANTHROPIC_API_KEY'];

setTimeout(() => process.exit(9), 60000).unref();

const readStdin = () => new Promise((resolve) => {
  const chunks = [];
  process.stdin.on('data', (c) => chunks.push(c));
  process.stdin.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
});
const log = (extra) => {
  if (env.FAKE_CODEX_LOG) fs.appendFileSync(env.FAKE_CODEX_LOG, `${JSON.stringify({ pid: process.pid, argv, cwd: process.cwd(), keys: KEY_VARS.filter((k) => env[k]), ...extra })}\n`);
};
const emit = (o) => process.stdout.write(`${JSON.stringify(o)}\n`);
const item = (type, fields) => emit({ type: 'item.completed', item: { id: 'item_0', type, ...fields } });
const done = () => emit({ type: 'turn.completed', usage: { input_tokens: 10, cached_input_tokens: 0, output_tokens: 5 } });
const config = (key) => {
  const hit = argv.find((a) => a.startsWith(`${key}=`));
  return hit ? JSON.parse(hit.slice(key.length + 1)) : null;
};
const failTurn = (message) => {
  emit({ type: 'error', message });
  emit({ type: 'turn.failed', error: { message } });
  process.exitCode = 1;
};

const CHECK_TOOLS = {
  ok: ['request_user_input'], 'top-level': ['request_user_input'], 'extra-tool': ['request_user_input', 'exec_command'],
  'no-search': ['request_user_input'], 'extra-top-tool': ['request_user_input'], 'no-tools': [], 'agents-md': ['request_user_input'], 'extra-input': ['request_user_input'], 'wrong-model': ['request_user_input'],
};

function checkBody(check, prompt) {
  const tools = CHECK_TOOLS[check].map((name) => ({ type: 'function', name, parameters: { type: 'object', properties: {} } }));
  const message = (role, text) => ({ type: 'message', role, content: [{ type: 'input_text', text }] });
  const input = [message('developer', fs.readFileSync(config('model_instructions_file'), 'utf8')), message('developer', '<collaboration_mode># Default</collaboration_mode>')];
  if (check === 'agents-md' || (env.CODEX_HOME && fs.existsSync(`${env.CODEX_HOME}/AGENTS.md`))) input.push(message('user', `# AGENTS.md instructions\n\n<INSTRUCTIONS>\n${MARK}\n</INSTRUCTIONS>`));
  if (check === 'extra-input') input.push(message('user', `<environment_context>${MARK}</environment_context>`));
  input.push(message('user', prompt));
  const body = { model: check === 'wrong-model' ? 'other' : argv[argv.indexOf('-m') + 1], input };
  if (check === 'top-level') return { ...body, instructions: '', tools };
  if (config('web_search') === 'live' && check !== 'no-search') return { ...body, tools: [...tools, { type: 'web_search' }] };
  if (check === 'extra-top-tool') body.tools = [{ type: 'web_search' }];
  input.unshift({ type: 'additional_tools', role: 'developer', tools: [{ type: 'namespace', name: 'functions', tools }] });
  return body;
}

const loginMode = () => (env.FAKE_CODEX_LOGIN_FILE ? fs.readFileSync(env.FAKE_CODEX_LOGIN_FILE, 'utf8') : env.FAKE_CODEX_LOGIN || 'ok');

function post(url, body) {
  return new Promise((resolve, reject) => {
    const req = http.request(url, { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer x' } }, (res) => {
      let text = '';
      res.on('data', (c) => { text += c; });
      res.on('end', () => resolve({ status: res.statusCode, text }));
    });
    req.on('error', reject);
    req.end(JSON.stringify(body));
  });
}

async function selfCheck(base, prompt) {
  const check = env.FAKE_CODEX_CHECK || 'ok';
  log({ check, base });
  if (check === 'no-request') return;
  if (check === 'hang') { setInterval(() => {}, 1000); return; }
  const wrong = await post(base.replace(/\/[0-9a-f]+\/v1$/, '/v1/responses'), {});
  const right = await post(`${base}/responses`, checkBody(check, prompt));
  log({ wrongPathStatus: wrong.status, completed: right.text.includes('response.completed') });
  item('agent_message', { text: 'OK' });
  done();
}

const answer = (prompt, opts) => JSON.stringify(shared.answer(prompt, opts));

async function translate(prompt) {
  const retry = prompt.includes(RETRY_MARKER);
  const say = (text) => item('agent_message', { text });
  emit({ type: 'thread.started', thread_id: 'fake' });
  emit({ type: 'turn.started' });
  if (config('web_search') === 'live') {
    const search = (state, id, action) => emit({ type: `item.${state}`, item: { id, type: 'web_search', query: 'q', action: { type: action } } });
    for (let i = 0; i < Number(env.FAKE_CODEX_SEARCHES || 1); i += 1) { search('started', `ws_${i}`, 'other'); search('completed', `ws_${i}`, env.FAKE_CODEX_SEARCH_ACTION || 'search'); }
  }
  switch (mode) {
    case 'bad-once': item('reasoning', { text: '想一下' }); say(retry ? answer(prompt) : `${MARK} 不是 JSON`); done(); return;
    case 'bad-always': say(`${MARK} 不是 JSON`); done(); return;
    case 'schema-bad': say(JSON.stringify({ cues: [{ id: MARK, text: 'x' }] })); done(); return;
    case 'no-message': done(); return;
    case 'tool': emit({ type: 'item.started', item: { id: 'item_0', type: 'command_execution', command: MARK } }); setInterval(() => {}, 1000); return;
    case 'text-then-tool': say(answer(prompt)); item('mcp_tool_call', { tool: MARK }); done(); return;
    case 'error-item': item('error', { message: `Model metadata for ${MARK} not found.` }); say(answer(prompt)); done(); return;
    case 'transport-notice': item('error', { message: 'Falling back from WebSockets to HTTPS transport. stream closed' }); say(answer(prompt)); done(); return;
    case 'rate-limited': failTurn('exceeded retry limit, last status: 429 Too Many Requests'); return;
    case 'not-logged-in':
      emit({ type: 'error', message: 'Reconnecting... 2/5 (unexpected status 401 Unauthorized: Missing bearer or basic authentication in header, url: wss://api.openai.com/v1/responses)' });
      setInterval(() => {}, 1000); return;
    case 'login-expired': failTurn(`unexpected status 401 Unauthorized: ${MARK}`); return;
    case 'model-unsupported': failTurn(JSON.stringify({ type: 'error', status: 400, error: { message: `The '${MARK}' model is not supported when using Codex with a ChatGPT account.`, code: 'model_not_found' } })); return;
    case 'unknown-failure': process.stderr.write(MARK); failTurn(`${MARK} usage limit quota`); return;
    case 'hang': setInterval(() => {}, 1000); return;
    case 'overflow': say('x'.repeat(200000)); setInterval(() => {}, 1000); return;
    default: say(answer(prompt)); done();
  }
}

(async () => {
  if (argv[0] === '--version') { log({}); console.log(env.FAKE_CODEX_VERSION || 'codex-cli 0.153.2'); return; }
  if (argv[0] === 'login') {
    log({});
    const [text, code] = { ok: ['Logged in using ChatGPT', 0], key: ['Logged in using an API key - sk-***', 0], none: ['Not logged in', 1], odd: [MARK, 3] }[loginMode()];
    process.stderr.write(`${text}\n`);
    process.exitCode = code;
    return;
  }
  const prompt = await readStdin();
  const base = config('model_providers.yakuru_check.base_url');
  if (base) { await selfCheck(base, prompt); return; }
  log({ prompt, instructions: fs.readFileSync(config('model_instructions_file'), 'utf8'), catalog: JSON.parse(fs.readFileSync(config('model_catalog_json'), 'utf8')) });
  if (env.FAKE_CODEX_DELAY_MS) await new Promise((r) => setTimeout(r, Number(env.FAKE_CODEX_DELAY_MS)));
  if (loginMode() === 'none') { failTurn(`unexpected status 401 Unauthorized: ${MARK}`); return; }
  await translate(prompt);
})();
