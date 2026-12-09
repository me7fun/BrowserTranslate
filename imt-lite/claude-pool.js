'use strict';
// 預熱行程池（plans/imt-lite-speed.md 項目 D）：先把 claude 開好（--input-format stream-json，還沒送訊息）放著，
// 網頁翻譯來一批就交出一個，省下每批約 0.7 秒的啟動時間。
// - 一個行程只翻一批：交出去之後由 spawnOnce 全權管理（寫入訊息、關 stdin、結算、收尾、殺樹），池子不再碰它。
// - 依啟動條件（啟動方式＋引數＋額外環境變數＋工作目錄＝鍵）分組：同一頁的批次會在「一般」與「帶標記」
//   兩份系統提示之間交替，所以同時保留最多 MAX_GROUPS 組，每組各補到 size()。
//   組數已滿時出現新的條件：最久沒用的那組已閒置 EVICT_AFTER_MS 以上才讓位（例如改了模型）；
//   否則這一批不用池子、自己啟動（例如偶爾出現的第三種系統提示），不擠掉正在用的兩組。
//   模型、思考開關改變 → 舊組不再被拿，閒置 idleMs 後收掉（或被新組擠掉）。
// - 交出一個就把那組補到 size()；某組閒置 idleMs 沒人拿就整組結束、不再補，直到下一次 take。
// - 閒置中自己結束的行程只從池子移除、不立刻補（避免一直啟動、一直死的迴圈）；下一次 take 才補。
// - 閒置行程不放進伺服器的 children（那張表代表「進行中的工作」）；close() 負責把它們全部殺乾淨，伺服器關機時等它。
// - enabled 由伺服器決定：同一種輸入模式的啟動自檢通過才打開（見 server.js）；關掉時閒置的全部結束。

const claude = require('./claude');

const IDLE_MS = 5 * 60 * 1000;         // 閒置多久收掉
const MAX_SIZE = 4;                    // 每組最多預開幾個（每個約百 MB 級記憶體）
const MAX_GROUPS = 2;                  // 同時保留幾組啟動條件
const EVICT_AFTER_MS = 60 * 1000;      // 組數滿時，最久沒用的那組要閒置多久才讓位給新條件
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
  getSize = () => MAX_SIZE, idleMs = IDLE_MS, evictAfterMs = EVICT_AFTER_MS, log = defaultLog,
  killTree = claude.killTree, spawnChild = claude.spawnChild,
} = {}) {
  let enabled = false;
  let closed = false;
  const groups = new Map();      // 鍵 → { spec, idle:[行程（先開的在前）], timer }；Map 的順序＝最近使用的在後
  const killing = new Set();     // 正在殺樹的 Promise
  const stats = { spawned: 0, taken: 0, missed: 0, diedIdle: 0, bypassed: 0 };

  const size = () => {
    const n = Number(getSize());
    return Number.isFinite(n) ? Math.max(0, Math.min(MAX_SIZE, Math.floor(n))) : 0;
  };

  function kill(entry) {
    entry.detach();
    const p = (async () => {
      try { await killTree(entry.child, { log, spawnedAt: entry.spawnedAt }); } catch { /* 殺不掉也不影響其他行程 */ }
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
      log.warn(`[imt-lite] ${ts()} 預熱 claude 行程啟動失敗：${e.message}`);
      return false;
    }
    const { child, spawnedAt } = started;
    if (!child.pid) {
      child.once('error', () => {}); // 沒啟動起來（例如找不到執行檔）：error 事件稍後才到，吃掉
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
      if (g.idle.length) log.info(`[imt-lite] ${ts()} 預熱的 claude 行程閒置 ${Math.round(idleMs / 1000)} 秒，這組全部結束`);
      dropGroup(key);
    }, Math.max(0, idleMs));
    if (g.timer.unref) g.timer.unref();
  }

  // 交出一個同一組啟動條件的已開好行程：{ child, spawnedAt, out, err }；沒有就回 null（呼叫端自己啟動）。
  // 不論有沒有交出，都會把這組補到 size() 個（池子關著、已關閉時什麼都不做）。
  function take(want) {
    if (!enabled || closed) return null;
    const key = keyOf(want);
    let g = groups.get(key);
    if (g) {
      groups.delete(key); // 移到最後＝最近使用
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

  // 結束所有閒置行程、不再接受 take；回 Promise（全部殺完）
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
    enabled: () => enabled && !closed,
    close,
    idleCount: () => allIdle().length,
    idlePids: () => allIdle().map((e) => e.child.pid),
    groupCount: () => groups.size,
    stats: () => ({ ...stats }),
  };
}

module.exports = { createWarmPool, IDLE_MS, MAX_SIZE, MAX_GROUPS, EVICT_AFTER_MS, keyOf };
