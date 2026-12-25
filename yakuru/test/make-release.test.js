'use strict';
// 打包工具 tools/make-release.js（plans/imt-lite-dist-stage3.md 3b）：一律在暫存資料夾裡造一個假的 repo 來打包。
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
test.before(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'yakuru-release-test-')); });
test.after(() => { fs.rmSync(root, { recursive: true, force: true }); });

function write(base, file, content) {
  const p = path.join(base, ...file.split('/'));
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, content);
}

function fakeRepo({ version = '1.2.3', productVersion = version, pkg, docs = true } = {}) {
  const repo = fs.mkdtempSync(path.join(root, 'repo-'));
  for (const f of rel.REQUIRED_FILES) write(repo, f.from, `// ${f.to}\n`);
  write(repo, 'yakuru/extra-module.js', 'module.exports = 1;\n');
  write(repo, 'yakuru/prompts/a-v1.md', '# a\n');
  write(repo, 'yakuru/prompts/b-v2.md', '# b\n');
  write(repo, 'yakuru/userscript/translate.user.js', `// ==UserScript==\n// @version      ${version}\n// ==/UserScript==\nconst VERSION = '${version}';\n`);
  if (!docs) for (const d of rel.DOCS_3C) fs.rmSync(path.join(repo, d), { force: true });
  write(repo, 'yakuru/config.json', '{"token":"secret-token"}');
  write(repo, 'yakuru/claude-credit.json', '{"keyCipher":"AAAA"}');
  write(repo, 'yakuru/ai-data/agy/pending-conversations.json', '{"ids":[]}');
  write(repo, 'yakuru/cache/x.json', '{}');
  write(repo, 'yakuru/test/a.test.js', '');
  write(repo, 'yakuru/test-fixtures/f.js', '');
  write(repo, 'yakuru/tools/make-release.js', '');
  const pkgText = pkg === undefined ? `${JSON.stringify({ name: 'yakuru', version: productVersion, private: true }, null, 2)}\n` : pkg;
  if (pkgText !== null) write(repo, 'yakuru/package.json', pkgText);
  write(repo, 'yakuru/prompts/notes.txt', 'x');
  write(repo, 'yakuru/render/__pycache__/image_render.cpython-313.pyc', 'x');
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
  assert.equal(path.basename(r.zipPath), 'yakuru-1.2.3.zip');
  const want = [...rel.REQUIRED_FILES.map((f) => f.to), 'extra-module.js', 'prompts/a-v1.md', 'prompts/b-v2.md', 'userscript/translate.user.js', 'release.json'];
  assert.deepEqual(zipList(r.zipPath), [...new Set(want)].sort());
  const ex = fs.mkdtempSync(path.join(root, 'ex-'));
  execFileSync(TAR, ['-xf', r.zipPath, '-C', ex]);
  const manifest = JSON.parse(fs.readFileSync(path.join(ex, 'release.json'), 'utf8'));
  assert.equal(manifest.version, '1.2.3');
  assert.equal(manifest.scriptVersion, '1.2.3');
  assert.equal(manifest.updater, 1);
  assert.deepEqual(manifest.files.map((f) => f.path), [...new Set(want)].filter((f) => f !== 'release.json').sort());
  for (const f of manifest.files) assert.equal(fs.statSync(path.join(ex, ...f.path.split('/'))).size, f.size, f.path);
  // 登記用的 register.ps1 與固定移除入口的本體 uninstall-entry.ps1 在 zip 根目錄與 release.json 裡（plans/imt-lite-startmenu-register.md）
  for (const f of ['register.ps1', 'uninstall-entry.ps1']) {
    assert.ok(zipList(r.zipPath).includes(f), `zip 裡有 ${f}`);
    assert.ok(manifest.files.some((m) => m.path === f), `release.json 有 ${f}`);
  }
  const sha = crypto.createHash('sha256').update(fs.readFileSync(r.zipPath)).digest('hex');
  assert.equal(fs.readFileSync(path.join(out, 'SHA256SUMS.txt'), 'utf8'), `${sha}  yakuru-1.2.3.zip\n`);
});

