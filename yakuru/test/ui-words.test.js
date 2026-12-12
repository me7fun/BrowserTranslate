'use strict';
// 常見介面短字對照表（plans/imt-lite-ui-words.md）：查表函式與表本身
const test = require('node:test');
const assert = require('node:assert/strict');

const {
  UI_WORD_KINDS, UI_WORDS, UI_WORDS_BY_KIND, UI_NAMES_EXACT, UI_NAMES, UI_ARROWS,
  normalizeUiWord, splitUiArrows, lookupUiWord, keepCapsWord,
} = require('../ui-words');

const look = (text, kind = 'label', lang = 'zh-TW') => lookupUiWord(text, kind, lang);

test('介面字表：英文、專有名稱、日文的基本查詢', () => {
  const en = {
    Auto: '自動', Light: '淺色', Dark: '深色', Standard: '標準', Home: '首頁', LIVE: '直播', Save: '儲存', Talk: '討論',
    Appearance: '外觀', Previous: '上一個', Next: '下一個', More: '更多', Small: '小', Large: '大', Wide: '寬',
  };
  for (const [k, v] of Object.entries(en)) assert.equal(look(k), v, k);
  assert.equal(look('LINE'), 'LINE');
  assert.equal(look('YouTube'), 'YouTube');
  assert.equal(look('Discord'), 'Discord');
  const ja = { 'ホーム': '首頁', 'カート': '購物車', 'ログイン': '登入', '絞り込み': '篩選', '前へ': '上一個', '次へ': '下一個' };
  for (const [k, v] of Object.entries(ja)) assert.equal(look(k), v, k);
});

test('介面字表：正規化——頭尾空白／tab／換行、連續空白、大小寫、全形英數與空白、半形片假名', () => {
  assert.equal(look('  Save \n'), '儲存');
  assert.equal(look('\tHome\t'), '首頁');
  assert.equal(look('Sign   in'), '登入');
  assert.equal(look('Add\t to  cart'), '加入購物車');
  for (const s of ['AUTO', 'auto', 'AuTo']) assert.equal(look(s), '自動', s);
  assert.equal(look('Live'), '直播');
  assert.equal(look('Ａｕｔｏ'), '自動');
  assert.equal(look('Ｈｏｍｅ'), '首頁');
  assert.equal(look('Ｓｉｇｎ　ｉｎ'), '登入');
  assert.equal(look('ﾎｰﾑ'), '首頁');
  assert.equal(look('ｶｰﾄ'), '購物車');
});

test('介面字表：專有名稱回傳送來的原文（只去頭尾空白、壓連續空白；不改大小寫、不改全形半形）；LINE 只認全大寫', () => {
  assert.equal(look('LINE'), 'LINE');
  assert.equal(look(' LINE '), 'LINE');
  assert.equal(look('ＬＩＮＥ'), 'ＬＩＮＥ', '全形原樣回');
  for (const s of ['Line', 'line', 'Ｌｉｎｅ']) assert.equal(look(s), null, s);
  assert.equal(look('YouTube'), 'YouTube');
  assert.equal(look('YOUTUBE'), 'YOUTUBE');
  assert.equal(look('youtube'), 'youtube');
  assert.equal(look('  GitHub '), 'GitHub');
  assert.equal(look('Instagram'), 'Instagram');
  assert.equal(look('TikTok'), 'TikTok');
});

test('介面字表：kind 只有 nav／button／label 命中', () => {
  assert.deepEqual([...UI_WORD_KINDS], ['nav', 'button', 'label']);
  assert.ok(Object.isFrozen(UI_WORD_KINDS));
  for (const k of ['nav', 'button', 'label']) assert.equal(look('Auto', k), '自動', k);
  for (const k of ['heading', undefined, null, '', 'footer', 'NAV']) assert.equal(lookupUiWord('Auto', k, 'zh-TW'), null, String(k));
});

test('介面字表：目標語言只有 zh-TW 命中', () => {
  for (const lang of ['zh-CN', 'en', 'ja', 'ko', undefined, 'zh-tw']) assert.equal(lookupUiWord('Auto', 'label', lang), null, String(lang));
});

test('介面字表：不在表裡、多詞含表內字、帶標點、空白、原型屬性名、非字串 → null', () => {
  for (const s of ['Apply', 'Watch', 'Auto save', 'Home page', 'Save:', 'More...', 'More…', '', '   ', 'toString', 'constructor', 'valueOf', '__proto__', 'hasOwnProperty']) {
    assert.equal(look(s), null, JSON.stringify(s));
  }
  for (const v of [undefined, null, 1, {}, ['Auto']]) assert.equal(look(v), null, String(v));
});

