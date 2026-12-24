'use strict';
// 長圖：判斷要不要切段、呼叫 render/image_split.py、限量同時讀各段、合併成整張的框（plans/yakuru-image-long.md）。

const fs = require('node:fs');
const path = require('node:path');

const claude = require('./claude');
const {
  MAX_LONG_WIDTH, MAX_LONG_HEIGHT, MAX_RENDER_SIDE, MAX_STDOUT_BYTES, checkOutputImage, defaultInterpreterPath, renderError, runScriptOnce, scriptFailure,
} = require('./image-render');

const SPLIT_VERSION = 'split-v1';
const SPLIT_ABOVE_HEIGHT = MAX_RENDER_SIDE;
const SPLIT_MAX_IMAGE_WIDTH = MAX_LONG_WIDTH;
const SPLIT_MAX_IMAGE_HEIGHT = MAX_LONG_HEIGHT;
const SPLIT_MAX_HEIGHT = 2576;
const SPLIT_MAX_PARTS = 8;
const SPLIT_OVERLAP = 240;
const SPLIT_CONCURRENCY = 2;
const SPLIT_TIMEOUT_MS = 10000;
const SPLIT_MAX_PART_BASE64 = 5 * 1024 * 1024;
const SPLIT_SCRIPT_PATH = path.join(__dirname, 'render', 'image_split.py');
const CUT_KINDS = new Set(['blank', 'frame', 'smooth', 'hard']);

const SAME_TEXT_OVERLAP = 0.3;
const SIMILAR_AREA = 0.05;
const TOUCHES_CUT_PX = 4;
const CLEARLY_OUTSIDE_PX = 16;

function needsSplit({ width, height }) {
  return height > SPLIT_ABOVE_HEIGHT && height <= SPLIT_MAX_IMAGE_HEIGHT && width <= SPLIT_MAX_IMAGE_WIDTH;
}

function checkParts(raw, { width, height, maxHeight, maxParts }) {
  const expect = (ok, reason) => { if (!ok) throw renderError('IMAGE_RENDER_FAILED', reason); };
  expect(Array.isArray(raw) && raw.length > 0 && raw.length <= maxParts, 'bad-parts');
  let expectedTop = 0;
  let expectedHardTop = false;
  return raw.map((p, index) => {
    const isLast = index === raw.length - 1;
    expect(p && Number.isInteger(p.y0) && Number.isInteger(p.y1), 'bad-parts');
    expect(p.y0 === expectedTop && p.y1 > p.y0 && p.y1 - p.y0 <= maxHeight, 'bad-parts');
    expect(isLast ? p.end === 'end' && p.y1 === height : CUT_KINDS.has(p.end), 'bad-parts');
    expect(p.hardTop === expectedHardTop && p.hardBottom === (p.end === 'hard'), 'bad-parts');
    expectedHardTop = p.hardBottom;
    expectedTop = p.hardBottom ? p.y1 - SPLIT_OVERLAP : p.y1;
    expect(isLast || expectedTop > p.y0, 'bad-parts');
    const image = checkOutputImage(p, { width, height: p.y1 - p.y0, maxOutputBase64: SPLIT_MAX_PART_BASE64 });
    return {
      index, y0: p.y0, y1: p.y1, width, height: p.y1 - p.y0,
      hardTop: p.hardTop, hardBottom: p.hardBottom, end: p.end,
      mediaType: image.mediaType, buffer: Buffer.from(image.base64, 'base64'),
    };
  });
}

