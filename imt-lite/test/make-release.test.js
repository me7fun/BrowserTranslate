'use strict';
// 打包工具 tools/make-release.js（plans/imt-lite-dist-stage3.md 3b）：一律在暫存資料夾裡造一個假的 repo 來打包。
// 壓縮與解壓用 Windows 內建的 tar.exe，所以只在 Windows 跑。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');

const rel = require('../tools/make-release');

const win = process.platform === 'win32';
const TAR = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe');

let root;
test.before(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'imt-lite-release-test-')); });
test.after(() => { fs.rmSync(root, { recursive: true, force: true }); });

function write(base, file, content) {
  const p = path.join(base, ...file.split('/'));
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, content);
}

// 假的 repo：白名單上的每個檔都有（內容是小字串），另外放一堆不該進 zip 的檔
// version＝腳本的 @version；productVersion＝imt-lite/package.json 的 version（程式版本）；
// pkg＝直接指定 package.json 的內容（null＝不放 package.json）
function fakeRepo({ version = '1.2.3', productVersion = version, pkg, docs = true } = {}) {
  const repo = fs.mkdtempSync(path.join(root, 'repo-'));
  for (const f of rel.REQUIRED_FILES) write(repo, f.from, `// ${f.to}\n`);
  write(repo, 'imt-lite/extra-module.js', 'module.exports = 1;\n');
  write(repo, 'imt-lite/prompts/a-v1.md', '# a\n');
  write(repo, 'imt-lite/prompts/b-v2.md', '# b\n');
  write(repo, 'imt-lite/userscript/translate.user.js', `// ==UserScript==\n// @version      ${version}\n// ==/UserScript==\nconst VERSION = '${version}';\n`);
  if (!docs) for (const d of rel.DOCS_3C) fs.rmSync(path.join(repo, d), { force: true });
  // 不該進 zip 的
  write(repo, 'imt-lite/config.json', '{"token":"secret-token"}');
  write(repo, 'imt-lite/cache/x.json', '{}');
  write(repo, 'imt-lite/test/a.test.js', '');
  write(repo, 'imt-lite/test-fixtures/f.js', '');
  write(repo, 'imt-lite/tools/make-release.js', '');
  const pkgText = pkg === undefined ? `${JSON.stringify({ name: 'imt-lite', version: productVersion, private: true }, null, 2)}\n` : pkg;
  if (pkgText !== null) write(repo, 'imt-lite/package.json', pkgText);
  write(repo, 'imt-lite/prompts/notes.txt', 'x');
  write(repo, 'imt-lite/render/__pycache__/image_render.cpython-313.pyc', 'x');
  write(repo, 'plans/p.md', '');
  write(repo, 'docs/d.md', '');
  write(repo, '.claude/settings.json', '{}');
  return repo;
}

function zipList(zip) {
  return execFileSync(TAR, ['-tf', zip], { encoding: 'utf8' }).split(/\r?\n/).filter(Boolean).sort();
}

function expectProblem(fn, re) {
  let err;
  try { fn(); } catch (e) { err = e; }
  assert.ok(err, '應該失敗');
  const all = [err.message, ...(err.problems || [])].join('\n');
  assert.match(all, re);
  return err;
}

