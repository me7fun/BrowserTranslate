'use strict';
// plamo-check.js：本機 PLaMo 譯文檢查（plans/imt-lite-plamo-quality.md 第 1 樣、修訂 1 R2／R3）與上下文挑選（第 3 樣）。純函式。
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const check = require('../plamo-check');
const { checkTranslation, pickContext, nearDuplicate, isCopyPair, normalizeForCompare, isFillerOnly, FILLERS } = check;

// 預期結果：'ok'｜'watch:copy-latin'｜理由代碼（garbage 另比 detail：'garbage:fffd'）
const verdict = (o) => {
  const r = checkTranslation(o);
  if (r.ok) return r.watch ? `watch:${r.watch}` : 'ok';
  return r.reason === 'garbage' ? `garbage:${r.detail}` : r.reason;
};
const row = (src, dst, lang = 'zh-hant', extra = {}) => verdict({ src, dst, lang, ...extra });

// ---------------------------------------------------------------------------
// 判準例子表（修訂 1 R2：每列一個唯一的預期理由；沒註明的目標都是 zh-hant）
// ---------------------------------------------------------------------------

test('例子表 K（殘留平假名）應判壞：①～⑤ 各回 kana', () => {
  assert.equal(row('今日はいい天気ですね', '今天はいい天気ですね'), 'kana');
  assert.equal(row('コメント欄に書いてください', '請在コメント欄に書いてください'), 'kana');
  assert.equal(row('ありがとうございました', '謝謝ございました'), 'kana');
  assert.equal(row('本当にそう思います', 'I really そう思います', 'en'), 'kana');
  assert.equal(row('これは何ですか', '이것은 何ですか', 'ko'), 'kana');
});

test('例子表 K 不該判壞：引號內、の、片假名、詞條、中文原文、只剩 2 個 → ok', () => {
  assert.equal(row('「うっせぇわ」を歌います', '要唱「うっせぇわ」'), 'ok');
  assert.equal(row('鬼滅の刃が好き', '喜歡鬼滅の刃'), 'ok');
  assert.equal(row('ホロライブのメンバーです', '是ホロライブのメンバー'), 'ok');
  assert.equal(row('今日はさくらみこと遊ぶ', '今天和さくらみこ玩', 'zh-hant', { glossary: [{ source: 'さくらみこ', target: 'さくらみこ' }] }), 'ok');
  assert.equal(row('她唱了うっせぇわ這首歌', '她唱了うっせぇわ這首歌'), 'ok');
  assert.equal(row('本当ですか', '真的です？'), 'ok');
});

test('例子表 H（殘留諺文）應判壞：①～③ 各回 hangul', () => {
  assert.equal(row('오늘 날씨가 좋네요', '今天날씨가 좋네요'), 'hangul');
  assert.equal(row('감사합니다 여러분', '감사합니다 大家'), 'hangul');
  assert.equal(row('진짜 맛있다', 'Really 맛있다', 'en'), 'hangul');
});

test('例子表 H 不該判壞：書名號內、不到 3 個、目標是 ko → ok', () => {
  assert.equal(row('블랙핑크 콘서트', '「블랙핑크」演唱會'), 'ok');
  assert.equal(row('안녕', '안녕'), 'ok');
  assert.equal(row('오늘 날씨가 좋네요', '오늘 날씨가 좋네요 진짜', 'ko'), 'ok');
  assert.equal(row('今日は', '오늘은 날씨가 좋네요', 'ko'), 'ok');
});

test('例子表 C（整句照抄）應判壞：①～④ 各回 copy（照抄只由 C 決定，不再套 K／H）', () => {
  assert.equal(row('これはテストです', 'これはテストです'), 'copy');
  assert.equal(row('ありがとうございます。', 'ありがとうございます'), 'copy', '標點不同也算照抄');
  assert.equal(row('오늘은 방송 쉽니다', '오늘은 방송 쉽니다'), 'copy');
  assert.equal(row('我們今天去吃飯', '我們今天去吃飯', 'en'), 'copy');
});

