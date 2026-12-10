'use strict';
// 檢查更新（plans/imt-lite-dist-stage3.md 3d）：設定頁「伺服器」分頁的「檢查更新」→ POST /api/update/check → 這裡查 GitHub 的 releases/latest。
// 和系統匣（tray/ImtTray.cs 的 UpdateLogic）同一個網址、同一套主機規則。
// - 只在使用者按的時候查（伺服器啟動時不查、不定期查）；只讀版本號、zip 與 SHA256SUMS.txt 的網址。
// - 伺服器只查版本，不下載、不碰自己的檔：換檔只由系統匣做（設定頁叫使用者到圖示選「更新到 x.y.z」）。
// - 網址：查新版只連 api.github.com（同主機的轉址照跟，最多 MAX_REDIRECTS 次；轉到別的主機 → UPDATE_UNEXPECTED_HOST，不連）；
//   附件網址的主機限定 github.com 與它的發佈檔主機，github.com 上的路徑要在這個專案的發佈檔底下。
// - 錯誤碼：UPDATE_NO_RELEASE（GitHub 回 404：還沒有發佈任何版本）、UPDATE_CHECK_FAILED（其他非 200）、UPDATE_CHECK_TIMEOUT、
//   UPDATE_BAD_RESPONSE（看不懂、少了附件）、UPDATE_UNEXPECTED_HOST、UPDATE_NETWORK（連不上）。
const https = require('node:https');

const REPO = 'me7fun/BrowserTranslate';   // 公開儲存庫（git remote get-url origin）
const LATEST_URL = `https://api.github.com/repos/${REPO}/releases/latest`;
const DOWNLOAD_PATH_PREFIX = `/${REPO}/releases/download/`;
const API_HOST = 'api.github.com';
const ASSET_HOSTS = Object.freeze(['github.com', 'objects.githubusercontent.com', 'release-assets.githubusercontent.com', 'github-releases.githubusercontent.com']);
const SUMS_NAME = 'SHA256SUMS.txt';
const MAX_REDIRECTS = 3;
const MAX_BYTES = 1024 * 1024;
const DEFAULT_TIMEOUT_MS = 10000;
const VERSION_RE = /^(\d{1,6})\.(\d{1,6})\.(\d{1,6})$/;

class UpdateCheckError extends Error {
  constructor(code, status, message) {
    super(message);
    this.name = 'UpdateCheckError';
    this.code = code;
    this.status = status;
  }
}

const isVersion = (v) => typeof v === 'string' && VERSION_RE.test(v);

// 數字逐段比；格式不對丟例外
function compareVersions(a, b) {
  const ma = typeof a === 'string' ? VERSION_RE.exec(a) : null;
  const mb = typeof b === 'string' ? VERSION_RE.exec(b) : null;
  if (!ma || !mb) throw new Error(`版本格式不對：${!ma ? a : b}`);
  for (let i = 1; i <= 3; i++) {
    const x = Number(ma[i]);
    const y = Number(mb[i]);
    if (x !== y) return x < y ? -1 : 1;
  }
  return 0;
}

function versionFromTag(tag) {
  if (typeof tag !== 'string') return null;
  const t = tag.trim().replace(/^[vV]/, '');
  return isVersion(t) ? t : null;
}

// kind：api｜download。一律 https、沒有帳密、預設連接埠
function urlAllowed(url, kind) {
  let u;
  try { u = new URL(url); } catch { return false; }
  if (u.protocol !== 'https:' || u.username || u.password || u.port) return false;
  const host = u.hostname.toLowerCase();
  return kind === 'api' ? host === API_HOST : ASSET_HOSTS.includes(host);
}

const clip = (s) => { const t = String(s ?? ''); return t.length > 120 ? `${t.slice(0, 120)}…` : t; };

