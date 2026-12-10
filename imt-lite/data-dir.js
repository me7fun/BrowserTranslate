'use strict';
// 資料位置規則（config.json 與翻譯快取 cache\ 放哪裡；plans/imt-lite-dist-stage3.md「發佈後的目錄」）：
//   1. 環境變數 IMT_DATA_DIR 是絕對路徑 → 用它（照原樣，不改斜線、不去結尾斜線；開發時用來模擬公開版）
//   2. 程式目錄裡有 release.json（只有 Release zip 裡才有的檔案）→ %LOCALAPPDATA%\imt-lite\data
//      （沒有 LOCALAPPDATA 時退回程式目錄，source 標成 release-no-localappdata）
//   3. 都沒有（git clone 的開發環境）→ 程式目錄，和以前一樣
// 伺服器的測試模式（IMT_TEST_MODE=1 的 IMT_TEST_CONFIG／IMT_TEST_CACHE）比這裡優先，由 server.js 的 startupPaths 疊上去。
// 這條規則另有一份 C# 實作在 tray/ImtTray.cs 的 Logic.ResolveDataDir（系統匣找通行碼與連接埠用），
// 兩份用同一張案例表 test/fixtures/data-dir-cases.json 測：改規則時兩邊與案例表一起改。
// 不做自動搬家：開發環境繼續用程式目錄；公開版第一次啟動自己建新的 config.json。
// 本模組被 require 時不做任何 I/O。

const fs = require('node:fs');
const path = require('node:path');

const RELEASE_MARKER = 'release.json';

// 「絕對路徑」只認兩種寫法：磁碟代號＋斜線（C:\…、C:/…）與網路路徑（\\主機\…、//主機/…）。
// 不認（兩份實作對同一個字串可能指到不同地方，或一邊能用一邊不能）：
// - C:data（磁碟代號後沒有斜線）與 \data（沒有磁碟代號）：意思取決於目前目錄
// - \\?\、\\.\ 前綴（含 //?/、//./）：Node 能用，Windows PowerShell 5.1 的 .NET 會丟例外
// - 某一段的名稱以 . 或空白結尾（例 data.、data 、...）：.NET 會把它正規化掉，Node 不會。
//   剛好是 . 或 .. 的段不算（兩邊都解析成同一個路徑）
function isAbsoluteDataDir(p) {
  if (typeof p !== 'string') return false;
  if (!(/^[A-Za-z]:[\\/]/.test(p) || /^[\\/]{2}[^\\/]/.test(p))) return false;
  if (/^[\\/]{2}[?.][\\/]/.test(p)) return false;
  return !p.split(/[\\/]/).some((seg) => seg !== '' && seg !== '.' && seg !== '..' && /[. ]$/.test(seg));
}

// IMT_DATA_DIR 有設（不是空字串）但不認 → true（伺服器與系統匣各記一行警告）
function envDataDirRejected(v) {
  return typeof v === 'string' && v !== '' && !isAbsoluteDataDir(v);
}

// 警告的文字（只帶被拒絕的路徑本身）；沒有要警告的回 null
function dataDirWarning(env) {
  const v = env ? env.IMT_DATA_DIR : undefined;
  return envDataDirRejected(v) ? `IMT_DATA_DIR 不是可用的絕對路徑，已忽略（照下一條規則找設定與快取）：${v}` : null;
}

// 純函式：輸入都由呼叫端給（不讀環境、不碰檔案）。回 { dir, source }，source＝env｜release｜release-no-localappdata｜program
function resolveDataDir({ programDir, envDataDir, releaseExists, localAppData }) {
  if (isAbsoluteDataDir(envDataDir)) return { dir: envDataDir, source: 'env' };
  if (releaseExists === true) {
    if (typeof localAppData === 'string' && localAppData !== '') {
      return { dir: `${localAppData.replace(/[\\/]+$/, '')}\\imt-lite\\data`, source: 'release' };
    }
    return { dir: programDir, source: 'release-no-localappdata' };
  }
  return { dir: programDir, source: 'program' };
}

function isFile(p) {
  try { return fs.statSync(p).isFile(); } catch { return false; }
}

// 照目前的環境變數與程式目錄算出資料位置
function dataDirFromEnv({ programDir = __dirname, env = process.env } = {}) {
  return resolveDataDir({
    programDir,
    envDataDir: env ? env.IMT_DATA_DIR : undefined,
    releaseExists: isFile(path.join(programDir, RELEASE_MARKER)),
    localAppData: env ? env.LOCALAPPDATA : undefined,
  });
}

// 再算出設定檔與快取資料夾的完整路徑
function dataPathsFromEnv(opts = {}) {
  const d = dataDirFromEnv(opts);
  return { ...d, configPath: path.join(d.dir, 'config.json'), cacheDir: path.join(d.dir, 'cache') };
}

module.exports = { RELEASE_MARKER, isAbsoluteDataDir, envDataDirRejected, dataDirWarning, resolveDataDir, dataDirFromEnv, dataPathsFromEnv };
