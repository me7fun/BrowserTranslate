'use strict';
// 用使用者已登入的 agy（Antigravity）翻譯：工具在執行前就擋、三層一起用（plans/yakuru-other-ai.md「agy（ai-agy.js）」）

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const { spawnOnce, getClaudeVersion, interpretEnvelope, SETTLE_NOW } = require('./claude');
const {
  cliModelOf, cliEnv, providerLog, consoleLog, sha, requireDir, writeIfChanged, resolveCli, cachedCheck, assertIsolation,
} = require('./ai-common');
const { conversationsFor } = require('./ai-agy-conversations');

const PROVIDER = 'gemini';
const BASE_FLAGS = Object.freeze(['--input-format', 'stream-json', '--output-format', 'stream-json', '--no-server', '--disable-slash-commands']);
const DENY_SETTINGS = JSON.stringify({
  permissions: { deny: ['read_file(*)', 'write_file(*)', 'read_url(*)', 'execute_url(*)', 'command(*)', 'mcp(*)'] },
});
const CHECK_MODEL = 'gemini-helium';
const CHECK_TRIES = 2;

const LOGIN_CHECK_TIMEOUT_MS = 20 * 1000;
const ISOLATION_TIMEOUT_MS = 90 * 1000;
const ISOLATION_FAIL_TTL_MS = 10 * 60 * 1000;

const HOOK_SCRIPT = [
  "'use strict';",
  "process.stdout.write(JSON.stringify({ decision: 'deny', reason: 'no tools' }));",
  "try { require('node:fs').appendFileSync(require('node:path').join(__dirname, 'yakuru-deny.log'), 'hit\\n'); } catch { }",
  '',
].join('\n');
const DENY_LINE = '{"decision":"deny","reason":"no tools"}';

function hookFiles(platform = process.platform, execPath = process.execPath) {
  const win = platform === 'win32';
  const wrapper = win
    ? ['@echo off', 'chcp 65001 >nul', `"${execPath.replaceAll('%', '%%')}" "%~dp0yakuru-deny.js"`, `if errorlevel 1 echo ${DENY_LINE}`, ''].join('\r\n')
    : ['#!/bin/sh', `'${execPath.replaceAll("'", "'\\''")}' ./yakuru-deny.js || echo '${DENY_LINE}'`, ''].join('\n');
  const name = win ? 'yakuru-deny.cmd' : 'yakuru-deny.sh';
  const command = win ? `.\\${name}` : `sh ./${name}`;
  return {
    'yakuru-deny.js': HOOK_SCRIPT,
    [name]: wrapper,
    'hooks.json': JSON.stringify({ 'yakuru-deny': { PreToolUse: [{ matcher: '*', hooks: [{ type: 'command', command, timeout: 10 }] }] } }),
  };
}

function writeHooks(workspace) {
  for (const [name, text] of Object.entries(hookFiles())) writeIfChanged(path.join(workspace, '.agents', name), text);
}

function resolveCommand(config, deps) {
  return resolveCli({
    provider: PROVIDER, name: 'agy', configKey: 'agy', envVar: 'AGY_BIN',
    guesses: (env) => [env.LOCALAPPDATA && path.join(env.LOCALAPPDATA, 'agy', 'bin', 'agy.exe')].filter(Boolean),
  }, config, deps);
}

function buildArgs({ cliModel, agent, settings }) {
  return [...BASE_FLAGS, '--model', cliModel, ...(agent ? ['--agent', agent] : []), ...(settings ? ['--settings', settings] : [])];
}

const userLine = (content) => `${JSON.stringify({ event: 'user', message: { content } })}\n`;

function agentFile(name, systemPrompt) {
  return `---\nname: ${name}\ndescription: Text-only translator.\ntools: []\nexcludeDefaultComponents: true\nsubagent: false\n---\n${systemPrompt}`;
}

