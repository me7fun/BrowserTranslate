'use strict';
// 登入狀態（plans/yakuru-claude-onboarding.md 步驟 0 的實測形狀）：

const fs = require('node:fs');
const { spawn } = require('node:child_process');

const MAX_LIFE_MS = Number(process.env.FAKE_CLAUDE_MAX_LIFE_MS || 180000);
const RETRY_MARKER = '【上一次的回覆無法使用】';
const argv = process.argv.slice(2);
const env = process.env;

// 帶金鑰時回什麼（實測的外殼，plans/yakuru-api-credit.md）：FAKE_CLAUDE_KEY_RESULT（或 …_FILE 指的檔）有設才開啟；'ok'＝照常回覆；紀錄只寫布林值
const HAS_KEY = Boolean(env.ANTHROPIC_API_KEY);
const KEY_SCENARIO = env.FAKE_CLAUDE_KEY_RESULT !== undefined || env.FAKE_CLAUDE_KEY_RESULT_FILE !== undefined;
const KEY_ERRORS = {
  exhausted: { result: 'Credit balance is too low', api_error_status: 400, api_error_type: 'invalid_request_error' },
  'spend-limit': { result: 'API Error: 400 You have reached your specified API usage limits. QZCLITEXT', api_error_status: 400, api_error_type: 'invalid_request_error' },
  auth: { result: 'Failed to authenticate. API Error: 401 QZCLITEXT', api_error_status: 401, api_error_type: 'authentication_error' },
  billing: { result: 'API Error: 402 QZCLITEXT', api_error_status: 402, api_error_type: 'billing_error' },
  permission: { result: 'API Error: 403 QZCLITEXT', api_error_status: 403, api_error_type: 'permission_error' },
  'rate-limit': { result: 'API Error: 429 QZCLITEXT', api_error_status: 429, api_error_type: 'rate_limit_error' },
  overloaded: { result: 'API Error: 529 QZCLITEXT', api_error_status: 529, api_error_type: 'overloaded_error' },
  connection: { result: 'API Error: Connection error. QZCLITEXT', api_error_status: null, api_error: 'connection_failed' },
};

// 只影響帶 --bare 的隔離自檢（plans/yakuru-api-credit.md「實作補充」）：FAKE_CLAUDE_BARE_INIT（文字輸入）、FAKE_CLAUDE_BARE_POOL_INIT（stream-json 輸入）、FAKE_CLAUDE_BARE_HOLD_FILE（等檔案出現才回 init）
const BARE = argv.includes('--bare');

function logLaunch(extra) {
  if (!env.FAKE_CLAUDE_LOG) return;
  fs.appendFileSync(env.FAKE_CLAUDE_LOG, JSON.stringify({ pid: process.pid, aliveAt: Date.now(), argv, ...extra, ...(KEY_SCENARIO ? { apiKey: HAS_KEY } : {}) }) + '\n');
}

function keyError() {
  if (!HAS_KEY || !KEY_SCENARIO) return null;
  const file = env.FAKE_CLAUDE_KEY_RESULT_FILE;
  const name = file && fs.existsSync(file) ? fs.readFileSync(file, 'utf8').trim() : (env.FAKE_CLAUDE_KEY_RESULT || 'ok');
  return KEY_ERRORS[name] || null;
}

function emitKeyError(fields, { streaming, init }) {
  const cost = Number(env.FAKE_CLAUDE_KEY_ERROR_COST || 0);
  const last = envelope({ is_error: true, ...fields, total_cost_usd: cost });
  if (!streaming) process.stdout.write(last);
  else {
    if (init) process.stdout.write(`${JSON.stringify(init)}\n`);
    process.stdout.write(`${JSON.stringify({ type: 'assistant', message: { role: 'assistant', model: '<synthetic>', content: [{ type: 'text', text: fields.result }] },
      error: fields.result === KEY_ERRORS.exhausted.result ? 'billing_error' : 'unknown' })}\n${last}\n`);
  }
  process.exitCode = 1;
}

function hangForever() {
  setTimeout(() => process.exit(3), MAX_LIFE_MS);
  setInterval(() => {}, 1000);
}

function argValue(name) {
  const i = argv.indexOf(name);
  return i === -1 ? undefined : argv[i + 1];
}

