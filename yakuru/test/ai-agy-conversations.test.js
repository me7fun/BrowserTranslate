'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');

const agy = require('../ai-agy');
const { runAiJson, createRateGate } = require('../ai-cli');
const { brainDir, cleanConversation, createConversationList, conversationsFor } = require('../ai-agy-conversations');
const { useTempHome, inside } = require('../test-fixtures/temp-home');

const FAKE = path.join(__dirname, '..', 'test-fixtures', 'fake-agy.js');
const CONFIG = Object.freeze({ agy: { command: process.execPath, argsPrefix: [FAKE] } });
const WIN = process.platform === 'win32';
const MARK = 'QZCLITEXT';
const ID = '11111111-2222-4333-8444-555555555555';
const ID2 = '66666666-7777-4888-9999-aaaaaaaaaaaa';
const ID3 = 'abcdefab-7777-4888-9999-aaaaaaaaaaaa';

let root;
let n = 0;
test.before(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'yakuru 對話 測試-'));
  useTempHome(root);
});
test.after(async () => {
  for (let i = 0; ; i += 1) {
    try { fs.rmSync(root, { recursive: true, force: true }); return; } catch (e) { if (i >= 40) throw e; }
    await new Promise((r) => setTimeout(r, 100));
  }
});

function setup({ brain: makeBrain = true, ...env } = {}) {
  n += 1;
  const base = path.join(root, `第 ${n} 個`);
  const home = path.join(base, '使用者 家');
  const outside = path.join(base, '外面');
  const brain = path.join(home, '.gemini', 'antigravity-cli', 'brain');
  fs.mkdirSync(home, { recursive: true });
  fs.mkdirSync(outside);
  fs.writeFileSync(path.join(outside, '重要.txt'), 'keep');
  if (makeBrain) fs.mkdirSync(brain, { recursive: true });
  const logFile = path.join(base, 'log.jsonl');
  const file = path.join(base, 'pending.json');
  const warns = [];
  const log = { info() {}, warn: (m) => warns.push(String(m)) };
  const envOf = (extra) => ({ USERPROFILE: home, HOME: home, FAKE_AGY_LOG: logFile, ...env, ...extra });
  const ctx = (extra = {}, envExtra = {}) => ({ config: CONFIG, resolveCommand: agy.resolveCommand, env: envOf(envExtra), log, cwd: path.join(base, 'run'), ...extra });
  assert.ok(inside(brainDir(envOf()), root));
  assert.equal(brainDir(envOf()), brain);
  return {
    home, outside, brain, file, warns, ctx, base,
    at: (...p) => path.join(brain, ...p),
    fill(id, dir = brain) {
      fs.mkdirSync(path.join(dir, id, '子層'), { recursive: true });
      fs.writeFileSync(path.join(dir, id, 'transcript.md'), MARK);
      fs.writeFileSync(path.join(dir, id, '子層', '摘要.txt'), MARK);
    },
    clean: (id = ID, extra, envExtra) => cleanConversation(id, ctx(extra, envExtra)),
    launched: () => (fs.existsSync(logFile) ? fs.readFileSync(logFile, 'utf8').split('\n').filter(Boolean).length : 0),
    pending: () => JSON.parse(fs.readFileSync(file, 'utf8')).ids,
    list(ids) {
      fs.writeFileSync(file, JSON.stringify({ ids }));
      return createConversationList({ file });
    },
    outsideKept: () => assert.equal(fs.readFileSync(path.join(outside, '重要.txt'), 'utf8'), 'keep'),
  };
}

const junction = (target, link) => fs.symlinkSync(target, link, 'junction');

test('測試防護：沒給家目錄的 env 也推到暫存資料夾；家目錄不在暫存資料夾時假的 agy 不說清掉了', async () => {
  for (const env of [undefined, {}, { PATH: 'x' }]) assert.ok(inside(brainDir(env), root));
  assert.equal(inside(path.join(root, '..', 'x'), root), false);
  const s = setup();
  const elsewhere = path.join(path.parse(root).root, 'yakuru-no-such-home');
  assert.equal(await s.clean(ID, {}, { USERPROFILE: elsewhere, HOME: elsewhere }), false);
  assert.equal(s.launched(), 1);
});

test('brain 的位置：看傳進來的 env，沒給才用 process.env，再沒有才 os.homedir()；空字串與相對路徑不能用', () => {
  const under = (home) => path.join(home, '.gemini', 'antigravity-cli', 'brain');
  const [a, b, c] = ['a', 'b', 'c'].map((x) => path.join(root, x));
  const deps = (platform) => ({ platform, homedir: () => c });
  assert.equal(brainDir({ USERPROFILE: a, HOME: b }, deps('win32')), under(a));
  assert.equal(brainDir({ USERPROFILE: a, HOME: b }, deps('linux')), under(b));
  assert.equal(brainDir({}, deps('win32')), under(c));
  assert.equal(brainDir(undefined, deps('win32')), under(process.env.USERPROFILE));
  for (const bad of ['', '.', 'home', '..\\x', 'C:home']) assert.equal(brainDir({ USERPROFILE: bad }, deps('win32')), null, bad);
  assert.equal(brainDir({}, { platform: 'win32', homedir: () => '' }), null);
});

