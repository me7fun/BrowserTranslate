'use strict';
// 設定頁修改快取：網頁段落的 source 與改過的譯文檢查（plans/imt-lite-cache-edit.md）
const test = require('node:test');
const assert = require('node:assert/strict');
const { sourceOf, sourceEditable, validateEditedText, MAX_ITEM_CHARS } = require('../webpage');

const M = (n, s) => `⟦${n}⟧${s}⟦/${n}⟧`;

test('sourceOf：只帶有用的欄位；有標記才帶 keep；有標記就不帶 frag', () => {
  assert.deepEqual(sourceOf({ text: 'Hi' }, 'zh-TW'), { text: 'Hi', targetLang: 'zh-TW' });
  assert.deepEqual(sourceOf({ text: 'Hi', kind: 'nav', frag: true }, 'en', { thinking: true }), { text: 'Hi', targetLang: 'en', kind: 'nav', frag: true, thinking: true });
  assert.deepEqual(sourceOf({ text: M(1, 'a'), marks: 1, keep: [1], frag: true }, 'ja', { glossary: true }), { text: M(1, 'a'), targetLang: 'ja', marks: 1, keep: [1], glossary: true });
  assert.deepEqual(sourceOf({ text: 'x', keep: [1] }, 'zh-TW'), { text: 'x', targetLang: 'zh-TW' });
});

test('sourceEditable：只認得已知欄位', () => {
  assert.equal(sourceEditable({ text: 'a', targetLang: 'zh-TW', marks: 1, keep: [1], kind: 'nav', frag: true, thinking: true, glossary: true }), true);
  assert.equal(sourceEditable({ text: 'a', targetLang: 'zh-TW', reflow: 1 }), false);
  assert.equal(sourceEditable({ targetLang: 'zh-TW' }), false);
  assert.equal(sourceEditable(null), false);
  assert.equal(sourceEditable('a'), false);
});

test('validateEditedText：空白、太長、標記缺漏／重複／順序錯／標記外多字、keep 格空白 → 固定訊息；合格回 null', () => {
  const plain = { text: 'Hello', targetLang: 'zh-TW' };
  assert.equal(validateEditedText(plain, '你好'), null);
  assert.match(validateEditedText(plain, '  '), /空白/);
  assert.equal(validateEditedText({ ...plain, frag: true }, ''), null, '片段可以是空的');
  assert.match(validateEditedText(plain, 'x'.repeat(MAX_ITEM_CHARS * 4 + 1)), /太長/);
  assert.match(validateEditedText(plain, 1), /文字/);
  assert.match(validateEditedText({ ...plain, reflow: 1 }, '你好'), /格式/);

  const marked = { text: `${M(1, 'A')} ${M(2, 'brake')}`, targetLang: 'zh-TW', marks: 2, keep: [2] };
  assert.equal(validateEditedText(marked, `${M(1, '')}${M(2, '煞車')}`), null);
  assert.match(validateEditedText(marked, `${M(1, '一個')}煞車`), /⟦2⟧…⟦\/2⟧ 不見了或重複了/);
  assert.match(validateEditedText(marked, `${M(1, 'a')}${M(1, 'b')}${M(2, 'c')}`), /⟦1⟧…⟦\/1⟧/);
  assert.match(validateEditedText(marked, `${M(2, '煞車')}${M(1, '')}`), /順序/);
  assert.match(validateEditedText(marked, `${M(1, '煞車')}${M(2, '')}`), /第 2 個標記裡不能是空的/);
  assert.match(validateEditedText({ ...marked, keep: undefined }, `${M(1, 'a')}${M(2, 'b')}⟦3⟧`), /標記外不能有多的/);
  const secret = '機密的譯文';
  assert.ok(!validateEditedText(marked, secret).includes(secret), '訊息不回填送出的文字');
});
