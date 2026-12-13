'use strict';
// 0.15.68 公式樣的行內單位（plans/yakuru-formula-units.md）：純函式 webFormulaUnit。
// 模擬瀏覽器的部分在 userscript-webpage-browser.test.js 的 0.15.68 那組。
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const us = require(path.join(__dirname, '..', 'userscript', 'translate.user.js'));
const { webFormulaUnit: formula, WEB_FORMULA_MAX } = us;

// 節點寫法：字串＝一般節點；['字', P]＝在上標（SUP）底下、['字', B]＝在下標（SUB）底下的節點；['字', 0, 1]＝程式碼節點。
// 節點之間有空白時寫在字的頭尾
const P = 'sup';
const B = 'sub';
const nodes = (...parts) => parts.map((p) => {
  const [text, script, code] = Array.isArray(p) ? p : [p];
  return { text, script: script || false, code: !!code };
});

test('0.15.68 webFormulaUnit：化學式、同位素、數學符號、數值、字母註腳 → true', () => {
  const yes = [
    ['O₂', nodes('O', ['2', B])],
    ['CO₂', nodes('CO', ['2', B])],
    ['¹²C', nodes(['12', P], 'C')],
    ['⁴⁰₂₀Ca', nodes(['40', P], ['20', B], 'Ca')],
    ['N_A', nodes('N', ['A', B])],
    ['10²³（數字節點、沒有字母）', nodes('10', ['23', P])],
    ['6.022 140 76×10²³ mol⁻¹（Avogadro 首段的 nowrap）', nodes('6.022', '140', '76', '×', '10', ['23', P], ' mol', ['−1', P])],
    ['L^p', nodes('L', ['p', P])],
    ['L^p(R^n)', nodes('L', ['p', P], '(R', ['n', P], ')')],
    ['[a]（三個節點都在 SUP 裡）', nodes(['[', P], ['a', P], [']', P])],
    ['下標是 max', nodes('v', ['max', B])],
    ['sin²（小寫三個字母緊接上標）', nodes('sin', ['2', P])],
    ['希臘字母：Δ_f H°', nodes('Δ', ['f', B], 'H°')],
    ['兩個字母的元素＋數字節點：Na 2', nodes('Na', '2')],
  ];
  for (const [label, ns] of yes) assert.equal(formula(ns), true, label);
});

test('0.15.68 webFormulaUnit：一般文字（連續字母超過 3 個、跨節點接起來的詞、小寫短詞後面不是上下標）→ false', () => {
  const no = [
    ['adenosine A2A receptors', nodes('adenosine A', ['2A', B], ' receptors')],
    ['the Ion（沒有上下標也沒有數字節點）', nodes('the ', 'Ion')],
    ['buy one for 2', nodes('buy ', 'one', ' for ', ['2', P])],
    ['car|bon|2（跨節點接起來是 carbon）', nodes('car', 'bon', ['2', P])],
    ['CO2 is a', nodes('CO', ['2', B], ' is a')],
    ['cosh²（連續 4 個字母）', nodes('cosh', ['2', P])],
    ['sin x（sin 後面是空白不是上下標）', nodes('sin ', ['2', P])],
    ['[citation needed]', nodes(['[', P], ['citation needed', P], [']', P])],
    ['about 1.5×10⁶ km away', nodes('about 1.5×10', ['6', P], ' km away')],
    ['Word[a] here', nodes('Word', ['[a]', P], ' here')],
  ];
  for (const [label, ns] of no) assert.equal(formula(ns), false, label);
});

test('0.15.68 webFormulaUnit：程式碼節點、只有一個節點、不是拉丁／希臘字母、太長、沒有上下標也沒有數字節點 → false', () => {
  assert.equal(formula(nodes('x', ['2', 0, P])), false, '有程式碼節點');
  assert.equal(formula(nodes(['2', P])), false, '只有一個節點');
  assert.equal(formula(nodes('O')), false, '只有一個節點');
  assert.equal(formula([]), false);
  assert.equal(formula(null), false);
  assert.equal(formula(nodes('水', ['2', P])), false, '漢字');
  assert.equal(formula(nodes('Н', ['2', P])), false, '西里爾字母');
  assert.equal(formula(nodes('O', 'H')), false, '沒有上下標也沒有數字節點');
  assert.equal(formula(nodes('O', '2a')), false, '有字母的節點不算數字節點');
  const at = (n) => nodes('1'.repeat(n - 1), ['2', P]);
  assert.equal(WEB_FORMULA_MAX, 48);
  assert.equal(formula(at(WEB_FORMULA_MAX)), true, '剛好上限');
  assert.equal(formula(at(WEB_FORMULA_MAX + 1)), false, '超過上限');
  assert.equal(formula(nodes(`${'1'.repeat(40)}          `, ['2', P])), true, '空白不算字數');
});

