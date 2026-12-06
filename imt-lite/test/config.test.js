'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const {
  loadOrCreateConfig, createConfigStore, validateSettings, sanitizePatch,
  defaultConfig, deepMerge, toPublicSettings, UI_LANGS,
} = require('../config');

let root;
test.before(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'imt-lite-config-test-')); });
test.after(() => { fs.rmSync(root, { recursive: true, force: true }); });

function freshPath(name) {
  const dir = fs.mkdtempSync(path.join(root, `${name}-`));
  return path.join(dir, 'config.json');
}

test('首次啟動自動建檔，含 64 字元隨機 token', async () => {
  const p = freshPath('create');
  const { config, created } = await loadOrCreateConfig(p);
  assert.equal(created, true);
  assert.match(config.token, /^[0-9a-f]{64}$/);
  const onDisk = JSON.parse(fs.readFileSync(p, 'utf8'));
  assert.deepEqual(onDisk, config);
  assert.equal(onDisk.port, 8787);
  assert.equal(onDisk.claude.command, 'auto');
  // 第二次讀取沿用同一個 token
  const again = await loadOrCreateConfig(p);
  assert.equal(again.created, false);
  assert.equal(again.config.token, config.token);
  // 不留暫存檔
  assert.deepEqual(fs.readdirSync(path.dirname(p)), ['config.json']);
});

test('既有檔案缺欄位時以預設值補上；內容不合法時丟錯且訊息不含 token', async () => {
  const p = freshPath('partial');
  fs.writeFileSync(p, JSON.stringify({ token: 'a'.repeat(64), port: 9000 }));
  const { config } = await loadOrCreateConfig(p);
  assert.equal(config.port, 9000);
  assert.equal(config.models.subtitles, 'sonnet');

  const bad = freshPath('bad');
  const secret = 'b'.repeat(64);
  fs.writeFileSync(bad, JSON.stringify({ token: secret, port: 80 }));
  await assert.rejects(loadOrCreateConfig(bad), (err) => {
    assert.match(err.message, /port/);
    assert.ok(!err.message.includes(secret));
    return true;
  });
});

test('config.json 語法壞在 token 旁邊：錯誤訊息不含 token 的任何片段', async () => {
  const p = freshPath('syntax');
  const secret = '0123456789abcdef'.repeat(4);
  fs.writeFileSync(p, `{ "port": 8787, "token": "${secret}" x, "concurrency": 2 }`);
  // 先確認 V8 的原始訊息本身就會夾帶原文（這正是要防的）
  let raw = '';
  try { JSON.parse(fs.readFileSync(p, 'utf8')); } catch (e) { raw = e.message; }
  assert.ok(raw.length > 0);
  await assert.rejects(loadOrCreateConfig(p), (err) => {
    for (let i = 0; i + 8 <= secret.length; i++) {
      assert.ok(!err.message.includes(secret.slice(i, i + 8)), '訊息含 token 片段');
    }
    assert.match(err.message, /不是合法的 JSON/);
    return true;
  });
});

test('validateSettings 回傳所有錯誤明細並正規化 disabledSites', () => {
  const c = defaultConfig();
  c.token = 'x'.repeat(64);
  c.general.disabledSites = [' a.com ', 'a.com', 'b.com'];
  const ok = validateSettings(c);
  assert.deepEqual(ok.errors, []);
  assert.deepEqual(ok.value.general.disabledSites, ['a.com', 'b.com']);

  const bad = deepMerge(c, { port: 'abc', concurrency: 0, timeouts: { subtitles: 0 }, models: { image: 'gpt' } });
  const r = validateSettings(bad);
  const paths = r.errors.map((e) => e.path).sort();
  assert.deepEqual(paths, ['concurrency', 'models.image', 'port', 'timeouts.subtitles']);
});

test('sanitizePatch：token／claude 忽略、不認得的欄位與型別錯誤回報', () => {
  const r1 = sanitizePatch({ token: 'zzz', claude: { command: 'x' }, port: 9000 });
  assert.deepEqual(r1.errors, []);
  assert.deepEqual(r1.patch, { port: 9000 });

  const r2 = sanitizePatch({ foo: 1, general: { bar: 2 }, timeouts: 5 });
  assert.deepEqual(r2.errors.map((e) => e.path).sort(), ['foo', 'general.bar', 'timeouts']);
});

test('deepMerge：物件逐層合併、陣列整個取代', () => {
  const m = deepMerge({ a: { b: 1, c: 2 }, l: [1, 2, 3] }, { a: { c: 9 }, l: [4] });
  assert.deepEqual(m, { a: { b: 1, c: 9 }, l: [4] });
});

