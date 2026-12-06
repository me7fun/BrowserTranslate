'use strict';
// 瀏覽器腳本純邏輯：TTML2 解析。樣本 fixtures/sample.ttml2 是自己寫的仿真內容，不是真字幕。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const us = require('../userscript/translate.user.js');

const SAMPLE = fs.readFileSync(path.join(__dirname, 'fixtures', 'sample.ttml2'), 'utf8');
const EMPTY = { lang: '', cues: [] };

// 小工具：組一份最小的 TTML
function ttml(body, { head = '', ttAttrs = 'xml:lang="ja"' } = {}) {
  return `<?xml version="1.0"?><tt xmlns="http://www.w3.org/ns/ttml" xmlns:tts="http://www.w3.org/ns/ttml#styling" xmlns:ttp="http://www.w3.org/ns/ttml#parameter" ${ttAttrs}><head>${head}</head><body><div>${body}</div></body></tt>`;
}
const texts = (r) => r.cues.map((c) => c.text);

test('樣本：語言 jp→ja、句數、id 依檔內順序、輸出依 begin 排序', () => {
  const r = us.parseTtml(SAMPLE);
  assert.equal(r.lang, 'ja');
  assert.equal(r.cues.length, 23, '24 個 <p>，其中一個只有空白被丟棄');
  assert.deepEqual(r.cues.map((c) => c.id), Array.from({ length: 23 }, (_, i) => `c${i + 1}`));
  for (let i = 1; i < r.cues.length; i++) assert.ok(r.cues[i - 1].begin <= r.cues[i].begin);
  for (const c of r.cues) {
    assert.ok(Number.isInteger(c.begin) && Number.isInteger(c.end) && c.end > c.begin, c.id);
    assert.equal(typeof c.vertical, 'boolean');
    assert.deepEqual(Object.keys(c).sort(), ['begin', 'end', 'id', 'text', 'vertical']);
  }
  assert.deepEqual(r.cues[0], { id: 'c1', begin: 1000, end: 3500, text: '♪～', vertical: false });
  // 換行是 LF 或 CRLF（git 取出時可能轉換）結果都一樣
  const lf = SAMPLE.replace(/\r\n/g, '\n');
  assert.deepEqual(us.parseTtml(lf), r);
  assert.deepEqual(us.parseTtml(lf.replace(/\n/g, '\r\n')), r);
});

test('樣本：ruby 只留本文、丟掉注音（含巢狀與注音內再包一層 span）', () => {
  const r = us.parseTtml(SAMPLE);
  const by = Object.fromEntries(r.cues.map((c) => [c.id, c]));
  assert.equal(by.c4.text, '灯台の掃除は終わった？');
  assert.equal(by.c8.text, '（ハルカ）\n嵐が来る前に\n窓を閉めないと');
  assert.equal(by.c14.text, '星の地図を\n見つけたんだ');
  for (const c of r.cues) {
    for (const kana of ['とうだい', 'あらし', 'まど', 'ほし', 'ちず']) assert.ok(!c.text.includes(kana), `${c.id} 不該含注音 ${kana}`);
  }
});

test('樣本：<br/> 換行、說話者、音效、音樂、實體、直排、重疊', () => {
  const r = us.parseTtml(SAMPLE);
  const by = Object.fromEntries(r.cues.map((c) => [c.id, c]));
  assert.equal(by.c3.text, '（ハルカ）\nおはよう　トオル');
  assert.equal(by.c2.text, '（波の音）');
  assert.equal(by.c7.text, '塩 & こしょう\n<どっちがいい？>');
  assert.equal(by.c9.text, '"約束"だからね');
  assert.equal(by.c16.text, "うん　ここに'北の岬'って");
  assert.equal(by.c13.text, String.fromCodePoint(0x266a, 12316), '&#x…; 與 &#…; 都解開');
  // 直排：region 對到 tts:writingMode="tbrl"；region 存在但不是直排 → false
  assert.deepEqual(r.cues.filter((c) => c.vertical).map((c) => c.id), ['c6', 'c12']);
  assert.equal(by.c15.vertical, false);
  // 重疊：c5/c6、c11/c12、c17/c18
  for (const [a, b] of [['c5', 'c6'], ['c11', 'c12'], ['c17', 'c18']]) {
    assert.ok(by[b].begin < by[a].end && by[a].begin < by[b].end, `${a} 與 ${b} 重疊`);
  }
  // 空白的 <p>（18.5 秒）被丟棄，且不占編號
  assert.ok(!r.cues.some((c) => c.begin === 18500));
  assert.equal(by.c8.begin, 21500);
});