function createSplitter({
  command, args = [], env, timeoutMs = SPLIT_TIMEOUT_MS, maxStdoutBytes = MAX_STDOUT_BYTES, killTree, log, spawnOnceFn = claude.spawnOnce,
} = {}) {
  const available = () => typeof command === 'string' && command !== '' && fs.existsSync(command);

  async function split({
    buffer, mediaType, width, height, maxHeight = SPLIT_MAX_HEIGHT, maxParts = SPLIT_MAX_PARTS, signal, track, blocked,
  }) {
    if (signal && signal.aborted) throw renderError('CANCELLED', 'aborted');
    if (typeof blocked === 'function' && blocked()) throw renderError('COMPONENT_MAINTENANCE', 'maintenance');
    if (!available()) throw renderError('IMAGE_RENDER_UNAVAILABLE', 'no-interpreter');
    const input = `${JSON.stringify({ imageBase64: buffer.toString('base64'), mediaType, width, height, maxHeight, maxParts })}\n`;
    const res = await runScriptOnce({ command, args, env, input, timeoutMs, signal, track, maxStdoutBytes, killTree, log, spawnOnceFn });
    if (res.ok !== true) throw scriptFailure(res);
    return checkParts(res.parts, { width, height, maxHeight, maxParts });
  }

  return { available, split };
}

let testSplitter = null;
function defaultSplitter() {
  if (testSplitter) return testSplitter;
  return createSplitter({ command: defaultInterpreterPath(process.env), args: ['-I', '-B', SPLIT_SCRIPT_PATH] });
}
function setSplitterForTests(s) { testSplitter = s || null; }

async function readParts(parts, read, { concurrency = SPLIT_CONCURRENCY, signal } = {}) {
  const stops = parts.map(() => new AbortController());
  const results = new Array(parts.length);
  let failure = null;
  let next = 0;
  const fail = (error) => {
    if (failure) return;
    failure = { error };
    stops.forEach((stop) => stop.abort());
  };
  const onCancel = () => fail(renderError('CANCELLED', 'aborted'));
  if (signal && signal.aborted) onCancel();
  else if (signal) signal.addEventListener('abort', onCancel, { once: true });

  const worker = async () => {
    while (!failure && next < parts.length) {
      const index = next;
      next += 1;
      const { buffer, mediaType, width, height } = parts[index];
      try {
        results[index] = await read({ index, buffer, mediaType, width, height, signal: stops[index].signal });
      } catch (error) {
        fail(error);
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, parts.length) }, worker));
  if (signal) signal.removeEventListener('abort', onCancel);
  if (failure) throw failure.error;
  return results;
}

const areaOf = ([x1, y1, x2, y2]) => Math.max(0, x2 - x1) * Math.max(0, y2 - y1);
const totalArea = (entries) => entries.reduce((sum, e) => sum + areaOf(e.box), 0);

function isSameText(a, b) {
  const shared = areaOf([Math.max(a.box[0], b.box[0]), Math.max(a.box[1], b.box[1]), Math.min(a.box[2], b.box[2]), Math.min(a.box[3], b.box[3])]);
  return shared >= SAME_TEXT_OVERLAP * Math.min(areaOf(a.box), areaOf(b.box));
}

function toWholeImage(part, { width, height }) {
  const partHeight = part.y1 - part.y0;
  return [...part.blocks.map((b) => [b, false]), ...part.keep.map((k) => [k, true])].map(([source, isKeep]) => {
    const [x1, top, x2, bottom] = source.box;
    const box = [x1, top + part.y0, x2, bottom + part.y0];
    const inside = x1 >= 0 && x1 < x2 && x2 <= width && box[1] >= 0 && box[1] < box[3] && box[3] <= height;
    if (!inside) throw renderError('IMAGE_RENDER_FAILED', 'bad-box');
    const touchesCut = (part.hardTop && top <= TOUCHES_CUT_PX) || (part.hardBottom && bottom >= partHeight - TOUCHES_CUT_PX);
    return { source, isKeep, box, touchesCut };
  });
}

