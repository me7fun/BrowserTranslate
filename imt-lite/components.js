'use strict';
// 可選元件的「有沒有／安裝／移除」（plans/imt-lite-dist-stage2.md 第 1 包「2a 引擎與 API」）。
//
// - 元件（代號固定，安裝位置寫死在 %LOCALAPPDATA%\imt-lite\ 底下，就是現有程式預設會找的位置）：
//   python-env（官方 Python＋whisper-venv）、image-render（譯圖的 pip 套件）、asr（語音辨識的 pip 套件＋Whisper 模型資料夾）、
//   llama-server（plamo\llama\）、plamo-2b／plamo-8b（plamo\models\ 的 GGUF）。
// - 清單（components-manifest.json）：伺服器啟動時讀一次並驗證（https、主機在寫死的允許清單、SHA-256 格式、相對路徑不含 ..、
//   未知欄位拒絕）；驗不過 → 整個元件功能停用（describe() 回 manifestError），其他功能照常。API 不收網址、路徑、版本。
// - 狀態：missing｜installed（state.json 有紀錄）｜external（檔案在、不是這裡裝的）｜installing｜removing｜failed（errorCode）｜
//   unavailable（清單沒有或 available:false）｜blocked（blockers：NEEDS_<依賴>、NO_NVIDIA_GPU、LOW_VRAM、LOW_DISK、EXTERNAL_ENV、TARGET_EXISTS）。
//   「有沒有」看實際檔案＋最小自檢（venv 的 python 能 import、llama-server --version 結束碼 0、模型檔大小）；自檢結果快取到下一次
//   工作結束或 describe({ recheck: true })。effective：設定檔的自訂路徑（live.pythonPath 等，仍然不經 API）有沒有蓋過受管位置。
// - 工作：同時只一個（COMPONENT_BUSY）。交易紀錄 components\job.json（先寫暫存檔再改名）：每進一個階段先改紀錄再動手；
//   正常結束（成功或已還原）才刪。階段：stopping → download → pip-download → python-install → venv → pip-install → place → extract →
//   swap → selftest → committing → cleanup（安裝）；stopping → removing → committing（移除）；失敗時 rollback。
//   只有 stopping／download／pip-download 可以取消；其他階段收到取消先記下，到下一個安全點才停並還原。
// - pip 元件共用一個 venv，還原只解除安裝新增的套件、不會換回被替換的版本，所以「不替換既有套件的版本」是動手前的檢查：
//   清單驗證時任兩份鎖定檔把同一套件釘在不同版本 → 清單錯誤；安裝前（stopping 之後、download 之前）venv 裡已有同名
//   （照 pip 正規化）但版本不同的套件 → COMPONENT_PIN_CONFLICT，不下載、不裝、不寫交易紀錄。
// - 啟動時的復原（start()）：有 job.json 才做；建構時就同步鎖住它的資源（功能啟動子行程前一定先問鎖），復原完才放。
//   安裝：committing／cleanup → 補寫狀態（不會變成 external）；其他階段 → 還原。移除：把移除做完。做不完 → failed RECOVERY_INCOMPLETE，
//   紀錄留著（下次啟動或使用者按安裝／移除時再試）。
// - 維護鎖（createMaintenance）：資源 venv、whisper-model、plamo。順序：上鎖 → 檢查使用中（hooks.inUse；使用中就放鎖回 409
//   COMPONENT_IN_USE）→ 停掉閒置的常駐行程（hooks.stopIdle）→ 才改檔 → 工作結束（含還原）放鎖。被鎖擋下的功能回 503 COMPONENT_MAINTENANCE。
// - 全部外部相依可注入（根目錄、清單、https.get、spawn、時鐘、nvidia-smi、磁碟空間、行程列表）；測試用暫存資料夾與假執行檔。
// - log 只寫代號、階段、大小、錯誤碼。

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const https = require('node:https');
const childProcess = require('node:child_process');
const { Transform, pipeline } = require('node:stream');

const claude = require('./claude');
const { HttpError } = require('./security');
const { PLAMO_MODEL_FILES, resolvePlamoPaths } = require('./live-plamo');
const { resolvePythonPath } = require('./live-whisper');

const COMPONENT_IDS = Object.freeze(['python-env', 'image-render', 'asr', 'llama-server', 'plamo-2b', 'plamo-8b']);
const RESOURCES = Object.freeze(['venv', 'whisper-model', 'plamo']);
const WHISPER_MODEL = 'large-v3-turbo';
const HF_REPO_DIR = 'models--mobiuslabsgmbh--faster-whisper-large-v3-turbo';
const MAINTENANCE_MESSAGE = '正在安裝或移除元件，請稍後再試';

// 下載與轉址允許的主機（寫死在程式裡；清單與轉址都要在這裡面）。pypi.org／files.pythonhosted.org 由 pip 自己連，不在這裡
const ALLOWED_HOSTS = Object.freeze([
  'www.python.org', 'python.org',
  'github.com', 'objects.githubusercontent.com', 'release-assets.githubusercontent.com', 'github-releases.githubusercontent.com',
  'huggingface.co',
]);
const ALLOWED_HOST_SUFFIXES = Object.freeze(['.huggingface.co', '.hf.co']);
const MAX_REDIRECTS = 5;
const DISK_MARGIN_BYTES = 1024 ** 3;

const SHA_RE = /^[0-9a-fA-F]{64}$/;
const NAME_RE = /^[A-Za-z0-9][A-Za-z0-9._+-]{0,127}$/;
const VERSION_RE = /^[0-9A-Za-z][0-9A-Za-z.+_-]{0,39}$/;
const REQ_FILE_RE = /^requirements-[a-z0-9-]{1,40}\.txt$/;

// 元件的固定定義（不在清單裡：清單只給網址、版本、大小、雜湊、授權頁）
//   kind：python（官方安裝程式＋venv）｜pip（鎖定檔）｜zip（解壓成資料夾）｜file（單一檔）
//   resources：工作期間鎖住的資源；features：用到它的功能；gpu：沒有 NVIDIA 顯示卡就 blocked；gpuHint：只提示
const DEFS = Object.freeze({
  'python-env': { kind: 'python', deps: [], resources: ['venv'], features: ['image', 'live'] },
  'image-render': { kind: 'pip', deps: ['python-env'], resources: ['venv'], features: ['image'], imports: 'import numpy, cv2, PIL' },
  asr: { kind: 'pip', deps: ['python-env'], resources: ['venv', 'whisper-model'], features: ['live'], imports: 'import faster_whisper', model: true, gpuHint: true },
  'llama-server': { kind: 'zip', deps: [], resources: ['plamo'], features: ['plamo'], gpu: true },
  'plamo-2b': { kind: 'file', deps: ['llama-server'], resources: ['plamo'], features: ['plamo'], gpu: true, size: '2b' },
  'plamo-8b': { kind: 'file', deps: ['llama-server'], resources: ['plamo'], features: ['plamo'], gpu: true, size: '8b' },
});
const DEPENDENTS = Object.freeze({ 'python-env': ['image-render', 'asr'], 'llama-server': ['plamo-2b', 'plamo-8b'] });

// 只有這幾個階段可以中途取消（下載類）；其他階段的取消延到下一個安全點
const CANCELLABLE = new Set(['stopping', 'download', 'pip-download']);

const DEFAULT_LIMITS = Object.freeze({
  downloadIdleMs: 60000,
  installerMs: 15 * 60 * 1000,
  venvMs: 5 * 60 * 1000,
  pipDownloadMs: 60 * 60 * 1000,
  pipInstallMs: 30 * 60 * 1000,
  pipListMs: 2 * 60 * 1000,
  selftestMs: 60000,
  tarMs: 10 * 60 * 1000,
  gpuMs: 10000,
  recoveryWaitMs: 60000,
  recoveryPollMs: 1000,
});

const ts = () => new Date().toISOString();
const defaultLog = { info: (...a) => console.log(...a), warn: (...a) => console.warn(...a) };
const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isInt = (v) => Number.isSafeInteger(v) && v >= 0;
const normName = (n) => String(n).toLowerCase().replace(/[-_.]+/g, '-');
// 版本只比字串（不分大小寫）；不做 PEP 440 的完整正規化，寫法不同（1.0／1.0.0）會被當成不同版本（寧可擋下）
const sameVersion = (a, b) => String(a).toLowerCase() === String(b).toLowerCase();

class ComponentError extends Error {
  constructor(code, detail) {
    super(code);
    this.name = 'ComponentError';
    this.code = code;
    if (detail) this.detail = String(detail).slice(0, 80);
  }
}
// 測試用的「行程在這裡死掉」：不還原、不刪交易紀錄、不放鎖
const CRASH = Symbol('imt-lite.components.crash');

// ---------------------------------------------------------------------------
// 清單驗證
// ---------------------------------------------------------------------------

function hostAllowed(host) {
  const h = String(host || '').toLowerCase();
  return ALLOWED_HOSTS.includes(h) || ALLOWED_HOST_SUFFIXES.some((s) => h.endsWith(s) && h.length > s.length);
}

// 下載網址：https、主機在允許清單、沒有帳密、沒有自訂連接埠
function downloadUrlOk(s) {
  let u;
  try { u = new URL(s); } catch { return false; }
  return u.protocol === 'https:' && !u.username && !u.password && (u.port === '' || u.port === '443') && hostAllowed(u.hostname);
}
// 來源頁、授權頁（只顯示成連結、不下載）：https、沒有帳密
function pageUrlOk(s) {
  if (typeof s !== 'string' || s.length > 500) return false;
  let u;
  try { u = new URL(s); } catch { return false; }
  return u.protocol === 'https:' && !u.username && !u.password;
}

// 相對路徑（清單的 target）：/ 分隔，每段都是一般檔名（不含 ..、反斜線、冒號、磁碟代號，不以 / 開頭）
function relPathOk(s) {
  if (typeof s !== 'string' || s.length === 0 || s.length > 200) return false;
  if (/[\\:]/.test(s) || s.startsWith('/')) return false;
  return s.split('/').every((seg) => seg !== '.' && seg !== '..' && NAME_RE.test(seg));
}

