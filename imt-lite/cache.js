'use strict';
// 磁碟快取：<cacheDir>/<sha256>.json。資料夾延後到第一次寫入才建立。
//
// 格式規則（plans/imt-lite-dist-stage3.md 3a）：公開版更新後與回復舊版後，新舊版本共用同一個快取資料夾，
// 而鍵只含用途、模型、提示版本、輸入（makeKey），沒有「儲存格式」。所以：
// - 不相容的格式變更（data 的形狀、欄位意思改了）必須放到新的資料夾（例：cache-v2），或在鍵裡加格式版號
//  （例：input 多一個 cacheFormat: 2、或換 promptVersion），讓舊版算出來的鍵不同。
//   不可以在同一個鍵上用不相容的方式改寫既有的檔——舊版會讀到看不懂的內容（誤用），或把它當成壞檔刪掉。
// - 相容的變更（多一個舊版不看的欄位，例：網頁翻譯的 source、設定頁修改的 editedAt）可以直接加。
// - 保險：檔案可以帶 format（數字）。比 CACHE_FORMAT 新的檔，get／list／update／remove 一律當成沒有，
//   不誤用、不刪（先看格式；讀到 JSON 壞掉或缺 data 的現行格式檔才當成壞檔刪掉）；set 遇到同一個鍵是新版格式的檔也不寫
//  （這筆這次不進快取），不蓋掉新版的資料。現行版本寫出去的檔不帶 format（＝1，和以前逐字相同）。
// 測試：test/cache.test.js 的「格式規則」幾項（新版寫入後，舊版讀取不會誤用、也不會刪掉新版的資料）。

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

// 鍵排序後序列化，讓物件欄位順序不同也得到同一個字串
function stableStringify(v) {
  if (v === null || typeof v !== 'object') return JSON.stringify(v === undefined ? null : v);
  if (Array.isArray(v)) return '[' + v.map(stableStringify).join(',') + ']';
  const keys = Object.keys(v).filter((k) => v[k] !== undefined).sort();
  return '{' + keys.map((k) => JSON.stringify(k) + ':' + stableStringify(v[k])).join(',') + '}';
}

function makeKey({ task, model, promptVersion, input }) {
  const text = stableStringify({ task, model, promptVersion, input });
  return crypto.createHash('sha256').update(text, 'utf8').digest('hex');
}

const KEY_RE = /^[0-9a-f]{64}$/;
const CACHE_FORMAT = 1;   // 這一版看得懂的快取檔格式（見檔頭）

// 檔案標了比這一版新的 format：不是壞檔，是新版寫的——當成沒有，但不能刪
const isNewerFormat = (entry) => typeof entry.format === 'number' && entry.format > CACHE_FORMAT;

