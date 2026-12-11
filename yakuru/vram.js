'use strict';
// 顯示卡記憶體（顯存）的估計與目前用量（plans/yakuru-components-memory.md 的 A130／A131、修訂 R6／R7）。
//
// - 估計表只在這裡一份：設定頁從 GET /api/settings 的 meta.vram 讀（publicTable()），自己不抄常數。數字都是「估計」：
//   權重檔大小（無條件進位成 MB）＋執行時的額外用量（推論緩衝、KV cache、CUDA／Vulkan 的基本開銷）。
//   - Whisper（faster-whisper，CTranslate2 float16）：各大小的 model.bin 大小＋額外用量。large-v3-turbo 合計約 2.6 GB（和設定頁
//     「預設模型約 2.6 GB」一致）。
//   - PLaMo（llama-server，-ngl 99 全部放顯示卡）：GGUF 大小＋基本額外用量；同時翻幾段（plamo.parallel＝-np）每多一格多一份
//     KV cache（live-plamo.js 的 -c SLOT_CTX*np）→ perSlotMb。2B 約 2 GB、8B 約 5.4 GB（和設定頁既有文字一致）、31B 約 20 GB。
//   - Haas-ja（speech.cpp，Q8_0）：官方表 0.78 GiB（RTX 2080 實測）＝799 MB。
// - estimateSelectionVramMb(settings, { haasExternal })：目前設定會讓伺服器放上顯示卡的模型合計。納入條件重用既有規則：
//   PLaMo＝plamo-host.js 的 plamoWanted(config) 非空（大小＝plamo.size、格數＝plamo.parallel）；Whisper＝直播字幕開著、辨識引擎是
//   whisper；Haas＝直播字幕開著、辨識引擎是 haas，而且不是使用者自己開的服務（haasExternal：那不歸我們管，只算進實際用量）。
// - queryGpuUsage()：按需執行一次 nvidia-smi（固定參數、execFile、不經 shell、逾時 5 秒），讀總量與「整張顯示卡目前已用」
//   （含遊戲、瀏覽器等其他程式）。不快取、不輪詢；失敗分類成 GPU_UNAVAILABLE（找不到 nvidia-smi、沒有卡、看不懂輸出）／
//   GPU_TIMEOUT（逾時）。永不丟例外。components.js 的 defaultExecGpu（元件掃描用）不動。

const childProcess = require('node:child_process');
const { plamoWanted } = require('./plamo-host');

const MB = 1024 * 1024;
const GPU_QUERY_MS = 5000;

// key → { weightBytes, overheadMb, perSlotMb? }
const MODEL_VRAM = Object.freeze({
  'whisper:large-v3-turbo': Object.freeze({ weightBytes: 1617884929, overheadMb: 1100 }),
  'whisper:large-v3': Object.freeze({ weightBytes: 3087284237, overheadMb: 1100 }),
  'whisper:medium': Object.freeze({ weightBytes: 1527906378, overheadMb: 700 }),
  'whisper:small': Object.freeze({ weightBytes: 483546902, overheadMb: 500 }),
  'plamo:2b': Object.freeze({ weightBytes: 1807203040, overheadMb: 300, perSlotMb: 100 }),
  'plamo:8b': Object.freeze({ weightBytes: 5280445728, overheadMb: 500, perSlotMb: 250 }),
  'plamo:31b': Object.freeze({ weightBytes: 19526593952, overheadMb: 1500, perSlotMb: 600 }),
  'haas:ja': Object.freeze({ weightBytes: 656381472, overheadMb: 173 }),
});

const intIn = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;

// 一個模型的估計（MB）。PLaMo 的 parallel（1–4）每多一格加 perSlotMb；不認得的 key → null
function estimateModelVramMb(key, { parallel = 1 } = {}) {
  const m = Object.prototype.hasOwnProperty.call(MODEL_VRAM, key) ? MODEL_VRAM[key] : null;
  if (!m) return null;
  const n = intIn(parallel, 1, 4) ? parallel : 1;
  return Math.ceil(m.weightBytes / MB) + m.overheadMb + (m.perSlotMb ? (n - 1) * m.perSlotMb : 0);
}

