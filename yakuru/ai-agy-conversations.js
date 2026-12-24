'use strict';
// agy 每次都會留下對話：編號先記進待刪清單，結束後只清自己記過的編號（plans/yakuru-other-ai.md「對話紀錄」）

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { spawnOnce } = require('./claude');
const { cliEnv, requireDir, writeFileAtomic } = require('./ai-common');

const CONVERSATION_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const CLEAN_TIMEOUT_MS = 30 * 1000;
const RUNNING_GRACE_MS = 10 * 60 * 1000;
const FINISHED_GRACE_MS = 60 * 1000;
const UNKNOWN_TIME = 0;
const isConversationId = (id) => typeof id === 'string' && CONVERSATION_ID_RE.test(id);

function agyDir(env, { platform = process.platform, homedir = os.homedir } = {}) {
  const given = (env || process.env)[platform === 'win32' ? 'USERPROFILE' : 'HOME'];
  const home = given === undefined ? homedir() : given;
  return typeof home === 'string' && path.isAbsolute(home) ? path.join(home, '.gemini', 'antigravity-cli') : null;
}

function brainDir(env, deps) {
  const base = agyDir(env, deps);
  return base && path.join(base, 'brain');
}

function lstatIfExists(file) {
  try { return fs.lstatSync(file); } catch (e) {
    if (e.code === 'ENOENT') return null;
    throw e;
  }
}

function conversationFiles(id, env) {
  const base = agyDir(env);
  if (!base) throw new Error('推不出家目錄');
  const dir = path.join(base, 'conversations');
  let names;
  try { names = fs.readdirSync(dir); } catch (e) {
    if (e.code === 'ENOENT') return [];
    throw e;
  }
  return names.filter((name) => {
    const lower = name.toLowerCase();
    return lower === id || lower.startsWith(`${id}.`) || lower.startsWith(`${id}-`);
  }).map((name) => path.join(dir, name));
}

// 只看檔案、不跟進連結；資料夾的時間不算，刪到一半失敗也會改到它（plans/yakuru-other-ai.md「實作時定案」）
function newestChange(target) {
  const found = lstatIfExists(target);
  if (!found) return -Infinity;
  if (found.isFile()) return found.mtimeMs;
  if (!found.isDirectory()) return -Infinity;
  return fs.readdirSync(target).reduce((newest, name) => Math.max(newest, newestChange(path.join(target, name))), -Infinity);
}

function lastChanged(id, env) {
  const files = conversationFiles(id, env);
  const brain = brainDir(env);
  const parent = lstatIfExists(brain);
  if (parent && !parent.isDirectory()) throw new Error('brain 不是資料夾');
  return Math.max(...[...files, path.join(brain, id)].map(newestChange));
}

// clean 只刪對話檔，原文還在 brain/<編號>：只刪自己那一個真的資料夾，是連結或名稱對不上就不碰（plans/yakuru-other-ai.md「實作時定案」）
async function removeBrain(id, { env, signal }) {
  const brain = brainDir(env);
  if (!brain) return false;
  const parent = lstatIfExists(brain);
  if (!parent) return true;
  if (!parent.isDirectory()) return false;
  const target = path.join(brain, id);
  const found = lstatIfExists(target);
  if (!found) return true;
  if (!found.isDirectory()) return false;
  if (fs.realpathSync.native(target) !== path.join(fs.realpathSync.native(brain), id)) return false;
  if (signal && signal.aborted) return false;
  await fs.promises.rm(target, { recursive: true });
  return lstatIfExists(target) === null;
}