function createCache(cacheDir) {
  function fileFor(key) {
    if (!KEY_RE.test(key)) throw new Error('快取鍵格式不正確');
    return path.join(cacheDir, `${key}.json`);
  }

  // 讀取；不存在、毀損、新版格式都回 null（毀損檔順手刪掉；新版格式的檔不刪，見檔頭）
  async function get(key) {
    const file = fileFor(key);
    let text;
    try {
      text = await fs.promises.readFile(file, 'utf8');
    } catch (err) {
      if (err.code === 'ENOENT') return null;
      throw err;
    }
    let entry;
    try {
      entry = JSON.parse(text);
    } catch {
      entry = null;
    }
    // 先看格式：新版寫的檔不管長什麼樣子都不是壞檔（不刪），只是這一版看不懂
    if (entry && typeof entry === 'object' && isNewerFormat(entry)) return null;
    if (!entry || typeof entry !== 'object' || !('data' in entry)) {
      try { await fs.promises.unlink(file); } catch { /* 刪不掉就算了，下次再略過 */ }
      return null;
    }
    return entry;
  }

  // 這個鍵現在的檔是新版格式（get 回 null 的那種）→ true。讀不到、壞掉、現行格式 → false
  async function holdsNewerFormat(file) {
    try {
      const entry = JSON.parse(await fs.promises.readFile(file, 'utf8'));
      return !!entry && typeof entry === 'object' && isNewerFormat(entry);
    } catch {
      return false;
    }
  }

  // 寫入；entry 內記 task（用途），之後可依用途清除。
  // source（選填，網頁翻譯才給）：段落原文與身分，設定頁瀏覽與修改快取用；不給時檔案內容和以前逐字相同
  // 同一個鍵已經有新版格式的檔：不寫（這筆這次不進快取），新版的資料不被蓋掉
  async function set(key, { task, model, promptVersion, data, source }) {
    const entry = { task, model, promptVersion, createdAt: new Date().toISOString(), data };
    if (source !== undefined) entry.source = source;
    if (await holdsNewerFormat(fileFor(key))) return;
    await writeEntry(key, entry);
  }

  // 原子寫入（tmp＋rename）
  async function writeEntry(key, entry) {
    const file = fileFor(key);
    await fs.promises.mkdir(cacheDir, { recursive: true });
    const tmp = `${file}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
    try {
      await fs.promises.writeFile(tmp, JSON.stringify(entry), 'utf8');
      await fs.promises.rename(tmp, file);
    } catch (err) {
      try { await fs.promises.unlink(tmp); } catch { /* ignore */ }
      throw err;
    }
  }

  async function listFiles() {
    try {
      return await fs.promises.readdir(cacheDir, { withFileTypes: true });
    } catch (err) {
      if (err.code === 'ENOENT') return [];
      throw err;
    }
  }

  async function getStats() {
    let files = 0;
    let bytes = 0;
    for (const d of await listFiles()) {
      if (!d.isFile() || !d.name.endsWith('.json')) continue;
      try {
        const st = await fs.promises.stat(path.join(cacheDir, d.name));
        files += 1;
        bytes += st.size;
      } catch { /* 剛好被刪掉 */ }
    }
    return { files, bytes };
  }

  // 一鍵全清：刪掉 .json 與殘留的 .tmp
  async function clear() {
    let removedFiles = 0;
    let freedBytes = 0;
    for (const d of await listFiles()) {
      if (!d.isFile() || !(d.name.endsWith('.json') || d.name.endsWith('.tmp'))) continue;
      const file = path.join(cacheDir, d.name);
      try {
        const st = await fs.promises.stat(file);
        await fs.promises.unlink(file);
        if (d.name.endsWith('.json')) removedFiles += 1;
        freedBytes += st.size;
      } catch { /* 可能同時被刪 */ }
    }
    return { removedFiles, freedBytes };
  }

  // ---- 設定頁瀏覽與修改（plans/imt-lite-cache-edit.md）----
  // 同一個鍵的 update／remove 依序執行（避免「剛刪掉又被 rename 寫回來」）；clear 與翻譯的 set 不進這把鎖
  const locks = new Map();
  function withLock(key, fn) {
    const prev = locks.get(key) || Promise.resolve();
    const run = prev.then(fn, fn);
    const tail = run.then(() => {}, () => {});
    locks.set(key, tail);
    tail.then(() => { if (locks.get(key) === tail) locks.delete(key); });
    return run;
  }

  // 讀出 → mutate(entry) 回新的項目（前置條件在 mutate 裡用剛讀出的 entry 檢查，不合格就丟）→ 原子寫回。不存在回 null
  function update(key, mutate) {
    fileFor(key);
    return withLock(key, async () => {
      const entry = await get(key);
      if (!entry) return null;
      const next = mutate(entry);
      await writeEntry(key, next);
      return next;
    });
  }

  // 讀出 → check(entry)（不合格就丟）→ 刪除。回有沒有刪
  function remove(key, check) {
    const file = fileFor(key);
    return withLock(key, async () => {
      const entry = await get(key);
      if (!entry) return false;
      if (check) check(entry);
      try {
        await fs.promises.unlink(file);
        return true;
      } catch (err) {
        if (err.code === 'ENOENT') return false;
        throw err;
      }
    });
  }

  // 列出某用途、有 source 的項目：先 stat（跳過超過 maxBytes 的大檔，不讀內容），依 mtime 新到舊；
  // 從新到舊最多讀 maxScan 個候選檔，讀到上限還沒讀完 → truncated:true。query：對原文與譯文做不分大小寫的子字串比對。
  // 毀損的檔略過、不刪（唯讀）。isStale()（選填）回 true → 中途停下、回 null（有更新的列出請求進來了）
  async function list({ task, query = '', offset = 0, limit = 50, maxBytes = Infinity, maxScan = 5000, isStale } = {}) {
    const stats = [];
    for (const d of await listFiles()) {
      if (!d.isFile() || !d.name.endsWith('.json') || !KEY_RE.test(d.name.slice(0, -5))) continue;
      try {
        const st = await fs.promises.stat(path.join(cacheDir, d.name));
        if (st.size <= maxBytes) stats.push({ key: d.name.slice(0, -5), mtime: st.mtimeMs });
      } catch { /* 剛好被刪掉 */ }
      if (isStale && isStale()) return null;
    }
    stats.sort((a, b) => b.mtime - a.mtime || (a.key < b.key ? -1 : 1));
    const q = String(query).toLowerCase();
    const matches = [];
    let scanned = 0;
    for (const { key } of stats) {
      if (scanned >= maxScan) break;
      scanned += 1;
      if (isStale && isStale()) return null;
      let entry;
      try {
        entry = JSON.parse(await fs.promises.readFile(path.join(cacheDir, `${key}.json`), 'utf8'));
      } catch { continue; }
      if (!entry || isNewerFormat(entry) || entry.task !== task || !entry.source || typeof entry.source.text !== 'string' || !entry.data || typeof entry.data.text !== 'string') continue;
      // 搜尋：原文、譯文；網頁翻譯的短段落另比對所在頁面的標題（source.pageTitle，有才比；plans/imt-lite-web-page-title-context.md）
      const title = typeof entry.source.pageTitle === 'string' ? entry.source.pageTitle.toLowerCase() : '';
      if (q && !entry.source.text.toLowerCase().includes(q) && !entry.data.text.toLowerCase().includes(q) && !(title && title.includes(q))) continue;
      matches.push({ key, model: entry.model, targetLang: entry.source.targetLang, source: entry.source, text: entry.data.text, createdAt: entry.createdAt, editedAt: entry.editedAt || null });
    }
    return { entries: matches.slice(offset, offset + limit), total: matches.length, truncated: scanned < stats.length };
  }

  return { get, set, getStats, clear, fileFor, dir: cacheDir, list, update, remove };
}

module.exports = { createCache, makeKey, stableStringify, CACHE_FORMAT };
