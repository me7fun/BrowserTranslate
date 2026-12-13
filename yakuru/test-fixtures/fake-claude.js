'use strict';
// 測試用假 claude。行為由環境變數控制：
//   FAKE_CLAUDE_LOG          每次被啟動就在此檔加一行 JSON（pid、argv、stdin 開頭）
//   FAKE_CLAUDE_VERSION      --version 的輸出（預設 0.0.0-fake）
//   FAKE_CLAUDE_VERSION_FILE 若存在此檔，--version 改輸出檔案內容（測版本變更）
//   FAKE_CLAUDE_VERSION_FAIL =1 時 --version 以結束碼 1 失敗
//   FAKE_CLAUDE_INIT         stream-json 模式（隔離自檢，沒有 --include-partial-messages）：JSON 覆寫 init 欄位；
//                            'none' 永不輸出 init；'exit' 直接結束
//   stream-json＋--include-partial-messages（runClaudeJsonStream 的翻譯請求）：讀 stdin、模式與 json 相同，
//                            輸出改成逐行串流（見 main 裡 emitEnvelope 的說明）；啟動紀錄 kind 仍是 'json'，另記 stream:true。
//                            額外模式：schema-text-once（反白：第一次 kind:"text" 但多帶 reading，重試時正常）、
//                            ok-then-exit（正常外殼之後以結束碼 2 結束）、ok-then-linger（正常外殼之後等 FAKE_CLAUDE_LINGER_MS 才結束）
//   --input-format stream-json＋--include-partial-messages（預熱池的網頁翻譯，runClaudeJsonFast 帶 pool；
//                            啟動自檢的預熱池模式也是這一組）：一啟動就記 { kind:'pool-spawn', at }，等 stdin 結束後
//                            從第一行 user 訊息取出文字區塊當提示，之後和 stream-json＋--include-partial-messages 完全相同
//                           （啟動紀錄另記 pooled:true）。訊息裡沒有 <input> 的是預熱池模式的啟動自檢：
//                            記 { kind:'pool-check' }、印 init 後掛著（和文字輸入的隔離自檢一樣等著被殺）。
//   FAKE_CLAUDE_POOL_INIT    只影響上一行那種行程：JSON 覆寫 init 欄位（例如 {"tools":["Read"]}）；'none'＝不印 init
//   FAKE_CLAUDE_POOL_EXIT_MS 只影響上一行那種行程：閒置（還沒收到訊息）這麼多毫秒就自己以 0 結束
//   FAKE_CLAUDE_MODE         json 模式：ok｜bad-once｜bad-always｜schema-once｜schema-always｜fence｜
//                            exit-error｜is-error｜bad-envelope｜huge｜hang｜
//                            leak-stderr｜leak-result｜leak-json｜leak-envelope（見下方「外流測試」）｜
//                            bad-text-once（第一次 result 是 FAKE_CLAUDE_BAD_TEXT 這段非 JSON 文字，重試時正常）｜
//                            bad-text-always（每次 result 都是 FAKE_CLAUDE_BAD_TEXT）
//   FAKE_CLAUDE_BAD_TEXT     bad-text-once 第一次回、bad-text-always 每次回的文字（預設 'QZBADOUT x'）
//   FAKE_CLAUDE_DELAY_MS     回覆前先等多久
//   FAKE_CLAUDE_HOLD_FILE    回覆前等這個檔案出現（測排隊用）
//   FAKE_CLAUDE_PIDFILE      hang 模式把孫行程 pid 寫到這裡
//   FAKE_CLAUDE_GLOSSARY_MODE      對照表請求（<input> 的 JSON 有 speakers、沒有 cues）專用的 json 模式，
//                                  值同 FAKE_CLAUDE_MODE；沒設時沿用 FAKE_CLAUDE_MODE
//   FAKE_CLAUDE_GLOSSARY_MODE_FILE 若存在此檔，對照表請求改用檔案內容當模式（同一個伺服器中途切換用）
// 對照表請求的正常輸出：每個名字一筆，target = 「名」＋名字（去掉括號）。
// 字幕請求的使用者訊息帶 <glossary> 區塊時，行首的括號標記保留括號、內容故意寫成「模:原名」
// （讓測試看得出伺服器有照表換掉）；沒有 <glossary> 時行為與以前完全相同。
// 網頁翻譯請求（<input> 的 JSON 有 items 陣列、沒有 cues／speakers）：正常輸出每段 text = 「譯:」＋原文，
// id 原樣；schema 模式的錯誤輸出改 id。
//   網頁專用模式（其他請求照 ok 回）：empty-once／blank-once＝第一次把第一段譯文換成空字串／只有空白，
//   重試時正常；empty-always＝每次都把第一段譯文換成空字串。
// 反白翻譯請求（<input> 的 JSON 有字串 text、沒有 items／cues／speakers）：text 沒有空白 → 回
//   {kind:"word", translation:"譯:"+text, reading:"讀:"+text, senses:[{pos:"名詞", meaning:"義:"+text}]}；
//   有空白 → {kind:"text", translation:"譯:"+text}。schema 模式的錯誤輸出是 senses 4 項的 word。
//   啟動紀錄另記 task:"selection" 與子行程看到的 MAX_THINKING_TOKENS（thinkingTokens，沒有時 null）。
// 輸入框翻譯請求（<input> 的形狀與反白相同，靠使用者訊息第一行的「使用者在網頁輸入框」分辨；只看第一行，
//   text 裡出現這幾個字也不會被誤認）：正常輸出 {translation:"譯:"+text, sameLang:false}；
//   schema 模式的錯誤輸出缺 sameLang。啟動紀錄另記 task:"input" 與 thinkingTokens。
//   輸入框專用模式（其他請求照 ok 回）：same-lang＝回 sameLang:true 但 translation 被改過（原文＋「。」）；
//   too-long-once／too-long-always＝譯文長度剛好超過「原文 × LENGTH_RATIO + LENGTH_SLACK」（第一次／每次；常數引用 input.js）；
//   long-edge＝譯文長度剛好等於這個上限（上限本身合法）。
// 寫作輔助請求（<input> 也有字串 text，靠使用者訊息第一行的「使用者在寫作輔助面板」分辨；只看第一行）：
//   正常輸出 {text:"寫:"+text}；schema 模式的錯誤輸出多一個欄位。啟動紀錄另記 task:"write" 與 thinkingTokens。
//   沿用的模式：empty-once／blank-once／empty-always（text 是空字串／只有空白）、too-long-once／too-long-always
//  （text 長度 = MAX_OUTPUT_CHARS + 1，常數引用 write.js）、long-edge（剛好等於 MAX_OUTPUT_CHARS）。
//   寫作專用模式（其他請求照 ok 回）：long-compose＝回 FAKE_CLAUDE_WRITE_CHARS 個字（預設 2000）的長文。
// 外流測試（任何請求都適用）：把輸入的第一段文字（items／cues／speakers 的第一筆；反白請求是 text＋context；
//   寫作請求是 text＋reference）放在輸出最前面——
//   leak-stderr：寫到 stderr 後以結束碼 2 結束；leak-result：is_error 外殼的 result；
//   leak-json：result 是以它開頭的非 JSON（兩次都是）；leak-envelope：stdout 直接輸出、不是外殼。
// 所有「掛著」的情況最多活 60 秒，避免測試失敗時留下行程。
// 登入狀態（plans/yakuru-claude-onboarding.md 步驟 0 的實測形狀）：
//   FAKE_CLAUDE_AUTH       ok（預設）｜not-logged-in｜unknown（auth status 印看不懂的文字、結束碼 1）｜hang（auth status 不回）
//   FAKE_CLAUDE_AUTH_FILE  若存在此檔，改用檔案內容（不重啟伺服器就能切換：寫 not-logged-in 或 ok；Edge 驗收也用它）
//   FAKE_CLAUDE_AUTH_LOG   每次 `auth status` 就在此檔加一行 {kind:'auth', state}（不寫進 FAKE_CLAUDE_LOG：既有測試的啟動計數不受影響）
//   not-logged-in 時：`auth status` → {"loggedIn":false,...}、結束碼 1；翻譯請求（json、stream-json、預熱池、圖片、直播）照常記
//   啟動紀錄（多 auth:'not-logged-in'），串流的先印正常 init，再印 assistant（error:"authentication_failed"）與結果行
//  （is_error:true、subtype:"success"、result:"Not logged in · Please run /login"、api_error_status:null），以結束碼 1 結束。
//   隔離自檢（只讀 init）照常通過——真的 claude 也是。FAKE_CLAUDE_DELAY_MS 在回「沒登入」之前也照等（測號碼牌取件那條路）。

