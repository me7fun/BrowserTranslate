'use strict';
// 可選元件測試用的假執行檔（components.js 的 spawn 被測試換成「node 本檔 <原本的指令> <參數…>」）。
// 依原本的指令名稱扮演：
//   tar.exe            -tf <zip>／-xf <zip> -C <dir> [--strip-components N 前綴]（zip 是假格式：JSON { fakezip: true, entries: { 名稱: 內容｜null(資料夾) } }；
//                      給了前綴就只解這個前綴底下的、去掉前 N 層；一個都沒有 → 結束碼 1，同 bsdtar）
//   llama-server.exe   --version → 結束碼 0；-m <模型> …（暖機）→ 一直跑到被結束（不開埠：測試的 HTTP 是假的）
//   speech.exe         --version → 印 speech.cpp <版本>（FAKE_SPEECH_VERSION，預設 0.17.0）、結束碼 0
//   whisper-venv（含換環境時的 whisper-venv.imt-new-*、whisper-venv.old-*）裡的 python.exe：
//     -I [-X imt_instance=…] -m pip list --format=json｜download -r <req> -d <dir>｜install … -r <req>｜uninstall -y <名稱…>
//     -I -c "import a, b; from c.d import e"（照 venv 裡的 fake-site.json 判斷套件在不在）；
//     -I -c "…all(u.find_spec(m) for m in ('a', 'b'))…"（漫畫的輕量檢查：只看套件在不在）；
//     -I -c "import torch, …; print(torch.__version__, torch.cuda.is_available())"（漫畫的安裝 selftest：印「torch 版本 True」）
//     -I -B -c "…download_model(…)…" <模型>（換環境時比對模型位置）：在 FAKE_TOOL_HF 裡找 models--*--faster-whisper-<模型>\snapshots\<一個>\model.bin，
//       印 { path }；沒有 → path 是 null
//   其他 python.exe（受管的 Python）：-I -m venv <dir> → 建 <dir>\Scripts\python.exe、pyvenv.cfg（home＝這個 python 的資料夾）、fake-site.json
// 環境變數：
//   FAKE_TOOL_FAIL＝逗號分隔的失敗點：venv、pip-list、pip-download、pip-install（先裝一個新套件再失敗）、
//     pip-uninstall、selftest、llama-version、tar-list、tar-extract（解一個檔後失敗）、import-<模組>（自檢時那個模組匯入失敗）、
//     new-selftest、new-model（只有假 venv 建出來的、有 pyvenv.cfg 的環境才失敗：自檢失敗、找不到模型）、model-probe（比對模型的指令本身失敗）
//   FAKE_TOOL_DELAY＝「失敗點=毫秒」逗號分隔：動作前先等、不輸出（測取消、關機、沒有進度的逾時）；
//     pip-download-trickle＝毫秒：pip download 先花這麼久、每 20 毫秒往 -d 資料夾的一個檔追加一個位元組（有進度、沒有輸出）
//   FAKE_TOOL_LOG＝每次執行追加一行 JSON { tool, cmd, dir（python 所在的環境資料夾名）, args }
const fs = require('node:fs');
const path = require('node:path');

const [cmd, ...args] = process.argv.slice(2);
const fail = new Set(String(process.env.FAKE_TOOL_FAIL || '').split(',').filter(Boolean));
const delays = Object.fromEntries(String(process.env.FAKE_TOOL_DELAY || '').split(',').filter(Boolean).map((kv) => {
  const [k, v] = kv.split('=');
  return [k, Number(v) || 0];
}));
const base = path.basename(cmd).toLowerCase();
const MODULES = {
  numpy: 'numpy', cv2: 'opencv-python-headless', PIL: 'pillow', faster_whisper: 'faster-whisper', onnxruntime: 'onnxruntime', ctranslate2: 'ctranslate2', sys: null,
  torch: 'torch', torchvision: 'torchvision', transformers: 'transformers', safetensors: 'safetensors', tokenizers: 'tokenizers', huggingface_hub: 'huggingface-hub',
  importlib: null,
};

