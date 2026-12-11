'use strict';
// vram.js：顯示卡記憶體的估計表、目前設定的合計估計、nvidia-smi 用量查詢（按需、固定參數、不經 shell、逾時）。
const test = require('node:test');
const assert = require('node:assert/strict');

const vram = require('../vram');
const { estimateModelVramMb, estimateSelectionVramMb, publicTable, parseNvidiaSmiUsage, queryGpuUsage, MODEL_VRAM } = vram;
const { defaultConfig, deepMerge, WHISPER_MODELS } = require('../config');
const { PLAMO_MODEL_FILES } = require('../live-plamo');
const manifest = require('../components-manifest.json');

test('估計表：每個模型＝權重檔大小（進位成 MB）＋額外用量；數字和設定頁既有文字一致（turbo 約 2.6 GB、2B 約 2 GB、8B 約 5.4 GB、Haas 0.78 GiB）', () => {
  assert.equal(estimateModelVramMb('whisper:large-v3-turbo'), 2643);
  assert.equal(estimateModelVramMb('whisper:large-v3'), 4045);
  assert.equal(estimateModelVramMb('whisper:medium'), 2158);
  assert.equal(estimateModelVramMb('whisper:small'), 962);
  assert.equal(estimateModelVramMb('plamo:2b'), 2024);
  assert.equal(estimateModelVramMb('plamo:8b'), 5536);
  assert.equal(estimateModelVramMb('plamo:31b'), 20123);
  assert.equal(estimateModelVramMb('haas:ja'), 799);
  assert.equal(estimateModelVramMb('nope'), null);
  assert.equal(estimateModelVramMb('__proto__'), null);
});

test('估計表涵蓋每個 Whisper 大小與 PLaMo 大小；PLaMo／Haas 的權重大小和元件清單的檔案大小相同', () => {
  for (const m of WHISPER_MODELS) assert.ok(MODEL_VRAM[`whisper:${m}`], m);
  for (const size of Object.keys(PLAMO_MODEL_FILES)) {
    assert.ok(MODEL_VRAM[`plamo:${size}`], size);
    const entry = manifest.components[`plamo-${size}`];
    assert.equal(MODEL_VRAM[`plamo:${size}`].weightBytes, entry.files[0].size, size);
  }
  const haasGguf = manifest.components['haas-ja'].files.find((f) => /\.gguf$/.test(f.name));
  assert.equal(MODEL_VRAM['haas:ja'].weightBytes, haasGguf.size);
});

test('PLaMo 同時翻幾段（parallel 1–4）每多一格加 perSlotMb；範圍外當 1', () => {
  assert.equal(estimateModelVramMb('plamo:8b', { parallel: 1 }), 5536);
  assert.equal(estimateModelVramMb('plamo:8b', { parallel: 3 }), 5536 + 2 * 250);
  assert.equal(estimateModelVramMb('plamo:31b', { parallel: 4 }), 20123 + 3 * 600);
  for (const bad of [0, 5, 1.5, '2', null]) assert.equal(estimateModelVramMb('plamo:2b', { parallel: bad }), 2024, String(bad));
  assert.equal(estimateModelVramMb('whisper:small', { parallel: 4 }), 962, 'Whisper 沒有格數');
});

test('目前設定的合計：預設＝直播字幕開著、Whisper turbo；選了 PLaMo（任一功能）加上 PLaMo（大小＋格數）；Haas 取代 Whisper；使用者自己開的 Haas 不算', () => {
  const cfg = (patch) => deepMerge(defaultConfig(), patch);
  assert.deepEqual(estimateSelectionVramMb(defaultConfig()), { totalMb: 2643, items: [{ key: 'whisper:large-v3-turbo', mb: 2643 }], isEstimate: true });
  assert.deepEqual(estimateSelectionVramMb(cfg({ live: { enabled: false } })).totalMb, 0);
  const pl = estimateSelectionVramMb(cfg({ models: { webpage: 'plamo' }, plamo: { size: '31b', parallel: 2 } }));
  assert.deepEqual(pl.items, [{ key: 'plamo:31b', mb: 20723 }, { key: 'whisper:large-v3-turbo', mb: 2643 }]);
  assert.equal(pl.totalMb, 20723 + 2643);
  assert.deepEqual(estimateSelectionVramMb(cfg({ live: { asrEngine: 'haas' } })).items, [{ key: 'haas:ja', mb: 799 }]);
  assert.deepEqual(estimateSelectionVramMb(cfg({ live: { asrEngine: 'haas' } }), { haasExternal: true }).items, []);
  assert.deepEqual(estimateSelectionVramMb(cfg({ live: { whisperModel: 'small', engine: 'plamo' }, plamo: { size: '2b', parallel: 1 } })).items,
    [{ key: 'plamo:2b', mb: 2024 }, { key: 'whisper:small', mb: 962 }], '直播字幕的翻譯引擎選 PLaMo 也算');
  assert.deepEqual(estimateSelectionVramMb(null), { totalMb: 0, items: [], isEstimate: true });
});

