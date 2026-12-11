'use strict';
// 從還沒寫完的模型輸出裡挑出已經寫完的段落（plans/imt-lite-stream-partial.md）。
// 模型的輸出是 {"items":[{"id":"p0","text":"…"},{"id":"p1","text":"…"},…]}（前面可能有 ```json 圍欄）。
// extractItems(text, ids) 只回「從第一個開始連續、id 依序等於 ids[0]、ids[1]…」而且已經完整閉合的物件；
// 遇到形狀不對（id、text 不是字串）、順序不對、或還沒寫完就停在那裡，不猜。
// 最終結果仍由 makeWebpageValidator 整批驗證；這裡的結果只拿來先顯示。純函式。

// 找最外層物件的 "items" 陣列開頭（[ 之後的位置）；找不到回 -1。只認最外層物件自己的鍵（巢狀物件裡的 "items" 不算），
// 掃描時跳過字串內容、追蹤 {／[ 的深度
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

// text[i] 是 "：回對應的結尾 " 的位置；字串還沒寫完回 -1
function stringEnd(text, i) {
  for (let j = i + 1; j < text.length; j++) {
    const c = text[j];
    if (c === '\\') { j++; continue; }
    if (c === '"') return j;
  }
  return -1;
}

// text[i] 是 {：回對應的 } 的位置；還沒寫完回 -1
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
    if (typeof obj.id !== 'string' || typeof obj.text !== 'string') break;   // 多的欄位照 makeWebpageValidator 一樣不管
    if (obj.id !== ids[out.length]) break;
    out.push({ id: obj.id, text: obj.text });
    i = end + 1;
  }
  return out;
}

module.exports = { extractItems };
