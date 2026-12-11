'use strict';
// 安全檢查：Host 白名單（防 DNS rebinding）、X-Token、同源檢查、Content-Type、請求體上限。
// 信任範圍：防的是瀏覽器裡的網頁；同一使用者帳號的本機程式不在防護範圍內。

const crypto = require('node:crypto');

const MAX_BODY_BYTES = 2 * 1024 * 1024;

class HttpError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.code = code;
    if (details) this.details = details;
  }
}

function expectedHost(port) {
  return `127.0.0.1:${port}`;
}

function expectedOrigin(port) {
  return `http://127.0.0.1:${port}`;
}

// Host 必須精確等於 127.0.0.1:<listeningPort>
function checkHost(req, port) {
  const host = req.headers.host;
  return typeof host === 'string' && host.toLowerCase() === expectedHost(port);
}

// 長度檢查 + timingSafeEqual
function verifyToken(req, token) {
  const given = req.headers['x-token'];
  if (typeof given !== 'string' || typeof token !== 'string' || token.length === 0) return false;
  const a = Buffer.from(given, 'utf8');
  const b = Buffer.from(token, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

// /health 與 /translate/*：一定要 token，不接受同源豁免
function requireToken(req, token) {
  if (!verifyToken(req, token)) {
    throw new HttpError(401, 'UNAUTHORIZED', '缺少或錯誤的通行碼（X-Token）');
  }
}

// 同源規則：是設定頁本身（http://127.0.0.1:<port>）發出的請求 → 回 null；不是 → 回對應的 HttpError（不丟）
function sameOriginRejection(req, port) {
  const site = req.headers['sec-fetch-site'];
  const origin = req.headers.origin;
  const hasBrowserMarks = site !== undefined || origin !== undefined;
  if (!hasBrowserMarks) {
    return new HttpError(401, 'UNAUTHORIZED', '缺少或錯誤的通行碼（X-Token）；設定頁以外的程式請帶 X-Token');
  }
  if (site !== 'same-origin') {
    return new HttpError(403, 'FORBIDDEN', '拒絕跨站請求：只接受設定頁本身發出的請求');
  }
  const method = req.method.toUpperCase();
  const mustHaveOrigin = method !== 'GET' && method !== 'HEAD';
  if ((mustHaveOrigin && origin === undefined) || (origin !== undefined && origin !== expectedOrigin(port))) {
    return new HttpError(403, 'FORBIDDEN', '拒絕跨站請求：來源（Origin）不符');
  }
  return null;
}

// /api/*：帶正確 token 直接放行；否則走同源規則
function authorizeApi(req, { port, token }) {
  if (verifyToken(req, token)) return;
  const rejection = sameOriginRejection(req, port);
  if (rejection) throw rejection;
}

// 設定頁本身發出的請求（和 authorizeApi 同一套同源規則；不看通行碼）。功能端點的腳本相容下限用它認出設定頁、不擋
function isSameOriginPage(req, port) {
  return sameOriginRejection(req, port) === null;
}

// 媒體型別必須是 application/json（忽略 ; charset=... 參數）
function requireJsonContentType(req) {
  const ct = String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
  if (ct !== 'application/json') {
    throw new HttpError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Content-Type 必須是 application/json');
  }
}

// 讀取 JSON 請求體。超過上限：停止累積、把剩下的讀掉、回 413（不直接斷線，讓用戶端收得到回應）。
// 回傳 undefined 表示空的請求體。
function readJsonBody(req, limit = MAX_BODY_BYTES) {
  return new Promise((resolve, reject) => {
    const declared = Number(req.headers['content-length']);
    let tooLarge = Number.isFinite(declared) && declared > limit;
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      if (tooLarge) return; // 丟棄
      size += chunk.length;
      if (size > limit) { tooLarge = true; chunks.length = 0; return; }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (tooLarge) {
        reject(new HttpError(413, 'PAYLOAD_TOO_LARGE', `請求內容超過 ${Math.round(limit / 1048576)} MB 上限`));
        return;
      }
      const text = Buffer.concat(chunks).toString('utf8');
      if (text.trim() === '') { resolve(undefined); return; }
      try {
        resolve(JSON.parse(text));
      } catch {
        reject(new HttpError(400, 'INVALID_JSON', '請求內容不是合法的 JSON'));
      }
    });
    req.on('error', (err) => reject(new HttpError(400, 'BAD_REQUEST', `讀取請求失敗：${err.message}`)));
  });
}

const SETTINGS_CSP = "default-src 'self'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'";

function applySettingsSecurityHeaders(res) {
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Content-Security-Policy', SETTINGS_CSP);
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'no-store');
}

module.exports = {
  MAX_BODY_BYTES,
  SETTINGS_CSP,
  HttpError,
  expectedHost,
  expectedOrigin,
  checkHost,
  verifyToken,
  requireToken,
  authorizeApi,
  isSameOriginPage,
  requireJsonContentType,
  readJsonBody,
  applySettingsSecurityHeaders,
};
