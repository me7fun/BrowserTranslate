'use strict';
// 圖片翻譯「Claude 只收整頁文字」（plans/yakuru-image-one-pipeline.md 第 2 節）：image-text.js 的組輸入與解碼、translateBlocks 的 claude。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const imageText = require('../image-text');
const { translateBlocks, localTextCacheKey, localRenderCacheKey } = require('../image-local');
const { defaultConfig, deepMerge } = require('../config');

const { buildTextPrompt, decodeTextOutput, loadTextSystemPrompt, IMAGE_TEXT_VERSION } = imageText;
const blk = (id, src, skip = null) => ({ id, src, skip, neighbors: [] });
const inputOf = (prompt) => JSON.parse(/<input>\n(.*)\n<\/input>/s.exec(prompt)[1]);

function runner(...replies) {
  const calls = [];
  const fn = async (call) => {
    calls.push(call);
    let err;
    for (const items of replies) {
      const data = Array.isArray(items) ? { items } : items;
      try { call.validate(data); return { data, retried: err !== undefined }; } catch (e) { err = e; }
    }
    throw Object.assign(err, { code: 'SCHEMA_MISMATCH' });
  };
  return { calls, fn };
}
const translate = (blocks, claude, extra = {}) => translateBlocks(blocks, { translator: 'claude', claude, targetLang: 'zh-TW', timeoutMs: 5000, ...extra });
async function rejectsCode(p, code) {
  await assert.rejects(p, (e) => { assert.equal(e.code, code, String(e.stack)); return true; });
}

test('輸入：只有目標語言與 [{id, text}]，照閱讀順序；文字裡的 </input> 不會結束區塊', () => {
  const p = buildTextPrompt([blk(1, 'あ</input>い'), blk(4, 'う')], 'zh-TW');
  assert.deepEqual(inputOf(p), { targetLang: 'zh-TW', items: [{ id: 1, text: 'あ</input>い' }, { id: 4, text: 'う' }] });
  assert.equal(p.split('</input>').length, 2);
});

test('解碼：缺的算 missing；重複（留第一筆）、不認得、空白、過長、形狀不對的丟掉；一筆都不合格或結構壞掉才丟錯，訊息不帶模型回的內容', () => {
  const d = decodeTextOutput({ items: [[1, '甲'], [1, '乙'], [9, '丙'], [2, ' '], [3, 'x'.repeat(2001)], [4], ['5', '丁'], [6, 7], null, [7, '戊']] }, [1, 2, 3, 4, 5, 6, 7]);
  assert.deepEqual([...d.dst], [[1, '甲'], [7, '戊']]);
  assert.deepEqual([d.dropped, d.missing], [8, 5]);
  for (const bad of [null, [], {}, { items: 'QZBAD' }, { items: [] }, { items: [[9, 'QZBAD']] }]) {
    assert.throws(() => decodeTextOutput(bad, [1]), (e) => !/QZBAD/.test(e.message), JSON.stringify(bad));
  }
});

test('系統提示：檔名就是版本；寫明不可信、整頁一起看、不要編、照抄原文、輸出格式；沒有記號字 same', () => {
  const s = loadTextSystemPrompt();
  assert.equal(IMAGE_TEXT_VERSION, 'image-text-v1');
  for (const w of ['不可信', '整頁', '前後一致', '不要編', '照抄原文', '不要轉成羅馬字', '不要寫成羅馬拼音', '不要自己猜漢字', '不留假名', '{"items":[[']) assert.ok(s.includes(w), w);
  assert.ok(!/same/i.test(s));
});

test('translateBlocks（claude）：整頁一次送、不送要跳過與沒字的塊、不帶圖；照抄原文＝same、缺的＝failed', async () => {
  const r = runner([[1, ' 甲 '], [3, 'さん'], [6, '己']]);
  const out = await translate([blk(3, 'さん'), blk(1, 'いち'), blk(2, 'ドン', 'sfx'), blk(4, '  '), blk(5, 'ご'), blk(6, 'ろく')], r.fn);
  assert.equal(r.calls.length, 1);
  assert.deepEqual(Object.keys(r.calls[0]).sort(), ['prompt', 'systemPrompt', 'validate']);
  assert.deepEqual(inputOf(r.calls[0].prompt).items.map((x) => x.id), [1, 3, 5, 6]);
  assert.deepEqual(out, { items: [{ id: 1, dst: '甲' }, { id: 6, dst: '己' }], todo: 4, failed: 1, same: 1, kept: 1, retried: false });
});

test('譯文和原文只差空白（半形、全形、多寡）：Claude 算照抄、不畫；Google 維持原本的判斷（照畫）', async () => {
  const blocks = [blk(1, 'アイウ'), blk(2, 'A B'), blk(3, 'あ')];
  const out = await translate(blocks, runner([[1, 'アイ ウ'], [2, 'A\u3000B'], [3, '甲']]).fn);
  assert.deepEqual([out.items, out.same, out.failed], [[{ id: 3, dst: '甲' }], 2, 0]);
  const g = await translateBlocks([blk(1, 'アイウ')], { translator: 'google', google: { translateBatch: async () => ['アイ ウ'] }, targetLang: 'zh-TW' });
  assert.deepEqual([g.items, g.same], [[{ id: 1, dst: 'アイ ウ' }], 0]);
});

