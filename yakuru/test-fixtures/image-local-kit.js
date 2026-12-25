'use strict';
// image-local.test.js 與 image-manga.test.js 共用的替身與工具（plans/yakuru-image-one-pipeline.md）：worker、Google、PLaMo、Claude 都是假的，不跑模型
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');

const { translateImage } = require('../image');
const { renderError } = require('../image-render');
const { createCache, makeKey } = require('../cache');
const { TaskQueue } = require('../queue');
const { TranslationHistory } = require('../history');
const { defaultConfig, deepMerge } = require('../config');
const { LOCAL_VERSION } = require('../image-local');
const { notManga } = require('./not-manga');

const FIXDIR = path.join(__dirname, '..', 'test', 'fixtures');
const SAMPLE = fs.readFileSync(path.join(FIXDIR, 'image-sample.png'));
const W = 1200;
const H = 800;
const WH = { width: W, height: H };
const sha256 = (b) => crypto.createHash('sha256').update(b).digest('hex');
const SAMPLE_B64 = SAMPLE.toString('base64');

let root;
const allLogs = [];
test.before(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'yakuru-image-local-')); });
test.after(() => fs.rmSync(root, { recursive: true, force: true }));

async function rejectsCode(p, code) {
  let err = null;
  try { await p; } catch (e) { err = e; }
  assert.ok(err, `應該丟出 ${code}`);
  assert.equal(err.code, code, String(err && err.stack));
  return err;
}
async function until(cond, label, timeoutMs = 5000) {
  const end = Date.now() + timeoutMs;
  while (!(await cond())) {
    if (Date.now() > end) throw new Error(`等待逾時：${label}`);
    await new Promise((r) => setTimeout(r, 5));
  }
}

function blk(id, extra = {}) {
  const x = 10 + (id - 1) * 40;
  return {
    id, box: [x, 10, x + 30, 60], parts: [[x, 10, x + 30, 60]], kind: 'bubble', bubble: [x - 2, 8, x + 32, 62], dir: 'v', font: 14,
    score: 0.9, neighbors: [], src: `QZSRC${id}`, conf: 0.8, hitLimit: false, skip: null, ...extra,
  };
}
const analyzeOk = (blocks = [blk(1), blk(2), blk(3)], extra = {}) => ({
  ok: true, rid: 1, version: LOCAL_VERSION, why: 'bubble-text', reader: 'manga-ocr', device: 'cuda', color: 0, blocks, ms: { detect: 5, ocr: 7, total: 15 }, ...extra,
});

function pngHead(width, height, { mark = 0, colorType = 6 } = {}) {
  const b = Buffer.alloc(64);
  Buffer.from('89504e470d0a1a0a', 'hex').copy(b);
  b.writeUInt32BE(13, 8);
  b.write('IHDR', 12, 'latin1');
  b.writeUInt32BE(width, 16);
  b.writeUInt32BE(height, 20);
  b[24] = 8;
  b[25] = colorType;
  b.writeUInt32BE(mark, 60);
  return b;
}
const seamOf = (p) => Math.min(p.above.width, p.above.height);
const joinCanvas = (p) => ({ width: p.above.width, height: seamOf(p) + Math.floor((Math.min(p.below.width, p.below.height) * p.above.width) / p.below.width), seam: seamOf(p) });
const crossing = (p, id = 1, extra = {}) => {
  const y = seamOf(p);
  return blk(id, { box: [100, y - 40, 140, y + 40], parts: [[100, y - 40, 140, y + 40]], bubble: [80, y - 60, 160, y + 60], ...extra });
};
const joinOk = (p, blocks = [crossing(p), blk(2, { skip: 'outside' })], extra = {}) => ({
  ok: true, rid: 1, version: LOCAL_VERSION, joined: true, why: null, reader: 'manga-ocr', device: 'cuda', canvas: joinCanvas(p), blocks, ms: { detect: 5, ocr: 7, total: 15 }, ...extra,
});
const joinNo = (p, why = 'rows', extra = {}) => joinOk(p, [], { joined: false, why, ...extra });
const patchOf = (box, opts) => ({ box, base64: pngHead(box[2] - box[0], box[3] - box[1], opts).toString('base64') });
const originalOf = (p) => (p && Array.isArray(p.box) ? patchOf(p.box, { mark: 9 }) : null);
const joinDrawn = (p, extra = {}) => {
  const patches = extra.patches === undefined ? { above: patchOf([80, p.above.height - 60, 160, p.above.height]), below: patchOf([80, 0, 160, 60]) } : extra.patches;
  return {
    ok: true, rid: 2, drawnIds: p.items.map((it) => it.id), stats: { items: p.items.length, drawn: p.items.length }, device: 'cuda',
    patches, originals: { above: originalOf(patches && patches.above), below: originalOf(patches && patches.below) }, ...extra,
  };
};

