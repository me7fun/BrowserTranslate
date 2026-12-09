'use strict';
// 號碼牌表：交件時發號碼牌、取件時憑號碼牌領結果（純邏輯；時間、計時器、亂數都可注入，不綁字幕）。
// 一張號碼牌 = { id, state: 'pending'|'done'|'error', value|error, cancel, promote,
//               createdAt, lastSeenAt, settledAt, collected }
// - reserve() 先保留位置（還在等的＋保留中的不超過上限；只算數不淘汰），拿到工作後 issue(job)
//   發號碼牌（滿了這時才淘汰），或 release() 還回去（不淘汰任何號碼牌）。
// - 結果保存 RESULT_TTL_MS；還在等的超過 ORPHAN_MS 沒人問（touch）就當成 drop。每 SWEEP_MS 掃一次。
// - 滿載時淘汰順序：已結束且已被領過的（最舊先）→ 已結束沒被領過的（最舊先）；還在等的不淘汰。
// 號碼牌 id 是秘密等級的隨機值：呼叫端的 log 只印數量，不印 id。
// 種類（kind）：issue(job) 的 job.kind 記在號碼牌上（沒給是 null）。forKind(kind) 回傳只看得到
// 該種類號碼牌的同一張表：別種類的號碼牌在 wait／drop／promote／touch／peek／markCollected
// 裡一律當作不認得（unknown），不會被取消、升級、延後回收或標成已領。
// 不經 forKind 的呼叫照舊看得到所有號碼牌（行為與加入種類前相同）。上限與回收是整張表共用的。

const crypto = require('node:crypto');

const MAX_TICKETS = 64;
const RESULT_TTL_MS = 5 * 60 * 1000;
const ORPHAN_MS = 60 * 1000;
const SWEEP_MS = 10 * 1000;
const TICKET_ID_RE = /^[0-9a-f]{24}$/;

const defaultRandomId = () => crypto.randomBytes(12).toString('hex');

// 計時器不讓行程因為它而留著（測試注入的假計時器回傳數字，沒有 unref）
function unrefTimer(t) {
  if (t && typeof t.unref === 'function') t.unref();
  return t;
}

