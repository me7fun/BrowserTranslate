'use strict';
/* claude-credit.js：金鑰保護、勾選、用量、換期、通知（plans/yakuru-api-credit.md）。全部用假金鑰；真的 DPAPI 只跑一個來回。 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { createClaudeCredit, createDpapi, CreditError } = require('../claude-credit');
const claude = require('../claude');

const MARK = 'QZSECRET';
const KEY = `sk-ant-api03-${MARK}-0000-wxyz`;
const KEY2 = 'sk-ant-api03-QZOTHER-1111-abcd';
const FAKE = path.join(__dirname, '..', 'test-fixtures', 'fake-claude.js');

let root;
let seq = 0;
test.before(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'yakuru-credit-')); });
test.after(() => { fs.rmSync(root, { recursive: true, force: true }); });

const flip = (s) => Buffer.from([...Buffer.from(s, 'utf8')].map((b) => b ^ 0x5a)).toString('base64');
const unflip = (s) => Buffer.from([...Buffer.from(s, 'base64')].map((b) => b ^ 0x5a)).toString('utf8');
const fakeCrypt = (over = {}) => ({ encrypt: async (k) => flip(k), decrypt: async (c) => unflip(c), ...over });

function make(over = {}) {
  const file = over.file || path.join(root, `s${seq += 1}`, 'claude-credit.json');
  const logs = [];
  const events = [];
  const clock = { t: new Date(2027, 0, 10, 12, 0, 0).getTime() };
  const push = (m) => logs.push(String(m));
  const credit = createClaudeCredit({
    file, crypt: fakeCrypt(), now: () => clock.t, saveDelayMs: 5, log: { info: push, warn: push }, onChange: (e) => events.push(e), ...over.opts,
  });
  const at = (y, m, d) => { clock.t = new Date(y, m - 1, d, 12, 0, 0).getTime(); };
  return { credit, file, logs, events, at, read: () => fs.readFileSync(file, 'utf8'), json: () => JSON.parse(fs.readFileSync(file, 'utf8')) };
}
async function on(over) {
  const m = make(over);
  await m.credit.load();
  await m.credit.setKey(KEY);
  await m.credit.enable({ confirmed: true });
  return m;
}
const codeOf = (p) => p.then(() => null, (e) => (e instanceof CreditError ? e.code : `不是 CreditError：${e.name}`));
const usesKey = (lease) => Boolean(lease && lease.env && lease.env.ANTHROPIC_API_KEY);

test('沒存過金鑰：lease 回 null（現有使用者完全照舊）、沒有狀態檔也能載入、不寫檔', async () => {
  const { credit, file } = make();
  await credit.load();
  assert.equal(credit.lease(), null);
  assert.equal(credit.active(), false);
  const v = credit.view();
  assert.deepEqual([v.enabled, v.hasKey, v.last4, v.usedUsd, v.amountUsd, v.remainingUsd], [false, false, null, 0, null, null]);
  await credit.close();
  assert.equal(fs.existsSync(file), false);
});

test('存金鑰：不會自動勾；狀態檔、log、view 都沒有完整金鑰；重新載入還在', async () => {
  const m = make();
  await m.credit.load();
  await m.credit.setKey(` ${KEY}\n`);
  assert.equal(m.credit.view().enabled, false);
  assert.equal(m.credit.view().last4, 'wxyz');
  await m.credit.enable({ confirmed: true });
  await m.credit.flush();
  for (const [what, text] of [['狀態檔', m.read()], ['view', JSON.stringify(m.credit.view())], ['log', m.logs.join('\n')], ['事件', JSON.stringify(m.events)]]) {
    assert.equal(text.includes(MARK), false, what);
  }
  const again = make({ file: m.file });
  await again.credit.load();
  assert.equal(again.credit.active(), true);
  assert.equal(again.credit.view().last4, 'wxyz');
  assert.equal(again.credit.lease().env.ANTHROPIC_API_KEY === KEY, true);
});

test('金鑰格式：只收 sk-ant- 開頭 20～256 字；admin、oat、其他形狀拒絕，錯誤不帶輸入', async () => {
  const { credit } = make();
  await credit.load();
  for (const bad of ['', null, 42, 'sk-ant-short', `sk-ant-admin01-${MARK}-000000`, `sk-ant-oat01-${MARK}-0000000`, `sk-proj-${MARK}-00000000000`, `sk-ant-api03-${MARK} 000000`, `sk-ant-${'a'.repeat(250)}`]) {
    const err = await credit.setKey(bad).then(() => null, (e) => e);
    assert.equal(err && err.code, 'INVALID_KEY');
    assert.equal(err.status, 400);
    assert.equal(`${err.message}${err.stack}`.includes(MARK), false);
  }
  assert.equal(credit.view().hasKey, false);
});

test('加密失敗、加密結果夾帶原文 → 不存、回錯誤，不退回明文；原本的金鑰與勾選不動', async () => {
  let mode = 'ok';
  const crypt = fakeCrypt({ encrypt: async (k) => { if (mode === 'throw') throw new Error(`boom ${k}`); return mode === 'plain' ? k : flip(k); } });
  const m = await on({ opts: { crypt } });
  for (mode of ['throw', 'plain']) {
    const err = await m.credit.setKey(KEY2).then(() => null, (e) => e);
    assert.equal(err.code, 'ENCRYPT_FAILED');
    assert.equal(`${err.message}${err.stack}${err.cause || ''}${m.logs.join()}`.includes('QZOTHER'), false);
    assert.deepEqual([m.credit.active(), m.credit.view().last4], [true, 'wxyz']);
    assert.equal(m.read().includes('QZOTHER'), false);
  }
});

test('寫檔失敗 → SAVE_FAILED，金鑰與勾選退回原狀', async () => {
  let broken = false;
  const write = async (f, d) => { if (broken) throw new Error('disk'); await require('../config').writeJsonAtomic(f, d); };
  const m = make({ opts: { write } });
  await m.credit.load();
  broken = true;
  assert.equal(await codeOf(m.credit.setKey(KEY)), 'SAVE_FAILED');
  assert.equal(m.credit.view().hasKey, false);
  broken = false;
  await m.credit.setKey(KEY);
  broken = true;
  assert.equal(await codeOf(m.credit.enable({ confirmed: true })), 'SAVE_FAILED');
  assert.equal(m.credit.active(), false);
  broken = false;
  await m.credit.enable({ confirmed: true });
  broken = true;
  assert.equal(await codeOf(m.credit.disable()), 'SAVE_FAILED');
  assert.equal(m.credit.active(), false, '關掉的方向先生效');
  assert.equal(await codeOf(m.credit.clearKey()), 'SAVE_FAILED');
  assert.equal(m.credit.view().hasKey, false);
});

test('解不開（換電腦、換帳號）→ 當成沒有金鑰、取消勾選並記下原因', async () => {
  const m = await on();
  await m.credit.flush();
  const crypt = fakeCrypt({ decrypt: async () => { throw new Error(`bad ${MARK}`); } });
  const again = make({ file: m.file, opts: { crypt } });
  await again.credit.load();
  const v = again.credit.view();
  assert.deepEqual([v.enabled, v.hasKey, v.last4, v.lastAutoOff.reason], [false, false, null, 'key-unreadable']);
  assert.equal(again.credit.lease(), null);
  assert.equal(again.logs.join().includes(MARK), false);
  await again.credit.flush();
  assert.equal(again.json().enabled, false);
});

test('狀態檔壞掉：不丟例外、log 只有固定文字（先證明原始 JSON 錯誤訊息真的會帶出內容）', async () => {
  const m = make();
  fs.mkdirSync(path.dirname(m.file), { recursive: true });
  const text = `{"enabled": true, "x": ${MARK}}`;
  let raw = '';
  try { JSON.parse(text); } catch (e) { raw = e.message; }
  assert.equal(raw.includes(MARK), true, '標記要抓得到外洩');
  fs.writeFileSync(m.file, text);
  await m.credit.load();
  assert.equal(m.credit.active(), false);
  assert.equal(m.logs.length, 1);
  assert.equal(m.logs.join().includes(MARK), false);
});

test('狀態檔欄位型別不對 → 用預設值，不會變成已勾選或 NaN', async () => {
  const m = make();
  fs.mkdirSync(path.dirname(m.file), { recursive: true });
  fs.writeFileSync(m.file, JSON.stringify({ enabled: 'yes', keyCipher: 5, usedUsd: 'x', amountUsd: -3, expiresOn: '2027-02-31', anchorDay: 99, notice: 'evil\r\nheader', lastAutoOff: 'x' }));
  await m.credit.load();
  const v = m.credit.view();
  assert.deepEqual([v.enabled, v.hasKey, v.usedUsd, v.amountUsd, v.expiresOn, v.lastAutoOff], [false, false, 0, null, null, null]);
  assert.equal(m.credit.takeNotice(), null);
});

test('勾選：要 confirmed:true、要有金鑰、方案明確不符擋下；不符時取消與清除照樣可用、已勾的不強制取消', async () => {
  const { credit } = make();
  await credit.load();
  assert.equal(await codeOf(credit.enable({ confirmed: true })), 'NO_KEY');
  await credit.setKey(KEY);
  for (const v of [undefined, {}, { confirmed: 'true' }, { confirmed: 1 }]) assert.equal(await codeOf(credit.enable(v)), 'NOT_CONFIRMED');
  for (const t of ['free', 'pro', 'enterprise']) {
    credit.setPlan({ subscriptionType: t, planTier: null });
    assert.equal(await codeOf(credit.enable({ confirmed: true })), 'PLAN_NOT_ELIGIBLE');
    assert.equal(credit.view().planStatus, 'ineligible');
  }
  for (const t of [null, { subscriptionType: 'brand-new', planTier: null }]) {
    credit.setPlan(t);
    assert.equal(credit.view().planStatus, 'unknown');
  }
  await credit.enable({ confirmed: true });
  credit.setPlan({ subscriptionType: 'pro', planTier: null });
  assert.equal(credit.active(), true);
  await credit.disable();
  assert.equal(credit.active(), false);
  await credit.clearKey();
  assert.equal(credit.view().hasKey, false);
});

test('換金鑰＝取消勾選；清除＝刪掉密文並取消勾選', async () => {
  const m = await on();
  await m.credit.setKey(KEY2);
  assert.deepEqual([m.credit.active(), m.credit.view().last4], [false, 'abcd']);
  await m.credit.enable({ confirmed: true });
  await m.credit.clearKey();
  assert.deepEqual([m.credit.active(), m.credit.view().hasKey, m.credit.lease()], [false, false, null]);
  assert.deepEqual([m.json().keyCipher, m.json().last4, m.json().enabled], [null, null, false]);
});

test('lease：勾著給金鑰與重試上限 1；subscriptionOnly 或沒勾但存過金鑰 → 月費，要拿掉其他計費來源', async () => {
  const m = await on();
  const a = m.credit.lease();
  assert.equal(a.source, 'credit');
  assert.equal(usesKey(a), true);
  assert.equal(a.env.CLAUDE_CODE_MAX_RETRIES, '1');
  const s = m.credit.lease({ subscriptionOnly: true });
  assert.equal(s.source, 'subscription');
  assert.equal(usesKey(s), false);
  const env = claude.childEnv(s.env, { ANTHROPIC_AUTH_TOKEN: 't', ANTHROPIC_PROFILE: 'p', PATH: 'x' });
  assert.deepEqual(env, { PATH: 'x' });
  await m.credit.disable();
  assert.equal(m.credit.lease().source, 'subscription');
});

test('多批同時用完：只有第一個取消、只有一筆通知；換金鑰再勾之後，舊的失敗不影響', async () => {
  const m = await on();
  const leases = [m.credit.lease(), m.credit.lease(), m.credit.lease()];
  m.events.length = 0;
  assert.deepEqual(leases.map((l) => m.credit.exhausted(l.gen, 'credit-exhausted')), [true, false, false]);
  assert.equal(m.events.length, 1);
  assert.equal(m.credit.takeNotice(), 'credit-exhausted');
  assert.equal(m.credit.takeNotice(), null);
  assert.equal(m.credit.view().lastAutoOff.reason, 'credit-exhausted');
  await m.credit.flush();
  assert.equal(m.json().enabled, false);
  await m.credit.setKey(KEY2);
  await m.credit.enable({ confirmed: true });
  assert.equal(m.credit.exhausted(leases[0].gen, 'credit-exhausted'), false);
  m.credit.noteApiError(leases[0].gen, 'auth');
  assert.equal(m.credit.active(), true);
  assert.equal(m.credit.view().lastApiError, null);
});

test('取消再勾（同一把金鑰）之後，舊的失敗也不影響', async () => {
  const m = await on();
  const old = m.credit.lease();
  await m.credit.disable();
  await m.credit.enable({ confirmed: true });
  assert.equal(m.credit.exhausted(old.gen, 'credit-exhausted'), false);
  assert.equal(m.credit.active(), true);
});

test('最近一次 API 錯誤：只記代碼與時間；不認得的代碼記 other', async () => {
  const m = await on();
  m.credit.noteApiError(m.credit.lease().gen, 'auth');
  assert.equal(m.credit.view().lastApiError.code, 'auth');
  m.credit.noteApiError(m.credit.lease().gen, `x ${MARK}`);
  assert.equal(m.credit.view().lastApiError.code, 'other');
  assert.equal(m.credit.active(), true);
});

test('金鑰無效的通知：同一個 gen 只放一次、不取消勾選、其他錯誤不放；不蓋掉剩一成與用完；取消或換金鑰就清掉（plans/yakuru-api-credit.md）', async () => {
  const m = await on();
  const g = () => m.credit.lease().gen;
  m.credit.noteApiError(g(), 'rate-limit');
  assert.equal(m.credit.takeNotice(), null);
  m.credit.noteApiError(g(), 'auth');
  m.credit.noteApiError(g(), 'auth');
  assert.equal(m.credit.takeNotice(), 'credit-key-invalid');
  m.credit.noteApiError(g(), 'auth');
  assert.equal(m.credit.takeNotice(), null, '同一把金鑰只提示一次');
  assert.equal(m.credit.active(), true);

  await m.credit.setKey(KEY2);
  await m.credit.enable({ confirmed: true });
  await m.credit.setPeriod({ amountUsd: 10 });
  m.credit.noteApiError(g(), 'auth');
  m.credit.addCost(g(), 9.5);
  assert.deepEqual([m.credit.takeNotice(), m.credit.takeNotice(), m.credit.takeNotice()], ['credit-low', 'credit-key-invalid', null]);

  await m.credit.disable();
  await m.credit.enable({ confirmed: true });
  m.credit.noteApiError(g(), 'auth');
  assert.equal(m.credit.exhausted(g(), 'credit-exhausted'), true);
  assert.deepEqual([m.credit.takeNotice(), m.credit.takeNotice()], ['credit-exhausted', null], '用完之後不再說金鑰無效');

  await m.credit.enable({ confirmed: true });
  m.credit.noteApiError(g(), 'auth');
  await m.credit.disable();
  assert.equal(m.credit.takeNotice(), null, '取消勾選後不再提示');
});

test('費用：累加、壞值忽略、取消勾選後才回來的那次照算；重新載入還在', async () => {
  const m = await on();
  const { gen } = m.credit.lease();
  m.credit.addCost(gen, 0.1);
  m.credit.addCost(gen, 0.2);
  for (const bad of [NaN, -1, Infinity, '5', undefined, null]) m.credit.addCost(gen, bad);
  for (const g of [null, undefined, 999]) m.credit.addCost(g, 5);
  await m.credit.disable();
  m.credit.addCost(gen, 0.05);
  assert.equal(m.credit.view().usedUsd, 0.35);
  await m.credit.close();
  const again = make({ file: m.file });
  await again.credit.load();
  assert.equal(again.credit.view().usedUsd, 0.35);
});

test('額度金額：方案預填、使用者填的優先；估計剩餘最低 0', async () => {
  const m = await on();
  const cases = [['max', 'max_20x', 200], ['ultra', null, 200], ['max', 'max_5x', 100], ['team', null, null], ['max', null, null]];
  for (const [subscriptionType, planTier, want] of cases) {
    m.credit.setPlan({ subscriptionType, planTier });
    assert.deepEqual([m.credit.view().amountUsd, m.credit.view().planStatus], [want, 'eligible']);
  }
  m.credit.setPlan({ subscriptionType: 'max', planTier: 'max_20x' });
  assert.equal(m.credit.view().amountSource, 'plan');
  await m.credit.setPeriod({ amountUsd: 30 });
  assert.deepEqual([m.credit.view().amountUsd, m.credit.view().amountSource], [30, 'user']);
  m.credit.addCost(m.credit.lease().gen, 45);
  assert.equal(m.credit.view().remainingUsd, 0);
  await m.credit.setPeriod({ amountUsd: null });
  assert.equal(m.credit.view().amountUsd, 200);
});

test('剩 10% 以下提醒一次；用完的通知優先；沒勾時不提醒', async () => {
  const m = await on();
  await m.credit.setPeriod({ amountUsd: 10 });
  const { gen } = m.credit.lease();
  m.credit.addCost(gen, 8.9);
  assert.equal(m.credit.takeNotice(), null);
  m.credit.addCost(gen, 0.1);
  assert.equal(m.credit.takeNotice(), 'credit-low');
  m.credit.addCost(gen, 0.5);
  assert.equal(m.credit.takeNotice(), null);
  await m.credit.setPeriod({ restart: true });
  assert.equal(m.credit.view().usedUsd, 0);
  m.credit.addCost(gen, 9.5);
  m.credit.exhausted(m.credit.lease().gen, 'credit-exhausted');
  assert.equal(m.credit.takeNotice(), 'credit-exhausted');
  await m.credit.setPeriod({ restart: true });
  m.credit.addCost(gen, 9.5);
  assert.equal(m.credit.takeNotice(), null);
});

test('還沒被拿走的通知重開後還在；使用者自己動過勾選就清掉', async () => {
  const m = await on();
  m.credit.exhausted(m.credit.lease().gen, 'credit-exhausted');
  await m.credit.close();
  const again = make({ file: m.file });
  await again.credit.load();
  await again.credit.enable({ confirmed: true });
  assert.equal(again.credit.takeNotice(), null);
  const third = make({ file: m.file });
  await third.credit.load();
  third.credit.exhausted(third.credit.lease().gen, 'credit-exhausted');
  await third.credit.close();
  const fourth = make({ file: m.file });
  await fourth.credit.load();
  assert.equal(fourth.credit.takeNotice(), 'credit-exhausted');
});

test('沒填到期日：從第一次勾選那天起一直累加；再勾一次不改起算日；restart 從今天重算', async () => {
  const m = make();
  await m.credit.load();
  await m.credit.setKey(KEY);
  assert.equal(m.credit.view().periodStart, null);
  await m.credit.enable({ confirmed: true });
  assert.equal(m.credit.view().periodStart, '2027-01-10');
  m.credit.addCost(m.credit.lease().gen, 3);
  m.at(2027, 6, 1);
  await m.credit.disable();
  await m.credit.enable({ confirmed: true });
  assert.deepEqual([m.credit.view().periodStart, m.credit.view().usedUsd], ['2027-01-10', 3]);
  await m.credit.setPeriod({ restart: true });
  assert.deepEqual([m.credit.view().periodStart, m.credit.view().usedUsd], ['2027-06-01', 0]);
});

test('換期：到期當天還算這一期，過了才換；月底夾住但不漂移；可以一次跨多月；金額回方案值並等使用者確認', async () => {
  const m = await on();
  m.credit.setPlan({ subscriptionType: 'max', planTier: 'max_20x' });
  await m.credit.setPeriod({ expiresOn: '2027-01-31', amountUsd: 50 });
  m.credit.addCost(m.credit.lease().gen, 49);
  assert.equal(m.credit.takeNotice(), 'credit-low');
  m.at(2027, 1, 31);
  assert.deepEqual([m.credit.view().usedUsd, m.credit.view().needsConfirm], [49, false]);
  m.at(2027, 2, 1);
  let v = m.credit.view();
  assert.deepEqual([v.usedUsd, v.expiresOn, v.periodStart, v.amountUsd, v.needsConfirm], [0, '2027-02-28', '2027-02-01', 200, true]);
  await m.credit.setPeriod({ expiresOn: '2027-02-28' });
  m.at(2027, 3, 1);
  assert.equal(m.credit.view().expiresOn, '2027-03-31', '照原始帳單日，不會變成 28 日');
  m.at(2027, 7, 15);
  v = m.credit.view();
  assert.deepEqual([v.expiresOn, v.periodStart], ['2027-07-31', '2027-07-01']);
  m.at(2028, 2, 10);
  assert.equal(m.credit.view().expiresOn, '2028-02-29');
  await m.credit.setPeriod({ confirm: true });
  assert.equal(m.credit.view().needsConfirm, false);
  m.at(2028, 3, 1);
  assert.equal(m.credit.view().needsConfirm, true);
  await m.credit.setPeriod({ amountUsd: 200 });
  assert.equal(m.credit.view().needsConfirm, false);
  m.credit.addCost(m.credit.lease().gen, 190);
  assert.equal(m.credit.takeNotice(), 'credit-low', '新的一期可以再提醒');
});

test('換期後才回來的費用算在新的一期', async () => {
  const m = await on();
  await m.credit.setPeriod({ expiresOn: '2027-01-12' });
  const { gen } = m.credit.lease();
  m.credit.addCost(gen, 5);
  m.at(2027, 1, 13);
  m.credit.addCost(gen, 1);
  assert.equal(m.credit.view().usedUsd, 1);
});

test('setPeriod：不合法的輸入整筆拒絕、什麼都不改；expiresOn:null 清掉到期日', async () => {
  const m = await on();
  await m.credit.setPeriod({ expiresOn: '2027-01-31', amountUsd: 50 });
  for (const bad of [null, [], {}, { nope: 1 }, { amountUsd: '5' }, { amountUsd: -1 }, { amountUsd: 0 }, { amountUsd: 1e9 }, { amountUsd: NaN },
    { expiresOn: '2027-02-30' }, { expiresOn: '2027-1-3' }, { expiresOn: '2027-01-09' }, { expiresOn: 5 }, { restart: 'yes' }, { confirm: 1 }, { amountUsd: 9, expiresOn: 'x' }]) {
    assert.equal(await codeOf(m.credit.setPeriod(bad)), 'INVALID_PERIOD', JSON.stringify(bad));
  }
  assert.deepEqual([m.credit.view().amountUsd, m.credit.view().expiresOn], [50, '2027-01-31']);
  await m.credit.setPeriod({ expiresOn: null });
  assert.equal(m.credit.view().expiresOn, null);
});

test('存金鑰還在加密時按清除：最後是沒有金鑰', async () => {
  let release;
  const gate = new Promise((r) => { release = r; });
  const m = make({ opts: { crypt: fakeCrypt({ encrypt: async (k) => { await gate; return flip(k); } }) } });
  await m.credit.load();
  const a = m.credit.setKey(KEY);
  const b = m.credit.clearKey();
  release();
  await Promise.all([a, b]);
  assert.deepEqual([m.credit.view().hasKey, m.json().keyCipher], [false, null]);
});

test('換金鑰還在加密時按取消：立刻生效，不等加密做完', async () => {
  let gate = Promise.resolve();
  const m = await on({ opts: { crypt: fakeCrypt({ encrypt: async (k) => { await gate; return flip(k); } }) } });
  let release;
  gate = new Promise((r) => { release = r; });
  const a = m.credit.setKey(KEY2);
  const b = m.credit.disable();
  assert.equal(usesKey(m.credit.lease()), false);
  release();
  await Promise.all([a, b]);
  assert.equal(m.credit.active(), false);
});

test('勾選還在寫檔時按取消：最後是沒勾，而且存檔也是沒勾', async () => {
  const m = make();
  await m.credit.load();
  await m.credit.setKey(KEY);
  await Promise.all([m.credit.enable({ confirmed: true }), m.credit.disable()]);
  assert.equal(m.credit.active(), false);
  await m.credit.flush();
  assert.equal(m.json().enabled, false);
});

test('onChange：存、清除、勾、取消、用完各叫一次；丟例外不影響狀態；addCost 不叫', async () => {
  const m = await on();
  await m.credit.disable();
  await m.credit.enable({ confirmed: true });
  m.credit.addCost(m.credit.lease().gen, 1);
  m.credit.exhausted(m.credit.lease().gen, 'credit-exhausted');
  await m.credit.clearKey();
  assert.deepEqual(m.events.map((e) => e.type), ['key', 'enabled', 'disabled', 'enabled', 'exhausted', 'cleared']);
  const bad = make({ opts: { onChange: () => { throw new Error('x'); } } });
  await bad.credit.load();
  await bad.credit.setKey(KEY);
  await bad.credit.enable({ confirmed: true });
  assert.equal(bad.credit.active(), true);
});

test('和 claude.js 接起來：用完自動取消、同一批改月費成功；費用進 view', async () => {
  const m = await on();
  const logFile = path.join(root, 'e2e.log');
  const run = (env) => claude.runClaudeJson({
    prompt: '<input>\n{"cues":[{"id":"1","text":"あ"}]}\n</input>', model: 'haiku', timeoutMs: 20000, systemPrompt: 'S', billing: m.credit,
    config: { claude: { command: process.execPath, argsPrefix: [FAKE] } }, log: { info() {}, warn() {} }, cwd: path.join(root, 'cwd'),
    env: { FAKE_CLAUDE_LOG: logFile, FAKE_CLAUDE_COST: '0.25', ...env },
  });
  await run({ FAKE_CLAUDE_KEY_RESULT: 'ok' });
  assert.equal(m.credit.view().usedUsd, 0.25);
  const both = await Promise.all([run({ FAKE_CLAUDE_KEY_RESULT: 'exhausted' }), run({ FAKE_CLAUDE_KEY_RESULT: 'exhausted' })]);
  assert.equal(both.length, 2);
  assert.equal(m.credit.active(), false);
  assert.equal(m.events.filter((e) => e.type === 'exhausted').length, 1);
  assert.equal(m.credit.view().usedUsd, 0.25, '月費那次不算');
  assert.equal(fs.readFileSync(logFile, 'utf8').includes(MARK), false);
});

test('不是 Windows → UNSUPPORTED_PLATFORM，不存', async () => {
  const m = make({ opts: { crypt: createDpapi({ platform: 'linux' }) } });
  await m.credit.load();
  assert.equal(await codeOf(m.credit.setKey(KEY)), 'UNSUPPORTED_PLATFORM');
  assert.equal(m.credit.view().hasKey, false);
});

test('DPAPI：金鑰與密文都不在命令列；失敗、逾時只回固定錯誤', async () => {
  const seen = [];
  const { EventEmitter } = require('node:events');
  const { PassThrough } = require('node:stream');
  const spawnFn = (cmd, args) => {
    const child = new EventEmitter();
    Object.assign(child, { pid: 1, stdin: new PassThrough(), stdout: new PassThrough(), stderr: new PassThrough(), kill: () => true });
    seen.push([cmd, ...args].join(' '));
    child.stdin.once('data', (c) => { if (seen.length === 1) { child.stderr.write(c); setImmediate(() => child.emit('close', 1)); } });
    return child;
  };
  const dpapi = createDpapi({ platform: 'win32', spawn: spawnFn, timeoutMs: 50 });
  for (let i = 0; i < 2; i++) {
    const err = await dpapi.encrypt(KEY).then(() => null, (e) => e);
    assert.equal(err instanceof Error, true);
    assert.equal(`${err.message}${err.stack}`.includes(MARK), false);
  }
  assert.equal(seen.length, 2);
  assert.equal(seen.join().includes(MARK), false);
});

test('真的 DPAPI 來回一次（假金鑰）', { skip: process.platform !== 'win32', timeout: 60000 }, async () => {
  const dpapi = createDpapi();
  const cipher = await dpapi.encrypt(KEY);
  assert.match(cipher, /^[A-Za-z0-9+/]+=*$/);
  assert.equal(cipher.includes(MARK), false);
  assert.equal(Buffer.from(cipher, 'base64').includes(MARK), false);
  assert.equal(await dpapi.decrypt(cipher) === KEY, true);
  assert.equal(await dpapi.decrypt('AAAA').then(() => 'ok', () => 'failed'), 'failed');
});

/* 存檔卡住再失敗的假 write：卡住期間插別的動作 */
function stuckWrite() {
  let hold = null;
  const write = async (f, d) => {
    if (hold) { const h = hold; hold = null; h.entered(); await h.gate; throw new Error('disk'); }
    await require('../config').writeJsonAtomic(f, d);
  };
  const failNext = () => {
    let entered;
    let release;
    const started = new Promise((r) => { entered = r; });
    hold = { entered, gate: new Promise((r) => { release = r; }) };
    return { started, release };
  };
  return { write, failNext };
}
async function failedPeriod(m, stuck, input, during) {
  const h = stuck.failNext();
  const p = codeOf(m.credit.setPeriod(input));
  await h.started;
  if (during) during();
  h.release();
  assert.equal(await p, 'SAVE_FAILED');
}
async function spent(usd, over = {}) {
  const stuck = stuckWrite();
  const m = await on({ opts: { write: stuck.write }, ...over });
  await m.credit.setPeriod({ amountUsd: 100 });
  if (usd) m.credit.addCost(m.credit.lease().gen, usd);
  await m.credit.flush();
  return { m, stuck };
}
const periodOf = (v) => [v.usedUsd, v.amountUsd, v.expiresOn, v.periodStart, v.needsConfirm];

