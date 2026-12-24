'use strict';
// 譯圖產生器的 Node 端呼叫器（plans/imt-lite-image-render.md 步驟 B 與審查後修訂 3、4）。
//

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const claude = require('./claude');
const { parseImageHeader } = require('./image-fetch');

const RENDER_VERSION = 'render-v7';
const RENDER_TIMEOUT_MS = 20000;
const MAX_STDOUT_BYTES = 16 * 1024 * 1024;
const MAX_OUTPUT_BASE64 = 12 * 1024 * 1024;
const MAX_RENDER_PIXELS = 12000000;
const MAX_RENDER_SIDE = 4096;
const MAX_LONG_WIDTH = 1456;
const MAX_LONG_HEIGHT = 13000;
const SCRIPT_PATH = path.join(__dirname, 'render', 'image_render.py');
const OUTPUT_TYPES = new Set(['image/png', 'image/jpeg']);
const REASON_RE = /^[\w:.-]{1,40}$/;
const STAT_KEYS = ['blocks', 'kept', 'solid', 'busy', 'clear', 'inner', 'grown', 'expanded', 'truncated', 'vertical', 'skipped', 'overlap', 'partial', 'rules', 'fontFallback', 'glyphFallback', 'missingGlyphs', 'substitutedGlyphs', 'aligned', 'alignCapped', 'missed'];

function renderError(code, reason) {
  const messages = {
    IMAGE_RENDER_UNAVAILABLE: '無法產生譯圖：需要本機 Python 環境（%LOCALAPPDATA%\\Yakuru\\whisper-venv，含 opencv 與 pillow）',
    IMAGE_RENDER_FAILED: '產生譯圖失敗',
    MANGA_LOCAL_NOT_INSTALLED: '缺「漫畫本機翻譯」元件，請到設定頁安裝，或把圖片翻譯改成 Claude',
    IMAGE_TOO_LARGE: '圖片太大，無法翻譯',
    IMAGE_UNSUPPORTED: '不支援這張圖的格式',
    CANCELLED: '譯圖已取消',
    COMPONENT_MAINTENANCE: '正在安裝或移除元件，請稍後再試',
  };
  const e = new Error(messages[code] || messages.IMAGE_RENDER_FAILED);
  e.name = 'ImageRenderError';
  e.code = messages[code] ? code : 'IMAGE_RENDER_FAILED';
  if (typeof reason === 'string' && REASON_RE.test(reason)) e.reason = reason;
  return e;
}

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------

function gifAnimated(b) {
  if (b.length < 13) return false;
  let i = 13;
  const packed = b[10];
  if (packed & 0x80) i += 3 * (2 ** ((packed & 7) + 1));
  let frames = 0;
  const skipSubBlocks = () => {
    while (i < b.length) {
      const n = b[i];
      i += 1;
      if (n === 0) return;
      i += n;
    }
  };
  while (i < b.length) {
    const t = b[i];
    if (t === 0x3b) break;
    if (t === 0x21) {
      i += 2;
      skipSubBlocks();
    } else if (t === 0x2c) {
      frames += 1;
      if (frames > 1) return true;
      if (i + 10 > b.length) break;
      const p = b[i + 9];
      i += 10;
      if (p & 0x80) i += 3 * (2 ** ((p & 7) + 1));
      i += 1;
      skipSubBlocks();
    } else {
      break;
    }
  }
  return false;
}

function pngAnimated(b) {
  let i = 8;
  while (i + 8 <= b.length) {
    const len = b.readUInt32BE(i);
    const type = b.toString('latin1', i + 4, i + 8);
    if (type === 'acTL') return true;
    if (type === 'IDAT' || type === 'IEND') return false;
    i += 12 + len;
  }
  return false;
}

function webpAnimated(b) {
  return b.length >= 21 && b.toString('latin1', 12, 16) === 'VP8X' && (b[20] & 0x02) !== 0;
}

