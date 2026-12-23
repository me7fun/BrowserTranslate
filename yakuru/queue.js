'use strict';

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
    this.pending = [];
    this.seq = 0;
    this.closed = false;
    this.idleWaiters = [];
  }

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
      if (idx === -1) return false;
      this.pending.splice(idx, 1);
      item.reject(new QueueError('CANCELLED', MESSAGES.CANCELLED));
      return true;
    };
    const promote = () => {
      const idx = this.pending.indexOf(item);
      if (idx === -1) return false;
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
      if (idx === -1) return false;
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

  _insertNormal(item) {
    let i = 0;
    while (i < this.pending.length && (this.pending[i].urgent || this.pending[i].seq < item.seq)) i += 1;
    this.pending.splice(i, 0, item);
  }

  _insertUrgent(item) {
    let i = 0;
    while (i < this.pending.length && this.pending[i].urgent) i += 1;
    this.pending.splice(i, 0, item);
  }

  _pump() {
    while (this.pending.length > 0) {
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