function fakeHost({
  available = true, analyze = () => analyzeOk(), render, missed = [], hold = null, reader = 'manga-ocr', joinAnalyze = (p) => joinOk(p), joinRender = (p) => joinDrawn(p),
} = {}) {
  const calls = { analyze: [], render: [], joinAnalyze: [], joinRender: [] };
  const waiting = [];
  let holding = hold;
  const run = (cmd, payload, opts, fn) => new Promise((resolve, reject) => {
    calls[cmd].push({ payload, opts });
    if (opts && opts.signal) {
      if (opts.signal.aborted) { reject(renderError('CANCELLED', 'aborted')); return; }
      opts.signal.addEventListener('abort', () => reject(renderError('CANCELLED', 'aborted')), { once: true });
    }
    if (opts && typeof opts.blocked === 'function' && opts.blocked()) { reject(renderError('COMPONENT_MAINTENANCE', 'maintenance')); return; }
    const go = () => { try { const v = fn(payload); if (v instanceof Error) reject(v); else resolve(v); } catch (e) { reject(e); } };
    if (holding === cmd) waiting.push(go); else setImmediate(go);
  });
  const defaultRender = (p) => ({
    ok: true, rid: 2, mediaType: 'image/png', base64: SAMPLE_B64, width: W, height: H,
    stats: { items: p.items.length, drawn: p.items.length - missed.length, filled: 1, msTotal: 3, bogus: 'x' },
    drawnIds: p.items.map((it) => it.id).filter((id) => !missed.includes(id)),
  });
  const h = {
    available: () => (typeof available === 'function' ? available() : available),
    readerWanted: () => reader,
    analyze: (payload, opts) => run('analyze', payload, opts, analyze),
    render: (payload, opts) => run('render', payload, opts, render || defaultRender),
    joinAnalyze: (payload, opts) => run('joinAnalyze', payload, opts, joinAnalyze),
    joinRender: (payload, opts) => run('joinRender', payload, opts, joinRender),
    inUse: () => false,
  };
  return { h, calls, open: () => { holding = null; for (const f of waiting.splice(0)) f(); } };
}

function fakeGoogle({ fail = new Set(), same = new Set(), error } = {}) {
  const calls = [];
  return {
    calls,
    translateBatch: async (texts, opts) => {
      calls.push({ texts, opts });
      if (error) throw error;
      return texts.map((t) => {
        const plain = t.replace(/<[^>]+>/g, '');
        if (fail.has(plain)) return null;
        if (same.has(plain)) return t;
        return `QZDST:${t}`;
      });
    },
  };
}

function fakePlamo({ errors = {}, reply = null } = {}) {
  const calls = { begin: [], translate: [], end: 0, cancel: 0 };
  return {
    calls,
    begin: (opts) => {
      calls.begin.push(opts);
      return {
        translate: async (src, o) => {
          calls.translate.push({ src, ...o });
          const lines = src.split('\n');
          const hit = lines.find((l) => errors[l]);
          if (hit) throw errors[hit];
          const custom = reply ? reply(lines, o) : undefined;
          return { dst: custom === undefined ? lines.map((l) => `QZPL:${l}`).join('\n') : custom, ms: 1, retried: false };
        },
        end: () => { calls.end += 1; },
        cancel: () => { calls.cancel += 1; },
      };
    },
  };
}

