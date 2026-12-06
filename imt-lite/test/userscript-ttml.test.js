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