async function cleanConversation(id, { config, resolveCommand, env, log, killTree, track, signal, cwd, timeoutMs = CLEAN_TIMEOUT_MS }) {
  if (!isConversationId(id)) return false;
  let resolved;
  try { resolved = resolveCommand(config); } catch { return false; }
  const r = await spawnOnce({
    resolved, args: ['conversations', 'clean', '--yes', id], timeoutMs, env: cliEnv(env), log, killTree, track, signal, cwd, maxOutputBytes: 256 * 1024,
  });
  if (r.kind !== 'exit') return false;
  if (r.code !== 0 && !`${r.stdout}\n${r.stderr}`.includes(`conversation "${id}" not found`)) return false;
  try {
    if (conversationFiles(id, env).length > 0) return false;
    return await removeBrain(id, { env, signal });
  } catch { return false; }
}

function createConversationList({ file, clean = cleanConversation, now = Date.now }) {
  const active = new Set();
  const queued = new Set();
  let untilOf = null;
  let tail = Promise.resolve();
  let stopCtl = new AbortController();

  const load = () => {
    if (untilOf) return untilOf;
    let saved = null;
    try { saved = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { }
    let fallback = UNKNOWN_TIME;
    try { fallback = fs.statSync(file).mtimeMs + FINISHED_GRACE_MS; } catch { }
    const times = (saved && saved.until) || {};
    const ids = saved && Array.isArray(saved.ids) ? saved.ids.filter(isConversationId) : [];
    untilOf = new Map(ids.map((id) => [id, Number.isFinite(times[id]) ? times[id] : fallback]));
    return untilOf;
  };
  const save = (log) => {
    const saved = { ids: [...untilOf.keys()] };
    if (untilOf.size > 0) saved.until = Object.fromEntries(untilOf);
    try { writeFileAtomic(file, JSON.stringify(saved)); } catch {
      log.warn(`[yakuru] ${new Date().toISOString()} 警告：Antigravity 對話的待刪清單寫不進檔案`);
    }
  };
  // 時間點之後還有變動＝使用者接著用了這筆對話，整筆留給使用者（plans/yakuru-other-ai.md「實作時定案」）
  const cleanUnlessUsed = async (id, ctx) => {
    const until = load().get(id);
    if (ctx.signal.aborted || until === UNKNOWN_TIME) return 'kept';
    if (lastChanged(id, ctx.env) > until) return 'used';
    return await clean(id, ctx) ? 'cleaned' : 'kept';
  };
  const enqueue = (id, ctx) => {
    if (queued.has(id)) return tail;
    queued.add(id);
    const { signal } = stopCtl;
    tail = tail.then(async () => {
      let outcome = 'kept';
      try { outcome = await cleanUnlessUsed(id, { ...ctx, signal }); } catch { }
      queued.delete(id);
      if (outcome !== 'kept') {
        load().delete(id);
        save(ctx.log);
        if (outcome === 'used') ctx.log.info(`[yakuru] ${new Date().toISOString()} 有一筆 Antigravity 對話後來又被用過，留著不清`);
      } else {
        ctx.log.warn(`[yakuru] ${new Date().toISOString()} 警告：有一筆 Antigravity 對話沒清掉，下次啟動再清`);
      }
    });
    return tail;
  };

  return {
    add(id, ctx) {
      if (!isConversationId(id)) return false;
      active.add(id);
      load().set(id, now() + RUNNING_GRACE_MS);
      save(ctx.log);
      return true;
    },
    finish(id, ctx) {
      active.delete(id);
      if (!load().has(id)) return tail;
      load().set(id, now() + FINISHED_GRACE_MS);
      save(ctx.log);
      return enqueue(id, ctx);
    },
    sweep(ctx) {
      for (const id of load().keys()) if (!active.has(id)) enqueue(id, ctx);
      return tail;
    },
    idle: () => tail,
    stop() {
      stopCtl.abort();
      stopCtl = new AbortController();
      return tail;
    },
    ids: () => [...load().keys()],
  };
}

const lists = new Map();
function conversationsFor(dir) {
  const file = path.join(requireDir(dir), 'agy', 'pending-conversations.json');
  if (!lists.has(file)) lists.set(file, createConversationList({ file }));
  return lists.get(file);
}

module.exports = { isConversationId, brainDir, cleanConversation, createConversationList, conversationsFor };