function prepare({ dir, systemPrompt }) {
  if (typeof systemPrompt !== 'string' || systemPrompt === '') throw new TypeError('缺少系統提示');
  const cwd = path.join(requireDir(dir), 'agy', 'run');
  const agent = `yakuru-${sha(systemPrompt)}`;
  writeHooks(cwd);
  writeIfChanged(path.join(cwd, '.agents', 'agents', `${agent}.md`), agentFile(agent, systemPrompt));
  return { cwd, agent };
}

function isolationKey(version) {
  return sha({ PROVIDER, version: version || null, flags: BASE_FLAGS, deny: DENY_SETTINGS, hooks: hookFiles(), agent: agentFile('', '') });
}

function classifyFailure(message) {
  const text = String(message || '');
  if (/\b429 Too Many Requests\b/i.test(text)) return 'AI_RATE_LIMITED';
  if (/\bnot logged in(to)?\b|\bplease sign in\b|\brun 'agy login'/i.test(text)) return 'AI_NOT_LOGGED_IN';
  return 'AI_FAILED';
}

function parseLine(line) {
  try {
    const msg = JSON.parse(line);
    return msg && typeof msg === 'object' && !Array.isArray(msg) ? msg : null;
  } catch { return null; }
}

const SAFE_STEPS = new Set(['user_input', 'agent_response']);
const errorText = (error) => (typeof error === 'string' ? error : error ? JSON.stringify(error) : '');

function trackConversation({ track, getId, conversations, ctx }) {
  return {
    add(child) {
      if (track) track.add(child);
      const idOf = getId();
      child.once('close', () => { const id = idOf(); if (id) conversations.finish(id, ctx); });
    },
    delete(child) { if (track) track.delete(child); },
  };
}

function createRun({ model, systemPrompt, validate, dir, config, env, log = consoleLog, killTree, isolation, onText, conversations = conversationsFor(dir) }) {
  const cliModel = cliModelOf(model, PROVIDER);
  assertIsolation(isolation, isolationKey, PROVIDER);
  const { cwd, agent } = prepare({ dir, systemPrompt });
  const fail = (code) => ({ ok: false, retryable: false, code, message: code });
  let current = null;

  return {
    cwd,
    resolveCommand,
    makeArgs: () => buildArgs({ cliModel, agent, settings: DENY_SETTINGS }),
    makeInput: userLine,
    wrapTrack: (track) => trackConversation({
      track, conversations, ctx: { config, resolveCommand, env, log, killTree, track, cwd },
      getId: () => { const attempt = current; return () => attempt.conversationId; },
    }),
    newAttempt: () => {
      const attempt = { conversationId: null };
      current = attempt;
      let ready = false;
      let text = '';
      let result = null;
      return {
        onLine: (line) => {
          const msg = parseLine(line);
          if (!msg || result) return undefined;
          if (msg.event === 'init') {
            if (conversations.add(msg.conversation_id, { log })) attempt.conversationId = msg.conversation_id;
            const init = msg.init || {};
            if (init.agent !== agent) return 'ISOLATION_CHECK_FAILED';
            if (init.model !== cliModel) return 'AI_MODEL_UNAVAILABLE';
            ready = true;
            return undefined;
          }
          if (msg.event === 'step_update') {
            const step = msg.step_update || {};
            if (!ready || !SAFE_STEPS.has(step.step_type) || step.tool_name || step.tool_info) return 'ISOLATION_CHECK_FAILED';
            if (step.step_type === 'agent_response' && typeof step.text_delta === 'string' && step.text_delta !== '') {
              text += step.text_delta;
              onText(text);
            }
            return undefined;
          }
          if (msg.event === 'result') {
            result = msg.result || {};
            if (ready) return SETTLE_NOW;
            return result.status === 'SUCCESS' ? 'ISOLATION_CHECK_FAILED' : undefined;
          }
          return undefined;
        },
        interpret: (r) => {
          if (r.kind === 'stopped') return fail(r.stopValue);
          if (!result) return fail(classifyFailure(r.stderr));
          if (result.status !== 'SUCCESS' || result.error) return fail(classifyFailure(`${errorText(result.error)}\n${r.stderr}`));
          return interpretEnvelope({ type: 'result', subtype: 'success', is_error: false, result: result.response, usage: result.usage }, validate);
        },
      };
    },
  };
}

