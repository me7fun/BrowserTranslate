'use strict';
// 開發用（不在伺服器執行）：產生可選元件的 pip 鎖定檔 components/requirements-image.txt、requirements-asr.txt
// （plans/imt-lite-dist-stage2.md 第 3 包「2c」）。
//
// - 輸入是下面寫死的 PINS（套件名＝版本）與 SETS（每份鎖定檔有哪些套件）。版本以實際驗過的 whisper-venv 為準
//   （`whisper-venv\Scripts\python.exe -I -m pip freeze`）；兩份檔共用的套件只在 PINS 寫一次，所以版本一定相同
//   （components.js 的清單驗證也會擋「同一套件不同版本」）。
// - 每個套件向 https://pypi.org/pypi/<名稱>/<版本>/json 取中繼資料（不下載套件本身），挑出 CPython 3.13／Windows x64
//   裝得起來的 wheel（cp313-cp313、cp3x-abi3、py3-none、cp313-none；平台 win_amd64 或 any），把它們的 SHA-256 全部寫上
//   （pip 會挑其中優先度最高的一個，寫全部才不會因為挑法不同而對不上雜湊）。一個都沒有 → 報錯結束，不默默跳過。
// - 輸出格式＝components.js 的 parseRequirements 收得下的寫法：「名稱==版本 --hash=sha256:…」（可用 \ 續行），不寫環境標記。
//   註解行記 wheel 檔名與大小（取優先度最高的那個）、整份的下載合計；依名稱排序，沒有時間戳，重跑結果相同。
//
// 用法（在 imt-lite 資料夾）：
//   node tools/gen-pylock.js          重新產生兩份檔
//   node tools/gen-pylock.js --check  只比對：產生的內容和現有檔不同就以結束碼 1 結束（不寫檔）

const fs = require('node:fs');
const path = require('node:path');

const PINS = Object.freeze({
  // 圖片翻譯的譯圖（render/ 只 import numpy、cv2、PIL）
  numpy: '2.5.5',
  'opencv-python-headless': '5.1.0.95',
  pillow: '13.0.0',
  // 語音辨識：faster-whisper 與它的整個相依閉包（照 pip show 的 Requires 一路往下）
  'faster-whisper': '1.2.1',
  av: '19.0.2',
  ctranslate2: '4.9.2',
  onnxruntime: '1.32.0',
  tokenizers: '0.23.3',
  tqdm: '4.70.1',
  colorama: '0.4.6',
  'huggingface-hub': '2.6.0',
  click: '8.5.1',
  filelock: '4.3.3',
  fsspec: '2026.9.0',
  'hf-xet': '1.8.2',
  httpx2: '2.18.1',
  httpcore2: '2.18.1',
  anyio: '4.16.0',
  h11: '0.16.0',
  idna: '3.21',
  truststore: '0.10.5',
  packaging: '26.4',
  pyyaml: '6.0.4',
  'typing-extensions': '4.16.0',
  flatbuffers: '25.12.19',
  protobuf: '7.36.2',
  // CUDA 執行庫（whisper_worker.py 的 register_cuda_dlls 從 site-packages\nvidia\*\bin 載入）
  'nvidia-cublas-cu12': '12.9.2.10',
  'nvidia-cuda-nvrtc-cu12': '12.9.86',
  'nvidia-cudnn-cu12': '9.29.0.40',
});

const IMAGE = ['numpy', 'opencv-python-headless', 'pillow'];
const SETS = Object.freeze({
  'requirements-image.txt': IMAGE,
  'requirements-asr.txt': Object.keys(PINS).filter((n) => !IMAGE.includes(n) || n === 'numpy'),
});

const OUT_DIR = path.join(__dirname, '..', 'components');
const normName = (n) => String(n).toLowerCase().replace(/[-_.]+/g, '-');
const PY_MINOR = 13;

// wheel 檔名 → { python: [...], abi: [...], platform: [...] }（標記可用 . 合併多個）；不是 wheel 回 null
function wheelTags(filename) {
  if (typeof filename !== 'string' || !filename.endsWith('.whl')) return null;
  const parts = filename.slice(0, -4).split('-');
  if (parts.length !== 5 && parts.length !== 6) return null;
  const [py, abi, plat] = parts.slice(-3);
  return { name: parts[0], version: parts[1], python: py.split('.'), abi: abi.split('.'), platform: plat.split('.') };
}

// 單一 (python, abi, platform) 組合在 CPython 3.13／win_amd64 上的優先度（越小越優先，仿 pip 的順序）；裝不起來回 null
function tagRank(py, abi, plat) {
  const platRank = plat === 'win_amd64' ? 0 : plat === 'any' ? 1 : null;
  if (platRank === null) return null;
  let r = null;
  const cp = /^cp3(\d+)$/.exec(py);
  const pyN = /^py3(\d*)$/.exec(py);
  if (abi === `cp3${PY_MINOR}` && py === `cp3${PY_MINOR}`) r = 0;
  else if (abi === 'abi3' && cp && Number(cp[1]) >= 2 && Number(cp[1]) <= PY_MINOR) r = 1 + (PY_MINOR - Number(cp[1])) / 100;
  else if (abi === 'none' && py === `cp3${PY_MINOR}`) r = 2;
  else if (abi === 'none' && pyN && (pyN[1] === '' || Number(pyN[1]) <= PY_MINOR)) r = pyN[1] === '' ? 4 : 3 + (PY_MINOR - Number(pyN[1])) / 100;
  if (r === null) return null;
  return platRank * 10 + r;
}