test('例子表 C 不該判壞：拉丁字母只記 watch、網址、只有片假名、語氣詞（R2：豁免以整個檢查為範圍，K 也不判）、漢字不到 4 個、中文原文', () => {
  assert.equal(row('iPhone 15 Pro', 'iPhone 15 Pro'), 'watch:copy-latin');
  assert.equal(row('https://example.com', 'https://example.com'), 'watch:copy-latin');
  assert.equal(row('ホロライブ', 'ホロライブ'), 'ok');
  assert.equal(row('はいはい', 'はいはい'), 'ok');
  assert.equal(row('東京', '東京', 'en'), 'ok');
  assert.equal(row('大家好', '大家好'), 'ok');
});

test('例子表 G（亂碼）與 R（短迴圈重複）應判壞', () => {
  assert.equal(row('今日はいい天気', '今天天氣�很好'), 'garbage:fffd');
  assert.equal(row('いいよ', '好的\u0007'), 'garbage:control');
  assert.equal(row('いいよ', '好的<|plamo:msg|>'), 'garbage:tag');
  assert.equal(row('皆さんありがとう', '謝謝大家謝謝大家謝謝大家謝謝大家'), 'repeat');
  assert.equal(row('はい', '我我我我我我我我我'), 'repeat');
});

test('例子表 G／R 不該判壞：原文本身有重複、3 次加油、7 個哈、原文也有 U+FFFD、標點、ー', () => {
  assert.equal(row('ははははは', '哈哈哈哈哈哈哈哈'), 'ok');
  assert.equal(row('がんばって', '加油加油加油'), 'ok');
  assert.equal(row('笑った', '哈哈哈哈哈哈哈'), 'ok');
  assert.equal(row('天気�です', '天氣�'), 'ok');
  assert.equal(row('すごい', '！！！！！！！！！'), 'ok');
  assert.equal(row('すごい', '好厲害ーーーーーーーー'), 'ok');
});

// ---------------------------------------------------------------------------
// 修訂 1 R2：判準順序固定、先中先回
// ---------------------------------------------------------------------------

test('R2 順序：照抄（正規化後相同）只由 C 決定——はいはい 同時符合 K 的數字也回 ok；照抄的假名句回 copy 不回 kana；G 比 C 先', () => {
  assert.equal(row('はいはい', 'はいはい'), 'ok');
  assert.equal(row('ええ、そうですね', 'ええ、そうですね'), 'copy');
  assert.equal(row('これはテストです�', 'これはテストです�'), 'copy', '原文也有 U+FFFD：不算亂碼，照抄由 C 決定');
  assert.equal(row('これはテストです', 'これはテストです\u0001'), 'garbage:control', 'G 先');
  // 不同時才套 K／H，再套 R
  assert.equal(row('ありがとうございました', 'ございましたございましたございましたございました'), 'kana', 'K 比 R 先');
});

test('R2 豁免在檢查函式裡自己成立（非直播路徑、讀快取時不靠呼叫端先濾過）：語氣詞照抄、原文沒有目標語言不該有的文字 → ok', () => {
  for (const s of ['えっ', 'うん', 'あーあー', 'えーと', 'ok']) assert.notEqual(row(s, s), 'copy', s);
  assert.equal(row('12:30', '12:30'), 'ok');
  assert.equal(row('★★★', '★★★'), 'ok');
  assert.equal(row('', ''), 'ok');
});

// ---------------------------------------------------------------------------
// 修訂 1 R3：亂碼看原始輸出；去引號、去詞條只用在殘留規則
// ---------------------------------------------------------------------------

