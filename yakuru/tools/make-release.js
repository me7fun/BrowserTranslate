#!/usr/bin/env node
'use strict';
// 打包工具（開發用；plans/imt-lite-dist-stage3.md 3b）：照白名單把執行需要的檔放進 yakuru-<版本>.zip，再寫 SHA256SUMS.txt。
//
//
//

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');

const DOCS_3C = Object.freeze(['LICENSE', 'README.md', 'THIRD-PARTY.md']);

const REQUIRED_FILES = Object.freeze([
  ...['server.js', 'instance.js', 'config.js', 'security.js', 'data-dir.js', 'component-paths.js', 'components.js',
    'settings.html', 'components-manifest.json',
    'components/requirements-asr.txt', 'components/requirements-image.txt', 'components/requirements-manga.txt',
    'tray/ImtTray.cs', 'tray/imt-tray.ps1', 'tray/imt-tray.vbs', 'tray/tray-icon.ps1',
    'assets/yakuru.ico', 'assets/icon-16.png', 'assets/icon-20.png', 'assets/icon-24.png', 'assets/icon-32.png',
    'render/image_render.py', 'render/image_split.py', 'render/manga_detect.py', 'render/manga_render.py', 'live/whisper_worker.py',
    // 漫畫本機翻譯（plans/yakuru-manga-local.md）：常駐 worker 與它的套件（worker 把 render\ 加進匯入路徑再 import mangalocal.*）
    'render/manga_local_worker.py',
    ...['__init__', 'detect', 'boxes', 'classify', 'ocr', 'erase', 'lama_net', 'draw', 'ruby', 'strips', 'join'].map((m) => `render/mangalocal/${m}.py`),
    'install.ps1', 'uninstall.ps1', 'install.cmd', 'uninstall.cmd', 'launch.vbs', 'register.ps1', 'uninstall-entry.ps1', 'uninstall.vbs',
  ].map((f) => ({ to: f, from: `yakuru/${f}` })),
  ...DOCS_3C.map((f) => ({ to: f, from: f })),
].map(Object.freeze));

const GLOBS = Object.freeze([
  Object.freeze({ dir: '', from: 'yakuru', ext: '.js' }),
  Object.freeze({ dir: 'prompts', from: 'yakuru/prompts', ext: '.md' }),
]);

const USERSCRIPT = Object.freeze({ to: 'userscript/translate.user.js', from: 'yakuru/userscript/translate.user.js' });
const PRODUCT_VERSION_SOURCE = 'yakuru/package.json';

const MANIFEST_NAME = 'release.json';
const SETUP_SCRIPT = 'yakuru/installer/yakuru.iss';
// release.json 的 updater：這一版的系統匣會處理更新交易（update.json 的 staged，plans/imt-lite-dist-stage3.md 3d）。
const UPDATER_PROTOCOL = 1;
const VERSION_RE = /^\d+\.\d+\.\d+$/;

const toFs = (base, rel) => path.join(base, ...rel.split('/'));

function isFile(p) {
  try { return fs.statSync(p).isFile(); } catch { return false; }
}

function readScriptVersion(text) {
  const head = /^\/\/\s*@version\s+(\S+)\s*$/m.exec(text);
  const code = /^const VERSION = '([^']*)';/m.exec(text);
  const problems = [];
  if (!head) problems.push('腳本標頭找不到 @version');
  if (!code) problems.push("腳本裡找不到 const VERSION = '…';");
  const version = head ? head[1] : null;
  if (head && !VERSION_RE.test(version)) problems.push(`腳本版本格式不對（要 x.y.z）：${version}`);
  if (head && code && head[1] !== code[1]) problems.push(`@version（${head[1]}）和 VERSION（${code[1]}）不一致`);
  return { version: problems.length ? null : version, problems };
}

function readProductVersion(text) {
  let pkg;
  try {
    pkg = JSON.parse(String(text).replace(/^﻿/, ''));
  } catch (e) {
    return { version: null, problems: [`${PRODUCT_VERSION_SOURCE} 不是合法的 JSON：${e.message}`] };
  }
  const v = pkg && typeof pkg === 'object' ? pkg.version : undefined;
  if (v === undefined || v === null || v === '') return { version: null, problems: [`${PRODUCT_VERSION_SOURCE} 沒有 version（程式版本）`] };
  if (typeof v !== 'string' || !VERSION_RE.test(v)) return { version: null, problems: [`程式版本格式不對（${PRODUCT_VERSION_SOURCE} 的 version 要 x.y.z）：${JSON.stringify(v)}`] };
  return { version: v, problems: [] };
}

