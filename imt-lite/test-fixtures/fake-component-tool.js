'use strict';
// 可選元件測試用的假執行檔（components.js 的 spawn 被測試換成「node 本檔 <原本的指令> <參數…>」）。
// 依原本的指令名稱扮演：
//   tar.exe            -tf <zip>／-xf <zip> -C <dir>（zip 是假格式：JSON { fakezip: true, entries: { 名稱: 內容｜null(資料夾) } }）
//   llama-server.exe   --version → 結束碼 0
//   whisper-venv 裡的 python.exe：
//     -I [-X imt_instance=…] -m pip list --format=json｜download -r <req> -d <dir>｜install … -r <req>｜uninstall -y <名稱…>
//     -I -c "import a, b"（照 venv 裡的 fake-site.json 判斷套件在不在）
//   其他 python.exe（受管的 Python）：-I -m venv <dir> → 建 <dir>\Scripts\python.exe、pyvenv.cfg（home＝這個 python 的資料夾）、fake-site.json
//   其他 .exe 帶 /quiet：Python 安裝程式（TargetDir=… → 建 python.exe；/uninstall → 刪掉當初裝的資料夾）
// 環境變數：
//   FAKE_TOOL_FAIL＝逗號分隔的失敗點：installer、uninstall、venv、pip-list、pip-download、pip-install（先裝一個新套件再失敗）、
//     pip-uninstall、selftest、llama-version、tar-list、tar-extract（解一個檔後失敗）
//   FAKE_TOOL_DELAY＝「失敗點=毫秒」逗號分隔：動作前先等（測取消、關機）
//   FAKE_TOOL_LOG＝每次執行追加一行 JSON { tool, args }
const fs = require('node:fs');
const path = require('node:path');

const [cmd, ...args] = process.argv.slice(2);
const fail = new Set(String(process.env.FAKE_TOOL_FAIL || '').split(',').filter(Boolean));
const delays = Object.fromEntries(String(process.env.FAKE_TOOL_DELAY || '').split(',').filter(Boolean).map((kv) => {
  const [k, v] = kv.split('=');
  return [k, Number(v) || 0];
}));
const base = path.basename(cmd).toLowerCase();
const MODULES = { numpy: 'numpy', cv2: 'opencv-python-headless', PIL: 'pillow', faster_whisper: 'faster-whisper', sys: null };

function log(tool) {
  if (process.env.FAKE_TOOL_LOG) fs.appendFileSync(process.env.FAKE_TOOL_LOG, `${JSON.stringify({ tool, cmd: base, args })}\n`);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function step(key) { if (delays[key]) await sleep(delays[key]); return fail.has(key); }
function readReq(file) {
  const out = [];
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = /^([A-Za-z0-9][A-Za-z0-9._-]*)==([^\s\\]+)/.exec(line.trim());
    if (m) out.push({ name: m[1].toLowerCase().replace(/[-_.]+/g, '-'), version: m[2] });
  }
  return out;
}
const after = (flag) => { const i = args.indexOf(flag); return i >= 0 ? args[i + 1] : undefined; };

