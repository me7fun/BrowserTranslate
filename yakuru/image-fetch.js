'use strict';
//

const net = require('node:net');
const dns = require('node:dns');
const http = require('node:http');
const https = require('node:https');

const DEFAULT_TIMEOUT_MS = 15000;
const DEFAULT_MAX_BYTES = 3.5 * 1024 * 1024;
const MAX_REDIRECTS = 3;
const MAX_SIDE = 4096;
const MAX_HEIGHT = 13000;
const MAX_PIXELS = 16000000;
const MAX_ORIGIN_CHARS = 256;
const USER_AGENT = 'Mozilla/5.0 (compatible; yakuru-image/1.0; local image translator)';
const ACCEPT = 'image/png,image/jpeg,image/webp,image/gif,*/*;q=0.8';
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

const ERRORS = Object.freeze({
  IMAGE_URL_BLOCKED: [400, '圖片網址不允許（只接受公開網路上的 http／https 圖片）'],
  IMAGE_TOO_LARGE: [413, '圖片太大，無法翻譯'],
  IMAGE_UNSUPPORTED: [415, '不支援這張圖的格式（只支援 PNG、JPEG、GIF、WebP）'],
  IMAGE_FETCH_FAILED: [502, '抓不到這張圖'],
  IMAGE_FETCH_TIMEOUT: [504, '下載圖片超過時限'],
  IMAGE_FETCH_ABORTED: [undefined, '圖片下載已中止'],
});

class ImageError extends Error {
  constructor(code, reason) {
    const [status, message] = ERRORS[code] || ERRORS.IMAGE_FETCH_FAILED;
    super(message);
    this.name = 'ImageError';
    this.code = ERRORS[code] ? code : 'IMAGE_FETCH_FAILED';
    if (status !== undefined) this.status = status;
    if (reason) this.reason = String(reason);
  }
}

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------

const BLOCKED_V4 = [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16],
  ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16],
  ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4],
].map(([base, bits]) => [v4ToInt(base), bits]);

function v4ToInt(s) {
  const p = s.split('.').map(Number);
  return ((p[0] << 24) >>> 0) + (p[1] << 16) + (p[2] << 8) + p[3];
}

function isBlockedV4Int(n) {
  for (const [base, bits] of BLOCKED_V4) {
    const mask = bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0;
    if (((n & mask) >>> 0) === base) return true;
  }
  return false;
}

function parseV6(s) {
  let str = s.toLowerCase();
  let tail = [];
  const lastColon = str.lastIndexOf(':');
  const last = str.slice(lastColon + 1);
  if (last.includes('.')) {
    if (!net.isIPv4(last)) return null;
    const n = v4ToInt(last);
    tail = [n >>> 16, n & 0xffff];
    str = str.slice(0, lastColon + 1);
    if (!str.endsWith('::')) str = str.slice(0, -1);
  }
  const halves = str.split('::');
  if (halves.length > 2) return null;
  const toNums = (part) => (part === '' ? [] : part.split(':').map((h) => (/^[0-9a-f]{1,4}$/i.test(h) ? parseInt(h, 16) : NaN)));
  const head = toNums(halves[0]);
  const rest = halves.length === 2 ? toNums(halves[1]) : [];
  if ([...head, ...rest].some((x) => Number.isNaN(x))) return null;
  const known = head.length + rest.length + tail.length;
  let out;
  if (halves.length === 2) {
    if (known > 7) return null;
    out = [...head, ...new Array(8 - known).fill(0), ...rest, ...tail];
  } else {
    out = [...head, ...tail];
  }
  return out.length === 8 ? out : null;
}

function isBlockedV6(h) {
  if (h[0] === 0 && h[1] === 0 && h[2] === 0 && h[3] === 0 && h[4] === 0 && h[5] === 0xffff) {
    return isBlockedV4Int(((h[6] << 16) >>> 0) + h[7]);
  }
  if ((h[0] & 0xe000) !== 0x2000) return true;
  if (h[0] === 0x2001 && h[1] < 0x0200) return true;
  if (h[0] === 0x2001 && h[1] === 0x0db8) return true;
  if (h[0] === 0x2002) return true;
  if (h[0] === 0x3fff && (h[1] >>> 12) === 0) return true;
  return false;
}