test('ruby 樣式 id 換名字後結果相同（不是寫死 id）', () => {
  const renamed = SAMPLE
    .replace(/rbQ7x_c/g, 'Ω-wrap')
    .replace(/k3-base/g, 'b.0.x')
    .replace(/zz9\.txt/g, 'furi_GANA_99');
  assert.notEqual(renamed, SAMPLE);
  assert.deepEqual(us.parseTtml(renamed), us.parseTtml(SAMPLE));
  // 角色對調：原本是 base 的樣式改成 text → 結果跟著變（證明是看 tts:ruby 而不是看名字）
  const swapped = SAMPLE
    .replace('xml:id="k3-base" tts:ruby="base"', 'xml:id="k3-base" tts:ruby="text"')
    .replace('xml:id="zz9.txt" tts:ruby="text"', 'xml:id="zz9.txt" tts:ruby="base"');
  const by = Object.fromEntries(us.parseTtml(swapped).cues.map((c) => [c.id, c.text]));
  assert.equal(by.c4, 'とうだいの掃除は終わった？');
});

test('ruby：多個樣式 id、行內 tts:ruby、textContainer、<rt>／<rp>、樣式定義在 <styling> 以外', () => {
  const head = '<styling><style xml:id="a" tts:color="red"/><style xml:id="T" tts:ruby="text"/><style xml:id="TC" tts:ruby="textContainer"/></styling>';
  const body = [
    '<p begin="1s" end="2s"><span style="a T">よみ</span>本文</p>',
    '<p begin="2s" end="3s"><span tts:ruby="container"><span tts:ruby="base">漢</span><span tts:ruby="text">かん</span></span>字</p>',
    '<p begin="3s" end="4s"><span><span style="a">基</span><span style="TC"><span>き</span><span>そ</span></span></span>礎</p>',
    '<p begin="4s" end="5s">東<rp>(</rp><rt>ひがし</rt><rp>)</rp>京</p>',
    '<p begin="5s" end="6s"><span style="LATE">ちゅう</span>中</p>',
  ].join('');
  // 樣式出現在 body 之後也要能用（事後解析）
  const doc = ttml(body, { head }).replace('</tt>', '<style xml:id="LATE" tts:ruby="text"/></tt>');
  assert.deepEqual(texts(us.parseTtml(doc)), ['本文', '漢字', '基礎', '東京', '中']);
});

test('<br> 三種寫法、其他標籤去掉、行去頭尾空白、空行去掉、CDATA 當文字、原始換行壓成空格', () => {
  const body = [
    '<p begin="1s" end="2s">一<br/>二<br>三<br />四</p>',
    '<p begin="2s" end="3s">  <b>粗</b>  <i>斜</i> <br/>   <br/>  下  </p>',
    '<p begin="3s" end="4s"><![CDATA[<b>&amp;</b>]]></p>',
    '<p begin="4s" end="5s">line\n  wrapped</p>',
  ].join('');
  assert.deepEqual(texts(us.parseTtml(ttml(body))), ['一\n二\n三\n四', '粗 斜\n下', '<b>&amp;</b>', 'line wrapped']);
});

test('實體：五個具名實體與十進位／十六進位；未知實體原樣保留；屬性值也解', () => {
  const body = '<p begin="1s" end="2s">&amp;&lt;&gt;&quot;&apos;&#65;&#x42;&nbsp;</p>';
  assert.deepEqual(texts(us.parseTtml(ttml(body))), ['&<>"\'AB&nbsp;']);
  const head = '<styling><style xml:id="a&amp;b" tts:ruby="text"/></styling>';
  assert.deepEqual(texts(us.parseTtml(ttml('<p begin="1s" end="2s"><span style="a&amp;b">x</span>y</p>', { head }))), ['y']);
});

