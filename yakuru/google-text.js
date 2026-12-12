'use strict';
// Google 翻譯的純文字共用層（plans/yakuru-google-all-tasks.md）：反白、輸入框、寫作輔助的「翻譯」、影片字幕、直播字幕
// 選了「Google 翻譯」（models.<用途>＝'google'、live.engine＝'google'）時共用。網頁翻譯有自己的路線（webpage.js），只共用錯誤表。
//
// - translatePlain(google, texts, { targetLang, signal, timeoutMs, urgent, stats }) → 同順序的譯文陣列：
//   - 空白的位置不送、回 null；Google 回空白或解不回來的位置也是 null（呼叫端決定怎麼補）。
//   - 沒有 ⟦ ⟧ 的段 → toHtml 後用 html 格式（先走主端點，被擋的機會較低）；本來就含 ⟦ 或 ⟧ 的段 → text 格式（同網頁翻譯的規則：
//     ⟦k⟧ 在 html 裡會被當成標記）。只有 html 那組的結果過 fromHtml；text 那組原樣使用（fromHtml 遇到文字裡的 ⟦⟧ 或 <> 會回 null）。
//     兩組依序送（同一次呼叫同時最多一組在途），共用同一個期限。
//   - 目標 zh-TW：兩組的主翻譯都做完之後，各組含簡體字的段再送一次（sl=zh-CN、tl=zh-TW，格式和原請求相同），只轉一輪；
//     轉換失敗、逾時、時限已用完、結果解不回來 → 保留原譯文（不讓整批失敗）；取消、關機往外丟。
//   - 錯誤原樣往外丟（GOOGLE_UNAVAILABLE｜GOOGLE_RATE_LIMITED｜GOOGLE_BAD_RESPONSE｜TIMEOUT｜CANCELLED｜SHUTTING_DOWN）。
//   - urgent:true → 等 Google 名額時插到一般請求（網頁、影片字幕）前面（google-translate.js）。
// - GOOGLE_PUBLIC：三個 GOOGLE_* 的 [HTTP 狀態, 固定訊息]，各功能併進自己的 PUBLIC_ERRORS（網頁翻譯也用這一份）。
// - sameLanguage(src, target)：Whisper 的語言代碼（ja、en、zh…）和目標語言是不是同一種（直播的 PLaMo 與 Google 路線共用）。
// 不記 log（呼叫端只記代碼、字數、毫秒）。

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
  // raw：Google 回的一段 → 譯文或 null（html 那組拆標籤、解碼；src 給 fromHtml 判斷原文的黏字）
  const conv = (g, raw, src) => {
    if (typeof raw !== 'string') return null;
    const dst = g.html ? fromHtml(raw, targetLang, src) : raw;
    return isBlank(dst) ? null : dst;
  };
  // 第一輪：兩組的主翻譯依序送完（錯誤往外丟）；簡轉繁是選用步驟，放在主翻譯全部做完之後，才不會吃掉後一組的時限
  for (const g of groups) {
    const remaining = deadline - Date.now();
    if (remaining <= 0) throw codeError('TIMEOUT', 'Google 翻譯超過時限');
    const format = g.html ? 'html' : 'text';
    const got = await google.translateBatch(g.list.map((i) => (g.html ? toHtml(texts[i]) : texts[i])), { targetLang, signal, timeoutMs: remaining, format, ...extra });
    g.list.forEach((i, k) => { out[i] = conv(g, Array.isArray(got) ? got[k] : undefined, texts[i]); });
  }
  if (targetLang !== 'zh-TW') return out;
  // 第二輪（目標 zh-TW）：各組含簡體的段再轉一輪；失敗、逾時、時限已用完 → 保留原譯文（只有取消、關機往外丟）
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
      continue;   // 轉換失敗：保留原譯文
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
