'use strict';
// Google html 模式的轉換（plans/imt-lite-google-html.md）
const test = require('node:test');
const assert = require('node:assert/strict');
const { toHtml, fromHtml, decodeText } = require('../google-html');

const M = (n, s) => `⟦${n}⟧${s}⟦/${n}⟧`;

test('toHtml：⟦k⟧ → <a i=k>；其他字跳脫 & < >；換行 → <br>', () => {
  assert.equal(toHtml(`${M(1, 'A & B')} <x> ${M(2, 'C')}`), '<a i=1>A &amp; B</a> &lt;x&gt; <a i=2>C</a>');
  assert.equal(toHtml('a\nb\r\nc'), 'a<br>b<br>c');
  assert.equal(toHtml('&lt;'), '&amp;lt;');
});

test('fromHtml：來回不變；原文字面上的實體與標籤樣字不會被解兩次變成假標籤', () => {
  for (const src of [`${M(1, 'x')} and ${M(2, 'y')}`, '&lt;b&gt; &amp;amp; literal', `<a i=1> fake ${M(1, 'real')} ${M(2, 'z')}`, 'Tom & "Jerry" \'s', 'a\nb', '〚x〛']) {
    assert.equal(fromHtml(toHtml(src), 'zh-TW'), src, src);
  }
});

test('fromHtml：Google 加引號、空白的標籤照收；重排照收；實體（數字、十六進位、nbsp）解碼', () => {
  assert.equal(fromHtml('配備<a i="2">碟煞</a>的< a  i = 1 >勒芒</ a >', 'zh-TW'), `配備${M(2, '碟煞')}的${M(1, '勒芒')}`);
  assert.equal(fromHtml('&#65;&#x42;&nbsp;&quot;&#39;&apos;&unknown;', 'zh-TW'), 'AB "\'\'&unknown;');
  assert.equal(fromHtml('x<br/>y<BR>z', 'zh-TW'), 'x\ny\nz');
});

test('fromHtml：巢狀、沒配對、看不懂的標籤、沒跳脫的 < >、解碼後出現 ⟦ ⟧ → null', () => {
  for (const bad of ['<a i=1><a i=2>x</a></a>', '<a i=1>x', 'x</a>', '<b>x</b>', 'a < b', 'a > b', '&#10214;1&#10215;', '<a i=1>x</a><a href=y>z</a>']) {
    assert.equal(fromHtml(bad, 'zh-TW'), null, bad);
  }
  assert.equal(fromHtml(null, 'zh-TW'), null);
});

test('fromHtml 空白：en 目標標籤旁空白被吃掉 → 補回（放在標記外）；已有空白不重複；中文、日文不補；韓文字不補', () => {
  assert.equal(fromHtml('the<a i=1>disc brake</a>was used', 'en'), `the ${M(1, 'disc brake')} was used`);
  assert.equal(fromHtml('the <a i=1>disc</a> was', 'en'), `the ${M(1, 'disc')} was`);
  assert.equal(fromHtml('<a i=1>A</a><a i=2>B</a>', 'en'), `${M(1, 'A')} ${M(2, 'B')}`);
  assert.equal(fromHtml('(<a i=1>A</a>), x', 'en'), `(${M(1, 'A')}), x`);
  assert.equal(fromHtml('abc<a i=1>d</a>e', 'zh-TW'), `abc${M(1, 'd')}e`);
  assert.equal(fromHtml('abc<a i=1>d</a>e', 'ja'), `abc${M(1, 'd')}e`);
  assert.equal(fromHtml('<a i=1>브레이크</a>를', 'ko'), `${M(1, '브레이크')}를`);
});

test('decodeText：超出範圍的數字實體原樣留著', () => {
  assert.equal(decodeText('&#0;&#xD800;&#x110000;'), '&#0;&#xD800;&#x110000;');
});