test('介面字表：normalizeUiWord——非字串回空字串；lower:false 不轉小寫', () => {
  assert.equal(normalizeUiWord(null), '');
  assert.equal(normalizeUiWord(42), '');
  assert.equal(normalizeUiWord('  Ｓｉｇｎ　 In '), 'sign in');
  assert.equal(normalizeUiWord('  Ｓｉｇｎ　 In ', { lower: false }), 'Sign In');
  assert.equal(normalizeUiWord('ﾌｫﾛｰ中'), 'フォロー中');
});

test('介面字表：表結構——無原型、凍結、鍵都已正規化、值都是非空字串；筆數（英文 64＋日文 33、專有名稱 1＋6）', () => {
  assert.equal(Object.getPrototypeOf(UI_WORDS), null);
  assert.ok(Object.isFrozen(UI_WORDS));
  const keys = Object.keys(UI_WORDS);
  assert.equal(keys.length, 97);
  for (const k of keys) {
    assert.equal(normalizeUiWord(k), k, k);
    assert.equal(typeof UI_WORDS[k], 'string', k);
    assert.ok(UI_WORDS[k].trim() !== '', k);
  }
  assert.equal(keys.filter((k) => /^[a-z ]+$/.test(k)).length, 64, '英文 64 筆');
  assert.deepEqual([...UI_NAMES_EXACT], ['LINE']);
  assert.equal(UI_NAMES.size, 6);
  assert.ok(UI_NAMES.has('premium'));
  for (const n of UI_NAMES) assert.equal(normalizeUiWord(n), n, n);
  for (const n of [...UI_NAMES, 'line']) assert.ok(!(n in UI_WORDS), `${n} 不在一般表`);
});

// ---- plans/imt-lite-short-words.md：限定 kind 的字、頭尾箭頭、加字、全大寫單字 ----

test('限定 kind 的表：結構——無原型、凍結（內層也是）、只有 button 的 run；run 不在一般表', () => {
  assert.equal(Object.getPrototypeOf(UI_WORDS_BY_KIND), null);
  assert.ok(Object.isFrozen(UI_WORDS_BY_KIND));
  assert.deepEqual(Object.keys(UI_WORDS_BY_KIND), ['button']);
  assert.equal(Object.getPrototypeOf(UI_WORDS_BY_KIND.button), null);
  assert.ok(Object.isFrozen(UI_WORDS_BY_KIND.button));
  assert.deepEqual({ ...UI_WORDS_BY_KIND.button }, { run: '執行' });
  for (const t of Object.values(UI_WORDS_BY_KIND)) for (const k of Object.keys(t)) assert.equal(normalizeUiWord(k), k, k);
  assert.ok(!('run' in UI_WORDS), 'run 不在一般表');
  for (const s of ['toString', 'constructor', '__proto__']) assert.equal(look(s, 'button'), null, s);
});

test('限定 kind 的表：Run 只在 button 是「執行」；nav／label 照舊 null', () => {
  assert.equal(look('Run', 'button'), '執行');
  assert.equal(look(' RUN ', 'button'), '執行');
  assert.equal(look('Run', 'nav'), null);
  assert.equal(look('Run', 'label'), null);
  assert.equal(lookupUiWord('Run', 'heading', 'zh-TW'), null);
  assert.equal(lookupUiWord('Run', 'button', 'ja'), null);
});

test('箭頭拆解 splitUiArrows：頭尾連續的箭頭與空白原樣保留；只有箭頭、沒有箭頭、箭頭在中間 → null', () => {
  assert.deepEqual(splitUiArrows('Run ❯'), { lead: '', core: 'Run', trail: ' ❯' });
  assert.deepEqual(splitUiArrows('‹ Back'), { lead: '‹ ', core: 'Back', trail: '' });
  assert.deepEqual(splitUiArrows('» More «'), { lead: '» ', core: 'More', trail: ' «' });
  assert.deepEqual(splitUiArrows('Next >'), { lead: '', core: 'Next', trail: ' >' });
  assert.deepEqual(splitUiArrows('<< Prev'), { lead: '<< ', core: 'Prev', trail: '' });
  assert.equal(splitUiArrows('❯'), null, '只有箭頭');
  assert.equal(splitUiArrows('» «'), null, '只有箭頭與空白');
  assert.equal(splitUiArrows('Run'), null, '沒有箭頭');
  assert.equal(splitUiArrows('Home > Docs'), null, '箭頭在中間');
  assert.equal(splitUiArrows(''), null);
  assert.equal(splitUiArrows(null), null);
  assert.deepEqual([...UI_ARROWS], ['❯', '❮', '›', '‹', '»', '«', '→', '←', '▶', '◀', '▸', '◂', '➜', '➔', '⟩', '⟨', '>', '<']);
  assert.ok(Object.isFrozen(UI_ARROWS));
});