function isBlockedIp(ip) {
  if (typeof ip !== 'string') return true;
  const kind = net.isIP(ip);
  if (kind === 4) return isBlockedV4Int(v4ToInt(ip));
  if (kind === 6) {
    if (ip.includes('%')) return true;
    const h = parseV6(ip);
    return h === null ? true : isBlockedV6(h);
  }
  return true;
}

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------

const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const SOF_MARKERS = new Set([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf]);

function jpegSize(b) {
  let i = 2;
  while (i < b.length) {
    if (b[i] !== 0xff) return null;
    while (i < b.length && b[i] === 0xff) i += 1;
    if (i >= b.length) return null;
    const m = b[i];
    i += 1;
    if (m === 0x01 || (m >= 0xd0 && m <= 0xd8)) continue;
    if (m === 0xd9 || m === 0xda) return null;
    if (i + 2 > b.length) return null;
    const len = b.readUInt16BE(i);
    if (len < 2 || i + len > b.length) return null;
    if (SOF_MARKERS.has(m)) {
      if (len < 7) return null;
      return { width: b.readUInt16BE(i + 5), height: b.readUInt16BE(i + 3) };
    }
    i += len;
  }
  return null;
}

function webpSize(b) {
  if (b.length < 16) return null;
  const fourcc = b.toString('latin1', 12, 16);
  if (fourcc === 'VP8 ') {
    if (b.length < 30 || b[23] !== 0x9d || b[24] !== 0x01 || b[25] !== 0x2a) return null;
    return { width: b.readUInt16LE(26) & 0x3fff, height: b.readUInt16LE(28) & 0x3fff };
  }
  if (fourcc === 'VP8L') {
    if (b.length < 25 || b[20] !== 0x2f) return null;
    const bits = b.readUInt32LE(21);
    return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
  }
  if (fourcc === 'VP8X') {
    if (b.length < 30) return null;
    return { width: b.readUIntLE(24, 3) + 1, height: b.readUIntLE(27, 3) + 1 };
  }
  return null;
}

function parseImageHeader(buf) {
  if (!Buffer.isBuffer(buf)) throw new ImageError('IMAGE_UNSUPPORTED', 'not-buffer');
  let mediaType = null;
  let size = null;
  if (buf.length >= 24 && buf.subarray(0, 8).equals(PNG_SIG)) {
    mediaType = 'image/png';
    if (buf.toString('latin1', 12, 16) === 'IHDR') size = { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
  } else if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    mediaType = 'image/jpeg';
    size = jpegSize(buf);
  } else if (buf.length >= 10 && (buf.toString('latin1', 0, 6) === 'GIF87a' || buf.toString('latin1', 0, 6) === 'GIF89a')) {
    mediaType = 'image/gif';
    size = { width: buf.readUInt16LE(6), height: buf.readUInt16LE(8) };
  } else if (buf.length >= 12 && buf.toString('latin1', 0, 4) === 'RIFF' && buf.toString('latin1', 8, 12) === 'WEBP') {
    mediaType = 'image/webp';
    size = webpSize(buf);
  }
  if (!mediaType || !size || !(size.width > 0) || !(size.height > 0)) throw new ImageError('IMAGE_UNSUPPORTED', 'header');
  if (size.width > MAX_SIDE || size.height > MAX_HEIGHT || size.width * size.height > MAX_PIXELS) {
    throw new ImageError('IMAGE_TOO_LARGE', 'dims');
  }
  return { mediaType, width: size.width, height: size.height };
}

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------

const stripBrackets = (h) => (h.startsWith('[') && h.endsWith(']') ? h.slice(1, -1) : h);