test('fromHtml 空白：有給原文時，原文那個邊界兩側是拉丁字母且黏在一起就不補；中日文原文照樣補', () => {
  assert.equal(fromHtml('<a i=1>Wiki</a>pedia', 'en', `${M(1, 'Wiki')}pedia`), `${M(1, 'Wiki')}pedia`);
  assert.equal(fromHtml('Auto<a i=1>bahn</a>', 'en', `Auto${M(1, 'bahn')}`), `Auto${M(1, 'bahn')}`);
  assert.equal(fromHtml('the<a i=1>brake</a>was', 'en', `das ${M(1, 'Bremse')} war`), `the ${M(1, 'brake')} was`);
  assert.equal(fromHtml('the<a i=1>brake</a>was', 'en', `${M(1, 'ブレーキ')}は`), `the ${M(1, 'brake')} was`);
});

const { looksSimplified } = require('../google-html');
test('looksSimplified：簡體句判得出；繁體句、英文、兩岸共用字（后、里、台、干）不誤判', () => {
  assert.equal(looksSimplified('这种做法在最早的带有踏板的自行车上得到了延续'), true);
  assert.equal(looksSimplified('有了刹车意味着骑手可以'), true);
  assert.equal(looksSimplified('這種做法在最早的配備踏板的自行車上得到了延續'), false);
  assert.equal(looksSimplified('皇后在公里外的台灣，干涉系統只准有志'), false);
  assert.equal(looksSimplified('Hello <a i=1>world</a>'), false);
  assert.equal(looksSimplified(undefined), false);
});

// 原樣單位（plans/imt-lite-web-inline-keep.md）：toHtml 第二個參數＝不要翻的單位編號 → <a i=k translate="no">；fromHtml 認得這個屬性
test('toHtml(text, asIs)：只在 asIs 列的單位加 translate="no"；不傳、傳空陣列和原本逐字相同', () => {
  const src = `${M(1, 'for')} and ${M(2, 'link')} ${M(3, '[17]')}`;
  assert.equal(toHtml(src, [1, 3]), '<a i=1 translate="no">for</a> and <a i=2>link</a> <a i=3 translate="no">[17]</a>');
  assert.equal(toHtml(src, new Set([2])), '<a i=1>for</a> and <a i=2 translate="no">link</a> <a i=3>[17]</a>');
  assert.equal(toHtml(src), '<a i=1>for</a> and <a i=2>link</a> <a i=3>[17]</a>');
  assert.equal(toHtml(src, []), toHtml(src));
  assert.equal(toHtml(src, undefined), toHtml(src));
  assert.equal(fromHtml(toHtml(src, [1, 3]), 'zh-TW'), src, '來回不變');
});

test('fromHtml：<a> 帶 translate="no"（屬性順序、引號、大小寫、空白可變）照收', () => {
  for (const tag of ['<a i=1 translate="no">', '<a i="1" translate="no">', '<a translate="no" i="1">', "<a translate='NO' i='1'>", '<a translate=no i=1>', '<A  I = 1   TRANSLATE = "No" >', '< a i=1 translate="no" >']) {
    assert.equal(fromHtml(`請用${tag}for</a>迴圈`, 'zh-TW'), `請用${M(1, 'for')}迴圈`, tag);
  }
  assert.equal(fromHtml('the<a i=1 translate="no">for</a>loop', 'en'), `the ${M(1, 'for')} loop`, '非中日文照樣補空白');
});

test('fromHtml：translate 以外的屬性、translate 不是 no、缺 i、重複屬性、引號不配對、自閉合 → null', () => {
  for (const tag of ['<a i=1 class="notranslate">', '<a i=1 href=x>', '<a i=1 translate="yes">', '<a i=1 translate="">', '<a i=1 translate>',
    '<a translate="no">', '<a i=1 i=2>', '<a i=1 translate="no" translate="no">', '<a i="1\' translate="no">', '<a i=1 translate="no\'>',
    '<a i=1 translate="no"/>', '<a i=1translate="no">', '<a i=1 translate="no" x>', '<a i=1234 translate="no">']) {
    assert.equal(fromHtml(`x${tag}y</a>z`, 'zh-TW'), null, tag);
  }
});
