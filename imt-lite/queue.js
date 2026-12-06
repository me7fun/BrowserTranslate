'use strict';
// FIFO 並行佇列：限制同時執行中的工作數，排隊筆數有上限。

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
    this.pending = []; // { taskFn, resolve, reject }
    this.closed = false;
    this.idleWaiters = [];
  }

  // 回傳 { promise, cancel }。cancel 只對還在排隊的工作有效。
  enqueue(taskFn) {
    if (this.closed) {
      return { promise: Promise.reject(new QueueError('SHUTTING_DOWN', MESSAGES.SHUTTING_DOWN)), cancel: () => false };
    }
    if (this.pending.length >= this.maxPending) {
      return { promise: Promise.reject(new QueueError('QUEUE_FULL', MESSAGES.QUEUE_FULL)), cancel: () => false };
    }
    let item;
    const promise = new Promise((resolve, reject) => {
      item = { taskFn, resolve, reject };
    });
    this.pending.push(item);
    const cancel = () => {
      const idx = this.pending.indexOf(item);
      if (idx === -1) return false; // 已開始或已結束
      this.pending.splice(idx, 1);
      item.reject(new QueueError('CANCELLED', MESSAGES.CANCELLED));
      return true;
    };
    this._pump();
    return { promise, cancel };
  }

  _pump() {
    while (this.active < this.maxConcurrency && this.pending.length > 0) {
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
