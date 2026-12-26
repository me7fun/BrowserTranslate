'use strict';
// 計畫：plans/imt-lite-live-haas.md。
// 從設定頁「環境」裝了 Haas-ja 元件時，伺服器自己開 speech serve（haas-host.js，plans/yakuru-components-memory.md）；沒裝時是使用者自己開的服務。
// - 只收 http://；主機只收字面的 127.0.0.1、[::1]、localhost；一定要寫埠（1–65535、不可有前導 0、不可等於伺服器自己的埠）。

const http = require('node:http');

const HAAS_URL_RE = /^http:\/\/(127\.0\.0\.1|\[::1\]|localhost):([1-9][0-9]{0,4})\/?$/;
const HAAS_MODEL_RE = /^[A-Za-z0-9._-]{1,64}$/;
const DEFAULT_HAAS_URL = 'http://127.0.0.1:8080';
const DEFAULT_HAAS_MODEL = 'Haas-ja-v1.0';
const PROBE_TTL_MS = 5000;
const PROBE_MAX_BODY = 64 * 1024;

// 回正規化後的位址（http://127.0.0.1:<埠> 或 http://[::1]:<埠>）；不合規則丟 Error（訊息不含輸入值）
function validateHaasUrl(value, serverPort) {
  const m = typeof value === 'string' ? HAAS_URL_RE.exec(value) : null;
  if (!m) throw new Error('必須是 http://127.0.0.1:<埠>、http://[::1]:<埠> 或 http://localhost:<埠>（不可帶帳密、路徑、查詢字串）');
  const port = Number(m[2]);
  if (port > 65535) throw new Error('埠必須是 1 到 65535');
  if (Number.isInteger(serverPort) && port === serverPort) throw new Error('埠不可以和 Yakuru 伺服器自己的埠相同');
  return `http://${m[1] === 'localhost' ? '127.0.0.1' : m[1]}:${port}`;
}

function validateHaasModel(value) {
  if (typeof value !== 'string' || !HAAS_MODEL_RE.test(value)) throw new Error('只能用英數字、點、底線、連字號，最長 64 個字');
  return value;
}

function modelIds(body) {
  const list = Array.isArray(body) ? body
    : body && typeof body === 'object' ? (Array.isArray(body.data) ? body.data : Array.isArray(body.models) ? body.models : [])
      : [];
  const out = [];
  for (const it of list.slice(0, 1000)) {
    if (typeof it === 'string') out.push(it);
    else if (it && typeof it === 'object') for (const k of ['id', 'name', 'model']) if (typeof it[k] === 'string') out.push(it[k]);
  }
  return out;
}

function fetchModels(url, timeoutMs) {
  return new Promise((resolve) => {
    let done = false;
    const finish = (v) => { if (!done) { done = true; clearTimeout(timer); resolve(v); } };
    let req;
    const timer = setTimeout(() => { finish(null); if (req) req.destroy(); }, timeoutMs);
    if (timer.unref) timer.unref();
    try {
      req = http.get(`${url}/v1/models`, { agent: false, headers: { accept: 'application/json' } }, (res) => {
        if (res.statusCode !== 200) { res.resume(); finish(null); req.destroy(); return; }
        const chunks = [];
        let size = 0;
        res.on('data', (c) => {
          size += c.length;
          if (size > PROBE_MAX_BODY) { finish(null); req.destroy(); return; }
          chunks.push(c);
        });
        res.on('end', () => {
          try { finish(modelIds(JSON.parse(Buffer.concat(chunks).toString('utf8')))); } catch { finish(null); }
        });
        res.on('error', () => finish(null));
      });
      req.on('error', () => finish(null));
    } catch {
      finish(null);
    }
  });
}

const cache = new Map();

// force：略過 5 秒快取與共用中的請求、立刻問一次；伺服器自己開 speech 前檢查埠、等它就緒的輪詢用（haas-host.js；plans/yakuru-components-memory.md 修訂 R10）
async function probe(url, model, { timeoutMs = 1000, now = Date.now, force = false } = {}) {
  let base;
  try { base = validateHaasUrl(url); validateHaasModel(model); } catch { return { reachable: false, modelFound: false }; }
  const key = `${base}\n${model}`;
  const hit = cache.get(key);
  if (!force && hit && hit.pending) return hit.pending;
  if (!force && hit && hit.value && now() - hit.at < PROBE_TTL_MS) return { ...hit.value };
  const pending = fetchModels(base, timeoutMs).then((ids) => {
    const value = { reachable: ids !== null, modelFound: ids !== null && ids.includes(model) };
    const cur = cache.get(key);
    cache.set(key, { at: now(), value, pending: cur && cur.pending && cur.pending !== pending ? cur.pending : null });
    if (cache.size > 16) cache.delete(cache.keys().next().value);
    return { ...value };
  });
  cache.set(key, { at: hit ? hit.at : 0, value: hit ? hit.value : null, pending });
  return pending;
}

module.exports = {
  DEFAULT_HAAS_URL,
  DEFAULT_HAAS_MODEL,
  HAAS_MODEL_RE,
  PROBE_TTL_MS,
  validateHaasUrl,
  validateHaasModel,
  modelIds,
  probe,
  _clearProbeCache: () => cache.clear(),
};
