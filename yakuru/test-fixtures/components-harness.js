'use strict';
// 可選元件測試的共用工具：暫存根目錄、假 HTTPS（把 https.get 轉到本機的 http 伺服器，原本的主機名放在標頭裡）、
// 假執行檔的 spawn、測試清單與鎖定檔。不連外網、不執行任何下載回來的檔、不碰真的 %LOCALAPPDATA%\Yakuru。
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const crypto = require('node:crypto');
const childProcess = require('node:child_process');

const FAKE_TOOL = path.join(__dirname, 'fake-component-tool.js');
const sha = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
const HASH = 'a'.repeat(64);

// routes：Map「主機＋路徑」→ { body } | { redirect } | { status } | { hang, body }（送一半就停）| { body, noLength }（不帶 Content-Length）
async function startFakeHttps() {
  const routes = new Map();
  const hits = [];
  const sockets = new Set();
  const server = http.createServer((req, res) => {
    const key = `${req.headers['x-orig-host']}${req.url}`;
    hits.push(key);
    const r = routes.get(key);
    if (!r) { res.writeHead(404); res.end(); return; }
    if (r.redirect) { res.writeHead(302, { Location: r.redirect }); res.end(); return; }
    if (r.status) { res.writeHead(r.status); res.end(); return; }
    if (r.hang) {
      res.writeHead(200, { 'Content-Length': r.body.length });
      res.write(r.body.subarray(0, Math.floor(r.body.length / 2)));
      return; // 不結束：等用戶端取消
    }
    if (r.noLength) { res.writeHead(200); res.end(r.body); return; }
    res.writeHead(200, { 'Content-Length': r.body.length });
    res.end(r.body);
  });
  server.on('connection', (s) => { sockets.add(s); s.on('close', () => sockets.delete(s)); });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const { port } = server.address();
  const get = (url, opts, cb) => {
    const u = new URL(url);
    return http.get({ host: '127.0.0.1', port, path: u.pathname + u.search, headers: { ...(opts && opts.headers), 'x-orig-host': u.host }, agent: false }, cb);
  };
  const close = () => new Promise((r) => { for (const s of sockets) s.destroy(); server.close(() => r()); });
  return { routes, hits, get, close, port };
}

// ctl：{ fail: Set, delay: {}, log: 檔案 }（測試中途可以改）
function fakeSpawn(ctl) {
  return (cmd, args, opts) => childProcess.spawn(process.execPath, [FAKE_TOOL, cmd, ...args], {
    ...opts,
    env: {
      ...opts.env,
      FAKE_TOOL_FAIL: [...ctl.fail].join(','),
      FAKE_TOOL_DELAY: Object.entries(ctl.delay).map(([k, v]) => `${k}=${v}`).join(','),
      FAKE_TOOL_LOG: ctl.log || '',
    },
  });
}
function toolLog(ctl) {
  try { return fs.readFileSync(ctl.log, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)); } catch { return []; }
}

const REQS = {
  'requirements-image.txt': `# 測試用\nnumpy==2.1.0 \\\n    --hash=sha256:${HASH}\nopencv-python-headless==4.10.0.84 --hash=sha256:${HASH}\npillow==11.0.0 --hash=sha256:${HASH}\n`,
  'requirements-asr.txt': `numpy==2.1.0 --hash=sha256:${HASH}\nfaster-whisper==1.1.0 --hash=sha256:${HASH}\nctranslate2==4.5.0 --hash=sha256:${HASH}\nonnxruntime==1.20.0 --hash=sha256:${HASH}\n`,
  // 漫畫本機翻譯：和 image-render／asr 共用 numpy、pillow、tokenizers（同一版），另有 CUDA 版 torch（版本帶 +cu128）
  'requirements-manga.txt': `numpy==2.1.0 --hash=sha256:${HASH}\npillow==11.0.0 --hash=sha256:${HASH}\ntorch==2.11.0+cu128 --hash=sha256:${HASH}\n`
    + `torchvision==0.26.0+cu128 --hash=sha256:${HASH}\ntransformers==5.27.1 --hash=sha256:${HASH}\nsafetensors==0.8.0 --hash=sha256:${HASH}\n`
    + `tokenizers==0.23.3 --hash=sha256:${HASH}\nhuggingface-hub==2.6.0 --hash=sha256:${HASH}\n`,
};