// 鎖定檔：每個套件一行（可用 \ 續行）「名稱==版本 --hash=sha256:<64 位十六進位> …」；其他寫法（選項、網址、-e、-r）一律拒絕
function parseRequirements(text) {
  if (typeof text !== 'string') return { ok: false, error: 'not-text' };
  const logical = [];
  let cur = '';
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/(^|\s)#.*$/, '');
    if (/\\\s*$/.test(line)) { cur += `${line.replace(/\\\s*$/, '')} `; continue; }
    cur += line;
    if (cur.trim()) logical.push(cur.trim());
    cur = '';
  }
  if (cur.trim()) logical.push(cur.trim());
  const packages = [];
  const seen = new Set();
  for (const l of logical) {
    const m = /^([A-Za-z0-9][A-Za-z0-9._-]*)==([A-Za-z0-9.!+_-]+)((?:\s+--hash=sha256:[0-9a-f]{64})+)$/.exec(l);
    if (!m) return { ok: false, error: 'bad-line' };
    const name = normName(m[1]);
    if (seen.has(name)) return { ok: false, error: 'duplicate' };
    seen.add(name);
    packages.push({ name, version: m[2] });
  }
  if (!packages.length) return { ok: false, error: 'empty' };
  return { ok: true, packages };
}

const ENTRY_KEYS = new Set(['available', 'version', 'sourcePage', 'licensePage', 'downloadSize', 'installedSize', 'minVramMb', 'files', 'requirements']);
const FILE_KEYS = new Set(['url', 'sha256', 'size', 'name', 'target']);

// raw：清單 JSON 解析後的值。readRequirements(name) → 文字（讀鎖定檔；只有 available 的 pip 元件會讀）。
// 回 { ok: true, manifest: { components: { id: entry } }, requirements: { id: [{ name, version }] } }｜{ ok: false, errors: [{ path, message }] }
function validateManifest(raw, { readRequirements } = {}) {
  const errors = [];
  const err = (p, message) => { if (errors.length < 50) errors.push({ path: p, message }); };
  if (!isPlainObject(raw)) return { ok: false, errors: [{ path: '', message: '清單必須是 JSON 物件' }] };
  for (const k of Object.keys(raw)) if (k !== 'schema' && k !== 'components') err(k, '不認得的欄位');
  if (raw.schema !== 1) err('schema', '必須是 1');
  if (!isPlainObject(raw.components)) err('components', '必須是物件');
  const out = {};
  const requirements = {};
  for (const [id, e] of Object.entries(isPlainObject(raw.components) ? raw.components : {})) {
    const p = `components.${id}`;
    const def = Object.prototype.hasOwnProperty.call(DEFS, id) ? DEFS[id] : null;
    if (!def) { err(p, '不認得的元件代號'); continue; }
    if (!isPlainObject(e)) { err(p, '必須是物件'); continue; }
    for (const k of Object.keys(e)) if (!ENTRY_KEYS.has(k)) err(`${p}.${k}`, '不認得的欄位');
    if (typeof e.available !== 'boolean') err(`${p}.available`, '必須是布林值');
    if (e.version !== undefined && (typeof e.version !== 'string' || !VERSION_RE.test(e.version))) err(`${p}.version`, '版本格式不對');
    for (const k of ['sourcePage', 'licensePage']) if (e[k] !== undefined && !pageUrlOk(e[k])) err(`${p}.${k}`, '必須是 https 網址');
    for (const k of ['downloadSize', 'installedSize', 'minVramMb']) if (e[k] !== undefined && !isInt(e[k])) err(`${p}.${k}`, '必須是 0 以上的整數');
    if (e.requirements !== undefined && (typeof e.requirements !== 'string' || !REQ_FILE_RE.test(e.requirements))) err(`${p}.requirements`, '鎖定檔名稱不對');
    const files = [];
    if (e.files !== undefined) {
      if (!Array.isArray(e.files) || e.files.length > 32) err(`${p}.files`, '必須是陣列（最多 32 個）');
      else {
        const names = new Set();
        const targets = new Set();
        e.files.forEach((f, i) => {
          const fp = `${p}.files[${i}]`;
          if (!isPlainObject(f)) { err(fp, '必須是物件'); return; }
          for (const k of Object.keys(f)) if (!FILE_KEYS.has(k)) err(`${fp}.${k}`, '不認得的欄位');
          if (!downloadUrlOk(f.url)) err(`${fp}.url`, '必須是 https 網址、主機在允許清單內');
          if (typeof f.sha256 !== 'string' || !SHA_RE.test(f.sha256)) err(`${fp}.sha256`, '必須是 64 個十六進位字元');
          if (!Number.isSafeInteger(f.size) || f.size <= 0) err(`${fp}.size`, '必須是正整數');
          if (typeof f.name !== 'string' || !NAME_RE.test(f.name)) err(`${fp}.name`, '檔名格式不對');
          else if (names.has(f.name)) err(`${fp}.name`, '檔名重複');
          else names.add(f.name);
          if (f.target !== undefined) {
            if (!relPathOk(f.target)) err(`${fp}.target`, '必須是相對路徑、不含 ..');
            else if (targets.has(f.target.toLowerCase())) err(`${fp}.target`, '目標重複');
            else targets.add(f.target.toLowerCase());
          }
          files.push({ url: f.url, sha256: String(f.sha256 || '').toLowerCase(), size: f.size, name: f.name, ...(f.target !== undefined ? { target: f.target } : {}) });
        });
      }
    }
    if (e.available === true) {
      // 可以安裝的元件：顯示與執行需要的欄位都要有
      for (const k of ['version', 'sourcePage', 'licensePage', 'installedSize']) if (e[k] === undefined) err(`${p}.${k}`, '可安裝的元件必須有這一欄');
      if (def.kind === 'python' && !(files.length === 1 && /\.exe$/i.test(files[0].name || ''))) err(`${p}.files`, 'Python 必須正好一個 .exe 安裝程式');
      if (def.kind === 'zip' && !(files.length >= 1 && files.every((f) => /\.zip$/i.test(f.name || '')))) err(`${p}.files`, '必須是一個以上的 .zip');
      if (def.kind === 'file' && files.length !== 1) err(`${p}.files`, '必須正好一個檔案');
      if (def.kind === 'pip') {
        if (e.requirements === undefined) err(`${p}.requirements`, 'pip 元件必須有鎖定檔');
        if (e.downloadSize === undefined) err(`${p}.downloadSize`, 'pip 元件必須寫下載大小');
        if (def.model && !(files.length >= 1 && files.every((f) => f.target !== undefined))) err(`${p}.files`, '模型檔都要有 target');
        if (!def.model && files.length) err(`${p}.files`, '這個元件沒有額外檔案');
        if (typeof e.requirements === 'string' && REQ_FILE_RE.test(e.requirements)) {
          let text = null;
          try { text = readRequirements ? readRequirements(e.requirements) : null; } catch { text = null; }
          const r = parseRequirements(text);
          if (!r.ok) err(`${p}.requirements`, `鎖定檔讀不到或格式不對（${r.error}）`);
          else requirements[id] = r.packages;
        }
      }
      if (def.kind !== 'pip' && def.kind !== 'python' && files.some((f) => f.target !== undefined)) err(`${p}.files`, '這個元件的檔案不用 target');
    }
    out[id] = {
      available: e.available === true,
      ...(e.version !== undefined ? { version: e.version } : {}),
      ...(e.sourcePage !== undefined ? { sourcePage: e.sourcePage } : {}),
      ...(e.licensePage !== undefined ? { licensePage: e.licensePage } : {}),
      ...(e.downloadSize !== undefined ? { downloadSize: e.downloadSize } : {}),
      ...(e.installedSize !== undefined ? { installedSize: e.installedSize } : {}),
      ...(e.minVramMb !== undefined ? { minVramMb: e.minVramMb } : {}),
      ...(e.requirements !== undefined ? { requirements: e.requirements } : {}),
      files,
    };
  }
  // pip 元件共用同一個 venv：同一個套件在不同鎖定檔裡必須是同一個版本（否則裝後一個會換掉前一個的版本，還原也換不回來）
  const pinned = new Map(); // 套件（已正規化）→ { id, version }
  for (const [id, pkgs] of Object.entries(requirements)) {
    for (const p of pkgs) {
      const seen = pinned.get(p.name);
      if (!seen) pinned.set(p.name, { id, version: p.version });
      else if (!sameVersion(seen.version, p.version)) err(`components.${id}.requirements`, `套件 ${p.name} 的版本和 ${seen.id} 的鎖定檔不同`);
    }
  }
  if (errors.length) return { ok: false, errors };
  return { ok: true, manifest: { components: out }, requirements };
}

// tar -tf 的一行：絕對路徑、磁碟代號、..、任何冒號都拒絕
function badArchiveEntry(e) {
  if (/^[\\/]/.test(e)) return true;
  if (e.includes(':')) return true;
  return e.split(/[\\/]+/).some((s) => s === '..');
}

// ---------------------------------------------------------------------------
// 維護鎖
// ---------------------------------------------------------------------------

function createMaintenance() {
  const held = new Map(); // 資源 → 擁有者（元件代號或 'recovery'）
  const listeners = new Set();
  return {
    locked: (r) => held.has(r),
    anyLocked: (rs) => rs.some((r) => held.has(r)),
    // 全部都沒被鎖才一起鎖上（同步，和「檢查使用中」之間沒有空窗）
    acquire(rs, owner) {
      if (rs.some((r) => held.has(r))) return false;
      for (const r of rs) held.set(r, owner);
      return true;
    },
    // silent：剛鎖上就放（使用中）——沒有改過任何東西，不通知
    release(rs, { silent = false } = {}) {
      const freed = rs.filter((r) => held.has(r));
      for (const r of freed) held.delete(r);
      if (freed.length && !silent) for (const fn of listeners) { try { fn(freed); } catch { /* 通知失敗不影響放鎖 */ } }
    },
    onRelease(fn) { listeners.add(fn); },
    held: () => [...held.keys()],
  };
}

// ---------------------------------------------------------------------------
// 預設的外部相依
// ---------------------------------------------------------------------------