function jpegOrientation(b) {
  let i = 2;
  while (i + 4 <= b.length) {
    if (b[i] !== 0xff) return 1;
    const m = b[i + 1];
    if (m === 0xda || m === 0xd9) return 1;
    if (m === 0x01 || (m >= 0xd0 && m <= 0xd8)) { i += 2; continue; }
    const len = b.readUInt16BE(i + 2);
    if (len < 2) return 1;
    if (m === 0xe1 && len >= 16 && b.toString('latin1', i + 4, i + 10) === 'Exif\0\0') {
      const tiff = i + 10;
      const end = Math.min(b.length, i + 2 + len);
      const le = b.toString('latin1', tiff, tiff + 2) === 'II';
      const u16 = (o) => (o + 2 <= end ? (le ? b.readUInt16LE(o) : b.readUInt16BE(o)) : null);
      const u32 = (o) => (o + 4 <= end ? (le ? b.readUInt32LE(o) : b.readUInt32BE(o)) : null);
      const ifd = u32(tiff + 4);
      if (ifd === null) return 1;
      const count = u16(tiff + ifd);
      if (count === null) return 1;
      for (let k = 0; k < count; k++) {
        const e = tiff + ifd + 2 + k * 12;
        if (u16(e) === 0x0112) return u16(e + 8) || 1;
      }
      return 1;
    }
    i += 2 + len;
  }
  return 1;
}

function inspectRenderable(buffer, header, { long = false } = {}) {
  const { mediaType, width, height } = header;
  const maxHeight = long && width <= MAX_LONG_WIDTH ? MAX_LONG_HEIGHT : MAX_RENDER_SIDE;
  if (width > MAX_RENDER_SIDE || height > maxHeight || width * height > MAX_RENDER_PIXELS) {
    throw renderError('IMAGE_TOO_LARGE', 'render-dims');
  }
  if ((mediaType === 'image/gif' && gifAnimated(buffer)) || (mediaType === 'image/png' && pngAnimated(buffer))
    || (mediaType === 'image/webp' && webpAnimated(buffer))) {
    throw renderError('IMAGE_UNSUPPORTED', 'animated');
  }
  if (mediaType === 'image/jpeg' && jpegOrientation(buffer) !== 1) throw renderError('IMAGE_UNSUPPORTED', 'exif-orientation');
}

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------

function defaultInterpreterPath(env = process.env) {
  const base = env && env.LOCALAPPDATA;
  return typeof base === 'string' && base ? path.join(base, 'Yakuru', 'whisper-venv', 'Scripts', 'python.exe') : null;
}

function cleanStats(s, keys = STAT_KEYS) {
  const out = {};
  if (s && typeof s === 'object') for (const k of keys) if (Number.isInteger(s[k]) && s[k] >= 0) out[k] = s[k];
  return out;
}

function lastJsonLine(stdout) {
  const lines = String(stdout || '').split('\n').map((l) => l.trim()).filter(Boolean);
  for (let i = lines.length - 1; i >= 0; i--) {
    try {
      const v = JSON.parse(lines[i]);
      if (v && typeof v === 'object' && !Array.isArray(v)) return v;
    } catch { }
  }
  return null;
}

async function runScriptOnce({ command, args, env, input, timeoutMs, signal, track, maxStdoutBytes, killTree, log, spawnOnceFn }) {
  const opts = {
    resolved: { command, prefixArgs: args }, args: [], input, timeoutMs, signal, track, env,
    maxOutputBytes: maxStdoutBytes, cwd: os.tmpdir(),
  };
  if (killTree) opts.killTree = killTree;
  if (log) opts.log = log;
  const r = await spawnOnceFn(opts);
  switch (r.kind) {
    case 'spawn-error': throw renderError('IMAGE_RENDER_UNAVAILABLE', 'spawn');
    case 'abort': throw renderError('CANCELLED', 'aborted');
    case 'timeout': throw renderError('IMAGE_RENDER_FAILED', 'timeout');
    case 'overflow': throw renderError('IMAGE_RENDER_FAILED', 'overflow');
    case 'exit': break;
    default: throw renderError('IMAGE_RENDER_FAILED', String(r.kind));
  }
  const res = lastJsonLine(r.stdout);
  if (!res) throw renderError('IMAGE_RENDER_FAILED', `exit-${r.code}`);
  return res;
}