// 漫畫本機翻譯的模型檔（假內容；清單的 name 加前綴、target 可含子資料夾）
const MANGA_LOCAL_TARGETS = [
  'detector/config.json', 'detector/preprocessor_config.json', 'detector/model.safetensors',
  'manga-ocr/config.json', 'manga-ocr/preprocessor_config.json', 'manga-ocr/pytorch_model.bin', 'manga-ocr/vocab.txt', 'manga-ocr/tokenizer_config.json',
  'lama/big-lama.pt', 'lama/lama_large_512px.ckpt',
];
const MANGA_OCR_VL_TARGETS = ['config.json', 'generation_config.json', 'preprocessor_config.json', 'chat_template.jinja', 'tokenizer.json', 'tokenizer_config.json', 'model.safetensors'];
const mangaName = (target) => target.replace(/\//g, '-');
const vlName = (target) => `vl-${target}`;
const MANGA_BUFS = Object.fromEntries([
  ...MANGA_LOCAL_TARGETS.map((t) => [mangaName(t), Buffer.from(`MANGA-${t}`)]),
  ...MANGA_OCR_VL_TARGETS.map((t) => [vlName(t), Buffer.from(`VL-${t}-CONTENT`)]),
]);

const FILES = {
  // 官方 Python 的 NuGet 套件（假 zip）：tools/ 底下才是 Python，根目錄還有 NuGet 自己的檔
  pythonNupkg: Buffer.from(JSON.stringify({ fakezip: true, entries: {
    'tools/python.exe': 'fake-python', 'tools/python313.dll': 'dll', 'tools/Lib/venv/__init__.py': '', 'python.nuspec': '<nuspec/>', '[Content_Types].xml': '<x/>',
  } })),
  modelBin: Buffer.from('MODEL-BINARY'),
  modelConfig: Buffer.from('{"fake":true}'),
  modelPreprocessor: Buffer.from('{"feature_size":128}'),
  modelTokenizer: Buffer.from('{"tokenizer":"fake"}'),
  modelVocabulary: Buffer.from('["a","b"]'),
  llamaZip: Buffer.from(JSON.stringify({ fakezip: true, entries: { 'llama-server.exe': 'x', 'ggml-cuda.dll': 'y', 'licenses/': null } })),
  cudartZip: Buffer.from(JSON.stringify({ fakezip: true, entries: { 'cudart64_12.dll': 'z' } })),
  plamo2b: Buffer.from('GGUF-2B-MODEL'),
  plamo8b: Buffer.from('GGUF-8B-MODEL-LARGER'),
};

const fileEntry = (host, p, buf, name, extra = {}) => ({ url: `https://${host}${p}`, sha256: sha(buf), size: buf.length, name, ...extra });
const common = (v) => ({ available: true, version: v, sourcePage: 'https://example.org/src', licensePage: 'https://example.org/license', installedSize: 1000 });

function fullManifest() {
  return {
    schema: 1,
    components: {
      'python-env': { ...common('3.13.1'), files: [fileEntry('api.nuget.org', '/v3-flatcontainer/python/3.13.1/python.3.13.1.nupkg', FILES.pythonNupkg, 'python.3.13.1.nupkg')] },
      'image-render': { ...common('1'), downloadSize: 500, requirements: 'requirements-image.txt' },
      asr: {
        ...common('1'), downloadSize: 500, requirements: 'requirements-asr.txt',
        files: [
          fileEntry('huggingface.co', '/m/resolve/r1/model.bin', FILES.modelBin, 'model.bin', { target: 'model.bin' }),
          fileEntry('huggingface.co', '/m/resolve/r1/config.json', FILES.modelConfig, 'config.json', { target: 'config.json' }),
          fileEntry('huggingface.co', '/m/resolve/r1/preprocessor_config.json', FILES.modelPreprocessor, 'preprocessor_config.json', { target: 'preprocessor_config.json' }),
          fileEntry('huggingface.co', '/m/resolve/r1/tokenizer.json', FILES.modelTokenizer, 'tokenizer.json', { target: 'tokenizer.json' }),
          fileEntry('huggingface.co', '/m/resolve/r1/vocabulary.json', FILES.modelVocabulary, 'vocabulary.json', { target: 'vocabulary.json' }),
        ],
      },
      'llama-server': {
        ...common('b1'),
        files: [
          fileEntry('github.com', '/ggml-org/llama.cpp/releases/download/b1/llama-bin.zip', FILES.llamaZip, 'llama-bin.zip'),
          fileEntry('github.com', '/ggml-org/llama.cpp/releases/download/b1/cudart.zip', FILES.cudartZip, 'cudart.zip'),
        ],
      },
      'plamo-2b': { ...common('q4'), minVramMb: 4000, files: [fileEntry('huggingface.co', '/p/2b.gguf', FILES.plamo2b, 'plamo-2b.gguf')] },
      'plamo-8b': { ...common('q4'), minVramMb: 16000, files: [fileEntry('huggingface.co', '/p/8b.gguf', FILES.plamo8b, 'plamo-8b.gguf')] },
      'manga-local': {
        ...common('torch-2.11.0+cu128'), downloadSize: 700, requirements: 'requirements-manga.txt',
        files: MANGA_LOCAL_TARGETS.map((t) => fileEntry(t.startsWith('lama/big') ? 'github.com' : 'huggingface.co', `/manga/r1/${t}`, MANGA_BUFS[mangaName(t)], mangaName(t), { target: t })),
      },
      'manga-ocr-vl': {
        ...common('1.5'),
        files: MANGA_OCR_VL_TARGETS.map((t) => fileEntry('huggingface.co', `/vl/r1/${t}`, MANGA_BUFS[vlName(t)], vlName(t), { target: t })),
      },
    },
  };
}

// 把清單裡的每個檔放到假 HTTPS 上
function serveManifest(fake, manifest) {
  const bufs = {
    'python.3.13.1.nupkg': FILES.pythonNupkg, 'model.bin': FILES.modelBin, 'config.json': FILES.modelConfig,
    'preprocessor_config.json': FILES.modelPreprocessor, 'tokenizer.json': FILES.modelTokenizer, 'vocabulary.json': FILES.modelVocabulary,
    'llama-bin.zip': FILES.llamaZip, 'cudart.zip': FILES.cudartZip, 'plamo-2b.gguf': FILES.plamo2b, 'plamo-8b.gguf': FILES.plamo8b,
    ...MANGA_BUFS,
  };
  for (const e of Object.values(manifest.components)) {
    for (const f of e.files || []) {
      const u = new URL(f.url);
      fake.routes.set(`${u.host}${u.pathname}`, { body: bufs[f.name] });
    }
  }
}

function makeRoot(prefix = 'yakuru-components-') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  const root = path.join(dir, 'root');
  const reqDir = path.join(dir, 'reqs');
  fs.mkdirSync(root, { recursive: true });
  fs.mkdirSync(reqDir, { recursive: true });
  for (const [name, text] of Object.entries(REQS)) fs.writeFileSync(path.join(reqDir, name), text);
  return { dir, root, reqDir, hf: path.join(dir, 'hf'), log: path.join(dir, 'tool.log') };
}

