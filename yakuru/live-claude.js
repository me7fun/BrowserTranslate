'use strict';
// 直播字幕的常駐隔離 claude 翻譯行程。
//
// - 引數一律走 claude.buildArgs（完整 ISOLATION_FLAGS＋--input-format/--output-format stream-json＋--verbose，
//   不帶 --json-schema），環境 MAX_THINKING_TOKENS=0；不經 shell；不提供追加旗標的途徑。
// - 每個行程都驗 init：每一行 init 都用 claude.initProblem 檢查，不合格立刻殺樹；
//   這個行程還沒看過合格的 init 就出現結果行 → 同樣殺樹。兩種都回 ISOLATION_CHECK_FAILED。
// - 一次只有一句在途：寫入一句、等到它的結果行才寫下一句（translate() 內部串成一條鏈），結果依送入順序配對。
//   逾時、異常結束、被取代的行程一律標記作廢：之後它吐的任何一行都不理（晚到的結果不會配到下一句）。
// - 輪換：同一行程已翻 rotateSentences 句、單輪 usage.input_tokens ≥ rotateInputTokens（語境大小，不累加）、模型或目標語言改變、
//   閒置 idleMs、連續 maxFormatErrors 次格式錯 → 關 stdin 讓它自己結束（closeGraceMs 內沒結束就殺樹），
//   下一句開新行程，第一句附上最近 recentSize 句 { src, dst } 當銜接語境。reset()（換會話／停止）清掉語境並收掉行程。
// - 連續略過自救：連續 skipStreakLimit 句原文超過 skipStreakMinChars 字卻都回 skip → 重開行程且不帶語境（實測常駐語境會把它一路帶偏）。
//   預期內的略過（模型回 reason:"target-lang"、或 Whisper 偵測的原文語言就是目標語言）不計；兩次重開至少隔 skipStreakCooldownMs。
// - 暖機（warmup）：會話開始時先開好行程送一句 WARMUP_TEXT，第一句不用等 claude 啟動；不計句數、不進語境。
// - 格式不符不重試（不拖慢直播）：那一句標失敗、繼續下一句。錯誤訊息只用固定文字，不含模型輸出。
// - log 只印事件、模型、毫秒數、句數與 token 數；不印原文、譯文。

const { spawn } = require('node:child_process');
const { StringDecoder } = require('node:string_decoder');
const fs = require('node:fs');
const path = require('node:path');

const claude = require('./claude');
const { LANG_NAMES } = require('./subtitles');

const PROMPT_VERSION = 'live-v1';
const PROMPT_FILE = path.join(__dirname, 'prompts', `${PROMPT_VERSION}.md`);
const MAX_DST_CHARS = 2000;
const MAX_SRC_CHARS = 2000;
const WARMUP_TEXT = 'えー'; // 暖機那一句（單一語氣詞：照提示詞會回 skip）
const SKIP_REASONS = Object.freeze(['target-lang', 'noise']);

const DEFAULT_LIMITS = Object.freeze({
  maxSentenceMs: 15000,          // 單句上限（實際取 min(timeouts.live 秒, 這個)）
  idleMs: 3 * 60 * 1000,
  rotateSentences: 30,
  rotateInputTokens: 6000,       // 單輪 usage.input_tokens（＝這一輪的語境大小；實測每句約 +125、起點約 1100）
  maxFormatErrors: 3,
  skipStreakLimit: 3,            // 連續幾句「原文夠長卻被略過」就重開
  skipStreakMinChars: 4,         // 原文超過這麼多字才算
  skipStreakCooldownMs: 60000,   // 兩次自救重開之間至少隔這麼久

  recentSize: 3,
  closeGraceMs: 2000,
  maxLineBytes: 1024 * 1024,
});

const ERROR_MESSAGES = Object.freeze({
  SPAWN_ERROR: '無法啟動 claude',
  TIMEOUT: '直播字幕翻譯超過時限',
  CLAUDE_EXIT_ERROR: 'claude 執行失敗',
  CLAUDE_NOT_LOGGED_IN: claude.NOT_LOGGED_IN_MESSAGE, // 結果行是「沒登入」（claude.interpretEnvelope 判）
  CLAUDE_ENVELOPE_ERROR: 'claude 的輸出格式不正確',
  INVALID_MODEL_JSON: '模型回覆不是合法的 JSON',
  SCHEMA_MISMATCH: '模型回覆的格式不符合要求',
  ISOLATION_CHECK_FAILED: '隔離檢查不通過，已結束 claude 子程序',
  CANCELLED: '這句翻譯已取消',
  SHUTTING_DOWN: '伺服器正在關閉',
});

