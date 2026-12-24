'use strict';
// 測試用的收行程與殘留檢查；認行程一律用編號加建立時間（plans/done/yakuru-flaky-tests.md）
const fs = require('node:fs');
const claude = require('../claude');

const LIST_TIMEOUT_MS = 30000;
const FAST_KILL_WAIT_MS = 5000;
const POLL_MS = 25;
const GRACE_MS = 300;
const CLOCK_SLACK_MS = 100;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const timeText = (ms) => (Number.isFinite(ms) ? new Date(ms).toISOString() : '讀不到');

function pidExists(pid) {
  try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; }
}

async function fastKill(child) {
  if (child.exitCode !== null || child.signalCode !== null) return { clean: true };
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve({ clean: false }), FAST_KILL_WAIT_MS);
    child.once('close', () => { clearTimeout(timer); resolve({ clean: true }); });
    try { child.kill(); } catch { }
  });
}

function patientKillTree(child, opts = {}) {
  return claude.killTree(child, { ...opts, listTimeoutMs: LIST_TIMEOUT_MS });
}

const CLEAN_SHUTDOWN = { killTree: patientKillTree, shutdownWaitMs: 60000 };
const killTreeFor = (env = {}) => (env.FAKE_CLAUDE_MODE === 'hang' ? patientKillTree : fastKill);

function createPidWatch({
  listProcesses = claude.listProcesses, exists = pidExists, kill = (pid) => process.kill(pid),
  graceMs = GRACE_MS, pollMs = POLL_MS,
} = {}) {
  const lastAlive = new Map();
  let listing = null;

  function add(pid, aliveAt) {
    if (!Number.isInteger(pid) || pid <= 0) throw new Error(`行程編號不對：${pid}`);
    if (!Number.isFinite(aliveAt)) throw new Error(`pid ${pid} 沒有 aliveAt，無法分辨編號有沒有被重用`);
    lastAlive.set(pid, Math.max(aliveAt, lastAlive.get(pid) ?? -Infinity));
    return pid;
  }
  function addRows(rows) {
    for (const r of rows) add(r.pid, r.aliveAt);
    return rows;
  }
  function addPidFile(file) {
    const pids = fs.readFileSync(file, 'utf8').trim().split(/\s+/).map(Number);
    const aliveAt = fs.statSync(file).mtimeMs;
    return pids.map((pid) => add(pid, aliveAt));
  }
  function aliveAtOf(pid) {
    if (!lastAlive.has(pid)) throw new Error(`pid ${pid} 沒有登記過`);
    return lastAlive.get(pid);
  }

  async function takeList() {
    const startedAt = Date.now();
    try {
      const list = await listProcesses({ timeoutMs: LIST_TIMEOUT_MS });
      const byPid = new Map(list.map((p) => [p.pid, p]));
      if (!byPid.has(process.pid)) throw new Error('清單不完整，連測試自己都沒列到');
      return { byPid, startedAt, error: null };
    } catch (error) {
      return { byPid: new Map(), startedAt, error };
    }
  }
  function sharedList() {
    if (!listing) listing = takeList().finally(() => { listing = null; });
    return listing;
  }

  function isReused(pid, { byPid }) {
    const row = byPid.get(pid);
    return Boolean(row) && Number.isFinite(row.createdAt) && row.createdAt > aliveAtOf(pid) + CLOCK_SLACK_MS;
  }
  // 行程活著之後才開始列的完整清單裡沒有它＝已結束；編號可能還查得到（plans/done/yakuru-flaky-tests.md）
  const isMissing = (pid, snap) => !snap.byPid.has(pid) && snap.startedAt >= aliveAtOf(pid);
  const isGone = (pid, snap) => !snap.error && (isMissing(pid, snap) || isReused(pid, snap));
  function describe(pid, { byPid, error }) {
    const seen = `最後確認活著 ${timeText(aliveAtOf(pid))}`;
    if (error) return `pid ${pid}：編號仍存在，列行程失敗（${error.message}），${seen}`;
    const row = byPid.get(pid);
    if (!row) return `pid ${pid}：編號仍存在，但清單開始列的時候還沒有它，${seen}`;
    return `pid ${pid}：${row.name}，建立時間 ${timeText(row.createdAt)}，父編號 ${row.ppid}，${seen}`;
  }

  async function waitPids(pids, ms, label) {
    pids.forEach(aliveAtOf);
    const startedAt = Date.now();
    let left = pids.filter(exists);
    let firstList = null;
    while (left.length && Date.now() - startedAt < ms) {
      if (!firstList && Date.now() - startedAt >= graceMs) {
        firstList = sharedList().then((snap) => { left = left.filter((pid) => !isGone(pid, snap)); });
      }
      await sleep(pollMs);
      left = left.filter(exists);
    }
    if (!left.length) return;
    const last = await takeList();
    left = left.filter((pid) => exists(pid) && !isGone(pid, last));
    if (left.length) throw new Error(`${label}：等了 ${ms} ms 還有 ${left.length} 個行程\n${left.map((pid) => describe(pid, last)).join('\n')}`);
  }

  async function isGoneNow(pid) {
    const askedAt = Date.now();
    aliveAtOf(pid);
    if (!exists(pid)) return true;
    const snap = await takeList();
    return isGone(pid, snap) && !(snap.byPid.get(pid)?.createdAt > askedAt);
  }

  async function killIfSame(pid) {
    aliveAtOf(pid);
    if (!exists(pid)) return false;
    const snap = await sharedList();
    const row = snap.byPid.get(pid);
    if (!row || !Number.isFinite(row.createdAt) || row.createdAt > aliveAtOf(pid)) return false;
    try { kill(pid); return true; } catch { return false; }
  }

  return {
    add, addRows, addPidFile, killIfSame, isGoneNow,
    size: () => lastAlive.size,
    waitGone: (pid, ms = 5000, label = '行程應該已結束') => waitPids([pid], ms, label),
    waitAllGone: (ms = 30000, label = '所有行程都應該已結束') => waitPids([...lastAlive.keys()], ms, label),
  };
}

module.exports = { fastKill, patientKillTree, killTreeFor, CLEAN_SHUTDOWN, createPidWatch, pidExists, LIST_TIMEOUT_MS, CLOCK_SLACK_MS };