test('時間格式：時鐘（小數位數不定）、影格（預設 30、依 frameRate）、s／ms／m／h、dur', () => {
  const body = [
    '<p begin="00:00:01.5" end="00:00:02.25">a</p>',
    '<p begin="00:00:03.000" end="00:00:03.1234">b</p>',
    '<p begin="00:00:04:15" end="00:00:05:00">c</p>',
    '<p begin="12.5s" end="13s">d</p>',
    '<p begin="500ms" end="750ms">e</p>',
    '<p begin="1.5m" end="2m">f</p>',
    '<p begin="1h" end="1h" dur="1s">g</p>',
    '<p begin="20s" dur="2.5s">h</p>',
    '<p begin="01:00:00.000" end="01:00:01">i</p>',
    '<p begin="00:00:30.000" end="00:00:31.x">j</p>',
  ].join('');
  const by = Object.fromEntries(us.parseTtml(ttml(body)).cues.map((c) => [c.text, [c.begin, c.end]]));
  assert.deepEqual(by.a, [1500, 2250]);
  assert.deepEqual(by.b, [3000, 3123]);
  assert.deepEqual(by.c, [4500, 5000], '15 格 ÷ 30 fps = 0.5 秒');
  assert.deepEqual(by.d, [12500, 13000]);
  assert.deepEqual(by.e, [500, 750]);
  assert.deepEqual(by.f, [90000, 120000]);
  assert.equal(by.g, undefined, 'end <= begin 丟棄（有 end 就不看 dur）');
  assert.deepEqual(by.h, [20000, 22500]);
  assert.deepEqual(by.i, [3600000, 3601000], '沒有小數也可以');
  assert.equal(by.j, undefined, '小數部分不是數字 → 解析不了，丟棄');

  const fr = us.parseTtml(ttml('<p begin="00:00:01:12" end="00:00:02:00">x</p><p begin="25f" end="50f">y</p>', { ttAttrs: 'ttp:frameRate="24"' }));
  assert.deepEqual(fr.cues.map((c) => [c.text, c.begin, c.end]), [['y', 1042, 2083], ['x', 1500, 2000]]);
  assert.equal(fr.lang, '', '沒有 xml:lang → 空字串');
});

test('時間解析不了、缺少、end <= begin 的句子丟棄，其餘照常', () => {
  const body = [
    '<p begin="abc" end="00:00:02.000">壞</p>',
    '<p end="00:00:02.000">缺</p>',
    '<p begin="00:00:05.000">沒有結束</p>',
    '<p begin="00:00:05.000" end="00:00:04.000">倒</p>',
    '<p begin="00:00:05.000" end="00:00:05.000">零</p>',
    '<p begin="00:00:06.000" end="00:00:07.000">好</p>',
  ].join('');
  const r = us.parseTtml(ttml(body));
  assert.deepEqual(r.cues, [{ id: 'c1', begin: 6000, end: 7000, text: '好', vertical: false }]);
  assert.ok(Number.isNaN(us.parseTimeExpr('1:2:3')));
  assert.ok(Number.isNaN(us.parseTimeExpr('')));
  assert.ok(Number.isNaN(us.parseTimeExpr(undefined)));
});