function wheelRank(filename) {
  const t = wheelTags(filename);
  if (!t) return null;
  let best = null;
  for (const py of t.python) for (const abi of t.abi) for (const plat of t.platform) {
    const r = tagRank(py, abi, plat);
    if (r !== null && (best === null || r < best)) best = r;
  }
  return best;
}

// PyPI 的 /pypi/<名稱>/<版本>/json → 裝得起來的 wheel（依優先度排序）；一個都沒有丟錯
function selectWheels(name, version, meta) {
  const urls = meta && Array.isArray(meta.urls) ? meta.urls : [];
  const got = [];
  for (const u of urls) {
    if (!u || u.packagetype !== 'bdist_wheel') continue;
    const t = wheelTags(u.filename);
    if (!t || normName(t.name) !== normName(name)) continue;
    const rank = wheelRank(u.filename);
    const sha = u.digests && u.digests.sha256;
    if (rank === null || typeof sha !== 'string' || !/^[0-9a-f]{64}$/.test(sha)) continue;
    got.push({ filename: u.filename, sha256: sha, size: Number(u.size) || 0, rank, yanked: u.yanked === true });
  }
  if (!got.length) throw new Error(`${name}==${version}：PyPI 上沒有 CPython 3.13／Windows x64 裝得起來的 wheel`);
  got.sort((a, b) => a.rank - b.rank || (a.filename < b.filename ? -1 : 1));
  return got;
}

// 一份鎖定檔的文字。entries：[{ name, version, wheels }]
function render(entries) {
  const sorted = [...entries].sort((a, b) => (normName(a.name) < normName(b.name) ? -1 : normName(a.name) > normName(b.name) ? 1 : 0));
  const total = sorted.reduce((s, e) => s + e.wheels[0].size, 0);
  const lines = [
    '# 由 tools/gen-pylock.js 產生，不要手改（改那個檔裡的版本清單後重跑）。',
    '# 目標環境：CPython 3.13、Windows x64。安裝方式見 components.js（pip download --require-hashes --only-binary=:all: --no-deps）。',
    `# 下載合計：${total} bytes`,
  ];
  for (const e of sorted) {
    const w = e.wheels[0];
    lines.push(`# ${e.name} ${e.version}：${w.filename}（${w.size} bytes）`);
    const hashes = [...new Set(e.wheels.map((x) => x.sha256))];
    lines.push(`${e.name}==${e.version} \\`);
    hashes.forEach((h, i) => lines.push(`    --hash=sha256:${h}${i < hashes.length - 1 ? ' \\' : ''}`));
  }
  return `${lines.join('\n')}\n`;
}

// 鎖定檔裡的「下載合計」註解（測試拿來和清單的 downloadSize 比對）
function declaredTotal(text) {
  const m = /^# 下載合計：(\d+) bytes$/m.exec(String(text));
  return m ? Number(m[1]) : null;
}

async function fetchMeta(name, version) {
  const url = `https://pypi.org/pypi/${encodeURIComponent(name)}/${encodeURIComponent(version)}/json`;
  const res = await fetch(url, { headers: { 'User-Agent': 'imt-lite-gen-pylock', Accept: 'application/json' }, signal: AbortSignal.timeout(30000) });
  if (!res.ok) throw new Error(`${name}==${version}：PyPI 回 ${res.status}`);
  return res.json();
}

async function main(argv) {
  const check = argv.includes('--check');
  const wheels = {};
  for (const [name, version] of Object.entries(PINS)) {
    const w = selectWheels(name, version, await fetchMeta(name, version));
    if (w.some((x) => x.yanked)) console.warn(`警告：${name}==${version} 有被撤回（yanked）的 wheel`);
    wheels[name] = w;
  }
  let differ = false;
  for (const [file, names] of Object.entries(SETS)) {
    const text = render(names.map((n) => ({ name: n, version: PINS[n], wheels: wheels[n] })));
    const dest = path.join(OUT_DIR, file);
    let old = null;
    try { old = fs.readFileSync(dest, 'utf8'); } catch { old = null; }
    if (check) {
      if (old !== text) { differ = true; console.log(`${file}：和 PyPI 現況產生的內容不同`); } else console.log(`${file}：相同`);
    } else {
      fs.mkdirSync(OUT_DIR, { recursive: true });
      fs.writeFileSync(dest, text);
      console.log(`${file}：${names.length} 個套件，下載合計 ${declaredTotal(text)} bytes`);
    }
  }
  return differ ? 1 : 0;
}

if (require.main === module) {
  main(process.argv.slice(2)).then((code) => { process.exitCode = code; }, (e) => {
    console.error(e && e.message ? e.message : e);
    process.exitCode = 1;
  });
}

module.exports = { PINS, SETS, wheelTags, wheelRank, selectWheels, render, declaredTotal };