// plans/imt-lite-version-split.md 包 1：程式版本（package.json 的 version）和腳本版本（@version）分開
test('程式版本和腳本版本不同：zip 檔名、SHA256SUMS.txt、release.json 的 version 用程式版本，release.json 另有 scriptVersion＝腳本的 @version；zip 裡沒有 package.json、腳本原樣', { skip: !win, timeout: 120000 }, () => {
  const repo = fakeRepo({ version: '1.2.3', productVersion: '2.0.0' });
  const out = path.join(root, 'out-split');
  const r = rel.buildRelease({ repoRoot: repo, outDir: out, allowDirty: true });
  assert.equal(r.version, '2.0.0');
  assert.equal(r.scriptVersion, '1.2.3');
  assert.equal(path.basename(r.zipPath), 'yakuru-2.0.0.zip');
  assert.deepEqual(outEntries(out), ['SHA256SUMS.txt', 'yakuru-2.0.0.zip'], '沒有用腳本版本命名的 zip');
  const sha = crypto.createHash('sha256').update(fs.readFileSync(r.zipPath)).digest('hex');
  assert.equal(fs.readFileSync(path.join(out, 'SHA256SUMS.txt'), 'utf8'), `${sha}  yakuru-2.0.0.zip\n`);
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
    'tray/ImtTray.cs', 'tray/imt-tray.ps1', 'tray/imt-tray.vbs', 'render/image_render.py', 'render/image_split.py', 'render/manga_detect.py', 'render/manga_render.py', 'live/whisper_worker.py']) {
    assert.ok(to.has(f), `白名單缺 ${f}`);
  }
  for (const d of rel.DOCS_3C) assert.equal(rel.REQUIRED_FILES.find((f) => f.to === d).from, d, `${d} 在 repo 根目錄`);
  for (const f of ['register.ps1', 'uninstall-entry.ps1']) assert.equal(rel.REQUIRED_FILES.find((x) => x.to === f).from, `yakuru/${f}`, `${f} 從 yakuru 資料夾來、放在 zip 根目錄`);
});