test('打包成功：zip 名稱帶版本、內容和白名單完全一致（不含 test、tools、config.json、cache、plans、docs、.claude）、release.json 帶版本與檔案清單、SHA256SUMS.txt 的雜湊相符', { skip: !win, timeout: 120000 }, () => {
  const repo = fakeRepo();
  const out = path.join(root, 'out-ok');
  const r = rel.buildRelease({ repoRoot: repo, outDir: out, allowDirty: true });
  assert.equal(r.version, '1.2.3');
  assert.equal(path.basename(r.zipPath), 'imt-lite-1.2.3.zip');
  const want = [...rel.REQUIRED_FILES.map((f) => f.to), 'extra-module.js', 'prompts/a-v1.md', 'prompts/b-v2.md', 'userscript/translate.user.js', 'release.json'];
  assert.deepEqual(zipList(r.zipPath), [...new Set(want)].sort());
  const ex = fs.mkdtempSync(path.join(root, 'ex-'));
  execFileSync(TAR, ['-xf', r.zipPath, '-C', ex]);
  const manifest = JSON.parse(fs.readFileSync(path.join(ex, 'release.json'), 'utf8'));
  assert.equal(manifest.version, '1.2.3');
  assert.equal(manifest.scriptVersion, '1.2.3');
  // 3d：這一版的圖示會處理 staged 交易（install.ps1 已安裝時看目前那一版的這個欄位決定能不能直接更新）
  assert.equal(manifest.updater, 1);
  assert.deepEqual(manifest.files.map((f) => f.path), [...new Set(want)].filter((f) => f !== 'release.json').sort());
  for (const f of manifest.files) assert.equal(fs.statSync(path.join(ex, ...f.path.split('/'))).size, f.size, f.path);
  // 登記用的 register.ps1 與固定移除入口的本體 uninstall-entry.ps1 在 zip 根目錄與 release.json 裡（plans/imt-lite-startmenu-register.md）
  for (const f of ['register.ps1', 'uninstall-entry.ps1']) {
    assert.ok(zipList(r.zipPath).includes(f), `zip 裡有 ${f}`);
    assert.ok(manifest.files.some((m) => m.path === f), `release.json 有 ${f}`);
  }
  const sha = crypto.createHash('sha256').update(fs.readFileSync(r.zipPath)).digest('hex');
  assert.equal(fs.readFileSync(path.join(out, 'SHA256SUMS.txt'), 'utf8'), `${sha}  imt-lite-1.2.3.zip\n`);
});

// plans/imt-lite-version-split.md 包 1：程式版本（package.json 的 version）和腳本版本（@version）分開
test('程式版本和腳本版本不同：zip 檔名、SHA256SUMS.txt、release.json 的 version 用程式版本，release.json 另有 scriptVersion＝腳本的 @version；zip 裡沒有 package.json、腳本原樣', { skip: !win, timeout: 120000 }, () => {
  const repo = fakeRepo({ version: '1.2.3', productVersion: '2.0.0' });
  const out = path.join(root, 'out-split');
  const r = rel.buildRelease({ repoRoot: repo, outDir: out, allowDirty: true });
  assert.equal(r.version, '2.0.0');
  assert.equal(r.scriptVersion, '1.2.3');
  assert.equal(path.basename(r.zipPath), 'imt-lite-2.0.0.zip');
  assert.deepEqual(outEntries(out), ['SHA256SUMS.txt', 'imt-lite-2.0.0.zip'], '沒有用腳本版本命名的 zip');
  const sha = crypto.createHash('sha256').update(fs.readFileSync(r.zipPath)).digest('hex');
  assert.equal(fs.readFileSync(path.join(out, 'SHA256SUMS.txt'), 'utf8'), `${sha}  imt-lite-2.0.0.zip\n`);
  const names = zipList(r.zipPath);
  assert.ok(!names.some((n) => path.posix.basename(n) === 'package.json'), `zip 裡不可以有 package.json：${names.join(', ')}`);
  const ex = fs.mkdtempSync(path.join(root, 'ex-split-'));
  execFileSync(TAR, ['-xf', r.zipPath, '-C', ex]);
  const manifest = JSON.parse(fs.readFileSync(path.join(ex, 'release.json'), 'utf8'));
  assert.deepEqual(Object.keys(manifest), ['schema', 'version', 'scriptVersion', 'updater', 'files']);
  assert.equal(manifest.schema, 1);
  assert.equal(manifest.version, '2.0.0');
  assert.equal(manifest.scriptVersion, '1.2.3');
  assert.equal(manifest.updater, 1);
  assert.ok(!manifest.files.some((f) => f.path === 'package.json'), 'release.json 的清單沒有 package.json');
  assert.equal(rel.readScriptVersion(fs.readFileSync(path.join(ex, 'userscript', 'translate.user.js'), 'utf8')).version, '1.2.3', 'zip 裡的腳本版本沒被改');
});