function readStdin() {
  return new Promise((resolve) => {
    const chunks = [];
    process.stdin.on('data', (c) => chunks.push(c));
    process.stdin.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    process.stdin.on('error', () => resolve(Buffer.concat(chunks).toString('utf8')));
  });
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitForFile(file) {
  const end = Date.now() + MAX_LIFE_MS;
  while (!fs.existsSync(file)) {
    if (Date.now() > end) process.exit(3);
    await sleep(15);
  }
}

function envelope(fields) {
  return JSON.stringify({
    type: 'result', subtype: 'success', is_error: false, duration_ms: 12, num_turns: 1,
    result: '', session_id: 'fake-session', total_cost_usd: Number(env.FAKE_CLAUDE_COST || 0),
    usage: { input_tokens: 10, output_tokens: 5 }, ...fields,
  });
}

function parseInput(prompt) {
  const m = prompt.match(/<input>\r?\n([\s\S]*?)\r?\n<\/input>/);
  if (!m) return {};
  try { return JSON.parse(m[1]) || {}; } catch { return {}; }
}

function parseCues(prompt) {
  return parseInput(prompt).cues || [];
}

function pooledPrompt(raw) {
  const line = String(raw).split('\n')[0];
  try {
    const msg = JSON.parse(line);
    const content = msg && msg.type === 'user' && msg.message && msg.message.content;
    if (Array.isArray(content)) return content.filter((c) => c && c.type === 'text').map((c) => String(c.text)).join('\n');
  } catch { }
  return '';
}

function isImageTextRequest(prompt) {
  return prompt.split('\n')[0].includes('從同一頁圖片讀出來的文字') && Array.isArray(parseInput(prompt).items);
}

function isWebpageRequest(prompt) {
  const input = parseInput(prompt);
  return !isImageTextRequest(prompt) && Array.isArray(input.items) && !('cues' in input) && !('speakers' in input);
}

function isSelectionRequest(prompt) {
  const input = parseInput(prompt);
  return typeof input.text === 'string' && !('items' in input) && !('cues' in input) && !('speakers' in input);
}

function isInputRequest(prompt) {
  return isSelectionRequest(prompt) && prompt.split('\n')[0].includes('使用者在網頁輸入框');
}

function isWriteRequest(prompt) {
  return isSelectionRequest(prompt) && prompt.split('\n')[0].includes('使用者在寫作輔助面板');
}

function firstInputText(prompt) {
  const input = parseInput(prompt);
  if (isWriteRequest(prompt)) return typeof input.reference === 'string' ? `${input.text} ${input.reference}` : input.text;
  if (isInputRequest(prompt)) return input.text;
  if (isSelectionRequest(prompt)) return typeof input.context === 'string' ? `${input.text} ${input.context}` : input.text;
  const list = input.items || input.cues || input.speakers || [];
  const first = list[0];
  if (typeof first === 'string') return first;
  return first && typeof first.text === 'string' ? first.text : '';
}

function isGlossaryRequest(prompt) {
  const input = parseInput(prompt);
  return Array.isArray(input.speakers) && !('cues' in input);
}

function isWorkTitleRequest(prompt) {
  const input = parseInput(prompt);
  return typeof input.title === 'string' && !('cues' in input) && !('speakers' in input) && !('items' in input) && !('text' in input);
}

// 查作品譯名的兩種請求（plans/yakuru-work-terms.md）：不看 FAKE_CLAUDE_MODE，預設回「不是作品」
async function workTitleMain(prompt) {
  logLaunch({ kind: 'work-title', prompt, thinkingTokens: env.MAX_THINKING_TOKENS === undefined ? null : env.MAX_THINKING_TOKENS });
  if (notLoggedIn()) { process.stdout.write(notLoggedInEnvelope()); process.exitCode = 1; return; }
  const keyFailure = keyError();
  if (keyFailure) { emitKeyError(keyFailure, { streaming: false }); return; }
  if (env.FAKE_CLAUDE_TITLE_HOLD_FILE) await waitForFile(env.FAKE_CLAUDE_TITLE_HOLD_FILE);
  process.stdout.write(envelope({ result: JSON.stringify({ work: env.FAKE_CLAUDE_WORK || null }) }));
}

async function searchMain() {
  const prompt = await readStdin();
  logLaunch({ kind: 'work-terms', prompt, thinkingTokens: env.MAX_THINKING_TOKENS === undefined ? null : env.MAX_THINKING_TOKENS });
  const out = (o) => process.stdout.write(`${typeof o === 'string' ? o : JSON.stringify(o)}\n`);
  const init = {
    type: 'system', subtype: 'init', cwd: process.cwd(), session_id: 'fake-session',
    tools: ['WebSearch'], mcp_servers: [], model: argValue('--model'), permissionMode: 'dontAsk',
  };
  const spec = env.FAKE_CLAUDE_SEARCH_INIT || '{}';
  if (spec !== 'none') out({ ...init, ...JSON.parse(spec) });
  if (notLoggedIn()) { out(notLoggedInAssistant()); out(notLoggedInEnvelope()); process.exitCode = 1; return; }
  const keyFailure = keyError();
  if (keyFailure) { emitKeyError(keyFailure, { streaming: true }); return; }
  if (env.FAKE_CLAUDE_SEARCH_HOLD_FILE) await waitForFile(env.FAKE_CLAUDE_SEARCH_HOLD_FILE);
  const uses = Number(env.FAKE_CLAUDE_SEARCH_USES || 1);
  for (let i = 1; i <= uses; i++) {
    out({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'tool_use', id: `toolu_${i}`, name: 'WebSearch', input: { query: 'q' } }] } });
  }
  if (env.FAKE_CLAUDE_SEARCH_HANG === '1') { hangForever(); return; }
  const bad = env.FAKE_CLAUDE_SEARCH_BAD_ONCE === '1' && !prompt.includes(RETRY_MARKER);
  out(envelope({ total_cost_usd: Number(env.FAKE_CLAUDE_COST || 0.02), result: bad ? '不是 JSON' : (env.FAKE_CLAUDE_SEARCH_RESULT || '{"entries":[["MJ","MJ"],["Happy","哈皮"]]}') }));
}

