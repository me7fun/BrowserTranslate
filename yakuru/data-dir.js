'use strict';
// 資料位置規則（config.json 與翻譯快取 cache\ 放哪裡；plans/imt-lite-dist-stage3.md「發佈後的目錄」）：

const fs = require('node:fs');
const path = require('node:path');

const RELEASE_MARKER = 'release.json';

function isAbsoluteDataDir(p) {
  if (typeof p !== 'string') return false;
  if (!(/^[A-Za-z]:[\\/]/.test(p) || /^[\\/]{2}[^\\/]/.test(p))) return false;
  if (/^[\\/]{2}[?.][\\/]/.test(p)) return false;
  return !p.split(/[\\/]/).some((seg) => seg !== '' && seg !== '.' && seg !== '..' && /[. ]$/.test(seg));
}

function envDataDirRejected(v) {
  return typeof v === 'string' && v !== '' && !isAbsoluteDataDir(v);
}

function dataDirWarning(env) {
  const v = env ? env.IMT_DATA_DIR : undefined;
  return envDataDirRejected(v) ? `IMT_DATA_DIR 不是可用的絕對路徑，已忽略（照下一條規則找設定與快取）：${v}` : null;
}

function resolveDataDir({ programDir, envDataDir, releaseExists, localAppData }) {
  if (isAbsoluteDataDir(envDataDir)) return { dir: envDataDir, source: 'env' };
  if (releaseExists === true) {
    if (typeof localAppData === 'string' && localAppData !== '') {
      return { dir: `${localAppData.replace(/[\\/]+$/, '')}\\Yakuru\\data`, source: 'release' };
    }
    return { dir: programDir, source: 'release-no-localappdata' };
  }
  return { dir: programDir, source: 'program' };
}

function isFile(p) {
  try { return fs.statSync(p).isFile(); } catch { return false; }
}

function dataDirFromEnv({ programDir = __dirname, env = process.env } = {}) {
  return resolveDataDir({
    programDir,
    envDataDir: env ? env.IMT_DATA_DIR : undefined,
    releaseExists: isFile(path.join(programDir, RELEASE_MARKER)),
    localAppData: env ? env.LOCALAPPDATA : undefined,
  });
}

function dataPathsFromEnv(opts = {}) {
  const d = dataDirFromEnv(opts);
  return { ...d, configPath: path.join(d.dir, 'config.json'), cacheDir: path.join(d.dir, 'cache') };
}

module.exports = { RELEASE_MARKER, isAbsoluteDataDir, envDataDirRejected, dataDirWarning, resolveDataDir, dataDirFromEnv, dataPathsFromEnv };