test('package.json 不在、不是 JSON、沒有 version、version 格式不對（1.2、1.2.3-beta、v1.2.3、數字）→ 打包前就失敗並指出 package.json，不產生任何 zip 與雜湊檔', { skip: !win, timeout: 240000 }, () => {
  const cases = [
    ['missing', null],
    ['not-json', 'not json'],
    ['empty-object', '{}'],
    ['empty-string', '{"version":""}'],
    ['two-part', '{"version":"1.2"}'],
    ['prerelease', '{"version":"1.2.3-beta"}'],
    ['v-prefix', '{"version":"v1.2.3"}'],
    ['number', '{"version":123}'],
  ];
  for (const [name, pkg] of cases) {
    const repo = fakeRepo({ pkg });
    const out = path.join(root, `out-pkg-${name}`);
    let ranTar = false;
    expectProblem(() => rel.buildRelease({ repoRoot: repo, outDir: out, allowDirty: true, hooks: { runTar() { ranTar = true; throw new Error('不該跑到 tar'); } } }), /package\.json/);
    assert.equal(ranTar, false, `${name}：打包前就停`);
    assert.deepEqual(outEntries(out), [], `${name}：沒有任何輸出`);
  }
});

test('readProductVersion：只收 x.y.z 字串；缺、空、格式不對、不是 JSON 都回問題清單；開頭有 BOM 也讀得懂', () => {
  assert.deepEqual(rel.readProductVersion('{"version":"0.15.50"}'), { version: '0.15.50', problems: [] });
  assert.deepEqual(rel.readProductVersion('﻿{"version":"2.0.0"}'), { version: '2.0.0', problems: [] });
  for (const t of ['{}', '{"version":""}', '{"version":null}', '{"version":"1.2"}', '{"version":"1.2.3-beta"}', '{"version":" 1.2.3"}', '{"version":123}', '[]', 'null', 'garbage', '']) {
    const r = rel.readProductVersion(t);
    assert.equal(r.version, null, t);
    assert.ok(r.problems.length > 0, t);
  }
});

test('白名單裡有階段 2、3a 的檔與 zip 根目錄的安裝腳本：components-manifest.json、component-paths.js、components 鎖定檔、data-dir.js、install.ps1、uninstall.ps1、install.cmd、uninstall.cmd、launch.vbs、register.ps1、uninstall-entry.ps1、LICENSE、README.md、THIRD-PARTY.md', () => {
  const to = new Set(rel.REQUIRED_FILES.map((f) => f.to));
  for (const f of ['components-manifest.json', 'component-paths.js', 'components/requirements-asr.txt', 'components/requirements-image.txt', 'data-dir.js',
    'install.ps1', 'uninstall.ps1', 'install.cmd', 'uninstall.cmd', 'launch.vbs', 'register.ps1', 'uninstall-entry.ps1', 'LICENSE', 'README.md', 'THIRD-PARTY.md', 'server.js', 'settings.html',
    'tray/ImtTray.cs', 'tray/imt-tray.ps1', 'tray/imt-tray.vbs', 'render/image_render.py', 'live/whisper_worker.py']) {
    assert.ok(to.has(f), `白名單缺 ${f}`);
  }
  for (const d of rel.DOCS_3C) assert.equal(rel.REQUIRED_FILES.find((f) => f.to === d).from, d, `${d} 在 repo 根目錄`);
  for (const f of ['register.ps1', 'uninstall-entry.ps1']) assert.equal(rel.REQUIRED_FILES.find((x) => x.to === f).from, `imt-lite/${f}`, `${f} 從 imt-lite 資料夾來、放在 zip 根目錄`);
});