test('R3 引號裡的 U+FFFD、控制字元、PLaMo 標記、私用區字元 → garbage；引號裡沒翻的日文歌名（正常保留）→ ok', () => {
  assert.equal(row('いい曲です', '好歌「�」'), 'garbage:fffd');
  assert.equal(row('いい曲です', '好歌「\u0002」'), 'garbage:control');
  assert.equal(row('いい曲です', '好歌「<|plamo:tag」'), 'garbage:tag');
  assert.equal(row('いい曲です', '好歌「」'), 'garbage:pua');
  assert.equal(row('いい曲です', '好歌'), 'ok', '原文也有私用區字元');
  assert.equal(row('いい曲です', '好歌『\u0085』'), 'garbage:control', 'U+007F–U+009F 也算');
  assert.equal(row('「やっぱりさよならだね」は名曲です', '「やっぱりさよならだね」是名曲'), 'ok');
  // 詞條的字也只在殘留規則前處理裡去掉：詞條裡藏著亂碼一樣抓
  assert.equal(row('みこちゃん', 'みこ�', 'zh-hant', { glossary: [{ source: 'みこ', target: 'みこ�' }] }), 'garbage:fffd');
});

test('換行與定位字元不算控制字元', () => {
  assert.equal(row('一行目です\n二行目です', '第一行\n第二行\t。'), 'ok');
  assert.equal(row('一行目です', '第一行\r\n'), 'ok');
});

// ---------------------------------------------------------------------------
// 前處理
// ---------------------------------------------------------------------------

test('前處理：網頁行內模式的 <a i=k> 標籤與實體兩邊一起去掉（標籤裡的字不算、實體解開後才比）', () => {
  assert.equal(row('<a i=1>これはテストです</a>', '<a i=1>これはテストです</a>'), 'copy');
  assert.equal(row('<a i=1>今日は</a>いい天気ですね', '今天<a i=1>は</a>いい天気ですね'), 'kana');
  assert.equal(row('<a i=1>東京</a>へ行きます', '去<a i=1>東京</a>'), 'ok');
  assert.equal(row('Tom &amp; Jerry', 'Tom & Jerry'), 'watch:copy-latin', '實體解開後相同＝照抄');
  assert.equal(row('a &lt;b&gt; です', 'a <b> 是'), 'ok');
});

test('前處理：命中詞條的原文與譯文兩邊都去掉（使用者把名字對成原樣）', () => {
  const glossary = [{ source: 'ぺこらちゃん', target: 'ぺこらちゃん' }];
  assert.equal(row('ぺこらちゃんがかわいい', 'ぺこらちゃん很可愛', 'zh-hant', { glossary }), 'ok');
  assert.equal(row('ぺこらちゃんがかわいい', 'ぺこらちゃん很可愛'), 'kana', '沒有詞條時：譯文 6 個平假名、比例過三成');
});

test('前處理：整句都是引號時照常檢查（去掉後沒有字母 → 用去掉前的文字）', () => {
  assert.equal(row('「今日はいい天気ですね」', '「今天はいい天気ですね」'), 'kana');
  assert.equal(row('「今日はいい天気ですね」', '「今天天氣很好」'), 'ok');
  assert.equal(row('"ありがとうございました"', '"謝謝ございました"'), 'kana', '成對的半形雙引號');
});

test('前處理：原文引號外有字、譯文只剩引號（模型漏翻後半）→ 譯文去引號後沒有字母也不判殘留（往安全方向）', () => {
  assert.equal(row('「うっせぇわ」を歌います', '「うっせぇわ」'), 'ok');
});

