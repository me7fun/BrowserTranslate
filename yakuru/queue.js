'use strict';
// FIFO 並行佇列：限制同時執行中的工作數，排隊筆數有上限。
// 優先權：urgent 的工作排在等待清單最前面（urgent 之間照到達順序），而且允許臨時多跑 1 個
// （啟動條件 active < maxConcurrency + 1）；一般工作仍是 active < maxConcurrency，不會用到臨時名額。

const DEFAULT_MAX_PENDING = 20;

class QueueError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'QueueError';
    this.code = code;
  }
}

const MESSAGES = {
  QUEUE_FULL: '排隊中的翻譯太多了，請稍後再試',
  SHUTTING_DOWN: '伺服器正在關閉，不再接受翻譯',
  CANCELLED: '排隊中的翻譯已取消（用戶端已中斷連線）',
};

class TaskQueue {
  constructor({ maxConcurrency = 2, maxPending = DEFAULT_MAX_PENDING } = {}) {
    this.maxConcurrency = Math.max(1, maxConcurrency | 0);
    this.maxPending = maxPending;
    this.active = 0;
    this.pending = []; // { taskFn, resolve, reject, urgent, seq }
    this.seq = 0;      // 到達序號：降回一般時照它回到原本的位置
    this.closed = false;
    this.idleWaiters = [];
  }

  // 回傳 { promise, cancel, promote, demote }。cancel 只對還在排隊的工作有效；
  // promote 把還在排隊的工作改成 urgent 並移到最前面（已開始、已結束、已取消回 false）；
  // demote 把還在排隊的 urgent 降回一般、照到達順序回到一般工作之間（已開始、已結束、已取消回 false）。
  // urgent 一樣受 maxPending 限制。
  enqueue(taskFn, { urgent = false } = {}) {
    if (this.closed) {
      return { promise: Promise.reject(new QueueError('SHUTTING_DOWN', MESSAGES.SHUTTING_DOWN)), cancel: () => false, promote: () => false, demote: () => false };
    }
    if (this.pending.length >= this.maxPending) {
      return { promise: Promise.reject(new QueueError('QUEUE_FULL', MESSAGES.QUEUE_FULL)), cancel: () => false, promote: () => false, demote: () => false };
    }
    let item;
    const promise = new Promise((resolve, reject) => {
      item = { taskFn, resolve, reject, urgent: urgent === true, seq: this.seq++ };
    });
    if (item.urgent) this._insertUrgent(item);
    else this.pending.push(item);
    const cancel = () => {
      const idx = this.pending.indexOf(item);
      if (idx === -1) return false; // 已開始或已結束
      this.pending.splice(idx, 1);
      item.reject(new QueueError('CANCELLED', MESSAGES.CANCELLED));
      return true;
    };
    const promote = () => {
      const idx = this.pending.indexOf(item);
      if (idx === -1) return false; // 已開始、已結束或已取消
      if (!item.urgent) {
        this.pending.splice(idx, 1);
        item.urgent = true;
        this._insertUrgent(item);
      }
      this._pump();
      return true;
    };
    const demote = () => {
      const idx = this.pending.indexOf(item);
      if (idx === -1) return false; // 已開始、已結束或已取消
      if (item.urgent) {
        this.pending.splice(idx, 1);
        item.urgent = false;
        this._insertNormal(item);
      }
      return true;
    };
    this._pump();
    return { promise, cancel, promote, demote };
  }

  // 一般工作照到達序號排（排在所有 urgent 之後）
  _insertNormal(item) {
    let i = 0;
    while (i < this.pending.length && (this.pending[i].urgent || this.pending[i].seq < item.seq)) i += 1;
    this.pending.splice(i, 0, item);
  }

  // urgent 排在所有 urgent 之後、第一個一般工作之前
  _insertUrgent(item) {
    let i = 0;
    while (i < this.pending.length && this.pending[i].urgent) i += 1;
    this.pending.splice(i, 0, item);
  }

  _pump() {
    while (this.pending.length > 0) {
      // urgent 都在最前面：最前面是一般工作時，後面也不會有 urgent
      const limit = this.pending[0].urgent ? this.maxConcurrency + 1 : this.maxConcurrency;
      if (this.active >= limit) break;
      const item = this.pending.shift();
      this.active += 1;
      let p;
      try {
        p = Promise.resolve(item.taskFn());
      } catch (err) {
        p = Promise.reject(err);
      }
      // 名額等 taskFn 的 Promise 結束才釋放
      p.then(item.resolve, item.reject).finally(() => {
        this.active -= 1;
        this._pump();
        this._checkIdle();
      });
    }
  }

  _checkIdle() {
    if (this.active === 0 && this.pending.length === 0) {
      const waiters = this.idleWaiters.splice(0);
      for (const w of waiters) w();
    }
  }

  setConcurrency(n) {
    this.maxConcurrency = Math.max(1, n | 0);
    this._pump();
  }

  getStats() {
    return { active: this.active, pending: this.pending.length, maxConcurrency: this.maxConcurrency };
  }

  // 拒絕之後的 enqueue、結束排隊中的全部；回傳等執行中工作都結束的 Promise
  shutdown() {
    this.closed = true;
    const items = this.pending.splice(0);
    for (const item of items) item.reject(new QueueError('SHUTTING_DOWN', MESSAGES.SHUTTING_DOWN));
    return new Promise((resolve) => {
      if (this.active === 0) resolve();
      else this.idleWaiters.push(resolve);
    });
  }
}

module.exports = { TaskQueue, QueueError, DEFAULT_MAX_PENDING };
