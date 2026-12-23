'use strict';
// GPT／Gemini 在伺服器裡的狀態、自檢與呼叫：每家各一份，每次呼叫都帶通過的自檢（plans/yakuru-other-ai.md「呼叫層」「實作時定案」）

const fs = require('node:fs');
const path = require('node:path');

const {
  ALLOWED_MODELS, AI_TASKS, AI_MODELS, AI_DEFAULT_MODEL, aiProviderOf, aiAccepted, aiTaskState, providerOfModel,
} = require('./config');
const { createClaudeState } = require('./claude-state');
const { runAiJson, createRateGate, PROVIDERS, AiCliError } = require('./ai-cli');
const { NAMES, writeFileAtomic } = require('./ai-common');
const { sweepConversations } = require('./ai-agy');
const { conversationsFor } = require('./ai-agy-conversations');

const CONFIG_KEYS = Object.freeze({ gpt: 'codex', gemini: 'agy' });
const PROBE_TIMEOUT_MS = Object.freeze({ gpt: 120 * 1000, gemini: 400 * 1000 });
const RECHECK_WAIT_MS = 30 * 1000;
const STOP_CLEANING_BEFORE_MS = 1000;
const STATE_BY_REASON = Object.freeze({ AI_NOT_FOUND: 'missing', AI_NOT_LOGGED_IN: 'not-logged-in' });
const OWN_ERRORS = new Set(['AI_NOT_FOUND', 'AI_NOT_LOGGED_IN', 'AI_MODEL_UNAVAILABLE', 'AI_RATE_LIMITED']);

const delay = (ms) => new Promise((resolve) => { const t = setTimeout(resolve, ms); if (t.unref) t.unref(); });