function defaultRoot(env = process.env) {
  const base = env && env.LOCALAPPDATA;
  return typeof base === 'string' && base ? path.join(base, 'imt-lite') : null;
}

// nvidia-smi：找不到指令或失敗 → null（＝沒有 NVIDIA 顯示卡）
function defaultExecGpu({ timeoutMs = DEFAULT_LIMITS.gpuMs } = {}) {
  return new Promise((resolve) => {
    childProcess.execFile('nvidia-smi', ['--query-gpu=name,memory.total', '--format=csv,noheader,nounits'],
      { windowsHide: true, timeout: timeoutMs, maxBuffer: 64 * 1024 }, (err, stdout) => resolve(err ? null : String(stdout)));
  });
}
function parseGpu(text) {
  if (typeof text !== 'string') return null;
  const line = text.split(/\r?\n/).map((l) => l.trim()).find(Boolean);
  if (!line) return null;
  const i = line.lastIndexOf(',');
  if (i <= 0) return null;
  const name = line.slice(0, i).trim().slice(0, 80);
  const mb = parseInt(line.slice(i + 1).trim(), 10);
  return name ? { name, vramMb: Number.isFinite(mb) ? mb : null } : null;
}

function defaultDiskFree(dir) {
  let p = dir;
  for (let i = 0; i < 20 && p; i++) {
    try {
      const s = fs.statfsSync(p);
      return Number(s.bavail) * Number(s.bsize);
    } catch {
      const up = path.dirname(p);
      if (up === p) break;
      p = up;
    }
  }
  return null;
}

function defaultTarCommand(env = process.env) {
  return process.platform === 'win32' ? path.join(env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe') : 'tar';
}

// ---------------------------------------------------------------------------
// 檔案小工具（同步、失敗丟錯；rm 不在乎不存在）
// ---------------------------------------------------------------------------

const exists = (p) => { try { fs.lstatSync(p); return true; } catch { return false; } };
const isFile = (p) => { try { return fs.statSync(p).isFile(); } catch { return false; } };
const fileSize = (p) => { try { const s = fs.statSync(p); return s.isFile() ? s.size : null; } catch { return null; } };
const rm = (p) => fs.rmSync(p, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
function atomicWrite(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, text);
  fs.renameSync(tmp, file);
}
// 資料夾裡有沒有連結（解壓後檢查；有就當壞壓縮檔）
function hasLink(dir) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    if (ent.isSymbolicLink()) return true;
    if (ent.isDirectory() && hasLink(path.join(dir, ent.name))) return true;
  }
  return false;
}

// ---------------------------------------------------------------------------
// 主體
// ---------------------------------------------------------------------------