function expandWhitelist(repoRoot) {
  const files = [];
  const missing = [];
  const seen = new Set();
  const add = (to, from) => { if (!seen.has(to)) { seen.add(to); files.push({ to, from }); } };
  for (const f of REQUIRED_FILES) {
    if (isFile(toFs(repoRoot, f.from))) add(f.to, f.from);
    else missing.push(f.to);
  }
  if (isFile(toFs(repoRoot, USERSCRIPT.from))) add(USERSCRIPT.to, USERSCRIPT.from);
  else missing.push(USERSCRIPT.to);
  for (const g of GLOBS) {
    let names = [];
    try { names = fs.readdirSync(toFs(repoRoot, g.from)); } catch { }
    let matched = 0;
    for (const n of names.sort()) {
      if (!n.endsWith(g.ext) || !isFile(path.join(toFs(repoRoot, g.from), n))) continue;
      matched++;
      add(g.dir ? `${g.dir}/${n}` : n, `${g.from}/${n}`);
    }
    if (!matched) missing.push(`${g.dir ? `${g.dir}/` : ''}*${g.ext}`);
  }
  files.sort((a, b) => (a.to < b.to ? -1 : a.to > b.to ? 1 : 0));
  return { files, missing };
}

function privatePatterns() {
  const pats = [/[A-Za-z]:(?:\\{1,2}|\/)Users(?:\\{1,2}|\/)/i];
  const home = os.homedir();
  if (home && home.length > 3) {
    const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const parts = home.split(/[\\/]+/).filter(Boolean).map(esc);
    pats.push(new RegExp(parts.join('(?:\\\\{1,2}|/)'), 'i'));
  }
  return pats;
}

function checkPrivateStrings(text) {
  const hits = [];
  for (const re of privatePatterns()) {
    const m = re.exec(text);
    if (m) hits.push(m[0]);
  }
  return hits;
}

function compareListing(actual, expected) {
  const a = new Map(actual.map((f) => [f.path, f.size]));
  const e = new Map(expected.map((f) => [f.path, f.size]));
  const problems = [];
  for (const [p] of a) if (!e.has(p)) problems.push(`zip 裡多了白名單以外的檔：${p}`);
  for (const [p, size] of e) {
    if (!a.has(p)) problems.push(`zip 裡少了：${p}`);
    else if (a.get(p) !== size) problems.push(`大小不符：${p}（zip ${a.get(p)}，清單 ${size}）`);
  }
  return problems;
}

function listFiles(dir, prefix = '') {
  const out = [];
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const relp = prefix ? `${prefix}/${ent.name}` : ent.name;
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) out.push(...listFiles(full, relp));
    else out.push({ path: relp, size: fs.statSync(full).size });
  }
  return out.sort((x, y) => (x.path < y.path ? -1 : x.path > y.path ? 1 : 0));
}

function tarExe() {
  return path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe');
}

function findIscc(env = process.env) {
  if (env.ISCC) {
    return isFile(env.ISCC) ? { path: env.ISCC } : { error: `環境變數 ISCC 指的檔不存在：${env.ISCC}（要先安裝 Inno Setup 7，或把 ISCC 指到它的 ISCC.exe）` };
  }
  const cands = [];
  if (env.LOCALAPPDATA) cands.push(path.join(env.LOCALAPPDATA, 'Programs', 'Inno Setup 7', 'ISCC.exe'));
  if (env.ProgramFiles) cands.push(path.join(env.ProgramFiles, 'Inno Setup 7', 'ISCC.exe'));
  if (env['ProgramFiles(x86)']) cands.push(path.join(env['ProgramFiles(x86)'], 'Inno Setup 7', 'ISCC.exe'));
  const hit = cands.find(isFile);
  if (hit) return { path: hit };
  return { error: `找不到 Inno Setup 7 的 ISCC.exe（--setup 要先安裝 Inno Setup 7；找過：${cands.join('、') || '（沒有可找的位置）'}；也可以用環境變數 ISCC 指定）` };
}

function fail(message, problems) {
  const e = new Error(`${message}\n${problems.map((p) => `  - ${p}`).join('\n')}`);
  e.problems = problems;
  return e;
}

