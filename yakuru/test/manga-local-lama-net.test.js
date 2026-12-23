'use strict';
// render/mangalocal/lama_net.py：漫畫本機翻譯擦字模型（LaMa）的網路定義。真 Python、要 torch（只用 CPU）、不用模型檔；
//   本機沒有 venv 或 venv 裡沒有 torch 就跳過（同 manga-local-erase.test.js；IMT_TEST_PYTHON 可指定有 torch 的直譯器）。
//   案例在 test-fixtures/manga_local_lama_net_cases.py（隨機權重），它只印一行 JSON，斷言在這裡做。
//   載入漫畫版權重後和 big-lama.pt 的逐像素比對不在這裡跑：要 repo 外的模型，見 tools/manga-local-check/erase_check.py 的 net。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');

const ir = require('../image-render');

const VENV = process.env.IMT_TEST_PYTHON || ir.defaultInterpreterPath(process.env);
const HAS_VENV = !!VENV && fs.existsSync(VENV);
const SKIP = !HAS_VENV && '本機沒有 venv';
const ROOT = path.join(__dirname, '..');
const CASES = path.join(ROOT, 'test-fixtures', 'manga_local_lama_net_cases.py');
const RENDER = path.join(ROOT, 'render');

let tmp;
let result = null;
test.before(() => { tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'yakuru-manga-lama-net-')); });
test.after(() => { fs.rmSync(tmp, { recursive: true, force: true }); });

function runPy(args, { timeout = 180000 } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(VENV, ['-I', '-B', ...args], { cwd: tmp, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    const out = [];
    const err = [];
    const timer = setTimeout(() => { child.kill(); reject(new Error('python 逾時')); }, timeout);
    child.stdout.on('data', (d) => out.push(d));
    child.stderr.on('data', (d) => err.push(d));
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({ code, stdout: Buffer.concat(out).toString('utf8'), stderr: Buffer.concat(err).toString('utf8') });
    });
  });
}

// 回傳案例；venv 裡沒有 torch 時把這個測試標成跳過、回 null
async function get(t, name) {
  if (!result) {
    const r = await runPy([CASES, RENDER]);
    assert.equal(r.code, 0, r.stderr.slice(-800));
    const lines = r.stdout.split('\n').filter((l) => l.trim() !== '');
    assert.equal(lines.length, 1, '模組匯入與案例都不印東西：stdout 只有案例檔自己印的一行');
    result = JSON.parse(lines[0]);
    assert.equal(result.ok, true);
  }
  if (!result.torch) { t.skip('venv 沒有 torch'); return null; }
  assert.ok(!result.cases.import, `匯入 lama_net：${result.cases.import && result.cases.import.error}`);
  const c = result.cases[name];
  assert.ok(c && !c.error, `案例 ${name}：${c && c.error}`);
  return c;
}

test('匯入 erase.py 不會連帶匯入 lama_net.py 或 torch（網路定義只由 Inpainter 延後匯入）', { skip: SKIP }, async (t) => {
  const c = await get(t, 'lazy');
  if (!c) return;
  assert.deepEqual(c, { torch: false, lamaNet: false });
});

test('網路結構：989 個張量、51,057,179 個數；每個 key 的名字與形狀都和 lama_large_512px.ckpt 的 gen_state_dict 相同（清單的 sha256）', { skip: SKIP }, async (t) => {
  const c = await get(t, 'structure');
  if (!c) return;
  assert.equal(c.keys, 989);
  assert.equal(c.numel, 51057179);
  // 「key 形狀」一行一個、依 key 排序；從權重檔算出來的（key 名稱對不上就載不進去）
  assert.equal(c.sha256, '1022d1ac9b2da601e9c5004dd4029ce89f5f4567b387a50f6541296cace205ee');
});

test('載入權重：全部張量載進去、整個網路是 eval；少一個、多一個、形狀不同都丟 RuntimeError（strict）', { skip: SKIP }, async (t) => {
  const c = await get(t, 'load');
  if (!c) return;
  assert.equal(c.training, false);
  assert.equal(c.loadedAll, true);
  for (const k of ['missing', 'extra', 'shape']) assert.equal(c[k], 'RuntimeError', k);
});

test('小尺寸輸出：形狀同輸入、值在 0–1；遮罩外等於原圖、洞內是生成器的輸出；洞裡原本的內容不影響結果；輸入不被改', { skip: SKIP }, async (t) => {
  const c = await get(t, 'forward');
  if (!c) return;
  assert.deepEqual(c.shape, [1, 3, 64, 48]);
  assert.equal(c.dtype, 'torch.float32');
  assert.equal(c.outsideSame, true);
  assert.equal(c.holeIsPred, true);
  assert.equal(c.holeChanged, true);
  assert.equal(c.holeIgnored, true);
  assert.equal(c.inputKept, true);
  assert.ok(c.min >= 0 && c.max <= 1, `${c.min}～${c.max}`);
});