// opts：
//   root（預設 %LOCALAPPDATA%\imt-lite；沒有 → 元件功能停用）、manifest（物件，只供測試；預設讀 manifestPath）、manifestPath、
//   requirementsDir（鎖定檔所在，預設 imt-lite/components）、spawn、httpsGet、now、execGpu、diskFree、listProcesses、killProcess、
//   killTree、hfHubDir、tarCommand、limits、log、maintenance（createMaintenance() 的結果；server 也拿它給各功能問鎖）、
//   getConfig（目前設定：只用來看三個路徑鍵蓋過受管位置沒有，不回傳路徑）、childMarker（instance.js 的 marker：pip 命令列帶 -X imt_instance=）、
//   hooks：{ inUse(resource) → bool、stopIdle(resource) → Promise<bool>（停掉閒置的常駐行程並確認退出）、claudeInfo() → { found, version } }、
//   testHooks：{ onPhase(phase, job) }（只供測試：丟 CRASH 模擬行程死在這裡）
function createComponents(opts = {}) {
  const {
    root = defaultRoot(), manifestPath = path.join(__dirname, 'components-manifest.json'),
    requirementsDir = path.join(__dirname, 'components'),
    spawn: spawnFn = childProcess.spawn, httpsGet = https.get, now = Date.now,
    execGpu = defaultExecGpu, diskFree = defaultDiskFree,
    listProcesses = null, killProcess = null, killTree: killTreeFn = claude.killTree,
    hfHubDir = null, tarCommand = defaultTarCommand(), log = defaultLog,
    maintenance = createMaintenance(), getConfig = () => ({}), childMarker = null,
    hooks = {}, testHooks = {}, env = process.env,
  } = opts;
  const L = { ...DEFAULT_LIMITS, ...(opts.limits || {}) };
  const rootDir = root ? path.resolve(root) : null;
  const info = (msg) => log.info(`[imt-lite] ${ts()} 元件 ${msg}`);
  const warn = (msg) => log.warn(`[imt-lite] ${ts()} 元件 ${msg}`);

  // ---- 清單 ----
  let manifest = null;
  let requirements = {};
  let manifestError = null;
  if (!rootDir) {
    manifestError = { code: 'NO_ROOT', details: [] };
  } else {
    let raw = opts.manifest;
    if (raw === undefined) {
      try { raw = JSON.parse(fs.readFileSync(manifestPath, 'utf8')); } catch { raw = null; manifestError = { code: 'MANIFEST_UNREADABLE', details: [] }; }
    }
    if (!manifestError) {
      const v = validateManifest(raw, { readRequirements: (name) => fs.readFileSync(path.join(requirementsDir, name), 'utf8') });
      if (v.ok) { manifest = v.manifest; requirements = v.requirements; } else manifestError = { code: 'MANIFEST_INVALID', details: v.errors };
    }
  }
  if (manifestError) warn(`event=manifest-error code=${manifestError.code} errors=${manifestError.details.length}`);
  const entry = (id) => (manifest && manifest.components[id]) || null;

  // ---- 固定路徑 ----
  const win = process.platform === 'win32';
  const P = rootDir ? {
    compDir: path.join(rootDir, 'components'),
    state: path.join(rootDir, 'components', 'state.json'),
    job: path.join(rootDir, 'components', 'job.json'),
    downloads: path.join(rootDir, 'downloads'),
    pkg: path.join(rootDir, 'pkg'),
    pythonDir: path.join(rootDir, 'python'),
    pythonExe: win ? path.join(rootDir, 'python', 'python.exe') : path.join(rootDir, 'python', 'bin', 'python3'),
    venv: path.join(rootDir, 'whisper-venv'),
    venvPython: win ? path.join(rootDir, 'whisper-venv', 'Scripts', 'python.exe') : path.join(rootDir, 'whisper-venv', 'bin', 'python'),
    modelDir: path.join(rootDir, 'models', 'whisper', WHISPER_MODEL),
    llamaDir: path.join(rootDir, 'plamo', 'llama'),
    llamaExe: path.join(rootDir, 'plamo', 'llama', win ? 'llama-server.exe' : 'llama-server'),
    plamoFile: (size) => path.join(rootDir, 'plamo', 'models', PLAMO_MODEL_FILES[size]),
  } : null;
  const rel = (a) => path.relative(rootDir, a);
  const abs = (r) => {
    const a = path.resolve(rootDir, r);
    // 交易紀錄裡的路徑一律在根目錄底下（紀錄被改壞也不會動到別處）
    if (a !== rootDir && !a.startsWith(rootDir + path.sep)) throw new ComponentError('RECOVERY_INCOMPLETE', 'path');
    return a;
  };

  // ---- state.json ----
  let stateError = false;
  function readState() {
    if (!P) return { v: 1, components: {} };
    let text;
    try { text = fs.readFileSync(P.state, 'utf8'); } catch (e) {
      if (e && e.code === 'ENOENT') return { v: 1, components: {} };
      stateError = true;
      return { v: 1, components: {} };
    }
    try {
      const v = JSON.parse(text);
      if (isPlainObject(v) && isPlainObject(v.components)) {
        const comps = {};
        for (const [id, r] of Object.entries(v.components)) if (DEFS[id] && isPlainObject(r)) comps[id] = r;
        return { v: 1, components: comps };
      }
    } catch { /* 下面 */ }
    stateError = true; // 內容壞了：不當成「沒裝」，安裝／移除先停用（避免把自己裝的誤認成 external 再疊裝）
    return { v: 1, components: {} };
  }
  let state = readState();
  if (stateError) warn('event=state-unreadable');
  function writeState() { atomicWrite(P.state, JSON.stringify(state, null, 2)); }

  // ---- job.json ----
  function readJob() {
    if (!P) return null;
    let text;
    try { text = fs.readFileSync(P.job, 'utf8'); } catch (e) {
      if (e && e.code === 'ENOENT') return null;
      return { bad: true };
    }
    try {
      const j = JSON.parse(text);
      if (isPlainObject(j) && DEFS[j.id] && (j.action === 'install' || j.action === 'remove') && typeof j.phase === 'string') return j;
    } catch { /* 下面 */ }
    return { bad: true };
  }
  const removeJobFile = () => { try { fs.unlinkSync(P.job); } catch (e) { if (!e || e.code !== 'ENOENT') throw e; } };

  // ---- 執行狀態 ----
  let job = null;            // 進行中的工作（含啟動時的復原）
  let pending = null;        // 復原做不完、留在磁碟上的交易紀錄（{ bad:true } ＝讀不懂）
  let closing = false;
  const lastError = new Map(); // 代號 → { code, action }
  const selfCache = new Map(); // 自檢結果
  const selfInflight = new Map();
  let gpuCache;              // undefined＝還沒查
  let gpuInflight = null;

  // 建構時就同步讀交易紀錄並鎖住它的資源：伺服器的各功能在這之後才可能啟動子行程
  const startupJob = readJob();
  if (startupJob && !startupJob.bad) maintenance.acquire(DEFS[startupJob.id].resources, 'recovery');
  if (startupJob && startupJob.bad) { pending = { bad: true }; warn('event=job-unreadable'); }

  // ---- 子行程 ----
  function workDir() {
    const d = path.join(os.tmpdir(), 'imt-lite-components-cwd');
    try { fs.mkdirSync(d, { recursive: true }); } catch { /* spawn 會回錯 */ }
    return d;
  }
  // 回 { kind: 'exit'|'timeout'|'abort'|'spawn-error', code, stdout }
  function runTool(command, args, { timeoutMs, signal, onChild, maxOutput = 4 * 1024 * 1024 } = {}) {
    return new Promise((resolve) => {
      if (signal && signal.aborted) { resolve({ kind: 'abort', code: null, stdout: '' }); return; }
      let child;
      try {
        child = spawnFn(command, args, { cwd: workDir(), env: claude.childEnv(), stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, shell: false });
      } catch {
        resolve({ kind: 'spawn-error', code: null, stdout: '' });
        return;
      }
      if (onChild && child.pid) onChild({ pid: child.pid, startedAt: now() });
      const out = [];
      let size = 0;
      let done = false;
      let kind = 'exit';
      child.stdout.on('data', (c) => { if (size < maxOutput) { out.push(c); size += c.length; } });
      child.stderr.on('data', () => { /* 丟棄（可能含路徑） */ });
      const kill = (k) => {
        if (done || kind !== 'exit') return;
        kind = k;
        Promise.resolve().then(() => killTreeFn(child, { log })).catch(() => { /* killTree 自己記警告 */ });
      };
      const timer = timeoutMs ? setTimeout(() => kill('timeout'), timeoutMs) : null;
      if (timer && timer.unref) timer.unref();
      const onAbort = () => kill('abort');
      if (signal) signal.addEventListener('abort', onAbort, { once: true });
      const finish = (k, code) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        if (signal) signal.removeEventListener('abort', onAbort);
        if (onChild) onChild(null);
        resolve({ kind: k, code, stdout: Buffer.concat(out).toString('utf8') });
      };
      child.once('error', () => { if (!child.pid) finish('spawn-error', null); });
      child.once('close', (code) => finish(kind, code));
    });
  }
  const ok = (r) => r.kind === 'exit' && r.code === 0;
  function toolError(r, code) {
    if (r.kind === 'abort') return new ComponentError('CANCELLED');
    return new ComponentError(code, r.kind === 'exit' ? `exit-${r.code}` : r.kind);
  }

  // ---- pip ----
  function pipArgs(sub) {
    const marker = typeof childMarker === 'function' ? childMarker() : null;
    return ['-I', ...(marker ? ['-X', `imt_instance=${marker}`] : []), '-m', 'pip', ...sub, '--isolated', '--disable-pip-version-check', '--no-input'];
  }
  async function pipList() {
    const r = await runTool(P.venvPython, pipArgs(['list', '--format=json']), { timeoutMs: L.pipListMs });
    if (!ok(r)) throw toolError(r, 'COMPONENT_PIP_FAILED');
    let v;
    try { v = JSON.parse(r.stdout.trim().split(/\r?\n/).pop()); } catch { throw new ComponentError('COMPONENT_PIP_FAILED', 'list-json'); }
    if (!Array.isArray(v)) throw new ComponentError('COMPONENT_PIP_FAILED', 'list-json');
    return v.filter((p) => p && typeof p.name === 'string').map((p) => ({ name: normName(p.name), version: String(p.version || '') }));
  }
  async function pipUninstall(names) {
    if (!names.length) return;
    const r = await runTool(P.venvPython, pipArgs(['uninstall', '-y', ...names]), { timeoutMs: L.pipInstallMs, onChild: recordChild });
    if (!ok(r)) throw toolError(r, 'COMPONENT_PIP_FAILED');
  }
  // 其他已安裝元件名下記的套件（還原、移除都不能動它們）
  function packagesOfOthers(id) {
    const out = new Set();
    for (const [other, r] of Object.entries(state.components)) {
      if (other === id || !Array.isArray(r.packages)) continue;
      for (const p of r.packages) if (p && typeof p.name === 'string') out.add(normName(p.name));
    }
    return out;
  }
  // 其他已安裝元件的鎖定檔裡有的套件
  function lockedByOthers(id) {
    const out = new Set();
    for (const other of Object.keys(state.components)) {
      if (other === id) continue;
      for (const p of requirements[other] || []) out.add(p.name);
    }
    return out;
  }

  // ---- 交易紀錄的寫入 ----
  let J = null; // 目前工作的交易紀錄（記憶體裡的那份；persist 寫到磁碟）
  function persist() { if (J && J.written) atomicWrite(P.job, JSON.stringify(J, null, 2)); }
  function recordChild(c) { if (J) { J.child = c; persist(); } }

  // ---- 自檢 ----
  function resourceOf(key) { return key === 'llama-server' ? 'plamo' : 'venv'; }
  async function runSelftest(key) {
    if (key === 'llama-server') return ok(await runTool(P.llamaExe, ['--version'], { timeoutMs: L.selftestMs }));
    if (!isFile(P.venvPython)) return false;
    const code = key === 'python-env' ? 'import sys' : DEFS[key].imports;
    return ok(await runTool(P.venvPython, ['-I', '-c', code], { timeoutMs: L.selftestMs }));
  }
  // 快取：同一輪 describe 的並行呼叫共用；資源被鎖（工作進行中）時不跑，用舊的快取（沒有就 null）
  function selftest(key) {
    if (selfCache.has(key)) return Promise.resolve(selfCache.get(key));
    if (maintenance.locked(resourceOf(key))) return Promise.resolve(null);
    if (selfInflight.has(key)) return selfInflight.get(key);
    const p = runSelftest(key).catch(() => false).then((v) => {
      selfInflight.delete(key);
      selfCache.set(key, v);
      return v;
    });
    selfInflight.set(key, p);
    return p;
  }

  function pyvenvHomeOk() {
    try {
      const text = fs.readFileSync(path.join(P.venv, 'pyvenv.cfg'), 'utf8');
      const m = /^\s*home\s*=\s*(.+?)\s*$/m.exec(text);
      if (!m) return false;
      const a = path.resolve(m[1]);
      const b = path.resolve(win ? P.pythonDir : path.join(P.pythonDir, 'bin'));
      return win ? a.toLowerCase() === b.toLowerCase() : a === b;
    } catch { return false; }
  }

  // 受管的 Whisper 模型資料夾完整：installed.json 記的模型是 large-v3-turbo、每個檔都在而且大小相符
  function modelComplete(dir = P.modelDir) {
    try {
      const v = JSON.parse(fs.readFileSync(path.join(dir, 'installed.json'), 'utf8'));
      if (!isPlainObject(v) || v.model !== WHISPER_MODEL || !Array.isArray(v.files) || !v.files.length) return false;
      return v.files.every((f) => isPlainObject(f) && relPathOk(f.path) && Number.isSafeInteger(f.size) && fileSize(path.join(dir, ...f.path.split('/'))) === f.size);
    } catch { return false; }
  }
  // HF 快取裡的模型（手動裝的現況：external）
  function hfModelPresent() {
    let hub = hfHubDir;
    if (!hub) {
      if (env.HF_HUB_CACHE) hub = env.HF_HUB_CACHE;
      else if (env.HF_HOME) hub = path.join(env.HF_HOME, 'hub');
      else { const home = env.USERPROFILE || env.HOME; hub = home ? path.join(home, '.cache', 'huggingface', 'hub') : null; }
    }
    if (!hub) return false;
    try {
      const snaps = path.join(hub, HF_REPO_DIR, 'snapshots');
      return fs.readdirSync(snaps).some((s) => exists(path.join(snaps, s, 'model.bin')));
    } catch { return false; }
  }

  async function gpuInfo() {
    if (gpuCache !== undefined) return gpuCache;
    if (!gpuInflight) {
      gpuInflight = Promise.resolve().then(() => execGpu({ timeoutMs: L.gpuMs })).catch(() => null).then((t) => {
        gpuCache = parseGpu(t);
        gpuInflight = null;
        return gpuCache;
      });
    }
    return gpuInflight;
  }

  // ---- 狀態判斷 ----
  async function gatherFacts() {
    const f = {
      venv: isFile(P.venvPython),
      pythonDir: exists(P.pythonDir),
      llama: isFile(P.llamaExe),
      plamo: { '2b': fileSize(P.plamoFile('2b')), '8b': fileSize(P.plamoFile('8b')) },
      managedModel: modelComplete(),
      hfModel: hfModelPresent(),
      self: {},
    };
    const tasks = [];
    if (f.venv) for (const k of ['python-env', 'image-render', 'asr']) tasks.push(selftest(k).then((v) => { f.self[k] = v; }));
    if (f.llama && state.components['llama-server']) tasks.push(selftest('llama-server').then((v) => { f.self['llama-server'] = v; }));
    const gpuP = gpuInfo();
    await Promise.all(tasks);
    f.gpu = await gpuP;
    let free = null;
    try { free = diskFree(rootDir); } catch { free = null; }
    f.diskFree = Number.isFinite(free) ? free : null;
    return f;
  }

  // 只看檔案：installed｜external｜missing｜damaged（有紀錄但檔案不完整）｜external-env（別人的 venv 缺套件）｜occupied（python\ 不是這裡裝的）
  function presenceOf(id, f, memo) {
    if (memo[id]) return memo[id];
    const rec = state.components[id] || null;
    let p;
    switch (DEFS[id].kind) {
      case 'python':
        if (f.venv) p = rec ? (f.self['python-env'] === false ? 'damaged' : 'installed') : 'external';
        else if (rec) p = 'damaged';
        else p = f.pythonDir ? 'occupied' : 'missing';
        break;
      case 'pip': {
        const envP = presenceOf('python-env', f, memo);
        // 自檢結果不明（工作進行中、資源被鎖）：有紀錄就當作還在，沒紀錄當作沒有
        const pkgs = f.self[id] === true || (f.self[id] === null && Boolean(rec));
        const model = DEFS[id].model ? { managed: f.managedModel, any: f.managedModel || f.hfModel } : null;
        if (envP === 'external') p = pkgs && (!model || model.any) ? 'external' : 'external-env';
        else if (envP === 'installed') {
          if (rec) p = pkgs && (!model || model.managed) ? 'installed' : 'damaged';
          else p = pkgs && (!model || model.any) ? 'external' : 'missing';
        } else p = rec ? 'damaged' : 'missing';
        break;
      }
      case 'zip':
        if (f.llama) p = rec ? (f.self['llama-server'] === false ? 'damaged' : 'installed') : 'external';
        else p = rec ? 'damaged' : 'missing';
        break;
      default: {
        const size = f.plamo[DEFS[id].size];
        if (size !== null) p = rec ? (Number.isSafeInteger(rec.size) && rec.size !== size ? 'damaged' : 'installed') : 'external';
        else p = rec ? 'damaged' : 'missing';
      }
    }
    memo[id] = p;
    return p;
  }

  function totalDownload(m) {
    if (!m) return null;
    return (m.downloadSize || 0) + m.files.reduce((s, x) => s + x.size, 0);
  }

  // 設定檔的三個路徑鍵有沒有蓋過受管位置（只回旗標，不回路徑）
  function effectiveOf(id) {
    let cfg = {};
    try { cfg = getConfig() || {}; } catch { cfg = {}; }
    const lv = cfg.live && typeof cfg.live === 'object' ? cfg.live : {};
    const set = (k) => typeof lv[k] === 'string' && lv[k].trim() !== '';
    if (id === 'python-env' || id === 'asr') {
      if (!set('pythonPath')) return { using: 'managed' };
      return { using: 'custom', customFound: isFile(resolvePythonPath(cfg)) };
    }
    if (id === 'llama-server') {
      if (!set('plamoServerPath')) return { using: 'managed' };
      return { using: 'custom', customFound: isFile(resolvePlamoPaths(cfg).serverPath) };
    }
    if (id === 'plamo-2b' || id === 'plamo-8b') {
      if (!set('plamoModelPath')) return { using: 'managed' };
      return { using: 'custom', customFound: isFile(resolvePlamoPaths(cfg).modelPath) };
    }
    return { using: 'managed' }; // image-render：譯圖一律用受管的 venv
  }

  // 一個元件的完整狀態（給 describe 與請求檢查共用）
  function derive(id, f, memo) {
    const def = DEFS[id];
    const m = entry(id);
    const rec = state.components[id] || null;
    const available = Boolean(m && m.available);
    const presence = presenceOf(id, f, memo);
    const blockers = [];
    const warnings = [];
    if (def.gpuHint && !f.gpu) warnings.push('NO_NVIDIA_GPU');
    const err = lastError.get(id) || null;
    const isPending = Boolean(pending && !pending.bad && pending.id === id);
    let status;
    let errorCode = err ? err.code : null;
    if (job && job.id === id) {
      status = job.action === 'remove' || (job.action === 'recover' && job.recoverAction === 'remove') ? 'removing' : 'installing';
    } else if (isPending) {
      status = 'failed';
      errorCode = errorCode || 'RECOVERY_INCOMPLETE';
    } else if (presence === 'installed' || presence === 'external') {
      status = presence;
    } else {
      if (presence === 'external-env') blockers.push('EXTERNAL_ENV');
      if (presence === 'occupied') blockers.push('TARGET_EXISTS');
      for (const d of def.deps) {
        const dp = presenceOf(d, f, memo);
        if (def.kind === 'pip' && dp === 'external') continue; // 已經由 EXTERNAL_ENV 表示
        if (dp !== 'installed' && !(def.kind !== 'pip' && dp === 'external')) blockers.push(`NEEDS_${d.toUpperCase().replace(/-/g, '_')}`);
      }
      if (def.gpu && !f.gpu) blockers.push('NO_NVIDIA_GPU');
      else if (def.gpu && m && m.minVramMb && f.gpu && Number.isFinite(f.gpu.vramMb) && f.gpu.vramMb < m.minVramMb) blockers.push('LOW_VRAM');
      if (available && f.diskFree !== null && f.diskFree < totalDownload(m) + (m.installedSize || 0) + DISK_MARGIN_BYTES) blockers.push('LOW_DISK');
      if (presence === 'damaged') { status = 'failed'; errorCode = errorCode || 'COMPONENT_DAMAGED'; }
      else if (!available) status = 'unavailable';
      else if (err && err.action === 'install' && err.code !== 'CANCELLED') status = 'failed';
      else status = blockers.length ? 'blocked' : 'missing';
    }
    const hasDependents = (DEPENDENTS[id] || []).some((d) => state.components[d]);
    const busy = Boolean(job) || Boolean(pending && (pending.bad || pending.id !== id));
    const canInstall = !busy && !stateError && available && blockers.length === 0
      && (status === 'missing' || status === 'failed');
    const canRemove = !busy && !stateError && Boolean(rec) && !hasDependents
      && (status === 'installed' || status === 'failed');
    return {
      id, status, presence, available, rec, blockers, warnings, errorCode, hasDependents, canInstall, canRemove,
    };
  }

  function publicComponent(d) {
    const m = entry(d.id);
    const out = {
      id: d.id,
      status: d.status,
      version: d.rec && typeof d.rec.version === 'string' ? d.rec.version : (m && m.version) || null,
      availableVersion: (m && m.version) || null,
      downloadSize: totalDownload(m),
      installedSize: m && Number.isSafeInteger(m.installedSize) ? m.installedSize : null,
      sourcePage: (m && m.sourcePage) || null,
      licensePage: (m && m.licensePage) || null,
      features: [...DEFS[d.id].features],
      deps: [...DEFS[d.id].deps],
      blockers: d.blockers,
      warnings: d.warnings,
      errorCode: d.errorCode,
      effective: effectiveOf(d.id),
      actions: { install: d.canInstall, remove: d.canRemove, cancel: Boolean(job && job.id === d.id && job.action === 'install' && !job.cancelRequested) },
      job: job && job.id === d.id ? publicJob() : null,
    };
    return out;
  }

  function publicJob() {
    if (!job) return null;
    return {
      id: job.id,
      action: job.action === 'recover' ? 'recover' : job.action,
      phase: job.phase,
      progress: job.progress ? { ...job.progress } : null,
      cancelRequested: job.cancelRequested,
      cancellable: job.action === 'install' && CANCELLABLE.has(job.phase),
    };
  }

  async function envInfo() {
    let claudeInfo = null;
    try { claudeInfo = typeof hooks.claudeInfo === 'function' ? await hooks.claudeInfo() : null; } catch { claudeInfo = null; }
    let free = null;
    try { free = rootDir ? diskFree(rootDir) : null; } catch { free = null; }
    return {
      node: process.version,
      claude: claudeInfo ? { found: claudeInfo.found === true, version: typeof claudeInfo.version === 'string' ? claudeInfo.version : null } : null,
      gpu: rootDir ? await gpuInfo() : null,
      diskFreeBytes: Number.isFinite(free) ? free : null,
    };
  }

  // GET /api/components 的內容
  async function describe({ recheck = false } = {}) {
    if (recheck) { selfCache.clear(); gpuCache = undefined; }
    const envOut = await envInfo();
    if (manifestError) return { manifestError: { code: manifestError.code, details: manifestError.details }, env: envOut, job: null, recovery: null, components: [] };
    const f = await gatherFacts();
    const memo = {};
    const comps = COMPONENT_IDS.map((id) => publicComponent(derive(id, f, memo)));
    return {
      manifestError: null,
      env: envOut,
      job: publicJob(),
      recovery: pending ? { id: pending.bad ? null : pending.id } : null,
      stateUnreadable: stateError,
      components: comps,
    };
  }

  // ---------------------------------------------------------------------------
  // 工作
  // ---------------------------------------------------------------------------

  const httpErr = (status, code, message, details) => new HttpError(status, code, message, details);
  const busyError = () => httpErr(409, 'COMPONENT_BUSY', '已經有一個安裝或移除在進行，請等它結束');

  function validateBody(action, body) {
    if (!isPlainObject(body)) throw httpErr(400, 'INVALID_REQUEST', '請求內容必須是 JSON 物件');
    const allowed = action === 'cancel' ? ['id'] : ['id', 'confirm'];
    for (const k of Object.keys(body)) {
      if (!allowed.includes(k)) throw httpErr(400, 'INVALID_REQUEST', action === 'cancel' ? '只接受 id' : '只接受 id 與 confirm');
    }
    if (typeof body.id !== 'string' || !COMPONENT_IDS.includes(body.id)) throw httpErr(400, 'COMPONENT_UNKNOWN', '不認得的元件代號');
    if (action !== 'cancel' && body.confirm !== true) throw httpErr(400, 'CONFIRM_REQUIRED', '需要 confirm: true');
    return body.id;
  }

  // POST install／remove／cancel。成功回 202 的內容；不行就丟 HttpError
  async function request(action, body) {
    const id = validateBody(action, body);
    if (manifestError) throw httpErr(503, 'COMPONENTS_DISABLED', '元件清單無效或找不到安裝位置，安裝與移除停用');
    if (closing) throw httpErr(503, 'SHUTTING_DOWN', '伺服器正在關閉');
    if (action === 'cancel') return cancel(id);
    if (stateError) throw httpErr(409, 'COMPONENT_STATE_UNREADABLE', '元件的安裝紀錄讀不懂，安裝與移除停用');
    if (job) throw busyError();
    if (pending && (pending.bad || pending.id !== id)) throw httpErr(409, 'COMPONENT_RECOVERY_PENDING', '另一個元件上次的工作沒有收完，請先處理它');
    const f = await gatherFacts();
    if (job) throw busyError(); // 等自檢期間別的請求已經開始
    if (closing) throw httpErr(503, 'SHUTTING_DOWN', '伺服器正在關閉');
    const d = derive(id, f, {});
    if (action === 'install' && !d.canInstall) {
      if (d.status === 'installed' || d.status === 'external') throw httpErr(409, 'COMPONENT_ALREADY_PRESENT', '這個元件已經有了');
      if (d.status === 'unavailable') throw httpErr(409, 'COMPONENT_UNAVAILABLE', '這個元件還不能自動安裝');
      if (d.blockers.length) throw httpErr(409, 'COMPONENT_BLOCKED', '前置條件不符', d.blockers.map((b) => ({ path: 'blockers', message: b })));
      throw httpErr(409, 'COMPONENT_NOT_INSTALLABLE', '這個元件現在不能安裝');
    }
    if (action === 'remove' && !d.canRemove) {
      if (d.status === 'external') throw httpErr(409, 'COMPONENT_EXTERNAL', '這個元件不是由這裡安裝的，不能在這裡移除');
      if (d.hasDependents) throw httpErr(409, 'COMPONENT_HAS_DEPENDENTS', '還有依賴它的元件，請先移除那些');
      throw httpErr(409, 'COMPONENT_NOT_INSTALLED', '這個元件沒有由這裡安裝');
    }
    const resources = DEFS[id].resources;
    if (!maintenance.acquire(resources, id)) throw busyError();
    // 上鎖後才檢查使用中：檢查完到開始改檔之間進來的啟動請求都會被鎖擋下
    let inUse = false;
    try { inUse = resources.some((r) => typeof hooks.inUse === 'function' && hooks.inUse(r)); } catch { inUse = true; }
    if (inUse) {
      maintenance.release(resources, { silent: true });
      throw httpErr(409, 'COMPONENT_IN_USE', '相關功能正在使用中（直播字幕、本機翻譯或譯圖），結束後再試');
    }
    lastError.delete(id);
    job = { id, action, phase: 'stopping', progress: null, cancelRequested: false, ctl: new AbortController(), resources };
    info(`id=${id} action=${action} event=start`);
    job.promise = runJob(job);
    return { ok: true, id, action, phase: job.phase };
  }

  function cancel(id) {
    if (!job || job.id !== id || job.action === 'recover') throw httpErr(409, 'COMPONENT_NO_JOB', '這個元件沒有進行中的安裝');
    if (job.action !== 'install') throw httpErr(409, 'COMPONENT_NOT_CANCELLABLE', '移除不能取消');
    job.cancelRequested = true;
    const immediate = CANCELLABLE.has(job.phase);
    if (immediate) job.ctl.abort();
    info(`id=${id} event=cancel-requested phase=${job.phase} deferred=${!immediate}`);
    return { ok: true, id, cancelRequested: true, deferred: !immediate };
  }

  async function setPhase(phase) {
    job.phase = phase;
    if (J) {
      J.phase = phase;
      if (!J.written && phase !== 'stopping') J.written = true;
      persist();
    }
    info(`id=${job.id} action=${job.action} phase=${phase}`);
    if (typeof testHooks.onPhase === 'function') await testHooks.onPhase(phase, { id: job.id, action: job.action });
  }
  // 安全點：記下的取消在這裡生效
  function checkpoint() { if (job.cancelRequested) throw new ComponentError('CANCELLED'); }

  async function stopIdle(resources) {
    for (const r of resources) {
      let okStop = true;
      try { okStop = typeof hooks.stopIdle === 'function' ? await hooks.stopIdle(r) : true; } catch { okStop = false; }
      if (!okStop) throw new ComponentError('COMPONENT_IN_USE', r);
    }
  }

  async function runJob(jb) {
    const t0 = now();
    J = { v: 1, id: jb.id, action: jb.action, phase: 'stopping', startedAt: new Date(now()).toISOString(), written: false, child: null };
    let crashed = false;
    let failCode = null;
    try {
      if (pending && !pending.bad && pending.id === jb.id) {
        // 上次沒收完的同一個元件：先把它收完（復原），再做這次的動作
        await recover(pending);
        pending = null;
        J = { v: 1, id: jb.id, action: jb.action, phase: 'stopping', startedAt: new Date(now()).toISOString(), written: false, child: null };
      }
      await setPhase('stopping');
      await stopIdle(jb.resources);
      checkpoint();
      if (jb.action === 'install') await runInstall(jb);
      else await runRemove(jb);
      info(`id=${jb.id} action=${jb.action} result=ok ms=${now() - t0}`);
    } catch (e) {
      if (e === CRASH) { crashed = true; return; }
      failCode = e && typeof e.code === 'string' ? e.code : 'COMPONENT_INTERNAL';
      if (!(e instanceof ComponentError)) warn(`id=${jb.id} event=unexpected-error ${e && e.name ? e.name : typeof e}`);
      warn(`id=${jb.id} action=${jb.action} result=error code=${failCode}${e && e.detail ? ` detail=${e.detail}` : ''} phase=${J.phase}`);
      try {
        await handleFailure(jb, failCode);
      } catch (e2) {
        if (e2 === CRASH) { crashed = true; return; }
        throw e2;
      }
    } finally {
      if (!crashed) {
        J = null;
        selfCache.clear();
        job = null;
        maintenance.release(jb.resources);
      }
    }
  }

  async function handleFailure(jb, code) {
    if (!J.written) { // 還沒動到磁碟（停常駐行程失敗、取消在最前面）
      if (code !== 'CANCELLED') lastError.set(jb.id, { code, action: jb.action });
      return;
    }
    if (jb.action === 'install' && J.phase !== 'committing' && J.phase !== 'cleanup') {
      try {
        await setPhase('rollback');
        await rollback(J);
        removeJobFile();
        if (code !== 'CANCELLED') lastError.set(jb.id, { code, action: 'install' });
        info(`id=${jb.id} event=rolled-back`);
        return;
      } catch (e) {
        if (e === CRASH) throw e;
        warn(`id=${jb.id} event=rollback-failed code=${e && e.code ? e.code : 'ERROR'}${e && e.detail ? ` detail=${e.detail}` : ''}`);
      }
    }
    // 收不完（還原失敗、移除到一半、狀態寫不進去）：紀錄留在磁碟上，之後再試
    pending = { ...J };
    lastError.set(jb.id, { code: code === 'CANCELLED' ? 'RECOVERY_INCOMPLETE' : code, action: jb.action });
  }

  // ---- 下載 ----
  function requestOnce(url, signal) {
    return new Promise((resolve, reject) => {
      let req;
      const onAbort = () => { if (req) req.destroy(new ComponentError('CANCELLED')); };
      try {
        req = httpsGet(url, { headers: { 'User-Agent': 'imt-lite', 'Accept-Encoding': 'identity' } }, (res) => {
          if (signal) signal.removeEventListener('abort', onAbort);
          resolve({ req, res });
        });
      } catch { reject(new ComponentError('COMPONENT_DOWNLOAD_FAILED', 'request')); return; }
      req.setTimeout(L.downloadIdleMs, () => req.destroy(new ComponentError('COMPONENT_DOWNLOAD_FAILED', 'timeout')));
      req.on('error', (e) => {
        if (signal) signal.removeEventListener('abort', onAbort);
        reject(e instanceof ComponentError ? e : new ComponentError('COMPONENT_DOWNLOAD_FAILED', e && e.code ? e.code : 'network'));
      });
      if (signal) {
        if (signal.aborted) { onAbort(); return; }
        signal.addEventListener('abort', onAbort, { once: true });
      }
    });
  }

  // 下載一個檔到 dest（.part 寫完、大小與雜湊都對才改名成 dest）；任何失敗都刪 .part
  async function download(file, dest, { signal, onBytes }) {
    const part = `${dest}.part`;
    rm(part);
    try {
      let url = file.url;
      for (let hop = 0; ; hop++) {
        if (!downloadUrlOk(url)) throw new ComponentError('COMPONENT_REDIRECT_BLOCKED', 'host');
        if (signal && signal.aborted) throw new ComponentError('CANCELLED');
        const { req, res } = await requestOnce(url, signal);
        const status = res.statusCode;
        if ([301, 302, 303, 307, 308].includes(status)) {
          res.resume();
          const loc = res.headers.location;
          if (!loc || hop >= MAX_REDIRECTS) throw new ComponentError('COMPONENT_DOWNLOAD_FAILED', 'redirect');
          let next;
          try { next = new URL(loc, url).href; } catch { throw new ComponentError('COMPONENT_DOWNLOAD_FAILED', 'redirect'); }
          if (!downloadUrlOk(next)) throw new ComponentError('COMPONENT_REDIRECT_BLOCKED', 'host');
          url = next;
          continue;
        }
        if (status !== 200) { res.resume(); throw new ComponentError('COMPONENT_DOWNLOAD_FAILED', `status-${status}`); }
        const declared = Number(res.headers['content-length']);
        if (res.headers['content-length'] !== undefined && Number.isFinite(declared) && declared !== file.size) {
          res.resume();
          throw new ComponentError('COMPONENT_HASH_MISMATCH', 'length');
        }
        const hash = crypto.createHash('sha256');
        let bytes = 0;
        const meter = new Transform({
          transform(chunk, _enc, cb) {
            bytes += chunk.length;
            if (bytes > file.size) { cb(new ComponentError('COMPONENT_HASH_MISMATCH', 'size')); return; }
            hash.update(chunk);
            if (onBytes) onBytes(chunk.length);
            cb(null, chunk);
          },
        });
        fs.mkdirSync(path.dirname(part), { recursive: true });
        await new Promise((resolve, reject) => {
          const onAbort = () => req.destroy(new ComponentError('CANCELLED'));
          if (signal) signal.addEventListener('abort', onAbort, { once: true });
          pipeline(res, meter, fs.createWriteStream(part), (e) => {
            if (signal) signal.removeEventListener('abort', onAbort);
            if (!e) { resolve(); return; }
            if (signal && signal.aborted) { reject(new ComponentError('CANCELLED')); return; }
            reject(e instanceof ComponentError ? e : new ComponentError('COMPONENT_DOWNLOAD_FAILED', e && e.code ? e.code : 'stream'));
          });
        });
        if (bytes !== file.size || hash.digest('hex') !== file.sha256) throw new ComponentError('COMPONENT_HASH_MISMATCH', bytes !== file.size ? 'size' : 'sha256');
        fs.renameSync(part, dest);
        return;
      }
    } catch (e) {
      try { rm(part); } catch { /* 下面照樣丟原本的錯 */ }
      throw e;
    }
  }

  const downloadPath = (id, name) => path.join(P.downloads, `${id}-${name}`);
  async function downloadAll(id, files) {
    const total = files.reduce((s, f) => s + f.size, 0);
    job.progress = { done: 0, total };
    const out = {};
    for (const f of files) {
      checkpoint();
      const dest = downloadPath(id, f.name);
      await download(f, dest, { signal: job.ctl.signal, onBytes: (n) => { job.progress.done += n; } });
      info(`id=${id} event=downloaded bytes=${f.size}`);
      out[f.name] = dest;
    }
    job.progress = null;
    return out;
  }
  function clearDownloads(id) {
    let names = [];
    try { names = fs.readdirSync(P.downloads); } catch { return; }
    for (const n of names) if (n.startsWith(`${id}-`)) rm(path.join(P.downloads, n));
  }

  // ---- 換資料夾／換檔（.new → 目標；舊的先改名成 .old，提交後才刪）----
  function swapIn(t) {
    const a = abs(t.path);
    t.swapped = true;
    persist();
    if (exists(a)) fs.renameSync(a, `${a}.old`);
    if (typeof testHooks.afterOldRenamed === 'function') testHooks.afterOldRenamed(t.path);
    fs.renameSync(`${a}.new`, a);
  }
  // 還原一個目標：刪 .new；有 .old → 目標換回舊的；沒有 .old、目標原本不存在而且已經換上 → 刪掉
  function revertTarget(t) {
    const a = abs(t.path);
    rm(`${a}.new`);
    if (exists(`${a}.old`)) {
      if (exists(a)) rm(a);
      fs.renameSync(`${a}.old`, a);
    } else if (t.swapped && !t.existed && exists(a)) {
      rm(a);
    }
  }
  function addTarget(absPath, kind) {
    const t = { path: rel(absPath), kind, existed: exists(absPath), swapped: false };
    J.targets = [...(J.targets || []), t];
    persist();
    return t;
  }

  // ---- 安裝 ----
  async function runInstall(jb) {
    const id = jb.id;
    const def = DEFS[id];
    const m = entry(id);
    // pip 元件：venv 裡已經有、但版本和鎖定檔不同的套件 → 什麼都不下載、不裝就失敗（交易紀錄還沒寫，不用還原）
    if (def.kind === 'pip') checkPins(id, await pipList());
    checkpoint();
    await setPhase('download');
    fs.mkdirSync(P.downloads, { recursive: true });
    const files = await downloadAll(id, m.files);
    if (def.kind === 'pip') {
      checkpoint();
      await setPhase('pip-download');
      await pipDownload(id, m);
    }
    checkpoint();
    if (def.kind === 'python') await installPython(m, files);
    else if (def.kind === 'pip') {
      await pipInstall(id, m);
      if (def.model) { checkpoint(); await placeModel(m, files); }
    } else if (def.kind === 'zip') await extractZips(m, files);
    else await placeFile(id, files[m.files[0].name]);
    checkpoint();
    await setPhase('selftest');
    if (!(await installSelftest(id, m))) throw new ComponentError('COMPONENT_SELFTEST_FAILED');
    checkpoint();
    J.commit = buildRecord(id, m);
    await setPhase('committing');
    commitInstall(id, J.commit, J);
    await setPhase('cleanup');
    cleanupAfter(J);
    removeJobFile();
  }

  async function pipDownload(id, m) {
    const wheels = downloadPath(id, 'wheels');
    rm(wheels);
    fs.mkdirSync(wheels, { recursive: true });
    const req = path.join(requirementsDir, m.requirements);
    const r = await runTool(P.venvPython, pipArgs(['download', '--require-hashes', '--only-binary=:all:', '--no-deps', '-r', req, '-d', wheels]),
      { timeoutMs: L.pipDownloadMs, signal: job.ctl.signal, onChild: recordChild });
    if (!ok(r)) throw toolError(r, 'COMPONENT_PIP_FAILED');
  }

  // 還原只會解除安裝「新增」的套件、不會把換掉的版本換回來，所以安裝絕不能替換既有套件的版本：
  // venv 裡已經有、版本和這個元件鎖定檔不同的套件（不管是哪個元件裝的、還是本來就在）→ COMPONENT_PIN_CONFLICT
  function checkPins(id, installed) {
    const have = new Map(installed.map((p) => [normName(p.name), p.version]));
    const conflict = (requirements[id] || []).find((p) => have.has(p.name) && !sameVersion(have.get(p.name), p.version));
    if (conflict) throw new ComponentError('COMPONENT_PIN_CONFLICT', conflict.name);
  }

  async function pipInstall(id, m) {
    // 安裝前的套件清單先寫進紀錄，才開始改環境（中斷時復原照它解除安裝新增的套件）
    J.pipBefore = await pipList();
    checkPins(id, J.pipBefore); // 下載前檢查過；venv 在工作期間被鎖住，這裡只是保險（擋下時還沒改環境，還原不會動任何套件）
    await setPhase('pip-install');
    const req = path.join(requirementsDir, m.requirements);
    const r = await runTool(P.venvPython, pipArgs(['install', '--no-index', '--find-links', downloadPath(id, 'wheels'), '--require-hashes', '--no-deps', '-r', req]),
      { timeoutMs: L.pipInstallMs, onChild: recordChild });
    if (!ok(r)) throw toolError(r, 'COMPONENT_PIP_FAILED');
    const after = await pipList();
    const before = new Set(J.pipBefore.map((p) => p.name));
    const prev = state.components[id] && Array.isArray(state.components[id].packages) ? state.components[id].packages : [];
    const added = after.filter((p) => !before.has(p.name));
    const merged = new Map(prev.map((p) => [normName(p.name), { name: normName(p.name), version: String(p.version || '') }]));
    for (const p of added) merged.set(p.name, p);
    J.added = [...merged.values()];
    persist();
  }

  async function installPython(m, files) {
    const f = m.files[0];
    const installer = path.join(P.pkg, f.name);
    const repair = Boolean(state.components['python-env']) && isFile(P.pythonExe);
    J.python = { installer: rel(installer), installerCreated: !exists(installer), installerRan: false, venvCreated: false, pythonDirCreated: !exists(P.pythonDir) };
    persist();
    fs.mkdirSync(P.pkg, { recursive: true });
    fs.renameSync(files[f.name], installer);
    if (!repair) {
      J.python.installerRan = true;
      await setPhase('python-install');
      const args = ['/quiet', 'InstallAllUsers=0', `TargetDir=${P.pythonDir}`, 'PrependPath=0', 'AppendPath=0', 'Include_launcher=0',
        'InstallLauncherAllUsers=0', 'Include_tcltk=0', 'Include_doc=0', 'Include_test=0', 'Include_pip=1', 'Shortcuts=0', 'AssociateFiles=0'];
      const r = await runTool(installer, args, { timeoutMs: L.installerMs, onChild: recordChild });
      if (!ok(r) || !isFile(P.pythonExe)) throw toolError(r.kind === 'exit' && r.code === 0 ? { kind: 'exit', code: 'no-python' } : r, 'COMPONENT_INSTALLER_FAILED');
    }
    checkpoint();
    J.python.venvCreated = !exists(P.venv);
    await setPhase('venv');
    const r = await runTool(P.pythonExe, ['-I', '-m', 'venv', P.venv], { timeoutMs: L.venvMs, onChild: recordChild });
    if (!ok(r) || !isFile(P.venvPython)) throw toolError(r.kind === 'exit' && r.code === 0 ? { kind: 'exit', code: 'no-venv' } : r, 'COMPONENT_VENV_FAILED');
  }

  async function placeModel(m, files) {
    const t = addTarget(P.modelDir, 'dir');
    await setPhase('place');
    const nw = `${P.modelDir}.new`;
    rm(nw);
    fs.mkdirSync(nw, { recursive: true });
    const list = [];
    for (const f of m.files) {
      const dest = path.join(nw, ...f.target.split('/'));
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.renameSync(files[f.name], dest);
      list.push({ path: f.target, size: f.size });
    }
    fs.writeFileSync(path.join(nw, 'installed.json'), JSON.stringify({ model: WHISPER_MODEL, files: list }, null, 2));
    await setPhase('swap');
    swapIn(t);
  }

  async function tarList(zip) {
    const r = await runTool(tarCommand, ['-tf', zip], { timeoutMs: L.tarMs, maxOutput: 16 * 1024 * 1024 });
    if (!ok(r)) throw toolError(r, 'COMPONENT_BAD_ARCHIVE');
    return r.stdout.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  }

  async function extractZips(m, files) {
    const t = addTarget(P.llamaDir, 'dir');
    await setPhase('extract');
    const nw = `${P.llamaDir}.new`;
    rm(nw);
    // 先全部列一次：任何一個壓縮檔有逃逸的路徑就整個拒絕，還沒解任何東西
    for (const f of m.files) {
      const entries = await tarList(files[f.name]);
      if (!entries.length || entries.some(badArchiveEntry)) throw new ComponentError('COMPONENT_BAD_ARCHIVE', 'entry');
    }
    fs.mkdirSync(nw, { recursive: true });
    for (const f of m.files) {
      const r = await runTool(tarCommand, ['-xf', files[f.name], '-C', nw], { timeoutMs: L.tarMs, onChild: recordChild });
      if (!ok(r)) throw toolError(r, 'COMPONENT_EXTRACT_FAILED');
    }
    if (hasLink(nw)) throw new ComponentError('COMPONENT_BAD_ARCHIVE', 'link');
    await setPhase('swap');
    swapIn(t);
  }

  async function placeFile(id, downloaded) {
    const target = P.plamoFile(DEFS[id].size);
    const t = addTarget(target, 'file');
    await setPhase('place');
    fs.mkdirSync(path.dirname(target), { recursive: true });
    rm(`${target}.new`);
    fs.renameSync(downloaded, `${target}.new`);
    await setPhase('swap');
    swapIn(t);
  }

  async function installSelftest(id, m) {
    switch (id) {
      case 'python-env': return (await runSelftest('python-env')) && pyvenvHomeOk();
      case 'image-render': return runSelftest('image-render');
      case 'asr': return (await runSelftest('asr')) && modelComplete();
      case 'llama-server': return runSelftest('llama-server');
      default: return fileSize(P.plamoFile(DEFS[id].size)) === m.files[0].size;
    }
  }

  function buildRecord(id, m) {
    const r = { version: m.version, installedAt: new Date(now()).toISOString() };
    if (DEFS[id].kind === 'pip') r.packages = J.added || [];
    if (DEFS[id].kind === 'python') r.python = { installer: J.python.installer, pythonDirCreated: J.python.pythonDirCreated };
    if (DEFS[id].kind === 'file') r.size = m.files[0].size;
    return r;
  }

  function commitInstall(id, record, j) {
    state.components[id] = record;
    // 新建的 venv 是空的：舊的套件紀錄（venv 被刪掉後留下的）作廢
    if (id === 'python-env' && j && j.python && j.python.venvCreated) {
      for (const k of DEPENDENTS['python-env']) delete state.components[k];
    }
    writeState();
  }

  function cleanupAfter(j) {
    for (const t of j.targets || []) { const a = abs(t.path); rm(`${a}.old`); rm(`${a}.new`); }
    clearDownloads(j.id);
  }

  // ---- 還原（安裝失敗、取消、啟動時的復原共用）----
  async function rollback(j) {
    const fails = [];
    const step = async (name, fn) => {
      try { await fn(); } catch (e) { if (e === CRASH) throw e; fails.push(name); }
    };
    await step('downloads', () => clearDownloads(j.id));
    if (Array.isArray(j.pipBefore)) await step('pip', () => revertPip(j));
    if (j.python) await step('python', () => revertPython(j));
    for (const t of j.targets || []) await step('target', () => revertTarget(t));
    if (fails.length) throw new ComponentError('RECOVERY_INCOMPLETE', fails.join(','));
  }

  // 解除安裝「現在有、安裝前沒有、也沒記在其他元件名下」的套件
  async function revertPip(j) {
    if (!isFile(P.venvPython)) return;
    const before = new Set(j.pipBefore.map((p) => normName(p.name)));
    const others = packagesOfOthers(j.id);
    const nowList = await pipList();
    const extra = nowList.map((p) => p.name).filter((n) => !before.has(n) && !others.has(n));
    await pipUninstall(extra);
    const left = (await pipList()).map((p) => p.name).filter((n) => extra.includes(n));
    if (left.length) throw new ComponentError('COMPONENT_PIP_FAILED', 'left');
  }

  async function uninstallPython(installerRel) {
    if (!installerRel) throw new ComponentError('COMPONENT_INSTALLER_MISSING');
    const installer = abs(installerRel);
    if (!isFile(installer)) throw new ComponentError('COMPONENT_INSTALLER_MISSING');
    const r = await runTool(installer, ['/uninstall', '/quiet'], { timeoutMs: L.installerMs, onChild: recordChild });
    if (!ok(r)) throw toolError(r, 'COMPONENT_UNINSTALL_FAILED');
  }

  async function revertPython(j) {
    const py = j.python;
    if (py.venvCreated) rm(P.venv);
    if (py.installerRan && (isFile(P.pythonExe) || exists(P.pythonDir))) {
      if (isFile(P.pythonExe)) await uninstallPython(py.installer);
      if (py.pythonDirCreated) rm(P.pythonDir);
    }
    if (py.installerCreated && py.installer) rm(abs(py.installer));
  }

  // ---- 移除 ----
  async function runRemove(jb) {
    const id = jb.id;
    const def = DEFS[id];
    const rec = state.components[id] || {};
    const plan = { kind: def.kind };
    if (def.kind === 'python') {
      plan.installer = rec.python && typeof rec.python.installer === 'string' ? rec.python.installer : null;
      plan.pythonDirCreated = Boolean(rec.python && rec.python.pythonDirCreated);
      // 安裝程式不見了：什麼都不動，回報（頁面給手動移除的說明；不硬刪資料夾）
      if (isFile(P.pythonExe) && (!plan.installer || !isFile(abs(plan.installer)))) throw new ComponentError('COMPONENT_INSTALLER_MISSING');
    }
    if (def.kind === 'pip') {
      // 只移除這個元件獨有、而且其他已安裝元件的紀錄與鎖定檔裡都沒有的套件
      const others = packagesOfOthers(id);
      const locked = lockedByOthers(id);
      plan.packages = (Array.isArray(rec.packages) ? rec.packages : []).map((p) => normName(p.name)).filter((n) => !others.has(n) && !locked.has(n));
    }
    J.remove = plan;
    await setPhase('removing');
    await doRemove(J);
    await setPhase('committing');
    delete state.components[id];
    writeState();
    removeJobFile();
  }

  function removeTarget(a) {
    if (exists(a)) fs.renameSync(a, `${a}.old`);
    rm(`${a}.old`);
  }

  // 冪等：中斷後重跑會把剩下的做完
  async function doRemove(j) {
    const plan = j.remove || {};
    switch (DEFS[j.id].kind) {
      case 'python':
        if (isFile(P.pythonExe)) await uninstallPython(plan.installer);
        rm(P.venv);
        if (plan.pythonDirCreated) rm(P.pythonDir);
        if (plan.installer) rm(abs(plan.installer));
        break;
      case 'pip':
        if (isFile(P.venvPython) && Array.isArray(plan.packages) && plan.packages.length) {
          const present = new Set((await pipList()).map((p) => p.name));
          await pipUninstall(plan.packages.filter((n) => present.has(n)));
        }
        if (DEFS[j.id].model) removeTarget(P.modelDir);
        break;
      case 'zip':
        removeTarget(P.llamaDir);
        break;
      default:
        removeTarget(P.plamoFile(DEFS[j.id].size));
    }
  }

  // ---- 復原 ----
  async function processAlive(c) {
    if (!c || !Number.isInteger(c.pid)) return false;
    const list = listProcesses || require('./instance').defaultListProcesses;
    if (typeof list !== 'function') {
      try { process.kill(c.pid, 0); return true; } catch { return false; }
    }
    let procs;
    try { procs = await list(); } catch { return true; } // 列不出來：當成還活著（等、再結束），不冒險
    const p = procs.find((x) => x.pid === c.pid);
    if (!p) return false;
    if (!Number.isFinite(p.createdAt) || !Number.isFinite(c.startedAt)) return true;
    return Math.abs(p.createdAt - c.startedAt) <= 5000;
  }
  // 紀錄裡的子行程還活著（pid＋啟動時間相符）→ 先等它結束，等不到就結束它
  async function settleChild(j) {
    if (!j.child) return;
    const end = now() + L.recoveryWaitMs;
    while (await processAlive(j.child)) {
      if (now() >= end) {
        const kill = killProcess || ((pid) => new Promise((r) => {
          if (process.platform === 'win32') childProcess.execFile('taskkill', ['/PID', String(pid), '/F'], { windowsHide: true, timeout: 10000 }, () => r());
          else { try { process.kill(pid, 'SIGKILL'); } catch { /* 已不在 */ } r(); }
        }));
        await kill(j.child.pid);
        await new Promise((r) => setTimeout(r, L.recoveryPollMs));
        if (await processAlive(j.child)) throw new ComponentError('RECOVERY_INCOMPLETE', 'child');
        break;
      }
      await new Promise((r) => setTimeout(r, L.recoveryPollMs));
    }
    j.child = null;
  }

  async function recover(j) {
    info(`id=${j.id} action=${j.action} event=recover phase=${j.phase}`);
    const prevJ = J;
    J = { ...j, written: true };
    try {
      await settleChild(J);
      if (J.action === 'install') {
        if ((J.phase === 'committing' || J.phase === 'cleanup') && J.commit) {
          commitInstall(J.id, J.commit, J);
          cleanupAfter(J);
        } else {
          await rollback(J);
        }
      } else {
        await doRemove(J);
        delete state.components[J.id];
        writeState();
      }
      removeJobFile();
      info(`id=${j.id} event=recovered`);
    } finally {
      J = prevJ;
    }
  }

  // 沒有交易紀錄時：上次留下的 .part、暫存的 wheel、.new 都是半成品，刪掉
  function cleanupStray() {
    try {
      for (const n of fs.readdirSync(P.downloads)) rm(path.join(P.downloads, n));
    } catch { /* 沒有資料夾 */ }
    for (const a of [P.modelDir, P.llamaDir, P.plamoFile('2b'), P.plamoFile('8b')]) {
      try { if (exists(`${a}.new`)) rm(`${a}.new`); } catch { /* 下次再清 */ }
    }
  }

  // 伺服器啟動時呼叫一次：復原（有交易紀錄時）或清殘留
  let startPromise = null;
  function start() {
    if (startPromise) return startPromise;
    startPromise = (async () => {
      if (!P) return;
      if (!startupJob) { cleanupStray(); return; }
      if (startupJob.bad) return;
      const resources = DEFS[startupJob.id].resources;
      job = { id: startupJob.id, action: 'recover', recoverAction: startupJob.action, phase: 'recovering', progress: null, cancelRequested: false, ctl: new AbortController(), resources };
      try {
        await recover(startupJob);
      } catch (e) {
        if (e === CRASH) return;
        pending = { ...startupJob };
        lastError.set(startupJob.id, { code: 'RECOVERY_INCOMPLETE', action: startupJob.action });
        warn(`id=${startupJob.id} event=recover-failed code=${e && e.code ? e.code : 'ERROR'}${e && e.detail ? ` detail=${e.detail}` : ''}`);
      } finally {
        job = null;
        selfCache.clear();
        maintenance.release(resources);
      }
    })();
    return startPromise;
  }

  // 伺服器關機：取消進行中的安裝（不能取消的階段等到安全點）；回傳的 promise 在工作結束時完成
  function close() {
    closing = true;
    if (job && job.action === 'install') {
      job.cancelRequested = true;
      if (CANCELLABLE.has(job.phase)) job.ctl.abort();
    }
    return Promise.allSettled([job && job.promise, startPromise].filter(Boolean)).then(() => undefined);
  }

  return {
    describe, request, start, close,
    maintenance,
    manifestError: () => manifestError,
    _job: () => job,
    _state: () => state,
    _paths: () => P,
    _jobPromise: () => (job && job.promise) || null,
  };
}

module.exports = {
  COMPONENT_IDS,
  RESOURCES,
  DEFS,
  ALLOWED_HOSTS,
  ALLOWED_HOST_SUFFIXES,
  MAINTENANCE_MESSAGE,
  WHISPER_MODEL,
  CANCELLABLE,
  CRASH,
  hostAllowed,
  downloadUrlOk,
  relPathOk,
  parseRequirements,
  validateManifest,
  badArchiveEntry,
  parseGpu,
  defaultRoot,
  createMaintenance,
  createComponents,
};