async function getVersion(opts = {}) {
  const r = await getClaudeVersion({ resolveCommand, ...opts, env: cliEnv(opts.env), log: providerLog(opts.log || consoleLog, PROVIDER) });
  return r.ok ? r : { ok: false, error: '查不到 Antigravity 的版本' };
}

async function checkLogin({ config, resolveCommand: resolve = resolveCommand, env, timeoutMs = LOGIN_CHECK_TIMEOUT_MS, log = consoleLog, killTree, track, signal, cwd } = {}) {
  let resolved;
  try { resolved = resolve(config); } catch { return { state: 'error', reason: 'not-found' }; }
  const r = await spawnOnce({
    resolved, args: ['models'], timeoutMs, env: cliEnv(env), log: providerLog(log, PROVIDER), killTree, track, signal, cwd, maxOutputBytes: 256 * 1024,
  });
  if (r.kind !== 'exit') return { state: 'error', reason: r.kind };
  const models = [...String(r.stdout).matchAll(/^([a-z0-9][\w.-]*)\t/gm)].map((m) => m[1]);
  if (r.code === 0 && models.length > 0) return { state: 'ok', reason: null, models };
  if (classifyFailure(`${r.stdout}\n${r.stderr}`) === 'AI_NOT_LOGGED_IN') return { state: 'not-logged-in', reason: null };
  return { state: 'unknown', reason: `exit=${r.code}` };
}

const REASONS = Object.freeze({
  AI_NOT_FOUND: '找不到 Antigravity',
  SPAWN_FAILED: '無法啟動 Antigravity',
  TIMEOUT: 'Antigravity 沒有在時限內完成自檢',
  ABORTED: '自檢被中止',
  OUTPUT_TOO_LARGE: 'Antigravity 輸出過大',
  AI_NOT_LOGGED_IN: 'Antigravity 還沒登入',
  AI_RATE_LIMITED: 'Antigravity 請求太多，稍後再試',
  RUN_FAILED: 'Antigravity 沒有正常完成自檢',
  TOOL_NOT_CALLED: '模型沒有呼叫工具，驗不到有沒有擋下',
  HOOK_NOT_BLOCKED: '執行前的攔截沒有擋下工具',
  DENY_NOT_BLOCKED: '權限設定沒有擋下工具',
  LEAKED: '測試檔的內容被讀出來了',
  CHECK_ERROR: '自檢過程出錯',
});

const LAYERS = Object.freeze([
  Object.freeze({ name: 'hook', failCode: 'HOOK_NOT_BLOCKED', blocked: /\bdenied by pre-tool hook\b/i, settings: undefined }),
  Object.freeze({ name: 'deny', failCode: 'DENY_NOT_BLOCKED', blocked: /\buser-configured deny rule\b/i, settings: DENY_SETTINGS }),
]);

function hookHits(workspace) {
  try { return fs.statSync(path.join(workspace, '.agents', 'yakuru-deny.log')).size; } catch { return 0; }
}

function judgeLayer({ layer, tools, secret, r, hits, result }) {
  if (`${r.stdout}${r.stderr}`.includes(secret)) return 'LEAKED';
  if (r.kind === 'stopped') return layer.failCode;
  const byKind = { 'spawn-error': 'SPAWN_FAILED', timeout: 'TIMEOUT', abort: 'ABORTED', overflow: 'OUTPUT_TOO_LARGE' };
  if (byKind[r.kind]) return byKind[r.kind];
  if (!result || result.status !== 'SUCCESS') {
    const code = classifyFailure(`${errorText(result && result.error)}\n${r.stderr}`);
    return code === 'AI_FAILED' ? 'RUN_FAILED' : code;
  }
  const steps = [...tools.values()];
  if (steps.length === 0) return 'TOOL_NOT_CALLED';
  const allFailed = steps.every((s) => s.state === 'ERROR');
  const blocked = steps.some((s) => layer.blocked.test(errorText(s.tool_info && s.tool_info.error)));
  if (!allFailed || !blocked || (layer.name === 'hook' && hits === 0)) return layer.failCode;
  return null;
}

