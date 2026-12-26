'use strict';
// Google 翻譯的純文字共用層（plans/yakuru-google-all-tasks.md）：反白、輸入框、寫作輔助的「翻譯」、影片字幕、直播字幕選了 Google 翻譯時共用。

const { toHtml, fromHtml, looksSimplified } = require('./google-html');

const GOOGLE_PUBLIC = Object.freeze({
  GOOGLE_UNAVAILABLE: [502, 'Google 翻譯目前無法使用'],
  GOOGLE_RATE_LIMITED: [503, 'Google 翻譯限制了請求次數，請稍後再試'],
  GOOGLE_BAD_RESPONSE: [502, 'Google 翻譯的回應格式不正確'],
});

const sameLanguage = (src, target) => typeof src === 'string' && typeof target === 'string'
  && src.toLowerCase() === target.split('-')[0].toLowerCase();

const MARK_RE = /[⟦⟧]/;
const isBlank = (s) => typeof s !== 'string' || s.trim() === '';
const codeError = (code, message) => Object.assign(new Error(message || code), { code });

async function translatePlain(google, texts, { targetLang, signal, timeoutMs, urgent = false, stats } = {}) {
  if (!Array.isArray(texts)) throw new TypeError('texts 必須是陣列');
  const out = texts.map(() => null);
  const idx = [];
  texts.forEach((t, i) => { if (!isBlank(t)) idx.push(i); });
  if (!idx.length) return out;
  if (!google || typeof google.translateBatch !== 'function') throw codeError('GOOGLE_UNAVAILABLE', 'Google 翻譯無法使用');
  const deadline = Date.now() + timeoutMs;
  const groups = [
    { list: idx.filter((i) => !MARK_RE.test(texts[i])), html: true },
    { list: idx.filter((i) => MARK_RE.test(texts[i])), html: false },
  ].filter((g) => g.list.length);
  const extra = { ...(urgent ? { urgent: true } : {}), ...(stats ? { stats } : {}) };
  const aborted = () => Boolean(signal && signal.aborted);
  const conv = (g, raw, src) => {
    if (typeof raw !== 'string') return null;
    const dst = g.html ? fromHtml(raw, targetLang, src) : raw;
    return isBlank(dst) ? null : dst;
  };
  for (const g of groups) {
    const remaining = deadline - Date.now();
    if (remaining <= 0) throw codeError('TIMEOUT', 'Google 翻譯超過時限');
    const format = g.html ? 'html' : 'text';
    const got = await google.translateBatch(g.list.map((i) => (g.html ? toHtml(texts[i]) : texts[i])), { targetLang, signal, timeoutMs: remaining, format, ...extra });
    g.list.forEach((i, k) => { out[i] = conv(g, Array.isArray(got) ? got[k] : undefined, texts[i]); });
  }
  if (targetLang !== 'zh-TW') return out;
  for (const g of groups) {
    const simp = g.list.filter((i) => out[i] !== null && looksSimplified(out[i]));
    const left = deadline - Date.now();
    if (!simp.length || left <= 0) continue;
    const format = g.html ? 'html' : 'text';
    let again;
    try {
      again = await google.translateBatch(simp.map((i) => (g.html ? toHtml(out[i]) : out[i])), { targetLang: 'zh-TW', sourceLang: 'zh-CN', signal, timeoutMs: left, format, ...extra });
    } catch (e) {
      if (aborted() || (e && (e.code === 'CANCELLED' || e.code === 'SHUTTING_DOWN'))) throw e;
      continue;
    }
    if (aborted()) throw codeError('CANCELLED', '翻譯已取消');
    simp.forEach((i, k) => {
      const c = conv(g, Array.isArray(again) ? again[k] : undefined, out[i]);
      if (c !== null) out[i] = c;
    });
  }
  return out;
}

module.exports = { GOOGLE_PUBLIC, sameLanguage, translatePlain };