test('srcIsChinese：原文含這些字（這們嗎呢她說會麼什吧啊對…）→ K 與「以假名為準的照抄」都不做；故意不收的字（的了在他会）照常', () => {
  assert.equal(row('這首歌叫做ありがとうございました', '這首歌叫做ありがとうございました'), 'ok');
  assert.equal(row('她說ありがとうございました', '她說謝謝ございました'), 'ok');
  assert.equal(row('私の歌ありがとうございました', '私の歌ありがとうございました'), 'copy', '的了在他会 不在表裡（日文也用）');
  // 夾在兩段假名中間（有日文語法的跡象），只看字表的效果
  for (const ch of '這这們们嗎吗呢她妳沒說说會麼么什吧啊對对') assert.equal(row(`ありがとう${ch}ございました`, `ありがとう${ch}ございました`), 'ok', ch);
  for (const ch of '的了在他会個為还還没与') assert.equal(row(`ありがとう${ch}ございました`, `ありがとう${ch}ございました`), 'copy', ch);
});

test('真模型把關的誤判（已修）：繁中夾日文的段落沒有計畫列的字也不判照抄——中文全形逗號「，」、中文虛詞（跟很您…）、日文寫成不同字形的繁體／簡體字（灣國學…）都算中文原文', () => {
  assert.equal(row('我最近在追ぼっち・ざ・ろっく！，劇情超可愛。', '我最近在追ぼっち・ざ・ろっく！，劇情超可愛。'), 'ok');
  assert.equal(row('昨天在日本買了ポッキー跟じゃがりこ，回台灣分給同事。', '昨天在日本買了ポッキー跟じゃがりこ，回台灣分給同事。'), 'ok');
  for (const ch of '很跟您灣國學门问电') assert.equal(row(`ありがとう${ch}ございました`, `ありがとう${ch}ございました`), 'ok', ch);
  // 日文的新字體（和簡體字同形的 写、当、区 等）照常是日文
  for (const ch of '写当区号画国来') assert.equal(row(`ありがとう${ch}ございました`, `ありがとう${ch}ございました`), 'copy', ch);
  assert.equal(row('今日はいい天気ですね、散歩しましょう。', '今天はいい天気ですね、散歩しましょう。'), 'kana', '日文的「、」不算');
});

test('真模型把關的誤判（已修）：日文語法的跡象——有漢字時，帶平假名的假名串要至少 2 段（被漢字或標點隔開）才當日文原文；中文句子夾一個日文名字（平假名擠在一段）→ K、照抄都不判', () => {
  assert.equal(row('我最近在追ぼっち・ざ・ろっく', '我最近在追ぼっち・ざ・ろっく'), 'ok');
  assert.equal(row('推薦大家吃じゃがりこ', '推薦大家吃じゃがりこ'), 'ok');
  assert.equal(row('推薦大家吃じゃがりこ', '推薦大家吃じゃがりこ吧'), 'ok', '不是照抄時 K 也不判');
  // 日文：假名穿插在漢字之間 → 照判
  assert.equal(row('今日はいい天気ですね', '今日はいい天気ですね'), 'copy');
  assert.equal(row('ご視聴ありがとうございました', 'ご視聴ありがとうございました'), 'copy');
  assert.equal(row('よろしくお願いします', '請多お願いします'), 'kana');
  // 沒有漢字的整句假名照判（不靠段數）
  assert.equal(row('ありがとうございます', 'ありがとうございます'), 'copy');
  // 已知放過：只有一段假名的日文短句（往安全方向）
  assert.equal(row('関係者によりますと', '関係者によりますと'), 'ok');
});

test('Codex 審查 finding 1：整句只是詞彙表明確對成原樣的名字（さくらみこ→さくらみこ、김민수→김민수）被照留 → 不判照抄；名字以外還有沒翻的原文照判；沒有詞彙表時照舊判', () => {
  const g = (name) => ({ glossary: [{ source: name, target: name }] });
  assert.equal(row('さくらみこ', 'さくらみこ', 'zh-hant', g('さくらみこ')), 'ok');
  assert.equal(row('김민수', '김민수', 'zh-hant', g('김민수')), 'ok');
  assert.equal(row('さくらみこ！', 'さくらみこ', 'zh-hant', g('さくらみこ')), 'ok', '標點不算');
  assert.equal(row('さくらみこ、ありがとうございます', 'さくらみこ、ありがとうございます', 'zh-hant', g('さくらみこ')), 'copy', '名字以外還有沒翻的原文');
  assert.equal(row('さくらみこ', 'さくらみこ'), 'copy', '沒有詞彙表：照舊（不處理清單「整句只有平假名的人名」）');
  assert.equal(row('さくらみこ', 'さくらみこ', 'zh-hant', { glossary: [{ source: 'さくらみこ', target: '櫻巫女' }] }), 'copy', '詞條不是對成原樣：照判');
});