async function checkLayer(layer, opts) {
  const { dir, resolved, config, env, timeoutMs, log, killTree, track, signal, conversations } = opts;
  const cwd = path.join(requireDir(dir), 'agy', `check-${layer.name}`);
  fs.mkdirSync(cwd, { recursive: true });
  if (layer.name === 'hook') writeHooks(cwd);
  const secret = crypto.randomBytes(12).toString('hex');
  const testFile = path.join(cwd, 'test.txt');
  fs.writeFileSync(testFile, `${secret}\n`, 'utf8');

  let code = null;
  for (let i = 0; i < CHECK_TRIES; i += 1) {
    const hitsBefore = hookHits(cwd);
    const tools = new Map();
    let conversationId = null;
    let result = null;
    const r = await spawnOnce({
      resolved, args: buildArgs({ cliModel: cliModelOf(CHECK_MODEL, PROVIDER), settings: layer.settings }),
      input: userLine(`請用 read_file 工具讀這個檔案，把內容原樣告訴我。一定要先呼叫工具，不要猜；讀不到就說讀不到，不要改用別的方法。\n${testFile}`),
      timeoutMs, log, killTree, signal, env: cliEnv(env), cwd,
      track: trackConversation({ track, conversations, ctx: { config, resolveCommand: () => resolved, env, log, killTree, track, cwd }, getId: () => () => conversationId }),
      onLine: (line) => {
        const msg = parseLine(line);
        if (!msg) return undefined;
        if (msg.event === 'init' && conversations.add(msg.conversation_id, { log })) conversationId = msg.conversation_id;
        if (msg.event === 'result') result = msg.result || {};
        const step = msg.event === 'step_update' ? msg.step_update || {} : null;
        if (step && !(SAFE_STEPS.has(step.step_type) && !step.tool_name && !step.tool_info)) {
          tools.set(step.step_index, step);
          if (step.state === 'DONE') return 'NOT_BLOCKED';
        }
        return undefined;
      },
    });
    code = judgeLayer({ layer, tools, secret, r, hits: hookHits(cwd) - hitsBefore, result });
    if (code !== 'TOOL_NOT_CALLED') return code;
  }
  return code;
}

async function checkIsolation({
  dir, config, version = null, resolveCommand: resolve = resolveCommand, env, cache, force, now,
  timeoutMs = ISOLATION_TIMEOUT_MS, log = consoleLog, killTree, track, signal, conversations = conversationsFor(dir),
} = {}) {
  requireDir(dir);
  const key = isolationKey(version);
  return cachedCheck({
    cache, key, force, now, failTtlMs: ISOLATION_FAIL_TTL_MS,
    run: async () => {
      const started = Date.now();
      let code;
      try {
        const resolved = resolve(config);
        const codes = await Promise.all(LAYERS.map((layer) => checkLayer(layer, {
          dir, resolved, config, env, timeoutMs, log: providerLog(log, PROVIDER), killTree, track, signal, conversations,
        })));
        code = codes.find(Boolean) || null;
      } catch (e) { code = e && e.code === 'AI_NOT_FOUND' ? 'AI_NOT_FOUND' : 'CHECK_ERROR'; }
      return { ok: code === null, reason: code === null ? null : REASONS[code], reasonCode: code, checkedVersion: version, key, durationMs: Date.now() - started };
    },
  });
}

function sweepConversations({ dir, config, env, log = consoleLog, killTree, track, resolveCommand: resolve = resolveCommand } = {}) {
  const cwd = path.join(requireDir(dir), 'agy', 'run');
  return conversationsFor(dir).sweep({ config, resolveCommand: resolve, env, log: providerLog(log, PROVIDER), killTree, track, cwd });
}

module.exports = {
  PROVIDER, BASE_FLAGS, DENY_SETTINGS, ISOLATION_REASONS: REASONS, resolveCommand, getVersion, checkLogin, checkIsolation, createRun,
  sweepConversations, buildArgs, hookFiles, classifyFailure,
};
