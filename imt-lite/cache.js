'use strict';
// 磁碟快取：<cacheDir>/<sha256>.json。資料夾延後到第一次寫入才建立。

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

function createCache(cacheDir) {
  function fileFor(key) {
    if (!KEY_RE.test(key)) throw new Error('快取鍵格式不正確');
    return path.join(cacheDir, `${key}.json`);
  }

  // 讀取；不存在或毀損都回 null（毀損檔順手刪掉）
  async function get(key) {
    const file = fileFor(key);
    let text;
    try {
      text = await fs.promises.readFile(file, 'utf8');
    } catch (err) {
      if (err.code === 'ENOENT') return null;
      throw err;
    }
    try {
      const entry = JSON.parse(text);
      if (!entry || typeof entry !== 'object' || !('data' in entry)) throw new Error('缺少 data');
      return entry;
    } catch {
      try { await fs.promises.unlink(file); } catch { /* 刪不掉就算了，下次再略過 */ }
      return null;
    }
  }

  // 寫入；entry 內記 task（用途），之後可依用途清除。
  // source（選填，網頁翻譯才給）：段落原文與身分，設定頁瀏覽與修改快取用；不給時檔案內容和以前逐字相同
  async function set(key, { task, model, promptVersion, data, source }) {
    const entry = { task, model, promptVersion, createdAt: new Date().toISOString(), data };
    if (source !== undefined) entry.source = source;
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
      if (!entry || entry.task !== task || !entry.source || typeof entry.source.text !== 'string' || !entry.data || typeof entry.data.text !== 'string') continue;
      if (q && !entry.source.text.toLowerCase().includes(q) && !entry.data.text.toLowerCase().includes(q)) continue;
      matches.push({ key, model: entry.model, targetLang: entry.source.targetLang, source: entry.source, text: entry.data.text, createdAt: entry.createdAt, editedAt: entry.editedAt || null });
    }
    return { entries: matches.slice(offset, offset + limit), total: matches.length, truncated: scanned < stats.length };
  }

  return { get, set, getStats, clear, fileFor, dir: cacheDir, list, update, remove };
}

module.exports = { createCache, makeKey, stableStringify };