// 網頁的來源（只有 http／https、不帶帳密）→ 'https://example.com'；其他一律 null
function normalizeOrigin(value) {
  if (typeof value !== 'string' || value === '' || value.length > MAX_ORIGIN_CHARS) return null;
  let u;
  try { u = new URL(value); } catch { return null; }
  if ((u.protocol !== 'http:' && u.protocol !== 'https:') || u.username || u.password) return null;
  return u.origin;
}

function checkUrl(value) {
  let u;
  try { u = typeof value === 'string' || value instanceof URL ? new URL(value) : null; } catch { u = null; }
  if (!u) throw new ImageError('IMAGE_URL_BLOCKED', 'url');
  if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new ImageError('IMAGE_URL_BLOCKED', 'scheme');
  if (u.username || u.password) throw new ImageError('IMAGE_URL_BLOCKED', 'credentials');
  const host = stripBrackets(u.hostname).replace(/\.+$/, '').toLowerCase();
  if (host === '' || host === 'localhost' || host.endsWith('.localhost')) throw new ImageError('IMAGE_URL_BLOCKED', 'localhost');
  return u;
}

const defaultLookup = (host) => dns.promises.lookup(host, { all: true, verbatim: true });
const defaultRequest = (opts) => (opts.protocol === 'https:' ? https : http).request(opts);

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------

async function fetchImage(rawUrl, {
  pageOrigin = null, timeoutMs = DEFAULT_TIMEOUT_MS, maxBytes = DEFAULT_MAX_BYTES, maxRedirects = MAX_REDIRECTS,
  signal, lookup = defaultLookup, requestImpl = defaultRequest,
} = {}) {
  if (signal && signal.aborted) throw new ImageError('IMAGE_FETCH_ABORTED');
  let url = checkUrl(rawUrl);
  const host = stripBrackets(url.hostname);
  const origin = normalizeOrigin(pageOrigin);
  let referer = origin && !(origin.startsWith('https:') && url.protocol === 'http:') ? `${origin}/` : null;

  let stopError = null;
  let current = null;
  let rejectStop;
  const stopped = new Promise((_, reject) => { rejectStop = reject; });
  stopped.catch(() => {});
  const stop = (err) => {
    if (stopError) return;
    stopError = err;
    if (current) { try { current.destroy(); } catch { } }
    rejectStop(err);
  };
  const timer = setTimeout(() => stop(new ImageError('IMAGE_FETCH_TIMEOUT')), Math.max(0, timeoutMs));
  const onAbort = () => stop(new ImageError('IMAGE_FETCH_ABORTED'));
  if (signal) signal.addEventListener('abort', onAbort, { once: true });
  const race = (p) => Promise.race([p, stopped]);

  try {
    let buffer = null;
    for (let hop = 0; ; hop += 1) {
      const target = await race(resolveTarget(url, lookup));
      const res = await race(sendRequest({ url, target, referer, requestImpl, setCurrent: (r) => { current = r; } }));
      if (REDIRECT_STATUSES.has(res.statusCode)) {
        const location = res.headers.location;
        res.destroy();
        if (hop >= maxRedirects) throw new ImageError('IMAGE_FETCH_FAILED', 'redirects');
        if (typeof location !== 'string' || location === '') throw new ImageError('IMAGE_FETCH_FAILED', 'no-location');
        let next;
        try { next = new URL(location, url); } catch { throw new ImageError('IMAGE_FETCH_FAILED', 'bad-location'); }
        next = checkUrl(next);
        if (next.origin !== url.origin || (url.protocol === 'https:' && next.protocol === 'http:')) referer = null;
        url = next;
        continue;
      }
      if (res.statusCode !== 200) {
        res.destroy();
        throw new ImageError('IMAGE_FETCH_FAILED', `status=${res.statusCode}`);
      }
      const declared = res.headers['content-length'] === undefined ? null : Number(res.headers['content-length']);
      if (declared !== null && Number.isFinite(declared) && declared > maxBytes) {
        res.destroy();
        throw new ImageError('IMAGE_TOO_LARGE', 'content-length');
      }
      buffer = await race(readBody(res, maxBytes, declared));
      break;
    }
    const info = parseImageHeader(buffer);
    return { buffer, mediaType: info.mediaType, width: info.width, height: info.height, bytes: buffer.length, host };
  } catch (err) {
    if (stopError) throw stopError;
    throw err instanceof ImageError ? err : new ImageError('IMAGE_FETCH_FAILED', 'internal');
  } finally {
    clearTimeout(timer);
    if (signal) signal.removeEventListener('abort', onAbort);
    if (current) { try { current.destroy(); } catch { } }
  }
}