test('0.15.68 webFormulaUnit：上下標節點與一般節點之間不相連；上下標裡的 2～3 個字母可以；相鄰的上下標節點相連', () => {
  assert.equal(formula(nodes('Na', ['abc', P])), true, '一般 Na＋上標 abc：各自一串');
  assert.equal(formula(nodes('x', ['ab', P], ['cd', P])), false, '兩個相鄰的上標節點接起來是 abcd（4 個）');
  assert.equal(formula(nodes('ln', ['2', B])), true, '小寫兩個字母（在名單裡）緊接下標');
  assert.equal(formula(nodes('ab', ['2', B])), false, '小寫兩個字母緊接下標、但不在名單裡');
  assert.equal(formula(nodes('ab ', ['2', B])), false, '小寫兩個字母後面隔空白');
  assert.equal(formula(nodes('ab', '2')), false, '小寫兩個字母後面是數字節點、不是上下標');
  assert.equal(formula(nodes('αβ', '2')), true, '希臘字母');
});

test('0.15.68 webFormulaUnit：沒有上下標節點、單位裡又有空白時，字母串都只能是 1 個字母；3 個字母的串要 2 個以上大寫或希臘字母；µ 算希臘字母', () => {
  const no = [
    ['Buy 1 Get 2（沒有上下標、有空白）', nodes('Buy ', '1', ' Get ', '2')],
    ['May 1', nodes('May ', '1')],
    ['BUY 1 GET 2（字母像符號，但沒有上下標、有空白）', nodes('BUY ', '1', ' GET ', '2')],
    ['in 2', nodes('in ', '2')],
    ['x is 1', nodes('x ', 'is ', '1')],
    ['Na 2（節點裡面有空白、沒有上下標、Na 是 2 個字母）', nodes('Na 2', '3')],
    ['See X₂（See 是首字大寫三個字母、後面是空白）', nodes('See X', ['2', B])],
    ['Get₂ 後面不是緊接：Get ₂', nodes('Get ', ['2', B])],
    ['Fig₂（首字大寫的三個字母，緊接下標也不算）', nodes('Fig', ['2', B])],
    ['Mg²⁺ ATP（ATP 前面隔空白、後面沒東西：沒緊貼上下標或數字）', nodes('Mg', ['2+', P], ' ATP')],
    ['10⁶ MeV（大小寫混合的三個字母）', nodes('10', ['6', P], ' MeV')],
    ['mol 後面是數字節點不是上下標', nodes('mol', '1')],
  ];
  for (const [label, ns] of no) assert.equal(formula(ns), false, label);
  const yes = [
    // 沒有上下標、有空白、字母都是單一字母的數學式（英文維基 Fourier transform 實際的節點切法）
    ['n = 1', nodes('n', ' = 1')],
    ['n ≥ 2', nodes('n', ' ≥ 2')],
    ['p ≠ 2', nodes('p', ' ≠ 2')],
    ['p > 2', nodes('p', ' > 2')],
    ['q = p/(p − 1)', nodes('q', ' =', ' ⁠', 'p', '/', 'p', ' − 1', '⁠')],
    ['ŷ(ξ, f) = 0', nodes('ŷ', '(', 'ξ', ',', ' f', ') = 0')],
    ['A 1（單一字母＋空白＋數字節點）', nodes('A', ' 1')],
    ['40|20|Ca（數字節點、沒有空白）', nodes('40', '20', 'Ca')],
    ['PS5（沒有空白）', nodes('PS', '5')],
    ['H|2|O', nodes('H', '2', 'O')],
    ['pH|7（兩個字母含大寫、數字節點、沒有空白）', nodes('pH', '7')],
    ['µM 配上標', nodes('10', ['−6', P], ' µM')],
    ['µm（µ 算希臘字母）配上標', nodes('10', ['−6', P], ' µm')],
    ['有上下標時照舊允許空白：6.022×10²³ mol⁻¹', nodes('6.022 ×10', ['23', P], ' mol', ['−1', P])],
  ];
  for (const [label, ns] of yes) assert.equal(formula(ns), true, label);
});