function glossaryMode() {
  if (env.FAKE_CLAUDE_GLOSSARY_MODE_FILE && fs.existsSync(env.FAKE_CLAUDE_GLOSSARY_MODE_FILE)) {
    return fs.readFileSync(env.FAKE_CLAUDE_GLOSSARY_MODE_FILE, 'utf8').trim();
  }
  return env.FAKE_CLAUDE_GLOSSARY_MODE || env.FAKE_CLAUDE_MODE || 'ok';
}

function translateKeepingLabels(text) {
  return String(text).split('\n').map((line) => {
    const m = line.match(/^(?:（([^（）()]+)）|\(([^（）()]+)\))([\s\S]*)$/);
    if (!m) return `譯:${line}`;
    const full = m[1] !== undefined;
    const inner = full ? m[1] : m[2];
    const rest = m[3].trim() ? `譯:${m[3]}` : m[3];
    return full ? `（模:${inner}）${rest}` : `(模:${inner})${rest}`;
  }).join('\n');
}

function authMode() {
  if (env.FAKE_CLAUDE_AUTH_FILE && fs.existsSync(env.FAKE_CLAUDE_AUTH_FILE)) {
    return fs.readFileSync(env.FAKE_CLAUDE_AUTH_FILE, 'utf8').trim() || 'ok';
  }
  return env.FAKE_CLAUDE_AUTH || 'ok';
}
const notLoggedIn = () => !HAS_KEY && authMode() === 'not-logged-in';
const NOT_LOGGED_IN_RESULT = 'Not logged in · Please run /login';
function notLoggedInEnvelope() {
  return envelope({ is_error: true, subtype: 'success', result: NOT_LOGGED_IN_RESULT, api_error_status: null, terminal_reason: 'api_error',
    usage: { input_tokens: 0, output_tokens: 0 } });
}
function notLoggedInAssistant() {
  return JSON.stringify({ type: 'assistant', message: { role: 'assistant', model: '<synthetic>', content: [{ type: 'text', text: NOT_LOGGED_IN_RESULT }] },
    error: 'authentication_failed', is_api_error_message: true });
}

function authStatusMain() {
  const mode = authMode();
  if (env.FAKE_CLAUDE_AUTH_LOG) fs.appendFileSync(env.FAKE_CLAUDE_AUTH_LOG, JSON.stringify({ kind: 'auth', state: mode, at: Date.now(), ...(KEY_SCENARIO ? { apiKey: HAS_KEY, authToken: Boolean(env.ANTHROPIC_AUTH_TOKEN) } : {}) }) + '\n');
  if (mode === 'hang') { hangForever(); return; }
  if (mode === 'unknown') { process.stdout.write('error: unknown command auth\n'); process.exit(1); }
  const loggedIn = mode !== 'not-logged-in';
  const [subscriptionType, planTier] = (env.FAKE_CLAUDE_PLAN || '').split(':');
  const plan = loggedIn && subscriptionType ? { subscriptionType, ...(planTier ? { planTier } : {}) } : {};
  process.stdout.write(JSON.stringify({ loggedIn, authMethod: loggedIn ? 'claude.ai' : 'none', apiProvider: 'firstParty', ...plan }, null, 2) + '\n');
  process.exit(loggedIn ? 0 : 1);
}