function savedCheckCache(file, onSaveError) {
  const map = new Map();
  let saved = null;
  try { saved = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { }
  let savedKey = null;
  if (saved && typeof saved.key === 'string' && typeof saved.checkedVersion === 'string') {
    savedKey = saved.key;
    map.set(savedKey, { result: { ok: true, reason: null, reasonCode: null, checkedVersion: saved.checkedVersion, key: savedKey, durationMs: 0 }, expiresAt: Infinity });
  }
  const save = (value) => { try { writeFileAtomic(file, JSON.stringify(value)); } catch { onSaveError(); } };
  return {
    get: (key) => map.get(key),
    delete: (key) => map.delete(key),
    set(key, entry) {
      map.set(key, entry);
      if (!entry.result) return;
      if (entry.result.ok) {
        savedKey = key;
        save({ key, checkedVersion: entry.result.checkedVersion });
      } else if (key === savedKey) {
        savedKey = null;
        save({});
      }
    },
  };
}

function createAiProviders({ getConfig, dir, log, env, track, signal, killTree, retryAfterMs, onChange, now = Date.now }) {
  const ts = () => new Date().toISOString();
  const rateGate = createRateGate();
  const running = new Set();
  let closed = false;
  const base = {
    dir, log, env, killTree, signal,
    track: { add: (c) => { running.add(c); track.add(c); }, delete: (c) => { running.delete(c); track.delete(c); } },
  };

  const isActive = (p) => aiProviderOf(getConfig()) === p && aiAccepted(getConfig(), p);
  const entries = {};
  for (const p of Object.keys(PROVIDERS)) {
    const entry = {
      pinned: null, versionCache: {}, reasonCode: null, fromIsolation: false, loginMethod: null,
      checks: p === 'gemini'
        ? savedCheckCache(path.join(dir, 'agy', 'isolation.json'), () => log.warn(`[yakuru] ${ts()} 警告：Gemini 自檢的結果寫不進檔案，下次啟動要重驗`)) : new Map(),
    };
    entry.machine = createClaudeState({
      probe: (reason) => probe(p, reason), log, name: NAMES[p].ai, now, probeTimeoutMs: PROBE_TIMEOUT_MS[p],
      ...(Number.isFinite(retryAfterMs) ? { retryAfterMs } : {}),
      onChange: (next, prev) => { if (typeof onChange === 'function') onChange(p, next, prev); },
    });
    entries[p] = entry;
  }

  function resolve(p) {
    const entry = entries[p];
    if (!entry.pinned) entry.pinned = PROVIDERS[p].resolveCommand(getConfig());
    return entry.pinned;
  }
  // 找過一次的執行檔記著用，不必每次翻譯都去 PATH 找（plans/yakuru-other-ai.md「呼叫層」）
  function configFor(p) {
    const { command, prefixArgs } = resolve(p);
    return { ...getConfig(), [CONFIG_KEYS[p]]: { command, argsPrefix: prefixArgs } };
  }
  function forget(p) {
    entries[p].pinned = null;
    entries[p].versionCache = {};
  }

  function settle(p, state, reasonCode, fromIsolation) {
    const entry = entries[p];
    entry.reasonCode = reasonCode;
    entry.fromIsolation = fromIsolation;
    if (state !== 'ok' && state !== 'unusable') entry.loginMethod = null;
    return state;
  }

  async function check(p, { model, search = false, retryFailed = false }) {
    let config;
    try { config = configFor(p); } catch (e) { return { ok: false, reasonCode: e && e.code === 'AI_NOT_FOUND' ? 'AI_NOT_FOUND' : 'CHECK_ERROR' }; }
    const entry = entries[p];
    const v = await PROVIDERS[p].getVersion({ ...base, config, cache: entry.versionCache });
    if (!v.ok) {
      forget(p);
      try { resolve(p); } catch { return { ok: false, reasonCode: 'AI_NOT_FOUND' }; }
      return { ok: false, reasonCode: 'VERSION_UNKNOWN' };
    }
    const opts = { ...base, config, model, search, version: v.version, cache: entry.checks };
    let res = await PROVIDERS[p].checkIsolation(opts);
    if (!res.ok && res.cached && retryFailed) res = await PROVIDERS[p].checkIsolation({ ...opts, force: true });
    if (!res.cached && !closed) {
      const what = `${NAMES[p].ai} 隔離自檢${search ? '（上網查詢）' : ''}`;
      if (res.ok) log.info(`[yakuru] ${ts()} ${what}通過（${v.version}）`);
      else log.warn(`[yakuru] ${ts()} ${what}不通過：${res.reason}`);
    }
    return res;
  }

  function modelsInUse(p) {
    const models = getConfig().models || {};
    const used = [...new Set(AI_TASKS.map((task) => models[task]).filter((m) => providerOfModel(m) === p))];
    return used.length ? used : [AI_DEFAULT_MODEL[p]];
  }

  async function probe(p, reason) {
    if (closed) return 'unusable';
    forget(p);
    let config;
    try { config = configFor(p); } catch { return settle(p, 'missing', null, false); }
    const login = await PROVIDERS[p].checkLogin({ ...base, config });
    if (login.state === 'not-logged-in') return settle(p, 'not-logged-in', null, false);
    if (login.state !== 'ok') {
      log.warn(`[yakuru] ${ts()} 無法確認 ${NAMES[p].cli} 的登入狀態（${login.reason}）`);
      return settle(p, 'unusable', 'LOGIN_UNKNOWN', false);
    }
    entries[p].loginMethod = login.method || null;
    if (!isActive(p)) return settle(p, 'ok', null, false);
    let failed = null;
    for (const model of modelsInUse(p)) {
      const res = await check(p, { model, retryFailed: reason === 'recheck' });
      if (res.ok) return settle(p, 'ok', null, false);
      failed = failed || res.reasonCode;
    }
    return settle(p, STATE_BY_REASON[failed] || 'unusable', STATE_BY_REASON[failed] ? null : failed, true);
  }

  function mark(p, reasonCode, why) {
    const state = STATE_BY_REASON[reasonCode] || 'unusable';
    settle(p, state, STATE_BY_REASON[reasonCode] ? null : reasonCode, true);
    entries[p].machine.mark(state, why);
  }

  async function ensure(p, { model, search = false }) {
    const refuse = (code) => { throw new AiCliError(code, p); };
    if (closed) refuse('SHUTTING_DOWN');
    if (providerOfModel(model) !== p || !aiAccepted(getConfig(), p)) refuse('ISOLATION_CHECK_FAILED');
    const res = await check(p, { model, search });
    if (closed || res.reasonCode === 'ABORTED') refuse('SHUTTING_DOWN');
    const { machine, fromIsolation } = entries[p];
    if (res.ok) {
      if (fromIsolation && machine.get().state === 'unusable') {
        settle(p, 'ok', null, false);
        machine.mark('ok', '自檢通過');
      }
      return res;
    }
    if (!search && res.reasonCode !== 'AI_MODEL_UNAVAILABLE') mark(p, res.reasonCode, '自檢');
    return refuse(OWN_ERRORS.has(res.reasonCode) ? res.reasonCode : 'ISOLATION_CHECK_FAILED');
  }

  const runner = (p) => async (opts) => {
    const isolation = await ensure(p, { model: opts.model, search: opts.search === true });
    try {
      return await runAiJson({ ...opts, ...base, config: configFor(p), isolation: isolation || null, rateGate, onNotLoggedIn: undefined });
    } catch (e) {
      if (e && STATE_BY_REASON[e.code]) {
        if (e.code === 'AI_NOT_FOUND') forget(p);
        mark(p, e.code, '翻譯時回報');
      }
      throw e;
    }
  };

  function touch(p) {
    return closed || !isActive(p) ? null : entries[p].machine.touch();
  }

  function providerView(p) {
    const { machine, reasonCode, loginMethod } = entries[p];
    const { state, probing } = machine.get();
    return { state, reasonCode: state === 'unusable' ? reasonCode || 'TIMEOUT' : null, loginMethod, probing };
  }

  function summary() {
    const cfg = getConfig();
    return {
      provider: aiProviderOf(cfg),
      accepted: { gpt: aiAccepted(cfg, 'gpt'), gemini: aiAccepted(cfg, 'gemini') },
      providers: { gpt: providerView('gpt'), gemini: providerView('gemini') },
    };
  }

  return {
    ensure,
    runner,
    touch,
    summary,
    view() {
      const cfg = getConfig();
      return {
        ...summary(),
        models: { claude: [...ALLOWED_MODELS], gpt: [...AI_MODELS.gpt], gemini: [...AI_MODELS.gemini] },
        tasks: Object.fromEntries(AI_TASKS.map((task) => [task, aiTaskState(cfg, task)])),
      };
    },
    state: (p) => entries[p].machine.get().state,
    start() {
      sweepConversations({ ...base, config: getConfig() });
      const p = aiProviderOf(getConfig());
      return entries[p] && isActive(p) ? entries[p].machine.start() : Promise.resolve();
    },
    activate(p) {
      if (closed || !entries[p]) return;
      const { machine } = entries[p];
      Promise.resolve(machine.pending()).then(() => machine.recheck()).catch(() => { });
    },
    recheck: (p) => Promise.race([entries[p].machine.recheck(), delay(RECHECK_WAIT_MS)]),
    pending: () => Object.values(entries).map((e) => e.machine.pending()).filter(Boolean),
    async close(deadline) {
      closed = true;
      for (const e of Object.values(entries)) e.machine.close();
      const conversations = conversationsFor(dir);
      const stopAt = deadline - STOP_CLEANING_BEFORE_MS;
      for (;;) {
        await Promise.race([conversations.idle(), delay(Math.max(0, stopAt - Date.now()))]);
        if (running.size === 0 || Date.now() >= stopAt) break;
        await delay(25);
      }
      await conversations.stop();
    },
  };
}

module.exports = { createAiProviders, savedCheckCache };