async function resolveTarget(url, lookup) {
  const host = stripBrackets(url.hostname);
  const kind = net.isIP(host);
  if (kind !== 0) {
    if (isBlockedIp(host)) throw new ImageError('IMAGE_URL_BLOCKED', 'ip');
    return { address: host, family: kind };
  }
  let list;
  try { list = await lookup(host); } catch { throw new ImageError('IMAGE_FETCH_FAILED', 'dns'); }
  if (!Array.isArray(list) || list.length === 0) throw new ImageError('IMAGE_FETCH_FAILED', 'dns-empty');
  for (const e of list) {
    if (!e || isBlockedIp(e.address)) throw new ImageError('IMAGE_URL_BLOCKED', 'dns');
  }
  const first = list[0];
  return { address: first.address, family: net.isIP(first.address) };
}

function sendRequest({ url, target, referer, requestImpl, setCurrent }) {
  return new Promise((resolve, reject) => {
    const isHttps = url.protocol === 'https:';
    const hostIsIp = net.isIP(stripBrackets(url.hostname)) !== 0;
    const headers = { Host: url.host, Accept: ACCEPT, 'Accept-Encoding': 'identity', 'User-Agent': USER_AGENT };
    if (referer) headers.Referer = referer;
    const options = {
      protocol: url.protocol, host: target.address, family: target.family,
      port: url.port || (isHttps ? 443 : 80), path: `${url.pathname}${url.search}`,
      method: 'GET', headers, agent: false,
    };
    if (isHttps && !hostIsIp) options.servername = stripBrackets(url.hostname);
    let req;
    try { req = requestImpl(options); } catch { reject(new ImageError('IMAGE_FETCH_FAILED', 'request')); return; }
    setCurrent(req);
    req.on('error', (e) => reject(new ImageError('IMAGE_FETCH_FAILED', `network:${(e && e.code) || 'ERROR'}`)));
    req.on('response', (res) => {
      res.on('error', () => { });
      resolve(res);
    });
    req.end();
  });
}

function readBody(res, maxBytes, declared) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    let done = false;
    const fail = (err) => { if (done) return; done = true; res.destroy(); reject(err); };
    res.on('data', (c) => {
      if (done) return;
      size += c.length;
      if (size > maxBytes) { fail(new ImageError('IMAGE_TOO_LARGE', 'stream')); return; }
      chunks.push(c);
    });
    res.on('end', () => {
      if (done) return;
      if (!res.complete || (declared !== null && Number.isFinite(declared) && size !== declared)) {
        fail(new ImageError('IMAGE_FETCH_FAILED', 'truncated'));
        return;
      }
      done = true;
      resolve(Buffer.concat(chunks, size));
    });
    res.on('aborted', () => fail(new ImageError('IMAGE_FETCH_FAILED', 'aborted')));
    res.on('error', () => fail(new ImageError('IMAGE_FETCH_FAILED', 'read')));
    res.on('close', () => { if (!done) fail(new ImageError('IMAGE_FETCH_FAILED', 'closed')); });
  });
}

module.exports = {
  DEFAULT_TIMEOUT_MS,
  DEFAULT_MAX_BYTES,
  MAX_REDIRECTS,
  MAX_SIDE,
  MAX_HEIGHT,
  MAX_PIXELS,
  USER_AGENT,
  ImageError,
  isBlockedIp,
  parseImageHeader,
  normalizeOrigin,
  fetchImage,
};
