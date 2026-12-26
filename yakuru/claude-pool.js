'use strict';
// 預熱行程池（plans/imt-lite-speed.md 項目 D）：先把 claude 開好（--input-format stream-json，還沒送訊息）放著，網頁翻譯來一批就交出一個。

const claude = require('./claude');

const IDLE_MS = 5 * 60 * 1000;
const MAX_SIZE = 4;
const MAX_GROUPS = 2;
const EVICT_AFTER_MS = 60 * 1000;
const MAX_IDLE_OUTPUT_BYTES = 64 * 1024;

const defaultLog = {
  info: (...a) => console.log(...a),
  warn: (...a) => console.warn(...a),
};
const ts = () => new Date().toISOString();

function keyOf({ resolved, args, env, cwd }) {
  return JSON.stringify([resolved.command, resolved.prefixArgs, args, env || null, cwd || null]);
}

function createWarmPool({
  getSize = () => MAX_SIZE, idleMs = IDLE_MS, evictAfterMs = EVICT_AFTER_MS, log = defaultLog,
  killTree = claude.killTree, spawnChild = claude.spawnChild,
} = {}) {
  let enabled = false;
  let closed = false;
  const groups = new Map();
  const killing = new Set();
  const stats = { spawned: 0, taken: 0, missed: 0, diedIdle: 0, bypassed: 0 };

  const size = () => {
    const n = Number(getSize());
    return Number.isFinite(n) ? Math.max(0, Math.min(MAX_SIZE, Math.floor(n))) : 0;
  };

  function kill(entry) {
    entry.detach();
    const p = (async () => {
      try { await killTree(entry.child, { log, spawnedAt: entry.spawnedAt }); } catch { }
      if (entry.child.exitCode === null && entry.child.signalCode === null) {
        await new Promise((r) => {
          const t = setTimeout(r, 2000);
          entry.child.once('close', () => { clearTimeout(t); r(); });
        });
      }
    })();
    killing.add(p);
    p.finally(() => killing.delete(p));
    return p;
  }

  function dropGroup(key) {
    const g = groups.get(key);
    if (!g) return;
    groups.delete(key);
    clearTimeout(g.timer);
    for (const e of g.idle) kill(e);
    g.idle = [];
  }

  function dropAll() {
    for (const key of [...groups.keys()]) dropGroup(key);
  }

  function removeIdle(g, entry) {
    const i = g.idle.indexOf(entry);
    if (i === -1) return false;
    g.idle.splice(i, 1);
    return true;
  }

  function spawnOne(g) {
    let started;
    try {
      started = spawnChild(g.spec);
    } catch (e) {
      log.warn(`[yakuru] ${ts()} 預熱 claude 行程啟動失敗：${e.message}`);
      return false;
    }
    const { child, spawnedAt } = started;
    if (!child.pid) {
      child.once('error', () => {});
      return false;
    }
    stats.spawned += 1;
    const entry = { child, spawnedAt, out: [], err: [], bytes: 0 };
    const keep = (arr) => (chunk) => {
      entry.bytes += chunk.length;
      if (entry.bytes > MAX_IDLE_OUTPUT_BYTES) { removeIdle(g, entry); kill(entry); return; }
      arr.push(chunk);
    };
    const onOut = keep(entry.out);
    const onErr = keep(entry.err);
    const onClose = () => {
      if (removeIdle(g, entry)) {
        stats.diedIdle += 1;
        log.warn(`[yakuru] ${ts()} 預熱的 claude 行程閒置中自己結束了（pid=${child.pid}）`);
      }
    };
    const onError = () => { };
    child.stdout.on('data', onOut);
    child.stderr.on('data', onErr);
    child.once('close', onClose);
    child.on('error', onError);
    child.stdin.on('error', onError);
    entry.detach = () => {
      child.stdout.removeListener('data', onOut);
      child.stderr.removeListener('data', onErr);
      child.removeListener('close', onClose);
    };
    g.idle.push(entry);
    return true;
  }

  function refill(g) {
    const want = size();
    while (g.idle.length < want) {
      if (!spawnOne(g)) break;
    }
  }

  function touch(key, g) {
    clearTimeout(g.timer);
    g.timer = setTimeout(() => {
      if (groups.get(key) !== g) return;
      if (g.idle.length) log.info(`[yakuru] ${ts()} 預熱的 claude 行程閒置 ${Math.round(idleMs / 1000)} 秒，這組全部結束`);
      dropGroup(key);
    }, Math.max(0, idleMs));
    if (g.timer.unref) g.timer.unref();
  }

  function take(want) {
    if (!enabled || closed) return null;
    const key = keyOf(want);
    let g = groups.get(key);
    if (g) {
      groups.delete(key);
      groups.set(key, g);
    } else {
      if (groups.size >= MAX_GROUPS) {
        const oldestKey = groups.keys().next().value;
        if (Date.now() - groups.get(oldestKey).lastUsed < evictAfterMs) { stats.bypassed += 1; return null; }
        dropGroup(oldestKey);
      }
      g = { spec: { resolved: want.resolved, args: want.args, env: want.env, cwd: want.cwd }, idle: [], timer: null, lastUsed: 0 };
      groups.set(key, g);
    }
    g.lastUsed = Date.now();
    let got = null;
    while (g.idle.length) {
      const e = g.idle.shift();
      if (e.child.exitCode === null && e.child.signalCode === null) { got = e; break; }
      e.detach();
    }
    touch(key, g);
    if (got) {
      got.detach();
      stats.taken += 1;
    } else {
      stats.missed += 1;
    }
    refill(g);
    return got ? { child: got.child, spawnedAt: got.spawnedAt, out: got.out, err: got.err } : null;
  }

  function setEnabled(on) {
    const next = Boolean(on) && !closed;
    if (next === enabled) return;
    enabled = next;
    if (!enabled) dropAll();
  }

  // 計費來源變了就叫這個（plans/yakuru-api-credit.md「做法」5）：連組一起丟，因為補行程用的是建組時留下的環境，分組的鍵又看不出「值是 undefined」的差別
  function dropIdle() {
    dropAll();
  }

  async function close() {
    closed = true;
    enabled = false;
    dropAll();
    await Promise.allSettled([...killing]);
  }

  const allIdle = () => [...groups.values()].flatMap((g) => g.idle);
  return {
    take,
    setEnabled,
    dropIdle,
    enabled: () => enabled && !closed,
    close,
    idleCount: () => allIdle().length,
    idlePids: () => allIdle().map((e) => e.child.pid),
    groupCount: () => groups.size,
    stats: () => ({ ...stats }),
  };
}

module.exports = { createWarmPool, IDLE_MS, MAX_SIZE, MAX_GROUPS, EVICT_AFTER_MS, keyOf };
