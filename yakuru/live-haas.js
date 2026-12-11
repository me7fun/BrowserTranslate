'use strict';
// 直播字幕：Haas-ja（只支援日文的語音辨識，使用者自己下載、自己執行的 speech.cpp：`speech serve Haas-ja-v1.0`）的位址驗證與狀態探測。
// 計畫：plans/imt-lite-live-haas.md。
//
// 從設定頁「環境」裝了 Haas-ja 元件時，伺服器自己開 speech serve（haas-host.js，plans/yakuru-components-memory.md）；
// 沒裝時照舊是使用者自己開的服務。不管哪一種，真正送音訊的是 worker（live/whisper_worker.py 的 HaasEngine），
// 這個檔只做兩件事：
// - validateHaasUrl／validateHaasModel：config.json 的 live.haasUrl、live.haasModel 的規則（config.js 載入時、live-whisper.js
//   啟動 worker 前各驗一次；worker 自己還會再驗一次）。
// - probe：設定頁狀態列用的「服務有沒有開、模型在不在」（GET /v1/models，結果快取 5 秒）。不送音訊。
//
// 位址規則（故意比 URL 標準嚴格，不用 new URL()：它會把十進位／十六進位寫法的 IP 正規化成 127.0.0.1，等於放行）：
// - 只收 http://；主機只收字面的 127.0.0.1、[::1]、localhost；一定要寫埠（1–65535、不可有前導 0、不可等於伺服器自己的埠）。
// - localhost 在這裡就改寫成 127.0.0.1：之後完全不做名稱解析，hosts 檔或 DNS 把 localhost 指到別處也影響不到。
// - 不可帶帳密、查詢字串、片段；路徑只能是空或單一個「/」。回傳的正規化位址一律沒有結尾的「/」。
//
// 殘餘風險：本機有別的程式搶先聽那個埠時，音訊會送給它。啟動時用 /v1/models 確認回應裡有設定的模型名，擋得掉「剛好有別的服務」，
// 擋不了刻意偽裝的本機程式——這和使用者在自己電腦上執行惡意程式是同一個信任邊界。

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

// /v1/models 的回應 → 模型名清單。OpenAI 相容格式是 { data: [{ id }] }；也接受 { models: [...] }、直接是陣列、項目是字串或
// 帶 id／name／model 的物件（只收字串）。看不懂就是空清單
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

// GET <url>/v1/models（url 必須已通過 validateHaasUrl）。不走代理：agent:false＝每次一個全新的預設 Agent，不沿用全域 Agent 的設定；
// Node 的 http 本來也不讀 HTTP_PROXY。不跟隨轉址（http.get 本來就不跟）。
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

const cache = new Map(); // `${url}\n${model}` → { at, value, pending }

// 設定頁狀態列用：{ reachable, modelFound }。同一組（位址、模型）5 秒內只問一次；同時來的呼叫共用同一個請求。
// url 不合規則 → { reachable: false, modelFound: false }，不送任何請求。
// force：略過 5 秒快取與共用中的請求、立刻問一次（結果照樣寫回快取）。伺服器自己開 speech 前的「這個埠有沒有人」檢查與
// 等它就緒的輪詢用（haas-host.js；plans/yakuru-components-memory.md 修訂 R10）
async function probe(url, model, { timeoutMs = 1000, now = Date.now, force = false } = {}) {
  let base;
  try { base = validateHaasUrl(url); validateHaasModel(model); } catch { return { reachable: false, modelFound: false }; }
  const key = `${base}\n${model}`;
  const hit = cache.get(key);
  if (!force && hit && hit.pending) return hit.pending;
  if (!force && hit && hit.value && now() - hit.at < PROBE_TTL_MS) return { ...hit.value };
  const pending = fetchModels(base, timeoutMs).then((ids) => {
    const value = { reachable: ids !== null, modelFound: ids !== null && ids.includes(model) }; // 模型名比對大小寫完全相同
    const cur = cache.get(key);
    // force 與一般請求交錯時：共用中的請求是別人的（還沒回來）就留著讓後來的呼叫繼續共用它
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