test('箭頭查表：核心詞命中 → 箭頭原樣接回；名稱 → 整段原文；限定 kind 的字也照 kind', () => {
  assert.equal(look('Run ❯', 'button'), '執行 ❯');
  assert.equal(look('Run ❯', 'nav'), null);
  assert.equal(look('Home ›', 'nav'), '首頁 ›');
  assert.equal(look('‹ Back', 'nav'), '‹ 返回');
  assert.equal(look('» More «', 'nav'), '» 更多 «');
  assert.equal(look('  Next   →  ', 'button'), '下一個 →', '先 keepText 再拆');
  assert.equal(look('ホーム ▶', 'nav'), '首頁 ▶');
  assert.equal(look('Ｈｏｍｅ ›', 'nav'), '首頁 ›', '核心詞照樣 NFKC');
  assert.equal(look('YouTube ›', 'nav'), 'YouTube ›');
  assert.equal(look('LINE →', 'nav'), 'LINE →');
  assert.equal(look('Line →', 'nav'), null, 'Line 不是名稱');
  assert.equal(lookupUiWord('Home ›', 'heading', 'zh-TW'), null, 'kind 條件照舊');
  assert.equal(lookupUiWord('Home ›', 'nav', 'en'), null, '目標語言條件照舊');
});

test('箭頭查表：照舊回 null——其他符號、核心詞不在表、只有箭頭、箭頭在中間', () => {
  for (const s of ['Save:', 'More...', 'More…', '+ Add', 'Learn more ›', '❯', '› ‹', 'Home > Docs', 'Run ❯ now']) {
    assert.equal(look(s, 'nav'), null, s);
    assert.equal(look(s, 'button'), null, s);
  }
});

test('加字：Bookmarks→書籤；Premium 是名稱（回原文、不改大小寫）', () => {
  assert.equal(look('Bookmarks', 'nav'), '書籤');
  assert.equal(look('Premium', 'nav'), 'Premium');
  assert.equal(look('premium', 'nav'), 'premium');
  assert.equal(look(' PREMIUM ', 'button'), 'PREMIUM');
  assert.equal(lookupUiWord('Premium', 'heading', 'zh-TW'), null);
});

test('全大寫單字 keepCapsWord：2–10 個 A–Z 回原文（不改全形半形，只去頭尾空白）', () => {
  const caps = (s, lang = 'zh-TW') => keepCapsWord(s, lang);
  assert.equal(caps('NASA'), 'NASA');
  assert.equal(caps(' NASA '), 'NASA');
  assert.equal(caps('ＮＡＳＡ'), 'ＮＡＳＡ');
  assert.equal(caps('OK'), 'OK');
  assert.equal(caps('ABCDEFGHIJ'), 'ABCDEFGHIJ', '10 個字母');
});

test('全大寫單字 keepCapsWord：其餘 null——大小寫混合、單一字母、超過 10 個、帶數字符號、多字、空白、非字串、其他目標語言', () => {
  const caps = (s, lang = 'zh-TW') => keepCapsWord(s, lang);
  for (const s of ['Nasa', 'nasa', 'N', 'ABCDEFGHIJK', 'AT&T', 'COVID-19', 'F1', '3D', 'NASA is here', 'NASA TV', '', '   ']) {
    assert.equal(caps(s), null, JSON.stringify(s));
  }
  for (const v of [undefined, null, 1, {}, ['NASA']]) assert.equal(caps(v), null, String(v));
  for (const lang of ['ja', 'zh-CN', 'en', undefined, 'zh-tw']) assert.equal(keepCapsWord('NASA', lang), null, String(lang));
});

test('介面字表：LANGUAGE（語言切換按鈕）→ 語言；大小寫、nav／button／label 都命中；目標不是繁中不用表', () => {
  for (const kind of ['nav', 'button', 'label']) assert.equal(look('LANGUAGE', kind), '語言', kind);
  assert.equal(look('Language'), '語言');
  assert.equal(look(' language '), '語言');
  assert.equal(look('LANGUAGE', 'label', 'ja'), null);
});