test('真的 repo：伺服器啟動會載入的每個 .js（從 server.js、instance.js 順著 require 找）與每份提示詞都在白名單展開的結果裡；缺的只會是 3c 的三份文件', () => {
  const repo = path.resolve(__dirname, '..', '..');
  const { files, missing } = rel.expandWhitelist(repo);
  const shipped = new Set(files.map((f) => f.to));
  const seen = new Set();
  const visit = (name) => {
    if (seen.has(name)) return;
    seen.add(name);
    const src = fs.readFileSync(path.join(__dirname, '..', name), 'utf8');
    for (const m of src.matchAll(/require\('\.\/([^']+)'\)/g)) visit(m[1].endsWith('.js') ? m[1] : `${m[1]}.js`);
  };
  visit('server.js');
  visit('instance.js');
  for (const f of seen) assert.ok(shipped.has(f), `${f} 沒進白名單`);
  for (const p of fs.readdirSync(path.join(__dirname, '..', 'prompts'))) assert.ok(shipped.has(`prompts/${p}`), p);
  for (const m of missing) assert.ok(rel.DOCS_3C.includes(m), `缺了 ${m}`);
  for (const f of shipped) assert.ok(!/^(test|test-fixtures|tools|cache)\//.test(f) && f !== 'config.json' && f !== 'package.json', `${f} 不該進 zip`);
});

test('真的 repo：imt-lite/package.json 的 version（程式版本）是 x.y.z、腳本的 @version 也讀得到；package.json 不在白名單裡', () => {
  const repo = path.resolve(__dirname, '..', '..');
  const p = rel.readProductVersion(fs.readFileSync(path.join(repo, ...rel.PRODUCT_VERSION_SOURCE.split('/')), 'utf8'));
  assert.deepEqual(p.problems, []);
  assert.match(p.version, /^\d+\.\d+\.\d+$/);
  assert.deepEqual(rel.readScriptVersion(fs.readFileSync(path.join(repo, ...rel.USERSCRIPT.from.split('/')), 'utf8')).problems, []);
  assert.ok(!rel.REQUIRED_FILES.some((f) => f.from === rel.PRODUCT_VERSION_SOURCE || f.to === 'package.json'));
  assert.ok(!rel.GLOBS.some((g) => g.ext === '.json'), '照副檔名收的不包含 .json');
});

// plans/yakuru-rename.md 包 1：圖示檔（捷徑與「設定 → 應用程式」用的 yakuru.ico、系統匣的四張底圖）與系統匣畫狀態圖示的 tray-icon.ps1
const ICON_FILES = ['assets/yakuru.ico', 'assets/icon-16.png', 'assets/icon-20.png', 'assets/icon-24.png', 'assets/icon-32.png'];

test('圖示：白名單有 yakuru.ico、系統匣的四張 PNG 與 tray/tray-icon.ps1（從 imt-lite 資料夾來、放在同樣的相對路徑）；真的 repo 裡這些檔都在', () => {
  for (const f of [...ICON_FILES, 'tray/tray-icon.ps1']) {
    const w = rel.REQUIRED_FILES.find((x) => x.to === f);
    assert.ok(w, `白名單缺 ${f}`);
    assert.equal(w.from, `imt-lite/${f}`);
    assert.ok(fs.existsSync(path.join(__dirname, '..', ...f.split('/'))), `真的 repo 缺 ${f}`);
  }
});

test('圖示：用真的圖示檔打包 → zip 的內容清單與 release.json 都有 assets/yakuru.ico 與四張 PNG，解出來和原檔位元組相同（二進位檔不會被私人路徑檢查誤判）', { skip: !win, timeout: 120000 }, () => {
  const repo = fakeRepo();
  for (const f of ICON_FILES) fs.copyFileSync(path.join(__dirname, '..', ...f.split('/')), path.join(repo, 'imt-lite', ...f.split('/')));
  const r = rel.buildRelease({ repoRoot: repo, outDir: path.join(root, 'out-icons'), allowDirty: true });
  const names = zipList(r.zipPath);
  const ex = fs.mkdtempSync(path.join(root, 'ex-icons-'));
  execFileSync(TAR, ['-xf', r.zipPath, '-C', ex]);
  const manifest = JSON.parse(fs.readFileSync(path.join(ex, 'release.json'), 'utf8'));
  for (const f of [...ICON_FILES, 'tray/tray-icon.ps1']) {
    assert.ok(names.includes(f), `zip 裡有 ${f}`);
    assert.ok(manifest.files.some((m) => m.path === f), `release.json 有 ${f}`);
  }
  for (const f of ICON_FILES) assert.ok(fs.readFileSync(path.join(ex, ...f.split('/'))).equals(fs.readFileSync(path.join(__dirname, '..', ...f.split('/')))), `${f} 位元組相同`);
  assert.ok(!names.includes('assets/icon-64.png') && !names.includes('assets/icon-256.png'), '設定頁的標誌寫在 settings.html 裡，64、256 不用帶');
});

test('少了白名單上的檔 → 打包前就失敗並寫出是哪個檔（不產生 zip）', { skip: !win, timeout: 120000 }, () => {
  const repo = fakeRepo();
  fs.rmSync(path.join(repo, 'imt-lite', 'data-dir.js'));
  const out = path.join(root, 'out-missing');
  expectProblem(() => rel.buildRelease({ repoRoot: repo, outDir: out, allowDirty: true }), /data-dir\.js/);
  assert.equal(fs.existsSync(path.join(out, 'imt-lite-1.2.3.zip')), false);
});

test('3c 的 LICENSE、README.md、THIRD-PARTY.md 還不存在 → 明確說是 3c 的文件還沒寫、列出三個檔名', { skip: !win, timeout: 120000 }, () => {
  const repo = fakeRepo({ docs: false });
  const err = expectProblem(() => rel.buildRelease({ repoRoot: repo, outDir: path.join(root, 'out-docs'), allowDirty: true }), /3c/);
  const all = [err.message, ...(err.problems || [])].join('\n');
  for (const d of rel.DOCS_3C) assert.ok(all.includes(d), d);
});

test('出貨的檔裡有私人路徑字串（C:\\Users\\…、JS 字串裡的 C:\\\\Users\\\\…、C:/Users/…）→ 失敗並寫出檔名', { skip: !win, timeout: 120000 }, () => {
  for (const s of ['// C:\\Users\\someone\\x', "const p = 'C:\\\\Users\\\\someone';", '# d:/users/someone/models']) {
    const repo = fakeRepo();
    fs.appendFileSync(path.join(repo, 'imt-lite', 'extra-module.js'), `\n${s}\n`);
    expectProblem(() => rel.buildRelease({ repoRoot: repo, outDir: path.join(root, 'out-priv'), allowDirty: true }), /extra-module\.js/);
  }
});

test('checkPrivateStrings：認得各種寫法，不誤判 %LOCALAPPDATA% 與一般網址', () => {
  assert.ok(rel.checkPrivateStrings('x C:\\Users\\bob y').length > 0);
  assert.ok(rel.checkPrivateStrings('"C:\\\\Users\\\\bob"').length > 0);
  assert.ok(rel.checkPrivateStrings('C:/Users/bob').length > 0);
  assert.ok(rel.checkPrivateStrings(`home ${os.homedir()}\\x`).length > 0);
  assert.deepEqual(rel.checkPrivateStrings('%LOCALAPPDATA%\\imt-lite\\data https://x.com/home/users/1'), []);
});

test('打包時暫存區多了不該有的檔（config.json、白名單外的檔）→ 打包後的檢查失敗、不留下 zip', { skip: !win, timeout: 120000 }, () => {
  const repo = fakeRepo();
  const out = path.join(root, 'out-extra');
  const err = expectProblem(() => rel.buildRelease({
    repoRoot: repo, outDir: out, allowDirty: true,
    hooks: { beforeZip(dir) { fs.writeFileSync(path.join(dir, 'config.json'), '{}'); fs.writeFileSync(path.join(dir, 'stray.txt'), 'x'); } },
  }), /config\.json/);
  assert.match([err.message, ...(err.problems || [])].join('\n'), /stray\.txt/);
  assert.equal(fs.existsSync(path.join(out, 'imt-lite-1.2.3.zip')), false);
  assert.equal(fs.existsSync(path.join(out, 'SHA256SUMS.txt')), false);
});

// V2：zip 先寫暫時檔名，全部檢查通過才改名；任何失敗都不留新的 zip、暫時檔與雜湊檔，原本就有的同名舊檔維持原狀
function outEntries(out) {
  return fs.existsSync(out) ? fs.readdirSync(out).sort() : [];
}

function seedOld(out) {
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(path.join(out, 'imt-lite-1.2.3.zip'), 'old zip');
  fs.writeFileSync(path.join(out, 'SHA256SUMS.txt'), 'old sums');
}

function assertOldKept(out) {
  assert.deepEqual(outEntries(out), ['SHA256SUMS.txt', 'imt-lite-1.2.3.zip'], '只剩原本的兩個檔（沒有暫時檔）');
  assert.equal(fs.readFileSync(path.join(out, 'imt-lite-1.2.3.zip'), 'utf8'), 'old zip', '舊的 zip 要保留');
  assert.equal(fs.readFileSync(path.join(out, 'SHA256SUMS.txt'), 'utf8'), 'old sums', '舊的雜湊檔要保留');
}

const realTar = (args) => execFileSync(TAR, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });

test('V2：tar 壓縮到一半失敗（已經寫出部分檔案）→ 丟例外，dist 裡沒有新的 zip、暫時檔、雜湊檔；原本的同名舊檔不動', { skip: !win, timeout: 120000 }, () => {
  for (const pre of [false, true]) {
    const repo = fakeRepo();
    const out = path.join(root, `out-tarfail-${pre}`);
    if (pre) seedOld(out);
    let target = null;
    expectProblem(() => rel.buildRelease({
      repoRoot: repo, outDir: out, allowDirty: true,
      hooks: { runTar(args) {
        if (args.includes('-c')) { target = args[args.indexOf('-f') + 1]; fs.writeFileSync(target, 'partial'); throw new Error('tar: simulated failure'); }
        return realTar(args);
      } },
    }), /simulated failure/);
    assert.ok(target && path.dirname(target) === out && path.basename(target) !== 'imt-lite-1.2.3.zip' && /tmp/i.test(path.basename(target)), `寫到同資料夾的暫時檔名：${target}`);
    if (pre) assertOldKept(out); else assert.deepEqual(outEntries(out), []);
  }
});

test('V2：驗證用的解壓失敗 → 丟例外，dist 裡沒有新的 zip、暫時檔、雜湊檔；原本的同名舊檔不動', { skip: !win, timeout: 120000 }, () => {
  for (const pre of [false, true]) {
    const repo = fakeRepo();
    const out = path.join(root, `out-xfail-${pre}`);
    if (pre) seedOld(out);
    expectProblem(() => rel.buildRelease({
      repoRoot: repo, outDir: out, allowDirty: true,
      hooks: { runTar(args) { if (args.includes('-x')) throw new Error('tar: simulated extract failure'); return realTar(args); } },
    }), /simulated extract failure/);
    if (pre) assertOldKept(out); else assert.deepEqual(outEntries(out), []);
  }
});

test('V2：打包後檢查沒過 → 原本的同名舊 zip 與雜湊檔不刪、也不留暫時檔', { skip: !win, timeout: 120000 }, () => {
  const repo = fakeRepo();
  const out = path.join(root, 'out-postfail-old');
  seedOld(out);
  expectProblem(() => rel.buildRelease({
    repoRoot: repo, outDir: out, allowDirty: true,
    hooks: { beforeZip(dir) { fs.writeFileSync(path.join(dir, 'config.json'), '{}'); } },
  }), /config\.json/);
  assertOldKept(out);
});

test('V2：成功時蓋掉同名舊檔、不留暫時檔', { skip: !win, timeout: 120000 }, () => {
  const repo = fakeRepo();
  const out = path.join(root, 'out-replace');
  seedOld(out);
  const r = rel.buildRelease({ repoRoot: repo, outDir: out, allowDirty: true });
  assert.deepEqual(outEntries(out), ['SHA256SUMS.txt', 'imt-lite-1.2.3.zip']);
  assert.notEqual(fs.readFileSync(r.zipPath, 'utf8').slice(0, 7), 'old zip');
  assert.equal(fs.readFileSync(path.join(out, 'SHA256SUMS.txt'), 'utf8'), `${r.sha256}  imt-lite-1.2.3.zip\n`);
});

test('compareListing：多的、少的、大小不符都列出來', () => {
  const p = rel.compareListing(
    [{ path: 'a.js', size: 1 }, { path: 'b.js', size: 5 }, { path: 'x.js', size: 1 }],
    [{ path: 'a.js', size: 1 }, { path: 'b.js', size: 2 }, { path: 'c.js', size: 1 }],
  );
  assert.equal(p.length, 3);
  assert.match(p.join('\n'), /x\.js/);
  assert.match(p.join('\n'), /c\.js/);
  assert.match(p.join('\n'), /b\.js/);
  assert.deepEqual(rel.compareListing([{ path: 'a', size: 1 }], [{ path: 'a', size: 1 }]), []);
});

test('腳本版本：格式不對、@version 和 VERSION 不一致、找不到 → 失敗', () => {
  assert.deepEqual(rel.readScriptVersion("// @version      0.15.46\nconst VERSION = '0.15.46';"), { version: '0.15.46', problems: [] });
  assert.ok(rel.readScriptVersion("// @version      0.15\nconst VERSION = '0.15';").problems.length > 0);
  assert.ok(rel.readScriptVersion("// @version      0.15.46\nconst VERSION = '0.15.47';").problems.length > 0);
  assert.ok(rel.readScriptVersion('nothing').problems.length > 0);
  assert.ok(rel.readScriptVersion("// @version      0.15.46-beta\nconst VERSION = '0.15.46-beta';").problems.length > 0);
});

test('工作區有未提交的修改 → 失敗；allowDirty 才跳過（用暫存的 git repo 測）', { skip: !win, timeout: 120000 }, () => {
  const repo = fakeRepo();
  const git = (...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'core.autocrlf=false', ...a], { cwd: repo, encoding: 'utf8' });
  git('init', '-q');
  fs.writeFileSync(path.join(repo, '.gitignore'), 'imt-lite/config.json\nimt-lite/cache/\n');
  git('add', '-A');
  git('commit', '-q', '-m', 'init');
  const out = path.join(root, 'out-git');
  const r = rel.buildRelease({ repoRoot: repo, outDir: out });
  assert.equal(r.version, '1.2.3');
  fs.appendFileSync(path.join(repo, 'imt-lite', 'server.js'), '\n// changed\n');
  expectProblem(() => rel.buildRelease({ repoRoot: repo, outDir: out }), /未提交/);
  fs.writeFileSync(path.join(repo, 'imt-lite', 'untracked.js'), '');
  assert.equal(rel.buildRelease({ repoRoot: repo, outDir: out, allowDirty: true }).version, '1.2.3');
});
