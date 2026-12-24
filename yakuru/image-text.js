'use strict';
/*
 圖片翻譯「Claude 只收整頁文字」（plans/yakuru-image-one-pipeline.md 第 2 節）：組輸入、解碼輸出、載入提示。沒寫在計畫裡的規則：
 - 編號以第一次出現的為準，之後重複的丟掉；空白、過長、不是字串的譯文也丟掉。丟掉的和缺的一樣算沒翻成（missing）。
 - 錯誤訊息會進重試提示：只講規則，不帶模型回的內容。
 - 改提示詞要換 IMAGE_TEXT_VERSION 與檔名（它在快取鍵裡）。
 */

const fs = require('node:fs');
const path = require('node:path');

const { runClaudeJson } = require('./claude');
const { LANG_NAMES, safeJson } = require('./subtitles');

const IMAGE_TEXT_VERSION = 'image-text-v1';
const PROMPT_FILE = path.join(__dirname, 'prompts', `${IMAGE_TEXT_VERSION}.md`);
const MAX_DST_CHARS = 2000;
const THINKING_OFF_ENV = Object.freeze({ MAX_THINKING_TOKENS: '0' });

const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

let promptCache = null;
function loadTextSystemPrompt() {
  if (promptCache === null) promptCache = fs.readFileSync(PROMPT_FILE, 'utf8');
  return promptCache;
}

function buildTextPrompt(items, targetLang) {
  return [
    `請把 <input> 中從同一頁圖片讀出來的文字翻譯成「${LANG_NAMES[targetLang] || targetLang}」（targetLang = ${targetLang}），依照系統指示只輸出 JSON。`,
    '<input>', safeJson({ targetLang, items: items.map((b) => ({ id: b.id, text: b.src })) }), '</input>',
  ].join('\n');
}

function decodeTextOutput(raw, ids) {
  if (!isPlainObject(raw) || !Array.isArray(raw.items)) throw new Error('輸出必須是 {"items":[[編號,"譯文"], …]}');
  const wanted = new Set(ids);
  const dst = new Map();
  let dropped = 0;
  for (const e of raw.items) {
    const ok = Array.isArray(e) && e.length === 2 && wanted.has(e[0]) && !dst.has(e[0])
      && typeof e[1] === 'string' && e[1].trim() !== '' && e[1].length <= MAX_DST_CHARS;
    if (ok) dst.set(e[0], e[1]); else dropped += 1;
  }
  if (wanted.size > 0 && dst.size === 0) {
    throw new Error(`沒有任何一筆合格：每筆必須是 [編號,"譯文"]，編號和輸入相同，譯文不可空白、最多 ${MAX_DST_CHARS} 字元`);
  }
  return { dst, dropped, missing: wanted.size - dst.size };
}

function directRunner({ settings, timeoutMs, signal }) {
  return (call) => runClaudeJson({
    ...call, model: settings.models.image, timeoutMs, signal, config: settings,
    ...(settings.image && settings.image.thinking === true ? {} : { env: THINKING_OFF_ENV }),
  });
}

module.exports = {
  IMAGE_TEXT_VERSION, MAX_DST_CHARS, THINKING_OFF_ENV, loadTextSystemPrompt, buildTextPrompt, decodeTextOutput, directRunner,
};
