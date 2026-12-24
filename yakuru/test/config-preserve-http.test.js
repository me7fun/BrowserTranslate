'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { createServer } = require('../server');
const { fastKill } = require('../test-fixtures/process-check');

let root;
test.before(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'yakuru-config-preserve-')); });
test.after(() => { fs.rmSync(root, { recursive: true, force: true }); });

test('PUT /api/settings 改別的鍵：檔案上不合的原值（網站清單、關掉的開關）照留；記憶體用替代值、log 記一筆', async (t) => {
  const dir = fs.mkdtempSync(path.join(root, 's-'));
  const configPath = path.join(dir, 'config.json');
  const token = 'a'.repeat(64);
  fs.writeFileSync(configPath, JSON.stringify({
    token, claude: { command: process.execPath, argsPrefix: [path.join(__dirname, '..', 'test-fixtures', 'fake-claude.js')] },
    general: { disabledSites: ['bank.example', ''] }, image: { enabled: 'false' },
  }));
  const logs = [];
  const srv = await createServer({
    configPath, cacheDir: path.join(dir, 'cache'), port: 0, claudeCwd: path.join(dir, 'cwd'), killTree: fastKill,
    log: { info: (m) => logs.push(String(m)), warn: (m) => logs.push(String(m)) },
    livePlamoAvailability: () => ({ serverPath: '', modelPath: '', serverFound: false, modelFound: false }),
    warmPool: { disabled: true },
  });
  t.after(() => srv.close());
  assert.deepEqual(srv.store.get().general.disabledSites, ['bank.example']);
  assert.equal(srv.store.get().image.enabled, false, '關掉的開關寫錯型別 → 保守值（關）');
  assert.ok(logs.some((l) => /image\.enabled/.test(l) && /保守值/.test(l)), logs.join('\n'));
  assert.ok(!logs.some((l) => l.includes(token)));
  const res = await fetch(`${srv.url}/api/settings`, {
    method: 'PUT', headers: { 'X-Token': token, 'Content-Type': 'application/json' }, body: JSON.stringify({ general: { theme: 'dark' } }),
  });
  assert.equal(res.status, 200);
  const disk = JSON.parse(fs.readFileSync(configPath, 'utf8'));
  assert.deepEqual(disk.general.disabledSites, ['bank.example', '']);
  assert.equal(disk.image.enabled, 'false');
  assert.equal(disk.general.theme, 'dark');
});
