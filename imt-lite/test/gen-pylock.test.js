'use strict';
// tools/gen-pylock.js（開發用的鎖定檔產生器，plans/imt-lite-dist-stage2.md 2c）：只測挑 wheel 與輸出格式，不連 PyPI。
const test = require('node:test');
const assert = require('node:assert/strict');

const G = require('../tools/gen-pylock');
const { parseRequirements } = require('../components');

const h = (c) => c.repeat(64);
const wheel = (filename, sha, size = 100, extra = {}) => ({ filename, packagetype: 'bdist_wheel', digests: { sha256: sha }, size, ...extra });

test('挑 wheel：CPython 3.13／Windows x64 裝得起來的才收（cp313、abi3、py3-none、any）；Linux／macOS／自由執行緒版／別的 Python 版本不收', () => {
  const ok = ['x-1-cp313-cp313-win_amd64.whl', 'x-1-cp39-abi3-win_amd64.whl', 'x-1-py3-none-win_amd64.whl', 'x-1-py3-none-any.whl',
    'x-1-py2.py3-none-any.whl', 'x-1-cp313-none-win_amd64.whl', 'x-1-py313-none-any.whl', 'x-1-1build-cp313-cp313-win_amd64.whl',
    'x-1-cp313-cp313-win32.win_amd64.whl'];
  for (const f of ok) assert.notEqual(G.wheelRank(f), null, f);
  const no = ['x-1-cp313-cp313t-win_amd64.whl', 'x-1-cp312-cp312-win_amd64.whl', 'x-1-cp313-cp313-manylinux_2_17_x86_64.whl',
    'x-1-cp313-cp313-macosx_11_0_arm64.whl', 'x-1-cp313-cp313-win_arm64.whl', 'x-1-cp314-abi3-win_amd64.whl', 'x-1-py2-none-any.whl',
    'x-1-py314-none-any.whl', 'x-1.tar.gz', 'x-1-cp313-win_amd64.whl'];
  for (const f of no) assert.equal(G.wheelRank(f), null, f);
  // 優先度仿 pip：平台專屬優先於 any；cp313 優先於 abi3，abi3 裡版本越新越優先
  assert.ok(G.wheelRank('x-1-cp313-cp313-win_amd64.whl') < G.wheelRank('x-1-cp312-abi3-win_amd64.whl'));
  assert.ok(G.wheelRank('x-1-cp312-abi3-win_amd64.whl') < G.wheelRank('x-1-cp38-abi3-win_amd64.whl'));
  assert.ok(G.wheelRank('x-1-cp38-abi3-win_amd64.whl') < G.wheelRank('x-1-py3-none-win_amd64.whl'));
  assert.ok(G.wheelRank('x-1-py3-none-win_amd64.whl') < G.wheelRank('x-1-py3-none-any.whl'));
});

test('selectWheels：裝得起來的全部留下（依優先度排序，第一個是 pip 會挑的）；sdist、別的套件名、壞雜湊略過；一個都沒有 → 丟錯（不默默跳過）', () => {
  const meta = {
    urls: [
      wheel('protobuf-7-py3-none-any.whl', h('b'), 50),
      wheel('protobuf-7-cp310-abi3-win_amd64.whl', h('a'), 40),
      wheel('protobuf-7-cp310-abi3-manylinux_2_28_x86_64.whl', h('c')),
      { filename: 'protobuf-7.tar.gz', packagetype: 'sdist', digests: { sha256: h('d') }, size: 1 },
      wheel('other-7-py3-none-any.whl', h('e')),
      wheel('protobuf-7-cp313-cp313-win_amd64.whl', 'not-a-hash'),
    ],
  };
  const w = G.selectWheels('protobuf', '7', meta);
  assert.deepEqual(w.map((x) => x.filename), ['protobuf-7-cp310-abi3-win_amd64.whl', 'protobuf-7-py3-none-any.whl']);
  assert.equal(w[0].size, 40);
  assert.throws(() => G.selectWheels('nvidia-cublas-cu12', '13.0', { urls: [wheel('nvidia_cublas_cu12-13.0-py3-none-manylinux_2_27_x86_64.whl', h('f'))] }), /nvidia-cublas-cu12==13\.0/);
  assert.throws(() => G.selectWheels('x', '1', {}), /x==1/);
  // 套件名照 pip 正規化比（PyPI 檔名用底線）
  assert.equal(G.selectWheels('typing-extensions', '4', { urls: [wheel('typing_extensions-4-py3-none-any.whl', h('1'))] }).length, 1);
});

test('render：components.js 的 parseRequirements 收得下；依名稱排序、多個雜湊用續行、註解記 wheel 與大小、下載合計＝每個套件優先度最高的那個 wheel；重跑結果相同', () => {
  const entries = [
    { name: 'pillow', version: '13.0.0', wheels: [{ filename: 'pillow-13.0.0-cp313-cp313-win_amd64.whl', sha256: h('1'), size: 700 }] },
    { name: 'numpy', version: '2.5.5', wheels: [{ filename: 'numpy-2.5.5-cp313-cp313-win_amd64.whl', sha256: h('2'), size: 300 }] },
    { name: 'protobuf', version: '7.36.2', wheels: [
      { filename: 'protobuf-7.36.2-cp310-abi3-win_amd64.whl', sha256: h('3'), size: 40 },
      { filename: 'protobuf-7.36.2-py3-none-any.whl', sha256: h('4'), size: 50 },
    ] },
  ];
  const text = G.render(entries);
  assert.equal(G.render([...entries].reverse()), text, '輸入順序不影響輸出');
  const r = parseRequirements(text);
  assert.equal(r.ok, true, r.error);
  assert.deepEqual(r.packages, [{ name: 'numpy', version: '2.5.5' }, { name: 'pillow', version: '13.0.0' }, { name: 'protobuf', version: '7.36.2' }]);
  assert.equal(G.declaredTotal(text), 1040);
  assert.match(text, /protobuf==7\.36\.2 \\\n {4}--hash=sha256:3{64} \\\n {4}--hash=sha256:4{64}\n/);
  assert.match(text, /# numpy 2\.5\.5：numpy-2\.5\.5-cp313-cp313-win_amd64\.whl（300 bytes）/);
  assert.ok(!/;|\r/.test(text), '沒有環境標記、用 LF');
  assert.ok(text.endsWith('\n'));
});

test('版本清單：兩份鎖定檔共用的套件只寫一次（同一個版本）；圖片只有 numpy／opencv／pillow；語音辨識含 faster-whisper 與 CUDA 執行庫、不含圖片套件', () => {
  assert.deepEqual(G.SETS['requirements-image.txt'], ['numpy', 'opencv-python-headless', 'pillow']);
  const asr = G.SETS['requirements-asr.txt'];
  for (const n of ['numpy', 'faster-whisper', 'nvidia-cublas-cu12', 'nvidia-cudnn-cu12', 'nvidia-cuda-nvrtc-cu12']) assert.ok(asr.includes(n), n);
  assert.ok(!asr.includes('pillow') && !asr.includes('opencv-python-headless'));
  for (const names of Object.values(G.SETS)) for (const n of names) assert.equal(typeof G.PINS[n], 'string', n);
});