function overlappingGroups(upper, lower) {
  const groups = [];
  const grouped = new Set();
  for (const start of upper) {
    if (grouped.has(start)) continue;
    grouped.add(start);
    const group = { upper: [], lower: [] };
    const queue = [[start, 'upper']];
    while (queue.length) {
      const [entry, side] = queue.pop();
      group[side].push(entry);
      const [others, otherSide] = side === 'upper' ? [lower, 'lower'] : [upper, 'upper'];
      for (const other of others) {
        if (grouped.has(other) || !isSameText(entry, other)) continue;
        grouped.add(other);
        queue.push([other, otherSide]);
      }
    }
    if (group.lower.length) groups.push(group);
  }
  return groups;
}

function pickSide({ upper, lower }) {
  const [upperArea, lowerArea] = [totalArea(upper), totalArea(lower)];
  const [upperCut, lowerCut] = [upper, lower].map((entries) => entries.some((e) => e.touchesCut));
  const similar = Math.abs(upperArea - lowerArea) < SIMILAR_AREA * Math.max(upperArea, lowerArea);
  const keepsUpper = similar && upperCut !== lowerCut ? lowerCut : upperArea >= lowerArea;
  return keepsUpper ? { kept: upper, dropped: lower } : { kept: lower, dropped: upper };
}

const rangeOf = (entries) => [
  Math.min(...entries.map((e) => e.box[0])), Math.min(...entries.map((e) => e.box[1])),
  Math.max(...entries.map((e) => e.box[2])), Math.max(...entries.map((e) => e.box[3])),
];

function losesText({ kept, dropped }) {
  const [k, d] = [rangeOf(kept), rangeOf(dropped)];
  return Math.max(k[0] - d[0], k[1] - d[1], d[2] - k[2], d[3] - k[3]) > CLEARLY_OUTSIDE_PX;
}

function removeRepeats(parts, entriesByPart) {
  const repeated = new Set();
  let missed = 0;
  for (let i = 0; i + 1 < parts.length; i++) {
    if (!parts[i].hardBottom) continue;
    const upper = entriesByPart[i].filter((e) => !repeated.has(e));
    for (const group of overlappingGroups(upper, entriesByPart[i + 1])) {
      const choice = pickSide(group);
      choice.dropped.forEach((e) => repeated.add(e));
      if (losesText(choice) && !choice.kept.some((e) => e.touchesCut)) missed += 1;
    }
  }
  const entries = entriesByPart.flat().filter((e) => !repeated.has(e));
  return { entries, missed: missed + entries.filter((e) => e.touchesCut).length };
}

function mergeParts(parts, { width, height, maxBlocks, maxKeep, maxTotalChars }) {
  const { entries, missed: incomplete } = removeRepeats(parts, parts.map((part) => toWholeImage(part, { width, height })));
  const blocks = [];
  const keep = entries.filter((e) => e.isKeep).map(({ source, box }) => ({ box, dir: source.dir }));
  let missed = incomplete + Math.max(0, keep.length - maxKeep);
  let chars = 0;
  for (const { source, box } of entries.filter((e) => !e.isKeep)) {
    const { dir, src, dst } = source;
    if (blocks.length >= maxBlocks || chars + src.length + dst.length > maxTotalChars) {
      missed += 1;
      keep.push({ box, dir });
    } else {
      chars += src.length + dst.length;
      blocks.push({ box, dir, src, dst });
    }
  }
  return { blocks, keep: keep.slice(0, maxKeep), missed };
}

module.exports = {
  SPLIT_VERSION,
  SPLIT_ABOVE_HEIGHT,
  SPLIT_MAX_IMAGE_WIDTH,
  SPLIT_MAX_IMAGE_HEIGHT,
  SPLIT_MAX_HEIGHT,
  SPLIT_MAX_PARTS,
  SPLIT_OVERLAP,
  SPLIT_CONCURRENCY,
  SPLIT_TIMEOUT_MS,
  SPLIT_SCRIPT_PATH,
  needsSplit,
  createSplitter,
  defaultSplitter,
  setSplitterForTests,
  readParts,
  mergeParts,
};