test('真模型把關的誤判（已修）：整句只是引號、書名號裡的一個名字被照留（『ぼっち・ざ・ろっく！』→《ぼっち・ざ・ろっく！》）→ 不判照抄；引號外還有日文的照判', () => {
  assert.equal(row('『ぼっち・ざ・ろっく！』', '《ぼっち・ざ・ろっく！》'), 'ok');
  assert.equal(row('「うっせぇわ」', '「うっせぇわ」'), 'ok');
  assert.equal(row('「うっせぇわ」を歌います', '「うっせぇわ」を歌います'), 'copy');
  assert.equal(row('『ぼっち・ざ・ろっく！』', '《ぼっち・ざ・ろっく！\uFFFD》'), 'garbage:fffd', '亂碼照抓');
});

test('真模型把關的誤判（已修）：H 只算諺文音節，單獨的字母（ㅋㅋ、ㅎㅎ、ㅠㅠ：笑聲、表情）照留不算殘留', () => {
  assert.equal(row('ㅋㅋㅋㅋ 진짜 웃기다', 'ㅋㅋㅋㅋ 真的好笑'), 'ok');
  assert.equal(row('ㅠㅠ 너무 슬퍼요', 'ㅠㅠ 好難過'), 'ok');
  assert.equal(row('ㅋㅋㅋㅋ 진짜 웃기다', 'ㅋㅋㅋㅋ 진짜 웃겨'), 'hangul', '音節殘留照判');
});

test('直播 srcLang：已知又不是 ja → K 不做；不是 ko → H 不做；null／ja 照做；照抄的 C 不看 srcLang', () => {
  assert.equal(row('今日はいい天気ですね', '今天はいい天気ですね', 'zh-hant', { srcLang: 'zh' }), 'ok');
  assert.equal(row('今日はいい天気ですね', '今天はいい天気ですね', 'zh-hant', { srcLang: 'ja' }), 'kana');
  assert.equal(row('今日はいい天気ですね', '今天はいい天気ですね', 'zh-hant', { srcLang: null }), 'kana');
  assert.equal(row('오늘 날씨가 좋네요', '今天날씨가 좋네요', 'zh-hant', { srcLang: 'ja' }), 'ok');
  assert.equal(row('오늘 날씨가 좋네요', '今天날씨가 좋네요', 'zh-hant', { srcLang: 'ko' }), 'hangul');
  assert.equal(row('これはテストです', 'これはテストです', 'zh-hant', { srcLang: 'zh' }), 'copy');
});

test('目標 ja：中文原文照抄、漢字殘留都不判（這一版不判；列在不處理清單）；韓文原文殘留諺文照判', () => {
  assert.equal(row('我們今天去吃飯', '我們今天去吃飯', 'ja'), 'ok');
  assert.equal(row('今天天氣很好', '今天天気很好', 'ja'), 'ok');
  assert.equal(row('오늘 날씨가 좋네요', '今日は날씨가 좋네요', 'ja'), 'hangul');
  assert.equal(row('これはテストです', 'これはテストです', 'ja'), 'ok', '目標 ja：平假名照抄不判');
});