function log(tool) {
  if (process.env.FAKE_TOOL_LOG) fs.appendFileSync(process.env.FAKE_TOOL_LOG, `${JSON.stringify({ tool, cmd: base, dir: path.basename(path.dirname(path.dirname(cmd))), args })}\n`);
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
    const strip = Number(after('--strip-components') || 0);
    const valued = new Set(['-xf', '-C', '--strip-components']);
    const prefix = args.find((a, i) => i > 0 && !a.startsWith('-') && !valued.has(args[i - 1]));
    const picked = Object.entries(data.entries)
      .filter(([name]) => !prefix || (name.startsWith(prefix) && name.length > prefix.length))
      .map(([name, content]) => [name.split('/').slice(strip).join('/'), content])
      .filter(([name]) => name);
    if (!picked.length) return 1;
    let n = 0;
    for (const [name, content] of picked) {
      const dest = path.join(dir, name);
      if (content === null) fs.mkdirSync(dest, { recursive: true });
      else { fs.mkdirSync(path.dirname(dest), { recursive: true }); fs.writeFileSync(dest, content); }
      n += 1;
      if (n === 1 && await step('tar-extract')) return 2;
    }
    return 0;
  }
  if (base === 'speech.exe' || base === 'speech') {
    // speech.cpp：--version → 「speech.cpp <FAKE_SPEECH_VERSION（預設 0.17.0）>, C API 4.1」、結束碼 0（失敗點 speech-version → 1）
    log('speech');
    if (await step('speech-version')) return 1;
    process.stdout.write(`speech.cpp ${process.env.FAKE_SPEECH_VERSION || '0.17.0'}, C API 4.1\n`);
    return 0;
  }
  if (base === 'llama-server.exe' || base === 'llama-server') {
    if (args.includes('-m')) {
      log('llama-serve');
      await new Promise(() => { setInterval(() => {}, 1000); }); // 跑到被結束
    }
    log('llama');
    return (await step('llama-version')) ? 1 : 0;
  }
  if (base === 'python.exe' || base === 'python' || base === 'python3') {
    const venvDir = path.dirname(path.dirname(cmd));
    const isVenv = /^whisper-venv(\.imt-new-[0-9a-f]{8}|\.old-\d{8}-[0-9a-f]{8})?$/i.test(path.basename(venvDir));
    let a = args.slice();
    if (a[0] === '-I') a = a.slice(1);
    if (a[0] === '-X') a = a.slice(2);
    if (a[0] === '-B') a = a.slice(1);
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
    const isNew = fs.existsSync(path.join(venvDir, 'pyvenv.cfg'));
    if (a[0] === '-c' && a[1].includes('download_model(')) {
      log('model-probe');
      if (await step('model-probe')) return 1;
      const hub = process.env.FAKE_TOOL_HF || '';
      let found = null;
      try {
        const repo = fs.readdirSync(hub).find((n) => n.startsWith('models--') && n.endsWith(`--faster-whisper-${a[2]}`));
        const snaps = path.join(hub, repo, 'snapshots');
        found = fs.readdirSync(snaps).map((n) => path.join(snaps, n)).find((d) => fs.existsSync(path.join(d, 'model.bin'))) || null;
      } catch { found = null; }
      if (isNew && fail.has('new-model')) found = null;
      process.stdout.write(`${JSON.stringify({ path: found })}\n`);
      return 0;
    }
    if (a[0] === '-c') {
      log('selftest');
      if (await step('selftest')) return 1;
      if (isNew && fail.has('new-selftest')) return 1;
      const has = (m) => MODULES[m] === null || Boolean(MODULES[m] && site[MODULES[m]]);
      // 輕量檢查「all(u.find_spec(m) for m in ('a', 'b'))」：只看套件在不在（不算匯入，import-<模組> 的失敗點不影響）
      const spec = /find_spec\(m\) for m in \(([^)]*)\)/.exec(a[1]);
      if (spec) return [...spec[1].matchAll(/'([A-Za-z0-9_]+)'/g)].map((x) => x[1]).every(has) ? 0 : 1;
      // 「import a, b」與「from a.b import c」（模組看最上層的套件名），以 ; 分隔；
      // 「print(torch.__version__, torch.cuda.is_available())」→ 印 venv 裡 torch 的版本與 FAKE_TOOL_CUDA（預設 True）
      const mods = [];
      const prints = [];
      for (const stmt of a[1].split(';').map((s) => s.trim()).filter(Boolean)) {
        const from = /^from\s+([A-Za-z0-9_.]+)\s+import\s+/.exec(stmt);
        if (from) mods.push(from[1].split('.')[0]);
        else if (/^import\s+/.test(stmt)) for (const m of stmt.replace(/^import\s+/, '').split(',')) mods.push(m.trim().split('.')[0]);
        else if (stmt === 'print(torch.__version__, torch.cuda.is_available())') prints.push(`${site.torch || ''} ${process.env.FAKE_TOOL_CUDA || 'True'}`);
        else return 1;
      }
      if (mods.some((m) => fail.has(`import-${m}`))) return 1;
      if (!mods.every(has)) return 1;
      for (const p of prints) process.stdout.write(`${p}\n`);
      return 0;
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
        const dir = after('-d');
        if (delays['pip-download-trickle']) {
          const end = Date.now() + delays['pip-download-trickle'];
          while (Date.now() < end) { fs.appendFileSync(path.join(dir, 'partial.bin'), 'x'); await sleep(20); }
          fs.rmSync(path.join(dir, 'partial.bin'), { force: true });
        }
        if (await step('pip-download')) return 1;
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
  log('unknown');
  return 9;
}

main().then((code) => { process.exitCode = code; }, () => { process.exitCode = 99; });
