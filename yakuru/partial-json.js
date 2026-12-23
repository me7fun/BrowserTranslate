'use strict';
// 從還沒寫完的模型輸出裡挑出已經寫完的段落（plans/imt-lite-stream-partial.md）。

function itemsStart(text) {
  let i = 0;
  let depth = 0;
  const n = text.length;
  while (i < n) {
    const c = text[i];
    if (c === '"') {
      const end = stringEnd(text, i);
      if (end === -1) return -1;
      if (depth === 1 && text.slice(i, end + 1) === '"items"') {
        let j = end + 1;
        while (j < n && /\s/.test(text[j])) j++;
        if (text[j] !== ':') { i = end + 1; continue; }
        j++;
        while (j < n && /\s/.test(text[j])) j++;
        if (j >= n) return -1;
        return text[j] === '[' ? j + 1 : -1;
      }
      i = end + 1;
      continue;
    }
    if (c === '{' || c === '[') depth++;
    else if (c === '}' || c === ']') depth--;
    i++;
  }
  return -1;
}

function stringEnd(text, i) {
  for (let j = i + 1; j < text.length; j++) {
    const c = text[j];
    if (c === '\\') { j++; continue; }
    if (c === '"') return j;
  }
  return -1;
}

function objectEnd(text, i) {
  let depth = 0;
  for (let j = i; j < text.length; j++) {
    const c = text[j];
    if (c === '"') {
      const e = stringEnd(text, j);
      if (e === -1) return -1;
      j = e;
      continue;
    }
    if (c === '{') depth++;
    else if (c === '}') {
      depth--;
      if (depth === 0) return j;
    }
  }
  return -1;
}

function extractItems(text, ids) {
  const out = [];
  if (typeof text !== 'string' || !Array.isArray(ids) || ids.length === 0) return out;
  let i = itemsStart(text);
  if (i === -1) return out;
  while (out.length < ids.length) {
    while (i < text.length && /[\s,]/.test(text[i])) i++;
    if (i >= text.length || text[i] !== '{') break;
    const end = objectEnd(text, i);
    if (end === -1) break;
    let obj;
    try { obj = JSON.parse(text.slice(i, end + 1)); } catch { break; }
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) break;
    if (typeof obj.id !== 'string' || typeof obj.text !== 'string') break;
    if (obj.id !== ids[out.length]) break;
    out.push({ id: obj.id, text: obj.text });
    i = end + 1;
  }
  return out;
}

module.exports = { extractItems };