// 目前設定會放上顯示卡的模型：{ totalMb, items: [{ key, mb }], isEstimate: true }
function estimateSelectionVramMb(settings, { haasExternal = false } = {}) {
  const s = settings && typeof settings === 'object' ? settings : {};
  const items = [];
  const add = (key, opts) => { const mb = estimateModelVramMb(key, opts); if (mb !== null) items.push({ key, mb }); };
  if (plamoWanted(s).size) {
    const pl = s.plamo && typeof s.plamo === 'object' ? s.plamo : {};
    add(`plamo:${typeof pl.size === 'string' ? pl.size : '2b'}`, { parallel: pl.parallel });
  }
  const lv = s.live && typeof s.live === 'object' ? s.live : {};
  if (lv.enabled === true) {
    if (lv.asrEngine === 'haas') { if (!haasExternal) add('haas:ja'); }
    else add(`whisper:${lv.whisperModel}`);
  }
  return { totalMb: items.reduce((a, x) => a + x.mb, 0), items, isEstimate: true };
}

// 給設定頁的表（meta.vram）：各模型的基本估計（parallel 1）與 PLaMo 每多一格的增量
function publicTable() {
  const models = {};
  for (const [k, m] of Object.entries(MODEL_VRAM)) {
    models[k] = { mb: estimateModelVramMb(k), ...(m.perSlotMb ? { perSlotMb: m.perSlotMb } : {}) };
  }
  return { models };
}

// nvidia-smi --query-gpu=name,memory.total,memory.used --format=csv,noheader,nounits 的輸出 → 第一張卡 { name, totalMb, usedMb }；
// 看不懂 → null
function parseNvidiaSmiUsage(stdout) {
  if (typeof stdout !== 'string') return null;
  for (const raw of stdout.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const parts = line.split(',').map((x) => x.trim());
    if (parts.length < 3) continue;
    const usedMb = Number(parts.pop());
    const totalMb = Number(parts.pop());
    const name = parts.join(', ').trim().slice(0, 80);
    if (!name || !Number.isFinite(totalMb) || !Number.isFinite(usedMb) || totalMb <= 0 || usedMb < 0) continue;
    return { name, totalMb: Math.round(totalMb), usedMb: Math.round(usedMb) };
  }
  return null;
}

function defaultExecFile(file, args, opts, cb) {
  return childProcess.execFile(file, args, opts, cb);
}

// 按需查一次：{ available, name, totalMb, usedMb, errorCode }（errorCode：null｜GPU_UNAVAILABLE｜GPU_TIMEOUT）
function queryGpuUsage({ execFile = defaultExecFile, timeoutMs = GPU_QUERY_MS } = {}) {
  const none = (errorCode) => ({ available: false, name: null, totalMb: null, usedMb: null, errorCode });
  return new Promise((resolve) => {
    try {
      execFile('nvidia-smi', ['--query-gpu=name,memory.total,memory.used', '--format=csv,noheader,nounits'],
        { windowsHide: true, timeout: timeoutMs, maxBuffer: 64 * 1024, shell: false }, (err, stdout) => {
          if (err) {
            const timedOut = err.killed === true || err.code === 'ETIMEDOUT' || err.signal === 'SIGTERM';
            resolve(none(timedOut ? 'GPU_TIMEOUT' : 'GPU_UNAVAILABLE'));
            return;
          }
          const g = parseNvidiaSmiUsage(String(stdout));
          resolve(g ? { available: true, ...g, errorCode: null } : none('GPU_UNAVAILABLE'));
        });
    } catch {
      resolve(none('GPU_UNAVAILABLE'));
    }
  });
}

module.exports = {
  MODEL_VRAM,
  GPU_QUERY_MS,
  estimateModelVramMb,
  estimateSelectionVramMb,
  publicTable,
  parseNvidiaSmiUsage,
  queryGpuUsage,
};
