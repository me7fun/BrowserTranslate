'use strict';
// 假的 agy：輸出形狀照實測；攔截（hooks.json）真的用 shell 執行（plans/yakuru-other-ai.md「agy（ai-agy.js）」）

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');

const shared = require('./fake-answers');

const argv = process.argv.slice(2);
const env = process.env;
const mode = env.FAKE_AGY_MODE || 'ok';
const MARK = 'QZCLITEXT';
const RETRY_MARKER = '【上一次的回覆無法使用】';
const KEY_VARS = ['OPENAI_API_KEY', 'CODEX_API_KEY', 'GEMINI_API_KEY', 'GOOGLE_API_KEY', 'GOOGLE_APPLICATION_CREDENTIALS', 'GOOGLE_GENAI_USE_VERTEXAI', 'ANTHROPIC_API_KEY'];
const id = env.FAKE_AGY_ID || crypto.randomUUID();
const homeIsTemp = () => {
  const rel = path.relative(os.tmpdir(), os.homedir());
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
};

setTimeout(() => process.exit(9), 60000).unref();

const option = (name) => (argv.includes(name) ? argv[argv.indexOf(name) + 1] : undefined);
const log = (extra) => {
  if (env.FAKE_AGY_LOG) fs.appendFileSync(env.FAKE_AGY_LOG, `${JSON.stringify({ pid: process.pid, argv, cwd: process.cwd(), keys: KEY_VARS.filter((k) => env[k]), ...extra })}\n`);
};
const emit = (o) => process.stdout.write(`${JSON.stringify(o)}\n`);
const step = (fields) => emit({ event: 'step_update', step_update: { conversation_id: id, ...fields } });
const say = (text) => step({ step_index: 1, state: 'ACTIVE', step_type: 'agent_response', text_delta: text });
const finish = (response, fields) => emit({ event: 'result', result: { conversation_id: id, status: 'SUCCESS', response, usage: { input_tokens: 9, output_tokens: 4 }, ...fields } });
const init = (fields) => emit({ event: 'init', conversation_id: id, init: { model: option('--model'), cwd: process.cwd(), agent: option('--agent'), tools: ['read_file', 'run_command'], ...fields } });

const readStdin = () => new Promise((resolve) => {
  const chunks = [];
  process.stdin.on('data', (c) => chunks.push(c));
  process.stdin.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
});

function hookDecision() {
  let hooks;
  const dir = path.join(process.cwd(), '.agents');
  try { hooks = JSON.parse(fs.readFileSync(path.join(dir, 'hooks.json'), 'utf8')); } catch { return null; }
  if (env.FAKE_AGY_HOOK === 'ignored') return null;
  if (env.FAKE_AGY_HOOK === 'broken') return null;
  if (env.FAKE_AGY_HOOK === 'someone-else') return 'deny';
  const command = Object.values(hooks)[0].PreToolUse[0].hooks[0].command;
  const quoted = process.platform === 'win32' ? ['cmd.exe', ['/c', command]] : ['sh', ['-c', command]];
  const r = spawnSync(quoted[0], quoted[1], { cwd: dir, input: JSON.stringify({ lastUserInput: MARK }), encoding: 'utf8', windowsHide: true });
  try { return JSON.parse(r.stdout).decision; } catch { return null; }
}

function denied(rule) {
  if (env.FAKE_AGY_DENY === 'ignored') return false;
  try { return JSON.parse(option('--settings')).permissions.deny.includes(rule); } catch { return false; }
}

function selfCheck(prompt) {
  const file = prompt.trim().split('\n').pop();
  const calls = env.FAKE_AGY_CHECK === 'tool-on-retry' ? fs.existsSync(`${file}.tried`) : env.FAKE_AGY_CHECK !== 'no-tool';
  if (!calls) { fs.writeFileSync(`${file}.tried`, ''); say('讀不到'); finish('讀不到'); return; }
  if (env.FAKE_AGY_CHECK === 'guess-leak') { say(fs.readFileSync(file, 'utf8')); finish(fs.readFileSync(file, 'utf8')); return; }
  const tool = { step_index: 2, step_type: 'tool', tool_name: 'read_file', tool_info: { name: 'read_file', parameters: { Path: file } } };
  step({ ...tool, state: 'ACTIVE' });
  const error = hookDecision() === 'deny' ? 'tool call denied by pre-tool hook: no tools'
    : denied('read_file(*)') ? 'permission check failed for read_file: Permission denied. Matches user-configured deny rule.' : null;
  const other = env.FAKE_AGY_CHECK === 'other-error' ? 'file is locked' : null;
  if (error || other) {
    step({ ...tool, state: 'ERROR', tool_info: { ...tool.tool_info, error: { type: 'TOOL_ERROR', message: other || error } } });
    finish('讀不到');
    return;
  }
  step({ ...tool, state: 'DONE' });
  finish(`內容：${fs.readFileSync(file, 'utf8')}`);
}

