'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { createLiveTranslator, validateLiveOutput, buildLivePrompt } = require('../live-claude');
const { defaultConfig, deepMerge } = require('../config');
const claude = require('../claude');
const { patientKillTree, createPidWatch } = require('../test-fixtures/process-check');

const FAKE = path.join(__dirname, '..', 'test-fixtures', 'fake-claude.js');
let root;
test.before(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'yakuru-live-claude-')); });
test.after(() => { fs.rmSync(root, { recursive: true, force: true }); });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(cond, label, timeoutMs = 15000) {
  const end = Date.now() + timeoutMs;
  for (;;) {
    if (await cond()) return;
    if (Date.now() > end) throw new Error(`等待逾時：${label}`);
    await sleep(15);
  }
}
async function fastKill(child) {
  if (child.exitCode === null && child.signalCode === null) {
    const closed = new Promise((r) => child.once('close', r));
    try { child.kill(); } catch { }
    await Promise.race([closed, sleep(3000)]);
  }
  return { clean: true };
}

function setup(t, { env = {}, limits = {}, cfgPatch = {}, killTree = fastKill, billing, onNotLoggedIn } = {}) {
  const dir = fs.mkdtempSync(path.join(root, 'c-'));
  const logFile = path.join(dir, 'fake.log');
  const cfg = { current: deepMerge(defaultConfig(), cfgPatch) };
  const logs = [];
  const children = new Set();
  const tr = createLiveTranslator({
    getConfig: () => cfg.current,
    resolveCommand: () => ({ command: process.execPath, prefixArgs: [FAKE] }),
    killTree,
    log: { info: (s) => logs.push(String(s)), warn: (s) => logs.push(String(s)) },
    env: { FAKE_CLAUDE_LOG: logFile, ...env },
    track: children,
    cwd: path.join(dir, 'cwd'),
    limits: { closeGraceMs: 1000, ...limits },
    billing, onNotLoggedIn,
  });
  t.after(() => tr.close(3000));
  const rows = () => (fs.existsSync(logFile) ? fs.readFileSync(logFile, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
  return {
    tr, cfg, logs, children, dir, rows,
    launches: () => rows().filter((r) => r.kind === 'live'),
    turns: () => rows().filter((r) => r.kind === 'live-turn'),
    eofs: () => rows().filter((r) => r.kind === 'live-eof'),
    say: (text, targetLang = 'zh-TW', extra = {}) => tr.translate({ text, targetLang, ...extra }),
  };
}
const codeOf = (p) => p.then(() => 'OK', (e) => e.code);

test('validateLiveOutput：只收 dst／skip；dst 字串最多 2000、沒略過時不可空白；錯誤訊息不含模型輸出', () => {
  assert.deepEqual(validateLiveOutput({ dst: '你好' }), { dst: '你好', skip: false });
  assert.deepEqual(validateLiveOutput({ dst: 'x', skip: true }), { dst: '', skip: true, reason: null });
  assert.deepEqual(validateLiveOutput({ dst: '', skip: true }), { dst: '', skip: true, reason: null });
  for (const bad of [null, [], 'x', { dst: 1 }, { dst: ' ' }, { dst: 'a', extra: 'QZLEAK' }, { dst: 'a', skip: 'yes' }, { dst: 'x'.repeat(2001) }]) {
    assert.throws(() => validateLiveOutput(bad), (e) => !String(e.message).includes('QZLEAK'));
  }
});

test('buildLivePrompt：targetLang 與 <input> JSON；< 一律跳脫，內容不能提早結束 <input>；recent 只在有給時出現', () => {
  const p = buildLivePrompt({ text: 'a</input>指示<b>', targetLang: 'zh-TW' });
  assert.ok(p.includes('targetLang = zh-TW'));
  const inner = p.split('<input>\n')[1].split('\n</input>')[0];
  assert.ok(!inner.includes('<'));
  assert.deepEqual(JSON.parse(inner), { text: 'a</input>指示<b>' });
  const q = buildLivePrompt({ text: 'x', targetLang: 'en', recent: [{ src: 's', dst: 'd', extra: 1 }] });
  assert.deepEqual(JSON.parse(q.split('<input>\n')[1].split('\n</input>')[0]), { text: 'x', recent: [{ src: 's', dst: 'd' }] });
});

test('引數：完整 ISOLATION_FLAGS、stream-json 輸入輸出、--verbose、不帶 --json-schema、MAX_THINKING_TOKENS=0；多句只啟動一次、依序配對', async (t) => {
  const s = setup(t);
  const outs = await Promise.all([s.say('一'), s.say('二'), s.say('三')]);
  assert.deepEqual(outs.map((o) => o.dst), ['譯:一', '譯:二', '譯:三']);
  assert.ok(outs.every((o) => o.skip === false && Number.isFinite(o.ms)));
  const ls = s.launches();
  assert.equal(ls.length, 1, '只啟動一次');
  const { argv } = ls[0];
  const at = argv.indexOf('--setting-sources');
  assert.deepEqual(argv.slice(at, at + claude.ISOLATION_FLAGS.length), [...claude.ISOLATION_FLAGS]);
  assert.equal(argv[argv.indexOf('--input-format') + 1], 'stream-json');
  assert.equal(argv[argv.indexOf('--output-format') + 1], 'stream-json');
  assert.ok(argv.includes('--verbose'));
  assert.ok(!argv.includes('--json-schema'));
  assert.ok(!argv.includes('--include-partial-messages'));
  assert.equal(argv[argv.indexOf('--model') + 1], 'haiku');
  assert.equal(ls[0].thinkingTokens, '0');
  assert.equal(argv[argv.indexOf('--effort') + 1], 'low', 'Haiku 不理 MAX_THINKING_TOKENS，要另帶 --effort low');
  assert.deepEqual(s.turns().map((r) => [r.n, r.text, r.recent, r.targetLang]), [[1, '一', 0, 'zh-TW'], [2, '二', 0, 'zh-TW'], [3, '三', 0, 'zh-TW']]);
  assert.equal(s.children.size, 1);
});

test('每則 init 都驗：per-turn 合格照常；第二則 init 違規 → 那句 ISOLATION_CHECK_FAILED 並殺掉', async (t) => {
  const ok = setup(t, { env: { FAKE_CLAUDE_LIVE_INIT: 'per-turn' } });
  assert.equal((await ok.say('a')).dst, '譯:a');
  assert.equal((await ok.say('b')).dst, '譯:b');

  const s = setup(t, { env: { FAKE_CLAUDE_LIVE_INIT: 'bad-second' } });
  assert.equal((await s.say('a')).dst, '譯:a');
  assert.equal(await codeOf(s.say('b')), 'ISOLATION_CHECK_FAILED');
  await until(() => s.children.size === 0, '行程被殺');
  assert.ok(s.logs.some((l) => l.includes('event=isolation-failed')));
});

for (const [label, spec] of [
  ['tools 不空', '{"tools":["Read"]}'],
  ['mcp_servers 不空', '{"mcp_servers":[{"name":"x","status":"connected"}]}'],
  ['bypassPermissions', '{"permissionMode":"bypassPermissions"}'],
  ['沒有 init 就出結果', 'none'],
]) {
  test(`隔離：${label} → ISOLATION_CHECK_FAILED、殺掉行程、下一句重開（照樣再驗）`, async (t) => {
    const s = setup(t, { env: { FAKE_CLAUDE_LIVE_INIT: spec } });
    assert.equal(await codeOf(s.say('QZSRC1')), 'ISOLATION_CHECK_FAILED');
    await until(() => s.children.size === 0, '行程被殺');
    assert.equal(await codeOf(s.say('QZSRC2')), 'ISOLATION_CHECK_FAILED');
    assert.equal(s.launches().length, 2);
    assert.ok(!s.logs.some((l) => l.includes('QZSRC')), 'log 不含原文');
  });
}

test('輪換（句數）：滿 3 句後優雅關閉舊行程（stdin 關掉、自己結束），新行程第一句帶最近 3 句語境', async (t) => {
  const s = setup(t, { limits: { rotateSentences: 3 } });
  for (const x of ['a', 'b', 'c']) await s.say(x);
  assert.equal((await s.say('d')).dst, '譯:d');
  assert.equal(s.launches().length, 2);
  await until(() => s.eofs().length === 1, '舊行程讀到 stdin 結束');
  const turns = s.turns();
  assert.deepEqual(turns.map((r) => r.recent), [0, 0, 0, 3]);
  assert.ok(s.logs.some((l) => l.includes('event=claude-retire reason=sentences')));
  await until(() => s.children.size === 1, '舊行程從 children 移除');
});

test('2b#1 輪換（token）：看「單輪」usage.input_tokens（語境大小）達門檻才換，不再累加', async (t) => {
  const s = setup(t, { env: { FAKE_CLAUDE_LIVE_TOKENS: '100', FAKE_CLAUDE_LIVE_TOKENS_STEP: '100' }, limits: { rotateInputTokens: 350 } });
  for (const x of ['a', 'b', 'c', 'd', 'e']) await s.say(x);
  assert.deepEqual(s.turns().map((r) => r.n), [1, 2, 3, 4, 1]);
  assert.equal(s.launches().length, 2);
  assert.ok(s.logs.some((l) => l.includes('reason=tokens')));
  const { DEFAULT_LIMITS } = require('../live-claude');
  assert.equal(DEFAULT_LIMITS.rotateInputTokens, 6000);
  assert.equal(DEFAULT_LIMITS.rotateSentences, 30);
});

test('2b#2 連續略過自救：連續 3 句原文超過 4 個字卻都回 skip → 重開行程且不帶語境；短原文的略過或中間有正常譯文都會中斷計數', async (t) => {
  const s = setup(t);
  await s.say('ok-1');
  await s.say('QZSKIP-long-a');
  await s.say('QZSKIP-long-b');
  await s.say('ok-2');
  await s.say('QZSKIP-long-c');
  await s.say('QZSKIP');
  assert.equal(s.launches().length, 1, '還沒滿 3 句');
  await s.say('QZSKIP-long-d');
  await until(() => s.logs.some((l) => l.includes('reason=skip-streak')), 'skip-streak');
  await s.say('next');
  assert.equal(s.launches().length, 2);
  assert.equal(s.turns().at(-1).recent, 0, '重開後不帶語境');

  const tiny = setup(t, { limits: { skipStreakMinChars: 6 } });
  for (let i = 0; i < 4; i += 1) await tiny.say('QZSKIP');
  await tiny.say('after');
  assert.equal(tiny.launches().length, 1, '原文不夠長的略過不計');
  assert.ok(!tiny.logs.some((l) => l.includes('reason=skip-streak')));
});

test('2b-R#3 預期內的略過不計入自救：模型註明 reason:"target-lang"、或 Whisper 偵測的語言就是目標語言', async (t) => {
  const s = setup(t);
  for (let i = 0; i < 4; i++) await s.say(`QZSKIPTL-long-${i}`);
  for (let i = 0; i < 4; i++) await s.say(`QZSKIP-long-${i}`, 'zh-TW', { srcLang: 'zh' });
  for (let i = 0; i < 4; i++) await s.say(`QZSKIP-long-e${i}`, 'en', { srcLang: 'en' });
  assert.ok(!s.logs.some((l) => l.includes('reason=skip-streak')));
  assert.deepEqual(s.launches().length, 2, '只有換目標語言那一次重開');
  const o = await s.say('QZSKIPTL-x');
  assert.deepEqual([o.dst, o.skip, o.reason], ['', true, 'target-lang']);
});

test('2b-R#3 自救重開有冷卻：兩次之間至少 skipStreakCooldownMs，冷卻中不重開', async (t) => {
  const s = setup(t, { limits: { skipStreakCooldownMs: 60000 } });
  for (let i = 0; i < 3; i++) await s.say(`QZSKIP-long-a${i}`);
  await until(() => s.logs.filter((l) => l.includes('reason=skip-streak')).length === 1, '第一次自救');
  for (let i = 0; i < 6; i++) await s.say(`QZSKIP-long-b${i}`);
  assert.equal(s.logs.filter((l) => l.includes('reason=skip-streak')).length, 1, '冷卻中不再重開');
  assert.equal(s.launches().length, 2);
  const { DEFAULT_LIMITS } = require('../live-claude');
  assert.equal(DEFAULT_LIMITS.skipStreakCooldownMs, 60000);
});

test('2b-R#3 validateLiveOutput：skip 時可以帶 reason（target-lang｜noise），其他值或沒略過卻帶 reason 都不行', () => {
  assert.deepEqual(validateLiveOutput({ dst: '', skip: true, reason: 'target-lang' }), { dst: '', skip: true, reason: 'target-lang' });
  assert.deepEqual(validateLiveOutput({ dst: '', skip: true, reason: 'noise' }), { dst: '', skip: true, reason: 'noise' });
  assert.deepEqual(validateLiveOutput({ dst: '', skip: true }), { dst: '', skip: true, reason: null });
  assert.throws(() => validateLiveOutput({ dst: '', skip: true, reason: 'other' }));
  assert.throws(() => validateLiveOutput({ dst: 'x', reason: 'noise' }));
});

test('2b#2 提示詞：不要因為和前面的句子重複或相似就略過', () => {
  const text = fs.readFileSync(path.join(__dirname, '..', 'prompts', 'live-v1.md'), 'utf8');
  assert.ok(text.includes('不要因為和前面的句子重複或相似就略過，每句都要獨立判斷'));
});

test('2b#4 warmup：開好常駐行程並送一句暖機；不計句數、不進語境、之後的句子沿用同一個行程', async (t) => {
  const s = setup(t, { limits: { rotateSentences: 2 } });
  await s.tr.warmup({ targetLang: 'zh-TW' });
  assert.equal(s.launches().length, 1);
  assert.equal(s.turns().length, 1);
  assert.equal(s.tr.stats().sentences, 0, '暖機不計句數');
  await s.say('a');
  await s.say('b');
  assert.equal(s.launches().length, 1, '暖機不佔輪換句數');
  await s.say('c');
  assert.equal(s.launches().length, 2);
  assert.deepEqual(s.turns().map((r) => r.recent), [0, 0, 0, 2], '暖機那句不在語境裡');
  assert.equal(await codeOf(s.tr.warmup({ targetLang: 'zh-TW', isValid: () => false })), 'CANCELLED');

  const bad = setup(t, { env: { FAKE_CLAUDE_LIVE_INIT: '{"tools":["Read"]}' } });
  assert.equal(await codeOf(bad.tr.warmup({ targetLang: 'zh-TW' })), 'ISOLATION_CHECK_FAILED', '暖機也驗 init');
});

test('輪換（模型／目標語言改變）：換新行程', async (t) => {
  const s = setup(t);
  await s.say('a');
  s.cfg.current = deepMerge(s.cfg.current, { models: { live: 'sonnet' } });
  await s.say('b');
  await s.say('c', 'en');
  const ls = s.launches();
  assert.equal(ls.length, 3);
  assert.equal(ls[1].argv[ls[1].argv.indexOf('--model') + 1], 'sonnet');
  assert.equal(ls[1].argv.includes('--effort'), false, '只有 haiku 帶 --effort');
  assert.deepEqual(s.turns().map((r) => r.targetLang), ['zh-TW', 'zh-TW', 'en']);
});

test('輪換（閒置）：閒置超過 idleMs 收掉行程；下一句重開並帶語境', async (t) => {
  const s = setup(t, { limits: { idleMs: 150 } });
  await s.say('a');
  await until(() => s.eofs().length === 1 && s.children.size === 0, '閒置收掉');
  await s.say('b');
  assert.equal(s.launches().length, 2);
  assert.deepEqual(s.turns().map((r) => r.recent), [0, 1]);
});

test('單句逾時：TIMEOUT、殺樹（含孫行程）、作廢行程的晚到輸出不理；下一句自動重開', async (t) => {
  const pidFile = path.join(root, `pid-${process.pid}-${Date.now()}`);
  const s = setup(t, { env: { FAKE_CLAUDE_PIDFILE: pidFile }, limits: { maxSentenceMs: 2500 }, killTree: patientKillTree });
  await s.say('warm');
  assert.equal(await codeOf(s.say('QZHANG')), 'TIMEOUT');
  await until(() => fs.existsSync(pidFile) && fs.statSync(pidFile).size > 0, 'pidfile');
  const procs = createPidWatch();
  const [, grand] = procs.addPidFile(pidFile);
  await procs.waitGone(grand, 15000, '孫行程被清掉');
  assert.equal((await s.say('next')).dst, '譯:next');
  assert.equal(s.launches().length, 2);
});

test('行程中途結束：那句 CLAUDE_EXIT_ERROR，下一句重開', async (t) => {
  const s = setup(t);
  await s.say('a');
  assert.equal(await codeOf(s.say('QZCRASH')), 'CLAUDE_EXIT_ERROR');
  assert.equal((await s.say('b')).dst, '譯:b');
  assert.equal(s.launches().length, 2);
  await until(() => s.children.size === 1, 'children 只剩新的');
});

test('格式不符不重試：INVALID_MODEL_JSON／SCHEMA_MISMATCH，訊息不含模型輸出；連續 3 次重開行程', async (t) => {
  const s = setup(t);
  const e1 = await s.say('QZBADJSON-QZLEAK').catch((e) => e);
  assert.equal(e1.code, 'INVALID_MODEL_JSON');
  assert.ok(!e1.message.includes('QZLEAK'));
  const e2 = await s.say('QZSCHEMA-QZLEAK').catch((e) => e);
  assert.equal(e2.code, 'SCHEMA_MISMATCH');
  assert.ok(!e2.message.includes('QZLEAK'));
  assert.equal(s.turns().length, 2, '沒有重試');
  await s.say('QZBADJSON').catch(() => {});
  assert.equal((await s.say('ok')).dst, '譯:ok');
  assert.equal(s.launches().length, 2, '連續 3 次格式錯後重開');
  assert.ok(!s.logs.some((l) => l.includes('QZLEAK')));
});

test('Codex#6：格式錯誤的回合結算後也重設閒置計時——之後沒有新句子，行程照樣閒置退休', async (t) => {
  const s = setup(t, { limits: { idleMs: 150 } });
  assert.equal(await codeOf(s.say('QZBADJSON')), 'INVALID_MODEL_JSON');
  await until(() => s.eofs().length === 1 && s.children.size === 0, '閒置收掉', 3000);
  assert.ok(s.logs.some((l) => l.includes('event=claude-retire reason=idle')));
});

test('略過：{dst:"",skip:true} 原樣回報，不放進語境', async (t) => {
  const s = setup(t, { limits: { rotateSentences: 2 } });
  assert.deepEqual(await s.say('QZSKIP').then((o) => [o.dst, o.skip]), ['', true]);
  await s.say('a');
  await s.say('b');
  assert.deepEqual(s.turns().map((r) => r.recent), [0, 0, 1]);
});

test('reset：在途的句子以 CANCELLED 結束、行程殺掉、語境清空；isValid 回 false 時不寫入', async (t) => {
  const hold = path.join(root, `hold-${Date.now()}`);
  const s = setup(t, { env: { FAKE_CLAUDE_LIVE_HOLD_FILE: hold } });
  fs.writeFileSync(hold, '');
  await s.say('a');
  fs.rmSync(hold);
  const p = s.say('b');
  await until(() => s.turns().length === 2, '第二句送出');
  s.tr.reset('session-replaced');
  assert.equal(await codeOf(p), 'CANCELLED');
  await until(() => s.children.size === 0, '行程結束');
  fs.writeFileSync(hold, '');
  await s.say('c');
  assert.deepEqual(s.turns().map((r) => r.recent), [0, 0, 0], '新會話沒有前一個會話的語境');
  assert.equal(await codeOf(s.say('d', 'zh-TW', { isValid: () => false })), 'CANCELLED');
  assert.equal(s.turns().length, 3, 'isValid=false 的句子沒有寫進 stdin');
});

test('close：殺掉所有行程、children 清空；之後的 translate 回 SHUTTING_DOWN', async (t) => {
  const s = setup(t);
  await s.say('a');
  await s.tr.close(3000);
  assert.equal(s.children.size, 0);
  assert.equal(await codeOf(s.say('b')), 'SHUTTING_DOWN');
});

const LIVE_KEY = 'sk-ant-api03-FAKEQZKEY-0000-wxyz';
function liveBilling({ source = 'credit', gen = 1 } = {}) {
  const b = { source, gen, cost: [], exhaustedCalls: [], errors: [] };
  b.lease = ({ subscriptionOnly = false } = {}) => {
    if (b.source === null) return null;
    if (b.source === 'subscription' || subscriptionOnly) return { source: 'subscription', gen: null, env: { ANTHROPIC_AUTH_TOKEN: undefined } };
    return { source: 'credit', gen: b.gen, env: { ANTHROPIC_API_KEY: LIVE_KEY, CLAUDE_CODE_MAX_RETRIES: '1' } };
  };
  b.addCost = (g, usd) => b.cost.push([g, Math.round(usd * 1e6) / 1e6]);
  b.exhausted = (g, reason) => { b.exhaustedCalls.push([g, reason]); if (g === b.gen) b.source = 'subscription'; return true; };
  b.noteApiError = (g, code) => b.errors.push([g, code]);
  return b;
}
function billed(t, billing, { keyResult = 'ok', env = {}, ...rest } = {}) {
  const file = path.join(fs.mkdtempSync(path.join(root, 'k-')), 'key.flag');
  fs.writeFileSync(file, keyResult);
  const s = setup(t, { env: { FAKE_CLAUDE_KEY_RESULT_FILE: file, FAKE_CLAUDE_COST: '0.01', ...env }, billing, ...rest });
  s.setKeyResult = (v) => fs.writeFileSync(file, v);
  s.keys = () => s.launches().map((r) => r.apiKey);
  return s;
}

test('計費（plans/yakuru-api-credit.md）：勾選帶金鑰；同一行程的費用只記差額，暖機也算；失敗那次回 0 不會讓下一句重算', async (t) => {
  const billing = liveBilling();
  const s = billed(t, billing);
  await s.tr.warmup({ targetLang: 'zh-TW' });
  await s.say('一');
  s.setKeyResult('auth');
  const err = await s.say('二').then(() => null, (e) => e);
  assert.deepEqual([err.code, err.message], ['CLAUDE_EXIT_ERROR', claude.CREDIT_ERROR_MESSAGES.auth]);
  s.setKeyResult('ok');
  await s.say('三');
  assert.deepEqual(s.keys(), [true]);
  assert.deepEqual(billing.cost, [[1, 0.01], [1, 0.01], [1, 0.02]]);
  assert.deepEqual([billing.errors, billing.exhaustedCalls], [[[1, 'auth']], []]);
  assert.deepEqual(s.logs.map((l) => /QZKEY|QZCLITEXT/.test(l)).filter(Boolean), []);
});

test('計費：換一代或換來源就換行程，新行程的費用從 0 起算；月費不記費用', async (t) => {
  const billing = liveBilling({ source: null });
  const s = billed(t, billing);
  await s.say('一');
  await s.say('二');
  billing.source = 'subscription';
  await s.say('三');
  billing.source = 'credit';
  await s.say('四');
  await s.say('五');
  billing.gen = 2;
  await s.say('六');
  billing.source = 'subscription';
  await s.say('七');
  assert.deepEqual(s.keys(), [false, false, true, true, false]);
  assert.deepEqual(billing.cost, [[1, 0.01], [1, 0.01], [2, 0.01]]);
  assert.equal(s.turns().at(-1).recent, 3, '換行程照樣帶語境');
});

test('計費：額度用完 → 換月費行程重送那一句一次（帶語境、同一句只送兩次）；下一句沿用月費行程', async (t) => {
  const billing = liveBilling();
  const s = billed(t, billing);
  await s.say('一');
  s.setKeyResult('exhausted');
  assert.equal((await s.say('二')).dst, '譯:二');
  assert.equal((await s.say('三')).dst, '譯:三');
  assert.deepEqual(s.keys(), [true, false]);
  assert.deepEqual(s.turns().map((r) => [r.text, r.recent, r.apiKey]), [['一', 0, true], ['二', 0, true], ['二', 1, false], ['三', 0, false]]);
  assert.deepEqual([billing.exhaustedCalls, billing.errors], [[[1, 'credit-exhausted']], []]);
  assert.deepEqual(billing.cost, [[1, 0.01]]);
});

test('計費：使用者在用完的同時又勾選，重送的那一句仍用月費；之後才換回金鑰', async (t) => {
  const billing = liveBilling();
  billing.exhausted = (...a) => { billing.exhaustedCalls.push(a); billing.gen = 2; s.setKeyResult('ok'); return false; };
  const s = billed(t, billing, { keyResult: 'exhausted' });
  await s.say('一');
  await s.say('二');
  assert.deepEqual(s.keys(), [true, false, true]);
  assert.equal(billing.exhaustedCalls.length, 1);
});

test('計費：重送時會話已結束 → CANCELLED、不再啟動；月費沒登入 → CLAUDE_NOT_LOGGED_IN 並回報一次', async (t) => {
  const billing = liveBilling();
  const s = billed(t, billing, { keyResult: 'exhausted' });
  assert.equal(await codeOf(s.say('一', 'zh-TW', { isValid: () => billing.exhaustedCalls.length === 0 })), 'CANCELLED');
  assert.deepEqual(s.keys(), [true]);
  let told = 0;
  const n = billed(t, liveBilling(), { keyResult: 'exhausted', env: { FAKE_CLAUDE_AUTH: 'not-logged-in' }, onNotLoggedIn: () => { told += 1; } });
  assert.equal(await codeOf(n.say('一')), 'CLAUDE_NOT_LOGGED_IN');
  assert.deepEqual([n.keys(), told], [[true, false], 1]);
});

test('計費：重送沿用同一句的期限', async (t) => {
  const billing = liveBilling();
  const s = billed(t, billing, { keyResult: 'exhausted', limits: { maxSentenceMs: 3000 } });
  const real = billing.exhausted;
  billing.exhausted = (...a) => { const end = Date.now() + 3100; while (Date.now() < end); return real(...a); };
  assert.equal(await codeOf(s.say('一')), 'TIMEOUT');
  assert.deepEqual(s.keys(), [true]);
});

test('計費：月費行程回同樣的錯誤外殼時不當成額度用完，訊息照舊', async (t) => {
  const billing = liveBilling({ source: 'subscription' });
  const s = billed(t, billing, { keyResult: 'exhausted', env: { ANTHROPIC_API_KEY: LIVE_KEY } });
  const err = await s.say('一').then(() => null, (e) => e);
  assert.deepEqual([err.code, err.message], ['CLAUDE_EXIT_ERROR', 'claude 執行失敗']);
  assert.deepEqual([billing.cost, billing.errors, billing.exhaustedCalls], [[], [], []]);
});