test('漫畫本機翻譯（plans/yakuru-manga-local.md）：白名單有常駐 worker 與 mangalocal 套件的 11 個檔（從 yakuru 資料夾來、同樣的相對路徑）；worker 匯入的、套件裡互相匯入的（含延後匯入）每個 mangalocal 模組都在白名單裡', () => {
  const mods = ['__init__', 'detect', 'boxes', 'classify', 'ocr', 'erase', 'lama_net', 'draw', 'ruby', 'strips', 'join'];
  for (const f of ['render/manga_local_worker.py', ...mods.map((m) => `render/mangalocal/${m}.py`)]) {
    const w = rel.REQUIRED_FILES.find((x) => x.to === f);
    assert.ok(w, `白名單缺 ${f}`);
    assert.equal(w.from, `yakuru/${f}`);
  }
  const worker = fs.readFileSync(path.join(__dirname, '..', 'render', 'manga_local_worker.py'), 'utf8');
  const used = new Set([...worker.matchAll(/\bmod\('(\w+)'\)/g)].map((m) => m[1]));
  for (const name of ['detect', 'boxes', 'classify', 'ocr', 'erase', 'draw']) assert.ok(used.has(name), `worker 沒用到 ${name}（清單與 worker 不一致）`);
  for (const name of used) assert.ok(mods.includes(name), `worker 匯入 mangalocal.${name}，白名單沒有`);
  const dir = path.join(__dirname, '..', 'render', 'mangalocal');
  const importsOf = (src) => [
    ...[...src.matchAll(/^\s*from\s+(?:\.|mangalocal)\s+import\s+\(?([^\n#)]+)/gm)].flatMap((m) => m[1].split(',').map((s) => s.trim().split(/\s+/)[0]).filter(Boolean)),
    ...[...src.matchAll(/^\s*(?:from\s+(?:\.|mangalocal\.)|import\s+mangalocal\.)(\w+)/gm)].map((m) => m[1]),
  ];
  assert.deepEqual(importsOf('from . import a, b as c\n    from .d import x\nfrom mangalocal import e  # y\nimport mangalocal.f\nimport numpy'), ['a', 'b', 'e', 'd', 'f']);
  assert.ok(importsOf(fs.readFileSync(path.join(dir, 'erase.py'), 'utf8')).includes('lama_net'), 'erase.py 延後匯入 lama_net');
  for (const m of mods) {
    for (const name of importsOf(fs.readFileSync(path.join(dir, `${m}.py`), 'utf8'))) assert.ok(mods.includes(name), `${m}.py 匯入 mangalocal.${name}，白名單沒有`);
  }
});

test('擦字網路 lama_net.py 改自 LaMa（Apache-2.0）：一定會打包的 THIRD-PARTY.md 有授權全文、兩個上游的版權、釘住的 commit 與已修改說明；lama_net.py 的檔頭也有', () => {
  assert.ok(rel.REQUIRED_FILES.some((f) => f.to === 'THIRD-PARTY.md' && f.from === 'THIRD-PARTY.md'));
  const read = (...p) => fs.readFileSync(path.join(__dirname, '..', ...p), 'utf8').replace(/\r\n/g, '\n');
  const doc = read('..', 'THIRD-PARTY.md');
  const net = read('render', 'mangalocal', 'lama_net.py');
  for (const [name, text] of [['THIRD-PARTY.md', doc], ['lama_net.py', net]]) {
    for (const s of ['https://github.com/advimman/lama', '786f5936b27fb3dacd2b1ad799e4de968ea697e7', 'Copyright [2021] Samsung Research', 'Copyright 2022 Lu Chi', 'pkumivision/FFC', '已修改']) {
      assert.ok(text.includes(s), `${name} 缺「${s}」`);
    }
  }
  const full = /```\n( +Apache License\n[\s\S]*?)\n```/.exec(doc);
  assert.ok(full, 'THIRD-PARTY.md 沒有 Apache-2.0 授權全文');
  assert.equal(crypto.createHash('sha256').update(full[1]).digest('hex'), '0d02d0f518d1b068f383b33e5ee100b7e3609e5022b666f827a64135e9ad7a89');
  assert.ok(!/big-lama\.pt|simple-lama/.test(doc), '不再下載的 big-lama.pt 不列');
});

test('可安裝元件的來源都列在 THIRD-PARTY.md：manifest 裡 available 的元件，sourcePage 與每一筆 extraSources 的網址都要在；來源只寫官網首頁的，清單裡有同一個網域（含子網域）的連結就算', () => {
  const read = (...p) => fs.readFileSync(path.join(__dirname, '..', ...p), 'utf8');
  const listed = new Set([...read('..', 'THIRD-PARTY.md').matchAll(/<(https?:\/\/[^>\s]+)>/g)].map((m) => m[1]));
  const hosts = [...listed].map((u) => new URL(u).hostname);
  const isListed = (url) => {
    const { hostname, pathname } = new URL(url);
    return listed.has(url) || (pathname === '/' && hosts.some((h) => h === hostname || h.endsWith(`.${hostname}`)));
  };
  const available = Object.entries(JSON.parse(read('components-manifest.json')).components).filter(([, c]) => c.available);
  assert.ok(available.length > 0, 'components-manifest.json 裡沒有 available 的元件');
  const missing = available.flatMap(([id, c]) => [c.sourcePage, ...(c.extraSources || []).map((s) => s.url)]
    .filter((url) => !isListed(url))
    .map((url) => `元件 ${id} 的 ${url} 沒列在 THIRD-PARTY.md，請在「設定頁『環境』分頁的可選元件」那張表補一列`));
  assert.ok(missing.length === 0, `\n${missing.join('\n')}`);
});

test('讀字後處理改自 manga-ocr（Apache-2.0）：THIRD-PARTY.md 的那一節與 ocr.py 的檔頭都有來源、釘住的 commit 與已修改說明；授權說明沒有「發佈前確認中」、訓練資料寫 Manga109-s、擦字權重的兩個授權連結都在', () => {
  const read = (...p) => fs.readFileSync(path.join(__dirname, '..', ...p), 'utf8').replace(/\r\n/g, '\n');
  const doc = read('..', 'THIRD-PARTY.md');
  const section = doc.split(/^(?=### )/m).find((s) => s.startsWith('### 讀字後處理'));
  assert.ok(section, 'THIRD-PARTY.md 沒有「讀字後處理」一節');
  const head = read('render', 'mangalocal', 'ocr.py').split('"""')[0];
  for (const [name, text] of [['THIRD-PARTY.md 的「讀字後處理」', section], ['ocr.py 的檔頭', head]]) {
    for (const s of ['https://github.com/kha-white/manga-ocr', 'c333b5d36e88d539d6b040b4c4cf90ad5ecd4f69', 'mangaocr_post()', 'post_process', 'Apache License 2.0', '已修改']) {
      assert.ok(text.includes(s), `${name} 缺「${s}」`);
    }
  }
  assert.ok(doc.includes('Manga109-s'), 'THIRD-PARTY.md 缺「Manga109-s」');
  const models = doc.split(/^(?=### )/m).find((s) => s.startsWith('### 漫畫本機翻譯的模型'));
  assert.ok(models, 'THIRD-PARTY.md 沒有「漫畫本機翻譯的模型」一節');
  const weights = models.split(/^(?=- )/m).find((s) => s.startsWith('- **`lama_large_512px.ckpt`**'));
  assert.ok(weights, '表格下方沒有講擦字權重兩種授權的那一段（表格裡的不算）');
  assert.match(weights, /模型卡[^\n]*MIT[^\n]*<https:\/\/huggingface\.co\/dreMaz\/AnimeMangaInpainting>/, '擦字權重那一段缺「模型卡寫 MIT＋模型卡網址」那一條');
  assert.match(weights, /dmMaze[^\n<]*Apache-2\.0[^\n<]*<https:\/\/github\.com\/dmMaze\/BallonsTranslator\/issues\/1295#issuecomment-5420765467>/, '擦字權重那一段缺「dmMaze 說是 Apache-2.0＋issue 回覆網址」那一條（網址裡的 dmMaze 不算出處）');
  assert.ok(!doc.includes('發佈前確認中'));
  assert.doesNotMatch(doc, /Manga109(?!-s)/, '資料集名稱要寫全');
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

test('真的 repo：yakuru/package.json 的 version（程式版本）是 x.y.z、腳本的 @version 也讀得到；package.json 不在白名單裡', () => {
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

test('圖示：白名單有 yakuru.ico、系統匣的四張 PNG 與 tray/tray-icon.ps1（從 yakuru 資料夾來、放在同樣的相對路徑）；真的 repo 裡這些檔都在', () => {
  for (const f of [...ICON_FILES, 'tray/tray-icon.ps1']) {
    const w = rel.REQUIRED_FILES.find((x) => x.to === f);
    assert.ok(w, `白名單缺 ${f}`);
    assert.equal(w.from, `yakuru/${f}`);
    assert.ok(fs.existsSync(path.join(__dirname, '..', ...f.split('/'))), `真的 repo 缺 ${f}`);
  }
});

test('圖示：用真的圖示檔打包 → zip 的內容清單與 release.json 都有 assets/yakuru.ico 與四張 PNG，解出來和原檔位元組相同（二進位檔不會被私人路徑檢查誤判）', { skip: !win, timeout: 120000 }, () => {
  const repo = fakeRepo();
  for (const f of ICON_FILES) fs.copyFileSync(path.join(__dirname, '..', ...f.split('/')), path.join(repo, 'yakuru', ...f.split('/')));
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
  fs.rmSync(path.join(repo, 'yakuru', 'data-dir.js'));
  const out = path.join(root, 'out-missing');
  expectProblem(() => rel.buildRelease({ repoRoot: repo, outDir: out, allowDirty: true }), /data-dir\.js/);
  assert.equal(fs.existsSync(path.join(out, 'yakuru-1.2.3.zip')), false);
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
    fs.appendFileSync(path.join(repo, 'yakuru', 'extra-module.js'), `\n${s}\n`);
    expectProblem(() => rel.buildRelease({ repoRoot: repo, outDir: path.join(root, 'out-priv'), allowDirty: true }), /extra-module\.js/);
  }
});

test('checkPrivateStrings：認得各種寫法，不誤判 %LOCALAPPDATA% 與一般網址', () => {
  assert.ok(rel.checkPrivateStrings('x C:\\Users\\bob y').length > 0);
  assert.ok(rel.checkPrivateStrings('"C:\\\\Users\\\\bob"').length > 0);
  assert.ok(rel.checkPrivateStrings('C:/Users/bob').length > 0);
  assert.ok(rel.checkPrivateStrings(`home ${os.homedir()}\\x`).length > 0);
  assert.deepEqual(rel.checkPrivateStrings('%LOCALAPPDATA%\\Yakuru\\data https://x.com/home/users/1'), []);
});

test('打包時暫存區多了不該有的檔（config.json、白名單外的檔）→ 打包後的檢查失敗、不留下 zip', { skip: !win, timeout: 120000 }, () => {
  const repo = fakeRepo();
  const out = path.join(root, 'out-extra');
  const err = expectProblem(() => rel.buildRelease({
    repoRoot: repo, outDir: out, allowDirty: true,
    hooks: { beforeZip(dir) { fs.writeFileSync(path.join(dir, 'config.json'), '{}'); fs.writeFileSync(path.join(dir, 'stray.txt'), 'x'); } },
  }), /config\.json/);
  assert.match([err.message, ...(err.problems || [])].join('\n'), /stray\.txt/);
  assert.equal(fs.existsSync(path.join(out, 'yakuru-1.2.3.zip')), false);
  assert.equal(fs.existsSync(path.join(out, 'SHA256SUMS.txt')), false);
});

test('打包時混進 claude-credit.json（或它的暫存檔）→ 明確報錯、不留下 zip（plans/yakuru-api-credit.md）', { skip: !win, timeout: 120000 }, () => {
  for (const [i, name] of ['claude-credit.json', 'claude-credit.json.12.ab.tmp'].entries()) {
    const out = path.join(root, `out-credit-${i}`);
    expectProblem(() => rel.buildRelease({
      repoRoot: fakeRepo(), outDir: out, allowDirty: true,
      hooks: { beforeZip(dir) { fs.writeFileSync(path.join(dir, name), '{}'); } },
    }), /zip 裡不可以有 claude-credit\.json/);
    assert.equal(fs.existsSync(path.join(out, 'yakuru-1.2.3.zip')), false);
  }
});

test('打包時混進 ai-data → 明確報錯、不留下 zip（plans/yakuru-other-ai.md）', { skip: !win, timeout: 120000 }, () => {
  const out = path.join(root, 'out-ai-data');
  expectProblem(() => rel.buildRelease({
    repoRoot: fakeRepo(), outDir: out, allowDirty: true,
    hooks: { beforeZip(dir) { fs.mkdirSync(path.join(dir, 'ai-data')); fs.writeFileSync(path.join(dir, 'ai-data', 'x.json'), '{}'); } },
  }), /zip 裡不可以有 ai-data/);
  assert.equal(fs.existsSync(path.join(out, 'yakuru-1.2.3.zip')), false);
});

function outEntries(out) {
  return fs.existsSync(out) ? fs.readdirSync(out).sort() : [];
}

function seedOld(out) {
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(path.join(out, 'yakuru-1.2.3.zip'), 'old zip');
  fs.writeFileSync(path.join(out, 'SHA256SUMS.txt'), 'old sums');
}

function assertOldKept(out) {
  assert.deepEqual(outEntries(out), ['SHA256SUMS.txt', 'yakuru-1.2.3.zip'], '只剩原本的兩個檔（沒有暫時檔）');
  assert.equal(fs.readFileSync(path.join(out, 'yakuru-1.2.3.zip'), 'utf8'), 'old zip', '舊的 zip 要保留');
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
    assert.ok(target && path.dirname(target) === out && path.basename(target) !== 'yakuru-1.2.3.zip' && /tmp/i.test(path.basename(target)), `寫到同資料夾的暫時檔名：${target}`);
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
  assert.deepEqual(outEntries(out), ['SHA256SUMS.txt', 'yakuru-1.2.3.zip']);
  assert.notEqual(fs.readFileSync(r.zipPath, 'utf8').slice(0, 7), 'old zip');
  assert.equal(fs.readFileSync(path.join(out, 'SHA256SUMS.txt'), 'utf8'), `${r.sha256}  yakuru-1.2.3.zip\n`);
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
  fs.writeFileSync(path.join(repo, '.gitignore'), 'yakuru/config.json\nyakuru/cache/\n');
  git('add', '-A');
  git('commit', '-q', '-m', 'init');
  const out = path.join(root, 'out-git');
  const r = rel.buildRelease({ repoRoot: repo, outDir: out });
  assert.equal(r.version, '1.2.3');
  fs.appendFileSync(path.join(repo, 'yakuru', 'server.js'), '\n// changed\n');
  expectProblem(() => rel.buildRelease({ repoRoot: repo, outDir: out }), /未提交/);
  fs.writeFileSync(path.join(repo, 'yakuru', 'untracked.js'), '');
  assert.equal(rel.buildRelease({ repoRoot: repo, outDir: out, allowDirty: true }).version, '1.2.3');
});

// ---------------------------------------------------------------------------
// plans/yakuru-rename.md 包 3：移除視窗的入口 uninstall.vbs、--setup（Inno Setup 7 的 setup.exe）
// ---------------------------------------------------------------------------

test('uninstall.vbs（移除視窗的入口）在白名單、從 yakuru 資料夾來、放在 zip 根目錄；打包出來的 zip 與 release.json 都有它；installer/ 的檔不進 zip', { skip: !win, timeout: 120000 }, () => {
  const w = rel.REQUIRED_FILES.find((x) => x.to === 'uninstall.vbs');
  assert.ok(w, '白名單缺 uninstall.vbs');
  assert.equal(w.from, 'yakuru/uninstall.vbs');
  const repo = fakeRepo();
  write(repo, 'yakuru/installer/yakuru.iss', '; fake\n');
  write(repo, 'yakuru/installer/wizard-image.png', 'x');
  const r = rel.buildRelease({ repoRoot: repo, outDir: path.join(root, 'out-vbs'), allowDirty: true });
  const list = zipList(r.zipPath);
  assert.ok(list.includes('uninstall.vbs'), 'zip 裡有 uninstall.vbs');
  assert.ok(!list.some((f) => f.startsWith('installer/')), 'installer/ 不進 zip');
  const ex = fs.mkdtempSync(path.join(root, 'ex-vbs-'));
  execFileSync(TAR, ['-xf', r.zipPath, '-C', ex]);
  assert.ok(JSON.parse(fs.readFileSync(path.join(ex, 'release.json'), 'utf8')).files.some((f) => f.path === 'uninstall.vbs'));
});

test('findIscc：環境變數 ISCC 有設就只看它（檔不在就報錯）；沒設依序找 LOCALAPPDATA\\Programs、ProgramFiles、ProgramFiles(x86) 底下的 Inno Setup 7；都沒有 → 報錯並說明要先安裝 Inno Setup 7', () => {
  const base = fs.mkdtempSync(path.join(root, 'iscc-'));
  const mk = (dir) => { write(dir, 'Inno Setup 7/ISCC.exe', 'x'); return path.join(dir, 'Inno Setup 7', 'ISCC.exe'); };
  const la = path.join(base, 'la');
  const pf = path.join(base, 'pf');
  const pf86 = path.join(base, 'pf86');
  const empty = path.join(base, 'empty');
  fs.mkdirSync(empty);
  const laIscc = mk(path.join(la, 'Programs'));
  const pfIscc = mk(pf);
  const pf86Iscc = mk(pf86);
  assert.deepEqual(rel.findIscc({ LOCALAPPDATA: la, ProgramFiles: pf, 'ProgramFiles(x86)': pf86 }), { path: laIscc });
  assert.deepEqual(rel.findIscc({ LOCALAPPDATA: empty, ProgramFiles: pf, 'ProgramFiles(x86)': pf86 }), { path: pfIscc });
  assert.deepEqual(rel.findIscc({ LOCALAPPDATA: empty, ProgramFiles: empty, 'ProgramFiles(x86)': pf86 }), { path: pf86Iscc });
  assert.deepEqual(rel.findIscc({ ISCC: pf86Iscc, LOCALAPPDATA: la }), { path: pf86Iscc });
  const bad = rel.findIscc({ ISCC: path.join(empty, 'nope.exe'), LOCALAPPDATA: la });
  assert.match(bad.error, /ISCC/);
  assert.match(bad.error, /Inno Setup 7/);
  const none = rel.findIscc({ LOCALAPPDATA: empty, ProgramFiles: empty });
  assert.match(none.error, /Inno Setup 7/);
  assert.equal(none.path, undefined);
});

test('--setup 找不到 ISCC.exe → 打包前就失敗（說明要先安裝 Inno Setup 7），輸出資料夾裡什麼都沒有（沒有 zip、setup.exe、雜湊檔、暫時檔）；原本的同名舊檔不動', { skip: !win, timeout: 120000 }, () => {
  const repo = fakeRepo();
  write(repo, 'yakuru/installer/yakuru.iss', '; fake\n');
  const empty = fs.mkdtempSync(path.join(root, 'noiscc-'));
  const out = path.join(root, 'out-noiscc');
  fs.mkdirSync(out);
  expectProblem(() => rel.buildRelease({ repoRoot: repo, outDir: out, allowDirty: true, setup: true, env: { LOCALAPPDATA: empty, ProgramFiles: empty } }), /Inno Setup 7/);
  assert.deepEqual(fs.readdirSync(out), [], '什麼都沒產生');
  fs.writeFileSync(path.join(out, 'SHA256SUMS.txt'), 'old\n');
  fs.writeFileSync(path.join(out, 'yakuru-setup-1.2.3.exe'), 'old');
  expectProblem(() => rel.buildRelease({ repoRoot: repo, outDir: out, allowDirty: true, setup: true, env: { ISCC: path.join(empty, 'ISCC.exe') } }), /ISCC/);
  assert.deepEqual(fs.readdirSync(out).sort(), ['SHA256SUMS.txt', 'yakuru-setup-1.2.3.exe']);
  assert.equal(fs.readFileSync(path.join(out, 'SHA256SUMS.txt'), 'utf8'), 'old\n');
});

test('--setup 時 ISCC 失敗（替身：寫出半個 setup.exe 後丟例外）→ 丟例外並帶 ISCC 的輸出，輸出資料夾裡沒有 zip、setup.exe、雜湊檔與暫時檔', { skip: !win, timeout: 120000 }, () => {
  const repo = fakeRepo();
  write(repo, 'yakuru/installer/yakuru.iss', '; fake\n');
  const fakeIscc = path.join(root, 'fake-iscc.exe');
  fs.writeFileSync(fakeIscc, 'x');
  const out = path.join(root, 'out-isccfail');
  let seen = null;
  const err = expectProblem(() => rel.buildRelease({
    repoRoot: repo, outDir: out, allowDirty: true, setup: true, env: { ISCC: fakeIscc },
    hooks: {
      runIscc: (exe, args) => {
        seen = { exe, args };
        const o = args.find((a) => a.startsWith('/O')).slice(2);
        const f = args.find((a) => a.startsWith('/F')).slice(2);
        fs.writeFileSync(path.join(o, `${f}.exe`), 'half');
        const e = new Error('compile failed');
        e.stdout = Buffer.from('Error on line 3: boom');
        throw e;
      },
    },
  }), /ISCC/);
  assert.match(err.problems.join('\n'), /boom/);
  assert.equal(seen.exe, fakeIscc);
  assert.ok(seen.args.includes('/DAppVersion=1.2.3'), seen.args.join(' '));
  assert.ok(seen.args.some((a) => a.startsWith('/DSrcDir=')), '帶暫存區的位置');
  assert.equal(seen.args[seen.args.length - 1], path.join(repo, 'yakuru', 'installer', 'yakuru.iss'));
  assert.deepEqual(fs.readdirSync(out), [], '不留半成品');
});

const ISCC_FOUND = win ? rel.findIscc(process.env) : { error: '不是 Windows' };
test(`--setup 真的呼叫 ISCC：產出 yakuru-setup-<版本>.exe（不留暫時檔）、SHA256SUMS.txt 兩行（zip 與 setup.exe 的雜湊都對）${ISCC_FOUND.error ? `（跳過：${ISCC_FOUND.error}）` : ''}`, { skip: ISCC_FOUND.error ? `需要 Inno Setup 7 的 ISCC.exe：${ISCC_FOUND.error}` : false, timeout: 240000 }, () => {
  const repo = fakeRepo({ productVersion: '2.0.1' });
  const real = path.join(__dirname, '..');
  for (const f of ['installer/yakuru.iss', 'installer/wizard-image.png', 'assets/yakuru.ico', 'assets/icon-64.png']) {
    write(repo, `yakuru/${f}`, fs.readFileSync(path.join(real, ...f.split('/'))));
  }
  const out = path.join(root, 'out-setup');
  const r = rel.buildRelease({ repoRoot: repo, outDir: out, allowDirty: true, setup: true });
  assert.equal(path.basename(r.setupPath), 'yakuru-setup-2.0.1.exe');
  assert.deepEqual(fs.readdirSync(out).sort(), ['SHA256SUMS.txt', 'yakuru-2.0.1.zip', 'yakuru-setup-2.0.1.exe']);
  const sha = (p) => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
  assert.equal(fs.readFileSync(path.join(out, 'SHA256SUMS.txt'), 'utf8'),
    `${sha(path.join(out, 'yakuru-2.0.1.zip'))}  yakuru-2.0.1.zip\n${sha(path.join(out, 'yakuru-setup-2.0.1.exe'))}  yakuru-setup-2.0.1.exe\n`);
  assert.equal(fs.readFileSync(r.setupPath).subarray(0, 2).toString('latin1'), 'MZ', '是 Windows 執行檔');
  assert.equal(r.setupSha256, sha(r.setupPath));
});

test('不帶 --setup：輸出和以前相同（只有 zip 與一行的 SHA256SUMS.txt），不找 ISCC', { skip: !win, timeout: 120000 }, () => {
  const repo = fakeRepo();
  const out = path.join(root, 'out-nosetup');
  const r = rel.buildRelease({ repoRoot: repo, outDir: out, allowDirty: true, env: {}, hooks: { runIscc: () => { throw new Error('不該呼叫 ISCC'); } } });
  assert.deepEqual(fs.readdirSync(out).sort(), ['SHA256SUMS.txt', 'yakuru-1.2.3.zip']);
  assert.equal(fs.readFileSync(r.sumsPath, 'utf8').trim().split('\n').length, 1);
  assert.equal(r.setupPath, undefined);
});

test(`setup.exe 的結束代碼（/VERYSILENT、隔離環境）：裝好＝0、失敗＝20、沒有拿到結果＝21，靜默時不會停下來等人${ISCC_FOUND.error ? `（跳過：${ISCC_FOUND.error}）` : ''}`, {
  skip: ISCC_FOUND.error ? `需要 Inno Setup 7 的 ISCC.exe：${ISCC_FOUND.error}` : (Number(process.versions.node.split('.')[0]) < 24 ? '跑測試的 node 不到 24（install.ps1 會想下載 Node）' : false),
  timeout: 480000,
}, async () => {
  const repo = path.resolve(__dirname, '..', '..');
  const out = path.join(root, 'out-setup-exit');
  const r = rel.buildRelease({ repoRoot: repo, outDir: out, allowDirty: true, setup: true });
  const keyName = `yakuru-test-${crypto.randomBytes(6).toString('hex')}`;
  const { execFile } = require('node:child_process');
  const runSilent = (name, extraArgs) => {
    const iso = fs.mkdtempSync(path.join(root, `setup-${name}-`));
    for (const d of ['local', 'tmp', 'sm']) fs.mkdirSync(path.join(iso, d));
    const key = `HKCU:\\Software\\${keyName}\\${name}\\Yakuru`;
    const env = { ...process.env, LOCALAPPDATA: path.join(iso, 'local'), TEMP: path.join(iso, 'tmp'), TMP: path.join(iso, 'tmp'),
      PATH: `${path.dirname(process.execPath)};${process.env.PATH}`,
      IMT_SETUP_TEST_ARGS: `-NoStart -StartMenuDir "${path.join(iso, 'sm')}" -UninstallKey ${key} ${extraArgs(iso)}`.trim() };
    for (const k of Object.keys(env)) if (/^IMT_/i.test(k) && k !== 'IMT_SETUP_TEST_ARGS') delete env[k];
    return new Promise((resolve) => {
      execFile(r.setupPath, ['/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART'], { env, windowsHide: true, timeout: 150000 }, (err) => {
        resolve({ code: err ? (typeof err.code === 'number' ? err.code : `${err.code}${err.killed ? '（逾時被結束：靜默時停下來了）' : ''}`) : 0, iso });
      });
    });
  };
  try {
    const ok = await runSilent('ok', () => '');
    assert.equal(ok.code, 0, '裝好＝0');
    assert.ok(fs.existsSync(path.join(ok.iso, 'local', 'Yakuru', 'app', 'current.json')), '真的裝進暫存的 LOCALAPPDATA');
    assert.ok(fs.existsSync(path.join(ok.iso, 'sm', 'Yakuru', 'Yakuru.lnk')), '捷徑在暫存的開始功能表');
    const failed = await runSilent('failed', (iso) => `-ImportFrom "${path.join(iso, 'no-such-folder')}"`);
    assert.equal(failed.code, 20, 'install.ps1 說沒裝上＝20');
    assert.equal(fs.existsSync(path.join(failed.iso, 'local', 'Yakuru')), false);
    const none = await runSilent('none', (iso) => `-ResultFile "${path.join(iso, 'dup.json')}"`);
    assert.equal(none.code, 21, '沒有拿到結果＝21');
    assert.equal(fs.existsSync(path.join(none.iso, 'local', 'Yakuru')), false);
  } finally {
    try { execFileSync('reg.exe', ['delete', `HKCU\\Software\\${keyName}`, '/f'], { stdio: 'ignore', windowsHide: true }); } catch { }
  }
});

test('installer/yakuru.iss：有 GetCustomSetupExitCode，failed 回 20、沒有拿到結果回 21，其他（installed／staged／stagedNoTray）回 0', () => {
  const iss = fs.readFileSync(path.join(__dirname, '..', 'installer', 'yakuru.iss'), 'utf8');
  assert.match(iss, /ExitInstallFailed = 20;/);
  assert.match(iss, /ExitNoResult = 21;/);
  const fn = /function GetCustomSetupExitCode: Integer;\s*begin([\s\S]*?)\bend;/.exec(iss);
  assert.ok(fn, '有 GetCustomSetupExitCode');
  assert.match(fn[1], /Result := 0;/);
  assert.match(fn[1], /if not GotResult then Result := ExitNoResult/);
  assert.match(fn[1], /else if Outcome = 'failed' then Result := ExitInstallFailed;/);
});

test('漫畫本機翻譯：清單 requirements 指到的每一份鎖定檔都在白名單（components/requirements-manga.txt 也在），從 yakuru 資料夾來', () => {
  const to = new Set(rel.REQUIRED_FILES.map((f) => f.to));
  assert.ok(to.has('components/requirements-manga.txt'));
  assert.equal(rel.REQUIRED_FILES.find((f) => f.to === 'components/requirements-manga.txt').from, 'yakuru/components/requirements-manga.txt');
  const manifest = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'components-manifest.json'), 'utf8'));
  const reqs = [...new Set(Object.values(manifest.components).map((c) => c.requirements).filter(Boolean))];
  assert.ok(reqs.includes('requirements-manga.txt'));
  for (const r of reqs) assert.ok(to.has(`components/${r}`), `白名單缺 components/${r}`);
});