test('直排：span 上的 region、div 繼承 region、region 引用樣式、region 內的 <style>、找不到 region → false', () => {
  const head = '<styling><style xml:id="vs" tts:writingMode="tblr"/></styling><layout>'
    + '<region xml:id="R1" tts:writingMode="tbrl"/>'
    + '<region xml:id="R2" style="vs"/>'
    + '<region xml:id="R3"><style tts:writingMode="tb"/></region>'
    + '<region xml:id="H" tts:writingMode="lrtb"/></layout>';
  const doc = `<tt xml:lang="ja"><head>${head}</head><body>`
    + '<div><p begin="1s" end="2s"><span region="R1">a</span></p>'
    + '<p begin="2s" end="3s" region="R2">b</p>'
    + '<p begin="3s" end="4s" region="R3">c</p>'
    + '<p begin="4s" end="5s" region="H">d</p>'
    + '<p begin="5s" end="6s" region="nope">e</p></div>'
    + '<div region="R1"><p begin="6s" end="7s">f</p></div>'
    + '</body></tt>';
  assert.deepEqual(us.parseTtml(doc).cues.map((c) => [c.text, c.vertical]),
    [['a', true], ['b', true], ['c', true], ['d', false], ['e', false], ['f', true]]);
});

test('排序：檔內沒排好時依 begin 穩定排序，id 仍依檔內順序', () => {
  const body = '<p begin="5s" end="6s">後</p><p begin="1s" end="2s">前</p><p begin="5s" end="7s">同時</p>';
  const r = us.parseTtml(ttml(body));
  assert.deepEqual(r.cues.map((c) => [c.id, c.text]), [['c2', '前'], ['c1', '後'], ['c3', '同時']]);
});

test('div／body 的 begin 是子句的時間基準；帶命名空間前綴的元素名稱也認得', () => {
  const doc = '<tt:tt xmlns:tt="http://www.w3.org/ns/ttml" xml:lang="en-US"><tt:body begin="10s"><tt:div begin="00:00:01.000">'
    + '<tt:p begin="1s" end="2s">x</tt:p></tt:div></tt:body></tt:tt>';
  const r = us.parseTtml(doc);
  assert.equal(r.lang, 'en');
  assert.deepEqual(r.cues.map((c) => [c.begin, c.end]), [[12000, 13000]]);
});

test('壞檔、空檔、非 TTML、被截斷的檔：不拋例外', () => {
  for (const bad of [undefined, null, 42, {}, '', '   ', 'hello', '<html><body><p begin="1s" end="2s">x</p></body></html>',
    '{"cues":[]}', '<', '<<<<', '<tt', '<tt xml:lang="ja', '<!-- 沒結束', '<?xml version="1.0"']) {
    let r;
    assert.doesNotThrow(() => { r = us.parseTtml(bad); }, String(bad));
    assert.deepEqual(r, EMPTY, String(bad));
  }
  // 沒有句子的 TTML：保留語言、句子為空
  assert.deepEqual(us.parseTtml('<tt xml:lang="ja"><body/></tt>'), { lang: 'ja', cues: [] });
  // 被截斷在各種位置：不拋例外、只回完整的句子
  const cut = [SAMPLE.indexOf('灯台の朝'), SAMPLE.indexOf('region="縦書き右"><span') + 9, SAMPLE.indexOf('&amp;') + 2, SAMPLE.lastIndexOf('</p>') + 2];
  for (const at of cut) {
    const r = us.parseTtml(SAMPLE.slice(0, at));
    assert.equal(r.lang, 'ja');
    assert.ok(r.cues.length > 0 && r.cues.length < 23, String(at));
    for (const c of r.cues) assert.ok(c.text.length > 0);
  }
  // 每一個位置都截一次：都不拋例外
  for (let at = 0; at < SAMPLE.length; at += 7) {
    assert.doesNotThrow(() => us.parseTtml(SAMPLE.slice(0, at)));
  }
  // 截在 CDATA 與屬性引號中間
  assert.deepEqual(us.parseTtml(ttml('<p begin="1s" end="2s">ok</p>').replace('</div>', '<p begin="2s" end="3s"><![CDATA[abc')).cues.map((c) => c.text), ['ok']);
  assert.deepEqual(us.parseTtml('<tt xml:lang="ja"><body><div><p begin="1s" end="2s">ok</p><p begin="2').cues.map((c) => c.text), ['ok']);
});