async function main() {
  if (argv[0] === 'auth' && argv[1] === 'status') { authStatusMain(); return; }
  if (argv.includes('--version')) {
    logLaunch({ kind: 'version' });
    if (env.FAKE_CLAUDE_VERSION_FAIL === '1') {
      process.stderr.write('fake version failure\n');
      process.exit(1);
    }
    let v = env.FAKE_CLAUDE_VERSION || '0.0.0-fake';
    if (env.FAKE_CLAUDE_VERSION_FILE && fs.existsSync(env.FAKE_CLAUDE_VERSION_FILE)) {
      v = fs.readFileSync(env.FAKE_CLAUDE_VERSION_FILE, 'utf8').trim();
    }
    process.stdout.write(`${v} (Claude Code)\n`);
    return;
  }

  const pooled = argValue('--input-format') === 'stream-json' && argv.includes('--include-partial-messages');
  if (argValue('--input-format') === 'stream-json' && !pooled) { await imageMain(); return; }
  let idleExit = null;
  if (pooled) {
    logLaunch({ kind: 'pool-spawn', at: Date.now() });
    setTimeout(() => process.exit(3), MAX_LIFE_MS).unref();
    if (env.FAKE_CLAUDE_POOL_EXIT_MS) idleExit = setTimeout(() => process.exit(0), Number(env.FAKE_CLAUDE_POOL_EXIT_MS));
    process.stdin.once('data', () => clearTimeout(idleExit));
  }

  const format = argValue('--output-format');
  const streaming = format === 'stream-json' && argv.includes('--include-partial-messages');

  if (argValue('--tools') === 'WebSearch') { await searchMain(); return; }

  if (format === 'stream-json' && !streaming) {
    logLaunch({ kind: 'stream-json' });
    if (BARE && env.FAKE_CLAUDE_BARE_HOLD_FILE) await waitForFile(env.FAKE_CLAUDE_BARE_HOLD_FILE);
    const spec = (BARE && env.FAKE_CLAUDE_BARE_INIT) || env.FAKE_CLAUDE_INIT || '{}';
    if (spec === 'exit') {
      process.stderr.write('fake: exiting before init\n');
      process.exit(4);
    }
    if (spec === 'none') { hangForever(); return; }
    const init = {
      type: 'system', subtype: 'init', cwd: process.cwd(), session_id: 'fake-session',
      tools: [], mcp_servers: [], model: argValue('--model'), permissionMode: 'dontAsk',
      ...JSON.parse(spec),
    };
    process.stdout.write(JSON.stringify(init) + '\n');
    hangForever();
    return;
  }

  const prompt = pooled ? pooledPrompt(await readStdin()) : await readStdin();
  if (pooled && !prompt.includes('<input>')) {
    logLaunch({ kind: 'pool-check' });
    const spec = (BARE && env.FAKE_CLAUDE_BARE_POOL_INIT) || env.FAKE_CLAUDE_POOL_INIT || '{}';
    if (spec !== 'none') {
      process.stdout.write(JSON.stringify({
        type: 'system', subtype: 'init', cwd: process.cwd(), session_id: 'fake-session',
        tools: [], mcp_servers: [], model: argValue('--model'), permissionMode: 'dontAsk', ...JSON.parse(spec),
      }) + '\n');
    }
    hangForever();
    return;
  }
  if (isWorkTitleRequest(prompt)) { await workTitleMain(prompt); return; }
  const glossaryReq = isGlossaryRequest(prompt);
  const mode = glossaryReq ? glossaryMode() : (env.FAKE_CLAUDE_MODE || 'ok');
  const webpageReq = !glossaryReq && isWebpageRequest(prompt);
  const imageTextReq = !glossaryReq && isImageTextRequest(prompt);
  const writeReq = !glossaryReq && !webpageReq && isWriteRequest(prompt);
  const inputReq = !glossaryReq && !webpageReq && !writeReq && isInputRequest(prompt);
  const selectionReq = !glossaryReq && !webpageReq && !writeReq && !inputReq && isSelectionRequest(prompt);
  const thinkingTokens = env.MAX_THINKING_TOKENS === undefined ? null : env.MAX_THINKING_TOKENS;
  const selectionLog = selectionReq ? { task: 'selection', thinkingTokens } : {};
  const inputLog = inputReq ? { task: 'input', thinkingTokens } : {};
  const writeLog = writeReq ? { task: 'write', thinkingTokens } : {};
  const imageTextLog = imageTextReq ? { task: 'image-text', thinkingTokens } : {};
  logLaunch({ kind: 'json', ...(streaming ? { stream: true } : {}), ...(pooled ? { pooled: true } : {}), mode, prompt, retry: prompt.includes(RETRY_MARKER), ...(glossaryReq ? { task: 'glossary' } : {}), ...(webpageReq ? { task: 'webpage' } : {}), ...selectionLog, ...inputLog, ...writeLog, ...imageTextLog, ...(notLoggedIn() ? { auth: 'not-logged-in' } : {}) });

  if (notLoggedIn()) {
    if (env.FAKE_CLAUDE_DELAY_MS) await sleep(Number(env.FAKE_CLAUDE_DELAY_MS));
    if (streaming) {
      const init = { type: 'system', subtype: 'init', cwd: process.cwd(), session_id: 'fake-session',
        tools: [], mcp_servers: [], model: argValue('--model'), permissionMode: 'dontAsk', apiKeySource: 'none' };
      process.stdout.write(`${JSON.stringify(init)}\n${notLoggedInAssistant()}\n${notLoggedInEnvelope()}\n`);
    } else {
      process.stdout.write(notLoggedInEnvelope());
    }
    process.exitCode = 1;
    return;
  }

  if (mode === 'hang') {
    const grand = spawn(process.execPath, ['-e', `setTimeout(()=>{}, ${MAX_LIFE_MS})`], { stdio: 'ignore', windowsHide: true });
    if (env.FAKE_CLAUDE_PIDFILE) fs.writeFileSync(env.FAKE_CLAUDE_PIDFILE, `${process.pid}\n${grand.pid}\n`);
    hangForever();
    return;
  }

  if (env.FAKE_CLAUDE_HOLD_FILE) await waitForFile(env.FAKE_CLAUDE_HOLD_FILE);
  if (env.FAKE_CLAUDE_DELAY_MS) await sleep(Number(env.FAKE_CLAUDE_DELAY_MS));
  const keyFailure = keyError();
  if (keyFailure) {
    emitKeyError(keyFailure, { streaming, init: { type: 'system', subtype: 'init', cwd: process.cwd(), session_id: 'fake-session',
      tools: [], mcp_servers: [], model: argValue('--model'), permissionMode: 'dontAsk', apiKeySource: 'ANTHROPIC_API_KEY' } });
    return;
  }

  const isRetry = prompt.includes(RETRY_MARKER);
  const useStructured = argv.includes('--json-schema');
  let good;
  let wrongIds;
  let emptyFirst = null;
  let blankFirst = null;
  let sameLangAltered = null;
  let tooLong = null;
  let longEdge = null;
  let longCompose = null;
  if (glossaryReq) {
    const speakers = parseInput(prompt).speakers;
    good = { entries: speakers.map((s) => ({ source: s, target: `名${String(s).replace(/[（）()]/g, '')}` })) };
    wrongIds = { entries: good.entries.slice(1) };
  } else if (imageTextReq) {
    const items = parseInput(prompt).items;
    good = { items: items.map((it) => [it.id, `譯:${it.text}`]) };
    wrongIds = { items: items.map((it) => [it.id + 1000, 'x']) };
  } else if (webpageReq) {
    const items = parseInput(prompt).items;
    good = { items: items.map((it) => ({ id: it.id, text: `譯:${it.text}` })) };
    wrongIds = { items: items.map((it, i) => ({ id: `${it.id}-x${i}`, text: 'x' })) };
    emptyFirst = { items: good.items.map((it, i) => (i === 0 ? { id: it.id, text: '' } : it)) };
    blankFirst = { items: good.items.map((it, i) => (i === 0 ? { id: it.id, text: ' \n\t ' } : it)) };
  } else if (writeReq) {
    const text = parseInput(prompt).text;
    good = { text: `寫:${text}` };
    wrongIds = { text: `寫:${text}`, note: 'x' };
    emptyFirst = { text: '' };
    blankFirst = { text: ' \n\t\u3000 ' };
    const { MAX_OUTPUT_CHARS } = require('../write');
    tooLong = { text: 'L'.repeat(MAX_OUTPUT_CHARS + 1) };
    longEdge = { text: 'E'.repeat(MAX_OUTPUT_CHARS) };
    longCompose = { text: 'C'.repeat(Number(env.FAKE_CLAUDE_WRITE_CHARS || 2000)) };
  } else if (inputReq) {
    const text = parseInput(prompt).text;
    good = { translation: `譯:${text}`, sameLang: false };
    wrongIds = { translation: `譯:${text}` };
    sameLangAltered = { translation: `${text}。`, sameLang: true };
    const { LENGTH_RATIO, LENGTH_SLACK } = require('../input');
    const limit = text.length * LENGTH_RATIO + LENGTH_SLACK;
    tooLong = { translation: 'L'.repeat(limit + 1), sameLang: false };
    longEdge = { translation: 'E'.repeat(limit), sameLang: false };
  } else if (selectionReq) {
    const text = parseInput(prompt).text;
    good = /\s/.test(text)
      ? { kind: 'text', translation: `譯:${text}` }
      : { kind: 'word', translation: `譯:${text}`, reading: `讀:${text}`, senses: [{ pos: '名詞', meaning: `義:${text}` }] };
    wrongIds = { kind: 'word', translation: 'x', reading: '', senses: [1, 2, 3, 4].map((n) => ({ pos: `p${n}`, meaning: `m${n}` })) };
  } else {
    const cues = parseCues(prompt);
    const hasGlossary = /\n<glossary>\r?\n/.test(prompt);
    good = { cues: cues.map((c) => ({ id: c.id, text: hasGlossary ? translateKeepingLabels(c.text) : `譯:${c.text}` })) };
    wrongIds = { cues: cues.map((c, i) => ({ id: `${c.id}-x${i}`, text: 'x' })) };
  }

  const writeLine = async (s) => {
    const buf = Buffer.from(`${s}\n`, 'utf8');
    if (env.FAKE_CLAUDE_SPLIT_UTF8 === '1') {
      const at = buf.findIndex((b) => b >= 0xc0);
      if (at !== -1) {
        process.stdout.write(buf.subarray(0, at + 1));
        await sleep(40);
        process.stdout.write(buf.subarray(at + 1));
        await sleep(5);
        return;
      }
    }
    process.stdout.write(buf);
  };
  const poolInit = pooled ? (env.FAKE_CLAUDE_POOL_INIT || '{}') : '{}';
  const streamInit = () => (poolInit === 'none' ? Promise.resolve() : writeLine(JSON.stringify({
    type: 'system', subtype: 'init', cwd: process.cwd(), session_id: 'fake-session',
    tools: [], mcp_servers: [], model: argValue('--model'), permissionMode: 'dontAsk',
    ...JSON.parse(poolInit),
  })));
  const delta = (d) => JSON.stringify({ type: 'stream_event', event: { type: 'content_block_delta', index: 0, delta: d } });
  const emitEnvelope = async (fields) => {
    if (!streaming) { process.stdout.write(envelope(fields)); return; }
    await streamInit();
    if (env.FAKE_CLAUDE_START_HOLD_FILE) await waitForFile(env.FAKE_CLAUDE_START_HOLD_FILE);
    if (typeof fields.result === 'string') {
      await writeLine(JSON.stringify({ type: 'stream_event', event: { type: 'message_start', message: { role: 'assistant', content: [] } } }));
      await writeLine(delta({ type: 'thinking_delta', thinking: '想一下（應被忽略）' }));
      const size = Math.max(1, Number(env.FAKE_CLAUDE_DELTA_CHARS || 6));
      const parts = [];
      for (const ch = [...fields.result]; ch.length;) parts.push(ch.splice(0, size).join(''));
      const holdAt = Math.ceil(parts.length / 2);
      for (let i = 0; i < parts.length; i++) {
        if (i === holdAt && env.FAKE_CLAUDE_STREAM_HOLD_FILE) {
          await waitForFile(isRetry ? `${env.FAKE_CLAUDE_STREAM_HOLD_FILE}.retry` : env.FAKE_CLAUDE_STREAM_HOLD_FILE);
        }
        await writeLine(delta({ type: 'text_delta', text: parts[i] }));
      }
    }
    await writeLine(envelope(fields));
  };
  const emitRaw = async (text) => {
    if (streaming) await streamInit();
    process.stdout.write(text);
  };
  const respondData = (data) => (useStructured
    ? emitEnvelope({ structured_output: data })
    : emitEnvelope({ result: JSON.stringify(data) }));

  switch (mode) {
    case 'ok': await respondData(good); break;
    case 'bad-once': if (isRetry) await respondData(good); else await emitEnvelope({ result: '這不是 JSON {' }); break;
    case 'bad-always': await emitEnvelope({ result: '還是不是 JSON' }); break;
    case 'bad-text-once': if (isRetry) await respondData(good); else await emitEnvelope({ result: env.FAKE_CLAUDE_BAD_TEXT || 'QZBADOUT x' }); break;
    case 'bad-text-always': await emitEnvelope({ result: env.FAKE_CLAUDE_BAD_TEXT || 'QZBADOUT x' }); break;
    case 'schema-once': await respondData(isRetry ? good : wrongIds); break;
    case 'schema-always': await respondData(wrongIds); break;
    case 'schema-text-once': await respondData(isRetry || !selectionReq ? good : { kind: 'text', translation: `舊:${good.translation}`, reading: 'x' }); break;
    case 'empty-once': await respondData(isRetry || !emptyFirst ? good : emptyFirst); break;
    case 'blank-once': await respondData(isRetry || !blankFirst ? good : blankFirst); break;
    case 'empty-always': await respondData(emptyFirst || good); break;
    case 'same-lang': await respondData(sameLangAltered || good); break;
    case 'too-long-once': await respondData(isRetry || !tooLong ? good : tooLong); break;
    case 'too-long-always': await respondData(tooLong || good); break;
    case 'long-edge': await respondData(longEdge || good); break;
    case 'long-compose': await respondData(longCompose || good); break;
    case 'fence': await emitEnvelope({ result: '```json\n' + JSON.stringify(good) + '\n```' }); break;
    case 'ok-then-exit': await respondData(good); process.exit(2); break;
    case 'ok-then-linger': await respondData(good); await sleep(Number(env.FAKE_CLAUDE_LINGER_MS || 3000)); process.exit(0); break;
    case 'exit-error': process.stderr.write('fake: something broke\n'); process.exit(2); break;
    case 'is-error': await emitEnvelope({ is_error: true, subtype: 'error_during_execution', result: env.FAKE_CLAUDE_ERROR_TEXT || 'fake failure' }); break;
    case 'bad-envelope': await emitRaw('not an envelope at all'); break;
    case 'leak-stderr': process.stderr.write(`${firstInputText(prompt)} fake stderr\n`); process.exit(2); break;
    case 'leak-result': await emitEnvelope({ is_error: true, subtype: 'error_during_execution', result: `${firstInputText(prompt)} fake failure` }); break;
    case 'leak-json': await emitEnvelope({ result: `${firstInputText(prompt)} 不是 JSON` }); break;
    case 'leak-envelope': await emitRaw(`${firstInputText(prompt)} not an envelope`); break;
    case 'huge': {
      if (streaming) await streamInit();
      const block = 'x'.repeat(1024 * 1024);
      for (let i = 0; i < 12; i++) process.stdout.write(block);
      hangForever();
      break;
    }
    default: process.stderr.write(`unknown mode ${mode}\n`); process.exit(9);
  }
}