test('setPeriod 寫檔失敗：這次改的欄位退回原狀，期間新增的費用不丟（plans/yakuru-api-credit.md「做法」7）', async () => {
  const { m, stuck } = await spent(30);
  const before = periodOf(m.credit.view());
  m.at(2027, 1, 12);
  await failedPeriod(m, stuck, { amountUsd: 50, expiresOn: '2027-02-01', restart: true });
  assert.deepEqual(periodOf(m.credit.view()), before);
  const { gen } = m.credit.lease();
  await failedPeriod(m, stuck, { restart: true }, () => m.credit.addCost(gen, 2));
  assert.deepEqual(periodOf(m.credit.view()), [32, ...before.slice(1)]);
  await m.credit.flush();
  assert.deepEqual([m.json().usedUsd, m.json().amountUsd, m.json().periodStart], [32, 100, before[3]]);
});

test('setPeriod 寫檔失敗：用失敗的數字產生的剩一成通知收回，之後真的剩一成照樣提醒', async () => {
  const { m, stuck } = await spent(30);
  await failedPeriod(m, stuck, { amountUsd: 31 });
  assert.equal(m.credit.takeNotice(), null);
  const { gen } = m.credit.lease();
  await failedPeriod(m, stuck, { amountUsd: 500 }, () => m.credit.addCost(gen, 62));
  assert.equal(m.credit.takeNotice(), 'credit-low', '退回 100、已用 92');
  await failedPeriod(m, stuck, { amountUsd: 93 });
  assert.equal(m.credit.takeNotice(), null, '提醒過了，不重複');
});