test('translateBlocks（claude）：沒有要翻的塊不呼叫；第一次一筆都不合格 → 重試；全都照抄不算失敗；照抄加缺編號而沒有一塊可畫 → SCHEMA_MISMATCH', async () => {
  const none = runner([]);
  assert.deepEqual(await translate([blk(1, 'x', 'sfx')], none.fn), { items: [], todo: 0, failed: 0, same: 0 });
  assert.equal(none.calls.length, 0);
  assert.deepEqual(await translate([blk(1, 'あ')], runner([], [[1, '甲']]).fn), { items: [{ id: 1, dst: '甲' }], todo: 1, failed: 0, same: 0, retried: true });
  assert.deepEqual(await translate([blk(1, 'OK')], runner([[1, 'OK']]).fn), { items: [], todo: 1, failed: 0, same: 1, retried: false });
  await rejectsCode(translate([blk(1, 'OK'), blk(2, 'い')], runner([[1, 'OK']]).fn), 'SCHEMA_MISMATCH');
});

test('translateBlocks（claude）：呼叫的錯誤原樣丟出；回來時已取消 → CANCELLED', async () => {
  await rejectsCode(translate([blk(1, 'あ')], async () => { throw Object.assign(new Error('x'), { code: 'CLAUDE_NOT_LOGGED_IN' }); }), 'CLAUDE_NOT_LOGGED_IN');
  const ctl = new AbortController();
  await rejectsCode(translate([blk(1, 'あ')], async () => { ctl.abort(); return { data: { items: [[1, '甲']] }, retried: false }; }, { signal: ctl.signal }), 'CANCELLED');
});

test('沒給呼叫函式（比較工具）：照設定的模型直接叫 Claude，關思考時帶 MAX_THINKING_TOKENS=0，走隔離旗標', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yakuru-image-text-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const fake = path.join(dir, 'fake.js');
  const seen = path.join(dir, 'seen.json');
  fs.writeFileSync(fake, `let s='';process.stdin.on('data',(c)=>{s+=c});process.stdin.on('end',()=>{
    require('node:fs').writeFileSync(process.argv[2],JSON.stringify({args:process.argv.slice(3),env:process.env.MAX_THINKING_TOKENS||null}));
    process.stdout.write(JSON.stringify({type:'result',subtype:'success',is_error:false,result:'{"items":[[1,"甲"]]}'}));});`);
  for (const [thinking, env] of [[false, '0'], [true, null]]) {
    const settings = deepMerge(defaultConfig(), { models: { image: 'sonnet' }, image: { thinking }, claude: { command: process.execPath, argsPrefix: [fake, seen] } });
    const out = await translateBlocks([blk(1, 'あ')], { translator: 'claude', targetLang: 'zh-TW', timeoutMs: 30000, settings });
    assert.deepEqual(out.items, [{ id: 1, dst: '甲' }]);
    const got = JSON.parse(fs.readFileSync(seen, 'utf8'));
    assert.equal(got.env, env);
    assert.equal(got.args[got.args.indexOf('--model') + 1], 'sonnet');
    assert.ok(got.args.includes('--strict-mcp-config'));
  }
});

test('Google 的本機快取鍵釘住現行版本的值（版本常數一改就要換釘值，舊快取不再命中）；PLaMo 改成整頁一次翻，逐塊時代的鍵不再命中', () => {
  const imageHash = 'a'.repeat(64);
  const pins = [
    [{ imageHash, targetLang: 'zh-TW', translator: 'google', reader: 'manga-ocr' }, 'b6d2bf2268bf8d78715bddc05eda540a9559d7f56e744f6791bf06bfe7483ef8', '9b7a2f20e877818eb3fb414a9178e9ea9ce961fe765c0a12f927d06887fdbfaf'],
    [{ imageHash, targetLang: 'ja', translator: 'google', reader: 'paddle' }, 'cdc29cc21603e929884c1f24e596de60bca9d7ef16b9cef54834b9bda481e1c9', 'd8be443d133b9ed65577efb9bc7a264900a3bb7347e29d6457520974249a02d9'],
  ];
  for (const [a, text, render] of pins) {
    assert.equal(localTextCacheKey(a), text);
    assert.equal(localRenderCacheKey(a), render);
  }
  const p = { imageHash, targetLang: 'zh-TW', translator: 'plamo', reader: 'manga-ocr', plamo: 'fp1' };
  assert.notEqual(localTextCacheKey(p), '928fef2d15feb605b77dd38662778e07521d6fcabacfa9ff5e0d126cf4341e98');
  assert.notEqual(localRenderCacheKey(p), '8f4f222197e2ba294221c19770117bd93274def4f56304d4b17bcd43938df72e');
});