// ---------------------------------------------------------------------------
function stdinLines() {
  let buf = '';
  const lines = [];
  let waiter = null;
  let ended = false;
  let markEnded;
  const endedP = new Promise((r) => { markEnded = r; });
  const flush = () => {
    if (waiter && (lines.length || ended)) {
      const w = waiter;
      waiter = null;
      w(lines.length ? lines.shift() : null);
    }
  };
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', (c) => {
    buf += c;
    let i;
    while ((i = buf.indexOf('\n')) !== -1) { lines.push(buf.slice(0, i)); buf = buf.slice(i + 1); }
    flush();
  });
  const onEnd = () => {
    if (ended) return;
    if (buf) { lines.push(buf); buf = ''; }
    ended = true;
    flush();
    markEnded();
  };
  process.stdin.on('end', onEnd);
  process.stdin.on('error', onEnd);
  return { next: () => new Promise((r) => { waiter = r; flush(); }), ended: endedP };
}

async function imageMain() {
  const reader = stdinLines();
  const stdinEnded = reader.ended;
  setTimeout(() => process.exit(3), MAX_LIFE_MS).unref();

  const line = (await reader.next()) ?? '';
  let msg = null;
  try { msg = JSON.parse(line); } catch { msg = null; }
  const content = msg && msg.type === 'user' && msg.message && Array.isArray(msg.message.content) ? msg.message.content : [];
  const img = content.find((c) => c && c.type === 'image');
  const txt = content.find((c) => c && c.type === 'text');
  if (!img && txt && content.every((c) => c && c.type === 'text')) { await residentMain(reader, line); return; }
  if (!img || !img.source || img.source.type !== 'base64' || typeof img.source.data !== 'string' || !txt) {
    logLaunch({ kind: 'json', task: 'image', bad: true });
    process.stderr.write('fake: bad image input\n');
    process.exit(5);
  }
  const bytes = Buffer.from(img.source.data, 'base64');
  const prompt = String(txt.text);
  const mode = env.FAKE_CLAUDE_MODE || 'ok';
  const isRetry = prompt.includes(RETRY_MARKER);
  logLaunch({
    kind: 'json', task: 'image', mode, prompt, retry: isRetry, mediaType: img.source.media_type,
    imageBytes: bytes.length, imageSha: require('node:crypto').createHash('sha256').update(bytes).digest('hex').slice(0, 16),
    contentTypes: content.map((c) => c && c.type),
    thinkingTokens: env.MAX_THINKING_TOKENS === undefined ? null : env.MAX_THINKING_TOKENS,
    ...(notLoggedIn() ? { auth: 'not-logged-in' } : {}),
  });

  const out = (s) => process.stdout.write(`${s}\n`);
  const initBase = {
    type: 'system', subtype: 'init', cwd: process.cwd(), session_id: 'fake-session',
    tools: [], mcp_servers: [], model: argValue('--model'), permissionMode: 'dontAsk',
  };
  if (notLoggedIn()) {
    out(JSON.stringify(initBase));
    if (env.FAKE_CLAUDE_DELAY_MS) await sleep(Number(env.FAKE_CLAUDE_DELAY_MS));
    out(notLoggedInAssistant());
    out(notLoggedInEnvelope());
    process.exit(1);
  }
  const initSpec = env.FAKE_CLAUDE_IMAGE_INIT || '{}';
  if (initSpec === 'bad-after-good') {
    out(JSON.stringify(initBase));
    out(JSON.stringify({ ...initBase, tools: ['Read'] }));
  } else if (initSpec !== 'none') {
    out(JSON.stringify({ ...initBase, ...JSON.parse(initSpec) }));
  }

  if (mode === 'hang') {
    const grand = spawn(process.execPath, ['-e', `setTimeout(()=>{}, ${MAX_LIFE_MS})`], { stdio: 'ignore', windowsHide: true });
    if (env.FAKE_CLAUDE_PIDFILE) fs.writeFileSync(env.FAKE_CLAUDE_PIDFILE, `${process.pid}\n${grand.pid}\n`);
    hangForever();
    return;
  }
  if (env.FAKE_CLAUDE_HOLD_FILE) await waitForFile(env.FAKE_CLAUDE_HOLD_FILE);
  if (env.FAKE_CLAUDE_DELAY_MS) await sleep(Number(env.FAKE_CLAUDE_DELAY_MS));
  const keyFailure = keyError();
  if (keyFailure) {
    emitKeyError(keyFailure, { streaming: true });
    await stdinEnded;
    process.exit(1);
  }

  const w = Number((prompt.match(/width=(\d+)/) || [])[1] || 100);
  const h = Number((prompt.match(/height=(\d+)/) || [])[1] || 100);
  const mangaN = (prompt.match(/regions=(\d+)/) || [])[1];
  const bad = env.FAKE_CLAUDE_BAD_TEXT || 'QZBADOUT';
  let good;
  let wrong;
  if (mangaN !== undefined) {
    const n = Number(mangaN);
    good = env.FAKE_CLAUDE_MANGA_OUTPUT ? JSON.parse(env.FAKE_CLAUDE_MANGA_OUTPUT)
      : { items: Array.from({ length: n }, (_, i) => [i + 1, `原${i + 1}`, `譯${i + 1}`, 'say']), unboxed: 0 };
    wrong = { items: [[n + 100, '原文', bad, 'say']], unboxed: 0 };
  } else {
    good = { blocks: env.FAKE_CLAUDE_IMAGE_BLOCKS ? JSON.parse(env.FAKE_CLAUDE_IMAGE_BLOCKS)
      : [{ box: [0, 0, Math.min(w, 10), Math.min(h, 10)], dir: 'h', src: '原文', dst: '譯文' }] };
    wrong = { blocks: [{ box: [0, 0, w + 50, h], dir: 'h', src: '原文', dst: bad }] };
  }
  const result = (fields) => envelope(fields);

  let exitCode = 0;
  switch (mode) {
    case 'ok': out(result({ result: JSON.stringify(good) })); break;
    case 'bad-once': out(result({ result: isRetry ? JSON.stringify(good) : `${env.FAKE_CLAUDE_BAD_TEXT || 'QZBADOUT'} 不是 JSON` })); break;
    case 'schema-once': out(result({ result: JSON.stringify(isRetry ? good : wrong) })); break;
    case 'schema-always': out(result({ result: JSON.stringify(wrong) })); break;
    case 'is-error': out(result({ is_error: true, subtype: 'error_during_execution', result: env.FAKE_CLAUDE_ERROR_TEXT || 'fake failure' })); break;
    case 'ok-then-exit': out(result({ result: JSON.stringify(good) })); exitCode = 2; break;
    case 'exit-error': process.stderr.write('fake: something broke\n'); process.exit(2); break;
    case 'leak-stderr': process.stderr.write(`${good.blocks ? good.blocks[0] && good.blocks[0].src : good.items[0] && good.items[0][1]} fake stderr\n`); process.exit(2); break;
    case 'no-newline': process.stdout.write(result({ result: JSON.stringify(good) })); process.exit(0); break;
    default: process.stderr.write(`unknown mode ${mode}\n`); process.exit(9);
  }
  await stdinEnded;
  logLaunch({ kind: 'image-eof' });
  process.exit(exitCode);
}