test('setPeriod 寫檔失敗：期間拿走的通知不放回、用完與換期的結果不被蓋掉', async () => {
  const taken = await spent(95);
  await failedPeriod(taken.m, taken.stuck, { restart: true }, () => assert.equal(taken.m.credit.takeNotice(), null));
  assert.equal(taken.m.credit.takeNotice(), 'credit-low', '沒被拿走的要放回');
  const again = await spent(95);
  await failedPeriod(again.m, again.stuck, { amountUsd: 96 }, () => assert.equal(again.m.credit.takeNotice(), 'credit-low'));
  assert.equal(again.m.credit.takeNotice(), null, '拿走過的不再放');

  const out = await spent(30);
  const { gen } = out.m.credit.lease();
  await failedPeriod(out.m, out.stuck, { amountUsd: 31 }, () => assert.equal(out.m.credit.exhausted(gen), true));
  assert.deepEqual([out.m.credit.active(), out.m.credit.view().amountUsd, out.m.credit.takeNotice()], [false, 100, 'credit-exhausted']);

  const roll = await spent(30);
  await roll.m.credit.setPeriod({ expiresOn: '2027-01-15' });
  const g = roll.m.credit.lease().gen;
  await failedPeriod(roll.m, roll.stuck, { amountUsd: 50 }, () => { roll.m.at(2027, 1, 16); roll.m.credit.addCost(g, 3); });
  assert.deepEqual(periodOf(roll.m.credit.view()), [3, null, '2027-02-15', '2027-01-16', true]);
});

