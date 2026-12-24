'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const {
  loadOrCreateConfig, createConfigStore, validateSettings, sanitizePatch,
  defaultConfig, deepMerge, toPublicSettings, UI_LANGS, uiLangForTarget,
} = require('../config');

let root;
test.before(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'yakuru-config-test-')); });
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

// 值不合的鍵：載入時改用預設值並記一筆（plans/imt-lite-dist-stage3.md 3a 放寬），檔案不改
async function loadsWithDefault(file, dotted, want) {
  const before = fs.readFileSync(file);
  const r = await loadOrCreateConfig(file);
  const got = dotted.split('.').reduce((o, k) => (o == null ? o : o[k]), r.config);
  assert.deepEqual(got, want, `${dotted} 改用預設值`);
  assert.ok(r.warnings.some((w) => w.path === dotted), `記一筆 ${dotted}：${JSON.stringify(r.warnings)}`);
  assert.deepEqual(fs.readFileSync(file), before, '載入不改檔');
  return r;
}

test('既有檔案缺欄位時以預設值補上；值不合用預設並記一筆、紀錄不含 token', async () => {
  const p = freshPath('partial');
  fs.writeFileSync(p, JSON.stringify({ token: 'a'.repeat(64), port: 9000 }));
  const { config, warnings } = await loadOrCreateConfig(p);
  assert.equal(config.port, 9000);
  assert.equal(config.models.subtitles, 'sonnet');
  assert.deepEqual(warnings, [], '都合法時沒有紀錄');

  const bad = freshPath('bad');
  const secret = 'b'.repeat(64);
  fs.writeFileSync(bad, JSON.stringify({ token: secret, port: 80 }));
  const r = await loadsWithDefault(bad, 'port', 8787);
  assert.equal(r.config.token, secret, '通行碼照舊');
  assert.ok(!JSON.stringify(r.warnings).includes(secret));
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
  assert.equal(store.get().concurrency, 4);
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

// ---------------------------------------------------------------------------
// 介面語言跟著預設目標語言 general.uiLangFollow（plans/yakuru-ui-lang-follow.md）
// ---------------------------------------------------------------------------

// 寫一個設定檔（general 給 undefined＝整塊不寫）→ 載入
async function loadWithGeneral(name, general) {
  const p = freshPath(name);
  const text = JSON.stringify(general === undefined ? { token: 'f'.repeat(64) } : { token: 'f'.repeat(64), general });
  fs.writeFileSync(p, text);
  const r = await loadOrCreateConfig(p);
  return { p, text, ...r };
}

test('uiLangFollow：uiLangForTarget 五種目標語言的對應（有字典用同一種，其他 English）', () => {
  assert.deepEqual(TARGET_LANGS.map((t) => [t, uiLangForTarget(t)]),
    [['zh-TW', 'zh-TW'], ['zh-CN', 'en'], ['en', 'en'], ['ja', 'ja'], ['ko', 'en']]);
  for (const t of TARGET_LANGS) assert.ok(UI_LANGS.includes(uiLangForTarget(t)), t);
});

test('uiLangFollow：預設 true（介面 zh-TW＝目標 zh-TW）、首次建檔即寫入；validateSettings 只收布林', async () => {
  const d = defaultConfig().general;
  assert.equal(d.uiLangFollow, true);
  assert.equal(d.uiLang, uiLangForTarget(d.targetLang));
  const p = freshPath('follow-create');
  const { config } = await loadOrCreateConfig(p);
  assert.equal(config.general.uiLangFollow, true);
  assert.equal(JSON.parse(fs.readFileSync(p, 'utf8')).general.uiLangFollow, true);
  const base = defaultConfig();
  base.token = 'x'.repeat(64);
  for (const v of [true, false]) assert.deepEqual(validateSettings(deepMerge(base, { general: { uiLangFollow: v } })).errors, []);
  for (const v of ['yes', 1, null, 'true']) {
    assert.deepEqual(validateSettings(deepMerge(base, { general: { uiLangFollow: v } })).errors.map((e) => e.path), ['general.uiLangFollow'], JSON.stringify(v));
  }
});

test('uiLangFollow 遷移：檔案沒有這個鍵 → 只有介面繁中＋目標繁中算跟著，其他組合固定；只改記憶體、不寫檔', async () => {
  const cases = [
    [{ uiLang: 'zh-TW', targetLang: 'zh-TW' }, true, 'zh-TW'],
    [{ uiLang: 'zh-TW', targetLang: 'en' }, false, 'zh-TW'],
    [{ uiLang: 'en', targetLang: 'en' }, false, 'en'],
    [{ uiLang: 'ja', targetLang: 'zh-CN' }, false, 'ja'],
    [{ targetLang: 'zh-TW', theme: 'dark' }, true, 'zh-TW'],     // 舊檔沒有 uiLang（補預設 zh-TW）
    [undefined, true, 'zh-TW'],                                   // 完全沒有 general
  ];
  for (const [general, follow, ui] of cases) {
    const label = JSON.stringify(general);
    const r = await loadWithGeneral('follow-migrate', general);
    assert.equal(r.config.general.uiLangFollow, follow, label);
    assert.equal(r.config.general.uiLang, ui, label);
    assert.deepEqual(r.warnings, [], `${label}：缺鍵不算警告`);
    assert.equal(fs.readFileSync(r.p, 'utf8'), r.text, `${label}：載入不寫檔`);
  }
  // 介面語言不合法 → 先換替代值（zh-TW）再判：目標繁中 → 跟著
  const bad = await loadWithGeneral('follow-migrate-bad-ui', { uiLang: 'fr', targetLang: 'zh-TW' });
  assert.equal(bad.config.general.uiLangFollow, true);
  assert.deepEqual(bad.warnings.map((w) => w.path), ['general.uiLang']);
});

test('uiLangFollow 遷移：存一次後檔案有這個鍵、之後不再重判；改成固定 zh-TW 重載仍是固定', async () => {
  const r = await loadWithGeneral('follow-migrate-save', { uiLang: 'zh-TW', targetLang: 'zh-TW' });
  const store = createConfigStore(r.p, r.config, { preserved: r.preserved });
  await store.update({ concurrency: 3 });   // 不相關的存檔
  assert.equal(JSON.parse(fs.readFileSync(r.p, 'utf8')).general.uiLangFollow, true, '遷移結果隨下一次存檔寫入');
  await store.update({ general: { uiLang: 'zh-TW', uiLangFollow: false } });
  const disk = JSON.parse(fs.readFileSync(r.p, 'utf8')).general;
  assert.deepEqual([disk.uiLang, disk.targetLang, disk.uiLangFollow], ['zh-TW', 'zh-TW', false]);
  const again = await loadOrCreateConfig(r.p);
  assert.equal(again.config.general.uiLangFollow, false, '檔案有布林就照它，不再遷移');
  assert.equal(again.config.general.uiLang, 'zh-TW');
});

test('uiLangFollow：載入時跟著開著但 uiLang 和目標語言不符（手改設定檔）→ 記憶體照目標語言修正、不寫檔、不算警告', async () => {
  for (const [target, ui] of [['ja', 'ja'], ['ko', 'en'], ['zh-CN', 'en'], ['en', 'en']]) {
    const r = await loadWithGeneral('follow-load-fix', { uiLang: 'zh-TW', targetLang: target, uiLangFollow: true });
    assert.equal(r.config.general.uiLang, ui, target);
    assert.equal(r.config.general.uiLangFollow, true);
    assert.deepEqual(r.warnings, []);
    assert.equal(fs.readFileSync(r.p, 'utf8'), r.text);
  }
  // 跟著關著：照檔案
  const fixed = await loadWithGeneral('follow-load-fixed', { uiLang: 'zh-TW', targetLang: 'ja', uiLangFollow: false });
  assert.equal(fixed.config.general.uiLang, 'zh-TW');
});

test('uiLangFollow：檔案裡的值不是布林（"yes"）→ 記警告、套遷移規則；原值照 preserved 規則保留', async () => {
  const a = await loadWithGeneral('follow-bad-a', { uiLang: 'zh-TW', targetLang: 'zh-TW', uiLangFollow: 'yes' });
  assert.deepEqual(a.warnings.map((w) => w.path), ['general.uiLangFollow']);
  assert.equal(a.config.general.uiLangFollow, true);
  assert.deepEqual(a.preserved, [{ keys: ['general', 'uiLangFollow'], value: 'yes' }]);
  const b = await loadWithGeneral('follow-bad-b', { uiLang: 'en', targetLang: 'ja', uiLangFollow: 'yes' });
  assert.equal(b.config.general.uiLangFollow, false, '介面 en：遷移規則判固定（不是直接用預設 true）');
  assert.equal(b.config.general.uiLang, 'en');
  // 不相關的存檔寫回原值；改到這個鍵的存檔寫新值
  const store = createConfigStore(b.p, b.config, { preserved: b.preserved });
  await store.update({ concurrency: 3 });
  assert.equal(JSON.parse(fs.readFileSync(b.p, 'utf8')).general.uiLangFollow, 'yes');
  await store.update({ general: { uiLangFollow: true } });
  const disk = JSON.parse(fs.readFileSync(b.p, 'utf8')).general;
  assert.deepEqual([disk.uiLangFollow, disk.uiLang], [true, 'ja']);
});

test('uiLangFollow：store.update 規則——①只送不同的 uiLang → 關掉跟著；送相同值不動 ②跟著時改目標語言 → uiLang 重算 ③同時送 follow:true 與 uiLang → 以跟著為準', async () => {
  const { p, store } = await makeStore('follow-update');
  const disk = () => JSON.parse(fs.readFileSync(p, 'utf8')).general;
  // ② 跟著（預設）：改目標語言，介面跟著換，磁碟也是
  for (const [target, ui] of [['en', 'en'], ['ja', 'ja'], ['ko', 'en'], ['zh-CN', 'en'], ['zh-TW', 'zh-TW']]) {
    const { settings } = await store.update({ general: { targetLang: target } });
    assert.equal(settings.general.uiLang, ui, target);
    assert.equal(settings.general.uiLangFollow, true);
    assert.equal(disk().uiLang, ui, target);
  }
  // ① 送和目前相同的 uiLang（整份送回的舊客戶端）→ 跟著不關
  await store.update({ general: { uiLang: 'zh-TW', theme: 'dark' } });
  assert.equal(store.get().general.uiLangFollow, true);
  // ① 送不同的 uiLang（舊設定頁手動選）→ 固定
  await store.update({ general: { uiLang: 'ja' } });
  assert.deepEqual([store.get().general.uiLang, store.get().general.uiLangFollow], ['ja', false]);
  assert.deepEqual([disk().uiLang, disk().uiLangFollow], ['ja', false]);
  // 固定時改目標語言：介面不變
  await store.update({ general: { targetLang: 'en' } });
  assert.equal(store.get().general.uiLang, 'ja');
  // 只送 follow:true → 立即照目標重算
  await store.update({ general: { uiLangFollow: true } });
  assert.deepEqual([store.get().general.uiLang, disk().uiLang], ['en', 'en']);
  // ③ 同時送：跟著為準
  await store.update({ general: { uiLang: 'ja', uiLangFollow: true } });
  assert.deepEqual([store.get().general.uiLang, store.get().general.uiLangFollow], ['en', true]);
  // 新設定頁選固定：uiLang＋follow:false
  await store.update({ general: { uiLang: 'zh-TW', uiLangFollow: false } });
  assert.deepEqual([store.get().general.uiLang, store.get().general.uiLangFollow], ['zh-TW', false]);
  // 非布林 → 拒絕、不落盤
  const before = fs.readFileSync(p);
  await assert.rejects(store.update({ general: { uiLangFollow: 'yes' } }), (err) => err.details.some((d) => d.path === 'general.uiLangFollow'));
  assert.deepEqual(fs.readFileSync(p), before);
});

test('uiLangFollow：preserved——載入時 uiLang 不合法（換成替代值）＋跟著：跟著重算出不同值的存檔寫新值', async () => {
  const r = await loadWithGeneral('follow-preserved', { uiLang: 'fr', targetLang: 'ja', uiLangFollow: true });
  assert.equal(r.config.general.uiLang, 'ja');
  assert.deepEqual(r.preserved, [{ keys: ['general', 'uiLang'], value: 'fr' }]);
  const store = createConfigStore(r.p, r.config, { preserved: r.preserved });
  await store.update({ concurrency: 3 });
  assert.equal(JSON.parse(fs.readFileSync(r.p, 'utf8')).general.uiLang, 'fr', '不相關的存檔照舊寫回原值');
  await store.update({ general: { targetLang: 'en' } });
  assert.equal(JSON.parse(fs.readFileSync(r.p, 'utf8')).general.uiLang, 'en', '跟著重算改到 uiLang → 寫新值');
});

test('uiLangFollow：sanitizePatch 接受新鍵（不驗值）', () => {
  for (const v of [true, false, 'yes']) {
    const r = sanitizePatch({ general: { uiLangFollow: v } });
    assert.deepEqual(r.errors, []);
    assert.deepEqual(r.patch, { general: { uiLangFollow: v } });
  }
});

// ---------------------------------------------------------------------------
// 號碼牌總開關 ticketMode（預設關、只收布林）
// ---------------------------------------------------------------------------

test('ticketMode：預設 false、首次建檔即寫入；舊設定檔缺這欄 → 補 false', async () => {
  assert.equal(defaultConfig().ticketMode, false);
  const p = freshPath('ticket-create');
  const { config } = await loadOrCreateConfig(p);
  assert.equal(config.ticketMode, false);
  assert.equal(JSON.parse(fs.readFileSync(p, 'utf8')).ticketMode, false);

  const old = freshPath('ticket-old');
  fs.writeFileSync(old, JSON.stringify({ token: 'a'.repeat(64), concurrency: 3 }));
  const r = await loadOrCreateConfig(old);
  assert.equal(r.config.ticketMode, false);
  assert.equal(r.config.concurrency, 3);

  const on = freshPath('ticket-on');
  fs.writeFileSync(on, JSON.stringify({ token: 'a'.repeat(64), ticketMode: true }));
  assert.equal((await loadOrCreateConfig(on)).config.ticketMode, true);
});

test('ticketMode：非布林被拒（validateSettings、store.update、啟動讀檔）', async () => {
  for (const v of [true, false]) assert.deepEqual(validateSettings({ ...validBase(), ticketMode: v }).errors, []);
  for (const v of ['true', 1, 0, null, {}]) {
    const r = validateSettings({ ...validBase(), ticketMode: v });
    assert.deepEqual(r.errors.map((e) => e.path), ['ticketMode'], JSON.stringify(v));
    assert.equal(r.errors[0].message, '必須是布林值（true 或 false）');
  }
  const { p, store } = await makeStore('ticket-update');
  const before = fs.readFileSync(p);
  await assert.rejects(store.update({ ticketMode: 'yes' }), (e) => e.code === 'INVALID_SETTINGS');
  assert.deepEqual(fs.readFileSync(p), before);
  const { settings } = await store.update({ ticketMode: true });
  assert.equal(settings.ticketMode, true);
  assert.equal(JSON.parse(fs.readFileSync(p, 'utf8')).ticketMode, true);

  const bad = freshPath('ticket-bad');
  fs.writeFileSync(bad, JSON.stringify({ token: 'a'.repeat(64), ticketMode: 'on' }));
  await loadsWithDefault(bad, 'ticketMode', false);
});

test('ticketMode：sanitizePatch 放行（PUT /api/settings 可即時切換）', () => {
  const r = sanitizePatch({ ticketMode: true });
  assert.deepEqual(r.errors, []);
  assert.deepEqual(r.patch, { ticketMode: true });
});

// ---------------------------------------------------------------------------
// 油猴腳本載入器的伺服器開關 userscriptAutoUpdate（頂層布林，預設開；設定檔寫明 false 的照舊關著）
// ---------------------------------------------------------------------------

test('userscriptAutoUpdate：預設 true、首次建檔即寫入、公開設定帶出', async () => {
  assert.equal(defaultConfig().userscriptAutoUpdate, true);
  const p = freshPath('auto-update-create');
  const { config } = await loadOrCreateConfig(p);
  assert.equal(config.userscriptAutoUpdate, true);
  assert.equal(JSON.parse(fs.readFileSync(p, 'utf8')).userscriptAutoUpdate, true);
  assert.equal(toPublicSettings(config).userscriptAutoUpdate, true);
});

test('userscriptAutoUpdate：舊設定檔沒有這欄 → 載入後補 true、其他值保留；寫明 false 或 true 的照設定檔', async () => {
  const p = freshPath('auto-update-old');
  fs.writeFileSync(p, JSON.stringify({ token: 'a'.repeat(64), port: 9002 }));
  const { config } = await loadOrCreateConfig(p);
  assert.equal(config.userscriptAutoUpdate, true);
  assert.equal(config.port, 9002);
  const off = freshPath('auto-update-off');
  fs.writeFileSync(off, JSON.stringify({ token: 'a'.repeat(64), userscriptAutoUpdate: false }));
  assert.equal((await loadOrCreateConfig(off)).config.userscriptAutoUpdate, false);
  const on = freshPath('auto-update-on');
  fs.writeFileSync(on, JSON.stringify({ token: 'a'.repeat(64), userscriptAutoUpdate: true }));
  assert.equal((await loadOrCreateConfig(on)).config.userscriptAutoUpdate, true);
});

test('userscriptAutoUpdate：只收布林；設定檔裡寫錯 → 啟動時退到保守值（關）並記一筆', async () => {
  for (const v of [true, false]) assert.deepEqual(validateSettings({ ...validBase(), userscriptAutoUpdate: v }).errors, []);
  for (const v of ['true', 1, 0, null, {}]) {
    const r = validateSettings({ ...validBase(), userscriptAutoUpdate: v });
    assert.deepEqual(r.errors.map((e) => e.path), ['userscriptAutoUpdate'], JSON.stringify(v));
    assert.equal(r.errors[0].message, '必須是布林值（true 或 false）');
  }
  const p = freshPath('auto-update-bad');
  fs.writeFileSync(p, JSON.stringify({ token: 'c'.repeat(64), userscriptAutoUpdate: 'yes' }));
  const r = await loadsWithDefault(p, 'userscriptAutoUpdate', false);
  assert.deepEqual(r.warnings.map((w) => w.path), ['userscriptAutoUpdate']);
});

test('userscriptAutoUpdate：sanitizePatch 放行；store.update 可切換並寫檔，非布林被拒且磁碟不變', async () => {
  assert.deepEqual(sanitizePatch({ userscriptAutoUpdate: true }), { errors: [], patch: { userscriptAutoUpdate: true } });
  const { p, store } = await makeStore('auto-update-update');
  await store.update({ userscriptAutoUpdate: true });
  assert.equal(store.get().userscriptAutoUpdate, true);
  assert.equal(JSON.parse(fs.readFileSync(p, 'utf8')).userscriptAutoUpdate, true);
  const before = fs.readFileSync(p);
  await assert.rejects(store.update({ userscriptAutoUpdate: 'no' }), (err) => err.code === 'INVALID_SETTINGS');
  assert.deepEqual(fs.readFileSync(p), before);
  await store.update({ userscriptAutoUpdate: false });
  assert.equal(JSON.parse(fs.readFileSync(p, 'utf8')).userscriptAutoUpdate, false);
});

// ---------------------------------------------------------------------------
// 影片字幕 subtitles 設定區
// ---------------------------------------------------------------------------

const SUBTITLES_DEFAULT = {
  primeVideo: true,
  skipIfTargetLang: true,
  thinking: true,
  offsetMs: 0,
  bottomPercent: 10,
  translation: { fontPercent: 100, color: '#ffffff', bgOpacity: 60 },
  source: { fontPercent: 80, color: '#d0d0d0', bgOpacity: 60 },
};

function validBase() {
  const c = defaultConfig();
  c.token = 'x'.repeat(64);
  return c;
}

// 只改一個欄位後驗證：回傳錯誤路徑清單與正規化後的值
function checkOne(patch) {
  const r = validateSettings(deepMerge(validBase(), { subtitles: patch }));
  return { paths: r.errors.map((e) => e.path), value: r.value, errors: r.errors };
}

test('subtitles：預設值完整、首次建檔即寫入、公開設定帶出', async () => {
  assert.deepEqual(defaultConfig().subtitles, SUBTITLES_DEFAULT);
  assert.deepEqual(validateSettings(validBase()).errors, []);
  const p = freshPath('subs-create');
  const { config } = await loadOrCreateConfig(p);
  assert.deepEqual(config.subtitles, SUBTITLES_DEFAULT);
  assert.deepEqual(JSON.parse(fs.readFileSync(p, 'utf8')).subtitles, SUBTITLES_DEFAULT);
  assert.deepEqual(toPublicSettings(config).subtitles, SUBTITLES_DEFAULT);
});

test('subtitles：舊設定檔缺整區或缺部分欄位 → 記憶體補預設、既有值保留、檔案不改寫', async () => {
  const a = freshPath('subs-old-none');
  const textA = JSON.stringify({ token: 'a'.repeat(64), general: { uiLang: 'en' } });
  fs.writeFileSync(a, textA);
  const ra = await loadOrCreateConfig(a);
  assert.deepEqual(ra.config.subtitles, SUBTITLES_DEFAULT);
  assert.equal(ra.config.general.uiLang, 'en');
  assert.equal(fs.readFileSync(a, 'utf8'), textA, '只補在記憶體，與 uiLang 的補法相同');

  const b = freshPath('subs-old-partial');
  fs.writeFileSync(b, JSON.stringify({
    token: 'b'.repeat(64),
    subtitles: { offsetMs: -1500, translation: { color: '#ABCDEF' } },
  }));
  const rb = await loadOrCreateConfig(b);
  assert.deepEqual(rb.config.subtitles, {
    ...SUBTITLES_DEFAULT,
    offsetMs: -1500,
    translation: { fontPercent: 100, color: '#abcdef', bgOpacity: 60 },
  });
});

test('subtitles：舊設定檔的 subtitles 值不合法 → 啟動時改用預設值並記一筆（指出路徑）', async () => {
  const p = freshPath('subs-old-bad');
  fs.writeFileSync(p, JSON.stringify({ token: 'c'.repeat(64), subtitles: { bottomPercent: 99, offsetMs: 200 } }));
  const r = await loadsWithDefault(p, 'subtitles.bottomPercent', 10);
  assert.deepEqual(r.warnings.map((w) => w.path), ['subtitles.bottomPercent']);
  assert.equal(r.config.subtitles.offsetMs, 200, '同一區塊合法的值保留');
});

test('subtitles：布林欄位只收 true／false', () => {
  for (const key of ['primeVideo', 'skipIfTargetLang', 'thinking']) {
    for (const v of [true, false]) assert.deepEqual(checkOne({ [key]: v }).paths, [], `${key}=${v}`);
    for (const v of ['true', 1, 0, null, {}]) {
      const r = checkOne({ [key]: v });
      assert.deepEqual(r.paths, [`subtitles.${key}`], `${key}=${JSON.stringify(v)}`);
      assert.equal(r.errors[0].message, '必須是布林值（true 或 false）');
    }
  }
});

test('subtitles：整數欄位的上下限、超出與型別錯', () => {
  for (const [key, min, max] of [['offsetMs', -10000, 10000], ['bottomPercent', 0, 40]]) {
    for (const v of [min, max]) assert.deepEqual(checkOne({ [key]: v }).paths, [], `${key}=${v}`);
    for (const v of [min - 1, max + 1, 1.5, '5', null, NaN]) {
      const r = checkOne({ [key]: v });
      assert.deepEqual(r.paths, [`subtitles.${key}`], `${key}=${JSON.stringify(v)}`);
      assert.equal(r.errors[0].message, `必須是 ${min} 到 ${max} 之間的整數`);
    }
  }
  for (const group of ['translation', 'source']) {
    for (const [key, min, max] of [['fontPercent', 50, 200], ['bgOpacity', 0, 100]]) {
      for (const v of [min, max]) assert.deepEqual(checkOne({ [group]: { [key]: v } }).paths, [], `${group}.${key}=${v}`);
      for (const v of [min - 1, max + 1, 99.5, '80', null]) {
        const r = checkOne({ [group]: { [key]: v } });
        assert.deepEqual(r.paths, [`subtitles.${group}.${key}`], `${group}.${key}=${JSON.stringify(v)}`);
        assert.equal(r.errors[0].message, `必須是 ${min} 到 ${max} 之間的整數`);
      }
    }
  }
});

test('subtitles：color 只收 # 加 6 位十六進位，大小寫都收、存成小寫', () => {
  for (const group of ['translation', 'source']) {
    for (const [v, stored] of [['#000000', '#000000'], ['#FFCC00', '#ffcc00'], ['#aBcDeF', '#abcdef']]) {
      const r = checkOne({ [group]: { color: v } });
      assert.deepEqual(r.paths, [], v);
      assert.equal(r.value.subtitles[group].color, stored);
    }
    for (const v of ['#fff', 'ffffff', '#fffffff', '#ggg000', 'red', 'rgb(0,0,0)', ' #ffffff', '#ffffff ', '', 123, null]) {
      const r = checkOne({ [group]: { color: v } });
      assert.deepEqual(r.paths, [`subtitles.${group}.color`], JSON.stringify(v));
      assert.match(r.errors[0].message, /# 加 6 位十六進位/);
    }
  }
});

test('subtitles：區塊本身不是物件 → 錯誤路徑指到該區塊', () => {
  for (const v of [null, 5, [], 'x']) {
    const whole = validateSettings({ ...validBase(), subtitles: v });
    assert.deepEqual(whole.errors.map((e) => e.path), ['subtitles'], JSON.stringify(v));
    const c = validBase();
    c.subtitles.translation = v;
    assert.deepEqual(validateSettings(c).errors.map((e) => e.path), ['subtitles.translation'], JSON.stringify(v));
  }
});

test('subtitles：sanitizePatch 放行巢狀已知欄位、拒絕未知欄位與型別錯的區塊', () => {
  const ok = sanitizePatch({ subtitles: { offsetMs: 200, translation: { color: '#ffcc00' } } });
  assert.deepEqual(ok.errors, []);
  assert.deepEqual(ok.patch, { subtitles: { offsetMs: 200, translation: { color: '#ffcc00' } } });
  const bad = sanitizePatch({ subtitles: { foo: 1, source: { size: 3 }, translation: 'big' } });
  assert.deepEqual(bad.errors.map((e) => e.path).sort(), ['subtitles.foo', 'subtitles.source.size', 'subtitles.translation']);
  assert.deepEqual(sanitizePatch({ subtitles: 3 }).errors.map((e) => e.path), ['subtitles']);
});

test('subtitles：store.update 巢狀部分更新只改送來的欄位；非法值拒絕、磁碟與記憶體不變', async () => {
  const { p, store } = await makeStore('subs-update');
  await store.update({ subtitles: { offsetMs: 200 } });
  assert.deepEqual(store.get().subtitles, { ...SUBTITLES_DEFAULT, offsetMs: 200 });
  await store.update({ subtitles: { translation: { color: '#FFCC00' } } });
  const expected = {
    ...SUBTITLES_DEFAULT,
    offsetMs: 200,
    translation: { fontPercent: 100, color: '#ffcc00', bgOpacity: 60 },
  };
  assert.deepEqual(store.get().subtitles, expected);
  assert.deepEqual(JSON.parse(fs.readFileSync(p, 'utf8')).subtitles, expected);
  assert.ok(Object.isFrozen(store.get().subtitles.translation));

  const beforeDisk = fs.readFileSync(p);
  for (const patch of [
    { subtitles: { offsetMs: 10001 } },
    { subtitles: { source: { fontPercent: 49 } } },
    { subtitles: { translation: { color: '#fff' } } },
    { subtitles: { primeVideo: 'no' } },
  ]) {
    await assert.rejects(store.update(patch), (err) => err.code === 'INVALID_SETTINGS' && err.details.length === 1, JSON.stringify(patch));
  }
  assert.deepEqual(fs.readFileSync(p), beforeDisk);
  assert.deepEqual(store.get().subtitles, expected);
});

test('subtitles.thinking：舊設定檔沒有這個鍵 → 記憶體補 true、檔案不改寫；部分更新放行、寫檔；非布林拒絕且磁碟與記憶體不變', async () => {
  const a = freshPath('subs-thinking-old');
  const textA = JSON.stringify({ token: 'd'.repeat(64), subtitles: { primeVideo: false } });
  fs.writeFileSync(a, textA);
  const ra = await loadOrCreateConfig(a);
  assert.equal(ra.config.subtitles.thinking, true);
  assert.equal(ra.config.subtitles.primeVideo, false);
  assert.equal(fs.readFileSync(a, 'utf8'), textA, '只補在記憶體');

  const ok = sanitizePatch({ subtitles: { thinking: false } });
  assert.deepEqual(ok.errors, []);
  assert.deepEqual(ok.patch, { subtitles: { thinking: false } });

  const { p, store } = await makeStore('subs-thinking-update');
  await store.update({ subtitles: { thinking: false } });
  assert.deepEqual(store.get().subtitles, { ...SUBTITLES_DEFAULT, thinking: false });
  assert.equal(JSON.parse(fs.readFileSync(p, 'utf8')).subtitles.thinking, false);
  assert.equal(toPublicSettings(store.get()).subtitles.thinking, false);

  const beforeDisk = fs.readFileSync(p);
  for (const v of ['false', 0, null]) {
    await assert.rejects(store.update({ subtitles: { thinking: v } }), (err) => {
      assert.equal(err.code, 'INVALID_SETTINGS');
      assert.deepEqual(err.details.map((d) => d.path), ['subtitles.thinking']);
      return true;
    }, JSON.stringify(v));
  }
  assert.deepEqual(fs.readFileSync(p), beforeDisk);
  assert.equal(store.get().subtitles.thinking, false);
});

// ---------------------------------------------------------------------------
// 網頁文字翻譯：models／timeouts 的 webpage、webpage 區塊、floatingBall 區塊
// ---------------------------------------------------------------------------

const { TASKS, WEBPAGE_SCOPES, BALL_SIDES } = require('../config');

const WEBPAGE_DEFAULT = {
  scope: 'main',
  continuous: true,
  autoTranslate: false,
  minChars: 2,
  immediateChars: 4999,
  translateToBottom: false,
  thinking: false,
  inlineReorder: true,
  autoTranslateSites: [],
};
const BALL_DEFAULT = { enabled: true, side: 'right', opacity: 85, hiddenSites: [] };

// 只改一個欄位後驗證（任意頂層區塊）
function checkPatch(patch) {
  const r = validateSettings(deepMerge(validBase(), patch));
  return { paths: r.errors.map((e) => e.path), value: r.value, errors: r.errors };
}

test('webpage：TASKS 加入 webpage；預設 models.webpage=haiku、timeouts.webpage=60；ticketMode 仍是 false', async () => {
  assert.deepEqual([...TASKS], ['webpage', 'selection', 'input', 'write', 'subtitles', 'image', 'live']);
  assert.deepEqual([...WEBPAGE_SCOPES], ['main', 'main-and-sidebar', 'all']);
  assert.deepEqual([...BALL_SIDES], ['left', 'right']);
  const d = defaultConfig();
  assert.equal(d.models.webpage, 'haiku');
  assert.equal(d.timeouts.webpage, 60);
  assert.equal(d.ticketMode, false);
  assert.deepEqual(d.webpage, WEBPAGE_DEFAULT);
  assert.deepEqual(d.floatingBall, BALL_DEFAULT);
  // 既有用途的預設值不變
  assert.deepEqual({ ...d.models, webpage: undefined }, { webpage: undefined, selection: 'haiku', input: 'haiku', write: 'sonnet', subtitles: 'sonnet', image: 'opus', live: 'haiku' });
  assert.deepEqual({ ...d.timeouts, webpage: undefined }, { webpage: undefined, selection: 30, input: 30, write: 60, subtitles: 180, image: 120, live: 60 });
  assert.deepEqual(validateSettings(validBase()).errors, []);

  const p = freshPath('webpage-create');
  const { config } = await loadOrCreateConfig(p);
  const onDisk = JSON.parse(fs.readFileSync(p, 'utf8'));
  for (const c of [config, onDisk, toPublicSettings(config)]) {
    assert.equal(c.models.webpage, 'haiku');
    assert.equal(c.timeouts.webpage, 60);
    assert.deepEqual(c.webpage, WEBPAGE_DEFAULT);
    assert.deepEqual(c.floatingBall, BALL_DEFAULT);
    assert.equal(c.ticketMode, false);
  }
});

test('webpage：舊設定檔缺新區塊／缺 models.webpage、timeouts.webpage → 記憶體補預設、既有值保留、檔案不改寫', async () => {
  const p = freshPath('webpage-old');
  const text = JSON.stringify({
    token: 'a'.repeat(64),
    ticketMode: true,
    models: { subtitles: 'opus', image: 'opus', live: 'haiku' },
    timeouts: { subtitles: 200, image: 120, live: 60 },
    general: { disabledSites: ['x.com'] },
  });
  fs.writeFileSync(p, text);
  const { config } = await loadOrCreateConfig(p);
  assert.equal(config.models.webpage, 'haiku');
  assert.equal(config.models.subtitles, 'opus');
  assert.equal(config.timeouts.webpage, 60);
  assert.equal(config.timeouts.subtitles, 200);
  assert.equal(config.ticketMode, true, '使用者已開的 ticketMode 保留');
  assert.deepEqual(config.webpage, WEBPAGE_DEFAULT);
  assert.deepEqual(config.floatingBall, BALL_DEFAULT);
  assert.deepEqual(config.general.disabledSites, ['x.com']);
  assert.equal(fs.readFileSync(p, 'utf8'), text, '只補在記憶體，與其他區塊的補法相同');

  const partial = freshPath('webpage-partial');
  fs.writeFileSync(partial, JSON.stringify({ token: 'b'.repeat(64), webpage: { scope: 'all' }, floatingBall: { side: 'left' } }));
  const r = await loadOrCreateConfig(partial);
  assert.deepEqual(r.config.webpage, { ...WEBPAGE_DEFAULT, scope: 'all' });
  assert.deepEqual(r.config.floatingBall, { ...BALL_DEFAULT, side: 'left' });

  const bad = freshPath('webpage-bad');
  fs.writeFileSync(bad, JSON.stringify({ token: 'c'.repeat(64), floatingBall: { opacity: 5 } }));
  await loadsWithDefault(bad, 'floatingBall.opacity', 85);
});

test('webpage：models.webpage 只收可用模型、timeouts.webpage 1–3600', () => {
  for (const m of ['sonnet', 'opus', 'haiku']) assert.deepEqual(checkPatch({ models: { webpage: m } }).paths, [], m);
  for (const m of ['gpt', '', null, 1]) {
    assert.deepEqual(checkPatch({ models: { webpage: m } }).paths, ['models.webpage'], JSON.stringify(m));
  }
  for (const v of [1, 3600]) assert.deepEqual(checkPatch({ timeouts: { webpage: v } }).paths, [], String(v));
  for (const v of [0, 3601, 1.5, '60', null]) {
    assert.deepEqual(checkPatch({ timeouts: { webpage: v } }).paths, ['timeouts.webpage'], JSON.stringify(v));
  }
  const missing = validBase();
  delete missing.models.webpage;
  delete missing.timeouts.webpage;
  assert.deepEqual(validateSettings(missing).errors.map((e) => e.path).sort(), ['models.webpage', 'timeouts.webpage']);
});

test('webpage 區塊：scope 列舉、布林欄位、minChars 1–200、immediateChars 0–50000', () => {
  for (const s of WEBPAGE_SCOPES) assert.deepEqual(checkPatch({ webpage: { scope: s } }).paths, [], s);
  for (const s of ['sidebar', 'Main', '', null, 1]) {
    assert.deepEqual(checkPatch({ webpage: { scope: s } }).paths, ['webpage.scope'], JSON.stringify(s));
  }
  for (const key of ['continuous', 'autoTranslate', 'translateToBottom', 'thinking', 'inlineReorder']) {
    for (const v of [true, false]) assert.deepEqual(checkPatch({ webpage: { [key]: v } }).paths, [], `${key}=${v}`);
    for (const v of ['true', 1, 0, null, {}]) {
      const r = checkPatch({ webpage: { [key]: v } });
      assert.deepEqual(r.paths, [`webpage.${key}`], `${key}=${JSON.stringify(v)}`);
      assert.equal(r.errors[0].message, '必須是布林值（true 或 false）');
    }
  }
  for (const [key, min, max] of [['minChars', 1, 200], ['immediateChars', 0, 50000]]) {
    for (const v of [min, max]) assert.deepEqual(checkPatch({ webpage: { [key]: v } }).paths, [], `${key}=${v}`);
    for (const v of [min - 1, max + 1, 2.5, '10', null, NaN]) {
      const r = checkPatch({ webpage: { [key]: v } });
      assert.deepEqual(r.paths, [`webpage.${key}`], `${key}=${JSON.stringify(v)}`);
      assert.equal(r.errors[0].message, `必須是 ${min} 到 ${max} 之間的整數`);
    }
  }
  for (const v of [null, 5, [], 'x']) {
    assert.deepEqual(validateSettings({ ...validBase(), webpage: v }).errors.map((e) => e.path), ['webpage'], JSON.stringify(v));
  }
});

test('floatingBall 區塊：enabled 布林、side 列舉、opacity 10–100', () => {
  for (const v of [true, false]) assert.deepEqual(checkPatch({ floatingBall: { enabled: v } }).paths, []);
  for (const v of ['true', 1, null]) {
    assert.deepEqual(checkPatch({ floatingBall: { enabled: v } }).paths, ['floatingBall.enabled'], JSON.stringify(v));
  }
  for (const s of BALL_SIDES) assert.deepEqual(checkPatch({ floatingBall: { side: s } }).paths, [], s);
  for (const s of ['top', 'Right', '', null]) {
    assert.deepEqual(checkPatch({ floatingBall: { side: s } }).paths, ['floatingBall.side'], JSON.stringify(s));
  }
  for (const v of [10, 100]) assert.deepEqual(checkPatch({ floatingBall: { opacity: v } }).paths, [], String(v));
  for (const v of [0, 9, 101, 50.5, '85', null]) {
    const r = checkPatch({ floatingBall: { opacity: v } });
    assert.deepEqual(r.paths, ['floatingBall.opacity'], JSON.stringify(v));
    assert.equal(r.errors[0].message, '必須是 10 到 100 之間的整數');
  }
  for (const v of [null, 5, [], 'x']) {
    assert.deepEqual(validateSettings({ ...validBase(), floatingBall: v }).errors.map((e) => e.path), ['floatingBall'], JSON.stringify(v));
  }
});

test('floatingBall.hiddenSites：規則同 general.disabledSites（去空白、去重、每筆 ≤256、最多 500 筆）', () => {
  const ok = checkPatch({ floatingBall: { hiddenSites: [' a.com ', 'a.com', 'b.com'] } });
  assert.deepEqual(ok.paths, []);
  assert.deepEqual(ok.value.floatingBall.hiddenSites, ['a.com', 'b.com']);

  for (const [list, expected] of [
    ['a.com', ['floatingBall.hiddenSites']],
    [null, ['floatingBall.hiddenSites']],
    [['ok.com', ''], ['floatingBall.hiddenSites[1]']],
    [['   '], ['floatingBall.hiddenSites[0]']],
    [[5], ['floatingBall.hiddenSites[0]']],
    [['x'.repeat(257)], ['floatingBall.hiddenSites[0]']],
  ]) {
    assert.deepEqual(checkPatch({ floatingBall: { hiddenSites: list } }).paths, expected, JSON.stringify(list).slice(0, 60));
  }
  assert.deepEqual(checkPatch({ floatingBall: { hiddenSites: ['x'.repeat(256)] } }).paths, []);
  const five = Array.from({ length: 500 }, (_, i) => `s${i}.com`);
  assert.deepEqual(checkPatch({ floatingBall: { hiddenSites: five } }).paths, []);
  assert.deepEqual(checkPatch({ floatingBall: { hiddenSites: [...five, ...five] } }).paths, [], '去重後 500 筆');
  assert.deepEqual(checkPatch({ floatingBall: { hiddenSites: [...five, 'one-more.com'] } }).paths, ['floatingBall.hiddenSites']);

  // 兩個清單的錯誤訊息相同
  const a = checkPatch({ general: { disabledSites: ['', 'x'.repeat(257)] } }).errors.map((e) => e.message);
  const b = checkPatch({ floatingBall: { hiddenSites: ['', 'x'.repeat(257)] } }).errors.map((e) => e.message);
  assert.deepEqual(a, b);
});

test('webpage／floatingBall：sanitizePatch 放行已知欄位、拒絕未知欄位與型別錯的區塊', () => {
  const ok = sanitizePatch({
    models: { webpage: 'sonnet' }, timeouts: { webpage: 90 },
    webpage: { scope: 'all', minChars: 3 }, floatingBall: { side: 'left', hiddenSites: ['a.com'] },
  });
  assert.deepEqual(ok.errors, []);
  assert.deepEqual(ok.patch, {
    models: { webpage: 'sonnet' }, timeouts: { webpage: 90 },
    webpage: { scope: 'all', minChars: 3 }, floatingBall: { side: 'left', hiddenSites: ['a.com'] },
  });
  const bad = sanitizePatch({ webpage: { pageTitle: 'x' }, floatingBall: { size: 3 }, models: { webpageX: 'haiku' } });
  assert.deepEqual(bad.errors.map((e) => e.path).sort(), ['floatingBall.size', 'models.webpageX', 'webpage.pageTitle']);
  assert.deepEqual(sanitizePatch({ webpage: 3 }).errors.map((e) => e.path), ['webpage']);
  assert.deepEqual(sanitizePatch({ floatingBall: [] }).errors.map((e) => e.path), ['floatingBall']);
});

test('webpage／floatingBall：store.update 部分更新只改送來的欄位；非法值拒絕、磁碟與記憶體不變', async () => {
  const { p, store } = await makeStore('webpage-update');
  await store.update({ webpage: { scope: 'main-and-sidebar' }, models: { webpage: 'sonnet' } });
  await store.update({ floatingBall: { hiddenSites: [' x.com ', 'x.com'] } });
  const s = store.get();
  assert.deepEqual(s.webpage, { ...WEBPAGE_DEFAULT, scope: 'main-and-sidebar' });
  assert.deepEqual(s.floatingBall, { ...BALL_DEFAULT, hiddenSites: ['x.com'] });
  assert.equal(s.models.webpage, 'sonnet');
  assert.equal(s.models.subtitles, 'sonnet');
  assert.ok(Object.isFrozen(s.webpage));
  assert.ok(Object.isFrozen(s.floatingBall.hiddenSites));
  const onDisk = JSON.parse(fs.readFileSync(p, 'utf8'));
  assert.deepEqual(onDisk.webpage, s.webpage);
  assert.deepEqual(onDisk.floatingBall, s.floatingBall);

  const beforeDisk = fs.readFileSync(p);
  for (const patch of [
    { webpage: { minChars: 0 } },
    { webpage: { immediateChars: 50001 } },
    { webpage: { scope: 'sidebar' } },
    { floatingBall: { opacity: 101 } },
    { floatingBall: { side: 'top' } },
    { floatingBall: { hiddenSites: [''] } },
    { timeouts: { webpage: 0 } },
    { models: { webpage: 'gpt' } },
  ]) {
    await assert.rejects(store.update(patch), (err) => err.code === 'INVALID_SETTINGS' && err.details.length === 1, JSON.stringify(patch));
  }
  assert.deepEqual(fs.readFileSync(p), beforeDisk);
  assert.deepEqual(store.get().webpage, s.webpage);
});

// ---------------------------------------------------------------------------
// 反白翻譯：models／timeouts 的 selection、selection 區塊
// ---------------------------------------------------------------------------

const { SELECTION_TRIGGERS } = require('../config');

const SELECTION_DEFAULT = { enabled: true, trigger: 'click', blockedSites: [], translateSameLang: false, thinking: false };

test('selection：TASKS 含 selection；預設 models.selection=haiku、timeouts.selection=30、selection 區塊預設值；新建檔與公開設定都有', async () => {
  assert.ok(TASKS.includes('selection'));
  assert.deepEqual([...SELECTION_TRIGGERS], ['click', 'hover', 'direct']);
  const d = defaultConfig();
  assert.equal(d.models.selection, 'haiku');
  assert.equal(d.timeouts.selection, 30);
  assert.deepEqual(d.selection, SELECTION_DEFAULT);
  assert.deepEqual(validateSettings(validBase()).errors, []);

  const p = freshPath('selection-create');
  const { config } = await loadOrCreateConfig(p);
  const onDisk = JSON.parse(fs.readFileSync(p, 'utf8'));
  for (const c of [config, onDisk, toPublicSettings(config)]) {
    assert.equal(c.models.selection, 'haiku');
    assert.equal(c.timeouts.selection, 30);
    assert.deepEqual(c.selection, SELECTION_DEFAULT);
  }
});

test('selection：舊設定檔缺 selection／models.selection／timeouts.selection → 記憶體補預設、既有值保留、檔案不改寫', async () => {
  const p = freshPath('selection-old');
  const text = JSON.stringify({
    token: 'a'.repeat(64),
    models: { webpage: 'sonnet', subtitles: 'opus', image: 'opus', live: 'haiku' },
    timeouts: { webpage: 90, subtitles: 200, image: 120, live: 60 },
    webpage: { scope: 'all' },
  });
  fs.writeFileSync(p, text);
  const { config } = await loadOrCreateConfig(p);
  assert.equal(config.models.selection, 'haiku');
  assert.equal(config.models.webpage, 'sonnet');
  assert.equal(config.timeouts.selection, 30);
  assert.equal(config.timeouts.webpage, 90);
  assert.deepEqual(config.selection, SELECTION_DEFAULT);
  assert.equal(config.webpage.scope, 'all');
  assert.equal(fs.readFileSync(p, 'utf8'), text, '只補在記憶體');

  const partial = freshPath('selection-partial');
  fs.writeFileSync(partial, JSON.stringify({ token: 'b'.repeat(64), selection: { trigger: 'hover' } }));
  assert.deepEqual((await loadOrCreateConfig(partial)).config.selection, { ...SELECTION_DEFAULT, trigger: 'hover' });

  const bad = freshPath('selection-bad');
  fs.writeFileSync(bad, JSON.stringify({ token: 'c'.repeat(64), selection: { trigger: 'auto' } }));
  await loadsWithDefault(bad, 'selection.trigger', 'click');
});

test('selection：models.selection 只收可用模型、timeouts.selection 1–3600（由 TASKS 迴圈驗證）', () => {
  for (const m of ['sonnet', 'opus', 'haiku']) assert.deepEqual(checkPatch({ models: { selection: m } }).paths, [], m);
  for (const m of ['gpt', '', null, 1]) {
    assert.deepEqual(checkPatch({ models: { selection: m } }).paths, ['models.selection'], JSON.stringify(m));
  }
  for (const v of [1, 3600]) assert.deepEqual(checkPatch({ timeouts: { selection: v } }).paths, [], String(v));
  for (const v of [0, 3601, 1.5, '30', null]) {
    assert.deepEqual(checkPatch({ timeouts: { selection: v } }).paths, ['timeouts.selection'], JSON.stringify(v));
  }
  const missing = validBase();
  delete missing.models.selection;
  delete missing.timeouts.selection;
  assert.deepEqual(validateSettings(missing).errors.map((e) => e.path).sort(), ['models.selection', 'timeouts.selection']);
});

test('selection 區塊：enabled／translateSameLang／thinking 布林、trigger 列舉、不是物件 → 錯', () => {
  for (const key of ['enabled', 'translateSameLang', 'thinking']) {
    for (const v of [true, false]) assert.deepEqual(checkPatch({ selection: { [key]: v } }).paths, [], `${key}=${v}`);
    for (const v of ['true', 1, 0, null, {}]) {
      const r = checkPatch({ selection: { [key]: v } });
      assert.deepEqual(r.paths, [`selection.${key}`], `${key}=${JSON.stringify(v)}`);
      assert.equal(r.errors[0].message, '必須是布林值（true 或 false）');
    }
  }
  for (const s of SELECTION_TRIGGERS) assert.deepEqual(checkPatch({ selection: { trigger: s } }).paths, [], s);
  for (const s of ['auto', 'Click', '', null, 1]) {
    assert.deepEqual(checkPatch({ selection: { trigger: s } }).paths, ['selection.trigger'], JSON.stringify(s));
  }
  for (const v of [null, 5, [], 'x']) {
    assert.deepEqual(validateSettings({ ...validBase(), selection: v }).errors.map((e) => e.path), ['selection'], JSON.stringify(v));
  }
});

test('selection.blockedSites：規則同 general.disabledSites（去空白、去重、每筆 ≤256、最多 500 筆）', () => {
  const ok = checkPatch({ selection: { blockedSites: [' a.com ', 'a.com', 'b.com'] } });
  assert.deepEqual(ok.paths, []);
  assert.deepEqual(ok.value.selection.blockedSites, ['a.com', 'b.com']);
  for (const [list, expected] of [
    ['a.com', ['selection.blockedSites']],
    [null, ['selection.blockedSites']],
    [['ok.com', ''], ['selection.blockedSites[1]']],
    [['   '], ['selection.blockedSites[0]']],
    [[5], ['selection.blockedSites[0]']],
    [['x'.repeat(257)], ['selection.blockedSites[0]']],
  ]) {
    assert.deepEqual(checkPatch({ selection: { blockedSites: list } }).paths, expected, JSON.stringify(list).slice(0, 60));
  }
  assert.deepEqual(checkPatch({ selection: { blockedSites: ['x'.repeat(256)] } }).paths, []);
  const five = Array.from({ length: 500 }, (_, i) => `s${i}.com`);
  assert.deepEqual(checkPatch({ selection: { blockedSites: five } }).paths, []);
  assert.deepEqual(checkPatch({ selection: { blockedSites: [...five, ...five] } }).paths, [], '去重後 500 筆');
  assert.deepEqual(checkPatch({ selection: { blockedSites: [...five, 'one-more.com'] } }).paths, ['selection.blockedSites']);
});

test('selection：sanitizePatch 放行已知欄位、拒絕未知欄位與型別錯的區塊', () => {
  const ok = sanitizePatch({ models: { selection: 'sonnet' }, timeouts: { selection: 45 }, selection: { trigger: 'direct', blockedSites: ['a.com'] } });
  assert.deepEqual(ok.errors, []);
  assert.deepEqual(ok.patch, { models: { selection: 'sonnet' }, timeouts: { selection: 45 }, selection: { trigger: 'direct', blockedSites: ['a.com'] } });
  const bad = sanitizePatch({ selection: { hotkey: 'x' }, models: { selectionX: 'haiku' } });
  assert.deepEqual(bad.errors.map((e) => e.path).sort(), ['models.selectionX', 'selection.hotkey']);
  assert.deepEqual(sanitizePatch({ selection: 3 }).errors.map((e) => e.path), ['selection']);
});

test('selection：store.update 部分更新只改送來的欄位；非法值拒絕、磁碟與記憶體不變', async () => {
  const { p, store } = await makeStore('selection-update');
  await store.update({ selection: { trigger: 'hover' }, models: { selection: 'sonnet' }, timeouts: { selection: 60 } });
  await store.update({ selection: { blockedSites: [' x.com ', 'x.com'] } });
  const s = store.get();
  assert.deepEqual(s.selection, { ...SELECTION_DEFAULT, trigger: 'hover', blockedSites: ['x.com'] });
  assert.equal(s.models.selection, 'sonnet');
  assert.equal(s.timeouts.selection, 60);
  assert.equal(s.models.webpage, 'haiku', '其他用途不變');
  assert.ok(Object.isFrozen(s.selection.blockedSites));
  assert.deepEqual(JSON.parse(fs.readFileSync(p, 'utf8')).selection, s.selection);

  const beforeDisk = fs.readFileSync(p);
  for (const patch of [
    { selection: { trigger: 'auto' } },
    { selection: { enabled: 'yes' } },
    { selection: { translateSameLang: 1 } },
    { selection: { blockedSites: [''] } },
    { timeouts: { selection: 0 } },
    { timeouts: { selection: 3601 } },
    { models: { selection: 'gpt' } },
  ]) {
    await assert.rejects(store.update(patch), (err) => err.code === 'INVALID_SETTINGS' && err.details.length === 1, JSON.stringify(patch));
  }
  assert.deepEqual(fs.readFileSync(p), beforeDisk);
  assert.deepEqual(store.get().selection, s.selection);
});

// ---------------------------------------------------------------------------
// 網頁翻譯與反白翻譯的思考開關 webpage.thinking／selection.thinking（預設 false＝不思考，與字幕相反）
// ---------------------------------------------------------------------------

for (const section of ['webpage', 'selection']) {
  const DEFAULT = section === 'webpage' ? WEBPAGE_DEFAULT : SELECTION_DEFAULT;
  test(`${section}.thinking：預設 false；舊設定檔有 ${section} 但沒有這個鍵 → 記憶體補 false、檔案不改寫；部分更新放行、寫檔；非布林拒絕且磁碟與記憶體不變`, async () => {
    assert.equal(defaultConfig()[section].thinking, false);
    const oldSection = section === 'webpage' ? { scope: 'all' } : { trigger: 'hover' };
    const a = freshPath(`${section}-thinking-old`);
    const textA = JSON.stringify({ token: 'd'.repeat(64), [section]: oldSection });
    fs.writeFileSync(a, textA);
    const ra = await loadOrCreateConfig(a);
    assert.equal(ra.config[section].thinking, false);
    assert.deepEqual(ra.config[section], { ...DEFAULT, ...oldSection }, '既有值保留');
    assert.equal(fs.readFileSync(a, 'utf8'), textA, '只補在記憶體');
    assert.equal(toPublicSettings(ra.config)[section].thinking, false, '公開設定看得到（設定頁靠它決定要不要顯示開關）');

    const ok = sanitizePatch({ [section]: { thinking: true } });
    assert.deepEqual(ok.errors, []);
    assert.deepEqual(ok.patch, { [section]: { thinking: true } });

    const { p, store } = await makeStore(`${section}-thinking-update`);
    await store.update({ [section]: { thinking: true } });
    assert.deepEqual(store.get()[section], { ...DEFAULT, thinking: true });
    assert.equal(JSON.parse(fs.readFileSync(p, 'utf8'))[section].thinking, true);
    assert.equal(toPublicSettings(store.get())[section].thinking, true);

    const beforeDisk = fs.readFileSync(p);
    for (const v of ['true', 1, null]) {
      await assert.rejects(store.update({ [section]: { thinking: v } }), (err) => {
        assert.equal(err.code, 'INVALID_SETTINGS');
        assert.deepEqual(err.details.map((d) => d.path), [`${section}.thinking`]);
        return true;
      }, JSON.stringify(v));
    }
    assert.deepEqual(fs.readFileSync(p), beforeDisk);
    assert.equal(store.get()[section].thinking, true);

    await store.update({ [section]: { thinking: false } });
    assert.deepEqual(store.get()[section], DEFAULT, '切回 false');
  });
}

// ---------------------------------------------------------------------------
// 輸入框翻譯：models／timeouts 的 input、input 區塊
// ---------------------------------------------------------------------------

const { INPUT_SHORTCUTS, TARGET_LANGS } = require('../config');

const INPUT_DEFAULT = { enabled: true, targetLang: 'en', shortcut: 'Alt+I', blockedSites: [] };

test('input：TASKS 含 input；INPUT_SHORTCUTS 含 Alt+I 與 off、不含 Alt+A；預設 models.input=haiku、timeouts.input=30、input 區塊預設值；新建檔與公開設定都有', async () => {
  assert.ok(TASKS.includes('input'));
  assert.deepEqual([...INPUT_SHORTCUTS], ['Alt+I', 'Alt+K', 'Alt+U', 'Alt+Shift+I', 'Ctrl+Shift+I', 'off']);
  assert.ok(!INPUT_SHORTCUTS.includes('Alt+A'), '網頁翻譯已占用 Alt+A');
  assert.ok(Object.isFrozen(INPUT_SHORTCUTS));
  const d = defaultConfig();
  assert.equal(d.models.input, 'haiku');
  assert.equal(d.timeouts.input, 30);
  assert.deepEqual(d.input, INPUT_DEFAULT);
  assert.deepEqual(validateSettings(validBase()).errors, []);

  const p = freshPath('input-create');
  const { config } = await loadOrCreateConfig(p);
  const onDisk = JSON.parse(fs.readFileSync(p, 'utf8'));
  for (const c of [config, onDisk, toPublicSettings(config)]) {
    assert.equal(c.models.input, 'haiku');
    assert.equal(c.timeouts.input, 30);
    assert.deepEqual(c.input, INPUT_DEFAULT);
  }
});

test('input：舊設定檔缺 input／models.input／timeouts.input → 記憶體補預設、既有值保留、檔案不改寫；只寫部分欄位 → 其餘補預設；不合法 → 丟錯附路徑', async () => {
  const p = freshPath('input-old');
  const text = JSON.stringify({
    token: 'a'.repeat(64),
    models: { webpage: 'sonnet', selection: 'opus', subtitles: 'opus', image: 'opus', live: 'haiku' },
    timeouts: { webpage: 90, selection: 45, subtitles: 200, image: 120, live: 60 },
    selection: { trigger: 'hover' },
  });
  fs.writeFileSync(p, text);
  const { config } = await loadOrCreateConfig(p);
  assert.equal(config.models.input, 'haiku');
  assert.equal(config.timeouts.input, 30);
  assert.deepEqual(config.input, INPUT_DEFAULT);
  assert.equal(config.models.selection, 'opus', '其他用途的值保留');
  assert.equal(config.timeouts.selection, 45);
  assert.equal(config.selection.trigger, 'hover');
  assert.equal(fs.readFileSync(p, 'utf8'), text, '只補在記憶體');

  const partial = freshPath('input-partial');
  fs.writeFileSync(partial, JSON.stringify({ token: 'b'.repeat(64), input: { targetLang: 'ja', shortcut: 'off' } }));
  assert.deepEqual((await loadOrCreateConfig(partial)).config.input, { ...INPUT_DEFAULT, targetLang: 'ja', shortcut: 'off' });

  const bad = freshPath('input-bad');
  fs.writeFileSync(bad, JSON.stringify({ token: 'c'.repeat(64), input: { shortcut: 'Alt+A' } }));
  await loadsWithDefault(bad, 'input.shortcut', 'off');
});

test('input：models.input 只收可用模型、timeouts.input 1–3600（由 TASKS 迴圈驗證）', () => {
  for (const m of ['sonnet', 'opus', 'haiku']) assert.deepEqual(checkPatch({ models: { input: m } }).paths, [], m);
  for (const m of ['gpt', '', null, 1]) {
    assert.deepEqual(checkPatch({ models: { input: m } }).paths, ['models.input'], JSON.stringify(m));
  }
  for (const v of [1, 3600]) assert.deepEqual(checkPatch({ timeouts: { input: v } }).paths, [], String(v));
  for (const v of [0, 3601, 1.5, '30', null]) {
    assert.deepEqual(checkPatch({ timeouts: { input: v } }).paths, ['timeouts.input'], JSON.stringify(v));
  }
  const missing = validBase();
  delete missing.models.input;
  delete missing.timeouts.input;
  assert.deepEqual(validateSettings(missing).errors.map((e) => e.path).sort(), ['models.input', 'timeouts.input']);
});

test('input 區塊：enabled 布林、targetLang 與 shortcut 列舉（含拒絕 Alt+A）、不是物件 → 錯', () => {
  for (const key of ['enabled']) {
    for (const v of [true, false]) assert.deepEqual(checkPatch({ input: { [key]: v } }).paths, [], `${key}=${v}`);
    for (const v of ['true', 1, 0, null, {}]) {
      const r = checkPatch({ input: { [key]: v } });
      assert.deepEqual(r.paths, [`input.${key}`], `${key}=${JSON.stringify(v)}`);
      assert.equal(r.errors[0].message, '必須是布林值（true 或 false）');
    }
  }
  for (const lang of TARGET_LANGS) assert.deepEqual(checkPatch({ input: { targetLang: lang } }).paths, [], lang);
  for (const lang of ['fr', 'EN', 'zh-tw', '', null, 1]) {
    assert.deepEqual(checkPatch({ input: { targetLang: lang } }).paths, ['input.targetLang'], JSON.stringify(lang));
  }
  for (const s of INPUT_SHORTCUTS) assert.deepEqual(checkPatch({ input: { shortcut: s } }).paths, [], s);
  for (const s of ['Alt+A', 'alt+i', 'Ctrl+C', 'Off', '', null, 1]) {
    assert.deepEqual(checkPatch({ input: { shortcut: s } }).paths, ['input.shortcut'], JSON.stringify(s));
  }
  for (const v of [null, 5, [], 'x']) {
    assert.deepEqual(validateSettings({ ...validBase(), input: v }).errors.map((e) => e.path), ['input'], JSON.stringify(v));
  }
  const missing = validBase();
  delete missing.input;
  assert.deepEqual(validateSettings(missing).errors.map((e) => e.path), ['input']);
});

test('input.blockedSites：規則同 general.disabledSites（去空白、去重、每筆 ≤256、最多 500 筆）', () => {
  const ok = checkPatch({ input: { blockedSites: [' a.com ', 'a.com', 'b.com'] } });
  assert.deepEqual(ok.paths, []);
  assert.deepEqual(ok.value.input.blockedSites, ['a.com', 'b.com']);
  for (const [list, expected] of [
    ['a.com', ['input.blockedSites']],
    [null, ['input.blockedSites']],
    [['ok.com', ''], ['input.blockedSites[1]']],
    [['   '], ['input.blockedSites[0]']],
    [[5], ['input.blockedSites[0]']],
    [['x'.repeat(257)], ['input.blockedSites[0]']],
  ]) {
    assert.deepEqual(checkPatch({ input: { blockedSites: list } }).paths, expected, JSON.stringify(list).slice(0, 60));
  }
  assert.deepEqual(checkPatch({ input: { blockedSites: ['x'.repeat(256)] } }).paths, []);
  const five = Array.from({ length: 500 }, (_, i) => `s${i}.com`);
  assert.deepEqual(checkPatch({ input: { blockedSites: five } }).paths, []);
  assert.deepEqual(checkPatch({ input: { blockedSites: [...five, ...five] } }).paths, [], '去重後 500 筆');
  assert.deepEqual(checkPatch({ input: { blockedSites: [...five, 'one-more.com'] } }).paths, ['input.blockedSites']);
});

test('input：sanitizePatch 放行已知欄位、拒絕未知欄位與型別錯的區塊', () => {
  const body = {
    models: { input: 'sonnet' }, timeouts: { input: 45 },
    input: { enabled: false, targetLang: 'ja', shortcut: 'Alt+K', blockedSites: ['a.com'] },
  };
  const ok = sanitizePatch(body);
  assert.deepEqual(ok.errors, []);
  assert.deepEqual(ok.patch, body);
  const bad = sanitizePatch({ input: { thinking: true, hotkey: 'x' }, models: { inputX: 'haiku' } });
  assert.deepEqual(bad.errors.map((e) => e.path).sort(), ['input.hotkey', 'input.thinking', 'models.inputX']);
  assert.deepEqual(sanitizePatch({ input: 3 }).errors.map((e) => e.path), ['input']);
});

test('input：store.update 部分更新只改送來的欄位；非法值拒絕、磁碟與記憶體不變', async () => {
  const { p, store } = await makeStore('input-update');
  await store.update({ input: { targetLang: 'ko', shortcut: 'off' }, models: { input: 'sonnet' }, timeouts: { input: 60 } });
  await store.update({ input: { blockedSites: [' x.com ', 'x.com'] } });
  const s = store.get();
  assert.deepEqual(s.input, { ...INPUT_DEFAULT, targetLang: 'ko', shortcut: 'off', blockedSites: ['x.com'] });
  assert.equal(s.models.input, 'sonnet');
  assert.equal(s.timeouts.input, 60);
  assert.equal(s.models.selection, 'haiku', '其他用途不變');
  assert.ok(Object.isFrozen(s.input.blockedSites));
  assert.deepEqual(JSON.parse(fs.readFileSync(p, 'utf8')).input, s.input);

  const beforeDisk = fs.readFileSync(p);
  for (const patch of [
    { input: { enabled: 'yes' } },
    { input: { targetLang: 'fr' } },
    { input: { shortcut: 'Alt+A' } },
    { input: { blockedSites: [''] } },
    { input: { blockedSites: ['x'.repeat(257)] } },
    { timeouts: { input: 0 } },
    { timeouts: { input: 3601 } },
    { models: { input: 'gpt' } },
  ]) {
    await assert.rejects(store.update(patch), (err) => err.code === 'INVALID_SETTINGS' && err.details.length === 1, JSON.stringify(patch));
  }
  assert.deepEqual(fs.readFileSync(p), beforeDisk);
  assert.deepEqual(store.get().input, s.input);
});

// 0.9.6 拿掉三下空白：input 裡的舊鍵（triggerSpaces）只剩相容處理
const OLD_KEY = 'triggerSpaces';

test('input 舊鍵（0.9.6）：舊 config.json 帶著 → 正常載入、記憶體與公開設定都沒有、檔案不為此改寫；shortcut:off 原樣保留；通行碼缺了算錯、檔案不動', async () => {
  assert.ok(!(OLD_KEY in defaultConfig().input), '預設值沒有舊鍵');
  for (const old of [true, false]) {
    const p = freshPath(`input-legacy-${old}`);
    const text = JSON.stringify({ token: 'd'.repeat(64), input: { targetLang: 'ja', [OLD_KEY]: old, shortcut: 'off' } });
    fs.writeFileSync(p, text);
    const { config } = await loadOrCreateConfig(p);
    assert.deepEqual(config.input, { ...INPUT_DEFAULT, targetLang: 'ja', shortcut: 'off' }, `${old}：舊鍵安靜丟掉、shortcut:off 保留`);
    assert.ok(!(OLD_KEY in toPublicSettings(config).input));
    assert.equal(fs.readFileSync(p, 'utf8'), text, `${old}：丟掉舊鍵本身不寫檔`);
    // 給腳本的回應一律 false；之後隨便存一個無關欄位，磁碟上的舊鍵就清掉
    const store = createConfigStore(p, config);
    assert.equal(require('../config').toResponseSettings(store.get()).input[OLD_KEY], false, `${old}：回應固定 false`);
    await store.update({ concurrency: 3 });
    assert.ok(!(OLD_KEY in JSON.parse(fs.readFileSync(p, 'utf8')).input), `${old}：存檔後磁碟沒有舊鍵`);
  }
  // 通行碼缺了：3a 起算錯、不自動補發（舊版會補發並寫檔）；檔案原樣
  const p2 = freshPath('input-legacy-notoken');
  const text2 = JSON.stringify({ input: { [OLD_KEY]: true } });
  fs.writeFileSync(p2, text2);
  await assert.rejects(loadOrCreateConfig(p2), (err) => err.details.some((d) => d.path === 'token'));
  assert.equal(fs.readFileSync(p2, 'utf8'), text2);
  // validateSettings 直接收到也丟掉、不報錯（store.update 不經 sanitizePatch 時也一樣）
  for (const v of [true, false, 1, 'x']) {
    const r = checkPatch({ input: { [OLD_KEY]: v } });
    assert.deepEqual(r.paths, [], JSON.stringify(v));
    assert.ok(!(OLD_KEY in r.value.input), JSON.stringify(v));
  }
  const { p, store } = await makeStore('input-legacy-store');
  await store.update({ input: { [OLD_KEY]: true, targetLang: 'ko' } });
  assert.deepEqual(store.get().input, { ...INPUT_DEFAULT, targetLang: 'ko' });
  assert.ok(!(OLD_KEY in JSON.parse(fs.readFileSync(p, 'utf8')).input), '存檔後磁碟沒有舊鍵');
});

test('input 舊鍵（0.9.6）：sanitizePatch 只對巢狀的 input 舊鍵安靜忽略；其他位置（write 底下、頂層、頂層字面 "input.<舊鍵>"）照舊拒收', () => {
  for (const [body, want] of [
    [{ input: { [OLD_KEY]: true } }, { input: {} }],
    [{ input: { [OLD_KEY]: false, targetLang: 'ja' } }, { input: { targetLang: 'ja' } }],
  ]) {
    const r = sanitizePatch(body);
    assert.deepEqual(r.errors, [], JSON.stringify(body));
    assert.deepEqual(r.patch, want, JSON.stringify(body));
  }
  for (const [body, path] of [
    [{ write: { [OLD_KEY]: true } }, `write.${OLD_KEY}`],
    [{ [OLD_KEY]: true }, OLD_KEY],
    [{ [`input.${OLD_KEY}`]: false }, `input.${OLD_KEY}`],
    [{ input: { [OLD_KEY]: false, hotkey: 'x' } }, 'input.hotkey'],
  ]) {
    const r = sanitizePatch(body);
    assert.deepEqual(r.errors.map((e) => e.path), [path], JSON.stringify(body));
    assert.equal(r.patch, null);
  }
});

test('input 舊鍵（0.9.6）：toResponseSettings 在 input 固定補 false（不管存的是什麼），不改原物件、不帶 claude；toPublicSettings 不補', () => {
  const { toResponseSettings } = require('../config');
  const c = validBase();
  const before = JSON.stringify(c);
  const out = toResponseSettings(c);
  assert.equal(out.input[OLD_KEY], false);
  assert.deepEqual({ ...out.input, [OLD_KEY]: undefined }, { ...INPUT_DEFAULT, [OLD_KEY]: undefined });
  assert.ok(!('claude' in out));
  assert.equal(JSON.stringify(c), before, '不改原物件');
  assert.ok(!(OLD_KEY in toPublicSettings(c).input));
  const stored = { ...validBase(), input: { ...INPUT_DEFAULT, [OLD_KEY]: true } };   // 就算記憶體裡有（不該發生）也一律回 false
  assert.equal(toResponseSettings(stored).input[OLD_KEY], false);
  const noInput = validBase();
  delete noInput.input;
  assert.ok(!('input' in toResponseSettings(noInput)), '沒有 input 區塊就不補');
});

// 拿掉使用者自填的 Google 官方金鑰（plans/imt-lite-google-pa.md）：google 區塊只剩相容處理
test('google 舊區塊：預設沒有；舊 config.json 帶 google.apiKey（有值、空字串、型別不對、整塊不是物件）→ 正常載入、記憶體與公開設定都沒有、檔案不為此改寫；之後存設定時清掉', async () => {
  assert.ok(!('google' in defaultConfig()), '預設值沒有 google');
  for (const g of [{ apiKey: 'AIzaOLDKEY_for_tests_only' }, { apiKey: '' }, { apiKey: 123 }, 'x', null]) {
    const p = freshPath(`google-legacy-${JSON.stringify(g).replace(/[^a-z0-9]/gi, '')}`);
    const text = JSON.stringify({ token: 'd'.repeat(64), google: g });
    fs.writeFileSync(p, text);
    const { config } = await loadOrCreateConfig(p);
    assert.ok(!('google' in config), JSON.stringify(g));
    assert.ok(!('google' in toPublicSettings(config)), JSON.stringify(g));
    assert.equal(fs.readFileSync(p, 'utf8'), text, `${JSON.stringify(g)}：載入時不改寫檔案`);
    const store = createConfigStore(p, config);
    await store.update({ concurrency: 3 });
    assert.ok(!('google' in JSON.parse(fs.readFileSync(p, 'utf8'))), `${JSON.stringify(g)}：存檔後磁碟沒有 google`);
  }
  // validateSettings 直接收到也丟掉、不報錯；toPublicSettings 就算收到也不回（不外洩舊金鑰）
  const r = checkPatch({ google: { apiKey: 'x'.repeat(500) } });
  assert.deepEqual(r.paths, []);
  assert.ok(!('google' in r.value));
  assert.ok(!('google' in toPublicSettings({ ...validBase(), google: { apiKey: 'AIzaOLDKEY_for_tests_only' } })));
});

test('google 舊區塊：sanitizePatch 對頂層 google（還開著的舊設定頁送來的 apiKey／apiKeySet、或任何值）安靜忽略；其他位置的 google 照舊拒收', () => {
  for (const body of [{ google: { apiKey: 'AIzaOLDKEY_for_tests_only' } }, { google: { apiKeySet: false } }, { google: { apiKey: '' } }, { google: 'x' }]) {
    const r = sanitizePatch(body);
    assert.deepEqual(r.errors, [], JSON.stringify(body));
    assert.deepEqual(r.patch, {}, JSON.stringify(body));
  }
  const mixed = sanitizePatch({ concurrency: 4, google: { apiKeySet: true } });
  assert.deepEqual(mixed.patch, { concurrency: 4 });
  const nested = sanitizePatch({ input: { google: 1 } });
  assert.deepEqual(nested.errors.map((e) => e.path), ['input.google']);
});

// ---------------------------------------------------------------------------
// 寫作輔助：models／timeouts 的 write、write 區塊
// ---------------------------------------------------------------------------

const { WRITE_SHORTCUTS, WRITE_TARGET_LANGS, WRITE_TONES } = require('../config');

const WRITE_DEFAULT = { enabled: true, shortcut: 'Alt+W', targetLang: 'auto', tone: 'neutral', thinking: true, blockedSites: [] };

test('write：TASKS 含 write（在 input 後面）；WRITE_SHORTCUTS 含 Alt+W 與 off、不含 Alt+A／Alt+E／Ctrl+Shift+W／輸入框的快捷鍵；語言與語氣白名單；預設 models.write=sonnet、timeouts.write=60、write 區塊預設值；新建檔與公開設定都有', async () => {
  assert.equal(TASKS.indexOf('write'), TASKS.indexOf('input') + 1);
  assert.deepEqual([...WRITE_SHORTCUTS], ['Alt+W', 'Alt+J', 'Alt+Shift+W', 'off']);
  for (const k of ['Alt+A', 'Alt+E', 'Ctrl+Shift+W']) assert.ok(!WRITE_SHORTCUTS.includes(k), k);
  for (const k of INPUT_SHORTCUTS.filter((x) => x !== 'off')) assert.ok(!WRITE_SHORTCUTS.includes(k), `與輸入框翻譯重複：${k}`);
  assert.deepEqual([...WRITE_TARGET_LANGS], ['auto', ...TARGET_LANGS]);
  assert.deepEqual([...WRITE_TONES], ['neutral', 'formal', 'casual']);
  for (const list of [WRITE_SHORTCUTS, WRITE_TARGET_LANGS, WRITE_TONES]) assert.ok(Object.isFrozen(list));
  const d = defaultConfig();
  assert.equal(d.models.write, 'sonnet');
  assert.equal(d.timeouts.write, 60);
  assert.equal(d.write.thinking, true, '寫作輔助預設開思考（和網頁、反白相反）');
  assert.deepEqual(d.write, WRITE_DEFAULT);
  assert.deepEqual(validateSettings(validBase()).errors, []);

  const p = freshPath('write-create');
  const { config } = await loadOrCreateConfig(p);
  const onDisk = JSON.parse(fs.readFileSync(p, 'utf8'));
  for (const c of [config, onDisk, toPublicSettings(config)]) {
    assert.equal(c.models.write, 'sonnet');
    assert.equal(c.timeouts.write, 60);
    assert.deepEqual(c.write, WRITE_DEFAULT);
  }
});

test('write：舊設定檔缺 write／models.write／timeouts.write → 記憶體補預設、既有值保留、檔案不改寫；只寫部分欄位 → 其餘補預設；不合法 → 丟錯附路徑', async () => {
  const p = freshPath('write-old');
  const text = JSON.stringify({
    token: 'a'.repeat(64),
    models: { webpage: 'sonnet', selection: 'opus', input: 'sonnet', subtitles: 'opus', image: 'opus', live: 'haiku' },
    timeouts: { webpage: 90, selection: 45, input: 40, subtitles: 200, image: 120, live: 60 },
    input: { targetLang: 'ja' },
  });
  fs.writeFileSync(p, text);
  const { config } = await loadOrCreateConfig(p);
  assert.equal(config.models.write, 'sonnet');
  assert.equal(config.timeouts.write, 60);
  assert.deepEqual(config.write, WRITE_DEFAULT);
  assert.equal(config.models.input, 'sonnet', '其他用途的值保留');
  assert.equal(config.timeouts.input, 40);
  assert.equal(config.input.targetLang, 'ja');
  assert.equal(fs.readFileSync(p, 'utf8'), text, '只補在記憶體');

  const partial = freshPath('write-partial');
  fs.writeFileSync(partial, JSON.stringify({ token: 'b'.repeat(64), write: { tone: 'formal', enabled: false } }));
  assert.deepEqual((await loadOrCreateConfig(partial)).config.write, { ...WRITE_DEFAULT, tone: 'formal', enabled: false });
  assert.equal((await loadOrCreateConfig(partial)).config.write.thinking, true, '缺 thinking 時補成 true');
  const offOnDisk = freshPath('write-thinking-off');
  fs.writeFileSync(offOnDisk, JSON.stringify({ token: 'b'.repeat(64), write: { thinking: false } }));
  assert.equal((await loadOrCreateConfig(offOnDisk)).config.write.thinking, false, '檔案寫了 false 就照檔案');

  const bad = freshPath('write-bad');
  fs.writeFileSync(bad, JSON.stringify({ token: 'c'.repeat(64), write: { shortcut: 'Alt+E' } }));
  await loadsWithDefault(bad, 'write.shortcut', 'off');
});

test('write：models.write 只收可用模型、timeouts.write 1–3600（由 TASKS 迴圈驗證）', () => {
  for (const m of ['sonnet', 'opus', 'haiku']) assert.deepEqual(checkPatch({ models: { write: m } }).paths, [], m);
  for (const m of ['gpt', '', null, 1]) {
    assert.deepEqual(checkPatch({ models: { write: m } }).paths, ['models.write'], JSON.stringify(m));
  }
  for (const v of [1, 3600]) assert.deepEqual(checkPatch({ timeouts: { write: v } }).paths, [], String(v));
  for (const v of [0, 3601, 1.5, '60', null]) {
    assert.deepEqual(checkPatch({ timeouts: { write: v } }).paths, ['timeouts.write'], JSON.stringify(v));
  }
  const missing = validBase();
  delete missing.models.write;
  delete missing.timeouts.write;
  assert.deepEqual(validateSettings(missing).errors.map((e) => e.path).sort(), ['models.write', 'timeouts.write']);
});

test('write 區塊：enabled／thinking 布林、shortcut／targetLang／tone 列舉（含拒絕 Alt+A、Alt+E）、不是物件 → 錯', () => {
  for (const key of ['enabled', 'thinking']) {
    for (const v of [true, false]) assert.deepEqual(checkPatch({ write: { [key]: v } }).paths, [], `${key}=${v}`);
    for (const v of ['true', 1, 0, null, {}]) {
      const r = checkPatch({ write: { [key]: v } });
      assert.deepEqual(r.paths, [`write.${key}`], `${key}=${JSON.stringify(v)}`);
      assert.equal(r.errors[0].message, '必須是布林值（true 或 false）');
    }
  }
  for (const s of WRITE_SHORTCUTS) assert.deepEqual(checkPatch({ write: { shortcut: s } }).paths, [], s);
  for (const s of ['Alt+A', 'Alt+E', 'Alt+I', 'alt+w', 'Ctrl+Shift+W', 'Off', '', null, 1]) {
    assert.deepEqual(checkPatch({ write: { shortcut: s } }).paths, ['write.shortcut'], JSON.stringify(s));
  }
  for (const lang of WRITE_TARGET_LANGS) assert.deepEqual(checkPatch({ write: { targetLang: lang } }).paths, [], lang);
  for (const lang of ['fr', 'Auto', 'AUTO', 'zh-tw', '', null, 1]) {
    assert.deepEqual(checkPatch({ write: { targetLang: lang } }).paths, ['write.targetLang'], JSON.stringify(lang));
  }
  for (const tone of WRITE_TONES) assert.deepEqual(checkPatch({ write: { tone } }).paths, [], tone);
  for (const tone of ['polite', 'Formal', '', null, 1]) {
    assert.deepEqual(checkPatch({ write: { tone } }).paths, ['write.tone'], JSON.stringify(tone));
  }
  for (const v of [null, 5, [], 'x']) {
    assert.deepEqual(validateSettings({ ...validBase(), write: v }).errors.map((e) => e.path), ['write'], JSON.stringify(v));
  }
  const missing = validBase();
  delete missing.write;
  assert.deepEqual(validateSettings(missing).errors.map((e) => e.path), ['write']);
  // input.targetLang 不接受 auto（auto 只屬於寫作輔助）
  assert.deepEqual(checkPatch({ input: { targetLang: 'auto' } }).paths, ['input.targetLang']);
});

test('write.blockedSites：規則同 general.disabledSites（去空白、去重、每筆 ≤256、最多 500 筆）', () => {
  const ok = checkPatch({ write: { blockedSites: [' a.com ', 'a.com', 'b.com'] } });
  assert.deepEqual(ok.paths, []);
  assert.deepEqual(ok.value.write.blockedSites, ['a.com', 'b.com']);
  for (const [list, expected] of [
    ['a.com', ['write.blockedSites']],
    [null, ['write.blockedSites']],
    [['ok.com', ''], ['write.blockedSites[1]']],
    [['   '], ['write.blockedSites[0]']],
    [[5], ['write.blockedSites[0]']],
    [['x'.repeat(257)], ['write.blockedSites[0]']],
  ]) {
    assert.deepEqual(checkPatch({ write: { blockedSites: list } }).paths, expected, JSON.stringify(list).slice(0, 60));
  }
  assert.deepEqual(checkPatch({ write: { blockedSites: ['x'.repeat(256)] } }).paths, []);
  const five = Array.from({ length: 500 }, (_, i) => `s${i}.com`);
  assert.deepEqual(checkPatch({ write: { blockedSites: five } }).paths, []);
  assert.deepEqual(checkPatch({ write: { blockedSites: [...five, ...five] } }).paths, [], '去重後 500 筆');
  assert.deepEqual(checkPatch({ write: { blockedSites: [...five, 'one-more.com'] } }).paths, ['write.blockedSites']);
});

test('write：sanitizePatch 放行已知欄位、拒絕未知欄位與型別錯的區塊', () => {
  const body = {
    models: { write: 'haiku' }, timeouts: { write: 90 },
    write: { enabled: false, shortcut: 'Alt+J', targetLang: 'en', tone: 'casual', thinking: true, blockedSites: ['a.com'] },
  };
  const ok = sanitizePatch(body);
  assert.deepEqual(ok.errors, []);
  assert.deepEqual(ok.patch, body);
  const bad = sanitizePatch({ write: { triggerSpaces: true, prompt: 'x' }, models: { writeX: 'haiku' } });
  assert.deepEqual(bad.errors.map((e) => e.path).sort(), ['models.writeX', 'write.prompt', 'write.triggerSpaces']);
  assert.deepEqual(sanitizePatch({ write: 3 }).errors.map((e) => e.path), ['write']);
});

test('write：store.update 部分更新只改送來的欄位；非法值拒絕、磁碟與記憶體不變', async () => {
  const { p, store } = await makeStore('write-update');
  await store.update({ write: { tone: 'formal', shortcut: 'off', thinking: false }, models: { write: 'haiku' }, timeouts: { write: 90 } });
  await store.update({ write: { blockedSites: [' x.com ', 'x.com'] } });
  const s = store.get();
  assert.deepEqual(s.write, { ...WRITE_DEFAULT, tone: 'formal', shortcut: 'off', thinking: false, blockedSites: ['x.com'] });
  assert.equal(s.models.write, 'haiku');
  assert.equal(s.timeouts.write, 90);
  assert.equal(s.models.input, 'haiku', '其他用途不變');
  assert.deepEqual(s.input, INPUT_DEFAULT);
  assert.ok(Object.isFrozen(s.write.blockedSites));
  assert.deepEqual(JSON.parse(fs.readFileSync(p, 'utf8')).write, s.write);

  const beforeDisk = fs.readFileSync(p);
  for (const patch of [
    { write: { enabled: 'yes' } },
    { write: { thinking: 1 } },
    { write: { shortcut: 'Alt+E' } },
    { write: { targetLang: 'fr' } },
    { write: { tone: 'rude' } },
    { write: { blockedSites: [''] } },
    { write: { blockedSites: ['x'.repeat(257)] } },
    { timeouts: { write: 0 } },
    { timeouts: { write: 3601 } },
    { models: { write: 'gpt' } },
  ]) {
    await assert.rejects(store.update(patch), (err) => err.code === 'INVALID_SETTINGS' && err.details.length === 1, JSON.stringify(patch));
  }
  assert.deepEqual(fs.readFileSync(p), beforeDisk);
  assert.deepEqual(store.get().write, s.write);
});

test('G3 ALLOWED_MODELS 由強到弱（設定頁所有模型選單照這個順序）：Opus → Sonnet → Haiku；各功能的預設模型不變、三個都仍是合法值、驗證錯誤列舉同順序', () => {
  const { ALLOWED_MODELS } = require('../config');
  assert.deepEqual([...ALLOWED_MODELS], ['opus', 'sonnet', 'haiku']);
  assert.deepEqual(defaultConfig().models, { webpage: 'haiku', selection: 'haiku', input: 'haiku', write: 'sonnet', subtitles: 'sonnet', image: 'opus', live: 'haiku' });
  const withModel = (m) => validateSettings({ ...defaultConfig(), token: 'k'.repeat(32), models: { ...defaultConfig().models, webpage: m } });
  for (const m of ALLOWED_MODELS) assert.deepEqual(withModel(m).errors, [], m);
  const bad = withModel('gpt').errors.find((e) => e.path === 'models.webpage');
  assert.ok(bad, '不在清單裡的模型要被擋');
  assert.match(bad.message, /opus、sonnet、haiku/);
});

// ---------------------------------------------------------------------------
// 總是自動翻譯的網站 webpage.autoTranslateSites、清單項目正規化 siteHostOf、store.mutate
// ---------------------------------------------------------------------------

const configModule = require('../config');
const userscript = require('../userscript/translate.user.js');

// 正規化的共用例子：config.js 與腳本的 siteHostOf 各跑一次，結果必須相同
const SITE_HOST_CASES = [
  'example.com', 'WWW.Example.COM', '  HTTPS://WWW.PrimeVideo.com/detail/x?y=1#z ', 'primevideo.com:443/path',
  'http://a.b.c:8080/x', 'ftp://files.example.org/pub', '*.amazon.co.jp', '.example.com.', 'example.com.',
  'user@example.com', 'user:pass@host.example.com:99/p', 'example.com?x=1', 'example.com#top', 'example.com:',
  'xn--fiq228c.com', 'localhost', '127.0.0.1', 'a-b.example', 'a_b.com', '[::1]', 'http://[::1]:8080/',
  'exa mple.com', 'a..b', '', '   ', 'http://', '//example.com', 'x'.repeat(300) + '.com',
  null, undefined, 42, {}, [],
];

test('webpage.autoTranslateSites：預設 []、新建檔寫入、公開設定帶出；舊設定檔沒有這個鍵 → 記憶體補 []、其他值保留、檔案不改寫', async () => {
  assert.deepEqual(defaultConfig().webpage.autoTranslateSites, []);
  const p = freshPath('auto-sites-create');
  const { config } = await loadOrCreateConfig(p);
  for (const c of [config, JSON.parse(fs.readFileSync(p, 'utf8')), toPublicSettings(config)]) {
    assert.deepEqual(c.webpage.autoTranslateSites, []);
  }
  const old = freshPath('auto-sites-old');
  const text = JSON.stringify({ token: 'a'.repeat(64), webpage: { scope: 'all', autoTranslate: true } });
  fs.writeFileSync(old, text);
  const r = await loadOrCreateConfig(old);
  assert.deepEqual(r.config.webpage.autoTranslateSites, []);
  assert.equal(r.config.webpage.scope, 'all');
  assert.equal(r.config.webpage.autoTranslate, true);
  assert.equal(fs.readFileSync(old, 'utf8'), text, '只補在記憶體，與其他欄位的補法相同');

  const kept = freshPath('auto-sites-kept');
  fs.writeFileSync(kept, JSON.stringify({ token: 'b'.repeat(64), webpage: { autoTranslateSites: [' a.com ', 'a.com', 'b.com'] } }));
  assert.deepEqual((await loadOrCreateConfig(kept)).config.webpage.autoTranslateSites, ['a.com', 'b.com']);

  const bad = freshPath('auto-sites-bad');
  fs.writeFileSync(bad, JSON.stringify({ token: 'c'.repeat(64), webpage: { autoTranslateSites: 'a.com' } }));
  await loadsWithDefault(bad, 'webpage.autoTranslateSites', ['a.com']);
  // 清單裡有一筆不合：只丟掉不合的那幾筆，其餘照用
  const badItem = freshPath('auto-sites-bad-item');
  fs.writeFileSync(badItem, JSON.stringify({ token: 'c'.repeat(64), webpage: { autoTranslateSites: ['ok.com', ''] } }));
  await loadsWithDefault(badItem, 'webpage.autoTranslateSites', ['ok.com']);
});

test('webpage.autoTranslateSites：規則同其他網站清單（去空白、去重、每筆 ≤256、最多 500 筆）；sanitizePatch 放行', () => {
  const ok = checkPatch({ webpage: { autoTranslateSites: [' a.com ', 'a.com', 'https://b.com/x'] } });
  assert.deepEqual(ok.paths, []);
  assert.deepEqual(ok.value.webpage.autoTranslateSites, ['a.com', 'https://b.com/x'], '設定頁手動加的網址形式照存');
  for (const [list, expected] of [
    ['a.com', ['webpage.autoTranslateSites']],
    [null, ['webpage.autoTranslateSites']],
    [['ok.com', ''], ['webpage.autoTranslateSites[1]']],
    [['   '], ['webpage.autoTranslateSites[0]']],
    [[5], ['webpage.autoTranslateSites[0]']],
    [['x'.repeat(257)], ['webpage.autoTranslateSites[0]']],
  ]) {
    assert.deepEqual(checkPatch({ webpage: { autoTranslateSites: list } }).paths, expected, JSON.stringify(list).slice(0, 60));
  }
  const five = Array.from({ length: 500 }, (_, i) => `s${i}.com`);
  assert.deepEqual(checkPatch({ webpage: { autoTranslateSites: five } }).paths, []);
  assert.deepEqual(checkPatch({ webpage: { autoTranslateSites: [...five, 'one-more.com'] } }).paths, ['webpage.autoTranslateSites']);
  const a = checkPatch({ general: { disabledSites: ['', 'x'.repeat(257)] } }).errors.map((e) => e.message);
  const b = checkPatch({ webpage: { autoTranslateSites: ['', 'x'.repeat(257)] } }).errors.map((e) => e.message);
  assert.deepEqual(a, b, '錯誤訊息與其他清單相同');
  const s = sanitizePatch({ webpage: { autoTranslateSites: ['a.com'] } });
  assert.deepEqual(s.errors, []);
  assert.deepEqual(s.patch, { webpage: { autoTranslateSites: ['a.com'] } });
});

test('siteHostOf（config.js）：和腳本的 siteHostOf 用同一組例子，結果完全相同', () => {
  assert.equal(typeof configModule.siteHostOf, 'function', 'config.js 要匯出 siteHostOf');
  for (const c of SITE_HOST_CASES) {
    assert.equal(configModule.siteHostOf(c), userscript.siteHostOf(c), `例子：${JSON.stringify(c)}`);
  }
  // 幾個代表值（兩邊相同之外，也確認行為本身）
  assert.equal(configModule.siteHostOf('  HTTPS://WWW.PrimeVideo.com/detail/x?y=1#z '), 'www.primevideo.com');
  assert.equal(configModule.siteHostOf('primevideo.com:443/path'), 'primevideo.com');
  assert.equal(configModule.siteHostOf('*.amazon.co.jp'), 'amazon.co.jp');
  assert.equal(configModule.siteHostOf('exa mple.com'), '');
});

test('isSiteHost：只收已經正規化的主機名稱（小寫、沒有協定／路徑／埠／空白／結尾的點，長度 ≤ 256）', () => {
  const { isSiteHost } = configModule;
  assert.equal(typeof isSiteHost, 'function', 'config.js 要匯出 isSiteHost');
  for (const ok of ['example.com', 'www.example.co.jp', 'localhost', '127.0.0.1', 'xn--fiq228c.com', 'a-b.example', `${'a'.repeat(252)}.com`]) {
    assert.equal(isSiteHost(ok), true, ok);
  }
  for (const bad of ['Example.com', 'https://example.com', 'example.com/x', 'example.com:8080', ' example.com', 'example.com ',
    'exa mple.com', 'example.com.', '.example.com', '*.example.com', 'user@example.com', 'a..b', '', `${'a'.repeat(253)}.com`,
    null, undefined, 42, {}, ['example.com']]) {
    assert.equal(isSiteHost(bad), false, JSON.stringify(bad));
  }
});

test('store.mutate：fn 在排隊裡拿到最新設定、回傳的 patch 寫檔；兩筆同時新增不同網站，兩筆都留下', async () => {
  const { p, store } = await makeStore('mutate-basic');
  assert.equal(typeof store.mutate, 'function');
  const add = (host) => store.mutate((cur) => ({ webpage: { autoTranslateSites: [...cur.webpage.autoTranslateSites, host] } }));
  const [r1, r2] = await Promise.all([add('a.com'), add('b.com')]);
  assert.deepEqual(r1.settings.webpage.autoTranslateSites, ['a.com']);
  assert.deepEqual(r2.settings.webpage.autoTranslateSites, ['a.com', 'b.com']);
  assert.deepEqual(r2.previous.webpage.autoTranslateSites, ['a.com'], 'previous 是這一筆執行前的設定');
  assert.deepEqual(store.get().webpage.autoTranslateSites, ['a.com', 'b.com']);
  assert.ok(Object.isFrozen(store.get().webpage.autoTranslateSites));
  assert.deepEqual(JSON.parse(fs.readFileSync(p, 'utf8')).webpage.autoTranslateSites, ['a.com', 'b.com']);

  // 和 update 交錯：排在 update 後面的 mutate 讀到 update 的結果
  let seen = null;
  await Promise.all([
    store.update({ general: { targetLang: 'ja' } }),
    store.mutate((cur) => { seen = cur.general.targetLang; return { webpage: { scope: 'all' } }; }),
  ]);
  assert.equal(seen, 'ja');
  assert.equal(store.get().webpage.scope, 'all');
  assert.equal(store.get().general.targetLang, 'ja');
});

test('store.mutate：fn 丟錯、回傳的不是物件、或混了無效欄位 → 檔案與記憶體不變；之後的 update／mutate 照常', async () => {
  const { p, config, store } = await makeStore('mutate-fail');
  const before = fs.readFileSync(p);
  const snapshot = store.get();
  const boom = new Error('fn 自己丟的錯');
  await assert.rejects(store.mutate(() => { throw boom; }), (err) => err === boom, 'fn 丟的錯原樣傳出');
  for (const bad of [null, undefined, 'x', 3, ['a']]) {
    await assert.rejects(store.mutate(() => bad), (err) => err.code === 'INVALID_SETTINGS', JSON.stringify(bad));
  }
  await assert.rejects(store.mutate(() => ({ webpage: { autoTranslateSites: ['ok.com', ''] } })),
    (err) => err.code === 'INVALID_SETTINGS' && err.details[0].path === 'webpage.autoTranslateSites[1]');
  await assert.rejects(store.mutate(() => ({ general: { targetLang: 'fr' }, webpage: { scope: 'all' } })),
    (err) => err.code === 'INVALID_SETTINGS', '一筆裡有一個欄位不合法 → 整筆不收');
  await assert.rejects(store.mutate(async () => ({ webpage: { scope: 'all' } })), (err) => err.code === 'INVALID_SETTINGS',
    'fn 必須同步回傳 patch（回 Promise 不算物件），避免排隊中途讓出');
  assert.deepEqual(fs.readFileSync(p), before);
  assert.equal(store.get(), snapshot);

  // token／claude 一樣改不動
  const { settings } = await store.mutate(() => ({ token: '', claude: { command: 'C:\\evil.exe' }, webpage: { autoTranslateSites: ['a.com'] } }));
  assert.equal(settings.token, config.token);
  assert.equal(settings.claude.command, 'auto');
  assert.deepEqual(settings.webpage.autoTranslateSites, ['a.com']);
  const r = await store.update({ concurrency: 3 });
  assert.equal(r.settings.concurrency, 3);
  assert.deepEqual(r.settings.webpage.autoTranslateSites, ['a.com']);
});

// ---------------------------------------------------------------------------
// 圖片翻譯（image 區塊；模型與時限沿用 models.image、timeouts.image）
// ---------------------------------------------------------------------------

const IMAGE_DEFAULT = { enabled: true, minSize: 100, thinking: false, follow: true, translator: 'claude' };

test('image：預設值（enabled=true、minSize=100、thinking=false）；models.image=opus、timeouts.image=120 不變；新建檔與公開設定都有', async () => {
  const d = defaultConfig();
  assert.deepEqual(d.image, IMAGE_DEFAULT);
  assert.equal(d.models.image, 'opus');
  assert.equal(d.timeouts.image, 120);
  const p = freshPath('image-new');
  const { config } = await loadOrCreateConfig(p);
  assert.deepEqual(config.image, IMAGE_DEFAULT);
  assert.deepEqual(JSON.parse(fs.readFileSync(p, 'utf8')).image, IMAGE_DEFAULT);
  assert.deepEqual(toPublicSettings(config).image, IMAGE_DEFAULT);
  assert.deepEqual(require('../config').toResponseSettings(config).image, IMAGE_DEFAULT);
});

test('image：舊設定檔缺整區 → 記憶體補預設、檔案不改寫；只寫部分欄位 → 其餘補預設；不合法 → 啟動丟錯附路徑', async () => {
  const p = freshPath('image-old');
  const text = JSON.stringify({ token: 'a'.repeat(64), write: { tone: 'formal' } });
  fs.writeFileSync(p, text);
  const { config } = await loadOrCreateConfig(p);
  assert.deepEqual(config.image, IMAGE_DEFAULT);
  assert.equal(config.write.tone, 'formal', '其他值保留');
  assert.equal(fs.readFileSync(p, 'utf8'), text, '只補在記憶體');

  const partial = freshPath('image-partial');
  fs.writeFileSync(partial, JSON.stringify({ token: 'b'.repeat(64), image: { minSize: 200 } }));
  assert.deepEqual((await loadOrCreateConfig(partial)).config.image, { ...IMAGE_DEFAULT, minSize: 200 });

  const bad = freshPath('image-bad');
  fs.writeFileSync(bad, JSON.stringify({ token: 'c'.repeat(64), image: { minSize: 31 } }));
  await loadsWithDefault(bad, 'image.minSize', 100);
});

test('image 區塊：minSize 整數 32–1000（31／32／1000／1001）、enabled／thinking 只收布林、不是物件 → 錯', () => {
  for (const v of [32, 100, 1000]) assert.deepEqual(checkPatch({ image: { minSize: v } }).paths, [], String(v));
  for (const v of [31, 1001, 0, -1, 100.5, '100', null, true]) {
    assert.deepEqual(checkPatch({ image: { minSize: v } }).paths, ['image.minSize'], JSON.stringify(v));
  }
  for (const key of ['enabled', 'thinking']) {
    for (const v of [true, false]) assert.deepEqual(checkPatch({ image: { [key]: v } }).paths, [], `${key}=${v}`);
    for (const v of ['true', 1, 0, null, {}]) {
      const r = checkPatch({ image: { [key]: v } });
      assert.deepEqual(r.paths, [`image.${key}`], `${key}=${JSON.stringify(v)}`);
      assert.equal(r.errors[0].message, '必須是布林值（true 或 false）');
    }
  }
  for (const v of [null, 5, [], 'x']) {
    assert.deepEqual(validateSettings({ ...validBase(), image: v }).errors.map((e) => e.path), ['image'], JSON.stringify(v));
  }
  const missing = validBase();
  delete missing.image;
  assert.deepEqual(validateSettings(missing).errors.map((e) => e.path), ['image']);
});

test('image.follow（翻頁後自動翻譯，plans/yakuru-page-follow.md D）：預設開；只收布林；設定頁送得出開關；檔案裡的值不合 → 退到保守值（關）並記一筆；舊設定檔沒有這個鍵 → 補預設（開）、不記警告', async () => {
  assert.equal(defaultConfig().image.follow, true);
  assert.equal(toPublicSettings(defaultConfig()).image.follow, true);
  for (const v of [true, false]) {
    assert.deepEqual(checkPatch({ image: { follow: v } }).paths, [], String(v));
    assert.deepEqual(sanitizePatch({ image: { follow: v } }), { errors: [], patch: { image: { follow: v } } });
  }
  for (const v of ['true', 1, 0, null, {}]) {
    const r = checkPatch({ image: { follow: v } });
    assert.deepEqual(r.paths, ['image.follow'], JSON.stringify(v));
    assert.equal(r.errors[0].message, '必須是布林值（true 或 false）');
  }
  const p = freshPath('image-follow-bad');
  const c = defaultConfig();
  c.token = 'x'.repeat(64);
  c.image.follow = 'yes';
  fs.writeFileSync(p, JSON.stringify(c));
  const { config, warnings } = await loadOrCreateConfig(p);
  assert.equal(config.image.follow, false);
  assert.deepEqual(warnings.map((w) => [w.path, w.fallback]), [['image.follow', 'conservative']]);
  const p2 = freshPath('image-follow-missing');
  const c2 = defaultConfig();
  c2.token = 'x'.repeat(64);
  delete c2.image.follow;
  fs.writeFileSync(p2, JSON.stringify(c2));
  const r2 = await loadOrCreateConfig(p2);
  assert.equal(r2.config.image.follow, true);
  assert.deepEqual(r2.warnings, []);
});

test('image.translator（plans/yakuru-image-one-pipeline.md）：預設 claude；只收 google／plamo／claude；檔案裡的值不合 → 退回 claude 並記一筆；沒有這個鍵 → 補預設、不記警告', async () => {
  const { IMAGE_TRANSLATORS, CONSERVATIVE_KEYS } = require('../config');
  assert.deepEqual([...IMAGE_TRANSLATORS], ['google', 'plamo', 'claude']);
  for (const v of IMAGE_TRANSLATORS) {
    assert.deepEqual(checkPatch({ image: { translator: v } }).paths, [], v);
    assert.deepEqual(sanitizePatch({ image: { translator: v } }), { errors: [], patch: { image: { translator: v } } });
  }
  for (const v of ['Google', '', 1, null, true, {}, 'bing']) assert.deepEqual(checkPatch({ image: { translator: v } }).paths, ['image.translator'], JSON.stringify(v));
  assert.ok(!Object.prototype.hasOwnProperty.call(CONSERVATIVE_KEYS, 'image.translator'));
  const p = freshPath('image-translator-bad');
  fs.writeFileSync(p, JSON.stringify({ ...defaultConfig(), token: 'x'.repeat(64), image: { ...IMAGE_DEFAULT, translator: 'deepl' } }));
  const bad = await loadOrCreateConfig(p);
  assert.deepEqual([bad.config.image, bad.warnings.map((w) => w.path)], [IMAGE_DEFAULT, ['image.translator']]);
  const p2 = freshPath('image-translator-missing');
  fs.writeFileSync(p2, JSON.stringify({ ...defaultConfig(), token: 'x'.repeat(64), image: { enabled: true } }));
  const missing = await loadOrCreateConfig(p2);
  assert.deepEqual([missing.config.image, missing.warnings], [IMAGE_DEFAULT, []]);
  const { store } = await makeStore('image-translator-update');
  await store.update({ image: { translator: 'plamo' } });
  assert.deepEqual(store.get().image, { ...IMAGE_DEFAULT, translator: 'plamo' });
  await assert.rejects(store.update({ image: { translator: 'cloud' } }), (err) => err.code === 'INVALID_SETTINGS');
});

test('舊的三個漫畫鍵 → image.translator（plans/yakuru-image-one-pipeline.md 第 4 節）：照搬移表、不記警告；存檔後舊鍵消失；還開著的舊設定頁送來也不影響', async () => {
  const cases = [
    [{ manga: true, mangaEngine: 'local', mangaTranslator: 'plamo' }, 'plamo'],
    [{ manga: true, mangaEngine: 'local', mangaTranslator: 'google' }, 'google'],
    [{ manga: true, mangaEngine: 'local' }, 'google'],
    [{ mangaEngine: 'local' }, 'google'],
    [{ manga: true, mangaEngine: 'local', mangaTranslator: 'deepl' }, 'google'],
    [{ manga: true, mangaEngine: 'claude', mangaTranslator: 'plamo' }, 'claude'],
    [{ manga: true }, 'claude'],
    [{ manga: true, mangaEngine: 'gpu' }, 'claude'],
    [{ manga: false, mangaEngine: 'local', mangaTranslator: 'plamo' }, 'claude'],
    [{ manga: true, mangaEngine: 'local', mangaTranslator: 'plamo', translator: 'claude' }, 'claude'],
    [{ manga: false, translator: 'google' }, 'google'],
  ];
  for (const [i, [old, want]] of cases.entries()) {
    const p = freshPath(`image-migrate-${i}`);
    const c = { ...defaultConfig(), token: 'x'.repeat(64), image: { enabled: true, minSize: 64, thinking: true, follow: false, ...old } };
    c.models.image = 'sonnet';
    fs.writeFileSync(p, JSON.stringify(c));
    const { config, warnings, preserved } = await loadOrCreateConfig(p);
    const image = { enabled: true, minSize: 64, thinking: true, follow: false, translator: want };
    assert.deepEqual([config.image, config.models.image, warnings], [image, 'sonnet', []], JSON.stringify(old));
    const store = createConfigStore(p, config, { preserved });
    await store.update({ image: { follow: true } });
    assert.deepEqual(JSON.parse(fs.readFileSync(p, 'utf8')).image, { ...image, follow: true }, JSON.stringify(old));
    assert.equal((await loadOrCreateConfig(p)).config.image.translator, want, '重開後不變');
  }
  assert.deepEqual(sanitizePatch({ image: { manga: 'x', mangaEngine: 'local', mangaTranslator: 1, minSize: 80 } }), { errors: [], patch: { image: { minSize: 80 } } });
  const { store } = await makeStore('image-old-page');
  await store.update({ image: { translator: 'plamo' } });
  await store.update({ image: { mangaEngine: 'claude' } });
  assert.deepEqual(store.get().image, { ...IMAGE_DEFAULT, translator: 'plamo' });
});

test('image：sanitizePatch 放行已知欄位、拒絕未知欄位（例如網站清單）與型別錯的區塊；store.update 部分更新、非法值不落盤', async () => {
  const body = { models: { image: 'sonnet' }, timeouts: { image: 90 }, image: { enabled: false, minSize: 64, thinking: true } };
  const ok = sanitizePatch(body);
  assert.deepEqual(ok.errors, []);
  assert.deepEqual(ok.patch, body);
  const bad = sanitizePatch({ image: { blockedSites: [], maxBytes: 1 } });
  assert.deepEqual(bad.errors.map((e) => e.path).sort(), ['image.blockedSites', 'image.maxBytes']);
  assert.deepEqual(sanitizePatch({ image: 3 }).errors.map((e) => e.path), ['image']);

  const { p, store } = await makeStore('image-update');
  await store.update({ image: { minSize: 64 } });
  assert.deepEqual(store.get().image, { ...IMAGE_DEFAULT, minSize: 64 });
  assert.deepEqual(JSON.parse(fs.readFileSync(p, 'utf8')).image, store.get().image);
  const beforeDisk = fs.readFileSync(p);
  for (const patch of [{ image: { enabled: 'yes' } }, { image: { thinking: 1 } }, { image: { minSize: 1001 } }]) {
    await assert.rejects(store.update(patch), (err) => err.code === 'INVALID_SETTINGS' && err.details.length === 1, JSON.stringify(patch));
  }
  assert.deepEqual(fs.readFileSync(p), beforeDisk);
});

// ---------------------------------------------------------------------------
// 直播字幕（live 區塊）
// ---------------------------------------------------------------------------

test('live：預設值、白名單常數；缺欄位時 loadOrCreateConfig 補預設', async () => {
  const { LIVE_SHORTCUTS, WHISPER_MODELS } = require('../config');
  assert.deepEqual(defaultConfig().live, {
    enabled: true, pythonPath: '', whisperModel: 'large-v3-turbo', displayLines: 3, bilingual: true, shortcut: 'Alt+L',
    engine: 'claude', releaseAfterSec: 300, plamoGlossary: [], plamoServerPath: '', plamoModelPath: '',
    asrEngine: 'whisper', haasUrl: 'http://127.0.0.1:8080', haasModel: 'Haas-ja-v1.0', interim: true, fontPercent: 100,
  });
  assert.deepEqual([...LIVE_SHORTCUTS], ['Alt+L', 'Alt+Shift+L', 'off']);
  assert.deepEqual([...WHISPER_MODELS], ['large-v3-turbo', 'large-v3', 'medium', 'small']);
  assert.equal(defaultConfig().models.live, 'haiku');
  assert.equal(defaultConfig().timeouts.live, 60);
  const p = freshPath('live-missing');
  const old = defaultConfig();
  old.token = 'x'.repeat(64);
  delete old.live;
  fs.writeFileSync(p, JSON.stringify(old));
  const { config } = await loadOrCreateConfig(p);
  assert.deepEqual(config.live, defaultConfig().live);
});

test('live：validateSettings 的邊界——displayLines 1–4、whisperModel 白名單、shortcut 列舉、布林、pythonPath 控制字元與長度', () => {
  const ok = (live) => validateSettings({ ...validBase(), live: { ...defaultConfig().live, ...live } }).errors.map((e) => e.path);
  assert.deepEqual(ok({}), []);
  for (const n of [1, 4]) assert.deepEqual(ok({ displayLines: n }), []);
  for (const n of [0, 5, 2.5, '3']) assert.deepEqual(ok({ displayLines: n }), ['live.displayLines'], String(n));
  for (const m of ['large-v3-turbo', 'large-v3', 'medium', 'small']) assert.deepEqual(ok({ whisperModel: m }), []);
  for (const m of ['tiny', '../x', 'large v3', '', 'Systran/faster-whisper-large-v3', 3]) assert.deepEqual(ok({ whisperModel: m }), ['live.whisperModel'], String(m));
  for (const k of ['Alt+L', 'Alt+Shift+L', 'off']) assert.deepEqual(ok({ shortcut: k }), []);
  assert.deepEqual(ok({ shortcut: 'Alt+A' }), ['live.shortcut']);
  assert.deepEqual(ok({ enabled: 'yes' }), ['live.enabled']);
  assert.deepEqual(ok({ bilingual: 1 }), ['live.bilingual']);
  assert.deepEqual(ok({ pythonPath: 'C:\\venv\\Scripts\\python.exe' }), []);
  assert.deepEqual(ok({ pythonPath: 'x'.repeat(512) }), []);
  for (const v of ['x'.repeat(513), 'a\nb', 'a\rb', 'a\u0000b', null, 3]) assert.deepEqual(ok({ pythonPath: v }), ['live.pythonPath'], JSON.stringify(v));
  const missing = validBase();
  delete missing.live;
  assert.deepEqual(validateSettings(missing).errors.map((e) => e.path), ['live']);
});

test('live：設定頁看不到 pythonPath（toPublicSettings）；sanitizePatch 放行其他欄位、拒絕 pythonPath', () => {
  const pub = toPublicSettings(defaultConfig());
  assert.deepEqual(Object.keys(pub.live).sort(), ['asrEngine', 'bilingual', 'displayLines', 'enabled', 'engine', 'fontPercent', 'interim', 'plamoGlossary', 'releaseAfterSec', 'shortcut', 'whisperModel']);
  const body = { models: { live: 'sonnet' }, timeouts: { live: 30 }, live: { enabled: false, whisperModel: 'small', displayLines: 2, bilingual: false, shortcut: 'off' } };
  assert.deepEqual(sanitizePatch(body), { errors: [], patch: body });
  assert.deepEqual(sanitizePatch({ live: { pythonPath: 'C:\\evil.exe' } }).errors.map((e) => e.path), ['live.pythonPath']);
  assert.deepEqual(sanitizePatch({ live: 3 }).errors.map((e) => e.path), ['live']);
});

test('暫定字幕 live.interim：預設開（true，使用者決定）；只收布林；設定頁看得到、可以送出開關；檔案裡的值不合 → 這次退到保守值（關）並記一筆、原值保留；檔案裡沒有這個鍵 → 補預設（開）', async () => {
  assert.equal(defaultConfig().live.interim, true);
  const ok = (live) => validateSettings({ ...validBase(), live: { ...defaultConfig().live, ...live } }).errors.map((e) => e.path);
  for (const v of [true, false]) assert.deepEqual(ok({ interim: v }), []);
  for (const v of ['true', 1, 0, null, {}]) assert.deepEqual(ok({ interim: v }), ['live.interim'], JSON.stringify(v));
  assert.equal(toPublicSettings(defaultConfig()).live.interim, true);
  for (const v of [true, false]) assert.deepEqual(sanitizePatch({ live: { interim: v } }), { errors: [], patch: { live: { interim: v } } });
  // 壞值：改了預設也不會讓壞值變成開（CONSERVATIVE_KEYS）
  const p = freshPath('live-interim-bad');
  const c = defaultConfig();
  c.token = 'x'.repeat(64);
  c.live.interim = 'yes';
  fs.writeFileSync(p, JSON.stringify(c));
  const { config, warnings, preserved } = await loadOrCreateConfig(p);
  assert.equal(config.live.interim, false);
  assert.deepEqual(warnings.map((w) => [w.path, w.fallback]), [['live.interim', 'conservative']]);
  assert.deepEqual(preserved, [{ keys: ['live', 'interim'], value: 'yes' }]);
  // 升級前的設定檔（live 裡沒有 interim）→ 補預設值（開），不記警告
  const p2 = freshPath('live-interim-missing');
  const c2 = defaultConfig();
  c2.token = 'x'.repeat(64);
  delete c2.live.interim;
  fs.writeFileSync(p2, JSON.stringify(c2));
  const r2 = await loadOrCreateConfig(p2);
  assert.equal(r2.config.live.interim, true);
  assert.deepEqual(r2.warnings, []);
  // 明確寫了 false（使用者關掉）→ 照舊關
  const p3 = freshPath('live-interim-off');
  const c3 = defaultConfig();
  c3.token = 'x'.repeat(64);
  c3.live.interim = false;
  fs.writeFileSync(p3, JSON.stringify(c3));
  assert.equal((await loadOrCreateConfig(p3)).config.live.interim, false);
  // 整塊 live 壞掉 → 整塊用預設值，但暫定字幕跟其他開關一樣退到保守值（關）
  const p4 = freshPath('live-interim-block');
  fs.writeFileSync(p4, JSON.stringify({ token: 'x'.repeat(64), live: 3 }));
  const r4 = await loadOrCreateConfig(p4);
  assert.equal(r4.config.live.interim, false);
  assert.equal(r4.warnings.find((w) => w.path === 'live').fallback, 'default+conservative');
});

test('直播字幕字級 live.fontPercent（plans/imt-lite-live-caption-ux.md 包 2）：預設 100；只收 50–200 的整數；設定頁看得到、可以送出；檔案裡沒有這個鍵 → 補 100、不記警告；值不合 → 這次用 100 並記一筆、原值保留', async () => {
  assert.equal(defaultConfig().live.fontPercent, 100);
  const ok = (live) => validateSettings({ ...validBase(), live: { ...defaultConfig().live, ...live } }).errors.map((e) => e.path);
  for (const v of [50, 100, 200]) assert.deepEqual(ok({ fontPercent: v }), [], String(v));
  for (const v of [49, 201, 1.5, '100', null, true]) assert.deepEqual(ok({ fontPercent: v }), ['live.fontPercent'], JSON.stringify(v));
  assert.equal(toPublicSettings(defaultConfig()).live.fontPercent, 100);
  assert.deepEqual(sanitizePatch({ live: { fontPercent: 120 } }), { errors: [], patch: { live: { fontPercent: 120 } } });
  // 升級前的設定檔（live 裡沒有 fontPercent）→ 補 100，不記警告
  const p = freshPath('live-font-missing');
  const c = defaultConfig();
  c.token = 'x'.repeat(64);
  delete c.live.fontPercent;
  fs.writeFileSync(p, JSON.stringify(c));
  const r = await loadOrCreateConfig(p);
  assert.equal(r.config.live.fontPercent, 100);
  assert.deepEqual(r.warnings, []);
  // 值不合 → 用預設 100（不是保守值），原值記在 preserved
  const p2 = freshPath('live-font-bad');
  const c2 = defaultConfig();
  c2.token = 'x'.repeat(64);
  c2.live.fontPercent = 300;
  fs.writeFileSync(p2, JSON.stringify(c2));
  const r2 = await loadOrCreateConfig(p2);
  assert.equal(r2.config.live.fontPercent, 100);
  assert.deepEqual(r2.warnings.map((w) => [w.path, w.fallback]), [['live.fontPercent', 'default']]);
  assert.deepEqual(r2.preserved, [{ keys: ['live', 'fontPercent'], value: 300 }]);
  // 合法值照讀
  const p3 = freshPath('live-font-ok');
  const c3 = defaultConfig();
  c3.token = 'x'.repeat(64);
  c3.live.fontPercent = 150;
  fs.writeFileSync(p3, JSON.stringify(c3));
  assert.equal((await loadOrCreateConfig(p3)).config.live.fontPercent, 150);
});

test('live：pythonPath 只從 config.json 讀——store.update／mutate 帶了也保留原值；其他欄位照常更新、非法值不落盤', async () => {
  const p = freshPath('live-python');
  const c = defaultConfig();
  c.token = 'x'.repeat(64);
  c.live.pythonPath = 'D:\\py\\python.exe';
  fs.writeFileSync(p, JSON.stringify(c));
  const { config } = await loadOrCreateConfig(p);
  assert.equal(config.live.pythonPath, 'D:\\py\\python.exe');
  const store = createConfigStore(p, config);
  await store.update({ live: { pythonPath: 'C:\\evil.exe', displayLines: 2 } });
  assert.equal(store.get().live.pythonPath, 'D:\\py\\python.exe');
  assert.equal(store.get().live.displayLines, 2);
  await store.mutate(() => ({ live: { pythonPath: 'C:\\evil2.exe' } }));
  assert.equal(store.get().live.pythonPath, 'D:\\py\\python.exe');
  assert.equal(JSON.parse(fs.readFileSync(p, 'utf8')).live.pythonPath, 'D:\\py\\python.exe');
  const before = fs.readFileSync(p);
  await assert.rejects(store.update({ live: { whisperModel: 'tiny' } }), (err) => err.code === 'INVALID_SETTINGS');
  assert.deepEqual(fs.readFileSync(p), before);
});

// ---- 快速模式（PLaMo）設定鍵：live.engine、live.releaseAfterSec、live.plamoGlossary；路徑鍵同 pythonPath 不經 API ----

test('live 快速模式：engine 白名單、releaseAfterSec 0–600、詞彙表條數／長度／控制字元／<| 上限與正規化', () => {
  const { LIVE_ENGINES, MAX_PLAMO_GLOSSARY, MAX_PLAMO_TERM_CHARS } = require('../config');
  assert.deepEqual([...LIVE_ENGINES], ['claude', 'plamo', 'google']);
  const run = (live) => validateSettings({ ...validBase(), live: { ...defaultConfig().live, ...live } });
  const ok = (live) => run(live).errors.map((e) => e.path);
  for (const e of ['claude', 'plamo', 'google']) assert.deepEqual(ok({ engine: e }), []);
  for (const e of ['PLaMo', 'local', '', null, 1]) assert.deepEqual(ok({ engine: e }), ['live.engine'], String(e));
  for (const n of [0, 15, 600]) assert.deepEqual(ok({ releaseAfterSec: n }), []);
  for (const n of [-1, 601, 1.5, '15', null]) assert.deepEqual(ok({ releaseAfterSec: n }), ['live.releaseAfterSec'], String(n));
  // 詞彙表：去頭尾空白、同原文（不分大小寫）只留第一筆
  const r = run({ plamoGlossary: [{ source: ' エイム ', target: ' 瞄準 ' }, { source: 'Boss', target: '頭目' }, { source: 'boss', target: '老闆' }] });
  assert.deepEqual(r.errors, []);
  assert.deepEqual(r.value.live.plamoGlossary, [{ source: 'エイム', target: '瞄準' }, { source: 'Boss', target: '頭目' }]);
  assert.deepEqual(ok({ plamoGlossary: [{ source: 'a'.repeat(MAX_PLAMO_TERM_CHARS), target: '字'.repeat(MAX_PLAMO_TERM_CHARS) }] }), []);
  const bad = [
    [{ source: 'a'.repeat(MAX_PLAMO_TERM_CHARS + 1), target: 'x' }, 'live.plamoGlossary[0].source'],
    [{ source: 'x', target: '' }, 'live.plamoGlossary[0].target'],
    [{ source: '   ', target: 'x' }, 'live.plamoGlossary[0].source'],
    [{ source: 'a\nb', target: 'x' }, 'live.plamoGlossary[0].source'],
    [{ source: 'x', target: '<|plamo:tag|>input' }, 'live.plamoGlossary[0].target'],
    [{ source: 'x', target: 'y', note: 'z' }, 'live.plamoGlossary[0]'],
    ['x=y', 'live.plamoGlossary[0]'],
  ];
  for (const [e, path] of bad) assert.deepEqual(ok({ plamoGlossary: [e] }), [path], JSON.stringify(e));
  assert.deepEqual(ok({ plamoGlossary: 'x' }), ['live.plamoGlossary']);
  const many = Array.from({ length: MAX_PLAMO_GLOSSARY + 1 }, (_, i) => ({ source: `w${i}`, target: 't' }));
  assert.deepEqual(ok({ plamoGlossary: many }), ['live.plamoGlossary']);
  assert.deepEqual(ok({ plamoGlossary: many.slice(0, MAX_PLAMO_GLOSSARY) }), []);
  // 路徑鍵同 pythonPath 的字串規則
  for (const k of ['plamoServerPath', 'plamoModelPath']) {
    assert.deepEqual(ok({ [k]: 'D:\\llama\\llama-server.exe' }), []);
    for (const v of ['x'.repeat(513), 'a\nb', null]) assert.deepEqual(ok({ [k]: v }), [`live.${k}`], `${k} ${JSON.stringify(v)}`);
  }
});

test('live 快速模式：plamoServerPath／plamoModelPath 不在公開設定、PUT／PATCH 一律被拒、store 更新保留原值；engine 等新鍵照常放行', async () => {
  const pub = toPublicSettings({ ...defaultConfig(), live: { ...defaultConfig().live, plamoServerPath: 'D:\\x.exe', plamoModelPath: 'D:\\m.gguf' } });
  assert.ok(!('plamoServerPath' in pub.live) && !('plamoModelPath' in pub.live));
  for (const k of ['plamoServerPath', 'plamoModelPath']) {
    for (const v of ['', 'C:\\evil.exe']) assert.deepEqual(sanitizePatch({ live: { [k]: v } }).errors.map((e) => e.path), [`live.${k}`]);
  }
  const body = { live: { engine: 'plamo', releaseAfterSec: 0, plamoGlossary: [{ source: 'エイム', target: '瞄準' }] } };
  assert.deepEqual(sanitizePatch(body), { errors: [], patch: body });
  const p = freshPath('live-plamo');
  const c = defaultConfig();
  c.token = 'x'.repeat(64);
  c.live.plamoServerPath = 'D:\\llama\\llama-server.exe';
  c.live.plamoModelPath = 'D:\\m.gguf';
  fs.writeFileSync(p, JSON.stringify(c));
  const { config } = await loadOrCreateConfig(p);
  const store = createConfigStore(p, config);
  await store.update({ live: { plamoServerPath: 'C:\\evil.exe', plamoModelPath: 'C:\\evil.gguf', engine: 'plamo' } });
  assert.deepEqual([store.get().live.plamoServerPath, store.get().live.plamoModelPath, store.get().live.engine], ['D:\\llama\\llama-server.exe', 'D:\\m.gguf', 'plamo']);
  await store.mutate(() => ({ live: { plamoServerPath: 'C:\\evil2.exe' } }));
  assert.equal(JSON.parse(fs.readFileSync(p, 'utf8')).live.plamoServerPath, 'D:\\llama\\llama-server.exe');
});

// ---------------------------------------------------------------------------
// 載入放寬（plans/imt-lite-dist-stage3.md 3a）：新版寫過的設定檔，舊版也要讀得進去
// 不認得的鍵忽略、但保留在檔裡（存檔不刪）；值不合用預設並記一筆；通行碼缺或格式不對仍然算錯（不自動換通行碼）
// ---------------------------------------------------------------------------

const { loadConfig } = require('../config');

test('放寬：不認得的鍵（頂層與巢狀）載入時忽略、沒有紀錄；之後存設定照樣留在檔裡', async () => {
  const p = freshPath('relax-unknown');
  fs.writeFileSync(p, JSON.stringify({
    token: 'a'.repeat(64), futureTop: { x: 1 }, general: { targetLang: 'ja', futureNested: [1, 2] }, live: { futureLive: 'v' },
  }));
  const { config, warnings } = await loadOrCreateConfig(p);
  assert.deepEqual(warnings, [], '不認得的鍵不算錯、也不記');
  assert.equal(config.general.targetLang, 'ja');
  const store = createConfigStore(p, config);
  await store.update({ concurrency: 3, general: { theme: 'dark' } });
  await store.mutate(() => ({ live: { displayLines: 2 } }));
  const onDisk = JSON.parse(fs.readFileSync(p, 'utf8'));
  assert.deepEqual(onDisk.futureTop, { x: 1 });
  assert.deepEqual(onDisk.general.futureNested, [1, 2]);
  assert.equal(onDisk.live.futureLive, 'v');
  assert.equal(onDisk.concurrency, 3);
  assert.equal(onDisk.general.theme, 'dark');
  assert.equal(onDisk.live.displayLines, 2);
});

test('放寬：值不合（含型別錯、整個區塊不是物件、多個鍵同時錯）→ 各自用預設、每個一筆紀錄；其他值保留、檔案不改', async () => {
  const p = freshPath('relax-values');
  fs.writeFileSync(p, JSON.stringify({
    token: 'a'.repeat(64), port: 9100, concurrency: 99, models: { webpage: 'gpt-9', write: 'opus' },
    floatingBall: 'big', general: { theme: 'neon', targetLang: 'ja' }, claude: { command: '', argsPrefix: ['--x'] },
  }));
  const before = fs.readFileSync(p);
  const { config, warnings } = await loadOrCreateConfig(p);
  const d = defaultConfig();
  assert.equal(config.port, 9100);
  assert.equal(config.concurrency, d.concurrency);
  assert.equal(config.models.webpage, d.models.webpage);
  assert.equal(config.models.write, 'opus');
  assert.deepEqual(config.floatingBall, { ...d.floatingBall, enabled: false }, '整塊換掉時，裡面「關掉」性質的開關也退到保守值');
  assert.equal(config.general.theme, d.general.theme);
  assert.equal(config.general.targetLang, 'ja');
  assert.equal(config.claude.command, 'auto');
  assert.deepEqual(config.claude.argsPrefix, ['--x']);
  assert.deepEqual(warnings.map((w) => w.path).sort(), ['claude.command', 'concurrency', 'floatingBall', 'general.theme', 'models.webpage']);
  for (const w of warnings) assert.ok(typeof w.message === 'string' && w.message.length > 0);
  assert.deepEqual(fs.readFileSync(p), before, '載入不改檔');
  // 替代值只用在記憶體：之後不相關的存檔，檔案上原本的值照寫回去（新版寫的值退回舊版再升回新版不會弄丟）
  const { preserved } = await loadOrCreateConfig(p);
  const store = createConfigStore(p, config, { preserved });
  await store.update({ general: { targetLang: 'en' } });
  const disk = JSON.parse(fs.readFileSync(p, 'utf8'));
  assert.equal(disk.concurrency, 99);
  assert.equal(disk.models.webpage, 'gpt-9');
  assert.equal(disk.floatingBall, 'big');
  assert.equal(disk.general.theme, 'neon');
  assert.equal(disk.claude.command, '');
  assert.equal(disk.general.targetLang, 'en', '這次改的鍵照寫');
  assert.equal(store.get().concurrency, d.concurrency, '記憶體照用替代值');
});

// ---------------------------------------------------------------------------
// 放寬第二輪（審查 S1、S2）：替代值不寫回檔案、清單只丟不合的那幾筆、「關掉／排除」性質的鍵退到保守的那一邊
// ---------------------------------------------------------------------------

test('S1：不相關的存檔不會把替代值寫進檔案（字串的 port、網站清單、詞彙表）；這次改到的鍵才寫新值', async () => {
  const p = freshPath('s1-preserve');
  const raw = {
    token: 'a'.repeat(64), port: '9100',
    general: { disabledSites: ['bank.example', 'work.example', ''] },
    live: { plamoGlossary: [{ source: 'エイム', target: '瞄準' }, { source: '', target: 'x' }] },
  };
  fs.writeFileSync(p, JSON.stringify(raw));
  const { config, warnings, preserved } = await loadOrCreateConfig(p);
  assert.equal(config.port, 8787);
  assert.deepEqual(config.general.disabledSites, ['bank.example', 'work.example'], '只丟掉不合的那一筆');
  assert.deepEqual(config.live.plamoGlossary, [{ source: 'エイム', target: '瞄準' }]);
  assert.deepEqual(warnings.map((w) => w.path).sort(), ['general.disabledSites', 'live.plamoGlossary', 'port']);
  const store = createConfigStore(p, config, { preserved });
  await store.update({ general: { theme: 'dark' } });
  let disk = JSON.parse(fs.readFileSync(p, 'utf8'));
  assert.equal(disk.port, '9100');
  assert.deepEqual(disk.general.disabledSites, raw.general.disabledSites);
  assert.deepEqual(disk.live.plamoGlossary, raw.live.plamoGlossary);
  assert.equal(disk.general.theme, 'dark');
  // 改到 disabledSites 本身 → 寫新值（之後也不再保留舊值）；port 仍保留
  await store.update({ general: { disabledSites: ['bank.example'] } });
  await store.update({ concurrency: 3 });
  disk = JSON.parse(fs.readFileSync(p, 'utf8'));
  assert.deepEqual(disk.general.disabledSites, ['bank.example']);
  assert.equal(disk.port, '9100');
  // 改到 port → 寫新值
  await store.update({ port: 9200 });
  assert.equal(JSON.parse(fs.readFileSync(p, 'utf8')).port, 9200);
});

test('S1：mutate（懸浮球面板）改到別的鍵也保留；整個區塊被替換時，只要這次沒動那個區塊就寫回原值', async () => {
  const p = freshPath('s1-mutate');
  fs.writeFileSync(p, JSON.stringify({ token: 'a'.repeat(64), subtitles: 7, webpage: { autoTranslateSites: ['a.com', 5] } }));
  const { config, preserved } = await loadOrCreateConfig(p);
  const store = createConfigStore(p, config, { preserved });
  await store.mutate(() => ({ general: { targetLang: 'ja' } }));
  let disk = JSON.parse(fs.readFileSync(p, 'utf8'));
  assert.equal(disk.subtitles, 7);
  assert.deepEqual(disk.webpage.autoTranslateSites, ['a.com', 5]);
  await store.mutate((cur) => ({ webpage: { autoTranslateSites: [...cur.webpage.autoTranslateSites, 'b.com'] } }));
  await store.update({ subtitles: { offsetMs: 100 } });
  disk = JSON.parse(fs.readFileSync(p, 'utf8'));
  assert.deepEqual(disk.webpage.autoTranslateSites, ['a.com', 'b.com']);
  assert.equal(disk.subtitles.offsetMs, 100);
});

test('S1：沒有給 preserved 的 store（舊的呼叫法）照舊寫記憶體裡的值', async () => {
  const p = freshPath('s1-legacy');
  fs.writeFileSync(p, JSON.stringify({ token: 'a'.repeat(64), concurrency: 99 }));
  const { config } = await loadOrCreateConfig(p);
  const store = createConfigStore(p, config);
  await store.update({ general: { theme: 'dark' } });
  assert.equal(JSON.parse(fs.readFileSync(p, 'utf8')).concurrency, defaultConfig().concurrency);
});

test('S2：「關掉／排除」性質的鍵值不合 → 退到保守的那一邊（開關＝false、快捷鍵＝off、清單＝只留合格的項目），紀錄標明 conservative', async () => {
  const { CONSERVATIVE_KEYS } = require('../config');
  assert.deepEqual(Object.keys(CONSERVATIVE_KEYS).sort(), [
    'chat.enabled', 'floatingBall.enabled', 'general.workTerms', 'image.enabled', 'image.follow', 'input.enabled', 'input.shortcut', 'live.enabled', 'live.interim', 'live.shortcut',
    'selection.enabled', 'subtitles.primeVideo', 'userscriptAutoUpdate', 'webpage.autoTranslate', 'webpage.continuous', 'webpage.inlineReorder',
    'write.enabled', 'write.shortcut',
  ]);
  const p = freshPath('s2');
  fs.writeFileSync(p, JSON.stringify({
    token: 'a'.repeat(64), userscriptAutoUpdate: 'false',
    image: { enabled: 'false' }, selection: { enabled: 0, blockedSites: ['a.com', ''] }, input: { enabled: 'no', shortcut: 'Alt+Q', blockedSites: [1, 'b.com'] },
    write: { enabled: null, shortcut: 'F1', blockedSites: ['c.com', '   '] }, live: { enabled: 'off', shortcut: 'Ctrl+L' },
    floatingBall: { enabled: 'x', hiddenSites: ['d.com', ''] }, subtitles: { primeVideo: 'yes' }, webpage: { autoTranslate: 'true' },
    general: { disabledSites: ['e.com', null], theme: 'neon' },
  }));
  const { config, warnings } = await loadOrCreateConfig(p);
  for (const k of ['userscriptAutoUpdate']) assert.equal(config[k], false, k);
  for (const k of ['image', 'selection', 'input', 'write', 'live', 'floatingBall']) assert.equal(config[k].enabled, false, `${k}.enabled`);
  assert.equal(config.subtitles.primeVideo, false);
  assert.equal(config.webpage.autoTranslate, false);
  for (const k of ['input', 'write', 'live']) assert.equal(config[k].shortcut, 'off', `${k}.shortcut`);
  assert.deepEqual(config.selection.blockedSites, ['a.com']);
  assert.deepEqual(config.input.blockedSites, ['b.com']);
  assert.deepEqual(config.write.blockedSites, ['c.com']);
  assert.deepEqual(config.floatingBall.hiddenSites, ['d.com']);
  assert.deepEqual(config.general.disabledSites, ['e.com']);
  assert.equal(config.general.theme, defaultConfig().general.theme, '外觀類照舊用預設值');
  const byPath = Object.fromEntries(warnings.map((w) => [w.path, w.fallback]));
  assert.equal(byPath.userscriptAutoUpdate, 'conservative');
  assert.equal(byPath['image.enabled'], 'conservative');
  assert.equal(byPath['input.shortcut'], 'conservative');
  assert.equal(byPath['selection.blockedSites'], 'items');
  assert.equal(byPath['general.theme'], 'default');
});

test('U1：webpage.continuous、webpage.inlineReorder 寫錯 → 退成 false（保守值）', async () => {
  const p = freshPath('u1-webpage');
  fs.writeFileSync(p, JSON.stringify({ token: 'a'.repeat(64), webpage: { continuous: 'yes', inlineReorder: 1 } }));
  const { config, warnings } = await loadOrCreateConfig(p);
  assert.equal(config.webpage.continuous, false);
  assert.equal(config.webpage.inlineReorder, false);
  const byPath = Object.fromEntries(warnings.map((w) => [w.path, w.fallback]));
  assert.equal(byPath['webpage.continuous'], 'conservative');
  assert.equal(byPath['webpage.inlineReorder'], 'conservative');
});

test('U1：網站清單寫成單一字串 → 字串通過項目驗證就當成一筆的清單，不通過才變空；照樣記警告、檔案原值照樣保留', async () => {
  const p = freshPath('u1-string-list');
  const raw = { token: 'a'.repeat(64), general: { disabledSites: 'bank.example' }, selection: { blockedSites: ' work.example ' }, input: { blockedSites: '' }, write: { blockedSites: 5 } };
  fs.writeFileSync(p, JSON.stringify(raw));
  const { config, warnings, preserved } = await loadOrCreateConfig(p);
  assert.deepEqual(config.general.disabledSites, ['bank.example']);
  assert.deepEqual(config.selection.blockedSites, ['work.example'], '去頭尾空白（同一般清單的項目）');
  assert.deepEqual(config.input.blockedSites, [], '空字串不通過項目驗證');
  assert.deepEqual(config.write.blockedSites, [], '其他非陣列型別照舊變空清單');
  const byPath = Object.fromEntries(warnings.map((w) => [w.path, w.fallback]));
  for (const k of ['general.disabledSites', 'selection.blockedSites', 'input.blockedSites', 'write.blockedSites']) assert.equal(byPath[k], 'items', k);
  const store = createConfigStore(p, config, { preserved });
  await store.update({ general: { theme: 'dark' } });
  const disk = JSON.parse(fs.readFileSync(p, 'utf8'));
  assert.equal(disk.general.disabledSites, 'bank.example');
  assert.equal(disk.selection.blockedSites, ' work.example ');
  assert.equal(disk.write.blockedSites, 5);
});

test('U2：整塊被替換而裡面的開關被強制關掉 → fallback 是 default+conservative，說明寫出「整塊改用預設值、其中的開關已關閉」；裡面沒有開關的整塊照舊是 default', async () => {
  const { describeFallback } = require('../config');
  const p = freshPath('u2-block');
  fs.writeFileSync(p, JSON.stringify({ token: 'a'.repeat(64), input: [], selection: null, plamo: 'x' }));
  const { config, warnings } = await loadOrCreateConfig(p);
  assert.equal(config.input.enabled, false);
  assert.equal(config.input.shortcut, 'off');
  assert.equal(config.selection.enabled, false);
  const byPath = Object.fromEntries(warnings.map((w) => [w.path, w]));
  assert.equal(byPath.input.fallback, 'default+conservative');
  assert.equal(byPath.selection.fallback, 'default+conservative');
  assert.equal(byPath.plamo.fallback, 'default');
  const text = describeFallback(byPath.input);
  assert.match(text, /整塊改用預設值/);
  assert.match(text, /開關已關閉/);
  assert.doesNotMatch(describeFallback(byPath.plamo), /開關已關閉/);
});

test('S2：清單本身不是陣列 → 空清單（沒有合格的項目）；超過上限 → 留前面合格的', async () => {
  const p = freshPath('s2-list');
  const many = Array.from({ length: 510 }, (_, i) => `s${i}.com`);
  fs.writeFileSync(p, JSON.stringify({ token: 'a'.repeat(64), general: { disabledSites: { site: 'a.com' } }, selection: { blockedSites: many } }));
  const { config } = await loadOrCreateConfig(p);
  assert.deepEqual(config.general.disabledSites, []);
  assert.deepEqual(config.selection.blockedSites, many.slice(0, 500));
});

test('放寬：通行碼缺、是空字串、格式不對 → 仍然算錯（不自動產生新的、不寫檔），訊息不含檔案裡的值', async () => {
  for (const [name, token] of [['missing', undefined], ['empty', ''], ['short', 'short-secret'], ['number', 1234567890123456]]) {
    const p = freshPath(`relax-token-${name}`);
    const obj = { port: 9000 };
    if (token !== undefined) obj.token = token;
    fs.writeFileSync(p, JSON.stringify(obj));
    const before = fs.readFileSync(p);
    await assert.rejects(loadOrCreateConfig(p), (err) => {
      assert.equal(err.code, 'INVALID_SETTINGS');
      assert.deepEqual(err.details.map((x) => x.path), ['token'], name);
      if (typeof token === 'string' && token) assert.ok(!err.message.includes(token));
      return true;
    }, name);
    assert.deepEqual(fs.readFileSync(p), before, `${name}：檔案不改`);
    assert.deepEqual(fs.readdirSync(path.dirname(p)), ['config.json'], `${name}：沒有暫存檔`);
  }
});

test('放寬：通行碼不合的同時其他值也不合 → 只報通行碼', async () => {
  const p = freshPath('relax-token-and-value');
  fs.writeFileSync(p, JSON.stringify({ token: 'x', port: 1 }));
  await assert.rejects(loadOrCreateConfig(p), (err) => err.details.length === 1 && err.details[0].path === 'token');
});

test('loadConfig：只讀不寫——檔案不存在丟錯（missing=true）且不建立；合法回 { config, warnings }；不合法丟 ConfigError', async () => {
  const dir = fs.mkdtempSync(path.join(root, 'loadonly-'));
  const p = path.join(dir, 'config.json');
  await assert.rejects(loadConfig(p), (err) => err.missing === true && err.code === 'CONFIG_NOT_FOUND');
  assert.deepEqual(fs.readdirSync(dir), [], '不建立設定檔');
  fs.writeFileSync(p, JSON.stringify({ token: 'a'.repeat(64), concurrency: 0 }));
  const r = await loadConfig(p);
  assert.equal(r.config.concurrency, defaultConfig().concurrency);
  assert.deepEqual(r.warnings.map((w) => w.path), ['concurrency']);
  fs.writeFileSync(p, '{ nope');
  await assert.rejects(loadConfig(p), (err) => err.code === 'INVALID_SETTINGS' && /不是合法的 JSON/.test(err.message));
  fs.writeFileSync(p, '[]');
  await assert.rejects(loadConfig(p), (err) => err.code === 'INVALID_SETTINGS');
});

test('放寬：已退役的鍵（google、input.triggerSpaces）照舊安靜丟掉、不記', async () => {
  const p = freshPath('relax-retired');
  fs.writeFileSync(p, JSON.stringify({ token: 'a'.repeat(64), google: { apiKey: 'k' }, input: { triggerSpaces: true } }));
  const { config, warnings } = await loadOrCreateConfig(p);
  assert.deepEqual(warnings, []);
  assert.equal(config.google, undefined);
  assert.equal(config.input.triggerSpaces, undefined);
});

test('chat（YouTube 聊天室翻譯，plans/yakuru-youtube-chat.md）：預設開＋google；引擎只收 google、plamo；設定頁送得出；壞值退到關／google；舊設定檔沒有這個區塊 → 補預設、不記警告', async () => {
  assert.deepEqual(defaultConfig().chat, { enabled: true, engine: 'google', display: 'follow' });
  assert.deepEqual(toPublicSettings(defaultConfig()).chat, { enabled: true, engine: 'google', display: 'follow' });
  for (const engine of ['google', 'plamo']) {
    assert.deepEqual(checkPatch({ chat: { engine } }).paths, [], engine);
    assert.deepEqual(sanitizePatch({ chat: { engine } }), { errors: [], patch: { chat: { engine } } });
  }
  for (const engine of ['claude', 'haiku', 'sonnet', 'opus', '', null, 1]) assert.deepEqual(checkPatch({ chat: { engine } }).paths, ['chat.engine'], String(engine));
  for (const v of ['true', 1, 0, null, {}]) assert.deepEqual(checkPatch({ chat: { enabled: v } }).paths, ['chat.enabled'], JSON.stringify(v));
  for (const display of ['follow', 'dual', 'translation']) assert.deepEqual(sanitizePatch({ chat: { display } }), { errors: [], patch: { chat: { display } } });
  for (const display of ['both', '', null, true]) assert.deepEqual(checkPatch({ chat: { display } }).paths, ['chat.display'], String(display));
  assert.ok(sanitizePatch({ chat: { model: 'haiku' } }).errors.length, '不認得的欄位');
  const load = async (name, chat) => {
    const p = freshPath(name);
    const c = defaultConfig();
    c.token = 'x'.repeat(64);
    if (chat === undefined) delete c.chat; else c.chat = chat;
    fs.writeFileSync(p, JSON.stringify(c));
    const { config, warnings } = await loadOrCreateConfig(p);
    return [config.chat, warnings.map((w) => [w.path, w.fallback])];
  };
  assert.deepEqual(await load('chat-missing'), [{ enabled: true, engine: 'google', display: 'follow' }, []]);
  assert.deepEqual(await load('chat-off', { enabled: false, engine: 'plamo' }), [{ enabled: false, engine: 'plamo', display: 'follow' }, []]);
  assert.deepEqual(await load('chat-bad', { enabled: 'yes', engine: 'haiku' }), [{ enabled: false, engine: 'google', display: 'follow' }, [['chat.enabled', 'conservative'], ['chat.engine', 'default']]]);
  assert.deepEqual(await load('chat-bad-display', { enabled: true, engine: 'plamo', display: 'x' }), [{ enabled: true, engine: 'plamo', display: 'follow' }, [['chat.display', 'default']]]);
});

test('general.workTerms（plans/yakuru-work-terms.md）：預設開；舊檔沒有這個鍵 → 開；關掉照用；壞值 → 關', async () => {
  assert.equal(defaultConfig().general.workTerms, true);
  for (const [general, want] of [[{}, true], [{ workTerms: false }, false], [{ workTerms: 'true' }, false], [{ workTerms: null }, false], [{ workTerms: 1 }, false]]) {
    const p = freshPath('work-terms');
    fs.writeFileSync(p, JSON.stringify({ token: 'a'.repeat(64), general }));
    const { config } = await loadOrCreateConfig(p);
    assert.equal(config.general.workTerms, want, JSON.stringify(general));
  }
});
