'use strict';
// agy 每次都會留下對話：編號先記進待刪清單，結束後只清自己記過的編號（plans/yakuru-other-ai.md「對話紀錄」）

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { spawnOnce } = require('./claude');
const { cliEnv, requireDir, writeFileAtomic } = require('./ai-common');

const CONVERSATION_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const CLEAN_TIMEOUT_MS = 30 * 1000;
const isConversationId = (id) => typeof id === 'string' && CONVERSATION_ID_RE.test(id);

function brainDir(env, { platform = process.platform, homedir = os.homedir } = {}) {
  const given = (env || process.env)[platform === 'win32' ? 'USERPROFILE' : 'HOME'];
  const home = given === undefined ? homedir() : given;
  return typeof home === 'string' && path.isAbsolute(home) ? path.join(home, '.gemini', 'antigravity-cli', 'brain') : null;
}

function lstatIfExists(file) {
  try { return fs.lstatSync(file); } catch (e) {
    if (e.code === 'ENOENT') return null;
    throw e;
  }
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
  try { return await removeBrain(id, { env, signal }); } catch { return false; }
}

function createConversationList({ file, clean = cleanConversation }) {
  const active = new Set();
  const queued = new Set();
  let ids = null;
  let tail = Promise.resolve();
  let stopCtl = new AbortController();

  const load = () => {
    if (ids) return ids;
    let saved = null;
    try { saved = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { }
    ids = new Set(saved && Array.isArray(saved.ids) ? saved.ids.filter(isConversationId) : []);
    return ids;
  };
  const save = (log) => {
    try { writeFileAtomic(file, JSON.stringify({ ids: [...ids] })); } catch {
      log.warn(`[yakuru] ${new Date().toISOString()} 警告：Antigravity 對話的待刪清單寫不進檔案`);
    }
  };
  const enqueue = (id, ctx) => {
    if (queued.has(id)) return tail;
    queued.add(id);
    const { signal } = stopCtl;
    tail = tail.then(async () => {
      let ok = false;
      try { ok = !signal.aborted && await clean(id, { ...ctx, signal }); } catch { }
      queued.delete(id);
      if (ok) {
        load().delete(id);
        save(ctx.log);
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
      load().add(id);
      save(ctx.log);
      return true;
    },
    finish(id, ctx) {
      active.delete(id);
      return load().has(id) ? enqueue(id, ctx) : tail;
    },
    sweep(ctx) {
      for (const id of load()) if (!active.has(id)) enqueue(id, ctx);
      return tail;
    },
    idle: () => tail,
    stop() {
      stopCtl.abort();
      stopCtl = new AbortController();
      return tail;
    },
    ids: () => [...load()],
  };
}

const lists = new Map();
function conversationsFor(dir) {
  const file = path.join(requireDir(dir), 'agy', 'pending-conversations.json');
  if (!lists.has(file)) lists.set(file, createConversationList({ file }));
  return lists.get(file);
}

module.exports = { isConversationId, brainDir, cleanConversation, createConversationList, conversationsFor };
