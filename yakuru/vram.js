'use strict';
// 顯示卡記憶體（顯存）的估計與目前用量（plans/yakuru-components-memory.md 的 A130／A131、修訂 R6／R7）。
//

const childProcess = require('node:child_process');
const { plamoWanted } = require('./plamo-host');

const MB = 1024 * 1024;
const GPU_QUERY_MS = 5000;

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

function estimateModelVramMb(key, { parallel = 1 } = {}) {
  const m = Object.prototype.hasOwnProperty.call(MODEL_VRAM, key) ? MODEL_VRAM[key] : null;
  if (!m) return null;
  const n = intIn(parallel, 1, 4) ? parallel : 1;
  return Math.ceil(m.weightBytes / MB) + m.overheadMb + (m.perSlotMb ? (n - 1) * m.perSlotMb : 0);
}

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

function publicTable() {
  const models = {};
  for (const [k, m] of Object.entries(MODEL_VRAM)) {
    models[k] = { mb: estimateModelVramMb(k), ...(m.perSlotMb ? { perSlotMb: m.perSlotMb } : {}) };
  }
  return { models };
}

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