test('惡意輸入：大量未關閉的 span、一長串 < 或 &、深層樣式引用，都在時間內完成', () => {
  const t0 = Date.now();
  const deep = ttml(`<p begin="1s" end="2s">${'<span>'.repeat(100000)}深${'</b>'.repeat(50000)}</p><p begin="2s" end="3s">後</p>`);
  assert.deepEqual(texts(us.parseTtml(deep)), ['深', '後']);
  assert.deepEqual(texts(us.parseTtml(ttml(`<p begin="1s" end="2s">${'<'.repeat(200000)}x</p>`))), [`${'<'.repeat(200000)}x`]);
  assert.deepEqual(texts(us.parseTtml(ttml(`<p begin="1s" end="2s">${'<'.repeat(200000)} x</p>`))), [`${'<'.repeat(200000)} x`]);
  assert.deepEqual(texts(us.parseTtml(ttml('<p begin="1s" end="2s">a <b <c d=e<f x</p>'))), ['a <b <c d=e<f x'], '引號外的 < 讓它不是標籤');
  assert.deepEqual(texts(us.parseTtml(ttml(`<p begin="1s" end="2s">${'&'.repeat(200000)}#${'1'.repeat(1000)}</p>`))).length, 1);
  let chain = '';
  for (let i = 0; i < 2000; i++) chain += `<style xml:id="s${i}" style="s${i + 1} s${i}"/>`;
  const r = us.parseTtml(ttml('<p begin="1s" end="2s"><span style="s0">x</span>y</p>', { head: `<styling>${chain}<style xml:id="s2000" tts:ruby="text"/></styling>` }));
  assert.equal(r.cues.length, 1);
  assert.ok(Date.now() - t0 < 5000, `${Date.now() - t0} ms`);
});

test('大輸入：5,000 句在 2 秒內解析完', () => {
  const parts = [];
  for (let i = 0; i < 5000; i++) {
    const b = i * 2000;
    const fmt = (ms) => {
      const h = String(Math.floor(ms / 3600000)).padStart(2, '0');
      const m = String(Math.floor(ms / 60000) % 60).padStart(2, '0');
      const s = String(Math.floor(ms / 1000) % 60).padStart(2, '0');
      return `${h}:${m}:${s}.${String(ms % 1000).padStart(3, '0')}`;
    };
    parts.push(`<p begin="${fmt(b)}" end="${fmt(b + 1500)}"><span style="s2">（話者${i}）<br/><span style="rc"><span style="rb">漢字</span><span style="rt">かんじ</span></span>のせりふ &amp; ${i}</span></p>`);
  }
  const head = '<styling><style xml:id="s2"/><style xml:id="rc" tts:ruby="container"/><style xml:id="rb" tts:ruby="base"/><style xml:id="rt" tts:ruby="text"/></styling>';
  const doc = ttml(parts.join('\n'), { head });
  assert.ok(doc.length > 500000);
  const t0 = Date.now();
  const r = us.parseTtml(doc);
  const ms = Date.now() - t0;
  assert.equal(r.cues.length, 5000);
  assert.equal(r.cues[4999].text, '（話者4999）\n漢字のせりふ & 4999');
  assert.ok(ms < 2000, `${ms} ms`);
});

test('normalizeLang', () => {
  assert.equal(us.normalizeLang('jp'), 'ja');
  assert.equal(us.normalizeLang('JA-JP'), 'ja');
  assert.equal(us.normalizeLang('zh-Hant-TW'), 'zh');
  assert.equal(us.normalizeLang('en_US'), 'en');
  for (const v of ['', '  ', null, undefined, 42, '-x', '12']) assert.equal(us.normalizeLang(v), '', String(v));
});

// ---------------------------------------------------------------------------
// 人名對照表（腳本端）：說話者抽取與對照表內容檢查。例句與名字都是自己編的。
// ---------------------------------------------------------------------------

const cue = (text, id = 'x') => ({ id, begin: 0, end: 1000, text });
const speakersOf = (...texts) => us.extractSpeakers(texts.map((t, i) => cue(t, `c${i + 1}`)));

