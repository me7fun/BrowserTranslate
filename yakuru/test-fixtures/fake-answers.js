'use strict';
// 假的 codex／agy 共用的譯文：依提示裡的 <input> 決定是哪一個用途（plans/yakuru-other-ai.md「測試」）

const MARK_RE = /⟦\/?\d{1,3}⟧/g;

function inputOf(prompt) {
  const m = prompt.match(/<input>\n([\s\S]*?)\n<\/input>/);
  return m ? JSON.parse(m[1]) : {};
}

function answer(prompt, { dropMarks = false } = {}) {
  const input = inputOf(prompt);
  const first = prompt.split('\n')[0];
  const t = (s) => `譯:${dropMarks ? s.replace(MARK_RE, '') : s}`;
  if (input.speakers) return { entries: input.speakers.map((s) => ({ source: s, target: `名${s}` })) };
  if (input.work) return { entries: [[input.work, '作品譯名'], ['MJ', '小美']] };
  if (input.items) return { items: input.items.map((it) => ({ id: it.id, text: t(it.text) })) };
  if (typeof input.text === 'string') {
    if (first.includes('使用者在網頁輸入框')) return { translation: t(input.text), sameLang: false };
    if (first.includes('使用者在寫作輔助面板')) return { text: t(input.text) };
    return { kind: 'text', translation: t(input.text) };
  }
  if (typeof input.title === 'string' && !input.cues) return { work: process.env.FAKE_AI_WORK || null };
  return { cues: (input.cues || []).map((c) => ({ id: c.id, text: t(c.text) })) };
}

module.exports = { inputOf, answer };
