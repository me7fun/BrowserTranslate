// ==UserScript==
// @name         Yakuru
// @namespace    yakuru
// @version      0.15.84
// @name:zh-TW   Yakuru - 網頁、字幕、圖片翻譯
// @name:zh-CN   Yakuru - 网页、字幕、图片翻译
// @name:ja      Yakuru - ウェブ・字幕・画像翻訳
// @name:en      Yakuru - web page, subtitle & image translation
// @icon         data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAYAAABzenr0AAAAAXNSR0IArs4c6QAAAARnQU1BAACxjwv8YQUAAAAJcEhZcwAADsMAAA7DAcdvqGQAAARQSURBVFhH7ZddUBtVFID3rY8+9sUXHxTU0dGxWlsrv7a0lhTG1t86iSRRKmoLlER+YtOElqFqaQUKzrSQkQfGttqBEegPLgYZabGZQEtCqcSEv1DTQpoSQtJi5zjnOnfd3I3JDkyf9Myc2Uuyu9+3d8+9OXDc/xEjLEpYVa8Nq+o1kYZa9aK9Ni8EX6mCcFQ5DzXvBuDwztvw5Tt++OLtOfj8rVk49MZNqH7dB1Xbb8DB12bgQK4XKnOmwayYtJuyJ5uN2Z58Y47nIZYTMxq0obXHNOGRek0Y6tSLsGz4tikwKSZgf/Y47HvVDYbNrpmKTWNZLC8qCFwbATlwy74AtDcG4axlAbqagyQ7MZvmSXY03YGOpgB8c9AHh/MnwZDlgopNY1C+8bqK5ZLAaZfz5I1Ft+Hy+Xtw3QZCtlmmSOL4St9d6OsICDlwIUg+50/Ng1ExBqWZo/6SVMdqls8d04bzE8GPKP1g45cEsN0aJhD1mnOwZ2sPGaPIzke6ovJ4lZOcf+brW1CacQ30aY4Gls/Va8Kt8eA47S3mO1FP3lr3uwTWcuQ3ckSRkYH7oNthJYJ4/lDvPdCnOUGXMmxn+VydOuSOB8eC6zixECVw4ZQPavR2ONnoJvlDi5ccUQBnA89BAfybXqNLdcDel68ssnwuERyrHQtOLICvgJ1qTDpGmV3pP0YJlKRcRQFg+VwiOC41rHSxABbcfs1FOFBwCQ4V2uD74+OCAE36Hb0G4cUbhqQCieC4zlkBnAEsPgRQATwiGF8HrQXxNQgvWj8oFfg3eGXuDTDneMG0bRq+rfFDf2dYyN72ICk6KmBtnxMEsABx+lEQx1QA4YXr7FIBMbz6zVvw2ZZpOLp3Gs6fnoVfrYGY2Vr7B1TkeqB8xzCBIVxcdOIVQQUQvnutTSogfvKyjZNg6wuAnIiE/4Q2y00o3+6UCNj4EBljnVABhH/ywmWpAIWbFDPAt82xnLixtHSfzFZVwSBZ8+Kqx2WKs0N3RIR//PyAVIC+84qsKZj13WUZCaO30w8934WELVhcqI7+f3ZPhH+05pJUgFa7PnOCvbeswJroPhm9T8RKhBc8d1EqQJfagxQY6A4R+IfP9ksF6O+5PuPBCZyodBH4rmd+kQrQZkKfMc7eW1bEExjsjYCl2i3AP3i6TypAO5mVCBRvcArrnFY7fedi+PtP/SwVoG3USgSKXnLKgmuftEoFzIopP/ZwKxEoXD8sC6554iepgEkxcQYbSF368gRw89qz7qosuPpxfoTlc8atHiN2r8sRCC0sgVk5QZ4+MbwH8pL4VpbPGbd4Vhs2u/y6dA97/7jh80agweAl0y8LnsyDKqk7leWTMGS5VChQkjYuO4tTxmD3i0Oy4e89xksbUnGUvTL6aWnmtcW/u1cn6eFoG0WbCblLLQa8WflwzyqWKYmy1NEkfZqzqyTF4V4xPJmfyUvmu1SPdsf/r+g/G38Bz+IZV4uWYiEAAAAASUVORK5CYII=
// @icon64       data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAABACAYAAACqaXHeAAAAAXNSR0IArs4c6QAAAARnQU1BAACxjwv8YQUAAAAJcEhZcwAADsMAAA7DAcdvqGQAAAghSURBVHhe7ZtpUFNXFMf95sd+9EtnnH6waBft4lariQiuCNpqq60VFEJdqkZlVyCCimtxYbGtndJhpnZqq9VR65q4oCgtoMguIciquOFSQxCd0zkXX7w5L+E94CaaDmfm/4H3Qu79/e/yzn0c+vTpjd7ojd7oYqTr2oZkhLUa0kOtJlRa6GPLzvmPAbVj3r+wI+QRbA9+yLRt7gNI/eo+07dzWpi2fnmPacsXd2Hz7DtMm2bdhk2f34KNnzUzbZh5E1Jm3GBa/2kTrP+kCdZNb2RaO60BkgPrLclBdaakwDpT8tS6VENAjZb2U3ik61pD0nU2S4bOBulhrUxpoVYG7lH4oHqmpMA6SAqshTVTrzMlBliaEiaZ9YljavrSvvcocMQzw22FCP6qwhsCaiBxioUpfrLZsnpilZgZkRneNisj3Gb1FviEydWQMKka4ieaYdWEa3rK06VA+MzwNgbubfCo1ROqIM6/IoZyqYpM3eMRokf+h6gWOJplhfMHbVB07ilU5kOPdeXcE7hwyAqHfmyBXTGNDvCrxl9jihtXMY3ydRpZwdBX5JrfFnwPjmdbZZ13h0x7H8K62dUv4P0rIc6vosmgufwa5XQZmTqbXiR8vrFd1lEqfYAJ5rzxF9PulFKHe7uSrsKm5fkuhffzTjyyf/7K2SeQMtciwUPsuHKI8y1PpZwuI0NnaxIBj9P+1K/qRl6Cd2ZA6NBjDvedCT/Dm3D2z0d2eFS0b6lVr2YWpIW1akXBZyXel4FKKslth992WeziYdaEXbRfx89RWFfCmcC3kZ3SyOBjfMsgemwpRGpLQiivLDJ0bSki4HGn72zd5x59IANwpsIzrQ4/70mrhpzD95kx+D1RM8/Y7+Ey4tsw/fHADo+K0pTsobyyYOmtAHjUxSNtMnBJCEFhnYkacHTPDYfv4Q1A8fcKjLYX8NoSiNQUWyivLNLDrGUi4PE5X5L7TAYu6czBu2wDwxHll4KkE3ubmUm4rrtrAEqCj9IWQ8SYIivllUVaqPWeCHhMcmhnqHB0JeCd8UWy3R3h6UxB47pigAQfqbnKRHllIQoeszvaGSoKR4UGITB/7UBWPfs9Sfzj07kBL+AjxhSpM0AEfE8MWOh7is2Aopw2NuXp/c5E2+DhV46+omyAKHjM7WlnqPKNj2Hf7usMkl//0nJAAw5lN8ogOxNtg4dXZ4AgeDzU0M5QKY2utEfw1zBH4H9OjS50MI+2wcOv+PiysgGi4EUZgE8J/hrOCj4zRAPo9/Li4VeMUmmACHg80tLOUOEGx48gTndpc0NQ/AymxbwBeC1rc4XDNT4FpuLhl39UqGyAKHg8z9POUOEI465OcwAU7g+uDKC5AU2BefHwqgxQC79hZjMkT2uCxIAGiJtQB3HjHRXrXwuZcTddam/aPfjOYIEQH6MDjCR8EuAswM2QGoBat/iS/RouCWnGUPHw+pEF6gzoDD5lZjMDjBx7XZhWaMwQ9k6OzARcEq4MwEyRv5697ZoMHsXDLxuRr2xAZ/CGwEaI9O3o9IGsW5Cfcx8aa1uhO4G/d+XSAzj++x2In17LvvP7hCbYGnHZDoVLwVWmV5b3zCEJwhmD15wZIMGrNsAp/NRG1snNi+qhrtpKeXoULXefQGZ8x/evnWdWZQCKPiFwP6EG8PBLh/+jbIAz+PUzmtnIb49oAFvrU9p/IdHe/gx+3nKDmaAbfMFuAA+IZvBwuO75+/Q4jOLhlw7/W50BdMOLfb7muzvd1QbOBFwOuCcEDzihaAAKs0b+M8Z9t2UGSPBLhuUpG0DhU2bcZPCHf7lN++uWyD3ZwtpL1l1lU1rJAOk8gU8CzA+kx6ckHl6VAfQ5nxTUsTZLCh7SvrolcH/B9vbvamGbGgJiwoSzwdkaR2FGKb0houLhvxl6SZ0BfJKTMKWBdehOcxvtq1sC9xj2REhUPk2qEQ+/+MOLygbQDA+THOyQJwPbw2SJwnRHPLw6A0h6KyU9ngxRBlw9/8QBftEHucoG0Nzemw04va/FAX7R+yoN4A823mzA3owGB/iF711QNoCe6rzVgAKjFZZr8hzgVRlAj7R4qvM2A8rynsLGBcUy+AVDzqszgP/7vLcZgCO/RV/qFP7rwTnKBtDiBG8wABOmC0cesjXvbNpL8OoMIJUZL8uACK1Z9jKDHmxokkM3PAof/u45ZQNoWcrLNEA0fPg7Z9UZwNfkxPh3vADxZDADNB0GiITXvX1G2QBakPQyDRANr8qA5KB6K1+NFeP3sgyoEg4f9tZpFQYE1lv4UjRPG4BvhngDRMKHDjIpG4C1t3wdnqcNaG60sfZWjq4QDh86yKhcIJEUWLuHL0KM8avxqAH4phjb048qFgxvgvkDjSbKKwtDQM0svgLTkwbg9McXr9jeshEFouEhZKBRuWoUK60TAyxWqfw0epznDMC/EWBbK0aXC4dnBrx5uj/ldRqJUyypUu2tJwzAkZfgI7TVsHRYx9QXCT/P5+R+yukyDJNr+sVPMjdh4bE7DcD3jBVFj+x/FFmptdinvmB4a8iAYz6Us9OIn2gOwaJjyQB3C3f9Jc83PbHwpyDE56SB8qmK+InVqTF+Foj27VCUpLG8qpkiJWklmVk+7yCNpCqmlWMqQT+qFJaNLHTLmkf4Lk19ZxE3vjKTq7q21946VGCSUjRaluKOU51a+ODXTT3/95lY//IFsX7lVm+C7/a0dxWR2pJ+sb5lP7368Cf3d3nD60rEaMv7R2uL9VGaEtMrBF8438docCt4b/RGb/wv4z+bMg0xODQ/pQAAAABJRU5ErkJggg==
// @match        http://*/*
// @match        https://*/*
// @include      /^http:\/\/127\.0\.0\.1:\d+\/settings/
// @run-at       document-start
// @grant        GM_xmlhttpRequest
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_registerMenuCommand
// @grant        unsafeWindow
// @connect      127.0.0.1
// @downloadURL  http://127.0.0.1:8787/userscript/translate.user.js
// @updateURL    http://127.0.0.1:8787/userscript/translate.user.js
// ==/UserScript==

'use strict';

// 純邏輯段

const VERSION = '0.15.84';
const SHELL_NEEDED = 3;
const MAX_SUBTITLE_BYTES = 2 * 1024 * 1024;
const SUBTITLE_PATH_RE = /\.ttml2(?:$|[?#])/i;
const DIAG_PREFIX = '[yakuru:diag]';
const DEFAULT_SERVER_ORIGIN = 'http://127.0.0.1:8787';
const TRANSLATE_TIMEOUT_MS = 10 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 30 * 1000;

function isSubtitleUrl(url) {
  if (typeof url !== 'string' || !/ttml2/i.test(url)) return false;
  let u;
  try { u = new URL(url); } catch (_) { return false; }
  return u.protocol === 'https:' && SUBTITLE_PATH_RE.test(u.pathname);
}

function requestUrlOf(input) {
  try {
    if (typeof input === 'string') return input;
    if (input && typeof input.url === 'string') return input.url;
    if (input && typeof input.href === 'string') return input.href;
    return input == null ? '' : String(input);
  } catch (_) {
    return '';
  }
}

function stripQuery(url) {
  try {
    const u = new URL(url);
    return u.origin + u.pathname;
  } catch (_) {
    return String(url).split(/[?#]/)[0];
  }
}

function shortHash(str) {
  const s = String(str);
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

function looksLikeTtml(text) {
  return typeof text === 'string' && /<(?:[\w-]+:)?tt[\s>]/.test(text);
}

function countParagraphs(text) {
  if (typeof text !== 'string') return 0;
  const m = text.match(/<p(?=[\s>/])/g);
  return m ? m.length : 0;
}

function getXmlLang(text) {
  if (typeof text !== 'string') return null;
  const tt = text.match(/<(?:[\w-]+:)?tt(?=[\s>])[^>]*>/);
  if (!tt) return null;
  const m = tt[0].match(/\sxml:lang\s*=\s*(?:"([^"]*)"|'([^']*)')/);
  if (!m) return null;
  return m[1] !== undefined ? m[1] : m[2];
}

function decodeEntities(s) {
  return s.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|amp|lt|gt|quot|apos);/g, (all, e) => {
    if (e === 'amp') return '&';
    if (e === 'lt') return '<';
    if (e === 'gt') return '>';
    if (e === 'quot') return '"';
    if (e === 'apos') return "'";
    const code = e[1] === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
    try { return String.fromCodePoint(code); } catch (_) { return all; }
  });
}

function firstCueText(text) {
  if (typeof text !== 'string') return '';
  const re = /<p(?:\s[^>]*)?>([\s\S]*?)<\/p\s*>/g;
  let m;
  while ((m = re.exec(text)) !== null) {
    const plain = decodeEntities(
      m[1].replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]*>/g, ''),
    );
    const lines = plain.split('\n').map((l) => l.trim()).filter(Boolean);
    if (lines.length) return lines.join('\n');
  }
  return '';
}

function hasCjk(str) {
  return typeof str === 'string' && /[぀-ヿ㐀-䶿一-鿿豈-﫿가-힯]/.test(str);
}

function getHeader(rawHeaders, name) {
  if (typeof rawHeaders !== 'string') return null;
  const want = String(name).toLowerCase();
  for (const line of rawHeaders.split(/\r?\n/)) {
    const i = line.indexOf(':');
    if (i > 0 && line.slice(0, i).trim().toLowerCase() === want) return line.slice(i + 1).trim();
  }
  return null;
}

// 送往本機伺服器的請求要真的並行（plans/imt-lite-speed.md 項目 A）：Tampermonkey 5.3.2 起，GM_xmlhttpRequest 帶 redirect:'manual' 才不會把同時送出的請求排成一筆一筆；網址完全相同的仍會排隊，所以每筆再加不重複的 _r 參數。
// 這裡也是各功能送往伺服器的請求的共用出口（載入器查新版、設定頁讀設定不經這裡），所以腳本相容下限（plans/imt-lite-dist-stage3.md 3a）也做在這裡。
let parallelXhrSeq = 0;
function makeParallelXhr(raw, gate = SCRIPT_GATE, notice = CREDIT_NOTICE) {
  return function parallelXhr(details) {
    const url = String(details.url);
    const feature = isFeatureRequestUrl(url);
    if (!details.headers) details.headers = Object.create(null);
    details.headers[SCRIPT_VERSION_HEADER] = VERSION;
    if (feature && gate.tripped()) return blockedXhr(details, gate);
    if (feature && typeof details.onload === 'function') {
      const onload = details.onload;
      const claimed = notice.claims() === true;
      if (claimed) details.headers[CREDIT_CAPS_HEADER] = CREDIT_CAP;
      details.onload = function onloadChecked(r) {
        try {
          if (r && r.status === 426) {
            const json = parseJsonSafe(r.responseText);
            if (errorCodeOf(json) === SCRIPT_TOO_OLD_CODE) gate.trip(json.error.minVersion);
          }
        } catch (_) { }
        try {
          const key = claimed && r ? creditNoticeKey(getHeader(r.responseHeaders, CREDIT_NOTICE_HEADER)) : null;
          if (key) notice.show(key);
        } catch (_) { }
        return onload.apply(this, arguments);
      };
    }
    parallelXhrSeq += 1;
    const tag = parallelXhrSeq.toString(36) + Math.floor(Math.random() * 0x100000).toString(36);
    details.url = `${url}${url.indexOf('?') === -1 ? '?' : '&'}_r=${tag}`;
    details.redirect = 'manual';
    return raw(details);
  };
}

// API 額度的提示（plans/yakuru-api-credit.md「做法」8）：所有功能的請求都經過 makeParallelXhr，只在這裡問與讀
const CREDIT_CAPS_HEADER = 'X-Yakuru-Caps';
const CREDIT_CAP = 'credit-notice';
const CREDIT_NOTICE_HEADER = 'X-Yakuru-Notice';
const CREDIT_NOTICE_KEYS = Object.freeze({ 'credit-low': 'creditLow', 'credit-exhausted': 'creditExhausted', 'credit-key-invalid': 'creditKeyInvalid' });
const CREDIT_NOTICE = { claims: () => false, show() {} };
function creditNoticeKey(code) {
  return typeof code === 'string' && hasOwnKey(CREDIT_NOTICE_KEYS, code) ? CREDIT_NOTICE_KEYS[code] : null;
}

const SCRIPT_VERSION_HEADER = 'X-Imt-Script';
const SCRIPT_TOO_OLD_CODE = 'SCRIPT_TOO_OLD';

function isFeatureRequestUrl(url) {
  let p;
  try { p = new URL(String(url)).pathname; } catch (_) { return false; }
  return p.indexOf('/translate/') === 0 || p === WRITE_PATH;
}

function createScriptGate() {
  let tripped = false;
  let minVersion = null;
  return {
    tripped: () => tripped,
    minVersion: () => minVersion,
    trip(min) {
      if (tripped) return;
      tripped = true;
      minVersion = typeof min === 'string' && /^\d{1,6}\.\d{1,6}\.\d{1,6}$/.test(min) ? min : null;
    },
  };
}
const SCRIPT_GATE = createScriptGate();

function blockedXhr(details, gate) {
  const min = gate.minVersion();
  const body = { error: { code: SCRIPT_TOO_OLD_CODE, message: 'script too old', ...(min ? { minVersion: min } : {}) } };
  let pending = true;
  Promise.resolve().then(() => {
    if (!pending) return;
    pending = false;
    if (typeof details.onload === 'function') details.onload({ status: 426, responseText: JSON.stringify(body), responseHeaders: '' });
  });
  return {
    abort() {
      if (!pending) return;
      pending = false;
      if (typeof details.onabort === 'function') details.onabort();
    },
  };
}

function parseJsonSafe(text) {
  try { return JSON.parse(text); } catch (_) { return undefined; }
}

function sortedKeys(obj) {
  return obj && typeof obj === 'object' && !Array.isArray(obj) ? Object.keys(obj).sort() : null;
}

function errorCodeOf(json) {
  const code = json && json.error && json.error.code;
  return typeof code === 'string' ? code.slice(0, 64) : null;
}

// 配對位址只接受 http://127.0.0.1:<port>（通行碼只送本機）
function isAllowedServerOrigin(origin) {
  return typeof origin === 'string' && /^http:\/\/127\.0\.0\.1:\d{1,5}$/.test(origin);
}

function isSettingsPage(href) {
  try {
    const u = new URL(href);
    return u.protocol === 'http:' && u.hostname === '127.0.0.1' && u.pathname === '/settings';
  } catch (_) {
    return false;
  }
}

function isPrimeVideoPage(href) {
  let u;
  try { u = new URL(href); } catch (_) { return false; }
  if (u.protocol !== 'https:') return false;
  const host = u.hostname.toLowerCase();
  if (host === 'www.primevideo.com') return true;
  const under = (d) => host === d || host.endsWith(`.${d}`);
  if (!under('amazon.co.jp') && !under('amazon.com')) return false;
  return /video/i.test(u.pathname + u.search);
}

async function readBodyBounded(response, maxBytes) {
  let reader = null;
  try {
    const declared = Number(response.headers && response.headers.get('content-length'));
    if (Number.isFinite(declared) && declared > maxBytes) return { ok: false, reason: 'too-large-declared', bytes: declared };
    const copy = response.clone();
    if (!copy.body) return { ok: false, reason: 'no-body' };
    reader = copy.body.getReader();
    const chunks = [];
    let total = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        cancelQuietly(reader);
        return { ok: false, reason: 'too-large', bytes: total };
      }
      chunks.push(value);
    }
    const buf = new Uint8Array(total);
    let off = 0;
    for (const c of chunks) { buf.set(c, off); off += c.byteLength; }
    return { ok: true, bytes: total, text: new TextDecoder('utf-8').decode(buf) };
  } catch (e) {
    if (reader) cancelQuietly(reader);
    return { ok: false, reason: 'read-error', message: String((e && e.message) || e).slice(0, 200) };
  }
}

function cancelQuietly(reader) {
  try {
    const p = reader.cancel();
    if (p && typeof p.catch === 'function') p.catch(() => {});
  } catch (_) { }
}

function createFetchWrapper(origFetch, inspect, onCall) {
  const holder = {
    fetch(input) {
      let tag;
      try { if (typeof onCall === 'function') tag = onCall(input); } catch (_) { }
      const p = origFetch.apply(this, arguments);
      try {
        if (p && typeof p.then === 'function') {
          p.then((res) => {
            try { inspect(res, input, tag); } catch (_) { }
          }, () => { });
        }
      } catch (_) { }
      return p;
    },
  };
  return holder.fetch;
}

function parseUserscriptHeader(source) {
  const out = {};
  const m = String(source).match(/\/\/\s*==UserScript==([\s\S]*?)\/\/\s*==\/UserScript==/);
  if (!m) return out;
  for (const line of m[1].split(/\r?\n/)) {
    const kv = line.trim().match(/^\/\/\s*@(\S+)(?:\s+(.*))?$/);
    if (!kv) continue;
    (out[kv[1]] = out[kv[1]] || []).push((kv[2] || '').trim());
  }
  return out;
}

function normalizeLang(s) {
  if (typeof s !== 'string') return '';
  const primary = s.trim().split(/[-_]/)[0].toLowerCase();
  if (!/^[a-z]{1,8}$/.test(primary)) return '';
  return primary === 'jp' ? 'ja' : primary;
}

function shouldSkipTranslation(subLang, targetLang, skipIfTargetLang) {
  if (!skipIfTargetLang) return false;
  const a = normalizeLang(subLang);
  if (!a) return false;
  return a === normalizeLang(targetLang);
}

const RUBY_DROP_ROLES = new Set(['text', 'textcontainer', 'delimiter']);
const XML_MAX_DEPTH = 256;
const XML_CLOSE_SEARCH = 32;
const BR_NODE = Object.freeze({ br: true });

function isXmlSpace(c) { return c === 32 || c === 9 || c === 10 || c === 13; }

function localName(name) {
  const i = name.indexOf(':');
  return i === -1 ? name : name.slice(i + 1);
}

function attrOf(attrs, local) {
  if (local in attrs) return attrs[local];
  for (const k in attrs) {
    const i = k.indexOf(':');
    if (i !== -1 && k.slice(i + 1) === local) return attrs[k];
  }
  return undefined;
}

function splitIds(v) {
  return typeof v === 'string' ? v.split(/\s+/).filter(Boolean) : [];
}

function readStartTag(src, j) {
  const n = src.length;
  let k = j;
  while (k < n) {
    const c = src.charCodeAt(k);
    if (isXmlSpace(c) || c === 47 || c === 62 || c === 60) break;
    k++;
  }
  if (k === j) return k >= n ? 'eof' : null;
  const name = src.slice(j, k);
  const attrs = Object.create(null);
  for (;;) {
    while (k < n && isXmlSpace(src.charCodeAt(k))) k++;
    if (k >= n) return 'eof';
    const c = src.charCodeAt(k);
    if (c === 62) return { name, attrs, selfClose: false, end: k + 1 };
    if (c === 47) {
      if (k + 1 >= n) return 'eof';
      if (src.charCodeAt(k + 1) === 62) return { name, attrs, selfClose: true, end: k + 2 };
      k++;
      continue;
    }
    const a0 = k;
    while (k < n) {
      const d = src.charCodeAt(k);
      if (d === 60) return null;
      if (isXmlSpace(d) || d === 61 || d === 62 || d === 47) break;
      k++;
    }
    const an = src.slice(a0, k);
    while (k < n && isXmlSpace(src.charCodeAt(k))) k++;
    if (k >= n) return 'eof';
    let val = '';
    if (src.charCodeAt(k) === 61) {
      k++;
      while (k < n && isXmlSpace(src.charCodeAt(k))) k++;
      if (k >= n) return 'eof';
      const q = src.charCodeAt(k);
      if (q === 34 || q === 39) {
        const e = src.indexOf(q === 34 ? '"' : "'", k + 1);
        if (e === -1) return 'eof';
        val = src.slice(k + 1, e);
        k = e + 1;
      } else {
        const v0 = k;
        while (k < n) {
          const d = src.charCodeAt(k);
          if (d === 60) return null;
          if (isXmlSpace(d) || d === 62) break;
          k++;
        }
        val = src.slice(v0, k);
      }
    }
    if (an && !(an in attrs)) attrs[an] = decodeEntities(val);
  }
}

function scanXml(src, onOpen, onClose, onText) {
  const n = src.length;
  let i = 0;
  while (i < n) {
    const lt = src.indexOf('<', i);
    if (lt === -1) { onText(src.slice(i), false); return true; }
    if (lt > i) onText(src.slice(i, lt), false);
    if (src.startsWith('<!--', lt)) {
      const e = src.indexOf('-->', lt + 4);
      if (e === -1) return false;
      i = e + 3;
    } else if (src.startsWith('<![CDATA[', lt)) {
      const e = src.indexOf(']]>', lt + 9);
      if (e === -1) return false;
      onText(src.slice(lt + 9, e), true);
      i = e + 3;
    } else if (src.startsWith('<?', lt)) {
      const e = src.indexOf('?>', lt + 2);
      if (e === -1) return false;
      i = e + 2;
    } else if (src.startsWith('<!', lt)) {
      const close = src.indexOf('>', lt + 2);
      if (close === -1) return false;
      const sq = src.indexOf('[', lt + 2);
      if (sq !== -1 && sq < close) {
        const e2 = src.indexOf(']', sq);
        const e3 = e2 === -1 ? -1 : src.indexOf('>', e2);
        if (e3 === -1) return false;
        i = e3 + 1;
      } else {
        i = close + 1;
      }
    } else if (src.charCodeAt(lt + 1) === 47) {
      const e = src.indexOf('>', lt + 2);
      if (e === -1) return false;
      onClose(src.slice(lt + 2, e).trim());
      i = e + 1;
    } else {
      const tag = readStartTag(src, lt + 1);
      if (tag === 'eof') return false;
      if (tag === null) {
        onText('<', false);
        i = lt + 1;
      } else {
        onOpen(tag.name, tag.attrs, tag.selfClose);
        i = tag.end;
      }
    }
  }
  return true;
}

function xmlText(raw, cdata) {
  const collapsed = raw.replace(/[ \t\r\n]+/g, ' ');
  return cdata ? collapsed : decodeEntities(collapsed);
}

function makeTiming(ttAttrs) {
  const frAttr = parseFloat(attrOf(ttAttrs, 'frameRate'));
  let frameRate = frAttr > 0 ? frAttr : 30;
  const mul = splitIds(attrOf(ttAttrs, 'frameRateMultiplier')).map(Number);
  if (mul.length === 2 && mul[0] > 0 && mul[1] > 0) frameRate = (frameRate * mul[0]) / mul[1];
  const sub = parseFloat(attrOf(ttAttrs, 'subFrameRate'));
  const subFrameRate = sub > 0 ? sub : 1;
  const tick = parseFloat(attrOf(ttAttrs, 'tickRate'));
  const tickRate = tick > 0 ? tick : (frAttr > 0 ? frameRate * subFrameRate : 1);
  return { frameRate, subFrameRate, tickRate };
}

const OFFSET_UNIT_MS = { h: 3600000, m: 60000, s: 1000, ms: 1 };

function parseTimeExpr(v, timing) {
  if (typeof v !== 'string') return NaN;
  const s = v.trim();
  if (s === '' || s.length > 40) return NaN;
  const tm = timing || { frameRate: 30, subFrameRate: 1, tickRate: 1 };
  let m = /^(\d+):(\d{2}):(\d{2})(?:\.(\d+))?$/.exec(s);
  if (m) {
    const whole = (Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3])) * 1000;
    return whole + (m[4] ? Math.round(Number(`0.${m[4]}`) * 1000) : 0);
  }
  m = /^(\d+):(\d{2}):(\d{2}):(\d+)(?:\.(\d+))?$/.exec(s);
  if (m) {
    const frames = Number(m[4]) + (m[5] ? Number(m[5]) / tm.subFrameRate : 0);
    return Math.round((Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3])) * 1000 + (frames * 1000) / tm.frameRate);
  }
  m = /^(\d+(?:\.\d+)?)(h|ms|m|s|f|t)$/.exec(s);
  if (m) {
    const x = Number(m[1]);
    let ms;
    if (m[2] === 'f') ms = (x * 1000) / tm.frameRate;
    else if (m[2] === 't') ms = (x * 1000) / tm.tickRate;
    else ms = x * OFFSET_UNIT_MS[m[2]];
    return Number.isFinite(ms) ? Math.round(ms) : NaN;
  }
  return NaN;
}

function makeStyleResolver(styles) {
  const memo = new Map();
  function get(id, prop, visiting) {
    const key = `${prop}\u0000${id}`;
    if (memo.has(key)) return memo.get(key);
    const s = styles.get(id);
    if (!s || visiting.has(id) || visiting.size > 32) return undefined;
    visiting.add(id);
    let v = s[prop];
    for (let k = s.refs.length - 1; k >= 0 && !v; k--) v = get(s.refs[k], prop, visiting);
    visiting.delete(id);
    memo.set(key, v);
    return v;
  }
  return (id, prop) => get(id, prop, new Set());
}

function rubyRoleOf(attrs, resolve) {
  const inline = attrOf(attrs, 'ruby');
  if (inline) return inline;
  const refs = splitIds(attrOf(attrs, 'style'));
  for (let k = refs.length - 1; k >= 0; k--) {
    const r = resolve(refs[k], 'ruby');
    if (r) return r;
  }
  return undefined;
}

function extractCueText(root, resolve) {
  const parts = [];
  let spanRegion;
  const st = [];
  for (let k = root.children.length - 1; k >= 0; k--) st.push(root.children[k]);
  while (st.length) {
    const nd = st.pop();
    if (typeof nd === 'string') { parts.push(nd); continue; }
    if (nd === BR_NODE) { parts.push('\n'); continue; }
    if (nd.name === 'rt' || nd.name === 'rp') continue;
    const role = rubyRoleOf(nd.attrs, resolve);
    if (role && RUBY_DROP_ROLES.has(String(role).toLowerCase())) continue;
    if (spanRegion === undefined && nd.name === 'span') {
      const r = attrOf(nd.attrs, 'region');
      if (r) spanRegion = r;
    }
    for (let k = nd.children.length - 1; k >= 0; k--) st.push(nd.children[k]);
  }
  const text = parts.join('').split('\n').map((l) => l.trim()).filter(Boolean).join('\n');
  return { text, spanRegion };
}

function parseTtmlInner(src) {
  let tt = null;
  let rootChecked = false;
  let notTtml = false;
  const styles = new Map();
  const regions = new Map();
  const scope = [];
  let openRegion = null;
  let cap = null;
  const raws = [];

  const finishP = () => { raws.push(cap); cap = null; };
  const top = () => cap.stack[cap.stack.length - 1];

  const onOpen = (name, attrs, selfClose) => {
    if (notTtml) return;
    const ln = localName(name);
    if (!rootChecked) {
      rootChecked = true;
      if (ln !== 'tt') { notTtml = true; return; }
      tt = { attrs, timing: makeTiming(attrs) };
      return;
    }
    if (ln === 'style') {
      const rec = { ruby: attrOf(attrs, 'ruby'), writingMode: attrOf(attrs, 'writingMode'), refs: splitIds(attrOf(attrs, 'style')) };
      const id = attrOf(attrs, 'id');
      if (id) styles.set(id, rec);
      if (openRegion && !openRegion.writingMode && rec.writingMode) openRegion.writingMode = rec.writingMode;
      if (!cap) return;
    } else if (ln === 'region' && !cap) {
      const rec = { writingMode: attrOf(attrs, 'writingMode'), refs: splitIds(attrOf(attrs, 'style')) };
      const id = attrOf(attrs, 'id');
      if (id) regions.set(id, rec);
      if (!selfClose) openRegion = rec;
      return;
    }
    if (ln === 'p') {
      if (cap) finishP();
      const sc = scope.length ? scope[scope.length - 1] : null;
      const root = { name: 'p', attrs, children: [] };
      cap = { attrs, root, stack: [root], base: sc ? sc.begin : 0, scopeRegion: sc ? sc.region : undefined };
      if (selfClose) finishP();
      return;
    }
    if (cap) {
      if (ln === 'br') { top().children.push(BR_NODE); return; }
      const node = { name: ln, attrs, children: [] };
      top().children.push(node);
      if (!selfClose && cap.stack.length < XML_MAX_DEPTH) cap.stack.push(node);
      return;
    }
    if ((ln === 'body' || ln === 'div') && !selfClose && scope.length < XML_MAX_DEPTH) {
      const parent = scope.length ? scope[scope.length - 1] : { begin: 0, region: undefined };
      const off = parseTimeExpr(attrOf(attrs, 'begin'), tt.timing);
      scope.push({ name: ln, begin: parent.begin + (Number.isFinite(off) ? off : 0), region: attrOf(attrs, 'region') || parent.region });
    }
  };

  const onClose = (name) => {
    if (!tt || notTtml) return;
    const ln = localName(name);
    if (ln === 'region') { openRegion = null; return; }
    if (cap) {
      if (ln === 'p') { finishP(); return; }
      const stop = Math.max(1, cap.stack.length - XML_CLOSE_SEARCH);
      for (let k = cap.stack.length - 1; k >= stop; k--) {
        if (cap.stack[k].name === ln) { cap.stack.length = k; return; }
      }
      if (ln !== 'div' && ln !== 'body' && ln !== 'tt') return;
      finishP();
    }
    if (ln === 'div' || ln === 'body') {
      const stop = Math.max(0, scope.length - XML_CLOSE_SEARCH);
      for (let k = scope.length - 1; k >= stop; k--) {
        if (scope[k].name === ln) { scope.length = k; return; }
      }
    }
  };

  const onText = (raw, cdata) => {
    if (cap) top().children.push(xmlText(raw, cdata));
  };

  scanXml(src, onOpen, onClose, onText);
  if (!tt) return null;

  const resolve = makeStyleResolver(styles);
  const isVertical = (regionId) => {
    if (!regionId) return false;
    const r = regions.get(regionId);
    if (!r) return false;
    let wm = r.writingMode;
    for (let k = r.refs.length - 1; k >= 0 && !wm; k--) wm = resolve(r.refs[k], 'writingMode');
    return typeof wm === 'string' && wm.trim().toLowerCase().startsWith('tb');
  };

  const cues = [];
  let seq = 0;
  for (const p of raws) {
    const b = parseTimeExpr(attrOf(p.attrs, 'begin'), tt.timing);
    if (!Number.isFinite(b)) continue;
    const endAttr = attrOf(p.attrs, 'end');
    let e;
    if (endAttr !== undefined) e = parseTimeExpr(endAttr, tt.timing);
    else {
      const d = parseTimeExpr(attrOf(p.attrs, 'dur'), tt.timing);
      e = Number.isFinite(d) ? b + d : NaN;
    }
    if (!Number.isFinite(e) || e <= b) continue;
    const { text, spanRegion } = extractCueText(p.root, resolve);
    if (!text) continue;
    const regionId = attrOf(p.attrs, 'region') || spanRegion || p.scopeRegion;
    seq++;
    cues.push({ id: `c${seq}`, begin: p.base + b, end: p.base + e, text, vertical: isVertical(regionId) });
  }
  cues.sort((x, y) => x.begin - y.begin);
  return { lang: normalizeLang(attrOf(tt.attrs, 'lang') || ''), cues };
}

function parseTtml(text) {
  if (typeof text !== 'string' || text === '') return { lang: '', cues: [] };
  try {
    return parseTtmlInner(text) || { lang: '', cues: [] };
  } catch (_) {
    return { lang: '', cues: [] };
  }
}

const SPEAKER_MAX_CHARS = 40;
const SPEAKERS_MAX_ITEMS = 60;
const GLOSSARY_MAX_ENTRIES = 80;
const GLOSSARY_SOURCE_MAX_CHARS = 60;
const GLOSSARY_TARGET_MAX_CHARS = 80;
const GLOSSARY_TIMEOUT_MS = 30 * 1000;
const SPEAKER_LABEL_RE = /^(?:（([^（）()]*)）|\(([^（）()]*)\))/;
const GLOSSARY_BRACKET_RE = /[（）()]/;
const LINE_BREAK_RE = /[\r\n\u2028\u2029]/;

function speakersInText(text, out) {
  const lines = text.split(/\r?\n/).map((l) => l.trim());
  for (let k = 0; k < lines.length; k++) {
    const m = SPEAKER_LABEL_RE.exec(lines[k]);
    if (!m) continue;
    const name = (m[1] !== undefined ? m[1] : m[2]).trim();
    if (!name || name.length > SPEAKER_MAX_CHARS || LINE_BREAK_RE.test(name)) continue;
    let speaking = lines[k].slice(m[0].length).trim() !== '';
    for (let j = k + 1; !speaking && j < lines.length; j++) speaking = lines[j] !== '';
    if (speaking) out.push(name);
  }
}

function extractSpeakers(cues) {
  if (!Array.isArray(cues)) return [];
  const stats = new Map();
  const found = [];
  for (const c of cues) {
    if (!c || typeof c !== 'object' || typeof c.text !== 'string') continue;
    found.length = 0;
    speakersInText(c.text, found);
    for (const name of found) {
      const st = stats.get(name);
      if (st) st.count++;
      else stats.set(name, { count: 1, first: stats.size });
    }
  }
  let list = [...stats.entries()];
  if (list.length > SPEAKERS_MAX_ITEMS) {
    const keep = new Set(list.slice()
      .sort((a, b) => b[1].count - a[1].count || a[1].first - b[1].first)
      .slice(0, SPEAKERS_MAX_ITEMS)
      .map((e) => e[0]));
    list = list.filter((e) => keep.has(e[0]));
  }
  return list.map((e) => e[0]);
}

function glossaryText(v, max, noBracket) {
  if (typeof v !== 'string') return null;
  const s = v.trim();
  if (!s || s.length > max || LINE_BREAK_RE.test(s)) return null;
  if (noBracket && GLOSSARY_BRACKET_RE.test(s)) return null;
  return s;
}

function validGlossaryEntries(entries, speakers) {
  if (!Array.isArray(entries) || !Array.isArray(speakers)) return null;
  if (entries.length === 0 || entries.length > GLOSSARY_MAX_ENTRIES || entries.length !== speakers.length) return null;
  const want = new Set(speakers);
  if (want.size !== speakers.length) return null;
  const seen = new Set();
  const out = [];
  for (const e of entries) {
    if (!e || typeof e !== 'object' || Array.isArray(e)) return null;
    const source = glossaryText(e.source, GLOSSARY_SOURCE_MAX_CHARS, false);
    const target = glossaryText(e.target, GLOSSARY_TARGET_MAX_CHARS, true);
    if (source === null || target === null || seen.has(source) || !want.has(source)) return null;
    seen.add(source);
    out.push({ source, target });
  }
  return out;
}

function glossaryHash(entries) {
  const pairs = entries.map((e) => [e.source, e.target]);
  pairs.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  return shortHash(JSON.stringify(pairs));
}

const CHUNK_MAX_CUES = 30;
const CHUNK_MAX_CHARS = 6000;
const CUE_MAX_CHARS = 2000;
const CONTEXT_MAX_CUES = 5;
const CONTEXT_MAX_CHARS = 1000;
const FIRST_LINES_MAX_CUES = 6;
const FIRST_LINES_TIMEOUT_MS = 60 * 1000;
const RETRY_DELAY_MS = 3000;
const BACKOFF_BASE_MS = Object.freeze([5000, 10000, 20000, 30000, 30000, 30000]);
const BACKOFF_JITTER = 0.2;
const NATIVE_OFF_AFTER_MS = 1000;
const TITLE_MAX_CHARS = 200;

function cueTextOf(c) {
  if (typeof c.text === 'string') return c.text;
  return c.text == null ? '' : String(c.text);
}

function buildContext(prevTexts) {
  const ctx = prevTexts.slice(-CONTEXT_MAX_CUES);
  let total = 0;
  for (const s of ctx) total += s.length;
  while (ctx.length && total > CONTEXT_MAX_CHARS) total -= ctx.shift().length;
  return ctx.map((text) => ({ text }));
}

function chunkCues(cues) {
  const list = Array.isArray(cues) ? cues : [];
  const chunks = [];
  const skipped = [];
  const prevTexts = [];
  let cur = null;
  let curChars = 0;
  const flush = () => {
    if (!cur) return;
    if (cur.begin === Infinity) { cur.begin = 0; cur.end = 0; }
    chunks.push(cur);
    cur = null;
  };
  for (const c of list) {
    if (!c || typeof c !== 'object') continue;
    const text = cueTextOf(c);
    if (text.length > CUE_MAX_CHARS) { skipped.push(c.id); continue; }
    if (cur && (cur.cues.length >= CHUNK_MAX_CUES || curChars + text.length > CHUNK_MAX_CHARS)) flush();
    if (!cur) {
      cur = { index: chunks.length, cues: [], cueIds: [], begin: Infinity, end: -Infinity, context: buildContext(prevTexts) };
      curChars = 0;
    }
    cur.cues.push({ id: c.id, text });
    cur.cueIds.push(c.id);
    curChars += text.length;
    if (Number.isFinite(c.begin) && c.begin < cur.begin) cur.begin = c.begin;
    if (Number.isFinite(c.end) && c.end > cur.end) cur.end = c.end;
    prevTexts.push(text);
    if (prevTexts.length > CONTEXT_MAX_CUES) prevTexts.shift();
  }
  flush();
  return { chunks, skipped };
}

function chunkIndexAt(chunks, tMs) {
  if (!Array.isArray(chunks) || chunks.length === 0) return -1;
  const t = Number(tMs);
  if (!Number.isFinite(t)) return 0;
  for (let i = 0; i < chunks.length; i++) {
    if (chunks[i] && t < chunks[i].end) return i;
  }
  return chunks.length - 1;
}

function buildFirstLinesChunk(cues, chunk, tMs, maxCues) {
  const limit = Number.isInteger(maxCues) && maxCues > 0 ? maxCues : FIRST_LINES_MAX_CUES;
  if (!chunk || !Array.isArray(chunk.cues) || chunk.cues.length <= limit) return null;
  const t = Number(tMs);
  let startIdx = 0;
  if (Number.isFinite(t)) {
    const endOf = new Map();
    for (const c of Array.isArray(cues) ? cues : []) {
      if (c && typeof c === 'object' && !endOf.has(c.id)) endOf.set(c.id, c.end);
    }
    startIdx = chunk.cues.findIndex((c) => !(Number(endOf.get(c.id)) <= t));
    if (startIdx === -1) return null;
  }
  const slice = chunk.cues.slice(startIdx, startIdx + limit);
  if (slice.length === 0) return null;
  const prev = (Array.isArray(chunk.context) ? chunk.context : []).map((c) => c.text)
    .concat(chunk.cues.slice(0, startIdx).map((c) => c.text));
  return { index: chunk.index, startOffset: startIdx, cues: slice, context: buildContext(prev) };
}

function clampIndex(i, n) {
  if (n <= 0) return 0;
  let c = Math.floor(Number(i));
  if (!Number.isFinite(c)) c = 0;
  return Math.min(Math.max(c, 0), n - 1);
}

function planOrder(chunkCount, currentChunk) {
  const n0 = Math.floor(Number(chunkCount));
  const n = Number.isFinite(n0) && n0 > 0 ? n0 : 0;
  if (n === 0) return [];
  const c = clampIndex(currentChunk, n);
  const out = [];
  for (let i = c; i < n; i++) out.push(i);
  for (let i = 0; i < c; i++) out.push(i);
  return out;
}

function errorParts(err) {
  const e = err && typeof err === 'object' ? err : {};
  return {
    kind: typeof e.kind === 'string' ? e.kind : '',
    status: Number.isFinite(Number(e.status)) ? Number(e.status) : 0,
    code: typeof e.code === 'string' ? e.code : '',
  };
}

const STOP_REASON_BY_CODE = Object.freeze({
  SCRIPT_TOO_OLD: 'scriptOld',
  ISOLATION_CHECK_FAILED: 'isolation',
  SPAWN_ERROR: 'isolation',
  CLAUDE_NOT_LOGGED_IN: 'claudeLogin',
  CLAUDE_NOT_FOUND: 'claudeMissing',
  SHUTTING_DOWN: 'shutdown',
  PLAMO_MISSING: 'plamo',
  PLAMO_LOAD_FAILED: 'plamo',
  PLAMO_CRASHED: 'plamo',
  GOOGLE_UNAVAILABLE: 'google',
  GOOGLE_BAD_RESPONSE: 'google',
  AI_NOT_FOUND: 'aiNotFound',
  AI_NOT_LOGGED_IN: 'aiNotLoggedIn',
  AI_MODEL_UNAVAILABLE: 'aiModel',
  AI_QUOTA: 'aiQuota',
  AI_RATE_LIMITED: 'aiRateLimited',
  AI_NOT_ACCEPTED: 'aiNotAccepted',
  AI_DISABLED: 'aiDisabled',
});
// GPT／Gemini（plans/yakuru-other-ai.md「使用者看到的」）：停止原因就是提示鍵；限流與額度也停下，不自動重送
const AI_STOP_REASONS = Object.freeze(['aiNotFound', 'aiNotLoggedIn', 'aiModel', 'aiQuota', 'aiRateLimited', 'aiNotAccepted', 'aiDisabled']);
// 換掉這個用途的模型就會消失的停止原因：換了模型要解除停止（plans/yakuru-settings-live-apply.md）；連不上、通行碼、版本太舊不算
const MODEL_STOP_REASONS = Object.freeze([...AI_STOP_REASONS, 'claudeLogin', 'claudeMissing', 'isolation', 'plamo', 'google']);
const PLAMO_UNAVAILABLE_CODES = Object.freeze(['PLAMO_MISSING', 'PLAMO_LOAD_FAILED', 'PLAMO_CRASHED', 'PLAMO_NOT_READY']);
// 反白、輸入框、寫作輔助選了 Google 翻譯（plans/yakuru-google-all-tasks.md）：錯誤碼 → 提示鍵；其他回 null
function googleIssueKey(code) {
  if (code === 'GOOGLE_UNAVAILABLE' || code === 'GOOGLE_BAD_RESPONSE') return 'googleUnavailable';
  if (code === 'GOOGLE_RATE_LIMITED') return 'googleRateLimited';
  return null;
}

// Claude Code 沒登入／沒裝（plans/yakuru-claude-onboarding.md）：錯誤碼或停止原因 → 提示鍵；其他回 null
function claudeIssueKey(codeOrReason) {
  if (codeOrReason === 'CLAUDE_NOT_LOGGED_IN' || codeOrReason === 'claudeLogin') return 'claudeNotLoggedIn';
  if (codeOrReason === 'CLAUDE_NOT_FOUND' || codeOrReason === 'claudeMissing') return 'claudeMissing';
  return null;
}

function aiIssueKey(code) {
  if (code === 'AI_FAILED') return 'aiFailed';
  const key = Object.prototype.hasOwnProperty.call(STOP_REASON_BY_CODE, code) ? STOP_REASON_BY_CODE[code] : '';
  return AI_STOP_REASONS.indexOf(key) !== -1 ? key : null;
}

function aiOfModel(model) {
  const m = /^(gpt|gemini)-/.exec(typeof model === 'string' ? model : '');
  return m ? m[1] : '';
}

function taskModelOf(settings, task) {
  const m = isObj(settings) && isObj(settings.models) ? settings.models[task] : '';
  return typeof m === 'string' && /^[a-z0-9-]{1,32}$/.test(m) ? m : '';
}

function fallbackEngineOf(v) {
  const f = isObj(v) ? v.fallback : null;
  return f === 'google' || f === 'plamo' ? f : '';
}

// model＝這個功能設定的模型：GPT／Gemini 換成它的名字，空字串（拿不到）就不指名（plans/yakuru-other-ai.md）
function fallbackNoteKey(engine, model) {
  const key = engine === 'google' ? 'fallbackGoogle' : engine === 'plamo' ? 'fallbackPlamo' : null;
  if (!key || model === undefined) return key;
  if (model === '' || model === null) return `${key}Ai`;
  return key + ({ gpt: 'Gpt', gemini: 'Gemini' }[aiOfModel(model)] || '');
}

function stopReasonOf(err) {
  const { kind, status, code } = errorParts(err);
  if (kind === 'timeout' || kind === 'abort') return null;
  if (kind === 'network') return 'unreachable';
  if (status === 401 || status === 403) return 'auth';
  return Object.prototype.hasOwnProperty.call(STOP_REASON_BY_CODE, code) ? STOP_REASON_BY_CODE[code] : null;
}

function classifyError(err) {
  const { kind, status, code } = errorParts(err);
  if (kind === 'timeout' || kind === 'abort') return 'fail';
  if (stopReasonOf(err)) return 'stop';
  if (code === 'QUEUE_FULL' || code === 'GOOGLE_RATE_LIMITED') return 'backoff';
  if (status === 504 || code === 'TIMEOUT') return 'retry';
  return 'fail';
}

function backoffDelay(attempt, random) {
  const a = Math.floor(Number(attempt));
  if (!(a >= 1) || a > BACKOFF_BASE_MS.length) return null;
  let r = typeof random === 'function' ? Number(random()) : 0;
  if (!Number.isFinite(r)) r = 0;
  r = Math.min(Math.max(r, 0), 1);
  return Math.round(BACKOFF_BASE_MS[a - 1] * (1 + BACKOFF_JITTER * r));
}

function matchTranslated(chunk, res) {
  const sent = chunk && Array.isArray(chunk.cues) ? chunk.cues : [];
  if (!res || !Array.isArray(res.cues) || res.cues.length !== sent.length) return null;
  const out = [];
  for (let k = 0; k < sent.length; k++) {
    const r = res.cues[k];
    if (!r || typeof r !== 'object' || String(r.id) !== String(sent[k].id) || typeof r.text !== 'string') return null;
    out.push({ id: sent[k].id, text: r.text });
  }
  return out;
}

function createScheduler(deps) {
  const d = deps || {};
  const send = d.send;
  const setTimer = d.setTimer;
  const clearTimer = d.clearTimer;
  const random = typeof d.random === 'function' ? d.random : () => 0;
  const maxInFlight = Number.isInteger(d.maxInFlight) && d.maxInFlight > 0 ? d.maxInFlight : 2;

  let gen = 0;
  let started = false;
  let halted = false;
  let stopReason = null;
  let chunks = [];
  let info = [];
  let queue = [];
  let current = 0;
  let inFlight = 0;
  let sendSeq = 0;
  let urgentIndex = -1;

  function report(e) {
    if (typeof d.onError !== 'function') return;
    try { d.onError(e); } catch (_) { }
  }
  function call(fn, a, b) {
    if (typeof fn !== 'function') return;
    try { fn(a, b); } catch (e) { report(e); }
  }

  function status() {
    let done = 0;
    let failed = 0;
    let active = 0;
    for (const x of info) {
      if (x.status === 'done') done++;
      else if (x.status === 'failed') failed++;
      else active++;
    }
    let state;
    if (!started) state = 'idle';
    else if (halted) state = 'stopped';
    else if (active > 0) state = 'translating';
    else if (failed > 0) state = 'partial';
    else state = 'done';
    return { state, done, failed, total: info.length, stopReason: halted ? stopReason : null };
  }
  function emit() { call(d.onStatus, status()); }

  function cancelAll() {
    for (const x of info) {
      if (x.wait) {
        const h = x.wait.handle;
        x.wait = null;
        try { clearTimer(h); } catch (e) { report(e); }
      }
      if (x.req) {
        const r = x.req;
        x.req = null;
        try { if (typeof r.abort === 'function') r.abort(); } catch (e) { report(e); }
      }
      if (x.status === 'inflight' || x.status === 'waiting') x.status = 'pending';
    }
    inFlight = 0;
    queue = [];
    urgentIndex = -1;
  }

  function requeue() {
    queue = planOrder(chunks.length, current).filter((i) => info[i].status === 'pending');
  }

  function pump() {
    while (!halted && inFlight < maxInFlight && queue.length) {
      const i = queue.shift();
      if (info[i] && info[i].status === 'pending') dispatch(i);
    }
  }

  function dispatch(i) {
    const x = info[i];
    const myGen = gen;
    let handle = null;
    const urgent = i === urgentIndex;
    if (urgent) urgentIndex = -1;
    try { handle = send(chunks[i], { urgent }); } catch (e) { report(e); }
    if (myGen !== gen) return;
    if (!handle || !handle.promise || typeof handle.promise.then !== 'function') {
      x.status = 'failed';
      call(d.onChunk, i, { ok: false, reason: 'send-error' });
      return;
    }
    const req = { abort: handle.abort, promote: handle.promote, seq: ++sendSeq };
    x.status = 'inflight';
    x.req = req;
    inFlight++;
    handle.promise.then(
      (res) => settle(i, myGen, req, true, res),
      (err) => settle(i, myGen, req, false, err),
    );
  }

  function reasonOf(err) {
    const { kind, status: st, code } = errorParts(err);
    if (code) return code;
    if (kind === 'http' || (!kind && st)) return `http-${st}`;
    return kind || 'error';
  }

  function fail(i, reason) {
    info[i].status = 'failed';
    call(d.onChunk, i, { ok: false, reason });
  }

  function halt(reason) {
    gen++;
    halted = true;
    stopReason = reason;
    cancelAll();
    emit();
  }

  function wait(i, ms) {
    const x = info[i];
    const myGen = gen;
    const w = { handle: null };
    x.status = 'waiting';
    x.wait = w;
    w.handle = setTimer(() => {
      if (myGen !== gen || halted || x.wait !== w) return;
      x.wait = null;
      x.status = 'pending';
      queue.unshift(i);
      pump();
      emit();
    }, ms);
  }

  function handleError(i, err) {
    const x = info[i];
    const cls = classifyError(err);
    if (cls === 'stop') { halt(stopReasonOf(err)); return; }
    if (cls === 'backoff') {
      x.backoffs++;
      const ms = backoffDelay(x.backoffs, random);
      if (ms === null) fail(i, reasonOf(err));
      else wait(i, ms);
      return;
    }
    if (cls === 'retry' && !x.retryUsed) {
      x.retryUsed = true;
      wait(i, RETRY_DELAY_MS);
      return;
    }
    fail(i, reasonOf(err));
  }

  function settle(i, myGen, req, ok, payload) {
    if (myGen !== gen || halted) return;
    const x = info[i];
    if (!x || x.req !== req) return;
    x.req = null;
    inFlight--;
    if (ok) {
      const cues = matchTranslated(chunks[i], payload);
      if (cues) {
        x.status = 'done';
        call(d.onChunk, i, { ok: true, cues, cached: !!(payload && payload.cached) });
      } else {
        handleError(i, { kind: 'http', status: 200, code: 'SCHEMA_MISMATCH' });
      }
    } else {
      handleError(i, payload);
    }
    if (myGen !== gen || halted) return;
    pump();
    emit();
  }

  function newInfo() {
    return { status: 'pending', retryUsed: false, backoffs: 0, req: null, wait: null };
  }

  function start(list, currentChunk, opts) {
    gen++;
    cancelAll();
    chunks = Array.isArray(list) ? list.slice() : [];
    info = chunks.map(newInfo);
    const done = opts && opts.done;
    if (done && typeof done[Symbol.iterator] === 'function') {
      for (const i of done) if (info[i]) info[i].status = 'done';
    }
    started = true;
    halted = false;
    stopReason = null;
    current = clampIndex(currentChunk, chunks.length);
    requeue();
    const myGen = gen;
    pump();
    if (myGen === gen) emit();
  }

  function seek(currentChunk) {
    if (!started || halted || chunks.length === 0) return;
    const myGen = gen;
    current = clampIndex(currentChunk, chunks.length);
    const target = info[current];
    const st = target && target.status;
    if (st === 'pending' || st === 'inflight') {
      const before = st === 'inflight' && target.req ? target.req.seq : Infinity;
      const olds = [];
      info.forEach((x, i) => {
        if (i === current || x.status !== 'inflight') return;
        if (x.req && !(x.req.seq < before)) return;
        if (x.req) olds.push(x.req);
        x.req = null;
        x.status = 'pending';
        inFlight--;
      });
      for (const r of olds) {
        try { if (typeof r.abort === 'function') r.abort(); } catch (e) { report(e); }
      }
      if (myGen !== gen || halted) return;
      const tr = st === 'inflight' ? target.req : null;
      if (tr && typeof tr.promote === 'function') {
        try { tr.promote(); } catch (e) { report(e); }
        if (myGen !== gen || halted) return;
      }
    }
    urgentIndex = current;
    requeue();
    pump();
    urgentIndex = -1;
  }

  function retryFailed(currentChunk) {
    if (!started) return 0;
    let n = 0;
    for (const x of info) {
      if (x.status === 'failed') { x.status = 'pending'; n++; }
      if (x.status === 'pending') { x.retryUsed = false; x.backoffs = 0; }
    }
    if (halted) {
      gen++;
      halted = false;
      stopReason = null;
    } else if (n === 0) {
      return 0;
    }
    if (currentChunk !== undefined) current = clampIndex(currentChunk, chunks.length);
    requeue();
    const myGen = gen;
    pump();
    if (myGen === gen) emit();
    return n;
  }

  function stop() {
    gen++;
    if (started && !halted) stopReason = null;
    halted = true;
    cancelAll();
  }

  function getState() {
    const s = status();
    s.generation = gen;
    s.chunks = info.map((x) => x.status);
    s.inFlight = [];
    s.waiting = [];
    info.forEach((x, i) => {
      if (x.status === 'inflight') s.inFlight.push(i);
      else if (x.status === 'waiting') s.waiting.push(i);
    });
    s.queued = queue.slice();
    return s;
  }

  return { start, seek, retryFailed, stop, getState };
}

const TICKET_SUBMIT_PATH = '/translate/subtitles/submit';
const TICKET_POLL_PATH = '/translate/subtitles/poll';
const TICKET_SUBMIT_TIMEOUT_MS = 10 * 1000;
const TICKET_POLL_EXTRA_MS = 8 * 1000;
const TICKET_POLL_WAIT_MS = 1000;
const TICKET_POLL_WAIT_MIN_MS = 200;
const TICKET_POLL_WAIT_MAX_MS = 3000;
const TICKET_LIST_MAX = 16;
const TICKET_SUBMITS_PER_POLL = 2;
const TICKET_POLL_TIMEOUTS_MAX = 2;
const TICKET_ID_RE = /^[0-9a-f]{24}$/;

function clampPollWait(v) {
  if (typeof v !== 'number' || !Number.isFinite(v)) return TICKET_POLL_WAIT_MS;
  return Math.round(Math.min(Math.max(v, TICKET_POLL_WAIT_MIN_MS), TICKET_POLL_WAIT_MAX_MS));
}

function ticketPathOr(v, def) {
  return typeof v === 'string' && /^\/[^\s?#]*$/.test(v) ? v : def;
}

const TICKET_ATTEMPT_STRIDE = 1000;

function isValidPartial(p) {
  return isObj(p) && Number.isInteger(p.attempt) && p.attempt >= 1 && Number.isInteger(p.version) && p.version >= 1 &&
    Array.isArray(p.items) && p.items.every((it) => isObj(it) && typeof it.id === 'string' && typeof it.text === 'string');
}

function createTicketTransport(deps) {
  const d = deps || {};
  const flushDrops = d.flushDrops === true;
  const request = d.request;
  const setTimer = d.setTimer;
  const clearTimer = d.clearTimer;
  const now = typeof d.now === 'function' ? d.now : () => 0;
  const validResult = typeof d.validResult === 'function' ? d.validResult : Array.isArray;
  const deadlineMs = Number.isFinite(d.deadlineMs) && d.deadlineMs > 0 ? d.deadlineMs : TRANSLATE_TIMEOUT_MS;
  const submitPath = ticketPathOr(d.submitPath, TICKET_SUBMIT_PATH);
  const pollPath = ticketPathOr(d.pollPath, TICKET_POLL_PATH);
  const resultField = typeof d.resultField === 'string' && /^[A-Za-z][A-Za-z0-9_]*$/.test(d.resultField) ? d.resultField : 'cues';
  const resultOf = (arr, cached, from) => {
    const o = { [resultField]: arr, cached };
    if (isObj(from) && from.noInline === true) o.noInline = true;
    const fb = fallbackEngineOf(from);
    if (fb) o.fallback = fb;
    const en = engineNameOf(from);
    if (en) o.engine = en;
    return o;
  };
  let pollWaitMs = clampPollWait(d.pollWaitMs === undefined ? TICKET_POLL_WAIT_MS : d.pollWaitMs);

  let gen = 0;
  let supportedState = null;
  const active = new Set();
  let queue = [];
  const held = new Map();
  let dropList = [];
  let urgentList = [];
  let busy = null;
  let submitsSincePoll = 0;
  let pollTimeouts = 0;

  function diag(data) {
    if (typeof d.onDiag !== 'function') return;
    try { d.onDiag('ticket', data); } catch (_) { }
  }

  function addUnique(list, id) { if (list.indexOf(id) === -1) list.push(id); }
  function without(list, ids) { return list.filter((x) => ids.indexOf(x) === -1); }

  function enqueue(job, front) {
    const firstNormal = queue.findIndex((j) => !j.urgent);
    const normalAt = firstNormal === -1 ? queue.length : firstNormal;
    let k;
    if (job.urgent) k = front ? 0 : normalAt;
    else k = front ? normalAt : queue.length;
    queue.splice(k, 0, job);
  }

  function finish(job, ok, value) {
    if (job.settled) return;
    job.settled = true;
    active.delete(job);
    if (job.timer !== null) {
      const t = job.timer;
      job.timer = null;
      try { clearTimer(t); } catch (_) { }
    }
    const qi = queue.indexOf(job);
    if (qi !== -1) queue.splice(qi, 1);
    if (job.ticket !== null && held.get(job.ticket) === job) held.delete(job.ticket);
    if (ok) job.resolve(value);
    else job.reject(value);
  }

  function abandon(job, err) {
    if (job.settled) return;
    if (job.state === 'held') addUnique(dropList, job.ticket);
    finish(job, false, err);
  }

  function promoteJob(job) {
    if (job.settled) return;
    if (job.state === 'queued') {
      if (job.urgent) return;
      queue.splice(queue.indexOf(job), 1);
      job.urgent = true;
      enqueue(job, false);
    } else if (job.state === 'submitting') {
      job.promoteLate = true;
    } else if (job.state === 'held') {
      addUnique(urgentList, job.ticket);
    }
  }

  function errorOf(r) {
    if (r.failure) return { kind: String(r.failure) };
    const e = { kind: 'http', status: Number(r.status) || 0, code: errorCodeOf(r.json) || '' };
    if (r.keyHash !== undefined) e.keyHash = r.keyHash;
    return e;
  }

  function failHeld(err) {
    for (const job of [...active]) if (job.state === 'held') finish(job, false, err);
  }

  function markUnsupported() {
    supportedState = false;
    queue = [];
    held.clear();
    dropList = [];
    urgentList = [];
    for (const job of [...active]) finish(job, false, { kind: 'unsupported' });
  }

  function dispatch(op, path, body, timeoutMs, onReply) {
    const t0 = now();
    const req = { gen, done: false, handle: null };
    busy = req;
    const cb = (raw) => {
      if (req.done) return;
      req.done = true;
      if (req.gen !== gen) return;
      if (busy === req) busy = null;
      const r = raw && typeof raw === 'object' ? raw : { status: 0, failure: 'network' };
      onReply(r);
      diag({ op, status: Number(r.status) || 0, held: held.size, ms: Math.round(now() - t0) });
      pump();
    };
    try {
      req.handle = request(path, body, timeoutMs, cb);
    } catch (_) {
      cb({ status: 0, failure: 'network' });
    }
  }

  function sendSubmit(job) {
    job.state = 'submitting';
    submitsSincePoll++;
    const drop = dropList.slice(0, TICKET_LIST_MAX);
    const body = Object.assign({}, job.body);
    if (job.urgent) body.urgent = true;
    if (drop.length) body.drop = drop;
    dispatch('submit', submitPath, body, TICKET_SUBMIT_TIMEOUT_MS, (r) => {
      if (!r.failure && r.status === 404) { markUnsupported(); return; }
      const json = !r.failure && isObj(r.json) ? r.json : null;
      if (json && (r.status === 200 || r.status === 202)) dropList = without(dropList, drop);
      if (json && r.status === 202 && json.status === 'pending' && typeof json.ticket === 'string' && TICKET_ID_RE.test(json.ticket)) {
        supportedState = true;
        pollWaitMs = clampPollWait(json.pollWaitMs);
        if (job.settled) { addUnique(dropList, json.ticket); return; }
        job.state = 'held';
        job.ticket = json.ticket;
        held.set(json.ticket, job);
        if (job.promoteLate) addUnique(urgentList, json.ticket);
        if (job.onPending && !job.pendingNotified) {
          job.pendingNotified = true;
          try { job.onPending(); } catch (_) { }
        }
        return;
      }
      if (json && r.status === 200 && json.status === 'done' && validResult(json[resultField])) {
        supportedState = true;
        finish(job, true, resultOf(json[resultField], r.xCache === 'HIT', json));
        return;
      }
      finish(job, false, errorOf(r));
    });
  }

  function sendPoll(waitMs) {
    urgentList = urgentList.filter((id) => held.has(id));
    const tickets = [...held.keys()].slice(0, TICKET_LIST_MAX);
    const drop = dropList.slice(0, TICKET_LIST_MAX);
    const urgent = urgentList.slice(0, TICKET_LIST_MAX);
    submitsSincePoll = 0;
    const body = { tickets, waitMs };
    if (drop.length) body.drop = drop;
    if (urgent.length) body.urgent = urgent;
    let seen = null;
    for (const id of tickets) {
      const job = held.get(id);
      if (job && job.onProgress) { if (!seen) seen = {}; seen[id] = job.seenV; }
    }
    if (seen) body.seen = seen;
    dispatch('poll', pollPath, body, waitMs + TICKET_POLL_EXTRA_MS, (r) => {
      if (r.failure) {
        if (r.failure === 'timeout' && ++pollTimeouts < TICKET_POLL_TIMEOUTS_MAX) return;
        pollTimeouts = 0;
        failHeld({ kind: 'network' });
        return;
      }
      if (r.status === 404) { markUnsupported(); return; }
      pollTimeouts = 0;
      const results = r.status === 200 && isObj(r.json) && Array.isArray(r.json.results) ? r.json.results : null;
      if (!results) { failHeld(errorOf(r)); return; }
      supportedState = true;
      dropList = without(dropList, drop);
      urgentList = without(urgentList, urgent);
      for (const x of results) {
        if (!isObj(x) || typeof x.ticket !== 'string') continue;
        const job = held.get(x.ticket);
        if (!job) continue;
        if (x.status === 'done') {
          if (validResult(x[resultField])) finish(job, true, resultOf(x[resultField], x.cached === true, x));
          else finish(job, false, { kind: 'http', status: 200, code: '' });
        } else if (x.status === 'error') {
          const code = isObj(x.error) && typeof x.error.code === 'string' ? x.error.code : '';
          finish(job, false, { kind: 'http', status: Number(x.httpStatus) || 0, code });
        } else if (x.status === 'unknown') {
          held.delete(x.ticket);
          if (job.reissued) {
            finish(job, false, { kind: 'http', status: 410, code: 'TICKET_UNKNOWN' });
          } else {
            job.reissued = true;
            job.ticket = null;
            job.seenV = 0;
            if (job.onProgress) {
              job.attemptBase += TICKET_ATTEMPT_STRIDE;
              try { job.onProgress({ attempt: job.attemptBase, version: 0, items: [] }); } catch (_) { }
            }
            job.state = 'queued';
            enqueue(job, true);
          }
        }
        else if (x.status === 'pending' && job.onProgress && isValidPartial(x.partial) && x.partial.version > job.seenV) {
          job.seenV = x.partial.version;
          const p = { attempt: job.attemptBase + x.partial.attempt, version: x.partial.version, items: x.partial.items };
          try { job.onProgress(p); } catch (_) { }
        }
      }
    });
  }

  function pump() {
    if (busy) return;
    const haveTickets = held.size > 0;
    if (queue.length && !(haveTickets && submitsSincePoll >= TICKET_SUBMITS_PER_POLL)) {
      sendSubmit(queue.shift());
      return;
    }
    if (haveTickets) sendPoll(queue.length ? 0 : pollWaitMs);
    else if (flushDrops && dropList.length) {
      const drop = dropList.slice(0, TICKET_LIST_MAX);
      dropList = without(dropList, drop);
      dispatch('poll', pollPath, { tickets: drop, waitMs: 0, drop }, TICKET_POLL_EXTRA_MS, () => {});
    }
  }

  function send(body, opts) {
    const job = {
      body, urgent: !!(opts && opts.urgent), state: 'queued', ticket: null, reissued: false,
      promoteLate: false, settled: false, timer: null, resolve: null, reject: null,
      onProgress: opts && typeof opts.onProgress === 'function' ? opts.onProgress : null, seenV: 0, attemptBase: 0,
      onPending: opts && typeof opts.onPending === 'function' ? opts.onPending : null, pendingNotified: false,
    };
    const promise = new Promise((resolve, reject) => { job.resolve = resolve; job.reject = reject; });
    const myGen = gen;
    const handle = {
      promise,
      abort: () => { if (myGen === gen) { abandon(job, { kind: 'abort' }); if (flushDrops) pump(); } },
      promote: () => { if (myGen === gen) promoteJob(job); },
    };
    if (supportedState === false) {
      job.settled = true;
      job.reject({ kind: 'unsupported' });
      return handle;
    }
    active.add(job);
    const ms = opts && Number.isFinite(opts.deadlineMs) && opts.deadlineMs > 0 ? opts.deadlineMs : deadlineMs;
    job.timer = setTimer(() => {
      job.timer = null;
      if (myGen !== gen) return;
      abandon(job, { kind: 'timeout' });
      if (flushDrops) pump();
    }, ms);
    enqueue(job, false);
    pump();
    return handle;
  }

  function reset() {
    gen++;
    const b = busy;
    busy = null;
    for (const job of active) {
      if (job.timer !== null) {
        const t = job.timer;
        job.timer = null;
        try { clearTimer(t); } catch (_) { }
      }
    }
    active.clear();
    queue = [];
    if (flushDrops) for (const id of held.keys()) addUnique(dropList, id);
    else dropList = [];
    held.clear();
    urgentList = [];
    submitsSincePoll = 0;
    pollTimeouts = 0;
    if (b && b.handle && typeof b.handle.abort === 'function') {
      try { b.handle.abort(); } catch (_) { }
    }
    if (flushDrops) pump();
  }

  return { send, supported: () => supportedState, reset };
}

function buildCueIndex(cues) {
  const list = [];
  (Array.isArray(cues) ? cues : []).forEach((c, pos) => {
    if (c && Number.isFinite(c.begin) && Number.isFinite(c.end)) list.push({ c, pos });
  });
  list.sort((a, b) => a.c.begin - b.c.begin || a.pos - b.pos);
  const sorted = list.map((x) => x.c);
  const pos = list.map((x) => x.pos);
  const maxEnd = new Array(sorted.length);
  let m = -Infinity;
  for (let i = 0; i < sorted.length; i++) {
    if (sorted[i].end > m) m = sorted[i].end;
    maxEnd[i] = m;
  }
  return { cues: sorted, pos, maxEnd };
}

function activeCues(index, tMs) {
  if (!index || !Array.isArray(index.cues) || index.cues.length === 0) return [];
  const t = Number(tMs);
  if (!Number.isFinite(t)) return [];
  const { cues, maxEnd, pos } = index;
  let lo = 0;
  let hi = cues.length - 1;
  let j = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (cues[mid].begin <= t) { j = mid; lo = mid + 1; } else hi = mid - 1;
  }
  const hits = [];
  for (let k = j; k >= 0 && maxEnd[k] > t; k--) {
    if (cues[k].begin <= t && t < cues[k].end) hits.push(k);
  }
  hits.sort((a, b) => pos[a] - pos[b]);
  return hits.map((k) => cues[k]);
}

function hasTranslation(translations, id) {
  if (!translations || typeof translations !== 'object') return false;
  if (typeof translations.get === 'function' && typeof translations.has === 'function') {
    return typeof translations.get(id) === 'string';
  }
  return Object.prototype.hasOwnProperty.call(translations, id) && typeof translations[id] === 'string';
}

function renderKey(active, translations, settingsVersion) {
  const list = Array.isArray(active) ? active : [];
  return JSON.stringify([
    settingsVersion === undefined ? null : settingsVersion,
    list.map((c) => [c && c.id, hasTranslation(translations, c && c.id) ? 1 : 0]),
  ]);
}

function trackKey(url, text) {
  const s = typeof text === 'string' ? text : (text == null ? '' : String(text));
  let base = '';
  try { base = stripQuery(url == null ? '' : String(url)); } catch (_) { base = ''; }
  return `${base}|${s.length}|${shortHash(s)}`;
}

function pickTitle(src) {
  const o = src && typeof src === 'object' ? src : {};
  for (const v of [o.h1, o.playerTitle]) {
    if (typeof v !== 'string') continue;
    let s = v.replace(/\s+/g, ' ').trim();
    if (!s) continue;
    if (s.length > TITLE_MAX_CHARS) {
      let cut = TITLE_MAX_CHARS;
      const c = s.charCodeAt(cut - 1);
      if (c >= 0xd800 && c <= 0xdbff) cut--;
      s = s.slice(0, cut).trim();
    }
    return s;
  }
  return '';
}

function nativeCaptionsNext(prev, obs) {
  const o = obs && typeof obs === 'object' ? obs : {};
  if (o.nativePresent) return 'on';
  if (o.pausedOff) return 'off';
  if (o.playing && typeof o.cueActiveMs === 'number' && o.cueActiveMs > NATIVE_OFF_AFTER_MS) return 'off';
  return prev === 'off' ? 'off' : 'on';
}

function nativeMissingStep(prev, o) {
  const p = o && typeof o === 'object' ? o : {};
  const q = prev && typeof prev === 'object' ? prev : {};
  const t = Number(p.tMs);
  if (!Number.isFinite(t) || !Array.isArray(p.active)) return { accMs: 0, atMs: null, seenAtMs: null, activeMs: null, pausedOff: false };
  let begin = Infinity;
  for (const c of p.active) {
    if (c && Number.isFinite(c.begin) && c.begin < begin) begin = c.begin;
  }
  const hasCue = begin !== Infinity;
  const seenAtMs = Number.isFinite(q.seenAtMs) ? q.seenAtMs : null;
  if (p.nativePresent) {
    return { accMs: 0, atMs: t, seenAtMs: !p.seeking && hasCue && !p.staleNode ? t : seenAtMs, activeMs: null, pausedOff: false };
  }
  const pausedOff = !!p.paused && !p.seeking && seenAtMs === t;
  const back = Number.isFinite(q.atMs) && q.atMs > t;
  let acc = !back && Number.isFinite(q.accMs) ? q.accMs : 0;
  if (!hasCue) return { accMs: acc, atMs: t, seenAtMs, activeMs: null, pausedOff };
  let from = begin;
  if (!back && Number.isFinite(q.atMs) && q.atMs > from) from = q.atMs;
  const a = p.anchorMs;
  if (Number.isFinite(a) && a <= t && a > from) from = a;
  if (from > t) from = t;
  acc += t - from;
  return { accMs: acc, atMs: t, seenAtMs, activeMs: acc, pausedOff };
}

// ---- 自動對齊、手動微調、狀態標籤（plans/imt-lite-subtitle-sync.md 步驟 1–4、修訂 1–8）----
const ALIGN_CONFIRM_N = 3;
const ALIGN_AGREE_MS = 1200;
const ALIGN_BIG_MS = 1000;
const ALIGN_REFINE_MS = 250;
const ALIGN_WINDOW = 8;
const ALIGN_MAX_CANDIDATES = 64;
const ALIGN_MAX_ABS_MS = 4 * 3600 * 1000;
const ALIGN_PENDING_MS = 20000;
const AD_PROVISIONAL_MAX_MS = 10 * 60 * 1000;
const MANUAL_STEP_MS = 500;
const MANUAL_MAX_MS = 10000;
const OFFSET_STORE_KEY = 'subOffsets';
const OFFSET_STORE_MAX = 200;
const SKIP_NOTICE_MS = 5000;
const ENGINE_HINT_MS = 5000;
const OFFSET_HINT_MS = 2000;

function normCaptionText(s) {
  return typeof s === 'string' ? s.replace(/\s+/g, '') : '';
}

function buildTextLookup(index) {
  const map = new Map();
  const cues = index && Array.isArray(index.cues) ? index.cues : [];
  cues.forEach((c, i) => {
    const k = normCaptionText(cueTextOf(c));
    if (!k) return;
    const a = map.get(k);
    if (a) a.push(i);
    else map.set(k, [i]);
  });
  return map;
}

function alignCandidates(lookup, index, text, rawMs, expectOff) {
  const k = normCaptionText(text);
  const list = k && lookup && typeof lookup.get === 'function' ? lookup.get(k) : null;
  const t = Number(rawMs);
  if (!list || !Number.isFinite(t) || !index || !Array.isArray(index.cues)) return [];
  const e = Number.isFinite(expectOff) ? expectOff : 0;
  const out = [];
  for (const i of list) {
    const off = Math.round(t - index.cues[i].begin);
    if (Math.abs(off) <= ALIGN_MAX_ABS_MS) out.push({ idx: i, off });
  }
  if (out.length > ALIGN_MAX_CANDIDATES) {
    out.sort((a, b) => Math.abs(a.off - e) - Math.abs(b.off - e) || a.idx - b.idx);
    out.length = ALIGN_MAX_CANDIDATES;
  }
  return out;
}

function alignConfirm(samples, cur) {
  if (!Array.isArray(samples) || samples.length < ALIGN_CONFIRM_N) return null;
  const [a, b, c] = samples.slice(-ALIGN_CONFIRM_N).map((s) => (s && Array.isArray(s.cands) ? s.cands : []));
  const hasCur = Number.isFinite(cur);
  let best = null;
  let near = null;
  let min = Infinity;
  let max = -Infinity;
  for (const z of c) {
    for (const y of b) {
      if (!(y.idx < z.idx) || Math.abs(y.off - z.off) > ALIGN_AGREE_MS) continue;
      for (const x of a) {
        if (!(x.idx < y.idx)) continue;
        const lo = Math.min(x.off, y.off, z.off);
        const spread = Math.max(x.off, y.off, z.off) - lo;
        if (spread > ALIGN_AGREE_MS) continue;
        if (lo < min) min = lo;
        if (lo > max) max = lo;
        if (!best || spread < best.spread) best = { off: lo, spread };
        if (hasCur && Math.abs(lo - cur) <= ALIGN_BIG_MS && (!near || Math.abs(lo - cur) < Math.abs(near.off - cur))) near = { off: lo, spread };
      }
    }
  }
  if (!best || max - min <= ALIGN_AGREE_MS) return best;
  return near;
}

function alignStep(st, cands) {
  const s = isObj(st) ? st : {};
  const prev = Number.isFinite(s.autoMs) ? s.autoMs : null;
  const cur = prev === null ? 0 : prev;
  const samples = (Array.isArray(s.samples) ? s.samples : []).concat([{ cands: Array.isArray(cands) ? cands : [] }]).slice(-ALIGN_WINDOW);
  const big = alignConfirm(samples, cur);
  if (big && Math.abs(big.off - cur) > ALIGN_BIG_MS) {
    return { samples: samples.slice(-ALIGN_CONFIRM_N), autoMs: big.off, changed: true, confirmed: true, why: 'confirm' };
  }
  let near = 0;
  let low = Infinity;
  for (const x of samples) {
    let pick = null;
    for (const c of x.cands) if (pick === null || Math.abs(c.off - cur) < Math.abs(pick - cur)) pick = c.off;
    if (pick === null || Math.abs(pick - cur) > ALIGN_AGREE_MS) continue;
    near++;
    if (x.cands.length === 1 && pick < low) low = pick;
  }
  if (near >= ALIGN_CONFIRM_N) {
    if (cur - low >= ALIGN_REFINE_MS) return { samples, autoMs: low, changed: true, confirmed: true, why: 'refine' };
    return { samples, autoMs: prev, changed: false, confirmed: true, why: null };
  }
  return { samples, autoMs: prev, changed: false, confirmed: !!big, why: null };
}

// 廣告結束時能不能先用「舊偏移＋這段廣告實際播了多久」當暫定偏移（plans/imt-lite-subtitle-ad-offset.md）。
function adProvisionalOffset(o) {
  const p = isObj(o) ? o : {};
  const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  const start = num(p.startMs);
  const end = num(p.endMs);
  const durMs = start !== null && end !== null ? Math.round(end - start) : null;
  let base = null;
  let baseMs = null;
  if (p.baseState === 'none') {
    base = 'none';
    baseMs = 0;
  } else if (p.baseState === 'confirmed' || p.baseState === 'provisional') {
    baseMs = num(p.baseAuto);
    if (baseMs !== null) base = p.baseState;
  }
  if (base === null) return { ok: false, durMs, base: null, reason: 'no-baseline' };
  if (p.seeked) return { ok: false, durMs, base, reason: 'seeked' };
  if (durMs === null || durMs <= 0 || durMs > AD_PROVISIONAL_MAX_MS) return { ok: false, durMs, base, reason: 'bad-duration' };
  const next = Math.round(baseMs + durMs);
  if (Math.abs(next) > ALIGN_MAX_ABS_MS) return { ok: false, durMs, base, reason: 'out-of-range' };
  return { ok: true, autoMs: next, durMs, base, reason: 'applied' };
}

// 片中廣告期間跳轉過（adProvisionalOffset 回 seeked）時的偏移窗口（plans/yakuru-prime-ad-anchor.md）：[舊偏移, 舊偏移＋廣告前後的播放時間差]，兩端放寬樣本一致容差。
function adAnchorWindow(baseAuto, durMs) {
  if (typeof baseAuto !== 'number' || !Number.isFinite(baseAuto)) return null;
  if (typeof durMs !== 'number' || !Number.isFinite(durMs) || durMs <= 0 || durMs > AD_PROVISIONAL_MAX_MS) return null;
  return { base: baseAuto, lo: baseAuto - ALIGN_AGREE_MS, hi: baseAuto + durMs + ALIGN_AGREE_MS };
}

function adAnchorPick(cands, win, total) {
  if (!Array.isArray(cands) || cands.length === 0 || !isObj(win)) return null;
  if (total !== undefined && total !== cands.length) return null;
  let min = Infinity;
  let max = -Infinity;
  for (const c of cands) {
    const off = c ? c.off : NaN;
    if (typeof off !== 'number' || !Number.isFinite(off) || off < win.lo || off > win.hi) return null;
    if (off < min) min = off;
    if (off > max) max = off;
  }
  return max - min <= ALIGN_AGREE_MS ? min : null;
}

function workIdOf(pathname) {
  const m = /\/(?:detail|dp)\/([A-Za-z0-9]{8,64})(?:[/?#]|$)/.exec(typeof pathname === 'string' ? pathname : '');
  return m ? m[1] : '';
}

function offsetKeyOf(workId, url) {
  if (typeof workId !== 'string' || !workId || typeof url !== 'string' || !url) return '';
  let path = '';
  try { path = new URL(url).pathname; } catch (_) { path = stripQuery(url); }
  return path ? `${workId}|${shortHash(path)}` : '';
}

function parseOffsetStore(raw) {
  const o = typeof raw === 'string' ? parseJsonSafe(raw) : null;
  return isObj(o) ? o : {};
}

function validOffsetMs(v) {
  return Number.isInteger(v) && Math.abs(v) <= MANUAL_MAX_MS;
}

function readStoredOffset(raw, key) {
  const o = parseOffsetStore(raw);
  const e = typeof key === 'string' && key && hasOwnKey(o, key) ? o[key] : null;
  return isObj(e) && validOffsetMs(e.ms) ? e.ms : null;
}

function writeStoredOffset(raw, key, ms, now) {
  const o = parseOffsetStore(raw);
  const out = {};
  for (const k of Object.keys(o)) if (isObj(o[k]) && validOffsetMs(o[k].ms)) out[k] = { ms: o[k].ms, at: finiteOr(o[k].at, 0) };
  out[key] = { ms, at: finiteOr(now, 0) };
  const keys = Object.keys(out);
  if (keys.length > OFFSET_STORE_MAX) {
    keys.sort((a, b) => out[a].at - out[b].at);
    for (const k of keys.slice(0, keys.length - OFFSET_STORE_MAX)) delete out[k];
  }
  return JSON.stringify(out);
}

function stepManualOffset(ms, dir) {
  const cur = Number.isFinite(ms) ? ms : 0;
  const want = cur + (dir < 0 ? -MANUAL_STEP_MS : MANUAL_STEP_MS);
  const next = Math.min(Math.max(want, -MANUAL_MAX_MS), MANUAL_MAX_MS);
  return { ms: next, clamped: next === cur };
}

function formatOffsetSec(ms) {
  if (!Number.isFinite(ms) || ms === 0) return '0';
  return `${ms < 0 ? '−' : '+'}${(Math.abs(ms) / 1000).toFixed(1)}`;
}

function offsetKeyAction(e, editable) {
  if (!e || typeof e !== 'object' || editable) return null;
  if (e.isComposing || e.keyCode === 229) return null;
  if (e.altKey !== true || e.ctrlKey || e.metaKey) return null;
  if (e.code === 'Comma') return 'earlier';
  if (e.code === 'Period') return 'later';
  return null;
}

function statusLabel(o) {
  const p = isObj(o) ? o : {};
  if (p.dead || !p.playerOpen || p.feature === 'off') return null;
  if (p.settingsIssue) return { key: p.settingsIssue };
  if (p.feature !== 'on') return { key: 'loadingSettings' };
  if (p.ad) return { key: 'adPlaying' };
  if (!p.hasTrack) return { key: 'waitingSubtitles' };
  if (p.unreadable) return { key: 'unreadable' };
  if (p.skippedLang) return p.skipNoticeDone ? null : { key: 'alreadyTarget' };
  if (p.native === 'off') return { key: 'needSubtitles' };
  if (p.stopKey) return { key: p.stopKey };
  if (p.currentReady) return p.aligning ? { key: 'aligning' } : p.engineHint ? { key: 'engHintSubs' } : null;
  if (p.schedState === 'translating') {
    return p.seeked ? { key: 'translatingHere' } : { key: 'translating', params: { done: p.done, total: p.total } };
  }
  if (p.schedState === 'partial') return { key: 'partialFailed' };
  return { key: 'preparing' };
}

function langNameKey(lang) {
  const base = typeof lang === 'string' ? lang.toLowerCase().split('-')[0] : '';
  return { zh: 'langZh', en: 'langEn', ja: 'langJa', ko: 'langKo' }[base] || '';
}

function createLifecycle(opts) {
  const o = opts && typeof opts === 'object' ? opts : {};
  let dead = false;
  function log(label, err) {
    if (typeof o.log !== 'function') return;
    try { o.log(label, err); } catch (_) { }
  }
  function teardown(reason) {
    if (dead) return false;
    dead = true;
    if (typeof o.onTeardown === 'function') {
      try { o.onTeardown(reason); } catch (e) { log('teardown', e); }
    }
    return true;
  }
  function guard(fn, label) {
    return function guarded() {
      if (dead) return undefined;
      let r;
      try {
        r = fn.apply(this, arguments);
      } catch (e) {
        log(label, e);
        teardown('error');
        return undefined;
      }
      if (r && typeof r.then === 'function') {
        return r.then(undefined, (e) => {
          log(label, e);
          teardown('error');
          return undefined;
        });
      }
      return r;
    };
  }
  return { guard, teardown, isDead: () => dead, reset: () => { dead = false; } };
}

const MESSAGES = Object.freeze({
  'zh-TW': Object.freeze({
    needSubtitles: '請打開播放器的字幕',
    serverDown: '連不上翻譯伺服器，請確認它已經開啟。如果已經移除 Yakuru，請到 Tampermonkey 刪除這個腳本。',
    badToken: '通行碼不對，請開一次設定頁重新配對',
    notPaired: '還沒配對，請開一次設定頁',
    isolationFailed: 'AI 的安全檢查沒過，請看設定頁',
    plamoUnavailable: '本機翻譯模型無法使用，請到設定頁「模型」分頁查看，或改回 Claude',
    googleUnavailable: 'Google 翻譯目前無法使用，可到設定頁「模型」分頁換回 Claude',
    googleRateLimited: 'Google 翻譯暫時限制了請求次數，請稍後再試',
    claudeNotLoggedIn: 'Claude Code 還沒登入：請在終端機執行 claude，照提示登入（登入後會自動恢復）',
    claudeMissing: '找不到 Claude Code，請看設定頁的安裝說明',
    fallbackGoogle: 'Claude Code 目前無法使用，暫時用 Google 翻譯',
    fallbackGoogleGpt: 'GPT 目前無法使用，暫時用 Google 翻譯',
    fallbackGoogleGemini: 'Gemini 目前無法使用，暫時用 Google 翻譯',
    fallbackGoogleAi: '選的 AI 目前無法使用，暫時用 Google 翻譯',
    fallbackPlamo: 'Claude Code 目前無法使用，暫時用本機模型翻譯',
    fallbackPlamoGpt: 'GPT 目前無法使用，暫時用本機模型翻譯',
    fallbackPlamoGemini: 'Gemini 目前無法使用，暫時用本機模型翻譯',
    fallbackPlamoAi: '選的 AI 目前無法使用，暫時用本機模型翻譯',
    aiNotFound: '找不到選的 AI，請看設定頁「模型」分頁',
    aiNotLoggedIn: '選的 AI 還沒登入，請看設定頁「模型」分頁',
    aiModel: '目前不能用這個模型，請到設定頁換一個',
    aiQuota: 'AI 額度用完了，等重置或換一個 AI',
    aiRateLimited: '請求太多，請稍後再試',
    aiFailed: 'AI 翻譯失敗，請再試一次',
    aiNotAccepted: '還沒確認使用這個 AI，請到設定頁「模型」分頁選擇',
    aiDisabled: '這個功能還沒選模型，請到設定頁「模型」分頁選擇',
    // 字幕開始時提示這次用哪個引擎（plans/yakuru-engine-hint.md）；{engine} 是 engineLabel 的結果
    engHintSubs: '字幕：{engine}',
    engHintLive: '直播字幕：{engine}',
    engHintVod: '影片語音字幕：{engine}',
    engClaude: 'Claude（{model}）',
    engPlamo: '本機模型（PLaMo）',
    translating: '翻譯中 {done}/{total}',
    partialFailed: '部分字幕翻譯失敗',
    unreadable: '看不懂這份字幕',
    scriptError: '字幕翻譯出錯，已恢復原本字幕（重新整理頁面可再試）',
    menuOpenSettings: '開啟設定',
    menuToggle: '開關翻譯（這個分頁）',
    menuSetToken: '設定通行碼',
    menuLoaderOff: '停用伺服器更新並清除已下載的程式',
    menuLoaderOn: '重新啟用伺服器更新',
    toggledOn: '已開啟字幕翻譯',
    toggledOff: '已關閉字幕翻譯',
    setTokenPrompt: '請貼上設定頁顯示的通行碼',
    tokenSaved: '通行碼已儲存',
    tokenInvalid: '通行碼格式不對，沒有儲存',
    loadingSettings: '讀取設定中…',
    waitingSubtitles: '等待字幕（請打開播放器字幕）',
    preparing: '準備翻譯…',
    translatingHere: '這段翻譯中…',
    alreadyTarget: '字幕已是{lang}，不翻譯',
    adPlaying: '廣告中',
    aligning: '字幕對齊中…',
    offsetEarlier: '字幕提早 0.5 秒（目前 {cur} 秒）',
    offsetLater: '字幕延後 0.5 秒（目前 {cur} 秒）',
    offsetLimit: '已到調整上限 ±10 秒（目前 {cur} 秒）',
    langZh: '中文',
    langEn: '英文',
    langJa: '日文',
    langKo: '韓文',
    webTranslating: '翻譯中…',
    webTranslatingGpt: '翻譯中…GPT 會整批翻完再顯示',
    webTranslated: '已翻譯',
    webShowOriginal: '顯示原文',
    serverOutdated: '本機伺服器需要更新（請重新啟動伺服器）',
    scriptTooOld: '腳本太舊，請重新整理這一頁；還是一樣就到設定頁更新腳本',
    creditLow: 'API 額度估計剩不到一成',
    creditExhausted: 'API 額度已用完，已改用月費',
    creditKeyInvalid: 'API 金鑰無效，請到設定頁檢查',
    webBudgetPaused: '這一頁已翻很多內容，再點一下繼續',
    webFramePartial: '部分內嵌區塊沒翻完',
    menuTranslatePage: '翻譯這一頁',
    menuShowOriginal: '顯示原文',
    webBallTitle: '網頁翻譯（點一下開啟面板）',
    webPanelLang: '預設目標語言',
    webPanelMode: '閱讀方式',
    webPanelDual: '雙語對照',
    webPanelTrOnly: '僅顯示譯文',
    webPanelScope: '翻譯範圍',
    webPanelMain: '主要內容',
    webPanelAll: '網頁全部區域',
    webPanelModel: '翻譯模型',
    webPanelModelMissing: '（找不到）',
    webPanelModelOld: '伺服器要更新（重開）才能在這裡切換',
    webModelPlamo: 'PLaMo 3（本機）',
    webModelGoogle: 'Google 翻譯',
    webPanelResume: '繼續翻譯',
    webAutoSite: '這個網站總是翻譯',
    webChat: '聊天室翻譯',
    webAutoAll: '所有網站都會自動翻譯，請到設定頁調整',
    webAutoParent: '這個網站由上層網域的規則涵蓋，請到設定頁調整',
    webAutoBlocked: '這個網站在「停用的網站」裡，自動翻譯不會生效',
    webAutoNoHost: '這個網址不是一般的網域名稱，無法加入',
    webSaveFailed: '沒有存成功，請稍後再試',
    selTranslate: '翻譯選取的文字',
    selLoading: '翻譯中…',
    selLoadingGpt: '翻譯中…GPT 會整批翻完再顯示',
    selCopy: '複製譯文',
    selCopied: '已複製',
    selCopyFailed: '無法複製',
    selBusy: '翻譯伺服器忙碌中，請稍後再試',
    selTimeout: '翻譯逾時，請稍後再試',
    selFailed: '翻譯失敗，請稍後再試',
    inpLoading: '翻譯中…',
    inpDone: '已翻譯，按 Ctrl+Z 復原',
    inpDoneUndo: '已翻譯',
    inpUndo: '復原',
    inpUndone: '已復原成原文',
    inpSameLang: '已經是目標語言，沒有更改',
    inpTooLong: '文字超過 2000 字，沒有送出翻譯',
    inpCancelled: '已取消：輸入框的文字或焦點變了',
    inpBusy: '翻譯伺服器忙碌中，請稍後再試',
    inpTimeout: '翻譯逾時，原文沒有更改',
    inpFailed: '翻譯失敗，原文沒有更改',
    inpTooLongForField: '譯文比這個欄位的長度上限長，沒有寫入',
    inpRewritten: '這個欄位改了譯文的內容，按 Ctrl+Z 可以復原',
    wrtTitle: '寫作輔助',
    wrtRefLabel: '參考內容（要回覆的訊息、原文，選填）',
    wrtRefPlaceholder: '可以貼上對方的訊息或參考資料',
    wrtRefClear: '清除',
    wrtDraftLabel: '草稿或要點',
    wrtDraftPlaceholder: '寫下草稿，或列出要寫的重點',
    wrtActionLabel: '要做什麼',
    wrtActPolish: '潤飾',
    wrtActCompose: '照要點寫／回覆',
    wrtActTranslate: '翻譯並潤飾',
    wrtActTranslateGoogle: '翻譯',
    wrtLangLabel: '輸出語言',
    wrtLangAuto: '自動判斷',
    wrtLangZhTW: '繁體中文',
    wrtLangZhCN: '簡體中文',
    wrtLangEn: '英文',
    wrtLangJa: '日文',
    wrtLangKo: '韓文',
    wrtToneLabel: '語氣',
    wrtToneNeutral: '一般',
    wrtToneFormal: '正式',
    wrtToneCasual: '輕鬆',
    wrtGenerate: '產生',
    wrtCancel: '取消',
    wrtResultLabel: '結果（可以直接修改）',
    wrtCopy: '複製',
    wrtInsert: '插入輸入框',
    wrtRegenerate: '重新產生',
    wrtClose: '關閉',
    wrtHint: '按 Ctrl+Enter 產生，按 Esc 關閉',
    wrtGoogleOnlyTranslate: '寫作輔助選了 Google 翻譯：只能用「翻譯」，潤飾與照要點寫要改選 AI 模型；參考內容不會送出。',
    wrtChecking: '正在確認設定…',
    wrtLoading: '產生中…',
    wrtDone: '已產生，可以修改後再複製或插入',
    wrtCancelled: '已取消',
    wrtCopied: '已複製',
    wrtCopyFailed: '無法複製，請自己選取結果再複製',
    wrtEmpty: '請先寫下草稿或要點',
    wrtResultEmpty: '結果是空的',
    wrtDraftTooLong: '草稿或要點超過 4000 字，請刪減後再產生',
    wrtRefTooLong: '參考內容超過 6000 字，請刪減後再產生',
    wrtRefTrimmed: '選取的文字超過 6000 字，參考內容只放了前 6000 字',
    wrtInsertChanged: '沒有插入：原本的輸入框已經變了（內容改了、換了頁面或欄位不見了），請改用「複製」',
    wrtInsertTooLong: '沒有插入：結果比那個輸入框的長度上限長，請改用「複製」',
    wrtInsertMultiline: '沒有插入：結果有換行，但那個輸入框只能放一行。可以把結果改成一行再插入，或改用「複製」',
    wrtInserted: '已插入，按 Ctrl+Z 復原',
    wrtInsertedUndo: '已插入',
    wrtInsertRewritten: '這個欄位改了插入的內容，按 Ctrl+Z 可以復原',
    wrtTurnedOff: '寫作輔助在這個網站沒有啟用（設定剛改過）',
    wrtDisabled: '寫作輔助已在設定裡關閉',
    wrtBusy: '伺服器忙碌中，請稍後再試',
    wrtTimeout: '產生逾時，請稍後再試',
    wrtFailed: '產生失敗，請稍後再試',
    wrtTooLong: '內容太長，伺服器沒有收（草稿最多 4000 字、參考內容最多 6000 字）',
    imgTranslate: '翻譯這張圖片',
    imgOriginal: '顯示原圖',
    imgFetch: '抓不到這張圖',
    imgTooLarge: '圖片太大，無法翻譯',
    imgFormat: '不支援這張圖的格式',
    imgNoText: '這張圖沒有需要翻譯的文字',
    imgOff: '圖片翻譯已在設定裡關閉',
    imgWorking: '翻譯中…',
    imgSlow: '圖片字多，翻譯中…（已等 {sec} 秒）',
    imgPartial: '部分文字未翻譯',
    imgClaudeLogin: 'Claude Code 還沒登入：在終端機執行 claude 登入後就能翻。沒登入時，裝了「漫畫本機翻譯」元件（在設定頁安裝）就會改用 Google 翻譯',
    imgClaudeMissing: '找不到 Claude Code，請看設定頁的安裝說明。沒有它時，裝了「漫畫本機翻譯」元件（在設定頁安裝）就會改用 Google 翻譯',
    imgBlocked: '這個網站不允許顯示譯圖',
    imgRenderOff: '無法產生譯圖：伺服器那台電腦需要 Python 環境（%LOCALAPPDATA%\\Yakuru\\whisper-venv，含 opencv 與 pillow）',
    imgRenderFail: '產生譯圖失敗',
    imgMangaMissing: '缺「漫畫本機翻譯」元件，請到設定頁安裝，或把圖片翻譯改成 Claude',
    imgPageUnreadable: '這個網站把畫面保護起來，讀不到內容',
    imgPageNone: '畫面上沒有找到可以翻的圖',
    imgTabAsk: '請在瀏覽器跳出的視窗按「允許」，讓 Yakuru 讀這個分頁的畫面',
    imgTabDenied: '沒有取得分享畫面的許可，這一頁沒有翻譯',
    imgTabWrong: '分享的不是這個分頁，請再按一次 Alt+P 並選這個分頁',
    imgTabPartly: '請讓整頁都在畫面裡再按一次',
    imgTabUseKey: '這個網站要請瀏覽器分享畫面，請按 Alt+P',
    imgFollowOn: '翻頁後會自動翻譯；再按 Alt+P 結束',
    imgFollowOff: '分享已停止，自動翻譯結束',
    menuTranslatePageImage: '翻譯畫面上的圖',
    liveTitle: '直播字幕',
    liveLoading: '正在載入語音模型…',
    livePython: '找不到語音辨識環境或模型，請看設定頁',
    liveLoadFail: '語音模型載入失敗',
    liveNoInstance: '語音辨識這次沒有啟動，請重新啟動伺服器',
    livePlamo: '本機翻譯模型無法使用，請在設定頁改回 Claude',
    liveGoogle: 'Google 翻譯無法使用或被限流，直播字幕已停止；可到設定頁換回 Claude 或本機模型',
    liveHaas: '連不上 Haas：請先啟動 speech serve，或到設定頁把辨識引擎改回 Whisper',
    liveHaasModel: '找不到 Haas 模型：請確認 speech serve 載入的模型名，或到設定頁把辨識引擎改回 Whisper',
    liveRetry: '語音辨識出錯，稍後自動重試',
    liveFailed: '直播字幕出錯，已停止',
    liveReplaced: '已在別的分頁開啟，這裡停止',
    liveOff: '直播字幕已在設定裡關閉',
    liveNotLive: '這裡沒有正在直播的播放器',
    liveNoAudio: '抓不到播放器的聲音',
    liveDrm: '這支影片有版權保護，瀏覽器不讓讀它的聲音',
    liveCrossOrigin: '這個網站的影片來自別的網域，瀏覽器不讓讀它的聲音',
    liveNeedClick: '瀏覽器還沒允許這一頁出聲，請先在網頁上點一下，再開一次',
    livePaused: '已暫停，繼續播放後自動恢復',
    liveAd: '廣告中，結束後自動恢復',
    vodTitle: '影片語音字幕',
    liveMenuYt: '直播／影片語音字幕',
    vodNoPlayer: '這裡沒有可以開語音字幕的影片',
    vodFast: '倍速較快，辨識可能不準',
    vodBehind: '辨識跟不上，有些段落沒有字幕',
  }),
  en: Object.freeze({
    needSubtitles: 'Turn on subtitles in the player',
    serverDown: "Can't reach the translation server. Make sure it's running. If you have uninstalled Yakuru, remove this script in Tampermonkey.",
    badToken: 'Access token rejected. Open the settings page once to pair again.',
    notPaired: 'Not paired yet. Open the settings page once.',
    isolationFailed: 'The AI safety check failed. See the settings page.',
    plamoUnavailable: 'The local translation model is unavailable. Check the Models page in settings, or switch back to Claude.',
    googleUnavailable: 'Google Translate is unavailable right now. You can switch back to Claude on the Models page in settings.',
    googleRateLimited: 'Google Translate is limiting requests for now. Please try again later.',
    claudeNotLoggedIn: 'Claude Code is not signed in. Run claude in a terminal and follow the prompts to sign in (translation resumes automatically afterwards).',
    claudeMissing: 'Claude Code was not found. See the setup instructions on the settings page.',
    fallbackGoogle: 'Claude Code is unavailable right now; using Google Translate for the time being.',
    fallbackGoogleGpt: 'GPT is unavailable right now; using Google Translate for the time being.',
    fallbackGoogleGemini: 'Gemini is unavailable right now; using Google Translate for the time being.',
    fallbackGoogleAi: 'The selected AI is unavailable right now; using Google Translate for the time being.',
    fallbackPlamo: 'Claude Code is unavailable right now; using the local model for the time being.',
    fallbackPlamoGpt: 'GPT is unavailable right now; using the local model for the time being.',
    fallbackPlamoGemini: 'Gemini is unavailable right now; using the local model for the time being.',
    fallbackPlamoAi: 'The selected AI is unavailable right now; using the local model for the time being.',
    aiNotFound: 'The selected AI was not found. See the Models page in settings.',
    aiNotLoggedIn: 'The selected AI is not signed in. See the Models page in settings.',
    aiModel: 'This model is not available. Choose another in settings.',
    aiQuota: 'AI quota used up. Wait for the reset or switch AI.',
    aiRateLimited: 'Too many requests. Try again later.',
    aiFailed: 'AI translation failed. Try again.',
    aiNotAccepted: 'You have not confirmed this AI. Choose it on the Models page in settings.',
    aiDisabled: 'No model is chosen for this feature. Choose one on the Models page in settings.',
    engHintSubs: 'Subtitles: {engine}',
    engHintLive: 'Live captions: {engine}',
    engHintVod: 'Video speech captions: {engine}',
    engClaude: 'Claude ({model})',
    engPlamo: 'local model (PLaMo)',
    translating: 'Translating {done}/{total}',
    partialFailed: "Some subtitles couldn't be translated",
    unreadable: "Can't read this subtitle file",
    scriptError: 'Subtitle translation hit an error. Original subtitles restored (reload the page to try again).',
    menuOpenSettings: 'Open settings',
    menuToggle: 'Translation on/off (this tab)',
    menuSetToken: 'Set access token',
    menuLoaderOff: 'Disable server updates and clear downloaded code',
    menuLoaderOn: 'Re-enable server updates',
    toggledOn: 'Subtitle translation on',
    toggledOff: 'Subtitle translation off',
    setTokenPrompt: 'Paste the access token shown on the settings page',
    tokenSaved: 'Access token saved',
    tokenInvalid: "That doesn't look like an access token. Nothing was saved.",
    loadingSettings: 'Loading settings…',
    waitingSubtitles: 'Waiting for subtitles (turn them on in the player)',
    preparing: 'Getting ready to translate…',
    translatingHere: 'Translating this part…',
    alreadyTarget: 'Subtitles are already in {lang}; not translating',
    adPlaying: 'Ad playing',
    aligning: 'Syncing subtitles…',
    offsetEarlier: 'Subtitles 0.5 s earlier (now {cur} s)',
    offsetLater: 'Subtitles 0.5 s later (now {cur} s)',
    offsetLimit: 'Reached the ±10 s limit (now {cur} s)',
    langZh: 'Chinese',
    langEn: 'English',
    langJa: 'Japanese',
    langKo: 'Korean',
    webTranslating: 'Translating…',
    webTranslatingGpt: 'Translating… GPT shows each batch all at once',
    webTranslated: 'Translated',
    webShowOriginal: 'Show original',
    serverOutdated: 'The local server needs an update (restart the server)',
    scriptTooOld: "This userscript is too old. Reload this page; if that doesn't help, update the userscript from the settings page",
    creditLow: 'Estimated API credit is below 10%',
    creditExhausted: 'API credit is used up. Switched to your subscription',
    creditKeyInvalid: 'The API key is invalid. Check it on the settings page',
    webBudgetPaused: 'A lot of this page has been translated. Click again to continue.',
    webFramePartial: 'Some embedded sections were not fully translated.',
    menuTranslatePage: 'Translate this page',
    menuShowOriginal: 'Show original',
    webBallTitle: 'Page translation (click to open the panel)',
    webPanelLang: 'Default target language',
    webPanelMode: 'Reading mode',
    webPanelDual: 'Bilingual',
    webPanelTrOnly: 'Translation only',
    webPanelScope: 'Translation area',
    webPanelMain: 'Main content',
    webPanelAll: 'Entire page',
    webPanelModel: 'Model',
    webPanelModelMissing: ' (not found)',
    webPanelModelOld: 'Update (restart) the server to switch here',
    webModelPlamo: 'PLaMo 3 (local)',
    webModelGoogle: 'Google Translate',
    webPanelResume: 'Continue translating',
    webAutoSite: 'Always translate this site',
    webChat: 'Chat translation',
    webAutoAll: 'All sites are translated automatically. Change this on the settings page.',
    webAutoParent: 'A parent domain rule covers this site. Change it on the settings page.',
    webAutoBlocked: 'This site is in Disabled sites, so automatic translation won\'t run.',
    webAutoNoHost: "This address isn't a regular domain name, so it can't be added.",
    webSaveFailed: "Couldn't save. Try again in a moment.",
    selTranslate: 'Translate selection',
    selLoading: 'Translating…',
    selLoadingGpt: 'Translating… GPT shows the result all at once',
    selCopy: 'Copy translation',
    selCopied: 'Copied',
    selCopyFailed: "Couldn't copy",
    selBusy: 'The translation server is busy. Try again in a moment.',
    selTimeout: 'Translation timed out. Try again in a moment.',
    selFailed: 'Translation failed. Try again in a moment.',
    inpLoading: 'Translating…',
    inpDone: 'Translated. Press Ctrl+Z to undo',
    inpDoneUndo: 'Translated',
    inpUndo: 'Undo',
    inpUndone: 'Restored the original text',
    inpSameLang: 'Already in the target language. Nothing changed',
    inpTooLong: 'Over 2000 characters. Not sent for translation',
    inpCancelled: 'Cancelled: the text or focus changed',
    inpBusy: 'The translation server is busy. Try again in a moment.',
    inpTimeout: 'Translation timed out. Your text is unchanged',
    inpFailed: 'Translation failed. Your text is unchanged',
    inpTooLongForField: 'The translation is longer than this box allows. Nothing was written',
    inpRewritten: 'This box changed the translated text. Press Ctrl+Z to undo',
    wrtTitle: 'Writing assistant',
    wrtRefLabel: 'Reference (a message to reply to, or source text; optional)',
    wrtRefPlaceholder: 'Paste the message you are replying to, or other reference text',
    wrtRefClear: 'Clear',
    wrtDraftLabel: 'Draft or notes',
    wrtDraftPlaceholder: 'Write a draft, or list the points to cover',
    wrtActionLabel: 'What to do',
    wrtActPolish: 'Polish',
    wrtActCompose: 'Write / reply from notes',
    wrtActTranslate: 'Translate and polish',
    wrtActTranslateGoogle: 'Translate',
    wrtLangLabel: 'Output language',
    wrtLangAuto: 'Automatic',
    wrtLangZhTW: 'Traditional Chinese',
    wrtLangZhCN: 'Simplified Chinese',
    wrtLangEn: 'English',
    wrtLangJa: 'Japanese',
    wrtLangKo: 'Korean',
    wrtToneLabel: 'Tone',
    wrtToneNeutral: 'Neutral',
    wrtToneFormal: 'Formal',
    wrtToneCasual: 'Casual',
    wrtGenerate: 'Generate',
    wrtCancel: 'Cancel',
    wrtResultLabel: 'Result (you can edit it)',
    wrtCopy: 'Copy',
    wrtInsert: 'Insert into the box',
    wrtRegenerate: 'Generate again',
    wrtClose: 'Close',
    wrtHint: 'Press Ctrl+Enter to generate, Esc to close',
    wrtGoogleOnlyTranslate: 'Writing assistant is set to Google Translate: only "Translate" works. For "Polish" and "Write / reply from notes", choose an AI model. Reference text isn\'t sent.',
    wrtChecking: 'Checking settings…',
    wrtLoading: 'Generating…',
    wrtDone: 'Done. You can edit it, then copy or insert it',
    wrtCancelled: 'Cancelled',
    wrtCopied: 'Copied',
    wrtCopyFailed: "Couldn't copy. Select the result and copy it yourself",
    wrtEmpty: 'Write a draft or some notes first',
    wrtResultEmpty: 'The result is empty',
    wrtDraftTooLong: 'The draft is over 4000 characters. Shorten it and try again',
    wrtRefTooLong: 'The reference is over 6000 characters. Shorten it and try again',
    wrtRefTrimmed: 'The selected text is over 6000 characters. Only the first 6000 were added as reference',
    wrtInsertChanged: 'Not inserted: the original box changed (its text changed, you left the page, or the box is gone). Use Copy instead',
    wrtInsertTooLong: 'Not inserted: the result is longer than that box allows. Use Copy instead',
    wrtInsertMultiline: 'Not inserted: the result has line breaks, but that box holds only one line. Edit the result into one line and insert again, or use Copy',
    wrtInserted: 'Inserted. Press Ctrl+Z to undo',
    wrtInsertedUndo: 'Inserted',
    wrtInsertRewritten: 'This box changed the inserted text. Press Ctrl+Z to undo',
    wrtTurnedOff: 'The writing assistant is not on for this site (settings just changed)',
    wrtDisabled: 'The writing assistant is turned off in settings',
    wrtBusy: 'The server is busy. Try again in a moment.',
    wrtTimeout: 'Generating timed out. Try again in a moment.',
    wrtFailed: "Couldn't generate the text. Try again in a moment.",
    wrtTooLong: 'Too long for the server (draft up to 4000 characters, reference up to 6000)',
    imgTranslate: 'Translate this image',
    imgOriginal: 'Show the original image',
    imgFetch: "Couldn't get this image",
    imgTooLarge: 'This image is too large to translate',
    imgFormat: "This image's format isn't supported",
    imgNoText: 'No text to translate in this image',
    imgOff: 'Image translation is turned off in settings',
    imgWorking: 'Translating…',
    imgSlow: 'Lots of text in this image, still translating… ({sec}s)',
    imgPartial: "Some text wasn't translated",
    imgClaudeLogin: 'Claude Code is not signed in. Run claude in a terminal to sign in. Until then, Google Translate is used if the "Local manga translation" component is installed (settings page).',
    imgClaudeMissing: 'Claude Code was not found. See the setup instructions on the settings page. Without it, Google Translate is used if the "Local manga translation" component is installed (settings page).',
    imgBlocked: "This site doesn't allow showing the translated image",
    imgRenderOff: "Can't make translated images: the server's computer needs the Python environment (%LOCALAPPDATA%\\Yakuru\\whisper-venv, with opencv and pillow)",
    imgRenderFail: "Couldn't make the translated image",
    imgMangaMissing: 'The "Local manga translation" component isn\'t installed. Install it on the settings page, or switch image translation to Claude.',
    imgPageUnreadable: "This site protects what's on screen, so it can't be read",
    imgPageNone: 'No images to translate on screen',
    imgTabAsk: 'Press "Allow" in the browser\'s pop-up so Yakuru can read this tab',
    imgTabDenied: "Screen sharing wasn't allowed, so this page wasn't translated",
    imgTabWrong: "That wasn't this tab. Press Alt+P again and choose this tab",
    imgTabPartly: 'Get the whole page on screen, then press again',
    imgTabUseKey: 'This site needs the browser to share the screen. Press Alt+P',
    imgFollowOn: 'Pages will be translated as you turn them. Press Alt+P again to stop.',
    imgFollowOff: 'Sharing stopped; automatic translation ended.',
    menuTranslatePageImage: 'Translate images on screen',
    liveTitle: 'Live captions',
    liveLoading: 'Loading the speech model…',
    livePython: 'Speech recognition setup or model not found. See settings.',
    liveLoadFail: 'The speech model failed to load',
    liveNoInstance: 'Speech recognition was not started this time. Restart the server.',
    livePlamo: 'The local translation model is unavailable. Switch back to Claude in settings.',
    liveGoogle: 'Google Translate is unavailable or limiting requests, so live captions stopped. You can switch back to Claude or the local model in settings.',
    liveHaas: 'Can\'t reach Haas. Start speech serve first, or switch the recognition engine back to Whisper in settings.',
    liveHaasModel: 'Haas model not found. Check which model speech serve loaded, or switch the recognition engine back to Whisper in settings.',
    liveRetry: 'Speech recognition error; retrying soon',
    liveFailed: 'Live captions stopped after an error',
    liveReplaced: 'Started in another tab; stopped here',
    liveOff: 'Live captions are turned off in settings',
    liveNotLive: 'No live stream player here',
    liveNoAudio: "Can't capture the player's audio",
    liveDrm: "This video is copy-protected, so the browser won't let us read its sound",
    liveCrossOrigin: "This site's video comes from another domain, so the browser won't let us read its sound",
    liveNeedClick: "The browser hasn't allowed sound on this page yet. Click anywhere on the page, then turn captions on again",
    livePaused: 'Paused; resumes when playback continues',
    liveAd: 'Ad playing; resumes after it ends',
    vodTitle: 'Video speech captions',
    liveMenuYt: 'Live / video speech captions',
    vodNoPlayer: 'No video here to caption',
    vodFast: 'Playback is fast; recognition may be less accurate',
    vodBehind: 'Recognition is falling behind; some parts have no captions',
  }),
  ja: Object.freeze({
    needSubtitles: 'プレーヤーの字幕をオンにしてください',
    serverDown: '翻訳サーバーに接続できません。起動しているか確認してください。Yakuru をアンインストール済みの場合は、Tampermonkey でこのスクリプトを削除してください。',
    badToken: 'アクセストークンが正しくありません。設定ページを一度開いて、ペアリングし直してください',
    notPaired: 'まだペアリングされていません。設定ページを一度開いてください',
    isolationFailed: 'AI の安全チェックに合格しませんでした。設定ページを確認してください',
    plamoUnavailable: 'ローカル翻訳モデルを使えません。設定ページの「モデル」タブを確認するか、Claude に戻してください',
    googleUnavailable: 'Google 翻訳を現在使えません。設定ページの「モデル」タブで Claude に戻せます',
    googleRateLimited: 'Google 翻訳のリクエスト回数が一時的に制限されています。しばらくしてからもう一度お試しください',
    claudeNotLoggedIn: 'Claude Code にログインしていません。ターミナルで claude を実行し、表示に従ってログインしてください（ログイン後は自動で再開します）',
    claudeMissing: 'Claude Code が見つかりません。設定ページのインストール手順を確認してください',
    fallbackGoogle: 'Claude Code を現在使えないため、一時的に Google 翻訳を使っています',
    fallbackGoogleGpt: 'GPT を現在使えないため、一時的に Google 翻訳を使っています',
    fallbackGoogleGemini: 'Gemini を現在使えないため、一時的に Google 翻訳を使っています',
    fallbackGoogleAi: '選択中の AI を現在使えないため、一時的に Google 翻訳を使っています',
    fallbackPlamo: 'Claude Code を現在使えないため、一時的にローカルモデルを使っています',
    fallbackPlamoGpt: 'GPT を現在使えないため、一時的にローカルモデルを使っています',
    fallbackPlamoGemini: 'Gemini を現在使えないため、一時的にローカルモデルを使っています',
    fallbackPlamoAi: '選択中の AI を現在使えないため、一時的にローカルモデルを使っています',
    aiNotFound: '選択中の AI が見つかりません。設定ページの「モデル」タブを確認してください',
    aiNotLoggedIn: '選択中の AI は未ログインです。設定ページの「モデル」タブを確認してください',
    aiModel: 'このモデルは使えません。設定ページで別のモデルを選んでください',
    aiQuota: 'AI の利用枠を使い切りました。リセットを待つか、別の AI に切り替えてください',
    aiRateLimited: 'リクエストが多すぎます。しばらくしてからお試しください',
    aiFailed: 'AI の翻訳に失敗しました。もう一度お試しください',
    aiNotAccepted: 'この AI の使用が未確認です。設定ページの「モデル」タブで選んでください',
    aiDisabled: 'この機能のモデルが未選択です。設定ページの「モデル」タブで選んでください',
    engHintSubs: '字幕翻訳：{engine}',
    engHintLive: 'ライブ字幕：{engine}',
    engHintVod: '動画の音声字幕：{engine}',
    engClaude: 'Claude {model}',
    engPlamo: 'ローカルモデル（PLaMo）',
    translating: '翻訳中 {done}/{total}',
    partialFailed: '一部の字幕を翻訳できませんでした',
    unreadable: 'この字幕ファイルを読み取れません',
    scriptError: '字幕翻訳でエラーが発生したため、元の字幕に戻しました（ページを再読み込みすると再試行できます）',
    menuOpenSettings: '設定を開く',
    menuToggle: '翻訳のオン／オフ（このタブ）',
    menuSetToken: 'アクセストークンを設定',
    menuLoaderOff: 'サーバーからの更新を停止し、ダウンロード済みのプログラムを削除',
    menuLoaderOn: 'サーバーからの更新を再び有効にする',
    toggledOn: '字幕翻訳をオンにしました',
    toggledOff: '字幕翻訳をオフにしました',
    setTokenPrompt: '設定ページに表示されているアクセストークンを貼り付けてください',
    tokenSaved: 'アクセストークンを保存しました',
    tokenInvalid: 'アクセストークンの形式が正しくないため、保存しませんでした',
    loadingSettings: '設定を読み込み中…',
    waitingSubtitles: '字幕を待っています（プレーヤーの字幕をオンにしてください）',
    preparing: '翻訳の準備中…',
    translatingHere: 'この部分を翻訳中…',
    alreadyTarget: '字幕はすでに{lang}のため、翻訳しません',
    adPlaying: '広告中',
    aligning: '字幕を同期中…',
    offsetEarlier: '字幕を 0.5 秒早めました（現在 {cur} 秒）',
    offsetLater: '字幕を 0.5 秒遅らせました（現在 {cur} 秒）',
    offsetLimit: '調整できるのは ±10 秒までです（現在 {cur} 秒）',
    langZh: '中国語',
    langEn: '英語',
    langJa: '日本語',
    langKo: '韓国語',
    webTranslating: '翻訳中…',
    webTranslatingGpt: '翻訳中…GPT はまとまりごとに表示します',
    webTranslated: '翻訳済み',
    webShowOriginal: '原文を表示',
    serverOutdated: 'ローカルサーバーの更新が必要です（サーバーを再起動してください）',
    scriptTooOld: 'スクリプトが古すぎます。このページを再読み込みしてください。直らない場合は設定ページでスクリプトを更新してください',
    creditLow: 'API クレジットの残りは推定 1 割未満です',
    creditExhausted: 'API クレジットを使い切ったため、サブスクリプションに切り替えました',
    creditKeyInvalid: 'API キーが無効です。設定ページで確認してください',
    webBudgetPaused: 'このページはたくさん翻訳しました。続けるにはもう一度クリックしてください',
    webFramePartial: '一部の埋め込みブロックは翻訳しきれませんでした',
    menuTranslatePage: 'このページを翻訳',
    menuShowOriginal: '原文を表示',
    webBallTitle: 'ページ翻訳（クリックでパネルを開く）',
    webPanelLang: '既定の翻訳先言語',
    webPanelMode: '表示方法',
    webPanelDual: '対訳表示',
    webPanelTrOnly: '訳文のみ表示',
    webPanelScope: '翻訳範囲',
    webPanelMain: 'メインコンテンツ',
    webPanelAll: 'ページ全体',
    webPanelModel: '翻訳モデル',
    webPanelModelMissing: '（見つかりません）',
    webPanelModelOld: 'ここで切り替えるにはサーバーの更新（再起動）が必要です',
    webModelPlamo: 'PLaMo 3（ローカル）',
    webModelGoogle: 'Google 翻訳',
    webPanelResume: '翻訳を続ける',
    webAutoSite: 'このサイトは常に翻訳',
    webChat: 'チャット翻訳',
    webAutoAll: 'すべてのサイトが自動翻訳されます。設定ページで変更してください',
    webAutoParent: 'このサイトは上位ドメインのルールに含まれています。設定ページで変更してください',
    webAutoBlocked: 'このサイトは「無効にするサイト」に入っているため、自動翻訳は動きません',
    webAutoNoHost: 'このアドレスは通常のドメイン名ではないため追加できません',
    webSaveFailed: '保存できませんでした。しばらくしてからもう一度お試しください',
    selTranslate: '選択したテキストを翻訳',
    selLoading: '翻訳中…',
    selLoadingGpt: '翻訳中…GPT はまとめて表示します',
    selCopy: '訳文をコピー',
    selCopied: 'コピーしました',
    selCopyFailed: 'コピーできませんでした',
    selBusy: '翻訳サーバーが混み合っています。しばらくしてからもう一度お試しください',
    selTimeout: '翻訳がタイムアウトしました。しばらくしてからもう一度お試しください',
    selFailed: '翻訳できませんでした。しばらくしてからもう一度お試しください',
    inpLoading: '翻訳中…',
    inpDone: '翻訳しました。Ctrl+Z で元に戻せます',
    inpDoneUndo: '翻訳しました',
    inpUndo: '元に戻す',
    inpUndone: '元の文字に戻しました',
    inpSameLang: 'すでに翻訳先の言語です。変更していません',
    inpTooLong: '2000 文字を超えているため、翻訳に送っていません',
    inpCancelled: 'キャンセルしました：入力欄の文字かフォーカスが変わりました',
    inpBusy: '翻訳サーバーが混み合っています。しばらくしてからもう一度お試しください',
    inpTimeout: '翻訳がタイムアウトしました。元の文字はそのままです',
    inpFailed: '翻訳できませんでした。元の文字はそのままです',
    inpTooLongForField: '訳文がこの欄の文字数の上限を超えるため、書き込んでいません',
    inpRewritten: 'この欄が訳文の内容を変えました。Ctrl+Z で元に戻せます',
    wrtTitle: '文章作成アシスト',
    wrtRefLabel: '参考内容（返信するメッセージや原文。省略可）',
    wrtRefPlaceholder: '相手のメッセージや参考資料を貼り付けられます',
    wrtRefClear: 'クリア',
    wrtDraftLabel: '下書きまたは要点',
    wrtDraftPlaceholder: '下書きを書くか、書きたい要点を並べてください',
    wrtActionLabel: '操作',
    wrtActPolish: '推敲する',
    wrtActCompose: '要点から作成／返信',
    wrtActTranslate: '翻訳して整える',
    wrtActTranslateGoogle: '翻訳',
    wrtLangLabel: '出力する言語',
    wrtLangAuto: '自動',
    wrtLangZhTW: '繁体字中国語',
    wrtLangZhCN: '簡体字中国語',
    wrtLangEn: '英語',
    wrtLangJa: '日本語',
    wrtLangKo: '韓国語',
    wrtToneLabel: '口調',
    wrtToneNeutral: '標準',
    wrtToneFormal: 'フォーマル',
    wrtToneCasual: 'カジュアル',
    wrtGenerate: '生成',
    wrtCancel: 'キャンセル',
    wrtResultLabel: '結果（そのまま編集できます）',
    wrtCopy: 'コピー',
    wrtInsert: '入力欄に挿入',
    wrtRegenerate: 'もう一度生成',
    wrtClose: '閉じる',
    wrtHint: 'Ctrl+Enter で生成、Esc で閉じます',
    wrtGoogleOnlyTranslate: '文章作成アシストは Google 翻訳を選んでいます：「翻訳」だけ使えます。「推敲する」と「要点から作成／返信」を使うには AI モデルを選んでください。参考内容は送られません。',
    wrtChecking: '設定を確認しています…',
    wrtLoading: '生成中…',
    wrtDone: '生成しました。編集してからコピーまたは挿入できます',
    wrtCancelled: 'キャンセルしました',
    wrtCopied: 'コピーしました',
    wrtCopyFailed: 'コピーできませんでした。結果を選択して手動でコピーしてください',
    wrtEmpty: 'まず下書きか要点を書いてください',
    wrtResultEmpty: '結果が空です',
    wrtDraftTooLong: '下書きまたは要点が 4000 文字を超えています。短くしてからもう一度生成してください',
    wrtRefTooLong: '参考内容が 6000 文字を超えています。短くしてからもう一度生成してください',
    wrtRefTrimmed: '選択したテキストが 6000 文字を超えたため、参考内容には最初の 6000 文字だけを入れました',
    wrtInsertChanged: '挿入していません：元の入力欄が変わりました（内容の変更、ページの移動、欄の消失）。「コピー」を使ってください',
    wrtInsertTooLong: '挿入していません：結果がその入力欄の文字数の上限を超えています。「コピー」を使ってください',
    wrtInsertMultiline: '挿入していません：結果に改行がありますが、その入力欄は 1 行しか入りません。結果を 1 行に直してから挿入するか、「コピー」を使ってください',
    wrtInserted: '挿入しました。Ctrl+Z で元に戻せます',
    wrtInsertedUndo: '挿入しました',
    wrtInsertRewritten: 'この欄が挿入した内容を変えました。Ctrl+Z で元に戻せます',
    wrtTurnedOff: 'このサイトでは文章作成アシストが有効になっていません（設定が変更されました）',
    wrtDisabled: '文章作成アシストは設定でオフになっています',
    wrtBusy: 'サーバーが混み合っています。しばらくしてからもう一度お試しください',
    wrtTimeout: '生成がタイムアウトしました。しばらくしてからもう一度お試しください',
    wrtFailed: '生成できませんでした。しばらくしてからもう一度お試しください',
    wrtTooLong: '長すぎるためサーバーが受け付けませんでした（下書きは 4000 文字、参考内容は 6000 文字まで）',
    imgTranslate: 'この画像を翻訳',
    imgOriginal: '元の画像を表示',
    imgFetch: 'この画像を取得できません',
    imgTooLarge: '画像が大きすぎて翻訳できません',
    imgFormat: 'この画像の形式には対応していません',
    imgNoText: 'この画像には翻訳する文字がありません',
    imgOff: '画像翻訳は設定でオフになっています',
    imgWorking: '翻訳中…',
    imgSlow: '文字が多い画像です。翻訳中…（{sec} 秒経過）',
    imgPartial: '一部の文字は翻訳していません',
    imgClaudeLogin: 'Claude Code にログインしていません。ターミナルで claude を実行してログインしてください。未ログインの間は、「漫画のローカル翻訳」コンポーネント（設定ページ）があれば Google 翻訳を使います',
    imgClaudeMissing: 'Claude Code が見つかりません。設定ページのインストール手順を確認してください。ない間は、「漫画のローカル翻訳」コンポーネント（設定ページ）があれば Google 翻訳を使います',
    imgBlocked: 'このサイトでは翻訳した画像を表示できません',
    imgRenderOff: '翻訳画像を作れません：サーバーのパソコンに Python 環境（%LOCALAPPDATA%\\Yakuru\\whisper-venv、opencv と pillow 入り）が必要です',
    imgRenderFail: '翻訳画像を作れませんでした',
    imgMangaMissing: '「漫画のローカル翻訳」コンポーネントがインストールされていません。設定ページでインストールするか、画像翻訳を Claude に切り替えてください。',
    imgPageUnreadable: 'このサイトは画面を保護しているため、内容を読み取れません',
    imgPageNone: '画面に翻訳できる画像が見つかりません',
    imgTabAsk: 'ブラウザーに表示される画面で「許可」を押して、Yakuru がこのタブの画面を読めるようにしてください',
    imgTabDenied: '画面共有が許可されなかったため、このページは翻訳していません',
    imgTabWrong: '共有されたのはこのタブではありません。もう一度 Alt+P を押して、このタブを選んでください',
    imgTabPartly: 'ページ全体を画面に収めてから、もう一度押してください',
    imgTabUseKey: 'このサイトではブラウザーに画面を共有してもらう必要があります。Alt+P を押してください',
    imgFollowOn: 'ページをめくると自動で翻訳します。もう一度 Alt+P を押すと終了します。',
    imgFollowOff: '共有が停止したため、自動翻訳を終了しました。',
    menuTranslatePageImage: '画面の画像を翻訳',
    liveTitle: 'ライブ字幕',
    liveLoading: '音声モデルを読み込み中…',
    livePython: '音声認識の環境かモデルがありません。設定ページを確認してください',
    liveLoadFail: '音声モデルの読み込みに失敗しました',
    liveNoInstance: '今回は音声認識を起動していません。サーバーを再起動してください',
    livePlamo: 'ローカル翻訳モデルを使えません。設定ページで Claude に戻してください',
    liveGoogle: 'Google 翻訳を使えないか制限されたため、ライブ字幕を停止しました。設定ページで Claude かローカルモデルに戻せます',
    liveHaas: 'Haas に接続できません。先に speech serve を起動するか、設定ページで認識エンジンを Whisper に戻してください',
    liveHaasModel: 'Haas のモデルが見つかりません。speech serve が読み込んだモデル名を確認するか、設定ページで認識エンジンを Whisper に戻してください',
    liveRetry: '音声認識エラー。まもなく再試行します',
    liveFailed: 'エラーのためライブ字幕を停止しました',
    liveReplaced: 'ほかのタブで開始したため停止しました',
    liveOff: 'ライブ字幕は設定でオフになっています',
    liveNotLive: '配信中のプレーヤーがありません',
    liveNoAudio: 'プレーヤーの音声を取得できません',
    liveDrm: 'この動画は著作権保護されているため、ブラウザが音声を読み取らせてくれません',
    liveCrossOrigin: 'このサイトの動画は別のドメインから配信されているため、ブラウザが音声を読み取らせてくれません',
    liveNeedClick: 'ブラウザがまだこのページの音声を許可していません。ページを一度クリックしてから、もう一度オンにしてください',
    livePaused: '一時停止中。再生を続けると再開します',
    liveAd: '広告の再生中です。終わると再開します',
    vodTitle: '動画の音声字幕',
    liveMenuYt: 'ライブ／動画の音声字幕',
    vodNoPlayer: '音声字幕を付けられる動画がありません',
    vodFast: '再生速度が速いため、認識が不正確になることがあります',
    vodBehind: '認識が追いつかず、字幕のない部分があります',
  }),
});

const DEFAULT_UI_LANG = 'zh-TW';

function t(key, lang, params) {
  const own = (o, k) => !!o && Object.prototype.hasOwnProperty.call(o, k);
  const dict = own(MESSAGES, lang) ? MESSAGES[lang] : null;
  let s;
  if (own(dict, key)) s = dict[key];
  else if (own(MESSAGES[DEFAULT_UI_LANG], key)) s = MESSAGES[DEFAULT_UI_LANG][key];
  else return String(key);
  return s.replace(/\{([A-Za-z0-9_]+)\}/g, (all, name) => (own(params, name) ? String(params[name]) : all));
}

function pickUiLang(uiLang, navigatorLanguage) {
  if (typeof uiLang === 'string' && Object.prototype.hasOwnProperty.call(MESSAGES, uiLang)) return uiLang;
  const nav = typeof navigatorLanguage === 'string' ? navigatorLanguage.trim().toLowerCase() : '';
  if (nav.startsWith('ja')) return 'ja';
  if (nav.startsWith('en')) return 'en';
  return DEFAULT_UI_LANG;
}

const BASE_FONT_RATIO = 0.026;
const LINE_GAP_PX = 4;
const CONTROLS_GAP_PX = 24;
const CONTROLS_FALLBACK_RATIO = 0.3;
const STACK_MAX_RATIO = 0.8;
const HEALTH_POLL_MS = 15000;
const SETTINGS_RETRY_MS = 15000;
const TOAST_MS = 5000;

const TARGET_LANG_LIST = Object.freeze(['zh-TW', 'zh-CN', 'en', 'ja', 'ko']);
const COLOR_HEX_RE = /^#[0-9a-fA-F]{6}$/;
const DEFAULT_TRANSLATION_STYLE = Object.freeze({ fontPercent: 100, color: '#ffffff', bgOpacity: 60 });
const DEFAULT_SOURCE_STYLE = Object.freeze({ fontPercent: 80, color: '#d0d0d0', bgOpacity: 60 });

// 語言標記與字體：和設定頁預覽同一套；日文字體排在中文字體前（docs/knowledge/pitfalls/cjk-font-fallback-japanese.md）
const LANG_TAG = Object.freeze({ 'zh-TW': 'zh-Hant-TW', 'zh-CN': 'zh-Hans-CN', en: 'en', ja: 'ja', ko: 'ko' });
const FONT_BY_TAG = Object.freeze({
  ja: '"Segoe UI", "Yu Gothic UI", "Meiryo", "Hiragino Sans", sans-serif',
  'zh-Hant-TW': '"Segoe UI", "Microsoft JhengHei", "PingFang TC", sans-serif',
  'zh-Hans-CN': '"Segoe UI", "Microsoft YaHei", "PingFang SC", sans-serif',
  ko: '"Segoe UI", "Malgun Gothic", "Apple SD Gothic Neo", sans-serif',
});
const DEFAULT_FONT = '"Segoe UI", system-ui, sans-serif';

function isObj(v) { return v !== null && typeof v === 'object' && !Array.isArray(v); }
function hasOwnKey(o, k) { return isObj(o) && Object.prototype.hasOwnProperty.call(o, k); }
function finiteOr(v, d) {
  if (v === null || v === undefined || v === '') return d;
  const n = Number(v);
  return Number.isFinite(n) ? n : d;
}
function intIn(v, min, max, d) { return Number.isInteger(v) && v >= min && v <= max ? v : d; }

function pictureRect(elW, elH, videoW, videoH) {
  const w = Math.max(0, finiteOr(elW, 0));
  const h = Math.max(0, finiteOr(elH, 0));
  const vw = finiteOr(videoW, 0);
  const vh = finiteOr(videoH, 0);
  if (!(vw > 0 && vh > 0 && w > 0 && h > 0)) return { left: 0, top: 0, width: w, height: h };
  const widthLimited = w * vh <= h * vw;
  const width = widthLimited ? w : (vw * h) / vh;
  const height = widthLimited ? (vh * w) / vw : h;
  return { left: (w - width) / 2, top: (h - height) / 2, width, height };
}

function layerRect(videoBox, containerBox, videoW, videoH) {
  const vb = isObj(videoBox) ? videoBox : {};
  const cb = isObj(containerBox) ? containerBox : {};
  const pr = pictureRect(vb.width, vb.height, videoW, videoH);
  return {
    left: finiteOr(vb.left, 0) - finiteOr(cb.left, 0) + pr.left,
    top: finiteOr(vb.top, 0) - finiteOr(cb.top, 0) + pr.top,
    width: pr.width,
    height: pr.height,
  };
}

function controlsLiftPx(o) {
  const p = isObj(o) ? o : {};
  if (!p.controlsVisible) return 0;
  const ph = Math.max(0, finiteOr(p.pictureH, 0));
  const handleY = finiteOr(p.handleTopY, NaN);
  const bottomY = finiteOr(p.pictureBottomY, NaN);
  const lift = Number.isFinite(handleY) && Number.isFinite(bottomY)
    ? bottomY - handleY + CONTROLS_GAP_PX
    : ph * CONTROLS_FALLBACK_RATIO;
  return Math.min(lift, ph * STACK_MAX_RATIO);
}

function stackBottomPx(o) {
  const p = isObj(o) ? o : {};
  const ph = Math.max(0, finiteOr(p.pictureH, 0));
  const pct = Math.min(Math.max(finiteOr(p.bottomPercent, 10), 0), 100);
  const base = (ph * pct) / 100;
  if (!p.controlsVisible) return base;
  return Math.max(base, controlsLiftPx(p));
}

// ---- 字幕位置可拖曳（plans/imt-lite-subtitle-drag.md；修訂 1 的 R3：比例一律相對「可停留範圍」）----
const SUB_POS_STORE_KEY = 'subPos';
const SUB_POS_SCHEMA = 1;
const SUB_POS_MAX = 20;
const SUB_POS_EDGE_PX = 4;
const SUB_POS_SCALE = 10000;
const LIVE_SAFE_BOTTOM_PX = 56;
const LIVE_POS_RATIO_MAX = 100;
const SUB_POS_KEY_RE = /^(?:live|pv)\|[a-z0-9.-]{1,253}$/;

function subPosKeyOf(kind, hostname) {
  if (kind !== 'live' && kind !== 'pv') return '';
  const key = `${kind}|${typeof hostname === 'string' ? hostname.toLowerCase() : ''}`;
  return SUB_POS_KEY_RE.test(key) ? key : '';
}

function subPosOf(e, key) {
  if (!isObj(e)) return null;
  const live = typeof key === 'string' && key.startsWith('live|');
  const ok = (v, lo, hi) => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;
  const M = LIVE_POS_RATIO_MAX;
  return (live ? ok(e.x, -M, M) && ok(e.b, -M, M) : ok(e.x, 0, 1) && ok(e.b, -1, 1)) ? { x: e.x, b: e.b } : null;
}

function subPosSites(raw) {
  const o = storedObjectOf(raw);
  return o && o.v === SUB_POS_SCHEMA && isObj(o.sites) ? o.sites : null;
}

function readSubPos(raw, key) {
  const sites = subPosSites(raw);
  if (!sites || typeof key !== 'string' || !SUB_POS_KEY_RE.test(key) || !hasOwnKey(sites, key)) return null;
  return subPosOf(sites[key], key);
}

function writeSubPos(raw, key, pos, now) {
  const sites = subPosSites(raw) || {};
  const out = Object.create(null);
  for (const k of Object.keys(sites)) {
    const p = SUB_POS_KEY_RE.test(k) ? subPosOf(sites[k], k) : null;
    if (p) out[k] = { x: p.x, b: p.b, at: finiteOr(sites[k].at, 0) };
  }
  if (typeof key === 'string' && SUB_POS_KEY_RE.test(key)) {
    const p = pos === null ? null : subPosOf(pos, key);
    if (pos === null) delete out[key];
    else if (p) out[key] = { x: p.x, b: p.b, at: finiteOr(now, 0) };
  }
  const keys = Object.keys(out);
  if (keys.length > SUB_POS_MAX) {
    keys.sort((a, b) => out[a].at - out[b].at);
    for (const k of keys.slice(0, keys.length - SUB_POS_MAX)) delete out[k];
  }
  return JSON.stringify({ v: SUB_POS_SCHEMA, sites: out });
}

function subPosFrame(o) {
  const p = isObj(o) ? o : {};
  const W = finiteOr(p.W, NaN);
  const H = finiteOr(p.H, NaN);
  if (!(W > 0 && H > 0)) return null;
  const a = isObj(p.area) ? p.area : { left: 0, top: 0, right: W, bottom: H };
  const area = { left: finiteOr(a.left, NaN), top: finiteOr(a.top, NaN), right: finiteOr(a.right, NaN), bottom: finiteOr(a.bottom, NaN) };
  const aw = area.right - area.left;
  const ah = area.bottom - area.top;
  return aw > 0 && ah > 0 ? { W, H, area, aw, ah } : null;
}

function subPosClamp(o) {
  const f = subPosFrame(o);
  if (!f) return null;
  const { H, area } = f;
  const m = SUB_POS_EDGE_PX;
  const bw = Math.max(0, finiteOr(o.boxW, 0));
  const bh = Math.max(0, finiteOr(o.boxH, 0));
  const mid = (area.left + area.right) / 2;
  const xlo = area.left + bw / 2 + m;
  const xhi = area.right - bw / 2 - m;
  const cx = xlo > xhi ? mid : Math.min(Math.max(finiteOr(o.cx, mid), xlo), xhi);
  const blo = Math.max(finiteOr(o.minBottom, -Infinity), H - area.bottom + m);
  const bhi = H - area.top - bh - m;
  const bottom = bhi < blo ? blo : Math.min(Math.max(finiteOr(o.bottom, blo), blo), bhi);
  return { cx, bottom };
}

function subPosRatio(cx, bottom, o) {
  const f = subPosFrame(o);
  if (!f || !Number.isFinite(cx) || !Number.isFinite(bottom)) return null;
  const r = (v) => Math.min(Math.max(Math.round(v * SUB_POS_SCALE) / SUB_POS_SCALE, 0), 1);
  return { x: r((cx - f.area.left) / f.aw), b: r((bottom - (f.H - f.area.bottom)) / f.ah) };
}

function subPosPixels(pos, o) {
  const f = subPosFrame(o);
  const p = subPosOf(pos);
  if (!f || !p) return null;
  return { cx: f.area.left + p.x * f.aw, bottom: f.H - f.area.bottom + p.b * f.ah };
}

// ---- 語音字幕拖出影片範圍（plans/imt-lite-live-caption-ux.md 設計 A）：比例相對錨點（字幕層＝影片可見矩形），可停留範圍可以大很多 ----

function subPosAnchorRatio(cx, bottom, o) {
  const f = subPosFrame(o);
  if (!f || !Number.isFinite(cx) || !Number.isFinite(bottom)) return null;
  const r = (v) => Math.round(v * SUB_POS_SCALE) / SUB_POS_SCALE;
  const x = r(cx / f.W);
  const b = r(bottom / f.H);
  return Math.abs(x) <= LIVE_POS_RATIO_MAX && Math.abs(b) <= LIVE_POS_RATIO_MAX ? { x, b } : null;
}

function subPosAnchorPixels(pos, o) {
  const f = subPosFrame(o);
  const p = subPosOf(pos, 'live|');
  if (!f || !p) return null;
  return { cx: p.x * f.W, bottom: p.b * f.H };
}

function subPosFitsY(o) {
  const f = subPosFrame(o);
  if (!f) return false;
  const bh = Math.max(0, finiteOr(o.boxH, 0));
  const b = finiteOr(o.bottom, NaN);
  return Number.isFinite(b) && b >= f.H - f.area.bottom + SUB_POS_EDGE_PX && b + bh <= f.H - f.area.top - SUB_POS_EDGE_PX;
}

const SUB_STACK_WIDTH_PCT = 92;

function subPosFits(o) {
  const f = subPosFrame(o);
  if (!f || !subPosFitsY(o)) return false;
  const bw = Math.max(0, finiteOr(o.boxW, 0));
  const cx = finiteOr(o.cx, NaN);
  return Number.isFinite(cx) && cx - bw / 2 >= f.area.left + SUB_POS_EDGE_PX && cx + bw / 2 <= f.area.right - SUB_POS_EDGE_PX;
}

function subPosAvoidBand(o) {
  const cx = finiteOr(o && o.cx, NaN);
  const bottom = finiteOr(o && o.bottom, NaN);
  const same = { cx, bottom };
  const f = subPosFrame(o);
  const band = o && isObj(o.band) ? o.band : null;
  if (!f || !band || !Number.isFinite(cx) || !Number.isFinite(bottom)) return same;
  const bw = Math.max(0, finiteOr(o.boxW, 0));
  const bh = Math.max(0, finiteOr(o.boxH, 0));
  const lo = f.H - finiteOr(band.bottom, NaN);
  const hi = lo + LIVE_SAFE_BOTTOM_PX;
  const l = finiteOr(band.left, NaN);
  const r = finiteOr(band.right, NaN);
  if (!Number.isFinite(lo) || !Number.isFinite(l) || !Number.isFinite(r)) return same;
  if (!(cx + bw / 2 > l && cx - bw / 2 < r && bottom + bh > lo && bottom < hi)) return same;
  const picks = [hi, lo - SUB_POS_EDGE_PX - bh].filter((b) => subPosFitsY({ ...o, bottom: b }));
  if (!picks.length) return same;
  picks.sort((a, b) => Math.abs(a - bottom) - Math.abs(b - bottom));
  return { cx, bottom: picks[0] };
}

function subPosPlace(o) {
  const c = subPosClamp(o);
  if (!c) return null;
  const a = subPosAvoidBand({ ...o, cx: c.cx, bottom: c.bottom });
  return subPosClamp({ ...o, cx: a.cx, bottom: a.bottom });
}

function subtitleFontPx(pictureW, fontPercent) {
  const w = Math.max(0, finiteOr(pictureW, 0));
  const pct = finiteOr(fontPercent, 100);
  return Math.round(w * BASE_FONT_RATIO * pct * 10 / 100) / 10;
}

function bgColorOf(bgOpacity) {
  const op = Math.min(Math.max(finiteOr(bgOpacity, 60), 0), 100);
  return `rgba(0, 0, 0, ${op / 100})`;
}

function siteHostOf(entry) {
  if (typeof entry !== 'string') return '';
  let s = entry.trim().toLowerCase();
  if (!s) return '';
  s = s.replace(/^[a-z][a-z0-9+.-]*:\/\//, '');
  s = s.split(/[/?#]/)[0];
  s = s.replace(/^[^@]*@/, '');
  s = s.replace(/:\d*$/, '');
  s = s.replace(/^\*\./, '').replace(/^\.+/, '').replace(/\.+$/, '');
  return /^[a-z0-9-]+(?:\.[a-z0-9-]+)*$/.test(s) ? s : '';
}

function siteDisabled(hostname, disabledSites) {
  const host = siteHostOf(hostname);
  if (!host || !Array.isArray(disabledSites)) return false;
  for (const e of disabledSites) {
    const d = siteHostOf(e);
    if (d && (host === d || host.endsWith(`.${d}`))) return true;
  }
  return false;
}

function styleView(o, d) {
  const x = isObj(o) ? o : {};
  return {
    fontPercent: intIn(x.fontPercent, 50, 200, d.fontPercent),
    color: typeof x.color === 'string' && COLOR_HEX_RE.test(x.color) ? x.color.toLowerCase() : d.color,
    bgOpacity: intIn(x.bgOpacity, 0, 100, d.bgOpacity),
  };
}

function settingsView(settings) {
  const s = isObj(settings) ? settings : {};
  const g = isObj(s.general) ? s.general : {};
  const sub = isObj(s.subtitles) ? s.subtitles : {};
  return {
    targetLang: TARGET_LANG_LIST.indexOf(g.targetLang) !== -1 ? g.targetLang : 'zh-TW',
    uiLang: typeof g.uiLang === 'string' && hasOwnKey(MESSAGES, g.uiLang) ? g.uiLang : '',
    displayMode: g.displayMode === 'translation' ? 'translation' : 'dual',
    translationOrder: g.translationOrder === 'source-first' ? 'source-first' : 'translation-first',
    disabledSites: Array.isArray(g.disabledSites) ? g.disabledSites.filter((x) => typeof x === 'string').slice(0, 500) : [],
    primeVideo: sub.primeVideo !== false,
    skipIfTargetLang: sub.skipIfTargetLang !== false,
    offsetMs: intIn(sub.offsetMs, -10000, 10000, 0),
    bottomPercent: intIn(sub.bottomPercent, 0, 40, 10),
    translation: styleView(sub.translation, DEFAULT_TRANSLATION_STYLE),
    source: styleView(sub.source, DEFAULT_SOURCE_STYLE),
    concurrency: Math.min(intIn(s.concurrency, 1, 16, 2), 4),
  };
}

function featureDecision(o) {
  const p = isObj(o) ? o : {};
  if (p.userEnabled === false) return { state: 'off', reason: 'user-off' };
  if (!isObj(p.view)) return { state: 'unknown', reason: 'settings-pending' };
  if (!p.view.primeVideo) return { state: 'off', reason: 'primevideo-off' };
  if (siteDisabled(p.hostname, p.view.disabledSites)) return { state: 'off', reason: 'site-disabled' };
  return { state: 'on', reason: 'enabled' };
}

function overlayDecision(o) {
  const p = isObj(o) ? o : {};
  if (p.dead) return { show: false, reason: 'error' };
  if (p.feature !== 'on') return { show: false, reason: p.feature === 'unknown' ? 'settings-pending' : 'disabled' };
  if (!p.playerOpen) return { show: false, reason: 'player-closed' };
  if (p.ad) return { show: false, reason: 'ad' };
  if (!p.hasCues) return { show: false, reason: 'no-subtitles' };
  if (p.skipped) return { show: false, reason: 'skipped' };
  if (p.alignHold) return { show: false, reason: 'align-unconfirmed' };
  if (p.native === 'off') return { show: false, reason: 'native-off' };
  if (p.schedState === 'stopped' && !p.hasAnyTranslation) return { show: false, reason: 'stopped' };
  if (!p.hostReady) return { show: false, reason: 'no-picture' };
  return { show: true, reason: 'active' };
}

function langTagFor(lang) {
  if (typeof lang === 'string' && hasOwnKey(LANG_TAG, lang)) return LANG_TAG[lang];
  return normalizeLang(lang);
}

function fontFamilyFor(tag) {
  return typeof tag === 'string' && hasOwnKey(FONT_BY_TAG, tag) ? FONT_BY_TAG[tag] : DEFAULT_FONT;
}

function cueLines(cue, translated, view, sourceLang) {
  const v = isObj(view) ? view : {};
  const srcText = cue && typeof cue === 'object' ? cueTextOf(cue) : '';
  const src = { role: 'source', text: srcText, lang: langTagFor(sourceLang) };
  if (typeof translated !== 'string' || translated.trim() === '') return srcText ? [src] : [];
  const tr = { role: 'translation', text: translated, lang: langTagFor(v.targetLang) };
  if (v.displayMode === 'translation' || !srcText) return [tr];
  return v.translationOrder === 'source-first' ? [src, tr] : [tr, src];
}

function cueActiveMsOf(active, tMs) {
  const t = Number(tMs);
  if (!Array.isArray(active) || active.length === 0 || !Number.isFinite(t)) return null;
  let best = null;
  for (const c of active) {
    if (!c || !Number.isFinite(c.begin)) continue;
    const ms = t - c.begin;
    if (best === null || ms > best) best = ms;
  }
  return best;
}

function toastKeyForStatus(st) {
  const s = isObj(st) ? st : {};
  if (s.state === 'stopped') {
    if (s.stopReason === 'auth') return 'badToken';
    if (s.stopReason === 'isolation') return 'isolationFailed';
    if (s.stopReason === 'claudeLogin' || s.stopReason === 'claudeMissing') return claudeIssueKey(s.stopReason);
    if (AI_STOP_REASONS.indexOf(s.stopReason) !== -1) return s.stopReason;
    if (s.stopReason === 'plamo') return 'plamoUnavailable';
    if (s.stopReason === 'google') return 'googleUnavailable';
    if (s.stopReason === 'scriptOld') return 'scriptTooOld';
    if (s.stopReason === 'unreachable' || s.stopReason === 'shutdown') return 'serverDown';
    return null;
  }
  if (s.state === 'partial') return 'partialFailed';
  if (s.state === 'translating') return 'translating';
  return null;
}

function settingsOutcome(o) {
  const p = isObj(o) ? o : {};
  if (!p.hasCredential) return { ok: false, issue: 'notPaired', retry: 'credential' };
  const status = finiteOr(p.status, 0);
  if (status === 401 || status === 403) return { ok: false, issue: 'badToken', retry: 'credential' };
  if (status === 200 && isObj(p.json) && isObj(p.json.settings)) return { ok: true };
  return { ok: false, issue: 'serverDown', retry: 'poll' };
}

function isPlausibleToken(s) {
  return typeof s === 'string' && /^[\x21-\x7e]{16,512}$/.test(s);
}

// ---- 網頁文字翻譯（純邏輯；plans/imt-lite-m3-webpage.md 設計第 4、5、7、8、10 節）：不碰網頁、時間由參數傳入 ----

const WEB_SYNC_PATH = '/translate/webpage';
const WEB_SUBMIT_PATH = '/translate/webpage/submit';
const WEB_POLL_PATH = '/translate/webpage/poll';
const WEB_RESULT_FIELD = 'items';
// 每批大小（plans/imt-lite-speed.md 項目 C）：一批的時間和輸出長度成正比（實測 8 段約 1.9 秒、20 段約 3.3 秒），批小一點第一批就早一點出來。
const WEB_BATCH_MAX_ITEMS = 8;
const WEB_BATCH_MAX_CHARS = 1600;
const WEB_BATCH_MAX_MARKS = 24;
const WEB_ITEM_MAX_CHARS = 4000;
const WEB_BATCH_ITEMS_LIMIT = 60;
const WEB_BATCH_CHARS_LIMIT = 20000;
const WEB_ACTIVE_UNTIL_MS = 2 * 60 * 60 * 1000;
const WEB_ACTIVE_HARD_MS = 12 * 60 * 60 * 1000;
const WEB_ACTIVE_MAX = 50;
const WEB_PAGE_BUDGET_CHARS = 100000;
const BALL_DRAG_THRESHOLD_PX = 5;
const BALL_EDGE_MARGIN_PX = 8;
const BALL_DEFAULT_TOP_PERCENT = 50;
const SETTINGS_CACHE_SCHEMA = 1;
const WEB_SCOPES = Object.freeze(['main', 'main-and-sidebar', 'all']);
const DEFAULT_WEBPAGE = Object.freeze({
  scope: 'main', continuous: true, autoTranslate: false, minChars: 2, immediateChars: 4999, translateToBottom: false,
});
const DEFAULT_FLOATING_BALL = Object.freeze({ enabled: true, side: 'right', opacity: 85, hiddenSites: Object.freeze([]) });

function normalizeWebText(s) {
  return typeof s === 'string' ? s.replace(/\s+/g, ' ').trim() : '';
}

const KANA_CLASS = '\\p{Script=Hiragana}\\p{Script=Katakana}\\u30fc\\uff70';
const SCRIPT_RUN_RE = new RegExp(
  `(\\p{Script=Han})|([${KANA_CLASS}])|(\\p{Script=Hangul})|(\\p{Script=Latin}+)`
  + `|([^\\P{L}\\p{Script=Han}${KANA_CLASS}\\p{Script=Hangul}\\p{Script=Latin}]+)`, 'gu');

function scriptStats(text) {
  const st = { han: 0, kana: 0, hangul: 0, latin: 0, other: 0, units: 0 };
  if (typeof text !== 'string' || text === '') return st;
  for (const m of text.matchAll(SCRIPT_RUN_RE)) {
    if (m[1]) st.han++;
    else if (m[2]) st.kana++;
    else if (m[3]) st.hangul++;
    else if (m[4]) st.latin++;
    else st.other++;
    st.units++;
  }
  return st;
}

const NON_LATIN_LANGS = new Set(['zh', 'ja', 'ko', 'ru', 'uk', 'be', 'bg', 'sr', 'mk', 'el', 'ar', 'fa', 'ur', 'he', 'yi',
  'hi', 'mr', 'ne', 'bn', 'pa', 'gu', 'ta', 'te', 'kn', 'ml', 'si', 'th', 'lo', 'km', 'my', 'ka', 'hy', 'am', 'mn']);

function primaryLangOf(tag) {
  return typeof tag === 'string' ? tag.trim().toLowerCase().split(/[-_]/)[0] : '';
}

function isTargetLanguageText(text, targetLang, langHint) {
  const st = scriptStats(text);
  if (st.units === 0) return false;
  const hint = primaryLangOf(langHint);
  if (targetLang === 'zh-TW' || targetLang === 'zh-CN') {
    if (st.kana > 0 || st.hangul > 0) return false;
    if (hint === 'ja') return false;
    return st.han * 2 >= st.units;
  }
  if (targetLang === 'ja') return st.kana > 0 && (st.kana + st.han) * 2 >= st.units;
  if (targetLang === 'ko') return st.hangul * 2 >= st.units;
  if (targetLang === 'en') {
    if (hint && hint !== 'en' && !NON_LATIN_LANGS.has(hint)) return false;
    return st.latin * 2 >= st.units;
  }
  return false;
}

const URL_ONLY_RE = /^https?:\/\/\S+$/i;
const MENTION_ONLY_RE = /^@[\p{L}\p{N}_.-]+$/u;
const HAS_LETTER_RE = /\p{L}/u;
const EMOJI_PARTS_RE = /[\p{Extended_Pictographic}\uFE0E\uFE0F\u200D\u{1F3FB}-\u{1F3FF}\u20E3\u{1F1E6}-\u{1F1FF}]/gu;

function webTextSkipReason(text, opts) {
  const o = isObj(opts) ? opts : {};
  const s = normalizeWebText(text);
  if (!s) return 'empty';
  if (Array.from(s).length < intIn(o.minChars, 1, 200, DEFAULT_WEBPAGE.minChars)) return 'short';
  if (URL_ONLY_RE.test(s)) return 'url';
  if (MENTION_ONLY_RE.test(s)) return 'mention';
  if (!HAS_LETTER_RE.test(s.replace(EMOJI_PARTS_RE, ''))) return 'no-letters';
  const target = TARGET_LANG_LIST.indexOf(o.targetLang) !== -1 ? o.targetLang : 'zh-TW';
  if (isTargetLanguageText(s, target, o.langHint)) return 'target-lang';
  return null;
}

// ---- 頁面標題（plans/imt-lite-web-page-title-context.md，A121＝a）----
const WEB_PAGE_TITLE_MAX_CHARS = 200;
const WEB_TITLE_CONTEXT_MAX_CHARS = 20;
const WEB_TITLE_CTRL_RE = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g;
const WEB_TITLE_UNREAD_RE = /^(?:[(（]\s*\d{1,3}\+?\s*[)）]\s*)+/;
function webPageTitleOf(raw) {
  if (typeof raw !== 'string') return '';
  let s = raw.replace(WEB_TITLE_CTRL_RE, ' ').replace(/\s+/g, ' ').trim().replace(WEB_TITLE_UNREAD_RE, '').trim();
  if (s.length > WEB_PAGE_TITLE_MAX_CHARS) {
    let cut = WEB_PAGE_TITLE_MAX_CHARS;
    const c = s.charCodeAt(cut - 1);
    if (c >= 0xd800 && c <= 0xdbff) cut--;
    s = s.slice(0, cut).trim();
  }
  return s;
}
function webTitleApplies(it) {
  if (!isObj(it) || typeof it.text !== 'string' || it.marks || it.units || it.frag === true || it.kind) return false;
  const n = Array.from(it.text.replace(/\s+/g, ' ').trim()).length;
  return n >= 1 && n <= WEB_TITLE_CONTEXT_MAX_CHARS;
}

function webItemChars(it) {
  if (typeof it.chars === 'number' && Number.isFinite(it.chars) && it.chars >= 0) return it.chars;
  return typeof it.text === 'string' ? it.text.length : 0;
}

function planWebBatches(items, opts) {
  const o = isObj(opts) ? opts : {};
  const maxItems = intIn(o.maxItems, 1, WEB_BATCH_ITEMS_LIMIT, WEB_BATCH_MAX_ITEMS);
  const maxChars = intIn(o.maxChars, 1, WEB_BATCH_CHARS_LIMIT, WEB_BATCH_MAX_CHARS);
  const maxMarks = intIn(o.maxMarks, 1, WEB_BATCH_ITEMS_LIMIT * WEB_MARK_MAX, WEB_BATCH_MAX_MARKS);
  const skipped = [];
  const urgentList = [];
  const normalList = [];
  for (const it of Array.isArray(items) ? items : []) {
    if (!isObj(it)) continue;
    const chars = webItemChars(it);
    if (chars > WEB_ITEM_MAX_CHARS) { skipped.push(it.id); continue; }
    const n = Number.isInteger(it.n) && it.n > 1 ? it.n : 1;
    const units = Number.isInteger(it.units) && it.units > 0 ? it.units : 0;
    const marks = units || (Number.isInteger(it.marks) && it.marks > 0 ? it.marks : 0);
    (it.urgent === true ? urgentList : normalList).push({ id: it.id, chars, n, marks, fmt: units ? 'u' : marks ? 'm' : '', alone: it.alone === true });
  }
  const batches = [];
  for (const [list, urgent] of [[urgentList, true], [normalList, false]]) {
    let cur = null;
    let count = 0;
    let marks = 0;
    let fmt = '';
    const close = () => {
      if (cur) batches.push(cur);
      cur = null;
      count = 0;
      marks = 0;
      fmt = '';
    };
    for (const x of list) {
      if (x.alone || x.chars > maxChars || x.n > maxItems || x.marks > maxMarks) {
        close();
        batches.push({ ids: [x.id], chars: x.chars, urgent });
        continue;
      }
      if (cur && (count + x.n > maxItems || cur.chars + x.chars > maxChars || marks + x.marks > maxMarks || (x.fmt && fmt && x.fmt !== fmt))) close();
      if (!cur) cur = { ids: [], chars: 0, urgent };
      cur.ids.push(x.id);
      cur.chars += x.chars;
      count += x.n;
      marks += x.marks;
      if (x.fmt) fmt = x.fmt;
    }
    close();
  }
  return { batches, skipped };
}

function matchWebItems(sent, res) {
  const list = Array.isArray(sent) ? sent : [];
  if (!Array.isArray(res) || res.length !== list.length) return null;
  const out = [];
  for (let k = 0; k < list.length; k++) {
    const r = res[k];
    const s = list[k];
    if (!isObj(r) || !isObj(s) || String(r.id) !== String(s.id) || typeof r.text !== 'string') return null;
    const o = r.fallback === true ? { id: s.id, text: r.text, fallback: true } : { id: s.id, text: r.text };
    if (r.inline === true && r.fallback !== true) o.inline = true;
    if (r.fallback === true && r.slow === true) o.slow = true;
    out.push(o);
  }
  return out;
}

function webSyncOutcome(raw) {
  const r = isObj(raw) ? raw : { status: 0, failure: 'network' };
  if (r.failure) return { ok: false, error: { kind: String(r.failure) } };
  const status = Number(r.status) || 0;
  if (status === 404) return { ok: false, error: { kind: 'outdated' } };
  if (status === 200 && isObj(r.json) && Array.isArray(r.json.items)) {
    const out = { ok: true, items: r.json.items, cached: r.xCache === 'HIT' };
    if (r.json.noInline === true) out.noInline = true;
    if (fallbackEngineOf(r.json)) out.fallback = fallbackEngineOf(r.json);
    return out;
  }
  const e = { kind: 'http', status, code: errorCodeOf(r.json) || '' };
  if (r.keyHash !== undefined) e.keyHash = r.keyHash;
  return { ok: false, error: e };
}

function webStopReasonOf(err) {
  return errorParts(err).kind === 'outdated' ? 'outdated' : stopReasonOf(err);
}

function classifyWebError(err) {
  return errorParts(err).kind === 'outdated' ? 'stop' : classifyError(err);
}

function shouldSplitWebBatch(err, itemCount) {
  return typeof itemCount === 'number' && itemCount > 1 && errorParts(err).code === 'INVALID_MODEL_JSON';
}

function isSameWebTranslation(src, tr) {
  return typeof src === 'string' && typeof tr === 'string' && src.trim() === tr.trim();
}

// ---- 僅譯文模式的原地換字：行內標記（plans/imt-lite-web-redesign.md 核心 2、修訂 2、3）----
const WEB_MARK_MAX = 60;
// 行內單位裡又夾格式、整個當一個可翻單位時（plans/yakuru-inline-nested-unit.md），PLaMo 的單位文字最多幾個字：伺服器切片時不可切，取 CALLER_LIMITS.webpage.maxChunkChars（400）的一半
const WEB_PLAMO_UNIT_MAX = 200;
// PLaMo 逾時後分句送，每筆的目標字數＝伺服器 plamo-translate.js 的 CALLER_LIMITS.webpage.maxChunkChars（plans/yakuru-web-backlog4.md 批 1）
const WEB_PLAMO_CHUNK_MAX = 400;
const WEB_MARK_TOKEN_RE = /⟦(\/?)(\d{1,3})⟧/g;
const WEB_MARK_CHAR_RE = /[⟦⟧]/;
const WEB_MARK_ESC_RE = /[〚〛]/;
const WEB_LETTER_RE = /\p{L}/u;

function webMarkEncode(tmpl, segs) {
  const list = Array.isArray(segs) ? segs.map((s) => String(s)) : [];
  if (list.length <= 1) return { text: list.length ? list[0] : '', marks: 0, esc: false };
  let esc = false;
  if (list.some((s) => WEB_MARK_CHAR_RE.test(s))) {
    if (list.some((s) => WEB_MARK_ESC_RE.test(s))) return null;
    esc = true;
  }
  const out = [];
  let gap = false;
  for (const tok of Array.isArray(tmpl) ? tmpl : []) {
    if (typeof tok !== 'number') { gap = true; continue; }
    if (gap && out.length) out.push(' ');
    gap = false;
    const s = esc ? list[tok].replace(/⟦/g, '〚').replace(/⟧/g, '〛') : list[tok];
    out.push(`⟦${tok + 1}⟧${s}⟦/${tok + 1}⟧`);
  }
  return { text: out.join(''), marks: list.length, esc };
}

function webMarkDecode(out, segs, esc, must) {
  const src = Array.isArray(segs) ? segs : [];
  const n = src.length;
  const s = String(out === undefined || out === null ? '' : out);
  const unesc = (x) => (esc ? x.replace(/〚/g, '⟦').replace(/〛/g, '⟧') : x);
  if (n <= 1) {
    const one = s.trim();
    return one ? [unesc(one)] : null;
  }
  const parts = [];
  let pos = 0;
  let expect = 1;
  let open = false;
  let lead = '';
  const re = new RegExp(WEB_MARK_TOKEN_RE.source, 'g');
  let m;
  while ((m = re.exec(s)) !== null) {
    const between = s.slice(pos, m.index);
    if (WEB_MARK_CHAR_RE.test(between) || Number(m[2]) !== expect) return null;
    if (m[1] !== '/') {
      if (open) return null;
      if (between.trim()) {
        if (parts.length) parts[parts.length - 1] += between;
        else lead += between;
      }
      parts.push('');
      open = true;
    } else {
      if (!open) return null;
      parts[parts.length - 1] += between;
      open = false;
      expect++;
    }
    pos = m.index + m[0].length;
  }
  if (open || expect !== n + 1) return null;
  const tail = s.slice(pos);
  if (WEB_MARK_CHAR_RE.test(tail)) return null;
  if (tail.trim()) parts[n - 1] += tail;
  if (lead) parts[0] = lead + parts[0];
  const res = parts.map((x) => unesc(x.trim()));
  const free = Array.isArray(must);
  let letters = 0;
  let kept = 0;
  for (let i = 0; i < n; i++) {
    if (!WEB_LETTER_RE.test(String(src[i]))) continue;
    letters++;
    if (res[i] !== '') { kept++; continue; }
    if (!free || must[i]) return null;
  }
  if (letters && !kept) return null;
  return res;
}

const WEB_CJK_CHAR_RE = /[⺀-⿟぀-ヿ㐀-䶿一-鿿豈-﫿]/;
const WEB_CJK_PUNCT_RE = /[　-〿！-／：-＠［-｀｛-･]/;
function webTightEdge(a, b) {
  const x = String(a === undefined || a === null ? '' : a).slice(-1);
  const y = String(b === undefined || b === null ? '' : b).charAt(0);
  if (!x || !y) return false;
  return WEB_CJK_PUNCT_RE.test(x) || WEB_CJK_PUNCT_RE.test(y) || (WEB_CJK_CHAR_RE.test(x) && WEB_CJK_CHAR_RE.test(y));
}

const WEB_DROP_MAX_CHARS = 30;
const WEB_DROP_MAX_WORDS = 4;
const WEB_DROP_MAX_CJK = 6;
function webMayDrop(text) {
  const s = normalizeWebText(text);
  if (s === '' || /[.!?。！？]/.test(s)) return false;
  const n = Array.from(s).length;
  if (WEB_CJK_CHAR_RE.test(s)) return n <= WEB_DROP_MAX_CJK;
  return n <= WEB_DROP_MAX_CHARS && s.split(' ').length <= WEB_DROP_MAX_WORDS;
}

function webMarkJoin(tmpl, segs) {
  const list = Array.isArray(segs) ? segs : [];
  const out = [];
  let gap = false;
  for (const tok of Array.isArray(tmpl) ? tmpl : []) {
    if (typeof tok !== 'number') { gap = true; continue; }
    const v = String(list[tok] === undefined ? '' : list[tok]);
    if (v === '') continue;
    if (gap && out.length && !webTightEdge(out[out.length - 1], v)) out.push(' ');
    gap = false;
    out.push(v);
  }
  return out.join('');
}

// ---- 行內元素重排（plans/imt-lite-web-inline-reorder.md；伺服器 webpage.js 的 splitInline／inlineOk）----
// 有原樣單位時另帶 asIs＝那些單位的編號（1 起算；plans/imt-lite-web-inline-keep.md）：Google 路徑的伺服器照它送 translate="no"、用和 webInlineDecode 同一套規則驗。

const WEB_CITE_MARK_RE = /^\[[^[\]]{0,20}\d{1,4}\]$/;
function webCiteMark(tag, texts) {
  if (String(tag).toUpperCase() !== 'SUP' || !Array.isArray(texts)) return false;
  return WEB_CITE_MARK_RE.test(texts.map((s) => String(s)).join('').replace(/\s+/g, ''));
}

// 公式樣的行內單位（plans/yakuru-formula-units.md）：O₂、N_A、10²³ mol⁻¹、¹²C、L^p、字母註腳 [a]。
const WEB_FORMULA_MAX = 48;
const WEB_FORMULA_WORDS = new Set(['mol', 'kg', 'cm', 'mm', 'nm', 'km', 'pm', 'ms', 'ns',
  'sin', 'cos', 'tan', 'cot', 'csc', 'log', 'ln', 'lg', 'exp', 'lim', 'rad', 'gcd', 'lcm', 'ker']);
function webFormulaUnit(nodes) {
  if (!Array.isArray(nodes) || nodes.length < 2) return false;
  let marked = false;
  let size = 0;
  for (const n of nodes) {
    if (!n || n.code) return false;
    const t = String(n.text);
    if (n.script || (!/\p{L}/u.test(t) && /\p{N}/u.test(t))) marked = true;
    size += Array.from(t.replace(/\s+/g, '')).length;
  }
  if (!marked || size > WEB_FORMULA_MAX) return false;
  const single = !nodes.some((n) => n.script) && nodes.some((n) => /\s/.test(String(n.text)));
  const chars = [];
  nodes.forEach((n, k) => { for (const ch of Array.from(String(n.text))) chars.push({ ch, k, script: n.script || false }); });
  let i = 0;
  while (i < chars.length) {
    if (!/\p{L}/u.test(chars[i].ch)) { i++; continue; }
    let j = i;
    while (j + 1 < chars.length && /\p{L}/u.test(chars[j + 1].ch) && !chars[j + 1].script === !chars[i].script) j++;
    const run = chars.slice(i, j + 1);
    if (run.some((c) => !/[\p{Script=Latin}\p{Script=Greek}\u00B5]/u.test(c.ch))) return false;
    if (run.length > 3 || (single && run.length > 1)) return false;
    if (run.length > 1 && !chars[i].script) {
      const big = run.filter((c) => /\p{Lu}|\p{Script=Greek}|\u00B5/u.test(c.ch)).length;
      const prev = chars[i - 1];
      const next = chars[j + 1];
      if (big === 0) {
        const word = run.map((c) => c.ch).join('');
        if (!WEB_FORMULA_WORDS.has(word) || !next || !next.script || next.k === chars[j].k || /\s/.test(next.ch)) return false;
      } else if (run.length === 3) {
        return false;
      } else {
        const tight = !!prev && !/\s/.test(prev.ch) && (prev.script || /\p{N}/u.test(prev.ch));
        const note = !!next && next.script === 'sup' && /^\d{1,3}$/.test(String(nodes[next.k].text).replace(/\s+/g, ''));
        if (note && !tight) return false;
      }
    }
    i = j + 1;
  }
  return true;
}

// ---- 句段（plans/yakuru-web-sentence-split.md）：僅譯文模式下文字節點超過 WEB_MARK_MAX 的段落，照句尾切成幾段各自送 ----
const WEB_SENT_ABBR = new Set(['dr', 'mr', 'mrs', 'ms', 'prof', 'st', 'no', 'vs', 'etc', 'inc', 'ltd', 'co', 'jr', 'sr', 'fig', 'al', 'cf',
  'approx', 'mt', 'gen', 'col', 'lt', 'sgt', 'capt', 'rev', 'vol', 'pp', 'ed', 'eds', 'est', 'ca',
  'jan', 'feb', 'mar', 'apr', 'jun', 'jul', 'aug', 'sep', 'sept', 'oct', 'nov', 'dec', 'gov', 'sen', 'rep', 'pres', 'maj', 'cmdr',
  'adm', 'ft', 'corp', 'bros', 'ch', 'sec', 'figs', 'op', 'fl', 'lit', 'nos', 'eq', 'nr', 'str', 'ibid', 'viz', 'resp', 'incl',
  'trans', 'esp', 'calif', 'messrs', 'assn',
  'sog', 'vgl', 'inkl', 'zzgl', 'evtl', 'ggf', 'bzgl', 'engl', 'lat', 'geb', 'gest',
  'им', 'ул', 'пл', 'проф', 'акад', 'св', 'см', 'др', 'тыс']);
const WEB_SENT_END_RE = /([.!?。！？]+)(["'”’)\]」』）]*)$/;
const WEB_SENT_STOP_RE = new RegExp(WEB_SENT_END_RE.source.replace(/\$$/, '(\\s*)'), 'g');

function webSentAbbr(word) {
  const len = Array.from(word).length;
  if (len === 0) return false;
  return len === 1 || WEB_SENT_ABBR.has(word.toLowerCase()) || (/^\p{Lu}/u.test(word) && len <= 4);
}

function webSentEnd(text, next, gap) {
  const t = String(text).replace(/\s+$/, '');
  const m = WEB_SENT_END_RE.exec(t);
  if (!m) return false;
  if (/[。！？]/.test(m[1])) return true;
  if (!gap || /^[\p{Ll}\p{N}]/u.test(String(next).trimStart())) return false;
  if (m[1] !== '.') return true;
  const w = (/[\p{L}\p{N}.]+$/u.exec(t.slice(0, m.index)) || [''])[0];
  if (/^\p{N}{1,2}$/u.test(w)) return false;
  if (w.indexOf('.') !== -1 && w.length <= 6) return false;
  return !webSentAbbr(w.split('.').pop());
}

function webSentChunks(text, max) {
  const s = String(text);
  const parts = [];
  const tmpl = [];
  let cur = '';
  let gapBefore = '';
  let gap = '';
  let from = 0;
  const close = () => {
    if (gapBefore && parts.length) tmpl.push(' ');
    tmpl.push(parts.length);
    parts.push(cur);
  };
  const add = (sentence, gapAfter) => {
    if (cur && cur.length + gap.length + sentence.length <= max) cur += gap + sentence;
    else {
      if (cur) { close(); gapBefore = gap; }
      cur = sentence;
    }
    gap = gapAfter;
  };
  for (const m of s.matchAll(WEB_SENT_STOP_RE)) {
    const end = m.index + m[1].length + m[2].length;
    const next = end + m[3].length;
    if (next >= s.length || !webSentEnd(s.slice(from, end), s.slice(next, next + 8), m[3])) continue;
    add(s.slice(from, end), m[3]);
    from = next;
  }
  if (from < s.length) add(s.slice(from), '');
  if (cur) close();
  return parts.length >= 2 ? { parts, tmpl } : null;
}

// 每句一段、不把相鄰的句子併起來（plans/yakuru-web-sentence-split.md「使用者意見後的調整」）。stat（可省略）填 { soft, gap }：用到逗號類、空白切點的次數
function webSentencePieces(texts, tmpl, info, stat0) {
  const stat = isObj(stat0) ? stat0 : {};
  stat.soft = 0;
  stat.gap = 0;
  const n = Array.isArray(texts) ? texts.length : 0;
  if (n < 2 || !Array.isArray(info) || info.length !== n || !Array.isArray(tmpl)) return null;
  const gapAfter = new Array(n).fill(false);
  let last = -1;
  for (const tok of tmpl) {
    if (typeof tok === 'number') last = tok;
    else if (last >= 0 && last < n) gapAfter[last] = true;
  }
  const sent = new Set();
  const soft = [];
  const gap = [];
  for (let i = 0; i < n - 1; i++) {
    if (info[i].cite) continue;
    let k = i + 1;
    while (k < n && info[k].cite) k++;
    if (k >= n || info[k - 1].top === info[k].top) continue;
    let sp = false;
    for (let j = i; j < k; j++) if (gapAfter[j]) sp = true;
    const t = String(texts[i]);
    if (webSentEnd(t, texts[k], sp)) sent.add(k);
    else if ((sp && /[,;:]\s*$/.test(t)) || /[，；：]\s*$/.test(t)) soft.push(k);
    else if (sp) gap.push(k);
  }
  const bounds = [0, ...[...sent].sort((a, b) => a - b), n];
  let segs = [];
  for (let b = 0; b < bounds.length - 1; b++) {
    let s = bounds[b];
    const e = bounds[b + 1];
    while (e - s > WEB_MARK_MAX) {
      const pick = (list) => { let c = -1; for (const x of list) if (x > s && x < e && x <= s + WEB_MARK_MAX) c = x; return c; };
      let c = pick(soft);
      if (c >= 0) stat.soft++;
      else { c = pick(gap); if (c >= 0) stat.gap++; }
      if (c < 0) return null;
      segs.push([s, c]);
      s = c;
    }
    segs.push([s, e]);
  }
  const wordy = ([s, e]) => { for (let i = s; i < e; i++) if (!info[i].cite && WEB_LETTER_RE.test(String(texts[i]))) return true; return false; };
  const out = [];
  for (const sg of segs) {
    const prev = out[out.length - 1];
    if (prev && !wordy(sg) && sg[1] - prev[0] <= WEB_MARK_MAX) { prev[1] = sg[1]; continue; }
    out.push(sg.slice());
  }
  if (out.length >= 2 && !wordy(out[0]) && out[1][1] - out[0][0] <= WEB_MARK_MAX) out.splice(0, 2, [out[0][0], out[1][1]]);
  segs = out;
  if (segs.length < 2) return null;
  let at = 0;
  for (const [s, e] of segs) {
    if (s !== at || e <= s || e - s > WEB_MARK_MAX) return null;
    at = e;
  }
  return at === n ? segs : null;
}

function webInlineEncode(tmpl, segs, unitOf) {
  const list = Array.isArray(segs) ? segs.map((s) => String(s)) : [];
  const of = Array.isArray(unitOf) ? unitOf : [];
  let esc = false;
  if (list.some((s) => WEB_MARK_CHAR_RE.test(s))) {
    if (list.some((s) => WEB_MARK_ESC_RE.test(s))) return null;
    esc = true;
  }
  let out = '';
  let gap = false;
  let open = -1;
  let units = 0;
  for (const tok of Array.isArray(tmpl) ? tmpl : []) {
    if (typeof tok !== 'number') { gap = true; continue; }
    const u = Number.isInteger(of[tok]) && of[tok] >= 0 ? of[tok] : -1;
    if (open !== -1 && u !== open) { out += `⟦/${open + 1}⟧`; open = -1; }
    if (gap && out) out += ' ';
    gap = false;
    if (u !== -1 && open === -1) {
      if (u !== units) return null;
      out += `⟦${u + 1}⟧`;
      open = u;
      units++;
    }
    out += esc ? list[tok].replace(/⟦/g, '〚').replace(/⟧/g, '〛') : list[tok];
  }
  if (open !== -1) out += `⟦/${open + 1}⟧`;
  return { text: out, units, esc };
}

function webInlineSplit(text, n, strict) {
  const s = String(text);
  if (!Number.isInteger(n) || n < 1) return null;
  const units = new Array(n).fill(null);
  const free = [];
  const order = [];
  let pos = 0;
  let open = 0;
  let openAt = 0;
  const re = new RegExp(WEB_MARK_TOKEN_RE.source, 'g');
  let m;
  while ((m = re.exec(s)) !== null) {
    if (WEB_MARK_CHAR_RE.test(s.slice(pos, m.index))) return null;
    const num = Number(m[2]);
    if (m[2] !== String(num)) return null;
    if (m[1] !== '/') {
      if (open) return null;
      if (num < 1 || num > n || units[num - 1] !== null) return null;
      if (strict && num !== order.length + 1) return null;
      free.push(s.slice(pos, m.index));
      open = num;
      openAt = m.index + m[0].length;
    } else {
      if (!open || num !== open) return null;
      units[open - 1] = s.slice(openAt, m.index);
      order.push(open);
      open = 0;
    }
    pos = m.index + m[0].length;
  }
  const tail = s.slice(pos);
  if (open || order.length !== n || WEB_MARK_CHAR_RE.test(tail)) return null;
  free.push(tail);
  if (strict && units.some((u) => u.trim() === '')) return null;
  return { units, free, order };
}

const WEB_INLINE_PROSE_RE = /[\p{L}\p{N}\p{Sm}]/u;
function webInlineFindOwn(own, raw) {
  const chars = Array.from(String(own).replace(/\s+/g, ''));
  if (!chars.length) return null;
  const m = new RegExp(chars.map((c) => c.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')).join('\\s*'), 'u').exec(String(raw));
  return m ? [m.index, m[0].length] : null;
}
const WEB_INLINE_BRACKETED_RE = /^[[(（［〔【][^[\]()（）［］〔〕【】。．！？!?]{1,24}[\])）］〕】]$/u;
function webInlineSwallowed(own, raw) {
  if (webInlineFindOwn(own, raw)) return false;
  const r = String(raw).trim();
  if (!WEB_LETTER_RE.test(r)) return false;
  return !(WEB_INLINE_BRACKETED_RE.test(String(own).trim()) && WEB_INLINE_BRACKETED_RE.test(r));
}

function webInlineDecode(out, src, esc, keep) {
  const o = String(out === undefined || out === null ? '' : out);
  const from = String(src === undefined || src === null ? '' : src);
  if (o.length > WEB_ITEM_MAX_CHARS) return null;
  const n = (from.match(/⟦\d{1,3}⟧/g) || []).length;
  const a = webInlineSplit(from, n, true);
  const b = webInlineSplit(o, n, false);
  if (!a || !b) return null;
  if (a.units.some((u, i) => WEB_LETTER_RE.test(u) && b.units[i].trim() === '')) return null;
  const un =(x) => (esc ? x.replace(/〚/g, '⟦').replace(/〛/g, '⟧') : x);
  const free = b.free.slice();
  const units = new Array(n);
  const shown = [];
  let swallowed = false;
  b.order.forEach((num, j) => {
    const raw = b.units[num - 1];
    const own = a.units[num - 1].trim();
    const asIs = !WEB_LETTER_RE.test(own) || !!(keep && keep[num - 1]);
    const hit = asIs ? webInlineFindOwn(own, raw) : null;
    if (hit) {
      free[j] += raw.slice(0, hit[0]);
      free[j + 1] = raw.slice(hit[0] + hit[1]) + free[j + 1];
    } else {
      if (asIs && webInlineSwallowed(own, raw)) swallowed = true;
      const lead = /^\s*/.exec(raw)[0];
      const trail = lead.length === raw.length ? '' : /\s*$/.exec(raw)[0];
      free[j] += lead;
      free[j + 1] = trail + free[j + 1];
    }
    units[num - 1] = un(asIs ? own : raw.trim());
    shown.push(units[num - 1]);
  });
  if (swallowed) return null;
  if (a.free.some((f) => WEB_LETTER_RE.test(f) && !webMayDrop(f)) && !WEB_INLINE_PROSE_RE.test(free.join(''))) return null;
  const flow = [];
  let text = '';
  for (let j = 0; j <= n; j++) {
    let f = un(free[j].replace(/\s+/g, ' '));
    const prev = j > 0 ? shown[j - 1] : '';
    const next = j < n ? shown[j] : '';
    if (f.charAt(0) === ' ' && (!prev || webTightEdge(prev, f.trim() || next))) f = f.slice(1);
    if (f.slice(-1) === ' ' && (!next || webTightEdge(f.trim() || prev, next))) f = f.slice(0, -1);
    if (f !== '') { flow.push({ s: f }); text += f; }
    if (j < n) { flow.push({ u: b.order[j] - 1 }); text += shown[j]; }
  }
  return { flow, units, text };
}

const WEB_KIND_MAX_CHARS = 30;
const WEB_KIND_LEVELS = 12;
const WEB_KIND_BUTTON_TAGS = new Set(['BUTTON', 'SUMMARY']);
const WEB_KIND_LABEL_TAGS = new Set(['LABEL', 'LEGEND', 'TH', 'DT', 'CAPTION', 'OPTION']);
const WEB_KIND_HEADING_TAGS = new Set(['H1', 'H2', 'H3', 'H4', 'H5', 'H6']);
const WEB_KIND_NAV_TAGS = new Set(['NAV', 'HEADER', 'FOOTER']);
const WEB_KIND_BREADCRUMB_RE = /breadcrumb/i;

function webKindShort(text) {
  const s = normalizeWebText(text);
  return s !== '' && Array.from(s).length <= WEB_KIND_MAX_CHARS;
}

function webKindOf(info) {
  const o = isObj(info) ? info : {};
  if (!webKindShort(o.text)) return undefined;
  let label = false;
  let heading = false;
  let nav = false;
  for (const e of (Array.isArray(o.chain) ? o.chain : []).slice(0, WEB_KIND_LEVELS)) {
    if (!isObj(e)) continue;
    const tag = String(e.tag || '').toUpperCase();
    const role = String(e.role || '').trim().toLowerCase();
    if (WEB_KIND_BUTTON_TAGS.has(tag) || role === 'button') return 'button';
    if (WEB_KIND_LABEL_TAGS.has(tag)) label = true;
    else if (WEB_KIND_HEADING_TAGS.has(tag) || role === 'heading') heading = true;
    else if (WEB_KIND_NAV_TAGS.has(tag) || role === 'navigation' || e.link === true
      || WEB_KIND_BREADCRUMB_RE.test(String(e.cls || '')) || WEB_KIND_BREADCRUMB_RE.test(String(e.label || ''))) nav = true;
  }
  if (label) return 'label';
  if (heading) return 'heading';
  return nav ? 'nav' : undefined;
}

// ---- 輸入框的提示字（placeholder；plans/imt-lite-web-embedded.md 第 2 項）----
const WEB_PH_SKIP_TYPES = new Set(['password', 'hidden', 'checkbox', 'radio', 'file', 'submit', 'button', 'reset', 'image', 'range', 'color',
  'date', 'datetime-local', 'month', 'week', 'time']);

function webPlaceholderWanted(meta) {
  if (!isObj(meta)) return false;
  const tag = String(meta.tag || '').toUpperCase();
  if (tag !== 'INPUT' && tag !== 'TEXTAREA') return false;
  if (typeof meta.placeholder !== 'string' || normalizeWebText(meta.placeholder) === '') return false;
  if (tag === 'INPUT') {
    for (const v of [meta.type, meta.typeProp]) {
      if (WEB_PH_SKIP_TYPES.has(String(v == null ? '' : v).trim().toLowerCase())) return false;
    }
  }
  for (const t0 of String(meta.autocomplete == null ? '' : meta.autocomplete).toLowerCase().split(/\s+/)) {
    if (t0.indexOf('password') !== -1 || t0.indexOf('cc-') === 0 || t0 === 'one-time-code') return false;
  }
  for (const v of [meta.name, meta.id, meta.placeholder, meta.ariaLabel]) if (looksSensitiveName(v)) return false;
  return true;
}

const WEB_ICON_TEXT_MAX = 40;
const WEB_ICON_CLASS_RE = /^material-(?:icons|symbols)(?:-[a-z0-9-]+)?$/;
const WEB_ICON_FAMILY_RE = /^(?:material icons|material symbols|font ?awesome|icomoon|ionicons|glyphicons|bootstrap-icons|dashicons|octicons|remixicon|themify|fontello|typicons|linearicons|simple-line-icons|swiper-icons)(?![a-z])/;

function webIconClass(cls) {
  const s = String(cls == null ? '' : cls).toLowerCase();
  if (s.indexOf('material-') === -1) return false;
  return s.split(/\s+/).some((c) => WEB_ICON_CLASS_RE.test(c));
}

function webIconFamily(fontFamily) {
  const first = String(fontFamily == null ? '' : fontFamily).split(',')[0].trim().replace(/^["']+|["']+$/g, '').trim().toLowerCase();
  return first !== '' && WEB_ICON_FAMILY_RE.test(first);
}

function webIconTextShape(text) {
  const s = String(text == null ? '' : text).trim();
  return s.length > 0 && s.length <= WEB_ICON_TEXT_MAX && /^[A-Za-z0-9_\- ]+$/.test(s);
}

function isTransparentColor(c) {
  const s = String(c || '').trim().toLowerCase();
  if (s === 'transparent') return true;
  const m = /^([a-z][a-z0-9-]*)\((.*)\)$/.exec(s);
  if (!m) return false;
  const isZero = (v) => /^[+-]?(?:0+(?:\.0*)?|\.0+)%?$/.test(String(v).trim());
  const slash = m[2].lastIndexOf('/');
  if (slash !== -1) return isZero(m[2].slice(slash + 1));
  if (!/^(?:rgba?|hsla?)$/.test(m[1])) return false;
  const parts = m[2].split(',');
  return parts.length === 4 && isZero(parts[3]);
}

const WEB_TR_MIN_CONTRAST = 3;

function webColorRgba(c) {
  const s = String(c || '').trim().toLowerCase();
  const alpha = (x) => (x === undefined ? 1 : (/%$/.test(x) ? parseFloat(x) / 100 : parseFloat(x)));
  let m = /^rgba?\((.*)\)$/.exec(s);
  let v = null;
  if (m) {
    const p = m[1].split(/[\s,/]+/).filter(Boolean);
    v = [...p.slice(0, 3).map((x) => (/%$/.test(x) ? parseFloat(x) * 2.55 : parseFloat(x))), alpha(p[3])];
  } else if ((m = /^color\(srgb\s+(.*)\)$/.exec(s))) {
    const p = m[1].split(/[\s/]+/).filter(Boolean);
    v = [...p.slice(0, 3).map((x) => parseFloat(x) * 255), alpha(p[3])];
  }
  return v && v.length === 4 && v.every(Number.isFinite) ? v : null;
}

function webColorRgb(c) {
  const v = webColorRgba(c);
  return v ? v.slice(0, 3) : null;
}

function webContrastRatio(a, b) {
  const lum = (rgb) => {
    const [r, g, bl] = rgb.map((x) => {
      const c = Math.min(Math.max(x, 0), 255) / 255;
      return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const x = webColorRgb(a);
  const y = webColorRgb(b);
  if (!x || !y) return null;
  const [hi, lo] = [lum(x), lum(y)].sort((p, q) => q - p);
  return (hi + 0.05) / (lo + 0.05);
}

function shouldCopyTrColor(src, bg, inherited, ownBg) {
  if (!src || isTransparentColor(src)) return false;
  const c = bg === null ? null : webContrastRatio(src, bg);
  if (c === null) return !ownBg || isTransparentColor(inherited);
  if (c >= WEB_TR_MIN_CONTRAST) return true;
  const ci = isTransparentColor(inherited) ? null : webContrastRatio(inherited, bg);
  return !(ci !== null && ci >= WEB_TR_MIN_CONTRAST);
}

function webStopMessageKey(reason) {
  if (reason === 'outdated') return 'serverOutdated';
  if (reason === 'auth') return 'badToken';
  if (reason === 'isolation') return 'isolationFailed';
  if (reason === 'claudeLogin' || reason === 'claudeMissing') return claudeIssueKey(reason);
  if (AI_STOP_REASONS.indexOf(reason) !== -1) return reason;
  if (reason === 'plamo') return 'plamoUnavailable';
  if (reason === 'google') return 'googleUnavailable';
  if (reason === 'scriptOld') return 'scriptTooOld';
  if (reason === 'unreachable' || reason === 'shutdown') return 'serverDown';
  return null;
}

function createWebSender(deps) {
  const d = deps || {};
  const transport = isObj(d.transport) ? d.transport : null;
  const request = d.request;
  const syncPath = ticketPathOr(d.syncPath, WEB_SYNC_PATH);
  const syncTimeoutMs = Number.isFinite(d.syncTimeoutMs) && d.syncTimeoutMs > 0 ? d.syncTimeoutMs : TRANSLATE_TIMEOUT_MS;

  function sendSync(body, onDone) {
    let finished = false;
    const cb = (raw) => {
      if (finished) return;
      finished = true;
      onDone(webSyncOutcome(raw));
    };
    try {
      return request(syncPath, body, syncTimeoutMs, cb);
    } catch (_) {
      cb({ status: 0, failure: 'network' });
      return null;
    }
  }

  function send(body, opts) {
    let dead = false;
    let inner = null;
    let rejectNow = null;
    const promise = new Promise((resolve, reject) => {
      rejectNow = reject;
      const done = (out, via) => {
        if (dead) { reject({ kind: 'abort' }); return; }
        if (out.ok) {
          const v = out.noInline === true ? { items: out.items, cached: out.cached === true, via, noInline: true } : { items: out.items, cached: out.cached === true, via };
          if (fallbackEngineOf(out)) v.fallback = fallbackEngineOf(out);
          resolve(v);
        }
        else reject(out.error);
      };
      const viaSync = () => { inner = sendSync(body, (out) => done(out, 'sync')); };
      if (!transport || transport.supported() === false) { viaSync(); return; }
      const onProgress = opts && typeof opts.onProgress === 'function' ? opts.onProgress : null;
      const tk = transport.send(body, onProgress
        ? { urgent: !!(opts && opts.urgent), onProgress: (p) => { if (!dead) onProgress(p); } }
        : { urgent: !!(opts && opts.urgent) });
      inner = tk;
      tk.promise.then((res) => {
        if (isObj(res) && Array.isArray(res.items)) done({ ok: true, items: res.items, cached: res.cached, noInline: res.noInline === true, fallback: fallbackEngineOf(res) }, 'ticket');
        else done({ ok: false, error: { kind: 'http', status: 200, code: '' } }, 'ticket');
      }, (err) => {
        const e = isObj(err) ? err : { kind: 'network' };
        if (e.kind === 'unsupported' && !dead) { viaSync(); return; }
        done({ ok: false, error: e }, 'ticket');
      });
    });
    return {
      promise,
      abort: () => {
        if (dead) return;
        dead = true;
        rejectNow({ kind: 'abort' });
        try { if (inner && typeof inner.abort === 'function') inner.abort(); } catch (_) { }
      },
      promote: () => {
        if (dead) return;
        try { if (inner && typeof inner.promote === 'function') inner.promote(); } catch (_) { }
      },
    };
  }

  return { send };
}

const WEB_ORIGIN_RE = /^https?:\/\/[^\s/?#@\\]+$/;

function isWebOrigin(o) {
  return typeof o === 'string' && o.length <= 300 && WEB_ORIGIN_RE.test(o);
}

function storedObjectOf(raw) {
  const v = typeof raw === 'string' ? (raw === '' ? null : parseJsonSafe(raw)) : raw;
  return isObj(v) ? v : null;
}

function capActiveSites(entries) {
  const kept = entries.length > WEB_ACTIVE_MAX
    ? entries.slice().sort((a, b) => b[1].until - a[1].until).slice(0, WEB_ACTIVE_MAX)
    : entries;
  const out = {};
  for (const [k, v] of kept) out[k] = v;
  return out;
}

function parseActiveSites(raw) {
  const src = storedObjectOf(raw);
  const entries = [];
  if (src) {
    for (const k of Object.keys(src)) {
      const e = src[k];
      if (!isWebOrigin(k) || !isObj(e)) continue;
      if (typeof e.until !== 'number' || !Number.isFinite(e.until)) continue;
      if (typeof e.hardUntil !== 'number' || !Number.isFinite(e.hardUntil)) continue;
      entries.push([k, { until: e.until, hardUntil: e.hardUntil }]);
    }
  }
  return capActiveSites(entries);
}

function activeEntryValid(e, now) {
  return !!e && now < e.until && now < e.hardUntil;
}

function activeSitesHas(raw, origin, now) {
  if (!isWebOrigin(origin) || typeof now !== 'number' || !Number.isFinite(now)) return false;
  const sites = parseActiveSites(raw);
  return hasOwnKey(sites, origin) && activeEntryValid(sites[origin], now);
}

function activeSitesPrune(raw, now) {
  const sites = parseActiveSites(raw);
  if (typeof now !== 'number' || !Number.isFinite(now)) return sites;
  const out = {};
  for (const k of Object.keys(sites)) if (activeEntryValid(sites[k], now)) out[k] = sites[k];
  return out;
}

function activeSitesAdd(raw, origin, now) {
  const sites = activeSitesPrune(raw, now);
  if (!isWebOrigin(origin) || typeof now !== 'number' || !Number.isFinite(now)) return sites;
  const old = hasOwnKey(sites, origin) ? sites[origin] : null;
  sites[origin] = old
    ? { until: now + WEB_ACTIVE_UNTIL_MS, hardUntil: old.hardUntil }
    : { until: now + WEB_ACTIVE_UNTIL_MS, hardUntil: now + WEB_ACTIVE_HARD_MS };
  return capActiveSites(Object.entries(sites));
}

function activeSitesRemove(raw, origin) {
  const sites = parseActiveSites(raw);
  if (typeof origin === 'string' && hasOwnKey(sites, origin)) delete sites[origin];
  return sites;
}

function createPageBudget(opts) {
  const o = isObj(opts) ? opts : {};
  const limit = Number.isInteger(o.limit) && o.limit > 0 ? o.limit : WEB_PAGE_BUDGET_CHARS;
  let used = 0;
  let paused = false;
  return {
    add(chars) {
      const n = Number(chars);
      if (Number.isFinite(n) && n > 0) used += n;
      if (used > limit) paused = true;
      return paused;
    },
    paused: () => paused,
    used: () => used,
    resume() {
      used = 0;
      paused = false;
    },
  };
}

// ---- 框架（iframe）裡的網頁翻譯（plans/imt-lite-web-embedded.md 第 4 項、修訂 2、3、5）----
const {
  FRAME_SESS_PREFIX, FRAME_MAX, FRAME_MIN_PX, FRAME_STALE_MS, FRAME_RESIZE_MS, FRAME_SID_RE, FRAME_CAPS,
  FRAME_LARGE_RATIO, FRAME_NULL_SID,
  isFrameSid, isFrameSlot, frameSessKey, frameSizeOk, frameAreaOk, frameCapsOf, frameCapsHas, frameMsg, frameMsgOf,
  parseFrameSession, frameSessionLive, frameTopOrigin, isChatPath,
} = frameProto();
const FRAME_STAT_PREFIX = 'webFrameStat:';
const FRAME_NOTICE_PREFIX = 'webFrameNotice:';
const FRAME_INDEX_KEY = 'webFrameIdx';
const FRAME_BUDGET_CHARS = 20000;
const FRAME_POLL_MS = 1000;
const FRAME_BEAT_MS = 30 * 1000;
const FRAME_LATE_MS = FRAME_STALE_MS / 2;
const FRAME_SID_RESEND_MS = [400, 1500, 4000];
const FRAME_STAT_POLL_MS = 5000;
const FRAME_OLD_MS = 24 * 60 * 60 * 1000;
const FRAME_INDEX_MAX = 40;
const FRAME_STATES = ['on', 'paused', 'halted', 'error', 'off'];

function frameStatKey(sid, n) { return `${FRAME_STAT_PREFIX}${sid}:${n}`; }

// ---- 同源大框架裡按 Alt+A（A126；plans/yakuru-frame-features.md「Codex 計畫審查後的修訂」2）----
const FRAME_TOGGLE_PREFIX = 'webFrameToggle:';
const FRAME_TOP_ATTR = 'data-yakuru-top';
const FRAME_TOGGLE_SEEN_MAX = 32;
const FRAME_TOGGLE_FRESH_MS = Math.max(...FRAME_SID_RESEND_MS);

function parseFrameToggle(raw) {
  const o = storedObjectOf(raw);
  if (!o || !isFrameSid(o.nonce) || !isFrameSid(o.topId) || typeof o.frameHref !== 'string' || o.frameHref === '') return null;
  if (typeof o.ts !== 'number' || !Number.isFinite(o.ts)) return null;
  return { nonce: o.nonce, topId: o.topId, frameHref: o.frameHref, ts: o.ts };
}

function frameToggleFresh(proof, now) {
  return !!proof && now - proof.ts >= 0 && now - proof.ts <= FRAME_TOGGLE_FRESH_MS;
}

function frameProto() {
  const FRAME_SESS_PREFIX = 'webFrameSess:';
  const FRAME_MAX = 6;
  const FRAME_MIN_PX = 40;
  const FRAME_STALE_MS = 2 * 60 * 1000;
  const FRAME_RESIZE_MS = 250;
  const FRAME_SID_RE = /^[0-9a-f]{32}$/;
  const FRAME_CAPS = ['caps', 'toggle'];
  const FRAME_LARGE_RATIO = 0.5;
  const FRAME_NULL_SID = '0'.repeat(32);
  const FRAME_CAP_RE = /^[a-z0-9-]{1,24}$/;
  const FRAME_CAPS_MAX = 16;
  const ORIGIN_RE = /^https?:\/\/[^\s/?#@\\]+$/;

  function isObj(v) { return v !== null && typeof v === 'object' && !Array.isArray(v); }
  function isWebOrigin(o) { return typeof o === 'string' && o.length <= 300 && ORIGIN_RE.test(o); }
  function storedObj(raw) {
    let v = raw;
    if (typeof raw === 'string') {
      if (raw === '') return null;
      try { v = JSON.parse(raw); } catch (_) { return null; }
    }
    return isObj(v) ? v : null;
  }

  function isFrameSid(s) { return typeof s === 'string' && FRAME_SID_RE.test(s); }
  function isFrameSlot(n) { return Number.isInteger(n) && n >= 1 && n <= FRAME_MAX; }
  function frameSessKey(sid) { return FRAME_SESS_PREFIX + sid; }
  function frameSizeOk(w, h) { return Number(w) >= FRAME_MIN_PX && Number(h) >= FRAME_MIN_PX; }
  function frameAreaOk(fw, fh, tw, th) {
    const v = [fw, fh, tw, th].map(Number);
    if (!v.every((x) => Number.isFinite(x) && x > 0) || !frameSizeOk(v[0], v[1])) return false;
    return Math.min(v[0], v[2]) * Math.min(v[1], v[3]) >= v[2] * v[3] * FRAME_LARGE_RATIO;
  }

  function frameCapsOf(v) {
    const out = [];
    if (!Array.isArray(v)) return out;
    for (let i = 0; i < v.length && i < FRAME_CAPS_MAX; i++) {
      const c = v[i];
      if (typeof c === 'string' && FRAME_CAP_RE.test(c) && out.indexOf(c) === -1) out.push(c);
    }
    return out;
  }
  function frameCapsHas(list, name) { return Array.isArray(list) && list.indexOf(name) !== -1; }

  function frameMsg(type, sid, n) {
    const m = { imtLite: `frame-${type}`, v: 1 };
    if (type === 'sid') { m.sid = sid; m.n = n; }
    if (type === 'toggle') m.nonce = sid;
    m.caps = FRAME_CAPS.slice();
    return m;
  }

  function frameMsgOf(data) {
    if (!isObj(data) || data.v !== 1) return null;
    const tag = data.imtLite;
    const caps = frameCapsOf(data.caps);
    if (tag === 'frame-hello') return { type: 'hello', caps };
    if (tag === 'frame-ping') return { type: 'ping', caps };
    if (tag === 'frame-sid' && isFrameSid(data.sid) && isFrameSlot(data.n)) return { type: 'sid', sid: data.sid, n: data.n, caps };
    if (tag === 'frame-toggle' && isFrameSid(data.nonce)) return { type: 'toggle', nonce: data.nonce, caps };
    return null;
  }

  function parseFrameSession(raw) {
    const o = storedObj(raw);
    if (!o || !isWebOrigin(o.origin) || typeof o.on !== 'boolean') return null;
    if (!Number.isInteger(o.seq) || o.seq < 0 || typeof o.ts !== 'number' || !Number.isFinite(o.ts)) return null;
    return { origin: o.origin, on: o.on, mode: o.mode === 'translation' ? 'translation' : 'dual', seq: o.seq, ts: o.ts };
  }

  function frameSessionLive(sess, topOrigin, now) {
    return !!sess && sess.on === true && typeof topOrigin === 'string' && topOrigin !== '' && sess.origin === topOrigin
      && now - sess.ts <= FRAME_STALE_MS && sess.ts - now <= FRAME_STALE_MS;
  }

  function isChatPath(host, pathname) {
    return host === 'www.youtube.com' && (pathname === '/live_chat' || pathname === '/live_chat_replay');
  }

  function frameTopOrigin(ancestors, msgOrigin) {
    if (!isWebOrigin(msgOrigin)) return '';
    let last = null;
    try { if (ancestors && ancestors.length > 0) last = String(ancestors[ancestors.length - 1]); } catch (_) { last = null; }
    return last === null || last === msgOrigin ? msgOrigin : '';
  }

  return {
    FRAME_SESS_PREFIX, FRAME_MAX, FRAME_MIN_PX, FRAME_STALE_MS, FRAME_RESIZE_MS, FRAME_SID_RE, FRAME_CAPS,
    FRAME_LARGE_RATIO, FRAME_NULL_SID,
    isFrameSid, isFrameSlot, frameSessKey, frameSizeOk, frameAreaOk, frameCapsOf, frameCapsHas, frameMsg, frameMsgOf,
    parseFrameSession, frameSessionLive, frameTopOrigin, isWebOrigin, isChatPath,
  };
}


function parseFrameStat(raw) {
  const o = storedObjectOf(raw);
  if (!o || typeof o.id !== 'string' || o.id === '' || FRAME_STATES.indexOf(o.st) === -1) return null;
  return {
    id: o.id.slice(0, 40), st: o.st, code: typeof o.code === 'string' ? o.code.slice(0, 40) : '',
    used: typeof o.used === 'number' && Number.isFinite(o.used) && o.used > 0 ? o.used : 0, ts: finiteOr(o.ts, 0),
  };
}

function frameIndexSplit(raw, now) {
  const v = typeof raw === 'string' ? parseJsonSafe(raw) : raw;
  const seen = new Set();
  const list = [];
  for (const e of Array.isArray(v) ? v : []) {
    if (!isObj(e) || !isFrameSid(e.sid) || typeof e.ts !== 'number' || !Number.isFinite(e.ts) || seen.has(e.sid)) continue;
    seen.add(e.sid);
    list.push({ sid: e.sid, ts: e.ts });
  }
  list.sort((a, b) => b.ts - a.ts);
  const keep = [];
  const drop = [];
  for (const e of list) {
    if (keep.length < FRAME_INDEX_MAX && now - e.ts <= FRAME_OLD_MS && e.ts - now <= FRAME_OLD_MS) keep.push(e);
    else drop.push(e.sid);
  }
  return { keep, drop };
}

function clampBallPercent(pct) {
  return typeof pct === 'number' && Number.isFinite(pct) ? Math.min(Math.max(pct, 0), 100) : BALL_DEFAULT_TOP_PERCENT;
}

function ballClampPx(px, viewH, ballH, margin) {
  const lo = margin;
  const hi = Math.max(lo, viewH - ballH - margin);
  return Math.min(Math.max(px, lo), hi);
}

function ballBox(viewH, ballH, margin) {
  return {
    h: Math.max(0, finiteOr(viewH, 0)),
    b: Math.max(0, finiteOr(ballH, 0)),
    m: Math.max(0, finiteOr(margin, BALL_EDGE_MARGIN_PX)),
  };
}

function ballTopPx(pct, viewH, ballH, margin) {
  const { h, b, m } = ballBox(viewH, ballH, margin);
  return Math.round(ballClampPx((clampBallPercent(pct) / 100) * h, h, b, m));
}

function ballPercentOf(topPx, viewH, ballH, margin) {
  const { h, b, m } = ballBox(viewH, ballH, margin);
  if (!(h > 0)) return BALL_DEFAULT_TOP_PERCENT;
  const top = ballClampPx(finiteOr(topPx, (BALL_DEFAULT_TOP_PERCENT / 100) * h), h, b, m);
  return clampBallPercent(Math.round((top / h) * 10000) / 100);
}

function isBallDrag(dx, dy) {
  return Math.hypot(finiteOr(dx, 0), finiteOr(dy, 0)) > BALL_DRAG_THRESHOLD_PX;
}

function boolOr(v, d) { return typeof v === 'boolean' ? v : d; }

function siteListOf(v) {
  return Array.isArray(v) ? v.filter((x) => typeof x === 'string').slice(0, 500) : [];
}

const AI_MODEL_NAMES = {
  'gpt-luna': 'GPT 5.6 Luna', 'gpt-astra': 'GPT 6 Astra',
  'gemini-helium': 'Gemini Helium', 'gemini-carbon': 'Gemini Carbon', 'gemini-neon': 'Gemini Neon',
};
const WEB_MODEL_LIST = ['opus', 'sonnet', 'haiku', ...Object.keys(AI_MODEL_NAMES), 'plamo', 'google'];
const WEB_MODEL_NAMES = { opus: 'Opus', sonnet: 'Sonnet', haiku: 'Haiku' };
const WEB_MODEL_KEYS = { plamo: 'webModelPlamo', google: 'webModelGoogle' };

// 回應的 engine（伺服器這次實際用的引擎，plans/yakuru-engine-hint.md；伺服器只回給這一版以後的腳本）→ WEB_MODEL_LIST 的值之一；沒有或不認得回 ''
function engineNameOf(v) {
  const e = isObj(v) ? v.engine : null;
  return typeof e === 'string' && WEB_MODEL_LIST.indexOf(e) !== -1 ? e : '';
}

function engineLabel(engine, lang) {
  if (Object.prototype.hasOwnProperty.call(WEB_MODEL_NAMES, engine)) return t('engClaude', lang, { model: WEB_MODEL_NAMES[engine] });
  if (Object.prototype.hasOwnProperty.call(AI_MODEL_NAMES, engine)) return AI_MODEL_NAMES[engine];
  if (engine === 'plamo') return t('engPlamo', lang);
  if (engine === 'google') return t('webModelGoogle', lang);
  return '';
}

function webModelsOf(meta) {
  if (!isObj(meta) || !Array.isArray(meta.webpageModels)) return null;
  const out = [];
  for (const m of meta.webpageModels) if (WEB_MODEL_LIST.indexOf(m) !== -1 && out.indexOf(m) === -1) out.push(m);
  return out;
}

function webEngineSeenOf(settings, meta) {
  if (!isObj(meta) || WEB_MODEL_LIST.indexOf(meta.webpageEngine) === -1) return null;
  const wm = isObj(settings) && isObj(settings.models) ? settings.models.webpage : null;
  return { model: WEB_MODEL_LIST.indexOf(wm) !== -1 ? wm : null, engine: meta.webpageEngine };
}

function webSettingsView(settings) {
  const s = isObj(settings) ? settings : {};
  const base = settingsView(s);
  const w = isObj(s.webpage) ? s.webpage : {};
  const f = isObj(s.floatingBall) ? s.floatingBall : {};
  const D = DEFAULT_WEBPAGE;
  const B = DEFAULT_FLOATING_BALL;
  const wm = isObj(s.models) ? s.models.webpage : null;
  return {
    targetLang: base.targetLang,
    uiLang: base.uiLang,
    displayMode: base.displayMode,
    disabledSites: base.disabledSites,
    concurrency: base.concurrency,
    webpageModel: WEB_MODEL_LIST.indexOf(wm) !== -1 ? wm : null,
    webpage: {
      scope: WEB_SCOPES.indexOf(w.scope) !== -1 ? w.scope : D.scope,
      continuous: boolOr(w.continuous, D.continuous),
      autoTranslate: boolOr(w.autoTranslate, D.autoTranslate),
      autoTranslateSites: siteListOf(w.autoTranslateSites),
      minChars: intIn(w.minChars, 1, 200, D.minChars),
      immediateChars: intIn(w.immediateChars, 0, 50000, D.immediateChars),
      translateToBottom: boolOr(w.translateToBottom, D.translateToBottom),
      inlineReorder: boolOr(w.inlineReorder, true),
    },
    floatingBall: {
      enabled: boolOr(f.enabled, B.enabled),
      side: f.side === 'left' || f.side === 'right' ? f.side : B.side,
      opacity: intIn(f.opacity, 10, 100, B.opacity),
      hiddenSites: siteListOf(f.hiddenSites),
    },
  };
}

// 快照的 input 區塊：拿掉三下空白之後固定補 triggerSpaces:false——同一份快照還開著的 0.9.5 分頁也在讀，少了這個鍵它會當成 true（攔第三下空白）。
function inputCacheBlock(settings) {
  const blk = inputBlockOf(settings);
  if (blk) blk.triggerSpaces = false;
  return blk;
}

// 介面語言跟著預設目標語言時，在懸浮球面板改了目標語言，選單下次載入也要換（plans/yakuru-ui-lang-follow.md D3）。
function uiLangToStore(settings, stored) {
  const ui = settingsView(settings).uiLang;
  return ui && ui !== stored ? ui : '';
}

function settingsCacheFrom(settings) {
  const v = webSettingsView(settings);
  return {
    schema: SETTINGS_CACHE_SCHEMA,
    general: { targetLang: v.targetLang, uiLang: v.uiLang, displayMode: v.displayMode, disabledSites: v.disabledSites.slice() },
    concurrency: v.concurrency,
    models: { webpage: v.webpageModel, write: writeModelOf(settings) },
    webpage: {
      scope: v.webpage.scope,
      continuous: v.webpage.continuous,
      autoTranslate: v.webpage.autoTranslate,
      autoTranslateSites: v.webpage.autoTranslateSites.slice(),
      minChars: v.webpage.minChars,
      immediateChars: v.webpage.immediateChars,
      translateToBottom: v.webpage.translateToBottom,
      inlineReorder: v.webpage.inlineReorder,
    },
    floatingBall: {
      enabled: v.floatingBall.enabled,
      side: v.floatingBall.side,
      opacity: v.floatingBall.opacity,
      hiddenSites: v.floatingBall.hiddenSites.slice(),
    },
    selection: selectionBlockOf(settings),
    input: inputCacheBlock(settings),
    write: writeBlockOf(settings),
    image: imageBlockOf(settings),
    live: liveBlockOf(settings),
    chat: chatBlockOf(settings),
  };
}

function settingsCacheView(raw) {
  const v = storedObjectOf(raw);
  return webSettingsView(v && v.schema === SETTINGS_CACHE_SCHEMA ? v : null);
}

function webSiteDecision(hostname, view) {
  const v = isObj(view) ? view : webSettingsView(null);
  if (siteDisabled(hostname, v.disabledSites)) return { active: false, showBall: false, reason: 'site-disabled' };
  const fb = isObj(v.floatingBall) ? v.floatingBall : DEFAULT_FLOATING_BALL;
  if (fb.enabled === false) return { active: true, showBall: false, reason: 'ball-off' };
  if (siteDisabled(hostname, fb.hiddenSites)) return { active: true, showBall: false, reason: 'ball-hidden' };
  return { active: true, showBall: true, reason: 'enabled' };
}

function webAutoWanted(hostname, w) {
  return isObj(w) && (w.autoTranslate === true || siteDisabled(hostname, w.autoTranslateSites));
}

// ---- YouTube 聊天室翻譯（plans/yakuru-youtube-chat.md） ----
const CHAT_PATH = '/translate/chat';
const CHAT_BATCH_MAX = 20;
const CHAT_MEMO_MAX = 500;
const CHAT_BACKOFF_MAX_MS = 60 * 1000;
const CHAT_REQUEST_MS = 120 * 1000;
const CHAT_SETTINGS_GAP_MS = 60 * 1000;
const CHAT_READ_GAP_MS = 1000;
const CHAT_STICK_PX = 15;
const CHAT_HIDE_ATTR = 'data-imt-chat-src';
const CHAT_HIDE_CSS = `[${CHAT_HIDE_ATTR}],[${CHAT_HIDE_ATTR}] *{font-size:0 !important}`;
const CHAT_ZERO_WIDTH_RE = /[\u200b\u2060\ufeff\u00ad]/g;
const CHAT_MENTION_RE = /^@[\p{L}\p{N}_.-]+[,，、:：]*\s*/u;
const CHAT_LAUGH_ONLY_RE = /^[wｗ草\s]+$/i;
const CHAT_LAUGH_TAIL_RE = /(?:\s*[wｗ])+$/;
const CHAT_LINK_RE = /^(?:https?:\/\/|www\.)\S+$/i;

function chatBlockOf(settings) {
  const x = isObj(settings) && isObj(settings.chat) ? settings.chat : null;
  return x && { enabled: x.enabled === true, engine: x.engine === 'plamo' ? 'plamo' : 'google', display: x.display === 'dual' || x.display === 'translation' ? x.display : 'follow' };
}

function chatCacheView(raw) {
  const v = storedObjectOf(raw);
  const b = settingsCacheView(raw);
  const blk = chatBlockOf(v && v.schema === SETTINGS_CACHE_SCHEMA ? v : null);
  const c = blk || { enabled: false, engine: 'google', display: 'follow' };
  return { known: !!blk, targetLang: b.targetLang, disabledSites: b.disabledSites, mode: c.display === 'follow' ? b.displayMode : c.display, ...c };
}

function chatClean(raw) {
  return typeof raw === 'string' ? raw.replace(CHAT_ZERO_WIDTH_RE, '').replace(/\s+/g, ' ').trim() : '';
}

function chatMentionEnd(s) {
  let n = 0;
  for (let m = CHAT_MENTION_RE.exec(s); m; m = CHAT_MENTION_RE.exec(s.slice(n))) n += m[0].length;
  return n;
}

function chatTextPlan(raw, targetLang) {
  let s = chatClean(raw);
  s = s.slice(chatMentionEnd(s));
  if (s === '' || CHAT_LAUGH_ONLY_RE.test(s)) return null;
  const words = s.split(' ');
  if (words.every((w) => CHAT_LINK_RE.test(w))) return null;
  let tail = '';
  const m = CHAT_LINK_RE.test(words[words.length - 1]) ? null : CHAT_LAUGH_TAIL_RE.exec(s);
  if (m && !/[a-z]$/i.test(s.slice(0, m.index))) {
    tail = m[0];
    s = s.slice(0, m.index);
  }
  if (!HAS_LETTER_RE.test(s.replace(EMOJI_PARTS_RE, '')) || isTargetLanguageText(s, targetLang)) return null;
  return { text: s, tail };
}

function chatBackoffMs(fails) {
  return Math.min(CHAT_BACKOFF_MAX_MS, 1000 * 2 ** Math.min(fails, 10));
}

// ---- 懸浮球小面板（plans/imt-lite-ball-panel.md「審查後修訂」B） ----
const QUICK_SETTINGS_PATH = '/api/settings/quick';
const PANEL_W_PX = 264;
const PANEL_GAP_PX = 8;

function ballPanelPos(ball, side, viewW, viewH, panelW, panelH) {
  const m = BALL_EDGE_MARGIN_PX;
  const b = isObj(ball) ? ball : {};
  const vw = Math.max(0, finiteOr(viewW, 0));
  const vh = Math.max(0, finiteOr(viewH, 0));
  const width = Math.max(0, Math.min(finiteOr(panelW, 0), vw - 2 * m));
  const height = Math.max(0, Math.min(finiteOr(panelH, 0), vh - 2 * m));
  const x = side === 'left' ? finiteOr(b.right, 0) + PANEL_GAP_PX : finiteOr(b.left, vw) - PANEL_GAP_PX - width;
  const y = (finiteOr(b.top, 0) + finiteOr(b.bottom, 0) - height) / 2;
  const fit = (v, room) => Math.round(Math.min(Math.max(v, m), Math.max(m, room - m)));
  return { left: fit(x, vw - width), top: fit(y, vh - height), width: Math.round(width), height: Math.round(height) };
}

function webAutoSiteState(hostname, view) {
  const v = isObj(view) ? view : webSettingsView(null);
  const host = siteHostOf(hostname);
  const list = v.webpage.autoTranslateSites;
  const note = siteDisabled(host, v.disabledSites) ? 'webAutoBlocked' : '';
  if (v.webpage.autoTranslate) return { kind: 'all', on: true, locked: true, note: 'webAutoAll' };
  if (!host) return { kind: 'nohost', on: false, locked: true, note: 'webAutoNoHost' };
  if (list.some((e) => siteHostOf(e) === host)) return { kind: 'on', on: true, locked: false, note };
  if (siteDisabled(host, list)) return { kind: 'parent', on: true, locked: false, note: note || 'webAutoParent' };
  return { kind: 'off', on: false, locked: false, note };
}

// ---- 反白翻譯（純邏輯；plans/imt-lite-m4-selection.md 第 2 批與「審查後修訂」）；長度以 UTF-16 計 ----

const SELECTION_PATH = '/translate/selection';
const SELECTION_MAX_CHARS = 2000;
const SELECTION_CONTEXT_MAX_CHARS = 600;
const SELECTION_MAX_SENSES = 3;
const SELECTION_TRIGGERS = Object.freeze(['click', 'hover', 'direct']);
const SELECTION_DEFAULT_TIMEOUT_SEC = 30;
const SELECTION_TIMEOUT_EXTRA_MS = 15000;
const DEFAULT_SELECTION = Object.freeze({ enabled: true, trigger: 'click', blockedSites: Object.freeze([]), translateSameLang: false });

function selectionBlockOf(settings) {
  const s = isObj(settings) ? settings : {};
  const x = isObj(s.selection) ? s.selection : {};
  const D = DEFAULT_SELECTION;
  return {
    enabled: boolOr(x.enabled, D.enabled),
    trigger: SELECTION_TRIGGERS.indexOf(x.trigger) !== -1 ? x.trigger : D.trigger,
    blockedSites: siteListOf(x.blockedSites),
    translateSameLang: boolOr(x.translateSameLang, D.translateSameLang),
  };
}

function selectionSettingsView(settings) {
  const s = isObj(settings) ? settings : {};
  const base = settingsView(s);
  const to = isObj(s.timeouts) ? s.timeouts : {};
  const sec = intIn(to.selection, 1, 3600, SELECTION_DEFAULT_TIMEOUT_SEC);
  return {
    targetLang: base.targetLang,
    uiLang: base.uiLang,
    disabledSites: base.disabledSites,
    ...selectionBlockOf(s),
    timeoutMs: sec * 1000 + SELECTION_TIMEOUT_EXTRA_MS,
    model: taskModelOf(s, 'selection'),
  };
}

function selectionCacheView(raw) {
  const v = storedObjectOf(raw);
  return selectionSettingsView(v && v.schema === SETTINGS_CACHE_SCHEMA ? v : null);
}

function selectionSiteReason(hostname, view) {
  const v = isObj(view) ? view : selectionSettingsView(null);
  if (v.enabled === false) return 'off';
  if (siteDisabled(hostname, v.disabledSites)) return 'site-disabled';
  if (siteDisabled(hostname, v.blockedSites)) return 'site-blocked';
  return null;
}

function selectionTriggerAllowed(mode, source) {
  if (source === 'click') return true;
  if (source === 'hover') return mode === 'hover';
  if (source === 'direct') return mode === 'direct';
  return false;
}

function normalizeSelectionText(s) {
  if (typeof s !== 'string') return '';
  return s.replace(/\r\n?/g, '\n').replace(/[^\S\n]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

// 已經是目標語言（反白專用；審查後修訂第 6 條，比例照 plans/yakuru-backlog-batch2.md B12 改成和整頁翻譯 isTargetLanguageText 相同）：zh-* 看漢字、ja 看假名＋漢字，不少於其他文字才算；其他語言一律不是。
function isSelectionTargetLang(text, targetLang, langHint) {
  const st = scriptStats(text);
  if (targetLang === 'zh-TW' || targetLang === 'zh-CN') {
    if (st.han === 0 || st.kana > 0 || st.hangul > 0) return false;
    if (primaryLangOf(langHint) === 'ja') return false;
    return st.han * 2 >= st.units;
  }
  if (targetLang === 'ja') return st.kana > 0 && (st.kana + st.han) * 2 >= st.units;
  return false;
}

function selectionSkipReason(text, opts) {
  const o = isObj(opts) ? opts : {};
  const s = typeof text === 'string' ? text : '';
  if (!normalizeWebText(s)) return 'empty';
  if (s.length > SELECTION_MAX_CHARS) return 'too-long';
  const flat = normalizeWebText(s);
  if (URL_ONLY_RE.test(flat)) return 'url';
  if (MENTION_ONLY_RE.test(flat)) return 'mention';
  if (!HAS_LETTER_RE.test(flat.replace(EMOJI_PARTS_RE, ''))) return 'no-letters';
  const target = TARGET_LANG_LIST.indexOf(o.targetLang) !== -1 ? o.targetLang : 'zh-TW';
  if (o.translateSameLang !== true && isSelectionTargetLang(flat, target, o.langHint)) return 'target-lang';
  return null;
}

function selectionIndexAt(rawPara, para, sel, rawOffset) {
  if (typeof rawPara !== 'string' || !Number.isInteger(rawOffset) || rawOffset < 0 || rawOffset > rawPara.length) return -1;
  const base = normalizeWebText(rawPara.slice(0, rawOffset)).length;
  for (let i = base; i <= base + 1; i++) if (para.startsWith(sel, i)) return i;
  return -1;
}

function buildSelectionContext(paraText, selectedText, maxChars, rawOffset) {
  const max = Number.isInteger(maxChars) && maxChars > 0 ? maxChars : SELECTION_CONTEXT_MAX_CHARS;
  const para = normalizeWebText(paraText);
  const sel = normalizeWebText(selectedText);
  if (!para || !sel || para === sel) return null;
  const idx = rawOffset === undefined || rawOffset === null ? para.indexOf(sel) : selectionIndexAt(paraText, para, sel, rawOffset);
  if (idx === -1) return null;
  if (para.length <= max) return para;
  if (sel.length >= max) return null;
  let start = Math.max(0, Math.min(idx - Math.floor((max - sel.length) / 2), para.length - max));
  let end = start + max;
  const isLow = (i) => { const c = para.charCodeAt(i); return c >= 0xdc00 && c <= 0xdfff; };
  const isHigh = (i) => { const c = para.charCodeAt(i); return c >= 0xd800 && c <= 0xdbff; };
  if (start > 0 && isLow(start)) start++;
  if (end < para.length && isHigh(end - 1)) end--;
  const out = para.slice(start, end).trim();
  return out && out !== sel ? out : null;
}

function validateSelectionResult(json) {
  if (!isObj(json)) return null;
  const str = (v) => typeof v === 'string';
  if (!str(json.translation) || json.translation.trim() === '') return null;
  if (json.kind === 'text') return { kind: 'text', translation: json.translation };
  if (json.kind !== 'word') return null;
  const reading = str(json.reading) ? json.reading : '';
  if (!Array.isArray(json.senses)) return null;
  const senses = [];
  for (const x of json.senses) {
    if (senses.length >= SELECTION_MAX_SENSES) break;
    if (isObj(x) && str(x.pos) && str(x.meaning) && x.meaning.trim() !== '') senses.push({ pos: x.pos, meaning: x.meaning });
  }
  return { kind: 'word', translation: json.translation, reading, senses };
}

function selectionOutcome(raw) {
  const r = isObj(raw) ? raw : { status: 0, failure: 'network' };
  const fail = (key, status, code) => ({ ok: false, key, status: status || 0, code: code || '' });
  if (r.failure === 'abort') return fail(null);
  if (r.failure === 'timeout') return fail('selTimeout');
  if (r.failure) return fail('serverDown');
  const status = Number(r.status) || 0;
  const code = errorCodeOf(r.json) || '';
  if (status === 200) {
    const result = validateSelectionResult(r.json);
    if (!result) return fail('selFailed', status, 'BAD_SHAPE');
    const fb = fallbackEngineOf(r) || fallbackEngineOf(r.json);
    return fb ? { ok: true, result, cached: r.xCache === 'HIT', fallback: fb } : { ok: true, result, cached: r.xCache === 'HIT' };
  }
  if (code === 'SCRIPT_TOO_OLD') return fail('scriptTooOld', status, code);
  if (status === 401 || status === 403) return fail('badToken', status, code);
  if (status === 404) return fail('serverOutdated', status, code);
  if (code === 'QUEUE_FULL') return fail('selBusy', status, code);
  if (code === 'ISOLATION_CHECK_FAILED') return fail('isolationFailed', status, code);
  if (claudeIssueKey(code)) return fail(claudeIssueKey(code), status, code);
  if (aiIssueKey(code)) return fail(aiIssueKey(code), status, code);
  if (PLAMO_UNAVAILABLE_CODES.indexOf(code) !== -1) return fail('plamoUnavailable', status, code);
  if (googleIssueKey(code)) return fail(googleIssueKey(code), status, code);
  if (code === 'SHUTTING_DOWN') return fail('serverDown', status, code);
  if (status === 504 || code === 'TIMEOUT') return fail('selTimeout', status, code);
  return fail('selFailed', status, code);
}

// ---- 邊翻邊顯示（plans/imt-lite-selection-stream.md 第 5 節）：交件拿編號 → 短取件（Tampermonkey 對本機的請求排隊送）----
const SELECTION_START_PATH = '/translate/selection/start';
const SELECTION_POLL_PATH = '/translate/selection/poll';
const SELECTION_CANCEL_PATH = '/translate/selection/cancel';
const SEL_POLL_TIMEOUT_MS = 5000;
const SEL_POLL_IDLE_MS = 150;
const SEL_POLL_MAX_FAILS = 2;
const SEL_STREAM_ID_RE = /^[0-9a-f]{32}$/;

function selectionStreamStep(raw, phase) {
  const r = isObj(raw) ? raw : { status: 0, failure: 'network' };
  const status = Number(r.status) || 0;
  const j = r.json;
  const end = (x) => ({ step: 'end', outcome: selectionOutcome(x) });
  const bad = () => end({ status: 200, json: null });
  if (phase === 'poll' && (r.failure === 'network' || r.failure === 'timeout')) return { step: 'retry', outcome: selectionOutcome(r) };
  if (r.failure) return end(r);
  if (phase === 'start' && (status === 404 || status === 405)) return { step: 'legacy' };
  if (phase === 'start' && status === 202) return isObj(j) && typeof j.id === 'string' && SEL_STREAM_ID_RE.test(j.id) ? { step: 'id', id: j.id } : bad();
  if (status === 200) {
    if (!isObj(j)) return bad();
    if (j.done === true) return end(fallbackEngineOf(j) ? { status, json: j.result, xCache: r.xCache, fallback: fallbackEngineOf(j) } : { status, json: j.result, xCache: r.xCache });
    const text = typeof j.text === 'string' && j.text !== '' ? j.text : null;
    if (phase === 'poll' && j.done === false && Number.isSafeInteger(j.rev) && j.rev >= 0 && (j.text === null || text !== null)) {
      return { step: 'partial', rev: j.rev, text };
    }
    return bad();
  }
  if (status === 404 && errorCodeOf(j) === 'UNKNOWN_TICKET') return { step: 'end', outcome: { ok: false, key: 'selFailed', status, code: 'UNKNOWN_TICKET' } };
  return end(r);
}

function selectionAnchorPos(rect, viewW, viewH, boxW, boxH, opts) {
  const o = isObj(opts) ? opts : {};
  const gap = Math.max(0, finiteOr(o.gap, 6));
  const m = Math.max(0, finiteOr(o.margin, 8));
  const r = isObj(rect) ? rect : {};
  const vw = Math.max(0, finiteOr(viewW, 0));
  const vh = Math.max(0, finiteOr(viewH, 0));
  const w = Math.max(0, finiteOr(boxW, 0));
  const h = Math.max(0, finiteOr(boxH, 0));
  const left0 = finiteOr(r.left, 0);
  const top0 = finiteOr(r.top, 0);
  const bottom0 = finiteOr(r.bottom, top0);
  const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), Math.max(lo, hi));
  let top = bottom0 + gap;
  let above = false;
  if (top + h > vh - m && top0 - gap - h >= m) {
    top = top0 - gap - h;
    above = true;
  }
  return {
    left: Math.round(clamp(left0, m, vw - w - m)),
    top: Math.round(clamp(top, m, vh - h - m)),
    above,
  };
}

// ---- 輸入框翻譯（純邏輯；plans/imt-lite-m5-input.md 第 2 批）：打好字 → 快捷鍵 → 換成譯文；長度以 UTF-16 計 ----

const INPUT_PATH = '/translate/input';
const INPUT_MAX_CHARS = 2000;
const INPUT_SHORTCUTS = Object.freeze(['Alt+I', 'Alt+K', 'Alt+U', 'Alt+Shift+I', 'Ctrl+Shift+I', 'off']);
const INPUT_DEFAULT_TIMEOUT_SEC = 30;
const INPUT_TIMEOUT_EXTRA_MS = 15000;
const DEFAULT_INPUT = Object.freeze({ enabled: true, targetLang: 'en', shortcut: 'Alt+I', blockedSites: Object.freeze([]) });
const INPUT_LANG_CODES = Object.freeze({
  en: 'en', ja: 'ja', jp: 'ja', ko: 'ko', kr: 'ko',
  zh: 'zh-TW', 'zh-tw': 'zh-TW', tw: 'zh-TW', 'zh-cn': 'zh-CN', cn: 'zh-CN',
});
const INPUT_SEG_SCAN_MAX = INPUT_MAX_CHARS + 16;
const INPUT_SENSITIVE_WORDS = Object.freeze(['pass', 'pwd', '密碼', '密码', 'パスワード', '暗証', 'otp', '2fa', 'secret', 'token', 'cvv', 'cvc',
  'api key', 'apikey', 'api_key', 'api-key', '驗證碼', '验证码', '認証コード', '金鑰', '密钥', '信用卡', 'card number', 'cardnumber']);
const INPUT_NAME_SCAN_MAX = 100;

function inputBlockOf(settings) {
  const s = isObj(settings) ? settings : {};
  if (!isObj(s.input)) return null;
  const x = s.input;
  const D = DEFAULT_INPUT;
  return {
    enabled: boolOr(x.enabled, D.enabled),
    targetLang: TARGET_LANG_LIST.indexOf(x.targetLang) !== -1 ? x.targetLang : D.targetLang,
    shortcut: INPUT_SHORTCUTS.indexOf(x.shortcut) !== -1 ? x.shortcut : D.shortcut,
    blockedSites: siteListOf(x.blockedSites),
  };
}

function inputSettingsView(settings) {
  const s = isObj(settings) ? settings : {};
  const base = settingsView(s);
  const blk = inputBlockOf(s);
  const D = DEFAULT_INPUT;
  const to = isObj(s.timeouts) ? s.timeouts : {};
  const sec = intIn(to.input, 1, 3600, INPUT_DEFAULT_TIMEOUT_SEC);
  return {
    known: !!blk,
    uiLang: base.uiLang,
    disabledSites: base.disabledSites,
    enabled: blk ? blk.enabled : D.enabled,
    targetLang: blk ? blk.targetLang : D.targetLang,
    shortcut: blk ? blk.shortcut : D.shortcut,
    blockedSites: blk ? blk.blockedSites : [],
    timeoutMs: sec * 1000 + INPUT_TIMEOUT_EXTRA_MS,
    model: taskModelOf(s, 'input'),
  };
}

function inputCacheView(raw) {
  const v = storedObjectOf(raw);
  return inputSettingsView(v && v.schema === SETTINGS_CACHE_SCHEMA ? v : null);
}

function inputSiteReason(hostname, view) {
  const v = isObj(view) ? view : inputSettingsView(null);
  if (v.enabled === false) return 'off';
  if (siteDisabled(hostname, v.disabledSites)) return 'site-disabled';
  if (siteDisabled(hostname, v.blockedSites)) return 'site-blocked';
  if (typeof v.shortcut !== 'string' || v.shortcut === 'off') return 'trigger-off';
  return null;
}

function isInputSpace(c) { return c === ' ' || c === '\t' || c === '\u3000'; }
function isInputSpaceNl(c) { return isInputSpace(c) || c === '\r' || c === '\n'; }
function isAsciiLetter(c) { const x = String(c).charCodeAt(0); return (x >= 65 && x <= 90) || (x >= 97 && x <= 122); }
function isWhiteChar(c) { return c !== '' && /\s/.test(c); }

function stripInputTrail(s) {
  let e = s.length;
  while (e > 0 && isInputSpace(s.charAt(e - 1))) e--;
  return e === s.length ? s : s.slice(0, e);
}

function isInputSplitAt(s, pos) {
  if (pos > 0 && !isWhiteChar(s.charAt(pos - 1))) return false;
  if (s.charAt(pos + 2) === '/') return false;
  let dot = false;
  let ascii = true;
  let i = pos + 2;
  for (; i < s.length; i++) {
    const c = s.charAt(i);
    if (isWhiteChar(c)) break;
    const x = s.charCodeAt(i);
    if (x < 0x21 || x > 0x7e) ascii = false;
    else if (c === '.') dot = true;
  }
  return !(i > pos + 2 && dot && ascii);
}

function isLangCodeShape(code) {
  if (code.length !== 2 && code.length !== 5) return false;
  if (!isAsciiLetter(code.charAt(0)) || !isAsciiLetter(code.charAt(1))) return false;
  return code.length === 2 || (code.charAt(2) === '-' && isAsciiLetter(code.charAt(3)) && isAsciiLetter(code.charAt(4)));
}

function inputLangOf(code) {
  const k = String(code || '').toLowerCase();
  return Object.prototype.hasOwnProperty.call(INPUT_LANG_CODES, k) ? INPUT_LANG_CODES[k] : null;
}

function inputLangTail(seg) {
  const k = seg.lastIndexOf('/');
  if (k < 2) return null;
  const code = seg.slice(k + 1);
  if (!isLangCodeShape(code) || !isInputSpace(seg.charAt(k - 1))) return null;
  const lang = inputLangOf(code);
  return lang ? { lang, text: seg.slice(0, k - 1) } : null;
}

function inputLangHead(seg) {
  let i = 0;
  while (i < seg.length && isWhiteChar(seg.charAt(i))) i++;
  if (seg.charAt(i) !== '/') return null;
  const t = seg.slice(i + 1, i + 8);
  let n = 0;
  if (isLangCodeShape(t.slice(0, 5)) && isInputSpaceNl(t.charAt(5))) n = 5;
  else if (isLangCodeShape(t.slice(0, 2)) && isInputSpaceNl(t.charAt(2))) n = 2;
  if (!n) return null;
  const rest = seg.slice(i + 1 + n);
  if (rest.length < 2) return null;
  const lang = inputLangOf(t.slice(0, n));
  return lang ? { lang, text: rest } : null;
}

function parseInputText(raw, defaultTargetLang) {
  const s = stripInputTrail(typeof raw === 'string' ? raw : '');
  if (!s.trim()) return { ok: false, reason: 'empty' };
  let pos = -1;
  for (let i = s.lastIndexOf('//'); i !== -1; i = i > 0 ? s.lastIndexOf('//', i - 1) : -1) {
    if (isInputSplitAt(s, i)) { pos = i; break; }
  }
  const replaceStart = pos === -1 ? 0 : pos;
  const seg = pos === -1 ? s : s.slice(pos + 2);
  if (seg.trim().length > INPUT_SEG_SCAN_MAX) return { ok: false, reason: 'too-long' };
  const hit = inputLangTail(seg) || inputLangHead(seg);
  const lang = hit ? hit.lang : null;
  let text = hit ? hit.text : seg;
  text = text.trim();
  if (!text) return { ok: false, reason: 'empty' };
  if (text.length > INPUT_MAX_CHARS) return { ok: false, reason: 'too-long' };
  const def = TARGET_LANG_LIST.indexOf(defaultTargetLang) !== -1 ? defaultTargetLang : DEFAULT_INPUT.targetLang;
  return { ok: true, prefix: s.slice(0, replaceStart), replaceStart, text, targetLang: lang || def, langFromCode: !!lang };
}

function matchInputShortcut(ev, shortcut) {
  if (!isObj(ev) || typeof shortcut !== 'string' || INPUT_SHORTCUTS.indexOf(shortcut) === -1 || shortcut === 'off') return false;
  const parts = shortcut.split('+');
  const key = parts.pop();
  return ev.code === `Key${key}`
    && (ev.altKey === true) === (parts.indexOf('Alt') !== -1)
    && (ev.ctrlKey === true) === (parts.indexOf('Ctrl') !== -1)
    && (ev.shiftKey === true) === (parts.indexOf('Shift') !== -1)
    && ev.metaKey !== true;
}

function looksSensitiveName(v) {
  if (v === null || v === undefined) return false;
  const s = String(v).slice(0, INPUT_NAME_SCAN_MAX).toLowerCase();
  if (!s) return false;
  for (const w of INPUT_SENSITIVE_WORDS) if (s.indexOf(w) !== -1) return true;
  for (let i = s.indexOf('pin'); i !== -1; i = s.indexOf('pin', i + 1)) {
    if (!isAsciiLetter(s.charAt(i - 1)) && !isAsciiLetter(s.charAt(i + 3))) return true;
  }
  return false;
}

function isEligibleInputMeta(meta) {
  if (!isObj(meta)) return false;
  const tag = String(meta.tag || '').toUpperCase();
  if (tag !== 'INPUT' && tag !== 'TEXTAREA') return false;
  if (meta.contentEditable === true || meta.readOnly === true || meta.disabled === true || meta.wasPassword === true) return false;
  if (tag === 'INPUT') {
    const okType = (v) => { const x = String(v == null ? '' : v).trim().toLowerCase(); return x === '' || x === 'text' || x === 'search'; };
    if (!okType(meta.typeAttr) || !okType(meta.typeProp)) return false;
  }
  const tokens = String(meta.autocomplete == null ? '' : meta.autocomplete).toLowerCase().split(/\s+/);
  for (const t0 of tokens) {
    if (t0.indexOf('password') !== -1 || t0.indexOf('cc-') === 0 || t0 === 'one-time-code') return false;
  }
  if (meta.samePasswordName === true) return false;
  for (const v of [meta.name, meta.id, meta.placeholder, meta.ariaLabel]) if (looksSensitiveName(v)) return false;
  return true;
}

function validateInputResult(json) {
  if (!isObj(json) || typeof json.sameLang !== 'boolean') return null;
  if (typeof json.translation !== 'string' || json.translation.trim() === '') return null;
  return { translation: json.translation, sameLang: json.sameLang };
}

function inputOutcome(raw) {
  const r = isObj(raw) ? raw : { status: 0, failure: 'network' };
  const fail = (key, status, code) => ({ ok: false, key, status: status || 0, code: code || '' });
  if (r.failure === 'abort') return fail(null);
  if (r.failure === 'timeout') return fail('inpTimeout');
  if (r.failure) return fail('serverDown');
  const status = Number(r.status) || 0;
  const code = errorCodeOf(r.json) || '';
  if (status === 200) {
    const result = validateInputResult(r.json);
    if (!result) return fail('inpFailed', status, 'BAD_SHAPE');
    const fb = fallbackEngineOf(r.json);
    return fb ? { ok: true, result, fallback: fb } : { ok: true, result };
  }
  if (code === 'SCRIPT_TOO_OLD') return fail('scriptTooOld', status, code);
  if (status === 401 || status === 403) return fail('badToken', status, code);
  if (status === 404) return fail('serverOutdated', status, code);
  if (status === 413 || code === 'PAYLOAD_TOO_LARGE') return fail('inpTooLong', status, code);
  if (code === 'QUEUE_FULL') return fail('inpBusy', status, code);
  if (code === 'ISOLATION_CHECK_FAILED') return fail('isolationFailed', status, code);
  if (claudeIssueKey(code)) return fail(claudeIssueKey(code), status, code);
  if (aiIssueKey(code)) return fail(aiIssueKey(code), status, code);
  if (PLAMO_UNAVAILABLE_CODES.indexOf(code) !== -1) return fail('plamoUnavailable', status, code);
  if (googleIssueKey(code)) return fail(googleIssueKey(code), status, code);
  if (code === 'SHUTTING_DOWN') return fail('serverDown', status, code);
  if (status === 504 || code === 'TIMEOUT') return fail('inpTimeout', status, code);
  return fail('inpFailed', status, code);
}

// ---- 寫作輔助（純邏輯；plans/imt-lite-m6-write.md 第 2 批、Claude 修訂與審查後修訂）----

const WRITE_PATH = '/write';
const WRITE_MAX_CHARS = 4000;
const WRITE_REFERENCE_MAX_CHARS = 6000;
const WRITE_SHORTCUTS = Object.freeze(['Alt+W', 'Alt+J', 'Alt+Shift+W', 'off']);
const WRITE_ACTIONS = Object.freeze(['polish', 'compose', 'translate']);
const WRITE_TARGET_LANGS = Object.freeze(['auto', ...TARGET_LANG_LIST]);
const WRITE_TONES = Object.freeze(['neutral', 'formal', 'casual']);
const WRITE_DEFAULT_TIMEOUT_SEC = 60;
const WRITE_TIMEOUT_EXTRA_MS = 15000;
const DEFAULT_WRITE = Object.freeze({ enabled: true, shortcut: 'Alt+W', targetLang: 'auto', tone: 'neutral', blockedSites: Object.freeze([]) });

function writeBlockOf(settings) {
  const s = isObj(settings) ? settings : {};
  if (!isObj(s.write)) return null;
  const x = s.write;
  const D = DEFAULT_WRITE;
  return {
    enabled: boolOr(x.enabled, D.enabled),
    shortcut: WRITE_SHORTCUTS.indexOf(x.shortcut) !== -1 ? x.shortcut : D.shortcut,
    targetLang: WRITE_TARGET_LANGS.indexOf(x.targetLang) !== -1 ? x.targetLang : D.targetLang,
    tone: WRITE_TONES.indexOf(x.tone) !== -1 ? x.tone : D.tone,
    blockedSites: siteListOf(x.blockedSites),
  };
}

const writeModelOf = (settings) => taskModelOf(settings, 'write');

// model＝models.write（'google' 時面板只能用「翻譯」，plans/yakuru-google-all-tasks.md）
function writeSettingsView(settings) {
  const s = isObj(settings) ? settings : {};
  const base = settingsView(s);
  const blk = writeBlockOf(s);
  const D = DEFAULT_WRITE;
  const to = isObj(s.timeouts) ? s.timeouts : {};
  const sec = intIn(to.write, 1, 3600, WRITE_DEFAULT_TIMEOUT_SEC);
  return {
    known: !!blk,
    uiLang: base.uiLang,
    disabledSites: base.disabledSites,
    enabled: blk ? blk.enabled : D.enabled,
    shortcut: blk ? blk.shortcut : D.shortcut,
    targetLang: blk ? blk.targetLang : D.targetLang,
    tone: blk ? blk.tone : D.tone,
    blockedSites: blk ? blk.blockedSites : [],
    timeoutMs: sec * 1000 + WRITE_TIMEOUT_EXTRA_MS,
    model: writeModelOf(s),
  };
}

function writeCacheView(raw) {
  const v = storedObjectOf(raw);
  return writeSettingsView(v && v.schema === SETTINGS_CACHE_SCHEMA ? v : null);
}

function writeSiteReason(hostname, view) {
  const v = isObj(view) ? view : writeSettingsView(null);
  if (v.enabled === false) return 'off';
  if (siteDisabled(hostname, v.disabledSites)) return 'site-disabled';
  if (siteDisabled(hostname, v.blockedSites)) return 'site-blocked';
  if (typeof v.shortcut !== 'string' || v.shortcut === 'off') return 'trigger-off';
  return null;
}

function matchWriteShortcut(ev, shortcut) {
  if (!isObj(ev) || typeof shortcut !== 'string' || WRITE_SHORTCUTS.indexOf(shortcut) === -1 || shortcut === 'off') return false;
  const parts = shortcut.split('+');
  const key = parts.pop();
  return ev.code === `Key${key}`
    && (ev.altKey === true) === (parts.indexOf('Alt') !== -1)
    && (ev.ctrlKey === true) === (parts.indexOf('Ctrl') !== -1)
    && (ev.shiftKey === true) === (parts.indexOf('Shift') !== -1)
    && ev.metaKey !== true;
}

function trimWriteReference(s, maxChars) {
  const str = typeof s === 'string' ? s : '';
  const max = Number.isInteger(maxChars) && maxChars > 0 ? maxChars : WRITE_REFERENCE_MAX_CHARS;
  if (str.length <= max) return { text: str, trimmed: false };
  let end = max;
  const c = str.charCodeAt(end - 1);
  if (c >= 0xd800 && c <= 0xdbff) end--;
  return { text: str.slice(0, end), trimmed: true };
}

function validateWriteResult(json) {
  if (!isObj(json) || typeof json.text !== 'string' || json.text.trim() === '') return null;
  return { text: json.text };
}

function writeOutcome(raw) {
  const r = isObj(raw) ? raw : { status: 0, failure: 'network' };
  const fail = (key, status, code) => ({ ok: false, key, status: status || 0, code: code || '' });
  if (r.failure === 'abort') return fail(null);
  if (r.failure === 'timeout') return fail('wrtTimeout');
  if (r.failure) return fail('serverDown');
  const status = Number(r.status) || 0;
  const code = errorCodeOf(r.json) || '';
  if (status === 200) {
    const result = validateWriteResult(r.json);
    return result ? { ok: true, result } : fail('wrtFailed', status, 'BAD_SHAPE');
  }
  if (code === 'FEATURE_DISABLED') return fail('wrtDisabled', status, code);
  if (code === 'WRITE_ACTION_NEEDS_CLAUDE') return fail('wrtGoogleOnlyTranslate', status, code);
  if (code === 'SCRIPT_TOO_OLD') return fail('scriptTooOld', status, code);
  if (status === 401 || status === 403) return fail('badToken', status, code);
  if (status === 404) return fail('serverOutdated', status, code);
  if (status === 413 || code === 'PAYLOAD_TOO_LARGE') return fail('wrtTooLong', status, code);
  if (code === 'QUEUE_FULL') return fail('wrtBusy', status, code);
  if (code === 'ISOLATION_CHECK_FAILED') return fail('isolationFailed', status, code);
  if (claudeIssueKey(code)) return fail(claudeIssueKey(code), status, code);
  if (aiIssueKey(code)) return fail(aiIssueKey(code), status, code);
  if (googleIssueKey(code)) return fail(googleIssueKey(code), status, code);
  if (code === 'SHUTTING_DOWN') return fail('serverDown', status, code);
  if (status === 504 || code === 'TIMEOUT') return fail('wrtTimeout', status, code);
  return fail('wrtFailed', status, code);
}

// ---- 圖片翻譯（純邏輯；plans/imt-lite-m7-image.md 第 2 批與審查後修訂）----

const IMAGE_SUBMIT_PATH = '/translate/image/submit';
const IMAGE_POLL_PATH = '/translate/image/poll';

// follow：只有明寫 false 才關（舊伺服器沒有這個鍵＝開；plans/yakuru-page-follow.md D）
function imageBlockOf(settings) {
  const x = isObj(settings) && isObj(settings.image) ? settings.image : null;
  return x && { enabled: boolOr(x.enabled, true), minSize: intIn(x.minSize, 32, 1000, 100), follow: x.follow !== false };
}

function imageSettingsView(settings) {
  const s = isObj(settings) ? settings : {};
  const base = settingsView(s);
  const blk = imageBlockOf(s);
  return {
    known: !!blk, targetLang: base.targetLang, uiLang: base.uiLang, disabledSites: base.disabledSites,
    enabled: blk ? blk.enabled : true, minSize: blk ? blk.minSize : 100, follow: blk ? blk.follow : true,
    timeoutMs: intIn(isObj(s.timeouts) ? s.timeouts.image : 0, 1, 3600, 120) * 1000 + 30000,
  };
}

function imageCacheView(raw) {
  const v = storedObjectOf(raw);
  return imageSettingsView(v && v.schema === SETTINGS_CACHE_SCHEMA ? v : null);
}

function isEligibleImageUrl(url) {
  return typeof url === 'string' && url.length <= 4096 && /^https?:\/\/[^/?#]/i.test(url) && !/\.svg(?:$|[?#])/i.test(url);
}

function imageRequestUrl(url) {
  const s = String(url || '');
  return /^https:\/\/pbs\.twimg\.com\/media\/[^?#]+\?[^#]*$/.test(s) ? s.replace(/([?&]name=)(?:small|medium)(?=&|$)/, '$1large') : s;
}

function sameImageFile(bg, url) {
  const name = String(url || '').split(/[?#]/)[0].split('/').pop();
  return typeof bg === 'string' && name.length >= 4 && bg.indexOf(name) !== -1;
}

const IMAGE_RENDERED_MAX = 12 * 1024 * 1024;
const IMAGE_MAX_BLOCKS = 200;

function validateImageResult(r) {
  if (!isObj(r) || !Array.isArray(r.blocks) || r.blocks.length > IMAGE_MAX_BLOCKS) return null;
  const { width: W, height: H } = r;
  if (!(Number.isFinite(W) && W > 0 && Number.isFinite(H) && H > 0)) return null;
  const blocks = [];
  for (const b of r.blocks) {
    const x = isObj(b) && Array.isArray(b.box) && b.box.length === 4 ? b.box : [];
    if (!x.length || typeof b.dst !== 'string' || !b.dst.trim() || !x.every(Number.isFinite) || !(x[0] >= 0 && x[1] >= 0 && x[0] < x[2] && x[1] < x[3] && x[2] <= W && x[3] <= H)) return null;
    blocks.push({ box: x.slice(), dir: b.dir === 'v' ? 'v' : 'h', dst: b.dst });
  }
  const g = r.rendered;
  if (g !== undefined && g !== null && !(isObj(g) && (g.mediaType === 'image/png' || g.mediaType === 'image/jpeg')
    && typeof g.base64 === 'string' && g.base64.length > 0 && g.base64.length <= IMAGE_RENDERED_MAX && /^[A-Za-z0-9+/]+={0,2}$/.test(g.base64))) return null;
  const out = { width: W, height: H, blocks, rendered: isObj(g) ? { mediaType: g.mediaType, base64: g.base64 } : null };
  if (r.partial === true) out.partial = true;
  const seam = imageSeamOf(r.seam);
  if (seam) Object.assign(out, { seam, missedOther: Math.max(0, finiteOr(r.missedOther, 0)) });
  return out;
}

// ---- 條漫接圖（純邏輯；plans/yakuru-webtoon-join.md〈設計一〉第 1、2、8 節）----
const JOIN_TOL_PX = 2;
const JOIN_GAP_PX = 8;
const JOIN_RATIO_TOL = 0.01;
const JOIN_LOOK_MS = 500;
const JOIN_BUSY_MS = 2000;
const JOIN_MAX_BYTES = 2 * 1024 * 1024;
const JOIN_BASE_MAX = 32 * 1024 * 1024;
// 同一對元素送過這麼多件＝內容一直在變（動畫、輪播、元素被網站輪流重用）：正常載入頂多換兩三次。到了就停，等使用者重新按（plans/yakuru-webtoon-join.md〈設計一〉第 7 節）
const JOIN_PAIR_MAX = 5;

function imageSeamOf(x) {
  if (!isObj(x)) return null;
  const out = {};
  for (const k of ['top', 'bottom']) {
    if (isObj(x[k])) out[k] = { edge: Math.max(0, finiteOr(x[k].edge, 0)), bubble: x[k].bubble === true };
  }
  if (!out.top && !out.bottom) return null;
  if (Number.isFinite(x.font) && x.font > 0) out.font = x.font;
  return out;
}

function joinAdjacent(upper, lower) {
  if (!upper || !lower) return false;
  const gap = lower.top - upper.bottom;
  return Math.abs(upper.left - lower.left) <= JOIN_TOL_PX
    && Math.abs((upper.right - upper.left) - (lower.right - lower.left)) <= JOIN_TOL_PX
    && gap >= -JOIN_TOL_PX && gap <= JOIN_GAP_PX;
}

function joinStrip(w, h, above) {
  const size = Math.min(w, h);
  return { w, h: size, y: above ? h - size : 0, pageH: h };
}

function base64Ok(v, max) {
  return typeof v === 'string' && v.length > 0 && v.length <= max && /^[A-Za-z0-9+/]+={0,2}$/.test(v);
}

function validateJoinResult(r) {
  if (!isObj(r)) return null;
  if (r.joined !== true) return r.joined === false ? { joined: false, why: /^[a-z-]{1,24}$/.test(r.why) ? r.why : '' } : null;
  if (!isObj(r.patches) || (r.originals !== undefined && !isObj(r.originals))) return null;
  const pieceOf = (p) => {
    if (p === null || p === undefined) return null;
    const x = isObj(p) && Array.isArray(p.box) && p.box.length === 4 && p.box.every(Number.isFinite) ? p.box : null;
    if (!x || p.mediaType !== 'image/png' || !base64Ok(p.base64, IMAGE_RENDERED_MAX) || !(p.width > 0 && p.height > 0)
      || !(x[0] >= 0 && x[1] >= 0 && x[0] < x[2] && x[1] < x[3] && x[2] <= p.width && x[3] <= p.height)) return undefined;
    return { box: x.slice(), width: p.width, height: p.height, mediaType: p.mediaType, base64: p.base64 };
  };
  const out = { joined: true, above: null, below: null, originals: { above: null, below: null }, bases: {}, left: Math.max(0, finiteOr(r.left, 0)) };
  for (const k of ['above', 'below']) {
    const p = pieceOf(r.patches[k]);
    if (p === undefined) return null;
    out[k] = p;
    // 舊伺服器沒有 originals：還原時就只撤補丁（plans/yakuru-webtoon-join.md〈設計一〉第 9 節）
    if (r.originals !== undefined) {
      const o = pieceOf(r.originals[k]);
      if (o === undefined || !o !== !p || (p && (o.width !== p.width || o.height !== p.height || o.box.some((v, i) => v !== p.box[i])))) return null;
      out.originals[k] = o;
    }
    const b = isObj(r.bases) ? r.bases[k] : null;
    if (isObj(b) && /^image\/(?:png|jpeg|webp|gif)$/.test(b.mediaType) && base64Ok(b.base64, JOIN_BASE_MAX)) out.bases[k] = { mediaType: b.mediaType, base64: b.base64 };
  }
  return out.above || out.below ? out : null;
}

function imageDensity(fileW, naturalW) {
  const d = finiteOr(fileW, 0) / finiteOr(naturalW, 0);
  return d > 0 && Number.isFinite(d) && Math.abs(d - 1) >= 0.01 ? Math.round(d * 1000) / 1000 : 1;
}

function cssUrlOf(u) {
  return `url("${String(u).replace(/[\\"]/g, '\\$&').replace(/[\n\r\f]/g, '')}")`;
}

// ---- 換圖被擋時的 canvas 疊層（plans/yakuru-image-canvas-fallback.md）----

function scaleOr(k) {
  const v = finiteOr(k, 1);
  return v > 0 ? v : 1;
}

function imageContentBox(rect, cs, kx, ky) {
  const s = cs || {};
  const [x, y] = [scaleOr(kx), scaleOr(ky)];
  const n = (k) => Math.max(0, finiteOr(parseFloat(s[k]), 0));
  return {
    left: rect.left + (n('borderLeftWidth') + n('paddingLeft')) * x,
    top: rect.top + (n('borderTopWidth') + n('paddingTop')) * y,
    right: rect.right - (n('borderRightWidth') + n('paddingRight')) * x,
    bottom: rect.bottom - (n('borderBottomWidth') + n('paddingBottom')) * y,
  };
}

function objectPosAxis(tok) {
  const k = { left: 0, top: 0, center: 50, right: 100, bottom: 100 };
  if (hasOwnKey(k, tok)) return { pct: k[tok], px: 0 };
  const body = /^calc\((.*)\)$/.exec(tok);
  const terms = (body ? body[1] : tok).replace(/\s*([+-])\s+/g, ' $1').trim().split(/\s+/);
  const out = { pct: 0, px: 0 };
  for (const t of terms) {
    const m = /^([+-]?(?:\d+\.?\d*|\.\d+))(%|px)$/.exec(t);
    if (!m || (!body && terms.length > 1)) return null;
    if (m[2] === '%') out.pct += Number(m[1]); else out.px += Number(m[1]);
  }
  return out;
}

function parseObjectPos(pos) {
  return objectPosAxes(pos) || [{ pct: 50, px: 0 }, { pct: 50, px: 0 }];
}

function objectPosAxes(pos) {
  const toks = String(pos || '').trim().match(/calc\([^)]*\)|[^\s]+/g) || [];
  if (!toks.length || toks.length > 2) return null;
  let [a, b] = toks.length === 1 ? (/^(top|bottom)$/.test(toks[0]) ? ['center', toks[0]] : [toks[0], 'center']) : toks;
  if (/^(top|bottom)$/.test(a) || /^(left|right)$/.test(b)) [a, b] = [b, a];
  const x = /^(top|bottom)$/.test(a) ? null : objectPosAxis(a);
  const y = /^(left|right)$/.test(b) ? null : objectPosAxis(b);
  return x && y ? [x, y] : null;
}

function imageDrawnBox(content, natW, natH, fit, pos, kx, ky) {
  const [x, y] = [scaleOr(kx), scaleOr(ky)];
  const cw = content.right - content.left;
  const ch = content.bottom - content.top;
  const nw = finiteOr(natW, 0) * x;
  const nh = finiteOr(natH, 0) * y;
  if (!(cw > 0 && ch > 0 && nw > 0 && nh > 0)) return null;
  let dw = cw;
  let dh = ch;
  const f = String(fit || 'fill');
  if (f === 'contain' || f === 'cover' || f === 'scale-down' || f === 'none') {
    const s = f === 'none' ? 1 : (f === 'cover' ? Math.max(cw / nw, ch / nh) : Math.min(cw / nw, ch / nh));
    const k = f === 'scale-down' ? Math.min(1, s) : s;
    [dw, dh] = [nw * k, nh * k];
  }
  const [px, py] = parseObjectPos(pos);
  const dl = content.left + ((cw - dw) * px.pct) / 100 + px.px * x;
  const dt = content.top + ((ch - dh) * py.pct) / 100 + py.px * y;
  return { dl, dt, dw, dh };
}

function imageCanvasLayout(content, clip, viewW, viewH, natW, natH, fit, pos, kx, ky) {
  const drawn = imageDrawnBox(content, natW, natH, fit, pos, kx, ky);
  if (!drawn) return null;
  const { dl, dt, dw, dh } = drawn;
  const left = Math.max(content.left, clip.left, 0, dl);
  const top = Math.max(content.top, clip.top, 0, dt);
  const right = Math.min(content.right, clip.right, finiteOr(viewW, 0), dl + dw);
  const bottom = Math.min(content.bottom, clip.bottom, finiteOr(viewH, 0), dt + dh);
  if (!(right - left > 0 && bottom - top > 0)) return null;
  return { left, top, width: right - left, height: bottom - top, dx: dl - left, dy: dt - top, dw, dh };
}

const IMAGE_ERROR_KEYS = Object.freeze({
  FEATURE_DISABLED: 'imgOff', IMAGE_FETCH_FAILED: 'imgFetch', IMAGE_FETCH_TIMEOUT: 'imgFetch', IMAGE_URL_BLOCKED: 'imgFetch',
  IMAGE_TOO_LARGE: 'imgTooLarge', IMAGE_UNSUPPORTED: 'imgFormat', QUEUE_FULL: 'selBusy', ISOLATION_CHECK_FAILED: 'isolationFailed',
  SHUTTING_DOWN: 'serverDown', TIMEOUT: 'selTimeout', IMAGE_RENDER_UNAVAILABLE: 'imgRenderOff', IMAGE_RENDER_FAILED: 'imgRenderFail',
  MANGA_LOCAL_NOT_INSTALLED: 'imgMangaMissing',
  SCRIPT_TOO_OLD: 'scriptTooOld',
  CLAUDE_NOT_LOGGED_IN: 'claudeNotLoggedIn', CLAUDE_NOT_FOUND: 'claudeMissing',
});

function imageOutcome(err) {
  const e = isObj(err) ? err : {};
  if (e.kind === 'abort') return null;
  if (e.kind !== 'http') return e.kind === 'unsupported' ? 'serverOutdated' : (e.kind === 'timeout' ? 'selTimeout' : 'serverDown');
  if (hasOwnKey(IMAGE_ERROR_KEYS, e.code)) return IMAGE_ERROR_KEYS[e.code];
  if (e.status === 401 || e.status === 403) return 'badToken';
  return e.status === 504 ? 'selTimeout' : 'selFailed';
}

// ---- 翻譯畫面這一頁（純邏輯；plans/yakuru-page-capture.md）：漫畫閱讀器的 canvas、blob: 圖、blob: 背景圖由瀏覽器讀像素，重新編碼後直接交給伺服器 ----

const IMAGE_CONTENT_KEY = 'imageContent';
const PAGE_GRID = 5;
const PAGE_MIN_VIEW = 0.1;
const PAGE_MAX_ITEMS = 4;
const PAGE_SIG_MS = 500;
const PAGE_SIG_SIDE = 32;
const PAGE_SIG_TOL = 8;
const PAGE_SIG_CELL_TOL = 64;
const PAGE_SIG_CELLS = 16;
const PAGE_FLAT_TOL = 4;
const PAGE_MAX_SIDE = 4096;
const PAGE_MAX_PIXELS = 12000000;
const PAGE_MAX_BYTES = 3.5 * 1024 * 1024;
const PAGE_JPEG_QUALITY = Object.freeze([0.92, 0.8]);

function isBlobImageUrl(url) {
  return typeof url === 'string' && url.length <= 4096 && /^blob:https?:\/\/[^/?#]/i.test(url);
}

function pageBgSource(cs) {
  const s = isObj(cs) ? cs : {};
  const m = /^url\((?:"([^"\\]*)"|'([^'\\]*)'|([^"'()\s]*))\)$/.exec(String(s.backgroundImage || '').trim());
  const url = m ? (m[1] !== undefined ? m[1] : (m[2] !== undefined ? m[2] : m[3])) : '';
  if (!isBlobImageUrl(url)) return null;
  if (!/^no-repeat(?: no-repeat)?$/.test(String(s.backgroundRepeat || '').trim())) return null;
  if (String(s.backgroundAttachment || '').trim() !== 'scroll') return null;
  const size = String(s.backgroundSize || '').trim();
  const fit = size === 'contain' || size === 'cover' ? size : (size === '100% 100%' ? 'fill' : null);
  const pos = String(s.backgroundPosition || '').trim();
  if (!fit || !pos || pos.indexOf(',') !== -1 || !objectPosAxes(pos)) return null;
  for (const side of ['Top', 'Right', 'Bottom', 'Left']) {
    if (finiteOr(parseFloat(s[`padding${side}`]), 0) !== 0 || finiteOr(parseFloat(s[`border${side}Width`]), 0) !== 0) return null;
  }
  return { url, fit, pos };
}

function pageSigOf(rgba) {
  const n = Math.floor((rgba ? rgba.length : 0) / 4);
  const out = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const a = rgba[i * 4 + 3] / 255;
    const g = (rgba[i * 4] * 299 + rgba[i * 4 + 1] * 587 + rgba[i * 4 + 2] * 114) / 1000;
    out[i] = Math.round(g * a + 255 * (1 - a));
  }
  return out;
}

function pageSigDiff(a, b) {
  if (!a || !b || a.length !== b.length || !a.length) return Infinity;
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += Math.abs(a[i] - b[i]);
  return sum / a.length;
}

function pageSigChanged(a, b) {
  const d = pageSigDiff(a, b);
  if (d > PAGE_SIG_TOL) return true;
  let big = 0;
  for (let i = 0; i < a.length; i++) if (Math.abs(a[i] - b[i]) > PAGE_SIG_CELL_TOL && ++big >= PAGE_SIG_CELLS) return true;
  return false;
}

function pageSigFlat(sig) {
  let lo = 255;
  let hi = 0;
  for (let i = 0; i < sig.length; i++) { if (sig[i] < lo) lo = sig[i]; if (sig[i] > hi) hi = sig[i]; }
  return !sig.length || hi - lo <= PAGE_FLAT_TOL;
}

function pageScaleDims(w, h) {
  const W = finiteOr(w, 0);
  const H = finiteOr(h, 0);
  if (!(W > 0 && H > 0)) return null;
  const k = Math.min(1, PAGE_MAX_SIDE / W, PAGE_MAX_SIDE / H, Math.sqrt(PAGE_MAX_PIXELS / (W * H)));
  return { w: Math.max(1, Math.floor(W * k)), h: Math.max(1, Math.floor(H * k)) };
}

function pageContainingBlock(s) {
  if (!isObj(s)) return false;
  const set = (k) => !!s[k] && s[k] !== 'none';
  if (set('transform') || set('filter') || /paint|layout|strict|content/.test(s.contain)) return true;
  if (set('perspective') || set('backdropFilter') || set('translate') || set('rotate') || set('scale')) return true;
  return /(?:^|[\s,])(?:transform|perspective|filter|backdrop-filter|translate|rotate|scale)(?:$|[\s,])/.test(String(s.willChange || ''));
}

function pageVisibleArea(r, vw, vh) {
  const w = Math.min(r.right, vw) - Math.max(r.left, 0);
  const h = Math.min(r.bottom, vh) - Math.max(r.top, 0);
  return w > 0 && h > 0 ? w * h : 0;
}

function pageGridPoints(vw, vh) {
  const out = [];
  for (let j = 0; j < PAGE_GRID; j++) for (let i = 0; i < PAGE_GRID; i++) out.push({ x: (vw * (i + 0.5)) / PAGE_GRID, y: (vh * (j + 0.5)) / PAGE_GRID });
  return out;
}

function pagePick(cands, vw, vh, minSize, limit = PAGE_MAX_ITEMS) {
  const min = PAGE_MIN_VIEW * vw * vh;
  return cands.map((c) => Object.assign({}, c, { area: pageVisibleArea(c.view || c.rect, vw, vh) }))
    .filter((c) => c.rect.width >= minSize && c.rect.height >= minSize && c.area > 0 && c.area >= min)
    .sort((a, b) => b.area - a.area)
    .slice(0, limit);
}

// ---- 跟讀（plans/yakuru-page-follow.md）：按一次 Alt+P 之後，畫面上的圖一換、新的一頁穩定了就自動翻 ----
const FOLLOW_MISS_MAX = 20;
const FOLLOW_IDLE_MS = 2000;
const FOLLOW_HOLD_MS = 3000;
const FOLLOW_PEEKS = Object.freeze([2000, 5000, 10000]);
const FOLLOW_FILL = 0.25;
const FOLLOW_PAIR_PX = 2;
const FOLLOW_PAIR_TOL = 0.01;
const FOLLOW_PAIR_GAP = 0.02;
const FOLLOW_PAIR_SPAN = 1.5;

function followUnion(boxes) {
  let out = null;
  for (const b of boxes || []) {
    if (!b || !(b.right > b.left && b.bottom > b.top)) continue;
    out = out ? { left: Math.min(out.left, b.left), top: Math.min(out.top, b.top), right: Math.max(out.right, b.right), bottom: Math.max(out.bottom, b.bottom) }
      : { left: b.left, top: b.top, right: b.right, bottom: b.bottom };
  }
  return out;
}

function followShare(box, range) {
  if (!box || !range) return 0;
  const a = (box.right - box.left) * (box.bottom - box.top);
  if (!(a > 0)) return 0;
  const w = Math.min(box.right, range.right) - Math.max(box.left, range.left);
  const h = Math.min(box.bottom, range.bottom) - Math.max(box.top, range.top);
  return w > 0 && h > 0 ? (w * h) / a : 0;
}

function followBeside(a, b) {
  if (!a || !b) return false;
  const aw = a.right - a.left;
  const ah = a.bottom - a.top;
  const bw = b.right - b.left;
  const bh = b.bottom - b.top;
  if (!(aw > 0 && ah > 0 && bw > 0 && bh > 0)) return false;
  const tw = Math.max(FOLLOW_PAIR_PX, FOLLOW_PAIR_TOL * Math.max(aw, bw));
  const th = Math.max(FOLLOW_PAIR_PX, FOLLOW_PAIR_TOL * Math.max(ah, bh));
  if (Math.abs(aw - bw) > tw || Math.abs(ah - bh) > th || Math.abs(a.top - b.top) > th) return false;
  const gap = FOLLOW_PAIR_GAP * Math.max(aw, bw);
  return Math.abs(b.left - a.right) <= gap || Math.abs(a.left - b.right) <= gap;
}

function bytesToBase64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

function pageKeyMatch(e) {
  return !!e && e.altKey === true && !e.ctrlKey && !e.metaKey && !e.shiftKey
    && (e.code === 'KeyP' || String(e.key || '').toLowerCase() === 'p');
}

// ---- 讀不到畫面的閱讀器改請瀏覽器分享這個分頁（純邏輯；plans/yakuru-tab-capture.md）：被跨來源圖污染的 canvas 讀不到像素，改向瀏覽器要這個分頁的畫面 ----

const TAB_FULL_TOL = 2;
const TAB_MARK_PX = 8;
const TAB_MARK_TOL = 40;
const TAB_MARK_SPREAD = 120;
const TAB_SETTLE_FRAMES = 30;
const TAB_FRAME_MS = 1000;
const TAB_RATIO_TOL = 0.02;
const TAB_ASK_OPTIONS = Object.freeze({ video: Object.freeze({ displaySurface: 'browser' }), audio: false, preferCurrentTab: true,
  selfBrowserSurface: 'include', surfaceSwitching: 'exclude', monitorTypeSurfaces: 'exclude' });
const TAB_MOD_KEYS = Object.freeze(['Alt', 'AltGraph', 'Control', 'Shift', 'Meta', 'OS', 'Fn', 'CapsLock']);

function tabFullyVisible(box, clip, vw, vh) {
  if (!box || !clip) return false;
  const v = [Math.max(clip.left, 0), Math.max(clip.top, 0), Math.min(clip.right, finiteOr(vw, 0)), Math.min(clip.bottom, finiteOr(vh, 0))];
  const b = [box.left, box.top, box.right, box.bottom];
  if (!(v[2] > v[0] && v[3] > v[1])) return false;
  return b.every((x, i) => Number.isFinite(x) && Math.abs(v[i] - x) <= TAB_FULL_TOL);
}

function tabScale(videoW, videoH, viewW, viewH) {
  const [w, h, vw, vh] = [finiteOr(videoW, 0), finiteOr(videoH, 0), finiteOr(viewW, 0), finiteOr(viewH, 0)];
  if (!(w > 0 && h > 0 && vw > 0 && vh > 0)) return null;
  const sx = w / vw;
  const sy = h / vh;
  return Math.abs(sx - sy) / Math.max(sx, sy) <= TAB_RATIO_TOL ? { sx, sy } : null;
}

function tabCropRect(box, scale, videoW, videoH, origin) {
  if (!box || !scale) return null;
  const o = origin || { left: 0, top: 0 };
  const W = finiteOr(videoW, 0);
  const H = finiteOr(videoH, 0);
  const x0 = Math.max(0, Math.round((box.left - o.left) * scale.sx));
  const y0 = Math.max(0, Math.round((box.top - o.top) * scale.sy));
  const x1 = Math.min(W, Math.round((box.right - o.left) * scale.sx));
  const y1 = Math.min(H, Math.round((box.bottom - o.top) * scale.sy));
  return x1 > x0 && y1 > y0 ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : null;
}

// ---- 只拍閱讀器容器（Element Capture；plans/yakuru-tab-element-capture.md）：跟讀開著時把分享中的串流限制成只拍閱讀器容器，Yakuru 的疊層、按鈕、懸浮球拍不進去 ----
const TAB_LIM_TRIES = 5;
const TAB_ISO_READD = 3;
const TAB_PING_MS = 100;
const TAB_MOVE_MAX = 3 * FOLLOW_HOLD_MS;
const TAB_PART_MIN = 0.4;
const TAB_STALL_MS = 500;
const TAB_REF_KEEP = 4;

function tabLimDims(rw, rh, k, k0) {
  const K = finiteOr(k, 0);
  const K0 = finiteOr(k0, 0);
  const s = K > 0 && K0 > 0 ? Math.min(1, K0 / K) : 1;
  return pageScaleDims(Math.round(finiteOr(rw, 0) * s), Math.round(finiteOr(rh, 0) * s));
}

function tabMarkSpots(cw, ch) {
  const half = TAB_MARK_PX / 2;
  return [[0, 0], [1, 0], [0, 1], [1, 1]].map(([r, b]) => ({
    h: r ? 'right' : 'left', v: b ? 'bottom' : 'top', x: r ? cw - half : half, y: b ? ch - half : half,
  }));
}

function tabMarkColors(rand) {
  const r = typeof rand === 'function' ? rand : () => 0.5;
  const pick = (lo, hi) => lo + Math.floor(Math.min(0.999999, Math.max(0, r())) * (hi - lo + 1));
  const out = [];
  for (let i = 0; i < 4; i++) {
    const hi = pick(180, 220);
    const lo = pick(36, hi - TAB_MARK_SPREAD);
    const mid = pick(lo, hi);
    const order = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]][pick(0, 5)];
    const c = [0, 0, 0];
    [hi, lo, mid].forEach((v, k) => { c[order[k]] = v; });
    out.push(c);
  }
  return out;
}

function tabColorMatch(rgba, color) {
  if (!rgba || !color || rgba.length < 3) return false;
  for (let i = 0; i < 3; i++) if (!(Math.abs(rgba[i] - color[i]) <= TAB_MARK_TOL)) return false;
  return true;
}

function tabUserAct(e) {
  if (!isObj(e) || e.isTrusted !== true) return false;
  if (e.type === 'keydown') {
    if (TAB_MOD_KEYS.includes(String(e.key || '')) || pageKeyMatch(e)) return false;
  } else if (e.type !== 'pointerdown' && e.type !== 'wheel') return false;
  const own = (n) => !!n && typeof n.id === 'string' && /^yakuru-/.test(n.id);
  for (let n = e.target, d = 0; n && d < 64; d++, n = n.parentNode || n.host || null) if (own(n)) return false;
  try { if (typeof e.composedPath === 'function' && Array.prototype.some.call(e.composedPath(), own)) return false; } catch (_) { }
  return true;
}

// ---- 直播字幕（純邏輯；plans/imt-lite-m8-twitch.md 第 4 批、修訂 10–14）：不切句，只降到 16 kHz、受限增益、每 0.5 秒一塊 ----

const LIVE_START_PATH = '/translate/live/start';
const LIVE_CHUNK_PATH = '/translate/live/chunk';
const LIVE_POLL_PATH = '/translate/live/poll';
const LIVE_STOP_PATH = '/translate/live/stop';
const LIVE_SHORTCUTS = Object.freeze(['Alt+L', 'Alt+Shift+L', 'off']);
const LIVE_RATE = 16000;
const LIVE_CHUNK_SAMPLES = 8000;
const DEFAULT_LIVE = Object.freeze({ enabled: true, displayLines: 3, shortcut: 'Alt+L' });
const TWITCH_RESERVED_RE = /^(?:directory|videos|settings|subscriptions|inventory|drops|wallet|search|downloads|jobs|turbo|moderator|popout|friends|messages|payments|prime|store|p)$/i;
const LIVE_ERROR_KEYS = Object.freeze({
  WHISPER_PYTHON_NOT_FOUND: 'livePython', WHISPER_DEPS_MISSING: 'livePython', WHISPER_MODEL_MISSING: 'livePython', WHISPER_LOAD_FAILED: 'liveLoadFail', ISOLATION_CHECK_FAILED: 'isolationFailed',
  SHUTTING_DOWN: 'serverDown', FEATURE_DISABLED: 'liveOff', SESSION_REPLACED: 'liveReplaced',
  PLAMO_MISSING: 'livePlamo', PLAMO_LOAD_FAILED: 'livePlamo', PLAMO_CRASHED: 'livePlamo', PLAMO_LANG_UNSUPPORTED: 'livePlamo',
  HAAS_UNAVAILABLE: 'liveHaas', HAAS_MODEL_MISSING: 'liveHaasModel',
  SCRIPT_TOO_OLD: 'scriptTooOld',
  CLAUDE_NOT_LOGGED_IN: 'claudeNotLoggedIn', CLAUDE_NOT_FOUND: 'claudeMissing',
  GOOGLE_UNAVAILABLE: 'liveGoogle', GOOGLE_RATE_LIMITED: 'liveGoogle', GOOGLE_BAD_RESPONSE: 'liveGoogle',
});

function twitchChannelOf(href) {
  const m = /^https:\/\/(?:www\.|m\.)?twitch\.tv\/(\w{2,25})\/?(?:[?#]|$)/.exec(String(href || ''));
  return m && !TWITCH_RESERVED_RE.test(m[1]) ? m[1].toLowerCase() : '';
}

// Twitch 頁面的路由（plans/yakuru-twitch-vod.md 包 1）：channel＝頻道頁（id 同 twitchChannelOf）、video＝錄影 /videos/<數字>、clip＝精華片段；其他回 null
function twitchRouteOf(href) {
  const s = String(href || '');
  const ch = twitchChannelOf(s);
  if (ch) return { kind: 'channel', id: ch };
  let m = /^https:\/\/(?:www\.|m\.)?twitch\.tv\/videos\/(\d{1,12})(?:[/?#]|$)/.exec(s);
  if (m) return { kind: 'video', id: `twitch:v:${m[1]}` };
  m = /^https:\/\/(?:www\.|m\.)?twitch\.tv\/(\w{2,25})\/clip\/([\w-]{1,100})(?:[/?#]|$)/.exec(s);
  if (m && !TWITCH_RESERVED_RE.test(m[1])) return { kind: 'clip', id: `twitch:clip:${m[2]}` };
  m = /^https:\/\/clips\.twitch\.tv\/([\w-]{1,100})(?:[/?#]|$)/.exec(s);
  if (m && !/^(?:embed|create)$/i.test(m[1])) return { kind: 'clip', id: `twitch:clip:${m[1]}` };
  return null;
}

function twitchIsLive(o) {
  const p = isObj(o) ? o : {};
  const d = Number(p.duration);
  return p.badge === true && p.ready === true && p.ended !== true && (!Number.isFinite(d) || d > 1e6);
}

const YT_RESERVED_RE = /^(?:feed|results|shorts|watch|live|embed|playlist|channel|c|user|account|premium|gaming|music|kids|hashtag|post|signin|logout|redirect|about|t|s|v|e|youtubei|api|upload|studio|attribution_link|source|storefront|new|ads|creators|jobs|trends|howyoutubeworks|podcasts|movies|courses|learning|sports|fashion|news)$/i;

function youtubeRouteOf(href) {
  const s = String(href || '');
  const m = /^https:\/\/www\.youtube\.com\/(?:watch\?(?:[^#]*&)?v=([\w-]{11})(?![\w-])|live\/([\w-]{11})(?![\w-]))/.exec(s);
  if (m) return { id: m[1] || m[2] };
  const c = /^https:\/\/www\.youtube\.com\/(?:(?:c|user|channel)\/[^/?#]+|([^/?#]+))\/live\/?(?:[?#]|$)/.exec(s);
  return c && !(c[1] && c[1][0] !== '@' && YT_RESERVED_RE.test(c[1])) ? { id: '' } : null;
}

function youtubeIdOf(route, player, page, ad, bound) {
  const ok = (v) => (typeof v === 'string' && /^[\w-]{11}$/.test(v) ? v : '');
  const p = ad ? '' : ok(player);
  if (!route) return '';
  if (route.id) return bound || !p || p === route.id ? route.id : '';
  return p || ok(page);
}

function liveClipRect(r, clips) {
  const o = { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
  for (const c of clips) for (const k in o) o[k] = (k === 'left' || k === 'top' ? Math.max : Math.min)(o[k], c[k]);
  return o.right > o.left && o.bottom > o.top ? o : null;
}

function liveRectVisible(r, vw, vh) {
  if (!isObj(r)) return false;
  const v = [r.left, r.top, r.right, r.bottom].map((n) => finiteOr(n, NaN));
  if (!v.every(Number.isFinite) || !(vw > 0 && vh > 0)) return false;
  const [left, top, right, bottom] = v;
  return right > left && bottom > top && right > 0 && left < vw && bottom > 0 && top < vh;
}

const LIVE_MIN_VISIBLE_RATIO = 0.25;

function liveVisibleRatio(seen, a, vw, vh) {
  if (!liveRectVisible(seen, vw, vh) || !isObj(a)) return 0;
  const [left, top, right, bottom] = [seen.left, seen.top, seen.right, seen.bottom].map((n) => finiteOr(n, NaN));
  const [al, at, ar, ab] = [a.left, a.top, a.right, a.bottom].map((n) => finiteOr(n, NaN));
  const area = (ar - al) * (ab - at);
  if (!(ar > al && ab > at && area > 0)) return 0;
  const w = Math.min(right, vw) - Math.max(left, 0);
  const h = Math.min(bottom, vh) - Math.max(top, 0);
  return Math.min(1, (w * h) / area);
}

function liveBlockOf(settings) {
  const x = isObj(settings) && isObj(settings.live) ? settings.live : null;
  const D = DEFAULT_LIVE;
  return x && { enabled: boolOr(x.enabled, D.enabled), displayLines: intIn(x.displayLines, 1, 4, D.displayLines),
    shortcut: LIVE_SHORTCUTS.indexOf(x.shortcut) !== -1 ? x.shortcut : D.shortcut };
}

function liveSettingsView(settings) {
  const b = settingsView(settings);
  const blk = liveBlockOf(settings);
  return { known: !!blk, targetLang: b.targetLang, uiLang: b.uiLang, displayMode: b.displayMode, disabledSites: b.disabledSites,
    translation: b.translation, source: b.source, ...(blk || DEFAULT_LIVE) };
}

function liveCacheView(raw) {
  const v = storedObjectOf(raw);
  return liveSettingsView(v && v.schema === SETTINGS_CACHE_SCHEMA ? v : null);
}

function matchLiveShortcut(e, s) {
  return isObj(e) && (s === 'Alt+L' || s === 'Alt+Shift+L') && e.code === 'KeyL' && e.altKey === true && e.ctrlKey !== true && e.metaKey !== true
    && (e.shiftKey === true) === (s === 'Alt+Shift+L');
}

// ---- YouTube 一般影片的語音字幕（plans/imt-lite-vod-speech.md）：具名常數，各自代表的狀態條件 ----
const VOD_CAPTURE_LAG_S = 0;
const VOD_JOIN_GAP_S = 0.25;
const VOD_EDGE_S = 0.05;
const VOD_BUFFER_READY = 3;
const VOD_SELF_MARGIN_S = 0.01;
const VOD_CUE_HOLD_S = 2;
const VOD_STORE_MAX = 5000;
const VOD_MIN_CHUNK_SAMPLES = 160;
const VOD_IDLE_WAIT_MS = 1500;
const VOD_FAST_RATE = 1.5;
const VOD_NOTICE_MS = 4000;
const LIVE_FALLBACK_NOTICE_MS = 8000;
// 其他網站（通用介面，plans/yakuru-asr-any-site.md）：影片在畫面上至少這麼大才算（160×90；避開 0×0 的小影片與縮圖預覽）
const LIVE_GEN_MIN_AREA = 160 * 90;
const LIVE_WAKE_MS = 1500;
const LIVE_GEN_DUR_JUMP_S = LIVE_CHUNK_SAMPLES / LIVE_RATE;
const VOD_CHUNK_LOG_MAX = 2400;

function createLiveChunker(rate) {
  const R = finiteOr(rate, LIVE_RATE);
  const r = Math.max(1, R / LIVE_RATE);
  const acc = new Float32Array(LIVE_CHUNK_SAMPLES);
  const peaks = [];
  let carry = new Float32Array(0);
  let carryT = null;
  let carryRate = 1;
  let n = 0;
  let t0 = null;
  let tRate = 1;
  function encode() {
    let pk = 0;
    for (let i = 0; i < n; i++) pk = Math.max(pk, Math.abs(acc[i]));
    if (peaks.push(pk) > 6) peaks.shift();
    const gain = Math.min(20, 0.9 / Math.max(1e-9, ...peaks));
    let s = '';
    for (let i = 0; i < n; i++) {
      const v = Math.max(-32768, Math.min(32767, Math.round(acc[i] * gain * 32767)));
      s += String.fromCharCode(v & 255, (v >> 8) & 255);
    }
    const c = { pcmBase64: btoa(s), gain };
    if (t0 !== null) { c.t0 = t0; c.rate = tRate; c.t1 = t0 + (n / LIVE_RATE) * tRate; }
    n = 0;
    t0 = null;
    return c;
  }
  return {
    push(x, timing) {
      const buf = new Float32Array(carry.length + x.length);
      buf.set(carry);
      buf.set(x, carry.length);
      const timed = isObj(timing) && Number.isFinite(timing.end) && Number.isFinite(timing.rate) && timing.rate > 0;
      const x0 = timed ? timing.end - (x.length / R) * timing.rate : null;
      const k0 = carry.length;
      const at = (i) => (i < k0 ? (carryT === null ? null : carryT + (i / R) * carryRate) : (timed ? x0 + ((i - k0) / R) * timing.rate : null));
      const rateAt = (i) => (i < k0 ? carryRate : (timed ? timing.rate : 1));
      const m = Math.floor(buf.length / r);
      const out = [];
      for (let i = 0; i < m; i++) {
        const a = Math.floor(i * r);
        const b = Math.floor((i + 1) * r);
        if (n === 0) { t0 = at(a); tRate = rateAt(a); }
        let s = 0;
        for (let j = a; j < b; j++) s += buf[j];
        acc[n++] = s / (b - a);
        if (n === LIVE_CHUNK_SAMPLES) out.push(encode());
      }
      const k = Math.floor(m * r);
      carryT = at(k);
      carryRate = rateAt(k);
      carry = buf.slice(k);
      return out;
    },
    drain() {
      if (n < VOD_MIN_CHUNK_SAMPLES) { n = 0; t0 = null; return null; }
      return encode();
    },
    reset() {
      n = 0;
      t0 = null;
      carry = new Float32Array(0);
      carryT = null;
    },
  };
}

function vodSpanToMedia(span, log) {
  const a = isObj(span) && isObj(log) ? log[span.startSeq] : null;
  const b = a ? log[span.endSeq] : null;
  if (!isObj(a) || !isObj(b)) return null;
  return { start: a.t0 + (span.startMs / 1000) * a.rate, end: b.t0 + (span.endMs / 1000) * b.rate };
}

function vodRangesAdd(ranges, a, b, gap = VOD_JOIN_GAP_S) {
  if (!(b > a)) return ranges.slice();
  const out = [];
  let lo = a;
  let hi = b;
  for (const [x, y] of ranges) {
    if (y + gap < lo || x - gap > hi) out.push([x, y]);
    else { lo = Math.min(lo, x); hi = Math.max(hi, y); }
  }
  out.push([lo, hi]);
  return out.sort((p, q) => p[0] - q[0]);
}
function vodRangesRemove(ranges, a, b) {
  const out = [];
  for (const [x, y] of ranges) {
    if (y <= a || x >= b) { out.push([x, y]); continue; }
    if (x < a) out.push([x, a]);
    if (y > b) out.push([b, y]);
  }
  return out;
}
const vodRangeAt = (ranges, t) => ranges.find(([x, y]) => x <= t && t < y) || null;
const vodRangesHas = (ranges, t) => !!vodRangeAt(ranges, t);

function vodCuesAt(cues, t, max) {
  return cues.filter((c) => c.start <= t && t < c.end + VOD_CUE_HOLD_S).sort((a, b) => a.start - b.start).slice(-Math.max(1, max));
}

function vodSettle(chunks, pos) {
  const moved = [];
  const rest = [];
  for (const c of chunks) {
    const from = Number.isFinite(c.done) ? c.done : c.t0;
    if (c.seq < pos.seq) { if (c.t1 > from) moved.push([from, c.t1]); continue; }
    if (c.seq === pos.seq) {
      const mid = Math.min(c.t1, c.t0 + (pos.ms / 1000) * c.rate);
      if (mid > from) moved.push([from, mid]);
      if (mid >= c.t1) continue;
      rest.push(mid > from ? { ...c, done: mid } : c);
      continue;
    }
    rest.push(c);
  }
  return { chunks: rest, moved };
}

function vodStoreAdd(store, cue, max = VOD_STORE_MAX) {
  const overlap = (a, b) => Math.min(a.end, b.end) - Math.max(a.start, b.start);
  const half = (a, b) => Math.min(a.end - a.start, b.end - b.start) / 2;
  const cues = store.cues.filter((c) => !(overlap(c, cue) > 0 && overlap(c, cue) >= half(c, cue)));
  cues.push({ ...cue, k: store.n + 1 });
  let done = store.done;
  while (cues.length > max) {
    let i = 0;
    for (let j = 1; j < cues.length; j++) if (cues[j].k < cues[i].k) i = j;
    const [old] = cues.splice(i, 1);
    const range = vodRangeAt(done, old.start);
    if (!range) continue;
    const next = cues.filter((c) => c.start > old.start && c.start < range[1]).sort((a, b) => a.start - b.start)[0];
    done = vodRangesRemove(done, old.start, next ? next.start : range[1]);
  }
  return { cues, done, n: store.n + 1 };
}

// 暫定字幕（plans/imt-lite-live-interim.md）：伺服器有帶整數的 interimRev（這個會話啟用了暫定）才多帶 interimRev 與 interim
// 一般影片（plans/imt-lite-vod-speech.md）：項目的 span（四個非負整數；不合法只丟這個欄位，不讓整份回應作廢）、settled（{ seq, ms }）、flushed、暫定的 startSeq，合法才帶
function livePollView(j) {
  if (!isObj(j) || typeof j.state !== 'string' || !Number.isInteger(j.cursor) || !Array.isArray(j.items)) return null;
  const str = (v) => (typeof v === 'string' ? v : '');
  const num = (v) => (Number.isFinite(v) ? v : null);
  const idx = (v) => Number.isInteger(v) && v >= 0;
  const items = [];
  for (const it of j.items) {
    if (!isObj(it) || !Number.isInteger(it.id)) return null;
    const o = { id: it.id, src: str(it.src), dst: str(it.dst), lang: str(it.lang), skipped: it.skipped === true, error: str(it.error), reason: str(it.reason) };
    if (Number.isInteger(it.uttId)) o.uttId = it.uttId;
    const en = engineNameOf(it);
    if (en) o.engine = en;
    for (const k of ['firstSentAt', 'lastSentAt']) if (num(it[k]) !== null) o[k] = it[k];
    const sp = it.span;
    if (isObj(sp) && ['startSeq', 'startMs', 'endSeq', 'endMs'].every((k) => idx(sp[k]))) o.span = { startSeq: sp.startSeq, startMs: sp.startMs, endSeq: sp.endSeq, endMs: sp.endMs };
    items.push(o);
  }
  const out = { state: j.state, errorCode: str(j.errorCode), cursor: j.cursor, items };
  if (j.noInstance === true) out.noInstance = true;
  if (Number.isInteger(j.interimRev)) {
    const x = j.interim;
    out.interimRev = j.interimRev;
    out.interim = isObj(x) && Number.isInteger(x.uttId) && typeof x.src === 'string'
      ? { uttId: x.uttId, src: x.src, dst: str(x.dst), lang: str(x.lang), audioMs: num(x.audioMs), whisperMs: num(x.whisperMs), firstSentAt: num(x.firstSentAt),
        ...(idx(x.startSeq) ? { startSeq: x.startSeq } : {}) }
      : null;
  }
  if (isObj(j.settled) && idx(j.settled.seq) && idx(j.settled.ms)) out.settled = { seq: j.settled.seq, ms: j.settled.ms };
  if (idx(j.flushed)) out.flushed = j.flushed;
  if (idx(j.resetSeq)) out.resetSeq = j.resetSeq;
  return out;
}

const LIVE_INTERIM_MAX_AGE_MS = 8000;
function liveInterimNext(prev, v, now, maxAgeMs = LIVE_INTERIM_MAX_AGE_MS) {
  let s = prev;
  if (isObj(v) && Number.isInteger(v.interimRev) && !(prev && (v.interimRev < prev.rev || v.interimRev === prev.dead))) {
    const old = prev && prev.it;
    const it = v.interim || null;
    const same = !!old && !!it && old.uttId === it.uttId && old.src === it.src && old.dst === it.dst;
    s = { rev: v.interimRev, it: same ? old : it, at: same ? prev.at : now };
    if (s.it && Array.isArray(v.items) && v.items.some((x) => Number.isInteger(x.uttId) && x.uttId >= s.it.uttId)) s = { ...s, it: null, at: now };
  }
  if (s && s.it && now - s.at > maxAgeMs) s = { ...s, it: null, at: now, dead: s.rev };
  return s;
}

function liveWantsInterim(settings) {
  return isObj(settings) && isObj(settings.live) && settings.live.interim === true;
}

function liveTailFit(text, emBudget) {
  const s = [...String(text)];
  const w = (c) => (/[ᄀ-ᅟ⺀-꓏가-힣豈-﫿︰-﹏＀-｠￠-￦]/.test(c) ? 1 : 0.55);
  let total = 0;
  for (const c of s) total += w(c);
  if (total <= emBudget) return s.join('');
  let used = 1;
  let i = s.length;
  while (i > 0 && used + w(s[i - 1]) <= emBudget) { used += w(s[i - 1]); i -= 1; }
  return `…${s.slice(i).join('')}`;
}

const LIVE_INTERIM_CSS = '.cue.interim{opacity:.78;}.cue.interim .line{white-space:nowrap;overflow:hidden;}.cue.interim .line>span{font-style:italic;}';
const LIVE_INTERIM_FONT_PCT = 90;

// 頻道標籤文字 → Whisper 語言代碼（plans/imt-lite-live-lang.md 步驟 1）：認不出的忽略、去重、最多 3 個
const LIVE_TAG_LANGS = { zh: /^(?:中文|chinese|華語|华语|國語|国语|普通話|普通话|漢語|汉语|(?:繁體|繁体|簡體|简体)中文|中文\((?:繁體|繁体|簡體|简体)\))$/,
  yue: /^(?:粵語|粤语|廣東話|广东话|cantonese)$/, ja: /^(?:日本語|japanese|日文|日語|日语)$/, en: /^(?:english|英文|英語|英语)$/,
  ko: /^(?:한국어|korean|韓文|韩文|韓語|韩语|韓國語|韩国语)$/ };
function liveLangsOf(tags) {
  const out = [];
  for (const t of Array.isArray(tags) ? tags : []) {
    const k = String(t).toLowerCase().replace(/\s+/g, '').replace(/（/g, '(').replace(/）/g, ')');
    for (const c in LIVE_TAG_LANGS) if (LIVE_TAG_LANGS[c].test(k) && out.indexOf(c) === -1 && out.length < 3) out.push(c);
  }
  return out;
}

function liveNearSame(a, b, ra = a, rb = b) {
  const x = [...a];
  const y = [...b];
  const nums = (s) => String([...s.replace(/[０-９．－＋]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xFEE0))
    .matchAll(/[-+−負负]?[\d零〇一二兩两三四五六七八九十廿卅卌百千萬万億亿]+(?:[.點点][\d零〇一二兩两三四五六七八九]+)*(?=([天日點点时時小分秒個个次年月週周星人位元塊块張张本件條条號号歲岁倍半成萬千百十])?)/g)]
    .filter((m) => m[0] !== '一' || m[1]).map((m) => m[0]));
  const negs = (s) => s.replace(/[^不沒没別别非無无未莫]/g, '').length;
  if (Math.min(x.length, y.length) < 4 || nums(ra) !== nums(rb) || negs(a) !== negs(b)) return false;
  let p = Array.from({ length: y.length + 1 }, (_, j) => j);
  for (let i = 0; i < x.length; i++) {
    const c = [i + 1];
    for (let j = 0; j < y.length; j++) c.push(Math.min(p[j + 1] + 1, c[j] + 1, p[j] + (x[i] === y[j] ? 0 : 1)));
    p = c;
  }
  return 1 - p[y.length] / Math.max(x.length, y.length) >= 0.8;
}

function liveLinesAfter(lines, items, max, now, target) {
  const add = [];
  for (const it of items) { const l = liveLineOf(it, target); if (l) add.push({ ...l, at: now }); }
  return lines.concat(add).filter((l) => now - l.at <= 15000).slice(-max);
}

function liveLineOf(it, target) {
  if (it.error || !(it.skipped ? it.reason === 'target-lang' && it.src.trim() : it.dst.trim())) return null;
  if (it.skipped) return { src: '', dst: it.src, lang: it.lang };
  const bare = (s) => s.replace(/(?<![A-Za-z0-9])\p{P}+|\p{P}+(?![A-Za-z0-9])/gu, '').replace(/\s+/g, '');
  const a = bare(it.src);
  const b = bare(it.dst);
  const one = a === b || (/^zh/.test(target) && it.lang === 'zh' && liveNearSame(a, b, it.src, it.dst));
  return { src: one ? '' : it.src, dst: it.dst, lang: it.lang };
}

// 引擎提示（plans/yakuru-engine-hint.md H2）：這批要上畫面的項目裡，第一句「真的有譯文」的句子用的引擎；沒有回 ''。
function liveEngineHintOf(items) {
  for (const it of Array.isArray(items) ? items : []) {
    if (!isObj(it) || it.error || it.skipped || typeof it.dst !== 'string' || !it.dst.trim()) continue;
    const en = engineNameOf(it);
    if (en) return en;
  }
  return '';
}

function liveStatusOf(state, code, noInstance) {
  if (state === 'ready') return { key: null, fatal: false };
  if (state !== 'error') return { key: 'liveLoading', fatal: false };
  if (noInstance === true) return { key: 'liveNoInstance', fatal: true };
  return hasOwnKey(LIVE_ERROR_KEYS, code) ? { key: LIVE_ERROR_KEYS[code], fatal: true } : { key: 'liveRetry', fatal: false };
}

function liveIssueOf(r) {
  const x = isObj(r) ? r : {};
  const status = finiteOr(x.status, 0);
  if (status === 200 || status === 202) return null;
  const code = errorCodeOf(x.json) || '';
  if (x.failure || !status) return { key: 'serverDown', act: 'retry', code: x.failure || 'network' };
  if (code === 'SESSION_NOT_FOUND') return { key: 'liveFailed', act: 'restart', code };
  if (hasOwnKey(LIVE_ERROR_KEYS, code)) return { key: LIVE_ERROR_KEYS[code], act: 'stop', code };
  if (status === 401 || status === 403) return { key: 'badToken', act: 'stop', code };
  return { key: status === 404 ? 'serverOutdated' : 'liveFailed', act: 'stop', code };
}

// [shell-begin] 外殼範圍（共三段，都用這一對標記）：只有重裝才換得掉、新版換不掉的程式——分流、選版本、驗證、執行與隔離等。

const SHELL_VERSION = 4;

const LOADER_MAX_CODE_BYTES = 2 * 1024 * 1024;
const LOADER_SCHEMA = 1;
const HEX64_RE = /^[0-9a-f]{64}$/;
const LOADER_BAD_MAX = 8;
const FRAME_BOOT_MAX_BYTES = 64 * 1024;

const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

function sha256Bytes(bytes) {
  const len = bytes.length;
  const total = Math.ceil((len + 9) / 64) * 64;
  const buf = new Uint8Array(total);
  buf.set(bytes);
  buf[len] = 0x80;
  const dv = new DataView(buf.buffer);
  dv.setUint32(total - 8, Math.floor(len / 0x20000000));
  dv.setUint32(total - 4, (len * 8) >>> 0);
  const H = new Uint32Array([0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]);
  const W = new Uint32Array(64);
  for (let off = 0; off < total; off += 64) {
    for (let i = 0; i < 16; i++) W[i] = dv.getUint32(off + i * 4);
    for (let i = 16; i < 64; i++) {
      const a = W[i - 15];
      const b = W[i - 2];
      const s0 = ((a >>> 7) | (a << 25)) ^ ((a >>> 18) | (a << 14)) ^ (a >>> 3);
      const s1 = ((b >>> 17) | (b << 15)) ^ ((b >>> 19) | (b << 13)) ^ (b >>> 10);
      W[i] = (W[i - 16] + s0 + W[i - 7] + s1) | 0;
    }
    let a = H[0]; let b = H[1]; let c = H[2]; let d = H[3];
    let e = H[4]; let f = H[5]; let g = H[6]; let h = H[7];
    for (let i = 0; i < 64; i++) {
      const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
      const t1 = (h + S1 + ((e & f) ^ (~e & g)) + SHA256_K[i] + W[i]) | 0;
      const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
      const t2 = (S0 + ((a & b) ^ (a & c) ^ (b & c))) | 0;
      h = g; g = f; f = e; e = (d + t1) | 0;
      d = c; c = b; b = a; a = (t1 + t2) | 0;
    }
    H[0] += a; H[1] += b; H[2] += c; H[3] += d; H[4] += e; H[5] += f; H[6] += g; H[7] += h;
  }
  const out = new Uint8Array(32);
  const odv = new DataView(out.buffer);
  for (let i = 0; i < 8; i++) odv.setUint32(i * 4, H[i]);
  return out;
}

function hmacSha256Bytes(key, data) {
  const k = key.length > 64 ? sha256Bytes(key) : key;
  const inner = new Uint8Array(64 + data.length);
  const outer = new Uint8Array(64 + 32);
  for (let i = 0; i < 64; i++) {
    const kb = i < k.length ? k[i] : 0;
    inner[i] = kb ^ 0x36;
    outer[i] = kb ^ 0x5c;
  }
  inner.set(data, 64);
  outer.set(sha256Bytes(inner), 64);
  return sha256Bytes(outer);
}

function bytesToHex(u8) {
  let s = '';
  for (let i = 0; i < u8.length; i++) s += (u8[i] < 16 ? '0' : '') + u8[i].toString(16);
  return s;
}

function hmacSha256Hex(keyStr, dataStr) {
  const enc = new TextEncoder();
  return bytesToHex(hmacSha256Bytes(enc.encode(String(keyStr)), enc.encode(String(dataStr))));
}

function equalHex(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function parseSemver(v) {
  if (typeof v !== 'string' || v.length > 20) return null;
  const m = /^(\d+)\.(\d+)\.(\d+)$/.exec(v);
  return m ? [m[1], m[2], m[3]] : null;
}

function compareVersions(a, b) {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  if (!pa || !pb) return null;
  for (let i = 0; i < 3; i++) {
    const x = pa[i].replace(/^0+(?=\d)/, '');
    const y = pb[i].replace(/^0+(?=\d)/, '');
    if (x.length !== y.length) return x.length > y.length ? 1 : -1;
    if (x !== y) return x > y ? 1 : -1;
  }
  return 0;
}

function parseLoaderJson(raw) {
  if (typeof raw !== 'string' || raw === '') return null;
  try {
    const v = JSON.parse(raw);
    return isObj(v) ? v : null;
  } catch (_) {
    return null;
  }
}

function parseBadList(raw) {
  let v;
  try { v = typeof raw === 'string' && raw !== '' ? JSON.parse(raw) : null; } catch (_) { return []; }
  const okEntry = (e) => isObj(e) && typeof e.signature === 'string' && HEX64_RE.test(e.signature);
  if (Array.isArray(v)) return v.filter(okEntry).slice(0, LOADER_BAD_MAX);
  return okEntry(v) ? [v] : [];
}

function addBadEntry(raw, entry) {
  return [entry, ...parseBadList(raw).filter((e) => e.signature !== entry.signature)].slice(0, LOADER_BAD_MAX);
}

function checkLoaderCode(code, version, maxBytes) {
  if (typeof code !== 'string' || code === '') return { reason: 'bad-code' };
  const bytes = new TextEncoder().encode(code);
  if (bytes.length > (Number.isFinite(maxBytes) ? maxBytes : LOADER_MAX_CODE_BYTES)) return { reason: 'too-large' };
  const h = parseUserscriptHeader(code).version;
  if (!h || h.length !== 1 || h[0] !== version) return { reason: 'header-mismatch' };
  return { bytes };
}

function signatureMatches(token, bytes, signature) {
  return HEX64_RE.test(signature) && equalHex(bytesToHex(hmacSha256Bytes(new TextEncoder().encode(token), bytes)), signature);
}

function validateOverrideRecord(raw, opts) {
  const o = isObj(opts) ? opts : {};
  const fail = (reason, keep) => ({ ok: false, reason, keep: keep === true });
  let rec;
  try { rec = JSON.parse(raw); } catch (_) { return fail('bad-json'); }
  if (!isObj(rec) || rec.schema !== LOADER_SCHEMA) return fail('bad-schema');
  if (!parseSemver(rec.version)) return fail('bad-version');
  if (compareVersions(rec.version, o.builtinVersion) !== 1) return fail('not-newer');
  const c = checkLoaderCode(rec.code, rec.version, o.maxBytes);
  if (c.reason) return fail(c.reason);
  if (typeof o.token !== 'string' || o.token === '' || typeof o.origin !== 'string' || o.origin === '') return fail('not-paired', true);
  if (rec.origin !== o.origin) return fail('origin-mismatch');
  if (!signatureMatches(o.token, c.bytes, rec.signature)) return fail('bad-signature');
  return { ok: true, version: rec.version, code: rec.code, signature: rec.signature };
}

function frameBootSignature(token, version, code) {
  return hmacSha256Hex(token, `${version}\n${code}`);
}

function validateFrameBoot(raw, opts) {
  const o = isObj(opts) ? opts : {};
  const fail = (reason, keep) => ({ ok: false, reason, keep: keep === true });
  let rec;
  try { rec = JSON.parse(raw); } catch (_) { return fail('bad-json'); }
  if (!isObj(rec) || rec.schema !== LOADER_SCHEMA) return fail('bad-schema');
  if (!parseSemver(rec.version)) return fail('bad-version');
  if (compareVersions(rec.version, o.builtinVersion) !== 1) return fail('not-newer', true);
  if (typeof rec.code !== 'string' || rec.code === '') return fail('bad-code');
  if (new TextEncoder().encode(rec.code).length > (Number.isFinite(o.maxBytes) ? o.maxBytes : FRAME_BOOT_MAX_BYTES)) return fail('too-large');
  if (typeof o.token !== 'string' || o.token === '' || typeof o.origin !== 'string' || o.origin === '') return fail('not-paired', true);
  if (rec.origin !== o.origin) return fail('origin-mismatch');
  if (typeof rec.signature !== 'string' || !HEX64_RE.test(rec.signature)
    || !equalHex(frameBootSignature(o.token, rec.version, rec.code), rec.signature)) return fail('bad-signature');
  return { ok: true, version: rec.version, code: rec.code, signature: rec.signature };
}

function validateUpdateResponse(json, opts) {
  const o = isObj(opts) ? opts : {};
  const fail = (reason) => ({ ok: false, reason });
  if (!isObj(json) || typeof json.version !== 'string' || typeof json.code !== 'string'
    || typeof json.signature !== 'string' || !HEX64_RE.test(json.signature)) return fail('bad-shape');
  if (!parseSemver(json.version)) return fail('bad-version');
  if (compareVersions(json.version, o.builtinVersion) !== 1) return fail('not-newer');
  if (o.storedOverrideVersion && compareVersions(json.version, o.storedOverrideVersion) !== 1) return fail('not-newer-than-stored');
  const c = checkLoaderCode(json.code, json.version, o.maxBytes);
  if (c.reason) return fail(c.reason);
  if (typeof o.token !== 'string' || o.token === '') return fail('not-paired');
  if (Array.isArray(o.badSignatures) && o.badSignatures.includes(json.signature)) return fail('quarantined');
  if (!signatureMatches(o.token, c.bytes, json.signature)) return fail('bad-signature');
  return { ok: true, version: json.version, code: json.code, signature: json.signature };
}

function decideBoot(input) {
  const p = isObj(input) ? input : {};
  const hasRecord = typeof p.record === 'string' && p.record !== '';
  const builtin = (reason, clearOverride) => ({ run: 'builtin', reason, clearOverride });
  if (p.isSettings) return builtin('settings-page', false);
  if (p.disabled === true) return builtin('disabled', hasRecord);
  if (!hasRecord) return builtin('none', false);
  const v = validateOverrideRecord(p.record, {
    builtinVersion: p.builtinVersion, token: p.token, origin: p.origin, maxBytes: p.maxBytes,
  });
  if (!v.ok) return builtin(v.reason, !v.keep);
  if (parseBadList(p.bad).some((e) => e.signature === v.signature)) return builtin('quarantined', true);
  return { run: 'override', rec: { version: v.version, code: v.code, signature: v.signature }, reason: 'valid', clearOverride: false };
}
// [shell-end]

const pure = {
  VERSION,
  SHELL_VERSION,
  SHELL_NEEDED,
  FRAME_BOOT_MAX_BYTES,
  frameBootSignature,
  validateFrameBoot,
  frameProto,
  frameBootMain,
  frameBootSource,
  MAX_SUBTITLE_BYTES,
  SUBTITLE_PATH_RE,
  DIAG_PREFIX,
  DEFAULT_SERVER_ORIGIN,
  isSubtitleUrl,
  requestUrlOf,
  stripQuery,
  shortHash,
  looksLikeTtml,
  countParagraphs,
  getXmlLang,
  decodeEntities,
  firstCueText,
  hasCjk,
  getHeader,
  makeParallelXhr,
  SCRIPT_VERSION_HEADER,
  SCRIPT_TOO_OLD_CODE,
  isFeatureRequestUrl,
  createScriptGate,
  parseJsonSafe,
  sortedKeys,
  errorCodeOf,
  isAllowedServerOrigin,
  isSettingsPage,
  isPrimeVideoPage,
  readBodyBounded,
  createFetchWrapper,
  parseUserscriptHeader,
  normalizeLang,
  shouldSkipTranslation,
  parseTtml,
  parseTimeExpr,
  CHUNK_MAX_CUES,
  CHUNK_MAX_CHARS,
  CUE_MAX_CHARS,
  CONTEXT_MAX_CUES,
  CONTEXT_MAX_CHARS,
  RETRY_DELAY_MS,
  BACKOFF_BASE_MS,
  NATIVE_OFF_AFTER_MS,
  TITLE_MAX_CHARS,
  chunkCues,
  chunkIndexAt,
  FIRST_LINES_MAX_CUES,
  FIRST_LINES_TIMEOUT_MS,
  buildFirstLinesChunk,
  SPEAKER_MAX_CHARS,
  SPEAKERS_MAX_ITEMS,
  GLOSSARY_MAX_ENTRIES,
  GLOSSARY_SOURCE_MAX_CHARS,
  GLOSSARY_TARGET_MAX_CHARS,
  GLOSSARY_TIMEOUT_MS,
  extractSpeakers,
  validGlossaryEntries,
  glossaryHash,
  planOrder,
  classifyError,
  stopReasonOf,
  STOP_REASON_BY_CODE,
  claudeIssueKey,
  aiIssueKey,
  aiOfModel,
  taskModelOf,
  fallbackEngineOf,
  fallbackNoteKey,
  engineNameOf,
  engineLabel,
  ENGINE_HINT_MS,
  webEngineSeenOf,
  backoffDelay,
  createScheduler,
  TICKET_SUBMIT_TIMEOUT_MS,
  TICKET_POLL_EXTRA_MS,
  TICKET_LIST_MAX,
  createTicketTransport,
  buildCueIndex,
  activeCues,
  renderKey,
  trackKey,
  pickTitle,
  nativeCaptionsNext,
  nativeMissingStep,
  // 自動對齊、手動微調、狀態標籤（plans/imt-lite-subtitle-sync.md）
  ALIGN_CONFIRM_N,
  ALIGN_AGREE_MS,
  ALIGN_BIG_MS,
  ALIGN_REFINE_MS,
  ALIGN_WINDOW,
  MANUAL_STEP_MS,
  MANUAL_MAX_MS,
  OFFSET_STORE_KEY,
  OFFSET_STORE_MAX,
  normCaptionText,
  buildTextLookup,
  alignCandidates,
  alignConfirm,
  alignStep,
  AD_PROVISIONAL_MAX_MS,
  adProvisionalOffset,
  adAnchorWindow,
  adAnchorPick,
  workIdOf,
  offsetKeyOf,
  readStoredOffset,
  writeStoredOffset,
  stepManualOffset,
  formatOffsetSec,
  offsetKeyAction,
  statusLabel,
  langNameKey,
  createLifecycle,
  MESSAGES,
  t,
  pickUiLang,
  BASE_FONT_RATIO,
  LINE_GAP_PX,
  CONTROLS_GAP_PX,
  HEALTH_POLL_MS,
  pictureRect,
  layerRect,
  stackBottomPx,
  controlsLiftPx,
  SUB_POS_STORE_KEY,
  SUB_POS_SCHEMA,
  SUB_POS_MAX,
  SUB_POS_EDGE_PX,
  LIVE_SAFE_BOTTOM_PX,
  LIVE_GEN_MIN_AREA,
  LIVE_WAKE_MS,
  LIVE_GEN_DUR_JUMP_S,
  subPosKeyOf,
  readSubPos,
  writeSubPos,
  subPosClamp,
  subPosRatio,
  subPosPixels,
  LIVE_POS_RATIO_MAX,
  subPosAnchorRatio,
  subPosAnchorPixels,
  subPosFitsY,
  SUB_STACK_WIDTH_PCT,
  subPosFits,
  subPosAvoidBand,
  subPosPlace,
  liveRectVisible,
  LIVE_MIN_VISIBLE_RATIO,
  liveVisibleRatio,
  subtitleFontPx,
  bgColorOf,
  siteHostOf,
  siteDisabled,
  settingsView,
  featureDecision,
  overlayDecision,
  langTagFor,
  fontFamilyFor,
  cueLines,
  cueActiveMsOf,
  toastKeyForStatus,
  creditNoticeKey,
  CREDIT_NOTICE_KEYS,
  settingsOutcome,
  isPlausibleToken,
  LOADER_MAX_CODE_BYTES,
  sha256Bytes,
  hmacSha256Bytes,
  hmacSha256Hex,
  equalHex,
  parseSemver,
  compareVersions,
  parseLoaderJson,
  validateOverrideRecord,
  validateUpdateResponse,
  decideBoot,
  parseBadList,
  addBadEntry,
  WEB_SYNC_PATH,
  WEB_SUBMIT_PATH,
  WEB_POLL_PATH,
  WEB_RESULT_FIELD,
  WEB_BATCH_MAX_ITEMS,
  WEB_BATCH_MAX_CHARS,
  WEB_BATCH_MAX_MARKS,
  WEB_ITEM_MAX_CHARS,
  WEB_ACTIVE_UNTIL_MS,
  WEB_ACTIVE_HARD_MS,
  WEB_ACTIVE_MAX,
  WEB_PAGE_BUDGET_CHARS,
  BALL_DRAG_THRESHOLD_PX,
  BALL_EDGE_MARGIN_PX,
  BALL_DEFAULT_TOP_PERCENT,
  SETTINGS_CACHE_SCHEMA,
  DEFAULT_WEBPAGE,
  DEFAULT_FLOATING_BALL,
  normalizeWebText,
  scriptStats,
  isTargetLanguageText,
  webTextSkipReason,
  planWebBatches,
  matchWebItems,
  webSyncOutcome,
  webStopReasonOf,
  classifyWebError,
  shouldSplitWebBatch,
  isSameWebTranslation,
  WEB_MARK_MAX,
  WEB_PLAMO_UNIT_MAX,
  WEB_PLAMO_CHUNK_MAX,
  webMarkEncode,
  webMarkDecode,
  webMarkJoin,
  webCiteMark,
  WEB_FORMULA_MAX,
  webFormulaUnit,
  WEB_FORMULA_WORDS,
  WEB_SENT_ABBR,
  webSentencePieces,
  webSentChunks,
  webSigCode,
  webInlineEncode,
  webInlineSplit,
  webInlineDecode,
  webInlineSwallowed,
  WEB_KIND_MAX_CHARS,
  WEB_KIND_LEVELS,
  webKindShort,
  webKindOf,
  webPlaceholderWanted,
  WEB_ICON_TEXT_MAX,
  webIconClass,
  webIconFamily,
  webIconTextShape,
  webTightEdge,
  webMayDrop,
  WEB_PAGE_TITLE_MAX_CHARS,
  WEB_TITLE_CONTEXT_MAX_CHARS,
  webPageTitleOf,
  webTitleApplies,
  isTransparentColor,
  WEB_TR_MIN_CONTRAST,
  webContrastRatio,
  shouldCopyTrColor,
  webStopMessageKey,
  createWebSender,
  isWebOrigin,
  parseActiveSites,
  activeSitesHas,
  activeSitesPrune,
  activeSitesAdd,
  activeSitesRemove,
  createPageBudget,
  FRAME_SESS_PREFIX,
  FRAME_STAT_PREFIX,
  FRAME_NOTICE_PREFIX,
  FRAME_INDEX_KEY,
  FRAME_MAX,
  FRAME_MIN_PX,
  FRAME_BUDGET_CHARS,
  FRAME_POLL_MS,
  FRAME_BEAT_MS,
  FRAME_STALE_MS,
  FRAME_LATE_MS,
  FRAME_RESIZE_MS,
  FRAME_CAPS,
  FRAME_LARGE_RATIO,
  FRAME_NULL_SID,
  FRAME_TOGGLE_PREFIX,
  FRAME_TOP_ATTR,
  frameAreaOk,
  frameCapsOf,
  frameCapsHas,
  FRAME_SID_RESEND_MS,
  FRAME_STAT_POLL_MS,
  FRAME_OLD_MS,
  isFrameSid,
  isFrameSlot,
  frameSessKey,
  frameStatKey,
  frameSizeOk,
  frameMsg,
  frameMsgOf,
  parseFrameSession,
  frameSessionLive,
  frameTopOrigin,
  parseFrameStat,
  parseFrameToggle,
  frameToggleFresh,
  FRAME_TOGGLE_FRESH_MS,
  frameIndexSplit,
  clampBallPercent,
  ballTopPx,
  ballPercentOf,
  isBallDrag,
  webSettingsView,
  webModelsOf,
  settingsCacheFrom,
  isChatPath,
  chatCacheView,
  chatTextPlan,
  chatBackoffMs,
  uiLangToStore,
  settingsCacheView,
  webSiteDecision,
  webAutoWanted,
  QUICK_SETTINGS_PATH,
  ballPanelPos,
  webAutoSiteState,
  SELECTION_PATH,
  SELECTION_MAX_CHARS,
  SELECTION_CONTEXT_MAX_CHARS,
  SELECTION_MAX_SENSES,
  SELECTION_TRIGGERS,
  SELECTION_TIMEOUT_EXTRA_MS,
  DEFAULT_SELECTION,
  selectionSettingsView,
  selectionCacheView,
  selectionSiteReason,
  selectionTriggerAllowed,
  normalizeSelectionText,
  isSelectionTargetLang,
  selectionSkipReason,
  buildSelectionContext,
  validateSelectionResult,
  selectionOutcome,
  selectionAnchorPos,
  SELECTION_START_PATH,
  SELECTION_POLL_PATH,
  SELECTION_CANCEL_PATH,
  SEL_POLL_TIMEOUT_MS,
  SEL_POLL_IDLE_MS,
  SEL_POLL_MAX_FAILS,
  selectionStreamStep,
  INPUT_PATH,
  INPUT_MAX_CHARS,
  INPUT_SHORTCUTS,
  INPUT_TIMEOUT_EXTRA_MS,
  DEFAULT_INPUT,
  inputBlockOf,
  inputSettingsView,
  inputCacheView,
  inputSiteReason,
  parseInputText,
  matchInputShortcut,
  isEligibleInputMeta,
  validateInputResult,
  inputOutcome,
  WRITE_PATH,
  WRITE_MAX_CHARS,
  WRITE_REFERENCE_MAX_CHARS,
  WRITE_SHORTCUTS,
  WRITE_ACTIONS,
  WRITE_TARGET_LANGS,
  WRITE_TONES,
  WRITE_TIMEOUT_EXTRA_MS,
  DEFAULT_WRITE,
  writeBlockOf,
  writeSettingsView,
  writeCacheView,
  writeSiteReason,
  matchWriteShortcut,
  trimWriteReference,
  validateWriteResult,
  writeOutcome,
  IMAGE_SUBMIT_PATH,
  IMAGE_POLL_PATH,
  imageBlockOf,
  imageSettingsView,
  imageCacheView,
  isEligibleImageUrl,
  imageRequestUrl,
  sameImageFile,
  validateImageResult,
  imageOutcome,
  imageSeamOf,
  joinAdjacent,
  joinStrip,
  validateJoinResult,
  imageDrawnBox,
  imageDensity,
  cssUrlOf,
  imageContentBox,
  parseObjectPos,
  imageCanvasLayout,
  IMAGE_CONTENT_KEY,
  PAGE_GRID,
  PAGE_MIN_VIEW,
  PAGE_MAX_ITEMS,
  PAGE_SIG_MS,
  PAGE_SIG_SIDE,
  PAGE_SIG_TOL,
  PAGE_SIG_CELL_TOL,
  PAGE_SIG_CELLS,
  PAGE_FLAT_TOL,
  PAGE_MAX_SIDE,
  PAGE_MAX_PIXELS,
  PAGE_MAX_BYTES,
  PAGE_JPEG_QUALITY,
  isBlobImageUrl,
  pageBgSource,
  pageSigOf,
  pageSigDiff,
  pageSigChanged,
  pageSigFlat,
  pageScaleDims,
  pageVisibleArea,
  pageContainingBlock,
  pageGridPoints,
  pagePick,
  FOLLOW_MISS_MAX,
  FOLLOW_IDLE_MS,
  FOLLOW_HOLD_MS,
  FOLLOW_PEEKS,
  followUnion,
  followShare,
  followBeside,
  bytesToBase64,
  pageKeyMatch,
  TAB_FULL_TOL,
  TAB_MARK_PX,
  TAB_MARK_TOL,
  TAB_MARK_SPREAD,
  TAB_SETTLE_FRAMES,
  TAB_FRAME_MS,
  TAB_RATIO_TOL,
  TAB_ASK_OPTIONS,
  TAB_MOD_KEYS,
  tabFullyVisible,
  tabScale,
  tabCropRect,
  TAB_LIM_TRIES,
  TAB_ISO_READD,
  TAB_PING_MS,
  TAB_MOVE_MAX,
  TAB_PART_MIN,
  TAB_STALL_MS,
  TAB_REF_KEEP,
  tabLimDims,
  tabMarkSpots,
  tabMarkColors,
  tabColorMatch,
  tabUserAct,
  twitchChannelOf,
  twitchRouteOf,
  twitchIsLive,
  youtubeRouteOf,
  youtubeIdOf,
  liveClipRect,
  liveBlockOf,
  liveSettingsView,
  liveCacheView,
  matchLiveShortcut,
  createLiveChunker,
  livePollView,
  liveInterimNext,
  liveWantsInterim,
  liveTailFit,
  liveLangsOf,
  liveNearSame,
  liveLinesAfter,
  liveEngineHintOf,
  liveLineOf,
  liveStatusOf,
  liveIssueOf,
  LIVE_ERROR_KEYS,
  VOD_CAPTURE_LAG_S,
  VOD_JOIN_GAP_S,
  VOD_CUE_HOLD_S,
  VOD_STORE_MAX,
  VOD_MIN_CHUNK_SAMPLES,
  VOD_IDLE_WAIT_MS,
  VOD_FAST_RATE,
  vodSpanToMedia,
  vodRangesAdd,
  vodRangesRemove,
  vodRangesHas,
  vodCuesAt,
  vodSettle,
  vodStoreAdd,
};

// 瀏覽器段

const HIDE_STYLE_ID = 'yakuru-hide-native';
const HIDE_CSS = '#dv-web-player p:has(.atvwebplayersdk-captions-text){display:none !important}\n'
  + '#immersive-translate-caption-window{display:none !important}';
const LAYER_ID = 'yakuru-layer';
const ERROR_NOTICE_ID = 'yakuru-error-notice';
const ERROR_NOTICE_MS = 8000;
const SEL_PLAYER = '#dv-web-player';
const SEL_SURFACE = '#dv-web-player .atvwebplayersdk-video-surface';
const SEL_NATIVE_TEXT = '.atvwebplayersdk-captions-text';
const SEL_CONTROLS_TITLE = '.atvwebplayersdk-title-text';
const SEL_HANDLE = '.atvwebplayersdk-progress-bar-handle';
const SEL_H1_TITLE = 'h1[data-automation-id="title"]';
const SEL_AD_TIMER = '.atvwebplayersdk-ad-timer-remaining-time';
const PLAYER_OPEN_CLASS = 'dv-player-fullscreen';
const DOM_SCAN_MS = 300;
const POSITION_WAIT_MS = 2000;
const AUTH_RECHECK_MS = 15000;

const LAYER_CSS = [
  '.root{position:absolute;inset:0;overflow:visible;pointer-events:none;}',
  `.stack{position:absolute;left:4%;right:4%;bottom:0;display:none;flex-direction:column;align-items:center;gap:${LINE_GAP_PX}px;text-align:center;pointer-events:none;}`,
  '.stack.on{display:flex;}',
  `.cue{display:flex;flex-direction:column;align-items:center;gap:${LINE_GAP_PX}px;max-width:100%;}`,
  '.line{max-width:100%;line-height:1.35;white-space:pre-line;font-weight:400;font-style:normal;letter-spacing:normal;text-shadow:none;}',
  '.line>span{padding:.1em .4em;border-radius:4px;-webkit-box-decoration-break:clone;box-decoration-break:clone;}',
  '.toasts{position:absolute;top:6%;left:50%;transform:translateX(-50%);display:flex;flex-direction:column;align-items:center;gap:6px;max-width:80%;pointer-events:none;}',
  '.toast{pointer-events:auto;cursor:pointer;font-size:15px;line-height:1.4;color:#fff;background:rgba(20,20,20,.85);padding:6px 14px;border-radius:6px;opacity:1;transition:opacity .4s;text-align:center;white-space:pre-line;}',
  '.toast.out{opacity:0;}',
  '.status{position:absolute;top:3%;left:2%;display:none;max-width:60%;pointer-events:none;font-size:13px;line-height:1.4;color:#fff;background:rgba(20,20,20,.7);padding:3px 10px;border-radius:4px;white-space:normal;overflow-wrap:anywhere;}',
  '.status.on{display:block;}',
].join('\n');

function errMsg(e) {
  return String((e && e.message) || e).slice(0, 200);
}

function safeGet(key, def) {
  try { return GM_getValue(key, def); } catch (_) { return def; }
}

function pairedOrigin() {
  const origin = safeGet('serverOrigin', '');
  return isAllowedServerOrigin(origin) ? origin : '';
}

function readCredential() {
  const v = safeGet('token', '');
  return typeof v === 'string' ? v : '';
}

function navigatorLang() {
  try { return typeof navigator !== 'undefined' ? String(navigator.language || '') : ''; } catch (_) { return ''; }
}

function setImportant(el, props) {
  for (const k of Object.keys(props)) el.style.setProperty(k, props[k], 'important');
}

function makeDiag() {
  const t0 = performance.now();
  return function diag(event, data) {
    try {
      console.info(DIAG_PREFIX, Math.round(performance.now() - t0), event, JSON.stringify(data || {}));
    } catch (_) { }
  };
}

function callHost(host, name, arg) {
  try {
    if (host && typeof host[name] === 'function') host[name](arg);
  } catch (_) { }
}

const WRITE_HOST_ID = 'yakuru-write';
function isWriteHost(n) {
  for (let a = n, d = 0; a && a.nodeType === 1 && d < 32; d++) {
    if (a.id === WRITE_HOST_ID) return true;
    a = a.shadowRoot ? a.shadowRoot.activeElement : null;
  }
  return false;
}
const IMAGE_HOST_ID = 'yakuru-image';

function elementOf(node) {
  if (!node) return null;
  return node.nodeType === 1 ? node : node.parentNode;
}

// 網站小視窗裡的宿主：搬進使用者剛操作的元素、放最上層，關掉就搬回 <html>（plans/yakuru-sel-dialog.md A–E、plans/yakuru-hosts-in-dialogs.md）
const HOME_CHECK_MS = 250;
const HOME_NO_CHILD_TAGS = new Set(['IMG', 'PICTURE', 'CANVAS', 'VIDEO']);
const HOME_BOX_SELECTOR = 'dialog[open],[popover],[role="dialog"],[role="alertdialog"],[aria-modal="true"]';
const HOME_LAYER_MAX_NODES = 300;
function createDialogHome({ doc, computed, host: hostOf, diag, name, onLost, topLayerOnly }) {
  let hostHome = null;
  let homeBox = null;
  let homeFresh = false;
  const homeBan = new WeakSet();
  let lostTimer = null;
  let hadFocus = false;

  function dialogKind(n) {
    const tag = tagOf(n);
    if (tag === 'HTML' || tag === 'BODY') return '';
    if (tag === 'DIALOG' && attrOfEl(n, 'open') !== null && (!topLayerOnly || isModal(n))) return 'dialog';
    if (attrOfEl(n, 'popover') !== null) {
      let open = false;
      try { open = typeof n.matches === 'function' && n.matches(':popover-open') === true; } catch (_) { open = false; }
      if (open) return 'popover';
    }
    if (topLayerOnly) return '';
    const role = String(attrOfEl(n, 'role') || '').toLowerCase();
    if (role === 'dialog' || role === 'alertdialog') return 'role';
    if (attrOfEl(n, 'aria-modal') === 'true') return 'modal';
    return '';
  }

  function isModal(n) {
    try { return n.matches(':modal') === true; } catch (_) { return false; }
  }

  function boxOf(node) {
    for (let n = node, d = 0; n && d < 256; d++, n = n.parentNode || n.host || null) if (n.nodeType === 1 && dialogKind(n)) return n;
    return null;
  }

  function actsOnClick(n) {
    const tag = tagOf(n);
    if (tag === 'A' && attrOfEl(n, 'href') !== null) return true;
    if (SEL_ACTION_TAGS.has(tag)) return true;
    if (SEL_ACTION_ROLES.has(String(attrOfEl(n, 'role') || '').toLowerCase())) return true;
    if (attrOfEl(n, 'onclick') !== null || n.isContentEditable === true) return true;
    const cs = computed(n);
    return !!cs && cs.cursor === 'pointer';
  }

  function dialogHomeOf(node) {
    let found = null;
    let act = null;
    const start = elementOf(node);
    let n = start;
    for (let depth = 0; n; depth++) {
      if (depth >= 256) return null;
      if (n.nodeType === 11) {
        if (n.mode === 'closed') return null;
        n = n.host || null;
        continue;
      }
      if (n.nodeType !== 1) break;
      if (!found) {
        const kind = dialogKind(n);
        if (kind) found = { parent: act ? act.parentNode : start, kind, box: n };
        else if (HOME_NO_CHILD_TAGS.has(tagOf(n)) || actsOnClick(n)) act = n;
      }
      n = n.parentNode;
    }
    return found && found.parent ? found : null;
  }

  function rootOf(node) {
    try { return (node && typeof node.getRootNode === 'function' && node.getRootNode()) || doc; } catch (_) { return doc; }
  }

  function hitAt(root, x, y) {
    let list = [];
    try { list = root.elementsFromPoint(x, y) || []; } catch (_) { list = []; }
    return Array.prototype.find.call(list, (e) => !/^yakuru-/.test(e.id)) || null;
  }

  function fillsView(el) {
    const r = el.getBoundingClientRect();
    return r.left <= 2 && r.top <= 2 && r.right >= window.innerWidth - 20 && r.bottom >= window.innerHeight - 20;
  }

  function floats(el) {
    for (let n = el; n && n.nodeType === 1 && n !== doc.body; n = n.parentNode) {
      const cs = computed(n);
      if (cs && (cs.position === 'fixed' || cs.position === 'absolute')) return true;
    }
    return false;
  }

  function onlyHolds(layer, box) {
    const todo = Array.prototype.slice.call(layer.childNodes || []);
    for (let seen = 0; todo.length; seen++) {
      if (seen >= HOME_LAYER_MAX_NODES) return false;
      const n = todo.pop();
      if (n === box) continue;
      if (n.nodeType === 3 && String(n.nodeValue || '').trim()) return false;
      if (n.nodeType !== 1 || /^(STYLE|SCRIPT|TEMPLATE|NOSCRIPT)$/.test(tagOf(n))) continue;
      if (/^(INPUT|TEXTAREA|SELECT|IMG|VIDEO|IFRAME)$/.test(tagOf(n))) return false;
      todo.push(...Array.prototype.slice.call(n.childNodes || []));
    }
    return true;
  }

  function blocksPage(box, view) {
    if (isModal(box)) return true;
    const claim = attrOfEl(box, 'aria-modal');
    if (claim === 'false') return false;
    if (claim === 'true' && view[0].box === box) return true;
    let back = null;
    for (const h of view) {
      if (h.box) continue;
      if (!h.el || (back && h.el !== back)) return false;
      back = h.el;
    }
    if (!back) return view.every((h) => h.box === box);
    if (back === doc.body || back === doc.documentElement || !fillsView(back) || !floats(back)) return false;
    return claim === 'true' || ((view[0].box === box || view.every((h) => !h.box || h.box === box)) && onlyHolds(back, box));
  }

  function frontBoxIn(scope) {
    const root = rootOf(scope);
    const look = (x, y) => { const el = hitAt(root, x, y); return { el, box: el ? boxOf(el) : null }; };
    let boxes = [];
    try { boxes = Array.prototype.filter.call((scope || doc).querySelectorAll(HOME_BOX_SELECTOR), (n) => dialogKind(n) && !/^yakuru-/.test(n.id)); } catch (_) { return null; }
    if (!boxes.length) return null;
    const [w, h] = [window.innerWidth, window.innerHeight];
    const view = [[w / 2, h / 2], [8, 8], [w / 2, 8], [w - 24, 8], [8, h / 2], [w - 24, h / 2], [8, h - 8], [w / 2, h - 8], [w - 24, h - 8]].map(([x, y]) => look(x, y));
    let front = null;
    for (const box of boxes) {
      let faded = false;
      try { faded = typeof box.checkVisibility === 'function' && !box.checkVisibility({ opacityProperty: true, visibilityProperty: true }); } catch (_) { faded = false; }
      if (faded) continue;
      const r = box.getBoundingClientRect();
      const [l, t, rr, b] = [Math.max(r.left, 0), Math.max(r.top, 0), Math.min(r.right, w), Math.min(r.bottom, h)];
      const over = rr > l && b > t ? [[.5, .5], [.25, .25], [.75, .25], [.25, .75], [.75, .75]].map(([x, y]) => look(l + (rr - l) * x, t + (b - t) * y)) : view;
      const own = [...over, ...view].filter((k) => k.box === box);
      if (!own.length || !(blocksPage(box, view) || (scope && onlyHolds(scope, box)))) continue;
      if (front && over.some((k) => k.box === front.box) && !front.over.some((k) => k.box === box)) continue;
      front = { box, over, at: (own.find((k) => !fillsView(k.el)) || own[0]).el };
    }
    return front;
  }

  function anchorOf(node) {
    const el = node && node !== doc.body && node !== doc.documentElement ? node : null;
    if (el && boxOf(el)) return node;
    const front = frontBoxIn(el);
    if (!front) return node;
    let n = front.at;
    while (n !== front.box && (/^(IFRAME|OBJECT|EMBED)$/.test(tagOf(n)) || /svg$/.test(String(n.namespaceURI || '')))) n = n.parentNode;
    return n;
  }

  function popoverOpen() {
    const host = hostOf();
    try { return typeof host.matches === 'function' && host.matches(':popover-open') === true; } catch (_) { return false; }
  }

  function homeReset() {
    const host = hostOf();
    try { if (typeof host.hidePopover === 'function') host.hidePopover(); } catch (_) { }
    host.removeAttribute('popover');
    if (host.parentNode !== doc.documentElement && doc.documentElement) doc.documentElement.appendChild(host);
    hostHome = null;
    homeBox = null;
    homeFresh = false;
    clearTimeout(lostTimer);
    lostTimer = null;
  }

  function homeEvicted() {
    const host = hostOf();
    if (!host || hostHome === null || host.isConnected !== false) return false;
    const banned = hostHome.isConnected !== false;
    if (banned) homeBan.add(hostHome);
    homeReset();
    diag(`${name}-host`, { action: 'evicted', banned });
    return true;
  }

  function homeBack() {
    const host = hostOf();
    if (!host || homeEvicted()) return;
    if (hostHome === null && attrOfEl(host, 'popover') === null) return;
    homeReset();
    diag(`${name}-host`, { action: 'back' });
  }

  function homeHost(home) {
    const host = hostOf();
    const p = home ? home.parent : null;
    if (!p || homeBan.has(p) || typeof host.showPopover !== 'function') { homeBack(); return; }
    if (hostHome === p && host.isConnected !== false && host.parentNode === p && popoverOpen()) return;
    hostHome = p;
    homeBox = home.box;
    let ok = false;
    try {
      p.appendChild(host);
      host.setAttribute('popover', 'manual');
      host.showPopover();
      ok = popoverOpen();
    } catch (_) { ok = false; }
    if (ok) {
      homeFresh = true;
      diag(`${name}-host`, { action: 'into', kind: home.kind });
      return;
    }
    homeBan.add(p);
    homeReset();
    diag(`${name}-host`, { action: 'refused' });
  }

  function homeFor(anchor) {
    const host = hostOf();
    homeEvicted();
    homeHost(dialogHomeOf(anchor));
    if (!homeFresh) return;
    homeFresh = false;
    if (!drawn(host)) {
      homeBan.add(hostHome);
      homeBack();
    } else if (onLost) {
      hadFocus = true;
      watchLost();
    }
  }

  function drawn(host) {
    try { return typeof host.getClientRects !== 'function' || host.getClientRects().length > 0; } catch (_) { return true; }
  }

  function watchLost() {
    clearTimeout(lostTimer);
    lostTimer = setTimeout(() => {
      lostTimer = null;
      const host = hostOf();
      if (!host || hostHome === null) return;
      if (host.isConnected !== false && drawn(host)) {
        hadFocus = focused();
        watchLost();
        return;
      }
      homeBack();
      onLost(hadFocus);
    }, HOME_CHECK_MS);
  }

  function keepClickInside(e) {
    if (e && (hostHome !== null || cameFromHome(e)) && typeof e.stopPropagation === 'function') e.stopPropagation();
  }

  function cameFromHome(e) {
    const host = hostOf();
    try {
      const path = e.composedPath();
      const i = path.indexOf(host);
      return i !== -1 && path[i + 1] !== doc.documentElement;
    } catch (_) { return false; }
  }

  function focused() {
    const host = hostOf();
    if (!host) return false;
    let r = doc;
    try { if (typeof host.getRootNode === 'function') r = host.getRootNode() || doc; } catch (_) { r = doc; }
    return r.activeElement === host;
  }

  function isLive() {
    const host = hostOf();
    return !!host && hostHome !== null && host.isConnected !== false && dialogKind(homeBox) !== '' && popoverOpen() && drawn(host);
  }

  function holds(node) { return hostHome !== null && boxOf(node) === homeBox; }

  return { boxOf, holds, isLive, anchorOf, actsOnClick, rootOf, homeFor, back: homeBack, evicted: homeEvicted, inside: () => hostHome !== null, focused, keepClickInside };
}

// 框架裡（plans/imt-lite-web-embedded.md 第 4 項）：平常只向最上層打一聲招呼、聽它的回覆，其他什麼都不做
function frameBootMain(host, proto) {
  const { frameMsg, frameMsgOf, frameSizeOk, frameTopOrigin, parseFrameSession, frameSessionLive, frameSessKey, FRAME_RESIZE_MS } = proto;
  const { frameAreaOk, isWebOrigin, FRAME_NULL_SID, isChatPath } = proto;
  const top = window.top;
  const realTop = host.realTop || null;
  const sameTop = () => {
    let mine = '';
    try { mine = String(location.origin); } catch (_) { return null; }
    if (!isWebOrigin(mine)) return null;
    for (const t of [top, realTop]) {
      if (!t) continue;
      try { if (String(t.location.origin) === mine) return { win: t, origin: mine }; } catch (_) { }
    }
    return null;
  };
  const canLarge = !!sameTop();
  let booted = false;
  let owed = false;
  let resizeTimer = null;
  let peerCaps = [];
  const hello = () => {
    if (!frameSizeOk(window.innerWidth, window.innerHeight)) { owed = true; return; }
    owed = false;
    try { top.postMessage(frameMsg('hello'), '*'); } catch (_) { }
  };
  host.on(window, 'message', (e) => {
    if (!e || !e.source || (e.source !== top && e.source !== realTop)) return;
    const m = frameMsgOf(e.data);
    if (!m) return;
    if (m.caps.length > 0) peerCaps = m.caps;
    if (m.type === 'ping') { hello(); return; }
    if (m.type !== 'sid' || booted) return;
    let ancestors;
    try { ancestors = location.ancestorOrigins; } catch (_) { ancestors = undefined; }
    const origin = frameTopOrigin(ancestors, e.origin);
    if (!origin || !frameSessionLive(parseFrameSession(host.safeGet(frameSessKey(m.sid), '')), origin, Date.now())) return;
    booted = true;
    host.boot({ sid: m.sid, n: m.n, origin, caps: peerCaps.slice() });
  });
  const tryLarge = () => {
    if (booted || !canLarge) return;
    const t = sameTop();
    if (!t) return;
    let big = false;
    try { big = frameAreaOk(window.innerWidth, window.innerHeight, t.win.innerWidth, t.win.innerHeight); } catch (_) { big = false; }
    if (!big) return;
    booted = true;
    host.boot({ sid: FRAME_NULL_SID, n: 1, origin: t.origin, large: true, caps: peerCaps.slice() });
  };
  const tryChat = () => {
    let chat = false;
    try { chat = isChatPath(location.hostname, location.pathname) && !!window.parent && (window.parent === top || window.parent === realTop); } catch (_) { chat = false; }
    const t = chat ? sameTop() : null;
    if (!t) return;
    booted = true;
    host.boot({ sid: FRAME_NULL_SID, n: 1, origin: t.origin, chat: true, caps: peerCaps.slice() });
  };
  hello();
  tryChat();
  tryLarge();
  let ready = 'complete';
  try { ready = document.readyState; } catch (_) { ready = 'complete'; }
  if (ready !== 'complete') host.on(window, 'load', () => { hello(); tryLarge(); }, { once: true });
  host.on(window, 'resize', () => {
    if (!owed && (booted || !canLarge)) return;
    if (resizeTimer !== null) { host.clearTimer(resizeTimer); resizeTimer = null; }
    if (!frameSizeOk(window.innerWidth, window.innerHeight)) return;
    resizeTimer = host.timer(() => {
      resizeTimer = null;
      if (owed) hello();
      tryLarge();
    }, FRAME_RESIZE_MS);
  });
}

function frameBootSource() {
  return `(${frameBootMain.toString()})(host, (${frameProto.toString()})())`;
}

// 載入器（外層啟動器）
// [shell-begin]

const LOADER_KEY_OVERRIDE = 'loader.override';
const LOADER_KEY_DISABLED = 'loader.disabled';
const LOADER_KEY_FAIL = 'loader.fail';
const LOADER_KEY_BAD = 'loader.bad';
const LOADER_KEY_LAST_CHECK = 'loader.lastCheckAt';
const LOADER_KEY_FRAME_BOOT = 'loader.frameBoot';
const LOADER_KEY_SERVER_OFF = 'loader.serverOff';
const LOADER_CHECK_GAP_MS = 10 * 60 * 1000;
const LOADER_TIMEOUT_MS = 10 * 1000;
const LOADER_GAP_MIN_MS = 60 * 1000;
const LOADER_GAP_MAX_MS = 24 * 60 * 60 * 1000;
const LOADER_TIMEOUT_MIN_MS = 3 * 1000;
const LOADER_TIMEOUT_MAX_MS = 30 * 1000;
const LOADER_PARAMS = ['GM_xmlhttpRequest', 'GM_getValue', 'GM_setValue', 'GM_registerMenuCommand', 'GM_info', 'unsafeWindow', '__IMT_LOADER__'];
const LOADER_FN_TO_STRING = Function.prototype.toString;
const LOADER_REFLECT_APPLY = Reflect.apply;
const LOADER_TT_POLICY_NAME = 'yakuru-loader';
let loaderTtPolicy = null;
let loaderTtTried = false;

function loaderArgs(host) {
  return [
    typeof GM_xmlhttpRequest !== 'undefined' ? GM_xmlhttpRequest : undefined,
    typeof GM_getValue !== 'undefined' ? GM_getValue : undefined,
    typeof GM_setValue !== 'undefined' ? GM_setValue : undefined,
    typeof GM_registerMenuCommand !== 'undefined' ? GM_registerMenuCommand : undefined,
    typeof GM_info !== 'undefined' ? GM_info : undefined,
    typeof unsafeWindow !== 'undefined' ? unsafeWindow : undefined,
    host,
  ];
}

function runtimeInfo() {
  const out = { sandboxMode: null, willUpdate: null };
  try {
    if (typeof GM_info === 'object' && GM_info) {
      out.sandboxMode = String(GM_info.sandboxMode || '').slice(0, 20) || null;
      if (typeof GM_info.scriptWillUpdate === 'boolean') out.willUpdate = GM_info.scriptWillUpdate;
    }
  } catch (_) { }
  return out;
}

function errName(e) {
  return String((e && e.name) || 'Error').slice(0, 40);
}

function canEval() {
  try {
    new Function('');
    return true;
  } catch (_) {
    return false;
  }
}

function isSyntaxError(e) {
  return e instanceof SyntaxError || !!(e && e.name === 'SyntaxError');
}

// Trusted Types 這條路只開給 YouTube（youtube.com 與子網域；plans/imt-lite-loader-csp.md），其他網站一律不走
function isTtHost(hostname) {
  return /(?:^|\.)youtube\.com$/i.test(String(hostname || ''));
}

function ttEligible() {
  try {
    return isTtHost(location.hostname) && typeof trustedTypes !== 'undefined' && !!trustedTypes
      && typeof trustedTypes.createPolicy === 'function';
  } catch (_) {
    return false;
  }
}

function getTtPolicy() {
  if (loaderTtTried) return loaderTtPolicy;
  loaderTtTried = true;
  try {
    const p = trustedTypes.createPolicy(LOADER_TT_POLICY_NAME, { createScript: (s) => s });
    if (p && typeof p.createScript === 'function') loaderTtPolicy = p;
  } catch (_) { }
  return loaderTtPolicy;
}

function compileLoaderFn(params, code) {
  try {
    return { ok: true, fn: new Function(...params, code), via: 'function' };
  } catch (e) {
    if (isSyntaxError(e)) return { ok: false, kind: 'syntax', via: 'function', why: 'syntax-error', name: errName(e) };
  }
  if (!ttEligible()) return { ok: false, kind: 'blocked', via: 'none', why: 'eval-blocked', name: null };
  const blocked = { ok: false, kind: 'blocked', via: 'none', why: 'tt-blocked', name: null };
  const policy = getTtPolicy();
  if (!policy) return blocked;
  const src = `function(${params.join(',')}){\n${code}\n}`;
  let script;
  try {
    script = policy.createScript(`(${src})`);
  } catch (_) {
    return blocked;
  }
  let fn;
  try {
    fn = (0, eval)(script);
  } catch (e) {
    if (isSyntaxError(e)) return { ok: false, kind: 'syntax', via: 'tt-eval', why: 'syntax-error', name: errName(e) };
    if (e && e.name === 'EvalError') return blocked;
    return { ok: false, kind: 'syntax', via: 'tt-eval', why: 'eval-threw', name: errName(e) };
  }
  let text = null;
  try {
    text = typeof fn === 'function' ? LOADER_REFLECT_APPLY(LOADER_FN_TO_STRING, fn, []) : null;
  } catch (_) {
    text = null;
  }
  if (text !== src) return { ok: false, kind: 'syntax', via: 'tt-eval', why: 'shape-mismatch', name: null };
  return { ok: true, fn, via: 'tt-eval' };
}

function loaderWrite(diag, k, v) {
  try {
    GM_setValue(k, v);
    return true;
  } catch (e) {
    diag('loader-error', { where: 'write', key: k, name: errName(e) });
    return false;
  }
}

function bootLoader() {
  if (window.top === window.self) { bootLoaderMain(null); return; }
  bootFrame();
}

function bootFrame() {
  if (!/^https?:$/.test(String(location.protocol)) || isSettingsPage(location.href)) return;
  const diag = makeDiag();
  let realTop = null;
  try { realTop = typeof unsafeWindow !== 'undefined' && unsafeWindow ? unsafeWindow.top : null; } catch (_) { realTop = null; }
  let bootDone = false;
  let builtinStarted = false;
  let builtinFailNoted = false;
  let snippetEntered = false;

  const bootOnce = (frame) => {
    if (bootDone) return;
    bootDone = true;
    try {
      bootLoaderMain(frame);
    } catch (e) {
      diag('loader-error', { where: 'frame-boot', name: errName(e) });
    }
  };

  function makeScope(onThrow) {
    let dead = false;
    const regs = [];
    const timers = new Set();
    const guard = (fn) => (arg) => {
      if (dead) return;
      try {
        fn(arg);
      } catch (e) {
        onThrow('callback', e);
      }
    };
    const host = {
      shell: SHELL_VERSION,
      realTop,
      boot: (frame) => { if (!dead) bootOnce(frame); },
      safeGet: (key, def) => safeGet(key, def),
      diag: (name, data) => { diag(String(name).slice(0, 40), data); },
      on(target, type, fn, opts) {
        if (dead || typeof fn !== 'function') return;
        const wrapped = guard(fn);
        try {
          target.addEventListener(type, wrapped, opts);
          regs.push({ target, type, wrapped, opts });
        } catch (_) { }
      },
      timer(fn, ms) {
        if (dead || typeof fn !== 'function') return null;
        let id = null;
        const run = guard(() => {
          timers.delete(id);
          fn();
        });
        try {
          id = setTimeout(run, ms);
          timers.add(id);
        } catch (_) {
          id = null;
        }
        return id;
      },
      clearTimer(id) {
        if (!timers.delete(id)) return;
        try { clearTimeout(id); } catch (_) { }
      },
    };
    const stop = () => {
      dead = true;
      for (const r of regs.splice(0)) {
        try { r.target.removeEventListener(r.type, r.wrapped, r.opts); } catch (_) { }
      }
      for (const id of timers) {
        try { clearTimeout(id); } catch (_) { }
      }
      timers.clear();
    };
    return { host, stop };
  }

  function runBuiltin(reason, why = null) {
    if (builtinStarted) return;
    builtinStarted = true;
    diag('loader-frame', { mode: 'builtin', version: VERSION, reason, via: 'builtin', why });
    const note = (phase, e) => {
      if (builtinFailNoted) return;
      builtinFailNoted = true;
      diag('loader-frame-fail', { mode: 'builtin', phase, name: errName(e) });
    };
    const scope = makeScope(note);
    try {
      frameBootMain(scope.host, frameProto());
    } catch (e) {
      note('init', e);
    }
  }

  function quarantine(rec, reason) {
    const entry = { signature: rec.signature, version: rec.version, reason, at: Date.now() };
    loaderWrite(diag, LOADER_KEY_BAD, JSON.stringify(addBadEntry(safeGet(LOADER_KEY_BAD, ''), entry)));
    const cur = parseLoaderJson(safeGet(LOADER_KEY_FRAME_BOOT, ''));
    if (cur && cur.signature === rec.signature) loaderWrite(diag, LOADER_KEY_FRAME_BOOT, '');
  }

  function runSnippet(rec) {
    const c = compileLoaderFn(['host'], rec.code);
    if (!c.ok && c.kind === 'blocked') {
      runBuiltin('eval-blocked', c.why);
      return;
    }
    if (!c.ok) {
      quarantine(rec, 'frame-compile');
      diag('loader-frame-fail', { mode: 'snippet', phase: 'compile', name: c.name, why: c.why });
      runBuiltin('compile-error', c.why);
      return;
    }
    const fn = c.fn;
    let failed = false;
    let scope = null;
    const fail = (phase, e) => {
      if (failed) return;
      failed = true;
      scope.stop();
      quarantine(rec, `frame-${phase}`);
      diag('loader-frame-fail', { mode: 'snippet', phase, name: errName(e) });
      if (!bootDone) runBuiltin(`${phase}-error`);
    };
    scope = makeScope(fail);
    snippetEntered = true;
    diag('loader-frame', { mode: 'snippet', version: rec.version, reason: 'valid', via: c.via, why: null });
    try {
      fn(scope.host);
    } catch (e) {
      fail('init', e);
    }
  }

  function pickSnippet() {
    const raw = safeGet(LOADER_KEY_FRAME_BOOT, '');
    if (typeof raw !== 'string' || raw === '') return { reason: 'none' };
    if (safeGet(LOADER_KEY_DISABLED, false) === true) return { reason: 'disabled' };
    if (safeGet(LOADER_KEY_SERVER_OFF, false) === true) return { reason: 'server-off' };
    const peek = parseLoaderJson(raw);
    if (peek && parseSemver(peek.version) && compareVersions(peek.version, VERSION) !== 1) return { reason: 'not-newer' };
    const v = validateFrameBoot(raw, { builtinVersion: VERSION, token: readCredential(), origin: pairedOrigin(), maxBytes: FRAME_BOOT_MAX_BYTES });
    const clear = () => {
      if (safeGet(LOADER_KEY_FRAME_BOOT, '') === raw) loaderWrite(diag, LOADER_KEY_FRAME_BOOT, '');
    };
    if (!v.ok) {
      if (!v.keep) clear();
      return { reason: v.reason };
    }
    if (parseBadList(safeGet(LOADER_KEY_BAD, '')).some((e) => e.signature === v.signature)) {
      clear();
      return { reason: 'quarantined' };
    }
    if (!canEval() && !ttEligible()) return { reason: 'eval-blocked' };
    return { rec: { version: v.version, code: v.code, signature: v.signature } };
  }

  let pick = { reason: 'loader-error' };
  try {
    pick = pickSnippet();
  } catch (e) {
    diag('loader-error', { where: 'frame-pick', name: errName(e) });
  }
  try {
    if (pick.rec) runSnippet(pick.rec);
    else runBuiltin(pick.reason);
  } catch (e) {
    diag('loader-error', { where: 'frame-run', name: errName(e) });
  }
  if (!builtinStarted && !snippetEntered) runBuiltin('loader-error');
}

function bootLoaderMain(frame) {
  const diag = makeDiag();
  const write = (k, v) => loaderWrite(diag, k, v);
  const evalOk = canEval();
  const info = { evalOk, ...runtimeInfo() };
  let builtinStarted = false;
  let overrideEntered = false;
  let running = null;
  let booting = false;
  let confirmed = false;
  let checking = false;
  let lastCheck = -Infinity;
  let checkGapMs = LOADER_CHECK_GAP_MS;
  let timeoutMs = LOADER_TIMEOUT_MS;
  let configured = false;
  let status = { mode: 'none', active: null, via: 'builtin', reason: 'loader-error', why: null };

  const notifyPlayerOpen = () => { if (!frame) scheduleCheck(); };

  const clampMs = (v, lo, hi) => Math.min(hi, Math.max(lo, Math.round(v)));
  const configure = (opts) => {
    if (configured || !isObj(opts)) return;
    configured = true;
    if (typeof opts.checkGapMs === 'number' && Number.isFinite(opts.checkGapMs)) checkGapMs = clampMs(opts.checkGapMs, LOADER_GAP_MIN_MS, LOADER_GAP_MAX_MS);
    if (typeof opts.timeoutMs === 'number' && Number.isFinite(opts.timeoutMs)) timeoutMs = clampMs(opts.timeoutMs, LOADER_TIMEOUT_MIN_MS, LOADER_TIMEOUT_MAX_MS);
    diag('loader-configure', { checkGapMs, timeoutMs });
  };

  function runBuiltin(reason, why = null) {
    if (builtinStarted || overrideEntered) return;
    builtinStarted = true;
    status = { mode: 'builtin', active: VERSION, via: 'builtin', reason, why };
    diag('loader-boot', { mode: 'builtin', active: VERSION, builtin: VERSION, reason, via: 'builtin', why, ...info });
    try {
      startBrowser({ isOverride: false, bootOk() {}, onRuntimeTeardown() {}, notifyPlayerOpen, frame, shell: SHELL_VERSION, configure });
    } catch (_) { }
  }

  function quarantine(signature, version, reason) {
    write(LOADER_KEY_BAD, JSON.stringify(addBadEntry(safeGet(LOADER_KEY_BAD, ''), { signature, version, reason, at: Date.now() })));
    const cur = parseLoaderJson(safeGet(LOADER_KEY_OVERRIDE, ''));
    if (cur && cur.signature === signature) write(LOADER_KEY_OVERRIDE, '');
  }

  function runOverride(rec) {
    const c = compileLoaderFn(LOADER_PARAMS, rec.code);
    if (!c.ok && c.kind === 'blocked') {
      diag('loader-fallback', { reason: 'eval-blocked', thisPage: 'builtin' });
      runBuiltin('eval-blocked', c.why);
      return;
    }
    if (!c.ok) {
      quarantine(rec.signature, rec.version, 'compile-error');
      diag('loader-fallback', { reason: 'compile-error', thisPage: 'builtin' });
      runBuiltin('compile-error', c.why);
      return;
    }
    const fn = c.fn;
    const ohost = {
      isOverride: true,
      bootOk() { if (booting) confirmed = true; },
      onRuntimeTeardown: (reason) => onRuntimeTeardown(reason),
      notifyPlayerOpen,
      frame,
      shell: SHELL_VERSION,
      configure,
    };
    overrideEntered = true;
    running = { signature: rec.signature, version: rec.version };
    let threw = false;
    booting = true;
    try {
      fn.apply(undefined, loaderArgs(ohost));
    } catch (_) {
      threw = true;
    }
    booting = false;
    if (confirmed && !threw) {
      status = { mode: 'override', active: rec.version, via: c.via, reason: 'valid', why: null };
      diag('loader-boot', { mode: 'override', active: rec.version, builtin: VERSION, reason: 'valid', via: c.via, why: null, ...info });
      return;
    }
    const reason = threw ? 'boot-threw' : 'no-boot-ok';
    status = { mode: 'none', active: null, via: c.via, reason, why: null };
    running = null;
    quarantine(rec.signature, rec.version, reason);
    diag('loader-fallback', { reason, thisPage: 'no-script' });
  }

  function onRuntimeTeardown(reason) {
    if (reason !== 'error' || booting || !running) return;
    const cur = parseLoaderJson(safeGet(LOADER_KEY_OVERRIDE, ''));
    if (!cur || cur.signature !== running.signature) return;
    const prev = parseLoaderJson(safeGet(LOADER_KEY_FAIL, ''));
    const base = prev && prev.signature === running.signature && Number.isInteger(prev.count) && prev.count > 0 ? prev.count : 0;
    const count = base + 1;
    write(LOADER_KEY_FAIL, JSON.stringify({ signature: running.signature, count }));
    if (count < 2) {
      diag('loader-crash', { count });
      return;
    }
    quarantine(running.signature, running.version, 'runtime-crash');
    status = { ...status, mode: 'stopped', active: null, reason: 'runtime-crash' };
    diag('loader-fallback', { reason: 'runtime-crash', thisPage: 'stopped', count });
  }

  function storedSig(key) {
    const cur = parseLoaderJson(safeGet(key, ''));
    return cur && typeof cur.signature === 'string' ? cur.signature : '';
  }
  const storedOverrideSig = () => storedSig(LOADER_KEY_OVERRIDE);

  function sharedLastCheck(now) {
    const v = safeGet(LOADER_KEY_LAST_CHECK, 0);
    return typeof v === 'number' && Number.isFinite(v) && v <= now ? v : -Infinity;
  }

  function scheduleCheck() {
    try {
      const now = Date.now();
      if (checking || now - lastCheck < checkGapMs) return;
      if (now - sharedLastCheck(now) < checkGapMs) return;
      if (safeGet(LOADER_KEY_DISABLED, false) === true) return;
      const origin = pairedOrigin();
      const pass = readCredential();
      if (!origin || !pass) return;
      checking = true;
      lastCheck = now;
      write(LOADER_KEY_LAST_CHECK, now);
      const sentSig = storedOverrideSig();
      const sentFrameSig = storedSig(LOADER_KEY_FRAME_BOOT);
      const failed = (reason) => {
        checking = false;
        diag('loader-update', { ok: false, reason });
      };
      GM_xmlhttpRequest({
        method: 'GET',
        url: `${origin}/userscript/latest`,
        headers: { 'X-Token': pass },
        anonymous: true,
        timeout: timeoutMs,
        onload: (r) => {
          checking = false;
          onLatest(r, origin, sentSig, sentFrameSig);
        },
        onerror: () => failed('network'),
        ontimeout: () => failed('timeout'),
        onabort: () => failed('aborted'),
      });
    } catch (e) {
      checking = false;
      diag('loader-error', { where: 'check', name: errName(e) });
    }
  }

  function clearForServerOff(sentOrigin, sentSig, sentFrameSig) {
    if (pairedOrigin() !== sentOrigin || safeGet(LOADER_KEY_DISABLED, false) === true) return false;
    if (safeGet(LOADER_KEY_SERVER_OFF, false) !== true) write(LOADER_KEY_SERVER_OFF, true);
    if (safeGet(LOADER_KEY_FRAME_BOOT, '') !== '' && storedSig(LOADER_KEY_FRAME_BOOT) === sentFrameSig) write(LOADER_KEY_FRAME_BOOT, '');
    if (storedOverrideSig() !== sentSig) return false;
    if (safeGet(LOADER_KEY_FAIL, '') !== '') write(LOADER_KEY_FAIL, '');
    return safeGet(LOADER_KEY_OVERRIDE, '') !== '' && write(LOADER_KEY_OVERRIDE, '');
  }

  function onLatest(r, sentOrigin, sentSig, sentFrameSig) {
    try {
      const status = r && r.status;
      if (status === 403 && errorCodeOf(parseJsonSafe(r.responseText)) === 'USERSCRIPT_UPDATE_DISABLED') {
        diag('loader-update', { ok: false, reason: 'server-disabled', cleared: clearForServerOff(sentOrigin, sentSig, sentFrameSig) });
        return;
      }
      if (status !== 200) {
        diag('loader-update', { ok: false, status, reason: status === 404 ? 'server-missing' : 'http-status' });
        return;
      }
      if (pairedOrigin() !== sentOrigin) {
        diag('loader-update', { ok: false, reason: 'origin-changed' });
        return;
      }
      if (safeGet(LOADER_KEY_SERVER_OFF, false) === true) write(LOADER_KEY_SERVER_OFF, false);
      if (safeGet(LOADER_KEY_DISABLED, false) === true) {
        diag('loader-update', { ok: false, reason: 'disabled' });
        return;
      }
      const stored = parseLoaderJson(safeGet(LOADER_KEY_OVERRIDE, ''));
      const v = validateUpdateResponse(parseJsonSafe(r.responseText), {
        builtinVersion: VERSION,
        storedOverrideVersion: stored && parseSemver(stored.version) ? stored.version : '',
        token: readCredential(),
        badSignatures: parseBadList(safeGet(LOADER_KEY_BAD, '')).map((e) => e.signature),
        maxBytes: LOADER_MAX_CODE_BYTES,
      });
      if (!v.ok) {
        diag('loader-update', { ok: false, reason: v.reason });
        return;
      }
      const record = { schema: LOADER_SCHEMA, version: v.version, code: v.code, signature: v.signature, origin: sentOrigin, savedAt: Date.now() };
      if (!write(LOADER_KEY_OVERRIDE, JSON.stringify(record))) {
        diag('loader-update', { ok: false, reason: 'write-failed' });
        return;
      }
      write(LOADER_KEY_FAIL, '');
      diag('loader-update', { ok: true, version: v.version });
    } catch (e) {
      diag('loader-error', { where: 'update', name: errName(e) });
    }
  }

  function registerLoaderMenu() {
    const off = safeGet(LOADER_KEY_DISABLED, false) === true;
    const lang = pickUiLang(safeGet('uiLang', ''), navigatorLang());
    GM_registerMenuCommand(t(off ? 'menuLoaderOn' : 'menuLoaderOff', lang), () => {
      if (off) {
        write(LOADER_KEY_DISABLED, false);
      } else {
        write(LOADER_KEY_DISABLED, true);
        for (const k of [LOADER_KEY_OVERRIDE, LOADER_KEY_FAIL, LOADER_KEY_BAD, LOADER_KEY_FRAME_BOOT]) write(k, '');
      }
      diag('loader-menu', { disabled: !off });
    });
  }

  function markSettingsPage(disabled, record) {
    let mark = 'none';
    if (disabled) mark = 'off';
    else if (typeof record === 'string' && record !== '') {
      const rec = parseLoaderJson(record);
      mark = rec && parseSemver(rec.version) ? rec.version : 'invalid';
    }
    whenDocumentElement((el) => {
      try { el.setAttribute('data-imt-loader', mark); } catch (_) { }
      try { el.setAttribute('data-imt-shell', String(SHELL_VERSION)); } catch (_) { }
    });
  }

  try {
    const isSettings = isSettingsPage(location.href);
    const disabled = safeGet(LOADER_KEY_DISABLED, false) === true;
    const record = safeGet(LOADER_KEY_OVERRIDE, '');
    if (isSettings) markSettingsPage(disabled, record);
    const needsSignature = !isSettings && !disabled && typeof record === 'string' && record !== '';
    const d = decideBoot({
      isSettings, disabled, record, bad: safeGet(LOADER_KEY_BAD, ''), token: needsSignature ? readCredential() : '',
      origin: pairedOrigin(), builtinVersion: VERSION, maxBytes: LOADER_MAX_CODE_BYTES,
    });
    if (d.clearOverride) write(LOADER_KEY_OVERRIDE, '');
    if (d.run !== 'override') {
      runBuiltin(d.reason);
    } else if (!evalOk && !ttEligible()) {
      diag('loader-fallback', { reason: 'eval-blocked', thisPage: 'builtin' });
      runBuiltin('eval-blocked');
    } else {
      runOverride(d.rec);
    }
  } catch (e) {
    diag('loader-error', { where: 'boot', name: errName(e) });
  }
  if (!builtinStarted && !overrideEntered) runBuiltin('loader-error');
  if (frame) return;

  try {
    registerLoaderMenu();
  } catch (e) {
    diag('loader-error', { where: 'menu', name: errName(e) });
  }
  try {
    const printStatus = () => {
      diag('loader-status', { mode: status.mode, active: status.active, builtin: VERSION, shell: SHELL_VERSION, via: status.via, reason: status.reason, why: status.why });
    };
    if (document.readyState === 'complete') printStatus();
    else window.addEventListener('load', printStatus, { once: true });
  } catch (e) {
    diag('loader-error', { where: 'status', name: errName(e) });
  }
  try {
    if (isSettingsPage(location.href) || isPrimeVideoPage(location.href)) {
      if (document.readyState === 'complete') setTimeout(scheduleCheck, 0);
      else window.addEventListener('load', scheduleCheck, { once: true });
    }
  } catch (e) {
    diag('loader-error', { where: 'schedule', name: errName(e) });
  }
}
// [shell-end]

// 載入器（外層啟動器）到此

const LOADER_TUNING = null;

function publishFrameBoot(diag) {
  try {
    if (safeGet(LOADER_KEY_DISABLED, false) === true || safeGet(LOADER_KEY_SERVER_OFF, false) === true) return;
    const cur = parseLoaderJson(safeGet(LOADER_KEY_FRAME_BOOT, ''));
    if (cur && parseSemver(cur.version) && compareVersions(cur.version, VERSION) !== -1) return;
    const bad = parseBadList(safeGet(LOADER_KEY_BAD, ''));
    if (bad.some((e) => e.version === VERSION && /^frame-/.test(String(e.reason)))) return;
    const origin = pairedOrigin();
    const pass = readCredential();
    if (!origin || !pass) return;
    const source = frameBootSource();
    const sig = frameBootSignature(pass, VERSION, source);
    if (bad.some((e) => e.signature === sig)) return;
    GM_setValue(LOADER_KEY_FRAME_BOOT, JSON.stringify({ schema: LOADER_SCHEMA, version: VERSION, code: source, signature: sig, origin, savedAt: Date.now() }));
    diag('loader-frame-publish', { version: VERSION, chars: source.length });
  } catch (e) {
    diag('loader-error', { where: 'frame-publish', name: errName(e) });
  }
}

// API 額度的提示畫在哪（plans/yakuru-api-credit.md「做法」8）：最上層與同網域的框架畫在最上層那一頁；跨網域的框架經共用儲存交給最上層（FRAME_NOTICE_PREFIX）
const NOTICE_HOST_ID = 'yakuru-notice';
const NOTICE_CSS = '.box{display:flex;flex-direction:column;align-items:center;gap:6px;}'
  + '.toast{box-sizing:border-box;max-width:100%;padding:8px 16px;border-radius:8px;background:rgba(20,20,20,.92);color:#fff;'
  + 'border:1px solid rgba(255,255,255,.25);font-size:14px;line-height:1.5;text-align:center;overflow-wrap:anywhere;'
  + `animation:imt-notice-out .4s ${ERROR_NOTICE_MS}ms forwards;}`
  + '@keyframes imt-notice-out{to{opacity:0;visibility:hidden;}}';

function bindCreditNotice(diag, loaderHost) {
  const isTop = window.top === window.self;
  const frame = !isTop && loaderHost && isObj(loaderHost.frame) ? loaderHost.frame : null;
  const relaySid = frame && isFrameSid(frame.sid) && frame.sid !== FRAME_NULL_SID ? frame.sid : null;
  let host = null;
  let boxEl = null;
  const visible = () => document.visibilityState === 'visible';
  const targetDoc = () => {
    if (isTop) return document;
    const top = frameSameTop();
    try { return top && top.win.document.documentElement ? top.win.document : null; } catch (_) { return null; }
  };
  const ensureBox = (doc) => {
    if (host && host.isConnected) return;
    host = doc.createElement('div');
    host.id = NOTICE_HOST_ID;
    setImportant(host, {
      all: 'initial', position: 'fixed', inset: '16px auto auto 50%', transform: 'translateX(-50%)', display: 'block', width: 'max-content',
      'max-width': 'min(420px, calc(100vw - 24px))', margin: '0', padding: '0', border: '0', background: 'transparent', overflow: 'visible',
      'z-index': '2147483647', 'pointer-events': 'none',
    });
    const root = host.attachShadow({ mode: 'closed' });
    const style = doc.createElement('style');
    style.textContent = NOTICE_CSS;
    boxEl = doc.createElement('div');
    boxEl.className = 'box';
    boxEl.setAttribute('role', 'status');
    root.appendChild(style);
    root.appendChild(boxEl);
    doc.documentElement.appendChild(host);
  };
  const draw = (doc, key) => {
    ensureBox(doc);
    try {
      host.setAttribute('popover', 'manual');
      if (host.matches(':popover-open')) host.hidePopover();
      host.showPopover();
    } catch (_) { }
    const lang = pickUiLang(inputCacheView(safeGet(SETTINGS_CACHE_KEY, '')).uiLang || safeGet('uiLang', ''), navigatorLang());
    const tag = langTagFor(lang);
    const el = doc.createElement('div');
    el.className = 'toast';
    el.setAttribute('lang', tag);
    el.style.setProperty('font-family', fontFamilyFor(tag));
    el.textContent = t(key, lang);
    boxEl.appendChild(el);
    setTimeout(() => {
      try {
        el.remove();
        if (boxEl.childNodes.length === 0) host.remove();
      } catch (_) { }
    }, ERROR_NOTICE_MS + 500);
    diag('credit-notice', { key });
  };
  const show = (key) => {
    if (!visible()) {
      const later = () => {
        if (!visible()) return;
        document.removeEventListener('visibilitychange', later);
        show(key);
      };
      document.addEventListener('visibilitychange', later);
      return;
    }
    try {
      const doc = targetDoc();
      if (doc) draw(doc, key);
      else if (relaySid) GM_setValue(FRAME_NOTICE_PREFIX + relaySid, JSON.stringify({ key, ts: Date.now() }));
    } catch (e) {
      diag('credit-notice', { key, message: errMsg(e) });
    }
  };
  CREDIT_NOTICE.claims = () => visible() && (relaySid !== null || targetDoc() !== null);
  CREDIT_NOTICE.show = show;
}

function startBrowser(loaderHost) {
  const host = loaderHost && typeof loaderHost === 'object' ? loaderHost : null;
  if (window.top !== window.self) {
    const f = host && isObj(host.frame) ? host.frame : null;
    if (!f || !isFrameSid(f.sid) || !isFrameSlot(f.n) || !isWebOrigin(f.origin)) return;
    const fdiag = makeDiag();
    bindCreditNotice(fdiag, host);
    let fweb = null;
    try {
      fweb = startWebpage(fdiag, host, null);
    } catch (e) {
      fdiag('web-error', { where: 'start', message: errMsg(e) });
    }
    try {
      startFrameExtras(fdiag, host, fweb);
    } catch (e) {
      fdiag('web-error', { where: 'frame-extras', message: errMsg(e) });
    }
    try {
      if (f.chat === true) {
        const chat = startChat(fdiag);
        if (fweb) fweb.bindPing(chat.readServer);
      }
    } catch (e) {
      fdiag('chat-error', { where: 'start', name: errName(e) });
    }
    callHost(host, 'bootOk', VERSION);
    return;
  }
  const diag = makeDiag();
  bindCreditNotice(diag, host);
  const shell = host && Number.isInteger(host.shell) && host.shell > 0 ? host.shell : 1;
  if (host && shell < SHELL_NEEDED) diag('loader-shell-old', { shell, needed: SHELL_NEEDED });
  if (LOADER_TUNING) callHost(host, 'configure', LOADER_TUNING);

  let pv = null;
  let web = null;
  let sel = null;
  let inp = null;
  let wrt = null;
  let img = null;
  let live = null;
  let started = true;
  let sitePlayerOpen = false;
  const onSitePlayerOpen = (open) => {
    sitePlayerOpen = open;
    if (web) web.setSitePlayerOpen(open);
    if (sel) sel.setSitePlayerOpen(open);
    if (inp) inp.setSitePlayerOpen(open);
    if (wrt) wrt.setSitePlayerOpen(open);
    if (img) img.setSitePlayerOpen(open);
  };
  let siteControls = false;
  const onSiteControls = (shown) => {
    siteControls = shown;
    if (web) web.setSiteControls(shown);
  };
  const href = location.href;
  const settingsPage = isSettingsPage(href);
  try {
    if (settingsPage) startSettingsPage(diag);
    else if (isPrimeVideoPage(href)) {
      pv = startPrimeVideo(diag, host, onSitePlayerOpen, onSiteControls);
      started = pv.started === true;
    }
  } catch (e) {
    started = false;
    diag('startup-error', { message: errMsg(e) });
  }
  if (!settingsPage && (location.protocol === 'https:' || location.protocol === 'http:')) {
    try {
      live = startLive(diag, host);
    } catch (e) {
      live = null;
      diag('live-error', { where: 'start', message: errMsg(e) });
    }
    try {
      web = startWebpage(diag, host, live);
      if (sitePlayerOpen) web.setSitePlayerOpen(true);
      if (siteControls) web.setSiteControls(true);
      web.bindImage(() => img);
    } catch (e) {
      web = null;
      diag('web-error', { where: 'start', message: errMsg(e) });
    }
    try {
      sel = startSelection(diag, host, web);
      if (sitePlayerOpen) sel.setSitePlayerOpen(true);
    } catch (e) {
      sel = null;
      diag('sel-error', { where: 'start', message: errMsg(e) });
    }
    try {
      inp = startInput(diag, host);
      if (sitePlayerOpen) inp.setSitePlayerOpen(true);
    } catch (e) {
      inp = null;
      diag('inp-error', { where: 'start', message: errMsg(e) });
    }
    try {
      wrt = startWrite(diag, host, inp && inp.field ? inp.field : null);
      if (sitePlayerOpen) wrt.setSitePlayerOpen(true);
    } catch (e) {
      wrt = null;
      diag('wrt-error', { where: 'start', message: errMsg(e) });
    }
    try {
      img = startImage(diag, host);
      if (sitePlayerOpen) img.setSitePlayerOpen(true);
      if (web) img.setTip(web.tip);
    } catch (e) {
      img = null;
      diag('img-error', { where: 'start', message: errMsg(e) });
    }
  }

  try {
    registerMenu(diag, pv, pv ? null : web, live, img);
  } catch (e) {
    started = false;
    diag('startup-error', { where: 'menu', message: errMsg(e) });
  }
  if (started) callHost(host, 'bootOk', VERSION);
  if (started && host && host.isOverride === true) publishFrameBoot(diag);
}

function frameSameTop() {
  let mine = '';
  try { mine = String(location.origin); } catch (_) { return null; }
  if (!isWebOrigin(mine)) return null;
  const cands = [];
  try { cands.push(window.top); } catch (_) { }
  try { if (typeof unsafeWindow !== 'undefined' && unsafeWindow) cands.push(unsafeWindow.top); } catch (_) { }
  for (const w of cands) {
    if (!w || w === window) continue;
    try { if (String(w.location.origin) === mine) return { win: w, origin: mine }; } catch (_) { }
  }
  return null;
}

function frameLargeNow() {
  const t = frameSameTop();
  if (!t) return false;
  try { return frameAreaOk(window.innerWidth, window.innerHeight, t.win.innerWidth, t.win.innerHeight); } catch (_) { return false; }
}

function frameTopIdOf(t) {
  try {
    const v = t && t.win ? t.win.document.documentElement.getAttribute(FRAME_TOP_ATTR) : '';
    return isFrameSid(v) ? v : '';
  } catch (_) { return ''; }
}

// YouTube 聊天室翻譯（plans/yakuru-youtube-chat.md）
function startChat(diag) {
  const sendXhr = makeParallelXhr(GM_xmlhttpRequest);
  const toJson = JSON.stringify;
  const fromJson = JSON.parse;
  const doc = document;
  const read = () => chatCacheView(safeGet(SETTINGS_CACHE_KEY, ''));
  const langKey = (v) => `${v.targetLang}|${v.engine}`;
  const guarded = (fn, where) => (...args) => {
    try { return fn(...args); } catch (e) { diag('chat-error', { where, name: errName(e) }); return undefined; }
  };
  const isOwn = (n) => n.nodeType === 1 && attrOfEl(n, 'data-imt-tr') !== null;

  let view = read();
  let on = false;
  let dead = false;
  let gen = 0;
  let flight = null;
  let timer = null;
  let fails = 0;
  let list = null;
  let mo = null;
  let io = null;
  let recs = new WeakMap();
  let asking = false;
  let askedAt = -Infinity;
  let again = false;
  let readTimer = null;
  let styleEl = null;
  const visible = new Set();
  const dirty = new Set();
  const memo = new Map();

  function request(method, path, body, timeoutMs, cb) {
    let finished = false;
    const done = guarded((status, text) => {
      if (finished) return;
      finished = true;
      let json;
      try { json = fromJson(text); } catch (_) { json = undefined; }
      cb(status, json);
    }, 'reply');
    const headers = Object.create(null);
    headers['X-Token'] = readCredential();
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const opts = Object.create(null);
    opts.method = method;
    opts.url = pairedOrigin() + path;
    opts.headers = headers;
    if (body !== undefined) opts.data = toJson(body);
    opts.timeout = timeoutMs;
    opts.anonymous = true;
    opts.onload = (r) => done(r && r.status, r && r.responseText);
    opts.onerror = () => done(0);
    opts.ontimeout = () => done(0);
    opts.onabort = () => done(0);
    try { return sendXhr(opts); } catch (_) { done(0); return null; }
  }

  function remember(text, value) {
    memo.delete(text);
    memo.set(text, value);
    if (memo.size > CHAT_MEMO_MAX) memo.delete(memo.keys().next().value);
  }

  function dropWork() {
    gen++;
    const f = flight;
    flight = null;
    if (f && f.req) { try { f.req.abort(); } catch (_) { } }
    if (timer !== null) { clearTimeout(timer); timer = null; }
    fails = 0;
    recs = new WeakMap();
    const old = Array.from(doc.querySelectorAll('[data-imt-tr="chat"]'));
    const hidden = Array.from(doc.querySelectorAll(`[${CHAT_HIDE_ATTR}]`));
    if (old.length > 0 || hidden.length > 0) keepScroll(() => clear(old, hidden));
  }

  function clear(trs, msgs) {
    for (const el of trs) el.remove();
    for (const msg of msgs) msg.removeAttribute(CHAT_HIDE_ATTR);
  }

  function syncStyle() {
    const want = on && view.mode === 'translation';
    if (want === !!styleEl) return;
    if (!want) { styleEl.remove(); styleEl = null; return; }
    styleEl = doc.createElement('style');
    styleEl.textContent = CHAT_HIDE_CSS;
    (doc.head || doc.documentElement).appendChild(styleEl);
  }

  function relayout() {
    const shown = (list ? Array.from(list.children) : []).map((row) => recs.get(row)).filter((rec) => rec && rec.tr);
    if (shown.length === 0) { syncStyle(); return; }
    keepScroll(() => {
      syncStyle();
      clear(shown.map((rec) => rec.tr), shown.map((rec) => rec.msg));
      for (const rec of shown) insert({ rec, text: rec.text, color: ownColor(rec.msg) });
    });
  }

  function stop(why) {
    if (!on) return;
    on = false;
    if (mo) mo.disconnect();
    if (io) io.disconnect();
    mo = null;
    io = null;
    dropWork();
    syncStyle();
    visible.clear();
    dirty.clear();
    list = null;
    diag('chat-off', { why });
  }

  function refresh() {
    const next = read();
    const changed = langKey(next) !== langKey(view);
    const moved = next.mode !== view.mode;
    view = next;
    if (changed) {
      memo.clear();
      if (on) dropWork();
    }
    const paired = pairedOrigin() !== '' && readCredential() !== '';
    if (dead || !paired || !view.enabled || siteDisabled(location.hostname, view.disabledSites)) {
      stop('settings');
      if (!dead && paired && !view.known) askSettings();
      return false;
    }
    if (!on) start();
    else if (moved) relayout();
    return on;
  }

  function askSettings() {
    if (!asking && Date.now() - askedAt >= CHAT_SETTINGS_GAP_MS) askServer();
  }

  function readServer() {
    if (dead || readTimer !== null || pairedOrigin() === '' || readCredential() === '') return;
    if (asking) { again = true; return; }
    const wait = askedAt + CHAT_READ_GAP_MS - Date.now();
    if (wait <= 0) { askServer(); return; }
    readTimer = setTimeout(guarded(() => { readTimer = null; if (!dead) askServer(); }, 'read'), Math.min(wait, CHAT_READ_GAP_MS));
  }

  function askServer() {
    asking = true;
    askedAt = Date.now();
    request('GET', '/api/settings', undefined, REQUEST_TIMEOUT_MS, (status, json) => {
      asking = false;
      if (again) { again = false; readServer(); return; }
      const settings = status === 200 && isObj(json) && isObj(json.settings) ? json.settings : null;
      if (!settings) return;
      if (!chatBlockOf(settings)) { dead = true; refresh(); return; }
      try { GM_setValue(SETTINGS_CACHE_KEY, toJson(settingsCacheFrom(settings))); } catch (_) { }
      refresh();
      work();
    });
  }

  function start() {
    if (!doc.body) return;
    on = true;
    syncStyle();
    mo = new MutationObserver(guarded(onMutations, 'mutation'));
    io = new IntersectionObserver(guarded(onSeen, 'seen'));
    mo.observe(doc.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['is-deleted', 'id'] });
    adoptList();
    diag('chat-on', { engine: view.engine, list: !!list });
  }

  function adoptList() {
    const found = doc.querySelector('#items.yt-live-chat-item-list-renderer');
    if (found === list) return;
    list = found;
    io.disconnect();
    visible.clear();
    if (list) for (const row of Array.from(list.children)) watchRow(row);
  }

  function watchRow(row) {
    if (row.nodeType !== 1 || tagOf(row) === 'YT-LIVE-CHAT-VIEWER-ENGAGEMENT-MESSAGE-RENDERER') return;
    io.observe(row);
  }

  function rowOf(node) {
    let n = node;
    while (n && n.parentNode !== list) n = n.parentNode;
    return n || null;
  }

  function onSeen(entries) {
    for (const e of entries) {
      if (e.isIntersecting && e.target.parentNode === list) visible.add(e.target);
      else visible.delete(e.target);
    }
    work();
  }

  function onMutations(records) {
    if (!on) return;
    let outside = false;
    for (const r of records) {
      const nodes = r.type === 'childList' ? [...Array.from(r.addedNodes), ...Array.from(r.removedNodes)] : [];
      if (isOwn(r.target)) continue;
      if (nodes.length > 0 && nodes.every(isOwn)) { lostTr(r.target); continue; }
      if (list && r.target === list) {
        for (const n of nodes) {
          if (n.nodeType !== 1) continue;
          if (n.parentNode === list) watchRow(n);
          else { io.unobserve(n); visible.delete(n); dirty.delete(n); }
        }
        continue;
      }
      const row = list ? rowOf(r.target) : null;
      if (row) dirty.add(row);
      else if (r.type === 'childList') outside = true;
    }
    if (outside) adoptList();
    if (dirty.size > 0) work();
  }

  function lostTr(target) {
    const row = list ? rowOf(target) : null;
    const rec = row ? recs.get(row) : null;
    if (!rec || !rec.tr || rec.tr.isConnected) return;
    rec.tr = null;
    keepScroll(() => clear([], [rec.msg]));
  }

  function messageText(node, emoji = ' ') {
    let out = '';
    for (const c of Array.from(node.childNodes)) {
      if (c.nodeType === 3) out += c.nodeValue;
      else if (c.nodeType === 1 && !isOwn(c)) out += tagOf(c) === 'IMG' ? emoji : messageText(c, emoji);
    }
    return out;
  }

  function inspect(row, drops) {
    const old = recs.get(row);
    const msg = row.querySelector('#message');
    const gone = !msg || attrOfEl(row, 'is-deleted') !== null;
    const raw = gone ? '' : messageText(msg);
    if (old && !gone && old.id === row.id && old.raw === raw && old.msg === msg) {
      if (old.tr && !old.tr.isConnected) { drops.push({ tr: old.tr, msg }); old.tr = null; }
      return old;
    }
    if (old && old.tr) drops.push({ tr: old.tr, msg: old.msg });
    const rec = { id: row.id, raw, msg, tr: null, text: '', plan: gone ? null : chatTextPlan(raw, view.targetLang) };
    recs.set(row, rec);
    return rec;
  }

  function work() {
    if (!on || !list) return;
    const drops = [];
    const adds = [];
    const wanted = new Set();
    for (const row of dirty) if (recs.has(row)) inspect(row, drops);
    dirty.clear();
    const rows = visible.size > 0 ? Array.from(list.children).filter((r) => visible.has(r)).reverse() : [];
    for (const row of rows) {
      const rec = inspect(row, drops);
      if (!rec.plan || rec.tr) continue;
      const text = rec.plan.text;
      if (!memo.has(text)) { if (wanted.size < CHAT_BATCH_MAX) wanted.add(text); continue; }
      const value = memo.get(text);
      remember(text, value);
      if (value) adds.push({ rec, text: value + rec.plan.tail, color: ownColor(rec.msg) });
    }
    if (drops.length > 0 || adds.length > 0) {
      keepScroll(() => {
        clear(drops.map((d) => d.tr), drops.map((d) => d.msg));
        for (const a of adds) insert(a);
      });
    }
    if (wanted.size === 0 || flight || timer !== null || doc.hidden) return;
    const before = gen;
    if (!refresh()) return;
    if (gen !== before) { work(); return; }
    send([...wanted]);
  }

  function ownColor(msg) {
    try {
      const color = getComputedStyle(msg).color;
      return color !== getComputedStyle(msg.parentNode).color ? color : '';
    } catch (_) { return ''; }
  }

  function insert({ rec, text, color }) {
    const el = doc.createElement('span');
    el.setAttribute('data-imt-tr', 'chat');
    el.setAttribute('lang', view.targetLang);
    let lead = '';
    let before = false;
    if (view.mode === 'translation') {
      const raw = chatClean(rec.raw);
      lead = raw.slice(0, chatMentionEnd(raw)).trim();
      const parts = messageText(rec.msg, '\ufffc').split('\ufffc');
      const head = chatClean(parts[0]);
      before = parts.length > 1 && head.length > chatMentionEnd(head);
      rec.msg.setAttribute(CHAT_HIDE_ATTR, '');
    } else {
      el.style.setProperty('margin-left', '.5em');
      el.style.setProperty('opacity', '.8');
    }
    el.style.setProperty('overflow-wrap', 'anywhere');
    if (color) el.style.setProperty('color', color);
    el.textContent = lead ? `${lead} ${text}` : text;
    rec.msg.parentNode.insertBefore(el, before ? rec.msg : rec.msg.nextSibling);
    rec.tr = el;
    rec.text = text;
  }

  function keepScroll(change) {
    let off = null;
    let box = null;
    for (let n = list ? list.parentNode : null; n && n.nodeType === 1 && !box; n = n.parentNode) {
      if (n.id === 'item-offset') off = n;
      else if (n.id === 'item-scroller') box = n;
    }
    if (!off || !box || !(list.offsetHeight > 0)) { change(); return; }
    const stick = box.scrollHeight - box.clientHeight - box.scrollTop <= CHAT_STICK_PX;
    const edge = box.getBoundingClientRect().top;
    const anchor = stick ? null : Array.from(list.children).find((r) => r.getBoundingClientRect().bottom > edge);
    const top = anchor ? anchor.getBoundingClientRect().top : 0;
    change();
    off.style.height = `${list.offsetHeight}px`;
    if (stick) box.scrollTop = box.scrollHeight;
    else if (anchor) box.scrollTop += anchor.getBoundingClientRect().top - top;
  }

  function send(texts) {
    const f = { req: null };
    const sentGen = gen;
    flight = f;
    const items = texts.map((text, i) => ({ id: String(i), text }));
    f.req = request('POST', CHAT_PATH, { items, targetLang: view.targetLang }, CHAT_REQUEST_MS, (status, json) => {
      if (flight !== f) return;
      flight = null;
      if (!refresh()) return;
      if (gen === sentGen) settle(texts, status, json);
      work();
    });
  }

  function settle(texts, status, json) {
    if (status === 200 && isObj(json) && Array.isArray(json.items)) {
      const got = new Map(json.items.filter(isObj).map((it) => [it.id, it]));
      texts.forEach((text, i) => {
        const it = got.get(String(i));
        const value = it && !it.fallback && typeof it.text === 'string' ? it.text.trim() : '';
        remember(text, value === text ? '' : value);
      });
      fails = 0;
      return;
    }
    diag('chat-fail', { status, count: texts.length });
    if (status === 400 || status === 413) {
      for (const text of texts) remember(text, '');
    } else if (status === 401 || status === 403) {
      stop(String(status));
    } else if (status === 404 || status === 426) {
      dead = true;
      stop(String(status));
    } else {
      fails++;
      timer = setTimeout(guarded(() => { timer = null; work(); }, 'retry'), chatBackoffMs(fails));
    }
  }

  const apply = () => { refresh(); work(); };
  const wake = guarded(() => {
    if (doc.hidden) return;
    readServer();
    apply();
  }, 'wake');
  doc.addEventListener('visibilitychange', wake);
  watchSettings(guarded(apply, 'saved'));
  if (doc.body) refresh();
  else doc.addEventListener('DOMContentLoaded', guarded(refresh, 'ready'), { once: true });
  return { readServer: guarded(readServer, 'note') };
}

function startFrameExtras(diag, host, web) {
  if (!frameSameTop()) return;
  let done = false;
  const go = () => {
    done = true;
    diag('web-frame', { large: true });
    let inp = null;
    try { startSelection(diag, host, web); } catch (e) { diag('sel-error', { where: 'start', message: errMsg(e) }); }
    try { inp = startInput(diag, host); } catch (e) { inp = null; diag('inp-error', { where: 'start', message: errMsg(e) }); }
    try { startWrite(diag, host, inp && inp.field ? inp.field : null); } catch (e) { diag('wrt-error', { where: 'start', message: errMsg(e) }); }
    try { startImage(diag, host); } catch (e) { diag('img-error', { where: 'start', message: errMsg(e) }); }
    if (web && typeof web.setFrameLarge === 'function') web.setFrameLarge();
  };
  if (frameLargeNow()) { go(); return; }
  const onResize = () => {
    if (done || !frameLargeNow()) return;
    try { window.removeEventListener('resize', onResize); } catch (_) { }
    go();
  };
  window.addEventListener('resize', onResize);
}

function registerMenu(diag, pv, web, live, img) {
  const lang = pickUiLang(safeGet('uiLang', ''), navigatorLang());
  GM_registerMenuCommand(t('menuOpenSettings', lang), () => {
    try {
      diag('menu-open-settings', { paired: !!pairedOrigin() });
      window.open(`${pairedOrigin() || DEFAULT_SERVER_ORIGIN}/settings`, '_blank', 'noopener');
    } catch (e) {
      diag('menu-error', { where: 'open-settings', message: errMsg(e) });
    }
  });
  if (pv) {
    GM_registerMenuCommand(t('menuToggle', lang), () => {
      try {
        if (pv.isDead()) diag('menu-toggle', { enabled: null, ignored: 'after-teardown' });
        else pv.toggle();
      } catch (e) {
        diag('menu-error', { where: 'toggle', message: errMsg(e) });
      }
    });
  }
  if (web) {
    const sep = lang === 'en' ? ' / ' : '／';
    GM_registerMenuCommand(t('menuTranslatePage', lang) + sep + t('menuShowOriginal', lang), () => {
      try { web.toggle('menu'); } catch (e) { diag('menu-error', { where: 'web-toggle', message: errMsg(e) }); }
    });
  }
  if (live) {
    const addLive = () => GM_registerMenuCommand(t(typeof live.menuKey === 'function' ? live.menuKey() : 'liveTitle', lang), () => live.toggle('menu'));
    if (typeof live.whenReady === 'function') live.whenReady(addLive);
    else addLive();
  }
  if (img && typeof img.whenReady === 'function') {
    img.whenReady(() => GM_registerMenuCommand(t('menuTranslatePageImage', lang), () => {
      try {
        if (img.togglePage('menu') === 'none' && web) web.tip('imgPageNone');
      } catch (e) { diag('menu-error', { where: 'img-page', message: errMsg(e) }); }
    }));
  }
  GM_registerMenuCommand(t('menuSetToken', lang), () => {
    try { askPasscode(diag, lang, pv); } catch (e) { diag('menu-error', { where: 'passcode', message: errMsg(e) }); }
  });
}

function askPasscode(diag, lang, pv) {
  const input = window.prompt(t('setTokenPrompt', lang), '');
  if (input === null || input === undefined) {
    diag('menu-passcode', { result: 'cancelled' });
    return;
  }
  const value = String(input).trim();
  const plausible = isPlausibleToken(value);
  if (!plausible) {
    diag('menu-passcode', { result: 'invalid' });
    if (pv) pv.notify('tokenInvalid');
    return;
  }
  GM_setValue('token', value);
  if (!pairedOrigin()) GM_setValue('serverOrigin', DEFAULT_SERVER_ORIGIN);
  diag('menu-passcode', { result: 'saved' });
  if (pv) {
    pv.notify('tokenSaved');
    pv.credentialChanged();
  }
}

function whenDocumentElement(cb) {
  if (document.documentElement) { cb(document.documentElement); return; }
  const mo = new MutationObserver(() => {
    if (!document.documentElement) return;
    mo.disconnect();
    cb(document.documentElement);
  });
  mo.observe(document, { childList: true });
}

function startSettingsPage(diag) {
  diag('script-start', { page: 'settings', version: VERSION, readyState: document.readyState });
  whenDocumentElement((el) => {
    try { el.setAttribute('data-imt-userscript', VERSION); } catch (e) { diag('diag-error', { where: 'mark', message: errMsg(e) }); }
  });

  (async () => {
    let status = 0;
    try {
      const res = await fetch('/api/settings', { credentials: 'same-origin', cache: 'no-store' });
      status = res.status;
      if (!res.ok) { diag('pair-result', { ok: false, status, reason: 'http-status' }); return; }
      const json = await res.json();
      const credential = json && json.settings && json.settings.token;
      if (typeof credential !== 'string' || credential === '') {
        diag('pair-result', { ok: false, status, reason: 'missing-field' });
        return;
      }
      const origin = location.origin;
      if (!isAllowedServerOrigin(origin)) { diag('pair-result', { ok: false, status, reason: 'bad-origin' }); return; }
      GM_setValue('serverOrigin', origin);
      GM_setValue('token', credential);
      const ui = settingsView(json.settings).uiLang;
      if (ui) GM_setValue('uiLang', ui);
      const cached = storeSettingsCache(json.settings);
      diag('pair-result', { ok: true, status, origin, uiLang: ui || null, cache: cached });
    } catch (e) {
      diag('pair-result', { ok: false, status, reason: 'exception', message: errMsg(e) });
    }
  })();

  let refreshing = false;
  let again = false;
  const refreshCache = async () => {
    if (refreshing) { again = true; return; }
    refreshing = true;
    let status = 0;
    try {
      const res = await fetch('/api/settings', { credentials: 'same-origin', cache: 'no-store' });
      status = res.status;
      const json = res.ok ? await res.json() : null;
      const ok = !!(json && isObj(json.settings)) && storeSettingsCache(json.settings);
      if (ok) {
        const ui = settingsView(json.settings).uiLang;
        if (ui) GM_setValue('uiLang', ui);
        GM_setValue(SETTINGS_STAMP_KEY, `${Date.now()}.${Math.random().toString(36).slice(2)}`);
      }
      diag('settings-cache', { ok, status, why: 'saved' });
    } catch (e) {
      diag('settings-cache', { ok: false, status, why: 'saved', message: errMsg(e) });
    }
    refreshing = false;
    if (again) {
      again = false;
      refreshCache();
    }
  };
  document.addEventListener('yakuru:settings-saved', () => { refreshCache(); });
}

const SETTINGS_CACHE_KEY = 'settingsCache';
const SETTINGS_STAMP_KEY = 'settingsStamp';
const SETTINGS_WATCH_MS = 2000;
const SETTINGS_RELOAD_MAX = 5;
const SETTINGS_WATCH = { list: [], mark: '', timer: null };

function settingsStampNow() { return String(safeGet(SETTINGS_STAMP_KEY, '')); }

function settingsMark(stamp, raw) { return `${stamp}\n${raw}`; }

function settingsMarkNow() { return settingsMark(settingsStampNow(), String(safeGet(SETTINGS_CACHE_KEY, ''))); }

function watchSettings(cb) {
  const w = SETTINGS_WATCH;
  w.list.push({ cb, again: false });
  if (w.list.length > 1) return;
  w.mark = settingsMarkNow();
  const visible = () => document.visibilityState === 'visible';
  const check = () => {
    if (w.timer !== null) clearTimeout(w.timer);
    w.timer = null;
    if (!visible()) return;
    const mark = settingsMarkNow();
    const changed = mark !== w.mark;
    w.mark = mark;
    for (const it of w.list) {
      if (!changed && !it.again) continue;
      it.again = false;
      try { it.again = it.cb(changed) === true; } catch (_) { }
    }
    w.timer = setTimeout(check, SETTINGS_WATCH_MS);
  };
  document.addEventListener('visibilitychange', check);
  window.addEventListener('focus', check);
  window.addEventListener('pageshow', check);
  if (visible()) w.timer = setTimeout(check, SETTINGS_WATCH_MS);
}

function createSettingsReload({ target, get, use }) {
  let want = false;
  let busy = false;
  let stale = false;
  let fails = 0;
  const reload = (changed) => {
    if (changed) { want = true; fails = 0; stale = busy; }
    const to = target();
    if (to === undefined) want = false;
    if (!want) return false;
    if (busy || to === null) return true;
    busy = true;
    stale = false;
    get((r) => {
      busy = false;
      if (stale) { reload(false); return; }
      if (target() !== to) return;
      if (!(r.status === 200 && isObj(r.json) && isObj(r.json.settings))) {
        fails++;
        if (fails >= SETTINGS_RELOAD_MAX) want = false;
        return;
      }
      want = false;
      use(r.json.settings, to);
    });
    return want;
  };
  return reload;
}

function storeSettingsCache(settings) {
  try {
    GM_setValue(SETTINGS_CACHE_KEY, JSON.stringify(settingsCacheFrom(settings)));
    return true;
  } catch (_) {
    return false;
  }
}

// ---- 字幕可拖曳（plans/imt-lite-subtitle-drag.md 設計 1–4；修訂 1 的 R1–R4）：直播字幕與 Prime Video 字幕共用 ----
const SUB_DRAG_CSS = '.cue{pointer-events:auto;cursor:grab;user-select:none;-webkit-user-select:none;}';
const SUB_DRAG_EVENTS = Object.freeze(['pointerdown', 'pointermove', 'pointerup', 'pointercancel', 'lostpointercapture', 'mousedown', 'mouseup', 'click', 'dblclick']);
const SUB_POS_PROPS = Object.freeze(['left', 'right', 'width', 'max-width', 'transform']);
const SUB_POS_MAX_WIDTH = `${SUB_STACK_WIDTH_PCT}%`;

// rel: 'frame'＝存的比例相對字幕層（錨點）而不是可停留範圍（語音字幕另給，plans/imt-lite-live-caption-ux.md 設計 A；Prime Video 不給就和以前一樣）
function createSubDrag(o) {
  const key = subPosKeyOf(o.kind, o.hostname);
  const toRatio = o.rel === 'frame' ? subPosAnchorRatio : subPosRatio;
  const toPixels = o.rel === 'frame' ? subPosAnchorPixels : subPosPixels;
  let disabled = false;
  let broken = false;
  let custom = null;
  let applied = false;
  let visual = null;
  let placed = null;
  let lastBox = null;
  let press = null;
  let drag = null;
  let swallowClick = false;
  let lastMoved = false;
  let ownClicks = 0;
  let cleanClicks = 0;
  let hitDone = false;
  let gripEl = null;
  const px = (v) => `${Math.round(v * 10) / 10}px`;

  function report(action, data) {
    try { o.report(action, data || {}); } catch (_) { }
  }
  function cursor(on) {
    const h = o.host();
    if (!h) return;
    if (on) setImportant(h, { cursor: 'grabbing' });
    else h.style.removeProperty('cursor');
  }
  function release(id) {
    const h = o.host();
    try { if (h && typeof h.releasePointerCapture === 'function') h.releasePointerCapture(id); } catch (_) { }
  }
  function endPress() {
    const p = press;
    press = null;
    drag = null;
    if (p) { release(p.id); cursor(false); }
    return p;
  }
  function gripOff() { if (gripEl) gripEl.textContent = ''; }

  function restore() {
    applied = false;
    visual = placed = null;
    const s = o.stack();
    if (!s) return;
    for (const k of SUB_POS_PROPS) o.css(s, k, '');
    o.restore(s);
  }

  function checkHit() {
    if (hitDone || !o.shown()) return;
    const h = o.host();
    const cue = o.firstCue();
    if (!h || !cue) return;
    hitDone = true;
    if (typeof o.doc.elementFromPoint !== 'function') return;
    const r = cue.getBoundingClientRect();
    const top = o.doc.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2);
    report('hit', { top: top === h ? 'ours' : 'other' });
  }

  function applyNow() {
    const s = o.stack();
    if (!s || !o.host()) return;
    const pos = drag || broken ? null : custom;
    const home = !drag && !pos;
    if (home && (!o.homeFit || broken)) { if (applied) restore(); return; }
    if (!o.shown()) return;
    const f = o.frame();
    if (!f || !(f.W > 0 && f.H > 0)) return;
    let want = null;
    if (home) {
      const r0 = s.getBoundingClientRect();
      const h0 = finiteOr(r0.height, NaN);
      if (!(h0 > 0)) return;
      want = o.home(f);
      if (subPosFits({ ...f, boxW: (f.W * SUB_STACK_WIDTH_PCT) / 100, boxH: h0, cx: f.W / 2, bottom: want.bottom })) { if (applied) restore(); return; }
    }
    if (!applied) {
      o.css(s, 'left', px(f.W / 2));
      o.css(s, 'right', 'auto');
      o.css(s, 'width', 'max-content');
      o.css(s, 'max-width', SUB_POS_MAX_WIDTH);
      o.css(s, 'transform', 'translateX(-50%)');
      applied = true;
    }
    const r = s.getBoundingClientRect();
    const boxW = finiteOr(r.width, NaN);
    const boxH = finiteOr(r.height, NaN);
    if (!(boxW > 0 && boxH > 0)) return;
    lastBox = { w: boxW, h: boxH };
    want = want || drag || toPixels(pos, f);
    const box = want && { ...f, boxW, boxH, cx: want.cx, bottom: want.bottom, minBottom: o.minBottom };
    const c = box && (drag || typeof o.band !== 'function' ? subPosClamp(box) : subPosPlace({ ...box, band: o.band() }));
    if (!c) return;
    const lift = drag ? null : o.lift();
    const bottom = Number.isFinite(lift) && lift > c.bottom ? lift : c.bottom;
    o.css(s, 'left', px(c.cx));
    o.css(s, 'bottom', px(bottom));
    placed = c;
    visual = { cx: c.cx, bottom };
  }

  function apply(where) {
    try {
      checkHit();
    } catch (_) { }
    try {
      applyNow();
    } catch (_) {
      broken = true;
      endPress();
      gripOff();
      try { restore(); } catch (_e) { }
      report('error', { where });
    }
  }

  function save(pos) {
    try { o.save(writeSubPos(o.load(), key, pos, Date.now())); } catch (_) { }
  }

  function cancel(why) {
    if (!press) return;
    endPress();
    swallowClick = false;
    ownClicks = cleanClicks = 0;
    report('cancel', { why });
    apply('cancel');
  }

  function canGrip(e) {
    const h = o.host();
    return !broken && !!h && h.isConnected && o.shown() && typeof e.composedPath === 'function' && o.isGrip(e.composedPath(), h);
  }

  function onDown(e) {
    if (press && e.pointerType === 'mouse') cancel('stale');
    const take = !press && e.isTrusted === true && e.button === 0 && e.pointerType === 'mouse' && e.isPrimary !== false && canGrip(e);
    if (!take) {
      if (!press) { swallowClick = false; ownClicks = cleanClicks = 0; }
      return;
    }
    custom = broken ? null : readSubPos(o.load(), key);
    const f = o.frame();
    const from = applied && visual ? visual : (f && f.W > 0 && f.H > 0 ? o.home(f) : null);
    if (!from || !Number.isFinite(from.cx) || !Number.isFinite(from.bottom)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    press = { id: e.pointerId, x0: finiteOr(e.clientX, 0), y0: finiteOr(e.clientY, 0), from, moved: false };
    try { o.host().setPointerCapture(e.pointerId); } catch (_) { }
  }

  function finish(clickFollows) {
    const want = drag;
    const p = endPress();
    lastMoved = p.moved;
    swallowClick = clickFollows;
    if (p.moved) {
      const f = o.frame();
      const c = want && lastBox && f
        ? subPosClamp({ ...f, boxW: lastBox.w, boxH: lastBox.h, cx: want.cx, bottom: want.bottom, minBottom: o.minBottom }) || placed
        : placed;
      const r = c && f ? toRatio(c.cx, c.bottom, f) : null;
      if (r) {
        custom = r;
        save(r);
        report('moved', { x: r.x, b: r.b });
      } else report('cancel', { why: 'unmeasured' });
    }
    apply('drop');
  }

  function onMove(e) {
    if (!press || e.pointerId !== press.id) return;
    e.stopImmediatePropagation();
    if (typeof e.buttons === 'number' && (e.buttons & 1) === 0) { finish(false); return; }
    const dx = finiteOr(e.clientX, 0) - press.x0;
    const dy = finiteOr(e.clientY, 0) - press.y0;
    if (!press.moved && !isBallDrag(dx, dy)) return;
    if (!press.moved) { press.moved = true; cursor(true); }
    drag = { cx: press.from.cx + dx, bottom: press.from.bottom - dy };
    apply('drag');
  }

  function onUp(e) {
    if (!press || e.pointerId !== press.id) return;
    e.stopImmediatePropagation();
    finish(true);
  }

  function onLost(e) {
    if (press && e.pointerId === press.id) cancel(e.type === 'pointercancel' ? 'cancel' : 'lost');
  }

  function onMouse(e) {
    if (e.button !== 0) return;
    if (e.type === 'mousedown' ? !!press : (!!press || swallowClick)) { e.preventDefault(); e.stopImmediatePropagation(); }
  }

  function onClick(e) {
    if (swallowClick && e.button === 0 && e.detail !== 0) {
      swallowClick = false;
      e.preventDefault();
      e.stopImmediatePropagation();
      ownClicks += 1;
      cleanClicks = lastMoved ? 0 : cleanClicks + 1;
      return;
    }
    ownClicks = cleanClicks = 0;
  }

  function onDbl(e) {
    const own = ownClicks >= 2;
    const reset = own && cleanClicks >= 2;
    ownClicks = cleanClicks = 0;
    if (!own) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (!reset) return;
    custom = null;
    save(null);
    report('reset');
    apply('reset');
  }

  function onBlur() {
    cancel('blur');
    ownClicks = cleanClicks = 0;
  }

  const handlers = { pointerdown: onDown, pointermove: onMove, pointerup: onUp, pointercancel: onLost, lostpointercapture: onLost,
    mousedown: onMouse, mouseup: onMouse, click: onClick, dblclick: onDbl };
  const wrapped = [];
  const wrap = (where, fn) => function subDragHandler(e) {
    if (disabled) return;
    try {
      fn(e);
    } catch (err) {
      disabled = true;
      try { endPress(); } catch (_) { }
      gripOff();
      report('error', { where, message: errMsg(err) });
      try { apply('error'); } catch (_) { }
    }
  };
  for (const t of SUB_DRAG_EVENTS) wrapped.push([t, wrap(t, handlers[t]), true]);
  wrapped.push(['blur', wrap('blur', onBlur), false]);
  for (const [t, fn, cap] of wrapped) o.win.addEventListener(t, fn, cap);

  return {
    attach(root) {
      broken = false;
      applied = false;
      visual = placed = lastBox = null;
      hitDone = false;
      custom = readSubPos(o.load(), key);
      gripEl = o.doc.createElement('style');
      gripEl.textContent = disabled ? '' : SUB_DRAG_CSS;
      root.appendChild(gripEl);
    },
    detach(why) {
      try { cancel(why); } catch (_) { }
      press = drag = null;
      applied = false;
      visual = placed = lastBox = null;
      gripEl = null;
    },
    abort: (why) => { try { cancel(why); } catch (_) { } },
    apply,
    dragging: () => !!press,
    dispose() {
      for (const [t, fn, cap] of wrapped) o.win.removeEventListener(t, fn, cap);
      wrapped.length = 0;
    },
  };
}

function startPrimeVideo(diag, loaderHost, onPlayerOpenChange, onControlsChange) {
  const sendXhr = makeParallelXhr(GM_xmlhttpRequest);
  const pageWin = typeof unsafeWindow !== 'undefined' ? unsafeWindow : window;

  let view = null;
  let subtitlesModel = '';
  let failedModel = '';
  let nextView = null;
  let ownMark = '';
  let renderEpoch = 0;
  let settingsIssue = null;
  let settingsRetryMode = null;
  let settingsCredHash = '';
  let settingsInFlight = false;
  let settingsTimer = null;
  let userEnabled = true;
  let stash = null;
  let mediaSeq = 0;
  let emptiedArmed = true;
  let downloadNo = 0;
  let adoptedDl = 0;
  const nativeNodeIds = new WeakMap();
  let nativeNodeSeq = 0;
  let posKnown = false;
  let posWaitTimer = null;
  let authTimer = null;
  let authKeyHash = '';
  let player = null;
  let playerOpen = false;
  let reportedOpen = false;
  let reportedControls = false;
  let video = null;
  let lastVideo = null;
  let host = null;
  let stackEl = null;
  let toastsEl = null;
  let stackShown = false;
  let areaLogged = false;
  let hideStyleEl = null;
  let layout = null;
  let liftNow = null;
  let rafId = null;
  let frameCheckId = null;
  let healthTimer = null;
  let healthInFlight = false;
  let docScanTimer = null;
  let statusEl = null;
  let statusText = null;
  let statusKey = null;
  let offsetEl = null;
  let offsetTimer = null;
  let adOn = false;
  let alignAuto = null;
  let alignAutoSeq = -1;
  let alignState = 'none';
  let alignProvisionalBase = null;
  let alignProvisionalFrom = 'none';
  let adTrack = null;
  let alignAnchor = null;
  let alignAnchorProv = false;
  let lastNativeMs = null;
  const sessionOffsets = new Map();
  let resizeObs = null;
  let playerClassObs = null;
  let playerTreeObs = null;
  let docObs = null;
  let videoListeners = [];
  const pageListeners = [];

  function newSessionState(gen) {
    return {
      gen,
      trackKey: null,
      cues: [],
      index: null,
      lang: '',
      chunks: [],
      skipped: false,
      translations: new Map(),
      doneChunks: new Set(),
      chunkMeta: new Map(),
      scheduler: null,
      schedStatus: null,
      title: '',
      speakers: [],
      glossary: null,
      glossaryState: 'none',
      glossaryAsked: false,
      glossaryReq: null,
      firstLinesArmed: true,
      firstLinesReq: null,
      firstLinesIds: new Set(),
      toasts: new Set(),
      native: 'on',
      nativeAnchorMs: null,
      nativeMiss: null,
      nativeStaleKey: '',
      lastRenderKey: null,
      textLookup: null,
      alignLastKey: null,
      alignSkip: false,
      alignSamples: [],
      aligning: false,
      aligningUntil: 0,
      offsetKey: '',
      offsetPathKey: '',
      manualMs: null,
      seeked: false,
      skipNoticeDone: false,
      skipNoticeTimer: false,
      // 引擎提示（plans/yakuru-engine-hint.md）：這條字幕軌第一筆成功回應的實際引擎；看過 fallback（暫時改用別的引擎）就作廢
      engineHint: '',
      engineHintDone: false,
      engineHintTimer: false,
    };
  }
  let S = newSessionState(0);

  const life = createLifecycle({
    log: (label, e) => diag('error', { where: label || null, message: errMsg(e) }),
    onTeardown: (reason) => onTeardown(reason),
  });
  const guard = life.guard;

  const transport = createTicketTransport({
    request: ticketRequest,
    setTimer: (fn, ms) => setTimeout(guard(fn, 'ticket-timer'), ms),
    clearTimer: (h) => clearTimeout(h),
    now: () => performance.now(),
    onDiag: (event, data) => diag(event, data),
  });

  let fetchHooked = false;
  let hookError = null;
  try {
    const orig = pageWin.fetch;
    if (typeof orig === 'function') {
      const wrapped = createFetchWrapper(orig, guard(onFetchResponse, 'fetch-inspect'), guard(onFetchCall, 'fetch-call'));
      pageWin.fetch = wrapped;
      fetchHooked = pageWin.fetch === wrapped;
    } else {
      hookError = 'fetch-missing';
    }
  } catch (e) {
    hookError = errMsg(e);
  }
  diag('script-start', { page: 'primevideo', version: VERSION, readyState: document.readyState, fetchHooked, hookError });

  function feature() {
    return featureDecision({ userEnabled, view, hostname: location.hostname });
  }
  function captureFeature() {
    return featureDecision({ userEnabled: true, view, hostname: location.hostname });
  }
  function uiLang() {
    return pickUiLang((view && view.uiLang) || safeGet('uiLang', ''), navigatorLang());
  }

  function onFetchCall(input) {
    const sub = isSubtitleUrl(requestUrlOf(input));
    if (sub) syncVideo();
    downloadNo++;
    return { seq: sub ? mediaSeq : null, dl: downloadNo };
  }

  function syncVideo() {
    const v = document.querySelector(`${SEL_PLAYER} video`);
    if (v && v !== video) scanDom();
  }

  function onFetchResponse(res, input, tag) {
    if (captureFeature().state === 'off') return;
    const url = (res && typeof res.url === 'string' && res.url) || requestUrlOf(input);
    if (!isSubtitleUrl(url)) return;
    if (tag && tag.seq === null) {
      syncVideo();
      tag = { seq: mediaSeq, dl: tag.dl };
    }
    const pathHash = shortHash(stripQuery(url));
    if (!res.ok || !res.body) {
      diag('subtitle-skip', { reason: 'not-ok-or-no-body', status: res.status, pathHash });
      return;
    }
    readBodyBounded(res, MAX_SUBTITLE_BYTES).then(
      guard((r) => onSubtitleBody(url, pathHash, r, tag || {}), 'subtitle'),
      guard(() => diag('subtitle-skip', { reason: 'read-rejected', pathHash }), 'subtitle-read'),
    );
  }

  function onSubtitleBody(url, pathHash, r, tag) {
    if (!r.ok) {
      diag('subtitle-skip', { reason: r.reason, bytes: r.bytes || null, pathHash });
      return;
    }
    let subHost = null;
    try { subHost = new URL(url).hostname; } catch (_) { }
    diag('subtitle-captured', { host: subHost, pathHash, bytes: r.bytes, gen: S.gen });
    if (tag.seq !== mediaSeq) {
      diag('subtitle-stale', { pathHash, reason: 'media-changed', fetchSeq: tag.seq, mediaSeq });
      return;
    }
    const newestDl = Math.max(adoptedDl, stash ? stash.dl : 0);
    if (!(tag.dl >= newestDl)) {
      diag('subtitle-stale', { pathHash, reason: 'older-download', dl: tag.dl === undefined ? null : tag.dl, newestDl });
      return;
    }
    if (!looksLikeTtml(r.text)) diag('subtitle-not-ttml', { pathHash });
    const f = captureFeature().state;
    if (f === 'off') return;
    if (f === 'unknown') {
      stash = { url, text: r.text, seq: tag.seq, dl: tag.dl };
      diag('subtitle-stashed', { pathHash });
      refresh();
      return;
    }
    acceptSubtitle(url, r.text, tag.dl);
  }

  function acceptSubtitle(url, text, dl) {
    const key = trackKey(url, text);
    if (key === S.trackKey) {
      if (dl > adoptedDl) adoptedDl = dl;
      diag('subtitle-duplicate', { gen: S.gen, track: shortHash(key) });
      return;
    }
    const parsed = parseTtml(text);
    if ((parsed.cues.length === 0 || !looksLikeTtml(text)) && S.cues.length > 0) {
      diag('subtitle-unusable', { gen: S.gen, track: shortHash(key), cues: parsed.cues.length, ttml: looksLikeTtml(text) });
      return;
    }
    if (dl > adoptedDl) adoptedDl = dl;
    newGeneration('new-track');
    beginSession(key, parsed, url);
  }

  function newGeneration(reason) {
    const old = S;
    if (nextView) {
      view = { ...view, ...nextView };
      nextView = null;
    }
    if (abortGlossary(old)) diag('glossary-abort', { gen: old.gen, why: reason });
    abortFirstLines(old, reason);
    if (old.scheduler) old.scheduler.stop();
    clearHealthPoll();
    clearAuthWatch();
    clearPosWait();
    S = newSessionState(old.gen + 1);
    if (stackEl) stackEl.replaceChildren();
    diag('generation', { gen: S.gen, reason });
    refresh();
  }

  function textOf(sel) {
    const el = document.querySelector(sel);
    return el ? String(el.textContent || '') : '';
  }

  function decideTitle() {
    const h1 = textOf(SEL_H1_TITLE);
    const title = pickTitle({ h1, playerTitle: textOf(`${SEL_PLAYER} ${SEL_CONTROLS_TITLE}`) });
    let source = 'none';
    if (title) source = pickTitle({ h1 }) ? 'h1' : 'player';
    return { title, source };
  }

  function beginSession(key, parsed, url) {
    S.trackKey = key;
    markNativeAnchor();
    loadManualOffset(url);
    S.lang = parsed.lang;
    const base = { gen: S.gen, track: shortHash(key), cues: parsed.cues.length, lang: parsed.lang || null };
    if (parsed.cues.length === 0) {
      S.skipped = true;
      diag('session-new', { ...base, chunks: 0, skipped: true, reason: 'unreadable' });
      if (feature().state === 'on') showToastOnce('unreadable');
      refresh();
      return;
    }
    S.cues = parsed.cues;
    S.index = buildCueIndex(parsed.cues);
    if (shouldSkipTranslation(parsed.lang, view.targetLang, view.skipIfTargetLang)) {
      S.skipped = true;
      diag('session-new', { ...base, chunks: 0, skipped: true, reason: 'target-lang' });
      refresh();
      return;
    }
    const { chunks, skipped } = chunkCues(parsed.cues);
    S.chunks = chunks;
    const speakers = extractSpeakers(parsed.cues);
    S.speakers = speakers;
    const ti = decideTitle();
    S.title = ti.title;
    diag('session-new', { ...base, chunks: chunks.length, longCues: skipped.length, skipped: false, reason: null, titleSource: ti.source, speakers: speakers.length });
    const ast = alignStateNow();
    if (ast === 'provisional' || ast === 'untrusted') {
      S.aligning = true;
      S.aligningUntil = rawTimeMs() + ALIGN_PENDING_MS;
    }
    ensureTranslating(false);
    refresh();
  }

  function loadManualOffset(url) {
    let path = '';
    try { path = new URL(String(url || '')).pathname; } catch (_) { path = stripQuery(String(url || '')); }
    S.offsetPathKey = path ? shortHash(path) : '';
    S.offsetKey = offsetKeyOf(workIdOf(location.pathname), String(url || ''));
    let ms = null;
    if (S.offsetKey) ms = readStoredOffset(safeGet(OFFSET_STORE_KEY, ''), S.offsetKey);
    else if (S.offsetPathKey && sessionOffsets.has(S.offsetPathKey)) ms = sessionOffsets.get(S.offsetPathKey);
    S.manualMs = ms;
    if (ms !== null) diag('offset-manual', { gen: S.gen, ms, stored: S.offsetKey ? 'gm' : 'session', why: 'load' });
  }

  function saveManualOffset(ms) {
    if (S.offsetKey) {
      try {
        GM_setValue(OFFSET_STORE_KEY, writeStoredOffset(safeGet(OFFSET_STORE_KEY, ''), S.offsetKey, ms, Date.now()));
        return 'gm';
      } catch (_) { }
    }
    if (S.offsetPathKey) sessionOffsets.set(S.offsetPathKey, ms);
    return 'session';
  }

  function offsetKeyFor(e) {
    const path = e && typeof e.composedPath === 'function' ? e.composedPath() : [];
    const el = (path && path[0]) || (e && e.target);
    const editable = !!el && (el.isContentEditable === true || /^(INPUT|TEXTAREA|SELECT)$/.test(String(el.tagName || '').toUpperCase()));
    const act = offsetKeyAction(e, editable);
    if (!act) return null;
    if (life.isDead() || !playerOpen || feature().state !== 'on' || S.trackKey === null || S.cues.length === 0 || S.skipped) return null;
    return act;
  }

  function swallowKey(e) {
    if (typeof e.preventDefault === 'function') e.preventDefault();
    if (typeof e.stopImmediatePropagation === 'function') e.stopImmediatePropagation();
  }

  const swallowedKeys = new Set();
  function keyIdOf(e) {
    return e && typeof e.code === 'string' && e.code ? e.code : `key:${e && e.key}`;
  }

  function onOffsetKeyTail(e) {
    const id = keyIdOf(e);
    if (!swallowedKeys.has(id)) return;
    if (e.type === 'keyup') swallowedKeys.delete(id);
    swallowKey(e);
  }

  function onKeyBlur() {
    swallowedKeys.clear();
  }

  function onKeyDown(e) {
    const act = offsetKeyFor(e);
    if (!act) {
      const id = keyIdOf(e);
      if (e.repeat === true && swallowedKeys.has(id)) {
        swallowKey(e);
        return;
      }
      swallowedKeys.delete(id);
      return;
    }
    swallowedKeys.add(keyIdOf(e));
    swallowKey(e);
    const before = currentChunk();
    const cur = manualMs();
    const r = stepManualOffset(cur, act === 'earlier' ? -1 : 1);
    let stored = null;
    if (!r.clamped) {
      S.manualMs = r.ms;
      stored = saveManualOffset(r.ms);
    }
    diag('offset-manual', { gen: S.gen, ms: r.ms, clamped: r.clamped, stored, why: act });
    showOffsetHint(r.clamped ? 'offsetLimit' : (act === 'earlier' ? 'offsetEarlier' : 'offsetLater'), formatOffsetSec(r.ms));
    recheckChunk(before);
    refresh();
  }

  function canTranslate() {
    return !life.isDead() && feature().state === 'on' && playerOpen && S.chunks.length > 0 && !S.skipped;
  }

  function rawTimeMs() {
    if (!video) return 0;
    const t = Number(video.currentTime) * 1000;
    return Number.isFinite(t) ? t : 0;
  }

  function autoMs() {
    return alignAutoSeq === mediaSeq && Number.isFinite(alignAuto) ? alignAuto : 0;
  }

  function alignStateNow() {
    return alignAutoSeq === mediaSeq ? alignState : 'none';
  }

  function manualMs() {
    return Number.isFinite(S.manualMs) ? S.manualMs : (view ? view.offsetMs : 0);
  }

  function mediaTimeMs() {
    return rawTimeMs() - autoMs() - manualMs();
  }

  function currentChunk() {
    const i = chunkIndexAt(S.chunks, mediaTimeMs());
    return i < 0 ? 0 : i;
  }

  function recheckChunk(before) {
    if (!S.scheduler || S.chunks.length === 0) return;
    const now = currentChunk();
    if (now !== before) {
      abortFirstLines(S, 'recheck');
      S.scheduler.seek(now);
    }
  }

  function ensureTranslating(force) {
    if (!canTranslate()) return;
    if (S.glossaryState === 'pending') return;
    if (!S.glossaryAsked && S.speakers.length > 0) {
      if (requestGlossary()) return;
    }
    if (!S.scheduler) {
      if (!positionReady()) {
        armPosWait();
        return;
      }
      clearPosWait();
      S.scheduler = makeScheduler(S.gen);
    } else {
      const st = S.scheduler.getState();
      if (st.state === 'translating') return;
      if (!force && !(st.state === 'idle' || (st.state === 'stopped' && (!st.stopReason || modelMoved(st.stopReason))))) return;
    }
    clearHealthPoll();
    clearAuthWatch();
    S.scheduler.start(S.chunks, currentChunk(), { done: S.doneChunks });
  }

  function modelMoved(reason) {
    return MODEL_STOP_REASONS.indexOf(reason) !== -1 && subtitlesModel !== '' && subtitlesModel !== 'ai-disabled' && subtitlesModel !== failedModel;
  }

  function noteFailedModel(gen, err, model) {
    if (S.gen === gen && MODEL_STOP_REASONS.indexOf(stopReasonOf(err)) !== -1) failedModel = model;
  }

  function requestGlossary() {
    const sess = S;
    sess.glossaryAsked = true;
    sess.glossaryState = 'pending';
    const body = { speakers: sess.speakers.slice(), targetLang: view.targetLang };
    if (sess.title) body.title = sess.title;
    const t1 = performance.now();
    const req = { dead: false, ctrl: null };
    sess.glossaryReq = req;
    const finish = (r) => {
      if (req.dead || S !== sess || sess.glossaryState !== 'pending') return false;
      sess.glossaryReq = null;
      const ok200 = !r.failure && r.status === 200;
      const entries = ok200 && isObj(r.json) ? validGlossaryEntries(r.json.entries, sess.speakers) : null;
      sess.glossary = entries;
      sess.glossaryState = entries ? 'ready' : 'failed';
      const failure = entries ? null : (r.failure || (ok200 ? 'invalid' : 'http'));
      diag('glossary', { gen: sess.gen, ok: !!entries, ms: Math.round(performance.now() - t1), count: entries ? entries.length : 0, xCache: r.xCache || null, status: r.status, failure, hash: entries ? glossaryHash(entries) : null });
      return true;
    };
    try {
      req.ctrl = gmRequest('POST', '/translate/glossary', body, GLOSSARY_TIMEOUT_MS, 'glossary', (r) => {
        if (finish(r)) ensureTranslating(false);
      });
    } catch (_) {
      return !finish({ status: 0, failure: 'dispatch' });
    }
    return true;
  }

  function abortGlossary(sess) {
    const req = sess.glossaryReq;
    if (!req) return false;
    sess.glossaryReq = null;
    req.dead = true;
    try { if (req.ctrl && typeof req.ctrl.abort === 'function') req.ctrl.abort(); } catch (_) { }
    return true;
  }

  function abortFirstLines(sess, why) {
    if (!sess || !sess.firstLinesReq) return false;
    const req = sess.firstLinesReq;
    sess.firstLinesReq = null;
    req.dead = true;
    try { if (req.ctrl && typeof req.ctrl.abort === 'function') req.ctrl.abort(); } catch (_) { }
    diag('first-lines-abort', { gen: sess.gen, chunk: req.chunk, why: String(why || ''), ms: Math.round(performance.now() - req.t1) });
    return true;
  }

  function positionReady() {
    if (posKnown) return true;
    return !!video && video.readyState >= 3 && !video.paused && !video.seeking;
  }

  function clearPosWait() {
    if (posWaitTimer !== null) {
      clearTimeout(posWaitTimer);
      posWaitTimer = null;
    }
  }

  function armPosWait() {
    if (posWaitTimer !== null) return;
    diag('sched-wait-position', { gen: S.gen, readyState: video ? video.readyState : null });
    posWaitTimer = setTimeout(guard(() => {
      posWaitTimer = null;
      onPositionKnown('fallback');
    }, 'position-wait'), POSITION_WAIT_MS);
  }

  function onPositionKnown(by) {
    if (posKnown) return;
    posKnown = true;
    const waiting = posWaitTimer !== null || by === 'fallback';
    clearPosWait();
    if (!waiting) return;
    diag('sched-position-known', { gen: S.gen, by, chunk: canTranslate() ? currentChunk() : null });
    ensureTranslating(false);
  }

  function stopTranslating(reason) {
    clearHealthPoll();
    clearAuthWatch();
    clearPosWait();
    abortFirstLines(S, reason);
    if (!S.scheduler) return;
    S.scheduler.stop();
    const st = S.scheduler.getState();
    S.schedStatus = { state: st.state, done: st.done, failed: st.failed, total: st.total, stopReason: st.stopReason };
    diag('sched-status', { gen: S.gen, ...S.schedStatus, why: reason });
  }

  function makeScheduler(gen) {
    const mine = () => S.gen === gen && !life.isDead();
    return createScheduler({
      send: (chunk, opts) => sendChunk(chunk, gen, opts),
      setTimer: (fn, ms) => setTimeout(guard(fn, 'sched-timer'), ms),
      clearTimer: (h) => clearTimeout(h),
      random: Math.random,
      maxInFlight: transport.supported() !== false && view ? view.concurrency : 2,
      onChunk: guard((i, r) => { if (mine()) onChunkDone(i, r); }, 'chunk'),
      onStatus: guard((st) => { if (mine()) onSchedStatus(st); }, 'sched-status'),
      onError: (e) => diag('error', { where: 'scheduler', message: errMsg(e) }),
    });
  }

  function gmRequest(method, path, body, timeout, label, cb) {
    const headers = { 'X-Token': readCredential() };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    let finished = false;
    const done = (r) => {
      if (finished) return;
      finished = true;
      cb(r);
    };
    return sendXhr({
      method,
      url: (pairedOrigin() || DEFAULT_SERVER_ORIGIN) + path,
      headers,
      data: body === undefined ? undefined : JSON.stringify(body),
      timeout,
      anonymous: true,
      onload: guard((r) => done({
        status: r.status,
        json: parseJsonSafe(r.responseText),
        xCache: getHeader(r.responseHeaders, 'X-Cache'),
      }), label),
      onerror: guard(() => done({ status: 0, failure: 'network' }), label),
      ontimeout: guard(() => done({ status: 0, failure: 'timeout' }), label),
      onabort: guard(() => done({ status: 0, failure: 'abort' }), label),
    });
  }

  function chunkBody(chunk) {
    const body = { cues: chunk.cues, targetLang: view.targetLang };
    if (S.title) body.title = S.title;
    if (S.glossary && S.glossary.length) body.glossary = S.glossary;
    if (chunk.context && chunk.context.length) body.context = chunk.context;
    return body;
  }

  function ticketRequest(path, body, timeoutMs, cb) {
    const keyHash = keyHashNow();
    return gmRequest('POST', path, body, timeoutMs, 'ticket', (r) => cb(Object.assign({}, r, { keyHash })));
  }

  function sendChunk(chunk, gen, opts) {
    if (transport.supported() === false) return sendChunkSync(chunk, gen);
    const body = chunkBody(chunk);
    const t1 = performance.now();
    const model = subtitlesModel;
    let dead = false;
    let inner = null;
    const wantFirstLines = S.gen === gen && S.firstLinesArmed && !S.firstLinesReq && !adOn
      && chunk.cues.length > FIRST_LINES_MAX_CUES && chunk.index === currentChunk();
    const onPending = wantFirstLines ? guard(() => {
      if (!dead && S.gen === gen && S.firstLinesArmed && !adOn && chunk.index === currentChunk()) sendFirstLines(chunk, gen);
    }, 'first-lines') : undefined;
    const promise = new Promise((resolve, reject) => {
      const tk = transport.send(body, { urgent: !!(opts && opts.urgent), onPending });
      inner = tk;
      tk.promise.then((res) => {
        if (dead) { reject({ kind: 'abort' }); return; }
        const ms = Math.round(performance.now() - t1);
        const xCache = res.cached ? 'HIT' : 'MISS';
        if (S.gen === gen) S.chunkMeta.set(chunk.index, { ms, xCache });
        diag('chunk-reply', { gen, chunk: chunk.index, status: 200, failure: null, code: null, ms, xCache, via: 'ticket' });
        noteFallback(gen, res);
        noteEngine(gen, res);
        resolve({ cues: res.cues, cached: res.cached });
      }, (err) => {
        if (dead) { reject({ kind: 'abort' }); return; }
        const e = isObj(err) ? err : { kind: 'network' };
        if (e.kind === 'unsupported') {
          const sync = sendChunkSync(chunk, gen);
          inner = sync;
          sync.promise.then(resolve, reject);
          return;
        }
        const ms = Math.round(performance.now() - t1);
        const status = Number(e.status) || 0;
        const code = typeof e.code === 'string' && e.code ? e.code : null;
        if (S.gen === gen) S.chunkMeta.set(chunk.index, { ms, xCache: null });
        if (S.gen === gen && stopReasonOf(e) === 'auth' && typeof e.keyHash === 'string') authKeyHash = e.keyHash;
        noteFailedModel(gen, e, model);
        if (e.kind !== 'abort') {
          diag('chunk-reply', { gen, chunk: chunk.index, status, failure: e.kind === 'http' ? null : e.kind, code, ms, xCache: null, via: 'ticket' });
        }
        reject(e.kind === 'http' ? { kind: 'http', status, code: code || '' } : { kind: e.kind });
      });
    });
    return {
      promise,
      abort: () => {
        dead = true;
        try { if (inner && typeof inner.abort === 'function') inner.abort(); } catch (_) { }
      },
      promote: () => {
        if (dead) return;
        try { if (inner && typeof inner.promote === 'function') inner.promote(); } catch (_) { }
      },
    };
  }

  function sendFirstLines(chunk, gen) {
    if (S.gen !== gen || life.isDead() || !S.firstLinesArmed || S.firstLinesReq || S.doneChunks.has(chunk.index) || transport.supported() === false) return;
    const small = buildFirstLinesChunk(S.cues, chunk, mediaTimeMs());
    if (!small) return;
    S.firstLinesArmed = false;
    const sess = S;
    const body = chunkBody(small);
    const t1 = performance.now();
    const req = { dead: false, ctrl: null, chunk: small.index, t1 };
    sess.firstLinesReq = req;
    diag('first-lines-send', { gen, chunk: small.index, offset: small.startOffset, cues: small.cues.length, context: small.context.length });
    const live = () => !req.dead && S === sess && S.gen === gen && sess.firstLinesReq === req;
    const tk = transport.send(body, { urgent: true, deadlineMs: FIRST_LINES_TIMEOUT_MS });
    req.ctrl = tk;
    tk.promise.then(guard((res) => {
      if (!live()) return;
      sess.firstLinesReq = null;
      noteEngine(gen, res);
      const ms = Math.round(performance.now() - t1);
      const cues = matchTranslated(small, res);
      let applied = 0;
      if (cues) {
        for (const c of cues) {
          if (sess.translations.has(c.id)) continue;
          sess.translations.set(c.id, c.text);
          sess.firstLinesIds.add(c.id);
          applied++;
        }
      }
      diag('first-lines-done', {
        gen, chunk: small.index, cues: small.cues.length, applied, ms, ok: !!cues, status: 200,
        failure: cues ? null : 'schema', code: cues ? null : 'SCHEMA_MISMATCH', xCache: res && res.cached ? 'HIT' : 'MISS',
      });
      if (applied > 0) refresh();
    }, 'first-lines-done'), guard((err) => {
      if (!live()) return;
      sess.firstLinesReq = null;
      const e = isObj(err) ? err : { kind: 'network' };
      if (e.kind === 'abort') return;
      const ms = Math.round(performance.now() - t1);
      diag('first-lines-done', {
        gen, chunk: small.index, cues: small.cues.length, applied: 0, ms, ok: false,
        status: Number(e.status) || 0, failure: e.kind === 'http' ? null : String(e.kind || 'network'),
        code: typeof e.code === 'string' && e.code ? e.code : null, xCache: null,
      });
    }, 'first-lines-fail'));
  }

  function noteFallback(gen, res) {
    const key = fallbackNoteKey(fallbackEngineOf(res), subtitlesModel);
    if (key && S.gen === gen) showToastOnce(key);
  }

  // 這條字幕軌用哪個引擎（plans/yakuru-engine-hint.md）：第一筆成功回應帶的 engine 記下來，由左上角狀態標籤顯示一陣子。
  function noteEngine(gen, res) {
    if (S.gen !== gen || S.engineHintDone) return;
    if (fallbackEngineOf(res)) {
      S.engineHintDone = true;
      refresh();
      return;
    }
    if (S.engineHint) return;
    const en = engineNameOf(res);
    if (!en) return;
    S.engineHint = en;
    refresh();
  }

  function sendChunkSync(chunk, gen) {
    const body = chunkBody(chunk);
    const t1 = performance.now();
    let ctrl = null;
    let dead = false;
    const sentKeyHash = keyHashNow();
    const model = subtitlesModel;
    const promise = new Promise((resolve, reject) => {
      ctrl = gmRequest('POST', '/translate/subtitles', body, TRANSLATE_TIMEOUT_MS, 'translate', (r) => {
        if (dead) { reject({ kind: 'abort' }); return; }
        const ms = Math.round(performance.now() - t1);
        const code = r.json ? errorCodeOf(r.json) : null;
        if (S.gen === gen) S.chunkMeta.set(chunk.index, { ms, xCache: r.xCache || null });
        if (S.gen === gen && !r.failure && stopReasonOf({ kind: 'http', status: r.status, code: code || '' }) === 'auth') authKeyHash = sentKeyHash;
        if (r.failure !== 'abort') {
          diag('chunk-reply', { gen, chunk: chunk.index, status: r.status, failure: r.failure || null, code, ms, xCache: r.xCache || null, via: 'sync' });
        }
        if (r.failure) {
          reject({ kind: r.failure });
          return;
        }
        if (r.status === 200 && r.json && Array.isArray(r.json.cues)) {
          noteFallback(gen, r.json);
          noteEngine(gen, r.json);
          resolve({ cues: r.json.cues, cached: r.xCache === 'HIT' });
        } else {
          const e = { kind: 'http', status: r.status, code: code || '' };
          noteFailedModel(gen, e, model);
          reject(e);
        }
      });
    });
    return {
      promise,
      abort: () => {
        dead = true;
        try { if (ctrl && typeof ctrl.abort === 'function') ctrl.abort(); } catch (_) { }
      },
    };
  }

  function onChunkDone(i, r) {
    const m = S.chunkMeta.get(i) || {};
    const chunk = S.chunks[i];
    if (r.ok) {
      for (const c of r.cues) if (!S.firstLinesIds.has(c.id)) S.translations.set(c.id, c.text);
      S.doneChunks.add(i);
      if (S.firstLinesReq && S.firstLinesReq.chunk === i) abortFirstLines(S, 'chunk-done');
    }
    diag('chunk-done', {
      gen: S.gen,
      chunk: i,
      cues: chunk ? chunk.cues.length : null,
      ms: m.ms === undefined ? null : m.ms,
      xCache: m.xCache || null,
      ok: !!r.ok,
      reason: r.ok ? null : (r.reason || null),
    });
    if (r.ok) refresh();
  }

  function onSchedStatus(st) {
    const prev = S.schedStatus;
    S.schedStatus = { state: st.state, done: st.done, failed: st.failed, total: st.total, stopReason: st.stopReason };
    if (!prev || prev.state !== st.state || prev.done !== st.done || prev.failed !== st.failed || prev.stopReason !== st.stopReason) {
      diag('sched-status', { gen: S.gen, ...S.schedStatus });
    }
    if (st.state === 'stopped' && st.stopReason === 'auth' && canTranslate() && authKeyChanged()) {
      diag('auth-recheck', { gen: S.gen, changed: true, when: 'stop' });
      ensureTranslating(true);
      return;
    }
    if (st.state === 'stopped' && modelMoved(st.stopReason) && canTranslate()) { ensureTranslating(false); return; }
    const key = toastKeyForStatus(st);
    if (key && key !== 'translating') showToastOnce(key);
    if (st.state === 'stopped' && (st.stopReason === 'unreachable' || st.stopReason === 'shutdown')) startHealthPoll();
    if (st.state === 'stopped' && st.stopReason === 'auth') startAuthWatch();
    refresh();
  }

  function keyHashNow() {
    const v = readCredential();
    return v ? shortHash(v) : '';
  }

  function stoppedForAuth() {
    const st = S.scheduler ? S.scheduler.getState() : null;
    return !!st && st.state === 'stopped' && st.stopReason === 'auth';
  }

  function clearAuthWatch() {
    if (authTimer !== null) {
      clearTimeout(authTimer);
      authTimer = null;
    }
  }

  function authKeyChanged() {
    const h = keyHashNow();
    return !!h && h !== authKeyHash;
  }

  function startAuthWatch() {
    if (authTimer !== null) return;
    authTimer = setTimeout(guard(authTick, 'auth-timer'), AUTH_RECHECK_MS);
  }

  function authTick() {
    authTimer = null;
    if (!stoppedForAuth() || !canTranslate()) return;
    if (!authKeyChanged()) {
      authTimer = setTimeout(guard(authTick, 'auth-timer'), AUTH_RECHECK_MS);
      return;
    }
    diag('auth-recheck', { gen: S.gen, changed: true, when: 'timer' });
    ensureTranslating(true);
  }

  function startHealthPoll() {
    if (healthTimer !== null || healthInFlight) return;
    healthTimer = setTimeout(guard(healthTick, 'health-timer'), HEALTH_POLL_MS);
  }

  function clearHealthPoll() {
    if (healthTimer !== null) {
      clearTimeout(healthTimer);
      healthTimer = null;
    }
  }

  function waitingForServer() {
    const st = S.scheduler ? S.scheduler.getState() : null;
    return !!st && st.state === 'stopped' && (st.stopReason === 'unreachable' || st.stopReason === 'shutdown');
  }

  function healthTick() {
    healthTimer = null;
    if (!waitingForServer() || !canTranslate()) return;
    const gen = S.gen;
    healthInFlight = true;
    gmRequest('GET', '/health', undefined, REQUEST_TIMEOUT_MS, 'health', (r) => {
      healthInFlight = false;
      const ok = r.status === 200 && isObj(r.json) && r.json.ok === true;
      diag('health-poll', { gen, ok, status: r.status, failure: r.failure || null });
      if (!waitingForServer() || !canTranslate()) return;
      if (!ok) {
        startHealthPoll();
        return;
      }
      S.scheduler.retryFailed(currentChunk());
    });
  }

  function clearSettingsTimer() {
    if (settingsTimer !== null) {
      clearTimeout(settingsTimer);
      settingsTimer = null;
    }
  }

  function loadSettings(why) {
    if (settingsInFlight || life.isDead() || view) return;
    clearSettingsTimer();
    const cred = readCredential();
    const credHash = cred ? shortHash(cred) : '';
    if (!cred) {
      settingsFailed(settingsOutcome({ hasCredential: false }), 0, null, credHash, why);
      return;
    }
    settingsInFlight = true;
    const stamp = settingsStampNow();
    gmRequest('GET', '/api/settings', undefined, REQUEST_TIMEOUT_MS, 'settings', (r) => {
      settingsInFlight = false;
      const out = settingsOutcome({ hasCredential: true, status: r.status, failure: r.failure, json: r.json });
      if (!out.ok) {
        settingsFailed(out, r.status, r.failure, credHash, why);
        return;
      }
      storeSettingsCache(r.json.settings);
      subtitlesModel = taskModelOf(r.json.settings, 'subtitles');
      ownMark = settingsMark(stamp, String(safeGet(SETTINGS_CACHE_KEY, '')));
      onSettingsView(settingsView(r.json.settings), r.status, why);
    });
  }

  const reloadSettings = createSettingsReload({
    target: () => (view ? 'pv' : null),
    get: (cb) => gmRequest('GET', '/api/settings', undefined, REQUEST_TIMEOUT_MS, 'settings', cb),
    use: (settings) => {
      const { targetLang, concurrency, skipIfTargetLang, uiLang: ui, displayMode, translationOrder, offsetMs, bottomPercent, translation, source } = settingsView(settings);
      view = { ...view, uiLang: ui, displayMode, translationOrder, offsetMs, bottomPercent, translation, source };
      nextView = { targetLang, concurrency, skipIfTargetLang };
      subtitlesModel = taskModelOf(settings, 'subtitles');
      renderEpoch++;
      diag('settings-applied', { gen: S.gen });
      const st = S.scheduler ? S.scheduler.getState() : null;
      if (st && st.stopReason === 'aiDisabled' && subtitlesModel === 'ai-disabled') failedModel = subtitlesModel;
      if (st && st.state === 'stopped' && modelMoved(st.stopReason)) ensureTranslating(false);
      refresh();
    },
  });

  function onSaved(changed) {
    if (changed && settingsMarkNow() === ownMark) return false;
    if (!view && !settingsInFlight) { loadSettings('saved'); return false; }
    return reloadSettings(changed);
  }

  function settingsFailed(out, status, failure, credHash, why) {
    settingsIssue = out.issue;
    settingsRetryMode = out.retry;
    settingsCredHash = credHash;
    diag('settings-loaded', { ok: false, status, failure: failure || null, issue: out.issue, retry: out.retry, why });
    settingsTimer = setTimeout(guard(settingsTick, 'settings-retry'), SETTINGS_RETRY_MS);
    refresh();
  }

  function settingsTick() {
    settingsTimer = null;
    if (view) return;
    if (settingsRetryMode === 'credential') {
      const h = keyHashNow();
      if (!h || h === settingsCredHash) {
        settingsTimer = setTimeout(guard(settingsTick, 'settings-retry'), SETTINGS_RETRY_MS);
        return;
      }
    }
    loadSettings('retry');
  }

  function onSettingsView(v, status, why) {
    view = v;
    renderEpoch++;
    settingsIssue = null;
    try { if (v.uiLang) GM_setValue('uiLang', v.uiLang); } catch (_) { }
    const f = feature();
    diag('settings-loaded', { ok: true, status, feature: f.state, reason: f.reason, why });
    const st = stash;
    stash = null;
    if (st && st.seq !== mediaSeq) diag('subtitle-stale', { pathHash: shortHash(stripQuery(st.url)), reason: 'media-changed', fetchSeq: st.seq, mediaSeq });
    else if (st && captureFeature().state === 'on') acceptSubtitle(st.url, st.text, st.dl);
    refresh();
  }

  function scheduleScan() {
    if (docScanTimer !== null) return;
    docScanTimer = setTimeout(guard(() => {
      docScanTimer = null;
      scanDom();
    }, 'dom-scan'), DOM_SCAN_MS);
  }

  function scanDom() {
    const p = document.querySelector(SEL_PLAYER);
    if (p !== player) attachPlayer(p);
    const v = p ? p.querySelector('video') : null;
    if (v !== video) attachVideo(v);
  }

  function attachPlayer(p) {
    if (playerClassObs) { playerClassObs.disconnect(); playerClassObs = null; }
    if (playerTreeObs) { playerTreeObs.disconnect(); playerTreeObs = null; }
    player = p;
    diag('player', { found: !!p });
    if (p) {
      playerClassObs = new MutationObserver(guard(onPlayerClass, 'player-class'));
      playerClassObs.observe(p, { attributes: true, attributeFilter: ['class'] });
      playerTreeObs = new MutationObserver(guard(scheduleFrameCheck, 'player-tree'));
      playerTreeObs.observe(p, { childList: true, subtree: true });
    }
    onPlayerClass();
  }

  function onPlayerClass() {
    const open = !!(player && player.classList && player.classList.contains(PLAYER_OPEN_CLASS));
    if (open === playerOpen) return;
    playerOpen = open;
    diag('player-open', { open });
    reportPlayerOpen(open);
    if (open) {
      callHost(loaderHost, 'notifyPlayerOpen');
      ensureTranslating(false);
    }
    else {
      if (abortGlossary(S)) {
        S.glossary = null;
        S.glossaryState = 'none';
        S.glossaryAsked = false;
        diag('glossary-abort', { gen: S.gen, why: 'player-closed' });
      }
      stopTranslating('player-closed');
    }
    refresh();
  }

  function reportPlayerOpen(open) {
    if (typeof onPlayerOpenChange !== 'function') return;
    reportedOpen = open;
    try { onPlayerOpenChange(open); } catch (_) { }
  }

  function controlsShown() {
    return !!player && !!player.querySelector(SEL_CONTROLS_TITLE);
  }

  function reportControls() {
    const shown = playerOpen && controlsShown();
    if (shown === reportedControls || typeof onControlsChange !== 'function') return;
    reportedControls = shown;
    try { onControlsChange(shown); } catch (_) { }
  }

  function scheduleFrameCheck() {
    if (frameCheckId !== null) return;
    frameCheckId = requestAnimationFrame(guard(() => {
      frameCheckId = null;
      refresh();
    }, 'frame-check'));
  }

  function detachVideoListeners() {
    for (const [el, type, fn] of videoListeners) {
      try { el.removeEventListener(type, fn); } catch (_) { }
    }
    videoListeners = [];
    if (resizeObs) { resizeObs.disconnect(); resizeObs = null; }
  }

  function attachVideo(v) {
    detachVideoListeners();
    stopRaf();
    video = v;
    const replaced = !!v && lastVideo !== null && v !== lastVideo;
    diag('video', { found: !!v, replaced });
    if (!v) { refresh(); return; }
    if (v !== lastVideo) emptiedArmed = true;
    lastVideo = v;
    const on = (type, fn) => {
      const g = guard(fn, `video-${type}`);
      v.addEventListener(type, g);
      videoListeners.push([v, type, g]);
    };
    on('emptied', onEmptied);
    on('loadstart', onLoadStart);
    on('loadedmetadata', refresh);
    on('timeupdate', onTimeUpdate);
    on('seeking', onSeeking);
    on('seeked', onSeeked);
    on('play', onPlay);
    on('playing', onPlaying);
    on('pause', onPause);
    on('ended', onPause);
    on('ratechange', refresh);
    if (typeof ResizeObserver === 'function') {
      resizeObs = new ResizeObserver(guard(() => refresh(), 'resize-observer'));
      resizeObs.observe(v);
    }
    if (replaced) {
      mediaSeq++;
      adTrack = null;
      alignProvisionalBase = null;
      clearAlignAnchor();
      lastNativeMs = null;
      posKnown = false;
      newGeneration('video-replaced');
    }
    if (!v.paused) startRaf();
    refresh();
  }

  function onEmptied() {
    if (!emptiedArmed) {
      diag('emptied-ignored', { gen: S.gen, mediaSeq });
      return;
    }
    emptiedArmed = false;
    stash = null;
    mediaSeq++;
    adTrack = null;
    alignProvisionalBase = null;
    clearAlignAnchor();
    lastNativeMs = null;
    posKnown = false;
    newGeneration('emptied');
  }

  function onLoadStart() {
    emptiedArmed = true;
  }

  function onTimeUpdate() {
    if (video && video.readyState >= 1 && !video.seeking) onPositionKnown('timeupdate');
    refresh();
  }

  function diagSeek(type) {
    const t = rawTimeMs();
    diag('seek', { gen: S.gen, type, tMs: Number.isFinite(t) ? Math.round(t) : null, prevMs: Number.isFinite(lastNativeMs) ? Math.round(lastNativeMs) : null, ad: adOn, state: alignStateNow() });
  }

  function onSeeking() {
    diagSeek('seeking');
    noteSeekForAlign('seeking');
    markNativeAnchor(true);
    resetAlignSamples();
    refresh();
  }

  function onSeeked() {
    diagSeek('seeked');
    noteSeekForAlign('seeked');
    markNativeAnchor(true);
    resetAlignSamples();
    onPositionKnown('seeked');
    abortFirstLines(S, 'seek');
    if (S.scheduler) {
      S.seeked = true;
      S.scheduler.seek(currentChunk());
    }
    refresh();
  }

  function onPlay() {
    markNativeAnchor();
    startRaf();
    refresh();
  }

  function onPlaying() {
    onPositionKnown('playing');
    onPlay();
  }

  function onPause() {
    stopRaf();
    refresh();
  }

  const rafTick = guard(() => {
    rafId = null;
    if (!video || video.paused || video.ended) return;
    renderNow();
    rafId = requestAnimationFrame(rafTick);
  }, 'raf');

  function startRaf() {
    if (rafId !== null) return;
    rafId = requestAnimationFrame(rafTick);
  }

  function stopRaf() {
    if (rafId === null) return;
    cancelAnimationFrame(rafId);
    rafId = null;
  }

  function mountHost(container) {
    const h = document.createElement('div');
    h.id = LAYER_ID;
    setImportant(h, { all: 'initial' });
    setImportant(h, {
      position: 'absolute', 'pointer-events': 'none', display: 'block', 'z-index': '2',
      left: '0px', top: '0px', width: '0px', height: '0px',
      margin: '0px', padding: '0px', border: '0px', overflow: 'visible', transform: 'none',
    });
    const shadow = h.attachShadow({ mode: 'open' });
    const style = document.createElement('style');
    style.textContent = LAYER_CSS;
    const root = document.createElement('div');
    root.className = 'root';
    const stack = document.createElement('div');
    stack.className = 'stack';
    const toasts = document.createElement('div');
    toasts.className = 'toasts';
    const status = document.createElement('div');
    status.className = 'status';
    root.appendChild(stack);
    root.appendChild(toasts);
    root.appendChild(status);
    shadow.appendChild(style);
    shadow.appendChild(root);
    container.appendChild(h);
    host = h;
    subDrag.attach(shadow);
    stackEl = stack;
    toastsEl = toasts;
    statusEl = status;
    statusText = null;
    stackShown = false;
    areaLogged = false;
    layout = null;
    S.lastRenderKey = null;
    diag('layer', { action: 'mount', inSurface: container !== player });
  }

  function unmountHost(reason) {
    if (host) subDrag.detach(reason);
    setHideStyle(false, reason);
    hideOffsetHint();
    const h = host;
    host = null;
    stackEl = null;
    toastsEl = null;
    statusEl = null;
    statusText = null;
    stackShown = false;
    layout = null;
    if (h) {
      try { h.remove(); } catch (_) { }
      diag('layer', { action: 'unmount', reason });
    }
  }

  function ensureHost() {
    if (!(playerOpen && player && !life.isDead())) {
      if (host) unmountHost('player-closed');
      return;
    }
    const container = document.querySelector(SEL_SURFACE) || player;
    if (host && host.isConnected && host.parentNode === container) return;
    if (host) unmountHost('reattach');
    mountHost(container);
  }

  function round1(n) {
    return Math.round(n * 10) / 10;
  }

  function updateLayout() {
    if (!host || !video || !player) { layout = null; liftNow = null; return; }
    const container = host.parentNode;
    const cb = container.getBoundingClientRect();
    const vb = video.getBoundingClientRect();
    const cBox = { left: cb.left + (container.clientLeft || 0), top: cb.top + (container.clientTop || 0) };
    const r = layerRect(vb, cBox, video.videoWidth, video.videoHeight);
    const controls = controlsShown();
    let handleTopY = null;
    if (controls) {
      const hd = player.querySelector(SEL_HANDLE);
      if (hd) {
        const hb = hd.getBoundingClientRect();
        if (hb.width > 0 || hb.height > 0) handleTopY = hb.top;
      }
    }
    const v = view || settingsView(null);
    const lay = {
      pictureH: r.height,
      bottomPercent: v.bottomPercent,
      controlsVisible: controls,
      pictureBottomY: cBox.top + r.top + r.height,
      handleTopY,
    };
    const bottom = stackBottomPx(lay);
    liftNow = controls ? controlsLiftPx(lay) : null;
    const next = {
      left: round1(r.left),
      top: round1(r.top),
      width: round1(r.width),
      height: round1(r.height),
      fontTr: subtitleFontPx(r.width, v.translation.fontPercent),
      fontSrc: subtitleFontPx(r.width, v.source.fontPercent),
      bottom: round1(bottom),
      controls,
    };
    const key = JSON.stringify(next);
    if (layout && layout.key === key) return;
    next.key = key;
    layout = next;
    setImportant(host, { left: `${next.left}px`, top: `${next.top}px`, width: `${next.width}px`, height: `${next.height}px` });
    stackEl.style.bottom = `${next.bottom}px`;
    diag('layer', {
      action: 'layout',
      rect: [next.left, next.top, next.width, next.height],
      fontPx: { translation: next.fontTr, source: next.fontSrc },
      bottomPx: next.bottom,
      controls,
    });
  }

  function markNativeAnchor(seek) {
    if (!video) return;
    const rawT = Number(video.currentTime) * 1000;
    if (Number.isFinite(rawT)) {
      S.nativeAnchorMs = rawT;
      S.nativeMiss = null;
      S.nativeStaleKey = seek && player ? nativeNodeKey(player.querySelector(SEL_NATIVE_TEXT)) : '';
    }
  }

  function nativeNodeKey(el) {
    if (!el) return '';
    let id = nativeNodeIds.get(el);
    if (id === undefined) {
      id = ++nativeNodeSeq;
      nativeNodeIds.set(el, id);
    }
    return `${id}|${shortHash(String(el.textContent || ''))}`;
  }

  function resetAlignSamples() {
    S.alignSamples = [];
    S.alignSkip = true;
    S.alignLastKey = player ? nativeNodeKey(player.querySelector(SEL_NATIVE_TEXT)) : '';
  }

  function clearAlignAnchor() {
    alignAnchor = null;
    alignAnchorProv = false;
  }

  // 片中廣告跳轉後的錨（plans/yakuru-prime-ad-anchor.md）：不可信期間，這句在整份字幕檔的位置都落在窗口內且一致 → 先暫定顯示；下一句一處都對不上目前偏移就推翻。
  function observeAnchor(cands, rawT, text) {
    const st = alignStateNow();
    if (st === 'provisional' && alignAnchorProv && alignAnchor) {
      const cur = alignAuto;
      let pick = null;
      for (const c of cands) if (pick === null || Math.abs(c.off - cur) < Math.abs(pick - cur)) pick = c.off;
      if (pick !== null && Math.abs(pick - cur) <= ALIGN_AGREE_MS) return false;
      const before = currentChunk();
      alignAuto = alignAnchor.base;
      alignState = 'untrusted';
      clearAlignAnchor();
      S.alignSamples = [];
      S.aligning = S.cues.length > 0 && !S.skipped;
      S.nativeMiss = null;
      S.nativeAnchorMs = rawT;
      diag('align', { gen: S.gen, autoMs: autoMs(), from: cur, why: 'anchor-rejected', source: 'sample', tMs: Math.round(rawT) });
      recheckChunk(before);
      return false;
    }
    if (st !== 'untrusted' || !alignAnchor) return false;
    const list = S.textLookup ? S.textLookup.get(normCaptionText(text)) : null;
    const off = adAnchorPick(cands, alignAnchor, Array.isArray(list) ? list.length : 0);
    if (off === null) return false;
    const before = currentChunk();
    const from = alignAuto;
    if (alignAnchor.prev !== 'provisional') {
      alignProvisionalBase = alignAnchor.base;
      alignProvisionalFrom = 'confirmed';
    }
    alignAuto = off;
    alignState = 'provisional';
    alignAnchorProv = true;
    S.alignSamples = [{ cands }];
    S.nativeMiss = null;
    S.nativeAnchorMs = rawT;
    diag('align', { gen: S.gen, autoMs: off, from, why: 'ad-anchor', source: 'sample', tMs: Math.round(rawT) });
    recheckChunk(before);
    return true;
  }

  function observeAlign(node, rawT) {
    const key = nativeNodeKey(node);
    const prev = S.alignLastKey;
    S.alignLastKey = key;
    if (prev === null || key === prev || key === '') return;
    const playing = !video.paused && !video.ended && !video.seeking && video.readyState >= 3;
    if (adOn || !playing) return;
    if (S.alignSkip) {
      S.alignSkip = false;
      return;
    }
    if (!S.textLookup) S.textLookup = buildTextLookup(S.index);
    let text = '';
    for (const n of player.querySelectorAll(SEL_NATIVE_TEXT)) text += String(n.textContent || '');
    const cands = alignCandidates(S.textLookup, S.index, text, rawT, autoMs());
    if (cands.length === 0) return;
    if (observeAnchor(cands, rawT, text)) return;
    const prevAuto = alignAutoSeq === mediaSeq ? alignAuto : null;
    const prevState = alignStateNow();
    const wasAligning = S.aligning;
    const r = alignStep({ samples: S.alignSamples, autoMs: prevAuto }, cands);
    S.alignSamples = r.samples;
    const before = r.changed ? currentChunk() : 0;
    if (r.confirmed) {
      if (alignAutoSeq !== mediaSeq) alignAuto = null;
      alignAutoSeq = mediaSeq;
      alignState = 'confirmed';
      alignProvisionalBase = null;
      clearAlignAnchor();
      if (S.aligning) {
        S.aligning = false;
        S.nativeMiss = null;
        S.nativeAnchorMs = rawT;
      }
    }
    if (!r.changed) {
      if (r.confirmed && (wasAligning || prevState === 'provisional' || prevState === 'untrusted')) {
        diag('align', { gen: S.gen, autoMs: autoMs(), from: prevAuto, why: 'verify', source: 'sample', samples: r.samples.length, tMs: Math.round(rawT) });
      }
      return;
    }
    alignAuto = r.autoMs;
    S.nativeMiss = null;
    S.nativeAnchorMs = rawT;
    diag('align', { gen: S.gen, autoMs: r.autoMs, from: prevAuto, why: r.why, source: 'sample', samples: r.samples.length, tMs: Math.round(rawT) });
    recheckChunk(before);
  }

  // 廣告（步驟 2、修訂 1；plans/imt-lite-subtitle-ad-offset.md）：只看真機確認的廣告倒數；消失即退出、清樣本、進「對齊中」。
  function updateAd() {
    const on = !!(player && playerOpen && player.querySelector(SEL_AD_TIMER));
    if (on === adOn) return;
    adOn = on;
    const rawT = rawTimeMs();
    resetAlignSamples();
    S.nativeMiss = null;
    if (on) {
      clearAlignAnchor();
      const st = alignStateNow();
      const baseAuto = st === 'untrusted' ? null : autoMs();
      adTrack = { startMs: rawT, seq: mediaSeq, seeked: !!(video && video.seeking), baseAuto, baseState: st, anchorMs: baseAuto === null ? null : Math.round(rawT - baseAuto) };
      diag('ad', { gen: S.gen, on, tMs: Math.round(rawT), baseAuto, baseState: st, anchorMs: adTrack.anchorMs });
      return;
    }
    const track = adTrack;
    adTrack = null;
    S.nativeAnchorMs = rawT;
    S.aligning = S.cues.length > 0 && !S.skipped;
    S.aligningUntil = rawT + ALIGN_PENDING_MS;
    const off = { gen: S.gen, on, tMs: Math.round(rawT) };
    if (!playerOpen || !track || track.seq !== mediaSeq) {
      diag('ad', { ...off, durMs: null, base: null, provisional: false, reason: playerOpen ? 'media-changed' : 'player-closed' });
      return;
    }
    const res = adProvisionalOffset({
      startMs: track.startMs, endMs: rawT, baseAuto: track.baseAuto, baseState: track.baseState,
      seeked: track.seeked || !!(video && video.seeking),
    });
    // 片中廣告期間跳轉過（有已確認／暫定的基準）：偏移窗口（plans/yakuru-prime-ad-anchor.md）
    const win = res.reason === 'seeked' && (res.base === 'confirmed' || res.base === 'provisional') ? adAnchorWindow(track.baseAuto, res.durMs) : null;
    diag('ad', { ...off, durMs: res.durMs, base: res.base, provisional: res.ok, reason: res.reason, anchorMs: track.anchorMs, winLoMs: win ? win.lo : null, winHiMs: win ? win.hi : null });
    if (res.ok) {
      const before = currentChunk();
      const from = alignAutoSeq === mediaSeq ? alignAuto : null;
      if (res.base !== 'provisional') {
        alignProvisionalBase = res.base === 'none' ? null : track.baseAuto;
        alignProvisionalFrom = res.base;
      }
      alignAuto = res.autoMs;
      alignAutoSeq = mediaSeq;
      alignState = 'provisional';
      diag('align', { gen: S.gen, autoMs: res.autoMs, from, why: 'ad-provisional', source: 'ad', base: res.base, durMs: res.durMs, tMs: Math.round(rawT) });
      recheckChunk(before);
      return;
    }
    if (res.base !== 'confirmed' && res.base !== 'provisional') return;
    alignAutoSeq = mediaSeq;
    alignState = 'untrusted';
    alignAnchor = win ? { ...win, prev: res.base } : null;
  }

  function noteSeekForAlign(type) {
    if (adOn) {
      if (adTrack) adTrack.seeked = true;
      return;
    }
    if (type === 'seeking') alignAnchor = null;
    if (alignStateNow() !== 'provisional') return;
    clearAlignAnchor();
    const from = alignAuto;
    if (alignProvisionalFrom === 'none') {
      alignAuto = null;
      alignState = 'none';
    } else {
      if (Number.isFinite(alignProvisionalBase)) alignAuto = alignProvisionalBase;
      alignState = 'untrusted';
      S.aligning = S.cues.length > 0 && !S.skipped;
      S.aligningUntil = rawTimeMs() + ALIGN_PENDING_MS;
    }
    diag('align', { gen: S.gen, autoMs: autoMs(), from, why: 'provisional-invalidated', source: 'seek', base: alignProvisionalFrom, tMs: Math.round(rawTimeMs()) });
    alignProvisionalBase = null;
  }

  function updateNative() {
    if (!player || !video || !S.index || !playerOpen) return;
    const rawT = Number(video.currentTime) * 1000;
    if (!Number.isFinite(rawT)) return;
    lastNativeMs = rawT;
    const node = player.querySelector(SEL_NATIVE_TEXT);
    const present = !!node;
    observeAlign(node, rawT);
    const ast = alignStateNow();
    if (S.aligning && ast !== 'untrusted' && rawT > S.aligningUntil) {
      S.aligning = false;
      S.nativeAnchorMs = rawT;
    }
    if (adOn || S.aligning || ast === 'untrusted') {
      S.nativeMiss = null;
      if (present && S.native !== 'on') {
        S.native = 'on';
        diag('native-captions', { gen: S.gen, state: 'on', tMs: Math.round(rawT), by: 'node' });
      }
      return;
    }
    if (S.nativeAnchorMs === null || rawT < S.nativeAnchorMs) S.nativeAnchorMs = rawT;
    const auto = autoMs();
    const t = rawT - auto;
    const staleNode = present && S.nativeStaleKey !== '' && nativeNodeKey(node) === S.nativeStaleKey;
    const playing = !video.paused && !video.ended && video.readyState >= 3;
    const active = activeCues(S.index, t);
    const miss = nativeMissingStep(S.nativeMiss, {
      nativePresent: present, tMs: t, active, anchorMs: S.nativeAnchorMs - auto,
      paused: !!video.paused && !video.ended, seeking: !!video.seeking, staleNode,
    });
    S.nativeMiss = miss;
    const next = nativeCaptionsNext(S.native, { nativePresent: present, playing, cueActiveMs: miss.activeMs, pausedOff: miss.pausedOff });
    if (next !== S.native) {
      S.native = next;
      diag('native-captions', { gen: S.gen, state: next, tMs: Math.round(rawT), by: present ? 'node' : (miss.pausedOff ? 'paused' : 'missing') });
    }
  }

  function setStackShown(show, reason) {
    if (!stackEl) { stackShown = false; return; }
    if (show === stackShown) return;
    stackShown = show;
    if (show) {
      stackEl.classList.add('on');
      logArea();
    } else {
      subDrag.abort('hidden');
      stackEl.classList.remove('on');
      stackEl.replaceChildren();
      S.lastRenderKey = null;
    }
    diag('layer', {
      action: show ? 'show' : 'hide',
      reason,
      rect: layout ? [layout.left, layout.top, layout.width, layout.height] : null,
      fontPx: layout ? { translation: layout.fontTr, source: layout.fontSrc } : null,
      bottomPx: layout ? layout.bottom : null,
      controls: layout ? layout.controls : null,
    });
  }

  // 拖曳可停留範圍的診斷（plans/imt-lite-live-caption-ux.md 包 6，D2 a）：每次掛上字幕層、字幕第一次顯示時記一筆容器、畫面、視窗的寬高與畫面在容器裡的左上。
  function logArea() {
    if (areaLogged || !layout || !host || !host.parentNode) return;
    areaLogged = true;
    const c = host.parentNode;
    const cb = c.getBoundingClientRect();
    const n = (v) => (Number.isFinite(v) && v > 0 ? Math.round(v) : null);
    const de = document.documentElement;
    diag('pos-area', { cw: n(c.clientWidth > 0 ? c.clientWidth : cb.width), ch: n(c.clientHeight > 0 ? c.clientHeight : cb.height),
      pw: n(layout.width), ph: n(layout.height), vw: n((de && de.clientWidth) || window.innerWidth), vh: n((de && de.clientHeight) || window.innerHeight),
      lx: Math.round(finiteOr(layout.left, 0)), ly: Math.round(finiteOr(layout.top, 0)) });
  }

  function setHideStyle(on, reason) {
    if (hideStyleEl && !hideStyleEl.isConnected) hideStyleEl = null;
    const want = !!on && !!host && host.isConnected && stackShown;
    if (want) {
      if (hideStyleEl) return;
      const el = document.createElement('style');
      el.id = HIDE_STYLE_ID;
      el.textContent = HIDE_CSS;
      (document.head || document.documentElement).appendChild(el);
      hideStyleEl = el;
      diag('hide-style', { action: 'insert', reason });
    } else if (hideStyleEl) {
      const el = hideStyleEl;
      hideStyleEl = null;
      el.remove();
      diag('hide-style', { action: 'remove', reason });
    }
  }

  function applyOverlay() {
    const d = overlayDecision({
      dead: life.isDead(),
      feature: feature().state,
      playerOpen,
      ad: adOn,
      hasCues: S.cues.length > 0,
      skipped: S.skipped,
      alignHold: alignStateNow() === 'untrusted',
      native: S.native,
      schedState: S.schedStatus ? S.schedStatus.state : 'idle',
      hasAnyTranslation: S.translations.size > 0,
      hostReady: !!(host && host.isConnected && layout && layout.width > 0 && layout.height > 0),
    });
    setStackShown(d.show, d.reason);
    setHideStyle(d.show, d.reason);
  }

  function renderNow() {
    if (!stackShown || !stackEl || !video || !S.index || !view || !layout) return;
    const tMs = mediaTimeMs();
    const active = activeCues(S.index, tMs);
    const key = renderKey(active, S.translations, `${renderEpoch}|${layout.fontTr}|${layout.fontSrc}`);
    if (key === S.lastRenderKey) return;
    S.lastRenderKey = key;
    const blocks = [];
    for (const c of active) {
      const lines = cueLines(c, S.translations.get(c.id), view, S.lang);
      if (!lines.length) continue;
      const box = document.createElement('div');
      box.className = 'cue';
      for (const ln of lines) {
        const isTr = ln.role === 'translation';
        const style = isTr ? view.translation : view.source;
        const lineEl = document.createElement('div');
        lineEl.className = 'line';
        if (ln.lang) lineEl.setAttribute('lang', ln.lang);
        lineEl.style.fontSize = `${isTr ? layout.fontTr : layout.fontSrc}px`;
        lineEl.style.fontFamily = fontFamilyFor(ln.lang);
        const span = document.createElement('span');
        span.textContent = ln.text;
        span.style.color = style.color;
        span.style.backgroundColor = bgColorOf(style.bgOpacity);
        lineEl.appendChild(span);
        box.appendChild(lineEl);
      }
      blocks.push(box);
    }
    stackEl.replaceChildren(...blocks);
    subDrag.apply('render');
    diag('render', {
      gen: S.gen,
      ids: active.map((c) => c.id),
      translated: active.map((c) => (typeof S.translations.get(c.id) === 'string' ? 1 : 0)),
      tMs: Math.round(tMs),
    });
  }

  function toastLang() {
    const lang = uiLang();
    return { lang, tag: langTagFor(lang) };
  }

  function makeToastEl(text, onClick) {
    const { tag } = toastLang();
    const el = document.createElement('div');
    el.className = 'toast';
    el.setAttribute('lang', tag);
    el.style.fontFamily = fontFamilyFor(tag);
    el.textContent = text;
    el.addEventListener('click', guard(onClick, 'toast-click'));
    return el;
  }

  function fadeLater(el, ms) {
    return setTimeout(guard(() => {
      el.classList.add('out');
      setTimeout(guard(() => el.remove(), 'toast-remove'), 450);
    }, 'toast-fade'), ms);
  }

  function showToast(key, params) {
    if (!toastsEl || !host || !host.isConnected) return false;
    const el = makeToastEl(t(key, toastLang().lang, params), () => el.remove());
    toastsEl.appendChild(el);
    fadeLater(el, TOAST_MS);
    diag('toast', { key, gen: S.gen });
    return true;
  }

  function showToastOnce(key, params) {
    if (S.toasts.has(key)) return false;
    if (!showToast(key, params)) return false;
    S.toasts.add(key);
    return true;
  }

  function showOffsetHint(key, cur) {
    if (!toastsEl || !host || !host.isConnected) return;
    const text = t(key, toastLang().lang, { cur });
    if (offsetEl && offsetEl.isConnected) offsetEl.textContent = text;
    else {
      offsetEl = makeToastEl(text, () => hideOffsetHint());
      toastsEl.appendChild(offsetEl);
    }
    diag('toast', { key, gen: S.gen });
    if (offsetTimer !== null) clearTimeout(offsetTimer);
    const el = offsetEl;
    offsetTimer = setTimeout(guard(() => {
      offsetTimer = null;
      if (offsetEl === el) offsetEl = null;
      el.classList.add('out');
      setTimeout(guard(() => el.remove(), 'toast-remove'), 450);
    }, 'offset-hint-fade'), OFFSET_HINT_MS);
  }

  function hideOffsetHint() {
    if (offsetTimer !== null) {
      clearTimeout(offsetTimer);
      offsetTimer = null;
    }
    if (offsetEl) {
      try { offsetEl.remove(); } catch (_) { }
      offsetEl = null;
    }
  }

  function flushIssueToast() {
    if (!host || feature().state === 'off') return;
    let key = settingsIssue;
    if (!key && S.schedStatus && S.schedStatus.state === 'stopped') key = toastKeyForStatus(S.schedStatus);
    if (key) showToastOnce(key);
  }

  function statusInput() {
    const st = S.schedStatus;
    const chunks = S.chunks.length;
    return {
      dead: life.isDead(),
      playerOpen,
      feature: feature().state,
      settingsIssue,
      ad: adOn,
      hasTrack: S.trackKey !== null || !!stash,
      unreadable: S.trackKey !== null && S.skipped && S.cues.length === 0,
      skippedLang: S.skipped && S.cues.length > 0,
      skipNoticeDone: S.skipNoticeDone,
      native: S.native,
      stopKey: st && st.state === 'stopped' ? toastKeyForStatus(st) : null,
      currentReady: chunks === 0 || S.doneChunks.has(currentChunk()),
      schedState: st ? st.state : (S.scheduler ? 'idle' : 'none'),
      done: st ? st.done : 0,
      total: st ? st.total : chunks,
      seeked: S.seeked,
      engineHint: S.engineHintDone ? '' : S.engineHint,
      aligning: S.aligning && alignStateNow() === 'untrusted',
    };
  }

  function updateStatus() {
    if (!statusEl) return;
    const d = statusLabel(statusInput());
    const key = d ? d.key : null;
    if (key === 'alreadyTarget' && !S.skipNoticeTimer) {
      S.skipNoticeTimer = true;
      const sess = S;
      setTimeout(guard(() => {
        if (S !== sess) return;
        sess.skipNoticeDone = true;
        refresh();
      }, 'skip-notice'), SKIP_NOTICE_MS);
    }
    if (key === 'engHintSubs' && !S.engineHintTimer) {
      S.engineHintTimer = true;
      const sess = S;
      diag('engine-hint', { gen: S.gen, engine: S.engineHint });
      setTimeout(guard(() => {
        if (S !== sess) return;
        sess.engineHintDone = true;
        refresh();
      }, 'engine-hint'), ENGINE_HINT_MS);
    }
    const { lang, tag } = toastLang();
    let params = d && d.params;
    if (key === 'alreadyTarget') params = { lang: t(langNameKey(view ? view.targetLang : ''), lang) };
    if (key === 'engHintSubs') params = { engine: engineLabel(S.engineHint, lang) };
    const text = d ? t(key, lang, params) : '';
    if (key !== statusKey) {
      statusKey = key;
      diag('status', { gen: S.gen, key });
    }
    if (text === statusText) return;
    statusText = text;
    if (text) {
      statusEl.textContent = text;
      statusEl.setAttribute('lang', tag);
      statusEl.style.fontFamily = fontFamilyFor(tag);
      statusEl.classList.add('on');
    } else {
      statusEl.classList.remove('on');
      statusEl.textContent = '';
    }
  }

  function refresh() {
    if (life.isDead()) return;
    reportControls();
    ensureHost();
    updateLayout();
    updateAd();
    updateNative();
    applyOverlay();
    renderNow();
    updateStatus();
    flushIssueToast();
    subDrag.apply('refresh');
  }

  const toggle = guard(() => {
    userEnabled = !userEnabled;
    diag('menu-toggle', { enabled: userEnabled });
    if (userEnabled) {
      ensureTranslating(true);
      showToast('toggledOn');
    } else {
      stopTranslating('user-off');
      showToast('toggledOff');
    }
    refresh();
  }, 'menu-toggle');

  const notify = guard((key) => { showToast(key); }, 'menu-notify');

  const credentialChanged = guard(() => {
    if (!view) {
      loadSettings('passcode');
      return;
    }
    const st = S.scheduler ? S.scheduler.getState() : null;
    if (st && st.state === 'stopped' && st.stopReason === 'auth') ensureTranslating(true);
    refresh();
  }, 'menu-passcode');

  function showErrorNotice() {
    try {
      if (!player || !player.isConnected || !playerOpen) return;
      const parent = document.querySelector(SEL_SURFACE) || player;
      const tag = langTagFor(uiLang());
      const el = document.createElement('div');
      el.id = ERROR_NOTICE_ID;
      el.setAttribute('lang', tag);
      setImportant(el, { all: 'initial' });
      setImportant(el, {
        position: 'absolute', top: '6%', left: '50%', transform: 'translateX(-50%)', 'z-index': '3',
        display: 'block', 'pointer-events': 'none', 'max-width': '80%', 'box-sizing': 'border-box',
        padding: '6px 14px', 'border-radius': '6px', background: 'rgba(20, 20, 20, 0.85)', color: '#ffffff',
        'font-family': fontFamilyFor(tag), 'font-size': '15px', 'line-height': '1.4', 'text-align': 'center',
      });
      el.textContent = t('scriptError', uiLang());
      parent.appendChild(el);
      diag('toast', { key: 'scriptError', gen: S.gen });
      setTimeout(() => {
        try { el.remove(); } catch (_) { }
      }, ERROR_NOTICE_MS);
    } catch (_) { }
  }

  function onTeardown(reason) {
    diag('teardown', { reason, gen: S.gen });
    if (reason === 'error') showErrorNotice();
    const steps = [
      () => {
        const el = hideStyleEl;
        hideStyleEl = null;
        if (el) el.remove();
        const stray = document.getElementById(HIDE_STYLE_ID);
        if (stray) stray.remove();
        if (el) diag('hide-style', { action: 'remove', reason: 'teardown' });
      },
      () => { if (S.scheduler) S.scheduler.stop(); },
      () => abortFirstLines(S, 'teardown'),
      () => transport.reset(),
      () => abortGlossary(S),
      () => clearHealthPoll(),
      () => clearAuthWatch(),
      () => clearPosWait(),
      () => clearSettingsTimer(),
      () => { if (docScanTimer !== null) clearTimeout(docScanTimer); docScanTimer = null; },
      () => stopRaf(),
      () => { if (frameCheckId !== null) cancelAnimationFrame(frameCheckId); frameCheckId = null; },
      () => hideOffsetHint(),
      () => detachVideoListeners(),
      () => {
        for (const [target, type, fn, opts] of pageListeners) target.removeEventListener(type, fn, opts);
        pageListeners.length = 0;
      },
      () => { if (playerClassObs) playerClassObs.disconnect(); playerClassObs = null; },
      () => { if (playerTreeObs) playerTreeObs.disconnect(); playerTreeObs = null; },
      () => { if (docObs) docObs.disconnect(); docObs = null; },
      () => subDrag.dispose(),
      () => {
        if (host) subDrag.detach('teardown');
        const h = host;
        host = null;
        stackEl = null;
        toastsEl = null;
        statusEl = null;
        stackShown = false;
        if (h) {
          h.remove();
          diag('layer', { action: 'unmount', reason: 'teardown' });
        }
      },
      () => { if (reportedOpen) reportPlayerOpen(false); },
    ];
    for (const step of steps) {
      try { step(); } catch (e) { diag('error', { where: 'teardown', message: errMsg(e) }); }
    }
    stash = null;
    callHost(loaderHost, 'onRuntimeTeardown', reason);
  }

  // 字幕可拖曳（plans/imt-lite-subtitle-drag.md 包 3）：open shadow 從外面看得到裡面，路徑要有宿主＋.cue（提示可以點，按在提示上不算）。
  const subDrag = createSubDrag({
    win: window, doc: document, kind: 'pv', hostname: location.hostname,
    host: () => host,
    stack: () => stackEl,
    shown: () => stackShown,
    isGrip: (path, h) => path.includes(h) && path.some((n) => !!n && !!n.classList && n.classList.contains('cue')),
    frame: () => {
      const c = host && host.parentNode;
      if (!layout || !c) return null;
      const cb = c.getBoundingClientRect();
      const cw = c.clientWidth > 0 ? c.clientWidth : finiteOr(cb.width, 0);
      const ch = c.clientHeight > 0 ? c.clientHeight : finiteOr(cb.height, 0);
      return { W: layout.width, H: layout.height, area: { left: -layout.left, top: -layout.top, right: cw - layout.left, bottom: ch - layout.top } };
    },
    home: (f) => ({ cx: f.W / 2, bottom: layout ? layout.bottom : 0 }),
    minBottom: undefined,
    lift: () => liftNow,
    css: (el, k, v) => { el.style[k.replace(/-([a-z])/g, (_, ch) => ch.toUpperCase())] = v; },
    restore: (s) => { s.style.bottom = layout ? `${layout.bottom}px` : ''; },
    load: () => safeGet(SUB_POS_STORE_KEY, ''),
    save: (raw) => GM_setValue(SUB_POS_STORE_KEY, raw),
    firstCue: () => (stackEl ? stackEl.querySelector('.cue') : null),
    report: (action, d) => diag('layer', { action: `pos-${action}`, ...d }),
  });

  function listen(target, type, fn, opts) {
    const g = guard(fn, `page-${type}`);
    target.addEventListener(type, g, opts);
    pageListeners.push([target, type, g, opts]);
  }

  guard(() => {
    listen(window, 'resize', refresh);
    listen(document, 'fullscreenchange', refresh);
    listen(document, 'DOMContentLoaded', scanDom);
    listen(document, 'keydown', onKeyDown, true);
    listen(document, 'keypress', onOffsetKeyTail, true);
    listen(document, 'keyup', onOffsetKeyTail, true);
    listen(window, 'blur', onKeyBlur);
    docObs = new MutationObserver(guard(scheduleScan, 'dom-observer'));
    docObs.observe(document, { childList: true, subtree: true });
    if (document.readyState !== 'loading') scanDom();
    scheduleScan();
    loadSettings('start');
    watchSettings(guard(onSaved, 'settings-saved'));
  }, 'init')();

  const started = (fetchHooked || hookError === 'fetch-missing') && !life.isDead();
  return { toggle, notify, credentialChanged, isDead: () => life.isDead(), started };
}

// 直播字幕（Twitch／YouTube 直播頁手動開啟 → 播放器音訊送本機辨識翻譯 → 字幕疊在播放器上；plans/imt-lite-m8-twitch.md 第 4 批、
// 修訂 10–14；plans/imt-lite-m8-youtube.md）

const LIVE_HOST_ID = 'yakuru-live';
// 預設位置：字幕區塊底邊在字幕層高度的 12%，但至少離底 LIVE_SAFE_BOTTOM_PX（plans/imt-lite-subtitle-drag.md D1 a）。字幕層高約 467px 以上時 12% 已高於下限，位置和以前一樣。
// 字幕層掛在哪（plans/imt-lite-live-caption-ux.md 設計 A）：note＝沒有影片、只顯示提示（body、fixed 蓋滿）；page＝有影片、不是全螢幕；player＝全螢幕。
const LIVE_STACK_BOTTOM_PCT = 12;
const LIVE_STACK_BOTTOM = `max(${LIVE_STACK_BOTTOM_PCT}%, ${LIVE_SAFE_BOTTOM_PX}px)`;
const LIVE_PLAYER_SEL = '[data-a-target="video-player"]';
const LIVE_BADGE_SEL = '.tw-channel-status-text-indicator,[data-a-target="player-overlay-live-indicator"]';
const LIVE_TAG_SEL = '#live-channel-stream-information a[href^="/directory/all/tags/"]';
const YT_PLAYER_SEL = '#movie_player';
const YT_VIDEO_SEL = 'video.html5-main-video';
const YT_BADGE_SEL = '.ytp-live-badge';
const YT_AD_CLASS = 'ad-showing';
const YT_PAGE_SEL = 'ytd-watch-flexy[video-id]';
const YT_NAV_EVENT = 'yt-navigate-finish';
const VOD_EVENTS = Object.freeze(['pause', 'ended', 'emptied', 'seeking', 'seeked', 'playing', 'ratechange', 'timeupdate']);

function startLive(diag, loaderHost) {
  const yt = location.hostname === 'www.youtube.com';
  const tw = !yt && /(?:^|\.)twitch\.tv$/.test(location.hostname);
  // 其他網站（plans/yakuru-asr-any-site.md）：通用介面、晚啟動。Prime Video 有自己的字幕翻譯、而且影片有版權保護讀不到聲音。
  const gen = !yt && !tw;
  if (gen && (isPrimeVideoPage(location.href) || isSettingsPage(location.href) || window.top !== window.self)) return null;
  const sendXhr = makeParallelXhr(GM_xmlhttpRequest);
  const noProto = () => Object.create(null);
  const win = window;
  const doc = document;
  const stored = (k, d) => { try { return GM_getValue(k, d); } catch (_) { return d; } };
  const mk = (tag, cls, parent) => { const e = doc.createElement(tag); if (cls) e.className = cls; return parent ? parent.appendChild(e) : e; };
  let view = liveCacheView(stored(SETTINGS_CACHE_KEY, ''));
  let ownMark = '';
  let dead = false;
  let on = false;
  let run = null;
  let autos = 0;
  let note = '';
  let hostEl = null;
  let stackEl = null;
  let toastEl = null;
  let noteTimer = null;
  // 引擎提示（plans/yakuru-engine-hint.md）：左上角另一個標籤，和上方正中每輪被重寫的提示格分開。
  let statusEl = null;
  let engArmed = false;
  let engTimer = null;
  let engTok = 0;
  let resume = null;
  let fitObs = null;
  let hostMode = '';
  let loggedMode = '';
  let frameLogged = false;
  let clipArea = null;
  let hostVideo = null;
  let trackOn = false;
  let placeQueued = false;
  let adTimer = null;
  let subDrag = null;
  let held = '';
  const tagLangs = noProto();
  // 一般影片（YouTube、Twitch 錄影／精華片段；plans/imt-lite-vod-speech.md、plans/yakuru-twitch-vod.md）：字幕庫在控制器層（不跟 run 一起丟；關掉再開、會話重開都沿用），換片、換目標語言才丟
  let vodStore = null;
  let segNo = 0;
  let fastNoted = '';

  function readLangs(x) {
    const tags = [];
    for (const a of doc.querySelectorAll(LIVE_TAG_SEL)) {
      tags.push(a.textContent);
      try { tags.push(decodeURIComponent(a.getAttribute('href').split('/').pop())); } catch (_) { }
    }
    const l = liveLangsOf(tags);
    if (l.length) tagLangs[x.id] = l;
    x.langs = tagLangs[x.id] || [];
    if (x.langs.length) diag('live-langs', { langs: x.langs });
  }

  const shown = (el) => !!el && (typeof el.checkVisibility !== 'function' || el.checkVisibility());
  const ytPlayer = () => doc.querySelector(YT_PLAYER_SEL);
  const ytVid = () => {
    const p = ytPlayer();
    try { const v = p && typeof p.getVideoData === 'function' ? (p.getVideoData() || {}).video_id : ''; return /^[\w-]{11}$/.test(v) ? v : ''; } catch (_) { return ''; }
  };
  let armed = false;
  let genPin = null;
  const genPlaying = (v) => !!v && !v.paused && !v.ended;
  const genShown = (v) => {
    if (typeof v.checkVisibility !== 'function') return true;
    try { return v.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }); } catch (_) { return v.checkVisibility(); }
  };
  const genTags = new WeakMap();
  const genLoads = new WeakMap();
  const genDurs = new WeakMap();
  let genTagN = 0;
  const genDurJump = (from, to) => Number.isFinite(from) && (!Number.isFinite(to) || Math.abs(to - from) >= LIVE_GEN_DUR_JUMP_S);
  const genLoaded = (e) => {
    const v = e && e.target;
    if (!v || v.tagName !== 'VIDEO') return;
    const d = v.duration;
    if (e.type === 'durationchange') {
      const from = genDurs.get(v);
      if (Number.isFinite(from) && !genDurJump(from, d)) return;
      if (!Number.isFinite(from)) { genDurs.set(v, d); return; }
    }
    genDurs.set(v, d);
    genLoads.set(v, (genLoads.get(v) || 0) + 1);
  };
  const genStoreKey = (x) => {
    if (!genTags.has(x.video)) genTags.set(x.video, ++genTagN);
    if (!genDurs.has(x.video)) genDurs.set(x.video, x.video.duration);
    return `${x.id}\n${genTags.get(x.video)}.${genLoads.get(x.video) || 0}`;
  };
  function genPick() {
    let best = null;
    let rank = null;
    for (const v of doc.querySelectorAll('video')) {
      if (!genShown(v)) continue;
      const r = v.getBoundingClientRect();
      const area = finiteOr(r.width, 0) * finiteOr(r.height, 0);
      if (!(area >= LIVE_GEN_MIN_AREA)) continue;
      const seen = Math.max(0, Math.min(r.right, viewW()) - Math.max(r.left, 0)) * Math.max(0, Math.min(r.bottom, viewH()) - Math.max(r.top, 0));
      const k = [genPlaying(v) ? 1 : 0, finiteOr(seen, 0), area];
      if (!rank || k[0] > rank[0] || (k[0] === rank[0] && (k[1] > rank[1] || (k[1] === rank[1] && k[2] > rank[2])))) { best = v; rank = k; }
    }
    return best;
  }
  const genProto = (v) => { const m = /^([a-z][a-z0-9+.-]*):/i.exec(v ? String(v.currentSrc || v.src || '') : ''); return m ? m[1].toLowerCase() : 'none'; };
  const genNoAudioKey = (e) => {
    const n = e && e.name;
    return n === 'NotSupportedError' ? 'liveDrm' : n === 'SecurityError' ? 'liveCrossOrigin' : 'liveNoAudio';
  };
  const site = yt ? {
    sel: YT_PLAYER_SEL,
    id(bound) {
      const pg = doc.querySelector(YT_PAGE_SEL);
      return youtubeIdOf(youtubeRouteOf(location.href), ytVid(), pg && pg.getAttribute('video-id'), site.ad(), bound);
    },
    ad: () => { const p = ytPlayer(); return !!p && p.classList.contains(YT_AD_CLASS); },
    hold(id) {
      const r = youtubeRouteOf(location.href);
      const v = ytVid();
      return site.ad() || (!!r && !!r.id && !!v && v !== id);
    },
    probe() {
      const p = ytPlayer();
      const video = p ? p.querySelector(YT_VIDEO_SEL) : null;
      const f = { badge: shown(p && p.querySelector(YT_BADGE_SEL)), ready: !!video && video.readyState >= 2, ended: !!video && video.ended,
        duration: video ? video.duration : NaN, ad: site.ad(), gvd: !!p && typeof p.getVideoData === 'function' };
      f.vod = !!video && f.ready && !f.badge && !f.ad && Number.isFinite(f.duration) && f.duration > 0;
      return { video, f, live: !!video && f.badge && !f.ended, vod: f.vod };
    },
    still(p, x) {
      if (p.f.badge || p.f.ad) { clearTimeout(x.gone); x.gone = null; }
      else if (!x.gone) {
        x.gone = setTimeout(g(() => {
          x.gone = null;
          if (run !== x) return;
          if (site.hold(x.id)) adWait(x);
          else if (!site.probe().f.badge) off('ended', 'liveNotLive');
        }, 'live-gone'), 3000);
      }
      return !p.f.ended;
    },
    can: () => { if (!youtubeRouteOf(location.href)) return false; if (on || run) return true; const f = site.probe().f; return f.badge || f.ad || f.vod; },
    vodPage: () => false,
    noKey: () => 'vodNoPlayer',
  } : tw ? {
    sel: LIVE_PLAYER_SEL,
    id: () => { const r = twitchRouteOf(location.href); return r ? r.id : ''; },
    ad: () => false,
    hold: () => false,
    // 頻道頁：直播＝twitchIsLive（媒體 readyState ≥ 1）。錄影／精華片段頁（plans/yakuru-twitch-vod.md 包 2）：一般影片＝有主 video、已就緒、duration 是有限正數。
    probe() {
      const p = doc.querySelector(LIVE_PLAYER_SEL);
      const video = p ? p.querySelector('video') : null;
      const vodPage = site.vodPage();
      const f = { badge: !!doc.querySelector(LIVE_BADGE_SEL), ready: !!video && video.readyState >= (vodPage ? 2 : 1), ended: !!video && video.ended,
        duration: video ? video.duration : NaN, vodPage };
      f.vod = vodPage && !!video && f.ready && Number.isFinite(f.duration) && f.duration > 0;
      return { video, f, live: !vodPage && !!video && twitchIsLive(f), vod: f.vod };
    },
    still: (p) => twitchIsLive({ ...p.f, badge: true }),
    can: () => !!twitchRouteOf(location.href),
    vodPage: () => { const r = twitchRouteOf(location.href); return !!r && r.kind !== 'channel'; },
    noKey: () => (site.vodPage() ? 'vodNoPlayer' : 'liveNotLive'),
    tags: true,
  } : {
    sel: '',
    id() { return site.probe().video ? location.href : ''; },
    ad: () => false,
    hold: () => false,
    probe() {
      const video = genPin && genPin.isConnected ? genPin : genPick();
      const d = video ? video.duration : NaN;
      const f = { badge: false, ready: !!video && video.readyState >= 2 && d === d, ended: !!video && video.ended, duration: d, ad: false, playing: genPlaying(video) };
      f.vod = !!video && f.ready && Number.isFinite(d) && d > 0;
      return { video, f, live: !!video && f.ready && d === Infinity && !f.ended, vod: f.vod };
    },
    still: (p) => !p.f.ended,
    can: () => armed,
    vodPage: () => false,
    noKey: () => 'vodNoPlayer',
  };

  function g(fn, label) {
    return function guarded(...args) {
      if (dead) return undefined;
      try {
        return fn.apply(this, args);
      } catch (e) {
        diag('live-error', { where: label, message: errMsg(e) });
        try { off('error'); } catch (_) { }
        dead = true;
        return undefined;
      }
    };
  }

  function req(path, body, cb) {
    let fin = false;
    const done = g((r) => { if (!fin) { fin = true; cb(r); } }, 'live-request');
    const origin = pairedOrigin();
    if (!isAllowedServerOrigin(origin)) return done({ status: 0, failure: 'network' });
    const o = noProto();
    o.headers = noProto();
    o.headers['X-Token'] = readCredential();
    o.method = body ? 'POST' : 'GET';
    if (body) { o.headers['Content-Type'] = 'application/json'; o.data = JSON.stringify(body); }
    o.url = origin + path;
    o.timeout = 10000;
    o.anonymous = true;
    o.onload = (r) => done({ status: r && r.status, json: parseJsonSafe(r && r.responseText) });
    o.onerror = () => done({ status: 0, failure: 'network' });
    o.ontimeout = () => done({ status: 0, failure: 'timeout' });
    o.onabort = () => done({ status: 0, failure: 'abort' });
    try { return sendXhr(o); } catch (_) { return done({ status: 0, failure: 'network' }); }
  }

  const genFull = (video) => {
    const fs = doc.fullscreenElement;
    if (!fs || fs === video) return null;
    for (let n = video.parentNode; n; n = n.parentNode) if (n === fs) return fs;
    return null;
  };
  const modeOf = (video) => (!video ? 'note' : ((gen ? genFull(video) : doc.fullscreenElement) ? 'player' : 'page'));
  const playerOf = (video) => (gen ? genFull(video) || video.parentNode : video.closest(site.sel) || video.parentNode);
  const viewW = () => finiteOr(doc.documentElement.clientWidth, 0) || finiteOr(win.innerWidth, 0);
  const viewH = () => finiteOr(doc.documentElement.clientHeight, 0) || finiteOr(win.innerHeight, 0);
  function mount(video) {
    clearTimeout(noteTimer);
    const want = modeOf(video);
    if (hostEl && (hostMode === 'note') !== (want === 'note')) unmount();
    const box = want === 'note' ? doc.body : want === 'page' ? doc.documentElement : playerOf(video);
    if (!hostEl) {
      const h = doc.createElement('div');
      h.id = LIVE_HOST_ID;
      setImportant(h, { all: 'initial' });
      setImportant(h, { position: 'absolute', inset: '0', display: 'block', overflow: 'visible', 'pointer-events': 'none', 'z-index': '2147483640' });
      const root = h.attachShadow({ mode: 'closed' });
      mk('style', '', root).textContent = `${LAYER_CSS}\n.off{display:none !important;}.toast{pointer-events:none;cursor:auto;}\n${LIVE_INTERIM_CSS}`;
      const wrap = mk('div', 'root', root);
      statusEl = mk('div', 'status', wrap);
      toastEl = mk('div', 'toast off', mk('div', 'toasts', wrap));
      stackEl = mk('div', 'stack', wrap);
      stackEl.style.setProperty('bottom', LIVE_STACK_BOTTOM);
      hostEl = h;
      frameLogged = false;
      subDrag.attach(root);
    }
    if (hostMode && hostMode !== want) { subDrag.abort('mode'); frameLogged = false; }
    hostMode = want;
    if (want !== loggedMode) { loggedMode = want; diag('live-subpos', { action: 'mode', to: want }); }
    if (box && hostEl.parentNode !== box) box.appendChild(hostEl);
    if (fitObs) fitObs.disconnect();
    fitObs = null;
    hostVideo = video;
    track(want === 'page');
    if (!video) { setImportant(hostEl, { position: 'fixed', inset: '0', visibility: 'visible' }); return; }
    setImportant(hostEl, { position: want === 'page' ? 'fixed' : 'absolute' });
    if (typeof ResizeObserver === 'function') {
      fitObs = new ResizeObserver(g(() => place(video), 'live-fit'));
      for (const n of [video, ...clipsOf(video).map((c) => c.el)]) fitObs.observe(n);
    }
    place(video);
  }

  const onTrack = g(() => {
    if (placeQueued) return;
    placeQueued = true;
    requestAnimationFrame(g(() => { placeQueued = false; if (hostEl && hostMode === 'page' && hostVideo) place(hostVideo); }, 'live-track'));
  }, 'live-track');
  function track(want) {
    if (want === trackOn) return;
    trackOn = want;
    const fn = want ? 'addEventListener' : 'removeEventListener';
    win[fn]('resize', onTrack);
    doc[fn]('scroll', onTrack, { capture: true, passive: true });
  }

  function clipsOf(el) {
    const out = [];
    const I = Infinity;
    for (let n = el.parentNode; n && n.nodeType === 1 && n !== doc.body && n !== doc.documentElement; n = n.parentNode) {
      const cs = getComputedStyle(n);
      const x = /^(hid|cl|au|sc)/.test(cs.overflowX);
      const y = /^(hid|cl|au|sc)/.test(cs.overflowY);
      if (x || y) {
        const r = n.getBoundingClientRect();
        out.push({ el: n, scroll: /^(au|sc)/.test(cs.overflowX) || /^(au|sc)/.test(cs.overflowY), left: x ? r.left : -I, right: x ? r.right : I, top: y ? r.top : -I, bottom: y ? r.bottom : I });
      }
      if (n === doc.fullscreenElement) break;
    }
    return out;
  }
  const anchorClips = (clips) => { const i = clips.findIndex((c) => c.scroll); return i < 0 ? clips : clips.slice(0, i); };

  function playerRect() {
    const v = hostVideo;
    if (!v || !v.isConnected) return null;
    const p = playerOf(v);
    return p && p.nodeType === 1 ? liveClipRect(p.getBoundingClientRect(), anchorClips(clipsOf(p))) : null;
  }

  function place(video) {
    const h = hostEl;
    if (!h || hostMode === 'note') return;
    const hide = () => setImportant(h, { visibility: 'hidden' });
    if (!video.isConnected) { hide(); return; }
    const vr = video.getBoundingClientRect();
    const all = clipsOf(video);
    const c = liveClipRect(vr, anchorClips(all));
    const px = (v) => `${Math.round(v)}px`;
    if (hostMode === 'page') {
      const seen = c && liveClipRect(vr, all);
      if (!c || !seen || liveVisibleRatio(seen, c, viewW(), viewH()) < LIVE_MIN_VISIBLE_RATIO) { hide(); return; }
      setImportant(h, { visibility: 'visible', inset: 'auto', top: px(c.top), left: px(c.left), width: px(c.right - c.left), height: px(c.bottom - c.top) });
      const outer = all.slice(anchorClips(all).length);
      const r = outer.length ? liveClipRect({ left: 0, top: 0, right: viewW(), bottom: viewH() }, outer) : null;
      clipArea = r;
      if (r) {
        const x = (v) => px(v - Math.round(c.left));
        const y = (v) => px(v - Math.round(c.top));
        setImportant(h, { 'clip-path': `polygon(${x(r.left)} ${y(r.top)}, ${x(r.right)} ${y(r.top)}, ${x(r.right)} ${y(r.bottom)}, ${x(r.left)} ${y(r.bottom)})` });
      } else h.style.removeProperty('clip-path');
    } else {
      clipArea = null;
      h.style.removeProperty('clip-path');
      const op = h.offsetParent || h.parentNode;
      if (!op) return;
      const b = op.getBoundingClientRect();
      const t = b.top + (op.clientTop || 0);
      const l = b.left + (op.clientLeft || 0);
      setImportant(h, c ? { visibility: 'visible', inset: 'auto', top: px(c.top - t), left: px(c.left - l), width: px(c.right - c.left), height: px(c.bottom - c.top) }
        : { visibility: 'visible', inset: '0', width: 'auto', height: 'auto' });
    }
    if (!frameLogged && c) {
      frameLogged = true;
      const p = playerRect();
      diag('live-subpos', { action: 'frame', fw: Math.round(c.right - c.left), fh: Math.round(c.bottom - c.top),
        pw: p ? Math.round(p.right - p.left) : null, ph: p ? Math.round(p.bottom - p.top) : null });
    }
    subDrag.apply('place');
  }

  function unmount() {
    clearTimeout(noteTimer);
    if (fitObs) fitObs.disconnect();
    fitObs = null;
    track(false);
    hostVideo = null;
    hostMode = '';
    clipArea = null;
    if (hostEl) subDrag.detach('unmount');
    if (hostEl) hostEl.remove();
    hideEngineHint();
    hostEl = stackEl = toastEl = statusEl = null;
  }

  function hideEngineHint() {
    engTok += 1;
    clearTimeout(engTimer);
    engTimer = null;
    if (statusEl) { statusEl.classList.remove('on'); statusEl.textContent = ''; }
  }

  function showEngineHint(x, engine) {
    if (!statusEl) return;
    hideEngineHint();
    engArmed = false;
    const lang = pickUiLang(view.uiLang || stored('uiLang', ''), navigatorLang());
    const tag = langTagFor(lang);
    statusEl.setAttribute('lang', tag);
    statusEl.style.setProperty('font-family', fontFamilyFor(tag));
    statusEl.textContent = t(x.mode === 'vod' ? 'engHintVod' : 'engHintLive', lang, { engine: engineLabel(engine, lang) });
    statusEl.classList.add('on');
    diag('live-engine-hint', { engine, mode: x.mode });
    const tok = engTok;
    engTimer = setTimeout(g(() => { if (tok === engTok) hideEngineHint(); }, 'live-engine-hint'), ENGINE_HINT_MS);
  }

  const onFullscreen = g(() => { if (hostEl && hostMode !== 'note' && hostVideo) mount(hostVideo); }, 'live-fullscreen');

  function toast(key) {
    if (!toastEl) return;
    const lang = pickUiLang(view.uiLang || stored('uiLang', ''), navigatorLang());
    const tag = langTagFor(lang);
    toastEl.setAttribute('lang', tag);
    toastEl.style.setProperty('font-family', fontFamilyFor(tag));
    toastEl.textContent = key ? t(key, lang) : '';
    toastEl.className = key ? 'toast' : 'toast off';
  }

  function render(x) {
    if (!hostEl || !hostEl.isConnected || hostVideo !== x.video || hostMode !== modeOf(x.video)) mount(x.video);
    else place(x.video);
    const w = finiteOr(hostEl.getBoundingClientRect().width, 0);
    const tr = isObj(view.translation) ? view.translation : DEFAULT_TRANSLATION_STYLE;
    const so = isObj(view.source) ? view.source : DEFAULT_SOURCE_STYLE;
    const line = (cue, text, tag, pct, st) => {
      const d = mk('div', 'line', cue);
      if (tag) d.setAttribute('lang', tag);
      const s = mk('span', '', d);
      s.textContent = text;
      for (const [k, v] of [['font-size', `${Math.max(14, subtitleFontPx(w, pct))}px`], ['font-family', fontFamilyFor(tag)], ['color', st.color], ['background', bgColorOf(st.bgOpacity)]]) s.style.setProperty(k, v);
    };
    stackEl.textContent = '';
    const adOn = vodKeeps(x) && site.hold(x.id);
    if (adOn) subDrag.abort('ad');
    const lines = adOn ? [] : x.view === 'align' ? vodAlignLines(x) : x.lines;
    for (const l of lines) {
      const cue = mk('div', 'cue', stackEl);
      if (view.displayMode !== 'translation' && l.src) line(cue, l.src, langTagFor(l.lang), so.fontPercent, so);
      line(cue, l.dst, langTagFor(view.targetLang), tr.fontPercent, tr);
    }
    const it = !adOn && vodInterimOk(x) ? x.ist && x.ist.it : null;
    if (it) {
      const cue = mk('div', 'cue interim', stackEl);
      const ipct = (tr.fontPercent * LIVE_INTERIM_FONT_PCT) / 100;
      const px = Math.max(14, subtitleFontPx(w, ipct));
      line(cue, liveTailFit(it.dst || it.src, (w * 0.92) / px - 1), langTagFor(it.dst ? view.targetLang : it.lang), ipct, it.dst ? tr : so);
    }
    stackEl.className = lines.length || it ? 'stack on' : 'stack';
    subDrag.apply('render');
    if (engArmed && run === x && !x.fb && !adOn && vodKeeps(x) && x.view === 'align') {
      const shown = lines.find((l) => l.eng);
      if (shown) showEngineHint(x, shown.eng);
    }
  }

  function start(trigger, sc, bound) {
    const id = site.id(bound);
    diag('live-toggle', { to: 'on', trigger });
    if (!id) return off('note', trigger === 'key' && sc !== liveCacheView(stored(SETTINGS_CACHE_KEY, '')).shortcut ? '' : site.noKey());
    if (!pairedOrigin() || readCredential() === '') return off('note', 'notPaired');
    on = true;
    hideEngineHint();
    if (!bound) engArmed = true;
    const x = { id, sid: '', seq: 0, cursor: 0, queue: [], lines: [], next: 'poll', busy: null, timer: null, state: '', cfails: 0, pfails: 0, restarts: 0, drops: 0, ls: [], langs: [], waits: 0, gone: null,
      wantInterim: false, ist: null, uttSeen: noProto(),
      tok: null, lp: false,
      mode: 'live', vodOk: null, capturing: false, seg: 0, rollSeg: -1, view: 'roll', jumped: false, lastT: null, segT1: 0, segRate: 1,
      pend: [], log: noProto(), cutSeg: null, needStart: false, notice: null, behindSeg: -1, inAd: false, resetSeq: 0 };
    run = x;
    const stamp = settingsStampNow();
    return req('/api/settings', null, (r) => {
      if (run !== x) return undefined;
      if (site.id(true) !== id) return off('nav');
      const out = settingsOutcome({ hasCredential: true, status: r.status, failure: r.failure, json: r.json });
      if (!out.ok) return off('settings', out.issue);
      view = liveSettingsView(r.json.settings);
      storeSettingsCache(r.json.settings);
      ownMark = settingsMark(stamp, String(stored(SETTINGS_CACHE_KEY, '')));
      x.loaded = true;
      if (!view.known) return off('settings', 'serverOutdated');
      if (!view.enabled || siteDisabled(location.hostname, view.disabledSites)) return off('settings', 'liveOff');
      if (sc && sc !== view.shortcut) return off('settings');
      x.wantInterim = liveWantsInterim(r.json.settings);
      return capture(x);
    });
  }

  const reloadSettings = createSettingsReload({
    target: () => (run ? (run.loaded ? run : null) : undefined),
    get: (cb) => req('/api/settings', null, cb),
    use: (settings, x) => {
      const { uiLang, displayMode, translation, source, displayLines } = liveSettingsView(settings);
      view = { ...view, uiLang, displayMode, translation, source, displayLines };
      x.lines = x.lines.slice(-displayLines);
      diag('live-settings', { saved: true });
      if (hostEl && x.video) render(x);
    },
  });

  function onSaved(changed) {
    if (changed && settingsMarkNow() === ownMark) return false;
    return reloadSettings(changed);
  }

  function capture(x) {
    const p = site.probe();
    const d = p.f.duration;
    if (!x.waits) {
      const pr = { badge: p.f.badge, ready: p.f.ready, dur: d !== d ? 'nan' : (d === Infinity ? 'inf' : (d > 1e6 ? 'big' : 'finite')), videos: doc.querySelectorAll('video').length, ad: p.f.ad, gvd: p.f.gvd };
      if (gen) Object.assign(pr, { idh: shortHash(x.id), proto: genProto(p.video) });
      diag('live-probe', pr);
    }
    if (site.hold(x.id)) return adWait(x);
    const pend = p.video && corsPend.get(p.video);
    if (pend && pend(x)) return undefined;
    if ((yt || gen || p.f.vodPage) && p.video && !p.f.ready && !p.f.ended) return later(x);
    if (!p.live) {
      if (!p.vod) return off('not-live', site.noKey());
      x.mode = 'vod';
    }
    const AC = win.AudioContext || win.webkitAudioContext;
    const v = x.video = p.video;
    if (gen) {
      genPin = v;
      if (v.mediaKeys) return off('no-audio', 'liveDrm');
    }
    let stream = null;
    try { stream = v.captureStream ? v.captureStream() : v.mozCaptureStream(); } catch (e) {
      if (corsCan(p, v, e)) return corsSwitch(x, v);
      corsUndo(x, 'restore');
      return off('no-audio', gen ? genNoAudioKey(e) : 'liveNoAudio');
    }
    try {
      const audio = stream.getAudioTracks();
      x.tracks = stream.getTracks ? stream.getTracks() : audio;
      if ((yt || gen || x.mode === 'vod') && !audio.length && x.waits < 20) { for (const tr of x.tracks) tr.stop(); x.tracks = null; return later(x); }
      for (const tr of x.tracks) if (tr.kind === 'video') tr.stop();
      audio[0].addEventListener('ended', g(() => { if (run === x) rebind(x); }, 'live-track'));
      const ctx = x.ctx = new AC();
      x.src = ctx.createMediaStreamSource(stream);
      x.proc = ctx.createScriptProcessor(4096, 1, 1);
      x.mute = ctx.createGain();
      x.mute.gain.value = 0;
      x.src.connect(x.proc).connect(x.mute).connect(ctx.destination);
      if (ctx.state === 'suspended') wake(x, ctx);
      x.chunker = createLiveChunker(ctx.sampleRate);
    } catch (_) {
      corsUndo(x, 'restore');
      return off('no-audio', 'liveNoAudio');
    }
    x.corsBack = null;
    x.proc.onaudioprocess = g((e) => onAudio(x, e), 'live-audio');
    if (x.mode === 'vod') {
      for (const type of VOD_EVENTS) { const fn = g(() => vodEvent(x, type), 'vod-event'); v.addEventListener(type, fn); x.ls.push([v, type, fn]); }
      const vis = g(() => { if (run === x && !doc.hidden) render(x); }, 'vod-visible');
      doc.addEventListener('visibilitychange', vis);
      x.ls.push([doc, 'visibilitychange', vis]);
    } else {
      const onPause = g(() => { if (run === x) pause(x); }, 'live-pause');
      for (const type of gen ? ['pause', 'ended'] : ['pause', 'emptied', 'ended']) { v.addEventListener(type, onPause); x.ls.push([v, type, onPause]); }
    }
    if (!gen && (yt || x.mode === 'vod')) { const fn = g(() => checkId(x), 'live-meta'); v.addEventListener('loadedmetadata', fn); x.ls.push([v, 'loadedmetadata', fn]); }
    if (gen) {
      const media = g(() => { if (run !== x) return; if (x.mode === 'vod') off('nav'); else rebind(x); }, 'live-media');
      for (const type of ['emptied', 'loadedmetadata']) { v.addEventListener(type, media); x.ls.push([v, type, media]); }
      if (x.mode === 'vod') {
        const dur0 = v.duration;
        const dch = g(() => { if (run === x && genDurJump(dur0, v.duration)) off('nav'); }, 'live-media');
        v.addEventListener('durationchange', dch);
        x.ls.push([v, 'durationchange', dch]);
      }
    }
    mount(v);
    toast('liveLoading');
    return begin(x);
  }

  // ---- Twitch 精華片段的跨來源音訊（plans/yakuru-twitch-vod.md 包 4；Codex 審計畫兩條）----
  const corsTried = new WeakMap();
  const CORS_FETCH_MS = 20000;
  const CORS_MAX_BYTES = 200 * 1024 * 1024;
  const CORS_LOAD_MS = 10000;
  const srcOf = (v) => String(v.currentSrc || v.src || '');
  function corsCan(p, v, e) {
    const s = srcOf(v);
    return !yt && p.f.vodPage === true && !!e && e.name === 'SecurityError' && /^https:/i.test(s) && corsTried.get(v) !== s;
  }
  const playOn = (v) => { try { const r = v.play(); if (r && typeof r.catch === 'function') r.catch(() => {}); } catch (_) { } };

  function corsFetch(url, ok, bad) {
    let live = true;
    let timer = null;
    let ac = null;
    const end = () => { live = false; clearTimeout(timer); timer = null; };
    const stop = () => {
      if (!live) return;
      end();
      try { ac.abort(); } catch (_) { }
    };
    const fail = (why) => {
      if (!live) return;
      stop();
      bad(why);
    };
    if (typeof fetch !== 'function' || typeof AbortController !== 'function' || typeof Blob !== 'function') { end(); bad('none'); return stop; }
    ac = new AbortController();
    timer = setTimeout(g(() => fail('timeout'), 'live-cors'), CORS_FETCH_MS);
    const read = async (res) => {
      if (!live) return;
      if (!res || !res.ok) { fail('status'); return; }
      const h = res.headers;
      if (Number(h && h.get('content-length')) > CORS_MAX_BYTES) { fail('size'); return; }
      const type = (h && h.get('content-type')) || 'video/mp4';
      const rd = res.body && typeof res.body.getReader === 'function' ? res.body.getReader() : null;
      let blob = null;
      if (rd) {
        const parts = [];
        let n = 0;
        for (;;) {
          const r = await rd.read();
          if (!live) { cancelQuietly(rd); return; }
          if (r.done) break;
          n += finiteOr(r.value && r.value.byteLength, 0);
          if (n > CORS_MAX_BYTES) { cancelQuietly(rd); fail('size'); return; }
          parts.push(r.value);
        }
        blob = new Blob(parts, { type });
      } else {
        blob = await res.blob();
        if (!live) return;
        if (finiteOr(blob.size, 0) > CORS_MAX_BYTES) { fail('size'); return; }
      }
      end();
      ok(blob);
    };
    try {
      fetch(url, { mode: 'cors', credentials: 'omit', signal: ac.signal }).then(read).catch(() => fail('network'));
    } catch (_) { fail('network'); }
    return stop;
  }

  const corsBlobs = new Map();
  function corsSweep() {
    for (const [v, drop] of [...corsBlobs]) if (!v.isConnected) drop();
  }
  function corsKeep(v, u) {
    const old = corsBlobs.get(v);
    if (old) old();
    const ls = [];
    let dead = false;
    const drop = () => {
      if (dead) return;
      dead = true;
      for (const [type, fn] of ls) v.removeEventListener(type, fn);
      ls.length = 0;
      if (corsBlobs.get(v) === drop) corsBlobs.delete(v);
      try { URL.revokeObjectURL(u); } catch (_) { }
    };
    const chk = g(() => { if (String(v.currentSrc || '') !== u && String(v.src || '') !== u) drop(); }, 'live-cors');
    for (const type of ['emptied', 'loadstart']) { v.addEventListener(type, chk); ls.push([type, chk]); }
    corsBlobs.set(v, drop);
    return drop;
  }

  const corsPend = new WeakMap();
  function corsSwitch(x, v) {
    const from = srcOf(v);
    const id = x.id;
    corsSweep();
    corsTried.set(v, from);
    const ls = [];
    let phase = 'fetch';
    let want = from;
    let timer = null;
    let cancel = null;
    let drop = null;
    let st = null;
    let owner = x;
    const detach = () => {
      if (owner && owner.cors === release) owner.cors = null;
      owner = null;
    };
    const done = () => {
      phase = 'end';
      clearTimeout(timer);
      timer = null;
      for (const [type, fn] of ls) v.removeEventListener(type, fn);
      ls.length = 0;
      if (corsPend.get(v) === join) corsPend.delete(v);
    };
    function release() {
      if (phase === 'fetch') {
        done();
        if (cancel) cancel();
        cancel = null;
        if (corsTried.get(v) === from) corsTried.delete(v);
      }
      detach();
    }
    const same = () => site.id(true) === id && srcOf(v) === want;
    const finish = () => {
      done();
      const w = owner && run === owner ? owner : null;
      detach();
      return w;
    };
    const stale = (w) => {
      diag('live-cors', { step: 'stale' });
      if (w) off('nav');
    };
    const back = () => {
      if (!same()) return false;
      const safe = (f) => { try { f(); } catch (_) { } };
      safe(() => { v.src = from; });
      safe(() => { v.currentTime = st.t; });
      safe(() => { v.playbackRate = st.rate; });
      if (!st.paused) playOn(v);
      if (drop) drop();
      return true;
    };
    const lost = g((why) => {
      if (phase !== 'fetch') return undefined;
      cancel = null;
      if ((why === 'network' || why === 'timeout') && corsTried.get(v) === from) corsTried.delete(v);
      const w = finish();
      if (!same()) return stale(w);
      diag('live-cors', { step: 'fetch-fail', why });
      return w ? off('no-audio', 'liveNoAudio') : undefined;
    }, 'live-cors');
    const fail = (why) => g(() => {
      if (phase !== 'load') return undefined;
      const w = finish();
      if (!same()) return stale(w);
      back();
      diag('live-cors', { step: why });
      return w ? off('no-audio', 'liveNoAudio') : undefined;
    }, 'live-cors');
    const meta = g(() => {
      if (phase !== 'load') return undefined;
      const w = finish();
      if (!same()) return stale(w);
      try { v.currentTime = st.t; } catch (_) { }
      try { v.playbackRate = st.rate; } catch (_) { }
      if (!st.paused) playOn(v);
      diag('live-cors', { step: 'reloaded' });
      if (!w) return undefined;
      w.corsBack = back;
      return capture(w);
    }, 'live-cors');
    const got = g((blob) => {
      if (phase !== 'fetch') return undefined;
      cancel = null;
      if (!same()) return stale(finish());
      let u = '';
      try { u = String(URL.createObjectURL(blob) || ''); } catch (_) { u = ''; }
      if (!u) return lost('blob');
      want = u;
      drop = corsKeep(v, u);
      st = { t: finiteOr(v.currentTime, 0), paused: v.paused === true, rate: finiteOr(v.playbackRate, 1) };
      phase = 'load';
      for (const [type, fn] of [['loadedmetadata', meta], ['error', fail('error')]]) { v.addEventListener(type, fn); ls.push([type, fn]); }
      timer = setTimeout(fail('timeout'), CORS_LOAD_MS);
      diag('live-cors', { step: 'swap' });
      v.src = u;
      return undefined;
    }, 'live-cors');
    function join(y) {
      if (!same()) {
        const f = phase === 'fetch' && cancel;
        done();
        if (f) f();
        cancel = null;
        detach();
        return false;
      }
      detach();
      owner = y;
      y.cors = release;
      return true;
    }
    x.cors = release;
    corsPend.set(v, join);
    diag('live-cors', { step: 'fetch' });
    cancel = corsFetch(from, got, lost);
    return undefined;
  }
  function corsUndo(x, why) {
    const b = x.corsBack;
    x.corsBack = null;
    if (b && b()) diag('live-cors', { step: why });
  }

  function later(x) {
    if (++x.waits > 20) { corsUndo(x, 'restore'); return off('not-ready', 'liveNoAudio'); }
    x.timer = setTimeout(g(() => { x.timer = null; if (run !== x) return; if (site.id(true) !== x.id) off('nav'); else capture(x); }, 'live-wait'), 500);
    return undefined;
  }

  function wake(x, ctx) {
    try { const r = ctx.resume(); if (r && typeof r.catch === 'function') r.catch(() => {}); } catch (_) { }
    x.wake = setTimeout(g(() => { x.wake = null; if (run === x && ctx.state === 'suspended') off('no-audio', 'liveNeedClick'); }, 'live-wake'), LIVE_WAKE_MS);
  }

  function checkId(x) {
    if (x && run === x && site.id(true) !== x.id) off('nav');
  }

  function adWait(x) {
    const id = x.id;
    const ad = site.ad();
    off(ad ? 'ad' : 'switch', ad ? 'liveAd' : '', true);
    unwatch();
    held = id;
    const tick = g(() => {
      adTimer = null;
      if (!on || run) return undefined;
      const v = site.probe().video;
      if (site.hold(id) || (v && v.paused)) { adTimer = setTimeout(tick, 500); return undefined; }
      if (site.id(true) !== id) return off('nav');
      return start('ad-end', '', true);
    }, 'live-ad');
    adTimer = setTimeout(tick, 500);
    return undefined;
  }

  function begin(x) {
    const body = noProto();
    body.targetLang = view.targetLang;
    if (x.wantInterim) body.interim = true;
    if (x.mode === 'vod') body.mode = 'vod';
    req(LIVE_START_PATH, body, (r) => {
      const j = isObj(r.json) ? r.json : {};
      const sid = /^[0-9a-f]{32}$/.test(j.sessionId) ? j.sessionId : '';
      if (run !== x) return sid && sendStop(sid);
      const iss = liveIssueOf(r);
      if (iss) return issue(x, iss);
      if (!sid) return off('start', 'liveFailed');
      Object.assign(x, { sid, seq: 0, cursor: 0, next: 'poll', cfails: 0, pfails: 0, queue: [], ist: null, uttSeen: noProto() });
      x.fb = fallbackNoteKey(fallbackEngineOf(j));
      x.fbUntil = 0;
      if (x.fb) diag('live-fallback', { engine: fallbackEngineOf(j) });
      if (x.fb) engArmed = false;
      if (x.mode === 'vod') vodBegin(x, j);
      setState(x, j.state, j.errorCode, j.noInstance === true);
      return pump();
    });
  }

  // ---- 一般影片（YouTube、Twitch 錄影／精華片段；plans/imt-lite-vod-speech.md、plans/yakuru-twitch-vod.md）----
  function vodBegin(x, j) {
    x.vodOk = j.mode === 'vod';
    Object.assign(x, { pend: [], log: noProto(), cutSeg: null, needStart: false, resetSeq: 0 });
    const sk = gen ? genStoreKey(x) : x.id;
    if (x.vodOk && !(vodStore && vodStore.id === sk && vodStore.lang === view.targetLang)) vodStore = { id: sk, lang: view.targetLang, cues: [], done: [], n: 0 };
    diag('live-mode', { mode: 'vod', server: x.vodOk ? 'vod' : 'legacy' });
  }

  const vodKeeps = (x) => x.mode === 'vod' && x.vodOk === true;
  const vodIdle = (x) => vodKeeps(x) && !x.capturing && !x.queue.length;

  function vodSentRanges(x) {
    let r = vodStore ? vodStore.done : [];
    for (const c of x.pend) if (!(x.capturing && c.seg === x.seg)) r = vodRangesAdd(r, c.t0, c.t1);
    return r;
  }
  function vodAhead(x, t, dur) {
    const r = vodRangeAt(vodSentRanges(x), t);
    return !!r && r[1] - t > dur + VOD_EDGE_S;
  }

  function vodBlock(x, t0, t1, dur) {
    const v = x.video;
    if (site.hold(x.id)) return 'ad';
    if (v.paused) return 'pause';
    if (v.ended) return 'ended';
    if (v.seeking) return 'seek';
    if (finiteOr(v.readyState, 4) < VOD_BUFFER_READY) return 'buffer';
    if (vodAhead(x, x.capturing ? Math.max(t1, x.segT1 + VOD_SELF_MARGIN_S) : t0, dur)) return 'sent';
    if (!x.sid) return x.needStart ? 'restart' : 'session';
    if (x.state === 'isolation-check' || x.state === 'loading') return 'session';
    return '';
  }

  function onAudioVod(x, e) {
    if (!yt && site.id(true) !== x.id) { off('nav'); return; }
    const v = x.video;
    const data = e.inputBuffer.getChannelData(0);
    const rate = finiteOr(v.playbackRate, 1) > 0 ? finiteOr(v.playbackRate, 1) : 1;
    const dur = (data.length / x.ctx.sampleRate) * rate;
    const t1 = finiteOr(v.currentTime, 0) - VOD_CAPTURE_LAG_S;
    const t0 = t1 - dur;
    if (x.capturing && x.lastT !== null && Math.abs(t0 - x.lastT) > dur + VOD_SELF_MARGIN_S) { x.jumped = true; halt(x, 'jump'); }
    x.lastT = t1;
    if (x.vodOk !== true) return;
    if (x.capturing && rate !== x.segRate) halt(x, 'rate');
    const why = vodBlock(x, t0, t1, dur);
    vodAdToast(x, why === 'ad');
    if (why === 'restart') { x.needStart = false; begin(x); return; }
    if (why) {
      if (x.capturing) halt(x, why);
      vodView(x, 'audio');
      return;
    }
    if (!x.capturing) vodSegStart(x, t0, rate);
    x.segT1 = t1;
    const out = x.chunker.push(data, { end: t1, rate });
    for (const c of out) vodEnqueue(x, c);
    if (out.length) pump();
  }

  function vodSegStart(x, t0, rate) {
    segNo += 1;
    Object.assign(x, { seg: segNo, capturing: true, segT1: t0, segRate: rate });
    x.chunker.reset();
    if (x.view !== 'roll' || x.jumped) x.lines = [];
    else { const now = performance.now(); x.lines = x.lines.map((l) => ({ ...l, at: now })); }
    x.jumped = false;
    x.rollSeg = x.seg;
    vodSetView(x, 'roll', 'capture');
    if (rate > VOD_FAST_RATE) vodFast(x);
    if (x.lp && x.busy) {
      const h = x.busy;
      Object.assign(x, { busy: null, tok: null, lp: false, next: 'chunk' });
      try { h.abort(); } catch (_) { }
    }
  }

  function vodEnqueue(x, c) {
    c.seg = x.seg;
    if (x.queue.push(c) > 2) { x.queue.shift(); x.drops++; }
  }

  function halt(x, why, andPump = true) {
    if (!x.capturing) return;
    x.capturing = false;
    const c = x.chunker.drain();
    if (c) vodEnqueue(x, c);
    x.cutSeg = x.seg;
    diag('vod-cut', { why });
    if (andPump) pump();
  }

  function vodView(x, why) {
    if (!vodKeeps(x) || x.capturing) return;
    const v = x.video;
    if (v.seeking || site.hold(x.id)) return;
    if (vodAhead(x, finiteOr(v.currentTime, 0), 0)) {
      if (x.view !== 'align' && (x.jumped || !v.paused || x.rollSeg === -1)) vodSetView(x, 'align', why);
      x.jumped = false;
      return;
    }
    if (!x.jumped) return;
    x.jumped = false;
    x.lines = [];
    x.rollSeg = -1;
    vodSetView(x, 'roll', why);
    render(x);
  }

  function vodSetView(x, to, why) {
    if (x.view === to) return;
    diag('vod-state', { from: x.view, to, why });
    x.view = to;
    if (x.video && x.video.isConnected) render(x);
  }

  function vodAlignLines(x) {
    if (!vodStore || !x.video) return [];
    return vodCuesAt(vodStore.cues, finiteOr(x.video.currentTime, 0), view.displayLines).map((c) => ({ src: c.src, dst: c.dst, lang: c.lang, eng: c.eng || '' }));
  }

  function vodInterimOk(x) {
    if (!vodKeeps(x)) return true;
    if (x.view !== 'roll' || !x.capturing) return false;
    const it = x.ist && x.ist.it;
    if (!it || !Number.isInteger(it.startSeq)) return true;
    const lg = x.log[it.startSeq];
    return !!lg && lg.seg === x.rollSeg;
  }

  function vodNotice(x, key) {
    x.notice = { key, until: performance.now() + VOD_NOTICE_MS };
    diag('vod-notice', { key });
    toast(key);
  }
  function vodToastKey(x) {
    if (!vodKeeps(x)) return null;
    if (x.inAd) return 'liveAd';
    return x.notice && performance.now() < x.notice.until ? x.notice.key : null;
  }
  function vodAdToast(x, ad) {
    if (ad === x.inAd) return;
    x.inAd = ad;
    if (ad) x.jumped = true;
    toast(vodToastKey(x));
    if (x.video && x.video.isConnected) render(x);
  }
  function vodFast(x) {
    if (finiteOr(x.video.playbackRate, 1) <= VOD_FAST_RATE || fastNoted === x.id) return;
    fastNoted = x.id;
    vodNotice(x, 'vodFast');
  }

  function vodEvent(x, type) {
    if (run !== x) return undefined;
    if (x.vodOk === false) {
      if (type === 'pause' || type === 'emptied' || type === 'ended') return pause(x, '');
      if (type === 'seeking' || type === 'ratechange') return vodLegacyCut(x, type);
      return undefined;
    }
    if (x.vodOk !== true) return undefined;
    if (type === 'pause' || type === 'ended') halt(x, type);
    else if (type === 'seeking' || type === 'emptied') { x.jumped = true; halt(x, type === 'seeking' ? 'seek' : 'emptied'); }
    else if (type === 'ratechange') { halt(x, 'rate'); vodFast(x); }
    else if (type === 'seeked' || type === 'playing') { vodView(x, type); render(x); }
    else if (type === 'timeupdate' && x.view === 'align') render(x);
    return undefined;
  }

  function vodLegacyCut(x, why) {
    const v = x.video;
    if (v && !v.paused && !v.seeking && !v.ended) { off(why, '', true); return start('resume', '', true); }
    return pause(x, '', why);
  }

  function vodChunkDone(x, c, seq, j) {
    if (j.dropped === true && x.behindSeg !== c.seg) { x.behindSeg = c.seg; vodNotice(x, 'vodBehind'); }
    if (j.accepted === true && j.dropped !== true && Number.isFinite(c.t0) && seq >= x.resetSeq) x.pend.push({ seq, t0: c.t0, t1: c.t1, rate: c.rate, seg: c.seg });
  }

  function vodUnsend(x, a, b) {
    if (vodStore) vodStore = { ...vodStore, done: vodRangesRemove(vodStore.done, a, b) };
    x.pend = x.pend.filter((c) => c.t1 <= a || c.t0 >= b);
  }

  function vodOnPoll(x, v) {
    if (v.resetSeq !== undefined && v.resetSeq > x.resetSeq) {
      x.resetSeq = v.resetSeq;
      x.pend = x.pend.filter((c) => c.seq >= v.resetSeq);
      diag('vod-cut', { why: 'asr-restart' });
    }
    if (v.settled) {
      const r = vodSettle(x.pend, v.settled);
      x.pend = r.chunks;
      for (const [a, b] of r.moved) vodStore = { ...vodStore, done: vodRangesAdd(vodStore.done, a, b) };
    }
    if (v.flushed !== undefined && v.flushed === x.cutSeg) x.cutSeg = null;
    const roll = [];
    for (const it of v.items) {
      if (!it.span) { roll.push(it); continue; }
      const m = vodSpanToMedia(it.span, x.log);
      if (it.error) { if (m) vodUnsend(x, m.start, m.end); continue; }
      const l = liveLineOf(it, view.targetLang);
      if (m && l) vodStore = { id: vodStore.id, lang: vodStore.lang, ...vodStoreAdd(vodStore, { start: m.start, end: m.end, ...l, eng: it.skipped ? '' : engineNameOf(it) }) };
      const lg = x.log[it.span.startSeq];
      if (lg && lg.seg === x.rollSeg) roll.push(it);
    }
    return roll;
  }

  function onAudio(x, e) {
    if (run !== x) return;
    if (x.mode === 'vod' && x.vodOk !== false) { onAudioVod(x, e); return; }
    if (site.hold(x.id)) { adWait(x); return; }
    if (x.mode === 'vod' && vodLegacyJump(x, e)) return;
    const out = x.chunker.push(e.inputBuffer.getChannelData(0));
    if (!x.sid || x.state === 'isolation-check' || x.state === 'loading') return;
    for (const c of out) if (x.queue.push(c) > 2) { x.queue.shift(); x.drops++; }
    if (out.length) pump();
  }

  function vodLegacyJump(x, e) {
    const v = x.video;
    const dur = (e.inputBuffer.getChannelData(0).length / x.ctx.sampleRate) * (finiteOr(v.playbackRate, 1) || 1);
    const t1 = finiteOr(v.currentTime, 0);
    const jump = x.lastT !== null && !v.paused && Math.abs(t1 - dur - x.lastT) > dur + VOD_SELF_MARGIN_S;
    x.lastT = t1;
    if (jump) vodLegacyCut(x, 'jump');
    return jump;
  }

  function pump() {
    const x = run;
    if (!x || x.busy || !x.sid) return undefined;
    if (site.hold(x.id)) {
      if (!vodKeeps(x)) return adWait(x);
      halt(x, 'ad', false);
    }
    if (site.id(true) !== x.id) return off('nav');
    if (x.next !== 'poll' && x.queue.length) return send(x, x.queue.shift());
    if (x.next === 'poll' || vodIdle(x)) return send(x, null);
    if (!x.timer) x.timer = setTimeout(g(() => { x.timer = null; x.next = 'poll'; if (run === x) pump(); }, 'live-timer'), 400);
    return undefined;
  }

  function send(x, c) {
    const body = noProto();
    body.sessionId = x.sid;
    const vk = vodKeeps(x);
    if (c) {
      if (site.tags && !x.langs.length && x.seq % 4 === 0) readLangs(x);
      if (x.langs.length) body.languages = x.langs;
      body.seq = x.seq++;
      body.sampleRate = LIVE_RATE;
      body.pcmBase64 = c.pcmBase64;
      if (vk && Number.isInteger(c.seg)) {
        body.seg = c.seg;
        if (Number.isFinite(c.t0)) {
          x.log[body.seq] = { t0: c.t0, rate: c.rate, seg: c.seg };
          delete x.log[body.seq - VOD_CHUNK_LOG_MAX];
        }
      }
    } else {
      body.after = x.cursor;
      body.waitMs = vodIdle(x) ? VOD_IDLE_WAIT_MS : 0;
      if (x.ist) body.interimRev = x.ist.rev;
      if (vk && x.cutSeg !== null && !x.queue.some((q) => q.seg === x.cutSeg)) body.flushSeg = x.cutSeg;
      clearTimeout(x.timer);
      x.timer = null;
    }
    x.next = c ? 'poll' : 'chunk';
    x.busy = true;
    const tok = noProto();
    x.tok = tok;
    x.lp = !c && body.waitMs > 0;
    const h = req(c ? LIVE_CHUNK_PATH : LIVE_POLL_PATH, body, (r) => {
      if (run !== x || x.tok !== tok) return undefined;
      x.busy = null;
      x.lp = false;
      const k = c ? 'cfails' : 'pfails';
      const iss = liveIssueOf(r);
      if (iss) return issue(x, iss, k);
      x[k] = 0;
      const j = isObj(r.json) ? r.json : {};
      if (c && vk) vodChunkDone(x, c, body.seq, j);
      if (c) setState(x, j.state, j.errorCode, j.noInstance === true);
      else onPoll(x, j);
      return pump();
    });
    if (x.busy === true) x.busy = h || null;
  }

  function onPoll(x, j) {
    const v = livePollView(j);
    if (!v) return;
    if (v.cursor > x.cursor) x.cursor = v.cursor;
    const now = performance.now();
    const frozen = vodKeeps(x) && !x.capturing;
    const kept = frozen ? x.lines.map((l) => ({ ...l, at: now })) : x.lines;
    const shownItems = vodKeeps(x) ? vodOnPoll(x, v) : v.items;
    x.lines = liveLinesAfter(kept, shownItems, view.displayLines, now, view.targetLang);
    const eng = engArmed && !x.fb && !(vodKeeps(x) && (x.view === 'align' || site.hold(x.id))) ? liveEngineHintOf(shownItems) : '';
    noteFinals(x, v.items);
    x.ist = liveInterimNext(x.ist, v, now);
    noteInterim(x);
    if (v.items.length && x.lines.length && x.video && x.video.isConnected && liveStatusOf(v.state, v.errorCode, v.noInstance === true).fatal) { x.keep = true; render(x); }
    setState(x, v.state, v.errorCode, v.noInstance === true);
    if (run !== x) return;
    const p = site.probe();
    if ((yt || gen || x.mode === 'vod') && site.id(true) !== x.id) off('nav');
    else if (p.video !== x.video || !x.video.isConnected) rebind(x);
    else if (x.mode !== 'vod' && !site.still(p, x)) off('ended', 'liveNotLive');
    else {
      render(x);
      if (eng && engArmed) showEngineHint(x, eng);
    }
  }

  function noteInterim(x) {
    const it = x.ist && x.ist.it;
    if (!it) return;
    const wall = Date.now();
    let rec = x.uttSeen[it.uttId];
    const first = !rec;
    if (first) {
      rec = x.uttSeen[it.uttId] = { at: wall, dst: false };
      const keys = Object.keys(x.uttSeen);
      if (keys.length > 32) delete x.uttSeen[keys.sort((a, b) => a - b)[0]];
    }
    const dstFirst = it.dst !== '' && !rec.dst;
    if (dstFirst) rec.dst = true;
    if (!first && !dstFirst) return;
    const d = { uttId: it.uttId, first, dstFirst, srcChars: it.src.length, dstChars: it.dst.length, audioMs: it.audioMs, whisperMs: it.whisperMs,
      firstCharMs: first && it.firstSentAt !== null ? Math.round(wall - it.firstSentAt) : null };
    diag('live-interim', d);
  }

  function noteFinals(x, items) {
    const wall = Date.now();
    for (const it of items) {
      if (!Number.isInteger(it.uttId)) continue;
      const rec = x.uttSeen[it.uttId];
      const shown = !it.error && (it.skipped ? it.reason === 'target-lang' && it.src.trim() !== '' : it.dst.trim() !== '');
      const d = { id: it.id, uttId: it.uttId, hadInterim: !!rec, savedMs: rec && shown ? Math.round(wall - rec.at) : null,
        firstCharMs: !rec && shown && it.firstSentAt !== undefined ? Math.round(wall - it.firstSentAt) : null,
        endToFinalMs: shown && it.lastSentAt !== undefined ? Math.round(wall - it.lastSentAt) : null,
        srcChars: it.src.length, dstChars: it.dst.length, skipped: it.skipped, error: it.error || null };
      delete x.uttSeen[it.uttId];
      diag('live-final', d);
    }
  }

  function setState(x, state, code, noInstance) {
    if (typeof state !== 'string') return;
    if (state !== x.state) diag('live-state', noInstance === true ? { state, code: code || null, noInstance: true } : { state, code: code || null });
    x.state = state;
    if (state === 'ready') autos = 0;
    if (state === 'ready' && x.fb && !x.fbUntil) x.fbUntil = performance.now() + LIVE_FALLBACK_NOTICE_MS;
    const st = liveStatusOf(state, code, noInstance);
    if (st.fatal) off(code, st.key);
    else toast(st.key || vodToastKey(x) || liveFallbackKey(x));
  }

  function liveFallbackKey(x) {
    return x.fb && x.fbUntil && performance.now() < x.fbUntil ? x.fb : null;
  }

  function issue(x, iss, k) {
    diag('live-issue', { code: iss.code, act: iss.act });
    if (iss.act === 'retry' && x.sid && k && ++x[k] < 3) return pump();
    if (iss.act === 'restart' && vodKeeps(x) && !x.capturing) {
      Object.assign(x, { sid: '', pend: [], log: noProto(), cutSeg: null, needStart: true, queue: [], lp: false });
      clearTimeout(x.timer);
      x.timer = null;
      return undefined;
    }
    if (iss.act === 'restart' && !x.restarts++) { x.sid = ''; return begin(x); }
    return off(iss.code, iss.key);
  }

  function pause(x, key = 'livePaused', why = 'pause') {
    off(why, key, true);
    held = x.id;
    const fn = g((e) => {
      if (e.target !== site.probe().video) return;
      unwatch();
      if (on && !run && site.id(true) === x.id) start('resume', '', true);
      else if (!run) on = false;
    }, 'live-resume');
    doc.addEventListener('playing', fn, true);
    resume = fn;
  }

  function unwatch() {
    if (resume) doc.removeEventListener('playing', resume, true);
    clearTimeout(adTimer);
    resume = adTimer = null;
  }

  function rebind(x) {
    if (gen && x.mode === 'vod') return off('nav');
    off('rebind', '', true);
    if (site.id(true) !== x.id) off('nav');
    else if (on && autos++ < 5) start('rebind', '', true);
    else off('rebind', 'liveFailed');
  }

  function sendStop(sid) {
    const b = noProto();
    b.sessionId = sid;
    req(LIVE_STOP_PATH, b, () => {});
  }

  function off(reason, key, keep) {
    const x = run;
    run = null;
    if (subDrag) subDrag.abort('off');
    hideEngineHint();
    if (!keep) { on = false; held = ''; unwatch(); engArmed = false; genPin = null; }
    if (reason === 'nav') vodStore = null;
    if (x) {
      clearTimeout(x.timer);
      clearTimeout(x.gone);
      clearTimeout(x.wake);
      const b = x.busy;
      x.busy = null;
      for (const [tg, type, fn] of x.ls) tg.removeEventListener(type, fn);
      if (x.cors) x.cors();
      corsSweep();
      if (x.proc) x.proc.onaudioprocess = null;
      const safe = (f) => { try { f(); } catch (_) { } };
      safe(() => b.abort());
      for (const n of [x.src, x.proc, x.mute]) safe(() => n.disconnect());
      for (const tr of x.tracks || []) safe(() => tr.stop());
      safe(() => x.ctx.close().catch(() => {}));
      if (x.sid) sendStop(x.sid);
      diag('live-stop', { reason, chunks: x.seq, drops: x.drops, state: x.state || null });
    }
    note = key || '';
    const v = key && ((x && x.video) || site.probe().video);
    const loud = yt || gen || site.vodPage();
    if (loud && key && !x) diag('live-note', { key, player: !!v });
    if (!v && !(loud && key)) return unmount();
    mount(v || null);
    if (!(x && x.keep)) { stackEl.textContent = ''; stackEl.className = 'stack'; }
    toast(key);
    noteTimer = setTimeout(g(unmount, 'live-note'), 6000);
    return undefined;
  }

  function toggle(trigger, sc) {
    autos = 0;
    if (!run && !on) {
      callHost(loaderHost, 'notifyPlayerOpen');
      return start(trigger, sc);
    }
    diag('live-toggle', { to: 'off', trigger });
    return off('user');
  }

  function onKey(e) {
    const sc = e && e.shiftKey === true ? 'Alt+Shift+L' : 'Alt+L';
    const tg = e && e.target;
    if (!e || e.isTrusted !== true || e.repeat || !matchLiveShortcut(e, sc)
      || /^(?:INPUT|TEXTAREA|SELECT)$/.test(tagOf(tg)) || (tg && tg.isContentEditable === true) || isWriteHost(tg)) return;
    const cached = liveCacheView(stored(SETTINGS_CACHE_KEY, '')).shortcut;
    if (sc === cached) e.preventDefault();
    if (!run && !on) toggle('key', sc);
    else if (sc === cached || sc === view.shortcut) toggle('key');
  }

  // 字幕可拖曳（plans/imt-lite-subtitle-drag.md）：直播層 shadow 裡只有 .cue 收滑鼠，所以路徑裡有宿主＝按在字幕框上（closed shadow 從外面只看得到宿主）。
  // 拖出影片範圍（plans/imt-lite-live-caption-ux.md 設計 A）：比例相對字幕層（影片可見矩形；和 v1 的錨點相同），可停留範圍＝page 模式整個視窗、player 模式整個播放器盒子。
  const inHost = (r, h) => ({ left: r.left - h.left, top: r.top - h.top, right: r.right - h.left, bottom: r.bottom - h.top });
  const subDragOpts = {
    win, doc, kind: 'live', hostname: location.hostname,
    host: () => hostEl,
    stack: () => stackEl,
    shown: () => !!stackEl && stackEl.classList.contains('on'),
    isGrip: (path, h) => path.includes(h),
    frame: () => {
      const r = hostEl.getBoundingClientRect();
      const f = { W: finiteOr(r.width, NaN), H: finiteOr(r.height, NaN) };
      const p = hostMode === 'player' ? playerRect() : null;
      if (hostMode === 'page') f.area = inHost(clipArea || { left: 0, top: 0, right: viewW(), bottom: viewH() }, r);
      else if (p) f.area = inHost(p, r);
      return f;
    },
    band: () => { const p = playerRect(); return p ? inHost(p, hostEl.getBoundingClientRect()) : null; },
    rel: 'frame',
    homeFit: true,
    home: (f) => ({ cx: f.W / 2, bottom: Math.max((f.H * LIVE_STACK_BOTTOM_PCT) / 100, LIVE_SAFE_BOTTOM_PX) }),
    lift: () => null,
    css: (el, k, v) => { if (v === '') el.style.removeProperty(k); else el.style.setProperty(k, v); },
    restore: (s) => s.style.setProperty('bottom', LIVE_STACK_BOTTOM),
    load: () => stored(SUB_POS_STORE_KEY, ''),
    save: (raw) => GM_setValue(SUB_POS_STORE_KEY, raw),
    firstCue: () => (stackEl ? stackEl.querySelector('.cue') : null),
    report: (action, d) => diag('live-subpos', { action, ...d }),
  };
  const armCbs = [];
  function arm() {
    if (armed) return;
    armed = true;
    doc.addEventListener('fullscreenchange', onFullscreen);
    win.addEventListener('keydown', g(onKey, 'live-key'), true);
    win.addEventListener('pagehide', g(() => { if (run || on) off('pagehide'); }, 'live-pagehide'));
    subDrag = createSubDrag(subDragOpts);
    if (gen) for (const type of ['emptied', 'loadedmetadata', 'durationchange']) doc.addEventListener(type, genLoaded, true);
    if (yt) doc.addEventListener(YT_NAV_EVENT, g(() => { if (run) checkId(run); else if (on && held && site.id(true) !== held) off('nav'); }, 'live-nav'));
    diag('live-init', gen ? { shortcut: view.shortcut, known: view.known, site: 'gen' } : { shortcut: view.shortcut, known: view.known });
    for (const cb of armCbs.splice(0)) { try { cb(); } catch (e) { diag('live-error', { where: 'menu', message: errMsg(e) }); } }
  }
  if (!gen) arm();
  else {
    const look = g(() => {
      const p = site.probe();
      if (!p.video || !p.f.playing) return;
      doc.removeEventListener('playing', look, true);
      arm();
    }, 'live-arm');
    doc.addEventListener('playing', look, true);
    look();
  }
  watchSettings(g(onSaved, 'live-saved'));
  // 名稱（D3 a；plans/yakuru-twitch-vod.md D1 a）：選單在 YouTube、Twitch 與其他網站都是「直播／影片語音字幕」；面板那一列照模式
  const rowKey = () => {
    if (tw) return (run && run.mode === 'vod') || site.vodPage() ? 'vodTitle' : 'liveTitle';
    if (run) return run.mode === 'vod' ? 'vodTitle' : 'liveTitle';
    try { const p = site.probe(); return !p.live && p.vod ? 'vodTitle' : 'liveTitle'; } catch (_) { return 'liveTitle'; }
  };
  return { available: () => { try { return site.can(); } catch (_) { return false; } }, isOn: () => on || !!run, note: () => note, toggle: g(toggle, 'live-toggle'),
    menuKey: () => 'liveMenuYt', rowKey,
    whenReady: (cb) => { if (armed) cb(); else armCbs.push(cb); } };
}

// 圖片翻譯（游標移到圖上 → 角落「譯」→ 交件／取件 → 伺服器產生的譯圖換掉原圖；plans/imt-lite-m7-image.md、
// plans/imt-lite-image-render.md 步驟 C 與審查後修訂 1、2）
// 換圖被網站的安全政策擋掉時，譯圖畫在宿主裡的 canvas，疊在原圖可見的範圍上（plans/yakuru-image-canvas-fallback.md）；網頁 DOM 不動，還原時拿掉 canvas、收回 bitmap。
// 翻譯畫面這一頁（plans/yakuru-page-capture.md）：漫畫閱讀器的頁面是 canvas、blob: 的 <img> 或 blob: 背景圖，伺服器抓不到。

const IMG_PROBE_MS = 5000;
const IMG_FAIL_MIN_MS = 1500;
const IMG_SLOW_MS = 15000;
const IMG_SLOW_STEP_MS = 5000;
const IMG_PARTIAL_MS = 3500;
const IMG_TIP_KEYS = Object.freeze({ claudeNotLoggedIn: 'imgClaudeLogin', claudeMissing: 'imgClaudeMissing' });
const IMG_TIP_MAX_MS = 4000;
const IMG_LONG_TIP_MAX_MS = 7000;
const IMG_LONG_TIPS = Object.freeze(['imgClaudeLogin', 'imgClaudeMissing', 'fallbackGoogle']);
const IMG_OCC_STEP_PX = 32;
const IMG_OCC_MAX_POINTS = 430;
const IMG_SPOT_MS = 250;
const IMG_SPOTS = 4;

const IMG_CSS = [
  '.btn{position:fixed;z-index:2;box-sizing:border-box;width:26px;height:26px;border-radius:50%;background:#7c3aed;color:#fff;display:flex;'
    + 'align-items:center;justify-content:center;cursor:pointer;user-select:none;pointer-events:auto;box-shadow:0 1px 4px rgba(0,0,0,.35);'
    + 'font:600 13px/1 "Segoe UI",system-ui,sans-serif;}',
  '.btn:hover{background:#6d28d9;}',
  '.btn.ld{color:transparent;}',
  '.btn.ld::after,.st.ld::before{content:"";box-sizing:border-box;width:14px;height:14px;border-radius:50%;border:2px solid #fff6;'
    + 'border-top-color:#fff;animation:imt-img-spin 1s linear infinite;}',
  '.btn.ld::after{position:absolute;}',
  '.st.ld::before{flex:none;}',
  '@keyframes imt-img-spin{to{transform:rotate(360deg);}}',
  '.st{position:fixed;z-index:3;transform:translate(-50%,-50%);box-sizing:border-box;display:flex;align-items:center;gap:8px;width:max-content;max-width:min(260px,calc(100vw - 16px));white-space:pre-line;'
    + 'padding:6px 12px;border-radius:6px;background:rgba(20,20,20,.88);color:#fff;font:13px/1.4 "Segoe UI",system-ui,sans-serif;pointer-events:none;}',
  '.ov{position:fixed;z-index:1;pointer-events:none;margin:0;padding:0;border:0;display:block;}',
  '.off{display:none !important;}',
].join('\n');

function startImage(diag, loaderHost) {
  const sendXhr = makeParallelXhr(GM_xmlhttpRequest);
  const getStored = GM_getValue;
  const putStored = GM_setValue;
  const toJson = JSON.stringify;
  const fromJson = JSON.parse;
  const bareObject = Object.create;
  const noProto = () => bareObject(null);
  const readStored = (k, d) => { try { return getStored(k, d); } catch (_) { return d; } };
  const parseSafe = (text) => { try { return fromJson(text); } catch (_) { return undefined; } };
  const win = window;
  const doc = document;
  const raf = typeof requestAnimationFrame === 'function' ? requestAnimationFrame : null;
  const makeBitmap = typeof createImageBitmap === 'function' ? createImageBitmap : null;
  const Observer = typeof MutationObserver === 'function' ? MutationObserver : null;
  const computed = (el) => {
    try { return el && typeof getComputedStyle === 'function' ? getComputedStyle(el) : null; } catch (_) { return null; }
  };
  const SELF = {};
  let view = imageCacheView(readStored(SETTINGS_CACHE_KEY, ''));
  let dead = false;
  let seq = 0;
  let host = null;
  let rootEl = null;
  let readds = 0;
  let transport = null;
  let hovered = null;
  let hideTimer = null;
  let onBtn = null;
  let moveRaf = 0;
  let loopRaf = 0;
  let mv = null;
  let page = pageKey();
  let playerOpen = false;
  let occGen = 0;
  let occOn = false;
  let occMo = null;
  const anim = new Map();
  const ents = new Map();
  const PAGE_KINDS = Object.freeze(['blob', 'canvas', 'bg']);
  let content = readStored(IMAGE_CONTENT_KEY, '');
  let anyContent = false;
  let rechecked = false;
  let lastHit = null;
  let armed = false;
  const armCbs = [];
  const listeners = [];
  // 分享這個分頁（plans/yakuru-tab-capture.md）：document-start 先留住 getDisplayMedia；框架裡不做
  const media = (() => { try { return typeof navigator !== 'undefined' && navigator.mediaDevices ? navigator.mediaDevices : null; } catch (_) { return null; } })();
  const askScreen = media && typeof media.getDisplayMedia === 'function' ? media.getDisplayMedia : null;
  // 只拍閱讀器容器（plans/yakuru-tab-element-capture.md）：同樣先留住腳本環境裡的 RestrictionTarget.fromElement（不另外去網頁那一側拿）
  const limFrom = (() => { try { return typeof RestrictionTarget !== 'undefined' && RestrictionTarget && typeof RestrictionTarget.fromElement === 'function' ? RestrictionTarget.fromElement.bind(RestrictionTarget) : null; } catch (_) { return null; } })();
  let tab = null;
  let tabGone = '';
  let tabAsk = null;
  let tabSeq = 0;
  let tabBusy = Promise.resolve();
  let tabWatching = false;
  let grabEnd = null;
  // 跟讀（plans/yakuru-page-follow.md）：null＝沒在跟讀。{ anchors（這一輪翻過或試過的元素）, region（閱讀區：翻好的頁靜止時所在的視窗位置的聯集）等 }
  let follow = null;
  let followPend = null;
  let blindAsk = null;
  let tipFn = null;
  // 接縫（plans/yakuru-webtoon-join.md〈設計一〉）：joins＝進行中與已畫上的；joinRecs＝試過的每一對來源；joinTurns＝每個元素這一輪和下面那張送過幾件
  let joinOn = false;
  let joinSeq = 0;
  let joinNextAt = 0;
  let joinPainting = false;
  let joinTrash = [];
  let joinRecs = [];
  let joinTurns = new WeakMap();
  // 使用者還原過的圖：重新按它、或跟讀翻到它之前，不因鄰圖的接縫自動翻回來（plans/yakuru-webtoon-join.md〈設計一〉第 9 節）
  let joinShuns = [];
  const joins = new Set();
  const joinTainted = new WeakSet();
  const home = createDialogHome({ doc, computed, host: () => host, diag, name: 'img', topLayerOnly: true });
  const spotOfBox = new WeakMap();

  function pageKey() { return location.pathname + location.search; }
  function uiLang() { return pickUiLang(view.uiLang || readStored('uiLang', ''), navigatorLang()); }

  function g(fn, label) {
    return function guarded(...args) {
      if (dead) return undefined;
      try {
        return fn.apply(this, args);
      } catch (e) {
        if (!dead) {
          diag('img-error', { where: label, message: errMsg(e) });
          try { clearAll(); } catch (_) { }
          dead = true;
          try { tabCleanup(); } catch (_) { }
          for (const [target, type, h, opts] of listeners) target.removeEventListener(type, h, opts);
          if (host) host.remove();
        }
        return undefined;
      }
    };
  }

  function listen(target, type, fn, opts) {
    const h = g(fn, `img-${type}`);
    target.addEventListener(type, h, opts);
    listeners.push([target, type, h, opts]);
  }

  function imgRequest(method, path, body, timeoutMs, cb) {
    let finished = false;
    const done = g((r) => { if (!finished) { finished = true; cb(r); } }, 'img-request');
    const origin = pairedOrigin();
    if (!isAllowedServerOrigin(origin)) return done({ status: 0, failure: 'network' });
    const headers = noProto();
    headers['X-Token'] = readCredential();
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const opts = noProto();
    opts.method = method;
    opts.url = origin + path;
    opts.headers = headers;
    if (body !== undefined) opts.data = toJson(body);
    opts.timeout = timeoutMs;
    opts.anonymous = true;
    opts.onload = (r) => done({ status: r && r.status, json: parseSafe(r && r.responseText), xCache: getHeader(r && r.responseHeaders, 'X-Cache') });
    opts.onerror = () => done({ status: 0, failure: 'network' });
    opts.ontimeout = () => done({ status: 0, failure: 'timeout' });
    opts.onabort = () => done({ status: 0, failure: 'abort' });
    try {
      return sendXhr(opts);
    } catch (_) {
      return done({ status: 0, failure: 'network' });
    }
  }

  function ensureHost() {
    if (host) {
      if (home.evicted()) return true;
      if (host.isConnected === false && doc.documentElement && readds < SEL_HOST_READD_MAX) {
        readds++;
        doc.documentElement.appendChild(host);
      }
      return host.isConnected !== false;
    }
    if (!doc.documentElement) return false;
    const h = doc.createElement('div');
    h.id = IMAGE_HOST_ID;
    setImportant(h, { all: 'initial' });
    setImportant(h, { position: 'fixed', top: '0', left: '0', width: '0', height: '0', display: 'block', overflow: 'visible', 'pointer-events': 'none', 'z-index': '2147483645' });
    rootEl = h.attachShadow({ mode: 'closed' });
    rootEl.appendChild(mk('style', '')).textContent = IMG_CSS;
    for (const type of SEL_HOST_STOP_EVENTS) listen(h, type, home.keepClickInside);
    host = h;
    doc.documentElement.appendChild(h);
    diag('img-host', { action: 'mount' });
    return true;
  }

  function homeSync() {
    if (!host) return;
    if (tab || tabAsk) { home.back(); return; }
    const cur = hovered ? ents.get(hovered) : null;
    const needs = (e) => e === cur || e === onBtn || e.phase === 'loading' || !!e.joining || !!e.st || !!e.ov;
    if (!home.isLive() || ![...ents.values()].some((e) => needs(e) && home.holds(e.img))) home.back();
    if (cur && !home.holds(cur.img) && home.boxOf(cur.img)) {
      home.homeFor(cur.img);
      if (home.inside()) place(cur);
    }
  }

  function mk(tag, cls) {
    const e = doc.createElement(tag);
    if (cls) e.className = cls;
    return e;
  }
  function px(el, k, v) { el.style.setProperty(k, `${Math.round(v * 10) / 10}px`); }
  function show(el, on) { el.classList[on ? 'remove' : 'add']('off'); }
  function urlOf(img) { return String(img.currentSrc || img.src || ''); }

  function bgSibling(img, cs) {
    const sib = cs && String(cs.opacity) === '0' ? img.previousElementSibling : null;
    const s = sib ? computed(sib) : null;
    return s && sameImageFile(s.backgroundImage, urlOf(img)) ? sib : null;
  }

  function eligible(img) {
    if (!img.complete || !(img.naturalWidth > 0 && img.naturalHeight > 0) || !(isEligibleImageUrl(urlOf(img)) || isBlobImg(img))) return false;
    if (inPlayer(img)) return false;
    const cs = computed(img);
    if (cs && (cs.display === 'none' || cs.visibility === 'hidden' || (String(cs.opacity) === '0' && !bgSibling(img, cs)))) return false;
    const r = img.getBoundingClientRect();
    return r.width >= view.minSize && r.height >= view.minSize;
  }

  function inPlayer(el) {
    for (let n = el, d = 0; n && d < 64; d++, n = n.parentNode) if (n.id === 'dv-web-player') return true;
    return false;
  }
  function contentOk() { return anyContent || content !== '0'; }
  function withAnyContent(fn) {
    anyContent = true;
    try { return fn(); } finally { anyContent = false; }
  }

  function noteContent(meta) {
    rechecked = true;
    const can = isObj(meta) && meta.imageContent === true ? '1' : '0';
    if (can !== content) { content = can; try { putStored(IMAGE_CONTENT_KEY, can); } catch (_) { } }
    return can;
  }

  function recheckContent() {
    rechecked = true;
    if (!pairedOrigin() || readCredential() === '') return;
    imgRequest('GET', '/api/settings', undefined, REQUEST_TIMEOUT_MS, (r) => {
      const out = settingsOutcome({ hasCredential: true, status: r.status, failure: r.failure, json: r.json });
      diag('img-settings', { ok: out.ok, status: Number(r.status) || 0, issue: out.ok ? null : out.issue, why: 'content' });
      if (!out.ok || dead) return;
      if (noteContent(r.json.meta) === '1' && mv && !moveRaf && raf) moveRaf = raf(g(onMoveFrame, 'img-move'));
    });
  }
  function isBlobImg(img) { return contentOk() && tagOf(img) === 'IMG' && isBlobImageUrl(urlOf(img)); }

  function findAt() {
    if (tagOf(mv.target) === 'IMG') return (lastHit = mv.target);
    const el = scan(mv.x, mv.y);
    lastHit = el;
    return el && el.id === IMAGE_HOST_ID ? SELF : (tagOf(el) === 'IMG' ? el : null);
  }

  function scan(x, y) {
    let list = [];
    try { list = doc.elementsFromPoint(x, y) || []; } catch (_) { list = []; }
    for (let i = 0; i < list.length && i < 12; i++) {
      const el = list[i];
      const tag = tagOf(el);
      if (el.id === IMAGE_HOST_ID || tag === 'IMG') return el;
      if (/^yakuru-/.test(el.id) || opaque(el, computed(el))) return el;
    }
    return null;
  }

  function opaque(el, cs) {
    const bg = cs ? String(cs.backgroundColor || '') : '';
    return /^(VIDEO|CANVAS|IFRAME|EMBED|OBJECT|DIALOG)$/.test(tagOf(el))
      || !!(bg && bg !== 'transparent' && !/^rgba\(.*,\s*0\)$/.test(bg)) || !!(cs && cs.backgroundImage && cs.backgroundImage !== 'none');
  }

  function onMove(e) {
    if (!e || e.isTrusted !== true) return;
    mv = { x: e.clientX, y: e.clientY, target: e.target, drag: !!e.buttons };
    if (!moveRaf && raf) moveRaf = raf(g(onMoveFrame, 'img-move'));
  }

  function onMoveFrame() {
    moveRaf = 0;
    navCheck();
    const off = playerOpen || doc.fullscreenElement || view.enabled === false || siteDisabled(location.hostname, view.disabledSites);
    lastHit = null;
    const found = off ? null : findAt();
    if (!armed && lastHit && lastHit !== SELF) maybeArm(lastHit);
    if (content === '0' && !rechecked && lastHit && lastHit !== SELF && PAGE_KINDS.includes(withAnyContent(() => pageKindOf(lastHit)))) recheckContent();
    const ent = found && found !== SELF ? ents.get(found) : null;
    if (onBtn || found === SELF || (found && found === hovered && ent)) return cancelHide();
    if (found && !mv.drag && ((ent && ent.phase !== 'idle') || eligible(found)) && ensureHost()) {
      cancelHide();
      const prev = hovered;
      hovered = found;
      if (prev) unhovered(prev);
      if (!ent) addEnt(found);
      else place(ent);
      homeSync();
      return wake();
    }
    if (hovered && hideTimer === null) {
      hideTimer = setTimeout(g(() => { hideTimer = null; const p = hovered; hovered = null; unhovered(p); homeSync(); }, 'img-hide'), 150);
    }
  }

  function cancelHide() {
    clearTimeout(hideTimer);
    hideTimer = null;
  }

  function unhovered(img) {
    const ent = ents.get(img);
    if (ent && ent.phase === 'idle' && !ent.st) drop(ent);
    else if (ent) place(ent);
    wake();
  }

  function addEnt(img, kind) {
    const k = kind || (isEligibleImageUrl(urlOf(img)) ? 'img' : 'blob');
    const ent = { img, kind: k, src: srcKeyOf(img, k), sib: null, phase: 'idle', btn: mk('div', 'btn'), st: null, stTimer: null, req: null, handle: null, my: 0, swap: null, blob: null, ov: null };
    if (k === 'canvas') Object.assign(ent, { cw: img.width, ch: img.height, sig: null, sigAt: 0 });
    if (k === 'tab') Object.assign(ent, { sig: null, crop: null, tabAsk: false, sent: false });
    ent.btn.setAttribute('role', 'button');
    ent.btn.addEventListener('pointerdown', g(stop, 'img-press'));
    ent.btn.addEventListener('mousedown', g(stop, 'img-press'));
    ent.btn.addEventListener('click', g((e) => {
      stop(e);
      if (e.isTrusted !== true || ents.get(img) !== ent || ent.phase === 'loading') return;
      if (ent.phase === 'done') return void restore(ent);
      ent.from = 'click';
      activate(ent);
    }, 'img-click'));
    ent.btn.addEventListener('pointerenter', g(() => { onBtn = ent; cancelHide(); }, 'img-enter'));
    ent.btn.addEventListener('pointerleave', g(() => { onBtn = null; }, 'img-leave'));
    ent.onLoad = g(() => check(ent), 'img-load');
    img.addEventListener('load', ent.onLoad);
    rootEl.appendChild(ent.btn);
    ents.set(img, ent);
    label(ent);
    place(ent);
    return ent;
  }

  function srcKeyOf(el, kind) {
    if (kind === 'canvas' || kind === 'tab') return '';
    if (kind === 'bg') { const cs = computed(el); return cs ? String(cs.backgroundImage || '') : ''; }
    return urlOf(el);
  }

  function srcChanged(ent, force) {
    const el = ent.img;
    if (ent.kind === 'tab') {
      if (!ent.crop) return false;
      if (ent.limChanged) return true;
      if (el.width !== ent.cw || el.height !== ent.ch) return true;
      const r = el.getBoundingClientRect();
      return Math.abs(r.width - ent.bw) > TAB_FULL_TOL || Math.abs(r.height - ent.bh) > TAB_FULL_TOL;
    }
    if (ent.kind !== 'canvas') return srcKeyOf(el, ent.kind) !== ent.src;
    if (el.width !== ent.cw || el.height !== ent.ch) return true;
    if (ent.phase === 'idle' || !ent.sig) return false;
    const now = performance.now();
    if (!force && now - ent.sigAt < PAGE_SIG_MS) return false;
    ent.sigAt = now;
    let s = null;
    try { s = sigOf(el); } catch (_) { s = null; }
    return pageSigChanged(s, ent.sig);
  }

  function stop(e) {
    e.preventDefault();
    e.stopPropagation();
  }

  function label(ent) {
    const lang = uiLang();
    const done = ent.phase === 'done';
    ent.btn.textContent = done ? (lang === 'en' ? '↺' : '原') : (lang === 'en' ? 'T' : (lang === 'ja' ? '訳' : '譯'));
    ent.btn.classList[ent.phase === 'loading' || ent.joining ? 'add' : 'remove']('ld');
    ent.btn.setAttribute('title', t(done ? 'imgOriginal' : 'imgTranslate', lang));
  }

  function drop(ent, why) {
    if (ents.get(ent.img) !== ent) return;
    followForget(ent, why);
    const unsent = tabUnsent(ent);
    ents.delete(ent.img);
    refDrop(ent);
    if (onBtn === ent) onBtn = null;
    ent.my = -1;
    for (const h of [ent.req, ent.handle]) if (h && typeof h.abort === 'function') h.abort();
    undoSwap(ent);
    if (!ents.size) joinRecs = [];
    clearTimeout(ent.stTimer);
    ent.img.removeEventListener('load', ent.onLoad);
    for (const el of [ent.btn, ent.st]) if (el) el.remove();
    if (why) diag('img-clear', { why, phase: ent.phase });
    watchTab();
    if (unsent) tabMaybeStop();
  }

  function clearAll(why) {
    tabVoid(why || 'clear');
    cancelHide();
    hovered = null;
    for (const ent of [...ents.values()]) drop(ent, why);
    if (transport) transport.reset();
    homeSync();
  }

  function check(ent) {
    if (ent.img.isConnected === false) return drop(ent, 'removed');
    const page = ent.kind === 'canvas' || ent.kind === 'bg' || ent.kind === 'tab';
    if (ent.phase === 'done' ? swapChanged(ent) : srcChanged(ent)) return drop(ent, ent.phase === 'done' && !page ? 'site' : 'swapped');
    if (ent.phase !== 'done' || ent.ov || ent.joining || hovered === ent.img || ent.st || onBtn === ent) place(ent);
  }

  function wake() {
    if (!loopRaf && (ents.size || follow) && raf) loopRaf = raf(g(tick, 'img-tick'));
  }

  function tick(ts) {
    loopRaf = 0;
    if (navCheck()) return;
    homeSync();
    for (const ent of [...ents.values()]) check(ent);
    joinTick();
    if (!ents.size) homeSync();
    watchTab();
    if (tab && tab.lim) limRound(tab, frameNow(ts));
    else followTick();
    wake();
  }

  function navCheck() {
    const k = pageKey();
    if (k === page) return false;
    page = k;
    followPend = null;
    blindAsk = null;
    joinTurns = new WeakMap();
    joinShuns = [];
    clearAll('nav');
    if (follow) {
      if (!followHere()) followEnd('nav');
      else {
        follow.seen = new WeakMap();
        follow.last = new WeakMap();
        follow.navLeft = 2;
        follow.misses = 0;
        wake();
      }
    }
    return true;
  }

  function followHere() {
    const vw = finiteOr(win.innerWidth, 0);
    const vh = finiteOr(win.innerHeight, 0);
    return [...follow.anchors].some((el) => el.isConnected !== false && followShown(el) && !!followClip(el, vw, vh));
  }

  function tipCenter(c, size, view) {
    if (!(size > 0 && view > 0)) return c;
    const edge = size / 2 + 8;
    return edge * 2 > view ? view / 2 : Math.min(view - edge, Math.max(edge, c));
  }

  function place(ent) {
    const img = ent.img;
    const cs = computed(img);
    const sib = ent.sib || (ent.kind === 'img' ? bgSibling(img, cs) : null);
    const box = (sib || img).getBoundingClientRect();
    const vw = finiteOr(win.innerWidth, 0);
    const vh = finiteOr(win.innerHeight, 0);
    const { left: l, top: t, right: rr, bottom: bb } = clipBoxOf(sib || img, box, sib ? computed(sib) : cs);
    const vis = rr > l && bb > t && rr > 0 && bb > 0 && l < vw && t < vh;
    const within = home.holds(img);
    const under = home.inside() && !within;
    const on = vis && (!under || hovered === img) && (ent.phase === 'loading' || !!ent.joining || hovered === img || !!ent.st);
    const [bl, bt] = spotAt(within && on ? freeSpot(ent, l, t, rr, bb, vw, vh) : 0, l, t, rr, bb, vw, vh);
    show(ent.btn, on);
    px(ent.btn, 'left', bl);
    px(ent.btn, 'top', bt);
    if (ent.st) {
      show(ent.st, vis && !under);
      const size = ent.st.getBoundingClientRect();
      const de = doc.compatMode === 'BackCompat' ? null : doc.documentElement;
      px(ent.st, 'left', tipCenter((Math.max(l, 0) + Math.min(rr, vw)) / 2, size.width, finiteOr(de && de.clientWidth, 0) || vw));
      px(ent.st, 'top', tipCenter((Math.max(t, 0) + Math.min(bb, vh)) / 2, size.height, finiteOr(de && de.clientHeight, 0) || vh));
    }
    if (ent.ov) placeOverlay(ent, cs, sib ? null : box, { left: l, top: t, right: rr, bottom: bb }, vis && !under, vw, vh);
  }

  function spotAt(i, l, t, rr, bb, vw, vh) {
    return [i < 2 ? Math.min(rr, vw) - 32 : Math.max(l, 0) + 6, i % 2 ? Math.min(bb, vh) - 32 : Math.max(t, 0) + 6];
  }

  // 燈箱裡「譯」蓋得過網站的工具列：這個角被可點的東西擋住才換，換過就不搬回（plans/yakuru-hosts-in-dialogs.md 步驟 4）
  function freeSpot(ent, l, t, rr, bb, vw, vh) {
    const box = home.boxOf(ent.img);
    const at = [l, t, rr, bb, vw, vh].map(Math.round).join(',');
    const now = performance.now();
    const s = ent.spot || (ent.spot = { i: spotOfBox.get(box) || 0, bad: new Set(), at, seen: at, when: -Infinity });
    const still = s.seen === at;
    s.seen = at;
    if (onBtn === ent || !still || now - s.when < IMG_SPOT_MS) return s.i;
    s.when = now;
    if (s.at !== at || s.bad.size >= IMG_SPOTS) s.bad.clear();
    s.at = at;
    while (s.bad.size < IMG_SPOTS && spotBlocked(ent.img, spotAt(s.i, l, t, rr, bb, vw, vh))) {
      s.bad.add(s.i);
      s.i = [0, 1, 2, 3].find((i) => !s.bad.has(i)) || 0;
    }
    spotOfBox.set(box, s.i);
    return s.i;
  }

  function spotBlocked(img, [x, y]) {
    const root = home.rootOf(img);
    return [[13, 13], [2, 2], [24, 2], [2, 24], [24, 24]].some(([dx, dy]) => {
      let list = [];
      try { list = root.elementsFromPoint(x + dx, y + dy) || []; } catch (_) { list = []; }
      for (const el of list) {
        if (/^yakuru-/.test(el.id)) continue;
        if (el === img || el.contains(img)) return false;
        for (let n = el; n && n.nodeType === 1 && !n.contains(img); n = n.parentNode) if (home.actsOnClick(n)) return true;
      }
      return false;
    });
  }

  function clipBoxOf(el, box, cs) {
    let [l, t, rr, bb] = [box.left, box.top, box.right, box.bottom];
    let pos = (cs || {}).position;
    for (let n = el.parentNode, d = 0; n && n.nodeType === 1 && n !== doc.body && d < 64; d++, n = n.parentNode) {
      const s = computed(n) || {};
      const cb = pageContainingBlock(s);
      const np = s.position || 'static';
      if (pos === 'fixed' ? !cb : (pos === 'absolute' && np === 'static' && !cb)) continue;
      pos = np;
      const ox = /^(hidden|auto|scroll|clip)$/.test(s.overflowX);
      const oy = /^(hidden|auto|scroll|clip)$/.test(s.overflowY);
      if (!ox && !oy) continue;
      const a = n.getBoundingClientRect();
      if (ox) [l, rr] = [Math.max(l, a.left), Math.min(rr, a.right)];
      if (oy) [t, bb] = [Math.max(t, a.top), Math.min(bb, a.bottom)];
    }
    return { left: l, top: t, right: rr, bottom: bb };
  }

  function placeOverlay(ent, cs, box, clip, vis, vw, vh) {
    const ov = ent.ov;
    const img = ent.img;
    const hide = () => show(ov.canvas, false);
    if (!box || !vis || !cs || cs.display === 'none' || cs.visibility === 'hidden' || !ensureHost()) return hide();
    if (!(opacityChain(img) > 0)) return hide();
    const { kx, ky } = boxScale(img, box);
    const fit = fitOf(ent, cs);
    if (!fit) return hide();
    const lay = imageCanvasLayout(imageContentBox(box, cs, kx, ky), clip, vw, vh, fit.nw || ov.bitmap.width, fit.nh || ov.bitmap.height,
      fit.fit, fit.pos, kx, ky);
    if (!lay) return hide();
    const r1 = (v) => Math.round(v * 10) / 10;
    const at = [r1(lay.left), r1(lay.top), r1(lay.width), r1(lay.height)].join(',');
    if (animMoved(ov, lay) || !ov.occ || ov.occ.gen !== occGen || ov.occ.at !== at) ov.occ = { gen: occGen, at, holes: occluders(img, lay, ent.unhit === true) };
    const holes = ov.occ.holes;
    if (!holes) return hide();
    const c = ov.canvas;
    px(c, 'left', lay.left);
    px(c, 'top', lay.top);
    px(c, 'width', lay.width);
    px(c, 'height', lay.height);
    const dpr = Math.min(4, Math.max(1, finiteOr(win.devicePixelRatio, 1)));
    const pw = Math.max(1, Math.round(lay.width * dpr));
    const ph = Math.max(1, Math.round(lay.height * dpr));
    const sx = pw / lay.width;
    const sy = ph / lay.height;
    const cut = holes.map((h) => [Math.floor((h.left - lay.left) * sx), Math.floor((h.top - lay.top) * sy),
      Math.ceil((h.right - lay.left) * sx), Math.ceil((h.bottom - lay.top) * sy)]);
    const key = [pw, ph, r1(lay.dx), r1(lay.dy), r1(lay.dw), r1(lay.dh), ...cut.map((h) => h.join(','))].join('|');
    if (key !== ov.key) {
      try {
        c.width = pw;
        c.height = ph;
        ov.ctx.clearRect(0, 0, pw, ph);
        ov.ctx.drawImage(ov.bitmap, lay.dx * sx, lay.dy * sy, lay.dw * sx, lay.dh * sy);
        for (const h of cut) ov.ctx.clearRect(h[0], h[1], h[2] - h[0], h[3] - h[1]);
      } catch (_) {
        diag('img-canvas', { ok: false, where: 'draw' });
        return idle(ent, 'imgBlocked');
      }
      ov.key = key;
    }
    show(c, !ent.held);
    return undefined;
  }

  function boxScale(el, box) {
    const ow = finiteOr(el.offsetWidth, 0);
    const oh = finiteOr(el.offsetHeight, 0);
    return { kx: ow > 0 && box.width > 0 ? box.width / ow : 1, ky: oh > 0 && box.height > 0 ? box.height / oh : 1 };
  }

  function fitOf(ent, cs) {
    const el = ent.img;
    if (ent.kind === 'tab') return { nw: ent.nw, nh: ent.nh, fit: 'fill', pos: '50% 50%' };
    if (ent.kind === 'canvas') return { nw: el.width, nh: el.height, fit: cs.objectFit, pos: cs.objectPosition };
    if (ent.kind === 'bg') {
      const b = pageBgSource(cs);
      return b ? { nw: ent.nw, nh: ent.nh, fit: b.fit, pos: b.pos } : null;
    }
    return { nw: el.naturalWidth, nh: el.naturalHeight, fit: cs.objectFit, pos: cs.objectPosition };
  }

  function opacityChain(img) {
    let a = 1;
    for (let n = img, d = 0; n && n.nodeType === 1 && d < 64; d++, n = n.parentNode) {
      const s = computed(n);
      const o = s ? finiteOr(parseFloat(s.opacity), 1) : 1;
      a *= Math.max(0, Math.min(1, o));
      if (n === doc.body) break;
    }
    return a;
  }

  function occluders(img, lay, unhit) {
    const [L, T] = [lay.left, lay.top];
    const [R, B] = [L + lay.width, T + lay.height];
    const count = (len, step) => { const span = len - 2 * Math.min(2, len / 2); return span > 0 ? Math.max(2, Math.ceil(span / step) + 1) : 1; };
    const axis = (a, len, n) => {
      const inset = Math.min(2, len / 2);
      const span = len - 2 * inset;
      return n > 1 && span > 0 ? Array.from({ length: n }, (_, i) => a + inset + (span * i) / (n - 1)) : [a + len / 2];
    };
    let step = IMG_OCC_STEP_PX;
    while (count(lay.width, step) * count(lay.height, step) > IMG_OCC_MAX_POINTS) step += 1;
    const xs = axis(L, lay.width, count(lay.width, step));
    const ys = axis(T, lay.height, count(lay.height, step));
    const seen = new Set();
    const holes = [];
    for (const y of ys) {
      for (const x of xs) {
        let list = [];
        try { list = doc.elementsFromPoint(x, y) || []; } catch (_) { list = []; }
        if (unhit && Array.prototype.indexOf.call(list, img) === -1) continue;
        for (let i = 0; i < list.length && i < 12; i++) {
          const el = list[i];
          if (!el || /^yakuru-/.test(el.id)) continue;
          if (el !== img && typeof el.contains === 'function' && el.contains(img)) continue;
          if (el === img) break;
          const cs = computed(el);
          if (cs && String(cs.opacity) === '0') continue;
          if (!(tagOf(el) === 'IMG' || opaque(el, cs) || (cs && cs.backdropFilter && cs.backdropFilter !== 'none'))) continue;
          if (!seen.has(el)) {
            seen.add(el);
            const r = el.getBoundingClientRect();
            const h = { left: Math.max(L, r.left), top: Math.max(T, r.top), right: Math.min(R, r.right), bottom: Math.min(B, r.bottom) };
            if (h.left <= L && h.top <= T && h.right >= R && h.bottom >= B) return null;
            if (h.right > h.left && h.bottom > h.top) holes.push(h);
          }
          break;
        }
      }
    }
    return holes;
  }

  function tipMs(ent, keys, min) {
    const max = keys.some((k) => IMG_LONG_TIPS.includes(k)) ? IMG_LONG_TIP_MAX_MS : IMG_TIP_MAX_MS;
    return Math.min(max, Math.max(min, ent.st.textContent.length * 70));
  }

  function setStatus(ent, key, loading, params) {
    clearTimeout(ent.stTimer);
    ent.stTimer = null;
    if (!key) {
      if (ent.st) ent.st.remove();
      ent.st = null;
      return;
    }
    if (!ent.st) ent.st = rootEl.appendChild(mk('div', 'st'));
    ent.st.classList[loading ? 'add' : 'remove']('ld');
    ent.st.textContent = [].concat(key).map((k) => t(k, uiLang(), params)).join('\n');
  }

  function idle(ent, key) {
    ent.phase = 'idle';
    ent.auto = false;
    ent.req = null;
    ent.handle = null;
    undoSwap(ent);
    label(ent);
    setStatus(ent, key || null, false);
    if (key) {
      ent.stTimer = setTimeout(g(() => { setStatus(ent, null); idle(ent); }, 'img-tip'), tipMs(ent, [].concat(key), IMG_FAIL_MIN_MS));
    }
    if (!key && hovered !== ent.img) drop(ent);
    else place(ent);
    watchTab();
  }

  function restore(ent) {
    diag('img-toggle', { to: 'original' });
    joinShun(ent, true);
    joinLeave(ent, () => idle(ent));
  }

  function activate(ent) {
    const my = ++seq;
    ent.my = my;
    ent.phase = 'loading';
    if (ent.from !== 'join') {
      joinRetry(ent);
      joinShun(ent, false);
    }
    if (ent.from === 'click' || ent.from === 'page') joinTurns.delete(ent.img);
    if (ent.kind === 'tab') {
      refDrop(ent);
      Object.assign(ent, { crop: null, sent: false, held: false, peeking: false, shownAt: 0, peekN: 0, limOkAt: 0, limOkSince: 0, keptAt: 0, limChanged: false });
    }
    setStatus(ent, 'imgWorking', true);
    label(ent);
    place(ent);
    watchTab();
    const box = ent.img.getBoundingClientRect();
    diag('img-trigger', { w: Math.round(box.width), h: Math.round(box.height) });
    callHost(loaderHost, 'notifyPlayerOpen');
    if (!pairedOrigin() || readCredential() === '') return idle(ent, 'notPaired');
    ent.req = imgRequest('GET', '/api/settings', undefined, REQUEST_TIMEOUT_MS, (r) => {
      if (ent.my !== my) return;
      ent.req = null;
      const out = settingsOutcome({ hasCredential: true, status: r.status, failure: r.failure, json: r.json });
      diag('img-settings', { ok: out.ok, status: Number(r.status) || 0, issue: out.ok ? null : out.issue });
      if (!out.ok) { idle(ent, out.issue); followUnsure('settings'); return undefined; }
      const settings = r.json.settings;
      view = imageSettingsView(settings);
      try { putStored(SETTINGS_CACHE_KEY, toJson(settingsCacheFrom(settings))); } catch (_) { }
      try { const ui = uiLangToStore(settings, readStored('uiLang', '')); if (ui) putStored('uiLang', ui); } catch (_) { }
      const can = noteContent(r.json.meta);
      joinOn = isObj(r.json.meta) && r.json.meta.imageJoin === true;
      followSettings(ent);
      if (!view.known) return idle(ent, 'serverOutdated');
      if (view.enabled === false) return idle(ent, 'imgOff');
      if (siteDisabled(location.hostname, view.disabledSites)) return idle(ent);
      if (ent.kind !== 'img' && can !== '1') return idle(ent, 'serverOutdated');
      if (navCheck()) return;
      check(ent);
      if (ents.get(ent.img) !== ent) return;
      const page = ent.kind === 'canvas' || ent.kind === 'bg' || ent.kind === 'tab';
      if (!(page ? pageEligible(ent.img, ent.kind === 'bg' ? 'bg' : 'canvas') : eligible(ent.img))) return idle(ent);
      send(ent, my);
    });
  }

  function ticketSend(body, opts) {
    if (!transport) {
      transport = createTicketTransport({
        request: (path, body, timeoutMs, cb) => imgRequest('POST', path, body, timeoutMs, cb),
        setTimer: (fn, ms) => setTimeout(g(fn, 'img-ticket-timer'), ms),
        clearTimer: (h) => clearTimeout(h),
        now: () => performance.now(),
        onDiag: (event, data) => diag('img-ticket', data),
        submitPath: IMAGE_SUBMIT_PATH,
        pollPath: IMAGE_POLL_PATH,
        resultField: 'result',
        validResult: isObj,
        flushDrops: true,
      });
    }
    return transport.send(body, opts);
  }

  function send(ent, my) {
    const live = () => ent.my === my && ents.get(ent.img) === ent && !navCheck();
    const body = noProto();
    body.targetLang = view.targetLang;
    body.pageOrigin = location.origin;
    body.maxBlocks = IMAGE_MAX_BLOCKS;
    body.fallbackNotice = true;
    if (ent.kind === 'img') {
      ent.sib = bgSibling(ent.img, computed(ent.img));
      body.url = imageRequestUrl(ent.src);
      followSaw(ent, ent.src);
      return post(ent, body, live);
    }
    const t0 = performance.now();
    (ent.kind === 'tab' ? tabCapture(ent, live) : capture(ent)).then(g((cap) => {
      if (!live()) { if (cap && cap.ref) release(cap.ref); return; }
      if (cap.issue) {
        diag('img-capture', { ok: false, kind: ent.kind, issue: cap.issue });
        if (cap.issue === 'imgTabPartly' && ent.auto && follow) { follow.seen.delete(ent.img); return idle(ent); }
        return idle(ent, cap.issue);
      }
      if (ent.kind === 'canvas') { ent.sig = cap.sig; ent.sigAt = performance.now(); }
      if (ent.kind === 'bg') { ent.nw = cap.nw; ent.nh = cap.nh; }
      if (joinable(ent)) ent.cap = { mediaType: 'image/jpeg', base64: cap.b64, w: cap.w };
      if (ent.kind === 'tab') {
        const lim = cap.via === 'lim';
        Object.assign(ent, { sig: cap.sig, crop: cap.crop, at: cap.at, nw: cap.w, nh: cap.h, bw: cap.at.width, bh: cap.at.height, cw: cap.cw, ch: cap.ch,
          sigVia: cap.via, xSame: null, limOkAt: lim ? performance.now() : 0, limOkSince: lim ? finiteOr(cap.since, 0) : 0, limChanged: false });
        refKeep(ent, cap.ref || null);
      }
      followSaw(ent, ent.kind === 'canvas' || ent.kind === 'tab' ? cap.sig : ent.src);
      diag('img-capture', { ok: true, kind: ent.kind, w: cap.w, h: cap.h, bytes: cap.bytes, q: cap.q, ms: Math.round(performance.now() - t0), via: cap.via });
      body.imageBase64 = cap.b64;
      body.mediaType = 'image/jpeg';
      return post(ent, body, live);
    }, 'img-capture'), g(() => {
      if (!live()) return;
      diag('img-capture', { ok: false, kind: ent.kind, issue: 'error' });
      idle(ent, 'imgPageUnreadable');
    }, 'img-capture'));
    return undefined;
  }

  function post(ent, body, live) {
    const t0 = performance.now();
    if (joinStacked(ent)) body.stacked = true;
    if (ent.kind === 'tab') ent.sent = true;
    ent.handle = ticketSend(body, { urgent: true, deadlineMs: view.timeoutMs });
    const slow = (delay, sec) => {
      ent.stTimer = setTimeout(g(() => {
        if (!live() || ent.phase !== 'loading') return;
        const shown = Math.max(sec, Math.floor((performance.now() - t0) / 1000));
        setStatus(ent, 'imgSlow', true, { sec: shown });
        place(ent);
        slow(IMG_SLOW_STEP_MS, shown + IMG_SLOW_STEP_MS / 1000);
      }, 'img-slow'), delay);
    };
    slow(IMG_SLOW_MS, IMG_SLOW_MS / 1000);
    ent.handle.promise.then(g((v) => {
      if (!live()) return;
      clearTimeout(ent.stTimer);
      ent.stTimer = null;
      const res = validateImageResult(v.result);
      const partial = !!res && res.partial === true;
      diag('img-result', { ok: !!res, ms: Math.round(performance.now() - t0), blocks: res ? res.blocks.length : null, cached: v.cached === true, partial, ...(v.fallback ? { fallback: v.fallback } : {}) });
      if (!res) return idle(ent, 'selFailed');
      const borrowed = [fallbackNoteKey(v.fallback)].filter(Boolean);
      if (joinable(ent)) {
        Object.assign(ent, { seam: res.seam || null, partial, missedOther: finiteOr(res.missedOther, 0), borrowed, pull: ent.from === 'click' || (ent.from === 'page' && !follow) });
        // blob 圖換上譯圖就讀不到原本的畫面，鄰圖標了可能跨縫時還要送它，留著（plans/yakuru-webtoon-join.md〈設計一〉第 9 節）
        if (!ent.seam && ent.kind !== 'blob' && !joinsOf(ent).length) ent.cap = null;
      }
      if (!res.blocks.length) {
        const tip = [partial ? 'imgPartial' : 'imgNoText', ...borrowed];
        return joinable(ent) && (ent.seam || joinsOf(ent).length) ? joinWait(ent, tip) : idle(ent, tip);
      }
      if (!res.rendered) return idle(ent, 'serverOutdated');
      ent.handle = null;
      swapIn(ent, res, live, [...(partial ? ['imgPartial'] : []), ...borrowed]);
    }, 'img-result'), g((err) => {
      if (!live()) return;
      const e = isObj(err) ? err : {};
      diag('img-result', { ok: false, ms: Math.round(performance.now() - t0), kind: e.kind || null, status: e.status || 0, code: e.code || null });
      const key = imageOutcome(e);
      idle(ent, IMG_TIP_KEYS[key] || key);
    }, 'img-result'));
  }

  function blobOf(rendered) {
    try {
      if (typeof Blob !== 'function' || typeof atob !== 'function') return null;
      const bin = atob(rendered.base64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      return new Blob([bytes], { type: rendered.mediaType });
    } catch (_) { return null; }
  }

  function candidates(rendered, blob) {
    const out = [];
    try {
      if (blob && typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') out.push({ url: URL.createObjectURL(blob), blob: true });
    } catch (_) { }
    out.push({ url: `data:${rendered.mediaType};base64,${rendered.base64}`, blob: false });
    return out;
  }

  function revoke(u) {
    try { URL.revokeObjectURL(u); } catch (_) { }
  }

  function probe(u, cb) {
    const im = doc.createElement('img');
    let settled = false;
    let timer = null;
    const finish = g((ok) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      cb(ok, im);
    }, 'img-probe');
    timer = setTimeout(() => finish(false), IMG_PROBE_MS);
    im.setAttribute('src', u);
    if (typeof im.decode === 'function') im.decode().then(() => finish(true), () => finish(false));
    else {
      im.addEventListener('load', () => finish(true));
      im.addEventListener('error', () => finish(false));
    }
  }

  function swapIn(ent, res, live, notes) {
    const blob = blobOf(res.rendered);
    if (joinable(ent)) ent.base = blob;
    const t0 = performance.now();
    if (ent.kind === 'canvas' || ent.kind === 'bg' || ent.kind === 'tab') {
      if (makeBitmap && blob) return swapCanvas(ent, res, blob, live, t0, 0, notes);
      diag('img-swap', { ok: false, tried: 0, kind: 'canvas' });
      return idle(ent, 'imgBlocked');
    }
    const list = candidates(res.rendered, blob);
    const next = (i) => {
      if (i >= list.length) {
        if (!ent.sib && makeBitmap && blob) return swapCanvas(ent, res, blob, live, t0, list.length, notes);
        diag('img-swap', { ok: false, tried: list.length });
        return idle(ent, 'imgBlocked');
      }
      const c = list[i];
      probe(c.url, (ok, im) => {
        const alive = live();
        if (c.blob && (!ok || !alive)) revoke(c.url);
        if (!alive) { for (const rest of list.slice(i + 1)) if (rest.blob) revoke(rest.url); return; }
        if (!ok) return next(i + 1);
        for (const rest of list.slice(i + 1)) if (rest.blob) revoke(rest.url);
        applySwap(ent, { ...c, im }, res.width, notes);
        diag('img-swap', { ok: true, kind: c.blob ? 'blob' : 'data', ms: Math.round(performance.now() - t0) });
      });
    };
    next(0);
  }

  function closeBitmap(bmp) {
    try { if (bmp && typeof bmp.close === 'function') bmp.close(); } catch (_) { }
  }

  function swapCanvas(ent, res, blob, live, t0, tried, notes) {
    const valid = () => !dead && live() && ent.phase === 'loading' && ent.img.isConnected !== false;
    const moved = g(() => { if (srcChanged(ent, true)) { drop(ent, 'swapped'); return true; } return false; }, 'img-canvas-check');
    const fail = g(() => {
      diag('img-swap', { ok: false, tried, kind: 'canvas' });
      idle(ent, 'imgBlocked');
    }, 'img-canvas-fail');
    if (!valid() || moved()) return undefined;
    const onOk = (bmp) => {
      try {
        if (!valid() || moved()) return closeBitmap(bmp);
        if (bmp && bmp.width > 0 && bmp.height > 0 && ensureHost()) {
          const canvas = mk('canvas', 'ov');
          const ctx = typeof canvas.getContext === 'function' ? canvas.getContext('2d') : null;
          if (ctx) {
            applyCanvas(ent, canvas, ctx, bmp, notes);
            if (ent.ov && ent.ov.bitmap === bmp) diag('img-swap', { ok: true, kind: 'canvas', ms: Math.round(performance.now() - t0) });
            return undefined;
          }
        }
      } catch (_) { }
      if (!(ent.ov && ent.ov.bitmap === bmp)) closeBitmap(bmp);
      return fail();
    };
    const onFail = () => {
      try {
        if (!valid() || srcChanged(ent, true)) { if (!dead) diag('img-bitmap', { ok: false, stale: true }); return; }
      } catch (_) { return; }
      fail();
    };
    const decoded = Promise.resolve().then(() => makeBitmap(blob));
    if (ent.kind !== 'tab') return void decoded.then(onOk, onFail);
    const after = g((r) => {
      if (!valid()) return undefined;
      if (r === 'changed') return drop(ent, 'swapped');
      return idle(ent, r);
    }, 'img-tab-recheck');
    decoded.then((bmp) => tabRecheck(ent, valid).then((r) => {
      if (r === 'same') return onOk(bmp);
      closeBitmap(bmp);
      return after(r);
    }, () => { closeBitmap(bmp); return after('imgPageUnreadable'); }), onFail);
    return undefined;
  }

  function applySwap(ent, c, fileW, notes) {
    const items = [];
    const setAttr = (el, name, value) => {
      const had = el.hasAttribute(name);
      const old = el.getAttribute(name);
      if (value === null) {
        if (!had) return;
        el.removeAttribute(name);
      } else el.setAttribute(name, value);
      items.push({ el, name, had, old, wrote: el.getAttribute(name) });
    };
    if (ent.sib) {
      const s = ent.sib.style;
      const old = s.getPropertyValue('background-image');
      const pri = s.getPropertyPriority('background-image');
      s.setProperty('background-image', cssUrlOf(c.url), 'important');
      items.push({ el: ent.sib, prop: 'background-image', had: old !== '', old, pri, wrote: s.getPropertyValue('background-image') });
    } else {
      const img = ent.img;
      const pic = img.parentNode && tagOf(img.parentNode) === 'PICTURE' ? img.parentNode : null;
      if (pic) for (const s of [...pic.children]) if (tagOf(s) === 'SOURCE') setAttr(s, 'srcset', null);
      const d = imageDensity(fileW, img.naturalWidth);
      ent.density = d;
      setAttr(img, 'srcset', d === 1 ? null : `${c.url} ${d}x`);
      setAttr(img, 'sizes', null);
      setAttr(img, 'src', c.url);
    }
    ent.swap = items;
    ent.blob = c.blob ? c.url : null;
    if (joinable(ent) && !ent.faces) ent.faces = new Map([['', c]]);
    finishDone(ent, notes);
  }

  const OCC_DOC = Object.freeze(['mouseover', 'mouseout']);
  const ANIM_START = Object.freeze(['transitionrun', 'animationstart']);
  const ANIM_END = Object.freeze(['transitionend', 'transitioncancel', 'animationend', 'animationcancel']);
  const OCC_OPTS = { capture: true, passive: true };
  const onOcc = g(() => { occGen++; }, 'img-occ');
  const onAnimStart = g((e) => {
    const el = e && e.target;
    if (el && el.nodeType === 1 && !/^yakuru-/.test(el.id)) anim.set(el, (anim.get(el) || 0) + 1);
  }, 'img-anim');
  const onAnimEnd = g((e) => {
    const el = e && e.target;
    const n = anim.get(el);
    if (!n) return;
    if (n > 1) anim.set(el, n - 1);
    else { anim.delete(el); occGen++; }
  }, 'img-anim');

  function animMoved(ov, lay) {
    const prev = ov.animOver || null;
    if (!anim.size && !prev) return false;
    const now = new Set();
    let need = false;
    for (const el of [...anim.keys()]) {
      if (el.isConnected === false) {
        anim.delete(el);
        if (prev && prev.has(el)) need = true;
        continue;
      }
      const r = el.getBoundingClientRect();
      if (r.right > lay.left && r.left < lay.left + lay.width && r.bottom > lay.top && r.top < lay.top + lay.height) {
        now.add(el);
        need = true;
      } else if (prev && prev.has(el)) need = true;
    }
    if (prev) for (const el of prev) if (!now.has(el) && !anim.has(el)) need = true;
    ov.animOver = now.size ? now : null;
    return need;
  }
  function watchOcc() {
    const want = [...ents.values()].some((e) => !!e.ov);
    if (want === occOn) return;
    occOn = want;
    occGen++;
    const op = want ? 'addEventListener' : 'removeEventListener';
    if (want) {
      try {
        if (!occMo && Observer) occMo = new Observer(onOcc);
        if (occMo) occMo.observe(doc, { childList: true, attributes: true, subtree: true });
      } catch (_) { }
    } else {
      try { if (occMo) occMo.disconnect(); } catch (_) { }
      anim.clear();
    }
    win[op]('scroll', onOcc, OCC_OPTS);
    win[op]('resize', onOcc, { passive: true });
    for (const type of OCC_DOC) doc[op](type, onOcc, OCC_OPTS);
    for (const type of ANIM_START) doc[op](type, onAnimStart, OCC_OPTS);
    for (const type of ANIM_END) doc[op](type, onAnimEnd, OCC_OPTS);
  }

  function applyCanvas(ent, canvas, ctx, bitmap, notes) {
    const img = ent.img;
    let snap = null;
    if (tagOf(img) === 'IMG') {
      const pic = img.parentNode && tagOf(img.parentNode) === 'PICTURE' ? img.parentNode : null;
      snap = [];
      if (pic) for (const s of [...pic.children]) if (tagOf(s) === 'SOURCE') snap.push({ el: s, name: 'srcset', val: s.getAttribute('srcset') });
      for (const name of ['src', 'srcset']) snap.push({ el: img, name, val: img.getAttribute(name) });
    }
    show(canvas, false);
    rootEl.appendChild(canvas);
    ent.ov = { canvas, ctx, bitmap, key: '', snap, occ: null };
    watchOcc();
    finishDone(ent, notes);
  }

  function finishDone(ent, notes) {
    ent.phase = 'done';
    setStatus(ent, null);
    showNotes(ent, joinable(ent) ? joinNotes(ent, notes) : notes);
    label(ent);
    place(ent);
  }

  function showNotes(ent, notes) {
    ent.notes = notes.join();
    if (!notes.length) return;
    setStatus(ent, notes, false);
    ent.stTimer = setTimeout(g(() => { setStatus(ent, null); place(ent); }, 'img-partial'), tipMs(ent, notes, IMG_PARTIAL_MS));
  }

  const currentOf = (it) => (it.prop ? it.el.style.getPropertyValue(it.prop) : it.el.getAttribute(it.name));

  function swapChanged(ent) {
    if (ent.ov) return srcChanged(ent) || (!!ent.ov.snap && ent.ov.snap.some((it) => it.el.isConnected === false || it.el.getAttribute(it.name) !== it.val));
    if (ent.sib && (urlOf(ent.img) !== ent.src || ent.img.previousElementSibling !== ent.sib)) return true;
    return (ent.swap || []).some((it) => it.el.isConnected === false || currentOf(it) !== it.wrote);
  }

  function undoSwap(ent) {
    if (ent.ov) {
      const ov = ent.ov;
      ent.ov = null;
      try { ov.canvas.remove(); } catch (_) { }
      closeBitmap(ov.bitmap);
      if (ov.base && ov.base !== ov.bitmap) { closeBitmap(ov.base); release(ov.bitmap); }
      watchOcc();
    }
    const items = ent.swap || [];
    ent.swap = null;
    for (let i = items.length - 1; i >= 0; i--) {
      const it = items[i];
      if (currentOf(it) !== it.wrote) continue;
      if (it.prop) {
        if (it.had) it.el.style.setProperty(it.prop, it.old, it.pri);
        else it.el.style.removeProperty(it.prop);
      } else if (it.had) it.el.setAttribute(it.name, it.old);
      else it.el.removeAttribute(it.name);
    }
    if (ent.blob) revoke(ent.blob);
    if (ent.faces) for (const f of ent.faces.values()) if (f.blob && f.url !== ent.blob) revoke(f.url);
    ent.blob = null;
    joinDrop(ent);
  }

  // ---- 條漫接圖（plans/yakuru-webtoon-join.md〈設計一〉）：單張翻完後，跨縫的對話框另開一件「接縫」，兩片補丁同時貼上 ----
  function joinable(ent) { return joinOn && !!makeBitmap && (ent.kind === 'img' || ent.kind === 'blob' || ent.kind === 'canvas') && !ent.sib; }
  function joinReady(ent) { return !!ent && (ent.phase === 'done' || ent.wait === true); }
  function joinSides(j) { return [j.above, j.below]; }
  function joinsOf(ent) { return [...joins].filter((j) => j.above.ent === ent || j.below.ent === ent); }
  // 接得起來、但鄰圖要等跟讀或使用者自己翻的：已經翻好的這張不轉圈，只有跨縫那塊的才繼續等（plans/yakuru-webtoon-join.md〈設計一〉第 6 節）
  function joinPending(ent) {
    return !!ent.waitNb || joinsOf(ent).some((j) => j.state !== 'on' && !(j.state === 'hold' && !j.pull && !ent.wait && joinSides(j).some((s) => !s.ent)));
  }
  function joinSoon() { joinNextAt = 0; }

  // 疊在底圖上的圖層，上緣、下緣各最多一片：接好的疊補丁；接好過、對面那張後來不是譯圖了的疊原文那片（ent.olds，底圖可能含單張照翻的半句；plans/yakuru-webtoon-join.md〈設計一〉第 9 節）。
  // now＝現在該疊的；all＝之後可能要換成的，組合都先備好，還原時才能在同一個同步區塊換上（plans/yakuru-webtoon-join.md〈設計一〉第 6 節）
  function joinOldOf(ent, side) { return (ent.olds && ent.olds[side]) || null; }
  function joinLayers(ent, extra) {
    return ['top', 'bottom'].map((side) => {
      const j = joinsOf(ent).find((x) => (x.state === 'on' || x === extra) && (side === 'top' ? x.below : x.above).ent === ent);
      const old = joinOldOf(ent, side);
      if (!j) return { now: old && !old.off ? old : null, all: old ? [old, null] : [null] };
      const s = side === 'top' ? j.below : j.above;
      const now = s.patch ? { id: String(j.id), at: s.patch, bmp: s.bmp } : null;
      return { now, all: now ? [now, s.obmp ? joinOrigOf(j, s) : null] : [null] };
    });
  }
  function joinSets(ent, extra) {
    const [top, bottom] = joinLayers(ent, extra);
    return top.all.flatMap((a) => bottom.all.map((b) => [a, b].filter(Boolean)));
  }
  function joinOrigOf(j, s) { return { id: `${j.id}o`, at: s.patch, bmp: s.obmp, mate: joinDescOf(joinMate(j, s)) }; }
  function joinDescOf({ el, kind, src, sig, cw, ch }) { return { el, kind, src, sig, cw, ch }; }
  function joinMate(j, s) { return s === j.above ? j.below : j.above; }
  function joinParts(ent) { return joinLayers(ent).map((x) => x.now).filter(Boolean); }
  function joinKey(parts) { return parts.map((p) => p.id).join('+'); }

  // 備圖中的組合可能還要用這張 → 等備完再關，提早關會讓另一條縫跟著失敗（plans/yakuru-webtoon-join.md〈設計一〉第 6 節）
  function joinClose(bmp) {
    if (bmp && joinPainting) joinTrash.push(bmp);
    else closeBitmap(bmp);
  }
  function joinOver() {
    joinPainting = false;
    for (const bmp of joinTrash.splice(0)) closeBitmap(bmp);
    joinSoon();
  }

  function joinForget(ent, side) {
    const old = joinOldOf(ent, side);
    if (!old) return false;
    joinClose(old.bmp);
    ent.olds[side] = null;
    return true;
  }

  function joinTrim(ent) {
    const ids = new Set(['', ...['top', 'bottom'].map((side) => (joinOldOf(ent, side) || { id: '' }).id), ...joinsOf(ent).flatMap((j) => [String(j.id), `${j.id}o`])]);
    for (const [key, f] of ent.faces ? [...ent.faces] : []) {
      if (f === ent.face || key.split('+').every((id) => ids.has(id))) continue;
      ent.faces.delete(key);
      if (f.blob) revoke(f.url);
      if (ent.blob === f.url) ent.blob = null;
    }
  }

  function joinSigOf(el) {
    if (joinTainted.has(el)) return null;
    try { return sigOf(el); } catch (e) {
      if (isSecurityError(e)) joinTainted.add(el);
      return null;
    }
  }

  function joinDesc(el) {
    const ent = ents.get(el);
    const act = ent && ent.phase !== 'idle' ? ent : null;
    if (act && !joinable(act)) return null;
    const kind = act ? act.kind : pageKindOf(el);
    if (kind === 'canvas') {
      const sig = (act && act.sig) || joinSigOf(el);
      return sig && !pageSigFlat(sig) ? { el, kind, src: '', sig, cw: el.width, ch: el.height } : null;
    }
    return kind === 'img' || kind === 'blob' ? { el, kind, src: act ? act.src : srcKeyOf(el, kind), sig: null } : null;
  }

  function joinSame(a, b) {
    if (a.kind !== 'canvas' && b.kind !== 'canvas') return a.src === b.src;
    return a.el === b.el && a.kind === b.kind && a.cw === b.cw && a.ch === b.ch && !pageSigChanged(a.sig, b.sig);
  }

  // 網站重建過的元素不是同一個了，照來源認（plans/yakuru-webtoon-join.md〈設計一〉第 9 節）
  function joinIs(d, ent) { return d.el === ent.img || joinAlike(d, ent); }
  function joinAlike(a, b) {
    if (a.kind !== 'canvas' || b.kind !== 'canvas') return a.kind === b.kind && !!a.src && a.src === b.src;
    return !!a.sig && !!b.sig && a.cw === b.cw && a.ch === b.ch && !pageSigChanged(a.sig, b.sig);
  }

  function joinShunned(d) { return !!d && joinShuns.some((o) => joinAlike(o, d)); }
  function joinShun(ent, on) {
    if (!on && !joinShuns.length) return;
    const { img: el, kind, src } = ent;
    const d = { kind, src, sig: kind === 'canvas' ? joinSigOf(el) : null, cw: el.width, ch: el.height };
    joinShuns = joinShuns.filter((o) => !joinAlike(o, d));
    if (on) joinShuns.push(d);
    if (joinShuns.length > 200) joinShuns.shift();
  }

  function joinStill(s) {
    const { el, ent } = s;
    if (el.isConnected === false) return false;
    if (s.kind === 'canvas') {
      if (el.width !== s.cw || el.height !== s.ch) return false;
      const sig = joinSigOf(el);
      return !!sig && !pageSigChanged(sig, s.sig);
    }
    if (ent && ent.phase === 'done') return ent.src === s.src && !swapChanged(ent);
    return srcKeyOf(el, s.kind) === s.src;
  }

  function joinRec(a, b) {
    let r = joinRecs.find((x) => joinSame(x.a, a) && joinSame(x.b, b));
    if (!r) {
      r = { a, b, fail: false, usedBy: new Set() };
      joinRecs.push(r);
      if (joinRecs.length > 200) joinRecs.shift();
    }
    return r;
  }

  function joinRetry(ent) {
    for (const r of joinRecs) {
      if (r.a.el !== ent.img && r.b.el !== ent.img) continue;
      r.fail = false;
      r.usedBy.delete(ent.img);
    }
  }

  function joinTurn(el) {
    if (!joinTurns.has(el)) joinTurns.set(el, { sent: new WeakMap() });
    return joinTurns.get(el);
  }

  // 捲動框（auto／scroll）捲得到，不算裁切；它外層的 hidden 裁的是捲動框，不是圖（plans/yakuru-webtoon-join.md〈設計一〉第 1 節）
  function joinClipped(el, box, cs) {
    let pos = cs.position;
    let fx = true;
    let fy = true;
    for (let n = el.parentNode, d = 0; n && n.nodeType === 1 && n !== doc.body && d < 64 && (fx || fy); d++, n = n.parentNode) {
      const s = computed(n) || {};
      const cb = pageContainingBlock(s);
      const np = s.position || 'static';
      if (pos === 'fixed' ? !cb : (pos === 'absolute' && np === 'static' && !cb)) continue;
      pos = np;
      const cut = /^(hidden|clip)$/;
      const roll = /^(auto|scroll)$/;
      if (roll.test(s.overflowX)) fx = false;
      if (roll.test(s.overflowY)) fy = false;
      const hx = fx && cut.test(s.overflowX);
      const hy = fy && cut.test(s.overflowY);
      if (!hx && !hy) continue;
      const a = n.getBoundingClientRect();
      if (hx && (a.left > box.left + JOIN_TOL_PX || a.right < box.right - JOIN_TOL_PX)) return true;
      if (hy && (a.top > box.top + JOIN_TOL_PX || a.bottom < box.bottom - JOIN_TOL_PX)) return true;
    }
    return false;
  }

  function joinSeen(cs) {
    return !!cs && cs.display !== 'none' && cs.visibility !== 'hidden' && !(parseFloat(cs.opacity) === 0);
  }

  // loose＝只看位置：還沒載入的鄰圖沒有原始尺寸、淡入前是透明的（plans/yakuru-webtoon-join.md〈設計二〉）
  function joinBox(el, loose) {
    const cs = computed(el);
    if (!joinSeen(loose && cs ? { display: cs.display, visibility: cs.visibility } : cs) || (cs.clipPath && cs.clipPath !== 'none')) return null;
    const r = el.getBoundingClientRect();
    const { kx, ky } = boxScale(el, r);
    const box = imageContentBox(r, cs, kx, ky);
    if (loose) return joinClipped(el, box, cs) ? null : box;
    const cv = tagOf(el) === 'CANVAS';
    const nw = cv ? el.width : el.naturalWidth;
    const nh = cv ? el.height : el.naturalHeight;
    const d = imageDrawnBox(box, nw, nh, cs.objectFit, cs.objectPosition, kx, ky);
    if (!d || Math.abs((d.dw * nh) / (d.dh * nw) - 1) > JOIN_RATIO_TOL) return null;
    const out = { left: d.dl, top: d.dt, right: d.dl + d.dw, bottom: d.dt + d.dh };
    if (out.left < box.left - JOIN_TOL_PX || out.top < box.top - JOIN_TOL_PX || out.right > box.right + JOIN_TOL_PX || out.bottom > box.bottom + JOIN_TOL_PX) return null;
    return joinClipped(el, out, cs) ? null : out;
  }

  function joinList(el, seen) {
    let root = null;
    try { root = typeof el.getRootNode === 'function' ? el.getRootNode() : null; } catch (_) { root = null; }
    if (!root || typeof root.querySelectorAll !== 'function') root = doc;
    if (seen && seen.has(root)) return seen.get(root);
    let list = [];
    try { list = root.querySelectorAll('img, canvas') || []; } catch (_) { list = []; }
    const out = Array.from(list, (e) => ({ el: e, r: e.getBoundingClientRect() }));
    if (seen) seen.set(root, out);
    return out;
  }

  function joinFind(el, side, list, loose) {
    const me = joinBox(el);
    if (!me) return null;
    const down = side === 'bottom';
    const near = list.filter(({ el: e, r }) => e !== el && r.width > 0 && (loose || r.height > 0) && r.right > me.left && r.left < me.right
      && (down ? r.top <= me.bottom + JOIN_GAP_PX && r.bottom > me.bottom - JOIN_TOL_PX : r.bottom >= me.top - JOIN_GAP_PX && r.top < me.top + JOIN_TOL_PX));
    const hits = [];
    for (const { el: e } of near) {
      const box = joinBox(e, loose);
      if (box && (down ? joinAdjacent(me, box) : joinAdjacent(box, me))) hits.push({ el: e, box });
    }
    const flat = hits.find(({ box }) => box.bottom <= box.top);
    if (flat) return flat.el;
    if (hits.length !== 1) return null;
    const hit = hits[0];
    const lo = (down ? me.bottom : hit.box.bottom) - JOIN_TOL_PX;
    const hi = (down ? hit.box.top : me.top) + JOIN_TOL_PX;
    return near.some(({ el: e, r }) => e !== hit.el && r.width >= 8 && r.top >= lo && r.bottom <= hi && joinSeen(computed(e))) ? null : hit.el;
  }

  // 版面上有緊貼的鄰圖：伺服器選 Claude 時靠它認條漫切片。交件時量一次，不等鄰圖載入（plans/yakuru-webtoon-join.md〈設計二〉）
  function joinStacked(ent) {
    if (!joinable(ent) || !joinBox(ent.img)) return false;
    const list = joinList(ent.img);
    return !!(joinFind(ent.img, 'bottom', list, true) || joinFind(ent.img, 'top', list, true));
  }

  function joinScan(ent, seen) {
    ent.waitNb = null;
    if (!ent.seam || !joinable(ent) || !joinReady(ent)) return;
    let list = null;
    for (const side of ['top', 'bottom']) {
      const down = side === 'bottom';
      if (!ent.seam[side] || [...joins].some((j) => (down ? j.above : j.below).el === ent.img)) continue;
      const alone = ent.pull || (ent.wait && !!follow);
      if (!alone && ![...ents.values()].some((e) => e !== ent && e.phase !== 'idle')) continue;
      if (!list) list = joinList(ent.img, seen);
      const el = joinFind(ent.img, side, list);
      if (!el || joinFind(el, down ? 'top' : 'bottom', list) !== ent.img) continue;
      const oe = ents.get(el);
      const act = !!oe && oe.phase !== 'idle';
      if (!act && !alone) continue;
      const mine = joinDesc(ent.img);
      const other = joinDesc(el);
      if (!mine || !other) continue;
      const rec = down ? joinRec(mine, other) : joinRec(other, mine);
      const used = rec.usedBy.has(ent.img);
      if (act) rec.usedBy.add(ent.img);
      const { sent } = joinTurn(down ? ent.img : el);
      const turn = joinTurn(down ? el : ent.img);
      const n = sent.get(turn) || 0;
      if (rec.fail || n >= JOIN_PAIR_MAX) continue;
      if (act && !joinReady(oe)) { (ent.waitNb = ent.waitNb || []).push(el); continue; }
      if (!act && ent.pull && joinShunned(other)) {
        if (!ent.cut || !ent.cut[side]) Object.assign(ent, { cut: { ...ent.cut, [side]: true }, owes: true });
        continue;
      }
      if (!act && ent.pull && used) continue;
      rec.usedBy.add(ent.img);
      sent.set(turn, n + 1);
      if (act) { ent.cut = { ...ent.cut, [side]: false }; oe.cut = { ...oe.cut, [down ? 'top' : 'bottom']: false }; }
      const a = { ...mine, ent, patch: null, orig: null, base: null, crop: null, bmp: null, obmp: null, first: null };
      const b = { ...other, ent: act ? oe : null, patch: null, orig: null, base: null, crop: null, bmp: null, obmp: null, first: null };
      joinStart({ id: ++joinSeq, above: down ? a : b, below: down ? b : a, rec, pull: ent.pull, state: 'cut', until: 0, nextAt: 0, handle: null, asked: new Set(), left: 0, sides: null });
    }
  }

  function joinStart(j) {
    joins.add(j);
    Promise.all([joinPack(j.above, true), joinPack(j.below, false)]).then(g(([above, below]) => {
      if (!joins.has(j)) return;
      j.sides = { above, below };
      joinSend(j);
    }, 'img-join'), g(() => joinFail(j, 'unreadable'), 'img-join'));
  }

  function joinPack(s, above) {
    if (s.kind === 'img') return Promise.resolve({ url: imageRequestUrl(s.src) });
    const cap = s.ent ? s.ent.cap : null;
    if (!cap && s.ent && s.kind === 'blob') return Promise.reject(new Error('swapped'));
    const cut = (src, nw, nh) => {
      const d = pageScaleDims(nw, nh);
      if (!d) throw new Error('empty');
      const at = joinStrip(d.w, d.h, above);
      const { c, x } = scratch(at.w, at.h);
      const k = nh / d.h;
      try { x.drawImage(src, 0, at.y * k, nw, at.h * k, 0, 0, at.w, at.h); } catch (e) { release(c); throw e; }
      return encode(c, 0, JOIN_MAX_BYTES).then((out) => {
        release(c);
        if (out.issue) throw new Error(out.issue);
        s.crop = at;
        const side = { imageBase64: out.b64, mediaType: 'image/jpeg' };
        // 單張的字級是單張交件那張圖的像素，換成這一條的（plans/yakuru-webtoon-join.md〈設計一〉第 8 節）
        const font = cap && s.ent && s.ent.seam ? (s.ent.seam.font * at.w) / cap.w : 0;
        if (Number.isFinite(font) && font > 0) side.font = font;
        return side;
      });
    };
    const cv = s.kind === 'canvas';
    if (!cap) return Promise.resolve().then(() => cut(s.el, cv ? s.el.width : s.el.naturalWidth, cv ? s.el.height : s.el.naturalHeight));
    return makeBitmap(blobOf(cap)).then((bmp) => cut(bmp, bmp.width, bmp.height).then((r) => { closeBitmap(bmp); return r; }, (e) => { closeBitmap(bmp); throw e; }));
  }

  function joinLacksBase(s) { return !!s.ent && s.ent.wait === true && s.kind === 'img' && !s.base; }

  function joinSend(j) {
    const t0 = performance.now();
    const body = noProto();
    body.join = j.sides;
    const need = ['above', 'below'].filter((k) => joinLacksBase(j[k]));
    if (need.length) body.needBase = need;
    for (const k of need) j.asked.add(k);
    body.targetLang = view.targetLang;
    body.pageOrigin = location.origin;
    body.fallbackNotice = true;
    if (!j.until) j.until = t0 + view.timeoutMs;
    j.state = 'sent';
    const handle = ticketSend(body, { deadlineMs: Math.max(1, j.until - t0) });
    j.handle = handle;
    const mine = () => joins.has(j) && j.handle === handle;
    // 伺服器一次只做一條：這條做完就叫下一條，不等它自己的 2 秒（plans/yakuru-webtoon-join.md〈設計一〉第 5 節）
    const callNext = () => {
      const next = [...joins].find((x) => x.state === 'busy');
      if (next) { next.nextAt = 0; joinSoon(); }
    };
    handle.promise.then(g((v) => {
      if (!mine()) return;
      j.handle = null;
      callNext();
      const r = validateJoinResult(v.result);
      diag('img-join', { ok: !!r && r.joined, why: r ? r.why : 'bad', left: r ? r.left : undefined, cached: v.cached === true, ms: Math.round(performance.now() - t0) });
      if (navCheck()) return;
      if (!r || !r.joined) { joinFail(j); return; }
      if (!joinTake(j, r)) { joinFail(j, 'bad'); return; }
      j.left = r.left;
      j.note = fallbackNoteKey(v.fallback) || '';
      j.state = 'hold';
      joinStep(j);
    }, 'img-join'), g((err) => {
      if (!mine()) return;
      j.handle = null;
      const e = isObj(err) ? err : {};
      const now = performance.now();
      if (e.code === 'JOIN_BUSY' && now + JOIN_BUSY_MS < j.until) { j.state = 'busy'; j.nextAt = now + JOIN_BUSY_MS; return; }
      callNext();
      diag('img-join', { ok: false, kind: e.kind || null, status: e.status || 0, code: e.code || null, ms: Math.round(now - t0) });
      joinFail(j);
    }, 'img-join'));
  }

  function joinTake(j, r) {
    for (const k of ['above', 'below']) {
      const s = j[k];
      const p = r[k];
      const c = s.crop;
      if (p && c && (p.width !== c.w || p.height !== c.h)) return false;
      const dy = c ? c.y : 0;
      s.patch = p ? { x: p.box[0], y: p.box[1] + dy, w: p.box[2] - p.box[0], h: p.box[3] - p.box[1], pageW: p.width, pageH: c ? c.pageH : p.height, blob: blobOf(p) } : null;
      const o = r.originals[k];
      s.orig = o ? blobOf(o) : null;
      if ((s.patch && !s.patch.blob) || (o && !s.orig)) return false;
      if (r.bases[k]) s.base = blobOf(r.bases[k]);
    }
    return true;
  }

  function joinStep(j) {
    for (const s of joinSides(j)) {
      const e = ents.get(s.el);
      if (!s.ent && e && e.phase !== 'idle') s.ent = e;
    }
    if (j.state === 'busy') { if (performance.now() >= j.nextAt) joinSend(j); return; }
    if (j.state !== 'hold') return;
    if (!joinSides(j).every((s) => (!s.ent || joinable(s.ent)) && joinStill(s))) { joinEnd(j); return; }
    const other = joinSides(j).find((s) => !s.ent);
    if (other) {
      // 送出後使用者才按了它又還原：收掉，由 joinScan 提示（plans/yakuru-webtoon-join.md〈設計一〉第 9 節）
      if (j.pull && joinShunned(joinDesc(other.el))) { joinEnd(j); return; }
      if (j.pull && ensureHost()) joinPull(j, other);
      return;
    }
    if (joinPainting || !joinSides(j).every((s) => joinReady(s.ent))) return;
    const lacks = ['above', 'below'].filter((k) => joinLacksBase(j[k]));
    if (lacks.length) {
      if (lacks.some((k) => j.asked.has(k))) { joinFail(j, 'base'); return; }
      j.until = 0;
      joinSend(j);
      return;
    }
    joinPaint(j);
  }

  function joinPull(j, s) {
    const old = ents.get(s.el);
    if (old && old.kind !== s.kind) drop(old);
    const ent = ents.get(s.el) || addEnt(s.el, s.kind);
    ent.from = 'join';
    ent.by = joinMate(j, s).ent;
    s.ent = ent;
    diag('img-join', { action: 'pull', kind: s.kind });
    activate(ent);
  }

  function joinPaint(j) {
    j.state = 'paint';
    joinPainting = true;
    const t0 = performance.now();
    // 一邊失敗也等另一邊做完才算備完，它可能還在用那些 bitmap（plans/yakuru-webtoon-join.md〈設計一〉第 6 節）
    let bad = false;
    Promise.all(joinSides(j).map((s) => joinPrepare(j, s).catch(() => { bad = true; }))).then(g(() => {
      joinOver();
      if (!joins.has(j)) return;
      if (bad) { joinFail(j, 'paint'); return; }
      if (!joinSides(j).every((s) => joinReady(s.ent) && joinStill(s))) { joinEnd(j); return; }
      // 備圖途中另一條縫撤掉或換成原文：缺的組合補備一次（plans/yakuru-webtoon-join.md〈設計一〉第 6 節）
      if (!joinSides(j).every((s) => s.first || joinMade(s.ent, j))) { joinPaint(j); return; }
      j.state = 'on';
      joinForget(j.above.ent, 'bottom');
      joinForget(j.below.ent, 'top');
      for (const s of joinSides(j)) {
        if (!joins.has(j)) break;
        const waiting = s.ent.wait;
        let shown = false;
        try { shown = waiting ? joinShow(s) : joinDress(s.ent); } catch (_) { }
        if (shown) continue;
        // 沒換上就還是在等：交給 joinMark 收尾、提示（plans/yakuru-webtoon-join.md〈設計一〉第 6 節）
        if (waiting && s.ent.phase === 'loading') s.ent.wait = true;
        joinFail(j, 'paint');
        break;
      }
      const ok = joins.has(j);
      diag('img-join', { action: 'paint', ok, ms: Math.round(performance.now() - t0) });
      if (ok) for (const s of joinSides(j)) joinMark(s.ent);
    }, 'img-join'));
  }

  function joinDraw(bmp, parts) {
    const c = doc.createElement('canvas');
    c.width = bmp.width;
    c.height = bmp.height;
    const x = c.getContext('2d');
    if (!x) throw new Error('no 2d context');
    x.imageSmoothingQuality = 'high';
    x.drawImage(bmp, 0, 0, c.width, c.height);
    for (const { at: p, bmp: piece } of parts) {
      const kx = c.width / p.pageW;
      const ky = c.height / p.pageH;
      x.drawImage(piece, p.x * kx, p.y * ky, p.w * kx, p.h * ky);
    }
    return c;
  }

  function joinPrepare(j, s) {
    const ent = s.ent;
    const alive = () => { if (!joins.has(j)) throw new Error('stale'); };
    const load = (blob, name) => (s[name] ? Promise.resolve() : Promise.resolve(blob ? makeBitmap(blob) : null)).then((bmp) => {
      if (!bmp) return alive();
      if (!joins.has(j)) closeBitmap(bmp);
      alive();
      s[name] = bmp;
      return undefined;
    });
    // 只有跨縫那塊的圖（bare）底圖就是原圖，不必疊原文（plans/yakuru-webtoon-join.md〈設計一〉第 6、9 節）
    return load(s.patch && s.patch.blob, 'bmp').then(() => load(ent.bare ? null : s.orig, 'obmp')).then(() => {
      if (ent.ov) return undefined;
      if (!ent.base) ent.base = s.base || (ent.cap ? blobOf(ent.cap) : null);
      if (!ent.base) throw new Error('no base');
      const layer = () => makeBitmap(ent.base).then((b) => {
        if (!joins.has(j)) closeBitmap(b);
        alive();
        closeBitmap(s.first);
        s.first = b;
      });
      if (ent.wait && ent.kind === 'canvas') return layer();
      return joinFaces(() => joins.has(j), ent, j).catch((e) => {
        if (!ent.wait || !joins.has(j)) throw e;
        return layer();
      });
    });
  }

  function joinMade(ent, extra) { return !!ent.ov || joinSets(ent, extra).every((parts) => ent.faces && ent.faces.has(joinKey(parts))); }
  function joinFaces(alive, ent, extra) {
    return joinSets(ent, extra).reduce((p, parts) => p.then(() => joinFace(alive, ent, parts)), Promise.resolve());
  }

  function joinFace(alive, ent, parts) {
    const key = joinKey(parts);
    if (ent.faces && ent.faces.has(key)) return undefined;
    const via = ent.faces ? [[...ent.faces.values()][0].blob] : [true, false];
    let width = 0;
    return makeBitmap(ent.base).then((bmp) => {
      width = bmp.width;
      let c = null;
      try { c = joinDraw(bmp, parts); } finally { closeBitmap(bmp); }
      return new Promise((ok) => { c.toBlob((b) => ok(b || null), 'image/png'); }).then((b) => { release(c); return b; }, (e) => { release(c); throw e; });
    }).then((out) => {
      if (!out) throw new Error('encode');
      const next = (i) => {
        if (i >= via.length) throw new Error('blocked');
        const link = via[i] ? Promise.resolve(URL.createObjectURL(out))
          : out.arrayBuffer().then((buf) => `data:image/png;base64,${bytesToBase64(new Uint8Array(buf))}`);
        return link.then((u) => new Promise((ok) => { probe(u, (good, im) => ok(good ? im : null)); }).then((im) => {
          const keep = !!im && alive();
          if (via[i] && !keep) revoke(u);
          if (!alive()) throw new Error('stale');
          if (!im) return next(i + 1);
          if (!ent.faces) ent.faces = new Map();
          ent.faces.set(key, { url: u, blob: via[i], im, width });
          return undefined;
        }));
      };
      return next(0);
    });
  }

  function joinShow(s) {
    const ent = s.ent;
    ent.wait = false;
    ent.owes = true;
    if (!s.first) {
      const face = ent.faces && ent.faces.get(joinKey(joinParts(ent)));
      if (!face) return false;
      ent.face = face;
      applySwap(ent, face, face.width, ent.borrowed);
      return true;
    }
    const canvas = mk('canvas', 'ov');
    const ctx = ensureHost() ? canvas.getContext('2d') : null;
    if (!ctx) return false;
    const bmp = s.first;
    s.first = null;
    applyCanvas(ent, canvas, ctx, bmp, ent.borrowed);
    return joinDress(ent);
  }

  // 有效的補丁變了就換一次圖：同一個同步區塊更新 wrote，had、old 不動（plans/yakuru-webtoon-join.md〈設計一〉第 6 節）
  function joinDress(ent) {
    const parts = joinParts(ent);
    if (ent.ov) {
      const ov = ent.ov;
      const old = ov.bitmap;
      if (!ov.base) ov.base = old;
      let ok = true;
      ov.bitmap = ov.base;
      if (parts.length) { try { ov.bitmap = joinDraw(ov.base, parts); } catch (_) { ok = false; } }
      if (old !== ov.base) release(old);
      ov.key = '';
      place(ent);
      return ok;
    }
    if (swapChanged(ent)) return false;
    const face = ent.faces && ent.faces.get(joinKey(parts));
    if (!face) return false;
    for (const it of ent.swap) {
      if (it.el !== ent.img || it.wrote === null) continue;
      it.el.setAttribute(it.name, it.name === 'srcset' ? `${face.url} ${ent.density}x` : face.url);
      it.wrote = it.el.getAttribute(it.name);
    }
    ent.face = face;
    joinTrim(ent);
    return true;
  }

  // 少見：再接一次沒接成，而另一條縫還在，那個組合沒備過 → 備好再由 joinSettle 換（plans/yakuru-webtoon-join.md〈設計一〉第 9 節）
  function joinMend(ent) {
    const { my } = ent;
    const alive = () => ents.get(ent.img) === ent && ent.my === my && ent.phase === 'done';
    joinPainting = true;
    joinFaces(alive, ent).then(g(joinOver, 'img-join'), g(() => { joinOver(); if (alive()) ent.unmade = true; }, 'img-join'));
  }

  // 對面又是單張的譯圖、這條縫卻沒再接上 → 先不疊原文那片，不然一邊半句譯文、一邊原文；對面再還原時由 joinDrop 疊回來（plans/yakuru-webtoon-join.md〈設計一〉第 9 節）
  function joinSettle(ent) {
    if (joinPainting || ent.phase !== 'done' || ent.unmade) return;
    const mates = {};
    const off = ['top', 'bottom'].filter((side) => {
      const old = joinOldOf(ent, side);
      const mate = old && !old.off ? [...ents.values()].find((e) => e !== ent && e.phase === 'done' && !e.bare && joinIs(old.mate, e)) : null;
      mates[side] = mate;
      return !!mate && ![...joins].some((j) => (side === 'top' ? j.below : j.above).el === ent.img);
    });
    if (!off.length) return;
    if (!joinMade(ent)) { joinMend(ent); return; }
    for (const side of off) Object.assign(ent.olds[side], { off: true, by: mates[side] });
    joinDress(ent);
  }

  function joinFail(j, why) {
    if (!joins.has(j)) return;
    if (why) diag('img-join', { ok: false, why });
    j.rec.fail = true;
    j.failed = true;
    joinEnd(j);
  }

  function joinEnd(j, gone) {
    if (!joins.delete(j)) return;
    if (j.handle) { const h = j.handle; j.handle = null; h.abort(); }
    if (gone) for (const s of joinSides(j)) j.rec.usedBy.add(s.el);
    for (const s of joinSides(j)) {
      const { ent } = s;
      joinClose(s.bmp);
      joinClose(s.first);
      const live = !!ent && ent !== gone && ents.get(ent.img) === ent && ent.phase !== 'idle';
      // 還沒貼上就少了對面那張：單張可能照翻了半句，要提示（plans/yakuru-webtoon-join.md〈設計一〉第 9 節）
      const left = ents.get(s.el);
      if (left && left !== gone && left.phase !== 'idle' && gone && j.state !== 'on' && (gone.quit || j.state === 'hold' || j.state === 'paint')) {
        left.cut = { ...left.cut, [s === j.above ? 'bottom' : 'top']: true };
        left.owes = true;
      }
      const back = live && j.state === 'on' && ent.phase === 'done' && !!s.obmp;
      if (back) {
        const side = s === j.above ? 'bottom' : 'top';
        joinForget(ent, side);
        ent.olds = { ...ent.olds, [side]: joinOrigOf(j, s) };
      } else joinClose(s.obmp);
      if (!live) continue;
      if (j.state === 'on' && ent.phase === 'done') {
        if (ent.bare && !joinsOf(ent).some((x) => x.state === 'on')) { idle(ent, j.failed ? ent.waitTip : null); continue; }
        ent.owes = true;
        joinDress(ent);
      }
      joinTrim(ent);
    }
    joinSoon();
  }

  // 使用者還原：因它而自動翻、還沒翻好的鄰圖一起取消；另一張使用者按的圖也在等的就留給那一張（plans/yakuru-webtoon-join.md〈設計一〉第 9 節）
  function joinLeave(ent, undo) {
    const pulled = [];
    for (const e of ents.values()) {
      if (e.from !== 'join' || e.phase !== 'loading' || e.by !== ent) continue;
      const next = [...ents.values()].find((x) => x !== ent && x !== e && x.pull && joinReady(x)
        && ((x.waitNb || []).includes(e.img) || [...joins].some((j) => joinSides(j).some((s) => s.ent === x) && joinSides(j).some((s) => s.el === e.img))));
      if (next) e.by = next;
      else pulled.push(e);
    }
    ent.quit = true;
    undo();
    ent.quit = false;
    for (const e of pulled) if (ents.get(e.img) === e && e.phase === 'loading') stopEnt(e, true);
  }

  // 撤補丁只掛在 undoSwap：還原、換來源、被移除都走這裡（plans/yakuru-webtoon-join.md〈設計一〉第 6 節）
  function joinDrop(ent) {
    const list = joinsOf(ent);
    for (const side of ['top', 'bottom']) joinForget(ent, side);
    Object.assign(ent, { olds: null, face: null, cut: null, unmade: false, seam: null, base: null, cap: null, faces: null, wait: false, bare: false, waitNb: null, joining: false, owes: false, pull: false });
    for (const j of list) joinEnd(j, ent);
    for (const e of [...ents.values()]) {
      const back = ['top', 'bottom'].map((side) => joinOldOf(e, side)).filter((o) => o && o.off && o.by === ent);
      if (!back.length || e.phase !== 'done') continue;
      for (const o of back) Object.assign(o, { off: false, by: null });
      e.owes = true;
      joinDress(e);
    }
    joinSoon();
  }

  function joinWait(ent, tip) {
    ent.handle = null;
    setStatus(ent, null);
    Object.assign(ent, { wait: true, bare: true, waitTip: tip, waitUntil: performance.now() + view.timeoutMs });
    joinScan(ent);
    joinMark(ent);
    joinSoon();
  }

  function joinNotes(ent, notes) {
    joinScan(ent);
    joinSoon();
    ent.joining = joinPending(ent);
    if (joinCut(ent) && !notes.includes('imgPartial')) ent.owes = true;
    if (!ent.joining || !notes.includes('imgPartial')) return notes;
    ent.owes = true;
    return notes.filter((k) => k !== 'imgPartial');
  }

  function joinCut(ent) { return !!ent.cut && !!ent.seam && ['top', 'bottom'].some((side) => ent.cut[side] && ent.seam[side]); }
  function joinMissed(ent) {
    if (joinCut(ent)) return true;
    if (['top', 'bottom'].some((side) => { const old = joinOldOf(ent, side); return !!old && !old.off; })) return true;
    const on = joinsOf(ent).filter((j) => j.state === 'on');
    if (!on.length) return ent.partial === true;
    if (on.some((j) => j.left > 0)) return true;
    if (!ent.seam) return ent.partial === true;
    return ent.missedOther > 0 || (ent.seam.top && ent.seam.top.edge > 0 && !on.some((j) => j.below.ent === ent))
      || (ent.seam.bottom && ent.seam.bottom.edge > 0 && !on.some((j) => j.above.ent === ent));
  }

  function joinMark(ent) {
    if (ents.get(ent.img) !== ent) return;
    const on = joinPending(ent);
    if (ent.wait) {
      if (!on || performance.now() >= ent.waitUntil) idle(ent, ent.waitTip);
      return;
    }
    if (ent.phase !== 'done') return;
    if (on !== !!ent.joining) {
      ent.joining = on;
      label(ent);
      place(ent);
    }
    if (on) return;
    const missed = joinMissed(ent);
    const notes = missed && ent.owes ? ['imgPartial'] : [];
    for (const j of joinsOf(ent)) if (j.note && !ent.borrowed.includes(j.note)) { ent.borrowed.push(j.note); notes.push(j.note); }
    ent.owes = false;
    if (notes.length) showNotes(ent, notes);
    else if (!missed && ent.st && ent.notes === 'imgPartial') setStatus(ent, null);
    else return;
    place(ent);
  }

  function joinTick() {
    if (!joinOn && !joins.size && ![...ents.values()].some((e) => e.wait)) return;
    const now = performance.now();
    if (now < joinNextAt) return;
    joinNextAt = now + JOIN_LOOK_MS;
    for (const j of [...joins]) if (joins.has(j)) joinStep(j);
    const seen = new Map();
    for (const ent of [...ents.values()]) {
      if (ents.get(ent.img) !== ent || !joinReady(ent)) continue;
      joinScan(ent, seen);
      joinMark(ent);
    }
    for (const ent of [...ents.values()]) if (ents.get(ent.img) === ent) joinSettle(ent);
  }

  function setSitePlayerOpen(open) {
    playerOpen = open === true;
    if (playerOpen) { clearAll('player'); followEnd('off'); }
  }

  function onSaved() {
    const next = { ...imageCacheView(readStored(SETTINGS_CACHE_KEY, '')), timeoutMs: view.timeoutMs };
    if (toJson(next) === toJson(view)) return;
    view = next;
    const off = view.enabled === false || siteDisabled(location.hostname, view.disabledSites);
    if (off || view.follow === false) followEnd('off');
    for (const ent of [...ents.values()]) {
      if (off && ent.phase === 'idle') {
        if (hovered === ent.img) hovered = null;
        drop(ent, 'setting');
      } else label(ent);
    }
  }

  function scratch(w, h) {
    const c = doc.createElement('canvas');
    c.width = w;
    c.height = h;
    const x = c.getContext('2d', { willReadFrequently: true });
    if (!x) throw new Error('no 2d context');
    x.imageSmoothingQuality = 'high';
    x.fillStyle = '#fff';
    x.fillRect(0, 0, w, h);
    return { c, x };
  }
  function release(c) { c.width = 0; c.height = 0; }

  function sigOf(src, part) {
    const { c, x } = scratch(PAGE_SIG_SIDE, PAGE_SIG_SIDE);
    try {
      if (part) x.drawImage(src, part[0], part[1], part[2], part[3], 0, 0, PAGE_SIG_SIDE, PAGE_SIG_SIDE);
      else x.drawImage(src, 0, 0, PAGE_SIG_SIDE, PAGE_SIG_SIDE);
      return pageSigOf(x.getImageData(0, 0, PAGE_SIG_SIDE, PAGE_SIG_SIDE).data);
    } finally {
      release(c);
    }
  }
  const isSecurityError = (e) => !!e && e.name === 'SecurityError';

  function sourceOf(ent) {
    const el = ent.img;
    if (ent.kind === 'canvas') return Promise.resolve({ src: el, nw: el.width, nh: el.height });
    if (ent.kind === 'blob') return Promise.resolve({ src: el, nw: el.naturalWidth, nh: el.naturalHeight });
    const b = pageBgSource(computed(el));
    if (!b) return Promise.resolve(null);
    const im = doc.createElement('img');
    im.setAttribute('src', b.url);
    if (typeof im.decode !== 'function') return Promise.resolve(null);
    return im.decode().then(() => (im.naturalWidth > 0 && im.naturalHeight > 0 ? { src: im, nw: im.naturalWidth, nh: im.naturalHeight } : null), () => null);
  }

  function capture(ent) {
    return sourceOf(ent).then((s) => {
      if (!s) return { issue: 'imgFetch' };
      const d = pageScaleDims(s.nw, s.nh);
      if (!d) return { issue: 'imgPageUnreadable' };
      const { c, x } = scratch(d.w, d.h);
      let sig;
      try {
        x.drawImage(s.src, 0, 0, d.w, d.h);
        sig = sigOf(c);
      } catch (e) {
        release(c);
        if (isSecurityError(e)) return { issue: 'imgPageUnreadable' };
        throw e;
      }
      if (ent.kind === 'canvas' && pageSigFlat(sig)) { release(c); return { issue: 'imgPageUnreadable' }; }
      return encode(c, 0).then((out) => {
        release(c);
        return out.issue ? out : Object.assign(out, { sig, w: d.w, h: d.h, nw: s.nw, nh: s.nh });
      }, (e) => { release(c); throw e; });
    });
  }

  function encode(c, i, max = PAGE_MAX_BYTES) {
    return new Promise((resolve) => {
      try { c.toBlob((b) => resolve(b || null), 'image/jpeg', PAGE_JPEG_QUALITY[i]); } catch (_) { resolve(null); }
    }).then((b) => {
      if (!b) return { issue: 'imgPageUnreadable' };
      if (b.size > max) return i + 1 < PAGE_JPEG_QUALITY.length ? encode(c, i + 1, max) : { issue: 'imgTooLarge' };
      return b.arrayBuffer().then((buf) => ({ b64: bytesToBase64(new Uint8Array(buf)), bytes: b.size, q: PAGE_JPEG_QUALITY[i] }));
    });
  }

  function pageEligible(el, kind) {
    if (!contentOk() || inPlayer(el)) return false;
    const cs = computed(el);
    if (cs && (cs.display === 'none' || cs.visibility === 'hidden' || String(cs.opacity) === '0')) return false;
    if (kind === 'canvas' ? !(tagOf(el) === 'CANVAS' && el.width > 0 && el.height > 0) : !pageBgSource(cs)) return false;
    const r = el.getBoundingClientRect();
    return r.width >= view.minSize && r.height >= view.minSize;
  }

  function pageKindOf(el) {
    const tag = tagOf(el);
    if (tag === 'IMG') return eligible(el) ? (isEligibleImageUrl(urlOf(el)) ? 'img' : 'blob') : null;
    if (tag === 'CANVAS') return pageEligible(el, 'canvas') ? 'canvas' : null;
    return pageEligible(el, 'bg') ? 'bg' : null;
  }

  function pageAt(x, y) {
    let list = [];
    try { list = doc.elementsFromPoint(x, y) || []; } catch (_) { list = []; }
    for (let i = 0; i < list.length && i < 12; i++) {
      const el = list[i];
      if (!el || /^yakuru-/.test(el.id)) continue;
      const kind = pageKindOf(el);
      if (kind) return { el, kind };
      if (tagOf(el) === 'IMG' || opaque(el, computed(el))) return null;
    }
    return null;
  }

  function pageUnhit(vw, vh, found) {
    let list = [];
    try { list = doc.querySelectorAll('canvas, img') || []; } catch (_) { return; }
    for (const el of list) {
      if (found.has(el)) continue;
      const r = el.getBoundingClientRect();
      if (!(r.width >= view.minSize && r.height >= view.minSize)) continue;
      const v = clipBoxOf(el, r, computed(el));
      const area = pageVisibleArea(v, vw, vh);
      if (!(area > 0) || area < PAGE_MIN_VIEW * vw * vh) continue;
      if (typeof el.checkVisibility === 'function' && !el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) continue;
      const kind = pageKindOf(el);
      if (!kind) continue;
      const x = (Math.max(v.left, 0) + Math.min(v.right, vw)) / 2;
      const y = (Math.max(v.top, 0) + Math.min(v.bottom, vh)) / 2;
      let hits = [];
      try { hits = doc.elementsFromPoint(x, y) || []; } catch (_) { hits = []; }
      if (Array.prototype.indexOf.call(hits, el) !== -1) {
        const hit = pageAt(x, y);
        if (!hit || hit.el !== el) continue;
      } else {
        const cs = computed(el);
        if (!cs || cs.pointerEvents !== 'none') continue;
        found.set(el, { el, kind, rect: r, view: v, unhit: true });
        continue;
      }
      found.set(el, { el, kind, rect: r, view: v });
    }
  }

  function pageFind(vw, vh) {
    const found = new Map();
    for (const p of pageGridPoints(vw, vh)) {
      const hit = pageAt(p.x, p.y);
      if (hit && !found.has(hit.el)) {
        const rect = hit.el.getBoundingClientRect();
        found.set(hit.el, { el: hit.el, kind: hit.kind, rect, view: clipBoxOf(hit.el, rect, computed(hit.el)) });
      }
    }
    pageUnhit(vw, vh, found);
    return pagePick([...found.values()], vw, vh, view.minSize, Infinity);
  }

  function pageCandidates(vw, vh) {
    const out = [];
    for (const c of pageFind(vw, vh)) {
      if (out.length >= PAGE_MAX_ITEMS) break;
      if (c.kind === 'canvas') {
        let sig = null;
        try { sig = sigOf(c.el); } catch (e) { if (!isSecurityError(e)) continue; c.unreadable = true; }
        if (sig && pageSigFlat(sig)) continue;
        c.sig = sig;
      }
      out.push(c);
    }
    return out;
  }

  function stopEnt(ent, linked) {
    if (ent.phase === 'done') return restore(ent);
    if (!linked) joinShun(ent, true);
    ent.my = ++seq;
    for (const h of [ent.req, ent.handle]) if (h && typeof h.abort === 'function') h.abort();
    diag('img-toggle', { to: 'original' });
    return joinLeave(ent, () => idle(ent));
  }

  function pageActive(vw, vh) {
    return [...ents.values()].filter((e) => e.phase !== 'idle' && pageVisibleArea(e.img.getBoundingClientRect(), vw, vh) > 0
      && !(e.phase === 'done' && e.ov && e.ov.canvas.classList.contains('off')));
  }

  function togglePage(trigger) {
    navCheck();
    if (playerOpen || doc.fullscreenElement || view.enabled === false || siteDisabled(location.hostname, view.disabledSites)) { followEnd('off'); return 'off'; }
    const vw = finiteOr(win.innerWidth, 0);
    const vh = finiteOr(win.innerHeight, 0);
    if (follow) {
      const all = [...ents.values()].filter((e) => e.phase !== 'idle');
      followEnd('toggle');
      tabVoid('toggle');
      for (const e of all) {
        e.held = false;
        if (ents.get(e.img) === e && e.phase !== 'idle') stopEnt(e);
      }
      tabStop('restore');
      diag('img-page', { action: 'restore', n: all.length, trigger });
      return 'restored';
    }
    const pick = () => (content === '0' ? withAnyContent(() => pageCandidates(vw, vh)) : pageCandidates(vw, vh));
    const ask = blindAsk;
    blindAsk = null;
    let picks = null;
    if (ask && !tabAsk) {
      const cands = pick();
      if (cands.some((p) => p.unreadable && ask.includes(p.el))) picks = cands;
    }
    const keep = !!picks;
    if (!keep) {
      const act = pageActive(vw, vh);
      if (act.length || tabAsk) {
        followPend = null;
        tabVoid('toggle');
        for (const e of act) if (ents.get(e.img) === e && e.phase !== 'idle') stopEnt(e);
        tabStop('restore');
        diag('img-page', { action: 'restore', n: act.length, trigger });
        return 'restored';
      }
      picks = pick();
    }
    if (!picks.length) {
      diag('img-page', { action: 'none', trigger });
      return 'none';
    }
    if (!ensureHost()) return 'off';
    if (picks.some((p) => p.kind !== 'img')) arm(picks.find((p) => p.kind !== 'img').kind);
    diag('img-page', { action: 'start', n: picks.length, kinds: picks.map((p) => p.kind).join(','), unreadable: picks.filter((p) => p.unreadable).length, trigger });
    const viaTab = askScreen && win.top === win.self ? picks.filter((p) => p.unreadable) : [];
    for (const p of picks) {
      if (viaTab.includes(p)) continue;
      if (keep && ents.get(p.el) && ents.get(p.el).phase !== 'idle') continue;
      const ent = ents.get(p.el) || addEnt(p.el, p.kind);
      ent.unhit = p.unhit === true;
      ent.from = 'page';
      if (p.unreadable) idle(ent, 'imgPageUnreadable');
      else activate(ent);
    }
    if (viaTab.length) pageTab(viaTab, trigger, vw, vh);
    followPend = null;
    if (view.follow !== false) followStart(picks, vw, vh);
    else followPend = { ents: new Set(picks.map((p) => ents.get(p.el)).filter(Boolean)), picks, vw, vh };
    wake();
    return 'started';
  }

  // ---- 跟讀（plans/yakuru-page-follow.md）：Alt+P 翻了畫面上的圖之後，畫面上的圖一換、新的一頁穩定了就自動翻；再按 Alt+P 結束 ----
  function followStart(picks, vw, vh) {
    const started = picks.filter((p) => { const e = ents.get(p.el); return !!e && e.phase === 'loading'; });
    if (!started.length) return;
    blindAsk = null;
    follow = { anchors: new Set(picks.map((p) => p.el)), region: followUnion(picks.map((p) => followBox(p, vw, vh))), size: { vw, vh },
      root: followRootOf(picks.map((p) => p.el)), navLeft: 0, blind: new WeakMap(), pair: new WeakSet(),
      pos: new WeakMap(), seen: new WeakMap(), last: new WeakMap(), round: 0, at: performance.now(), misses: 0, tipped: false, tab: picks.some((p) => { const e = ents.get(p.el); return !!e && e.kind === 'tab'; }) };
    for (const p of picks) {
      const key = p.unreadable ? null : (p.kind === 'canvas' ? p.sig : srcKeyOf(p.el, p.kind));
      if (key) follow.seen.set(p.el, key);
    }
    diag('img-follow', { on: true });
  }

  function followEnd(why) {
    followPend = null;
    if (!follow) return;
    follow = null;
    diag('img-follow', { on: false, why });
    if (why === 'toggle') { limEnd(tab); return; }
    const freed = limRelease(tab);
    for (const ent of [...ents.values()]) {
      if (!ent.held) continue;
      if (ent.peeking) followShow(ent, performance.now());
      else drop(ent, 'user');
    }
    if (freed) for (const ent of [...ents.values()]) if (ent.kind === 'tab' && ent.phase === 'done') drop(ent, 'user');
    if (why === 'stream') tipBall('imgFollowOff');
    tabMaybeStop();
    watchTab();
  }

  function followSettings(ent) {
    const pend = followPend;
    if (!follow && pend && pend.ents.has(ent) && ents.get(ent.img) === ent) {
      followPend = null;
      if (!(view.follow === false || !view.known || view.enabled === false || siteDisabled(location.hostname, view.disabledSites))) followStart(pend.picks, pend.vw, pend.vh);
    }
    if (!follow) return;
    if (view.follow === false || !view.known || view.enabled === false || siteDisabled(location.hostname, view.disabledSites)) followEnd('off');
    else if (!follow.tipped) {
      follow.tipped = true;
      tipBall('imgFollowOn');
    }
  }

  function tipBall(key) {
    if (tipFn) { try { tipFn(key); } catch (_) { } }
  }

  function followSaw(ent, key) {
    if (follow && key) follow.seen.set(ent.img, key);
  }

  function followForget(ent, why) {
    if (!follow || ent.phase === 'idle') return;
    if (why === 'user' ? ent.phase === 'done' : !['swapped', 'site', 'removed'].includes(why)) return;
    const seen = follow.seen.get(ent.img);
    if (why === 'site' && seen !== undefined && !followDiff(seen, srcKeyOf(ent.img, ent.kind) || '')) return;
    follow.seen.delete(ent.img);
  }

  function followBox(p, vw, vh) {
    const v = p.view || p.rect;
    return { left: Math.max(v.left, 0), top: Math.max(v.top, 0), right: Math.min(v.right, vw), bottom: Math.min(v.bottom, vh) };
  }

  function followUp(el) {
    const out = [];
    for (let n = el, d = 0; n && d < 256; d++) {
      const p = n.parentNode;
      const up = p && p.nodeType === 11 ? p.host : p;
      if (!up || up.nodeType !== 1) break;
      out.push(up);
      n = up;
    }
    return out;
  }

  function followKids(n) {
    const box = n.shadowRoot || n;
    return box.children ? box.children.length : 0;
  }

  function followRootOf(els) {
    if (!els.length) return null;
    const chains = els.map(followUp);
    const body = doc.body;
    const html = doc.documentElement;
    const pick = els.length > 1
      ? chains[0].find((n) => chains.every((c) => c.includes(n)))
      : chains[0].find((n) => n === body || n === html || followKids(n) >= 2);
    return !pick || pick === body || pick === html ? null : pick;
  }

  function followShown(el) {
    try {
      if (typeof el.checkVisibility === 'function') return el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) !== false;
      const s = computed(el);
      return !s || (s.display !== 'none' && s.visibility !== 'hidden' && s.visibility !== 'collapse' && !(s.opacity !== '' && s.opacity !== undefined && Number(s.opacity) === 0));
    } catch (_) { return true; }
  }

  function followGone() {
    const root = follow.root;
    if (!root) return false;
    if (root.isConnected === false) return true;
    const box = [root, ...followUp(root)].find((n) => (computed(n) || {}).display !== 'contents');
    return !!box && !followShown(box);
  }

  function followClip(el, vw, vh) {
    const r = el.getBoundingClientRect();
    const c = clipBoxOf(el, r, computed(el));
    const box = { left: Math.max(c.left, 0), top: Math.max(c.top, 0), right: Math.min(c.right, vw), bottom: Math.min(c.bottom, vh) };
    if (!(box.right > box.left && box.bottom > box.top)) return null;
    const area = pageVisibleArea(box, vw, vh);
    return { box, area, part: area / Math.max(pageVisibleArea(r, vw, vh), area) };
  }

  function followRange(vw, vh, round) {
    const vis = [];
    const rest = [];
    const occ = [];
    const min = PAGE_MIN_VIEW * vw * vh;
    let fit = 0;
    for (const el of [...follow.anchors]) {
      if (el.isConnected === false) { follow.anchors.delete(el); continue; }
      const r = el.getBoundingClientRect();
      const o = { left: Math.max(r.left, 0), top: Math.max(r.top, 0), right: Math.min(r.right, vw), bottom: Math.min(r.bottom, vh) };
      occ.push(o);
      const v = o.right > o.left && o.bottom > o.top && followShown(el) ? followClip(el, vw, vh) : null;
      const prev = follow.pos.get(el);
      follow.pos.set(el, { box: v ? v.box : null, round });
      if (!v) continue;
      vis.push(v.box);
      if (!(v.part >= 0.5 && v.area >= min)) continue;
      fit++;
      const ent = ents.get(el);
      if (prev && prev.round === round - 1 && prev.box && followSame(prev.box, v.box)) rest.push({ box: v.box, done: !!ent && ent.phase === 'done' });
    }
    if (follow.size.vw !== vw || follow.size.vh !== vh) {
      if (rest.length) {
        follow.region = followUnion(rest.map((x) => x.box));
        if (rest.length === fit) follow.size = { vw, vh };
      }
    } else {
      const done = rest.filter((x) => x.done).map((x) => x.box);
      if (done.length) follow.region = followUnion([follow.region, ...done]);
    }
    const taken = follow.region ? occ.reduce((s, b) => s + followShare(follow.region, b), 0) : 0;
    return { range: followUnion([follow.region, ...vis]), taken };
  }

  function followSame(a, b) {
    return ['left', 'top', 'right', 'bottom'].every((k) => Math.abs(a[k] - b[k]) < 1);
  }

  function followMine(p, vw, vh, range, free) {
    if (follow.anchors.has(p.el)) return true;
    const box = followBox(p, vw, vh);
    if (followShare(box, range) >= 0.5) return true;
    return free && followShare(box, follow.region) >= FOLLOW_FILL && followShare(follow.region, box) >= FOLLOW_FILL;
  }

  function followPairs(rest, mine, vw, vh) {
    const region = follow.region;
    if (!rest.length || !region) return [];
    const ms = [];
    for (const p of mine) if (!follow.pair.has(p.el)) ms.push({ el: p.el, box: followBox(p, vw, vh) });
    for (const el of follow.anchors) {
      if (follow.pair.has(el) || el.isConnected === false || ms.some((m) => m.el === el)) continue;
      const ent = ents.get(el);
      if (!ent || ent.phase !== 'done' || ent.held || (ent.ov && ent.ov.canvas.classList.contains('off')) || !followShown(el)) continue;
      const v = followClip(el, vw, vh);
      if (v) ms.push({ el, box: v.box });
    }
    const span = region.right - region.left;
    const xs = rest.map((p) => ({ p, box: followBox(p, vw, vh), tag: tagOf(p.el) }));
    const out = new Set();
    for (const m of ms) {
      if (!(span < FOLLOW_PAIR_SPAN * (m.box.right - m.box.left))) continue;
      const tag = tagOf(m.el);
      const hit = xs.filter((x) => x.tag === tag && followBeside(m.box, x.box));
      if (hit.length === 1) out.add(hit[0].p);
    }
    return rest.filter((p) => out.has(p));
  }

  function followDiff(a, b) {
    return typeof a === 'string' || typeof b === 'string' ? a !== b : pageSigChanged(a, b);
  }

  function followKey(p) {
    if (p.kind === 'canvas') {
      if (!p.unreadable) return p.sig || null;
      return askScreen && win.top === win.self ? tabPeek(p.el) : null;
    }
    return srcKeyOf(p.el, p.kind) || null;
  }

  function followTick(forced) {
    if (!follow) return;
    const now = performance.now();
    if (!forced && now - follow.at < (follow.misses >= FOLLOW_MISS_MAX ? FOLLOW_IDLE_MS : PAGE_SIG_MS)) return;
    follow.at = now;
    if (playerOpen || doc.fullscreenElement || view.enabled === false || siteDisabled(location.hostname, view.disabledSites)) { followEnd('off'); return; }
    if (followGone()) { followEnd('gone'); return; }
    if (follow.navLeft > 0) {
      follow.navLeft--;
      if (!followHere()) { followEnd('nav'); return; }
    }
    const vw = finiteOr(win.innerWidth, 0);
    const vh = finiteOr(win.innerHeight, 0);
    const round = ++follow.round;
    const { range, taken } = followRange(vw, vh, round);
    const free = !!follow.region && taken < 0.5;
    const all = pageCandidates(vw, vh);
    const mine = all.filter((p) => followMine(p, vw, vh, range, free));
    const pairs = new Set(followPairs(all.filter((p) => !mine.includes(p)), mine, vw, vh));
    const cands = all.filter((p) => mine.includes(p) || pairs.has(p));
    follow.misses = cands.length ? 0 : follow.misses + 1;
    const go = [];
    for (const p of cands) {
      followOne(p, round, now, go);
      if (!follow) return;
    }
    if (!go.length || !ensureHost()) return;
    for (const { p, key } of go) {
      follow.seen.set(p.el, key);
      follow.last.delete(p.el);
      follow.anchors.add(p.el);
      if (pairs.has(p)) follow.pair.add(p.el);
      const kind = p.unreadable ? 'tab' : p.kind;
      let ent = ents.get(p.el);
      if (ent && (ent.kind !== kind || ent.phase !== 'idle')) { drop(ent); ent = null; }
      if (!ent) ent = addEnt(p.el, kind);
      ent.unhit = p.unhit === true;
      if (kind === 'tab') follow.tab = true;
      ent.auto = true;
      ent.from = 'follow';
      activate(ent);
    }
    diag('img-follow', { auto: true, n: go.length });
  }

  function followOne(p, round, now, go) {
    const el = p.el;
    const ent = ents.get(el);
    const held = !!ent && ent.kind === 'tab' && ent.phase === 'done' && ent.held === true;
    if (ent && ent.kind === 'tab' && ent.phase !== 'idle' && p.unreadable && tab && tab.lim) {
      const s = tab.lim.sampling;
      if (s && s.verdict.get(ent) === 'changed') {
        const key = followKey(p);
        if (key) follow.last.set(el, { key, round });
      }
      return;
    }
    if (ent && ent.phase !== 'idle' && !held) {
      if (ent.kind === 'tab' && ent.phase === 'done') followPeek(ent, now);
      return;
    }
    if (ent && ent.st && p.unreadable && follow.seen.has(el) && !(tab && tab.lim)) return;
    if (p.unreadable && !followCanPeek()) { followBlind(el, round); return; }
    const key = followKey(p);
    if (!key) return;
    const prev = follow.last.get(el);
    follow.last.set(el, { key, round });
    const stable = !!prev && prev.round === round - 1 && !followDiff(prev.key, key);
    if (held) {
      const changed = followDiff(key, ent.sig);
      const via = p.unreadable && tab && tab.lim ? 'lim' : 'full';
      if (!changed && p.unreadable && ent.sigVia && ent.sigVia !== via) {
        const n = via === 'lim' ? tab.lim.n : round;
        const x = ent.xSame;
        ent.xSame = { via, n };
        if (!(x && x.via === via && x.n === n - 1)) return;
        Object.assign(ent, { sig: key, sigVia: via, xSame: null });
        if (via !== 'lim') refDrop(ent);
      }
      if (!changed && !tabMovedFrom(ent)) {
        if (ent.peeking || now - ent.heldAt >= FOLLOW_HOLD_MS) followShow(ent, now);
        return;
      }
      ent.peeking = false;
      if (!stable) return;
      drop(ent, 'swapped');
    }
    const seen = follow.seen.get(el);
    if (seen !== undefined && !followDiff(seen, key)) return;
    if (stable) go.push({ p, key });
  }

  function followCanPeek() {
    return !!askScreen && win.top === win.self && (!!tabAsk || (!!tab && tab.track.readyState !== 'ended'));
  }

  function followBlind(el, round) {
    const prev = follow.blind.get(el);
    follow.blind.set(el, round);
    if (prev !== round - 1) return;
    const share = !!askScreen && win.top === win.self;
    followEnd('unreadable');
    if (share) blindAsk = [el];
    tipBall(share ? 'imgTabUseKey' : 'imgPageUnreadable');
  }

  function followHold(ent, now) {
    Object.assign(ent, { held: true, heldAt: now, peeking: false, shownAt: 0, peekN: 0 });
    if (follow) follow.last.delete(ent.img);
    if (ent.ov) show(ent.ov.canvas, false);
  }

  function followShow(ent, now) {
    const peek = ent.peeking === true;
    Object.assign(ent, { held: false, peeking: false });
    if (!peek) Object.assign(ent, { shownAt: now, peekN: 0 });
    place(ent);
  }

  function followPeek(ent, now) {
    if (tab && tab.lim) return;
    if (!ent.shownAt || !(ent.peekN < FOLLOW_PEEKS.length) || now - ent.shownAt < FOLLOW_PEEKS[ent.peekN]) return;
    ent.peekN++;
    Object.assign(ent, { held: true, peeking: true });
    follow.last.delete(ent.img);
    if (ent.ov) show(ent.ov.canvas, false);
  }

  function tabMovedFrom(ent) {
    const a = ent.at;
    if (!a) return true;
    const r = ent.img.getBoundingClientRect();
    return [r.left - a.left, r.top - a.top, r.width - a.width, r.height - a.height].some((d) => !(Math.abs(d) <= TAB_FULL_TOL));
  }

  // ---- 讀不到畫面的閱讀器：請瀏覽器分享這個分頁（plans/yakuru-tab-capture.md）----
  function pageTab(list, trigger, vw, vh) {
    const full = [];
    for (const p of list) {
      let ent = ents.get(p.el);
      if (ent && (ent.kind !== 'tab' || ent.phase !== 'idle')) { drop(ent); ent = null; }
      if (!ent) ent = addEnt(p.el, 'tab');
      ent.unhit = p.unhit === true;
      if (tabFullyVisible(p.rect, p.view, vw, vh)) full.push(ent);
      else idle(ent, 'imgTabPartly');
    }
    if (full.length < list.length) diag('img-page', { action: 'tab-partly', n: list.length - full.length });
    if (!full.length) return;
    if (tab && tab.track.readyState === 'ended') tabStop('ended');
    if (tab) {
      diag('img-page', { action: 'tab-reuse', n: full.length, trigger });
      for (const ent of full) activate(ent);
      return;
    }
    if (trigger === 'menu') {
      diag('img-page', { action: 'tab-key', n: full.length });
      for (const ent of full) idle(ent, 'imgTabUseKey');
      return;
    }
    tabRequest(full, trigger);
  }

  function errName(e) { return isObj(e) && typeof e.name === 'string' ? e.name.slice(0, 40) : 'error'; }
  function stopTracks(list) {
    for (const tr of list || []) { try { if (tr && typeof tr.stop === 'function') tr.stop(); } catch (_) { } }
  }
  function tracksOf(stream) {
    try { return stream && typeof stream.getTracks === 'function' ? [...stream.getTracks()] : []; } catch (_) { return []; }
  }

  function tabRequest(list, trigger) {
    const id = ++tabSeq;
    let pending = null;
    home.back();
    try {
      pending = askScreen.call(media, TAB_ASK_OPTIONS);
    } catch (e) {
      diag('img-page', { action: 'tab-denied', err: errName(e) });
      for (const ent of list) idle(ent, 'imgTabDenied');
      return;
    }
    tabAsk = { id, ents: list };
    for (const ent of list) {
      ent.my = ++seq;
      ent.tabAsk = true;
      ent.phase = 'loading';
      setStatus(ent, 'imgTabAsk', true);
      label(ent);
      place(ent);
    }
    diag('img-page', { action: 'tab-ask', n: list.length, trigger });
    Promise.resolve(pending).then((stream) => tabGranted(id, stream), (e) => tabRefused(id, e));
  }

  function tabGranted(id, stream) {
    const tracks = tracksOf(stream);
    let owned = false;
    try {
      if (!dead && tabAsk && tabAsk.id === id) owned = g(tabStart, 'img-tab-start')(stream, tracks) === true;
      else if (!dead) diag('img-page', { action: 'tab-stale' });
    } finally {
      if (!owned) stopTracks(tracks);
    }
  }

  function tabStart(stream, tracks) {
    const ask = tabAsk;
    tabAsk = null;
    const list = ask.ents.filter((e) => ents.get(e.img) === e && e.tabAsk && e.phase === 'loading');
    for (const e of list) e.tabAsk = false;
    if (!list.length) { diag('img-page', { action: 'tab-stale' }); return false; }
    const track = tracks.find((tr) => tr && tr.kind === 'video') || tracks[0] || null;
    let surface = '';
    try { surface = String(((track && typeof track.getSettings === 'function' && track.getSettings()) || {}).displaySurface || ''); } catch (_) { surface = ''; }
    if (surface !== 'browser') {
      diag('img-page', { action: 'tab-wrong', why: 'surface' });
      for (const e of list) { e.my = ++seq; idle(e, 'imgTabWrong'); }
      followUnsure('wrong');
      return false;
    }
    const video = doc.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.srcObject = stream;
    try { const p = video.play(); if (p && typeof p.then === 'function') p.then(null, () => {}); } catch (_) { }
    tab = { stream, tracks, track, video, onEnd: g(() => tabStop('ended'), 'img-tab-ended'),
      lim: null, limPend: null, unlim: null, limK0: 0, limFails: 0, limNo: false, limBan: [], ping: null, vf: null, vfOn: false, vfcSeen: false };
    tabGone = '';
    track.addEventListener('ended', tab.onEnd);
    win.addEventListener('pagehide', onTabUnload);
    diag('img-page', { action: 'tab-ok', n: list.length });
    for (const e of list) activate(e);
    return true;
  }

  const tabRefused = g((id, e) => {
    if (!tabAsk || tabAsk.id !== id) return;
    const ask = tabAsk;
    tabAsk = null;
    diag('img-page', { action: 'tab-denied', err: errName(e) });
    for (const ent of ask.ents) {
      if (ents.get(ent.img) !== ent || !ent.tabAsk) continue;
      ent.tabAsk = false;
      ent.my = ++seq;
      idle(ent, 'imgTabDenied');
    }
    followUnsure('denied');
  }, 'img-tab-denied');

  function followUnsure(why) {
    if (![...ents.values()].some((e) => e.phase !== 'idle')) {
      if (follow && !follow.tipped) followEnd(why);
      else if (!follow) followPend = null;
    }
  }

  function tabVoid(why) {
    if (!tabAsk) return;
    const ask = tabAsk;
    tabAsk = null;
    diag('img-page', { action: 'tab-cancel', why, n: ask.ents.length });
    for (const ent of ask.ents) {
      if (ents.get(ent.img) !== ent || !ent.tabAsk) continue;
      ent.tabAsk = false;
      stopEnt(ent);
    }
  }

  function tabStop(why) {
    if (!tab) return;
    const t = tab;
    const limited = !!t.lim;
    tab = null;
    tabGone = why;
    limEnd(t);
    try { t.track.removeEventListener('ended', t.onEnd); } catch (_) { }
    stopTracks(t.tracks);
    try { t.video.srcObject = null; } catch (_) { }
    win.removeEventListener('pagehide', onTabUnload);
    diag('img-page', { action: 'tab-stop', why });
    if (limited) for (const ent of [...ents.values()]) if (ent.phase !== 'idle' && limUnchecked(ent)) drop(ent, 'user');
    if (follow && follow.tab && ['ended', 'wrong', 'unload', 'error', 'limit'].includes(why)) followEnd('stream');
  }
  const onTabUnload = g(() => tabStop('unload'), 'img-tab-unload');
  function tabLostKey() { return tabGone === 'wrong' ? 'imgTabWrong' : 'imgPageUnreadable'; }

  function tabCleanup() {
    follow = null;
    followPend = null;
    blindAsk = null;
    if (grabEnd) grabEnd();
    tabAsk = null;
    tabStop('error');
    watchTab();
  }

  const TAB_ACT_EVENTS = Object.freeze(['keydown', 'pointerdown', 'wheel']);
  const TAB_ACT_OPTS = { capture: true, passive: true };
  function tabLive() { return [...ents.values()].filter((e) => e.kind === 'tab' && e.phase !== 'idle' && !e.tabAsk); }
  const onTabAct = g((e) => {
    if (!tabUserAct(e)) return;
    const hit = tabLive();
    const unsent = hit.filter(tabUnsent);
    let kept = 0;
    for (const ent of hit) {
      if (unsent.includes(ent)) tabAbandon(ent, 'imgTabPartly');
      else if (limValid(ent)) { kept++; ent.keptAt = performance.now(); }
      else if (follow && ent.phase === 'done') followHold(ent, performance.now());
      else drop(ent, 'user');
    }
    if (hit.length) diag('img-page', Object.assign({ action: 'tab-user', n: hit.length, unsent: unsent.length, type: e.type }, kept ? { kept } : {}));
    watchTab();
  }, 'img-tab-act');

  function tabUnsent(ent) { return ent.kind === 'tab' && ent.phase === 'loading' && !ent.sent; }
  function tabAbandon(ent, key) {
    if (follow) follow.seen.delete(ent.img);
    ent.my = ++seq;
    for (const h of [ent.req, ent.handle]) if (h && typeof h.abort === 'function') h.abort();
    idle(ent, key);
    tabMaybeStop();
  }
  function tabMaybeStop() {
    if (!tab || tabAsk || follow || [...ents.values()].some((e) => e.kind === 'tab' && e.phase !== 'idle')) return;
    tabStop('unsent');
  }
  function watchTab() {
    if (!dead && tab && tab.lim && !follow) limRelease(tab);
    const want = !dead && tabLive().length > 0;
    if (want === tabWatching) return;
    tabWatching = want;
    for (const type of TAB_ACT_EVENTS) win[want ? 'addEventListener' : 'removeEventListener'](type, onTabAct, TAB_ACT_OPTS);
  }

  function tabQueue(fn) {
    const run = tabBusy.then(fn);
    tabBusy = run.then(() => undefined, () => undefined);
    return run;
  }

  function tabSettle(ent, live) {
    return new Promise((resolve) => {
      if (!raf) return resolve();
      let prev = null;
      let n = 0;
      const tick = g(() => {
        const r = ent.img.getBoundingClientRect();
        const k = [win.innerWidth, win.innerHeight, r.left, r.top, r.width, r.height].join(',');
        n++;
        if (!live() || k === prev || n >= TAB_SETTLE_FRAMES) return resolve();
        prev = k;
        raf(tick);
        return undefined;
      }, 'img-tab-settle');
      raf(tick);
      return undefined;
    });
  }

  function tabBoxOf(el) {
    const r = el.getBoundingClientRect();
    const rect = { left: r.left, top: r.top, width: r.width, height: r.height, right: r.right, bottom: r.bottom };
    const cs = computed(el);
    const { kx, ky } = boxScale(el, rect);
    return { rect, cs, box: imageContentBox(rect, cs, kx, ky) };
  }

  function tabCapture(ent, live) {
    return tabQueue(() => tabSettle(ent, live).then(() => {
      if (!live()) return { issue: 'imgPageUnreadable' };
      if (!tab) return { issue: tabLostKey() };
      const vw = finiteOr(win.innerWidth, 0);
      const vh = finiteOr(win.innerHeight, 0);
      const c = pageFind(vw, vh).find((p) => p.el === ent.img);
      if (!c || !tabFullyVisible(c.rect, c.view, vw, vh)) return { issue: 'imgTabPartly' };
      const read = () => {
        const el = ent.img;
        const b = tabBoxOf(el);
        if (!tabFullyVisible(b.rect, clipBoxOf(el, b.rect, b.cs), finiteOr(win.innerWidth, 0), finiteOr(win.innerHeight, 0))) return 'imgTabPartly';
        return { box: b.box, rect: b.rect, cw: el.width, ch: el.height };
      };
      return tabGrab(read, live, { el: ent.img, tryLim: true }).then((out) => {
        if (out.issue) return out;
        const f = out.frame;
        const at = out.at;
        let sig = null;
        try { sig = sigOf(f.c); } catch (e) { release(f.c); throw e; }
        if (pageSigFlat(sig)) { release(f.c); return { issue: 'imgPageUnreadable' }; }
        return encode(f.c, 0).then((enc) => {
          const keep = out.via === 'lim' && !enc.issue;
          if (!keep) release(f.c);
          return enc.issue ? enc : Object.assign(enc, { sig, crop: at.box, at: at.rect, cw: at.cw, ch: at.ch, w: f.w, h: f.h, via: out.via || 'full', since: out.since, ref: keep ? f.c : null });
        }, (e) => { release(f.c); throw e; });
      });
    }));
  }

  function tabRecheck(ent, valid) {
    return tabQueue(() => {
      if (!valid() || !ent.crop || !ent.at) return 'imgPageUnreadable';
      const read = () => {
        const b = tabBoxOf(ent.img);
        const a = ent.at;
        const off = [b.rect.left - a.left, b.rect.top - a.top, b.rect.width - a.width, b.rect.height - a.height];
        return off.every((d) => Math.abs(d) <= TAB_FULL_TOL) ? { box: b.box } : 'changed';
      };
      return tabGrab(read, valid, { el: ent.img }).then((out) => {
        if (out.issue === 'changed') {
          diag('img-page', { action: 'tab-recheck', ok: true, same: false, moved: true });
          return 'changed';
        }
        if (out.issue === 'imgTabPartly') {
          diag('img-page', { action: 'tab-recheck', ok: true, same: false, moving: true });
          return 'changed';
        }
        if (out.issue) {
          diag('img-page', { action: 'tab-recheck', ok: false, issue: out.issue });
          return out.issue;
        }
        const f = out.frame;
        let sig = null;
        try { sig = sigOf(f.c); } finally { release(f.c); }
        const same = !pageSigChanged(sig, ent.sig);
        diag('img-page', { action: 'tab-recheck', ok: true, same });
        return same ? 'same' : 'changed';
      });
    });
  }

  function tabHide() {
    const undo = [];
    const run = () => { for (const f of undo.splice(0).reverse()) { try { f(); } catch (_) { } } };
    try {
      const st = mk('style', '');
      st.textContent = '.btn,.st,.ov{display:none !important;}';
      rootEl.appendChild(st);
      undo.push(() => st.remove());
      undo.push(holdStyle('z', host, 'z-index', '2147483647'));
      const ball = doc.getElementById(BALL_ID);
      if (ball && ball.style) undo.push(holdStyle('ball', ball, 'display', 'none'));
    } catch (e) {
      run();
      throw e;
    }
    return run;
  }

  const styleHolds = new Map();
  function holdStyle(key, el, k, v) {
    let h = styleHolds.get(key);
    if (!h || h.el !== el) {
      h = { el, n: 0, old: [el.style.getPropertyValue(k), el.style.getPropertyPriority(k)] };
      styleHolds.set(key, h);
    }
    el.style.setProperty(k, v, 'important');
    h.n++;
    let done = false;
    return () => {
      if (done) return;
      done = true;
      if (--h.n > 0 || styleHolds.get(key) !== h) return;
      styleHolds.delete(key);
      if (h.old[0]) el.style.setProperty(k, h.old[0], h.old[1]); else el.style.removeProperty(k);
    };
  }

  function tabMark(spot, color) {
    const m = mk('div', 'mk');
    for (const [k, v] of [['position', 'fixed'], ['display', 'block'], ['margin', '0'], ['padding', '0'], ['border', '0'], ['pointer-events', 'none'], ['z-index', '4']]) m.style.setProperty(k, v);
    px(m, 'width', TAB_MARK_PX);
    px(m, 'height', TAB_MARK_PX);
    px(m, spot.h, 0);
    px(m, spot.v, 0);
    m.style.setProperty('background-color', `rgb(${color.join(', ')})`);
    rootEl.appendChild(m);
    return m;
  }

  function viewSize() {
    const de = doc.documentElement;
    return { w: finiteOr(de && de.clientWidth, 0) || finiteOr(win.innerWidth, 0), h: finiteOr(de && de.clientHeight, 0) || finiteOr(win.innerHeight, 0) };
  }

  function tabGrab(read, live, opts) {
    const o = opts || {};
    const tt = tab;
    if (tt && tt.unlim) return tt.unlim.then(() => tabGrab(read, live, o));
    if (tt && tt.lim) return tabGrabLim(tt, read, live, o);
    return new Promise((resolve) => {
      const t = tab;
      if (!t || !raf || !ensureHost()) return resolve({ issue: t ? 'imgPageUnreadable' : tabLostKey() });
      const v = t.video;
      const FAIL = { issue: 'imgPageUnreadable' };
      const marks = [];
      const colors = tabMarkColors(Math.random);
      const t0 = performance.now();
      let since = t0;
      let stage = 'mark';
      let fresh = false;
      let rafs = 0;
      let wrong = '';
      let finished = false;
      let unhide = null;
      let dot = null;
      let est = null;
      let note = '';
      const finish = (out) => {
        if (finished) return;
        finished = true;
        grabEnd = null;
        try {
          for (const m of marks.splice(0)) m.remove();
          if (dot) release(dot.c);
          if (est) limGrabDone(t, est, out);
        } finally {
          try { if (unhide) unhide(); } finally {
            if (out.wrong) diag('img-page', { action: 'tab-wrong', why: out.wrong });
            if (out.wrong && tab === t) tabStop('wrong');
            diag('img-page', Object.assign({ action: 'tab-grab', ok: !out.issue, issue: out.issue || null, stage, ms: Math.round(performance.now() - t0) }, limNote(t, est, note)));
            resolve(out.wrong ? { issue: 'imgTabWrong' } : out);
          }
        }
      };
      grabEnd = () => finish(FAIL);
      try {
        unhide = tabHide();
        dot = scratch(1, 1);
        const vs = viewSize();
        tabMarkSpots(vs.w, vs.h).forEach((spot, i) => marks.push(tabMark(spot, colors[i])));
      } catch (e) {
        diag('img-page', { action: 'tab-grab', ok: false, where: 'start', message: errMsg(e) });
        return finish(FAIL);
      }
      const hasVfc = typeof v.requestVideoFrameCallback === 'function';
      const onFrame = () => { fresh = true; t.vfcSeen = true; if (!finished) want(); };
      const want = () => { try { if (hasVfc) v.requestVideoFrameCallback(onFrame); } catch (_) { } };
      want();
      const step = () => {
        if (tab !== t || t.track.readyState === 'ended') return { issue: tabLostKey() };
        if (!live()) return FAIL;
        const now = performance.now();
        if (stage === 'lim') {
          if (!est.out) return null;
          if (est.out.frame || est.out.issue) return est.out.frame ? { frame: est.out.frame, at: est.out.at, via: 'lim', since: est.out.since } : { issue: est.out.issue };
          for (const m of marks.splice(0)) m.remove();
          stage = 'clear';
          since = now;
          fresh = false;
          rafs = 0;
          return null;
        }
        rafs++;
        if (fresh || rafs >= 2) {
          const isNew = fresh || !hasVfc;
          fresh = false;
          rafs = 0;
          const sc = tabScale(v.videoWidth, v.videoHeight, win.innerWidth, win.innerHeight);
          let n = 0;
          try { n = sc ? markHits(v, sc, colors, dot) : 0; } catch (e) { if (isSecurityError(e)) return FAIL; throw e; }
          if (stage === 'mark') {
            if (n === marks.length) {
              const target = o.tryLim && limCan(t) ? limTargetFor(t, o.el) : null;
              if (target && typeof target === 'string') note = target;
              else if (target) {
                stage = 'lim';
                est = { L: null, called: false, settled: false, dead: false, out: null, t0: now, k: 0, ms: 0 };
                limOpen(t, est, target, { read, live, el: o.el, colors, marks, sc }).then((r) => { if (!est.out) est.out = r; }, () => { if (!est.out) est.out = { why: 'error' }; });
                return null;
              }
              for (const m of marks.splice(0)) m.remove();
              stage = 'clear';
              since = now;
              return null;
            }
            if (isNew && v.videoWidth > 0) wrong = sc ? 'mark' : 'ratio';
          } else if (sc && n < 4) {
            const at = read();
            if (typeof at === 'string') return { issue: at };
            const f = tabCut(v, sc, at.box);
            if (!f) return FAIL;
            return { frame: f, at };
          }
        }
        if (now - since > TAB_FRAME_MS) return stage === 'mark' && wrong ? { issue: 'imgTabWrong', wrong } : FAIL;
        return null;
      };
      const tick = g(() => {
        if (finished) return;
        let out = FAIL;
        try { out = step(); } finally {
          if (out) finish(out);
          else raf(tick);
        }
      }, 'img-tab-frame');
      raf(tick);
      return undefined;
    });
  }

  function tabCut(v, sc, box, lim) {
    const r = tabCropRect(box, sc, v.videoWidth, v.videoHeight, lim ? lim.origin : undefined);
    if (!r) return null;
    const d = lim ? tabLimDims(r.w, r.h, sc.sx, lim.k0) : pageScaleDims(r.w, r.h);
    if (!d) return null;
    const out = scratch(d.w, d.h);
    try { out.x.drawImage(v, r.x, r.y, r.w, r.h, 0, 0, d.w, d.h); } catch (e) { release(out.c); throw e; }
    return { c: out.c, w: d.w, h: d.h };
  }

  function tabPeek(el) {
    const t = tab;
    if (!t || t.unlim || t.track.readyState === 'ended') return null;
    const s = t.lim ? t.lim.sampling : null;
    if (t.lim ? !s : grabEnd) return null;
    const b = tabBoxOf(el);
    if (!tabFullyVisible(b.rect, clipBoxOf(el, b.rect, b.cs), finiteOr(win.innerWidth, 0), finiteOr(win.innerHeight, 0))) return null;
    if (s && !limInside(t.lim, el, b.box, s.V)) { s.outside = true; return null; }
    if (s && s.keys.has(el)) return s.keys.get(el);
    const v = t.video;
    const sc = s ? s.k : tabScale(v.videoWidth, v.videoHeight, win.innerWidth, win.innerHeight);
    const f = sc ? tabCut(v, sc, b.box, s ? { origin: s.V, k0: t.limK0 } : undefined) : null;
    if (!f) return null;
    let sig = null;
    try { sig = sigOf(f.c); } catch (e) { if (!isSecurityError(e)) throw e; } finally { release(f.c); }
    return sig && !pageSigFlat(sig) ? sig : null;
  }

  function markHits(v, sc, colors, dot) {
    const vs = viewSize();
    let n = 0;
    tabMarkSpots(vs.w, vs.h).forEach((spot, i) => {
      const x = Math.min(v.videoWidth - 1, Math.max(0, Math.floor(spot.x * sc.sx)));
      const y = Math.min(v.videoHeight - 1, Math.max(0, Math.floor(spot.y * sc.sy)));
      dot.x.drawImage(v, x, y, 1, 1, 0, 0, 1, 1);
      if (tabColorMatch(dot.x.getImageData(0, 0, 1, 1).data, colors[i])) n++;
    });
    return n;
  }

  // ---- 只拍閱讀器容器（Element Capture；plans/yakuru-tab-element-capture.md 包 1）----
  const PING_COLORS = Object.freeze(['rgb(1, 2, 3)', 'rgb(3, 1, 2)', 'rgb(2, 3, 1)']);
  const LIM_COUNTED = Object.freeze(['reject', 'timeout', 'silent', 'ratio', 'iso', 'gone', 'host', 'outside', 'moving', 'error']);
  const LIM_NEVER = Object.freeze(['unsupported', 'noeffect', 'nocapt']);

  function frameNow(ts) { return typeof ts === 'number' && Number.isFinite(ts) ? ts : performance.now(); }

  function limLoop(fn) {
    return new Promise((resolve, reject) => {
      const tick = (ts) => {
        let out;
        try { out = fn(frameNow(ts)); } catch (e) { reject(e); return; }
        if (out === undefined) raf(tick); else resolve(out);
      };
      raf(tick);
    });
  }

  function limWait(fn) {
    return new Promise((resolve) => {
      let over = false;
      const end = (x) => { if (!over) { over = true; resolve(x); } };
      let p;
      try { p = fn(); } catch (e) { p = Promise.reject(e || new Error('x')); }
      Promise.resolve(p).then((value) => end({ value }), (error) => end({ error: error || true }));
      const c = { start: null, prev: null };
      const tick = (ts) => {
        if (over) return;
        const now = limSince(c, frameNow(ts));
        if (now - c.start > TAB_FRAME_MS) end({ timeout: true }); else raf(tick);
      };
      raf(tick);
    });
  }

  function limSince(c, now) {
    if (c.start === null || now - c.prev > TAB_STALL_MS) c.start = now;
    c.prev = now;
    return now;
  }

  function limCan(t) {
    return !!follow && !t.lim && !t.limPend && !t.unlim && !t.limNo && t.limFails < TAB_LIM_TRIES;
  }

  function limTargetFor(t, el) {
    if (!limFrom || typeof t.track.restrictTo !== 'function' || typeof t.video.requestVideoFrameCallback !== 'function') {
      t.limNo = true;
      return 'unsupported';
    }
    if (!t.vfcSeen) return 'novfc';
    return (el && tabTargetOf(t, el)) || 'notarget';
  }

  function tabTargetOf(t, el) {
    const vw = finiteOr(win.innerWidth, 0);
    const vh = finiteOr(win.innerHeight, 0);
    const els = [el];
    for (const e of ents.values()) {
      if (e.kind !== 'tab' || e.phase === 'idle' || e.img === el || e.img.isConnected === false) continue;
      const r = e.img.getBoundingClientRect();
      if (tabFullyVisible(r, clipBoxOf(e.img, r, computed(e.img)), vw, vh)) els.push(e.img);
    }
    const T = TAB_FULL_TOL;
    const within = (a, b) => a.left >= b.left - T && a.top >= b.top - T && a.right <= b.right + T && a.bottom <= b.bottom + T;
    const view = { left: 0, top: 0, right: vw, bottom: vh };
    const boxes = els.map((e) => e.getBoundingClientRect());
    const chains = els.map(followUp);
    const ball = doc.getElementById(BALL_ID);
    const mine = [...(host ? followUp(host) : []), ...(ball ? [ball, ...followUp(ball)] : [])];
    let pick = null;
    for (const n of chains[0]) {
      if (n === doc.body || n === doc.documentElement || !chains.every((c) => c.includes(n))) continue;
      const r = n.getBoundingClientRect();
      if (!(r.right > r.left && r.bottom > r.top) || !within(r, view) || !boxes.every((b) => within(b, r))) continue;
      const s = computed(n) || {};
      if (['contents', 'inline', 'none'].includes(s.display) || s.transformStyle === 'preserve-3d' || !followShown(n)) continue;
      if (t.limBan.some((b) => b === n || followUp(n).includes(b)) || mine.includes(n)) continue;
      pick = n;
    }
    return pick;
  }

  function limStackCtx(n) {
    const s = computed(n) || {};
    const set = (k) => !!s[k] && s[k] !== 'none';
    const pos = String(s.position || 'static');
    if (s.isolation === 'isolate' || pos === 'fixed' || pos === 'sticky' || (pos !== 'static' && String(s.zIndex || 'auto') !== 'auto')) return true;
    if (['transform', 'filter', 'backdropFilter', 'perspective', 'clipPath', 'maskImage'].some(set)) return true;
    if ((s.opacity !== undefined && s.opacity !== '' && Number(s.opacity) < 1) || (!!s.mixBlendMode && s.mixBlendMode !== 'normal')) return true;
    return /(?:^|[\s,])(?:transform|opacity|filter)(?:$|[\s,])/.test(String(s.willChange || '')) || /paint|layout|strict|content/.test(String(s.contain || ''));
  }

  function limIsoOn(L) {
    const s = L.target.style;
    const ours = !!L.iso && s.getPropertyValue('isolation') === 'isolate' && s.getPropertyPriority('isolation') === 'important';
    if (!ours) L.iso = { old: s.getPropertyValue('isolation'), pri: s.getPropertyPriority('isolation') };
    s.setProperty('isolation', 'isolate', 'important');
    return (computed(L.target) || {}).isolation === 'isolate';
  }

  function limIsoOff(L) {
    if (!L || !L.iso) return;
    const w = L.iso;
    L.iso = null;
    try {
      const s = L.target.style;
      if (s.getPropertyValue('isolation') !== 'isolate' || s.getPropertyPriority('isolation') !== 'important') return;
      if (w.old) s.setProperty('isolation', w.old, w.pri); else s.removeProperty('isolation');
    } catch (_) { }
  }

  function limView(L) {
    const r = L.target.getBoundingClientRect();
    const V = { left: Math.max(r.left, 0), top: Math.max(r.top, 0), right: Math.min(r.right, finiteOr(win.innerWidth, 0)), bottom: Math.min(r.bottom, finiteOr(win.innerHeight, 0)) };
    return V.right > V.left && V.bottom > V.top ? V : null;
  }

  function limInside(L, el, box, V) {
    const T = TAB_FULL_TOL;
    return !!el && !!box && !!V && followUp(el).includes(L.target)
      && box.left >= V.left - T && box.top >= V.top - T && box.right <= V.right + T && box.bottom <= V.bottom + T;
  }

  function limPingOn(t) {
    if (t.ping && t.ping.el.isConnected !== false) return;
    if (t.ping) t.ping.el.remove();
    t.ping = null;
    if (!ensureHost()) return;
    const el = mk('div', 'pg');
    for (const [k, v] of [['position', 'fixed'], ['display', 'block'], ['left', '0px'], ['top', '50%'], ['width', '1px'], ['height', '1px'], ['margin', '0'],
      ['padding', '0'], ['border', '0'], ['pointer-events', 'none'], ['z-index', '5'], ['background-color', PING_COLORS[0]]]) el.style.setProperty(k, v);
    rootEl.appendChild(el);
    t.ping = { el, i: 0, at: null, frame: null, rafAt: -Infinity, wait: false };
  }
  function limPingOff(t) {
    if (t.ping) t.ping.el.remove();
    t.ping = null;
    t.vfOn = false;
  }

  function limPing(t, now) {
    const p = t.ping;
    if (!p) return null;
    if (p.frame === now) return p.at;
    if (p.wait && now - p.rafAt < TAB_PING_MS) return null;
    p.i = (p.i + 1) % PING_COLORS.length;
    p.el.style.setProperty('background-color', PING_COLORS[p.i]);
    p.at = performance.now();
    Object.assign(p, { frame: now, rafAt: now, wait: true });
    return p.at;
  }

  function limNudge(t, w, now) {
    if (w.since === null) {
      w.since = limPing(t, now);
      w.n0 = t.vf ? t.vf.n : 0;
      return;
    }
    if (t.ping && now - t.ping.rafAt >= TAB_PING_MS) limPing(t, now);
  }

  function limVfc(t) {
    if (t.vfOn) return;
    t.vfOn = true;
    const gen = (t.vfGen = (t.vfGen || 0) + 1);
    const cb = (_, meta) => {
      if (!t.vfOn || t.vfGen !== gen) return;
      const m = meta || {};
      t.vfcSeen = true;
      t.vf = { cap: m.captureTime, w: m.width, h: m.height, n: (t.vf ? t.vf.n : 0) + 1 };
      if (t.ping && t.ping.at !== null && typeof m.captureTime === 'number' && m.captureTime > t.ping.at) t.ping.wait = false;
      try { t.video.requestVideoFrameCallback(cb); } catch (_) { t.vfOn = false; }
    };
    try { t.video.requestVideoFrameCallback(cb); } catch (_) { t.vfOn = false; }
  }

  function limFresh(t, w, loose) {
    const vf = t.vf;
    const v = t.video;
    if (w.since === null || !vf || v.videoWidth !== vf.w || v.videoHeight !== vf.h) return false;
    if (typeof vf.cap === 'number') return vf.cap > w.since;
    return !!loose && vf.n > w.n0;
  }

  function limCount(t, why) {
    if (LIM_NEVER.includes(why)) t.limNo = true;
    else if (LIM_COUNTED.includes(why)) t.limFails++;
  }

  async function limOpen(t, est, target, x) {
    const L = { target, rt: null, iso: null, isoReadds: 0, round: null, roundAt: 0, stuckAt: 0, n: 0, checkAt: 0, geo: null, prevAt: null, stalled: false, paused: false,
      sampling: null, idle: 0, lapse: false, sum: '' };
    const gone = () => est.dead || tab !== t || t.track.readyState === 'ended' || t.limPend !== L || !x.live();
    est.L = L;
    est.tag = String(target.tagName || '').toLowerCase().slice(0, 16);
    t.limPend = L;
    t.limK0 = x.sc.sx;
    let dot = null;
    try {
      if (!limStackCtx(target) && !limIsoOn(L)) return await limFail(t, est, 'iso', x);
      const rt = await limWait(() => limFrom(target));
      if (gone()) return { why: 'gone' };
      if (rt.timeout || rt.error || !rt.value) return await limFail(t, est, rt.timeout ? 'timeout' : 'reject', x);
      est.called = true;
      const r = await limWait(() => t.track.restrictTo(rt.value));
      if (gone()) return { why: 'gone' };
      if (r.timeout || r.error) return await limFail(t, est, r.timeout ? 'timeout' : 'reject', x);
      L.rt = rt.value;
      limPingOn(t);
      limVfc(t);
      if (t.ping) t.ping.wait = false;
      dot = scratch(1, 1);
      const n0 = t.vf ? t.vf.n : 0;
      const w = { since: null };
      const c = { start: null, prev: null };
      let capped = false;
      let full = false;
      let other = false;
      const out = await limLoop((now) => {
        if (gone()) return { why: 'gone' };
        limSince(c, now);
        limNudge(t, w, now);
        const vf = t.vf;
        if (!capped && vf && vf.n > n0) {
          capped = true;
          if (!(typeof vf.cap === 'number' && Number.isFinite(vf.cap))) return { why: 'nocapt' };
        }
        if (limFresh(t, w)) {
          const v = t.video;
          const sc = tabScale(vf.w, vf.h, win.innerWidth, win.innerHeight);
          let hit = 0;
          try { hit = sc ? markHits(v, sc, x.colors, dot) : 0; } catch (e) { if (!isSecurityError(e)) throw e; }
          if (hit > 0) full = true;
          else {
            const V = limView(L);
            const k = V ? tabScale(vf.w, vf.h, V.right - V.left, V.bottom - V.top) : null;
            if (k) {
              t.limPend = null;
              t.lim = L;
              est.settled = true;
              Object.assign(L, { roundAt: now, stuckAt: now, checkAt: now });
              est.k = Math.round(k.sx * 1000) / 1000;
              est.ms = Math.round(now - est.t0);
              const at = x.read();
              if (typeof at === 'string') return (est.out = { issue: at });
              if (!limInside(L, x.el, at.box, V)) { limDrop(t, 'outside'); return (est.out = { issue: 'imgPageUnreadable' }); }
              const f = tabCut(v, k, at.box, { origin: V, k0: t.limK0 });
              return (est.out = f ? { frame: f, at, since: w.since } : { issue: 'imgPageUnreadable' });
            }
            other = true;
          }
        }
        return now - c.start > TAB_FRAME_MS ? { why: other ? 'ratio' : (full ? 'noeffect' : 'silent') } : undefined;
      });
      if (est.settled || out.why === 'gone') return out;
      return await limFail(t, est, out.why, x);
    } catch (e) {
      if (est.settled) return est.out || { issue: 'imgPageUnreadable' };
      return await limFail(t, est, 'error', x);
    } finally {
      if (dot) release(dot.c);
    }
  }

  async function limFail(t, est, why, x) {
    const L = est.L;
    est.why = why;
    limIsoOff(L);
    if (t.limPend === L) t.limPend = null;
    limCount(t, why);
    if (est.dead || est.settled) return { why };
    est.settled = true;
    if (!est.called) return { why };
    const ok = await limOff(t, { colors: x.colors, marks: x.marks });
    return ok === true ? { why } : { why, stop: true };
  }

  function limGrabDone(t, est, out) {
    est.dead = true;
    const r = est.out;
    if (r && r.frame && (!out || out.frame !== r.frame)) release(r.frame.c);
    if (est.settled) return;
    est.settled = true;
    est.why = 'abort';
    limIsoOff(est.L);
    if (est.L && t.limPend === est.L) t.limPend = null;
    if (est.called && !dead && tab === t && t.track.readyState !== 'ended') limOff(t);
  }

  function limNote(t, est, note) {
    if (est) return est.why ? { lim: est.why, limFails: t.limFails } : { lim: 'ok', k: est.k, limMs: est.ms, tag: est.tag, limFails: t.limFails };
    return note ? { lim: note, limFails: t.limFails } : {};
  }

  function limOff(t, reuse) {
    if (t.unlim) return t.unlim;
    const p = limOffRun(t, reuse).catch(() => { if (tab === t) tabStop('limit'); return false; }).then((ok) => {
      if (t.unlim === p) t.unlim = null;
      return ok;
    });
    t.unlim = p;
    return p;
  }

  async function limOffRun(t, reuse) {
    const t0 = performance.now();
    const alive = () => !dead && tab === t && t.track.readyState !== 'ended';
    const fail = () => {
      diag('img-page', { action: 'tab-unlim', ok: false, ms: Math.round(performance.now() - t0) });
      if (tab === t) tabStop('limit');
      return false;
    };
    const r = await limWait(() => t.track.restrictTo(null));
    if (!alive()) return 'gone';
    if (r.timeout || r.error) return fail();
    limPingOn(t);
    limVfc(t);
    if (t.ping) t.ping.wait = false;
    const undo = [];
    let own = [];
    let cols = null;
    let dot = null;
    const reuseOk = () => !!reuse && reuse.marks.length === 4 && reuse.marks.every((m) => m.isConnected !== false);
    try {
      if (host) undo.push(holdStyle('z', host, 'z-index', '2147483647'));
      const ball = doc.getElementById(BALL_ID);
      if (ball && ball.style) undo.push(holdStyle('ball', ball, 'display', 'none'));
      dot = scratch(1, 1);
      const w = { since: null };
      const c = { start: null, prev: null };
      const out = await limLoop((now) => {
        if (!alive()) return 'gone';
        if (!own.length && !reuseOk()) {
          cols = tabMarkColors(Math.random);
          const vs = viewSize();
          own = tabMarkSpots(vs.w, vs.h).map((spot, i) => tabMark(spot, cols[i]));
          w.since = null;
        }
        limSince(c, now);
        limNudge(t, w, now);
        if (limFresh(t, w, true)) {
          const vf = t.vf;
          const sc = tabScale(vf.w, vf.h, win.innerWidth, win.innerHeight);
          try { if (sc && markHits(t.video, sc, own.length ? cols : reuse.colors, dot) === 4) return 'ok'; } catch (e) { if (!isSecurityError(e)) throw e; }
        }
        return now - c.start > TAB_FRAME_MS ? 'fail' : undefined;
      });
      if (out === 'gone') return 'gone';
      if (out !== 'ok') return fail();
      limPingOff(t);
      diag('img-page', { action: 'tab-unlim', ok: true, ms: Math.round(performance.now() - t0) });
      return true;
    } finally {
      for (const m of own) m.remove();
      for (const f of undo.reverse()) { try { f(); } catch (_) { } }
      if (dot) release(dot.c);
    }
  }

  function limDrop(t, why) {
    const L = t.lim;
    if (!L) return;
    t.lim = null;
    limIsoOff(L);
    if (why === 'outside') t.limBan.push(L.target);
    limCount(t, why);
    diag('img-page', { action: 'tab-lim-drop', why, limFails: t.limFails });
    limOff(t);
    const now = performance.now();
    for (const ent of [...ents.values()]) {
      if (ent.kind !== 'tab' || ents.get(ent.img) !== ent) continue;
      if (ent.phase === 'done') {
        if (follow) followHold(ent, now); else drop(ent, 'user');
      } else if (ent.phase === 'loading' && ent.sent && limUnchecked(ent)) drop(ent, 'user');
    }
  }

  function limUnchecked(ent) {
    return ent.kind === 'tab' && ent.keptAt > ent.limOkSince;
  }

  function limRelease(t) {
    if (!t || !t.lim) return false;
    const L = t.lim;
    t.lim = null;
    limIsoOff(L);
    diag('img-page', { action: 'tab-lim-drop', why: 'follow', limFails: t.limFails });
    limOff(t);
    return true;
  }

  function limEnd(t) {
    if (!t) return;
    limIsoOff(t.lim);
    limIsoOff(t.limPend);
    t.lim = null;
    t.limPend = null;
    limPingOff(t);
  }

  function limRound(t, now) {
    const L = t.lim;
    const V = limView(L);
    const geo = [0, 0, finiteOr(win.innerWidth, 0), finiteOr(win.innerHeight, 0)];
    geo.push(...(V ? [V.left, V.top, V.right, V.bottom] : [0, 0, 0, 0]));
    for (const e of ents.values()) {
      if (e.kind !== 'tab' || e.phase === 'idle') continue;
      const r = e.img.getBoundingClientRect();
      geo.push(r.left, r.top, r.right, r.bottom);
    }
    const moving = !!L.geo && (L.geo.length !== geo.length || geo.some((x, i) => !(Math.abs(x - L.geo[i]) < 1)));
    L.geo = geo;
    const gap = L.prevAt === null ? 0 : Math.max(0, now - L.prevAt);
    L.prevAt = now;
    const stall = gap > TAB_STALL_MS;
    const dt = stall ? 0 : gap;
    if (stall) {
      L.round = null;
      if (!L.stalled) L.stuckAt = now;
      limLapse(L, now, 'stall');
    }
    L.stalled = stall;
    if (L.paused) L.stuckAt = now;
    if (moving) L.round = null;
    else L.idle += dt;
    if (now - L.stuckAt > TAB_MOVE_MAX) return limDrop(t, 'moving');
    if (L.idle > PAGE_SIG_MS + TAB_FRAME_MS || now - L.roundAt > FOLLOW_HOLD_MS) limLapse(L, now, 'lapse');
    if (now - L.checkAt >= PAGE_SIG_MS) {
      L.checkAt = now;
      const why = limCheck(t, L);
      if (t.lim !== L) return undefined;
      if (why && why !== 'pause') return limDrop(t, why);
      L.paused = why === 'pause';
      if (L.paused) { L.round = null; L.stuckAt = now; }
      if ((L.paused || moving) && follow && now - follow.at >= PAGE_SIG_MS) followTick(true);
      if (t.lim !== L) return undefined;
    }
    if (moving || L.paused) return undefined;
    if (!L.round) {
      if (now - L.roundAt < PAGE_SIG_MS) return undefined;
      L.round = { at: now, since: null, still: 0 };
    } else L.round.still += dt;
    const R = L.round;
    limNudge(t, R, now);
    const k = V && limFresh(t, R) ? tabScale(t.vf.w, t.vf.h, V.right - V.left, V.bottom - V.top) : null;
    if (k) {
      const s = { k, V, since: R.since, outside: false, keys: new Map(), verdict: new Map() };
      L.sampling = s;
      try {
        limJudgeAll(t, L, s, now);
        followTick(true);
      } finally { L.sampling = null; }
      if (t.lim !== L) return undefined;
      if (s.outside) return limDrop(t, 'outside');
      Object.assign(L, { roundAt: now, stuckAt: now, round: null, idle: 0, lapse: false });
      L.n++;
      return undefined;
    }
    if (R.still > TAB_FRAME_MS) return limDrop(t, 'silent');
    return undefined;
  }

  function limJudgeAll(t, L, s, now) {
    const n = { same: 0, changed: 0, none: 0, part: 0 };
    for (const ent of [...ents.values()]) {
      if (ent.kind !== 'tab' || ent.phase === 'idle' || !ent.sent || !ent.sig) continue;
      const v = limJudge(t, L, s, ent);
      s.verdict.set(ent, v.v);
      if (v.part) n.part++;
      if (v.v === 'changed') { n.changed++; ent.limChanged = true; }
      else if (v.v === 'same') {
        n.same++;
        ent.limOkAt = now;
        ent.limOkSince = s.since;
        if (ent.held) followShow(ent, now);
      } else {
        n.none++;
        if (ent.phase === 'done' && !ent.held) followHold(ent, now);
      }
    }
    const sum = `${n.same},${n.changed},${n.none},${n.part}`;
    if (sum !== L.sum) {
      L.sum = sum;
      diag('img-page', Object.assign({ action: 'tab-lim-judge' }, n));
    }
  }

  function limJudge(t, L, s, ent) {
    const el = ent.img;
    const none = { v: '', part: false };
    if (el.isConnected === false || !followUp(el).includes(L.target)) return none;
    const vw = finiteOr(win.innerWidth, 0);
    const vh = finiteOr(win.innerHeight, 0);
    const b = tabBoxOf(el);
    const clip = clipBoxOf(el, b.rect, b.cs);
    const V = s.V;
    const v = t.video;
    if (tabFullyVisible(b.rect, clip, vw, vh) && limInside(L, el, b.box, V)) {
      const f = tabCut(v, s.k, b.box, { origin: V, k0: t.limK0 });
      if (!f) return none;
      let sig = null;
      try { sig = sigOf(f.c); } catch (e) { release(f.c); if (isSecurityError(e)) return none; throw e; }
      const flat = pageSigFlat(sig);
      s.keys.set(el, flat ? null : sig);
      if (flat || pageSigChanged(sig, ent.sig)) { release(f.c); return { v: 'changed', part: false }; }
      if (ent.sigVia === 'lim') { release(f.c); return { v: 'same', part: false }; }
      const x = ent.xSame;
      ent.xSame = { via: 'lim', n: L.n };
      if (!(x && x.via === 'lim' && x.n === L.n - 1)) { release(f.c); return none; }
      Object.assign(ent, { sig, sigVia: 'lim', xSame: null });
      refKeep(ent, f.c);
      return { v: 'same', part: false };
    }
    const bx = b.box;
    const P = { left: Math.max(bx.left, clip.left, V.left), top: Math.max(bx.top, clip.top, V.top), right: Math.min(bx.right, clip.right, V.right), bottom: Math.min(bx.bottom, clip.bottom, V.bottom) };
    const bw = bx.right - bx.left;
    const bh = bx.bottom - bx.top;
    const seen = P.right > P.left && P.bottom > P.top ? (P.right - P.left) * (P.bottom - P.top) : 0;
    if (!(bw > 0 && bh > 0) || seen < TAB_PART_MIN * bw * bh) return none;
    const ref = ent.ref;
    if (!ref || ent.sigVia !== 'lim' || !(ref.width > 0 && ref.height > 0)) return none;
    const r = tabCropRect(P, s.k, v.videoWidth, v.videoHeight, V);
    if (!r) return none;
    const Q = { left: V.left + r.x / s.k.sx, top: V.top + r.y / s.k.sy, right: V.left + (r.x + r.w) / s.k.sx, bottom: V.top + (r.y + r.h) / s.k.sy };
    const rp = [(Q.left - bx.left) / bw * ref.width, (Q.top - bx.top) / bh * ref.height, (Q.right - Q.left) / bw * ref.width, (Q.bottom - Q.top) / bh * ref.height];
    let f = null;
    let a = null;
    let c = null;
    try {
      f = tabCut(v, s.k, P, { origin: V, k0: t.limK0 });
      if (!f) return none;
      a = sigOf(f.c);
      c = sigOf(ref, rp);
    } catch (e) { if (isSecurityError(e)) return none; throw e; } finally { if (f) release(f.c); }
    const fa = pageSigFlat(a);
    const fc = pageSigFlat(c);
    if (fa && fc) return { v: '', part: true };
    return { v: fa !== fc || pageSigChanged(a, c) ? 'changed' : 'same', part: true };
  }

  function limValid(ent) {
    const L = tab && tab.lim;
    if (!L || ent.kind !== 'tab') return false;
    const now = performance.now();
    return ent.limOkAt >= L.roundAt && !L.lapse && L.idle <= PAGE_SIG_MS + TAB_FRAME_MS && now - L.roundAt <= FOLLOW_HOLD_MS
      && !(L.prevAt !== null && now - L.prevAt > TAB_STALL_MS);
  }

  function limLapse(L, now, why) {
    if (L.lapse) return;
    L.lapse = true;
    limHoldAll(now, why);
  }

  function limHoldAll(now, why) {
    let n = 0;
    for (const ent of [...ents.values()]) {
      if (ent.kind !== 'tab' || ent.phase !== 'done' || ent.held) continue;
      followHold(ent, now);
      n++;
    }
    if (n) diag('img-page', { action: 'tab-lim-hold', why, n });
  }

  const refs = [];
  function refKeep(ent, c) {
    refDrop(ent);
    if (!c) return;
    ent.ref = c;
    refs.push(ent);
    while (refs.length > TAB_REF_KEEP) refDrop(refs[0]);
  }
  function refDrop(ent) {
    const i = refs.indexOf(ent);
    if (i !== -1) refs.splice(i, 1);
    if (ent.ref) { release(ent.ref); ent.ref = null; }
  }

  function limCheck(t, L) {
    if (t.track.readyState === 'ended') { if (tab === t) tabStop('ended'); return 'pause'; }
    const n = L.target;
    if (n.isConnected === false || !followShown(n)) return 'gone';
    const ball = doc.getElementById(BALL_ID);
    if ((host && followUp(host).includes(n)) || (ball && (ball === n || followUp(ball).includes(n)))) return 'host';
    if (L.iso ? (computed(n) || {}).isolation !== 'isolate' : !limStackCtx(n)) {
      if (L.isoReadds >= TAB_ISO_READD) return 'iso';
      L.isoReadds++;
      limIsoOn(L);
      diag('img-page', { action: 'tab-lim-iso', n: L.isoReadds });
      return 'pause';
    }
    const V = limView(L);
    const vw = finiteOr(win.innerWidth, 0);
    const vh = finiteOr(win.innerHeight, 0);
    const els = [...ents.values()].filter((e) => e.kind === 'tab' && e.phase !== 'idle').map((e) => e.img);
    if (follow && follow.region) {
      for (const p of pageCandidates(vw, vh)) if (p.unreadable && !els.includes(p.el) && followShare(followBox(p, vw, vh), follow.region) >= 0.5) els.push(p.el);
    }
    const T = TAB_FULL_TOL;
    for (const el of els) {
      if (el.isConnected === false) continue;
      const r = el.getBoundingClientRect();
      const c = clipBoxOf(el, r, computed(el));
      const b = { left: Math.max(c.left, 0), top: Math.max(c.top, 0), right: Math.min(c.right, vw), bottom: Math.min(c.bottom, vh) };
      const seen = b.right > b.left && b.bottom > b.top ? (b.right - b.left) * (b.bottom - b.top) : 0;
      if (!(r.width * r.height > 0) || seen < TAB_PART_MIN * r.width * r.height) continue;
      if (!followUp(el).includes(n) || !V || b.left < V.left - T || b.top < V.top - T || b.right > V.right + T || b.bottom > V.bottom + T) return 'outside';
    }
    return V ? '' : 'pause';
  }

  function tabGrabLim(t, read, live, o) {
    const L = t.lim;
    const t0 = performance.now();
    const w = { since: null };
    let prev = null;
    let geo = null;
    let still = 0;
    let total = 0;
    return limLoop((now) => {
      if (tab !== t || t.track.readyState === 'ended') return { issue: tabLostKey() };
      if (!live()) return { issue: 'imgPageUnreadable' };
      if (t.lim !== L) return { again: true };
      const gap = prev === null ? 0 : Math.max(0, now - prev);
      prev = now;
      if (gap > TAB_STALL_MS) { still = 0; total = 0; }
      const dt = gap > TAB_STALL_MS ? 0 : gap;
      total += dt;
      const V = limView(L);
      const r = o.el ? o.el.getBoundingClientRect() : null;
      const g2 = [finiteOr(win.innerWidth, 0), finiteOr(win.innerHeight, 0), ...(V ? [V.left, V.top, V.right, V.bottom] : [0, 0, 0, 0]), ...(r ? [r.left, r.top, r.right, r.bottom] : [])];
      const moved = !!geo && g2.some((x, i) => !(Math.abs(x - geo[i]) < 1));
      geo = g2;
      if (moved) { w.since = null; still = 0; } else still += dt;
      if (total > FOLLOW_HOLD_MS) return { issue: 'imgTabPartly' };
      if (moved) return undefined;
      if (!V) {
        const at = read();
        if (typeof at === 'string') return { issue: at };
        limDrop(t, 'outside');
        return { again: true };
      }
      limNudge(t, w, now);
      const k = V && limFresh(t, w) ? tabScale(t.vf.w, t.vf.h, V.right - V.left, V.bottom - V.top) : null;
      if (k) {
        const at = read();
        if (typeof at === 'string') return { issue: at };
        if (!limInside(L, o.el, at.box, V)) { limDrop(t, 'outside'); return { again: true }; }
        const f = tabCut(t.video, k, at.box, { origin: V, k0: t.limK0 });
        return f ? { frame: f, at, via: 'lim', since: w.since } : { issue: 'imgPageUnreadable' };
      }
      if (still > TAB_FRAME_MS) { limDrop(t, 'silent'); return { again: true }; }
      return undefined;
    }).then((out) => {
      diag('img-page', { action: 'tab-grab', ok: !out.issue && !out.again, issue: out.issue || null, stage: 'lim', ms: Math.round(performance.now() - t0) });
      return out.again ? tabGrab(read, live, Object.assign({}, o, { tryLim: false })) : out;
    });
  }

  function onPageKey(e) {
    if (!e || e.isTrusted !== true || e.repeat === true || !pageKeyMatch(e)) return;
    if (isWriteHost(e.target) || isWriteHost(doc.activeElement) || editable(e.target) || editable(doc.activeElement)) return;
    const r = togglePage('key');
    if ((r === 'restored' || r === 'started') && typeof e.preventDefault === 'function') e.preventDefault();
  }

  function editable(el) {
    for (let n = el, d = 0; n && n.nodeType === 1 && d < 64; d++, n = n.parentNode) {
      if (/^(?:INPUT|TEXTAREA|SELECT)$/.test(tagOf(n)) || n.isContentEditable === true) return true;
      const ce = attrOfEl(n, 'contenteditable');
      if (ce !== null && String(ce).toLowerCase() !== 'false') return true;
      if (/^(?:textbox|combobox)$/.test(String(attrOfEl(n, 'role') || '').toLowerCase())) return true;
    }
    return false;
  }

  function maybeArm(el) {
    const kind = pageKindOf(el);
    if (!kind || kind === 'img') return;
    const vw = finiteOr(win.innerWidth, 0);
    const vh = finiteOr(win.innerHeight, 0);
    if (pageVisibleArea(el.getBoundingClientRect(), vw, vh) >= PAGE_MIN_VIEW * vw * vh) arm(kind);
  }

  function pageProbe() {
    if (armed || dead || playerOpen || doc.fullscreenElement || view.enabled === false || siteDisabled(location.hostname, view.disabledSites)) return;
    const vw = finiteOr(win.innerWidth, 0);
    const vh = finiteOr(win.innerHeight, 0);
    const picks = content === '0' ? withAnyContent(() => pageFind(vw, vh)) : pageFind(vw, vh);
    const p = picks.find((c) => c.kind !== 'img');
    if (p) arm(p.kind);
  }

  function arm(kind) {
    if (armed) return;
    armed = true;
    diag('img-page', { action: 'arm', kind });
    for (const cb of armCbs.splice(0)) { try { cb(); } catch (e) { diag('img-page', { action: 'menu-error', message: errMsg(e) }); } }
  }

  // ---- 啟動（閒置）：只讀快照、聽事件 ----
  diag('img-init', { enabled: view.enabled, known: view.known, minSize: view.minSize });
  listen(win, 'pointermove', onMove, { capture: true, passive: true });
  listen(win, 'popstate', navCheck);
  listen(doc, 'fullscreenchange', () => { if (doc.fullscreenElement) { clearAll('fullscreen'); tabStop('fullscreen'); followEnd('off'); } });
  listen(win, 'keydown', onPageKey, true);
  watchSettings(g(onSaved, 'img-saved'));

  return {
    isDead: () => dead,
    setSitePlayerOpen: g(setSitePlayerOpen, 'img-site-player'),
    pageAvailable: () => { g(pageProbe, 'img-page')(); return armed && !dead && view.enabled !== false && !siteDisabled(location.hostname, view.disabledSites); },
    pageOn: () => !dead && (!!follow || pageActive(finiteOr(win.innerWidth, 0), finiteOr(win.innerHeight, 0)).length > 0),
    togglePage: g(togglePage, 'img-page'),
    setTip: (fn) => { tipFn = typeof fn === 'function' ? fn : null; },
    whenReady: (cb) => { if (armed) cb(); else armCbs.push(cb); },
  };
}

// 寫作輔助面板（快速鍵叫出；plans/imt-lite-m6-write.md 第 2 批、Claude 修訂與審查後修訂）

const WRT_TOAST_MS = 4000;
const WRT_HOST_READD_MAX = 3;
const WRT_LANG_KEYS = Object.freeze({ auto: 'wrtLangAuto', 'zh-TW': 'wrtLangZhTW', 'zh-CN': 'wrtLangZhCN', en: 'wrtLangEn', ja: 'wrtLangJa', ko: 'wrtLangKo' });
const WRT_TONE_KEYS = Object.freeze({ neutral: 'wrtToneNeutral', formal: 'wrtToneFormal', casual: 'wrtToneCasual' });
const WRT_ACTION_KEYS = Object.freeze({ polish: 'wrtActPolish', compose: 'wrtActCompose', translate: 'wrtActTranslate' });
const WRT_SHIELD_EVENTS = Object.freeze(['input', 'beforeinput', 'textInput', 'paste', 'copy', 'cut',
  'compositionstart', 'compositionupdate', 'compositionend', 'drop', 'dragstart']);

const WRT_CSS = [
  '.panel{position:fixed;top:16px;left:50%;transform:translateX(-50%);box-sizing:border-box;display:none;flex-direction:column;gap:8px;'
    + 'width:min(560px, calc(100vw - 16px));max-height:calc(100vh - 32px);overflow:auto;padding:12px 14px;border-radius:10px;'
    + 'background:#fff;color:#1f1f1f;border:1px solid rgba(0,0,0,.12);box-shadow:0 8px 28px rgba(0,0,0,.28);'
    + 'font:400 13px/1.45 "Segoe UI",system-ui,sans-serif;letter-spacing:normal;text-align:left;white-space:normal;pointer-events:auto;}',
  '.panel.show{display:flex;}',
  '.title{font-weight:600;font-size:14px;}',
  '.sec{display:flex;flex-direction:column;gap:4px;}',
  '.sec[hidden]{display:none;}',
  '.lbl{display:flex;align-items:baseline;justify-content:space-between;gap:8px;font-size:12px;color:#555;}',
  '.lbl-end{display:flex;align-items:baseline;gap:8px;}',
  '.count{font-variant-numeric:tabular-nums;color:#777;}',
  '.count.over{color:#b3261e;font-weight:600;}',
  'textarea{box-sizing:border-box;width:100%;min-height:60px;max-height:40vh;resize:vertical;margin:0;padding:6px 8px;border-radius:6px;'
    + 'border:1px solid #c4c4c4;background:#fff;color:inherit;font:inherit;line-height:1.45;}',
  'textarea.res{min-height:96px;}',
  '.row{display:flex;flex-wrap:wrap;align-items:center;gap:6px;}',
  '.row.end{justify-content:flex-end;}',
  'label{display:inline-flex;align-items:center;gap:4px;font-size:12px;}',
  'button{box-sizing:border-box;cursor:pointer;margin:0;padding:4px 10px;border-radius:6px;border:1px solid #c4c4c4;background:#f6f6f6;'
    + 'color:inherit;font:inherit;line-height:1.4;}',
  'button:hover{background:#ececec;}',
  'button[hidden]{display:none;}',
  'button.act[aria-pressed="true"]{background:#e8f0fe;border-color:#1a73e8;color:#0b57d0;}',
  'button:disabled,select:disabled{opacity:.5;cursor:default;}',
  'button:disabled:hover{background:#f6f6f6;}',
  'button.primary{background:#1a73e8;border-color:#1a73e8;color:#fff;}',
  'button.primary:hover{background:#1765cc;}',
  'button.link{border:0;background:transparent;padding:0 2px;color:#0b57d0;font-size:12px;}',
  'select{box-sizing:border-box;margin:0;padding:3px 6px;border-radius:6px;border:1px solid #c4c4c4;background:#fff;color:inherit;font:inherit;}',
  'textarea:focus-visible,button:focus-visible,select:focus-visible{outline:2px solid #1a73e8;outline-offset:1px;}',
  '.status{min-height:1.45em;font-size:12px;color:#555;overflow-wrap:anywhere;}',
  '.status.err{color:#b3261e;}',
  '.toast{position:fixed;top:16px;left:50%;transform:translateX(-50%);box-sizing:border-box;display:none;max-width:min(420px, calc(100vw - 16px));'
    + 'padding:6px 10px;border-radius:6px;background:rgba(150,30,30,.94);color:#fff;font:400 13px/1.4 "Segoe UI",system-ui,sans-serif;'
    + 'overflow-wrap:anywhere;box-shadow:0 2px 8px rgba(0,0,0,.3);pointer-events:none;}',
  '.toast.show{display:block;}',
  '@media (prefers-color-scheme: dark){'
    + '.panel{background:#202124;color:#e8eaed;border-color:rgba(255,255,255,.14);}'
    + '.lbl,.status{color:#bdc1c6;}.count{color:#9aa0a6;}.count.over,.status.err{color:#f28b82;}'
    + 'textarea,select{background:#2a2b2e;border-color:#5f6368;}'
    + 'button{background:#303134;border-color:#5f6368;}button:hover{background:#3c4043;}button:disabled:hover{background:#303134;}'
    + 'button.act[aria-pressed="true"]{background:#1f3a5f;border-color:#8ab4f8;color:#d2e3fc;}'
    + 'button.primary{background:#8ab4f8;border-color:#8ab4f8;color:#202124;}button.primary:hover{background:#aecbfa;}'
    + 'button.link,button.link:hover{background:transparent;color:#8ab4f8;}'
    + 'textarea:focus-visible,button:focus-visible,select:focus-visible{outline-color:#8ab4f8;}'
    + '}',
].join('\n');

function startWrite(diag, loaderHost, field) {
  const sendXhr = makeParallelXhr(GM_xmlhttpRequest);
  const getStored = GM_getValue;
  const putStored = GM_setValue;
  const toJson = JSON.stringify;
  const fromJson = JSON.parse;
  const bareObject = Object.create;
  const noProto = () => bareObject(null);
  const readStored = (k, d) => { try { return getStored(k, d); } catch (_) { return d; } };
  const writeStored = (k, v) => { try { putStored(k, v); return true; } catch (_) { return false; } };
  const parseSafe = (text) => { try { return fromJson(text); } catch (_) { return undefined; } };
  const win = window;
  const doc = document;
  const getSel = typeof win.getSelection === 'function' ? win.getSelection : null;
  let clip = null;
  let clipWrite = null;
  try {
    clip = typeof navigator !== 'undefined' && navigator.clipboard ? navigator.clipboard : null;
    clipWrite = clip && typeof clip.writeText === 'function' ? clip.writeText : null;
  } catch (_) { }
  const execCmd = typeof doc.execCommand === 'function' ? doc.execCommand : null;
  let areaDesc = null;
  try {
    areaDesc = typeof HTMLTextAreaElement === 'function' ? Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value') : null;
  } catch (_) { areaDesc = null; }
  const getArea = (ta) => String(areaDesc && typeof areaDesc.get === 'function' ? areaDesc.get.call(ta) : ta.value);
  const setArea = (ta, v) => {
    if (areaDesc && typeof areaDesc.set === 'function') areaDesc.set.call(ta, v);
    else ta.value = v;
  };
  const tools = field && typeof field.eligible === 'function' && typeof field.replaceValue === 'function' ? field : null;
  const nowMs = () => performance.now();
  const computed = (el) => {
    try { return el && typeof getComputedStyle === 'function' ? getComputedStyle(el) : null; } catch (_) { return null; }
  };
  let nativeStop = null;
  try {
    const f = typeof Event === 'function' && Event.prototype ? Event.prototype.stopImmediatePropagation : null;
    nativeStop = typeof f === 'function' ? f : null;
  } catch (_) { nativeStop = null; }
  const stopNow = (e) => {
    if (nativeStop) nativeStop.call(e);
    else if (typeof e.stopImmediatePropagation === 'function') e.stopImmediatePropagation();
  };

  let cacheView = writeCacheView(readStored(SETTINGS_CACHE_KEY, ''));
  let dead = false;
  let sitePlayerOpen = false;
  let composing = false;
  let open = false;
  let openSeq = 0;
  let genSeq = 0;
  let pressed = '';
  let openHref = '';
  let target = null;
  let latest = null;
  let settingsState = 'idle';
  let settingsReq = null;
  let genReq = null;
  let waitingSend = false;
  let generating = false;
  let action = 'polish';
  // panelModel＝面板目前套用的 models.write（面板開著時換了 AI 也會跟著換）；是 'google' 時只能用「翻譯」（plans/yakuru-google-all-tasks.md、D4：潤飾與照要點寫停用、翻譯鈕改名、語氣變灰、參考內容不送）
  let panelModel = '';
  let langTouched = false;
  let toneTouched = false;
  let pendingOpen = null;
  let toastTimer = null;
  const listeners = [];
  let host = null;
  let panelEl = null;
  let titleEl = null;
  let refLblEl = null;
  let refCountEl = null;
  let refClearBtn = null;
  let refEl = null;
  let draftLblEl = null;
  let draftCountEl = null;
  let draftEl = null;
  let actLblEl = null;
  const actBtns = noProto();
  let langLblEl = null;
  let langSel = null;
  let toneLblEl = null;
  let toneSel = null;
  let genBtn = null;
  let resSec = null;
  let resLblEl = null;
  let resEl = null;
  let statusEl = null;
  let copyBtn = null;
  let insertBtn = null;
  let regenBtn = null;
  let closeBtn = null;
  let toastEl = null;
  let statusKey = '';
  let statusErr = false;
  let hostReadds = 0;
  let anchor = null;
  let backTo = null;
  let escHeld = false;
  const home = createDialogHome({ doc, computed, host: () => host, diag, name: 'wrt', onLost: g(onHomeLost, 'wrt-home') });

  function uiLang() { return pickUiLang((latest && latest.uiLang) || cacheView.uiLang || readStored('uiLang', ''), navigatorLang()); }
  const googleMode = () => panelModel === 'google';
  const hintKey = () => (googleMode() ? 'wrtGoogleOnlyTranslate' : 'wrtHint');
  function applyModel(m) {
    panelModel = typeof m === 'string' ? m : '';
    if (googleMode()) action = 'translate';
    if (statusKey === 'wrtHint' || statusKey === 'wrtGoogleOnlyTranslate') statusKey = hintKey();
  }

  function g(fn, label) {
    return function guarded(...args) {
      if (dead) return undefined;
      try {
        return fn.apply(this, args);
      } catch (e) {
        crash(label, e);
        return undefined;
      }
    };
  }

  function crash(label, e) {
    if (dead) return;
    diag('wrt-error', { where: label || null, message: errMsg(e) });
    dead = true;
    open = false;
    openSeq++;
    genSeq++;
    abortReq(settingsReq);
    abortReq(genReq);
    settingsReq = null;
    genReq = null;
    if (pendingOpen) abortReq(pendingOpen.req);
    pendingOpen = null;
    target = null;
    if (toastTimer !== null) clearTimeout(toastTimer);
    toastTimer = null;
    for (const [tgt, type, fn, opts] of listeners.splice(0)) {
      try { tgt.removeEventListener(type, fn, opts); } catch (_) { }
    }
    try { if (host) host.remove(); } catch (_) { }
    host = null;
  }

  function listen(tgt, type, fn, opts) {
    const h = g(fn, `wrt-${type}`);
    tgt.addEventListener(type, h, opts);
    listeners.push([tgt, type, h, opts]);
  }

  function abortReq(h) {
    try { if (h && typeof h.abort === 'function') h.abort(); } catch (_) { }
  }

  function prevent(e) {
    if (e && typeof e.preventDefault === 'function') e.preventDefault();
  }

  function wrtRequest(method, path, body, timeoutMs, cb) {
    let finished = false;
    const done = g((r) => {
      if (finished) return;
      finished = true;
      cb(r);
    }, 'wrt-request');
    const origin = pairedOrigin();
    if (!isAllowedServerOrigin(origin)) {
      done({ status: 0, failure: 'network' });
      return null;
    }
    const headers = noProto();
    headers['X-Token'] = readCredential();
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const opts = noProto();
    opts.method = method;
    opts.url = origin + path;
    opts.headers = headers;
    if (body !== undefined) opts.data = toJson(body);
    opts.timeout = timeoutMs;
    opts.anonymous = true;
    opts.onload = (r) => done({ status: r && r.status, json: parseSafe(r && r.responseText) });
    opts.onerror = () => done({ status: 0, failure: 'network' });
    opts.ontimeout = () => done({ status: 0, failure: 'timeout' });
    opts.onabort = () => done({ status: 0, failure: 'abort' });
    try {
      return sendXhr(opts);
    } catch (_) {
      done({ status: 0, failure: 'network' });
      return null;
    }
  }

  function activeDeep() {
    let a = doc.activeElement || null;
    for (let depth = 0; a && depth < 32; depth++) {
      const r = a.shadowRoot;
      if (!r || !r.activeElement) break;
      a = r.activeElement;
    }
    return a;
  }

  function inAnyField(a) {
    if (!a || a.nodeType !== 1) return false;
    const tag = tagOf(a);
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
    if (a.isContentEditable === true) return true;
    const ce = attrOfEl(a, 'contenteditable');
    if (ce !== null && String(ce).toLowerCase() !== 'false') return true;
    const role = String(attrOfEl(a, 'role') || '').toLowerCase();
    return role === 'textbox' || role === 'combobox';
  }

  function captureContext() {
    const href = location.href;
    const a = activeDeep();
    let tg = null;
    if (tools && a && a.nodeType === 1 && tools.eligible(a) === true) tg = { el: a, value: String(a.value), href };
    let ref = '';
    let refTrimmed = false;
    if (!inAnyField(a) && getSel) {
      let raw = '';
      try {
        const s = getSel.call(win);
        if (s && s.isCollapsed !== true) raw = String(s.toString());
      } catch (_) { raw = ''; }
      const r = trimWriteReference(normalizeSelectionText(raw), WRITE_REFERENCE_MAX_CHARS);
      ref = r.text;
      refTrimmed = r.trimmed;
    }
    return { href, target: tg, ref, refTrimmed };
  }

  function mk(tag, cls, parent) {
    const n = doc.createElement(tag);
    if (cls) n.className = cls;
    if (parent) parent.appendChild(n);
    return n;
  }

  function mkBtn(cls, parent, onClick) {
    const b = mk('button', cls, parent);
    b.setAttribute('type', 'button');
    b.addEventListener('click', g(onClick, 'wrt-click'));
    return b;
  }

  function ensureHost() {
    if (host) {
      if (host.isConnected === false && doc.documentElement) {
        if (home.evicted()) return true;
        if (hostReadds >= WRT_HOST_READD_MAX) return false;
        hostReadds++;
        doc.documentElement.appendChild(host);
        diag('wrt-host', { action: 'readd', count: hostReadds });
      }
      return true;
    }
    if (!doc.documentElement) return false;
    const h = doc.createElement('div');
    h.id = WRITE_HOST_ID;
    setImportant(h, { all: 'initial' });
    setImportant(h, {
      position: 'fixed', top: '0', left: '0', width: '0', height: '0', margin: '0', padding: '0', border: '0',
      display: 'block', overflow: 'visible', 'z-index': '2147483647',
    });
    const root = h.attachShadow({ mode: 'closed' });
    const style = doc.createElement('style');
    style.textContent = WRT_CSS;
    root.appendChild(style);
    const panel = mk('div', 'panel', root);
    panel.setAttribute('role', 'dialog');
    titleEl = mk('div', 'title', panel);
    const refSec = mk('div', 'sec', panel);
    const refLbl = mk('div', 'lbl', refSec);
    refLblEl = mk('span', '', refLbl);
    const refEnd = mk('span', 'lbl-end', refLbl);
    refCountEl = mk('span', 'count', refEnd);
    refClearBtn = mkBtn('link', refEnd, onRefClear);
    refEl = mk('textarea', 'ref', refSec);
    refEl.setAttribute('rows', '3');
    refEl.setAttribute('spellcheck', 'false');
    const draftSec = mk('div', 'sec', panel);
    const draftLbl = mk('div', 'lbl', draftSec);
    draftLblEl = mk('span', '', draftLbl);
    draftCountEl = mk('span', 'count', draftLbl);
    draftEl = mk('textarea', 'draft', draftSec);
    draftEl.setAttribute('rows', '4');
    const actSec = mk('div', 'sec', panel);
    actLblEl = mk('div', 'lbl', actSec);
    const actRow = mk('div', 'row', actSec);
    actRow.setAttribute('role', 'group');
    for (const a of WRITE_ACTIONS) {
      const b = mkBtn('act', actRow, (e) => onActionClick(e, a));
      b.setAttribute('aria-pressed', 'false');
      actBtns[a] = b;
    }
    const optRow = mk('div', 'row', panel);
    const langLbl = mk('label', '', optRow);
    langLblEl = mk('span', '', langLbl);
    langSel = mk('select', '', langLbl);
    for (const v of WRITE_TARGET_LANGS) { const o = mk('option', '', langSel); o.value = v; }
    langSel.addEventListener('change', g(() => { langTouched = true; }, 'wrt-change'));
    const toneLbl = mk('label', '', optRow);
    toneLblEl = mk('span', '', toneLbl);
    toneSel = mk('select', '', toneLbl);
    for (const v of WRITE_TONES) { const o = mk('option', '', toneSel); o.value = v; }
    toneSel.addEventListener('change', g(() => { toneTouched = true; }, 'wrt-change'));
    genBtn = mkBtn('primary', optRow, onGenerateClick);
    resSec = mk('div', 'sec', panel);
    resSec.hidden = true;
    resLblEl = mk('div', 'lbl', resSec);
    resEl = mk('textarea', 'res', resSec);
    resEl.setAttribute('rows', '6');
    statusEl = mk('div', 'status', panel);
    statusEl.setAttribute('role', 'status');
    statusEl.setAttribute('aria-live', 'polite');
    const btnRow = mk('div', 'row end', panel);
    copyBtn = mkBtn('', btnRow, onCopyClick);
    insertBtn = mkBtn('', btnRow, onInsertClick);
    regenBtn = mkBtn('', btnRow, onRegenerateClick);
    closeBtn = mkBtn('', btnRow, onCloseClick);
    toastEl = mk('div', 'toast', root);
    toastEl.setAttribute('role', 'status');
    for (const type of SEL_HOST_STOP_EVENTS) listen(h, type, home.keepClickInside);
    host = h;
    panelEl = panel;
    doc.documentElement.appendChild(h);
    diag('wrt-host', { action: 'mount' });
    return true;
  }

  function applyTexts() {
    if (!panelEl) return;
    const lang = uiLang();
    const font = fontFamilyFor(langTagFor(lang));
    panelEl.style.setProperty('font-family', font);
    toastEl.style.setProperty('font-family', font);
    titleEl.textContent = t('wrtTitle', lang);
    panelEl.setAttribute('aria-label', t('wrtTitle', lang));
    refLblEl.textContent = t('wrtRefLabel', lang);
    refEl.setAttribute('placeholder', t('wrtRefPlaceholder', lang));
    refEl.setAttribute('aria-label', t('wrtRefLabel', lang));
    refClearBtn.textContent = t('wrtRefClear', lang);
    draftLblEl.textContent = t('wrtDraftLabel', lang);
    draftEl.setAttribute('placeholder', t('wrtDraftPlaceholder', lang));
    draftEl.setAttribute('aria-label', t('wrtDraftLabel', lang));
    actLblEl.textContent = t('wrtActionLabel', lang);
    for (const a of WRITE_ACTIONS) actBtns[a].textContent = t(a === 'translate' && googleMode() ? 'wrtActTranslateGoogle' : WRT_ACTION_KEYS[a], lang);
    langLblEl.textContent = t('wrtLangLabel', lang);
    for (const o of Array.prototype.slice.call(langSel.children)) o.textContent = t(WRT_LANG_KEYS[o.value], lang);
    toneLblEl.textContent = t('wrtToneLabel', lang);
    for (const o of Array.prototype.slice.call(toneSel.children)) o.textContent = t(WRT_TONE_KEYS[o.value], lang);
    resLblEl.textContent = t('wrtResultLabel', lang);
    resEl.setAttribute('aria-label', t('wrtResultLabel', lang));
    copyBtn.textContent = t('wrtCopy', lang);
    insertBtn.textContent = t('wrtInsert', lang);
    regenBtn.textContent = t('wrtRegenerate', lang);
    closeBtn.textContent = t('wrtClose', lang);
    renderButtons();
    if (statusKey) setStatus(statusKey, statusErr);
  }

  function renderButtons() {
    if (!panelEl) return;
    const lang = uiLang();
    for (const a of WRITE_ACTIONS) {
      actBtns[a].setAttribute('aria-pressed', a === action ? 'true' : 'false');
      actBtns[a].disabled = googleMode() && a !== 'translate';
    }
    toneSel.disabled = googleMode();
    const busy = generating || waitingSend;
    genBtn.textContent = t(busy ? 'wrtCancel' : 'wrtGenerate', lang);
    const has = !resSec.hidden;
    copyBtn.hidden = !has;
    insertBtn.hidden = !has || !tools || !target;
    regenBtn.hidden = !has || busy;
  }

  function renderCounts() {
    if (!panelEl) return;
    const r = getArea(refEl).length;
    const d = getArea(draftEl).length;
    refCountEl.textContent = `${r}/${WRITE_REFERENCE_MAX_CHARS}`;
    refCountEl.className = r > WRITE_REFERENCE_MAX_CHARS ? 'count over' : 'count';
    draftCountEl.textContent = `${d}/${WRITE_MAX_CHARS}`;
    draftCountEl.className = d > WRITE_MAX_CHARS ? 'count over' : 'count';
  }

  function setStatus(key, isErr) {
    statusKey = key || '';
    statusErr = !!isErr;
    if (!statusEl) return;
    statusEl.textContent = key ? t(key, uiLang()) : '';
    statusEl.className = isErr ? 'status err' : 'status';
  }

  function clearToastTimer() {
    if (toastTimer !== null) clearTimeout(toastTimer);
    toastTimer = null;
  }

  function hideToast() {
    clearToastTimer();
    if (toastEl) toastEl.className = 'toast';
    home.back();
  }

  function onHomeLost(hadFocus) {
    const a = doc.activeElement;
    if (!open || !hadFocus || (a && a !== doc.body)) return;
    try { draftEl.focus({ preventScroll: true }); } catch (_) { }
  }

  function showToast(key, from) {
    if (!ensureHost()) return;
    home.homeFor(from);
    clearToastTimer();
    toastEl.textContent = t(key, uiLang());
    toastEl.style.setProperty('font-family', fontFamilyFor(langTagFor(uiLang())));
    toastEl.className = 'toast show';
    toastTimer = setTimeout(g(() => {
      toastTimer = null;
      if (toastEl) toastEl.className = 'toast';
      if (!open) home.back();
    }, 'wrt-toast'), WRT_TOAST_MS);
  }

  function openPanel(ctx, shortcut, v, fresh) {
    if (!ensureHost()) return;
    hideToast();
    const from = ctx.target ? ctx.target.el : activeDeep();
    backTo = ctx.target || (inAnyField(from) && home.boxOf(from)) ? from : null;
    anchor = home.anchorOf(from);
    home.homeFor(anchor);
    open = true;
    const my = ++openSeq;
    genSeq++;
    pressed = shortcut;
    openHref = ctx.href;
    target = ctx.target;
    latest = fresh ? v : null;
    settingsState = fresh ? 'ok' : 'pending';
    waitingSend = false;
    generating = false;
    langTouched = false;
    toneTouched = false;
    action = ctx.ref ? 'compose' : 'polish';
    statusKey = '';
    applyModel(v.model);
    setArea(refEl, ctx.ref);
    setArea(draftEl, target ? target.value : '');
    setArea(resEl, '');
    resSec.hidden = true;
    langSel.value = v.targetLang;
    toneSel.value = v.tone;
    statusKey = ctx.refTrimmed ? 'wrtRefTrimmed' : hintKey();
    statusErr = false;
    applyTexts();
    renderCounts();
    panelEl.className = 'panel show';
    try { draftEl.focus({ preventScroll: true }); } catch (_) { }
    diag('wrt-open', {
      fresh: !!fresh, target: !!target, insert: !!tools, draftChars: target ? target.value.length : 0,
      refChars: ctx.ref.length, refTrimmed: ctx.refTrimmed,
    });
    callHost(loaderHost, 'notifyPlayerOpen');
    if (!fresh) requestSettings(my);
  }

  function closePanel(why, restore) {
    if (!open) return;
    const hadFocus = home.focused();
    open = false;
    openSeq++;
    genSeq++;
    waitingSend = false;
    generating = false;
    const a = settingsReq;
    const b = genReq;
    settingsReq = null;
    genReq = null;
    abortReq(a);
    abortReq(b);
    latest = null;
    settingsState = 'idle';
    const el = backTo;
    backTo = null;
    target = null;
    if (panelEl) {
      panelEl.className = 'panel';
      setArea(refEl, '');
      setArea(draftEl, '');
      setArea(resEl, '');
      resSec.hidden = true;
    }
    setStatus('', false);
    const refocus = !!(restore && hadFocus && el && el.isConnected !== false);
    diag('wrt-close', { why, refocus });
    if (refocus) {
      try { el.focus({ preventScroll: true }); } catch (_) { }
    }
    anchor = null;
    home.back();
  }

  function navCheck() {
    if (open && location.href !== openHref) {
      closePanel('nav', false);
      return true;
    }
    return false;
  }

  function requestSettings(my) {
    settingsState = 'pending';
    if (!pairedOrigin() || readCredential() === '') {
      diag('wrt-settings', { ok: false, status: 0, issue: 'notPaired' });
      settingsFailed('notPaired');
      return;
    }
    settingsReq = wrtRequest('GET', '/api/settings', undefined, REQUEST_TIMEOUT_MS, (r) => {
      if (!open || my !== openSeq) return;
      settingsReq = null;
      const out = settingsOutcome({ hasCredential: true, status: r.status, failure: r.failure, json: r.json });
      if (!out.ok) {
        diag('wrt-settings', { ok: false, status: Number(r.status) || 0, failure: r.failure || null, issue: out.issue });
        settingsFailed(out.issue);
        return;
      }
      const settings = r.json.settings;
      const v = writeSettingsView(settings);
      cacheView = v;
      writeStored(SETTINGS_CACHE_KEY, toJson(settingsCacheFrom(settings)));
      const uiNow = uiLangToStore(settings, readStored('uiLang', ''));
      if (uiNow) writeStored('uiLang', uiNow);
      const why = !v.known ? 'no-write' : writeSiteReason(location.hostname, v);
      diag('wrt-settings', { ok: true, status: r.status, pass: !why, reason: why || null });
      if (why) {
        const from = anchor;
        closePanel('settings', true);
        showToast(v.known ? 'wrtTurnedOff' : 'serverOutdated', from);
        return;
      }
      latest = v;
      settingsState = 'ok';
      applyModel(v.model);
      if (!langTouched) langSel.value = v.targetLang;
      if (!toneTouched) toneSel.value = v.tone;
      applyTexts();
      if (waitingSend) send();
    });
  }

  function settingsFailed(issue) {
    settingsState = 'failed';
    waitingSend = false;
    renderButtons();
    setStatus(issue, true);
  }

  const ENGINE_ERROR_KEYS = [...AI_STOP_REASONS, 'aiFailed', 'claudeNotLoggedIn', 'claudeMissing', 'isolationFailed', 'googleUnavailable', 'googleRateLimited', 'wrtGoogleOnlyTranslate'];
  // 面板開著時設定頁換了 AI（plans/yakuru-settings-live-apply.md）：只換模式與說明，草稿、參考內容、結果不動；產生中、還在讀第一次設定時先等
  const reloadSettings = createSettingsReload({
    target: () => (!open ? undefined : generating || waitingSend || settingsState === 'pending' ? null : openSeq),
    get: (cb) => wrtRequest('GET', '/api/settings', undefined, REQUEST_TIMEOUT_MS, cb),
    use: (settings) => {
      const v = writeSettingsView(settings);
      if (v.model === panelModel) return;
      const was = googleMode();
      const engineError = ENGINE_ERROR_KEYS.indexOf(statusKey) !== -1;
      if (latest) latest = { ...latest, timeoutMs: v.timeoutMs };
      applyModel(v.model);
      if (engineError || (was !== googleMode() && !statusErr)) {
        statusKey = hintKey();
        statusErr = false;
      }
      diag('wrt-settings', { saved: true, google: googleMode() });
      applyTexts();
    },
  });

  function inputProblem(draft, ref) {
    if (!draft.trim()) return 'wrtEmpty';
    if (draft.length > WRITE_MAX_CHARS) return 'wrtDraftTooLong';
    if (ref.length > WRITE_REFERENCE_MAX_CHARS) return 'wrtRefTooLong';
    return '';
  }

  function generate() {
    if (!open || navCheck()) return;
    const bad = inputProblem(getArea(draftEl), getArea(refEl));
    if (bad) { setStatus(bad, true); return; }
    if (settingsState === 'ok') { send(); return; }
    waitingSend = true;
    renderButtons();
    setStatus('wrtChecking', false);
    diag('wrt-wait', { state: settingsState });
    if (settingsState !== 'pending') requestSettings(openSeq);
  }

  function send() {
    if (!open || navCheck()) return;
    waitingSend = false;
    const draft = getArea(draftEl);
    const ref = getArea(refEl);
    const bad = inputProblem(draft, ref);
    if (bad) {
      renderButtons();
      setStatus(bad, true);
      return;
    }
    const v = latest;
    const lang = WRITE_TARGET_LANGS.indexOf(langSel.value) !== -1 ? langSel.value : v.targetLang;
    const tone = WRITE_TONES.indexOf(toneSel.value) !== -1 ? toneSel.value : v.tone;
    const withRef = ref.trim() !== '' && !googleMode();
    const body = noProto();
    body.action = action;
    body.text = draft;
    if (withRef) body.reference = ref;
    body.targetLang = lang;
    body.tone = tone;
    const my = ++genSeq;
    const om = openSeq;
    const t0 = nowMs();
    generating = true;
    renderButtons();
    setStatus('wrtLoading', false);
    diag('wrt-send', { action, chars: draft.length, refChars: withRef ? ref.length : 0, lang, tone, timeoutMs: v.timeoutMs });
    genReq = wrtRequest('POST', WRITE_PATH, body, v.timeoutMs, (r) => {
      if (!open || om !== openSeq || my !== genSeq) return;
      genReq = null;
      generating = false;
      const ms = Math.round(nowMs() - t0);
      const out = writeOutcome(r);
      if (navCheck()) return;
      reloadSettings(false);
      if (!out.ok) {
        renderButtons();
        if (out.key === null) return;
        diag('wrt-result', { ok: false, status: out.status, code: out.code || null, ms, issue: out.key });
        setStatus(out.key, true);
        return;
      }
      diag('wrt-result', { ok: true, status: 200, ms, chars: out.result.text.length });
      setArea(resEl, out.result.text);
      resSec.hidden = false;
      renderButtons();
      setStatus('wrtDone', false);
    });
  }

  function cancelGenerate() {
    const why = waitingSend ? 'waiting' : 'generating';
    waitingSend = false;
    generating = false;
    genSeq++;
    const h = genReq;
    genReq = null;
    abortReq(h);
    renderButtons();
    setStatus('wrtCancelled', false);
    diag('wrt-cancel', { why });
    reloadSettings(false);
  }

  function toggleGenerate() {
    if (generating || waitingSend) cancelGenerate();
    else generate();
  }

  function fallbackCopy() {
    if (!execCmd || !resEl) return false;
    try {
      resEl.focus({ preventScroll: true });
      resEl.select();
      return execCmd.call(doc, 'copy') === true;
    } catch (_) {
      return false;
    }
  }

  function copyResult(str) {
    const om = openSeq;
    const gm = genSeq;
    const same = () => open && om === openSeq && gm === genSeq;
    const done = (ok, via) => {
      if (!same()) return;
      setStatus(ok ? 'wrtCopied' : 'wrtCopyFailed', !ok);
      diag('wrt-copy', { ok, via });
    };
    if (clipWrite) {
      let pr = null;
      try { pr = clipWrite.call(clip, str); } catch (_) { pr = null; }
      if (pr && typeof pr.then === 'function') {
        pr.then(g(() => done(true, 'clipboard'), 'wrt-copy'), g(() => {
          if (same()) done(fallbackCopy(), 'execCommand');
        }, 'wrt-copy'));
        return;
      }
    }
    done(fallbackCopy(), 'execCommand');
  }

  function insertResult() {
    if (!open || !tools || !target || navCheck()) return;
    const tg = target;
    const str = getArea(resEl);
    if (!str.trim()) { setStatus('wrtResultEmpty', true); return; }
    if (tg.el.isConnected === false && typeof tools.resolveField === 'function') {
      const next = tools.resolveField(tg.el, tg.value);
      if (next) tg.el = next;
    }
    if (tagOf(tg.el) === 'INPUT' && /[\r\n]/.test(str)) {
      diag('wrt-insert', { ok: false, reason: 'multiline', stage: 'check' });
      setStatus('wrtInsertMultiline', true);
      return;
    }
    if (!(tg.el.isConnected !== false && location.href === tg.href && tools.eligible(tg.el) === true && String(tg.el.value) === tg.value)) {
      diag('wrt-insert', { ok: false, reason: 'changed', stage: 'check' });
      setStatus('wrtInsertChanged', true);
      return;
    }
    try { tg.el.focus({ preventScroll: true }); } catch (_) { }
    const r = tools.replaceValue(tg.el, str, tg.value);
    if (r && r.ok === true) {
      diag('wrt-insert', { ok: true, via: r.via || null });
      closePanel('insert', false);
      return;
    }
    const reason = r && r.reason === 'maxlength' ? 'maxlength' : 'changed';
    diag('wrt-insert', { ok: false, reason, stage: 'write' });
    setStatus(reason === 'maxlength' ? 'wrtInsertTooLong' : 'wrtInsertChanged', true);
    try { insertBtn.focus({ preventScroll: true }); } catch (_) { }
  }

  function trusted(e) { return !!e && e.isTrusted === true && open; }

  function onRefClear(e) {
    if (!trusted(e)) return;
    setArea(refEl, '');
    renderCounts();
    try { refEl.focus({ preventScroll: true }); } catch (_) { }
  }

  function onActionClick(e, a) {
    if (!trusted(e) || WRITE_ACTIONS.indexOf(a) === -1) return;
    if (googleMode() && a !== 'translate') return;
    action = a;
    renderButtons();
  }

  function onGenerateClick(e) {
    if (!trusted(e)) return;
    toggleGenerate();
  }

  function onRegenerateClick(e) {
    if (!trusted(e) || generating || waitingSend) return;
    generate();
  }

  function onCopyClick(e) {
    if (!trusted(e) || navCheck()) return;
    const str = getArea(resEl);
    if (!str.trim()) { setStatus('wrtResultEmpty', true); return; }
    copyResult(str);
  }

  function onInsertClick(e) {
    if (!trusted(e)) return;
    insertResult();
  }

  function onCloseClick(e) {
    if (!trusted(e)) return;
    closePanel('button', true);
  }

  function fromHost(e) {
    if (!host || !e) return false;
    if (e.target === host) return true;
    try {
      if (typeof e.composedPath === 'function') {
        const p = e.composedPath();
        return !!(p && p.length && p[0] === host);
      }
    } catch (_) { }
    return false;
  }

  function onPanelKey(e) {
    if (e.type === 'keydown' && e.isTrusted === true && !(e.isComposing === true || composing)) {
      const k = String(e.key || '');
      const enter = k === 'Enter' || e.code === 'Enter' || e.code === 'NumpadEnter';
      if (k === 'Escape' || k === 'Esc') {
        prevent(e);
        closePanel('esc', true);
      } else if (enter && (e.ctrlKey === true || e.metaKey === true) && e.altKey !== true && e.shiftKey !== true) {
        prevent(e);
        if (e.repeat !== true) toggleGenerate();
      } else if (matchWriteShortcut(e, pressed)) {
        prevent(e);
        if (e.repeat !== true) closePanel('key', true);
      }
    }
    stopNow(e);
  }

  function onHomeEsc(e) {
    const k = String(e.key || '');
    if ((k !== 'Escape' && k !== 'Esc') || e.isTrusted !== true || e.isComposing === true || composing) return false;
    if (e.type === 'keydown') {
      if (open && home.inside()) {
        escHeld = true;
        closePanel('esc', true);
      } else if (e.repeat !== true) escHeld = false;
    }
    if (!escHeld) return false;
    if (e.type === 'keyup') escHeld = false;
    prevent(e);
    stopNow(e);
    return true;
  }

  function onKeyDown(e) {
    if (!e || onHomeEsc(e)) return;
    if (open && fromHost(e)) { onPanelKey(e); return; }
    if (open) navCheck();
    if (e.isTrusted !== true || e.repeat === true) return;
    if (e.isComposing === true || composing) return;
    for (const s of WRITE_SHORTCUTS) {
      if (matchWriteShortcut(e, s)) { onTrigger(e); return; }
    }
  }

  function onKeyOther(e) {
    if (e && !onHomeEsc(e) && open && fromHost(e)) onPanelKey(e);
  }

  function onShield(e) {
    if (!e || !open || !fromHost(e)) return;
    if (e.type === 'input') renderCounts();
    stopNow(e);
  }

  function onTrigger(e) {
    if (sitePlayerOpen) { diag('wrt-skip', { reason: 'player' }); return; }
    if (doc.fullscreenElement) { diag('wrt-skip', { reason: 'fullscreen' }); return; }
    cacheView = writeCacheView(readStored(SETTINGS_CACHE_KEY, ''));
    const v = cacheView;
    if (!matchWriteShortcut(e, v.shortcut)) return;
    if (v.known) {
      const why = writeSiteReason(location.hostname, v);
      if (why) { diag('wrt-skip', { reason: why }); return; }
    }
    const ctx = captureContext();
    if (open) closePanel('reopen', false);
    if (pendingOpen) {
      abortReq(pendingOpen.req);
      pendingOpen = null;
    }
    diag('wrt-trigger', { known: v.known });
    if (v.known) {
      prevent(e);
      stopNow(e);
      openPanel(ctx, v.shortcut, v, false);
      return;
    }
    askThenOpen(ctx, v.shortcut);
  }

  function askThenOpen(ctx, shortcut) {
    if (!pairedOrigin() || readCredential() === '') {
      diag('wrt-settings', { ok: false, status: 0, issue: 'notPaired', known: false });
      return;
    }
    const p = { req: null };
    pendingOpen = p;
    p.req = wrtRequest('GET', '/api/settings', undefined, REQUEST_TIMEOUT_MS, (r) => {
      if (pendingOpen !== p) return;
      pendingOpen = null;
      const out = settingsOutcome({ hasCredential: true, status: r.status, failure: r.failure, json: r.json });
      if (!out.ok) {
        diag('wrt-settings', { ok: false, status: Number(r.status) || 0, failure: r.failure || null, issue: out.issue, known: false });
        return;
      }
      const settings = r.json.settings;
      const v = writeSettingsView(settings);
      cacheView = v;
      writeStored(SETTINGS_CACHE_KEY, toJson(settingsCacheFrom(settings)));
      const uiNow = uiLangToStore(settings, readStored('uiLang', ''));
      if (uiNow) writeStored('uiLang', uiNow);
      const why = !v.known ? 'no-write' : (writeSiteReason(location.hostname, v) || (v.shortcut !== shortcut ? 'trigger-off' : ''));
      diag('wrt-settings', { ok: true, status: r.status, pass: !why, reason: why || null, known: false });
      if (why) return;
      if (open || sitePlayerOpen || doc.fullscreenElement || location.href !== ctx.href) return;
      openPanel(ctx, v.shortcut, v, true);
    });
  }

  function onCompositionStart() { composing = true; }
  function onCompositionEnd() { composing = false; }

  function onNavEvent() { navCheck(); }

  function onFullscreen() {
    if (!doc.fullscreenElement) return;
    if (pendingOpen) {
      abortReq(pendingOpen.req);
      pendingOpen = null;
    }
    closePanel('fullscreen', false);
  }

  function setSitePlayerOpen(isOpen) {
    sitePlayerOpen = isOpen === true;
    if (!sitePlayerOpen) return;
    if (pendingOpen) {
      abortReq(pendingOpen.req);
      pendingOpen = null;
    }
    closePanel('player', false);
  }

  // ---- 啟動（閒置）：只讀快照、聽事件 ----
  diag('wrt-init', { known: cacheView.known, reason: cacheView.known ? writeSiteReason(location.hostname, cacheView) : null, insert: !!tools });
  listen(win, 'keydown', onKeyDown, true);
  listen(win, 'keyup', onKeyOther, true);
  listen(win, 'keypress', onKeyOther, true);
  listen(win, 'compositionstart', onCompositionStart, true);
  listen(win, 'compositionend', onCompositionEnd, true);
  for (const t of WRT_SHIELD_EVENTS) listen(win, t, onShield, true);
  listen(win, 'popstate', onNavEvent);
  listen(win, 'hashchange', onNavEvent);
  listen(doc, 'fullscreenchange', onFullscreen);
  watchSettings(g(reloadSettings, 'wrt-saved'));

  return {
    isDead: () => dead,
    isOpen: () => open,
    setSitePlayerOpen: g(setSitePlayerOpen, 'wrt-site-player'),
  };
}

// 網頁文字翻譯（懸浮球＋Alt+A；plans/imt-lite-m3-webpage.md 設計第 4–8、10 節）
// 網頁和腳本在同一個環境（docs/knowledge/pitfalls/tampermonkey-sandbox-not-isolated.md）：只認 isTrusted、選項用無原型物件。

const WEB_STYLE_ID = 'yakuru-web-style';
const BALL_ID = 'yakuru-ball';
const BALL_SIZE_PX = 40;
const BALL_READD_MAX = 3;
const BALL_KEY_TOP = 'ball.topPercent';
const WEB_KEY_ACTIVE = 'web.activeSites';
const WEB_QUEUE_DEBOUNCE_MS = 80;
// 頁面標題變了，仍留在頁面上的短段落改用新標題重送（plans/imt-lite-web-page-title-context.md 步驟 2.4）
const WEB_TITLE_SETTLE_MS = 1500;
const WEB_TITLE_RESEND_MAX_ROUNDS = 3;
const WEB_MUTATION_DEBOUNCE_MS = 250;
const WEB_IO_MARGIN = '400px 0px 800px 0px';
const WEB_SAMPLE_PARAS = 10;
const WEB_MAX_INFLIGHT = 4;
const WEB_RETRY_MAX = 1;
const WEB_REVEAL_MAX = 1500;
const WEB_REVEAL_ATTRS = ['class', 'style', 'open', 'hidden', 'aria-hidden', 'aria-expanded'];
const WEB_WATCH_ATTRS = [...WEB_REVEAL_ATTRS, 'placeholder', 'slot', 'name'];
const WEB_ROOT_LISTEN_MIN = 200;
const WEB_LATE_HOST_MAX = 300;
// 沒有網址的同源內嵌框架（about:blank／srcdoc；plans/imt-lite-web-blank-frames.md）：框架文件當成主頁面的另一個根來掃
const WEB_BLANK_FRAME_MAX = 8;
const WEB_FRAME_CAND_MAX = WEB_BLANK_FRAME_MAX * 2;
const WEB_FRAME_SWEEP_MAX = 64;
const WEB_FRAME_SWEEP_GAP_MS = 1000;
const WEB_FIGHT_MAX = 3;
const WEB_FIGHT_WINDOW_MS = 10000;
// 行內重排（plans/imt-lite-web-inline-reorder.md）：搬動會有副作用的元素——單位本身或裡面有這些就不用新格式
const WEB_INLINE_NO_MOVE = new Set(['IFRAME', 'VIDEO', 'AUDIO', 'OBJECT', 'EMBED', 'CANVAS', 'INPUT', 'SELECT', 'TEXTAREA', 'BUTTON']);
const WEB_INLINE_BOX_DEPTH = 3;
const WEB_INLINE_SCAN_MAX = 300;
// 行內單位裡又夾格式時（plans/yakuru-inline-nested-unit.md）：單位裡有這些就不合併——畫面上看得到、但不在收集到的文字節點裡
const WEB_NEST_VISUAL = new Set(['BR', 'RUBY', 'RT', 'RP', 'IMG', 'SVG', 'PICTURE', 'MATH']);
const WEB_FLAT_NO_WRAP = new Set(['A', 'BUTTON', 'SUMMARY', 'LABEL', 'SLOT', 'SUP', 'SUB']);
const WEB_FLAT_OPEN = '[\\p{Ps}\\p{Pi}"\'＂＇]';
const WEB_FLAT_CLOSE = '[\\p{Pe}\\p{Pf}"\'＂＇]';
const WEB_QUOTE_ONLY_RE = /^[\s"'＂＇“”‘’「」『』]+$/;
const WEB_QUOTE_OPENER = { '”': '“', '’': '‘', '」': '「', '』': '『' };
const WEB_FLAT_ROUND = '(?![()（）［］\\[\\]])';

const WEB_SKIP_MEDIA = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'SVG', 'MATH', 'CANVAS', 'IFRAME', 'OBJECT', 'EMBED', 'AUDIO', 'VIDEO']);
const WEB_NO_RENDER = new Set(['STYLE', 'SCRIPT', 'LINK', 'META', 'TEMPLATE', 'NOSCRIPT']);
const WEB_SKIP_CODE =new Set(['PRE', 'KBD', 'SAMP', 'VAR']);
// 其中出現在句子裡（行內）時當程式碼收進段落的：按鍵、範例輸出、變數（plans/imt-lite-web-inline-literal.md）
const WEB_INLINE_LITERAL = new Set(['KBD', 'SAMP', 'VAR']);
// 程式文件的方法簽名容器（plans/imt-lite-code-signature.md）：文件產生器標在簽名上的 class（完整 token 比對）
const WEB_SIG_CLASSES = new Set([
  'sig-object', 'sig-name', 'sig-prename', 'sig-param', 'sig-paren', 'sig-return', 'descname', 'descclassname',
  'member-signature', 'type-signature',
  'code-header',
]);

function webSigCode(tag, cls) {
  if (typeof cls !== 'string' || cls === '') return false;
  const list = cls.split(/\s+/);
  for (let i = 0; i < list.length; i++) if (WEB_SIG_CLASSES.has(list[i])) return true;
  return false;
}
const WEB_SKIP_FORM = new Set(['INPUT', 'TEXTAREA', 'SELECT', 'OPTION']);
const WEB_FORM_TEXT = new Set(['SELECT', 'OPTION']);
const WEB_FIELD_TAGS = new Set(['INPUT', 'TEXTAREA']);
const WEB_BLOCK_TAGS = new Set(['P', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'LI', 'BLOCKQUOTE', 'DD', 'DT', 'FIGCAPTION', 'CAPTION',
  'TD', 'TH', 'SUMMARY', 'DIV', 'SECTION', 'ARTICLE']);
const WEB_LIST_TAGS = new Set(['UL', 'OL', 'DL', 'TABLE']);
const WEB_INSIDE_TAGS = new Set(['LI', 'TD', 'TH', 'SUMMARY', 'FIGCAPTION', 'CAPTION', 'DT', 'DD', 'BUTTON']);
const WEB_BACKDROP_MEDIA = new Set(['IMG', 'VIDEO']);
const WEB_BACKDROP_LEVELS = 6;
const WEB_TR_COPY_STYLES = [['color', 'color'], ['fontSize', 'font-size'], ['fontWeight', 'font-weight'],
  ['lineHeight', 'line-height'], ['textAlign', 'text-align']];
const WEB_SECTIONING = new Set(['ARTICLE', 'ASIDE', 'MAIN', 'NAV', 'SECTION']);

const WEB_PAGE_CSS = [
  '.yakuru-tr{display:block !important;margin-top:0.35em !important;opacity:0.92;line-height:inherit;}',
].join('\n');

const BALL_CSS = [
  '.ball{box-sizing:border-box;position:relative;width:40px;height:40px;border-radius:50%;background:#7c3aed;color:#fff;'
    + 'display:flex;align-items:center;justify-content:center;cursor:pointer;user-select:none;-webkit-user-select:none;touch-action:none;'
    + 'box-shadow:0 2px 8px rgba(0,0,0,.3);font:600 16px/1 "Segoe UI",system-ui,sans-serif;transition:opacity .2s;}',
  '.ball:hover{opacity:1 !important;}',
  '.ball.on,.ball.paused{background:#5b21b6;}',
  '.ring{position:absolute;inset:-4px;border-radius:50%;border:3px solid transparent;border-top-color:#7c3aed;display:none;animation:imt-spin 1s linear infinite;pointer-events:none;}',
  '.ball.busy .ring{display:block;}',
  '@keyframes imt-spin{to{transform:rotate(360deg);}}',
  '.bubble{position:absolute;top:50%;right:48px;transform:translateY(-50%);width:max-content;max-width:260px;background:rgba(20,20,20,.9);'
    + 'color:#fff;font-size:13px;line-height:1.4;font-weight:400;padding:6px 10px;border-radius:6px;display:none;white-space:normal;pointer-events:none;}',
  '.left .bubble{right:auto;left:48px;}',
  '.bubble.show{display:block;}',
  '.panel{all:initial;position:fixed;box-sizing:border-box;display:block;overflow:auto;padding:12px;border-radius:8px;background:#fff;color:#1f1f1f;'
    + 'border:1px solid #0002;box-shadow:0 4px 16px #0003;font-size:13px;line-height:1.4;color-scheme:light dark;user-select:none;}',
  '.panel [hidden]{display:none !important;}',
  '.lbl{margin:10px 0 4px;font-size:12px;opacity:.75;}',
  '.lbl:first-child{margin-top:0;}',
  '.panel button{all:unset;cursor:pointer;text-align:center;padding:5px 8px;}',
  '.panel select,.panel button{box-sizing:border-box;font:inherit;color:inherit;border:1px solid #8888;border-radius:4px;}',
  '.panel select{width:100%;padding:4px;background:none;}',
  '.panel button:disabled{opacity:.5;cursor:default;}',
  '.seg,.act,.row{display:flex;gap:6px;}',
  '.seg button,.act button{flex:1;}',
  '.panel [aria-pressed="true"],.panel .main,.panel .sw[aria-checked="true"]{background:#7c3aed;border-color:#7c3aed;color:#fff;}',
  '.act,.row{margin-top:12px;}',
  '.panel .main{font-weight:600;}',
  '.row{align-items:center;justify-content:space-between;}',
  '.panel .sw{flex:none;position:relative;width:34px;height:20px;padding:0;border:0;border-radius:10px;background:#bbb;}',
  '.sw::after{content:"";position:absolute;top:3px;left:3px;width:14px;height:14px;border-radius:50%;background:#fff;}',
  '.sw[aria-checked="true"]::after{left:17px;}',
  '.note,.mnote,.msg{margin-top:6px;font-size:12px;}',
  '.note,.mnote{opacity:.75;}',
  '.msg{color:#d33;}',
  '.panel .open{display:block;margin-top:10px;padding:0;border:0;color:#1a73e8;text-align:left;}',
  '@media (prefers-color-scheme: dark){.panel{background:#2b2b2b;color:#eee;}.panel .open{color:#8ab4f8;}}',
].join('\n');

function tagOf(el) {
  return el && typeof el.tagName === 'string' ? el.tagName.toUpperCase() : '';
}

function attrOfEl(el, name) {
  try { return el.getAttribute(name); } catch (_) { return null; }
}

function isChatList(n) {
  return !!n && n.nodeType === 1 && n.id === 'items' && !!n.classList && n.classList.contains('yt-live-chat-item-list-renderer');
}

function startWebpage(diag, loaderHost, live) {
  let imageOf = null;
  let onPing = null;
  const sendXhr = makeParallelXhr(GM_xmlhttpRequest);
  const getStored = GM_getValue;
  const putStored = GM_setValue;
  const toJson = JSON.stringify;
  const fromJson = JSON.parse;
  const bareObject = Object.create;
  const noProto = () => bareObject(null);
  const readStored = (k, d) => { try { return getStored(k, d); } catch (_) { return d; } };
  const writeStored = (k, v) => { try { putStored(k, v); return true; } catch (_) { return false; } };
  const parseSafe = (text) => { try { return fromJson(text); } catch (_) { return undefined; } };
  const win = window;
  const doc = document;
  const isMain = (d) => d === doc || (!!d && !!doc.documentElement && d.documentElement === doc.documentElement);
  const computed = (el) => {
    try {
      if (!el) return null;
      const d = el.ownerDocument;
      const v = d && !isMain(d) ? d.defaultView : null;
      if (v && typeof v.getComputedStyle === 'function') return v.getComputedStyle(el);
      return typeof getComputedStyle === 'function' ? getComputedStyle(el) : null;
    } catch (_) { return null; }
  };
  const pseudoContent = (el, which) => {
    try {
      const d = el.ownerDocument;
      const v = d && !isMain(d) ? d.defaultView : null;
      const cs = v && typeof v.getComputedStyle === 'function' ? v.getComputedStyle(el, which)
        : (typeof getComputedStyle === 'function' ? getComputedStyle(el, which) : null);
      return cs ? String(cs.content || '').trim() : '';
    } catch (_) { return ''; }
  };
  const frame = win.top !== win.self && loaderHost && isObj(loaderHost.frame) ? loaderHost.frame : null;
  let realWin = null;
  let topWin = null;
  let realTop = null;
  try { realWin = typeof unsafeWindow !== 'undefined' && unsafeWindow ? unsafeWindow : null; } catch (_) { realWin = null; }
  try { topWin = win.top; } catch (_) { topWin = null; }
  try { realTop = realWin ? realWin.top : null; } catch (_) { realTop = null; }
  const chatFrame = !!frame && isChatPath(location.hostname, location.pathname);
  const cryptoObj = typeof crypto === 'object' && crypto ? crypto : null;
  const decide = (v) => {
    const d = webSiteDecision(location.hostname, v);
    return frame ? { ...d, active: true, showBall: false } : d;
  };

  let cacheView = settingsCacheView(readStored(SETTINGS_CACHE_KEY, ''));
  let liveView = null;
  let decision = decide(cacheView);
  let dead = false;
  let state = 'off';
  let halted = null;
  let haltModel = null;
  let haltCut = [];
  let gen = 0;
  let startSeq = 0;
  let pageKey = '';
  let seq = 0;
  const paras = new Map();
  const byId = new Map();
  const ctlParas = new Set();
  const memo = new Map();
  let queue = [];
  let batchQueue = [];
  const inflight = new Set();
  let flushTimer = null;
  let mutTimer = null;
  const retryTimers = new Set();
  let io = null;
  let mo = null;
  const changedNodes = new Set();
  const addedRoots = new Set();
  const removedFrom = new Set();
  const hiddenSeen = new Set();
  // 僅譯文模式的原地換字（plans/imt-lite-web-redesign.md 核心 1、3、修訂 1）：owned＝目前換過字的文字節點 → 原文與我們寫的值；擷取段落文字一律經 srcOf
  const owned = new Map();
  const selfWrites = new WeakMap();
  const foughtNodes = new WeakSet();
  const foughtEls = new WeakSet();
  const fightEls = new WeakMap();
  const lost = new WeakMap();
  const changedParas = new Set();
  // 行內重排（plans/imt-lite-web-inline-reorder.md）：照譯文的語序在同一個父元素裡搬動行內元素
  const ordered = new Map();
  const madeText = new WeakSet();
  // 句段（plans/yakuru-web-sentence-split.md）：段落元素 → { kids（切的時候的直屬子節點，依先後）, ps（句段）}。只在僅譯文模式有。
  const pieceGroups = new Map();
  // PLaMo 逾時後改送法（plans/yakuru-web-backlog4.md 批 1）：要切句的元素；元素 → 原文 → 每種送法用過沒（綁原文，網站重建節點不會從頭再來）
  const cutEls = new WeakSet();
  const easeLog = new WeakMap();
  const inlineFights = new WeakMap();
  let inlineOff = '';
  // 主文件以外的文字（plans/imt-lite-web-embedded.md）
  const pins = new Map();
  const selWatch = new Map();
  const phOwned = new WeakMap();
  const iconSeen = new WeakMap();
  let seenRoots = new WeakSet();
  const rootStyles = new Map();
  const lateHosts = new Set();
  let rootCount = 0;
  // 沒有網址的同源框架（plans/imt-lite-web-blank-frames.md）
  const frameDocs = new Map();
  let docFrames = new WeakMap();
  let watchedDocs = new WeakSet();
  const frameCands = new Map();
  const frameDirty = new Set();
  let frameOverflow = false;
  let frameSweepDue = false;
  let frameSweepAt = -Infinity;
  let frameSweepTimer = null;
  let frameMiss = false;
  let frameResizeOn = false;
  const rootListeners = [];
  let rootListenMax = WEB_ROOT_LISTEN_MIN;
  let slotSeen = new WeakMap();
  const slotHosts = new Set();
  const slotDirty = new Set();
  let revealDue = false;
  let pageHidden = false;
  let ballCheck = false;
  let budget = createPageBudget();
  let pausedNotified = false;
  // 框架裡的字（plans/imt-lite-web-embedded.md 第 4 項）
  const tf = { sid: '', seq: 0, on: false, timer: null, beatAt: 0, grants: [], warned: false };
  const fs = frame ? { sid: frame.sid, n: frame.n, origin: frame.origin, id: '', mode: 'dual', st: 'off', code: '', timer: null, following: false } : null;
  let topId = '';
  let toggleWait = [];
  const toggleSeen = [];
  let toggleTimer = null;
  let toggleStep = 0;
  let frameKeyOn = false;
  let transport = null;
  let sender = null;
  const idleListeners = [];
  const activeListeners = [];
  const keepListeners = [];
  let ballHost = null;
  let ballEl = null;
  let ballLabelEl = null;
  let bubbleEl = null;
  let bubbleTimer = null;
  let ballReadds = 0;
  let ballLook = '';
  let ballFit = '';
  let drag = null;
  const dragListeners = [];
  let suppressClick = false;
  let autoRetried = false;
  let sitePlayerOpen = false;
  let siteControls = false;
  let ballHover = false;
  let ballRoot = null;
  let panelEl = null;
  let pnl = null;
  const panelListeners = [];
  let panelMsg = '';
  let saving = null;
  let settingsEpoch = 0;
  let reading = null;
  let savedKey = toJson(cacheView);
  let savedStamp = settingsStampNow();
  let savedPending = false;
  let savedHeld = false;
  let wired = false;
  let memoModel;
  let memoMixed = false;
  // 引擎世代（plans/yakuru-claude-onboarding.md）：Claude Code 沒裝／沒登入時伺服器暫時改用 Google，設定的模型不變。
  let engineSeen = null;
  let memoEngine;
  let fallbackNoted = null;
  let inlineMin = 2;
  let webModels;
  let startTrigger = '';
  // 頁面標題（plans/imt-lite-web-page-title-context.md）：段落的 P.tctx＝翻這段時用的標題（null＝不因標題重送）
  let tmo = null;
  let titleTimer = null;
  let titleSeen = '';
  let titleRounds = 0;
  let titleCapped = false;
  let titleDiagLen = -1;

  function view() { return liveView || cacheView; }
  function uiLang() { return pickUiLang(view().uiLang || readStored('uiLang', ''), navigatorLang()); }

  function g(fn, label) {
    return function guarded(...args) {
      if (dead) return undefined;
      try {
        return fn.apply(this, args);
      } catch (e) {
        crash(label, e);
        return undefined;
      }
    };
  }

  function crash(label, e) {
    if (dead) return;
    diag('web-error', { where: label || null, message: errMsg(e) });
    try { restore('error'); } catch (_) { }
    try { if (fs) frameStop('error', 'error'); } catch (_) { }
    dead = true;
    for (const [target, type, fn, opts] of idleListeners.splice(0)) {
      try { target.removeEventListener(type, fn, opts); } catch (_) { }
    }
    unlistenAll(panelListeners);
    try { if (ballHost) ballHost.remove(); } catch (_) { }
    ballHost = null;
    panelEl = null;
    if (bubbleTimer !== null) clearTimeout(bubbleTimer);
    bubbleTimer = null;
  }

  function listen(list, target, type, fn, opts) {
    const h = g(fn, `web-${type}`);
    target.addEventListener(type, h, opts);
    list.push([target, type, h, opts]);
  }

  function unlistenAll(list) {
    for (const [target, type, fn, opts] of list.splice(0)) {
      try { target.removeEventListener(type, fn, opts); } catch (_) { }
    }
  }

  function webRequest(method, path, body, timeoutMs, cb) {
    let finished = false;
    const done = g((r) => {
      if (finished) return;
      finished = true;
      cb(r);
    }, 'web-request');
    const origin = pairedOrigin();
    if (!isAllowedServerOrigin(origin)) {
      done({ status: 0, failure: 'network' });
      return null;
    }
    const headers = noProto();
    headers['X-Token'] = readCredential();
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const opts = noProto();
    opts.method = method;
    opts.url = origin + path;
    opts.headers = headers;
    if (body !== undefined) opts.data = toJson(body);
    opts.timeout = timeoutMs;
    opts.anonymous = true;
    opts.onload = (r) => done({
      status: r && r.status,
      json: parseSafe(r && r.responseText),
      xCache: getHeader(r && r.responseHeaders, 'X-Cache'),
    });
    opts.onerror = () => done({ status: 0, failure: 'network' });
    opts.ontimeout = () => done({ status: 0, failure: 'timeout' });
    opts.onabort = () => done({ status: 0, failure: 'abort' });
    try {
      return sendXhr(opts);
    } catch (_) {
      done({ status: 0, failure: 'network' });
      return null;
    }
  }

  function ensureSender() {
    if (sender) return;
    const request = (path, body, timeoutMs, cb) => webRequest('POST', path, body, timeoutMs, cb);
    transport = createTicketTransport({
      request,
      setTimer: (fn, ms) => setTimeout(g(fn, 'web-ticket-timer'), ms),
      clearTimer: (h) => clearTimeout(h),
      now: () => performance.now(),
      onDiag: (event, data) => diag('web-ticket', data),
      submitPath: WEB_SUBMIT_PATH,
      pollPath: WEB_POLL_PATH,
      resultField: WEB_RESULT_FIELD,
    });
    sender = createWebSender({ transport, request, syncPath: WEB_SYNC_PATH });
  }

  function inflightLimit() {
    if (frame) return 1;
    return Math.max(1, Math.min(view().concurrency, WEB_MAX_INFLIGHT));
  }

  // ---- open shadow DOM（plans/imt-lite-web-embedded.md 第 3 項）：掃描、擷取文字、往上找祖先都照「畫面上的樹」走 ----
  function openRoot(el) {
    let sr = null;
    try { sr = el && el.nodeType === 1 ? el.shadowRoot : null; } catch (_) { sr = null; }
    return sr && sr.nodeType === 11 && sr.host === el ? sr : null;
  }

  function upOf(n) {
    if (!n) return null;
    let slot = null;
    try { slot = n.assignedSlot || null; } catch (_) { slot = null; }
    if (slot) return slot;
    const p = n.parentNode;
    if (p && p.nodeType === 9 && !isMain(p)) return frameElOf(p);
    return p && p.nodeType === 11 && p.host ? p.host : (p || null);
  }

  function kidsOf(el) {
    const sr = openRoot(el);
    if (sr) {
      watchRoot(sr);
      return sr.childNodes || [];
    }
    const tag = tagOf(el);
    if (tag === 'IFRAME') {
      const fd = frameDocOf(el);
      if (fd) { frameAdopt(el, fd); return fd.body ? [fd.body] : []; }
      return el.childNodes || [];
    }
    if (tag === 'SLOT') {
      let got = null;
      try { got = typeof el.assignedNodes === 'function' ? el.assignedNodes() : null; } catch (_) { got = null; }
      if (got && got.length) {
        if (mo) for (let i = 0; i < got.length; i++) slotSeen.set(got[i], el);
        return got;
      }
    } else if (mo && tag.indexOf('-') !== -1 && lateHosts.size < WEB_LATE_HOST_MAX) {
      lateHosts.add(el);
    }
    return el.childNodes || [];
  }

  function watchRoot(sr) {
    if (!mo || seenRoots.has(sr)) return;
    seenRoots.add(sr);
    try {
      mo.observe(sr, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: WEB_WATCH_ATTRS });
      rootCount++;
      if (rootListeners.length >= rootListenMax) pruneRootListeners();
      listen(rootListeners, sr, 'slotchange', (e) => onSlotChange(sr, e));
    } catch (_) { }
  }

  function pruneRootListeners() {
    const keep = [];
    for (const rec of rootListeners.splice(0)) {
      const sr = rec[0];
      if (sr.host && sr.host.isConnected) { keep.push(rec); continue; }
      try { sr.removeEventListener(rec[1], rec[2], rec[3]); } catch (_) { }
      seenRoots.delete(sr);
    }
    for (const rec of keep) rootListeners.push(rec);
    rootListenMax = Math.max(WEB_ROOT_LISTEN_MIN, keep.length * 2);
  }

  function slotOf(n) {
    try { return (n && n.assignedSlot) || null; } catch (_) { return null; }
  }

  function unslotted(n) {
    return !!n && !!openRoot(n.parentNode) && !slotOf(n);
  }

  function slotLike(el, ref) {
    if (!ref || ref.nodeType !== 1 || !openRoot(ref.parentNode)) return;
    const name = attrOfEl(ref, 'slot');
    if (name) el.setAttribute('slot', name);
  }

  function rootOf(n) {
    let top = n;
    while (top && top.parentNode) top = top.parentNode;
    if (top && top.nodeType === 11 && top.host) return top;
    return top && top.nodeType === 9 && !isMain(top) ? top : null;
  }

  function styleRoot(el) {
    const sr = rootOf(el);
    if (!sr) return;
    const isDoc = sr.nodeType === 9;
    const had = rootStyles.get(sr);
    if (had && (isDoc ? had.isConnected && had.ownerDocument === sr : had.parentNode === sr)) return;
    const st = docOf(el).createElement('style');
    st.id = WEB_STYLE_ID;
    st.textContent = WEB_PAGE_CSS;
    (isDoc ? (sr.head || sr.documentElement) : sr).appendChild(st);
    rootStyles.set(sr, st);
  }

  // ---- 沒有網址的同源內嵌框架（about:blank／srcdoc；plans/imt-lite-web-blank-frames.md）----

  function docOf(ref) {
    return (ref && ref.ownerDocument) || doc;
  }

  function docLocked(node) {
    try {
      const d = node && node.nodeType === 9 ? node : docOf(node);
      if (d.designMode === 'on') return true;
      return !isMain(d) && !!d.body && d.body.isContentEditable === true;
    } catch (_) {
      return true;
    }
  }

  function inEditor(el) {
    if (docLocked(el)) return true;
    try { return !!el && el.nodeType === 1 && el.isContentEditable === true; } catch (_) { return true; }
  }

  function frameElOf(d) {
    const known = docFrames.get(d);
    if (known) return known;
    try {
      const w = d.defaultView;
      const fe = w ? w.frameElement : null;
      return fe && tagOf(fe) === 'IFRAME' ? fe : null;
    } catch (_) {
      return null;
    }
  }

  function alive(n) {
    if (!n || !n.isConnected) return false;
    const d = n.ownerDocument;
    if (!d || isMain(d)) return true;
    const fe = frameElOf(d);
    if (!fe || !fe.isConnected) return false;
    try { return fe.contentDocument === d; } catch (_) { return false; }
  }

  function frameProbe(el) {
    try {
      const d = el.contentDocument;
      const w = el.contentWindow;
      if (!d || !w || d.nodeType !== 9 || isMain(d)) return null;
      const href = String(w.location.href);
      if (href.slice(0, 6) !== 'about:' && docFrames.get(d) !== el) {
        const src = attrOfEl(el, 'src');
        if (src !== null && src !== '' && String(src).trim().slice(0, 6).toLowerCase() !== 'about:') return null;
        if (href.split('#')[0] !== String(location.href).split('#')[0]) return null;
      }
      for (const x of tf.grants) if (x.win === w) return null;
      return d;
    } catch (_) {
      return null;
    }
  }

  function frameUsable(el, d) {
    try {
      if (d.readyState === 'loading' || !d.body) return false;
    } catch (_) {
      return false;
    }
    if (docLocked(d) || hiddenReason(el) === 'hidden') return false;
    let r = null;
    try { r = el.getBoundingClientRect(); } catch (_) { r = null; }
    return !!r && frameSizeOk(r.width, r.height);
  }

  function frameDocOf(el) {
    if (tagOf(el) !== 'IFRAME' || !isMain(docOf(el))) return null;
    const d = frameProbe(el);
    if (!d) return null;
    const rec = frameDocs.get(el);
    if (!rec) candNote(el);
    if (!frameUsable(el, d)) { if (rec) { rec.miss = true; frameMiss = true; } return null; }
    if (!rec && frameDocs.size >= WEB_BLANK_FRAME_MAX) {
      for (const k of [...frameDocs.keys()]) if (!k.isConnected) frameForget(k);
      if (frameDocs.size >= WEB_BLANK_FRAME_MAX) return null;
    }
    return d;
  }

  function candNote(el) {
    if (!mo || frameCands.has(el)) return;
    if (frameCands.size >= WEB_FRAME_CAND_MAX) {
      frameOverflow = true;
      let out = null;
      for (const c of frameCands.keys()) if (!c.isConnected) { out = c; break; }
      candDrop(out || frameCands.keys().next().value);
    }
    const h = g(() => onFrameLoad(el), 'web-frame-load');
    try { el.addEventListener('load', h); } catch (_) { return; }
    frameCands.set(el, h);
    watchResize();
  }

  function watchResize() {
    if (frameResizeOn) return;
    frameResizeOn = true;
    listen(activeListeners, win, 'resize', onFrameResize, { passive: true });
  }

  function candDrop(el) {
    const h = frameCands.get(el);
    if (h === undefined) return;
    frameCands.delete(el);
    try { el.removeEventListener('load', h); } catch (_) { }
  }

  function watchDoc(d) {
    if (!mo || watchedDocs.has(d)) return;
    watchedDocs.add(d);
    try {
      mo.observe(d, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: WEB_WATCH_ATTRS });
    } catch (_) { }
  }

  function listenFrameLoad(el) {
    const h = g(() => onFrameLoad(el), 'web-frame-load');
    try { el.addEventListener('load', h); } catch (_) { return null; }
    return h;
  }

  function frameAdopt(el, d) {
    if (!mo) return;
    let rec = frameDocs.get(el);
    if (rec && (rec.doc !== d || rec.body !== d.body)) { frameSync(el); rec = frameDocs.get(el); }
    if (rec) {
      rec.miss = false;
      watchDoc(d);
      if (!rec.onLoad) rec.onLoad = listenFrameLoad(el);
      return;
    }
    let h = frameCands.get(el);
    if (h !== undefined) {
      frameCands.delete(el);
    } else {
      h = listenFrameLoad(el);
    }
    frameDocs.set(el, { doc: d, body: d.body, onLoad: h, miss: false });
    docFrames.set(d, el);
    watchDoc(d);
    watchResize();
    diag('web-blank-frame', { add: 1, n: frameDocs.size });
  }

  function frameForget(el) {
    const rec = frameDocs.get(el);
    if (!rec) return;
    frameDocs.delete(el);
    if (rec.onLoad) { try { el.removeEventListener('load', rec.onLoad); } catch (_) { } }
    const st = rootStyles.get(rec.doc);
    if (st) { rootStyles.delete(rec.doc); try { st.remove(); } catch (_) { } }
  }

  function frameSync(el) {
    const rec = frameDocs.get(el);
    if (!rec) return false;
    const d = frameProbe(el);
    const body = d ? d.body || null : null;
    if (d === rec.doc && body === rec.body) return false;
    const old = rec.doc;
    let dropped = 0;
    for (const P of [...paras.values()]) if (docOf(P.el) === old) { dropPara(P); dropped++; }
    if (d !== old) {
      if (!d) {
        frameForget(el);
      } else {
        const st = rootStyles.get(old);
        if (st) { rootStyles.delete(old); try { st.remove(); } catch (_) { } }
        rec.doc = d;
        rec.body = body;
        docFrames.set(d, el);
        watchDoc(d);
      }
    } else {
      const st = rootStyles.get(old);
      if (st && !(st.isConnected && st.ownerDocument === old)) rootStyles.delete(old);
      rec.body = body;
    }
    diag('web-blank-frame', { reset: d === old ? 'body' : 'doc', dropped, n: frameDocs.size });
    return true;
  }

  function onFrameLoad(el) {
    if (state !== 'on' || halted) return;
    frameDirty.add(el);
    if (mutTimer === null) mutTimer = setTimeout(g(mutationTick, 'web-mutation'), WEB_MUTATION_DEBOUNCE_MS);
  }

  function onFrameResize() {
    if (state !== 'on' || halted || (!frameCands.size && !frameDocs.size && !frameOverflow)) return;
    if (frameOverflow) frameSweepDue = true;
    if (mutTimer === null) mutTimer = setTimeout(g(mutationTick, 'web-mutation'), WEB_MUTATION_DEBOUNCE_MS);
  }

  function frameCheck(changed, roots) {
    const hit = (el) => {
      const rec = frameDocs.get(el);
      changed.push(el);
      roots.push(rec && rec.body ? rec.body : el);
    };
    for (const [el, rec] of [...frameDocs]) {
      if (!el.isConnected) { frameForget(el); continue; }
      if (frameSync(el)) { if (frameDocs.has(el)) hit(el); continue; }
      if (rec.miss && frameDocOf(el)) { rec.miss = false; hit(el); }
    }
    frameMiss = false;
    for (const rec of frameDocs.values()) if (rec.miss) { frameMiss = true; break; }
    const retry = (el) => {
      if (frameDocs.has(el)) return;
      const d = frameDocOf(el);
      if (!d) return;
      if (paraOf(el)) frameAdopt(el, d);
      hit(el);
    };
    for (const el of [...frameDirty]) if (el.isConnected) retry(el);
    frameDirty.clear();
    for (const el of [...frameCands.keys()]) {
      if (!el.isConnected || !frameProbe(el)) { candDrop(el); continue; }
      retry(el);
    }
    if (!frameSweepDue) return;
    const now = performance.now();
    if (now - frameSweepAt < WEB_FRAME_SWEEP_GAP_MS) {
      if (frameSweepTimer === null) frameSweepTimer = setTimeout(g(frameSweepTick, 'web-frame-sweep'), Math.ceil(WEB_FRAME_SWEEP_GAP_MS - (now - frameSweepAt)));
      return;
    }
    frameSweepDue = false;
    frameSweepAt = now;
    let list = [];
    try { list = doc.querySelectorAll('iframe') || []; } catch (_) { list = []; }
    for (let i = 0; i < list.length && i < WEB_FRAME_SWEEP_MAX; i++) {
      const el = list[i];
      if (frameDocs.has(el) || frameCands.has(el)) continue;
      retry(el);
    }
  }

  function frameSweepTick() {
    frameSweepTimer = null;
    if (state !== 'on' || halted || !frameSweepDue) return;
    if (mutTimer === null) mutationTick();
  }

  // ---- 下拉選單選項、輸入框提示字（plans/imt-lite-web-embedded.md 第 1、2 項；只在僅譯文模式）----
  function optionUp(el) {
    let n = el;
    for (let i = 0; n && n.nodeType === 1 && i < 4; i++, n = upOf(n)) {
      const tag = tagOf(n);
      if (tag === 'OPTION') return n;
      if (tag === 'SELECT') return null;
    }
    return null;
  }

  function selectUp(opt) {
    let n = upOf(opt);
    for (let i = 0; n && n.nodeType === 1 && i < 3; i++, n = upOf(n)) if (tagOf(n) === 'SELECT') return n;
    return null;
  }

  function pinOption(opt, P) {
    const pin = pins.get(opt);
    if (pin) { pin.users.add(P); return; }
    if (attrOfEl(opt, 'value') !== null) return;
    let v = null;
    try { v = opt.value; } catch (_) { v = null; }
    if (typeof v !== 'string') return;
    try { opt.setAttribute('value', v); } catch (_) { return; }
    pins.set(opt, { v, users: new Set([P]) });
  }

  function unpinOption(opt, P) {
    const pin = pins.get(opt);
    if (!pin) return;
    if (P) { pin.users.delete(P); if (pin.users.size) return; }
    pins.delete(opt);
    if (attrOfEl(opt, 'value') === pin.v) { try { opt.removeAttribute('value'); } catch (_) { } }
  }

  function phWanted(el) {
    let typeProp = '';
    try { typeProp = typeof el.type === 'string' ? el.type : ''; } catch (_) { typeProp = ''; }
    return webPlaceholderWanted({
      tag: tagOf(el), type: attrOfEl(el, 'type'), typeProp, name: attrOfEl(el, 'name'), id: attrOfEl(el, 'id'),
      placeholder: attrOfEl(el, 'placeholder'), ariaLabel: attrOfEl(el, 'aria-label'), autocomplete: attrOfEl(el, 'autocomplete'),
    });
  }

  function phSkip(el) {
    if (String(attrOfEl(el, 'translate') || '').toLowerCase() === 'no') return 'no-translate';
    if (el.classList && typeof el.classList.contains === 'function' && el.classList.contains('notranslate')) return 'no-translate';
    const why = hiddenReason(el);
    if (why && hiddenSeen.size < WEB_REVEAL_MAX) hiddenSeen.add(el);
    return why;
  }

  function phSrc(el) {
    const v = attrOfEl(el, 'placeholder');
    const r = phOwned.get(el);
    return r && v === r.written ? r.orig : String(v === null ? '' : v);
  }

  function restorePh(el) {
    const r = phOwned.get(el);
    if (!r) return;
    phOwned.delete(el);
    if (attrOfEl(el, 'placeholder') === r.written) { try { el.setAttribute('placeholder', r.orig); } catch (_) { } }
  }

  function skipOf(el, noCode) {
    const tag = tagOf(el);
    if (WEB_SKIP_MEDIA.has(tag) && !(tag === 'IFRAME' && frameDocOf(el))) return 'media';
    if (!noCode && WEB_SKIP_CODE.has(tag)) return 'code';
    if (WEB_SKIP_FORM.has(tag) && !(WEB_FORM_TEXT.has(tag) && inPlace())) return 'form';
    const id = el.id;
    if (attrOfEl(el, 'data-imt-tr') !== null || id === BALL_ID || id === LAYER_ID || id === SELECTION_HOST_ID || id === INPUT_HOST_ID || id === WRITE_HOST_ID || id === IMAGE_HOST_ID || id === LIVE_HOST_ID || id === NOTICE_HOST_ID || id === 'dv-web-player') return 'own';
    if (chatFrame && isChatList(el.parentNode)) return 'chat';
    if (docLocked(el)) return 'editable';
    const ce = attrOfEl(el, 'contenteditable');
    if (ce !== null && String(ce).toLowerCase() !== 'false') return 'editable';
    const role = String(attrOfEl(el, 'role') || '').toLowerCase();
    if ((role === 'textbox' || role === 'combobox') && tag !== 'SELECT') return 'editable';
    if (String(attrOfEl(el, 'translate') || '').toLowerCase() === 'no') return 'no-translate';
    if (el.classList && typeof el.classList.contains === 'function' && el.classList.contains('notranslate')) return 'no-translate';
    if (tag === 'OPTION') return '';
    return hiddenReason(el);
  }

  function isHiddenEl(el) {
    return hiddenReason(el) === 'hidden';
  }

  function hiddenReason(el) {
    if (attrOfEl(el, 'hidden') !== null || attrOfEl(el, 'aria-hidden') === 'true') return 'hidden';
    const cs = computed(el);
    if (!cs) return '';
    if (cs.visibility === 'hidden') return 'hidden';
    if (cs.display === 'none') return 'hidden';
    return srOnlyStyle(cs) ? 'sr-only' : '';
  }

  function srOnlyStyle(cs) {
    const w = parseFloat(String(cs.width || ''));
    const hgt = parseFloat(String(cs.height || ''));
    if (!(w <= 1 && hgt <= 1)) return false;
    const clip = String(cs.clip || '').trim();
    const clipPath = String(cs.clipPath || '').trim();
    if ((clip && clip !== 'auto') || (clipPath && clipPath !== 'none')) return true;
    return /^(absolute|fixed)$/.test(String(cs.position || '')) && /hidden|clip/.test(String(cs.overflow || ''));
  }

  function skipNote(el, noCode) {
    const why = skipOf(el, noCode);
    if ((why === 'hidden' || why === 'sr-only') && hiddenSeen.size < WEB_REVEAL_MAX) hiddenSeen.add(el);
    return why;
  }

  function landmark(el, tag, inSec, scope) {
    if (scope === 'all') return false;
    const role = String(attrOfEl(el, 'role') || '').toLowerCase();
    if (tag === 'NAV' || role === 'navigation' || role === 'banner' || role === 'contentinfo') return true;
    if ((tag === 'HEADER' || tag === 'FOOTER') && !inSec) return true;
    if (scope === 'main' && (tag === 'ASIDE' || role === 'complementary')) return true;
    return false;
  }

  function isBlockish(el) {
    const tag = tagOf(el);
    return WEB_BLOCK_TAGS.has(tag) || WEB_LIST_TAGS.has(tag) || isFrameBody(el);
  }

  function isFrameBody(el) {
    if (tagOf(el) !== 'BODY') return false;
    const d = el.ownerDocument;
    return !!d && !isMain(d) && d.body === el;
  }

  function excludedUpTo(el, body) {
    for (let n = el; n && n !== body; n = n.parentNode) if (n.nodeType === 1 && skipOf(n)) return true;
    return false;
  }

  function findMain(body) {
    const stack = [body];
    while (stack.length) {
      const el = stack.pop();
      if (el !== body && (tagOf(el) === 'MAIN' || String(attrOfEl(el, 'role') || '').toLowerCase() === 'main')) {
        if (!excludedUpTo(el, body)) return el;
        continue;
      }
      const kids = el.children || [];
      for (let i = kids.length - 1; i >= 0; i--) stack.push(kids[i]);
    }
    return null;
  }

  function scopeRoot() {
    const body = doc.body;
    if (!body) return null;
    if (isHiddenEl(body) || isHiddenEl(doc.documentElement)) { pageHidden = true; return null; }
    const scope = view().webpage.scope;
    if (scope === 'main') {
      const m = findMain(body);
      if (m) return { el: m, scope, inSec: true };
    }
    return { el: body, scope, inSec: false };
  }

  function isBlockDisplay(d) {
    const s = String(d || '').trim();
    return s !== '' && !/^(inline|contents|none|ruby|run-in)/.test(s);
  }

  function inCtlUp(el) {
    for (let n = upOf(el); n && n.nodeType === 1 && n !== doc.body; n = upOf(n)) if (isLinkEl(n)) return true;
    return false;
  }

  // 內嵌內容（plans/imt-lite-web-embedded.md）：子節點一律經 kidsOf 走（open shadow root、<slot>）；僅譯文模式下 <option> 一律自成一段、有提示字的欄位回一筆 { el, ph: true }
  function collectParas(rootEl, ctx) {
    const out = [];
    let order = 0;
    const fields = inPlace();
    const frame = (el, tag, inSec, parent) => {
      const cs = computed(el);
      const disp = cs ? String(cs.display || '') : '';
      const hard = WEB_BLOCK_TAGS.has(tag) || tag === 'OPTION' || isFrameBody(el);
      const ctl = isLinkEl(el);
      const inCtl = parent ? (parent.inCtl || parent.ctl) : inCtlUp(el);
      const soft = !!parent && !hard && !inCtl && disp !== 'contents' && (parent.items || isBlockDisplay(disp));
      return {
        el, tag, inSec, i: 0, order: order++, hard, soft, isBlock: parent ? hard || soft : (ctx.self || hard), ctl, inCtl,
        items: disp === 'contents' ? !!(parent && parent.items) : /flex|grid/.test(disp),
        text: false, blockText: false, lead: false, ownText: false, ctrls: [], seq: [], cur: null, gap: false,
      };
    };
    const emit = (el, prefix, ord, inSec) => out.push({ el, prefix, order: ord, scope: ctx.scope, inSec });
    const addRun = (f, m) => {
      if (!f.cur) { f.cur = { kind: 'run', nodes: [], text: false }; f.seq.push(f.cur); }
      m.gap = f.gap;
      f.gap = false;
      f.cur.nodes.push(m);
      if (m.hasText) f.cur.text = true;
    };
    // 連結之間落單的 1 個字（plans/yakuru-web-backlog4.md 批 3）。安全方向：有疑義就維持各自成段。不處理：2 個字以上的連接詞、包在元素裡的 1 個字；拿字母當分隔的連結列（A x B、ㅣ、ー）會併
    const joinSpans = (f, ms) => {
      const w = view().webpage;
      if (ms.length < 2 || w.minChars < 2 || !ms.some((m) => m.el && m.hasText && (m.ctl || m.ctrls.length))) return [];
      const alone = (m) => !!m.el && m.hasText && (m.ctl || (!m.ownText && m.ctrls.length > 0));
      const wall = (m) => !!m.el && (!m.hasText || (alone(m) && (m.ctl ? tagOf(m.el) === 'BUTTON' : m.ctrls.length > 1 || tagOf(m.ctrls[0].el) === 'BUTTON')));
      const open = (from, to) => { for (let k = from + 1; k <= to; k++) if (ms[k].gap || wall(ms[k - 1]) || wall(ms[k])) return false; return true; };
      const why = (text, minChars) => webTextSkipReason(text, { minChars, targetLang: view().targetLang, langHint: langOf(f.el) });
      const cells = [];
      let text = null;
      ms.forEach((m, i) => {
        if (alone(m)) { cells.push({ a: i, b: i, s: null }); text = null; return; }
        if (!m.hasText) return;
        if (!text) { text = { a: i, b: i, s: '' }; cells.push(text); }
        text.b = i;
        text.s = m.el || text.s === null ? null : text.s + srcOf(m.node);
      });
      const spans = [];
      cells.forEach((c, i) => {
        if (c.s === null || Array.from(normalizeWebText(c.s)).length !== 1 || why(c.s, 1)) return;
        if (spans.length && c.b <= spans[spans.length - 1].b) return;
        let x = i;
        let y = i;
        while (x > 0 && open(cells[x - 1].a, cells[x].a)) x--;
        while (y < cells.length - 1 && open(cells[y].b, cells[y + 1].b)) y++;
        if (x === y) return;
        const nodes = ms.slice(cells[x].a, cells[y].b + 1).map((m) => m.node);
        const t = extractPara(f.el, false, { scope: ctx.scope, inSec: f.inSec }, nodes);
        if (t.codeOnly || t.iconOnly || t.tnodes.length > WEB_MARK_MAX || t.text.length > WEB_ITEM_MAX_CHARS || why(t.text, w.minChars)) return;
        spans.push({ a: cells[x].a, b: cells[y].b, nodes });
      });
      return spans;
    };
    const emitRun = (f, run) => {
      let group = [];
      const flush = () => {
        const g0 = group;
        group = [];
        const real = g0.filter((m) => m.hasText);
        if (!real.length) return;
        if (real.length === 1 && real[0].el) { emit(real[0].el, false, real[0].order, real[0].inSec); return; }
        let a = 0;
        let b = g0.length - 1;
        while (!g0[a].hasText) a++;
        while (!g0[b].hasText) b--;
        const nodes = g0.slice(a, b + 1).map((m) => m.node);
        out.push({ el: f.el, prefix: false, order: real[0].order, scope: ctx.scope, inSec: f.inSec, frag: true, key: nodes[0], nodes });
      };
      const spans = joinSpans(f, run.nodes);
      for (let i = 0; i < run.nodes.length; i++) {
        const m = run.nodes[i];
        if (spans.length && spans[0].a === i) {
          const { b, nodes } = spans.shift();
          flush();
          out.push({ el: f.el, prefix: false, order: m.order, scope: ctx.scope, inSec: f.inSec, frag: true, join: true, key: nodes[0], nodes });
          i = b;
          continue;
        }
        if (m.el && m.ctl && m.hasText) { flush(); emit(m.el, false, m.order, m.inSec); continue; }
        if (m.el && m.hasText && !m.ownText && m.ctrls.length) { flush(); for (const c of m.ctrls) emit(c.el, false, c.order, c.inSec); continue; }
        group.push(m);
      }
      flush();
    };
    const emitSegments = (f) => {
      const first = f.seq.find((e) => e.kind === 'hard');
      let skip = f.tag === 'LI' && f.blockText && f.lead && !!first && first.blockish;
      if (skip) emit(f.el, true, f.order, f.inSec);
      for (const e of f.seq) {
        if (e.kind === 'hard') { skip = false; continue; }
        if (skip) continue;
        if (e.kind === 'soft') emit(e.el, false, e.order, e.inSec);
        else if (e.text) emitRun(f, e);
      }
    };
    const rootTag = tagOf(rootEl);
    const stack = [frame(rootEl, rootTag, ctx.inSec || WEB_SECTIONING.has(rootTag), null)];
    while (stack.length) {
      const f = stack[stack.length - 1];
      if (!f.kids) f.kids = movedKids(f.el) || kidsOf(f.el);
      const kids = f.kids;
      if (f.i < kids.length) {
        const n = kids[f.i++];
        if (n.nodeType === 3) {
          if (madeText.has(n)) continue;
          const has = /\S/.test(srcOf(n));
          if (has) {
            f.text = true;
            f.ownText = true;
            if (!f.blockText) f.lead = true;
          }
          if (has || f.cur) addRun(f, { node: n, el: null, hasText: has, order: order++ });
          continue;
        }
        if (n.nodeType !== 1) continue;
        const tag = tagOf(n);
        if (fields && WEB_FIELD_TAGS.has(tag) && phWanted(n) && !phSkip(n)) out.push({ el: n, ph: true, prefix: false, order: order++, scope: ctx.scope, inSec: f.inSec });
        if (tag === 'RT' || tag === 'RP') continue;
        const why = skipNote(n);
        if (why || landmark(n, tag, f.inSec, ctx.scope)) {
          if (f.cur && why !== 'own' && !WEB_NO_RENDER.has(tag) && !hiddenReason(n)) f.gap = true;
          continue;
        }
        stack.push(frame(n, tag, f.inSec || WEB_SECTIONING.has(tag), f));
        continue;
      }
      stack.pop();
      const parent = stack.length ? stack[stack.length - 1] : null;
      let textRuns = 0;
      let softs = 0;
      for (const e of f.seq) { if (e.kind === 'soft') softs++; else if (e.kind === 'run' && e.text) textRuns++; }
      const mixed = f.blockText || (softs >= 1 && softs + textRuns >= 2) || (!parent && !f.isBlock);
      if (mixed) emitSegments(f);
      if (f.isBlock && !mixed && !f.soft && f.text) emit(f.el, false, f.order, f.inSec);
      if (!parent) continue;
      if (f.tag === 'IFRAME') continue;
      if (f.isBlock || (mixed && (f.text || f.blockText))) {
        if (f.soft && !mixed && f.text) {
          parent.seq.push({ kind: 'soft', el: f.el, order: f.order, inSec: f.inSec });
          parent.cur = null;
          parent.text = true;
          parent.ownText = true;
          if (!parent.blockText) parent.lead = true;
        } else if (f.text || f.blockText) {
          parent.blockText = true;
          parent.seq.push({ kind: 'hard', blockish: isBlockish(f.el) });
          parent.cur = null;
        }
        continue;
      }
      const isCtl = f.ctl && f.text && !f.blockText;
      if (isCtl) parent.ctrls.push({ el: f.el, order: f.order, inSec: f.inSec });
      else for (const c of f.ctrls) parent.ctrls.push(c);
      if (f.text) {
        parent.text = true;
        if (!isCtl && f.ownText) parent.ownText = true;
        if (!parent.blockText) parent.lead = true;
      }
      if (f.text || parent.cur) addRun(parent, { node: f.el, el: f.el, hasText: f.text, ownText: f.ownText, ctl: f.ctl, ctrls: f.ctrls, order: f.order, inSec: f.inSec });
    }
    out.sort((a, b) => a.order - b.order);
    return out;
  }

  function iconTextEl(el, kids, cs) {
    let own = '';
    let has = false;
    let leaf = true;
    for (let i = 0; i < kids.length; i++) {
      const k = kids[i];
      if (k.nodeType === 3) {
        has = true;
        if (own.length <= WEB_ICON_TEXT_MAX) own += srcOf(k);
      } else if (k.nodeType === 1 && !isOwnNode(k)) {
        leaf = false;
      }
    }
    if (!has) return false;
    const cls = String(attrOfEl(el, 'class') || '');
    if (webIconClass(cls)) return true;
    if (!leaf || !webIconTextShape(own)) return false;
    const had = iconSeen.get(el);
    if (had && had.t === own && had.c === cls) return had.v;
    const s = cs || computed(el);
    const v = webIconFamily(s ? s.fontFamily : '');
    iconSeen.set(el, { t: own, c: cls, v });
    return v;
  }

  function sigEl(n) {
    return webSigCode(tagOf(n), attrOfEl(n, 'class'));
  }

  function inSigContainer(el) {
    for (let n = el; n && n.nodeType === 1; n = upOf(n)) {
      const tag = tagOf(n);
      if (tag === 'BODY' || tag === 'HTML') return false;
      if (sigEl(n)) return true;
    }
    return false;
  }

  function extractPara(el, prefixOnly, ctx, nodes) {
    const scope = ctx && ctx.scope;
    const parts = [];
    const tnodes = [];
    const tmpl = [];
    let all = 0;
    let code = 0;
    let wordy = false;
    let icons = 0;
    const perEl = new Map();
    let src = el;
    let srcChars = 0;
    const stack = [];
    const SEP = {};
    const itemsOf = (node) => { const cs = computed(node); return !!cs && /flex|grid/.test(String(cs.display || '')); };
    const pushKids = (node, inCode, inSec, top, cs) => {
      const all0 = movedKids(node) || kidsOf(node);
      const kids = top && nodes ? nodes.filter((k) => upOf(k) === el) : all0;
      const list = [];
      for (let i = 0; i < kids.length; i++) {
        const k = kids[i];
        if (top && prefixOnly && k.nodeType === 1 && isBlockish(k)) break;
        list.push(k);
      }
      const items = list.some((k) => k.nodeType === 1) && itemsOf(node);
      const icon = iconTextEl(node, all0, cs);
      for (let i = list.length - 1; i >= 0; i--) stack.push([list[i], inCode, inSec, items, icon && list[i].nodeType === 3]);
    };
    pushKids(el, inSigContainer(el), !!(ctx && ctx.inSec), true, null);
    while (stack.length) {
      const [n, inCode, inSec, inItems, isIcon] = stack.pop();
      if (n === SEP) { parts.push(' '); tmpl.push(' '); continue; }
      if (n.nodeType === 3) {
        if (madeText.has(n)) continue;
        if (isIcon) { icons += srcOf(n).replace(/\s+/g, '').length; continue; }
        const s = srcOf(n);
        parts.push(s);
        const len = s.replace(/\s+/g, '').length;
        all += len;
        if (inCode) code += len;
        else if (!wordy && WEB_LETTER_RE.test(s)) wordy = true;
        if (len) {
          if (/^\s/.test(s)) tmpl.push(' ');
          tmpl.push(tnodes.length);
          tnodes.push({ node: n, text: normalizeWebText(s), code: !!inCode });
          if (/\s$/.test(s)) tmpl.push(' ');
          const up = inCode ? null : upOf(n);
          if (up) {
            const c = (perEl.get(up) || 0) + len;
            perEl.set(up, c);
            if (c > srcChars) { srcChars = c; src = up; }
          }
        } else if (s) tmpl.push(' ');
        continue;
      }
      if (n.nodeType !== 1) continue;
      const tag = tagOf(n);
      if (tag === 'RT' || tag === 'RP') continue;
      if (tag === 'BR') { parts.push(' '); tmpl.push(' '); continue; }
      if (tag === 'IFRAME') continue;
      let why = skipNote(n);
      let lit = false;
      const sig = !inCode && sigEl(n);
      const codey = inCode || tag === 'CODE' || WEB_INLINE_LITERAL.has(tag) || sig;
      if ((why === 'code' && WEB_INLINE_LITERAL.has(tag)) || (why === 'no-translate' && codey)) {
        const lcs = computed(n);
        if (!(lcs && isBlockDisplay(lcs.display))) {
          if (why === 'code') why = skipOf(n, true);
          if (why === 'no-translate') why = hiddenReason(n);
          lit = !why;
        }
      }
      if (why || landmark(n, tag, inSec, scope)) continue;
      const ncs = inItems ? null : computed(n);
      const sep = inItems || (!!ncs && isBlockDisplay(ncs.display));
      if (sep) { parts.push(' '); tmpl.push(' '); stack.push([SEP]); }
      pushKids(n, inCode || lit || tag === 'CODE' || sig, inSec || WEB_SECTIONING.has(tag), false, ncs);
    }
    return { text: normalizeWebText(parts.join('')), codeOnly: all > 0 && (code === all || (code > 0 && !wordy)), iconOnly: all === 0 && icons > 0, src, tnodes, tmpl };
  }

  function srcOf(node) {
    const v = String(node.nodeValue || '');
    const r = owned.get(node) || lost.get(node);
    return r && v === r.written ? r.orig : v;
  }

  // ---- 行內重排（plans/imt-lite-web-inline-reorder.md 四）：只標行內元素單位，譯文回來照標記的先後在同一個父元素裡搬元素 ----
  function sameList(a, b) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
    return true;
  }

  function takeMo() {
    try { return mo && typeof mo.takeRecords === 'function' ? mo.takeRecords() : []; } catch (_) { return []; }
  }

  function orderLoose(el) {
    const rec = ordered.get(el);
    return !!rec && !sameList(el.childNodes || [], rec.applied);
  }

  function orderBroken(P) {
    return P.boxes.some((el) => orderLoose(el) && ordered.get(el).parts.has(P));
  }

  function movedKids(el) {
    const rec = ordered.get(el);
    if (!rec) return null;
    const now = el.childNodes || [];
    if (sameList(now, rec.applied)) return rec.orig;
    return Array.from(now).filter((k) => !(k.nodeType === 3 && madeText.has(k)));
  }

  function sharesBox(P) { return P.piece || P.join; }

  function inlineEligible(P) {
    const no = (why) => ({ ok: false, why });
    if (!inPlace() || P.ph || P.opt || (P.frag && !sharesBox(P)) || P.prefix) return no('mode');
    if (view().webpage.inlineReorder === false) return no('setting');
    if (inlineOff) return no('off');
    if (P.noInline) return no('para');
    if (P.tn.length < 2) return no('few');
    // 外殼（plans/imt-lite-web-inline-box.md）：段落元素底下只有一個帶字的子元素、全部的字都在它裡面，而它裡面又夾著行內元素 → 往裡走一層，把那個子元素當成搬動的範圍（box）
    let q = inlineAt(P, P.el);
    for (let depth = 0; !q.ok && q.inner && depth < WEB_INLINE_BOX_DEPTH; depth++) q = inlineAt(P, q.inner);
    return q;
  }

  function inlineSlots(P, el, list) {
    const kids = movedKids(el) || Array.from(el.childNodes || []);
    const at = new Map();
    kids.forEach((k, i) => at.set(k, i));
    const unitAt = new Map();
    const free = new Map();
    let last = -1;
    for (const i of list) {
      let c = P.tn[i].node;
      for (let hop = 0; c && c.parentNode !== el && hop < 64; hop++) c = c.parentNode;
      const k = c && c.parentNode === el ? at.get(c) : undefined;
      if (k === undefined || k < last) return null;
      last = k;
      if (c.nodeType === 3) { free.set(k, i); continue; }
      const own = unitAt.get(k);
      if (own) own.push(i); else unitAt.set(k, [i]);
    }
    return { kids, unitAt, free };
  }

  function inlineGaps({ kids, unitAt, free }, a, b) {
    const fixed = new Set();
    const spacers = new Set();
    for (let k = a; k <= b; k++) {
      if (free.has(k) || unitAt.has(k)) continue;
      const c = kids[k];
      if (c.nodeType === 8 || (c.nodeType === 3 && !/\S/.test(srcOf(c)))) continue;
      const fill = c.nodeType === 1 ? inlineFiller(c) : '';
      if (fill === 'hidden') { fixed.add(k); continue; }
      if (fill === 'blank') { spacers.add(k); continue; }
      return null;
    }
    return { fixed, spacers };
  }

  function inlineAt(P, el) {
    const no = (why) => ({ ok: false, why });
    if (tagOf(el) === 'SLOT' || openRoot(el) || rootOf(el)) return no('shadow');
    const slots = inlineSlots(P, el, P.tn.keys());
    if (!slots) return no('tree');
    const { kids, unitAt, free } = slots;
    const tops = [];
    const wraps = [];
    const els = [];
    const kinds = [];
    const hosts = [];
    const unitOf = new Array(P.tn.length).fill(-1);
    let words = 0;
    let formula = 0;
    const wm = webEngine();
    const quotes = quotePairs(P, slots);
    for (const [k, list] of unitAt) {
      if (quotes.has(k)) { tops.push(kids[k]); continue; }
      let real = list.filter((i) => !P.tn[i].code && WEB_LETTER_RE.test(P.tn[i].text));
      if (real.length && list.length !== 1 && webCiteMark(tagOf(kids[k]), list.map((i) => P.tn[i].text))) real = [];
      // 公式樣的單位（webFormulaUnit）當原樣單位：只在 PLaMo，而且只用在句段或 WEB_MARK_MAX 個文字節點以內的段落。更長的段落整段一筆太大，會在伺服器逾時、又整段重送，所以照舊先切句（plans/yakuru-web-sentence-split.md），句段再套這條規則
      if (wm === 'plamo' && (P.piece || P.tn.length <= WEB_MARK_MAX) && real.length && list.length !== 1
        && webFormulaUnit(formulaNodes(P, kids[k], list))) { real = []; formula++; }
      let host = real.length ? list[0] : -1;
      if (real.length && list.length !== 1) {
        // 單位裡又夾格式（plans/yakuru-inline-nested-unit.md）：外殼路走得通時照舊往裡走；走不通而且 nestedHost 說安全 → 整個單位當一個可翻單位
        const inner = unitAt.size === 1 && !free.size ? kids[k] : null;
        host = inner ? -1 : nestedHost(P, kids[k], list);
        const flat = host === -1 && !inner ? flatWrap(P, kids[k], list) : null;
        if (host === -1 && !flat) return { ok: false, why: 'nested', inner };
        if (flat) {
          const units = new Set();
          for (const x of flat.units) {
            for (const i of x.list) unitOf[i] = els.length;
            units.add(els.length);
            els.push(x.el);
            kinds.push(x.host === -1 ? 'keep' : 'text');
            hosts.push(x.host);
            if (x.host !== -1) words++;
          }
          wraps.push({ ...flat.box, units });
          tops.push(kids[k]);
          continue;
        }
      }
      if (real.length) words++;
      for (const i of list) unitOf[i] = els.length;
      tops.push(kids[k]);
      els.push(kids[k]);
      kinds.push(real.length ? 'text' : 'keep');
      hosts.push(host);
    }
    // 引擎是 Google／PLaMo、而且伺服器接受只有 1 個單位的段落（inlineMin 是 1）時，1 個單位也用新格式（Claude 不變：照順序寫得好，放寬只會讓快取鍵變、不用預熱池；plans/imt-lite-web-inline-single.md）
    // 同樣只限 Google／PLaMo：只有原樣單位的段落也用新格式，因為舊格式下 Google 會把字挪進程式碼那一格（`body` 變「正文」、`fetch()` 被拆開）；新格式的原樣單位不寫、只跟著搬（plans/imt-lite-web-inline-code.md）
    if (inlineMin === 1 && (wm === 'google' || wm === 'plamo') ? els.length < 1 : words < 2) return no('few');
    if (els.length > WEB_MARK_MAX) return no('long');
    // 帶內容的子節點之間夾著別的元素（圖片、<br> 等）就不用新格式；例外（plans/imt-lite-web-inline-filler.md）：不佔畫面的元素（display:none，如維基段落裡的 <link>）留在原本的位置；只裝空白、沒有底色或邊框等樣式的行內元素也可以夾著
    let a = -1;
    let b = -1;
    for (let k = 0; k < kids.length; k++) if (free.has(k) || unitAt.has(k)) { if (a === -1) a = k; b = k; }
    const gaps = inlineGaps(slots, a, b);
    if (!gaps) return no('gap');
    const cs = computed(el);
    if (cs && /flex|grid/.test(String(cs.display || ''))) return no('flex');
    let scanned = 0;
    for (const u of tops) {
      const ucs = computed(u);
      if (ucs && isBlockDisplay(ucs.display)) return no('block');
      const stack = [u];
      while (stack.length) {
        const e = stack.pop();
        if (++scanned > WEB_INLINE_SCAN_MAX) return no('big');
        const tag = tagOf(e);
        if (WEB_INLINE_NO_MOVE.has(tag)) return no('embed');
        if (tag.indexOf('-') !== -1) return no('custom');
        const ce = attrOfEl(e, 'contenteditable');
        if (ce !== null && String(ce).toLowerCase() !== 'false') return no('embed');
        if (openRoot(e)) return no('shadow');
        const sub = e.children || [];
        for (let i = 0; i < sub.length; i++) stack.push(sub[i]);
      }
    }
    let ae = null;
    try { ae = docOf(el).activeElement; } catch (_) { ae = null; }
    for (let n = ae, hop = 0; n && n !== el && hop < 64; n = n.parentNode, hop++) {
      if (n.parentNode !== el) continue;
      if (tops.indexOf(n) !== -1) return no('focus');
      break;
    }
    return { ok: true, box: el, kids, a, b, free, els, kinds, hosts, unitOf, fixed: new Set([...gaps.fixed, ...quotes.keys()]), spacers: gaps.spacers, blanks: markNodes(P, quotes), wraps, tn: P.tn.map((t) => t.node), formula };
  }

  // 外包一層（plans/yakuru-web-backlog4.md 批 4）：u 的子元素各自當單位送，寫回時留在 u 裡。安全方向：有疑義就回 null（照舊 nested）。不處理：外包兩層以上、兩端有字母數字或符號、單位在譯文裡不相連；外包層的字被譯文搬到兩端之外時，會寫在外包層外面（少了它的樣式）。裡面只有標點的元素不當單位，字當一般文字送、寫回時清空留在原位；會看得出空殼的、讓兩端不再只有標點的，照舊當單位
  function flatWrap(P, u, list) {
    const wm = webEngine();
    if ((wm !== 'google' && wm !== 'plamo') || (!P.piece && P.tn.length > WEB_MARK_MAX)) return null;
    if (WEB_FLAT_NO_WRAP.has(tagOf(u)) || /^(button|link)$/i.test(String(attrOfEl(u, 'role') || '').trim()) || ownBox(u)) return null;
    const cs = computed(u);
    if (!cs || String(cs.display || '').trim() !== 'inline') return null;
    for (const which of ['::before', '::after']) {
      const content = pseudoContent(u, which);
      if (content !== 'none' && content !== 'normal') return null;
    }
    if (list.some((i) => P.tn[i].code)) return null;
    const own = new Set(list.map((i) => P.tn[i].node));
    const stack = Array.from(u.childNodes || []);
    for (let seen = 0; stack.length; seen++) {
      if (seen >= WEB_INLINE_SCAN_MAX) return null;
      const e = stack.pop();
      if (e.nodeType === 3) {
        if (!own.has(e) && !madeText.has(e) && /\S/.test(srcOf(e))) return null;
        continue;
      }
      const tag = tagOf(e);
      if (e.nodeType !== 1 || WEB_NO_RENDER.has(tag)) continue;
      const ecs = computed(e);
      if (attrOfEl(e, 'hidden') !== null || (ecs && ecs.display === 'none')) continue;
      if (tag === 'SUP' || tag === 'SUB' || WEB_NEST_VISUAL.has(tag) || webIconClass(attrOfEl(e, 'class'))) return null;
      if (ecs && isBlockDisplay(ecs.display)) return null;
      for (const n of e.childNodes || []) stack.push(n);
    }
    const slots = inlineSlots(P, u, list);
    if (!slots || slots.unitAt.size < 2) return null;
    const { kids, unitAt, free } = slots;
    const b = kids.length - 1;
    const gaps = inlineGaps(slots, 0, b);
    if (!gaps) return null;
    const marks = markUnits(slots);
    const real = [...unitAt.keys()].filter((k) => !marks.has(k));
    if (!real.length) return null;
    const side = (on) => [...free, ...marks].filter(([k]) => on(k)).sort((m, n) => m[0] - n[0]).map(([, i]) => P.tn[i].text).join('');
    const plain = (s) => /^[\p{P}\s]*$/u.test(s);
    const before = (k) => k < real[0];
    const after = (k) => k > real[real.length - 1];
    for (const on of [before, after]) if (!plain(side(on))) for (const k of [...marks.keys()].filter(on)) marks.delete(k);
    const units = [];
    for (const [k, sub] of unitAt) {
      if (marks.has(k)) continue;
      const host = sub.length > 1 ? nestedHost(P, kids[k], sub) : WEB_LETTER_RE.test(P.tn[sub[0]].text) ? sub[0] : -1;
      if (sub.length > 1 && host === -1) return null;
      units.push({ el: kids[k], list: sub, host });
    }
    const at = [...unitAt.keys()].filter((k) => !marks.has(k));
    const head = side((k) => k < at[0]);
    const tail = side((k) => k > at[at.length - 1]);
    if (!plain(head + tail)) return null;
    const count = (s, set) => (s.match(new RegExp(set, 'gu')) || []).length;
    let openQ = 0;
    let closeQ = 0;
    for (const { k, open } of quoteEnds(P, marks)) {
      if (open && k > at[0]) openQ++;
      if (!open && k < at[at.length - 1]) closeQ++;
    }
    const blanks = [...gaps.spacers].flatMap((k) => textsIn(kids[k])).concat(markNodes(P, marks));
    return { units, box: { el: u, kids, a: 0, b, free, fixed: new Set([...gaps.fixed, ...gaps.spacers, ...marks.keys()]), spacers: new Set(), blanks, open: count(head, WEB_FLAT_OPEN), close: count(tail, WEB_FLAT_CLOSE), openQ, closeQ } };
  }

  function markUnits({ kids, unitAt }) {
    return new Map([...unitAt].filter(([k, sub]) => sub.length === 1 && markOnly(kids[k])).map(([k, sub]) => [k, sub[0]]));
  }

  function markNodes(P, marks) { return [...marks.values()].map((i) => P.tn[i].node); }

  function quoteEnds(P, marks) {
    const out = [];
    const odd = new Set();
    for (const [k, i] of marks) {
      for (const c of P.tn[i].text) {
        const straight = /["'＂＇]/.test(c);
        const open = straight ? !odd.has(c) : /[\p{Pi}「『]/u.test(c);
        if (straight) { if (open) odd.add(c); else odd.delete(c); }
        if (open || straight || /[\p{Pf}」』]/u.test(c)) out.push({ k, c, open });
      }
    }
    return out;
  }

  function quotePairs(P, { kids, unitAt, free }) {
    const none = new Map();
    const wm = webEngine();
    if (wm !== 'google' && wm !== 'plamo') return none;
    const quoted = [...unitAt].filter(([, sub]) => sub.every((i) => !P.tn[i].code && WEB_QUOTE_ONLY_RE.test(P.tn[i].text)));
    if (quoted.length < 2 || quoted.length === unitAt.size) return none;
    const marks = markUnits({ kids, unitAt: new Map(quoted) });
    if (marks.size !== quoted.length) return none;
    const wordy = [...free, ...[...unitAt].flatMap(([k, sub]) => sub.map((i) => [k, i]))].filter(([, i]) => /[\p{L}\p{N}]/u.test(P.tn[i].text)).map(([k]) => k);
    const stack = [];
    for (const { k, c, open } of quoteEnds(P, marks)) {
      if (open) { stack.push({ k, c }); continue; }
      const from = stack.pop();
      if (!from || from.c !== (WEB_QUOTE_OPENER[c] || c) || !wordy.some((x) => x > from.k && x < k)) return none;
    }
    return stack.length ? none : marks;
  }

  function markOnly(u) {
    if (!/^[\p{P}\p{S}\s]+$/u.test(textsIn(u).map(srcOf).join(''))) return false;
    for (const stack = [u]; stack.length;) {
      const e = stack.pop();
      if (e.nodeType !== 1) continue;
      const role = attrOfEl(e, 'role');
      const ce = attrOfEl(e, 'contenteditable');
      if (role !== null && !/^(presentation|none)$/i.test(String(role).trim())) return false;
      if (attrOfEl(e, 'tabindex') !== null || attrOfEl(e, 'onclick') !== null || (ce !== null && String(ce).toLowerCase() !== 'false')) return false;
      if (WEB_FLAT_NO_WRAP.has(tagOf(e)) || ownBox(e)) return false;
      if (String(computed(e).display || '').trim() !== 'inline') return false;
      for (const which of ['::before', '::after']) {
        const content = pseudoContent(e, which);
        if (content !== 'none' && content !== 'normal') return false;
      }
      stack.push(...(e.childNodes || []));
    }
    return true;
  }

  function textsIn(e) {
    return e.nodeType === 3 ? [e] : Array.from(e.childNodes || []).flatMap(textsIn);
  }

  function formulaNodes(P, u, list) {
    const gap = new Set();
    let sp = false;
    for (const tok of P.tmpl || []) {
      if (typeof tok !== 'number') { sp = true; continue; }
      if (sp) gap.add(tok);
      sp = false;
    }
    return list.map((i, at) => {
      const t = P.tn[i];
      let script = false;
      for (let c = t.node.parentNode, hop = 0; c && hop < 64; c = c.parentNode, hop++) {
        const tag = tagOf(c);
        if (tag === 'SUP' || tag === 'SUB') { script = tag === 'SUP' ? 'sup' : 'sub'; break; }
        if (c === u) break;
      }
      return { text: (at > 0 && gap.has(i) ? ' ' : '') + t.text, code: !!t.code, script };
    });
  }

  // 單位裡又夾格式（u＝單位元素、list＝它底下的文字節點序號，2 個以上）能不能整個當一個可翻單位（plans/yakuru-inline-nested-unit.md）。
  function nestedHost(P, u, list) {
    const wm = webEngine();
    if (wm !== 'google' && wm !== 'plamo') return -1;
    const under = (n, anc) => { for (let c = n, hop = 0; c && hop < 64; c = c.parentNode, hop++) { if (c === anc) return true; if (c === u) return false; } return false; };
    for (const i of list) {
      const t = P.tn[i];
      if (t.code) return -1;
      if (!WEB_LETTER_RE.test(t.text) && /\p{N}/u.test(t.text)) return -1;
      for (let c = t.node.parentNode, hop = 0; c && hop < 64; c = c.parentNode, hop++) {
        const tag = tagOf(c);
        if (tag === 'SUP' || tag === 'SUB') return -1;
        if (c === u) break;
      }
    }
    if (wm === 'plamo' && nestedSrc(P, list).length > WEB_PLAMO_UNIT_MAX) return -1;
    const notDrawn = (e) => {
      if (attrOfEl(e, 'hidden') !== null) return true;
      const cs = computed(e);
      return !!cs && (cs.display === 'none' || cs.visibility === 'hidden');
    };
    const own = new Set(list.map((i) => P.tn[i].node));
    let link = null;
    let links = 0;
    let seen = 0;
    const stack = [u];
    while (stack.length) {
      const e = stack.pop();
      if (e.nodeType === 3) {
        if (!own.has(e) && /\S/.test(String(e.nodeValue || ''))) return -1;
        continue;
      }
      if (e.nodeType !== 1) continue;
      if (++seen > WEB_INLINE_SCAN_MAX) return -1;
      const tag = tagOf(e);
      if (WEB_NO_RENDER.has(tag)) continue;
      if (e !== u) {
        if (notDrawn(e)) continue;
        if (WEB_NEST_VISUAL.has(tag) || webIconClass(attrOfEl(e, 'class'))) return -1;
        for (const which of ['::before', '::after']) {
          const content = pseudoContent(e, which);
          if (content !== 'none' && content !== 'normal') return -1;
        }
        if (isLinkEl(e)) { links++; link = e; }
      }
      const sub = e.childNodes || [];
      for (let i = sub.length - 1; i >= 0; i--) stack.push(sub[i]);
    }
    if (links > 1) return -1;
    const letters = (i) => (P.tn[i].text.match(/\p{L}/gu) || []).length;
    const inLink = (i) => !!link && under(P.tn[i].node, link);
    let total = 0;
    let linked = 0;
    for (const i of list) { total += letters(i); if (inLink(i)) linked += letters(i); }
    const pick = (cands) => {
      let best = -1;
      let most = 0;
      for (const i of cands) { const c = letters(i); if (c > most) { best = i; most = c; } }
      return best;
    };
    if (link && linked * 2 <= total) return -1;
    const host = pick(link ? list.filter(inLink) : list);
    if (host === -1) return -1;
    const hostNode = P.tn[host].node;
    for (const i of list) {
      if (i === host) continue;
      for (let c = P.tn[i].node.parentNode, hop = 0; c && c !== u && hop < 64; c = c.parentNode, hop++) {
        if (under(hostNode, c)) break;
        if (ownBox(c)) return -1;
      }
    }
    return host;
  }

  function ownBox(e) {
    const cs = computed(e);
    if (!cs) return true;
    const val = (v) => String(v === undefined || v === null ? '' : v).trim();
    const bg = val(cs.backgroundColor);
    if (bg !== '' && bg !== 'transparent' && !/^rgba\([^)]*,\s*0\)$/.test(bg)) return true;
    const img = val(cs.backgroundImage);
    if (img !== '' && img !== 'none') return true;
    for (const side of ['Top', 'Right', 'Bottom', 'Left']) {
      const w = parseFloat(val(cs[`border${side}Width`]));
      const st = val(cs[`border${side}Style`]);
      if (w > 0 && st !== 'none' && st !== 'hidden') return true;
      if (parseFloat(val(cs[`padding${side}`])) > 0) return true;
    }
    return false;
  }

  function nestedSrc(P, list) {
    const set = new Set(list);
    let out = '';
    let gap = false;
    for (const tok of P.tmpl || []) {
      if (typeof tok !== 'number') { gap = true; continue; }
      if (set.has(tok)) {
        if (gap && out) out += ' ';
        out += P.tn[tok].text;
      }
      gap = false;
    }
    return normalizeWebText(out);
  }

  function inlineFiller(c, depth = 0) {
    const cs = computed(c);
    if (!cs) return '';
    const d = String(cs.display || '').trim();
    const tag = tagOf(c);
    const touchy = (e, t) => WEB_INLINE_NO_MOVE.has(t) || t.indexOf('-') !== -1 || !!openRoot(e);
    if (touchy(c, tag)) return '';
    if (d === 'none') {
      const stack = Array.from(c.children || []);
      for (let seen = 0; stack.length; seen++) {
        if (seen >= WEB_INLINE_SCAN_MAX) return '';
        const e = stack.pop();
        if (touchy(e, tagOf(e))) return '';
        const sub = e.children || [];
        for (let i = 0; i < sub.length; i++) stack.push(sub[i]);
      }
      return 'hidden';
    }
    if (d !== 'inline') return '';
    const ce = attrOfEl(c, 'contenteditable');
    if (ce !== null && String(ce).toLowerCase() !== 'false') return '';
    const sub = Array.from(c.children || []);
    if (sub.length) {
      const wm = webEngine();
      if ((wm !== 'google' && wm !== 'plamo') || depth >= WEB_INLINE_BOX_DEPTH || sub.some((e) => inlineFiller(e, depth + 1) !== 'blank')) return '';
    }
    const text = textsIn(c).map(srcOf).join('');
    if (text === '' || /\S/.test(text)) return '';
    for (const which of ['::before', '::after']) {
      const content = pseudoContent(c, which);
      if (content !== 'none' && content !== 'normal') return '';
    }
    const val = (v) => String(v === undefined || v === null ? '' : v).trim();
    const deco = val(cs.textDecorationLine);
    if (deco !== '' && deco !== 'none') return '';
    const bg = val(cs.backgroundColor);
    if (bg !== '' && bg !== 'transparent' && !/^rgba\([^)]*,\s*0\)$/.test(bg)) return '';
    const img = val(cs.backgroundImage);
    if (img !== '' && img !== 'none') return '';
    for (const side of ['Top', 'Right', 'Bottom', 'Left']) {
      const w = parseFloat(val(cs[`border${side}Width`]));
      const st = val(cs[`border${side}Style`]);
      if (w > 0 && st !== 'none' && st !== 'hidden') return '';
    }
    return 'blank';
  }

  function pullWrap(flow, w) {
    const mine = (x) => x.u !== undefined && w.units.has(x.u);
    let from = flow.findIndex(mine);
    let to = from;
    for (let k = from; k < flow.length; k++) if (mine(flow[k])) to = k;
    if (flow.slice(from, to + 1).some((x) => x.s === undefined && !mine(x))) return null;
    const take = (x, re) => {
      const m = x && x.s !== undefined ? re.exec(x.s) : null;
      if (!m || m[0].trim() === '') return [];
      x.s = m.index ? x.s.slice(0, m.index) : x.s.slice(m[0].length);
      return [{ s: m[0], node: null }];
    };
    const head = take(flow[from - 1], new RegExp(`(?:${WEB_FLAT_OPEN}\\s*){0,${w.open}}(?:${WEB_FLAT_ROUND}${WEB_FLAT_OPEN}\\s*){0,${w.openQ}}$`, 'u'));
    const tail = take(flow[to + 1], new RegExp(`^(?:\\s*${WEB_FLAT_ROUND}${WEB_FLAT_CLOSE}){0,${w.closeQ}}(?:\\s*${WEB_FLAT_CLOSE}){0,${w.close}}`, 'u'));
    const run = [...head, ...flow.slice(from, to + 1), ...tail];
    if (from > 0 && flow[from - 1].s === '') from--;
    if (to + 1 < flow.length && flow[to + 1].s === '') to++;
    flow.splice(from, to - from + 1, { el: w.el });
    return run;
  }

  function layInline(box, flow, els, writes) {
    const { el, kids, a, b, free, fixed, spacers } = box;
    const wordy = [];
    const blank = [];
    for (let k = a; k <= b; k++) if (kids[k].nodeType === 3) (free.has(k) ? wordy : blank).push(kids[k]);
    let wi = 0;
    let bi = 0;
    for (const x of flow) if (x.s !== undefined && /\S/.test(x.s) && wi < wordy.length) x.node = wordy[wi++];
    for (const x of flow) {
      if (x.s === undefined || /\S/.test(x.s)) continue;
      if (bi < blank.length) x.node = blank[bi++];
      else if (wi < wordy.length) x.node = wordy[wi++];
    }
    const make = [];
    const seq = [];
    for (const x of flow) {
      if (x.s === undefined) { seq.push(x.el || els[x.u]); continue; }
      if (x.node) { writes.push([x.node, x.s]); seq.push(x.node); continue; }
      seq.push({ make: make.length });
      make.push(x.s);
    }
    for (; wi < wordy.length; wi++) { writes.push([wordy[wi], '']); seq.push(wordy[wi]); }
    for (; bi < blank.length; bi++) { writes.push([blank[bi], '']); seq.push(blank[bi]); }
    const mid = [];
    let si = 0;
    for (let k = a; k <= b; k++) {
      if (spacers.has(k)) continue;
      mid.push(kids[k].nodeType === 8 || fixed.has(k) ? kids[k] : seq[si++]);
    }
    while (si < seq.length) mid.push(seq[si++]);
    for (const k of spacers) mid.push(kids[k]);
    const still = !make.length && sameList(mid, kids.slice(a, b + 1));
    return { el, kids, from: a, to: b + 1, nodes: mid, make, still };
  }

  function planInline(P, q, r) {
    const n = q.els.length;
    if (!isObj(r) || !Array.isArray(r.flow) || !Array.isArray(r.units) || r.units.length !== n) return null;
    const seen = new Set();
    const flow = [];
    for (const x of r.flow) {
      if (!isObj(x)) return null;
      if (x.u !== undefined) {
        if (!Number.isInteger(x.u) || x.u < 0 || x.u >= n || seen.has(x.u)) return null;
        seen.add(x.u);
        flow.push({ u: x.u });
      } else {
        if (typeof x.s !== 'string' || x.s === '') return null;
        flow.push({ s: x.s, node: null });
      }
    }
    if (seen.size !== n) return null;
    const writes = [];
    const inner = [];
    for (const w of q.wraps) {
      const run = pullWrap(flow, w);
      if (!run) return null;
      inner.push(layInline(w, run, q.els, writes));
    }
    for (const t of [q, ...q.wraps].flatMap((x) => x.blanks)) writes.push([t, '']);
    const { kids, a, b } = q;
    const lead = kids[a].nodeType === 3 ? /^\s*/.exec(srcOf(kids[a]))[0] : '';
    const trail = kids[b].nodeType === 3 ? /\s*$/.exec(srcOf(kids[b]))[0] : '';
    if (lead) { if (flow[0].s !== undefined) flow[0].s = lead + flow[0].s; else flow.unshift({ s: lead, node: null }); }
    if (trail) { const z = flow[flow.length - 1]; if (z.s !== undefined) z.s += trail; else flow.push({ s: trail, node: null }); }
    const main = layInline({ ...q, el: q.box }, flow, q.els, writes);
    for (let k = 0; k < n; k++) {
      if (q.kinds[k] !== 'text') continue;
      const host = q.hosts ? q.hosts[k] : q.unitOf.indexOf(k);
      const t = P.tn[host];
      if (!t) return null;
      const v = String(r.units[k] === undefined || r.units[k] === null ? '' : r.units[k]).trim();
      if (v === '') return null;
      const list = [];
      q.unitOf.forEach((u, i) => { if (u === k) list.push(i); });
      if (list.length === 1) { writes.push([t.node, normalizeWebText(v) === t.text ? null : v]); continue; }
      const same = normalizeWebText(v) === nestedSrc(P, list);
      for (const i of list) writes.push([P.tn[i].node, same ? null : i === host ? v : '']);
    }
    return { boxes: [main, ...inner], writes };
  }

  // 一個元素的搬動紀錄（plans/yakuru-web-backlog4.md 批 2）：orig＝原本的子節點全列；parts＝段落 → 它佔 orig 的 [from, to) 與搬完後的先後，彼此不重疊
  function orderTarget(rec, skip) {
    const out = [];
    let at = 0;
    for (const [P, x] of [...rec.parts].sort((m, n) => m[1].from - n[1].from)) {
      if (P === skip) continue;
      out.push(...rec.orig.slice(at, x.from), ...x.nodes);
      at = x.to;
    }
    return out.concat(rec.orig.slice(at));
  }

  function arrange(parent, target) {
    let moved = 0;
    for (let i = 0; i < target.length; i++) {
      const node = target[i];
      const ref = parent.childNodes[i] || null;
      if (node === ref) continue;
      if (node.parentNode === parent && typeof parent.moveBefore === 'function') {
        try { parent.moveBefore(node, ref); } catch (_) { parent.insertBefore(node, ref); }
      } else {
        parent.insertBefore(node, ref);
      }
      moved++;
    }
    return moved;
  }

  function writeInline(P, r) {
    if (sharesBox(P)) flushMo();
    restoreBox(P);
    if (sharesBox(P) && orderLoose(P.el)) evictOrder(P.el, P);
    const q = inlineEligible(P);
    const inl = r.inl;
    const shared = q.ok ? ordered.get(q.box) : null;
    const held = !!shared;
    let why = '';
    if (!q.ok) why = q.why;
    else if (held && !sharesBox(P)) why = 'busy';
    else if (!isObj(inl) || !sameList(q.els, inl.els) || !sameList(q.unitOf, inl.unitOf) || !sameList(q.tn, inl.tn) || !sameList(q.wraps.map((w) => w.el), inl.wraps)) why = 'changed';
    let plan = why ? null : planInline(P, q, r);
    const main = plan ? plan.boxes[0] : null;
    if (plan && held && !main.still && (q.kids !== shared.orig || [...shared.parts.values()].some((x) => main.from < x.to && x.from < main.to))) { why = 'busy'; plan = null; }
    if (plan && q.wraps.some((w) => ordered.has(w.el))) { why = 'busy'; plan = null; }
    if (!plan) { inlineRetreat(P, { stale: 1, why: why || 'plan' }); return false; }
    for (const [node] of plan.writes) {
      const o = owned.get(node);
      if (o && o.P !== P && paras.get(o.P.key) === o.P) {
        P.state = 'failed';
        diag('web-own', { conflict: 1 });
        return false;
      }
    }
    P.res = { text: r.text, segs: null, inl: r };
    P.state = 'done';
    if (isSameWebTranslation(P.text, r.text)) { restoreOwned(P); return false; }
    const touch = plan.writes.map((w) => w[0]);
    const touched = new Set(touch);
    for (const node of P.wrote) if (!touched.has(node)) restoreNode(node, P);
    P.wrote = touch;
    let moved = 0;
    let made = 0;
    let wrote = 0;
    flushMo();
    try {
      for (const [node, val] of plan.writes) {
        const o = owned.get(node);
        const orig = o ? o.orig : srcOf(node);
        if (val === null || val === orig) { if (o) restoreNode(node, o.P); continue; }
        selfWrites.delete(node);
        if (String(node.nodeValue || '') !== val) node.nodeValue = val;
        owned.set(node, { orig, written: val, P, hits: o ? o.hits : 0, t0: o ? o.t0 : 0 });
        wrote++;
      }
      for (const { el, kids, from, to, nodes, make, still } of plan.boxes) {
        if (still) continue;
        const rec = ordered.get(el) || { orig: kids.slice(), applied: [], parts: new Map() };
        const part = { from, to, nodes: [], made: [] };
        for (const val of make) {
          const t = docOf(el).createTextNode(val);
          madeText.add(t);
          part.made.push(t);
        }
        part.nodes = nodes.map((x) => (x.nodeType ? x : part.made[x.make]));
        rec.parts.set(P, part);
        ordered.set(el, rec);
        P.boxes.push(el);
        moved += arrange(el, orderTarget(rec));
        rec.applied = Array.from(el.childNodes);
        made += make.length;
      }
    } catch (e) {
      takeMo();
      let back = true;
      for (const el of P.boxes.splice(0)) back = dropPart(el, P, true) && back;
      if (!back) {
        giveUp(P);
        diag('web-inline', { abort: 1, err: errName(e), undo: 0 });
        return false;
      }
      inlineRetreat(P, { abort: 1, err: errName(e) });
      return false;
    }
    takeMo();
    diag('web-inline', { use: 1, units: q.els.length, moved, made, ...(held ? { shared: 1 } : {}), ...(q.wraps.length ? { flat: q.wraps.length } : {}) });
    return wrote > 0 || moved > 0;
  }

  function errName(e) {
    return String(e && e.name ? e.name : 'Error').slice(0, 40);
  }

  function inlineRetreat(P, data) {
    restoreOwned(P);
    P.noInline = true;
    diag('web-inline', data);
    P.state = 'idle';
    enqueue(P, P.urgent);
  }

  function flushMo() {
    const pending = takeMo();
    if (pending.length) onMutations(pending);
  }

  function dropPart(el, P, midway) {
    if (!midway && ordered.has(el) && ordered.get(el).parts.size > 1) flushMo();
    const rec = ordered.get(el);
    const part = rec ? rec.parts.get(P) : null;
    if (!part) return true;
    if (rec.parts.size === 1) return restoreOrder(el);
    if (!midway && orderLoose(el)) return evictOrder(el, P);
    try {
      for (const n of part.made) if (n.parentNode) n.parentNode.removeChild(n);
      const target = orderTarget(rec, P);
      arrange(el, target);
      if (!sameList(el.childNodes, target)) throw new Error('order');
      rec.parts.delete(P);
      rec.applied = target;
    } catch (_) {
      takeMo();
      return evictOrder(el, P);
    }
    takeMo();
    return true;
  }

  function evictOrder(el, P) {
    const rec = ordered.get(el);
    const ok = restoreOrder(el);
    for (const Q of rec.parts.keys()) {
      if (Q === P) continue;
      removeTr(Q);
      if (Q.state === 'done') Q.state = 'idle';
      if (mo) changedParas.add(Q);
    }
    if (mo && changedParas.size && mutTimer === null) mutTimer = setTimeout(g(mutationTick, 'web-mutation'), WEB_MUTATION_DEBOUNCE_MS);
    return ok;
  }

  function backInOrder(now, own) {
    const mine = new Set(own);
    const have = new Set(now);
    const lead = new Map();
    let group = [];
    for (const n of now) {
      if (!mine.has(n)) { group.push(n); continue; }
      if (group.length) { lead.set(n, group); group = []; }
    }
    return own.filter((n) => have.has(n)).flatMap((n) => [...(lead.get(n) || []), n]).concat(group);
  }

  function restoreOrder(el) {
    const rec = ordered.get(el);
    if (!rec) return true;
    ordered.delete(el);
    flushMo();
    let ok = true;
    try {
      const made = new Set([...rec.parts.values()].flatMap((x) => x.made));
      let target = Array.from(el.childNodes || []).filter((n) => !made.has(n));
      for (const n of made) if (n.parentNode) n.parentNode.removeChild(n);
      if ([...rec.parts.keys()].every((P) => P.join)) {
        for (const x of rec.parts.values()) {
          const own = rec.orig.slice(x.from, x.to);
          const at = own.map((n) => target.indexOf(n)).filter((k) => k !== -1);
          if (!at.length) continue;
          const from = Math.min(...at);
          const to = Math.max(...at) + 1;
          target = [...target.slice(0, from), ...backInOrder(target.slice(from, to), own), ...target.slice(to)];
        }
      } else target = backInOrder(target, rec.orig);
      arrange(el, target);
    } catch (_) {
      ok = false;
    }
    takeMo();
    return ok;
  }

  function inlineTick(P) {
    const now = performance.now();
    let c = inlineFights.get(P.el);
    if (!c || now - c.t0 > WEB_FIGHT_WINDOW_MS) { c = { n: 0, t0: now }; inlineFights.set(P.el, c); }
    c.n++;
    if (c.n < WEB_FIGHT_MAX) return;
    P.noInline = 'fight';
    diag('web-inline', { fight: 1 });
  }

  function xOf(P) {
    if (P.ph) return { text: normalizeWebText(phSrc(P.el)), codeOnly: false, iconOnly: false, src: P.el, tnodes: [], tmpl: [] };
    return extractPara(P.el, P.prefix, P.ctx, P.frag ? P.nodes : null);
  }

  function isWithin(node, anc, stop) {
    for (let n = node; n; n = upOf(n)) {
      if (n === anc) return true;
      if (n === stop) return false;
    }
    return false;
  }

  function langOf(el) {
    let n = el;
    while (n && n.nodeType === 1) {
      const l = attrOfEl(n, 'lang');
      if (l) return l;
      n = upOf(n);
    }
    return '';
  }

  function memoKey(text, marks, kind, keep, frag, units, title) {
    const head = kind ? `${view().targetLang}\u0000K${kind}` : view().targetLang;
    if (units) return `${head}\u0000U\u0000${text}`;
    if (marks) return `${head}\u0000M${Array.isArray(keep) ? keep.join(',') : ''}\u0000${text}`;
    if (frag === true) return `${head}\u0000F\u0000${text}`;
    if (title && webTitleApplies({ text, kind })) return `${head}\u0000T${title}\u0000${text}`;
    return `${head}\u0000${text}`;
  }

  function inPlace() { return view().displayMode === 'translation'; }

  function nodeSendIdx(P) {
    const lang = langOf(P.el);
    const idx = [];
    P.tn.forEach((t, i) => {
      if (t.code || webTextSkipReason(t.text, { minChars: 1, targetLang: view().targetLang, langHint: lang })) return;
      idx.push(i);
    });
    return idx;
  }

  // 文字節點多、但大多是引用編號的 [ ]、數字、上標這類不用送的（英文維基首段常見）→ 不算，改走新格式或逐節點（plans/yakuru-backlog-batch4.md）
  function tooManyNodes(P) {
    return inPlace() && P.tn.length > WEB_MARK_MAX && nodeSendIdx(P).length > WEB_MARK_MAX && !pieceCuts(P);
  }

  // ---- 句段（plans/yakuru-web-sentence-split.md）：僅譯文模式下文字節點超過 WEB_MARK_MAX、送出去會落到逐節點的區塊段落，在排隊那一刻照句尾切成幾段 ----
  function pieceHost(P) {
    return inPlace() && !P.frag && !P.prefix && !P.ph && !P.opt;
  }

  function cutMarked(P) {
    return cutEls.has(P.el) && webEngine() === 'plamo';
  }

  function pieceable(P) {
    return pieceHost(P) && (P.tn.length > WEB_MARK_MAX || cutMarked(P));
  }

  function pieceInfo(P) {
    const el = P.el;
    const kids = (movedKids(el) || Array.from(el.childNodes || [])).filter((k) => !isOwnNode(k));
    const at = new Map();
    kids.forEach((k, i) => at.set(k, i));
    const sups = new Map();
    const info = [];
    for (let i = 0; i < P.tn.length; i++) {
      let c = P.tn[i].node;
      let sup = null;
      for (let hop = 0; c && c.parentNode !== el && hop < 64; hop++) {
        c = c.parentNode;
        if (!sup && c && c.nodeType === 1 && tagOf(c) === 'SUP') sup = c;
      }
      const top = c && c.parentNode === el ? at.get(c) : undefined;
      if (top === undefined || (i && top < info[i - 1].top)) return null;
      info.push({ top, cite: false });
      if (sup) { const l = sups.get(sup); if (l) l.push(i); else sups.set(sup, [i]); }
    }
    for (const list of sups.values()) if (webCiteMark('SUP', list.map((i) => P.tn[i].text))) for (const i of list) info[i].cite = true;
    return { info, kids };
  }

  function pieceCuts(P, stat) {
    return pieceable(P) ? sentenceCuts(P, stat) : null;
  }

  function sentenceCuts(P, stat) {
    const pi = pieceInfo(P);
    return pi ? webSentencePieces(P.tn.map((t) => t.text), P.tmpl, pi.info, stat) : null;
  }

  function pieceWanted(P) {
    return pieceable(P) && !P.skip && byId.get(P.id) === P && (cutMarked(P) || formOf(P).kind === 'nodes');
  }

  function easeOf(P) {
    if (webEngine() !== 'plamo') return null;
    const byText = easeLog.get(P.el);
    const z = byText ? byText.get(P.text) : null;
    if (z && z.gen !== gen) { z.gen = gen; z.alone = false; z.nodes = false; z.again = false; }
    return z || null;
  }

  function easeMark(P, step) {
    let z = easeOf(P);
    if (!z) {
      z = { gen, alone: false, cut: false, sents: false, nodes: false, again: false };
      let byText = easeLog.get(P.el);
      if (!byText) { byText = new Map(); easeLog.set(P.el, byText); }
      byText.set(P.text, z);
    }
    z[step] = true;
  }

  function easeUsed(P, step) {
    const z = easeOf(P);
    return !!z && z[step];
  }

  function easeStep(P) {
    if (webEngine() !== 'plamo') return '';
    if (!(P.provisional && P.provisional.keep)) {
      const kind = formOf(P).kind;
      if (kind === 'plain') {
        if (!P.piece && !P.ph && !P.opt && !easeUsed(P, 'sents') && webSentChunks(P.text, WEB_PLAMO_CHUNK_MAX)) return 'sents';
      } else if (kind !== 'sents') {
        if (pieceHost(P) && !easeUsed(P, 'cut') && sentenceCuts(P)) return 'cut';
        if (kind !== 'nodes') return 'nodes';
      }
    }
    return easeUsed(P, 'again') ? '' : 'again';
  }

  function easePara(P, urgent) {
    P.state = 'idle';
    for (;;) {
      const step = easeStep(P);
      diag('web-ease', { step: step || 'stop' });
      if (!step) return false;
      easeMark(P, step);
      if (step !== 'cut') { enqueue(P, urgent); return true; }
      cutEls.add(P.el);
      if (splitPara(P, urgent)) return true;
      cutEls.delete(P.el);
    }
  }

  function splitPara(P, urgent) {
    const stat = {};
    const segs = pieceCuts(P, stat);
    const pi = segs ? pieceInfo(P) : null;
    const fail = () => {
      if (!P.pieceFail) { P.pieceFail = true; diag('web-piece', { fail: 1 }); }
      return false;
    };
    if (!segs || !pi) return fail();
    const el = P.el;
    const lists = segs.map(([s], i) => {
      const from = i ? pi.info[s].top : 0;
      const to = i < segs.length - 1 ? pi.info[segs[i + 1][0]].top : pi.kids.length;
      return pi.kids.slice(from, to);
    });
    for (let i = 0; i < segs.length; i++) {
      const [s, e] = segs[i];
      const x = extractPara(el, false, P.ctx, lists[i]);
      if (x.tnodes.length !== e - s || x.tnodes.some((t, j) => t.node !== P.tn[s + j].node)) return fail();
    }
    dropPara(P);
    const g = { kids: pi.kids.slice(), ps: new Set() };
    pieceGroups.set(el, g);
    for (const nodes of lists) g.ps.add(register(el, false, P.ctx, { frag: true, piece: true, key: nodes[0], nodes }));
    diag('web-piece', { paras: 1, pieces: segs.length, soft: stat.soft, gap: stat.gap });
    for (const Q of g.ps) if (!Q.skip) enqueue(Q, urgent);
    return true;
  }

  function unpiece(el) {
    const g = pieceGroups.get(el);
    if (!g) return;
    pieceGroups.delete(el);
    for (const Q of g.ps) if (byId.get(Q.id) === Q) dropPara(Q);
  }

  function piecesHold(el) {
    const g = pieceGroups.get(el);
    if (!g || !inPlace()) return false;
    for (const Q of g.ps) if (byId.get(Q.id) !== Q) return false;
    const now = (movedKids(el) || Array.from(el.childNodes || [])).filter((k) => !isOwnNode(k));
    return sameList(now, g.kids);
  }

  function classify(P) {
    const x = xOf(P);
    const w = view().webpage;
    P.text = x.text;
    P.tn = x.tnodes;
    P.tmpl = x.tmpl;
    let why = x.codeOnly ? 'code' : x.iconOnly ? 'icon-font' : webTextSkipReason(x.text, { minChars: w.minChars, targetLang: view().targetLang, langHint: langOf(P.el) });
    if (!why && x.text.length > WEB_ITEM_MAX_CHARS) why = 'too-long';
    if (!why && tooManyNodes(P)) why = 'too-many-nodes';
    if (!why && (foughtEls.has(P.el) || x.tnodes.some((t) => foughtNodes.has(t.node)))) why = 'fight';
    if (!why && (P.ph || P.opt) && !inPlace()) why = 'form';
    if (!why && P.ph && (!phWanted(P.el) || phSkip(P.el) === 'no-translate')) why = 'form';
    if (!why && inEditor(P.el)) why = 'editable';
    P.skip = why || null;
  }

  function register(el, prefix, ctx, c) {
    const frag = !!(c && c.frag);
    const ph = !!(c && c.ph);
    const P = {
      id: `p${++seq}`, el, key: frag ? c.key : el, frag, nodes: frag ? c.nodes.slice() : null, prefix, ctx, text: '', tn: [], tmpl: [],
      skip: null, state: 'idle', urgent: false, trEl: null, wrote: [], ver: 0, split: false, noInline: false, res: null, batch: null,
      ph, opt: ph ? null : optionUp(el), tctx: null, piece: frag && !!c.piece, join: frag && !!c.join, boxes: [],
    };
    paras.set(P.key, P);
    byId.set(P.id, P);
    if (!ph && !P.opt && (frag || !(WEB_BLOCK_TAGS.has(tagOf(el)) || isFrameBody(el)))) ctlParas.add(P);
    classify(P);
    if (P.skip) P.state = 'skip';
    return P;
  }

  function paraAlive(P) {
    return P.frag ? !!P.key && alive(P.key) && upOf(P.key) === P.el : alive(P.el);
  }

  function ioWatch(P) {
    if (!io || P.frag) return false;
    if (!P.opt) { io.observe(P.el); return true; }
    const sel = selectUp(P.opt);
    if (!sel) return false;
    let set = selWatch.get(sel);
    if (!set) { set = new Set(); selWatch.set(sel, set); io.observe(sel); }
    set.add(P);
    return true;
  }

  function ioUnwatch(P) {
    if (!io || P.frag) return;
    try {
      if (!P.opt) { io.unobserve(P.el); return; }
      for (const [sel, set] of selWatch) {
        if (!set.delete(P) || set.size) continue;
        selWatch.delete(sel);
        io.unobserve(sel);
      }
    } catch (_) { }
  }

  function dropPara(P) {
    removeTr(P);
    ioUnwatch(P);
    if (paras.get(P.key) === P) paras.delete(P.key);
    byId.delete(P.id);
    ctlParas.delete(P);
    P.state = 'gone';
  }

  function dropInnerButtons(outer) {
    if (outer.frag || outer.ph || !ctlParas.size) return;
    dropUnder([...kidsOf(outer.el)], outer);
  }

  function dropUnder(stack, keep) {
    while (stack.length) {
      const n = stack.pop();
      const B = paras.get(n);
      if (B && B !== keep && ctlParas.has(B)) dropPara(B);
      if (n.nodeType === 1 && tagOf(n) !== 'IFRAME') { const kids = kidsOf(n); for (let i = 0; i < kids.length; i++) stack.push(kids[i]); }
    }
  }

  function kindOf(P) {
    if (P.ph) return 'label';
    if (!webKindShort(P.text)) return undefined;
    let top = P.tn.length ? upOf(P.tn[0].node) : P.el;
    for (let i = 1; i < P.tn.length && top; i++) while (top && !isWithin(P.tn[i].node, top, P.el)) top = upOf(top);
    const chain = [];
    for (let n = top || P.el; n && n.nodeType === 1 && n !== doc.body && chain.length < WEB_KIND_LEVELS; n = upOf(n)) {
      const tag = tagOf(n);
      chain.push({ tag, role: attrOfEl(n, 'role'), cls: attrOfEl(n, 'class'), label: attrOfEl(n, 'aria-label'), link: tag === 'A' && attrOfEl(n, 'href') !== null });
    }
    return webKindOf({ text: P.text, chain });
  }

  function mustOf(P) {
    return P.tn.map((t) => upOf(t.node) !== P.el || !webMayDrop(t.text));
  }

  function formOf(P, marksOnly) {
    const pk = kindOf(P);
    const item = (it) => { if (pk) it.kind = pk; return it; };
    if (!inPlace() || P.tn.length <= 1) {
      const c = easeUsed(P, 'sents') ? webSentChunks(P.text, WEB_PLAMO_CHUNK_MAX) : null;
      if (c) return { kind: 'sents', tmpl: c.tmpl, items: c.parts.map((text, k) => item({ id: `${P.id}.${k}`, text })) };
      return { kind: 'plain', items: [item({ id: P.id, text: P.text })] };
    }
    let noInl = 'mode';
    if (!P.split && !easeUsed(P, 'nodes')) {
      if (!marksOnly) {
        const q = inlineEligible(P);
        noInl = q.ok ? '' : q.why;
        if (q.ok) {
          const ie = webInlineEncode(P.tmpl, P.tn.map((t) => t.text), q.unitOf);
          if (ie && ie.units === q.els.length && ie.text.length <= WEB_ITEM_MAX_CHARS) {
            const keep = q.kinds.map((x) => x !== 'text');
            const it = { id: P.id, text: ie.text, units: ie.units };
            const asIs = [];
            keep.forEach((k, i) => { if (k) asIs.push(i + 1); });
            if (asIs.length) it.asIs = asIs;
            const f = { kind: 'inline', esc: ie.esc, keep, inl: { els: q.els, unitOf: q.unitOf, tn: q.tn, wraps: q.wraps.map((w) => w.el) }, items: [item(it)] };
            if (q.formula) f.formula = q.formula;
            return f;
          }
          noInl = ie ? 'long' : 'esc';
        }
      }
      const enc = P.tn.length <= WEB_MARK_MAX ? webMarkEncode(P.tmpl, P.tn.map((t) => t.text)) : null;
      if (enc && enc.text.length <= WEB_ITEM_MAX_CHARS) {
        const keep = [];
        mustOf(P).forEach((m, i) => { if (m && WEB_LETTER_RE.test(String(P.tn[i].text))) keep.push(i + 1); });
        return { kind: 'marked', esc: enc.esc, noInl, items: [item({ id: P.id, text: enc.text, marks: enc.marks, keep })] };
      }
    }
    const idx = nodeSendIdx(P);
    const must = mustOf(P);
    const items = idx.map((i) => {
      const t = P.tn[i];
      const it = { id: `${P.id}.${i}`, text: t.text };
      if (!must[i] && WEB_LETTER_RE.test(String(t.text))) it.frag = true;
      return item(it);
    });
    return { kind: 'nodes', idx, noInl, items };
  }

  function manyItems(f) { return f.kind === 'nodes' || f.kind === 'sents'; }

  function memoOf(f) {
    const title = webTitleNow();
    if (manyItems(f)) {
      const out = [];
      for (const it of f.items) {
        const k = memoKey(it.text, 0, it.kind, undefined, it.frag, undefined, title);
        if (!memo.has(k)) return null;
        out.push(memo.get(k));
      }
      return out;
    }
    const it = f.items[0];
    const k = memoKey(it.text, it.marks, it.kind, it.keep, it.frag, it.units, title);
    return memo.has(k) ? memo.get(k) : null;
  }

  function resultOf(P, f, out) {
    if (f.kind === 'plain') return String(out);
    if (f.kind === 'sents') return webMarkJoin(f.tmpl, out.map((s) => String(s).trim()));
    if (f.kind === 'inline') {
      const d = webInlineDecode(out, f.items[0].text, f.esc, f.keep);
      return d ? { flow: d.flow, units: d.units, text: d.text, inl: f.inl } : null;
    }
    const src = P.tn.map((t) => t.text);
    if (f.kind === 'marked') {
      const segs = webMarkDecode(out, src, f.esc, mustOf(P));
      if (segs && P.tn.some((t, i) => {
        if (!t.code) return false;
        const got = normalizeWebText(segs[i]);
        return got !== normalizeWebText(src[i]) && !(got === '' && !WEB_LETTER_RE.test(src[i]));
      })) return null;
      return segs ? { segs } : null;
    }
    const segs = src.slice();
    f.idx.forEach((i, k) => { const v = String(out[k]).trim(); if (v) segs[i] = v; });
    return { segs };
  }

  function applyMemo(P) {
    const f = formOf(P);
    const out = memoOf(f);
    if (out === null) return false;
    const tr = resultOf(P, f, out);
    if (tr === null) return false;
    P.tctx = webTitleCtx(f.items, webTitleNow());
    applyTranslation(P, tr);
    return true;
  }

  function lockPara(P) {
    P.ver++;
    P.skip = 'editable';
    P.state = 'skip';
    diag('web-blank-frame', { locked: 1 });
  }

  function insideMode(P) {
    if (tagOf(P.el) === 'SLOT') return false;
    if (P.prefix || WEB_INSIDE_TAGS.has(tagOf(P.el)) || isLinkEl(P.el) || !P.el.parentNode || isFrameBody(P.el)) return true;
    const ps = computed(upOf(P.el));
    return !!(ps && /flex|grid/.test(String(ps.display || '')));
  }

  function applyPlaceholder(P, text) {
    if (!inPlace()) { removeTr(P); return false; }
    if (xOf(P).text !== P.text) { retranslate(P); return false; }
    P.res = { text, segs: null };
    P.state = 'done';
    const el = P.el;
    const r = phOwned.get(el);
    const cur = attrOfEl(el, 'placeholder');
    const orig = r && cur === r.written ? r.orig : String(cur === null ? '' : cur);
    const val = String(text).trim();
    if (val === '' || isSameWebTranslation(P.text, val)) { restorePh(el); return false; }
    phOwned.set(el, { orig, written: val });
    if (attrOfEl(el, 'placeholder') !== val) el.setAttribute('placeholder', val);
    return true;
  }

  function applyTranslation(P, tr) {
    if (P.provisional) removeTr(P);
    if (inEditor(P.el)) { lockPara(P); return false; }
    if (P.ph) return applyPlaceholder(P, isObj(tr) ? '' : String(tr));
    const flow = isObj(tr) && Array.isArray(tr.flow) ? tr : null;
    const segs = !flow && isObj(tr) && Array.isArray(tr.segs) ? tr.segs : null;
    const text = flow ? String(flow.text) : segs ? webMarkJoin(P.tmpl, segs) : String(tr);
    if (inPlace()) {
      if (!segs && !flow && P.tn.length > 1) {
        removeTr(P);
        P.ver++;
        if (tooManyNodes(P)) { P.skip = 'too-many-nodes'; P.state = 'skip'; return false; }
        P.state = 'idle';
        enqueue(P, false);
        return false;
      }
      const x = xOf(P);
      if (x.text !== P.text || x.tnodes.length !== P.tn.length || x.tnodes.some((t, i) => t.text !== P.tn[i].text)) {
        retranslate(P);
        return false;
      }
      P.tn = x.tnodes;
      P.tmpl = x.tmpl;
      removeTrEl(P);
      if (flow) return writeInline(P, flow);
      P.res = { text, segs: segs || [text] };
      P.state = 'done';
      if (isSameWebTranslation(P.text, text)) { restoreOwned(P); return false; }
      return writeInPlace(P, segs || [text]);
    }
    restoreOwned(P);
    removeTrEl(P);
    P.res = { text, segs: segs || (P.res && P.res.text === text ? P.res.segs : null), inl: flow || (!segs && P.res && P.res.text === text ? P.res.inl : undefined) };
    P.state = 'done';
    if (isSameWebTranslation(P.text, text)) return false;
    const v = view();
    const x = xOf(P);
    const src = x.src;
    const scs = computed(src);
    const inside = P.frag ? true : insideMode(P);
    const el = docOf(P.el).createElement(inside ? 'span' : 'div');
    el.className = 'yakuru-tr';
    el.setAttribute('data-imt-tr', '1');
    el.setAttribute('lang', langTagFor(v.targetLang));
    if (v.targetLang === 'ja') el.style.setProperty('font-family', fontFamilyFor('ja'));
    el.textContent = text;
    const inner = openRoot(P.el) || P.el;
    if (P.frag) {
      const live = P.nodes.filter((k) => upOf(k) === P.el);
      const last = live[live.length - 1];
      const color = src !== P.el ? trColorFor(src, scs, P.el) : '';
      if (color) el.style.setProperty('color', color);
      if (last && last.parentNode) slotLike(el, last);
      (last && last.parentNode ? last.parentNode : inner).insertBefore(el, last ? last.nextSibling : null);
    } else if (!inside) {
      const cs = computed(P.el);
      for (const [k, prop] of WEB_TR_COPY_STYLES) {
        if (k === 'color') continue;
        const from = k === 'textAlign' ? cs : scs;
        const val = from && from[k] ? String(from[k]) : '';
        if (val) el.style.setProperty(prop, val);
      }
      const color = trColorFor(src, scs, upOf(P.el));
      if (color) el.style.setProperty('color', color);
      slotLike(el, P.el);
      P.el.insertAdjacentElement('afterend', el);
    } else {
      const color = src !== P.el ? trColorFor(src, scs, P.el) : '';
      if (color) el.style.setProperty('color', color);
      if (P.prefix) {
        const kids = kidsOf(P.el);
        let before = null;
        for (let i = 0; i < kids.length; i++) if (kids[i].nodeType === 1 && isBlockish(kids[i])) { before = kids[i]; break; }
        if (before && before.parentNode) slotLike(el, before);
        (before && before.parentNode ? before.parentNode : inner).insertBefore(el, before);
      } else {
        inner.appendChild(el);
      }
    }
    P.trEl = el;
    styleRoot(el);
    return true;
  }

  function writeInPlace(P, segs) {
    for (const t of P.tn) {
      const r = owned.get(t.node);
      if (r && r.P !== P && paras.get(r.P.key) === r.P) {
        P.state = 'failed';
        diag('web-own', { conflict: 1 });
        return false;
      }
    }
    const keep = new Set(P.tn.map((t) => t.node));
    for (const n of P.wrote) if (!keep.has(n)) restoreNode(n, P);
    if (P.opt) pinOption(P.opt, P);
    let wrote = 0;
    const fin = P.tn.map((t, i) => {
      const s = segs[i] === undefined || segs[i] === null ? '' : String(segs[i]).trim();
      if (s !== '') return s;
      return WEB_LETTER_RE.test(t.text) ? '' : t.text;
    });
    const near = (i, d) => {
      for (let j = i + d; j >= 0 && j < fin.length; j += d) if (fin[j] !== '') return fin[j];
      return '';
    };
    P.tn.forEach((t, i) => {
      const node = t.node;
      const r = owned.get(node);
      const orig = r ? r.orig : srcOf(node);
      const seg = segs[i] === undefined || segs[i] === null ? '' : String(segs[i]);
      let val = orig;
      if (fin[i] === '') {
        const pv = near(i, -1);
        const nx = near(i, 1);
        val = pv && nx && /^\s|\s$/.test(orig) && !webTightEdge(pv, nx) ? ' ' : '';
      } else if (seg !== '' && normalizeWebText(seg) !== t.text) {
        let lead = /^\s*/.exec(orig)[0];
        let trail = /\s*$/.exec(orig.slice(lead.length))[0];
        if (lead && webTightEdge(near(i, -1), fin[i])) lead = '';
        if (trail && webTightEdge(fin[i], near(i, 1))) trail = '';
        val = lead + seg + trail;
      }
      if (val === orig) {
        if (r) restoreNode(node, r.P);
        return;
      }
      selfWrites.delete(node);
      if (String(node.nodeValue || '') !== val) node.nodeValue = val;
      owned.set(node, { orig, written: val, P, hits: r ? r.hits : 0, t0: r ? r.t0 : 0 });
      wrote++;
    });
    P.wrote = P.tn.map((t) => t.node);
    if (P.opt && !P.wrote.some((n) => owned.has(n))) unpinOption(P.opt, P);
    return wrote > 0;
  }

  function restoreNode(node, P) {
    const r = owned.get(node);
    if (!r || (P && r.P !== P)) return;
    owned.delete(node);
    if (String(node.nodeValue || '') !== r.written) return;
    selfWrites.set(node, r.orig);
    try { node.nodeValue = r.orig; } catch (_) { }
  }

  function restoreBox(P) {
    for (const el of P.boxes.splice(0)) dropPart(el, P);
  }

  function restoreOwned(P) {
    restoreBox(P);
    for (const n of P.wrote) restoreNode(n, P);
    P.wrote = [];
    if (P.opt) unpinOption(P.opt, P);
    if (P.ph) restorePh(P.el);
  }

  function removeTrEl(P) {
    if (!P.trEl) return;
    try { P.trEl.remove(); } catch (_) { }
    P.trEl = null;
  }

  function removeTr(P) {
    removeTrEl(P);
    restoreOwned(P);
    if (P.provisional) { P.res = P.provisional.res; P.provisional = null; }
  }

  function isLinkEl(n) {
    const tag = tagOf(n);
    return tag === 'BUTTON' || (tag === 'A' && attrOfEl(n, 'href') !== null);
  }

  function trColorFor(src, scs, host) {
    const srcColor = scs && scs.color ? String(scs.color) : '';
    const hcs = computed(host);
    const inherited = hcs && hcs.color ? String(hcs.color) : '';
    if (!srcColor || srcColor === inherited) return '';
    let ownBg = false;
    for (let n = src; n && n !== host && n.nodeType === 1 && !ownBg; n = upOf(n)) {
      const cs = computed(n);
      ownBg = !!cs && ((!!cs.backgroundColor && !isTransparentColor(cs.backgroundColor))
        || (!!cs.backgroundImage && String(cs.backgroundImage) !== 'none'));
    }
    return shouldCopyTrColor(srcColor, backdropOf(host, src), inherited, ownBg) ? srcColor : '';
  }

  function backdropOf(el, ref) {
    const layers = [];
    let base = [255, 255, 255];
    const isPos = (cs) => !!cs && /^(absolute|fixed)$/.test(String(cs.position || ''));
    let path = null;
    let textPos = false;
    if (ref && ref !== el) {
      for (let c = ref; c && upOf(c); c = upOf(c)) {
        if (isPos(computed(c))) textPos = true;
        if (upOf(c) === el) { path = c; break; }
      }
      if (!path) textPos = false;
    }
    let level = 0;
    for (let n = el; n && n.nodeType === 1; path = n, n = upOf(n), level++) {
      const cs = computed(n);
      if (!cs) continue;
      if (cs.backgroundImage && String(cs.backgroundImage) !== 'none') return null;
      if (ref && level < WEB_BACKDROP_LEVELS && mediaUnder(n, path, ref, textPos)) return null;
      if (isPos(cs)) textPos = true;
      const bg = cs.backgroundColor ? String(cs.backgroundColor) : '';
      if (!bg || isTransparentColor(bg)) continue;
      const c = webColorRgba(bg);
      if (!c) return null;
      if (c[3] >= 1) { base = c.slice(0, 3); break; }
      layers.push(c);
    }
    for (let i = layers.length - 1; i >= 0; i--) {
      const [r, g, b, a] = layers[i];
      base = [r * a + base[0] * (1 - a), g * a + base[1] * (1 - a), b * a + base[2] * (1 - a)];
    }
    return `rgb(${base.map((x) => Math.round(x)).join(', ')})`;
  }

  function mediaUnder(n, path, ref, textPos) {
    if (docOf(n) !== docOf(ref)) return false;
    let r = null;
    try { r = ref.getBoundingClientRect(); } catch (_) { r = null; }
    if (!r || !(r.width > 0) || !(r.height > 0)) return false;
    let budget = 60;
    const covers = (e) => {
      let m = null;
      try { m = e.getBoundingClientRect(); } catch (_) { m = null; }
      return !!m && m.width > 0 && m.height > 0 && m.left <= r.left + 1 && m.right >= r.right - 1 && m.top <= r.top + 1 && m.bottom >= r.bottom - 1;
    };
    const walk = (e, depth, pos) => {
      if (--budget < 0 || isOwnNode(e)) return false;
      const cs = computed(e);
      if (!cs || cs.display === 'none' || cs.visibility === 'hidden') return false;
      const p = pos || /^(absolute|fixed)$/.test(String(cs.position || ''));
      if (WEB_BACKDROP_MEDIA.has(tagOf(e))) return (p || textPos) && covers(e);
      if (depth >= 3) return false;
      const kids = e.children || [];
      for (let i = 0; i < kids.length && i < 20; i++) if (walk(kids[i], depth + 1, p)) return true;
      return false;
    };
    const kids = n.children || [];
    for (let i = 0; i < kids.length && i < 30; i++) if (kids[i] !== path && walk(kids[i], 1, false)) return true;
    return false;
  }

  function injectStyle() {
    if (doc.getElementById(WEB_STYLE_ID)) return;
    const st = doc.createElement('style');
    st.id = WEB_STYLE_ID;
    st.textContent = WEB_PAGE_CSS;
    (doc.head || doc.documentElement).appendChild(st);
  }

  function sweepPage() {
    let removed = 0;
    for (const el of [...ordered.keys()]) restoreOrder(el);
    for (const [node, r] of [...owned]) {
      owned.delete(node);
      if (String(node.nodeValue || '') === r.written) { try { node.nodeValue = r.orig; } catch (_) { } }
    }
    try {
      for (const el of Array.from(doc.querySelectorAll('[data-imt-tr]'))) { if (attrOfEl(el, 'data-imt-tr') === 'chat') continue; el.remove(); removed++; }
    } catch (_) { }
    const st = doc.getElementById(WEB_STYLE_ID);
    if (st) st.remove();
    for (const [sr, rst] of [...rootStyles]) {
      try {
        for (const el of Array.from(sr.querySelectorAll('[data-imt-tr]'))) { if (attrOfEl(el, 'data-imt-tr') === 'chat') continue; el.remove(); removed++; }
        rst.remove();
      } catch (_) { }
    }
    rootStyles.clear();
    for (const rec of frameDocs.values()) {
      try {
        for (const el of Array.from(rec.doc.querySelectorAll('[data-imt-tr]'))) { if (attrOfEl(el, 'data-imt-tr') === 'chat') continue; el.remove(); removed++; }
        for (const st of Array.from(rec.doc.querySelectorAll(`#${WEB_STYLE_ID}`))) st.remove();
      } catch (_) { }
    }
    for (const opt of [...pins.keys()]) unpinOption(opt, null);
    return removed;
  }

  function inViewport(rect) {
    const h = finiteOr(win.innerHeight, 0);
    return !!rect && h > 0 && rect.top < h && rect.bottom > 0;
  }

  function inViewportOf(el, rect) {
    const d = el && rect ? el.ownerDocument : null;
    if (!d || isMain(d)) return inViewport(rect);
    const fe = frameElOf(d);
    let fr = null;
    try { fr = fe ? fe.getBoundingClientRect() : null; } catch (_) { fr = null; }
    if (!fr) return inViewport(rect);
    const dy = finiteOr(fr.top, 0) + finiteOr(fe.clientTop, 0);
    return inViewport({ top: rect.top + dy, bottom: rect.bottom + dy });
  }

  function enqueue(P, urgent) {
    if (pieceWanted(P) && splitPara(P, urgent)) return;
    if (applyMemo(P)) return;
    P.state = 'queued';
    P.urgent = !!urgent;
    queue.push(P);
    scheduleFlush();
  }

  function scheduleFlush() {
    if (flushTimer !== null) return;
    flushTimer = setTimeout(g(() => {
      flushTimer = null;
      flushQueue();
    }, 'web-flush'), WEB_QUEUE_DEBOUNCE_MS);
  }

  function flushQueue() {
    if (state !== 'on' || halted) return;
    const list = queue.filter((P) => P.state === 'queued');
    queue = [];
    const items = [];
    for (const P of list) {
      if (pieceWanted(P) && splitPara(P, P.urgent)) continue;
      if (applyMemo(P)) continue;
      const f = formOf(P);
      items.push({ id: P.id, chars: f.items.reduce((n, it) => n + it.text.length, 0), n: f.items.length,
        marks: f.items.reduce((n, it) => n + (it.marks || 0), 0), units: f.items.reduce((n, it) => n + (it.units || 0), 0), urgent: P.urgent, alone: easeUsed(P, 'alone') });
    }
    if (items.length) {
      const plan = planWebBatches(items);
      for (const id of plan.skipped) {
        const P = byId.get(id);
        if (P) P.state = 'skip';
      }
      const urgentBatches = plan.batches.filter((b) => b.urgent);
      const normal = plan.batches.filter((b) => !b.urgent);
      batchQueue = [...urgentBatches, ...batchQueue, ...normal];
    }
    pump();
  }

  function parkDetached(P) {
    if (P.provisional) removeTr(P);
    P.state = 'idle';
    P.batch = null;
    if (io && !P.frag) {
      try { ioUnwatch(P); ioWatch(P); } catch (_) { }
    }
  }

  function pump() {
    if (state !== 'on' || halted) { refreshBall(); return; }
    while (batchQueue.length && inflight.size < inflightLimit()) {
      if (budget.paused()) {
        for (const Q of paras.values()) if (Q.provisional && Q.provisional.rec === null) dropProvisional(Q);
        if (!pausedNotified) {
          pausedNotified = true;
          diag('web-budget', { paused: true, used: budget.used(), waiting: batchQueue.length });
          showBubble('webBudgetPaused');
          frameNote('paused', '');
        }
        break;
      }
      const b = batchQueue.shift();
      const ps = [];
      for (const id of b.ids) {
        const P = byId.get(id);
        if (!P || P.state !== 'queued') continue;
        if (!paraAlive(P)) { parkDetached(P); continue; }
        if (inEditor(P.el)) { lockPara(P); continue; }
        if (xOf(P).text !== P.text) { P.state = 'idle'; retranslate(P); continue; }
        ps.push(P);
      }
      if (ps.length) sendBatch(ps, b.urgent, b.attempt || 0);
    }
    refreshBall();
  }

  function sendBatch(ps, urgent, attempt) {
    ensureSender();
    const items = [];
    const sent = [];
    const live = [];
    let forms = ps.map((P) => formOf(P));
    if (forms.some((f) => f.kind === 'marked') && forms.some((f) => f.kind === 'inline')) forms = ps.map((P, i) => (forms[i].kind === 'inline' ? formOf(P, true) : forms[i]));
    const inl = { send: 0, units: 0, skip: {} };
    const titleOn = webTitleActive();
    const pageTitle = titleOn ? webTitleNow() : '';
    for (let pi = 0; pi < ps.length; pi++) {
      const P = ps[pi];
      const f = forms[pi];
      if (!f.items.length) { applyTranslation(P, resultOf(P, f, [])); continue; }
      if (f.kind === 'inline') {
        inl.send++;
        inl.units += f.items[0].units;
        if (f.formula) inl.formula = (inl.formula || 0) + f.formula;
      }
      else if (f.noInl && f.noInl !== 'mode') inl.skip[f.noInl] = (inl.skip[f.noInl] || 0) + 1;
      sent.push({ P, f, at: items.length, ver: P.ver, mode: view().displayMode, text: P.text, nodes: P.tn.map((t) => t.node), segs: P.tn.map((t) => t.text),
        titled: titleOn && f.items.some(webTitleApplies) });
      for (const it of f.items) {
        const o = it.units ? { id: it.id, text: it.text, units: it.units } : it.marks ? { id: it.id, text: it.text, marks: it.marks, keep: it.keep } : { id: it.id, text: it.text };
        if (it.units && Array.isArray(it.asIs) && it.asIs.length) o.asIs = it.asIs.slice();
        if (it.kind) o.kind = it.kind;
        if (it.frag === true && !it.marks) o.frag = true;
        items.push(o);
      }
      live.push(P);
    }
    if (!items.length) return;
    if (inl.send || Object.keys(inl.skip).length) diag('web-inline', inl);
    const chars = items.reduce((n, it) => n + it.text.length, 0);
    const rec = { gen, ps: live, sent, items, urgent, attempt, chars, t0: performance.now(), handle: null, pageTitle, titleOn, titleRound: titleRounds,
      model: view().webpageModel, engine: webEngine() };
    for (const P of live) {
      P.state = 'sending';
      P.batch = rec;
      if (P.provisional && P.provisional.rec === null) { P.provisional.rec = rec; P.provisional.attempt = -1; }
      ioUnwatch(P);
    }
    inflight.add(rec);
    budget.add(sent.reduce((n, s) => (s.P.provisional && s.P.provisional.keep ? n : n + s.f.items.reduce((m, it) => m + it.text.length, 0)), 0));
    frameNote();
    const body = { items, targetLang: view().targetLang };
    if (pageTitle) body.pageTitle = pageTitle;
    if (titleOn && pageTitle.length !== titleDiagLen) { titleDiagLen = pageTitle.length; diag('web-title', { len: pageTitle.length }); }
    rec.handle = sender.send(body, { urgent, onProgress: g((p) => onBatchProgress(rec, p), 'web-batch-progress') });
    rec.handle.promise.then(g((res) => onBatchDone(rec, res), 'web-batch-done'), g((err) => onBatchFail(rec, err), 'web-batch-fail'));
  }

  function onBatchProgress(rec, p) {
    if (rec.gen !== gen || state !== 'on' || !inflight.has(rec)) return;
    const texts = new Map(p.items.map((it) => [it.id, it.text]));
    for (const s of rec.sent) {
      const P = s.P;
      if (manyItems(s.f) || s.f.kind === 'inline' || P.ph) continue;
      if (P.provisional && P.provisional.keep) continue;
      const prov = P.provisional && P.provisional.rec === rec ? P.provisional : null;
      if ((prov && prov.attempt === p.attempt) || byId.get(P.id) !== P || P.batch !== rec || P.state !== 'sending') continue;
      const text = texts.get(s.f.items[0].id);
      if (text === undefined) continue;
      if (s.mode !== view().displayMode || s.ver !== P.ver || !paraAlive(P)) continue;
      const tr = resultOf(P, s.f, text);
      if (tr === null) continue;
      if (prov) retractProvisional(P);
      const x = xOf(P);
      if (x.text !== s.text || !sameNodes(x.tnodes, s.nodes)) continue;
      const res = P.res;
      applyTranslation(P, tr);
      if (P.state !== 'done') { removeTr(P); P.res = res; P.state = 'sending'; continue; }
      P.state = 'sending';
      P.provisional = { rec, attempt: p.attempt, res };
    }
  }

  function retractProvisional(P) {
    if (P.provisional) removeTr(P);
  }

  function keepBack(P) {
    P.provisional = null;
    P.batch = null;
    P.state = 'done';
  }

  function dropProvisional(P) {
    if (!P.provisional) return;
    if (P.provisional.keep) keepBack(P);
    else retractProvisional(P);
  }

  function retractBatch(rec) {
    for (const P of rec.ps) if (P.provisional && P.provisional.rec === rec) dropProvisional(P);
  }

  function carryBatch(rec) {
    for (const P of rec.ps) if (P.provisional && P.provisional.rec === rec) P.provisional.rec = null;
  }

  function remember(rec, out) {
    for (const s of rec.sent) {
      s.f.items.forEach((it, k) => {
        const o = out[s.at + k];
        if (!o || o.fallback) return;
        if (it.marks && !webMarkDecode(o.text, s.segs, s.f.esc, [])) return;
        if (it.units && (o.inline !== true || !webInlineDecode(o.text, it.text, s.f.esc))) return;
        memo.set(memoKey(it.text, it.marks, it.kind, it.keep, it.frag, it.units, rec.pageTitle), o.text);
      });
    }
  }

  function sameNodes(tn, nodes) {
    return tn.length === nodes.length && tn.every((t, i) => t.node === nodes[i]);
  }

  function onBatchDone(rec, res) {
    inflight.delete(rec);
    const out = matchWebItems(rec.items, res && res.items);
    const fb = fallbackEngineOf(res);
    noteBatchEngine(rec, fb);
    const sameGen = memoMixed || (rec.model === memoModel && (memoEngine === undefined || (fb || rec.model) === memoEngine));
    if (out && sameGen) remember(rec, out);
    if (rec.gen !== gen || state !== 'on') return;
    if (checkNav()) return;
    if (!out) {
      failBatch(rec, 'mismatch');
      pump();
      return;
    }
    let written = 0;
    let stale = 0;
    let markFail = 0;
    let nodesFail = 0;
    let inlineFail = 0;
    if (res && res.noInline === true) setInlineOff('server');
    else if (rec.sent.some((s) => s.f.kind === 'inline' && !out[s.at].fallback && out[s.at].inline !== true)) setInlineOff('old-server');
    for (const s of rec.sent) {
      const P = s.P;
      if (P.provisional && P.provisional.rec === rec && !P.provisional.keep) retractProvisional(P);
      if (byId.get(P.id) !== P || P.batch !== rec || P.state !== 'sending') { stale++; continue; }
      P.batch = null;
      const outs = out.slice(s.at, s.at + s.f.items.length);
      if (s.mode !== view().displayMode || s.ver !== P.ver) { stale++; P.state = 'idle'; retranslate(P); continue; }
      if (!paraAlive(P)) { dropPara(P); stale++; continue; }
      const x = xOf(P);
      if (x.text !== s.text || !sameNodes(x.tnodes, s.nodes)) { stale++; P.state = 'idle'; retranslate(P); continue; }
      P.tctx = s.titled ? rec.pageTitle : null;
      if (webEngine() === 'plamo' && outs.some((o) => o.slow)) { if (!easePara(P, P.urgent)) P.state = 'failed'; continue; }
      if (s.f.kind === 'inline') {
        const tr = outs[0].fallback || outs[0].inline !== true ? null : resultOf(P, s.f, outs[0].text);
        if (!tr) { inlineFail++; if (!inlineOff) P.noInline = true; P.state = 'idle'; enqueue(P, P.urgent); continue; }
        if (applyTranslation(P, tr)) written++;
        continue;
      }
      if (s.f.kind === 'marked') {
        const tr = outs[0].fallback ? null : resultOf(P, s.f, outs[0].text);
        if (!tr) { markFail++; P.split = true; P.state = 'idle'; enqueue(P, P.urgent); continue; }
        if (applyTranslation(P, tr)) written++;
        continue;
      }
      if (outs.some((o) => o.fallback)) { if (s.f.kind === 'nodes') nodesFail++; P.state = 'failed'; continue; }
      const tr = resultOf(P, s.f, manyItems(s.f) ? outs.map((o) => o.text) : outs[0].text);
      if (applyTranslation(P, tr)) written++;
    }
    for (const s of rec.sent) if (s.P.provisional && s.P.provisional.keep && s.P.provisional.rec === rec) keepBack(s.P);
    if (rec.titleOn && titleRounds > rec.titleRound && !titleCapped && titleSeen !== rec.pageTitle) {
      for (const s of rec.sent) if (s.titled) titleResendIfStale(s.P, titleSeen);
    }
    extendActiveSite();
    diag('web-batch', { ok: true, items: rec.items.length, written, stale, chars: rec.chars, ms: Math.round(performance.now() - rec.t0), via: res && res.via, cached: !!(res && res.cached === true) });
    if (markFail || nodesFail) diag('web-mark', { fail: markFail, nodesFail });
    if (inlineFail) diag('web-inline', { fail: inlineFail });
    pump();
  }

  function setInlineOff(why) {
    if (inlineOff) return;
    inlineOff = why;
    diag('web-inline', { inlineOff: why });
  }

  function failBatch(rec, why, quiet) {
    retractBatch(rec);
    for (const P of rec.ps) {
      if (P.batch === rec) {
        P.batch = null;
        if (P.state === 'sending') P.state = 'failed';
      }
    }
    if (!quiet) diag('web-batch', { ok: false, items: rec.items.length, reason: why });
  }

  function onBatchFail(rec, err) {
    inflight.delete(rec);
    if (rec.gen !== gen || state !== 'on') return;
    const e = isObj(err) ? err : { kind: 'network' };
    if (e.kind === 'abort') { retractBatch(rec); return; }
    const parts = errorParts(e);
    const cls = classifyWebError(e);
    if (cls === 'stop') {
      const reason = webStopReasonOf(e) || 'unreachable';
      const now = view().webpageModel;
      retractBatch(rec);
      if (now && now !== rec.model && MODEL_STOP_REASONS.indexOf(reason) !== -1) {
        for (const P of rec.ps) if (P.batch === rec) { P.batch = null; P.state = 'idle'; enqueue(P, rec.urgent); }
        refreshBall();
        return;
      }
      haltModel = rec.model;
      halt(reason, parts);
      return;
    }
    let delay = null;
    const easing = cls === 'retry' && rec.engine === 'plamo' && webEngine() === 'plamo';
    const goAlone = (P) => rec.sent.length > 1 && !easeUsed(P, 'alone');
    if (easing) {
      if (rec.ps.some((P) => P.batch === rec && (goAlone(P) || easeStep(P)))) delay = RETRY_DELAY_MS;
    } else if (cls === 'retry' && rec.attempt < WEB_RETRY_MAX) delay = RETRY_DELAY_MS;
    else if (cls === 'backoff') delay = backoffDelay(rec.attempt + 1, Math.random);
    if (delay !== null) {
      carryBatch(rec);
      diag('web-batch', { ok: false, items: rec.items.length, kind: parts.kind, status: parts.status, code: parts.code, action: cls, delayMs: delay });
      const myGen = gen;
      for (const P of rec.ps) if (P.batch === rec) P.state = 'waiting';
      const h = setTimeout(g(() => {
        retryTimers.delete(h);
        if (myGen !== gen || state !== 'on' || halted) return;
        const ps = [];
        for (const P of rec.ps) {
          if (P.batch !== rec || P.state !== 'waiting') continue;
          if (!paraAlive(P)) { parkDetached(P); continue; }
          ps.push(P);
        }
        for (const P of ps) { P.state = 'queued'; P.batch = null; }
        if (easing && webEngine() === 'plamo') easeBatch(ps, rec, goAlone);
        else if (ps.length) {
          const chars = ps.reduce((n, P) => n + P.text.length, 0);
          batchQueue.unshift({ ids: ps.map((P) => P.id), chars, urgent: rec.urgent, attempt: rec.attempt + 1 });
        }
        pump();
      }, 'web-retry'), delay);
      retryTimers.add(h);
      refreshBall();
      return;
    }
    if (shouldSplitWebBatch(e, rec.sent.length)) {
      if (checkNav()) return;
      carryBatch(rec);
      const singles = [];
      for (const s of rec.sent) {
        const P = s.P;
        if (P.batch !== rec || P.state !== 'sending') continue;
        P.batch = null;
        if (!paraAlive(P)) { parkDetached(P); continue; }
        if (xOf(P).text !== s.text) {
          P.state = 'idle';
          retranslate(P);
          continue;
        }
        if (applyMemo(P)) continue;
        P.state = 'queued';
        singles.push({ ids: [P.id], chars: s.f.items.reduce((n, it) => n + it.text.length, 0), urgent: rec.urgent, attempt: 0 });
      }
      diag('web-batch', { ok: false, items: rec.items.length, kind: parts.kind, status: parts.status, code: parts.code, action: 'split', splitCount: singles.length });
      batchQueue.unshift(...singles);
      pump();
      return;
    }
    diag('web-batch', { ok: false, items: rec.items.length, kind: parts.kind, status: parts.status, code: parts.code, action: 'skip' });
    failBatch(rec, 'error', true);
    pump();
  }

  function easeBatch(ps, rec, goAlone) {
    const singles = [];
    for (const P of ps) {
      if (xOf(P).text !== P.text) { P.state = 'idle'; retranslate(P); continue; }
      if (goAlone(P)) {
        easeMark(P, 'alone');
        if (applyMemo(P)) continue;
        singles.push({ ids: [P.id], chars: P.text.length, urgent: rec.urgent, attempt: 0 });
      } else if (!easePara(P, rec.urgent)) {
        P.state = 'failed';
        dropProvisional(P);
      }
    }
    batchQueue.unshift(...singles);
  }

  function halt(reason, parts) {
    halted = reason;
    haltCut = [...paras.values()].filter((P) => P.state === 'sending' || P.state === 'queued' || P.state === 'waiting');
    abortInflight();
    for (const P of paras.values()) if (P.provisional) dropProvisional(P);
    clearQueues();
    disconnectObservers();
    unlistenAll(activeListeners);
    diag('web-stop', { reason, status: parts ? parts.status : 0, code: parts ? parts.code : '' });
    sessEnd();
    frameNote('halted', String(reason || ''));
    showBubble(webStopMessageKey(reason) || 'serverDown');
    refreshBall();
  }

  // 停止後這個用途的模型換了（plans/yakuru-settings-live-apply.md）：接回觀察，只接著翻還沒翻成功的；翻好的不動，同一次更換只做一次
  function resumeHalted() {
    const to = view().webpageModel;
    if (halted === 'aiDisabled' && !to) haltModel = null;
    if (!halted || !to || to === haltModel || !decision.active || MODEL_STOP_REASONS.indexOf(halted) === -1) return;
    diag('web-resume', { reason: halted, from: haltModel, to });
    halted = null;
    const cut = new Set(haltCut);
    haltCut = [];
    hideBubble();
    watchPage();
    sessBegin();
    if (checkNav()) return;
    for (const P of [...paras.values()]) {
      if (P.state === 'done' || P.state === 'skip') continue;
      if (!paraAlive(P)) { dropPara(P); continue; }
      const again = P.state === 'failed' || cut.has(P);
      P.batch = null;
      P.state = 'idle';
      if (again || !ioWatch(P)) enqueue(P, false);
    }
    scanAll(false);
    pump();
  }

  function abortInflight() {
    for (const rec of [...inflight]) {
      inflight.delete(rec);
      retractBatch(rec);
      for (const P of rec.ps) if (P.batch === rec) { P.batch = null; if (P.state === 'sending') P.state = 'idle'; }
      try { if (rec.handle) rec.handle.abort(); } catch (_) { }
    }
  }

  function clearQueues() {
    queue = [];
    batchQueue = [];
    if (flushTimer !== null) { clearTimeout(flushTimer); flushTimer = null; }
    for (const h of retryTimers) clearTimeout(h);
    retryTimers.clear();
  }

  function disconnectObservers() {
    if (io) { try { io.disconnect(); } catch (_) { } io = null; }
    if (mo) { try { mo.disconnect(); } catch (_) { } mo = null; }
    if (tmo) { try { tmo.disconnect(); } catch (_) { } tmo = null; }
    if (titleTimer !== null) { clearTimeout(titleTimer); titleTimer = null; }
    if (mutTimer !== null) { clearTimeout(mutTimer); mutTimer = null; }
    changedNodes.clear();
    changedParas.clear();
    addedRoots.clear();
    removedFrom.clear();
    hiddenSeen.clear();
    selWatch.clear();
    lateHosts.clear();
    seenRoots = new WeakSet();
    unlistenAll(rootListeners);
    rootListenMax = WEB_ROOT_LISTEN_MIN;
    slotSeen = new WeakMap();
    slotHosts.clear();
    slotDirty.clear();
    revealDue = false;
    pageHidden = false;
    ballCheck = false;
    for (const el of [...frameCands.keys()]) candDrop(el);
    for (const [el, rec] of frameDocs) {
      if (rec.onLoad) { try { el.removeEventListener('load', rec.onLoad); } catch (_) { } }
      rec.onLoad = null;
    }
    frameDirty.clear();
    watchedDocs = new WeakSet();
    frameOverflow = false;
    frameMiss = false;
    frameSweepDue = false;
    frameResizeOn = false;
    if (frameSweepTimer !== null) { clearTimeout(frameSweepTimer); frameSweepTimer = null; }
  }

  function dropOverlap(c, frags) {
    const old = c.join ? paras.get(c.key) : null;
    const keep = old && old.join && old.el === c.el ? old : null;
    if (frags.size) {
      for (const t of c.nodes || [c.el]) {
        for (let n = t; n; n = upOf(n)) {
          const F = frags.get(n);
          if (F && F !== keep && (c.join || F.join) && F.nodes.includes(n) && byId.get(F.id) === F) dropPara(F);
        }
      }
    }
    if (c.join) dropUnder(c.nodes.slice(), keep);
  }

  function adopt(found, initial) {
    const w = view().webpage;
    const frags = new Map();
    if (found.some((c) => c.join) || [...ctlParas].some((P) => P.join)) for (const P of ctlParas) if (P.frag) for (const n of P.nodes) frags.set(n, P);
    let acc = 0;
    const counts = { found: found.length, queued: 0, observed: 0, skipped: 0, memo: 0, opt: 0, ph: 0 };
    for (const c of found) {
      if (!c.frag && !c.ph && !c.prefix && pieceGroups.has(c.el)) {
        if (piecesHold(c.el)) {
          for (const Q of [...pieceGroups.get(c.el).ps]) if (byId.get(Q.id) === Q) onParaChanged(Q);
          continue;
        }
        unpiece(c.el);
      }
      if (!c.ph) dropOverlap(c, frags);
      const old = paras.get(c.frag ? c.key : c.el);
      if (old && old.frag === !!c.frag && old.el === c.el && old.ph === !!c.ph) {
        if (old.frag) old.nodes = c.nodes.slice();
        onParaChanged(old);
        continue;
      }
      if (old) dropPara(old);
      const P = register(c.el, c.prefix, { scope: c.scope, inSec: c.inSec }, c);
      if (P.ph) counts.ph++;
      else if (P.opt) counts.opt++;
      if (!c.prefix && !P.ph && !P.skip && ctlParas.size) dropInnerButtons(P);
      if (P.skip) { counts.skipped++; continue; }
      if (applyMemo(P)) { counts.memo++; continue; }
      if (initial && acc < w.immediateChars) {
        acc += P.text.length;
        enqueue(P, false);
        counts.queued++;
        continue;
      }
      if (!ioWatch(P)) { enqueue(P, false); counts.queued++; continue; }
      counts.observed++;
      if (w.translateToBottom) { enqueue(P, false); counts.queued++; }
    }
    return counts;
  }

  function scanAll(initial) {
    const root = scopeRoot();
    if (!root) return;
    const counts = adopt(collectParas(root.el, root), initial);
    diag('web-scan', { initial, ...counts, shadow: rootCount, bf: frameDocs.size });
  }

  function onParaChanged(P) {
    if (!paraAlive(P)) {
      if (P.state !== 'sending') dropPara(P);
      return;
    }
    if (P.state === 'sending') return;
    if (P.skip === 'fight') return;
    if (inEditor(P.el)) { if (P.skip !== 'editable') lockPara(P); return; }
    if (orderBroken(P)) {
      inlineTick(P);
      removeTr(P);
    } else {
      const before = P.text;
      const x = xOf(P);
      const nodesChanged = P.wrote.length > 0 && !sameNodes(x.tnodes, P.tn.map((t) => t.node));
      if (x.text === before && !nodesChanged) {
        if (P.frag && P.state === 'idle') enqueue(P, false);
        return;
      }
      if (x.text === before && fightTick(P)) return;
    }
    if (!P.frag && !P.ph && resegment(P)) return;
    retranslate(P);
  }

  function fightTick(P) {
    const now = performance.now();
    let c = fightEls.get(P.el);
    if (!c || now - c.t0 > WEB_FIGHT_WINDOW_MS) { c = { n: 0, t0: now }; fightEls.set(P.el, c); }
    c.n++;
    if (c.n < WEB_FIGHT_MAX) return false;
    foughtEls.add(P.el);
    giveUp(P);
    return true;
  }

  function writeBack(node, r) {
    const now = performance.now();
    if (!r.t0 || now - r.t0 > WEB_FIGHT_WINDOW_MS) { r.t0 = now; r.hits = 0; }
    r.hits++;
    if (r.hits >= WEB_FIGHT_MAX) { giveUp(r.P); return; }
    if (inEditor(upOf(node))) { owned.delete(node); return; }
    node.nodeValue = r.written;
  }

  function giveUp(P) {
    const nodes = P.wrote.length;
    for (const n of P.wrote) foughtNodes.add(n);
    for (const t of P.tn) foughtNodes.add(t.node);
    removeTr(P);
    P.skip = 'fight';
    P.state = 'skip';
    P.ver++;
    diag('web-fight', { nodes });
  }

  function resegment(P) {
    const found = collectParas(P.el, { scope: P.ctx && P.ctx.scope, inSec: !!(P.ctx && P.ctx.inSec), self: true });
    if (found.some((c) => !c.frag && c.el === P.el && c.prefix === P.prefix)) {
      const rest = found.filter((c) => c.frag || c.el !== P.el);
      if (rest.length) adopt(rest, false);
      return false;
    }
    dropPara(P);
    adopt(found, false);
    return true;
  }

  function retranslate(P) {
    removeTr(P);
    P.ver++;
    const old = P.text;
    classify(P);
    if (P.text !== old) {
      P.split = false;
      if (!P.piece) cutEls.delete(P.el);
      if (P.noInline !== 'fight') P.noInline = false;
    }
    if (P.skip) {
      P.state = 'skip';
      if (!P.prefix && !P.frag && !P.ph) readoptButtons(P);
      return;
    }
    if (!P.prefix && !P.ph && ctlParas.size) dropInnerButtons(P);
    if (P.state === 'queued') return;
    P.state = 'idle';
    enqueue(P, false);
  }

  function readoptButtons(P) {
    const root = { el: P.el, scope: P.ctx && P.ctx.scope, inSec: !!(P.ctx && P.ctx.inSec) };
    const found = [];
    const elsUnder = (el) => (tagOf(el) === 'IFRAME' ? [] : Array.from(kidsOf(el)).filter((k) => k.nodeType === 1));
    const hasBlock = (el) => {
      const stack = elsUnder(el);
      while (stack.length) { const k = stack.pop(); if (isBlockish(k)) return true; stack.push(...elsUnder(k)); }
      return false;
    };
    const buttons = [];
    const walk = elsUnder(P.el).reverse();
    while (walk.length) {
      const k = walk.pop();
      if (tagOf(k) === 'BUTTON') buttons.push(k);
      walk.push(...elsUnder(k).reverse());
    }
    for (const b of buttons) {
      if (paras.has(b) || hasBlock(b)) continue;
      const a = ancestry(b, root);
      if (!a.excluded) found.push({ el: b, prefix: false, scope: root.scope, inSec: a.inSec });
    }
    if (found.length) adopt(found, false);
  }

  function paraOf(node) {
    let n = node;
    while (n && n !== doc.body && n !== doc.documentElement) {
      if (n.nodeType === 1 && paras.has(n)) return paras.get(n);
      if (n.nodeType === 1 && isFrameBody(n)) return null;
      n = upOf(n);
    }
    return null;
  }

  function isOwnNode(n) {
    if (n && n.nodeType === 3) return madeText.has(n);
    return !!n && n.nodeType === 1 && (attrOfEl(n, 'data-imt-tr') !== null || n.id === BALL_ID || n.id === WEB_STYLE_ID || n.id === SELECTION_HOST_ID || n.id === INPUT_HOST_ID || n.id === WRITE_HOST_ID || n.id === IMAGE_HOST_ID || n.id === LIVE_HOST_ID || n.id === NOTICE_HOST_ID);
  }

  function onDetailsToggle(e) {
    if (state !== 'on' || halted) return;
    const d = e && e.target;
    if (!d || d.nodeType !== 1 || tagOf(d) !== 'DETAILS') return;
    scheduleReveal();
  }

  function scheduleReveal() {
    if (!hiddenSeen.size && !pageHidden && !lateHosts.size && !frameCands.size && !frameOverflow && !frameMiss) return;
    revealDue = true;
    if (mutTimer === null) mutTimer = setTimeout(g(mutationTick, 'web-mutation'), WEB_MUTATION_DEBOUNCE_MS);
  }

  function onRevealHint(e) {
    if (!e || e.isTrusted !== true || state !== 'on' || halted) return;
    scheduleReveal();
  }

  // 欄位的 placeholder 屬性變了（plans/imt-lite-web-embedded.md 第 2 項）。值是我們寫的 → 不理（自己的寫入不會引起重掃）；網站寫成新的字 → 當新原文重送。
  function onPhAttr(el) {
    if (!el || el.nodeType !== 1 || !WEB_FIELD_TAGS.has(tagOf(el)) || !inPlace()) return;
    const v = attrOfEl(el, 'placeholder');
    const own = phOwned.get(el);
    if (own && v === own.written) return;
    const P = paras.get(el);
    if (!P || !P.ph) { if (v !== null) addedRoots.add(el); return; }
    if (P.skip === 'fight') return;
    if (!own && normalizeWebText(v === null ? '' : v) === P.text) return;
    if (fightTick(P)) return;
    if (own && v === own.orig) { el.setAttribute('placeholder', own.written); return; }
    phOwned.delete(el);
    P.ver++;
    changedParas.add(P);
  }

  // slot 指派可能變了（plans/imt-lite-web-embedded.md 第 3 項）：宿主子節點的 slot 屬性、<slot> 的 name 屬性、shadow root 上的 slotchange。
  function onSlotAttr(el, attr) {
    if (!el || el.nodeType !== 1 || isOwnNode(el)) return;
    let host = null;
    if (attr === 'slot') host = el.parentNode;
    else if (tagOf(el) === 'SLOT') { const sr = rootOf(el); host = sr ? sr.host : null; }
    const sr = host ? openRoot(host) : null;
    if (sr && seenRoots.has(sr)) slotHosts.add(host);
  }

  function onSlotChange(sr, e) {
    if (state !== 'on' || halted || !sr.host || !seenRoots.has(sr)) return;
    slotHosts.add(sr.host);
    const slot = e && e.target;
    if (slot && slot.nodeType === 1 && tagOf(slot) === 'SLOT') slotDirty.add(slot);
    if (mutTimer === null) mutTimer = setTimeout(g(mutationTick, 'web-mutation'), WEB_MUTATION_DEBOUNCE_MS);
  }

  function slotCheck(changed, roots, moved) {
    const touch = (slot) => { if (slot.isConnected) { changed.push(slot); roots.push(slot); } };
    for (const host of [...slotHosts]) {
      slotHosts.delete(host);
      if (!host.isConnected || !openRoot(host)) continue;
      const kids = host.childNodes || [];
      for (let i = 0; i < kids.length; i++) {
        const c = kids[i];
        if (isOwnNode(c)) continue;
        const cur = slotOf(c);
        const prev = slotSeen.get(c) || null;
        if (!cur) {
          moved.add(c);
          if (prev) { slotSeen.delete(c); touch(prev); }
          continue;
        }
        if (cur !== prev) {
          slotSeen.set(c, cur);
          if (prev) { moved.add(c); touch(prev); }
          const own = cur.childNodes || [];
          for (let k = 0; k < own.length; k++) moved.add(own[k]);
          changed.push(cur);
          roots.push(c.nodeType === 1 ? c : cur);
          continue;
        }
        const P = c.nodeType === 1 ? paras.get(c) : null;
        if (P && P.trEl && P.trEl.parentNode === host && (attrOfEl(P.trEl, 'slot') || '') !== (attrOfEl(c, 'slot') || '')) { moved.add(c); roots.push(c); }
      }
    }
  }

  function slotEmptied() {
    let due = false;
    for (const slot of [...slotDirty]) {
      slotDirty.delete(slot);
      if (!slot.isConnected) continue;
      let got = null;
      try { got = typeof slot.assignedNodes === 'function' ? slot.assignedNodes() : null; } catch (_) { got = null; }
      if (got && got.length) continue;
      changedNodes.add(slot);
      addedRoots.add(slot);
      due = true;
    }
    return due;
  }

  function onMutations(records) {
    for (const r of records) {
      if (r.type === 'attributes') {
        if (r.attributeName === 'placeholder') { onPhAttr(r.target); continue; }
        if (r.attributeName === 'slot' || r.attributeName === 'name') { onSlotAttr(r.target, r.attributeName); continue; }
        if ((hiddenSeen.size || pageHidden || lateHosts.size || frameCands.size || frameOverflow || frameMiss) && !isOwnNode(r.target)) revealDue = true;
        continue;
      }
      if (r.type === 'characterData') {
        const node = r.target;
        const own = node ? owned.get(node) : null;
        if (own) {
          const v = String(node.nodeValue || '');
          if (v === own.written) continue;
          if (v === own.orig) { writeBack(node, own); continue; }
          owned.delete(node);
          own.P.ver++;
          changedParas.add(own.P);
        } else if (node && selfWrites.has(node)) {
          const sw = selfWrites.get(node);
          selfWrites.delete(node);
          if (sw === String(node.nodeValue || '')) continue;
        }
        const parent = upOf(r.target);
        if (parent) {
          changedNodes.add(parent);
          if (parent.nodeType === 1) addedRoots.add(parent);
        }
        continue;
      }
      if (r.type !== 'childList') continue;
      if (r.target === doc.documentElement) { ballCheck = true; continue; }
      const rt = r.target;
      const fdoc = rt && rt.nodeType === 9 ? rt : (rt && rt.nodeType === 1 && rt.parentNode && rt.parentNode.nodeType === 9 ? rt.parentNode : null);
      if (fdoc && !isMain(fdoc)) {
        const fe = frameElOf(fdoc);
        if (fe) frameDirty.add(fe);
        continue;
      }
      const added = Array.from(r.addedNodes || []).filter((n) => !isOwnNode(n));
      const removed = Array.from(r.removedNodes || []).filter((n) => !isOwnNode(n));
      if (!added.length && !removed.length) continue;
      const target = r.target && r.target.nodeType === 11 && r.target.host ? r.target.host : r.target;
      changedNodes.add(target);
      for (const n of removed) {
        const was = slotSeen.get(n);
        if (!was) continue;
        slotSeen.delete(n);
        slotDirty.add(was);
        removedFrom.add(was);
      }
      if (r.target && r.target.nodeType === 1) { const sr = openRoot(r.target); if (sr && seenRoots.has(sr)) slotHosts.add(r.target); }
      if (removed.length && target && target.nodeType === 1) removedFrom.add(target);
      for (const a of added) if (a.nodeType === 1) addedRoots.add(a);
      if (target && target.nodeType === 1 && added.some((a) => a.nodeType === 3)) addedRoots.add(target);
    }
    if (mutTimer === null && (revealDue || ballCheck || frameDirty.size || slotHosts.size || slotDirty.size || changedNodes.size || changedParas.size || addedRoots.size || removedFrom.size)) {
      mutTimer = setTimeout(g(mutationTick, 'web-mutation'), WEB_MUTATION_DEBOUNCE_MS);
    }
  }

  function revealCheck(changed, roots) {
    revealDue = false;
    if (pageHidden) {
      pageHidden = false;
      if (scopeRoot()) { scanAll(false); return; }
      if (pageHidden) return;
    }
    const root = scopeRoot();
    if (!root) return;
    for (const el of [...hiddenSeen]) {
      if (!alive(el) || !isWithin(el, root.el, null)) { hiddenSeen.delete(el); continue; }
      const field = WEB_FIELD_TAGS.has(tagOf(el));
      if (field ? hiddenReason(el) : skipOf(el)) continue;
      if (ancestry(field ? upOf(el) : el, root).excluded) continue;
      hiddenSeen.delete(el);
      changed.push(el);
      roots.push(el);
    }
  }

  function lateCheck(changed, roots) {
    for (const el of [...lateHosts]) {
      if (!el.isConnected) { lateHosts.delete(el); continue; }
      if (!openRoot(el)) continue;
      lateHosts.delete(el);
      changed.push(el);
      roots.push(el);
    }
  }

  function ancestry(node, ctx) {
    const chain = [];
    let n = node;
    while (n && n !== ctx.el) {
      if (unslotted(n)) return { excluded: true, inSec: false };
      if (n.nodeType === 1) chain.push(n);
      n = upOf(n);
    }
    if (n !== ctx.el) return { excluded: true, inSec: false };
    let inSec = ctx.inSec;
    for (let i = chain.length - 1; i >= 0; i--) {
      const a = chain[i];
      const tag = tagOf(a);
      if (tag === 'RT' || tag === 'RP' || skipNote(a) || landmark(a, tag, inSec, ctx.scope)) return { excluded: true, inSec };
      if (WEB_SECTIONING.has(tag)) inSec = true;
    }
    return { excluded: false, inSec };
  }

  function mutationTick() {
    mutTimer = null;
    if (state !== 'on' || halted) return;
    if (checkNav()) return;
    if (ballCheck) { ballCheck = false; ensureBall(); }
    const changed = [...changedNodes];
    const roots = [...addedRoots];
    changedNodes.clear();
    addedRoots.clear();
    if (removedFrom.size) {
      const hosts = new Set();
      for (const B of ctlParas) hosts.add(B.frag ? B.el : upOf(B.el));
      for (const t of removedFrom) if (hosts.has(t)) roots.push(t);
      removedFrom.clear();
    }
    if (revealDue && frameOverflow) frameSweepDue = true;
    if (revealDue) revealCheck(changed, roots);
    if (lateHosts.size) lateCheck(changed, roots);
    if (frameDocs.size || frameCands.size || frameDirty.size || frameSweepDue) frameCheck(changed, roots);
    let pruned = 0;
    if (slotHosts.size) {
      const moved = new Set();
      slotCheck(changed, roots, moved);
      if (moved.size) {
        for (const P of [...paras.values()]) {
          for (let n = P.key || P.el; n; n = upOf(n)) if (moved.has(n)) { dropPara(P); pruned++; break; }
        }
      }
    }
    const seen = new Set();
    for (const P of changedParas) {
      if (seen.has(P)) continue;
      changedParas.delete(P);
      if (byId.get(P.id) === P) { seen.add(P); onParaChanged(P); }
    }
    for (const node of changed) {
      const P = paraOf(node);
      if (P && !seen.has(P)) { seen.add(P); onParaChanged(P); }
    }
    const touched = new Set(changed);
    for (const P of [...ctlParas]) if (((P.join && touched.has(P.el)) || P.boxes.some((el) => el !== P.el && touched.has(el))) && !seen.has(P)) { seen.add(P); onParaChanged(P); }
    const root = scopeRoot();
    let added = 0;
    if (root) {
      const done = new Set();
      const fields = inPlace();
      for (const r of roots) {
        if (!alive(r)) continue;
        if (paraOf(r)) {
          if (!fields || r.nodeType !== 1 || done.has(r)) continue;
          done.add(r);
          const field = WEB_FIELD_TAGS.has(tagOf(r));
          if (field && paras.has(r)) continue;
          const a = ancestry(field ? upOf(r) : r, root);
          if (a.excluded) continue;
          const ctx = { scope: root.scope, inSec: a.inSec };
          const phs = field
            ? (phWanted(r) && !phSkip(r) ? [{ el: r, ph: true, prefix: false, order: 0, scope: ctx.scope, inSec: ctx.inSec }] : [])
            : collectParas(r, ctx).filter((c) => c.ph);
          if (phs.length) added += adopt(phs, false).found;
          continue;
        }
        let from = r;
        while (from && from !== root.el && !isBlockish(from) && upOf(from)) from = upOf(from);
        if (!from || done.has(from)) continue;
        done.add(from);
        const a = ancestry(from, root);
        if (a.excluded) continue;
        const counts = adopt(collectParas(from, { scope: root.scope, inSec: a.inSec }), false);
        added += counts.found;
      }
    }
    for (const P of [...paras.values()]) {
      if (P.state !== 'sending' && !paraAlive(P)) { dropPara(P); pruned++; }
    }
    for (const [n, r] of [...owned]) if (!alive(n)) { owned.delete(n); lost.set(n, r); }
    for (const el of [...ordered.keys()]) if (!alive(el)) ordered.delete(el);
    for (const [el, pg] of [...pieceGroups]) if (![...pg.ps].some((Q) => byId.get(Q.id) === Q)) pieceGroups.delete(el);
    if (seen.size || added || pruned) diag('web-mutation', { changed: seen.size, found: added, pruned });
    if (slotDirty.size && slotEmptied() && mutTimer === null) mutTimer = setTimeout(g(mutationTick, 'web-mutation'), WEB_MUTATION_DEBOUNCE_MS);
  }

  function onIntersections(entries) {
    if (state !== 'on' || halted) return;
    if (checkNav()) return;
    for (const e of entries) {
      if (!e.isIntersecting) continue;
      const P = paras.get(e.target);
      if (!P) {
        const set = selWatch.get(e.target);
        if (!set) continue;
        selWatch.delete(e.target);
        if (io) io.unobserve(e.target);
        const now = inViewportOf(e.target, e.boundingClientRect);
        for (const Q of set) if (byId.get(Q.id) === Q && Q.state === 'idle') enqueue(Q, now);
        continue;
      }
      const urgent = inViewportOf(e.target, e.boundingClientRect);
      if (P.state === 'idle') {
        if (io) io.unobserve(P.el);
        enqueue(P, urgent);
      } else if (P.state === 'queued' && urgent) {
        P.urgent = true;
      } else if (P.state === 'sending' && urgent && P.batch && P.batch.handle) {
        P.batch.handle.promote();
      }
    }
  }

  // ---- 頁面標題（plans/imt-lite-web-page-title-context.md）----
  function webTitleActive() {
    if (frame) return false;
    const m = liveView ? webEngine() : null;
    return m !== 'plamo' && m !== 'google';
  }

  function webEngine() {
    const m = view().webpageModel;
    return liveView && engineSeen && engineSeen.model === m ? engineSeen.engine : m;
  }

  function memoOnFallback() {
    return memoEngine !== undefined && memoModel !== undefined && memoEngine !== memoModel;
  }

  function syncMemoEngine(why) {
    if (!liveView) return false;
    const e = webEngine();
    const changed = memoEngine !== undefined && memoEngine !== e;
    if (changed) {
      diag('web-engine', { from: memoEngine, to: e, why, state, memo: memo.size });
      memo.clear();
    }
    memoEngine = e;
    return changed;
  }

  function noteBatchEngine(rec, fb) {
    const actual = fb || rec.model;
    if (!liveView || rec.gen !== gen || state !== 'on' || rec.model !== liveView.webpageModel) return;
    if (fb && fallbackNoted !== pageKey) {
      fallbackNoted = pageKey;
      diag('web-fallback', { engine: fb });
      showBubble(fallbackNoteKey(fb, rec.model));
    }
    if (actual === webEngine()) return;
    engineSeen = { model: rec.model, engine: actual };
    syncMemoEngine('batch');
  }

  function webTitleNow() {
    if (!webTitleActive()) return '';
    let raw = '';
    try { raw = doc.title; } catch (_) { raw = ''; }
    return webPageTitleOf(raw);
  }

  function webTitleCtx(items, title) {
    return webTitleActive() && items.some(webTitleApplies) ? title : null;
  }

  function onTitleMutation() {
    scheduleTitleCheck();
  }

  function scheduleTitleCheck() {
    if (frame || state !== 'on') return;
    if (titleTimer !== null) clearTimeout(titleTimer);
    titleTimer = setTimeout(g(titleCheck, 'web-title'), WEB_TITLE_SETTLE_MS);
  }

  function titleStale(P, t) {
    return P.state === 'done' && P.tctx !== null && P.tctx !== undefined && P.tctx !== t && !P.skip && byId.get(P.id) === P && paraAlive(P);
  }

  function titleCheck() {
    titleTimer = null;
    if (state !== 'on' || halted || !webTitleActive() || budget.paused()) return;
    const t = webTitleNow();
    titleSeen = t;
    const list = [...paras.values()].filter((P) => titleStale(P, t));
    const flying = [...inflight].some((rec) => rec.titleOn && rec.pageTitle !== t && rec.sent.some((s) => s.titled));
    if (!list.length && !flying) return;
    if (titleRounds >= WEB_TITLE_RESEND_MAX_ROUNDS) {
      if (!titleCapped) { titleCapped = true; diag('web-title-cap', { rounds: titleRounds }); }
      return;
    }
    titleRounds++;
    diag('web-title-resend', { round: titleRounds, paras: list.length, flying, len: t.length });
    for (const P of list) titleResend(P);
  }

  function titleResendIfStale(P, t) {
    if (titleStale(P, t)) titleResend(P);
  }

  function titleResend(P) {
    P.provisional = { rec: null, attempt: -1, res: P.res, keep: true };
    P.ver++;
    P.state = 'idle';
    enqueue(P, false);
  }

  function currentPageKey() {
    try {
      const u = new URL(location.href);
      return u.pathname + u.search;
    } catch (_) {
      return String(location.href).split('#')[0];
    }
  }

  function checkNav() {
    if (state !== 'on') return false;
    const now = currentPageKey();
    if (now === pageKey) return false;
    pageKey = now;
    onNav();
    return true;
  }

  function onNav() {
    const continuous = frame ? true : view().webpage.continuous;
    diag('web-nav', { continuous });
    if (!continuous) {
      restore('nav');
      return;
    }
    gen++;
    halted = null;
    abortInflight();
    clearQueues();
    budget.resume();
    pausedNotified = false;
    titleRounds = 0;
    titleCapped = false;
    titleDiagLen = -1;
    for (const P of [...paras.values()]) if (P.state !== 'done' || !paraAlive(P)) dropPara(P);
    if (!frame) extendActiveSite();
    scanAll(true);
    pump();
    scheduleTitleCheck();
  }

  function activeSiteHas() {
    return activeSitesHas(readStored(WEB_KEY_ACTIVE, ''), location.origin, Date.now());
  }

  function addActiveSite() {
    writeStored(WEB_KEY_ACTIVE, toJson(activeSitesAdd(readStored(WEB_KEY_ACTIVE, ''), location.origin, Date.now())));
  }

  function extendActiveSite() {
    if (view().webpage.continuous && activeSiteHas()) addActiveSite();
  }

  function removeActiveSite() {
    const raw = readStored(WEB_KEY_ACTIVE, '');
    if (!hasOwnKey(parseActiveSites(raw), location.origin)) return;
    writeStored(WEB_KEY_ACTIVE, toJson(activeSitesRemove(raw, location.origin)));
  }

  function toggle(source) {
    if (dead) return;
    if (!decision.active) {
      diag('web-trigger', { source, ignored: decision.reason });
      return;
    }
    ensureBall();
    if (state === 'off') start(source);
    else if (state === 'on' && !halted && pausedNotified) resumeBudget();
    else restore('user');
  }

  function resumeBudget() {
    budget.resume();
    pausedNotified = false;
    hideBubble();
    diag('web-budget', { paused: false });
    pump();
    scheduleTitleCheck();
  }

  function start(trigger) {
    settleSaved();
    state = 'starting';
    halted = null;
    const my = ++startSeq;
    hideBubble();
    refreshBall();
    diag('web-trigger', { source: trigger });
    callHost(loaderHost, 'notifyPlayerOpen');
    if (!pairedOrigin() || readCredential() === '') {
      startFailed(trigger, 'notPaired', 0, null);
      return;
    }
    const onFallback = memoOnFallback();
    if (liveView && !onFallback) { begin(trigger); return; }
    const had = !!liveView;
    const got = (r, stale) => {
      if (my !== startSeq || state !== 'starting') return;
      const out = settingsOutcome({ hasCredential: true, status: r.status, failure: r.failure, json: r.json });
      if (out.ok && stale && (savedPending || !liveView)) {
        savedPending = false;
        readSettings(got, true, onFallback);
        return;
      }
      if (!out.ok && had && liveView) { begin(trigger); settleSaved(); return; }
      if (!out.ok) {
        startFailed(trigger, out.issue, r.status, r.failure);
        return;
      }
      if (!stale) adoptSettings(r.json.settings);
      if (fs && liveView) liveView = { ...liveView, displayMode: fs.mode };
      diag('web-settings', { ok: true, status: r.status, active: decision.active, ball: decision.showBall });
      syncBall();
      if (!decision.active || (trigger === 'auto' && !webAutoWanted(location.hostname, liveView.webpage))
        || (trigger === 'continuous' && !liveView.webpage.continuous)) {
        if (trigger === 'continuous') removeActiveSite();
        state = 'off';
        refreshBall();
        diag('web-trigger', { source: trigger, ignored: decision.active ? 'setting-off' : decision.reason });
        return;
      }
      begin(trigger);
    };
    readSettings(got, onFallback, onFallback);
  }

  function startFailed(trigger, issue, status, failure) {
    state = 'off';
    diag('web-settings', { ok: false, status: Number(status) || 0, failure: failure || null, issue, trigger });
    if (fs) frameStop('failed', 'halted', String(issue || ''));
    settleSaved();
    refreshBall();
    if (isUserTrigger(trigger)) showBubble(issue);
  }

  function isUserTrigger(trigger) { return trigger === 'ball' || trigger === 'key' || trigger === 'menu'; }

  function watchPage() {
    if (typeof IntersectionObserver === 'function') {
      io = new IntersectionObserver(g(onIntersections, 'web-io'), { rootMargin: WEB_IO_MARGIN });
    }
    if (typeof MutationObserver === 'function' && doc.body) {
      mo = new MutationObserver(g(onMutations, 'web-mo'));
      mo.observe(doc.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: WEB_WATCH_ATTRS });
      mo.observe(doc.documentElement, { childList: true, attributes: true, attributeFilter: WEB_REVEAL_ATTRS });
    }
    titleSeen = webTitleNow();
    if (!frame && typeof MutationObserver === 'function' && doc.head) {
      tmo = new MutationObserver(g(onTitleMutation, 'web-title-mo'));
      tmo.observe(doc.head, { childList: true, characterData: true, subtree: true });
    }
    listen(activeListeners, win, 'popstate', checkNav);
    listen(activeListeners, win, 'hashchange', checkNav);
    listen(activeListeners, doc, 'toggle', onDetailsToggle, true);
    listen(activeListeners, doc, 'mouseover', onRevealHint, { capture: true, passive: true });
    listen(activeListeners, doc, 'focusin', onRevealHint, { capture: true, passive: true });
  }

  function begin(trigger, restart) {
    state = 'on';
    halted = null;
    gen++;
    startTrigger = trigger;
    pageKey = currentPageKey();
    budget.resume();
    pausedNotified = false;
    inlineOff = '';
    injectStyle();
    const w = view().webpage;
    if (w.continuous && !restart) {
      if (isUserTrigger(trigger)) addActiveSite();
      else if (trigger === 'continuous') extendActiveSite();
    }
    titleRounds = 0;
    titleCapped = false;
    titleDiagLen = -1;
    watchPage();
    diag('web-start', { trigger, scope: w.scope, mode: view().displayMode, memo: memo.size });
    sessBegin();
    hiddenSeen.clear();
    pageHidden = false;
    rootCount = 0;
    scanAll(true);
    pump();
  }

  function restore(why) {
    const wasOn = state !== 'off';
    startSeq++;
    gen++;
    sessEnd();
    abortInflight();
    clearQueues();
    disconnectObservers();
    unlistenAll(activeListeners);
    unlistenAll(keepListeners);
    for (const P of paras.values()) removeTr(P);
    paras.clear();
    byId.clear();
    ctlParas.clear();
    pieceGroups.clear();
    const swept = sweepPage();
    frameDocs.clear();
    state = 'off';
    halted = null;
    budget.resume();
    pausedNotified = false;
    if (why === 'user' || why === 'nav') removeActiveSite();
    if (wasOn) diag('web-restore', { why, stray: swept, memo: memo.size });
    hideBubble();
    if (why !== 'settings' && why !== 'error') settleSaved();
    refreshBall();
  }

  function readSettings(cb, fresh, claudeFresh) {
    if (reading && !fresh) { reading.cbs.push(cb); return; }
    const rd = { cbs: [cb], epoch: settingsEpoch };
    reading = rd;
    webRequest('GET', claudeFresh ? '/api/settings?claude=fresh' : '/api/settings', undefined, REQUEST_TIMEOUT_MS, (r) => {
      if (reading === rd) reading = null;
      const stale = rd.epoch !== settingsEpoch;
      if (r.status === 200 && isObj(r.json) && isObj(r.json.settings)) {
        webModels = webModelsOf(r.json.meta);
        inlineMin = isObj(r.json.meta) && r.json.meta.inlineMinUnits === 1 ? 1 : 2;
        engineSeen = webEngineSeenOf(r.json.settings, r.json.meta);
      }
      for (const f of rd.cbs) f(r, stale);
    });
  }

  function mergeSaved(base, next) {
    return {
      ...base, uiLang: next.uiLang, concurrency: next.concurrency, webpageModel: next.webpageModel, floatingBall: next.floatingBall,
      webpage: { ...base.webpage, autoTranslate: next.webpage.autoTranslate, autoTranslateSites: next.webpage.autoTranslateSites },
    };
  }

  function mergeOn(next) {
    liveView = mergeSaved(view(), next);
    if (memoModel !== liveView.webpageModel) {
      diag('web-model', { from: memoModel, to: liveView.webpageModel, state, memo: memo.size, kept: true });
      memoModel = liveView.webpageModel;
      if (engineSeen && engineSeen.model !== memoModel) engineSeen = null;
      memoEngine = webEngine();
      memoMixed = true;
    }
    savedPending = memoMixed || toJson(liveView) !== toJson(next);
  }

  function onSaved() {
    const next = settingsCacheView(readStored(SETTINGS_CACHE_KEY, ''));
    if (!wired) { cacheView = next; return; }
    const key = toJson(next);
    const stamp = settingsStampNow();
    const stamped = stamp !== savedStamp;
    savedStamp = stamp;
    if (key !== savedKey) {
      savedKey = key;
      applySaved(next);
    } else if (stamped && saving) savedHeld = true;
    else if (stamped) rereadPanel();
  }

  // 面板開著時存檔（換 AI）：模型清單只在伺服器的回應裡，快照沒有，要重讀一次（plans/yakuru-settings-live-apply.md）。
  function rereadPanel() {
    if (panelEl && webModels !== null && pairedOrigin() && readCredential() !== '') readSettings(onPanelRead, true);
  }

  function applySaved(next) {
    if (saving) { savedHeld = true; return; }
    settingsEpoch++;
    if (state === 'starting') { savedPending = true; return; }
    const oldLang = uiLang();
    if (state === 'on') mergeOn(next);
    else {
      cacheView = next;
      liveView = null;
      savedPending = false;
    }
    decision = decide(view());
    diag('web-settings', { saved: true, state, pending: savedPending, active: decision.active, ball: decision.showBall });
    if (uiLang() !== oldLang) relangBall(oldLang);
    if (doc.readyState !== 'loading') syncBall();
    refreshBall();
    if (state === 'on') resumeHalted();
    rereadPanel();
  }

  function settleSaved() {
    if (!savedPending) return;
    savedPending = false;
    applySaved(settingsCacheView(readStored(SETTINGS_CACHE_KEY, '')));
  }

  function settleHeld(adopted) {
    if (!savedHeld) return;
    savedHeld = false;
    if (adopted) readSettings(onPanelRead, true);
    else applySaved(settingsCacheView(readStored(SETTINGS_CACHE_KEY, '')));
  }

  function adoptSettings(settings, redo) {
    const old = liveView;
    const oldLang = uiLang();
    const next = webSettingsView(settings);
    const quiet = state === 'on' && !!old && redo !== true;
    if (quiet) mergeOn(next);
    else liveView = next;
    savedKey = toJson(next);
    settingsEpoch++;
    writeStored(SETTINGS_CACHE_KEY, toJson(settingsCacheFrom(settings)));
    const uiNow = uiLangToStore(settings, readStored('uiLang', ''));
    if (uiNow) writeStored('uiLang', uiNow);
    decision = decide(liveView);
    if (uiLang() !== oldLang) relangBall(oldLang);
    if (quiet) { syncMemoEngine('settings'); resumeHalted(); return; }
    if (memoModel !== undefined && (memoModel !== liveView.webpageModel || (memoMixed && state !== 'on'))) {
      diag('web-model', { from: memoModel, to: liveView.webpageModel, state, memo: memo.size });
      memo.clear();
      memoEngine = undefined;
      memoMixed = false;
    }
    savedPending = memoMixed;
    memoModel = liveView.webpageModel;
    syncMemoEngine('settings');
    const modelChanged = !!old && old.webpageModel !== liveView.webpageModel;
    if (!old || state !== 'on') return;
    if (modelChanged) { restartForSettings(); return; }
    if (old.targetLang !== liveView.targetLang || old.webpage.scope !== liveView.webpage.scope) { if (halted) restore('settings'); else restartForSettings(); }
    else if (old.displayMode !== liveView.displayMode) reapplyDisplayMode();
  }

  function restartForSettings() {
    const trigger = startTrigger;
    restore('settings');
    begin(trigger, true);
  }

  function reapplyDisplayMode() {
    sessMode();
    const fields = inPlace();
    let pieced = false;
    for (const P of [...paras.values()]) {
      if (!fields && (P.ph || P.opt)) { dropPara(P); continue; }
      if (!fields && P.piece) { dropPara(P); pieced = true; continue; }

      if (P.state === 'sending') { retractProvisional(P); P.ver++; continue; }
      if (P.provisional) { retractProvisional(P); continue; }
      if (P.state === 'skip' && P.skip === 'too-many-nodes') { retranslate(P); continue; }
      if (P.state !== 'done' || !P.res) continue;
      applyTranslation(P, inPlace() && P.res.inl ? P.res.inl : P.res.segs && inPlace() ? { segs: P.res.segs } : P.res.text);
    }
    if (!fields) pieceGroups.clear();
    if ((fields || pieced) && !halted) scanAll(false);
  }

  function mountBall() {
    if (ballHost || !decision.showBall || !doc.documentElement) return;
    const fb = view().floatingBall;
    const h = doc.createElement('div');
    h.id = BALL_ID;
    setImportant(h, { all: 'initial' });
    setImportant(h, {
      position: 'fixed', 'z-index': '2147483647', width: `${BALL_SIZE_PX}px`, height: `${BALL_SIZE_PX}px`,
      margin: '0', padding: '0', border: '0', display: 'block', overflow: 'visible',
      [fb.side === 'left' ? 'left' : 'right']: '4px',
    });
    const root = h.attachShadow({ mode: 'closed' });
    const style = doc.createElement('style');
    style.textContent = BALL_CSS;
    const ball = doc.createElement('div');
    ball.className = 'ball';
    ball.setAttribute('role', 'button');
    ball.style.setProperty('opacity', String(fb.opacity / 100));
    const ring = doc.createElement('div');
    ring.className = 'ring';
    const label = doc.createElement('span');
    const lang = uiLang();
    label.textContent = ballLabelFor(lang);
    const bubble = doc.createElement('div');
    bubble.className = 'bubble';
    bubble.style.setProperty('font-family', fontFamilyFor(langTagFor(lang)));
    ball.appendChild(ring);
    ball.appendChild(label);
    ball.appendChild(bubble);
    root.appendChild(style);
    root.appendChild(ball);
    ball.addEventListener('click', g(onBallClick, 'web-ball-click'));
    ball.addEventListener('pointerdown', g(onBallDown, 'web-ball-down'));
    if (fb.side === 'left') ball.classList.add('left');
    ballFit = ballFitOf(fb);
    h.addEventListener('pointerenter', g((e) => { if (trusted(e)) ballHover = true; }, 'web-ball-enter'));
    h.addEventListener('pointerleave', g((e) => {
      if (!trusted(e)) return;
      ballHover = false;
      applyFullscreen();
    }, 'web-ball-leave'));
    ballHover = false;
    ballHost = h;
    ballRoot = root;
    ballEl = ball;
    ballLabelEl = label;
    bubbleEl = bubble;
    ballLook = '';
    placeBall(readStored(BALL_KEY_TOP, BALL_DEFAULT_TOP_PERCENT));
    applyFullscreen();
    doc.documentElement.appendChild(h);
    refreshBall();
    diag('web-ball', { action: 'mount', side: fb.side });
  }

  function unmountBall() {
    if (!ballHost) return;
    closePanel('unmount');
    try { ballHost.remove(); } catch (_) { }
    ballHost = null;
    ballRoot = null;
    ballEl = null;
    ballLabelEl = null;
    bubbleEl = null;
    diag('web-ball', { action: 'unmount' });
  }

  function ballLabelFor(lang) { return lang === 'en' ? 'T' : (lang === 'ja' ? '訳' : '譯'); }

  function relangBall(from) {
    if (!ballEl) return;
    const lang = uiLang();
    ballLabelEl.textContent = ballLabelFor(lang);
    bubbleEl.style.setProperty('font-family', fontFamilyFor(langTagFor(lang)));
    ballLook = '';
    const reopen = !!panelEl;
    if (reopen) closePanel('lang');
    diag('web-ball', { action: 'lang', from, to: lang, reopen });
    if (reopen) openPanel();
    refreshBall();
  }

  function ballFitOf(fb) { return `${fb.side}|${fb.opacity}`; }

  function syncBall() {
    if (decision.showBall && !ballHost) mountBall();
    else if (!decision.showBall && ballHost) unmountBall();
    else if (ballHost && ballFit !== ballFitOf(view().floatingBall)) {
      const reopen = !!panelEl;
      unmountBall();
      mountBall();
      if (reopen) openPanel();
    }
  }

  function ensureBall() {
    if (!decision.showBall) return;
    if (!ballHost) { mountBall(); return; }
    if (ballHost.isConnected || !doc.documentElement) return;
    if (ballReadds >= BALL_READD_MAX) return;
    ballReadds++;
    ballHover = false;
    applyFullscreen();
    doc.documentElement.appendChild(ballHost);
    diag('web-ball', { action: 'readd', count: ballReadds });
  }

  function viewH() { return finiteOr(win.innerHeight, 0); }

  function placeBall(pct) {
    if (!ballHost) return;
    const top = ballTopPx(typeof pct === 'number' ? pct : BALL_DEFAULT_TOP_PERCENT, viewH(), BALL_SIZE_PX, BALL_EDGE_MARGIN_PX);
    setImportant(ballHost, { top: `${top}px` });
  }

  function currentTopPx() {
    const v = ballHost ? parseFloat(ballHost.style.getPropertyValue('top')) : NaN;
    return Number.isFinite(v) ? v : 0;
  }

  function applyFullscreen() {
    if (!ballHost) return;
    const held = siteControls || !!panelEl || ballHover || !!drag;
    const hide = !!doc.fullscreenElement || (sitePlayerOpen && !held);
    setImportant(ballHost, { display: hide ? 'none' : 'block' });
    if (!hide) return;
    ballHover = false;
    closePanel('fullscreen');
  }

  function setSitePlayerOpen(open) {
    sitePlayerOpen = open === true;
    if (!sitePlayerOpen) siteControls = false;
    applyFullscreen();
  }

  function setSiteControls(shown) {
    siteControls = shown === true;
    applyFullscreen();
  }

  function refreshBall() {
    syncPanel();
    if (!ballEl) return;
    let look = 'idle';
    if (state === 'starting') look = 'busy';
    else if (state === 'on') {
      if (!halted && pausedNotified) look = 'paused';
      else if (!halted && (inflight.size || queue.length || batchQueue.length || retryTimers.size)) look = 'busy on';
      else look = 'on';
    }
    if (look === ballLook) return;
    ballLook = look;
    ballEl.className = `ball ${look}${view().floatingBall.side === 'left' ? ' left' : ''}`;
    const lang = uiLang();
    let titleKey = 'webBallTitle';
    if (state === 'on') titleKey = look === 'paused' ? 'webBudgetPaused' : (look === 'on' ? 'webTranslated' : 'webTranslating');
    else if (state === 'starting') titleKey = 'webTranslating';
    if (titleKey === 'webTranslating' && aiOfModel(webEngine()) === 'gpt') titleKey = 'webTranslatingGpt';
    ballEl.setAttribute('title', t(titleKey, lang));
  }

  function showBubble(key) {
    if (!bubbleEl) return;
    bubbleEl.textContent = t(key, uiLang());
    bubbleEl.classList.add('show');
    if (bubbleTimer !== null) clearTimeout(bubbleTimer);
    bubbleTimer = setTimeout(g(hideBubble, 'web-bubble'), TOAST_MS);
  }

  function hideBubble() {
    if (bubbleTimer !== null) { clearTimeout(bubbleTimer); bubbleTimer = null; }
    if (bubbleEl) bubbleEl.classList.remove('show');
  }

  function onBallClick(e) {
    if (!e || e.isTrusted !== true) return;
    if (suppressClick) { suppressClick = false; return; }
    if (panelEl) closePanel('ball');
    else openPanel();
  }

  function trusted(e) { return !!e && e.isTrusted === true; }

  function mk(tag, cls, text, parent) {
    const n = doc.createElement(tag);
    if (cls) n.className = cls;
    if (text) n.textContent = text;
    if (tag === 'button') n.setAttribute('type', 'button');
    return parent ? parent.appendChild(n) : n;
  }

  function openPanel() {
    if (panelEl || !ballRoot) return;
    const lang = uiLang();
    const tx = (k) => t(k, lang);
    const p = mk('div', 'panel');
    p.setAttribute('role', 'dialog');
    p.setAttribute('aria-label', tx('webBallTitle'));
    p.style.setProperty('font-family', fontFamilyFor(langTagFor(lang)));
    const on = (el, fn) => el.addEventListener('click', g((e) => { if (trusted(e) && panelEl) fn(); }, 'web-panel'));
    mk('div', 'lbl', tx('webPanelLang'), p);
    const sel = mk('select', 'lang', '', p);
    for (const v of TARGET_LANG_LIST) mk('option', '', tx(WRT_LANG_KEYS[v]), sel).value = v;
    sel.addEventListener('change', g((e) => { if (trusted(e)) saveQuick('targetLang', sel.value); }, 'web-panel'));
    mk('div', 'lbl', tx('webPanelModel'), p);
    const msel = mk('select', 'model', '', p);
    msel.addEventListener('change', g((e) => { if (trusted(e)) saveQuick('webpageModel', msel.value); }, 'web-panel'));
    const mnote = mk('div', 'mnote', tx('webPanelModelOld'), p);
    const seg = (cls, key, label, opts) => {
      mk('div', 'lbl', tx(label), p);
      const box = mk('div', `seg ${cls}`, '', p);
      box.setAttribute('role', 'group');
      for (const [v, k] of opts) {
        const b = mk('button', '', tx(k), box);
        b.setAttribute('data-v', v);
        on(b, () => saveQuick(key, v));
      }
      return box;
    };
    const mode = seg('mode', 'displayMode', 'webPanelMode', [['dual', 'webPanelDual'], ['translation', 'webPanelTrOnly']]);
    const scope = seg('scope', 'scope', 'webPanelScope', [['main', 'webPanelMain'], ['all', 'webPanelAll']]);
    const act = mk('div', 'act', '', p);
    const resume = mk('button', 'resume', tx('webPanelResume'), act);
    const main = mk('button', 'main', '', act);
    const row = mk('div', 'row', '', p);
    mk('span', '', tx('webAutoSite'), row);
    const sw = mk('button', 'sw', '', row);
    sw.setAttribute('role', 'switch');
    sw.setAttribute('aria-label', tx('webAutoSite'));
    const chat = mk('div', 'row chat', '', p);
    mk('span', '', tx('webChat'), chat);
    const chatSw = mk('button', 'sw', '', chat);
    chatSw.setAttribute('role', 'switch');
    chatSw.setAttribute('aria-label', tx('webChat'));
    on(chatSw, () => saveQuick('chatEnabled', !chatSaved().enabled));
    if (live && live.available()) {
      const rk = typeof live.rowKey === 'function' ? live.rowKey() : 'liveTitle';
      const lr = mk('div', 'row', '', p);
      mk('span', '', tx(rk), lr);
      const ls = mk('button', 'sw', '', lr);
      ls.setAttribute('role', 'switch');
      ls.setAttribute('aria-label', tx(rk));
      ls.setAttribute('aria-checked', String(live.isOn()));
      on(ls, () => { closePanel('live'); live.toggle('panel'); });
      if (live.note()) mk('div', 'note', tx(live.note()), p);
    }
    const im = imageOf ? imageOf() : null;
    if (im && typeof im.pageAvailable === 'function' && im.pageAvailable()) {
      const label = tx('menuTranslatePageImage') + (lang === 'en' ? ' (Alt+P)' : '（Alt+P）');
      const ir = mk('div', 'row', '', p);
      mk('span', '', label, ir);
      const is = mk('button', 'sw', '', ir);
      is.setAttribute('role', 'switch');
      is.setAttribute('aria-label', label);
      is.setAttribute('aria-checked', String(im.pageOn()));
      on(is, () => { closePanel('img-page'); if (im.togglePage('panel') === 'none') showBubble('imgPageNone'); });
    }
    const note = mk('div', 'note', '', p);
    const msg = mk('div', 'msg', '', p);
    const open = mk('button', 'open', tx('menuOpenSettings'), p);
    on(main, () => { closePanel('main'); if (state === 'off') toggle('ball'); else restore('user'); });
    on(resume, () => { closePanel('resume'); if (state === 'on' && !halted && pausedNotified) resumeBudget(); });
    on(sw, onAutoSwitch);
    on(open, () => {
      closePanel('settings');
      win.open(`${pairedOrigin() || DEFAULT_SERVER_ORIGIN}/settings`, '_blank', 'noopener');
    });
    const keep = g((e) => {
      const tag = tagOf(e && e.target);
      if (trusted(e) && tag !== 'SELECT' && tag !== 'OPTION' && typeof e.preventDefault === 'function') e.preventDefault();
    }, 'web-panel-keep');
    p.addEventListener('pointerdown', keep);
    p.addEventListener('mousedown', keep);
    ballRoot.appendChild(p);
    panelEl = p;
    applyFullscreen();
    pnl = { sel, msel, mnote, mkey: null, mode, scope, resume, main, sw, chat, chatSw, note, msg, go: tx('menuTranslatePage') + (lang === 'en' ? ' (Alt+A)' : '（Alt+A）') };
    listen(panelListeners, win, 'pointerdown', onPanelOutside, true);
    const read = (!liveView || webModels !== null) && !!pairedOrigin() && readCredential() !== '';
    panelMsg = liveView || read ? '' : 'notPaired';
    if (read) readSettings(onPanelRead);
    syncPanel();
    diag('web-panel', { action: 'open', read });
  }

  function closePanel(why) {
    if (!panelEl) return;
    unlistenAll(panelListeners);
    try { panelEl.remove(); } catch (_) { }
    panelEl = null;
    pnl = null;
    diag('web-panel', { action: 'close', why });
    applyFullscreen();
  }

  function onPanelOutside(e) {
    if (!trusted(e) || !ballHost) return;
    for (let n = e.target, d = 0; n && d < 256; d++, n = n.parentNode || n.host || null) if (n === ballHost) return;
    closePanel('outside');
  }

  function onPanelRead(r, stale) {
    const out = settingsOutcome({ hasCredential: true, status: r.status, failure: r.failure, json: r.json });
    diag('web-panel', { action: 'read', ok: out.ok, status: finiteOr(r.status, 0), stale });
    if (stale) { syncPanel(); return; }
    if (out.ok) { adoptSettings(r.json.settings); syncBall(); } else panelMsg = out.issue;
    syncPanel();
  }

  function syncPanel() {
    if (!panelEl) return;
    const v = view();
    const lang = uiLang();
    const busy = !!saving;
    const shown = (k, cur) => (busy && saving.key === k ? saving.shown : cur);
    pnl.sel.value = shown('targetLang', v.targetLang);
    pnl.sel.disabled = busy;
    syncModelSelect(shown('webpageModel', v.webpageModel), busy, lang);
    for (const [box, k, cur] of [[pnl.mode, 'displayMode', v.displayMode], [pnl.scope, 'scope', v.webpage.scope]]) {
      for (const b of box.children) {
        b.setAttribute('aria-pressed', String(b.getAttribute('data-v') === shown(k, cur)));
        b.disabled = busy;
      }
    }
    const a = webAutoSiteState(location.hostname, v);
    pnl.sw.setAttribute('aria-checked', String(shown('autoTranslateSite', a.on)));
    pnl.sw.disabled = busy || a.locked;
    const c = chatSaved();
    pnl.chat.hidden = !c.known || chatFrames().length === 0;
    pnl.chatSw.setAttribute('aria-checked', String(shown('chatEnabled', c.enabled)));
    pnl.chatSw.disabled = busy;
    pnl.note.textContent = a.note ? t(a.note, lang) : '';
    pnl.note.hidden = !a.note;
    pnl.main.textContent = state === 'off' ? pnl.go : t('webShowOriginal', lang);
    pnl.resume.hidden = !(state === 'on' && !halted && pausedNotified);
    pnl.msg.textContent = panelMsg ? t(panelMsg, lang) : '';
    pnl.msg.hidden = !panelMsg;
    placePanel();
  }

  function syncModelSelect(cur, busy, lang) {
    const list = Array.isArray(webModels) ? webModels : [];
    const opts = list.slice();
    if (cur && opts.indexOf(cur) === -1) opts.push(cur);
    const key = `${opts.join(',')}|${Array.isArray(webModels) ? list.join(',') : String(webModels)}|${lang}`;
    if (pnl.mkey !== key) {
      pnl.mkey = key;
      for (const c of [...pnl.msel.childNodes]) pnl.msel.removeChild(c);
      if (!opts.length) mk('option', '', '—', pnl.msel).value = '';
      for (const m of opts) {
        const missing = Array.isArray(webModels) && list.indexOf(m) === -1;
        mk('option', '', (WEB_MODEL_NAMES[m] || AI_MODEL_NAMES[m] || t(WEB_MODEL_KEYS[m], lang)) + (missing ? t('webPanelModelMissing', lang) : ''), pnl.msel).value = m;
      }
    }
    pnl.msel.value = cur || '';
    pnl.msel.disabled = busy || !list.length;
    pnl.mnote.hidden = webModels !== null;
  }

  function placePanel() {
    if (!panelEl || !ballEl) return;
    const vw = finiteOr(win.innerWidth, 0);
    const vh = viewH();
    const m = 2 * BALL_EDGE_MARGIN_PX;
    panelEl.style.setProperty('width', `${Math.max(0, Math.min(PANEL_W_PX, vw - m))}px`);
    panelEl.style.setProperty('max-height', `${Math.max(0, vh - m)}px`);
    let h = 0;
    try { h = Math.max(finiteOr(panelEl.getBoundingClientRect().height, 0), finiteOr(panelEl.scrollHeight, 0)); } catch (_) { h = 0; }
    const pos = ballPanelPos(ballEl.getBoundingClientRect(), ballEl.classList.contains('left') ? 'left' : 'right', vw, vh, PANEL_W_PX, h);
    panelEl.style.setProperty('left', `${pos.left}px`);
    panelEl.style.setProperty('top', `${pos.top}px`);
  }

  function chatSaved() { return chatCacheView(readStored(SETTINGS_CACHE_KEY, '')); }

  function chatFrames() {
    if (location.hostname !== 'www.youtube.com') return [];
    return Array.from(doc.querySelectorAll('iframe')).map((el) => {
      try {
        const w = el.contentWindow;
        return isChatPath(w.location.hostname, w.location.pathname) ? w : null;
      } catch (_) { return null; }
    }).filter(Boolean);
  }

  function tellChat() {
    if (chatFrames().length > 0) pingFrames();
  }

  function onAutoSwitch() {
    const a = webAutoSiteState(location.hostname, view());
    if (saving || a.locked || a.kind === 'parent') return;
    const site = noProto();
    site.host = siteHostOf(location.hostname);
    site.enabled = !a.on;
    saveQuick('autoTranslateSite', site, !a.on);
  }

  function saveQuick(key, value, shown) {
    const v = view();
    const cur = key === 'targetLang' ? v.targetLang : key === 'displayMode' ? v.displayMode : key === 'scope' ? v.webpage.scope
      : key === 'webpageModel' ? v.webpageModel : key === 'chatEnabled' ? chatSaved().enabled : null;
    const bad = (key === 'targetLang' && TARGET_LANG_LIST.indexOf(value) === -1)
      || (key === 'webpageModel' && (!Array.isArray(webModels) || webModels.indexOf(value) === -1));
    if (saving || cur === value || bad) { syncPanel(); return; }
    if (!pairedOrigin() || readCredential() === '') { panelMsg = 'notPaired'; syncPanel(); return; }
    const body = noProto();
    body[key] = value;
    saving = { key, shown: shown === undefined ? value : shown };
    panelMsg = '';
    syncPanel();
    webRequest('PATCH', QUICK_SETTINGS_PATH, body, REQUEST_TIMEOUT_MS, (r) => onQuickDone(r, key));
  }

  function onQuickDone(r, key) {
    const redo = key === 'targetLang' || key === 'scope' || key === 'webpageModel' || key === 'displayMode';
    const status = finiteOr(r.status, 0);
    const ok = status === 200 && isObj(r.json) && isObj(r.json.settings);
    const timeout = !ok && r.failure === 'timeout';
    diag('web-quick', ok ? { ok, status, key } : { ok: timeout ? null : false, status, key, failure: r.failure || null });
    if (timeout) {
      readSettings((rr, stale) => {
        saving = null;
        const got = settingsOutcome({ hasCredential: true, status: rr.status, failure: rr.failure, json: rr.json }).ok;
        if (got) {
          if (!stale) { adoptSettings(rr.json.settings, redo); syncBall(); }
          tellChat();
        } else panelMsg = 'webSaveFailed';
        settleHeld(got);
        syncPanel();
      }, true);
      return;
    }
    saving = null;
    if (ok) { adoptSettings(r.json.settings, redo); syncBall(); tellChat(); }
    else if (status === 401) panelMsg = 'badToken';
    else panelMsg = status === 0 ? 'serverDown' : 'webSaveFailed';
    settleHeld(ok);
    syncPanel();
  }

  function onBallDown(e) {
    if (!e || e.isTrusted !== true || (typeof e.button === 'number' && e.button !== 0)) return;
    suppressClick = false;
    drag = { y0: finiteOr(e.clientY, 0), x0: finiteOr(e.clientX, 0), top0: currentTopPx(), moved: false };
    listen(dragListeners, win, 'pointermove', onBallMove, true);
    listen(dragListeners, win, 'pointerup', onBallUp, true);
    listen(dragListeners, win, 'pointercancel', onBallUp, true);
  }

  function onBallMove(e) {
    if (!drag || !e || e.isTrusted !== true) return;
    const dy = finiteOr(e.clientY, 0) - drag.y0;
    const dx = finiteOr(e.clientX, 0) - drag.x0;
    if (!drag.moved && !isBallDrag(dx, dy)) return;
    if (!drag.moved) closePanel('drag');
    drag.moved = true;
    const pct = ballPercentOf(drag.top0 + dy, viewH(), BALL_SIZE_PX, BALL_EDGE_MARGIN_PX);
    placeBall(pct);
  }

  function onBallUp() {
    unlistenAll(dragListeners);
    const d = drag;
    drag = null;
    applyFullscreen();
    if (!d || !d.moved) return;
    suppressClick = true;
    const pct = ballPercentOf(currentTopPx(), viewH(), BALL_SIZE_PX, BALL_EDGE_MARGIN_PX);
    writeStored(BALL_KEY_TOP, pct);
    diag('web-ball', { action: 'moved', topPercent: pct });
  }

  function isEditable(el) {
    let n = el;
    for (let depth = 0; n && n.nodeType === 1 && depth < 64; depth++) {
      const tag = tagOf(n);
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
      if (n.isContentEditable === true) return true;
      const ce = attrOfEl(n, 'contenteditable');
      if (ce !== null && String(ce).toLowerCase() !== 'false') return true;
      const role = String(attrOfEl(n, 'role') || '').toLowerCase();
      if (role === 'textbox' || role === 'combobox') return true;
      n = n.parentNode;
    }
    return false;
  }

  function onKeyDown(e) {
    if (!e || e.isTrusted !== true) return;
    if (panelEl && (e.key === 'Escape' || e.key === 'Esc')) { closePanel('esc'); return; }
    if (e.repeat === true) return;
    if (!e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    if (e.code !== 'KeyA' && String(e.key || '').toLowerCase() !== 'a') return;
    if (!decision.active) return;
    if (isWriteHost(e.target) || isWriteHost(doc.activeElement)) return;
    if (isEditable(e.target) || isEditable(doc.activeElement)) return;
    if (typeof e.preventDefault === 'function') e.preventDefault();
    toggle('key');
  }

  function samplePage() {
    const root = scopeRoot();
    if (!root) return { total: 0, target: 0 };
    const w = view().webpage;
    let total = 0;
    let target = 0;
    for (const c of collectParas(root.el, root)) {
      if (total >= WEB_SAMPLE_PARAS) break;
      if (c.ph) continue;
      const x = extractPara(c.el, c.prefix, c, c.frag ? c.nodes : null);
      if (x.codeOnly) continue;
      const why = webTextSkipReason(x.text, { minChars: w.minChars, targetLang: view().targetLang, langHint: langOf(c.el) });
      if (why && why !== 'target-lang') continue;
      total++;
      if (why === 'target-lang') target++;
    }
    return { total, target };
  }

  function autoCheck(phase) {
    if (dead || state !== 'off' || !decision.active) return;
    const w = cacheView.webpage;
    if (w.continuous && activeSiteHas()) {
      start('continuous');
      return;
    }
    if (!webAutoWanted(location.hostname, w)) return;
    const s = samplePage();
    if (s.total === 0) {
      if (!autoRetried && phase === 'ready' && doc.readyState !== 'complete') {
        autoRetried = true;
        listen(idleListeners, win, 'load', () => autoCheck('load'), { once: true });
      }
      return;
    }
    const translate = s.target * 2 <= s.total;
    diag('web-auto', { sampled: s.total, target: s.target, translate });
    if (translate) start('auto');
  }

  function onReady() {
    mountBall();
    autoCheck('ready');
  }

  // ---- 框架裡的字（plans/imt-lite-web-embedded.md 第 4 項、修訂 2、3、5）----
  function randomHex() {
    const b = new Uint8Array(16);
    try {
      cryptoObj.getRandomValues(b);
    } catch (_) {
      for (let i = 0; i < b.length; i++) b[i] = Math.floor(Math.random() * 256);
    }
    let s = '';
    for (let i = 0; i < b.length; i++) s += (b[i] + 256).toString(16).slice(1);
    return s;
  }

  function clearStored(k) {
    if (readStored(k, '') !== '') writeStored(k, '');
  }

  function isTopWin(w) {
    return !!w && (w === topWin || (realTop !== null && w === realTop));
  }

  function sessWrite(on) {
    tf.on = on;
    tf.seq++;
    tf.beatAt = Date.now();
    writeStored(frameSessKey(tf.sid), toJson({ origin: location.origin, on, mode: view().displayMode, seq: tf.seq, ts: tf.beatAt }));
  }

  function sessForget(sid) {
    clearStored(frameSessKey(sid));
    clearStored(FRAME_NOTICE_PREFIX + sid);
    for (let n = 1; n <= FRAME_MAX; n++) clearStored(frameStatKey(sid, n));
  }

  function sessIndex(add) {
    const now = Date.now();
    const split = frameIndexSplit(readStored(FRAME_INDEX_KEY, ''), now);
    const keep = split.keep.filter((e) => e.sid !== tf.sid);
    for (const sid of split.drop) {
      if (sid === tf.sid) continue;
      const s = parseFrameSession(readStored(frameSessKey(sid), ''));
      if (s && s.on && now - s.ts <= FRAME_STALE_MS) { keep.push({ sid, ts: now }); continue; }
      sessForget(sid);
    }
    if (add) keep.unshift({ sid: tf.sid, ts: now });
    if (keep.length) writeStored(FRAME_INDEX_KEY, toJson(keep));
    else clearStored(FRAME_INDEX_KEY);
  }

  function sessEnsure() {
    if (!tf.sid) {
      tf.sid = randomHex();
      sessIndex(true);
    }
    if (!tf.on) {
      sessWrite(true);
      sessTick();
    }
  }

  function sessBegin() {
    if (frame) return;
    tf.warned = false;
    if (tf.sid) {
      for (let n = 1; n <= FRAME_MAX; n++) clearStored(frameStatKey(tf.sid, n));
      sessWrite(true);
      sessTick();
    }
    pingFrames();
  }

  function sessEnd() {
    if (frame) return;
    if (tf.timer !== null) { clearTimeout(tf.timer); tf.timer = null; }
    if (tf.sid && tf.on) sessWrite(false);
  }

  function sessMode() {
    if (!frame && tf.sid && tf.on) sessWrite(true);
  }

  function sessTick() {
    if (tf.timer !== null) clearTimeout(tf.timer);
    tf.timer = setTimeout(g(() => {
      tf.timer = null;
      if (!tf.on || state !== 'on' || halted) return;
      const now = Date.now();
      if (now - tf.beatAt >= FRAME_BEAT_MS || now < tf.beatAt) {
        const late = now - tf.beatAt >= FRAME_LATE_MS || now < tf.beatAt;
        tf.beatAt = now;
        writeStored(frameSessKey(tf.sid), toJson({ origin: location.origin, on: true, mode: view().displayMode, seq: tf.seq, ts: now }));
        if (late) {
          diag('web-frame', { reping: true });
          pingFrames();
        }
      }
      for (let n = 1; n <= FRAME_MAX && !tf.warned; n++) {
        const st = parseFrameStat(readStored(frameStatKey(tf.sid, n), ''));
        if (!st || (st.st !== 'paused' && st.st !== 'halted' && st.st !== 'error')) continue;
        tf.warned = true;
        diag('web-frame', { n, st: st.st, code: st.code });
        showBubble('webFramePartial');
      }
      const noteKey = FRAME_NOTICE_PREFIX + tf.sid;
      const note = storedObjectOf(readStored(noteKey, ''));
      if (note) {
        clearStored(noteKey);
        if (now - note.ts <= FRAME_STALE_MS && Object.values(CREDIT_NOTICE_KEYS).includes(note.key)) CREDIT_NOTICE.show(note.key);
      }
      sessTick();
    }, 'web-frame-beat'), FRAME_STAT_POLL_MS);
  }

  function sameTop(w) {
    return w === win || w === topWin || (realWin !== null && w === realWin);
  }

  function frameAlive(w) {
    try { return !!w && w.closed !== true && !sameTop(w) && sameTop(w.top); } catch (_) { return false; }
  }

  function frameBigEnough(src) {
    let list = [];
    try { list = doc.querySelectorAll('iframe'); } catch (_) { list = []; }
    for (let i = 0; i < list.length; i++) {
      let cw = null;
      try { cw = list[i].contentWindow; } catch (_) { cw = null; }
      if (cw !== src) continue;
      const r = list[i].getBoundingClientRect();
      return frameSizeOk(r.width, r.height);
    }
    return true;
  }

  function frameGrant(src, origin, caps) {
    tf.grants = tf.grants.filter((x) => frameAlive(x.win));
    let it = tf.grants.find((x) => x.win === src);
    if (!it) {
      const full = tf.grants.length >= FRAME_MAX;
      if (full || !frameBigEnough(src)) {
        diag('web-frame', { grant: false, full });
        return;
      }
      let n = 1;
      while (tf.grants.some((x) => x.n === n)) n++;
      it = { win: src, n, caps: [] };
      tf.grants.push(it);
      diag('web-frame', { grant: true, n, frames: tf.grants.length, caps: frameCapsHas(caps, 'caps') });
      if ((frameDocs.size || frameCands.size) && state === 'on' && !halted && mutTimer === null) {
        mutTimer = setTimeout(g(mutationTick, 'web-mutation'), WEB_MUTATION_DEBOUNCE_MS);
      }
    }
    if (caps.length > 0) it.caps = caps;
    sessEnsure();
    const sid = tf.sid;
    const send = () => { try { src.postMessage(frameMsg('sid', sid, it.n), isWebOrigin(origin) ? origin : '*'); } catch (_) { } };
    send();
    if (it.resend) return;
    it.resend = true;
    let left = FRAME_SID_RESEND_MS.length;
    FRAME_SID_RESEND_MS.forEach((ms) => {
      setTimeout(g(() => {
        left -= 1;
        if (left === 0) it.resend = false;
        if (tf.sid === sid && tf.on && state === 'on' && !halted && frameAlive(src)) send();
      }, 'web-frame-resend'), ms);
    });
  }

  function onFrameHello(e) {
    if (frame || !e) return;
    const m = frameMsgOf(e.data);
    if (!m) return;
    if (m.type === 'toggle') { onFrameToggle(e, m); return; }
    if (m.type !== 'hello') return;
    if (isWebOrigin(e.origin) && e.origin === location.origin && frameAlive(e.source)) markTop();
    if (state !== 'on' || halted || !frameAlive(e.source)) return;
    frameGrant(e.source, e.origin, m.caps);
  }

  function markTop() {
    if (!topId) topId = randomHex();
    try {
      const el = doc.documentElement;
      if (el && el.getAttribute(FRAME_TOP_ATTR) !== topId) el.setAttribute(FRAME_TOP_ATTR, topId);
    } catch (_) { }
  }

  function frameLargeEnough(src) {
    let list = [];
    try { list = doc.querySelectorAll('iframe'); } catch (_) { list = []; }
    for (let i = 0; i < list.length; i++) {
      let cw = null;
      try { cw = list[i].contentWindow; } catch (_) { cw = null; }
      if (cw !== src) continue;
      const r = list[i].getBoundingClientRect();
      return frameAreaOk(r.width, r.height, win.innerWidth, win.innerHeight);
    }
    return true;
  }

  function onFrameToggle(e, m) {
    if (dead || !decision.active || !topId) return;
    if (!isWebOrigin(e.origin) || e.origin !== location.origin || !frameAlive(e.source) || !frameLargeEnough(e.source)) {
      diag('web-frame', { toggle: false, why: 'source' });
      return;
    }
    if (toggleSeen.indexOf(m.nonce) !== -1) {
      diag('web-frame', { toggle: false, why: 'replay' });
      return;
    }
    toggleSeen.push(m.nonce);
    if (toggleSeen.length > FRAME_TOGGLE_SEEN_MAX) toggleSeen.shift();
    let href = '';
    try { href = String(e.source.location.href); } catch (_) { return; }
    toggleWait.push({ nonce: m.nonce, href });
    if (toggleWait.length > FRAME_MAX) toggleWait.shift();
    if (toggleCheck()) return;
    if (toggleTimer !== null) clearTimeout(toggleTimer);
    toggleStep = 0;
    toggleSchedule();
  }

  function toggleSchedule() {
    const prev = toggleStep === 0 ? 0 : FRAME_SID_RESEND_MS[toggleStep - 1];
    toggleTimer = setTimeout(g(() => {
      toggleTimer = null;
      toggleStep += 1;
      if (toggleCheck()) return;
      if (toggleStep < FRAME_SID_RESEND_MS.length) { toggleSchedule(); return; }
      const proof = parseFrameToggle(readStored(FRAME_TOGGLE_PREFIX + topId, ''));
      if (proof && toggleWait.some((x) => x.nonce === proof.nonce)) clearStored(FRAME_TOGGLE_PREFIX + topId);
      diag('web-frame', { toggle: false, why: 'no-proof', n: toggleWait.length });
      toggleWait = [];
      toggleStep = 0;
    }, 'web-frame-toggle'), FRAME_SID_RESEND_MS[toggleStep] - prev);
  }

  function toggleCheck() {
    if (dead || !toggleWait.length) return false;
    const key = FRAME_TOGGLE_PREFIX + topId;
    const raw = readStored(key, '');
    const proof = parseFrameToggle(raw);
    if (!proof || proof.topId !== topId) return false;
    if (!frameToggleFresh(proof, Date.now())) {
      clearStored(key);
      diag('web-frame', { toggle: false, why: 'stale' });
      return false;
    }
    const it = toggleWait.find((x) => x.nonce === proof.nonce && x.href === proof.frameHref);
    if (!it) return false;
    clearStored(key);
    toggleWait = [];
    toggleStep = 0;
    if (toggleTimer !== null) { clearTimeout(toggleTimer); toggleTimer = null; }
    diag('web-frame', { toggle: true });
    toggle('key');
    return true;
  }

  function pingFrames() {
    const seen = new Set();
    const post = (w) => {
      if (!w || seen.has(w) || seen.size >= 60) return false;
      seen.add(w);
      try { w.postMessage(frameMsg('ping'), '*'); } catch (_) { }
      return true;
    };
    const walk = (w, depth) => {
      let n = 0;
      try { n = Math.min(Number(w.length) || 0, 60); } catch (_) { n = 0; }
      for (let i = 0; i < n; i++) {
        let c = null;
        try { c = w[i]; } catch (_) { c = null; }
        if (post(c) && depth < 3) walk(c, depth + 1);
      }
    };
    let list = [];
    try { list = doc.querySelectorAll('iframe'); } catch (_) { list = []; }
    for (let i = 0; i < list.length; i++) {
      let cw = null;
      try { cw = list[i].contentWindow; } catch (_) { cw = null; }
      if (post(cw)) walk(cw, 2);
    }
    walk(realWin || win, 1);
  }

  function onPageHide() {
    if (frame || !tf.sid) return;
    if (tf.timer !== null) { clearTimeout(tf.timer); tf.timer = null; }
    tf.on = false;
    sessForget(tf.sid);
    sessIndex(false);
  }

  function onPageShow(e) {
    if (frame || !e || e.persisted !== true || state !== 'on' || halted) return;
    if (tf.sid) {
      sessIndex(true);
      sessWrite(true);
      sessTick();
    }
    pingFrames();
  }

  function frameBudget(used0) {
    const b = createPageBudget({ limit: FRAME_BUDGET_CHARS });
    b.add(used0);
    return { add: b.add, paused: b.paused, used: b.used, resume() {} };
  }

  function statWrite(st, code) {
    fs.st = st;
    fs.code = code;
    writeStored(frameStatKey(fs.sid, fs.n), toJson({ id: fs.id, st, code, used: budget.used(), ts: Date.now() }));
  }

  function frameNote(st, code) {
    if (!fs || !fs.id) return;
    if (st === undefined) statWrite(fs.st, fs.code);
    else statWrite(st, code || '');
  }

  function frameSlot() {
    const s = parseFrameStat(readStored(frameStatKey(fs.sid, fs.n), ''));
    if (!s) return 'none';
    return s.id === fs.id ? 'mine' : 'other';
  }

  function frameFollow(sid, n, origin) {
    if (fs.following && fs.sid === sid) return;
    if (fs.following) frameStop('switch');
    fs.sid = sid;
    fs.n = n;
    fs.origin = origin;
    fs.following = true;
    frameTick();
  }

  function frameStop(why, st, code) {
    if (fs.timer !== null) { clearTimeout(fs.timer); fs.timer = null; }
    const was = fs.following;
    fs.following = false;
    if (fs.id) {
      if (frameSlot() === 'mine') statWrite(st || 'off', code || '');
      fs.id = '';
    }
    if (state !== 'off') restore('frame');
    if (was) diag('web-frame', { follow: false, why });
  }

  function frameTick() {
    fs.timer = null;
    if (!fs.following) return;
    const sess = parseFrameSession(readStored(frameSessKey(fs.sid), ''));
    if (!frameSessionLive(sess, fs.origin, Date.now())) {
      frameStop(sess && sess.on ? 'stale' : 'off');
      return;
    }
    if (fs.id) {
      const slot = frameSlot();
      if (slot === 'other') { frameStop('replaced'); return; }
      if (slot === 'none') {
        fs.id = '';
        if (state !== 'off') restore('frame');
      }
    }
    if (!fs.id) {
      if (!frameSizeOk(win.innerWidth, win.innerHeight)) { frameStop('small'); return; }
      if (doc.readyState !== 'loading' && doc.body) frameClaim(sess);
    } else if (sess.mode !== fs.mode) {
      frameMode(sess.mode);
    }
    if (fs.following) fs.timer = setTimeout(g(frameTick, 'web-frame-tick'), FRAME_POLL_MS);
  }

  function frameClaim(sess) {
    const prev = parseFrameStat(readStored(frameStatKey(fs.sid, fs.n), ''));
    fs.id = randomHex();
    fs.mode = sess.mode;
    budget = frameBudget(prev ? prev.used : 0);
    pausedNotified = false;
    liveView = null;
    statWrite('on', '');
    diag('web-frame', { follow: true, n: fs.n, mode: fs.mode });
    start('frame');
  }

  function frameMode(mode) {
    fs.mode = mode;
    if (!liveView || liveView.displayMode === mode) return;
    liveView = { ...liveView, displayMode: mode };
    if (state === 'on') reapplyDisplayMode();
  }

  function onFrameSid(e) {
    if (!fs || !e || !isTopWin(e.source)) return;
    const m = frameMsgOf(e.data);
    if (m && m.type === 'ping' && onPing && e.origin === location.origin) { onPing(); return; }
    if (!m || m.type !== 'sid') return;
    const origin = frameTopOrigin(location.ancestorOrigins, e.origin);
    if (!origin || !frameSessionLive(parseFrameSession(readStored(frameSessKey(m.sid), '')), origin, Date.now())) return;
    frameFollow(m.sid, m.n, origin);
  }

  function setFrameLarge() {
    if (!fs || frameKeyOn) return;
    frameKeyOn = true;
    listen(idleListeners, win, 'keydown', onFrameKey, true);
  }

  function onFrameKey(e) {
    if (dead || !e || e.isTrusted !== true || e.repeat === true) return;
    if (!e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    if (e.code !== 'KeyA' && String(e.key || '').toLowerCase() !== 'a') return;
    if (isWriteHost(e.target) || isWriteHost(doc.activeElement)) return;
    if (isEditable(e.target) || isEditable(doc.activeElement)) return;
    if (!frameLargeNow()) return;
    if (!webSiteDecision(location.hostname, settingsCacheView(readStored(SETTINGS_CACHE_KEY, ''))).active) return;
    const t = frameSameTop();
    const id = frameTopIdOf(t);
    if (!t || !id) return;
    if (typeof e.preventDefault === 'function') e.preventDefault();
    const nonce = randomHex();
    writeStored(FRAME_TOGGLE_PREFIX + id, toJson({ nonce, topId: id, frameHref: String(location.href), ts: Date.now() }));
    try { t.win.postMessage(frameMsg('toggle', nonce), t.origin); } catch (_) { }
    diag('web-frame', { toggle: 'sent' });
  }

  // ---- 啟動（閒置）：只讀快照、掛球、聽按鍵／全螢幕／視窗大小 ----
  diag('web-init', { ball: decision.showBall, reason: decision.reason, cache: readStored(SETTINGS_CACHE_KEY, '') !== '', frame: !!frame });
  if (frame) {
    listen(idleListeners, win, 'message', onFrameSid);
    if (frame.sid !== FRAME_NULL_SID) g(() => frameFollow(frame.sid, frame.n, frame.origin), 'web-frame-start')();
  } else if (decision.active || decision.showBall) {
    wired = true;
    if (decision.active) {
      listen(idleListeners, win, 'message', onFrameHello);
      listen(idleListeners, win, 'pagehide', onPageHide);
      listen(idleListeners, win, 'pageshow', onPageShow);
    }
    listen(idleListeners, win, 'keydown', onKeyDown, true);
    listen(idleListeners, doc, 'fullscreenchange', applyFullscreen);
    listen(idleListeners, win, 'resize', () => { placeBall(readStored(BALL_KEY_TOP, BALL_DEFAULT_TOP_PERCENT)); placePanel(); });
    if (doc.readyState === 'loading') listen(idleListeners, doc, 'DOMContentLoaded', onReady, { once: true });
    else g(onReady, 'web-ready')();
  }
  if (!frame) watchSettings(g(onSaved, 'web-saved'));

  function sourceText(node) {
    const r = node ? owned.get(node) : null;
    return r && String(node.nodeValue || '') === r.written ? r.orig : null;
  }

  function sourceTops(P, orders) {
    if (!orders.has(P.el)) orders.set(P.el, new Map(Array.from(movedKids(P.el) || kidsOf(P.el)).map((k, i) => [k, i])));
    const at = orders.get(P.el);
    if (P.frag) return P.nodes.filter((k) => at.has(k)).sort((a, b) => at.get(a) - at.get(b));
    const kids = [...at.keys()];
    const end = P.prefix ? kids.findIndex((k) => k.nodeType === 1 && isBlockish(k)) : -1;
    return end === -1 ? kids : kids.slice(0, end);
  }

  function outOfOrder(P) {
    const worded = (k) => (k.nodeType === 1 || k.nodeType === 3) && !madeText.has(k) && textsIn(k).some((t) => /\S/.test(srcOf(t)));
    return P.boxes.some((el) => {
      const rec = ordered.get(el);
      const part = rec ? rec.parts.get(P) : null;
      return !!part && !sameList(part.nodes.filter(worded), rec.orig.slice(part.from, part.to).filter(worded));
    });
  }

  function orderedParaOf(node, tops) {
    for (let k = node, up = upOf(node); up; k = up, up = upOf(up)) {
      const rec = ordered.get(up);
      if (!rec) continue;
      if (!tops.has(up)) tops.set(up, new Map([...rec.parts].flatMap(([P, part]) => part.nodes.map((n) => [n, P]))));
      const P = tops.get(up).get(k);
      if (P) return P;
    }
    return null;
  }

  function parasToWhole(list) {
    const need = new Set();
    const once = new Set();
    const loose = new Map();
    const tops = new Map();
    for (const { node, from, to } of list) {
      const v = String(node.nodeValue || '');
      if (!/\S/.test(v)) continue;
      const own = sourceText(node) !== null;
      const held = orderedParaOf(node, tops);
      const P = own ? owned.get(node).P : held;
      if (!P || need.has(P)) continue;
      if (own ? from !== 0 || to !== v.length : madeText.has(node)) { need.add(P); continue; }
      if (!held) continue;
      if (!loose.has(held)) loose.set(held, outOfOrder(held));
      if (!loose.get(held)) continue;
      if (once.has(held)) need.add(held);
      else once.add(held);
    }
    return need;
  }

  function sourceParas(list) {
    const need = parasToWhole(list);
    if (!need.size) return null;
    const orders = new Map();
    const spot = new Map();
    const done = new Set();
    for (const P of need) {
      if (done.has(P)) continue;
      const group = P.piece ? pieceGroups.get(P.el) : null;
      const ps = group && group.ps.has(P) ? [...group.ps] : [P];
      const rec = ordered.get(P.el);
      const para = { parts: ps.map((Q) => sourceTops(Q, orders)) };
      ps.forEach((Q, i) => {
        done.add(Q);
        const part = rec ? rec.parts.get(Q) : null;
        for (const n of part ? para.parts[i].concat(part.made) : para.parts[i]) spot.set(n, { para, i });
      });
    }
    return list.map(({ node }) => {
      let hit = null;
      for (let n = node; n; n = upOf(n)) hit = spot.get(n) || hit;
      return hit;
    });
  }

  return {
    toggle: g(toggle, 'web-toggle'),
    isDead: () => dead,
    state: () => state,
    setSitePlayerOpen: g(setSitePlayerOpen, 'web-site-player'),
    setSiteControls: g(setSiteControls, 'web-site-controls'),
    setFrameLarge: g(setFrameLarge, 'web-frame-large'),
    sourceText: (node) => (dead ? null : sourceText(node)),
    sourceParas: (list) => (dead ? null : sourceParas(list)),
    sourceKids: (el) => (dead ? null : movedKids(el) || kidsOf(el)),
    hasOwned: () => !dead && owned.size > 0,
    bindPing: (fn) => { onPing = typeof fn === 'function' ? fn : null; },
    bindImage: (getImage) => { imageOf = typeof getImage === 'function' ? getImage : null; },
    tip: g((key) => showBubble(key), 'web-tip'),
  };
}

// 反白翻譯（選取文字 → 小圖示 → 浮層；plans/imt-lite-m4-selection.md 第 2 批與「審查後修訂」）

const SELECTION_HOST_ID = 'yakuru-selection';
const SEL_ICON_PX = 24;
const SEL_PANEL_MAX_W = 360;
const SEL_HOVER_MS = 300;
const SEL_HOST_READD_MAX = 3;
const SEL_PARA_SCAN_MAX = 20000;
// 對話框裡掛宿主時避開的「點了會有動作」的元素（另有 a[href]、onclick、cursor:pointer；plans/yakuru-sel-dialog.md）
const SEL_ACTION_TAGS = new Set(['BUTTON', 'LABEL', 'SUMMARY', 'SELECT', 'INPUT', 'TEXTAREA']);
const SEL_HOST_STOP_EVENTS = ['click', 'dblclick', 'auxclick', 'contextmenu'];
const SEL_ACTION_ROLES = new Set(['button', 'link', 'menuitem', 'menuitemcheckbox', 'menuitemradio', 'option', 'tab', 'checkbox', 'radio', 'switch', 'treeitem']);

const SEL_CSS = [
  '.icon{position:fixed;box-sizing:border-box;width:24px;height:24px;border-radius:50%;background:#7c3aed;color:#fff;display:none;'
    + 'align-items:center;justify-content:center;cursor:pointer;user-select:none;-webkit-user-select:none;pointer-events:auto;'
    + 'box-shadow:0 1px 4px rgba(0,0,0,.35);font:600 12px/1 "Segoe UI",system-ui,sans-serif;}',
  '.icon.show{display:flex;}',
  '.icon:hover{background:#6d28d9;}',
  '.icon:focus-visible{outline:2px solid #1a73e8;outline-offset:2px;}',
  `.panel{position:fixed;box-sizing:border-box;display:none;width:max-content;min-width:160px;max-width:${SEL_PANEL_MAX_W}px;max-height:60vh;overflow:auto;`
    + 'padding:10px 12px;border-radius:8px;background:#fff;color:#1f1f1f;border:1px solid rgba(0,0,0,.12);box-shadow:0 4px 16px rgba(0,0,0,.18);'
    + 'font-size:14px;line-height:1.5;font-weight:400;font-style:normal;letter-spacing:normal;text-align:left;white-space:normal;pointer-events:auto;cursor:auto;}',
  '.panel.show{display:block;}',
  '.tr{font-size:16px;font-weight:600;white-space:pre-wrap;overflow-wrap:anywhere;}',
  '.tr.text{font-size:15px;font-weight:400;}',
  '.reading{margin-top:2px;font-size:12px;color:#777;overflow-wrap:anywhere;}',
  '.fb{margin-top:6px;font-size:12px;color:#777;overflow-wrap:anywhere;}',
  '.senses{margin-top:6px;}',
  '.sense{margin:2px 0;font-size:13px;overflow-wrap:anywhere;}',
  '.pos{color:#777;margin-right:.5em;}',
  '.loading{display:flex;align-items:center;gap:8px;color:#666;}',
  '.spin{box-sizing:border-box;width:14px;height:14px;border-radius:50%;border:2px solid rgba(0,0,0,.15);border-top-color:#7c3aed;animation:imt-sel-spin 1s linear infinite;}',
  '@keyframes imt-sel-spin{to{transform:rotate(360deg);}}',
  '.part .spin{display:inline-block;width:11px;height:11px;margin-left:6px;vertical-align:-1px;}',
  '.err{color:#b3261e;}',
  '.actions{display:flex;align-items:center;justify-content:flex-end;gap:8px;margin-top:8px;}',
  '.actions.off{display:none;}',
  '.note{font-size:12px;color:#777;}',
  '.copy{all:unset;cursor:pointer;font-size:12px;line-height:1.4;padding:2px 8px;border-radius:4px;border:1px solid rgba(0,0,0,.2);color:inherit;}',
  '.copy:hover{background:rgba(0,0,0,.06);}',
  '.copy:focus-visible{outline:2px solid #1a73e8;outline-offset:1px;}',
  '.panel:focus{outline:none;}',
  '.ta{position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;pointer-events:none;}',
  '@media (prefers-color-scheme: dark){'
    + '.panel{background:#2b2b2b;color:#eee;border-color:rgba(255,255,255,.15);box-shadow:0 4px 16px rgba(0,0,0,.5);}'
    + '.reading,.pos,.note,.loading,.fb{color:#aaa;}.err{color:#f2b8b5;}'
    + '.copy{border-color:rgba(255,255,255,.3);}.copy:hover{background:rgba(255,255,255,.1);}'
    + '.spin{border-color:rgba(255,255,255,.2);border-top-color:#7c3aed;}}',
].join('\n');

function startSelection(diag, loaderHost, web) {
  const sendXhr = makeParallelXhr(GM_xmlhttpRequest);
  const getStored = GM_getValue;
  const putStored = GM_setValue;
  const toJson = JSON.stringify;
  const fromJson = JSON.parse;
  const bareObject = Object.create;
  const noProto = () => bareObject(null);
  const readStored = (k, d) => { try { return getStored(k, d); } catch (_) { return d; } };
  const writeStored = (k, v) => { try { putStored(k, v); return true; } catch (_) { return false; } };
  const parseSafe = (text) => { try { return fromJson(text); } catch (_) { return undefined; } };
  const win = window;
  const doc = document;
  const getSel = typeof win.getSelection === 'function' ? win.getSelection : null;
  let clip = null;
  let clipWrite = null;
  try {
    clip = typeof navigator !== 'undefined' && navigator.clipboard ? navigator.clipboard : null;
    clipWrite = clip && typeof clip.writeText === 'function' ? clip.writeText : null;
  } catch (_) { }
  const execCmd = typeof doc.execCommand === 'function' ? doc.execCommand : null;
  const computed = (el) => {
    try { return el && typeof getComputedStyle === 'function' ? getComputedStyle(el) : null; } catch (_) { return null; }
  };
  let checkVis = null;
  try {
    const f = typeof Element !== 'undefined' && Element.prototype ? Element.prototype.checkVisibility : null;
    checkVis = typeof f === 'function' ? f : null;
  } catch (_) { checkVis = null; }

  let cacheView = selectionCacheView(readStored(SETTINGS_CACHE_KEY, ''));
  let dead = false;
  let phase = 'idle';
  let pending = null;
  let lastKey = '';
  let lastDirectKey = '';
  let seq = 0;
  let inflight = null;
  let openHref = '';
  let pressingSelf = false;
  let hoverTimer = null;
  let recheckDone = false;
  let sitePlayerOpen = false;
  let resultText = '';
  let panelAt = null;
  let scrollFn = null;
  let reqStart = null;
  let stream = null;
  let legacyOnly = false;
  const listeners = [];
  let host = null;
  let rootEl = null;
  let iconEl = null;
  let panelEl = null;
  let bodyEl = null;
  let actionsEl = null;
  let noteEl = null;
  let copyEl = null;
  let hostReadds = 0;
  const home = createDialogHome({ doc, computed, host: () => host, diag, name: 'sel' });

  function uiLang() { return pickUiLang(cacheView.uiLang || readStored('uiLang', ''), navigatorLang()); }

  function g(fn, label) {
    return function guarded(...args) {
      if (dead) return undefined;
      try {
        return fn.apply(this, args);
      } catch (e) {
        crash(label, e);
        return undefined;
      }
    };
  }

  function crash(label, e) {
    if (dead) return;
    diag('sel-error', { where: label || null, message: errMsg(e) });
    dead = true;
    seq++;
    try { stopStream(true); } catch (_) { }
    try { if (inflight && typeof inflight.abort === 'function') inflight.abort(); } catch (_) { }
    inflight = null;
    if (hoverTimer !== null) clearTimeout(hoverTimer);
    hoverTimer = null;
    for (const [target, type, fn, opts] of listeners.splice(0)) {
      try { target.removeEventListener(type, fn, opts); } catch (_) { }
    }
    try { if (host) host.remove(); } catch (_) { }
    host = null;
  }

  function listen(target, type, fn, opts) {
    const h = g(fn, `sel-${type}`);
    target.addEventListener(type, h, opts);
    listeners.push([target, type, h, opts]);
  }

  function selRequest(method, path, body, timeoutMs, cb) {
    let finished = false;
    const done = g((r) => {
      if (finished) return;
      finished = true;
      cb(r);
    }, 'sel-request');
    const origin = pairedOrigin();
    if (!isAllowedServerOrigin(origin)) {
      done({ status: 0, failure: 'network' });
      return null;
    }
    const headers = noProto();
    headers['X-Token'] = readCredential();
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const opts = noProto();
    opts.method = method;
    opts.url = origin + path;
    opts.headers = headers;
    if (body !== undefined) opts.data = toJson(body);
    opts.timeout = timeoutMs;
    opts.anonymous = true;
    opts.onload = (r) => done({
      status: r && r.status,
      json: parseSafe(r && r.responseText),
      xCache: getHeader(r && r.responseHeaders, 'X-Cache'),
    });
    opts.onerror = () => done({ status: 0, failure: 'network' });
    opts.ontimeout = () => done({ status: 0, failure: 'timeout' });
    opts.onabort = () => done({ status: 0, failure: 'abort' });
    try {
      return sendXhr(opts);
    } catch (_) {
      done({ status: 0, failure: 'network' });
      return null;
    }
  }

  function abortInflight() {
    const h = inflight;
    inflight = null;
    try { if (h && typeof h.abort === 'function') h.abort(); } catch (_) { }
  }

  function stopStream(cancel) {
    const s = stream;
    stream = null;
    if (!s) return;
    if (s.timer !== null) clearTimeout(s.timer);
    if (s.deadline !== null) clearTimeout(s.deadline);
    s.timer = null;
    s.deadline = null;
    if (cancel && s.id) sendCancel(s.id);
  }

  function sendCancel(id) {
    const body = noProto();
    body.id = id;
    selRequest('POST', SELECTION_CANCEL_PATH, body, REQUEST_TIMEOUT_MS, () => {});
  }

  function clearHover() {
    if (hoverTimer !== null) clearTimeout(hoverTimer);
    hoverTimer = null;
  }

  function currentSelection() {
    if (!getSel) return null;
    let s = null;
    try { s = getSel.call(win); } catch (_) { return null; }
    if (!s || s.isCollapsed === true || !(s.rangeCount > 0)) return null;
    let range = null;
    try { range = s.getRangeAt(0); } catch (_) { return null; }
    if (!range) return null;
    let raw = '';
    try { raw = String(s.toString()); } catch (_) { raw = ''; }
    const src = sourceOfRange(range);
    if (src) return { range, raw: src.text, orig: true, partial: src.partial, whole: src.whole, picked: raw };
    return { range, raw };
  }

  // ---- 僅譯文模式換過字的節點：讀原文（plans/imt-lite-web-redesign.md 核心 5、修訂 5）----
  function webSource(node) {
    try { return web && typeof web.sourceText === 'function' ? web.sourceText(node) : null; } catch (_) { return null; }
  }

  function sourceOfRange(range) {
    try { if (!web || typeof web.hasOwned !== 'function' || !web.hasOwned()) return null; } catch (_) { return null; }
    const list = textNodesOfRange(range);
    if (!list) return null;
    const spots = parasOf(list);
    if (spots) return wholeSource(list, spots, false);
    const parts = [];
    const partial = new Set();
    let used = false;
    let prevBlock = null;
    for (const { node, from, to } of list) {
      const v = String(node.nodeValue || '');
      const full = from === 0 && to === v.length;
      const orig = full ? webSource(node) : null;
      if (orig !== null) used = true;
      else if (!full && webSource(node) !== null) partial.add(node);
      const blk = blockOf(node);
      if (parts.length && blk !== prevBlock) parts.push('\n');
      prevBlock = blk;
      parts.push(orig !== null ? orig : v.slice(from, to));
    }
    return used ? { text: parts.join(''), partial } : null;
  }

  function parasOf(list) {
    try { return typeof web.sourceParas === 'function' ? web.sourceParas(list) : null; } catch (_) { return null; }
  }

  function pickedTops(list, spots) {
    const ends = new Map();
    list.forEach(({ node }, k) => {
      const hit = spots[k];
      if (!hit || !/\S/.test(String(node.nodeValue || ''))) return;
      const e = ends.get(hit.para);
      ends.set(hit.para, e ? [Math.min(e[0], hit.i), Math.max(e[1], hit.i)] : [hit.i, hit.i]);
    });
    return new Map([...ends].map(([p, [lo, hi]]) => [p, p.parts.slice(lo, hi + 1).flat()]));
  }

  function wholeSource(list, spots, cut) {
    const picked = cut ? pickedTops(list, spots) : null;
    const parts = [];
    const seen = new Set();
    let at = null;
    let prevBlock = null;
    for (const [k, { node, from, to }] of list.entries()) {
      const p = spots[k] ? spots[k].para : null;
      if (p && seen.has(p)) continue;
      const blk = blockOf(node);
      if (parts.length && blk !== prevBlock) parts.push('\n');
      prevBlock = blk;
      if (p) {
        seen.add(p);
        const got = textFrom(cut ? picked.get(p) || [] : p.parts.flat(), null, null, null, true);
        if (!parts.length && got.first) at = { node: got.first, offset: 0 };
        parts.push(got.text.replace(/\s+/g, ' '));
        continue;
      }
      const v = String(node.nodeValue || '');
      const orig = from === 0 && to === v.length ? webSource(node) : null;
      parts.push(orig !== null ? orig : v.slice(from, to));
    }
    const text = parts.join('');
    if (!cut && [...seen].some((p) => p.parts.length > 1) && normalizeSelectionText(text).length > SELECTION_MAX_CHARS) return wholeSource(list, spots, true);
    return { text, partial: null, whole: { at } };
  }

  function blockOf(node) {
    for (let n = node.parentNode; n && n.nodeType === 1; n = parentOf(n)) {
      const tag = tagOf(n);
      if (WEB_BLOCK_TAGS.has(tag) || WEB_LIST_TAGS.has(tag) || n === doc.body) return n;
    }
    return null;
  }

  function textNodesOfRange(range) {
    const root = range && range.commonAncestorContainer;
    if (!root) return null;
    const all = [];
    const hid = new Set();
    const stack = [[root, false]];
    while (stack.length) {
      const [n, skip] = stack.pop();
      if (n.nodeType === 3) {
        all.push(n);
        if (skip || visHidden(n.parentNode)) hid.add(n);
        if (all.length > SEL_PARA_SCAN_MAX) return null;
        continue;
      }
      if (n.nodeType !== 1) continue;
      const tag = tagOf(n);
      const off = skip || (n !== root && skipForContext(n, tag));
      const kids = n.childNodes || [];
      const vis = off ? null : visibleKids(n, tag);
      for (let i = kids.length - 1; i >= 0; i--) stack.push([kids[i], off || (vis !== kids && !Array.prototype.includes.call(vis, kids[i]))]);
    }
    const len = (t) => String(t.nodeValue || '').length;
    const firstIn = (n) => { for (let i = 0; i < all.length; i++) if (isInside(all[i], n)) return i; return -1; };
    const lastIn = (n) => { for (let i = all.length - 1; i >= 0; i--) if (isInside(all[i], n)) return i; return -1; };
    const edge = (c, off, end) => {
      if (!c) return null;
      if (c.nodeType === 3) {
        const i = all.indexOf(c);
        if (i === -1) return null;
        const o = Number.isInteger(off) ? off : (end ? len(c) : 0);
        return [i, Math.min(Math.max(o, 0), len(c))];
      }
      const kids = c.childNodes || [];
      const o = Number.isInteger(off) ? off : (end ? kids.length : 0);
      if (!end) {
        for (let k = o; k < kids.length; k++) { const i = firstIn(kids[k]); if (i !== -1) return [i, 0]; }
        const i = lastIn(c);
        return [i === -1 ? all.length : i + 1, 0];
      }
      for (let k = o - 1; k >= 0; k--) { const i = lastIn(kids[k]); if (i !== -1) return [i, len(all[i])]; }
      const i = firstIn(c);
      return [i === -1 ? -1 : i - 1, i > 0 ? len(all[i - 1]) : 0];
    };
    const a = edge(range.startContainer, range.startOffset, false);
    const b = edge(range.endContainer, range.endOffset, true);
    if (!a || !b) return null;
    const out = [];
    for (let i = a[0]; i <= b[0] && i < all.length; i++) {
      if (i < 0 || hid.has(all[i])) continue;
      const from = i === a[0] ? a[1] : 0;
      const to = i === b[0] ? b[1] : len(all[i]);
      if (to > from) out.push({ node: all[i], from, to });
    }
    return out;
  }

  function isInside(n, anc) {
    for (let x = n; x; x = x.parentNode) if (x === anc) return true;
    return false;
  }

  function parentOf(n) {
    const p = n.parentNode;
    return p && p.nodeType === 11 ? (p.host || null) : p;
  }

  function blockedReason(node) {
    let n = elementOf(node);
    for (let depth = 0; n && n.nodeType === 1 && depth < 256; depth++) {
      const tag = tagOf(n);
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return 'editable';
      if (n.isContentEditable === true) return 'editable';
      const ce = attrOfEl(n, 'contenteditable');
      if (ce !== null && String(ce).toLowerCase() !== 'false') return 'editable';
      const role = String(attrOfEl(n, 'role') || '').toLowerCase();
      if (role === 'textbox' || role === 'combobox') return 'editable';
      if (attrOfEl(n, 'data-imt-tr') !== null) return 'own';
      const id = n.id;
      if (id === BALL_ID || id === LAYER_ID || id === SELECTION_HOST_ID || id === INPUT_HOST_ID || id === WRITE_HOST_ID || id === IMAGE_HOST_ID || id === LIVE_HOST_ID || id === NOTICE_HOST_ID || id === 'dv-web-player') return 'own';
      n = parentOf(n);
    }
    return '';
  }

  function focusInEditable() {
    const a = doc.activeElement;
    return !!a && a.nodeType === 1 && blockedReason(a) === 'editable';
  }

  function langOf(node) {
    let n = elementOf(node);
    while (n && n.nodeType === 1) {
      const l = attrOfEl(n, 'lang');
      if (l) return l;
      n = parentOf(n);
    }
    return '';
  }

  function boxOf(r) {
    const b = r || {};
    return { left: finiteOr(b.left, 0), top: finiteOr(b.top, 0), right: finiteOr(b.right, 0), bottom: finiteOr(b.bottom, 0) };
  }

  function selectable(textNode) {
    const cs = computed(elementOf(textNode));
    return !cs || (cs.userSelect || cs.webkitUserSelect) !== 'none';
  }

  function inkEndRange(range) {
    try {
      const { startContainer, startOffset, endContainer, endOffset, commonAncestorContainer: common } = range;
      const inked = (n, from, to) => /\S/.test(String(n.nodeValue || '').slice(from, to));
      const fromOf = (n) => (n === startContainer ? startOffset : 0);
      if (endContainer.nodeType === 3 && inked(endContainer, fromOf(endContainer), endOffset) && selectable(endContainer)) return null;
      if (typeof range.cloneRange !== 'function' || endContainer.isConnected === false) return null;
      let n = endContainer;
      let down = false;
      if (n.nodeType === 1 && endOffset > 0) { n = n.childNodes[endOffset - 1]; down = true; }
      for (let step = 0; n && step < 512; step++) {
        if (down) {
          while (n.lastChild && step < 512) { n = n.lastChild; step++; }
          if (n.nodeType === 3 && inked(n, fromOf(n)) && selectable(n)) {
            const probe = range.cloneRange();
            probe.setStart(n, fromOf(n));
            probe.setEnd(n, n.nodeValue.length);
            if (Array.prototype.some.call(probe.getClientRects(), (b) => b.width > 0)) {
              const copy = range.cloneRange();
              copy.setEnd(n, n.nodeValue.length);
              return copy.collapsed ? null : copy;
            }
          }
          if (n === startContainer) return null;
        }
        while (n && n !== common && !n.previousSibling) n = n.parentNode;
        if (!n || n === common || n.nodeType === 11) return null;
        n = n.previousSibling;
        down = true;
      }
    } catch (_) { }
    return null;
  }

  function shownRange(range) { return inkEndRange(range) || range; }

  function rectOf(measured) {
    let all = null;
    let last = null;
    try { all = measured.getBoundingClientRect(); } catch (_) { all = null; }
    try {
      const list = typeof measured.getClientRects === 'function' ? measured.getClientRects() : null;
      if (list && list.length) last = list[list.length - 1];
    } catch (_) { last = null; }
    return { all: boxOf(all || last), last: boxOf(last || all) };
  }

  function skipForContext(n, tag) {
    if (tag === 'RT' || tag === 'RP' || WEB_SKIP_MEDIA.has(tag) || WEB_SKIP_FORM.has(tag)) return true;
    if (attrOfEl(n, 'data-imt-tr') !== null) return true;
    const id = n.id;
    if (id === BALL_ID || id === LAYER_ID || id === SELECTION_HOST_ID || id === INPUT_HOST_ID || id === WRITE_HOST_ID || id === IMAGE_HOST_ID || id === LIVE_HOST_ID) return true;
    const ce = attrOfEl(n, 'contenteditable');
    if (ce !== null && String(ce).toLowerCase() !== 'false') return true;
    const role = String(attrOfEl(n, 'role') || '').toLowerCase();
    if (role === 'textbox' || role === 'combobox') return true;
    return hiddenEl(n);
  }

  function hiddenEl(n) {
    if (attrOfEl(n, 'hidden') !== null || attrOfEl(n, 'aria-hidden') === 'true' || attrOfEl(n, 'inert') !== null) return true;
    const cs = computed(n);
    if (cs && (cs.display === 'none' || cs.contentVisibility === 'hidden' || cs.visibility === 'collapse')) return true;
    if (checkVis && !(cs && cs.display === 'contents')) {
      let seen = true;
      try { seen = checkVis.call(n) !== false; } catch (_) { seen = true; }
      if (!seen) return true;
    }
    return false;
  }

  function visHidden(el) {
    const cs = el && el.nodeType === 1 ? computed(el) : null;
    return !!(cs && (cs.visibility === 'hidden' || cs.visibility === 'collapse'));
  }

  function containerHidden(node) {
    let child = null;
    for (let n = elementOf(node), depth = 0; n && n.nodeType === 1 && depth < 512; depth++) {
      if (hiddenEl(n)) return true;
      if (tagOf(n) === 'DETAILS' && attrOfEl(n, 'open') === null) {
        const vis = visibleKids(n, 'DETAILS');
        if (!child || vis.length === 0 || vis[0] !== child) return true;
      }
      if (n === doc.documentElement) break;
      child = n;
      n = parentOf(n);
    }
    return false;
  }

  function visibleKids(n, tag) {
    const kids = n.childNodes || [];
    if (tag !== 'DETAILS' || attrOfEl(n, 'open') !== null) return kids;
    for (let i = 0; i < kids.length; i++) {
      if (kids[i].nodeType === 1 && tagOf(kids[i]) === 'SUMMARY') return [kids[i]];
    }
    return [];
  }

  function setApart(n) {
    const cs = computed(n);
    const up = computed(n.parentNode && n.parentNode.nodeType === 1 ? n.parentNode : null);
    return (!!cs && !/^(inline|contents|none|ruby|run-in)/.test(String(cs.display || 'inline'))) || (!!up && /flex|grid/.test(String(up.display || '')));
  }

  function paraTextOf(node, at, partial, whole) {
    const want = at && at.node && Number.isInteger(at.offset) && at.offset >= 0 ? at : null;
    const start = elementOf(node);
    let root = start;
    for (let n = start, depth = 0; n && n.nodeType === 1 && depth < 256; depth++, n = n.parentNode) {
      if (n === doc.body || n === doc.documentElement) break;
      if (WEB_BLOCK_TAGS.has(tagOf(n))) { root = n; break; }
    }
    if (!root) return { text: '', offset: want ? -1 : undefined };
    return textFrom([root], root, want, partial, whole);
  }

  function textFrom(tops, root, want, partial, whole) {
    const MARK = noProto();
    const GAP = noProto();
    let first = null;
    const parts = [];
    let total = 0;
    let offset = -1;
    let visEl = null;
    let visOff = false;
    const stack = tops.slice().reverse();
    while (stack.length && total < SEL_PARA_SCAN_MAX) {
      const n = stack.pop();
      if (n === MARK) { if (offset === -1) offset = total; continue; }
      if (n === GAP) { parts.push(' '); total += 1; continue; }
      if (n.nodeType === 3) {
        if (n.parentNode !== visEl) { visEl = n.parentNode; visOff = visHidden(visEl); }
        if (visOff) continue;
        const o = partial && partial.has(n) ? null : webSource(n);
        const s = o !== null ? o : String(n.nodeValue || '');
        if (want && n === want.node && offset === -1) offset = total + Math.min(want.offset, s.length);
        if (!first && /\S/.test(s)) first = n;
        parts.push(s);
        total += s.length;
        continue;
      }
      if (n.nodeType !== 1) continue;
      const tag = tagOf(n);
      if (tag === 'BR') {
        if (n.parentNode !== visEl) { visEl = n.parentNode; visOff = visHidden(visEl); }
        if (!visOff) { parts.push(' '); total += 1; }
        continue;
      }
      if (n !== root && skipForContext(n, tag)) continue;
      const seen = visibleKids(n, tag);
      const kids = (whole && seen === n.childNodes && web.sourceKids(n)) || seen;
      if (whole && n !== root && setApart(n)) { parts.push(' '); total += 1; stack.push(GAP); }
      const markAt = want && n === want.node && kids === n.childNodes ? Math.min(want.offset, kids.length) : -1;
      if (markAt === kids.length) stack.push(MARK);
      for (let i = kids.length - 1; i >= 0; i--) {
        stack.push(kids[i]);
        if (i === markAt) stack.push(MARK);
      }
    }
    return { text: parts.join(''), offset: want ? offset : undefined, first };
  }

  function ensureHost() {
    if (host) {
      if (host.isConnected === false && doc.documentElement) {
        if (home.evicted()) return true;
        if (hostReadds >= SEL_HOST_READD_MAX) return false;
        hostReadds++;
        doc.documentElement.appendChild(host);
        diag('sel-host', { action: 'readd', count: hostReadds });
      }
      return true;
    }
    if (!doc.documentElement) return false;
    const h = doc.createElement('div');
    h.id = SELECTION_HOST_ID;
    setImportant(h, { all: 'initial' });
    setImportant(h, {
      position: 'fixed', top: '0', left: '0', width: '0', height: '0', margin: '0', padding: '0', border: '0',
      display: 'block', overflow: 'visible', 'z-index': '2147483647',
    });
    const root = h.attachShadow({ mode: 'closed' });
    const style = doc.createElement('style');
    style.textContent = SEL_CSS;
    const icon = doc.createElement('div');
    icon.className = 'icon';
    icon.setAttribute('role', 'button');
    icon.setAttribute('tabindex', '0');
    const panel = doc.createElement('div');
    panel.className = 'panel';
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('tabindex', '-1');
    const body = doc.createElement('div');
    body.className = 'body';
    const actions = doc.createElement('div');
    actions.className = 'actions off';
    const note = doc.createElement('span');
    note.className = 'note';
    const copy = doc.createElement('button');
    copy.className = 'copy';
    copy.setAttribute('type', 'button');
    actions.appendChild(note);
    actions.appendChild(copy);
    panel.appendChild(body);
    panel.appendChild(actions);
    root.appendChild(style);
    root.appendChild(icon);
    root.appendChild(panel);
    for (const node of [icon, copy]) {
      node.addEventListener('pointerdown', g(keepSelection, 'sel-keep'));
      node.addEventListener('mousedown', g(keepSelection, 'sel-keep'));
    }
    icon.addEventListener('click', g(onIconClick, 'sel-icon-click'));
    icon.addEventListener('pointerenter', g(onIconEnter, 'sel-icon-enter'));
    icon.addEventListener('pointerleave', g(clearHover, 'sel-icon-leave'));
    icon.addEventListener('blur', g(onIconBlur, 'sel-icon-blur'));
    icon.addEventListener('keydown', g(onIconKey, 'sel-icon-key'));
    copy.addEventListener('click', g(onCopyClick, 'sel-copy-click'));
    body.addEventListener('pointerdown', g(onBodyDown, 'sel-body-down'));
    for (const type of SEL_HOST_STOP_EVENTS) listen(h, type, home.keepClickInside);
    host = h;
    rootEl = root;
    iconEl = icon;
    panelEl = panel;
    bodyEl = body;
    actionsEl = actions;
    noteEl = note;
    copyEl = copy;
    applyLang();
    doc.documentElement.appendChild(h);
    diag('sel-host', { action: 'mount' });
    return true;
  }

  function applyLang() {
    if (!host) return;
    const lang = uiLang();
    iconEl.textContent = lang === 'en' ? 'T' : (lang === 'ja' ? '訳' : '譯');
    iconEl.setAttribute('title', t('selTranslate', lang));
    iconEl.setAttribute('aria-label', t('selTranslate', lang));
    copyEl.textContent = t('selCopy', lang);
    panelEl.style.setProperty('font-family', fontFamilyFor(langTagFor(lang)));
  }

  function keepSelection(e) {
    if (e && typeof e.preventDefault === 'function') e.preventDefault();
    pressingSelf = true;
  }

  function fromSelf(e) {
    if (!host || !e) return false;
    try {
      if (typeof e.composedPath === 'function') {
        const path = e.composedPath();
        if (path && typeof path.length === 'number') {
          for (let i = 0; i < path.length; i++) if (path[i] === host) return true;
        }
      }
    } catch (_) { }
    for (let n = e.target, depth = 0; n && depth < 256; depth++) {
      if (n === host) return true;
      n = n.parentNode || n.host || null;
    }
    return false;
  }

  function viewW() { return finiteOr(win.innerWidth, 0); }
  function viewH() { return finiteOr(win.innerHeight, 0); }

  function place(el, pos) {
    el.style.setProperty('left', `${pos.left}px`);
    el.style.setProperty('top', `${pos.top}px`);
  }

  function placeIcon(last) {
    place(iconEl, selectionAnchorPos({ left: last.right + 2, top: last.top, bottom: last.bottom }, viewW(), viewH(), SEL_ICON_PX, SEL_ICON_PX, { gap: 2 }));
  }

  function showIcon() {
    if (!pending || !ensureHost()) return;
    home.homeFor(pending.anchor);
    phase = 'icon';
    openHref = location.href;
    panelEl.classList.remove('show');
    placeIcon(pending.rect.last);
    iconEl.classList.add('show');
    watchScroll();
    diag('sel-icon', { chars: pending.text.length, trigger: cacheView.trigger });
  }

  const SCROLL_OPTS = { capture: true, passive: true };
  function watchScroll() {
    const want = phase === 'icon' && !dead;
    if (want && !scrollFn) {
      scrollFn = g(onScroll, 'sel-scroll');
      win.addEventListener('scroll', scrollFn, SCROLL_OPTS);
      listeners.push([win, 'scroll', scrollFn, SCROLL_OPTS]);
    } else if (!want && scrollFn) {
      const fn = scrollFn;
      scrollFn = null;
      try { win.removeEventListener('scroll', fn, SCROLL_OPTS); } catch (_) { }
      for (let i = listeners.length - 1; i >= 0; i--) if (listeners[i][2] === fn) listeners.splice(i, 1);
    }
  }

  function onScroll(e) {
    if (!e || e.isTrusted !== true) return;
    repositionIcon();
  }

  function hideIcon() {
    clearHover();
    if (iconEl) iconEl.classList.remove('show');
  }

  function repositionIcon() {
    if (phase !== 'icon' || !pending || !iconEl) return;
    const cur = currentSelection();
    if (!cur) return;
    if (normalizeSelectionText(cur.raw) !== pending.text) { hideIcon(); return; }
    const r = cur.range;
    const shown = shownRange(r);
    pending.anchor = shown.commonAncestorContainer;
    pending.contextRoot = r.commonAncestorContainer;
    pending.start = { node: r.startContainer, offset: r.startOffset };
    pending.partial = cur.partial || null;
    pending.whole = cur.whole || null;
    pending.langHint = langOf(pending.anchor) || attrOfEl(doc.documentElement, 'lang') || '';
    home.homeFor(pending.anchor);
    const rect = rectOf(shown);
    pending.rect = rect;
    const a = rect.all;
    if (!(a.bottom > 0 && a.top < viewH() && a.right > 0 && a.left < viewW())) { hideIcon(); return; }
    placeIcon(rect.last);
    iconEl.classList.add('show');
  }

  function liveSelectionRect() {
    if (!pending || !reqStart) return null;
    const cur = currentSelection();
    if (!cur || normalizeSelectionText(cur.raw) !== pending.text) return null;
    if (cur.range.startContainer !== reqStart.node || cur.range.startOffset !== reqStart.offset) return null;
    const a = rectOf(shownRange(cur.range)).all;
    return a.bottom > 0 && a.top < viewH() && a.right > 0 && a.left < viewW() ? a : null;
  }

  function placePanel(fresh) {
    if (!panelEl || !pending) return;
    let b = null;
    try { b = panelEl.getBoundingClientRect(); } catch (_) { b = null; }
    const w = b && b.width > 0 ? b.width : SEL_PANEL_MAX_W;
    const h = b && b.height > 0 ? b.height : 80;
    const live = fresh || !panelAt ? pending.rect.all : liveSelectionRect();
    if (live) {
      const pos = selectionAnchorPos(live, viewW(), viewH(), w, h);
      panelAt = { left: pos.left, top: pos.top };
      place(panelEl, pos);
      return;
    }
    const m = 8;
    const clamp = (v, lo, hi) => Math.round(Math.min(Math.max(v, lo), Math.max(lo, hi)));
    place(panelEl, { left: clamp(panelAt.left, m, viewW() - w - m), top: clamp(panelAt.top, m, viewH() - h - m) });
  }

  function panelSelectable(on) {
    if (on) panelEl.style.removeProperty('user-select');
    else panelEl.style.setProperty('user-select', 'none');
  }

  function onBodyDown() {
    if (panelEl.style.getPropertyValue('user-select') !== 'none') return;
    panelSelectable(true);
    try { getSel.call(win).removeAllRanges(); } catch (_) { }
  }

  function openPanel() {
    iconEl.classList.remove('show');
    panelEl.classList.add('show');
  }

  function el(tag, cls, text) {
    const e = doc.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  }

  function renderLoading() {
    resultText = '';
    bodyEl.textContent = '';
    const box = el('div', 'loading');
    box.appendChild(el('span', 'spin'));
    box.appendChild(el('span', '', t(aiOfModel(cacheView.model) === 'gpt' ? 'selLoadingGpt' : 'selLoading', uiLang())));
    bodyEl.appendChild(box);
    actionsEl.className = 'actions off';
    noteEl.textContent = '';
    openPanel();
    placePanel(true);
  }

  function renderError(key) {
    resultText = '';
    bodyEl.textContent = '';
    bodyEl.appendChild(el('div', 'err', t(key, uiLang())));
    actionsEl.className = 'actions off';
    noteEl.textContent = '';
    openPanel();
    placePanel();
  }

  function renderResult(res, targetLang, note) {
    const tag = langTagFor(targetLang);
    const font = fontFamilyFor(tag);
    const own = (e) => { e.setAttribute('lang', tag); e.style.setProperty('font-family', font); return e; };
    bodyEl.textContent = '';
    bodyEl.appendChild(own(el('div', res.kind === 'text' ? 'tr text' : 'tr', res.translation)));
    if (res.kind === 'word') {
      if (res.reading) bodyEl.appendChild(el('div', 'reading', res.reading));
      if (res.senses.length) {
        const list = el('div', 'senses');
        for (const s of res.senses) {
          const row = own(el('div', 'sense'));
          row.appendChild(el('span', 'pos', s.pos));
          row.appendChild(el('span', 'meaning', s.meaning));
          list.appendChild(row);
        }
        bodyEl.appendChild(list);
      }
    }
    if (note) bodyEl.appendChild(el('div', 'fb', t(note, uiLang())));
    resultText = res.translation;
    actionsEl.className = 'actions';
    noteEl.textContent = '';
    openPanel();
    placePanel();
  }

  function renderPartial(s, text, targetLang) {
    if (s.partText && s.partText.parentNode && s.partText.parentNode.parentNode === bodyEl) {
      s.partText.nodeValue = text;
    } else {
      const tag = langTagFor(targetLang);
      const box = el('div', 'tr text part');
      box.setAttribute('lang', tag);
      box.style.setProperty('font-family', fontFamilyFor(tag));
      s.partText = doc.createTextNode(text);
      box.appendChild(s.partText);
      box.appendChild(el('span', 'spin'));
      bodyEl.textContent = '';
      bodyEl.appendChild(box);
      resultText = '';
      actionsEl.className = 'actions off';
      noteEl.textContent = '';
      openPanel();
    }
    placePanel();
  }

  function closeAll(why) {
    const was = phase;
    seq++;
    stopStream(true);
    abortInflight();
    clearHover();
    phase = 'idle';
    pending = null;
    lastKey = '';
    resultText = '';
    openHref = '';
    pressingSelf = false;
    panelAt = null;
    reqStart = null;
    watchScroll();
    if (iconEl) iconEl.classList.remove('show');
    if (panelEl) panelEl.classList.remove('show');
    if (was !== 'idle') diag('sel-close', { why, from: was });
    home.back();
  }

  function navCheck() {
    if (phase !== 'idle' && openHref && location.href !== openHref) closeAll('nav');
  }

  function skip(why) {
    if (phase === 'icon') closeAll('skip');
    diag('sel-skip', { reason: why });
  }

  function evaluate(source) {
    if (phase === 'panel') return;
    const cur = currentSelection();
    const text = cur ? normalizeSelectionText(cur.raw) : '';
    if (!cur || !normalizeWebText(text)) {
      if (phase === 'icon') closeAll('collapsed');
      return;
    }
    if (sitePlayerOpen) { skip('player'); return; }
    if (doc.fullscreenElement) { skip('fullscreen'); return; }
    if (isWriteHost(doc.activeElement)) { skip('own'); return; }
    const r = cur.range;
    const where = blockedReason(r.startContainer) || blockedReason(r.endContainer) || blockedReason(r.commonAncestorContainer)
      || (focusInEditable() ? 'editable' : '');
    if (where) { skip(where); return; }
    const site = selectionSiteReason(location.hostname, cacheView);
    if (site) {
      if (!recheckDone && source !== 'recheck') recheck();
      skip(site);
      return;
    }
    const shown = shownRange(r);
    const anchor = shown.commonAncestorContainer;
    const langHint = langOf(anchor) || attrOfEl(doc.documentElement, 'lang') || '';
    const why = selectionSkipReason(text, { targetLang: cacheView.targetLang, translateSameLang: cacheView.translateSameLang, langHint });
    if (why) { skip(why); return; }
    const key = `${location.href}\u0000${text}${cur.whole ? `\u0000${cur.picked}` : ''}`;
    if (phase === 'icon' && key === lastKey) { repositionIcon(); return; }
    pending = { text, anchor, contextRoot: r.commonAncestorContainer, start: { node: r.startContainer, offset: r.startOffset }, langHint, rect: rectOf(shown), href: location.href, partial: cur.partial || null, whole: cur.whole || null };
    lastKey = key;
    if (cacheView.trigger === 'direct') {
      if (key === lastDirectKey) return;
      lastDirectKey = key;
      activate('direct');
      return;
    }
    showIcon();
  }

  function recheck() {
    recheckDone = true;
    if (!pairedOrigin()) return;
    if (readCredential() === '') return;
    selRequest('GET', '/api/settings', undefined, REQUEST_TIMEOUT_MS, (r) => {
      const out = settingsOutcome({ hasCredential: true, status: r.status, failure: r.failure, json: r.json });
      diag('sel-settings', { ok: out.ok, status: Number(r.status) || 0, why: 'recheck', issue: out.ok ? null : out.issue });
      if (!out.ok) return;
      const settings = r.json.settings;
      cacheView = selectionSettingsView(settings);
      writeStored(SETTINGS_CACHE_KEY, toJson(settingsCacheFrom(settings)));
      const uiNow = uiLangToStore(settings, readStored('uiLang', ''));
      if (uiNow) writeStored('uiLang', uiNow);
      applyLang();
      if (phase === 'idle' && !selectionSiteReason(location.hostname, cacheView)) evaluate('recheck');
    });
  }

  function onSaved() {
    const next = { ...selectionCacheView(readStored(SETTINGS_CACHE_KEY, '')), timeoutMs: cacheView.timeoutMs };
    if (toJson(next) === toJson(cacheView)) return;
    cacheView = next;
    recheckDone = false;
    if (cacheView.trigger !== 'hover') clearHover();
    applyLang();
    if (phase === 'icon' && selectionSiteReason(location.hostname, cacheView)) closeAll('setting');
  }

  function activate(source) {
    if (!pending || !ensureHost()) return;
    home.homeFor(pending.anchor);
    clearHover();
    stopStream(true);
    abortInflight();
    const my = ++seq;
    const p = pending;
    reqStart = p.start ? { node: p.start.node, offset: p.start.offset } : null;
    phase = 'panel';
    watchScroll();
    openHref = location.href;
    panelSelectable(!home.inside());
    renderLoading();
    diag('sel-trigger', { source, chars: p.text.length });
    callHost(loaderHost, 'notifyPlayerOpen');
    if (!pairedOrigin() || readCredential() === '') {
      diag('sel-settings', { ok: false, status: 0, issue: 'notPaired' });
      renderError('notPaired');
      return;
    }
    inflight = selRequest('GET', '/api/settings', undefined, REQUEST_TIMEOUT_MS, (r) => {
      if (my !== seq) return;
      inflight = null;
      const out = settingsOutcome({ hasCredential: true, status: r.status, failure: r.failure, json: r.json });
      if (!out.ok) {
        diag('sel-settings', { ok: false, status: Number(r.status) || 0, failure: r.failure || null, issue: out.issue });
        renderError(out.issue);
        return;
      }
      const settings = r.json.settings;
      const v = selectionSettingsView(settings);
      cacheView = v;
      writeStored(SETTINGS_CACHE_KEY, toJson(settingsCacheFrom(settings)));
      const uiNow = uiLangToStore(settings, readStored('uiLang', ''));
      if (uiNow) writeStored('uiLang', uiNow);
      applyLang();
      if (location.href !== p.href) { closeAll('nav'); return; }
      const why = selectionSiteReason(location.hostname, v)
        || selectionSkipReason(p.text, { targetLang: v.targetLang, translateSameLang: v.translateSameLang, langHint: p.langHint })
        || (selectionTriggerAllowed(v.trigger, source) ? '' : 'trigger');
      diag('sel-settings', { ok: true, status: r.status, pass: !why, reason: why || null });
      if (why === 'trigger') {
        panelEl.classList.remove('show');
        showIcon();
        return;
      }
      if (why) { closeAll('setting'); return; }
      send(my, p, v, source);
    });
  }

  function send(my, p, v, source) {
    if (containerHidden(p.anchor) || (p.start && containerHidden(p.start.node))
      || visHidden(elementOf((p.start && p.start.node) || p.anchor))) {
      diag('sel-skip', { reason: 'hidden' });
      closeAll('hidden');
      return;
    }
    const para = p.whole ? paraTextOf(p.contextRoot, p.whole.at || p.start, null, true) : paraTextOf(p.contextRoot, p.start, p.partial);
    const context = buildSelectionContext(para.text, p.text, SELECTION_CONTEXT_MAX_CHARS, para.offset);
    const body = noProto();
    body.text = p.text;
    if (context) body.context = context;
    const pageTitle = webPageTitleOf(doc.title);
    if (pageTitle) body.pageTitle = pageTitle;
    body.targetLang = v.targetLang;
    const href = location.href;
    const t0 = performance.now();
    const ctxChars = context ? context.length : 0;
    if (aiOfModel(v.model) === 'gpt') renderLoading();
    diag('sel-send', { chars: p.text.length, ctx: ctxChars, timeoutMs: v.timeoutMs, source });
    if (legacyOnly) sendLegacy(my, body, v, t0, href);
    else startStream(my, body, v, t0, href);
  }

  function droppedByNav(href, t0) {
    if (location.href === href) return false;
    diag('sel-result', { ok: false, dropped: 'nav', ms: Math.round(performance.now() - t0) });
    closeAll('nav');
    return true;
  }

  function showOutcome(out, ms, v) {
    if (out.ok) {
      diag('sel-result', out.fallback ? { ok: true, status: 200, ms, kind: out.result.kind, cached: out.cached, fallback: out.fallback }
        : { ok: true, status: 200, ms, kind: out.result.kind, cached: out.cached });
      renderResult(out.result, v.targetLang, fallbackNoteKey(out.fallback, v.model));
      return;
    }
    if (out.key === null) return;
    diag('sel-result', { ok: false, status: out.status, code: out.code || null, ms, issue: out.key });
    renderError(out.key);
  }

  function sendLegacy(my, body, v, t0, href) {
    inflight = selRequest('POST', SELECTION_PATH, body, v.timeoutMs, (r) => {
      if (my !== seq) return;
      inflight = null;
      if (droppedByNav(href, t0)) return;
      showOutcome(selectionOutcome(r), Math.round(performance.now() - t0), v);
    });
  }

  function startStream(my, body, v, t0, href) {
    const s = { my, id: null, v, t0, href, timer: null, deadline: null, polls: 0, revs: 0, rev: null, text: null, first: null, fails: 0, partText: null };
    stream = s;
    inflight = selRequest('POST', SELECTION_START_PATH, body, v.timeoutMs, (r) => {
      const st = selectionStreamStep(r, 'start');
      if (stream !== s || my !== seq) {
        if (st.step === 'id') sendCancel(st.id);
        return;
      }
      inflight = null;
      if (st.step === 'legacy') {
        legacyOnly = true;
        diag('sel-legacy', { status: Number(r.status) || 0 });
      }
      if (st.step === 'id') s.id = st.id;
      if (droppedByNav(href, t0)) return;
      if (st.step === 'legacy') {
        stream = null;
        sendLegacy(my, body, v, t0, href);
        return;
      }
      if (st.step !== 'id') { endStream(s, st.outcome, false); return; }
      s.deadline = setTimeout(g(() => {
        s.deadline = null;
        if (stream === s) endStream(s, { ok: false, key: 'selTimeout', status: 0, code: '' }, true);
      }, 'sel-deadline'), Math.max(0, v.timeoutMs - (performance.now() - t0)));
      pollStream(s);
    });
  }

  function schedulePoll(s, ms) {
    if (ms <= 0) { pollStream(s); return; }
    s.timer = setTimeout(g(() => { s.timer = null; pollStream(s); }, 'sel-poll-wait'), ms);
  }

  function pollStream(s) {
    if (stream !== s) return;
    s.polls++;
    const body = noProto();
    body.id = s.id;
    inflight = selRequest('POST', SELECTION_POLL_PATH, body, SEL_POLL_TIMEOUT_MS, (r) => {
      if (stream !== s || s.my !== seq) return;
      inflight = null;
      if (droppedByNav(s.href, s.t0)) return;
      const st = selectionStreamStep(r, 'poll');
      if (st.step === 'retry') {
        if (++s.fails >= SEL_POLL_MAX_FAILS) endStream(s, st.outcome, true);
        else schedulePoll(s, SEL_POLL_IDLE_MS);
        return;
      }
      s.fails = 0;
      if (st.step !== 'partial') { endStream(s, st.outcome, false); return; }
      const same = st.text === s.text && (s.rev === null || st.rev === s.rev);
      if (s.rev !== null && st.rev !== s.rev) s.revs++;
      s.rev = st.rev;
      if (st.text !== s.text) {
        s.text = st.text;
        if (st.text === null) { s.partText = null; renderLoading(); }
        else {
          if (s.first === null) s.first = Math.round(performance.now() - s.t0);
          renderPartial(s, st.text, s.v.targetLang);
        }
      }
      schedulePoll(s, same ? SEL_POLL_IDLE_MS : 0);
    });
  }

  function endStream(s, out, cancel) {
    stopStream(cancel);
    abortInflight();
    const ms = Math.round(performance.now() - s.t0);
    if (out.key !== null || out.ok) diag('sel-stream', { first: s.first, polls: s.polls, done: ms, revs: s.revs });
    showOutcome(out, ms, s.v);
  }

  function fallbackCopy(value) {
    if (!execCmd || !rootEl) return false;
    const ta = doc.createElement('textarea');
    ta.className = 'ta';
    ta.setAttribute('readonly', '');
    ta.setAttribute('aria-hidden', 'true');
    ta.value = value;
    rootEl.appendChild(ta);
    let ok = false;
    try {
      ta.select();
      ok = execCmd.call(doc, 'copy') === true;
    } catch (_) {
      ok = false;
    }
    try { ta.remove(); } catch (_) { }
    return ok;
  }

  function copyResult(value) {
    const my = seq;
    const done = (ok, via) => {
      if (my !== seq || !noteEl) return;
      noteEl.textContent = t(ok ? 'selCopied' : 'selCopyFailed', uiLang());
      diag('sel-copy', { ok, via });
    };
    if (clipWrite) {
      let pr = null;
      try { pr = clipWrite.call(clip, value); } catch (_) { pr = null; }
      if (pr && typeof pr.then === 'function') {
        pr.then(g(() => done(true, 'clipboard'), 'sel-copy'), g(() => done(fallbackCopy(value), 'execCommand'), 'sel-copy'));
        return;
      }
    }
    done(fallbackCopy(value), 'execCommand');
  }

  function onIconClick(e) {
    if (!e || e.isTrusted !== true || phase !== 'icon') return;
    activate('click');
  }

  function onIconKey(e) {
    if (!e || e.isTrusted !== true || phase !== 'icon') return;
    const k = String(e.key || '');
    if (k !== 'Enter' && k !== ' ' && k !== 'Spacebar') return;
    if (typeof e.preventDefault === 'function') e.preventDefault();
    if (e.repeat === true) return;
    activate('click');
    if (phase === 'panel' && panelEl) {
      try { panelEl.focus({ preventScroll: true }); } catch (_) { }
    }
  }

  function onIconEnter(e) {
    if (!e || e.isTrusted !== true || phase !== 'icon' || cacheView.trigger !== 'hover' || hoverTimer !== null) return;
    hoverTimer = setTimeout(g(() => {
      hoverTimer = null;
      if (phase === 'icon') activate('hover');
    }, 'sel-hover'), SEL_HOVER_MS);
  }

  function onCopyClick(e) {
    if (!e || e.isTrusted !== true || phase !== 'panel' || !resultText) return;
    copyResult(resultText);
  }

  function onMouseUp(e) {
    if (!e || e.isTrusted !== true) return;
    if (fromSelf(e)) { pressingSelf = false; return; }
    pressingSelf = false;
    if (typeof e.button === 'number' && e.button !== 0) return;
    navCheck();
    evaluate('mouse');
  }

  function onKeyUp(e) {
    if (!e || e.isTrusted !== true || fromSelf(e)) return;
    const k = String(e.key || '');
    if (!(e.shiftKey === true || k === 'Shift' || ((e.ctrlKey === true || e.metaKey === true) && k.toLowerCase() === 'a'))) return;
    navCheck();
    evaluate('key');
  }

  function onSelectionChange(e) {
    if (!e || e.isTrusted !== true) return;
    if (lastDirectKey && !currentSelection()) lastDirectKey = '';
    if (phase !== 'icon' || pressingSelf || home.focused()) return;
    if (!currentSelection()) { closeAll('collapsed'); return; }
    repositionIcon();
  }

  function onIconBlur() {
    if (phase !== 'icon' || pressingSelf || home.focused()) return;
    if (!currentSelection()) closeAll('collapsed');
  }

  function onPointerDown(e) {
    if (!e || e.isTrusted !== true) return;
    if (fromSelf(e)) { pressingSelf = true; return; }
    pressingSelf = false;
    if (phase !== 'idle') closeAll('outside');
  }

  function onPointerUp(e) {
    if (!e || e.isTrusted !== true) return;
    pressingSelf = false;
  }

  function onKeyDown(e) {
    if (!e || e.isTrusted !== true || phase === 'idle') return;
    if (e.key === 'Escape' || e.key === 'Esc') closeAll('esc');
  }

  function onNavEvent() {
    if (phase !== 'idle') closeAll('nav');
  }

  function onFullscreen() {
    if (doc.fullscreenElement && phase !== 'idle') closeAll('fullscreen');
  }

  function setSitePlayerOpen(open) {
    sitePlayerOpen = open === true;
    if (sitePlayerOpen && phase !== 'idle') closeAll('player');
  }

  // ---- 啟動（閒置）：只讀快照、聽事件 ----
  diag('sel-init', { trigger: cacheView.trigger, reason: selectionSiteReason(location.hostname, cacheView), available: !!getSel });
  if (getSel) {
    listen(win, 'mouseup', onMouseUp, true);
    listen(win, 'keyup', onKeyUp, true);
    listen(win, 'pointerdown', onPointerDown, true);
    listen(win, 'pointerup', onPointerUp, true);
    listen(win, 'pointercancel', onPointerUp, true);
    listen(win, 'keydown', onKeyDown, true);
    listen(win, 'popstate', onNavEvent);
    listen(win, 'hashchange', onNavEvent);
    listen(doc, 'selectionchange', onSelectionChange);
    listen(doc, 'fullscreenchange', onFullscreen);
    watchSettings(g(onSaved, 'sel-saved'));
  }

  return {
    isDead: () => dead,
    phase: () => phase,
    setSitePlayerOpen: g(setSitePlayerOpen, 'sel-site-player'),
  };
}

// 輸入框翻譯（輸入框打好字 → 快捷鍵 → 換成譯文；plans/imt-lite-m5-input.md 第 2 批、Claude 修訂與審查後修訂）

const INPUT_HOST_ID = 'yakuru-input';
const INP_TIP_MS = 2000;
const INP_ERROR_MS = 4000;
const INP_UNDO_MS = 10000;
const INP_HOST_READD_MAX = 3;
const INP_OK_KEYS = new Set(['inpLoading', 'inpDone', 'inpDoneUndo', 'inpUndone', 'inpSameLang', 'wrtInserted', 'wrtInsertedUndo']);

const INP_CSS = [
  '.tip{position:fixed;box-sizing:border-box;display:none;align-items:center;gap:8px;max-width:360px;padding:6px 10px;border-radius:6px;'
    + 'background:rgba(32,32,32,.92);color:#fff;font:400 13px/1.4 "Segoe UI",system-ui,sans-serif;letter-spacing:normal;text-align:left;'
    + 'white-space:normal;overflow-wrap:anywhere;box-shadow:0 2px 8px rgba(0,0,0,.3);pointer-events:auto;}',
  '.tip.show{display:flex;}',
  '.msg{white-space:pre-line;}',
  '.tip.err{background:rgba(150,30,30,.94);}',
  '.undo{all:unset;display:none;cursor:pointer;font-size:12px;line-height:1.4;padding:1px 8px;border-radius:4px;border:1px solid rgba(255,255,255,.5);color:inherit;}',
  '.undo.show{display:inline-block;}',
  '.undo:hover{background:rgba(255,255,255,.12);}',
  '.undo:focus-visible{outline:2px solid #8ab4f8;outline-offset:1px;}',
].join('\n');

function startInput(diag, loaderHost) {
  const sendXhr = makeParallelXhr(GM_xmlhttpRequest);
  const getStored = GM_getValue;
  const putStored = GM_setValue;
  const toJson = JSON.stringify;
  const fromJson = JSON.parse;
  const bareObject = Object.create;
  const noProto = () => bareObject(null);
  const readStored = (k, d) => { try { return getStored(k, d); } catch (_) { return d; } };
  const writeStored = (k, v) => { try { putStored(k, v); return true; } catch (_) { return false; } };
  const parseSafe = (text) => { try { return fromJson(text); } catch (_) { return undefined; } };
  const win = window;
  const doc = document;
  const execCmd = typeof doc.execCommand === 'function' ? doc.execCommand : null;
  const EventCtor = typeof Event === 'function' ? Event : null;
  const setterOf = (proto) => {
    try {
      const d = proto ? Object.getOwnPropertyDescriptor(proto, 'value') : null;
      return d && typeof d.set === 'function' ? d.set : null;
    } catch (_) { return null; }
  };
  const setInputValue = setterOf(typeof HTMLInputElement === 'function' ? HTMLInputElement.prototype : null);
  const setAreaValue = setterOf(typeof HTMLTextAreaElement === 'function' ? HTMLTextAreaElement.prototype : null);
  const nowMs = () => performance.now();
  const computed = (el) => {
    try { return el && typeof getComputedStyle === 'function' ? getComputedStyle(el) : null; } catch (_) { return null; }
  };

  let cacheView = inputCacheView(readStored(SETTINGS_CACHE_KEY, ''));
  let dead = false;
  let sitePlayerOpen = false;
  let composing = false;
  const seenPasswords = new WeakSet();
  let seq = 0;
  let job = null;
  let undoRec = null;
  let tipTimer = null;
  const listeners = [];
  let host = null;
  let tipEl = null;
  let msgEl = null;
  let undoBtn = null;
  let hostReadds = 0;
  const home = createDialogHome({ doc, computed, host: () => host, diag, name: 'inp' });

  function uiLang() { return pickUiLang(cacheView.uiLang || readStored('uiLang', ''), navigatorLang()); }

  function g(fn, label) {
    return function guarded(...args) {
      if (dead) return undefined;
      try {
        return fn.apply(this, args);
      } catch (e) {
        crash(label, e);
        return undefined;
      }
    };
  }

  function crash(label, e) {
    if (dead) return;
    diag('inp-error', { where: label || null, message: errMsg(e) });
    dead = true;
    seq++;
    if (job) endJob(job);
    undoRec = null;
    if (tipTimer !== null) clearTimeout(tipTimer);
    tipTimer = null;
    for (const [target, type, fn, opts] of listeners.splice(0)) {
      try { target.removeEventListener(type, fn, opts); } catch (_) { }
    }
    try { if (host) host.remove(); } catch (_) { }
    host = null;
  }

  function listen(target, type, fn, opts) {
    const h = g(fn, `inp-${type}`);
    target.addEventListener(type, h, opts);
    listeners.push([target, type, h, opts]);
  }

  function inpRequest(method, path, body, timeoutMs, cb) {
    let finished = false;
    const done = g((r) => {
      if (finished) return;
      finished = true;
      cb(r);
    }, 'inp-request');
    const origin = pairedOrigin();
    if (!isAllowedServerOrigin(origin)) {
      done({ status: 0, failure: 'network' });
      return null;
    }
    const headers = noProto();
    headers['X-Token'] = readCredential();
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const opts = noProto();
    opts.method = method;
    opts.url = origin + path;
    opts.headers = headers;
    if (body !== undefined) opts.data = toJson(body);
    opts.timeout = timeoutMs;
    opts.anonymous = true;
    opts.onload = (r) => done({ status: r && r.status, json: parseSafe(r && r.responseText) });
    opts.onerror = () => done({ status: 0, failure: 'network' });
    opts.ontimeout = () => done({ status: 0, failure: 'timeout' });
    opts.onabort = () => done({ status: 0, failure: 'abort' });
    try {
      return sendXhr(opts);
    } catch (_) {
      done({ status: 0, failure: 'network' });
      return null;
    }
  }

  function targetOf(e) {
    try {
      if (typeof e.composedPath === 'function') {
        const p = e.composedPath();
        if (p && p.length && p[0]) return p[0];
      }
    } catch (_) { }
    return e.target || null;
  }

  function deepActive() {
    let a = doc.activeElement || null;
    for (let depth = 0; a && depth < 32; depth++) {
      const r = a.shadowRoot;
      if (!r || !r.activeElement) break;
      a = r.activeElement;
    }
    return a;
  }

  function markPassword(el) {
    if (!el || el.nodeType !== 1 || tagOf(el) !== 'INPUT') return;
    const ta = String(attrOfEl(el, 'type') || '').toLowerCase();
    const tp = String(el.type || '').toLowerCase();
    if (ta === 'password' || tp === 'password') seenPasswords.add(el);
  }

  function formOf(el) {
    try { if (el.form && el.form.nodeType === 1) return el.form; } catch (_) { }
    for (let n = el.parentNode, depth = 0; n && n.nodeType === 1 && depth < 64; n = n.parentNode, depth++) {
      if (tagOf(n) === 'FORM') return n;
    }
    return null;
  }

  function samePasswordInForm(el) {
    const name = attrOfEl(el, 'name');
    const id = attrOfEl(el, 'id');
    if (!name && !id) return false;
    const f = formOf(el);
    if (!f) return false;
    let list = [];
    try { list = f.querySelectorAll('input[type="password"]') || []; } catch (_) { list = []; }
    for (let i = 0; i < list.length; i++) {
      const p = list[i];
      if (p === el) continue;
      if ((name && attrOfEl(p, 'name') === name) || (id && attrOfEl(p, 'id') === id)) return true;
    }
    return false;
  }

  function eligible(el) {
    if (!el || el.nodeType !== 1) return false;
    markPassword(el);
    return isEligibleInputMeta({
      tag: tagOf(el),
      typeAttr: attrOfEl(el, 'type'),
      typeProp: tagOf(el) === 'INPUT' ? el.type : '',
      wasPassword: seenPasswords.has(el),
      autocomplete: attrOfEl(el, 'autocomplete'),
      readOnly: el.readOnly === true || attrOfEl(el, 'readonly') !== null,
      disabled: el.disabled === true || attrOfEl(el, 'disabled') !== null,
      contentEditable: el.isContentEditable === true,
      name: attrOfEl(el, 'name'),
      id: attrOfEl(el, 'id'),
      placeholder: attrOfEl(el, 'placeholder'),
      ariaLabel: attrOfEl(el, 'aria-label'),
      samePasswordName: samePasswordInForm(el),
    });
  }

  function ensureHost() {
    if (host) {
      if (host.isConnected === false && doc.documentElement) {
        if (home.evicted()) return true;
        if (hostReadds >= INP_HOST_READD_MAX) return false;
        hostReadds++;
        doc.documentElement.appendChild(host);
        diag('inp-host', { action: 'readd', count: hostReadds });
      }
      return true;
    }
    if (!doc.documentElement) return false;
    const h = doc.createElement('div');
    h.id = INPUT_HOST_ID;
    setImportant(h, { all: 'initial' });
    setImportant(h, {
      position: 'fixed', top: '0', left: '0', width: '0', height: '0', margin: '0', padding: '0', border: '0',
      display: 'block', overflow: 'visible', 'z-index': '2147483647',
    });
    const root = h.attachShadow({ mode: 'closed' });
    const style = doc.createElement('style');
    style.textContent = INP_CSS;
    const tip = doc.createElement('div');
    tip.className = 'tip';
    tip.setAttribute('role', 'status');
    const msg = doc.createElement('span');
    msg.className = 'msg';
    const undo = doc.createElement('button');
    undo.className = 'undo';
    undo.setAttribute('type', 'button');
    tip.appendChild(msg);
    tip.appendChild(undo);
    root.appendChild(style);
    root.appendChild(tip);
    undo.addEventListener('pointerdown', g(keepFocus, 'inp-keep'));
    undo.addEventListener('mousedown', g(keepFocus, 'inp-keep'));
    undo.addEventListener('click', g(onUndoClick, 'inp-undo-click'));
    for (const type of SEL_HOST_STOP_EVENTS) listen(h, type, home.keepClickInside);
    host = h;
    tipEl = tip;
    msgEl = msg;
    undoBtn = undo;
    doc.documentElement.appendChild(h);
    diag('inp-host', { action: 'mount' });
    return true;
  }

  function keepFocus(e) {
    if (e && typeof e.preventDefault === 'function') e.preventDefault();
  }

  function clearTipTimer() {
    if (tipTimer !== null) clearTimeout(tipTimer);
    tipTimer = null;
  }

  function hideTip() {
    clearTipTimer();
    if (tipEl) tipEl.className = 'tip';
    home.back();
  }

  function showTip(el, key, ms, withUndo, note) {
    if (!ensureHost()) return;
    home.homeFor(el);
    clearTipTimer();
    const lang = uiLang();
    msgEl.textContent = note ? `${t(key, lang)}\n${t(note, lang)}` : t(key, lang);
    undoBtn.textContent = t('inpUndo', lang);
    undoBtn.className = withUndo ? 'undo show' : 'undo';
    tipEl.style.setProperty('font-family', fontFamilyFor(langTagFor(lang)));
    tipEl.className = INP_OK_KEYS.has(key) ? 'tip show' : 'tip show err';
    let r = null;
    let b = null;
    try { r = el && typeof el.getBoundingClientRect === 'function' ? el.getBoundingClientRect() : null; } catch (_) { r = null; }
    try { b = tipEl.getBoundingClientRect(); } catch (_) { b = null; }
    const w = b && b.width > 0 ? b.width : 200;
    const h = b && b.height > 0 ? b.height : 30;
    const pos = selectionAnchorPos(r || {}, finiteOr(win.innerWidth, 0), finiteOr(win.innerHeight, 0), w, h, { gap: 4 });
    tipEl.style.setProperty('left', `${pos.left}px`);
    tipEl.style.setProperty('top', `${pos.top}px`);
    if (ms > 0) {
      tipTimer = setTimeout(g(() => {
        tipTimer = null;
        if (tipEl) tipEl.className = 'tip';
        home.back();
        if (withUndo) undoRec = null;
      }, 'inp-tip'), ms);
    }
  }

  function nativeWrite(el, v) {
    const setter = tagOf(el) === 'TEXTAREA' ? setAreaValue : setInputValue;
    if (setter) setter.call(el, v);
    else el.value = v;
    if (EventCtor) el.dispatchEvent(new EventCtor('input', { bubbles: true, composed: true }));
  }

  function endJob(j) {
    if (job === j) job = null;
    try { j.el.removeEventListener('input', j.onEdit, true); } catch (_) { }
    const h = j.inflight;
    j.inflight = null;
    try { if (h && typeof h.abort === 'function') h.abort(); } catch (_) { }
  }

  function abortJob(why) {
    if (!job) return;
    endJob(job);
    diag('inp-cancel', { why });
  }

  function cancel(j, why) {
    endJob(j);
    diag('inp-cancel', { why });
    showTip(j.el, 'inpCancelled', INP_TIP_MS);
  }

  function clearUndo() {
    if (!undoRec) return;
    undoRec = null;
    hideTip();
  }

  function resolveField(el, expected) {
    if (!el || el.nodeType !== 1) return null;
    if (el.isConnected !== false) return el;
    const want = typeof expected === 'string' ? expected : '';
    if (!want.trim()) return null;
    const keys = ['name', 'placeholder', 'aria-label'];
    const mine = keys.map((k) => attrOfEl(el, k) || '');
    if (!mine.some(Boolean)) return null;
    const tag = tagOf(el);
    let list = [];
    try { list = doc.querySelectorAll('input, textarea') || []; } catch (_) { list = []; }
    let found = null;
    for (let i = 0; i < list.length; i++) {
      const c = list[i];
      if (c === el || tagOf(c) !== tag || String(c.value) !== want) continue;
      let same = false;
      let differ = false;
      for (let k = 0; k < keys.length; k++) {
        const theirs = attrOfEl(c, keys[k]) || '';
        if (!mine[k] || !theirs) continue;
        if (mine[k] === theirs) same = true;
        else differ = true;
      }
      if (!same || differ || !eligible(c)) continue;
      if (found) return null;
      found = c;
    }
    return found;
  }

  function rebindJobEl(j, next) {
    try { j.el.removeEventListener('input', j.onEdit, true); } catch (_) { }
    next.addEventListener('input', j.onEdit, true);
    j.el = next;
  }

  function stillValid(j) {
    if (j.el.isConnected === false) {
      const next = resolveField(j.el, j.v1);
      if (next && deepActive() === next) rebindJobEl(j, next);
    }
    return j.el.isConnected !== false && location.href === j.href && eligible(j.el)
      && deepActive() === j.el && String(j.el.value) === j.v1 && j.edits === j.editsBase;
  }

  function onTrigger(e, el) {
    if (!el || !eligible(el)) return;
    if (sitePlayerOpen) { diag('inp-skip', { reason: 'player' }); return; }
    if (doc.fullscreenElement) { diag('inp-skip', { reason: 'fullscreen' }); return; }
    const v0 = String(el.value);
    const first = parseInputText(v0, DEFAULT_INPUT.targetLang);
    if (!first.ok && first.reason === 'empty') return;
    cacheView = inputCacheView(readStored(SETTINGS_CACHE_KEY, ''));
    const v = cacheView;
    if (!matchInputShortcut(e, v.shortcut)) return;
    if (v.known) {
      const why = inputSiteReason(location.hostname, v);
      if (why) { diag('inp-skip', { reason: why }); return; }
    }
    if (job && job.el === el) {
      if (v.known && typeof e.preventDefault === 'function') e.preventDefault();
      diag('inp-skip', { reason: 'busy' });
      return;
    }
    if (v.known && typeof e.preventDefault === 'function') e.preventDefault();
    begin(el, v0, v.shortcut, v.known);
  }

  function begin(el, v0, pressed, known) {
    if (job) {
      abortJob('replaced');
      hideTip();
    }
    if (undoRec) clearUndo();
    const j = { my: ++seq, el, v0, v1: null, edits: 0, editsBase: 0, pressed, known, href: location.href, inflight: null, onEdit: null };
    j.onEdit = () => { j.edits++; };
    el.addEventListener('input', j.onEdit, true);
    job = j;
    diag('inp-trigger', { chars: v0.length, known });
    callHost(loaderHost, 'notifyPlayerOpen');
    setTimeout(g(() => afterTick(j), 'inp-tick'), 0);
  }

  function afterTick(j) {
    if (job !== j) return;
    const now = String(j.el.value);
    if (now !== j.v0) { cancel(j, 'typed'); return; }
    j.v1 = now;
    j.editsBase = j.edits;
    if (!stillValid(j)) { cancel(j, 'changed'); return; }
    const p = parseInputText(j.v1, DEFAULT_INPUT.targetLang);
    if (!p.ok) {
      endJob(j);
      diag('inp-skip', { reason: p.reason });
      if (p.reason === 'too-long') showTip(j.el, 'inpTooLong', INP_ERROR_MS);
      return;
    }
    if (!pairedOrigin() || readCredential() === '') {
      endJob(j);
      diag('inp-settings', { ok: false, status: 0, issue: 'notPaired' });
      if (j.known) showTip(j.el, 'notPaired', INP_ERROR_MS);
      return;
    }
    j.inflight = inpRequest('GET', '/api/settings', undefined, REQUEST_TIMEOUT_MS, (r) => {
      if (job !== j) return;
      j.inflight = null;
      const out = settingsOutcome({ hasCredential: true, status: r.status, failure: r.failure, json: r.json });
      if (!out.ok) {
        endJob(j);
        diag('inp-settings', { ok: false, status: Number(r.status) || 0, failure: r.failure || null, issue: out.issue });
        if (j.known) showTip(j.el, out.issue, INP_ERROR_MS);
        return;
      }
      const settings = r.json.settings;
      const v = inputSettingsView(settings);
      cacheView = v;
      writeStored(SETTINGS_CACHE_KEY, toJson(settingsCacheFrom(settings)));
      const uiNow = uiLangToStore(settings, readStored('uiLang', ''));
      if (uiNow) writeStored('uiLang', uiNow);
      const why = !v.known ? 'no-input'
        : (inputSiteReason(location.hostname, v) || (v.shortcut !== j.pressed ? 'trigger-off' : ''));
      diag('inp-settings', { ok: true, status: r.status, pass: !why, reason: why || null });
      if (why) { endJob(j); return; }
      if (!stillValid(j)) { cancel(j, 'changed'); return; }
      send(j, p, v);
    });
  }

  function send(j, p, v) {
    const body = noProto();
    body.text = p.text;
    body.targetLang = p.langFromCode ? p.targetLang : v.targetLang;
    const t0 = nowMs();
    showTip(j.el, 'inpLoading', 0);
    diag('inp-send', { chars: p.text.length, timeoutMs: v.timeoutMs, langCode: p.langFromCode, split: p.replaceStart > 0 });
    j.inflight = inpRequest('POST', INPUT_PATH, body, v.timeoutMs, (r) => {
      if (job !== j) return;
      j.inflight = null;
      const ms = Math.round(nowMs() - t0);
      const out = inputOutcome(r);
      if (!out.ok && out.key === null) { endJob(j); hideTip(); return; }
      if (!stillValid(j)) {
        diag('inp-result', { ok: out.ok, status: out.ok ? 200 : out.status, ms, dropped: 'changed' });
        cancel(j, 'changed');
        return;
      }
      if (!out.ok) {
        endJob(j);
        diag('inp-result', { ok: false, status: out.status, code: out.code || null, ms, issue: out.key });
        showTip(j.el, out.key, INP_ERROR_MS);
        return;
      }
      diag('inp-result', out.fallback ? { ok: true, status: 200, ms, sameLang: out.result.sameLang, fallback: out.fallback }
        : { ok: true, status: 200, ms, sameLang: out.result.sameLang });
      const note = fallbackNoteKey(out.fallback, v.model);
      if (out.result.sameLang) {
        endJob(j);
        showTip(j.el, 'inpSameLang', INP_TIP_MS, false, note);
        return;
      }
      write(j, p, out.result.translation, note);
    });
  }

  function write(j, p, translation, note) {
    const el = j.el;
    const expected = j.v1.slice(0, p.replaceStart) + translation;
    const before = stripInputTrail(j.v1);
    const max = el.maxLength;
    if (Number.isInteger(max) && max >= 0 && expected.length > max) {
      endJob(j);
      diag('inp-write', { via: 'none', reason: 'maxlength' });
      showTip(el, 'inpTooLongForField', INP_ERROR_MS);
      return;
    }
    const editsBefore = j.edits;
    let ok = false;
    try {
      el.setSelectionRange(p.replaceStart, String(el.value).length);
      ok = !!execCmd && execCmd.call(doc, 'insertText', false, translation) === true;
    } catch (_) {
      ok = false;
    }
    const edited = j.edits !== editsBefore;
    const unchanged = !edited && String(el.value) === j.v1;
    endJob(j);
    if (ok || edited) {
      const exact = String(el.value) === expected;
      diag('inp-write', { via: 'insertText', ok, exact });
      if (exact) showTip(el, 'inpDone', INP_TIP_MS, false, note);
      else showTip(el, 'inpRewritten', INP_ERROR_MS, false, note);
      return;
    }
    if (!unchanged) {
      diag('inp-write', { via: 'none' });
      hideTip();
      return;
    }
    nativeWrite(el, expected);
    undoRec = { el, before, after: String(el.value), until: nowMs() + INP_UNDO_MS };
    diag('inp-write', { via: 'setter' });
    showTip(el, 'inpDoneUndo', INP_UNDO_MS, true, note);
  }

  function replaceValue(el, str, expected) {
    const s = typeof str === 'string' ? str : '';
    if (!el || el.nodeType !== 1 || el.isConnected === false || deepActive() !== el || !eligible(el) || String(el.value) !== expected) {
      diag('inp-write', { via: 'none', reason: 'changed', from: 'write' });
      return { ok: false, reason: 'changed' };
    }
    const max = el.maxLength;
    if (Number.isInteger(max) && max >= 0 && s.length > max) {
      diag('inp-write', { via: 'none', reason: 'maxlength', from: 'write' });
      return { ok: false, reason: 'maxlength' };
    }
    if (job) {
      abortJob('replaced');
      hideTip();
    }
    if (undoRec) clearUndo();
    let edits = 0;
    const onEdit = () => { edits++; };
    el.addEventListener('input', onEdit, true);
    let ok = false;
    try {
      el.setSelectionRange(0, String(el.value).length);
      ok = !!execCmd && deepActive() === el && execCmd.call(doc, 'insertText', false, s) === true;
    } catch (_) {
      ok = false;
    }
    try { el.removeEventListener('input', onEdit, true); } catch (_) { }
    if (ok || edits > 0) {
      const exact = String(el.value) === s;
      diag('inp-write', { via: 'insertText', ok, exact, from: 'write' });
      if (exact) showTip(el, 'wrtInserted', INP_TIP_MS);
      else showTip(el, 'wrtInsertRewritten', INP_ERROR_MS);
      return { ok: true, via: 'insertText' };
    }
    if (String(el.value) !== expected) {
      diag('inp-write', { via: 'none', reason: 'changed', from: 'write' });
      return { ok: false, reason: 'changed' };
    }
    nativeWrite(el, s);
    undoRec = { el, before: expected, after: String(el.value), until: nowMs() + INP_UNDO_MS };
    diag('inp-write', { via: 'setter', from: 'write' });
    showTip(el, 'wrtInsertedUndo', INP_UNDO_MS, true);
    return { ok: true, via: 'setter' };
  }

  // ---- 復原（只在備援寫回之後的 10 秒內、值還是譯文、欄位此刻仍合格時；第六階段審查後修訂 17）----
  function undoUsable() {
    const u = undoRec;
    return !!u && nowMs() <= u.until && u.el.isConnected !== false && String(u.el.value) === u.after && eligible(u.el);
  }

  function doUndo(via) {
    const u = undoRec;
    undoRec = null;
    nativeWrite(u.el, u.before);
    diag('inp-undo', { via });
    showTip(u.el, 'inpUndone', INP_TIP_MS);
  }

  function onUndoClick(e) {
    if (!e || e.isTrusted !== true) return;
    if (!undoUsable()) { clearUndo(); return; }
    doUndo('button');
  }

  function onUndoKey(e) {
    if (!(e.code === 'KeyZ' && (e.ctrlKey === true || e.metaKey === true) && e.shiftKey !== true && e.altKey !== true)) return false;
    if (!undoUsable()) { clearUndo(); return false; }
    if (targetOf(e) !== undoRec.el) return false;
    if (typeof e.preventDefault === 'function') e.preventDefault();
    doUndo('key');
    return true;
  }

  function onKeyDown(e) {
    if (!e || e.isTrusted !== true) return;
    if (isWriteHost(targetOf(e)) || isWriteHost(doc.activeElement)) return;
    if (undoRec && onUndoKey(e)) return;
    if (e.isComposing === true || composing) return;
    const el = targetOf(e);
    if (e.repeat === true) return;
    for (const s of INPUT_SHORTCUTS) {
      if (matchInputShortcut(e, s)) { onTrigger(e, el); return; }
    }
  }

  function onCompositionStart() { composing = true; }
  function onCompositionEnd() { composing = false; }

  function onFocusIn(e) {
    if (!e) return;
    markPassword(targetOf(e));
  }

  function onFullscreen() {
    if (!doc.fullscreenElement) return;
    abortJob('fullscreen');
    undoRec = null;
    hideTip();
  }

  function setSitePlayerOpen(open) {
    sitePlayerOpen = open === true;
    if (!sitePlayerOpen) return;
    abortJob('player');
    undoRec = null;
    hideTip();
  }

  function scanPasswords() {
    let list = [];
    try { list = doc.querySelectorAll('input[type="password"]') || []; } catch (_) { list = []; }
    for (let i = 0; i < list.length; i++) seenPasswords.add(list[i]);
  }

  // ---- 啟動（閒置）：只讀快照、聽事件 ----
  diag('inp-init', { known: cacheView.known, reason: cacheView.known ? inputSiteReason(location.hostname, cacheView) : null });
  listen(win, 'keydown', onKeyDown, true);
  listen(win, 'compositionstart', onCompositionStart, true);
  listen(win, 'compositionend', onCompositionEnd, true);
  listen(win, 'focusin', onFocusIn, true);
  listen(doc, 'fullscreenchange', onFullscreen);
  if (doc.readyState === 'loading') listen(doc, 'DOMContentLoaded', scanPasswords);
  else scanPasswords();

  return {
    isDead: () => dead,
    busy: () => !!job,
    setSitePlayerOpen: g(setSitePlayerOpen, 'inp-site-player'),
    field: {
      eligible: g(eligible, 'inp-field-eligible'),
      deepActive: g(deepActive, 'inp-field-active'),
      replaceValue: g(replaceValue, 'inp-field-replace'),
      resolveField: g(resolveField, 'inp-field-resolve'),
    },
  };
}

// [shell-begin]
// 分流：Node（測試）只匯出純邏輯；被載入器當覆蓋版執行 → 直接啟動；其餘（Tampermonkey 裝的那一份）→ 外層啟動器

if (typeof module === 'object' && module.exports) {
  module.exports = pure;
} else if (typeof __IMT_LOADER__ !== 'undefined' && __IMT_LOADER__ !== null && __IMT_LOADER__.isOverride === true) {
  startBrowser(__IMT_LOADER__);
} else {
  try { bootLoader(); } catch (_) { }
}
// [shell-end]