test('extractSpeakers：全形／半形、同行台詞、名字獨佔一行、一句兩行各有說話者', () => {
  assert.deepEqual(speakersOf('（ミドリ）おはよう'), ['ミドリ'], '全形、同一行有台詞');
  assert.deepEqual(speakersOf('(Kenta) hello'), ['Kenta'], '半形、同一行有台詞');
  assert.deepEqual(speakersOf('（ミドリ）\nおはよう'), ['ミドリ'], '名字獨佔一行、後面還有台詞');
  assert.deepEqual(speakersOf('（ミドリ）行こう\n(Kenta)待って'), ['ミドリ', 'Kenta'], '兩行各有說話者');
  assert.deepEqual(speakersOf('（ミドリ）\n\n　\nおはよう'), ['ミドリ'], '中間有空行也算後面還有台詞');
  assert.deepEqual(speakersOf('（ 波乃 ）はい'), ['波乃'], '括號內去頭尾空白');
  assert.deepEqual(speakersOf('せりふ\n（ミドリ）そうだね'), ['ミドリ'], '第二行行首');
});

test('extractSpeakers：整句只有括號（音效）不收；括號在最後一行獨佔也不收；行首不是括號不收', () => {
  assert.deepEqual(speakersOf('（雨の音）'), []);
  assert.deepEqual(speakersOf('(door slams)'), []);
  assert.deepEqual(speakersOf('  （雨の音）  '), [], '前後空白不改變判定');
  assert.deepEqual(speakersOf('せりふ\n（雨の音）'), [], '最後一行獨佔、後面沒有行');
  assert.deepEqual(speakersOf('今日は（たぶん）晴れ'), [], '括號不在行首');
  assert.deepEqual(speakersOf('♪～'), []);
});

test('extractSpeakers：不成對、巢狀、混合括號、空白括號、過長的都不收', () => {
  assert.deepEqual(speakersOf('（ミドリ)おはよう'), [], '全形開、半形關');
  assert.deepEqual(speakersOf('(ミドリ）おはよう'), [], '半形開、全形關');
  assert.deepEqual(speakersOf('（ミドリおはよう'), [], '沒有關');
  assert.deepEqual(speakersOf('（ミ（ド）リ）おはよう'), [], '全形裡夾全形');
  assert.deepEqual(speakersOf('（ミド(リ)）おはよう'), [], '全形裡夾半形');
  assert.deepEqual(speakersOf('(Ken（ta）) hi'), [], '半形裡夾全形');
  assert.deepEqual(speakersOf('（）おはよう'), [], '空括號');
  assert.deepEqual(speakersOf('（　 ）おはよう'), [], '只有空白');
  const n40 = 'あ'.repeat(40);
  assert.deepEqual(speakersOf(`（${n40}）はい`), [n40], '40 字可以');
  assert.deepEqual(speakersOf(`（${n40}い）はい`), [], '41 字不收');
});

test('extractSpeakers：括號內夾著伺服器單行判定擋的字元（\\r、U+2028、U+2029）→ 這一筆不收，其他照收；結果伺服器接受', () => {
  assert.deepEqual(us.extractSpeakers([cue('（ミド リ）あ', '1'), cue('（波乃）い', '2')]), ['波乃'], 'U+2028');
  assert.deepEqual(speakersOf('（ミド リ）あ', '（波乃）い'), ['波乃'], 'U+2029');
  assert.deepEqual(speakersOf('（ミド\rリ）あ', '（波乃）い'), ['波乃'], '單獨 \\r');
  assert.deepEqual(speakersOf('（ミド\nリ）あ', '（波乃）い'), ['波乃'], '\\n 本來就拆成兩行、不成對');
  assert.deepEqual(speakersOf('（ ミドリ ）あ'), ['ミドリ'], '只在頭尾 → 去頭尾空白後是單行，照收（與伺服器先 trim 再判定一致）');
  // 跳過後的清單丟給伺服器的檢查不拋例外
  const { validateGlossaryRequest } = require('../glossary');
  const speakers = speakersOf('（ミド リ）あ', '（ミド リ）い', '（ミド\rリ）う', '（波乃）え', '(Kenta) hi');
  assert.deepEqual(speakers, ['波乃', 'Kenta']);
  assert.doesNotThrow(() => validateGlossaryRequest({ speakers, targetLang: 'zh-TW' }));
});