async function main() {
  if (base === 'tar.exe' || base === 'tar') {
    log('tar');
    const zip = after('-tf') || after('-xf');
    const data = JSON.parse(fs.readFileSync(zip, 'utf8'));
    if (args.includes('-tf')) {
      if (await step('tar-list')) return 2;
      for (const name of Object.keys(data.entries)) process.stdout.write(`${name}\n`);
      return 0;
    }
    const dir = after('-C');
    let n = 0;
    for (const [name, content] of Object.entries(data.entries)) {
      const dest = path.join(dir, name);
      if (content === null) fs.mkdirSync(dest, { recursive: true });
      else { fs.mkdirSync(path.dirname(dest), { recursive: true }); fs.writeFileSync(dest, content); }
      n += 1;
      if (n === 1 && await step('tar-extract')) return 2;
    }
    return 0;
  }
  if (base === 'llama-server.exe' || base === 'llama-server') {
    log('llama');
    return (await step('llama-version')) ? 1 : 0;
  }
  if (base === 'python.exe' || base === 'python' || base === 'python3') {
    const venvDir = path.dirname(path.dirname(cmd));
    const isVenv = path.basename(venvDir).toLowerCase() === 'whisper-venv';
    let a = args.slice();
    if (a[0] === '-I') a = a.slice(1);
    if (a[0] === '-X') a = a.slice(2);
    if (!isVenv) {
      log('python');
      if (a[0] === '-m' && a[1] === 'venv') {
        if (await step('venv')) return 1;
        const dir = a[2];
        fs.mkdirSync(path.join(dir, 'Scripts'), { recursive: true });
        fs.writeFileSync(path.join(dir, 'Scripts', 'python.exe'), 'fake');
        fs.writeFileSync(path.join(dir, 'pyvenv.cfg'), `home = ${path.dirname(cmd)}\ninclude-system-site-packages = false\n`);
        fs.writeFileSync(path.join(dir, 'fake-site.json'), JSON.stringify({ pip: '24.0' }));
        return 0;
      }
      return 1;
    }
    const siteFile = path.join(venvDir, 'fake-site.json');
    let site = {};
    try { site = JSON.parse(fs.readFileSync(siteFile, 'utf8')); } catch { site = { pip: '24.0' }; }
    const save = () => fs.writeFileSync(siteFile, JSON.stringify(site));
    if (a[0] === '-c') {
      log('selftest');
      if (await step('selftest')) return 1;
      const mods = a[1].replace(/^import\s+/, '').split(',').map((s) => s.trim());
      return mods.every((m) => MODULES[m] === null || (MODULES[m] && site[MODULES[m]])) ? 0 : 1;
    }
    if (a[0] === '-m' && a[1] === 'pip') {
      const sub = a[2];
      log(`pip-${sub}`);
      if (sub === 'list') {
        if (await step('pip-list')) return 1;
        process.stdout.write(`${JSON.stringify(Object.entries(site).map(([name, version]) => ({ name, version })))}\n`);
        return 0;
      }
      if (sub === 'download') {
        if (await step('pip-download')) return 1;
        const dir = after('-d');
        for (const p of readReq(after('-r'))) fs.writeFileSync(path.join(dir, `${p.name}-${p.version}.whl`), 'wheel');
        return 0;
      }
      if (sub === 'install') {
        const failing = await step('pip-install');
        for (const p of readReq(after('-r'))) {
          const isNew = !site[p.name];
          site[p.name] = p.version;
          if (failing && isNew) { save(); return 1; }
        }
        save();
        return failing ? 1 : 0;
      }
      if (sub === 'uninstall') {
        if (await step('pip-uninstall')) return 1;
        const names = a.slice(3).filter((x) => !x.startsWith('-'));
        for (const n of names) delete site[n];
        save();
        return 0;
      }
    }
    return 1;
  }
  if (args.includes('/quiet')) {
    const marker = `${cmd}.fake-target`;
    if (args.includes('/uninstall')) {
      log('uninstall');
      if (await step('uninstall')) return 1;
      let target = null;
      try { target = fs.readFileSync(marker, 'utf8'); } catch { target = null; }
      if (target) fs.rmSync(target, { recursive: true, force: true });
      fs.rmSync(marker, { force: true });
      return 0;
    }
    log('installer');
    if (await step('installer')) return 1603;
    const td = args.find((x) => x.startsWith('TargetDir='));
    const target = td.slice('TargetDir='.length);
    fs.mkdirSync(target, { recursive: true });
    fs.writeFileSync(path.join(target, 'python.exe'), 'fake-python');
    fs.writeFileSync(marker, target);
    return 0;
  }
  log('unknown');
  return 9;
}

main().then((code) => { process.exitCode = code; }, () => { process.exitCode = 99; });