class LiveClaudeError extends Error {
  constructor(code) {
    super(ERROR_MESSAGES[code] || ERROR_MESSAGES.CLAUDE_EXIT_ERROR);
    this.name = 'LiveClaudeError';
    this.code = Object.prototype.hasOwnProperty.call(ERROR_MESSAGES, code) ? code : 'CLAUDE_EXIT_ERROR';
  }
}

let systemPromptCache = null;
function loadSystemPrompt() {
  if (systemPromptCache === null) systemPromptCache = fs.readFileSync(PROMPT_FILE, 'utf8');
  return systemPromptCache;
}

const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
// Whisper 的語言代碼（ja、zh…）和目標語言（zh-TW、en…）是不是同一種語言（只比主碼）
const sameLanguage = (src, target) => typeof src === 'string' && typeof target === 'string'
  && src.toLowerCase() === target.split('-')[0].toLowerCase();
const ts = () => new Date().toISOString();
const defaultLog = { info: (...a) => console.log(...a), warn: (...a) => console.warn(...a) };

// 模型輸出驗證：只能有 dst、skip；dst 字串、最多 MAX_DST_CHARS；skip 選填布林；沒略過時 dst 不可空白。
// 錯誤訊息只講欄位名與上限，不帶模型輸出。回傳正規化後的新物件。
// 略過時可以帶 reason（'target-lang'＝原文已是目標語言、'noise'＝沒有實質內容）；沒略過不可帶。
function validateLiveOutput(data) {
  if (!isPlainObject(data)) throw new Error('輸出必須是一個 JSON 物件');
  if (!Object.keys(data).every((k) => k === 'dst' || k === 'skip' || k === 'reason')) throw new Error('輸出只能有 dst、skip、reason 三個欄位');
  if (typeof data.dst !== 'string') throw new Error('dst 必須是字串');
  if (data.dst.length > MAX_DST_CHARS) throw new Error(`dst 超過 ${MAX_DST_CHARS} 字元上限`);
  if (data.skip !== undefined && typeof data.skip !== 'boolean') throw new Error('skip 必須是布林值');
  const skip = data.skip === true;
  if (!skip && data.dst.trim() === '') throw new Error('dst 不可為空白');
  if (data.reason !== undefined && (!skip || !SKIP_REASONS.includes(data.reason))) {
    throw new Error(`reason 只能在 skip 為 true 時出現，且必須是 ${SKIP_REASONS.join('、')} 其中之一`);
  }
  return skip ? { dst: '', skip, reason: data.reason === undefined ? null : data.reason } : { dst: data.dst, skip };
}

// 使用者訊息：固定指示＋<input> JSON（text 與選填的 recent）。< 一律跳脫成 <，內容沒辦法提早結束 <input>。
function buildLivePrompt({ text, targetLang, recent }) {
  const input = { text: String(text).slice(0, MAX_SRC_CHARS) };
  if (Array.isArray(recent) && recent.length) input.recent = recent.map((r) => ({ src: r.src, dst: r.dst }));
  return [
    `請把 <input> 裡 text 的直播語音辨識文字翻譯成「${LANG_NAMES[targetLang] || targetLang}」（targetLang = ${targetLang}），依照系統指示只輸出 JSON。`,
    '<input>',
    JSON.stringify(input).replace(/</g, '\\u003c'),
    '</input>',
  ].join('\n');
}