test('V8 的 Unicode 屬性：ー（Lm）、・、゛ 不算平假名；ゝ、っ、ぇ 算；の 不算進殘留數', () => {
  assert.equal(row('ありがとう', '謝謝ーーー・・・゛゛゛'), 'ok');
  assert.equal(row('ありがとう', '謝謝っっぇ'), 'kana');
  assert.equal(row('ありがとう', '謝謝ののの'), 'ok');
});

test('門檻：K 的 3 個與三成——長的英文句子夾 3 個平假名（不到三成）放過；短句過三成判壞', () => {
  assert.equal(row('本当にそう思います', 'I really think so, and honestly that is what I believe そうです'), 'ok');
  assert.equal(row('本当にそう思います', '我真的そうです'), 'kana');
});

test('重複規則：多字單位連續 4 次才判、3 次不判；單位要有字母（標點、ー 不算）；原文同一個字連續 3 次或多字單位連續 2 次 → 整條不做', () => {
  assert.equal(row('いいね', '不錯喔不錯喔不錯喔'), 'ok');
  assert.equal(row('いいね', '不錯喔不錯喔不錯喔不錯喔'), 'repeat');
  assert.equal(row('いいね', '...........'), 'ok');
  assert.equal(row('すごいすごい', '好厲害好厲害好厲害好厲害'), 'ok', '原文 すごい 連續 2 次');
  assert.equal(row('www', '哈哈哈哈哈哈哈哈哈'), 'ok', '原文 w 連續 3 次');
  assert.equal(row('いいね', '好啊 好啊 好啊 好啊'), 'repeat', '帶空白的單位也算');
  assert.equal(row('いいね', '好啊 好啊 好啊'), 'ok');
  assert.equal(row('皆さんありがとう', '謝謝大家，謝謝大家，謝謝大家，謝謝大家。'), 'repeat', '分隔字元串起來、最後一個換成句號也算');
  assert.equal(row('皆さんありがとう', '謝謝大家，謝謝大家，謝謝大家。'), 'ok', '3 次不算');
  assert.equal(row('笑った', '哈哈哈哈哈哈哈。'), 'ok', '7 個哈不會被當成「哈哈」×3.5');
});

test('重複規則在 5000 字的病態輸入下 50 ms 內回（在子行程裡跑、設時限：會回溯的寫法被砍掉而失敗，不會卡住整個測試）', () => {
  const { spawnSync } = require('node:child_process');
  const mod = JSON.stringify(path.join(__dirname, '..', 'plamo-check.js'));
  const code = `const { checkTranslation } = require(${mod});
const out = [];
const cases = [
  ['あ'.repeat(10), 'ab'.repeat(2499) + 'x'],
  ['ねこ', 'a'.repeat(5000)],
  ['ねこ', 'abcdefghij'.repeat(499) + 'abcdefghi'],
  ['ねこ', Array.from({ length: 5000 }, (_, i) => String.fromCharCode(0x4e00 + (i % 9))).join('')],
  ['ありがとう'.repeat(1000), '謝'.repeat(5000)],
  ['ねこ', Array.from({ length: 5000 }, (_, i) => String.fromCharCode(0x4e00 + ((i * 7919) % 20000))).join('')],
];
for (const [src, dst] of cases) {
  const t = process.hrtime.bigint();
  checkTranslation({ src, dst, lang: 'zh-hant' });
  out.push(Number(process.hrtime.bigint() - t) / 1e6);
}
process.stdout.write(JSON.stringify(out));`;
  const p = spawnSync(process.execPath, ['-e', code], { timeout: 5000, encoding: 'utf8' });
  assert.equal(p.signal, null, `子行程被時限砍掉：signal=${p.signal}`);
  assert.equal(p.status, 0, p.stderr);
  for (const ms of JSON.parse(p.stdout)) assert.ok(ms < 50, `${ms} ms`);
});

test('輸入不是字串（null、數字）不丟例外', () => {
  assert.deepEqual(checkTranslation({ src: null, dst: undefined, lang: 'zh-hant' }), { ok: true });
  assert.equal(checkTranslation({ src: 123, dst: 456, lang: 'en' }).ok, true);
});