const fs = require('node:fs');
const { spawn } = require('node:child_process');

const MAX_LIFE_MS = Number(process.env.FAKE_CLAUDE_MAX_LIFE_MS || 60000);
const RETRY_MARKER = '【上一次的回覆無法使用】';
const argv = process.argv.slice(2);
const env = process.env;

function logLaunch(extra) {
  if (!env.FAKE_CLAUDE_LOG) return;
  fs.appendFileSync(env.FAKE_CLAUDE_LOG, JSON.stringify({ pid: process.pid, argv, ...extra }) + '\n');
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
    result: '', session_id: 'fake-session', total_cost_usd: 0,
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

// 預熱池的 stdin：第一行是一則 user 訊息，content＝[{type:'text', text}]；取出文字（不是這個形狀就回空字串）
function pooledPrompt(raw) {
  const line = String(raw).split('\n')[0];
  try {
    const msg = JSON.parse(line);
    const content = msg && msg.type === 'user' && msg.message && msg.message.content;
    if (Array.isArray(content)) return content.filter((c) => c && c.type === 'text').map((c) => String(c.text)).join('\n');
  } catch { /* 不是 JSON */ }
  return '';
}

function isWebpageRequest(prompt) {
  const input = parseInput(prompt);
  return Array.isArray(input.items) && !('cues' in input) && !('speakers' in input);
}

function isSelectionRequest(prompt) {
  const input = parseInput(prompt);
  return typeof input.text === 'string' && !('items' in input) && !('cues' in input) && !('speakers' in input);
}

// 輸入框請求：<input> 形狀同反白（有字串 text），使用者訊息第一行（固定的指示文字）提到輸入框
function isInputRequest(prompt) {
  return isSelectionRequest(prompt) && prompt.split('\n')[0].includes('使用者在網頁輸入框');
}

// 寫作請求：<input> 也有字串 text，使用者訊息第一行（固定的指示文字）提到寫作輔助面板
function isWriteRequest(prompt) {
  return isSelectionRequest(prompt) && prompt.split('\n')[0].includes('使用者在寫作輔助面板');
}

// 外流測試用：輸入的第一段文字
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

function glossaryMode() {
  if (env.FAKE_CLAUDE_GLOSSARY_MODE_FILE && fs.existsSync(env.FAKE_CLAUDE_GLOSSARY_MODE_FILE)) {
    return fs.readFileSync(env.FAKE_CLAUDE_GLOSSARY_MODE_FILE, 'utf8').trim();
  }
  return env.FAKE_CLAUDE_GLOSSARY_MODE || env.FAKE_CLAUDE_MODE || 'ok';
}

// 帶 <glossary> 的字幕請求：行首成對括號保留、內容改成「模:原名」，其他文字加「譯:」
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
const notLoggedIn = () => authMode() === 'not-logged-in';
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
  if (env.FAKE_CLAUDE_AUTH_LOG) fs.appendFileSync(env.FAKE_CLAUDE_AUTH_LOG, JSON.stringify({ kind: 'auth', state: mode, at: Date.now() }) + '\n');
  if (mode === 'hang') { hangForever(); return; }
  if (mode === 'unknown') { process.stdout.write('error: unknown command auth\n'); process.exit(1); }
  const loggedIn = mode !== 'not-logged-in';
  process.stdout.write(JSON.stringify({ loggedIn, authMethod: loggedIn ? 'claude.ai' : 'none', apiProvider: 'firstParty' }, null, 2) + '\n');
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

  // 帶 --input-format stream-json＋--include-partial-messages 的是預熱池的網頁翻譯（runClaudeJsonFast 帶 pool）
  const pooled = argValue('--input-format') === 'stream-json' && argv.includes('--include-partial-messages');
  // 其他帶 --input-format stream-json 的是圖片翻譯（runClaudeImageJson）／直播，要在隔離自檢的分支之前分出去
  if (argValue('--input-format') === 'stream-json' && !pooled) { await imageMain(); return; }
  let idleExit = null;
  if (pooled) {
    logLaunch({ kind: 'pool-spawn', at: Date.now() });
    setTimeout(() => process.exit(3), MAX_LIFE_MS).unref();
    if (env.FAKE_CLAUDE_POOL_EXIT_MS) idleExit = setTimeout(() => process.exit(0), Number(env.FAKE_CLAUDE_POOL_EXIT_MS));
    process.stdin.once('data', () => clearTimeout(idleExit));
  }

  const format = argValue('--output-format');
  // 帶 --include-partial-messages 的 stream-json 是翻譯請求（runClaudeJsonStream），走下面和 json 相同的模式
  const streaming = format === 'stream-json' && argv.includes('--include-partial-messages');

  if (format === 'stream-json' && !streaming) {
    logLaunch({ kind: 'stream-json' });
    const spec = env.FAKE_CLAUDE_INIT || '{}';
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

  // --output-format json
  const prompt = pooled ? pooledPrompt(await readStdin()) : await readStdin();
  // 預熱池模式的啟動自檢（訊息裡沒有 <input>）：記 { kind:'pool-check' }、印 init（照 FAKE_CLAUDE_POOL_INIT）後掛著
  if (pooled && !prompt.includes('<input>')) {
    logLaunch({ kind: 'pool-check' });
    const spec = env.FAKE_CLAUDE_POOL_INIT || '{}';
    if (spec !== 'none') {
      process.stdout.write(JSON.stringify({
        type: 'system', subtype: 'init', cwd: process.cwd(), session_id: 'fake-session',
        tools: [], mcp_servers: [], model: argValue('--model'), permissionMode: 'dontAsk', ...JSON.parse(spec),
      }) + '\n');
    }
    hangForever();
    return;
  }
  const glossaryReq = isGlossaryRequest(prompt);
  const mode = glossaryReq ? glossaryMode() : (env.FAKE_CLAUDE_MODE || 'ok');
  const webpageReq = !glossaryReq && isWebpageRequest(prompt);
  const writeReq = !glossaryReq && !webpageReq && isWriteRequest(prompt);
  const inputReq = !glossaryReq && !webpageReq && !writeReq && isInputRequest(prompt);
  const selectionReq = !glossaryReq && !webpageReq && !writeReq && !inputReq && isSelectionRequest(prompt);
  const thinkingTokens = env.MAX_THINKING_TOKENS === undefined ? null : env.MAX_THINKING_TOKENS;
  const selectionLog = selectionReq ? { task: 'selection', thinkingTokens } : {};
  const inputLog = inputReq ? { task: 'input', thinkingTokens } : {};
  const writeLog = writeReq ? { task: 'write', thinkingTokens } : {};
  logLaunch({ kind: 'json', ...(streaming ? { stream: true } : {}), ...(pooled ? { pooled: true } : {}), mode, prompt, retry: prompt.includes(RETRY_MARKER), ...(glossaryReq ? { task: 'glossary' } : {}), ...(webpageReq ? { task: 'webpage' } : {}), ...selectionLog, ...inputLog, ...writeLog, ...(notLoggedIn() ? { auth: 'not-logged-in' } : {}) });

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
    wrongIds = { entries: good.entries.slice(1) }; // 少一筆
  } else if (webpageReq) {
    const items = parseInput(prompt).items;
    good = { items: items.map((it) => ({ id: it.id, text: `譯:${it.text}` })) };
    wrongIds = { items: items.map((it, i) => ({ id: `${it.id}-x${i}`, text: 'x' })) };
    emptyFirst = { items: good.items.map((it, i) => (i === 0 ? { id: it.id, text: '' } : it)) };
    blankFirst = { items: good.items.map((it, i) => (i === 0 ? { id: it.id, text: ' \n\t ' } : it)) };
  } else if (writeReq) {
    const text = parseInput(prompt).text;
    good = { text: `寫:${text}` };
    wrongIds = { text: `寫:${text}`, note: 'x' }; // 多一個欄位
    emptyFirst = { text: '' };
    blankFirst = { text: ' \n\t\u3000 ' };
    const { MAX_OUTPUT_CHARS } = require('../write'); // 只有寫作請求才載入
    tooLong = { text: 'L'.repeat(MAX_OUTPUT_CHARS + 1) };
    longEdge = { text: 'E'.repeat(MAX_OUTPUT_CHARS) };
    longCompose = { text: 'C'.repeat(Number(env.FAKE_CLAUDE_WRITE_CHARS || 2000)) };
  } else if (inputReq) {
    const text = parseInput(prompt).text;
    good = { translation: `譯:${text}`, sameLang: false };
    wrongIds = { translation: `譯:${text}` }; // 缺 sameLang
    sameLangAltered = { translation: `${text}。`, sameLang: true };
    const { LENGTH_RATIO, LENGTH_SLACK } = require('../input'); // 只有輸入框請求才載入
    const limit = text.length * LENGTH_RATIO + LENGTH_SLACK;
    tooLong = { translation: 'L'.repeat(limit + 1), sameLang: false };
    longEdge = { translation: 'E'.repeat(limit), sameLang: false };
  } else if (selectionReq) {
    const text = parseInput(prompt).text;
    good = /\s/.test(text)
      ? { kind: 'text', translation: `譯:${text}` }
      : { kind: 'word', translation: `譯:${text}`, reading: `讀:${text}`, senses: [{ pos: '名詞', meaning: `義:${text}` }] };
    wrongIds = { kind: 'word', translation: 'x', reading: '', senses: [1, 2, 3, 4].map((n) => ({ pos: `p${n}`, meaning: `m${n}` })) }; // senses 超量
  } else {
    const cues = parseCues(prompt);
    const hasGlossary = /\n<glossary>\r?\n/.test(prompt);
    good = { cues: cues.map((c) => ({ id: c.id, text: hasGlossary ? translateKeepingLabels(c.text) : `譯:${c.text}` })) };
    wrongIds = { cues: cues.map((c, i) => ({ id: `${c.id}-x${i}`, text: 'x' })) };
  }

  // 串流（stream-json＋--include-partial-messages）：先一行 init、一行思考 delta（應被忽略），
  // 再把 result 文字切成數段 text_delta，最後一行 type:"result" 的外殼。每行都以 \n 結尾。
  // 非外殼的輸出（bad-envelope、leak-envelope、huge）照原樣寫出。
  //   FAKE_CLAUDE_STREAM_HOLD_FILE  送出約一半的 text_delta 後，等這個檔出現才送其餘（重試那次改等「檔名.retry」）
  //   FAKE_CLAUDE_DELTA_CHARS       每段 text_delta 的字數（預設 6）
  //   FAKE_CLAUDE_SPLIT_UTF8=1      每一行都從某個多位元組字元的中間切開、分兩次寫出（中間停 40 毫秒）
  const writeLine = async (s) => {
    const buf = Buffer.from(`${s}\n`, 'utf8');
    if (env.FAKE_CLAUDE_SPLIT_UTF8 === '1') {
      const at = buf.findIndex((b) => b >= 0xc0); // 多位元組字元的第一個位元組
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
    if (typeof fields.result === 'string') {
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
    // 反白專用：第一次是 kind:"text"（看得到半截）但多帶 reading → 不合格、重試；重試時正常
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
    // 成功外殼之後以結束碼 2 結束（結束碼優先：應判 CLAUDE_EXIT_ERROR）
    case 'ok-then-exit': await respondData(good); process.exit(2); break;
    // 成功外殼之後再等 FAKE_CLAUDE_LINGER_MS（預設 3000）毫秒才以 0 結束（測 runClaudeJsonFast 讀到結果行就結算、不等行程結束）
    case 'ok-then-linger': await respondData(good); await sleep(Number(env.FAKE_CLAUDE_LINGER_MS || 3000)); process.exit(0); break;
    case 'exit-error': process.stderr.write('fake: something broke\n'); process.exit(2); break;
    case 'is-error': await emitEnvelope({ is_error: true, subtype: 'error_during_execution', result: 'fake failure' }); break;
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
// 圖片翻譯（--input-format stream-json）：stdin 第一行是一則 user 訊息（content＝[image(base64), text]）。
// 讀完第一行就開始回（不等 stdin 結束）；印出 init 與結果行之後「等 stdin 被關掉」才結束，
// 關掉時在啟動紀錄加一行 { kind:'image-eof', pid }（測 claude.js 讀到結果行就關 stdin、等行程自己結束）。
// 啟動紀錄：{ kind:'json', task:'image', mode, prompt（文字區塊）, retry, mediaType, imageBytes,
//   imageSha（圖片位元組的 sha256 前 16 碼）, contentTypes, thinkingTokens }。
//   FAKE_CLAUDE_IMAGE_INIT   JSON 覆寫 init 欄位（例如 {"tools":["Read"]}）；'none'＝不印 init；
//                            'bad-after-good'＝先印合格的 init、再印一行 tools 不空的 init
//                           （和隔離自檢共用的 FAKE_CLAUDE_INIT 分開：那個會讓伺服器啟動自檢就不過）
//   FAKE_CLAUDE_IMAGE_BLOCKS 正常輸出的 blocks（JSON）；沒給時依文字區塊裡的 width=、height= 產生一塊
//   FAKE_CLAUDE_MODE         ok｜bad-once｜schema-once｜schema-always｜exit-error｜ok-then-exit｜is-error｜
//                            hang（印完 init 就掛著，含孫行程，pid 寫到 FAKE_CLAUDE_PIDFILE）｜
//                            no-newline（結果行沒有換行、印完就以 0 結束，不等 stdin）｜
//                            leak-stderr（把 FAKE_CLAUDE_IMAGE_BLOCKS 第一塊的 src 寫到 stderr 後以 2 結束）
//   FAKE_CLAUDE_HOLD_FILE／FAKE_CLAUDE_DELAY_MS 同其他模式（印 init 之後、結果之前等）
//   FAKE_CLAUDE_MANGA_OUTPUT 漫畫路線（文字區塊有 regions=N）的正常輸出（JSON，整個 {items, unboxed}）；沒給時每個編號一筆 say
// 錯誤的結構（schema-*）：第一塊的 box 超出圖片右邊界，dst 帶 FAKE_CLAUDE_BAD_TEXT（預設 QZBADOUT）；
//   漫畫路線是一筆不存在的編號（dst 帶 FAKE_CLAUDE_BAD_TEXT）。
// stdin 逐行讀取（保留每一行：常駐模式要一行一行讀下去）。next() 回下一行；stdin 結束且沒有剩下的行時回 null。
// 結尾沒有換行的最後一段在 stdin 結束時當成一行。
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
  // 只有文字區塊（沒有圖片）＝直播字幕的常駐行程（live-claude.js）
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

  const w = Number((prompt.match(/width=(\d+)/) || [])[1] || 100);
  const h = Number((prompt.match(/height=(\d+)/) || [])[1] || 100);
  // 漫畫路線（文字區塊有 regions=N）：正常輸出 {items, unboxed}——FAKE_CLAUDE_MANGA_OUTPUT（JSON，整個輸出）或預設每個編號一筆
  // [id, "原<id>", "譯<id>", "say"]；錯誤的結構（schema-*）是一筆不存在的編號（一筆合格的都沒有 → 走重試）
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
    case 'is-error': out(result({ is_error: true, subtype: 'error_during_execution', result: 'fake failure' })); break;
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
// 直播字幕的常駐行程（--input-format stream-json，每則 user 訊息只有文字區塊）：stdin 不關、一行一則，
// 每則回一行 type:"result"（之前先一行 assistant 訊息，應被忽略）；stdin 被關掉時記 { kind:'live-eof' } 並以 0 結束。
// 文字區塊裡 <input> 的 JSON 是 { text, recent? }；正常譯文 {"dst":"譯:"+text}。
// 啟動紀錄：{ kind:'live', mode, thinkingTokens }；每則：{ kind:'live-turn', n, text, recent（筆數）, targetLang }。
//   FAKE_CLAUDE_LIVE_INIT   once（預設：第一則訊息時印一次合格 init）｜per-turn（每則都印）｜none（不印）｜
//                           bad-second（第一則合格、第二則印 tools 不空的 init）｜JSON（覆寫欄位，只印一次）
//   FAKE_CLAUDE_LIVE_TOKENS 每則結果的 usage.input_tokens（預設 10）；FAKE_CLAUDE_LIVE_TOKENS_STEP：每多一則再加多少（模擬語境變大）
//   FAKE_CLAUDE_LIVE_HOLD_FILE 每則回覆前等這個檔出現
//   FAKE_CLAUDE_DELAY_MS    每則回覆前先等多久
// text 裡的標記：QZHANG＝不回（含孫行程，pid 寫到 FAKE_CLAUDE_PIDFILE）｜QZCRASH＝以結束碼 1 結束｜
//   QZBADJSON＝result 不是 JSON｜QZSCHEMA＝多一個欄位｜QZSKIP＝{"dst":"","skip":true}｜
//   QZSKIPTL＝{"dst":"","skip":true,"reason":"target-lang"}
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
    let result;
    if (text.includes('QZBADJSON')) result = `${text} 不是 JSON`;
    else if (text.includes('QZSCHEMA')) result = JSON.stringify({ dst: `譯:${text}`, note: text });
    else if (text.includes('QZSKIPTL')) result = JSON.stringify({ dst: '', skip: true, reason: 'target-lang' });
    else if (text.includes('QZSKIP')) result = JSON.stringify({ dst: '', skip: true });
    else result = JSON.stringify({ dst: `譯:${text}` });
    out(JSON.stringify({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: result }] } }));
    const tokens = Number(env.FAKE_CLAUDE_LIVE_TOKENS || 10) + Number(env.FAKE_CLAUDE_LIVE_TOKENS_STEP || 0) * (n - 1);
    out(envelope({ result, num_turns: n, usage: { input_tokens: tokens, output_tokens: 5 } }));
  }
  logLaunch({ kind: 'live-eof' });
  process.exit(0);
}

main();
