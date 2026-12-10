'use strict';
// 常見介面短字對照表（plans/imt-lite-ui-words.md）：查表函式與表本身
const test = require('node:test');
const assert = require('node:assert/strict');

const { UI_WORD_KINDS, UI_WORDS, UI_NAMES_EXACT, UI_NAMES, normalizeUiWord, lookupUiWord } = require('../ui-words');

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

test('介面字表：表結構——無原型、凍結、鍵都已正規化、值都是非空字串；筆數（英文 62＋日文 33、專有名稱 1＋5）', () => {
  assert.equal(Object.getPrototypeOf(UI_WORDS), null);
  assert.ok(Object.isFrozen(UI_WORDS));
  const keys = Object.keys(UI_WORDS);
  assert.equal(keys.length, 95);
  for (const k of keys) {
    assert.equal(normalizeUiWord(k), k, k);
    assert.equal(typeof UI_WORDS[k], 'string', k);
    assert.ok(UI_WORDS[k].trim() !== '', k);
  }
  assert.equal(keys.filter((k) => /^[a-z ]+$/.test(k)).length, 62, '英文 62 筆');
  assert.deepEqual([...UI_NAMES_EXACT], ['LINE']);
  assert.equal(UI_NAMES.size, 5);
  for (const n of UI_NAMES) assert.equal(normalizeUiWord(n), n, n);
  for (const n of [...UI_NAMES, 'line']) assert.ok(!(n in UI_WORDS), `${n} 不在一般表`);
});