function parseLatest(text) {
  let d;
  try { d = JSON.parse(text); } catch { d = null; }
  if (!d || typeof d !== 'object' || Array.isArray(d)) throw new UpdateCheckError('UPDATE_BAD_RESPONSE', 502, 'GitHub 的回應看不懂');
  const version = versionFromTag(d.tag_name);
  if (!version) throw new UpdateCheckError('UPDATE_BAD_RESPONSE', 502, `GitHub 上最新一版的版本號看不懂：${clip(d.tag_name)}`);
  const zipName = `imt-lite-${version}.zip`;
  let zipUrl = null;
  let sumsUrl = null;
  for (const a of Array.isArray(d.assets) ? d.assets : []) {
    if (!a || typeof a !== 'object') continue;
    if (a.name === zipName && typeof a.browser_download_url === 'string') zipUrl = a.browser_download_url;
    else if (a.name === SUMS_NAME && typeof a.browser_download_url === 'string') sumsUrl = a.browser_download_url;
  }
  if (!zipUrl || !sumsUrl) throw new UpdateCheckError('UPDATE_BAD_RESPONSE', 502, `${version} 這一版沒有附 ${zipName} 或 ${SUMS_NAME}`);
  for (const u of [zipUrl, sumsUrl]) {
    if (!urlAllowed(u, 'download')) throw new UpdateCheckError('UPDATE_UNEXPECTED_HOST', 502, `下載網址不是 GitHub 的發佈檔：${clip(u)}`);
    const x = new URL(u);
    if (x.hostname.toLowerCase() === 'github.com' && !x.pathname.startsWith(DOWNLOAD_PATH_PREFIX)) {
      throw new UpdateCheckError('UPDATE_UNEXPECTED_HOST', 502, `下載網址不在這個專案的發佈檔底下：${clip(u)}`);
    }
  }
  return { version, zipUrl, sumsUrl };
}

// GET（手動跟轉址，每一跳都檢查主機）→ 內文字串。整段有一個期限（逾時就中斷）
function fetchText(url, { get = https.get, timeoutMs = DEFAULT_TIMEOUT_MS, maxRedirects = MAX_REDIRECTS } = {}) {
  return new Promise((resolve, reject) => {
    let done = false;
    let req = null;
    const finish = (err, val) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      if (req) { try { req.destroy(); } catch { /* ignore */ } }
      if (err) reject(err); else resolve(val);
    };
    const timer = setTimeout(() => finish(new UpdateCheckError('UPDATE_CHECK_TIMEOUT', 504, '連 GitHub 逾時')), timeoutMs);
    const go = (current, hop) => {
      if (!urlAllowed(current, 'api')) { finish(new UpdateCheckError('UPDATE_UNEXPECTED_HOST', 502, `網址的主機不在允許的清單裡：${clip(current)}`)); return; }
      try {
        req = get(current, { headers: { 'User-Agent': 'imt-lite', Accept: 'application/vnd.github+json' } }, (res) => {
          const code = res.statusCode;
          if (code >= 300 && code < 400) {
            res.resume();
            const loc = res.headers.location;
            let next = null;
            try { next = loc ? new URL(loc, current).href : null; } catch { next = null; }
            if (!next || hop >= maxRedirects) { finish(new UpdateCheckError('UPDATE_CHECK_FAILED', 502, '轉址太多次或沒有目的地')); return; }
            go(next, hop + 1);
            return;
          }
          if (code !== 200) {
            res.resume();
            if (code === 404) finish(new UpdateCheckError('UPDATE_NO_RELEASE', 502, 'GitHub 上還沒有發佈任何版本'));
            else finish(new UpdateCheckError('UPDATE_CHECK_FAILED', 502, `GitHub 回應 HTTP ${code}`));
            return;
          }
          const chunks = [];
          let total = 0;
          res.on('data', (c) => {
            total += c.length;
            if (total > MAX_BYTES) { finish(new UpdateCheckError('UPDATE_BAD_RESPONSE', 502, 'GitHub 的回應太大')); return; }
            chunks.push(c);
          });
          res.on('end', () => finish(null, Buffer.concat(chunks).toString('utf8')));
          res.on('error', () => finish(new UpdateCheckError('UPDATE_NETWORK', 502, '和 GitHub 的連線中斷')));
        });
        req.on('error', (e) => finish(new UpdateCheckError('UPDATE_NETWORK', 502, `連不上 GitHub：${clip(e && e.message)}`)));
      } catch (e) {
        finish(new UpdateCheckError('UPDATE_NETWORK', 502, `連不上 GitHub：${clip(e && e.message)}`));
      }
    };
    go(url, 0);
  });
}

// → { version, zipUrl, sumsUrl }；失敗丟 UpdateCheckError
async function checkLatest({ get, timeoutMs, url = LATEST_URL } = {}) {
  return parseLatest(await fetchText(url, { get, timeoutMs }));
}

module.exports = {
  REPO, LATEST_URL, ASSET_HOSTS, DOWNLOAD_PATH_PREFIX,
  UpdateCheckError, isVersion, compareVersions, versionFromTag, urlAllowed, parseLatest, fetchText, checkLatest,
};