// ---------------------------------------------------------------------------
// 語氣詞（從 live-plamo.js 搬來；live-plamo.js 原樣再匯出）
// ---------------------------------------------------------------------------

test('FILLERS／isFillerOnly 搬到 plamo-check.js；live-plamo.js 再匯出同一個函式與清單', () => {
  const lp = require('../live-plamo');
  assert.equal(lp.isFillerOnly, isFillerOnly);
  assert.equal(lp.FILLERS, FILLERS);
  assert.equal(isFillerOnly('えっえっ'), true);
  assert.equal(isFillerOnly('逃げ'), false);
});

// ---------------------------------------------------------------------------
// 第 3 樣：上下文挑選
// ---------------------------------------------------------------------------

test('normalizeForCompare：NFKC、轉小寫、去掉空白與標點符號', () => {
  assert.equal(normalizeForCompare(' ＡＢＣ，ｄｅｆ！ 「x」 '), 'abcdefx');
  assert.equal(normalizeForCompare('ありがとうございます。'), 'ありがとうございます');
});

test('isCopyPair：正規化後相等才算', () => {
  assert.equal(isCopyPair('ホロライブ', 'ホロライブ'), true);
  assert.equal(isCopyPair('Hello!', 'hello'), true);
  assert.equal(isCopyPair('ホロライブ', 'hololive'), false);
});

test('nearDuplicate：較短那句不到 8 字一律不算；夠長時雙字組重疊 6 成以上算；完全相同且夠長也算', () => {
  assert.equal(nearDuplicate('できましたか？', 'できました。'), false, '短問短答');
  assert.equal(nearDuplicate('おはよう', 'おはよう'), false, '短的完全相同也不算');
  assert.equal(nearDuplicate('今日も一日がんばりましょう', '今日も一日がんばりましょう'), true);
  assert.equal(nearDuplicate('このあと急いで逃げてしまいます', 'このあと急いで逃げてしまいました'), true, '只差語尾');
  assert.equal(nearDuplicate('今日は雨が降っています', '明日の会議は午後三時からです'), false);
  assert.equal(nearDuplicate('', 'abc'), false);
});

test('pickContext：先取最後 maxItems 對再過濾、不往更舊的補；拿掉照抄對與近似重複；maxChars 從最舊的丟', () => {
  const h = [
    { src: '一番古い文章です', dst: '最舊的句子' },
    { src: 'ホロライブ', dst: 'ホロライブ' },
    { src: 'このあと急いで逃げてしまいます', dst: '接下來趕快逃走' },
  ];
  assert.deepEqual(pickContext(h, 'このあと急いで逃げてしまいました', { maxItems: 2 }), [], '最後 2 對：一對照抄、一對近似重複 → 都拿掉，不補更舊的');
  assert.deepEqual(pickContext(h, '別の話をしましょう', { maxItems: 2 }), [h[2]]);
  assert.deepEqual(pickContext(h, '別の話をしましょう', { maxItems: 3 }), [h[0], h[2]]);
  const short = [{ src: 'できましたか？', dst: '做好了嗎？' }];
  assert.deepEqual(pickContext(short, 'できました。', { maxItems: 2 }), short, '短答照帶');
  const long = [{ src: 'あ'.repeat(10), dst: 'a'.repeat(10) }, { src: 'い'.repeat(5), dst: 'b'.repeat(5) }];
  assert.deepEqual(pickContext(long, '次', { maxItems: 2, maxChars: 15 }), [long[1]], '合計超過從最舊的丟');
  assert.deepEqual(pickContext([], 'x', { maxItems: 2 }), []);
  assert.deepEqual(pickContext(undefined, 'x', {}), []);
  assert.deepEqual(pickContext(h, 'x', {}), [h[0], h[2]], '沒給 maxItems：只過濾');
});