// opts：
//   getConfig()      目前設定（models.live、timeouts.live、claude）
//   resolveCommand(cfg) claude 啟動方式（server 的那一份：只解析一次）
//   killTree、log、env（額外子程序環境變數，只供測試）、track（server 的 children）、cwd、limits（只供測試覆寫）
function createLiveTranslator({
  getConfig, resolveCommand = claude.resolveClaudeCommand, killTree = claude.killTree,
  log = defaultLog, env, track, cwd, limits = {}, onNotLoggedIn,
} = {}) {
  const L = { ...DEFAULT_LIMITS, ...limits };
  const procs = new Set();          // 還活著的行程（含正在收尾的）
  let proc = null;                  // 目前接句子的行程
  let recent = [];
  let chain = Promise.resolve();
  let closed = false;
  let spawnCount = 0;
  let lastSkipRestartAt = -Infinity;

  const info = (msg) => log.info(`[yakuru] ${ts()} 直播字幕 task=live ${msg}`);
  const warn = (msg) => log.warn(`[yakuru] ${ts()} 直播字幕 task=live ${msg}`);

  function settle(p, outcome) {
    const f = p.inflight;
    if (!f) return;
    p.inflight = null;
    clearTimeout(f.timer);
    f.resolve(outcome);
  }

  // 立刻作廢並殺樹（不等）：之後這個行程的輸出一律不理
  function kill(p, why) {
    if (p.dead) return;
    p.dead = true;
    clearTimeout(p.idleTimer);
    if (proc === p) proc = null;
    info(`event=claude-kill reason=${why} pid=${p.child.pid} sentences=${p.sentences}`);
    Promise.resolve()
      .then(() => killTree(p.child, { log, spawnedAt: p.spawnedAt }))
      .catch(() => { /* killTree 自己會記警告 */ });
  }

  // 優雅收尾：關 stdin 讓它自己結束；時限內沒結束就殺樹
  function retire(p, why) {
    if (p.dead || p.retiring) return;
    p.retiring = true;
    clearTimeout(p.idleTimer);
    if (proc === p) proc = null;
    info(`event=claude-retire reason=${why} sentences=${p.sentences} inputTokens=${p.inputTokens}`);
    try { p.child.stdin.end(); } catch { /* 已結束 */ }
    p.graceTimer = setTimeout(() => { if (!p.closed) kill(p, 'grace-timeout'); }, L.closeGraceMs);
    if (p.graceTimer.unref) p.graceTimer.unref();
  }

  function isolationFail(p, why) {
    warn(`event=isolation-failed pid=${p.child.pid} reason=${why}`);
    settle(p, { ok: false, code: 'ISOLATION_CHECK_FAILED' });
    kill(p, 'isolation');
  }

  function onLine(p, line) {
    if (p.dead) return;
    let msg;
    try { msg = JSON.parse(line); } catch { return; }
    if (!isPlainObject(msg)) return;
    if (msg.type === 'system' && msg.subtype === 'init') {
      const problem = claude.initProblem(msg);
      if (problem) { isolationFail(p, problem); return; }
      p.initOk = true;
      return;
    }
    if (msg.type !== 'result') return;
    if (!p.initOk) { isolationFail(p, '沒有讀到合格的初始化訊息就出現結果'); return; }
    if (!p.inflight) { kill(p, 'unexpected-result'); return; } // 沒有在等的句子卻出現結果：不讓它配到下一句
    const o = claude.interpretEnvelope(msg, validateLiveOutput);
    const usage = isPlainObject(msg.usage) ? msg.usage : {};
    if (!o.ok) {
      // 沒登入：通知 server.js（Claude 狀態改成 not-logged-in）；通知失敗不影響這一句
      if (o.code === 'CLAUDE_NOT_LOGGED_IN' && typeof onNotLoggedIn === 'function') { try { onNotLoggedIn(); } catch { /* 不影響 */ } }
      settle(p, { ok: false, code: o.code, usage });
      return;
    }
    settle(p, { ok: true, data: validateLiveOutput(o.data), usage });
  }

  function spawnProc(cfg, model, targetLang) {
    let resolved;
    try { resolved = resolveCommand(cfg); } catch { throw new LiveClaudeError('SPAWN_ERROR'); }
    let args;
    try {
      args = claude.buildArgs({ model, systemPrompt: loadSystemPrompt(), outputFormat: 'stream-json', inputFormat: 'stream-json' });
    } catch { throw new LiveClaudeError('SPAWN_ERROR'); }
    let child;
    const spawnedAt = Date.now();
    try {
      const workDir = cwd || claude.WORK_DIR;
      fs.mkdirSync(workDir, { recursive: true });
      child = spawn(resolved.command, [...resolved.prefixArgs, ...args], {
        cwd: workDir,
        env: claude.childEnv({ ...(env || {}), MAX_THINKING_TOKENS: '0' }),
        stdio: ['pipe', 'pipe', 'pipe'],
        windowsHide: true,
        detached: process.platform !== 'win32',
        shell: false,
      });
    } catch {
      throw new LiveClaudeError('SPAWN_ERROR');
    }
    spawnCount += 1;
    const p = {
      child, spawnedAt, model, targetLang, initOk: false, sentences: 0, inputTokens: 0, lastInputTokens: 0, formatErrors: 0, skipStreak: 0,
      inflight: null, dead: false, retiring: false, closed: false, idleTimer: null, graceTimer: null,
    };
    procs.add(p);
    if (track && child.pid) track.add(child);
    const decoder = new StringDecoder('utf8');
    let buf = '';
    child.stdout.on('data', (chunk) => {
      if (p.dead) return;
      buf += decoder.write(chunk);
      let i;
      while ((i = buf.indexOf('\n')) !== -1) {
        const line = buf.slice(0, i).trim();
        buf = buf.slice(i + 1);
        if (line) onLine(p, line);
        if (p.dead) return;
      }
      if (buf.length > L.maxLineBytes) {
        settle(p, { ok: false, code: 'CLAUDE_ENVELOPE_ERROR' });
        kill(p, 'overflow');
      }
    });
    child.stderr.on('data', () => { /* 丟棄：可能夾帶內容，不進 log */ });
    child.stdin.on('error', () => { /* 子程序提早結束時的 EPIPE */ });
    child.once('error', () => {
      if (!child.pid) {
        p.dead = true;
        p.closed = true;
        procs.delete(p);
        if (proc === p) proc = null;
        settle(p, { ok: false, code: 'SPAWN_ERROR' });
      }
    });
    child.once('close', (code) => {
      p.closed = true;
      clearTimeout(p.idleTimer);
      clearTimeout(p.graceTimer);
      procs.delete(p);
      if (track) track.delete(child);
      if (proc === p) proc = null;
      if (!p.dead && !p.retiring) info(`event=claude-exit code=${code} sentences=${p.sentences}`);
      p.dead = true;
      settle(p, { ok: false, code: 'CLAUDE_EXIT_ERROR' });
    });
    info(`event=claude-spawn model=${model} spawns=${spawnCount}`);
    return p;
  }

  // warm＝暖機：照常開行程、驗 init、送一句，但不計句數、不算格式錯誤、不進語境、不計連續略過
  async function runOne(text, targetLang, isValid, warm = false, srcLang = null) {
    if (closed) throw new LiveClaudeError('SHUTTING_DOWN');
    // 排到自己時（寫進 stdin 之前）再確認一次呼叫端的會話還有效
    if (typeof isValid === 'function' && !isValid()) throw new LiveClaudeError('CANCELLED');
    const cfg = getConfig();
    const model = cfg.models.live;
    if (proc) {
      let why = null;
      if (proc.model !== model) why = 'model';
      else if (proc.targetLang !== targetLang) why = 'target-lang';
      else if (proc.sentences >= L.rotateSentences) why = 'sentences';
      else if (proc.lastInputTokens >= L.rotateInputTokens) why = 'tokens'; // 單輪的語境大小，不累加
      if (why) retire(proc, why);
    }
    if (!proc) proc = spawnProc(cfg, model, targetLang);
    const p = proc;
    clearTimeout(p.idleTimer);
    const prompt = buildLivePrompt({ text, targetLang, recent: !warm && p.sentences === 0 ? recent : null });
    const line = `${JSON.stringify({ type: 'user', message: { role: 'user', content: [{ type: 'text', text: prompt }] } })}\n`;
    const timeoutMs = Math.max(1, Math.min(cfg.timeouts.live * 1000, L.maxSentenceMs));
    const started = Date.now();
    const outcome = await new Promise((resolve) => {
      p.inflight = { resolve, timer: null };
      p.inflight.timer = setTimeout(() => {
        settle(p, { ok: false, code: 'TIMEOUT' });
        kill(p, 'timeout');
      }, timeoutMs);
      if (p.dead) { settle(p, { ok: false, code: 'CLAUDE_EXIT_ERROR' }); return; }
      try { p.child.stdin.write(line, 'utf8'); } catch {
        settle(p, { ok: false, code: 'CLAUDE_EXIT_ERROR' });
        kill(p, 'write-failed');
      }
    });
    const ms = Date.now() - started;
    // 每個結算完、行程仍可用的回合（成功或失敗）都重新計閒置
    const armIdle = () => {
      if (p.dead || p.retiring) return;
      clearTimeout(p.idleTimer);
      p.idleTimer = setTimeout(() => retire(p, 'idle'), L.idleMs);
      if (p.idleTimer.unref) p.idleTimer.unref();
    };
    if (!outcome.ok) {
      if (!warm && (outcome.code === 'INVALID_MODEL_JSON' || outcome.code === 'SCHEMA_MISMATCH' || outcome.code === 'CLAUDE_EXIT_ERROR')) {
        if (!p.dead) {
          p.sentences += 1;
          p.formatErrors += 1;
          p.skipStreak = 0;
          if (p.formatErrors >= L.maxFormatErrors) retire(p, 'format-errors');
        }
      }
      armIdle();
      const err = new LiveClaudeError(outcome.code);
      err.ms = ms;
      throw err;
    }
    const inTok = Number.isFinite(outcome.usage.input_tokens) ? outcome.usage.input_tokens : 0;
    p.lastInputTokens = inTok;
    p.inputTokens += inTok;
    if (warm) {
      armIdle();
      return { ms, usage: outcome.usage };
    }
    p.sentences += 1;
    p.formatErrors = 0;
    if (!outcome.data.skip) {
      p.skipStreak = 0;
      recent.push({ src: String(text).slice(0, MAX_SRC_CHARS), dst: outcome.data.dst });
      if (recent.length > L.recentSize) recent = recent.slice(-L.recentSize);
    } else if (outcome.data.reason === 'target-lang' || sameLanguage(srcLang, targetLang)) {
      // 預期內的略過（原文本來就是目標語言）：不算語境壞掉
      p.skipStreak = 0;
    } else if ([...String(text).trim()].length > L.skipStreakMinChars) {
      // 原文夠長卻被略過：連續 skipStreakLimit 句就當作常駐語境把它帶偏了，重開且不帶語境（兩次之間至少隔 skipStreakCooldownMs）
      p.skipStreak += 1;
      if (p.skipStreak >= L.skipStreakLimit) {
        p.skipStreak = 0;
        if (Date.now() - lastSkipRestartAt >= L.skipStreakCooldownMs) {
          lastSkipRestartAt = Date.now();
          recent = [];
          retire(p, 'skip-streak');
        } else {
          info('event=skip-streak-cooldown');
        }
      }
    } else {
      p.skipStreak = 0;
    }
    armIdle();
    // model：這一句真正用的模型（執行當下讀的 models.live；live.js 記在項目上，plans/yakuru-engine-hint.md H1）
    return { dst: outcome.data.dst, skip: outcome.data.skip, reason: outcome.data.reason || null, ms, usage: outcome.usage, model };
  }

  // 翻一句。成功 → { dst, skip, ms, usage, model }；失敗 → 丟 LiveClaudeError（code 見 ERROR_MESSAGES；err.ms 是耗時）。
  // isValid（選填）：輪到這句、寫進 stdin 之前呼叫，回 false 就不寫、丟 CANCELLED。
  // srcLang（選填）：Whisper 偵測的原文語言（例如 'ja'）；和目標語言相同時，略過算預期內、不計入連續略過自救。
  function translate({ text, targetLang, isValid, srcLang }) {
    const run = () => runOne(text, targetLang, isValid, false, srcLang);
    const p = chain.then(run, run);
    chain = p.then(() => undefined, () => undefined);
    return p;
  }

  // 暖機（會話開始、隔離自檢通過後）：開好常駐行程並送一句 WARMUP_TEXT，讓第一句不用等 claude 啟動。
  // 不計句數、不進語境；失敗照一般錯誤丟 LiveClaudeError（隔離不通過一樣是 ISOLATION_CHECK_FAILED）。
  function warmup({ targetLang, isValid }) {
    const run = () => runOne(WARMUP_TEXT, targetLang, isValid, true);
    const p = chain.then(run, run);
    chain = p.then(() => undefined, () => undefined);
    return p;
  }

  // 換會話／停止：清掉語境；有在途的句子就殺樹（在途那句以 CANCELLED 結束），否則優雅收尾。
  function reset(why = 'reset') {
    recent = [];
    const p = proc;
    if (!p) return;
    if (p.inflight) {
      settle(p, { ok: false, code: 'CANCELLED' });
      kill(p, why);
    } else {
      retire(p, why);
    }
  }

  // 關機：在途的句子殺樹；閒著的關 stdin 讓它自己結束（closeGraceMs 內沒結束才殺樹）。等全部結束（最多 waitMs）
  async function close(waitMs = 5000) {
    closed = true;
    recent = [];
    for (const p of [...procs]) {
      if (p.inflight) {
        settle(p, { ok: false, code: 'SHUTTING_DOWN' });
        kill(p, 'shutdown');
      } else {
        retire(p, 'shutdown');
      }
    }
    const end = Date.now() + waitMs;
    while (procs.size > 0 && Date.now() < end) await new Promise((r) => setTimeout(r, 25));
    for (const p of [...procs]) kill(p, 'shutdown');
  }

  function stats() {
    return {
      alive: Boolean(proc && !proc.dead),
      processes: procs.size,
      sentences: proc ? proc.sentences : 0,
      spawns: spawnCount,
    };
  }

  return { translate, warmup, reset, close, stats };
}

module.exports = {
  PROMPT_VERSION,
  MAX_DST_CHARS,
  MAX_SRC_CHARS,
  WARMUP_TEXT,
  DEFAULT_LIMITS,
  LiveClaudeError,
  validateLiveOutput,
  buildLivePrompt,
  createLiveTranslator,
};