function createTicketTable({
  now = Date.now,
  setTimer = setTimeout,
  clearTimer = clearTimeout,
  randomId = defaultRandomId,
  limits = {},
} = {}) {
  const maxTickets = limits.maxTickets ?? MAX_TICKETS;
  const resultTtlMs = limits.resultTtlMs ?? RESULT_TTL_MS;
  const orphanMs = limits.orphanMs ?? ORPHAN_MS;
  const sweepMs = limits.sweepMs ?? SWEEP_MS;

  const tickets = new Map(); // id → ticket（Map 保留插入順序）
  const waiters = new Set(); // { ids: Set, finish }
  let reserved = 0;
  let closed = false;
  let sweepTimer = null;

  // kind === undefined：不分種類；否則只認同種類的號碼牌（別種類的當作不存在）
  const lookup = (id, kind) => {
    const t = tickets.get(id);
    return t && (kind === undefined || t.kind === kind) ? t : undefined;
  };

  const hasResult = (id, kind) => {
    const t = lookup(id, kind);
    return !t || t.state !== 'pending'; // 不認得（unknown）本身就是結果
  };

  function wake(id) {
    for (const w of [...waiters]) if (w.ids.has(id)) w.finish();
  }

  // 還在等的號碼牌目前的進度版本（沒有進度回 0）
  function progressVersion(t) {
    if (!t || t.state !== 'pending' || !t.progress) return 0;
    try {
      const p = t.progress();
      return p && Number.isInteger(p.version) ? p.version : 0;
    } catch { return 0; }
  }

  // 有一張號碼牌的進度比這次取件看過的新（seen 沒給＝舊取件，不看進度）
  function hasNewProgress(ids, seen, kind) {
    if (!seen) return false;
    return ids.some((id) => progressVersion(lookup(id, kind)) > (seen[id] || 0));
  }

  // 進度變了：只叫醒「帶了 seen、而且看過的版本比現在舊」的取件；舊取件、看過這個版本的不叫
  function wakeProgress(id) {
    const t = tickets.get(id);
    const v = progressVersion(t);
    if (!v) return;
    for (const w of [...waiters]) {
      if (w.seen && w.ids.has(id) && v > (w.seen[id] || 0)) w.finish();
    }
  }

  function remove(id) {
    if (!tickets.delete(id)) return;
    wake(id);
  }

  function settle(ticket, ok, payload) {
    if (tickets.get(ticket.id) !== ticket) return; // 已被 drop／回收／淘汰
    ticket.state = ok ? 'done' : 'error';
    if (ok) ticket.value = payload;
    else ticket.error = payload;
    ticket.settledAt = now();
    ticket.cancel = null;
    ticket.promote = null;
    ticket.progress = null;
    wake(ticket.id);
  }

  function dropTicket(ticket) {
    if (ticket.state === 'pending' && ticket.cancel) {
      try { ticket.cancel(); } catch { /* 取消失敗也照樣移除 */ }
    }
    remove(ticket.id);
  }

  // 淘汰一張可淘汰的；回傳是否有淘汰
  function evictOne() {
    let best = null;
    for (const t of tickets.values()) {
      if (t.state === 'pending') continue;
      if (!best
        || (t.collected && !best.collected)
        || (t.collected === best.collected && t.settledAt < best.settledAt)) best = t;
    }
    if (!best) return false;
    remove(best.id);
    return true;
  }

  function sweep() {
    sweepTimer = null;
    if (closed) return;
    const t = now();
    for (const ticket of [...tickets.values()]) {
      if (ticket.state === 'pending') {
        if (t - ticket.lastSeenAt >= orphanMs) dropTicket(ticket);
      } else if (t - ticket.settledAt >= resultTtlMs) {
        remove(ticket.id);
      }
    }
    armSweep();
  }

  function armSweep() {
    if (!closed && !sweepTimer) sweepTimer = unrefTimer(setTimer(sweep, sweepMs));
  }

  function newId() {
    let id;
    do { id = randomId(); } while (tickets.has(id));
    return id;
  }

  // 保留一個位置；沒位置回 null。這裡只算數、不淘汰：已結束的號碼牌都可淘汰，所以
  // 「還在等的＋保留中的 < 上限」就保證 issue 時有空位或有可淘汰的；真正淘汰延到 issue
  // （交件快取命中／當場失敗會 release，不發號碼牌，就不該犧牲別人還沒領的結果）。
  // scopeKind：forKind() 保留的位置一律記成那個種類；不經 forKind 時用 job.kind（沒給是 null）
  function reserve(scopeKind) {
    if (stats().pending + reserved >= maxTickets) return null;
    reserved += 1;
    let used = false;
    return {
      // job = { promise, cancel, promote, kind? }；回傳號碼牌 id
      issue(job) {
        if (used) throw new Error('這個保留位置已經用過了');
        used = true;
        reserved -= 1;
        // 依當下狀態淘汰（不綁預留時看到的那張）。還在等的只經由 issue 增加，reserve 的條件保證
        // 這裡一定騰得出來；萬一騰不出來仍照發（翻譯已啟動，不能發不出號碼牌），暫時超過上限一張。
        while (tickets.size >= maxTickets && evictOne()) { /* 淘汰到有空位 */ }
        const t = now();
        const ticket = {
          id: newId(), state: 'pending', value: undefined, error: undefined,
          cancel: job.cancel || null, promote: job.promote || null,
          kind: scopeKind !== undefined ? scopeKind : (job.kind ?? null),
          createdAt: t, lastSeenAt: t, settledAt: null, collected: false,
          // 部分進度（網頁翻譯「翻好一段先顯示」；字幕、圖片沒有）：progress() → { attempt, version, items } | null
          progress: typeof job.progress === 'function' ? job.progress : null,
        };
        tickets.set(ticket.id, ticket);
        if (ticket.progress && typeof job.onProgress === 'function') {
          try { job.onProgress(() => wakeProgress(ticket.id)); } catch { /* 註冊失敗：只是不會提早叫醒 */ }
        }
        Promise.resolve(job.promise).then((v) => settle(ticket, true, v), (e) => settle(ticket, false, e));
        return ticket.id;
      },
      release() {
        if (used) return;
        used = true;
        reserved -= 1;
      },
    };
  }

  // 任何一張已有結果（含不認得）、之後有結果、等滿 waitMs、signal 中止、或表關閉時 resolve
  // kind：只認同種類（forKind 用）；別種類的號碼牌當作不認得，也就是「已有結果」，立刻 resolve
  // seen（選填）：{ 號碼牌: 看過的進度版本 }；給了的話，有一張的進度比它新也算「有結果」（現在就有或之後變了都算）
  function wait(ids, waitMs, signal, kind, seen) {
    return new Promise((resolve) => {
      if (closed || !(waitMs > 0) || (signal && signal.aborted) || ids.some((id) => hasResult(id, kind))
        || hasNewProgress(ids, seen, kind)) {
        resolve();
        return;
      }
      let timer = null;
      const w = { ids: new Set(ids), seen: seen || null, finish: null };
      w.finish = () => {
        if (!waiters.delete(w)) return;
        clearTimer(timer);
        if (signal) signal.removeEventListener('abort', w.finish);
        resolve();
      };
      waiters.add(w);
      timer = unrefTimer(setTimer(w.finish, waitMs));
      if (signal) signal.addEventListener('abort', w.finish, { once: true });
    });
  }

  // 不認得的略過；回傳實際丟掉幾張
  // 以下各函式的 kind 參數同 wait：undefined＝不分種類，否則別種類的號碼牌一律略過
  function drop(ids, kind) {
    let n = 0;
    for (const id of ids) {
      const t = lookup(id, kind);
      if (!t) continue;
      dropTicket(t);
      n += 1;
    }
    return n;
  }

  function promote(ids, kind) {
    for (const id of ids) {
      const t = lookup(id, kind);
      if (t && t.state === 'pending' && t.promote) {
        try { t.promote(); } catch { /* 升級失敗不影響其他 */ }
      }
    }
  }

  // 標記「被問過」（延後沒人問的回收）
  function touch(ids, kind) {
    const t = now();
    for (const id of ids) {
      const ticket = lookup(id, kind);
      if (ticket) ticket.lastSeenAt = t;
    }
  }

  // 目前狀態：{ id, state: 'pending'|'done'|'error'|'unknown', value?, error? }，順序同 ids
  function peek(ids, kind) {
    return ids.map((id) => {
      const t = lookup(id, kind);
      if (!t) return { id, state: 'unknown' };
      if (t.state === 'done') return { id, state: 'done', value: t.value };
      if (t.state === 'error') return { id, state: 'error', error: t.error };
      if (t.progress) {
        let p = null;
        try { p = t.progress(); } catch { p = null; }
        if (p) return { id, state: 'pending', progress: p };
      }
      return { id, state: 'pending' };
    });
  }

  // 已結束的號碼牌出現在某次真的送出的取件回應裡 → 「已被領過」（滿載時優先淘汰）
  function markCollected(ids, kind) {
    for (const id of ids) {
      const t = lookup(id, kind);
      if (t && t.state !== 'pending') t.collected = true;
    }
  }

  // 只看得到 kind 這個種類的同一張表（stats／close 是整張表的）
  function forKind(kind) {
    if (typeof kind !== 'string' || kind === '') throw new TypeError('kind 必須是非空字串');
    return {
      kind,
      reserve: () => reserve(kind),
      wait: (ids, waitMs, signal, seen) => wait(ids, waitMs, signal, kind, seen),
      drop: (ids) => drop(ids, kind),
      promote: (ids) => promote(ids, kind),
      touch: (ids) => touch(ids, kind),
      peek: (ids) => peek(ids, kind),
      markCollected: (ids) => markCollected(ids, kind),
      stats,
    };
  }

  function stats() {
    let pending = 0;
    for (const t of tickets.values()) if (t.state === 'pending') pending += 1;
    return { total: tickets.size, pending, settled: tickets.size - pending, reserved };
  }

  // 關機：叫醒所有等待中的取件（照當時狀態回應）、停掉回收計時器。工作之後結束仍會更新狀態。
  function close() {
    closed = true;
    if (sweepTimer) { clearTimer(sweepTimer); sweepTimer = null; }
    for (const w of [...waiters]) w.finish();
  }

  armSweep();
  return { reserve: () => reserve(), wait, drop, promote, touch, peek, markCollected, stats, close, forKind };
}

module.exports = {
  MAX_TICKETS,
  RESULT_TTL_MS,
  ORPHAN_MS,
  SWEEP_MS,
  TICKET_ID_RE,
  createTicketTable,
};