function fakeClaude() {
  const calls = [];
  return {
    calls,
    fn: async (opts) => {
      calls.push(opts);
      assert.ok(opts.image, '一段式要帶圖');
      const data = { blocks: [{ box: [10, 10, 200, 60], dir: 'h', src: 'ONE', dst: '一' }] };
      opts.validate(data);
      return { data, retried: false, rawEnvelope: {}, durationMs: 1 };
    },
  };
}
function fakeClaudeText({ error, skip = [], hang = false } = {}) {
  const calls = [];
  return {
    calls,
    fn: async (opts) => {
      calls.push(opts);
      if (error) throw error;
      if (hang) await new Promise((resolve, reject) => { opts.signal.addEventListener('abort', () => reject(Object.assign(new Error('x'), { code: 'SHUTTING_DOWN' })), { once: true }); });
      const { items } = JSON.parse(/<input>\n(.*)\n<\/input>/s.exec(opts.prompt)[1]);
      const data = { items: items.filter((x) => !skip.includes(x.id)).map((x) => [x.id, `譯${x.id}`]) };
      opts.validate(data);
      return { data, retried: false, rawEnvelope: {}, durationMs: 1 };
    },
  };
}
const fakeRenderer = () => {
  const calls = [];
  return { calls, r: { available: () => true, render: async (o) => { calls.push(o); return { mediaType: 'image/png', base64: SAMPLE_B64, stats: {} }; } } };
};

const freeBlk = (id, extra = {}) => blk(id, { kind: 'free', bubble: null, ...extra });
function noClaude() {
  const calls = [];
  const trap = (name) => async () => { calls.push(name); throw new Error(`選 Google／PLaMo 不該呼叫 ${name}`); };
  return {
    calls,
    over: {
      ensureIsolation: trap('ensureIsolation'), runClaude: trap('runClaude'), runClaudeText: trap('runClaudeText'),
      renderer: { available: () => { calls.push('available'); return true; }, render: trap('render') },
    },
  };
}
const oldRouteKey = () => makeKey({ task: 'image-route', model: 'local', promptVersion: LOCAL_VERSION, input: { imageHash: sha256(SAMPLE) } });

let seq = 0;
function makeDeps({
  settings = {}, host = fakeHost(), google = fakeGoogle(), plamo = fakePlamo(), claude = fakeClaude(), claudeText = fakeClaudeText(),
  maintenance, ensureIsolation, cache, signal, builtin = notManga(), fetchImage = async () => { throw new Error('不該下載'); },
} = {}) {
  seq += 1;
  const cfg = deepMerge(defaultConfig(), deepMerge({ token: 'x'.repeat(64), image: { translator: 'google' } }, settings));
  const logs = [];
  allLogs.push(logs);
  const log = { info: (m) => logs.push(String(m)), warn: (m) => logs.push(String(m)) };
  const ctl = new AbortController();
  const renderer = fakeRenderer();
  const isolation = { calls: 0 };
  const deps = {
    store: { get: () => cfg },
    cache: cache || createCache(path.join(root, `cache-${seq}`)),
    queue: new TaskQueue({ maxConcurrency: 2 }),
    history: new TranslationHistory(20),
    log,
    ensureIsolation: ensureIsolation || (async () => { isolation.calls += 1; }),
    claudeOptions: { signal: signal || ctl.signal },
    fetchImage,
    runClaude: claude.fn,
    runClaudeText: claudeText.fn,
    renderer: renderer.r,
    mangaLocal: host.h,
    manga: builtin,
    google,
    plamo,
  };
  if (maintenance) deps.maintenance = maintenance;
  return { deps, cfg, logs, host, google, plamo, claude, claudeText, renderer, ctl, isolation, builtin };
}

const req = (extra = {}) => ({ imageBase64: SAMPLE_B64, mediaType: 'image/png', targetLang: 'zh-TW', pageOrigin: 'https://page.example/QZPAGE', maxBlocks: 200, ...extra });
const run = (r, deps) => translateImage(r, deps).promise;
const keyArgs = (extra = {}) => ({ imageHash: sha256(SAMPLE), targetLang: 'zh-TW', translator: 'google', reader: 'manga-ocr', ...extra });
const has = async (cache, key) => Boolean(await cache.get(key));

module.exports = {
  SAMPLE, W, H, WH, sha256, SAMPLE_B64, allLogs, rejectsCode, until, blk, analyzeOk, fakeHost, fakeGoogle, fakePlamo, fakeClaudeText,
  pngHead, crossing, joinOk, joinNo, joinDrawn, patchOf, originalOf, freeBlk, noClaude, oldRouteKey, makeDeps, req, run, keyArgs, has,
};