test('0.15.68 webFormulaUnit：帶註腳數字的短詞（Codex 第二輪）——全小寫 2～3 字母要在 WEB_FORMULA_WORDS 裡＋緊接上下標；3 個字母含大寫的一律不算', () => {
  const no = [
    ['BUY ONE GET ONE¹（BUY、GET 沒緊貼上下標或數字）', nodes('BUY ONE GET ONE', ['1', P])],
    ['Buy¹', nodes('Buy', ['1', P])],
    ['See¹', nodes('See', ['1', P])],
    ['the¹（全小寫、不在名單）', nodes('the', ['1', P])],
    ['new¹（全小寫、不在名單）', nodes('new', ['1', P])],
    ['MeV²（大小寫混合）', nodes('MeV', ['2', P])],
    ['kHz²（大小寫混合）', nodes('kHz', ['2', P])],
    ['ATP ⁴⁻（中間有空白）', nodes('ATP ', ['4−', P])],
    ['ATP⁴⁻（含大寫的三個字母一律不算；0.15.68 驗收）', nodes('ATP', ['4−', P])],
    ['ATP|2（同上）', nodes('ATP', '2')],
  ];
  for (const [label, ns] of no) assert.equal(formula(ns), false, label);
  const yes = [
    ['mol⁻¹', nodes('mol', ['−1', P])],
    ['sin²', nodes('sin', ['2', P])],
    ['nm³', nodes('nm', ['3', P])],
    ['CO₂', nodes('CO', ['2', B])],
    ['⁴⁰Ca', nodes(['40', P], 'Ca')],
    ['6.022 140 76×10²³ mol⁻¹（Avogadro 首段的 nowrap）', nodes('6.022', '140', '76', '×', '10', ['23', P], ' mol', ['−1', P])],
    ['N_A', nodes('N', ['A', B])],
    ['[a]', nodes(['[', P], ['a', P], [']', P])],
  ];
  for (const [label, ns] of yes) assert.equal(formula(ns), true, label);
  assert.ok(us.WEB_FORMULA_WORDS instanceof Set && us.WEB_FORMULA_WORDS.has('mol') && !us.WEB_FORMULA_WORDS.has('the'), '名單');
});

test('0.15.68 webFormulaUnit：帶註腳數字的大寫詞（Codex 驗收第二輪）——含大寫的 3 個字母一律不算；2 個字母含大寫、後面緊接內容是純整數的上標（不是下標）不算；名單拿掉常當一般字的', () => {
  const no = [
    ['BUY¹', nodes('BUY', ['1', P])],
    ['GET¹', nodes('GET', ['1', P])],
    ['NEW¹', nodes('NEW', ['1', P])],
    ['USA¹', nodes('USA', ['1', P])],
    ['ATP⁴⁻', nodes('ATP', ['4−', P])],
    ['UK¹', nodes('UK', ['1', P])],
    ['NO¹', nodes('NO', ['1', P])],
    ['TV²', nodes('TV', ['2', P])],
    ['bar¹（拿出名單）', nodes('bar', ['1', P])],
    ['min¹（拿出名單）', nodes('min', ['1', P])],
  ];
  for (const [label, ns] of no) assert.equal(formula(ns), false, label);
  const yes = [
    ['NO₂（下標）', nodes('NO', ['2', B])],
    ['CO₂', nodes('CO', ['2', B])],
    ['Ca²⁺（上標不是純整數）', nodes('Ca', ['2+', P])],
    ['Fe³⁺', nodes('Fe', ['3+', P])],
    ['OH⁻', nodes('OH', ['−', P])],
    ['⁴⁰Ca', nodes(['40', P], 'Ca')],
    ['40|20|Ca', nodes('40', '20', 'Ca')],
    ['cm²', nodes('cm', ['2', P])],
    ['sin²', nodes('sin', ['2', P])],
    ['mol⁻¹', nodes('mol', ['−1', P])],
    ['N_A', nodes('N', ['A', B])],
    ['10²³', nodes('10', ['23', P])],
    ['6.022 140 76×10²³ mol⁻¹（Avogadro 首段的 nowrap）', nodes('6.022', '140', '76', '×', '10', ['23', P], ' mol', ['−1', P])],
    ['[a]', nodes(['[', P], ['a', P], [']', P])],
  ];
  for (const [label, ns] of yes) assert.equal(formula(ns), true, label);
  assert.deepEqual([...us.WEB_FORMULA_WORDS].sort(), ['cm', 'cos', 'cot', 'csc', 'exp', 'gcd', 'ker', 'kg', 'km', 'lcm', 'lg', 'lim', 'ln', 'log', 'mm', 'mol', 'ms', 'nm', 'ns', 'pm', 'rad', 'sin', 'tan'], '名單');
});
