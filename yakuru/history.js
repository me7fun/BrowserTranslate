'use strict';

class TranslationHistory {
  constructor(capacity = 20) {
    this.capacity = capacity;
    this.items = new Array(capacity);
    this.next = 0;
    this.size = 0;
    this.seq = 0;
  }

  add(entry) {
    this.seq += 1;
    const record = {
      id: this.seq,
      timestamp: new Date().toISOString(),
      task: entry.task,
      model: entry.model,
      count: entry.count,
      durationMs: entry.durationMs,
      cached: Boolean(entry.cached),
      retried: Boolean(entry.retried),
      ok: Boolean(entry.ok),
      error: entry.ok ? null : { code: entry.error?.code || 'UNKNOWN', message: entry.error?.message || '' },
    };
    // 圖片翻譯走漫畫路線（plans/yakuru-manga-two-stage.md）才多這個欄位；其他紀錄的形狀和以前相同
    if (entry.route === 'manga') record.route = 'manga';
    this.items[this.next] = record;
    this.next = (this.next + 1) % this.capacity;
    this.size = Math.min(this.size + 1, this.capacity);
    return record;
  }

  list() {
    const out = [];
    for (let i = 1; i <= this.size; i++) {
      out.push({ ...this.items[(this.next - i + this.capacity) % this.capacity] });
    }
    return out;
  }
}

module.exports = { TranslationHistory };
