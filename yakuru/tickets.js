'use strict';

const crypto = require('node:crypto');

const MAX_TICKETS = 64;
const RESULT_TTL_MS = 5 * 60 * 1000;
const ORPHAN_MS = 60 * 1000;
const SWEEP_MS = 10 * 1000;
const TICKET_ID_RE = /^[0-9a-f]{24}$/;

const defaultRandomId = () => crypto.randomBytes(12).toString('hex');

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

  const tickets = new Map();
  const waiters = new Set();
  let reserved = 0;
  let closed = false;
  let sweepTimer = null;

  const lookup = (id, kind) => {
    const t = tickets.get(id);
    return t && (kind === undefined || t.kind === kind) ? t : undefined;
  };

  const hasResult = (id, kind) => {
    const t = lookup(id, kind);
    return !t || t.state !== 'pending';
  };

  function wake(id) {
    for (const w of [...waiters]) if (w.ids.has(id)) w.finish();
  }

  function progressVersion(t) {
    if (!t || t.state !== 'pending' || !t.progress) return 0;
    try {
      const p = t.progress();
      return p && Number.isInteger(p.version) ? p.version : 0;
    } catch { return 0; }
  }

  function hasNewProgress(ids, seen, kind) {
    if (!seen) return false;
    return ids.some((id) => progressVersion(lookup(id, kind)) > (seen[id] || 0));
  }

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
    if (tickets.get(ticket.id) !== ticket) return;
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
      try { ticket.cancel(); } catch { }
    }
    remove(ticket.id);
  }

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

  function reserve(scopeKind) {
    if (stats().pending + reserved >= maxTickets) return null;
    reserved += 1;
    let used = false;
    return {
      issue(job) {
        if (used) throw new Error('這個保留位置已經用過了');
        used = true;
        reserved -= 1;
        while (tickets.size >= maxTickets && evictOne()) { }
        const t = now();
        const ticket = {
          id: newId(), state: 'pending', value: undefined, error: undefined,
          cancel: job.cancel || null, promote: job.promote || null,
          kind: scopeKind !== undefined ? scopeKind : (job.kind ?? null),
          createdAt: t, lastSeenAt: t, settledAt: null, collected: false,
          progress: typeof job.progress === 'function' ? job.progress : null,
        };
        tickets.set(ticket.id, ticket);
        if (ticket.progress && typeof job.onProgress === 'function') {
          try { job.onProgress(() => wakeProgress(ticket.id)); } catch { }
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
        try { t.promote(); } catch { }
      }
    }
  }

  function touch(ids, kind) {
    const t = now();
    for (const id of ids) {
      const ticket = lookup(id, kind);
      if (ticket) ticket.lastSeenAt = t;
    }
  }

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

  function markCollected(ids, kind) {
    for (const id of ids) {
      const t = lookup(id, kind);
      if (t && t.state !== 'pending') t.collected = true;
    }
  }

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