test('restart 或改金額：沒送出的剩一成通知用新餘額重算；用完的通知不動（plans/yakuru-api-credit.md「做法」8）', async () => {
  for (const input of [{ restart: true }, { amountUsd: 500 }]) {
    const { m } = await spent(95);
    await m.credit.setPeriod(input);
    assert.equal(m.credit.takeNotice(), null, JSON.stringify(input));
    m.credit.addCost(m.credit.lease().gen, input.restart ? 95 : 370);
    assert.equal(m.credit.takeNotice(), 'credit-low', '之後真的剩一成要再提醒');
  }
  const still = await spent(95);
  await still.m.credit.setPeriod({ amountUsd: 101 });
  assert.equal(still.m.credit.takeNotice(), 'credit-low', '新餘額仍低，保留一筆');
  await still.m.credit.setPeriod({ amountUsd: 100 });
  assert.equal(still.m.credit.takeNotice(), null, '送過了、仍低，不重複');

  const out = await spent(95);
  out.m.credit.exhausted(out.m.credit.lease().gen);
  await out.m.credit.setPeriod({ restart: true, amountUsd: 200 });
  assert.equal(out.m.credit.takeNotice(), 'credit-exhausted');
});

test('setPeriod 寫檔失敗：期間按了取消勾選，清掉的通知不放回', async () => {
  const { m, stuck } = await spent(95);
  let off;
  await failedPeriod(m, stuck, { restart: true }, () => { off = m.credit.disable(); });
  await off;
  assert.equal(m.credit.takeNotice(), null);
});