test('清掉自己那一筆的資料夾；別的編號、brain 裡其他檔案、brain 旁邊的都不動', async () => {
  const s = setup();
  for (const id of [ID, ID2, ID3, `${ID}-備份`, 'notes']) s.fill(id);
  fs.writeFileSync(s.at('index.json'), '{}');
  fs.writeFileSync(path.join(s.brain, '..', 'settings.json'), '{}');
  const list = s.list([ID, ID2]);
  list.add(ID2, s.ctx());
  await list.sweep(s.ctx());
  assert.deepEqual(fs.readdirSync(s.brain).sort(), [ID2, ID3, `${ID}-備份`, 'index.json', 'notes'].sort());
  assert.equal(fs.readFileSync(s.at(ID2, '子層', '摘要.txt'), 'utf8'), MARK);
  assert.ok(fs.existsSync(path.join(s.brain, '..', 'settings.json')));
  assert.deepEqual(s.pending(), [ID2]);
  assert.deepEqual(s.warns, []);
});

test('翻譯結束後自己那一筆的資料夾也清掉；清不掉不影響翻譯', async () => {
  for (const blocked of [false, true]) {
    const s = setup({ FAKE_AGY_ID: ID });
    s.fill(ID2);
    if (blocked) fs.writeFileSync(s.at(ID), '不是資料夾'); else s.fill(ID);
    const dir = path.join(s.base, 'data');
    const res = await runAiJson({
      dir, config: CONFIG, env: s.ctx().env, log: s.ctx().log, model: 'gemini-helium', prompt: 'x', systemPrompt: '系統提示', timeoutMs: 15000, rateGate: createRateGate(),
    });
    assert.deepEqual(res.data, { cues: [] });
    const pending = () => JSON.parse(fs.readFileSync(path.join(dir, 'agy', 'pending-conversations.json'), 'utf8')).ids;
    for (let i = 0; i < 250 && (blocked ? s.warns.length === 0 : pending().length > 0); i += 1) await new Promise((r) => setTimeout(r, 20));
    await conversationsFor(dir).idle();
    assert.equal(fs.existsSync(s.at(ID)), blocked);
    assert.deepEqual(pending(), blocked ? [ID] : []);
    assert.ok(fs.existsSync(s.at(ID2, 'transcript.md')));
  }
});

test('目標是 junction：不刪、留在清單，連到的內容還在；警告不含編號、路徑、原文', async () => {
  const s = setup();
  junction(s.outside, s.at(ID));
  await s.list([ID]).sweep(s.ctx());
  s.outsideKept();
  assert.ok(fs.lstatSync(s.at(ID)).isSymbolicLink());
  assert.deepEqual(s.pending(), [ID]);
  assert.equal(s.warns.length, 1);
  for (const secret of [ID, root, '使用者', MARK, 'brain']) assert.ok(!s.warns[0].includes(secret), secret);
});

test('brain 本身是 junction：不刪', async () => {
  const s = setup({ brain: false });
  fs.mkdirSync(path.dirname(s.brain), { recursive: true });
  junction(s.outside, s.brain);
  s.fill(ID, s.outside);
  assert.equal(await s.clean(), false);
  assert.equal(fs.readFileSync(path.join(s.outside, ID, 'transcript.md'), 'utf8'), MARK);
  s.outsideKept();
});

test('目標不是資料夾、磁碟上的名稱大小寫不同：不刪', async () => {
  const s = setup();
  fs.writeFileSync(s.at(ID), 'x');
  assert.equal(await s.clean(), false);
  assert.ok(fs.existsSync(s.at(ID)));
  if (!WIN) return;
  s.fill(ID3.toUpperCase());
  assert.equal(await s.clean(ID3), false);
  assert.deepEqual(fs.readdirSync(s.brain).sort(), [ID, ID3.toUpperCase()].sort());
  assert.ok(fs.existsSync(s.at(ID3, 'transcript.md')));
});

test('資料夾裡的 junction：只移除連結，外面的內容還在', async () => {
  const s = setup();
  s.fill(ID);
  s.fill(ID2);
  junction(s.outside, s.at(ID, '連到外面'));
  junction(s.outside, s.at(ID, '子層', '也連到外面'));
  junction(s.at(ID2), s.at(ID, '連到別筆'));
  assert.equal(await s.clean(), true);
  assert.ok(!fs.existsSync(s.at(ID)));
  s.outsideKept();
  assert.deepEqual(fs.readdirSync(s.outside), ['重要.txt']);
  assert.ok(fs.existsSync(s.at(ID2, 'transcript.md')) && fs.existsSync(s.at(ID2, '子層', '摘要.txt')));
});