function scriptFailure(res) {
  const map = { IMAGE_TOO_LARGE: 'IMAGE_TOO_LARGE', IMAGE_UNSUPPORTED: 'IMAGE_UNSUPPORTED', RENDER_UNAVAILABLE: 'IMAGE_RENDER_UNAVAILABLE' };
  return renderError(map[res.code] || 'IMAGE_RENDER_FAILED', typeof res.reason === 'string' ? res.reason : 'renderer');
}

function checkOutputImage(res, { width, height, maxOutputBase64 = MAX_OUTPUT_BASE64 }) {
  if (!OUTPUT_TYPES.has(res.mediaType) || typeof res.base64 !== 'string' || res.base64 === '') {
    throw renderError('IMAGE_RENDER_FAILED', 'bad-output');
  }
  if (res.base64.length > maxOutputBase64) throw renderError('IMAGE_RENDER_FAILED', 'output-too-large');
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(res.base64)) throw renderError('IMAGE_RENDER_FAILED', 'bad-output');
  let hdr;
  try { hdr = parseImageHeader(Buffer.from(res.base64, 'base64')); } catch { throw renderError('IMAGE_RENDER_FAILED', 'bad-image'); }
  if (hdr.mediaType !== res.mediaType || hdr.width !== width || hdr.height !== height) {
    throw renderError('IMAGE_RENDER_FAILED', 'size-mismatch');
  }
  return { mediaType: res.mediaType, base64: res.base64 };
}

function createRenderer({
  command, args = [], env, timeoutMs = RENDER_TIMEOUT_MS, maxStdoutBytes = MAX_STDOUT_BYTES,
  maxOutputBase64 = MAX_OUTPUT_BASE64, killTree, log, spawnOnceFn = claude.spawnOnce,
} = {}) {
  const available = () => typeof command === 'string' && command !== '' && fs.existsSync(command);

  async function render({ buffer, mediaType, width, height, blocks, keep, targetLang, signal, track, blocked }) {
    if (signal && signal.aborted) throw renderError('CANCELLED', 'aborted');
    if (typeof blocked === 'function' && blocked()) throw renderError('COMPONENT_MAINTENANCE', 'maintenance');
    if (!available()) throw renderError('IMAGE_RENDER_UNAVAILABLE', 'no-interpreter');
    const req = {
      imageBase64: buffer.toString('base64'), mediaType, width, height, targetLang,
      blocks: blocks.map((b) => ({ box: b.box, dir: b.dir, src: b.src, dst: b.dst })),
    };
    if (Array.isArray(keep) && keep.length) req.keep = keep.map((k) => ({ box: k.box, dir: k.dir }));
    const input = `${JSON.stringify(req)}\n`;
    const res = await runScriptOnce({ command, args, env, input, timeoutMs, signal, track, maxStdoutBytes, killTree, log, spawnOnceFn });
    if (res.ok !== true) throw scriptFailure(res);
    const img = checkOutputImage(res, { width, height, maxOutputBase64 });
    return { mediaType: img.mediaType, base64: img.base64, stats: cleanStats(res.stats) };
  }

  return { available, render };
}

let testRenderer = null;
function defaultRenderer() {
  if (testRenderer) return testRenderer;
  return createRenderer({ command: defaultInterpreterPath(process.env), args: ['-I', '-B', SCRIPT_PATH] });
}
function setRendererForTests(r) { testRenderer = r || null; }

module.exports = {
  RENDER_VERSION,
  RENDER_TIMEOUT_MS,
  MAX_STDOUT_BYTES,
  MAX_OUTPUT_BASE64,
  MAX_RENDER_PIXELS,
  MAX_RENDER_SIDE,
  MAX_LONG_WIDTH,
  MAX_LONG_HEIGHT,
  SCRIPT_PATH,
  STAT_KEYS,
  renderError,
  inspectRenderable,
  jpegOrientation,
  defaultInterpreterPath,
  cleanStats,
  lastJsonLine,
  runScriptOnce,
  scriptFailure,
  checkOutputImage,
  createRenderer,
  defaultRenderer,
  setRendererForTests,
};
