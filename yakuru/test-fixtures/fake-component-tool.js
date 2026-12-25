'use strict';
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
    log('speech');
    if (await step('speech-version')) return 1;
    process.stdout.write(`speech.cpp ${process.env.FAKE_SPEECH_VERSION || '0.17.0'}, C API 4.1\n`);
    return 0;
  }
  if (base === 'llama-server.exe' || base === 'llama-server') {
    if (args.includes('-m')) {
      log('llama-serve');
      await new Promise(() => { setInterval(() => {}, 1000); });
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
        found = fs.readdirSync(snaps).map((n) => path.join(snaps, n))[0] || null;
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
      const spec = /find_spec\(m\) for m in \(([^)]*)\)/.exec(a[1]);
      if (spec) return [...spec[1].matchAll(/'([A-Za-z0-9_]+)'/g)].map((x) => x[1]).every(has) ? 0 : 1;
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