test('toPublicSettings 去掉 claude 區塊但保留 token', () => {
  const c = defaultConfig();
  c.token = 't'.repeat(64);
  const pub = toPublicSettings(c);
  assert.equal(pub.claude, undefined);
  assert.equal(pub.token, c.token);
});

async function makeStore(name, opts) {
  const p = freshPath(name);
  const { config } = await loadOrCreateConfig(p);
  return { p, config, store: createConfigStore(p, config, opts) };
}

test('合法更新寫檔並換掉記憶體設定；get() 回傳凍結物件', async () => {
  const { p, store } = await makeStore('update');
  const { settings } = await store.update({ concurrency: 4, models: { subtitles: 'haiku' } });
  assert.equal(settings.concurrency, 4);
  assert.equal(settings.models.subtitles, 'haiku');
  assert.equal(settings.models.image, 'opus');
  assert.equal(store.get().concurrency, 4);
  assert.ok(Object.isFrozen(store.get()));
  assert.ok(Object.isFrozen(store.get().models));
  assert.equal(JSON.parse(fs.readFileSync(p, 'utf8')).concurrency, 4);
});

test('非法輸入不寫檔、記憶體不變', async () => {
  const { p, store } = await makeStore('invalid');
  const before = fs.readFileSync(p);
  const cases = [
    { port: 80 }, { port: 70000 }, { port: 'abc' },
    { concurrency: 0 }, { concurrency: -1 },
    { timeouts: { subtitles: 0 } }, { timeouts: { image: -5 } },
    { models: { subtitles: 'gpt-4' } },
  ];
  for (const patch of cases) {
    await assert.rejects(store.update(patch), (err) => {
      assert.equal(err.code, 'INVALID_SETTINGS');
      assert.ok(err.details.length > 0, JSON.stringify(patch));
      return true;
    });
  }
  assert.deepEqual(fs.readFileSync(p), before);
  assert.equal(store.get().concurrency, 2);
});

test('token 與 claude 欄位不可經 update 修改', async () => {
  const { p, config, store } = await makeStore('protect');
  const { settings } = await store.update({ token: '', claude: { command: 'C:\\evil.exe', argsPrefix: ['x'] }, concurrency: 3 });
  assert.equal(settings.token, config.token);
  assert.equal(settings.claude.command, 'auto');
  assert.deepEqual(settings.claude.argsPrefix, []);
  const onDisk = JSON.parse(fs.readFileSync(p, 'utf8'));
  assert.equal(onDisk.token, config.token);
  assert.equal(onDisk.claude.command, 'auto');
});

test('同時發出兩筆改不同欄位的 update，兩個欄位都留下', async () => {
  const { p, store } = await makeStore('concurrent');
  await Promise.all([
    store.update({ concurrency: 5 }),
    store.update({ models: { live: 'opus' } }),
    store.update({ general: { theme: 'dark' } }),
  ]);
  const s = store.get();
  assert.equal(s.concurrency, 5);
  assert.equal(s.models.live, 'opus');
  assert.equal(s.general.theme, 'dark');
  const onDisk = JSON.parse(fs.readFileSync(p, 'utf8'));
  assert.equal(onDisk.concurrency, 5);
  assert.equal(onDisk.models.live, 'opus');
  assert.equal(onDisk.general.theme, 'dark');
});

test('一筆寫檔失敗後，記憶體與磁碟不變，下一筆仍能成功', async () => {
  let failNext = false;
  const fsp = {
    ...fs.promises,
    readFile: fs.promises.readFile,
    mkdir: fs.promises.mkdir,
    unlink: fs.promises.unlink,
    rename: fs.promises.rename,
    writeFile: async (...args) => {
      if (failNext) { failNext = false; const e = new Error('模擬磁碟寫入失敗'); e.code = 'EIO'; throw e; }
      return fs.promises.writeFile(...args);
    },
  };
  const { p, store } = await makeStore('writefail', { fsp });
  const before = fs.readFileSync(p);
  failNext = true;
  const first = store.update({ concurrency: 7 });
  const second = store.update({ concurrency: 8 });
  await assert.rejects(first, /模擬磁碟寫入失敗/);
  const r = await second;
  assert.equal(r.settings.concurrency, 8);
  assert.notDeepEqual(fs.readFileSync(p), before);
  assert.equal(JSON.parse(fs.readFileSync(p, 'utf8')).concurrency, 8);
  // 失敗的那筆沒留下暫存檔
  assert.deepEqual(fs.readdirSync(path.dirname(p)), ['config.json']);
});