test('extractSpeakers：去重、輸出依首次出現順序、不改輸入', () => {
  const cues = [cue('（ミドリ）一'), cue('(Kenta) two'), cue('（ミドリ）\n三'), cue('（波乃）四'), cue('(Kenta)five')];
  const before = JSON.stringify(cues);
  const out = us.extractSpeakers(cues);
  assert.deepEqual(out, ['ミドリ', 'Kenta', '波乃']);
  assert.equal(JSON.stringify(cues), before, '不改輸入');
  assert.deepEqual(us.extractSpeakers(cues), out, '同樣輸入同樣輸出');
  out.push('x');
  assert.deepEqual(us.extractSpeakers(cues), ['ミドリ', 'Kenta', '波乃'], '每次回新陣列');
});

test('extractSpeakers：超過上限時依出現次數保留前 60 個（同次數依首次出現），輸出順序固定', () => {
  assert.equal(us.SPEAKERS_MAX_ITEMS, 60);
  assert.equal(us.SPEAKER_MAX_CHARS, 40);
  const cues = [];
  // 70 個只出現一次的名字，接著 5 個各出現 3 次的名字
  for (let i = 0; i < 70; i++) cues.push(cue(`（單${i}）せりふ`));
  for (let r = 0; r < 3; r++) for (let k = 0; k < 5; k++) cues.push(cue(`（常連${k}）せりふ`));
  const out = us.extractSpeakers(cues);
  assert.equal(out.length, 60);
  for (let k = 0; k < 5; k++) assert.ok(out.includes(`常連${k}`), `高頻 常連${k} 留下`);
  // 剩下 55 個名額給只出現一次的、依首次出現：單0～單54
  for (let i = 0; i < 55; i++) assert.ok(out.includes(`單${i}`), `單${i}`);
  for (let i = 55; i < 70; i++) assert.ok(!out.includes(`單${i}`), `單${i} 被擠掉`);
  // 輸出依首次出現順序
  assert.deepEqual(out, [...Array.from({ length: 55 }, (_, i) => `單${i}`), ...Array.from({ length: 5 }, (_, k) => `常連${k}`)]);
  assert.deepEqual(us.extractSpeakers(cues), out);
});

test('extractSpeakers：空輸入與異常輸入回空陣列、不拋例外', () => {
  for (const bad of [undefined, null, 42, 'x', {}, [], [null], [42], [{}], [{ text: 42 }], [{ text: null }], [{ text: '' }]]) {
    assert.deepEqual(us.extractSpeakers(bad), [], JSON.stringify(bad));
  }
  assert.deepEqual(us.extractSpeakers([null, cue('（ミドリ）はい'), 7]), ['ミドリ'], '壞的跳過、好的照收');
  assert.deepEqual(speakersOf('（ミドリ）\r\nはい'), ['ミドリ'], 'CRLF 也當換行');
});

test('extractSpeakers：樣本 fixtures/sample.ttml2 → 兩位說話者，音效不收', () => {
  const r = us.parseTtml(SAMPLE);
  assert.deepEqual(us.extractSpeakers(r.cues), ['ハルカ', 'トオル']);
});

