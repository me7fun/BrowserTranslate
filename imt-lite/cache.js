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

  // 寫入；entry 內記 task（用途），之後可依用途清除
  async function set(key, { task, model, promptVersion, data }) {
    const file = fileFor(key);
    await fs.promises.mkdir(cacheDir, { recursive: true });
    const tmp = `${file}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
    const entry = { task, model, promptVersion, createdAt: new Date().toISOString(), data };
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

  return { get, set, getStats, clear, fileFor, dir: cacheDir };
}

module.exports = { createCache, makeKey, stableStringify };
