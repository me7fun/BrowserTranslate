'use strict';
/* 提示快取閘門（plans/yakuru-api-credit.md「實作補充」）：用 API 額度時，同一份固定說明先送一批把快取建好，其餘等它的回應開始再送，才不會每批各付一次寫入價。
   createCacheGate() → { turn({ model, systemPrompt, signal }) }；每台伺服器一份，一次呼叫拿一個 turn：
     enter(lease, renew) → 可以送的時候回 lease（等過就用 renew() 重拿）；等待中被中止也會立刻回來，由呼叫者看 signal
     sawLine(line)       CLI 的每行輸出；看到回應開始就放行同組
     leave(ok)           這一批結束，可重複叫；沒開始就結束也放行同組，因失敗（不是中止）的話同組暫時不再等 */

// 官方的有效期是 5 分鐘、從請求送出起算、每次讀到就延長（https://platform.claude.com/docs/en/build-with-claude/prompt-caching），留半分鐘餘裕
const CACHE_TTL_MS = 4.5 * 60 * 1000;
// 只是第一批遲遲沒開始時的保底，不是正常路徑：平常等到回應開始就放行（plans/yakuru-api-credit.md「實作補充」）
const MAX_START_WAIT_MS = 8000;
// Haiku 等了也省不到錢（plans/yakuru-api-credit.md「實作補充」）
const NOT_WORTH_WAITING = new Set(['haiku']);
// 帶 --include-partial-messages 時的事件（https://code.claude.com/docs/en/agent-sdk/streaming-output）；init 與錯誤外殼不算開始
const RESPONSE_EVENTS = new Set(['message_start', 'content_block_start', 'content_block_delta']);

function isResponseStart(line) {
  let msg;
  try { msg = JSON.parse(line); } catch { return false; }
  return Boolean(msg && msg.type === 'stream_event' && msg.event && RESPONSE_EVENTS.has(msg.event.type));
}

function createCacheGate({
  now = Date.now, setTimer = setTimeout, clearTimer = clearTimeout, ttlMs = CACHE_TTL_MS, maxWaitMs = MAX_START_WAIT_MS,
} = {}) {
  const groups = new Map();

  function groupOf(key) {
    for (const [k, g] of groups) if (k !== key && !g.leader && g.readyUntil <= now() && g.failedUntil <= now()) groups.delete(k);
    if (!groups.has(key)) groups.set(key, { readyUntil: 0, failedUntil: 0, leader: null, waiters: new Set() });
    return groups.get(key);
  }

  function release(group) {
    for (const wake of [...group.waiters]) wake();
  }

  function waitForStart(group, ms, signal) {
    return new Promise((resolve) => {
      const wake = () => {
        clearTimer(timer);
        group.waiters.delete(wake);
        if (signal) signal.removeEventListener('abort', wake);
        resolve();
      };
      const timer = setTimer(wake, ms);
      group.waiters.add(wake);
      if (signal) signal.addEventListener('abort', wake, { once: true });
    });
  }

  function turn({ model, systemPrompt, signal }) {
    let entered = false;
    let pass = null;
    const keyOf = (lease) => (lease && lease.source === 'credit' ? JSON.stringify([model, systemPrompt, lease.gen, lease.bare === true]) : null);

    function markStarted() {
      if (!pass || pass.started) return;
      pass.started = true;
      const group = groupOf(pass.key);
      group.readyUntil = Math.max(group.readyUntil, pass.sentAt + ttlMs);
      group.failedUntil = 0;
      group.leader = null;
      release(group);
    }

    function leave(ok = false) {
      if (!pass) return;
      if (ok) markStarted();
      const mine = pass;
      pass = null;
      if (signal) signal.removeEventListener('abort', onAbort);
      const group = groups.get(mine.key);
      if (!group || group.leader !== mine) return;
      group.leader = null;
      // 第一批沒開始就失敗（API 過載、金鑰無效）時，再一批批試只會讓錯誤一波波才出現（plans/yakuru-api-credit.md「實作補充」）
      if (!mine.started && !(signal && signal.aborted)) group.failedUntil = now() + ttlMs;
      release(group);
    }

    function onAbort() { leave(false); }

    function send(key, group, lead) {
      pass = { key, sentAt: now(), started: false };
      if (!lead) return;
      group.leader = pass;
      if (signal) signal.addEventListener('abort', onAbort, { once: true });
    }

    async function enter(first, renew) {
      if (entered || NOT_WORTH_WAITING.has(model) || (signal && signal.aborted)) return first;
      entered = true;
      const since = now();
      let lease = first;
      for (let key = keyOf(lease); key; key = keyOf(lease)) {
        const group = groupOf(key);
        const ready = group.readyUntil > now();
        if (ready || !group.leader) { send(key, group, !ready && group.failedUntil <= now()); return lease; }
        const left = maxWaitMs - (now() - Math.min(since, group.leader.sentAt));
        if (left > 0) {
          await waitForStart(group, left, signal);
          if (signal && signal.aborted) return lease;
          lease = renew();
          if (keyOf(lease) !== key) continue;
        }
        send(key, group, false);
        return lease;
      }
      return lease;
    }

    return { enter, leave, sawLine: (line) => { if (pass && !pass.started && isResponseStart(line)) markStarted(); } };
  }

  return { turn };
}

module.exports = { createCacheGate, CACHE_TTL_MS, MAX_START_WAIT_MS };