/* 用完：spent 只到改金額、重新計算、換期、重新勾過、換或清金鑰為止（plans/yakuru-api-credit.md「做法」7） */
async function usedUp(over) {
  const m = await on(over);
  assert.equal(m.credit.exhausted(m.credit.lease().gen), true);
  assert.equal(m.credit.view().spent, true);
  return m;
}

test('spent：用完設 true、重開還在；改金額、重新計算、重新勾選（之後手動取消）、換或清金鑰都清掉；lastAutoOff 紀錄留著', async () => {
  const kept = await usedUp();
  await kept.credit.flush();
  const again = make({ file: kept.file });
  await again.credit.load();
  assert.equal(again.credit.view().spent, true);
  for (const input of [{ confirm: true }, { amountUsd: null }, { restart: false }, { expiresOn: '2027-02-01' }]) {
    await again.credit.setPeriod(input);
    assert.equal(again.credit.view().spent, true, JSON.stringify(input));
  }
  const clearing = [
    ['改金額', (c) => c.setPeriod({ amountUsd: 50 })],
    ['重新計算', (c) => c.setPeriod({ restart: true })],
    ['重新勾選再手動取消', async (c) => { await c.enable({ confirmed: true }); await c.disable(); }],
    ['換金鑰', (c) => c.setKey(KEY)],
    ['清金鑰', (c) => c.clearKey()],
  ];
  for (const [what, act] of clearing) {
    const m = await usedUp();
    await act(m.credit);
    await m.credit.flush();
    const v = m.credit.view();
    assert.deepEqual([v.spent, v.lastAutoOff.reason, m.json().spent], [false, 'credit-exhausted', false], what);
  }
});

