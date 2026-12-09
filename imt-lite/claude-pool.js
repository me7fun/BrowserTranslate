'use strict';
// 預熱行程池（plans/imt-lite-speed.md 項目 D）：先把 claude 開好（--input-format stream-json，還沒送訊息）放著，
// 網頁翻譯來一批就交出一個，省下每批約 0.7 秒的啟動時間。
// - 一個行程只翻一批：交出去之後由 spawnOnce 全權管理（寫入訊息、關 stdin、結算、收尾、殺樹），池子不再碰它。
// - 池子只認一組啟動條件（啟動方式＋引數＋額外環境變數＋工作目錄＝鍵）：模型、目標語言用的系統提示、
//   思考開關一變，鍵就不同 → 閒置的全部結束，改開新的。
// - 交出一個就補到 size()；閒置 idleMs 沒人拿就全部結束、不再補，直到下一次 take。
// - 閒置中自己結束的行程只從池子移除、不立刻補（避免一直啟動、一直死的迴圈）；下一次 take 才補。
// - 閒置行程不放進伺服器的 children（那張表代表「進行中的工作」）；close() 負責把它們全部殺乾淨，伺服器關機時等它。
// - enabled 由伺服器決定：同一種輸入模式的啟動自檢通過才打開（見 server.js）；關掉時閒置的全部結束。

const claude = require('./claude');

const IDLE_MS = 5 * 60 * 1000;         // 閒置多久收掉
const MAX_SIZE = 4;                    // 最多預開幾個（每個約百 MB 級記憶體）
const MAX_IDLE_OUTPUT_BYTES = 64 * 1024; // 閒置中收到的輸出上限（正常是 0：init 要等訊息送出後才出現）

const defaultLog = {
  info: (...a) => console.log(...a),
  warn: (...a) => console.warn(...a),
};
const ts = () => new Date().toISOString();

function keyOf({ resolved, args, env, cwd }) {
  return JSON.stringify([resolved.command, resolved.prefixArgs, args, env || null, cwd || null]);
}

// getSize()：目前要預開幾個（呼叫端依設定算；會再夾在 0～MAX_SIZE）
function createWarmPool({
  getSize = () => MAX_SIZE, idleMs = IDLE_MS, log = defaultLog,
  killTree = claude.killTree, spawnChild = claude.spawnChild,
} = {}) {
  let enabled = false;
  let closed = false;
  let key = null;
  let spec = null;
  let idle = [];                 // 閒置中的行程（先開的在前）
  const killing = new Set();     // 正在殺樹的 Promise
  let idleTimer = null;
  let stats = { spawned: 0, taken: 0, missed: 0, diedIdle: 0 };

  const size = () => {
    const n = Number(getSize());
    return Number.isFinite(n) ? Math.max(0, Math.min(MAX_SIZE, Math.floor(n))) : 0;
  };

  function kill(entry) {
    entry.detach();
    const p = (async () => {
      try { await killTree(entry.child, { log, spawnedAt: entry.spawnedAt }); } catch { /* 下面只記一筆警告 */ }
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

  function drain() {
    const list = idle;
    idle = [];
    for (const e of list) kill(e);
    clearTimeout(idleTimer);
    idleTimer = null;
  }

  function spawnOne() {
    let started;
    try {
      started = spawnChild(spec);
    } catch (e) {
      log.warn(`[imt-lite] ${ts()} 預熱 claude 行程啟動失敗：${e.message}`);
      return false;
    }
    const { child, spawnedAt } = started;
    if (!child.pid) {
      child.once('error', () => {}); // 沒啟動起來（例如找不到執行檔）：error 事件稍後才到，吃掉
      return false;
    }
    stats.spawned += 1;
    const entry = { child, spawnedAt, key, out: [], err: [], bytes: 0 };
    const keep = (arr) => (chunk) => {
      entry.bytes += chunk.length;
      if (entry.bytes > MAX_IDLE_OUTPUT_BYTES) { removeIdle(entry); kill(entry); return; }
      arr.push(chunk);
    };
    const onOut = keep(entry.out);
    const onErr = keep(entry.err);
    const onClose = () => {
      if (removeIdle(entry)) {
        stats.diedIdle += 1;
        log.warn(`[imt-lite] ${ts()} 預熱的 claude 行程閒置中自己結束了（pid=${child.pid}）`);
      }
    };
    const onError = () => { /* 交給 close 處理 */ };
    child.stdout.on('data', onOut);
    child.stderr.on('data', onErr);
    child.once('close', onClose);
    child.on('error', onError);
    child.stdin.on('error', onError);
    entry.detach = () => {
      child.stdout.removeListener('data', onOut);
      child.stderr.removeListener('data', onErr);
      child.removeListener('close', onClose);
      // error 監聽留著：spawnOnce 只在沒有 pid 時處理 error，其他的 error 不能變成未處理例外
    };
    idle.push(entry);
    return true;
  }

  function removeIdle(entry) {
    const i = idle.indexOf(entry);
    if (i === -1) return false;
    idle.splice(i, 1);
    return true;
  }

  function refill() {
    const want = size();
    while (idle.length < want) {
      if (!spawnOne()) break;
    }
  }

  function touch() {
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => {
      idleTimer = null;
      if (idle.length) log.info(`[imt-lite] ${ts()} 預熱的 claude 行程閒置 ${Math.round(idleMs / 1000)} 秒，全部結束`);
      drain();
      key = null;
      spec = null;
    }, Math.max(0, idleMs));
    if (idleTimer.unref) idleTimer.unref();
  }

  // 交出一個同一組啟動條件的已開好行程：{ child, spawnedAt, out, err }；沒有就回 null（呼叫端自己啟動）。
  // 不論有沒有交出，都會補到 size() 個（池子關著、已關閉時什麼都不做）。
  function take(want) {
    if (!enabled || closed) return null;
    const k = keyOf(want);
    if (k !== key) {
      if (idle.length) log.info(`[imt-lite] ${ts()} 翻譯條件改變（模型、系統提示或環境），預熱的 claude 行程全部重開`);
      drain();
      key = k;
      spec = { resolved: want.resolved, args: want.args, env: want.env, cwd: want.cwd };
    }
    let got = null;
    while (idle.length) {
      const e = idle.shift();
      if (e.child.exitCode === null && e.child.signalCode === null) { got = e; break; }
      e.detach();
    }
    touch();
    if (got) {
      got.detach();
      stats.taken += 1;
    } else {
      stats.missed += 1;
    }
    refill();
    return got ? { child: got.child, spawnedAt: got.spawnedAt, out: got.out, err: got.err } : null;
  }

  function setEnabled(on) {
    const next = Boolean(on) && !closed;
    if (next === enabled) return;
    enabled = next;
    if (!enabled) { drain(); key = null; spec = null; }
  }

  // 結束所有閒置行程、不再接受 take；回 Promise（全部殺完）
  async function close() {
    closed = true;
    enabled = false;
    drain();
    key = null;
    spec = null;
    await Promise.allSettled([...killing]);
  }

  return {
    take,
    setEnabled,
    enabled: () => enabled && !closed,
    close,
    idleCount: () => idle.length,
    idlePids: () => idle.map((e) => e.child.pid),
    stats: () => ({ ...stats }),
  };
}

module.exports = { createWarmPool, IDLE_MS, MAX_SIZE, keyOf };