function gitDirty(repoRoot) {
  try {
    const out = execFileSync('git', ['status', '--porcelain', '--untracked-files=normal'], { cwd: repoRoot, encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    return out.trim() ? `工作區有未提交的修改（先 commit，或測試時用 --allow-dirty）：\n${out.trim()}` : null;
  } catch (e) {
    return `讀不到 git 狀態（不是 git 工作區？測試時用 --allow-dirty）：${e.message.split('\n')[0]}`;
  }
}

function buildRelease({ repoRoot = path.resolve(__dirname, '..', '..'), outDir, allowDirty = false, setup = false, env = process.env, hooks = {} } = {}) {
  repoRoot = path.resolve(repoRoot);
  outDir = path.resolve(outDir || path.join(repoRoot, 'dist'));

  const pre = [];
  if (!allowDirty) {
    const d = gitDirty(repoRoot);
    if (d) pre.push(d);
  }
  let version = null;
  if (isFile(toFs(repoRoot, PRODUCT_VERSION_SOURCE))) {
    const v = readProductVersion(fs.readFileSync(toFs(repoRoot, PRODUCT_VERSION_SOURCE), 'utf8'));
    version = v.version;
    pre.push(...v.problems);
  } else {
    pre.push(`找不到 ${PRODUCT_VERSION_SOURCE}（程式版本的來源）`);
  }
  let scriptVersion = null;
  if (isFile(toFs(repoRoot, USERSCRIPT.from))) {
    const v = readScriptVersion(fs.readFileSync(toFs(repoRoot, USERSCRIPT.from), 'utf8'));
    scriptVersion = v.version;
    pre.push(...v.problems);
  }
  const { files, missing } = expandWhitelist(repoRoot);
  const missingDocs = missing.filter((m) => DOCS_3C.includes(m));
  const missingOther = missing.filter((m) => !DOCS_3C.includes(m));
  for (const m of missingOther) pre.push(`白名單上的檔不存在：${m}`);
  if (missingDocs.length) pre.push(`3c 的文件還沒寫（repo 根目錄要有這幾個檔才能打包）：${missingDocs.join('、')}`);
  let iscc = null;
  if (setup) {
    const f = findIscc(env);
    if (f.error) pre.push(f.error); else iscc = f.path;
    if (!isFile(toFs(repoRoot, SETUP_SCRIPT))) pre.push(`找不到 setup.exe 的腳本：${SETUP_SCRIPT}`);
  }
  if (pre.length) throw fail('打包前檢查沒過：', pre);

  const staging = fs.mkdtempSync(path.join(os.tmpdir(), 'yakuru-release-'));
  const extract = fs.mkdtempSync(path.join(os.tmpdir(), 'yakuru-release-check-'));
  const zipName = `yakuru-${version}.zip`;
  const zipPath = path.join(outDir, zipName);
  const sumsPath = path.join(outDir, 'SHA256SUMS.txt');
  const tmpZip = path.join(outDir, `.${zipName}.tmp`);
  const tmpSums = path.join(outDir, '.SHA256SUMS.txt.tmp');
  const setupName = `yakuru-setup-${version}.exe`;
  const setupPath = path.join(outDir, setupName);
  const tmpSetupBase = `.yakuru-setup-${version}-tmp`;
  const tmpSetup = path.join(outDir, `${tmpSetupBase}.exe`);
  const runIscc = typeof hooks.runIscc === 'function' ? hooks.runIscc
    : (exe, args) => execFileSync(exe, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  const runTar = typeof hooks.runTar === 'function' ? hooks.runTar
    : (args) => execFileSync(tarExe(), args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  try {
    for (const f of files) {
      const dest = toFs(staging, f.to);
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.copyFileSync(toFs(repoRoot, f.from), dest);
    }
    const manifestFiles = files.map((f) => ({ path: f.to, size: fs.statSync(toFs(staging, f.to)).size }));
    const manifest = { schema: 1, version, scriptVersion, updater: UPDATER_PROTOCOL, files: manifestFiles };
    fs.writeFileSync(path.join(staging, MANIFEST_NAME), `${JSON.stringify(manifest, null, 2)}\n`);
    if (typeof hooks.beforeZip === 'function') hooks.beforeZip(staging);

    fs.mkdirSync(outDir, { recursive: true });
    fs.rmSync(tmpZip, { force: true });
    fs.rmSync(tmpSums, { force: true });
    const listPath = path.join(extract, '..', `${path.basename(extract)}.list`);
    fs.writeFileSync(listPath, `${listFiles(staging).map((f) => f.path).join('\n')}\n`);
    try {
      runTar(['--format', 'zip', '-c', '-f', tmpZip, '-C', staging, '-T', listPath]);
    } finally { fs.rmSync(listPath, { force: true }); }

    runTar(['-x', '-f', tmpZip, '-C', extract]);
    const post = [];
    const actual = listFiles(extract);
    const expected = [...manifestFiles, { path: MANIFEST_NAME, size: fs.statSync(path.join(staging, MANIFEST_NAME)).size }];
    post.push(...compareListing(actual, expected));
    for (const f of actual) {
      if (path.posix.basename(f.path).toLowerCase() === 'config.json') post.push(`zip 裡不可以有 config.json：${f.path}`);
      if (/^claude-credit\.json(?:$|\.)/i.test(path.posix.basename(f.path))) post.push(`zip 裡不可以有 claude-credit.json：${f.path}`);
      if (/(?:^|\/)ai-data(?:\/|$)/i.test(f.path)) post.push(`zip 裡不可以有 ai-data（GPT／Gemini 的工作資料夾）：${f.path}`);
      const hits = checkPrivateStrings(fs.readFileSync(toFs(extract, f.path), 'utf8'));
      if (hits.length) post.push(`有私人路徑字串：${f.path}（${hits.join('、')}）`);
    }
    if (post.length) throw fail('打包後檢查沒過（沒有產生 zip）：', post);

    const buf = fs.readFileSync(tmpZip);
    const sha256 = crypto.createHash('sha256').update(buf).digest('hex');
    let sums = `${sha256}  ${zipName}\n`;

    let setupInfo = null;
    if (setup) {
      fs.rmSync(tmpSetup, { force: true });
      const args = ['/Q', `/DAppVersion=${version}`, `/DSrcDir=${staging}`, `/O${outDir}`, `/F${tmpSetupBase}`, toFs(repoRoot, SETUP_SCRIPT)];
      try {
        runIscc(iscc, args);
      } catch (e) {
        const out = `${e.stdout || ''}${e.stderr || ''}`.trim();
        throw fail('ISCC 編譯 setup.exe 失敗（沒有產生 zip 與 setup.exe）：', [out || e.message]);
      }
      if (!isFile(tmpSetup)) throw fail('ISCC 沒有產生 setup.exe（沒有產生 zip 與 setup.exe）：', [tmpSetup]);
      const sbuf = fs.readFileSync(tmpSetup);
      setupInfo = { size: sbuf.length, sha256: crypto.createHash('sha256').update(sbuf).digest('hex') };
      sums += `${setupInfo.sha256}  ${setupName}\n`;
    }

    fs.writeFileSync(tmpSums, sums);
    fs.renameSync(tmpZip, zipPath);
    if (setupInfo) fs.renameSync(tmpSetup, setupPath);
    fs.renameSync(tmpSums, sumsPath);
    const r = { version, scriptVersion, zipPath, sumsPath, zipSize: buf.length, sha256, files: actual };
    if (setupInfo) Object.assign(r, { setupPath, setupSize: setupInfo.size, setupSha256: setupInfo.sha256 });
    return r;
  } finally {
    fs.rmSync(tmpZip, { force: true });
    fs.rmSync(tmpSums, { force: true });
    fs.rmSync(tmpSetup, { force: true });
    fs.rmSync(staging, { recursive: true, force: true });
    fs.rmSync(extract, { recursive: true, force: true });
  }
}

function main(argv) {
  const opts = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--allow-dirty') opts.allowDirty = true;
    else if (a === '--out') opts.outDir = argv[++i];
    else if (a === '--repo') opts.repoRoot = argv[++i];
    else if (a === '--setup') opts.setup = true;
    else { console.error(`不認得的參數：${a}\n用法：node tools/make-release.js [--out <資料夾>] [--allow-dirty] [--repo <repo 根目錄>] [--setup]`); return 2; }
  }
  try {
    const r = buildRelease(opts);
    for (const f of r.files) console.log(`${String(f.size).padStart(9)}  ${f.path}`);
    console.log(`\n${r.files.length} 個檔`);
    console.log(`程式版本 ${r.version}（附的瀏覽器腳本 ${r.scriptVersion}）`);
    console.log(`${r.zipPath}（${r.zipSize} bytes）`);
    console.log(`SHA-256 ${r.sha256}（已寫入 ${r.sumsPath}）`);
    if (r.setupPath) console.log(`${r.setupPath}（${r.setupSize} bytes）\nSHA-256 ${r.setupSha256}（已寫入 ${r.sumsPath}）`);
    return 0;
  } catch (e) {
    console.error(e.message);
    return 1;
  }
}

module.exports = {
  DOCS_3C, REQUIRED_FILES, GLOBS, USERSCRIPT, PRODUCT_VERSION_SOURCE, MANIFEST_NAME, UPDATER_PROTOCOL, SETUP_SCRIPT,
  readScriptVersion, readProductVersion, expandWhitelist, checkPrivateStrings, compareListing, findIscc, buildRelease,
};

if (require.main === module) process.exitCode = main(process.argv.slice(2));