// ---------------------------------------------------------------------------
// 介面語言 general.uiLang
// ---------------------------------------------------------------------------

const BAD_UI_LANGS = ['zh-CN', 'fr', '', 123, null];

test('uiLang：UI_LANGS 固定三個、預設 zh-TW、首次建檔即寫入', async () => {
  assert.deepEqual([...UI_LANGS], ['zh-TW', 'en', 'ja']);
  assert.ok(Object.isFrozen(UI_LANGS));
  assert.equal(defaultConfig().general.uiLang, 'zh-TW');
  const p = freshPath('uilang-create');
  const { config } = await loadOrCreateConfig(p);
  assert.equal(config.general.uiLang, 'zh-TW');
  assert.equal(JSON.parse(fs.readFileSync(p, 'utf8')).general.uiLang, 'zh-TW');
});

test('uiLang：舊設定檔缺這欄（有 general 無 uiLang／完全沒有 general）→ 載入後補上 zh-TW、其他值保留', async () => {
  const a = freshPath('uilang-old-general');
  fs.writeFileSync(a, JSON.stringify({ token: 'a'.repeat(64), general: { targetLang: 'ja', theme: 'dark' } }));
  const ra = await loadOrCreateConfig(a);
  assert.equal(ra.created, false);
  assert.equal(ra.config.general.uiLang, 'zh-TW');
  assert.equal(ra.config.general.targetLang, 'ja');
  assert.equal(ra.config.general.theme, 'dark');

  const b = freshPath('uilang-old-nogeneral');
  fs.writeFileSync(b, JSON.stringify({ token: 'b'.repeat(64), port: 9001 }));
  const rb = await loadOrCreateConfig(b);
  assert.equal(rb.config.general.uiLang, 'zh-TW');
  assert.equal(rb.config.port, 9001);
  assert.deepEqual(rb.config.general, defaultConfig().general);
});

test('uiLang：validateSettings 接受三個合法值、拒絕非法值且明細 path 為 general.uiLang', () => {
  const base = defaultConfig();
  base.token = 'x'.repeat(64);
  for (const lang of UI_LANGS) {
    const r = validateSettings(deepMerge(base, { general: { uiLang: lang } }));
    assert.deepEqual(r.errors, [], lang);
    assert.equal(r.value.general.uiLang, lang);
  }
  for (const lang of BAD_UI_LANGS) {
    const r = validateSettings(deepMerge(base, { general: { uiLang: lang } }));
    assert.equal(r.value, null, JSON.stringify(lang));
    assert.deepEqual(r.errors.map((e) => e.path), ['general.uiLang'], JSON.stringify(lang));
  }
  // 欄位整個不見也不行（loadOrCreateConfig 先以預設值補齊，所以正常不會走到這裡）
  const missing = deepMerge(base, {});
  delete missing.general.uiLang;
  assert.deepEqual(validateSettings(missing).errors.map((e) => e.path), ['general.uiLang']);
});

test('uiLang：sanitizePatch 允許並原樣保留（不驗列舉值）', () => {
  for (const lang of [...UI_LANGS, 'fr']) {
    const r = sanitizePatch({ general: { uiLang: lang } });
    assert.deepEqual(r.errors, [], JSON.stringify(lang));
    assert.deepEqual(r.patch, { general: { uiLang: lang } });
  }
});

test('uiLang：store.update 接受三個合法值並寫檔；非法值拒絕、磁碟與記憶體不變', async () => {
  const { p, store } = await makeStore('uilang-update');
  for (const lang of ['en', 'ja', 'zh-TW']) {
    const { settings } = await store.update({ general: { uiLang: lang } });
    assert.equal(settings.general.uiLang, lang);
    assert.equal(store.get().general.uiLang, lang);
    assert.equal(JSON.parse(fs.readFileSync(p, 'utf8')).general.uiLang, lang);
  }
  await store.update({ general: { uiLang: 'ja' } });
  const beforeDisk = fs.readFileSync(p);
  const beforeMem = JSON.stringify(store.get());
  for (const lang of BAD_UI_LANGS) {
    await assert.rejects(store.update({ general: { uiLang: lang } }), (err) => {
      assert.equal(err.code, 'INVALID_SETTINGS');
      assert.deepEqual(err.details.map((d) => d.path), ['general.uiLang'], JSON.stringify(lang));
      return true;
    });
  }
  assert.deepEqual(fs.readFileSync(p), beforeDisk);
  assert.equal(JSON.stringify(store.get()), beforeMem);
  assert.equal(store.get().general.uiLang, 'ja');
});