test('validGlossaryEntries：合法時回新的 { source, target } 陣列；任何一筆不合法或與說話者不是一對一 → null', () => {
  const sp = ['ミドリ', 'Kenta'];
  const ok = [{ source: 'ミドリ', target: '小綠' }, { source: 'Kenta', target: '健太', extra: 1 }];
  const out = us.validGlossaryEntries(ok, sp);
  assert.deepEqual(out, [{ source: 'ミドリ', target: '小綠' }, { source: 'Kenta', target: '健太' }], '只留兩個欄位');
  assert.notEqual(out[0], ok[0], '是新的物件');
  assert.deepEqual(us.validGlossaryEntries([{ source: ' ミドリ ', target: ' 小綠 ' }, { source: 'Kenta', target: '健太' }], sp),
    [{ source: 'ミドリ', target: '小綠' }, { source: 'Kenta', target: '健太' }], '去頭尾空白');
  assert.deepEqual(us.validGlossaryEntries([{ source: 'Kenta', target: '健太' }, { source: 'ミドリ', target: '小綠' }], sp).length, 2, '順序不同也可以');

  const bad = {
    '不是陣列': { a: 1 },
    'null': null,
    '空陣列': [],
    '空物件': [{}],
    '元素不是物件': ['ミドリ', 'Kenta'],
    '少一筆': [{ source: 'ミドリ', target: '小綠' }],
    '多一筆': [...ok, { source: '波乃', target: '波乃' }],
    '重複': [{ source: 'ミドリ', target: '小綠' }, { source: 'ミドリ', target: '阿綠' }],
    '來源對不上': [{ source: 'ミドリ', target: '小綠' }, { source: 'Kenji', target: '健司' }],
    '譯名含全形括號': [{ source: 'ミドリ', target: '小綠（主角）' }, { source: 'Kenta', target: '健太' }],
    '譯名含半形括號': [{ source: 'ミドリ', target: '小綠(主角)' }, { source: 'Kenta', target: '健太' }],
    '譯名空白': [{ source: 'ミドリ', target: '  ' }, { source: 'Kenta', target: '健太' }],
    '譯名多行': [{ source: 'ミドリ', target: '小\n綠' }, { source: 'Kenta', target: '健太' }],
    '譯名 CR': [{ source: 'ミドリ', target: '小\r綠' }, { source: 'Kenta', target: '健太' }],
    '譯名不是字串': [{ source: 'ミドリ', target: 3 }, { source: 'Kenta', target: '健太' }],
    '譯名過長': [{ source: 'ミドリ', target: 'あ'.repeat(81) }, { source: 'Kenta', target: '健太' }],
    '來源不是字串': [{ source: 1, target: '小綠' }, { source: 'Kenta', target: '健太' }],
  };
  for (const [name, entries] of Object.entries(bad)) assert.equal(us.validGlossaryEntries(entries, sp), null, name);
  assert.ok(us.validGlossaryEntries([{ source: 'ミドリ', target: 'あ'.repeat(80) }, { source: 'Kenta', target: '健太' }], sp), '80 字可以');
  // 說話者本身異常 → null
  assert.equal(us.validGlossaryEntries(ok, []), null);
  assert.equal(us.validGlossaryEntries(ok, null), null);
  // 來源長度上限 60、筆數上限 80
  const s61 = 'か'.repeat(61);
  assert.equal(us.validGlossaryEntries([{ source: s61, target: 'x' }], [s61]), null, '來源過長');
  const many = Array.from({ length: 81 }, (_, i) => `n${i}`);
  assert.equal(us.validGlossaryEntries(many.map((s) => ({ source: s, target: s })), many), null, '超過 80 筆');
  const max = many.slice(0, 80);
  assert.equal(us.validGlossaryEntries(max.map((s) => ({ source: s, target: s })), max).length, 80);
  // __proto__ 之類的名字照常處理（不用物件當表）
  assert.deepEqual(us.validGlossaryEntries([{ source: '__proto__', target: 'p' }], ['__proto__']), [{ source: '__proto__', target: 'p' }]);
});

test('glossaryHash：對照表內容的短雜湊——與順序無關、譯名不同就不同、公式＝shortHash(JSON.stringify(依 source 排序的 [source, target] 陣列))', () => {
  const a = [{ source: 'ミドリ', target: '小綠' }, { source: 'Kenta', target: '健太' }];
  const h = us.glossaryHash(a);
  assert.match(h, /^[0-9a-f]{8}$/);
  assert.equal(us.glossaryHash([a[1], a[0]]), h, '順序無關');
  assert.notEqual(us.glossaryHash([{ source: 'ミドリ', target: '阿綠' }, a[1]]), h);
  assert.equal(h, us.shortHash(JSON.stringify([['Kenta', '健太'], ['ミドリ', '小綠']])));
});