test('spent：換期清掉；過了到期日才回報用完算在新的一期', async () => {
  const m = await on();
  await m.credit.setPeriod({ expiresOn: '2027-01-15' });
  m.credit.exhausted(m.credit.lease().gen);
  assert.equal(m.credit.view().spent, true);
  m.at(2027, 1, 16);
  assert.equal(m.credit.view().spent, false);

  const late = await on();
  await late.credit.setPeriod({ expiresOn: '2027-01-15' });
  late.at(2027, 1, 16);
  late.credit.exhausted(late.credit.lease().gen);
  assert.deepEqual([late.credit.view().spent, late.credit.view().expiresOn], [true, '2027-02-15']);
});

test('spent：狀態檔只收 true', async () => {
  const m = make();
  fs.mkdirSync(path.dirname(m.file), { recursive: true });
  fs.writeFileSync(m.file, JSON.stringify({ spent: 'yes' }));
  await m.credit.load();
  assert.equal(m.credit.view().spent, false);
});

test('spent：setPeriod、enable、setKey 寫檔失敗退回；setPeriod 存檔期間用完的不被蓋掉', async () => {
  const stuck = stuckWrite();
  const m = await usedUp({ opts: { write: stuck.write } });
  await m.credit.flush();
  await failedPeriod(m, stuck, { amountUsd: 50 });
  assert.equal(m.credit.view().spent, true);
  for (const act of [() => m.credit.enable({ confirmed: true }), () => m.credit.setKey(KEY)]) {
    const h = stuck.failNext();
    const p = codeOf(act());
    await h.started;
    h.release();
    assert.equal(await p, 'SAVE_FAILED');
    assert.equal(m.credit.view().spent, true);
  }
  await m.credit.enable({ confirmed: true });
  const { gen } = m.credit.lease();
  await failedPeriod(m, stuck, { restart: true }, () => m.credit.exhausted(gen));
  assert.equal(m.credit.view().spent, true);
});