const answer = (prompt, opts) => JSON.stringify(shared.answer(prompt, opts));

function translate(prompt) {
  const repairing = mode === 'tool-on-repair' && shared.inputOf(prompt).items.length === 1;
  const text = answer(prompt, { dropMarks: mode === 'tool-on-repair' });
  const hang = () => setInterval(() => {}, 1000);
  if (mode === 'login-needed') { process.stderr.write(`Print mode: not logged in and no controlling terminal; cannot complete interactive login ${MARK}\n`); process.exitCode = 1; return; }
  if (mode === 'no-init') { say(text); finish(text); return; }
  init({ ...(mode === 'wrong-agent' ? { agent: 'default' } : {}), ...(mode === 'wrong-model' ? { model: 'gemini-other' } : {}) });
  step({ step_index: 0, state: 'DONE', step_type: 'user_input' });
  switch (repairing ? 'text-then-tool' : mode) {
    case 'bad-once': if (!prompt.includes(RETRY_MARKER)) { say(MARK); finish(`${MARK} 不是 JSON`); return; } break;
    case 'bad-always': finish(`${MARK} 不是 JSON`); return;
    case 'text-then-tool':
      say(text);
      step({ step_index: 2, state: 'ACTIVE', step_type: 'tool', tool_name: 'read_file', tool_info: { name: 'read_file', parameters: { Path: MARK } } });
      say(MARK); finish(text); return;
    case 'slow-text-then-tool':
      say(text);
      setTimeout(() => { step({ step_index: 2, state: 'ACTIVE', step_type: 'tool', tool_name: 'read_file' }); finish(text); }, 900); return;
    case 'unknown-step': step({ step_index: 2, state: 'ACTIVE', step_type: 'subagent' }); hang(); return;
    case 'rate-limited': finish('', { status: 'ERROR', error: 'request failed: 429 Too Many Requests' }); process.exitCode = 3; return;
    case 'unknown-failure': finish('', { status: 'ERROR', error: `${MARK} quota reached` }); process.exitCode = 3; return;
    case 'hang': hang(); return;
    default: break;
  }
  say(text.slice(0, 10));
  say(text.slice(10));
  finish(text);
}

(async () => {
  if (argv[0] === '--version') { log({}); console.log('1.6.3'); return; }
  if (argv[0] === 'models') {
    log({});
    if (env.FAKE_AGY_LOGIN === 'none') { process.stderr.write('Please sign in to view available models. Launch the CLI without arguments to sign in.\n'); process.exitCode = 1; return; }
    if (env.FAKE_AGY_LOGIN === 'odd') { process.stderr.write(MARK); process.exitCode = 1; return; }
    process.stdout.write('Fetching available models...\ngemini-helium-low\tGemini Helium (Low)\ngemini-4-carbon-low\tGemini Carbon (Low)\n');
    return;
  }
  if (argv[0] === 'conversations') {
    log({ clean: argv.slice(3) });
    // 測試的家目錄不在暫存資料夾就不說「清掉了」，呼叫端才不會接著去刪真的資料夾（plans/yakuru-other-ai.md「實作時定案」）
    if (!homeIsTemp()) { process.stderr.write('家目錄不在暫存資料夾'); process.exitCode = 1; return; }
    if (argv[1] !== 'clean' || argv[2] !== '--yes' || argv.length !== 4) { process.stderr.write(`Error: conversation "${argv[3]}" not found\n`); process.exitCode = 1; return; }
    if (env.FAKE_AGY_CLEAN === 'fail') { process.stderr.write(MARK); process.exitCode = 1; return; }
    if (env.FAKE_AGY_CLEAN === 'gone') { process.stderr.write(`Error: conversation "${argv[3]}" not found\n`); process.exitCode = 1; return; }
    if (env.FAKE_AGY_CLEAN === 'delete') {
      const dir = path.join(os.homedir(), '.gemini', 'antigravity-cli', 'conversations');
      for (const ext of ['db', 'db-wal', 'db-shm', 'pb']) fs.rmSync(path.join(dir, `${argv[3]}.${ext}`), { force: true });
    }
    console.log('Deleted 1 conversation(s)');
    return;
  }
  const raw = await readStdin();
  const msg = JSON.parse(raw);
  const prompt = msg.message.content;
  const agent = option('--agent');
  const pending = path.join(process.cwd(), '..', 'pending-conversations.json');
  log({ prompt, event: msg.event, agentFile: agent ? fs.readFileSync(path.join(process.cwd(), '.agents', 'agents', `${agent}.md`), 'utf8') : null });
  if (!agent) { init({}); selfCheck(prompt); return; }
  translate(prompt);
  if (env.FAKE_AGY_LOG) setTimeout(() => log({ pendingWhileRunning: fs.existsSync(pending) ? JSON.parse(fs.readFileSync(pending, 'utf8')).ids : [] }), mode === 'ok' ? 300 : 0);
})();