test('clean 沒成功：不碰資料夾、留在清單', async () => {
  const s = setup({ FAKE_AGY_CLEAN: 'fail' });
  s.fill(ID);
  await s.list([ID]).sweep(s.ctx());
  assert.ok(fs.existsSync(s.at(ID, 'transcript.md')) && fs.existsSync(s.at(ID, '子層', '摘要.txt')));
  assert.deepEqual(s.pending(), [ID]);
  assert.equal(await s.clean(ID, { resolveCommand: () => { throw new Error('沒裝'); } }), false);
  assert.ok(fs.existsSync(s.at(ID, 'transcript.md')));
});

test('編號格式不對：不啟動 agy、不動任何檔案', async () => {
  const s = setup();
  for (const id of [ID, ID3]) s.fill(id);
  const before = fs.readdirSync(s.home, { recursive: true }).sort();
  const bad = ['', '.', '..', `../${ID}`, `..\\brain\\${ID}`, `${ID}/..`, `${ID}\\`, ID3.toUpperCase(), `${ID}x`, `${ID} `, `${ID}\n`, `${ID}.`, `${ID}*`, '*', null, undefined, [ID]];
  for (const id of bad) assert.equal(await cleanConversation(id, s.ctx()), false, String(id));
  await s.list(bad).sweep(s.ctx());
  assert.equal(s.launched(), 0);
  assert.deepEqual(fs.readdirSync(s.home, { recursive: true }).sort(), before);
});

test('資料夾不存在、brain 不存在：當成功，從清單移除', async () => {
  for (const brain of [true, false]) {
    const s = setup({ brain });
    await s.list([ID]).sweep(s.ctx());
    assert.deepEqual(s.pending(), []);
    assert.deepEqual(s.warns, []);
    assert.equal(fs.existsSync(s.brain), brain);
  }
});

test('查不到狀態但不是「不存在」：算沒清掉', async (t) => {
  const s = setup();
  s.fill(ID);
  const real = fs.lstatSync;
  for (const denied of [s.brain, s.at(ID)]) {
    const mock = t.mock.method(fs, 'lstatSync', (p, ...rest) => {
      if (p === denied) throw Object.assign(new Error('x'), { code: 'EACCES' });
      return real(p, ...rest);
    });
    assert.equal(await s.clean(), false);
    assert.ok(mock.mock.calls.some((c) => c.arguments[0] === denied));
    mock.mock.restore();
    assert.ok(fs.existsSync(s.at(ID, 'transcript.md')));
  }
});

test('資料夾被占用：不丟例外、留在清單；下次 agy 回「不存在」時補刪', { skip: !WIN }, async () => {
  const s = setup();
  s.fill(ID);
  s.fill(ID2);
  const holder = spawn(process.execPath, ['-e', "process.stdin.resume(); console.log('ok')"], { cwd: s.at(ID, '子層'), stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true });
  const closed = new Promise((r) => { holder.once('close', r); });
  await new Promise((r) => { holder.stdout.once('data', r); });
  try {
    await s.list([ID]).sweep(s.ctx());
    assert.ok(fs.existsSync(s.at(ID)));
    assert.deepEqual(s.pending(), [ID]);
    assert.equal(s.warns.length, 1);
  } finally {
    holder.stdin.end();
    await closed;
  }
  await createConversationList({ file: s.file }).sweep(s.ctx({}, { FAKE_AGY_CLEAN: 'gone' }));
  assert.ok(!fs.existsSync(s.at(ID)));
  assert.deepEqual(s.pending(), []);
  assert.ok(fs.existsSync(s.at(ID2, 'transcript.md')));
});

test('停止之後不開始刪：agy 剛清完就停，資料夾留著、留在清單，下次補刪', async () => {
  const s = setup();
  s.fill(ID);
  const list = s.list([ID]);
  let stopped = 0;
  const track = { add() {}, delete() { stopped += 1; list.stop(); } };
  await list.sweep(s.ctx({ track }));
  assert.equal(stopped, 1);
  assert.equal(s.launched(), 1);
  assert.ok(fs.existsSync(s.at(ID, 'transcript.md')));
  assert.deepEqual(s.pending(), [ID]);
  await list.sweep(s.ctx({}, { FAKE_AGY_CLEAN: 'gone' }));
  assert.ok(!fs.existsSync(s.at(ID)));
  assert.deepEqual(s.pending(), []);

  s.fill(ID);
  const before = s.launched();
  assert.equal(await s.clean(ID, { signal: AbortSignal.abort() }), false);
  assert.equal(s.launched(), before);
  assert.ok(fs.existsSync(s.at(ID, 'transcript.md')));
});