const quietLog = { info() {}, warn() {} };

// createComponents 的測試選項（各項可覆寫）
function componentOptions(env, fake, ctl, extra = {}) {
  return {
    root: env.root,
    manifest: fullManifest(),
    requirementsDir: env.reqDir,
    spawn: fakeSpawn(ctl),
    httpsGet: fake.get,
    execGpu: async () => 'NVIDIA Test GPU, 12000\n',
    diskFree: () => 1e12,
    hfHubDir: env.hf,
    tarCommand: path.join(env.dir, 'bin', 'tar.exe'),
    killTree: async (child) => { try { child.kill(); } catch { /* 已結束 */ } },
    listProcesses: async () => [],
    killProcess: async () => {},
    // 本機翻譯的暖機：假的 llama-server 不開埠，HTTP 也用假的（/health、/completion 一律 200）；暖機的測試另外換掉
    warmupHttp: async () => ({ status: 200, json: { content: 'x' } }),
    freePort: async () => 45678,
    log: quietLog,
    limits: { recoveryPollMs: 10, recoveryWaitMs: 200 },
    ...extra,
  };
}

// 假的 venv（手動裝的現況）：whisper-venv\Scripts\python.exe＋fake-site.json
function makeVenv(root, packages = {}) {
  fs.mkdirSync(path.join(root, 'whisper-venv', 'Scripts'), { recursive: true });
  fs.writeFileSync(path.join(root, 'whisper-venv', 'Scripts', 'python.exe'), 'fake');
  fs.writeFileSync(path.join(root, 'whisper-venv', 'fake-site.json'), JSON.stringify({ pip: '24.0', ...packages }));
}
const readSite = (root) => JSON.parse(fs.readFileSync(path.join(root, 'whisper-venv', 'fake-site.json'), 'utf8'));

module.exports = {
  FAKE_TOOL, HASH, FILES, REQS, MANGA_BUFS, MANGA_LOCAL_TARGETS, MANGA_OCR_VL_TARGETS, mangaName, vlName, sha, startFakeHttps, fakeSpawn, toolLog, fullManifest, serveManifest, fileEntry,
  makeRoot, quietLog, componentOptions, makeVenv, readSite,
};