test('publicTable（給設定頁的 meta.vram）：每個模型的基本估計，PLaMo 另附每格增量；可以 JSON 序列化', () => {
  const t = publicTable();
  assert.deepEqual(Object.keys(t.models).sort(), Object.keys(MODEL_VRAM).sort());
  assert.deepEqual(t.models['plamo:8b'], { mb: 5536, perSlotMb: 250 });
  assert.deepEqual(t.models['haas:ja'], { mb: 799 });
  assert.deepEqual(JSON.parse(JSON.stringify(t)), t);
});

test('parseNvidiaSmiUsage：讀第一張看得懂的卡（名稱可含逗號）；看不懂 → null', () => {
  assert.deepEqual(parseNvidiaSmiUsage('NVIDIA GeForce RTX 4070, 12282, 1534\r\n'), { name: 'NVIDIA GeForce RTX 4070', totalMb: 12282, usedMb: 1534 });
  assert.deepEqual(parseNvidiaSmiUsage('\nweird, name, 8192, 0\nsecond, 4096, 1\n'), { name: 'weird, name', totalMb: 8192, usedMb: 0 });
  assert.deepEqual(parseNvidiaSmiUsage('bad line\nGPU, [N/A], 3\nOK GPU, 4096, 100\n'), { name: 'OK GPU', totalMb: 4096, usedMb: 100 });
  for (const junk of ['', 'No devices were found', ', 100, 5', 'x, 0, 0', 'x, 100, -1', null, undefined, 5]) assert.equal(parseNvidiaSmiUsage(junk), null, String(junk));
});

test('queryGpuUsage：固定參數的 nvidia-smi、不經 shell、有逾時；成功 → available；找不到／看不懂 → GPU_UNAVAILABLE；逾時 → GPU_TIMEOUT；丟例外也不外漏', async () => {
  const calls = [];
  const ok = await queryGpuUsage({ execFile: (file, args, opts, cb) => { calls.push({ file, args, opts }); cb(null, 'RTX, 8192, 2048\n'); }, timeoutMs: 1234 });
  assert.deepEqual(ok, { available: true, name: 'RTX', totalMb: 8192, usedMb: 2048, errorCode: null });
  assert.equal(calls[0].file, 'nvidia-smi');
  assert.deepEqual(calls[0].args, ['--query-gpu=name,memory.total,memory.used', '--format=csv,noheader,nounits']);
  assert.equal(calls[0].opts.shell, false);
  assert.equal(calls[0].opts.timeout, 1234);
  const none = { available: false, name: null, totalMb: null, usedMb: null };
  assert.deepEqual(await queryGpuUsage({ execFile: (f, a, o, cb) => cb(Object.assign(new Error('x'), { code: 'ENOENT' })) }), { ...none, errorCode: 'GPU_UNAVAILABLE' });
  assert.deepEqual(await queryGpuUsage({ execFile: (f, a, o, cb) => cb(Object.assign(new Error('t'), { killed: true, signal: 'SIGTERM' })) }), { ...none, errorCode: 'GPU_TIMEOUT' });
  assert.deepEqual(await queryGpuUsage({ execFile: (f, a, o, cb) => cb(null, 'garbage') }), { ...none, errorCode: 'GPU_UNAVAILABLE' });
  assert.deepEqual(await queryGpuUsage({ execFile: () => { throw new Error('boom'); } }), { ...none, errorCode: 'GPU_UNAVAILABLE' });
  assert.equal(vram.GPU_QUERY_MS, 5000);
});