// ---------------------------------------------------------------------------
async function residentMain(reader, firstLine) {
  const thinkingTokens = env.MAX_THINKING_TOKENS === undefined ? null : env.MAX_THINKING_TOKENS;
  const initSpec = env.FAKE_CLAUDE_LIVE_INIT || 'once';
  logLaunch({ kind: 'live', mode: initSpec, thinkingTokens });
  const out = (s) => process.stdout.write(`${s}\n`);
  const initBase = {
    type: 'system', subtype: 'init', cwd: process.cwd(), session_id: 'fake-session',
    tools: [], mcp_servers: [], model: argValue('--model'), permissionMode: 'dontAsk',
  };
  let n = 0;
  for (let line = firstLine; line !== null; line = await reader.next()) {
    if (!line.trim()) continue;
    n += 1;
    let msg = null;
    try { msg = JSON.parse(line); } catch { msg = null; }
    const content = msg && msg.message && Array.isArray(msg.message.content) ? msg.message.content : [];
    const prompt = content.filter((c) => c && c.type === 'text').map((c) => String(c.text)).join('\n');
    const input = parseInput(prompt);
    const text = typeof input.text === 'string' ? input.text : '';
    const lang = (prompt.match(/targetLang = ([A-Za-z-]+)/) || [])[1] || null;
    logLaunch({ kind: 'live-turn', n, text, recent: Array.isArray(input.recent) ? input.recent.length : 0, targetLang: lang });
    if (notLoggedIn()) {
      out(JSON.stringify(initBase));
      out(notLoggedInAssistant());
      out(notLoggedInEnvelope());
      process.exit(1);
    }

    if (initSpec === 'per-turn' || (n === 1 && initSpec === 'once')) out(JSON.stringify(initBase));
    else if (n === 1 && initSpec === 'bad-second') out(JSON.stringify(initBase));
    else if (n === 2 && initSpec === 'bad-second') out(JSON.stringify({ ...initBase, tools: ['Read'] }));
    else if (n === 1 && initSpec.startsWith('{')) out(JSON.stringify({ ...initBase, ...JSON.parse(initSpec) }));

    if (text.includes('QZHANG')) {
      const grand = spawn(process.execPath, ['-e', `setTimeout(()=>{}, ${MAX_LIFE_MS})`], { stdio: 'ignore', windowsHide: true });
      if (env.FAKE_CLAUDE_PIDFILE) fs.writeFileSync(env.FAKE_CLAUDE_PIDFILE, `${process.pid}\n${grand.pid}\n`);
      hangForever();
      return;
    }
    if (text.includes('QZCRASH')) { process.stderr.write('fake: crashed\n'); process.exit(1); }
    if (env.FAKE_CLAUDE_LIVE_HOLD_FILE) await waitForFile(env.FAKE_CLAUDE_LIVE_HOLD_FILE);
    if (env.FAKE_CLAUDE_DELAY_MS) await sleep(Number(env.FAKE_CLAUDE_DELAY_MS));
    const keyFailure = keyError();
    if (keyFailure) {
      emitKeyError(keyFailure, { streaming: true });
      continue;
    }
    let result;
    if (text.includes('QZBADJSON')) result = `${text} 不是 JSON`;
    else if (text.includes('QZSCHEMA')) result = JSON.stringify({ dst: `譯:${text}`, note: text });
    else if (text.includes('QZSKIPTL')) result = JSON.stringify({ dst: '', skip: true, reason: 'target-lang' });
    else if (text.includes('QZSKIP')) result = JSON.stringify({ dst: '', skip: true });
    else result = JSON.stringify({ dst: `譯:${text}` });
    out(JSON.stringify({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: result }] } }));
    const tokens = Number(env.FAKE_CLAUDE_LIVE_TOKENS || 10) + Number(env.FAKE_CLAUDE_LIVE_TOKENS_STEP || 0) * (n - 1);
    out(envelope({ result, num_turns: n, total_cost_usd: Number(env.FAKE_CLAUDE_COST || 0) * n, usage: { input_tokens: tokens, output_tokens: 5 } }));
  }
  logLaunch({ kind: 'live-eof' });
  process.exit(0);
}

main();
